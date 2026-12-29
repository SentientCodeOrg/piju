<?php

namespace Tests\Unit\Tasks;

use App\Services\DayAgenda;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * One day laid out against a clock.
 *
 * Three things are worth pinning. The first is the SPLIT: a task with no time
 * is a commitment to the day and belongs above the clock, and `00:00` is a time
 * — a TIME column defaults to it, so anything testing this with `empty()` files
 * midnight under "all day".
 *
 * The second is the FOLD. Every hour of the day is drawn and the two ends are
 * folded away — but never over work, so "which band does this touch" is a
 * boundary question and every one of them is an off-by-one waiting to happen.
 *
 * The third is the LANES. Its browser twin is tests/js/tasks-agenda.test.mjs,
 * whose cases are these — the same arrangement TaskSort has with resort.js.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/DayAgendaTest.php
 */
final class DayAgendaTest extends TestCase
{
    /**
     * @param string|null $time
     * @param int|null $minutes
     * @param string $title
     * @return array<string, mixed>
     */
    private function chip(?string $time, ?int $minutes = null, string $title = 'Task'): array
    {
        return ['id' => 1, 'title' => $title, 'time' => $time, 'minutes' => $minutes];
    }

    public function testWorkWithNoClockGoesAboveIt(): void
    {
        $agenda = DayAgenda::from([
            $this->chip(null, null, 'Close the books'),
            $this->chip('09:30', 30, 'Stand-up'),
        ]);

        $this->assertCount(1, $agenda['allDay']);
        $this->assertSame('Close the books', $agenda['allDay'][0]['title']);
        $this->assertCount(1, $agenda['timed']);
        $this->assertSame(570, $agenda['timed'][0]['startMinutes']);
        $this->assertSame(2, $agenda['count']);
    }

    /**
     * ⚠️ A TIME column defaults to `00:00:00`. Filing midnight under "all day"
     * is what `empty()` does here, and it is wrong.
     */
    public function testMidnightIsATimeAndNotAnAbsentOne(): void
    {
        $agenda = DayAgenda::from([$this->chip('00:00')]);

        $this->assertSame([], $agenda['allDay']);
        $this->assertSame(0, $agenda['timed'][0]['startMinutes']);
        $this->assertSame(0, DayAgenda::minutesOf('00:00'));
    }

    public function testAnythingThatIsNotAClockFaceIsAllDay(): void
    {
        foreach ([null, '', 'noon', '9:30', '24:00', '12:60', '09:30:00', ['09:30']] as $raw) {
            $this->assertNull(DayAgenda::minutesOf($raw));
        }
    }

    /**
     * ⚠️ EVERY HOUR IS DRAWN. A grid that stretched to fit the day's work could
     * not be dragged into at 06:30, because the row was not there.
     */
    public function testTheWholeDayIsAlwaysDrawn(): void
    {
        foreach ([[], [$this->chip('14:00', 60)], [$this->chip('02:00', 30)]] as $chips) {
            $agenda = DayAgenda::from($chips);

            $this->assertCount(24, $agenda['hours']);
            $this->assertSame('00:00', $agenda['hours'][0]['label']);
            $this->assertSame('23:00', $agenda['hours'][23]['label']);
        }
    }

    /**
     * The working day is open; the ends are folded, and the origin every block
     * measures from moves with the early one.
     */
    public function testAQuietDayFoldsBothEnds(): void
    {
        $agenda = DayAgenda::from([$this->chip('14:00', 60)]);

        $this->assertFalse($agenda['earlyOpen']);
        $this->assertFalse($agenda['lateOpen']);
        $this->assertSame(0, $agenda['earlyCount']);
        $this->assertSame(0, $agenda['lateCount']);
        $this->assertSame(DayAgenda::DEFAULT_FIRST_HOUR * 60, $agenda['windowStart']);
    }

    public function testEveryHourKnowsWhichBandItIsIn(): void
    {
        $bands = collect(DayAgenda::from([])['hours'])->pluck('band', 'hour');

        $this->assertSame(DayAgenda::BAND_EARLY, $bands[0]);
        $this->assertSame(DayAgenda::BAND_EARLY, $bands[7]);
        $this->assertSame(DayAgenda::BAND_OPEN, $bands[8]);
        $this->assertSame(DayAgenda::BAND_OPEN, $bands[19]);
        $this->assertSame(DayAgenda::BAND_LATE, $bands[20]);
        $this->assertSame(DayAgenda::BAND_LATE, $bands[23]);
    }

