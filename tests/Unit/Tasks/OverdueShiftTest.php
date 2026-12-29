<?php

namespace Tests\Unit\Tasks;

use App\Services\OverdueShift;
use PHPUnit\Framework\TestCase;

/**
 * Sliding a backlog forward without flattening it.
 *
 * Pure — no container, no database — so it runs under the plain PHPUnit
 * harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/OverdueShiftTest.php
 */
final class OverdueShiftTest extends TestCase
{
    /**
     * ⚠️ THE GAPS ARE THE POINT. "Put it all on today" would take a backlog
     * that still holds information — this slipped three weeks ago, that one
     * yesterday — and leave eleven tasks due the same afternoon with no way to
     * tell which was urgent first.
     */
    public function testTheOldestLandsOnTheStartAndTheRestKeepTheirGaps(): void
    {
        // Due 10, 7 and 5 days before 2026-08-25.
        $plan = OverdueShift::plan(
            [1 => '2026-08-15', 2 => '2026-08-18', 3 => '2026-08-20'],
            '2026-08-25'
        );

        $this->assertSame([
            1 => '2026-08-25',
            2 => '2026-08-28',
            3 => '2026-08-30',
        ], $plan);
    }

    public function testStartingTomorrowMovesTheWholeRunOneDayFurther(): void
    {
        $plan = OverdueShift::plan(
            [1 => '2026-08-15', 2 => '2026-08-18', 3 => '2026-08-20'],
            '2026-08-26'
        );

        $this->assertSame([
            1 => '2026-08-26',
            2 => '2026-08-29',
            3 => '2026-08-31',
        ], $plan);
    }

    /**
     * ⚠️ TWO TASKS DUE THE SAME DAY STILL ARE. The offset is from the anchor,
     * not a running counter, so nothing is spread out that was not spread out
     * before.
     */
    public function testTasksThatShareADayStillShareOne(): void
    {
        $plan = OverdueShift::plan(
            [1 => '2026-08-15', 2 => '2026-08-15', 3 => '2026-08-17'],
            '2026-09-01'
        );

        $this->assertSame('2026-09-01', $plan[1]);
        $this->assertSame('2026-09-01', $plan[2]);
        $this->assertSame('2026-09-03', $plan[3]);
    }

    /**
     * ⚠️ THE ANCHOR IS THE EARLIEST DATE, not the first row handed in. Relying
     * on the caller's order would make the answer depend on a query's ORDER BY.
     */
    public function testTheAnchorIsTheEarliestDateWhateverOrderTheyArriveIn(): void
    {
        $forwards = OverdueShift::plan([1 => '2026-08-15', 2 => '2026-08-20'], '2026-08-25');
        $backwards = OverdueShift::plan([2 => '2026-08-20', 1 => '2026-08-15'], '2026-08-25');

        $this->assertSame($forwards[1], $backwards[1]);
        $this->assertSame($forwards[2], $backwards[2]);
        $this->assertSame('2026-08-25', $backwards[1]);
    }

    /**
     * ⚠️ A TASK THAT DOES NOT MOVE IS NOT IN THE PLAN. The caller writes what
     * this returns, so a no-op entry would be a needless write, a needless
     * `updated_at` bump and a needless activity row.
     */
    public function testATaskAlreadyOnItsLandingDayIsNotInThePlan(): void
    {
        $plan = OverdueShift::plan([1 => '2026-08-25', 2 => '2026-08-27'], '2026-08-25');

        $this->assertArrayNotHasKey(1, $plan, 'the anchor is already there');
        $this->assertArrayNotHasKey(2, $plan, 'and so is the one two days after it');
    }

    /**
     * ⚠️ AND ONE THAT WOULD SLIDE BACKWARDS IS LEFT ALONE. Starting far enough
     * ahead can leave part of the set no longer needing to move; dragging those
     * earlier would be this control undoing work nobody asked about.
     */
    public function testNothingIsEverMovedEarlierThanItAlreadyIs(): void
    {
        $plan = OverdueShift::plan([1 => '2026-08-15', 2 => '2026-09-30'], '2026-08-25');

        $this->assertSame('2026-08-25', $plan[1]);
        // 2 was 46 days after the anchor and lands 46 days after the start,
        // which is later than it was — never earlier.
        $this->assertGreaterThanOrEqual('2026-09-30', $plan[2]);
    }

    public function testAnEmptyBacklogIsNoPlanAtAll(): void
    {
        $this->assertSame([], OverdueShift::plan([], '2026-08-25'));
        $this->assertNull(OverdueShift::lastDay([], '2026-08-25'));
    }

    /**
     * ⚠️ AN UNPARSEABLE DATE IS DROPPED, NOT GUESSED AT. This runs over rows
     * from a column that has held whatever four years of installers put there,
     * and a task whose due date cannot be read must not be moved, because there
     * is nothing to say where to.
     */
    public function testARowWithNoReadableDateIsLeftOutEntirely(): void
    {
        $plan = OverdueShift::plan(
            [1 => '2026-08-15', 2 => '', 3 => '   ', 4 => '2026-08-17'],
            '2026-08-25'
        );

        $this->assertSame([1, 4], array_keys($plan));
    }

    /**
     * ⚠️ THE SPAN IS PRESERVED, NOT COMPRESSED — which is why the control says
     * what the last day will be before anybody presses it.
     */
    public function testTheLastDayIsTheFurthestTheRunReaches(): void
    {
        $this->assertSame(
            '2026-08-30',
            OverdueShift::lastDay([1 => '2026-08-15', 2 => '2026-08-20'], '2026-08-25')
        );
    }
}
