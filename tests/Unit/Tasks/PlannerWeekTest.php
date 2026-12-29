<?php

namespace Tests\Unit\Tasks;

use App\Services\DayAgenda;
use App\Services\PlannerWeek;
use PHPUnit\Framework\TestCase;

/**
 * The planner's two numbers: how full each day of the week is, and how much of
 * the day on screen is still free.
 *
 * Four things are worth pinning, and each is a decision the design doc argued
 * rather than an implementation detail:
 *
 *  1. The bars normalise against THE WEEK'S OWN BUSIEST DAY, never against the
 *     drawn frame — a twelve-hour denominator reads every ordinary day as about
 *     a third and the strip loses the contrast it exists for.
 *  2. All-day meetings are EXCLUDED. A public holiday has no honest length, and
 *     counting one as a whole day would black out its bar and drown the six
 *     beside it.
 *  3. The free figure is now→frame-end minus what is already claimed, MERGED
 *     first — a block planned over a meeting is one hour of the day and two
 *     rows on the clock — and clamped at zero, because a negative figure is how
 *     a header stops being believed.
 *  4. Monday first, which is the product's convention (CalendarWindow builds
 *     every grid with startOfWeek(MONDAY)) and not a choice made here.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness, and the
 * clock is always an argument.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/PlannerWeekTest.php
 */
final class PlannerWeekTest extends TestCase
{
    // ------------------------------------------------------ the week window

    public function testAMondayIsItsOwnMonday(): void
    {
        // 2026-08-24 is a Monday.
        $this->assertSame('2026-08-24', PlannerWeek::mondayOf('2026-08-24', '2026-08-27'));
    }

    public function testASundayStepsBackSixDaysAndNotForwardOne(): void
    {
        // 2026-08-30 is a Sunday: the LAST day of its week, Monday-first.
        $this->assertSame('2026-08-24', PlannerWeek::mondayOf('2026-08-30', '2026-08-27'));
    }

    /**
     * ⚠️ THE CalendarWindow ROUND-TRIP RULE. `2026-02-30` parses in PHP and
     * comes back as 2 March, so a format check alone would silently plan the
     * wrong week.
     */
    public function testADateThatIsNotOneFallsBackToTheCallersToday(): void
    {
        $this->assertSame('2026-08-24', PlannerWeek::mondayOf('2026-02-30', '2026-08-27'));
        $this->assertSame('2026-08-24', PlannerWeek::mondayOf('nonsense', '2026-08-27'));
        $this->assertSame('2026-08-24', PlannerWeek::mondayOf('', '2026-08-27'));
        // And the answer is always a real Monday, which daysOf() can build on.
        $this->assertCount(7, PlannerWeek::daysOf(PlannerWeek::mondayOf('nonsense', '2026-08-27')));
    }

    public function testTheWeekIsSevenDaysAndCrossesAMonthEnd(): void
    {
        $days = PlannerWeek::daysOf('2026-08-31');

        $this->assertCount(7, $days);
        $this->assertSame('2026-08-31', $days[0]);
        $this->assertSame('2026-09-06', $days[6]);
    }

    // ----------------------------------------------------------- meetings

    /**
     * ⚠️ AN ALL-DAY CHIP IS NOT A MEETING. `time` null is exactly the split
     * DayAgenda::from() already makes, and a birthday counted as 1440 minutes
     * would black out the day's bar.
     */
    public function testAllDayMeetingsAreExcludedAndTimedOnesAreSummed(): void
    {
        $minutes = PlannerWeek::meetingMinutes([
            ['start' => '2026-08-25', 'time' => null, 'minutes' => null],
            ['start' => '2026-08-25', 'time' => '09:00', 'minutes' => 30],
            ['start' => '2026-08-25', 'time' => '14:00', 'minutes' => 60],
            ['start' => '2026-08-26', 'time' => '11:00', 'minutes' => 45],
        ]);

        $this->assertSame(90, $minutes['2026-08-25']);
        $this->assertSame(45, $minutes['2026-08-26']);
    }

