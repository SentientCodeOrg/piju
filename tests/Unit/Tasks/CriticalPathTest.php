<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\CriticalPath;
use PHPUnit\Framework\TestCase;

/**
 * Which work cannot slip without moving the end of the project.
 *
 * ⚠️ THE CASES THAT MATTER ARE THE ONES WHERE THE OBVIOUS ANSWER IS WRONG. "The
 * longest chain of dependencies" is what everybody means by a critical path and
 * it is not what one is: a long chain finishing a fortnight early is not
 * critical, and a two-task chain landing on the last day is. Every test here is
 * about float rather than length.
 *
 * ⚠️ AND THE DATES ARE FIXED, which is not what a textbook CPM assumes. Nothing
 * here schedules anything — a task has the dates somebody gave it — so the walk
 * is a backward pass only, and the question is what those dates already imply.
 *
 * ⚠️ PHPUnit's OWN TestCase: nothing here reads `app()`, `config()` or `__()`,
 * so booting the framework to answer arithmetic would be the container per test
 * for nothing. {@see \App\Services\CriticalPath}.
 */
final class CriticalPathTest extends TestCase
{
    /** @return array{start: string, due: string} */
    private function bar(string $start, string $due): array
    {
        return ['start' => $start, 'due' => $due];
    }

    /**
     * @param array<int, array<int, int>> $pairs
     * @return array<int, array{blocker: int, blocked: int}>
     */
    private function links(array $pairs): array
    {
        return array_map(
            static fn (array $pair): array => ['blocker' => $pair[0], 'blocked' => $pair[1]],
            $pairs
        );
    }

    // ------------------------------------------------------------- the length

