<?php

namespace Tests\Unit\Tasks;

use App\Services\DayAgenda;
use App\Services\TaskComposeDefaults;
use PHPUnit\Framework\TestCase;

/**
 * When one reader's day starts and ends.
 *
 * Decision 3 of dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md: ONE
 * preference driving BOTH the agenda's folds and the planner's frame. What is
 * pinned here is the RESOLUTION — the pure half, which is where the mistakes
 * are:
 *
 *   1. **Absent is not nought.** No row, no columns, or a pair that does not
 *      make a window falls through to `DayAgenda`'s own constants. A stored 0
 *      is a real answer (a day beginning at midnight) and must stay tellable
 *      from "nobody has chosen" — the same distinction `TaskGoals` draws, for
 *      the same reason.
 *   2. **Half a window is no window.** A start with no end is not a working
 *      day; nothing could draw it and every reader afterwards would be
 *      guessing which half was meant.
 *   3. **Minutes and hours are two questions.** The frame counts in minutes so
 *      the planner can honestly say "free before 17:30"; the grid is ruled in
 *      whole hours, so the same window also has a first and a last ROW.
 *
 * Pure: no container, no database, no clock.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/WorkingWindowTest.php
 */
final class WorkingWindowTest extends TestCase
{
    /** The product's own day, which everybody starts on. */
    private const DEFAULT_START = DayAgenda::DEFAULT_FIRST_HOUR * 60;
    private const DEFAULT_END = DayAgenda::LATE_MINUTES;

    public function testNobodyHasChosenMeansTheModulesOwnDay(): void
    {
        $window = TaskComposeDefaults::window(null, null);

        $this->assertFalse($window['chosen']);
        $this->assertSame(self::DEFAULT_START, $window['start']);
        $this->assertSame(self::DEFAULT_END, $window['end']);
        $this->assertSame(DayAgenda::DEFAULT_FIRST_HOUR, $window['firstHour']);
        $this->assertSame(DayAgenda::DEFAULT_LAST_HOUR, $window['lastHour']);
    }

    public function testAChosenWindowIsTheAnswer(): void
    {
        $window = TaskComposeDefaults::window(9 * 60, 17 * 60);

        $this->assertTrue($window['chosen']);
        $this->assertSame(540, $window['start']);
        $this->assertSame(1020, $window['end']);
        $this->assertSame(9, $window['firstHour']);
        // ⚠️ THE END IS EXCLUSIVE, so 17:00 draws the 16:00 row last — the same
        // half-open convention DayAgenda::LATE_MINUTES already uses.
        $this->assertSame(16, $window['lastHour']);
    }

    /**
     * ⚠️ MIDNIGHT IS A REAL START, AND A FALSY ONE. `0` for "my day begins at
     * midnight" would be swallowed by any `?:` or `|| default` on the way
     * through, and the reader would silently be put back on 08:00.
     */
    public function testADayBeginningAtMidnightIsChosenRatherThanUnset(): void
    {
        $window = TaskComposeDefaults::window(0, 12 * 60);

        $this->assertTrue($window['chosen']);
        $this->assertSame(0, $window['start']);
        $this->assertSame(0, $window['firstHour']);
        $this->assertSame(11, $window['lastHour']);
    }

    /**
     * ⚠️ AND MIDNIGHT IS A REAL END. 1440 is the value the "Midnight" row on
     * the settings tab stores — there is no hour called 24 on a clock, which is
     * exactly why the column holds minutes rather than an hour.
     */
    public function testADayRunningToMidnightDrawsTheLastRowOfTheDay(): void
    {
        $window = TaskComposeDefaults::window(9 * 60, TaskComposeDefaults::DAY_MINUTES);

        $this->assertTrue($window['chosen']);
        $this->assertSame(1440, $window['end']);
        $this->assertSame(DayAgenda::LAST_HOUR_OF_DAY, $window['lastHour']);
    }

