<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\User;
use App\Services\MineWire;
use App\Services\ScheduleChrome;
use App\Services\TaskAccessService;
use App\Services\TaskSettings;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `/mine`'s eighth chrome prop — the schedule panel's own vocabulary, its
 * all-day hour and the reader's day — and the claim that makes it worth a file
 * of its own: it is the SAME bundle Home ships, out of the SAME class.
 *
 * ⚠️ WHY IT IS ON `/mine` AT ALL. `resources/js/pages/app-my-tasks-6.js:55-68`
 * loads `web/schedule/picker.ts` and then `schedule-cell.js` on the Blade page, and
 * `schedule-cell.js:297-380` takes a click on the date cell in the CAPTURE
 * phase — before `date-field.js:239-251`'s bubble handler — so the Blade
 * `/mine` opens the product's own two-tab popover (Today/Tomorrow/Next
 * week/Tonight, a month grid, Time, Reminder, Repeat, Clear/OK) and the native
 * `<input type="date">` under it never shows its own picker. The React list
 * opened that native input instead, which is not a smaller version of the
 * panel; it is the fallback the Blade page deliberately covers up. The panel
 * cannot be drawn without these 26 strings, so they had to cross.
 *
 * ⚠️ AND WHY ONE CLASS RATHER THAN A SECOND COPY.
 * `resources/js/web/app/schedule/SchedulePickerHost.tsx` is ONE panel shared by
 * every screen that shows a date; two hand-typed copies of one vocabulary is a
 * pair that drifts. The THIRD copy — hand-typed in
 * `TaskController::detailPayload()` for the task drawer — is folded in as of
 * the zone note, which a copy with no reader in scope cannot compute, and
 * {@see self::test_the_drawer_draws_the_panel_from_the_same_one_bundle()}
 * is what keeps it that way.
 *
 * ⚠️ EVERY LABEL ASSERTED BY EXACT KEY NAME, never merely `->has('schedule')`.
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §20: *"a green suite that only proved
 * a key existed once missed 29 defects on the fields inside it."*
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineScheduleChromeTest.php
 */
final class MineScheduleChromeTest extends TestCase
{
    /**
     * The panel's whole vocabulary: the prop's own key, and the `app.*` key it
     * must be. Written out rather than read back off {@see ScheduleChrome} —
     * a test that asks the subject what it says agrees with a typo.
     *
     * @var array<string, string>
     */
    private const LABELS = [
        'due' => 'app.due',
        'start' => 'app.start',
        'end' => 'app.schedule_end',
        'dueTime' => 'app.due_time',
        'allDay' => 'app.all_day',
        'tabDate' => 'app.schedule_tab_date',
        'tabDuration' => 'app.schedule_tab_duration',
        'quickToday' => 'app.quick_today',
        'quickTomorrow' => 'app.quick_tomorrow',
        'quickNextWeek' => 'app.quick_next_week',
        'quickTonight' => 'app.quick_tonight',
        'previousMonth' => 'app.previous_month',
        'thisMonth' => 'app.this_month',
        'nextMonth' => 'app.next_month',
        'reminder' => 'app.schedule_reminder',
        'clear' => 'app.schedule_clear',
        'ok' => 'app.schedule_ok',
        'repeat' => 'app.repeat',
        'repeatEvery' => 'app.repeat_every',
        'repeatOnDays' => 'app.repeat_on_days',
        'repeatMode' => 'app.repeat_mode',
        'repeatOnSchedule' => 'app.repeat_on_schedule',
        'repeatAfterCompletion' => 'app.repeat_after_completion',
        'repeatEndsNever' => 'app.repeat_ends_never',
        'repeatEndsOn' => 'app.repeat_ends_on',
        'repeatMaxOccurrences' => 'app.repeat_max_occurrences',
    ];

    /**
     * The same bundle's keys, in order, WITH the one that is not a constant.
     *
     * ⚠️ `zoneNote` IS BUILT FROM THE READER, NOT ONLY FROM `lang/` —
     * `app.schedule_zone_note` takes a `:zone`, and the zone is
     * `HostClock::nowFor()`'s. It cannot sit in {@see self::LABELS} beside 26
     * key-to-key pairs, and it must still be pinned by name and by position,
     * because the whole point of that array's "and nothing more" assertion is
     * that a label cannot appear or disappear unnoticed.
     *
     * What it SAYS is proved in `tests/Tasks/ReaderZoneOnScreenTest.php`,
     * against a clock deliberately bound away from the process's — which is
     * the only way to tell a reader's zone from the server's while
     * `phpunit.xml` pins `PIJU_TIMEZONE=UTC`.
     *
     * @var array<int, string>
     */
    private const ORDER = [
        'due', 'start', 'end', 'dueTime', 'zoneNote', 'allDay', 'tabDate', 'tabDuration',
        'quickToday', 'quickTomorrow', 'quickNextWeek', 'quickTonight',
        'previousMonth', 'thisMonth', 'nextMonth', 'reminder', 'clear', 'ok',
        'repeat', 'repeatEvery', 'repeatOnDays', 'repeatMode', 'repeatOnSchedule',
        'repeatAfterCompletion', 'repeatEndsNever', 'repeatEndsOn', 'repeatMaxOccurrences',
    ];

