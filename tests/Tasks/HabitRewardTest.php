<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Habit;
use App\Models\HabitCheckin;
use App\Models\HabitRewardEntry;
use App\Models\User;
use App\Services\HabitReward;
use App\Services\HabitService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Reward-mode ledger reasons the existing suite never reaches, plus the
 * owner filter every mutating habit action relies on.
 *
 * ⚠️ {@see HabitRewardEntry} DEFINES EIGHT REASONS. `HabitServiceTest` only
 * ever asserts KEPT, MISS and STREAK_7 — this file covers the other five:
 * PERFECT_WEEK, COMEBACK, STREAK_30, STREAK_100 and NOTE.
 *
 * ⚠️ `HabitService` DOES NOT CHECK OWNERSHIP (see its class docblock)
 * — every mutating method trusts the `Habit` instance it is handed. Ownership
 * is actually enforced one layer up, by `HabitsController::findOwned()`
 * returning null and the controller throwing 404 before the service ever
 * sees the row. The tests below prove that gate, both at the HTTP layer and
 * inside `HabitService::reorder()`, which does its own `where('user_id', ...)`
 * filtering because it has no single `Habit` model to gate on.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HabitRewardTest.php
 */
final class HabitRewardTest extends TestCase
{
    private User $reader;

    private HabitService $habits;

    /** @var CarbonImmutable Fixed "now" for the reader's clock. */
    private CarbonImmutable $now;

    protected function setUp(): void
    {
        parent::setUp();

        $this->now = CarbonImmutable::create(2026, 9, 14, 15, 0, 0, 'Europe/Rome');

        $this->reader = $this->makeUser('habits-reward@piju.test');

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

    private function makeUser(string $email): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Habit Reader',
            'full_name' => 'Habit Reader',
            'email' => $email,
            'password' => bcrypt('password'),
            'timezone' => 'Europe/Rome',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::query()->findOrFail($id);
    }

    /** Insert a plain kept checkin for every day in [$from, $to] inclusive. */
    private function seedKeptDays(Habit $habit, int $userId, string $from, string $to): void
    {
        $rows = [];
        $cursor = Carbon::createFromFormat('Y-m-d', $from);
        $end = Carbon::createFromFormat('Y-m-d', $to);

        while ($cursor->lte($end)) {
            $rows[] = [
                'habit_id' => $habit->id,
                'user_id' => $userId,
                'day' => $cursor->format('Y-m-d'),
                'amount' => 1,
                'note' => null,
                'skipped' => false,
                'created_at' => now(),
            ];
            $cursor->addDay();
        }

        DB::table('habit_checkins')->insert($rows);
    }

    // ------------------------------------------------------------------
    // PERFECT_WEEK
    // ------------------------------------------------------------------

