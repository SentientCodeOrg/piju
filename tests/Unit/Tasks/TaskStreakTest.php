<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskStreak;
use PHPUnit\Framework\TestCase;

/**
 * How many buckets in a row a goal has been met, with no clock and no database.
 *
 * ⚠️ EVERY RULE IN TaskStreak's DOCBLOCK IS PINNED HERE, which is the whole
 * reason that class takes the current bucket as an argument rather than asking
 * `now()`. The three that are easy to get subtly wrong — a day still in
 * progress, a goal of nought, a gap of exactly one bucket — are each a test
 * below, and none of them needs an application booted to state.
 *
 * Pure: no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskStreakTest.php
 */
final class TaskStreakTest extends TestCase
{
    /**
     * @param array<string, int> $counts
     * @return array{current: int, longest: int, met: int, current_met: bool}
     */
    private function days(array $counts, int $goal, string $today): array
    {
        return TaskStreak::measure($counts, $goal, $today, TaskStreak::STEP_DAY);
    }

    // -------------------------------------------------- the run ending now

    public function testAnUnbrokenRunEndingTodayIsCounted(): void
    {
        $run = $this->days([
            '2026-08-23' => 5,
            '2026-08-24' => 6,
            '2026-08-25' => 5,
        ], 5, '2026-08-25');

        $this->assertSame(3, $run['current']);
        $this->assertTrue($run['current_met']);
    }

    /**
     * ⚠️ THE RULE MOST LIKELY TO LOOK LIKE A BUG. A day is not over at the
     * moment somebody looks at it: telling a reader at 09:00 that their run
     * ended because they have not closed five tasks yet would be wrong for the
     * rest of the day, every day.
     */
    public function testTodayNotYetMetDoesNotBreakTheRun(): void
    {
        $run = $this->days([
            '2026-08-23' => 5,
            '2026-08-24' => 5,
            '2026-08-25' => 1,
        ], 5, '2026-08-25');

        $this->assertSame(2, $run['current']);
        $this->assertFalse($run['current_met']);
    }

    /**
     * ⚠️ AND IT IS SKIPPED ONCE. Skipping again at the next step would mean a
     * run that survives any number of missed days, which is not a run.
     */
    public function testYesterdayMissedDoesBreakIt(): void
    {
        $run = $this->days([
            '2026-08-22' => 9,
            '2026-08-23' => 9,
            '2026-08-25' => 0,
        ], 5, '2026-08-25');

        $this->assertSame(0, $run['current']);
    }

    public function testADayWithNoEntryAtAllIsAMissedDay(): void
    {
        // ⚠️ AN ABSENCE AND A ZERO ARE THE SAME ANSWER. The series only carries
        // days something happened, so a quiet day is simply not in the map —
        // and a run that treated "not mentioned" as "met" would never end.
        $run = $this->days(['2026-08-20' => 9, '2026-08-25' => 9], 5, '2026-08-25');

        $this->assertSame(1, $run['current']);
        $this->assertSame(1, $run['longest']);
    }

    // ------------------------------------------------------- the best ever

    /**
     * ⚠️ "LONGEST" INCLUDES THE RUN STILL GOING. Excluding the present would
     * show a reader on the best run of their life a smaller number beside it.
     */
    public function testTheLongestRunCountsTheOneStillGoing(): void
    {
        $run = $this->days([
            '2026-08-01' => 5,
            '2026-08-02' => 5,
            '2026-08-23' => 5,
            '2026-08-24' => 5,
            '2026-08-25' => 5,
        ], 5, '2026-08-25');

        $this->assertSame(3, $run['current']);
        $this->assertSame(3, $run['longest']);
    }

    public function testTheLongestRunCanBeInThePast(): void
    {
        $run = $this->days([
            '2026-07-01' => 5,
            '2026-07-02' => 5,
            '2026-07-03' => 5,
            '2026-07-04' => 5,
            '2026-08-25' => 5,
        ], 5, '2026-08-25');

        $this->assertSame(1, $run['current']);
        $this->assertSame(4, $run['longest']);
    }

    public function testNothingEverFinishedIsNoRunAtAll(): void
    {
        $run = $this->days([], 5, '2026-08-25');

        $this->assertSame(0, $run['current']);
        $this->assertSame(0, $run['longest']);
        $this->assertSame(0, $run['met']);
        $this->assertFalse($run['current_met']);
    }

    // ------------------------------------------------------------ the goal

