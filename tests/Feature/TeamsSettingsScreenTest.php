<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The teams settings screen, with a team on it.
 *
 * ⚠️ EVERY DEFECT THIS PINS WAS INVISIBLE WHILE THE TABLE WAS EMPTY, and this
 * application was developed and seeded with no teams at all. `DevSeeder`
 * writes one admin, one tenant, one space, three sections and six tasks — and
 * zero teams. So the screen rendered a 200 with an empty list on every machine
 * it was ever opened on, and broke the moment an imported workspace
 * arrived with rosters in it. Four separate faults, in a row, each hidden
 * behind the one in front:
 *
 *   1. `->with(['users', 'spaceGrants'])` named a relation `Team` does not
 *      define. Eager loading runs over the rows the query RETURNED, so with no
 *      teams it loaded nothing and threw nothing. With one team: 500.
 *   2. `Team::admins()` asked its pivot for `team_members.created_by`, a column
 *      that table does not have — the migration gave it `role` instead. 42703.
 *   3. Every write on the screen 404'd: `TeamController` is the only controller
 *      in this application that types a route parameter as a model, and
 *      `SetTenantContext` was appended AFTER `SubstituteBindings`, so the row
 *      was resolved with no `app.tenant_ids` and matched nothing.
 *   4. `TeamController` called `intValue()` without using the trait that
 *      defines it, and the browser posts `admin_id` while the server had been
 *      renamed to read `user_id`.
 *
 * The through-line: a screen whose whole content is rows nobody had.
 */
/**
 * ⚠️ WHERE THE `id="teams"` ASSERTION WENT, AND WHY IT IS NOT HERE.
 * `5122430` added `$response->assertSee('id="teams"', false)` to this file: the
 * settings search's page hit is `/workspace/teams#teams`, and the heading that
 * carried the id was drawn only for a plan with NO teams, so every admin who
 * could see the hit landed at the top of the page instead.
 *
 * The page is React at work surfaces page 14, and a Feature test cannot see a
 * React-rendered DOM — the props are escaped JSON in `<script data-page>`, so
 * an `assertSee` for a markup id would pass on nothing at all. The guarantee is
 * kept in two places that CAN see it:
 *   - `packages/ui/__tests__/app/workspace/TeamsView.test.tsx`'s
 *     "the #teams anchor" block asserts exactly one `#teams` on BOTH branches,
 *     locked and not — the pair Blade wrote as two `id="teams"` that never
 *     render together (`teams-body.blade.php:69-74`);
 *   - `tests/Unit/Tasks/SettingsIndexTest.php`'s `anchorsOf()` reads the view's
 *     own `anchor="…"` literals, so an index entry naming an anchor no screen
 *     draws fails there.
 * ⚠️ The port had reinstated `5122430`'s bug — only the locked branch carried
 * it — and the stale-write guard is what caught the loss.
 */
class TeamsSettingsScreenTest extends TestCase
{
    private int $tenant;
    private User $admin;

