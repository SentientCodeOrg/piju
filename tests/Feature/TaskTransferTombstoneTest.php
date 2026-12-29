<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\Api\SyncCursor;
use App\Services\TaskPurgeService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TaskTransferService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * A task transferred out of a workspace reaches the source's OTHER devices as
 * an ordinary `tombstones.task` id — see the task_departures migration.
 */
final class TaskTransferTombstoneTest extends TestCase
{
    private User $user;
    private int $personal;
    private int $company;
    private Space $personalSpace;
    private Space $companySpace;

    protected function setUp(): void
    {
        parent::setUp();

        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'departure_' . bin2hex(random_bytes(4)),
            'email' => 'departure.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Departure Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->user = User::findOrFail($userId);

        $provisioner = new TenantProvisioner();
        $this->personal = $provisioner->personalTenantFor($userId, 'Personal');
        $this->company = $provisioner->workspace('Company', ownerId: $userId);

        TenantContext::apply([$this->personal, $this->company], $this->personal, $userId);
        $this->personalSpace = app(TaskSpaceService::class)->personalFor($userId);

        TenantContext::actIn($this->company);
        $this->companySpace = app(TaskSpaceService::class)->create(['name' => 'Board'], $userId);

        TenantContext::actIn($this->personal);
    }

    /** @return array{0: Task, 1: Task} */
    private function taskWithChild(): array
    {
        $links = app(TaskSpaceLinkService::class);
        $parent = Task::create(['space_id' => $this->personalSpace->id, 'title' => 'Leaving', 'created_by' => $this->user->id]);
        $links->createHome($parent, (int) $this->user->id, null);
        $child = Task::create(['space_id' => $this->personalSpace->id, 'parent_task_id' => $parent->id, 'title' => 'Child', 'created_by' => $this->user->id]);
        $links->createHome($child, (int) $this->user->id, null);

        return [$parent, $child];
    }

    private function transfer(Task $task): void
    {
        app(TaskTransferService::class)->transfer($task, (int) $this->companySpace->id, null, (int) $this->user->id);
        TenantContext::actIn($this->personal);
    }

    private function sync(User $user, int $tenantId, ?string $cursor = null): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();

        return $this->getJson(
            '/api/v1/tasks/sync' . ($cursor === null ? '' : '?cursor=' . urlencode($cursor)),
            [
                'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
                'X-Tenant-Id' => (string) $tenantId,
            ]
        )->assertOk();
    }

    public function test_a_second_device_in_the_source_drops_the_task_and_its_child(): void
    {
        [$parent, $child] = $this->taskWithChild();

        $first = $this->sync($this->user, $this->personal);
        $this->assertContains((int) $parent->id, array_column($first->json('tasks'), 'id'));

        $this->transfer($parent);

        // ⚠️ Pinned to a closed second: a departure stamped in the still-open
        // one is sent again on the next pull (TaskSyncFeed::nextMark()), which
        // is harmless but would read here as "sent twice".
        $this->closeTheSecond();

        $second = $this->sync($this->user, $this->personal, (string) $first->json('cursor'));
        $this->assertEqualsCanonicalizing([(int) $parent->id, (int) $child->id], $second->json('tombstones.task'));
        $this->assertNotContains((int) $parent->id, array_column($second->json('tasks'), 'id'));

        // Sent once: the mark moves past it.
        $third = $this->sync($this->user, $this->personal, (string) $second->json('cursor'));
        $this->assertSame([], $third->json('tombstones.task'));

        // The destination shows it normally.
        $dest = $this->sync($this->user, $this->company);
        $this->assertContains((int) $parent->id, array_column($dest->json('tasks'), 'id'));
        $this->assertNotContains((int) $parent->id, $dest->json('tombstones.task'));
    }

    public function test_a_first_sync_sends_no_departure_and_seeds_the_mark(): void
    {
        [$parent] = $this->taskWithChild();
        $this->transfer($parent);
        $this->closeTheSecond();

        $first = $this->sync($this->user, $this->personal);
        $this->assertSame([], $first->json('tombstones.task'));

        $second = $this->sync($this->user, $this->personal, (string) $first->json('cursor'));
        $this->assertSame([], $second->json('tombstones.task'));
    }

    /** A cursor minted before `task_departures` carries no mark and gets every retained one. */
    public function test_a_cursor_with_no_departure_mark_gets_every_retained_departure(): void
    {
        [$a, $aChild] = $this->taskWithChild();
        $this->transfer($a);
        [$b, $bChild] = $this->taskWithChild();
        $this->transfer($b);
        $this->closeTheSecond();

        $first = $this->sync($this->user, $this->personal);
        $this->assertSame([], $first->json('tombstones.task'));

        $seeded = SyncCursor::decode((string) $first->json('cursor'), $this->personal, 90);
        $this->assertNotNull($seeded?->markFor('departure'), 'fixture: the first sync seeds the mark');
        $marks = $seeded->marks;
        unset($marks['departure']);
        $old = $seeded->advanced($marks, $seeded->spaceIds, $seeded->issuedAt)->encode();

        $second = $this->sync($this->user, $this->personal, $old);
        $this->assertEqualsCanonicalizing(
            [(int) $a->id, (int) $aChild->id, (int) $b->id, (int) $bChild->id],
            $second->json('tombstones.task')
        );
    }

    private function closeTheSecond(): void
    {
        DB::table('task_departures')->where('tenant_id', $this->personal)
            ->update(['departed_at' => now()->subMinute()]);
    }

    public function test_an_unrelated_tenant_never_sees_the_departure(): void
    {
        $otherId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'stranger_' . bin2hex(random_bytes(4)),
            'email' => 'stranger.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Stranger',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $other = User::findOrFail($otherId);
        $otherTenant = (new TenantProvisioner())->personalTenantFor($otherId, 'Stranger');

        $before = $this->sync($other, $otherTenant);
        TenantContext::apply([$this->personal, $this->company], $this->personal, (int) $this->user->id);

        [$parent] = $this->taskWithChild();
        $this->transfer($parent);

        $after = $this->sync($other, $otherTenant, (string) $before->json('cursor'));
        $this->assertSame([], $after->json('tombstones.task'));

        // And the row itself is invisible from the stranger's context.
        TenantContext::apply([$otherTenant], $otherTenant, $otherId);
        $this->assertSame(0, DB::table('task_departures')->count());
    }

    public function test_departures_age_out_with_the_retention_window(): void
    {
        [$parent] = $this->taskWithChild();
        $this->transfer($parent);
        $this->assertSame(2, DB::table('task_departures')->where('tenant_id', $this->personal)->count());

        $this->travel(91)->days();
        app(TaskPurgeService::class)->purge(90);

        $this->assertSame(0, DB::table('task_departures')->where('tenant_id', $this->personal)->count());
    }

    public function test_erasure_leaves_no_departure_behind(): void
    {
        [$parent] = $this->taskWithChild();
        $this->transfer($parent);
        $this->assertSame(2, DB::connection('pgsql_reporting')->table('task_departures')->where('tenant_id', $this->personal)->count());

        app(AccountDeletion::class)->erase((int) $this->user->id);

        $this->assertSame(
            0,
            DB::connection('pgsql_reporting')->table('task_departures')->where('tenant_id', $this->personal)->count()
        );
    }
}
