<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The Access panel offers the board's own workspace's teams, and no others.
 *
 * ⚠️ READS SPAN EVERY WORKSPACE, WHICH IS THE MODEL AND NOT A LEAK — and it is
 * exactly why a picker has to name the tenant itself. `Team::active()` with no
 * `tenant_id` clause answers with every team of every workspace the reader
 * belongs to, so this panel offered an admin of five workspaces all eleven
 * teams on a board belonging to one of them (measured on production,
 * 2026-09-03). The two pickers over the same list elsewhere — the spaces
 * list's cards and the new-space dialog — already named it.
 *
 * ⚠️ AND EVERY EXTRA OPTION COULD ONLY FAIL. TaskSpaceService::grantTeam()
 * re-reads the team's workspace and refuses a foreign one, so nothing could be
 * granted across workspaces at any point. What this pins is the OFFER: a
 * picker whose options are refusals reads as a broken control, and the
 * refusal is asserted here beside it so the two cannot drift.
 *
 * @package Tests\Feature
 */
class AccessPanelOffersOneWorkspacesTeamsTest extends TestCase
{
    private User $person;

    private int $here = 0;

    private int $elsewhere = 0;

    private int $board = 0;

    private int $ourTeam = 0;

    private int $theirTeam = 0;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 81, 'name' => 'In Two Orgs', 'email' => 'panel@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->here = $provisioner->workspace('This Org', ownerId: 81);
        $this->elsewhere = $provisioner->workspace('That Org', ownerId: 81);
        $this->person = User::find(81);

        TenantContext::apply([$this->here, $this->elsewhere], $this->here);

        $this->ourTeam = (int) DB::table('teams')->insertGetId([
            'name' => 'Ours', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->board = (int) DB::table('spaces')->insertGetId([
            'name' => 'A Board', 'visibility' => 'private',
            'owner_user_id' => 81, 'created_by' => 81,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->board, 'user_id' => 81, 'role' => 'owner',
            'created_by' => 81, 'created_at' => now(),
        ]);

        // The other workspace's team, written while acting in it so the column
        // default puts it there — the way a page writes.
        TenantContext::apply([$this->here, $this->elsewhere], $this->elsewhere);

        $this->theirTeam = (int) DB::table('teams')->insertGetId([
            'name' => 'Theirs', 'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::apply([$this->here, $this->elsewhere], $this->here);
    }

    /**
     * The grantable-teams picker, off a real `GET /spaces/{board}` — the
     * board's own Inertia page — the way `AccessRoster.tsx` actually reads it
     * today: a partial visit naming `access`, answered from
     * `SpaceMast::access()['grantableTeams']`. `?panel=access` (the Blade
     * fragment this test used to fetch) has no runtime consumer any more and
     * is gone with `space-access.blade.php`.
     *
     * @return array<int, array{id: int, name: string, initials: string}>
     */
    private function grantableTeams(int $activeTenant): array
    {
        $first = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $activeTenant])
            ->get('/spaces/' . $this->board)
            ->assertOk();

        $partial = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $activeTenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (string) ($first->inertiaPage()['version'] ?? ''),
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => 'access',
            ])
            ->get('/spaces/' . $this->board)
            ->assertOk();

        return $partial->json('props.access.grantableTeams') ?? [];
    }

    public function test_only_this_boards_workspace_is_offered(): void
    {
        $teams = $this->grantableTeams($this->here);

        $ids = array_column($teams, 'id');
        $names = array_column($teams, 'name');

        $this->assertContains($this->ourTeam, $ids);
        $this->assertNotContains($this->theirTeam, $ids);

        // The name, not only the id: the id could be present while the row
        // drew some other column.
        $this->assertContains('Ours', $names);
        $this->assertNotContains('Theirs', $names);
    }

    /**
     * ⚠️ THE ACTIVE WORKSPACE IS THE WRONG QUESTION, and this is the case that
     * says so. The picker is opened over a card on the spaces list, which
     * spans every workspace — so a reader whose session sits in one
     * workspace, looking at a board in another, must be offered the BOARD's
     * teams.
     */
    public function test_it_follows_the_board_rather_than_the_session(): void
    {
        TenantContext::apply([$this->here, $this->elsewhere], $this->elsewhere);

        $teams = $this->grantableTeams($this->elsewhere);
        $names = array_column($teams, 'name');

        $this->assertContains('Ours', $names);
        $this->assertNotContains('Theirs', $names);
    }

    /**
     * The rule the picker is drawn from, asserted where the picker cannot
     * reach it: presentation narrows the offer, the service refuses the act.
     */
    public function test_granting_a_foreign_team_is_refused_anyway(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->here])
            ->postJson('/spaces/' . $this->board . '/teams', [
                'team_id' => $this->theirTeam,
                'role' => 'editor',
            ])
            ->assertStatus(422);

        TenantContext::apply([$this->here, $this->elsewhere], $this->here);

        $this->assertSame(0, DB::table('space_teams')->where('space_id', $this->board)->count());
    }
}