    /**
     * ⚠️ A FOLD NEVER HIDES WORK. A task drawn nowhere is the one failure this
     * screen cannot have.
     */
    public function testABandHoldingWorkUnfoldsItself(): void
    {
        $early = DayAgenda::from([$this->chip('06:30', 30)]);

        $this->assertTrue($early['earlyOpen']);
        $this->assertSame(1, $early['earlyCount']);
        // And the grid then begins at midnight, so a 06:30 block is on it.
        $this->assertSame(0, $early['windowStart']);

        $late = DayAgenda::from([$this->chip('21:00', 30)]);

        $this->assertTrue($late['lateOpen']);
        $this->assertSame(1, $late['lateCount']);
        // The early end is untouched: one fold is not the other.
        $this->assertFalse($late['earlyOpen']);
    }

    /**
     * ⚠️ TOUCHING, NOT STARTING IN. A 19:30 task lasting two hours starts in
     * the open band and finishes at 21:30 — folded, its last hour would be
     * drawn off the end of the grid where its grip cannot be reached.
     */
    public function testAnOverrunUnfoldsTheBandItRunsInto(): void
    {
        $agenda = DayAgenda::from([$this->chip('19:30', 120)]);

        $this->assertTrue($agenda['lateOpen']);
        $this->assertSame(1, $agenda['lateCount']);
    }

    /**
     * ⚠️ A BLOCK ENDING ON THE HOUR NEEDS NO ROW FOR IT. 19:00–20:00 fills the
     * 19:00 row and nothing of the 20:00 one, so it must not unfold the
     * evening under every ordinary end-of-day task.
     */
    public function testABlockEndingExactlyAtEightDoesNotUnfoldTheEvening(): void
    {
        $this->assertFalse(DayAgenda::from([$this->chip('19:00', 60)])['lateOpen']);
        $this->assertTrue(DayAgenda::from([$this->chip('19:00', 61)])['lateOpen']);
    }

    /**
     * ⚠️ THE CLOCK UNFOLDS ITS OWN BAND, and only on today — a band is not
     * opened because it is eleven at night on a day the reader is not looking
     * at.
     */
    public function testTodayUnfoldsWhicheverBandTheClockIsIn(): void
    {
        $this->assertTrue(DayAgenda::from([], 2 * 60)['earlyOpen']);
        $this->assertFalse(DayAgenda::from([], 2 * 60)['lateOpen']);

        $this->assertTrue(DayAgenda::from([], 22 * 60)['lateOpen']);
        $this->assertFalse(DayAgenda::from([], 22 * 60)['earlyOpen']);

        // Midday folds neither, and another day's midnight folds both.
        $this->assertFalse(DayAgenda::from([], 12 * 60)['earlyOpen']);
        $this->assertFalse(DayAgenda::from([], null)['earlyOpen']);

        // ⚠️ 20:00 EXACTLY IS THE EVENING. The open band's last ROW is 19:00.
        $this->assertTrue(DayAgenda::from([], 20 * 60)['lateOpen']);
        $this->assertFalse(DayAgenda::from([], (20 * 60) - 1)['lateOpen']);
    }

    public function testALengthNobodyGaveIsTheDefaultBlock(): void
    {
        $agenda = DayAgenda::from([$this->chip('09:00', null)]);

        $this->assertSame(DayAgenda::DEFAULT_MINUTES, $agenda['timed'][0]['minutes']);
    }

