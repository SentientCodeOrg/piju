<?php

namespace Tests\Feature;

use App\Models\TaskReminder as TaskReminderRow;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `task.reminders` — the whole-set sync command, R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md (D4), `task.labels`'s shape.
 *
 * And the web route `PUT /tasks/items/{task}/reminders`, which calls the same
 * service.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=r1rem php vendor/bin/phpunit tests/Feature/TaskReminderCommandTest.php
 */
final class TaskReminderCommandTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private User $owner;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->taskId = (int) $this->tasks->create($spaceId, [
            'title' => 'Ship it', 'due_date' => '2026-10-01', 'due_time' => '09:00',
        ], (int) $this->owner->id)->id;
    }

    /** @param array<string, mixed> $args */
    private function send(string $type, array $args, ?User $as = null): TestResponse
    {
        $this->owner = $as ?? $this->owner;
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => $type, 'args' => $args],
        ]], $this->headers())->assertOk();
    }

    private function rows(): \Illuminate\Support\Collection
    {
        return TaskReminderRow::query()->where('task_id', $this->taskId)->where('user_id', $this->owner->id)->get();
    }

    public function test_the_command_replaces_the_set(): void
    {
        $this->send('task.reminders', ['task_id' => $this->taskId, 'reminders' => [['offset' => 30]]])
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertCount(1, $this->rows());
    }

    public function test_the_command_is_idempotent_on_replay(): void
    {
        $args = ['task_id' => $this->taskId, 'reminders' => [['offset' => 30], ['offset' => 60]]];

        $this->send('task.reminders', $args);
        $ids = $this->rows()->pluck('id')->sort()->values()->all();

        // Replaying the same set must not delete-and-reinsert — the same rows survive.
        $this->send('task.reminders', $args);
        $idsAgain = $this->rows()->pluck('id')->sort()->values()->all();

        $this->assertSame($ids, $idsAgain);
        $this->assertCount(2, $this->rows());
    }

    public function test_the_limit_of_five_is_enforced_through_the_command(): void
    {
        $args = ['task_id' => $this->taskId, 'reminders' => [
            ['offset' => 0], ['offset' => 5], ['offset' => 30], ['offset' => 60],
            ['offset' => 1440], ['offset' => 2880],
        ]];

        $this->send('task.reminders', $args)->assertJsonPath('results.0.status', 'error');
        $this->assertCount(0, $this->rows());
    }

    // -- the web PUT route -------------------------------------------------

    public function test_the_put_route_replaces_the_viewers_own_reminders(): void
    {
        $this->actingAs($this->owner)
            ->putJson('/items/' . $this->taskId . '/reminders', ['reminders' => [['offset' => 30]]])
            ->assertOk();

        $this->assertCount(1, $this->rows());
    }
}