    private function seedAnWorkspaceWithATeam(): int
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 31, 'name' => 'Team Admin', 'email' => 'teams@example.test', 'password' => 'x'],
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Org With Teams', ownerId: 31);
        $this->admin = User::find(31);

        TenantContext::apply([$this->tenant], $this->tenant);

        return (int) DB::table('teams')->insertGetId([
            'tenant_id' => $this->tenant,
            'name' => 'Imported Roster',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * ⚠️ THE PREMISE IS ASSERTED FIRST. "The page is a 200" is true of an empty
     * workspace for reasons that have nothing to do with any of this, and
     * that is exactly how all four faults survived.
     */
    public function test_the_screen_renders_when_the_workspace_actually_has_a_team(): void
    {
        $this->seedAnWorkspaceWithATeam();

        $this->assertSame(1, DB::table('teams')->count(), 'the fixture must have a team to load');

        $response = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/workspace/teams');

        $response->assertOk();
        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Workspace/Teams')
            ->has('teams', 1)
            ->where('teams.0.name', 'Imported Roster')
            ->etc());
    }

    /**
     * The write path: model binding, the trait, and the wire key, all of which
     * fail separately and all of which look like "nothing happened".
     */
    public function test_somebody_can_be_added_to_a_team(): void
    {
        $teamId = $this->seedAnWorkspaceWithATeam();

        $response = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            // ⚠️ `admin_id`, THE NAME ON THE WIRE. Every browser module posts
            // this one; the column behind it is `user_id`, and the asymmetry is
            // deliberate because `web/offline/offline.ts` replays queued bodies verbatim
            // across a deploy. See MemberRequest.
            ->postJson("/teams/{$teamId}/members", ['admin_id' => 31]);

        $response->assertOk();

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->assertSame(
            1,
            DB::table('team_members')->where('team_id', $teamId)->where('user_id', 31)->count(),
            'the membership row is written'
        );
    }

    /**
     * Somebody in two workspaces, each with a team — what an import from
     * two Sentient OS instances produces.
     *
     * @return array{alpha: int, beta: int, alphaTeam: int, betaTeam: int}
     */
    private function seedTwoWorkspacesWithATeamEach(): array
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 32, 'name' => 'In Two Orgs', 'email' => 'two-orgs@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 32);
        $beta = $provisioner->workspace('Beta Org', ownerId: 32);
        $this->admin = User::find(32);
        $this->tenant = $alpha;

        $teams = [];

        foreach ([$alpha => 'Alpha Roster', $beta => 'Beta Roster'] as $tenant => $name) {
            TenantContext::apply([$tenant], $tenant);
            $teams[$tenant] = (int) DB::table('teams')->insertGetId([
                'tenant_id' => $tenant, 'name' => $name,
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        return ['alpha' => $alpha, 'beta' => $beta, 'alphaTeam' => $teams[$alpha], 'betaTeam' => $teams[$beta]];
    }

    /**
     * ⚠️ EVERY WORKSPACE'S TEAMS, NOT THE ACTIVE ONE'S. This screen used to
     * name the active workspace in its query, so an account imported from
     * three instances opened it and found one workspace's teams — while the
     * boards page beside it listed all three.
     *
     * ⚠️ IT NARROWS AGAIN NOW, AND THE DIFFERENCE IS THE SWITCH. This page is
     * in the Collaboration section, whose header carries one workspace
     * picker for every tab under it — so "which workspace" is answered once,
     * visibly, at the top. The merged list was standing in for a control that
     * did not exist; it exists, and hiding the others is no longer hiding
     * anything, because the thing that says which one you are looking at is on
     * screen and reaches the rest in one click.
     */
    public function test_the_page_shows_the_workspace_the_header_names(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        $alpha = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/workspace/teams');

        $alpha->assertOk();
        $alpha->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Workspace/Teams')
            ->has('teams', 1)
            ->where('teams.0.name', 'Alpha Roster')
            ->where('workspaceId', $orgs['alpha'])
            ->etc());

        // ⚠️ AND `?workspace=` REACHES THE OTHER ONE, which is what makes the
        // narrowing safe. Without this the page would be the old bug back
        // again: one workspace's teams, and no way from here to the rest.
        $beta = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/workspace/teams?workspace=' . $orgs['beta']);

        $beta->assertOk();
        $beta->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Workspace/Teams')
            ->has('teams', 1)
            ->where('teams.0.name', 'Beta Roster')
            ->where('workspaceId', $orgs['beta'])
            ->where('workspaceQuery', '?workspace=' . $orgs['beta'])
            ->etc());
    }

    /**
     * ⚠️ THE "ADD SOMEONE" LIST IS THE TEAM'S WORKSPACE'S. The directory
     * answers for the workspace the connection is acting in, and one pool
     * drawn from the session's would offer a team in Beta the members of Alpha
     * — people who cannot read anything the team is granted on.
     */
    public function test_the_member_picker_offers_the_teams_own_workspace(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 34, 'name' => 'Only In Beta', 'email' => 'beta-only@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->addMember($orgs['beta'], 34);

        // ⚠️ TWO REQUESTS, BECAUSE THE PAGE NARROWS. One card per request now,
        // which makes the property easier to state rather than harder: the pool
        // offered beside a team is that team's WORKSPACE's, and asking for
        // the other workspace must not carry the first one's people across.
        // Read off the page's own top-level `assignable`, which is where the
        // one pool lives now — the cards are handed it client-side.
        $beta = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/workspace/teams?workspace=' . $orgs['beta']);

        $beta->assertOk();
        $beta->assertInertia(function (AssertableInertia $page): void {
            $page->component('App/Workspace/Teams');
            $names = array_column($page->toArray()['props']['assignable'], 'name');
            $this->assertContains('Only In Beta', $names, 'offered where they belong');
        });

        $alpha = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/workspace/teams');

        $alpha->assertOk();
        $alpha->assertInertia(function (AssertableInertia $page): void {
            $page->component('App/Workspace/Teams');
            $names = array_column($page->toArray()['props']['assignable'], 'name');
            $this->assertNotContains('Only In Beta', $names, 'and not where they do not');
        });
    }

    /**
     * A person in one workspace has nothing to tell apart, so nothing says
     * it — and, ported, there is no per-workspace heading concept left to
     * draw at all. The section's own picker is what says which workspace
     * this narrowed list belongs to; the `workspaces` id => name map and
     * `activeWorkspace` that used to feed the dead multi-workspace heading
     * are gone from the payload entirely, not merely empty.
     */
    public function test_a_single_workspace_carries_no_workspace_heading_data(): void
    {
        $this->seedAnWorkspaceWithATeam();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/workspace/teams')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Teams')
                ->missing('workspaces')
                ->missing('activeWorkspace')
                ->etc());
    }

    /**
     * ⚠️ THE WRITE FOLLOWS THE TEAM. The team from the other workspace is on
     * the page — reads span every membership — and archiving it was `42501 new
     * row violates row-level security policy` whenever the session was in a
     * different one, because this is the one controller that resolves its row
     * through route-model binding rather than the seams that move the active
     * workspace. Delete `actOn()` from TeamController and this goes red.
     */
    public function test_a_team_in_the_other_workspace_can_be_archived_without_switching(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson("/teams/{$orgs['betaTeam']}/archive")
            ->assertOk();

        TenantContext::apply([$orgs['alpha'], $orgs['beta']], $orgs['alpha']);

        $this->assertNotNull(
            DB::table('teams')->where('id', $orgs['betaTeam'])->value('archived_at'),
            'the team is archived, not refused'
        );
    }

    /**
     * ⚠️ AND THE ROSTER CHECK FOLLOWS IT TOO. `canEditApp()` asks the
     * directory of the ACTIVE workspace, and its answer was memoised by the
     * grant's name alone — so a write that moved workspaces after the first
     * ask was checked against the wrong roster. Keyed by workspace now.
     */
    public function test_somebody_can_be_added_to_a_team_in_the_other_workspace(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson("/teams/{$orgs['betaTeam']}/members", ['admin_id' => 32])
            ->assertOk();

        TenantContext::apply([$orgs['alpha'], $orgs['beta']], $orgs['alpha']);

        $this->assertSame(
            [$orgs['beta']],
            DB::table('team_members')->where('team_id', $orgs['betaTeam'])->pluck('tenant_id')->map('intval')->all(),
            'the membership row is filed under the team\'s workspace, not the session\'s'
        );
    }

    /**
     * A create has no row to follow, so the caller may say where it goes.
     */
    public function test_a_new_team_can_be_created_in_the_other_workspace(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        $response = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson('/teams', ['name' => 'Beta Newcomers', 'tenant_id' => $orgs['beta']]);

        $response->assertOk();

        TenantContext::apply([$orgs['alpha'], $orgs['beta']], $orgs['alpha']);

        $this->assertSame(
            $orgs['beta'],
            (int) DB::table('teams')->where('id', $response->json('team_id'))->value('tenant_id')
        );
    }

    /** Left unsaid, a create lands where the session is — as every create did. */
    public function test_a_new_team_with_no_workspace_named_lands_in_the_active_one(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        $response = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['beta']])
            ->postJson('/teams', ['name' => 'Where I Am']);

        $response->assertOk();

        TenantContext::apply([$orgs['alpha'], $orgs['beta']], $orgs['alpha']);

        $this->assertSame(
            $orgs['beta'],
            (int) DB::table('teams')->where('id', $response->json('team_id'))->value('tenant_id')
        );
    }

    /**
     * ⚠️ AN WORKSPACE THIS PERSON IS NOT IN IS A 422, NOT A FALLBACK. The
     * rule reads the membership list `tenant_users` holds; a body naming a
     * stranger's workspace gets an answer it can read rather than a team
     * quietly created somewhere other than where it pointed.
     */
    public function test_naming_an_workspace_you_are_not_in_is_refused(): void
    {
        $orgs = $this->seedTwoWorkspacesWithATeamEach();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 33, 'name' => 'Stranger', 'email' => 'stranger-teams@example.test', 'password' => 'x'],
        ]);
        $strangers = (new TenantProvisioner())->workspace('Strangers', ownerId: 33);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson('/teams', ['name' => 'Intruder', 'tenant_id' => $strangers])
            ->assertStatus(422);

        TenantContext::apply([$strangers], $strangers);

        $this->assertSame(0, DB::table('teams')->where('name', 'Intruder')->count());
    }

    /** Route-model binding must run INSIDE the tenant context, not before it. */
    public function test_a_team_that_exists_is_not_a_404(): void
    {
        $teamId = $this->seedAnWorkspaceWithATeam();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson("/teams/{$teamId}/members", ['admin_id' => 31])
            ->assertStatus(200);
    }

    /**
     * ⚠️ THE `?panel=1` FRAGMENT SPLIT IS GONE. `settingsScreen()` used to pick
     * a Blade fragment for the vanilla settings modal — a caller that no
     * longer exists, see `AnswersSettingsPanel::settingsTab()`'s own docblock.
     * An unknown or absent flag is the page now, the same rule that method
     * states: this proves `?panel=1` on this GET is not a special case that
     * happens to answer differently, just an unrecognised query string.
     */
    public function test_an_unknown_panel_flag_still_answers_the_inertia_page(): void
    {
        $this->seedAnWorkspaceWithATeam();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/workspace/teams?panel=1')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Teams')
                ->has('teams', 1)
                ->etc());
    }

    /**
     * ⚠️ TWO `canEdit`s, ON PURPOSE — §1.5's own trap. `canEdit` is the
     * shared, tenant-admin question every one of the seven screens answers
     * the same way; `canEditTeams` is this screen's actual gate: admin of
     * the workspace on screen, the same question `TaskTeamService` asks of
     * a write. Today both carry that one answer (`TeamController::index`).
     * Pinned separately so a batch that folds them into one prop is caught
     * here rather than by the screen and its chrome drifting apart.
     */
    public function test_the_screen_carries_both_the_shared_and_the_screens_own_edit_flag(): void
    {
        $this->seedAnWorkspaceWithATeam();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/workspace/teams')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Teams')
                ->where('canEdit', true)
                ->where('canEditTeams', true)
                ->where('workspaceId', $this->tenant)
                ->where('workspaceQuery', '')
                ->etc());
    }

    /**
     * ⚠️ THE PROPS BUDGET (§3.6 of the work-surfaces plan), modelled on
     * {@see WorkspaceRosterTest::test_the_props_stay_inside_the_budget_at_two_hundred_members()}.
     * `TeamsSettingsScreenTest` had no equivalent, and this is the one the p14
     * review's finding 7 asked for: `TeamController::index()` used to send the
     * whole `assignable` pool inside EVERY team row rather than once per
     * workspace — the plan's own R9 asked for the opposite — so a workspace
     * with many teams and a large roster of module-reading admins repeated the
     * same ~150-admin pool, verbatim, once per team, inside
     * `<script data-page="app">`. It measured 409,850 bytes here, over twice
     * the budget.
     *
     * The pool is one top-level prop now, and `Teams.tsx` spreads it into each
     * card on the client — so `TeamsView`/`TeamCard` still read one
     * already-scoped `team.assignable` and only the WIRE got smaller. This
     * test is what holds it there: put the pool back inside the row map and it
     * goes red again.
     */
    public function test_the_props_stay_inside_the_budget_at_sixty_teams_and_a_hundred_and_fifty_admins(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 40, 'name' => 'Team Budget Admin', 'email' => 'team-budget@example.test', 'password' => 'x'],
        ]);

        $tenant = (new TenantProvisioner())->workspace('Big Roster Org', ownerId: 40);
        $admin = User::find(40);

        TenantContext::apply([$tenant], $tenant);

        $users = [];
        $memberships = [];

        // 150 module-reading admins — the pool `assignable` is built from.
        for ($i = 0; $i < 150; $i++) {
            $id = 20000 + $i;
            $users[] = [
                'id' => $id,
                'name' => 'Assignable Admin ' . $i,
                'email' => 'assignable' . $i . '@example.test',
                'password' => 'x',
            ];
            $memberships[] = [
                'tenant_id' => $tenant,
                'user_id' => $id,
                'role' => TenantRole::MEMBER,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        DB::connection('pgsql_provisioning')->table('users')->insert($users);
        DB::table('tenant_users')->insert($memberships);

        // 60 teams — one row each, and the pool sent once beside them.
        $teams = [];

        for ($i = 0; $i < 60; $i++) {
            $teams[] = [
                'tenant_id' => $tenant,
                'name' => 'Team ' . $i,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        DB::table('teams')->insert($teams);

        $response = $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant])
            ->get('/workspace/teams')
            ->assertOk();

        $bytes = strlen((string) json_encode($response->viewData('page')));
        $this->assertLessThan(200 * 1024, $bytes, 'the Teams props crossed the 200 kB budget at 60 teams x 150 admins');
    }
}