    /**
     * ⚠️ A DAY WITH NOTHING TIMED IS ABSENT, not zero — the caller decides what
     * "nothing" draws, and a zero would look like a measured answer.
     */
    public function testADayWithOnlyAnAllDayEventIsAbsentRatherThanZero(): void
    {
        $minutes = PlannerWeek::meetingMinutes([
            ['start' => '2026-08-25', 'time' => null, 'minutes' => null],
        ]);

        $this->assertSame([], $minutes);
    }

    /**
     * ⚠️ A LENGTH NOBODY STATED IS THE GRID'S DEFAULT, not nothing at all —
     * DayAgenda::lengthOf() is the one place that decides, so an event with no
     * duration counts for the hour the clock would draw it as.
     */
    public function testAnEventWithNoLengthCountsForWhatTheClockDrawsIt(): void
    {
        $minutes = PlannerWeek::meetingMinutes([
            ['start' => '2026-08-25', 'time' => '09:00', 'minutes' => null],
        ]);

        $this->assertSame(DayAgenda::DEFAULT_MINUTES, $minutes['2026-08-25']);
    }

    // -------------------------------------------------------------- spans

    public function testSpansSkipAllDayChipsAndReadStartAndEnd(): void
    {
        $spans = PlannerWeek::spansOf([
            ['time' => null, 'minutes' => 60],
            ['time' => '09:00', 'minutes' => 30],
        ]);

        $this->assertSame([[540, 570]], $spans);
    }

    // --------------------------------------------------------- the free figure

    public function testFreeIsWhatIsLeftOfTheFrameOnceClaimsAreTakenOut(): void
    {
        // 14:00 now, frame ends 20:00 — six hours — with an hour of meeting in
        // it.
        $free = PlannerWeek::freeMinutes(840, PlannerWeek::FRAME_START_MINUTES, 1200, [[900, 960]]);

        $this->assertSame(300, $free);
    }

    /**
     * ⚠️ MERGED, NOT SUMMED. A block planned over a meeting is one hour of the
     * reader's day and two rows on the clock; subtracting both would report
     * less free time than there is.
     */
    public function testOverlappingClaimsAreCountedOnce(): void
    {
        $free = PlannerWeek::freeMinutes(840, PlannerWeek::FRAME_START_MINUTES, 1200, [[900, 960], [930, 990]]);

        // 14:00–20:00 is 360; 15:00–16:30 merged is 90.
        $this->assertSame(270, $free);
    }

    /**
     * ⚠️ TOUCHING IS OVERLAPPING FOR A TOTAL, though it is not for a lane:
     * 09:00–10:00 and 10:00–11:00 are two hours of claimed day however they
     * are drawn. DayAgenda::lanes() deliberately answers the other way.
     */
    public function testBackToBackClaimsMergeIntoOneStretch(): void
    {
        $free = PlannerWeek::freeMinutes(540, PlannerWeek::FRAME_START_MINUTES, 1200, [[540, 600], [600, 660]]);

        // 09:00–20:00 is 660; two consecutive hours claimed.
        $this->assertSame(540, $free);
    }

    /**
     * ⚠️ ONLY THE PART INSIDE now→frame-end COUNTS. This morning's meeting is
     * not a claim on this afternoon.
     */
    public function testAClaimBeforeNowDoesNotCountAndOneStraddlingItIsClipped(): void
    {
        $this->assertSame(360, PlannerWeek::freeMinutes(840, PlannerWeek::FRAME_START_MINUTES, 1200, [[540, 600]]));
        // 13:30–14:30 straddles a 14:00 now: only the half-hour after counts.
        $this->assertSame(330, PlannerWeek::freeMinutes(840, PlannerWeek::FRAME_START_MINUTES, 1200, [[810, 870]]));
    }

    // -------------------------------------------------------------- the gaps

    /**
     * {@see PlannerWeek::freeGaps()} — the sibling of freeMinutes(): that one
     * answers "how much", this one answers "where". It is what lets the
     * auto-plan prompt hand a model a menu of holes rather than a subtraction
     * to do, and what {@see \App\Services\Ai\TaskDayPlanner} re-derives
     * to bound whatever comes back.
     */
    public function testTheGapsAreTheStretchesNothingHasClaimed(): void
    {
        // 09:00 to 20:00, with a meeting at 10:00–11:00.
        $this->assertSame(
            [[540, 600], [660, 1200]],
            PlannerWeek::freeGaps(540, 1200, [[600, 660]])
        );
    }

