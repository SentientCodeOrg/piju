<?php

namespace Tests\Unit\Tasks;

use App\Services\DayAgenda;
use App\Services\MultiDayAgenda;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * A run of days against ONE clock.
 *
 * The per-day arithmetic is {@see DayAgendaTest}'s and is not repeated here.
 * What this pins is the join, which is the only thing a run of days adds and the
 * only thing that can be wrong in a way one day cannot:
 *
 *  - the folds are SHARED, so a Saturday meeting at seven in the morning
 *    unfolds the first column's morning too — independent folds would be grids
 *    of different heights side by side;
 *  - `windowStart` is the SHARED origin, so a block on a day whose own early
 *    band is empty is still measured from the grid the week actually drew;
 *  - the counts on the fold strip are the WHOLE WINDOW's, because there is one
 *    strip;
 *  - and `bandRows` is the TALLEST band, which is what the stylesheet sizes the
 *    all-day row against.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/MultiDayAgendaTest.php
 */
final class MultiDayAgendaTest extends TestCase
{
    /**
     * A day nobody in these fixtures is living on.
     *
     * ⚠️ HANDED IN, NOT FROZEN. {@see MultiDayAgenda::forDays()} used to read
     * `Carbon::now()` and this file used to answer it with `setTestNow()` — a
     * process-wide static, so the tests that did NOT set one were quietly
     * asserting against the wall clock and would have said something different
     * had the suite run during the first week of March 2026. The clock is now
     * an argument, so every case below states which one it means.
     *
     * @return Carbon
     */
    private function elsewhere(): Carbon
    {
        return Carbon::parse('2026-06-01 12:00:00');
    }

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

    /**
     * The seven dates these tests talk about.
     *
     * ⚠️ SEVEN, THOUGH THE MODE'S DEFAULT IS THREE, and deliberately: the class
     * has no opinion about how many columns it is handed, and a fixture the
     * width of the default would let a hard-coded three pass unnoticed.
     *
     * @return array<int, Carbon>
     */
    private function week(): array
    {
        $days = [];

        for ($i = 0; $i < 7; $i++) {
            $days[] = Carbon::parse('2026-03-02')->addDays($i);
        }

        return $days;
    }

