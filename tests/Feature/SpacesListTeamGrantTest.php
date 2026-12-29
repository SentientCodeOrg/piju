<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Filing a board under a team, from the boards page.
 *
 * The page is bucketed by team and the buckets ARE the grants — and until this,
 * the only place to make one was the board's own Access popover: open the
 * board, open the popover, come back. A list whose organising fact can only be
 * read is a list that sends you somewhere else to change it.
 *
 * The control posts to the endpoint that popover already posts to, so what is
 * tested here is where the control is, who is offered it, and which teams it
 * offers — the service's own rules (a board's owner grants; a team from another
 * workspace is refused) are tested where they live.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 5), SO READING THE RESPONSE
 * BODY AS RAW HTML PROVES NOTHING HERE. `inertiaProps()` reads the props
 * instead — see `tests/Tasks/SpaceFilesPageTest.php`, whose idiom these
 * rewritten tests are copied from.
 *
 * ⚠️ `grantableTeams` IS BACK — FIXER ROUND, queue §C1. Batch 5a reported that
 * neither `SpacesProps` nor `SpaceRow` in the port's own contract carried an
 * equivalent for Blade's `data-space-teams` (a page-wide map, keyed by
 * workspace, built by the now-removed `SpaceController::grantableTeams()`) and
 * removed the helper as dead. `App\Services\SpacesScreen::grantableTeams()`
 * restores it as a top-level `SpacesProps` field — `test_the_grantable_teams_map_is_scoped_to_a_manageable_workspace`
 * below pins it — this file's other tests still pin `SpaceRow.canFile`, the
 * chip's own condition, which is unrelated: `canFile` says whether the chip is
 * OFFERED at all; `grantableTeams` is what its picker offers once it opens.
 *
 * @package Tests\Feature
 */
class SpacesListTeamGrantTest extends TestCase
{
    private User $owner;

    private int $tenant;

    private int $spaceId;

    private int $teamId;

    /**
     * One workspace, one admin who owns a board in it, and one team the board
     * is not yet under.
     *
     * @return void
     */
    private function seedABoardAndATeam(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 71, 'name' => 'Board Owner', 'email' => 'files-a-board@example.test', 'password' => 'x'],
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Filing Org', ownerId: 71);
        $this->owner = User::find(71);

        // Written through the tenant context, the way a page writes: the
        // column DEFAULT is what puts `tenant_id` on these rows.
        TenantContext::apply([$this->tenant], $this->tenant);