    /**
     * ⚠️ CLAMPED AT BOTH ENDS. A hairline block cannot be read or grabbed, and
     * one running past midnight claims tomorrow on a grid that ends at 23:59.
     */
    /**
     * ⚠️ THE FLOOR IS APPLIED LAST. Clamping the day first and the minimum
     * after is what stops the last minutes of the day producing a block too
     * small to click — and it is the order agenda.js clamps in, so the two
     * halves of one screen agree about how long a task is.
     */
    public function testTheLastMinutesOfTheDayStillDrawAGrabbableBlock(): void
    {
        // 23:59 leaves one minute of day. A 1-minute block is 1.6px at 96px to
        // the hour, and its resize handle is 8px.
        $this->assertSame(DayAgenda::MIN_MINUTES, DayAgenda::lengthOf(30, 1439));
        $this->assertSame(DayAgenda::MIN_MINUTES, DayAgenda::lengthOf(null, 1439));
        // And one minute before the floor bites, the day cap is still what wins.
        $this->assertSame(10, DayAgenda::lengthOf(30, 1430));
    }

    public function testALengthIsHeldBetweenTheShortestAndTheEndOfTheDay(): void
    {
        $this->assertSame(DayAgenda::MIN_MINUTES, DayAgenda::lengthOf(5, 9 * 60));
        $this->assertSame(DayAgenda::MIN_MINUTES, DayAgenda::lengthOf(0, 9 * 60));
        $this->assertSame(60, DayAgenda::lengthOf(240, 23 * 60));
        $this->assertSame(240, DayAgenda::lengthOf(240, 9 * 60));
    }

    /**
     * ⚠️ BACK-TO-BACK IS NOT AN OVERLAP, which is the commonest shape a day
     * has: 09:00–10:00 then 10:00–11:00 shares one column.
     */
    public function testConsecutiveWorkSharesAColumn(): void
    {
        $agenda = DayAgenda::from([
            $this->chip('09:00', 60, 'First'),
            $this->chip('10:00', 60, 'Second'),
        ]);

        foreach ($agenda['timed'] as $chip) {
            $this->assertSame(0, $chip['lane']);
            $this->assertSame(1, $chip['lanes']);
        }
    }

    public function testOverlappingWorkSitsSideBySide(): void
    {
        $agenda = DayAgenda::from([
            $this->chip('09:00', 60, 'Review'),
            $this->chip('09:30', 60, 'Call'),
        ]);

        $byTitle = collect($agenda['timed'])->keyBy('title');

        $this->assertSame(0, $byTitle['Review']['lane']);
        $this->assertSame(1, $byTitle['Call']['lane']);
        $this->assertSame(2, $byTitle['Review']['lanes']);
        $this->assertSame(2, $byTitle['Call']['lanes']);
    }

    /**
     * ⚠️ PER CLUSTER, NOT PER DAY. One busy morning must not make an
     * unaccompanied afternoon block a third of the width.
     */
    public function testAQuietAfternoonKeepsTheWholeWidth(): void
    {
        $agenda = DayAgenda::from([
            $this->chip('09:00', 60, 'A'),
            $this->chip('09:15', 60, 'B'),
            $this->chip('09:30', 60, 'C'),
            $this->chip('16:00', 60, 'Alone'),
        ]);

        $byTitle = collect($agenda['timed'])->keyBy('title');

        $this->assertSame(3, $byTitle['A']['lanes']);
        $this->assertSame(3, $byTitle['C']['lanes']);
        $this->assertSame(1, $byTitle['Alone']['lanes']);
        $this->assertSame(0, $byTitle['Alone']['lane']);
    }

    /**
     * A lane is reused the moment it is free, or a day of short meetings would
     * be as many columns as it has meetings.
     */
    public function testALaneIsReusedOnceItIsFree(): void
    {
        $agenda = DayAgenda::from([
            $this->chip('09:00', 120, 'Long'),
            $this->chip('09:30', 30, 'Short'),
            $this->chip('10:00', 30, 'Next'),
        ]);

        $byTitle = collect($agenda['timed'])->keyBy('title');

        $this->assertSame(0, $byTitle['Long']['lane']);
        $this->assertSame(1, $byTitle['Short']['lane']);
        // 'Short' finished at 10:00, so 'Next' takes its column back.
        $this->assertSame(1, $byTitle['Next']['lane']);
        $this->assertSame(2, $byTitle['Next']['lanes']);
    }

