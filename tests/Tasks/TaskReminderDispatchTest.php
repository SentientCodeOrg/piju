<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminderService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use ReflectionProperty;
use Tests\TestCase;

/**
 * The every-minute scan: once each, never twice, and never a backlog in a burst.
 *
 * ⚠️ OVER `task_reminders` ROWS since R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md — one row per person per
 * reminder, claimed through the row's own `sent_at`. Who is told is the row's
 * owner, so the old assignee-or-creator audience cases live in
 * {@see \Tests\Feature\TaskReminderDispatchGroupingTest} now.
 *
 * What is actually at stake is not "did the mail go" but the claim. The scan
 * runs sixty times an hour beside whatever an operator types by hand, so:
 *
 *  - ⚠️ ONE READER, ONE MOMENT, ONE NOTIFICATION. The claim is a conditional
 *    UPDATE taken BEFORE the notification and never released; a second run
 *    finds nothing left to take, and it re-states every condition the read
 *    applied so a task finished in the gap between them cannot still be taken.
 *  - ⚠️ THE BOARD IS PART OF THE QUESTION. A deleted space leaves its tasks in
 *    place and a demo board is somebody's practice, so neither may reach the
 *    scan at all — the same two exclusions the deadlines bell makes.
 *  - ⚠️ `sent` MEANS SOMEBODY WAS TOLD. A row claimed with nobody left to tell
 *    is counted under `skipped`; counting it as sent turns the operator's one
 *    number into a count of rows processed, which is what an access regression
 *    would hide behind.
 *  - ⚠️ A BACKLOG IS BURNED, NOT DELIVERED. A scan that has been down must not
 *    wake up and post yesterday's reminders, each about a moment long gone.
 *    Burned means CLAIMED and not delivered — it can never fire late, and it
 *    stops crowding the scan.
 *  - ⚠️ AND IT IS BOUNDED. One run claims at most MAX_PER_RUN, so a first run
 *    after a migration is a minute of work rather than an unknown one.
 *
 * ⚠️ DELIVERY IS ASSERTED ON `task_notifications`, NEVER ON
 * `admin_notifications_cache`. That cache needs `INSERT IGNORE` and a UNIQUE
 * key to behave, neither of which SQLite has — see the header of
 * {@see TaskNotificationDeliveryTest}, which is MySQL-only for exactly that
 * reason. `task_notifications` is one plain row per (event, recipient) and says
 * the same thing portably; who a reminder is FOR is the `task_reminders`
 * row's own `user_id`, handed to {@see TaskNotifier::remindOne()}.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskReminderDispatchTest.php
 */
