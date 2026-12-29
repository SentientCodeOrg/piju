<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\HabitCheckin;
use App\Models\HabitRewardEntry;
use App\Models\User;
use App\Services\HabitService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * C of dev-docs/2026-09-23-mobile-web-parity.md: `habit.checkin` (D14/D15)
 * and the feed's `habits`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/HabitCheckinCommandTest.php
 */
final class HabitCheckinCommandTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    /** The reader's "now", moved by a test to play the next morning. */
    private CarbonImmutable $now;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->owner = $this->admin('owner');
        $this->now = CarbonImmutable::create(2026, 9, 23, 22, 0, 0, 'Europe/Rome');

        $test = $this;
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($test) implements HostClock {
            public function __construct(private HabitCheckinCommandTest $test) {}

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return $this->test->now();
            }
        });
    }

    public function now(): CarbonImmutable
    {
        return $this->now;
    }

    /** @param array<string, mixed> $data */
    private function habit(array $data = [], ?User $for = null): int
    {
        return (int) app(HabitService::class)->create((int) ($for ?? $this->owner)->id, $data + [
            'title' => 'Stretch', 'starts_on' => '2026-09-01',
        ])->id;
    }

    private function checkin(int $habitId, string $day, int $amount): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => 'habit.checkin', 'args' => ['habit_id' => $habitId, 'day' => $day, 'amount' => $amount]],
        ]], $this->headers())->assertOk();
    }

    /** @return array<string, int> day => amount */
    private function rows(int $habitId): array
    {
        return HabitCheckin::query()->where('habit_id', $habitId)->get()
            ->mapWithKeys(fn (HabitCheckin $row): array => [$row->day->format('Y-m-d') => (int) $row->amount])->all();
    }

    public function test_a_tick_queued_tonight_and_replayed_tomorrow_lands_on_the_day_ticked(): void
    {
        $habit = $this->habit();
        $this->now = $this->now->addDay();

        $this->checkin($habit, '2026-09-23', 1)->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(['2026-09-23' => 1], $this->rows($habit));
    }

    public function test_a_replay_lands_where_the_first_did(): void
    {
        $habit = $this->habit(['goal_kind' => 'count', 'goal_target' => 5]);

        $this->checkin($habit, '2026-09-20', 3);
        $this->checkin($habit, '2026-09-20', 3);

        $this->assertSame(['2026-09-20' => 3], $this->rows($habit));
    }

    public function test_any_past_day_is_accepted_and_zero_takes_it_back(): void
    {
        $habit = $this->habit();

        $this->checkin($habit, '2026-09-02', 1);
        $this->assertSame(['2026-09-02' => 1], $this->rows($habit));

        $this->checkin($habit, '2026-09-02', 0);
        $this->assertSame([], $this->rows($habit));
    }

    public function test_a_future_day_is_refused_and_writes_nothing(): void
    {
        $habit = $this->habit();

        $this->checkin($habit, '2026-09-24', 1)
            ->assertJsonPath('results.0.status', 'error')
            ->assertJsonPath('results.0.error.code', 'future_day');

        $this->assertSame([], $this->rows($habit));
    }

    public function test_another_readers_habit_is_not_found(): void
    {
        $theirs = $this->habit([], $this->admin('someone'));

        $this->checkin($theirs, '2026-09-22', 1)->assertJsonPath('results.0.error.code', 'not_found');

        $this->assertSame([], $this->rows($theirs));
    }

    /** @return array<string, list<string>> day => reasons, from the ledger */
    private function ledger(int $habitId): array
    {
        $out = [];
        foreach (HabitRewardEntry::query()->where('habit_id', $habitId)->orderBy('day')->orderBy('reason')->get() as $entry) {
            $out[$entry->day->format('Y-m-d')][] = $entry->reason;
        }

        return $out;
    }

    private function rewardHabit(string $from): int
    {
        $habit = $this->habit(['reward_enabled' => true, 'reward_unit' => 10, 'starts_on' => $from]);
        \App\Models\Habit::query()->whereKey($habit)->update(['reward_started_on' => $from]);

        return $habit;
    }

    public function test_back_filling_a_settled_miss_takes_the_debit_back_and_credits_the_day(): void
    {
        $habit = $this->rewardHabit('2026-09-21');

        $this->checkin($habit, '2026-09-22', 1);

        // The 21st stays missed; the 22nd is its recovery.
        $this->assertSame([
            '2026-09-21' => [HabitRewardEntry::REASON_MISS],
            '2026-09-22' => [HabitRewardEntry::REASON_COMEBACK],
        ], $this->ledger($habit));
    }

    public function test_back_filling_the_miss_a_later_comeback_answered_leaves_one_comeback(): void
    {
        $habit = $this->rewardHabit('2026-09-18');
        foreach (['2026-09-18', '2026-09-21', '2026-09-22'] as $day) {
            $this->now = CarbonImmutable::parse($day . ' 21:00', 'Europe/Rome');
            $this->checkin($habit, $day, 1);
        }
        $this->assertContains(HabitRewardEntry::REASON_COMEBACK, $this->ledger($habit)['2026-09-21']);

        $this->checkin($habit, '2026-09-20', 1);

        $this->assertSame([
            '2026-09-18' => [HabitRewardEntry::REASON_KEPT],
            '2026-09-19' => [HabitRewardEntry::REASON_MISS],
            '2026-09-20' => [HabitRewardEntry::REASON_COMEBACK],
            '2026-09-21' => [HabitRewardEntry::REASON_KEPT],
            '2026-09-22' => [HabitRewardEntry::REASON_KEPT],
        ], $this->ledger($habit));
        $this->assertSame(10, (int) HabitRewardEntry::query()->where('habit_id', $habit)->where('day', '2026-09-21')->value('amount'));
    }

    public function test_a_day_before_reward_mode_began_is_ticked_but_never_credited(): void
    {
        $habit = $this->habit(['reward_enabled' => true, 'reward_unit' => 10]);
        \App\Models\Habit::query()->whereKey($habit)->update(['reward_started_on' => '2026-09-20']);

        $this->checkin($habit, '2026-09-10', 1);

        $this->assertSame(['2026-09-10' => 1], $this->rows($habit));
        $this->assertArrayNotHasKey('2026-09-10', $this->ledger($habit));
    }

    public function test_a_replayed_check_in_credits_once(): void
    {
        $habit = $this->rewardHabit('2026-09-23');

        $this->checkin($habit, '2026-09-23', 1);
        $this->checkin($habit, '2026-09-23', 1);

        $this->assertSame(['2026-09-23' => [HabitRewardEntry::REASON_KEPT]], $this->ledger($habit));
    }

    public function test_the_feed_carries_habits_with_a_code_per_day(): void
    {
        $habit = $this->habit(['goal_kind' => 'count', 'goal_target' => 4]);
        $this->checkin($habit, '2026-09-22', 2);

        $habits = $this->sync()->assertOk()->json('habits');

        // Today − 42 to the Sunday of this week (Wed 23 Sep → Sun 27 Sep).
        $this->assertSame('2026-08-12', $habits['from']);
        $row = $habits['rows'][0];
        $this->assertSame($habit, $row['id']);
        $this->assertSame(4, $row['goal']);
        $this->assertArrayNotHasKey('reward', $row);
        $days = explode(',', $row['days']);
        $this->assertCount(42, $days, 'today and the days after it are untouched, so trimmed');
        $this->assertSame('2', $days[41], '22 Sep holds its amount');
        $this->assertSame('', $days[0], 'before the habit started, no day is expected');
    }

    public function test_the_feed_sends_habits_again_only_once_they_change(): void
    {
        $habit = $this->habit();
        $first = $this->sync()->assertOk();
        $this->assertArrayHasKey('habits', $first->json());

        $quiet = $this->sync($first->json('cursor'))->assertOk();
        $this->assertArrayNotHasKey('habits', $quiet->json(), 'nothing changed, so nothing is sent');

        $this->checkin($habit, '2026-09-22', 1);
        $changed = $this->sync($quiet->json('cursor'))->assertOk();
        $this->assertSame('1', explode(',', $changed->json('habits.rows.0.days'))[41]);

        $this->now = $this->now->addDay();
        $this->assertArrayHasKey('habits', $this->sync($changed->json('cursor'))->json(), 'a new day moves the window');
    }

    public function test_a_non_default_workspaces_answer_has_no_habits(): void
    {
        $this->habit();
        $other = (new \App\Services\TenantProvisioner())->workspace('Elsewhere', ownerId: (int) $this->owner->id);

        $this->assertArrayNotHasKey('habits', $this->sync(null, ['X-Tenant-Id' => (string) $other])->assertOk()->json());
    }
}
