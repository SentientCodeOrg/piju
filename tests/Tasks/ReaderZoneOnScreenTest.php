<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Http\Middleware\SeedTasksDemoSpace;
use App\Models\User;
use App\Services\RegionPreference;
use App\Services\ScheduleChrome;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\ZoneLabel;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The two places this product finally SAYS what time it is talking about: the
 * note under the schedule panel's time fields, and the line under the profile's
 * zone picker.
 *
 * Every task time here is a FLOATING wall clock — `tasks.due_time` is a `time`
 * column, never converted — so nine o'clock is nine o'clock wherever its reader
 * stands, and since 2026-09-15 the reminder derived from it follows them too.
 * Nothing on any screen said so, and a reader answered by `piju.timezone`
 * because their own column is empty (which is very nearly everybody) could not
 * find out which zone that was.
 *
 * ⚠️ WHY THIS FILE EXISTS AT ALL, AND WHAT IT IS GUARDING AGAINST.
 * `phpunit.xml` pins `PIJU_TIMEZONE=UTC` and no fixture sets `users.timezone`,
 * so the reader's clock and the process's clock agree and **a note built from
 * `config('app.timezone')`, from `now()`, or from a zone looked up separately
 * from the instant passes every assertion either way**.
 * {@see \Tests\Tasks\ReaderClockTest}'s own docblock says the same thing about
 * the agenda, and three green suites in this workstream have already certified
 * the opposite of the truth. So every case below either binds a fake
 * {@see HostClock} whose zone is NOT the process's, or moves `piju.timezone`
 * away from UTC and lets the real {@see \App\Support\Clock} answer — and the
 * two assertions that matter are always a pair: what the sentence DOES say,
 * and that it is not what the server's own clock would have said.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/ReaderZoneOnScreenTest.php
 */
final class ReaderZoneOnScreenTest extends TestCase
{
    private User $reader;

    private int $workspace = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // A private board of example tasks on a reader's first page view would
        // widen every read this file makes — MineScheduleChromeTest's reason,
        // restated.
        $this->withoutMiddleware(SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'reader_zone_reader',
            'email' => 'reader.zone.reader@example.test',
            'full_name' => 'Reader Zone Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->workspace = (new TenantProvisioner())->workspace('Reader Zone Org', ownerId: $readerId);
        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        app(TaskSpaceService::class)->personalFor($readerId);
        app(TaskAccessService::class)->flush();

        // ⚠️ PINNED TO 24h — this file is about the ZONE conversion
        // (`timezoneInEffect`'s 'time' arg), not about which clock a reader
        // chose. `auto` at APP_LOCALE=en would otherwise read 12h and every
        // fixed 'H:i' expectation below would be asserting two things at
        // once (week-start-and-time-format plan, P3).
        app(RegionPreference::class)->remember($readerId, RegionPreference::WEEK_MONDAY, RegionPreference::FORMAT_24H);
    }

    // ── the label itself ─────────────────────────────────────────────────

    /**
     * ⚠️ THE OFFSET IS A FACT ABOUT AN INSTANT, NOT ABOUT A ZONE. `Europe/Rome`
     * is UTC+01:00 in January and UTC+02:00 in July, and an implementation that
     * looked the zone up and then asked `time()` for the offset would be right
     * for whichever half of the year the suite happened to run in and silently
     * wrong for the other. Both sides of the same transition, from one method.
     */
    public function test_the_offset_is_taken_at_the_readers_own_instant_on_both_sides_of_a_transition(): void
    {
        $winter = CarbonImmutable::parse('2026-01-15 12:00:00', 'Europe/Rome');
        $summer = CarbonImmutable::parse('2026-07-15 12:00:00', 'Europe/Rome');

        $this->assertSame('Europe/Rome (UTC+01:00)', ZoneLabel::of($winter));
        $this->assertSame('Europe/Rome (UTC+02:00)', ZoneLabel::of($summer));
    }

    /**
     * The hour either side of Europe's last Sunday in March: 01:59 local is
     * still UTC+01:00, and the very next minute of wall clock — 03:00, because
     * 02:00 does not exist that night — is UTC+02:00.
     */
    public function test_it_does_not_lie_in_the_minutes_around_the_spring_transition(): void
    {
        $before = CarbonImmutable::parse('2026-03-29 01:59:00', 'Europe/Rome');
        $after = CarbonImmutable::parse('2026-03-29 03:00:00', 'Europe/Rome');

        $this->assertSame('Europe/Rome (UTC+01:00)', ZoneLabel::of($before));
        $this->assertSame('Europe/Rome (UTC+02:00)', ZoneLabel::of($after));

        // And the American transition is a different weekend entirely, which is
        // the other half of why a single "is it summer" flag cannot answer this.
        $this->assertSame(
            'America/New York (UTC-04:00)',
            ZoneLabel::of(CarbonImmutable::parse('2026-03-29 12:00:00', 'America/New_York'))
        );
        $this->assertSame(
            'America/New York (UTC-05:00)',
            ZoneLabel::of(CarbonImmutable::parse('2026-01-15 12:00:00', 'America/New_York'))
        );
    }

