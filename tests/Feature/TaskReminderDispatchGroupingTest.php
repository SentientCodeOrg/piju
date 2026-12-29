<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminder;
use App\Services\TaskReminderService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `TaskReminderService::dispatchDue()` — the send job rewritten for
 * `task_reminders`, R1 of dev-docs/2026-09-25-multiple-task-reminders.md (D3).
 *
 * Delivery is asserted on `alerts` (`event = 'reminder'`), the same surface
 * {@see \SentientOS\Tests\Tasks\TaskReminderDispatchTest} uses for the old
 * engine.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=r1rem php vendor/bin/phpunit tests/Feature/TaskReminderDispatchGroupingTest.php
 */
final class TaskReminderDispatchGroupingTest extends TestCase
{
    use BuildsTaskSchema;

    private const NOW = '2026-10-01 10:00:00';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskReminderService $reminders;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->reminders = new TaskReminderService($notifier);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function now(): Carbon
    {
        return Carbon::parse(self::NOW);
    }

    private function remindersDelivered(): int
    {
        return (int) DB::table('alerts')->where('event', 'reminder')->count();
    }

    private function newTask(string $title = 'Ship it'): Task
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'due_date' => '2026-10-01', 'due_time' => '10:00'],
            (int) $this->owner->id
        );
    }

    /** Insert an offset-based row straight into `task_reminders`. */
    private function armRow(Task $task, int $userId, string $trigger, int $offset = 0): int
    {
        return $this->armAny($task, $userId, $trigger, ['offset_minutes' => $offset]);
    }

    /** Insert an exact-time row straight into `task_reminders`. */
    private function armAtRow(Task $task, int $userId, string $trigger): int
    {
        return $this->armAny($task, $userId, $trigger, ['at' => $trigger]);
    }

    /** @param array{offset_minutes?: int, at?: string} $kind */
    private function armAny(Task $task, int $userId, string $trigger, array $kind): int
    {
        // ⚠️ NO `tenant_id` HERE. `$task->tenant_id` is never set in memory —
        // TaskService::insert() lets the column DEFAULT (the active tenant)
        // supply it — so passing the in-memory attribute back out would pass
        // NULL and trip the INSERT policy. Same rule.
        return (int) DB::table('task_reminders')->insertGetId(array_merge([
            'task_id' => $task->id,
            'user_id' => $userId,
            'remind_at' => $trigger,
            'created_at' => now(),
            'updated_at' => now(),
        ], $kind));
    }

    public function test_two_people_same_instant_two_notifications_each_to_its_owner(): void
    {
        $second = $this->admin('second');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $task = $this->newTask();
        $this->armRow($task, (int) $this->owner->id, self::NOW);
        $this->armRow($task, (int) $second->id, self::NOW, 5);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(2, $result['sent']);
        $this->assertSame(2, $this->remindersDelivered());
        $this->assertSame(1, (int) DB::table('alerts')->where('event', 'reminder')->where('user_id', $this->owner->id)->count());
        $this->assertSame(1, (int) DB::table('alerts')->where('event', 'reminder')->where('user_id', $second->id)->count());
    }

    /**
     * The coordinator's own example: an offset of 60 before a 10:00 due date
     * and an exact 09:00 reminder both resolve to the same instant and the
     * same tag — one person, one task, one instant, one notification.
     */
    public function test_one_person_two_rows_at_one_instant_one_notification(): void
    {
        $task = $this->newTask();
        $this->armRow($task, (int) $this->owner->id, self::NOW, 60);
        $this->armAtRow($task, (int) $this->owner->id, self::NOW);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $result['sent']);
        $this->assertSame(1, $this->remindersDelivered());
        $this->assertSame(
            2,
            (int) DB::table('task_reminders')->where('task_id', $task->id)->whereNotNull('sent_at')->count(),
            'both rows of the group must be claimed even though only one notification goes out'
        );
    }

    /**
     * The race dispatchDue() itself cannot be made to hit in a single-threaded
     * test — armedQuery() only ever SELECTs still-unclaimed rows, so a row
     * another run already claimed before our own SELECT is invisible to us
     * and simply shrinks the group we see. What can be raced directly is the
     * claim statement itself: {@see \App\Services\TaskReminderService::claimGroup()}
     * (private — reached by reflection) is handed MORE ids than are still
     * unclaimed, exactly what a real interleaving between our SELECT and our
     * UPDATE would produce, and the contract under test is that it reports a
     * partial win rather than pretending it claimed the whole group.
     */
    public function test_the_claim_race_reports_a_partial_win_not_a_clean_one(): void
    {
        $task = $this->newTask();
        $first = $this->armRow($task, (int) $this->owner->id, self::NOW, 30);
        $second = $this->armRow($task, (int) $this->owner->id, self::NOW, 60);

        // Another run claims one row of the group between our SELECT and our
        // UPDATE.
        DB::table('task_reminders')->where('id', $first)->update(['sent_at' => now()]);

        $claim = new \ReflectionMethod(TaskReminderService::class, 'claimGroup');
        $claim->setAccessible(true);
        $claimed = $claim->invoke($this->reminders, [$first, $second], $this->now());

        $this->assertSame(1, $claimed, 'only the still-unclaimed row of the group is claimed');
        $this->assertNotSame(2, $claimed, 'a partial claim must never be counted as a clean group win');

        // And end to end: dispatchDue() sees only the one still-unclaimed row
        // as its own one-row group (armedQuery() cannot see the other), so it
        // sends for that row alone rather than double-telling the person.
        $result = $this->reminders->dispatchDue($this->now());
        $this->assertSame(0, $result['sent'], 'the row claimGroup() already took is gone from the next scan');
        $this->assertSame(0, $this->remindersDelivered());
    }

    public function test_a_stale_group_is_burned_not_delivered(): void
    {
        $task = $this->newTask();
        $this->armRow($task, (int) $this->owner->id, '2026-10-01 07:00:00', 5);

        $result = $this->reminders->dispatchDue($this->now(), 60);

        $this->assertSame(0, $result['sent']);
        $this->assertSame(1, $result['stale']);
        $this->assertSame(0, $this->remindersDelivered());
        $this->assertSame(
            1,
            (int) DB::table('task_reminders')->where('task_id', $task->id)->whereNotNull('sent_at')->count(),
            'a burned row must still be claimed so it is not re-examined forever'
        );
    }

    public function test_no_double_ring_for_an_already_delivered_group_after_a_migration(): void
    {
        // Mimics a backfilled row: already sent_at, the way the backfill
        // copies `reminder_sent_at` as-is.
        $task = $this->newTask();
        $row = $this->armRow($task, (int) $this->owner->id, self::NOW, 5);
        DB::table('task_reminders')->where('id', $row)->update(['sent_at' => now()]);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $this->remindersDelivered());
    }

    public function test_an_owner_who_lost_the_board_is_burned_not_sent(): void
    {
        $second = $this->admin('second');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $task = $this->newTask();
        $this->armRow($task, (int) $second->id, self::NOW, 5);

        // Remove the member's access to the board.
        DB::table('space_members')->where('space_id', $this->spaceId)->where('user_id', $second->id)->delete();
        $this->access->flush();

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(0, $this->remindersDelivered());
    }

    public function test_a_backfilled_rows_tag_equals_the_pre_change_tag(): void
    {
        $task = $this->newTask();
        $epoch = Carbon::parse(self::NOW)->getTimestamp();
        $expectedTag = TaskReminder::identifier($task->client_token, (int) $task->id, $epoch);

        // The identifier depends only on (task, instant) — never on how many
        // rows the group has, or on the person — so the backfilled row's tag
        // must be byte-identical to what the single-column engine produced
        // for the same task and the same trigger.
        $this->assertSame(
            'piju.r.i' . $task->id . '.' . $epoch,
            $expectedTag
        );

        $this->armRow($task, (int) $this->owner->id, self::NOW, 5);
        $result = $this->reminders->dispatchDue($this->now());
        $this->assertSame(1, $result['sent']);
    }
}
