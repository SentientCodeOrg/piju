<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Http\Controllers\Concerns\ReadsWeekCloseFacts;
use App\Models\Activity;
use App\Models\Space;
use App\Models\User;
use App\Services\ActivityScreen;
use App\Services\RegionPreference;
use App\Services\TaskAccessService;
use App\Services\TaskActivityFeed;
use App\Services\TaskDayCloseService;
use App\Services\TaskEventRecorder;
use App\Services\TaskEventSentence;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeline;
use App\Services\TaskWeekCloseService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * BATCH A — every stored INSTANT this batch touched, drawn on the READER's
 * clock rather than storage's.
 *
 * See dev-docs/2026-09-02-pijuapp-time-zones.md and AGENTS.md: `app.timezone`
 * is UTC and must stay UTC; reading a stamp back for a human is answered by
 * `App\Contracts\HostClock` / `App\Support\Formatter::readerTimezone()`, never
 * by formatting a `timestamptz` column directly.
 *
 * ⚠️ A RENDERED ASSERTION CANNOT SEE THIS BUG BY DEFAULT — `phpunit.xml` pins
 * `PIJU_TIMEZONE=UTC` and no fixture here sets `users.timezone`, so the
 * reader's clock and the process clock agree unless a test says otherwise.
 * Every test below either binds a fake {@see HostClock} (the pattern
 * {@see ReaderClockTest::bindClock()} already uses) or compares TWO bound
 * zones against each other, so the assertions are behavioural: a reader
 * twelve hours from UTC sees a different stamp, and a different day heading,
 * than a UTC reader does for the exact same row.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=tzA php vendor/bin/phpunit tests/Tasks/ReaderZoneStampsTest.php
 */
final class ReaderZoneStampsTest extends TestCase
{
    /** The "created" event's stamp, fixed so every assertion is about the reader's zone and never about when the suite happened to run. */
    private const EVENT_AT = '2026-09-07 23:50:00';

    /** The instant a day/week close is written at, for the close-service tests. */
    private const CLOSE_WRITE_AT = '2026-09-09 23:50:00';

    /**
     * A zone twelve hours ahead of UTC with NO daylight-saving rules at all
     * ("Etc/GMT-12" is POSIX-inverted: it means UTC+12, always) — chosen so
     * every conversion below is exact and never depends on which real date
     * the suite runs on.
     */
    private const AHEAD_ZONE = 'Etc/GMT-12';

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskActivityFeed $feed;

    private int $owner = 0;
    private int $spaceId = 0;
    private $task;

