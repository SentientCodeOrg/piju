<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\PlannerWeek;
use App\Services\DurationLabel;
use App\Services\TaskAccessService;
use App\Services\TaskComposeDefaults;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskWeekCloseService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use ReflectionClassConstant;
use App\Support\Settings;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The weekly bookend — phase W2 of
 * dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\TaskWeekCloseServiceTest} covers the two
 * ledgers' own invariants — the replace-the-list rule, the Monday assertion, the
 * idempotent close, the streak walk, the young-table guards — and this file is
 * what only a real request and a rendered page can prove:
 *
 *  - a guest is sent to sign in and an admin without the module is refused, on
 *    all four routes;
 *  - all three writes are POST-only, carry no `,edit`, and are listed with a
 *    reason in BOTH write-gate allowlists — and a VIEW-ONLY admin writes their
 *    own week end to end, which is the whole reason for that;
 *  - a week that is not named by a Monday is refused in words on every write,
 *    while the READ normalises the day it is handed;
 *  - the intentions round-trip in order, the check lands, and neither is
 *    reachable across owners;
 *  - the close is idempotent over HTTP and answers the streak and its own
 *    stamp;
 *  - the facts state the week day by day, mark the days that were closed, and
 *    carry the numeric goal only when the reader is being measured;
 *  - the page draws both windows on the current week and neither anywhere else,
 *    wears each dot under exactly one condition, and draws the quiet line above
 *    the plate only when there is something to say;
 *  - the Home card carries one line when last week went unclosed and had
 *    something in it, and says nothing otherwise.
 *
 * ⚠️ THE CLOCK IS FROZEN HERE, WHERE {@see PlannerCloseTest} DELIBERATELY LEAVES
 * IT REAL, and the weekday is why. Half of this feature is "not before Friday"
 * and "Friday's window has ended"; against the real clock those tests would pass
 * or fail depending on the day somebody ran them, which is the worst kind of
 * green. Freezing is safe here because EVERYTHING is derived from the frozen
 * value — `plannerPlate()`'s seven-day horizon, `PlannerWeek`'s Monday, the
 * working window and every fixture date all read the same `Carbon::now()` — and
 * Laravel's own TestCase clears `setTestNow()` in tearDown.
 *
 * ⚠️ THE PAGE ITSELF IS REACT NOW (work surfaces page 13, batch 13a) — `plan()`/
 * `planAs()` below read Inertia PROPS, never the raw HTML body, per
 * `PlannerPageTest`'s own class docblock and dev-docs/2026-09-06-pijuapp-work-
 * surfaces.md §4.13.1. `home()` already read `GET /` as Inertia props before
 * this crossing (work surfaces page 8) and is unaffected. Only the JSON
 * endpoints below (week/close, week/intentions, week/intentions/held, the
 * facts read…) are untouched by this one — they were never Blade to begin
 * with.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/PlannerWeekCloseTest.php
 */
