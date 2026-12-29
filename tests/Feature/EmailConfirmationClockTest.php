<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * "3 days left" is a count of CALENDAR DAYS in the reader's own zone, not a
 * count of elapsed 24-hour periods measured in UTC.
 *
 * ⚠️ THE BUG THIS FILE EXISTS TO CATCH IS INVISIBLE FROM THE OUTSIDE.
 * `EmailConfirmations::deadlineFor()` and the old `daysLeft()` both compared
 * two INSTANTS — `$user->created_at` plus `grace_days`, and
 * `HostClock::nowFor()` — and an instant is the same instant no matter whose
 * zone it is read in. `setTimezone()` changes how a moment is DISPLAYED, not
 * which moment it is, so code that asks `HostClock` for the zone and then
 * hands the result to `diffInDays()` on two instants passes every test that
 * only checks "was `HostClock` called" while still giving a person in
 * Auckland and a person in Los Angeles the exact same number. That is the
 * failure AGENTS.md's "a person's day comes from `HostClock`" rule exists to
 * prevent, and it is why every case below is built to actually DIVERGE
 * between two zones rather than merely to call the contract.
 *
 * ⚠️ THE FIRST CASE IS THE LOAD-BEARING ONE. It picks an instant where the
 * two zones' CALENDAR DATES genuinely disagree, and asserts two DIFFERENT
 * day counts. The instant-based arithmetic this replaces is timezone-blind
 * by construction, so it always answers with the SAME number for both
 * zones — see the inline arithmetic below for the exact numbers the old code
 * would have produced instead, both equal, and both wrong for the zone that
 * disagreed with UTC's arithmetic.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=clock php vendor/bin/phpunit tests/Feature/EmailConfirmationClockTest.php
 */
