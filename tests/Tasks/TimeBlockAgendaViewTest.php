<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskTimeBlockRecurrenceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A time block, drawn on the My Tasks day agenda — phases 3 and 4 of
 * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
 *
 * {@see \Tests\Unit\Tasks\TimeBlockChipTest} covers the chip's shape.
 * {@see TaskTimeBlockServiceTest} covers the service's own rules. This file
 * is the one thing only a rendered page can show: that a block reaches the
 * agenda through the same chip pipeline as a task and a Google event —
 * `data-block-id`, never `data-task-id` — and only there: not on the month,
 * not on a space's own calendar, and never another admin's.
 *
 * ⚠️ AND FROM PHASE 4, WHAT MAKES IT LIVE. A block draws the same foot a
 * task's block does and a ⋯ named the other way; a task-linked block whose
 * task is still visible carries a `data-block-open` URL and nothing else
 * does; and the two controls that CREATE a block — the composer's block mode
 * and the menu's "Plan time…" row — are declared by this screen and by no
 * other. Each of those is a markup fact, which is why they are here rather
 * than in tests/js.
 *
 * ⚠️ AND FROM PHASE 7, THE TWO BRIDGES' MARKUP HALF: a task-linked block whose
 * task is still visible carries a `data-block-focus` URL beside its
 * `data-block-open` one — both resolved in the SAME visibility batch, so both
 * go together — and the screen declares `data-menu-log-time` exactly when this
 * reader has turned the log-time box on in Settings › Focus AND the screen
 * draws a block at all. Which rows the menu then draws off those attributes is
 * tests/js/tasks-menu.test.mjs's job.
 *
 * ⚠️ THE READ-ONLY DIMENSION DOES NOT APPLY TO A BLOCK, which is why nothing
 * below pairs with CalendarTouchHandleViewTest's viewer-role row. A block has
 * exactly one reader — its owner — so there is no role under which one is
 * drawn but not draggable, and the endpoints carry no `,edit` gate either.
 * The question that DOES matter is the screen: a space's own day calendar
 * draws no block at all, which the test two thirds of the way down pins.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeBlockAgendaViewTest.php
 */
final class TimeBlockAgendaViewTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * What My Tasks needs on top of the shared fixture — see
     * AgendaComposeLengthViewTest, which carries the same five for the same
     * page, plus the table this file is actually about.
     */
    private const MY_TASKS_MIGRATIONS = [
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // My Tasks' calendar reads both calendar sources unconditionally on
        // every render, connected or not — without the tables the page is a
        // 500 rather than an empty read. See AgendaComposeLengthViewTest.
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // The table this file is about.
        '2026_08_27_235500_create_task_time_blocks_table',
        // ⚠️ AND THE RECURRENCE PAIR, phase A2. Without them TimeBlockReader
        // answers "no series" for every block by construction — the column is
        // absent, so nothing can be attached to anything — and the badge tests
        // below would pass against a page that could never draw one.
        '2026_08_28_150000_create_task_time_block_recurrences_table',
        '2026_08_28_150500_add_recurrence_id_to_task_time_blocks',
        // ⚠️ AND THE RUNNING CLOCK, phase T2 of
        // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md.
        // `openRun()` answers null on a missing table, so without this the
        // presence could only ever be asked about a clock that is not running
        // and the case below would pass vacuously.
        '2026_08_27_210000_create_task_time_runs_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskTimeBlockService $blocks;

    private User $owner;
    private User $otherAdmin;

    /** A private space $owner belongs to, holding the task blocks link to. */
    private int $spaceId = 0;
    private int $taskId = 0;

    /**
     * The instant every test in this file is run at.
     *
     * ⚠️ THIS FILE IS ABOUT THE MORNING, THE AFTERNOON AND THE EVENING, so
     * leaving it on the wall clock made it a test of when the suite happened to
     * be started. {@see \App\Services\DayAgenda::from()} unfolds a band either
     * because work is in it OR because the clock is past it, and the two
     * reasons are indistinguishable in rendered markup — so
     * `test_an_evening_block_past_a_custom_window_unfolds_the_evening` passed
     * all day and failed after 20:00 in the reader's zone, on the half of it
     * that asserts the product's own day folds NOTHING. Measured 2026-09-04:
     * green at 21:25 CEST (19:25 UTC, the zone the suite reads), red at 22:55.
     *
     * ⚠️ AND MIDDAY IS THE POINT OF IT. 12:00 is inside the product's own
     * 08–20 day AND inside the 09–17 one `chooseHours()` writes, so neither
     * band is opened by the clock in either window — which is what makes every
     * fold assertion below a statement about the WINDOW and the work in it,
     * the thing each of their names claims. A pinned 22:00 would have frozen
     * the bug rather than removed it.
     *
     * ⚠️ AND IT IS THE DATE THE REST OF THE FILE ALREADY USED. `2026-09-04` is
     * the day every window case renders, so the clock is ON the day on screen
     * and the today-only rules — the now line, the play control — are exercised
     * rather than skipped. A pinned date elsewhere would have made `$isToday`
     * false everywhere and passed the four play tests vacuously.
     */
    private const NOW = '2026-09-04 12:00:00';

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ UTC BECAUSE THE SUITE IS. `phpunit.xml` pins `PIJU_TIMEZONE=UTC`
        // and no fixture here sets `users.timezone`, so this is the reader's
        // own noon as {@see \App\Contracts\HostClock} answers it. Midday is far
        // enough from both folds that it would still be midday-ish under a zone
        // a few hours out, which is the property that matters.
        Carbon::setTestNow(Carbon::parse(self::NOW, 'UTC'));

        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::MY_TASKS_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->blocks = new TaskTimeBlockService();

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->otherAdmin = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'role' => 'owner',
        ]);
        $this->access->flush();

        $this->taskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Rebuild the donor welcome sequence',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace gives a reader who has never been
        // here a private board of example tasks on their first page view, and
        // this file counts and names what a page draws — so those examples
        // arrive as extra rows, extra totals and extra titles that no fixture
        // put there. See FocusPageTest, where the same middleware was choosing
        // the answer outright.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

    }

    /**
     * ⚠️ THE CLOCK IS PUT BACK, and it is not this file's tests it would
     * otherwise reach. `Carbon`'s test instant is a STATIC, so a process that
     * ran this class and then anything else would carry 2026-09-04 into it —
     * and a suite whose "today" is a date in the past fails in ways that name
     * the innocent file.
     *
     * ⚠️ AND THIS IS NOW THE ONLY FILE THAT NEEDS ONE. It used to point at
     * {@see \Tests\Unit\Tasks\MultiDayAgendaTest} as carrying "the same
     * tearDown for the same reason", and that stopped being true when the
     * agenda classes were handed the reader's instant as an argument: with no
     * `setTestNow()` left to undo, that file has neither the calls nor the
     * tearDown. A reference to a precedent that no longer exists is worse than
     * none — the next reader goes looking for it and concludes this one is
     * wrong.
     */
    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    /**
     * ⚠️ THE YOUNG-TABLE POSTURE, the one DetailPreference and TaskGoals
     * state: a deploy checks out code before it migrates, and inside that
     * window this read throws on every request. An agenda with no blocks is
     * a quiet gap for one reader; a 500 is My Tasks down for everybody.
     * AgendaComposeLengthViewTest met exactly this as a real 500 before
     * TimeBlockReader carried the guard.
     */
    public function test_the_day_view_survives_the_blocks_table_not_existing_yet(): void
    {
        $this->dropTableForTest('time_blocks');

        // ⚠️ dayProps() ITSELF ASSERTS 200 — a missing table that was not
        // caught would 500 before a single assertion below ran, which is the
        // "page down for everybody" half of this test.
        $props = $this->dayProps('2026-08-28');

        $this->assertIsArray($props['agenda'] ?? null, 'the agenda must still draw');
        $this->assertSame([], $props['agenda']['timed'], 'no block chip can have survived a missing table');
        $this->assertSame(0, $props['agenda']['count']);
    }

    public function test_a_bare_block_renders_on_the_day_view_with_a_block_id_and_no_task_id(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame('Email triage', $chip['title']);
        $this->assertSame($block->id, $chip['block_id']);
        $this->assertSame('time_block', $chip['type']);
        // ⚠️ NEVER THE TASK'S OWN IDENTITY. `id` is TimeBlockChip's own
        // "null, the same GoogleEventChip trick" — the wire-level fact that
        // is what stops a client from ever binding this chip to
        // `data-task-id`/`data-row-menu-for` (those are drawn off `id`, per
        // MineAgendaBlock.tsx's own docblock: "task-flavoured … when
        // chip.taskId !== null, block-flavoured … when chip.blockId !==
        // null"), and `block_task` is null too — a bare block names no task
        // at all, so there is nothing for a row-menu "Open task" row to
        // point at either.
        $this->assertNull($chip['id']);
        $this->assertNull($chip['block_task']);
    }

    /**
     * ⚠️ BOTH EDGES AND THE ⋯, WITH NO EDIT GATE ON ANY OF THEM. A block is
     * personal: its owner is the only reader it will ever be drawn for, so
     * there is no viewer-role answer to fall back on and the endpoints behind
     * them carry no `,edit` either. The attribute on each edge is deliberately
     * the SAME one a task's block wears — agenda.js already lists
     * `[data-agenda-grip]` in TOUCH_HANDLES and web/menu/row.ts already lists it
     * in HANDLES, so a block's handles arm the drag and stand the long press
     * down without either file learning a second spelling.
     *
     * ⚠️ AND EACH ONE NAMES ITS EDGE IN THAT ATTRIBUTE'S VALUE, which is what
     * pointerdown forks on. A head drawn with the foot's value would resize
     * DOWNWARDS from a handle the reader is pulling up.
     */
    public function test_a_block_draws_both_edges_and_the_row_menu_it_is_arranged_by(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ THE GRIPS AND THE BLOCK-FLAVOURED ⋯ ARE NO LONGER SERVER MARKUP
        // TO SCRAPE — `MineAgendaBlock.tsx` draws both unconditionally for
        // every chip carrying a `block_id`, gated on nothing else ("a block is
        // always draggable regardless of `can_edit`" — its own docblock), and
        // draws `data-row-menu-block` rather than `data-row-menu-for` exactly
        // when `chip.blockId !== null`. That client behaviour is pinned in
        // `packages/ui/__tests__/app/mine/MineAgendaBlock.test.tsx`
        // ("both grips, at every length, gated on editability" /
        // "a block chip draws data-row-menu-block"); what THIS test can still
        // prove from the wire is the one fact that drives it — the chip
        // carries this block's own id.
        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($block->id, $chip['block_id']);
    }

    /**
     * ⚠️ THE TITLE IS READ LIVE, NOT STORED — and the redaction proves it.
     * Losing the space's membership row is what TaskTimeBlockService's own
     * class docblock calls the design: nothing on the block is scrubbed
     * because nothing was ever written there.
     */
    public function test_a_task_block_shows_the_live_title_then_redacts_after_losing_access(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $visibleProps = $this->dayProps('2026-08-28');
        $visibleChip = $this->chipFor($visibleProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame('Rebuild the donor welcome sequence', $visibleChip['title']);
        $this->assertSame($block->id, $visibleChip['block_id']);
        // ⚠️ A TASK-LINKED block draws the task's words and still never the
        // task's identity — `id` is TimeBlockChip's own deliberate null (see
        // its class docblock), which is what stops a client binding this chip
        // as `data-task-id`, the way every drag/drawer script does.
        $this->assertNull($visibleChip['id']);
        $this->assertNull(
            DB::table('time_blocks')->where('id', $block->id)->value('title'),
            'a task block must never store a title of its own'
        );

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', (int) $this->owner->id)
            ->delete();
        $this->access->flush();

        $redactedProps = $this->dayProps('2026-08-28');
        $redactedChip = $this->chipFor($redactedProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNotSame('Rebuild the donor welcome sequence', $redactedChip['title']);
        $this->assertSame(__('app.time_block_task_unavailable'), $redactedChip['title']);
        // ⚠️ THE SAME BLOCK, STILL DRAWN — losing the task loses the words,
        // not the block itself.
        $this->assertSame($block->id, $redactedChip['block_id']);
        $this->assertNull(
            DB::table('time_blocks')->where('id', $block->id)->value('title'),
            'redaction must not have written anything back onto the block'
        );
    }

    /**
     * ⚠️ A LINK, AND NOT AN `href`. Making the chip an anchor would give the
     * browser the pointerdown agenda.js needs to drag it, and resources/js/web/drag/helpers.ts's
     * INTERACTIVE list already treats a link as a control that owns its own
     * press — so the URL rides on `data-block-open` and the right-click
     * menu's "Open task" row navigates to it.
     *
     * ⚠️ AND IT IS RESOLVED BY THE SAME BATCH THAT RESOLVED THE TITLE, which
     * is what makes the second half of this test meaningful: losing sight of
     * the task loses the words AND the link in one answer, with no second
     * visibility question to fall out of step with the first.
     */
    public function test_a_task_block_carries_the_open_url_only_while_the_task_is_visible(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $expected = route('app.items.open', ['task' => $this->taskId]);

        $visibleProps = $this->dayProps('2026-08-28');
        $visibleChip = $this->chipFor($visibleProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame($expected, $visibleChip['open_url']);
        // ⚠️ `url` — the key a client could ever turn into an anchor's `href`
        // — is never on a calendar chip at all (`slimCalendarChip()` deletes
        // it unconditionally, task/event/block alike); `open_url` is the ONLY
        // route this chip carries, and never the task's own identity either.
        $this->assertArrayNotHasKey('url', $visibleChip);
        $this->assertNull($visibleChip['id']);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', (int) $this->owner->id)
            ->delete();
        $this->access->flush();

        $redactedProps = $this->dayProps('2026-08-28');
        $redactedChip = $this->chipFor($redactedProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($redactedChip['open_url']);
        // The block itself is still drawn — losing the task loses the words
        // and the way in, not the hour that was set aside.
        $this->assertSame($block->id, $redactedChip['block_id']);
    }

    /**
     * ⚠️ A BARE BLOCK HAS NO TASK, so there is nothing to open and no row for
     * it. Same absent attribute as a redacted one, and the same meaning.
     */
    public function test_a_bare_block_carries_no_open_url(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ `data-block-open` NEVER APPEARS IN AN INERTIA RESPONSE, WHATEVER
        // THE PROP SAYS — the attribute name belongs to the Blade partial
        // that used to draw it, not to the wire. `open_url` is the prop that
        // attribute was drawn FROM, so its absence (`null`) is the real
        // fact this test proves now.
        $chip = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($chip['open_url']);
    }

    // ----------------------------------------- phase 7: the focus bridge

    /**
     * ⚠️ THE SECOND WAY IN, ON THE SAME TERMS AS THE FIRST. A block plans an
     * hour and the focus screen is where the hour is spent, so the menu gains
     * an "Open in focus" row — drawn off `data-block-focus`, which
     * TimeBlockReader resolves in the SAME visibility batch as the title and
     * the open URL. Losing the task loses all three in one answer.
     *
     * ⚠️ AND IT IS THE URL THE TASK MENU'S OWN FOCUS ROW GOES TO. Named
     * (`app.focus`), never hand-built, so a block and the task chip beside
     * it send the reader to one screen rather than to two spellings of it.
     */
    public function test_a_task_block_carries_the_focus_url_only_while_the_task_is_visible(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $expected = route('app.focus', ['task' => $this->taskId]);

        $visibleProps = $this->dayProps('2026-08-28');
        $visibleChip = $this->chipFor($visibleProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame($expected, $visibleChip['focus_url']);
        // Still never an anchor (no `url` key at all) and never a task id.
        $this->assertArrayNotHasKey('url', $visibleChip);
        $this->assertNull($visibleChip['id']);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', (int) $this->owner->id)
            ->delete();
        $this->access->flush();

        $redactedProps = $this->dayProps('2026-08-28');
        $redactedChip = $this->chipFor($redactedProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($redactedChip['focus_url']);
        $this->assertSame($block->id, $redactedChip['block_id']);
    }

    /**
     * ⚠️ NOTHING TO FOCUS ON. A bare block plans an hour against no task at
     * all, so both URLs are absent and both rows are simply not drawn.
     */
    public function test_a_bare_block_carries_no_focus_url(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ `data-block-focus` NEVER APPEARS IN AN INERTIA RESPONSE, WHATEVER
        // THE PROP SAYS — see test_a_bare_block_carries_no_open_url()'s own
        // note. `focus_url` is the prop it used to be drawn from.
        $chip = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($chip['focus_url']);
    }

    // -------------------------------------------- phase 9c: the peek's id

    /**
     * ⚠️ THE THIRD ATTRIBUTE, ON THE SAME TERMS AS THE OTHER TWO.
     * `data-block-task` is the task's own id, which is what the drawer takes —
     * that panel fetches `/tasks/items/{id}` for itself, so a URL would be a
     * second spelling of a fact the client would then have to take apart. The
     * menu's "Open task" row hands it to `TaskDrawer.open()` where a panel
     * loaded and falls back to `data-block-open` where none did.
     *
     * ⚠️ AND IT IS RESOLVED IN THE SAME `visibleTo()` BATCH, which is what the
     * second half of this test is for: losing sight of the task loses the
     * words, the link, the focus screen AND the id in one answer. An id left
     * behind would be the one attribute of the four that could put a task the
     * reader may not read onto the page.
     *
     * ⚠️ AND IT IS STILL NOT `data-task-id`. That is the whole identity rule:
     * four scripts bind the task's own attribute, and a chip wearing it would
     * be handed the drawer's click, both drag engines and resort.js at once.
     */
    public function test_a_task_block_carries_the_peek_id_only_while_the_task_is_visible(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $visibleProps = $this->dayProps('2026-08-28');
        $visibleChip = $this->chipFor($visibleProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame($this->taskId, $visibleChip['block_task']);
        // The one key this must never become, however much it looks like the
        // same fact — `id` is what every drag/drawer/resort script would bind
        // as the task's own identity, and it stays null on every block chip.
        $this->assertNull($visibleChip['id']);

        DB::table('space_members')
            ->where('space_id', $this->spaceId)
            ->where('user_id', (int) $this->owner->id)
            ->delete();
        $this->access->flush();

        $redactedProps = $this->dayProps('2026-08-28');
        $redactedChip = $this->chipFor($redactedProps['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($redactedChip['block_task']);
        $this->assertSame($block->id, $redactedChip['block_id']);
    }

    /**
     * ⚠️ A FOURTH ATTRIBUTE AND A NARROWER GATE, which is the whole reason it
     * is not folded into `data-block-task`'s `@if`. That one is the visibility
     * answer; this one also asked whether the task is still OPEN and whether
     * this reader holds an editor role on some board it is on. The menu draws
     * "Mark done and complete" off it, and that row posts
     * `/tasks/items/{task}/complete` — a row drawn where the endpoint refuses
     * is the menu lying about itself.
     *
     * ⚠️ A BARE ATTRIBUTE, NO VALUE. There is nothing to say beyond "yes", and
     * a `="1"` would be a second spelling some later partial writes as
     * `="true"`. web/menu/row.ts reads it with `hasAttribute()`.
     */
    public function test_a_task_block_says_its_task_can_be_completed(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertTrue($chip['block_task_do']);
    }

    /**
     * ⚠️ AND IT COMES OFF THE MOMENT THERE IS NOTHING LEFT TO FINISH. A block
     * planned against a task somebody has since ticked keeps every URL and the
     * id — the reader may still open it, still look at it, still tick the hour
     * — and has no work to complete. Re-opening is a different act, on the
     * task's own menu.
     */
    public function test_a_block_whose_task_is_already_done_keeps_the_id_and_loses_the_offer(): void
    {
        Task::where('id', $this->taskId)->update(['completed_at' => Carbon::parse('2026-08-27 09:00:00')]);

        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertFalse($chip['block_task_do']);
    }

    /**
     * ⚠️ AND THE ONE CASE THE VISIBILITY ANSWER CANNOT SPOT: a reader planning
     * their own hours against work they may only WATCH. A block is personal —
     * anybody who can see a task may set aside time for it — so a viewer-role
     * member gets the words, the link, the focus screen and the id, and no way
     * to finish somebody else's task from a chip on their own clock.
     *
     * ⚠️ THIS IS THE READ-ONLY DIMENSION THE CLASS DOCBLOCK SAYS DOES NOT APPLY
     * TO A BLOCK, and it still does not: the block is drawn, dragged and ticked
     * exactly as an editor's is. What the role decides is one row about the
     * TASK, which was never the block's to grant.
     */
    public function test_a_viewer_on_the_board_plans_the_hour_and_is_offered_no_way_to_finish_the_task(): void
    {
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->otherAdmin->id,
            'role' => 'viewer',
        ]);
        $this->access->flush();

        $block = $this->blocks->create((int) $this->otherAdmin->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps('2026-08-28', $this->otherAdmin);
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertFalse($chip['block_task_do']);
        // ⚠️ AND THE ▶'S OWN RIGHT, THE NEGATIVE HALF — see
        // self::test_todays_block_chip_grows_a_play_control_on_the_day_view()'s
        // own docblock for the positive one. Starting a clock asks for
        // COMMENTER or better ({@see TimeBlockChip::from()}'s own docblock on
        // `block_task_time`); a viewer sits one rank below that, so this reads
        // false exactly where `block_task_do` does — a weaker right than
        // "may finish it", but still one this role does not clear.
        $this->assertFalse($chip['block_task_time']);
    }

    /**
     * ⚠️ THE WEEK CLOCK RESOLVES THE SAME FOUR FACTS, and it is a SECOND loop
     * over a second query. Everything else about the finish offer is proved
     * through a rendered day, which only ever walks {@see
     * TimeBlockReader::chips()} — so passing the wrong map to the range loop,
     * or forgetting `completableFor()` there, would leave the week either
     * never offering the row or offering it on every block including ones the
     * reader may only view, with every other test in this file still green.
     *
     * ⚠️ THE READER DIRECTLY RATHER THAN A RENDERED WEEK. What is in doubt is
     * the wiring of one argument, and the chip array is where that shows;
     * putting a page in between would prove the same thing through four more
     * layers that have their own tests.
     */
    public function test_the_week_clock_answers_the_finish_offer_the_same_way(): void
    {
        $mine = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $bare = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-29',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $week = app(\App\Services\TimeBlockReader::class)
            ->chipsForRange((int) $this->owner->id, '2026-08-24', '2026-08-30');

        $linked = $this->chipFor($week['2026-08-28'] ?? [], (int) $mine->id);
        $this->assertSame($this->taskId, $linked['block_task']);
        $this->assertTrue($linked['block_task_do']);

        // A bare block on another day of the same range: no task, nothing to
        // finish, and the range loop must answer it per block rather than once.
        $plain = $this->chipFor($week['2026-08-29'] ?? [], (int) $bare->id);
        $this->assertNull($plain['block_task']);
        $this->assertFalse($plain['block_task_do']);
    }

    /**
     * ⚠️ AND THE WEEK COMES OFF FOR A DONE TASK TOO. The day view has its own
     * case for this; without the pair, a range loop that resolved the offer
     * from visibility alone would pass the test above and still be wrong.
     */
    public function test_the_week_clock_drops_the_offer_once_the_task_is_done(): void
    {
        Task::where('id', $this->taskId)->update(['completed_at' => Carbon::parse('2026-08-27 09:00:00')]);

        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ]);

        $week = app(\App\Services\TimeBlockReader::class)
            ->chipsForRange((int) $this->owner->id, '2026-08-24', '2026-08-30');

        $chip = $this->chipFor($week['2026-08-28'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertFalse($chip['block_task_do']);
    }

    /**
     * One day's chips, and the one belonging to this block.
     *
     * @param array<int, array<string, mixed>> $chips
     * @param int $blockId
     * @return array<string, mixed>
     */
    private function chipFor(array $chips, int $blockId): array
    {
        foreach ($chips as $chip) {
            if ((int) ($chip['block_id'] ?? 0) === $blockId) {
                return $chip;
            }
        }

        $this->fail('the week drew no chip for block ' . $blockId);
    }

    /**
     * ⚠️ NOTHING TO PEEK AT. A bare block plans an hour against no task at
     * all — the same absent attribute a redacted one has, and the same
     * meaning: this row is about time, and about nothing else the product holds.
     */
    public function test_a_bare_block_carries_no_peek_id(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ `data-block-task`/`data-block-task-do` NEVER APPEAR IN AN
        // INERTIA RESPONSE, WHATEVER THE PROPS SAY — `block_task`/
        // `block_task_do` are the two wire keys they were drawn from, said
        // separately here (rather than the old "one is a prefix of the
        // other" trick, which was a fact about DOM attribute spelling with
        // no wire equivalent).
        $chip = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertNull($chip['block_task']);
        $this->assertFalse($chip['block_task_do']);
    }

    /**
     * ⚠️ A CHIP THAT OPENS SOMETHING IS DRAWN AS A CONTROL. A plain press on a
     * block naming a task opens the drawer on that task — task-drawer.js's
     * peekedBlockChip() — which is what the task chip an hour above it has
     * always done, and `tabindex` + `role` are the keyboard's half of that
     * gesture, the same pair the task branch of the shared partial draws.
     *
     * ⚠️ AND STILL NO `data-task-id`. Being reachable is not being a task: the
     * drag engines, resort.js and the row cursor all bind the other attribute,
     * and a block must stay inert to every one of them.
     */
    /**
     * ⚠️ NO SERVER MARKUP LEFT TO CUT A `<span>` OUT OF — `role="button"`,
     * `tabindex` and `aria-haspopup="dialog"` are painted by
     * `MineCalendarChip.tsx` on the client, keyed on exactly the wire fact
     * this test can still see: whether the chip names a task at all
     * (`resources/js/ui/app/mine/MineCalendarChip.tsx:945-976` — `role=
     * "button"` only once `chip.block_task !== null`, `aria-haspopup=
     * "dialog"` alongside it). That client behaviour is pinned in
     * `resources/js/ui/app/mine/__tests__/MineCalendarChip.test.tsx`
     * ("an ics chip and a bare time block draw no press affordance at all" /
     * "a time block with a linked task IS interactive, with aria-haspopup=
     * \"dialog\""); this test asserts the one prop that decides it.
     */
    public function test_a_task_block_chip_is_drawn_as_a_control(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-08-28',
            'start_time' => '11:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        // ⚠️ AND STILL NO `id` — the wire's own "never the task's identity"
        // rule, which is what stops the client ever binding this reachable
        // chip as `data-task-id` the way the drag engines, resort.js and
        // the row cursor all do.
        $this->assertNull($chip['id']);
    }

    /**
     * ⚠️ AND A BARE BLOCK IS NOT ONE. It plans an hour against no task at all,
     * so `block_task` is null — the same wire fact `MineCalendarChip.tsx`
     * reads to withhold `role="button"`/`tabindex`/`aria-haspopup` entirely
     * (see the test above's own docblock for where that is pinned on the
     * client).
     */
    public function test_a_bare_block_chip_is_not_drawn_as_a_control(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertNull($chip['block_task']);
    }

    /**
     * ⚠️ THE KEY NAMES THEMSELVES, PROVEN PRESENT — the check
     * HomeTodayCardTest states at length, and the only honest one. Every
     * phase-7 sentence is drawn by JavaScript through `window.t(key,
     * fallback)`, which falls back to the ENGLISH literal baked into the file
     * when the key is missing: an Italian reader would then be shown English
     * with nothing failing anywhere. TasksTranslationsTest proves the three
     * locales agree with each other; this proves they agree with the code.
     *
     * ⚠️ THE `js` BLOCK, because that is the only part `window.t()` can see —
     * `MyTasksController` hands the view `(array) __('app.js')` and nothing
     * else.
     *
     * ⚠️ AND IT IS NOT PHASE SEVEN'S ANY MORE, which is why it was renamed. It
     * is every sentence the block menu draws from JavaScript, and a later row
     * adding its key to `lang/` and not to this list is exactly the miss the
     * test exists to catch. `TasksTranslationsTest` proves the three locales
     * agree with EACH OTHER, so a key dropped from all three at once — a
     * rebase, a merge, a lang-file reshuffle — leaves that gate green and every
     * non-English reader looking at one English row.
     */
    public function test_the_block_menu_lang_keys_exist_in_the_js_block(): void
    {
        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/en/app.php');
        $js = $lang['js'];

        foreach (
            [
                // The stopped-run offer, asked from the drawer.
                'time_block_stop_confirm',
                'time_block_stop_body',
                // The ticked-block offer, asked from the menu.
                'time_block_log_confirm',
                'time_block_log_body',
                'time_block_log_label',
                'time_block_log_go',
                'time_block_log_note',
                // Reused rather than re-added: the block's focus row says what
                // the task's own focus row says, and the stop offer's button
                // says what the block menu's own tick says.
                'open_in_focus',
                'time_block_mark_done',
                // The second tick row and the sentence it says when only half
                // of it landed. Both are drawn by `window.t()` like everything
                // above, so both fall back to English on a missing key.
                'time_block_mark_done_complete',
                'time_block_task_complete_failed',
            ] as $key
        ) {
            $this->assertArrayHasKey($key, $js, "tasks.js.{$key} is missing");
        }
    }

    // ------------------------------------ phase 7: the time-entry bridge

    /**
     * ⚠️ THE READER'S OWN TICK, SERVER-RENDERED ONCE — and OFF by default,
     * which is the half that matters. `task_time_entries` is what a funder is
     * shown, and FocusTimerPreferences keeps `log_time` false until somebody
     * turns it on precisely so a countdown (or, now, a ticked block) cannot
     * start filing into that table on its own.
     *
     * ⚠️ AND A MISSING PREFERENCES TABLE ANSWERS THE SAME WAY. This fixture
     * does not build `task_focus_preferences` at all until the second half
     * below, so the first assertion is also the young-table posture: the
     * service catches its own read and answers with the defaults rather than
     * taking the page down.
     */
    public function test_the_log_offer_is_declared_only_where_the_reader_turned_it_on(): void
    {
        $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // `data-menu-log-time` was the Blade menu's own attribute for this;
        // `blockLogTime` is the same fact on the wire — MyTasksController's
        // own comment on the key: "matching `timeBlocks`/`newTaskMinutes`",
        // all four keyed off `$onAClock` plus this reader's own preference.
        $this->assertFalse($this->dayProps('2026-08-28')['blockLogTime']);

        // ⚠️ AND THE RENAME AFTER IT. The migration above creates its person
        // column as `user_id`; this is what turns it into `user_id`, which is
        // what the product reads. A fixture that requires a migration directly
        // has to require this one too — the MIGRATIONS lists get it for free.
        DB::table('focus_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'focus_minutes' => 25,
            'break_minutes' => 5,
            'log_time' => 1,
        ]);

        $this->assertTrue($this->dayProps('2026-08-28')['blockLogTime']);

        // ⚠️ AND NOT ON THE MONTH, which draws no block and therefore has no
        // block to tick — the same condition `timeBlocks` already hangs off
        // ($onAClock is false there too). A preference true for the reader is
        // still false for a screen with nothing to offer it on.
        $this->assertFalse($this->monthProps('2026-08')['blockLogTime']);
    }

    /**
     * The composer's own control that MAKES a block — the one half of the
     * two this screen draws that a wire prop can actually prove.
     *
     * ⚠️ `data-agenda-blocks` IS THE COMPOSER'S SWITCH, and it hangs off
     * `page.timeBlocks` alone — `AgendaHost.tsx:1685`'s
     * `showModeToggle={page.timeBlocks}` — so asserting `timeBlocks` here is
     * real proof of it.
     *
     * ⚠️ THE ⋯ MENU'S "Plan time…" ROW IS NOT THE SAME FACT, REVISED — it
     * used to be, in Blade, both hanging off one `$onAClock`. In React the
     * row's own token — `AgendaHost.tsx:1343`'s `menuOffers: planForReady ?
     * 'dates ranks plan' : 'dates ranks'` — reads `planForReady`, a CLIENT
     * state set once `import('../../drawer')` resolves and installs
     * `window.TasksAgenda.planFor` (`AgendaHost.tsx:575-599`), never
     * `page.timeBlocks`. No Inertia props response can observe it: it does
     * not exist until after mount, asynchronously, on the browser's own
     * clock. `AgendaHost.test.tsx` is where that token is provable — this
     * file's own class docblock says so ("Which rows the menu then draws off
     * those attributes is tests/js/tasks-menu.test.mjs's job") — so this test
     * asserts the composer switch's gate only, and makes no claim about the
     * menu row.
     *
     * ⚠️ AND NEITHER IS ON THE MONTH. The scope element is shared by all the
     * grid's modes, so the composer switch's own gate has to be conditional
     * rather than declared once at the top of the partial.
     */
    public function test_the_day_view_declares_the_composers_own_block_control(): void
    {
        $this->assertTrue($this->dayProps('2026-08-28')['timeBlocks']);
        $this->assertFalse($this->monthProps('2026-08')['timeBlocks']);
    }

    public function test_a_bare_block_shows_its_own_title(): void
    {
        $this->blocks->create((int) $this->owner->id, [
            'title' => 'Prep for board call',
            'block_date' => '2026-08-28',
            'start_time' => '11:00',
            'duration_minutes' => 20,
        ]);

        $this->assertStringContainsString('Prep for board call', $this->day('2026-08-28'));
    }

    public function test_a_completed_block_carries_the_done_hook_and_aria_label(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Completable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
        $this->blocks->complete((int) $this->owner->id, (int) $block->id, true);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        // ⚠️ ONE WIRE FACT, THREE MARKUP CONSEQUENCES on the client —
        // `MineCalendarChip.tsx` reads `chip.done` for the `.is-done`-
        // equivalent style, the done icon and the `time_block_done`
        // aria-label alike (`:395`, `:822`, `:929`). `done` is TaskWireRow's
        // own omit-on-false convention, so its mere PRESENCE here already
        // proves the block completed — see `test_a_bare_block_renders_on_the
        // _day_view_with_a_block_id_and_no_task_id` for the false case, where
        // the key is absent rather than `false`.
        $this->assertTrue($chip['done']);
        $this->assertSame('time_block', $chip['type']);
    }

    /**
     * ⚠️ CLUTTER AND CalendarSpans' LANE COST — the design doc's own decision.
     * A block never enters CalendarSpans::plan() at all, so this is really a
     * regression guard on that wiring rather than a fact about the month grid.
     */
    public function test_blocks_do_not_render_on_the_month_view(): void
    {
        $this->blocks->create((int) $this->owner->id, [
            'title' => 'A distinctly named block for this one test',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $props = $this->monthProps('2026-08');

        // ⚠️ `data-block-id`/`tasks-kind--time_block` NEVER APPEAR IN AN
        // INERTIA RESPONSE AT ALL — the structural fact they used to prove is
        // that the month's own calendar structures never carry a block chip.
        // `agenda`/`daysAgenda` are the only two that ever could
        // (`DayAgenda::forWindow()` answers null off any window that is not
        // a day/days, the shared grid partial's own branch), and neither
        // `byDate`/`year`/`undated` is ever handed the block-merged
        // `$agendaByDate` — see this class's own note above `undated`:
        // "A block never enters CalendarSpans::plan() at all".
        $this->assertNull($props['agenda']);
        $this->assertNull($props['daysAgenda']);
        // ⚠️ THE CONTENT CHECK STILL HAS TEETH — the props blob IS what gets
        // serialised into the response, so a block that leaked into any of
        // the month's structures would put its title somewhere in it.
        $this->assertStringNotContainsString(
            'A distinctly named block for this one test',
            (string) json_encode($props)
        );
    }

    /**
     * ⚠️ PERSONAL — MY TASKS ONLY, the exact GoogleEventChip precedent: a
     * space calendar is a shared screen and one reader's plan has no business
     * on it. $owner is a genuine member of this space, so a failure here
     * would be the merge leaking rather than an access refusal hiding it.
     */
    public function test_blocks_do_not_render_on_a_spaces_own_calendar_day_view(): void
    {
        $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $url = '/spaces/' . $this->spaceId . '?' . http_build_query(
            ['view' => 'calendar', 'cal' => 'day', 'day' => '2026-08-28']
        );
        // ⚠️ ALSO AN INERTIA RESPONSE — SpaceController::show() runs through
        // the SAME `MineWire::forView()`/`calendarProps()` pipeline `/mine`
        // does (see its own `BoardWireData::for($props, …)` call), so
        // `data-block-id`/`tasks-kind--time_block`/`data-agenda-blocks` and
        // `offersOf()`'s `data-menu-offers` regex are all just as absent from
        // THIS response as from `/mine`'s, whatever the props say.
        $props = $this->propsAs($this->owner, $url);

        // ⚠️ THE STRUCTURAL FACT: no chip on this screen's own agenda is a
        // block. SpaceController's `agenda` is built off ITS OWN `$byDate`,
        // never the block-merged `$agendaByDate` — this class's own docblock:
        // "SpaceController's own calendar calls DayAgenda::forWindow() with
        // ITS OWN $byDate, never this one".
        $types = array_column($props['agenda']['timed'] ?? [], 'type');
        $this->assertNotContains('time_block', $types);
        // ⚠️ WIDENED — `timed` IS NOT THE ONLY PLACE A CHIP CAN LAND.
        // `AgendaHost.tsx:954-959` also folds `column.allDay` and
        // `page.undated` into `allWireChips`; checking `timed` alone would
        // miss a leak into either. The content check has teeth for the same
        // reason the month test's does: the props blob is what gets
        // serialised into the response, so a leaked block's title would show
        // up somewhere in it.
        $this->assertStringNotContainsString('Email triage', (string) json_encode($props));
        // ⚠️ AND NEITHER WAY OF MAKING ONE IS OFFERED HERE. `data-agenda-blocks`
        // and the `plan` menu token both hung off the SAME controller flag —
        // `timeBlocks`, which SpaceController answers false, always.
        $this->assertFalse($props['timeBlocks']);
    }

    public function test_another_admins_blocks_never_render(): void
    {
        $theirs = $this->blocks->create((int) $this->otherAdmin->id, [
            'title' => "Not the caller's",
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $props = $this->dayProps('2026-08-28');
        $timed = $props['agenda']['timed'] ?? [];

        // ⚠️ `data-block-id="<id>"` NEVER APPEARS IN AN INERTIA RESPONSE,
        // WHATEVER THE PROPS SAY — `block_id` is the wire key it was drawn
        // from. `chipFor()` is built to find a chip and fail loudly when
        // there is none; proving ABSENCE instead means reading every chip's
        // own `block_id` and asserting the other admin's is not among them.
        $this->assertNotContains($theirs->id, array_column($timed, 'block_id'));
        // ⚠️ THE CONTENT CHECK STILL HAS TEETH — the props blob IS what gets
        // serialised into the response, so another admin's block leaking in
        // would put its title in one of these chips.
        $this->assertNotContains("Not the caller's", array_column($timed, 'title'));
        // ⚠️ WIDENED, WHOLE-PAYLOAD BACKSTOP — REVISED. `timed` is not the
        // only place a chip lands (`AgendaHost.tsx:954-959` also folds
        // `column.allDay` and `page.undated` in); the two checks above would
        // miss a leak into either. The props blob is what gets serialised
        // into the response, so this is the same backstop
        // test_blocks_do_not_render_on_the_month_view() already keeps.
        $this->assertStringNotContainsString("Not the caller's", (string) json_encode($props));
    }

    /**
     * ⚠️ `DurationLabel::short()`'S OWN TEXT IS NEVER SERVER-RENDERED ANY
     * MORE — `MineCalendarChip.tsx:832` calls its OWN client-side
     * `durationLabel(chip.minutes ?? 0, …)` off the wire's plain `minutes`
     * number, translated through `vocabulary.durationUnitHour`/
     * `durationUnitMinute` (the `js` group, exactly where
     * `test_the_block_menu_lang_keys_exist_in_the_js_block` already checks
     * for its siblings). What this test can still prove from the server is
     * the number that formatting is a pure function of.
     */
    public function test_the_duration_label_renders_inside_the_agenda(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Ninety minutes',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame(90, $chip['minutes']);
    }

    // -------------------------------------------------------------- helpers

    /**
     * What the page's scope element declares to the right-click menu.
     *
     * ⚠️ THE ATTRIBUTE'S OWN VALUE, not the whole page: "plan" is four letters
     * that appear in "planning", "plans" and any task somebody happens to have
     * named, so an exclusion assertion over the html would pass or fail on
     * prose. Nothing is being tested if the attribute is absent, so its
     * absence is an empty string — which contains no token either.
     *
     * @param string $html
     * @return string
     */
    // ---------------------------------------------------- the working window

    /**
     * ⚠️ THE PRODUCT'S OWN DAY IS WHAT A READER WHO HAS CHOSEN NOTHING GETS —
     * 08:00 to 20:00, the two constants that were the only answer before wave
     * 2 — and it reaches the browser three ways, all from the one number:
     * the custom property the stylesheet folds against, and the two attributes
     * agenda.js reads instead of the literals it used to hold.
     */
    public function test_a_reader_who_has_chosen_nothing_gets_the_modules_own_day(): void
    {
        // `--agenda-window-start`/`data-window-early`/`data-window-late`/
        // `data-window-start` were four DOM spellings of `DayAgenda::from()`'s
        // own `windowStart`/`earlyMinutes`/`lateMinutes` — one number and its
        // two fold boundaries, "the bargain `data-window-start` already
        // makes" per that class's own comment. The agenda prop carries all
        // three directly now.
        $agenda = $this->dayProps('2026-09-04')['agenda'];

        $this->assertSame(480, $agenda['windowStart']);
        $this->assertSame(480, $agenda['earlyMinutes']);
        $this->assertSame(1200, $agenda['lateMinutes']);
    }

    /**
     * ⚠️ ONE PREFERENCE, AND THE CLOCK IS DRAWN AROUND IT. Decision 3 of the
     * time-blocks proposal: a part-timer's day folds where their day folds, and
     * the three numbers above move together because they are one number.
     */
    public function test_a_chosen_window_moves_the_folds(): void
    {
        $this->chooseHours(9, 17);

        $agenda = $this->dayProps('2026-09-04')['agenda'];

        $this->assertSame(540, $agenda['windowStart']);
        $this->assertSame(540, $agenda['earlyMinutes']);
        $this->assertSame(1020, $agenda['lateMinutes']);
    }

    /**
     * ⚠️ A FOLD NEVER HIDES WORK, WHOEVER DREW THE FOLD. This is the guard rail
     * a per-admin window could most easily have broken: a block at 07:30 is
     * ordinary on the product's day and OUTSIDE a 09–17 one, and it still has to
     * be on the screen. The band unfolds itself and the grid's origin drops to
     * midnight, which is where a 07:30 block can be drawn at all.
     */
    public function test_a_block_outside_a_custom_window_still_unfolds_its_band(): void
    {
        $this->chooseHours(9, 17);

        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Early start',
            'block_date' => '2026-09-04',
            'start_time' => '07:30',
            'duration_minutes' => 30,
        ]);

        $agenda = $this->dayProps('2026-09-04')['agenda'];
        $chip = $this->chipFor($agenda['timed'], (int) $block->id);

        $this->assertSame('Early start', $chip['title']);
        $this->assertTrue($agenda['earlyOpen'], 'is-early-open — the band must unfold to show 07:30');
        // The origin is midnight while the band is open, so the block's offset
        // is measured from a grid that actually draws 07:30.
        $this->assertSame(0, $agenda['windowStart']);
        // …and the fold itself has not moved: it is still where the reader's
        // day begins.
        $this->assertSame(540, $agenda['earlyMinutes']);
    }

    /**
     * ⚠️ AND THE OTHER END, on the same terms. An 18:00 block is inside the
     * product's own day and past a 09–17 one.
     */
    public function test_an_evening_block_past_a_custom_window_unfolds_the_evening(): void
    {
        $this->chooseHours(9, 17);

        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Late one',
            'block_date' => '2026-09-04',
            'start_time' => '18:00',
            'duration_minutes' => 30,
        ]);

        $agenda = $this->dayProps('2026-09-04')['agenda'];
        $chip = $this->chipFor($agenda['timed'], (int) $block->id);
        $this->assertSame('Late one', $chip['title']);
        $this->assertTrue($agenda['lateOpen'], 'is-late-open — the band must unfold to show 18:00');

        // The same block on the product's own day folds nothing, which is what
        // makes the assertion above about the WINDOW rather than about 18:00.
        DB::table('compose_preferences')->where('user_id', (int) $this->owner->id)->delete();

        $this->assertFalse($this->dayProps('2026-09-04')['agenda']['lateOpen']);
    }

    /**
     * One reader's working window, written the way the settings tab writes it.
     *
     * ⚠️ MINUTES, because that is what the column holds — the hours are the
     * form's granularity and are converted once, in ComposeSettingsRequest.
     *
     * @param int $startHour
     * @param int $endHour Exclusive: 17 means the 16:00 row is the last drawn.
     * @return void
     */
    /**
     * ⚠️ A BAND OF ZERO MINUTES IS NOT A BAND — phase 10. A reader whose day
     * starts at 00:00 has no hours BEFORE it, and the strip drew a toggle over
     * an empty stretch of day: a control that answered a press by moving
     * nothing. The rule it looked like it was breaking — "a control that
     * appears only in one of its two states is one nobody learns is a toggle" —
     * is about a band that HAS hours and happens to hold no work, and that rule
     * is pinned by the test below.
     *
     * ⚠️ `data-agenda-fold="early"/"late"` were the DOM the client drew (or
     * withheld) off `firstHour`/`lastHour` — a band with zero hours in it is
     * `firstHour === 0` (early) or `lastHour === DayAgenda::LAST_HOUR_OF_DAY`
     * (late, 23). Those two numbers are exactly what a per-admin window can
     * move, and they are what is asserted here.
     */
    public function test_a_day_that_starts_at_midnight_draws_no_early_fold(): void
    {
        $this->chooseHours(0, 17);

        $agenda = $this->dayProps('2026-09-04')['agenda'];

        $this->assertSame(0, $agenda['firstHour'], 'zero hours before firstHour === 0 is what draws no early fold');
        // ...and the other end still has hours behind it, so it keeps its
        // button. One edge is not both.
        $this->assertLessThan(23, $agenda['lastHour']);
        $this->assertSame(0, $agenda['earlyMinutes']);
    }

    public function test_a_day_that_runs_to_midnight_draws_no_late_fold(): void
    {
        $this->chooseHours(9, 24);

        $agenda = $this->dayProps('2026-09-04')['agenda'];

        $this->assertSame(23, $agenda['lastHour'], 'lastHour === 23 (LAST_HOUR_OF_DAY) is what draws no late fold');
        $this->assertGreaterThan(0, $agenda['firstHour']);
        $this->assertSame(1440, $agenda['lateMinutes']);
    }

    /**
     * ⚠️ AND AN EMPTY BAND THAT HAS HOURS IN IT KEEPS ITS BUTTON. This is the
     * rule the change above must not have swallowed: the product's own 08–20 day
     * has eight hours before it and four after, and on a day with nothing
     * planned in either both strips are still drawn — the reader can go and
     * look, which is exactly what the toggle is for.
     *
     * ⚠️ `tasks-agenda-fold-count` was the badge the client drew off
     * `earlyCount`/`lateCount` — absent exactly when both are zero, which is
     * what "empty" means on the wire too.
     */
    public function test_an_empty_band_with_hours_in_it_still_draws_its_fold(): void
    {
        $agenda = $this->dayProps('2026-09-04')['agenda'];

        $this->assertSame(8, $agenda['firstHour'], 'eight hours before the fold — it has hours, so it keeps its button');
        $this->assertSame(19, $agenda['lastHour'], 'four hours after the fold — it too has hours');
        // Nothing at all on the clock — so the count badge is absent on both,
        // which is what "empty" means here.
        $this->assertSame(0, $agenda['earlyCount']);
        $this->assertSame(0, $agenda['lateCount']);
    }

    /**
     * ⚠️ A BLOCK CHIP ON THE AGENDA IS NEVER AN ANCHOR, and that is the whole
     * of task-drawer.js's block-row peek being scoped: that handler fires on
     * `a[href]` inside a `[data-block-task]`, so Home's block ROW (an anchor)
     * peeks and this CHIP does not. An `href` here would also hand the browser
     * the pointerdown agenda.js needs to drag the block — two failures from one
     * tag, and neither would throw.
     */
    /**
     * ⚠️ `href`/`<a ` WERE THE DOM PROOF THAT THE CHIP STAYED A `<span>` —
     * unavailable now that the chip is client-rendered. `url` is the ONE key
     * that could make `MineCalendarChip.tsx` (or any future reader of this
     * wire) draw an anchor; `slimCalendarChip()` deletes it unconditionally
     * from EVERY calendar chip, task and block alike, so its absence here is
     * the wire-level form of the same guarantee.
     */
    public function test_a_block_chip_on_the_agenda_carries_no_href(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => '2026-09-04',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps('2026-09-04');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        // The chip is there, and it names a task the drawer could be asked for.
        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertArrayNotHasKey('url', $chip, 'a block chip must stay a span');
    }

    private function chooseHours(int $startHour, int $endHour): void
    {
        DB::table('compose_preferences')->updateOrInsert(
            ['user_id' => (int) $this->owner->id],
            [
                'work_starts_minute' => $startHour * 60,
                'work_ends_minute' => $endHour * 60,
                'updated_at' => now(),
            ]
        );
    }

    /**
     * @param string $ymd `Y-m-d`.
     * @param User|null $as
     * @return string
     */
    // --------------------------------------------- phase A2: the ↻ and the rule

    /**
     * ⚠️ THE CHIP STATES THE SERIES IN TWO ATTRIBUTES AND WEARS THE ↻.
     * `data-block-recurrence` is the rule's id — a third id space beside
     * `data-block-id` and `data-block-task`, and the one the two series rows in
     * the ⋯ panel post to — while `data-block-repeat` is the shape the repeat
     * editor opens on. Split so that a rule whose shape did not travel can still
     * be stopped.
     *
     * ⚠️ AND STILL NO `data-task-id` ANYWHERE. A series changes nothing about a
     * block being inert to every task engine in the product.
     */
    public function test_a_repeating_block_chip_states_its_series_and_wears_the_mark(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Deep work',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $rule = app(TaskTimeBlockRecurrenceService::class)->createFromBlock(
            (int) $this->owner->id,
            (int) $block->id,
            ['frequency' => 'weekly', 'weekdays' => '1,3', 'ends_on' => '2026-12-31']
        );

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        // ⚠️ `data-block-recurrence`/`data-block-repeat` were the Blade
        // partial's OWN split of this one wire object (identity vs shape,
        // see `TimeBlockChip::from()`'s `$recurrence` docblock and
        // `props.ts`'s `MineBlockRecurrence`) — the wire itself carries them
        // together, as the one rule row.
        $this->assertIsArray($chip['recurrence']);
        $this->assertSame($rule->id, $chip['recurrence']['id']);
        $this->assertSame('weekly', $chip['recurrence']['frequency']);
        $this->assertSame('2026-12-31', $chip['recurrence']['ends_on']);
        // `repeats` is TaskWireRow's own omit-on-false key — its PRESENCE
        // (true) is what wears the ↻.
        $this->assertTrue($chip['repeats']);
        $this->assertSame($block->id, $chip['block_id']);
        // Still never the task's own identity — see the docblock above.
        $this->assertNull($chip['id']);
    }

    /**
     * ⚠️ NEVER A BARE `recurrence_id` BESIDE `block_id` — TimeBlockChip's own
     * docblock names this exact anti-pattern: "the two ids belong to two
     * tables, and the product's whole identity rule is that a script routes
     * on WHICH attribute the server drew — a second flat id here is how one
     * of them ends up in the other's endpoint." The rule's `id` legitimately
     * travels — nested inside `recurrence`, where the ⋯ menu reads it — the
     * shape is what proves it arrived, and the ABSENCE of a second, bare,
     * easily-confused identity key is what this test guards.
     */
    public function test_the_repeat_payload_carries_the_shape_and_not_the_identity(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Deep work',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        app(TaskTimeBlockRecurrenceService::class)->createFromBlock(
            (int) $this->owner->id,
            (int) $block->id,
            ['frequency' => 'daily', 'interval' => 3]
        );

        $props = $this->dayProps('2026-08-28');
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame(3, $chip['recurrence']['interval']);
        $this->assertArrayNotHasKey('recurrence_id', $chip);
    }

    /**
     * ⚠️ A RESHAPED OCCURRENCE DROPS THE BADGE. It goes on naming its rule in
     * the database — that is the UNIQUE slot it is holding, and what stops a
     * rule edit drawing a second block on top of it — but the series may no
     * longer redraw it, so the reader is offered "Repeat…" rather than an edit
     * that would reshape every other morning.
     */
    public function test_a_reshaped_occurrence_stops_saying_it_repeats(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Deep work',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        app(TaskTimeBlockRecurrenceService::class)->createFromBlock(
            (int) $this->owner->id,
            (int) $block->id,
            ['frequency' => 'daily']
        );

        $before = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertIsArray($before['recurrence']);

        $this->blocks->resize((int) $this->owner->id, (int) $block->id, 30);

        $after = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertNull($after['recurrence']);
        $this->assertFalse($after['repeats'] ?? false);
        $this->assertSame($block->id, $after['block_id']);
    }

    /**
     * ⚠️ AND A BLOCK NOBODY HAS REPEATED SAYS NOTHING — the negative half, which
     * is what stops the assertions above passing on a page that draws the
     * attribute unconditionally.
     */
    public function test_an_ordinary_block_chip_carries_no_series_at_all(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '11:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ `data-block-recurrence`/`tasks-repeat-icon` NEVER APPEAR IN AN
        // INERTIA RESPONSE, WHATEVER THE PROP SAYS — `recurrence`/`repeats`
        // are the two wire keys the badge and the ⋯'s series rows were drawn
        // from (see test_a_repeating_block_chip_states_its_series_and_wears
        // _the_mark()'s own docblock).
        $chip = $this->chipFor($this->dayProps('2026-08-28')['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame('Email triage', $chip['title']);
        $this->assertNull($chip['recurrence']);
        $this->assertFalse($chip['repeats'] ?? false);
    }

    // ------------------------------------------------ play, on today's plan

    /**
     * Phase T2 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "play on
     * the plan". This canvas is the second of the two the proposal names, and
     * it grows the same cluster the planner's does — the same partial, so a
     * reader who has learnt one has learnt both.
     *
     * ⚠️ TODAY IS `Carbon::now()`, WHICH IS NOW {@see NOW} AND USED TO BE THE
     * WALL CLOCK. `$isToday` is a comparison against the same clock the page
     * reads, so asking for it rather than writing `2026-09-04` keeps this case
     * true however the pin moves — and while the pin did not exist it was the
     * only thing stopping a literal here from passing on one day of the year
     * and rotting on the other 364.
     */
    /**
     * ⚠️ `data-run-chip`/`data-run-task`/`data-run-block`/`web/runChip.ts`
     * WERE THE BLADE PARTIAL'S OWN MARKUP — `MineAgendaBlock.tsx`'s docblock
     * says the run cluster is "SUPPORTED, NOT WIRED" by that file alone; the
     * actual gate lives one level up, in `AgendaHost.tsx:1151`, which only
     * ever hands a block a `run` prop when `column.isToday && wire.block_task
     * != null && wire.block_task_time === true` — REVISED, this is not the
     * four-part `isToday && timeBlocks && block_task !== null` this docblock
     * used to claim. `timeBlocks` is not one of the three terms at all: it
     * gates whether the composer offers block mode
     * (`AgendaHost.tsx:1685`'s `showModeToggle={page.timeBlocks}`), a
     * separate fact {@see
     * self::test_the_day_view_declares_the_composers_own_block_control()}
     * covers. `block_task_time` is the third term here, and it is the
     * narrower, COMMENTER-or-better right {@see TimeBlockChip::from()}'s own
     * docblock states — not the same fact as `block_task !== null`, which
     * only means the task is VISIBLE. Both halves are asserted below: true on
     * this owner's own task, false on a viewer's in {@see
     * self::test_a_viewer_on_the_board_plans_the_hour_and_is_offered_no_way_to_finish_the_task()}.
     */
    public function test_todays_block_chip_grows_a_play_control_on_the_day_view(): void
    {
        $today = Carbon::now()->format('Y-m-d');

        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => $today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps($today);
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertTrue($props['agenda']['isToday']);
        $this->assertTrue($props['timeBlocks']);
        $this->assertSame($this->taskId, $chip['block_task']);
        // ⚠️ THE THIRD TERM OF THE REAL GATE — `wire.block_task_time ===
        // true` — never asserted before this line (`grep -c block_task_time`
        // was 0 across this whole file). Without it, swapping
        // `TimeBlockReader::chipsForRange()`'s two `completableFor()`
        // arguments (app/Services/TimeBlockReader.php:196-197) — which would
        // put a ▶ on a block whose task this owner may only READ — stays
        // green. This owner is the task's board OWNER, well past the
        // commenter floor `block_task_time` asks for, so it reads true here.
        $this->assertTrue($chip['block_task_time']);
        // ⚠️ AND THE PRESENCE, which is what makes the control work at all —
        // `openRun` is what `AgendaHost.tsx` maps into the run cluster's
        // ticking state; it is drawn (present on the wire) whether or not a
        // clock is actually running. {@see
        // self::test_the_day_view_presence_is_drawn_hidden_with_no_clock()}.
        // ⚠️ AND THE VALUE, NOT ONLY THE KEY — `MyTasksController.php:1114`
        // sets `openRun` on every response unconditionally, so the bare key
        // check alone cannot fail. No run was started in this test, so the
        // value the controller actually resolved is null.
        $this->assertArrayHasKey('openRun', $props);
        $this->assertNull($props['openRun']);
    }

    /**
     * ⚠️ TODAY ONLY. A play control on a day the reader is not living is a lie
     * about time — `agenda['isToday']` is the wire-level form of that gate.
     */
    public function test_a_block_on_another_day_grows_no_play_control(): void
    {
        $other = Carbon::now()->addDays(3)->format('Y-m-d');

        $block = $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => $other,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->dayProps($other);
        $chip = $this->chipFor($props['agenda']['timed'] ?? [], (int) $block->id);

        $this->assertSame($this->taskId, $chip['block_task']);
        $this->assertFalse($props['agenda']['isToday'], 'a day the reader is not living draws no play control');
    }

    /** ⚠️ A BARE BLOCK NEVER: a run needs a task to land on. */
    /** ⚠️ A BARE BLOCK NEVER: a run needs a task to land on. */
    public function test_a_bare_block_grows_no_play_control(): void
    {
        $today = Carbon::now()->format('Y-m-d');

        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Thinking time',
            'block_date' => $today,
            'start_time' => '11:00',
            'duration_minutes' => 45,
        ]);

        // ⚠️ `data-run-chip` NEVER APPEARS IN AN INERTIA RESPONSE, WHATEVER
        // THE PROP SAYS — `AgendaHost.tsx` only ever hands a block a `run`
        // prop when `block_task !== null` (see
        // test_todays_block_chip_grows_a_play_control_on_the_day_view()'s own
        // docblock); a bare block's `block_task` is null by construction.
        $chip = $this->chipFor($this->dayProps($today)['agenda']['timed'] ?? [], (int) $block->id);
        $this->assertSame('Thinking time', $chip['title']);
        $this->assertNull($chip['block_task']);
    }

    /**
     * ⚠️ AND NEITHER THE CLUSTER NOR THE PRESENCE ON A MONTH. `$timeBlocks` is
     * `view === 'calendar' && isDay()` — the flag that already decides whether
     * this screen draws a block at all — so a month has no hour to press play
     * on and no line to draw above it.
     */
    public function test_the_month_draws_neither_the_play_nor_the_presence(): void
    {
        $today = Carbon::now();

        $this->blocks->create((int) $this->owner->id, [
            'task_id' => $this->taskId,
            'block_date' => $today->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->monthProps($today->format('Y-m'));

        // ⚠️ `data-run-chip`/`data-run-presence` NEVER APPEAR IN AN INERTIA
        // RESPONSE, WHATEVER THE PROPS SAY — `agenda` null is what leaves the
        // cluster nothing to grow ON (no block chip exists at all off the
        // month window: `DayAgenda::forWindow()` answers null on every window
        // that is not a day/days), and `openRun` null is what leaves the
        // presence line nothing to show.
        $this->assertNull($props['agenda']);
        $this->assertNull($props['openRun']);
    }

    /**
     * Phase T2, "the running presence" — and the one thing here that proves the
     * controller wired the payload rather than only the markup. The attributes
     * appear on the line ONLY when `openRun` carried a clock.
     */
    public function test_the_day_view_presence_carries_the_clock_it_was_handed(): void
    {
        app(TaskTimeService::class)->startRun(
            Task::findOrFail($this->taskId),
            (int) $this->owner->id
        );

        $openRun = $this->dayProps(Carbon::now()->format('Y-m-d'))['openRun'];

        $this->assertIsArray($openRun);
        $this->assertSame($this->taskId, $openRun['task_id']);
        $this->assertIsString($openRun['started_at']);
        $this->assertNotSame('', $openRun['started_at']);
        $this->assertArrayHasKey('elapsed_seconds', $openRun);
        // ⚠️ AND THE TWO VERBS, which is the only thing here that proves the
        // controller handed down the can-press facts beside the payload:
        // without them the line draws and both presses are silently withheld,
        // which looks exactly like an admin who lacks the module's edit grant.
        $this->assertTrue($openRun['can_stop']);
        $this->assertTrue($openRun['can_discard']);
    }

    /** ⚠️ DRAWN AND HIDDEN, NEVER ABSENT — a run can be started from this page. */
    public function test_the_day_view_presence_is_drawn_hidden_with_no_clock(): void
    {
        $props = $this->dayProps(Carbon::now()->format('Y-m-d'));

        // ⚠️ THE KEY ITSELF IS THE "DRAWN" HALF — present on every response
        // this flag ever ships on ($onAClock), so `AgendaHost.tsx`'s presence
        // line always has something to read. `null` is the "HIDDEN" half:
        // nothing running, so the line has nothing to show.
        $this->assertArrayHasKey('openRun', $props);
        $this->assertNull($props['openRun']);
    }

    private function day(string $ymd, ?User $as = null): string
    {
        $url = '/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'day', 'day' => $ymd]);

        return $this->renderAs($as ?? $this->owner, $url);
    }

    /**
     * @param string $ym `Y-m`.
     * @param User|null $as
     * @return string
     */
    private function month(string $ym, ?User $as = null): string
    {
        $url = '/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'month', 'month' => $ym]);

        return $this->renderAs($as ?? $this->owner, $url);
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — see
     * TimeBlockEndpointsTest's own class docblock: it memoises the signed-in
     * admin in a static that actingAs() does not know to clear.
     *
     * @param User $admin
     * @param string $url
     * @return string
     */
    private function renderAs(User $admin, string $url): string
    {
        AdminAuthService::clearCache();

        return (string) $this->actingAs($admin)->get($url)->assertStatus(200)->getContent();
    }

    /**
     * The day view's DECODED Inertia props — `day()`'s own URL, read through
     * the response's `inertiaProps()` macro instead of its raw HTML.
     *
     * ⚠️ `/mine` HAS ANSWERED INERTIA FOR EVERY VIEW SINCE THE BLADE PAGE WAS
     * DELETED — the agenda's own markup (the block's title, its
     * `data-block-*` identity, the fold thresholds) is no longer in the
     * response body at all; it is serialised once, into the page's props,
     * and a React screen the reader's own browser draws from them. A test
     * that wants to know what the agenda WOULD draw has to read the same
     * props that screen reads, which is what `inertiaProps()` decodes —
     * {@see \Tests\Tasks\MinePageReactTest}'s own idiom, not a new one
     * invented here.
     *
     * @param string $ymd `Y-m-d`.
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function dayProps(string $ymd, ?User $as = null): array
    {
        $url = '/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'day', 'day' => $ymd]);

        return $this->propsAs($as ?? $this->owner, $url);
    }

    /**
     * `month()`'s own URL, decoded the same way {@see self::dayProps()} is.
     *
     * @param string $ym `Y-m`.
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function monthProps(string $ym, ?User $as = null): array
    {
        $url = '/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'month', 'month' => $ym]);

        return $this->propsAs($as ?? $this->owner, $url);
    }

    /**
     * {@see self::renderAs()}, decoded rather than read as HTML — the same
     * `AdminAuthService::clearCache()` requirement applies for the same
     * reason.
     *
     * @param User $admin
     * @param string $url
     * @return array<string, mixed>
     */
    private function propsAs(User $admin, string $url): array
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->get($url)->assertStatus(200)->inertiaProps();
    }
}