final class TaskReminderDispatchTest extends TestCase
{
    // For dropTableForTest(), which puts the schema back afterwards — see
    // the trait for why nothing else may drop a table in this suite.
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // The scan asks what BOARD each task is on, so the two columns that
        // answer it have to be here. ⚠️ The personal one first: the demo column
        // is declared `after('personal_user_id')`.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_22_120500_add_demo_admin_to_task_spaces',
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
        // Where a delivered notification lands, and what this file counts.
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        // The scan's real index: leads with `reminder_sent_at`, because
        // `remind_at` is never cleared and every delivered row keeps one.
        '2026_08_22_204652_index_tasks_reminder_scan_by_claim',
        // ⚠️ THE RENAME MUST BE LAST. Every migration above creates its columns
        // as `user_id`; this is what turns them into `user_id`, which is what the
        // product reads. A fixture that omits it builds a schema no instance has.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /** The moment every test in this file runs at. */
    private const NOW = '2026-09-04 10:00:00';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNotifier $notifier;
    private TaskReminderService $reminders;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        $this->arrange();
    }

    /**
     * The services, one admin and one board, over whatever schema is there.
     *
     * Separate from {@see setUp()} because two tests rebuild the schema
     * mid-test — one short of a migration, one after dropping `tasks` — and a
     * rebuilt schema has no admin and no board on it.
     *
     * @return void
     */
    private function arrange(): void
    {
        self::forgetGuardableColumns();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $this->notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $this->notifier);
        $this->reminders = new TaskReminderService($this->notifier);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        self::forgetGuardableColumns();

        parent::tearDown();
    }

    /**
     * ⚠️ THE WHOLE POINT. A reminder is delivered once; the minute after, the
     * scan finds nothing to take. Without the claim this is sixty deliveries an
     * hour, for ever, about one moment.
     */
    public function test_a_due_reminder_fires_once_and_the_next_run_is_silent(): void
    {
        $task = $this->armed('09:55');

        $first = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $first['sent']);
        $this->assertSame(0, $first['stale']);
        $this->assertSame(1, $this->remindersDelivered());
        $this->assertNotNull($this->sentAt($task));

        $second = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $second['sent']);
        $this->assertSame(0, $second['skipped']);
        $this->assertSame(1, $this->remindersDelivered(), 'the second run delivered it again');
    }

    /**
     * A moment still to come is not a moment that has come. The bound is read
     * from PHP, so this is the same comparison production makes.
     */
    public function test_a_reminder_still_to_come_is_left_alone(): void
    {
        $task = $this->armed('10:30');

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertNull($this->sentAt($task), 'a future reminder was claimed');
    }

    /**
     * Finishing the work is the honest way to stop the nudge, and it must not
     * need a second action to also disarm the reminder.
     */
    public function test_a_completed_task_is_not_reminded(): void
    {
        $task = $this->armed('09:55');
        $this->tasks->complete($task, (int) $this->owner->id);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $this->remindersDelivered());
        $this->assertNull($this->sentAt($task));
    }

    /**
     * ⚠️ SOFT-DELETED, so the row is still there with its trigger on it. A scan
     * reading through the query builder rather than the model would find it and
     * remind somebody about a task they have just deleted.
     */
    public function test_a_deleted_task_is_not_reminded(): void
    {
        $task = $this->armed('09:55');
        $this->tasks->delete($task, (int) $this->owner->id);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $this->remindersDelivered());
    }

    /**
     * ⚠️ CLAIMED AND NOT DELIVERED, which is the only way a backlog can be
     * both silent and finite. Marked sent so it never returns; counted as
     * `stale` so an operator can see it happened rather than wonder where the
     * mail went.
     */
    public function test_a_reminder_past_the_catch_up_window_is_burned(): void
    {
        $task = $this->armed('2026-09-04 04:00:00');

        $result = $this->reminders->dispatchDue($this->now(), 120);

        $this->assertSame(0, $result['sent']);
        $this->assertSame(1, $result['stale']);
        $this->assertSame(0, $this->remindersDelivered(), 'a stale reminder was delivered anyway');

        // Permanently: the burn is the claim, so it cannot come back.
        $this->assertNotNull($this->sentAt($task));
        $this->assertSame(0, $this->reminders->dispatchDue($this->now(), 120)['stale']);
    }

    /**
     * The two ends of the window, in one run: minutes late is a reminder, days
     * late is noise.
     */
    public function test_just_past_fires_and_days_past_burns(): void
    {
        $fresh = $this->armed('09:59', 'Sound check');
        $ancient = $this->armed('2026-09-01 09:00:00', 'Book the venue');

        $result = $this->reminders->dispatchDue($this->now(), 120);

        $this->assertSame(1, $result['sent']);
        $this->assertSame(1, $result['stale']);
        $this->assertSame(1, $this->remindersDelivered());

        // Both rows are claimed either way — the difference is who heard.
        $this->assertNotNull($this->sentAt($fresh));
        $this->assertNotNull($this->sentAt($ancient));
    }

    /**
     * The override is the operator's, and it is honoured over the instance
     * setting — which is what makes a deliberate catch-up after an outage
     * possible at all.
     */
    public function test_the_catch_up_override_beats_the_configured_window(): void
    {
        $this->armed('2026-09-04 04:00:00');

        $result = $this->reminders->dispatchDue($this->now(), 600);

        $this->assertSame(1, $result['sent'], 'a six-hour window refused a six-hour-old reminder');
        $this->assertSame(0, $result['stale']);
    }

    /**
     * ⚠️ ONE RUN, A BOUNDED AMOUNT OF WORK. A first scan on an instance that
     * has just migrated has every armed task in it at once, and a minute-long
     * tick is the wrong place to discover how long that takes. The remainder is
     * not lost — it goes in the next run, oldest first.
     *
     * The rows belong to a person who cannot read the space, so nobody can
     * be told about any of them and this test measures the bound rather than
     * four hundred notifications — which is why the count it
     * reads is `skipped` and not `sent`: nobody was told about any of them.
     */
    public function test_one_run_claims_at_most_its_bound(): void
    {
        $stranger = $this->admin('stranger', []);
        $this->access->flush();

        $this->bulkArmed(TaskReminderService::MAX_PER_RUN + 1, (int) $stranger->id);

        $first = $this->reminders->dispatchDue($this->now());

        $this->assertSame(TaskReminderService::MAX_PER_RUN, $first['skipped']);
        $this->assertSame(0, $first['sent'], 'a row nobody could be told about was counted as sent');
        $this->assertSame(1, $this->stillArmed(), 'the run claimed more than its bound');

        $second = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $second['skipped']);
        $this->assertSame(0, $this->stillArmed());
    }

    /**
     * ⚠️ THE BOUND NEVER CUTS A GROUP. One person's two rows at one instant
     * straddling the bound are left whole for the next run, which tells them
     * once — a cut group's remainder would otherwise ring a second time.
     */
    public function test_the_bound_leaves_a_straddling_group_whole_for_the_next_run(): void
    {
        $stranger = $this->admin('stranger', []);
        $this->access->flush();

        $this->bulkArmed(TaskReminderService::MAX_PER_RUN - 1, (int) $stranger->id);

        // Last in the scan's order, and rows 400 and 401 of it.
        $task = $this->armed('2026-09-04 09:59:30', 'Straddles');
        DB::table('task_reminders')->insert([
            'task_id' => $task->id,
            'user_id' => $this->owner->id,
            'offset_minutes' => 0,
            'remind_at' => '2026-09-04 09:59:30',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $first = $this->reminders->dispatchDue($this->now());

        $this->assertSame(TaskReminderService::MAX_PER_RUN - 1, $first['skipped']);
        $this->assertSame(0, $first['sent']);
        $this->assertSame(2, $this->stillArmed(), 'half a group was claimed');

        $second = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $second['sent']);
        $this->assertSame(1, $this->remindersDelivered());
        $this->assertSame(0, $this->stillArmed());
    }

    /**
     * ⚠️ AND THE ROW IS STILL CLAIMED. An assignee who lost the space is told
     * nothing — the access filter is the security decision — but leaving the
     * row armed would mean the scan re-examined it every minute for ever, about
     * a moment nobody will ever hear.
     *
     * Written straight to the row: what is under test is the scan meeting a
     * row whose owner got that way some other route — a membership revoked
     * after the reminder was set, which is the ordinary case.
     */
    public function test_an_assignee_who_lost_the_space_is_told_nothing_and_the_row_is_claimed(): void
    {
        $outsider = $this->admin('outsider', []);
        $this->access->flush();

        $task = $this->armed('09:55');
        DB::table('task_reminders')->where('task_id', $task->id)->update(['user_id' => $outsider->id]);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $this->remindersDelivered());
        $this->assertNotNull($this->sentAt($task), 'the row stayed armed for ever');

        // ⚠️ AND IT IS COUNTED HONESTLY. `sent` is what an operator reads to
        // know mail went out; a row claimed with nobody to tell belongs under
        // `skipped`, beside the losses it already counts.
        $this->assertSame(0, $result['sent'], 'a reminder nobody heard was reported as sent');
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(0, $result['stale']);

        // And the log says which row and why, so it is findable rather than
        // merely counted.
        $this->assertStringContainsString('nobody to tell', implode("\n", $result['log']));
    }

    /**
     * ⚠️ A DELETED BOARD LEAVES ITS TASKS EXACTLY WHERE THEY ARE, triggers and
     * all. Without the board in the scan's question, deleting a space kept
     * mailing its reader for as long as those triggers came due — about work on
     * a board they can no longer open.
     */
    public function test_a_task_on_a_deleted_board_is_not_reminded(): void
    {
        $task = $this->armed('09:55');

        // Straight to the column: what is under test is the scan meeting a
        // soft-deleted space, not the route that soft-deletes one.
        DB::table('spaces')->where('id', $this->spaceId)->update(['deleted_at' => now()]);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $this->remindersDelivered());

        // ⚠️ NOT CLAIMED EITHER. The row was never handed over, so restoring
        // the board restores the reminder with it — burning it here would make
        // a delete quietly destructive of something a restore cannot bring back.
        $this->assertNull($this->sentAt($task));
    }

    /**
     * ⚠️ A DEMO BOARD IS PRACTICE. Its tasks are seeded, assigned to the reader
     * and dated around the day they first opened the product, so a new admin's
     * first hour would otherwise be reminders about homework — the same reason
     * TaskDeadlineService keeps them out of the bell and the daily digest.
     */
    public function test_a_task_on_a_demo_board_is_not_reminded(): void
    {
        $task = $this->armed('09:55');

        DB::table('spaces')->where('id', $this->spaceId)->update(['demo_user_id' => $this->owner->id]);

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $this->remindersDelivered());
        $this->assertNull($this->sentAt($task));
    }

    /**
     * ⚠️ AND THE EXCLUSION IS NOT WORTH THE WHOLE SCAN. A deploy checks out
     * code before it migrates, so an instance that has not run
     * add_demo_admin_to_task_spaces yet meets a query naming a column that is
     * not there. Losing every reminder to that would be a worse fault than the
     * demo boards the exclusion keeps out — the same bargain
     * TaskDeadlineService::collect() makes about the same column.
     */
    public function test_the_scan_survives_an_instance_without_the_demo_column(): void
    {
        // ⚠️ THE COLUMN IS TAKEN AWAY, WHERE THIS REBUILT THE SCHEMA ONE
        // MIGRATION SHORT. That was the Sentient OS shape — every fixture
        // assembled its own tables from a list of migration files, so leaving
        // one out built an instance that had never run it. Here one baseline
        // migration owns the schema and `buildSchema()` is a stub, so the
        // rebuild did nothing and the `arrange()` after it made the fixture's
        // people a second time: `users_email_unique`, on a test about a
        // missing column.
        //
        // `dropColumnForTest()` reaches the same state and puts the schema back
        // afterwards — see the trait, and see why that matters on a database
        // that commits DDL immediately.
        $this->dropColumnForTest('spaces', 'demo_user_id');

        $this->assertFalse(Schema::hasColumn('spaces', 'demo_user_id'));

        $this->armed('09:55');

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $result['sent'], 'a missing column cost the whole scan');
        $this->assertSame(1, $this->remindersDelivered());
    }

    /**
     * ⚠️ THE GAP BETWEEN THE READ AND THE WRITE IS REAL. One run reads up to
     * MAX_PER_RUN rows and then works through them one at a time, notifying as
     * it goes — long enough for somebody to tick a task off in between. The
     * read excludes finished tasks; the claim has to say so as well, or the
     * task is claimed and its reader reminded about work they have just
     * finished.
     *
     * Reflection because that gap cannot be staged from outside: both halves
     * live inside one call, and the whole point is a row that WAS open when it
     * was read. The model in hand still says open, which is exactly the state
     * the scan would be holding.
     */
    public function test_a_task_completed_after_it_was_read_cannot_be_claimed(): void
    {
        $task = $this->armed('09:55');

        // The row moves; the model in hand does not, like the scan's own copy.
        DB::table('tasks')->where('id', $task->id)->update(['completed_at' => now()]);

        $claim = new \ReflectionMethod(TaskReminderService::class, 'claimGroup');
        $ids = DB::table('task_reminders')->where('task_id', $task->id)->pluck('id')->map('intval')->all();

        $this->assertSame(
            0,
            $claim->invoke($this->reminders, $ids, $this->now()),
            'a task finished after the read was still claimed'
        );

        $this->assertNull($this->sentAt($task));
    }

    /**
     * ⚠️ A BLANK SETTING IS NOT A ZERO, and the difference is a mass
     * suppression. `TASKS_REMINDER_CATCH_UP_MINUTES=` with nothing after the
     * equals — a half-filled deploy template — makes config() answer '' rather
     * than its default, and `(int) ''` is 0: no catch-up at all, every reminder
     * already past burned silently, sixty times an hour.
     */
    public function test_a_blank_catch_up_setting_reads_as_the_default(): void
    {
        config(['tasks.reminder_catch_up_minutes' => '']);

        // Half an hour late: inside the 120-minute default, far outside a zero.
        $this->armed('09:30');

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(1, $result['sent'], 'a blank setting burned a reminder half an hour old');
        $this->assertSame(0, $result['stale']);
    }

    /**
     * And the other half: a zero somebody actually WROTE is still a zero. The
     * guard reads a blank as "nobody said"; it must not read a digit that way,
     * or an instance deliberately running without catch-up silently gains two
     * hours of it.
     */
    public function test_a_configured_zero_is_still_no_catch_up(): void
    {
        config(['tasks.reminder_catch_up_minutes' => 0]);

        $task = $this->armed('09:30');

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(0, $result['sent']);
        $this->assertSame(1, $result['stale']);
        $this->assertNotNull($this->sentAt($task));
    }

    /**
     * ⚠️ A DEPLOY CHECKS OUT CODE BEFORE IT MIGRATES, and this runs every
     * minute. Landing in that window must be a reported no-op rather than sixty
     * failures an hour — the same bargain TaskDeadlineService makes about the
     * column its bell reads.
     */
    public function test_a_missing_table_is_reported_rather_than_thrown(): void
    {
        $this->dropTableForTest('task_reminders');

        $result = $this->reminders->dispatchDue($this->now());

        $this->assertSame(['sent' => 0, 'stale' => 0, 'skipped' => 0], array_diff_key($result, ['log' => null]));
        $this->assertNotEmpty($result['log']);

        // ⚠️ PUT IT BACK. The sqlite connection is `:memory:` and SHARED by
        // every test in the process — `RefreshDatabase` is not in use here,
        // these fixtures hand-build their tables — so a `tasks` table dropped
        // and left dropped is inherited by whatever class runs next in the same
        // run. It fails there, about a table it never touched, and only when
        // the file order happens to put it after this one.
        //
        // ⚠️ With the constraints off, because the rebuild starts by dropping
        // `admins` and SQLite checks the WHOLE schema's foreign keys on a drop
        // — several task tables still point at the `tasks` that is no longer
        // there, so the rebuild would fail on the very state it is repairing.
        // ⚠️ THE PUTTING-BACK IS THE TRAIT'S NOW, AND IT HAPPENS NEXT SETUP.
        // This rebuilt the schema inline — the Sentient OS shape, where every
        // fixture assembled its own tables — and `buildSchema()` is a stub
        // here, so the assertion that followed was checking that a no-op had
        // restored a table it never touched. `dropTableForTest()` schedules
        // `migrate:fresh`, which is the one place that knows how to rebuild
        // this schema, and every test after this one gets a whole one.
        $this->assertFalse(
            Schema::hasTable('task_reminders'),
            'the drop this test is about did not happen'
        );
    }

    /**
     * How many reminders actually reached somebody's bell.
     *
     * @return int
     */
    private function remindersDelivered(): int
    {
        return (int) DB::table('alerts')->where('event', 'reminder')->count();
    }

    /**
     * @return int
     */
    private function stillArmed(): int
    {
        return (int) DB::table('task_reminders')
            ->whereNotNull('remind_at')
            ->whereNull('sent_at')
            ->count();
    }

    /** The claim on this task's one reminder row. */
    private function sentAt(Task $task): ?string
    {
        return DB::table('task_reminders')->where('task_id', $task->id)->value('sent_at');
    }

    /**
     * A task whose reminder is set to fire at this wall clock.
     *
     * One `task_reminders` row, the owner's, with `remind_at` written straight
     * to it rather than derived from a due date and an offset: what is under
     * test here is the scan, and {@see TaskReminderArmingTest} is where the
     * arithmetic that produces the column is pinned.
     *
     * @param string $trigger `HH:MM` on the test's own day, or a full
     *        `Y-m-d H:i:s`.
     * @param string $title
     * @return Task
     */
    private function armed(string $trigger, string $title = 'Book the venue'): Task
    {
        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'due_date' => '2026-09-04', 'due_time' => '10:00'],
            (int) $this->owner->id
        );

        // No `tenant_id`: the column's DEFAULT is the active workspace.
        DB::table('task_reminders')->insert([
            'task_id' => $task->id,
            'user_id' => $this->owner->id,
            'offset_minutes' => 5,
            'remind_at' => strlen($trigger) === 5 ? substr(self::NOW, 0, 10) . ' ' . $trigger . ':00' : $trigger,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $task->fresh();
    }

    /**
     * Many armed rows, cheaply.
     *
     * Cloned from one real task rather than hand-built, so the row shape stays
     * whatever `TaskService::insert()` decided it is — a NOT NULL column added
     * to `tasks` later would otherwise fail here and nowhere else.
     *
     * @param int $count
     * @param int $creatorId Whoever the reminder would be for.
     * @return void
     */
    private function bulkArmed(int $count, int $creatorId): void
    {
        $first = $this->armed('09:55');

        // The one real row moves to the same person, so the whole set is
        // silent and this test measures the bound rather than the notifier.
        DB::table('task_reminders')->where('task_id', $first->id)->update(['user_id' => $creatorId]);

        $template = (array) DB::table('tasks')->where('id', $first->id)->first();

        unset($template['id']);

        $rows = [];

        for ($i = 1; $i < $count; $i++) {
            // ⚠️ ALL INSIDE THE CATCH-UP WINDOW. Staggered so `orderBy
            // remind_at` has a real order to slice, but within the hour before
            // NOW — spread any wider and most of them would be burned as stale,
            // which is a different behaviour and would leave this test quietly
            // asserting nothing about the bound.
            $taskId = (int) DB::table('tasks')->insertGetId(array_merge($template, [
                'title' => 'Bulk ' . $i,
                'client_token' => null,
            ]));

            $rows[] = [
                'task_id' => $taskId,
                'user_id' => $creatorId,
                'offset_minutes' => 5,
                'remind_at' => '2026-09-04 09:' . str_pad((string) ($i % 60), 2, '0', STR_PAD_LEFT) . ':00',
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        foreach (array_chunk($rows, 40) as $chunk) {
            DB::table('task_reminders')->insert($chunk);
        }
    }

    /**
     * @return Carbon
     */
    private function now(): Carbon
    {
        return Carbon::parse(self::NOW);
    }

    /**
     * Drop Eloquent's cached column list for every model.
     *
     * ⚠️ NOT HOUSEKEEPING — see the long note in
     * {@see TaskReminderArmingTest::forgetGuardableColumns()}. Every Tasks
     * fixture builds its own `tasks` table from its own list of migrations, and
     * Eloquent caches the first one it sees in a static that survives the whole
     * PHP process.
     *
     * @return void
     */
    // ⚠️ MOVED TO Tests\TestCase, which now clears this around EVERY test —
    // the hazard is not this fixture's alone, and three copies of it meant
    // three classes protected and the rest not. The calls below stay: the
    // schema is rebuilt after the base class's reset, so the cache has to be
    // dropped again once this fixture's own table is in place.

    /**
     * @param string[]|null $migrations Null is this fixture's own list; a
     *        shorter one builds the instance that has checked out the code but
     *        not finished migrating.
     * @return void
     */
    private function buildSchema(?array $migrations = null): void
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
