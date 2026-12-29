<?php

namespace Tests\Feature;

use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\RefusesUnderRls;
use Tests\TestCase;

class TenantIsolationTest extends TestCase
{
    use RefusesUnderRls;

    private int $orgOne;
    private int $solo;
    private int $stranger;

    /** Seeded the way production does it: users, then provisioned tenants. */
    private function seedFixtures(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 7, 'name' => 'Member Of Two', 'email' => 'two@example.test', 'password' => 'x'],
            ['id' => 9, 'name' => 'Stranger', 'email' => 'stranger@example.test', 'password' => 'x'],
        ]);

        $p = new TenantProvisioner();
        $this->orgOne = $p->workspace('Org One', ownerId: 7);
        $this->solo = $p->personalTenantFor(7, 'Solo');
        $this->stranger = $p->workspace('Stranger', ownerId: 9);

        // Teams are ordinary tenant-scoped rows, written through the app path.
        foreach ([[$this->orgOne, 'Org One Team'], [$this->stranger, 'Stranger Team']] as [$tenant, $name]) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('teams')->insert([
                'tenant_id' => $tenant, 'name' => $name, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    public function test_reads_span_every_tenant_the_user_belongs_to(): void
    {
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne, $this->solo], $this->orgOne);

        $this->assertSame(
            [$this->orgOne, $this->solo],
            DB::table('tenants')->orderBy('id')->pluck('id')->map('intval')->all()
        );
        $this->assertSame(1, DB::table('teams')->count(), "the stranger tenant's team is invisible");
    }

    public function test_a_write_lands_only_in_the_active_tenant(): void
    {
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne, $this->solo], $this->solo);

        DB::table('teams')->insert(['tenant_id' => $this->solo, 'name' => 'ok', 'created_at' => now(), 'updated_at' => now()]);

        $this->assertDatabaseRefuses(
            fn () => DB::table('teams')->insert([
                'tenant_id' => $this->orgOne, 'name' => 'wrong tenant', 'created_at' => now(), 'updated_at' => now(),
            ]),
            self::RLS_REFUSED
        );

        $this->assertSame(2, DB::table('teams')->count(), 'the outer transaction survived the refusal');
    }

    public function test_a_team_cannot_be_moved_between_workspaces(): void
    {
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne, $this->solo], $this->orgOne);
        $id = DB::table('teams')->where('tenant_id', $this->orgOne)->value('id');

        $this->assertDatabaseRefuses(
            fn () => DB::table('teams')->where('id', $id)->update(['tenant_id' => $this->solo]),
            self::RLS_REFUSED
        );
    }

    /**
     * ⚠️ THE OTHER DIRECTION, WHICH THE TEST ABOVE NEVER TRIED AND WHICH USED
     * TO SUCCEED. `WITH CHECK` is handed the NEW row only, so
     * `tenant_id = {active}` refuses a move AWAY from the active workspace
     * — what the test above does — and PERMITS a move INTO it. Same policy,
     * same table, opposite answers, and only one of the two was ever asked.
     *
     * Measured before `Rls::pinTenant()` existed: `UPDATE 1`, and the stranger
     * workspace's team was in this one.
     */
    public function test_a_team_cannot_be_moved_INTO_the_active_workspace_either(): void
    {
        $this->seedFixtures();

        // Belong to both, and be acting in the one the row would move to.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->stranger, 'user_id' => 7, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::apply([$this->orgOne, $this->solo, $this->stranger], $this->orgOne);

        $id = DB::table('teams')->where('tenant_id', $this->stranger)->value('id');
        $this->assertNotNull($id, 'the fixture must be visible before the move is attempted');

        $this->assertDatabaseRefuses(
            fn () => DB::table('teams')->where('id', $id)->update(['tenant_id' => $this->orgOne]),
            self::RLS_REFUSED
        );

        $this->assertSame(
            $this->stranger,
            (int) DB::table('teams')->where('id', $id)->value('tenant_id'),
            'the team stayed where it was'
        );
    }

    /**
     * ⚠️ WHAT MAKES A SECOND WORKSPACE WRITABLE AT ALL. Somebody imported
     * from three Sentient OS instances belongs to three workspaces, reads
     * all three, and could write to exactly one — the lowest id — because the
     * active tenant was never set from anything. Moving it to the row being
     * worked on is what {@see TenantContext::actIn()} does, and moving it takes
     * the column DEFAULT with it, which is the half that matters: every child
     * row a write produces lands beside its parent instead of under whichever
     * workspace the session happened to be pointing at.
     */
    public function test_the_active_workspace_can_follow_the_row_being_worked_on(): void
    {
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne, $this->solo], $this->orgOne);

        TenantContext::actIn($this->solo);

        $this->assertSame($this->solo, TenantContext::current()['active']);

        // The default follows, which is the point: nothing in this application
        // passes tenant_id on a write.
        DB::table('teams')->insert(['name' => 'wrote itself into solo', 'created_at' => now(), 'updated_at' => now()]);

        $this->assertSame(
            $this->solo,
            (int) DB::table('teams')->where('name', 'wrote itself into solo')->value('tenant_id')
        );
    }

    /** It moves the POINTER into the membership list, and never widens the list. */
    public function test_acting_in_a_tenant_you_do_not_belong_to_is_ignored(): void
    {
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne, $this->solo], $this->orgOne);

        TenantContext::actIn($this->stranger);

        $this->assertSame(
            $this->orgOne,
            TenantContext::current()['active'],
            'a tenant outside the membership list must not become active'
        );
    }

    public function test_a_guest_sees_nothing(): void
    {
        $this->seedFixtures();
        TenantContext::clear();

        $this->assertSame(0, DB::table('tenants')->count());
        $this->assertSame(0, DB::table('teams')->count());
    }

    public function test_memberships_come_from_the_database_not_the_request(): void
    {
        $this->seedFixtures();

        $actual = TenantContext::membershipsFor(7);
        $this->assertSame([$this->orgOne, $this->solo], $actual);
        $this->assertNotContains($this->stranger, $actual);

        $this->expectException(\InvalidArgumentException::class);
        TenantContext::apply($actual, $this->stranger);   // forged active tenant
    }

    public function test_the_context_works_outside_a_transaction(): void
    {
        // SET LOCAL would be a silent no-op here, and RefreshDatabase's own
        // transaction would have hidden that. Prove the session-scoped form.
        $this->seedFixtures();
        TenantContext::apply([$this->orgOne], $this->orgOne);

        $this->assertSame(
            ['ids' => [$this->orgOne], 'active' => $this->orgOne],
            TenantContext::current()
        );
    }
}
