<?php

namespace Tests\Unit;

use App\Models\Habit;
use App\Services\HabitReward;
use App\Services\HabitSchedule;
use App\Services\HabitStreak;
use PHPUnit\Framework\TestCase;

/**
 * Pure habit arithmetic — no container, no database.
 */
class HabitMathTest extends TestCase
{
    public function test_daily_schedule_expects_every_weekday(): void
    {
        $schedule = HabitSchedule::daily();

        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-14')); // Mon
        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-20')); // Sun
    }

    public function test_weekday_mask_skips_other_days(): void
    {
        $schedule = ['days' => [1, 3, 5]]; // Mon Wed Fri

        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-14'));
        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-15'));
        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-16'));
    }

    public function test_starts_on_and_ends_on_bound_expectation(): void
    {
        $schedule = HabitSchedule::daily();

        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-10', '2026-09-14', null));
        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-14', '2026-09-14', '2026-09-14'));
        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_DAILY, $schedule, '2026-09-15', '2026-09-14', '2026-09-14'));
    }

    public function test_weekly_expects_any_day_in_range(): void
    {
        $schedule = ['times_per_week' => 3];

        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_WEEKLY, $schedule, '2026-09-15', '2026-09-14', null));
        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_WEEKLY, $schedule, '2026-09-13', '2026-09-14', null));
        $this->assertSame(3, HabitSchedule::weeklyQuota($schedule));
    }

    public function test_interval_expects_every_n_days_from_starts_on(): void
    {
        $schedule = ['every' => 3];

        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_INTERVAL, $schedule, '2026-09-14', '2026-09-14', null));
        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_INTERVAL, $schedule, '2026-09-15', '2026-09-14', null));
        $this->assertFalse(HabitSchedule::expects(Habit::FREQUENCY_INTERVAL, $schedule, '2026-09-16', '2026-09-14', null));
        $this->assertTrue(HabitSchedule::expects(Habit::FREQUENCY_INTERVAL, $schedule, '2026-09-17', '2026-09-14', null));
    }

    public function test_iso_week_key_is_monday(): void
    {
        $this->assertSame('2026-09-14', HabitSchedule::isoWeekKey('2026-09-14')); // Mon
        $this->assertSame('2026-09-14', HabitSchedule::isoWeekKey('2026-09-20')); // Sun
    }

    public function test_streak_skips_unmet_current_day(): void
    {
        $expected = ['2026-09-12', '2026-09-13', '2026-09-14'];
        $kept = ['2026-09-12' => true, '2026-09-13' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14');

        $this->assertSame(2, $streak['current']);
        $this->assertFalse($streak['current_kept']);
    }

    public function test_streak_breaks_on_past_miss(): void
    {
        $expected = ['2026-09-12', '2026-09-13', '2026-09-14'];
        $kept = ['2026-09-12' => true, '2026-09-14' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14');

        $this->assertSame(1, $streak['current']);
        $this->assertTrue($streak['current_kept']);
    }

    public function test_streak_bridges_a_skipped_day_inside_the_run(): void
    {
        $expected = ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14'];
        // 09-11 is skipped, neither kept nor missed — every other day is kept.
        $kept = [
            '2026-09-10' => true,
            '2026-09-12' => true,
            '2026-09-13' => true,
            '2026-09-14' => true,
        ];
        $bridged = ['2026-09-11' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14', $bridged);

        // The skip bridges the run rather than joining it: the streak keeps
        // going across the skipped day, but the day itself is not counted.
        $this->assertSame(4, $streak['current']);
        $this->assertSame(4, $streak['longest']);
        $this->assertTrue($streak['current_kept']);
    }

    public function test_streak_breaks_on_a_missed_not_skipped_day(): void
    {
        $expected = ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14'];
        // Same shape as the bridged case above, but 09-11 is a genuine miss —
        // not passed in $bridgedDays at all.
        $kept = [
            '2026-09-10' => true,
            '2026-09-12' => true,
            '2026-09-13' => true,
            '2026-09-14' => true,
        ];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14');

        // The miss stops the walk-back cold; 09-10's kept day is orphaned.
        $this->assertSame(3, $streak['current']);
        $this->assertSame(3, $streak['longest']);
        $this->assertTrue($streak['current_kept']);
    }

    public function test_streak_bridges_consecutive_skips(): void
    {
        $expected = ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14'];
        $kept = ['2026-09-10' => true, '2026-09-13' => true, '2026-09-14' => true];
        $bridged = ['2026-09-11' => true, '2026-09-12' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14', $bridged);

        $this->assertSame(3, $streak['current']);
        $this->assertSame(3, $streak['longest']);
    }

    public function test_streak_bridges_a_skip_on_the_first_day_of_the_window(): void
    {
        $expected = ['2026-09-10', '2026-09-11', '2026-09-12'];
        $kept = ['2026-09-11' => true, '2026-09-12' => true];
        $bridged = ['2026-09-10' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-12', $bridged);

        // Walking back hits the bridged boundary day and simply stops there —
        // it does not count as a break.
        $this->assertSame(2, $streak['current']);
        $this->assertSame(2, $streak['longest']);
    }

    public function test_streak_bridges_a_skip_on_the_last_day_of_the_window(): void
    {
        $expected = ['2026-09-12', '2026-09-13', '2026-09-14'];
        $kept = ['2026-09-12' => true, '2026-09-13' => true];
        // Today itself is skipped, not kept.
        $bridged = ['2026-09-14' => true];

        $streak = HabitStreak::measure($expected, $kept, '2026-09-14', $bridged);

        // Skipping today is not a break either — the run through yesterday
        // still stands — but today itself is not "kept".
        $this->assertSame(2, $streak['current']);
        $this->assertSame(2, $streak['longest']);
        $this->assertFalse($streak['current_kept']);
    }

    public function test_reward_credit_and_double_debit(): void
    {
        $this->assertSame(10, HabitReward::creditAmount(10));
        $this->assertSame(20, HabitReward::debitAmount(10));
        $this->assertSame(50, HabitReward::streakBonusAmount(10));
        $this->assertSame(15, HabitReward::comebackAmount(10));
        $this->assertSame(1, HabitReward::noteAmount());
        $this->assertSame(10, HabitReward::perfectWeekAmount(10));
        $this->assertSame([7, 30, 100], HabitReward::milestones());
    }

    public function test_reward_balance_may_go_negative(): void
    {
        $balance = HabitReward::balance([
            ['kind' => 'credit', 'amount' => 10],
            ['kind' => 'debit', 'amount' => 20],
            ['kind' => 'debit', 'amount' => 20],
        ]);

        $this->assertSame(-30, $balance);
        $this->assertSame('-€30', HabitReward::format($balance));
    }

    public function test_reward_format_positive(): void
    {
        $this->assertSame('€1,200', HabitReward::format(1200));
        $this->assertSame('$50', HabitReward::format(50, 'USD'));
        $this->assertSame('CHF 12', HabitReward::format(12, 'CHF'));
    }
}
