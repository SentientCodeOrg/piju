<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarYear;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * A year of work as twelve small month grids.
 *
 * Three things are worth pinning. The grid must line up — a month whose 1st is
 * a Thursday needs three empty cells before it, and getting that off by one is
 * the kind of wrong that looks right in a month whose 1st happens to be a
 * Monday. Work that LASTS has to count on every day it crosses, or a fortnight
 * of it leaves thirteen days looking free. And the year has to clip: a bar
 * running from December into February is load on January.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/CalendarYearTest.php
 */
final class CalendarYearTest extends TestCase
{
    /** @var string The locale the rest of the suite is running in. */
    private string $locale = 'en';

    protected function setUp(): void
    {
        parent::setUp();

        // The month names come from Carbon's locale, which is process-wide and
        // which the suite runs Italian. Pinned so the name assertions are
        // about the SHAPE rather than about which suite they ran in.
        $this->locale = Carbon::getLocale();
        Carbon::setLocale('en');
    }

    protected function tearDown(): void
    {
        Carbon::setLocale($this->locale);
        parent::tearDown();
    }

    /**
     * @param string|null $due
     * @param string|null $start
     * @return array<string, mixed>
     */
    private function chip(?string $due, ?string $start = null): array
    {
        return ['id' => 1, 'title' => 'A task', 'due' => $due, 'start' => $start];
    }

    public function testTwelveMonthsEachPaddedToItsFirstWeekday(): void
    {
        $year = CalendarYear::build(2026, [], '2026-08-18');

        $this->assertCount(12, $year['months']);
        $this->assertSame(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], $year['headers']);

        $january = $year['months'][0];

        $this->assertSame('2026-01', $january['key']);
        $this->assertSame('January', $january['name']);

        // 1 January 2026 is a Thursday, so three empty cells come first and
        // the fourth is the 1st.
        $this->assertNull($january['cells'][0]);
        $this->assertNull($january['cells'][1]);
        $this->assertNull($january['cells'][2]);
        $this->assertSame(1, $january['cells'][3]['day']);
        $this->assertSame('2026-01-01', $january['cells'][3]['key']);
        $this->assertCount(3 + 31, $january['cells']);

        // February 2026 opens on a Sunday: six empty cells, not none.
        $february = $year['months'][1];
        $this->assertCount(6 + 28, $february['cells']);
        $this->assertSame('2026-02-01', $february['cells'][6]['key']);

