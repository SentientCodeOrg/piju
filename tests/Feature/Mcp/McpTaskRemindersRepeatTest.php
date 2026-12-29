<?php

namespace Tests\Feature\Mcp;

use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `reminders` and `repeat` on `create_task`, `update_task` and `get_task`.
 *
 * @package Tests\Feature\Mcp
 */
final class McpTaskRemindersRepeatTest extends TestCase
{
    use BuildsTaskSchema;

    private User $person;
    private int $space;
    private int $taskId;
    private TaskAccessService $access;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->access = app(TaskAccessService::class);
        $this->person = $this->admin('remind-owner');
        $this->access->flush();
        $this->space = (int) (new TaskSpaceService($this->access, new TaskNotifier($this->access)))->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
        $this->taskId = (int) (new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access)))
            ->create($this->space, ['title' => 'Pay rent'], (int) $this->person->id)->id;
        $this->access->flush();
    }

    private function invoke(string $tool, array $arguments, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . ($as ?? $this->person)->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();
    }

    /** @return array<string, mixed> */
    private function ok(string $tool, array $arguments): array
    {
        $r = $this->invoke($tool, $arguments);
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r->json('result.structuredContent');
    }

    private function refused(string $tool, array $arguments): string
    {
        $r = $this->invoke($tool, $arguments);
        $this->assertTrue((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return (string) $r->json('result.content.0.text');
    }

    public function test_a_new_task_reads_as_no_reminders_and_no_repeat(): void
    {
        $task = $this->ok('get_task', ['task_id' => $this->taskId]);

        $this->assertSame([], $task['reminders']);
        $this->assertNull($task['repeat']);
    }

    public function test_update_task_sets_reminders_after_the_due_date_and_get_task_reads_them_back(): void
    {
        $out = $this->ok('update_task', [
            'task_id' => $this->taskId,
            'due_date' => '2030-01-10', 'due_time' => '09:00',
            'reminders' => [['offset' => 30], ['at' => '2030-01-09T18:00:00+00:00']],
        ]);

        $this->assertSame(['task.schedule', 'task.reminders'], $out['applied']);
        $this->assertSame([['offset' => 30], ['at' => '2030-01-09T18:00:00+00:00']], $this->ok('get_task', ['task_id' => $this->taskId])['reminders']);

        $this->ok('update_task', ['task_id' => $this->taskId, 'reminders' => []]);
        $this->assertSame([], $this->ok('get_task', ['task_id' => $this->taskId])['reminders']);
    }

    public function test_a_bad_reminder_changes_nothing(): void
    {
        $this->refused('update_task', ['task_id' => $this->taskId, 'title' => 'Renamed', 'reminders' => array_fill(0, 6, ['offset' => 5])]);

        $this->assertSame('Pay rent', Task::find($this->taskId)->title);
    }

    public function test_update_task_sets_and_stops_a_repeat(): void
    {
        $this->ok('update_task', ['task_id' => $this->taskId, 'due_date' => '2030-01-10', 'repeat' => ['frequency' => 'weekly', 'weekdays' => '1,4', 'mode' => 'on_schedule']]);

        $repeat = $this->ok('get_task', ['task_id' => $this->taskId])['repeat'];
        $this->assertSame(['weekly', 1, '1,4', 'on_schedule'], [$repeat['frequency'], $repeat['interval'], $repeat['weekdays'], $repeat['mode']]);

        $this->assertSame(['task.repeat'], $this->ok('update_task', ['task_id' => $this->taskId, 'repeat' => null])['applied']);
        $this->assertNull($this->ok('get_task', ['task_id' => $this->taskId])['repeat']);
    }

    public function test_create_task_takes_reminders_and_repeat(): void
    {
        $id = $this->ok('create_task', [
            'title' => 'Water plants', 'space_id' => $this->space, 'due_date' => '2030-01-10',
            'repeat' => ['frequency' => 'daily', 'interval' => 2], 'reminders' => [['offset' => 0]],
        ])['id'];

        $task = $this->ok('get_task', ['task_id' => $id]);
        $this->assertSame([['offset' => 0]], $task['reminders']);
        $this->assertSame(['daily', 2], [$task['repeat']['frequency'], $task['repeat']['interval']]);
    }

    public function test_create_task_with_a_malformed_repeat_creates_nothing(): void
    {
        $before = Task::count();

        $this->refused('create_task', ['title' => 'Nope', 'space_id' => $this->space, 'repeat' => ['frequency' => 'hourly']]);

        $this->assertSame($before, Task::count());
    }

    public function test_a_refused_follow_up_names_the_task_it_created(): void
    {
        $parent = $this->taskId;
        // A subtask cannot repeat: the rule is the service's, so the task is made first.
        $text = $this->refused('create_task', ['title' => 'Sub', 'space_id' => $this->space, 'parent_task_id' => $parent, 'repeat' => ['frequency' => 'daily']]);

        $made = (int) Task::where('title', 'Sub')->value('id');
        $this->assertGreaterThan(0, $made);
        $this->assertStringContainsString('#' . $made, $text);
    }

    public function test_a_repeat_without_frequency_is_refused_not_read_as_stop(): void
    {
        $this->ok('update_task', ['task_id' => $this->taskId, 'due_date' => '2030-01-10', 'repeat' => ['frequency' => 'daily']]);

        $this->refused('update_task', ['task_id' => $this->taskId, 'repeat' => ['interval' => 2]]);

        $this->assertSame('daily', $this->ok('get_task', ['task_id' => $this->taskId])['repeat']['frequency']);
    }

    public function test_a_reminder_the_service_would_refuse_creates_no_task(): void
    {
        $before = Task::count();

        foreach ([[['offset' => 7]], [['at' => 'tomorrow']], [['offset' => 5, 'at' => '2030-01-09T18:00:00Z']], [['offset' => 5], ['offset' => 5]]] as $bad) {
            $this->refused('create_task', ['title' => 'Nope', 'space_id' => $this->space, 'reminders' => $bad]);
        }

        $this->assertSame($before, Task::count());
    }

    public function test_a_viewer_sets_their_own_reminders_and_nobody_sees_anybody_elses(): void
    {
        $viewer = $this->admin('remind-viewer');
        (new TaskSpaceService($this->access, new TaskNotifier($this->access)))
            ->addMember(\App\Models\Space::find($this->space), (int) $viewer->id, \App\Models\SpaceMember::ROLE_VIEWER, (int) $this->person->id);
        $this->ok('update_task', ['task_id' => $this->taskId, 'due_date' => '2030-01-10', 'reminders' => [['offset' => 60]]]);

        $r = $this->invoke('update_task', ['task_id' => $this->taskId, 'reminders' => [['offset' => 5]]], $viewer);
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        $this->assertSame([['offset' => 5]], $this->invoke('get_task', ['task_id' => $this->taskId], $viewer)->json('result.structuredContent.reminders'));
        $this->assertSame([['offset' => 60]], $this->ok('get_task', ['task_id' => $this->taskId])['reminders']);
    }
}
