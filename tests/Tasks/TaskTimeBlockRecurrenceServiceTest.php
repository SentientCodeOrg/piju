<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\TimeBlock;
use App\Models\TimeBlockRecurrence;
use App\Services\ColumnPreference;
use App\Services\RecurrenceRule;
use App\Services\TaskAccessService;
use App\Services\TaskPurgeService;
use App\Services\TaskSavedViewService;
use App\Services\TaskTimeBlockRecurrenceService;
use App\Services\TaskTimeBlockService;
use App\Services\ViewPreference;
use App\Services\ViewState;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use InvalidArgumentException;
use Tests\TestCase;

/**
 * A block series — "Deep work, weekdays 9–11".
 *
 * See dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md, phase A1.
 * Most of what is worth pinning here is about what must NOT happen:
 *
 *  - a deleted occurrence must stay deleted, with no tombstone table anywhere;
 *  - a run that was missed must SKIP the mornings it missed, never back-fill
 *    them;
 *  - an occurrence somebody moved or resized must survive a rule edit and a
 *    series delete, while a ticked one must not detach;
 *  - a rule edit must not rewrite the past;
 *  - the walk must not RE-PHASE the series, which is the one thing a watermark
 *    start would silently do every night.
 *
 * ⚠️ THE CLOCK IS ALWAYS PASSED IN. `materialize()` and `spawnDue()` both take
 * a `Y-m-d`, so a fortnight-ahead horizon is testable without waiting a
 * fortnight — and `Carbon::setTestNow()` below pins the two paths that read
 * `Carbon::today()` for themselves.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskTimeBlockRecurrenceServiceTest.php
 */
final class TaskTimeBlockRecurrenceServiceTest extends TestCase
{
    // For dropTableForTest(), which this file uses to arrange the
    // mid-migration windows its guards are written for.
    use \Tests\Concerns\BuildsTaskSchema;

    /** The day every test pretends it is. A Monday, so weekday maths reads. */
    private const TODAY = '2026-09-07';

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // The table this whole file is about.
        '2026_08_28_150000_create_task_time_block_recurrences_table',
        // ⚠️ AND THE COLUMN THAT ATTACHES AN OCCURRENCE TO IT. Its migration
        // guards on `task_time_blocks` existing, so the order here is
        // load-bearing rather than tidy — and without it every test below would
        // pass vacuously against a table that cannot hold a series at all.
        '2026_08_28_150500_add_recurrence_id_to_task_time_blocks',
        // ⚠️ A NO-OP HERE, AND LISTED ANYWAY. Phase A3's third migration exists
        // for the instances that ran 150500 BEFORE `detached` was edited into
        // it; on a database built from scratch — this one, and every new
        // instance — 150500 has already added the column and this file must
        // notice and do nothing. Running it in the fixture is what proves that,
        // and the schema below would fail loudly if it ever added the column
        // twice.
        '2026_08_28_150600_add_detached_to_task_time_blocks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskTimeBlockService $blocks;
    private TaskTimeBlockRecurrenceService $series;

    private int $ownerId = 0;
    private int $otherId = 0;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $visibleTaskId = 0;
    private int $invisibleTaskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Carbon::setTestNow(Carbon::parse(self::TODAY . ' 09:00:00'));

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->blocks = new TaskTimeBlockService();
        $this->series = new TaskTimeBlockRecurrenceService($this->blocks);

