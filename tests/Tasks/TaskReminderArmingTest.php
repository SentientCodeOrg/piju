<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminders;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use ReflectionProperty;
use Tests\TestCase;

/**
 * `remind_at` is materialised, so every write has to recompute it.
 *
 * ⚠️ ON THE OWNER'S `task_reminders` ROW since R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md — `tasks.remind_at` and
 * `reminder_sent_at` are no longer written (R3 dropped them). {@see task()}
 * gives the owner one `task_reminders` row when a fixture names an offset.
 *
 * The offset is what the reader picks; the moment is what the scan reads. One
 * is stored, the other derived — and a derived value is only ever as true as
 * the last write that recomputed it. What is pinned here is the arithmetic
 * happening on every path a date can move through, and — the half that is
 * easier to get wrong — the paths where it must NOT happen:
 *
 *  - ⚠️ CLEARING A DATE KEEPS THE OFFSET. "Half an hour early" is still true
 *    of the task while nobody has said early relative to what, exactly as a
 *    duration survives; re-dating re-arms without the reader picking again.
 *  - ⚠️ RENAMING A TASK MUST NOT RE-DELIVER ITS REMINDER. The row's `sent_at`
 *    is the claim mark the sender leaves, and clearing it is how a task becomes
 *    armed again — so it is cleared only when the MOMENT actually moves, never
 *    on every save.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskReminderArmingTest.php
 */