    public function testRecountRemovesDroppedWorkFromTheSharedFoldCounts(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-02' => [$this->chip('05:00', 30)],
            '2026-03-03' => [$this->chip('23:00', 30)],
            '2026-03-04' => [$this->chip(null), $this->chip('12:00', 30)],
        ], $this->elsewhere());
        $agenda['days'][0]['timed'] = [];
        $agenda['days'][1]['timed'] = [];

        $recounted = MultiDayAgenda::recountDays($agenda);

        $this->assertSame(0, $recounted['earlyCount']);
        $this->assertSame(0, $recounted['lateCount']);
        $this->assertSame(2, $recounted['count']);
        $this->assertSame([0, 0, 2, 0, 0, 0, 0], array_column($recounted['days'], 'count'));
        foreach (['earlyOpen', 'lateOpen', 'windowStart', 'hours'] as $key) {
            $this->assertSame($agenda[$key], $recounted[$key], $key);
        }
        $this->assertSame($agenda['days'][2], $recounted['days'][2]);
    }

    public function testRecountUsesTheReadersHourBoundsForEveryDay(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-02' => [$this->chip('07:00', 30), $this->chip('09:00', 30)],
            '2026-03-03' => [$this->chip('19:00', 30)],
            '2026-03-04' => [$this->chip('19:30', 30)],
        ], $this->elsewhere(), [], ['firstHour' => 10, 'lastHour' => 18]);
        array_shift($agenda['days'][0]['timed']);

        $recounted = MultiDayAgenda::recountDays($agenda);

        $this->assertSame(1, $recounted['earlyCount']);
        $this->assertSame(2, $recounted['lateCount']);
        $this->assertSame(3, $recounted['count']);
    }

    public function testEveryDayGetsItsOwnColumnInTheOrderGiven(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-02' => [$this->chip(null, null, 'Close the books')],
            '2026-03-04' => [$this->chip('09:30', 30, 'Stand-up')],
        ], $this->elsewhere());

        $this->assertCount(7, $agenda['days']);
        $this->assertSame('2026-03-02', $agenda['days'][0]['key']);
        $this->assertSame('2026-03-08', $agenda['days'][6]['key']);

        $this->assertSame('Close the books', $agenda['days'][0]['allDay'][0]['title']);
        $this->assertSame([], $agenda['days'][0]['timed']);

        $this->assertSame('Stand-up', $agenda['days'][2]['timed'][0]['title']);
        $this->assertSame(570, $agenda['days'][2]['timed'][0]['startMinutes']);

        $this->assertSame(2, $agenda['count']);
    }

    /**
     * ⚠️ THE FOLD IS THE WEEK'S. One early meeting anywhere in it opens the
     * morning for every column, because there is one ruler and a block drawn
     * against a fold its own column has not opened would sit at a negative
     * offset behind the all-day band.
     */
    public function testOneEarlyMeetingUnfoldsTheMorningForTheWholeWeek(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-07' => [$this->chip('07:00', 60, 'Airport')],
        ], $this->elsewhere());

        $this->assertTrue($agenda['earlyOpen']);
        $this->assertFalse($agenda['lateOpen']);
        $this->assertSame(1, $agenda['earlyCount']);
        $this->assertSame(0, $agenda['windowStart']);
    }

    public function testAWeekInsideTheWindowKeepsBothEndsFolded(): void
    {
        // ⚠️ A WEEK THE READER IS NOT IN. On today the clock itself can open a
        // band, which is a different fact and is tested below.
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-03' => [$this->chip('09:00', 60, 'Stand-up')],
        ], $this->elsewhere());

        $this->assertFalse($agenda['earlyOpen']);
        $this->assertFalse($agenda['lateOpen']);
        $this->assertSame(DayAgenda::DEFAULT_FIRST_HOUR * 60, $agenda['windowStart']);
    }

    public function testTheEveningOpensForTheWeekAndTheStripCountsAllOfIt(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-03' => [$this->chip('21:00', 60, 'Board call')],
            '2026-03-05' => [$this->chip('22:30', 30, 'Deploy')],
        ], $this->elsewhere());

        $this->assertTrue($agenda['lateOpen']);
        $this->assertSame(2, $agenda['lateCount']);
    }

    /**
     * ⚠️ TODAY'S CLOCK, AND ONLY TODAY'S. {@see DayAgenda::forDay()} refuses to
     * unfold a band because of the hour on a day the reader is not looking at;
     * the week inherits that day by day, so the week CONTAINING today unfolds
     * for the wall clock and the same week a year later does not.
     */
    public function testTheWallClockOnlyCountsOnTheDayItIsOn(): void
    {
        $agenda = MultiDayAgenda::forDays(
            $this->week(),
            [],
            Carbon::parse('2026-03-05 22:10:00')
        );

        $this->assertTrue($agenda['lateOpen']);
        $this->assertFalse($agenda['earlyOpen']);
        // Nothing is drawn in it — the clock is what opened it, not work.
        $this->assertSame(0, $agenda['lateCount']);
        $this->assertTrue($agenda['days'][3]['isToday']);
        $this->assertFalse($agenda['days'][0]['isToday']);
    }

    /**
     * ⚠️ THE READER'S OWN WINDOW, and the fold counted against it. A block at
     * 08:00 is inside the product's day and outside a 09–17 one, and the band
     * that would hide it has to open.
     */
    public function testACustomWindowMovesBothFoldsAndTheOriginWithThem(): void
    {
        $agenda = MultiDayAgenda::forDays(
            $this->week(),
            ['2026-03-04' => [$this->chip('08:00', 60, 'Early one')]],
            $this->elsewhere(),
            [],
            ['firstHour' => 9, 'lastHour' => 16]
        );

        $this->assertSame(9, $agenda['firstHour']);
        $this->assertSame(16, $agenda['lastHour']);
        $this->assertSame(540, $agenda['earlyMinutes']);
        $this->assertSame(1020, $agenda['lateMinutes']);
        $this->assertTrue($agenda['earlyOpen']);
        $this->assertSame(0, $agenda['windowStart']);
    }

    /**
     * Work that lasts more than a day is a row in the band on every day it
     * crosses — the same answer the day agenda gives, seven times.
     */
    public function testBarsAreMergedIntoEachDaysBand(): void
    {
        $bar = ['id' => 9, 'title' => 'Audit week', 'time' => null, 'minutes' => null];

        $agenda = MultiDayAgenda::forDays($this->week(), [], $this->elsewhere(), [
            '2026-03-03' => [$bar],
            '2026-03-04' => [$bar],
        ]);

        $this->assertSame('Audit week', $agenda['days'][1]['allDay'][0]['title']);
        $this->assertSame('Audit week', $agenda['days'][2]['allDay'][0]['title']);
        $this->assertSame([], $agenda['days'][0]['allDay']);
        $this->assertSame(2, $agenda['count']);
    }

    public function testBandRowsIsTheTallestBandInTheWeek(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [
            '2026-03-02' => [$this->chip(null, null, 'One')],
            '2026-03-05' => [
                $this->chip(null, null, 'One'),
                $this->chip(null, null, 'Two'),
                $this->chip(null, null, 'Three'),
            ],
            '2026-03-06' => [$this->chip('09:00', 60, 'Timed, so not in the band')],
        ], $this->elsewhere());

        $this->assertSame(3, $agenda['bandRows']);
    }

    /**
     * The hours are ONE list, the same twenty-four rows every column is drawn
     * against.
     */
    public function testTheRulerIsOneListOfEveryHour(): void
    {
        $agenda = MultiDayAgenda::forDays($this->week(), [], $this->elsewhere());

        $this->assertCount(24, $agenda['hours']);
        $this->assertSame('00:00', $agenda['hours'][0]['label']);
        $this->assertSame(DayAgenda::BAND_EARLY, $agenda['hours'][0]['band']);
        $this->assertSame(DayAgenda::BAND_OPEN, $agenda['hours'][8]['band']);
        $this->assertSame(DayAgenda::BAND_LATE, $agenda['hours'][23]['band']);
    }

    /**
     * ⚠️ A CLOCK WITH NO DAYS IS STILL A CLOCK. Nothing on screen asks for one,
     * and a ruler with no rows would be a blank page rather than an empty week.
     */
    public function testAnEmptyWeekStillDrawsAClock(): void
    {
        $agenda = MultiDayAgenda::forDays([], [], $this->elsewhere());

        $this->assertSame([], $agenda['days']);
        $this->assertCount(24, $agenda['hours']);
        $this->assertSame(0, $agenda['count']);
        $this->assertSame(0, $agenda['bandRows']);
        $this->assertSame(DayAgenda::DEFAULT_FIRST_HOUR * 60, $agenda['windowStart']);
    }
}
