<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\RecurrenceRule;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * When the next occurrence of a repeating task falls.
 *
 * Pure date arithmetic, so the awkward cases can be asked directly instead of
 * waiting for February. The two worth having are:
 *
 *  - ⚠️ MONTH-END. Carbon's plain addMonth() turns 31 January into 3 March, so
 *    a monthly task anchored on a long month walks forward through the year and
 *    lands on a different date every time.
 *  - ⚠️ WEEKDAY LISTS. "Every Monday and Thursday" is two dates a week from one
 *    rule, so the step is to the next LISTED day, and only a spent week
 *    advances the interval.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/RecurrenceRuleTest.php
 */
final class RecurrenceRuleTest extends TestCase
{
    /**
     * @return array<string, array{0: string, 1: string, 2: int, 3: string}>
     */
    public static function steps(): array
    {
        return [
            'daily' => ['2026-03-10', RecurrenceRule::DAILY, 1, '2026-03-11'],
            'every third day' => ['2026-03-10', RecurrenceRule::DAILY, 3, '2026-03-13'],
            'weekly' => ['2026-03-10', RecurrenceRule::WEEKLY, 1, '2026-03-17'],
            'fortnightly' => ['2026-03-10', RecurrenceRule::WEEKLY, 2, '2026-03-24'],
            'monthly' => ['2026-03-10', RecurrenceRule::MONTHLY, 1, '2026-04-10'],
            'quarterly' => ['2026-03-10', RecurrenceRule::MONTHLY, 3, '2026-06-10'],
            'yearly' => ['2026-03-10', RecurrenceRule::YEARLY, 1, '2027-03-10'],
            'over a year end' => ['2026-12-28', RecurrenceRule::WEEKLY, 1, '2027-01-04'],
        ];
    }

    #[DataProvider('steps')]
    public function test_a_rule_lands_on_the_expected_date(
        string $from,
        string $frequency,
        int $interval,
        string $expected
    ): void {
        $this->assertSame(
            $expected,
            RecurrenceRule::next(Carbon::parse($from), $frequency, $interval)->format('Y-m-d')
        );
    }

    /**
     * ⚠️ The 31st, monthly, is the last day of the next month — not the 3rd of
     * the one after. Plain addMonth() overflows and the series drifts.
     */
    public function test_a_month_end_anchor_clamps_instead_of_overflowing(): void
    {
        $this->assertSame(
            '2026-02-28',
            RecurrenceRule::next(Carbon::parse('2026-01-31'), RecurrenceRule::MONTHLY)->format('Y-m-d')
        );

        $this->assertSame(
            '2026-04-30',
            RecurrenceRule::next(Carbon::parse('2026-03-31'), RecurrenceRule::MONTHLY)->format('Y-m-d')
        );
    }

    public function test_a_leap_day_yearly_clamps_too(): void
    {
        $this->assertSame(
            '2029-02-28',
            RecurrenceRule::next(Carbon::parse('2028-02-29'), RecurrenceRule::YEARLY)->format('Y-m-d')
        );
    }

    /**
     * Monday and Thursday, from a Tuesday, is that Thursday.
     */
    public function test_a_weekday_list_steps_to_the_next_listed_day(): void
    {
        // 2026-03-10 is a Tuesday.
        $this->assertSame(
            '2026-03-12',
            RecurrenceRule::next(Carbon::parse('2026-03-10'), RecurrenceRule::WEEKLY, 1, [1, 4])->format('Y-m-d')
        );
    }

    /**
     * Past the last listed day, the interval finally advances a week.
     */
    public function test_a_spent_week_wraps_to_the_first_listed_day(): void
    {
        // 2026-03-12 is a Thursday; the list ends there, so next is Monday.
        $this->assertSame(
            '2026-03-16',
            RecurrenceRule::next(Carbon::parse('2026-03-12'), RecurrenceRule::WEEKLY, 1, [1, 4])->format('Y-m-d')
        );
    }

    public function test_rubbish_in_a_weekday_list_is_ignored_rather_than_fatal(): void
    {
        $this->assertSame(
            '2026-03-12',
            RecurrenceRule::next(Carbon::parse('2026-03-10'), RecurrenceRule::WEEKLY, 1, [0, 4, 99, -3])
                ->format('Y-m-d')
        );

        // Nothing usable at all falls back to plain weekly.
        $this->assertSame(
            '2026-03-17',
            RecurrenceRule::next(Carbon::parse('2026-03-10'), RecurrenceRule::WEEKLY, 1, [0, 99])->format('Y-m-d')
        );
    }

    /**
     * A rule that silently stops is indistinguishable from one nobody set, so
     * an unknown frequency repeats rather than never firing again.
     */
    public function test_an_unknown_frequency_still_produces_a_date(): void
    {
        $this->assertSame(
            '2026-03-11',
            RecurrenceRule::next(Carbon::parse('2026-03-10'), 'fortnightly-ish')->format('Y-m-d')
        );
    }

    public function test_an_interval_below_one_is_read_as_one(): void
    {
        foreach ([0, -5] as $interval) {
            $this->assertSame(
                '2026-03-11',
                RecurrenceRule::next(Carbon::parse('2026-03-10'), RecurrenceRule::DAILY, $interval)->format('Y-m-d')
            );
        }
    }

    public function test_an_absurd_interval_is_clamped(): void
    {
        $this->assertSame(
            '2027-03-10',
            RecurrenceRule::next(Carbon::parse('2026-03-10'), RecurrenceRule::DAILY, 99999)->format('Y-m-d')
        );
    }

    /**
     * The anchor belongs to the caller. Mutating it would move the task the
     * rule was read from.
     */
    public function test_the_anchor_is_not_mutated(): void
    {
        $anchor = Carbon::parse('2026-03-10');
        RecurrenceRule::next($anchor, RecurrenceRule::MONTHLY, 6);

        $this->assertSame('2026-03-10', $anchor->format('Y-m-d'));
    }

    public function test_weekdays_are_parsed_back_out_of_storage(): void
    {
        $this->assertSame([1, 4], RecurrenceRule::parseWeekdays('1,4'));
        $this->assertSame([], RecurrenceRule::parseWeekdays(null));
        $this->assertSame([], RecurrenceRule::parseWeekdays('   '));
        $this->assertSame([2], RecurrenceRule::parseWeekdays('2,9,0'));
    }
}