        // ⚠️ A MONDAY GETS NO PADDING AT ALL, which is the case an off-by-one
        // passes. 1 June 2026 is a Monday.
        $june = $year['months'][5];
        $this->assertSame('2026-06-01', $june['cells'][0]['key']);
        $this->assertCount(30, $june['cells']);
    }

    public function testALeapDayIsDrawn(): void
    {
        $february = CalendarYear::build(2024, [], '2024-01-01')['months'][1];
        $last = $february['cells'][count($february['cells']) - 1];

        $this->assertSame('2024-02-29', $last['key']);
    }

    public function testTodayIsMarkedOnceAndOnlyInItsOwnYear(): void
    {
        $cells = CalendarYear::build(2026, [], '2026-08-18')['months'][7]['cells'];
        $marked = array_values(array_filter(
            $cells,
            static fn ($cell): bool => $cell !== null && $cell['today']
        ));

        $this->assertCount(1, $marked);
        $this->assertSame('2026-08-18', $marked[0]['key']);

        // A year the day is not in marks nothing at all.
        foreach (CalendarYear::build(2027, [], '2026-08-18')['months'] as $month) {
            foreach ($month['cells'] as $cell) {
                $this->assertTrue($cell === null || $cell['today'] === false);
            }
        }
    }

    public function testCountsBucketSingleDayWorkAndClipToTheYear(): void
    {
        $counts = CalendarYear::counts([
            $this->chip('2026-03-04'),
            $this->chip('2026-03-04'),
            $this->chip('2026-03-05'),
            // Another year's work, on both sides.
            $this->chip('2025-12-31'),
            $this->chip('2027-01-01'),
            // Nothing a date can be read out of.
            $this->chip(null),
            $this->chip('tomorrow'),
            $this->chip('2026-3-4'),
        ], 2026);

        $this->assertSame(['2026-03-04' => 2, '2026-03-05' => 1], $counts);
    }

    public function testWorkThatLastsCountsOnEveryDayItCrosses(): void
    {
        $counts = CalendarYear::counts([
            $this->chip('2026-03-04', '2026-03-01'),
        ], 2026);

        $this->assertSame(
            ['2026-03-01' => 1, '2026-03-02' => 1, '2026-03-03' => 1, '2026-03-04' => 1],
            $counts
        );
    }

    /**
     * ⚠️ The rule CalendarSpans keeps, and the year has to keep the same one:
     * a start on the due date, or no start at all, is one day's work.
     */
    public function testAStartOnTheDueDateIsNotABar(): void
    {
        $this->assertSame(
            ['2026-03-04' => 1],
            CalendarYear::counts([$this->chip('2026-03-04', '2026-03-04')], 2026)
        );

        // And a start AFTER the due date is not a bar either — it is nonsense,
        // and nonsense must land on one day rather than on none.
        $this->assertSame(
            ['2026-03-04' => 1],
            CalendarYear::counts([$this->chip('2026-03-04', '2026-03-09')], 2026)
        );
    }

    public function testABarStraddlingNewYearIsClippedToEachSide(): void
    {
        $chips = [$this->chip('2027-01-02', '2026-12-30')];

        $this->assertSame(
            ['2026-12-30' => 1, '2026-12-31' => 1],
            CalendarYear::counts($chips, 2026)
        );
        $this->assertSame(
            ['2027-01-01' => 1, '2027-01-02' => 1],
            CalendarYear::counts($chips, 2027)
        );
        // And a year the bar never touches gets nothing.
        $this->assertSame([], CalendarYear::counts($chips, 2029));
    }

    public function testTheBandsAreTheOnesTheLegendNames(): void
    {
        $this->assertSame(0, CalendarYear::level(0));
        $this->assertSame(1, CalendarYear::level(1));
        $this->assertSame(1, CalendarYear::level(2));
        $this->assertSame(2, CalendarYear::level(3));
        $this->assertSame(2, CalendarYear::level(5));
        $this->assertSame(3, CalendarYear::level(6));
        $this->assertSame(3, CalendarYear::level(400));
    }

    /**
     * ⚠️ 365 focusable days is 365 presses to get past the grid, so the year
     * carries ONE tab stop and year-grid.js moves it with the arrows. This is
     * the cell the server marks, and getting it wrong means a keyboard reader
     * lands somewhere they did not ask for on every page load.
     */
    public function testTheOneTabStopIsTodayWhenTodayIsInThisYear(): void
    {
        $this->assertSame('2026-08-18', CalendarYear::build(2026, [], '2026-08-18')['focus']);

        // A year today is not in has no such day and opens on its 1st.
        $this->assertSame('2027-01-01', CalendarYear::build(2027, [], '2026-08-18')['focus']);
        $this->assertSame('2025-01-01', CalendarYear::build(2025, [], '2026-08-18')['focus']);

        // ⚠️ AND IT IS ALWAYS A DAY THE GRID ACTUALLY DREW, or the tab stop is
        // on nothing and the grid has none at all.
        foreach ([2024, 2025, 2026, 2027] as $year) {
            $built = CalendarYear::build($year, [], '2026-08-18');
            $keys = [];

            foreach ($built['months'] as $month) {
                foreach ($month['cells'] as $cell) {
                    if ($cell !== null) {
                        $keys[] = $cell['key'];
                    }
                }
            }

            $this->assertContains($built['focus'], $keys, "The tab stop of {$year} is not a day it draws.");
        }
    }

    public function testTheYearReportsWhatItHoldsAndItsFullestDay(): void
    {
        $year = CalendarYear::build(2026, [
            $this->chip('2026-03-04'),
            $this->chip('2026-03-04'),
            $this->chip('2026-03-04'),
            $this->chip('2026-09-09'),
            // Not this year, so not in either number.
            $this->chip('2025-03-04'),
        ], '2026-08-18');

        $this->assertSame(4, $year['total']);
        $this->assertSame(3, $year['busiest']);

        $march = $year['months'][2]['cells'];
        $fourth = array_values(array_filter(
            $march,
            static fn ($cell): bool => $cell !== null && $cell['key'] === '2026-03-04'
        ))[0];

        $this->assertSame(3, $fourth['count']);
        $this->assertSame(2, $fourth['level']);

        // An empty year is zero on both counts rather than a max() of nothing.
        $empty = CalendarYear::build(2026, [], '2026-08-18');
        $this->assertSame(0, $empty['total']);
        $this->assertSame(0, $empty['busiest']);
    }
}
