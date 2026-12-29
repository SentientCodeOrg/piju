<?php

namespace Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `TaskController::complete()`'s `openSubtaskIds` — the toast's data half.
 * dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md, "Recurring
 * parent" decision: the ids come off the COMPLETED occurrence, never the
 * successor, because only `repeats_with_parent` children are copied onto it
 * ({@see \App\Services\TaskService::copyRepeatingDescendants()}) and the rest
 * stay exactly where they were.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/CompleteOpenSubtaskIdsTest.php
 */
final class CompleteOpenSubtaskIdsTest extends TestCase
{
    private User $reader;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'complete_subtasks_reader',
            'email' => 'complete.subtasks.reader@example.test',
            'full_name' => 'Complete Subtasks Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $workspace = (new TenantProvisioner())->workspace('Complete Subtasks Org', ownerId: $readerId);
        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$workspace], $workspace);

        $this->spaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    private function insertTask(array $overrides = []): int
    {
        $readerId = (int) $this->reader->id;

        return (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $this->spaceId,
            'title' => 'Task',
            'created_by' => $readerId,
            'assigned_to' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides));
    }

    public function test_complete_answers_the_open_non_trashed_direct_children(): void
    {
        $parentId = $this->insertTask(['title' => 'Parent']);
        $openA = $this->insertTask(['title' => 'Open A', 'parent_task_id' => $parentId]);
        $openB = $this->insertTask(['title' => 'Open B', 'parent_task_id' => $parentId]);
        $this->insertTask(['title' => 'Done', 'parent_task_id' => $parentId, 'completed_at' => now()]);
        $trashedId = $this->insertTask(['title' => 'Trashed', 'parent_task_id' => $parentId]);
        DB::table('tasks')->where('id', $trashedId)->update(['deleted_at' => now()]);
        // A grandchild must never count — one level only.
        $this->insertTask(['title' => 'Grandchild', 'parent_task_id' => $openA]);

        $response = $this->actingAs($this->reader)
            ->postJson("/items/{$parentId}/complete")
            ->assertOk();

        $ids = $response->json('openSubtaskIds');
        sort($ids);
        $expected = [$openA, $openB];
        sort($expected);

        $this->assertSame($expected, $ids);
    }

    public function test_a_task_with_no_children_answers_an_empty_list(): void
    {
        $taskId = $this->insertTask(['title' => 'Leaf']);

        $this->actingAs($this->reader)
            ->postJson("/items/{$taskId}/complete")
            ->assertOk()
            ->assertJson(['openSubtaskIds' => []]);
    }

    /**
     * The recurring case the plan calls out by name: completing the parent
     * spawns a successor, `repeats_with_parent` children are copied onto it,
     * and `openSubtaskIds` must still name the OLD occurrence's children —
     * both the flagged and the unflagged one — and none of the copies.
     */
    public function test_a_repeating_parents_open_children_are_the_completed_occurrences_own(): void
    {
        $parentId = $this->insertTask(['title' => 'Weekly parent', 'due_date' => '2026-03-10']);
        $carriedOver = $this->insertTask([
            'title' => 'Carried step', 'parent_task_id' => $parentId, 'repeats_with_parent' => true,
        ]);
        $leftBehind = $this->insertTask([
            'title' => 'One-off note', 'parent_task_id' => $parentId, 'repeats_with_parent' => false,
        ]);

        $this->actingAs($this->reader)
            ->postJson("/items/{$parentId}/recurrence", ['frequency' => 'weekly'])
            ->assertOk();

        $response = $this->actingAs($this->reader)
            ->postJson("/items/{$parentId}/complete")
            ->assertOk();

        $ids = $response->json('openSubtaskIds');
        sort($ids);
        $expected = [$carriedOver, $leftBehind];
        sort($expected);

        $this->assertSame(
            $expected,
            $ids,
            'openSubtaskIds must name the completed occurrence\'s own children, never the successor\'s copies'
        );

        $successorId = (int) DB::table('tasks')
            ->where('space_id', $this->spaceId)
            ->whereNull('completed_at')
            ->whereNull('parent_task_id')
            ->value('id');

        $this->assertNotSame($parentId, $successorId, 'the successor must exist and differ from the completed task');

        $copiedIds = DB::table('tasks')->where('parent_task_id', $successorId)->pluck('id')->all();

        $this->assertEmpty(
            array_intersect($ids, $copiedIds),
            'none of the ids offered may belong to the successor'
        );
    }
}
