<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A team is managed by whoever runs the TEAM'S workspace.
 *
 * `tenant.admin` asks about the workspace the session sits in, and
 * `TeamController::actOn()` then moves to the team's. A plain member of B who
 * runs some other workspace A — anybody may create one — passed the gate from
 * A and wrote B's rosters, because nothing asked about B again.
 */
class TeamWritesNeedAdminOfTeamWorkspaceTest extends TestCase
{
    private int $a;
    private int $b;
    private int $team;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 201, 'name' => 'Mallory', 'email' => 'mallory@example.test', 'password' => 'x', 'full_name' => 'Mallory'],
            ['id' => 202, 'name' => 'Alice', 'email' => 'alice@example.test', 'password' => 'x', 'full_name' => 'Alice'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->a = $provisioner->workspace('A', ownerId: 201);
        $this->b = $provisioner->workspace('B', ownerId: 202);
        $provisioner->addMember($this->b, 201, 'member');

        TenantContext::apply([$this->b], $this->b);
        $this->team = (int) DB::table('teams')->insertGetId([
            'tenant_id' => $this->b, 'name' => 'B Roster',
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function asMalloryFromA(): self
    {
        return $this->actingAs(User::find(201))->withSession(['active_tenant_id' => $this->a]);
    }

    public function test_a_member_of_the_teams_workspace_cannot_write_it_from_one_they_run(): void
    {
        $this->asMalloryFromA()->postJson("/teams/{$this->team}/members", ['admin_id' => 201])->assertForbidden();
        $this->asMalloryFromA()->postJson("/teams/{$this->team}/update", ['name' => 'Renamed'])->assertForbidden();
        $this->asMalloryFromA()->postJson("/teams/{$this->team}/archive")->assertForbidden();
        $this->asMalloryFromA()->postJson("/teams/{$this->team}/delete")->assertForbidden();
        $this->asMalloryFromA()->postJson('/teams', ['name' => 'Smuggled', 'tenant_id' => $this->b])->assertForbidden();

        TenantContext::apply([$this->b], $this->b);
        $this->assertSame(0, DB::table('team_members')->where('team_id', $this->team)->count());
        $this->assertSame(1, DB::table('teams')->where('id', $this->team)->where('name', 'B Roster')->whereNull('archived_at')->count());
        $this->assertSame(0, DB::table('teams')->where('name', 'Smuggled')->count());
    }

    public function test_the_admin_of_the_teams_workspace_still_can(): void
    {
        $this->actingAs(User::find(202))
            ->withSession(['active_tenant_id' => $this->b])
            ->postJson("/teams/{$this->team}/members", ['admin_id' => 201])
            ->assertOk();

        TenantContext::apply([$this->b], $this->b);
        $this->assertSame(1, DB::table('team_members')->where('team_id', $this->team)->where('user_id', 201)->count());
    }

    /** The screen draws controls only for somebody the endpoints will honour. */
    public function test_the_screen_offers_no_controls_for_a_workspace_the_reader_does_not_run(): void
    {
        $this->asMalloryFromA()
            ->get('/workspace/teams?workspace=' . $this->b)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('workspaceId', $this->b)
                ->where('canEditTeams', false)
                ->etc());
    }
}
