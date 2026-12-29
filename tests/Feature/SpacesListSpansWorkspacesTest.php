<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The boards page, for somebody in more than one workspace.
 *
 * Reads span every membership, so the page always listed every workspace's
 * boards — and nothing on it said which was whose. Two workspaces with a
 * team called "Engineering" were ONE heading, because the buckets were keyed
 * by the team's name; two boards called "Marketing" were one board listed
 * twice. The page now says the workspace on every card and beside every
 * team heading, and only for a reader who has more than one to tell apart.
 *
 * @package Tests\Feature
 */
class SpacesListSpansWorkspacesTest extends TestCase
{
    private User $person;

    /**
     * Two workspaces, each with a team called "Engineering" and a board
     * granted to it, and one person in both.
     *
     * @return array{alpha: int, beta: int}
     */
    private function seedTwoWorkspacesWithAnEngineeringTeamEach(): array
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 51, 'name' => 'In Two Orgs', 'email' => 'boards@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 51);
        $beta = $provisioner->workspace('Beta Org', ownerId: 51);
        $this->person = User::find(51);

        foreach ([$alpha => 'Alpha Board', $beta => 'Beta Board'] as $tenant => $board) {
            // Written through the tenant context, the way a page writes.
            TenantContext::apply([$tenant], $tenant);

            $teamId = (int) DB::table('teams')->insertGetId([
                'name' => 'Engineering', 'created_at' => now(), 'updated_at' => now(),
            ]);

            $spaceId = (int) DB::table('spaces')->insertGetId([
                'name' => $board, 'visibility' => 'private',
                'owner_user_id' => 51, 'created_by' => 51,
                'created_at' => now(), 'updated_at' => now(),
            ]);

            DB::table('space_members')->insert([
                'space_id' => $spaceId, 'user_id' => 51, 'role' => 'owner',
                'created_by' => 51, 'created_at' => now(),
            ]);

            DB::table('space_teams')->insert([
                'space_id' => $spaceId, 'team_id' => $teamId, 'role' => 'editor',
                'created_by' => 51, 'created_at' => now(),
            ]);
        }