    public function testGapsMergeOverlappingAndTouchingClaimsBeforeSubtractingThem(): void
    {
        $this->assertSame(
            [[540, 600], [720, 1200]],
            PlannerWeek::freeGaps(540, 1200, [[600, 660], [630, 690], [690, 720]])
        );
    }

    /**
     * ⚠️ THE SAME TWO CLIPS freeMinutes() MAKES. A claim before `now` is not a
     * claim on what is left, and one that straddles it only counts from there.
     */
    public function testAClaimBeforeTheStartIsIgnoredAndOneStraddlingItIsClipped(): void
    {
        $this->assertSame([[840, 1200]], PlannerWeek::freeGaps(840, 1200, [[540, 600]]));
        $this->assertSame([[870, 1200]], PlannerWeek::freeGaps(840, 1200, [[810, 870]]));
    }

    public function testAClaimRunningPastTheFramesEndClosesTheDayRatherThanOverflowingIt(): void
    {
        $this->assertSame([[540, 600]], PlannerWeek::freeGaps(540, 1200, [[600, 1300]]));
        $this->assertSame([], PlannerWeek::freeGaps(540, 1200, [[0, 1440]]));
    }

    public function testAnEmptyDayIsOneGapAndAnInvertedFrameIsNone(): void
    {
        $this->assertSame([[480, 1200]], PlannerWeek::freeGaps(480, 1200, []));
        $this->assertSame([], PlannerWeek::freeGaps(1200, 1200, []));
        $this->assertSame([], PlannerWeek::freeGaps(1300, 1200, []));
    }

    // ------------------------------------------------------------- the fit

    /**
     * {@see PlannerWeek::firstFit()} — the third of the family: "how much",
     * "where", and now "which one". The shutdown drawer's "Tomorrow" verb is
     * its only caller, and its three rules are stated on the method in the
     * order they are applied.
     */
    public function testTheEarliestGapThatHoldsTheWholeThingWins(): void
    {
        // 08:00–09:00 and 10:00–12:00, wanting an hour: the FIRST one, not the
        // tightest and not the biggest. A reader told "tomorrow" wants the work
        // early in the day.
        $this->assertSame(
            [480, 60],
            PlannerWeek::firstFit([[480, 540], [600, 720]], 60, 5)
        );
    }

    /**
     * ⚠️ RULE 2: WITH NOTHING BIG ENOUGH, THE LARGEST GAP, CAPPED TO IT. Half
     * an hour of a two-hour job set aside tomorrow morning is a start; nothing
     * set aside is a task that quietly went nowhere.
     */
    public function testNoGapBigEnoughTakesTheLargestOneAndIsCappedToIt(): void
    {
        $this->assertSame(
            [600, 90],
            PlannerWeek::firstFit([[480, 510], [600, 690], [700, 745]], 240, 5)
        );
    }

    /**
     * ⚠️ A TIE GOES TO THE EARLIER GAP, which keeps rule 1's bias on a day
     * broken evenly into pieces.
     */
    public function testTwoGapsOfEqualSizeGoToTheEarlierOne(): void
    {
        $this->assertSame(
            [480, 30],
            PlannerWeek::firstFit([[480, 510], [600, 630]], 120, 5)
        );
    }

    /**
     * ⚠️ THE GAP'S START IS ROUNDED UP ONTO THE STEP AND ITS LENGTH DOWN. A
     * meeting ending at 11:07 leaves a minute no block may begin at — the
     * service refuses an off-step start outright — and rounding a cap upwards
     * would hand back a block running past the gap it was cut to fit.
     */
    public function testAGapOffTheStepIsTrimmedAtBothEnds(): void
    {
        // 11:07 → 11:10, and 12:03 → 53 minutes rounds down to 50.
        $this->assertSame([670, 50], PlannerWeek::firstFit([[667, 723]], 240, 5));
    }