    protected function setUp(): void
    {
        parent::setUp();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->feed = new TaskActivityFeed($this->access, new TaskEventSentence());

        $this->owner = $this->makeAdmin('zonereader');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => Space::VISIBILITY_PRIVATE],
            $this->owner
        )->id;

        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Ship the report'], $this->owner);

        // Pin the "created" event's own stamp to a known UTC instant.
        DB::table('activity')
            ->where('task_id', (int) $this->task->id)
            ->where('event_type', Activity::TYPE_CREATED)
            ->update(['created_at' => self::EVENT_AT]);

        $this->actingAs(User::find($this->owner));

        // ⚠️ PINNED TO 24h — this whole file is about the ZONE conversion,
        // never about which clock a reader chose (RegionPreferenceTest and
        // the clock-labels.json fixture test cover that). `auto` at
        // APP_LOCALE=en would otherwise read 12h and every fixed 'HH:MM'
        // expectation in this file would be asserting two things at once
        // (week-start-and-time-format plan, P3).
        app(RegionPreference::class)->remember($this->owner, RegionPreference::WEEK_MONDAY, RegionPreference::FORMAT_24H);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ------------------------------------------------------------- helpers

    /**
     * Binds a fake HostClock that answers every user with the same zone —
     * {@see ReaderClockTest::bindClock()}'s pattern, extended with a fixed
     * "now" so `readerToday()`/`HostClock::nowFor()` are deterministic too.
     */
    private function bindReaderClock(string $zone, string $nowUtc): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($zone, $nowUtc) implements HostClock {
            public function __construct(private readonly string $zone, private readonly string $nowUtc)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->nowUtc, 'UTC')->setTimezone($this->zone);
            }
        });
    }

    private function makeAdmin(string $username): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $username,
            'email' => $username . '@example.test',
            'full_name' => ucfirst($username),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    /** @param array<int, array<string, mixed>> $bundles */
    private function taskBundle(array $bundles): array
    {
        foreach ($bundles as $bundle) {
            if (($bundle['task']['title'] ?? null) === 'Ship the report') {
                return $bundle;
            }
        }

        $this->fail('the task bundle is missing');
    }

    /** A minimal ActivityBundle-shaped row — {@see ActivityScreen::bundles()}'s own input shape. */
    private function fakeBundle(string $at): array
    {
        return [
            'is_workspace' => false,
            'is_board' => false,
            'workspace_id' => 0,
            'exists' => true,
            'task' => ['id' => 1, 'title' => 'Ship the report', 'space_id' => 1, 'space_name' => '', 'completed' => false],
            'actor' => ['id' => 1, 'name' => 'Reader'],
            'at' => $at,
            'icon' => 'fas fa-plus',
            'text' => 'created this',
            'lines' => [['icon' => 'fas fa-plus', 'text' => 'created this', 'at' => $at]],
            'more' => 0,
        ];
    }

    /** {@see ReadsWeekCloseFacts::closedLine()} is protected — call it through a throwaway user of the trait. */
    private function closedLineFor(?array $close): string
    {
        $caller = new class {
            use ReadsWeekCloseFacts;

            public function call(?array $close): string
            {
                return $this->closedLine($close);
            }
        };

        return $caller->call($close);
    }

    // ------------------------------------------------------- TaskActivityFeed

    /**
     * {@see TaskActivityFeed}'s `at` (both the bundle's own and each line's)
     * must be the READER's clock, not `app.timezone`'s UTC.
     */
    public function testActivityStampFollowsTheReadersClockNotUtc(): void
    {
        $this->bindReaderClock(self::AHEAD_ZONE, self::EVENT_AT);

        $bundle = $this->taskBundle($this->feed->for($this->owner)['bundles']);

        // 23:50 UTC + 12h crosses midnight into the next calendar day.
        $this->assertSame('2026-09-08 11:50', $bundle['at'], 'the bundle stamp was not drawn on the reader\'s clock');
        $this->assertSame('2026-09-08 11:50', $bundle['lines'][0]['at'], 'the per-line stamp was not drawn on the reader\'s clock');
        $this->assertNotSame('2026-09-07 23:50', $bundle['at'], 'the stamp was drawn in storage\'s UTC instead of the reader\'s zone');

        // The identical row, read by a UTC reader, draws the untouched stamp
        // — proving the difference above is the ZONE and nothing else.
        $this->bindReaderClock('UTC', self::EVENT_AT);
        $utcBundle = $this->taskBundle($this->feed->for($this->owner)['bundles']);
        $this->assertSame('2026-09-07 23:50', $utcBundle['at']);
        $this->assertNotSame($bundle['at'], $utcBundle['at'], 'two readers several hours apart drew the identical stamp');
    }

    // ----------------------------------------------------------- ActivityScreen

    /**
     * `ActivityScreen::bundles()`'s day heading ("Today"/"Yesterday") must
     * follow the reader's own day, threaded in as `$readerToday` — never
     * `Carbon::now()`, the process/storage clock.
     *
     * Two readers 12 hours apart, both looking at the SAME event: the one
     * ahead of UTC has already crossed into the next calendar day, so the
     * event that is still "Today" for a UTC reader is "Yesterday" for them.
     */
    public function testActivityDayHeadingFollowsTheReadersDayNotUtc(): void
    {
        $screen = new ActivityScreen();

        // "Now" is 12:10 UTC on the 7th: a UTC reader is still on the 7th,
        // and a reader 12 hours ahead has just tipped into the 8th.
        $utcToday = Carbon::parse('2026-09-07 12:10:00', 'UTC')->startOfDay();
        $aheadToday = Carbon::parse('2026-09-07 12:10:00', 'UTC')->setTimezone(self::AHEAD_ZONE)->startOfDay();
        $this->assertNotSame($utcToday->format('Y-m-d'), $aheadToday->format('Y-m-d'), 'the fixture does not actually straddle a day boundary');

        // The event happened at 11:50 UTC — 23:50 the same day for the
        // reader ahead of UTC (`inReaderZone()`'s own output shape).
        $utcRows = $screen->bundles([$this->fakeBundle('2026-09-07 11:50')], null, [], $utcToday);
        $aheadRows = $screen->bundles([$this->fakeBundle('2026-09-07 23:50')], null, [], $aheadToday);

        $this->assertSame(__('app.activity_today'), $utcRows[0]['day']['label'], 'a UTC reader did not see their own "today"');
        $this->assertSame(__('app.activity_yesterday'), $aheadRows[0]['day']['label'], 'a reader already on the next day still read yesterday\'s heading as "Today"');
        $this->assertNotSame($utcRows[0]['day']['label'], $aheadRows[0]['day']['label'], 'two readers several hours apart drew the identical day heading');
    }

    // -------------------------------------------------------------- TaskTimeline

    /**
     * {@see TaskTimeline}'s `at` — same bug, same column, same fix, on the
     * task drawer's own history tab.
     */
    public function testTaskTimelineStampFollowsTheReadersClockNotUtc(): void
    {
        $this->bindReaderClock(self::AHEAD_ZONE, self::EVENT_AT);

        $rows = app(TaskTimeline::class)->for($this->task, $this->owner);
        $this->assertNotEmpty($rows, 'the timeline has no rows to assert on');
        $this->assertSame('2026-09-08 11:50', $rows[0]['at']);

        $this->bindReaderClock('UTC', self::EVENT_AT);
        $utcRows = app(TaskTimeline::class)->for($this->task, $this->owner);
        $this->assertSame('2026-09-07 23:50', $utcRows[0]['at']);
        $this->assertNotSame($rows[0]['at'], $utcRows[0]['at']);
    }

    // ------------------------------------------------------------- NoteController

    /**
     * `NoteController::savedNote()`'s `edited_when` — display only, and it
     * must be the reader's own clock.
     */
    public function testNoteEditedWhenFollowsTheReadersClockNotUtc(): void
    {
        $note = app(TaskNoteService::class)->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.'],
            $this->owner
        );

        // ⚠️ THE WRITE CLOCK IS PINNED TOO, not only the reader's. Without
        // this, `updated_at` is stamped from the REAL wall clock on each
        // POST, and `assertNotSame()` below would pass even against the
        // BROKEN code — not-yet-converted UTC — the moment the two requests
        // happen to straddle a real minute boundary while the suite runs,
        // which changes `updated_at` regardless of any zone conversion. Both
        // saves now write the exact same instant, so the only thing that can
        // make their formatted stamps differ is the reader's own zone.
        Carbon::setTestNow(self::EVENT_AT);

        $this->bindReaderClock('UTC', self::EVENT_AT);
        $utc = $this->postJson('/notes/' . $note->id . '/update', ['body' => 'Tuesdays.'])
            ->assertStatus(200)
            ->json();

        $this->bindReaderClock(self::AHEAD_ZONE, self::EVENT_AT);
        $ahead = $this->postJson('/notes/' . $note->id . '/update', ['body' => 'Wednesdays.'])
            ->assertStatus(200)
            ->json();

        // The exact strings, not merely "different" — {@see self::EVENT_AT}
        // is '2026-09-07 23:50:00' UTC, which is '7 Sep 2026, 23:50' for a UTC
        // reader and, twelve hours ahead with no DST to complicate it,
        // '8 Sep 2026, 11:50' for {@see self::AHEAD_ZONE}. `inReaderZone()`'s
        // default reads a translated `j M Y` now, never `d/m/Y` — that shape
        // read a day and a month back to front for half this product's
        // readers (that function's own docblock).
        $this->assertSame('7 Sep 2026, 23:50', $utc['edited_when']);
        $this->assertSame('8 Sep 2026, 11:50', $ahead['edited_when']);
        $this->assertNotSame(
            $utc['edited_when'],
            $ahead['edited_when'],
            'two readers several hours apart drew the identical "last edited" stamp'
        );
    }

    // ------------------------------------------------------------- day/week close

    /**
     * {@see TaskDayCloseService::close()}'s `closed_at` must be the reader's
     * clock; the WRITE — the row itself — must stay untouched, in UTC.
     */
    public function testDayCloseStampFollowsTheReadersClockAndTheWriteStaysUtc(): void
    {
        Carbon::setTestNow(self::CLOSE_WRITE_AT);
        $this->bindReaderClock(self::AHEAD_ZONE, self::CLOSE_WRITE_AT);

        $service = app(TaskDayCloseService::class);
        $facts = $service->close($this->owner, '2026-09-09', null);

        $this->assertSame('2026-09-10 11:50:00', $facts['closed_at'], 'closed_at was not drawn on the reader\'s clock');
        $this->assertNotSame('2026-09-09 23:50:00', $facts['closed_at'], 'closed_at was drawn in storage\'s UTC');

        // The WRITE stayed UTC — the org clock, per close()'s own note.
        $stored = DB::table('day_closes')->where('user_id', $this->owner)->value('closed_at');
        $this->assertSame('2026-09-09 23:50:00', Carbon::parse((string) $stored)->utc()->format('Y-m-d H:i:s'));

        // Read back by a UTC reader, the same row draws the untouched stamp.
        $this->bindReaderClock('UTC', self::CLOSE_WRITE_AT);
        $utcFacts = $service->closeOf($this->owner, '2026-09-09');
        $this->assertSame('2026-09-09 23:50:00', $utcFacts['closed_at']);
    }

    /**
     * {@see TaskWeekCloseService::close()}'s `closed_at`, and the sentence
     * {@see ReadsWeekCloseFacts::closedLine()} builds from it — the docblock
     * this batch rewrote there is now literally true: the digits it parses
     * already are the reader's own wall clock.
     */
    public function testWeekCloseStampAndSentenceFollowTheReadersClock(): void
    {
        Carbon::setTestNow(self::CLOSE_WRITE_AT);
        $this->bindReaderClock(self::AHEAD_ZONE, self::CLOSE_WRITE_AT);
        // 24h is pinned class-wide in setUp() — see its own note.

        // Monday of "this week" for a reader whose local now is 2026-09-10
        // (Thursday) — 2026-09-07.
        $service = app(TaskWeekCloseService::class);
        $facts = $service->close($this->owner, '2026-09-07', null);

        $this->assertSame('2026-09-10 11:50:00', $facts['closed_at']);
        $this->assertNotSame('2026-09-09 23:50:00', $facts['closed_at']);

        $stored = DB::table('week_closes')->where('user_id', $this->owner)->value('closed_at');
        $this->assertSame('2026-09-09 23:50:00', Carbon::parse((string) $stored)->utc()->format('Y-m-d H:i:s'));

        $sentence = $this->closedLineFor($facts);
        $expected = __('app.week_close_closed_at', [
            'when' => Carbon::createFromFormat('Y-m-d H:i:s', '2026-09-10 11:50:00')->translatedFormat('D j M') . ', 11:50',
        ]);
        $this->assertSame($expected, $sentence);

        // The OLD sentence — built straight from the un-converted UTC stamp
        // — would have named a different hour and (here) a different day.
        $oldSentence = $this->closedLineFor(['closed_at' => '2026-09-09 23:50:00']);
        $this->assertNotSame($oldSentence, $sentence, 'the sentence did not change when the stamp was converted to the reader\'s zone');
    }
}
