<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\CalendarWindow;
use App\Services\MineWire;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TaskTree;
use App\Services\TenantProvisioner;
use App\Services\ViewPreference;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionClass;
use Tests\TestCase;

/**
 * `/mine` behind Inertia — dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage
 * 1, PHP half: `MyTasksController::mine()`'s `rendersReact()` branch and
 * `MineWire::listProps()`'s new `subtreeHeights` key.
 *
 * ⚠️ THE FLAG IS GONE, AND `/mine` NOW ANSWERS INERTIA UNCONDITIONALLY.
 * `config/tasks.php` carries no `react_mine` key any more, `my-tasks.blade.php`
 * is deleted, and every test below that used to read
 * `config()->set('tasks.react_mine', true)` before hitting `/mine` has had
 * that now-inert line removed — the same behaviour arrives either way.
 * `rendersReact()`'s own docblock (`app/Http/Controllers/MyTasksController.php`)
 * says what survives of the old gate: a `false` from it is no longer "answer
 * Blade", it is `abort(404)`, reachable only by a view named in
 * {@see \App\Services\ViewPreference::VIEWS} with no React component built
 * for it yet — which is none of `list`/`board`/`calendar`/`timeline` today.
 *
 * ⚠️ `resources/js/` CARRIES NO `App/Mine` COMPONENT YET — another batch's
 * work, deliberately not built here. Every assertion below that names the
 * component passes `false` as `AssertableInertia::component()`'s second
 * argument (or reads `inertiaPage()`/`inertiaProps()` directly, which never
 * calls `component()` at all) to skip the "does the file exist on disk"
 * check `config('inertia.testing.ensure_pages_exist')` turns on by default —
 * see `tests/Tasks/SpaceFilesPageTest.php`'s own comment for the same
 * situation on a different screen. `assertSee` is never used against an
 * Inertia response anywhere in this file: its props are escaped JSON inside
 * `data-page`, and `assertSee`ing past that proves nothing.
 *
 * ⚠️ THE FIXTURE IS ONE TENANT, PROVISIONED THROUGH {@see TenantProvisioner}
 * RATHER THAN THE OLDER `admin()`+{@see TaskSpaceService} SHAPE
 * `MyTasksPageTest.php` uses — a deliberate choice, not an oversight: this
 * file needs raw multi-level `tasks`/`space_links` inserts to build a
 * subtree deeper than one level (`self::seedTask()`), which is exactly what
 * `tests/Tasks/MyTasksScaleTest.php` already does with this same
 * provisioner and {@see TenantContext}, and neither `MyTasksPageTest.php`
 * nor its `admin()` helper has ever needed to build one.
 * {@see \App\Http\Middleware\SeedTasksDemoSpace} is disabled for the same
 * reason `MineWirePropsContractTest.php` disables it: an admin's first
 * `/mine` hit seeds a demo board of its own tasks, which would silently
 * widen every id/key assertion below with rows this test never asked for.
 */
final class MinePageReactTest extends TestCase
{
    /**
     * Keys `MineWire::PROPS_BY_VIEW['calendar']` promises that this fixture's
     * reader never turns on — the Arrange panel's own `due` filter (E, plan
     * §4). ⚠️ UNCONDITIONAL, UNLIKE `MineWire::GRID_ONLY_KEYS` — absence here
     * is not about the WINDOW (`overdue` is built the same way on every one
     * of the six), it is that this reader has never asked for it, so it is
     * missing from all six rows below rather than only the clock ones.
     *
     * @var string[]
     */
    private const ARRANGE_OPTIONAL_KEYS = ['overdue'];

    private User $reader;

    private int $personalSpaceId = 0;

    /** Bumped on every {@see self::seedTask()} call, so ranks sort in seed order. */
    private int $rank = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'mine_react_reader',
            'email' => 'mine.react.reader@example.test',
            'full_name' => 'Mine React Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $tenantId = (new TenantProvisioner())->workspace('Mine React Org', ownerId: $readerId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$tenantId], $tenantId);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The bare URL with no stored preference at all — the one case left
    // that used to be provable only through the deleted Blade fallback.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ INVERTED, NOT DELETED. This used to be
     * `test_the_bare_url_answers_blade_with_the_flag_off()`, proving the flag
     * half of `rendersReact()`'s old `&&` gate: with `tasks.react_mine` off
     * (the default), a bare `GET /mine` answered Blade regardless of view.
     * That config key and the Blade page are both gone, so the premise —
     * "off" is a reachable state — no longer holds; what is still worth
     * proving at this exact URL is that a reader with NO stored
     * {@see \App\Services\ViewPreference} row at all (this fixture is
     * freshly provisioned in {@see self::setUp()}, so it has none) still
     * resolves through {@see \App\Services\ViewPreference::FALLBACK} to a
     * real Inertia response rather than a 404 — the other half of
     * `mine()`'s own `$view` resolution from
     * {@see self::test_the_bare_url_answers_inertia_when_the_stored_preference_is_list_and_the_flag_is_on()}
     * below, which covers the STORED-preference branch instead.
     *
     * `test_the_list_view_answers_blade_with_the_flag_off()` was this test's
     * sibling for `?view=list` and is removed rather than inverted the same
     * way: inverting it would just re-run
     * {@see self::test_the_list_view_answers_inertia_with_the_expected_keys_with_the_flag_on()}
     * against the identical URL with a far thinner assertion, adding no
     * coverage that test does not already carry.
     */
    public function test_the_bare_url_with_no_stored_preference_answers_inertia_on_the_fallback_view(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine');

        $response->assertOk();
        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
        $this->assertSame(ViewPreference::FALLBACK, $response->inertiaProps('view'));
    }

