<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskHistoryFilter;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Settings;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The desktop drawer's online pieces on `/api/v1` — batch 2e of
 * dev-docs/2026-09-23-desktop-screens-parity.md. Each is the web's own
 * `TaskController`/`CommentController` action, driven here with a real Sanctum
 * bearer token, as `TaskActionApiTest` drives the ⋯ menu's verbs.
 */
final class TaskDrawerApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private int $spaceId = 0;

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

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    /** @return array<string, string> */
    private function headers(User $user, array $abilities = ['*']): array
    {
        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken];
    }

    private function task(string $title = 'A task', ?int $spaceId = null): Task
    {
        return $this->tasks->create($spaceId ?? $this->spaceId, ['title' => $title], (int) $this->owner->id);
    }

    private function comment(Task $task): Comment
    {
        return app(TaskCommentService::class)->create($task, 'Worth keeping', (int) $this->owner->id);
    }

    public function test_the_detail_read_carries_what_only_the_server_knows(): void
    {
        $task = $this->task();
        $this->comment($task);

        $this->getJson("/api/v1/tasks/{$task->id}", $this->headers($this->owner, [DeviceTokens::READ]))
            ->assertOk()
            ->assertJsonStructure([
                'task' => ['move_targets', 'time_entries', 'time_total_minutes', 'time_run', 'viewer_can_log_time', 'source_url',
                    'comments' => [['id', 'pinned']]],
                'timeline',
                'timeline_more',
            ]);
    }

    public function test_the_history_pages_by_cursor_on_both_doors(): void
    {
        $task = $this->task();

        for ($i = 0; $i < 3; $i++) {
            Activity::create([
                'task_id' => $task->id,
                'user_id' => $this->owner->id,
                'event_type' => Activity::TYPE_REOPENED,
                'created_at' => now()->addMinutes($i + 1),
            ]);
        }

        $read = $this->headers($this->owner, [DeviceTokens::READ]);
        $first = $this->getJson("/api/v1/tasks/{$task->id}/history", $read)->assertOk();
        $ids = array_column($first->json('timeline'), 'id');
        $this->assertCount(4, $ids);

        // Older than the second newest: the two below it, on the bearer door and on the session door.
        $this->getJson("/api/v1/tasks/{$task->id}/history?before={$ids[1]}", $read)
            ->assertOk()->assertJsonPath('timeline_more', false)
            ->assertJsonCount(2, 'timeline')->assertJsonPath('timeline.0.id', $ids[2]);
        foreach (['0', '-3', 'abc'] as $bad) {
            $this->getJson("/api/v1/tasks/{$task->id}/history?before={$bad}", $read)->assertStatus(422);
        }

        // Another task's event id is not a cursor into this one.
        $other = $this->task('Elsewhere');
        $foreign = (int) Activity::where('task_id', $other->id)->value('id');
        $this->getJson("/api/v1/tasks/{$task->id}/history?before={$foreign}", $read)
            ->assertOk()->assertJsonCount(0, 'timeline');

        // The session door, last: `actingAs` would otherwise leave the bearer door answering 401.
        $this->actingAs($this->owner)->getJson("/items/{$task->id}/history?before={$ids[1]}")
            ->assertOk()->assertJsonCount(2, 'timeline')->assertJsonPath('timeline.0.id', $ids[2]);
    }

    public function test_the_history_is_not_readable_by_someone_outside_the_workspace(): void
    {
        $task = $this->task();
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $this->getJson("/api/v1/tasks/{$task->id}/history")->assertUnauthorized();
        $this->getJson("/items/{$task->id}/history")->assertUnauthorized();

        // Signed in but with no role on the board: a 404 on both doors, with or without a cursor.

        $this->getJson("/api/v1/tasks/{$task->id}/history", $this->headers($stranger, [DeviceTokens::READ]))->assertNotFound();
        $this->getJson("/api/v1/tasks/{$task->id}/history?before=1&before_at=2026-01-01T00:00:00Z", $this->headers($stranger, [DeviceTokens::READ]))->assertNotFound();
        $this->actingAs($stranger)->getJson("/items/{$task->id}/history")->assertNotFound();
    }

    public function test_the_history_takes_a_valid_stamp_beside_the_cursor(): void
    {
        $task = $this->task();
        $read = $this->headers($this->owner, [DeviceTokens::READ]);

        $this->getJson("/api/v1/tasks/{$task->id}/history?before=999999&before_at=not-a-date", $read)->assertStatus(422);
        // The cursor row is gone (never existed here), the stamp is newer than the task's one event: the page goes on.
        $this->getJson("/api/v1/tasks/{$task->id}/history?before=999999&before_at=" . urlencode(now()->addDay()->toIso8601String()), $read)
            ->assertOk()->assertJsonCount(1, 'timeline');
    }

    public function test_the_detail_read_carries_the_readers_history_filter(): void
    {
        $task = $this->task();
        $read = $this->headers($this->owner, [DeviceTokens::READ]);

        $this->getJson("/api/v1/tasks/{$task->id}", $read)->assertOk()->assertJsonPath('history_filter', 'all');

        app(TaskHistoryFilter::class)->remember((int) $this->owner->id, 'comments');
        $this->app['auth']->forgetGuards();

        $this->getJson("/api/v1/tasks/{$task->id}", $read)->assertOk()->assertJsonPath('history_filter', 'comments');
    }

    public function test_the_history_read_carries_the_readers_history_filter_on_every_page(): void
    {
        $task = $this->task();
        $read = $this->headers($this->owner, [DeviceTokens::READ]);

        $this->getJson("/api/v1/tasks/{$task->id}/history", $read)->assertOk()->assertJsonPath('history_filter', 'all');

        app(TaskHistoryFilter::class)->remember((int) $this->owner->id, 'comments');
        $this->app['auth']->forgetGuards();

        $this->getJson("/api/v1/tasks/{$task->id}/history", $read)->assertOk()->assertJsonPath('history_filter', 'comments');
        $this->getJson("/api/v1/tasks/{$task->id}/history?before=999999", $read)->assertOk()->assertJsonPath('history_filter', 'comments');
    }

    public function test_ai_steps_follow_the_workspace_setting_on_the_desktop_api(): void
    {
        $task = $this->task();
        $read = $this->headers($this->owner, [DeviceTokens::READ]);
        $write = $this->headers($this->owner, [DeviceTokens::WRITE]);

        Settings::set('ai_tasks_enabled', '0');
        $this->getJson("/api/v1/tasks/{$task->id}", $read)->assertOk()->assertJson(['ai_steps_enabled' => false]);
        $this->postJson("/api/v1/tasks/{$task->id}/steps", [], $write)->assertForbidden();

        config(['services.anthropic.key' => 'test-key']);
        Settings::set('ai_tasks_enabled', '1');
        $this->getJson("/api/v1/tasks/{$task->id}", $read)->assertOk()->assertJson(['ai_steps_enabled' => true]);
    }

    public function test_access_lists_the_boards_and_who_reads_them(): void
    {
        $task = $this->task();

        $response = $this->getJson("/api/v1/tasks/{$task->id}/access", $this->headers($this->owner, [DeviceTokens::READ]));

        $response->assertOk()->assertJsonStructure(['spaces' => [['id', 'name', 'is_home', 'readers']], 'people']);
        $this->assertSame($this->spaceId, (int) $response->json('spaces.0.id'));
    }

    public function test_move_to_space_moves_the_task(): void
    {
        $task = $this->task();
        $other = (int) $this->spaces->create(['name' => 'Other'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->postJson("/api/v1/tasks/{$task->id}/move-to-space", ['space_id' => $other], $this->headers($this->owner))
            ->assertOk();

        $this->assertSame($other, (int) Task::find($task->id)->space_id);
    }

    public function test_labels_create_makes_the_label_and_attaches_it(): void
    {
        $task = $this->task();

        $response = $this->postJson("/api/v1/tasks/{$task->id}/labels/create", ['name' => 'Urgent', 'color' => '#667eea'], $this->headers($this->owner));

        $response->assertOk();
        $this->assertSame('Urgent', $response->json('label.name'));
        $this->assertTrue(Task::find($task->id)->labels()->where('labels.id', (int) $response->json('label.id'))->exists());
    }

    public function test_update_clears_the_source(): void
    {
        $task = $this->tasks->update($this->task(), ['source_url' => 'https://example.com/a'], (int) $this->owner->id);

        $this->postJson("/api/v1/tasks/{$task->id}/update", ['source_url' => null], $this->headers($this->owner))->assertOk();

        $this->assertNull(Task::find($task->id)->source_url);
    }

    public function test_a_comment_is_pinned(): void
    {
        $comment = $this->comment($this->task());

        $this->postJson("/api/v1/comments/{$comment->id}/pin", ['pinned' => true], $this->headers($this->owner))
            ->assertOk()
            ->assertJson(['pinned' => true]);

        $this->assertTrue(Comment::find($comment->id)->isPinned());
    }

    public function test_the_timer_starts_stops_into_an_entry_and_discards(): void
    {
        $task = $this->task();
        $headers = $this->headers($this->owner);

        $this->postJson("/api/v1/tasks/{$task->id}/timer/start", [], $headers)->assertOk()->assertJsonStructure(['timer']);
        $this->getJson('/api/v1/timer/current', $headers)->assertOk()->assertJsonPath('run.task_id', $task->id);
        $this->postJson('/api/v1/timer/pause', [], $headers)->assertOk()->assertJsonPath('timer.paused', true);
        $this->postJson('/api/v1/timer/resume', [], $headers)->assertOk()->assertJsonPath('timer.paused', false);
        $this->postJson('/api/v1/timer/stop', ['minutes' => 25, 'entry_date' => now()->format('Y-m-d')], $headers)
            ->assertOk()
            ->assertJson(['task_id' => $task->id, 'total_minutes' => 25]);

        $this->postJson("/api/v1/tasks/{$task->id}/timer/start", [], $headers)->assertOk();
        $this->postJson('/api/v1/timer/discard', [], $headers)->assertOk()->assertJson(['discarded' => true]);
        $this->assertSame(1, DB::table('time_entries')->where('task_id', $task->id)->count());
    }

    public function test_a_time_block_is_ticked_off_by_its_owner_and_404s_for_anyone_else(): void
    {
        $block = app(\App\Services\TaskTimeBlockService::class)->create((int) $this->owner->id, [
            'title' => 'Deep work', 'block_date' => '2026-08-28', 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $this->postJson("/api/v1/blocks/{$block->id}/complete", ['done' => true], $this->headers($stranger))->assertNotFound();
        $this->assertNull(DB::table('time_blocks')->where('id', $block->id)->value('completed_at'));
        // The guard remembers the last bearer's user within one test; forget it.
        $this->app['auth']->forgetGuards();

        $this->postJson("/api/v1/blocks/{$block->id}/complete", ['done' => true], $this->headers($this->owner, [DeviceTokens::READ]))->assertStatus(403);
        $this->app['auth']->forgetGuards();
        $this->postJson("/api/v1/blocks/{$block->id}/complete", ['done' => true], $this->headers($this->owner))
            ->assertOk()
            ->assertJson(['changed' => true]);
        $this->assertNotNull(DB::table('time_blocks')->where('id', $block->id)->value('completed_at'));
    }

    public function test_desktop_agenda_reads_and_edits_a_repeat_then_logs_its_completed_block(): void
    {
        $task = $this->task();
        $day = now()->addDay()->format('Y-m-d');
        $block = app(\App\Services\TaskTimeBlockService::class)->create((int) $this->owner->id, [
            'task_id' => (int) $task->id, 'block_date' => $day, 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);
        $headers = $this->headers($this->owner);
        $path = "/api/v1/calendar/chips?from={$day}&to={$day}";

        $this->getJson($path, $headers)->assertOk()
            ->assertJsonPath("blocks.{$day}.0.block_id", (int) $block->id)
            ->assertJsonPath("blocks.{$day}.0.recurrence", null)
            ->assertJsonStructure(['block_repeat_labels' => ['repeat', 'repeatEvery']]);
        $made = $this->postJson("/api/v1/blocks/{$block->id}/repeat", [
            'frequency' => 'weekly', 'interval' => 1, 'weekdays' => '', 'ends_on' => '',
        ], $headers)->assertOk();
        $rule = (int) $made->json('recurrence.id');
        $this->assertGreaterThan(0, $rule);
        $this->getJson($path, $headers)->assertOk()->assertJsonPath("blocks.{$day}.0.recurrence.id", $rule);
        $this->postJson("/api/v1/block-recurrences/{$rule}/update", [
            'frequency' => 'daily', 'interval' => 2, 'weekdays' => '', 'ends_on' => '',
        ], $headers)->assertOk()->assertJsonPath('recurrence.interval', 2);
        $this->postJson("/api/v1/block-recurrences/{$rule}/delete", [], $headers)->assertOk();

        $logBlock = app(\App\Services\TaskTimeBlockService::class)->create((int) $this->owner->id, [
            'task_id' => (int) $task->id, 'block_date' => $day, 'start_time' => '11:00', 'duration_minutes' => 30,
        ]);
        $this->postJson("/api/v1/blocks/{$logBlock->id}/complete", ['done' => true], $headers)
            ->assertOk()->assertJsonPath('changed', true);
        $this->postJson("/api/v1/tasks/{$task->id}/time", [
            'minutes' => 30, 'entry_date' => $day, 'block_id' => $logBlock->id, 'note' => 'Planned time',
        ], $headers)->assertOk()->assertJsonPath('total_minutes', 30);
        $this->postJson("/api/v1/tasks/{$task->id}/complete", [], $headers)->assertOk();
    }

    /** The shapes `packages/core/wire/online.ts`'s `mergeOptions`/`mergePreview`/`merge` read (S1's mounts). */
    public function test_the_merge_answers_carry_what_the_desktop_reads(): void
    {
        $survivor = $this->task('Book the hall');
        $absorbed = $this->task('Book the hall again');
        $headers = $this->headers($this->owner);

        $this->getJson("/api/v1/tasks/{$survivor->id}/merge-options?q=hall", $headers)
            ->assertOk()
            ->assertJsonStructure(['options' => [['id', 'title', 'space', 'done']]])
            ->assertJsonPath('options.0.id', (int) $absorbed->id);
        $this->getJson("/api/v1/tasks/{$survivor->id}/merge-preview?from={$absorbed->id}", $headers)
            ->assertOk()
            ->assertJsonStructure(['moved' => ['comments'], 'survivor', 'absorbed']);
        $this->postJson("/api/v1/tasks/{$survivor->id}/merge", ['from_task_id' => $absorbed->id], $headers)
            ->assertOk()
            ->assertJsonStructure(['moved']);
    }

    /** Somebody with no role on the board: every route is a 404 — never a 403 that confirms the row exists. */
    public function test_a_stranger_is_answered_404_everywhere_and_nothing_changes(): void
    {
        $task = $this->task('Not yours');
        $comment = $this->comment($task);
        $other = (int) $this->spaces->create(['name' => 'Other'], (int) $this->owner->id)->id;
        $stranger = $this->admin('stranger');
        $this->access->flush();
        $headers = $this->headers($stranger);

        $this->getJson("/api/v1/tasks/{$task->id}", $headers)->assertNotFound();
        $this->getJson("/api/v1/tasks/{$task->id}/access", $headers)->assertNotFound();
        $this->postJson("/api/v1/tasks/{$task->id}/move-to-space", ['space_id' => $other], $headers)->assertNotFound();
        $this->postJson("/api/v1/tasks/{$task->id}/labels/create", ['name' => 'Mine now'], $headers)->assertNotFound();
        $this->postJson("/api/v1/tasks/{$task->id}/update", ['title' => 'Mine now'], $headers)->assertNotFound();
        $this->postJson("/api/v1/tasks/{$task->id}/timer/start", [], $headers)->assertNotFound();
        $this->postJson("/api/v1/comments/{$comment->id}/pin", ['pinned' => true], $headers)->assertNotFound();

        $found = Task::find($task->id);
        $this->assertSame('Not yours', $found->title);
        $this->assertSame($this->spaceId, (int) $found->space_id);
        $this->assertFalse(Comment::find($comment->id)->isPinned());
    }

    public function test_a_viewer_reads_but_may_not_move(): void
    {
        $task = $this->task();
        $other = (int) $this->spaces->create(['name' => 'Other'], (int) $this->owner->id)->id;
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->spaces->addMember(Space::find($other), (int) $viewer->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $this->getJson("/api/v1/tasks/{$task->id}", $this->headers($viewer))->assertOk();
        $this->postJson("/api/v1/tasks/{$task->id}/move-to-space", ['space_id' => $other], $this->headers($viewer))->assertStatus(403);
        $this->assertSame($this->spaceId, (int) Task::find($task->id)->space_id);
    }

    public function test_a_read_only_token_is_refused_every_write(): void
    {
        $task = $this->task('Read-only');
        $headers = $this->headers($this->owner, [DeviceTokens::READ]);

        $this->postJson("/api/v1/tasks/{$task->id}/update", ['title' => 'Changed'], $headers)->assertStatus(403);
        $this->postJson("/api/v1/tasks/{$task->id}/labels/create", ['name' => 'X'], $headers)->assertStatus(403);
        $this->assertSame('Read-only', Task::find($task->id)->title);
    }
}
