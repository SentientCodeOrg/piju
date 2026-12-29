<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Settings › Workspace: starting one, and the people in it.
 *
 * Three things the product could not do until now, and each one had the same
 * shape — a table the schema has carried since the first migration with no
 * request that writes it, so the only remedy was a shell on the production
 * database:
 *
 *  1. **Nothing made a workspace.** Registration makes a PERSONAL one and
 *     stops. `TenantProvisioner::workspace()` had exactly one caller,
 *     `workspaceForProvider()`, reached only by somebody arriving over SSO —
 *     so the first person at a new company had no way to have one.
 *  2. **Nothing listed who was in one.** `tenant_users.role` decided settings
 *     and billing and no screen showed it, so a role granted by a link minted
 *     weeks ago could not be corrected in either direction.
 *  3. **Nothing took anybody out.** Somebody who left the company kept their
 *     teams, kept every board those teams reached, and kept costing a seat.
 *
 * ⚠️ AND THE TWO THAT WOULD GO WRONG QUIETLY ARE THE LAST ADMIN AND THE
 * LEFTOVERS. A workspace demoted to nobody cannot invite anybody, because
 * every route that would is `tenant.admin`; and a removal that drops
 * `tenant_users` alone LOOKS complete — row-level security hides the
 * workspace from them the same instant — while leaving a seat billed and a
 * direct board grant that comes back in full the day they accept a new link.
 */
class WorkspaceRosterTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    // ── Starting one ────────────────────────────────────────────────────────

    /**
     * ⚠️ THE FORM IS A PAGE OF THE COLLABORATION SECTION, AND THE ROUTE IS WHY
     * IT CAN BE. It is the one write in the workspace block outside
     * `tenant.admin`, because it acts on no workspace — and it was drawn
     * first on Settings › Workspace, which every route in that group refuses
     * to a member, then on Settings › Account, where it sat between a photo and
     * a list of linked accounts while the section about running companies said
     * nothing about how to get one. Its own GET is ungated too, which is what
     * makes drawing it here safe.
     *
     * ⚠️ A DOM ID PROVED REACHABILITY ON THE BLADE PAGE; ON THE INERTIA ONE
     * REACHABILITY IS THE COMPONENT ITSELF. `id="workspace-new-form"` and
     * `id="tasks-workspace-create"` were never data — nothing a controller's
     * props carry — so what is left for a Feature test to prove is that each
     * page still answers as the right screen, and that the create form's own
     * screen is not ALSO rendered from somewhere it should not be. Whether
     * the New screen's own Tier A view actually draws a form with those ids
     * is `packages/ui/__tests__/app/workspace/NewView.test.tsx`'s job,
     * not this one's.
     */
    public function test_the_collaboration_section_is_where_one_is_started(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/New')
                ->where('workspaceId', 0));

        // ⚠️ THE BUTTON IS BESIDE THE PICKER ON EVERY PAGE OF THE SECTION, which
        // is what makes the create reachable from wherever the reader is
        // standing rather than only from the page it lives on — proved here by
        // the General screen answering at all.
        $this->actingAs($boss)->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/Workspace/General'));

        // ⚠️ AND IT IS DRAWN IN ONE PLACE, NOT TWO. The Account tab carried a
        // copy of this form, and of the workspace list above it, which is the
        // same control on two screens — how they drift. `/account/profile` is
        // untouched by this page, so its raw markup is still the right thing
        // to check.
        $this->assertStringNotContainsString(
            'id="workspace-new-form"',
            $this->actingAs($boss)->get('/account/profile')->assertOk()->getContent()
        );
    }

    /**
     * ⚠️ THE PICKER SHOWS THE WORKSPACE THAT DOES NOT EXIST YET, chosen, and
     * its option is `disabled` so nothing can submit it. `chosenWorkspace()`
     * checks the asked-for id against `app.tenant_ids` and falls back to the
     * ACTIVE one when it is not in there — so a `?workspace=0` does not fail, it
     * quietly answers about a different company.
     */
    public function test_the_picker_offers_the_workspace_being_made(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                // ⚠️ THE PICKER IS CHROME, SHARED ON EVERY INERTIA PAGE — see
                // `App\Services\Chrome::section()`'s `picker()` — never a
                // People/New prop of its own. The provisional row must be
                // `disabled` (so Show with it still selected asks for no
                // `?workspace=` at all: R2) as well as named.
                ->where('chrome.section.picker.options', fn ($options): bool => collect($options)
                    ->contains(fn (array $option): bool => $option['id'] === 0
                        && $option['name'] === __('app.workspace_unnamed')
                        && $option['disabled'] === true)));
    }

    /**
     * ⚠️ A MEMBER OF THEIR ACTIVE WORKSPACE STARTS ONE, which is the whole
     * point of the route being ungated and was impossible while the form was
     * behind the gate. Both halves are ungated now: the GET that draws the form
     * and the POST that acts on it.
     *
     * ⚠️ AND THE ANSWER GOES BACK TO THIS PAGE RATHER THAN TO THE NEW
     * WORKSPACE. The create deliberately does not move the default, so their
     * ACTIVE workspace is still the one they do not run — and
     * `/workspace?workspace=<new>` asks `tenant.admin` about that unchanged one.
     */
    public function test_a_member_of_their_active_workspace_can_start_one(): void
    {
        $hand = $this->admin('hand');    // a member of the fixture workspace

        $this->actingAs($hand)->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/Workspace/New'));

        $this->actingAs($hand)
            ->post('/workspace/new', ['name' => 'Their Own Ltd', 'plan' => Plans::PLUS])
            ->assertRedirect('/workspace/new');

        $made = DB::connection('pgsql_provisioning')->table('tenants')
            ->where('name', 'Their Own Ltd')->first();

        $this->assertNotNull($made, 'A member could not start a workspace of their own.');
        $this->assertSame(
            'admin',
            (string) DB::connection('pgsql_provisioning')->table('tenant_users')
                ->where('tenant_id', (int) $made->id)
                ->where('user_id', (int) $hand->id)
                ->value('role')
        );
    }

    /**
     * ⚠️ THE WORKSPACES TABLE IS DRAWN FOR SOMEBODY IN MORE THAN ONE, and
     * the provisional row must not be counted towards that. `blank()` appends
     * the workspace being made to the same list, so a plain `count() > 1`
     * was met by a reader who has exactly ONE — and they were shown the
     * heading, the paragraph explaining what a default is, and a one-row table
     * whose only cell says "Your default" with nothing to press.
     */
    public function test_the_workspaces_table_is_not_drawn_for_a_single_workspace(): void
    {
        // `hand` is a member of the fixture workspace and nothing else.
        //
        // ⚠️ THE VIEW'S OWN GUARD — "drawn only when there is more than one"
        // — is Tier A's now, not backend-observable. What the controller
        // owns is the DATA: exactly the reader's one real workspace, with no
        // provisional row folded into it.
        $this->actingAs($this->admin('hand'))
            ->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('held', 1)
                // The picker still names both, which is what it is for.
                ->where('chrome.section.picker.options', fn ($options): bool => collect($options)
                    ->contains(fn (array $option): bool => $option['id'] === 0
                        && $option['name'] === __('app.workspace_unnamed'))));
    }

    /**
     * ⚠️ THE CREATOR IS ITS ADMIN, AND THE PLAN'S LIMITS ARE WRITTEN WITH IT.
     * Both columns are what every check reads; a plan stored without them is
     * the failure that looks exactly like success, and a workspace created
     * with nobody in it is one nobody can ever reach.
     */
    public function test_an_workspace_is_created_with_its_maker_as_admin(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/new', ['name' => 'Second Ltd', 'plan' => Plans::PLUS])
            ->assertRedirect();

        $row = DB::connection('pgsql_provisioning')->table('tenants')->where('name', 'Second Ltd')->first();

        $this->assertNotNull($row, 'No workspace was created.');
        $this->assertSame(Plans::PLUS, (string) $row->plan);
        $this->assertSame(Plans::maxTeams(Plans::PLUS), (int) $row->max_teams);
        // Plus has no seat ceiling, and null is how the column says so.
        $this->assertNull($row->max_admins);
        // Not a personal workspace, whatever the maker's own one is.
        $this->assertNull($row->personal_for_user_id);

        $this->assertSame(
            'admin',
            (string) DB::connection('pgsql_provisioning')->table('tenant_users')
                ->where('tenant_id', (int) $row->id)
                ->where('user_id', (int) $boss->id)
                ->value('role')
        );
    }

    /**
     * ⚠️ IT DOES NOT MOVE THE DEFAULT, and that is the assertion, not a detail.
     * Making a workspace and deciding where every create with no board
     * lands are two decisions; taking the second silently would redirect the
     * maker's next task into a company with no boards in it.
     */
    public function test_creating_one_does_not_move_the_default_workspace(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/new', ['name' => 'Third Ltd', 'plan' => Plans::PLUS])
            ->assertRedirect();

        $made = (int) DB::connection('pgsql_provisioning')->table('tenants')
            ->where('name', 'Third Ltd')->value('id');

        // ⚠️ THE ASSERTION IS ABOUT WHAT WAS KEPT, NOT ABOUT THE SESSION, for
        // the reason `WorkspaceSettingsTest` gives about the switch: the
        // default outlives the session by design, and `SetTenantContext`
        // rebuilds `active_tenant_id` on every request from the membership
        // list, so a session holding a number proves nothing about what was
        // stored.
        $this->assertNotSame($made, DefaultWorkspace::for((int) $boss->id));
    }

    public function test_an_unknown_plan_is_refused_by_the_catalogue(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/new', ['name' => 'Nope Ltd', 'plan' => 'enterprise'])
            ->assertSessionHasErrors('plan');

        $this->assertFalse(
            DB::connection('pgsql_provisioning')->table('tenants')->where('name', 'Nope Ltd')->exists()
        );
    }

    public function test_a_nameless_workspace_is_refused(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/new', ['plan' => Plans::PLUS])
            ->assertSessionHasErrors('name');
    }

    // ── The roster ──────────────────────────────────────────────────────────

    /**
     * ⚠️ THE PROPS BUDGET (§3.6 of the work-surfaces plan), AT A ROSTER
     * BIGGER THAN ANY FIXTURE. `DevSeeder` exercises People once, at a
     * handful of rows, and a seeded assertion at that size would go green no
     * matter how heavy each row was made — every member row here carries a
     * finished `removeConfirm` sentence with their name already inside it,
     * which is the one shape on this screen that grows with the roster
     * rather than with the product. 200 members is well past any real
     * workspace on the product today.
     */
    public function test_the_props_stay_inside_the_budget_at_two_hundred_members(): void
    {
        $boss = $this->tenantAdmin('boss');

        $users = [];
        $memberships = [];

        for ($i = 0; $i < 200; $i++) {
            $id = 10000 + $i;
            $users[] = [
                'id' => $id,
                'name' => 'Member ' . $i,
                'email' => 'member' . $i . '@example.test',
                'password' => 'x',
            ];
            $memberships[] = [
                'tenant_id' => self::TENANT,
                'user_id' => $id,
                'role' => TenantRole::MEMBER,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        DB::connection('pgsql_provisioning')->table('users')->insert($users);

        TenantContext::apply([self::TENANT], self::TENANT);
        DB::table('tenant_users')->insert($memberships);

        $response = $this->actingAs($boss)->get('/workspace/people')->assertOk();

        $bytes = strlen((string) json_encode($response->viewData('page')));
        $this->assertLessThan(200 * 1024, $bytes, 'the People props crossed the 200 kB budget at 200 members');
    }

    /**
     * ⚠️ THE ROSTER IS ONE WORKSPACE'S, NOT THE READER'S WHOLE MEMBERSHIP.
     * The SELECT policy on `tenant_users` is `tenant_id = ANY (app.tenant_ids)`
     * — every workspace the reader belongs to — so a query that left the
     * filtering to it would answer "who is in this workspace" with the union
     * of all of them, and the other company's names would look exactly like
     * this one's.
     */
    public function test_the_roster_lists_this_workspace_and_not_the_other_one(): void
    {
        $boss = $this->tenantAdmin('boss');
        $this->admin('colleague');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 501, 'name' => 'Faraway', 'email' => 'faraway@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $elsewhere = $provisioner->workspace('Elsewhere Ltd', ownerId: 501);
        $provisioner->addMember($elsewhere, (int) $boss->id, 'member');

        $this->actingAs($boss)->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People')
                ->has('members', 2)
                ->where('members', fn ($members): bool => collect($members)
                    ->pluck('email')
                    ->contains('colleague@example.test')
                    && !collect($members)->pluck('email')->contains('faraway@example.test')));
    }

    public function test_an_admin_changes_somebody_else_s_role(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->admin('colleague');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $colleague->id,
                'role' => TenantRole::ADMIN,
            ])
            ->assertRedirect();

        $this->assertSame(TenantRole::ADMIN, $this->roleOf((int) $colleague->id));
    }

    /**
     * ⚠️ THE RULE `piju:superadmin` FOLLOWS ONE SCOPE UP. Every route that
     * could put the workspace right — the settings tab, the teams tab, the
     * invitation form — is `tenant.admin`, so a workspace demoted to nobody
     * cannot invite an admin back in. The refusal is cheap; the recovery is a
     * shell on the production database.
     */
    public function test_the_last_admin_cannot_be_demoted(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $boss->id,
                'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $flash): bool => $flash['type'] === 'error');

        $this->assertSame(TenantRole::ADMIN, $this->roleOf((int) $boss->id));
    }

    /** And with a second admin standing there, the same demotion goes through. */
    public function test_an_admin_may_step_down_once_somebody_else_runs_it(): void
    {
        $boss = $this->tenantAdmin('boss');
        $heir = $this->tenantAdmin('heir');

        $this->actingAs($heir)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $boss->id,
                'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertSame(TenantRole::MEMBER, $this->roleOf((int) $boss->id));
    }

    /**
     * ⚠️ MEMBERSHIP OF THIS WORKSPACE, NOT `exists:users,id`. Reads span
     * every workspace the admin belongs to, so an id lifted out of another
     * one's roster satisfies a plain existence rule perfectly.
     */
    public function test_somebody_in_another_workspace_is_refused(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 502, 'name' => 'Outsider', 'email' => 'outsider@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->workspace('Outside Ltd', ownerId: 502);

        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => 502,
                'role' => TenantRole::ADMIN,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $flash): bool => $flash['type'] === 'error');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', 502)->exists()
        );
    }

    /**
     * ⚠️ THE WORKSPACE IN THE PATH IS CHECKED, NOT THE ONE IN THE SESSION.
     * `tenant.admin` answers about the ACTIVE workspace, so an admin of A
     * reaches this tab and can point a form at B — where they are only a
     * member. That is the case the middleware cannot see and the controller
     * has to.
     */
    public function test_an_admin_of_one_may_not_touch_another_s_roster(): void
    {
        $boss = $this->tenantAdmin('boss');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 503, 'name' => 'Their Boss', 'email' => 'theirboss@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $theirs = $provisioner->workspace('Theirs Ltd', ownerId: 503);
        $provisioner->addMember($theirs, (int) $boss->id, 'member');

        $this->actingAs($boss)
            ->post('/workspace/' . $theirs . '/people/role', [
                'user_id' => 503,
                'role' => TenantRole::MEMBER,
            ])
            ->assertForbidden();

        $this->assertSame(
            'admin',
            (string) DB::connection('pgsql_provisioning')->table('tenant_users')
                ->where('tenant_id', $theirs)->where('user_id', 503)->value('role')
        );
    }

    // ── Leaving, and what has to leave with them ────────────────────────────

    /**
     * ⚠️ THE ASSERTION THAT MATTERS IS THE OTHER TWO TABLES. Dropping the
     * `tenant_users` row alone LOOKS complete — the workspace vanishes from
     * their screens the same instant, because that row is what
     * `app.tenant_ids` is built from — while the seat stays billed and the
     * direct board grant comes back in full the day they accept a new link.
     */
    public function test_removing_somebody_takes_their_seat_and_their_board_access(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->admin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);

        $team = DB::table('teams')->insertGetId([
            'name' => 'Engineering',
            'created_by' => (int) $boss->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('team_members')->insert([
            'team_id' => $team,
            'user_id' => (int) $colleague->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => 4242,
            'user_id' => (int) $colleague->id,
            'role' => 'editor',
            'created_at' => now(),
        ]);

        $this->assertSame(1, $this->seats());

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/remove', [
                'user_id' => (int) $colleague->id,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', (int) $colleague->id)->exists(),
            'The membership survived.'
        );
        $this->assertFalse(
            DB::table('team_members')->where('tenant_id', self::TENANT)->where('user_id', (int) $colleague->id)->exists(),
            'The roster row survived, so the workspace is still billed for them.'
        );
        $this->assertFalse(
            DB::table('space_members')->where('tenant_id', self::TENANT)->where('user_id', (int) $colleague->id)->exists(),
            'The direct board grant survived, and would be handed back on the next invitation.'
        );
        $this->assertSame(0, $this->seats());
    }

    /**
     * ⚠️ AND IT PUTS OUT THE LINKS THEY MINTED HERE, which is the leak the
     * other three deletes do not cover. A seat left behind bills the
     * workspace and a board grant left behind hands reach back on the next
     * invitation; an untaken invitation is a way for the person who has just
     * been REMOVED to keep admitting people — with the role the link carries,
     * which may be `admin`. The authority is checked when the link is minted
     * and never again, because the token is the whole of its security.
     *
     * ⚠️ THE SPENT ONE STAYS, AND SO DOES SOMEBODY ELSE'S. The first is the
     * record of how a person who is not being removed came to be a member; the
     * second is not theirs to withdraw. A sweep on `tenant_id` alone would take
     * both, which is the shape this test exists to refuse.
     */
    public function test_removing_somebody_puts_out_the_links_they_minted(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->admin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);

        $live = $this->invitation((int) $colleague->id);
        $spent = $this->invitation((int) $colleague->id, acceptedBy: (int) $boss->id);
        $bosses = $this->invitation((int) $boss->id);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/remove', [
                'user_id' => (int) $colleague->id,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('invitations')->where('id', $live)->exists(),
            'A live link minted by somebody who has been removed still admits whoever holds it.'
        );
        $this->assertTrue(
            DB::table('invitations')->where('id', $spent)->exists(),
            'The record of how somebody joined was deleted with the person who invited them.'
        );
        $this->assertTrue(
            DB::table('invitations')->where('id', $bosses)->exists(),
            'Somebody else\'s live link was withdrawn.'
        );
    }

    /**
     * ⚠️ SUSPENDING TAKES THEM WITH IT TOO, and this is the case the database
     * cannot cover for us. A suspension works by dropping the workspace out
     * of THEIR `app.tenant_ids`, so every policy answers them nothing — but an
     * invitation is taken by SOMEBODY ELSE, under that person's context, so a
     * suspended admin went on admitting people to a company they could no
     * longer open themselves.
     */
    public function test_suspending_somebody_puts_out_the_links_they_minted(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->tenantAdmin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);

        $live = $this->invitation((int) $colleague->id);
        $spent = $this->invitation((int) $colleague->id, acceptedBy: (int) $boss->id);
        $bosses = $this->invitation((int) $boss->id);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/suspend', [
                'user_id' => (int) $colleague->id,
                'suspended' => 1,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('invitations')->where('id', $live)->exists(),
            'A suspended admin was still admitting people to a workspace they cannot open.'
        );
        $this->assertTrue(DB::table('invitations')->where('id', $spent)->exists());
        $this->assertTrue(DB::table('invitations')->where('id', $bosses)->exists());
    }

    /**
     * ⚠️ AND A DEMOTION, which takes away the button and — until this — none of
     * the invitations already sent. `member` cannot mint one: every route that
     * does asks `Invitations::isAdminOf()`, so a demoted admin holding live
     * links keeps the only half of that authority that actually admits people.
     */
    public function test_demoting_an_admin_puts_out_the_links_they_minted(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->tenantAdmin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);

        $live = $this->invitation((int) $colleague->id);
        $bosses = $this->invitation((int) $boss->id);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $colleague->id,
                'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('invitations')->where('id', $live)->exists(),
            'A demoted admin kept the invitations they had already sent.'
        );
        $this->assertTrue($this->isMember((int) $colleague->id), 'They are still in the workspace.');
        $this->assertTrue(DB::table('invitations')->where('id', $bosses)->exists());
    }

    /**
     * ⚠️ AND A PROMOTION WITHDRAWS NOTHING, because it takes nothing away. The
     * branch is worth pinning: written as "whenever the role changes" it would
     * put out the links of the person who has just been HANDED the right to
     * mint them.
     *
     * The row is contrived — a member has no way to mint one — which is the
     * point: it is there so that a withdrawal would have something to take.
     */
    public function test_promoting_somebody_withdraws_nothing(): void
    {
        $boss = $this->tenantAdmin('boss');
        $colleague = $this->admin('colleague');

        TenantContext::apply([self::TENANT], self::TENANT);

        $live = $this->invitation((int) $colleague->id);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/role', [
                'user_id' => (int) $colleague->id,
                'role' => TenantRole::ADMIN,
            ])
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertTrue(DB::table('invitations')->where('id', $live)->exists());
    }

    /**
     * Whether this person still has a membership row here.
     *
     * @param int $userId
     * @return bool
     */
    private function isMember(int $userId): bool
    {
        return DB::table('tenant_users')
            ->where('tenant_id', self::TENANT)
            ->where('user_id', $userId)
            ->exists();
    }

    /**
     * One invitation in this workspace, written through the tenant context.
     *
     * ⚠️ A RANDOM TOKEN PER ROW, because `token_hash` is uniquely indexed and a
     * fixed one fails the second call on 23505 rather than on the assertion.
     *
     * @param int $mintedBy
     * @param int|null $acceptedBy Null leaves it live, which is the shape that leaks.
     * @return int
     */
    private function invitation(int $mintedBy, ?int $acceptedBy = null): int
    {
        return (int) DB::table('invitations')->insertGetId([
            'tenant_id' => self::TENANT,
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

    public function test_the_last_admin_cannot_be_removed(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/remove', ['user_id' => (int) $boss->id])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $flash): bool => $flash['type'] === 'error');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertTrue(
            DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', (int) $boss->id)->exists()
        );
    }

    /**
     * ⚠️ LEAVING IS ALLOWED AND LANDS SOMEWHERE READABLE. It is the ordinary
     * way out of a workspace somebody was invited into by mistake, and the
     * redirect drops `?workspace=` because the workspace it named is one they can
     * no longer see — a link straight to a 403.
     */
    public function test_an_admin_may_leave_once_somebody_else_runs_it(): void
    {
        $this->tenantAdmin('boss');
        $leaver = $this->tenantAdmin('leaver');

        $this->actingAs($leaver)
            ->post('/workspace/' . self::TENANT . '/people/remove', ['user_id' => (int) $leaver->id])
            ->assertRedirect('/workspace');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(
            DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', (int) $leaver->id)->exists()
        );
    }

    /**
     * A personal workspace has one member who is its only admin, so the
     * last-admin rule already refuses this — but the sentence a reader gets
     * should say what is true of the row rather than send them looking for a
     * second admin to appoint in a workspace that can never have one.
     */
    public function test_nobody_can_be_taken_out_of_their_personal_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 504, 'name' => 'Solo', 'email' => 'solo@example.test', 'password' => 'x'],
        ]);
        $personal = (new TenantProvisioner())->personalTenantFor(504, 'Solo');

        $this->actingAs(User::findOrFail(504))
            ->withSession(['active_tenant_id' => $personal])
            ->post('/workspace/' . $personal . '/people/remove', ['user_id' => 504])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $flash): bool => $flash['type'] === 'error');

        $this->assertTrue(
            DB::connection('pgsql_provisioning')->table('tenant_users')
                ->where('tenant_id', $personal)->where('user_id', 504)->exists()
        );
    }

    // ── Links nobody has taken ──────────────────────────────────────────────

    /**
     * ⚠️ THE LIST EXISTS BECAUSE THE LINK IS SHOWN ONCE. Only the hash is
     * stored, so somebody who closed the tab could not tell whether they had
     * minted one at all — and the only safe guess was to mint a second, which
     * leaves both live for a fortnight.
     */
    public function test_outstanding_links_are_listed_without_the_token(): void
    {
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);
        $token = app(Invitations::class)->create(self::TENANT, (int) $boss->id, 'member', 'wanted@example.test');

        $this->actingAs($boss)->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('invitationsPending', 1)
                ->where('invitationsPending.0.who', 'wanted@example.test')
                // ⚠️ THE WHOLE PROP TREE, NOT JUST `who` — only the hash is
                // stored, so the raw token must not leak through any field.
                ->where('invitationsPending', fn ($rows): bool => !str_contains(
                    (string) json_encode($rows),
                    $token
                )));
    }

    public function test_an_admin_puts_out_a_link_that_went_to_the_wrong_address(): void
    {
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);
        app(Invitations::class)->create(self::TENANT, (int) $boss->id, 'member', 'mistake@example.test');

        TenantContext::apply([self::TENANT], self::TENANT);
        $id = (int) DB::table('invitations')->where('tenant_id', self::TENANT)->value('id');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/invitations/' . $id . '/revoke')
            ->assertRedirect();

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(DB::table('invitations')->where('id', $id)->exists());
    }

    // ── Fixtures ────────────────────────────────────────────────────────────

    /** One person's tenant role, read the way the application reads it. */
    private function roleOf(int $userId): string
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return (string) DB::table('tenant_users')
            ->where('tenant_id', self::TENANT)
            ->where('user_id', $userId)
            ->value('role');
    }

    /** Seats in the default workspace: distinct people on at least one team. */
    private function seats(): int
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return (int) DB::table('team_members')
            ->where('tenant_id', self::TENANT)
            ->distinct()
            ->count('user_id');
    }
}