    /**
     * ⚠️ THE ONE METHOD THAT COMPARES A CLOCK TO A DAY, and the reason it
     * exists: three controllers and a template each had a copy of these two
     * lines.
     *
     * ⚠️ AND THE CLOCK IS AN ARGUMENT NOW, not a frozen `Carbon::now()`. The
     * reader's zone is what decides whether it is half past two yet, so the
     * moment is resolved from {@see \App\Contracts\HostClock} at the page and
     * threaded down. Which is also why this no longer needs `setTestNow()` and
     * its `finally`.
     */
    public function testForDayPassesTheClockOnlyForToday(): void
    {
        $now = Carbon::parse('2026-08-22 02:30:00');

        // Today at half past two: the morning is unfolded by the clock alone,
        // on a day holding nothing at all.
        $this->assertTrue(DayAgenda::forDay([], Carbon::parse('2026-08-22'), $now)['earlyOpen']);
        // The same empty day, tomorrow: no clock, no unfolding.
        $this->assertFalse(DayAgenda::forDay([], Carbon::parse('2026-08-23'), $now)['earlyOpen']);
    }

    /**
     * ⚠️ THE TWO FACTS THE TEMPLATE USED TO WORK OUT FOR ITSELF, and the reason
     * they are here: app.partials.agenda read a `Carbon::now()` of its own to
     * decide `is-today` and where to draw the now line, which was a second
     * clock — the server's — answering a question this class had already
     * answered with the reader's.
     *
     * ⚠️ `nowMinutes` IS THE CLOCK ON EVERY DAY, unlike the argument `from()`
     * takes. The line is drawn only inside `isToday`, and a null here would
     * make the template decide that a second time.
     */
    public function testForDayCarriesTheClockTheTemplateUsedToRead(): void
    {
        $now = Carbon::parse('2026-08-22 14:45:00');

        $today = DayAgenda::forDay([], Carbon::parse('2026-08-22'), $now);
        $other = DayAgenda::forDay([], Carbon::parse('2026-08-23'), $now);

        $this->assertTrue($today['isToday']);
        $this->assertSame(885, $today['nowMinutes']);

        $this->assertFalse($other['isToday']);
        $this->assertSame(885, $other['nowMinutes']);
    }

    public function testAnEmptyDayIsStillADay(): void
    {
        $agenda = DayAgenda::from([]);

        $this->assertSame([], $agenda['allDay']);
        $this->assertSame([], $agenda['timed']);
        $this->assertSame(0, $agenda['count']);
        $this->assertCount(24, $agenda['hours']);
    }

    // ------------------------------------------------- a reader's own window

    /**
     * ⚠️ THE CONSTANTS BECAME DEFAULTS, WHICH IS EXACTLY THE RETROFIT THE
     * DESIGN DOC PREDICTED. A caller with no opinion still gets 08–20; one that
     * states a window gets the folds drawn around it, and the whole grid is
     * still twenty-four rows because a folded hour is a row with no height
     * rather than a row that is not there.
     */
    public function testACustomWindowMovesBothFolds(): void
    {
        $bands = collect(DayAgenda::from([], null, 9, 16)['hours'])->pluck('band', 'hour');

        $this->assertSame(DayAgenda::BAND_EARLY, $bands[8]);
        $this->assertSame(DayAgenda::BAND_OPEN, $bands[9]);
        $this->assertSame(DayAgenda::BAND_OPEN, $bands[16]);
        $this->assertSame(DayAgenda::BAND_LATE, $bands[17]);

        $agenda = DayAgenda::from([], null, 9, 16);

        $this->assertSame(9 * 60, $agenda['windowStart']);
        $this->assertSame(9 * 60, $agenda['earlyMinutes']);
        $this->assertSame(17 * 60, $agenda['lateMinutes']);
        $this->assertSame(9, $agenda['firstHour']);
        $this->assertSame(16, $agenda['lastHour']);
        $this->assertCount(24, $agenda['hours']);
    }