    private User $reader;
    private int $workspace = 0;
    private int $personalSpaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // A private board of example tasks on a reader's first page view would
        // widen every read this file makes — MineChromeContractTest's own
        // reason, restated.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'schedule_chrome_reader',
            'email' => 'schedule.chrome.reader@example.test',
            'full_name' => 'Schedule Chrome Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->workspace = (new TenantProvisioner())->workspace('Schedule Chrome Org', ownerId: $readerId);
        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        // One row with a day on it, so the list this chrome sits beside is the
        // one a reader would actually be looking at when they press a date.
        $taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'title' => 'Schedule chrome fixture task',
            'due_date' => now()->toDateString(),
            'created_by' => $readerId,
            'assigned_to' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->taskId = $taskId;

        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $this->personalSpaceId,
            'rank' => 'a00001',
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $readerId,
        ]);

        app(TaskAccessService::class)->flush();
    }

    // ── the bundle ───────────────────────────────────────────────────────

    public function test_mine_carries_the_schedule_panels_chrome(): void
    {
        $schedule = $this->mineSchedule();

        $this->assertIsArray($schedule, '/mine ships no `schedule` prop at all, so its date cells cannot draw the panel.');
        $this->assertArrayHasKey('allDayHour', $schedule);
        $this->assertArrayHasKey('today', $schedule);
        $this->assertArrayHasKey('labels', $schedule);
    }

    public function test_every_one_of_the_panels_labels_crosses_by_name(): void
    {
        $labels = $this->mineSchedule()['labels'];

        foreach (self::LABELS as $key => $translation) {
            $this->assertArrayHasKey($key, $labels, "the panel draws `{$key}` and /mine does not send it.");
            $this->assertSame(
                __($translation),
                $labels[$key],
                "`schedule.labels.{$key}` must be `{$translation}` — the panel has no other source for it."
            );
        }

        // ⚠️ AND NOTHING MORE. The repeat frequencies, the seven reminder
        // names, the four refusals and "No date" are COMPOSED in the browser
        // between two server answers, from the reader's own draft — the `js`
        // group's proper business, and they already live there.
        $this->assertSame(
            self::ORDER,
            array_keys($labels),
            'the panel gained (or lost) a label — see ScheduleChrome on which strings belong here and which are the `js` group’s.'
        );

        // ⚠️ AND THE ONE THAT IS NOT A CONSTANT IS STILL THAT KEY'S SENTENCE.
        // Only its shape is checked here; whose zone it names is
        // `ReaderZoneOnScreenTest`'s, because this fixture's reader and this
        // process are both on UTC and no assertion made here could tell them
        // apart.
        $this->assertStringContainsString(
            'UTC',
            $labels['zoneNote'],
            '`zoneNote` must name the reader’s zone — see ScheduleChrome and App\\Support\\ZoneLabel.'
        );
        $this->assertNotSame('app.schedule_zone_note', $labels['zoneNote'], 'the key is missing from lang/.');
    }

    public function test_the_all_day_hour_is_the_servers_own_setting(): void
    {
        // The value a Blade page prints into `window.TASKS_REMINDER_ALL_DAY_HOUR`.
        $this->assertSame(TaskSettings::allDayHour(), $this->mineSchedule()['allDayHour']);
        $this->assertIsInt($this->mineSchedule()['allDayHour']);
    }

    // ── one source ───────────────────────────────────────────────────────

    /**
     * The whole reason {@see ScheduleChrome} is a class. Not "both pages carry
     * a `schedule` key" — the SAME bundle, key for key and string for string,
     * because there is only one place either page can have got it from.
     */
    public function test_mine_and_home_ship_the_identical_bundle(): void
    {
        $home = $this->homeSchedule();
        $mine = $this->mineSchedule();

        $this->assertSame(
            $home,
            $mine,
            '/mine and / must ship one bundle from one class — a difference here means a second copy has appeared.'
        );
    }

    // ── the reader's day ─────────────────────────────────────────────────

    /**
     * ⚠️ THE GAP THIS KEY WAS ADDED TO CLOSE. `Home.tsx:202-218` and
     * `TaskSurface.tsx:496-505` each carry a `browserToday()` with the same
     * note written on it: the panel's "Today" was the DEVICE's day because
     * nothing on the wire carried the reader's. `HostClock::nowFor($adminId)`
     * is the answer that already decided which of this reader's tasks are
     * late, so the panel and the rows now name the same day.
     *
     * The clock below is bound a day off the process clock deliberately: an
     * implementation that answered `now()->toDateString()` — the thing
     * AGENTS.md forbids — passes every other assertion in this file and fails
     * this one.
     */
    public function test_today_is_the_readers_own_day_and_not_the_process_clocks(): void
    {
        $theirs = CarbonImmutable::now('UTC')->addDay();

        $this->bindClock($theirs, 'UTC');

        $this->assertSame($theirs->format('Y-m-d'), $this->mineSchedule()['today']);
        $this->assertNotSame(now()->toDateString(), $this->mineSchedule()['today']);
    }

    public function test_home_answers_that_same_day_from_that_same_clock(): void
    {
        $theirs = CarbonImmutable::now('UTC')->addDay();

        $this->bindClock($theirs, 'UTC');

        $this->assertSame($theirs->format('Y-m-d'), $this->homeSchedule()['today']);
    }

    /**
     * A reader east of UTC late enough in their evening is already on
     * tomorrow, which is the case `browserToday()` got wrong for anybody whose
     * profile timezone differed from their device's.
     */
    public function test_a_reader_in_another_timezone_gets_their_own_date(): void
    {
        $atNine = CarbonImmutable::parse('2026-09-10 21:30:00', 'Pacific/Auckland');

        $this->bindClock($atNine, 'Pacific/Auckland');

        $this->assertSame('2026-09-10', $this->mineSchedule()['today']);
    }

    // ── chrome, not wire ─────────────────────────────────────────────────

    /**
     * ⚠️ IT MUST NEVER RIDE ON A FETCH-MORE. Twelve date cells share one
     * picker, so these 26 strings are PAGE facts that cannot change between
     * one page of a scroll and the next; an entry in
     * {@see MineWire::fetchMoreOnly()}'s `only:` list would re-send the whole
     * bundle with every page of rows. `MineScreen::chrome()` is merged onto
     * the wire AFTER `forView()` returns for exactly this reason.
     */
    public function test_the_panels_chrome_never_rides_on_a_fetch_more(): void
    {
        foreach (['list', 'board', 'calendar', 'timeline'] as $view) {
            $this->assertNotContains(
                'schedule',
                MineWire::fetchMoreOnly($view),
                "`schedule` is page chrome; asking for it again on every page of {$view}'s scroll is pure payload."
            );
        }
    }

    // ── the third copy ───────────────────────────────────────────────────

    /**
     * ⚠️ THE THIRD COPY IS GONE, AND THIS IS WHAT NOW GUARDS THE HOLE IT LEFT.
     * `TaskController::detailPayload()` used to type the same labels out a
     * second time for the task drawer — the React panel opens over Home and
     * Search as well as over a task's own page — and this assertion existed to
     * keep the two in step "until somebody folds it in". It is folded in:
     * that payload calls {@see ScheduleChrome} with the `$readerNow` it
     * already holds.
     *
     * ⚠️ AND `zoneNote` IS WHY IT HAD TO BE. A hand-typed copy can keep 26
     * constants in step by being careful; it cannot compute a zone it has no
     * reader for. The same argument applies to `today`, which that payload
     * carried none of — so the drawer now ships one, and the assertion below
     * says so rather than excusing its absence.
     *
     * ⚠️ THE MOMENT IS THE READER'S ON BOTH SIDES, NOT `now()`. Comparing the
     * drawer against `ScheduleChrome::for(now())` would agree by accident on
     * this suite (`PIJU_TIMEZONE=UTC`, no `users.timezone`) and disagree on any
     * instance where a reader has a zone — a test that only passes because two
     * clocks happen to match is the thing this whole workstream keeps finding.
     */
    public function test_the_drawer_draws_the_panel_from_the_same_one_bundle(): void
    {
        $drawer = $this->actingAs($this->reader)
            ->getJson('/items/' . $this->taskId)
            ->assertOk()
            ->json()['schedule'];

        $ours = ScheduleChrome::for(app(HostClock::class)->nowFor((int) $this->reader->id));

        $this->assertSame(
            $ours['labels'],
            $drawer['labels'],
            'the drawer has grown a second copy of this vocabulary (TaskController::detailPayload()); '
            . 'one panel drawn with two vocabularies is what a shared class exists to prevent.'
        );
        $this->assertSame($ours['allDayHour'], $drawer['allDayHour']);
        $this->assertSame(
            $ours['today'],
            $drawer['today'],
            'the drawer used to carry no `today` at all, which is why `TaskSurface.tsx` invented one from the device.'
        );
    }

    // ── helpers ──────────────────────────────────────────────────────────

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

    /** @return array<string, mixed> */
    private function homeSchedule(): array
    {
        /** @var array<string, mixed> $schedule */
        $schedule = $this->actingAs($this->reader)
            ->get('/')
            ->assertOk()
            ->inertiaProps('schedule');

        return $schedule;
    }

    /**
     * The reader's clock, answered by somebody rather than by `Carbon::now()`
     * — {@see \Tests\Tasks\ReaderClockTest}'s own fake, narrowed to one reader.
     */
    private function bindClock(CarbonImmutable $at, string $zone): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($at, $zone) implements HostClock {
            public function __construct(private readonly CarbonImmutable $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return $this->at;
            }
        });
    }
}