final class EmailConfirmationClockTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Config::set('piju.verification.grace_days', 7);
        Config::set('piju.verification.countdown_days', 3);
    }

    /**
     * A clock that answers every user with the SAME real instant — exactly
     * as {@see \App\Support\Clock} does, `CarbonImmutable::now($zone)` — but
     * with a fixed zone per user id rather than a read of `users.timezone`,
     * so a test can put two different readers on two different zones without
     * two different database rows deciding it by accident.
     *
     * @param array<int, string> $zoneByUser
     * @param string $instantUtc
     * @return void
     */
    private function bindClock(array $zoneByUser, string $instantUtc): void
    {
        $this->app->instance(HostClock::class, new class ($zoneByUser, $instantUtc) implements HostClock {
            /** @param array<int, string> $zoneByUser */
            public function __construct(
                private readonly array $zoneByUser,
                private readonly string $instantUtc,
            ) {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->zoneByUser[$userId] ?? 'UTC');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->instantUtc, 'UTC')->setTimezone($this->timezoneFor($userId));
            }
        });
    }

    /**
     * @param string $createdAtUtc
     * @param string $email
     * @return User
     */
    private function person(string $createdAtUtc, string $email): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Reader',
            'full_name' => 'Reader',
            'email' => $email,
            'password_hash' => 'x',
            'is_active' => true,
            'email_verified_at' => null,
            'created_at' => CarbonImmutable::parse($createdAtUtc, 'UTC'),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * ⚠️ THE NUMBERS, WORKED OUT. `created_at` is 2025-12-31 07:00 UTC and
     * `grace_days` is 7, so the deadline instant is 2026-01-07 07:00 UTC —
     * fixed, and identical in every zone (`setTimezone()` never moves an
     * instant). "Now" is 2026-01-06 08:00 UTC:
     *
     *   Auckland (UTC+13): now = Jan 6, 21:00 local; deadline = Jan 7, 20:00
     *     local. Floored to local midnight: Jan 6 00:00 → Jan 7 00:00 —
     *     exactly ONE calendar day apart.
     *   Los Angeles (UTC-8): now = Jan 6, 00:00 local (midnight exactly);
     *     deadline = Jan 6, 23:00 local — the SAME calendar day. Floored to
     *     local midnight, both land on Jan 6 00:00 — ZERO calendar days
     *     apart.
     *
     * The OLD, instant-based arithmetic never sees any of this: the raw gap
     * is a fixed 23 hours (2026-01-07 07:00 minus 2026-01-06 08:00) in every
     * zone, and `ceil(23/24)` is 1 regardless of who is asking — so the old
     * code answers "1" for BOTH readers. If `daysLeft()` ever goes back to
     * comparing instants, this test starts failing the moment Los Angeles
     * stops reading 0.
     */
    public function test_two_readers_in_different_zones_see_different_calendar_day_counts_at_the_same_instant(): void
    {
        // Neither creation nor the lookup below reads `HostClock` at all, so
        // which zone is bound while these two rows are inserted has no
        // bearing on the numbers — only the real, now-known ids matter, which
        // is why the clock is bound ONCE, after both exist.
        $auckland = $this->person('2025-12-31 07:00:00', 'auckland@piju.test');
        $losAngeles = $this->person('2025-12-31 07:00:00', 'la@piju.test');

        $this->bindClock(
            [
                (string) $auckland->id => 'Pacific/Auckland',
                (string) $losAngeles->id => 'America/Los_Angeles',
            ],
            '2026-01-06 08:00:00'
        );

        $confirmations = app(EmailConfirmations::class);

        $aucklandDays = $confirmations->daysLeft($auckland);
        $laDays = $confirmations->daysLeft($losAngeles);

        $this->assertSame(1, $aucklandDays, 'Auckland has already crossed into the deadline-minus-one calendar day');
        $this->assertSame(0, $laDays, 'Los Angeles is still on the SAME calendar day as the deadline');
        $this->assertNotSame(
            $aucklandDays,
            $laDays,
            'two zones genuinely disagree about the date here — a timezone-blind implementation cannot'
        );
    }

    /**
     * ⚠️ FLOORED AT ZERO, WHATEVER THE ARITHMETIC SAYS. An account weeks past
     * its deadline is not "-23 days left"; the banner and the wall both read
     * this as "no days left", and a negative number reaching either would be
     * a sign nobody meant to write.
     */
    public function test_days_left_is_floored_at_zero_long_past_the_deadline(): void
    {
        $person = $this->person('2025-11-01 00:00:00', 'long-gone@piju.test');

        $this->bindClock([(string) $person->id => 'UTC'], '2026-02-01 00:00:00');

        $this->assertSame(0, app(EmailConfirmations::class)->daysLeft($person));
    }

    /**
     * ⚠️ THE BOUNDARY ITSELF, IN ONE ZONE. `grace_days` is 7 and `created_at`
     * is exactly local midnight, so the deadline is exactly local midnight
     * seven days later. One second before that calendar day starts, the
     * count must still read 1 — a whole day still stands between "now" and
     * the deadline's own day. The moment the clock reaches that day, even at
     * its very first instant, the count must already read 0: that calendar
     * day IS the last one, not one of the days still being counted down.
     */
    public function test_the_last_day_is_the_calendar_day_the_deadline_falls_on(): void
    {
        $person = $this->person('2026-01-01 00:00:00', 'boundary@piju.test');

        $this->bindClock([(string) $person->id => 'UTC'], '2026-01-07 23:59:59');
        $this->assertSame(1, app(EmailConfirmations::class)->daysLeft($person), 'the day before the deadline\'s own day');

        $this->bindClock([(string) $person->id => 'UTC'], '2026-01-08 00:00:00');
        $this->assertSame(0, app(EmailConfirmations::class)->daysLeft($person), 'the first instant of the deadline\'s own day');

        $this->bindClock([(string) $person->id => 'UTC'], '2026-01-08 23:59:59');
        $this->assertSame(0, app(EmailConfirmations::class)->daysLeft($person), 'still the same calendar day, one second from the next');
    }
}
