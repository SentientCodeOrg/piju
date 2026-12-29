<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\GanttLinks;
use PHPUnit\Framework\TestCase;

/**
 * Which dependency links a Gantt can draw, and which it can only count.
 *
 * ⚠️ THE SPLIT IS THE FEATURE. An arrow may only point at something that is
 * drawn — a link to a task on another board, or to one whose dates put it
 * outside the window, has nowhere to land — and an arrow to nowhere is worse
 * than a number, because it claims a position. Everything here is about that
 * boundary and about the one fact the chart adds on top of it: whether a link
 * contradicts its own dates.
 *
 * ⚠️ PHPUnit's OWN TestCase, not the application's. Nothing here reads
 * `app()`, `config()` or `__()`, so booting the framework to answer arithmetic
 * would be the container per test for nothing — the rule
 * {@see \Tests\UnitTestCase} states, and the one
 * {@see TimelineWindowTest} beside it already follows.
 */
final class GanttLinksTest extends TestCase
{
    /** A day range, as the chart states one. */
    private function bar(string $start, string $due): array
    {
        return ['start' => $start, 'due' => $due];
    }

    // ------------------------------------------------------------- the arrows

    public function test_a_link_between_two_drawn_bars_is_an_arrow(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-03'), 2 => $this->bar('2026-09-05', '2026-09-08')],
            [['blocker' => 1, 'blocked' => 2]]
        );

        $this->assertSame(
            [['from' => 1, 'to' => 2, 'violated' => false]],
            $plan['arrows']
        );
        $this->assertSame([], $plan['more']);
    }

    /**
     * ⚠️ COUNTED AGAINST THE END THAT IS ON THE CHART, and only that end. The
     * far task may be one this reader cannot open at all; the badge says there
     * is something to open the drawer for, and nothing about what.
     */
    public function test_a_link_with_one_end_off_the_chart_is_counted_not_drawn(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-03')],
            [['blocker' => 1, 'blocked' => 99], ['blocker' => 98, 'blocked' => 1]]
        );

        $this->assertSame([], $plan['arrows']);
        $this->assertSame([1 => 2], $plan['more']);
    }

    public function test_a_link_with_neither_end_on_the_chart_says_nothing(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-03')],
            [['blocker' => 98, 'blocked' => 99]]
        );

        $this->assertSame([], $plan['arrows']);
        $this->assertSame([], $plan['more']);
    }

    /**
     * ⚠️ AN ARROW LEAVING A BAR AND ARRIVING BACK AT IT reads as a rendering
     * fault rather than as bad data, and would be reported as one. The service
     * refuses to write such a row; this is what happens if one ever exists.
     */
    public function test_a_row_pointing_at_itself_is_neither_drawn_nor_counted(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-03')],
            [['blocker' => 1, 'blocked' => 1]]
        );

        $this->assertSame([], $plan['arrows']);
        $this->assertSame([], $plan['more']);
    }

    public function test_the_same_edge_twice_is_one_arrow(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-03'), 2 => $this->bar('2026-09-05', '2026-09-08')],
            [['blocker' => 1, 'blocked' => 2], ['blocker' => 1, 'blocked' => 2]]
        );

        $this->assertCount(1, $plan['arrows']);
    }

    /**
     * ⚠️ PAST THE CEILING AN EDGE IS COUNTED, NOT DROPPED. What the constant
     * bounds is the SVG — every arrow is two forced layouts per zoom step — and
     * a reader must never lose the fact that a link exists because a chart
     * decided it had drawn enough of them.
     */
    public function test_past_the_ceiling_the_rest_are_counted_at_both_ends(): void
    {
        $bars = [];
        $links = [];

        for ($i = 1; $i <= GanttLinks::MAX_ARROWS + 2; $i++) {
            $bars[$i] = $this->bar('2026-09-01', '2026-09-03');
            $bars[$i + 10000] = $this->bar('2026-09-05', '2026-09-08');
            $links[] = ['blocker' => $i, 'blocked' => $i + 10000];
        }

        $plan = GanttLinks::plan($bars, $links);

        $this->assertCount(GanttLinks::MAX_ARROWS, $plan['arrows']);
        $this->assertSame(2 * 2, array_sum($plan['more']), 'The spilled edges were not counted at both ends.');
    }

    // ----------------------------------------------------------- the violation

    /**
     * A blocker must FINISH before the thing it blocks may START — so the same
     * day is already too late: a task cannot begin on the morning its blocker
     * is still being finished.
     */
    public function test_a_blocker_ending_on_the_day_its_dependant_starts_is_violated(): void
    {
        $this->assertTrue(GanttLinks::violates(
            $this->bar('2026-09-01', '2026-09-05'),
            $this->bar('2026-09-05', '2026-09-09')
        ));

        $this->assertFalse(GanttLinks::violates(
            $this->bar('2026-09-01', '2026-09-04'),
            $this->bar('2026-09-05', '2026-09-09')
        ));
    }

    /**
     * ⚠️ A ONE-DATE TASK IS A MOMENT AT THAT DATE, the reading
     * TimelineWindow::bar() already makes. Both ends of the comparison fall
     * back to whichever date the task has.
     */
    public function test_a_task_with_only_one_date_is_a_moment_at_it(): void
    {
        $this->assertTrue(GanttLinks::violates(
            ['start' => null, 'due' => '2026-09-05'],
            ['start' => null, 'due' => '2026-09-05']
        ));

        $this->assertFalse(GanttLinks::violates(
            ['start' => null, 'due' => '2026-09-04'],
            ['start' => '2026-09-05', 'due' => null]
        ));
    }

    public function test_a_dateless_end_cannot_contradict_anything(): void
    {
        $this->assertFalse(GanttLinks::violates(
            ['start' => null, 'due' => null],
            $this->bar('2026-09-05', '2026-09-09')
        ));
    }

    public function test_the_violation_reaches_the_arrow(): void
    {
        $plan = GanttLinks::plan(
            [1 => $this->bar('2026-09-01', '2026-09-09'), 2 => $this->bar('2026-09-05', '2026-09-08')],
            [['blocker' => 1, 'blocked' => 2]]
        );

        $this->assertTrue($plan['arrows'][0]['violated']);
    }
}