    public function test_perfect_week_credited_once_for_a_fully_kept_closed_week(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        // Today is Mon 2026-09-14 — Mon 09-07..Sun 09-13 is the one closed
        // week fully inside the reward window.
        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(10)->utc(),
            'starts_on' => '2026-09-07',
            'reward_started_on' => '2026-09-07',
        ]);
        $habit = $habit->fresh();

        $this->seedKeptDays($habit, (int) $this->reader->id, '2026-09-07', '2026-09-13');

        $this->habits->settleHabit($habit);

        $entries = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_PERFECT_WEEK)
            ->get();

        $this->assertCount(1, $entries);
        $this->assertSame('2026-09-07', $entries->first()->day->format('Y-m-d'));
        $this->assertSame(HabitReward::perfectWeekAmount(10), (int) $entries->first()->amount);
        $this->assertSame(HabitRewardEntry::KIND_CREDIT, $entries->first()->kind);

        // A fully-kept week books no misses at all.
        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->count());

        // Idempotent: settling the same closed week again does not re-credit.
        $this->habits->settleHabit($habit->fresh());
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_PERFECT_WEEK)
            ->count());
    }

    // ------------------------------------------------------------------
    // COMEBACK
    // ------------------------------------------------------------------

    public function test_comeback_credited_after_a_miss_instead_of_a_plain_kept_credit(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        // A miss booked yesterday, nothing kept since — today's check-in must
        // land as a comeback, not a plain KEPT credit.
        HabitRewardEntry::query()->create([
            'habit_id' => $habit->id,
            'user_id' => $this->reader->id,
            'day' => '2026-09-13',
            'kind' => HabitRewardEntry::KIND_DEBIT,
            'amount' => HabitReward::debitAmount(10),
            'reason' => HabitRewardEntry::REASON_MISS,
            'created_at' => now(),
        ]);

        $status = $this->habits->checkIn($habit->fresh());

        $this->assertTrue($status['kept']);
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-14')
            ->where('reason', HabitRewardEntry::REASON_COMEBACK)
            ->count());
        $this->assertSame(0, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('day', '2026-09-14')
            ->where('reason', HabitRewardEntry::REASON_KEPT)
            ->count());
        $this->assertSame(HabitReward::comebackAmount(10), (int) HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_COMEBACK)
            ->value('amount'));

        // Balance is the comeback credit net of the standing miss debit:
        // 15 - 20 = -5.
        $this->assertSame(
            HabitReward::comebackAmount(10) - HabitReward::debitAmount(10),
            $status['balance'],
        );

        // Idempotent: checking in again on the same already-met day must not
        // add a second comeback credit.
        $this->habits->checkIn($habit->fresh());
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_COMEBACK)
            ->count());
    }

    // ------------------------------------------------------------------
    // STREAK_30 / STREAK_100
    // ------------------------------------------------------------------

    public function test_streak_30_credited_once_when_the_streak_reaches_thirty(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        // 29 days of unbroken history plus today's check-in makes 30.
        $startsOn = $this->now->subDays(29)->format('Y-m-d');
        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(29)->utc(),
            'starts_on' => $startsOn,
            'reward_started_on' => $startsOn,
        ]);
        $habit = $habit->fresh();

        $this->seedKeptDays(
            $habit,
            (int) $this->reader->id,
            $startsOn,
            $this->now->subDay()->format('Y-m-d'),
        );

        $status = $this->habits->checkIn($habit->fresh());

        $this->assertSame(30, $status['streak']);

        $entries = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_STREAK_30)
            ->get();

        $this->assertCount(1, $entries);
        $this->assertSame('2026-09-14', $entries->first()->day->format('Y-m-d'));
        $this->assertSame(HabitReward::streakBonusAmount(10), (int) $entries->first()->amount);

        // Idempotent: a second check-in on the same day must not double-credit.
        $this->habits->checkIn($habit->fresh());
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_STREAK_30)
            ->count());
    }

    public function test_streak_100_credited_once_when_the_streak_reaches_a_hundred(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        // 99 days of unbroken history plus today's check-in makes 100.
        $startsOn = $this->now->subDays(99)->format('Y-m-d');
        Habit::query()->where('id', $habit->id)->update([
            'created_at' => $this->now->subDays(99)->utc(),
            'starts_on' => $startsOn,
            'reward_started_on' => $startsOn,
        ]);
        $habit = $habit->fresh();

        $this->seedKeptDays(
            $habit,
            (int) $this->reader->id,
            $startsOn,
            $this->now->subDay()->format('Y-m-d'),
        );

        $status = $this->habits->checkIn($habit->fresh());

        $this->assertSame(100, $status['streak']);

        $entries = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_STREAK_100)
            ->get();

        $this->assertCount(1, $entries);
        $this->assertSame('2026-09-14', $entries->first()->day->format('Y-m-d'));
        $this->assertSame(HabitReward::streakBonusAmount(10), (int) $entries->first()->amount);

        // Idempotent: a second check-in on the same day must not double-credit.
        $this->habits->checkIn($habit->fresh());
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_STREAK_100)
            ->count());
    }

    // ------------------------------------------------------------------
    // NOTE
    // ------------------------------------------------------------------

    public function test_note_credit_awarded_once_regardless_of_how_often_the_note_changes(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Exercise',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $first = $this->habits->checkIn($habit, null, 'Felt great today');

        $this->assertTrue($first['kept']);
        $this->assertSame('Felt great today', $first['note']);
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());
        $this->assertSame(HabitReward::noteAmount(), (int) HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->value('amount'));
        // KEPT (10) + NOTE (1).
        $this->assertSame(11, $first['balance']);

        // Changing the note on the same already-met day must not add a second
        // note bonus.
        $second = $this->habits->checkIn($habit->fresh(), null, 'Felt even better');

        $this->assertSame('Felt even better', $second['note']);
        $this->assertSame(1, HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->count());
        $this->assertSame(11, $second['balance']);
    }

    // ------------------------------------------------------------------
    // Ownership
    // ------------------------------------------------------------------

    public function test_reorder_ignores_a_habit_id_belonging_to_another_user(): void
    {
        $intruder = $this->makeUser('habits-intruder-reorder@piju.test');

        $mineFirst = $this->habits->create((int) $this->reader->id, ['title' => 'Mine First']);
        $mineSecond = $this->habits->create((int) $this->reader->id, ['title' => 'Mine Second']);
        $theirs = $this->habits->create((int) $intruder->id, ['title' => 'Theirs']);

        $this->habits->reorder((int) $this->reader->id, [
            (int) $theirs->id,
            (int) $mineSecond->id,
            (int) $mineFirst->id,
        ]);

        // The foreign id is dropped from the ordering entirely — mineSecond
        // takes position 1, not position 2 as it would if theirs had counted.
        $this->assertSame(1, (int) $mineSecond->fresh()->position);
        $this->assertSame(2, (int) $mineFirst->fresh()->position);

        // The other user's habit is untouched by a reorder call it was never
        // meant to answer to.
        $this->assertSame(1, (int) $theirs->fresh()->position);
    }

    public function test_mutating_endpoints_404_for_a_habit_owned_by_another_user(): void
    {
        $intruder = $this->makeUser('habits-intruder-http@piju.test');

        $theirs = $this->habits->create((int) $intruder->id, [
            'title' => 'Not yours',
            'reward_enabled' => true,
            'reward_unit' => 10,
        ]);

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $theirs->id . '/checkin')
            ->assertNotFound();

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $theirs->id . '/uncheck')
            ->assertNotFound();

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $theirs->id . '/skip')
            ->assertNotFound();

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $theirs->id . '/archive')
            ->assertNotFound();

        $this->actingAs($this->reader)
            ->postJson('/habits/' . $theirs->id, ['title' => 'Hijacked'])
            ->assertNotFound();

        // None of the refused calls left a mark: title, archive state and
        // check-in history all belong to the intruder alone.
        $fresh = $theirs->fresh();
        $this->assertSame('Not yours', $fresh->title);
        $this->assertNull($fresh->archived_at);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $theirs->id)->count());

        // The service's own gate agrees: the reader cannot resolve it as owned.
        $this->assertNull($this->habits->findOwned((int) $this->reader->id, (int) $theirs->id));
        $this->assertNotNull($this->habits->findOwned((int) $intruder->id, (int) $theirs->id));
    }
}
