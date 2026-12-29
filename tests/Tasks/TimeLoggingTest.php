<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\TimeEntry;
use App\Services\DurationLabel;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Services\TaskTimeService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Time logged against work, and what it rolls up to.
 *
 * The number that existed nowhere in this application: a project could say what
 * it budgeted and, through allocated accounting movements, what it spent — and
 * neither is staff time. So no activity had a real cost and no plan had an
 * actual-versus-estimate reading.
 *
 * ⚠️ MINUTES, AS INTEGERS, EVERYWHERE. Twenty minutes is 20, not 0.33 hours,
 * and three of them are an hour. The browser half of the same rule is pinned by
 * resources/js/web/__tests__/timeAmount.test.ts (tests/js/tasks-time-amount.test.mjs's
 * successor, deleted round 2 batch B); the two formatters have to agree, and a
 * case here holds them to it.
 *
 * ⚠️ AND A CLAIM IS ABOUT A NAMED PERSON'S DAY. Logging your own time is a
 * commenter-level right — doing the work and being unable to record it is not a
 * state this product should have — but filing on somebody else's behalf is a
 * manager's act, and `created_by` records who actually typed it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeLoggingTest.php
 */
final class TimeLoggingTest extends TestCase
{
    use BuildsTaskSchema;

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
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        // The clock, and the provenance it leaves on the entry it becomes.
        '2026_08_27_210000_create_task_time_runs_table',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        // The plan an entry may have come out of, and the column that records
        // which one. Both are wave 2; one test below drops the first of them
        // on purpose.
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_28_091000_add_block_id_to_task_time_entries',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskTimeService $time;
    private TaskAccessService $access;

    private int $managerId = 0;
    private int $memberId = 0;
    private int $strangerId = 0;
    private int $spaceId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->time = new TaskTimeService($this->access);