        $this->ownerId = $this->admin('owner');
        $this->otherId = $this->admin('other');

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);
        // ⚠️ NO MEMBERSHIP FOR $ownerId HERE — the fixture the unreachable-task
        // tests exist for, the shape TaskTimeBlockServiceTest uses.
        $this->otherSpaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Somewhere else',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => $this->ownerId, 'role' => 'owner'],
        ]);

        $this->access->flush();

        $this->visibleTaskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Visible task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $this->invisibleTaskId = (int) Task::create([
            'space_id' => $this->otherSpaceId,
            'title' => 'Hidden task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    // ------------------------------------------------- createFromBlock()

    /**
     * ⚠️ THE BLOCK IS THE TEMPLATE. Its task-or-title, start time and length
     * are COPIED, and the endpoint accepts none of them — so a reader cannot
     * repeat one morning as a different morning.
     */
    public function test_a_series_copies_the_block_it_was_cut_from(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY, 'start_time' => '09:00']);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->assertSame($this->ownerId, (int) $rule->user_id);
        $this->assertNull($rule->task_id);
        $this->assertSame('Deep work', $rule->title);
        $this->assertSame('09:00:00', (string) $rule->start_time);
        $this->assertSame(60, (int) $rule->duration_minutes);
        $this->assertSame('daily', $rule->frequency);
        $this->assertSame(1, (int) $rule->interval);
        $this->assertNull($rule->weekdays);
        $this->assertSame(self::TODAY, $rule->anchor_date->format('Y-m-d'), 'the anchor is the block s own date');
        $this->assertNull($rule->ends_on);
    }

    /**
     * ⚠️ THE XOR TRAVELS WITH THE TEMPLATE. A task block yields a rule naming
     * the task and storing no title of its own, exactly as the block does.
     */
    public function test_a_task_series_carries_the_task_and_no_title(): void
    {
        $block = $this->block(['task_id' => $this->visibleTaskId, 'block_date' => self::TODAY]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);

        $this->assertSame($this->visibleTaskId, (int) $rule->task_id);
        $this->assertNull($rule->title, 'a task series stores no title of its own');
    }

    public function test_the_source_block_becomes_the_series_first_attached_occurrence(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->assertSame(
            (int) $rule->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
    }

    /**
     * ⚠️ MATERIALISED IMMEDIATELY, so the reader sees the fortnight the moment
     * they ask for it rather than tomorrow at 05:45. Daily from today, horizon
     * 14: today is the source block, and the fourteen days after it are new.
     */
    public function test_a_daily_series_fills_the_horizon_at_once(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $dates = $this->occurrenceDates((int) $rule->id);

        $this->assertCount(15, $dates, 'the source block plus fourteen days of horizon');
        $this->assertSame(self::TODAY, $dates[0]);
        $this->assertSame('2026-09-21', end($dates));
        $this->assertSame(
            '2026-09-21',
            $rule->fresh()->spawned_until->format('Y-m-d'),
            'the watermark is the horizon, not the last date written'
        );
    }

    /**
     * ⚠️ THE WEEKDAY LIST IS MEMORYLESS AND THE HORIZON IS NOT A WEEK. Two
     * working weeks of Mondays-and-Thursdays from a Monday: Thu 10, Mon 14,
     * Thu 17, Mon 21 — plus the source Monday itself.
     */
    public function test_a_weekly_series_with_weekdays_fills_only_those_days(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'weekly',
            'weekdays' => '1,4',
        ]);

        $this->assertSame(
            ['2026-09-07', '2026-09-10', '2026-09-14', '2026-09-17', '2026-09-21'],
            $this->occurrenceDates((int) $rule->id)
        );
    }

    /**
     * ⚠️ EVERY OCCURRENCE IS AN ORDINARY BLOCK ROW, which is the decision the
     * whole feature rests on: seven readers — the agenda, the Today card, the
     * planner's capacity line, Stats, the feed — go on reading what they read
     * before, and nothing merges phantoms.
     */
    public function test_an_occurrence_is_an_ordinary_block_carrying_the_template(): void
    {
        $block = $this->block([
            'title' => 'Deep work',
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 120,
        ]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $tomorrow = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-08')
            ->firstOrFail();

        $this->assertSame($this->ownerId, (int) $tomorrow->user_id);
        $this->assertSame('Deep work', $tomorrow->title);
        $this->assertSame('09:00:00', (string) $tomorrow->start_time);
        $this->assertSame(120, (int) $tomorrow->duration_minutes);
        $this->assertNull($tomorrow->completed_at);
    }

    /**
     * ⚠️ A SERIES CUT FROM A FUTURE BLOCK PROJECTS FROM THAT BLOCK, not from
     * today — which is what `anchor_date` being the block's own date buys.
     */
    public function test_a_series_cut_from_a_future_block_starts_there(): void
    {
        $block = $this->block(['title' => 'Retro', 'block_date' => '2026-09-11']);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);

        $this->assertSame(['2026-09-11', '2026-09-18'], $this->occurrenceDates((int) $rule->id));
    }

    public function test_a_block_that_already_repeats_refuses_a_second_series(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_already'));

        $this->series->createFromBlock($this->ownerId, (int) $block->fresh()->id, ['frequency' => 'weekly']);
    }

    /**
     * ⚠️ 404, NEVER 403 — a rule cut from somebody else's block must fail
     * exactly like one cut from a block that never existed.
     */
    public function test_cutting_a_series_from_another_admins_block_is_a_model_not_found(): void
    {
        $block = $this->block(['title' => 'Not yours', 'block_date' => self::TODAY]);

        $this->expectException(ModelNotFoundException::class);

        $this->series->createFromBlock($this->otherId, (int) $block->id, ['frequency' => 'daily']);
    }

    // ------------------------------------------------------- validation

    public function test_an_unknown_frequency_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);

        $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'fortnightly']);
    }

    public function test_a_missing_frequency_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);

        $this->series->createFromBlock($this->ownerId, (int) $block->id, []);
    }

    /**
     * ⚠️ THE SHAPE REFUSES, THE RANGE CLAMPS — the one place this service parts
     * from the product's "validation never rewrites" rule, and it does so because
     * `RecurrenceRule::next()` clamps the identical field before it does any
     * arithmetic. Refusing 400 here would refuse a number the arithmetic
     * already has an answer for.
     */
    public function test_an_out_of_range_interval_is_clamped_and_a_non_number_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'interval' => 4000,
        ]);

        $this->assertSame(RecurrenceRule::MAX_INTERVAL, (int) $rule->interval);

        $second = $this->block(['title' => 'Other', 'block_date' => self::TODAY, 'start_time' => '14:00']);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_interval'));

        $this->series->createFromBlock($this->ownerId, (int) $second->id, [
            'frequency' => 'daily',
            'interval' => 'lots',
        ]);
    }

    public function test_a_malformed_weekday_list_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_weekdays'));

        $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'weekly',
            'weekdays' => '1,4,',
        ]);
    }

    /**
     * ⚠️ REFUSED RATHER THAN DROPPED. `RecurrenceRule::next()` ignores the list
     * for a monthly rule, so storing it would leave a rule looking like it meant
     * something and would draw the picker a contradiction nobody typed.
     */
    public function test_weekdays_on_a_non_weekly_frequency_are_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_weekdays_weekly'));

        $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'monthly',
            'weekdays' => '1,4',
        ]);
    }

    public function test_a_malformed_end_date_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_ends_on'));

        // Parses in PHP and comes back as 2 March — the round-trip check is
        // what catches it.
        $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'ends_on' => '2026-02-30',
        ]);
    }

    public function test_an_end_date_that_is_not_after_today_is_refused(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage(__('app.time_block_recur_err_ends_past'));

        $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'ends_on' => self::TODAY,
        ]);
    }

    public function test_an_end_date_stops_the_walk(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'ends_on' => '2026-09-10',
        ]);

        $this->assertSame(
            ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10'],
            $this->occurrenceDates((int) $rule->id)
        );
    }

    // ------------------------------------------------ the watermark

    /**
     * ⚠️ THE ONE FACT THE WHOLE MECHANISM RESTS ON. Remove next Thursday's
     * morning and it stays removed: the spawner never re-walks a date at or
     * below the watermark, so no tombstone table is needed anywhere.
     */
    public function test_a_deleted_occurrence_is_not_written_again(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $victim = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-10')
            ->firstOrFail();

        $this->blocks->delete($this->ownerId, (int) $victim->id);

        // A run the next day, then a run a week later.
        $this->series->materialize($rule->fresh(), '2026-09-08');
        $this->series->materialize($rule->fresh(), '2026-09-14');

        $this->assertNotContains('2026-09-10', $this->occurrenceDates((int) $rule->id));
    }

    /**
     * ⚠️ NO RE-WALK BELOW THE WATERMARK, and no duplicates above it either. A
     * second run on the same day must create nothing at all.
     */
    public function test_running_twice_on_one_day_creates_nothing_the_second_time(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $before = $this->occurrenceDates((int) $rule->id);

        $this->assertSame(0, $this->series->materialize($rule->fresh(), self::TODAY));
        $this->assertSame($before, $this->occurrenceDates((int) $rule->id));
    }

    /**
     * ⚠️ SKIPPED, NOT BACK-FILLED. A scheduler down for a week resumes from
     * today: the mornings it missed are over, and writing them would put a plan
     * in the past nobody can act on. `today` joining the watermark in the
     * window's lower bound is the whole of it.
     */
    public function test_a_missed_week_skips_rather_than_back_fills(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        // Pretend nothing ran for a fortnight beyond the horizon.
        DB::table('time_block_recurrences')->where('id', $rule->id)->update([
            'spawned_until' => '2026-09-21',
        ]);
        DB::table('time_blocks')->where('recurrence_id', $rule->id)->delete();

        $this->series->materialize($rule->fresh(), '2026-10-05');

        $dates = $this->occurrenceDates((int) $rule->id);

        $this->assertSame('2026-10-06', $dates[0], 'nothing before the day the run happened');
        $this->assertSame('2026-10-19', end($dates));
    }

    /**
     * ⚠️ THE WALK STARTS AT THE ANCHOR, EVERY TIME, AND THIS IS THE TEST THAT
     * SAYS WHY. Walking from the watermark — the design doc's first sketch —
     * re-phases the series on every run: this rule's watermark after the first
     * pass is a Monday two weeks out, and stepping a week from THERE would put
     * every later occurrence on a Monday. `RecurrenceRule::next()` is
     * phase-dependent for every frequency except weekly-with-weekdays, so the
     * anchor is the only stable start.
     */
    public function test_a_weekly_series_keeps_its_weekday_across_runs(): void
    {
        // A Wednesday, deliberately not the day the runs happen on.
        $block = $this->block(['title' => 'Deep work', 'block_date' => '2026-09-09']);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);

        foreach (['2026-09-08', '2026-09-14', '2026-09-21', '2026-10-01'] as $day) {
            $this->series->materialize($rule->fresh(), $day);
        }

        foreach ($this->occurrenceDates((int) $rule->id) as $date) {
            $this->assertSame(
                3,
                (int) Carbon::parse($date)->isoWeekday(),
                "every occurrence must stay on a Wednesday; {$date} did not"
            );
        }
    }

    /**
     * ⚠️ THE SAME PROOF FOR AN INTERVAL. "Every third day" from the 7th is the
     * 10th, 13th, 16th… — a walk from the watermark would land on whatever the
     * horizon happened to be, modulo three.
     */
    public function test_an_interval_series_keeps_its_phase_across_runs(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'interval' => 3,
        ]);

        $this->series->materialize($rule->fresh(), '2026-09-15');

        foreach ($this->occurrenceDates((int) $rule->id) as $date) {
            $this->assertSame(
                0,
                Carbon::parse(self::TODAY)->diffInDays(Carbon::parse($date)) % 3,
                "every occurrence must sit on the anchor's own three-day grid; {$date} did not"
            );
        }
    }

    /**
     * ⚠️ THE UNIQUE IS A BELT FOR A CRASHED RUN. A hand-made row occupying a
     * date this series would fill is refused by `(recurrence_id, block_date)`,
     * the date is SKIPPED, and the rest of the fortnight still lands.
     */
    public function test_a_unique_collision_skips_the_date_and_not_the_series(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        // Wind the watermark back so the run re-walks dates it already wrote.
        DB::table('time_block_recurrences')->where('id', $rule->id)->update([
            'spawned_until' => null,
        ]);

        $created = $this->series->materialize($rule->fresh(), self::TODAY);

        $this->assertSame(0, $created, 'every date is already taken, and none of them is a failure');
        $this->assertCount(15, $this->occurrenceDates((int) $rule->id));
    }

    // -------------------------------------------------------- update()

    /**
     * ⚠️ THE PAST KEEPS THE OLD SHAPE, THE FUTURE TAKES THE NEW ONE — and
     * TODAY counts as the past, because today's hour may already be half spent.
     * The reader edits a rule at noon; the block they are sitting in does not
     * vanish underneath them.
     */
    public function test_an_edit_deletes_the_future_and_keeps_today_and_before(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        // A morning of this series that already happened. Written through the
        // spawner's own writer, which is the only way a past occurrence is ever
        // made — the fill window never reaches backwards.
        $this->blocks->createForRecurrence($this->ownerId, (int) $rule->id, [
            'title' => 'Deep work',
            'block_date' => '2026-09-01',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->series->update($this->ownerId, (int) $rule->id, ['frequency' => 'weekly']);

        $dates = $this->occurrenceDates((int) $rule->id);

        $this->assertContains('2026-09-01', $dates, 'a morning that already happened is never rewritten');
        $this->assertContains(self::TODAY, $dates, 'today survives an edit');
        $this->assertNotContains('2026-09-08', $dates, 'tomorrow was daily and is gone');
        // Weekly from a Monday anchor, so the new rule draws Mondays.
        $this->assertContains('2026-09-14', $dates, 'and the new rule drew its own');
        $this->assertContains('2026-09-21', $dates);
    }

    /**
     * ⚠️ THE FILL WINDOW EXCLUDES TODAY, so a series cut from a block that has
     * already gone past never back-fills a morning onto the day it was cut.
     * `max(spawned_until, today)` is the lower bound and it is EXCLUSIVE — the
     * same no-backfill posture that makes a missed week resume rather than
     * catch up, said about the smallest possible gap.
     */
    public function test_a_series_cut_from_a_past_block_does_not_draw_one_for_today(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => '2026-09-01']);

        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $dates = $this->occurrenceDates((int) $rule->id);

        $this->assertSame('2026-09-01', $dates[0], 'the source block, and nothing between it and tomorrow');
        $this->assertNotContains(self::TODAY, $dates);
        $this->assertSame('2026-09-08', $dates[1]);
    }

    public function test_an_edit_resets_the_watermark_and_re_materialises_at_once(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $updated = $this->series->update($this->ownerId, (int) $rule->id, [
            'frequency' => 'daily',
            'interval' => 7,
        ]);

        $this->assertSame(7, (int) $updated->interval);
        $this->assertSame('2026-09-21', $updated->spawned_until->format('Y-m-d'));
        $this->assertSame(
            [self::TODAY, '2026-09-14', '2026-09-21'],
            $this->occurrenceDates((int) $rule->id)
        );
    }

    /**
     * ⚠️ SOMEBODY TOUCHED IT ON PURPOSE. A block moved out of the series'
     * hour is a hand-placed block from that moment on, and a rule edit must not
     * reach it.
     *
     * ⚠️ AND THE EDIT HERE LANDS *INSIDE* THE HORIZON, which is the whole
     * difference from the version this replaces. That one reshaped 9 September
     * and then changed the rule to MONTHLY — whose next occurrence from a
     * 7 September anchor is 7 October, a fortnight outside the fill window — so
     * nothing was re-materialised at all and the test passed whatever the
     * service did about detached rows. It was green while the duplicate below
     * was real.
     */
    public function test_an_edit_spares_a_detached_occurrence(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $moved = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-09')
            ->firstOrFail();

        // Inside one day: the block keeps its date and so goes on holding it.
        $this->blocks->move($this->ownerId, (int) $moved->id, '2026-09-09', '15:00');

        // Every other day, and 9 September is one of them.
        $this->series->update($this->ownerId, (int) $rule->id, ['frequency' => 'daily', 'interval' => 2]);

        $survivor = TimeBlock::query()->find((int) $moved->id);

        $this->assertNotNull($survivor, 'a detached block survives its old rule s edit');
        $this->assertSame('15:00:00', (string) $survivor->start_time);
    }

    /**
     * ⚠️ THE DUPLICATE THAT NOTHING WAS STOPPING, and the reason `detached`
     * exists as a column at all.
     *
     * Detaching used to NULL `recurrence_id`, which is half of
     * `uniq_task_time_blocks_recurrence_date` — so the reshaped block stopped
     * holding its own date, and the very next rule edit re-materialised that
     * date and left the reader with two blocks on it: their own 15:00 one, and a
     * fresh 09:00 one on top. Nothing on any screen would have explained it.
     *
     * Exactly one block on that date, and it is the reader's.
     */
    public function test_a_reshaped_occurrence_is_not_doubled_by_a_rule_edit(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $moved = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-09')
            ->firstOrFail();

        $this->blocks->move($this->ownerId, (int) $moved->id, '2026-09-09', '15:00');

        // Still lands on 9 September — every second day from the 7th.
        $this->series->update($this->ownerId, (int) $rule->id, ['frequency' => 'daily', 'interval' => 2]);

        $onThatDay = TimeBlock::query()
            ->where('user_id', $this->ownerId)
            ->where('block_date', '2026-09-09')
            ->get();

        $this->assertCount(1, $onThatDay, 'the rule redrew a date the reader was already holding');
        $this->assertSame((int) $moved->id, (int) $onThatDay->first()->id);
        $this->assertSame('15:00:00', (string) $onThatDay->first()->start_time);
    }

    /**
     * ⚠️ A RESIZE IS THE SAME STORY WITH NO DATE CHANGE AT ALL, which is the
     * cleanest form of it: the row never leaves its slot, so the re-materialise
     * is refused by the index rather than by any reasoning in PHP.
     */
    public function test_a_resized_occurrence_is_not_doubled_by_a_rule_edit(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $resized = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-11')
            ->firstOrFail();

        $this->blocks->resize($this->ownerId, (int) $resized->id, 30);

        $this->series->update($this->ownerId, (int) $rule->id, ['frequency' => 'daily', 'interval' => 2]);

        $onThatDay = TimeBlock::query()
            ->where('user_id', $this->ownerId)
            ->where('block_date', '2026-09-11')
            ->get();

        $this->assertCount(1, $onThatDay);
        $this->assertSame(30, (int) $onThatDay->first()->duration_minutes);
    }

    /**
     * ⚠️ AND THE ONE CASE THAT *DOES* GET REDRAWN, said out loud because it is a
     * deliberate cost rather than an oversight. A move to ANOTHER DAY leaves the
     * series' namespace outright — the row is not holding its old date any more,
     * and the date it lands on may already carry this rule's own occurrence,
     * whose `(recurrence_id, block_date)` it would collide with on the way in.
     * So the vacated date is free, and a later rule edit fills it: the reader
     * moved their morning, and the rule still says mornings.
     */
    public function test_a_cross_day_move_leaves_the_series_and_its_old_date_is_redrawn(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'interval' => 2,
        ]);

        $moved = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-09')
            ->firstOrFail();

        // 10 September is not in this series at all, so nothing is there to
        // collide with.
        $this->blocks->move($this->ownerId, (int) $moved->id, '2026-09-10', '15:00');

        $after = TimeBlock::query()->find((int) $moved->id);

        $this->assertNull(
            $after->getAttributes()['recurrence_id'],
            'a block that left its date left the series namespace with it'
        );
        $this->assertTrue((bool) $after->detached);

        $this->series->update($this->ownerId, (int) $rule->id, ['frequency' => 'daily', 'interval' => 2]);

        $this->assertSame(
            1,
            TimeBlock::query()
                ->where('user_id', $this->ownerId)
                ->where('block_date', '2026-09-09')
                ->where('recurrence_id', (int) $rule->id)
                ->count(),
            'the vacated date is the series to redraw again'
        );
        $this->assertNotNull(TimeBlock::query()->find((int) $moved->id), 'and the moved block is still there');
    }

    public function test_editing_another_admins_rule_is_a_model_not_found(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->expectException(ModelNotFoundException::class);

        $this->series->update($this->otherId, (int) $rule->id, ['frequency' => 'weekly']);
    }

    // --------------------------------------------------- deleteSeries()

    /**
     * ⚠️ PAST ROWS STAY — they are the record of time that was set aside, and a
     * planner whose history rewrote itself when somebody dropped a habit would
     * shrink the Stats panel's bars retroactively.
     */
    public function test_stopping_a_series_keeps_the_past_and_takes_the_future(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->createForRecurrence($this->ownerId, (int) $rule->id, [
            'title' => 'Deep work',
            'block_date' => '2026-09-01',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->series->deleteSeries($this->ownerId, (int) $rule->id);

        $this->assertSame(0, DB::table('time_block_recurrences')->where('id', $rule->id)->count());

        $left = DB::table('time_blocks')
            ->where('user_id', $this->ownerId)
            ->orderBy('block_date')
            ->pluck('block_date')
            ->map(static fn ($d): string => substr((string) $d, 0, 10))
            ->all();

        $this->assertContains('2026-09-01', $left);
        $this->assertContains(self::TODAY, $left, 'today is not the future');
        $this->assertNotContains('2026-09-08', $left);
    }

    public function test_stopping_a_series_spares_a_detached_occurrence(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $resized = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-12')
            ->firstOrFail();

        $this->blocks->resize($this->ownerId, (int) $resized->id, 30);

        $this->assertSame(
            1,
            (int) DB::table('time_blocks')->where('id', $resized->id)->value('detached'),
            'the fixture only means anything if the resize really detached it'
        );

        $this->series->deleteSeries($this->ownerId, (int) $rule->id);

        $this->assertNotNull(TimeBlock::query()->find((int) $resized->id));
    }

    /**
     * The HEAD edge detaches exactly as the foot does, and keeps its slot.
     *
     * ⚠️ THE PAIRING IS WHAT MATTERS, and nothing was asserting it. A head
     * resize moves the START and the length together, which is the one resize
     * that looks like a move — so the row must come back `detached` (the series
     * may no longer redraw it) while KEEPING its `recurrence_id` (it goes on
     * holding its own date's slot, or the next rule edit materialises a second
     * block on top of the reader's reshaped one). {@see
     * TaskTimeBlockService::detachFromSeries()} nulls the id only for a move
     * that changed the DAY, and a head resize never changes the day.
     *
     * Without this, a later change that branched detachFromSeries() on whether
     * the START moved — the way move() already branches on whether the day did
     * — would pass every other test in this file.
     */
    public function test_a_head_resize_detaches_the_occurrence_and_keeps_its_slot(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $occurrence = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-12')
            ->firstOrFail();

        $was = (string) $occurrence->start_time;

        // The head pulled back half an hour: the foot stands still, so the
        // start goes earlier and the length grows by the same amount.
        $resized = $this->blocks->resize(
            $this->ownerId,
            (int) $occurrence->id,
            (int) $occurrence->duration_minutes + 30,
            '08:00'
        );

        $this->assertNotSame($was, (string) $resized->start_time, 'the fixture never moved the head');
        $this->assertSame('08:00:00', (string) $resized->start_time);

        $row = DB::table('time_blocks')->where('id', $occurrence->id)->first();

        $this->assertSame(1, (int) $row->detached);
        $this->assertSame(
            (int) $rule->id,
            (int) $row->recurrence_id,
            'a head resize stays on its own date, so it goes on holding that date s slot'
        );
        $this->assertSame('2026-09-12', $row->block_date);
    }

    public function test_stopping_another_admins_series_is_a_model_not_found(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->expectException(ModelNotFoundException::class);

        $this->series->deleteSeries($this->otherId, (int) $rule->id);
    }

    /**
     * ⚠️ NOTHING THE STOP LEAVES BEHIND GOES ON NAMING THE RULE. Which rows
     * survive was decided in A1 (the past, today's, and anything reshaped);
     * that they survive still CARRYING a rule id nothing can read was decided by
     * nobody, and it cost three things at once — `/repeat` on such a row refused
     * with "this already repeats" about a series the reader had just stopped,
     * {@see TimeBlockReader::rulesBehind()} read the whole rule list for a day
     * with no series left on it, and the row held a UNIQUE slot for a rule that
     * can never redraw. A kept block is a hand-made block from that moment on.
     */
    public function test_stopping_a_series_releases_every_row_it_leaves_behind(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        // The past.
        $past = $this->blocks->createForRecurrence($this->ownerId, (int) $rule->id, [
            'title' => 'Deep work',
            'block_date' => '2026-09-01',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        // And one somebody reshaped, which the stop also spares.
        $resized = TimeBlock::query()
            ->where('recurrence_id', (int) $rule->id)
            ->where('block_date', '2026-09-12')
            ->firstOrFail();
        $this->blocks->resize($this->ownerId, (int) $resized->id, 30);

        $this->series->deleteSeries($this->ownerId, (int) $rule->id);

        foreach ([(int) $past->id, (int) $block->id, (int) $resized->id] as $id) {
            $row = DB::table('time_blocks')->where('id', $id)->first();

            $this->assertNotNull($row, 'the row was meant to survive the stop');
            $this->assertNull($row->recurrence_id, 'a kept row must not name a rule that is gone');
            $this->assertSame(0, (int) $row->detached, 'and "detached from nothing" is not a state');
        }

        $this->assertSame(
            0,
            DB::table('time_blocks')->where('recurrence_id', (int) $rule->id)->count()
        );
    }

    /**
     * ⚠️ THE SCENARIO A READER ACTUALLY WALKED INTO: repeat today's block on
     * weekdays, change your mind, stop it — and then find the block you kept
     * cannot be repeated again, because it is still carrying the stopped rule's
     * id and the endpoint reads that as "this already repeats". End to end, from
     * the two service calls the two menu rows make.
     */
    public function test_a_kept_block_can_be_repeated_again_after_the_series_is_stopped(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $first = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'weekly',
            'weekdays' => '1,2,3,4,5',
        ]);

        $this->series->deleteSeries($this->ownerId, (int) $first->id);

        $this->assertNotNull(
            TimeBlock::query()->find((int) $block->id),
            'today is not the future, so the block the rule was cut from stays'
        );

        $second = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'weekly',
            'weekdays' => '1,3',
        ]);

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame((int) $second->id, $this->series->attachedRuleIdOf(
            TimeBlock::query()->findOrFail((int) $block->id)
        ));
    }

    /**
     * ⚠️ AND THE NIGHTLY SWEEP RELEASES THEM TOO. `forgetRule()` is the 05:45
     * path — nobody is watching it — so a dangling id left there is one the
     * reader meets weeks later as a "Repeat…" that answers "this already
     * repeats" about a series they never stopped.
     */
    public function test_the_sweep_releases_the_rows_it_leaves_behind(): void
    {
        $block = $this->block([
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-09-01',
            'title' => null,
        ]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        Task::query()->whereKey($this->visibleTaskId)->delete();

        // ⚠️ TOMORROW, NOT TODAY. `createFromBlock()` materialised through
        // today + 14, so a run whose horizon is that same date does not see the
        // rule as behind it and never loads it at all.
        $this->series->spawnDue('2026-09-08');

        $this->assertSame(0, DB::table('time_block_recurrences')->where('id', $rule->id)->count());

        $row = DB::table('time_blocks')->where('id', $block->id)->first();

        $this->assertNotNull($row, 'a past occurrence is the record of time set aside');
        $this->assertNull($row->recurrence_id, 'and it must not name the rule the sweep deleted');
    }

    /**
     * ⚠️ A DELETE THAT FAILED FOR A REASON THAT IS NOT "THE COLUMNS ARE NOT
     * THERE YET" MUST TRAVEL. This used to `catch (Throwable)` and carry on, so
     * a deadlock, a lock-wait timeout or a dropped connection would have
     * committed a series delete whose occurrences survived it — a fortnight of
     * blocks naming a rule row that is gone, with no badge, no menu row and
     * nothing left able to sweep them. Exactly the orphan F4 fixed, re-made by
     * the handler that was meant to be careful.
     *
     * The trigger is the cheapest failure that is NOT the young-column window:
     * the columns are all there, and the DELETE is refused anyway.
     */
    public function test_a_failed_occurrence_delete_rolls_the_whole_stop_back(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $before = $this->countOccurrences((int) $rule->id);

        // ⚠️ POSTGRES'S TRIGGER, NOT SQLITE'S. This was
        // `BEGIN SELECT RAISE(ABORT, …); END`, which is SQLite's grammar and a
        // 42601 here — the suite has been PostgreSQL-only since `CREATE POLICY`
        // arrived. The point is unchanged: make the delete fail from underneath
        // the service, so a delete that THREW cannot be read as a delete that
        // found nothing.
        DB::statement(
            'CREATE OR REPLACE FUNCTION refuse_block_delete() RETURNS trigger AS $$'
            . " BEGIN RAISE EXCEPTION 'no deletes today'; END; $$ LANGUAGE plpgsql"
        );
        DB::statement(
            'CREATE TRIGGER refuse_block_delete BEFORE DELETE ON time_blocks'
            . ' FOR EACH ROW EXECUTE FUNCTION refuse_block_delete()'
        );

        try {
            $this->series->deleteSeries($this->ownerId, (int) $rule->id);
            $this->fail('a delete that failed must not be read as a delete that found nothing');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('no deletes today', $e->getMessage());
        } finally {
            DB::statement('DROP TRIGGER IF EXISTS refuse_block_delete ON time_blocks');
            DB::statement('DROP FUNCTION IF EXISTS refuse_block_delete()');
        }

        $this->assertSame(
            1,
            DB::table('time_block_recurrences')->where('id', $rule->id)->count(),
            'the rule must still be there for the reader to try again'
        );
        $this->assertSame($before, $this->countOccurrences((int) $rule->id), 'and so must its occurrences');
    }

    // --------------------------------------------------- detach on edit

    /**
     * ⚠️ IT KEEPS `recurrence_id` AND SETS `detached`, which is the opposite of
     * what this test used to assert. The id is what holds the row's slot in
     * `uniq_task_time_blocks_recurrence_date`; the boolean is what says the
     * series may no longer redraw, delete or badge it. Nulling the id freed the
     * slot, and see the duplicate test above for what that cost.
     */
    public function test_moving_an_occurrence_within_its_day_detaches_it_but_keeps_its_slot(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $moved = $this->blocks->move($this->ownerId, (int) $block->id, '2026-09-07', '11:00');

        $this->assertSame((int) $rule->id, (int) $moved->getAttributes()['recurrence_id']);
        $this->assertTrue((bool) $moved->detached);
        $this->assertSame(
            (int) $rule->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
        $this->assertSame(1, (int) DB::table('time_blocks')->where('id', $block->id)->value('detached'));
        // ⚠️ ATTACHED, not "naming the rule". The moved block still names it —
        // that is the slot it is holding — so the count that means "the series"
        // is the one that reads the boolean too.
        $this->assertSame(14, $this->countAttached((int) $rule->id), 'the rest of the series is untouched');
        $this->assertSame(15, $this->countOccurrences((int) $rule->id), 'and the reshaped one still holds its date');
    }

    public function test_resizing_an_occurrence_detaches_it_but_keeps_its_slot(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->resize($this->ownerId, (int) $block->id, 30);

        $this->assertSame(
            (int) $rule->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
        $this->assertSame(1, (int) DB::table('time_blocks')->where('id', $block->id)->value('detached'));
    }

    /**
     * ⚠️ A DETACHED BLOCK WHOSE OLD RULE IS STILL RUNNING IS REFUSED, and this
     * is F1's duplicate reached through a second door. The reshaped row is still
     * holding `(old rule, its date)` in the UNIQUE — that hold is the whole of
     * what stops the old rule redrawing this morning on top of it — and
     * attaching it to a NEW rule hands the slot straight back. A rule edit then
     * fills it: two blocks, one date, one time, nothing on screen to explain the
     * second.
     *
     * ⚠️ THIS TEST USED TO ASSERT THE OPPOSITE, on the argument that the ⋯
     * offers "Repeat…" here so the endpoint must take it. The offer is right and
     * the conclusion was not: what the reader is owed is a sentence naming the
     * conflict and the one act that clears it, not a duplicate they cannot
     * explain. Stopping the old series is that act — see the test below.
     */
    public function test_a_detached_block_of_a_live_series_refuses_a_second_rule(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $first = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->resize($this->ownerId, (int) $block->id, 30);

        try {
            $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);
            $this->fail('a block still holding a live rule s slot must not take a second one');
        } catch (InvalidArgumentException $e) {
            $this->assertSame(__('app.time_block_recur_err_detached_live'), $e->getMessage());
        }

        // ⚠️ AND THE REFUSAL LEFT THE SLOT WHERE IT WAS. The point of refusing
        // is that this row goes on holding its date against the old rule.
        $this->assertSame(
            (int) $first->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
        $this->assertSame(1, (int) DB::table('time_blocks')->where('id', $block->id)->value('detached'));
        $this->assertSame(1, DB::table('time_block_recurrences')->count(), 'no rule row was written');
    }

    /**
     * ⚠️ AND THE WAY OUT IS ONE ACT: stop the old series, then repeat the block.
     * Stopping releases every row it leaves behind — this one included — so the
     * refusal above is a door rather than a wall.
     */
    public function test_a_detached_block_may_be_repeated_once_its_old_series_has_stopped(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $first = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->resize($this->ownerId, (int) $block->id, 30);
        $this->series->deleteSeries($this->ownerId, (int) $first->id);

        $second = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            (int) $second->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
        $this->assertSame(
            0,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('detached'),
            'the block is an occurrence of its new series'
        );
    }

    /**
     * ⚠️ A DANGLING ID IS NOT A CONFLICT. A row naming a rule that no longer
     * exists — a hand-run DELETE, a restore from an older dump; nothing this
     * service does, since A3 — has nothing left to redraw its date, so the
     * refusal above must not fire for it. The old provenance is simply
     * overwritten.
     */
    public function test_a_block_naming_a_rule_that_is_gone_may_be_repeated(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $first = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->resize($this->ownerId, (int) $block->id, 30);

        // Behind the service's back, which is the only way this state is
        // reachable now.
        DB::table('time_block_recurrences')->where('id', $first->id)->delete();

        $second = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'weekly']);

        $this->assertSame(
            (int) $second->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
    }

    /**
     * ⚠️ `detached` QUALIFIES A `recurrence_id` AND MEANS NOTHING WITHOUT ONE.
     * Every move and resize used to set it, so an ordinary hand-made block came
     * back from a drag flagged as having been pulled out of a series it was
     * never in — a column wrong on most of the table, and invisibly so, because
     * every query that reads it leads with `recurrence_id`. The migration's own
     * comment claims every row starts at `0` because "a block nobody has ever
     * attached to a series has not been detached from one either"; this is what
     * keeps that true.
     */
    public function test_a_hand_made_block_is_never_flagged_as_detached(): void
    {
        $block = $this->block(['title' => 'Nobody repeats this', 'block_date' => self::TODAY]);

        $this->blocks->move($this->ownerId, (int) $block->id, '2026-09-09', '11:00');
        $this->blocks->resize($this->ownerId, (int) $block->id, 30);

        $row = DB::table('time_blocks')->where('id', $block->id)->first();

        $this->assertNull($row->recurrence_id);
        $this->assertSame(0, (int) $row->detached, 'a block that was never in a series has not left one');
    }

    /**
     * ⚠️ DONE IS DONE *WITHIN* THE SERIES. If completing detached, a reader who
     * ticked every morning would end the week with a series claiming none of
     * them — and a series delete would then spare every block it ever made.
     */
    public function test_completing_an_occurrence_does_not_detach_it(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->blocks->complete($this->ownerId, (int) $block->id, true);

        $this->assertSame(
            (int) $rule->id,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('recurrence_id')
        );
        $this->assertSame(
            0,
            (int) DB::table('time_blocks')->where('id', $block->id)->value('detached'),
            'ticking a morning does not hand it back to the reader'
        );
    }

    // --------------------------------------------------------- spawnDue()

    public function test_spawn_due_fills_the_rules_that_are_behind_and_leaves_the_rest(): void
    {
        $behind = $this->block(['title' => 'Behind', 'block_date' => self::TODAY, 'start_time' => '09:00']);
        $ahead = $this->block(['title' => 'Ahead', 'block_date' => self::TODAY, 'start_time' => '14:00']);

        $behindRule = $this->series->createFromBlock($this->ownerId, (int) $behind->id, ['frequency' => 'daily']);
        $aheadRule = $this->series->createFromBlock($this->ownerId, (int) $ahead->id, ['frequency' => 'daily']);

        // Pretend the first rule's last run stopped three days short of the
        // horizon and the mornings past it were never written — a run that
        // crashed, or a rule saved while the queue was down.
        DB::table('time_block_recurrences')->where('id', $behindRule->id)->update([
            'spawned_until' => '2026-09-18',
        ]);
        DB::table('time_blocks')
            ->where('recurrence_id', $behindRule->id)
            ->where('block_date', '>', '2026-09-18')
            ->delete();

        $aheadBefore = $this->countOccurrences((int) $aheadRule->id);

        // ⚠️ THE SPY IS THE WATERMARK, NOT THE OCCURRENCE COUNT. A rule that IS
        // selected and finds nothing left to fill also leaves the count where it
        // was, so the old assertion held whether or not the predicate worked —
        // it could not fail. `spawned_until` is written by every pass that runs,
        // so a rule that was not selected is a rule whose watermark did not
        // move; the two rules are given DIFFERENT watermarks here for exactly
        // that reason.
        DB::table('time_block_recurrences')->where('id', $aheadRule->id)->update([
            'spawned_until' => '2026-09-30',
        ]);

        $result = $this->series->spawnDue(self::TODAY);

        $this->assertSame(3, $result['created'], '19, 20 and 21 September');
        $this->assertSame(0, $result['skipped']);
        $this->assertSame(
            $aheadBefore,
            $this->countOccurrences((int) $aheadRule->id),
            'a rule already filled to the horizon draws nothing new'
        );
        $this->assertSame(
            '2026-09-30',
            substr((string) DB::table('time_block_recurrences')->where('id', $aheadRule->id)->value('spawned_until'), 0, 10),
            'a rule already filled to the horizon is not even selected'
        );
        $this->assertSame(
            '2026-09-21',
            substr((string) DB::table('time_block_recurrences')->where('id', $behindRule->id)->value('spawned_until'), 0, 10),
            'and the one that was selected settled its fortnight'
        );
    }

    /**
     * ⚠️ AN ENDED RULE IS NOT SELECTED EITHER, and until this clause existed it
     * always was. `spawned_until` settles at the horizon, which moves a day
     * every night, so "behind the horizon" is true of every rule that has ever
     * been written — including a series that ran out years ago, which then
     * walked, projected nothing, and wrote its watermark forward again. Every
     * night. For ever.
     */
    public function test_a_rule_that_has_already_ended_is_not_selected(): void
    {
        $block = $this->block(['title' => 'Sprint stand-up', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'ends_on' => '2026-09-10',
        ]);

        // The rule has run out by the time this run happens.
        DB::table('time_block_recurrences')->where('id', $rule->id)->update([
            'spawned_until' => '2026-09-21',
        ]);

        $result = $this->series->spawnDue('2026-09-15');

        $this->assertSame(0, $result['created']);
        $this->assertSame(
            '2026-09-21',
            substr((string) DB::table('time_block_recurrences')->where('id', $rule->id)->value('spawned_until'), 0, 10),
            'an ended rule was loaded and walked all over again'
        );
    }

    /**
     * ⚠️ A RULE WHOSE TASK IS IN THE BIN IS DROPPED, COUNTED SKIPPED, AND NEVER
     * A THROW — `TaskRecurrenceService::spawnDue()`'s trashed-anchor rule.
     * Binning work is a decision somebody made about it.
     *
     * ⚠️ AND ITS UNSPENT FUTURE GOES WITH IT. Dropping the rule row alone left a
     * fortnight of blocks behind naming a task nobody can open — no badge, no
     * menu row, and nothing left anywhere able to sweep them, because the rule
     * that would have been the handle had just been deleted.
     */
    public function test_a_rule_whose_task_is_trashed_is_dropped_with_its_unspent_future(): void
    {
        $block = $this->block(['task_id' => $this->visibleTaskId, 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $this->assertGreaterThan(0, $this->countOccurrences((int) $rule->id));

        Task::find($this->visibleTaskId)->delete();

        $result = $this->series->spawnDue('2026-09-08');

        $this->assertSame(0, $result['created']);
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(0, DB::table('time_block_recurrences')->where('id', $rule->id)->count());

        // ⚠️ ASKED OF THE ADMIN AND NOT OF THE RULE ID, since phase A3: the rows
        // the sweep LEAVES let go of the rule as it goes
        // (`releaseRemainingOccurrences()`), so a survivor query keyed on
        // `recurrence_id` would now find nothing and pass for the wrong reason.
        $left = DB::table('time_blocks')
            ->where('user_id', $this->ownerId)
            ->orderBy('block_date')
            ->pluck('block_date')
            ->map(static fn ($d): string => substr((string) $d, 0, 10))
            ->all();

        $this->assertNotContains('2026-09-20', $left, 'the unspent fortnight went with the rule');
        $this->assertContains(self::TODAY, $left, 'and the past did not: today is not the future');
        $this->assertSame(
            0,
            DB::table('time_blocks')->where('recurrence_id', (int) $rule->id)->count(),
            'and nothing left behind goes on naming a rule that is gone'
        );
    }

    /**
     * ⚠️ INVISIBLE IS NOT GONE, AND THE DIFFERENCE IS A HARD DELETE BY CRON.
     * The first version of this sweep asked `Task::visibleTo()` — a function of
     * space membership, team grants and a CACHED permission set, every one of
     * which can be false for a minute during an administrative change. At 05:45
     * that minute deleted the rule and, once the sweep learned to take the
     * future with it, a fortnight of blocks as well; neither table has a bin and
     * nothing anywhere has an undo. Granting the space back would not have
     * brought them back.
     *
     * So a task the reader cannot currently see now costs them no NEW
     * occurrences and nothing else at all, and the habit resumes the moment the
     * grant does.
     */
    public function test_a_rule_whose_task_is_merely_out_of_reach_is_kept_and_resumes(): void
    {
        $block = $this->block(['task_id' => $this->visibleTaskId, 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $before = $this->countOccurrences((int) $rule->id);

        // The grant goes, without the task going anywhere.
        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', $this->ownerId)
            ->delete();
        $this->access->flush();

        $result = $this->series->spawnDue('2026-09-14');

        $this->assertSame(0, $result['created'], 'nothing new while the work is out of reach');
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(
            1,
            DB::table('time_block_recurrences')->where('id', $rule->id)->count(),
            'the rule survived an access blip'
        );
        $this->assertSame($before, $this->countOccurrences((int) $rule->id), 'and so did every block it had made');

        // The grant comes back.
        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => $this->ownerId, 'role' => 'owner'],
        ]);
        $this->access->flush();

        $resumed = $this->series->spawnDue('2026-09-14');

        $this->assertGreaterThan(0, $resumed['created'], 'the habit resumes');
    }

    /**
     * ⚠️ A BARE SERIES HAS NO TASK TO LOSE and is never swept by that rule.
     */
    public function test_a_bare_rule_is_never_dropped_for_an_unreachable_task(): void
    {
        $block = $this->block(['title' => 'Lunch', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $result = $this->series->spawnDue('2026-09-20');

        $this->assertSame(0, $result['skipped']);
        $this->assertSame(1, DB::table('time_block_recurrences')->where('id', $rule->id)->count());
    }

    // ------------------------------------------------------------ purge

    /**
     * ⚠️ THE REAL PURGE PATH, the one the trash screen's "delete permanently"
     * drives. There is no foreign key here — the blocks-family rule — so the
     * sweep in `TaskPurgeService::TASK_CHILD_TABLES` is the only thing that
     * removes a rule whose task was hard-deleted, and without it the spawner
     * would go on drawing mornings for work nobody can open.
     */
    public function test_a_hard_purge_removes_the_rules_of_the_purged_task(): void
    {
        $block = $this->block(['task_id' => $this->visibleTaskId, 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        $bare = $this->block(['title' => 'Lunch', 'block_date' => self::TODAY, 'start_time' => '13:00']);
        $bareRule = $this->series->createFromBlock($this->ownerId, (int) $bare->id, ['frequency' => 'daily']);

        Task::find($this->visibleTaskId)->delete();

        $purge = new TaskPurgeService(
            new ViewPreference(),
            new ColumnPreference(),
            new ViewState(),
            new TaskSavedViewService()
        );
        $purge->purgeTaskIds([$this->visibleTaskId]);

        $this->assertSame(0, DB::table('time_block_recurrences')->where('id', $rule->id)->count());
        $this->assertSame(
            1,
            DB::table('time_block_recurrences')->where('id', $bareRule->id)->count(),
            'a bare series names no task and is none of the purge s business'
        );
    }

    // ----------------------------------------------- young-table posture

    /**
     * ⚠️ READS DEGRADE, WRITES ARE LOUD. A deploy checks out code before it
     * migrates, so a screen asking about a series in that window must draw no
     * badge rather than 500 — while a create that pretends to have saved is
     * worse than one that fails.
     */
    public function test_with_no_table_reads_answer_empty_and_writes_are_loud(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);

        $this->dropTableForTest('time_block_recurrences');

        $this->assertSame([], $this->series->forAdmin($this->ownerId));

        $spawn = $this->series->spawnDue(self::TODAY);
        $this->assertSame(0, $spawn['created']);
        $this->assertNotEmpty($spawn['log'], 'the missing table is reported, not swallowed silently');

        $this->expectException(\Throwable::class);
        $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);
    }

    // ------------------------------------------- the arithmetic of the walk

    /**
     * ⚠️ THE 31st STAYS THE 31st WHEREVER THERE IS ONE, and the clamp is
     * survived rather than inherited.
     *
     * `RecurrenceRule::next()` steps from whatever date it is handed, so
     * ITERATING it accumulates its own no-overflow clamp: 31 January monthly
     * becomes 28 February, and then 28 March, 28 April, 28 May — the last day of
     * the month for exactly one month and the 28th for ever after. Computed as
     * `anchor + k months` instead, February clamps and March recovers, which is
     * what a reader who set aside the last day of the month meant.
     */
    public function test_a_monthly_series_anchored_on_the_31st_recovers_after_a_short_month(): void
    {
        $block = $this->block(['title' => 'Month end', 'block_date' => '2026-01-31']);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'monthly']);

        // ⚠️ THE WATERMARK IS RESET BECAUSE THE FIXTURE'S CLOCK IS SEPTEMBER.
        // createFromBlock() materialises against `today`, which settles this
        // rule's fortnight in September — and the watermark is exactly what
        // stops the runs below refilling months it has already walked past.
        $this->rewindWatermark((int) $rule->id);

        // A season of it, a fortnight at a time, exactly as the nightly run
        // would arrive at each month end.
        foreach (['2026-02-20', '2026-03-20', '2026-04-20', '2026-05-20'] as $day) {
            $this->series->materialize($rule->fresh(), $day);
            $this->rewindWatermark((int) $rule->id);
        }

        $drawn = $this->occurrenceDates((int) $rule->id);

        $this->assertContains('2026-02-28', $drawn, 'February clamps, which is right');
        $this->assertContains('2026-03-31', $drawn, 'and March recovers, which is the fix');
        $this->assertContains('2026-04-30', $drawn);
        $this->assertContains('2026-05-31', $drawn);
        $this->assertNotContains('2026-03-28', $drawn, 'the clamp was inherited rather than survived');
    }

    /**
     * ⚠️ AND A LEAP DAY IS THE SAME STORY A YEAR AT A TIME. 29 February yearly
     * is 28 February in the three years between, and 29 February again in the
     * fourth — not 28 February for ever after the first miss.
     */
    public function test_a_yearly_series_anchored_on_a_leap_day_comes_back_to_it(): void
    {
        $block = $this->block(['title' => 'Leap', 'block_date' => '2024-02-29']);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'yearly']);

        $this->rewindWatermark((int) $rule->id);

        foreach (['2025-02-20', '2026-02-20', '2027-02-20', '2028-02-20'] as $day) {
            $this->series->materialize($rule->fresh(), $day);
            $this->rewindWatermark((int) $rule->id);
        }

        $drawn = $this->occurrenceDates((int) $rule->id);

        $this->assertContains('2025-02-28', $drawn);
        $this->assertContains('2028-02-29', $drawn, 'the leap day came back');
    }

    /**
     * ⚠️ THE PHASE HOLDS WHEN THE WINDOW IS ENTERED FROM A LONG WAY OFF, which
     * is what the `$k0` estimate has to be safe about. It divides the days to
     * cover by the LONGEST a step can be — 31 days for a month, never 28 — so it
     * always lands at or below the first index that reaches the window. An
     * estimate built on the shortest step would overshoot and skip mornings,
     * silently, on old rules only.
     */
    public function test_an_old_rule_entered_from_far_off_projects_the_same_dates(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => '2020-03-15']);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, [
            'frequency' => 'daily',
            'interval' => 3,
        ]);

        // Six years on, in one pass — the shape a rule that stopped being
        // spawned for a while comes back in.
        $this->series->materialize($rule->fresh(), self::TODAY);

        $drawn = array_values(array_filter(
            $this->occurrenceDates((int) $rule->id),
            static fn (string $date): bool => $date > self::TODAY
        ));

        $this->assertNotEmpty($drawn);

        // Every drawn date is a real multiple of three days from the anchor.
        foreach ($drawn as $date) {
            $this->assertSame(
                0,
                (int) Carbon::parse('2020-03-15')->diffInDays(Carbon::parse($date)) % 3,
                "{$date} is not on this rule's phase"
            );
        }
    }

    // ------------------------------------------------------- the step valve

    /**
     * ⚠️ THE VALVE LOGS AND LEAVES THE WATERMARK WHERE IT WAS, and the class
     * used to promise exactly that beside code that did neither: there was no
     * `Log` import in the file at all, and `rememberWatermark()` ran
     * unconditionally afterwards — so a rule that tripped the valve was recorded
     * as filled through the horizon, went quiet, and was then skipped by the
     * spawner's own predicate for looking up to date. Silently. For ever.
     *
     * ⚠️ DRIVEN THROUGH A SUBCLASS, because since the walk became closed-form
     * the ceiling is unreachable through every public input — the window is a
     * fortnight and the first index is arrived at by division. That is the point
     * of the fix; it is also why this branch would otherwise be one nothing
     * could enter and nobody would notice rotting.
     */
    public function test_a_walk_that_runs_out_of_steps_is_logged_and_leaves_the_watermark(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        DB::table('time_block_recurrences')->where('id', $rule->id)->update([
            'spawned_until' => '2026-09-10',
        ]);

        $runaway = new class ($this->blocks) extends TaskTimeBlockRecurrenceService {
            protected function projectedDates(
                TimeBlockRecurrence $series,
                string $floor,
                string $ceiling
            ): ?array {
                return null;
            }
        };

        Log::spy();

        $made = $runaway->materialize(
            TimeBlockRecurrence::query()->findOrFail((int) $rule->id),
            self::TODAY
        );

        $this->assertSame(0, $made);
        $this->assertSame(
            '2026-09-10',
            substr((string) DB::table('time_block_recurrences')->where('id', $rule->id)->value('spawned_until'), 0, 10),
            'a pass that filled nothing must not claim the fortnight'
        );

        Log::shouldHaveReceived('warning')->once();
    }

    /**
     * ⚠️ AND THE LOOP ITSELF RETURNS THE NULL, which the test above never
     * proved: it overrides `projectedDates()` outright, so it pins
     * `materialize()`'s handling of a null and says nothing about anything ever
     * producing one. The two halves of the valve are separate claims and this is
     * the other one — the real arithmetic, run past {@see
     * TaskTimeBlockRecurrenceService::MAX_WALK_STEPS} and answering null rather
     * than a truncated list, which is what makes the caller's "filled nothing"
     * the honest report instead of a quiet half-fortnight.
     *
     * ⚠️ REACHED THROUGH THE `protected` SEAM AND NOT THROUGH `materialize()`,
     * because since the walk became closed-form the ceiling is unreachable from
     * every public input: the fill window is a fortnight and `$k0` lands a
     * handful of steps below it. A window wide enough to spend ten thousand
     * steps is a window `materialize()` will never build — which is the point of
     * the fix, and the reason this branch needs a way in at all.
     */
    public function test_the_walk_gives_up_rather_than_returning_a_truncated_list(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $daily = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);
        $weekly = $this->series->createFromBlock(
            $this->ownerId,
            (int) $this->block(['title' => 'Stand-up', 'start_time' => '14:00'])->id,
            ['frequency' => 'weekly', 'weekdays' => '1']
        );

        $walker = new class ($this->blocks) extends TaskTimeBlockRecurrenceService {
            /**
             * @param TimeBlockRecurrence $series
             * @param string $floor
             * @param string $ceiling
             * @return array<int, string>|null
             */
            public function walk(TimeBlockRecurrence $series, string $floor, string $ceiling): ?array
            {
                return $this->projectedDates($series, $floor, $ceiling);
            }
        };

        $daily = TimeBlockRecurrence::query()->findOrFail((int) $daily->id);
        $weekly = TimeBlockRecurrence::query()->findOrFail((int) $weekly->id);

        // A fortnight is answered; ten thousand daily steps is about twenty-seven
        // years, so a century of ceiling is not.
        $this->assertIsArray($walker->walk($daily, self::TODAY, '2026-09-21'));
        $this->assertNull(
            $walker->walk($daily, self::TODAY, '2126-09-07'),
            'a walk that ran out of steps must not hand back the part it managed'
        );

        // The weekly-with-a-weekday-list half is a second loop with a second
        // ceiling of its own — ten thousand CYCLES, so about a hundred and
        // ninety years.
        $this->assertIsArray($walker->walk($weekly, self::TODAY, '2026-09-21'));
        $this->assertNull($walker->walk($weekly, self::TODAY, '2526-09-07'));
    }

    // ------------------------------------------------------------- forAdmin()

    /**
     * ⚠️ THE RULE LIST IS BOUNDED, because {@see TimeBlockReader} reads it on
     * every render that draws a block naming a rule — an unbounded `SELECT *` on
     * a hot path, held small only by a belief about how many habits a person
     * keeps. What falls off the end is a BADGE and never a block: newest first,
     * so an impossible reader loses the ↻ on their oldest rules and gets the
     * same "no series to act on" answer an unreadable rule already gets.
     */
    public function test_the_rule_list_is_capped(): void
    {
        $rows = [];

        for ($i = 0; $i < TaskTimeBlockRecurrenceService::MAX_RULES + 5; $i++) {
            $rows[] = [
                'user_id' => $this->ownerId,
                'title' => 'Habit ' . $i,
                'start_time' => '09:00:00',
                'duration_minutes' => 60,
                'frequency' => 'daily',
                'interval' => 1,
                'anchor_date' => self::TODAY,
            ];
        }

        DB::table('time_block_recurrences')->insert($rows);

        $this->assertSame(
            TaskTimeBlockRecurrenceService::MAX_RULES,
            count($this->series->forAdmin($this->ownerId))
        );
        $this->assertSame([], $this->series->forAdmin($this->otherId), 'and it is still owner-scoped');
    }

    // ------------------------------------------- a failed write is not a skip

    /**
     * ⚠️ A `QueryException` IS RE-READ BEFORE IT IS CALLED "ALREADY FILLED".
     * Catching the class and skipping the date swallowed every other way a write
     * can fail — a deadlock, a lock-wait timeout, a value too long, a column
     * that has not landed — as "this date is already done", which is the one
     * report that makes a run look successful while it wrote nothing at all.
     *
     * The dropped column is the cheapest way to make the write fail for a reason
     * that is NOT the UNIQUE, and it is also the real deploy-window case:
     * `createForRecurrence()` names `recurrence_id` unguarded, deliberately,
     * because a row saved without it would be an ordinary block nothing could
     * ever tell apart from a hand-made one.
     */
    public function test_a_write_that_failed_for_another_reason_is_reported_not_skipped(): void
    {
        $block = $this->block(['title' => 'Deep work', 'block_date' => self::TODAY]);
        $rule = $this->series->createFromBlock($this->ownerId, (int) $block->id, ['frequency' => 'daily']);

        DB::table('time_block_recurrences')->where('id', $rule->id)->update([
            'spawned_until' => '2026-09-10',
        ]);

        // The column goes, the table stays — the intra-migrate window this
        // family's guards are written for, on the one path that has none.
        Schema::table('time_blocks', function (Blueprint $table): void {
            // The migration's own down() order — sqlite refuses to drop a
            // column that still leads a key just as MySQL does, and wants it in
            // two statements.
            // ⚠️ THIS PRODUCT'S NAMES, NOT SENTIENT OS'S. The tables lost the
            // `task_` prefix in the extraction and the keys were renamed with
            // them — `uq_time_blocks_recurrence_date`, not
            // `uniq_task_time_blocks_recurrence_date` — so this dropped nothing
            // and threw 42704 instead of arranging the window it is about.
            $table->dropUnique('uq_time_blocks_recurrence_date');
            $table->dropIndex('time_blocks_recurrence_id_index');
        });
        Schema::table('time_blocks', function (Blueprint $table): void {
            $table->dropColumn('recurrence_id');
        });

        // ⚠️ AND THE SCHEMA IS PUT BACK AFTERWARDS. PostgreSQL commits DDL
        // immediately and this suite builds the schema once per process, so a
        // column dropped and forgotten is gone for every test after it — see
        // Tests\Concerns\BuildsTaskSchema, where the same rule is written out
        // for a dropped table.
        \Tests\TestCase::scheduleSchemaRebuild();


        $result = $this->series->spawnDue(self::TODAY);

        $this->assertSame(0, $result['created']);
        $this->assertSame(1, $result['skipped'], 'the rule failed rather than finishing');
        $this->assertNotEmpty($result['log']);
        $this->assertStringContainsString(
            'produced nothing',
            implode(' ', $result['log']),
            'a broken write must reach the run log, not be counted as a filled date'
        );
    }

    // ------------------------------------------------------------ fixtures

    /**
     * @param array<string, mixed> $overrides
     * @return TimeBlock
     */
    private function block(array $overrides = []): TimeBlock
    {
        return $this->blocks->create($this->ownerId, $overrides + [
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);
    }

    /**
     * @param int $ruleId
     * @return array<int, string>
     */
    private function occurrenceDates(int $ruleId): array
    {
        return DB::table('time_blocks')
            ->where('recurrence_id', $ruleId)
            ->orderBy('block_date')
            ->pluck('block_date')
            ->map(static fn ($date): string => substr((string) $date, 0, 10))
            ->all();
    }

    /**
     * @param int $ruleId
     * @return int
     */
    private function countOccurrences(int $ruleId): int
    {
        return (int) DB::table('time_blocks')->where('recurrence_id', $ruleId)->count();
    }

    /**
     * Put a rule's watermark back to "never filled".
     *
     * ⚠️ NEEDED ONLY BY THE ARITHMETIC TESTS, whose anchors are months or years
     * away from the fixture's own clock — the watermark is doing its job when it
     * refuses to refill a date, and these tests are about the DATES rather than
     * about the watermark.
     *
     * @param int $ruleId
     * @return void
     */
    private function rewindWatermark(int $ruleId): void
    {
        DB::table('time_block_recurrences')->where('id', $ruleId)->update(['spawned_until' => null]);
    }

    /**
     * How many of them the series may still redraw.
     *
     * @param int $ruleId
     * @return int
     */
    private function countAttached(int $ruleId): int
    {
        return (int) DB::table('time_blocks')
            ->where('recurrence_id', $ruleId)
            ->where('detached', false)
            ->count();
    }

    /**
     * @param string $username
     * @return int
     */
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
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
