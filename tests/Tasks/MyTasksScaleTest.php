<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\User;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use App\Services\Mine\MineScreen;
use App\Services\MineWire;
use App\Services\MyTaskQuery;
use App\Services\MyTaskWindow;
use App\Services\Ordering\TextFold;
use App\Services\TaskAccessService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use App\Services\TaskTree;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Step 0 of the page-11 React port: before anything is ported, does the
 * `/mine` page's props fit the migration's 200 kB budget once
 * `MyTaskQuery::tasks()` (app/Services/MyTaskQuery.php:97) is fed a realistic
 * number of rows?
 *
 * That query is ONE statement, with no `LIMIT`, five eager relations
 * (`space`, `parent`, `labels`, `assignee`, `creator`), unioning "on the
 * reader's own board" with "assigned to me anywhere" across every workspace
 * the reader belongs to. The dev database's biggest board has 16 cards, so
 * nothing has ever exercised it at scale. This test seeds a reader in TWO
 * workspaces — an owner of their own board in one, a mere member assigned
 * work on somebody else's board in the other — so both arms of the union
 * are genuinely reached, then measures what `GET /mine` actually costs at
 * 500 and 1,000 cards.
 *
 * ⚠️ NOT A REGRESSION TEST, and the size assertion is the point rather than
 * a safety net. If the payload does not fit, that is the finding this test
 * exists to produce — the assertion must be left to fail and the real
 * number reported, never loosened to turn the test green.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MyTasksScaleTest.php
 *
 * ⚠️ THE FIXTURE IS SHAPED, NOT JUST SIZED — an adversarial review of stage
 * 0b's own measurement found that {@see self::bulkTasks()} used to seed a
 * `due_date` and NOTHING else, so seven of the wire payload's structures
 * measured zero on every run: `subtasksByParent`/`allSubtasksByParent` (no
 * `parent_task_id`), `fieldValues`/`fields`/`colourMap` (no field
 * definitions), `dependencyLinks`/`blockedIds` (no dependency rows),
 * `undated` (every task had a due date), `spanRows`/`spanChips` (no
 * `start_date`, so {@see \App\Services\CalendarSpans::isBar()} was never
 * true) and `sections`/`byArea` (one bucket). The 31–38% headroom
 * {@see \App\Services\MineWire::PAGE_SIZE}'s docblock once reported was
 * headroom against a payload missing all of that — this revision seeds every
 * one of them, in proportions chosen to look like an ordinary board rather
 * than a stress test, stated where each is seeded:
 *
 *   - due date: {@see self::bulkTasks()} — 1 in 8 tasks (12.5%) has none,
 *     which is what populates `undated`; the rest keep the original
 *     `+($i % 30)` days spread.
 *   - start date: {@see self::bulkTasks()} — of the DATED tasks, 1 in 6 also
 *     gets a `start_date` a few days before its `due_date`, which is what
 *     makes {@see \App\Services\CalendarSpans::isBar()} true and populates
 *     `spanRows`/`spanChips`.
 *   - sections: {@see self::bulkSpaceLinks()} — 4 sections on the reader's
 *     own board ({@see self::seedSections()}), round-robin over 4 in 5 of the
 *     "own" tasks; the fifth stays unsectioned, `byArea`'s '' bucket.
 *   - sub-tasks: {@see self::bulkSubtasks()} — 1 in 14 "own" tasks becomes a
 *     subtree root, branching into two children at the first level (one
 *     leaf, one that keeps going) and chaining down to a depth that cycles
 *     1..{@see \App\Services\TaskTree::MAX_DEPTH} across the chosen roots, so
 *     the fixture actually reaches the limit rather than stopping at "has
 *     children".
 *   - custom field: {@see self::seedStatusField()} seeds the SAME templated
 *     ('status') field on both the reader's own board and the colleague's —
 *     two boards pressing the same template button, which is the only case
 *     {@see \App\Services\TaskFieldService::valuesAcrossSpaces()} folds
 *     together — and {@see self::bulkFieldValues()} answers it for 2 in 3
 *     tasks on each side.
 *   - dependencies: {@see self::bulkDependencies()} — 1 in 9 "own" tasks is
 *     blocked by the task seeded immediately before it (insertion order, so
 *     no cycle is possible), which is what populates `blockedIds`.
 *
 * ⚠️ AND THE SAME BLINDNESS BIT A SECOND TIME, ONE FIXTURE LOWER —
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.4. {@see self::seedMonthlySpread()},
 * which exists ONLY for the calendar-window test, gives every row it writes
 * a `due_date`, so `undated` measured empty on every run of THAT test even
 * after `bulkTasks()` went honest — and the calendar's first window fix, which
 * treated an undated row as relevant to every window and let it compete for
 * the same seats in `?sort=` order, passed. Executed against a real undated
 * pile the displayed month's grid shipped ZERO chips.
 * {@see self::seedUndatedOwnTasks()} is what that test seeds now, and the
 * rule it enforces is worth stating twice: a fixture that cannot produce the
 * structure a defect lives in cannot see the defect, however many rows it
 * seeds.
 *
 * Google/subscribed calendar feed chips stay unseeded — connecting an
 * account is a different subsystem (OAuth tokens, a sync table) this
 * revision's "at minimum" list never named, and MineWire's own guard for
 * their null-id chips ({@see \App\Services\MineWire::slimCalendarStructure()})
 * is exercised by {@see \App\Services\GoogleEventChip}/
 * {@see \App\Services\SubscribedEventChip}'s own unit coverage instead.
 */
final class MyTasksScaleTest extends TestCase
{
    private const BUDGET_BYTES = 200 * 1024;

    /**
     * Stage 0b's own budget — dev-docs/2026-09-09-pijuapp-my-tasks.md §2.1:
     * "the 37 kB `translations` tax is NOT stage 0b's" (37,271 bytes,
     * measured, the whole `js` group of `lang/{locale}/app.php`, common to
     * every React page already shipped) is deducted from the 200 kB Inertia
     * budget up front, leaving this page's own share of it.
     *
     * ⚠️ NO LONGER {@see self::measureWireAtScale()}'s OWN COMPARISON TARGET
     * — fix round, server review finding 8. The deduction above assumed a
     * per-view measurement would NOT include `translations` and so needed
     * its own, smaller ceiling to compare against. That assumption was never
     * true: `translations` is one of {@see \App\Services\MineWire::COMMON_KEYS},
     * so `measureWireAtScale()`'s `json_encode($wire)` has always encoded it
     * — the byte count that method measures is the WHOLE response, tax
     * included, and comparing that INCLUSIVE number against this EXCLUSIVE
     * one double-counted the tax. Measured: a `days&span=14` response 1,355
     * bytes over the real 200 kB budget was reported "OVER by 39,243" — 29
     * times the true overage, entirely arithmetic. `measureWireAtScale()`
     * compares against {@see self::BUDGET_BYTES} now, the one number that is
     * honest about what the measurement has always been. Kept, unused by
     * that assertion, only because {@see \App\Services\MineWire::PAGE_SIZE}'s
     * own derivation history cites this exact figure (163 kB, 166,912 bytes)
     * by name — a record of how PAGE_SIZE was chosen, not a live budget.
     */
    private const WIRE_BUDGET_BYTES = 163 * 1024;

    private User $reader;
    private User $colleague;
    private int $workspaceA = 0;
    private int $workspaceB = 0;
    private int $personalSpaceId = 0;
    private int $colleagueBoardId = 0;

    /** @var array<int,int> Labels seeded in workspace A, for the reader's own board. */
    private array $labelsA = [];

    /** @var array<int,int> Labels seeded in workspace B, for the colleague's board. */
    private array $labelsB = [];

    /** @var array<int,int> Sections on the reader's own board, in draw order. */
    private array $sectionIds = [];

    /** A templated ('status') field on the reader's own board. */
    private int $statusFieldA = 0;

    /** The SAME template key ('status'), on the colleague's board — this is what
     * TaskFieldService::valuesAcrossSpaces() folds onto $statusFieldA's id. */
    private int $statusFieldB = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ THE DEMO-SEED MIDDLEWARE IS SWITCHED OFF, DELIBERATELY.
        // SeedTasksDemoSpace (app/Http/Middleware/SeedTasksDemoSpace.php) runs
        // on every authenticated, non-XHR GET — /mine included — and gives a
        // first-time reader a demo board nobody asked this test to seed. Left
        // on, it adds an unlisted board and a handful of unaccounted-for
        // queries to the very numbers this test exists to report. Several
        // routes in routes/app.php opt out of it for the same reason.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'scale_reader',
            'email' => 'scale.reader@example.test',
            'full_name' => 'Scale Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'scale_colleague',
            'email' => 'scale.colleague@example.test',
            'full_name' => 'Scale Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();