    /**
     * ⚠️ A GOAL OF NOUGHT IS REFUSED, NOT HONOURED. Every day that has ever
     * existed meets it, so a run would stretch as far back as the product does
     * and every badge would be earned on the first load — true numbers that
     * mean nothing. The floor is 1, here as well as in TaskGoals::clamp().
     */
    public function testAGoalOfNoughtIsTreatedAsOne(): void
    {
        $counts = ['2026-08-24' => 1, '2026-08-25' => 1];

        $this->assertSame(
            $this->days($counts, 1, '2026-08-25'),
            $this->days($counts, 0, '2026-08-25')
        );
        $this->assertSame(
            $this->days($counts, 1, '2026-08-25'),
            $this->days($counts, -4, '2026-08-25')
        );
    }

    public function testADayShortOfTheGoalIsNotAMetDay(): void
    {
        $run = $this->days(['2026-08-24' => 4, '2026-08-25' => 5], 5, '2026-08-25');

        $this->assertSame(1, $run['current']);
        $this->assertSame(1, $run['met']);
    }

    // ----------------------------------------------------------- the weeks

    /**
     * ⚠️ THE CLASS KNOWS NOTHING ABOUT WEEKS beyond the step. The caller
     * buckets — which day a week starts on is a locale question Carbon answers
     * — and a second answer to it living in TaskStreak is how the two come to
     * disagree.
     */
    public function testWeeksStepSevenDays(): void
    {
        $run = TaskStreak::measure([
            '2026-08-10' => 30,
            '2026-08-17' => 30,
            '2026-08-24' => 30,
        ], 25, '2026-08-24', TaskStreak::STEP_WEEK);

        $this->assertSame(3, $run['current']);
        $this->assertSame(3, $run['longest']);
    }

    public function testAWeekMissedBreaksTheWeeklyRun(): void
    {
        $run = TaskStreak::measure([
            '2026-08-03' => 30,
            '2026-08-17' => 30,
            '2026-08-24' => 30,
        ], 25, '2026-08-24', TaskStreak::STEP_WEEK);

        $this->assertSame(2, $run['current']);
        $this->assertSame(2, $run['longest']);
    }

    // ------------------------------------------------------------ the edges

    /**
     * ⚠️ SUMMER TIME MUST NOT COST A DAY. `strtotime('2026-03-29 +1 day')`
     * crosses the hour Europe/Rome loses and can land back on the same date,
     * which would make a run through the last Sunday in March count one day
     * twice and then stop. The arithmetic is anchored at noon for exactly this.
     */
    public function testARunSurvivesTheSpringClockChange(): void
    {
        $run = $this->days([
            '2026-03-28' => 5,
            '2026-03-29' => 5,
            '2026-03-30' => 5,
        ], 5, '2026-03-30');

        $this->assertSame(3, $run['current']);
    }

    /**
     * And the autumn one, where the day is 25 hours long.
     */
    public function testARunSurvivesTheAutumnClockChange(): void
    {
        $run = $this->days([
            '2026-10-24' => 5,
            '2026-10-25' => 5,
            '2026-10-26' => 5,
        ], 5, '2026-10-26');

        $this->assertSame(3, $run['current']);
    }

    public function testARunSurvivesTheTurnOfTheYear(): void
    {
        $run = $this->days([
            '2025-12-30' => 5,
            '2025-12-31' => 5,
            '2026-01-01' => 5,
        ], 5, '2026-01-01');

        $this->assertSame(3, $run['current']);
    }

    // ------------------------------------------------------------ grace days

    /**
     * @param array<string, int> $counts
     * @return array{current: int, longest: int, met: int, current_met: bool}
     */
    private function graced(array $counts, int $goal, string $today, int $grace): array
    {
        return TaskStreak::measure($counts, $goal, $today, TaskStreak::STEP_DAY, $grace);
    }

    /**
     * ⚠️ THE WHOLE FEATURE IN ONE TEST. The same six days answer 2 with no
     * grace and 5 with one day of it — and 5, not 6, because the forgiven day
     * keeps the run alive without counting as a day the goal was met.
     */
    public function testOneBlankDayIsForgivenAndCountsForNothing(): void
    {
        $counts = [
            '2026-08-20' => 5,
            '2026-08-21' => 5,
            '2026-08-22' => 5,
            // 2026-08-23 blank
            '2026-08-24' => 5,
            '2026-08-25' => 5,
        ];

        $this->assertSame(2, $this->graced($counts, 5, '2026-08-25', 0)['current']);
        $this->assertSame(5, $this->graced($counts, 5, '2026-08-25', 1)['current']);
    }

    /**
     * ⚠️ AND IT BUYS EXACTLY WHAT IT SAYS. Two blanks against one day of grace
     * still ends the run; the second day of grace is what carries it.
     */
    public function testGraceDoesNotStretchToOneMoreBlankThanItBought(): void
    {
        $counts = [
            '2026-08-20' => 5,
            '2026-08-21' => 5,
            // 2026-08-22 and 2026-08-23 blank
            '2026-08-24' => 5,
            '2026-08-25' => 5,
        ];

        $this->assertSame(2, $this->graced($counts, 5, '2026-08-25', 1)['current']);
        $this->assertSame(4, $this->graced($counts, 5, '2026-08-25', 2)['current']);
    }

