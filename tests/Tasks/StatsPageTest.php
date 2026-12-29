<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskBadges;
use App\Services\TaskDayCloseService;
use App\Services\TaskGoals;
use App\Services\RegionPreference;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskStatsReport;
use App\Services\TaskWeekCloseService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * What one reader has finished, as the page states it.
 *
 * ⚠️ THE ONE THING WORTH TESTING TWICE IS **WHOSE** WORK IS COUNTED. This page
 * counts completions BY the reader; the front page's "done this week" chip
 * counts tasks ASSIGNED to them. The two are different questions and can differ
 * on the same day for the same person, so both directions are pinned below —
 * a task somebody else closed for me, and a task I closed for somebody else.
 *
 * ⚠️ AND THAT IT READS `task_events`, NOT `tasks.completed_at`. That column
 * holds the LAST closure and nothing else, so a task closed, reopened and
 * closed again would silently lose the first day. There is a test for exactly
 * that shape.
 *
 * {@see \Tests\Unit\Tasks\TaskStreakTest} pins the streak arithmetic with no
 * database; this pins what reaches the page.
 *
 * ⚠️ THE PAGE IS REACT NOW, SO READING THE RESPONSE BODY AS HTML PROVES
 * NOTHING HERE — see dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.1.
 * `assertInertia` reading a prop through
 * {@see \App\Services\TaskStatsReport::forScreen()} is the assertion that
 * means what the old raw-markup calls meant; where a fixture only needs the
 * raw counts, `stats()` below still reads `forAdmin()` directly and is
 * unchanged.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/StatsPageTest.php
 */
final class StatsPageTest extends TestCase
{
    // ⚠️ FOR `dropTableForTest()`, WHICH THIS FILE CALLS THREE TIMES and did
    // not have. The three tests it serves are the ones that prove a page
    // degrades rather than 500s when a table is not there yet — a real posture
    // on an instance mid-migration — and without the trait they were fataling
    // on the helper itself instead of exercising the posture.
    //
    // ⚠️ AND THE TRAIT PUTS THE TABLE BACK, which is why it is the only safe
    // way to drop one here: PostgreSQL commits DDL immediately and the schema
    // is built once per process, so a drop-and-forget removes the table for the
    // rest of the run. See the trait, which was written after that cost 272
    // failures nowhere near the cause.
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // The ESTIMATE half of the calibration block. Without it the whole
        // stats page 500s rather than drawing a smaller card — forAdmin() is
        // deliberately unguarded, because a page whose entire subject is these
        // numbers should fail rather than lie quietly.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // `task_events` lives in here, and it is the whole subject of the page.
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Completing a repeating task spawns its successor, and TaskService
        // reaches for this table on every completion.
        '2026_08_18_144405_create_task_recurrences_table',
        // What this reader is measured against.
        '2026_08_25_190000_create_task_goal_preferences_table',
        // Whether they want to be measured at all, and how many blank days a
        // run may carry.
        '2026_08_27_180000_add_goals_off_and_grace_to_task_goal_preferences',
        // Whether a logged minute was measured by a clock or typed from
        // memory — the calibration block names its own sample with it.
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        // The hours this reader set aside, and which of them a logged minute
        // came out of — the "Hours you set aside" panel. One test below drops
        // the first of these on purpose, to prove the section degrades to a
        // sentence rather than taking the page with it.
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_28_091000_add_block_id_to_task_time_entries',
        // The shutdown ritual's ledger — the `closes` badge family and the
        // close-streak tile beside the other two runs. One test below drops it
        // on purpose, to prove the page draws a nought rather than a 500.
        '2026_08_28_174100_create_task_day_closes_table',
        // And the weekly bookend's, one level up: the `week_closes` family and
        // the tile beside the day's. ⚠️ THE CLOSES TABLE ALONE, NOT THE
        // INTENTIONS ONE — this page reads a run of closed weeks and nothing
        // else about them, and a fixture that migrated a table no code here
        // touches would be claiming a dependency the page does not have. A test
        // below drops this one too.
        '2026_08_28_215855_create_task_week_closes_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $reader;

    /** Keeps the calibration helper's titles unique. */
    private int $estimatedSeq = 1;
    private User $other;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();