    /**
     * ⚠️ HALF A WINDOW IS NO WINDOW, in either direction.
     */
    public function testOneEndAloneFallsBackToTheModulesOwnDay(): void
    {
        foreach ([[9 * 60, null], [null, 17 * 60]] as [$start, $end]) {
            $window = TaskComposeDefaults::window($start, $end);

            $this->assertFalse($window['chosen']);
            $this->assertSame(self::DEFAULT_START, $window['start']);
            $this->assertSame(self::DEFAULT_END, $window['end']);
        }
    }

    /**
     * ⚠️ A PAIR NOTHING COULD DRAW IS "NOBODY HAS CHOSEN", not an error and not
     * a clamp. The column is an int a console or a hand-edited row can put
     * anything in; refusing here would be a 500 on My Tasks for the one reader
     * whose row is odd, and clamping would invent a day they never asked for.
     */
    public function testAPairThatIsNotAWindowIsNotAChoice(): void
    {
        foreach ([
            'an end before its start' => [17 * 60, 9 * 60],
            'an end equal to its start' => [9 * 60, 9 * 60],
            'a negative start' => [-60, 17 * 60],
            'an end past midnight' => [9 * 60, 1441],
        ] as $name => [$start, $end]) {
            $window = TaskComposeDefaults::window($start, $end);

            $this->assertFalse($window['chosen'], "{$name} was accepted as a window");
            $this->assertSame(self::DEFAULT_START, $window['start'], $name);
            $this->assertSame(self::DEFAULT_END, $window['end'], $name);
        }
    }

    /**
     * ⚠️ THE STORED VALUE IS READ THE WAY EVERY OTHER COLUMN ON THIS ROW IS:
     * numerically, not with `is_int`. Drivers hand integers back as strings and
     * the form posts them as strings, so a strict test would drop every window
     * the moment it was read back.
     */
    public function testAStoredPairIsReadWhateverShapeTheDriverHandsBack(): void
    {
        $this->assertSame(540, TaskComposeDefaults::windowStartOrNull('540', '1020'));
        $this->assertSame(1020, TaskComposeDefaults::windowEndOrNull('540', '1020'));

        // …and a pair that is not a window is null at BOTH ends, so a caller
        // cannot end up holding one half of one.
        $this->assertNull(TaskComposeDefaults::windowStartOrNull('1020', '540'));
        $this->assertNull(TaskComposeDefaults::windowEndOrNull('1020', '540'));
        $this->assertNull(TaskComposeDefaults::windowStartOrNull('540', null));
        $this->assertNull(TaskComposeDefaults::windowEndOrNull(null, '1020'));
        $this->assertNull(TaskComposeDefaults::windowStartOrNull('nine', 'five'));
    }

    /**
     * ⚠️ A START INSIDE AN HOUR STILL DRAWS THAT HOUR'S ROW. The grid is ruled
     * in whole hours; the MINUTES stay exact for the planner's capacity line,
     * which counts in them and can honestly say "free before 17:30". Two
     * questions, and the answer to one is not the answer to the other — the
     * settings tab only offers whole hours, so in practice they agree.
     */
    public function testHalfHoursFloorToTheRowTheyTouch(): void
    {
        $window = TaskComposeDefaults::window((8 * 60) + 30, (17 * 60) + 30);

        $this->assertSame(510, $window['start']);
        $this->assertSame(1050, $window['end']);
        $this->assertSame(8, $window['firstHour']);
        // 17:30 is inside the 17:00 row, so that row is drawn.
        $this->assertSame(17, $window['lastHour']);
    }

    /**
     * ⚠️ A ONE-MINUTE WINDOW IS ONE ROW, NEVER NONE. `lastHour` is floored at
     * `firstHour` so the grid always has something to draw, which is what lets
     * DayAgenda take the pair without a second guard of its own.
     */
    public function testTheShortestWindowIsStillARow(): void
    {
        $window = TaskComposeDefaults::window(9 * 60, (9 * 60) + 1);

        $this->assertSame(9, $window['firstHour']);
        $this->assertSame(9, $window['lastHour']);
    }
}
