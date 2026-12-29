<?php

namespace Tests\Feature;

use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantSpan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A purge that runs with a CORRECT tenant context, and erases from one tenant.
 *
 * Sentient OS cannot express this case: it has one tenant by construction, so
 * every delete there is complete by definition. It stops being complete the
 * moment a person belongs to more than one workspace.
 */
class CrossTenantErasureTest extends TestCase
{
    private int $orgA;
    private int $orgB;

    private function seedPersonInTwoOrgs(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 7, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
            ['id' => 9, 'name' => 'Unrelated', 'email' => 'nine@example.test', 'password' => 'x'],
        ]);

        $p = new TenantProvisioner();
        $this->orgA = $p->workspace('Org A', ownerId: 7);
        $this->orgB = $p->workspace('Org B', ownerId: 7);

        foreach ([$this->orgA, $this->orgB] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            $teamId = DB::table('teams')->insertGetId([
                'tenant_id' => $tenant, 'name' => 'Team', 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('team_members')->insert([
                'tenant_id' => $tenant, 'team_id' => $teamId, 'user_id' => 7,
                'role' => 'member', 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    /** THE BUG. A correct context, rows really deleted, and the person survives elsewhere. */
    public function test_a_delete_under_one_tenant_context_leaves_the_other_intact(): void
    {
        $this->seedPersonInTwoOrgs();

        // Exactly what purgeUser() does: DB::table(..)->where(..)->delete(),
        // written when the only scope was the whole database.
        TenantContext::apply([$this->orgA], $this->orgA);
        $deleted = DB::table('team_members')->where('user_id', 7)->delete();

        $this->assertSame(1, $deleted, 'rows WERE deleted, so no blindness check fires');

        $surviving = DB::connection('pgsql_reporting')->table('team_members')->where('user_id', 7)->count();
        $this->assertSame(1, $surviving, 'and the person is still a member of the other workspace');

        // The actor cannot see the survivor, which is why nothing reports it.
        $this->assertSame(0, DB::table('team_members')->where('user_id', 7)->count());
    }

    /** THE FIX. */
    public function test_tenant_span_erases_from_every_workspace(): void
    {
        $this->seedPersonInTwoOrgs();

        $visited = TenantSpan::erase(7, ['team_members' => 'user_id']);

        $this->assertSame([$this->orgA, $this->orgB], $visited);
        $this->assertSame(
            0,
            DB::connection('pgsql_reporting')->table('team_members')->where('user_id', 7)->count(),
            'nothing of theirs survives in any tenant'
        );
    }

    /**
     * ⚠️ A ROW IN A WORKSPACE THEY DO NOT BELONG TO IS REACHED, and it used to
     * be the case this file asserted must THROW. Both are true statements about
     * a partial erasure; reaching it is the better one, and AGENTS.md's rule is
     * that erasure must span every workspace holding something of theirs — the
     * memberships were only ever a proxy for that, and 2026-09-04 measured what
     * the proxy costs. {@see TenantSpan::erase()} asks the tables themselves
     * where the rows are, so the proof below it is now belt and braces rather
     * than the thing doing the work.
     */
    public function test_a_row_in_a_workspace_they_do_not_belong_to_is_still_erased(): void
    {
        $this->seedPersonInTwoOrgs();

        // A membership row planted in a tenant user 7 is NOT in: no per-tenant
        // pass driven by `tenant_users` would ever go there.
        $stranger = (new TenantProvisioner())->workspace('Stranger', ownerId: 9);
        TenantContext::apply([$stranger], $stranger);
        $teamId = DB::table('teams')->insertGetId([
            'tenant_id' => $stranger, 'name' => 'T', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('team_members')->insert([
            'tenant_id' => $stranger, 'team_id' => $teamId, 'user_id' => 7,
            'role' => 'member', 'created_at' => now(), 'updated_at' => now(),
        ]);
        TenantContext::clear();

        $this->assertNotContains($stranger, TenantContext::membershipsFor(7));

        $visited = TenantSpan::erase(7, ['team_members' => 'user_id']);

        $this->assertContains($stranger, $visited, 'the span never went where the row was');
        $this->assertSame(
            0,
            DB::connection('pgsql_reporting')->table('team_members')->where('user_id', 7)->count()
        );
    }

    /**
     * ⚠️ AND AN ORGLESS ROW GOES FOR SOMEBODY IN NO WORKSPACE AT ALL. The span
     * has nothing to visit for them, so a table with no `tenant_id` — reachable
     * whatever the context is — would otherwise survive an erasure that
     * reported success, which is the shape the account erasure was found in.
     */
    public function test_an_orgless_row_goes_for_somebody_in_no_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 11, 'name' => 'Nowhere', 'email' => 'nowhere@example.test', 'password' => 'x'],
        ]);

        DB::table('space_pins')->insert([
            'user_id' => 11, 'space_id' => 1, 'created_at' => now(),
        ]);

        $this->assertSame([], TenantContext::membershipsFor(11));

        TenantSpan::erase(11, ['space_pins' => 'user_id']);

        $this->assertSame(
            0,
            DB::connection('pgsql_reporting')->table('space_pins')->where('user_id', 11)->count()
        );
    }
}
