<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Habit;
use App\Models\HabitCheckin;
use App\Models\HabitQuote;
use App\Models\HabitRewardEntry;
use App\Support\Habits\StockQuotes;
use App\Models\User;
use App\Services\HabitService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Personal habits — check-in, Reward-mode ledger, settle-on-read.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HabitServiceTest.php
 */
final class HabitServiceTest extends TestCase
{
    private User $reader;

    private HabitService $habits;

    /** @var CarbonImmutable Fixed "now" for the reader's clock. */
    private CarbonImmutable $now;

    protected function setUp(): void
    {
        parent::setUp();

        $this->now = CarbonImmutable::create(2026, 9, 14, 15, 0, 0, 'Europe/Rome');

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Habit Reader',
            'full_name' => 'Habit Reader',
            'email' => 'habits@piju.test',
            'password' => bcrypt('password'),
            'timezone' => 'Europe/Rome',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->reader = User::query()->findOrFail($id);

        $at = $this->now;
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($at) implements HostClock {
            public function __construct(private CarbonImmutable $at) {}

            public function timezoneFor(int $userId): DateTimeZone
            {
                unset($userId);

                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                unset($userId);

                return $this->at;
            }
        });

        $this->habits = $this->app->make(HabitService::class);
    }

    public function test_check_in_credits_the_stash_once(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
            'reward_aim' => 'New bike',
            'reward_target' => 500,
        ]);

        $first = $this->habits->checkIn($habit);
        $second = $this->habits->checkIn($habit->fresh());

        $this->assertTrue($first['kept']);
        $this->assertSame(10, $first['balance']);
        $this->assertSame('€10', $first['balanceLabel']);
        $this->assertSame(10, $second['balance']);
        $this->assertSame(1, HabitCheckin::query()->where('habit_id', $habit->id)->count());
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_KEPT)
            ->count());
    }

    public function test_uncheck_removes_today_credit(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->habits->checkIn($habit);
        $after = $this->habits->uncheck($habit->fresh());

        $this->assertFalse($after['kept']);
        $this->assertSame(0, $after['balance']);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    public function test_miss_settles_once_on_read_and_today_does_not(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        // Habit was created "today" — backdate starts_on and reward_started_on
        // so yesterday was expected and unsettled.
        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(3)->utc(),
            'starts_on' => $this->now->subDays(3)->format('Y-m-d'),
            'reward_started_on' => $this->now->subDays(3)->format('Y-m-d'),
        ]);
        $habit = $habit->fresh();

        $this->habits->settleHabit($habit);

        $misses = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->get();

        // Sep 11, 12, 13 — three past expected days, not the 14th.
        $this->assertCount(3, $misses);
        $this->assertSame(20, (int) $misses->first()->amount);

        $balanceBefore = -60;
        $this->assertSame(
            $balanceBefore,
            \App\Services\HabitReward::balance(
                $misses->map(fn ($e) => ['kind' => $e->kind, 'amount' => (int) $e->amount])->all()
            )
        );

        // Idempotent.
        $this->habits->settleHabit($habit->fresh());
        $this->assertSame(3, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->count());

        // No miss for today.
        $this->assertFalse(
            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-14')
                ->where('reason', HabitRewardEntry::REASON_MISS)
                ->exists()
        );
    }

    public function test_enabling_reward_mid_flight_does_not_backfill(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => false,
        ]);

        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(5)->utc(),
            'starts_on' => $this->now->subDays(5)->format('Y-m-d'),
        ]);

        $this->habits->update($habit->fresh(), [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $habit = $habit->fresh();
        $this->assertSame('2026-09-14', $habit->reward_started_on->format('Y-m-d'));

        $this->habits->settleHabit($habit);

        $this->assertSame(0, HabitRewardEntry::query()->where('habit_id', $habit->id)->count());
    }

    public function test_schedule_change_with_reward_does_not_backfill_misses(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Weekdays only',
            'schedule' => ['days' => [1, 2, 3, 4, 5]],
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(10)->utc(),
            'starts_on' => $this->now->subDays(10)->format('Y-m-d'),
            'reward_started_on' => $this->now->subDays(10)->format('Y-m-d'),
        ]);

        // Expanding to include weekends must not debit past Saturdays/Sundays.
        $this->habits->update($habit->fresh(), [
            'title' => 'Every day',
            'schedule' => ['days' => [1, 2, 3, 4, 5, 6, 7]],
        ]);

        $habit = $habit->fresh();
        $this->assertSame('2026-09-14', $habit->reward_started_on->format('Y-m-d'));

        $this->habits->settleHabit($habit);

        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->count());
    }

    public function test_archive_hides_habit_from_screen(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->archive($habit);
        $screen = $this->habits->forScreen((int) $this->reader->id);

        $this->assertSame([], $screen['habits']);
        $this->assertNull($this->habits->findOwned((int) $this->reader->id, (int) $habit->id));
    }

    public function test_habits_page_renders_inertia_props(): void
    {
        $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
            'reward_aim' => 'New bike',
        ]);

        $this->actingAs($this->reader)
            ->get('/habits')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Habits')
                ->has('habits', 1)
                ->where('habits.0.title', 'Exercise')
                ->where('habits.0.reward.enabled', true)
                ->where('habits.0.frequency', 'daily')
                ->where('today', '2026-09-14')
                ->has('labels.empty')
                ->has('urls.note'));
    }

    public function test_checkin_endpoint_returns_json_status(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $habit->id . '/checkin')
            ->assertOk()
            ->assertJson([
                'success' => true,
                'kept' => true,
                'met' => true,
                'balance' => 10,
                'balanceLabel' => '€10',
            ]);
    }

    public function test_count_goal_credits_only_when_met(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Read',
            'goal_kind' => Habit::GOAL_COUNT,
            'goal_target' => 8,
            'goal_unit_name' => 'pages',
            'check_mode' => Habit::CHECK_AUTO,
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $partial = $this->habits->checkIn($habit);
        $this->assertFalse($partial['met']);
        $this->assertSame(1, $partial['amount']);
        $this->assertSame(0, $partial['balance']);

        HabitCheckin::query()->where('habit_id', $habit->id)->update(['amount' => 7]);
        $still = $this->habits->checkIn($habit->fresh());
        // auto: 7 + 1 = 8 → newly met
        $this->assertTrue($still['met']);
        $this->assertSame(8, $still['amount']);
        $this->assertSame(10, $still['balance']);
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_KEPT)
            ->count());
    }

    public function test_auto_count_uncheck_steps_down_one(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Read',
            'goal_kind' => Habit::GOAL_COUNT,
            'goal_target' => 8,
            'goal_unit_name' => 'pages',
            'check_mode' => Habit::CHECK_AUTO,
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-14',
            'amount' => 3,
            'note' => null,
            'created_at' => now(),
        ]);

        $after = $this->habits->uncheck($habit->fresh());
        $this->assertFalse($after['met']);
        $this->assertSame(2, $after['amount']);
        $this->assertSame(1, HabitCheckin::query()->where('habit_id', $habit->id)->count());

        HabitCheckin::query()->where('habit_id', $habit->id)->update(['amount' => 8]);
        HabitRewardEntry::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-14',
            'kind' => HabitRewardEntry::KIND_CREDIT,
            'amount' => 10,
            'reason' => HabitRewardEntry::REASON_KEPT,
            'created_at' => now(),
        ]);

        $fromMet = $this->habits->uncheck($habit->fresh());
        $this->assertFalse($fromMet['met']);
        $this->assertSame(7, $fromMet['amount']);
        $this->assertSame(0, $fromMet['balance']);
        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_KEPT)
            ->count());

        HabitCheckin::query()->where('habit_id', $habit->id)->update(['amount' => 1]);
        $last = $this->habits->uncheck($habit->fresh());
        $this->assertSame(0, $last['amount']);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    public function test_weekly_miss_settles_closed_week_under_quota(): void
    {
        // Today is Mon 2026-09-14 — previous ISO week is 2026-09-07..13.
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Gym',
            'frequency' => Habit::FREQUENCY_WEEKLY,
            'schedule' => ['times_per_week' => 3],
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(10)->utc(),
            'starts_on' => '2026-09-07',
            'reward_started_on' => '2026-09-07',
        ]);

        // Only two met days in the closed week — under quota of 3.
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-08',
            'amount' => 1,
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'created_at' => now(),
        ]);

        $this->habits->settleHabit($habit->fresh());

        $miss = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->get();

        $this->assertCount(1, $miss);
        $this->assertSame('2026-09-07', $miss->first()->day->format('Y-m-d'));
        $this->assertSame(20, (int) $miss->first()->amount);

        // Current week (starting Mon 14) must not settle.
        $this->assertFalse(
            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-14')
                ->where('reason', HabitRewardEntry::REASON_MISS)
                ->exists()
        );
    }

    public function test_streak_bonus_credits_once_at_seven(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(10)->utc(),
            'starts_on' => '2026-09-08',
            'reward_started_on' => '2026-09-08',
        ]);

        // Six prior met days (Sep 8–13); today completes streak 7.
        foreach (['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'] as $day) {
            HabitCheckin::query()->create([
                'habit_id' => $habit->id,
                'user_id' => $this->reader->id,
                'day' => $day,
                'amount' => 1,
                'created_at' => now(),
            ]);
            HabitRewardEntry::query()->create([
                'habit_id' => $habit->id,
                'user_id' => $this->reader->id,
                'day' => $day,
                'kind' => HabitRewardEntry::KIND_CREDIT,
                'amount' => 10,
                'reason' => HabitRewardEntry::REASON_KEPT,
                'created_at' => now(),
            ]);
        }

        $status = $this->habits->checkIn($habit->fresh());

        $this->assertSame(7, $status['streak']);
        $this->assertTrue(
            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('reason', HabitRewardEntry::REASON_STREAK_7)
                ->exists()
        );
        // prior kept 60 + perfect_week 10 (closed Sep 8–13) + today kept 10 + streak_7 50
        $this->assertSame(130, $status['balance']);
        $this->assertSame(50, (int) HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_STREAK_7)
            ->value('amount'));
    }

    public function test_resolve_ends_on_for_duration_days(): void
    {
        $this->assertSame(
            '2026-09-20',
            $this->habits->resolveEndsOn('2026-09-14', Habit::DURATION_DAYS, 7, null),
        );
        $this->assertNull(
            $this->habits->resolveEndsOn('2026-09-14', Habit::DURATION_FOREVER, null, null),
        );
        $this->assertSame(
            '2026-10-01',
            $this->habits->resolveEndsOn('2026-09-14', Habit::DURATION_CUSTOM, null, '2026-10-01'),
        );
    }

    public function test_skip_marks_today_skipped_without_credit(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $status = $this->habits->skip($habit);

        $this->assertTrue($status['skipped']);
        $this->assertFalse($status['kept']);
        $this->assertSame(0, $status['amount']);

        $row = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-14')
            ->first();

        $this->assertNotNull($row);
        $this->assertTrue((bool) $row->skipped);
        $this->assertSame(0, (int) $row->amount);
    }

    public function test_skip_leaves_a_kept_day_alone(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $kept = $this->habits->checkIn($habit);
        $this->assertTrue($kept['kept']);

        $status = $this->habits->skip($habit->fresh());

        $this->assertTrue($status['kept']);
        $this->assertFalse($status['skipped']);
        $this->assertGreaterThan(0, $status['amount']);

        $row = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-14')
            ->first();

        $this->assertNotNull($row);
        $this->assertFalse((bool) $row->skipped);
        $this->assertSame((int) $kept['amount'], (int) $row->amount);
    }

    public function test_uncheck_removes_skipped_day(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->skip($habit);
        $after = $this->habits->uncheck($habit->fresh());

        $this->assertFalse($after['skipped']);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    public function test_check_in_clears_skipped(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->habits->skip($habit);
        $status = $this->habits->checkIn($habit->fresh());

        $this->assertTrue($status['kept']);
        $this->assertFalse($status['skipped']);

        $row = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-14')
            ->first();

        $this->assertNotNull($row);
        $this->assertFalse((bool) $row->skipped);
    }

    public function test_pause_hides_today_from_expected(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->setPause($habit, '2026-09-20');
        $screen = $this->habits->forScreen((int) $this->reader->id);

        $this->assertFalse($screen['habits'][0]['week'][0]['expected']);
        $this->assertSame('2026-09-20', $screen['habits'][0]['pausedUntil']);
    }

    public function test_restore_unarchives_habit(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->archive($habit);
        $this->assertNull($this->habits->findOwned((int) $this->reader->id, (int) $habit->id));

        $archived = $this->habits->findOwned((int) $this->reader->id, (int) $habit->id, true);
        $this->assertNotNull($archived);

        $this->habits->restore($archived);
        $this->assertNotNull($this->habits->findOwned((int) $this->reader->id, (int) $habit->id));

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $this->assertCount(1, $screen['habits']);
        $this->assertSame([], $screen['archived']);
    }

    public function test_reorder_rewrites_positions(): void
    {
        $first = $this->habits->create((int) $this->reader->id, ['title' => 'First']);
        $second = $this->habits->create((int) $this->reader->id, ['title' => 'Second']);
        $third = $this->habits->create((int) $this->reader->id, ['title' => 'Third']);

        $this->habits->reorder((int) $this->reader->id, [
            (int) $third->id,
            (int) $first->id,
            (int) $second->id,
        ]);

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $this->assertSame('Third', $screen['habits'][0]['title']);
        $this->assertSame('First', $screen['habits'][1]['title']);
        $this->assertSame('Second', $screen['habits'][2]['title']);
    }

    public function test_ledger_for_user_returns_recent_entries(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->habits->checkIn($habit);

        $ledger = $this->habits->ledgerForUser((int) $this->reader->id);

        $this->assertCount(1, $ledger);
        $this->assertSame((int) $habit->id, $ledger[0]['habitId']);
        $this->assertSame('Exercise', $ledger[0]['habitTitle']);
        $this->assertSame(HabitRewardEntry::REASON_KEPT, $ledger[0]['reason']);
        $this->assertSame(10, $ledger[0]['signedAmount']);
        $this->assertSame('€10', $ledger[0]['label']);
    }

    public function test_settle_skips_skipped_day(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(3)->utc(),
            'starts_on' => $this->now->subDays(3)->format('Y-m-d'),
            'reward_started_on' => $this->now->subDays(3)->format('Y-m-d'),
        ]);
        $habit = $habit->fresh();

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-13',
            'amount' => 0,
            'skipped' => true,
            'created_at' => now(),
        ]);

        $this->habits->settleHabit($habit);

        $missDays = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->pluck('day')
            ->map(fn ($d) => $d->format('Y-m-d'))
            ->all();

        $this->assertContains('2026-09-11', $missDays);
        $this->assertContains('2026-09-12', $missDays);
        $this->assertNotContains('2026-09-13', $missDays);
    }

    public function test_create_with_quotes_for_screen_returns_them_and_quote_today(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'quotes' => [
                [
                    'source' => HabitQuote::SOURCE_STOCK,
                    'stock_key' => 'persist',
                    'enabled' => true,
                ],
                [
                    'source' => HabitQuote::SOURCE_CUSTOM,
                    'body' => 'My own line',
                    'enabled' => true,
                ],
            ],
        ]);

        $this->assertSame(2, HabitQuote::query()->where('habit_id', $habit->id)->count());

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $row = $screen['habits'][0];

        $this->assertCount(2, $row['quotes']);
        $this->assertSame(HabitQuote::SOURCE_STOCK, $row['quotes'][0]['source']);
        $this->assertSame('persist', $row['quotes'][0]['stockKey']);
        $this->assertSame(StockQuotes::body('persist'), $row['quotes'][0]['body']);
        $this->assertSame(HabitQuote::SOURCE_CUSTOM, $row['quotes'][1]['source']);
        $this->assertSame('My own line', $row['quotes'][1]['body']);
        $this->assertNotNull($row['quoteToday']);
        $this->assertContains($row['quoteToday'], array_column($row['quotes'], 'body'));
        $this->assertNotEmpty($screen['quoteCatalogue']);
    }

    /**
     * ⚠️ THE DIARY IS THE HABIT'S LOG NOW, NOT A NOTES LIST. This test used
     * to be named `test_diary_lists_only_nonempty_notes_newest_first` and
     * asserted that `2026-09-11` — a check-in with no note — was ABSENT from
     * the diary. That assertion was the bug FIX 1 closed: the diary is the
     * only place an OLDER day's note can be reached from, so a day that
     * could carry one must appear whether or not it does yet. Same fixture,
     * same four check-ins; the assertion changes from "3 rows, the noteless
     * day missing" to "4 rows, the noteless day present with `note === ''`".
     */
    public function test_diary_lists_every_checkin_day_including_one_with_no_note_yet(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => 'Older note',
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-12',
            'amount' => 0,
            'skipped' => true,
            'note' => 'Skipped day',
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-13',
            'amount' => 1,
            'skipped' => false,
            'note' => 'Newest note',
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-11',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $diary = $screen['habits'][0]['diary'];

        $this->assertCount(4, $diary);
        $this->assertSame('2026-09-13', $diary[0]['day']);
        $this->assertSame(
            Carbon::parse('2026-09-13')->translatedFormat('l j F Y'),
            $diary[0]['dayLabel'],
        );
        $this->assertSame('Newest note', $diary[0]['note']);
        $this->assertTrue($diary[0]['kept']);
        $this->assertSame('2026-09-12', $diary[1]['day']);
        $this->assertFalse($diary[1]['kept']);
        $this->assertTrue($diary[1]['skipped']);
        $this->assertSame('2026-09-11', $diary[2]['day']);
        $this->assertSame('', $diary[2]['note']);
        $this->assertFalse($diary[2]['skipped']);
        $this->assertTrue($diary[2]['kept']);
        $this->assertSame('2026-09-10', $diary[3]['day']);
        $this->assertSame('Older note', $diary[3]['note']);
    }

    public function test_update_replaces_quotes_list(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'quotes' => [
                [
                    'source' => HabitQuote::SOURCE_STOCK,
                    'stock_key' => 'persist',
                ],
                [
                    'source' => HabitQuote::SOURCE_CUSTOM,
                    'body' => 'First custom',
                ],
            ],
        ]);

        $this->habits->update($habit, [
            'quotes' => [
                [
                    'source' => HabitQuote::SOURCE_CUSTOM,
                    'body' => 'Replaced custom',
                ],
            ],
        ]);

        $quotes = HabitQuote::query()
            ->where('habit_id', $habit->id)
            ->orderBy('position')
            ->get();

        $this->assertCount(1, $quotes);
        $this->assertSame(HabitQuote::SOURCE_CUSTOM, $quotes[0]->source);
        $this->assertSame('Replaced custom', $quotes[0]->body);

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $this->assertCount(1, $screen['habits'][0]['quotes']);
        $this->assertSame('Replaced custom', $screen['habits'][0]['quotes'][0]['body']);
    }

    public function test_note_without_checkin_reports_failure_and_saves_nothing(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $response = $this->actingAs($this->reader)
            ->postJson('/habits/' . $habit->id . '/note', ['note' => 'Too early for a note']);

        $response->assertOk()->assertJson(['success' => false]);

        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    public function test_note_after_checkin_saves_and_reports_success(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->checkIn($habit);

        $response = $this->actingAs($this->reader)
            ->postJson('/habits/' . $habit->id . '/note', ['note' => 'Went well today']);

        $response->assertOk()->assertJson(['success' => true, 'note' => 'Went well today']);

        $this->assertSame(
            'Went well today',
            HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-14')
                ->value('note'),
        );
    }

    /**
     * The diary-edit feature's whole point: a reader revisits an old entry
     * and fixes or extends what they wrote at the time. `2026-09-10` is a
     * PAST day (the fixed "now" is 2026-09-14) that already has a check-in
     * row, so `setNote()` must write to THAT row, not today's, and answer
     * with `day`/`dayNote` naming the day it actually touched.
     */
    public function test_note_on_a_past_day_with_a_checkin_is_saved_and_names_that_day(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);

        $result = $this->habits->setNote($habit, 'Rewritten after the fact', '2026-09-10');

        $this->assertTrue($result['saved']);
        $this->assertSame('2026-09-10', $result['day']);
        $this->assertSame('Rewritten after the fact', $result['dayNote']);
        $this->assertSame(
            'Rewritten after the fact',
            HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-10')
                ->value('note'),
        );
    }

    /**
     * ⚠️ A DAY IS NOT A DIARY PAGE UNTIL IT HAS A ROW. `2026-09-10` never got
     * a check-in, so there is nothing for a note to belong to — the same
     * `noteNeedsCheckIn` refusal today's path takes, just reached through the
     * `$day` argument instead of the default. `saved` must be false and the
     * habit must gain no check-in row as a side effect of the attempt.
     */
    public function test_note_on_a_past_day_with_no_checkin_reports_failure_and_saves_nothing(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $result = $this->habits->setNote($habit, 'Nothing to attach this to', '2026-09-10');

        $this->assertFalse($result['saved']);
        $this->assertSame('2026-09-10', $result['day']);
        $this->assertNull($result['dayNote']);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    /**
     * ⚠️ A FUTURE DAY IS REFUSED BEFORE THE ROW LOOKUP EVEN RUNS. `2026-09-15`
     * is tomorrow relative to the fixed "now" (2026-09-14): it cannot
     * honestly have a check-in yet, so `setNote()` must refuse it outright —
     * not merely fail the "row exists" check that a past day without a
     * check-in would also fail. Today's own check-in existing beside it must
     * not leak into the future day's answer.
     */
    public function test_note_on_a_future_day_reports_failure_and_saves_nothing(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $this->habits->checkIn($habit);

        $result = $this->habits->setNote($habit->fresh(), 'Tomorrow, probably', '2026-09-15');

        $this->assertFalse($result['saved']);
        $this->assertSame('2026-09-15', $result['day']);
        $this->assertNull($result['dayNote']);
        $this->assertSame(
            0,
            HabitCheckin::query()->where('habit_id', $habit->id)->where('day', '2026-09-15')->count(),
        );
    }

    /**
     * Emptying a past day's note must claw back exactly THAT day's note
     * credit, the same way emptying today's note already does — and must
     * leave a DIFFERENT day's note credit alone. Both days are seeded through
     * the real `setNote()` path (not inserted directly) so the credits exist
     * for the same reason production ones would.
     */
    public function test_emptying_a_past_days_note_clears_it_and_removes_only_that_days_credit(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        foreach (['2026-09-10', '2026-09-12'] as $day) {
            HabitCheckin::query()->create([
                'habit_id' => $habit->id,
                'user_id' => $this->reader->id,
                'day' => $day,
                'amount' => 1,
                'skipped' => false,
                'note' => null,
                'created_at' => now(),
            ]);
        }

        $this->habits->setNote($habit->fresh(), 'Day A note', '2026-09-10');
        $this->habits->setNote($habit->fresh(), 'Day B note', '2026-09-12');

        $this->assertSame(2, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());

        $result = $this->habits->setNote($habit->fresh(), null, '2026-09-10');

        $this->assertTrue($result['saved']);
        $this->assertSame('2026-09-10', $result['day']);
        $this->assertNull($result['dayNote']);
        $this->assertNull(
            HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-10')
                ->value('note'),
        );

        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-10')
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());

        // Day B's credit, and note, are untouched.
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-12')
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());
        $this->assertSame(
            'Day B note',
            HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-12')
                ->value('note'),
        );
    }

    /**
     * ⚠️ `statusPayload()` NEVER MOVES OFF TODAY. Editing a past day's note
     * must not leak into the `note`/`kept`/`amount`/`streak` fields the
     * caller reads back — those describe TODAY, exactly as they did before
     * the past-day write, because the response is built from
     * `statusPayload($habit->fresh(), $today)`, never `$target`.
     */
    public function test_editing_a_past_day_does_not_change_todays_note_or_status(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        $todayStatus = $this->habits->checkIn($habit, null, "Today's own note");

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);

        $result = $this->habits->setNote($habit->fresh(), 'Rewritten for the past day', '2026-09-10');

        $this->assertTrue($result['saved']);
        $this->assertSame('2026-09-10', $result['day']);
        $this->assertSame('Rewritten for the past day', $result['dayNote']);

        $this->assertSame("Today's own note", $result['note']);
        $this->assertSame($todayStatus['note'], $result['note']);
        $this->assertSame($todayStatus['kept'], $result['kept']);
        $this->assertSame($todayStatus['amount'], $result['amount']);
        $this->assertSame($todayStatus['streak'], $result['streak']);

        $this->assertSame(
            "Today's own note",
            HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', '2026-09-14')
                ->value('note'),
        );
    }

    /**
     * ⚠️ `$day === $today` MUST BEHAVE EXACTLY LIKE THE OMITTED-ARGUMENT
     * DEFAULT. `setNote()` treats `$day ?? $today` as "today" either way, but
     * that was never actually verified — this is the exact path the JS half
     * of this feature got wrong (a bug the adversarial review found), so the
     * PHP half must prove it independently. Two identically-seeded habits,
     * one calling `setNote()` with no third argument and one passing
     * `$today` explicitly: the write, the reward credit, and the whole
     * `day`/`dayNote`/status payload must come out identical.
     */
    public function test_note_today_passed_explicitly_matches_the_omitted_day_default(): void
    {
        $today = '2026-09-14';

        $viaDefaultHabit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise (default day)',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);
        $viaExplicitHabit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise (explicit day)',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->habits->checkIn($viaDefaultHabit);
        $this->habits->checkIn($viaExplicitHabit);

        $viaDefault = $this->habits->setNote($viaDefaultHabit->fresh(), 'Same note, either way');
        $viaExplicit = $this->habits->setNote($viaExplicitHabit->fresh(), 'Same note, either way', $today);

        $this->assertTrue($viaDefault['saved']);
        $this->assertTrue($viaExplicit['saved']);
        $this->assertSame($today, $viaDefault['day']);
        $this->assertSame($viaDefault['day'], $viaExplicit['day']);
        $this->assertSame($viaDefault['dayNote'], $viaExplicit['dayNote']);
        $this->assertSame($viaDefault['note'], $viaExplicit['note']);
        $this->assertSame($viaDefault['kept'], $viaExplicit['kept']);
        $this->assertSame($viaDefault['amount'], $viaExplicit['amount']);
        $this->assertSame($viaDefault['balance'], $viaExplicit['balance']);
        $this->assertSame($viaDefault['streak'], $viaExplicit['streak']);

        $this->assertSame(
            HabitCheckin::query()->where('habit_id', $viaDefaultHabit->id)->where('day', $today)->value('note'),
            HabitCheckin::query()->where('habit_id', $viaExplicitHabit->id)->where('day', $today)->value('note'),
        );
        $this->assertSame(
            HabitRewardEntry::query()
                ->where('habit_id', $viaDefaultHabit->id)
                ->where('reason', HabitRewardEntry::REASON_NOTE)
                ->count(),
            HabitRewardEntry::query()
                ->where('habit_id', $viaExplicitHabit->id)
                ->where('reason', HabitRewardEntry::REASON_NOTE)
                ->count(),
        );
    }

    /**
     * The note reward credit is for a MET day on a REWARD habit — same rule
     * `checkIn()` applies to today, now proven for `setNote()`'s past-day
     * path too. Habit A is reward-enabled but the past day's amount (`0`)
     * never met the goal; Habit B's day is met but the habit itself has
     * Reward off. Both notes save fine — the note write never depended on
     * either condition — but neither earns the `REASON_NOTE` credit.
     */
    public function test_note_on_a_past_day_earns_no_credit_when_unmet_or_reward_disabled(): void
    {
        $unmetRewardHabit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Unmet reward habit',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);
        $metNoRewardHabit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Met, reward disabled',
            'reward_enabled' => false,
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $unmetRewardHabit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 0,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $metNoRewardHabit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);

        $unmetResult = $this->habits->setNote($unmetRewardHabit->fresh(), 'Tried, missed', '2026-09-10');
        $metResult = $this->habits->setNote($metNoRewardHabit->fresh(), 'Done, no reward mode', '2026-09-10');

        $this->assertTrue($unmetResult['saved']);
        $this->assertSame('Tried, missed', $unmetResult['dayNote']);
        $this->assertTrue($metResult['saved']);
        $this->assertSame('Done, no reward mode', $metResult['dayNote']);

        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $unmetRewardHabit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());
        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $metNoRewardHabit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());
    }

    /**
     * The regression test for FIX 1's one-way door: a check-in with no note
     * must still be listed (empty `note`, not absent), and emptying a day's
     * note via `setNote()` must not make that day drop out of the diary —
     * otherwise emptying a note would be a one-way trip out of the log.
     */
    public function test_diary_lists_a_noteless_day_and_keeps_listing_one_just_emptied(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);
        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-11',
            'amount' => 1,
            'skipped' => false,
            'note' => 'To be emptied',
            'created_at' => now(),
        ]);

        $emptied = $this->habits->setNote($habit->fresh(), null, '2026-09-11');
        $this->assertTrue($emptied['saved']);

        $screen = $this->habits->forScreen((int) $this->reader->id);
        $diary = $screen['habits'][0]['diary'];
        $byDay = [];
        foreach ($diary as $row) {
            $byDay[$row['day']] = $row;
        }

        $this->assertArrayHasKey('2026-09-10', $byDay);
        $this->assertSame('', $byDay['2026-09-10']['note']);
        $this->assertArrayHasKey('2026-09-11', $byDay);
        $this->assertSame('', $byDay['2026-09-11']['note']);
    }

    /**
     * The HTTP layer: `day` rides through to `setNote()` untouched on a valid
     * `Y-m-d`, and `date_format:Y-m-d` rejects a malformed one (`2026-13-40`
     * is not a real date) with a 422 before the service is even called.
     */
    public function test_controller_passes_day_through_and_validates_its_format(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
        ]);

        HabitCheckin::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-10',
            'amount' => 1,
            'skipped' => false,
            'note' => null,
            'created_at' => now(),
        ]);

        $response = $this->actingAs($this->reader)
            ->postJson('/habits/' . $habit->id . '/note', [
                'note' => 'Via the controller',
                'day' => '2026-09-10',
            ]);

        $response->assertOk()->assertJson([
            'success' => true,
            'day' => '2026-09-10',
            'dayNote' => 'Via the controller',
        ]);

        $invalid = $this->actingAs($this->reader)
            ->postJson('/habits/' . $habit->id . '/note', [
                'note' => 'Bad day',
                'day' => '2026-13-40',
            ]);

        $invalid->assertStatus(422);
    }

    /**
     * Simulates a genuine double-tap race on `checkIn()`: a second, fully
     * independent DB session (its own PDO, its own transaction) inserts
     * today's row moments before this call's own INSERT runs, so the INSERT
     * collides with an already-COMMITTED row rather than one this call could
     * roll back — the shape of the race the fix in HabitService must survive
     * without a 500 and without losing the rival's progress.
     */
    public function test_concurrent_check_in_computes_from_the_row_that_won(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Read',
            'goal_kind' => Habit::GOAL_COUNT,
            'goal_target' => 3,
            'goal_unit_name' => 'pages',
            'check_mode' => Habit::CHECK_AUTO,
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $config = config('database.connections.pgsql');
        $rival = new \PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=%s', $config['host'], $config['port'], $config['database']),
            $config['username'],
            $config['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION],
        );

        $fired = false;
        HabitCheckin::creating(function (HabitCheckin $model) use (&$fired, $rival): void {
            if ($fired) {
                return;
            }
            $fired = true;

            // The rival tap already landed amount 2 (not yet met) for today —
            // the row this call's own INSERT must collide with, committed on
            // a connection this call's transaction cannot roll back.
            $stmt = $rival->prepare(
                'INSERT INTO habit_checkins (habit_id, user_id, day, amount, skipped, note, created_at)
                 VALUES (:habit_id, :user_id, :day, 2, false, NULL, NOW())'
            );
            $stmt->execute([
                'habit_id' => $model->habit_id,
                'user_id' => $model->user_id,
                'day' => $model->day->format('Y-m-d'),
            ]);
        });

        $status = $this->habits->checkIn($habit);

        $this->assertTrue($fired, 'expected the create race to be simulated');
        $this->assertTrue($status['met']);
        $this->assertSame(3, $status['amount']);
        $this->assertSame(10, $status['balance']);

        $this->assertSame(1, HabitCheckin::query()->where('habit_id', $habit->id)->count());
        $this->assertSame(3, (int) HabitCheckin::query()->where('habit_id', $habit->id)->value('amount'));
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_KEPT)
            ->count());
    }

    /** Same race, on skip() — end state must be one skipped row, not a 500. */
    public function test_concurrent_skip_lands_one_skipped_row(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $config = config('database.connections.pgsql');
        $rival = new \PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=%s', $config['host'], $config['port'], $config['database']),
            $config['username'],
            $config['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION],
        );

        $fired = false;
        HabitCheckin::creating(function (HabitCheckin $model) use (&$fired, $rival): void {
            if ($fired) {
                return;
            }
            $fired = true;

            $stmt = $rival->prepare(
                'INSERT INTO habit_checkins (habit_id, user_id, day, amount, skipped, note, created_at)
                 VALUES (:habit_id, :user_id, :day, 0, true, NULL, NOW())'
            );
            $stmt->execute([
                'habit_id' => $model->habit_id,
                'user_id' => $model->user_id,
                'day' => $model->day->format('Y-m-d'),
            ]);
        });

        $status = $this->habits->skip($habit);

        $this->assertTrue($fired, 'expected the create race to be simulated');
        $this->assertTrue($status['skipped']);
        $this->assertFalse($status['kept']);
        $this->assertSame(1, HabitCheckin::query()->where('habit_id', $habit->id)->count());
        $this->assertTrue((bool) HabitCheckin::query()->where('habit_id', $habit->id)->value('skipped'));
    }

    /**
     * A skip that LOSES the insert race to a check-in must not wipe it.
     *
     * ⚠️ THE SIBLING TEST ABOVE PASSES EITHER WAY — it asserts the end state a
     * skip wants, which is exactly what the destructive interleaving produced.
     * This one pins the interleaving that actually cost data: the refusal
     * guard is computed BEFORE the transaction, so when the rival commits a
     * KEPT check-in in between, a skip built on that stale read zeroed a
     * completed day, deleted the credit it earned, and answered success.
     */
    public function test_skip_losing_the_race_to_a_check_in_refuses_instead_of_wiping_it(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $config = config('database.connections.pgsql');
        $rival = new \PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=%s', $config['host'], $config['port'], $config['database']),
            $config['username'],
            $config['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION],
        );

        $fired = false;
        HabitCheckin::creating(function (HabitCheckin $model) use (&$fired, $rival): void {
            if ($fired) {
                return;
            }
            $fired = true;

            $day = $model->day->format('Y-m-d');

            // The rival KEEPS the day — amount 1 meets a binary goal — and
            // books the credit that keeping it earns.
            $rival->prepare(
                'INSERT INTO habit_checkins (habit_id, user_id, day, amount, skipped, note, created_at)
                 VALUES (:habit_id, :user_id, :day, 1, false, NULL, NOW())'
            )->execute([
                'habit_id' => $model->habit_id,
                'user_id' => $model->user_id,
                'day' => $day,
            ]);

            $rival->prepare(
                'INSERT INTO habit_reward_entries (habit_id, user_id, day, kind, amount, reason, created_at)
                 VALUES (:habit_id, :user_id, :day, :kind, 10, :reason, NOW())'
            )->execute([
                'habit_id' => $model->habit_id,
                'user_id' => $model->user_id,
                'day' => $day,
                'kind' => HabitRewardEntry::KIND_CREDIT,
                'reason' => HabitRewardEntry::REASON_KEPT,
            ]);
        });

        $this->habits->skip($habit);

        $this->assertTrue($fired, 'expected the create race to be simulated');

        $row = HabitCheckin::query()->where('habit_id', $habit->id)->firstOrFail();
        $this->assertFalse((bool) $row->skipped, 'the kept check-in was converted to a skip');
        $this->assertSame(1, (int) $row->amount, 'the kept amount was zeroed');

        $this->assertSame(
            1,
            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('reason', HabitRewardEntry::REASON_KEPT)
                ->count(),
            'the credit the kept day earned was clawed back',
        );
    }

    /**
     * A losing reward-ledger insert must not poison the check-in around it.
     *
     * ⚠️ WITHOUT THE SAVEPOINT IN `tryInsertEntry()` THIS THROWS, and not from
     * the insert that failed. PostgreSQL aborts the whole transaction on a
     * constraint violation, so the bare catch returns quietly and then the
     * NEXT statement — the following `tryInsertEntry()`, `ensureNoteCredit()`
     * or `ensureStreakBonuses()` — dies with "current transaction is aborted"
     * as an unhandled 500. Nothing else in the suite forces a unique violation
     * on `habit_reward_entries` from inside `checkIn()`'s transaction.
     */
    public function test_a_losing_reward_entry_insert_does_not_abort_the_check_in(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $config = config('database.connections.pgsql');
        $rival = new \PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=%s', $config['host'], $config['port'], $config['database']),
            $config['username'],
            $config['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION],
        );

        $fired = false;
        HabitRewardEntry::creating(function (HabitRewardEntry $model) use (&$fired, $rival): void {
            if ($fired) {
                return;
            }
            $fired = true;

            // Commit the very entry this insert is about to attempt, from
            // another session, so ours loses the unique race.
            $rival->prepare(
                'INSERT INTO habit_reward_entries (habit_id, user_id, day, kind, amount, reason, created_at)
                 VALUES (:habit_id, :user_id, :day, :kind, :amount, :reason, NOW())'
            )->execute([
                'habit_id' => $model->habit_id,
                'user_id' => $model->user_id,
                'day' => $model->day instanceof \DateTimeInterface
                    ? $model->day->format('Y-m-d')
                    : (string) $model->day,
                'kind' => $model->kind,
                'amount' => $model->amount,
                'reason' => $model->reason,
            ]);
        });

        $status = $this->habits->checkIn($habit);

        $this->assertTrue($fired, 'expected the reward-ledger race to be simulated');

        // The check-in itself survived the losing ledger insert.
        $this->assertTrue($status['kept']);
        $this->assertSame(
            1,
            HabitCheckin::query()->where('habit_id', $habit->id)->count(),
            'the check-in row was rolled back with the failed ledger insert',
        );
        $this->assertSame(
            1,
            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('reason', HabitRewardEntry::REASON_KEPT)
                ->count(),
            'the rival entry should stand, with no duplicate beside it',
        );
    }
}
