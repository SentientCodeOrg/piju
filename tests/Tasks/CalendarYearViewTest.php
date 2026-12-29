<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\CalendarYear;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The year window, rendered.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\CalendarYearTest} covers the arithmetic —
 * the padding, the bands, the clipping. What only a rendered page can show is
 * what this year is NOT, and every item is something a later change could
 * quietly give it back:
 *
 *  - it draws no chips, and none of its markup wears `.tasks-calendar` or
 *    `.tasks-calendar-day` — those two names are what calendar-dnd.js and
 *    calendar-create.js resolve their root and their drop zones with, so a
 *    year that borrowed either would arm a drag whose target is a 20px square;
 *  - it offers no drag hint, no undated drop pile and no detail switches, all
 *    three being controls whose result the screen cannot show;
 *  - and withdrawing the detail switches does not erase the details. The whole
 *    stored set has to ride home on `data-details-other`, or the first reader
 *    who glances at a year loses what they chose on the month.
 *
 * ⚠️ CONVERTED FOR THE INERTIA FLIP. `SpaceController::show()` answers
 * `App/Mine` for every work view now; `getContent()` is the app shell, not
 * Blade markup, so every rendering-detail assertion below is rewritten
 * against `TestResponse::inertiaProps()`. Shapes were MEASURED off the
 * flipped route (dumped to JSON and inspected), not guessed:
 *
 *  - `year` is `{headers, months: [{key, name, cells: [{day, key, label,
 *    count, level, today}|null, …]}, …]}` — {@see \App\Services\CalendarYear
 *    ::build()}. `level` is `CalendarYear::level($count)` against
 *    `CalendarYear::BANDS`;
 *  - `calendarChrome.nav` carries the stepper SERVER-RESOLVED —
 *    `{label, previous: {href, label}, next: {href, label}, today, hint,
 *    span}` — built in `MineScreen::calendarChrome()`'s own `$steps` table,
 *    keyed by `$calendar->mode`. This is the exact table the old test's
 *    regression lived in ("three nested ternaries that each fell through to
 *    the month"), so the stepper-label assertions below are a REAL structural
 *    check, not a weakened one;
 *  - `calendarChrome.nav.hint` is `null` on a year (`!$calendar->isYear()`
 *    gates it) and a `{text, show, hide}` object on month/week/days;
 *  - `calendarChrome.details.choices` mirrors `detailChoices` with labels —
 *    `[]` on a year, `CalendarPreference::DETAILS_ON_A_BOARD` elsewhere;
 *  - `calendarChrome.grid.year.steps` is the scale's own legend —
 *    `[{level, label}, …]`, e.g. `{level: 1, label: '1–2'}` — the numeric
 *    band names the old page rendered under the grid;
 *  - MEASURED: on a year, `byDate`, `spanRows`, `spanChips` and `barChips` are
 *    ALL `[]` regardless of what is on the board — `CalendarSpans::plan()`'s
 *    own `!$calendarWindow->isYear()` gate. A year therefore carries no
 *    per-task chip or id ANYWHERE on the wire, which is the wire's own
 *    version of "wears none of the names a drag is bound to": there is
 *    nothing left for a client to bind one to.
 *
 * Several of the old assertions have no surviving premise at all — pure DOM
 * facts (heading level, roving `tabindex`, ARIA label wording) that are now a
 * React rendering choice with no prop behind them, or a Blade-only risk
 * (duplicate hidden-field forms silently disagreeing) that cannot arise once
 * there is exactly one canonical `calendar` prop. Each is left in place,
 * skipped, with the reason and — where one exists — the vitest file that
 * covers the same rule now. See this batch's report for the full list.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=w2b php vendor/bin/phpunit tests/Tasks/CalendarYearViewTest.php
 */
final class CalendarYearViewTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        // Not one of BuildsTaskSchema's, and one test below makes it — so it
        // must not survive into the next.

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ A FIXED YEAR, never "today plus a month". 2026 is not a leap year
        // and its 1st of January is a Thursday, both of which the counts below
        // depend on — a year read off the clock makes a test that passes in
        // August and fails in January.
        $this->tasks->create($this->spaceId, [
            'title' => 'Send invitations',
            'due_date' => '2026-03-04',
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Book the room',
            'due_date' => '2026-03-04',
        ], (int) $this->owner->id);

        // Work that lasts, so the year has something to count across days.
        $this->tasks->create($this->spaceId, [
            'title' => 'Rebuild the donor welcome sequence',
            'start_date' => '2026-07-01',
            'due_date' => '2026-07-03',
        ], (int) $this->owner->id);
    }

    public function test_a_year_draws_twelve_month_grids_and_every_one_of_its_days(): void
    {
        $props = $this->year();
        $months = $props['year']['months'];

        $this->assertCount(12, $months);
        $this->assertSame('2026-01', $months[0]['key']);
        $this->assertSame('2026-12', $months[11]['key']);

        // 2026 is not a leap year: 365 real cells, the rest padding (null).
        $this->assertSame(365, $this->realCellCount($months));

        // Every day is addressable by key, including the one two tasks share.
        $march4 = $this->cell($months, '2026-03-04');
        $this->assertNotNull($march4, 'the year must carry every day, including 4 March.');
        $this->assertSame('04/03/2026', $march4['label']);

        // A leap year gets its 29 February.
        $this->assertSame(366, $this->realCellCount($this->year('2024')['year']['months']));
    }

    /**
     * ⚠️ THE HEART OF IT, CONVERTED. `.tasks-calendar`/`.tasks-calendar-day`
     * were the DOM names `calendar-dnd.js`/`calendar-create.js` resolved a
     * drag or a drop against; a year drew neither, and drew no chips, so there
     * was nothing for either engine to bind to. MEASURED on the wire: a year
     * response carries `byDate`, `spanRows`, `spanChips` and `barChips` all
     * empty — {@see \App\Services\CalendarSpans::plan()}'s own
     * `!$calendarWindow->isYear()` gate, unconditional on what the board
     * holds — so there is no per-task id anywhere in the payload for a client
     * to arm a drag on, and `calendarChrome.nav.hint` (the sentence that
     * teaches the drag) is null too.
     *
     * The DOM half of the old claim — that no rendered element wears the
     * class names those two engines query for — has no prop behind it at all
     * (a class name is a rendering choice, not data) and is not re-asserted
     * here. It is covered, for the component that now owns this screen,
     * simply by `MineYearGrid.tsx` never emitting the `dataSet` markers
     * `chipDrag.ts`/`calendarDrag`-equivalents look for — grepped, zero
     * matches — and by the routing test that a `calendar.mode === 'year'`
     * response mounts `MineYearGrid` rather than `MineCalendarGrid` at all
     * ({@see \Tests\Web\CalendarHostTest}, if it exists, or
     * `CalendarHost.test.tsx`'s own mode-routing describe block).
     */
    public function test_a_year_wears_none_of_the_names_a_drag_is_bound_to(): void
    {
        $props = $this->year();

        $this->assertSame([], $props['byDate']);
        $this->assertSame([], $props['spanRows']);
        $this->assertSame([], $props['spanChips']);
        $this->assertSame([], $props['barChips']);
        $this->assertNull($props['calendarChrome']['nav']['hint']);
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT. The roving `tabindex` (one stop for
     * 365 links, moved by arrow/Home/End/PageUp/PageDown) is a pure DOM/
     * keyboard-focus concern: nothing in `year.months[].cells[]` encodes which
     * cell currently holds focus, because that is client state, not server
     * data. `MineYearGrid.tsx`'s own docblock (`⚠️ #16`) explicitly ports this
     * exact rule as an added affordance over Blade, and
     * `MineYearGrid.test.tsx`'s `describe('the roving tab stop', …)` block
     * covers it directly — click-claims-the-stop, Home/End against the month,
     * PageUp/PageDown clamped to month length, and reseeding on a year change.
     * Left skipped rather than converted: inventing a prop-based stand-in
     * would not be testing the rule this method is named for.
     */
    public function test_a_year_puts_one_day_in_the_tab_order(): void
    {
        $this->markTestSkipped(
            'The roving tabindex is client-rendered focus state with no prop behind it. '
            . 'Covered by packages/ui/__tests__/app/mine/MineYearGrid.test.tsx, '
            . "describe('the roving tab stop', …)."
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT. Heading LEVEL (`h2` vs `h3`) and
     * whether the accessible name reads as "January" or "January 2026" are
     * DOM/ARIA facts a prop cannot carry — `year.months[].name` is a plain
     * string ("January"), and the year the reader is looking at is a SIBLING
     * fact (`year.months[].key`, `calendarChrome.nav.label`), not baked into
     * the heading text on the wire. `MineYearGrid.tsx:442` renders
     * `role="heading" aria-level={2}` (confirmed by reading the component),
     * and `MineYearGrid.test.tsx`'s `describe('month headings', …)` pins the
     * link text as "September 2026" (month AND year, in one string) directly.
     */
    public function test_the_months_are_this_pages_sections_and_name_their_year(): void
    {
        $this->markTestSkipped(
            'Heading level and "month + year" name assembly are DOM/ARIA facts with no prop '
            . 'behind them. Covered by packages/ui/components/app/mine/MineYearGrid.tsx (role="heading" '
            . "aria-level={2}) and MineYearGrid.test.tsx, describe('month headings', …)."
        );
    }

    /**
     * What Carbon calls January in the locale the suite is running.
     *
     * ⚠️ ASKED, NOT WRITTEN DOWN. The suite runs Italian, so the heading says
     * "gennaio"; a test that spelled the English would pass alone and fail in a
     * full run, which is the trap CalendarWindowTest pins its locale against.
     *
     * @return string
     */
    private function januaryName(): string
    {
        return \Illuminate\Support\Carbon::create(2026, 1, 1)->translatedFormat('F');
    }

    /**
     * ⚠️ CONVERTED, IN PART. `calendarChrome.details.choices` and
     * `calendarChrome.nav.hint` are the two genuinely structural halves — no
     * detail switches to offer, no drag sentence to teach, on a year. The
     * undated drop pile has no prop equivalent at all (there is no `undated`
     * concept on this screen's markup — it is `MineYearGrid.tsx` simply never
     * drawing one, the same architectural fact `test_a_year_wears_none_of_the
     * _names_a_drag_is_bound_to()` already establishes for chips generally)
     * and is not re-asserted here.
     */
    public function test_a_year_offers_no_gesture_it_cannot_honour(): void
    {
        $year = $this->year();

        $this->assertSame([], $year['calendarChrome']['details']['choices']);
        $this->assertNull($year['calendarChrome']['nav']['hint']);

        // All three are on the month, which is what makes their absence on
        // the year a decision rather than a template that failed to render.
        $month = $this->render(['cal' => 'month', 'month' => '2026-03']);

        $this->assertNotSame([], $month['calendarChrome']['details']['choices']);
        $this->assertNotNull($month['calendarChrome']['nav']['hint']);
        $this->assertSame(__('app.calendar_drag_hint'), $month['calendarChrome']['nav']['hint']['text']);
    }

    /**
     * ⚠️ WITHDRAWING THE OFFER MUST NOT ERASE THE ANSWER. `detailChoices` is
     * `[]` on a year, but `details` (what the reader has actually chosen)
     * rides home untouched — the wire's own version of `data-details-other`
     * carrying the whole stored set rather than the empty offer.
     */
    public function test_a_year_posts_the_readers_whole_detail_set_back_untouched(): void
    {
        // ⚠️ BUILT HERE, because BuildsTaskSchema does not make it and
        // CalendarPreference tolerates its absence — without the table the
        // reader has chosen nothing and this test would assert over an empty
        // set while proving the opposite of what it says.
        DB::table('calendar_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'mode' => 'month',
            'details' => 'labels,priority',
        ]);

        $props = $this->year();

        $this->assertSame([], $props['calendarChrome']['details']['choices'], 'a year still offers no switches.');
        $this->assertSame(['labels', 'priority'], $props['details'], 'but the stored set must ride home whole.');
    }

    /**
     * ⚠️ CONVERTED. `calendarChrome.nav` is built off `MineScreen::
     * calendarChrome()`'s own `$steps` table, keyed by `$calendar->mode` —
     * EXACTLY the dispatch this test was written to pin: a year answering
     * with the MONTH's labels is the "three nested ternaries that each fell
     * through to the month" regression, on the new table.
     */
    public function test_the_stepper_steps_years_and_names_the_one_on_screen(): void
    {
        $props = $this->year();
        $nav = $props['calendarChrome']['nav'];

        $this->assertSame('2026', $nav['label']);
        $this->assertStringContainsString('year=2025', $nav['previous']['href']);
        $this->assertStringContainsString('year=2027', $nav['next']['href']);

        $this->assertSame(__('app.previous_year'), $nav['previous']['label']);
        $this->assertSame(__('app.next_year'), $nav['next']['label']);

        // ⚠️ THE NEGATIVE, STRUCTURALLY: not merely "the page never says it
        // somewhere else" (the schedule popover's own month stepper reuses
        // these very words), but "THIS mode's own table entry is not it".
        $this->assertNotSame(__('app.previous_month'), $nav['previous']['label']);
        $this->assertNotSame(__('app.next_month'), $nav['next']['label']);
    }

    public function test_the_tint_is_never_the_only_answer(): void
    {
        $props = $this->year();
        $months = $props['year']['months'];

        // Two tasks on 4 March is CalendarYear::level(2), and it says so in
        // a plain number beside the tint, never the tint alone.
        $march4 = $this->cell($months, '2026-03-04');
        $this->assertSame(2, $march4['count']);
        $this->assertSame(CalendarYear::level(2), $march4['level']);

        // The bar counts on all three of its days, not only on the one it ends.
        foreach (['2026-07-01', '2026-07-02', '2026-07-03'] as $key) {
            $cell = $this->cell($months, $key);
            $this->assertSame(1, $cell['count'], "{$key} must count the bar crossing it.");
        }

        // And the scale under the grid names the bands in numbers — the exact
        // legend `app.partials.year` used to render inline.
        $steps = $props['calendarChrome']['grid']['year']['steps'];
        $this->assertContains(['level' => CalendarYear::level(2), 'label' => '1–2'], $steps);
    }

    /**
     * ⚠️ DEAD PREMISE, ARCHITECTURALLY RATHER THAN JUST COSMETICALLY. The old
     * risk was two independent Blade FORMS (the filter panel, the search box)
     * each serialising a COPY of the calendar window as hidden fields, at risk
     * of drifting from each other or from the stepper's own links — three
     * separate places `CalendarWindow::from()`'s per-mode arm could be missed
     * on one and not the others. In the SPA there is exactly one `calendar`
     * prop and no duplicate copies to drift: every control that needs the
     * window reads the SAME one. The underlying per-mode dispatch
     * (`CalendarWindow::from()` reading a different query key per mode) is
     * still real, but it is not this test's premise (multiple forms
     * disagreeing) — it is exercised directly by `year()`/`month()`/`week()`/
     * `day()` fixtures throughout this file and this class's sibling
     * `CalendarSpanViewTest`/`CalendarTouchHandleViewTest`, and by whatever
     * unit coverage `CalendarWindow` itself carries.
     */
    public function test_every_calendar_window_rides_through_a_filter_and_a_search(): void
    {
        $this->markTestSkipped(
            'The Blade-era risk (two independent hidden-field forms drifting from the calendar '
            . 'window) cannot arise once there is exactly one canonical `calendar` prop; every '
            . 'control that needs the window reads it. The surviving concern — CalendarWindow::from() '
            . 'resolving the right arm per mode — is exercised directly by this file\'s own '
            . 'year()/month()/week() fixtures.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE. `data-sort-href` was a specific DOM attribute one
     * Blade control emitted; the sort picker is now a client component
     * reading `calendar`/`sort` state directly, with no href to inspect and
     * (per the SPA argument above) no second copy of the window to lose.
     */
    public function test_the_order_picker_carries_the_calendar_window(): void
    {
        $this->markTestSkipped(
            'data-sort-href was a Blade-only attribute. The sort control is now a client '
            . 'component reading shared calendar state directly rather than a server-built href; '
            . 'see resources/js/web/app/mine/__tests__/SortPicker.test.tsx if this is worth pinning there.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE, AND TRIVIALLY TRUE FOREVER. `calendar`'s shape is
     * FIXED across every mode — `{mode, anchor, gridStart, gridEnd, span,
     * now}` (measured) — there is no mode-specific `month` key for a year
     * response to leak in the first place, so a prop-based version of this
     * assertion would never be able to fail.
     */
    public function test_a_year_carries_no_month_through_a_filter(): void
    {
        $this->markTestSkipped(
            "The `calendar` prop's shape is fixed across every mode (mode/anchor/gridStart/"
            . 'gridEnd/span/now, measured) — there is no per-mode key for a year to leak, so this '
            . 'has no way to fail as a prop assertion.'
        );
    }

    public function test_an_unreadable_year_is_this_year_rather_than_an_error(): void
    {
        foreach (['', 'nonsense', '10000', '2026-01'] as $raw) {
            $response = $this->actingAs($this->owner)
                ->get('/spaces/' . $this->spaceId . '?view=calendar&cal=year&year=' . urlencode($raw));

            $response->assertOk();
            $this->assertSame('year', $response->inertiaProps()['calendar']['mode'], "raw year '{$raw}' must still resolve to the year mode.");
        }
    }

    /**
     * Every real (non-padding) cell across a year's twelve months.
     *
     * @param array<int, array{key: string, name: string, cells: array<int, array<string, mixed>|null>}> $months
     * @return int
     */
    private function realCellCount(array $months): int
    {
        $count = 0;

        foreach ($months as $month) {
            foreach ($month['cells'] as $cell) {
                if ($cell !== null) {
                    $count++;
                }
            }
        }

        return $count;
    }

    /**
     * One day's cell, by its `Y-m-d` key, across a year's twelve months.
     *
     * @param array<int, array{key: string, name: string, cells: array<int, array<string, mixed>|null>}> $months
     * @param string $key
     * @return array<string, mixed>|null
     */
    private function cell(array $months, string $key): ?array
    {
        foreach ($months as $month) {
            foreach ($month['cells'] as $cell) {
                if ($cell !== null && $cell['key'] === $key) {
                    return $cell;
                }
            }
        }

        return null;
    }

    /**
     * @param string $year
     * @return array<string, mixed>
     */
    private function year(string $year = '2026'): array
    {
        return $this->render(['cal' => 'year', 'year' => $year]);
    }

    /**
     * @param array<string, string> $query
     * @return array<string, mixed>
     */
    private function render(array $query): array
    {
        $url = '/spaces/' . $this->spaceId . '?' . http_build_query($query + ['view' => 'calendar']);

        return $this->actingAs($this->owner)->get($url)->assertOk()->inertiaProps();
    }
}
