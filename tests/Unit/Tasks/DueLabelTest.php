<?php

namespace Tests\Unit\Tasks;

use App\Services\DueLabel;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Which form a due date is said in.
 *
 * ⚠️ Only {@see DueLabel::classify()} is exercised here. The other half calls
 * `__()` and `translatedFormat()`, which need a container this harness does not
 * boot — and a test that asserted "Saturday" would be asserting Carbon's
 * translation table rather than this product's boundaries. Those boundaries are
 * all off-by-ones, and they are the whole risk.
 *
 * The English words themselves are pinned in tests/Tasks/DueLabelWordsTest.php,
 * which does have a container.
 */
final class DueLabelTest extends TestCase
{
    private const TODAY = '2026-08-18';

    private function today(): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d', self::TODAY);
    }

    #[DataProvider('boundaryProvider')]
    public function testTheBoundaries(?string $due, string $expected): void
    {
        $this->assertSame($expected, DueLabel::classify($due, $this->today())['kind']);
    }

    public static function boundaryProvider(): array
    {
        // 2026-08-18 is a Tuesday.
        return [
            'today has a name of its own' => ['2026-08-18', DueLabel::TODAY],
            'so does tomorrow' => ['2026-08-19', DueLabel::TOMORROW],
            'and yesterday' => ['2026-08-17', DueLabel::YESTERDAY],

            // The weekday window: two days out to six.
            'two days out is a weekday' => ['2026-08-20', DueLabel::WEEKDAY],
            'the sixth day is still a weekday' => ['2026-08-24', DueLabel::WEEKDAY],
            // ⚠️ The boundary the whole idea rests on: a week from Tuesday is
            // also a Tuesday, and "Tuesday" would name two days at once.
            'the seventh day is a date' => ['2026-08-25', DueLabel::DATE],

            // Backwards, only the day before is named — see the class comment.
            'two days ago is a date, not "last Sunday"' => ['2026-08-16', DueLabel::DATE],
            'long overdue is a date' => ['2026-01-05', DueLabel::DATE],

            'another year carries its year' => ['2027-01-05', DueLabel::DATE_WITH_YEAR],
            'so does a past one' => ['2025-12-31', DueLabel::DATE_WITH_YEAR],

            'no date says nothing' => [null, DueLabel::NONE],
            'an empty string is not a date' => ['', DueLabel::NONE],
            'nor is a blank one' => ['   ', DueLabel::NONE],
        ];
    }

    /**
     * ⚠️ Carbon ROLLS OVER rather than refusing: '2026-13-45' parses happily
     * into February 2027 and would be labelled as though somebody meant it.
     */
    #[DataProvider('nonsenseProvider')]
    public function testNonsenseIsNotADate(string $due): void
    {
        $this->assertSame(DueLabel::NONE, DueLabel::classify($due, $this->today())['kind']);
    }

    public static function nonsenseProvider(): array
    {
        return [
            'month 13' => ['2026-13-01'],
            'day 45' => ['2026-08-45'],
            'not a date at all' => ['tomorrow'],
            'the wrong order' => ['18/08/2026'],
        ];
    }

    /**
     * A datetime is read as the day it starts on, which is what every caller
     * here has: `tasks.due_date` is cast to `date:Y-m-d`, but My Tasks passes
     * strings straight out of a raw query and some of those carry a time.
     */
    public function testATimestampIsReadAsItsDay(): void
    {
        $this->assertSame(
            DueLabel::TOMORROW,
            DueLabel::classify('2026-08-19 17:30:00', $this->today())['kind']
        );
    }

    /**
     * The date travels with the shape, so a caller that wants to format it
     * itself does not have to parse the string a second time.
     */
    public function testTheParsedDateComesBack(): void
    {
        $shape = DueLabel::classify('2026-08-20', $this->today());

        $this->assertNotNull($shape['date']);
        $this->assertSame('2026-08-20', $shape['date']->format('Y-m-d'));
        $this->assertSame('00:00:00', $shape['date']->format('H:i:s'));
    }

    // ------------------------------------------------------------- how late

    /**
     * ⚠️ NULL IS "NOT LATE", and every caller tests for it that way — so the
     * boundary between one day late and none has to be exact in both
     * directions. Today is not late; tomorrow is not late; yesterday is.
     */
    #[DataProvider('latenessProvider')]
    public function testHowLate(?string $due, ?int $expected): void
    {
        $this->assertSame($expected, DueLabel::lateBy($due, $this->today()));
    }

    public static function latenessProvider(): array
    {
        return [
            'yesterday is one day late' => ['2026-08-17', 1],
            'two days ago is two' => ['2026-08-16', 2],
            'a long way back counts the whole way' => ['2026-01-05', 225],
            'across a year boundary too' => ['2025-08-18', 365],

            // ⚠️ The three that must answer null, because a caller uses "is
            // there a number" as the whole test of whether to say anything.
            'today is not late' => ['2026-08-18', null],
            'tomorrow is not late' => ['2026-08-19', null],
            'next year is not late' => ['2027-01-05', null],

            'no date is not late' => [null, null],
            'an empty string is not late' => ['', null],
            'nonsense is not late' => ['2026-13-45', null],
        ];
    }

    /**
     * The same tolerance classify() documents: a timestamp is the day it starts
     * on, not a fraction of one either side of the boundary.
     */
    public function testATimestampIsCountedAsItsDay(): void
    {
        $this->assertSame(1, DueLabel::lateBy('2026-08-17 23:59:00', $this->today()));
    }
}
