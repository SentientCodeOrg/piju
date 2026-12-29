<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarMonth;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * `?month=` reaches this from a URL bar and from bookmarks, so every shape has
 * to land on a month. The interesting cases are the ones that look valid:
 * 2026-13 passes the regex and is not a month, and Carbon's default parsing
 * keeps TODAY's day-of-month, which turns 2026-02 read on the 31st into March.
 */
class CalendarMonthTest extends TestCase
{
    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function testAWellFormedMonthIsTheFirstOfThatMonth(): void
    {
        Carbon::setTestNow('2026-08-18 12:00:00');

        $this->assertSame('2026-11-01', CalendarMonth::from('2026-11')->format('Y-m-d'));
    }

    /**
     * The bug this class exists to prevent: parsed with a plain 'Y-m' Carbon
     * fills the day from today, so asking for February on the 31st of a
     * 31-day month overflows into March.
     */
    public function testAShortMonthReadOnADayItDoesNotHaveStaysInThatMonth(): void
    {
        Carbon::setTestNow('2026-08-31 09:00:00');

        $this->assertSame('2026-02-01', CalendarMonth::from('2026-02')->format('Y-m-d'));
    }

    #[DataProvider('junkProvider')]
    public function testJunkFallsBackToTheCurrentMonth($raw): void
    {
        Carbon::setTestNow('2026-08-18 12:00:00');

        $this->assertSame('2026-08-01', CalendarMonth::from($raw)->format('Y-m-d'));
    }

    public static function junkProvider(): array
    {
        return [
            'absent' => [null],
            'empty' => [''],
            'month 13' => ['2026-13'],
            'month 00' => ['2026-00'],
            'unpadded' => ['2026-2'],
            'a date' => ['2026-02-14'],
            'words' => ['next month'],
            'an array, as ?month[]=a gives' => [['a']],
            'an integer' => [202608],
        ];
    }

    public function testTheResultIsMidnight(): void
    {
        Carbon::setTestNow('2026-08-18 12:34:56');

        $this->assertSame('00:00:00', CalendarMonth::from('2026-08')->format('H:i:s'));
    }
}