final class TaskReminderArmingTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // The two the reminder needs. The duration one first, because the
        // reminder columns are declared `after('duration_minutes')` — harmless
        // on sqlite, which ignores column order, and honest about what the
        // migration expects to find.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        // Swaps the scan's index for one that leads with the claim column.
        // Nothing here reads an index, but running it means the fixture builds
        // the table production has rather than the one it had for a day.
        '2026_08_22_204652_index_tasks_reminder_scan_by_claim',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        self::forgetGuardableColumns();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        // Both directions, for the reason forgetGuardableColumns() gives.
        self::forgetGuardableColumns();

        parent::tearDown();
    }

    public function test_a_reminder_is_armed_on_create(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        $this->assertSame(30, $this->row($task)->offset_minutes);
        $this->assertSame('2026-09-04 08:30:00', $this->remindAt($task));
        $this->assertNull($this->sentAt($task));
    }

    /**
     * A task created without one is not armed at all — null, not a moment
     * derived from a zero nobody asked for.
     */
    public function test_a_task_with_no_reminder_arms_nothing(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00']);

        $this->assertSame(0, DB::table('task_reminders')->where('task_id', $task->id)->count());
    }

    public function test_a_reminder_is_armed_on_update(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00']);

        app(TaskReminders::class)->replace($task, (int) $this->owner->id, [['offset' => 60]]);

        $this->assertSame('2026-09-04 08:00:00', $this->remindAt($task));
    }

    /**
     * ⚠️ THE OFFSET SURVIVES, THE MOMENT DOES NOT. Same rule as the duration:
     * a reader clearing a date to reschedule should not have to pick "30
     * minutes early" again when they set the new one.
     */
    public function test_clearing_the_date_drops_the_moment_and_keeps_the_offset(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        $this->tasks->update($task, ['due_date' => null], (int) $this->owner->id);

        $fresh = $task->fresh();

        $this->assertNull($fresh->due_date);
        $this->assertNull($this->remindAt($fresh));
        $this->assertNull($this->sentAt($fresh));
        $this->assertSame(30, $this->row($fresh)->offset_minutes, 'the offset went with the date');

        // And re-dating re-arms it, with nobody having touched the reminder.
        $this->tasks->update($fresh, ['due_date' => '2026-10-01'], (int) $this->owner->id);

        // No time — the date was cleared, so the service cleared the time with
        // it — which means the all-day hour answers.
        $this->assertSame('2026-10-01 08:30:00', $this->remindAt($fresh));
    }

    /**
     * ⚠️ A TIME REMOVED IS NOT A REMINDER REMOVED. The task is still due that
     * day, so the trigger is re-derived from the all-day hour rather than left
     * pointing at the o'clock the task no longer has.
     */
    public function test_clearing_the_time_re_derives_from_the_all_day_hour(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '14:00', 'reminder_offset_minutes' => 60]);

        $this->assertSame('2026-09-04 13:00:00', $this->remindAt($task));

        $this->tasks->update($task, ['due_time' => null], (int) $this->owner->id);

        $this->assertSame(
            '2026-09-04 08:00:00',
            $this->remindAt($task),
            'an all-day task is measured from ' . config('tasks.reminder_all_day_hour') . ':00'
        );
    }

    /**
     * The picker commits every part of "when" at once through `/schedule`, and
     * a calendar drag commits one date through the same endpoint. Both have to
     * leave the trigger true.
     */
    public function test_the_schedule_endpoint_re_arms_the_reminder(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/schedule', ['due_date' => '2026-09-11'])
            ->assertStatus(200)
            ->assertJson(['success' => true])
            ->assertJsonMissingPath('reminder_offset_minutes');

        $this->assertSame('2026-09-11 08:30:00', $this->remindAt($task));
    }

    /**
     * R3: a legacy VALUE is refused with the translated message and nothing is
     * written; a null — what a pre-R2 tab re-sends — is accepted and ignored,
     * so its dates still save and the reader's own reminder is untouched.
     */
    public function test_the_schedule_endpoint_refuses_a_legacy_offset_and_ignores_a_null_one(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        foreach ([30, 1440, 7] as $offset) {
            $this->actingAs($this->owner)
                ->postJson('/items/' . $task->id . '/schedule', ['due_date' => '2026-09-11', 'reminder_offset_minutes' => $offset])
                ->assertStatus(422)
                ->assertJsonValidationErrors(['reminder_offset_minutes' => __('app.reminder_offset_retired')]);
        }

        $this->assertSame('2026-09-04', $task->fresh()->due_date->format('Y-m-d'));

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/schedule', ['due_date' => '2026-09-11', 'reminder_offset_minutes' => null])
            ->assertStatus(200);

        $this->assertSame('2026-09-11', $task->fresh()->due_date->format('Y-m-d'));
        $this->assertSame(30, $this->row($task)->offset_minutes, 'a null cleared the reader\'s own reminder');
        $this->assertSame('2026-09-11 08:30:00', $this->remindAt($task));
    }

    /**
     * ⚠️ THE ONE THAT COSTS A READER TWICE. `reminder_sent_at` is the claim the
     * sender left behind; clearing it re-arms the task. Renaming a task moves
     * no moment, so a save that cleared the mark unconditionally would deliver
     * the same reminder again — about a moment the reader has already read.
     */
    public function test_an_edit_that_moves_no_moment_leaves_the_claim_alone(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $this->markDelivered($task);

        $this->tasks->update($task, ['title' => 'Book the other venue'], (int) $this->owner->id);

        $this->assertNotNull($this->sentAt($task), 'a rename re-armed a delivered reminder');

        // Re-sending the SAME dates is still not a move.
        $this->tasks->update(
            $task->fresh(),
            ['due_date' => '2026-09-04', 'due_time' => '09:00'],
            (int) $this->owner->id
        );

        $this->assertNotNull($this->sentAt($task), 'rewriting the same schedule re-armed it');
    }

    /**
     * And the other half: a date that really moves IS a new moment, so the
     * claim goes and the task is armed again.
     */
    public function test_a_moved_date_arms_the_task_again(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $this->markDelivered($task);

        $this->tasks->update($task->fresh(), ['due_date' => '2026-09-05'], (int) $this->owner->id);

        $fresh = $task->fresh();

        $this->assertNull($this->sentAt($fresh));
        $this->assertSame('2026-09-05 08:30:00', $this->remindAt($fresh));
    }

    /**
     * Changing the offset alone is a move too — the date did not budge, but the
     * moment did.
     */
    public function test_a_changed_offset_arms_the_task_again(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $this->markDelivered($task);

        app(TaskReminders::class)->replace($task->fresh(), (int) $this->owner->id, [['offset' => 60]]);

        $this->assertSame(60, $this->row($task)->offset_minutes);
        $this->assertNull($this->sentAt($task));
    }

    /**
     * ⚠️ A COPY IS A NEW TASK, so it inherits the SETTING and not the history.
     * Copying the claim mark would give the duplicate a reminder that had
     * already been delivered before it existed.
     */
    public function test_a_duplicate_carries_the_offset_and_arms_freshly(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 60]);
        $this->markDelivered($task);

        $copy = $this->tasks->duplicate($task->fresh(), 'Copy of Book the venue', (int) $this->owner->id);

        $this->assertSame(60, $this->row($copy)->offset_minutes);
        $this->assertSame('2026-09-04 08:00:00', $this->remindAt($copy));
        $this->assertNull($this->sentAt($copy), 'the copy arrived already delivered');
    }

    /**
     * ⚠️ CHANGING WHAT KIND OF THING A TASK IS RECOMPUTES ITS TRIGGER TOO.
     * TaskReminders::rearm() is the product's ONE recomputation point and conversion is
     * a write like any other; the kind rules move no due field today, but a
     * path that does not call it is a path that would keep a stale moment the
     * day one of them does.
     *
     * Staged with a trigger deliberately wrong on the row, because a correct
     * one would be indistinguishable from the call not happening at all.
     */
    public function test_converting_the_kind_recomputes_the_trigger(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        DB::table('task_reminders')->where('task_id', $task->id)->update([
            'remind_at' => '2020-01-01 00:00:00',
            'sent_at' => now(),
        ]);

        $this->tasks->convertType($task->fresh(), Task::TYPE_MILESTONE, (int) $this->owner->id);

        $fresh = $task->fresh();

        $this->assertSame('2026-09-04 08:30:00', $this->remindAt($fresh));
        $this->assertNull($this->sentAt($fresh), 'the moment moved and the claim did not');
    }

    /**
     * And the other half of the same contract: a conversion that changes no
     * date must not re-arm anything. Milestones lose their START date, which no
     * reminder is measured from — so a delivered reminder stays delivered.
     */
    public function test_converting_the_kind_does_not_re_deliver_a_reminder(): void
    {
        $task = $this->task([
            'start_date' => '2026-09-01',
            'due_date' => '2026-09-04',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);
        $this->markDelivered($task);

        $this->tasks->convertType($task->fresh(), Task::TYPE_MILESTONE, (int) $this->owner->id);

        $fresh = $task->fresh();

        $this->assertNull($fresh->start_date, 'the conversion did not apply its own rule');
        $this->assertNotNull($this->sentAt($fresh), 'a conversion re-delivered a reminder');
    }

    /**
     * ⚠️ A BLANK SETTING IS NOT MIDNIGHT. `TASKS_REMINDER_ALL_DAY_HOUR=` with
     * nothing after the equals — a half-filled deploy template — makes config()
     * answer '' rather than its default, and `(int) ''` is 0. That would move
     * every all-day reminder on the instance to the one hour TaskReminder
     * exists to avoid: "an hour before" arriving at eleven the previous night.
     */
    public function test_a_blank_all_day_hour_reads_as_the_module_default(): void
    {
        config(['tasks.reminder_all_day_hour' => '']);

        $task = $this->task(['due_date' => '2026-09-04', 'reminder_offset_minutes' => 0]);

        $this->assertSame('2026-09-04 09:00:00', $this->remindAt($task));
    }

    /**
     * And a zero somebody actually WROTE is honoured. An instance that means
     * midnight says so with a digit, and the guard must not read that as
     * "nobody said" — the same distinction the offset column draws between 0
     * and null.
     */
    public function test_a_configured_zero_hour_is_really_midnight(): void
    {
        config(['tasks.reminder_all_day_hour' => 0]);

        $task = $this->task(['due_date' => '2026-09-04', 'reminder_offset_minutes' => 0]);

        $this->assertSame('2026-09-04 00:00:00', $this->remindAt($task));
    }

    /**
     * ⚠️ A follow-up deliberately drops the dates, so it must drop the reminder
     * with them: an offset on a task with no date is a setting the reader can
     * see and the task can never act on.
     */
    public function test_a_follow_up_does_not_inherit_the_reminder(): void
    {
        $task = $this->task(['due_date' => '2026-09-04', 'due_time' => '09:00', 'reminder_offset_minutes' => 60]);

        $next = $this->tasks->followUp($task, 'Send the invoices', null, (int) $this->owner->id);

        $this->assertSame(0, DB::table('task_reminders')->where('task_id', $next->id)->count());
    }

    /**
     * Mark a reminder as already delivered, the way `tasks:send-reminders`
     * would. Written straight to the row: the service has no method for it, and
     * that is the point — the claim belongs to the sender.
     *
     * @param Task $task
     * @return void
     */
    private function markDelivered(Task $task): void
    {
        DB::table('task_reminders')->where('task_id', $task->id)->update(['sent_at' => now()]);
    }

    /** The owner's reminder row on this task — the smallest offset. */
    private function row(Task $task): ?\App\Models\TaskReminder
    {
        return \App\Models\TaskReminder::query()
            ->where('task_id', $task->id)
            ->where('user_id', $this->owner->id)
            ->orderBy('offset_minutes')
            ->first();
    }

    private function remindAt(Task $task): ?string
    {
        return $this->row($task)?->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    private function sentAt(Task $task): ?\Illuminate\Support\Carbon
    {
        return $this->row($task)?->sent_at;
    }

    /**
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function task(array $attributes): Task
    {
        $offset = $attributes['reminder_offset_minutes'] ?? null;
        unset($attributes['reminder_offset_minutes']);

        $task = $this->tasks->create(
            $this->spaceId,
            $attributes + ['title' => 'Book the venue'],
            (int) $this->owner->id
        );

        if ($offset !== null) {
            app(TaskReminders::class)->replace($task, (int) $this->owner->id, [['offset' => $offset]]);
        }

        return $task;
    }

    /**
     * Drop Eloquent's cached column list for every model.
     *
     * ⚠️ NOT HOUSEKEEPING — without it this file's result depends on what ran
     * before it in the same PHP process. `$guarded = ['id']` makes Eloquent ask
     * the SCHEMA whether a key is guardable, and it caches that answer in a
     * static keyed by class which `clearBootedModels()` does not reset. Every
     * Tasks fixture hand-builds its own `tasks` table from a different list of
     * migrations, so the first one to run decides what `fill()` accepts for the
     * rest of the run: a cache taken from a table without `reminder_offset_
     * minutes` silently DROPS the key here, and this file's expectations turn
     * into "no reminder was armed" with nothing on screen to say why.
     *
     * Both directions, like the resets in {@see \Tests\TestCase}: cleared after
     * the schema is built so this file reads its own table, and cleared again
     * on the way out so the fixture that follows reads its own.
     *
     * @return void
     */
    // ⚠️ MOVED TO Tests\TestCase, which now clears this around EVERY test —
    // the hazard is not this fixture's alone, and three copies of it meant
    // three classes protected and the rest not. The calls below stay: the
    // schema is rebuilt after the base class's reset, so the cache has to be
    // dropped again once this fixture's own table is in place.

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