        return ['alpha' => $alpha, 'beta' => $beta];
    }

    /**
     * ⚠️ TWO HEADINGS, NOT ONE. Keyed by name, the two "Engineering"s were one
     * bucket holding both workspaces' boards under one word.
     */
    public function test_two_teams_of_the_same_name_in_two_workspaces_are_two_headings(): void
    {
        $orgs = $this->seedTwoWorkspacesWithAnEngineeringTeamEach();

        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/spaces?sort=team');

        $response->assertOk();

        // ⚠️ THE BANDS, NOT `assertSeeInOrder`, SINCE PAGE 5 (2026-09-06).
        // `/spaces` answers Inertia and the props deliberately keep the
        // headings and the boards APART — `bands` names ids into a flat
        // `spaces` list, so that a board on the wire once is drawn once. A
        // reading-order assertion cannot be expressed against that shape, and
        // the thing this test is about survives it exactly: two teams of the
        // same name in two workspaces are two buckets, each naming its own
        // workspace, each holding its own board.
        $props = $response->inertiaProps();
        $names = collect($props['spaces'])->keyBy('id');

        $engineering = collect($props['bands'])
            ->filter(static fn (array $band): bool => $band['title'] === 'Engineering')
            ->values();

        $this->assertCount(2, $engineering, 'one bucket per team, not one per name');

        $this->assertSame(
            ['Alpha Org', 'Beta Org'],
            $engineering->pluck('workspace')->sort()->values()->all()
        );

        foreach ($engineering as $band) {
            $this->assertCount(1, $band['spaceIds']);

            $this->assertSame(
                $band['workspace'] === 'Alpha Org' ? 'Alpha Board' : 'Beta Board',
                $names[$band['spaceIds'][0]]['name']
            );
        }
    }

    /** The card says it in every order, because the heading is only drawn in one. */
    public function test_every_card_names_its_workspace_under_the_name_order(): void
    {
        $orgs = $this->seedTwoWorkspacesWithAnEngineeringTeamEach();

        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->get('/spaces?sort=name');

        $response->assertOk();

        $props = $response->inertiaProps();

        // The name order draws no bands at all — that is the whole reason the
        // card has to carry its workspace itself.
        $this->assertNull($props['bands']);
        $this->assertSame(['name', 'team', 'recent'], array_column($props['sortTabs'], 'key'));

        $byName = collect($props['spaces'])->keyBy('name');

        $this->assertSame('Alpha Org', $byName['Alpha Board']['workspace']);
        $this->assertSame('Beta Org', $byName['Beta Board']['workspace']);
    }

    /** A person in one workspace has nothing to tell apart, so nothing says it. */
    public function test_a_single_workspace_is_named_on_compact_rows(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 52, 'name' => 'In One Org', 'email' => 'one-org@example.test', 'password' => 'x'],
        ]);
        $only = (new TenantProvisioner())->workspace('Only Org', ownerId: 52);

        TenantContext::apply([$only], $only);
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Lone Board', 'visibility' => 'private',
            'owner_user_id' => 52, 'created_by' => 52,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $spaceId, 'user_id' => 52, 'role' => 'owner',
            'created_by' => 52, 'created_at' => now(),
        ]);

        $response = $this->actingAs(User::find(52))
            ->withSession(['active_tenant_id' => $only])
            ->get('/spaces?sort=team')
            ->assertOk()
            ->assertSee('Lone Board');

        // ⚠️ REPOINTED AT THE PROP, THOUGH IT WAS GREEN — the same reason
        // `WorkspaceOnScreenTest::test_neither_is_drawn_for_a_person_in_one_workspace()`
        // gives for its own two needles: `tasks-chip--workspace` is a class
        // only `packages/ui/components/app/Mast.tsx` ever writes, client-side, and
        // `data-workspaces` lives only in `app/Http/Controllers/
        // TeamController.php`, a different screen entirely — neither string
        // was ever in this response, so both `assertDontSee` calls had
        // stopped being able to fail. `workspace` is the field
        // `SpacesScreen::row()` builds each card from
        // (`'workspace' => $workspaces === [] ? null : (...)`,
        // `app/Services/SpacesScreen.php:655`) — never absent, always `null`
        // for a reader in one workspace, the same fact
        // `test_a_single_workspace_draws_no_workspace_at_all()`'s own name
        // already promises and `WorkspaceOnScreenTest`'s companion prop
        // pins for the board header's own chip.
        $spaces = $response->inertiaProps('spaces');
        $this->assertNotEmpty($spaces, 'the board should still be on the page');

        foreach ($spaces as $space) {
            $this->assertArrayHasKey('workspace', $space, 'the key is never absent, even with nothing to say');
            $this->assertSame('Only Org', $space['workspace']);
        }
    }

    /**
     * ⚠️ THE ADD-TASK BOX SAYS IT TOO. Its board list is one flat list across
     * every workspace, and a name alone cannot say which is whose.
     */
    public function test_the_quick_add_board_list_names_each_boards_workspace(): void
    {
        $orgs = $this->seedTwoWorkspacesWithAnEngineeringTeamEach();

        $payload = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->getJson('/quick-add/boards')
            ->assertOk()
            ->json('boards');

        $this->assertSame(
            ['Alpha Board' => 'Alpha Org', 'Beta Board' => 'Beta Org'],
            array_column($payload, 'workspace', 'name')
        );
    }

    /** And says nothing for a person in one workspace. */
    public function test_the_quick_add_board_list_names_no_workspace_for_a_person_in_one(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 54, 'name' => 'In One Org', 'email' => 'one-org-qa@example.test', 'password' => 'x'],
        ]);
        $only = (new TenantProvisioner())->workspace('Only Org', ownerId: 54);

        TenantContext::apply([$only], $only);
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Lone Board', 'visibility' => 'private',
            'owner_user_id' => 54, 'created_by' => 54,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $spaceId, 'user_id' => 54, 'role' => 'owner',
            'created_by' => 54, 'created_at' => now(),
        ]);

        $payload = $this->actingAs(User::find(54))
            ->withSession(['active_tenant_id' => $only])
            ->getJson('/quick-add/boards')
            ->assertOk()
            ->json('boards');

        // ⚠️ THE ID IS STILL THERE — the panel buckets by it whether or not
        // there is a name to put over the bucket, and one nameless group is
        // what draws the flat list this reader has always had.
        $this->assertSame(
            [['id' => $spaceId, 'name' => 'Lone Board', 'workspace' => null, 'tenant_id' => $only]],
            $payload
        );
    }

    /**
     * A create has no row for the workspace to follow, so the caller may
     * say where it goes — and it is checked against the membership list.
     */
    public function test_a_new_board_can_be_created_in_the_other_workspace(): void
    {
        $orgs = $this->seedTwoWorkspacesWithAnEngineeringTeamEach();

        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson('/spaces', ['name' => 'Beta Newcomer', 'tenant_id' => $orgs['beta']]);

        $response->assertOk();

        TenantContext::apply([$orgs['alpha'], $orgs['beta']], $orgs['alpha']);

        $this->assertSame(
            $orgs['beta'],
            (int) DB::table('spaces')->where('id', $response->json('space_id'))->value('tenant_id')
        );
    }

    public function test_naming_an_workspace_you_are_not_in_is_refused(): void
    {
        $orgs = $this->seedTwoWorkspacesWithAnEngineeringTeamEach();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 53, 'name' => 'Stranger', 'email' => 'stranger-boards@example.test', 'password' => 'x'],
        ]);
        $strangers = (new TenantProvisioner())->workspace('Strangers', ownerId: 53);

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $orgs['alpha']])
            ->postJson('/spaces', ['name' => 'Intruder', 'tenant_id' => $strangers])
            ->assertStatus(422);
    }
}
