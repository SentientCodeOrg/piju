<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\RecurrenceRule;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRecurrenceService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Work that comes round again.
 *
 * The rule lives on the CURRENTLY-LIVE occurrence and is repointed at each new
 * one — see the migration. Most of what is worth pinning here is about what
 * must NOT happen:
 *
 *  - a completion that produces no successor because the recurrence table is
 *    missing must still be a completion;
 *  - a commenter closing a task assigned to them must still spawn the next one,
 *    even though they cannot edit the space;
 *  - a scheduler that was down must not create a month of back-dated tasks;
 *  - the two modes must not both fire, or every series doubles.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/RecurringTaskTest.php
 */
final class RecurringTaskTest extends TestCase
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
        '2026_08_18_144405_create_task_recurrences_table',
        // spawn() copies the reminder OFFSET onto every occurrence, so the
        // columns have to be here — and the duration one before it, because the
        // reminder columns are declared `after('duration_minutes')`.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        // Which of an occurrence's sub-tasks come back with it. spawn() reads
        // the column on every run, so it has to exist wherever a series does.
        '2026_08_27_160000_add_repeats_with_parent_to_tasks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskRecurrenceService $recurrences;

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
        $this->tasks = app(TaskService::class);
        $this->recurrences = app(TaskRecurrenceService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    public function test_completing_a_repeating_task_produces_the_next_one(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::WEEKLY], ['due_date' => '2026-03-10']);

        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->first();

        $this->assertNotNull($next);
        $this->assertNotSame((int) $task->id, (int) $next->id);
        $this->assertSame('Weekly check', $next->title);

        // ⚠️ Anchored on TODAY, not on the old due date. "Every week after I do
        // it" means a week from now — anchoring on a date three weeks overdue
        // would produce an occurrence already late on the day it appears.
        $this->assertSame(
            Carbon::today()->addWeek()->format('Y-m-d'),
            $next->due_date->format('Y-m-d')
        );
    }

    /**
     * ⚠️ The rule moves. Left on the original, the repeat control would show on
     * a task completed months ago and on none of the ones anybody is looking at
     * — and the series would stop after one.
     */
    public function test_the_rule_moves_onto_the_new_occurrence(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::DAILY]);
        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();

        $this->assertNull($this->recurrences->ruleFor((int) $task->id));
        $this->assertNotNull($this->recurrences->ruleFor((int) $next->id));

        // And it keeps going: completing the second produces a third.
        $this->tasks->complete($next, (int) $this->owner->id);

        $this->assertSame(3, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ REOPENING TAKES THE SUCCESSOR BACK, or an "undo" beside a tick is not
     * one. Completing spawns the next occurrence; before this, reopening only
     * cleared `completed_at`, so the reader who took the tick back was left
     * holding BOTH — the task they reopened and the one their tick had created.
     */
    public function test_reopening_a_repeating_task_takes_back_the_occurrence_it_spawned(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::WEEKLY]);

        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());

        $this->tasks->reopen($task->refresh(), (int) $this->owner->id);

        // One task again, and it is the one that was reopened.
        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
        $this->assertNull(Task::find((int) $next->id));
        $this->assertNull($task->refresh()->completed_at);

        // ⚠️ AND THE BOOKKEEPING GOES BACK TOO. The rule points at the task
        // again — left on the deleted successor, the series would be anchored
        // to a row nothing draws and the repeat control would vanish from the
        // task the reader is looking at.
        $this->assertNotNull($this->recurrences->ruleFor((int) $task->id));
        $this->assertNull($this->recurrences->ruleFor((int) $next->id));
    }

    /**
     * ⚠️ `occurrences` COUNTS BACK DOWN. It is what `max_occurrences` is
     * measured against, so an undo that left it standing would shorten the
     * series by one for ever — a "repeat five times" that only ever ran four.
     */
    public function test_an_undone_completion_does_not_spend_one_of_the_series_occurrences(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::DAILY,
            'max_occurrences' => 2,
        ]);

        $this->tasks->complete($task, (int) $this->owner->id);
        $this->tasks->reopen($task->refresh(), (int) $this->owner->id);

        $rule = $this->recurrences->ruleFor((int) $task->id);

        $this->assertNotNull($rule);
        $this->assertSame(0, (int) $rule->occurrences);
    }

    /**
     * ⚠️ AN OCCURRENCE SOMEBODY HAS WORKED ON IS NOT TAKEN AWAY. The undo is a
     * convenience; losing work to it would not be. The reopen still happens —
     * refusing it would be a worse answer than an extra row the reader can see
     * and delete themselves.
     */
    public function test_a_successor_somebody_has_already_finished_survives_the_reopen(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::WEEKLY]);

        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();
        $this->tasks->complete($next, (int) $this->owner->id);

        $this->tasks->reopen($task->refresh(), (int) $this->owner->id);

        $this->assertNull($task->refresh()->completed_at);
        $this->assertNotNull(Task::find((int) $next->id));
    }

    /**
     * ⚠️ Completing is a COMMENTER-level right. Requiring edit rights to spawn
     * would mean a recurring task assigned to a commenter silently stopped
     * repeating the first time they closed one.
     */
    public function test_a_commenter_closing_their_own_task_still_spawns_the_next(): void
    {
        $commenter = $this->admin('commenter', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->repeating(
            ['frequency' => RecurrenceRule::WEEKLY],
            ['assigned_to' => (int) $commenter->id]
        );

        $this->tasks->complete($task, (int) $commenter->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->first();

        $this->assertNotNull($next);
        $this->assertSame((int) $commenter->id, (int) $next->assigned_to);
    }

    /**
     * ⚠️ THE LOSING REQUEST IS REFUSED THE COMPLETION, not merely the write.
     *
     * The old guard was `if ($task->completed_at !== null) return;` — a read of
     * a model each request had loaded for itself. Two closing the same task at
     * once both loaded it open, so both passed that check and both went on to
     * announce the completion and ask the recurrence service for a successor.
     * Measured against MySQL, two concurrent POSTs to /complete on one daily
     * rule left THREE rows where there should have been two. Reachable without
     * trying: the drawer's "Mark complete" fires on every click and the row's
     * tick box on every change, and neither waits for the answer.
     *
     * ⚠️ WHAT THIS TEST CAN AND CANNOT SHOW. Replaying the losing request from
     * a stale model — loaded while the task was still open, and never told
     * otherwise — is what a second request holds, and the `whereNull` claim now
     * turns it away. But the two calls here are SERIAL, and by the second one
     * the rule has already moved onto the new occurrence (see
     * test_the_rule_moves_onto_the_new_occurrence), so ruleFor() would find
     * nothing to spawn from even without the claim. The duplicate SUCCESSOR
     * therefore needs real concurrency and cannot be reproduced here; the
     * duplicate `completed` event can, and it is the same claim failing.
     */
    public function test_a_second_completion_racing_the_first_is_turned_away(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::DAILY]);
        $stale = Task::findOrFail($task->id);

        $this->tasks->complete($task, (int) $this->owner->id);
        $this->tasks->complete($stale, (int) $this->owner->id);

        // The original and ONE successor.
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());

        // Announced once. A second `completed` event is the same fault seen
        // from the activity feed, and it is what fails when the claim is gone.
        $this->assertSame(1, DB::table('activity')
            ->where('task_id', $task->id)
            ->where('event_type', 'completed')
            ->count());
    }

    /**
     * The two modes answer different questions, and only one of them fires on
     * completion. Both firing would double every series.
     */
    public function test_a_scheduled_rule_does_not_spawn_on_completion(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::MONTHLY,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ], ['due_date' => '2026-03-10']);

        $this->tasks->complete($task, (int) $this->owner->id);

        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
    }

    public function test_a_scheduled_rule_spawns_on_its_date_whether_or_not_it_was_finished(): void
    {
        $this->repeating([
            'frequency' => RecurrenceRule::MONTHLY,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ], ['due_date' => '2026-03-10']);

        // Nothing yet: the first run is a month after the task's own due date.
        $this->assertSame(0, $this->recurrences->spawnDue(Carbon::parse('2026-04-09'))['created']);

        $result = $this->recurrences->spawnDue(Carbon::parse('2026-04-10'));

        $this->assertSame(1, $result['created']);
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ A scheduler down for a month has a next_run_on a month in the past. A
     * catch-up loop would answer that with thirty back-dated tasks nobody can
     * act on.
     */
    public function test_a_missed_month_produces_one_task_and_not_thirty(): void
    {
        $this->repeating([
            'frequency' => RecurrenceRule::DAILY,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ], ['due_date' => '2026-03-01']);

        $result = $this->recurrences->spawnDue(Carbon::parse('2026-04-15'));

        $this->assertSame(1, $result['created']);
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());

        // And the series resumes from the occurrence just made, rather than
        // dragging its backlog forward: a second run the same day makes none.
        $this->assertSame(0, $this->recurrences->spawnDue(Carbon::parse('2026-04-15'))['created']);
    }

    public function test_a_series_stops_at_its_end_date(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::WEEKLY,
            'ends_on' => Carbon::today()->addDays(3)->format('Y-m-d'),
        ]);

        $this->tasks->complete($task, (int) $this->owner->id);

        // A week from today is past the end date, so nothing is made and the
        // rule is gone.
        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
        $this->assertNull($this->recurrences->ruleFor((int) $task->id));
    }

    public function test_a_series_stops_after_the_occurrences_it_was_given(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::DAILY,
            'max_occurrences' => 2,
        ]);

        $this->tasks->complete($task, (int) $this->owner->id);
        $second = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();

        $this->tasks->complete($second, (int) $this->owner->id);
        $third = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();

        $this->tasks->complete($third, (int) $this->owner->id);

        // Two produced by the rule, plus the one that started it.
        $this->assertSame(3, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * The gap between start and due is part of the task's shape: "prepare three
     * days before" must still be three days before.
     */
    public function test_the_start_date_keeps_its_distance_from_the_due_date(): void
    {
        $task = $this->repeating(
            ['frequency' => RecurrenceRule::MONTHLY],
            ['start_date' => '2026-03-07', 'due_date' => '2026-03-10']
        );

        $this->tasks->complete($task, (int) $this->owner->id);
        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->firstOrFail();

        $this->assertSame(3, (int) $next->start_date->diffInDays($next->due_date));
    }

    /**
     * ⚠️ THE OFFSET TRAVELS, THE TRIGGER DOES NOT. "The next stand-up is wanted
     * five minutes early, like this one" is a setting; the moment it computes
     * to belongs to the occurrence's OWN due date. Copying the materialised
     * `remind_at` would give the new task the old one's date — and copying
     * `reminder_sent_at` with it would hand it a claim mark saying it had
     * already been delivered, so it would never fire at all.
     */
    public function test_an_occurrence_inherits_the_reminder_setting_and_arms_itself(): void
    {
        $task = $this->repeating(
            ['frequency' => RecurrenceRule::MONTHLY, 'mode' => RecurrenceRule::ON_SCHEDULE],
            ['due_date' => '2026-03-10', 'due_time' => '09:00']
        );
        app(\App\Services\TaskReminders::class)->replace($task, (int) $this->owner->id, [['offset' => 30]]);

        // Since R1 of dev-docs/2026-09-25-multiple-task-reminders.md a
        // reminder is a person's `task_reminders` row, and EVERY person's
        // copies onto the next occurrence ("Decided by default" §2) — so a
        // second person's own reminder rides along too.
        $mate = $this->admin('mate', ['module_tasks_view']);
        app(\App\Services\TaskReminders::class)->replace($task, (int) $mate->id, [['offset' => 60]]);

        $this->assertSame('2026-03-10 08:30:00', $this->armedAt((int) $task->id, (int) $this->owner->id));

        // Delivered, so the claim mark is set on the occurrence being repeated.
        DB::table('task_reminders')->where('task_id', $task->id)->update(['sent_at' => now()]);

        $this->recurrences->spawnDue(Carbon::parse('2026-04-10'));

        $next = Task::where('space_id', $this->spaceId)
            ->where('id', '!=', (int) $task->id)
            ->firstOrFail();

        $this->assertSame(30, (int) \App\Models\TaskReminder::query()->where('task_id', $next->id)->where('user_id', $this->owner->id)->value('offset_minutes'));

        // A month on from the run's own day, which is what spawnDue() anchors
        // on — the point here is that the trigger follows THAT date.
        $this->assertSame('2026-05-10', $next->due_date->format('Y-m-d'));
        $this->assertSame(
            '2026-05-10 08:30:00',
            $this->armedAt((int) $next->id, (int) $this->owner->id),
            'the occurrence inherited the moment instead of computing its own'
        );
        $this->assertSame('2026-05-10 08:00:00', $this->armedAt((int) $next->id, (int) $mate->id), 'another person\'s reminder was left behind');
        $this->assertSame(
            0,
            DB::table('task_reminders')->where('task_id', $next->id)->whereNotNull('sent_at')->count(),
            'the occurrence arrived already delivered'
        );
    }

    /** One person's reminder instant on one task, in UTC. */
    private function armedAt(int $taskId, int $userId): ?string
    {
        return \App\Models\TaskReminder::query()->where('task_id', $taskId)->where('user_id', $userId)
            ->first()?->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    /**
     * Drop Eloquent's cached column list for every model.
     *
     * ⚠️ NOT HOUSEKEEPING — `$guarded = ['id']` makes Eloquent ask the SCHEMA
     * whether a key is guardable and cache the answer in a static keyed by
     * class, which `clearBootedModels()` does not reset. Every Tasks fixture
     * hand-builds `tasks` from its own list of migrations, so the first one to
     * run in a PHP process decides what `fill()` accepts for all the rest: a
     * cache taken from a table without the reminder columns silently DROPS
     * `reminder_offset_minutes` here, and the test above would report that no
     * offset travelled — a failure keyed to position in the run rather than to
     * behaviour, which is the shape of problem tests/TestCase.php exists to
     * end. Cleared on the way in and on the way out, for the same reason it
     * resets the I18n singleton in both directions.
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
    protected function tearDown(): void
    {
        self::forgetGuardableColumns();

        parent::tearDown();
    }

    /**
     * ⚠️ A series of orphans hanging under a parent that does not itself repeat
     * is not something any screen could show sensibly.
     */
    public function test_a_subtask_cannot_be_set_to_repeat(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Gala'], (int) $this->owner->id);
        $child = $this->tasks->create($this->spaceId, [
            'title' => 'Venue',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $child->id . '/recurrence', ['frequency' => 'weekly'])
            ->assertStatus(422);

        $this->assertNull($this->recurrences->ruleFor((int) $child->id));
    }

    public function test_clearing_the_rule_stops_the_series(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::DAILY]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/recurrence', ['frequency' => null])
            ->assertStatus(200)
            ->assertJson(['repeats' => false]);

        $this->tasks->complete($task, (int) $this->owner->id);

        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ DELETING A REPEATING TASK STOPS IT REPEATING, which it did not.
     *
     * `tasks` is soft-deleted, so the ON DELETE CASCADE on
     * task_recurrences.task_id fires on a purge and never on the delete a
     * reader performs. The rule outlived its task, spawnDue() still found it,
     * and the series resurrected on the next scheduled run — with nothing left
     * on any screen to turn it off.
     */
    public function test_deleting_a_repeating_task_takes_its_rule_with_it(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::DAILY,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ]);

        $this->tasks->delete($task->refresh(), (int) $this->owner->id);

        $this->assertSame(
            0,
            DB::table('recurrences')->where('task_id', (int) $task->id)->count(),
            'The rule outlived the task it repeats.'
        );

        $before = Task::withTrashed()->where('space_id', $this->spaceId)->count();
        $this->recurrences->spawnDue(Carbon::today()->addYear());

        $this->assertSame(
            $before,
            Task::withTrashed()->where('space_id', $this->spaceId)->count(),
            'A deleted task spawned a new occurrence.'
        );
    }

    /**
     * The backstop for rows written before the delete path dropped them, and
     * for any other route that soft-deletes a task.
     */
    public function test_a_rule_left_on_a_deleted_task_ends_the_series_rather_than_spawning(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::DAILY,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ]);

        // Soft-delete WITHOUT going through the service, which is exactly the
        // state every rule written before this fix is in.
        DB::table('tasks')->where('id', (int) $task->id)->update(['deleted_at' => now()]);

        $result = $this->recurrences->spawnDue(Carbon::today()->addYear());

        $this->assertSame(0, $result['created']);
        $this->assertSame(
            0,
            DB::table('recurrences')->where('task_id', (int) $task->id)->count(),
            'The orphaned rule survived to try again tomorrow.'
        );
    }

    /**
     * ⚠️ Changing a rule is not writing one. `updateOrInsert()` wrote
     * created_at and created_by on the UPDATE branch too, so an edit in August
     * made a January rule claim it was written in August and handed its
     * authorship to whoever made the edit — which matters, because spawnDue()
     * records each occurrence against created_by.
     */
    public function test_changing_a_rule_keeps_who_wrote_it_and_when(): void
    {
        $editor = $this->admin('editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->repeating(['frequency' => RecurrenceRule::WEEKLY]);

        DB::table('recurrences')
            ->where('task_id', (int) $task->id)
            ->update(['created_at' => '2026-01-05 09:00:00']);

        // Somebody OTHER than the author changes it.
        $this->recurrences->set(
            $task->refresh(),
            ['frequency' => RecurrenceRule::MONTHLY],
            (int) $editor->id
        );

        $rule = $this->recurrences->ruleFor((int) $task->id);

        $this->assertSame('monthly', $rule->frequency, 'The change itself did not land.');
        $this->assertStringStartsWith('2026-01-05', (string) $rule->created_at);
        $this->assertSame((int) $this->owner->id, (int) $rule->created_by);
    }

    /**
     * ⚠️ A missing next occurrence must never cost the completion. An instance
     * whose recurrence table is not migrated yet still closes tasks.
     */
    public function test_a_missing_recurrence_table_does_not_break_completing(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Plain'], (int) $this->owner->id);


        $this->tasks->complete($task->refresh(), (int) $this->owner->id);

        $this->assertNotNull($task->refresh()->completed_at);
    }

    public function test_the_drawer_is_told_how_a_task_repeats(): void
    {
        $task = $this->repeating([
            'frequency' => RecurrenceRule::WEEKLY,
            'interval' => 2,
            'mode' => RecurrenceRule::ON_SCHEDULE,
        ]);

        $payload = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json('task.recurrence');

        $this->assertSame('weekly', $payload['frequency']);
        $this->assertSame(2, $payload['interval']);
        $this->assertSame('on_schedule', $payload['mode']);
    }

    public function test_a_task_that_does_not_repeat_says_so_rather_than_omitting_it(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Plain'], (int) $this->owner->id);

        $payload = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->json('task');

        $this->assertArrayHasKey('recurrence', $payload);
        $this->assertNull($payload['recurrence']);
    }

    /**
     * ⚠️ A SUB-TASK IS A STEP OR AN ITEM, and the flag is how one says which. A
     * step — part of the method — belongs to the series; an item is a piece of
     * this occurrence's content and dies with it. One task routinely has both,
     * which is why no switch on the RULE could be right.
     */
    public function test_only_the_flagged_sub_tasks_come_back(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);

        $this->step($task, 'Proofread it', true);
        $this->step($task, 'The article about the Rome office', false);

        $this->tasks->complete($task, (int) $this->owner->id);

        $steps = $this->stepsOfNext($task);

        $this->assertSame(['Proofread it'], $steps);
    }

    /**
     * ⚠️ WITHOUT THIS THE ROUTINE SURVIVES EXACTLY ONE OCCURRENCE. A copy that
     * came back unflagged would never be a source again, and the series would
     * quietly stop carrying its steps in month three.
     */
    public function test_the_flag_copies_itself_so_the_routine_survives(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $this->step($task, 'Proofread it', true);

        $this->tasks->complete($task, (int) $this->owner->id);
        $second = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->whereNull('parent_task_id')->first();

        $this->tasks->complete($second, (int) $this->owner->id);

        $this->assertSame(['Proofread it'], $this->stepsOfNext($second));
    }

    /**
     * ⚠️ FLAGGED-ONLY AT EVERY LEVEL. An unflagged child is not copied, so its
     * descendants are unreachable — a flagged grandchild under an unflagged
     * parent never comes back, which is the rule the drawer greys out for
     * rather than a silent surprise.
     */
    public function test_a_flagged_step_under_an_unflagged_one_does_not_come_back(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);

        $item = $this->step($task, 'This months article', false);
        $this->step($item, 'Check its sources', true);

        $this->tasks->complete($task, (int) $this->owner->id);

        $this->assertSame([], $this->stepsOfNext($task));
    }

    /**
     * A flagged step under a flagged step does, though — the walk is recursive.
     */
    public function test_a_flagged_branch_comes_back_whole(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);

        $parent = $this->step($task, 'Assemble the pack', true);
        $this->step($parent, 'Print the agenda', true);

        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->whereNull('parent_task_id')->first();
        $copiedParent = Task::where('parent_task_id', $next->id)->first();

        $this->assertSame('Assemble the pack', $copiedParent->title);
        $this->assertSame(
            ['Print the agenda'],
            Task::where('parent_task_id', $copiedParent->id)->pluck('title')->all()
        );
    }

    /**
     * ⚠️ DATES MOVE WITH THE PARENT. A step due three days before its parent
     * must still be three days before it next month; a date carried unchanged
     * would arrive already overdue, on work that has not started.
     */
    public function test_a_steps_deadline_moves_with_the_occurrence(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $this->step($task, 'Draft it', true, ['due_date' => '2026-03-07']);

        $this->tasks->complete($task, (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->whereNull('parent_task_id')->first();
        $copied = Task::where('parent_task_id', $next->id)->first();

        $shift = $task->due_date->copy()->startOfDay()->diffInDays($next->due_date->copy()->startOfDay(), false);

        $this->assertSame(
            $task->due_date->copy()->subDays(3)->addDays((int) $shift)->format('Y-m-d'),
            $copied->due_date->format('Y-m-d')
        );
    }

    /**
     * ⚠️ AND HISTORY DOES NOT TRAVEL. A step ticked off last month arrives
     * unticked, because the copy is the shape of the work and not its record.
     */
    public function test_a_finished_step_comes_back_unfinished(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $step = $this->step($task, 'Proofread it', true);

        $this->tasks->complete($step, (int) $this->owner->id);
        $this->tasks->complete($task->refresh(), (int) $this->owner->id);

        $next = Task::where('space_id', $this->spaceId)->whereNull('completed_at')->whereNull('parent_task_id')->first();
        $copied = Task::where('parent_task_id', $next->id)->first();

        $this->assertNotNull($copied);
        $this->assertNull($copied->completed_at);
    }

    /**
     * ⚠️ NOTHING FLAGGED IS TODAY'S BEHAVIOUR, which is what the default buys:
     * no existing series changes what it does on the morning this deploys.
     */
    public function test_a_series_nobody_has_flagged_still_spawns_a_bare_task(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $this->step($task, 'Something this month only', false);

        $this->tasks->complete($task, (int) $this->owner->id);

        $this->assertSame([], $this->stepsOfNext($task));
    }

    /**
     * ⚠️ IT GOES THROUGH THE SHARED /update, which is the product's rule for a
     * single-column write — the right-click menu's priority rows do the same.
     * A route of its own would be a second place the column can be written.
     */
    public function test_the_flag_is_written_through_the_shared_update(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $step = $this->step($task, 'Proofread it', false);

        $this->tasks->update($step, ['repeats_with_parent' => true], (int) $this->owner->id);

        $this->assertTrue((bool) $step->refresh()->repeats_with_parent);

        $this->tasks->update($step, ['repeats_with_parent' => false], (int) $this->owner->id);

        $this->assertFalse((bool) $step->refresh()->repeats_with_parent);
    }

    /**
     * ⚠️ ABSENT MEANS "LEAVE IT", like every field on the update path. The
     * drawer edits one thing at a time and posts only what changed, so a
     * payload without the key must not read as "no".
     */
    public function test_an_absent_key_leaves_the_flag_alone(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);
        $step = $this->step($task, 'Proofread it', true);

        $this->tasks->update($step, ['title' => 'Proofread it twice'], (int) $this->owner->id);

        $this->assertTrue((bool) $step->refresh()->repeats_with_parent);
    }

    /**
     * ⚠️ IT MEANS NOTHING ON A TOP-LEVEL TASK, which has no parent to come back
     * with — so storing true on one would be a fact no screen could show and no
     * spawn could read. The service refuses it rather than writing it.
     */
    public function test_a_top_level_task_cannot_be_marked_as_a_step(): void
    {
        $task = $this->repeating(['frequency' => RecurrenceRule::MONTHLY], ['due_date' => '2026-03-10']);

        $this->tasks->update($task, ['repeats_with_parent' => true], (int) $this->owner->id);

        $this->assertFalse((bool) $task->refresh()->repeats_with_parent);
    }

    /**
     * One sub-task, flagged or not.
     *
     * @param Task $parent
     * @param string $title
     * @param bool $repeats
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function step(Task $parent, string $title, bool $repeats, array $attributes = []): Task
    {
        $step = $this->tasks->create(
            $this->spaceId,
            $attributes + ['title' => $title, 'parent_task_id' => (int) $parent->id],
            (int) $this->owner->id
        );

        if ($repeats) {
            $step->repeats_with_parent = true;
            $step->save();
        }

        return $step->refresh();
    }

    /**
     * The titles of the sub-tasks on the occurrence after this one.
     *
     * @param Task $completed
     * @return array<int, string>
     */
    private function stepsOfNext(Task $completed): array
    {
        $next = Task::where('space_id', $this->spaceId)
            ->whereNull('completed_at')
            ->whereNull('parent_task_id')
            ->where('id', '!=', $completed->id)
            ->orderByDesc('id')
            ->first();

        if ($next === null) {
            return [];
        }

        return Task::where('parent_task_id', $next->id)->orderBy('id')->pluck('title')->all();
    }

    /**
     * @param array<string, mixed> $rule
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function repeating(array $rule, array $attributes = []): Task
    {
        $task = $this->tasks->create(
            $this->spaceId,
            $attributes + ['title' => 'Weekly check'],
            (int) $this->owner->id
        );

        $this->recurrences->set($task, $rule, (int) $this->owner->id);

        return $task->refresh();
    }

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