        $this->teamId = (int) DB::table('teams')->insertGetId([
            'name' => 'Engineering', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Loose Board', 'visibility' => 'private',
            'owner_user_id' => 71, 'created_by' => 71,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 71, 'role' => 'owner',
            'created_by' => 71, 'created_at' => now(),
        ]);
    }

    /**
     * @param User $person
     * @return array<string, mixed>
     */
    private function propsFor(User $person): array
    {
        return $this->actingAs($person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces?sort=team')
            ->assertOk()
            ->inertiaProps();
    }

    /**
     * One card's own row, out of the flat `spaces` list.
     *
     * ⚠️ EVERY READER OWNS A BOARD ON THIS PAGE. `SeedTasksDemoSpace` gives
     * whoever arrives their own demo board, which they own — so "the page has
     * no team control on it" is false for everybody and asserting it would be
     * asserting the demo board away. The question is always about one row.
     *
     * @param array<string, mixed> $props
     * @param int $spaceId
     * @return array<string, mixed>
     */
    private function row(array $props, int $spaceId): array
    {
        foreach ($props['spaces'] as $row) {
            if ((int) $row['id'] === $spaceId) {
                return $row;
            }
        }

        $this->fail('No card on the page for space ' . $spaceId . '.');
    }

    /** The board's owner is offered "Add to team" on the card. */
    public function test_a_board_owner_is_offered_a_team_on_the_card(): void
    {
        $this->seedABoardAndATeam();

        $props = $this->propsFor($this->owner);
        $row = $this->row($props, $this->spaceId);

        // ⚠️ `canFile` IS THE "ADD TO TEAM" CHIP'S OWN CONDITION —
        // `canManage && !archived` — see `SpacesScreen`'s docblock.
        $this->assertTrue($row['canFile']);
        $this->assertSame([], $row['teams'], 'not yet filed under any team');
    }

    /** The endpoint the card posts to is the one the Access popover posts to. */
    public function test_the_card_control_files_the_board_under_the_team(): void
    {
        $this->seedABoardAndATeam();

        $granted = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/teams', [
                'team_id' => $this->teamId,
                'role' => 'editor',
            ]);

        $granted->assertOk();

        $this->assertDatabaseHas('space_teams', [
            'space_id' => $this->spaceId,
            'team_id' => $this->teamId,
            'role' => 'editor',
        ]);

        // ⚠️ AND THE PAGE IS WHY IT RELOADS. The board was in the teamless
        // band a moment ago; the band it sits in now is the grant. The
        // default sort is 'team', so `bands` is non-null.
        $props = $this->propsFor($this->owner);

        $band = collect($props['bands'])->firstWhere('key', (string) $this->teamId);

        $this->assertNotNull($band, 'Engineering has its own band now');
        $this->assertSame('Engineering', $band['title']);
        $this->assertContains($this->spaceId, $band['spaceIds']);

        // And the row says it too, not only the band it sits under.
        $row = $this->row($props, $this->spaceId);
        $this->assertSame([$this->teamId], array_column($row['teams'], 'teamId'));
        $this->assertSame('Engineering', $row['teams'][0]['name']);
    }

    /** Revoking is the same control, from the chip that says the team. */
    public function test_the_chip_takes_the_grant_off_again(): void
    {
        $this->seedABoardAndATeam();

        DB::table('space_teams')->insert([
            'space_id' => $this->spaceId, 'team_id' => $this->teamId, 'role' => 'editor',
            'created_by' => 71, 'created_at' => now(),
        ]);

        $row = $this->row($this->propsFor($this->owner), $this->spaceId);
        $this->assertSame([$this->teamId], array_column($row['teams'], 'teamId'));

        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/teams/remove', ['team_id' => $this->teamId])
            ->assertOk();

        $this->assertDatabaseMissing('space_teams', [
            'space_id' => $this->spaceId,
            'team_id' => $this->teamId,
        ]);

        $after = $this->row($this->propsFor($this->owner), $this->spaceId);
        $this->assertSame([], $after['teams']);
    }

    /**
     * ⚠️ NOT OFFERED TO SOMEBODY WHO COULD ONLY BE REFUSED. Granting asks
     * canManageSpace() — the board's owner — so a reader who merely sees the
     * board gets the row it always had. Presentation only; the service refuses
     * regardless, which is what the second half of this asserts.
     */
    public function test_a_reader_who_does_not_own_the_board_is_offered_nothing(): void
    {
        $this->seedABoardAndATeam();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 72, 'name' => 'Just A Viewer', 'email' => 'views-a-board@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->addMember($this->tenant, 72);

        TenantContext::apply([$this->tenant], $this->tenant);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 72, 'role' => 'viewer',
            'created_by' => 71, 'created_at' => now(),
        ]);

        $viewer = User::find(72);

        $props = $this->propsFor($viewer);

        $this->assertContains('Loose Board', array_column($props['spaces'], 'name'));

        $row = $this->row($props, $this->spaceId);
        $this->assertFalse($row['canFile']);
        $this->assertFalse($row['canManage']);

        $this->actingAs($viewer)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces/' . $this->spaceId . '/teams', [
                'team_id' => $this->teamId,
                'role' => 'editor',
            ])
            ->assertForbidden();
    }

    /**
     * ⚠️ THE LINK IS DRAWN ON THE FACT ITS ROUTE READS. `/workspace/teams` is
     * behind `tenant.admin`, so drawing it for a member would be drawing a link
     * to a 403 — and "there is no team to file this under yet" is only
     * answerable on that page.
     */
    public function test_the_teams_page_is_linked_for_a_workspace_admin_and_not_for_a_member(): void
    {
        $this->seedABoardAndATeam();

        $ownerProps = $this->propsFor($this->owner);
        $this->assertNotNull($ownerProps['manageTeamsHref']);
        $this->assertStringContainsString('/workspace/teams', $ownerProps['manageTeamsHref']);

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 73, 'name' => 'Plain Member', 'email' => 'member-board@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->addMember($this->tenant, 73);

        TenantContext::apply([$this->tenant], $this->tenant);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId, 'user_id' => 73, 'role' => 'owner',
            'created_by' => 71, 'created_at' => now(),
        ]);

        $memberProps = $this->propsFor(User::find(73));
        $this->assertNull($memberProps['manageTeamsHref']);
    }

    /**
     * ⚠️ queue §C1 — the "Add to team" chip's own picker, restored on
     * `SpacesProps.grantableTeams`, keyed by workspace and restricted to a
     * workspace this reader manages at least one board in — the same
     * restriction the removed `SpaceController::grantableTeams()` applied.
     */
    public function test_the_grantable_teams_map_is_scoped_to_a_manageable_workspace(): void
    {
        $this->seedABoardAndATeam();

        // A second workspace and team this reader has no membership in at
        // all — proves the map does not leak beyond what the reader can see,
        // let alone manage.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 74, 'name' => 'Somewhere Else Owner', 'email' => 'somewhere-else@example.test', 'password' => 'x'],
        ]);
        $elsewhere = (new TenantProvisioner())->workspace('Elsewhere Org', ownerId: 74);
        TenantContext::apply([$elsewhere], $elsewhere);
        DB::table('teams')->insert(['name' => 'Elsewhere Team', 'created_at' => now(), 'updated_at' => now()]);

        $props = $this->propsFor($this->owner);
        $mine = $props['grantableTeams'][(string) $this->tenant] ?? null;

        $this->assertNotNull($mine, 'the owner manages a board in this workspace');
        $this->assertSame([$this->teamId], array_column($mine, 'id'));
        $this->assertSame('Engineering', $mine[0]['name']);

        $this->assertArrayNotHasKey(
            (string) $elsewhere,
            $props['grantableTeams'],
            'not a member there at all — nothing to manage, nothing to populate the picker from'
        );
    }

    /**
     * The card's own workspace id, which is what makes the picker possible.
     *
     * ⚠️ `grantableTeams` IS KEYED BY WORKSPACE AND THE ROW ONLY CARRIED A
     * NAME — and `workspace` is null outright for a reader in one workspace,
     * so the name could never have keyed anything. That missing integer is
     * most of why the "Add to team" chip was wired to a no-op for a week
     * while the map it needed was already on the wire.
     */
    public function test_a_row_carries_its_own_workspace_id(): void
    {
        $this->seedABoardAndATeam();

        $row = $this->row($this->propsFor($this->owner), $this->spaceId);

        $this->assertSame($this->tenant, $row['workspaceId']);
    }

    /**
     * The three write templates the card's own panels post to.
     *
     * ⚠️ A LITERAL `:space`, exactly as `grantTeam`/`revokeTeam` already are —
     * one URL serves forty cards. `SpacePath::PATTERN` is
     * `[0-9]+(?:-[^/]*)?`, so the container substitutes a bare id and the slug
     * is decoration. A `route()` that had encoded the colon would leave every
     * one of these unmatched by the container's own `replace()`, which is a
     * silent no-write — hence the assertion on the literal.
     */
    public function test_the_card_can_post_its_own_details_and_picture(): void
    {
        $this->seedABoardAndATeam();

        $writes = $this->propsFor($this->owner)['writes'];

        // ⚠️ `route()` ANSWERS ABSOLUTE HERE, as it already does for
        // `grantTeam`/`revokeTeam` beside them — what matters is the literal
        // segment surviving, not the host in front of it.
        $this->assertStringEndsWith('/spaces/:space/update', $writes['updateSpace']);
        $this->assertStringEndsWith('/spaces/:space/icon', $writes['spaceIcon']);
        $this->assertStringEndsWith('/spaces/:space/icon/remove', $writes['spaceIconRemove']);
    }

    /**
     * The identity editor's words, and the filing panel's whole bundle.
     *
     * ⚠️ `SpaceMast::labels()`, NOT A SECOND COPY — the card opens the SAME
     * `IdentityEditor` the board's own mast does, so eighteen restated
     * `__()` calls would drift the first time one was reworded.
     */
    public function test_the_two_panels_are_sent_their_own_words(): void
    {
        $this->seedABoardAndATeam();

        $props = $this->propsFor($this->owner);

        $this->assertSame(__('app.space_name'), $props['identityLabels']['spaceName']);
        $this->assertSame(__('app.save'), $props['identityLabels']['save']);

        // ⚠️ NO OWNER — a team cannot own a board. `SpaceTeam`'s own rule, and
        // the reason the roles come from the server rather than a constant in
        // the browser.
        $this->assertSame(
            ['editor', 'commenter', 'viewer'],
            array_column($props['filing']['roles'], 'value')
        );

        // Two empty menus, two sentences: one is a state to fix, the other is
        // not. The panel has to be able to say both.
        $this->assertSame(__('app.no_teams_here'), $props['filing']['labels']['noTeamsHere']);
        $this->assertSame(__('app.every_team_already'), $props['filing']['labels']['everyTeamAlready']);
    }

    /**
     * The way out of an empty picker, per workspace.
     *
     * ⚠️ ONE HREF PER WORKSPACE, NOT ONE TEMPLATE. `space-teams.js` retargeted
     * this link per card precisely because a bare `/workspace/teams` answered
     * "this workspace has no teams yet" by opening a DIFFERENT workspace's
     * teams page, where the team the reader then made was no use at all. It
     * cannot be a `:workspace` template either: the id rides as a QUERY
     * parameter and `route()` percent-encodes a colon there.
     */
    public function test_the_empty_pickers_way_out_names_the_cards_own_workspace(): void
    {
        $this->seedABoardAndATeam();

        $hrefs = $this->propsFor($this->owner)['filing']['manageTeamsHref'];

        $this->assertIsArray($hrefs);
        $this->assertArrayHasKey((string) $this->tenant, $hrefs);
        $this->assertStringContainsString('workspace=' . $this->tenant, $hrefs[(string) $this->tenant]);
        $this->assertStringNotContainsString('%3A', $hrefs[(string) $this->tenant]);
    }

    /**
     * The icon and colour catalogue is fetched, not shipped.
     *
     * ⚠️ ABSENT FROM THE FIRST RENDER, exactly as the board page's own is. It
     * is the same bundle for every board on the page — `identityCatalogue()`
     * takes no `Space` at all — so it is asked for once, on the first card a
     * reader opens, and rides in props for every card after that.
     */
    public function test_the_identity_catalogue_arrives_only_when_asked_for(): void
    {
        $this->seedABoardAndATeam();

        $this->assertArrayNotHasKey('identityCatalogue', $this->propsFor($this->owner));

        // ⚠️ THE VERSION HEADER IS NOT OPTIONAL — a partial visit without the
        // asset version Inertia is currently on answers 409 (a redirect to
        // re-fetch), not 200.
        $props = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'identityCatalogue',
            ])
            ->get('/spaces?sort=team')
            ->assertOk()
            ->json()['props'];

        $this->assertArrayHasKey('identityCatalogue', $props);
        $this->assertNotSame([], $props['identityCatalogue']['colours']);

        // ⚠️ AND THE PAGE'S OWN QUERY IS SKIPPED FOR IT — `Inertia::optional()`
        // prunes the serialisation, never the work that built it. See
        // `SpaceController::wantsOnlyLazyProps()`.
        $this->assertArrayNotHasKey('spaces', $props);
    }

    /**
     * The audience roster, fetched for the card that asked.
     *
     * ⚠️ IT SAYS WHICH BOARD IT IS ABOUT. One panel serves forty cards, so a
     * roster arriving without `spaceId` would be drawn over whichever card
     * happened to be open — the second card a reader pressed would show the
     * first card's members until the fetch landed.
     */
    public function test_a_card_can_fetch_its_own_roster(): void
    {
        $this->seedABoardAndATeam();

        $props = $this->partial($this->owner, 'access', ['access_space' => $this->spaceId]);

        $this->assertSame($this->spaceId, $props['access']['spaceId']);
        $this->assertSame([71], array_column($props['access']['members'], 'id'));
        $this->assertTrue($props['access']['canManage']);

        // ⚠️ SECURITY — THE ADD ROW'S OWN ROLE LIST, EDITOR FIRST. Seeding it
        // from `memberRoles` (owner first) is how this product once granted
        // OWNERSHIP to anyone added with an untouched picker.
        $this->assertSame('editor', $props['access']['addMemberRoles'][0]['value']);
        $this->assertSame('owner', $props['access']['memberRoles'][0]['value']);

        // And the page's own query is skipped for a roster-only visit.
        $this->assertArrayNotHasKey('spaces', $props);
    }

    /**
     * ⚠️ SECURITY — A BOARD THIS READER CANNOT SEE ANSWERS NOTHING.
     *
     * The id arrives from the browser and names any row in the table. A
     * roster is a list of people's names, initials and avatars, so resolving
     * it with `find()` would hand out the membership of any board on the
     * installation to anyone who could edit a query string. It is resolved
     * through `Space::visibleTo()` — the same scope the list itself is built
     * from — and an invisible id is `null`, which the panel draws as empty.
     */
    public function test_a_roster_is_refused_for_a_board_the_reader_cannot_see(): void
    {
        $this->seedABoardAndATeam();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 77, 'name' => 'Stranger', 'email' => 'stranger@example.test', 'password' => 'x'],
        ]);
        $theirs = (new TenantProvisioner())->workspace('Someone Else Org', ownerId: 77);
        TenantContext::apply([$theirs], $theirs);

        $secret = (int) DB::table('spaces')->insertGetId([
            'name' => 'Their Board', 'visibility' => 'private',
            'owner_user_id' => 77, 'created_by' => 77,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $secret, 'user_id' => 77, 'role' => 'owner',
            'created_by' => 77, 'created_at' => now(),
        ]);

        $props = $this->partial($this->owner, 'access', ['access_space' => $secret]);

        $this->assertNull($props['access']);
    }

    /** An id that is not a number at all is the same answer, not an exception. */
    public function test_a_nonsense_id_answers_no_roster(): void
    {
        $this->seedABoardAndATeam();

        $this->assertNull($this->partial($this->owner, 'access', ['access_space' => 'nine'])['access']);
        $this->assertNull($this->partial($this->owner, 'access')['access']);
    }

    /**
     * The roster's own three write templates, beside the three the identity
     * editor already had.
     *
     * ⚠️ THE SAME ENDPOINTS THE BOARD'S OWN PANEL POSTS TO — one rule, one
     * service, one refusal, and the card is only a different place to press.
     * The sole-owner 422 and the cross-workspace team refusal are tested where
     * those rules live, not here.
     */
    public function test_the_roster_posts_where_the_boards_own_panel_posts(): void
    {
        $this->seedABoardAndATeam();

        $writes = $this->propsFor($this->owner)['writes'];

        $this->assertStringEndsWith('/spaces/:space/visibility', $writes['visibility']);
        $this->assertStringEndsWith('/spaces/:space/members', $writes['members']);
        $this->assertStringEndsWith('/spaces/:space/members/remove', $writes['membersRemove']);
    }

    /**
     * One partial visit for a single `Inertia::optional()` key.
     *
     * ⚠️ THE VERSION HEADER IS NOT OPTIONAL — a partial visit without the
     * asset version Inertia is currently on answers 409, not 200.
     *
     * @param User $person
     * @param string $only
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    private function partial(User $person, string $only, array $query = []): array
    {
        return $this->actingAs($person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => $only,
            ])
            ->get('/spaces' . ($query === [] ? '' : '?' . http_build_query($query)))
            ->assertOk()
            ->json()['props'];
    }
}