        $this->managerId = $this->admin('mara');
        $this->memberId = $this->admin('milo');
        $this->strangerId = $this->admin('stan');

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => $this->managerId, 'role' => 'owner'],
            // ⚠️ A COMMENTER, deliberately. The whole point of the access rule
            // is that somebody who may not edit the board may still record the
            // hours they spent on it.
            ['space_id' => $this->spaceId, 'user_id' => $this->memberId, 'role' => 'commenter'],
        ]);

        $this->access->flush();

        $this->task = Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Run the workshop',
            'priority' => 'medium',
            'position' => 0,
        ]);
    }

    // ------------------------------------------------------- the clock

    public function test_a_commenter_can_start_a_clock_on_their_own_work(): void
    {
        $run = $this->time->startRun($this->task, $this->memberId);

        $this->assertSame($this->memberId, (int) $run->user_id);
        $this->assertSame((int) $this->task->id, (int) $run->task_id);
        $this->assertNotNull($this->time->openRun($this->memberId));
    }

    /**
     * ⚠️ ONE CLOCK PER PERSON. Two running timers are two claims about the same
     * hour of the same person's day — the falsehood MAX_MINUTES_PER_ENTRY
     * exists to prevent at the other end.
     */
    public function test_a_second_clock_is_refused_rather_than_started(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $this->expectException(TaskRuleViolation::class);
        $this->time->startRun($this->task, $this->memberId);
    }

    public function test_a_stranger_cannot_start_a_clock_on_a_space_they_cannot_see(): void
    {
        try {
            $this->time->startRun($this->task, $this->strangerId);
            $this->fail('A stranger started a clock on a space they cannot see.');
        } catch (TaskAccessDenied $e) {
            $this->assertFalse($e->hadAnyRole);
        }
    }

    /**
     * ⚠️ THE MINUTES ARE THE READER'S, ALWAYS. The clock proposes and never
     * asserts, so what is written is what was sent — and the entry records that
     * it came off a clock rather than out of somebody's memory.
     */
    public function test_stopping_writes_what_the_reader_says_and_clears_the_clock(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $entry = $this->time->stopRun($this->memberId, 45, '2026-08-14', 'Drafted');

        $this->assertSame(45, (int) $entry->minutes);
        $this->assertSame($this->memberId, (int) $entry->user_id);
        $this->assertNotNull($entry->started_at, 'A measured entry has to record that it was measured.');
        $this->assertNull($this->time->openRun($this->memberId));
    }

    /**
     * ⚠️ A HAND-TYPED ENTRY IS NOT MARKED AS MEASURED, which is the whole point
     * of the column: without it a later report cannot tell a measured minute
     * from a remembered one and has to present both as the same number.
     */
    public function test_a_hand_typed_entry_records_no_clock(): void
    {
        $entry = $this->time->log($this->task, $this->memberId, 30, '2026-08-14', null, $this->memberId);

        $this->assertNull($entry->started_at);
        // …and no plan either. Every entry that existed before wave 2 has both
        // columns null, which is the honest answer for a figure somebody typed.
        $this->assertNull($entry->block_id);
    }

    // ------------------------------------------------ which plan it came out of

    /**
     * ⚠️ PROVENANCE, NOT A SECOND CLOCK — the shape `started_at` already has.
     * This is what gives Stats the planned-against-logged join phase 7's own
     * closing note asked for by name.
     */
    public function test_an_entry_filed_from_a_block_remembers_which_block(): void
    {
        $blockId = $this->block($this->memberId);

        $entry = $this->time->log(
            $this->task,
            $this->memberId,
            45,
            '2026-08-14',
            null,
            $this->memberId,
            null,
            $blockId
        );

        $this->assertSame($blockId, (int) $entry->block_id);
    }

    /**
     * ⚠️ A FOREIGN BLOCK IS NO BLOCK, AND THE MINUTES STILL LAND. Every other
     * check in this service throws, because each of them decides whether the
     * CLAIM is sound; a block id decides nothing about the claim. A stale chip
     * in a second tab or a block removed between the tick and the save must
     * cost a note, never an afternoon.
     */
    public function test_somebody_elses_block_is_stored_as_no_block_rather_than_refused(): void
    {
        $blockId = $this->block($this->managerId);

        $entry = $this->time->log(
            $this->task,
            $this->memberId,
            45,
            '2026-08-14',
            null,
            $this->memberId,
            null,
            $blockId
        );

        $this->assertNull($entry->block_id);
        $this->assertSame(45, (int) $entry->minutes);
    }

    /**
     * ⚠️ AND SO IS ONE THAT NEVER EXISTED, or has been removed since. There is
     * no foreign key here on purpose (`task_time_blocks` is absent from the
     * signedness snapshot), so the service is the only thing standing between a
     * guessed id and the column.
     */
    public function test_a_block_that_is_not_there_is_stored_as_no_block(): void
    {
        $entry = $this->time->log(
            $this->task,
            $this->memberId,
            45,
            '2026-08-14',
            null,
            $this->memberId,
            null,
            99999
        );

        $this->assertNull($entry->block_id);
    }

    /**
     * ⚠️ CHECKED AGAINST THE PERSON WHOSE MINUTES THESE ARE, not against the
     * actor. A manager filing for somebody else is filing a claim about THAT
     * person's day, and attaching their own plan to it would let one reader's
     * stats join to another's blocks.
     */
    public function test_a_manager_filing_for_somebody_else_cannot_attach_their_own_plan(): void
    {
        $blockId = $this->block($this->managerId);

        $entry = $this->time->log(
            $this->task,
            $this->memberId,
            45,
            '2026-08-14',
            null,
            $this->managerId,
            null,
            $blockId
        );

        $this->assertSame($this->memberId, (int) $entry->user_id);
        $this->assertNull($entry->block_id);
    }

    /**
     * ⚠️ AND A TABLE THAT IS NOT THERE YET COSTS THE NOTE, NOT THE ENTRY. The
     * blocks table and this column arrive in one wave, and a deploy checks out
     * code before it migrates.
     */
    public function test_a_missing_blocks_table_still_files_the_minutes(): void
    {
        $blockId = $this->block($this->memberId);

        // ⚠️ MADE FIRST, THEN TAKEN AWAY. Upstream this fixture simply had no
        // blocks table -- it built the tables it needed and that was not one of
        // them -- so "not there yet" was the default state. Here the schema is
        // migrated whole, so the absence has to be arranged, and the block has
        // to exist long enough to have an id worth passing.
        $this->dropTableForTest('time_blocks');

        $entry = $this->time->log(
            $this->task,
            $this->memberId,
            45,
            '2026-08-14',
            null,
            $this->memberId,
            null,
            $blockId
        );

        $this->assertNull($entry->block_id);
        $this->assertSame(45, (int) $entry->minutes);
    }

    /**
     * ⚠️ THE CLOCK SURVIVES A REFUSED FIGURE. A mistyped number has to cost one
     * correction rather than the whole afternoon.
     */
    public function test_a_refused_figure_leaves_the_clock_running(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        try {
            $this->time->stopRun($this->memberId, 99999, '2026-08-14', null);
            $this->fail('An impossible figure was accepted.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertNotNull(
            $this->time->openRun($this->memberId),
            'A refused stop threw the run away with the figure.'
        );
    }

    /**
     * ⚠️ THE ESCAPE HATCH. A run nobody can remember has no honest number, and
     * without a way to say so one forgotten timer blocks the reader's only slot
     * for ever — leaving them to invent a figure, which is what the whole
     * design refuses.
     */
    public function test_a_clock_can_be_thrown_away_writing_nothing(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $this->assertTrue($this->time->discardRun($this->memberId));
        $this->assertNull($this->time->openRun($this->memberId));
        $this->assertSame(0, $this->time->totalForTask((int) $this->task->id));
    }

    public function test_stopping_nothing_says_so(): void
    {
        $this->expectException(TaskRuleViolation::class);
        $this->time->stopRun($this->memberId, 30, '2026-08-14', null);
    }

    /**
     * ⚠️ THE CASE THE THRESHOLD EXISTS FOR, end to end. A run started nine
     * hours ago comes back with NO proposal — not a capped one, not a plausible
     * one, nothing. The reader types what happened.
     */
    public function test_an_overnight_run_offers_the_reader_no_figure(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subHours(9)]);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));

        $this->assertTrue($payload['unattended']);
        $this->assertNull($payload['proposed_minutes']);

        // And it is still stoppable — the threshold refuses to GUESS, it does
        // not refuse the entry.
        $entry = $this->time->stopRun($this->memberId, 120, '2026-08-14', null);
        $this->assertSame(120, (int) $entry->minutes);
    }

    public function test_an_ordinary_run_offers_its_own_length(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(52)]);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));

        $this->assertFalse($payload['unattended']);
        $this->assertSame(52, $payload['proposed_minutes']);
    }

    /**
     * ⚠️ THE TEST THAT WAS MISSING, and phpstan found the bug before it did.
     * Every `try` around these reads is there so an instance that took the code
     * and not the migration keeps its drawer — and inside a namespace a bare
     * `catch (Throwable $e)` resolves to a class that does not exist, so the
     * catch never matches and the whole guard is inert. Nothing else here would
     * notice, because every other fixture has the table.
     */
    public function test_a_missing_runs_table_answers_no_clock_rather_than_throwing(): void
    {
        $this->dropTableForTest('time_runs');

        $this->assertNull($this->time->openRun($this->memberId));
        $this->assertFalse($this->time->discardRun($this->memberId));
    }

    // ------------------------------------------------------- pause and resume

    /**
     * ⚠️ NO FROZEN CLOCK. `startedAt`/`pausedAt` are moved with real `now()`
     * calls exactly as {@see test_an_ordinary_run_offers_its_own_length()}
     * moves `started_at`, because a paused span is the DIFFERENCE between two
     * real instants — a fixed fake "now" would make every read of it equal to
     * every other and this test would pass whether or not the pause span was
     * ever excluded.
     *
     * Ten real minutes of work, then an hour of real wall-clock time spent
     * paused, then resume: the elapsed reading has to be ten minutes, not
     * seventy.
     */
    public function test_pause_then_resume_excludes_the_paused_span(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(10)]);

        $paused = $this->time->pauseRun($this->memberId);
        $this->assertNotNull($paused->paused_at);

        // The clock sits paused for an hour of wall-clock time — the span the
        // reading must not count.
        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['paused_at' => now()->subHour()]);

        $resumed = $this->time->resumeRun($this->memberId);
        $this->assertNull($resumed->paused_at);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));

        // ⚠️ ~600s (the ten worked minutes), NEVER ~4200s (ten worked plus the
        // hour it sat paused). The tolerance is real test execution time
        // between the two `now()` calls above and this read, nothing more.
        $this->assertGreaterThanOrEqual(600, $payload['elapsed_seconds']);
        $this->assertLessThan(630, $payload['elapsed_seconds']);
        $this->assertFalse($payload['paused']);
    }

    /**
     * ⚠️ ONE `time_entries` ROW FOR ONE SESSION, PAUSE INCLUDED. Splitting a
     * paused session into several entries would pollute reporting with
     * slivers nobody typed — {@see AGENTS.md}'s own design note for this
     * feature. The banked figure is the WORKED time only: five minutes before
     * the pause, two real hours paused (excluded), seven more minutes after
     * resuming.
     */
    public function test_stopping_after_a_pause_banks_one_entry_for_the_worked_time_only(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(5)]);

        $this->time->pauseRun($this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['paused_at' => now()->subHours(2)]);

        $this->time->resumeRun($this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(7)]);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));
        $this->assertSame(12, $payload['proposed_minutes'], 'Five worked minutes plus seven, the paused hours excluded.');

        $entry = $this->time->stopRun($this->memberId, $payload['proposed_minutes'], '2026-08-14', 'Paused once');

        $this->assertSame(12, (int) $entry->minutes);
        $this->assertNull($this->time->openRun($this->memberId));

        $bankedRows = DB::table('time_entries')
            ->where('task_id', (int) $this->task->id)
            ->where('user_id', $this->memberId)
            ->count();
        $this->assertSame(1, $bankedRows, 'A paused session must bank exactly one ledger entry.');
    }

    /**
     * ⚠️ A RUN PAUSED OVERNIGHT IS NOT A RUNAWAY RUN. The two real hours it
     * sits paused in {@see test_stopping_after_a_pause_banks_one_entry_for_the_worked_time_only()}
     * are already well short of {@see TaskTimeService::RUNAWAY_HOURS}; this
     * pushes the paused span PAST the threshold on its own — eight real hours
     * paused — and proves the clock still offers a figure, because none of
     * that wall-clock time is WORKED time.
     */
    public function test_a_long_pause_does_not_trip_the_runaway_threshold(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(20)]);

        $this->time->pauseRun($this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['paused_at' => now()->subHours(8)]);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));

        $this->assertFalse($payload['unattended']);
        $this->assertSame(20, $payload['proposed_minutes']);
        $this->assertTrue($payload['paused']);
    }

    public function test_pausing_nothing_says_so(): void
    {
        $this->expectException(TaskRuleViolation::class);
        $this->time->pauseRun($this->memberId);
    }

    public function test_resuming_nothing_says_so(): void
    {
        $this->expectException(TaskRuleViolation::class);
        $this->time->resumeRun($this->memberId);
    }

    /**
     * ⚠️ A SECOND PAUSE WOULD EITHER BANK THE SAME SPAN TWICE OR DO NOTHING
     * WHILE CLAIMING IT WORKED — {@see TaskRuleViolation::timerAlreadyPaused()}.
     */
    public function test_pausing_an_already_paused_clock_is_refused(): void
    {
        $this->time->startRun($this->task, $this->memberId);
        $this->time->pauseRun($this->memberId);

        $this->expectException(TaskRuleViolation::class);
        $this->time->pauseRun($this->memberId);
    }

    /**
     * ⚠️ THE OTHER HALF: A CLOCK THAT IS ALREADY RUNNING HAS NO PAUSE TO CLEAR.
     */
    public function test_resuming_a_clock_that_is_not_paused_is_refused(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $this->expectException(TaskRuleViolation::class);
        $this->time->resumeRun($this->memberId);
    }

    /**
     * ⚠️ UNLIKE {@see stopRun()} AND {@see discardRun()}, A PAUSE DOES NOT
     * OUTLIVE ACCESS — the docblock on {@see TaskTimeService::pauseRun()}
     * states why: pausing is not closing anything out, it is the reader
     * claiming they are still on this board, which losing the board makes
     * false. A reader taken off the space between starting and pausing their
     * own clock is refused exactly as {@see startRun()} would refuse them —
     * the clock is left running, not silently paused.
     */
    public function test_a_reader_taken_off_the_board_cannot_pause_their_own_run(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->delete();
        $this->access->flush();

        try {
            $this->time->pauseRun($this->memberId);
            $this->fail('A reader off the board paused a clock on it.');
        } catch (TaskAccessDenied $e) {
            $this->assertFalse($e->hadAnyRole);
        }

        $this->assertNotNull($this->time->openRun($this->memberId), 'the clock was left running, not silently paused');
    }

    /**
     * ⚠️ THE MIGRATION IS INVISIBLE TO A RUN THAT NEVER PAUSES. `accrued_seconds`
     * defaults to 0 and `paused_at` defaults to null on a freshly started row —
     * exactly the two facts that make the old `now() - started_at` arithmetic
     * and the new accrued-aware arithmetic agree.
     */
    public function test_a_run_with_no_pause_behaves_exactly_as_before(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $row = DB::table('time_runs')->where('user_id', $this->memberId)->first();
        $this->assertSame(0, (int) $row->accrued_seconds);
        $this->assertNull($row->paused_at);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(52)]);

        $payload = $this->time->runPayload($this->time->openRun($this->memberId));

        $this->assertFalse($payload['paused']);
        $this->assertFalse($payload['unattended']);
        $this->assertSame(52, $payload['proposed_minutes']);

        $entry = $this->time->stopRun($this->memberId, 52, '2026-08-14', null);
        $this->assertSame(52, (int) $entry->minutes);
    }

    // ------------------------------------------- the clock, said to a day

    /**
     * ⚠️ WHAT THE PLANNER HEAD, THE TODAY CARD AND THE EVENING'S DRAWER ALL
     * READ — phase T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. One shape:
     * `runPayload()`'s keys, plus the three a screen needs to draw a clock it
     * did not start on this page.
     */
    public function test_the_day_surfaces_are_handed_the_run_with_its_words(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subMinutes(80)]);

        $facts = $this->time->openRunFacts($this->memberId);

        $this->assertNotNull($facts);
        $this->assertSame((int) $this->task->id, $facts['task_id']);
        $this->assertSame('Run the workshop', $facts['title']);
        $this->assertSame(route('app.items.open', ['task' => (int) $this->task->id]), $facts['url']);
        $this->assertSame(80, $facts['elapsed_minutes']);
        // ⚠️ THROUGH DurationLabel RATHER THAN AS A LITERAL. The suite runs
        // under APP_LOCALE=it, where a minute is "min" — a hard-coded "1h 20m"
        // pins the English abbreviation and not the composition.
        $this->assertSame(DurationLabel::short(80), $facts['elapsed_said']);

        // ⚠️ AND WHETHER THE TWO VERBS MAY BE DRAWN AT ALL. The three timer
        // routes carry `module:module_tasks,edit`, so a surface that offered
        // stop and discard without the grant would draw two buttons whose every
        // answer is a 403 — `can_complete`'s own posture. Every admin in this
        // fixture holds it.
        $this->assertTrue($facts['can_stop']);

        // And every key runPayload() already published is still there, because
        // this IS that payload rather than a second one.
        foreach (['started_at', 'elapsed_seconds', 'unattended', 'proposed_minutes'] as $key) {
            $this->assertArrayHasKey($key, $facts, $key);
        }
    }

    /**
     * ⚠️ AND IT FOLLOWS THE GRANT RATHER THAN BEING TRUE BY HABIT.
     *
     * ⚠️ MEMBERSHIP, WHERE THIS USED TO REVOKE ONE MODULE PERMISSION. Sentient
     * OS could hold `module_tasks_view` and lose `module_tasks_edit` alone,
     * leaving a reader who could still see the module but press nothing in it —
     * exactly the case this test built. PiJu has no such half-state:
     * `App\Support\Directory::editorIds()` returns `viewerIds()` verbatim
     * ("reaching the product at all means you may edit what you have been
     * granted"), so the only way left to make `can_stop` false is to remove the
     * reader from the workspace outright. That still proves the thing this
     * test is about — `can_stop` following the grant rather than being true by
     * habit — because `task_id` survives the redaction regardless (see the
     * docblock on {@see \App\Services\TaskTimeService::openRunFacts()}), so the
     * assertions below never asked for anything that leaving takes with it.
     */
    public function test_the_run_says_when_its_verbs_would_only_be_refused(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        // The premise: before losing the org, the reader's own clock could be
        // stopped.
        $this->assertTrue($this->time->openRunFacts($this->memberId)['can_stop']);

        DB::table('tenant_users')->where('user_id', $this->memberId)->delete();
        $this->access->flush();

        $facts = $this->time->openRunFacts($this->memberId);

        $this->assertNotNull($facts);
        $this->assertFalse($facts['can_stop']);
        // The clock itself is untouched: this says nothing about whether the run
        // exists, only about whether this reader may press anything.
        $this->assertSame((int) $this->task->id, $facts['task_id']);
    }

    /** Nothing running is null, and it costs the one read openRun() makes. */
    public function test_no_clock_is_null_rather_than_an_empty_shape(): void
    {
        $this->assertNull($this->time->openRunFacts($this->memberId));
    }

    /**
     * ⚠️ A CLOCK OUTLIVES ACCESS, and the words must not. Somebody starts a
     * timer, is taken off the board, and the run is still theirs to stop — but
     * drawing the title then would publish the words of a task they may no
     * longer read. It degrades to the product's own redaction line, with no link
     * beside it, exactly as a block chip does.
     */
    public function test_a_run_on_a_task_the_reader_has_lost_says_so_rather_than_naming_it(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->delete();
        $this->access->flush();

        $facts = $this->time->openRunFacts($this->memberId);

        $this->assertNotNull($facts);
        $this->assertSame(__('app.time_block_task_unavailable'), $facts['title']);
        $this->assertNull($facts['url'], 'a task that cannot be read was offered a way in');
        // ⚠️ AND THE ID SURVIVES, unlike a block chip's. This is the reader's
        // own clock on a task they started themselves; the surfaces need it to
        // know which of today's blocks is running, and neither stop nor discard
        // takes an id at all.
        $this->assertSame((int) $this->task->id, $facts['task_id']);
    }

    /** A run under a minute reads "0m" rather than blank — a clock, not a chip. */
    public function test_a_clock_just_started_still_has_a_face(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $facts = $this->time->openRunFacts($this->memberId);

        $this->assertNotNull($facts);
        $this->assertSame(0, $facts['elapsed_minutes']);
        $this->assertSame('0' . __('app.duration_unit_minute'), $facts['elapsed_said']);
    }

    /**
     * ⚠️ HOW LONG IT HAS RUN IS NOT WHAT IT IS WORTH. Past
     * {@see TaskTimeService::RUNAWAY_HOURS} the clock proposes NOTHING for the
     * ledger — and still says what its own face reads, because that number
     * claims nothing.
     */
    public function test_an_overnight_clock_still_reads_its_own_face(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('time_runs')
            ->where('user_id', $this->memberId)
            ->update(['started_at' => now()->subHours(9)]);

        $facts = $this->time->openRunFacts($this->memberId);

        $this->assertNotNull($facts);
        $this->assertNull($facts['proposed_minutes']);
        $this->assertTrue($facts['unattended']);
        $this->assertSame(540, $facts['elapsed_minutes']);
    }

    /** An instance whose runs table is not there yet has no clock to draw. */
    public function test_a_missing_runs_table_draws_no_clock_on_any_day_surface(): void
    {
        $this->dropTableForTest('time_runs');

        $this->assertNull($this->time->openRunFacts($this->memberId));
    }

    // ------------------------------------------------- the day's actuals

    /**
     * ⚠️ ONE GROUPED READ, KEYED BY TASK. The evening's drawer measures a dozen
     * rows and states the day's total off this one map.
     */
    public function test_the_days_logged_minutes_come_back_per_task(): void
    {
        $other = Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Write the report',
            'priority' => 'medium',
            'position' => 0,
        ]);

        $this->time->log($this->task, $this->memberId, 40, '2026-08-14', null, $this->memberId);
        $this->time->log($this->task, $this->memberId, 20, '2026-08-14', null, $this->memberId);
        $this->time->log($other, $this->memberId, 15, '2026-08-14', null, $this->memberId);

        $logged = $this->time->loggedMinutesOn($this->memberId, '2026-08-14');

        $this->assertSame(60, $logged[(int) $this->task->id], 'two entries on one task are one figure');
        $this->assertSame(15, $logged[(int) $other->id]);
        $this->assertSame(75, array_sum($logged), 'the day s total is the whole map');
    }

    /**
     * ⚠️ THE DAY IS THE ENTRY'S OWN, and the comparison is a string window at
     * both ends. A bare `= day` matches a MySQL DATE column and misses SQLite's
     * text one, which is a test that is red while production is green.
     */
    public function test_another_day_is_not_counted(): void
    {
        $this->time->log($this->task, $this->memberId, 40, '2026-08-14', null, $this->memberId);
        $this->time->log($this->task, $this->memberId, 90, '2026-08-15', null, $this->memberId);

        $this->assertSame([(int) $this->task->id => 40], $this->time->loggedMinutesOn($this->memberId, '2026-08-14'));
        $this->assertSame([(int) $this->task->id => 90], $this->time->loggedMinutesOn($this->memberId, '2026-08-15'));
    }

    /** Somebody else's afternoon is not this reader's. */
    public function test_another_admins_minutes_are_not_counted(): void
    {
        $this->time->log($this->task, $this->managerId, 45, '2026-08-14', null, $this->managerId);

        $this->assertSame([], $this->time->loggedMinutesOn($this->memberId, '2026-08-14'));
        $this->assertSame(45, array_sum($this->time->loggedMinutesOn($this->managerId, '2026-08-14')));
    }

    /** A withdrawn claim stops counting — `withdraw()` is a soft delete. */
    public function test_a_withdrawn_entry_is_not_counted(): void
    {
        $entry = $this->time->log($this->task, $this->memberId, 45, '2026-08-14', null, $this->memberId);
        $this->time->withdraw($entry, $this->memberId);

        $this->assertSame([], $this->time->loggedMinutesOn($this->memberId, '2026-08-14'));
    }

    /** A day nobody timed is an empty map, never a row of noughts. */
    public function test_a_day_with_no_entries_is_empty(): void
    {
        $this->assertSame([], $this->time->loggedMinutesOn($this->memberId, '2026-08-14'));
    }

    /**
     * ⚠️ THE YOUNG-TABLE POSTURE, on a read the planner and the drawer both
     * make. An instance in a deploy's code-before-migrate window reckons an
     * empty day rather than losing the evening to a 500.
     */
    public function test_a_missing_entries_table_answers_nothing_logged(): void
    {
        $this->dropTableForTest('time_entries');

        $this->assertSame([], $this->time->loggedMinutesOn($this->memberId, '2026-08-14'));
    }

    // ------------------------------------------------- stopping on a block

    /**
     * ⚠️ THE PRESS SAYS WHICH PLANNED HOUR IT CAME OUT OF, and the entry keeps
     * it — phase T1's "stop writes the block's own linkage", which is what makes
     * per-block actuals possible later.
     */
    public function test_a_stop_can_name_the_block_it_came_out_of(): void
    {
        $blockId = $this->taskBlock($this->memberId, (int) $this->task->id);
        $this->time->startRun($this->task, $this->memberId);

        $entry = $this->time->stopRun($this->memberId, 30, '2026-08-14', null, $blockId);

        $this->assertSame($blockId, (int) $entry->block_id);
    }

    /** Absent is exactly what it always was: an entry with no plan behind it. */
    public function test_a_stop_that_names_no_block_is_unchanged(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $entry = $this->time->stopRun($this->memberId, 30, '2026-08-14', null);

        $this->assertNull($entry->block_id);
    }

    /** A nought is how a client says "no block", not an id to refuse. */
    public function test_a_nought_block_is_absence_rather_than_a_refusal(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $entry = $this->time->stopRun($this->memberId, 30, '2026-08-14', null, 0);

        $this->assertNull($entry->block_id);
    }

    /**
     * ⚠️ SOMEBODY ELSE'S MORNING IS A 404, AND THE CLOCK IS STILL RUNNING.
     * `log()` degrades a foreign block id to null because minutes have already
     * been typed by then; here nothing has been written and the run survives, so
     * refusing costs one press and never a number.
     */
    public function test_somebody_elses_block_is_refused_and_the_clock_survives(): void
    {
        $blockId = $this->taskBlock($this->managerId, (int) $this->task->id);
        $this->time->startRun($this->task, $this->memberId);

        try {
            $this->time->stopRun($this->memberId, 30, '2026-08-14', null, $blockId);
            $this->fail('a block belonging to somebody else was accepted');
        } catch (ModelNotFoundException $e) {
            // The family's answer for this table: a block that is not yours and
            // one that was never there are the same refusal.
        }

        $this->assertNotNull($this->time->openRun($this->memberId), 'the run was cleared by a refusal');
        $this->assertSame(0, DB::table('time_entries')->count(), 'a refused stop wrote an entry');
    }

    /**
     * ⚠️ AND THE BLOCK HAS TO BE ABOUT THE WORK THE CLOCK WAS ON — the half
     * `ownedBlockId()` cannot check. Attaching this afternoon to an hour set
     * aside for other work would be a per-block actual quietly about the wrong
     * thing, which is worse than no linkage at all.
     */
    public function test_an_own_block_on_other_work_is_refused(): void
    {
        $other = Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Something else',
            'priority' => 'medium',
            'position' => 0,
        ]);

        $blockId = $this->taskBlock($this->memberId, (int) $other->id);
        $this->time->startRun($this->task, $this->memberId);

        $this->expectException(ModelNotFoundException::class);
        $this->time->stopRun($this->memberId, 30, '2026-08-14', null, $blockId);
    }

    /** A bare block plans no work at all, so it can be nobody's linkage. */
    public function test_a_bare_block_is_refused(): void
    {
        $blockId = $this->block($this->memberId);
        $this->time->startRun($this->task, $this->memberId);

        $this->expectException(ModelNotFoundException::class);
        $this->time->stopRun($this->memberId, 30, '2026-08-14', null, $blockId);
    }

    /**
     * ⚠️ THE ONE CASE THAT DEGRADES INSTEAD. Inside a deploy's
     * code-before-migrate window the block table cannot be asked at all, so
     * there is no question to refuse — and a reader must not lose an afternoon
     * to a note about which morning it came from.
     */
    public function test_a_missing_blocks_table_stops_the_clock_without_the_linkage(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $this->dropTableForTest('time_blocks');

        $entry = $this->time->stopRun($this->memberId, 30, '2026-08-14', null, 4242);

        $this->assertSame(30, (int) $entry->minutes);
        $this->assertNull($this->time->openRun($this->memberId));
    }

    // ------------------------------------- the clock that outlives access

    /**
     * ⚠️ A CLOCK OUTLIVES ACCESS, AND NOW IT ACTUALLY DOES.
     * {@see TaskTimeService::openRunFacts()} has always said so in its docblock
     * — "somebody starts one, is taken off the board, and the run is still
     * theirs to stop" — and the redaction that promise justifies is pinned two
     * screens up. It was not true: `stopRun()` went through `log()`, whose first
     * assertion is `canViewTask()`, so the reader's own afternoon came back as
     * the 404 that means "no such space", the run stayed open for ever, and the
     * only way out was to throw the minutes away.
     *
     * ⚠️ THE MINUTES ARE THEIRS BY THEN. They were authorised when the clock
     * started and the work happened; losing a board grant at four o'clock does
     * not make the afternoon not have happened.
     */
    public function test_a_reader_taken_off_the_board_can_still_bank_their_own_run(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->delete();
        $this->access->flush();

        // The task really is out of sight now — this is the state the old path
        // turned into a 404.
        $this->assertNull(Task::visibleTo($this->memberId)->where('id', (int) $this->task->id)->first());

        $entry = $this->time->stopRun($this->memberId, 45, '2026-08-14', null);

        $this->assertSame(45, (int) $entry->minutes);
        $this->assertSame($this->memberId, (int) $entry->user_id);
        $this->assertSame((int) $this->task->id, (int) $entry->task_id);
        $this->assertNull($this->time->openRun($this->memberId), 'the clock was left running');
    }

    /**
     * ⚠️ AND THE ESCAPE HATCH STILL WORKS FROM THE SAME PLACE. Discard never
     * asked the board anything — it writes nothing — and this pins that the fix
     * above did not have to change it.
     */
    public function test_a_reader_taken_off_the_board_can_still_throw_the_clock_away(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->delete();
        $this->access->flush();

        $this->assertTrue($this->time->discardRun($this->memberId));
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ AND A BINNED TASK IS STILL A 404, which is a different question. Not
     * "may you" but "is there anywhere for this to land", and there the answer
     * really is no — the work was withdrawn. The reader throws the clock away
     * instead, which is what the sentence the endpoint now returns tells them.
     */
    public function test_a_run_on_a_soft_deleted_task_is_still_refused(): void
    {
        $this->time->startRun($this->task, $this->memberId);
        $this->task->delete();

        try {
            $this->time->stopRun($this->memberId, 45, '2026-08-14', null);
            $this->fail('a run on a binned task was banked');
        } catch (ModelNotFoundException $e) {
            // Expected: `findOrFail()` without `withTrashed()`.
        }

        $this->assertNotNull($this->time->openRun($this->memberId), 'the run was cleared by a refusal');
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ AND EVERY BOUND ON THE CLAIM ITSELF SURVIVES THE LOOSENED ACCESS. The
     * run authorises WHOSE minutes these are; it says nothing about whether the
     * figure is sound, and a stop is still refused for one past the ceiling —
     * with the run left where it was.
     */
    public function test_a_downgraded_reader_is_still_refused_an_impossible_figure(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->delete();
        $this->access->flush();

        try {
            $this->time->stopRun($this->memberId, 99999, '2026-08-14', null);
            $this->fail('an impossible figure was accepted');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertNotNull($this->time->openRun($this->memberId));
    }

    // ------------------------------------------- the clock a stop names

    /**
     * ⚠️ THE STALE TAB. One admin has at most one open run, so `started_at` is
     * that run's whole identity — and a tab left open on last Tuesday holds it
     * along with a figure computed from it. Without the cross-check the server
     * takes the figure and files it against whatever is running NOW: the wrong
     * task, the wrong length, and nothing on the row to say a substitution
     * happened.
     */
    public function test_a_stop_naming_another_clock_is_refused_and_writes_nothing(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        try {
            $this->time->stopRun(
                $this->memberId,
                30,
                '2026-08-14',
                null,
                null,
                // Tuesday's run, still held by a tab nobody closed.
                now()->subDays(2)->toIso8601String()
            );
            $this->fail('a stop naming a different clock was accepted');
        } catch (TaskRuleViolation $e) {
            $this->assertSame(__('app.run_stop_moved'), $e->getMessage());
        }

        $this->assertNotNull($this->time->openRun($this->memberId), 'the run was cleared by a refusal');
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ THE INSTANT, NOT THE SPELLING. The row holds a database datetime and
     * the payload publishes an ISO 8601 string with an offset on it; a string
     * comparison would refuse every honest stop in the application.
     */
    public function test_a_stop_naming_the_open_clock_is_accepted_however_it_is_spelt(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $said = $this->time->runPayload($this->time->openRun($this->memberId))['started_at'];

        $entry = $this->time->stopRun($this->memberId, 30, '2026-08-14', null, null, $said);

        $this->assertSame(30, (int) $entry->minutes);
        $this->assertNull($this->time->openRun($this->memberId));
    }

    /** Absent is accepted, which is what keeps Focus and every older caller working. */
    public function test_a_stop_that_names_no_clock_is_still_accepted(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        $this->assertSame(30, (int) $this->time->stopRun($this->memberId, 30, '2026-08-14', null)->minutes);
    }

    /**
     * ⚠️ AND A STRING NOBODY CAN PARSE IS A REFUSAL, never a 500. A caller that
     * cannot be understood has not proved which clock it meant, which is the
     * whole question being asked.
     */
    public function test_a_stop_naming_nonsense_is_refused_rather_than_fatal(): void
    {
        $this->time->startRun($this->task, $this->memberId);

        try {
            $this->time->stopRun($this->memberId, 30, '2026-08-14', null, null, 'some day');
            $this->fail('an unparseable start was accepted');
        } catch (TaskRuleViolation $e) {
            $this->assertSame(__('app.run_stop_moved'), $e->getMessage());
        }

        $this->assertNotNull($this->time->openRun($this->memberId));
    }

    // ------------------------------------------------------------ logging

    public function test_a_commenter_can_log_their_own_time(): void
    {
        $entry = $this->time->log($this->task, $this->memberId, 90, '2026-08-14', 'Facilitated', $this->memberId);

        $this->assertSame(90, (int) $entry->minutes);
        $this->assertSame($this->memberId, (int) $entry->user_id);
        $this->assertSame($this->memberId, (int) $entry->created_by);
    }

    public function test_a_stranger_cannot_log_against_a_space_they_cannot_see(): void
    {
        // ⚠️ hadAnyRole FALSE, which the controller turns into a 404. Anything
        // else about a space the caller cannot see confirms it exists.
        try {
            $this->time->log($this->task, $this->strangerId, 30, '2026-08-14', null, $this->strangerId);
            $this->fail('A stranger logged time against a space they cannot see.');
        } catch (TaskAccessDenied $e) {
            $this->assertFalse($e->hadAnyRole);
        }
    }

    public function test_a_viewer_is_told_which_right_is_missing_rather_than_404(): void
    {
        // ⚠️ THE OTHER HALF, and the one that was wrong: every refusal carried
        // hadAnyRole false, so a viewer with the drawer open was told the task
        // in front of them does not exist. They can plainly see the space —
        // the missing right is the commenter role, and saying so is the whole
        // difference between a 403 with a sentence and a bare 404.
        $viewerId = $this->admin('vera');
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => $viewerId,
            'role' => 'viewer',
        ]);
        $this->access->flush();

        try {
            $this->time->log($this->task, $viewerId, 30, '2026-08-14', null, $viewerId);
            $this->fail('A viewer logged time.');
        } catch (TaskAccessDenied $e) {
            $this->assertTrue($e->hadAnyRole, 'a viewer who can see the space was answered as if it did not exist');
        }
    }

    public function test_withdrawing_somebody_elses_entry_says_so_rather_than_404(): void
    {
        $theirs = $this->time->log($this->task, $this->managerId, 60, '2026-08-14', null, $this->managerId);

        try {
            $this->time->withdraw($theirs, $this->memberId);
            $this->fail('A commenter withdrew another person\'s entry.');
        } catch (TaskAccessDenied $e) {
            $this->assertTrue($e->hadAnyRole);
        }
    }

    public function test_the_drawer_and_the_server_agree_on_who_may_withdraw(): void
    {
        // ⚠️ THE PAYLOAD USED TO SAY `author || manager` WHILE THE SERVER ALSO
        // REQUIRED COMMENT RIGHTS. An author since narrowed to viewer was drawn
        // a Delete button the server then refused, so TaskController::show()
        // asks mayChange() rather than keeping a second copy of the rule.
        $entry = $this->time->log($this->task, $this->memberId, 60, '2026-08-14', null, $this->memberId);

        $this->assertTrue($this->time->mayChange($entry, $this->task, $this->memberId));

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->memberId)
            ->update(['role' => 'viewer']);
        $this->access->flush();

        $this->assertFalse(
            $this->time->mayChange($entry, $this->task, $this->memberId),
            'the author was still offered a delete the server would refuse'
        );

        // The manager may still withdraw it, which is what keeps a demoted
        // author's entries correctable at all.
        $this->assertTrue($this->time->mayChange($entry, $this->task, $this->managerId));
    }

    public function test_filing_for_somebody_else_is_a_managers_act(): void
    {
        // A commenter may not file for a colleague.
        try {
            $this->time->log($this->task, $this->managerId, 30, '2026-08-14', null, $this->memberId);
            $this->fail('A commenter filed time on somebody else\'s behalf.');
        } catch (TaskAccessDenied $e) {
            // Expected.
        }

        // The manager may — and both people are recorded, because whose hours
        // these are and who typed them in are different facts.
        $entry = $this->time->log($this->task, $this->memberId, 30, '2026-08-14', null, $this->managerId);

        $this->assertSame($this->memberId, (int) $entry->user_id);
        $this->assertSame($this->managerId, (int) $entry->created_by);
    }

    public function test_time_cannot_be_filed_for_somebody_who_cannot_see_the_task(): void
    {
        $this->expectException(\App\Services\AssigneeHasNoAccess::class);

        $this->time->log($this->task, $this->strangerId, 30, '2026-08-14', null, $this->managerId);
    }

    public function test_an_impossible_amount_is_refused_rather_than_clamped(): void
    {
        // ⚠️ Refused, not reduced to the ceiling. "800" typed for eight hours is
        // the error that silently doubles a grant claim, and a value quietly
        // capped is one nobody notices was wrong.
        foreach ([0, -30, TaskTimeService::MAX_MINUTES_PER_ENTRY + 1] as $bad) {
            try {
                $this->time->log($this->task, $this->memberId, $bad, '2026-08-14', null, $this->memberId);
                $this->fail("{$bad} minutes was accepted.");
            } catch (TaskRuleViolation $e) {
                // Expected.
            }
        }

        $this->assertSame(0, DB::table('time_entries')->count());
    }

    public function test_a_date_that_is_not_a_date_is_refused(): void
    {
        foreach (['14/08/2026', '2026-13-01', '2026-02-30', 'yesterday'] as $bad) {
            try {
                $this->time->log($this->task, $this->memberId, 30, $bad, null, $this->memberId);
                $this->fail("{$bad} was accepted as a date.");
            } catch (TaskRuleViolation $e) {
                // Expected.
            }
        }

        $this->assertSame(0, DB::table('time_entries')->count());
    }

    public function test_the_day_the_work_happened_is_kept_separate_from_when_it_was_typed(): void
    {
        // People log Friday's work on Monday, and a claim in the wrong week is
        // wrong in the way that matters for a grant.
        $entry = $this->time->log($this->task, $this->memberId, 60, '2026-08-14', null, $this->memberId);

        $this->assertSame('2026-08-14', $entry->entry_date->format('Y-m-d'));
        $this->assertNotSame('2026-08-14', $entry->created_at->format('Y-m-d'));
    }

    // ------------------------------------------------------- corrections

    public function test_only_the_author_or_a_manager_may_withdraw_an_entry(): void
    {
        $mine = $this->time->log($this->task, $this->memberId, 60, '2026-08-14', null, $this->memberId);
        $theirs = $this->time->log($this->task, $this->managerId, 60, '2026-08-14', null, $this->managerId);

        // A commenter cannot touch the manager's entry.
        try {
            $this->time->withdraw($theirs, $this->memberId);
            $this->fail('Somebody withdrew another person\'s time entry.');
        } catch (TaskAccessDenied $e) {
            // Expected.
        }

        // Their own, they may.
        $this->time->withdraw($mine, $this->memberId);

        // And the manager may withdraw anybody's.
        $this->time->withdraw($theirs, $this->managerId);

        $this->assertSame(0, $this->time->totalForTask((int) $this->task->id));
    }

    public function test_withdrawing_keeps_the_row_and_records_who(): void
    {
        // ⚠️ Soft, and the readers filter it from the first day. Time is a claim
        // about what somebody did, and a claim that vanishes with no record of
        // who withdrew it is the wrong shape for anything a funder may audit.
        $entry = $this->time->log($this->task, $this->memberId, 60, '2026-08-14', null, $this->memberId);

        $this->time->withdraw($entry, $this->managerId);

        $row = DB::table('time_entries')->where('id', $entry->id)->first();

        $this->assertNotNull($row, 'the entry was hard-deleted');
        $this->assertNotNull($row->deleted_at);
        $this->assertSame($this->managerId, (int) $row->deleted_by);
        $this->assertSame(0, $this->time->totalForTask((int) $this->task->id), 'a withdrawn entry still counted');
    }

    public function test_an_amendment_records_who_changed_it(): void
    {
        $entry = $this->time->log($this->task, $this->memberId, 60, '2026-08-14', null, $this->memberId);

        $this->time->amend($entry, 45, '2026-08-15', 'Shorter than I thought', $this->memberId);

        $fresh = TimeEntry::findOrFail($entry->id);

        $this->assertSame(45, (int) $fresh->minutes);
        $this->assertSame('2026-08-15', $fresh->entry_date->format('Y-m-d'));
        $this->assertSame($this->memberId, (int) $fresh->updated_by);
    }

    // ---------------------------------------------------------- roll-up

    // ------------------------------------------------------------ fixtures

    private function admin(string $username): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $username,
            'email' => $username . '@example.org',
            'full_name' => ucfirst($username),
            'password_hash' => '*',
            'is_superadmin' => 0,
            'is_active' => 1,
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    /**
     * One time block belonging to one admin.
     *
     * ⚠️ INSERTED RATHER THAN PLANNED THROUGH THE SERVICE. What is under test
     * here is what `TaskTimeService::log()` does with an id, and the row only
     * has to exist and have an owner — a bare block needs no task and no
     * visibility question, which keeps the fixture from depending on the block
     * service's own validation.
     *
     * @param int $adminId
     * @return int
     */
    /**
     * One block belonging to one admin, planning one task.
     *
     * ⚠️ THE TASK-BEARING SIBLING OF {@see block()}, and it is separate rather
     * than a nullable argument because the two prove opposite things: a bare
     * block is what {@see TaskTimeService::stopRun()} refuses to file a clock
     * against, and this is what it accepts. Inserted rather than planned through
     * the service for the reason `block()` gives — what is under test is what
     * the id does, not the block service's own validation.
     *
     * @param int $adminId
     * @param int $taskId
     * @return int
     */
    private function taskBlock(int $adminId, int $taskId): int
    {
        return (int) DB::table('time_blocks')->insertGetId([
            'user_id' => $adminId,
            'task_id' => $taskId,
            'title' => null,
            'block_date' => '2026-08-14',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function block(int $adminId): int
    {
        return (int) DB::table('time_blocks')->insertGetId([
            'user_id' => $adminId,
            'task_id' => null,
            'title' => 'Planned',
            'block_date' => '2026-08-14',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