    /**
     * ⚠️ THE CASE THAT DEFINES THE FEATURE. Two chains, one long and finishing
     * early, one short and landing on the last day. "Longest chain" marks the
     * wrong one; float marks the right one.
     */
    public function test_a_long_chain_that_finishes_early_is_not_the_critical_path(): void
    {
        $bars = [
            // Four tasks, September 1st to the 8th, all linked, done early.
            1 => $this->bar('2026-09-01', '2026-09-02'),
            2 => $this->bar('2026-09-03', '2026-09-04'),
            3 => $this->bar('2026-09-05', '2026-09-06'),
            4 => $this->bar('2026-09-07', '2026-09-08'),
            // One task nobody depends on, finishing last.
            9 => $this->bar('2026-09-01', '2026-09-20'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2], [2, 3], [3, 4]]));

        $this->assertSame([9], array_keys($path['tasks']));
        $this->assertSame([], $path['links']);
    }

    public function test_a_tight_chain_landing_on_the_last_day_is_the_critical_path(): void
    {
        $bars = [
            1 => $this->bar('2026-09-01', '2026-09-03'),
            2 => $this->bar('2026-09-04', '2026-09-06'),
            3 => $this->bar('2026-09-07', '2026-09-10'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2], [2, 3]]));

        $this->assertEqualsCanonicalizing([1, 2, 3], array_keys($path['tasks']));
        $this->assertEqualsCanonicalizing(['1:2', '2:3'], array_keys($path['links']));
    }

    /**
     * ⚠️ SLACK ANYWHERE BREAKS THE CHAIN BEHIND IT. The last task is still
     * critical — it ends the project — but everything upstream of a gap has
     * room to move, and saying otherwise would be the marker lying about the
     * one thing it is for.
     */
    public function test_slack_inside_a_chain_lets_everything_before_it_go(): void
    {
        $bars = [
            1 => $this->bar('2026-09-01', '2026-09-03'),
            // A week of nothing between the first task and the second.
            2 => $this->bar('2026-09-14', '2026-09-16'),
            3 => $this->bar('2026-09-17', '2026-09-20'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2], [2, 3]]));

        $this->assertEqualsCanonicalizing([2, 3], array_keys($path['tasks']));
        $this->assertSame(['2:3'], array_keys($path['links']));
    }

    // -------------------------------------------------------------- the edges

    /**
     * ⚠️ BOTH ENDS CRITICAL IS NOT ENOUGH FOR THE EDGE. Two tasks can each be
     * critical through different chains and be joined by a link with slack in
     * it; drawing that as part of the path would say the slack is not there.
     */
    public function test_a_slack_link_between_two_critical_tasks_is_not_on_the_path(): void
    {
        $bars = [
            1 => $this->bar('2026-09-01', '2026-09-03'),
            2 => $this->bar('2026-09-04', '2026-09-20'),
            // Critical because it ends last; linked to 1 with a fortnight spare.
            3 => $this->bar('2026-09-18', '2026-09-20'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2], [1, 3]]));

        $this->assertArrayHasKey(1, $path['tasks']);
        $this->assertArrayHasKey(2, $path['tasks']);
        $this->assertArrayHasKey('1:2', $path['links']);
        $this->assertArrayNotHasKey('1:3', $path['links'], 'A link with slack was drawn on the path.');
    }

    public function test_two_equally_tight_successors_are_both_on_the_path(): void
    {
        $bars = [
            1 => $this->bar('2026-09-01', '2026-09-03'),
            2 => $this->bar('2026-09-04', '2026-09-10'),
            3 => $this->bar('2026-09-04', '2026-09-10'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2], [1, 3]]));

        $this->assertEqualsCanonicalizing(['1:2', '1:3'], array_keys($path['links']));
    }

    // --------------------------------------------------------- the edge cases

    /**
     * ⚠️ THE DEFINITION DOING ITS JOB, not a hole in it. The last thing to
     * finish is by construction the thing whose slip moves the end — and it is
     * also why this is a control the reader turns ON rather than something the
     * chart arrives with.
     */
    public function test_on_a_board_with_no_links_whatever_ends_last_is_critical(): void
    {
        $path = CriticalPath::of([
            1 => $this->bar('2026-09-01', '2026-09-03'),
            2 => $this->bar('2026-09-01', '2026-09-09'),
            3 => $this->bar('2026-09-01', '2026-09-09'),
        ], []);

        $this->assertEqualsCanonicalizing([2, 3], array_keys($path['tasks']));
    }

    /**
     * ⚠️ A LINK WHOSE DATES CONTRADICT IT STILL ANSWERS. The blocker finishes
     * after its dependant begins — somebody moved one date and not the other —
     * and the float is negative, which is critical and then some. It is already
     * drawn as a red arrow; this must not be confused by it, and must not hang.
     */
    public function test_a_violated_link_is_critical_rather_than_confusing(): void
    {
        $bars = [
            1 => $this->bar('2026-09-01', '2026-09-20'),
            2 => $this->bar('2026-09-05', '2026-09-08'),
        ];

        $path = CriticalPath::of($bars, $this->links([[1, 2]]));

        $this->assertArrayHasKey(1, $path['tasks']);
    }

    /**
     * A task with only one date is a moment at that date — the same reading
     * TimelineWindow::bar() draws and GanttLinks::violates() compares. A third
     * reading here would put the path on a different set of tasks from the
     * arrows over it.
     */
    public function test_a_one_date_task_is_a_moment_at_that_date(): void
    {
        $path = CriticalPath::of([
            1 => ['start' => null, 'due' => '2026-09-03'],
            2 => ['start' => '2026-09-04', 'due' => null],
        ], $this->links([[1, 2]]));

        $this->assertEqualsCanonicalizing([1, 2], array_keys($path['tasks']));
        $this->assertSame(['1:2'], array_keys($path['links']));
    }

    public function test_a_task_that_is_not_on_the_chart_is_not_in_the_graph(): void
    {
        $path = CriticalPath::of(
            [1 => $this->bar('2026-09-01', '2026-09-03')],
            $this->links([[1, 99], [98, 1]])
        );

        $this->assertSame([1], array_keys($path['tasks']));
        $this->assertSame([], $path['links']);
    }

    public function test_a_row_pointing_at_itself_is_ignored(): void
    {
        $path = CriticalPath::of(
            [1 => $this->bar('2026-09-01', '2026-09-03')],
            $this->links([[1, 1]])
        );

        $this->assertSame([1], array_keys($path['tasks']));
        $this->assertSame([], $path['links']);
    }

    /**
     * ⚠️ NOTHING RATHER THAN HALF A PATH. Past the ceiling the honest answer is
     * to mark nothing: half a critical path is a claim about work that is not
     * true, and it would be indistinguishable on screen from a real one.
     */
    public function test_past_the_ceiling_it_marks_nothing_at_all(): void
    {
        $bars = [1 => $this->bar('2026-09-01', '2026-09-03')];
        $links = array_fill(0, CriticalPath::MAX_EDGES + 1, ['blocker' => 1, 'blocked' => 1]);

        $path = CriticalPath::of($bars, $links);

        $this->assertSame([], $path['tasks']);
        $this->assertSame([], $path['links']);
    }

    public function test_a_chart_with_nothing_dated_has_no_path(): void
    {
        $this->assertSame(
            ['tasks' => [], 'links' => []],
            CriticalPath::of([1 => ['start' => null, 'due' => null]], [])
        );
    }
}
