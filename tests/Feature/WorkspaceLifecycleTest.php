<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\WorkspaceDeletion;
use App\Services\WorkspaceRoster;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Suspending somebody, adding somebody who already has an account, and the end
 * of a workspace.
 *
 * Three states the product had no way to be in, and each one's dangerous case
 * is the one that looks like it worked:
 *
 *  1. **Suspension is enforced by the database or it is not enforced.** It
 *     writes one column, and `TenantContext::membershipsFor()` stops listing the
 *     workspace — so `app.tenant_ids` does not name it and every policy
 *     refuses. A check on a screen would be a check that exists in one place and
 *     is needed in two hundred, and the failure would be a suspended person
 *     quietly still reading the boards.
 *  2. **Adding is not inviting.** Nobody consents and no link is minted, which
 *     is what a company expects of an admin console — and the roster row has to
 *     land in the right workspace, which means the ACTIVE one has to move
 *     first or Postgres refuses the INSERT outright.
 *  3. **Deleting does not delete.** All 34 tenant tables cascade from `tenants`,
 *     so the button writes a date and {@see \App\Console\Commands\PurgeWorkspaces}
 *     is the only thing that ever issues the DELETE — which is itself filtered
 *     by row-level security, and reports `DELETE 0` over a row still sitting
 *     there if the context is wrong.
 */
class WorkspaceLifecycleTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    // ── Suspension ──────────────────────────────────────────────────────────

    /**
     * ⚠️ THE ASSERTION IS ABOUT `app.tenant_ids`, NOT ABOUT A SCREEN. That list
     * is the entire blast radius of the isolation model — AGENTS.md's words —
     * so a suspension that keeps the workspace in it is not a suspension at
     * all, however many pages remember to check a column.
     */
    public function test_a_suspended_membership_leaves_the_tenant_list(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->admin('colleague');

        $this->assertSame(
            [self::TENANT],
            TenantContext::membershipsFor((int) $colleague->id)
        );

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $colleague->id,
                'suspended' => 1,
            ])
            ->assertRedirect();

        $this->assertSame([], TenantContext::membershipsFor((int) $colleague->id));
    }

    /** And with the workspace gone from their list, its pages are gone too. */
    public function test_a_suspended_person_is_refused_the_workspace(): void
    {
        $boss = $this->provenAdmin('boss');
        $other = $this->tenantAdmin('deputy');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $other->id,
                'suspended' => 1,
            ])
            ->assertRedirect();

        // `tenant.admin` asks TenantRole, which reads `tenant_users` under the
        // policies — and with no workspace in `app.tenant_ids` there is
        // nothing for it to read.
        $this->actingAs($other)->get('/workspace/people')->assertForbidden();

        // ⚠️ THE SECTION'S FRONT DOOR IS THE EXCEPTION, and it is not a hole.
        // `/workspace` admits everybody and sends anyone who runs nothing to
        // the one page here that is about no workspace — starting one. A
        // suspended person is somebody who runs nothing, so they land there,
        // and there is nothing of the workspace they were suspended from on
        // it: the picker is built from `app.tenant_ids`, which no longer has it.
        $this->actingAs($other)->get('/workspace')->assertRedirect('/workspace/new');
    }

    /**
     * ⚠️ THE ROW, THE ROLE AND THE TEAMS ARE ALL KEPT, which is what makes
     * lifting a suspension exact rather than approximate. An admin who suspends
     * the wrong person has broken nothing.
     */
    public function test_suspension_keeps_the_role_the_teams_and_the_seat(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->tenantAdmin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);
        $team = DB::table('teams')->insertGetId([
            'name' => 'Engineering', 'created_by' => (int) $boss->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('team_members')->insert([
            'team_id' => $team, 'user_id' => (int) $colleague->id, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $colleague->id, 'suspended' => 1,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $row = DB::table('tenant_users')
            ->where('tenant_id', self::TENANT)->where('user_id', (int) $colleague->id)->first();

        $this->assertNotNull($row, 'The membership was deleted rather than suspended.');
        $this->assertNotNull($row->suspended_at);
        $this->assertSame(TenantRole::ADMIN, (string) $row->role, 'The role was dropped.');
        $this->assertSame((int) $boss->id, (int) $row->suspended_by);

        // ⚠️ AND THE SEAT IS STILL THEIRS. A seat is counted off `team_members`
        // and suspension does not touch it — the page says so, because an admin
        // watching the number not move would otherwise think it had failed.
        $this->assertTrue(
            DB::table('team_members')->where('tenant_id', self::TENANT)
                ->where('user_id', (int) $colleague->id)->exists()
        );

        // And lifting it puts them back exactly where they were.
        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $colleague->id, 'suspended' => 0,
            ])
            ->assertRedirect();

        $this->assertSame([self::TENANT], TenantContext::membershipsFor((int) $colleague->id));
    }

    public function test_an_admin_cannot_suspend_themselves(): void
    {
        $boss = $this->provenAdmin('boss');
        $this->tenantAdmin('deputy');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $boss->id, 'suspended' => 1,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        $this->assertSame([self::TENANT], TenantContext::membershipsFor((int) $boss->id));
    }

    /**
     * ⚠️ A SUSPENDED ADMIN IS NOT A SECOND ADMIN. They cannot reach any of this
     * workspace's screens, so counting them would let the working admin be
     * suspended too and leave nobody who can lift either.
     */
    public function test_the_last_working_admin_cannot_be_suspended(): void
    {
        $boss = $this->provenAdmin('boss');
        $deputy = $this->tenantAdmin('deputy');
        $roster = app(WorkspaceRoster::class);

        // Deputy goes first, legitimately: two admins, so neither is the last.
        $roster->suspend(self::TENANT, (int) $deputy->id, (int) $boss->id);
        TenantContext::apply([self::TENANT], self::TENANT);

        // Now boss is the only one who can act, and a second admin exists on
        // paper. Demoting them must still be refused.
        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $boss->id, 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            TenantRole::ADMIN,
            (string) DB::table('tenant_users')->where('tenant_id', self::TENANT)
                ->where('user_id', (int) $boss->id)->value('role')
        );
    }

    /**
     * ⚠️ THE REFUSAL IS NOT A BUTTON YOU CAN PRESS. The server turns all three
     * of these away for the last working admin, and a control that is drawn,
     * pressed and then refused teaches somebody the product is broken — which
     * matters most here, because this is the refusal they meet while trying to
     * hand the workspace over.
     */
    public function test_the_only_admin_is_offered_no_role_suspend_or_remove(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->admin('colleague');

        // ⚠️ REWRITTEN AGAINST THE PROPS. `lastAdmin` is the ONE fact
        // {@see \App\Http\Controllers\WorkspacePeopleController::memberProps()}
        // sends per row, and it is what decides whether that row draws a role
        // control, a suspend button and a remove button at all — a control
        // that is drawn, pressed and then refused teaches somebody the
        // product is broken. What used to be "none of the three URLs appear
        // for the only admin's row" is now "that row's `lastAdmin` is true";
        // the ordinary member's stays false. `text.onlyAdmin` is the finished
        // sentence the client places beside whichever row carries it.
        $this->actingAs($boss)
            ->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People') // p14: the container landed (batch 14l)
                ->has('members', 2)
                ->where('members', fn ($members): bool => collect($members)
                    ->firstWhere('id', (int) $boss->id)['lastAdmin'] === true
                    && collect($members)->firstWhere('id', (int) $colleague->id)['lastAdmin'] === false)
                ->where('text.onlyAdmin', __('app.workspace_member_only_admin')));
    }

    /** And with a second admin standing there, all three come back. */
    public function test_a_second_admin_restores_the_controls(): void
    {
        $boss = $this->provenAdmin('boss');
        $this->tenantAdmin('deputy');

        // ⚠️ REWRITTEN AGAINST THE PROPS, ALONGSIDE THE TEST ABOVE. With two
        // admins, removing either one still leaves the workspace with an
        // admin, so `lastAdmin` is false for both rows and every row's role,
        // suspend and remove controls are offered.
        $this->actingAs($boss)
            ->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People') // p14: the container landed (batch 14l)
                ->has('members', 2)
                ->where('members', fn ($members): bool => collect($members)
                    ->every(fn (array $member): bool => $member['lastAdmin'] === false)));
    }

    // ── Typing an address invites; it never adds ────────────────────────────

    /**
     * ⚠️ AN EXISTING ACCOUNT IS INVITED LIKE ANY OTHER ADDRESS, typed in a
     * different case on purpose — the invitation is bound to the folded
     * address — and nobody is written into `tenant_users` without accepting.
     */
    public function test_an_existing_account_is_invited_by_email_not_added(): void
    {
        $boss = $this->provenAdmin('boss');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 601, 'name' => 'Newcomer', 'email' => 'Newcomer@Example.test',
             'username' => 'newcomer', 'password' => 'x'],
        ]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'newcomer@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', self::TENANT)->where('user_id', 601)->value('role')
        );
        $this->assertSame(
            1,
            DB::connection('pgsql_reporting')->table('invitations')
                ->where('tenant_id', self::TENANT)->where('email', 'newcomer@example.test')->count()
        );
    }

    public function test_a_username_is_no_longer_accepted_by_the_box(): void
    {
        $boss = $this->provenAdmin('boss');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 602, 'name' => 'By Name', 'email' => 'byname@example.test',
             'username' => 'byname', 'password' => 'x'],
        ]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'byname', 'role' => TenantRole::ADMIN,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('user_id', 602)->value('role')
        );
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('invitations')->count());
    }

    /**
     * ⚠️ THE INVITATION HAS TO LAND IN THE WORKSPACE IN THE PATH, not the one
     * the session is sitting in — `create()` acts in the path's workspace, and a
     * bare `tenant_id` in the payload would be a row in the wrong company.
     */
    public function test_inviting_lands_in_the_workspace_in_the_path(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 603, 'name' => 'In Two', 'email' => 'intwo@example.test', 'password' => 'x', 'email_verified_at' => now()],
            ['id' => 604, 'name' => 'Wanted', 'email' => 'wanted@example.test', 'password' => 'x', 'email_verified_at' => null],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 603);
        $beta = $provisioner->workspace('Beta Org', ownerId: 603);

        $this->actingAs(User::findOrFail(603))
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/' . $beta . '/people/add', [
                'person' => 'wanted@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $tenants = DB::connection('pgsql_provisioning')->table('invitations')
            ->where('email', 'wanted@example.test')->pluck('tenant_id')->map('intval')->all();

        $this->assertSame([$beta], $tenants, 'The row landed in the wrong workspace.');
    }

    /**
     * ⚠️ AN ADDRESS NOBODY HOLDS BECOMES A LINK, bound to it. "Add this person"
     * has an honest answer when there is nobody there yet, and it is not an
     * error page.
     */
    public function test_an_address_with_no_account_becomes_an_invitation(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('invitation_url')
            // ⚠️ THE FLASH HAS TO SAY WHICH ACT HAPPENED. One control produces
            // two results and only this sentence tells them apart — an admin
            // reading "is in the workspace now" about a link nobody has taken
            // believes a colleague has joined.
            //
            // ⚠️ EITHER INVITATION SENTENCE PASSES HERE, AND THAT IS THE POINT.
            // This test is about MINTING; whether the mail was accepted is the
            // mailer's business, and pinning the sent wording made a test about
            // invitations fail whenever the environment's transport answered
            // false. {@see \Tests\Feature\InvitationEmailTest} owns both
            // branches, with a mailer it controls.
            ->assertSessionHas('flash', static fn (array $f): bool => in_array($f['message'], [
                __('app.workspace_person_invited_sent', ['person' => 'stranger@example.test']),
                __('app.workspace_person_invited', ['person' => 'stranger@example.test']),
            ], true));

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            'stranger@example.test',
            (string) DB::table('invitations')->where('tenant_id', self::TENANT)->value('email')
        );
    }

    /**
     * ⚠️ AN EMPTY BOX IS THE THIRD OUTCOME AND THE ONE THE MERGE COULD HAVE
     * LOST. Adding and inviting were two forms, and the invite form's `email`
     * was nullable — that is where a link anybody may take came from. The one
     * control keeps it by leaving `person` nullable rather than by keeping a
     * second form to say the same thing.
     */
    public function test_an_empty_box_mints_a_link_anybody_may_take(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', ['role' => TenantRole::MEMBER])
            ->assertRedirect()
            ->assertSessionHas('invitation_url')
            // Not the bound sentence, which names an address there is none of.
            ->assertSessionHas('flash', static fn (array $f): bool => $f['message'] === __('profile.invitation_made'));

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            1,
            (int) DB::table('invitations')->where('tenant_id', self::TENANT)->whereNull('email')->count(),
            'an unbound link is what an empty box is for'
        );
    }

    /**
     * And the page offers ONE control, not two.
     *
     * ⚠️ ASSERTED ON THE ACTION, NOT ON THE HEADING. A second section could be
     * re-titled and still post somewhere else; what the merge promises is that
     * there is one endpoint behind one form, so a reader who types an address
     * cannot pick the wrong way in by pressing the wrong button.
     */
    public function test_the_people_page_offers_one_way_in(): void
    {
        $boss = $this->provenAdmin('boss');

        // ⚠️ REWRITTEN AGAINST THE ROUTE TABLE, NOT A FORM'S MARKUP. The
        // Tier A view has not been built yet, so nothing server-side can be
        // asked how many forms it draws — but the merge's actual promise was
        // never about the markup, it was that there is one ENDPOINT behind
        // one control (`routes/app.php:894-898`'s own docblock: "THERE IS NO
        // SECOND ENDPOINT THAT MINTS A LINK"). `canEdit` is what the page's
        // one form is drawn from; the deleted second endpoint is asserted by
        // its absence from the route table, which is a stronger proof than a
        // substring count over HTML ever was.
        $this->actingAs($boss)
            ->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People') // p14: the container landed (batch 14l)
                ->where('canEdit', true));

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/invite', ['role' => TenantRole::MEMBER])
            ->assertNotFound();
    }

    /**
     * ⚠️ A USERNAME NOBODY HOLDS IS REFUSED RATHER THAN TURNED INTO A LINK.
     * There is nothing to send it to, and an unbound invitation is a way into
     * the workspace that anybody who finds it can take.
     */
    public function test_an_unknown_username_is_refused_and_mints_nothing(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'nobody-by-that-name', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(0, (int) DB::table('invitations')->where('tenant_id', self::TENANT)->count());
    }

    public function test_adding_somebody_already_in_is_refused(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->admin('colleague');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => (string) $colleague->email, 'role' => TenantRole::ADMIN,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        // And the role they already had is untouched: this is not a back door
        // to promotion that skips the last-admin rule.
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertSame(
            TenantRole::MEMBER,
            (string) DB::table('tenant_users')->where('tenant_id', self::TENANT)
                ->where('user_id', (int) $colleague->id)->value('role')
        );
    }

    // ── The end of a workspace ──────────────────────────────────────────

    /**
     * ⚠️ THE BUTTON WRITES A DATE AND DELETES NOTHING. Everything in the
     * workspace is still there, still readable and still writable; the purge
     * is the only thing that ever removes it.
     */
    public function test_deleting_schedules_and_removes_nothing(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/delete', ['confirm_name' => 'Test Org'])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $due = DB::table('tenants')->where('id', self::TENANT)->value('delete_after');
        $this->assertNotNull($due);
        // Still entirely here, and still usable.
        $this->assertTrue(DB::table('tenants')->where('id', self::TENANT)->exists());

        // ⚠️ THE PAGE SAYS SO, NOT ONLY THE COLUMN. `deletePendingLine` and
        // `workspace.deleteAfter` are built with `isoFormat('LL')` — the exact
        // format general.blade.php:535 used — never `Formatter::date()`, which
        // reads a different pattern. Asserted against a Carbon call made in
        // the test itself, never against a literal, so a locale change cannot
        // make this pass by accident.
        $dueAt = Carbon::parse($due);

        $this->actingAs($boss)
            ->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('workspace.deleteAfter', $dueAt->isoFormat('LL'))
                ->where('deletePendingLine', __('app.workspace_delete_pending', ['date' => $dueAt->isoFormat('LL')])));
    }

    /**
     * ⚠️ THE NAME IS THE WHOLE CONFIRMATION, so a near miss has to be a miss.
     * A check that accepts one is a check that accepts a misclick.
     */
    public function test_a_name_that_does_not_match_schedules_nothing(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/delete', ['confirm_name' => 'test org'])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertNull(DB::table('tenants')->where('id', self::TENANT)->value('delete_after'));
    }

    /**
     * ⚠️ EVERY ACCOUNT HAS EXACTLY ONE AND THERE IS NO MAKING ANOTHER.
     * `personal_for_user_id` is unique and written at signup, so deleting it
     * would leave an account that cannot write anywhere.
     */
    public function test_a_personal_workspace_cannot_be_scheduled(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 605, 'name' => 'Solo', 'email' => 'solo@example.test', 'password' => 'x'],
        ]);
        $personal = (new TenantProvisioner())->personalTenantFor(605, 'Solo');

        $this->actingAs(User::findOrFail(605))
            ->withSession(['active_tenant_id' => $personal])
            ->post('/workspace/' . $personal . '/delete', ['confirm_name' => 'Solo'])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        $this->assertNull(
            DB::connection('pgsql_provisioning')->table('tenants')->where('id', $personal)->value('delete_after')
        );
    }

    public function test_any_admin_can_call_it_off(): void
    {
        $boss = $this->provenAdmin('boss');
        $deputy = $this->tenantAdmin('deputy');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/delete', ['confirm_name' => 'Test Org'])
            ->assertRedirect();

        // ⚠️ NOT THE ADMIN WHO PRESSED IT. The grace period has to be usable by
        // whoever notices, and a workspace being wound up by somebody who
        // has since left is exactly the case it exists for.
        $this->actingAs($deputy)
            ->post('/workspace/' . self::TENANT . '/delete/cancel')
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertNull(DB::table('tenants')->where('id', self::TENANT)->value('delete_after'));
    }

    /**
     * The banner is on every page, not only the one that set it.
     *
     * ⚠️ REPOINTED AT `chrome.banner`. `id="workspace-going"` was
     * `app/partials/workspace-deletion-banner.blade.php`'s own hook, and it
     * is gone with the rest of the server-drawn chrome —
     * `resources/views/inertia.blade.php`'s `#app` is a static skeleton now.
     * `App\Services\Chrome::banner()` is the same fact the partial used to
     * read, computed for every request regardless of section — see
     * `ChromePropsTest::test_the_banner_names_the_date_the_active_workspace_
     * goes`, which pins its exact shape from a synthetic `schedule()` call.
     * This test's own value is different and still real: it goes through the
     * actual `/workspace/{id}/delete` endpoint rather than calling the
     * service directly, so a controller that stopped writing `delete_after`
     * would still be caught here even with the service itself untouched.
     */
    public function test_the_deadline_is_said_on_every_page(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/delete', ['confirm_name' => 'Test Org'])
            ->assertRedirect();

        WorkspaceDeletion::forget();

        $response = $this->actingAs($boss)->get('/')->assertOk();

        TenantContext::apply([self::TENANT], self::TENANT);
        $due = app(WorkspaceDeletion::class)->dueFor(self::TENANT);

        $this->assertNotNull($due, 'the delete just scheduled left no due date to read back');

        $response->assertInertia(function (AssertableInertia $page) use ($due): void {
            $banner = $page->toArray()['props']['chrome']['banner'];

            $this->assertNotNull($banner, 'Home said nothing about the workspace being deleted this week.');
            $this->assertSame(__('app.workspace_delete_banner', ['date' => $due->isoFormat('LL')]), $banner['text']);
            $this->assertSame(__('app.workspace_delete_banner_link'), $banner['linkLabel']);
            $this->assertSame(url('/workspace/danger'), $banner['linkHref']);
        });
    }

    /** Nothing is due before its date, whatever the sweep is asked. */
    public function test_the_purge_leaves_an_workspace_inside_its_grace_period(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->post('/workspace/' . self::TENANT . '/delete', ['confirm_name' => 'Test Org'])
            ->assertRedirect();

        $this->artisan('piju:purge-workspaces')
            ->expectsOutputToContain('No workspace is due')
            ->assertExitCode(0);

        $this->assertTrue(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', self::TENANT)->exists()
        );
    }

    /**
     * ⚠️ AND WHEN IT IS DUE, IT GOES WITH EVERYTHING IN IT. All 34 tenant
     * tables cascade from `tenants`, and the cascade is NOT filtered by
     * row-level security — Postgres applies referential actions with row
     * security off — which is the behaviour this whole design rests on. A
     * partial purge is the failure that would leave a workspace's tasks
     * pointing at a tenant that no longer exists.
     */
    public function test_a_due_workspace_is_purged_with_everything_in_it(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 606, 'name' => 'Winding Up', 'email' => 'winding@example.test', 'password' => 'x'],
        ]);
        $doomed = (new TenantProvisioner())->workspace('Winding Up Ltd', ownerId: 606);

        TenantContext::apply([$doomed], $doomed);
        DB::table('teams')->insert([
            'name' => 'Doomed Team', 'created_by' => 606,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        // Backdated past its own deadline, the way a week from now looks to the
        // sweep that runs next Tuesday.
        DB::connection('pgsql_provisioning')->table('tenants')->where('id', $doomed)
            ->update(['delete_after' => Carbon::now()->subDay()]);

        $this->artisan('piju:purge-workspaces')->assertExitCode(0);

        $reporting = DB::connection('pgsql_reporting');

        $this->assertFalse($reporting->table('tenants')->where('id', $doomed)->exists());
        $this->assertFalse($reporting->table('teams')->where('tenant_id', $doomed)->exists(),
            'A team outlived the workspace it belonged to.');
        $this->assertFalse($reporting->table('tenant_users')->where('tenant_id', $doomed)->exists(),
            'A membership outlived the workspace it belonged to.');

        // And nobody else's workspace went with it.
        $this->assertTrue($reporting->table('tenants')->where('id', self::TENANT)->exists());
    }

    /**
     * A reaction's delete trigger touches its comment; in a cascade the
     * comment is already gone or going, so it updates nothing and must not
     * stop the purge.
     */
    public function test_a_workspace_whose_comments_carry_reactions_is_purged(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 608, 'name' => 'Reacting', 'email' => 'reacting@example.test', 'password' => 'x'],
        ]);
        $doomed = (new TenantProvisioner())->workspace('Reacting Ltd', ownerId: 608);

        TenantContext::apply([$doomed], $doomed);
        $commentId = DB::table('comments')->insertGetId([
            'task_id' => 1, 'user_id' => 608, 'body' => 'Bye', 'created_at' => now(),
        ]);
        DB::table('comment_reactions')->insert([
            ['comment_id' => $commentId, 'user_id' => 608, 'emoji' => '👍', 'created_at' => now()],
            ['comment_id' => $commentId, 'user_id' => 608, 'emoji' => '🎉', 'created_at' => now()],
        ]);

        DB::connection('pgsql_provisioning')->table('tenants')->where('id', $doomed)
            ->update(['delete_after' => Carbon::now()->subDay()]);

        $this->artisan('piju:purge-workspaces')->assertExitCode(0);

        $reporting = DB::connection('pgsql_reporting');
        $this->assertFalse($reporting->table('tenants')->where('id', $doomed)->exists());
        $this->assertFalse($reporting->table('comment_reactions')->where('tenant_id', $doomed)->exists());
        $this->assertFalse($reporting->table('comments')->where('tenant_id', $doomed)->exists());
    }

    /** --test names what would go and takes nothing. */
    public function test_the_dry_run_deletes_nothing(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 607, 'name' => 'Dry Run', 'email' => 'dryrun@example.test', 'password' => 'x'],
        ]);
        $doomed = (new TenantProvisioner())->workspace('Dry Run Ltd', ownerId: 607);

        DB::connection('pgsql_provisioning')->table('tenants')->where('id', $doomed)
            ->update(['delete_after' => Carbon::now()->subDay()]);

        $this->artisan('piju:purge-workspaces --test')
            ->expectsOutputToContain('would delete')
            ->assertExitCode(0);

        $this->assertTrue(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $doomed)->exists()
        );
    }

    // ── Fix batch p14l/defects 1 & 3: the create form's default plan, and
    //    what `create()` answers under the settings-panel header ─────────────

    /**
     * ⚠️ THE ASSERTION IS AGAINST THE NAMED CONSTANT, NOT `plans[0]`. Blade
     * (`new.blade.php:157`) preselects `Plans::PLUS` specifically — the
     * individual plan allows no teams at all, "a puzzling thing to hand
     * somebody who has just asked for a company" — and `Plans::keys()[0]` is
     * `INDIVIDUAL`, not `PLUS`. A `blank()` that answered "whichever plan the
     * catalogue lists first" would read as correct today only by the accident
     * of where PLUS sits in `Plans::LIMITS`; asserting against the constant,
     * with a guard that fails loudly if it is ever first by coincidence, is
     * what keeps this pinned to Blade's actual rule rather than to today's
     * ordering.
     */
    public function test_the_create_form_defaults_to_plus_by_name_not_by_catalogue_order(): void
    {
        $this->assertNotSame(
            Plans::PLUS,
            Plans::keys()[0],
            'PLUS is first in the catalogue — this test would pass by accident even with no defaultPlan sent.'
        );

        $this->actingAs($this->admin('bystander'))
            ->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/New')
                ->where('defaultPlan', Plans::PLUS));
    }

    /**
     * ⚠️ `create()` USED TO ANSWER `{ok, message, status}` UNDER THE PANEL
     * HEADER AND NOTHING ELSE — no id, no destination — so the container could
     * not reproduce the Blade redirect (`/workspace?workspace={id}` for an
     * admin of their unchanged active workspace). `$extra` now carries both.
     */
    public function test_creating_answers_the_new_workspace_id_and_its_destination_under_the_panel_header(): void
    {
        $boss = $this->provenAdmin('boss');

        $response = $this->actingAs($boss)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/workspace/new', ['name' => 'Delta Org', 'plan' => Plans::PLUS])
            ->assertOk()
            ->assertJsonPath('ok', true);

        $id = (int) DB::connection('pgsql_provisioning')->table('tenants')->where('name', 'Delta Org')->value('id');
        $this->assertNotSame(0, $id, 'The workspace was not created.');

        $response->assertJsonPath('workspaceId', $id)
            ->assertJsonPath('reload', '/workspace?workspace=' . $id);
    }

    /**
     * ⚠️ AND FOR A MEMBER, THE DESTINATION IS THIS UNGATED PAGE ITSELF —
     * `tenant.admin` on `/workspace` asks about the maker's unchanged ACTIVE
     * workspace, never the one just made, so a member is sent back to
     * `/workspace/new` exactly as the Blade redirect did.
     */
    public function test_a_member_making_one_is_sent_back_to_this_page_under_the_panel_header(): void
    {
        $hand = $this->admin('hand');

        $this->actingAs($hand)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/workspace/new', ['name' => 'Epsilon Org', 'plan' => Plans::PLUS])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/workspace/new');
    }

    /**
     * A workspace admin who has proven their address: the only kind who may invite.
     * The people they invite stay unproven.
     */
    private function provenAdmin(string $name): \App\Models\User
    {
        $user = $this->tenantAdmin($name);
        DB::table('users')->where('id', (int) $user->id)->update(['email_verified_at' => now()]);

        return $user;
    }
}
