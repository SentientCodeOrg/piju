<?php

namespace Tests\Unit\Tasks;

use App\Services\DueBucket;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Five buckets, four boundaries, and every one of them an off-by-one.
 *
 * ⚠️ The one that matters: **a task due today is not overdue.** Getting it
 * wrong turns every morning into a page of red, and `Task::isOverdue()` already
 * makes the same distinction for the same reason.
 */
final class DueBucketTest extends TestCase
{
    private const TODAY = '2026-08-18';

    private function today(): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d', self::TODAY);
    }

    #[DataProvider('boundaryProvider')]
    public function testTheBoundaries(?string $due, string $expected): void
    {
        $this->assertSame($expected, DueBucket::for($due, $this->today()));
    }

    public static function boundaryProvider(): array
    {
        return [
            'yesterday is overdue' => ['2026-08-17', DueBucket::OVERDUE],
            'last year is overdue' => ['2025-01-01', DueBucket::OVERDUE],
            'today is today, not overdue' => ['2026-08-18', DueBucket::TODAY],
            'tomorrow is soon' => ['2026-08-19', DueBucket::SOON],
            'the seventh day is still soon' => ['2026-08-25', DueBucket::SOON],
            'the eighth day is later' => ['2026-08-26', DueBucket::LATER],
            'next year is later' => ['2027-01-01', DueBucket::LATER],
            'no date is undated' => [null, DueBucket::UNDATED],
            'an empty string is undated' => ['', DueBucket::UNDATED],
            'whitespace is undated' => ['   ', DueBucket::UNDATED],
        ];
    }

    /**
     * The product formats dates itself, but a row could arrive from a source
     * that hands back a timestamp. The day is what matters.
     */
    public function testATimestampIsReadAsItsDay(): void
    {
        $this->assertSame(DueBucket::TODAY, DueBucket::for('2026-08-18 23:59:00', $this->today()));
    }

    public function testSomethingThatIsNotADateIsUndatedRatherThanAnError(): void
    {
        $this->assertSame(DueBucket::UNDATED, DueBucket::for('not a date', $this->today()));
        $this->assertSame(DueBucket::UNDATED, DueBucket::for('2026-13-45', $this->today()));
    }

    public function testGroupingKeepsReadingOrder(): void
    {
        $grouped = DueBucket::group([
            ['due_date' => null],
            ['due_date' => '2027-01-01'],
            ['due_date' => '2026-08-18'],
            ['due_date' => '2026-08-01'],
            ['due_date' => '2026-08-20'],
        ], $this->today());

        // Late first, because that is what the page is for; undated last.
        $this->assertSame(
            [DueBucket::OVERDUE, DueBucket::TODAY, DueBucket::SOON, DueBucket::LATER, DueBucket::UNDATED],
            array_keys($grouped)
        );
    }

    /**
     * A heading with nothing under it says only that the concept exists.
     */
    public function testEmptyBucketsAreNotReturned(): void
    {
        $grouped = DueBucket::group([['due_date' => '2026-08-18']], $this->today());

        $this->assertSame([DueBucket::TODAY], array_keys($grouped));
    }

    public function testGroupingAnEmptyLaneReturnsNothing(): void
    {
        $this->assertSame([], DueBucket::group([], $this->today()));
    }
}