    /**
     * ⚠️ "A DAY A WEEK" MEANS A ROLLING SEVEN, NOT A CALENDAR WEEK — which is
     * what keeps this class knowing nothing about which day a week starts on.
     * The two blanks here are exactly seven buckets apart, so the first has
     * fallen out of the window by the time the second is judged and both are
     * forgiven on an allowance of one.
     */
    public function testTheAllowanceRefillsAfterSevenBuckets(): void
    {
        $counts = [
            '2026-08-15' => 5,
            '2026-08-16' => 5,
            // 2026-08-17 blank — seven buckets before 2026-08-24
            '2026-08-18' => 5,
            '2026-08-19' => 5,
            '2026-08-20' => 5,
            '2026-08-21' => 5,
            '2026-08-22' => 5,
            '2026-08-23' => 5,
            // 2026-08-24 blank
            '2026-08-25' => 5,
        ];

        $this->assertSame(9, $this->graced($counts, 5, '2026-08-25', 1)['current']);
    }

    /**
     * ⚠️ THE SKIP IS FREE, AND THIS IS WHERE THAT SHOWS. Today is blank and
     * yesterday is blank: if the day in progress were charged to the allowance
     * the single grace day would be spent before yesterday was reached and the
     * run would be nought. It is spent on yesterday instead.
     */
    public function testTheDayInProgressIsNotChargedToTheAllowance(): void
    {
        $counts = [
            '2026-08-21' => 5,
            '2026-08-22' => 5,
            '2026-08-23' => 5,
            // 2026-08-24 blank, and today is blank too
        ];

        $this->assertSame(0, $this->graced($counts, 5, '2026-08-25', 0)['current']);
        $this->assertSame(3, $this->graced($counts, 5, '2026-08-25', 1)['current']);
    }

    /**
     * ⚠️ THE LONGEST RUN HONOURS IT TOO. Two runs of three and two, with one
     * blank between them, are one run of five once that blank is forgiven —
     * and a reader whose current run and best run were measured by different
     * rules would be shown a "best" smaller than the one beside it.
     */
    public function testTheLongestRunIsMeasuredWithTheSameAllowance(): void
    {
        $counts = [
            '2026-08-01' => 5,
            '2026-08-02' => 5,
            '2026-08-03' => 5,
            // 2026-08-04 blank
            '2026-08-05' => 5,
            '2026-08-06' => 5,
        ];

        $this->assertSame(3, $this->graced($counts, 5, '2026-08-20', 0)['longest']);
        $this->assertSame(5, $this->graced($counts, 5, '2026-08-20', 1)['longest']);
    }

    /**
     * ⚠️ `met` IS THE ONE NUMBER GRACE MUST NOT MOVE. It counts days the goal
     * was actually met and backs the `goal_days` badge family; forgiving a
     * blank day there would earn an award for not working.
     */
    public function testGraceNeverChangesHowOftenTheGoalWasMet(): void
    {
        $counts = [
            '2026-08-20' => 5,
            '2026-08-21' => 5,
            '2026-08-22' => 5,
            // 2026-08-23 blank
            '2026-08-24' => 5,
            '2026-08-25' => 5,
        ];

        $this->assertSame(5, $this->graced($counts, 5, '2026-08-25', 0)['met']);
        $this->assertSame(5, $this->graced($counts, 5, '2026-08-25', 3)['met']);
    }

    /**
     * ⚠️ AN ALLOWANCE AS BIG AS THE WINDOW WOULD FORGIVE EVERY BUCKET, and the
     * walk backwards would never reach one it had to stop at — it would run out
     * through a history that does not exist. The clamp is what terminates it,
     * so this test is about the loop and not about taste.
     */
    public function testAnAbsurdAllowanceIsClampedAndTheWalkStillEnds(): void
    {
        $run = $this->graced([], 5, '2026-08-25', 99);

        $this->assertSame(0, $run['current']);
        $this->assertSame(0, $run['longest']);
    }

    /**
     * ⚠️ AND NOUGHT IS THE ARITHMETIC THAT SHIPPED FIRST. Stated as its own
     * test because every existing case above passes no allowance at all, so
     * nothing else would notice if the default stopped being inert.
     */
    public function testNoAllowanceIsTheSameAsBeforeGraceExisted(): void
    {
        $counts = [
            '2026-08-22' => 5,
            // 2026-08-23 blank
            '2026-08-24' => 5,
            '2026-08-25' => 5,
        ];

        $this->assertSame(
            $this->days($counts, 5, '2026-08-25'),
            $this->graced($counts, 5, '2026-08-25', 0)
        );
    }
}