    /**
     * ⚠️ THE ONE RULE A CUSTOM WINDOW MUST NOT BREAK: a fold never hides work.
     * A reader on 09–17 who plans an hour at 07:00 still SEES it — the count is
     * taken against THEIR window, not the product's, and the band opens itself.
     * This is the failure the whole feature would have shipped with if
     * `inBand()` had kept asking `bandOf()` about 08–20.
     */
    public function testWorkOutsideACustomWindowStillUnfoldsItsBand(): void
    {
        $early = DayAgenda::from([$this->chip('07:00', 30)], null, 9, 16);

        $this->assertSame(1, $early['earlyCount']);
        $this->assertTrue($early['earlyOpen']);
        $this->assertSame(0, $early['windowStart']);

        // …and the same hour is ORDINARY on the product's own day, which is what
        // makes the assertion above about the window rather than about 07:00.
        $this->assertSame(0, DayAgenda::from([$this->chip('07:00', 30)], null, 6, 20)['earlyCount']);

        $late = DayAgenda::from([$this->chip('17:30', 30)], null, 9, 16);

        $this->assertSame(1, $late['lateCount']);
        $this->assertTrue($late['lateOpen']);
    }

    /**
     * ⚠️ AND THE CLOCK UNFOLDS AGAINST THE READER'S OWN ENDS TOO. A part-timer
     * looking at their own day at 08:00 is BEFORE it starts, which is a morning
     * they should be able to see; the same minute on the product's day is inside
     * the open band and folds nothing.
     */
    public function testTheClockUnfoldsAgainstTheReadersOwnEnds(): void
    {
        $this->assertTrue(DayAgenda::from([], 8 * 60, 9, 16)['earlyOpen']);
        $this->assertFalse(DayAgenda::from([], 8 * 60)['earlyOpen']);

        // 17:00 exactly is the evening for a day whose last ROW is 16:00.
        $this->assertTrue(DayAgenda::from([], 17 * 60, 9, 16)['lateOpen']);
        $this->assertFalse(DayAgenda::from([], (17 * 60) - 1, 9, 16)['lateOpen']);
    }

    /**
     * ⚠️ IT CLAMPS AND NEVER THROWS. Both numbers can come from a stored
     * preference a console or an old row could put anything in, and the cost of
     * refusing one here is a 500 on the product's front door for the one reader
     * whose row is odd. An end before its start becomes a single drawn hour —
     * strange to look at, and still a page.
     */
    public function testAWindowNothingCouldDrawIsClampedRatherThanRefused(): void
    {
        $backwards = DayAgenda::from([], null, 17, 9);

        $this->assertSame(17, $backwards['firstHour']);
        $this->assertSame(17, $backwards['lastHour']);
        $this->assertSame(17 * 60, $backwards['windowStart']);

        $silly = DayAgenda::from([], null, -4, 99);

        $this->assertSame(0, $silly['firstHour']);
        $this->assertSame(DayAgenda::LAST_HOUR_OF_DAY, $silly['lastHour']);
        // A day with no early band has nothing to unfold, and the grid begins
        // at midnight because that is where the reader said their day does.
        $this->assertSame(0, $silly['windowStart']);
        $this->assertSame(0, $silly['earlyCount']);
    }

    /**
     * ⚠️ `bandOf()` KEEPS ITS OLD SIGNATURE. Every caller that had no window to
     * state still gets the product's own day, which is what let the parameter be
     * added without touching the partial that reads `BAND_EARLY`.
     */
    public function testBandOfStillAnswersForTheModulesOwnDay(): void
    {
        $this->assertSame(DayAgenda::BAND_EARLY, DayAgenda::bandOf(7));
        $this->assertSame(DayAgenda::BAND_OPEN, DayAgenda::bandOf(8));
        $this->assertSame(DayAgenda::BAND_LATE, DayAgenda::bandOf(20));

        $this->assertSame(DayAgenda::BAND_OPEN, DayAgenda::bandOf(7, 6, 12));
        $this->assertSame(DayAgenda::BAND_LATE, DayAgenda::bandOf(13, 6, 12));
    }

    /**
     * ⚠️ AND `forDay()` CARRIES IT THROUGH, which is the entry point the three
     * controllers use — a window honoured by `from()` and dropped one call
     * later would be a setting that worked in the tests and nowhere else.
     */
    public function testForDayCarriesTheWindowThrough(): void
    {
        $agenda = DayAgenda::forDay(
            [],
            Carbon::parse('2026-08-23'),
            Carbon::parse('2026-06-01 12:00:00'),
            10,
            14
        );

        $this->assertSame(10 * 60, $agenda['windowStart']);
        $this->assertSame(15 * 60, $agenda['lateMinutes']);
    }
}
