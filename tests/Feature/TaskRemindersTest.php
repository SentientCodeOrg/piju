<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\TaskReminder as TaskReminderRow;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminders;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `App\Services\TaskReminders` — R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md (D2, D4, D5).
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=r1rem php vendor/bin/phpunit tests/Feature/TaskRemindersTest.php
 */
final class TaskRemindersTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskReminders $reminders;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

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

        $this->taskId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Ship the thing',
            'due_date' => '2026-10-01',
            'due_time' => '09:00',
        ], (int) $this->owner->id)->id;
    }

    private function task(): Task
    {
        return Task::query()->findOrFail($this->taskId);
    }

    private function rowsFor(int $userId): \Illuminate\Support\Collection
    {
        return TaskReminderRow::query()
            ->where('task_id', $this->taskId)
            ->where('user_id', $userId)
            ->orderBy('id')
            ->get();
    }

    // -- replace() -----------------------------------------------------

    public function test_replace_inserts_new_reminders(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30],
            ['at' => '2026-10-01T08:00:00Z'],
        ]);

        $rows = $this->rowsFor((int) $this->owner->id);
        $this->assertCount(2, $rows);
    }

    public function test_replace_diff_keeps_sent_at_on_untouched_rows(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30],
            ['offset' => 60],
        ]);

        $thirty = TaskReminderRow::query()
            ->where('task_id', $this->taskId)->where('user_id', $this->owner->id)
            ->where('offset_minutes', 30)->firstOrFail();

        // Simulate the send job having delivered the 30-minute one.
        DB::table('task_reminders')->where('id', $thirty->id)->update(['sent_at' => now()]);

        // Replace the set again, keeping 30 and 60 both, plus a new 5.
        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30],
            ['offset' => 60],
            ['offset' => 5],
        ]);

        $thirty->refresh();
        $this->assertNotNull($thirty->sent_at, 'an untouched row must keep its delivery mark');
        $this->assertCount(3, $this->rowsFor((int) $this->owner->id));
    }

    public function test_replace_removes_dropped_reminders(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30], ['offset' => 60],
        ]);

        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30],
        ]);

        $rows = $this->rowsFor((int) $this->owner->id);
        $this->assertCount(1, $rows);
        $this->assertSame(30, (int) $rows->first()->offset_minutes);
    }

    public function test_replace_with_empty_array_clears_every_reminder(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $this->reminders->replace($this->task(), (int) $this->owner->id, []);

        $this->assertCount(0, $this->rowsFor((int) $this->owner->id));
    }

    public function test_a_sixth_reminder_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 0], ['offset' => 5], ['offset' => 30], ['offset' => 60],
            ['offset' => 1440], ['offset' => 2880],
        ]);
    }

    public function test_a_duplicate_offset_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30], ['offset' => 30],
        ]);
    }

    public function test_a_bad_at_is_refused(): void
    {
        $this->expectException(TaskRuleViolation::class);

        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['at' => 'not-a-date'],
        ]);
    }

    public function test_an_at_that_is_not_strict_iso_8601_with_an_offset_is_refused(): void
    {
        foreach (['tomorrow', '2026-10-01 09:00:00', '2026-10-01T09:00:00', '2026-02-30T09:00:00Z'] as $bad) {
            try {
                $this->reminders->replace($this->task(), (int) $this->owner->id, [['at' => $bad]]);
                $this->fail("'{$bad}' was accepted");
            } catch (TaskRuleViolation) {
                $this->addToAssertionCount(1);
            }
        }

        $this->reminders->replace($this->task(), (int) $this->owner->id, [['at' => '2026-10-01T09:00:00+02:00']]);
        $this->assertSame('2026-10-01T07:00:00+00:00', $this->reminders->forTask($this->taskId, (int) $this->owner->id)[0]['at']);
    }

    public function test_a_row_that_already_exists_under_a_race_is_a_duplicate_not_a_500(): void
    {
        // The concurrent caller's row lands between this call's read and its
        // insert — simulated by a `creating` hook that writes it first.
        TaskReminderRow::creating(function (TaskReminderRow $row): void {
            if ($row->offset_minutes === 30 && TaskReminderRow::query()->where('task_id', $row->task_id)->where('user_id', $row->user_id)->doesntExist()) {
                DB::table('task_reminders')->insert([
                    'tenant_id' => $row->tenant_id ?? $this->task()->tenant_id,
                    'task_id' => $row->task_id,
                    'user_id' => $row->user_id,
                    'offset_minutes' => 30,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });

        try {
            $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
            $this->fail('the unique violation escaped as something other than a rule violation');
        } catch (TaskRuleViolation) {
            $this->addToAssertionCount(1);
        } finally {
            TaskReminderRow::flushEventListeners();
        }

        // Here the "other" row shares this call's transaction, so the refusal
        // rolls it back with everything else: nothing half-written survives.
        $this->assertCount(0, $this->rowsFor((int) $this->owner->id));
        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $this->assertCount(1, $this->rowsFor((int) $this->owner->id), 'a refused replace poisoned the next one');
    }

    public function test_a_viewer_without_edit_rights_can_set_their_own_reminders(): void
    {
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        // No assertCanEditTask() is called by replace() — this must not throw.
        $this->reminders->replace($this->task(), (int) $viewer->id, [['offset' => 5]]);

        $this->assertCount(1, $this->rowsFor((int) $viewer->id));
    }

    public function test_one_persons_replace_leaves_another_persons_rows_alone(): void
    {
        $second = $this->admin('second');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $this->reminders->replace($this->task(), (int) $second->id, [['offset' => 60]]);

        $this->reminders->replace($this->task(), (int) $this->owner->id, []);

        $this->assertCount(0, $this->rowsFor((int) $this->owner->id));
        $this->assertCount(1, $this->rowsFor((int) $second->id), "the owner's replace must not touch the second person's row");
    }

    // -- rearm() ---------------------------------------------------------

    public function test_rearm_moves_every_persons_row_in_their_own_zone_on_a_due_change(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $before = $this->rowsFor((int) $this->owner->id)->first()->remind_at;

        $this->tasks->update($this->task(), ['due_date' => '2026-10-05', 'due_time' => '09:00'], (int) $this->owner->id);

        $after = $this->rowsFor((int) $this->owner->id)->first()->remind_at;
        $this->assertNotNull($after);
        $this->assertTrue($after->gt($before), 'the row must re-arm to the new due date');
    }

    public function test_reassignment_moves_nothing(): void
    {
        $assignee = $this->admin('assignee');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $assignee->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $before = $this->rowsFor((int) $this->owner->id)->first()->remind_at;

        $this->tasks->assign($this->task(), (int) $assignee->id, (int) $this->owner->id);

        $after = $this->rowsFor((int) $this->owner->id)->first()->remind_at;
        $this->assertTrue($before->equalTo($after), 'reassignment must not move the owner\'s reminder');
        $this->assertCount(0, $this->rowsFor((int) $assignee->id), 'the new assignee gets no reminder of their own');
    }

    // -- copy() ------------------------------------------------------------

    public function test_copy_moves_an_at_reminder_by_the_same_day_shift_and_copies_an_offset_unchanged(): void
    {
        $this->reminders->replace($this->task(), (int) $this->owner->id, [
            ['offset' => 30],
            ['at' => '2026-10-01T08:00:00Z'],
        ]);

        $next = $this->tasks->create($this->spaceId, [
            'title' => 'Ship the thing (2)',
            'due_date' => '2026-10-08',
            'due_time' => '09:00',
        ], (int) $this->owner->id);

        $this->reminders->copy($this->task(), $next, 7);

        $copied = TaskReminderRow::query()->where('task_id', $next->id)->where('user_id', $this->owner->id)
            ->orderBy('offset_minutes')->get();

        $this->assertCount(2, $copied);
        $offsetRow = $copied->firstWhere('offset_minutes', 30);
        $this->assertNotNull($offsetRow);
        $atRow = $copied->firstWhere('offset_minutes', null);
        $this->assertSame('2026-10-08T08:00:00+00:00', $atRow->at->toIso8601String());
    }

    public function test_duplication_copies_only_the_actors_own_reminders(): void
    {
        $second = $this->admin('second');
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $second->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $this->reminders->replace($this->task(), (int) $this->owner->id, [['offset' => 30]]);
        $this->reminders->replace($this->task(), (int) $second->id, [['offset' => 60]]);

        $copy = $this->tasks->create($this->spaceId, [
            'title' => 'Copy',
            'due_date' => '2026-10-01',
            'due_time' => '09:00',
        ], (int) $this->owner->id);

        // Only the ACTOR'S (owner's) reminders copy.
        $this->reminders->copy($this->task(), $copy, 0, (int) $this->owner->id);

        $this->assertCount(1, TaskReminderRow::query()->where('task_id', $copy->id)->get());
        $this->assertSame(
            (int) $this->owner->id,
            (int) TaskReminderRow::query()->where('task_id', $copy->id)->first()->user_id
        );
    }
}