    /**
     * ⚠️ `UTC (UTC+00:00)` IS A STUTTER, and UTC is what every reader on this
     * instance is answered with until somebody sets `PIJU_TIMEZONE` — so it is
     * the rendering the most people will see.
     */
    public function test_utc_renders_as_itself_and_says_it_once(): void
    {
        $this->assertSame('UTC', ZoneLabel::of(CarbonImmutable::parse('2026-07-15 12:00:00', 'UTC')));
    }

    /**
     * ⚠️ A COLUMN CAN HOLD A ZONE NO CITY MATCHES. `Etc/GMT-2` is `+02:00`
     * spelt the way tzdata spells it — {@see \App\Support\BrowserTimezone}
     * lets it fill an empty column deliberately — and the backward links
     * (`Asia/Calcutta`) are real rows too. The identifier plus its offset is
     * true for all of them, which is why no display-name table is consulted.
     */
    public function test_a_zone_no_city_matches_still_renders(): void
    {
        $this->assertSame(
            'Etc/GMT-2 (UTC+02:00)',
            ZoneLabel::of(CarbonImmutable::parse('2026-07-15 12:00:00', 'Etc/GMT-2'))
        );

        // ⚠️ MINUTES, NOT WHOLE HOURS — a label that rounded would be wrong for
        // every reader in India, Nepal and the Chathams.
        $this->assertSame(
            'Asia/Kolkata (UTC+05:30)',
            ZoneLabel::of(CarbonImmutable::parse('2026-07-15 12:00:00', 'Asia/Kolkata'))
        );
        $this->assertSame(
            'Asia/Kathmandu (UTC+05:45)',
            ZoneLabel::of(CarbonImmutable::parse('2026-07-15 12:00:00', 'Asia/Kathmandu'))
        );
    }

    // ── the schedule panel's note ────────────────────────────────────────

    /**
     * ⚠️ THE READER'S ZONE, THROUGH THE WIRE, AND NOT THE PROCESS'S. The clock
     * is bound to Rome while `app.timezone` and `piju.timezone` are both UTC,
     * so the second assertion is the whole point of the case: a `zoneNote`
     * built from `now()` — which is what every other label in this bundle is
     * effectively built from — says "UTC" and passes nothing here.
     */
    public function test_the_schedule_note_names_the_readers_own_zone_and_not_the_servers(): void
    {
        $this->bindClock('2026-07-15 14:05:00', 'Europe/Rome');

        $note = $this->mineSchedule()['labels']['zoneNote'];

        $this->assertSame(__('app.schedule_zone_note', ['zone' => 'Europe/Rome (UTC+02:00)']), $note);
        $this->assertStringContainsString('Europe/Rome (UTC+02:00)', $note);
        $this->assertNotSame(
            __('app.schedule_zone_note', ['zone' => ZoneLabel::of(now())]),
            $note,
            'the panel is naming the SERVER’s clock — `zoneNote` must be built from `HostClock::nowFor()`.'
        );
    }

    /** The same reader, west of it, and in the half of the year the offset differs in. */
    public function test_the_schedule_note_follows_a_reader_west_of_the_server(): void
    {
        $this->bindClock('2026-07-15 08:05:00', 'America/New_York');

        $this->assertSame(
            __('app.schedule_zone_note', ['zone' => 'America/New York (UTC-04:00)']),
            $this->mineSchedule()['labels']['zoneNote']
        );

        $this->bindClock('2026-01-15 08:05:00', 'America/New_York');

        $this->assertSame(
            __('app.schedule_zone_note', ['zone' => 'America/New York (UTC-05:00)']),
            $this->mineSchedule()['labels']['zoneNote']
        );
    }

    /**
     * ⚠️ THE CASE THE WHOLE FEATURE IS FOR, AND THE ONLY ONE HERE THAT USES THE
     * REAL {@see \App\Support\Clock}. `users.timezone` shipped empty for
     * everybody, so `piju.timezone` is answering — and until this line existed
     * there was nowhere on any screen that named it. The fallback chain is
     * exercised rather than faked: no column, and the product default moved off
     * UTC so that an implementation reading the process's zone cannot agree
     * with one reading the reader's by accident.
     */
    public function test_a_reader_with_no_zone_of_their_own_is_told_which_default_is_answering(): void
    {
        config()->set('piju.timezone', 'Asia/Tokyo');

        $this->assertNull(
            DB::table('users')->where('id', (int) $this->reader->id)->value('timezone'),
            'this case is about an EMPTY column; a fixture that filled one would prove nothing.'
        );

        $note = $this->mineSchedule()['labels']['zoneNote'];

        // Tokyo has no summer time, so this is stable whenever the suite runs.
        $this->assertSame(__('app.schedule_zone_note', ['zone' => 'Asia/Tokyo (UTC+09:00)']), $note);
        $this->assertNotSame(
            __('app.schedule_zone_note', ['zone' => ZoneLabel::of(now())]),
            $note,
            'the note is naming the PROCESS’s zone; `piju.timezone` is what answers a reader with an empty column.'
        );
    }