    /**
     * ⚠️ AND NEVER SHORTER THAN ONE STEP. Below that there is no block to
     * write — `TaskTimeBlockService::assertDuration()` refuses it — so the
     * honest answer is that nothing fits.
     */
    public function testAGapTooSmallForOneStepIsNoGapAtAll(): void
    {
        $this->assertNull(PlannerWeek::firstFit([[480, 483]], 60, 5));
        $this->assertNull(PlannerWeek::firstFit([], 60, 5));
    }

    /**
     * ⚠️ A ZERO OR NEGATIVE WANT STILL BOOKS ONE STEP — a floor about the
     * FUNCTION, not about the drawer: this is pure interval arithmetic and a
     * degenerate want must not turn into a refusal here. Whether a settled
     * task should reach it at all is the caller's question, and the day-close
     * drawer answers it upstream (`minutesLeftOn()` returns null and the
     * endpoint refuses in words — its first "asking for more time" argument
     * did not survive live QA).
     */
    public function testWantingNothingStillBooksTheShortestBlock(): void
    {
        $this->assertSame([480, 5], PlannerWeek::firstFit([[480, 1200]], 0, 5));
        $this->assertSame([480, 5], PlannerWeek::firstFit([[480, 1200]], -90, 5));
    }

    /**
     * ⚠️ THE WANTED LENGTH IS FLOORED ONTO THE STEP TOO, so a caller that has
     * subtracted its way to 47 minutes gets a block the service will accept.
     */
    public function testAWantOffTheStepIsFlooredOntoIt(): void
    {
        $this->assertSame([480, 45], PlannerWeek::firstFit([[480, 1200]], 47, 5));
    }

    public function testAMalformedGapIsSkippedRatherThanThrowing(): void
    {
        $this->assertSame(
            [600, 60],
            PlannerWeek::firstFit([['x', 'y'], [600, 720]], 60, 5)
        );
    }

    /**
     * ⚠️ CLAMPED AT ZERO. A day double-booked past its own end must not report
     * a negative figure — that is the one number that would cost the header's
     * other two their credibility.
     */
    public function testAnOverbookedDayIsZeroAndNeverNegative(): void
    {
        $this->assertSame(0, PlannerWeek::freeMinutes(840, PlannerWeek::FRAME_START_MINUTES, 1200, [[0, 1440], [600, 1300]]));
        // Past the frame's end already: nothing left, rather than a negative.
        $this->assertSame(0, PlannerWeek::freeMinutes(1300, PlannerWeek::FRAME_START_MINUTES, 1200, []));
    }

    /**
     * ⚠️ THE FRAME'S START IS A FLOOR ON `now`, AND MIDNIGHT WAS THE BUG. An
     * early riser opening an empty day at 06:30 was told "Free before 20:00
     * ~13h30" — more hours than the frame draws, which is the exact
     * overstatement this class exists to refuse. Before 08:00 the answer is
     * the whole drawn day and not a minute more.
     */
    public function testAClockBeforeTheFrameOpensCountsFromTheFrameAndNotFromMidnight(): void
    {
        $whole = PlannerWeek::FRAME_END_MINUTES - PlannerWeek::FRAME_START_MINUTES;

        // 06:30 on an empty day: the drawn day, not thirteen and a half hours.
        $this->assertSame($whole, PlannerWeek::freeMinutes(390, PlannerWeek::FRAME_START_MINUTES, 1200, []));
        // Midnight, and one minute before the frame — same answer.
        $this->assertSame($whole, PlannerWeek::freeMinutes(0, PlannerWeek::FRAME_START_MINUTES, 1200, []));
        $this->assertSame($whole, PlannerWeek::freeMinutes(479, PlannerWeek::FRAME_START_MINUTES, 1200, []));
        // And exactly at the frame's start, which is the same minute again.
        $this->assertSame($whole, PlannerWeek::freeMinutes(480, PlannerWeek::FRAME_START_MINUTES, 1200, []));
        // A minute past it, and the answer starts moving.
        $this->assertSame($whole - 1, PlannerWeek::freeMinutes(481, PlannerWeek::FRAME_START_MINUTES, 1200, []));
    }