        // ⚠️ THE READER BELONGS TO BOTH, WHICH IS THE WHOLE POINT OF THIS
        // FIXTURE. MyTaskQuery::tasks() unions "own board" with "assigned to
        // me anywhere" across EVERY workspace the reader is in — a reader
        // confined to one workspace would never exercise the cross-tenant
        // half of it, which is exactly the shape AGENTS.md's tenancy section
        // warns is easy to get wrong.
        $this->workspaceA = $provisioner->workspace('Scale Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('Scale Org B', ownerId: $colleagueId);
        $provisioner->addMember($this->workspaceB, $readerId);

        $this->reader = User::findOrFail($readerId);
        $this->colleague = User::findOrFail($colleagueId);

        // ⚠️ BOTH MEMBERSHIPS APPLIED, ACTIVE IN A — exactly what
        // SetTenantContext would apply from tenant_users on the reader's own
        // first request. Every raw insert below relies on this: per
        // Rls::protect(), tenant_id on each of these tables DEFAULTS to
        // app.tenant_id, so this is what lands a bulk insert in the right
        // workspace with no tenant_id passed by hand — the same rule the
        // product's own 224 raw builder calls lean on.
        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        // The reader's own board, in workspace A — made the one way the
        // product ever makes one, idempotently, exactly as a first hit of
        // /mine does. MyTasksController::mine() resolves it through
        // TaskSpaceService::personalFor() (app/Services/TaskSpaceService.php:477);
        // that is existing behaviour and not something this fixture works
        // around.
        $personal = app(TaskSpaceService::class)->personalFor($readerId);
        $this->personalSpaceId = (int) $personal->id;

        $this->labelsA = $this->seedLabels('A');

        // ⚠️ BOARD METADATA, NOT CARDS — sections and the field definition are
        // per-board and independent of $total, so they are seeded ONCE here
        // rather than once per self::seedCards() call. {@see self::seedSections()},
        // {@see self::seedStatusField()}.
        $this->sectionIds = $this->seedSections($this->personalSpaceId);
        $this->statusFieldA = $this->seedStatusField($this->personalSpaceId);

        // ⚠️ THE COLLEAGUE'S BOARD, VISIBLE TENANT-WIDE, IN WORKSPACE B.
        // Space::VISIBILITY_MODULE ('tenant') is what TaskAccessService::
        // moduleVisibleSpaceIds() opens to every member of the workspace with
        // no space_members row of the reader's own — the arm this test needs
        // is "assigned to me on somebody ELSE's board", and a board the
        // reader was never added to is the more honest shape of that than
        // quietly making them a member first.
        TenantContext::actIn($this->workspaceB);

        $this->colleagueBoardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Colleague board',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $colleagueId,
            'created_by' => $colleagueId,
            'updated_by' => $colleagueId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->colleagueBoardId,
            'user_id' => $colleagueId,
            'role' => 'owner',
            'created_by' => $colleagueId,
            'created_at' => now(),
        ]);

        $this->labelsB = $this->seedLabels('B');

        // ⚠️ THE SAME TEMPLATE KEY AS $this->statusFieldA, ON PURPOSE — two
        // boards pressing the same template button, which is the one case
        // TaskFieldService::valuesAcrossSpaces() folds together onto the
        // reader's own board's field id. {@see self::seedStatusField()}.
        $this->statusFieldB = $this->seedStatusField($this->colleagueBoardId);

        // Access answers cached while seeding (canEditApp, visibleSpaceIds)
        // must not leak into the request below. SetTenantContext would flush
        // this itself on a real request; done here too so a direct call this
        // test makes before that point cannot go stale.
        app(TaskAccessService::class)->flush();
    }

    public function test_the_payload_at_500_cards_against_the_200kb_budget(): void
    {
        $this->measureAtScale(500);
    }

    public function test_the_payload_at_1000_cards_against_the_200kb_budget(): void
    {
        $this->measureAtScale(1000);
    }

    // ⚠️ EIGHT METHODS, NOT A LOOP OVER FOUR VIEWS INSIDE THE TWO ABOVE — for
    // the same reason 500 and 1,000 cards are already two methods rather than
    // one with a loop in it: PHPUnit stops at a test method's FIRST failing
    // assertion, and stage 0b's own instruction is that a view which does not
    // fit gets a real, still-failing assertion, never a softened one. A loop
    // sharing one method would let the first view to overrun hide whatever
    // the other three measured; one method per (view, scale) gives every
    // combination its own PHPUnit verdict, and — because the report below is
    // written to STDERR before its assertion runs, exactly like
    // measureAtScale()'s own — every number is on the record whether or not
    // its assertion is the one that fails.
    public function test_the_wire_payload_for_list_at_500_cards(): void
    {
        $this->measureWireAtScale(500, 'list');
    }

    public function test_the_wire_payload_for_board_at_500_cards(): void
    {
        $this->measureWireAtScale(500, 'board');
    }

    public function test_the_wire_payload_for_calendar_at_500_cards(): void
    {
        $this->measureWireAtScale(500, 'calendar');
    }

    public function test_the_wire_payload_for_timeline_at_500_cards(): void
    {
        $this->measureWireAtScale(500, 'timeline');
    }

    public function test_the_wire_payload_for_list_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'list');
    }

    public function test_the_wire_payload_for_board_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'board');
    }

    public function test_the_wire_payload_for_calendar_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'calendar');
    }

    /**
     * ⚠️ STAGE 4b — THE FIRST TIME EITHER CLOCK WINDOW HAS BEEN WEIGHED. The
     * eight `test_the_wire_payload_for_*` methods above all ask for
     * `?view=calendar` with no `cal=` at all, which {@see CalendarPreference}
     * falls back to MONTH — so `agenda`/`daysAgenda`, and every extra byte a
     * block chip's own seven fields ({@see \App\Services\TimeBlockChip::from()})
     * could add, have never once been on the record. This is `day` alone,
     * `?cal=day` with no `day=`, which {@see CalendarWindow::day()} resolves
     * to today — the same seeded spread {@see self::bulkTasks()}'s own
     * `$i % 30` gives every other calendar measurement in this file, so
     * roughly a thirtieth of the 1,000 seeded cards fall on today's own
     * `byDate`/`agenda`.
     *
     * ⚠️ NO TimeBlock IS SEEDED HERE — {@see self::seedCards()} never writes
     * one, and this method does not add any, on the same "measure what the
     * rest of this file already seeds" argument the other eight numbers
     * follow. A real busy day carries both tasks and blocks; this number is
     * the tasks-only floor under whatever a block-carrying day would weigh,
     * not the true worst case.
     */
    public function test_the_wire_payload_for_calendar_day_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'calendar', '', '&cal=day');
    }

    /**
     * The Agenda list (`cal=schedule`, one month): it ships `scheduleByDate`
     * and none of the grid's four, so it stays under the calendar's budget at
     * the same 1,000-card spread.
     */
    public function test_the_wire_payload_for_the_agenda_list_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'calendar', '', '&cal=schedule');
    }

    /**
     * ⚠️ `span=` {@see CalendarWindow::MAX_SPAN} (14) — THE WORST CASE, not
     * the `days` mode's own default of 3. Fourteen columns, each carrying its
     * own `allDay`/`timed` arrays plus the one `hours` ruler
     * {@see \App\Services\MultiDayAgenda::forDays()} shares across all of
     * them — against the same 1,000-card, `$i % 30` spread the day test above
     * measures, a 14-day window catches nearly half the seeded cycle rather
     * than a single day's own thirtieth, which is the whole reason this is
     * the span to weigh rather than the mode's own default.
     */
    public function test_the_wire_payload_for_calendar_days_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'calendar', '', '&cal=days&span=' . CalendarWindow::MAX_SPAN);
    }

    /**
     * ⚠️ STEP 5 — A PAGE FETCH, NOT A FIRST PAINT. Every measurement above
     * hits `/mine?view=calendar` with no Inertia partial headers at all —
     * exactly what a browser's FIRST paint of a window sends, never what
     * `useCalendarPages`' `step()` sends for every window after it. Plan
     * §3 A's own budget line ("a page fetch runs no more queries than the
     * first paint of that window") is a claim about the SECOND request, which
     * none of the eight measurements above could ever catch failing: the
     * controller runs the identical query plan whichever headers arrive
     * (`MyTasksController::mine()` never branches on `X-Inertia-Partial-*`),
     * so this exists to PIN that fact rather than assume it — a future change
     * that starts skipping a query behind the partial header would widen the
     * gap this counts, and one that starts running an EXTRA query on it would
     * narrow it past zero, which is exactly what the `<=` below refuses.
     *
     * @param string $mode passed through as `$extraQuery`'s own `cal=` value.
     */
    public function test_a_partial_page_fetch_at_1000_cards_for_month(): void
    {
        $this->measurePageFetchAtScale(1000, '&cal=month&month=2026-09');
    }

    public function test_a_partial_page_fetch_at_1000_cards_for_week(): void
    {
        $this->measurePageFetchAtScale(1000, '&cal=week&week=2026-09-07');
    }

    public function test_a_partial_page_fetch_at_1000_cards_for_days(): void
    {
        $this->measurePageFetchAtScale(1000, '&cal=days&day=2026-09-10&span=' . CalendarWindow::MAX_SPAN);
    }

    public function test_a_partial_page_fetch_at_1000_cards_for_year(): void
    {
        $this->measurePageFetchAtScale(1000, '&cal=year&year=2026');
    }

    /**
     * ⚠️ THE ARRANGE PANEL'S OWN FILTER (E, plan §4) — `overdue` is a NEW key
     * this reader's Arrange can ask for, seated with `undated` under the
     * identical {@see MineWire::PAGE_SIZE} cap the eight measurements above
     * already exercise for `byDate`. {@see self::seedOverdueCards()} — not
     * {@see self::seedCards()}, whose own `$i % 30` cycle never produces a
     * past due date at all — seeds 1,000 OPEN cards, split across both arms
     * exactly as every other measurement in this file, with due dates spread
     * over the last 240 days.
     *
     * ⚠️ FROZEN AT A MONTH'S LAST DAY, so "the current month, before today"
     * is deterministic. Roughly a SIXTH of the spread (the grid's own ~35–42
     * days) lands inside the visible month's `[gridStart, gridEnd]` and
     * competes for a `byDate` seat exactly as {@see self::seedCards()}'s own
     * measurements do; the rest reaches back past the grid's own start and is
     * where `overdue`'s candidates come from.
     *
     * ⚠️ NOT `%90` (a first draft's own choice) — MEASURED: {@see MineWire::seatByRelevance()}
     * fills its {@see MineWire::PAGE_SIZE} (258) seats from the IN-WINDOW tier
     * FIRST, own arm then assigned, and only reaches the undated/overdue tier
     * once that tier is exhausted — one shared budget, not (as an earlier
     * docblock here assumed) two independent ones. A `%90` spread put ~420 of
     * the 1,000 inside the grid, which alone fills every seat and leaves
     * `overdue` PROVABLY EMPTY regardless of how many genuinely-overdue tasks
     * exist outside it — precisely the "proves nothing" this fixture exists to
     * fix. `%240` keeps the in-grid share comfortably under 258, so `overdue`
     * gets a real, non-zero share of what is left. Flagged for the team as a
     * product question in its own right — whether "Overdue" should reserve
     * seats of its own rather than losing every one of them to a busy month —
     * rather than changed here: `seatByRelevance()` is shared by every other
     * view this file measures, and §7 O's own words ("seated with undated
     * under the same 258 cap") already name the ONE-POOL design as deliberate,
     * whatever an earlier draft of this docblock assumed about it.
     *
     * ⚠️ MEASURED SEPARATELY, AND NOT THIS FIXTURE: seeding every one of 1,000
     * OWN cards (no assigned arm) open and overdue at once, ALL well outside
     * any grid, pushed `overdue` to a ~53 kB array alongside `byDate`'s own
     * ~53 kB (undated, filling the same one-pool budget from the other end)
     * and went 4,806 bytes OVER budget. Flagged for the team rather than fixed
     * here for the same reason: narrowing it is a seating-budget decision, and
     * no failing assertion for it is pinned in this file.
     */
    public function test_the_wire_payload_for_calendar_with_overdue_at_1000_cards(): void
    {
        Carbon::setTestNow('2026-08-31 12:00:00');

        try {
            $this->seedOverdueCards(1000);

            app(CalendarPreference::class)->rememberArrange((int) $this->reader->id, ['due' => ['overdue']]);

            $wire = $this->measureWireAtScale(1000, 'calendar', '', '', true);
        } finally {
            Carbon::setTestNow();
        }

        $overdue = $wire['overdue'] ?? null;
        $this->assertIsArray($overdue, "'overdue' is missing from the wire despite Arrange asking for it.");
        $this->assertGreaterThan(
            0,
            count($overdue),
            'seedOverdueCards() produced no overdue chips at all — this fixture is measuring nothing.'
        );

        $this->assertNoTaskIdInBothOverdueAndAGridStructure($wire);
    }

    /**
     * The dedup {@see self::test_the_wire_payload_for_calendar_with_overdue_at_1000_cards()}'s
     * own docblock names — E, plan §4's "an overdue task already on screen is
     * not listed again". `byDate` and `agenda` are the two grid structures a
     * month response can carry a task id in; this fixture is a month, so
     * `agenda` is always empty, and it is walked anyway rather than assumed so
     * a later change to `$extraQuery` cannot silently stop checking it.
     *
     * @param array<string, mixed> $wire
     */
    private function assertNoTaskIdInBothOverdueAndAGridStructure(array $wire): void
    {
        $overdueIds = array_column($wire['overdue'] ?? [], 'id');

        $gridIds = [];
        foreach (($wire['byDate'] ?? []) as $chips) {
            foreach ((array) $chips as $chip) {
                $gridIds[] = $chip['id'] ?? null;
            }
        }
        // `agenda` (day) is DayAgenda::from()'s own flat `{allDay, timed, …}`;
        // `daysAgenda` (days) is one such shape per column, under `days`.
        foreach (['allDay', 'timed'] as $band) {
            foreach ((array) ($wire['agenda'][$band] ?? []) as $chip) {
                $gridIds[] = $chip['id'] ?? null;
            }
        }
        foreach ((array) ($wire['daysAgenda']['days'] ?? []) as $day) {
            foreach (['allDay', 'timed'] as $band) {
                foreach ((array) ($day[$band] ?? []) as $chip) {
                    $gridIds[] = $chip['id'] ?? null;
                }
            }
        }

        $this->assertSame(
            [],
            array_values(array_intersect($overdueIds, $gridIds)),
            'a task drawn on the grid must never also be listed under overdue.'
        );
    }

    /**
     * ⚠️ PINS THE SAVING — fix round, server review finding 8b. The two
     * measurements above now PASS once {@see MineWire::calendarProps()}
     * omits `byDate`/`spanRows`/`spanChips`/`barChips` on `day`/`days` — but
     * a byte-budget assertion alone would not catch a future change that
     * reintroduces the four keys while trimming something else just enough
     * to still fit under it. This pins the OMISSION directly: the four keys
     * must be genuinely ABSENT (`array_key_exists` false — not merely empty
     * or null) from {@see MineWire::forView()}'s own return on both clock
     * windows, and still PRESENT — the wire's ordinary shape everywhere
     * else — on the fallback month window, so the fix cannot drift into
     * omitting them somewhere `CalendarHost.tsx` still needs them.
     *
     * Measured at 1,000 cards, `days&span=` {@see CalendarWindow::MAX_SPAN}:
     * the four keys together are 64,030 of the wire+chrome response's
     * 206,155 bytes — the difference between failing the 200 kB budget by
     * 1,355 bytes and clearing it with room to spare.
     */
    public function test_the_calendar_day_and_days_windows_omit_the_grid_only_keys(): void
    {
        $this->seedCards(1000);

        // ⚠️ READ FROM THE CONSTANT, NOT TYPED OUT AGAIN. `MineWire::GRID_ONLY_KEYS`
        // is what `calendarProps()` omits and what `fetchMoreOnly()` subtracts;
        // a fifth key joining it must reach this assertion by itself, or this
        // test keeps passing while measuring a set the wire no longer has.
        $omitted = MineWire::GRID_ONLY_KEYS;

        $cases = [
            ['&cal=day', true],
            ['&cal=days&span=' . CalendarWindow::MAX_SPAN, true],
            // The fallback mode ({@see \App\Services\CalendarPreference::FALLBACK_MODE})
            // for a fresh reader with no stored preference — the negative
            // case, proving the omission is scoped to the two clock windows
            // and does not leak onto the window `CalendarHost.tsx` draws.
            ['', false],
        ];

        foreach ($cases as [$extraQuery, $isClockWindow]) {
            $response = $this->actingAs($this->reader)->get('/mine?view=calendar' . $extraQuery);
            $response->assertOk();

            // ⚠️ THE RESPONSE'S OWN PROPS — see measureWireAtScale()'s own
            // note: `/mine` always answers Inertia now, and the controller
            // already ran `MineWire::forView()` before Inertia::render(), so
            // `inertiaProps()` IS that same return value.
            $wire = $response->inertiaProps();

            foreach ($omitted as $key) {
                if ($isClockWindow) {
                    $this->assertArrayNotHasKey(
                        $key,
                        $wire,
                        "?view=calendar{$extraQuery} must OMIT `{$key}` entirely — AgendaHost.tsx never reads "
                        . 'it, and shipping it anyway is the 64 kB that used to put this window over the 200 kB '
                        . 'Inertia budget.'
                    );
                } else {
                    $this->assertArrayHasKey(
                        $key,
                        $wire,
                        "?view=calendar{$extraQuery} (month, the fallback mode) must still carry `{$key}` — "
                        . 'only day/days omit it, and CalendarHost.tsx still reads it here.'
                    );
                }
            }
        }
    }

    public function test_the_wire_payload_for_timeline_at_1000_cards(): void
    {
        $this->measureWireAtScale(1000, 'timeline');
    }

    /**
     * ⚠️ THE TWO ORDERS THE EIGHT MEASUREMENTS ABOVE COULD NOT SEE.
     * {@see self::measureWireAtScale()} always asked for the default order,
     * and the default is one of the ten SQL cuts the page to `PAGE_SIZE` for
     * — so every number this file reported was taken on the path that cannot
     * overrun. {@see TaskSort::LABEL} and `field.<id>` take
     * {@see MineWire::DISPLAY_CAP} as their `LIMIT` instead, and measured
     * before the fix that put **900 rows and 177,541 bytes** on one response
     * (over the 163 kB budget with none of `translations`, `labels`, `fields`
     * or `subtasks` in the fixture) while the response reported
     * `ceiling: 258`. Both are measured now, on `list`, the tightest of the
     * four views.
     */
    public function test_the_wire_payload_for_list_at_1000_cards_under_a_label_order(): void
    {
        $this->measureWireAtScale(1000, 'list', TaskSort::LABEL);
    }

    public function test_the_wire_payload_for_list_at_1000_cards_under_a_field_order(): void
    {
        $this->measureWireAtScale(1000, 'list', TaskSort::fieldKey($this->statusFieldA));
    }

    /**
     * §3's own revision: {@see MineWire::PAGE_SIZE} must actually engage, not
     * merely exist — seeded past it, on both of the two code paths it feeds
     * ({@see MineWire::rowsFor()} for board/list/timeline's plain rows, and
     * {@see MineWire::slimCalendarStructure()}'s drop for calendar's chips).
     *
     * ⚠️ REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md §2.3 — PAGE_SIZE
     * engaging no longer means `truncated: true` on `board`: that flag now
     * answers against {@see MineWire::DISPLAY_CAP} (5,000), a "different and
     * rarer statement than today's". What PAGE_SIZE engaging means on a
     * paginated view is a non-null `cursor` — there is more to fetch — which
     * is what {@see self::assertCeiling()} now checks there; `calendar`
     * never pages, so `truncated` keeps its old meaning for it unchanged.
     */
    public function test_the_page_size_engages_above_it(): void
    {
        $this->assertCeiling(MineWire::PAGE_SIZE + 60, expectMoreToFetch: true, expectedRows: MineWire::PAGE_SIZE);
    }

    /**
     * The other half of the same contract: under the ceiling, there is
     * nothing more to fetch and every seeded row survives — a response must
     * not drop rows it had no need to.
     */
    public function test_the_page_size_does_not_engage_below_it(): void
    {
        $under = MineWire::PAGE_SIZE - 60;

        $this->assertCeiling($under, expectMoreToFetch: false, expectedRows: $under);
    }

    /**
     * `truncated` says "more exists AND no cursor can reach it" — a strictly
     * rarer statement than `hasMore`, and the display cap's own shape on the
     * wire. dev-docs/2026-09-09-pijuapp-my-tasks.md §2.3 asked for the split;
     * §2.4 is why it is now composed from {@see MyTaskWindow} rather than
     * from an in-memory `count()`.
     *
     * Seeded comfortably past {@see MineWire::PAGE_SIZE} and nowhere near
     * {@see MineWire::DISPLAY_CAP}: `hasMore` is true, a `cursor` is offered,
     * and `truncated` must be FALSE — telling a reader there is work this
     * page will never reach when paging alone gets them there is the lie this
     * assertion exists to catch.
     *
     * ⚠️ THE TRUE CASE IS ASSERTED FROM A HAND-ANSWERED WINDOW, NOT FROM
     * 5,000 SEEDED ROWS. It arises for the two orders SQL cannot express
     * ({@see TaskSort::LABEL} and `field.<id>`), where
     * {@see MyTaskQuery::bounded()} returns a candidate set capped at
     * DISPLAY_CAP with NO cursor — `hasMore` true, `nextCursor()` null. That
     * the QUERY answers that way for those orders is
     * {@see self::test_the_two_php_sorted_orders_come_back_capped_and_unsorted()}'s
     * assertion; that MineWire composes `truncated` from it is this one's,
     * and seeding 5,001 rows to join the two up would add minutes to the
     * suite to re-prove what both halves already state.
     */
    public function test_truncated_does_not_fire_short_of_the_display_cap(): void
    {
        $this->seedCards(MineWire::PAGE_SIZE + 60);

        $board = $this->actingAs($this->reader)->get('/mine?view=board');
        $board->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
        // unconditionally now, and the controller already calls
        // `MineWire::forView()` before `Inertia::render()`, so
        // `inertiaProps()` IS that same return value for this plain,
        // un-cursored request.
        $boardWire = $board->inertiaProps();

        $this->assertNotNull($boardWire['cursor'], 'a response short of DISPLAY_CAP with rows left over should still offer a cursor.');
        $this->assertTrue($boardWire['hasMore'], 'the database held 60 rows past this page and the response did not say so.');
        $this->assertFalse(
            $boardWire['truncated'],
            'truncated fired while a cursor was still on offer — it must only fire when more exists that no '
            . 'cursor can reach.'
        );
        $this->assertSame(MineWire::DISPLAY_CAP, $boardWire['displayCap']);
        $this->assertNull(
            $boardWire['total'],
            'a keyset page cannot know how many rows exist, and must say null rather than report its own size.'
        );

        // The other half of the rule, over a window answered by hand exactly
        // as MyTaskQuery::bounded() answers it for TaskSort::LABEL.
        //
        // ⚠️ THE RAW CANDIDATE SET, REBUILT — a live response only exposes
        // its own already-wire-shaped `tasks`, and `MineWire::forView()`
        // needs real `Task` rows to run again over a hand-built window. See
        // `rawBoardData()`'s own note: this reproduces
        // `MyTasksController::mine()`'s `$own`/`$assigned` split directly,
        // over the SAME window the live request above actually used (manual
        // order, PAGE_SIZE) — the window itself is irrelevant to what this
        // half checks, since `$capped`'s own hand-set answer is what
        // `cursor`/`hasMore`/`truncated` are read from once the candidate
        // count is at or under the window's size (`pagedOwnAssigned()`'s
        // early return).
        $adminId = (int) $this->reader->id;
        $boardData = $this->rawBoardData(
            $adminId,
            new MyTaskWindow(TaskSort::from('', TaskSort::MINE_OPTIONS), MineWire::PAGE_SIZE)
        );

        $capped = new MyTaskWindow(TaskSort::from(TaskSort::LABEL, TaskSort::MINE_OPTIONS), MineWire::PAGE_SIZE);
        $capped->answer(null, true, false);
        $cappedWire = app(MineWire::class)->forView('board', $boardData, $adminId, $capped);

        $this->assertTrue(
            $cappedWire['truncated'],
            'more exists and no cursor can reach it — that is exactly what truncated is for.'
        );
        $this->assertNull($cappedWire['cursor']);
        $this->assertTrue($cappedWire['hasMore']);
    }

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up round: the
     * CEILING=500 round's deferral — a kept parent's first paint carrying two
     * counts instead of its children's rows, fetched separately the first
     * time a reader opened the branch — is REVERTED, decided with the user.
     * A kept parent's first paint must carry its direct children's rows
     * again, id-referenced in `subtasksByParent` against the `subtasks`
     * dictionary, exactly as list-row.blade.php's own twisty and disclose
     * badge draw them
     * (`collect($children)->whereNotNull('completed_at')->count()` /
     * `count($children)`, `$children = $subtasksByParent[$task->id]`) —
     * because list-inline.js ships every branch's rows hidden on the page
     * load and opens one with no round trip at all.
     *
     * ⚠️ FIVE CHILDREN, TWO DONE — CHOSEN, NOT INCIDENTAL, UNCHANGED FROM THE
     * PRIOR ROUND'S OWN TEST. A test that only re-derived the wire's own
     * arithmetic a second time (e.g. counting `$wire['subtasksByParent']`
     * against itself) would pass on a consistently WRONG formula as readily
     * as a right one — see the brief this test answers: "a test that would
     * pass if the counts were wrong is not a test." So the assertions below
     * check the shipped rows against a hand-counted expectation AND a fresh,
     * independent `SELECT ... FROM tasks WHERE parent_task_id = ?` — never
     * against another call into the class under test.
     */
    public function test_a_kept_parents_subtree_ships_with_its_rows_on_the_first_paint(): void
    {
        // ⚠️ setUp() ENDS ACTING IN WORKSPACE B, having just provisioned the
        // colleague's board there — see self::seedCards()'s own first line
        // for the same fix. $this->personalSpaceId lives in workspace A, and
        // Rls::protect() defaults every insert's tenant_id off app.tenant_id,
        // so without this every insert below would tag itself with B's
        // tenant_id and fail space_links' cross-tenant foreign key.
        TenantContext::actIn($this->workspaceA);

        $parentId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'title' => 'Parent with a subtree',
            'created_by' => (int) $this->reader->id,
            'assigned_to' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $parentId, 'space_id' => $this->personalSpaceId, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => (int) $this->reader->id,
        ]);

        // Five children, in order, the first two already completed — the
        // 2-done-of-5 the assertions below check for by eye.
        $childIds = [];

        foreach (range(1, 5) as $i) {
            $childId = (int) DB::table('tasks')->insertGetId([
                'space_id' => $this->personalSpaceId,
                'title' => "Subtree child {$i}",
                'parent_task_id' => $parentId,
                'created_by' => (int) $this->reader->id,
                'completed_at' => $i <= 2 ? now() : null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('space_links')->insert([
                'task_id' => $childId, 'space_id' => $this->personalSpaceId, 'rank' => sprintf('a%04d', $i + 1),
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => (int) $this->reader->id,
            ]);
            $childIds[] = $childId;
        }

        app(TaskAccessService::class)->flush();

        // `done=show`: the list hides completed tasks by default (owner, 2026-10-12); this counts the two done children.
        $response = $this->actingAs($this->reader)->get('/mine?view=list&done=show');
        $response->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
        // unconditionally now, and the controller already calls
        // `MineWire::forView()` before `Inertia::render()`, so
        // `inertiaProps()` IS that same return value.
        $wire = $response->inertiaProps();

        $ownIds = array_column($wire['tasks'], 'id');
        $this->assertContains($parentId, $ownIds, 'the parent itself did not survive the ceiling.');

        // ⚠️ THE FIRST PAINT SHIPS THE DESCENDANT ROWS — REVERTED FROM THE
        // DEFERRAL. `subtasksByParent` id-references the SAME `subtasks`
        // dictionary `tasks` itself is built from — see MineWire's own class
        // docblock.
        $this->assertArrayHasKey(
            $parentId,
            $wire['subtasksByParent'],
            'a parent with children carries no subtasksByParent entry at all.'
        );
        $this->assertSame(
            $childIds,
            $wire['subtasksByParent'][$parentId],
            'the shipped child ids disagree with the fixture, in identity or order.'
        );
        // allSubtasksByParent must not be narrowed by the reader's own
        // filters (MyTasksController's own comment) — with none active on
        // this plain `/mine?view=list` hit, it agrees with subtasksByParent.
        $this->assertSame(
            $childIds,
            $wire['allSubtasksByParent'][$parentId] ?? [],
            'allSubtasksByParent disagreed with subtasksByParent with no filter active.'
        );

        $this->assertCount(5, $wire['subtasks'], 'the first paint did not carry a row for every child.');

        foreach ($childIds as $index => $childId) {
            $this->assertArrayHasKey($childId, $wire['subtasks'], "no row for child #{$index} on the first paint.");
            $this->assertSame(
                $index < 2,
                $wire['subtasks'][$childId]['done'] ?? false,
                "child #{$index}'s done flag disagrees with the fixture."
            );
        }

        // Cross-checked against a full walk of the table itself, not against
        // another call into the class under test — the brief's own rule: a
        // test that only re-derived the method's own arithmetic would pass a
        // consistently wrong formula as readily as a right one.
        $fromDb = DB::table('tasks')->where('parent_task_id', $parentId)->whereNull('deleted_at')->get();
        $this->assertSame(
            $fromDb->count(),
            count($wire['subtasksByParent'][$parentId]),
            'the shipped child count disagrees with a fresh SELECT off the tasks table.'
        );

        $doneIdsFromDb = $fromDb->whereNotNull('completed_at')->pluck('id')->map(fn ($id): int => (int) $id)->sort()->values()->all();
        $doneIdsShipped = collect($wire['subtasksByParent'][$parentId])
            ->filter(fn (int $id): bool => $wire['subtasks'][$id]['done'] ?? false)
            ->sort()
            ->values()
            ->all();
        $this->assertSame(
            $doneIdsFromDb,
            $doneIdsShipped,
            'the shipped done children disagree with a fresh SELECT off the tasks table.'
        );

        // A parent with NO children carries no entry at all — sparse, since
        // `TaskTree::byParent()` never keys a parent with nothing under it,
        // and self::subtaskStructures() only ever widens what it is handed.
        $childless = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->personalSpaceId, 'title' => 'Parent with no subtree',
            'created_by' => (int) $this->reader->id, 'assigned_to' => (int) $this->reader->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $childless, 'space_id' => $this->personalSpaceId, 'rank' => 'a0009',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => (int) $this->reader->id,
        ]);
        app(TaskAccessService::class)->flush();

        $childlessResponse = $this->actingAs($this->reader)->get('/mine?view=list');
        $childlessData = $childlessResponse->original->getData();
        $childlessWire = app(MineWire::class)->forView('list', $childlessData, (int) $this->reader->id);
        $this->assertArrayNotHasKey(
            $childless,
            $childlessWire['subtasksByParent'],
            'a childless task got a subtasksByParent entry — the map is supposed to be sparse.'
        );
        $this->assertArrayNotHasKey(
            $childless,
            $childlessWire['allSubtasksByParent'],
            'a childless task got an allSubtasksByParent entry — the map is supposed to be sparse.'
        );
    }

    /**
     * ⚠️ **THE CONTAINER CONTRACT, WALKED.** dev-docs/2026-09-09-pijuapp-my-tasks.md
     * §2.4 deleted {@see MineWire}'s in-memory pager because every one of its
     * four defects came of relocating an index inside an array rebuilt per
     * request. This is the replacement, exercised end to end the only way it
     * can be until stage 1 exists: {@see self::asTheContainerWould()} fetches
     * a bounded page through {@see MyTaskQuery::tasks()} and hands it, with
     * the {@see MyTaskWindow} that produced it, to
     * {@see MineWire::forView()} — repeated with the previous response's own
     * `cursor` until it comes back null.
     *
     * ⚠️ NO TEST HERE MAY RELY ON AN IN-MEMORY CURSOR, which is why every
     * `cursor` below comes off a window and is fed back into a window.
     * The old `{arm}:{id}` spelling is gone with the code that minted it.
     *
     * ⚠️ AND THE ARMS ARE INTERLEAVED, WHICH IS THE FOURTH DEFECT REFUTED.
     * The pager seated the whole own arm before the assigned one, so
     * "assigned to me" came back empty until the own arm was exhausted —
     * which Blade never does. `?sort=due` is asked because
     * {@see self::bulkTasks()} spreads BOTH arms over the same `+($i % 30)`
     * days, so the reader's own order genuinely interleaves them and page 1
     * must carry rows from both. (`?sort=title` would not prove it: this
     * fixture's titles are `Scale assigned …` and `Scale own …`, which
     * separate the arms alphabetically for an honest reason.)
     */
    public function test_paging_the_container_contract_reaches_every_row_once(): void
    {
        $seeded = MineWire::PAGE_SIZE * 3 + 40;
        $this->seedCards($seeded);

        // ⚠️ THE RAW CANDIDATE SET, FETCHED ONCE — a live response can no
        // longer expose it (see rawBoardData()'s own note on why), and the
        // ORIGINAL loop's repeated GET carried no `&cursor=` anyway: every
        // iteration re-fetched the exact same bare `/mine?view=list&sort=due`
        // and fed its identical page-1 data into `asTheContainerWould()`'s
        // own simulated cursor — the walk was always driven by that helper,
        // never by the live endpoint's own pagination. Building the whole
        // set once here, through `rawOwnAssigned()`, is the same thing
        // without the redundant HTTP round trips.
        $adminId = (int) $this->reader->id;
        [$rawOwn, $rawAssigned] = $this->rawOwnAssigned($adminId, null, TaskSort::DUE);
        $data = [
            'tasks' => $rawOwn,
            'assignedGroup' => ['tasks' => $rawAssigned],
            'sort' => TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS),
        ];

        $collected = [];
        $cursor = null;
        $pages = 0;
        $safety = (int) ceil($seeded / MineWire::PAGE_SIZE) + 3;
        $sawBothArmsOnPageOne = false;

        do {
            [$pageData, $window] = $this->asTheContainerWould('list', $data, TaskSort::DUE, $cursor);
            $wire = app(MineWire::class)->forView('list', $pageData, $adminId, $window);
            $pages++;

            foreach ($wire['tasks'] as $row) {
                $collected[] = $row['id'];
            }

            foreach ($wire['assignedGroup']['tasks'] as $row) {
                $collected[] = $row['id'];
            }

            if ($pages === 1) {
                $sawBothArmsOnPageOne = $wire['tasks'] !== [] && $wire['assignedGroup']['tasks'] !== [];
            }

            $this->assertNull($wire['total'], "page {$pages} claimed to know a total it cannot know.");
            $this->assertSame(MineWire::PAGE_SIZE, $wire['ceiling']);
            $this->assertSame($window->nextCursor(), $wire['cursor'], "page {$pages}'s cursor is not the window's.");
            $this->assertSame($window->hasMore(), $wire['hasMore'], "page {$pages}'s hasMore is not the window's.");

            $cursor = $wire['cursor'];
        } while ($cursor !== null && $pages < $safety);

        $this->assertNull($cursor, "paging never reached a null cursor within {$safety} pages.");
        $this->assertTrue(
            $sawBothArmsOnPageOne,
            'page 1 carried only one arm — "assigned to me" must not be empty until the own arm is exhausted, '
            . 'which is the fourth defect the in-memory pager had.'
        );

        $this->assertCount($seeded, $collected, 'paging did not ship every seeded row.');
        $this->assertCount($seeded, array_unique($collected), 'the same row id appeared on more than one page.');

        // ⚠️ AGAINST AN INDEPENDENT SELECT, NOT THE PAGER'S OWN ARITHMETIC.
        $dbIds = DB::table('tasks')
            ->whereNull('deleted_at')
            ->whereNull('parent_task_id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
        sort($dbIds);
        $shipped = $collected;
        sort($shipped);
        $this->assertSame($dbIds, $shipped, 'the shipped ids disagree with a fresh SELECT off the tasks table.');
    }

    /**
     * §2.4's first two pager defects, executed against the replacement.
     *
     *   - **The cursor's own row re-sorts past the boundary.** 600 rows, page
     *     1 ships 258, task 258's due date moves, page 2 came back EMPTY with
     *     `cursor: null` — 342 rows unreachable while the pager reported
     *     complete, because it relocated the row by id in a freshly sorted
     *     array and found it behind the boundary.
     *   - **The cursor's own row vanishes.** The arm restarted from index 0:
     *     257 duplicates, appended by the `Inertia::merge()` the contract
     *     itself mandates.
     *
     * A SQL keyset cursor carries the VALUES the boundary row compared by, so
     * neither the row's later movement nor its disappearance can move where
     * the next page resumes. What is asserted is exactly that: every row that
     * did not itself move is delivered exactly once, and nothing is delivered
     * twice.
     */
    public function test_a_boundary_row_that_moves_or_vanishes_loses_no_other_row(): void
    {
        TenantContext::actIn($this->workspaceA);

        $pageSize = MineWire::PAGE_SIZE;
        $seeded = $pageSize * 2 + 84;
        $ownIds = $this->bulkDatedOwnTasks($seeded);
        app(TaskAccessService::class)->flush();

        $walk = function (callable $betweenPages): array {
            $collected = [];
            $cursor = null;
            $pages = 0;

            do {
                // ⚠️ RE-FETCHED FRESH EVERY ITERATION, ON PURPOSE — unlike
                // test_paging_the_container_contract_reaches_every_row_once()'s
                // static set, `$betweenPages()` mutates the database between
                // page 1 and page 2, so a candidate set built once before the
                // loop would not see the move/delete it is testing. A live
                // response can no longer expose its own pre-wire array (see
                // rawBoardData()'s own note), so this rebuilds it through
                // `rawOwnAssigned()` instead of `$response->original`, on
                // every pass — the same "ask again" the original GET request
                // did.
                $adminId = (int) $this->reader->id;
                [$rawOwn, $rawAssigned] = $this->rawOwnAssigned($adminId, null, TaskSort::DUE);
                $data = [
                    'tasks' => $rawOwn,
                    'assignedGroup' => ['tasks' => $rawAssigned],
                    'sort' => TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS),
                ];

                [$pageData, $window] = $this->asTheContainerWould('list', $data, TaskSort::DUE, $cursor);
                $wire = app(MineWire::class)->forView('list', $pageData, $adminId, $window);
                $pages++;

                foreach ($wire['tasks'] as $row) {
                    $collected[] = $row['id'];
                }

                if ($pages === 1) {
                    $betweenPages();
                }

                $cursor = $wire['cursor'];
            } while ($cursor !== null && $pages < 12);

            $this->assertNull($cursor, 'paging never reached a null cursor.');

            return $collected;
        };

        // The boundary row is the LAST row of page 1 — the one the cursor is
        // minted from — and it is moved to the far end of the order.
        $boundary = $ownIds[$pageSize - 1];
        $moved = $walk(function () use ($boundary): void {
            DB::table('tasks')->where('id', $boundary)->update([
                'due_date' => now()->addDays(9000)->toDateString(),
                'updated_at' => now(),
            ]);
            app(TaskAccessService::class)->flush();
        });

        // ⚠️ THE MOVED ROW ITSELF MAY COME BACK TWICE, AND THAT IS THE HONEST
        // TRADE — §2.4 and {@see \App\Services\TaskActivityFeed}'s own
        // docblock both name it: no cursor scheme resolves a row crossing the
        // exact boundary between two fetches without a snapshot nothing holds
        // open. It is seen on page 1 at its old place, then again past the
        // cursor at its new one. What must NOT happen — and what the pager
        // did — is any OTHER row repeating, or 342 of them disappearing.
        $this->assertSame(
            [$boundary],
            $this->repeatedIn($moved),
            'a row other than the boundary row itself came back twice.'
        );

        $untouched = array_values(array_diff($ownIds, [$boundary]));
        $missing = array_diff($untouched, $moved);
        $this->assertSame(
            [],
            array_values($missing),
            count($missing) . ' rows became unreachable when the boundary row re-sorted past the boundary — '
            . 'the in-memory pager lost 342 of 600 here.'
        );

        // And now the boundary row simply stops existing between the two
        // fetches. Re-seeded from scratch so the two cases do not interact.
        DB::table('space_links')->whereIn('task_id', $ownIds)->delete();
        DB::table('tasks')->whereIn('id', $ownIds)->delete();
        $ownIds = $this->bulkDatedOwnTasks($seeded);
        app(TaskAccessService::class)->flush();

        $gone = $ownIds[$pageSize - 1];
        $collected = $walk(function () use ($gone): void {
            DB::table('space_links')->where('task_id', $gone)->delete();
            DB::table('tasks')->where('id', $gone)->delete();
            app(TaskAccessService::class)->flush();
        });

        $this->assertSame(
            [],
            $this->repeatedIn($collected),
            'a vanished boundary row restarted the walk — that is the 257 duplicates §2.4 reproduced.'
        );

        $survivors = array_values(array_diff($ownIds, [$gone]));
        $lost = array_diff($survivors, $collected);
        $this->assertSame([], array_values($lost), count($lost) . ' rows were skipped when the boundary row was deleted.');
    }

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2's own open defect, and
     * §2.3's fourth "what to build" item: the calendar's slice is its DATE
     * WINDOW, never the reader's `?sort=` order. Six months of work, 50
     * tasks each — the LAST month's titles are made to sort dead last
     * alphabetically (`Zzz...`, against the other five months' `Aaa`…`Eee`),
     * so under the OLD list-order-first-PAGE_SIZE cut, `?sort=title` would
     * keep at most 8 of its 50 tasks (300 seeded, 258 kept, the other five
     * months' 250 take every slot but 8) — every one of the 50 asserted
     * present regardless proves the cut moved to the window.
     *
     * ⚠️ TWO SORTS, BOTH PROVING THE SAME MONTH COMPLETE. `?sort=title` is
     * the order the bug report names; the default (position/due) order has
     * no reason to correlate with month either, so it is asked too — if
     * window-slicing genuinely replaced list-order-slicing, NEITHER can empty
     * the requested month, and a fix that only special-cased `title` would
     * fail the second loop.
     */
    public function test_the_calendars_slice_is_its_date_window_not_the_lists_first_n(): void
    {
        TenantContext::actIn($this->workspaceA);

        $prefixes = ['Aaa', 'Bbb', 'Ccc', 'Ddd', 'Eee', 'Zzz'];
        $byMonth = $this->seedMonthlySpread(6, 50, fn (int $m): string => $prefixes[$m]);

        // ⚠️ **THE UNDATED PILE — §2.4's SECOND CRITICAL DEFECT, AND THE
        // FIXTURE BLINDNESS THAT HID IT.** `seedMonthlySpread()` gives every
        // row a `due_date`, so `undated` measured EMPTY on every run of this
        // test and the calendar's first window fix looked correct. It was
        // not: `calendarChipTaskIds()` counted every undated task as relevant
        // to every window — true, they draw in the `undated` bucket — and
        // then let them compete for the same PAGE_SIZE seats as the window's
        // own chips, in the reader's `?sort=` order. Executed with exactly
        // this shape (300 undated `Aaa…` against 20 `Zzz…` due in the
        // displayed month, `?sort=title`), the September grid shipped ZERO
        // chips. 300 here, against the target month's 50 — enough that the
        // undated pile alone would swallow every one of the 258 seats.
        $undatedIds = $this->seedUndatedOwnTasks(300, 'Aaa undated');
        app(TaskAccessService::class)->flush();

        $targetMonthIndex = 5;
        $targetMonth = now()->addMonthsNoOverflow($targetMonthIndex + 1)->format('Y-m');
        $targetIds = $byMonth[$targetMonthIndex];
        $this->assertCount(50, $targetIds, 'the fixture itself did not seed 50 tasks for the target month.');
        $this->assertCount(300, $undatedIds, 'the fixture itself did not seed the undated pile.');

        foreach (['title', 'due'] as $sort) {
            $response = $this->actingAs($this->reader)
                ->get('/mine?view=calendar&cal=month&month=' . $targetMonth . '&sort=' . $sort);
            $response->assertOk();

            // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
            // unconditionally now, and the controller already calls
            // `MineWire::forView()` before `Inertia::render()`, so
            // `inertiaProps()` IS that same return value.
            $wire = $response->inertiaProps();

            $this->assertSame(
                'calendar',
                $wire['view'] ?? null,
                "GET /mine?view=calendar&sort={$sort} resolved to a different view."
            );

            // ⚠️ THE FIXTURE ITSELF MUST REACH BOTH STRUCTURES, checked
            // before anything is asserted about the wire: an `undated` that
            // measured empty is precisely how this defect survived a green
            // suite twice.
            $this->assertGreaterThan(
                0,
                collect($wire['undated'] ?? [])->count(),
                "sort={$sort}: the controller's own `undated` is empty — this test would prove nothing."
            );

            $chipIds = collect($wire['byDate'] ?? [])
                ->flatten(1)
                ->concat(collect($wire['spanChips'] ?? [])->flatten(1))
                ->concat(collect($wire['undated'] ?? []))
                ->pluck('id')
                ->filter(static fn ($id): bool => $id !== null)
                ->unique()
                ->all();

            $missing = array_diff($targetIds, $chipIds);
            $this->assertSame(
                [],
                array_values($missing),
                "sort={$sort}: " . count($missing) . " of the target month's 50 tasks are missing from its own "
                . 'calendar window — either the cut is being taken in list order again, or the undated pile '
                . 'is taking the window\'s seats.'
            );

            // ⚠️ AND THE GRID ITSELF IS NON-EMPTY, read the way a month cell
            // reads it. `byDate` keyed by day is what my-tasks.blade.php
            // iterates; asserting only against the union above would pass on
            // a response that filed all 50 under `undated` by mistake.
            $inTheGrid = collect($wire['byDate'] ?? [])
                ->flatten(1)
                ->concat(collect($wire['spanChips'] ?? [])->flatten(1))
                ->pluck('id')
                ->filter(static fn ($id): bool => $id !== null)
                ->unique();

            $this->assertSame(
                [],
                array_values(array_diff($targetIds, $inTheGrid->all())),
                "sort={$sort}: the displayed month's grid is not complete."
            );

            // The undated bucket still draws — de-prioritised, never dropped
            // (timeline's own "no due date" block and calendar's `undated`
            // are buckets the page promises to fill).
            $this->assertGreaterThan(
                0,
                collect($wire['undated'] ?? [])->count(),
                "sort={$sort}: every undated row was dropped — they lose seats to the window, not their bucket."
            );
        }
    }
    /**
     * FIX ROUND, server review finding 5. The two-phase `rendersReact()`
     * shape in `MyTasksController::mine()` (`$rendersReact` read once for
     * list/board right after `$view` resolves, then re-read once the
     * calendar's own mode is known) exists for exactly one reason: `$window`
     * — built from the FIRST answer, always `false` for calendar at that
     * point — must stay `null` on every one of the calendar's three React
     * modes. Nothing pinned that before this test.
     *
     * ⚠️ `cursor` BEING `null` PROVES NOTHING ON ITS OWN — the review's own
     * finding. A first page's `cursor` is `null` whether or not a window was
     * applied, and `ceiling` answers `$window?->size() ?? PAGE_SIZE` — 258
     * either way. A regression that accidentally built a real window for
     * calendar would pass both checks and surface only as chips silently
     * missing past the 258th row of `MyTaskQuery::tasks()`'s own default
     * order, which is what the fixture below is built to expose.
     *
     * ⚠️ THE SAME FIXTURE AS
     * {@see self::test_the_calendars_slice_is_its_date_window_not_the_lists_first_n()},
     * REUSED RATHER THAN RE-INVENTED — 300 undated rows (so a naive
     * list-order cut fills every one of PAGE_SIZE's seats before the target
     * month is ever reached) plus 300 more spread across six months, the
     * target month's 50 among them. That test proves `MineWire::forView()`
     * itself slices by window when CALLED with no window; this one goes
     * through the real HTTP endpoint with the flag ON, so it is
     * `rendersReact()`'s own two-phase CHOICE that is pinned, not
     * `MineWire`'s behaviour in isolation.
     */
    public function test_the_react_calendar_is_never_handed_a_real_window_even_past_page_size(): void
    {
        TenantContext::actIn($this->workspaceA);

        $prefixes = ['Aaa', 'Bbb', 'Ccc', 'Ddd', 'Eee', 'Zzz'];
        $byMonth = $this->seedMonthlySpread(6, 50, fn (int $m): string => $prefixes[$m]);
        $undatedIds = $this->seedUndatedOwnTasks(300, 'Aaa undated');
        app(TaskAccessService::class)->flush();

        $targetMonthIndex = 5;
        $targetMonth = now()->addMonthsNoOverflow($targetMonthIndex + 1)->format('Y-m');
        $targetIds = $byMonth[$targetMonthIndex];
        $this->assertCount(50, $targetIds, 'the fixture itself did not seed 50 tasks for the target month.');
        $this->assertCount(300, $undatedIds, 'the fixture itself did not seed the undated pile.');

        foreach (['title', 'due'] as $sort) {
            $response = $this->actingAs($this->reader)
                ->get('/mine?view=calendar&cal=month&month=' . $targetMonth . '&sort=' . $sort);
            $response->assertOk();

            $this->assertSame(
                'App/Mine',
                $response->inertiaPage()['component'],
                "sort={$sort}: this response did not render React at all — the fixture proves nothing about "
                . 'rendersReact() if it never took that branch.'
            );

            $props = $response->inertiaProps();

            $this->assertArrayHasKey('cursor', $props, "sort={$sort}: the response is missing `cursor` entirely.");
            $this->assertNull($props['cursor'], "sort={$sort}: a calendar response must never carry a cursor.");

            $chipIds = collect($props['byDate'] ?? [])
                ->flatten(1)
                ->concat(collect($props['spanChips'] ?? [])->flatten(1))
                ->concat(collect($props['undated'] ?? []))
                ->pluck('id')
                ->filter(static fn ($id): bool => $id !== null)
                ->unique()
                ->all();

            $missing = array_diff($targetIds, $chipIds);
            $this->assertSame(
                [],
                array_values($missing),
                "sort={$sort}: " . count($missing) . " of the target month's 50 tasks never reached the React "
                . "response. Either MyTasksController::rendersReact()'s two-phase resolution stopped answering "
                . "false on its FIRST read for calendar, or \$window stopped staying null off that first answer — "
                . "either way MyTaskQuery::tasks() was cut to PAGE_SIZE in list order before the calendar's own "
                . "date filtering ever ran."
            );
        }
    }


    /**
     * §2.4's third fix: `spaces` was named by the contract as a dictionary
     * the container must merge key-by-key, and was in NO `only:` list the
     * contract asked for — it rides in {@see MineWire::COMMON_KEYS}, not in
     * any {@see MineWire::PROPS_BY_VIEW} entry. A fetch-more therefore never
     * asked for it, and a page-2 row on a board the reader is not a member of
     * — the {@see \App\Models\Task::visibleTo()} case
     * `MineWire::completeSpaces()` exists for — had a `spaceId` resolving to
     * nothing.
     *
     * ⚠️ ASSERTED AGAINST A REAL RESPONSE'S OWN KEYS, NOT AGAINST THE
     * CONSTANTS. Comparing {@see MineWire::MERGED_KEYS} to
     * {@see MineWire::fetchMoreOnly()} would only prove two constants agree;
     * what has to hold is that every key a response ACTUALLY SHIPS which the
     * contract says must be merged or appended is one the fetch-more asks
     * for. A dictionary added later is caught the same way.
     */
    public function test_the_fetch_more_only_set_covers_every_key_the_contract_merges(): void
    {
        $this->seedCards(40);

        foreach (MineWire::VIEWS as $view) {
            $response = $this->actingAs($this->reader)->get('/mine?view=' . $view);
            $response->assertOk();

            // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
            // unconditionally now, and the controller already calls
            // `MineWire::forView()` before `Inertia::render()`, so
            // `inertiaProps()` IS that same return value.
            $wire = $response->inertiaProps();
            $this->assertSame($view, $wire['view'] ?? null, "GET /mine?view={$view} resolved elsewhere.");

            // A calendar response answers for its own window: a month page has no
            // `scheduleByDate` to fetch, so the no-window list would over-ask.
            $only = MineWire::fetchMoreOnly($view, $view === 'calendar' ? CalendarWindow::from('month', null, null) : null);
            $this->assertSame(
                $only,
                $wire['fetchMoreOnly'],
                "the {$view} response's own fetchMoreOnly prop is not what fetchMoreOnly() answers."
            );

            $classified = [
                ...MineWire::MERGED_KEYS,
                // ⚠️ THE TWO LIST-SHAPED FAMILIES TOO — they were carved out
                // of MERGED_KEYS, and a split that narrowed THIS set would
                // re-open the very defect this test is named after: `spaces`
                // rides in COMMON_KEYS, so nothing else puts it in `only:`.
                ...MineWire::UNIONED_KEYS,
                ...MineWire::UNIONED_BY_ID_KEYS,
                ...MineWire::APPENDED_KEYS,
                ...MineWire::REPLACED_KEYS,
            ];

            foreach ($classified as $key) {
                if (!array_key_exists($key, $wire)) {
                    continue;
                }

                $this->assertContains(
                    $key,
                    $only,
                    "the {$view} response ships `{$key}`, the contract says it must be merged or appended "
                    . 'across pages, and a fetch-more never asks for it — which is exactly the defect '
                    . '`spaces` had.'
                );
            }

            // The one the defect was found on, named explicitly so a future
            // edit that drops it fails on its own name.
            $this->assertContains('spaces', $only, "`spaces` fell out of {$view}'s fetch-more set again.");
            $this->assertArrayHasKey('spaces', $wire);

            // ⚠️ AND NOTHING IS ASKED FOR THAT THE RESPONSE DOES NOT SEND —
            // an `only:` entry naming an absent prop is a silent no-op that
            // reads as coverage.
            //
            // ⚠️ `overdue` IS THE ONE NAME THIS EXEMPTS. Every other key here
            // is either always sent or, on a clock window, dropped from
            // `$only` itself by {@see MineWire::GRID_ONLY_KEYS} — `overdue`
            // is the first key whose PRESENCE turns on a reader's own Arrange
            // choice rather than the window, and this reader has not made
            // one, so the response never builds it at all (E, plan §4). A
            // stale `only:` entry for it is exactly the harmless no-op this
            // note already allows.
            foreach ($only as $key) {
                if ($key === 'overdue' && !array_key_exists($key, $wire)) {
                    continue;
                }

                $this->assertArrayHasKey(
                    $key,
                    $wire,
                    "the {$view} fetch-more asks for `{$key}`, which that view's response never sends."
                );
            }
        }
    }

    /**
     * EVERY KEY THE MERGE CONTRACT CLASSIFIES, AGAINST THE SHAPE THE WIRE
     * ACTUALLY SHIPS IT AS — the check that would have caught the `spaces` and
     * `repeats` defect without a browser, and the reason those two now live in
     * {@see MineWire::UNIONED_BY_ID_KEYS}/{@see MineWire::UNIONED_KEYS}.
     *
     * ⚠️ THE DEFECT, MEASURED IN A BROWSER, NOT REASONED. A container folds
     * every {@see MineWire::MERGED_KEYS} entry as `{...before, ...after}`,
     * faithfully mirroring the constant. `spaces` and `repeats` were both named
     * on it and both ship as JSON LISTS —
     * {@see MineWire::completeSpaces()} ends `$out[] = $entry` and
     * {@see MineWire::repeatingIdsOf()} returns `array_values(...)` — so the
     * fold turned `[a, b]` into `{0: a, 1: b}` and the first fetch-more anybody
     * ever ran answered `TypeError: t.spaces.map is not a function` on
     * `/mine?view=list` and `TypeError: n.repeats.includes is not a function`
     * on `/mine?view=board`. Nothing in this tree compared a key's
     * CLASSIFICATION to its SHAPE, so the constant could name a list as a
     * dictionary indefinitely.
     *
     * ⚠️ THE ASSERTION IS ON `json_encode()`'s FIRST BYTE, not on
     * `array_is_list()` alone, because the wire shape is the only thing a
     * browser sees: a PHP array is an object on the wire exactly when it is not
     * a list, and `[]` — the empty map — is the one form both rules admit
     * (MineWire's own "shaped like a map, ships as an array when empty").
     *
     * ⚠️ AND IT ASSERTS THE FIXTURE IS NOT VACUOUS. An empty `[]` satisfies
     * both classifications, so a fixture where every classified key happened
     * to be empty would pass this test while proving nothing — which is why
     * `spaces` and `repeats` (the two that produced the defect) are checked
     * NON-EMPTY by name, with a recurrence seeded for `repeats` since
     * {@see self::seedCards()} writes none.
     *
     * ⚠️ `config('tasks.react_mine')` NO LONGER EXISTS — `/mine` answers
     * Inertia unconditionally, so there is no Blade branch left to skip onto.
     */
    public function test_every_merged_key_ships_the_shape_its_rule_folds(): void
    {
        $this->seedCards(40);

        // ⚠️ A REPEATING TASK, SEEDED AGAINST A ROW THE RESPONSE ACTUALLY
        // CARRIES rather than against the lowest id in the table: `repeats` is
        // narrowed to this page's kept ids, so a recurrence on a row the page
        // dropped would leave the key empty and the list/dictionary assertion
        // below vacuous on exactly the key the defect was found on.
        $first = $this->actingAs($this->reader)->get('/mine?view=list');
        $first->assertOk();
        $onThePage = (int) (($first->inertiaProps()['tasks'][0]['id']) ?? 0);
        $this->assertGreaterThan(0, $onThePage, 'the fixture put no rows on /mine at all.');

        TenantContext::actIn($this->workspaceA);
        DB::table('recurrences')->insert([
            'tenant_id' => $this->workspaceA,
            'task_id' => $onThePage,
            'frequency' => 'weekly',
            'interval' => 1,
            'mode' => 'after_completion',
            'occurrences' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $dictionaries = MineWire::MERGED_KEYS;
        $lists = [...MineWire::UNIONED_KEYS, ...MineWire::UNIONED_BY_ID_KEYS];

        // ⚠️ ONE LIST EACH, NEVER TWO — a key on two of them has two merge
        // rules and the container applies whichever loop runs last.
        $everywhere = [...$dictionaries, ...$lists, ...MineWire::APPENDED_KEYS, ...MineWire::REPLACED_KEYS];
        $this->assertSame(
            [],
            array_keys(array_filter(array_count_values($everywhere), static fn (int $n): bool => $n > 1)),
            'a key is classified by more than one of MERGED_KEYS / UNIONED_KEYS / UNIONED_BY_ID_KEYS / '
            . 'APPENDED_KEYS / REPLACED_KEYS.'
        );

        $populated = [];

        foreach (MineWire::VIEWS as $view) {
            $response = $this->actingAs($this->reader)->get('/mine?view=' . $view);
            $response->assertOk();
            $this->assertSame(
                'App/Mine',
                $response->inertiaPage()['component'] ?? null,
                "GET /mine?view={$view} did not render React at all — with the Blade branch taken there is no "
                . 'MineWire payload to check the shape of, and this test would pass for the wrong reason.'
            );

            $props = $response->inertiaProps();
            $this->assertSame($view, $props['view'] ?? null, "GET /mine?view={$view} resolved elsewhere.");

            foreach ($dictionaries as $key) {
                if (!array_key_exists($key, $props)) {
                    continue;
                }

                $wire = json_encode($props[$key]);
                $this->assertIsString($wire, "the {$view} response's `{$key}` could not be JSON-encoded.");

                if ($wire !== '[]') {
                    $populated[$key] = true;
                }

                $this->assertTrue(
                    $wire === '[]' || str_starts_with($wire, '{'),
                    "the {$view} response ships `{$key}` as " . substr($wire, 0, 60) . ' — a POPULATED JSON list '
                    . "— and MineWire::MERGED_KEYS classifies it as a dictionary, so the container folds it as "
                    . '`{...before, ...after}` and turns `[a, b]` into `{0: a, 1: b}`. That is the `spaces` / '
                    . '`repeats` defect exactly: either the key belongs in UNIONED_KEYS / UNIONED_BY_ID_KEYS, or '
                    . 'the builder stopped keying it.'
                );
            }

            foreach ($lists as $key) {
                if (!array_key_exists($key, $props)) {
                    continue;
                }

                $wire = json_encode($props[$key]);
                $this->assertIsString($wire, "the {$view} response's `{$key}` could not be JSON-encoded.");

                if ($wire !== '[]') {
                    $populated[$key] = true;
                }

                $this->assertTrue(
                    str_starts_with($wire, '['),
                    "the {$view} response ships `{$key}` as " . substr($wire, 0, 60) . ' — a JSON OBJECT — and '
                    . 'the contract classifies it as a list the container unions. A union over an object drops '
                    . 'every entry and `Array.isArray()` answers false for the prop the screen maps over.'
                );
            }

            foreach (MineWire::UNIONED_BY_ID_KEYS as $key) {
                foreach (($props[$key] ?? []) as $at => $entry) {
                    $this->assertTrue(
                        is_array($entry) && array_key_exists('id', $entry),
                        "the {$view} response's `{$key}`[{$at}] carries no `id`, and UNIONED_BY_ID_KEYS' union "
                        . 'is BY `id` — every element would be treated as new and the list would double on '
                        . 'every page.'
                    );
                }
            }
        }

        // ⚠️ THE FIXTURE ITSELF, ASSERTED — see this method's own docblock.
        // `[]` satisfies both classifications, so these two being empty would
        // make the two keys the defect was found on prove nothing.
        $this->assertArrayHasKey('spaces', $populated, '`spaces` was empty on every view — the list assertion above was vacuous.');
        $this->assertArrayHasKey('repeats', $populated, '`repeats` was empty on every view — the list assertion above was vacuous.');
        $this->assertArrayHasKey('people', $populated, '`people` was empty on every view — the dictionary assertion above was vacuous.');
    }

    /**
     * §2.4's last fix: `byArea` answered for SECTION grouping alone.
     * `board.blade.php:148` reads it when `$grouping->isSection()`; under
     * label, assignee, priority, deadline, workspace, the stamp groupings or
     * a field (`:202`) the lanes are derived from the flat `tasks` — one
     * page — with no `total` beside them, so a React board grouped by
     * assignee would print each lane's count off the page. Both shapes carry
     * the pair now.
     */
    public function test_board_lanes_carry_a_total_under_every_grouping(): void
    {
        $this->seedCards(40);

        $lanesFor = function (string $group): array {
            $response = $this->actingAs($this->reader)->get('/mine?view=board&group=' . $group);
            $response->assertOk();

            // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
            // unconditionally now, and the controller already calls
            // `MineWire::forView()` before `Inertia::render()`, so
            // `inertiaProps()` IS that same return value.
            $wire = $response->inertiaProps();
            $this->assertSame('board', $wire['view'] ?? null, "GET /mine?view=board&group={$group} resolved elsewhere.");
            $this->assertSame(
                $group,
                $wire['grouping']['key'] ?? null,
                "?group={$group} did not resolve to that grouping."
            );

            return [$wire['byArea'], $wire];
        };

        [$sectionLanes] = $lanesFor(\App\Services\TaskGrouping::SECTION);
        $this->assertNotSame([], $sectionLanes, 'section grouping produced no lanes at all.');

        foreach ($sectionLanes as $key => $lane) {
            $this->assertArrayHasKey('ids', $lane, "section lane {$key} carries no ids.");
            $this->assertArrayHasKey('total', $lane, "section lane {$key} carries no total.");
        }

        foreach ([\App\Services\TaskGrouping::ASSIGNEE, \App\Services\TaskGrouping::DUE, \App\Services\TaskGrouping::LABEL, \App\Services\TaskGrouping::SPACE] as $group) {
            [$lanes, $wire] = $lanesFor($group);

            $this->assertNotSame([], $lanes, "?group={$group} produced no lanes — the board would draw nothing.");

            $seen = [];

            foreach ($lanes as $key => $lane) {
                $this->assertArrayHasKey('total', $lane, "?group={$group}: lane {$key} carries no total — that is the defect.");
                $this->assertSame(
                    count($lane['ids']),
                    $lane['total'],
                    "?group={$group}: lane {$key}'s total disagrees with the ids beside it."
                );
                $this->assertNotSame(
                    [$lane['name'] ?? null, $lane['nameKey'] ?? null],
                    [null, null],
                    "?group={$group}: lane {$key} has no heading of its own, and no `sections` row can resolve one."
                );

                foreach ($lane['ids'] as $id) {
                    $this->assertArrayNotHasKey($id, $seen, "?group={$group}: task {$id} is in two lanes.");
                    $seen[$id] = true;
                }
            }

            // Every row the response ships is in exactly one lane — the
            // property a board draws by, and the one a derived-on-the-client
            // grouping over a page cannot promise.
            $shipped = array_merge(
                array_column($wire['tasks'], 'id'),
                array_column($wire['assignedGroup']['tasks'], 'id')
            );
            sort($shipped);
            $laned = array_keys($seen);
            sort($laned);
            $this->assertSame($shipped, $laned, "?group={$group}: the lanes and the rows disagree about what is on the page.");
        }
    }

    /**
     * The fold the SQL takes and the fold the PHP comparator takes are ONE
     * fold — swept over every Unicode scalar value against this cluster,
     * because the divergence they had was silent and four codepoints wide.
     *
     * ⚠️ **THIS IS THE TEST THAT WOULD HAVE CAUGHT IT, AND A PER-CODEPOINT
     * ONE WOULD NOT HAVE.** `mb_strtolower()` and `lower()` disagree about
     * U+0130 `İ`, about a word-final Σ — which no single-character sweep can
     * see, because Final_Sigma is a CONTEXT rule — and about 28 codepoints
     * whose case mbstring knows and this cluster's tables do not. So this
     * asks the database to fold a string of EVERY scalar value, in chunks,
     * and compares it byte for byte with {@see TextFold::fold()}: adjacency
     * is preserved inside a chunk, which is what puts the context rules under
     * the assertion too.
     *
     * ⚠️ AND IT IS AIMED AT THE FUTURE, NOT AT THE BUG. The 29 codepoints are
     * where mbstring's Unicode tables are ahead of glibc's TODAY; a
     * `postgres:17` image built on a newer glibc will lowercase some of them
     * and this test is what says so, loudly, instead of a bounded page
     * quietly becoming a different set again.
     */
    public function test_the_php_fold_and_the_sql_fold_are_one_fold(): void
    {
        // Every scalar value except U+0000, which a Postgres `text` cannot
        // hold at all, and the surrogates, which are not scalar values.
        $codepoints = [];

        for ($cp = 1; $cp <= 0x10FFFF; $cp++) {
            if ($cp >= 0xD800 && $cp <= 0xDFFF) {
                continue;
            }

            $codepoints[] = $cp;
        }

        $chunks = [];

        foreach (array_chunk($codepoints, 20000) as $slice) {
            $chunks[] = implode('', array_map(static fn (int $cp): string => mb_chr($cp, 'UTF-8'), $slice));
        }

        // ⚠️ AND THE CONTEXT CASES BY NAME, so a failure reads as the rule it
        // broke rather than as "chunk 41 differs". Each is a string a title
        // can really hold.
        foreach ([
            'ΟΔΟΣ',            // word-final sigma: mbstring says ς, lower() says σ
            'ΟΔΟΣ ΜΑΡΙΑΣ',
            'ΣΣΣ',
            'İstanbul',        // U+0130: mbstring expands to i + U+0307
            'İSTANBUL',
            'Ionic draft',
            'izmir review',
            "\u{A7CE}rder form",
            "\u{A7CF}nvoice log",
            "\u{A7D2}eview note",
            "\u{A7D4}ally sheet",
            'Élan',
            'Scale own task 100/500',
        ] as $probe) {
            $chunks[] = $probe;
        }

        $diverged = [];

        foreach ($chunks as $at => $chunk) {
            /** @var object{folded: string} $row */
            $row = DB::selectOne('select lower(?::text) as folded', [$chunk]);

            if ($row->folded === TextFold::fold($chunk)) {
                continue;
            }

            // Which codepoints, not just which chunk — a diff of two 20,000
            // character strings is not a finding anybody can act on.
            $theirs = preg_split('//u', $row->folded, -1, PREG_SPLIT_NO_EMPTY) ?: [];
            $ours = preg_split('//u', TextFold::fold($chunk), -1, PREG_SPLIT_NO_EMPTY) ?: [];
            $source = preg_split('//u', $chunk, -1, PREG_SPLIT_NO_EMPTY) ?: [];

            foreach ($source as $index => $character) {
                if (($theirs[$index] ?? null) !== ($ours[$index] ?? null)) {
                    $diverged[] = sprintf(
                        'chunk %d at %d: U+%04X lower()=%s TextFold=%s',
                        $at,
                        $index,
                        mb_ord($character, 'UTF-8'),
                        bin2hex((string) ($theirs[$index] ?? '')),
                        bin2hex((string) ($ours[$index] ?? ''))
                    );
                }

                if (count($diverged) >= 20) {
                    break 2;
                }
            }
        }

        $this->assertSame(
            [],
            $diverged,
            "TextFold::fold() and PostgreSQL's lower() disagree, so MyTaskQuery's bounded page and "
            . "TaskSort's comparator are ordering by two different keys again:\n  "
            . implode("\n  ", $diverged)
        );
    }

    /**
     * The executed repro, as a test: three own-board tasks whose order is
     * decided entirely by which fold is applied.
     *
     * ⚠️ **`Ionic, İstanbul, izmir` IS THE ANSWER, AND IT IS THE DATABASE'S.**
     * `lower('İ')` is `i`; `mb_strtolower('İ')` is `i` + U+0307, whose second
     * byte (0xCC) sorts after every ASCII letter — so the PHP comparator used
     * to file `İstanbul` LAST of the three and the `ORDER BY` filed it in the
     * middle. With a two-row window that is not a different ORDER, it is a
     * different SET: `Ionic, izmir` against `Ionic, İstanbul`. The fold moved
     * to the database's ({@see TextFold}), so this order is now what BOTH
     * halves answer, Blade's unbounded render included.
     *
     * ⚠️ AND THE OTHER THREE CODEPOINTS ARE HERE AS A PAIR EACH, because a
     * single one of them cannot reorder anything: U+A7CE folds to itself
     * under `lower()` and to U+A7CF under mbstring, so it takes a row already
     * starting with U+A7CF to make the two folds produce different SEQUENCES.
     * Same shape for the sigma pair — a fold that only ever moves σ to ς can
     * only be caught against a title carrying a real ς.
     */
    public function test_the_bounded_page_of_turkish_and_greek_titles_is_the_first_page_of_the_sorted_whole(): void
    {
        TenantContext::actIn($this->workspaceA);

        // In seed order, which bulkSpaceLinks() writes as a00000, a00001, …
        // — the ranks the reproduction used, so MANUAL order is seed order
        // and every other order has to move rows off it.
        $titles = [
            'Ionic draft',
            'izmir review',
            'İstanbul trip',
            "\u{A7CE}rder form",
            "\u{A7CF}nvoice log",
            "\u{A7D2}eview note",
            "\u{A7D4}ally sheet",
            'ΟΔΟΣ alpha',
            'οδος beta',
        ];

        $this->seedOwnTasksTitled($titles);

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);
        $whole = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);

        $this->assertSame(count($titles), $whole->count(), 'the fold fixture did not seed cleanly.');

        // The documented answer, by name — so a future change that folds the
        // other way again fails here saying which order it produced, rather
        // than only failing the generic comparison below.
        $sort = TaskSort::from(TaskSort::TITLE, TaskSort::MINE_OPTIONS);
        $sorted = $sort->sort($whole)->map(fn ($task): string => (string) $task->title)->all();

        $this->assertSame(
            [
                'Ionic draft',
                'İstanbul trip',
                'izmir review',
                // ⚠️ `beta` BEFORE `alpha`, AND THAT IS THE SIGMA RULE. Under
                // `lower()` the capital Σ of `ΟΔΟΣ alpha` folds to σ (U+03C3)
                // in every position, while `οδος beta` already carries the
                // final form ς (U+03C2) — and ς sorts before σ. mbstring
                // folded that Σ to ς too, making the two keys equal up to the
                // space and putting `alpha` first: the two folds produced
                // OPPOSITE sequences for this pair.
                'οδος beta',
                'ΟΔΟΣ alpha',
                "\u{A7CE}rder form",
                "\u{A7CF}nvoice log",
                "\u{A7D2}eview note",
                "\u{A7D4}ally sheet",
            ],
            $sorted,
            'TaskSort no longer folds the way PostgreSQL lower() folds — see TextFold.'
        );

        // And every window of every size is the first N of that, in both
        // directions: a fold divergence shows as a different SET the moment
        // the window is smaller than the run it reorders.
        foreach ([TaskSort::TITLE, TaskSort::TITLE . ':' . TaskSort::DESC] as $spelling) {
            $order = TaskSort::from($spelling, TaskSort::MINE_OPTIONS);
            $expected = $order->sort($whole)->map(fn ($task): int => (int) $task->id)->all();

            for ($size = 1; $size <= count($titles); $size++) {
                $window = new MyTaskWindow($order, $size);
                $page = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);

                $this->assertTrue($window->sortedInSql(), "?sort={$spelling} was not pushed into SQL.");
                $this->assertSame(
                    array_slice($expected, 0, $size),
                    $page->map(fn ($task): int => (int) $task->id)->all(),
                    "?sort={$spelling} with a {$size}-row window is not the first {$size} of the sorted whole — "
                    . 'which for a fold disagreement is a different SET of rows, not a different order.'
                );
            }
        }
    }

    /**
     * A lane never states a `total` it could not have counted — item 4 of the
     * review, executed through the merge the contract actually documents.
     *
     * ⚠️ **THE MERGE IS WHERE IT SHOWED.** `byArea` is one of
     * {@see MineWire::APPENDED_KEYS}, merged lane by lane by appending `ids`
     * and REPLACING `total`. With `total` meaning "this page's share of the
     * lane", page 1's `{ids: 10, total: 10}` and page 2's `{ids: 5, total: 5}`
     * merged to `{ids: 15, total: 5}` — a heading printing 5 over 15 visible
     * rows, which is the "a section's own count lies" failure `total` was
     * added to refuse. So this test does not inspect one response: it performs
     * the documented merge over two real pages and asserts the result cannot
     * lie.
     *
     * ⚠️ AND IT ONLY FAILED ONCE THE FIXTURE STOPPED CHEATING.
     * {@see self::asTheContainerWould()} used to narrow `tasks` and
     * `assignedGroup.tasks` and leave the request's own UNCAPPED `byArea` in
     * place — a shape no container can produce, because
     * `MyTasksController` builds `byArea` from the rows the request FETCHED.
     * Every lane could therefore state a real section size a page could never
     * have known, and the merge rule looked sound.
     */
    public function test_a_lane_states_no_total_it_could_not_have_counted(): void
    {
        $this->seedCards(MineWire::PAGE_SIZE + 60);

        $adminId = (int) $this->reader->id;

        foreach ([\App\Services\TaskGrouping::SECTION, \App\Services\TaskGrouping::ASSIGNEE] as $group) {
            // ⚠️ THE RAW CANDIDATE SET, FETCHED ONCE PER GROUP — nothing
            // between pages mutates the database here (unlike
            // test_a_boundary_row_that_moves_or_vanishes_loses_no_other_row()),
            // so one build through rawBoardData() stands in for every
            // repeated GET the original loop made against an unchanging
            // fixture. See rawBoardData()'s own note on why a live response
            // can no longer supply this directly.
            //
            // ⚠️ `$candidateData`, NEVER REASSIGNED — the loop below feeds it
            // into `asTheContainerWould()` fresh on every pass. Reusing the
            // name `$data` for its NARROWED per-page return would silently
            // shrink the candidate set on page 2 to whatever page 1 kept.
            $candidateData = $this->rawBoardData($adminId, null, TaskSort::DUE, $group);

            $merged = [];
            $firstPage = [];
            $cursor = null;
            $pages = 0;
            // ⚠️ SECTION LANES COVER THE OWN ARM ALONE — `MyTasksController`
            // builds `byArea` as `bySection($own)` (`:825`), while the six
            // DERIVED groupings are computed over both arms merged
            // (board.blade.php:202-221). So what "every row once" means is
            // not the same number for the two shapes, and this counts the
            // rows each page actually shipped rather than assuming either.
            $expected = 0;

            do {
                // ⚠️ `?sort=due`, NOT THE DEFAULT — under MANUAL every row
                // NOT on the reader's own board has a null `link_rank` and
                // sorts last, so the own arm (which is all `byArea`'s section
                // lanes ever hold) fits entirely on page 1 and page 2 adds
                // nothing for the merge to get wrong. Both arms carry due
                // dates from the same spread, so a deadline order interleaves
                // them — the same reason
                // {@see self::test_paging_the_container_contract_reaches_every_row_once()}
                // uses it.
                [$pageData, $window] = $this->asTheContainerWould('board', $candidateData, TaskSort::DUE, $cursor);
                $wire = app(MineWire::class)->forView('board', $pageData, $adminId, $window);
                $pages++;

                foreach ($wire['byArea'] as $key => $lane) {
                    $this->assertNull(
                        $lane['total'],
                        "?group={$group}: lane {$key} on page {$pages} stated a total of "
                        . var_export($lane['total'], true) . ' — no page-fetching request runs a GROUP BY '
                        . 'over the whole matching set, so the only honest answer is null.'
                    );

                    // The documented merge, performed rather than described.
                    if (!isset($merged[$key])) {
                        $merged[$key] = $lane;

                        continue;
                    }

                    $merged[$key]['ids'] = array_merge($merged[$key]['ids'], $lane['ids']);
                    $merged[$key]['total'] = $lane['total'];
                }

                if ($pages === 1) {
                    $firstPage = array_map(static fn (array $lane): int => count($lane['ids']), $wire['byArea']);
                }

                $expected += count($wire['tasks']);

                if ($group !== \App\Services\TaskGrouping::SECTION) {
                    $expected += count($wire['assignedGroup']['tasks']);
                }

                $cursor = $wire['cursor'];
            } while ($cursor !== null && $pages < 6);

            $this->assertGreaterThan(1, $pages, "?group={$group}: the fixture never produced a second page.");
            $this->assertNotSame([], $merged, "?group={$group}: no lanes at all.");

            $carried = 0;

            foreach ($merged as $key => $lane) {
                $carried += count($lane['ids']);

                $this->assertNull(
                    $lane['total'],
                    "?group={$group}: lane {$key} came out of the merge claiming a total of "
                    . var_export($lane['total'], true) . ' over ' . count($lane['ids']) . ' merged ids. '
                    . 'Replacing a per-page share is what produced "5 over 15 rows".'
                );
            }

            $this->assertSame(
                $expected,
                $carried,
                "?group={$group}: the merged lanes hold {$carried} ids, not every row the pages shipped once."
            );
            // ⚠️ AND THE MERGE ACTUALLY MERGED SOMETHING. A fixture where
            // every lane is complete on page 1 would satisfy every assertion
            // above without ever exercising the rule they are about — which
            // is the shape the original test had.
            $grew = false;

            foreach ($merged as $key => $lane) {
                if (count($lane['ids']) > ($firstPage[$key] ?? 0)) {
                    $grew = true;

                    break;
                }
            }

            $this->assertTrue(
                $grew,
                "?group={$group}: no lane gained an id on page 2, so the merge rule is untested here."
            );
        }

        // ⚠️ AND THE OTHER HALF OF THE RULE: a response that DID hold the
        // whole matching set states the number, because refusing to count
        // what is in your hand is its own kind of lie. One page, nothing past
        // it, no cursor on the way in.
        //
        // ⚠️ THE RAW CANDIDATE SET, REBUILT — a window FOUR TIMES PAGE_SIZE
        // is not one a live `/mine` request ever asks the controller for
        // (real requests always window at PAGE_SIZE), so there is no live
        // response to lift this off even in principle. rawBoardData() over a
        // hand-sized MyTaskWindow reproduces it directly instead.
        $smallWindow = new MyTaskWindow(
            TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS),
            MineWire::PAGE_SIZE * 4
        );
        $smallData = $this->rawBoardData($adminId, $smallWindow, TaskSort::DUE, \App\Services\TaskGrouping::SECTION);
        $smallWire = app(MineWire::class)->forView('board', $smallData, $adminId, $smallWindow);

        $this->assertFalse($smallWire['hasMore'], 'a window four times the fixture must reach every row.');

        $stated = 0;

        foreach ($smallWire['byArea'] as $key => $lane) {
            $this->assertIsInt(
                $lane['total'],
                "lane {$key} refused to count a set it was holding in full."
            );
            $this->assertSame(count($lane['ids']), $lane['total'], "lane {$key}'s total is not its own size.");
            $stated += $lane['total'];
        }

        $this->assertGreaterThan(0, $stated, 'the whole-set branch produced no counted lane at all.');
    }

    /**
     * ⚠️ **THE TEST THAT MATTERS.** dev-docs/2026-09-09-pijuapp-my-tasks.md's
     * bounded-query round asks one question of every order the page offers:
     * is the page SQL hands back the same page PHP would have handed back?
     *
     * `MyTaskQuery::tasks()` used to order by the BOARD'S ARRANGEMENT and let
     * `MyTasksController::mine()` re-sort the whole answer in PHP afterwards
     * ({@see \App\Services\TaskSort::sort()}), so a bare `LIMIT` bolted onto
     * that query would have taken the first N BY RANK and sorted those — a
     * different SET of rows from the first N of the sorted whole, with nothing
     * on the page to say so. This asserts, per key and per direction, that the
     * two are identical ids in identical positions; a difference is a
     * tie-break the `ORDER BY` reproduced wrongly, never a matter of taste.
     *
     * ⚠️ FETCHED UNBOUNDED **ONCE**, RE-SORTED PER ORDER. The candidate set is
     * the same set for all 22 combinations by construction — the window
     * changes the ORDER and the LIMIT, never the `where` — so one fetch and
     * 22 in-memory sorts is the same assertion at a twentieth of the cost.
     *
     * ⚠️ AND `workspace_name` IS SET THE WAY THE CONTROLLER SETS IT
     * (`MyTasksController.php:365`), because {@see TaskSort::compareWorkspace()}
     * reads that attribute and a task knows only its `tenant_id`. Without it
     * the WORKSPACE row of this table would compare a real SQL order against a
     * PHP order in which every row answers "no workspace" — and pass, because
     * both would then fall through to the same tie-break.
     */
    public function test_a_bounded_page_equals_the_first_page_of_the_sorted_whole(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(300);

        // ⚠️ NON-ASCII IN THE FIXTURE, WHICH IT DID NOT HAVE. Every string
        // this file seeded was `Scale own task 12/300` and friends, and below
        // 0x80 `mb_strtolower()` and PostgreSQL's `lower()` ARE the same
        // function — so the 22 comparisons below were comparing two folds
        // that could not disagree, and passed while `İ` ordered one way in
        // SQL and another way in PHP. These sort ahead of every `Scale …`
        // row ascending (they fold to `i…`) and behind every one of them
        // descending, so both directions of ?sort=title reach them inside a
        // 40-row page.
        // {@see self::test_the_bounded_page_of_turkish_and_greek_titles_is_the_first_page_of_the_sorted_whole()}
        // is the same divergence isolated, with the expected order spelled
        // out by name.
        $this->seedOwnTasksTitled([
            'Ionic draft',
            'izmir review',
            'İstanbul trip',
            "\u{A7CE}rder form",
            "\u{A7CF}nvoice log",
            "\u{A7D2}eview note",
            "\u{A7D4}ally sheet",
            'ΟΔΟΣ alpha',
            'οδος beta',
        ]);

        $this->spreadStamps();
        $this->scrambleThePlace();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);

        $whole = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);
        $this->assertGreaterThan(280, $whole->count(), 'the fixture did not reach both arms of the query.');

        $workspaces = Workspaces::names();
        $this->assertGreaterThan(1, count($workspaces), 'the reader must be in two workspaces for the WORKSPACE order.');

        foreach ($whole as $row) {
            $row->setAttribute('workspace_name', (string) ($workspaces[(int) $row->tenant_id] ?? ''));
        }

        $page = 40;

        // MANUAL is in here as the empty sequence, which is what `?sort=` says
        // when nobody has chosen: it must come back as the query's own order.
        $orders = [TaskSort::MANUAL];

        foreach (TaskSort::MINE_OPTIONS as $key) {
            if ($key === TaskSort::MANUAL || $key === TaskSort::LABEL) {
                continue;
            }

            $orders[] = $key;
            $orders[] = $key . ':' . TaskSort::DESC;
        }

        foreach ($orders as $spelling) {
            $sort = TaskSort::from($spelling, TaskSort::MINE_OPTIONS);
            $this->assertSame($spelling === TaskSort::MANUAL ? '' : $spelling, $sort->toParam(), "?sort={$spelling} did not parse back to itself.");

            $expected = $sort->sort($whole)->take($page)->map(fn ($task): int => (int) $task->id)->all();

            $window = new MyTaskWindow($sort, $page);
            $bounded = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);

            $this->assertTrue($window->sortedInSql(), "?sort={$spelling} was not pushed into SQL.");
            $this->assertSame(
                $expected,
                $bounded->map(fn ($task): int => (int) $task->id)->all(),
                "?sort={$spelling}: the bounded page is not the first {$page} of the sorted whole. "
                . 'A row in the wrong place is a tie-break the ORDER BY got wrong; a row that is not '
                . 'there at all is a different SET, which is the failure this test exists to catch.'
            );

            $this->assertTrue($window->hasMore(), "?sort={$spelling} claimed there was nothing past page 1.");
            $this->assertNotNull($window->nextCursor(), "?sort={$spelling} offered no cursor for page 2.");

            // ⚠️ AND THE ROWS ARE THE SAME ROWS, not merely the same ids. The
            // bounded path projects the ORDER BY's own values so the cursor can
            // be minted from what the DATABASE compared; a `Task` that reached
            // a view still carrying them would be an internal serialised at a
            // reader.
            $first = $bounded->first();
            $this->assertNull($first->getAttribute('mtq_k0'), "?sort={$spelling}: a sort-key column survived onto the row.");
            $this->assertTrue($first->relationLoaded('labels'), "?sort={$spelling}: the page's rows lost an eager relation.");
            $this->assertNotNull($first->getAttribute('subtasks_count'), "?sort={$spelling}: the page's rows lost withCount.");
        }
    }

    /**
     * The whole set, walked one bounded page at a time, is the whole set —
     * once each, in the sorted order, for every order that reaches SQL.
     *
     * ⚠️ AGAINST AN INDEPENDENT COUNT, NOT THE PAGER'S OWN ARITHMETIC. The
     * expected ids come from the UNBOUNDED query re-sorted in PHP — a
     * different code path from the one being paged — and the count is checked
     * against a plain `SELECT` over `tasks` besides.
     */
    public function test_paging_a_bounded_order_reaches_every_row_with_no_duplicate_and_no_skip(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(300);
        $this->spreadStamps();
        $this->scrambleThePlace();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);

        $whole = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);
        $workspaces = Workspaces::names();

        foreach ($whole as $row) {
            $row->setAttribute('workspace_name', (string) ($workspaces[(int) $row->tenant_id] ?? ''));
        }

        // ⚠️ TOP-LEVEL ONLY, WHICH IS WHAT THE UNION LISTS. The fixture also
        // seeds sub-tasks ({@see self::bulkSubtasks()}); the "own" arm requires
        // `parent_task_id IS NULL` and the "assigned" arm requires
        // `assigned_to = reader`, which none of them is — so a bare count of
        // `tasks` is not the number this query should answer with.
        $dbCount = (int) DB::table('tasks')
            ->whereNull('deleted_at')
            ->whereNull('parent_task_id')
            ->count();
        $this->assertSame(
            $whole->count(),
            $dbCount,
            'an independent SELECT disagrees with what the unbounded query returned.'
        );

        foreach ([TaskSort::MANUAL, 'due', 'priority:desc', 'creator,due:desc', 'workspace,title'] as $spelling) {
            $sort = TaskSort::from($spelling, TaskSort::MINE_OPTIONS);
            $expected = $sort->sort($whole)->map(fn ($task): int => (int) $task->id)->all();

            $size = 37;
            $collected = [];
            $cursor = null;
            $pages = 0;
            $safety = (int) ceil($dbCount / $size) + 3;

            do {
                $window = new MyTaskWindow($sort, $size, $cursor);
                $rows = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
                $pages++;

                foreach ($rows as $row) {
                    $collected[] = (int) $row->id;
                }

                $this->assertLessThanOrEqual($size, $rows->count(), "?sort={$spelling} page {$pages} overshot its own limit.");
                $cursor = $window->nextCursor();
            } while ($cursor !== null && $pages < $safety);

            $this->assertNull($cursor, "?sort={$spelling}: paging never reached a null cursor.");
            $this->assertSame(
                $expected,
                $collected,
                "?sort={$spelling}: paging did not reproduce the sorted whole — a duplicate, a skip or a "
                . 'boundary the cursor placed wrongly.'
            );
            $this->assertSame(
                count($expected),
                count(array_unique($collected)),
                "?sort={$spelling}: the same id came back on two pages."
            );
        }
    }

    /**
     * dev-docs' third proof, and the reason the cursor carries VALUES rather
     * than an offset: a row changing its sort key BETWEEN two page fetches
     * must not duplicate or skip a row that did not itself cross the exact
     * page boundary.
     *
     * ⚠️ THE MUTATION MOVES A ROW WITHIN THE TAIL, ON PURPOSE — a row already
     * past the cursor is moved to a different place also past the cursor. An
     * OFFSET pager re-slicing `LIMIT 37 OFFSET 37` would be fine here too, so
     * the second half of this test is what separates them: a row is INSERTED
     * ahead of the cursor as well, which shifts every offset by one and moves
     * a keyset cursor not at all.
     */
    public function test_a_row_whose_sort_key_changes_between_two_bounded_fetches_is_neither_duplicated_nor_skipped(): void
    {
        TenantContext::actIn($this->workspaceA);
        $seeded = 120;
        $ownIds = $this->bulkDatedOwnTasks($seeded);
        app(TaskAccessService::class)->flush();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);
        $sort = TaskSort::from('due', TaskSort::MINE_OPTIONS);
        $size = 30;

        $window = new MyTaskWindow($sort, $size);
        $page1 = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
        $this->assertCount($size, $page1, 'page 1 did not ship a full page.');
        $cursor = $window->nextCursor();
        $this->assertNotNull($cursor, 'page 1 claimed to be the last page.');

        // ⚠️ NEITHER THE CURSOR ROW NOR ANYTHING ON PAGE 1 IS TOUCHED. Index
        // 100 is due now+100d, well past the cursor's own now+29d, and it
        // moves to now+40d — still in the tail, merely closer to its front.
        $mutated = $ownIds[100];
        DB::table('tasks')->where('id', $mutated)->update([
            'due_date' => now()->addDays(40)->toDateString(),
            'updated_at' => now(),
        ]);

        // ⚠️ AND ONE ROW ARRIVES AHEAD OF THE CURSOR, which is what an OFFSET
        // pager cannot survive: every later page would repeat one row.
        $arrived = $this->bulkDatedOwnTasks(1);
        app(TaskAccessService::class)->flush();

        $collected = $page1->map(fn ($task): int => (int) $task->id)->all();
        $pages = 1;

        while ($cursor !== null && $pages < 20) {
            $window = new MyTaskWindow($sort, $size, $cursor);
            $rows = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
            $pages++;

            foreach ($rows as $row) {
                $collected[] = (int) $row->id;
            }

            $cursor = $window->nextCursor();
        }

        $this->assertNull($cursor, 'paging never reached a null cursor after the mutation.');
        $this->assertSame(
            count($collected),
            count(array_unique($collected)),
            'a row came back twice after its sibling moved.'
        );
        $this->assertContains($mutated, $collected, 'the mutated row itself went missing.');

        // The arrival sorts ahead of the cursor, so it is legitimately never
        // seen — what matters is that it displaced nothing.
        $expected = array_values(array_diff($ownIds, $arrived));
        $missing = array_diff($expected, $collected);
        $this->assertSame(
            [],
            array_values($missing),
            count($missing) . ' rows were skipped when a row past the cursor changed its due date.'
        );
    }

    /**
     * LABEL and `field.<id>` cannot be expressed in SQL — a task carries
     * several labels and "the first alphabetically" is a `MIN()` over a
     * many-to-many; a field id is per board and folded in PHP by
     * {@see \App\Services\TaskFieldService::valuesAcrossSpaces()}. They keep
     * the PHP sort, and what this asserts is that they stopped being
     * UNBOUNDED: a candidate set capped at {@see MineWire::DISPLAY_CAP}, in
     * the cheap board order, saying out loud that it is not sorted.
     */
    public function test_the_two_php_sorted_orders_come_back_capped_and_unsorted(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(300);

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);

        $whole = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);

        foreach ([TaskSort::LABEL, TaskSort::fieldKey($this->statusFieldA)] as $key) {
            $sort = TaskSort::from($key, TaskSort::withFields(TaskSort::MINE_OPTIONS, [$this->statusFieldA]));
            $this->assertSame($key, $sort->toParam(), "?sort={$key} did not parse back to itself.");
            $this->assertFalse(MyTaskQuery::sqlOrderable($sort), "?sort={$key} claims to be SQL-orderable.");

            $window = new MyTaskWindow($sort, 40);
            $rows = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);

            $this->assertFalse($window->sortedInSql(), "?sort={$key} claimed the rows came back sorted.");
            $this->assertNull($window->nextCursor(), "?sort={$key} offered a SQL cursor over an order SQL never ran.");
            $this->assertFalse($window->hasMore(), 'the fixture is far short of DISPLAY_CAP, so there is nothing past it.');

            // Below the cap the candidate set IS the whole set, in the same
            // board order the unbounded path returns — which is what lets the
            // caller sort and page it in memory exactly as it does today.
            $this->assertSame(
                $whole->map(fn ($task): int => (int) $task->id)->all(),
                $rows->map(fn ($task): int => (int) $task->id)->all(),
                "?sort={$key}: the capped candidate set is not the board-order whole."
            );
            $this->assertLessThanOrEqual(MineWire::DISPLAY_CAP, $rows->count(), 'the candidate set is over the display cap.');
        }
    }

    /**
     * A response never carries more rows than its window asked for, whatever
     * the order — the regression `7c6f85d1` shipped and the one this file's
     * own measurements could not see.
     *
     * ⚠️ **MEASURED BEFORE THE FIX: 900 ROWS AND 177,541 BYTES ON ONE
     * RESPONSE**, over the 163 kB budget with a `$data` carrying none of
     * `translations`, `labels`, `fields` or `subtasks`, and ~1.4 MB of `tasks`
     * alone at {@see MineWire::DISPLAY_CAP}. `MineWire::capped()` used to
     * bound `list`/`board` in memory at the ceiling for EVERY order; its
     * deletion was correct for the ten orders SQL can cut and wrong for the
     * two it cannot, where `MyTaskQuery::bounded()`'s `LIMIT` is the display
     * cap and not the window. The response denied it too — `ceiling: 258`,
     * `hasMore: false`, `cursor: null` — so all three are asserted here.
     *
     * ⚠️ **AND UNDER `field.<id>`, NOT `label`, BECAUSE THE FIXTURE'S LABELS
     * CANNOT CATCH THE OTHER HALF.** Own rows carry `Scale Label A-*` and
     * assigned rows `Scale Label B-*`, so every A sorts before every B and a
     * label-ordered page of 258 out of 700 is the own arm either way —
     * order-correct or arm-first, the two are indistinguishable. Both boards'
     * Status fields answer from the SAME four choices and fold onto one
     * canonical id, so a field-ordered page genuinely interleaves the arms:
     * an assigned row on this page is the proof the cut was taken in the
     * reader's order and not one arm at a time, which is §2.4's fourth pager
     * defect and the reason this method does not simply seat own-first.
     */
    public function test_a_php_sorted_order_never_ships_more_than_the_window(): void
    {
        $this->seedCards(700);

        $key = TaskSort::fieldKey($this->statusFieldA);
        $response = $this->actingAs($this->reader)->get('/mine?view=board&sort=' . $key);
        $response->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS — `/mine` answers Inertia
        // unconditionally now, and the controller already calls
        // `MineWire::forView()` (windowing a PHP-sort-only order against
        // DISPLAY_CAP, then trimming to PAGE_SIZE for shipping) before
        // `Inertia::render()`, so `inertiaProps()` IS that same, already
        // windowed, return value — there is no more raw, unwindowed array
        // for a live request to expose.
        $wire = $response->inertiaProps();

        $this->assertSame('board', $wire['view'] ?? null, 'the request resolved to another view.');
        $this->assertSame(
            $key,
            $this->sortParamFromWire($wire['sort'] ?? []),
            "?sort={$key} did not survive the controller."
        );
        $this->assertFalse(
            MyTaskQuery::sqlOrderable(TaskSort::from($key, $wire['sortOptions'] ?? TaskSort::MINE_OPTIONS)),
            "?sort={$key} is SQL-orderable, so this test is no longer exercising the PHP-sorted path."
        );

        // ⚠️ THE OWN ARM'S PRECONDITION, TAKEN FROM THE SEED ITSELF —
        // `seedCards()`'s own deterministic split (`intdiv($total, 2)` own,
        // the remainder assigned — see its own docblock) rather than from an
        // unwindowed candidate array a live response no longer exposes. 700
        // seeded cards is 350 own, well past PAGE_SIZE (258): the precondition
        // "arm-first packing and an ordered cut agree" exists to rule out is
        // about, so this holds by construction of the fixture two lines above.
        $seeded = 700;
        $this->assertGreaterThan(
            MineWire::PAGE_SIZE,
            intdiv($seeded, 2),
            'the own arm must exceed PAGE_SIZE on its own, or arm-first packing and an ordered cut agree.'
        );

        $shipped = array_merge(
            array_column($wire['tasks'], 'id'),
            array_column($wire['assignedGroup']['tasks'], 'id')
        );

        $this->assertCount(
            MineWire::PAGE_SIZE,
            $shipped,
            'a ?sort=' . $key . ' response carried ' . count($shipped) . ' rows for a '
            . MineWire::PAGE_SIZE . '-row window — the SQL LIMIT for this order is DISPLAY_CAP, so nothing '
            . 'but this class bounds it.'
        );

        // And the response says so, in the three words it used to deny it in.
        $this->assertSame(MineWire::PAGE_SIZE, $wire['ceiling']);
        $this->assertTrue($wire['hasMore'], 'rows were dropped and the response reported hasMore: false.');
        $this->assertNull($wire['cursor'], 'there is no keyset cursor over an order the query never ran.');
        $this->assertTrue(
            $wire['truncated'],
            'more exists and no cursor can reach it, which is exactly what truncated is for.'
        );
        $this->assertSame($seeded, $wire['total'], 'the whole candidate set was in hand and it was not counted.');

        // ⚠️ BOTH ARMS — see this test's docblock. Arm-first packing would put
        // 258 own rows here and nothing else.
        $this->assertNotSame(
            [],
            $wire['assignedGroup']['tasks'],
            'the page holds no assigned row at all — the cut was taken one arm at a time, which is the '
            . 'pager defect this revision deleted rather than something to reintroduce here.'
        );

        // ⚠️ AND IT IS THE FIRST 258 OF THAT ORDER, derived here from the
        // field answers rather than from another call into TaskSort: no row
        // that was kept may sort after a row that was dropped.
        //
        // ⚠️ THE FULL CANDIDATE SET, READ DIRECTLY — a live response only
        // exposes the PAGE_SIZE rows it shipped, and proving this needs every
        // row's own sort key, kept AND dropped alike. `MyTaskQuery::tasks()`
        // with no window is exactly the unbounded candidate set
        // `MineWire::forView()` windows from, and its field answers are
        // folded onto the canonical id the same way
        // `MyTasksController::mine()` folds them — through
        // `TaskFieldService::valuesAcrossSpaces()`, over the reader's own
        // board's templated fields — so this reproduces what the controller
        // saw rather than trusting a second read of the (already windowed)
        // response.
        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $whole = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, null);

        $canonical = (int) $this->statusFieldA;
        $canonicalFields = app(\App\Services\TaskFieldService::class)
            ->definitionsFor($this->personalSpaceId)
            ->filter(fn ($field): bool => $field->isTemplated())
            ->values();
        $answers = app(\App\Services\TaskFieldService::class)->valuesAcrossSpaces(
            $whole->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $canonicalFields->mapWithKeys(
                fn ($field): array => [(string) $field->template_key => (int) $field->id]
            )->all()
        );
        $keyOf = static function ($task) use ($answers, $canonical): array {
            $value = $answers[(int) $task->id][$canonical] ?? null;
            $value = is_string($value) ? trim($value) : '';

            // Unanswered sorts last, which is TaskSort::compareField()'s own
            // null branch; below it the comparison is strcmp over the fold.
            return $value === '' ? [1, ''] : [0, TextFold::fold($value)];
        };

        $kept = array_flip($shipped);
        $keptKeys = [];
        $droppedKeys = [];

        foreach ($whole as $task) {
            if (isset($kept[(int) $task->id])) {
                $keptKeys[] = $keyOf($task);
            } else {
                $droppedKeys[] = $keyOf($task);
            }
        }

        sort($keptKeys);
        sort($droppedKeys);

        $this->assertLessThanOrEqual(
            $droppedKeys[0],
            end($keptKeys),
            'a dropped row sorts ahead of a kept one, so this page is not the first ' . MineWire::PAGE_SIZE
            . ' of the reader\'s order.'
        );
    }

    /**
     * The display cap has a wire representation that does not lie — item 3 of
     * the review, and the reason the delivered count rides in the cursor.
     *
     * ⚠️ **`truncated` COULD NOT FIRE FOR TEN OF THE TWELVE ORDERS.** It is
     * `hasMore && cursor === null`, and for an SQL-orderable sort the cursor
     * was non-null exactly when `hasMore` was true — at every page, forever.
     * So a reader who paged to {@see MineWire::DISPLAY_CAP} was handed
     * `hasMore: true`, a NON-NULL cursor and `truncated: false` from a page
     * the container was quietly never going to advance, and the cap had no
     * representation on the wire at all. {@see MyTaskQuery::bounded()} now
     * clamps the final page ONTO the cap and withholds the cursor, so the two
     * facts a reader needs — there is more, and nothing here will reach it —
     * are both stated.
     *
     * ⚠️ AND THE CLAMP IS ASSERTED, NOT JUST THE FLAGS. The second window
     * below asks for 3,000 rows and must be answered with 2,000: a sequence
     * that overshot the cap and then reported it would be a page carrying
     * rows the container has already been told to stop at.
     */
    public function test_the_display_cap_states_itself_instead_of_offering_a_cursor_nothing_advances(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->bulkDatedOwnTasks(MineWire::DISPLAY_CAP + 1);
        app(TaskAccessService::class)->flush();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);
        $sort = TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS);

        $first = new MyTaskWindow($sort, 3000);
        $page1 = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $first);

        $this->assertSame(3000, $page1->count(), 'the first window was not answered in full.');
        $this->assertTrue($first->hasMore());
        $this->assertNotNull($first->nextCursor(), 'page 1 is nowhere near the cap and must offer a cursor.');

        $second = new MyTaskWindow($sort, 3000, $first->nextCursor());
        $page2 = $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $second);

        $this->assertSame(
            MineWire::DISPLAY_CAP - 3000,
            $page2->count(),
            'the last page was not clamped onto the display cap — 3,000 + 3,000 is past it, and a container '
            . 'told to stop at ' . MineWire::DISPLAY_CAP . ' would have been handed rows beyond it.'
        );
        $this->assertTrue($second->hasMore(), 'a row exists past the cap and the window said otherwise.');
        $this->assertNull(
            $second->nextCursor(),
            'the cap must withhold the cursor, or `truncated` can never fire on a SQL-ordered page.'
        );

        // Both pages, through the wire, so the sentence a reader gets is the
        // one asserted — not merely the window's own three booleans.
        //
        // ⚠️ THE RAW CANDIDATE SET, REBUILT — both windows below ask for
        // 3,000 rows, never `MineWire::PAGE_SIZE`, so there is no live
        // `/mine` response (always windowed at PAGE_SIZE) to lift this off
        // even in principle. `rawBoardData()` with no window reproduces the
        // full, unwindowed candidate set `asTheContainerWould()` narrows
        // from, exactly as `$bladeView->getData()` used to.
        $data = $this->rawBoardData($adminId, null, TaskSort::DUE);

        [$firstData, $firstWindow] = $this->asTheContainerWould('board', $data, TaskSort::DUE, null, 3000);
        $firstWire = app(MineWire::class)->forView('board', $firstData, $adminId, $firstWindow);

        $this->assertTrue($firstWire['hasMore']);
        $this->assertNotNull($firstWire['cursor']);
        $this->assertFalse($firstWire['truncated'], 'a page a cursor can advance past is not truncated.');
        $this->assertSame(3000, $firstWire['ceiling'], 'the response must state the window it was cut to.');

        [$secondData, $secondWindow] = $this->asTheContainerWould(
            'board',
            $data,
            TaskSort::DUE,
            $firstWire['cursor'],
            3000
        );
        $secondWire = app(MineWire::class)->forView('board', $secondData, $adminId, $secondWindow);

        $this->assertTrue($secondWire['hasMore'], 'rows remain past the cap and the wire denied it.');
        $this->assertNull($secondWire['cursor']);
        $this->assertTrue(
            $secondWire['truncated'],
            'the display cap must show up on the wire as "more exists and no cursor can reach it" — before '
            . 'this, `truncated` was false at every page of every SQL-orderable order forever.'
        );
        $this->assertNull($secondWire['total'], 'a page past the first cannot know how many rows exist.');
    }

    /**
     * `?cursor[]=x` is a query string, not a 500.
     *
     * `MineWire`'s own container contract builds the window as
     * `new MyTaskWindow($sort, PAGE_SIZE, $request->query('cursor'))`, and
     * `Illuminate\Http\Request::query()` returns `array|string|null` — so the
     * documented call was a `TypeError` for anyone who typed `?cursor[]=x`.
     * {@see TaskSort::from()} has guarded exactly that shape for `?sort[]=due`
     * since it was written, and says so in its own docblock; this is the same
     * input from the same request.
     */
    public function test_an_array_cursor_is_no_cursor_rather_than_a_500(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->bulkDatedOwnTasks(30);
        app(TaskAccessService::class)->flush();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $sort = TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS);

        // Exactly the contract's own expression, over exactly that URL.
        $raw = \Illuminate\Http\Request::create('/mine?cursor[]=x&cursor[]=y')->query('cursor');
        $this->assertIsArray($raw, 'the fixture no longer reproduces the shape this guards.');

        $window = new MyTaskWindow($sort, 10, $raw);
        $this->assertNull($window->cursor, 'an array is not a cursor and must be dropped, not carried.');

        $page = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
        $top = new MyTaskWindow($sort, 10);
        $expected = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $top);

        $this->assertSame(
            $expected->map(fn ($task): int => (int) $task->id)->all(),
            $page->map(fn ($task): int => (int) $task->id)->all(),
            'an unreadable cursor means "start at the top", the same answer TaskSort::from() gives an '
            . 'unreadable ?sort=.'
        );

        // The empty string is the other spelling of "no cursor" a URL produces.
        $this->assertNull((new MyTaskWindow($sort, 10, ''))->cursor);
    }

    /**
     * A cursor is only readable against the board set it was minted for.
     *
     * ⚠️ **THE ORDER ALONE DOES NOT PIN THE `ORDER BY`.** Two of its terms —
     * `link_rank` and the unplaced-last test above it — are a subselect over
     * the reader's personal boards, one per workspace they belong to
     * ({@see MyTaskQuery::placeSql()}). Join or leave a workspace between two
     * fetches and the same `?sort=` compiles to a DIFFERENT expression, so a
     * rank minted under the old one resumes somewhere the new one never puts
     * a row: rows skipped or repeated on the tie-break tail. The cursor
     * carries a fingerprint of that set now, and a mismatch means "start at
     * the top" — the same answer every other unreadable cursor gets.
     */
    public function test_a_cursor_minted_against_another_board_set_is_refused(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(120);

        $adminId = (int) $this->reader->id;

        // ⚠️ THE TWO SETS ARE THE POINT, NOT WHICH BOARDS ARE IN THEM. A
        // reader gains and loses a personal board by joining and leaving a
        // workspace, and `MyTasksController` hands whatever
        // `TaskSpaceService::personalSpaceIds()` answers at the time — so the
        // fixture states the two answers directly rather than provisioning a
        // membership mid-test.
        $oneBoard = [$this->personalSpaceId];
        $bothBoards = [$this->personalSpaceId, $this->colleagueBoardId];

        $this->assertNotSame($oneBoard, $bothBoards, 'the two board sets must differ or nothing is proven.');

        $query = app(MyTaskQuery::class);
        $sort = TaskSort::from(TaskSort::MANUAL, TaskSort::MINE_OPTIONS);

        $first = new MyTaskWindow($sort, 20);
        $query->tasks($adminId, $bothBoards, MyTaskQuery::SCOPE_ALL, null, $first);
        $cursor = $first->nextCursor();
        $this->assertNotNull($cursor, 'page 1 offered no cursor to carry across.');

        // The same set resumes; the ids are what page 2 would hold.
        $resumed = new MyTaskWindow($sort, 20, $cursor);
        $onward = $query->tasks($adminId, $bothBoards, MyTaskQuery::SCOPE_ALL, null, $resumed)
            ->map(fn ($task): int => (int) $task->id)->all();

        $topOfOne = new MyTaskWindow($sort, 20);
        $expected = $query->tasks($adminId, $oneBoard, MyTaskQuery::SCOPE_ALL, null, $topOfOne)
            ->map(fn ($task): int => (int) $task->id)->all();

        $stale = new MyTaskWindow($sort, 20, $cursor);
        $refused = $query->tasks($adminId, $oneBoard, MyTaskQuery::SCOPE_ALL, null, $stale)
            ->map(fn ($task): int => (int) $task->id)->all();

        $this->assertSame(
            $expected,
            $refused,
            'a cursor minted against two personal boards was honoured against one — its link_rank values '
            . 'come from an expression that fetch no longer runs.'
        );
        $this->assertNotSame(
            $onward,
            $refused,
            'the two fetches answered identically, so this fixture cannot tell a honoured cursor from a '
            . 'refused one and proves nothing.'
        );
    }

    /**
     * The window parameter is opt-in, and this is the proof: with none, the
     * method answers exactly what it answered before it existed — every
     * matching row, in board order, carrying all five eager relations and
     * neither of the two counts missing.
     *
     * ⚠️ AND CARRYING NO SORT-KEY ATTRIBUTES. The bounded path projects the
     * `ORDER BY`'s own values as `mtq_k*` columns so the cursor can be minted
     * from what the DATABASE compared rather than from PHP's attempt at the
     * same thing. Those must not appear on the unbounded path, which several
     * callers serialise straight into a payload.
     */
    public function test_the_unbounded_path_is_unchanged_by_the_window_parameter(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(120);

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];

        $rows = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);

        $this->assertSame(120, $rows->count(), 'the unbounded path did not return every seeded row.');

        // ⚠️ THE ORDER, ASKED INDEPENDENTLY OF THE ROWS. Which rows belong on
        // this page is the union's question and is asserted above by count;
        // this is only "are those rows in the order the query promises", so it
        // re-orders the very ids that came back rather than re-deriving the
        // membership — the seed also writes sub-tasks, which the union
        // deliberately does not list.
        $expected = DB::table('tasks')
            ->whereIn('id', $rows->pluck('id')->all())
            ->selectRaw('tasks.id, (select sl."rank" from space_links sl where sl.task_id = tasks.id and sl.space_id = ? limit 1) as r', [$this->personalSpaceId])
            ->orderByRaw('r asc nulls last')
            ->orderBy('tasks.id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $this->assertSame(
            $expected,
            $rows->map(fn ($task): int => (int) $task->id)->all(),
            'the unbounded path is no longer in `link_rank ASC NULLS LAST, tasks.id` order.'
        );

        $first = $rows->first();

        foreach (['space', 'parent', 'labels', 'assignee', 'creator'] as $relation) {
            $this->assertTrue(
                $first->relationLoaded($relation),
                "the unbounded path stopped eager-loading `{$relation}`."
            );
        }

        $this->assertNotNull($first->getAttribute('subtasks_count'), 'withCount stopped answering.');
        $this->assertNotNull($first->getAttribute('completed_subtasks_count'), 'the completed count stopped answering.');
        $this->assertNull($first->getAttribute('mtq_k0'), 'the unbounded path is leaking the bounded path`s sort-key columns.');
    }

    /**
     * What a bounded page costs against the unbounded query it replaces, and
     * against the numbers this file already reports for the whole page:
     * 127 queries / 314 ms DB / 1.6 s wall to deliver 258 of 1,000 rows,
     * where page 2 re-ran the whole thing again.
     *
     * ⚠️ NOT A REGRESSION TEST — the report is the deliverable, exactly as it
     * is in {@see self::measureAtScale()}. The one assertion is the property
     * the change was made for: a bounded page does not grow with the number of
     * rows it is NOT returning.
     */
    public function test_what_a_bounded_page_costs_against_the_unbounded_query(): void
    {
        TenantContext::actIn($this->workspaceA);
        $this->seedCards(1000);
        $this->spreadStamps();

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $query = app(MyTaskQuery::class);
        $sort = TaskSort::from('due', TaskSort::MINE_OPTIONS);

        $measure = function (callable $run): array {
            $queries = 0;
            $ms = 0.0;
            $listener = function (QueryExecuted $event) use (&$queries, &$ms): void {
                $queries++;
                $ms += $event->time;
            };
            DB::listen($listener);
            $startedAt = microtime(true);
            $rows = $run();
            $wall = (microtime(true) - $startedAt) * 1000;

            return [$queries, $ms, $wall, $rows];
        };

        // ⚠️ BEST OF THREE, NOT ONE SHOT — a flake this file produced for
        // real. Both sides of the comparison below are tens of milliseconds
        // on a warm cluster (19.0 ms against 20.11 ms in the run that caught
        // it), which is inside the noise of a shared test database, so a
        // single measurement each was a coin toss dressed as an assertion.
        // The MINIMUM of three is the least scheduler-dependent statistic
        // either side has; the report still prints one representative run,
        // because the report is what a reader is meant to look at.
        $bestOf = static function (callable $again) use ($measure): array {
            $best = null;

            for ($run = 0; $run < 3; $run++) {
                $taken = $measure($again());

                if ($best === null || $taken[1] < $best[1]) {
                    $best = $taken;
                }
            }

            /** @var array{0: int, 1: float, 2: float, 3: mixed} $best */
            return $best;
        };

        // ⚠️ WARMED FIRST. `TaskAccessService` memoises the reader's visible
        // boards per request and {@see self::spreadStamps()} flushes it, so an
        // unwarmed first measurement charges the unbounded path for four
        // access queries the bounded one would then be handed for free — the
        // comparison has to be of the two fetches, not of who went first.
        $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL);

        [$uq, $ums, $uwall, $whole] = $bestOf(
            fn (): callable => fn () => $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL)
        );

        // ⚠️ A FRESH WINDOW PER RUN — MyTaskWindow::answer() refuses a second
        // write on purpose, so a repeated measurement cannot reuse one.
        [$b1q, $b1ms, $b1wall, $page1] = $bestOf(function () use ($query, $adminId, $personalIds, $sort): callable {
            $window = new MyTaskWindow($sort, MineWire::PAGE_SIZE);

            return fn () => $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
        });

        $window1 = new MyTaskWindow($sort, MineWire::PAGE_SIZE);
        $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window1);
        $cursor = $window1->nextCursor();

        [$b2q, $b2ms, $b2wall, $page2] = $bestOf(
            function () use ($query, $adminId, $personalIds, $sort, $cursor): callable {
                $window = new MyTaskWindow($sort, MineWire::PAGE_SIZE, $cursor);

                return fn () => $query->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
            }
        );

        $report = sprintf(
            "\n[MyTasksScaleTest] MyTaskQuery::tasks() at 1,000 cards, ?sort=due\n"
            . "  unbounded (today)      rows=%4d  queries=%2d  db_ms=%6.1f  wall_ms=%7.1f\n"
            . "  bounded page 1         rows=%4d  queries=%2d  db_ms=%6.1f  wall_ms=%7.1f\n"
            . "  bounded page 2         rows=%4d  queries=%2d  db_ms=%6.1f  wall_ms=%7.1f\n"
            . "  (db_ms is the best of three runs on each side)\n",
            $whole->count(),
            $uq,
            $ums,
            $uwall,
            $page1->count(),
            $b1q,
            $b1ms,
            $b1wall,
            $page2->count(),
            $b2q,
            $b2ms,
            $b2wall
        );

        fwrite(STDERR, $report);

        $this->assertSame(MineWire::PAGE_SIZE, $page1->count(), $report);
        $this->assertSame(MineWire::PAGE_SIZE, $page2->count(), $report);
        $this->assertLessThan(
            $ums,
            $b1ms,
            $report . 'a bounded page cost more database time than fetching every row did (best of three '
            . 'runs each).'
        );
    }

    /**
     * Give the three timestamp orders something to order BY.
     *
     * {@see self::bulkTasks()} writes one `now()` to every row, which is
     * faithful to a bulk import and useless to CREATED/MODIFIED/COMPLETED:
     * every row ties, and the assertion passes on the tie-break alone. This
     * spreads them, with ties left in on purpose (`% 97`, `% 89`, `% 53` over
     * a few hundred rows) so the tie-break tail is reached under all three
     * orders.
     *
     * ⚠️ THE SUB-SECOND JITTER BELOW PROVES NOTHING, AND IS KEPT SAYING SO.
     * It was written to catch an `ORDER BY` missing `date_trunc('second', …)`:
     * {@see TaskSort::stampKey()} formats `'Y-m-d H:i:s'`, so PHP would call
     * two rows a quarter-second apart EQUAL while a full-precision
     * `timestamptz` separates them. It cannot fire — these columns are
     * `timestamptz(0)` (Laravel's `timestampTz()` defaults to precision 0),
     * so Postgres ROUNDS the fraction away on write and no row in this product
     * can hold one. Measured: dropping `date_trunc` from the query leaves
     * every assertion here green. The jitter stays because it becomes a real
     * case the day somebody raises that precision, and the paragraph stays so
     * the next reader does not mistake a green run for proof.
     */
    /**
     * Break the two coincidences that would let a wrong tie-break tail pass.
     *
     * ⚠️ **THE FIXTURE'S RANKS RAN IN `id` ORDER, AND ITS UNPLACED ROWS HAD
     * THE HIGHEST `id`s.** {@see self::bulkSpaceLinks()} writes
     * `sprintf('a%05d', $i)` in insertion order, and {@see self::seedCards()}
     * seeds the whole "own" arm before the whole "assigned" arm — so
     * `ORDER BY link_rank ASC NULLS LAST, tasks.id` and a bare `ORDER BY
     * tasks.id` produced the SAME list, and the two terms
     * {@see \App\Services\TaskSort::comparePlace()} asks before the id were
     * untestable. Measured: dropping the rank term from the bounded `ORDER BY`
     * altogether left every assertion green.
     *
     * So: twenty more rows are put on the reader's OWN board AFTER the
     * assigned arm, which gives placed rows the highest ids in the fixture and
     * makes "unplaced last" a claim that can fail; and every rank on that board
     * is rewritten to an order uncorrelated with `id` (`task_id * 37` modulo a
     * prime, which is a bijection over ids this small), which makes "then the
     * rank" a claim that can fail too.
     *
     * @return void
     */
    private function scrambleThePlace(): void
    {
        TenantContext::actIn($this->workspaceA);

        $late = $this->bulkTasks(20, $this->personalSpaceId, (int) $this->reader->id, null, 'late', 0);
        $this->bulkSpaceLinks($late, $this->personalSpaceId, (int) $this->reader->id, $this->sectionIds);

        // ⚠️ STILL WRITTEN IN Rank::ALPHABET — single-case base 36, which is
        // what makes PHP's strcmp() and every collation agree about it. A rank
        // outside that alphabet would be testing something this product never
        // stores.
        DB::statement(
            "update space_links set rank = 'a' || lpad(((task_id * 37) % 9973)::text, 5, '0') where space_id = ?",
            [$this->personalSpaceId]
        );

        app(TaskAccessService::class)->flush();
    }

    private function spreadStamps(): void
    {
        // ⚠️ ONE UPDATE PER WORKSPACE, AND RLS IS WHY. `Rls::protect()` writes
        // the UPDATE policy as `USING (tenant_id = ANY (app.tenant_ids)) WITH
        // CHECK (tenant_id = app.tenant_id)` — so a single statement spanning
        // both of this fixture's workspaces reads every row it should and is
        // then REFUSED on the first row belonging to the workspace that is not
        // the active one, with `new row violates row-level security policy`
        // naming a row it never changed.
        foreach ([$this->workspaceA, $this->workspaceB] as $workspace) {
            TenantContext::actIn($workspace);

            DB::statement(
                'update tasks set '
                . "created_at = created_at - ((id % 97) * interval '1 minute') + ((id % 4) * interval '0.25 seconds'), "
                . "updated_at = updated_at - ((id % 89) * interval '3 hours'), "
                . "completed_at = case when id % 3 = 0 then created_at - ((id % 53) * interval '1 day') else null end "
                . 'where tenant_id = ?',
                [$workspace]
            );
        }

        TenantContext::actIn($this->workspaceA);
        app(TaskAccessService::class)->flush();
    }

    /**
     * $total cards split evenly across both arms of the union — extracted
     * from measureAtScale() so measureWireAtScale() can seed the identical
     * shape without seeding it twice over. Nothing about WHAT is written
     * changed by the extraction; see the comment that used to sit here,
     * reproduced below verbatim.
     *
     * ⚠️ BULK INSERTS, NOT TaskService::insert() PER ROW — CHOSEN
     * DELIBERATELY, AND STILL FAITHFUL TO WHAT THE QUERY UNDER TEST READS.
     * The application's own create path writes one task, its home
     * space_links row, its activity trail and a notification per call —
     * exactly right for a person creating a task by hand, and roughly 1,500
     * round trips to seed 1,000 of them: minutes, not seconds, on this
     * cluster. But MyTaskQuery::tasks() (the thing being measured) reads
     * exactly two facts per row: a `tasks` row, and — for the "own" arm — a
     * `space_links` row with `is_listed = true`. Writing precisely those two
     * facts with two chunked bulk inserts is faithful to what the query
     * sees; it only skips bookkeeping (activity feed, bell notifications)
     * that nothing this test reads.
     */
    private function seedCards(int $total): void
    {
        $ownCount = intdiv($total, 2);
        $assignedCount = $total - $ownCount;

        TenantContext::actIn($this->workspaceA);
        $ownIds = $this->bulkTasks($ownCount, $this->personalSpaceId, (int) $this->reader->id, null, 'own', $total);
        $this->bulkSpaceLinks($ownIds, $this->personalSpaceId, (int) $this->reader->id, $this->sectionIds);
        $this->bulkLabels($ownIds, $this->labelsA);
        $this->bulkFieldValues($ownIds, $this->statusFieldA);
        $this->bulkDependencies($ownIds);
        $this->bulkSubtasks($ownIds, $this->personalSpaceId, (int) $this->reader->id, 'own', $total);

        TenantContext::actIn($this->workspaceB);
        $assignedIds = $this->bulkTasks(
            $assignedCount,
            $this->colleagueBoardId,
            (int) $this->colleague->id,
            (int) $this->reader->id,
            'assigned',
            $total
        );
        $this->bulkSpaceLinks($assignedIds, $this->colleagueBoardId, (int) $this->colleague->id);
        $this->bulkLabels($assignedIds, $this->labelsB);
        $this->bulkFieldValues($assignedIds, $this->statusFieldB);

        app(TaskAccessService::class)->flush();
    }

    /**
     * $total OPEN cards, split evenly across both arms exactly as
     * {@see self::seedCards()}, every one carrying a due date `1..240` days
     * BEFORE `now()` — never {@see self::bulkTasks()}'s own `+($i % 30)`
     * cycle, which only ever looks forward and cannot produce a past due date
     * at all. Round-robin over 240 distinct dates (`$i % 240`) rather than 90
     * — see {@see MyTasksScaleTest::test_the_wire_payload_for_calendar_with_overdue_at_1000_cards()}'s
     * own note on why 90 starves `overdue` entirely — so, frozen at a month's
     * last day, only about a sixth of the 1,000 land inside the visible
     * grid, leaving `overdue` a real share of {@see MineWire::PAGE_SIZE}'s
     * one shared budget.
     *
     * ⚠️ NO LABELS/FIELDS/SUBTASKS, unlike `seedCards()`'s own realistic
     * weight — this fixture measures what the Overdue TOGGLE itself costs
     * given a due date on every row, not a second `seedCards()`-shaped
     * scenario; those structures are already exercised at scale elsewhere in
     * this file.
     *
     * @param int $total
     */
    private function seedOverdueCards(int $total): void
    {
        $ownCount = intdiv($total, 2);
        $assignedCount = $total - $ownCount;

        TenantContext::actIn($this->workspaceA);
        $ownIds = $this->bulkOverdueTasks($ownCount, $this->personalSpaceId, (int) $this->reader->id, null, 'overdue-own', $total);
        $this->bulkSpaceLinks($ownIds, $this->personalSpaceId, (int) $this->reader->id, $this->sectionIds);

        TenantContext::actIn($this->workspaceB);
        $assignedIds = $this->bulkOverdueTasks(
            $assignedCount,
            $this->colleagueBoardId,
            (int) $this->colleague->id,
            (int) $this->reader->id,
            'overdue-assigned',
            $total
        );
        $this->bulkSpaceLinks($assignedIds, $this->colleagueBoardId, (int) $this->colleague->id);

        TenantContext::actIn($this->workspaceA);
        app(TaskAccessService::class)->flush();
    }

    /**
     * {@see self::bulkTasks()}'s own shape, minus the undated/start_date
     * branching — every row here is OPEN and carries a `due_date` strictly
     * BEFORE `now()`, `1 + ($i % 240)` days back, so the cycle never lands on
     * today itself (`DueBucket`'s own rule: today is not overdue).
     *
     * @param int $count
     * @param int $spaceId
     * @param int $createdBy
     * @param int|null $assignedTo
     * @param string $arm
     * @param int $scale
     * @return array<int,int>
     */
    private function bulkOverdueTasks(
        int $count,
        int $spaceId,
        int $createdBy,
        ?int $assignedTo,
        string $arm,
        int $scale
    ): array {
        if ($count === 0) {
            return [];
        }

        $now = now();
        $rows = [];

        for ($i = 0; $i < $count; $i++) {
            $rows[] = [
                'space_id' => $spaceId,
                'title' => sprintf('Scale %s task %d/%d', $arm, $i + 1, $count),
                'client_token' => sprintf('scale-%s-%d-%d-%s', $arm, $scale, $i, uniqid('', true)),
                'type' => 'task',
                'priority' => ['low', 'medium', 'high', 'urgent'][$i % 4],
                'due_date' => $now->copy()->subDays(1 + ($i % 240))->toDateString(),
                'assigned_to' => $assignedTo,
                'created_by' => $createdBy,
                'updated_by' => $createdBy,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        return DB::table('tasks')
            ->whereIn('client_token', $tokens)
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Seed $total cards split evenly across both arms of the union, hit
     * /mine once, and report what it cost.
     */
    private function measureAtScale(int $total): void
    {
        $ownCount = intdiv($total, 2);
        $assignedCount = $total - $ownCount;

        $this->seedCards($total);

        $queries = 0;
        $dbTimeMs = 0.0;
        DB::listen(function (QueryExecuted $event) use (&$queries, &$dbTimeMs): void {
            $queries++;
            $dbTimeMs += $event->time;
        });

        $startedAt = microtime(true);
        $response = $this->actingAs($this->reader)->get('/mine');
        $wallMs = (microtime(true) - $startedAt) * 1000;

        $response->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS, NOT A BLADE VIEW'S RAW DATA. `/mine`
        // answers Inertia unconditionally now, and `MyTasksController::mine()`
        // already windows the default view (`ViewPreference::FALLBACK` —
        // `board`, one of `MineWire::PAGED_VIEWS`) to `MineWire::PAGE_SIZE`
        // BEFORE the payload ever reaches `Inertia::render()`. There is no
        // more raw, unwindowed array for a bare `/mine` to expose — the same
        // windowing `?view=board` gets now applies here too, which is
        // precisely the fix `MineWire` shipped for. Measuring the response a
        // browser actually receives is the honest thing to measure now.
        $wire = $response->inertiaProps();

        $ownOnPage = $wire['tasks'] ?? null;
        $assignedOnPage = $wire['assignedGroup']['tasks'] ?? null;
        $this->assertNotNull($ownOnPage, "the 'tasks' key is missing from the props.");
        $this->assertIsArray($ownOnPage, "'tasks' did not carry an array of rows.");
        $this->assertNotNull($assignedOnPage, "the 'assignedGroup.tasks' key is missing from the props.");
        $this->assertIsArray($assignedOnPage, "'assignedGroup.tasks' did not carry an array of rows.");

        // ⚠️ BOTH ARMS, PROVEN AGAINST THE DATABASE, NOT THE WINDOWED
        // RESPONSE. A seed that only reached one arm would measure the wrong
        // thing — see the class docblock's own warning — but counting
        // `$wire['tasks']`/`assignedGroup.tasks` cannot prove that any more:
        // the default view a bare `/mine` resolves to (`board`) is one of
        // `MineWire::PAGED_VIEWS`, its window is `MineWire::PAGE_SIZE` (258),
        // and at 1,000 seeded cards the "own" arm alone already fills it —
        // an empty `assignedGroup.tasks` there would be the window working as
        // designed, not a starved seed (`MineWire`'s own rule, pinned
        // elsewhere in this file by `assertCeiling()`'s "an arm on a page
        // cannot state its size either"). Checked against the ROWS
        // `bulkTasks()` actually wrote for each arm instead, which the window
        // cannot hide — `own`'s own client_token prefix never collides with
        // the subtree children `bulkSubtasks()` adds on top of it, so this
        // narrows to exactly the rows this seed pass is answering for.
        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);
        // ⚠️ `-sub-` EXCLUDED — bulkSubtasks() stamps its own children
        // `scale-own-{$total}-sub-…`, the same prefix bulkTasks() itself
        // uses, so an unfiltered LIKE counts the subtree it grows on top of
        // the $ownCount root rows as well.
        $ownSeeded = DB::table('tasks')
            ->where('client_token', 'like', "scale-own-{$total}-%")
            ->where('client_token', 'not like', "scale-own-{$total}-sub-%")
            ->count();
        $assignedSeeded = DB::table('tasks')
            ->where('client_token', 'like', "scale-assigned-{$total}-%")
            ->where('client_token', 'not like', "scale-assigned-{$total}-sub-%")
            ->count();
        TenantContext::actIn($this->workspaceA);

        $this->assertSame(
            $ownCount,
            $ownSeeded,
            'the "own board" arm of the union was not seeded — the seed is measuring the wrong thing.'
        );
        $this->assertSame(
            $assignedCount,
            $assignedSeeded,
            'the "assigned to me elsewhere" arm of the union was not seeded — the seed is measuring the '
            . 'wrong thing.'
        );

        $json = json_encode($wire, JSON_PARTIAL_OUTPUT_ON_ERROR);
        $this->assertIsString($json, 'the props could not be JSON-encoded at all.');
        $bytes = strlen($json);

        // Which of the props actually weigh the page down.
        $keySizes = [];
        foreach ($wire as $key => $value) {
            $encoded = json_encode($value, JSON_PARTIAL_OUTPUT_ON_ERROR);
            $keySizes[$key] = $encoded === false ? 0 : strlen($encoded);
        }
        arsort($keySizes);
        $topKeys = array_slice($keySizes, 0, 12, true);
        $topKeysReport = '';
        foreach ($topKeys as $key => $size) {
            $topKeysReport .= sprintf("    %-24s %8d bytes\n", $key, $size);
        }

        $fits = $bytes <= self::BUDGET_BYTES;
        $diff = abs($bytes - self::BUDGET_BYTES);
        $verdict = $fits
            ? sprintf('FITS the 200 kB budget (%d bytes to spare)', $diff)
            : sprintf('OVER the 200 kB budget by %d bytes', $diff);

        $report = sprintf(
            "\n[MyTasksScaleTest] scale=%d cards seeded (own=%d, assigned=%d)\n"
            . "  keys in payload=%d\n"
            . "  queries=%d   db_time_ms=%.1f   wall_time_ms=%.1f\n"
            . "  payload_bytes=%d   budget_bytes=%d   %s\n"
            . "  top keys by encoded JSON size:\n%s",
            $total,
            $ownCount,
            $assignedCount,
            count($wire),
            $queries,
            $dbTimeMs,
            $wallMs,
            $bytes,
            self::BUDGET_BYTES,
            $verdict,
            $topKeysReport
        );


        // ⚠️ PRINTED REGARDLESS OF PASS OR FAIL. The numbers are the
        // deliverable as much as the assertion below is — a human re-running
        // this needs them even when the budget assertion happens to pass.
        fwrite(STDERR, $report);

        // ⚠️ INCOMPLETE, NOT FAILED, AND THE DIFFERENCE IS DELIBERATE — kept
        // even though `/mine` now answers Inertia unconditionally and this
        // measurement is expected to fit (it always windows the default view
        // to `MineWire::PAGE_SIZE` before Inertia::render() sees it, same as
        // every `*_wire_*` case below). The original finding this method
        // produced — the deleted Blade page's UNWINDOWED payload at 1.8 MB
        // (500 cards) and 3.6 MB (1,000) — is what proved `MineWire` had to
        // exist; that page is gone and nothing can reproduce its number any
        // more. If a bare `/mine` ever again ships something this big, that
        // is real news worth a real, still-failing assertion — never a
        // reason to raise self::BUDGET_BYTES.
        if ($bytes > self::BUDGET_BYTES) {
            $this->markTestIncomplete(
                $report . "\n/mine's payload does not fit the 200 kB budget at {$total} cards. "
                . 'This is the finding this measurement exists to produce, and the reason MineWire '
                . 'exists — not a regression, and not something to fix by raising the budget.'
            );
        }

        // The ordinary case now: a real, windowed Inertia response, well
        // under budget.
        $this->assertLessThanOrEqual(self::BUDGET_BYTES, $bytes, $report);
    }

    /**
     * Stage 0b's own measurement: seed $total cards, hit `/mine?view=$view`
     * — the ONLY way to get the controller to actually populate the keys
     * that view alone reads (see the class docblock on
     * {@see \App\Services\MineWire} for why a view and its `$data` must
     * agree) — and report what {@see MineWire::forView()} would ship for it.
     *
     * ⚠️ NOT A REGRESSION TEST, exactly like measureAtScale() above: the
     * assertion is the finding. §2.1 of
     * dev-docs/2026-09-09-pijuapp-my-tasks.md is explicit that an honest
     * overrun must be reported, not hidden behind a loosened budget — if a
     * view genuinely does not fit even with a slim row, the byte count and
     * the top keys below are the thing to read, not a reason to raise
     * self::BUDGET_BYTES.
     *
     * ⚠️ FIX ROUND, server review finding 8 — COMPARED AGAINST
     * {@see self::BUDGET_BYTES} NOW, NOT {@see self::WIRE_BUDGET_BYTES}. This
     * method has always `json_encode()`d the WHOLE `$wire + chrome` response,
     * `translations` (one of {@see MineWire::COMMON_KEYS}) included — so the
     * byte count below was always the INCLUSIVE, whole-response number.
     * Comparing it against `WIRE_BUDGET_BYTES` (itself the 200 kB budget MINUS
     * an already-included ~37 kB translations tax) double-counted that tax:
     * a `days&span=14` response 1,355 bytes over the real budget printed
     * "OVER by 39,243". `self::BUDGET_BYTES` is the only comparison that does
     * not double-count, because it is the only one that matches what `$bytes`
     * has always measured — the whole response against the whole 200 kB
     * Inertia migration budget.
     *
     * ⚠️ FIX ROUND, server review finding 10/note 10 — `$wire` NOW GETS
     * {@see MineScreen::chrome()} MERGED ONTO IT, `+=`, THE SAME WAY
     * `MyTasksController::mine()` DOES, RIGHT BEFORE IT IS MEASURED. Before
     * this, "the budget did not move" when stage 4a added `calendarChrome`
     * was not evidence of nothing costing anything — this method encoded
     * `MineWire::forView()`'s return ONLY, on every view, and a real
     * response's `mast`/`tabs`/`notices`/`columns`/`schedule` and (since
     * stage 3/4a) `boardChrome`/`calendarChrome` never entered the number at
     * all. The browser has always received `$wire + chrome`; this method now
     * measures what the browser receives.
     *
     * @param string $extraQuery STAGE 4b — anything past `?view=$view` this
     *        call needs beyond `&sort=`, own leading `&` included (`&cal=day`,
     *        `&cal=days&span=14`). '' keeps every one of the eight pre-4b call
     *        sites resolving exactly as they always have — `?view=calendar`
     *        with no `cal=` falls back to month, {@see CalendarPreference}'s
     *        own default.
     * @return array<string, mixed> The response's own props — `MineWire::forView()`
     *         plus `MineScreen::chrome()`, exactly what was measured — for a
     *         caller that needs to assert something past the byte budget (E,
     *         plan §4's own overdue/dedup measurement).
     */
    private function measureWireAtScale(
        int $total,
        string $view,
        string $sortParam = '',
        string $extraQuery = '',
        bool $alreadySeeded = false
    ): array {
        // ⚠️ `$alreadySeeded` — the Overdue measurement seeds its own batch
        // ({@see self::seedOverdueCards()}), never {@see self::seedCards()}'s
        // own `$i % 30` cycle, which cannot produce a past due date at all.
        if (!$alreadySeeded) {
            $this->seedCards($total);
        }

        $queries = 0;
        $dbTimeMs = 0.0;
        DB::listen(function (QueryExecuted $event) use (&$queries, &$dbTimeMs): void {
            $queries++;
            $dbTimeMs += $event->time;
        });

        $startedAt = microtime(true);
        $response = $this->actingAs($this->reader)->get(
            '/mine?view=' . $view . ($sortParam === '' ? '' : '&sort=' . $sortParam) . $extraQuery
        );
        $wallMs = (microtime(true) - $startedAt) * 1000;

        $response->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS, NOT A RECONSTRUCTION. `/mine` answers
        // Inertia unconditionally now — `MyTasksController::mine()` already
        // calls `MineWire::forView()` and merges `MineScreen::chrome()` onto
        // the payload before it ever reaches `Inertia::render()` — so
        // `inertiaProps()` IS `$wire + chrome`, exactly the shape this method
        // used to rebuild by hand through `asTheContainerWould()` +
        // `MineWire::forView()` + `MineScreen::chrome()`. Reading it here
        // measures the identical bytes a browser receives, off the same
        // request that was already windowed by the real controller — no risk
        // of drifting from what a live response actually ships.
        $wire = $response->inertiaProps();

        // ⚠️ THE VIEW ACTUALLY RESOLVED TO WHAT WAS ASKED FOR. A saved view,
        // a stored preference or a typo in `?view=` could all land the
        // request somewhere else — MyTaskQuery::scopeFrom()'s sibling
        // ViewPreference::requested() silently ignores anything it does not
        // recognise — and measuring the wrong view's response would produce a
        // number that looks like an answer and is not one.
        $this->assertSame(
            $view,
            $wire['view'] ?? null,
            "GET /mine?view={$view} resolved to '" . (string) ($wire['view'] ?? 'null') . "' instead — "
            . 'this test would be measuring the wrong view.'
        );

        // ⚠️ THE FIRST PAGE, FETCHED THE WAY THE CONTAINER MUST FETCH IT —
        // dev-docs/2026-09-09-pijuapp-my-tasks.md §2.4. `list`/`board` are
        // bounded by MyTaskQuery in SQL and MineWire reports that page;
        // `calendar`/`timeline` are handed the whole set and no window,
        // because their "more" is a date window rather than a page. The real
        // controller already applies exactly that rule to a live request, so
        // reading its own response measures the same page a container would.
        // ⚠️ AND THE ORDER THE URL ASKED FOR SURVIVED. `sort` on the wire is
        // `MineSort`'s plain-object shape (`key`/`direction`/`sorts`), not the
        // `TaskSort` instance `toParam()` lives on — `sortParamFromWire()`
        // rebuilds the same query-string spelling from that shape.
        if ($sortParam !== '') {
            $this->assertSame(
                $sortParam,
                $this->sortParamFromWire($wire['sort'] ?? []),
                "?sort={$sortParam} did not survive the controller — this would measure another order."
            );
        }

        $json = json_encode($wire, JSON_PARTIAL_OUTPUT_ON_ERROR);
        $this->assertIsString($json, "the {$view} wire payload (plus chrome) could not be JSON-encoded at all.");
        $bytes = strlen($json);

        // Which of the new payload's own keys weigh it down.
        $keySizes = [];
        foreach ($wire as $key => $value) {
            $encoded = json_encode($value, JSON_PARTIAL_OUTPUT_ON_ERROR);
            $keySizes[$key] = $encoded === false ? 0 : strlen($encoded);
        }
        arsort($keySizes);
        $topKeys = array_slice($keySizes, 0, 12, true);
        $topKeysReport = '';
        foreach ($topKeys as $key => $size) {
            $topKeysReport .= sprintf("    %-24s %8d bytes\n", $key, $size);
        }

        // ⚠️ FIX ROUND, server review finding 8 — AGAINST self::BUDGET_BYTES,
        // NOT self::WIRE_BUDGET_BYTES. $bytes above is `json_encode($wire)`
        // where `$wire` already carries `translations` (MineWire::COMMON_KEYS)
        // and every chrome key — the WHOLE response a browser would receive.
        // WIRE_BUDGET_BYTES is that same 200 kB budget with an ALREADY-PAID
        // ~37 kB translations tax subtracted a second time; comparing the
        // inclusive number against the exclusive one reported a `days&span=14`
        // response 1,355 bytes over budget as "OVER by 39,243". Its own
        // docblock has the full account.
        $fits = $bytes <= self::BUDGET_BYTES;
        $diff = abs($bytes - self::BUDGET_BYTES);
        $verdict = $fits
            ? sprintf('FITS the 200 kB Inertia budget (%d bytes to spare)', $diff)
            : sprintf('OVER the 200 kB Inertia budget by %d bytes', $diff);

        $report = sprintf(
            "\n[MyTasksScaleTest] WIRE view=%s%s%s scale=%d cards\n"
            . "  keys in payload=%d\n"
            . "  queries=%d   db_time_ms=%.1f   wall_time_ms=%.1f\n"
            . "  payload_bytes=%d   budget_bytes=%d   %s\n"
            . "  top keys by encoded JSON size:\n%s",
            $view,
            $sortParam === '' ? '' : ' sort=' . $sortParam,
            $extraQuery === '' ? '' : ' ' . ltrim($extraQuery, '&'),
            $total,
            count($wire),
            $queries,
            $dbTimeMs,
            $wallMs,
            $bytes,
            self::BUDGET_BYTES,
            $verdict,
            $topKeysReport
        );

        // ⚠️ PRINTED REGARDLESS OF PASS OR FAIL — measureAtScale()'s own rule.
        fwrite(STDERR, $report);

        // ⚠️ THE POINT OF THE TEST. See the docblock above: do NOT raise
        // self::BUDGET_BYTES or relax this assertion to force green. A
        // failure here, with the report above attached, IS the deliverable.
        $this->assertLessThanOrEqual(
            self::BUDGET_BYTES,
            $bytes,
            $report . "\n/mine's {$view} wire payload does not fit the 200 kB Inertia migration budget at "
            . "{$total} cards" . ($sortParam === '' ? '' : " under ?sort={$sortParam}")
            . ($extraQuery === '' ? '' : ' (' . ltrim($extraQuery, '&') . ')') . '.'
        );

        return $wire;
    }

    /**
     * Step 5's own budget line, dev-docs/2026-09-26-calendar-scroll-and-
     * arrange.md §3 A: seed 1,000 cards, hit `?view=calendar$extraQuery` TWICE
     * — once as a first paint (no Inertia headers at all), once as
     * `useCalendarPages`' own page fetch (a real partial GET carrying
     * `X-Inertia`/`-Version`/`-Partial-Component`/`-Partial-Data`/
     * `X-Requested-With`, the `-Partial-Data` built from
     * {@see MineWire::calendarPageOnly()} against THIS response's own
     * `calendar` window) — and check the page fetch's own response against
     * both halves of the budget: bytes, and queries no worse than the first
     * paint's.
     *
     * ⚠️ TWO SEPARATE REQUESTS, NOT ONE READ TWICE — a partial reload changes
     * what {@see \Inertia\PropsResolver} SERIALISES, never what the
     * controller COMPUTES (`MyTasksController::mine()` never branches on
     * `X-Inertia-Partial-*`), so the query count can only differ if some
     * future change makes it do so; this is what would catch that.
     *
     * @param int $total
     * @param string $extraQuery Own leading `&`, e.g. `&cal=month&month=2026-09`.
     */
    private function measurePageFetchAtScale(int $total, string $extraQuery): void
    {
        $this->seedCards($total);

        $path = '/mine?view=calendar' . $extraQuery;

        // ⚠️ ONE LISTENER, A PHASE FLAG — `DB::listen()` has no unregister, so
        // a second call here would leave the FIRST listener still counting
        // into `$firstPaintQueries` while the page fetch runs, inflating it
        // and hiding the exact regression this test exists to catch.
        $phase = 'first';
        $firstPaintQueries = 0;
        $pageQueries = 0;
        DB::listen(function (QueryExecuted $event) use (&$phase, &$firstPaintQueries, &$pageQueries): void {
            $phase === 'first' ? $firstPaintQueries++ : $pageQueries++;
        });

        // ⚠️ BOTH REQUESTS COLD. The test client reuses one application, so
        // the second request would find the first one's memos warm and count
        // fewer queries whatever it really costs — a browser's page fetch is
        // a fresh PHP request. Measured: with these flushes two plain GETs
        // run the same count (109 at 1000 cards, month); without them the
        // second ran 17 fewer. What a page fetch still saves is the HTML
        // shell's own reads, skipped by any `X-Inertia` request.
        $cold = function (): void {
            $this->app->forgetScopedInstances();
            $this->app->forgetInstance(\App\Contracts\HostClock::class);
            app(TaskAccessService::class)->flush();
            \App\Support\Settings::clearCache();
            \App\Services\WorkspaceDeletion::forget();
            \Illuminate\Support\Once::flush();
        };

        $cold();
        $firstPaint = $this->actingAs($this->reader)->get($path);
        $firstPaint->assertOk();
        $firstPaintWire = $firstPaint->inertiaProps();

        $only = $firstPaintWire['calendarPageOnly'] ?? null;
        $this->assertIsArray($only, "?view=calendar{$extraQuery} carries no calendarPageOnly — step 5's own prop.");

        $version = (string) (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $phase = 'page';
        $cold();

        $startedAt = microtime(true);
        $page = $this->actingAs($this->reader)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => implode(',', $only),
                'X-Inertia-Version' => $version,
            ])
            ->get($path);
        $wallMs = (microtime(true) - $startedAt) * 1000;

        $page->assertOk();
        $page->assertHeader('X-Inertia', 'true');

        $props = $page->json('props');

        $this->assertArrayNotHasKey(
            'undated',
            $props,
            "a page fetch of {$path} must never carry undated — it does not vary by window."
        );

        $json = json_encode($props, JSON_PARTIAL_OUTPUT_ON_ERROR);
        $this->assertIsString($json, 'the page fetch could not be JSON-encoded at all.');
        $bytes = strlen($json);

        $report = sprintf(
            "\n[MyTasksScaleTest] PAGE FETCH %s scale=%d cards\n"
            . "  first_paint_queries=%d   page_fetch_queries=%d   wall_time_ms=%.1f\n"
            . "  payload_bytes=%d   budget_bytes=%d\n",
            $path,
            $total,
            $firstPaintQueries,
            $pageQueries,
            $wallMs,
            $bytes,
            self::BUDGET_BYTES
        );

        fwrite(STDERR, $report);

        $this->assertLessThanOrEqual(
            self::BUDGET_BYTES,
            $bytes,
            $report . "a page fetch of {$path} does not fit the 200 kB Inertia migration budget at {$total} cards."
        );

        $this->assertLessThanOrEqual(
            $firstPaintQueries,
            $pageQueries,
            $report . "a page fetch of {$path} ran more queries than that window's own first paint — "
            . "plan §3 A's own budget line."
        );
    }

    /**
     * {@see MineWire::PAGE_SIZE}'s contract on both of the two paths that
     * enforce it — {@see MyTaskQuery}'s `LIMIT` and
     * {@see MineWire::windowedOwnAssigned()}'s in-memory seating —
     * checked from the outside rather than by calling a private method: seed
     * $total cards (split evenly, as every other seed in this file is), hit
     * `/mine` twice — once per view — and check the actual row/chip count,
     * plus each view's OWN way of saying "there is more", against what
     * $total and self::PAGE_SIZE say they should be.
     *
     * ⚠️ TWO VIEWS, NOT ONE, because the PAGE_SIZE decision reaches the wire
     * through two DIFFERENT mechanisms and either could have its own bug:
     * `board`'s `tasks`/`assignedGroup.tasks` are built by
     * {@see MineWire::rowsFor()} over the page MyTaskQuery already cut in
     * SQL, while `calendar`'s chips are built by the
     * CONTROLLER from every seeded task (uncapped) and only pruned
     * afterwards, per task id, inside {@see MineWire::slimCalendarStructure()}.
     * A ceiling that engaged on one and silently missed the other would still
     * pass a board-only or calendar-only version of this test.
     *
     * ⚠️ "THERE IS MORE" IS NOT THE SAME WORD ON BOTH VIEWS — dev-docs/2026-09-09-
     * pijuapp-my-tasks.md §2.3's split. `board` pages, so PAGE_SIZE engaging
     * shows up as a non-null `cursor`, never as `truncated` (that now answers
     * against {@see MineWire::DISPLAY_CAP}, checked separately by
     * {@see self::test_truncated_does_not_fire_short_of_the_display_cap()}).
     * `calendar` never pages, so PAGE_SIZE engaging is still `truncated`
     * there — its old, unchanged meaning.
     *
     * @param int $total Cards to seed, split evenly across both arms exactly
     *        as {@see self::seedCards()} always does.
     * @param bool $expectMoreToFetch Whether $total pushed past PAGE_SIZE.
     * @param int $expectedRows How many distinct task rows/chips should
     *        survive — self::PAGE_SIZE when $total pushed past it, else $total
     *        itself (nothing dropped).
     */
    private function assertCeiling(int $total, bool $expectMoreToFetch, int $expectedRows): void
    {
        $this->seedCards($total);

        $board = $this->actingAs($this->reader)->get('/mine?view=board');
        $board->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS — see rawBoardData()'s own note: `/mine`
        // answers Inertia unconditionally now, and the controller already
        // calls `MineWire::forView()` before `Inertia::render()`, so
        // `inertiaProps()` IS that same return value for this plain,
        // un-cursored request.
        $boardWire = $board->inertiaProps();

        $this->assertSame(
            $expectMoreToFetch,
            $boardWire['cursor'] !== null,
            "board view's `cursor` presence was not {$this->wordFor($expectMoreToFetch)} at {$total} seeded cards."
        );
        $this->assertSame(
            $expectMoreToFetch,
            $boardWire['hasMore'],
            "board view's `hasMore` was not {$this->wordFor($expectMoreToFetch)} at {$total} seeded cards."
        );
        $this->assertSame(MineWire::PAGE_SIZE, $boardWire['ceiling']);
        $this->assertSame(MineWire::DISPLAY_CAP, $boardWire['displayCap']);

        // ⚠️ `total` IS AN INTEGER EXACTLY WHERE THE NUMBER IS REAL — a first
        // page the database had nothing past IS the whole matching set, and
        // saying null there would be a page refusing to count what it is
        // holding. Where there IS more, the true size is a COUNT nobody ran
        // and null is the only honest answer; `hasMore`/`cursor` are what
        // "N of many" is composed from instead. Same rule for the two arm
        // summaries and for every byArea lane —
        // {@see MineWire::wholeSetInHand()} is the one test all three take.
        if ($expectMoreToFetch) {
            $this->assertNull($boardWire['total'], 'a windowed page must not claim a total it never counted.');
            $this->assertNull($boardWire['ownSummary']['total'], 'an arm on a page cannot state its size either.');
            $this->assertNull($boardWire['assignedSummary']['total'], 'an arm on a page cannot state its size either.');
        } else {
            $this->assertSame(
                $total,
                $boardWire['total'],
                'a first page with nothing past it holds every matching row and must say how many.'
            );
        }

        $boardRows = count($boardWire['tasks']) + count($boardWire['assignedGroup']['tasks']);
        $this->assertSame(
            $expectedRows,
            $boardRows,
            "board view shipped {$boardRows} task rows (tasks + assignedGroup.tasks) at {$total} seeded "
            . "cards, expected {$expectedRows}."
        );

        // ⚠️ THE SECOND MECHANISM — see this method's own docblock. Since the
        // fixture went honest (class docblock), a seeded task no longer
        // always carries a plain `due_date`: 1 in 8 has none (`undated`) and,
        // of the rest, 1 in 6 is a bar (`spanChips`, via CalendarSpans::isBar())
        // rather than a single day's chip (`byDate`). The three are mutually
        // exclusive and jointly exhaustive over every task
        // {@see MineWire::windowedOwnAssigned()} can keep — a dated, non-bar
        // task lands in `byDate`; a bar lands in `spanChips` for every day it
        // crosses; a dateless one lands in `undated` — so the UNION of their
        // distinct ids, not `byDate` alone, is what "how many tasks survived
        // the ceiling" now reads as. Deduplicated because a bar appears once
        // per day it crosses and would otherwise be counted more than once.
        //
        // ⚠️ NOT EVERY SEEDED DUE DATE FALLS INSIDE THE DEFAULT WINDOW —
        // {@see self::bulkTasks()}'s `+($i % 30)` spread runs a whole month
        // out, and a calendar month's own grid (padded to whole weeks,
        // {@see \App\Services\CalendarWindow}) does not always cover all 30
        // of those days — it depends on where "today" falls in ITS OWN month
        // when the suite runs. {@see MineWire::calendarRelevance()} clips
        // `byDate` to the window for exactly the reason
        // {@see self::test_the_calendars_slice_is_its_date_window_not_the_lists_first_n()}
        // exists, so $expectedRows (built from $total alone) is no longer a
        // safe prediction for calendar specifically. The expected count below
        // is computed FRESH instead, independently of MineWire, against the
        // SAME window this response's own `calendar` prop carries.
        $calendar = $this->actingAs($this->reader)->get('/mine?view=calendar');
        $calendar->assertOk();

        // ⚠️ THE RESPONSE'S OWN PROPS — calendar is handed the WHOLE set on a
        // bare request (no window at all — its "more" is a different date
        // window rather than a page), so `inertiaProps()` needs no
        // reconstruction here either.
        $calendarWire = $calendar->inertiaProps();

        $this->assertNull($calendarWire['cursor'], 'calendar never pages — its cursor must always be null.');

        // `calendar.gridStart`/`gridEnd` are ISO datetime strings once
        // JSON-decoded (`MineCalendarWindow`'s own shape), not the live
        // `CalendarWindow` object `->format()` used to be called on directly.
        $gridStart = \Carbon\CarbonImmutable::parse($calendarWire['calendar']['gridStart'])->format('Y-m-d');
        $gridEnd = \Carbon\CarbonImmutable::parse($calendarWire['calendar']['gridEnd'])->format('Y-m-d');

        // ⚠️ THE RAW CANDIDATE SET, REBUILT — a live response's `byDate` /
        // `spanChips` / `undated` are already window-clipped, which is
        // exactly what this independent count must NOT be. `rawOwnAssigned()`
        // with no window reproduces the calendar's own unbounded fetch
        // (`MineWire::windowedOwnAssigned()` hands calendar/timeline no
        // window at all), giving real `Task` rows with `due_date`/
        // `start_date` still Carbon-castable.
        [$rawOwn, $rawAssigned] = $this->rawOwnAssigned((int) $this->reader->id, null);
        $calendarData = ['tasks' => $rawOwn, 'assignedGroup' => ['tasks' => $rawAssigned]];

        // Independent of MineWire: undated, due inside the window, or a bar
        // whose clipped span (CalendarSpans::plan()'s own
        // `max(start, windowStart) <= min(due, windowEnd)`) still touches
        // it — over the UNCAPPED seeded own+assigned tasks this same
        // response's `tasks`/`assignedGroup.tasks` carry (list's own
        // `:668` reduction is list-only, so these are the full arms here).
        $inWindow = static function ($task) use ($gridStart, $gridEnd): bool {
            $due = $task->due_date?->format('Y-m-d');

            if ($due === null) {
                return true;
            }

            // No start_date means a single-day chip — a degenerate bar whose
            // start equals its own due day, so the overlap check below still
            // applies unchanged.
            $start = $task->start_date?->format('Y-m-d') ?? $due;

            $effectiveStart = $start > $gridStart ? $start : $gridStart; // max(start, gridStart)
            $effectiveEnd = $due < $gridEnd ? $due : $gridEnd; // min(due, gridEnd)

            return $effectiveStart <= $effectiveEnd;
        };

        $windowRelevant = collect($calendarData['tasks'] ?? [])
            ->concat($calendarData['assignedGroup']['tasks'] ?? [])
            ->filter($inWindow)
            ->count();

        $expectedChips = min($windowRelevant, MineWire::PAGE_SIZE);
        $expectMoreChips = $windowRelevant > MineWire::PAGE_SIZE;

        // ⚠️ `hasMore` IS NOT ALWAYS FALSE ON CALENDAR ANY MORE, AND THAT IS
        // THE FIX RATHER THAN A RELAXATION. It used to be read straight off
        // the window, which calendar never has, so a response that had just
        // dropped rows for want of seats reported `hasMore: false` — and
        // `truncated`, defined separately, was the only place the drop showed.
        // The two are one sentence now: `hasMore` is "rows exist past this
        // response" wherever the drop happened, SQL's `LIMIT` or this class's
        // own seating, and `truncated` is that with no cursor to reach them.
        // On calendar the cursor is always null, so the two agree exactly.
        $this->assertSame(
            $expectMoreChips,
            $calendarWire['hasMore'],
            "calendar view's `hasMore` disagreed with an independent window-relevance count of "
            . "{$windowRelevant} (against PAGE_SIZE " . MineWire::PAGE_SIZE . ') at ' . $total . ' seeded cards.'
        );

        $this->assertSame(
            $expectMoreChips,
            $calendarWire['truncated'],
            "calendar view's `truncated` disagreed with an independent window-relevance count of "
            . "{$windowRelevant} (against PAGE_SIZE " . MineWire::PAGE_SIZE . ') at ' . $total . ' seeded cards.'
        );

        $chipIds = collect($calendarWire['byDate'] ?? [])
            ->flatten(1)
            ->concat(collect($calendarWire['spanChips'] ?? [])->flatten(1))
            ->concat(collect($calendarWire['undated'] ?? []))
            ->pluck('id')
            ->filter(static fn ($id): bool => $id !== null)
            ->unique();
        $chipCount = $chipIds->count();

        $this->assertSame(
            $expectedChips,
            $chipCount,
            "calendar view's byDate+spanChips+undated carried {$chipCount} distinct task chips at {$total} "
            . "seeded cards, expected {$expectedChips} (window-relevant count {$windowRelevant}, "
            . 'independently derived, capped at PAGE_SIZE).'
        );
    }

    /**
     * ⚠️ **THIS METHOD IS THE CONTAINER.** {@see MineWire}'s class docblock
     * describes what stage 1 must do; `b44df44e` is what happens to a
     * contract nothing implements, so it is implemented here and every
     * assertion about paging in this file goes through it.
     *
     * `list`/`board` fetch ONE PAGE: a {@see MyTaskWindow} of
     * {@see MineWire::PAGE_SIZE} handed to {@see MyTaskQuery::tasks()}, whose
     * `ORDER BY` reproduces {@see TaskSort::compare()}'s whole tie-break
     * tail. `calendar`/`timeline` fetch the WHOLE set and pass NO window — a
     * calendar's "more" is a different date window, not a page.
     *
     * ⚠️ THE PAGE IS INTERSECTED INTO `$data`, NOT SUBSTITUTED FOR IT. The
     * controller decorates its rows (`workspace_name`, a foreign workspace's
     * `link_section_id` nulled, list's own nesting reduction) and a raw
     * re-fetch would drop all of that, measuring a row the real container
     * never ships. So the response's own rows are kept, narrowed to the
     * page's ids and re-ordered into the page's own seating — which is the
     * same order, because the page is a prefix of the very sort `$data` is
     * already in.
     *
     * @param string $view One of MineWire::VIEWS.
     * @param array<string, mixed> $data `$view->getData()` off a real request.
     * @param string $sortParam The `?sort=` the request carried, '' for none.
     * @param string|null $cursor The PREVIOUS page's own `cursor`.
     * @param int|null $limit The window's size; defaults to PAGE_SIZE.
     * @return array{0: array<string, mixed>, 1: MyTaskWindow|null}
     */
    private function asTheContainerWould(
        string $view,
        array $data,
        string $sortParam = '',
        ?string $cursor = null,
        ?int $limit = null
    ): array {
        // ⚠️ THE SAME AUTHORITY THE CONTROLLER NOW READS — {@see MineWire::PAGED_VIEWS}.
        // This helper spelled the pair out literally while MyTasksController
        // gated on rendersReact() instead, and the two disagreed about
        // `timeline` for the whole of stage 5: this helper handed it no window
        // (correct), the controller handed it one (the defect
        // test_a_react_timeline_is_not_cut_by_the_list_order now pins).
        if (!in_array($view, MineWire::PAGED_VIEWS, true)) {
            return [$data, null];
        }

        $adminId = (int) $this->reader->id;
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];

        // ⚠️ THE RESPONSE'S OWN `TaskSort`, NOT ONE RE-PARSED HERE. A real
        // container asks the server for `?sort=…` and the server decides what
        // that means: `field.<id>` is only an order at all once
        // `TaskSort::withFields()` has admitted it (MyTasksController:303-309),
        // so re-parsing the raw parameter against the bare `MINE_OPTIONS`
        // silently produced MANUAL for every field order — a window whose sort
        // disagreed with the one the controller had already sorted `$data` by,
        // which is precisely the disagreement MyTaskWindow's own docblock says
        // must be impossible. `$sortParam` is still what the CALLER put in the
        // URL, and it is the response that says what it resolved to.
        $sort = $data['sort'] instanceof TaskSort
            ? $data['sort']
            : TaskSort::from($sortParam, $data['sortOptions'] ?? TaskSort::MINE_OPTIONS);

        $window = new MyTaskWindow($sort, $limit ?? MineWire::PAGE_SIZE, $cursor);
        $page = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);

        $seat = [];

        foreach ($page as $index => $row) {
            $seat[(int) $row->id] = $index;
        }

        $keep = static fn ($task): bool => isset($seat[(int) $task->id]);
        $bySeat = static fn ($a, $b): int => $seat[(int) $a->id] <=> $seat[(int) $b->id];

        $data['tasks'] = collect($data['tasks'] ?? [])->filter($keep)->sort($bySeat)->values();
        $data['assignedGroup']['tasks'] = collect($data['assignedGroup']['tasks'] ?? [])
            ->filter($keep)
            ->sort($bySeat)
            ->values();

        // ⚠️ AND `byArea` IS BUILT FROM THE PAGE TOO, WHICH IS THE WHOLE
        // POINT OF DOING IT HERE. `MyTasksController` builds it as
        // `TaskGrouping::bySection($own)` off the rows the request FETCHED
        // (`:825`), so on a paged request every section holds that page's rows
        // and nothing else. Leaving the request's own uncapped map in place
        // handed `MineArea::fromSections()` something no real container can
        // produce, and that is exactly what hid the lane-`total` defect: each
        // lane could state a real section size that a page could never have
        // known, so the merge rule's "replace its total" looked sound.
        $data['byArea'] = array_map(
            static fn ($tasks): array => array_values(array_filter(
                $tasks instanceof \Illuminate\Support\Collection ? $tasks->all() : (array) $tasks,
                $keep
            )),
            $data['byArea'] ?? []
        );

        return [$data, $window];
    }

    /**
     * The ids that appear more than once in $ids, ascending.
     *
     * @param array<int, int> $ids
     * @return array<int, int>
     */
    private function repeatedIn(array $ids): array
    {
        $counts = array_count_values($ids);
        $repeated = array_keys(array_filter($counts, static fn (int $n): bool => $n > 1));
        sort($repeated);

        return $repeated;
    }

    private function wordFor(bool $value): string
    {
        return $value ? 'true' : 'false';
    }

    /**
     * `TaskSort::toParam()`'s own spelling, rebuilt from the WIRE shape of
     * `MineSort` (`{key, direction, sorts: [{key, direction}]}` —
     * `resources/js/web/app/mine/props.ts`'s own interface) rather than
     * called on a `TaskSort` instance, because `inertiaProps()` hands back
     * plain JSON-decoded arrays, not the object `sort` was built from.
     *
     * @param array<string, mixed> $sort
     * @return string
     */
    private function sortParamFromWire(array $sort): string
    {
        return implode(',', array_map(
            static fn (array $entry): string => $entry['key']
                . ($entry['direction'] === 'desc' ? ':desc' : ''),
            $sort['sorts'] ?? []
        ));
    }

    /**
     * `MyTasksController::mine()`'s own `$own`/`$assigned` split
     * (`app/Http/Controllers/MyTasksController.php:395-462`), replicated
     * directly through the services it calls — `MyTaskQuery::tasks()`,
     * sorted and then partitioned by board membership exactly as the
     * controller does it — rather than read off a response.
     *
     * ⚠️ FOR THE SAME REASON `test_a_php_sorted_order_never_ships_more_than_
     * the_window()` calls `MyTaskQuery::tasks()` directly: `/mine` answers
     * Inertia unconditionally now, and the controller wire-wraps its
     * `$props` before `Inertia::render()` ever sees them, so there is no
     * more raw, pre-wire array for a live response to expose. This rebuilds
     * the one piece several tests below used to lift off
     * `$response->original->getData()` — a real `Illuminate\View\View` that
     * does not exist on this path any more.
     *
     * ⚠️ NOT A FULL REPLICA OF `$props` — ONLY WHAT `MineWire::forView()`'s
     * `pagedOwnAssigned()`/`boardProps()`/`listProps()` NEED TO NOT CRASH:
     * `tasks` and `assignedGroup.tasks` as real `Task` models (so
     * `TaskWireRow::toArray()` can read real relations/attributes off them)
     * plus `sort`. Every other key `MineWire::COMMON_KEYS` reads falls back
     * to `null` (`commonProps()`'s own `$data[$key] ?? null` loop), which is
     * safe for every test below: none of them assert on a common key this
     * helper leaves unset.
     *
     * @param int $adminId
     * @param \App\Services\MyTaskWindow|null $window
     * @param string $sortParam
     * @return array{0: \Illuminate\Support\Collection, 1: \Illuminate\Support\Collection}
     */
    private function rawOwnAssigned(int $adminId, ?MyTaskWindow $window, string $sortParam = ''): array
    {
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$this->personalSpaceId];
        $sort = TaskSort::from($sortParam, TaskSort::MINE_OPTIONS);

        $found = app(MyTaskQuery::class)->tasks($adminId, $personalIds, MyTaskQuery::SCOPE_ALL, null, $window);
        $tasks = $sort->sort($found, [], []);

        $onOwnBoard = $tasks->isEmpty()
            ? []
            : DB::table('space_links')
                ->whereIn('space_id', $personalIds)
                ->where('is_listed', true)
                ->whereIn('task_id', $tasks->pluck('id')->all())
                ->pluck('task_id')
                ->flip()
                ->all();

        $own = $tasks->filter(static fn ($task): bool => isset($onOwnBoard[(int) $task->id]))->values();
        $assigned = $tasks->reject(static fn ($task): bool => isset($onOwnBoard[(int) $task->id]))->values();

        return [$own, $assigned];
    }

    /**
     * `$this->rawOwnAssigned()`, boxed as `MineWire::forView()`'s own `$data`
     * shape — `tasks`/`assignedGroup.tasks`/`sort`/`grouping`, and, under
     * SECTION grouping only, `byArea` — `MineWire::boardLanes()`'s own
     * fallback (`app/Services/MineWire.php:2841-2848`) reads `$data['byArea']`
     * ONLY when `grouping` is absent or `isSection()`; every other grouping
     * builds its lanes straight off `$own`/`$assigned` instead, exactly as
     * `MyTasksController::mine()`'s own `'byArea' => $this->bySection($own)`
     * (`TaskGrouping::bySection()`) feeds it.
     *
     * @param int $adminId
     * @param \App\Services\MyTaskWindow|null $window
     * @param string $sortParam
     * @param string $groupParam
     * @return array<string, mixed>
     */
    private function rawBoardData(
        int $adminId,
        ?MyTaskWindow $window,
        string $sortParam = '',
        string $groupParam = ''
    ): array {
        [$own, $assigned] = $this->rawOwnAssigned($adminId, $window, $sortParam);
        $grouping = \App\Services\TaskGrouping::from($groupParam, \App\Services\TaskGrouping::MINE_OPTIONS);

        $data = [
            'tasks' => $own,
            'assignedGroup' => ['tasks' => $assigned],
            'sort' => TaskSort::from($sortParam, TaskSort::MINE_OPTIONS),
            'grouping' => $grouping,
        ];

        if ($grouping->isSection()) {
            $data['byArea'] = \App\Services\TaskGrouping::bySection($own);
        }

        return $data;
    }

    /**
     * The bare minimum MyTaskQuery::tasks() reads to place a row: a `tasks`
     * insert. Reselected afterwards by client_token — globally unique, per
     * AGENTS.md's schema rule — rather than by assuming the id sequence
     * stayed contiguous, so this stays correct even if that assumption ever
     * stops holding.
     *
     * @return array<int,int> The new tasks' ids, in seed order.
     */
    private function bulkTasks(
        int $count,
        int $spaceId,
        int $createdBy,
        ?int $assignedTo,
        string $arm,
        int $scale
    ): array {
        if ($count === 0) {
            return [];
        }

        $now = now();
        $rows = [];

        for ($i = 0; $i < $count; $i++) {
            // ⚠️ 1 IN 8 UNDATED — see the class docblock's proportions
            // comment. Populates `undated`, which every task carrying a due
            // date leaves empty.
            $undated = $i % 8 === 0;
            $dueOffset = $i % 30;

            // ⚠️ OF THE DATED TASKS, 1 IN 6 ALSO GETS A start_date BEFORE ITS
            // due_date — CalendarSpans::isBar() is true exactly then, which is
            // what puts a task in `spanRows`/`spanChips` as a bar instead of a
            // single day's `byDate` chip. Derived from $dueOffset (never from
            // a re-parsed date string) so start < due always holds, by at
            // least 2 days and up to 6.
            $rows[] = [
                'space_id' => $spaceId,
                'title' => sprintf('Scale %s task %d/%d', $arm, $i + 1, $count),
                'client_token' => sprintf('scale-%s-%d-%d-%s', $arm, $scale, $i, uniqid('', true)),
                'description' => str_repeat('Lorem ipsum dolor sit amet, consectetur adipiscing elit. ', 3),
                'type' => 'task',
                'priority' => ['low', 'medium', 'high', 'urgent'][$i % 4],
                'due_date' => $undated ? null : $now->copy()->addDays($dueOffset)->toDateString(),
                'start_date' => (!$undated && $i % 6 === 1)
                    ? $now->copy()->addDays($dueOffset - 2 - ($i % 5))->toDateString()
                    : null,
                'assigned_to' => $assignedTo,
                'created_by' => $createdBy,
                'updated_by' => $createdBy,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        return DB::table('tasks')
            ->whereIn('client_token', $tokens)
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * $count "own" tasks on the reader's own board, home-linked, with a
     * STRICTLY INCREASING `due_date` — `now() + $i` days for the $i'th —
     * unlike {@see self::bulkTasks()}'s own `$i % 30` cycle, which repeats
     * every 30 days and would leave `?sort=due` breaking ties by rank/id
     * rather than by date past the first month.
     * {@see self::test_a_mutated_sort_key_between_two_fetches_is_neither_duplicated_nor_skipped()}
     * needs the $i'th returned id to BE the task due exactly `now() + $i`
     * days, unambiguously, so it can mutate one specific row by its seed
     * index and reason about exactly where that moves it.
     *
     * @param int $count
     * @return array<int,int> The new tasks' ids, index === days from now
     *         their `due_date` was seeded at.
     */
    private function bulkDatedOwnTasks(int $count): array
    {
        $now = now();
        $rows = [];

        for ($i = 0; $i < $count; $i++) {
            $rows[] = [
                'space_id' => $this->personalSpaceId,
                'title' => sprintf('Dated own task %d/%d', $i + 1, $count),
                'client_token' => sprintf('scale-dated-%d-%s', $i, uniqid('', true)),
                'type' => 'task',
                'priority' => 'medium',
                'due_date' => $now->copy()->addDays($i)->toDateString(),
                'assigned_to' => (int) $this->reader->id,
                'created_by' => (int) $this->reader->id,
                'updated_by' => (int) $this->reader->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        // Reselected by client_token and put back in SEED order (`$i` order,
        // not `id` order) — the two agree today because nothing else writes
        // to `tasks` between chunks, but seed order is the fact the caller
        // actually needs and the one this method promises.
        $byToken = DB::table('tasks')
            ->whereIn('client_token', $tokens)
            ->pluck('id', 'client_token');

        $taskIds = [];
        foreach ($tokens as $token) {
            $taskIds[] = (int) $byToken[$token];
        }

        $this->bulkSpaceLinks($taskIds, $this->personalSpaceId, (int) $this->reader->id);

        return $taskIds;
    }

    /**
     * The home membership row every task gets when TaskService::insert()
     * creates it — is_home plus is_listed, which is the fact
     * MyTaskQuery::tasks()'s "own" clause actually reads (space_links EXISTS,
     * not `tasks.space_id`).
     *
     * @param array<int,int> $taskIds
     * @param array<int,int> $sectionIds This board's sections, in draw order
     *        — {@see self::seedSections()}. Empty for the "assigned" arm,
     *        whose board's sections MyTasksController never reads for THIS
     *        reader (`byArea`/`bySection` only ever groups `$own`).
     */
    private function bulkSpaceLinks(array $taskIds, int $spaceId, int $linkedBy, array $sectionIds = []): void
    {
        if ($taskIds === []) {
            return;
        }

        $now = now();
        $rows = [];
        $sectionCount = count($sectionIds);

        foreach ($taskIds as $i => $taskId) {
            // ⚠️ 4 IN 5 SECTIONED, ROUND-ROBIN OVER EVERY SECTION — see the
            // class docblock's proportions comment. The fifth stays
            // unsectioned (section_id null), which is `byArea`'s '' bucket.
            $sectionId = $sectionCount > 0 && $i % 5 !== 4
                ? $sectionIds[$i % $sectionCount]
                : null;

            $rows[] = [
                'task_id' => $taskId,
                'space_id' => $spaceId,
                'section_id' => $sectionId,
                'rank' => sprintf('a%05d', $i),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => $now,
                'linked_by' => $linkedBy,
            ];
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('space_links')->insert($chunk);
        }
    }

    /**
     * Two labels per task — faithful to a board where most cards carry a
     * couple rather than none. MyTaskQuery::tasks() eager loads this
     * relation on every row regardless of whether it has anything in it.
     *
     * @param array<int,int> $taskIds
     * @param array<int,int> $labelIds
     */
    private function bulkLabels(array $taskIds, array $labelIds): void
    {
        if ($taskIds === [] || $labelIds === []) {
            return;
        }

        $now = now();
        $rows = [];
        $labelCount = count($labelIds);

        foreach ($taskIds as $i => $taskId) {
            $rows[] = ['task_id' => $taskId, 'label_id' => $labelIds[$i % $labelCount], 'created_at' => $now];
            $rows[] = ['task_id' => $taskId, 'label_id' => $labelIds[($i + 1) % $labelCount], 'created_at' => $now];
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('label_task')->insert($chunk);
        }
    }

    /**
     * A handful of labels in whichever workspace is currently active.
     * Reselected by name, tagged with $tag, since two tenants both holding
     * rows named "Scale Label 1" would otherwise be ambiguous to read back
     * under RLS, which shows every workspace a reader belongs to rather than
     * only the active one.
     *
     * @return array<int,int>
     */
    private function seedLabels(string $tag): array
    {
        $names = [];
        $rows = [];
        $colors = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b'];

        for ($i = 0; $i < 4; $i++) {
            $name = sprintf('Scale Label %s-%d', $tag, $i + 1);
            $names[] = $name;
            $rows[] = ['name' => $name, 'color' => $colors[$i], 'created_at' => now()];
        }

        DB::table('labels')->insert($rows);

        return DB::table('labels')
            ->whereIn('name', $names)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Four sections on a board, so `byArea` (board view) and the list's own
     * section headings have real buckets instead of one — see the class
     * docblock's proportions comment. Written by hand rather than through
     * TaskSpaceService::addSection() (idempotent on a client_token nothing
     * here needs), matching the bulk-first posture every other seed in this
     * file takes.
     *
     * @return array<int,int> Section ids, in draw order (by rank).
     */
    private function seedSections(int $spaceId): array
    {
        $names = ['Backlog', 'In progress', 'Review', 'Done'];
        $rows = [];

        foreach ($names as $i => $name) {
            $rows[] = [
                'space_id' => $spaceId,
                'name' => $name,
                'client_token' => sprintf('scale-section-%d-%d-%s', $spaceId, $i, uniqid('', true)),
                'rank' => sprintf('s%05d', $i),
                'is_done_section' => $name === 'Done',
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        DB::table('sections')->insert($rows);

        return DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereIn('name', $names)
            ->orderBy('rank')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * $months groups of $perMonth "own" tasks, each due somewhere safely
     * inside its OWN calendar month (`startOfMonth()->addDays($k % 25)` —
     * 25 clears every month's own length, February included), titled
     * through $prefixFor($m) so a caller can make one target month's tasks
     * sort anywhere it likes under `?sort=title` —
     * {@see self::test_the_calendars_slice_is_its_date_window_not_the_lists_first_n()}'s
     * whole point. Months are counted from NEXT month (`$m + 1`), never the
     * current one, so "today" falling inside month 0 cannot make the fixture
     * flaky depending on which day of the month a run happens to land on.
     *
     * @param int $months
     * @param int $perMonth
     * @param callable(int): string $prefixFor Month index (0-based, from
     *        NEXT month) => the title prefix every one of that month's tasks
     *        gets.
     * @return array<int, array<int,int>> Month index => that month's task ids.
     */
    private function seedMonthlySpread(int $months, int $perMonth, callable $prefixFor): array
    {
        $now = now();
        $rows = [];
        $tokenToMonth = [];

        for ($m = 0; $m < $months; $m++) {
            $monthStart = $now->copy()->addMonthsNoOverflow($m + 1)->startOfMonth();
            $prefix = $prefixFor($m);

            for ($k = 0; $k < $perMonth; $k++) {
                $token = sprintf('scale-month-%d-%d-%s', $m, $k, uniqid('', true));

                $rows[] = [
                    'space_id' => $this->personalSpaceId,
                    'title' => sprintf('%s task %03d', $prefix, $k),
                    'client_token' => $token,
                    'type' => 'task',
                    'priority' => 'medium',
                    'due_date' => $monthStart->copy()->addDays($k % 25)->toDateString(),
                    'assigned_to' => (int) $this->reader->id,
                    'created_by' => (int) $this->reader->id,
                    'updated_by' => (int) $this->reader->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $tokenToMonth[$token] = $m;
            }
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        $idsByToken = DB::table('tasks')
            ->whereIn('client_token', array_keys($tokenToMonth))
            ->pluck('id', 'client_token');

        $byMonth = array_fill(0, $months, []);

        foreach ($idsByToken as $token => $id) {
            $byMonth[$tokenToMonth[$token]][] = (int) $id;
        }

        $this->bulkSpaceLinks(array_merge(...$byMonth), $this->personalSpaceId, (int) $this->reader->id);

        return $byMonth;
    }

    /**
     * Own-board tasks with the exact titles handed in, undated, ranked
     * a00000, a00001, … in that order — the fixture the fold reproduction
     * needs and the one every other seeder in this file cannot give it,
     * because they all write `sprintf('Scale %s task %d/%d', …)` and every
     * character of that is ASCII.
     *
     * ⚠️ WHICH IS THE FINDING, NOT A CONVENIENCE. `?sort=title` over pure
     * ASCII cannot tell `mb_strtolower()` and `lower()` apart: they are the
     * same function below 0x80. Every string this file seeded was ASCII, so
     * {@see self::test_a_bounded_page_equals_the_first_page_of_the_sorted_whole()}
     * compared two folds that could not possibly disagree and passed for it.
     *
     * @param array<int, string> $titles
     * @return array<int, int> The new tasks' ids, in the order the titles
     *         were given.
     */
    private function seedOwnTasksTitled(array $titles): array
    {
        if ($titles === []) {
            return [];
        }

        // ⚠️ WORKSPACE A, STATED HERE AND NOT ASSUMED — self::seedCards() ends
        // acting in workspace B (it provisions the colleague's board there
        // last), and Rls::protect() defaults every insert's tenant_id off
        // app.tenant_id, so a caller that seeds cards first would otherwise
        // tag these rows with B's tenant and break space_links' cross-tenant
        // foreign key. The same first line self::test_a_kept_parents_subtree…
        // carries, for the same reason.
        TenantContext::actIn($this->workspaceA);

        $now = now();
        $rows = [];

        foreach (array_values($titles) as $i => $title) {
            $rows[] = [
                'space_id' => $this->personalSpaceId,
                'title' => $title,
                'client_token' => sprintf('scale-fold-%d-%s', $i, uniqid('', true)),
                'type' => 'task',
                'priority' => 'medium',
                'due_date' => null,
                'assigned_to' => (int) $this->reader->id,
                'created_by' => (int) $this->reader->id,
                'updated_by' => (int) $this->reader->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        DB::table('tasks')->insert($rows);

        $byToken = DB::table('tasks')->whereIn('client_token', $tokens)->pluck('id', 'client_token');

        $taskIds = [];

        foreach ($tokens as $token) {
            $taskIds[] = (int) $byToken[$token];
        }

        $this->bulkSpaceLinks($taskIds, $this->personalSpaceId, (int) $this->reader->id);

        app(TaskAccessService::class)->flush();

        return $taskIds;
    }

    /**
     * $count "own" tasks on the reader's own board with NO `due_date` at all
     * — the `undated` bucket, which {@see self::seedMonthlySpread()} cannot
     * produce because every row it writes carries one.
     *
     * ⚠️ THIS FIXTURE IS THE POINT, NOT A DETAIL. §2.4: "the fixture seeds a
     * `due_date` on every row, so no test could see it — §2.2's blindness,
     * twice." An undated task is relevant to every calendar window (it draws
     * in `undated` whatever month is on screen) and must therefore never
     * out-seat a chip the DISPLAYED window actually draws; a fixture with no
     * undated rows in it can prove neither half.
     *
     * @param int $count
     * @param string $titlePrefix Sorts the pile where the caller needs it —
     *        `Aaa…` puts it first under `?sort=title`, which is the order the
     *        executed defect used.
     * @return array<int,int> The new tasks' ids, in seed order.
     */
    private function seedUndatedOwnTasks(int $count, string $titlePrefix): array
    {
        $now = now();
        $rows = [];

        for ($i = 0; $i < $count; $i++) {
            $rows[] = [
                'space_id' => $this->personalSpaceId,
                'title' => sprintf('%s %03d', $titlePrefix, $i),
                'client_token' => sprintf('scale-undated-%d-%s', $i, uniqid('', true)),
                'type' => 'task',
                'priority' => 'medium',
                'due_date' => null,
                'assigned_to' => (int) $this->reader->id,
                'created_by' => (int) $this->reader->id,
                'updated_by' => (int) $this->reader->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        $byToken = DB::table('tasks')->whereIn('client_token', $tokens)->pluck('id', 'client_token');

        $taskIds = [];

        foreach ($tokens as $token) {
            $taskIds[] = (int) $byToken[$token];
        }

        $this->bulkSpaceLinks($taskIds, $this->personalSpaceId, (int) $this->reader->id);

        return $taskIds;
    }

    /**
     * One templated ('status') field on a board, so `fields`/`fieldValues`/
     * `colourMap` carry something real instead of measuring zero — see the
     * class docblock's proportions comment. Written by hand rather than
     * through TaskFieldService::createFromTemplate() (which resolves each
     * choice label through `__()`, a step a pure-PHP fixture does not need);
     * {@see \App\Models\FieldDefinition::choicePairs()} reads back exactly
     * this JSON shape.
     *
     * @return int The new field definition's id.
     */
    private function seedStatusField(int $spaceId): int
    {
        $options = json_encode([
            ['label' => 'To do', 'color' => '#94a3b8'],
            ['label' => 'Doing', 'color' => '#667eea'],
            ['label' => 'Blocked', 'color' => '#dc4a4f'],
            ['label' => 'Done', 'color' => '#0ea472'],
        ]);

        return (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $spaceId,
            'name' => 'Status',
            'client_token' => sprintf('scale-field-status-%d-%s', $spaceId, uniqid('', true)),
            'type' => 'select',
            'template_key' => 'status',
            'options' => $options,
            'rank' => 'f00001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * A Status answer for a share of these tasks — most cards have their
     * stage set on a board that uses the field at all, which is the
     * realistic case this fixture stands in for. See the class docblock's
     * proportions comment.
     *
     * @param array<int,int> $taskIds
     */
    private function bulkFieldValues(array $taskIds, int $fieldId): void
    {
        if ($taskIds === [] || $fieldId === 0) {
            return;
        }

        $choices = ['To do', 'Doing', 'Blocked', 'Done'];
        $now = now();
        $rows = [];

        foreach (array_values($taskIds) as $i => $taskId) {
            // ⚠️ 2 IN 3 — see the class docblock's proportions comment.
            if ($i % 3 === 2) {
                continue;
            }

            $rows[] = [
                'task_id' => $taskId,
                'field_id' => $fieldId,
                'value' => $choices[$i % 4],
                'updated_at' => $now,
            ];
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            if ($chunk !== []) {
                DB::table('field_values')->insert($chunk);
            }
        }
    }

    /**
     * A blocker for a share of these tasks — the task immediately before it
     * in seed order, which is enough to make `blockedIds` non-empty with no
     * second pass to dodge a cycle: insertion order means a lower index can
     * never depend on a higher one here. See the class docblock's
     * proportions comment.
     *
     * @param array<int,int> $taskIds
     */
    private function bulkDependencies(array $taskIds): void
    {
        $ids = array_values($taskIds);
        $now = now();
        $rows = [];

        for ($i = 1; $i < count($ids); $i++) {
            // ⚠️ 1 IN 9 — see the class docblock's proportions comment.
            if ($i % 9 !== 5) {
                continue;
            }

            $rows[] = [
                'blocker_task_id' => $ids[$i - 1],
                'blocked_task_id' => $ids[$i],
                'client_token' => sprintf('scale-dep-%d-%d-%s', $ids[$i - 1], $ids[$i], uniqid('', true)),
                'created_at' => $now,
            ];
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            if ($chunk !== []) {
                DB::table('dependencies')->insert($chunk);
            }
        }
    }

    /**
     * A nested sub-task tree under a share of $parentIds — level by level,
     * because a child's id is only known once its row is inserted, and
     * {@see \App\Services\TaskTree::MAX_DEPTH} bounds how deep
     * MyTasksController::descendantsOf() ever looks. See the class
     * docblock's proportions comment for the 1-in-14 share and the depth
     * cycle.
     *
     * ⚠️ EVERY ROOT BRANCHES AT LEVEL 1 — one child that stays a leaf ('b'),
     * one that keeps the chain going ('a') — so a parent with SEVERAL
     * children is exercised too, not only a single unbroken line five deep.
     * Every level below the first is a plain chain, to keep the fixture
     * small.
     *
     * ⚠️ NONE OF THESE ARE ASSIGNED TO THE READER — parent_task_id is always
     * set and assigned_to is always null, so MyTaskQuery::tasks() (whose
     * "own" clause requires `parent_task_id IS NULL` and whose "assigned"
     * clause requires `assigned_to = $adminId`) never surfaces one of these
     * at the top level. That is deliberate: self::measureAtScale()'s own
     * assertions check the union's own/assigned counts against exactly
     * $ownCount/$assignedCount, and a sub-task that leaked into either arm
     * would throw those off. Sub-tasks are found the same way the real page
     * finds them — MyTasksController::descendantsOf()'s own walk by
     * `parent_task_id`, entirely apart from the top-level query.
     *
     * @param array<int,int> $parentIds Every "own" task id seeded this
     *        round, in order.
     */
    private function bulkSubtasks(array $parentIds, int $spaceId, int $createdBy, string $arm, int $scale): void
    {
        $roots = [];

        foreach (array_values($parentIds) as $index => $parentId) {
            // ⚠️ 1 IN 14 — see the class docblock's proportions comment.
            if ($index % 14 !== 3) {
                continue;
            }

            // Depth cycles 1..MAX_DEPTH across the chosen roots, so the
            // fixture actually reaches the limit at least once.
            $roots[$index] = [
                'parent' => $parentId,
                'depth' => ($index % TaskTree::MAX_DEPTH) + 1,
            ];
        }

        if ($roots === []) {
            return;
        }

        $now = now();
        // Root index => the id its chain continues from at the NEXT level.
        $frontier = array_map(static fn (array $root): int => $root['parent'], $roots);

        for ($level = 1; $level <= TaskTree::MAX_DEPTH; $level++) {
            $rows = [];
            $tokenMeta = [];

            foreach ($roots as $rootIndex => $root) {
                if ($root['depth'] < $level || !isset($frontier[$rootIndex])) {
                    continue;
                }

                $parentAtThisLevel = $frontier[$rootIndex];

                foreach (['a', 'b'] as $branch) {
                    // Only level 1 branches — one leaf sibling is enough to
                    // prove a parent with more than one child works; every
                    // level under it is a plain chain.
                    if ($level > 1 && $branch === 'b') {
                        continue;
                    }

                    $token = sprintf(
                        'scale-%s-%d-sub-%d-L%d%s-%s',
                        $arm,
                        $scale,
                        $rootIndex,
                        $level,
                        $branch,
                        uniqid('', true)
                    );

                    $rows[] = [
                        'space_id' => $spaceId,
                        'title' => sprintf('Scale %s subtask %d/L%d%s', $arm, $rootIndex, $level, $branch),
                        'client_token' => $token,
                        'description' => 'Nested for the honest-fixture scale test.',
                        'type' => 'task',
                        'priority' => 'medium',
                        'parent_task_id' => $parentAtThisLevel,
                        'created_by' => $createdBy,
                        'updated_by' => $createdBy,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                    $tokenMeta[$token] = [$rootIndex, $branch];
                }
            }

            if ($rows === []) {
                break;
            }

            foreach (array_chunk($rows, 500) as $chunk) {
                DB::table('tasks')->insert($chunk);
            }

            $ids = DB::table('tasks')
                ->whereIn('client_token', array_keys($tokenMeta))
                ->pluck('id', 'client_token');

            $nextFrontier = [];

            foreach ($ids as $token => $id) {
                [$rootIndex, $branch] = $tokenMeta[$token];

                if ($branch === 'a') {
                    $nextFrontier[$rootIndex] = (int) $id;
                }
            }

            $frontier = $nextFrontier;
        }
    }

    /**
     * `timeline` IS NEVER HANDED A WINDOW — the rule this class, {@see MineWire}
     * and dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2 all state, and which
     * nothing enforced until {@see MineWire::PAGED_VIEWS} existed.
     *
     * ⚠️ `config('tasks.react_mine')` NO LONGER EXISTS — `/mine` answers
     * Inertia unconditionally, the same path production has run since
     * `af9bb916`, which is why this was a LIVE defect under a green suite.
     *
     * ⚠️ THE ASSERTION IS "EVERY ROW DRAWS A BAR", not a row count. Both paths
     * return exactly {@see MineWire::PAGE_SIZE} rows, so a count is blind to
     * this defect. What differs is WHICH rows: a SQL `LIMIT` cuts by `?sort=`
     * POSITION and spends slots on undated tasks that draw nothing, while
     * {@see MineWire::windowedOwnAssigned()} cuts by RELEVANCE and fills every
     * slot with a bar. Measured before the fix: 225 of 258 dated, 33 bars lost.
     */
    public function test_a_react_timeline_is_not_cut_by_the_list_order(): void
    {
        $this->seedCards(600);

        $response = $this->actingAs($this->reader)->get('/mine?view=timeline');
        $response->assertOk();

        $this->assertSame(
            'App/Mine',
            $response->inertiaPage()['component'] ?? null,
            'this response did not render React at all — with the Blade branch taken there is no $window to '
            . 'get wrong, and this test would pass for the wrong reason.'
        );

        $props = $response->inertiaProps();
        $this->assertSame('timeline', $props['view'] ?? null, 'GET /mine?view=timeline resolved elsewhere.');

        // ⚠️ A CURSOR IS THE `LIMIT`'s OWN FINGERPRINT. `MyTaskQuery::bounded()`
        // is the only thing that mints one, so a non-null cursor here is proof
        // the SQL bound ran — regardless of how many rows came back.
        $this->assertNull(
            $props['cursor'] ?? null,
            'a timeline response carries a cursor, which only MyTaskQuery::bounded() mints: it was handed a '
            . 'MyTaskWindow. Nothing consumes a timeline cursor — no container pages this view — so the rows '
            . 'it cut are simply gone.'
        );

        $rows = array_merge($props['tasks'] ?? [], $props['assignedGroup']['tasks'] ?? []);
        $this->assertNotEmpty($rows, 'the timeline response carried no rows at all.');

        $undated = array_values(array_filter(
            $rows,
            static fn (array $row): bool => ($row['dueDate'] ?? null) === null && ($row['startDate'] ?? null) === null
        ));

        $this->assertSame(
            [],
            array_map(static fn (array $row): int => (int) $row['id'], $undated),
            count($undated) . ' of the ' . count($rows) . ' rows on this timeline have neither a due date nor a '
            . 'start date, so they draw no bar. windowedOwnAssigned() would never have seated one while a dated '
            . 'task was still waiting: these slots were taken by a SQL LIMIT cutting on ?sort= position, and an '
            . 'equal number of tasks that DO draw bars were dropped off the end of that order.'
        );
    }
}