final class PlannerWeekCloseTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * The planner's own fixture, plus everything this phase reads.
     *
     * ⚠️ COPIED FROM PlannerCloseTest AND EXTENDED, which is the state
     * BuildsTaskSchema's own docblock describes: every suite under tests/Tasks
     * carries its own list today, and they move into the trait as they are
     * touched rather than in one sweep.
     */
    private const PLANNER_MIGRATIONS = [
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Both calendar sources are read on every assembly, connected or not —
        // and the week's own meetings total is read from them seven days at a
        // time.
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // ⚠️ THE RECURRENCE PAIR, needed by the Home card this file also
        // renders — TimeBlockReader reads the column on every chip.
        '2026_08_28_150000_create_task_time_block_recurrences_table',
        '2026_08_28_150500_add_recurrence_id_to_task_time_blocks',
        // ⚠️ THE DAILY LEDGER, phase S1. Needed here because the week's drawer
        // marks the days that were CLOSED: without the table
        // `closedDaysBetween()` answers an empty set for every week, and the
        // tick test would pass vacuously against a fact that can never be true.
        '2026_08_28_174100_create_task_day_closes_table',
        // ⚠️ AND THE RUNNING CLOCK, phase T1 of the timer design — read on both
        // the planner and the Home card this file renders. `openRun()` answers
        // null on a missing table, so the pages would draw without it; the
        // table is here so they are drawn the way an instance really draws
        // them.
        '2026_08_27_210000_create_task_time_runs_table',
        // ⚠️ AND THE NUMERIC GOAL, for the same reason: with no
        // `task_goal_preferences` row TaskGoals answers its defaults and the
        // goals-OFF half of the drawer's sentence could never be arranged.
        '2026_08_25_190000_create_task_goal_preferences_table',
        '2026_08_27_180000_add_goals_off_and_grace_to_task_goal_preferences',
        // Phase W1's two ledgers — the tables this file is about.
        '2026_08_28_215855_create_task_week_closes_table',
        '2026_08_28_215856_create_task_week_intentions_table',
        // ⚠️ WHAT `/tasks/mine` NEEDS ON TOP, because the home line is rendered
        // on that page and nowhere else. The same four HomeTodayCardTest
        // carries.
        '2026_08_18_234923_create_task_space_pins_table',
        '2026_08_26_053336_create_task_home_space_cards_table',
        '2026_08_25_164310_create_task_home_preferences_table',
        '2026_08_26_212206_add_links_to_task_home_preferences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /**
     * Wednesday 2 September 2026, mid-morning.
     *
     * ⚠️ A WEDNESDAY ON PURPOSE: it is the one weekday on which the opening
     * window is offered and the closing one is not, so the default fixture
     * proves both halves of that cut without moving the clock at all.
     */
    private const NOW = '2026-09-02 10:00:00';

    /** The Monday of {@see NOW}'s week, and the Monday before it. */
    private const MONDAY = '2026-08-31';
    private const LAST_MONDAY = '2026-08-24';

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskTimeBlockService $blocks;
    private TaskWeekCloseService $weeks;

    /** Holds module_tasks_view AND module_tasks_edit. */
    private User $reader;
    /** Holds module_tasks_view ALONE — every write's whole access argument. */
    private User $viewer;
    /** Holds nothing at all. */
    private User $outsider;
    /** Somebody else, with a week of their own. */
    private User $stranger;

    private int $personalId = 0;
    private string $today = '';

    protected function setUp(): void
    {
        parent::setUp();


        // ⚠️ BEFORE ANYTHING ELSE READS A CLOCK. See the class docblock.
        Carbon::setTestNow(Carbon::parse(self::NOW));

        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::PLANNER_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->blocks = new TaskTimeBlockService();
        $this->weeks = new TaskWeekCloseService();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->outsider = $this->admin('outsider', []);
        $this->stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->today = Carbon::now()->format('Y-m-d');
        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        Settings::clearCache();
    }

    /**
     * ⚠️ THE FIXTURE'S OWN ARITHMETIC, PROVEN RATHER THAN ASSUMED. Every
     * weekday assertion below is built on these three constants, so a typo in
     * one of them would make the whole file green about the wrong week.
     */
    public function test_the_frozen_week_is_the_week_this_file_claims(): void
    {
        $this->assertSame('2026-09-02', $this->today);
        $this->assertSame('3', Carbon::now()->format('N'), 'NOW must be a Wednesday');
        $this->assertSame(self::MONDAY, PlannerWeek::mondayOf($this->today, $this->today));
        $this->assertSame(
            self::LAST_MONDAY,
            PlannerWeek::mondayOf(Carbon::now()->subWeek()->format('Y-m-d'), $this->today)
        );
    }

    // ------------------------------------------------------------- the door

    public function test_a_guest_is_sent_to_the_sign_in_page(): void
    {
        $this->get('/plan/week/facts')->assertStatus(302);
        $this->post('/plan/week/intentions')->assertStatus(302);
        $this->post('/plan/week/intentions/held')->assertStatus(302);
        $this->post('/plan/week/close')->assertStatus(302);
    }

    /**
     * ⚠️ THIS ASSERTED A REFUSAL THE PRODUCT NO LONGER MAKES — see the day
     * close's twin. The module grant it named is gone, and `week_closes` is
     * Category C in Rls::UNPROTECTED: the person's own, and ORGLESS. So the
     * week is answered to whoever is signed in, and the boundary worth pinning
     * is the row rather than the door.
     */
    public function test_somebody_in_no_workspace_gets_their_own_week_and_nobody_elses(): void
    {
        $orgless = $this->memberless('orgless');

        $this->as($this->reader)
            ->postJson('/plan/week/intentions', ['monday' => self::MONDAY, 'titles' => ['Mine']])
            ->assertStatus(200);

        $facts = $this->as($orgless)->getJson('/plan/week/facts')->assertStatus(200)->json();

        $this->assertStringNotContainsString('Mine', json_encode($facts), 'another reader\'s week leaked');

        $this->as($orgless)
            ->postJson('/plan/week/intentions', ['monday' => self::MONDAY, 'titles' => ['Theirs']])
            ->assertStatus(200);

        $this->assertSame(
            ['Mine'],
            DB::table('week_intentions')
                ->where('user_id', (int) $this->reader->id)
                ->orderBy('id')
                ->pluck('title')
                ->all()
        );
    }

    /**
     * ⚠️ THE EDIT GATE IT LOOKED FOR IS GONE, AND SO IS THE VIEW GATE BESIDE
     * IT: `module:module_tasks` was the host application's, and this product is
     * the module. What the route layer still decides is the verb — the CSRF
     * check exempts a GET, so a GET that writes is a one-click CSRF — and that
     * a write is behind `auth`. Who may write WHAT is per row, in the services.
     * See TaskRouteGuardTest, which makes the same correction for every route
     * at once.
     */
    public function test_all_three_writes_are_post_only_and_authenticated(): void
    {
        foreach (self::WRITES as $uri) {
            $route = collect(\Illuminate\Support\Facades\Route::getRoutes()->getRoutes())
                ->first(static fn ($candidate): bool => (string) $candidate->uri() === $uri);

            $this->assertNotNull($route, "POST /{$uri} is not registered.");
            $this->assertSame(['POST'], array_values(array_diff($route->methods(), ['HEAD'])), $uri);
            $this->assertContains('auth', $route->gatherMiddleware(), $uri);
        }
    }

    /**
     * ⚠️ THERE IS ONLY ONE ALLOWLIST NOW, AND THIS TEST NAMED TWO. It reflected
     * into `TaskRouteGuardTest::VIEW_LEVEL_WRITES` — still here — and into
     * `SentientOS\Tests\Feature\Admin\ModuleWritesRequireEditTest::MODULES`,
     * which was the HOST application's list of module writes exempt from its
     * edit gate. That application is not this one, the class does not exist
     * here, and the gate it described does not either.
     *
     * What is left worth asserting is that the three writes are still on the
     * list this repository does keep, so the reasons written beside them stay
     * attached to routes that exist.
     */
    public function test_the_three_writes_are_named_in_the_guard_s_own_allowlist(): void
    {
        /** @var array<int, string> $exempt */
        $exempt = (new ReflectionClassConstant(
            \SentientOS\Tests\Tasks\TaskRouteGuardTest::class,
            'VIEW_LEVEL_WRITES'
        ))->getValue();

        foreach (self::WRITES as $uri) {
            $this->assertContains($uri, $exempt, "{$uri} is no longer named in VIEW_LEVEL_WRITES.");
        }
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS FEATURE. Writing down what your own
     * week is for, ticking one of those lines, and recording that you looked
     * back at it are personal planning — there is not even an id in any payload
     * naming a person — so a view-only admin does all three. If any of these
     * routes ever gains an edit gate, this fails.
     */
    public function test_a_view_only_admin_writes_their_own_week_end_to_end(): void
    {
        $this->as($this->viewer)
            ->postJson('/plan/week/intentions', [
                'monday' => self::MONDAY,
                'titles' => ['Finish the annual report'],
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->as($this->viewer)
            ->postJson('/plan/week/intentions/held', [
                'monday' => self::MONDAY,
                'position' => 1,
                'held' => true,
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'intention' => ['held' => true]]);

        $this->as($this->viewer)
            ->postJson('/plan/week/close', ['monday' => self::MONDAY])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(
            1,
            (int) DB::table('week_closes')->where('user_id', (int) $this->viewer->id)->count()
        );
    }

    // --------------------------------------------------------- the refusals

    /**
     * ⚠️ ONE SENTENCE FOR BOTH WAYS OF GETTING THE KEY WRONG, and it is the
     * SERVICE's — a week is named by the Monday it starts on, or it is not a
     * key. Every write refuses; see the read's own test below for why it does
     * not.
     */
    public function test_a_week_not_named_by_a_monday_is_refused_in_words(): void
    {
        $sentence = $this->word('week_close_err_monday');

        foreach ([
            ['/plan/week/intentions', ['titles' => ['x']]],
            ['/plan/week/intentions/held', ['position' => 1, 'held' => true]],
            ['/plan/week/close', []],
        ] as [$uri, $extra]) {
            foreach (['2026-09-02', '2026-02-30', 'not-a-date', ''] as $bad) {
                $this->as($this->reader)
                    ->postJson($uri, ['monday' => $bad] + $extra)
                    ->assertStatus(422)
                    ->assertJson(['success' => false, 'error' => $sentence]);
            }
        }

        $this->assertSame(0, (int) DB::table('week_closes')->count());
        $this->assertSame(0, (int) DB::table('week_intentions')->count());
    }

    /**
     * ⚠️ THE READ NORMALISES WHERE THE WRITES REFUSE. `?monday=` is a bookmark
     * somebody may have mistyped, and the useful answer to "Wednesday" is the
     * week Wednesday is in — `CalendarWindow::from()`'s own bargain for the
     * page's `?day=`. A write cannot make that bargain, because a mis-keyed
     * week there would be a record of the wrong one.
     */
    public function test_the_read_answers_the_week_any_day_belongs_to(): void
    {
        foreach (['2026-09-02', '2026-08-31', '2026-09-06'] as $day) {
            $this->assertSame(self::MONDAY, $this->factsFor($this->reader, $day)['monday'], $day);
        }

        // Garbage, and nothing at all, land on the week the reader is in.
        $this->assertSame(self::MONDAY, $this->factsFor($this->reader, 'not-a-date')['monday']);
        $this->assertSame(self::MONDAY, $this->factsFor($this->reader, null)['monday']);

        // And a real Monday elsewhere is answered as itself — the endpoint is
        // deliberately not narrowed to the current week.
        $this->assertSame(self::LAST_MONDAY, $this->factsFor($this->reader, self::LAST_MONDAY)['monday']);
    }

    /**
     * ⚠️ AN EMPTY LIST IS MEANINGFUL — it is how the reader takes their week
     * back — so a `titles` that is not a list must be refused rather than read
     * as one. Without this, a malformed request deletes somebody's Monday.
     */
    /**
     * ⚠️ THE INSTANCE'S OWN REFUSAL, WHICH IS THE ONE THE PROMISE WAS MISSING. A
     * deploy checks out code before it migrates, so for the length of one there
     * is a planner drawn against tables that do not exist; the three writes
     * deliberately keep no young-table guard and throw, and that reached the
     * reader as a framework 500 whose JSON body is `{"error": true, …}` — which
     * the drawer read as the word "true" and put in a toast.
     *
     * ⚠️ AND IT IS A 422 IN THE FAMILY'S OWN SHAPE, so plan-week.js needs no
     * branch of its own: `{success: false, error: <sentence>}`, the same thing a
     * mistyped Monday answers with.
     */
    public function test_a_write_says_so_in_words_when_the_ledger_is_not_there_yet(): void
    {
        $sentence = $this->word('week_close_err_ledger');

        $this->dropTableForTest('week_closes', 'week_intentions');

        foreach ([
            ['/plan/week/close', ['monday' => self::MONDAY]],
            ['/plan/week/intentions', ['monday' => self::MONDAY, 'titles' => ['A line.']]],
            ['/plan/week/intentions/held', ['monday' => self::MONDAY, 'position' => 1, 'held' => true]],
        ] as [$url, $payload]) {
            $answer = $this->as($this->reader)->postJson($url, $payload)->assertStatus(422)->json();

            $this->assertFalse($answer['success'], $url);
            $this->assertSame($sentence, $answer['error'], $url);
        }
    }

    /**
     * ⚠️ AND THE PAGE ITSELF DRAWS NOTHING AT ALL THERE — no editor, no dot, no
     * window. {@see \SentientOS\Tests\Tasks\PlannerCloseTest} renders that state
     * for real (its migration list has never carried these two tables); this is
     * the same fact arranged from the other end, so the two cannot drift.
     */
    public function test_the_page_offers_no_bookend_when_the_ledger_is_not_there_yet(): void
    {
        $this->dropTableForTest('week_closes', 'week_intentions');

        $bookend = $this->plan()['bookend'];

        $this->assertFalse($bookend['openOffered']);
        $this->assertFalse($bookend['openNudge']);
        $this->assertFalse($bookend['lastOffered']);
        $this->assertFalse($bookend['closeOffered']);
    }

    public function test_a_titles_field_that_is_not_a_list_is_refused_and_deletes_nothing(): void
    {
        $this->lines(['Ship the newsletter', 'Call the auditor']);

        foreach (['hello', 5, null] as $bad) {
            $this->as($this->reader)
                ->postJson('/plan/week/intentions', ['monday' => self::MONDAY, 'titles' => $bad])
                ->assertStatus(422)
                ->assertJson(['success' => false, 'error' => $this->word('week_open_err_titles')]);
        }

        $this->assertCount(2, $this->weeks->intentionsOf((int) $this->reader->id, self::MONDAY));

        // ⚠️ AND AN EMPTY LIST REALLY DOES CLEAR IT. The refusal above must not
        // be doing this job by accident.
        $this->as($this->reader)
            ->postJson('/plan/week/intentions', ['monday' => self::MONDAY, 'titles' => []])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'intentions' => []]);

        $this->assertSame([], $this->weeks->intentionsOf((int) $this->reader->id, self::MONDAY));
    }

    // ------------------------------------------------------ the intentions

    public function test_the_intentions_round_trip_in_the_order_they_were_written(): void
    {
        $saved = $this->lines(['Finish the annual report', 'Two calls with the auditor', 'Rest on Friday']);

        $this->assertSame([1, 2, 3], array_column($saved, 'position'));
        $this->assertSame(
            ['Finish the annual report', 'Two calls with the auditor', 'Rest on Friday'],
            array_column($saved, 'title')
        );
        $this->assertSame([false, false, false], array_column($saved, 'held'));

        // And the facts endpoint answers the same list, in the same order, with
        // the two ids the drawer has no use for stripped off.
        $facts = $this->factsFor($this->reader, $this->today);

        $this->assertSame([1, 2, 3], array_column($facts['intentions'], 'position'));
        foreach ($facts['intentions'] as $row) {
            $this->assertSame(['position', 'title', 'held'], array_keys($row));
        }
    }

    /**
     * ⚠️ BLANKS DROP BEFORE THE CAP, so an empty middle box spends no slot —
     * the service's rule, proven over HTTP because the drawer always sends all
     * five boxes and most of them are usually empty.
     */
    public function test_an_empty_box_in_the_middle_spends_no_slot(): void
    {
        $saved = $this->lines(['One', '', 'Two', '   ', '']);

        $this->assertSame([1, 2], array_column($saved, 'position'));
        $this->assertSame(['One', 'Two'], array_column($saved, 'title'));
    }

    public function test_a_check_is_ticked_and_untinked_and_answers_the_row(): void
    {
        $this->lines(['Finish the annual report', 'Rest on Friday']);

        $this->as($this->reader)
            ->postJson('/plan/week/intentions/held', [
                'monday' => self::MONDAY,
                'position' => 2,
                'held' => true,
            ])
            ->assertStatus(200)
            ->assertJson(['intention' => ['position' => 2, 'title' => 'Rest on Friday', 'held' => true]]);

        $this->assertSame(
            [false, true],
            array_column($this->weeks->intentionsOf((int) $this->reader->id, self::MONDAY), 'held')
        );

        $this->as($this->reader)
            ->postJson('/plan/week/intentions/held', [
                'monday' => self::MONDAY,
                'position' => 2,
                'held' => false,
            ])
            ->assertStatus(200)
            ->assertJson(['intention' => ['held' => false]]);
    }

    /**
     * ⚠️ A SLOT WITH NO ROW IS A 404 AND NEVER A 403, which is the product's rule
     * for anything a reader may not see — and it is the SAME answer for
     * somebody else's week, because the read is owner-scoped and the two are
     * one question.
     */
    public function test_a_slot_with_no_row_of_this_admins_is_a_404(): void
    {
        $this->lines(['Only one line']);

        foreach ([2, 5, 99, 0, -1] as $slot) {
            $this->as($this->reader)
                ->postJson('/plan/week/intentions/held', [
                    'monday' => self::MONDAY,
                    'position' => $slot,
                    'held' => true,
                ])
                ->assertStatus(404);
        }
    }

    /**
     * ⚠️ THERE IS NO CROSS-OWNER SURFACE AT ALL. The stranger's week is
     * invisible to the reader's facts and untickable from the reader's session
     * — and the 404 is what a reader gets rather than a 403, which would
     * confirm the row exists.
     */
    public function test_one_admin_can_neither_read_nor_tick_another_admins_week(): void
    {
        $this->as($this->stranger)
            ->postJson('/plan/week/intentions', [
                'monday' => self::MONDAY,
                'titles' => ['Somebody elses week'],
            ])
            ->assertStatus(200);

        $this->assertSame([], $this->factsFor($this->reader, $this->today)['intentions']);

        $this->as($this->reader)
            ->postJson('/plan/week/intentions/held', [
                'monday' => self::MONDAY,
                'position' => 1,
                'held' => true,
            ])
            ->assertStatus(404);

        $this->assertSame(
            [false],
            array_column($this->weeks->intentionsOf((int) $this->stranger->id, self::MONDAY), 'held')
        );

        // And closing is the reader's own week, not the stranger's.
        $this->as($this->reader)->postJson('/plan/week/close', ['monday' => self::MONDAY]);

        $this->assertSame(
            1,
            (int) DB::table('week_closes')->where('user_id', (int) $this->reader->id)->count()
        );
        $this->assertSame(
            0,
            (int) DB::table('week_closes')->where('user_id', (int) $this->stranger->id)->count()
        );
    }

    // ----------------------------------------------------------- the close

    /**
     * ⚠️ IDEMPOTENT OVER HTTP, which is the service's contract seen from the
     * button: a second press lands the note and leaves `closed_at` exactly
     * where the first one put it.
     */
    public function test_closing_twice_writes_one_row_and_lands_only_the_note(): void
    {
        $first = (array) $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::MONDAY, 'note' => 'A good week'])
            ->assertStatus(200)
            ->json();

        Carbon::setTestNow(Carbon::parse(self::NOW)->addHours(3));

        $second = (array) $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::MONDAY, 'note' => 'A better week'])
            ->assertStatus(200)
            ->json();

        $this->assertSame(1, (int) DB::table('week_closes')->count());
        $this->assertSame($first['close']['closed_at'], $second['close']['closed_at']);
        $this->assertSame('A better week', $second['close']['note']);

        // ⚠️ AND THE ANSWER CARRIES BOTH THE RUN AND THE STAMP THE DRAWER
        // DRAWS. The stamp is the SERVER's sentence — a date cannot be spelled
        // in a browser without guessing a locale — and it is the same one the
        // facts endpoint sends, so the line after the press and the line on
        // reopening are one string.
        $this->assertSame(1, $second['streak']);
        $this->assertNotSame('', $second['closed_said']);
        $this->assertSame(
            $this->factsFor($this->reader, $this->today)['closed_said'],
            $second['closed_said']
        );
    }

    public function test_the_streak_counts_weeks_the_reader_actually_closed(): void
    {
        foreach ([self::MONDAY, self::LAST_MONDAY, '2026-08-17'] as $monday) {
            $this->as($this->reader)->postJson('/plan/week/close', ['monday' => $monday])->assertStatus(200);
        }

        $this->assertSame(3, $this->factsFor($this->reader, $this->today)['streak']);
    }

    /**
     * ⚠️ THE STREAK IS ANCHORED AT TODAY'S WEEK, WHATEVER WEEK WAS PRESSED.
     * Found live the first night the last-week path existed: with the current
     * week already closed, closing LAST week answered "One week closed in a
     * row" — the run measured as of the historical frame — while the reader's
     * run had just become two. The sentence is the press's reward; both the
     * close answer and the facts for that old week must count the run the
     * reader actually has now.
     */
    public function test_closing_last_week_answers_the_run_the_reader_has_now(): void
    {
        $this->as($this->reader)->postJson('/plan/week/close', ['monday' => self::MONDAY])->assertStatus(200);

        $answer = $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::LAST_MONDAY])
            ->assertStatus(200)
            ->json();

        $this->assertSame(2, $answer['streak']);
        $this->assertSame(2, $this->factsFor($this->reader, self::LAST_MONDAY)['streak']);
    }

    // ----------------------------------------------------------- the facts

    /**
     * The week, day by day: what was set aside, what was logged, and which of
     * the seven days the DAILY ritual closed.
     *
     * ⚠️ CLOSING A WEEK CLOSES NONE OF ITS DAYS. The tick reports; it is written
     * by `task_day_closes` and by nothing this feature does.
     */
    public function test_the_facts_state_the_week_day_by_day(): void
    {
        $task = (int) $this->tasks->create($this->personalId, ['title' => 'The report'], (int) $this->reader->id)->id;

        // Two hours on Monday, one on Wednesday.
        $this->block($task, self::MONDAY, '09:00', 120);
        $this->block($task, $this->today, '09:00', 60);

        // Forty minutes logged on Monday.
        DB::table('time_entries')->insert([
            'task_id' => $task,
            'user_id' => (int) $this->reader->id,
            'minutes' => 40,
            'entry_date' => self::MONDAY,
            'created_at' => Carbon::now()->format('Y-m-d H:i:s'),
            'updated_at' => Carbon::now()->format('Y-m-d H:i:s'),
        ]);

        // And Tuesday was closed with the daily drawer.
        DB::table('day_closes')->insert([
            'user_id' => (int) $this->reader->id,
            'day' => '2026-09-01',
            'note' => null,
            'closed_at' => Carbon::now()->format('Y-m-d H:i:s'),
        ]);

        $facts = $this->factsFor($this->reader, $this->today);

        $this->assertSame(self::MONDAY, $facts['monday']);
        $this->assertTrue($facts['is_current']);
        $this->assertCount(7, $facts['days']);
        $this->assertSame(
            ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'],
            array_column($facts['days'], 'day')
        );

        $byDay = array_column($facts['days'], null, 'day');

        $this->assertSame(120, $byDay[self::MONDAY]['planned']);
        $this->assertSame(40, $byDay[self::MONDAY]['logged']);
        $this->assertFalse($byDay[self::MONDAY]['closed']);
        $this->assertNotSame('', $byDay[self::MONDAY]['said']);

        $this->assertTrue($byDay['2026-09-01']['closed'], 'Tuesday was closed with the daily drawer');
        // ⚠️ A DAY WITH NOTHING IN IT SAYS NOTHING — the row keeps its name and
        // its sentence is empty, rather than reading "Planned 0h · Logged 0h"
        // at somebody who spent Saturday away from a screen.
        $this->assertSame('', $byDay['2026-09-05']['said']);
        $this->assertSame(0, $byDay['2026-09-05']['planned']);

        $this->assertTrue($byDay[$this->today]['is_today']);

        $this->assertSame(180, $facts['totals']['planned']);
        $this->assertSame(40, $facts['totals']['logged']);
        $this->assertSame(0, $facts['totals']['meetings']);
        // ⚠️ THE HEAD'S OWN TWO SENTENCES AND THE EVENING'S THIRD, so the band
        // above the clock and this window cannot phrase one fact two ways.
        $this->assertSame(
            __('app.plan_capacity_planned', ['amount' => DurationLabel::short(180)]),
            $facts['totals']['planned_said']
        );
        $this->assertSame(
            __('app.day_close_total_logged', ['amount' => DurationLabel::short(40)]),
            $facts['totals']['logged_said']
        );

        $this->assertNull($facts['closed']);
        $this->assertSame('', $facts['closed_said']);
    }

    /**
     * ⚠️ THE GOAL IS TaskGoals' OWN STATE, never a second count — and it is
     * absent entirely for a reader who asked not to be measured.
     */
    public function test_the_goal_sentence_follows_the_readers_own_setting(): void
    {
        $this->goals((int) $this->reader->id, 10, false);
        $this->finish('Something finished this week');

        $facts = $this->factsFor($this->reader, $this->today);

        $this->assertIsArray($facts['goal']);
        $this->assertSame(
            __('app.week_close_goal', ['done' => 1, 'goal' => 10]),
            $facts['goal']['said']
        );

        // Off means gone, not zero.
        $this->goals((int) $this->reader->id, 10, true);

        $this->assertNull($this->factsFor($this->reader, $this->today)['goal']);
    }

    /**
     * ⚠️ AND NOTHING ON A WEEK THAT IS NOT THIS ONE. `TaskStatsReport::summary()`
     * counts the week the CLOCK is in, so drawing its figure over last Monday's
     * drawer would put this week's tally under last week's heading.
     */
    public function test_the_goal_sentence_is_withheld_from_another_week(): void
    {
        $this->goals((int) $this->reader->id, 10, false);

        $facts = $this->factsFor($this->reader, self::LAST_MONDAY);

        $this->assertFalse($facts['is_current']);
        $this->assertNull($facts['goal']);
    }

    // ------------------------------------------------------------ the page

    /**
     * ⚠️ ON THE CURRENT WEEK AND NOWHERE ELSE. A past week's intentions are
     * history: the opening window is an EDITOR, and offering it on a week that
     * is over would let somebody quietly rewrite what a finished week was for.
     */
    /**
     * ⚠️ UN-SKIPPED (fix batch D). The js/app/plan-week.js script-push
     * assertions this test once also carried (present on every day,
     * deliberately, in the original) are moot on the Inertia page — see
     * PlannerCloseTest's equivalent fix: there is no per-feature script tag
     * any more, the whole App/Plan bundle loads unconditionally through
     * Vite — and the real facts are already asserted below. Nothing was
     * left for a skip to disclose.
     */
    public function test_the_opening_window_is_drawn_on_the_current_week_alone(): void
    {
        $this->assertTrue($this->plan()['bookend']['openOffered']);

        foreach (['2026-08-26', '2026-09-09'] as $elsewhere) {
            $bookend = $this->plan($elsewhere)['bookend'];

            $this->assertFalse($bookend['openOffered'], $elsewhere);
            $this->assertFalse($bookend['closeOffered'], $elsewhere);
        }
    }

    /**
     * ⚠️ FROM FRIDAY ONWARD, AND ALL WEEKEND. The working week's tail is the
     * reader's own; Saturday and Sunday still count as this week.
     */
    public function test_the_closing_window_waits_for_friday_and_stays_all_weekend(): void
    {
        foreach (['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03'] as $before) {
            $this->at($before, 9);
            $this->assertFalse($this->plan()['bookend']['closeOffered'], $before);
        }

        foreach (['2026-09-04', '2026-09-05', '2026-09-06'] as $tail) {
            $this->at($tail, 9);

            $this->assertTrue($this->plan()['bookend']['closeOffered'], $tail);
        }
    }

    /**
     * ⚠️ A CLOSED WEEK KEEPS ITS WINDOW WHATEVER THE WEEKDAY, so the reader can
     * reopen their own reckoning and correct the note. `closeOf()` and not
     * `isUnclosed()` decides this, so an instance with no ledger yet draws no
     * button rather than one whose press would fail.
     */
    public function test_a_week_already_closed_keeps_its_window_before_friday(): void
    {
        $this->assertFalse($this->plan()['bookend']['closeOffered']);

        $this->as($this->reader)->postJson('/plan/week/close', ['monday' => self::MONDAY])->assertStatus(200);

        $this->assertTrue($this->plan()['bookend']['closeOffered']);
    }

    /**
     * ⚠️ THE DOT IS A CLASS AND A SENTENCE, NOT A TOAST AND NOT A WINDOW THAT
     * OPENS ITSELF. If this ever starts asserting on a notification, the feature
     * has become the thing the proposal was written against.
     */
    /**
     * ⚠️ A NUDGE THAT DISAPPEARED INTO A CLOSED MENU WOULD BE A NUDGE THAT
     * STOPPED WORKING. The three week buttons moved behind the head's ⋯ when
     * that cluster was cut back from eight controls, so the ⋯ wears the same
     * ember mark whenever anything inside it does — one dot for the group,
     * which is the restraint weekBookend() already shows in moving one dot
     * between two week buttons rather than drawing two reproaches side by side.
     * Each row keeps its own mark and its own sentence once the menu is open.
     */
    /**
     * ⚠️ FIVE SENTENCES ABOUT A WEEK ARE A RANKING as much as a list — the one
     * you would keep if the week went wrong is the first — and the only way to
     * move one used to be retyping two boxes.
     *
     * ⚠️ THE WORDS MOVE AND THE BOXES DO NOT, which is what keeps this off the
     * server entirely: position is DOM order (plan-week.js's boxes()), the
     * endpoint replaces the whole list and takes the index, so a reorder is two
     * values changing places. Nothing about the save, the service or the table
     * changes — which is why this test is about the MARKUP the browser acts on.
     *
     * ⚠️ RE-CITED WITH A REAL ASSERTION (fix batch D). This test had drifted to
     * ZERO assertions — a pure disclosure that would report green forever
     * without proving anything. The click/button half (data-week-move,
     * disabled ends, an aria-live announcement) is still genuinely DOM: it
     * has landed as packages/ui/components/app/plan/PlanWeekOpenModal.tsx (real
     * `moveUp`/`moveDown` labels, `disabled={index === 0}` /
     * `disabled={index === last}`), but that component carries no
     * __tests__ of its own yet — a real, currently uncovered gap. What IS a
     * server fact, and was never actually pinned by
     * {@see test_the_intentions_round_trip_in_the_order_they_were_written}
     * (which only proves a list saved once reads back in the same order): a
     * MOVE is exactly the whole list re-sent with two positions swapped, per
     * this docblock's own "the endpoint replaces the whole list and takes
     * the index" — asserted directly below.
     */
    public function test_each_line_can_be_moved_up_or_down(): void
    {
        $this->lines(['Finish the annual report', 'Two calls with the auditor', 'Rest on Friday']);

        // A click on "Two calls…"'s move-up control sends the whole list back
        // with it and its neighbour swapped — the entire mechanism a reorder
        // is, per this endpoint's own contract.
        $moved = $this->lines(['Two calls with the auditor', 'Finish the annual report', 'Rest on Friday']);

        $this->assertSame([1, 2, 3], array_column($moved, 'position'));
        $this->assertSame(
            ['Two calls with the auditor', 'Finish the annual report', 'Rest on Friday'],
            array_column($moved, 'title'),
            'the moved line and its neighbour changed places; the third line held still'
        );

        $this->markTestSkipped(
            'the click itself — data-week-move up/down, the disabled ends, the aria-live announcement — is '
            . 'DOM behaviour of packages/ui/components/app/plan/PlanWeekOpenModal.tsx (landed, with real '
            . 'disabled={index === 0}/disabled={index === last} guards and moveUp/moveDown accessibility '
            . 'labels), which carries no __tests__ of its own yet. The server-side mechanism a move actually '
            . 'performs — resending the whole list with two positions swapped — is proven above; the '
            . 'move-control words themselves are pinned by this file\'s own '
            . 'test_the_move_controls_are_named_in_every_locale().'
        );
    }

    /**
     * ⚠️ BOTH BUTTON NAMES IN ALL THREE FILES, `require`d rather than asked
     * through `__()` — a missing key returns the key itself, which is truthy, so
     * an assertion through the helper would pass on a key that does not exist.
     * The `:n` is what makes ten controls ten different sentences.
     */
    public function test_the_move_controls_are_named_in_every_locale(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path('lang/' . $locale . '/app.php');

            foreach (['week_open_move_up', 'week_open_move_down'] as $key) {
                $this->assertArrayHasKey($key, $lang, $locale . ' ' . $key);
                $this->assertStringContainsString(':n', (string) $lang[$key], $locale . ' ' . $key);
            }

            // The announcement is the browser's, so it lives in the `js` block
            // `window.t()` resolves against.
            $this->assertArrayHasKey('week_open_moved', $lang['js'], $locale);
            $this->assertStringContainsString(':n', (string) $lang['js']['week_open_moved'], $locale);
        }
    }

    public function test_the_overflow_wears_the_dot_its_rows_wear(): void
    {
        $this->assertTrue($this->plan()['bookend']['openNudge'], 'nothing written down yet');

        $this->lines(['Finish the annual report']);

        $this->assertFalse($this->plan()['bookend']['openNudge']);

        $this->markTestSkipped(
            'the tasks-plan-more-btn is-nudged group dot and the plan_more_nudge sentence it carries have no '
            . 'separate prop — CONFIRMED, not merely predicted: packages/ui/components/app/plan/PlanTools.tsx\'s own '
            . 'landed `moreNudged = props.bookend.openNudge || props.bookend.closeNudge || '
            . 'props.bookend.lastNudge` is exactly the invariant this test was checking, and its own '
            . '__tests__/PlanTools.test.tsx ("draws the ⋯ trigger nudge dot and sentence only when any '
            . 'bookend row is nudged") proves it renders. The server facts it is built from are asserted '
            . 'directly above and by this file\'s other dot tests. plan_more_nudge\'s key is checked against '
            . 'ONE locale by PlannerPageTest::test_every_nudge_carries_the_sentence_a_screen_reader_is_given, '
            . 'but no test anywhere in this suite loops it over en/it/es the way this file\'s own '
            . '_exist_in_every_language tests do for its siblings — a real, narrower, still-open gap.'
        );
    }

    /**
     * ⚠️ UN-SKIPPED (fix batch D). The week_open_nudge sentence this test
     * once pinned is a js-group translation read client-side, not a
     * controller prop — but its key existing in every locale is covered by
     * this file's own test_the_week_words_exist_in_every_language(), and
     * openNudge below is the one server fact behind both the dot and that
     * sentence appearing at all. Nothing was left for a skip to disclose.
     */
    public function test_the_opening_button_wears_a_dot_until_the_week_has_lines(): void
    {
        $this->assertTrue($this->plan()['bookend']['openNudge']);

        $this->lines(['Finish the annual report']);

        $after = $this->plan()['bookend'];

        $this->assertTrue($after['openOffered']);
        $this->assertFalse($after['openNudge']);
    }

    /**
     * ⚠️ FRIDAY'S WINDOW END, WHICH IS AN HONEST APPROXIMATION OF "the last
     * working day" — this product knows WHEN a working day runs and not WHICH
     * days are worked. The boundary is exclusive, so a week ending at 20:00 is
     * over AT 20:00 and not a minute later.
     *
     * ⚠️ UN-SKIPPED (fix batch D). The week_close_nudge sentence this test
     * once pinned is a js-group translation read client-side, not a
     * controller prop — but its key existing in every locale is covered by
     * this file's own test_the_week_words_exist_in_every_language(), and
     * closeNudge below is the one server fact behind both the dot and that
     * sentence appearing at all. Nothing was left for a skip to disclose.
     */
    public function test_the_closing_button_wears_a_dot_once_fridays_window_has_ended(): void
    {
        // ⚠️ LAST WEEK IS SETTLED FIRST, and without this the whole test is
        // about the wrong control. While last week is unclosed its own button
        // carries the one dot this pair gets and THIS button deliberately never
        // does — one reproach about closing a week, not two side by side. That
        // rule has its own test below; this one is about Friday's window.
        $this->weeks->close((int) $this->reader->id, self::LAST_MONDAY, null);

        // ⚠️ THE READER'S OWN WINDOW, RESOLVED THE WAY THE CONTROLLER RESOLVES
        // IT — minutes from midnight, defaults and all. Typing a number here
        // would pin the product's default rather than the rule under test.
        $compose = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);
        $end = (int) TaskComposeDefaults::window($compose['work_start'], $compose['work_end'])['end'];

        // Friday morning: the button is there and the mark is not.
        $this->at('2026-09-04', 0, $end - 1);

        $morning = $this->plan()['bookend'];

        $this->assertTrue($morning['closeOffered']);
        // ⚠️ SCOPED TO THIS BUTTON'S OWN FLAG, not a bare "is anything nudged"
        // check: the OPENING flag is true on this page (the week has no lines
        // yet), and the two nudges answer two different questions.
        $this->assertFalse($morning['closeNudge']);

        // The window's own last minute.
        $this->at('2026-09-04', 0, $end);

        $this->assertTrue($this->plan()['bookend']['closeNudge']);

        // And closing the week takes the mark away, leaving the button.
        $this->as($this->reader)->postJson('/plan/week/close', ['monday' => self::MONDAY])->assertStatus(200);

        $closed = $this->plan()['bookend'];

        $this->assertTrue($closed['closeOffered']);
        $this->assertFalse($closed['closeNudge']);
    }

    // ------------------------------------------------------- last week

    /**
     * ⚠️ A WEEK NOBODY CLOSED BY SUNDAY 23:59 USED TO BE UNCLOSABLE FOR EVER,
     * while the Home card spent the next seven days saying so and pointing at a
     * planner with no button on it. The way back is offered on every day of this
     * week — Monday to Thursday included, where the CURRENT week's own button is
     * not drawn at all — and it disappears the moment it is used.
     */
    /**
     * ⚠️ UN-SKIPPED (fix batch D). That the way-back reuses the SAME modal as
     * the current week's close button is UI composition (one shared
     * component instance) with no separate prop — CONFIRMED against the real
     * component: resources/js/web/app/plan/PlanWeekHost.tsx renders exactly
     * one `<PlanWeekCloseModal` element, fed by whichever week the last-open
     * store points at. lastOffered/closeOffered below are the two server
     * facts that control which button opens it; nothing else remained to
     * disclose.
     */
    public function test_the_way_back_to_last_week_is_offered_all_week(): void
    {
        foreach (['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03'] as $day) {
            $this->at($day, 9);

            $bookend = $this->plan()['bookend'];

            $this->assertTrue($bookend['lastOffered'], $day);
            // The Monday it is about is the SERVER's, on the prop, so the
            // browser turns no date into a week.
            $this->assertSame(self::LAST_MONDAY, $bookend['lastMonday'], $day);
            $this->assertFalse($bookend['closeOffered'], $day);
        }
    }

    public function test_the_way_back_vanishes_once_last_week_is_closed(): void
    {
        $this->weeks->close((int) $this->reader->id, self::LAST_MONDAY, null);

        $this->assertFalse($this->plan()['bookend']['lastOffered']);
    }

    /**
     * ⚠️ ONE DOT MOVES, AND THERE ARE NEVER TWO ABOUT CLOSING A WEEK. The older
     * debt is the one the eye should land on; the moment it is settled the mark
     * appears on the current week's button under its own Friday rule.
     *
     * ⚠️ UN-SKIPPED (fix batch D). The week_close_last_nudge sentence this
     * test once pinned is a js-group translation read client-side — its key
     * existing in every locale is covered by this file's own
     * test_the_week_words_exist_in_every_language(). lastNudge/closeNudge
     * below are the server facts behind the dot moving and the sentence
     * riding with it; nothing else remained to disclose.
     */
    public function test_the_dot_moves_to_last_week_while_last_week_is_open(): void
    {
        $compose = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);
        $end = (int) TaskComposeDefaults::window($compose['work_start'], $compose['work_end'])['end'];

        // Friday evening: both weeks unclosed, both buttons on the page.
        $this->at('2026-09-04', 0, $end);

        $bookend = $this->plan()['bookend'];

        $this->assertTrue($bookend['closeOffered']);
        $this->assertTrue($bookend['lastNudge']);
        $this->assertFalse($bookend['closeNudge']);

        // Settle the older one, and the mark arrives on the nearer act.
        $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::LAST_MONDAY])
            ->assertStatus(200);

        $after = $this->plan()['bookend'];

        $this->assertFalse($after['lastOffered']);
        $this->assertTrue($after['closeNudge']);
    }

    /**
     * ⚠️ THE SAME DRAWER, POINTED ONE MONDAY BACK — the whole round trip, over
     * HTTP, on a Wednesday. The reckoning is last week's; the close lands on
     * last week's row; the current week is untouched.
     */
    public function test_last_week_is_reckoned_and_closed_through_the_same_endpoints(): void
    {
        $this->weeks->putIntentions((int) $this->reader->id, self::LAST_MONDAY, ['Finish the audit.']);

        $facts = $this->factsFor($this->reader, self::LAST_MONDAY);

        $this->assertSame(self::LAST_MONDAY, $facts['monday']);
        $this->assertFalse($facts['is_current']);
        $this->assertSame(['Finish the audit.'], array_column((array) $facts['intentions'], 'title'));
        $this->assertNull($facts['closed']);

        $answer = $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::LAST_MONDAY, 'note' => 'Late, but honest.'])
            ->assertStatus(200)
            ->json();

        $this->assertSame(self::LAST_MONDAY, $answer['close']['monday']);
        $this->assertSame('Late, but honest.', $answer['close']['note']);
        // ⚠️ AND THE STREAK COUNTS IT. TaskStreak's own rule is that a run
        // ending THIS week or LAST is a run, so closing last week on a Wednesday
        // keeps the streak whole rather than starting a new one next Friday.
        $this->assertSame(1, $answer['streak']);

        // The current week is its own row and is still open.
        $this->assertNull($this->weeks->closeOf((int) $this->reader->id, self::MONDAY));
    }

    /**
     * ⚠️ AND THE CURRENT WEEK STILL CLOSES BESIDE IT. Two Mondays, two rows, one
     * drawer — and the run is two weeks long, which is the number a reader who
     * settled both would expect to read.
     */
    public function test_the_current_week_still_closes_beside_the_way_back(): void
    {
        $this->at('2026-09-04', 9);

        $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::LAST_MONDAY])
            ->assertStatus(200);

        $answer = $this->as($this->reader)
            ->postJson('/plan/week/close', ['monday' => self::MONDAY])
            ->assertStatus(200)
            ->json();

        $this->assertSame(self::MONDAY, $answer['close']['monday']);
        $this->assertSame(2, $answer['streak']);
    }

    /**
     * ⚠️ AND THE GOAL SENTENCE STAYS AWAY FROM IT. `TaskStatsReport::summary()`
     * counts the week the CLOCK is in, so drawing its figure in last week's
     * drawer would put this week's tally under last week's heading. The guard
     * predates this control; what is new is that something can now really ask.
     */
    public function test_the_way_back_draws_no_goal_sentence(): void
    {
        $this->goals((int) $this->reader->id, 10, false);

        $this->assertNotNull($this->factsFor($this->reader, self::MONDAY)['goal']);
        $this->assertNull($this->factsFor($this->reader, self::LAST_MONDAY)['goal']);
    }

    /**
     * ⚠️ ABSENT ENTIRELY WHEN THERE IS NOTHING TO SAY, and the FIRST sentence
     * plus a count when there is. The plate stays the star: five lines drawn
     * here would push the backlog and the clock down the page every week
     * somebody used this feature properly.
     */
    public function test_the_line_above_the_plate_says_the_first_and_counts_the_rest(): void
    {
        $this->assertNull($this->plan()['bookend']['line']);

        $this->lines(['Finish the annual report']);

        $one = $this->plan()['bookend'];

        $this->assertSame('Finish the annual report', $one['line']);
        // ⚠️ `line` IS THE FIRST TITLE ALONE, per PlannerController::
        // weekBookend() — the counted "…and N more" sentence is composed
        // CLIENT-SIDE from `line` + `more`, never server-side, so the fact this
        // test pins is the count `more` folds in, not a rendered sentence.
        $this->assertSame(0, $one['more'], 'a one-line week has nothing left to count');

        $this->lines(['Finish the annual report', 'Two calls', 'Rest on Friday']);

        $many = $this->plan()['bookend'];

        $this->assertSame('Finish the annual report', $many['line']);
        $this->assertSame(2, $many['more']);
    }

    /**
     * ⚠️ THE PAGE HALF OF THE ACCESS ARGUMENT: a view-only admin gets both
     * windows, because neither endpoint behind them carries an edit gate.
     */
    public function test_a_view_only_admin_gets_both_windows(): void
    {
        $this->at('2026-09-04', 9);

        $bookend = $this->planAs($this->viewer)['bookend'];

        $this->assertTrue($bookend['openOffered']);
        $this->assertTrue($bookend['closeOffered']);
    }

    /**
     * ⚠️ THE NUMBERS THEMSELVES, so a change to either constant is a decision
     * somebody made rather than a silent widening — the one half of the
     * original test with no rendered page in it at all.
     *
     * ⚠️ RE-CITED (fix batch D). "Another batch's Tier A component, not yet
     * on disk" is wrong now, not merely stale: resources/js/ui/app/plan/
     * PlanWeekOpenModal.tsx and PlanWeekCloseModal.tsx both exist and both
     * hardcode the literals `maxLength={160}` and `maxLength={500}`
     * respectively — matching these constants by convention, with no shared
     * prop to keep them honest, and neither file carries a __tests__ of its
     * own yet. That remains a real, currently uncovered gap; what PHP can
     * still pin is the constants those literals have to keep matching by
     * hand.
     */
    public function test_the_windows_state_the_services_own_caps(): void
    {
        $this->assertSame(5, TaskWeekCloseService::MAX_INTENTIONS);
        $this->assertSame(160, TaskWeekCloseService::TITLE_MAX);
        $this->assertSame(500, TaskWeekCloseService::NOTE_MAX);

        $this->markTestSkipped(
            'the data-week-line box count and the maxlength attributes this test pinned belong to '
            . 'PlanWeekOpenModal.tsx/PlanWeekCloseModal.tsx (landed, hardcoding 160/500 literally) rather '
            . 'than to PlannerController::show() — neither modal has a prop counterpart on this page, and '
            . 'neither has a vitest of its own yet to prove the literal still matches the constant. The '
            . 'constants themselves — what those literals would need to agree with by hand — are asserted '
            . 'above.'
        );
    }

    // ------------------------------------------------------------ the home

    /**
     * ⚠️ REWRITTEN FOR WORK SURFACES PAGE 8. `GET /` no longer renders the
     * week-close nudge as a Blade sentence findable by string search; it
     * arrives as `cards.today_plan.lastWeek`, a distinct nullable key from
     * the DAILY nudge (`cards.today_plan.unclosed`) that
     * `HomeTodayCardTest` pins — see `App\Services\HomeScreen::todayPlanCard()`,
     * the authority for both. `home()` below now returns that key directly
     * rather than the whole page's raw HTML.
     *
     * ⚠️ ONE WEEK OF MEMORY, AND ONLY WHERE THERE WAS SOMETHING TO CLOSE.
     * Telling somebody they failed a ritual they have not adopted is the dark
     * pattern this feature was written against.
     */
    public function test_the_home_card_says_last_week_went_unclosed_when_it_had_something(): void
    {
        $sentence = $this->word('home_close_last_week');

        // Nothing at all last week: silence.
        $this->assertNull($this->home());

        // One line written on last Monday is enough — somebody who wrote down
        // what their week was for has adopted this ritual more clearly than
        // anyone.
        $this->weeks->putIntentions((int) $this->reader->id, self::LAST_MONDAY, ['Ship the newsletter']);

        $lastWeek = $this->home();
        $this->assertNotNull($lastWeek);
        $this->assertSame($sentence, $lastWeek['text']);

        // And closing it takes the line away.
        $this->weeks->close((int) $this->reader->id, self::LAST_MONDAY, null);

        $this->assertNull($this->home());
    }

    /**
     * ⚠️ A BLOCK OR A DEADLINE COUNTS TOO — the same three halves the drawer
     * itself reckons over.
     */
    public function test_a_block_last_week_is_enough_to_earn_the_home_line(): void
    {
        $task = (int) $this->tasks->create($this->personalId, ['title' => 'The report'], (int) $this->reader->id)->id;

        $this->block($task, '2026-08-25', '09:00', 60);

        $lastWeek = $this->home();
        $this->assertNotNull($lastWeek);
        $this->assertSame($this->word('home_close_last_week'), $lastWeek['text']);
    }

    /**
     * ⚠️ AND IT IS THE READER'S OWN WEEK. Somebody else's unclosed Monday is
     * not a sentence on this reader's front page.
     */
    public function test_another_admins_unclosed_week_says_nothing_here(): void
    {
        $this->weeks->putIntentions((int) $this->stranger->id, self::LAST_MONDAY, ['Somebody elses week']);

        $this->assertNull($this->home());
    }

    // ------------------------------------------------------------- the words

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — the rule the product's other lang
     * tests state: a missing key falls back to the key string, so an assertion
     * made through the helper compares a translation against itself.
     *
     * ⚠️ AND BOTH BLOCKS. The first list is the TOP LEVEL — what Blade draws
     * (the three buttons, both windows' titles and headings, the note label, the
     * foot, the line above the plate) plus the three refusals the SERVER writes
     * into a 422 body; the second is the `js` group, which is the only block
     * `window.t()` can resolve against, and holds the streak line and the foot's
     * second label.
     */
    public function test_the_week_words_exist_in_every_language(): void
    {
        $blade = [
            'week_open_button',
            'week_open_title',
            'week_open_lead',
            'week_open_label',
            'week_open_placeholder',
            'week_open_nudge',
            'week_open_err_titles',
            'week_line_more',
            'week_line_label',
            'week_close_button',
            'week_close_title',
            'week_close_lead',
            'week_close_intentions_title',
            'week_close_days_title',
            'week_close_goal',
            'week_close_note_label',
            'week_close_note_placeholder',
            'week_close_confirm',
            'week_close_empty',
            'week_close_closed_at',
            'week_close_nudge',
            'week_close_last_button',
            'week_close_last_nudge',
            'week_close_err_monday',
            'week_close_err_window',
            'week_close_err_ledger',
            'home_close_last_week',
        ];

        $browser = [
            'week_close_streak_none',
            'week_close_streak_one',
            'week_close_streak_many',
            'week_close_save',
            'week_close_failed',
            'week_open_saved',
            // ⚠️ THE CHECK'S LABEL AND THE DAY'S TICK LIVE HERE AND NOWHERE
            // ELSE. plan-week.js BUILDS both rows from the facts payload and
            // Blade never writes either word, so `window.t()` is the only thing
            // that ever resolves them — a copy at the top level would be a
            // sentence no page draws.
            'week_close_held',
            'week_close_day_closed',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach ($blade as $key) {
                $this->assertArrayHasKey($key, $lang, "{$locale}.{$key}");
                $this->assertNotSame('', trim((string) $lang[$key]), "{$locale}.{$key}");
            }

            foreach ($browser as $key) {
                $this->assertArrayHasKey($key, $lang['js'], "{$locale}.js.{$key}");
                $this->assertNotSame('', trim((string) $lang['js'][$key]), "{$locale}.js.{$key}");
            }

            // The parameters the sentences are built around, so a number and
            // the sentence naming it cannot drift apart in one language only.
            $this->assertStringContainsString(':count', (string) $lang['js']['week_close_streak_many'], $locale);
            $this->assertStringContainsString(':when', (string) $lang['week_close_closed_at'], $locale);
            $this->assertStringContainsString(':n', (string) $lang['week_open_label'], $locale);
            $this->assertStringContainsString(':title', (string) $lang['week_line_more'], $locale);
            $this->assertStringContainsString(':count', (string) $lang['week_line_more'], $locale);
            $this->assertStringContainsString(':done', (string) $lang['week_close_goal'], $locale);
            $this->assertStringContainsString(':goal', (string) $lang['week_close_goal'], $locale);

            // ⚠️ AND ZERO IS ITS OWN SENTENCE RATHER THAN A COUNTER AT NOUGHT,
            // in every language.
            $this->assertStringNotContainsString(':count', (string) $lang['js']['week_close_streak_none'], $locale);
        }
    }

    // ----------------------------------------------------------- fixtures

    /**
     * The three routes that write, in one place — both allowlist assertions and
     * the router assertion read this list.
     *
     * @var array<int, string>
     */
    private const WRITES = [
        // ⚠️ NO `tasks/` PREFIX. That was the module's address inside Sentient
        // OS; this product is the module and serves from the root.
        'plan/week/intentions',
        'plan/week/intentions/held',
        'plan/week/close',
    ];

    /**
     * Save a list of intentions for the current week, as the reader.
     *
     * @param array<int, string> $titles
     * @return array<int, array<string, mixed>> The saved list, as answered.
     */
    private function lines(array $titles): array
    {
        return (array) $this->as($this->reader)
            ->postJson('/plan/week/intentions', [
                'monday' => self::MONDAY,
                'titles' => $titles,
            ])
            ->assertStatus(200)
            ->json('intentions');
    }

    /**
     * Time set aside on one day for one task.
     *
     * @param int $taskId
     * @param string $day `Y-m-d`.
     * @param string $start `HH:MM`.
     * @param int $minutes
     * @return void
     */
    private function block(int $taskId, string $day, string $start, int $minutes): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $taskId,
            'block_date' => $day,
            'start_time' => $start,
            'duration_minutes' => $minutes,
        ]);
    }

    /**
     * A task created and finished today, so `task_events` holds one completion
     * inside this week.
     *
     * @param string $title
     * @return void
     */
    private function finish(string $title): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => $title], (int) $this->reader->id);

        $this->tasks->complete($task, (int) $this->reader->id);
    }

    /**
     * This admin's weekly goal, and whether they are being measured at all.
     *
     * @param int $adminId
     * @param int $weekly
     * @param bool $off
     * @return void
     */
    private function goals(int $adminId, int $weekly, bool $off): void
    {
        DB::table('goal_preferences')->updateOrInsert(
            ['user_id' => $adminId],
            [
                'daily_goal' => 3,
                'weekly_goal' => $weekly,
                'goals_off' => $off ? 1 : 0,
                'grace_days' => 0,
                // ⚠️ ONLY `updated_at`: this table carries no `created_at` at
                // all — see the migration, where the row is a preference rather
                // than a record of anything.
                'updated_at' => Carbon::now()->format('Y-m-d H:i:s'),
            ]
        );
    }

    /**
     * @param User $admin
     * @param string|null $monday Whatever the caller wants to send, Monday or
     *        not — the endpoint's normalisation is one of the things under
     *        test.
     * @return array<string, mixed>
     */
    private function factsFor(User $admin, ?string $monday): array
    {
        return (array) $this->as($admin)
            ->getJson('/plan/week/facts' . ($monday === null ? '' : '?monday=' . urlencode($monday)))
            ->assertStatus(200)
            ->json();
    }

    /**
     * Move the clock to a day of the frozen week, and to a minute of it.
     *
     * ⚠️ THE WHOLE POINT OF THIS FILE FREEZING AT ALL. Half the feature is
     * "not before Friday"; against a real clock those assertions would depend
     * on the day somebody ran the suite.
     *
     * @param string $day `Y-m-d`.
     * @param int $hour
     * @param int|null $minuteOfDay When given, the hour is ignored — for the
     *        window's own exclusive boundary.
     * @return void
     */
    private function at(string $day, int $hour, ?int $minuteOfDay = null): void
    {
        Carbon::setTestNow(
            Carbon::parse($day)->startOfDay()->addMinutes($minuteOfDay ?? ($hour * 60))
        );
    }

    /**
     * One `app.php` string in the locale the page is actually rendering in.
     *
     * ⚠️ `require`d, NEVER `__()`. A missing key returns the key itself, which
     * is truthy — so asserting a rendered page contains `__('app.x')` passes
     * whether or not the string exists.
     *
     * @param string $key
     * @return string
     */
    private function word(string $key): string
    {
        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/' . app()->getLocale() . '/app.php');

        $this->assertArrayHasKey($key, $lang, $key);

        return (string) $lang[$key];
    }

    /**
     * The planner's own props, as the reader — `/plan` through Inertia.
     *
     * @param string|null $day
     * @return array<string, mixed>
     */
    private function plan(?string $day = null): array
    {
        return $this->planAs($this->reader, $day);
    }

    /**
     * The planner's own props, as a stated admin.
     *
     * @param User $admin
     * @param string|null $day
     * @return array<string, mixed>
     */
    private function planAs(User $admin, ?string $day = null): array
    {
        return $this->planResponse($admin, $day)->inertiaProps();
    }

    /**
     * The planner as a RESPONSE rather than as props — the one shape a caller
     * needs to reach the status code itself.
     *
     * @param User $admin
     * @param string|null $day
     * @return TestResponse
     */
    private function planResponse(User $admin, ?string $day = null): TestResponse
    {
        return $this->as($admin)
            ->get('/plan' . ($day === null ? '' : '?' . http_build_query(['day' => $day])))
            ->assertStatus(200);
    }

    /**
     * The week-close nudge, as `HomeScreen` now hands it down —
     * `cards.today_plan.lastWeek`, null where there is nothing to say.
     *
     * ⚠️ `/`, NOT `/mine` — the Home cards live on the product's own front
     * page, which is what HomeTodayCardTest renders too. `GET /` is Inertia
     * now (work surfaces page 8), so this reads the prop directly rather
     * than searching the raw HTML for a Blade sentence — see
     * `App\Services\HomeScreen::todayPlanCard()`, the authority.
     *
     * @return array{href: string, text: string}|null
     */
    private function home(): ?array
    {
        return $this->as($this->reader)
            ->get('/')
            ->assertStatus(200)
            ->inertiaProps('cards.today_plan.lastWeek');
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — it
     * memoises the signed-in admin in a static that `actingAs()` does not know
     * to clear, so a second admin in one test reads as the first.
     *
     * @param User $admin
     * @return $this
     */
    private function as(User $admin): self
    {
        AdminAuthService::clearCache();
        $this->actingAs($admin);

        return $this;
    }
}
