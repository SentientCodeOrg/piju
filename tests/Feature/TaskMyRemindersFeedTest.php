<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminders;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The sync feed's `my_reminders` key — R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md (D4). `activity_people`'s own
 * rule: default workspace only, settled pulls only, sent whole and only when
 * its hash changed — see {@see \App\Services\Api\TaskSyncFeed}.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=r1rem php vendor/bin/phpunit tests/Feature/TaskMyRemindersFeedTest.php
 */
final class TaskMyRemindersFeedTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskReminders $reminders;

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
        $this->reminders = app(TaskReminders::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
    }

    /** A pull as core sends it from R2: `my_reminders=1`, unless `$ask` is false (an old build). */
    private function sync(User $user, ?string $cursor = null, bool $ask = true): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->app['auth']->forgetGuards();

        $headers = ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken];

        $query = array_filter(['my_reminders' => $ask ? '1' : null, 'cursor' => $cursor]);

        return $this->getJson('/api/v1/tasks/sync' . ($query !== [] ? '?' . http_build_query($query) : ''), $headers)
            ->assertOk();
    }

    /**
     * Walk to a settled page — `$cursor !== null && taskRows < PAGE` on the
     * server, per `TaskSyncFeed`. A pull sent with NO cursor is never
     * settled, whatever it returns, so this always follows up with at least
     * one more pull using the cursor just issued.
     */
    private function settle(User $user, ?string $cursor = null): TestResponse
    {
        $response = $this->sync($user, $cursor);

        // A null-cursor pull is never settled ($cursor !== null is required
        // server-side, whatever the page holds), so a first-ever pull always
        // needs one follow-up before it can be. A pull already carrying a
        // real cursor may already BE the settled one — an extra hop here
        // would silently consume the very change this helper is meant to let
        // the caller observe.
        if ($cursor === null) {
            $response = $this->sync($user, (string) $response->json('cursor'));
        }

        while ($response->json('more') === true) {
            $response = $this->sync($user, (string) $response->json('cursor'));
        }

        return $response;
    }

    public function test_my_reminders_is_absent_from_the_first_page(): void
    {
        $first = $this->sync($this->owner);

        $this->assertArrayNotHasKey('my_reminders', $first->json());
    }

    public function test_a_client_that_does_not_ask_gets_no_key_and_carries_no_mark(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);
        $marks = static fn (string $c): array => json_decode(base64_decode(strtr($c, '-_', '+/')), true)['m'] ?? [];

        $first = $this->sync($this->owner, null, false);
        $old = $this->sync($this->owner, (string) $first->json('cursor'), false);
        $this->assertArrayNotHasKey('my_reminders', $old->json());
        $this->assertArrayNotHasKey('my_reminders', $marks((string) $old->json('cursor')), 'an old build must not carry the mark');

        // The build that asks, inheriting that cursor, is told at once.
        $new = $this->sync($this->owner, (string) $old->json('cursor'));
        $this->assertCount(1, $new->json('my_reminders'));
        $this->assertArrayHasKey('my_reminders', $marks((string) $new->json('cursor')));

        // And a pull that stops asking drops the mark again.
        $this->assertArrayNotHasKey('my_reminders', $marks((string) $this->sync($this->owner, (string) $new->json('cursor'), false)->json('cursor')));
    }

    public function test_the_key_is_present_on_a_settled_answer_and_absent_when_the_hash_is_unchanged(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);

        $settled = $this->settle($this->owner);
        $this->assertArrayHasKey('my_reminders', $settled->json());
        $this->assertCount(1, $settled->json('my_reminders'));

        // A second settled pull with nothing changed carries no key at all.
        $again = $this->settle($this->owner, (string) $settled->json('cursor'));
        $this->assertArrayNotHasKey('my_reminders', $again->json());
    }

    public function test_empty_array_after_the_last_one_is_removed(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);

        $settled = $this->settle($this->owner);
        $this->assertNotEmpty($settled->json('my_reminders'));

        $this->reminders->replace($task, (int) $this->owner->id, []);

        $afterRemoval = $this->settle($this->owner, (string) $settled->json('cursor'));
        $this->assertArrayHasKey('my_reminders', $afterRemoval->json());
        $this->assertSame([], $afterRemoval->json('my_reminders'));
    }

    public function test_only_the_readers_own_rows_are_sent(): void
    {
        $second = $this->admin('second');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);
        $this->reminders->replace($task, (int) $second->id, [['offset' => 60]]);

        $ownerSettled = $this->settle($this->owner);
        $this->assertCount(1, $ownerSettled->json('my_reminders'));
        $this->assertSame(30, $ownerSettled->json('my_reminders.0.offset'));

        $secondSettled = $this->settle($second);
        $this->assertCount(1, $secondSettled->json('my_reminders'));
        $this->assertSame(60, $secondSettled->json('my_reminders.0.offset'));
    }

    public function test_a_board_the_reader_lost_or_that_was_deleted_drops_out_of_the_set(): void
    {
        $second = $this->admin('second');
        $space = Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $second->id, [['offset' => 60]]);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);
        $this->assertCount(1, $this->reminders->wholeSetFor((int) $second->id));

        $this->spaces->removeMember($space, (int) $second->id, (int) $this->owner->id);
        $this->access->flush();
        $this->assertSame([], $this->reminders->wholeSetFor((int) $second->id), 'a lost board still rang');

        $this->assertCount(1, $this->reminders->wholeSetFor((int) $this->owner->id));
        $this->spaces->delete($space->fresh(), (int) $this->owner->id);
        $this->access->flush();
        $this->assertSame([], $this->reminders->wholeSetFor((int) $this->owner->id), 'a deleted board still rang');
    }

    /** R2 review: the drawer shows, and a device keeps, the reminders on a completed task; nothing rings them. */
    public function test_a_completed_task_keeps_its_reminders_in_the_set(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);
        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 30]]);

        $this->tasks->complete($task->fresh(), (int) $this->owner->id);

        $this->assertSame([['tenant_id' => (int) $task->fresh()->tenant_id, 'task_id' => (int) $task->id, 'offset' => 30]], $this->reminders->wholeSetFor((int) $this->owner->id));
    }

    /**
     * The memory note's own scenario: a change lands while the reader is mid
     * incremental walk, on a page carrying no task rows at all — the set must
     * still arrive once the walk settles.
     */
    public function test_a_change_reaches_an_incremental_page_with_no_task_rows(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'due_date' => '2026-10-01', 'due_time' => '09:00'], (int) $this->owner->id);

        // The very first settled pull always carries the key once — an empty
        // set still differs from "never said" (the null mark) — so it starts
        // from an empty list, not from the key's absence.
        $settled = $this->settle($this->owner);
        $this->assertArrayHasKey('my_reminders', $settled->json());
        $this->assertSame([], $settled->json('my_reminders'));

        $this->reminders->replace($task, (int) $this->owner->id, [['offset' => 5]]);

        // Nothing about the TASK changed, so this pull carries no task rows —
        // and must still carry the new reminder set.
        $next = $this->sync($this->owner, (string) $settled->json('cursor'));
        $this->assertArrayHasKey('my_reminders', $next->json());
        $this->assertCount(1, $next->json('my_reminders'));
    }
}