    /**
     * ⚠️ AND A CLAIM BEFORE THE FRAME OPENS IS NOT A CLAIM ON IT. A 07:00
     * meeting is over by the time the drawn day starts; only its overlap with
     * the window counts, which for that one is nothing.
     */
    public function testAClaimEntirelyBeforeTheFrameCountsForNothing(): void
    {
        $whole = 1200 - PlannerWeek::FRAME_START_MINUTES;

        $this->assertSame(
            $whole,
            PlannerWeek::freeMinutes(390, PlannerWeek::FRAME_START_MINUTES, 1200, [[420, 460]])
        );
        // One that straddles the opening is clipped to the part inside it.
        $this->assertSame(
            $whole - 30,
            PlannerWeek::freeMinutes(390, PlannerWeek::FRAME_START_MINUTES, 1200, [[450, 510]])
        );
    }

    public function testTheFrameEndsAndBeginsAtTheAgendasOwnFolds(): void
    {
        $this->assertSame(DayAgenda::LATE_MINUTES, PlannerWeek::FRAME_END_MINUTES);
        $this->assertSame(DayAgenda::DEFAULT_FIRST_HOUR * 60, PlannerWeek::FRAME_START_MINUTES);
    }

    // ---------------------------------------------------------- the strip

    /**
     * ⚠️ THE READER'S WORKING DAY IS THE DENOMINATOR, not the week's busiest
     * day. Self-relative bars could not tell two weeks apart: one thirty-minute
     * block on Monday and nothing else drew Monday at 100%, and a week where
     * every day was crushed drew the same seven bars as a week where every day
     * was quiet. The question is not "fuller than what" — it is "has this day
     * got room", which is a question about a working day.
     */
    public function testBarsMeasureTheReadersWorkingDay(): void
    {
        $days = PlannerWeek::daysOf('2026-08-24');

        $week = PlannerWeek::strip(
            $days,
            ['2026-08-24' => 120, '2026-08-25' => 60],
            ['2026-08-24' => 120, '2026-08-26' => 30],
            '2026-08-25',
            '2026-08-24',
            // 08:00–20:00, the default window.
            720
        );

        // Monday's 240 is a third of a twelve-hour day, and no longer a full
        // bar just for being the busiest.
        $this->assertSame(240, $week['peak']);
        $this->assertSame(33, $week['days'][0]['load']);
        $this->assertSame(8, $week['days'][1]['load']);
        $this->assertSame(4, $week['days'][2]['load']);
        $this->assertSame(0, $week['days'][3]['load']);

        foreach ($week['days'] as $pill) {
            $this->assertFalse($pill['over']);
        }
    }

    /**
     * ⚠️ AND A PART-TIMER'S BARS ARE MEASURED AGAINST A PART-TIMER'S DAY. The
     * same four hours are a third of a twelve-hour day and the whole of a
     * four-hour one, which is the entire reason the window is an argument.
     */
    public function testBarsFollowTheWindowTheyAreGiven(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            ['2026-08-24' => 240],
            [],
            '2026-08-24',
            '2026-08-24',
            240
        );

