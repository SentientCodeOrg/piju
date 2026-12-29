<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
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
 * The timeline, rendered.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\TimelineWindowTest} covers the geometry.
 * This covers the three things only a rendered page can show:
 *
 *  - a dated task gets a bar, and it is the same `data-task-id` row contract
 *    every other view uses, so the drawer opens from here too;
 *  - an UNDATED task is listed under its own heading rather than parked at
 *    today — a chart that invents a date is worse than one that admits it has
 *    none;
 *  - the filters narrow it, like every other view.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimelineViewTest.php
 */
final class TimelineViewTest extends TestCase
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

        $this->tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'start_date' => Carbon::today()->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays(6)->format('Y-m-d'),
            'priority' => 'high',
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Send invitations',
            'due_date' => Carbon::today()->addDays(10)->format('Y-m-d'),
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, ['title' => 'Think about a theme'], (int) $this->owner->id);
    }

    /**
     * ⚠️ CONVERTED FOR THE BOARD FLIP. `tasks-gantt-bar` and the
     * `data-task-id` regex were the Blade chart's own DOM contract — both dead
     * now that `?view=timeline` answers Inertia
     * ({@see \App\Http\Controllers\SpaceController::show()}). What survives
     * structurally is the fact that makes a bar possible at all: the task
     * reaches the `tasks` prop carrying the SAME `id` the drawer opens by on
     * every view, and it carries a date — a row with neither would fall into
     * the undated list instead of getting a bar
     * ({@see self::test_an_undated_task_is_listed_apart_rather_than_placed()}).
     * Whether a bar actually DRAWS from that id, and that clicking it opens
     * the drawer, is `TimelineHost.tsx`'s own client rendering, not covered
     * here.
     */
    public function test_a_dated_task_gets_a_bar_that_opens_the_drawer(): void
    {
        $props = $this->timelineProps();

        $task = collect($props['tasks'])->firstWhere('title', 'Book the venue');
        $this->assertNotNull($task, "a dated task must reach the timeline's own tasks prop, or no bar can be drawn for it.");
        $this->assertIsInt($task['id'], 'the drawer opens off this same id on every view — the row contract this test is about.');
        $this->assertTrue(
            ($task['dueDate'] ?? null) !== null || ($task['startDate'] ?? null) !== null,
            'a row with neither date cannot get a bar and would be listed under the undated heading instead.'
        );
    }

    /**
     * ⚠️ Never parked at today. The reader has to be able to tell which bars
     * were guesses, and the answer is that none of them are.
     *
     * ⚠️ CONVERTED FOR THE REACT TIMELINE. `assertStringContainsString('Think
     * about a theme', $html)` and the `app.no_due_date` check were true of any
     * response naming the task or carrying that translation ANYWHERE in the
     * props JSON `?view=timeline` answers now — and the `tasks-team-heading`
     * class the `beforeChartEnd` split searched for is dead markup, so
     * `strpos` returned `false`, `(int) false` was `0`, and
     * `substr($html, 0, 0)` was always `''`: `assertStringNotContainsString`
     * against an empty string cannot fail. The real claim is on the row
     * itself — a task the server hands over with neither date cannot be given
     * a bar, which is exactly what would park it at today if the client ever
     * tried.
     */
    public function test_an_undated_task_is_listed_apart_rather_than_placed(): void
    {
        $props = $this->timelineProps();

        $task = collect($props['tasks'])->firstWhere('title', 'Think about a theme');
        $this->assertNotNull($task, 'the undated task must still reach the timeline.');
        $this->assertNull($task['dueDate'] ?? null, 'a date-less task must not be handed a due date, or nothing would tell it apart from a real bar.');
        $this->assertNull($task['startDate'] ?? null, 'a date-less task must not be handed a start date, or nothing would tell it apart from a real bar.');
    }

    /**
     * A task with only a deadline has a moment, not a duration — so it is
     * drawn, but as one column.
     *
     * ⚠️ CONVERTED — `assertStringContainsString('Send invitations', $html)`
     * proved only that the title sat somewhere in the props JSON, whether or
     * not the row reached `tasks` with a date to draw a column from. The real
     * claim is the row's own `dueDate`.
     */
    public function test_a_task_with_only_a_due_date_is_still_on_the_chart(): void
    {
        $props = $this->timelineProps();

        $task = collect($props['tasks'])->firstWhere('title', 'Send invitations');
        $this->assertNotNull($task, 'a due-date-only task must still reach the timeline.');
        $this->assertNotNull($task['dueDate'] ?? null, 'a due-date-only task needs a due date on the wire to draw as one column.');
    }

    /**
     * ⚠️ CONVERTED — both halves used to read `$html`, the whole props JSON:
     * the kept task's title is there whether or not the timeline actually
     * kept it (every title always is), and the excluded one's absence from
     * the WHOLE response proved only that it was not quoted anywhere else on
     * the page, never specifically that the filter narrowed the timeline's
     * own `tasks`. Narrowed to that prop, both halves state what the test's
     * name claims.
     */
    public function test_the_filters_narrow_it_like_every_other_view(): void
    {
        $titles = array_column($this->timelineProps(['priority' => 'high'])['tasks'], 'title');

        $this->assertContains('Book the venue', $titles);
        $this->assertNotContains('Send invitations', $titles);
    }

    /**
     * The chart scrolls, the page does not: a chart as wide as a project inside
     * a page that scrolls sideways drags the masthead out of view with it.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. `tasks-timeline-scroll` was a pure
     * DOM/CSS wrapper class with no prop behind it at all — whether the
     * chart's own scroll container exists is entirely `TimelineHost.tsx`'s
     * own markup, decided from no server data. It is covered client-side by
     * resources/js/web/app/mine/__tests__/TimelineHost.test.tsx:532 ("renders
     * the grid inside the scroller, the calendar marker, the today line and
     * one bar per drawn row"), which asserts the same fact against
     * `MINE_TIMELINE_SCROLL_SELECTOR`. Reported per the wave brief's rule 3
     * rather than inventing a structural stand-in for a fact PHP never had.
     */
    public function test_the_chart_carries_its_own_scroller(): void
    {
        $this->markTestSkipped(
            "the Blade 'tasks-timeline-scroll' wrapper has no prop behind it — the scroll container is now "
            . "TimelineHost.tsx's own DOM, covered by "
            . 'resources/js/web/app/mine/__tests__/TimelineHost.test.tsx:532.'
        );
    }

    /**
     * A space where nothing is dated must still render — an empty grid reads as
     * "no scheduled work", a 500 reads as broken.
     *
     * ⚠️ CONVERTED: `tasks-gantt` was the chart's own wrapper class, dead for
     * the same reason as `test_the_chart_carries_its_own_scroller()`'s own
     * docblock. `timelineProps()` asserting `200` IS "still renders"; the task
     * still reaching the `tasks` prop with none of the three dates is the rest
     * of the original claim.
     */
    public function test_a_space_with_nothing_dated_still_renders(): void
    {
        DB::table('tasks')->update(['start_date' => null, 'due_date' => null]);

        $props = $this->timelineProps();

        $this->assertContains('Book the venue', array_column($props['tasks'], 'title'));
    }

    /**
     * `?view=timeline` is Inertia now
     * ({@see \App\Http\Controllers\SpaceController::show()}), so a caller
     * asking what the timeline actually carries reads the props rather than
     * scraping markup that no longer exists on this route. The `getContent()`
     * counterpart this file used to keep around ("its plain substring checks
     * are unaffected by the flip") is gone — every one of those checks was
     * vacuous, over the whole props JSON rather than the `tasks` prop, and has
     * been converted above.
     *
     * @param array<string, string> $query
     * @return array<string, mixed>
     */
    private function timelineProps(array $query = []): array
    {
        $url = '/spaces/' . $this->spaceId . '?' . http_build_query($query + ['view' => 'timeline']);

        return $this->actingAs($this->owner)->get($url)->assertStatus(200)->inertiaProps();
    }
}