        $this->access = $access;
        $this->spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $this->tasks = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);

        // See the note on the column: the reader is the only admin here that
        // ever renders a page, so it is the only one whose language matters.
        DB::table('users')->where('id', (int) $this->reader->id)->update(['language_preference' => 'en']);

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->reader->id)->id;
        $access->flush();

        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace gives a reader who has never been
        // here a private board of example tasks on their first page view, and
        // this file counts and names what a page draws — so those examples
        // arrive as extra rows, extra totals and extra titles that no fixture
        // put there. See FocusPageTest, where the same middleware was choosing
        // the answer outright.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    // ------------------------------------------------------------ the count

    public function test_the_page_counts_what_this_reader_closed(): void
    {
        $this->finish($this->task('One'));
        $this->finish($this->task('Two'));

        $this->assertSame(2, $this->stats()['total']);
        $this->assertSame(2, $this->stats()['today']);
    }

    /**
     * ⚠️ THE ACTOR, NOT THE ASSIGNEE. Closing somebody else's task is work you
     * did; a task assigned to you and closed by a colleague is not.
     */
    public function test_a_task_somebody_else_closed_for_me_is_not_mine(): void
    {
        $task = $this->task('Assigned to me, closed by them');
        // The other admin has to be able to see the board to close anything on
        // it, which is the same grant the module would have required in life.
        $this->spaces->addMember(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $this->other->id,
            'editor',
            (int) $this->reader->id
        );
        $this->access->flush();

        $this->tasks->complete($task, (int) $this->other->id);

        $this->assertSame(0, $this->stats()['total']);
    }

    public function test_a_task_i_closed_for_somebody_else_is_mine(): void
    {
        $task = $this->task('Theirs', ['assigned_to' => null]);

        $this->finish($task);

        $this->assertSame(1, $this->stats()['total']);
    }

    /**
     * ⚠️ THE REASON THIS READS `task_events` AND NOT `tasks.completed_at`. That
     * column holds the LAST closure and nothing else, so a page built on it
     * would quietly delete the first day from the reader's history.
     */
    public function test_closing_the_same_task_twice_counts_twice(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-24 10:00:00'));
        $task = $this->task('Reopened later');
        $this->finish($task);

        Carbon::setTestNow(Carbon::parse('2026-08-25 10:00:00'));
        $this->tasks->reopen($task->fresh(), (int) $this->reader->id);
        $this->finish($task->fresh());

        $stats = $this->stats();

        $this->assertSame(2, $stats['total']);
        $this->assertSame(1, $stats['today']);
        // Two separate days, which is what a run is made of.
        $this->assertSame(2, $stats['active_days']);
    }

    /**
     * ⚠️ WORK SOMEBODY HAS SINCE DECIDED AGAINST IS NOT WORK — the rule
     * TaskUsageReport states at length, one step over.
     */
    public function test_a_task_in_the_bin_stops_counting(): void
    {
        $task = $this->task('Regretted');
        $this->finish($task);

        $this->assertSame(1, $this->stats()['total']);

        $this->tasks->delete($task->fresh(), (int) $this->reader->id);

        $this->assertSame(0, $this->stats()['total']);
    }

    // ------------------------------------------------------------ the goals

    /**
     * ⚠️ THE GOAL IS THIS READER'S, NOT THE INSTANCE'S, wherever they have set
     * one — and the streak is measured against it, so the same history is a run
     * of three against a goal of one and a run of nothing against a goal of ten.
     */
    public function test_the_streak_is_measured_against_this_readers_own_goal(): void
    {
        $this->finish($this->task('One'));

        DB::table('goal_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'daily_goal' => 1,
            'weekly_goal' => 1,
        ]);

        $stats = $this->stats();
        $this->assertSame(1, $stats['goals']['daily']);
        $this->assertTrue($stats['goals']['chosen']);
        $this->assertSame(1, $stats['daily_streak']['current']);

        DB::table('goal_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->update(['daily_goal' => 10]);

        $this->assertSame(0, $this->stats()['daily_streak']['current']);
    }

    /**
     * ⚠️ AND AN ADMIN WHO HAS NEVER CHOSEN IS ON THE INSTANCE'S, said as such.
     * Two people measured against five a day for opposite reasons need to be
     * told apart, and `chosen` is what tells them apart.
     */
    public function test_an_admin_who_has_never_chosen_is_on_the_instance_default(): void
    {
        $stats = $this->stats();

        $this->assertFalse($stats['goals']['chosen']);
        $this->assertSame((int) config('tasks.goals.daily'), $stats['goals']['daily']);
    }

    /**
     * ⚠️ A MISSING TABLE MUST NOT TAKE THE FRONT PAGE DOWN. summary() catches
     * its own failure and answers with noughts — the rule OverviewDigest states
     * for its own two young tables.
     */
    public function test_the_front_pages_summary_survives_a_table_that_is_not_there(): void
    {
        $this->dropTableForTest('goal_preferences');

        $summary = app(TaskStatsReport::class)->summary((int) $this->reader->id);

        $this->assertTrue($summary['ok']);
        $this->assertSame((int) config('tasks.goals.daily'), $summary['goals']['daily']);

        // And with the history gone too, it is still noughts rather than a 500.
        $this->dropTableForTest('activity');

        $blind = app(TaskStatsReport::class)->summary((int) $this->reader->id);

        $this->assertFalse($blind['ok']);
        $this->assertSame(0, $blind['total']);
    }

    // ------------------------------------------------------------ the names

    /**
     * ⚠️ THE ONE READ IN THIS FEATURE THAT RETURNS A NAME IS THE ONE THAT IS
     * SCOPED. A reader keeps the completions they made on a board they have
     * since been taken off — those are theirs — and stops being told what it is
     * called.
     */
    public function test_work_on_a_board_the_reader_can_no_longer_open_is_counted_but_not_named(): void
    {
        $secret = $this->spaces->create(['name' => 'Board of secrets'], (int) $this->other->id);
        $this->spaces->addMember($secret, (int) $this->reader->id, 'editor', (int) $this->other->id);
        $this->access->flush();

        $task = $this->tasks->create(
            (int) $secret->id,
            ['title' => 'Done before I left'],
            (int) $this->reader->id
        );
        $this->finish($task);

        $this->spaces->removeMember($secret, (int) $this->reader->id, (int) $this->other->id);
        // ⚠️ AND THE MEMOISED ANSWER HAS TO GO WITH IT. TaskAccessService caches
        // per space and per request; without this flush the reader still reaches
        // the board it has just been taken off, and the test would pass for the
        // wrong reason.
        $this->access->flush();

        $breakdown = app(TaskStatsReport::class)->spaceBreakdown((int) $this->reader->id);

        $this->assertSame(1, $breakdown['elsewhere']);
        $this->assertNotContains('Board of secrets', array_column($breakdown['named'], 'name'));

        $response = $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->has('spaces.named', 0)
            ->where('spaces.elsewhere.tally', '1')
            ->where('labels.whereElsewhere', __('app.stats_where_elsewhere')));

        // ⚠️ AND THE WHOLE PAYLOAD, NOT JUST `spaces.named`. The narrow check
        // above proves the `spaces` prop hides the name; it says nothing about
        // `calibration.breakdowns[].rows[].name`, a second place the same
        // board name reaches the wire. This re-runs the old raw-response
        // sweep over the serialised props instead, so both doors stay shut.
        $this->assertStringNotContainsString(
            'Board of secrets',
            (string) json_encode($response->inertiaProps())
        );
    }

    public function test_a_board_the_reader_can_still_open_is_named(): void
    {
        $this->finish($this->task('On Ops'));

        $breakdown = app(TaskStatsReport::class)->spaceBreakdown((int) $this->reader->id);

        $this->assertSame(['Ops'], array_column($breakdown['named'], 'name'));
        $this->assertSame(0, $breakdown['elsewhere']);
    }

    // ------------------------------------------------------------ the page

    /**
     * ⚠️ NOTHING ELSE IN THE REPOSITORY PINS `appShell`, and `/stats` is the
     * first controller in the product to send it. {@see
     * \App\Http\Controllers\Concerns\RendersAppScreen::appScreen()} sets it
     * `true` unconditionally, and the wire runs through it twice: server-side,
     * `resources/views/inertia.blade.php` reads the prop off the page and
     * passes it into `admin.blade.php` as `moduleApp` — no footer, the
     * work-surface viewport a `/system` screen never draws. Client-side,
     * `resources/js/web/chrome/Shell.tsx` reads the SAME prop a second time,
     * straight off `usePage().props`, to toggle `body.app` and hide the
     * footer again after an Inertia visit that swaps the page without
     * re-running the Blade view. `bodyClass` rides the same two hops. A
     * regression in either hop — the trait forgetting the flag, the Blade
     * view or `Shell.tsx` forgetting to read it — had nothing here to fail
     * against.
     */
    public function test_the_page_draws_the_badge_wall_and_the_charts(): void
    {
        $this->finish($this->task('One'));

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('appShell', true)
            ->where('bodyClass', 'tasks-page')
            ->where('url', '/stats')
            ->where('title', __('app.stats'))
            ->where('labels.badges', __('app.stats_badges'))
            ->where('labels.streaks', __('app.stats_streaks'))
            // ⚠️ COUNTED, because a wall that draws only what is earned tells a
            // new reader nothing about what there is to earn.
            ->has('badges.all', count(TaskBadges::all(['total' => 0, 'streak' => 0, 'weeks' => 0, 'goal_days' => 0])))
            ->has('dayBars', TaskStatsReport::CHART_DAYS)
            ->has('weekBars', TaskStatsReport::CHART_WEEKS));
    }

    /**
     * ⚠️ ONE SENTENCE AND A WAY ON, not a page of noughts. Twelve zeroed tiles
     * and two empty charts say "this is broken" far louder than they say "you
     * have not started".
     */
    public function test_a_reader_who_has_finished_nothing_gets_a_sentence_not_a_wall(): void
    {
        // ⚠️ ONE PROP CARRIES BOTH FACTS NOW. `empty` is what used to be two
        // assertions — the sentence present and the charts absent — because
        // it is the one flag `StatsView` branches the whole page on: true
        // draws the empty block and skips straight to the plan card, per
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.1's own contract.
        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('empty', true)
            ->where('labels.empty', __('app.stats_empty')));
    }

    /**
     * ⚠️ NO ADMIN ID ANYWHERE. It answers about the session's own admin and
     * nobody else — a query string naming somebody would be a league table over
     * boards its reader may not be able to open.
     */
    public function test_the_page_answers_about_the_session_and_ignores_a_named_admin(): void
    {
        $this->finish($this->task('Mine'));

        // `other` has finished nothing, so they get the empty state whatever
        // they put in the query string.
        $this->actingAs($this->other)
            ->get('/stats?user_id=' . (int) $this->reader->id)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Stats')
                ->where('empty', true));
    }

    // --------------------------------------------------- the shutdown ritual

    /**
     * Phase S3 of dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md:
     * the ritual's own run, beside the two goal streaks.
     *
     * ⚠️ THE CURRENT RUN IS THE BIG NUMBER AND THE LONGEST IS THE FOOT, the
     * pair's own shape — so all three runs on this card read the same way.
     */
    public function test_the_close_streak_is_drawn_beside_the_other_runs(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));
        $this->closeDays(['2026-08-26', '2026-08-27', '2026-08-28']);

        $stats = $this->stats();

        $this->assertSame(['current' => 3, 'longest' => 3], $stats['close_run']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            // The tile itself, found by the ritual's own glyph rather than by
            // its words — {@see test_the_close_streaks_words_exist} proves
            // those. `streaks.1.0` is the ritual pair's first tile — see
            // {@see \App\Services\TaskStatsReport::screenStreaks()}.
            ->where('streaks.1.0.glyph', 'fas fa-moon')
            // ⚠️ AND IT IS NOT A THIRD COLUMN IN THE PAIR ABOVE IT. tasks.css
            // states "two abreast, never three" as a rule for those rows, so
            // this tile lives in its own row — which since phase W3 is a PAIR
            // row, holding it beside the week-close tile. `has('streaks', 2)`
            // alone only counts ROWS — exactly two pairs, never a trio of
            // rows — and says nothing about a row itself growing a third
            // tile. The two `has('streaks.N', 2)` calls below are what
            // actually fail if somebody folds a fifth tile into either pair.
            ->has('streaks', 2)
            ->has('streaks.0', 2)
            ->has('streaks.1', 2));
    }

    /**
     * ⚠️ AN UNCLOSED TODAY DOES NOT END THE RUN — the ledger's own rule, and
     * the same one the goal streaks follow: the evening you read the number is
     * the evening today is not closed yet.
     */
    public function test_an_open_today_leaves_the_close_streak_standing(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 09:00:00'));

        $this->finish($this->task('Something'));
        $this->closeDays(['2026-08-26', '2026-08-27']);

        $this->assertSame(2, $this->stats()['close_run']['current']);
    }

    /**
     * ⚠️ THE BADGE IS THE LONGEST RUN, NEVER THE CURRENT ONE — TaskBadges' own
     * law, and the reason it is stated there: a badge a single quiet week could
     * take back is a punishment, not an award. A seven-day run last month keeps
     * its badge through a one-day run today.
     */
    public function test_the_close_badge_is_earned_on_the_longest_run(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));

        $run = [];

        foreach (range(0, 6) as $back) {
            $run[] = Carbon::parse('2026-07-20')->addDays($back)->format('Y-m-d');
        }

        $this->closeDays(array_merge($run, ['2026-08-28']));

        $stats = $this->stats();

        $this->assertSame(1, $stats['close_run']['current'], 'the run ending today is one day');
        $this->assertSame(7, $stats['close_run']['longest']);

        $earned = array_values(array_filter(
            $stats['badges'],
            static fn (array $badge): bool => $badge['family'] === 'closes' && $badge['earned']
        ));

        // 3 and 7 are earned on a longest run of seven; 14 and above are not.
        $this->assertSame(['closes_3', 'closes_7'], array_column($earned, 'key'));
    }

    /**
     * ⚠️ THE WHOLE FAMILY IS ON THE WALL, EARNED OR NOT — the page's own rule:
     * a wall showing only what is earned tells a new reader nothing about what
     * there is to earn.
     */
    public function test_the_close_family_is_drawn_locked_before_it_is_earned(): void
    {
        $this->finish($this->task('Something'));

        $badges = $this->statsPage()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/Stats'))
            ->inertiaProps('badges.all');

        $closes = array_values(array_filter(
            $badges,
            static fn (array $badge): bool => $badge['family'] === 'closes'
        ));

        $this->assertCount(count(TaskBadges::TIERS['closes']), $closes);
    }

    /**
     * ⚠️ AN INSTANCE WITH NO LEDGER DRAWS A NOUGHT AND NOT A 500 — which is a
     * departure from `forAdmin()`'s deliberately unguarded posture, and the
     * same departure the "Hours you set aside" panel already makes for the same
     * reason: this table arrived long after the page did, a deploy checks out
     * code before it migrates, and losing every other answer on the page over
     * one tile would be the worse failure.
     * {@see \App\Services\TaskDayCloseService::runsOf()}.
     */
    public function test_the_page_survives_the_ledger_not_existing_yet(): void
    {
        $this->finish($this->task('Something'));

        $this->dropTableForTest('day_closes');

        $this->assertSame(['current' => 0, 'longest' => 0], $this->stats()['close_run']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('streaks.1.0.glyph', 'fas fa-moon'));
    }

    /**
     * ⚠️ AND GOALS OFF TAKES IT AWAY WITH THE OTHER TWO RUNS. The number is
     * still computed — a run of closed days holds no target — but somebody who
     * asked not to be scored is not shown a run of any kind, and the badge
     * family goes with the rest of the wall.
     */
    public function test_goals_off_takes_the_close_streak_and_its_badge_away(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));
        $this->closeDays(['2026-08-27', '2026-08-28']);

        app(TaskGoals::class)->remember((int) $this->reader->id, 5, 25, true, 0);

        $stats = $this->stats();

        // Computed either way — see TaskStatsReport::forAdmin().
        $this->assertSame(2, $stats['close_run']['current']);
        $this->assertSame([], $stats['badges']);

        // ⚠️ ONE PROP EACH FOR "NO GLYPH ANYWHERE" AND "NO BADGE ANYWHERE".
        // `streaks` empty is what used to be "no tasks-stats-streak-glyph in
        // the page" — there is no tile left to carry one; `badges` null is
        // what used to be "no is-closes" — there is no wall left to carry
        // one. `calibration` goes with them for the same reason the template
        // dropped it: {@see \App\Services\TaskStatsReport::screenCalibration()}
        // is never even called where goals are off.
        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('goalsOff', true)
            ->where('streaks', [])
            ->where('badges', null)
            ->where('calibration', null));
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — AGENTS.md's rule: a missing key
     * falls back to the key string, so an assertion made through the helper
     * compares a translation against itself.
     */
    public function test_the_close_streaks_words_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('stats_streak_closes', $lang, $locale);
            // Phase W3's tile beside it. Named here rather than derived, for
            // the reason the badge loop below is derived: there is one label
            // key per tile and no constant listing them.
            $this->assertArrayHasKey('stats_streak_week_closes', $lang, $locale);
            // Every family names itself by interpolation in the view, so a
            // family added without a `badge_<family>` string draws the literal
            // key on every reader's page.
            foreach (array_keys(TaskBadges::TIERS) as $family) {
                $this->assertArrayHasKey('badge_' . $family, $lang, $locale . '/' . $family);
            }
        }
    }

    /**
     * Close a run of days for the reader, through the service that writes them.
     *
     * @param array<int, string> $days `Y-m-d` each.
     * @return void
     */
    private function closeDays(array $days): void
    {
        foreach ($days as $day) {
            app(TaskDayCloseService::class)->close((int) $this->reader->id, $day, null);
        }
    }

    // ---------------------------------------------------- the weekly bookend

    /**
     * Phase W3 of dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md:
     * the week's own run, and the reason the day's stopped being alone.
     *
     * ⚠️ THE TWO RITUALS ARE A PAIR, which is the placement argument in one
     * assertion. S3 put the day's run in a plain row and said why — a lone tile
     * is not a comparison, and it is not the third term of the goal streaks'
     * one either. Its twin arriving is what changed that: day-closed against
     * week-closed IS one comparison, so the row became a pair like the row
     * above it, and "two abreast, never three" still holds for both.
     */
    public function test_the_week_close_streak_is_drawn_beside_the_day_close_one(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));
        $this->closeWeeks(['2026-08-17', '2026-08-24']);

        $stats = $this->stats();

        $this->assertSame(['current' => 2, 'longest' => 2], $stats['week_close_run']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('streaks.1.0.glyph', 'fas fa-moon')
            // ⚠️ FOUND BY ITS OWN GLYPH, AND THE GLYPH IS NOT THE MOON. The
            // "Close the week" button wears `fa-moon` like the day's, but two
            // families drawn with one mark would read as one family twice on
            // the badge strip —
            // {@see \Tests\Unit\Tasks\TaskBadgesTest::testNoTwoFamiliesWearTheSameGlyph}.
            ->where('streaks.1.1.glyph', 'fas fa-flag-checkered')
            // The pair rows must stay pairs — exactly the day/week goal pair
            // and the ritual pair, never a third — and two tiles in each,
            // which `has('streaks', 2)` alone cannot see.
            ->has('streaks', 2)
            ->has('streaks.0', 2)
            ->has('streaks.1', 2));
    }

    /**
     * ⚠️ AN UNCLOSED THIS-WEEK DOES NOT END THE RUN, the day ledger's rule one
     * scale up and for the identical reason: the Wednesday you read the number
     * is a Wednesday on which this week cannot have been closed yet. A run that
     * read nought every Monday morning would be telling the reader it was over
     * in order to persuade them it was not.
     */
    public function test_an_open_week_leaves_the_week_close_streak_standing(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-26 09:00:00'));

        $this->finish($this->task('Something'));
        $this->closeWeeks(['2026-08-10', '2026-08-17']);

        $this->assertSame(2, $this->stats()['week_close_run']['current']);
    }

    /**
     * ⚠️ AND THE RUN IS A QUESTION ABOUT THE CALENDAR WEEK, not about how far
     * into it the reader is. A Sunday still stands inside the week that began
     * on its Monday, so a week closed on Friday is still the current run's last
     * link two days later.
     *
     * ⚠️ WHICH IS WHY `TaskStatsReport` KEYS THIS OFF `PlannerWeek::mondayOf()`
     * AND NOT `Carbon::startOfWeek()`. `runsOf()` refuses anything that is not a
     * Monday and answers nought when it refuses, so the key has to come from
     * the one helper in the product that steps back by ISO-8601 `N` — a
     * configurable week start would take this family away in silence.
     */
    public function test_a_sunday_still_stands_inside_the_week_it_closed(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-30 11:00:00'));

        $this->finish($this->task('Something'));
        $this->closeWeeks(['2026-08-17', '2026-08-24']);

        $this->assertSame(['current' => 2, 'longest' => 2], $this->stats()['week_close_run']);
    }

    /**
     * ⚠️ THE BADGE IS THE LONGEST RUN, NEVER THE CURRENT ONE — TaskBadges' own
     * law, restated one scale up. Four weeks closed in June keep their badge
     * through a first week closed in August.
     *
     * ⚠️ AND THE RUNGS ARE `weeks`' OWN, 2/4/8/12/26/52. A run of four earns
     * two rungs here where the same length would earn one on the day ladder,
     * which is the point of there being two ladders and not four: one per UNIT,
     * shared by the families that count in it.
     */
    public function test_the_week_close_badge_is_earned_on_the_longest_run(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));

        $run = [];

        foreach (range(0, 3) as $back) {
            $run[] = Carbon::parse('2026-06-01')->addWeeks($back)->format('Y-m-d');
        }

        $this->closeWeeks(array_merge($run, ['2026-08-24']));

        $stats = $this->stats();

        $this->assertSame(1, $stats['week_close_run']['current'], 'the run ending this week is one week');
        $this->assertSame(4, $stats['week_close_run']['longest']);

        $earned = array_values(array_filter(
            $stats['badges'],
            static fn (array $badge): bool => $badge['family'] === 'week_closes' && $badge['earned']
        ));

        // 2 and 4 are earned on a longest run of four; 8 and above are not.
        $this->assertSame(['week_closes_2', 'week_closes_4'], array_column($earned, 'key'));
    }

    /**
     * ⚠️ THE WHOLE FAMILY IS ON THE WALL, EARNED OR NOT — the page's own rule.
     */
    public function test_the_week_close_family_is_drawn_locked_before_it_is_earned(): void
    {
        $this->finish($this->task('Something'));

        $badges = $this->statsPage()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/Stats'))
            ->inertiaProps('badges.all');

        $weekCloses = array_values(array_filter(
            $badges,
            static fn (array $badge): bool => $badge['family'] === 'week_closes'
        ));

        $this->assertCount(count(TaskBadges::TIERS['week_closes']), $weekCloses);
    }

    /**
     * ⚠️ AN INSTANCE WITH NO WEEK LEDGER DRAWS A NOUGHT AND NOT A 500, the S3
     * departure from `forAdmin()`'s unguarded posture made twice for one
     * reason: these tables arrived long after the page did, and a deploy checks
     * out code before it migrates.
     * {@see \App\Services\TaskWeekCloseService::runsOf()}.
     *
     * ⚠️ AND THE DAY'S TILE IS UNTOUCHED BY IT. The two ledgers are separate
     * tables read through separate services, so half a deploy takes half the
     * pair to nought and leaves the rest of the page saying what it knows.
     */
    public function test_the_page_survives_the_week_ledger_not_existing_yet(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));
        $this->closeDays(['2026-08-27', '2026-08-28']);

        $this->dropTableForTest('week_closes');

        $stats = $this->stats();

        $this->assertSame(['current' => 0, 'longest' => 0], $stats['week_close_run']);
        $this->assertSame(2, $stats['close_run']['current'], 'the day ledger is a different table');

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('streaks.1.0.glyph', 'fas fa-moon')
            ->where('streaks.1.1.glyph', 'fas fa-flag-checkered'));
    }

    /**
     * ⚠️ AND GOALS OFF TAKES IT AWAY WITH THE OTHER THREE RUNS. The number is
     * still computed — a run of closed weeks holds no target and nothing to be
     * short of — but somebody who asked not to be scored is shown no run of any
     * kind, and the family goes with the rest of the wall.
     */
    public function test_goals_off_takes_the_week_close_streak_and_its_badge_away(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 19:42:00'));

        $this->finish($this->task('Something'));
        $this->closeWeeks(['2026-08-17', '2026-08-24']);

        app(TaskGoals::class)->remember((int) $this->reader->id, 5, 25, true, 0);

        $stats = $this->stats();

        // Computed either way — see TaskStatsReport::forAdmin().
        $this->assertSame(2, $stats['week_close_run']['current']);
        $this->assertSame([], $stats['badges']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('goalsOff', true)
            ->where('streaks', [])
            ->where('badges', null)
            ->where('calibration', null));
    }

    /**
     * ⚠️ OWNER DECISION, D13: the whole report stays ISO Monday now, not the
     * bars alone (plan §3's earlier "bars only" carve-out is reverted). A
     * reader who prefers Sunday must still see week bars keyed on Monday, and
     * those keys must be the SAME week the weekly streak counts — a Sunday
     * reader disagreeing with themselves would mean the goal card and the
     * chart told two different stories about "this week".
     */
    public function test_bars_goal_and_streak_all_use_the_same_iso_monday_boundary_for_a_sunday_reader(): void
    {
        app(RegionPreference::class)->remember(
            (int) $this->reader->id,
            RegionPreference::WEEK_SUNDAY,
            RegionPreference::FORMAT_24H
        );

        // A Thursday, so "this week" under an ISO Monday start and under this
        // reader's own Sunday start are two different weeks — a bug that kept
        // any part of this report on the reader's own start would show it.
        Carbon::setTestNow(Carbon::parse('2026-09-24 12:00:00'));

        app(TaskGoals::class)->remember((int) $this->reader->id, 5, 1, false, 0);
        $this->finish($this->task('Ready'));

        $stats = $this->stats();

        foreach ($stats['week_bars'] as $bar) {
            $this->assertSame(
                1,
                Carbon::parse($bar['key'])->dayOfWeekIso,
                'a week bar key was not an ISO Monday: ' . $bar['key']
            );
        }

        $thisWeekKey = Carbon::now()->startOfWeek(Carbon::MONDAY)->format('Y-m-d');
        $thisWeekBar = collect($stats['week_bars'])->firstWhere('key', $thisWeekKey);

        $this->assertNotNull($thisWeekBar, 'the ISO-Monday week just closed in has no bar at all');
        $this->assertSame(1, $thisWeekBar['tally']);
        $this->assertSame(1, $stats['weekly_streak']['current'], 'the streak counted a different week than the bar did');
    }

    /**
     * Close a run of weeks for the reader, through the service that writes them.
     *
     * @param array<int, string> $mondays `Y-m-d`, and a Monday each — the
     *        service refuses anything else, so a fixture that got one wrong
     *        would silently arrange nothing.
     * @return void
     */
    private function closeWeeks(array $mondays): void
    {
        foreach ($mondays as $monday) {
            app(TaskWeekCloseService::class)->close((int) $this->reader->id, $monday, null);
        }
    }

    // ----------------------------------------------------------- calibration

    /**
     * ⚠️ THE FLOOR IS THE FIRST RULE, because a ratio from three tasks is noise
     * presented as self-knowledge — one bad afternoon moves it by half.
     */
    public function test_below_the_floor_there_is_no_ratio_at_all(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR - 1; $i++) {
            $this->estimated(30, 60);
        }

        $calibration = $this->stats()['calibration'];

        $this->assertFalse($calibration['enough']);
        $this->assertNull($calibration['ratio'], 'A ratio nobody may act on must not be a number in the payload.');
        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR - 1, $calibration['tasks']);
    }

    public function test_at_the_floor_the_ratio_is_the_hours_over_the_estimates(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 45);
        }

        $calibration = $this->stats()['calibration'];

        $this->assertTrue($calibration['enough']);
        $this->assertSame(1.5, $calibration['ratio']);
        $this->assertSame(30 * TaskStatsReport::CALIBRATION_FLOOR, $calibration['estimated']);
        $this->assertSame(45 * TaskStatsReport::CALIBRATION_FLOOR, $calibration['actual']);
    }

    /**
     * ⚠️ AN ESTIMATE BELONGS TO THE TASK, NOT TO A PERSON. A task two people
     * logged against would compare one person's hours to a whole team's budget,
     * which is not a ratio about anybody.
     */
    public function test_a_task_somebody_else_also_timed_is_left_out(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30);
        }

        $shared = $this->estimated(30, 600);
        DB::table('time_entries')->insert([
            'task_id' => (int) $shared->id,
            'user_id' => (int) $this->other->id,
            'minutes' => 10,
            'entry_date' => '2026-08-14',
            'created_at' => now(),
        ]);

        $calibration = $this->stats()['calibration'];

        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR, $calibration['tasks']);
        $this->assertSame(1.0, $calibration['ratio'], 'A shared task dragged the ratio.');
    }

    /**
     * ⚠️ AND AN ERASED COLLEAGUE'S HOURS ARE STILL SOMEBODY ELSE'S. Their
     * `user_id` is NULL, which `COUNT(DISTINCT)` skips — so the task read as
     * this reader's alone and they were handed the colleague's minutes.
     */
    public function test_a_task_a_former_member_also_timed_is_left_out(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30);
        }

        $shared = $this->estimated(30, 600);
        DB::table('time_entries')->insert([
            'task_id' => (int) $shared->id,
            'user_id' => null,
            'minutes' => 10,
            'entry_date' => '2026-08-14',
            'created_at' => now(),
        ]);

        $calibration = $this->stats()['calibration'];

        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR, $calibration['tasks']);
        $this->assertSame(1.0, $calibration['ratio'], 'A former member\'s hours were counted as the reader\'s.');
    }

    /**
     * ⚠️ AND ONLY FINISHED WORK. An open task has an actual that is not
     * finished being spent, so it would drag every ratio down by whatever is
     * left of the estimate.
     */
    public function test_an_unfinished_task_is_left_out(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30);
        }

        $this->estimated(30, 5, false);

        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR, $this->stats()['calibration']['tasks']);
    }

    public function test_a_task_with_no_estimate_is_left_out(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30);
        }

        $this->estimated(null, 500);

        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR, $this->stats()['calibration']['tasks']);
    }

    /**
     * ⚠️ THE SAMPLE IS NAMED RATHER THAN PURIFIED. Splitting measured from
     * typed minutes would double the floor and halve each sample; instead there
     * is one ratio and a count saying how much of it had a clock on it.
     */
    public function test_the_page_says_how_much_of_the_sample_was_timed(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30, true, $i < 3);
        }

        $this->assertSame(3, $this->stats()['calibration']['measured_tasks']);
    }

    /**
     * ⚠️ IT GOES WITH THE GOALS. A calibration ratio is not a target, but it is
     * still a number about the reader — and somebody who asked not to be
     * measured asked for that.
     */
    public function test_a_reader_with_goals_off_is_not_calibrated_either(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 60);
        }

        app(TaskGoals::class)->remember((int) $this->reader->id, 5, 25, true, 0);

        $calibration = $this->stats()['calibration'];

        $this->assertFalse($calibration['enough']);
        $this->assertSame(0, $calibration['tasks']);
        $this->assertNull($calibration['ratio']);
    }

    /**
     * ⚠️ ROWS UNDER THEIR OWN FLOOR ARE DROPPED, NOT BUCKETED. An "everything
     * else" row would be a ratio over a bag of unrelated boards.
     */
    public function test_a_board_appears_once_it_has_a_sample_of_its_own(): void
    {
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_FLOOR; $i++) {
            $this->estimated(30, 30);
        }

        $spaces = $this->stats()['calibration']['spaces'];

        $this->assertCount(1, $spaces);
        $this->assertSame(TaskStatsReport::CALIBRATION_FLOOR, $spaces[0]['tasks']);
        $this->assertSame(1.0, $spaces[0]['ratio']);
    }

    // ------------------------------------------------- the plan, in minutes

    /**
     * ⚠️ MINUTES, NOT TASKS, and the two bars come off the SAME rows. A block
     * counts towards "planned" whatever its state and towards "done" only once
     * it is ticked, so the second can never exceed the first — which is what
     * would happen the day somebody built them from two queries.
     */
    public function test_the_plan_panel_counts_minutes_planned_and_minutes_ticked(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60);
        $this->block('2026-08-28', 30, true);
        $this->block('2026-08-27', 90, true);

        $plan = $this->stats()['plan'];

        $this->assertTrue($plan['ok']);
        $this->assertSame(180, $plan['planned']);
        $this->assertSame(120, $plan['done']);
        $this->assertSame(0, $plan['logged']);
        $this->assertFalse($plan['has_logged']);
    }

    /**
     * ⚠️ ONE ROW PER DAY OF THE FORTNIGHT, ZEROES INCLUDED — the rule the
     * rhythm charts already follow. A chart drawn only from the days that hold
     * something puts Monday next to Friday and calls it a week.
     */
    public function test_the_plan_panel_draws_every_day_of_the_fortnight(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 45);

        $days = $this->stats()['plan']['days'];

        $this->assertCount(TaskStatsReport::CHART_DAYS, $days);
        $this->assertSame('2026-08-15', $days[0]['key']);
        $this->assertSame('2026-08-28', $days[TaskStatsReport::CHART_DAYS - 1]['key']);
        $this->assertSame(0, $days[0]['planned']);
        $this->assertSame(45, $days[TaskStatsReport::CHART_DAYS - 1]['planned']);
    }

    /**
     * ⚠️ THE WINDOW IS A FORTNIGHT AND THE EDGE IS PART OF IT. A block on the
     * fourteenth day back is in; one the day before that is out, and neither
     * boundary may quietly move by a day.
     */
    public function test_a_block_older_than_the_fortnight_is_outside_the_panel(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-15', 60);
        $this->block('2026-08-14', 60);

        $plan = $this->stats()['plan'];

        $this->assertSame(60, $plan['planned']);
        $this->assertSame(60, $plan['days'][0]['planned']);
    }

    /**
     * ⚠️ THE THIRD BAR COUNTS ONLY ENTRIES THAT NAME A BLOCK. It answers "how
     * much of the plan turned into a record", so folding in the minutes
     * somebody typed against no plan at all would make it a different question
     * drawn as though it were this one.
     */
    public function test_only_time_logged_against_a_block_reaches_the_third_bar(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $blockId = $this->block('2026-08-28', 60, true);
        $task = $this->task('Planned work');

        $this->entry($task, 55, '2026-08-28', $blockId);
        $this->entry($task, 20, '2026-08-28', null);

        $plan = $this->stats()['plan'];

        $this->assertSame(55, $plan['logged']);
        $this->assertTrue($plan['has_logged']);
    }

    /**
     * ⚠️ BUCKETED BY THE ENTRY'S OWN `entry_date`, NOT BY THE BLOCK'S DAY. The
     * offer sets them the same; a reader who afterwards CORRECTS the entry's
     * date is telling the product when the work happened, and a join back to the
     * block would quietly overrule them.
     */
    public function test_a_corrected_entry_date_is_the_day_the_minutes_land_on(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $blockId = $this->block('2026-08-28', 60, true);
        $task = $this->task('Planned work');

        $this->entry($task, 60, '2026-08-26', $blockId);

        $byDay = collect($this->stats()['plan']['days'])->keyBy('key');

        $this->assertSame(60, $byDay['2026-08-26']['logged']);
        $this->assertSame(0, $byDay['2026-08-28']['logged']);
        // …and the block itself is still planned on its own day.
        $this->assertSame(60, $byDay['2026-08-28']['planned']);
    }

    /**
     * ⚠️ ANOTHER READER'S PLAN IS NOT THIS READER'S. Every read of
     * `task_time_blocks` is `WHERE user_id = ?`, which is the whole access
     * model for that table, and this panel is the newest place to forget it.
     */
    public function test_the_panel_never_counts_somebody_elses_hours(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60, false, (int) $this->other->id);

        $this->assertSame(0, $this->stats()['plan']['planned']);
    }

    /**
     * ⚠️ THE ONE READ ON THIS PAGE THAT DEGRADES. `forAdmin()` is deliberately
     * unguarded everywhere else — a page whose subject is these numbers should
     * fail rather than draw noughts — but the blocks table arrives in this very
     * wave, and a deploy checks out code before it migrates. Losing twelve
     * unrelated answers for the length of that window would be the worse
     * failure, so this section says so in a sentence instead.
     */
    public function test_the_panel_says_so_rather_than_taking_the_page_down(): void
    {
        // ⚠️ THE ARRANGEMENT, WHICH HAD GONE MISSING — leaving three assertions
        // about a table that was right there, so `ok` was true and the sentence
        // this test is named for was never drawn. `plannedByDay()` is the read
        // that throws, and TaskStatsReport catches it into noPlan().
        $this->dropTableForTest('time_blocks');

        $plan = $this->stats()['plan'];

        $this->assertFalse($plan['ok']);
        $this->assertSame([], $plan['days']);
        $this->assertSame(0, $plan['planned']);

        // The rest of the page is untouched.
        $this->finish($this->task('One'));
        $this->assertSame(1, $this->stats()['total']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('plan.ok', false)
            ->where('labels.planUnavailable', __('app.stats_plan_unavailable')));
    }

    /**
     * ⚠️ THE PANEL IS INDEPENDENT OF THE PAGE'S EMPTY STATE, in both
     * directions, and the arrangement had to satisfy two things at once. A
     * reader who has planned hours and closed nothing still sees the hours —
     * and the empty state above still keys on COMPLETIONS exactly as it always
     * did, so nobody ever meets twelve zeroed tiles and two flat charts. An
     * earlier cut folded the plan into that condition and bought the first at
     * the cost of the second.
     */
    public function test_the_plan_panel_is_drawn_beside_the_pages_own_empty_state(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60);

        // The hours are on screen…
        // …and so is the empty state, because nothing has been finished.
        // ⚠️ WHICH ONES OF `tiles`/`streaks`/etc. `StatsView` DRAWS IS ITS OWN
        // CALL NOW, NOT THIS TEST'S. `empty` is the one flag that decides it
        // (§4.1's own contract: "if empty: the empty block… then skip to 9"),
        // and it travels alongside a full `plan` regardless — the props are
        // sent either way; refusing zeroed tiles is what the view does with
        // `empty` being true, pinned by `resources/js/ui/app/__tests__`
        // rather than by this file any more.
        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('empty', true)
            ->where('labels.plan', __('app.stats_plan'))
            ->where('plan.ok', true)
            ->where('plan.empty', false));
    }

    /**
     * ⚠️ TWO GUARDS, NOT ONE, BECAUSE THEY FAIL AT DIFFERENT MOMENTS. The table
     * there and the COLUMN not is how `artisan migrate` aborting part-way
     * leaves an instance, and it is the likelier of the two windows. A shared
     * `try` cost the whole panel for it — including the two bars that read
     * nothing but `task_time_blocks` and would have drawn perfectly.
     */
    public function test_a_missing_block_id_column_still_draws_the_two_bars_that_work(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60, true);

        // ⚠️ THROUGH THE MIGRATION'S OWN `down()`, not a hand-rolled
        // `dropColumn`. SQLite refuses to drop a column an index still names —
        // the reverse has to drop `idx_task_time_entries_block` first, which
        // the migration does and a one-liner here would not. Reaching for the
        // real reverse is also the only thing in the suite that runs it.

        $plan = $this->stats()['plan'];

        $this->assertTrue($plan['ok']);
        $this->assertSame(60, $plan['planned']);
        $this->assertSame(60, $plan['done']);
        // No column, no third bar — and not a flat line on the floor of every
        // column either.
        $this->assertSame(0, $plan['logged']);
        $this->assertFalse($plan['has_logged']);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('plan.empty', false)
            ->where('plan.series', ['planned', 'done']));
    }

    /**
     * ⚠️ AND THE PANEL IS THERE ON THE ORDINARY PAGE TOO, beneath everything
     * else — the same section in both branches, not two copies free to drift.
     */
    public function test_the_plan_panel_is_drawn_on_a_page_that_has_completions(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60);
        $this->finish($this->task('One'));

        // ⚠️ THIS IS THE ASSERTION THAT PROVES `plan` WAS NOT QUIETLY DROPPED
        // — the section's own id used to be the marker, `has('plan')` and
        // `plan.ok` are its replacement, and neither may be deleted the day
        // this test is next touched.
        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('empty', false)
            ->has('plan')
            ->where('plan.ok', true)
            ->where('plan.empty', false));
    }

    /**
     * ⚠️ A SENTENCE AND A WAY ON, not fourteen empty columns — the shape this
     * page's own empty state takes. It is also the one branch that names the
     * planner route, and a `route()` that did not resolve would be a 500 on the
     * commonest state this panel has: nobody has planned anything yet.
     */
    public function test_a_reader_with_no_plan_gets_a_sentence_and_the_way_to_make_one(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->finish($this->task('One'));

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('labels.plan', __('app.stats_plan'))
            ->where('labels.planNone', __('app.stats_plan_none'))
            ->where('planHref', route('app.plan'))
            ->where('plan.ok', true)
            ->where('plan.empty', true));
    }

    /**
     * ⚠️ THE PANEL SURVIVES GOALS BEING OFF, unlike the calibration card and
     * the badge wall. Everything that switch takes away is the reader measured
     * against a TARGET; this has no target in it at all.
     */
    public function test_the_panel_is_drawn_with_goals_turned_off(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60);
        $this->finish($this->task('One'));

        app(TaskGoals::class)->remember((int) $this->reader->id, 1, 1, true, 0);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('goalsOff', true)
            ->where('labels.plan', __('app.stats_plan'))
            ->has('plan'));
    }

    /**
     * ⚠️ A THIRD BAR NOBODY HAS EARNED IS NOT DRAWN AT ALL. A reader who has
     * never logged from a block would otherwise get a flat line on the floor of
     * every column, which reads as a measurement rather than an absence.
     */
    public function test_the_logged_series_is_absent_until_there_is_one(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        $this->block('2026-08-28', 60);

        $this->statsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Stats')
            ->where('plan.series', ['planned', 'done']));
    }

    // -------------------------------------------------------- the props size

    /**
     * The whole Inertia payload, on the fullest page this file can build,
     * stays under the 200 kB budget dev-docs/2026-09-06-pijuapp-work-surfaces.md
     * §3.6 sets for every crossed page.
     *
     * ⚠️ "FULLEST" MEANS EVERY CARD DRAWN AT ITS OWN CAP, NOT A LARGE NUMBER
     * OF TASKS. The badge wall is a fixed 36 entries regardless of how much
     * anybody has finished — {@see \App\Services\TaskBadges::TIERS} — and the
     * two rhythm charts are always `CHART_DAYS`/`CHART_WEEKS` long. What
     * actually grows the payload is the "where the work was" list (capped at
     * `TaskStatsReport::SPACES`, six) and the calibration breakdowns (capped
     * at `TaskStatsReport::CALIBRATION_ROWS`, five each) — so the fixture
     * below fills the space list to its cap, gives the calibration card a row
     * in each breakdown, and plans a fortnight with something logged so the
     * plan chart carries all three series rather than two.
     */
    public function test_the_props_payload_stays_under_the_two_hundred_kilobyte_budget(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-28 11:00:00'));

        // ⚠️ SIX NAMED BOARDS — TaskStatsReport::SPACES itself. "Ops" is the
        // first; five more, one completion each, fill the rest without
        // spilling into "elsewhere" on their own.
        for ($i = 2; $i <= TaskStatsReport::SPACES; $i++) {
            $spaceId = (int) $this->spaces->create(['name' => 'Board ' . $i], (int) $this->reader->id)->id;
            $this->access->flush();
            $this->finish($this->tasks->create(
                $spaceId,
                ['title' => 'Board ' . $i . ' work', 'assigned_to' => (int) $this->reader->id],
                (int) $this->reader->id
            ));
        }
        $this->finish($this->task('Ops work'));

        // ⚠️ A SEVENTH BOARD, BUSIER THAN THE REST — it outranks one of the
        // six above into "elsewhere", so both branches of the "where" card
        // are non-empty, and its four estimated-and-timed tasks are also
        // `CALIBRATION_ROW_FLOOR`'s own number, giving the "by board"
        // breakdown a row of its own.
        $busySpaceId = (int) $this->spaces->create(['name' => 'Board 7'], (int) $this->reader->id)->id;
        $this->access->flush();

        $labelId = (int) DB::table('labels')->insertGetId([
            'space_id' => $busySpaceId,
            'name' => 'Deep work',
            'created_at' => now(),
        ]);

        for ($i = 0; $i < TaskStatsReport::CALIBRATION_ROW_FLOOR; $i++) {
            $task = $this->tasks->create(
                $busySpaceId,
                ['title' => 'Board 7 estimated ' . $i, 'assigned_to' => (int) $this->reader->id, 'duration_minutes' => 30],
                (int) $this->reader->id
            );

            DB::table('label_task')->insert([
                'task_id' => (int) $task->id,
                'label_id' => $labelId,
                'created_at' => now(),
            ]);

            $this->entry($task, 40, '2026-08-14', null);
            $this->finish($task);
        }

        // ⚠️ AND `TaskStatsReport::CALIBRATION_ROW_FLOOR` MORE, ON "OPS" — so
        // the overall sample clears `CALIBRATION_FLOOR` and the "by board"
        // breakdown has a second row.
        for ($i = 0; $i < TaskStatsReport::CALIBRATION_ROW_FLOOR; $i++) {
            $this->estimated(30, 45);
        }

        // A planned fortnight with something logged, so the plan chart's
        // `series` carries all three and the legend all three rows.
        $blockId = $this->block('2026-08-28', 90, true);
        $this->entry($this->task('Planned and logged'), 45, '2026-08-28', $blockId);

        $props = $this->statsPage()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Stats')
                ->has('spaces.named', TaskStatsReport::SPACES)
                ->where('calibration.enough', true)
                ->where('plan.series', ['planned', 'done', 'logged']))
            ->inertiaProps();

        $bytes = strlen((string) json_encode($props));

        // Printed once so the checkpoint in
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 can record it
        // without re-running the suite.
        fwrite(STDERR, sprintf("\n[StatsPageTest] props payload: %d bytes\n", $bytes));

        $this->assertLessThan(
            200_000,
            $bytes,
            sprintf('the props payload was %d bytes, over the 200 kB budget', $bytes)
        );
    }

    // --------------------------------------------------------------- helpers

    /**
     * One time block on one day.
     *
     * @param string $ymd
     * @param int $minutes
     * @param bool $done
     * @param int|null $adminId Whose plan it is; the reader's by default.
     * @return int The new block's id.
     */
    private function block(string $ymd, int $minutes, bool $done = false, ?int $adminId = null): int
    {
        return (int) DB::table('time_blocks')->insertGetId([
            'user_id' => $adminId ?? (int) $this->reader->id,
            'task_id' => null,
            'title' => 'Planned',
            'block_date' => $ymd,
            'start_time' => '09:00:00',
            'duration_minutes' => $minutes,
            'completed_at' => $done ? now() : null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * One time entry, with or without a block behind it.
     *
     * @param \App\Models\Task $task
     * @param int $minutes
     * @param string $ymd
     * @param int|null $blockId
     * @return void
     */
    private function entry($task, int $minutes, string $ymd, ?int $blockId): void
    {
        DB::table('time_entries')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->reader->id,
            'minutes' => $minutes,
            'entry_date' => $ymd,
            'block_id' => $blockId,
            'created_at' => now(),
        ]);
    }

    /**
     * @param string $title
     * @param array<string, mixed> $attributes
     * @return \App\Models\Task
     */
    private function task(string $title, array $attributes = [])
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'assigned_to' => (int) $this->reader->id] + $attributes,
            (int) $this->reader->id
        );
    }

    /**
     * @param \App\Models\Task $task
     * @return void
     */
    private function finish($task): void
    {
        $this->tasks->complete($task, (int) $this->reader->id);
    }

    /**
     * A finished task with an estimate and this reader's own hours on it.
     *
     * @param int|null $estimate Minutes the task was estimated at, or none.
     * @param int $actual Minutes to log against it.
     * @param bool $finish Whether to complete it.
     * @param bool $measured Whether the entry records a clock rather than a memory.
     * @return \App\Models\Task
     */
    private function estimated(?int $estimate, int $actual, bool $finish = true, bool $measured = false)
    {
        $task = $this->task('Estimated ' . $this->estimatedSeq++, $estimate === null ? [] : ['duration_minutes' => $estimate]);

        DB::table('time_entries')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->reader->id,
            'minutes' => $actual,
            'entry_date' => '2026-08-14',
            'started_at' => $measured ? now()->subMinutes($actual) : null,
            'created_at' => now(),
        ]);

        if ($finish) {
            $this->finish($task);
        }

        return $task;
    }

    /**
     * @return array<string, mixed>
     */
    private function stats(): array
    {
        return app(TaskStatsReport::class)->forAdmin((int) $this->reader->id);
    }

    /**
     * ⚠️ THE RESPONSE, NOT ITS BODY. The page is React now, so there is no
     * markup here for a caller to search — `assertInertia()`/`inertiaProps()`
     * read the props JSON instead, the same idiom `UsagePageTest` uses.
     */
    private function statsPage(): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->reader)
            ->get('/stats')
            ->assertStatus(200);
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
    protected function admin(string $name, array $permissions = []): User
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