        $this->assertSame(100, $week['days'][0]['load']);
        $this->assertFalse($week['days'][0]['over'], 'exactly full is not over');
    }

    /**
     * ⚠️ THE BAR IS CAPPED AT 100 AND `over` CARRIES WHAT THE CAP SWALLOWED.
     * A bar cannot be 140% long; a pill can say the day is past its means, and
     * without that a day that is exactly booked and one that cannot be kept are
     * drawn identically.
     */
    public function testADayPastItsMeansIsCappedAndSaidSo(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            ['2026-08-24' => 600],
            ['2026-08-24' => 300],
            '2026-08-24',
            '2026-08-24',
            720
        );

        $this->assertSame(900, $week['days'][0]['total']);
        $this->assertSame(100, $week['days'][0]['load']);
        $this->assertTrue($week['days'][0]['over']);
    }

    /**
     * ⚠️ AN EMPTY WEEK IS EMPTY BARS, NOT FULL ONES.
     */
    public function testAWeekWithNothingInItDrawsNoBarsAtAll(): void
    {
        $week = PlannerWeek::strip(PlannerWeek::daysOf('2026-08-24'), [], [], '2026-08-24', '2026-08-24', 720);

        $this->assertSame(0, $week['peak']);

        foreach ($week['days'] as $pill) {
            $this->assertSame(0, $pill['load']);
            $this->assertFalse($pill['over']);
        }
    }

    /**
     * ⚠️ NO WINDOW IS EMPTY BARS TOO, never full ones. With nothing to be
     * measured against, a full bar on every day is the strip lying in the most
     * confident way available to it — the same refusal an empty week gets.
     */
    public function testAWindowOfNothingDrawsNoBarsRatherThanFullOnes(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            ['2026-08-24' => 120],
            [],
            '2026-08-24',
            '2026-08-24',
            0
        );

        $this->assertSame(0, $week['days'][0]['load']);
        $this->assertFalse($week['days'][0]['over']);
    }

    public function testEachPillSaysWhetherItIsTheDayOnScreenAndWhetherItIsToday(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            [],
            [],
            '2026-08-27',
            '2026-08-25',
            720
        );

        $this->assertCount(7, $week['days']);
        $this->assertTrue($week['days'][3]['isShown'], 'Thursday is the day on screen');
        $this->assertTrue($week['days'][1]['isToday'], 'Tuesday is today');
        $this->assertFalse($week['days'][3]['isToday']);
        $this->assertFalse($week['days'][1]['isShown']);
    }

    /**
     * ⚠️ EACH PILL ALSO SAYS WHETHER IT IS BEHIND US, which is the fact the
     * planner folds the strip on: planning is forward-facing, so the days that
     * are over are hidden by default. TODAY IS NOT PAST — the whole point of
     * the screen is the day you are standing in.
     */
    public function testEachPillSaysWhetherItIsBehindUs(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            [],
            [],
            '2026-08-27',
            '2026-08-26',
            720
        );

        $behind = array_values(array_map(
            static fn (array $pill): string => $pill['day'],
            array_filter($week['days'], static fn (array $pill): bool => $pill['isPast'])
        ));

        $this->assertSame(['2026-08-24', '2026-08-25'], $behind);
        $this->assertFalse($week['days'][2]['isPast'], 'today is not behind us');
        $this->assertFalse($week['days'][6]['isPast']);
    }

    /**
     * ⚠️ NO DAYS, NO PILLS, AND NO PEAK — a shape the controller cannot reach
     * (daysOf() answers seven or throws) but which the method is public enough
     * to be handed. It must not divide by a peak of nothing or invent a row.
     */
    public function testAStripOfNoDaysIsAnEmptyStripRatherThanAnError(): void
    {
        $week = PlannerWeek::strip([], ['2026-08-24' => 90], [], '2026-08-24', '2026-08-24', 720);

        $this->assertSame([], $week['days']);
        $this->assertSame(0, $week['peak']);
    }

    /**
     * ⚠️ mondayOf() AND daysOf() ANSWER A REAL WEEK OR REFUSE, never a
     * non-date. They used to hand a bad fallback straight back, which daysOf()
     * answered `[]` to and the planner read `[0]` of — an undefined index and
     * an empty strip, from a failure two calls upstream. A forgiving `$ymd` is
     * the CalendarWindow rule and stays; a fallback that is not a date is the
     * caller's own mistake.
     */
    public function testABadFallbackIsRefusedRatherThanAnsweredWithANonDate(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        PlannerWeek::mondayOf('nonsense', 'also-nonsense');
    }

    public function testAWeekCannotBeBuiltFromSomethingThatIsNotADay(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        PlannerWeek::daysOf('2026-02-30');
    }

    public function testEachPillCarriesItsTwoTotalsApartAsWellAsTogether(): void
    {
        $week = PlannerWeek::strip(
            PlannerWeek::daysOf('2026-08-24'),
            ['2026-08-24' => 90],
            ['2026-08-24' => 30],
            '2026-08-24',
            '2026-08-24',
            720
        );

        $this->assertSame(90, $week['days'][0]['planned']);
        $this->assertSame(30, $week['days'][0]['meetings']);
        $this->assertSame(120, $week['days'][0]['total']);
    }
}
