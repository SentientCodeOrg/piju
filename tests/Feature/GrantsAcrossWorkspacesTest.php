<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Access is granted to people and teams of the row's OWN workspace.
 *
 * ⚠️ THE HOLE THESE THREE CLOSE IS NOT A POLICY HOLE, which is why row-level
 * security never saw it. Every write here lands in the right tenant — the seams
 * move the active workspace to the board's or the team's before anything is
 * written — and it is the id the row POINTS AT that came from somewhere else.
 * `exists:users,id` is satisfied by every account in the product;
 * `exists:teams,id` is satisfied by every team the reader can see, and reads
 * span every workspace they belong to.
 *
 * ⚠️ AND NOTHING WOULD HAVE REPORTED IT. The person added reads a board they
 * were never meant to; the workspace that owns it sees a name on a roster
 * with no reason to doubt it, because every screen resolves that name through
 * the directory without asking where the id came from.
 */
class GrantsAcrossWorkspacesTest extends TestCase
{
    private User $owner;
    private int $alpha;
    private int $beta;
    private int $alphaBoard;
    private int $alphaTeam;
    private int $betaTeam;

    /** The stranger: in Beta, and in Beta alone. */
    private const OUTSIDER = 152;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 151, 'name' => 'In Two Orgs', 'email' => 'both@example.test', 'password' => 'x'],
            ['id' => self::OUTSIDER, 'name' => 'Beta Only', 'email' => 'beta@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 151);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 151);
        $provisioner->addMember($this->beta, self::OUTSIDER);
        $this->owner = User::find(151);

        TenantContext::apply([$this->alpha], $this->alpha);
        $this->alphaBoard = (int) DB::table('spaces')->insertGetId([
            'name' => 'Alpha Board', 'visibility' => 'private', 'owner_user_id' => 151, 'created_by' => 151,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->alphaBoard, 'user_id' => 151, 'role' => 'owner',
            'created_by' => 151, 'created_at' => now(),
        ]);
        $this->alphaTeam = (int) DB::table('teams')->insertGetId([
            'name' => 'Alpha Team', 'created_by' => 151, 'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::apply([$this->beta], $this->beta);
        $this->betaTeam = (int) DB::table('teams')->insertGetId([
            'name' => 'Beta Team', 'created_by' => 151, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public function test_a_person_from_another_workspace_cannot_be_given_a_role_on_a_board(): void
    {
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson("/spaces/{$this->alphaBoard}/members", ['admin_id' => self::OUTSIDER, 'role' => 'editor'])
            ->assertStatus(422)
            ->assertJsonFragment(['error' => __('app.member_other_workspace')]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(0, DB::table('space_members')
            ->where('space_id', $this->alphaBoard)
            ->where('user_id', self::OUTSIDER)
            ->count());
    }

    public function test_a_team_from_another_workspace_cannot_be_granted_on_a_board(): void
    {
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson("/spaces/{$this->alphaBoard}/teams", ['team_id' => $this->betaTeam, 'role' => 'editor'])
            ->assertStatus(422)
            ->assertJsonFragment(['error' => __('app.team_other_workspace')]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(0, DB::table('space_teams')
            ->where('space_id', $this->alphaBoard)
            ->where('team_id', $this->betaTeam)
            ->count());
    }

    /** And the team of its OWN workspace still is, or the guard is a wall. */
    public function test_a_team_from_the_boards_own_workspace_is_granted(): void
    {
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson("/spaces/{$this->alphaBoard}/teams", ['team_id' => $this->alphaTeam, 'role' => 'editor'])
            ->assertOk();

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(1, DB::table('space_teams')
            ->where('space_id', $this->alphaBoard)
            ->where('team_id', $this->alphaTeam)
            ->count());
    }

    public function test_a_person_from_another_workspace_cannot_join_a_team(): void
    {
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson("/teams/{$this->alphaTeam}/members", ['admin_id' => self::OUTSIDER])
            ->assertStatus(422)
            ->assertJsonFragment(['error' => __('app.roster_other_workspace')]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(0, DB::table('team_members')
            ->where('team_id', $this->alphaTeam)
            ->where('user_id', self::OUTSIDER)
            ->count());
    }
}