    // ─────────────────────────────────────────────────────────────────────
    // The list view: the wiring itself.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE WIRING — dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1.
     * With the flag on and `?view=list`, `mine()` must answer Inertia with
     * the `App/Mine` component and carry every key
     * `MineWire::PROPS_BY_VIEW['list']` + `MineWire::COMMON_KEYS` +
     * `MineWire::REPLACED_KEYS` name — read from the class
     * ({@see self::expectedListKeys()}), never hand-typed, so a key any of
     * the three gains or loses later is caught here without editing this
     * test.
     */
    public function test_the_list_view_answers_inertia_with_the_expected_keys_with_the_flag_on(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->hasAll($this->expectedListKeys())
        );
    }

    /**
     * A list the default emptied of finished work says so (`hiddenDone`), so
     * its empty state offers "Show completed" rather than "Add a task".
     */
    public function test_a_list_emptied_only_by_the_default_says_completed_tasks_are_hidden(): void
    {
        $this->assertFalse($this->actingAs($this->reader)->get('/mine?view=list')->inertiaProps('hiddenDone'));

        $tasks = app(\App\Services\TaskService::class);
        $task = $tasks->create($this->personalSpaceId, ['title' => 'Finished already'], (int) $this->reader->id);
        $tasks->complete($task, (int) $this->reader->id);

        $this->assertTrue($this->actingAs($this->reader)->get('/mine?view=list')->inertiaProps('hiddenDone'));
        $this->assertFalse($this->actingAs($this->reader)->get('/mine?view=list&done=show')->inertiaProps('hiddenDone'));
    }

    /**
     * ⚠️ THE FOUR PROPS EVERY REACT WORK SURFACE NEEDS, AND THE ONE THIS PAGE
     * SHIPPED WITHOUT. `resources/js/web/app/types.ts`'s `AppScreenProps` is
     * `title`, `url`, `flash`, `appShell` and `bodyClass`. `Mine.tsx` reads
     * them straight off its props and hands `url` to `useChrome`, which
     * `resources/js/web/chrome/lights.ts:46` SPLITS to decide what the rail
     * lights — so an absent `url` was not a missing label, it was
     * `undefined.split('#')` and a blank page inside a shell that still drew.
     *
     * ⚠️ AND NOTHING ELSE IN ANY SUITE WOULD HAVE SAID SO, which is the whole
     * reason this test exists rather than the fix standing alone. `tsc`
     * typechecks the SCREEN's declared props and never what PHP sends; vitest
     * renders its own fixture and would have to invent the very key that is
     * missing; and `assertInertia` only asserts the keys it is handed, so the
     * key-set test above passed throughout. docs/handbook/frontend/react.md
     * records the same class of defect shipping five times on page 9.
     */
    public function test_the_react_page_carries_the_shell_props_every_screen_reads(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            // `where()`, not `has()`: `url` being PRESENT is not the property
            // that matters — `lights.ts` needs the page's own path, and the
            // rail lights nothing at all for an empty string.
            ->where('url', '/mine')
            ->where('title', __('app.my_tasks'))
            ->where('appShell', true)
            ->where('bodyClass', 'tasks-page')
            // Null is the honest answer for a GET nobody redirected into, and
            // `useFlash` reads the key either way — so it must be SENT.
            ->has('flash')
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The board view: the wiring, inverted from stage 1's own "still Blade"
    // assertion — §6 stage 3 widened rendersReact() to cover it.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ INVERTS STAGE 1'S OWN ASSERTION, DELIBERATELY — this test used to
     * be named `test_the_board_view_still_answers_blade_with_the_flag_on`
     * and assert `app.my-tasks`. §6 stage 3 widens
     * {@see \App\Http\Controllers\MyTasksController::rendersReact()} to
     * `in_array($view, ['list', 'board'], true)`, so the one thing that
     * assertion existed to pin — "the board has no React view yet, so it
     * must keep answering Blade" — is no longer true, and preserving the old
     * assertion here would just be asserting the bug this stage exists to
     * fix. Stages 4a, 4b and 5 did the same to `calendar` and `timeline`, one
     * at a time, as each grew a React view of its own — so all four views now
     * assert Inertia unconditionally; there is no more "off" state to pair
     * each one against (the flag and `my-tasks.blade.php` are both deleted —
     * see the class docblock).
     *
     * Mirrors {@see self::test_the_list_view_answers_inertia_with_the_expected_keys_with_the_flag_on()}
     * exactly — component, then every key {@see self::expectedBoardKeys()}
     * names — plus the one board-only assertion neither the list test nor
     * that helper can state: `columns` must be the empty array, never the
     * list's own heading plan. `MineScreen::chrome()`'s own comment on that
     * key states why the key still exists rather than being dropped for this
     * view.
     */
    public function test_the_board_view_answers_inertia_with_the_expected_keys_with_the_flag_on(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=board');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->hasAll($this->expectedBoardKeys())
            ->where('columns', [])
        );
    }

    // ⚠️ REMOVED, NOT WEAKENED — this used to be
    // `test_the_board_view_answers_blade_with_the_flag_off()`, the other half
    // of `rendersReact()`'s old `&&` gate, proving that with the flag off
    // (the default) `?view=board` still answered Blade. The flag and the
    // Blade page are both deleted, so there is no "off" left to reach, and
    // inverting this test to assert Inertia instead would just re-run
    // `test_the_board_view_answers_inertia_with_the_expected_keys_with_the_flag_on()`
    // against the identical URL with a far thinner assertion.

    /**
     * `MineScreen::boardChrome()` is called, and `boardChrome` is non-null,
     * ONLY for `?view=board` — the fourth of `board-hint.blade.php`'s own
     * four-part hint guard (the other three are
     * {@see \Tests\Tasks\MineScreenTest}'s own, over `MineScreen::boardChrome()`
     * directly, since that class's `canEdit` cannot be driven false through
     * any real request to `/mine`). Proven here rather than assumed: the KEY
     * is always present (every view gets the same nine chrome keys — see
     * `MineScreen::chrome()`'s own docblock), and it is this response's
     * VALUE that must be null off the board.
     */
    public function test_board_chrome_is_null_off_the_board_view(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->where('boardChrome', null)
        );
    }

    /**
     * `MineScreen::calendarChrome()`'s twin of
     * {@see self::test_board_chrome_is_null_off_the_board_view()} — the KEY
     * is always present (every view gets the same ten chrome keys now — see
     * `MineScreen::chrome()`'s own docblock), and it is this response's
     * VALUE that must be null off the calendar.
     */
    public function test_calendar_chrome_is_null_off_the_calendar_view(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->where('calendarChrome', null)
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The flag ON, calendar view: stage 4a inverted three of the calendar's
    // five windows; stage 4b (batch H) inverts the remaining two.
    // `CalendarWindow::MODE_YEAR`/`MODE_MONTH`/`MODE_WEEK` invert exactly as
    // board did at stage 3; `MODE_DAY`/`MODE_DAYS` join them here now that
    // `AgendaHost.tsx` (the hour grid's own React host, a sibling of
    // `CalendarHost.tsx`) exists — answering Blade for either would now be
    // the stale answer, not the safe one.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ INVERTS STAGE 1'S OWN ASSERTION FOR ALL FIVE WINDOWS NOW — the same
     * "no longer preserving the bug this stage exists to fix" reasoning
     * {@see self::test_the_board_view_answers_inertia_with_the_expected_keys_with_the_flag_on()}
     * already gives for the board, two stages on. `day`/`days` used to be
     * proven BLADE by a separate test
     * (`test_the_calendar_view_still_answers_blade_for_day_and_days_with_the_flag_on()`,
     * removed here) — `reactCalendarModes()` below folds both into this
     * provider instead, stage 4b's own inversion.
     *
     * Mirrors {@see self::test_the_board_view_answers_inertia_with_the_expected_keys_with_the_flag_on()}
     * exactly — component, then every key {@see self::expectedCalendarKeys()}
     * names, plus the same `columns: []` assertion the board draws for the
     * same reason (no `<th>` row on either view).
     *
     * ⚠️ FIX ROUND, server review finding 8 — `$omitsGrid` IS A SECOND
     * COLUMN NOW, NOT A GUESS FROM THE QUERY STRING. `MineWire::calendarProps()`
     * omits `byDate`/`spanRows`/`spanChips`/`barChips` entirely on `day`/
     * `days`/`schedule` (64 kB nothing on those two windows reads — see
     * `MyTasksScaleTest`), so `expectedCalendarKeys()` cannot name a single
     * key set for all six rows any more: `hasAll()` would fail the day/days
     * rows for asking after a key the response correctly never sends.
     * {@see self::test_the_calendar_view_omits_the_grid_only_keys_on_day_and_days()}
     * and its sibling below are the direct pin on WHICH way each of the four
     * keys goes; this test's own job stays narrower, same as it always was —
     * every OTHER key the view promises.
     */
    #[DataProvider('reactCalendarModes')]
    public function test_the_calendar_view_answers_inertia_with_the_expected_keys_with_the_flag_on(string $query, bool $omitsGrid, bool $isSchedule = false): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query);
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->hasAll($this->expectedCalendarKeys($omitsGrid, $isSchedule))
            ->where('columns', [])
        );
    }

    /**
     * @return array<string, array{0: string, 1: bool}>
     */
    public static function reactCalendarModes(): array
    {
        return [
            'month' => ['cal=month&month=2026-09', false],
            'week' => ['cal=week&week=2026-09-07', false],
            'year' => ['cal=year&year=2026', false],
            'day' => ['cal=day&day=2026-09-10', true],
            'days' => ['cal=days&day=2026-09-10&span=3', true],
            // ⚠️ THE SECOND COLUMN IS "OMITS THE GRID KEYS", NOT "IS A CLOCK":
            // the Agenda list draws rows from `scheduleByDate` and no grid.
            // The third says whether `scheduleByDate` itself rides.
            'schedule' => ['cal=schedule&month=2026-09', true, true],
        ];
    }

    // ─────────────────────────────────────────────────────────────────────
    // FIX ROUND, server review finding 8 — the four grid-only structures.
    // `hasAll()` above is `array_key_exists`, which is silent on WHICH way a
    // key's presence goes; these two pin it in both directions.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `MineWire::calendarProps()` now OMITS `byDate`/`spanRows`/`spanChips`/
     * `barChips` entirely on `day`/`days` — they cost 64 kB on
     * `days&span=14` for four objects `AgendaHost.tsx` never reads
     * (`MyTasksScaleTest` is what measured it, and `props.ts`'s own
     * `MineCalendarProps` types all four `?:` for the same reason). Absence
     * has to be asserted directly: `hasAll()` would pass a response shipping
     * these four as `null` exactly as happily as one that omits them.
     */
    #[DataProvider('reactCalendarClockModes')]
    public function test_the_calendar_view_omits_the_grid_only_keys_on_day_and_days(string $query): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertNotSame([], MineWire::GRID_ONLY_KEYS, 'an empty GRID_ONLY_KEYS would make this loop vacuous.');

        foreach (MineWire::GRID_ONLY_KEYS as $key) {
            $this->assertArrayNotHasKey(
                $key,
                $props,
                "?view=calendar&{$query} must OMIT `{$key}` — AgendaHost.tsx never reads it, and "
                . 'CalendarHost.tsx (its only reader) never renders for day/days.'
            );
        }
    }

    /**
     * The other half of the same fix — every window `AgendaHost.tsx` does
     * NOT draw must keep shipping the four keys exactly as before;
     * `CalendarHost.tsx` is still their only reader, on `year|month|week`.
     */
    #[DataProvider('reactCalendarGridModes')]
    public function test_the_calendar_view_keeps_the_grid_only_keys_off_day_and_days(string $query): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertNotSame([], MineWire::GRID_ONLY_KEYS, 'an empty GRID_ONLY_KEYS would make this loop vacuous.');

        foreach (MineWire::GRID_ONLY_KEYS as $key) {
            $this->assertArrayHasKey(
                $key,
                $props,
                "?view=calendar&{$query} must still carry `{$key}` — only day/days omit it."
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // FIX ROUND REVIEW, R4 and R5 — the two above pin FOUR NAMED KEYS in
    // both directions, which is exactly as far as they go. These two are the
    // general form.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ R4 — WHAT IS AND IS NOT GUARDED, SAID OUT LOUD, AND THEN CLOSED.
     * `MineWirePropsContractTest`'s rewrite made `missing` exact over the
     * REQUIRED keys only and unions the OPTIONAL ones across windows, so an
     * optional key wrongly dropped from ONE window passes there as long as
     * any other window still sends it. The two tests above close that for
     * the four keys that are optional TODAY, by name. This one closes it for
     * the next one too, without needing to know its name: every key
     * `MineWire::PROPS_BY_VIEW['calendar']` promises is asserted PRESENT on
     * every window, except the ones `MineWire::GRID_ONLY_KEYS` says a clock
     * window drops — which are asserted ABSENT there. A fifth optional key is
     * covered the moment it joins that constant; an optional key that joins
     * NEITHER list is asserted present everywhere, which is the safe default
     * and the loud one.
     *
     * What this still does not guard: a key that is absent from
     * `PROPS_BY_VIEW['calendar']` altogether (nothing on this wire promises
     * it, so nothing here can miss it), and a key present but wrongly
     * VALUED — `hasAll()`/`assertArrayHasKey` are `array_key_exists`, and
     * the populated-ness pins further down are what answer that question for
     * `agenda`/`daysAgenda`.
     */
    #[DataProvider('reactCalendarModes')]
    public function test_every_calendar_prop_the_view_promises_is_present_on_every_window_bar_the_grid_only_ones(string $query, bool $omitsGrid, bool $isSchedule = false): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query);
        $response->assertOk();

        $props = $response->inertiaProps();

        foreach (MineWire::PROPS_BY_VIEW['calendar'] as $key) {
            $dropped = ($omitsGrid && in_array($key, MineWire::GRID_ONLY_KEYS, true))
                // ⚠️ NOT ABOUT THE WINDOW — this reader has never touched the
                // Arrange panel, so `overdue` is absent on all six rows, the
                // same reason `expectedCalendarKeys()` subtracts it above.
                || in_array($key, self::ARRANGE_OPTIONAL_KEYS, true)
                // …and `scheduleByDate` is built by the Agenda list alone.
                || ($key === 'scheduleByDate' && !$isSchedule);

            if ($dropped) {
                $this->assertArrayNotHasKey(
                    $key,
                    $props,
                    "?view=calendar&{$query} names `{$key}` in MineWire::GRID_ONLY_KEYS, so a clock window "
                    . 'must omit it entirely rather than ship it as null.'
                );

                continue;
            }

            $this->assertArrayHasKey(
                $key,
                $props,
                "?view=calendar&{$query} must carry `{$key}` — MineWire::PROPS_BY_VIEW['calendar'] promises it "
                . 'and MineWire::GRID_ONLY_KEYS does not exempt it on this window. An optional key quietly '
                . 'dropped from ONE window is the gap MineWirePropsContractTest cannot see, because it '
                . 'unions the optional keys across windows.'
            );
        }
    }

    /**
     * ⚠️ R5 — `fetchMoreOnly`'s OWN DOCBLOCK IS AN ASSERTION NOW.
     * {@see MineWire::fetchMoreOnly()} says *"Every key here is one this
     * response can carry"*, and `useMineCalendarShell.ts:67-74` hands the
     * list straight to `router.visit({only})`. On a clock window it used to
     * name the four `MineWire::GRID_ONLY_KEYS` that `calendarProps()` had
     * just dropped — costless (Inertia ships what exists, the client merges)
     * and false in writing, which is how a container contract stops being
     * read. The list is derived from the window now; this is the test that
     * says so, in the docblock's own terms rather than by naming keys.
     */
    #[DataProvider('reactCalendarModes')]
    public function test_the_fetch_more_only_list_names_only_keys_this_response_actually_carries(string $query, bool $omitsGrid, bool $isSchedule = false): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query);
        $response->assertOk();

        $props = $response->inertiaProps();
        $only = $props['fetchMoreOnly'] ?? null;

        $this->assertIsArray($only, 'every response carries its own `only:` list.');
        $this->assertNotSame([], $only);

        foreach ($only as $key) {
            // ⚠️ `overdue` EXEMPTED — this reader has never asked the Arrange
            // panel for it, so the response never builds the key at all; a
            // stale `only:` entry for it is the no-op `fetchMoreOnly()`'s own
            // docblock already allows (E, plan §4), unlike every other name
            // here, which the window alone decides.
            if (in_array($key, self::ARRANGE_OPTIONAL_KEYS, true) && !array_key_exists($key, $props)) {
                continue;
            }

            $this->assertArrayHasKey(
                $key,
                $props,
                "?view=calendar&{$query} asks a fetch-more for `{$key}` and does not itself carry it — "
                . "MineWire::fetchMoreOnly()'s own docblock promises every key in this list is one this "
                . 'response can carry.'
            );
        }

        $isSchedule
            ? $this->assertContains('scheduleByDate', $only, 'a schedule window asks a fetch-more for its list.')
            : $this->assertNotContains('scheduleByDate', $only, 'only a schedule window asks for `scheduleByDate`.');

        // …and the other direction, so the list cannot be made "true" by
        // shrinking it to nothing: the four are IN it on a grid window.
        foreach (MineWire::GRID_ONLY_KEYS as $key) {
            $omitsGrid
                ? $this->assertNotContains($key, $only, "a clock window must not ask a fetch-more for `{$key}`.")
                : $this->assertContains($key, $only, "a grid window must still ask a fetch-more for `{$key}`.");
        }
    }

    /**
     * The same question one layer down, on the METHOD rather than on the
     * response — {@see MineWire::fetchMoreOnly()} answers a shorter list when
     * handed a clock window and its full list when handed none, which is what
     * keeps every existing one-argument caller
     * ({@see \SentientOS\Tests\Tasks\MyTasksScaleTest},
     * {@see \SentientOS\Tests\Tasks\MineScheduleChromeTest}) meaning what it
     * always meant.
     */
    public function test_fetch_more_only_subtracts_the_grid_only_keys_for_a_clock_window_and_nothing_else(): void
    {
        $full = MineWire::fetchMoreOnly('calendar');
        $withoutSchedule = array_values(array_diff($full, ['scheduleByDate']));

        foreach (['day', 'days'] as $mode) {
            $this->assertSame(
                array_values(array_diff($full, MineWire::GRID_ONLY_KEYS, ['scheduleByDate'])),
                MineWire::fetchMoreOnly('calendar', CalendarWindow::from($mode, null, null, '2026-09-10')),
                "a {$mode} window subtracts exactly MineWire::GRID_ONLY_KEYS from the list, and nothing else."
            );
        }

        // A grid window is the full list — the default is not the clock's.
        foreach ([['year', null], ['month', '2026-09'], ['week', null]] as [$mode, $month]) {
            $this->assertSame(
                $withoutSchedule,
                MineWire::fetchMoreOnly('calendar', CalendarWindow::from($mode, $month, '2026-09-07')),
                "a {$mode} window carries all four grid-only keys and must keep asking for them."
            );
        }

        // The Agenda list drops the four AND keeps `scheduleByDate`.
        $this->assertSame(
            array_values(array_diff($full, MineWire::GRID_ONLY_KEYS)),
            MineWire::fetchMoreOnly('calendar', CalendarWindow::from('schedule', '2026-09', null)),
            'a schedule window subtracts the four grid-only keys and keeps its own list.'
        );
        $this->assertContains('scheduleByDate', MineWire::fetchMoreOnly('calendar', CalendarWindow::from('schedule', '2026-09', null)));
        $this->assertNotContains('scheduleByDate', MineWire::calendarPageOnly(CalendarWindow::from('month', '2026-09', null)));
        $this->assertContains('scheduleByDate', MineWire::calendarPageOnly(CalendarWindow::from('schedule', '2026-09', null)));

        // Anything that is not a window at all means "no window stated", and
        // the answer is the view's full list — never the agenda's.
        $this->assertSame($full, MineWire::fetchMoreOnly('calendar', null));
        $this->assertSame($full, MineWire::fetchMoreOnly('calendar', 'day'));

        // And a view with no window is untouched by any of this.
        $this->assertSame(MineWire::fetchMoreOnly('list'), MineWire::fetchMoreOnly('list', null));
    }

    /**
     * dev-docs/2026-09-26-calendar-scroll-and-arrange.md §3 A: the page
     * store's `step()` fetches a neighbouring window with a real `fetch()`
     * carrying Inertia's partial headers against THAT WINDOW'S OWN href
     * (`calendarChrome.nav.next.href`), never a `router.visit()` of the whole
     * container — {@see MineWire::calendarPageOnly()} is the `only:` list it
     * sends. This drives that request for real, the same way
     * `tests/Feature/RailIdentityTest.php`/`WorkspaceLensTest.php` already
     * drive a real partial reload elsewhere, rather than asserting only on
     * the method in isolation.
     *
     * ⚠️ AND IT PINS THAT `calendarChrome`/`truncatedNote` ARE ACTUALLY
     * COMPUTED ON A PARTIAL REQUEST — step 5's own worry, since Inertia's
     * `PropsResolver` can skip an ordinary prop's value entirely when its
     * path is outside the `X-Inertia-Partial-Data` header
     * (`shouldIncludeInPartialResponse()`). Neither is a closure or an
     * `Inertia::lazy()`/`Inertia::optional()` prop here —
     * `MyTasksController::mine()` builds the whole `$payload` array, chrome
     * merged in, as a plain PHP value BEFORE `Inertia::render()` ever sees
     * the request's own headers — so a path in `only:` reaches an already-
     * built value, never a deferred one the partial request would have to
     * ask for by name to compute at all.
     *
     * ⚠️ "EXACTLY THOSE KEYS" MEANS `calendarPageOnly` PLUS `errors` ALONE —
     * `errors` is the ONE shared prop `Inertia\Middleware::share()` wraps in
     * `Inertia::always()` (read from vendor source, not assumed); every other
     * shared prop this app adds (`reader`, `locale`, `chrome`, `settings`,
     * `live`) is an ordinary value and is filtered by the SAME `only:` header
     * as any page prop, so none of them ride along on a page fetch.
     */
    public function test_a_partial_page_fetch_of_the_next_month_carries_exactly_its_own_page(): void
    {
        $this->seedTask(null, 'September fixture task', ['due_date' => '2026-09-15']);
        app(TaskAccessService::class)->flush();

        $first = $this->actingAs($this->reader)->get('/mine?view=calendar&cal=month&month=2026-09');
        $first->assertOk();

        $wire = $first->inertiaProps();

        $nextHref = $wire['calendarChrome']['nav']['next']['href'] ?? null;
        $this->assertIsString($nextHref, 'calendarChrome.nav.next.href is missing from the first page.');

        // ⚠️ THE FIRST PAGE'S OWN LIST, NOT RECOMPUTED — the page store reads
        // this off the response it already holds (this class's own docblock
        // on `fetchMoreOnly`'s identical precedent).
        $only = $wire['calendarPageOnly'] ?? null;
        $this->assertIsArray($only, 'calendarPageOnly is missing from the first page.');
        $this->assertSame(
            MineWire::calendarPageOnly(CalendarWindow::from('month', '2026-09', null)),
            $only,
            'a month window carries the full calendarPageOnly list — nothing GRID_ONLY_KEYS exempts on it.'
        );
        foreach (['undated', 'details', 'fields', 'assignable', 'arrange'] as $neverVaries) {
            $this->assertNotContains(
                $neverVaries,
                $only,
                "`{$neverVaries}` never varies by window and must not be in a page fetch's only: list."
            );
        }
        $this->assertContains('calendarChrome', $only);
        $this->assertContains('truncatedNote', $only);
        $this->assertContains('spaces', $only, 'a calendar window builds its own spaces from the tasks it seats.');
        $this->assertContains('overdue', $only, 'overdue rides in the list even when this reader never chose it.');

        $version = (string) (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $partial = $this->actingAs($this->reader)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => implode(',', $only),
                'X-Inertia-Version' => $version,
            ])
            ->get($nextHref)
            ->assertOk()
            ->assertHeader('X-Inertia', 'true');

        $props = $partial->json('props');

        $actualKeys = array_keys($props);
        sort($actualKeys);
        // ⚠️ `overdue` NAMED IN `$only` BUT NOT NECESSARILY BUILT — this
        // reader has never asked Arrange for it, so — the identical "not
        // chosen" answer {@see MineWire::calendarProps()}'s own
        // `array_key_exists` guard gives — the response never carries the
        // key at all, whichever window is asked for. Narrowed against the
        // FIRST page's own response, which the same reader's same (grid,
        // no-Arrange-overdue) window makes an honest stand-in for October's.
        $expectedKeys = array_values(array_unique([
            ...array_intersect($only, array_keys($wire)),
            'errors',
            // The shared `mineFlags` is an always-prop: the row menu's pins and holds stay fresh on a partial reload.
            'mineFlags',
        ]));
        sort($expectedKeys);

        $this->assertSame(
            $expectedKeys,
            $actualKeys,
            "a page fetch must carry exactly its own only: list plus the always-sent `errors` and `mineFlags` — "
            . 'got ' . implode(', ', $actualKeys)
        );

        // ⚠️ BOTH ACTUALLY COMPUTED, NOT MERELY PRESENT AS A STALE KEY —
        // `calendarChrome`'s own window must be OCTOBER now, and
        // `truncatedNote` must be the real sentence (or null), never a prop
        // Inertia silently skipped resolving.
        $this->assertArrayHasKey('calendarChrome', $props);
        $this->assertArrayHasKey('truncatedNote', $props);
        $this->assertStringStartsWith(
            'October',
            (string) ($props['calendarChrome']['nav']['label'] ?? ''),
            'calendarChrome was not recomputed against the partial request\'s own (October) window.'
        );
        $this->assertStringStartsWith(
            '2026-10',
            (string) ($props['calendar']['anchor'] ?? ''),
            "the partial request's own window did not move to October — {$nextHref} was not honoured."
        );
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function reactCalendarClockModes(): array
    {
        return [
            'day' => ['cal=day&day=2026-09-10'],
            'days' => ['cal=days&day=2026-09-10&span=3'],
            // The Agenda list omits the same four: it reads `scheduleByDate`.
            'schedule' => ['cal=schedule&month=2026-09'],
        ];
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function reactCalendarGridModes(): array
    {
        return [
            'month' => ['cal=month&month=2026-09'],
            'week' => ['cal=week&week=2026-09-07'],
            'year' => ['cal=year&year=2026'],
        ];
    }

    // ─────────────────────────────────────────────────────────────────────
    // The Agenda list (`cal=schedule`) — dev-docs/2026-09-29-calendar-agenda-list.md.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * One reader's September: a task, a bar across two months, a time block
     * and a Google event — each on the day the list should draw it.
     */
    private function seedAgendaMonth(): void
    {
        $this->seedTask(null, 'Plain task', ['due_date' => '2026-09-03']);
        $this->seedTask(null, 'Long job', ['start_date' => '2026-08-28', 'due_date' => '2026-09-05']);

        DB::table('time_blocks')->insert([
            'user_id' => (int) $this->reader->id,
            'title' => 'Focus block',
            'block_date' => '2026-09-12',
            'start_time' => '09:00',
            'duration_minutes' => 45,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $account = (int) DB::table('google_accounts')->insertGetId([
            'user_id' => (int) $this->reader->id,
            'account_email' => 'mine.react.reader@example.test',
            'refresh_token' => 'refresh',
            'scope' => '',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $calendar = (int) DB::table('google_calendars')->insertGetId([
            'account_id' => $account,
            'google_calendar_id' => 'primary',
            'summary' => 'Primary',
            'is_primary' => true,
            'is_shown' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('google_events')->insert([
            'account_id' => $account,
            'calendar_id' => $calendar,
            'google_event_id' => 'evt-1',
            'title' => 'Board meeting',
            'start_date' => '2026-09-20',
            'end_date' => '2026-09-20',
            'all_day' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Plan §10 new 3. `?cal=schedule` answers `App/Mine` (not 404), with
     * `scheduleByDate` and none of the grid's four; a bar that began before
     * the month is listed once, on the 1st; blocks and Google land on their day.
     */
    public function test_the_agenda_list_answers_inertia_with_its_own_map_and_no_grid(): void
    {
        $this->seedAgendaMonth();

        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&cal=schedule&month=2026-09');
        $response->assertOk();
        $response->assertInertia(fn (AssertableInertia $page) => $page->component('App/Mine', false));

        $props = $response->inertiaProps();

        foreach (MineWire::GRID_ONLY_KEYS as $key) {
            $this->assertArrayNotHasKey($key, $props, "the list must not ship `{$key}`.");
        }

        $this->assertArrayHasKey('scheduleByDate', $props);
        $days = $props['scheduleByDate'];

        $titles = static fn (string $day): array => array_map(static fn (array $chip) => $chip['title'], $days[$day] ?? []);

        $this->assertSame(['Long job'], $titles('2026-09-01'), 'a bar begun in August is listed once, on the 1st.');
        $this->assertArrayNotHasKey('2026-09-05', $days, 'and not again on the day it ends.');
        $this->assertSame(['Plain task'], $titles('2026-09-03'));
        $this->assertSame(['Focus block'], $titles('2026-09-12'), 'a time block lands on its day.');
        $this->assertSame(['Board meeting'], $titles('2026-09-20'), 'a Google event lands on its day.');
        $this->assertArrayNotHasKey('2026-09-02', $days, 'a day with nothing is not sent.');
        $this->assertTrue($props['calendarChrome']['details']['modes'][5]['current']);
        $this->assertSame(['empty', 'quiet', 'allDay'], array_keys($props['calendarChrome']['scheduleWords']));
        $this->assertNull($props['calendarChrome']['nav']['hint']);
        $this->assertTrue((bool) $props['timeBlocks'], 'the list draws blocks, so the flag widens.');
    }

    public function test_the_other_five_modes_carry_no_schedule_map(): void
    {
        $this->assertSame(
            [],
            array_filter(
                array_map(
                    fn (string $query) => array_key_exists('scheduleByDate', $this->actingAs($this->reader)->get('/mine?view=calendar&' . $query)->inertiaProps()) ? $query : null,
                    ['cal=year&year=2026', 'cal=month&month=2026-09', 'cal=week&week=2026-09-07', 'cal=days&day=2026-09-10&span=3', 'cal=day&day=2026-09-10']
                )
            )
        );
    }

    /**
     * A chip the seat ceiling unseats leaves no EMPTY day behind: the list
     * would draw a date heading over nothing. (`DayAgenda::recount()`'s twin.)
     */
    public function test_an_unseated_chip_leaves_no_empty_day_in_the_agenda_list(): void
    {
        for ($i = 0; $i < MineWire::PAGE_SIZE; $i++) {
            $this->seedTask(null, 'Crowd ' . $i, ['due_date' => '2026-09-02']);
        }
        // The 259th in the reader's order: it gets no seat.
        $this->seedTask(null, 'Unseated', ['due_date' => '2026-09-28']);
        app(TaskAccessService::class)->flush();

        $days = $this->actingAs($this->reader)
            ->get('/mine?view=calendar&cal=schedule&month=2026-09')
            ->assertOk()
            ->inertiaProps()['scheduleByDate'];

        $this->assertSame(['2026-09-02'], array_keys($days));
        $this->assertCount(MineWire::PAGE_SIZE, $days['2026-09-02']);
    }

    /** A space's list is its own tasks alone: no Google, no blocks. */
    public function test_the_agenda_list_on_a_space_is_tasks_only(): void
    {
        $this->seedAgendaMonth();

        $me = (int) $this->reader->id;
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Agenda space',
            'visibility' => \App\Models\Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $me,
            'created_by' => $me,
            'updated_by' => $me,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $spaceId,
            'user_id' => $me,
            'role' => \App\Models\SpaceMember::ROLE_OWNER,
            'created_by' => $me,
            'created_at' => now(),
        ]);
        $taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $spaceId,
            'title' => 'Space task',
            'created_by' => $me,
            'due_date' => '2026-09-09',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $spaceId,
            'rank' => 'a00001',
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $me,
        ]);
        app(TaskAccessService::class)->flush();

        $response = $this->actingAs($this->reader)->get('/spaces/' . $spaceId . '?view=calendar&cal=schedule&month=2026-09');
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertArrayHasKey('scheduleByDate', $props);
        $titles = array_merge(...array_values(array_map(
            static fn (array $chips) => array_map(static fn (array $chip) => $chip['title'], $chips),
            $props['scheduleByDate']
        )));
        sort($titles);

        $this->assertSame(['Space task'], $titles, 'the reader\'s own blocks, Google and personal tasks do not follow them onto a board.');
        foreach (MineWire::GRID_ONLY_KEYS as $key) {
            $this->assertArrayNotHasKey($key, $props);
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // FIX ROUND, server review finding 11 — the inverted test was weaker
    // than it looked.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ `reactCalendarModes()`'s own shared provider proves the KEY exists
     * on every window with `hasAll()`, which is `array_key_exists` — so a
     * day response shipping `agenda: null` would have passed it exactly as
     * happily as a populated one, and nothing anywhere pinned
     * `agenda !== null` on a real `cal=day` request.
     * `MineWirePropsContractTest` already covers the block-chip SHAPE; this
     * is the populated-ness that test does not reach, because its own
     * fixture never seeds a due-dated task on the specific day it queries.
     */
    public function test_the_day_window_ships_a_populated_agenda_with_the_flag_on(): void
    {
        $taskId = $this->seedTask(null, 'Agenda day fixture task', ['due_date' => '2026-09-10']);
        app(TaskAccessService::class)->flush();

        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&cal=day&day=2026-09-10');
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertArrayHasKey('agenda', $props);
        $this->assertNotNull($props['agenda'], 'cal=day must ship a real agenda object, not null.');

        $this->assertArrayHasKey('daysAgenda', $props);
        $this->assertNull($props['daysAgenda'], 'a single day carries no daysAgenda.');

        $ids = array_map(
            static fn (array $chip): int => (int) $chip['id'],
            $props['agenda']['allDay'] ?? []
        );

        $this->assertContains(
            $taskId,
            $ids,
            "the seeded due-dated task must actually be one of the agenda's own all-day chips — a non-null "
            . 'shell with nothing in it would pass every assertion above and still be the bug this test '
            . 'exists to catch.'
        );
    }

    /**
     * {@see self::test_the_day_window_ships_a_populated_agenda_with_the_flag_on()}'s
     * own twin, one window over — `daysAgenda` rather than `agenda`, and a
     * dated column inside it rather than the day's own `allDay` band.
     */
    public function test_the_days_window_ships_a_populated_days_agenda_with_the_flag_on(): void
    {
        $taskId = $this->seedTask(null, 'Agenda days fixture task', ['due_date' => '2026-09-10']);
        app(TaskAccessService::class)->flush();

        $response = $this->actingAs($this->reader)->get('/mine?view=calendar&cal=days&day=2026-09-10&span=3');
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertArrayHasKey('agenda', $props);
        $this->assertNull($props['agenda'], 'a multi-day window carries no single-day agenda.');

        $this->assertArrayHasKey('daysAgenda', $props);
        $this->assertNotNull($props['daysAgenda'], 'cal=days must ship a real daysAgenda object, not null.');

        $column = null;

        foreach ($props['daysAgenda']['days'] ?? [] as $day) {
            if (($day['key'] ?? null) === '2026-09-10') {
                $column = $day;
                break;
            }
        }

        $this->assertNotNull($column, 'the days agenda must carry a column for 2026-09-10.');

        $ids = array_map(static fn (array $chip): int => (int) $chip['id'], $column['allDay'] ?? []);

        $this->assertContains(
            $taskId,
            $ids,
            "the seeded due-dated task must actually be one of 2026-09-10's own all-day chips."
        );
    }

    /**
     * ⚠️ AND A BARE `?view=calendar`, WITH NO STORED PREFERENCE, RESOLVES TO
     * MONTH — {@see \App\Services\CalendarPreference::FALLBACK_MODE} — so
     * this fixture's fresh reader (no `calendar_preferences` row at all) now
     * gets Inertia on the bare URL too, the same "the bare URL resolves
     * through the stored answer" rule
     * {@see self::test_the_bare_url_answers_inertia_when_the_stored_preference_is_list_and_the_flag_is_on()}
     * already proves for `list`. This test used to assert Blade for exactly
     * this URL — the old assertion the "still Blade" tests above replace.
     */
    public function test_the_bare_calendar_view_answers_inertia_when_the_flag_is_on(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=calendar');
        $response->assertOk();

        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
    }

    // ⚠️ REMOVED, NOT WEAKENED — this used to be
    // `test_the_calendar_view_answers_blade_with_the_flag_off()`, proving
    // that `?view=calendar&cal=month` still answered Blade with the flag off
    // (the default). The flag and the Blade page are both deleted; inverting
    // it to assert Inertia would just re-run the `month` case of
    // `reactCalendarModes()` already covered by
    // `test_the_calendar_view_answers_inertia_with_the_expected_keys_with_the_flag_on()`
    // above, with a far thinner assertion.

    // ─────────────────────────────────────────────────────────────────────
    // The timeline — stage 5, the last view to flip.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ INVERTS ITS OWN EARLIER ASSERTION, for the third and last time —
     * {@see self::test_the_board_view_answers_inertia_with_the_expected_keys_with_the_flag_on()}'s
     * docblock explains the pattern. This test was
     * `test_the_timeline_view_still_answers_blade_with_the_flag_on` until
     * `TimelineHost.tsx` existed to answer the view; keeping the old
     * assertion would be pinning the very gate stage 5 exists to open.
     *
     * With all four views flipped, `rendersReact()`'s allow-list now names
     * every value of {@see \App\Services\ViewPreference::VIEWS} that reaches
     * it — and it still must NOT be collapsed into `VIEWS` itself. A view
     * added later would light up the moment it was named, with no component
     * built for it, which is a 500 rather than a degraded page.
     */
    public function test_the_timeline_view_answers_inertia_with_the_flag_on(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=timeline');

        $response->assertOk();
        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
        $this->assertSame('timeline', $response->inertiaProps()['view'] ?? null);
    }

    public function test_the_matrix_view_answers_inertia_with_the_open_plate_and_its_own_tab(): void
    {
        $open = $this->seedTask(null, 'Open one');
        $done = $this->seedTask(null, 'Done one', ['completed_at' => now()]);

        $response = $this->actingAs($this->reader)->get('/mine?view=matrix');

        $response->assertOk();
        $props = $response->inertiaProps();
        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
        $this->assertSame('matrix', $props['view'] ?? null);

        $ids = array_map(static fn (array $row): int => (int) $row['id'], $props['tasks']);
        $this->assertContains($open, $ids);
        $this->assertNotContains($done, $ids, 'a finished task is not triaged');
        $this->assertNull($props['cursor']);
        $this->assertArrayNotHasKey('listGroups', $props);

        $tabs = array_column($props['tabs']['items'], null, 'key');
        $keys = array_keys($tabs);
        $this->assertSame('matrix', $keys[array_search('timeline', $keys, true) + 1]);
        $this->assertTrue($tabs['matrix']['current']);
        $this->assertSame('/mine?view=matrix', $tabs['matrix']['href']);
        // Hiding finished work is the matrix's own, not a filter the reader set: none to clear.
        $this->assertFalse($props['filters']['hideDone'] ?? null);
    }

    public function test_the_other_views_do_not_mark_the_matrix_tab_current(): void
    {
        $tabs = array_column($this->actingAs($this->reader)->get('/mine?view=list')->inertiaProps()['tabs']['items'], null, 'key');

        $this->assertFalse($tabs['matrix']['current']);
        $this->assertTrue($tabs['list']['current']);
    }

    // ⚠️ REMOVED, NOT WEAKENED — this used to be
    // `test_the_timeline_view_answers_blade_with_the_flag_off()`, over the
    // same `/mine?view=timeline` URL `test_the_timeline_view_answers_inertia_with_the_flag_on()`
    // above already covers; the flag and the Blade page are both deleted, so
    // inverting it would only duplicate that test with a thinner assertion.

    // ─────────────────────────────────────────────────────────────────────
    // notes/files: unchanged — they return before $props exists.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ `?view=files` RETURNS BEFORE `$view` IS EVEN RESOLVED — that branch
     * sits above `$rendersReact` in `mine()`, so the flag cannot reach it.
     * Proven rather than assumed: it must still answer from Files' OWN
     * controller's component, never `App/Mine`.
     *
     * ⚠️ `?view=notes` NO LONGER HANDS OFF TO ANOTHER CONTROLLER'S
     * COMPONENT — it REDIRECTS to `/notes`, the one screen for a note now.
     * See {@see \App\Http\Controllers\MyTasksController::mine()}.
     */
    public function test_the_notes_view_redirects_to_notes(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=notes');

        $response->assertRedirect('/notes');
    }

    public function test_the_files_view_still_hands_off_to_its_own_controller_with_the_flag_on(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=files');
        $response->assertOk();

        $this->assertNotSame('App/Mine', $response->inertiaPage()['component']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // The bare URL, resolved through a stored preference.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE BARE URL RESOLVES THROUGH {@see ViewPreference}, exactly like an
     * explicit `?view=list` once it has. A reader who last worked in the
     * list reaches Inertia on a bare `/mine` too, because `mine()`'s own
     * `$view` is built from `ViewPreference::requested() ?? $storedView` —
     * the SAME variable `rendersReact()` reads either way.
     */
    public function test_the_bare_url_answers_inertia_when_the_stored_preference_is_list_and_the_flag_is_on(): void
    {
        app(ViewPreference::class)->remember((int) $this->reader->id, $this->personalSpaceId, 'list');

        $response = $this->actingAs($this->reader)->get('/mine');
        $response->assertOk();

        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // subtreeHeights.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `openSubtaskCounts` — the CHILD row's own tick
     * (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md).
     * `?done=hide` would hide the done grandchild from `nestedSubtaskCounts`
     * above; the tick's own decision is "UNFILTERED", so this asserts the
     * count survives that filter untouched and only the still-open
     * grandchild is counted — never the done one, never a trashed one.
     */
    public function test_open_subtask_counts_are_unfiltered_and_exclude_done_and_trashed(): void
    {
        $parentId = $this->seedTask(null, 'Parent');
        $childId = $this->seedTask($parentId, 'Child with open grandchildren');
        $this->seedTask($childId, 'Open grandchild');
        $this->seedTask($childId, 'Done grandchild', ['completed_at' => now()]);
        $this->seedTask($childId, 'Trashed grandchild', ['deleted_at' => now()]);
        app(TaskAccessService::class)->flush();

        $props = $this->actingAs($this->reader)->get('/mine?view=list&done=hide')->assertOk()->inertiaProps();

        $this->assertSame(
            1,
            $props['openSubtaskCounts'][$childId] ?? null,
            'the child\'s open-grandchild count must survive ?done=hide untouched and must not count the '
            . 'done or trashed grandchild.'
        );
    }

    public function test_open_subtask_counts_omit_a_child_with_no_open_grandchildren(): void
    {
        $parentId = $this->seedTask(null, 'Parent');
        $childId = $this->seedTask($parentId, 'Child with only done grandchildren');
        $this->seedTask($childId, 'Done grandchild', ['completed_at' => now()]);
        app(TaskAccessService::class)->flush();

        $props = $this->actingAs($this->reader)->get('/mine?view=list')->assertOk()->inertiaProps();

        $this->assertArrayNotHasKey($childId, $props['openSubtaskCounts']);
    }

    public function test_nested_counts_include_filtered_grandchildren_without_shipping_their_rows(): void
    {
        $parentId = $this->seedTask(null, 'Parent');
        $childId = $this->seedTask($parentId, 'Child with children');
        $leafId = $this->seedTask($parentId, 'Leaf');
        $openId = $this->seedTask($childId, 'Open grandchild');
        $this->seedTask($childId, 'Done grandchild', ['completed_at' => now()]);
        app(TaskAccessService::class)->flush();

        $props = $this->actingAs($this->reader)->get('/mine?view=list&done=show')->assertOk()->inertiaProps();
        $this->assertSame(['done' => 1, 'total' => 2], $props['nestedSubtaskCounts'][$childId]);
        $this->assertArrayNotHasKey($leafId, $props['nestedSubtaskCounts']);
        $this->assertArrayNotHasKey($openId, $props['subtasks']);
        $this->assertArrayNotHasKey($childId, $props['subtasksByParent']);

        $filtered = $this->get('/mine?view=list&done=hide')->assertOk()->inertiaProps();
        $this->assertSame(['done' => 0, 'total' => 1], $filtered['nestedSubtaskCounts'][$childId]);
    }

    /**
     * ⚠️ THE POINT OF THE WHOLE KEY. {@see \App\Services\MineWire::subtaskStructures()}
     * drops any `allSubtasksByParent` entry whose PARENT id is not one of
     * this response's kept TOP-LEVEL ids (`MineWire.php`'s own
     * `if (!isset($keptParentIds[(int) $parentId])) continue;`, read before
     * writing this test) — so a grandchild's own children never reach
     * `allSubtasksByParent` on the wire at any depth past one. A client
     * deriving depth from what IS shipped would see the parent's one direct
     * child and nothing below it: height 1 for a branch that is really 3.
     * This seeds that exact chain and asserts the SERVER'S number, which a
     * client walk of the shipped `allSubtasksByParent` could not have
     * produced — proven by the second assertion below, not just claimed.
     */
    public function test_subtree_heights_states_the_true_depth_the_shipped_tree_cannot_express(): void
    {
        $parentId = $this->seedTask(null, 'Parent with a deep branch');
        $childId = $this->seedTask($parentId, 'Child');
        $grandchildId = $this->seedTask($childId, 'Grandchild');
        $this->seedTask($grandchildId, 'Great-grandchild');

        // A sibling top-level task with no children — the "absent from the
        // map" half of the same brief, checked against the SAME response.
        $childlessId = $this->seedTask(null, 'No children at all');

        app(TaskAccessService::class)->flush();

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertSame(
            3,
            $props['subtreeHeights'][$parentId] ?? null,
            'the top-level parent\'s height disagrees with the true, 3-level chain the fixture seeded — '
            . 'parent -> child -> grandchild -> great-grandchild.'
        );

        // The child is itself two levels above the leaf (child -> grandchild
        // -> great-grandchild), and it DOES reach the wire — it is the one
        // descendant self::subtaskStructures() ships, because its PARENT
        // (the top-level task) is kept. Its own height still has to be
        // right, over the same raw tree.
        $this->assertSame(
            2,
            $props['subtreeHeights'][$childId] ?? null,
            'the child\'s own height disagrees with its 2-level branch — child -> grandchild -> '
            . 'great-grandchild.'
        );

        // ⚠️ THE PROOF, NOT JUST THE CLAIM. If allSubtasksByParent carried a
        // second level, a client COULD have derived the parent's height from
        // the shipped dictionary alone, and the assertion above would not be
        // testing what this key exists for. It does not.
        $this->assertArrayNotHasKey(
            $childId,
            $props['allSubtasksByParent'],
            'allSubtasksByParent shipped a second level after all — the premise this test exists to prove '
            . '("the client cannot derive the height from what shipped") no longer holds, and both this '
            . 'test and MineWire::subtreeHeightsFor()\'s own docblock need revisiting together.'
        );

        $this->assertArrayNotHasKey(
            $grandchildId,
            $props['subtreeHeights'],
            'the grandchild itself never reaches the wire (only the parent and its direct child do), so '
            . 'it must not have a subtreeHeights entry either.'
        );

        $this->assertArrayNotHasKey(
            $childlessId,
            $props['subtreeHeights'],
            'a task with no children at all got a subtreeHeights entry — the map is supposed to be sparse, '
            . 'zero-height rows omitted.'
        );
    }

    /**
     * ⚠️ OVER THE UNFILTERED TREE — list.blade.php:303-309's own comment: a
     * branch narrowed by "hide completed" is genuinely shorter in the
     * FILTERED `subtasksByParent`, and a height read off that would light
     * the indent button on a row whose real branch is still just as deep,
     * which the server would then refuse with a 422. Marks the deepest task
     * done and hides completed work with `?done=hide`; the height must not
     * move.
     */
    public function test_subtree_heights_does_not_shrink_when_a_filter_hides_a_descendant(): void
    {
        $parentId = $this->seedTask(null, 'Parent with a branch a filter narrows');
        $childId = $this->seedTask($parentId, 'Child');
        $grandchildId = $this->seedTask($childId, 'Grandchild');
        $this->seedTask($grandchildId, 'Great-grandchild, marked done', ['completed_at' => now()]);

        app(TaskAccessService::class)->flush();

        $unfiltered = $this->actingAs($this->reader)->get('/mine?view=list');
        $unfiltered->assertOk();
        $baseline = $unfiltered->inertiaProps('subtreeHeights')[$parentId] ?? null;

        $this->assertSame(3, $baseline, 'the unfiltered baseline disagrees with the 3-level chain seeded.');

        $filtered = $this->actingAs($this->reader)->get('/mine?view=list&done=hide');
        $filtered->assertOk();
        $filteredHeight = $filtered->inertiaProps('subtreeHeights')[$parentId] ?? null;

        $this->assertSame(
            $baseline,
            $filteredHeight,
            'hiding the completed great-grandchild with ?done=hide shrank subtreeHeights from '
            . "{$baseline} to " . var_export($filteredHeight, true) . ' — it must read the UNFILTERED '
            . 'allSubtasksByParent tree, never the filtered subtasksByParent one.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // maxDepth.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE CLIENT-SIDE DEFECT THIS PROP CLOSES. `rowDrag.ts`'s own
     * `maxDepth()` used to read `window.TASKS_MAX_DEPTH`, a bare global
     * `my-tasks.blade.php:628-631` wrote unconditionally — deleted, writer
     * and all, when round 5 (`b2aced05`) removed that Blade file. Nothing
     * has stated the real limit to the browser since, so a reader's own
     * client-side refusal of an over-deep nest never fired; only the
     * server's 422 still catches it (`TaskTree::MAX_DEPTH` itself never
     * moved). This asserts `MineWire::listProps()` now ships the SAME
     * constant the server nest guard enforces
     * (`TaskService.php:3730`/`TaskRuleViolation.php:35`), read from the
     * class rather than hand-typed, so the two can never drift without this
     * test noticing.
     */
    public function test_the_list_view_states_the_real_nesting_maximum(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $this->assertSame(TaskTree::MAX_DEPTH, $response->inertiaProps('maxDepth'));
    }

    /** `board` has no nest gesture at all (`cardDrag.ts`'s own top docblock) — `maxDepth` is list-only, like `subtreeHeights` beside it. */
    public function test_the_board_view_does_not_carry_max_depth(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=board');
        $response->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Mine', false)
            ->missing('maxDepth')
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Helpers.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `MineWire::PROPS_BY_VIEW['list']` + `MineWire::COMMON_KEYS` +
     * `MineWire::REPLACED_KEYS`, read from the class rather than retyped —
     * `MineWirePropsContractTest.php`'s own rule for the same class of bug
     * (one side's word for the same thing, free to drift from the other).
     *
     * ⚠️ `COMMON_KEYS` IS `private const` — not `MineWire::COMMON_KEYS` from
     * here, which PHP refuses outside the class. Read through
     * {@see ReflectionClass::getConstant()} instead, which returns a
     * constant's VALUE regardless of its declared visibility; PHP has never
     * gated that particular read the way it gates a direct reference.
     *
     * ⚠️ A SUBSET CHECK (`hasAll`), NOT AN EXACT KEY-SET EQUALITY. A real
     * response's own `commonProps()` adds two keys neither constant names —
     * `space` (computed, never listed in `COMMON_KEYS` itself — read the
     * method: `$payload['space'] = ...` sits OUTSIDE the `COMMON_KEYS`
     * loop) and `fetchMoreOnly` (built from `self::fetchMoreOnly()`,
     * likewise absent from all three constants). An exact-equality
     * assertion here would fail for a reason that has nothing to do with
     * this stage's own change.
     * `tests/Tasks/MineWirePropsContractTest.php` already owns the
     * exact-equality question, against `resources/js/web/app/mine/props.ts`;
     * this test's job is narrower — prove the controller wiring actually
     * reaches `MineWire::forView()` and ships what stage 1 promised.
     *
     * @return string[]
     */
    private function expectedListKeys(): array
    {
        $common = (new ReflectionClass(MineWire::class))->getConstant('COMMON_KEYS');

        return array_values(array_unique(array_merge(
            MineWire::PROPS_BY_VIEW['list'],
            $common,
            MineWire::REPLACED_KEYS
        )));
    }

    /**
     * `MineWire::PROPS_BY_VIEW['board']` + `MineWire::COMMON_KEYS` +
     * `MineWire::REPLACED_KEYS` — {@see self::expectedListKeys()}'s own
     * technique — PLUS the nine keys {@see \App\Services\Mine\MineScreen::chrome()}
     * merges onto every response regardless of view.
     *
     * ⚠️ THE NINE CHROME KEYS ARE A LITERAL LIST, NOT READ OFF A CONSTANT —
     * unlike the three wire constants above, `MineScreen::chrome()` has no
     * `PROPS_BY_VIEW`-shaped catalogue of its own key names to reflect
     * (`tests/Tasks/MineChromeContractTest.php`'s own
     * `test_the_chrome_payload_carries_all_seven_[now nine]_keys_mine_screen_promises()`
     * names them the identical way, for the identical reason). Stated once,
     * here, rather than trusted to stay in sync by memory alone: a ninth key
     * this method forgets would leave `?view=board`'s own contract test
     * blind to it going missing, which is precisely the class of gap §6
     * stage 1's browser-QA finding 18 was.
     *
     * ⚠️ UNLIKE `expectedListKeys()`, THIS ONE NAMES THE CHROME KEYS —
     * the contract this stage's own brief sets is narrower for `list`
     * (`expectedListKeys()`'s own docblock: "this test's job is narrower —
     * prove the controller wiring actually reaches `MineWire::forView()`")
     * and wider for `board`: `?view=board` is where `columns` becomes `[]`
     * and `boardChrome` becomes non-null for the first time, both of them
     * `MineScreen::chrome()`'s own output, so the one test that exists to
     * prove the board's wiring is complete has to reach past `MineWire`
     * into the chrome merge too, or it would pass on a response missing
     * `boardChrome` entirely.
     *
     * @return string[]
     */
    private function expectedBoardKeys(): array
    {
        $common = (new ReflectionClass(MineWire::class))->getConstant('COMMON_KEYS');

        // ⚠️ `calendarChrome` ADDED STAGE 4a, keeping this the FULL ten —
        // {@see MineChromeContractTest} is the canonical completeness check,
        // but this literal list claims to name "the nine [now ten] chrome
        // keys the list already gets" and a stale nine here is exactly the
        // silent-drift class of gap this whole file exists to refuse.
        $chrome = [
            'mast', 'tabs', 'notices', 'columns', 'emptyText', 'truncatedNote',
            'lensNote', 'schedule', 'boardChrome', 'calendarChrome',
        ];

        return array_values(array_unique(array_merge(
            MineWire::PROPS_BY_VIEW['board'],
            $common,
            MineWire::REPLACED_KEYS,
            $chrome
        )));
    }

    /**
     * `MineWire::PROPS_BY_VIEW['calendar']` + `MineWire::COMMON_KEYS` +
     * `MineWire::REPLACED_KEYS` + the ten chrome keys —
     * {@see self::expectedBoardKeys()}'s own technique, one stage on:
     * `?view=calendar` is where `columns` becomes `[]` (for the SECOND
     * reason, alongside the board's own) and `calendarChrome` becomes
     * non-null for the first time.
     *
     * @param bool $omitsGrid ⚠️ FIX ROUND, server review finding 8 —
     *        `byDate`/`spanRows`/`spanChips`/`barChips` are OMITTED from a
     *        real `day`/`days` response now (`MineWire::calendarProps()`),
     *        so `hasAll()` must not be asked to find them there. `false`
     *        keeps every pre-existing caller's behaviour (the full set,
     *        unions of a real month/week/year response) exactly as it was.
     * @return string[]
     */
    private function expectedCalendarKeys(bool $omitsGrid = false, bool $isSchedule = false): array
    {
        $common = (new ReflectionClass(MineWire::class))->getConstant('COMMON_KEYS');

        $chrome = [
            'mast', 'tabs', 'notices', 'columns', 'emptyText', 'truncatedNote',
            'lensNote', 'schedule', 'boardChrome', 'calendarChrome',
        ];

        // ⚠️ OFF THE CONSTANT, NOT BY HAND — fix review R4/R5. This used to
        // retype the four, which meant a FIFTH key joining
        // `MineWire::GRID_ONLY_KEYS` would have left this helper asking a
        // clock response for a key it correctly no longer sends, and the
        // failure would have read as a server bug rather than as a stale
        // test. One list, one place.
        $props = $omitsGrid
            ? array_diff(MineWire::PROPS_BY_VIEW['calendar'], MineWire::GRID_ONLY_KEYS, self::ARRANGE_OPTIONAL_KEYS)
            : array_diff(MineWire::PROPS_BY_VIEW['calendar'], self::ARRANGE_OPTIONAL_KEYS);

        // Built by the Agenda list alone.
        if (!$isSchedule) {
            $props = array_diff($props, ['scheduleByDate']);
        }

        return array_values(array_unique(array_merge(
            $props,
            $common,
            MineWire::REPLACED_KEYS,
            $chrome
        )));
    }

    /**
     * A single task on the reader's own personal board, with both the
     * `tasks` row and the `space_links` row a real board task carries —
     * `tests/Tasks/MyTasksScaleTest.php`'s own
     * `test_a_kept_parents_subtree_ships_with_its_rows_on_the_first_paint()`
     * uses exactly this shape for the same reason: `MyTaskQuery::tasks()`'s
     * top-level query and `descendantsOf()`'s walk both read real board
     * rows, not a bare `tasks` insert.
     *
     * ⚠️ ONLY A TOP-LEVEL TASK (`$parentId === null`) IS ASSIGNED TO THE
     * READER BY DEFAULT. A descendant reaches the page through
     * `descendantsOf()`'s `parent_task_id` walk, not through
     * `assigned_to` — matching the reference fixture, which never sets it
     * on a child either.
     *
     * @param int|null $parentId
     * @param string $title
     * @param array<string, mixed> $attrs Overrides/additions merged over the
     *        defaults below — e.g. `['completed_at' => now()]`.
     * @return int The new task's id.
     */
    private function seedTask(?int $parentId, string $title, array $attrs = []): int
    {
        $this->rank++;

        $id = (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $this->personalSpaceId,
            'title' => $title,
            'parent_task_id' => $parentId,
            'created_by' => (int) $this->reader->id,
            'assigned_to' => $parentId === null ? (int) $this->reader->id : null,
            'created_at' => now(),
            'updated_at' => now(),
        ], $attrs));

        DB::table('space_links')->insert([
            'task_id' => $id,
            'space_id' => $this->personalSpaceId,
            'rank' => sprintf('a%05d', $this->rank),
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => (int) $this->reader->id,
        ]);

        return $id;
    }
}
