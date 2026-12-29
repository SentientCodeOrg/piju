<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Work that lasts more than one day, on the calendar.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\CalendarSpansTest} covers the lane
 * arithmetic. This covers the three things only a rendered page can show:
 *
 *  - a task with two dates is drawn ONCE, as a bar as wide as its run, and not
 *    also as a chip under the day it ends — two drawings of one task put the
 *    same id on the screen twice, and the drawer, the right-click menu and
 *    every count key off exactly that;
 *  - the cells the bar reaches across hold a spacer, which is what keeps every
 *    lane on its own line and the strip a strip;
 *  - the bar carries both dates and its two grips, which is the whole contract
 *    `MineCalendarChip.tsx`'s span segment drags against.
 *
 * ⚠️ CONVERTED FOR THE INERTIA FLIP (`SpaceController::show()` answers
 * `App/Mine` for every work view now, `getContent()` is the app shell rather
 * than Blade markup) — every assertion below is now against
 * `TestResponse::inertiaProps()`, structurally, per the wave's brief. The
 * shapes were MEASURED off the flipped route, not guessed:
 *
 *  - `byDate[date]` is the one-day chips ONLY — {@see \App\Services\
 *    CalendarSpans::plan()} never puts a bar in it, which is the wire's own
 *    version of "not also listed under the day it ends";
 *  - `spanRows[date]` is one entry per lane: `{cells, starts, ends, id}` on
 *    the day the bar OPENS (the segment — `cells` is the old `--span-cells`,
 *    `starts`/`ends` are the old two `data-resize` grips), or
 *    `{continues: true, id}` on every day it merely crosses (the old spacer).
 *    Both are already de-duplicated by id-only — the full chip rides once, in
 *    `barChips[id]`, never repeated across every day a bar crosses;
 *  - `spanChips[date]` is `[{id}, …]`, every bar crossing that date — what the
 *    day agenda and the month cell count read;
 *  - `agenda.allDay` (day mode only) is where a bar crossing that date is
 *    listed, full-fidelity, merged with the day's own one-day chips — see
 *    {@see \App\Services\CalendarSpans::onDay()} and
 *    {@see \App\Services\DayAgenda::forWindow()};
 *  - `byDate`/`spanRows`/`spanChips`/`barChips` are omitted ENTIRELY on
 *    `day`/`days` (measured: the keys are simply absent), which is
 *    `MineWire`'s own `GRID_ONLY_KEYS` economy — a day draws no grid to spend
 *    them on.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=w2b php vendor/bin/phpunit tests/Tasks/CalendarSpanViewTest.php
 */