    /**
     * ⚠️ ONE BUNDLE, SO ONE NOTE. The drawer used to type this vocabulary out a
     * second time in `TaskController::detailPayload()`; a hand-typed copy can
     * keep 26 constants in step and cannot compute a zone it has no reader for,
     * which is why that copy is now a call to {@see ScheduleChrome}.
     */
    public function test_the_note_is_part_of_the_one_shared_bundle(): void
    {
        $at = CarbonImmutable::parse('2026-07-15 14:05:00', 'Europe/Rome');

        $this->assertSame(
            __('app.schedule_zone_note', ['zone' => 'Europe/Rome (UTC+02:00)']),
            ScheduleChrome::for($at)['labels']['zoneNote']
        );
    }

    // ── the profile's line ───────────────────────────────────────────────

    /**
     * ⚠️ THE ZONE **AND** THE CLOCK IN IT. A name on its own does not catch
     * having picked the wrong Portland; the current time beside it does, which
     * is why the sentence carries both.
     */
    public function test_the_profile_says_which_zone_is_answering_and_what_time_it_is_there(): void
    {
        $this->bindClock('2026-07-15 14:05:00', 'Europe/Rome');

        $line = $this->profileLabels()['timezoneInEffect'];

        $this->assertSame(
            __('profile.timezone_in_effect', ['zone' => 'Europe/Rome (UTC+02:00)', 'time' => '14:05']),
            $line
        );
        $this->assertStringContainsString('14:05', $line);
        $this->assertNotSame(
            __('profile.timezone_in_effect', ['zone' => ZoneLabel::of(now()), 'time' => now()->format('H:i')]),
            $line,
            'the profile is reporting the SERVER’s clock, which is the one thing this line must not do.'
        );
    }

    /**
     * The reader who picked "use the workspace's own" — told, at last, what
     * that is. Real clock, real fallback, and the time asserted as the one the
     * reader's own zone is showing rather than the process's.
     */
    public function test_the_profile_names_the_default_for_a_reader_who_chose_nothing(): void
    {
        config()->set('piju.timezone', 'Asia/Tokyo');

        $line = $this->profileLabels()['timezoneInEffect'];

        $this->assertStringContainsString('Asia/Tokyo (UTC+09:00)', $line);
        $this->assertStringContainsString(CarbonImmutable::now('Asia/Tokyo')->format('H:i'), $line);
    }

    /**
     * And the reader who DID choose one: the column wins over the default, and
     * the line proves it by naming an offset neither the process nor
     * `piju.timezone` has.
     */
    public function test_the_profile_prefers_the_readers_own_column_over_the_default(): void
    {
        config()->set('piju.timezone', 'Asia/Tokyo');

        DB::table('users')
            ->where('id', (int) $this->reader->id)
            ->update(['timezone' => 'Asia/Kolkata']);

        $line = $this->profileLabels()['timezoneInEffect'];

        $this->assertStringContainsString('Asia/Kolkata (UTC+05:30)', $line);
        $this->assertStringNotContainsString('Tokyo', $line);
    }

    /** UTC on the profile reads as UTC, not as `UTC (UTC+00:00)`. */
    public function test_the_profile_renders_utc_sensibly(): void
    {
        $this->bindClock('2026-07-15 12:05:00', 'UTC');

        $this->assertSame(
            __('profile.timezone_in_effect', ['zone' => 'UTC', 'time' => '12:05']),
            $this->profileLabels()['timezoneInEffect']
        );
    }

    // ── helpers ──────────────────────────────────────────────────────────

    /**
     * One reader, one moment, one zone — {@see ReaderClockTest::bindZonedClock()}'s
     * shape, kept local so this file states its own fixture.
     */
    private function bindClock(string $at, string $zone): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($at, $zone) implements HostClock {
            public function __construct(private readonly string $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->at, $this->zone);
            }
        });
    }

    /** @return array<string, mixed> */
    private function mineSchedule(): array
    {
        /** @var array<string, mixed> $schedule */
        $schedule = $this->actingAs($this->reader)
            ->get('/mine?view=list')
            ->assertOk()
            ->inertiaProps('schedule');

        return $schedule;
    }

    /** @return array<string, string> */
    private function profileLabels(): array
    {
        /** @var array<string, string> $labels */
        $labels = $this->actingAs($this->reader)
            ->get('/account/profile')
            ->assertOk()
            ->inertiaProps('labels');

        return $labels;
    }
}
