<?php

namespace Tests\Feature;

use App\Models\AppleGrant;
use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\Auth\Social\AppleProvider;
use App\Services\TaskPurgeService;
use App\Services\TaskTimeService;
use App\Services\TenantProvisioner;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Ending an account — the reader's own, and a superadmin's.
 *
 * ⚠️ THE FAILURE THIS FILE EXISTS FOR RUNS WITH A **CORRECT** TENANT CONTEXT.
 * AGENTS.md names it: a purge built on `DELETE .. WHERE user_id = ?` is silently
 * narrowed by row-level security to the ACTIVE tenant. Rows really are deleted,
 * the count is non-zero, every blindness check passes — and the person is erased
 * from one workspace and left intact in every other. Nobody reports it,
 * because the only person who would look is the one who asked to be forgotten.
 *
 * So every test here puts the person in TWO workspaces and asserts about the
 * one the request was not sitting in.
 */
class AccountDeletionTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private int $alpha;
    private int $beta;
    private User $leaver;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 601, 'name' => 'Boss', 'email' => 'boss@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Boss'],
            ['id' => 602, 'name' => 'Leaver', 'email' => 'leaver@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Leaver'],
            ['id' => 603, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 601);
        $this->beta = $provisioner->workspace('Beta Ltd', ownerId: 601);
        $provisioner->addMember($this->alpha, 602, 'member');
        $provisioner->addMember($this->beta, 602, 'member');

        $this->leaver = User::findOrFail(602);
    }

    /**
     * ⚠️ THE ROWS GO IN EVERY WORKSPACE, NOT IN THE ACTIVE ONE. A delete
     * narrowed to the session's tenant is the failure that reports success —
     * so the fixture puts a row of theirs in both and this asserts about the one
     * the request was never sitting in.
     */
    public function test_erasure_spans_every_workspace(): void
    {
        $this->pin($this->alpha, 602);
        $this->pin($this->beta, 602);

        // The session sits in Alpha, as a request would.
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        app(AccountDeletion::class)->erase(602);

        foreach ([$this->alpha, $this->beta] as $tenant) {
            $this->assertSame(
                0,
                (int) DB::connection('pgsql_reporting')->table('space_members')
                    ->where('tenant_id', $tenant)->where('user_id', 602)->count(),
                "a row of theirs survived in tenant {$tenant}"
            );
        }

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('tenant_users')->where('user_id', 602)->count());
    }

    /**
     * ⚠️ A SUSPENDED MEMBERSHIP IS STILL ERASED, and this is the hole
     * `TenantContext::membershipsFor()` left. That answers the ACCESS question
     * and drops a suspended row, because `app.tenant_ids` is what every policy
     * reads. Spanning it would have visited every workspace EXCEPT the ones
     * they had been suspended from, deleted in each, and passed its own
     * completeness check — it never expected the ones it skipped.
     */
    public function test_erasure_reaches_an_workspace_they_were_suspended_from(): void
    {
        $this->pin($this->alpha, 602);
        $this->pin($this->beta, 602);

        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->beta)->where('user_id', 602)
            ->update(['suspended_at' => now(), 'suspended_by' => 601]);

        $this->assertNotContains(
            $this->beta,
            TenantContext::membershipsFor(602),
            'the access list must exclude it, or this proves nothing'
        );

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('space_members')
                ->where('tenant_id', $this->beta)->where('user_id', 602)->count(),
            'a suspended membership still holds everything they made there'
        );
    }

    /**
     * ⚠️ WORK THEY MERELY SIGNED OUTLIVES THEM, with the name taken off. "Who
     * created this board" is a fact about work that happened; deleting the row
     * deletes the work, and leaving the id points at nobody.
     */
    public function test_work_they_signed_survives_with_the_name_nulled(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Their board', 'visibility' => 'private',
            'owner_user_id' => 601, 'created_by' => 602,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        app(AccountDeletion::class)->erase(602);

        $row = DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->first();

        $this->assertNotNull($row, 'the board must survive its creator');
        $this->assertNull($row->created_by);
    }

    /**
     * ⚠️ AN WORKSPACE THAT WAS THEIRS ALONE GOES WITH THEM. Left behind it is
     * a tenant nobody can reach and nobody can delete — every route that would
     * asks `tenant.admin`, and there is no admin.
     */
    public function test_an_workspace_of_one_goes_with_them(): void
    {
        $only = (new TenantProvisioner())->workspace('Theirs Alone Ltd', ownerId: 602);

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('tenants')->where('id', $only)->count()
        );
        // And a workspace with other people in it does NOT.
        $this->assertSame(
            1,
            (int) DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->count()
        );
    }

    /**
     * ⚠️ THE LAST ADMIN OF A COMPANY WITH PEOPLE IN IT IS REFUSED. Every route
     * that could appoint another carries `tenant.admin`, so a workspace
     * demoted to nobody can never be administered again — its plan, its roster
     * and its invitations are all stranded.
     */
    public function test_the_last_admin_of_a_company_is_blocked(): void
    {
        $blockers = app(AccountDeletion::class)->blockers(601);

        $this->assertContains('Alpha Ltd', $blockers);
        $this->assertContains('Beta Ltd', $blockers);

        // A member is not, and neither is the sole occupant of their own.
        $this->assertSame([], app(AccountDeletion::class)->blockers(602));
    }

    /**
     * ⚠️ A LINK THEY MINTED AND NOBODY TOOK DIES WITH THEM. `created_by` is a
     * bare `bigint` with no foreign key, so nothing cascaded and neither of
     * `TaskPurgeService`'s two lists named this table: the row stayed live for
     * the rest of its fourteen days and still admitted whoever held the token,
     * with the tenant role it carried — an invitation from an account that no
     * longer exists, into a workspace whose admins have no reason to
     * distrust it.
     *
     * ⚠️ AND IT IS BETA'S LINK, WITH THE SESSION IN ALPHA. Same rule as every
     * test in this file: a delete narrowed to the active tenant is the failure
     * that reports success.
     */
    public function test_a_live_link_they_minted_dies_with_them(): void
    {
        $live = $this->invitation($this->beta, mintedBy: 602);
        $theirs = $this->invitation($this->beta, mintedBy: 601);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('invitations')->where('id', $live)->count(),
            'a live link outlived the account that minted it'
        );

        $this->assertSame(
            601,
            (int) DB::connection('pgsql_reporting')->table('invitations')
                ->where('id', $theirs)->value('created_by'),
            'somebody else\'s link must be untouched'
        );
    }

    /**
     * ⚠️ A SPENT ONE IS HISTORY AND KEEPS ITS ROW, with both names taken off.
     * It records how a person who is NOT being erased came to be a member;
     * deleting it would erase a fact about them, and make
     * `Invitations::accept()` answer `invitation_unknown` where it means
     * `invitation_used`.
     */
    public function test_a_spent_link_survives_with_both_names_nulled(): void
    {
        $minted = $this->invitation($this->beta, mintedBy: 602, acceptedBy: 601);
        $taken = $this->invitation($this->beta, mintedBy: 601, acceptedBy: 602);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        app(AccountDeletion::class)->erase(602);

        $rows = DB::connection('pgsql_reporting')->table('invitations');

        $mine = $rows->where('id', $minted)->first();
        $this->assertNotNull($mine, 'the record of how somebody joined must survive its minter');
        $this->assertNull($mine->created_by);
        $this->assertSame(601, (int) $mine->accepted_by);

        $theirs = DB::connection('pgsql_reporting')->table('invitations')->where('id', $taken)->first();
        $this->assertNotNull($theirs);
        $this->assertSame(601, (int) $theirs->created_by);
        $this->assertNull($theirs->accepted_by, 'accepted_by named a row that no longer exists');
    }

    /**
     * ⚠️ AND IT REACHES AN WORKSPACE THEY NO LONGER BELONG TO, which is why
     * this is not one more line inside the span. `WorkspaceRoster::remove()`
     * takes somebody out without touching what they minted there, so the link
     * sits in a tenant `tenant_users` no longer names — the span would never go
     * there, would report success, and `prove()` would then throw over a row it
     * had had no chance to reach, after the writes had committed.
     */
    public function test_a_link_in_an_workspace_they_left_still_goes(): void
    {
        $live = $this->invitation($this->beta, mintedBy: 602);

        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tenant_users')->where('tenant_id', $this->beta)->where('user_id', 602)->delete();
        TenantContext::clear();

        $this->assertNotContains($this->beta, TenantContext::membershipsFor(602));

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('invitations')->where('id', $live)->count(),
            'a link in a workspace the span never visits outlived the account'
        );
    }

    // ── The reader's own ────────────────────────────────────────────────────

    /**
     * ⚠️ A PERSON IN NO WORKSPACE STILL HAS ROWS, AND THE SPAN NEVER RUNS
     * FOR THEM. `TenantSpan::forUser()` returns early on an empty membership
     * list, so the callback is never called — and the proof only ever checked
     * `tenant_users` and `users`, both of which really are gone. Everything in
     * `USER_OWNED_TABLES` survived an erasure that reported success.
     */
    public function test_somebody_in_no_workspace_is_still_erased(): void
    {
        // A Category C row: the person's own, orgless, carrying no tenant_id.
        DB::table('space_pins')->insert([
            'user_id' => 602, 'space_id' => 1, 'created_at' => now(),
        ]);

        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('tenant_users')->where('tenant_id', $tenant)->where('user_id', 602)->delete();
        }
        TenantContext::clear();

        $this->assertSame([], TenantContext::membershipsFor(602));

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('space_pins')->where('user_id', 602)->count(),
            'an orgless row survived an erasure that reported success'
        );
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /**
     * ⚠️ THE PRODUCTION FAILURE OF 2026-09-04, AND THE WHOLE REASON THE SPAN NO
     * LONGER READS THE MEMBERSHIPS ALONE. Somebody was taken out of their one
     * workspace — {@see \App\Services\WorkspaceRoster::remove()}, which deletes
     * the seat, the board access and the unspent links and NOTHING they made —
     * and then deleted. The span had nothing to visit, the erasure ran with the
     * context cleared, every `FORCE ROW LEVEL SECURITY` table matched nothing,
     * and 16 tasks, 3 sections, 3 labels, a board and an alert stayed exactly
     * where they were. The account row went (`users` is unprotected), so the
     * page could not even be asked to try again.
     */
    public function test_a_row_in_a_workspace_they_were_taken_out_of_still_goes(): void
    {
        $this->pin($this->alpha, 602);
        $this->pin($this->beta, 602);

        // Out of both, exactly as the People page leaves them.
        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('tenant_users')->where('tenant_id', $tenant)->where('user_id', 602)->delete();
        }
        TenantContext::clear();

        $this->assertSame([], TenantContext::membershipsFor(602));

        app(AccountDeletion::class)->erase(602);

        foreach ([$this->alpha, $this->beta] as $tenant) {
            $this->assertSame(
                0,
                (int) DB::connection('pgsql_reporting')->table('space_members')
                    ->where('tenant_id', $tenant)->where('user_id', 602)->count(),
                "a tenant-scoped row survived in tenant {$tenant}, which no membership pointed at"
            );

            // ⚠️ AND THE NULLING TOO, which is the half a count of rows misses.
            $this->assertSame(
                0,
                (int) DB::connection('pgsql_reporting')->table('spaces')
                    ->where('tenant_id', $tenant)->where('created_by', 602)->count(),
                "a board in tenant {$tenant} is still signed by an account that no longer exists"
            );
        }
    }

    /**
     * ⚠️ A FOLLOWER OR GRANT ROW STORES THE NAME OF THE PERSON IT IS ABOUT, in
     * `activity.payload` — nulling `activity.user_id` erased only the actor. The
     * row sits in a workspace they were taken out of, so only the payload
     * itself can tell the span to go there.
     */
    public function test_no_activity_payload_names_them_afterwards(): void
    {
        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('activity')->insert([
                ['event_type' => 'follower', 'user_id' => 601, 'created_at' => now(),
                    'payload' => json_encode(['user_id' => 602, 'name' => 'Leaver', 'added' => true])],
                ['event_type' => 'space_member', 'user_id' => 601, 'created_at' => now(),
                    'payload' => json_encode(['user_id' => 602, 'name' => 'Leaver', 'role' => 'editor', 'added' => true])],
            ]);
        }

        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tenant_users')->where('tenant_id', $this->beta)->where('user_id', 602)->delete();
        TenantContext::clear();

        app(AccountDeletion::class)->erase(602);

        $left = DB::connection('pgsql_reporting')->table('activity')
            ->where(static fn ($named) => $named->whereRaw("payload->>'user_id' = '602'")->orWhereRaw("payload->>'name' = 'Leaver'"))
            ->count();

        $this->assertSame(0, $left, 'an activity row still names the erased person');
        $this->assertSame(4, DB::connection('pgsql_reporting')->table('activity')->where('user_id', 601)->count(), 'the rows themselves are the record and stay');
    }

    /**
     * An assignment names both ends by id, and an emailed task its sender by
     * address — which is theirs when they sent it. Both go, in a workspace
     * they were taken out of too; the others' rows stay as they were.
     */
    public function test_no_assignment_or_email_payload_names_them_afterwards(): void
    {
        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('activity')->insert([
                ['event_type' => 'assigned', 'user_id' => 601, 'created_at' => now(), 'payload' => json_encode(['to' => 602, 'from' => 601])],
                ['event_type' => 'unassigned', 'user_id' => 601, 'created_at' => now(), 'payload' => json_encode(['to' => null, 'from' => 602])],
                ['event_type' => 'email_inbound', 'user_id' => null, 'created_at' => now(),
                    'payload' => json_encode(['from' => 'Leaver@Example.test', 'from_name' => 'Leaver', 'received_at' => null])],
                ['event_type' => 'email_inbound', 'user_id' => null, 'created_at' => now(),
                    'payload' => json_encode(['from' => 'stays@example.test', 'from_name' => 'Stays', 'received_at' => null])],
            ]);
        }

        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tenant_users')->where('tenant_id', $this->beta)->where('user_id', 602)->delete();
        TenantContext::clear();

        app(AccountDeletion::class)->erase(602);

        $payloads = DB::connection('pgsql_reporting')->table('activity')->where('user_id', 601)->orWhere('event_type', 'email_inbound')
            ->orderBy('id')->pluck('payload')->map(static fn ($p) => json_decode((string) $p, true))->all();

        $this->assertCount(8, $payloads, 'the rows themselves are the record and stay');

        foreach ($payloads as $payload) {
            $this->assertNotContains(602, [$payload['to'] ?? null, $payload['from'] ?? null], 'an assignment still names the erased person');
            $this->assertNotSame('leaver@example.test', strtolower((string) ($payload['from'] ?? '')), 'an emailed task still names the erased sender');
            $this->assertNotSame('Leaver', $payload['from_name'] ?? null);
        }

        $this->assertSame(2, collect($payloads)->where('from', 601)->count(), "the assigner's own id stays");
        $this->assertSame(2, collect($payloads)->where('from', 'stays@example.test')->count(), "another sender's rows stay");
    }

    /**
     * ⚠️ THE PROOF COVERS EVERY TABLE THE PURGE TOUCHED, not just the two this
     * class deletes itself. AGENTS.md's rule is that erasure PROVES nothing of
     * theirs survives; proving two of twenty passed a leftover row.
     *
     * ⚠️ AND THE PURGE IS STUBBED OUT TO PROVE IT. Every way of leaving a row
     * behind by hand is now reached by the span — which is the fix — so the
     * only honest way to ask whether the tripwire still works is to make the
     * sweep do nothing and watch the erasure refuse to report success.
     */
    public function test_the_proof_refuses_a_row_the_purge_left_behind(): void
    {
        $this->pin($this->alpha, 602);

        $this->app->bind(TaskPurgeService::class, fn ($app) => new class(
            $app->make(\App\Services\ViewPreference::class),
            $app->make(\App\Services\ColumnPreference::class),
            $app->make(\App\Services\ViewState::class),
            $app->make(\App\Services\TaskSavedViewService::class)
        ) extends TaskPurgeService {
            public function purgeUser(int $userId): array
            {
                return ['deleted' => [], 'cleared' => []];
            }
        });

        $this->expectException(\RuntimeException::class);

        app(AccountDeletion::class)->erase(602);
    }

    /** ⚠️ THE ADDRESS IS TYPED, AND A WRONG ONE DELETES NOTHING. */
    public function test_the_wrong_address_deletes_nothing(): void
    {
        $this->actingAs($this->leaver)
            ->post('/account/delete', ['email' => 'somebody@else.test'])
            ->assertSessionHasErrors('email');

        $this->assertSame(1, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /** And the right one ends it, in every workspace, and signs them out. */
    public function test_the_reader_ends_their_own_account(): void
    {
        $this->pin($this->beta, 602);

        $this->actingAs($this->leaver)
            ->post('/account/delete', ['email' => 'Leaver@example.test '])
            ->assertRedirect('/');

        $this->assertGuest();
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('space_members')->where('user_id', 602)->count()
        );
    }

    /**
     * ⚠️ THE DIALOG IS ANSWERED IN JSON, AND A REFUSAL SAYS SO. The Account tab
     * is opened as a dialog — its capture listener
     * (`resources/js/web/settings/capture.ts`) intercepts any href carrying
     * `/account` — and that dialog fetches the submit expecting JSON: a 302 it
     * follows to HTML makes `response.json()` throw, and the catch substitutes
     * `{ok: response.ok}`. A MISTYPED ADDRESS was reported as a success, on the
     * one control in this product with no undo.
     */
    public function test_the_dialog_is_told_a_refusal_is_a_refusal(): void
    {
        $this->actingAs($this->leaver)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/account/delete', ['email' => 'somebody@else.test'])
            ->assertStatus(422)
            ->assertJsonPath('ok', false)
            ->assertJsonPath('status', 'danger')
            ->assertJsonPath('message', __('profile.delete_account_mismatch'))
            // ⚠️ AND IT NAMES THE FIELD, which it did not until the React
            // dialog crossed this tab. The full page has always been sent back
            // with `withErrors(['email' => …])` and draws it beside the box
            // that was mistyped; the panel got a message for a toast and
            // nothing for the field. `useSettingsForm` reads `errors`.
            ->assertJsonPath('errors.email.0', __('profile.delete_account_mismatch'));

        $this->assertSame(1, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertAuthenticated();
    }

    /**
     * ⚠️ AND A DELETION ANSWERS WITH `reload`, the one instruction that dialog
     * honours by navigating. The pane cannot redraw itself: the tab it would
     * re-fetch belongs to an account that no longer exists.
     */
    public function test_the_dialog_is_sent_away_after_a_deletion(): void
    {
        $this->actingAs($this->leaver)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/account/delete', ['email' => 'leaver@example.test'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/');

        $this->assertGuest();
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /** ⚠️ AND THE LAST ADMIN IS REFUSED HERE TOO, by name. */
    public function test_the_last_admin_cannot_end_their_own_account(): void
    {
        $this->actingAs(User::findOrFail(601))
            ->post('/account/delete', ['email' => 'boss@example.test'])
            ->assertSessionHasErrors('email');

        $this->assertSame(1, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 601)->count());
    }

    // ── The superadmin's ────────────────────────────────────────────────────

    /**
     * ⚠️ SUSPENDING WRITES `users.is_active`, WHICH IS NOT THE ROSTER'S
     * SUSPENSION. This one is the product's — sign-in, passkeys, the password
     * reset and the directory all already read it — and the workspace's is
     * `tenant_users.suspended_at`, which leaves the account working elsewhere.
     */
    public function test_a_superadmin_suspends_and_lets_back_in(): void
    {
        $root = User::findOrFail(603);

        $this->actingAs($root)->post('/system/users/602/suspend', ['suspended' => 1])->assertRedirect();
        $this->assertFalse((bool) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->value('is_active'));

        // ⚠️ AND THE MEMBERSHIPS ARE UNTOUCHED. A product suspension is not a
        // roster change; lifting it must put them back exactly where they were.
        $this->assertCount(2, TenantContext::membershipsFor(602));

        $this->actingAs($root)->post('/system/users/602/suspend', ['suspended' => 0])->assertRedirect();
        $this->assertTrue((bool) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->value('is_active'));
    }

    /**
     * ⚠️ AND THE FLASH SAYS WHAT WENT WITH THEM. Deleting an account deletes
     * every workspace it was the only member of — whole customers, boards and
     * tasks and all, cascaded from one `tenants` row — and the page reported
     * that as "the account is gone" and nothing else.
     */
    public function test_the_page_says_which_workspaces_went_with_the_account(): void
    {
        (new TenantProvisioner())->workspace('Theirs Alone Ltd', ownerId: 602);

        $this->actingAs(User::findOrFail(603))
            ->post('/system/users/602/delete', ['email' => 'leaver@example.test'])
            ->assertRedirect('/system/users');

        $this->assertSame(
            trans_choice('app.system_user_deleted_with_workspaces', 1, ['count' => 1]),
            session('flash.message')
        );
    }

    /** And they may delete somebody, spanning every workspace. */
    public function test_a_superadmin_deletes_an_account(): void
    {
        $this->pin($this->alpha, 602);
        $this->pin($this->beta, 602);

        $this->actingAs(User::findOrFail(603))
            ->post('/system/users/602/delete', ['email' => 'leaver@example.test'])
            ->assertRedirect('/system/users');

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('space_members')->where('user_id', 602)->count()
        );
    }

    /**
     * ⚠️ NOT THEIR OWN, EITHER VERB. A superadmin suspending themselves is
     * locked out of the screen that would undo it, and one deleting themselves
     * takes the product's administrator with them — the rule `piju:superadmin`
     * already states about revoking the last one.
     */
    public function test_a_superadmin_may_not_delete_themselves(): void
    {
        $this->actingAs(User::findOrFail(603))
            ->post('/system/users/603/delete', ['email' => 'root@example.test'])
            ->assertRedirect();

        $this->assertSame(1, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 603)->count());
    }

    /** ⚠️ AND A CUSTOMER REACHES NONE OF IT — the section is superadmin-only. */
    public function test_the_page_and_its_verbs_are_superadmin_only(): void
    {
        $this->actingAs($this->leaver)->get('/system/users')->assertForbidden();
        $this->actingAs($this->leaver)->post('/system/users/601/suspend', ['suspended' => 1])->assertForbidden();
        $this->actingAs($this->leaver)
            ->post('/system/users/601/delete', ['email' => 'boss@example.test'])
            ->assertForbidden();

        $this->assertTrue((bool) DB::connection('pgsql_reporting')->table('users')->where('id', 601)->value('is_active'));
    }

    /** The page lists them, with the two verbs. */
    public function test_the_page_lists_accounts(): void
    {
        $response = $this->actingAs(User::findOrFail(603))->get('/system/users')->assertOk();

        $byId = $this->peopleById($response);

        $this->assertSame('leaver@example.test', $byId[602]['email']);
        // The two verbs: suspend is always offered, and so is delete once the
        // typed-address dialog is asked for.
        $this->assertNotNull($byId[602]['verbs']);
        $this->assertNotNull($byId[602]['verbs']['delete']);
        $this->assertSame(
            __('app.system_user_delete_confirm', ['email' => 'leaver@example.test']),
            $byId[602]['verbs']['delete']['typedLabel']
        );

        // Not against themselves.
        $this->assertNull($byId[603]['verbs']);
    }

    /**
     * ⚠️ THREE COLUMNS THAT ANSWER "IS THIS ACCOUNT ANYTHING". A registration
     * nobody ever came back to, and an account that has been here a year, look
     * identical in a list of names and addresses — and the tier says what the
     * account reaches without opening the Usage page.
     *
     * ⚠️ THE TIER IS THE BEST OF THEIR WORKSPACES, NOT THE FIRST. A plan
     * belongs to a workspace and this person is in two, so the fixture puts
     * the cheaper one first: taking `[0]` would print Individual for somebody
     * with a Plus workspace, which is the failure this arrangement catches.
     */
    public function test_the_page_says_when_an_account_was_made_when_it_last_got_in_and_what_it_reaches(): void
    {
        DB::connection('pgsql_provisioning')->table('tenants')
            ->where('id', $this->alpha)->update(['plan' => Plans::INDIVIDUAL]);
        DB::connection('pgsql_provisioning')->table('tenants')
            ->where('id', $this->beta)->update(['plan' => Plans::PLUS]);

        $made = now()->subMonths(3);
        $seen = now()->subDay();

        DB::connection('pgsql_provisioning')->table('users')->where('id', 602)
            ->update(['created_at' => $made, 'last_login_at' => $seen]);

        $response = $this->actingAs(User::findOrFail(603))->get('/system/users')->assertOk();

        $byId = $this->peopleById($response);

        $this->assertSame(Formatter::date($made), $byId[602]['created']);
        $this->assertSame(Formatter::date($seen, true), $byId[602]['lastLogin']);
        $this->assertSame(__(Plans::label(Plans::PLUS)), $byId[602]['tier']['label']);
        $this->assertTrue($byId[602]['tier']['chip']);

        // ⚠️ ROOT IS IN NO WORKSPACE AND HAS NEVER SIGNED IN, which is what
        // makes both of these a state the page really draws rather than a
        // branch nothing reaches: the account exists, the columns are empty
        // facts, and an empty cell would read as a column that failed to load.
        $this->assertSame(__('app.system_user_last_login_never'), $byId[603]['lastLogin']);
        $this->assertSame(__('app.system_user_tier_none'), $byId[603]['tier']['label']);
        $this->assertFalse($byId[603]['tier']['chip']);

        // ⚠️ THE TIER MUST BE THE BEST WORKSPACE THEY ARE IN, NOT THE FIRST —
        // the fixture puts the cheaper plan first, so taking `[0]` would print
        // Individual for somebody with a Plus workspace too.
        $this->assertNotSame(__(Plans::label(Plans::INDIVIDUAL)), $byId[602]['tier']['label']);
    }

    /**
     * ⚠️ THE SUPERADMIN TYPES THE ADDRESS TOO. The button is in a table row
     * among many and the dialog is opened by whichever row was pressed, so two
     * clicks one row out is a permanent erasure of the wrong person.
     */
    public function test_a_superadmin_delete_without_the_address_does_nothing(): void
    {
        foreach ([[], ['email' => 'boss@example.test'], ['email' => '']] as $body) {
            $this->actingAs(User::findOrFail(603))
                ->post('/system/users/602/delete', $body)
                ->assertRedirect();
        }

        $this->assertSame(1, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /**
     * One invitation in one workspace, written through the tenant context.
     *
     * ⚠️ THE TOKEN IS RANDOM PER ROW because `token_hash` is uniquely indexed —
     * a fixed one makes the second call in a test fail on 23505 rather than on
     * the thing being asserted.
     *
     * @param int $tenant
     * @param int $mintedBy
     * @param int|null $acceptedBy Null leaves it live, which is the dangerous shape.
     * @return int
     */
    /**
     * ⚠️ HOURS NO LONGER REFUSE A DELETION — App Store guideline 5.1.1(v). The
     * owner's decision (2026-10-16): in a workspace that outlives the person
     * the hours stay, with `user_id` nulled, and the timesheet still counts
     * them. Asserted in the workspace the superadmin is NOT in, because the
     * nulling is a write RLS narrows to the active tenant.
     */
    public function test_an_account_with_logged_hours_is_deleted_and_the_hours_stay_unnamed(): void
    {
        $this->hours($this->beta, 602);

        $this->assertNotContains($this->beta, TenantContext::membershipsFor(603));

        $this->actingAs(User::findOrFail(603))
            ->post('/system/users/602/delete', ['email' => 'leaver@example.test'])
            ->assertRedirect('/system/users');

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());

        $left = DB::connection('pgsql_reporting')->table('time_entries')->where('tenant_id', $this->beta)->get();
        $this->assertCount(1, $left, 'the hours went with the person who logged them');
        $this->assertNull($left[0]->user_id);
        $this->assertNull($left[0]->created_by);
        $this->assertSame(30, (int) $left[0]->minutes);
    }

    /** ⚠️ AND THE READER'S OWN DIALOG — the path the phone uses — ends it too. */
    public function test_the_reader_ends_their_own_account_with_logged_hours(): void
    {
        $this->hours($this->alpha, 602);

        $this->actingAs($this->leaver)
            ->post('/account/delete', ['email' => 'leaver@example.test'])
            ->assertSessionHasNoErrors();

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());

        // The timesheet still totals them, read as a colleague who stayed.
        TenantContext::apply([$this->alpha], $this->alpha);
        $this->assertSame(30, app(TaskTimeService::class)->totalForTask(1));
        $this->assertSame(1, DB::table('time_entries')->whereNull('user_id')->count());
        TenantContext::clear();
    }

    /** Hours in a workspace that was theirs alone go with the workspace. */
    public function test_hours_in_a_workspace_of_one_go_with_it(): void
    {
        $only = (new TenantProvisioner())->workspace('Theirs Alone Ltd', ownerId: 602);
        $this->hours($only, 602);

        app(AccountDeletion::class)->erase(602);

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('time_entries')->where('tenant_id', $only)->count());
    }

    /** The list offers the delete verb on an account with hours; nothing marks it. */
    public function test_the_page_offers_deletion_over_logged_hours(): void
    {
        $this->hours($this->beta, 602);

        $byId = $this->peopleById($this->actingAs(User::findOrFail(603))->get('/system/users')->assertOk());

        $this->assertNotNull($byId[602]['verbs']['delete']);
        $this->assertArrayNotHasKey('blocked', $byId[602]);
    }

    /** The console anonymises the hours the same way, and reports nothing kept. */
    public function test_the_console_erases_and_anonymises_the_hours(): void
    {
        $this->hours($this->beta, 602);

        $this->artisan('piju:erase-account', ['user' => 602])
            ->doesntExpectOutputToContain('kept, not erased')
            ->assertExitCode(0);

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertSame(
            1,
            (int) DB::connection('pgsql_reporting')->table('time_entries')->whereNull('user_id')->count()
        );
    }

    /**
     * ⚠️ SIGN IN WITH APPLE IS REVOKED — App Store guideline 5.1.1(v) — under
     * the client that issued the token, and the grant row goes with them.
     */
    public function test_their_apple_grant_is_revoked_at_apple(): void
    {
        $this->appleConfigured();
        Http::fake([AppleProvider::REVOKE_URI => Http::response('', 200)]);
        AppleGrant::create(['user_id' => 602, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.apple-refresh']);

        app(AccountDeletion::class)->erase(602);

        Http::assertSent(fn ($request): bool => $request->url() === AppleProvider::REVOKE_URI
            && $request['token'] === 'r.apple-refresh'
            && $request['client_id'] === 'app.piju.web'
            && $request['token_type_hint'] === 'refresh_token'
            && is_string($request['client_secret']) && $request['client_secret'] !== '');
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('apple_grants')->count());
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /** ⚠️ APPLE SAYING NO, OR NOT ANSWERING, NEVER KEEPS THE ACCOUNT. */
    public function test_a_failed_revocation_does_not_stop_the_deletion(): void
    {
        $this->appleConfigured();
        Http::fake([AppleProvider::REVOKE_URI => Http::response(['error' => 'invalid_client'], 400)]);
        AppleGrant::create(['user_id' => 602, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.apple-refresh']);

        $this->actingAs($this->leaver)
            ->post('/account/delete', ['email' => 'leaver@example.test'])
            ->assertSessionHasNoErrors();

        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('apple_grants')->count());
    }

    /** With no Apple key configured — production today — nothing is sent. */
    public function test_no_apple_config_sends_nothing(): void
    {
        Config::set('social.providers.apple.private_key', '');
        Http::fake();
        AppleGrant::create(['user_id' => 602, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.apple-refresh']);

        app(AccountDeletion::class)->erase(602);

        Http::assertNothingSent();
        $this->assertSame(0, (int) DB::connection('pgsql_reporting')->table('users')->where('id', 602)->count());
    }

    /**
     * ⚠️ THEIR CALENDAR AND THEIR REFRESH TOKEN GO, AND THE EVENTS BENEATH THEM
     * NAME NOBODY. `google_calendars` and `google_events` carry `account_id`
     * and no user column at all, so every sweep that reads person-columns —
     * including the guard that walks the schema — passes over them. Deleting
     * `google_accounts` alone left a person's whole calendar in the database
     * keyed to an id nothing pointed at.
     */
    public function test_the_calendar_under_their_google_account_goes_with_it(): void
    {
        $account = (int) DB::table('google_accounts')->insertGetId([
            'user_id' => 602, 'account_email' => 'leaver@gmail.test',
            'refresh_token' => 'secret', 'scope' => '',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $calendar = (int) DB::table('google_calendars')->insertGetId([
            'account_id' => $account, 'google_calendar_id' => 'primary',
            'summary' => 'Theirs', 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('google_events')->insert([
            'account_id' => $account, 'calendar_id' => $calendar,
            'google_event_id' => 'evt-1', 'title' => 'Dentist',
            'start_date' => '2026-09-04', 'end_date' => '2026-09-04',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        app(AccountDeletion::class)->erase(602);

        foreach (['google_accounts' => 'user_id', 'google_calendars' => 'account_id', 'google_events' => 'account_id'] as $table => $column) {
            $this->assertSame(
                0,
                (int) DB::connection('pgsql_reporting')->table($table)
                    ->where($column, $table === 'google_accounts' ? 602 : $account)->count(),
                "{$table} outlived the account it hung off"
            );
        }
    }

    /**
     * ⚠️ AN ERASURE THAT FAILED PART-WAY CANNOT BE RETRIED FROM THE PAGE, which
     * is what `piju:erase-account` is for. The row deletions commit and the
     * proof runs after them, so a proof that throws leaves no `users` row —
     * and the screen answers `system_user_unknown` to every attempt after that.
     */
    public function test_the_command_finishes_an_erasure_that_was_left_half_done(): void
    {
        $this->pin($this->beta, 602);

        // The state 2026-09-04 was found in: the account gone, the memberships
        // gone, and everything they made still sitting in a workspace.
        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('tenant_users')->where('tenant_id', $tenant)->where('user_id', 602)->delete();
        }
        TenantContext::clear();
        DB::table('users')->where('id', 602)->delete();

        $this->artisan('piju:erase-account', ['user' => 602, '--test' => true])
            ->expectsOutputToContain('space_members.user_id: 1')
            ->assertExitCode(0);

        $this->assertSame(
            1,
            (int) DB::connection('pgsql_reporting')->table('space_members')->where('user_id', 602)->count(),
            '--test wrote something'
        );

        $this->artisan('piju:erase-account', ['user' => 602])->assertExitCode(0);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('space_members')->where('user_id', 602)->count()
        );
        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('spaces')->where('created_by', 602)->count()
        );
    }

    /**
     * The `/system/users` list's `people` prop, keyed by account id.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE. An Inertia
     * response is a root `<div>` carrying the props as escaped JSON, and an
     * address that used to be an `assertSee` target keeps appearing there
     * whether the table draws it or not. Reading the prop is the only
     * assertion that means what the old one meant. See
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` helpers, the
     * worked example this follows.
     *
     * @return array<int, array<string, mixed>>
     */
    private function peopleById(\Illuminate\Testing\TestResponse $response): array
    {
        $byId = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$byId): void {
            $page->component('System/Users');

            foreach ((array) $page->toArray()['props']['people'] as $row) {
                $byId[(int) $row['id']] = $row;
            }
        });

        return $byId;
    }

    private function appleConfigured(): void
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        openssl_pkey_export($key, $pem);

        Config::set('social.providers.apple', [
            'label' => 'Apple', 'client_id' => 'app.piju.web', 'team_id' => 'TEAMID1234',
            'key_id' => 'KEYID5678', 'private_key' => $pem,
        ]);
    }

    /**
     * One logged hour, in a workspace, written through the tenant context.
     *
     * @param int $tenant
     * @param int $userId
     * @return void
     */
    private function hours(int $tenant, int $userId): void
    {
        TenantContext::apply([$tenant], $tenant);

        DB::table('time_entries')->insert([
            'task_id' => 1, 'user_id' => $userId, 'minutes' => 30,
            'entry_date' => '2026-09-04', 'created_by' => $userId, 'created_at' => now(),
        ]);

        TenantContext::clear();
    }

    private function invitation(int $tenant, int $mintedBy, ?int $acceptedBy = null): int
    {
        TenantContext::apply([$tenant], $tenant);

        return (int) DB::table('invitations')->insertGetId([
            'tenant_id' => $tenant,
            'token_hash' => hash('sha256', bin2hex(random_bytes(16))),
            'role' => 'member',
            'email' => null,
            'created_by' => $mintedBy,
            'expires_at' => now()->addDays(14),
            'accepted_by' => $acceptedBy,
            'accepted_at' => $acceptedBy === null ? null : now(),
            'created_at' => now(),
        ]);
    }

    /**
     * One row of theirs in one workspace, written through the tenant context
     * so it lands under the policies the pages run under.
     *
     * ⚠️ `space_members` AND NOT `space_pins`, WHICH IS THE WHOLE POINT. A pin
     * is Category C — the person's own and orgless, so it carries no
     * `tenant_id` and row-level security never narrows it. Asserting on one
     * would have proved nothing about the failure this file is written for: a
     * delete narrowed to the active tenant. A membership IS tenant-scoped, so
     * a sweep that visited one workspace leaves the other's behind.
     */
    private function pin(int $tenant, int $userId): void
    {
        TenantContext::apply([$tenant], $tenant);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Board ' . $tenant, 'visibility' => 'private',
            'owner_user_id' => $userId, 'created_by' => $userId,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => $userId, 'role' => 'editor',
            'created_by' => $userId, 'created_at' => now(),
        ]);
    }
}
