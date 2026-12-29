<?php

namespace Tests\Feature;

use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The pin trigger, from below the service that is allowed through it.
 *
 * ⚠️ THESE TESTS BYPASS `TaskTransferService` ON PURPOSE. {@see TaskTransferTest}
 * proves the service refuses the moves it should; this one proves the DATABASE
 * refuses them, which is a different claim and the one that still holds when a
 * future caller, a console command or a mistake reaches `tasks.tenant_id`
 * without going through the service at all.
 *
 * `piju_tenant_is_pinned()` is ONE function shared by about sixty triggers, so
 * every condition relaxed in it is relaxed for `spaces`, `notes`, `labels` and
 * the rest at the same time. That is why the exception wants all three of:
 * a transaction-local `app.transfer`, an `app.user_id`, and the workspace being
 * left being that person's own personal one.
 */
final class TenantPinExceptionTest extends TestCase
{
    private int $userId;
    private int $otherUserId;
    private int $personalTenantId;
    private int $otherPersonalTenantId;
    private int $companyA;
    private int $companyB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->userId = $this->makeUser('pin_tester');
        $this->otherUserId = $this->makeUser('pin_other');

        $provisioner = new TenantProvisioner();

        $this->personalTenantId = $provisioner->personalTenantFor($this->userId, 'Pin Personal');
        $this->otherPersonalTenantId = $provisioner->personalTenantFor($this->otherUserId, 'Other Personal');
        $this->companyA = $provisioner->workspace('Pin Alpha', ownerId: $this->userId);
        $this->companyB = $provisioner->workspace('Pin Beta', ownerId: $this->userId);
    }

    private function makeUser(string $prefix): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => $prefix . '_' . bin2hex(random_bytes(4)),
            'email' => $prefix . '.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Pin Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** A bare space in the named workspace, written straight past the services. */
    private function makeSpace(int $tenantId, string $name): int
    {
        return (int) DB::table('spaces')->insertGetId([
            'tenant_id' => $tenantId,
            'name' => $name,
            'visibility' => 'private',
            'owner_user_id' => $this->userId,
            'created_by' => $this->userId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function assertPinned(callable $write): void
    {
        try {
            $write();
            $this->fail('The pin trigger let a tenant_id change through.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('tenant_id is pinned', $e->getMessage());
        }
    }

    public function test_the_pin_is_absolute_without_the_transfer_flag(): void
    {
        TenantContext::apply(
            [$this->personalTenantId, $this->companyA],
            $this->personalTenantId,
            $this->userId
        );

        $spaceId = $this->makeSpace($this->personalTenantId, 'Pinned Board');

        // Everything the exception wants is true EXCEPT the flag: the row is in
        // this person's own personal workspace and they are who they say. The
        // door stays shut, because the flag is what says a transfer is underway.
        $this->assertPinned(function () use ($spaceId): void {
            TenantContext::actIn($this->companyA);
            DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyA]);
        });
    }

    public function test_the_flag_does_not_survive_the_transaction_that_set_it(): void
    {
        TenantContext::apply(
            [$this->personalTenantId, $this->companyA],
            $this->personalTenantId,
            $this->userId
        );

        // Set the flag transaction-locally and let the transaction end.
        DB::transaction(function (): void {
            DB::statement("SELECT set_config('app.transfer', '1', true)");
        });

        $spaceId = $this->makeSpace($this->personalTenantId, 'Later Board');

        $this->assertPinned(function () use ($spaceId): void {
            TenantContext::actIn($this->companyA);
            DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyA]);
        });
    }

    public function test_a_member_of_two_company_workspaces_cannot_move_a_row_between_them(): void
    {
        TenantContext::apply(
            [$this->personalTenantId, $this->companyA, $this->companyB],
            $this->companyA,
            $this->userId
        );

        $spaceId = $this->makeSpace($this->companyA, 'Alpha Board');

        // The flag is set and the person is named. Neither buys anything: the
        // workspace being left is a COMPANY one, and this is the general
        // cross-workspace move the exception deliberately does not grant.
        $this->assertPinned(function () use ($spaceId): void {
            DB::transaction(function () use ($spaceId): void {
                DB::statement("SELECT set_config('app.transfer', '1', true)");
                TenantContext::actIn($this->companyB);
                DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyB]);
            });
        });
    }

    public function test_another_persons_personal_workspace_is_not_a_door_even_from_inside_it(): void
    {
        // ⚠️ THE MEMBERSHIP IS FORGED ON PURPOSE. The application refuses to add
        // anybody to a personal workspace, and PersonalWorkspaceIsolationTest
        // proves it. This test asks what the DATABASE does when that promise has
        // already been broken — by an older row, a future bug, a direct write —
        // because that is the only question a backstop is for. The earlier
        // version of this exception said "any personal workspace you are a
        // member of" and would have let this through.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->otherPersonalTenantId,
            'user_id' => $this->userId,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::apply(
            [$this->personalTenantId, $this->otherPersonalTenantId, $this->companyA],
            $this->otherPersonalTenantId,
            $this->userId
        );

        $spaceId = $this->makeSpace($this->otherPersonalTenantId, 'Not Yours');

        $this->assertPinned(function () use ($spaceId): void {
            DB::transaction(function () use ($spaceId): void {
                DB::statement("SELECT set_config('app.transfer', '1', true)");
                TenantContext::actIn($this->companyA);
                DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyA]);
            });
        });
    }

    public function test_an_unnamed_actor_gets_nothing(): void
    {
        // The scheduler, a console sweep, a publication rendering as its
        // publisher: a context applied without a person. `app.user_id` reads 0,
        // which is nobody's personal workspace.
        TenantContext::apply([$this->personalTenantId, $this->companyA], $this->personalTenantId);

        $spaceId = $this->makeSpace($this->personalTenantId, 'Unowned Board');

        $this->assertPinned(function () use ($spaceId): void {
            DB::transaction(function () use ($spaceId): void {
                DB::statement("SELECT set_config('app.transfer', '1', true)");
                TenantContext::actIn($this->companyA);
                DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyA]);
            });
        });
    }

    public function test_your_own_personal_workspace_with_the_flag_is_the_one_way_through(): void
    {
        TenantContext::apply(
            [$this->personalTenantId, $this->companyA],
            $this->personalTenantId,
            $this->userId
        );

        $spaceId = $this->makeSpace($this->personalTenantId, 'Adoptable Board');

        DB::transaction(function () use ($spaceId): void {
            DB::statement("SELECT set_config('app.transfer', '1', true)");
            TenantContext::actIn($this->companyA);
            DB::table('spaces')->where('id', $spaceId)->update(['tenant_id' => $this->companyA]);
        });

        TenantContext::actIn($this->companyA);

        $this->assertSame(
            $this->companyA,
            (int) DB::table('spaces')->where('id', $spaceId)->value('tenant_id')
        );
    }
}