final class CalendarSpanViewTest extends TestCase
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

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ A FIXED WEEK, never "today plus six": a bar anchored on the clock
        // wraps to the next row on some days of the week and not on others, and
        // a test that fails on Thursdays is a test nobody trusts. Monday the
        // 17th of August 2026 to the Sunday after it.
        $this->tasks->create($this->spaceId, [
            'title' => 'Rebuild the donor welcome sequence',
            'start_date' => '2026-08-18',
            'due_date' => '2026-08-20',
            'priority' => 'high',
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Send invitations',
            'due_date' => '2026-08-19',
        ], (int) $this->owner->id);
    }

    /**
     * ⚠️ THE HEART OF IT.
     */
    public function test_a_task_with_two_dates_is_drawn_once_as_a_bar(): void
    {
        $props = $this->week();
        $id = $this->idOf('Rebuild the donor welcome sequence');

        // The full chip lives exactly once, in the lookup every span entry
        // dereferences by id — never repeated per day it crosses.
        $this->assertArrayHasKey((string) $id, $props['barChips']);
        $this->assertSame('Rebuild the donor welcome sequence', $props['barChips'][(string) $id]['title']);

        // Once on the grid: the segment that opens the bar, on the 18th —
        // `cells: 3` is the old `--span-cells: 3`, and both grips are on it.
        $this->assertSame(
            ['cells' => 3, 'starts' => true, 'ends' => true, 'id' => $id],
            $props['spanRows']['2026-08-18'][0]
        );

        // Not also listed under the day it ends: `byDate` is one-day chips
        // only, and CalendarSpans::plan() never puts a bar into it.
        foreach ($props['byDate'] as $date => $chips) {
            $this->assertNotContains(
                $id,
                array_column($chips, 'id'),
                "byDate[{$date}] must not carry the bar — it is drawn once, in spanRows/spanChips/barChips."
            );
        }
    }

    /**
     * ⚠️ THE SPACERS ARE INVISIBLE AND LOAD-BEARING. Without them the chip in a
     * cell the bar crosses rides up into the bar's lane. On the wire a spacer
     * is a `{continues: true, id}` entry in `spanRows` — one per day reached
     * across, never the segment.
     */
    public function test_the_cells_a_bar_crosses_hold_its_lane_open(): void
    {
        $props = $this->week();
        $id = $this->idOf('Rebuild the donor welcome sequence');

        // Two of the three cells are reached across, and each holds a spacer
        // for this bar and nothing else in that lane.
        $this->assertSame(['continues' => true, 'id' => $id], $props['spanRows']['2026-08-19'][0]);
        $this->assertSame(['continues' => true, 'id' => $id], $props['spanRows']['2026-08-20'][0]);
    }

    /**
     * ⚠️ THE SPACER NAMES ITS BAR, and does NOT wear its full chip. A second
     * `spanRows` entry carrying the whole chip again — rather than a bare id
     * pointing at `barChips` — would be the wire's version of the same task
     * drawn on screen twice.
     */
    public function test_a_covered_day_names_the_bar_without_wearing_its_id(): void
    {
        $props = $this->week();
        $id = $this->idOf('Rebuild the donor welcome sequence');

        // Two spacers name the bar by id alone…
        $this->assertSame(['continues' => true, 'id' => $id], $props['spanRows']['2026-08-19'][0]);
        $this->assertSame(['continues' => true, 'id' => $id], $props['spanRows']['2026-08-20'][0]);
        $this->assertArrayNotHasKey('title', $props['spanRows']['2026-08-19'][0]);
        $this->assertArrayNotHasKey('title', $props['spanRows']['2026-08-20'][0]);

        // …and one segment carries the whole bar, on the day it opens.
        $this->assertSame(3, $props['spanRows']['2026-08-18'][0]['cells']);

        // The name itself lives in exactly one place: the lookup every one of
        // those entries would dereference.
        $this->assertSame('Rebuild the donor welcome sequence', $props['barChips'][(string) $id]['title']);
    }

    /**
     * ⚠️ A DAY IS A CLOCK, NOT A GRID, so a bar crossing it is a row in the
     * all-day band. This covers the controllers' wiring of the two: the unit
     * test can only prove that DayAgenda merges what it is given.
     */
    public function test_the_day_agenda_lists_a_bar_crossing_that_date(): void
    {
        // The 19th is inside the bar and is not the day it is due.
        $props = $this->render(['cal' => 'day', 'day' => '2026-08-19']);
        $barId = $this->idOf('Rebuild the donor welcome sequence');
        $chipId = $this->idOf('Send invitations');

        // A day draws no grid at all — the grid-only keys are simply absent.
        $this->assertArrayNotHasKey('spanRows', $props);
        $this->assertArrayNotHasKey('byDate', $props);

        $allDayIds = array_column($props['agenda']['allDay'], 'id');

        $this->assertContains($barId, $allDayIds, 'a bar crossing this date must be in the all-day band.');
        $this->assertContains($chipId, $allDayIds, "its own day's chip is drawn there too.");
    }

    /**
     * Both dates and both grips: what `MineCalendarChip.tsx`'s span segment
     * drags against.
     */
    public function test_the_bar_carries_both_dates_and_an_end_to_grab(): void
    {
        $props = $this->week();
        $id = $this->idOf('Rebuild the donor welcome sequence');

        $this->assertSame('2026-08-18', $props['barChips'][(string) $id]['start']);
        $this->assertSame('2026-08-20', $props['barChips'][(string) $id]['due']);
        $this->assertTrue($props['spanRows']['2026-08-18'][0]['starts']);
        $this->assertTrue($props['spanRows']['2026-08-18'][0]['ends']);
    }

    /**
     * A task due on one day is still a chip in `byDate`, not a bar — a bar is
     * for work that LASTS.
     */
    public function test_one_days_work_is_still_a_chip(): void
    {
        $props = $this->week();
        $id = $this->idOf('Send invitations');

        $this->assertContains($id, array_column($props['byDate']['2026-08-19'], 'id'));
        $this->assertArrayNotHasKey((string) $id, $props['barChips']);
    }

    /**
     * ⚠️ A START ON THE DUE DATE IS ONE DAY'S WORK. A one-cell bar would cost
     * that task its facts and gain the reader nothing —
     * `CalendarSpans::isBar()` requires a strict `start < due`.
     */
    public function test_a_start_on_the_due_date_is_not_a_bar(): void
    {
        DB::table('tasks')->where('title', 'Send invitations')->update(['start_date' => '2026-08-19']);

        $id = $this->idOf('Send invitations');
        $props = $this->week();

        $this->assertContains($id, array_column($props['byDate']['2026-08-19'], 'id'));
        $this->assertArrayNotHasKey((string) $id, $props['barChips']);
    }

    /**
     * The month cell says HOW MUCH, and work crossing that day is part of how
     * much — `byDate` (one-day chips) plus `spanChips` (bars crossing it) is
     * the exact count the old rendered sentence ("2 activities") stated.
     */
    public function test_a_month_cell_counts_the_bars_crossing_it(): void
    {
        $props = $this->month();

        // The 19th holds one chip of its own and is crossed by the bar.
        $this->assertCount(
            2,
            [
                ...($props['byDate']['2026-08-19'] ?? []),
                ...($props['spanChips']['2026-08-19'] ?? []),
            ],
            'the 19th must count both its own chip and the bar crossing it.'
        );
    }

    /**
     * A board with nothing dated at all must still render its grid — the
     * calendar window resolves and the grid-only props come back empty rather
     * than the request failing.
     */
    public function test_a_calendar_with_no_bars_still_renders(): void
    {
        DB::table('tasks')->update(['start_date' => null, 'due_date' => null]);

        $props = $this->week();

        $this->assertSame('week', $props['calendar']['mode']);
        $this->assertSame([], $props['byDate']);
        $this->assertSame([], $props['spanRows']);
        $this->assertSame([], $props['spanChips']);
        $this->assertSame([], $props['barChips']);
    }

    /**
     * @param string $title
     * @return int
     */
    /**
     * A chip on its own board says the reader may move it. Left null, the
     * wire dropped the key and every chip on a space's calendar and agenda
     * refused to drag.
     */
    public function test_an_editor_may_drag_every_chip_on_the_board(): void
    {
        $id = $this->idOf('Send invitations');

        $week = $this->week();
        $this->assertTrue(collect($week['byDate']['2026-08-19'])->firstWhere('id', $id)['can_edit'] ?? false);

        $days = $this->render(['cal' => 'days', 'day' => '2026-08-19', 'span' => '3']);
        $chip = collect($days['daysAgenda']['days'])->flatMap(fn (array $day): array => $day['allDay'])->firstWhere('id', $id);
        $this->assertTrue($chip['can_edit'] ?? false);
    }

    private function idOf(string $title): int
    {
        return (int) DB::table('tasks')->where('title', $title)->value('id');
    }

    /**
     * @return string
     */
    /**
     * @return array<string, mixed>
     */
    private function week(): array
    {
        return $this->render(['cal' => 'week', 'week' => '2026-08-17']);
    }

    /**
     * @return array<string, mixed>
     */
    private function month(): array
    {
        return $this->render(['cal' => 'month', 'month' => '2026-08']);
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
