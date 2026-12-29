<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The Gantt, rendered.
 *
 * {@see TimelineViewTest} covers the chart the two views share, and
 * {@see \SentientOS\Tests\Unit\Tasks\TimelineWindowTest} covers the geometry.
 * This covers what only the Gantt does:
 *
 *  - a frozen grid of the board's own columns beside the bars, and it is the
 *    reader's LIST arrangement rather than a second one;
 *  - sub-tasks under their parent, which no other chart draws;
 *  - a parent with no dates drawn as a SUMMARY over its children — the one
 *    place this chart says anything about a task that has no dates, and the
 *    reason it is drawn as a bracket rather than a bar;
 *  - a milestone as a moment rather than as a day of work.
 *
 * ⚠️ AND THE OFFSET, WHICH IS THE THING THAT BREAKS SILENTLY. The timeline has
 * one label column; the Gantt has that plus one per kept column, so every bar,
 * the today line and every header cell has to be placed against the same count.
 * Off by one and the chart still renders — every bar simply sits a day early,
 * which nothing but an eye would catch.
 *
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md
 */
final class GanttViewTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $parentId = 0;

    /** setUp()'s own three other fixture rows, by id — every converted test narrows the wire to these instead of a title. */
    private int $venueId = 0;

    private int $childId = 0;

    private int $themeId = 0;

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

        $this->venueId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'start_date' => Carbon::today()->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays(6)->format('Y-m-d'),
            'priority' => 'high',
        ], (int) $this->owner->id)->id;

        // A parent with NO dates of its own, and a child that has them.
        $this->parentId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Catering'],
            (int) $this->owner->id
        )->id;

        $this->childId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Taste the menu',
            'parent_task_id' => $this->parentId,
            'start_date' => Carbon::today()->addDays(2)->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays(4)->format('Y-m-d'),
        ], (int) $this->owner->id)->id;

        $this->themeId = (int) $this->tasks->create($this->spaceId, ['title' => 'Think about a theme'], (int) $this->owner->id)->id;
    }

    // ---------------------------------------------------------------- the view

    public function test_the_tab_is_offered_and_the_view_renders(): void
    {
        $this->assertContains('timeline', SpaceTabs::DEFAULTS);

        $response = $this->visit();
        $response->assertInertia(
            fn (\Inertia\Testing\AssertableInertia $page) => $page
                ->component('App/Mine')
                ->where('view', 'timeline')
        );

        $this->assertContains($this->venueId, $this->ids($response->inertiaProps()));
    }

    /**
     * ⚠️ THERE IS NO SECOND TAB AND NO SECOND KEY, and there was one of each
     * for two days — in development and nowhere else. The Gantt and the
     * timeline are one view at two detail levels; the switch is on the chart's
     * own toolbar rather than in the strip above it.
     *
     * ⚠️ AND NOTHING ALIASES THE OLD SPELLING. A stale `?view=gantt` falls
     * through to wherever this reader last was, which is what every other
     * unknown view has always done — keeping a translation for a key nobody has
     * ever stored is a rule that outlives everyone who could say why.
     */
    public function test_the_gantt_is_no_longer_a_key_of_its_own(): void
    {
        $this->assertNotContains('gantt', SpaceTabs::OPTIONAL);
        $this->assertNotContains('gantt', \App\Services\ViewPreference::VIEWS);
        $this->assertArrayNotHasKey('gantt', SpaceTabs::CATALOGUE);

        $this->assertNull(\App\Services\ViewPreference::requested('gantt'));
    }

    /**
     * ⚠️ THE SERVER SENDS THE FULL CHART AND THE BROWSER TAKES LAYERS OFF, not
     * the other way round. A reader whose JavaScript never ran gets everything;
     * one whose screen is narrow gets the streamlined chart without a round
     * trip, because both layers are markup the browser can hide. That is the
     * whole reason this is a switch and not a tab.
     *
     * ⚠️ PREMISE PARTLY DIED WITH THE BLADE PAGE. There is no server-side
     * "detail level" at all any more to send full and fold: `window`,
     * `dependencyLinks` and `columnOrder` are always complete on the wire
     * (structurally confirmed below), and folding columns/links into the
     * streamlined view is `useMineTimelineDetail.ts`'s own client toggle over
     * that same data — no markup to hide, nothing server-side gated on
     * viewport width. Pinned in
     * `resources/js/web/app/mine/__tests__/useMineTimelineDetail.test.ts` and
     * exercised end to end in `TimelineHost.test.tsx`'s own
     * "folds the field columns AWAY, not to zero" case (~line 781).
     */
    public function test_the_server_sends_every_layer_and_the_switch_is_on_the_toolbar(): void
    {
        $props = $this->props();

        $this->assertArrayHasKey('columnOrder', $props);
        $this->assertArrayHasKey('dependencyLinks', $props);
        $this->assertArrayHasKey('window', $props);
    }

    /**
     * ⚠️ THE SHARED PRIMITIVE, ASSERTED. Both scroller hooks are what
     * timeline-scroll.js and timeline-zoom.js bind — the Gantt inherits the
     * zoom, the scroll memory and the today line by wearing them, and nothing
     * in either module names a view.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. These were server-rendered
     * `data-*` hooks for `timeline-scroll.js`/`timeline-zoom.js`; the chart is
     * client-rendered now and the equivalent markers
     * (`data-mine-timeline-scroll`, `-grid`, `-today`) are emitted by
     * `TimelineHost.tsx`, pinned in its own
     * `describe('the marker vocabulary — every selector timelineDrag.ts
     * exports...')` (~line 531) and in
     * `resources/js/web/app/mine/__tests__/useMineTimelineZoom.test.ts`. No
     * prop stands behind a `data-*` attribute for this wave to assert on.
     */
    public function test_it_wears_the_chart_primitives_own_hooks(): void
    {
        $this->markTestSkipped(
            'the scroller/zoom hooks this test pinned are client-rendered markers with no wire equivalent; see the '
            . 'method docblock for the vitest coverage (TimelineHost.test.tsx, useMineTimelineZoom.test.ts).'
        );
    }

    /**
     * A board with no dates at all must still render: an empty grid reads as
     * "nothing is scheduled", a 500 reads as broken.
     */
    /**
     * ⚠️ THE ORIGINAL ASSERTION WAS VACUOUS AFTER THE FLIP, EVEN THOUGH IT
     * STILL PASSED. `timelineChrome.noDueDate` is a STATIC resolved label
     * (`MineScreen.php`'s own `'noDueDate' => __('app.no_due_date')`), shipped
     * unconditionally on every timeline response whether or not a single task
     * is undated — so `assertStringContainsString(__('app.no_due_date'), …)`
     * would have passed on a board where every task had a date too. The real
     * claim — "still renders, not a 500" — is `assertOk()`/the Inertia
     * component check; the fixture-specific fact worth pinning is that every
     * row genuinely reached the wire with no dates at all.
     */
    public function test_a_board_with_nothing_dated_still_renders(): void
    {
        DB::table('tasks')->update(['start_date' => null, 'due_date' => null]);

        $response = $this->visit();
        $response->assertInertia(
            fn (\Inertia\Testing\AssertableInertia $page) => $page
                ->component('App/Mine')
                ->where('view', 'timeline')
        );

        $props = $response->inertiaProps();
        $this->assertNotEmpty($props['tasks']);

        foreach ($props['tasks'] as $task) {
            $this->assertArrayNotHasKey('dueDate', $task);
            $this->assertArrayNotHasKey('startDate', $task);
        }

        $this->assertSame(__('app.no_due_date'), $props['timelineChrome']['noDueDate']);
    }

    // ------------------------------------------------------------- the columns

    /**
     * ⚠️ `columnOrder` IS THE WIRE'S OWN VERSION OF THIS GRID —
     * `ColumnPreference::resolve()`'s `{key, hidden}` list, the same one
     * `list` carries. The corner glyph and the `__('app.due')` heading text
     * are `MineTimelineGrid.tsx`'s own rendering of a column-plan entry
     * (pinned in its `describe('the frozen field columns')`); what the wire
     * owes is that `due` is IN that plan and not hidden.
     */
    public function test_the_grid_draws_the_boards_columns_beside_the_bars(): void
    {
        $props = $this->props();

        $this->assertContains(
            ['key' => \App\Services\TaskSort::DUE, 'hidden' => false],
            $props['columnOrder']
        );
    }

    /**
     * ⚠️ THE READER'S LIST ARRANGEMENT, NOT A SECOND ONE. "Which of this
     * board's columns do I want beside the rows" is one question asked on two
     * screens; a second store for it would be a second thing to keep true.
     */
    public function test_a_column_hidden_in_the_list_is_not_drawn_here(): void
    {
        $this->assertContains(
            ['key' => \App\Services\TaskSort::PRIORITY, 'hidden' => false],
            $this->props()['columnOrder']
        );

        $this->actingAs($this->owner)
            ->postJson('/preferences/columns', [
                'space_id' => $this->spaceId,
                'columns' => ['labels', 'assignee', 'due', '-priority'],
            ])
            ->assertStatus(200);

        // ⚠️ STILL A ROW IN THE PLAN, NOW HIDDEN — never simply absent.
        // `ColumnPreference::apply()` keeps every offered key and marks the
        // hidden ones; `MineTimelineGrid.tsx` is what skips drawing it.
        $this->assertContains(
            ['key' => \App\Services\TaskSort::PRIORITY, 'hidden' => true],
            $this->props()['columnOrder']
        );
    }

    /**
     * ⚠️ THE ONE THAT BREAKS SILENTLY, AND ITS PREMISE DIED WITH THE BLADE
     * PAGE. The calendar starts after the label columns, and both the
     * headings and the bars have to agree about how many there are —
     * `TimelineWindow::labelOffset()` server-side, ported to
     * `mineTimelineLabelOffset()` client-side (`max(1, labelColumns) + 1`,
     * the one place the `+2` lives, per
     * `resources/js/web/app/mine/__tests__/TimelineHost.test.tsx:325-337`).
     * Nothing on the wire states a label-column COUNT or a bar's
     * grid-column — `columnOrder`'s LENGTH is the label count and
     * `MineTimelineGrid.tsx` computes the offset from it, pinned in its own
     * `describe('the frozen field columns')`/`describe('bars')`. The
     * structural fact this wave can state is that `columnOrder` — the input
     * that arithmetic runs on — is non-empty.
     */
    public function test_the_bars_are_placed_after_the_frozen_columns(): void
    {
        $this->assertNotSame([], $this->props()['columnOrder'], 'no label columns at all would make the offset meaningless.');

        $this->markTestSkipped(
            'the grid-column placement this test pinned is client arithmetic over columnOrder with no wire '
            . 'equivalent; see the method docblock for the vitest coverage.'
        );
    }

    // ------------------------------------------------------------- the nesting

    public function test_a_sub_task_is_drawn_under_its_parent(): void
    {
        $props = $this->props();

        $this->assertContains($this->childId, $props['subtasksByParent'][(string) $this->parentId] ?? []);
        $this->assertSame('Taste the menu', $props['subtasks'][(string) $this->childId]['title'] ?? null);
    }

    /**
     * ⚠️ A BRACKET, AND IT IS NOT AN INVENTED DATE. The parent has no dates;
     * this says "everything under this runs from here to here", which is true
     * of the children — and it is drawn hollow so it cannot be read as the
     * parent's own schedule.
     *
     * ⚠️ THE BRACKET ITSELF IS CLIENT-DRAWN NOW — `MineTimelineBar.tsx`'s own
     * `describe('summary — a hollow bracket over the children's span…')` and
     * `TimelineHost.tsx`'s "nests a dated child under its parent and draws
     * the dateless parent as a summary over the child's span"
     * (`__tests__/TimelineHost.test.tsx:436`) — computed from exactly the two
     * structural facts asserted below: the parent carries no dates of its
     * own, and its dated child is reachable under it.
     */
    public function test_a_parent_with_no_dates_is_a_summary_over_its_children(): void
    {
        $props = $this->props();
        $parent = $this->row($props, $this->parentId);

        $this->assertArrayNotHasKey('dueDate', $parent);
        $this->assertArrayNotHasKey('startDate', $parent);
        $this->assertContains($this->childId, $props['subtasksByParent'][(string) $this->parentId] ?? []);

        $child = $props['subtasks'][(string) $this->childId] ?? null;
        $this->assertNotNull($child);
        $this->assertArrayHasKey('dueDate', $child);
        $this->assertArrayHasKey('startDate', $child);
    }

    /**
     * A branch with no dates anywhere in it is listed below the chart, once.
     *
     * ⚠️ "LISTED, ONCE" IS A CLIENT DEDUP NOW — `TimelineHost.tsx`'s "puts a
     * branch with nothing dated under the chart, once"
     * (`__tests__/TimelineHost.test.tsx:450`). The structural fact behind it
     * is that the row itself carries no dates at all and no parent to hang
     * from — which is what makes it a ROOT of the undated pile rather than a
     * child of one.
     */
    public function test_an_undated_branch_is_listed_below_and_only_once(): void
    {
        $props = $this->props();
        $theme = $this->row($props, $this->themeId);

        $this->assertArrayNotHasKey('dueDate', $theme);
        $this->assertArrayNotHasKey('startDate', $theme);

        foreach ($props['subtasksByParent'] as $children) {
            $this->assertNotContains($this->themeId, $children, 'an undated ROOT task must not also be filed as anyone\'s child.');
        }
    }

    // --------------------------------------------------------------- the links

    /**
     * ⚠️ THE ARROWS TRAVEL AS DATA, NOT AS MARKUP. Every one of them is a path
     * between two boxes whose pixel positions only the browser knows, and which
     * move on every zoom step — so the server says WHICH bars are joined and
     * gantt-deps.js says where the line goes.
     */
    /**
     * ⚠️ `violated`/`critical` NO LONGER RIDE ON THIS PAYLOAD. `MineDependencyLink`
     * is `{blocker, blocked}` alone now — `GanttLinks::plan()`/`ganttLinks.ts`'s
     * `plan()` compute the split and the violation CLIENT-SIDE, from this pair
     * plus each end's own dates, already reachable via `props()['tasks']`/
     * `subtasks`. What the wire owes is that the link reaches it at all; the
     * arrow/badge split and the violation arithmetic are pinned twice over —
     * `tests/Unit/Tasks/GanttLinksTest.php` (PHP) and
     * `packages/ui/__tests__/app/mine/ganttLinks.test.ts` (TS), with
     * `tests/Tasks/GanttLayoutAgreesTest.php` proving the two agree.
     */
    public function test_a_link_between_two_drawn_bars_reaches_the_chart(): void
    {
        $blocker = $this->venueId;
        $blocked = $this->dated('Ship the invitations', 8, 10);

        $this->link($blocker, $blocked);

        $this->assertContains(
            ['blocker' => $blocker, 'blocked' => $blocked],
            $this->props()['dependencyLinks']
        );
    }

    /**
     * ⚠️ A NUMBER BECAUSE THERE IS NOWHERE TO POINT. A link to a task with no
     * dates has no bar at the far end, and an arrow to nowhere is worse than a
     * count — it claims a position.
     *
     * ⚠️ THE LINK STILL REACHES THE WIRE — `MineWire::linksAmongKept()` keeps
     * it because the UNDATED end is still a row `tasks` carries; whether it
     * becomes an arrow or the "N more" badge is `GanttLinks::plan()`'s split,
     * pinned by `GanttLinksTest::test_a_link_with_one_end_off_the_chart_is_counted_not_drawn()`
     * and its TS twin.
     */
    public function test_a_link_to_something_not_on_the_chart_is_a_badge(): void
    {
        $blocker = $this->venueId;
        $undated = $this->themeId;

        $this->link($blocker, $undated);

        $this->assertContains(
            ['blocker' => $blocker, 'blocked' => $undated],
            $this->props()['dependencyLinks']
        );
    }

    /**
     * ⚠️ A STATEMENT ABOUT THE DATES, NOT ABOUT THE WORK. Nothing refuses this
     * and nothing is corrected: somebody moved one date and not the other, and
     * the chart's job is to make it visible.
     *
     * ⚠️ `violated` IS COMPUTED CLIENT-SIDE NOW — see the class docblock two
     * tests up. Pinned by `GanttLinksTest::test_a_blocker_ending_on_the_day_its_dependant_starts_is_violated()`
     * and `test_the_violation_reaches_the_arrow()`, plus the TS twin. What
     * this response owes is the link and both ends' contradicting dates.
     */
    public function test_a_link_whose_dates_contradict_it_is_marked_violated(): void
    {
        // Book the venue runs today..+6; this one starts on +2, inside it.
        $blocker = $this->venueId;
        $blocked = $this->dated('Print the menus', 2, 5);

        $this->link($blocker, $blocked);

        $props = $this->props();
        $this->assertContains(['blocker' => $blocker, 'blocked' => $blocked], $props['dependencyLinks']);

        $blockerRow = $this->row($props, $blocker);
        $blockedRow = $this->row($props, $blocked);
        $this->assertGreaterThan(
            $blockedRow['startDate'],
            $blockerRow['dueDate'],
            'the blocker must genuinely still be running when the blocked task starts, or this pins nothing.'
        );
    }

    /**
     * The overlay is rendered even with nothing to put in it: gantt-deps.js
     * finds it by selector, and a live refresh can swap rows in under it.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. `MineTimelineArrows.tsx` is an
     * unconditional sibling of the grid — `TimelineHost.tsx` always mounts
     * it, arrows or none — so there is no server flag "is the overlay there"
     * ever was one thing here: `dependencyLinks` is always a key on this
     * response, empty or not, which is the structural fact behind "the
     * overlay is there before any arrow is". Pinned client-side in
     * `packages/ui/__tests__/app/mine/MineTimelineArrows.test.tsx`'s own
     * `describe('the overlay itself…')`.
     */
    public function test_the_overlay_is_there_before_any_arrow_is(): void
    {
        $this->assertArrayHasKey('dependencyLinks', $this->props());
    }

    // ----------------------------------------------------------- the milestone

    /**
     * ⚠️ `kind` IS THE WIRE'S OWN VERSION OF THE TYPE. `MineTaskRow.kind` is
     * absent for an ordinary task and `'milestone'` for one — the diamond
     * glyph itself is `MineTimelineBar.tsx`'s rendering of it, pinned in its
     * own `describe('milestone — a glyph stands in for the rotated-diamond
     * shape…')`.
     */
    public function test_a_milestone_is_drawn_as_its_own_kind(): void
    {
        DB::table('tasks')
            ->where('title', 'Book the venue')
            ->update(['type' => Task::TYPE_MILESTONE]);

        $row = $this->row($this->props(), $this->venueId);

        $this->assertSame('milestone', $row['kind'] ?? null);
    }

    // ------------------------------------------------------- the critical path

    /**
     * ⚠️ THE ANSWER IS THE SERVER'S AND THE HIGHLIGHT IS THE BROWSER'S. Which
     * tasks have no slack is a backward pass over every dated task and every
     * link on the board; the chart carries the marks whether or not the reader
     * has asked to see them, and one class turns them on. That is what makes
     * this a switch on a toolbar rather than a round trip.
     */
    /**
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. Which tasks have no slack is
     * computed CLIENT-SIDE now — `criticalOf()`
     * (`packages/ui/components/app/mine/criticalPath.ts`), fed `props()['tasks']`/
     * `subtasks`' own dates and `dependencyLinks` — never carried on the wire
     * as a mark on the task or the link, and the on/off toggle is
     * `TimelineHost.tsx`'s own `criticalPathOn` state, remembered client-side
     * (`gantt-critical.js`'s key, per its own docblock). There is no server
     * fact left to assert "marked but off until asked" against; the
     * arithmetic is pinned in `criticalOf()`'s own
     * `__tests__/criticalPath.test.ts` (parity-checked against PHP's
     * `CriticalPathTest.php` via `tests/fixtures/gantt-layout-cases.json`),
     * and the toggle in `MineTimelineBar.test.tsx`'s
     * `describe('critical — always marked in the data, the toggle only
     * changes what is SHOWN')` and `TimelineHost.test.tsx`'s own
     * `describe('the toolbar controls…')`/`'remembers the critical toggle…'`.
     * What this response owes is the link and both ends' dates, which
     * {@see self::test_a_link_whose_dates_contradict_it_is_marked_violated()}
     * already proves reaches the wire.
     */
    public function test_the_path_is_marked_in_the_markup_and_off_until_asked(): void
    {
        $this->markTestSkipped(
            'critical-path marking and its on/off toggle are entirely client-side now, fed by data this file '
            . 'proves reaches the wire elsewhere; see the method docblock for the vitest coverage.'
        );
    }

    /**
     * ⚠️ PREMISE FULLY DIED, NOT MERELY RELOCATED. This docblock described the
     * OLD wire: `critical` merged onto the link payload
     * (`timeline.blade.php:369`'s `$dependencyLinks`). `MineDependencyLink` is
     * `{blocker, blocked}` alone now (`props.ts:962-966`) — nothing computes
     * `critical` server-side to merge, because `criticalOf()` computes it
     * client-side from the bars and the links it is already handed. See the
     * previous method's docblock for where that arithmetic is pinned.
     */
    public function test_a_link_on_the_path_says_so_on_the_wire(): void
    {
        $this->markTestSkipped(
            'the wire no longer carries a `critical` fact to say anything on — see the method docblock.'
        );
    }

    /**
     * A chain that finishes early carries no marks on its links, however long
     * it is — the case that separates a critical path from "the longest chain".
     *
     * ⚠️ PREMISE DIED THE SAME WAY. {@see \SentientOS\Tests\Unit\Tasks\CriticalPathTest}
     * still proves the walk itself; "reaches the page" is no longer a wire
     * fact to prove, since the walk now runs IN the page's own client code
     * over data (`dependencyLinks`, task dates) this file already proves
     * arrives.
     */
    public function test_a_chain_that_finishes_early_is_not_on_the_path(): void
    {
        $this->markTestSkipped(
            'nothing server-side decides this any more; the walk itself is pinned in CriticalPathTest.php and '
            . 'criticalPath.test.ts, both fed by data this file\'s other tests prove reaches the wire.'
        );
    }

    /**
     * ⚠️ A SUMMARY PARENT IS ON THE PATH LIKE ANY OTHER ROW. Its bar is its
     * children's span, so everything that reads dates has to be given the same
     * ones the bar was drawn at — the parent has none of its own, and handing
     * `CriticalPath` a pair of nulls made it skip the row, which silently cut
     * every chain running through a summary in half while the arrows still drew
     * straight through it.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE, same as the three methods above —
     * the walk is client-side now. What is left to assert here is that the
     * WIRE gives the client what the walk needs: the summary parent's own
     * dates absent, and its child's dates (the span a summary bar borrows)
     * present and correctly extended by the fixture's own edit. The walk
     * itself IS pinned client-side, at
     * `packages/ui/__tests__/app/mine/criticalPath.test.ts`, describe
     * block "a summary parent, given its children's borrowed span rather than
     * a pair of nulls": one test hands `criticalOf()` a bar shaped exactly as
     * `TimelineHost.tsx#mineTimelineChart()` builds one for a summary row
     * (its own dates absent, its children's span in their place) sitting in
     * the middle of a zero-slack chain, and asserts all three tasks and both
     * links land on the path; a second test reproduces this method's own
     * historical defect by mutating that same bar to `{ start: null, due:
     * null }` and asserts the chain silently drops to the single task due
     * last — confirmed by hand to go red under that mutation before the test
     * was committed. Between the two, `criticalOf()`'s generic bars-keyed-by-
     * id tests (`describe('criticalOf() answers what the PHP answered')` and
     * its siblings in the same file) and `mineTimelineChart()`'s own summary-
     * span test (`TimelineHost.test.tsx:451-461`, `chart.bars[13]`) is where
     * "a summary parent lands on the critical path" was previously missing.
     */
    public function test_a_summary_parent_can_be_on_the_critical_path(): void
    {
        // "Catering" has no dates and one child running today+2..+4. Give the
        // child the board's last deadline so the branch ends the project.
        DB::table('tasks')
            ->where('title', 'Taste the menu')
            ->update([
                'start_date' => Carbon::today()->addDays(11)->format('Y-m-d'),
                'due_date' => Carbon::today()->addDays(14)->format('Y-m-d'),
            ]);

        $props = $this->props();
        $parent = $this->row($props, $this->parentId);
        $child = $props['subtasks'][(string) $this->childId] ?? null;

        $this->assertArrayNotHasKey('dueDate', $parent);
        $this->assertArrayNotHasKey('startDate', $parent);
        $this->assertNotNull($child);
        $this->assertSame(Carbon::today()->addDays(11)->format('Y-m-d'), $child['startDate'] ?? null);
        $this->assertSame(Carbon::today()->addDays(14)->format('Y-m-d'), $child['dueDate'] ?? null);

        $this->markTestSkipped(
            'whether a summary parent is marked critical is entirely client-side now, and I could not confirm '
            . 'direct vitest coverage of that specific combination — see the method docblock.'
        );
    }

    /**
     * ⚠️ THE WINDOW IS COMPUTED FROM THE SUB-TASKS TOO. It decides whether a
     * bar exists at all — `TimelineWindow::bar()` returns null outside it — and
     * it was built from the top-level rows alone, from before this chart drew
     * sub-tasks. A dated child beyond every top-level date was therefore
     * dropped from the chart and listed under "no due date", which is the one
     * thing this chart promises never to say about work that HAS a date.
     */
    /**
     * ⚠️ THE STRUCTURAL FACT SURVIVES, THE RENDERING QUESTION DOES NOT.
     * `window` — `TimelineWindow::from()`, built (per `SpaceController.php`'s
     * own comment) from `$tasks` AND every kept sub-task's dates — is what
     * decides whether ANY chart, present or future, can place a bar for this
     * child; "listed as having no due date" is `TimelineHost.tsx`'s own
     * undated-pile computation off that same window, unit-tested in its
     * `mineTimelineBarAt`/`mineTimelineChart` suites, but the regression this
     * test exists to pin — a window built from top-level rows alone — is a
     * SERVER fact this response states directly.
     */
    public function test_a_dated_sub_task_beyond_the_top_level_dates_still_gets_a_bar(): void
    {
        DB::table('tasks')
            ->where('title', 'Taste the menu')
            ->update([
                'start_date' => Carbon::today()->addDays(40)->format('Y-m-d'),
                'due_date' => Carbon::today()->addDays(44)->format('Y-m-d'),
            ]);

        $window = $this->props()['window'];

        $this->assertGreaterThanOrEqual(
            Carbon::today()->addDays(44)->startOfDay(),
            Carbon::parse($window['end']),
            'the window must reach at least as far as the sub-task\'s own due date, or no chart could ever bar it.'
        );
    }

    /**
     * ⚠️ THE PILE IS SWAPPED BY A REFRESH, WHICH THIS CHART BECAME A SURFACE
     * FOR when its bars learned to be dragged. `view-refresh.js` replaces the
     * inside of the root and one block matched by `[data-undated-block]`; this
     * pile sits OUTSIDE the root, so without the attribute a task somebody else
     * made undated left the grid and never arrived here.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. `view-refresh.js`'s DOM-patching
     * scheme is what Inertia's own navigation/partial-reload replaces — the
     * whole React tree re-renders from the new page object, so there is no
     * "swap scope" left to carry an attribute for. `TimelineHost.tsx` always
     * renders its undated-pile wrapper, empty or not, pinned in
     * `__tests__/TimelineHost.test.tsx`'s "draws the wrapper even when the
     * pile is empty — `data-undated-block` is a refresh surface" (~line 910).
     */
    public function test_the_undated_pile_is_a_block_a_refresh_can_swap(): void
    {
        $this->markTestSkipped(
            'the DOM-patching "refresh surface" this test pinned is obsolete under Inertia\'s own full re-render; '
            . 'the always-rendered wrapper is pinned client-side — see the method docblock.'
        );
    }

    /**
     * ⚠️ A SUMMARY CLAIMS THE PARENT HAS NO DATES OF ITS OWN, so a parent that
     * HAS them must never be drawn as one — `$barOf()` answers null both for a
     * dateless parent and for one whose dates fall outside the window, and
     * substituting the children's span in the second case hands the critical
     * path dates the task does not have.
     *
     * ⚠️ THIS TEST STILL PASSED AFTER THE FLIP FOR THE WRONG REASON. The old
     * `preg_match` against `is-summary…title="Catering` could never match ANY
     * Inertia response (no such markup exists at all any more), so
     * `assertEmpty($found)` was vacuously true whatever the fixture did — the
     * exact trap this wave exists to close. Converted to the real structural
     * claim: a parent with its OWN dates must carry them on the wire, which
     * is what stops `MineTimelineBar.tsx`/`mineTimelineChart()` from ever
     * treating it as dateless (their own "never a summary" case, pinned in
     * `TimelineHost.test.tsx`'s `mineTimelineChart` suite).
     */
    public function test_a_parent_with_its_own_dates_is_never_a_summary(): void
    {
        DB::table('tasks')->where('title', 'Catering')->update([
            'start_date' => Carbon::today()->addYears(6)->format('Y-m-d'),
            'due_date' => Carbon::today()->addYears(6)->addDays(3)->format('Y-m-d'),
        ]);

        $parent = $this->row($this->props(), $this->parentId);

        $this->assertArrayHasKey('startDate', $parent);
        $this->assertArrayHasKey('dueDate', $parent);
    }

    // ---------------------------------------------------------------- the drag

    /**
     * ⚠️ THE BAR CARRIES BOTH DATES NOW. A drag moves a PAIR and has to know
     * both ends; the timeline's bars carried only the deadline, because nothing
     * there read the start.
     */
    /**
     * ⚠️ THE WIRE FACT BEHIND "BOTH DATES" IS THE ROW ITSELF. `data-start`/
     * `data-gantt-start`/`data-gantt-per` are `MineTimelineBar.tsx`'s own
     * rendering (pinned in its `describe('identity — the same data-* set
     * timeline.blade.php's own bar carries')`, ~line 322); what the wire owes
     * a drag that moves a pair is that the row itself states both ends.
     */
    public function test_a_bar_states_both_of_its_dates(): void
    {
        $venue = $this->row($this->props(), $this->venueId);

        $this->assertArrayHasKey('startDate', $venue);
        $this->assertArrayHasKey('dueDate', $venue);
    }

    /**
     * ⚠️ `canEdit` IS THE WIRE'S OWN GATE. `MineTimelineBar.tsx`'s own
     * `describe('grips — canEdit && !summary && !milestone…')` renders the
     * two grips exactly when the row's `canEdit` is true and it is neither a
     * summary nor a milestone; the structural fact this response owes is that
     * an editable, ordinary, dated row carries `canEdit`.
     */
    public function test_an_editable_bar_offers_two_grips(): void
    {
        $venue = $this->row($this->props(), $this->venueId);

        $this->assertTrue($venue['canEdit'] ?? false);
        $this->assertArrayHasKey('startDate', $venue);
        $this->assertArrayHasKey('dueDate', $venue);
    }

    /**
     * ⚠️ NOT ON A SUMMARY. Its bar is its CHILDREN's span and the parent has no
     * dates of its own — a grip there offers to write dates nobody chose onto a
     * task that deliberately has none. gantt-drag.js refuses it too.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE — the refusal is
     * `MineTimelineBar.tsx`'s own `!summary` term, pinned in its
     * `describe('grips…')`: "are absent on a summary bar — dragging one would
     * invent dates the parent does not have" (~line 267). The structural fact
     * behind "this row is a summary" — no dates of its own — is what
     * {@see self::test_a_parent_with_no_dates_is_a_summary_over_its_children()}
     * already proves reaches the wire.
     */
    public function test_a_summary_offers_no_grip(): void
    {
        $this->markTestSkipped(
            'grip suppression on a summary bar is client-only now (MineTimelineBar.tsx\'s own !summary term); the '
            . 'dateless-parent fact behind it is pinned in test_a_parent_with_no_dates_is_a_summary_over_its_children().'
        );
    }

    /**
     * ⚠️ AND NOT ON A MILESTONE EITHER: it is a moment, its two ends are the
     * same day, and there is nothing to stretch. The body still moves it.
     *
     * ⚠️ `kind` IS THE WIRE FACT; the refusal itself is
     * `MineTimelineBar.tsx`'s own `!milestone` term, pinned in its
     * `describe('milestone…')`: "a milestone never draws grips, whatever
     * canEdit says" (~line 255).
     */
    public function test_a_milestone_offers_no_grip(): void
    {
        DB::table('tasks')
            ->where('title', 'Book the venue')
            ->update(['type' => Task::TYPE_MILESTONE]);

        $venue = $this->row($this->props(), $this->venueId);

        $this->assertSame('milestone', $venue['kind'] ?? null);
    }

    /**
     * A reader who may not edit is offered no gesture at all — the same rule
     * every other write surface in the product follows.
     *
     * ⚠️ THIS TEST STILL PASSED AFTER THE FLIP FOR THE WRONG REASON.
     * `data-resize` never appears in ANY Inertia response — it is Blade
     * markup that no longer exists — so `assertStringNotContainsString`
     * against it was vacuously true whether or not the viewer's grip was
     * ever refused. Converted to the real gate: `canEdit` must be absent from
     * every row a viewer is handed, per `MineTaskRow.canEdit`'s own contract
     * ("omitted on false, not on true").
     */
    public function test_a_reader_who_cannot_edit_is_offered_no_grip(): void
    {
        $props = $this->propsAsViewer('?view=timeline');

        $this->assertNotEmpty($props['tasks']);

        foreach ($props['tasks'] as $task) {
            $this->assertArrayNotHasKey('canEdit', $task, "task {$task['id']} must not offer an edit gesture to a viewer.");
        }
    }

    // ------------------------------------------------------------------ helper

    /**
     * A dated task, at an offset from today.
     */
    private function dated(string $title, int $from, int $to): int
    {
        return (int) $this->tasks->create($this->spaceId, [
            'title' => $title,
            'start_date' => Carbon::today()->addDays($from)->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays($to)->format('Y-m-d'),
        ], (int) $this->owner->id)->id;
    }

    /**
     * ⚠️ WRITTEN THROUGH THE SERVICE, not straight into the table. `link()`
     * refuses a ring and records the event; a raw insert would test a shape
     * nothing in the product can produce.
     */
    private function link(int $blocker, int $blocked): void
    {
        app(\App\Services\TaskDependencyService::class)->link(
            Task::findOrFail($blocked),
            Task::findOrFail($blocker),
            (int) $this->owner->id
        );
    }

    /**
     * What the chart says its arrows are.
     */
    private function linksOn(string $html): array
    {
        $found = [];
        preg_match('~data-gantt-links="([^"]*)"~', $html, $found);

        $this->assertNotEmpty($found, 'The chart states no links at all.');

        return json_decode(htmlspecialchars_decode($found[1], ENT_QUOTES), true) ?: [];
    }

    /**
     * The same page, read by somebody who may look and not touch.
     */
    private function asViewer(string $query): string
    {
        return $this->viewerVisit($query)->getContent();
    }

    /**
     * `asViewer()`'s response, narrowed to its Inertia props.
     *
     * @return array<string, mixed>
     */
    private function propsAsViewer(string $query): array
    {
        return $this->viewerVisit($query)->inertiaProps();
    }

    private function viewerVisit(string $query): \Illuminate\Testing\TestResponse
    {
        $viewer = $this->admin('viewer');

        (new TaskSpaceService($this->access, new TaskNotifier($this->access)))->addMember(
            Space::findOrFail($this->spaceId),
            (int) $viewer->id,
            'viewer',
            (int) $this->owner->id
        );
        $this->access->flush();

        return $this->actingAs($viewer)
            ->get('/spaces/' . $this->spaceId . $query)
            ->assertStatus(200);
    }

    private function gantt(array $query = []): string
    {
        return $this->visit($query)->getContent();
    }

    /**
     * The same request as `gantt()`, narrowed to its Inertia props — the
     * array every converted assertion in this file reads instead of the
     * rendered document. `SpaceController::show()` answers Inertia now, so
     * `getContent()` is the app shell plus a JSON blob; the brief this file
     * was converted under says at length why a substring search over it
     * proves nothing.
     *
     * @param array<string, mixed> $query
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function props(array $query = [], ?User $as = null): array
    {
        return $this->visit($query, $as)->inertiaProps();
    }

    /**
     * @param array<string, mixed> $query
     * @param User|null $as
     * @return \Illuminate\Testing\TestResponse
     */
    private function visit(array $query = [], ?User $as = null): \Illuminate\Testing\TestResponse
    {
        $url = '/spaces/' . $this->spaceId . '?' . http_build_query($query + ['view' => 'timeline']);

        return $this->actingAs($as ?? $this->owner)->get($url)->assertStatus(200);
    }

    /**
     * The ids of every row `props()['tasks']` carries, in wire order.
     *
     * @param array<string, mixed> $props
     * @return array<int, int>
     */
    private function ids(array $props): array
    {
        return array_map('intval', array_column($props['tasks'], 'id'));
    }

    /**
     * One row of `props()['tasks']`, by id.
     *
     * @param array<string, mixed> $props
     * @param int $taskId
     * @return array<string, mixed>
     */
    private function row(array $props, int $taskId): array
    {
        foreach ($props['tasks'] as $task) {
            if ((int) $task['id'] === $taskId) {
                return $task;
            }
        }

        $this->fail("task {$taskId} is not a row in props['tasks'].");
    }
}
