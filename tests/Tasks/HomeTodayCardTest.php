<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Services\Admin\AdminAuthService;
use App\Services\HomeCardPreference;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockRecurrenceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The Home "Today" card — phase 6 of
 * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
 * "Surfaces → 2. Home".
 *
 * {@see \Tests\Unit\Tasks\TodayPlanCardTest} covers the shaping rules with no
 * container; {@see \Tests\Unit\Tasks\HomeCardPreferenceTest} covers where the
 * card sits in the allow-list. This file is the one thing only a rendered
 * Home page can show: that the card's three sources actually reach it, that
 * they are scoped to this one reader, and that the page survives the block
 * table not existing yet.
 *
 * ⚠️ REWRITTEN FOR WORK SURFACES PAGE 8 (Home → React/Inertia). `GET /` no
 * longer renders `home-card-today_plan.blade.php`; it renders `App/Home`
 * through {@see \App\Services\HomeScreen::todayPlanCard()}, and everything
 * this file used to slice out of raw HTML with `todayCardOf()` now arrives as
 * `cards.today_plan` in the Inertia props — see `todayCard()` below, the
 * direct replacement. Every row-identity attribute this file pinned
 * (`data-task-id`, `data-block-id`, `data-block-task-do`, …) is now a field on
 * that same row (`taskId`, `blockId`, `blockTaskDo`, …) rather than a data
 * attribute — see `HomeScreen::todayRow()`, the authority for the mapping.
 *
 * ⚠️ WHAT THIS FILE STOPPED TESTING, AND WHY. Several of the old assertions
 * were about vanilla-JS/Blade DOM STRUCTURE with no server prop behind them
 * at all — which right-click opt-out class a row carries, whether the ⋯
 * button is a `<button>` or reached through a bare click, the pane's own
 * `data-menu-offers` declaration. None of that is `HomeScreen`'s to say any
 * more: it is `packages/ui/components/app/home/cards/today_plan.tsx`'s (batch 8c)
 * and its own `__tests__`' business now, and `tests/js/tasks-menu.test.mjs`
 * (rev2 §15.3) is what continues to pin the menu-offers declaration. Keeping
 * a PHP assertion that used to pass by finding a string in raw Blade HTML
 * would either break for the wrong reason or, worse, pass by accident against
 * the escaped `data-page` JSON blob — see the note on SSR below.
 *
 * ⚠️ SSR IS CONFIGURED BUT NOT RUNNING IN THIS SUITE (no `bootstrap/ssr/*`
 * bundle, no node process), so `#app` renders empty in a raw HTTP test and
 * every string this file can see through `getContent()` alone is either
 * Blade chrome (the rail, the drawer, the shared modals — unaffected by this
 * page's port) or the escaped JSON in `data-page`. A prop assertion is the
 * only honest way left to test what the CARD says; a handful of tests that
 * are genuinely about page-wide Blade/vanilla-JS chrome (the block-repeat
 * modal's markup and script) are left reading raw HTML on purpose, because
 * that chrome is `admin.blade.php`'s and is not part of this port.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HomeTodayCardTest.php
 */
final class HomeTodayCardTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * What Home needs on top of the shared fixture — the same set
     * OverviewPageTest carries for the page itself, plus the three tables
     * this card's own sources read (blocks, Google events, the estimate
     * column a due-timed task's length is read off).
     */
    private const HOME_MIGRATIONS = [
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_234923_create_task_space_pins_table',
        '2026_08_26_053336_create_task_home_space_cards_table',
        '2026_08_25_164310_create_task_home_preferences_table',
        '2026_08_26_212206_add_links_to_task_home_preferences_table',
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        '2026_08_27_235500_create_task_time_blocks_table',
        // After the create, and the migration guards on the table existing.
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // ⚠️ AND THE RECURRENCE PAIR, phase A2 — for the reason
        // TimeBlockAgendaViewTest gives: without the column nothing on this
        // card can belong to a series, so a badge test would pass vacuously.
        '2026_08_28_150000_create_task_time_block_recurrences_table',
        '2026_08_28_150500_add_recurrence_id_to_task_time_blocks',
        // ⚠️ THE SHUTDOWN RITUAL'S LEDGER, phase S1 — needed by phase S3's
        // "Yesterday was never closed" line, and needed here for the reason the
        // recurrence pair above gives: without the table `isUnclosed()` answers
        // false for every day, and every one of those tests would pass
        // vacuously against a line that can never be drawn.
        '2026_08_28_174100_create_task_day_closes_table',
        // ⚠️ AND THE RUNNING CLOCK, phase T1 of
        // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md —
        // needed here for the same reason the ledger above is: `openRun()`
        // answers null on a missing table, so the card's running-presence tests
        // would pass vacuously against a fact that can never be true.
        '2026_08_27_210000_create_task_time_runs_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskTimeBlockService $blocks;

    private User $reader;
    private User $otherAdmin;
    private int $spaceId = 0;
    private string $today = '';

    /**
     * The raw EN lang array, `require`d directly rather than read through
     * `__()`/`trans_choice()` — AGENTS.md's own rule, and the one an
     * adversarial review caught this file breaking: a call to `__()` (or
     * `trans_choice()`) used as a test's OWN expected value is vacuous on a
     * missing or misspelled key, because a missing key falls back to
     * returning the key STRING itself — and if the props under test looked
     * the key up the same broken way, they carried that same fallback
     * string, so `assertSame(__('app.x'), $prop)` "passes" by comparing the
     * key against itself, having proven nothing about whether the key
     * resolves to real words. Every rendered-text assertion below is a
     * literal instead, which fails correctly the moment a key goes missing
     * (the prop then carries the raw key, not the literal words);
     * `$this->lang` is the second, more direct proof — that the key
     * NAMES this file depends on actually exist in the array at all,
     * independent of and in addition to what they currently say.
     *
     * @var array<string, string>
     */
    private array $lang = [];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::HOME_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->blocks = new TaskTimeBlockService();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->otherAdmin = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // ⚠️ NOT `$this->app->setLocale('en')` — that was the first attempt,
        // and it does nothing here: phpunit.xml pins `it` suite-wide on
        // purpose (production renders Italian, and an Italian-only defect
        // has to be able to fail the gate), and `App\Http\Middleware\Authenticate`
        // re-resolves the locale on EVERY authenticated request via
        // `App\Support\I18n`, which reads the signed-in admin's own
        // `language_preference` — overwriting whatever setUp() set before
        // the request was ever dispatched. The literal EN strings this file
        // checks against `$this->lang` need the PAGE rendered in the locale
        // they were read FROM, so the fixture gets a real preference
        // instead: `language_preference` is not one of BuildsTaskSchema's
        // minimal `admins` columns, so it is added here and set on the
        // reader alone — `$this->otherAdmin` never renders a page, only
        // creates fixture rows, so its locale is moot.
        Schema::table('users', static function (Blueprint $table): void {
            // language_preference is on `users` from the baseline migration;
            // adding it here is a duplicate-column error, not a fixture.
        });
        DB::table('users')->where('id', (int) $this->reader->id)->update(['language_preference' => 'en']);

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'role' => 'owner',
        ]);
        $this->access->flush();

        // ⚠️ FROZEN, NOT REAL WALL-CLOCK TIME. The controller reads
        // Carbon::now() to decide both "today" and the now-line's minute, and
        // every fixture below is dated against this — see TaskOverdueTest and
        // StatsPageTest for the same pattern.
        Carbon::setTestNow('2026-08-27 07:00:00');
        $this->today = Carbon::now()->format('Y-m-d');

        /** @var array<string, string> $loaded */
        $loaded = require base_path('lang/en/app.php');
        $this->lang = $loaded;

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

    // ------------------------------------------------------------ the card

    /**
     * ⚠️ THE KEYS THEMSELVES, PROVEN PRESENT — see `$this->lang`'s own
     * docblock for why every other test in this file checks the RENDERED
     * WORDS as a literal rather than by calling `__()`/`trans_choice()` on
     * itself. This is the other half: that the three names phase 6 added are
     * really in the array, not merely that today they happen to render
     * something that matches a literal.
     */
    public function test_the_new_lang_keys_exist(): void
    {
        $this->assertArrayHasKey('home_today_plan', $this->lang);
        $this->assertArrayHasKey('home_today_plan_empty', $this->lang);
        $this->assertArrayHasKey('home_today_plan_more', $this->lang);
    }

    public function test_the_card_renders_with_its_card_name(): void
    {
        $card = $this->todayCard();

        $this->assertIsArray($card);
        // ⚠️ A LITERAL, NOT __('app.home_today_plan') — see $this->lang's
        // docblock. "Today" is lang/en/app.php's own value; a typo'd key
        // renders the key string instead and this assertion then fails.
        $this->assertSame('Today', $card['name']);
    }

    /**
     * ⚠️ THE THREE SOURCES, MERGED AND SORTED. A meeting at 08:00, a block at
     * 09:00 and a due-timed task at 11:00 have to appear in that order —
     * which is the one thing only a rendered page proves, since the pure
     * shaping is already pinned with no container in TodayPlanCardTest.
     */
    public function test_a_block_a_meeting_and_a_due_timed_task_appear_sorted(): void
    {
        $this->googleEvent('Standup', '08:00:00');
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);
        $this->tasks->create($this->spaceId, [
            'title' => 'Send invoice',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        $card = $this->todayCard();

        $this->assertSame(
            ['Standup', 'Deep work', 'Send invoice'],
            array_column($card['rows'], 'title')
        );
        $this->assertSame(
            ['gcal', 'time_block', 'task'],
            array_column($card['rows'], 'type')
        );
    }

    /**
     * The same meeting arriving through two feeds is one row.
     */
    public function test_the_same_meeting_from_two_calendars_is_one_row(): void
    {
        $this->googleEvent('Standup', '08:00:00');
        $this->googleEvent(' standup ', '08:00:00', 'second');
        $this->googleEvent('Standup', '09:00:00', 'third');

        $this->assertSame(['Standup', 'Standup'], array_map('trim', array_column($this->todayCard()['rows'], 'title')));
        $this->assertCount(2, $this->todayCard()['rows']);
    }

    public function test_today_includes_unassigned_tasks_on_my_list(): void
    {
        $personal = app(\App\Services\TaskSpaceService::class)->personalFor((int) $this->reader->id);
        $this->tasks->create((int) $personal->id, [
            'title' => 'Personal reminder',
            'due_date' => $this->today,
            'due_time' => '10:00',
        ], (int) $this->reader->id);
        DB::table('tasks')->where('title', 'Personal reminder')->update(['assigned_to' => null]);
        $this->assertSame(['Personal reminder'], array_column($this->todayCard()['rows'], 'title'));
    }

    /**
     * ⚠️ THE EMPTY-STATE COUNT AND THE ROW LIST ARE TWO DIFFERENT QUESTIONS.
     * `dueTodayTimed()` reads `due_time IS NOT NULL`, so an untimed due task
     * can never become a row — but it is still the reader's plate, and the
     * empty-state sentence counts it.
     */
    public function test_an_untimed_due_task_appears_only_in_the_empty_state_count(): void
    {
        $this->tasks->create($this->spaceId, [
            'title' => 'Untimed due task',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            // No due_time: due today, but not on the clock.
        ], (int) $this->reader->id);

        $card = $this->todayCard();

        // No row at all — that is the whole point of the split.
        $this->assertSame([], $card['rows']);
        // ⚠️ A LITERAL — see $this->lang's docblock. The `{1}` form of
        // lang/en/app.php's own `home_today_plan_empty`.
        $this->assertSame('No plan yet — 1 task due today.', $card['empty']);
    }

    public function test_an_unassigned_personal_task_counts_in_the_empty_state(): void
    {
        $personal = app(\App\Services\TaskSpaceService::class)->personalFor((int) $this->reader->id);
        $this->tasks->create((int) $personal->id, [
            'title' => 'Untimed personal reminder',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        DB::table('tasks')->where('title', 'Untimed personal reminder')->update(['assigned_to' => null]);

        $card = $this->todayCard();
        $this->assertSame([], $card['rows']);
        $this->assertSame('No plan yet — 1 task due today.', $card['empty']);
    }

    public function test_another_admins_blocks_never_render(): void
    {
        $this->blocks->create((int) $this->otherAdmin->id, [
            'title' => "Not the reader's block",
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $card = $this->todayCard();

        $this->assertNotContains("Not the reader's block", array_column($card['rows'], 'title'));
    }

    public function test_a_done_block_is_ticked(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Already finished',
            'block_date' => $this->today,
            'start_time' => '06:00',
            'duration_minutes' => 30,
        ]);
        $this->blocks->complete((int) $this->reader->id, (int) $block->id, true);

        $response = $this->home();
        $row = $response->inertiaProps('cards.today_plan.rows.0');

        $this->assertSame('time_block', $row['type']);
        $this->assertTrue($row['done']);
        // ⚠️ A LITERAL, THROUGH $this->lang — `time_block_done` is not one of
        // phase 6's own keys, but the same rule applies to it: it is a page
        // fact now (`labels.timeBlockDone`), composed by Tier A into the
        // "Completed" wording the old test read off `aria-label`.
        $this->assertSame($this->lang['time_block_done'], $response->inertiaProps('labels.timeBlockDone'));
    }

    /**
     * ⚠️ NINE ROWS, EIGHT DRAWN, ONE COUNTED. {@see \App\Services\TodayPlanCard::ROW_CAP}.
     */
    public function test_the_overflow_row_appears_past_the_cap(): void
    {
        for ($i = 0; $i < 9; $i++) {
            $this->blocks->create((int) $this->reader->id, [
                'title' => 'Block ' . $i,
                'block_date' => $this->today,
                'start_time' => sprintf('%02d:00', 6 + $i),
                'duration_minutes' => 15,
            ]);
        }

        $card = $this->todayCard();

        $this->assertCount(8, $card['rows']);
        $this->assertSame(1, $card['overflow']['count']);
        // ⚠️ A LITERAL — see $this->lang's docblock. lang/en/app.php's own
        // `home_today_plan_more` with :count substituted for 1.
        $this->assertStringContainsString('+1 more', $card['overflow']['text']);
        $this->assertSame(route('app.plan'), $card['overflow']['href']);
    }

    /**
     * ⚠️ THE PARTIAL'S HALF OF THE FIX {@see \Tests\Unit\Tasks\TodayPlanCardTest}
     * pins on the pure shape — the now-line and the emphasis move to the
     * overflow link when the next-up row is real but past the cap, rather
     * than going silent the way the first draft did.
     */
    public function test_the_overflow_link_is_emphasised_when_next_up_is_past_the_cap(): void
    {
        // Eight rows, 06:00-13:00 (30 minutes each) — all finished by 14:00.
        for ($i = 0; $i < 8; $i++) {
            $this->blocks->create((int) $this->reader->id, [
                'title' => 'Morning ' . $i,
                'block_date' => $this->today,
                'start_time' => sprintf('%02d:00', 6 + $i),
                'duration_minutes' => 30,
            ]);
        }

        // A ninth, unfinished, pushed into the overflow by the cap.
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Evening review',
            'block_date' => $this->today,
            'start_time' => '19:00',
            'duration_minutes' => 30,
        ]);

        // Override setUp()'s 07:00 freeze: every shown row must have passed.
        Carbon::setTestNow($this->today . ' 14:00:00');

        $card = $this->todayCard();

        $this->assertCount(8, $card['rows']);
        // The now-line is drawn nowhere among the eight shown rows — none of
        // them is next-up any more — and the emphasis moves to the overflow.
        $this->assertNull($card['nowLineIndex']);
        $this->assertNotNull($card['overflow']);
        $this->assertTrue($card['overflow']['upcoming']);

        foreach ($card['rows'] as $row) {
            $this->assertFalse($row['next'], 'no shown row may claim the emphasis the overflow now carries');
        }
    }

    /**
     * ⚠️ THE COUNT NAMES THE WHOLE PLATE, TIMED OR NOT — an overdue task with
     * no relation to today must not inflate it, and this admin has no work
     * at all, so the zero form is what has to render.
     */
    public function test_the_empty_state_shows_the_zero_count_and_the_door(): void
    {
        $card = $this->todayCard();

        // ⚠️ TWO LITERALS — see $this->lang's docblock. The `{0}` form of
        // `home_today_plan_empty`, and `plan_title` as it stands today.
        $this->assertSame('No plan yet.', $card['empty']);
        $this->assertSame('Plan my day', $card['cta']['label']);
        $this->assertSame(route('app.plan'), $card['cta']['href']);
    }

    /**
     * ⚠️ THE POSTURE {@see \App\Services\TimeBlockReader} ALREADY
     * TAKES — see the controller's own comment on why this needed no second
     * guard. A deploy checks out code before it migrates; the page must
     * still answer 200, with the block simply absent from a plate that has
     * nothing else on it either.
     */
    public function test_the_page_survives_the_blocks_table_not_existing_yet(): void
    {
        $this->dropTableForTest('time_blocks');

        $response = $this->renderAs($this->reader, '/');
        $response->assertStatus(200);

        $card = (array) $response->inertiaProps('cards.today_plan');
        $this->assertNotContains('time_block', array_column($card['rows'], 'type'));
        // ⚠️ A LITERAL — see $this->lang's docblock.
        $this->assertSame('No plan yet.', $card['empty']);
    }

    /**
     * ⚠️ THE SAME POSTURE, NOW FOR THE OTHER TWO SOURCES — meaningful only
     * because of the fix an adversarial review forced: `googleChips()`/
     * `subscribedChips()` in `ReadsCalendarFeeds` carry the identical
     * young-table guard `timeBlockChips()` already had. Before that fix
     * this test would have failed with a `QueryException`, not a red
     * assertion — the exact gap that made every `/tasks` load 500 in a
     * deploy's code-before-migrate window once the Today card started
     * asking both readers unconditionally. A block still works: only the
     * calendar tables are gone, and the card should show what it can
     * rather than fail over one missing source among three.
     */
    public function test_the_page_survives_the_calendar_feed_tables_not_existing_yet(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Still drawn',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        foreach (
            [
                'google_events', 'google_calendars', 'google_accounts',
                'subscription_events', 'calendar_subscriptions',
            ] as $table
        ) {
            $this->dropTableForTest($table);
        }

        $response = $this->renderAs($this->reader, '/');
        $response->assertStatus(200);

        $card = (array) $response->inertiaProps('cards.today_plan');
        $this->assertContains('Still drawn', array_column($card['rows'], 'title'));
        $types = array_column($card['rows'], 'type');
        $this->assertContains('time_block', $types);
        $this->assertNotContains('gcal', $types);
        $this->assertNotContains('ics', $types);
    }

    // ------------------------------------------------------------ the menus

    /**
     * ⚠️ THE ROW CARRIES THE IDENTITY THE MENU BINDS ON, AS FIELDS NOW —
     * `taskId`, `taskType`, `canEdit`, and `menued` (whether there is a panel
     * behind the row at all). Whether the ⋯ actually draws, and which class
     * wires it, moved to `today_plan.tsx` and its own `__tests__`
     * (rev2 §15.3's `tasks-menu.test.mjs`).
     */
    public function test_a_task_row_carries_the_identity_the_menu_binds(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Send invoice',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $task->id, $row['taskId']);
        $this->assertSame('task', $row['taskType']);
        // The reader owns this board, so the edit-level rows are theirs.
        $this->assertTrue($row['canEdit']);
        $this->assertTrue($row['menued']);
    }

    /**
     * ⚠️ MEASURED, NOT ASSUMED — the row DOES carry `url`, unlike a bare
     * block (whose own `url` is always null by construction, per
     * `TimeBlockChip`'s docblock). A task row's `url` is the real address,
     * kept for the reasons `eventRows()`'s own docblock gives elsewhere on
     * this screen: right-click, middle-click, ⌘-click and a page with no
     * JavaScript still have to land somewhere. Whether Tier A renders that
     * as a visible anchor or reserves it as a peek target behind a button is
     * `today_plan.tsx`'s decision (batch 8c) — this file's job is only that
     * the identity and the address are both on the wire.
     */
    public function test_a_task_row_carries_its_identity_and_its_real_address(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Send invoice',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $task->id, $row['taskId']);
        $this->assertSame(route('app.items.open', ['task' => (int) $task->id]), $row['url']);
    }

    /**
     * ⚠️ THE KIND IS READ OFF A COLUMN THE QUERY HAS TO LOAD, and this is the
     * test that would have caught it not being loaded. `Task::kind()` reads
     * `type`; an unloaded `type` is null; and null falls through to
     * `TYPE_TASK` — so every row on this card said `taskType: "task"`,
     * silently, and the menu's Convert submenu ticked the wrong row AND
     * raised "this clears the start date" over a milestone that already was
     * one. {@see \App\Services\OverviewDigest::dueTodayTimed()}'s select.
     */
    public function test_a_milestone_row_says_it_is_a_milestone(): void
    {
        $this->tasks->create($this->spaceId, [
            'title' => 'Board pack out',
            'type' => \App\Models\Task::TYPE_MILESTONE,
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Board pack out', $row['title']);
        $this->assertSame('milestone', $row['taskType']);
    }

    /**
     * ⚠️ AND THE EDIT ANSWER IS READ OFF A SECOND COLUMN THE SAME QUERY HAS TO
     * LOAD. `TaskAccessService::roleInTask()` reads `id` AND `space_id`; an
     * unloaded `space_id` is null, `(int) null` is 0, and the role search then
     * runs against a board nobody belongs to — so the row would carry
     * `canEdit: false` for its own owner wherever `task_space_links` had no
     * row to cover for it. It fails CLOSED, which is exactly why nothing broke
     * loudly.
     *
     * ⚠️ THE LINK ROW IS DELETED HERE ON PURPOSE. `TaskService::create()`
     * writes one, and it is what made the editable case pass while the column
     * was missing — so the belt has to come off for the braces to be under
     * test at all.
     */
    public function test_the_edit_answer_survives_a_task_with_no_link_row(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Home board only',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        DB::table('space_links')->where('task_id', (int) $task->id)->delete();
        $this->access->flush();

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Home board only', $row['title']);
        $this->assertTrue($row['canEdit']);
    }

    /**
     * ⚠️ AND A READER WHO MAY ONLY LOOK IS TOLD SO. The other half of the same
     * field: every edit-level row draws against it, and a menu that offers
     * Duplicate, Convert and Delete to somebody who would then meet a 403 is
     * the product lying about itself.
     */
    public function test_a_viewer_role_reader_gets_a_row_they_may_not_change(): void
    {
        // Made while the reader still owns the board — the demotion below is
        // what is under test, and a viewer cannot create the fixture.
        $this->tasks->create($this->spaceId, [
            'title' => 'Only to be read',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->today,
            'due_time' => '11:00',
        ], (int) $this->reader->id);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', (int) $this->reader->id)
            ->update(['role' => \App\Models\SpaceMember::ROLE_VIEWER]);
        $this->access->flush();

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Only to be read', $row['title']);
        $this->assertFalse($row['canEdit']);
    }

    /**
     * ⚠️ `data-block-id` AND BOTH SERVER URLS, NEVER `data-task-id` — now
     * `blockId`, `blockOpenUrl` and `blockFocusUrl`, and never `taskId`. The
     * four scripts that bind the second must walk past a block by
     * construction — TimeBlockChip's own rule — and the two urls come out of
     * one visibility batch, so this file builds neither.
     */
    public function test_a_block_row_carries_its_own_identity_and_both_urls(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Write the appeal',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->reader->id);

        $block = $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $block->id, $row['blockId']);
        $this->assertSame(route('app.items.open', ['task' => (int) $task->id]), $row['blockOpenUrl']);
        $this->assertSame(route('app.focus', ['task' => (int) $task->id]), $row['blockFocusUrl']);
        // ⚠️ AND THE PEEK'S ID — phase 9c. `blockTask` is what the menu's
        // "Open task" hands to the drawer. Same visibility answer as the two
        // urls above it, so the three appear and vanish together.
        $this->assertSame((int) $task->id, $row['blockTask']);
        // ⚠️ AND WHETHER THAT TASK CAN BE FINISHED FROM THE ROW, which is the
        // one field of the four that is NOT the visibility answer: it also
        // asked whether the task is still open and whether this reader holds
        // an editor role on a board it is on. The reader here owns the space
        // and the task is open, so the menu offers "Mark done and complete".
        $this->assertTrue($row['blockTaskDo']);
        $this->assertTrue($row['menued']);
        // The whole identity rule, in one assertion: this card holds one row
        // and it is a block, so no task id may appear anywhere in it — however
        // plainly the row now names the task it is about.
        $this->assertNull($row['taskId']);
    }

    /**
     * A bare block keeps its menu — it is still the reader's own hour to tick
     * or to remove — and loses the fields that need a task.
     */
    public function test_a_bare_block_row_keeps_its_menu_and_names_no_urls(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Lunch',
            'block_date' => $this->today,
            'start_time' => '13:00',
            'duration_minutes' => 45,
        ]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $block->id, $row['blockId']);
        $this->assertTrue($row['menued']);
        $this->assertNull($row['blockOpenUrl']);
        $this->assertNull($row['blockFocusUrl']);
        // ⚠️ AND NOTHING TO PEEK AT. Bare means "an hour, and no task at all",
        // so there is no id for the row's own click or the menu's row to use.
        $this->assertNull($row['blockTask']);
    }

    /**
     * ⚠️ AND THE OFFER COMES OFF A TASK THAT IS ALREADY DONE, while everything
     * else about the row stays. The hour was still planned and is still the
     * reader's to tick or to remove; what has gone is the work there was to
     * finish. Home and the planner answer this the same way because both read
     * the one fact TimeBlockReader resolved.
     */
    public function test_a_block_row_loses_the_finish_offer_once_its_task_is_done(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Write the appeal',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        Task::where('id', (int) $task->id)->update(['completed_at' => Carbon::parse($this->today . ' 08:00:00')]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $task->id, $row['blockTask']);
        $this->assertFalse($row['blockTaskDo']);
    }

    /**
     * ⚠️ A MEETING CARRIES ITS OWN IDENTITY AND NEITHER OF THE OTHER TWO, which
     * is exact parity with its own calendar chip. It cannot be completed,
     * timed, planned, dragged or sorted — every one of those would compile if
     * the row carried `taskId` or `blockId`, and twenty files in this product
     * bind the first.
     */
    public function test_a_meeting_row_carries_its_own_identity_and_a_menu(): void
    {
        $this->googleEvent('Standup', '08:00:00');

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Standup', $row['title']);
        $this->assertSame('gcal', $row['type']);
        $this->assertSame('evt-Standup', $row['eventId']);
        $this->assertNull($row['taskId']);
        $this->assertNull($row['blockId']);
        // The ⋯ is the only way into the panel on a coarse pointer: a meeting
        // row is armed for no long press, and a finger has no right-click.
        $this->assertTrue($row['menued']);
    }

    /**
     * ⚠️ HIDING IS NOT REMOVING, AND THE FRONT PAGE HAS TO AGREE WITH THE
     * CALENDAR. The row stays where it is at a third of its opacity — the hour
     * is still spoken for, and a card called Today that dropped it would answer
     * "what is my afternoon?" with a lie, to the one reader who would never
     * check.
     */
    public function test_a_hidden_meeting_is_still_a_row_and_drawn_faintly(): void
    {
        $this->googleEvent('Standup', '08:00:00');

        DB::table('google_event_hides')->insert([
            'user_id' => (int) $this->reader->id,
            'google_event_id' => 'evt-Standup',
            'created_at' => now(),
        ]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Standup', $row['title']);
        $this->assertTrue($row['muted']);
    }

    /**
     * ⚠️ THE RIGHT-CLICK OPT-OUT AND THE MEETING-HAS-NO-ANCHOR RULES ARE
     * TIER A DOM CONCERNS NOW, WITH NO PROP BEHIND THEM. `today_plan.tsx`
     * decides whether a row is a `<button>`, an `<a>` or a plain node, and
     * whether it needs an opt-out from `web/menu/row.ts`'s passive-element rule
     * — none of which `HomeScreen` states, because none of it is a fact
     * about the DATA. That coverage belongs to `today_plan.tsx`'s own
     * `__tests__` (batch 8c) and to `tests/js/tasks-menu.test.mjs`
     * (rev2 §15.3), not to a PHP feature test reading escaped Inertia JSON.
     * What is still this file's to prove — that a task row carries no url
     * and a meeting row carries no task/block identity — is pinned above.
     */

    public function test_the_row_menu_key_is_the_module_wide_one(): void
    {
        $this->assertArrayHasKey('row_menu', $this->lang);
    }

    // ------------------------------------------------------------- the arrangement

    public function test_the_card_leads_the_default_first_stack(): void
    {
        $props = $this->home()->inertiaProps();

        $firstStack = array_column($props['layout']['stacks'][0], 'card');
        $todayAt = array_search('today_plan', $firstStack, true);
        $badgesAt = array_search('badges', $firstStack, true);

        $this->assertNotFalse($todayAt);
        $this->assertNotFalse($badgesAt);
        $this->assertLessThan($badgesAt, $todayAt, 'today_plan must lead badges in the first stack');
    }

    /**
     * ⚠️ apply()'s OWN RULE, driven directly against the stored arrangement —
     * a full four-stack string written before phase 6 existed, exactly what
     * a reader who had already arranged their page has stored. today_plan
     * must arrive appended VISIBLE, not put away.
     */
    public function test_an_existing_arrangement_gains_the_card_appended_visible(): void
    {
        app(HomeCardPreference::class)->remember((int) $this->reader->id, [
            ['badges'],
            ['approvals', 'mentions', 'assigned', 'blocked'],
            ['notes', 'files'],
            [],
        ]);

        $card = $this->todayCard();

        // ⚠️ A LITERAL — see $this->lang's docblock.
        $this->assertSame('Today', $card['name']);
    }

    // ------------------------------------------------------------- helpers

    /**
     * @param string $title
     * @param string $time `H:i:s`.
     * @return void
     */
    private function googleEvent(string $title, string $time, string $who = 'reader'): void
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => (int) $this->reader->id,
            'account_email' => $who . '@example.test',
            'refresh_token' => 'refresh-' . $who . $this->reader->id,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        $calendarId = (int) GoogleCalendar::create([
            'account_id' => (int) $account->id,
            'google_calendar_id' => 'primary-' . $who . '@example.test',
            'summary' => 'Mine',
            'is_primary' => true,
            'is_shown' => true,
        ])->id;

        GoogleEvent::create([
            'account_id' => (int) $account->id,
            'calendar_id' => $calendarId,
            'google_event_id' => 'evt-' . $title . ($who === 'reader' ? '' : $who),
            'title' => $title,
            'start_date' => $this->today,
            'end_date' => $this->today,
            'start_time' => $time,
            'end_time' => $time,
            'all_day' => false,
            'duration_minutes' => 30,
        ]);
    }

    // --------------------------------------------- phase A2: the ↻ and the rule

    /**
     * ⚠️ THE ROW STATES THE SERIES IN ONE FIELD NOW, `blockRepeat` — the
     * whole rule `TaskTimeBlockRecurrenceService::createFromBlock()` built,
     * `id` included: the identity the menu gates its rows on and posts to,
     * riding in the same object as the shape the repeat editor opens on. The
     * old split between `data-block-recurrence` (the id) and
     * `data-block-repeat` (the rest) was a Blade-attribute concern; on the
     * wire it was always one object (`HomeScreen`'s docblock: "the rule id is
     * what the menu gates on… and the rest is the shape the editor opens
     * on" — both live under `blockRepeat` here).
     *
     * ⚠️ AND THE ROW IS STILL A BLOCK: `blockId` is what routes it, and
     * `taskId` is nowhere near it.
     */
    public function test_a_repeating_block_row_states_its_series_and_wears_the_mark(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $rule = app(TaskTimeBlockRecurrenceService::class)->createFromBlock(
            (int) $this->reader->id,
            (int) $block->id,
            ['frequency' => 'weekly', 'weekdays' => '1,3']
        );

        $row = $this->todayCard()['rows'][0];

        $this->assertIsArray($row['blockRepeat']);
        $this->assertSame((int) $rule->id, $row['blockRepeat']['id']);
        $this->assertSame('weekly', $row['blockRepeat']['frequency']);
        $this->assertSame('1,3', $row['blockRepeat']['weekdays']);
        $this->assertTrue($row['repeats']);
        $this->assertSame((int) $block->id, $row['blockId']);
        $this->assertNull($row['taskId']);
    }

    /**
     * ⚠️ A RESHAPED OCCURRENCE DROPS THE BADGE AND THE ROWS THAT GO WITH IT.
     * The block still names its rule in the database — that is the slot it is
     * holding — but the series may no longer redraw it, so the page must offer
     * "Repeat…" rather than an edit that would reshape everybody else's morning.
     * The whole difference is one field turning null, and this is the surface
     * that proves the reader can see it.
     */
    public function test_a_reshaped_occurrence_stops_saying_it_repeats(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        app(TaskTimeBlockRecurrenceService::class)->createFromBlock(
            (int) $this->reader->id,
            (int) $block->id,
            ['frequency' => 'daily']
        );

        $this->assertNotNull($this->todayCard()['rows'][0]['blockRepeat']);

        $this->blocks->resize((int) $this->reader->id, (int) $block->id, 30);

        $row = $this->todayCard()['rows'][0];

        $this->assertNull($row['blockRepeat']);
        $this->assertFalse($row['repeats']);
        $this->assertSame((int) $block->id, $row['blockId'], 'it is still a block row');
    }

    /**
     * ⚠️ AND A BLOCK NOBODY HAS REPEATED SAYS NOTHING AT ALL — the negative half,
     * which is what stops the two assertions above passing on a page that draws
     * the field unconditionally.
     */
    public function test_an_ordinary_block_row_carries_no_series_at_all(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Lunch',
            'block_date' => $this->today,
            'start_time' => '13:00',
            'duration_minutes' => 45,
        ]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Lunch', $row['title']);
        $this->assertNull($row['blockRepeat']);
        $this->assertFalse($row['repeats']);
    }

    /**
     * ⚠️ THE EDITOR IS REACHABLE FROM HOME, A PAGE WITH NO BLOCK ON IT, AND
     * THAT IS THE WHOLE POINT THIS TEST PROTECTS. The ⋯ panel that opens the
     * repeat editor (`resources/js/web/menu/row.ts`) is on every page, and the
     * blocks it serves appear on three surfaces — the day agenda, this card,
     * the planner's clock. A per-surface wiring is one the third surface would
     * have forgotten, silently: `row.ts` gates its two editor rows on the seam
     * being present, so a surface that forgot simply draws no rows rather than
     * breaking loudly. This test is the thing that notices.
     *
     * ⚠️ THE MECHANISM CHANGED ON 2026-09-17 AND THE POINT DID NOT. Until then
     * the editor was Blade — `@include('app.partials.block-repeat')` in
     * `resources/views/inertia.blade.php`, driven by `js/app/block-repeat.js`
     * — and this test read those five facts out of the rendered HTML. Phase 8
     * part 2b round 4a deleted the partial and the module together;
     * `resources/js/web/chrome/BlockRepeatDialogHost.tsx`, mounted once from
     * `Shell.tsx`, draws it now. So the assertion moves to where the
     * per-surface/every-surface question is actually decided today: Home's
     * own Inertia props carry the shared `chrome` prop, and that prop carries
     * `App\Services\BlockRepeatChrome`'s nine words. The host WITHDRAWS
     * `window.TasksBlockRepeat.ask` whenever they are absent (see its own
     * docblock), so "the bundle is on Home's page object" is exactly "the ⋯
     * panel will offer the editor here" — the same fact the five HTML
     * assertions used to stand for.
     *
     * ⚠️ AND IT IS READ OFF `chrome`, NOT OFF `cards.today_plan`. The words are
     * shared chrome rather than this card's own props, which is the same thing
     * the old version said when it refused to look at the card's HTML: a
     * screen-level prop would put the editor's vocabulary on each of the three
     * surfaces separately, and the third one is the one that gets forgotten.
     */
    public function test_the_repeat_editor_is_reachable_from_home(): void
    {
        $labels = (array) $this->home()->inertiaProps('chrome.dialogs.blockRepeat');

        // The nine words `BlockRepeatChrome::labels()` ships, named as
        // `blockRepeatSpec.ts` names them. `BlockRepeatLabelsAgreeTest` is the
        // authority for the list; this asserts it ARRIVES, on this page.
        $this->assertSame(
            ['repeat', 'repeatDaily', 'repeatWeekly', 'repeatMonthly', 'repeatYearly',
                'repeatEvery', 'repeatOnDays', 'repeatEndsOn', 'repeatEndsNever'],
            array_keys($labels),
            'Home no longer carries the block-repeat editor\'s own words, so BlockRepeatDialogHost'
            . ' withdraws window.TasksBlockRepeat.ask and web/menu/row.ts draws no editor row here.'
        );

        // ⚠️ NOT EMPTY, AND NOT THE KEY. A bundle of nine blank strings would
        // satisfy the shape above and draw a dialog with no labels on it.
        foreach ($labels as $name => $word) {
            $this->assertNotSame('', trim((string) $word), "chrome.dialogs.blockRepeat.{$name} is blank");
            $this->assertStringNotContainsString('app.repeat', (string) $word, "chrome.dialogs.blockRepeat.{$name} is the lang key, not the word");
        }

        // ⚠️ AND THE BLADE IS GONE, ASSERTED AGAINST THE VIEW'S OWN SOURCE
        // rather than the rendered document. `assertDontSee` on app markup
        // passes for free on this page — the Inertia skeleton ships almost no
        // app markup at all — so a rendered-HTML check here would be vacuous
        // in the one direction that matters. The root view is what used to
        // carry the include; this reads that file.
        $root = (string) file_get_contents(base_path('resources/views/inertia.blade.php'));

        $this->assertStringNotContainsString("@include('app.partials.block-repeat')", $root);
        $this->assertFileDoesNotExist(base_path('resources/views/app/partials/block-repeat.blade.php'));
        $this->assertFileDoesNotExist(base_path('resources/js/app/block-repeat.js'));
    }

    // ------------------------------------------- "Yesterday was never closed"

    /**
     * Phase S3 of dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md,
     * "Where it nudges → the home Today widget".
     *
     * ⚠️ ONE LINE AND A DOOR. Not a count, not a toast, not a badge on the
     * card's own tally — the proposal allows exactly this much.
     *
     * ⚠️ `unclosed`, NEVER A STRING SEARCH. Blade told the daily and weekly
     * nudges apart with a CSS class (`tasks-today-unclosed`), and this file
     * used to assert the daily line's ABSENCE by searching for that class —
     * which is exactly the conflation the two distinct nullable keys,
     * `unclosed` (this one) and `lastWeek` (the planner's), exist to end. A
     * string search here would let the two mean the same thing again under a
     * new spelling.
     */
    public function test_the_card_says_when_yesterday_was_never_closed(): void
    {
        $this->blockOn($this->yesterday());

        $card = $this->todayCard();

        $this->assertNotNull($card['unclosed']);
        // ⚠️ A LITERAL, see $this->lang's docblock.
        $this->assertSame('Close yesterday →', $card['unclosed']['text']);
        // The link lands on yesterday's plan, where the head offers its close.
        $this->assertSame(route('app.plan', ['day' => $this->yesterday()]), $card['unclosed']['href']);
        $this->assertNull($card['lastWeek'], 'the daily and weekly nudges are two distinct keys');
    }

    public function test_the_line_carries_its_own_lang_key(): void
    {
        $this->assertArrayHasKey('home_today_unclosed', $this->lang);
    }

    /**
     * ⚠️ NO GUILT FOR A DAY THAT HAD NO PLAN. A reader who never opened the
     * planner yesterday has no reckoning to have skipped, and telling them they
     * failed a ritual they have not adopted is the dark pattern this feature
     * was written against, in a smaller font.
     */
    public function test_nothing_is_said_when_yesterday_had_no_plan(): void
    {
        $this->assertNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ AND A BLOCK TODAY IS NOT A PLAN YESTERDAY. The day asked about is
     * yesterday and only yesterday — this is what fails if the controller ever
     * reaches for `$todayYmd` by mistake.
     */
    public function test_a_plan_for_today_alone_says_nothing_about_yesterday(): void
    {
        $this->blockOn($this->today);

        $this->assertNull($this->todayCard()['unclosed']);
    }

    public function test_nothing_is_said_when_yesterday_was_closed(): void
    {
        $this->blockOn($this->yesterday());

        app(TaskDayCloseService::class)->close((int) $this->reader->id, $this->yesterday(), null);

        $this->assertNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ A DEADLINE IS A DAY TOO. The drawer reckons over blocks AND over work
     * that was due — so a reader who set no hours aside but had something due
     * yesterday had a day to close.
     */
    public function test_a_deadline_alone_is_enough_to_have_had_a_day(): void
    {
        $this->tasks->create($this->spaceId, [
            'title' => 'Send the report',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->yesterday(),
        ], (int) $this->reader->id);

        $this->assertNotNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ AND A DAY WHOSE WORK WAS ALL FINISHED IS NOT REPROACHED. There is
     * nothing left to settle, so there is nothing to call the reader back for;
     * {@see \App\Services\OverviewDigest::dueOn()} counts OPEN work for
     * exactly this reason.
     */
    public function test_a_yesterday_whose_work_was_all_finished_says_nothing(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Send the report',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->yesterday(),
        ], (int) $this->reader->id);

        $this->tasks->complete($task, (int) $this->reader->id);

        $this->assertNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ EXACTLY ONE DAY OF MEMORY, WHICH IS THE PROPOSAL'S OWN RULE: *"guilt
     * compounding over a week of unclosed days is Sunsama's dark pattern, not
     * ours"*. The day before yesterday went unclosed with a plan on it, and the
     * product has nothing to say about it ever again.
     */
    public function test_only_yesterday_is_remembered(): void
    {
        $this->blockOn(Carbon::parse($this->today)->subDays(2)->format('Y-m-d'));

        $this->assertNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ SOMEBODY ELSE'S EVENING IS NOT YOURS. Every read of the ledger is
     * `WHERE user_id = ?`, and this is the page half of it.
     */
    public function test_another_admins_close_does_not_close_your_day(): void
    {
        $this->blockOn($this->yesterday());

        app(TaskDayCloseService::class)->close((int) $this->otherAdmin->id, $this->yesterday(), null);

        $this->assertNotNull($this->todayCard()['unclosed']);
    }

    /**
     * ⚠️ AN INSTANCE WITH NO LEDGER YET DRAWS THE CARD UNTOUCHED — the family's
     * own young-table posture, and the case `closeOf() === null` would have got
     * exactly backwards: it answers null for "no table" as well as for "not
     * closed", so the reproach would have appeared on every home page on the
     * instance for the length of a deploy.
     * {@see \App\Services\TaskDayCloseService::isUnclosed()}.
     */
    public function test_the_page_survives_the_ledger_not_existing_yet(): void
    {
        $this->blockOn($this->yesterday());

        $this->dropTableForTest('day_closes');

        $response = $this->renderAs($this->reader, '/');
        $response->assertStatus(200);

        $card = (array) $response->inertiaProps('cards.today_plan');

        $this->assertNull($card['unclosed']);
        // And the card itself is otherwise unharmed.
        $this->assertSame(route('app.plan'), $card['cta']['href']);
    }

    // --------------------------------------------- the clock still running

    /**
     * Phase T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "the
     * running presence". The Today card is the other place the day is looked
     * at, so it is handed the clock the planner's head is handed.
     *
     * ⚠️ THE PAYLOAD AND NOT THE MARKUP, deliberately: T1 is the server seam
     * and T2 draws it. What is pinned here is that the card's page is HANDED
     * the run, in the one shape every surface reads —
     * `cards.today_plan.run`, {@see \App\Services\HomeScreen::openRun()}.
     *
     * ⚠️ `elapsedSeconds`, NOT `elapsed_minutes` — and `url` DOES NOT CROSS
     * any more. §3.1's `OpenRun` shape: the presence line deliberately draws
     * no link, and the chip beside it is the door.
     */
    public function test_the_card_is_handed_the_clock_this_reader_has_running(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'The one still going'], (int) $this->reader->id);

        app(TaskTimeService::class)->startRun($task, (int) $this->reader->id);

        $run = $this->todayCard()['run'];

        $this->assertIsArray($run);
        $this->assertSame((int) $task->id, $run['taskId']);
        $this->assertSame('The one still going', $run['title']);
        $this->assertSame(0, $run['elapsedSeconds'], 'the clock was frozen the moment it started');
        $this->assertArrayHasKey('startedAt', $run);
        $this->assertArrayHasKey('elapsedSaid', $run);
        $this->assertArrayHasKey('proposedMinutes', $run);
        $this->assertArrayNotHasKey('url', $run);
    }

    /** No clock is null — the shape the card draws nothing at all for. */
    public function test_the_card_is_handed_null_when_no_clock_is_running(): void
    {
        $this->assertNull($this->todayCard()['run']);
    }

    /**
     * ⚠️ ONE ADMIN'S CLOCK IS THEIR OWN. `openRun()` is `WHERE user_id = ?`,
     * and this is the same scoping the card already keeps for blocks — pinned
     * from here as well, because a running presence on somebody else's timer
     * would be the worst version of it.
     */
    public function test_another_admins_clock_never_reaches_this_card(): void
    {
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->otherAdmin->id,
            'role' => 'owner',
        ]);
        $this->access->flush();

        $task = $this->tasks->create($this->spaceId, ['title' => 'Their clock'], (int) $this->otherAdmin->id);

        app(TaskTimeService::class)->startRun($task, (int) $this->otherAdmin->id);

        $this->assertNull($this->todayCard()['run']);
    }

    /**
     * ⚠️ AND THE PAGE SURVIVES THE RUNS TABLE NOT EXISTING YET — the posture
     * every young-table read on this page keeps. `openRun()` answers "nothing
     * is running", which is also the true answer there.
     */
    public function test_the_page_survives_the_runs_table_not_existing_yet(): void
    {
        $this->dropTableForTest('time_runs');

        $response = $this->renderAs($this->reader, '/')->assertStatus(200);

        $this->assertNull($response->inertiaProps('cards.today_plan.run'));
    }

    // ------------------------------------------------ play, and the presence

    /**
     * Phase T2 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. The
     * play cluster's whole gate is `blockId !== null && blockTask !== null
     * && blockTaskTime` (§3.1) — a block-backed row with a task it may be
     * timed against draws the same four controls the agenda's chips wear.
     * Which controls actually render, hidden or not, is `RunChip.tsx`'s own
     * business (batch 8l) now; this file's job is the gate the fields form.
     */
    public function test_a_block_row_carries_the_run_clusters_gate(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Write the appeal',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->reader->id);

        $block = $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame((int) $block->id, $row['blockId']);
        $this->assertSame((int) $task->id, $row['blockTask']);
        $this->assertTrue($row['blockTaskTime']);
        // The identity rule, again: not one task id anywhere in this card.
        $this->assertNull($row['taskId']);
    }

    /**
     * ⚠️ A BARE BLOCK NEVER. A run needs a task to land on, and the row that
     * carries no `blockTask` is exactly the row whose task this reader has lost
     * sight of — or which never named one. Offering to time work somebody may
     * not read would be the redaction undone by a button.
     */
    public function test_a_bare_block_row_gates_out_of_the_run_cluster(): void
    {
        $this->blockOn($this->today);

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Deep work', $row['title']);
        $this->assertNull($row['blockTask']);
    }

    /**
     * ⚠️ AND NOT ON A MEETING. Somebody else's claim on the hour has nothing in
     * this product to time against it, and no block for a stop to be filed to.
     */
    public function test_a_meeting_row_gates_out_of_the_run_cluster(): void
    {
        $this->googleEvent('Board call', '10:00');

        $row = $this->todayCard()['rows'][0];

        $this->assertSame('Board call', $row['title']);
        $this->assertNull($row['blockId']);
    }

    /**
     * Phase T2, "the running presence". The card draws the line the planner's
     * head draws, off the same payload — and it is drawn (by Tier A) whether
     * or not the reader may act on it, which is why `canStop`/`canDiscard`
     * arrive as their own booleans rather than being folded into whether the
     * run itself is present.
     */
    public function test_the_card_draws_the_clock_it_was_handed(): void
    {
        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'The one still going'],
            (int) $this->reader->id
        );

        app(TaskTimeService::class)->startRun($task, (int) $this->reader->id);

        $run = $this->todayCard()['run'];

        $this->assertSame((int) $task->id, $run['taskId']);
        $this->assertSame('The one still going', $run['title']);
        $this->assertArrayHasKey('startedAt', $run);
        $this->assertArrayHasKey('elapsedSeconds', $run);
        // ⚠️ AND THE TWO VERBS, which is the only thing here that proves the
        // screen handed down `canStop`/`canDiscard` as well as the payload.
        // Without them the reader has a clock they can neither settle nor
        // abandon — the same shape as somebody who genuinely lacks the
        // module's edit grant, and indistinguishable from it in every other
        // assertion in this file.
        $this->assertTrue($run['canStop']);
        $this->assertTrue($run['canDiscard']);
    }

    /**
     * ⚠️ NULL IS "NOTHING IS RUNNING", AND THE LINE IS STILL DRAWN — by
     * Tier A, which renders `RunPresence` unconditionally and shows nothing
     * for a null run rather than unmounting it (§3.1's note: a run started
     * from a chip above it must have somewhere to appear without a script
     * inventing markup). What this file can pin is the fact Tier A branches
     * on: a card with no rows still carries a `run` key, correctly null.
     */
    public function test_the_run_is_null_on_a_day_with_no_plan(): void
    {
        $card = $this->todayCard();

        $this->assertArrayHasKey('run', $card);
        $this->assertNull($card['run']);
        $this->assertSame([], $card['rows']);
    }

    /**
     * The day before {@see $today}, which is frozen.
     *
     * @return string
     */
    private function yesterday(): string
    {
        return Carbon::parse($this->today)->subDay()->format('Y-m-d');
    }

    /**
     * An hour this reader set aside on one day.
     *
     * @param string $ymd
     * @return void
     */
    private function blockOn(string $ymd): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $ymd,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);
    }

    /**
     * `GET /`, as the reader.
     *
     * ⚠️ THE PROPS ARE NOW THE ONLY THING ANY CALLER READS OFF IT. This used
     * to say "or (for the handful of tests that are genuinely about shared
     * Blade/vanilla-JS chrome) the raw HTML", and carried a `homeHtml()`
     * beside it. That handful was one test —
     * `test_the_repeat_editor_is_reachable_from_home()` — and the shared
     * chrome it was about crossed to React on 2026-09-17, so the helper had
     * no callers left and went with the assertions that used it. A future
     * test that genuinely needs the document can call `getContent()` on this;
     * a wrapper for nobody is a wrapper that rots.
     */
    private function home(): TestResponse
    {
        return $this->renderAs($this->reader, '/');
    }

    /**
     * The today_plan card's own props — the direct replacement for the old
     * `todayCardOf()` HTML slicer. {@see \App\Services\HomeScreen::todayPlanCard()}
     * is the authority for every key read off it below.
     *
     * @return array<string, mixed>
     */
    private function todayCard(): array
    {
        return (array) $this->home()->inertiaProps('cards.today_plan');
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — see
     * TimeBlockEndpointsTest's own class docblock: it memoises the signed-in
     * admin in a static that actingAs() does not know to clear.
     *
     * @param User $admin
     * @param string $url
     * @return TestResponse
     */
    private function renderAs(User $admin, string $url): TestResponse
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->get($url);
    }
}
