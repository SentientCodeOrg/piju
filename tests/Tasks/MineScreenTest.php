<?php

namespace Tests\Tasks;

use App\Models\FieldDefinition;
use App\Models\Task;
use App\Models\User;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use App\Services\ColumnPreference;
use App\Services\Mine\MineScreen;
use App\Services\MineWire;
use App\Services\MyTaskQuery;
use App\Services\MyTaskWindow;
use App\Services\SpaceFilters;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskGrouping;
use App\Services\TaskSavedViewService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * `App\Services\Mine\MineScreen` — `/mine`'s own page chrome, built for
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1's second PHP batch.
 *
 * ⚠️ MOST OF THIS FILE GOES THROUGH THE REAL `GET /mine?view=list` REQUEST,
 * FLAG ON — `MineScreen::chrome()` reads `MineWire::forView()`'s own return,
 * and the cheapest way to get one that is genuinely shaped like production is
 * to let `MyTasksController::mine()` build it. `tests/Tasks/MineWirePropsContractTest.php`
 * proves the wire itself separately; this file is about the SIX keys layered
 * on top of it.
 *
 * ⚠️ TWO TESTS CALL `MineScreen` DIRECTLY INSTEAD (see {@see self::payloadFor()}).
 * `MineScreen::chrome()` is only ever reached from the controller when
 * `config('tasks.react_mine')` is already on ({@see \App\Http\Controllers\MyTasksController::rendersReact()}'s
 * own gate) — so there is no HTTP request through which "the flag is off" or
 * "the caller cannot edit the module" can be observed on THIS class's own
 * output; both are still real branches inside it, and both are proven by
 * calling `chrome()` outside the controller, the same way
 * `MineWirePropsContractTest.php` calls `MineWire::forView()` outside it.
 *
 * ⚠️ THE FIXTURE IS TWO WORKSPACES, THROUGH {@see TenantProvisioner} — not
 * `MyTasksPageTest.php`'s own `admin()`+single-tenant shape, which has no way
 * to put one reader in more than one workspace at all. The column-plan test
 * below needs exactly that (for the `workspace` column to exist), and this
 * page's two other stage-1 sibling files
 * ({@see \Tests\Tasks\MineWirePropsContractTest}, {@see \Tests\Tasks\MinePageReactTest})
 * already use this shape for the same reason — followed here rather than
 * built a third way.
 */
final class MineScreenTest extends TestCase
{
    private User $reader;

    private int $workspaceA = 0;

    private int $workspaceB = 0;

    private int $personalSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ Otherwise the first /mine hit below seeds a demo board of its
        // own tasks, which would widen every count and every column
        // assertion with rows this test never asked for — the same reason
        // MinePageReactTest.php and MineWirePropsContractTest.php both
        // disable it.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'mine_screen_reader',
            'email' => 'mine.screen.reader@example.test',
            'full_name' => 'Mine Screen Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->workspaceA = $provisioner->workspace('Mine Screen Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('Mine Screen Org B', ownerId: $readerId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // mast
    // ─────────────────────────────────────────────────────────────────────

    public function test_quick_add_is_offered_to_a_reader_who_can_edit_the_module(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $quickAdd = $response->inertiaProps('mast')['quickAdd'];

        $this->assertNotNull($quickAdd, 'a reader who owns a personal space can edit the module and should be offered quick add.');
        $this->assertSame('fas fa-circle-plus', $quickAdd['add']['glyph']);
        $this->assertSame(__('app.add_task'), $quickAdd['add']['label']);
    }

    /**
     * ⚠️ NOT AN HTTP REQUEST — see the class docblock. `/mine` needs
     * `canEditApp()` just to resolve a personal space
     * ({@see TaskSpaceService::personalFor()} throws without it), so there is
     * no route through which somebody who fails that gate reaches this
     * class's output at all. `SpaceMast::quickAdd()`'s own `false` branch is
     * still real code and still worth proving.
     */
    public function test_quick_add_is_withheld_when_the_caller_cannot_edit_the_module(): void
    {
        $payload = $this->payloadFor($this->reader);

        Auth::logout();

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $this->assertNull($chrome['mast']['quickAdd']);
    }

    /**
     * ⛔ `/mine`'s HALF OF THE DISCRIMINATOR. One `mast` prop now carries two
     * different bundles — this one and {@see \App\Services\SpaceMast::for()}'s
     * board masthead, which {@see MineScreen::chrome()} returns instead when
     * it is handed a board — and the screen has to know which before it reads
     * another key.
     *
     * ⚠️ IT ASSERTS THE ABSENCE OF THE BOARD KEYS TOO, WHICH IS THE HALF THAT
     * MATTERS. A consumer that branched on `'spaceId' in mast` rather than on
     * this word would work today and pick the wrong arm the moment either
     * bundle gains a key; pinning that `/mine` carries none of the board's own
     * identity is what keeps the structural sniff both wrong AND unnecessary.
     */
    public function test_the_mine_masthead_declares_its_own_kind(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $mast = $response->inertiaProps('mast');

        $this->assertSame(
            'mine',
            $mast['kind'] ?? null,
            "`/mine`'s masthead must say which bundle it is — SpaceMast::for() answers 'board' under the same key."
        );

        foreach (['spaceId', 'face', 'audience', 'pin', 'writes', 'back', 'bin', 'workspace'] as $key) {
            $this->assertArrayNotHasKey(
                $key,
                $mast,
                "`/mine` has no board to own `{$key}` — if it ever carries one, `kind` is the only honest way "
                . 'to tell the two mastheads apart and this test is what says so.'
            );
        }
    }

    public function test_settings_href_is_the_dedicated_mine_settings_route(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $settings = $response->inertiaProps('mast')['settings'];

        $this->assertSame(
            route('app.mine.settings'),
            $settings['href'],
            'the masthead gear must open /mine/settings, never the numeric board path — my-tasks.blade.php:36-44.'
        );
        $this->assertSame(__('app.settings'), $settings['label']);
        $this->assertSame('fas fa-gear', $settings['glyph']);
    }

    public function test_the_masthead_title_is_my_tasks_not_the_personal_spaces_own_name(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $this->assertSame(__('app.my_tasks'), $response->inertiaProps('mast')['title']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // tabs
    // ─────────────────────────────────────────────────────────────────────

    public function test_activity_is_never_one_of_the_tabs(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $keys = array_column($response->inertiaProps('tabs')['items'], 'key');

        $this->assertSame(['board', 'list', 'calendar', 'timeline', 'matrix', 'files'], $keys);
    }

    /**
     * ⚠️ `SpaceTabStrip::for()`'s OWN `$current` ARGUMENT, WIRED THROUGH —
     * stage 3's own fix. `MineScreen::tabs()` used to pass the literal
     * `'list'` no matter which view was actually on screen, which lit the
     * List tab while a board — and, before this stage, nothing else — was
     * ever the thing rendered under it. `?view=list` is not exercised here
     * on purpose: {@see self::test_the_masthead_title_is_my_tasks_not_the_personal_spaces_own_name()}
     * and every other test in this file already renders that view without
     * once checking `current`, so a regression on the ORIGINAL, always-`list`
     * behaviour would already be caught by this same class of assertion the
     * day somebody adds it there — this test's own job is the view that
     * COULD NOT have been proven current before stage 3 existed.
     */
    public function test_the_board_tab_is_marked_current_when_rendering_the_board_view(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=board');
        $response->assertOk();

        $tabs = $response->inertiaProps('tabs');

        $this->assertTrue($this->tabItem($tabs, 'board')['current'], 'the board tab must be current while ?view=board is on screen.');

        foreach ($tabs['items'] as $item) {
            if ($item['key'] === 'board') {
                continue;
            }

            $this->assertFalse($item['current'], "{$item['key']} must not also be current while the board is on screen.");
        }
    }

    /**
     * A board's own `space_tabs` row is honoured by every other
     * {@see \App\Services\SpaceTabStrip::for()} caller; `/mine` must ignore
     * it entirely, because the page spans every personal board the reader
     * has, across every workspace, and no single board's row could be the
     * right one to ask.
     */
    public function test_a_boards_own_hidden_tabs_setting_is_ignored(): void
    {
        TenantContext::actIn($this->workspaceA);

        // Configures the reader's OWN personal board as if it were an
        // ordinary board that turned Timeline off — leaving only notes and
        // files among the optional tabs.
        app(SpaceTabs::class)->set($this->personalSpaceId, ['notes', 'files'], (int) $this->reader->id);

        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $keys = array_column($response->inertiaProps('tabs')['items'], 'key');

        $this->assertContains(
            'timeline',
            $keys,
            'the personal board\'s own space_tabs row hid timeline, and /mine drew it anyway — '
            . 'hiddenFor() must never be consulted here.'
        );
    }

    /**
     * The other half of {@see self::test_a_boards_own_hidden_tabs_setting_is_ignored()},
     * and the reason that one keeps working. `MineScreen::tabs()` no longer
     * writes `['activity']` into the `SpaceTabStrip::for()` call — it writes
     * `$viewTabsWithout ?? ['activity']`, so a caller that HAS one board's
     * `SpaceTabs::hiddenIn($tabs)` (dev-docs/2026-09-14-pijuapp-board-design.md
     * — `/spaces/{space}`) can hand it over, exactly as `$basePath` is handed
     * over beside it.
     *
     * ⚠️ BOTH ARMS, AND THE DEFAULT ARM IS THE IMPORTANT ONE. `/mine` passes
     * nothing and must keep the identical six tabs (matrix included)
     * {@see self::test_activity_is_never_one_of_the_tabs()} already pins; the
     * named arm proves the argument is actually spent rather than accepted
     * and dropped.
     *
     * ⚠️ AND THE `??` IS RESOLVED IN `tabs()`, NEVER PASSED THROUGH.
     * `SpaceTabStrip::for()` reads a `null` `$without` as "go and ask
     * `hiddenFor($spaceId)`" — here the reader's own PERSONAL board, which is
     * the defect the sibling test above refuses. Nothing below could tell the
     * two apart on a fixture whose personal board has no `space_tabs` row, so
     * that test seeds one and this one states why it must keep passing.
     */
    public function test_a_caller_may_name_the_views_the_strip_must_leave_out(): void
    {
        $payload = $this->payloadFor($this->reader);
        $screen = app(MineScreen::class);

        $default = array_column($screen->chrome($payload, $this->personalSpaceId)['tabs']['items'], 'key');

        $this->assertSame(
            ['board', 'list', 'calendar', 'timeline', 'matrix', 'files'],
            $default,
            "/mine passes no list at all, and its strip must be byte-for-byte what it has always been."
        );

        $named = array_column(
            $screen->chrome($payload, $this->personalSpaceId, null, ['timeline', 'activity'])['tabs']['items'],
            'key'
        );

        $this->assertSame(
            ['board', 'list', 'calendar', 'notes', 'files', 'matrix'],
            $named,
            'the caller named timeline and activity as the views this surface does not offer, and the strip '
            . 'drew timeline anyway — MineScreen::tabs() is still hard-coding its own $without.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // toolbarChrome.savedViews — the endpoint, and /mine's own availability.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `saved-views.blade.php:160` states the endpoint on the page
     * (`data-saved-endpoint`) and its own note says why: "THE ENDPOINT IS THE
     * SURFACE. The board family and /tasks/mine/views are separate route
     * families — see SavedViewController — so the page states which one it
     * posts to, and the script never infers it."
     * `useSavedViews.ts:71` infers it, as `const ENDPOINT = '/mine/views'`;
     * this puts the surface's own answer on the wire beside the rest of the
     * picker's chrome, so the client stops deciding.
     *
     * ⚠️ `/mine`'s ANSWER IS UNCHANGED, WHICH IS THIS TEST'S WHOLE JOB — the
     * board arm lives in {@see \Tests\Tasks\BoardWirePropsContractTest::test_the_saved_views_endpoint_names_the_surface_the_picker_posts_to()}.
     * The router is asked rather than trusted, because a string that merely
     * looks right is exactly how the two families came to need separating.
     */
    public function test_the_saved_views_picker_posts_to_mines_own_route_family(): void
    {
        $payload = $this->payloadFor($this->reader);

        $endpoint = app(MineScreen::class)
            ->chrome($payload, $this->personalSpaceId)['toolbarChrome']['savedViews']['endpoint'];

        $this->assertSame('/mine/views', $endpoint, "/mine's picker posts to /mine's own three routes.");

        $matched = app('router')->getRoutes()->match(Request::create($endpoint, 'POST'));

        $this->assertSame(
            'app.mine.views.store',
            $matched->getName(),
            "POST {$endpoint} must reach storeMine(), which resolves the space through personalId()."
        );
    }

    /**
     * `rows[].unavailable` is no longer a hard-coded `false` — it is
     * `saved-views.blade.php:140`'s own `$savedViewGone` over the caller's
     * `$viewTabsWithout`, which on `/mine` is that partial's own `?? []`.
     * So every row stays openable here and every `href` stays a real link,
     * which is what {@see MineScreen::toolbarChrome()}'s docblock has always
     * promised and what `props.ts:2034` tells a consumer to expect.
     *
     * ⚠️ A REAL ROW, NAMING THE VIEW THE STRIP'S OWN DEFAULT WOULD HIDE. The
     * two defaults differ on purpose (`tabs()` falls back to `['activity']`,
     * `savedViewsChrome()` to `[]`); a row saved on the Timeline is the case
     * where carrying the WRONG one across — the board's hidden list, or a
     * `null` passed down to `SpaceTabStrip::hiddenFor()` — would grey a row
     * `/mine` must never grey.
     */
    public function test_mines_saved_views_are_never_greyed_out(): void
    {
        $saved = $this->seedMineSavedView('Old roadmap', 'timeline');

        $payload = $this->payloadFor($this->reader);

        $rows = app(MineScreen::class)
            ->chrome($payload, $this->personalSpaceId)['toolbarChrome']['savedViews']['rows'];

        $row = null;

        foreach ($rows as $candidate) {
            if ((int) $candidate['id'] === $saved) {
                $row = $candidate;
            }
        }

        $this->assertNotNull($row, "the reader's own saved view is not in /mine's picker at all.");
        $this->assertFalse(
            $row['unavailable'],
            '/mine spans every personal board the reader has and so has no board setting to obey; '
            . 'nothing in its picker may ever be marked unavailable.'
        );
        $this->assertIsString($row['href'], 'and its href must stay a real link, never the null an unavailable row carries.');
        $this->assertStringStartsWith('/mine', $row['href']);
    }

    /**
     * One of `/mine`'s own saved views —
     * {@see \App\Services\TaskSavedViewService::forMine()} reads them back
     * by `scope IS NOT NULL` on the reader's personal board, which is the
     * discriminator that separates them from the personal board's own views.
     */
    private function seedMineSavedView(string $name, string $view): int
    {
        $tenantId = (int) DB::table('spaces')->where('id', $this->personalSpaceId)->value('tenant_id');

        return (int) DB::table('saved_views')->insertGetId([
            'tenant_id' => $tenantId,
            'space_id' => $this->personalSpaceId,
            'user_id' => (int) $this->reader->id,
            'created_by' => (int) $this->reader->id,
            'visibility' => 'private',
            'name' => $name,
            'view' => $view,
            'scope' => MyTaskQuery::SCOPE_ALL,
            'state' => '',
            'is_default' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * ⚠️ REPLACES THREE REMOVED TESTS, NOT A NEW RULE —
     * `test_lists_own_inertia_flag_tracks_the_react_mine_config_flag()`,
     * `test_boards_own_inertia_flag_tracks_the_react_mine_config_flag()` and
     * `test_calendars_own_inertia_flag_tracks_the_react_mine_config_flag()`
     * each pinned exactly the behaviour this stage's rollout deleted: that a
     * tab's `inertia` flag TRACKED `config('tasks.react_mine')`, downwards
     * included (`inertia: false` while the flag was off). There is no flag
     * — `my-tasks.blade.php` and `config('tasks.react_mine')` are both gone
     * — so a test built to flip it and watch `inertia` flip with it has no
     * premise left to prove; each one's own `config()->set(..., false)` arm
     * asserted a Blade fallback `MineScreen::tabs()` can no longer produce.
     *
     * ⚠️ AND WITHOUT A REPLACEMENT, THE FACT ITSELF HAD NO TEST LEFT AT
     * ALL. {@see self::test_every_other_tabs_inertia_flag_is_unaffected_by_the_config_flag()}
     * only ever proved `timeline`/`notes`/`files` steady across the flag;
     * `list` and `board` had no other assertion naming them anywhere in
     * this file. `MineScreen::tabs()`'s own docblock records what the three
     * removed tests' own rule became once the flag left: `list`, `board`,
     * `calendar` and `timeline` are patched to `inertia: true`
     * UNCONDITIONALLY now, on both `/mine` and a board (`SpaceTabs::REACT_VIEWS`
     * already answered `true` for all four independently — the config-flag
     * patch this method still runs is now provably a no-op, not a dead
     * line, which is exactly what this test pins).
     */
    public function test_list_board_calendar_and_timeline_tabs_are_inertia_unconditionally(): void
    {
        $payload = $this->payloadFor($this->reader);
        $payload['calendar'] = CalendarWindow::from('month', '2026-09', null);

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        foreach (['list', 'board', 'calendar', 'timeline'] as $key) {
            $this->assertTrue(
                $this->tabItem($chrome['tabs'], $key)['inertia'],
                "{$key} must answer inertia:true — there is no config flag left that could ever turn it off."
            );
        }
    }

    /**
     * ⚠️ INVERTED, STAGE 4B (BATCH H) — this test used to pin the narrowing
     * `tabs()` applied for server review finding 1: `@inertiajs/core@3.7.0`
     * does not fall back to a full page visit on a non-Inertia 200, it shows
     * the `#inertia-error-dialog` modal over the page the reader was already
     * on instead (browser-proven, twice), so a reader stored on `day`/`days`
     * used to need `inertia: false` on this tab — its own href carries no
     * `cal=`, so pressing it resolves the window through the reader's STORED
     * preference on arrival, which could land on Blade. `AgendaHost.tsx` now
     * renders both windows in React and `MyTasksController::rendersReact()`
     * answers true for all five `CalendarWindow` modes, so that landing is
     * never Blade any more — `tabs()`'s own narrowing is gone (`MineScreen.php`'s
     * own docblock records the removal), and this tab must stay
     * `inertia: true` regardless of which mode is stored, exactly like
     * {@see self::test_the_calendar_tab_stays_inertia_true_when_the_stored_mode_is_a_react_window()}
     * already proves for `week`.
     */
    #[DataProvider('dayOrDaysStoredCalendarModesProvider')]
    public function test_the_calendar_tab_stays_inertia_true_when_the_stored_mode_is_day_or_days(string $storedMode): void
    {
        app(CalendarPreference::class)->remember((int) $this->reader->id, $storedMode, []);

        $payload = $this->payloadFor($this->reader);
        $payload['view'] = 'calendar';
        // ⚠️ THE FIXTURE'S OWN WINDOW, NOT THE STORED MODE — calendarChrome()
        // reads $payload['calendar'] directly (no `??`), exactly as
        // boardChrome() reads $payload['sort'] directly, and needs a real
        // CalendarWindow regardless of which mode this test is proving the
        // TAB'S href resolves to on a fresh, separate request.
        $payload['calendar'] = CalendarWindow::from('month', '2026-09', null);

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $this->assertTrue(
            $this->tabItem($chrome['tabs'], 'calendar')['inertia'],
            "the stored calendar preference is '{$storedMode}'; this tab's own href (no ?cal=) resolves "
            . 'through it and now lands on React too — Inertia must still be told to visit it.'
        );
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function dayOrDaysStoredCalendarModesProvider(): array
    {
        return [
            'day' => [CalendarWindow::MODE_DAY],
            'days' => [CalendarWindow::MODE_DAYS],
        ];
    }

    /**
     * ⚠️ NO LONGER A CONTRAST WITH THE SIBLING ABOVE, STAGE 4B — both now
     * assert `inertia: true`, on different stored modes, since
     * {@see self::test_the_calendar_tab_stays_inertia_true_when_the_stored_mode_is_day_or_days()}
     * stopped being the one exception once `day`/`days` joined the React
     * fold. Kept as its own test rather than folded into that one's provider:
     * an EXPLICIT stored row (not {@see CalendarPreference::FALLBACK_MODE}
     * left implicit, which is all the sibling test above this one already
     * proves) that resolves to a real, always-been-React window.
     */
    public function test_the_calendar_tab_stays_inertia_true_when_the_stored_mode_is_a_react_window(): void
    {
        app(CalendarPreference::class)->remember((int) $this->reader->id, CalendarWindow::MODE_WEEK, []);

        $payload = $this->payloadFor($this->reader);
        $payload['view'] = 'calendar';
        $payload['calendar'] = CalendarWindow::from('month', '2026-09', null);

        config()->set('tasks.react_mine', true);
        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $this->assertTrue(
            $this->tabItem($chrome['tabs'], 'calendar')['inertia'],
            "the stored calendar preference is 'week', a real React window — this tab must still answer "
            . 'inertia:true.'
        );
    }

    /**
     * ⚠️ THE OTHER THREE ARE A PRODUCT-WIDE FACT
     * ({@see SpaceTabs::REACT_VIEWS}), NOT THIS STAGE'S ROLLOUT FLAG —
     * REVISED, stage 4a: `calendar` moved OUT of this list and into its own
     * `test_calendars_own_inertia_flag_tracks_the_react_mine_config_flag()`
     * (removed — see {@see self::test_list_board_calendar_and_timeline_tabs_are_inertia_unconditionally()}),
     * exactly as `board` moved out at stage 3 (this test's own docblock kept
     * that history below) — it is the THIRD tab the flag now governs,
     * alongside `list` and `board`. What is proven here is narrower again:
     * `timeline`, `notes` and `files` hold steady because
     * {@see SpaceTabs::REACT_VIEWS} is a permanent, product-wide fact this
     * stage's own config flag was never wired to at all. A class that folded
     * `config('tasks.react_mine')` into every tab's `inertia`, rather than
     * patching exactly `list`, `board` and `calendar` by name, would flip
     * `notes`/`files`/`timeline` the moment the flag moved, which is exactly
     * the kind of leak {@see MineScreen::tabs()}'s own docblock names.
     *
     * ⚠️ `timeline` NOW EXPECTS `true`, THE BOARD FLIP'S OWN WIDENING —
     * REVISED AGAIN. It used to hold steady at `false` because it had not yet
     * joined {@see SpaceTabs::REACT_VIEWS}; the flip added it alongside
     * `board`/`list`/`calendar` ({@see SpaceTabs::REACT_VIEWS}'s own
     * docblock, "THE BOARD FLIP ADDS THE REMAINING FOUR"), so
     * {@see \App\Services\SpaceTabStrip::for()}'s base
     * `'inertia' => in_array($key, SpaceTabs::REACT_VIEWS, true)` now answers
     * `true` for `timeline` on `/mine` before `MineScreen::tabs()`'s own
     * config-flag patch ever runs — and that patch only ever touches `list`,
     * `board` and `calendar` by name (see this method's own foreach below),
     * so nothing here can put `timeline` back to `false` for either value of
     * `config('tasks.react_mine')`. `false` was therefore pinning a state
     * {@see \App\Http\Controllers\MyTasksController::rendersReact()} and
     * {@see \App\Services\Mine\MineScreen::tabs()} together make unreachable
     * now; `true` is the same claim this test has always made about
     * `timeline` — steady across the flag — with the steady VALUE corrected.
     * `notes` and `files` are untouched: they were already permanent members
     * of `REACT_VIEWS` before this session's widening.
     *
     * ⚠️ STAGE 3'S OWN HISTORY, KEPT: `board` moved OUT of this list and into
     * its own `test_boards_own_inertia_flag_tracks_the_react_mine_config_flag()`
     * (removed — see {@see self::test_list_board_calendar_and_timeline_tabs_are_inertia_unconditionally()}),
     * because it was no longer one of the tabs that stage's own flag left
     * untouched.
     */
    public function test_every_other_tabs_inertia_flag_is_unaffected_by_the_config_flag(): void
    {
        $payload = $this->payloadFor($this->reader);

        $expected = [
            'timeline' => true,
            'files' => true,
        ];

        foreach ([true, false] as $flag) {
            config()->set('tasks.react_mine', $flag);
            $tabs = app(MineScreen::class)->chrome($payload, $this->personalSpaceId)['tabs'];

            foreach ($expected as $key => $inertia) {
                $this->assertSame(
                    $inertia,
                    $this->tabItem($tabs, $key)['inertia'],
                    "{$key}'s inertia flag moved with config(tasks.react_mine)={$flag}, and it must not."
                );
            }
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // notices
    // ─────────────────────────────────────────────────────────────────────

    public function test_no_notices_under_the_untouched_default(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $this->assertSame(
            [],
            $response->inertiaProps('notices'),
            'manual order and section grouping are the default and take nothing away, so there is nothing to explain.'
        );
    }

    public function test_both_notices_are_present_together_and_ordered_sort_then_group(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list&sort=due&group=assignee');
        $response->assertOk();

        $notices = $response->inertiaProps('notices');

        $this->assertCount(2, $notices, 'a list that is both sorted and grouped must carry both notices.');
        $this->assertSame('fas fa-arrow-down-short-wide', $notices[0]['glyph']);
        $this->assertSame(__('app.sorted_no_drag', ['order' => __('app.sort_due')]), $notices[0]['text']);
        $this->assertSame(__('app.grouped_no_drag', ['name' => __('app.group_assignee')]), $notices[1]['text']);
    }

    /**
     * `group-notice.blade.php`'s own recorded defect: a field grouping named
     * by its KEY once printed the literal string "Sorted by
     * tasks.sort_field.2" on screen, because a missing translation key comes
     * back as the key itself.
     */
    public function test_a_field_grouping_is_named_by_the_fields_own_name_not_a_key(): void
    {
        $fieldId = $this->seedTemplatedField('Effort');

        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list&group=field.' . $fieldId);
        $response->assertOk();

        $notices = $response->inertiaProps('notices');

        $this->assertCount(1, $notices, 'manual order plus a field grouping should carry exactly the group notice.');
        $this->assertSame(__('app.grouped_no_drag', ['name' => 'Effort']), $notices[0]['text']);
        $this->assertStringNotContainsString('group_field', $notices[0]['text']);
        $this->assertStringNotContainsString('field.' . $fieldId, $notices[0]['text']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // truncatedNote
    // ─────────────────────────────────────────────────────────────────────

    public function test_truncated_note_is_null_when_everything_on_screen_fits(): void
    {
        $this->seedOwnTasks(2);

        $payload = $this->wireFor(new MyTaskWindow($this->realSort(), MineWire::PAGE_SIZE));

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $this->assertNull($chrome['truncatedNote']);
    }

    /**
     * ⚠️ A TINY WINDOW, NOT A THOUSAND SEEDED ROWS — {@see MineWire::pagedOwnAssigned()}
     * slices whatever candidate set `$data['tasks']`/`assignedGroup.tasks`
     * already hold against the LIMIT the window it is handed carries, so five
     * rows against a window of two candidates the same "more exists" branch
     * five hundred would.
     */
    public function test_truncated_note_states_the_count_this_response_actually_shipped(): void
    {
        $this->seedOwnTasks(5);

        $payload = $this->wireFor(new MyTaskWindow($this->realSort(), 2));

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $shipped = $payload['ownSummary']['count'] + $payload['assignedSummary']['count'];

        $this->assertSame(2, $shipped, 'the fixture only proves something if the window really cut the candidate set down.');
        $this->assertSame(__('app.mine_truncated', ['count' => $shipped]), $chrome['truncatedNote']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // columns — the Blade/React parity test.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ NO LONGER A BLADE/REACT PARITY CHECK — AND HONESTLY SO.
     * `my-tasks.blade.php`, and every config flag that used to choose
     * between it and React, is deleted along with the rest of the Blade
     * `/mine` page: there is no second, independent rendering of a heading
     * row left anywhere in this product to compare `MineScreen::columns()`'s
     * output against. This test used to fetch `/mine` twice — flag off,
     * flag on — and diff a `<th>` row scraped from Blade against the
     * `columns` prop React actually received, key for key
     * (dev-docs/2026-09-09-pijuapp-my-tasks.md's own sub-plan §2.2 and the
     * handbook both record defects that shipped green for lack of exactly
     * that comparison). Diffing React's `columns` prop against itself would
     * be the "cannot fail" assertion this file's own rules refuse, so that
     * half — and the `extractBladeColumns()` DOM-scraping helper it alone
     * used — is gone with the second implementation it existed to compare
     * against.
     *
     * ⚠️ WHAT SURVIVES WAS NEVER ABOUT BLADE AT ALL. The fixture is
     * deliberately rich — a templated custom field (so a `field.<id>` column
     * exists), a reader in two workspaces (so `workspace` joins the plan —
     * {@see self::setUp()}), and a stored `columnOrder` that reorders three
     * built-in columns and hides one — and the assertions below are a
     * hand-specified expectation of `MineScreen::columns()`'s OWN
     * plan-building, checked against a single real request rather than
     * against a second renderer: the locked name column first, the field
     * and workspace columns present at all (§2.2's own audit found exactly
     * these three silently missing once — on the React side, which a
     * Blade-vs-React diff would have caught but a React-only regression in
     * `columns()` itself needs no second implementation to fail against
     * either), the stored order honoured, and the hidden flag applied to
     * the column the fixture asked to hide.
     */
    public function test_the_column_plan_includes_the_field_workspace_and_locked_name_columns_in_the_stored_order(): void
    {
        $fieldId = $this->seedTemplatedField('Effort');
        $this->seedOwnTasks(1);

        TenantContext::actIn($this->workspaceA);
        app(ColumnPreference::class)->remember(
            (int) $this->reader->id,
            $this->personalSpaceId,
            ['due', '-priority', 'label']
        );

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();
        $columns = $this->reactColumns($response->inertiaProps('columns'));

        // Not vacuous: the fixture actually reaches the field, the
        // workspace column and the locked name column.
        $identities = array_column($columns, 'identity');
        $this->assertContains('field.' . $fieldId, $identities);
        $this->assertContains(TaskSort::WORKSPACE, $identities);
        $this->assertContains('tasks-col-name', $identities);

        // And the stored arrangement really took — pinned down explicitly
        // rather than trusted to the `assertContains` calls above alone.
        $this->assertSame(
            ['tasks-col-name', 'due', 'priority', 'label', 'collaborators', 'assignee', TaskSort::SPACE, TaskSort::WORKSPACE, 'field.' . $fieldId],
            $identities
        );
        $this->assertTrue($columns[array_search('priority', $identities, true)]['hidden']);
    }

    public function test_collaborators_column_is_hidden_when_user_has_no_assigned_tasks_and_visible_when_assigned_tasks_exist(): void
    {
        $this->seedOwnTasks(1);

        config()->set('tasks.react_mine', true);
        $res = $this->actingAs($this->reader)->get('/mine?view=list');
        $res->assertOk();
        $cols = $res->inertiaProps('columns');
        $colMap = collect($cols)->keyBy('key');

        $this->assertTrue($colMap['collaborators']['hidden']);

        TenantContext::actIn($this->workspaceA);
        $shared = app(TaskSpaceService::class)->create(['name' => 'Engineering'], (int) $this->reader->id);
        $this->seedTaskOnBoard((int) $shared->id, (int) $this->reader->id);

        $res2 = $this->actingAs($this->reader)->get('/mine?view=list');
        $res2->assertOk();
        $cols2 = $res2->inertiaProps('columns');
        $colMap2 = collect($cols2)->keyBy('key');

        $this->assertFalse($colMap2['collaborators']['hidden']);
    }

    /**
     * The calendar's own half of `columns()`'s exclusion — stage 4a's own
     * widening of the identical `[]` guard the board already answers.
     * `columns()` builds the LIST TABLE's own `<th>` plan; a calendar draws
     * no such row, and `PROPS_BY_VIEW['calendar']` carries no `columnOrder`
     * at all, so calling it here would silently build a plan from an empty
     * fallback every time — {@see MineScreen::chrome()}'s own comment on
     * this key states the same for the board.
     */
    public function test_calendar_columns_are_empty_exactly_like_the_board(): void
    {
        $payload = $this->payloadFor($this->reader);
        $payload['view'] = 'calendar';
        // chrome() builds calendarChrome($payload) unconditionally once
        // $view === 'calendar', and that method reads $payload['calendar']
        // directly (no `??`).
        $payload['calendar'] = CalendarWindow::from('month', '2026-09', null);

        $chrome = app(MineScreen::class)->chrome($payload, $this->personalSpaceId);

        $this->assertSame(
            [],
            $chrome['columns'],
            'the calendar draws no <th> row; columns() must answer [] exactly as it does for the board.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // sortHref / calendarKeeps — my-tasks.blade.php:121-159's own closure,
    // restored for the calendar at stage 4a. Unreachable through columns()
    // for either the board OR the calendar (both answer [] above), so this
    // is the one place calendar parity for a sort press is provably right —
    // {@see self::invokeBoardChrome()}'s own `ReflectionMethod` idiom, over
    // a static method for calendarKeeps() and an instance method that
    // returns a Closure for sortHref().
    // ─────────────────────────────────────────────────────────────────────

    public function test_calendar_keeps_is_empty_off_the_calendar(): void
    {
        $this->assertSame(
            [],
            $this->invokeCalendarKeeps(null),
            'list and board must keep answering [] exactly as they always have.'
        );
    }

    public function test_calendar_keeps_carries_the_month(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);

        $this->assertSame(
            ['cal' => 'month', 'month' => '2026-09'],
            $this->invokeCalendarKeeps($calendar)
        );
    }

    /**
     * The week's own GRID START, not the bare date the URL named —
     * `my-tasks.blade.php:131`'s own `$calendar->gridStart->format('Y-m-d')`,
     * ported. 2026-09-09 is a Wednesday; the kept `?week=` must be that
     * week's Monday.
     */
    public function test_calendar_keeps_carries_the_week_by_its_grid_start(): void
    {
        $calendar = CalendarWindow::from('week', null, '2026-09-09');

        $keeps = $this->invokeCalendarKeeps($calendar);

        $this->assertSame('week', $keeps['cal']);
        $this->assertSame('2026-09-07', $keeps['week'], 'must be the Monday of the week 2026-09-09 falls in, not 2026-09-09 itself.');
    }

    public function test_calendar_keeps_carries_the_year(): void
    {
        $calendar = CalendarWindow::from('year', null, null, null, '2026');

        $this->assertSame(['cal' => 'year', 'year' => '2026'], $this->invokeCalendarKeeps($calendar));
    }

    /**
     * Day and days never reach a real `calendarKeeps()` call through
     * `MyTasksController` (they stay Blade, which never calls
     * `MineScreen::chrome()` at all), but the mapping itself is ported
     * verbatim from ALL FIVE of `my-tasks.blade.php`'s own match arms, not
     * three of them — a table that only covered the reachable three would
     * leave the other two silently wrong the day something new does reach
     * them.
     */
    public function test_calendar_keeps_carries_day_and_days_though_neither_ever_reaches_react(): void
    {
        $day = CalendarWindow::from('day', null, null, '2026-09-10');
        $this->assertSame(['cal' => 'day', 'day' => '2026-09-10'], $this->invokeCalendarKeeps($day));

        $days = CalendarWindow::from('days', null, null, '2026-09-10', null, 5);
        $this->assertSame(
            ['cal' => 'days', 'day' => '2026-09-10', 'span' => '5'],
            $this->invokeCalendarKeeps($days)
        );
    }

    /**
     * `sortHref()`'s own wiring, not just `calendarKeeps()`'s mapping —
     * proves the closure {@see MineScreen::columns()} shares actually merges
     * the calendar's window into the URL a sort press builds, keeping the
     * view, the scope and the sort param it always has alongside it.
     */
    public function test_sort_href_keeps_the_calendars_own_window_across_a_sort_press(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);

        $href = $this->invokeSortHref(
            SpaceFilters::from([]),
            MyTaskQuery::SCOPE_ALL,
            TaskGrouping::from(null),
            'calendar',
            $calendar
        );

        $url = $href('due');

        $this->assertStringContainsString('view=calendar', $url);
        $this->assertStringContainsString('sort=due', $url);
        $this->assertStringContainsString('cal=month', $url, 'pressing a sort control on next March must not snap back to this month.');
        $this->assertStringContainsString('month=2026-09', $url);
    }

    /**
     * The other side of the same fix: list and board must keep gaining
     * NOTHING from this merge, exactly as before stage 4a restored it for
     * the calendar.
     */
    public function test_sort_href_carries_no_calendar_window_off_the_calendar(): void
    {
        $href = $this->invokeSortHref(
            SpaceFilters::from([]),
            MyTaskQuery::SCOPE_ALL,
            TaskGrouping::from(null),
            'list',
            null
        );

        $url = $href('due');

        $this->assertStringNotContainsString('cal=', $url, 'list must not gain a calendar window parameter.');
    }

    // ─────────────────────────────────────────────────────────────────────
    // spaces — MineWire::completeSpaces()'s own `personal` fact.
    //
    // ⚠️ HOSTED HERE, NOT IN MineWirePropsContractTest.php (another batch's
    // file) OR MineListGroupsTest.php (whose "colleague" fixture is a board
    // in a workspace the READER DOES NOT OWN — see that file's own
    // setUp()). This class's own fixture is the one place in this batch that
    // already puts the reader in two workspaces THEY OWN
    // ({@see self::setUp()}), which is what a SECOND personal board needs to
    // exist at all — dev-docs/2026-09-09-pijuapp-my-tasks.md's browser-QA
    // finding 2 is specifically about a reader with one personal board PER
    // WORKSPACE.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `Task::visibilitySpace()` / the Task visibility column — every listed
     * board, never the home alone. A reader in two workspaces they both own
     * has two DIFFERENT personal boards, and `MineWire::completeSpaces()`
     * must mark both `personal: true` so a ported `ListHost` check has the
     * fact to read for either, not just the one `MyTasksController::mine()`'s
     * own `$personalId` happens to name.
     */
    public function test_every_workspaces_own_personal_board_is_marked_personal_in_the_spaces_catalogue(): void
    {
        TenantContext::actIn($this->workspaceB);
        $personalB = app(TaskSpaceService::class)->personalFor((int) $this->reader->id);
        $this->seedTaskOnBoard((int) $personalB->id, (int) $this->reader->id);

        TenantContext::actIn($this->workspaceA);
        $this->seedTaskOnBoard($this->personalSpaceId, (int) $this->reader->id);

        app(TaskAccessService::class)->flush();

        $payload = $this->payloadFor($this->reader);
        $spaces = $this->spacesById($payload['spaces']);

        $this->assertArrayHasKey(
            $this->personalSpaceId,
            $spaces,
            'the active workspace\'s own personal board must be in the spaces catalogue at all.'
        );
        $this->assertTrue(
            $spaces[$this->personalSpaceId]['personal'] ?? false,
            'the ACTIVE workspace\'s own personal board must be marked personal.'
        );

        $this->assertArrayHasKey((int) $personalB->id, $spaces);
        $this->assertTrue(
            $spaces[(int) $personalB->id]['personal'] ?? false,
            'a reader\'s OTHER workspace\'s personal board must be marked personal too — not just the active one\'s.'
        );

        // ⚠️ THE RAW NAME SURVIVES — completeSpaces()'s own docblock refuses
        // to bake a screen's chosen word into this catalogue; `personal` is
        // an ADDED fact, not a replacement for `name`.
        $this->assertSame((string) $personalB->name, $spaces[(int) $personalB->id]['name']);
    }

    /**
     * A task homed on the personal board but also listed on a shared one must
     * not say "Only me". {@see \App\Models\Task::visibilitySpace()} — the same
     * multi-home walk the drawer already takes for collaborators.
     */
    public function test_a_task_also_on_a_shared_board_ships_that_board_as_visibility_space(): void
    {
        TenantContext::actIn($this->workspaceA);

        $sharedId = (int) app(TaskSpaceService::class)->create(
            ['name' => 'Marketing'],
            (int) $this->reader->id
        )->id;

        $taskId = $this->seedTaskOnBoard($this->personalSpaceId, (int) $this->reader->id);

        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $sharedId,
            'rank' => 'a00002',
            'is_home' => false,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => (int) $this->reader->id,
        ]);

        app(TaskAccessService::class)->flush();

        $payload = $this->payloadFor($this->reader);
        $row = collect($payload['tasks'] ?? [])->first(
            fn (array $task): bool => (int) $task['id'] === $taskId
        );

        $this->assertNotNull($row, 'the multi-homed personal task must be on the wire.');
        $this->assertSame($this->personalSpaceId, (int) $row['spaceId']);
        $this->assertSame(
            $sharedId,
            (int) ($row['visibilitySpaceId'] ?? 0),
            'Task visibility must name the shared board, not the personal home.'
        );
        $this->assertSame(2, (int) ($row['boardCount'] ?? 1));

        $spaces = $this->spacesById($payload['spaces']);
        $this->assertArrayHasKey($sharedId, $spaces);
        $this->assertFalse(
            $spaces[$sharedId]['personal'] ?? false,
            'the shared board in the catalogue must not be stamped personal.'
        );
        $this->assertSame('Marketing', $spaces[$sharedId]['name']);
    }

    /**
     * @param array<int, array<string, mixed>> $spaces
     * @return array<int, array<string, mixed>> Keyed by id, for easy lookup —
     *         the wire itself ships `spaces` as a plain list; see
     *         `MineWire::completeSpaces()`'s own return shape.
     */
    private function spacesById(array $spaces): array
    {
        $out = [];

        foreach ($spaces as $space) {
            $out[(int) $space['id']] = $space;
        }

        return $out;
    }

    // ─────────────────────────────────────────────────────────────────────
    // lensNote — the finished "Showing :name only." + ✕ href.
    // ─────────────────────────────────────────────────────────────────────

    public function test_lens_note_is_null_when_the_workspace_is_not_narrowed(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $this->assertNull($response->inertiaProps('lensNote'));
    }

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's browser-QA finding 10.
     * `workspace-lens.blade.php:38-47`'s own comment: "This line took the
     * mark off the page and left the list narrowed under it." My tasks
     * REMEMBERS its filters ({@see \App\Services\ViewState}), so the ✕'s own
     * href must carry `reset=1` whenever nothing else on the request is
     * already explicit, or the very next bare `/mine` brings the narrowed
     * workspace straight back.
     */
    public function test_lens_note_carries_reset_when_nothing_else_on_the_request_is_explicit(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)
            ->get('/mine?view=list&workspace=' . $this->workspaceB);
        $response->assertOk();

        $lensNote = $response->inertiaProps('lensNote');

        $this->assertNotNull($lensNote, 'two workspaces and one narrowed must draw a lens note.');
        $this->assertSame(
            __('app.workspace_lens_narrowed', ['name' => \App\Support\Tenancy\Workspaces::names()[$this->workspaceB]]),
            $lensNote['text']
        );
        $this->assertSame(__('app.workspace_lens_clear'), $lensNote['clear']['label']);

        $href = $lensNote['clear']['href'];
        $query = [];
        parse_str((string) parse_url($href, PHP_URL_QUERY), $query);

        $this->assertSame('/mine', parse_url($href, PHP_URL_PATH));
        $this->assertSame('list', $query['view'] ?? null);
        $this->assertSame('all', $query['workspace'] ?? null);
        $this->assertSame(
            '1',
            $query['reset'] ?? null,
            'the request named nothing besides view/workspace, so the clear link must carry reset=1 — '
            . 'ViewState::isExplicit() says so — or RemembersWorkspaceLens brings the workspace straight back.'
        );
    }

    /**
     * The opposite branch of the same rule: the reader ALSO chose a sort, so
     * the request is already explicit and the clear link must NOT claim
     * `reset=1` — that would tell `ViewState` to forget the sort too, which
     * the ✕ never asked to clear.
     */
    public function test_lens_note_omits_reset_when_the_request_is_already_explicit(): void
    {
        config()->set('tasks.react_mine', true);

        $response = $this->actingAs($this->reader)
            ->get('/mine?view=list&workspace=' . $this->workspaceB . '&sort=due');
        $response->assertOk();

        $lensNote = $response->inertiaProps('lensNote');
        $this->assertNotNull($lensNote);

        $query = [];
        parse_str((string) parse_url($lensNote['clear']['href'], PHP_URL_QUERY), $query);

        $this->assertArrayNotHasKey(
            'reset',
            $query,
            'the request already named ?sort=, which is explicit state — the clear link must not add reset=1.'
        );
        $this->assertSame('due', $query['sort'] ?? null, 'every OTHER query param survives the clear link, per workspace-lens.blade.php.');
    }

    // ─────────────────────────────────────────────────────────────────────
    // boardChrome — stage 3's own new chrome key: `hint`'s four-part guard,
    // then `boardEveryone()`'s sentence-building (unreachable through any
    // real request — see each section's own tests for why).
    //
    // ⚠️ NOT AN HTTP REQUEST, FOR ONE OF THE FOUR — the class docblock's own
    // "two tests call MineScreen directly instead" note, restated for a
    // third reason. `board-hint.blade.php:35-44`'s guard has FOUR parts:
    // the view, `canEdit`, the order and the grouping. `?view=board` proves
    // the first by itself ({@see \Tests\Tasks\MinePageReactTest::test_board_chrome_is_null_off_the_board_view()}
    // is that test's mirror image — non-null ON the board, null off it);
    // the order and the grouping are both reachable through a real request
    // (`?sort=`/`?group=`); `canEdit` is NOT — `/mine` needs `canEditApp()`
    // just to resolve a personal space at all
    // ({@see self::test_quick_add_is_withheld_when_the_caller_cannot_edit_the_module()}'s
    // own docblock already states this for the identical reason), so there
    // is no route through which a reader who fails that gate reaches this
    // class's output. `MineScreen::boardChrome()` is `private`, exactly
    // like every other chrome method on this class; reached through
    // {@see self::invokeBoardChrome()}, the same `ReflectionMethod` idiom
    // `tests/Tasks/AttachmentConversionTest.php` and
    // `tests/Tasks/TaskReminderDispatchTest.php` already use for a private
    // method with a branch no fixture can otherwise drive.
    // ─────────────────────────────────────────────────────────────────────

    public function test_board_hint_is_null_when_the_reader_cannot_edit(): void
    {
        $chrome = $this->invokeBoardChrome($this->boardChromePayload(
            canEdit: false,
            sort: TaskSort::from('', TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(null)
        ));

        $this->assertNull($chrome['hint'], 'a viewer with no edit right must not be told they can drag.');
    }

    public function test_board_hint_is_null_when_the_order_is_not_manual(): void
    {
        $chrome = $this->invokeBoardChrome($this->boardChromePayload(
            canEdit: true,
            sort: TaskSort::from(TaskSort::DUE, TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(null)
        ));

        $this->assertNull($chrome['hint'], 'a sorted board draws no grips — see sort-notice, which says so instead — so the drag hint has nothing to explain.');
    }

    public function test_board_hint_is_null_when_the_grouping_is_not_section(): void
    {
        $chrome = $this->invokeBoardChrome($this->boardChromePayload(
            canEdit: true,
            sort: TaskSort::from('', TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(TaskGrouping::ASSIGNEE, TaskGrouping::MINE_OPTIONS)
        ));

        $this->assertNull($chrome['hint'], 'a derived grouping (assignee, deadline, a field...) has no drop targets — dragging is withdrawn, so there is nothing to explain either.');
    }

    /**
     * The fourth condition — `$view === 'board'` — is proven by
     * {@see \Tests\Tasks\MinePageReactTest::test_board_chrome_is_null_off_the_board_view()}
     * instead: {@see \App\Services\Mine\MineScreen::chrome()} gates the
     * whole call to `boardChrome()` on it, so from INSIDE `boardChrome()`
     * itself that condition can never once be false — see this method's own
     * comment on `hint`.
     */
    public function test_board_hint_is_present_when_the_remaining_three_conditions_all_hold(): void
    {
        $chrome = $this->invokeBoardChrome($this->boardChromePayload(
            canEdit: true,
            sort: TaskSort::from('', TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(null)
        ));

        $this->assertSame(
            [
                'text' => __('app.board_drag_hint'),
                'show' => __('app.hint_show'),
                'hide' => __('app.hint_hide'),
            ],
            $chrome['hint']
        );
    }

    /**
     * `MineScreen::boardEveryone()`'s own sentence-building — reachable
     * only through {@see self::invokeBoardChrome()}, the same way `hint`'s
     * `canEdit === false` branch is, since `/mine` guarantees
     * `canSetDefault === false` on every real request
     * ({@see \Tests\Tasks\MineChromeContractTest::test_board_chrome_details_everyone_is_null_since_can_set_default_is_always_false_on_mine()}
     * is that guarantee's own proof, over a real response). Proven here
     * rather than left as "gated and never exercised": a sentence that only
     * works on the screen nobody runs it on is exactly how a wrong
     * "everyone" default leaks, per that method's own docblock.
     */
    public function test_board_everyone_names_the_whole_catalogue_and_states_the_current_default(): void
    {
        $payload = $this->boardChromePayload(
            canEdit: true,
            sort: TaskSort::from('', TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(null)
        );
        $payload['canSetDefault'] = true;
        $payload['cardEveryone'] = ['details' => ['due', 'priority']];

        $everyone = $this->invokeBoardChrome($payload)['details']['everyone'];

        $this->assertNotNull($everyone);
        $this->assertSame(__('app.everyone_gets'), $everyone['template'], 'the template must still carry :what — the panel renders it again after the button is pressed.');
        $this->assertSame(__('app.detail_none'), $everyone['none']);
        $this->assertSame(__('app.save_for_everyone'), $everyone['button']);

        $dueName = mb_strtolower(__('app.detail_due'));
        $priorityName = mb_strtolower(__('app.detail_priority'));

        $this->assertSame(
            __('app.everyone_gets', ['what' => "{$dueName}, {$priorityName}"]),
            $everyone['sentence'],
            "the sentence must name the CURRENT default, in cardEveryone's own order."
        );

        // The WHOLE BoardPreference::DETAILS catalogue, never just this
        // screen's own cardDetailChoices — detail-choices.blade.php's own
        // docblock: "a detail this screen does not offer still belongs in
        // the sentence." /mine's own board never offers an assignee switch
        // at all, so `assignee` being present here is the proof.
        $this->assertArrayHasKey(
            'assignee',
            $everyone['names'],
            "names must cover the WHOLE catalogue, not just this screen's own cardDetailChoices offer."
        );
        $this->assertSame(mb_strtolower(__('app.detail_assignee')), $everyone['names']['assignee']);
    }

    public function test_board_everyone_sentence_says_none_when_the_current_default_is_empty(): void
    {
        $payload = $this->boardChromePayload(
            canEdit: true,
            sort: TaskSort::from('', TaskSort::MINE_OPTIONS),
            grouping: TaskGrouping::from(null)
        );
        $payload['canSetDefault'] = true;
        $payload['cardEveryone'] = ['details' => []];

        $everyone = $this->invokeBoardChrome($payload)['details']['everyone'];

        $this->assertSame(
            __('app.everyone_gets', ['what' => __('app.detail_none')]),
            $everyone['sentence'],
            'nobody has chosen anything yet — the sentence must say so by name, not print an empty list.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // calendarChrome — stage 4a's own new field, {@see self::invokeBoardChrome()}'s
    // sibling idiom. `MineScreen::chrome()` only ever calls `calendarChrome()`
    // for `?view=calendar`, so this is reached the same way `boardChrome()`
    // is: a hand-built payload with a REAL {@see CalendarWindow}
    // (`switchTo()`/`previous()`/`label()` and friends all have to actually
    // run) rather than a real request wherever the fixture needs a window
    // {@see self::payloadFor()} cannot arrange.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE `config('tasks.react_mine', false)` HALF OF THIS TEST WENT WITH
     * `my-tasks.blade.php`. It used to request `/mine` with the flag forced
     * off and count `<a href="/mine?...">` links in the returned HTML — proof
     * against the Blade first paint, which no longer exists: `react_mine` is
     * gone from `config/tasks.php` ("EMPTY, AND THAT IS THE FINISHED STATE"),
     * `MyTasksController::rendersReact()` answers unconditionally for an
     * admitted view, and the same request now returns the Inertia page
     * object, not an anchor tag in sight — which is why it failed with
     * "Failed asserting that 0 is greater than 5" rather than proving
     * anything. The rule itself — every link `calendarChrome()` builds keeps
     * `view=calendar` explicit even when the reader's saved tab is a
     * different one — is still real and is still proven below, directly
     * against `MineScreen::calendarChrome()`, which is the one place that
     * rule is implemented; there is no second surface left to prove it on.
     */
    public function test_calendar_links_explicitly_keep_calendar_when_another_tab_changes_the_saved_view(): void
    {
        $calendar = CalendarWindow::from('month', '2020-01', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));
        $links = array_merge($chrome['details']['modes'], [$chrome['nav']['previous'], $chrome['nav']['next'], $chrome['nav']['today']]);
        foreach ($links as $link) {
            parse_str(parse_url($link['href'], PHP_URL_QUERY), $query);
            $this->assertSame('calendar', $query['view'] ?? null);
        }
    }

    public function test_calendar_chrome_details_names_all_five_modes_in_calendar_window_order(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $keys = array_column($chrome['details']['modes'], 'key');

        $this->assertSame(
            CalendarWindow::MODES,
            $keys,
            'every one of the five windows must be offered, in CalendarWindow::MODES order, whatever the current one is — a reader on the React month view can still press Agenda or Days.'
        );

        foreach ($chrome['details']['modes'] as $mode) {
            $this->assertStringStartsWith('fas fa-', $mode['icon'], "mode '{$mode['key']}'s icon must be a full Font Awesome class string.");
            $this->assertNotSame('', $mode['label']);
            $this->assertStringStartsWith('/mine?', $mode['href']);
        }
    }

    /**
     * `calendar-menu.blade.php`'s own rule: every entry is a link INCLUDING
     * the one already in force. Since the toolbar popovers (2026-09-26) the
     * modes are their own toolbar control, so the details trigger reads the
     * fixed "Details", like the board's own.
     */
    public function test_calendar_chrome_marks_exactly_the_current_mode(): void
    {
        $calendar = CalendarWindow::from('week', null, '2026-09-09');
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        foreach ($chrome['details']['modes'] as $mode) {
            $this->assertSame(
                $mode['key'] === CalendarWindow::MODE_WEEK,
                $mode['current'],
                "mode '{$mode['key']}' disagrees with the window's own current mode (week)."
            );
        }

        $this->assertSame(
            __('app.calendar_details'),
            $chrome['details']['label'],
            'the details trigger is a fixed word; the modes control names the current mode.'
        );
    }

    public function test_calendar_chrome_choices_match_detail_choices_across_spaces(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $keys = array_column($chrome['details']['choices'], 'key');

        $this->assertSame(CalendarPreference::DETAILS_ACROSS_SPACES, $keys);
        $this->assertNotContains(
            'assignee',
            $keys,
            "/mine's own calendar offers no assignee switch — every chip on it is the reader's own work."
        );

        foreach ($chrome['details']['choices'] as $choice) {
            $this->assertSame(__('app.detail_' . $choice['key']), $choice['label']);
        }
    }

    public function test_calendar_chrome_everyone_is_null_since_can_set_default_is_always_false_on_mine(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertNull(
            $chrome['details']['everyone'],
            '/mine guarantees canSetDefault === false; details.everyone must be null.'
        );
    }

    /**
     * `MineScreen::calendarEveryone()`'s own sentence-building — reachable
     * only through {@see self::invokeCalendarChrome()}, the identical
     * posture {@see self::test_board_everyone_names_the_whole_catalogue_and_states_the_current_default()}
     * documents for the board's twin.
     */
    public function test_calendar_everyone_names_the_whole_catalogue_including_assignee(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $payload = $this->calendarChromePayload($calendar);
        $payload['canSetDefault'] = true;
        $payload['everyone'] = ['details' => ['labels', 'priority']];

        $everyone = $this->invokeCalendarChrome($payload)['details']['everyone'];

        $this->assertNotNull($everyone);

        $labelsName = mb_strtolower(__('app.detail_labels'));
        $priorityName = mb_strtolower(__('app.detail_priority'));

        $this->assertSame(
            __('app.everyone_gets', ['what' => "{$labelsName}, {$priorityName}"]),
            $everyone['sentence']
        );

        // The WHOLE CalendarPreference::DETAILS catalogue, including
        // `assignee` — which /mine's own `detailChoices` never offers —
        // detail-choices.blade.php's own rule: a detail this screen does not
        // offer still belongs in the sentence.
        $this->assertArrayHasKey('assignee', $everyone['names']);
        $this->assertSame(mb_strtolower(__('app.detail_assignee')), $everyone['names']['assignee']);
    }

    /**
     * calendar-scroll plan, decision D, §7 T: Today is always drawn now —
     * Apple Calendar's own pill never disappears — but `here` marks it inert
     * when the window on screen already holds today, so the view can skip
     * drawing it as a link.
     */
    public function test_calendar_chrome_nav_marks_here_when_the_window_is_already_current(): void
    {
        $calendar = CalendarWindow::from('month', date('Y-m'), null);

        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertNotNull($chrome['nav']['today']);
        $this->assertTrue($chrome['nav']['here']);
        $this->assertSame(__('app.today'), $chrome['nav']['today']['label']);
    }

    public function test_calendar_chrome_nav_offers_today_and_is_not_here_when_the_window_is_not_current(): void
    {
        $calendar = CalendarWindow::from('month', '2020-01', null);

        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertFalse($chrome['nav']['here']);
        $this->assertStringStartsWith('/mine?', $chrome['nav']['today']['href']);
        $this->assertSame(__('app.today'), $chrome['nav']['today']['label']);
    }

    /**
     * calendar.blade.php:125-149's own `?`, ported — {@see self::boardChrome()}'s
     * `hint` (`board-hint.blade.php`) is the shape this mirrors, one field
     * for one field. The month arm is the "else" of the three-way ternary
     * (`calendar_drag_hint`) — the same arm week takes, and the only one of
     * the three a response `calendarChrome()` is ever called against can
     * reach, per this method's own docblock.
     */
    public function test_calendar_chrome_nav_hint_is_present_for_month_when_the_reader_can_edit(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertSame(
            [
                'text' => __('app.calendar_drag_hint'),
                'show' => __('app.hint_show'),
                'hide' => __('app.hint_hide'),
            ],
            $chrome['nav']['hint']
        );
    }

    /**
     * calendar.blade.php:145-149's own rule: nothing for the year, which has
     * no chip to drag — its grid is 20px squares carrying no chips at all.
     */
    public function test_calendar_chrome_nav_hint_is_null_for_the_year(): void
    {
        $calendar = CalendarWindow::from('year', null, null, null, '2026');
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertNull($chrome['nav']['hint'], 'a year has nothing to drag; the hint must not be drawn.');
    }

    public function test_calendar_chrome_nav_hint_is_null_when_the_reader_cannot_edit(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $payload = $this->calendarChromePayload($calendar);
        $payload['canEdit'] = false;

        $chrome = $this->invokeCalendarChrome($payload);

        $this->assertNull($chrome['nav']['hint'], 'a viewer with no edit right must not be told they can drag.');
    }

    /**
     * calendar-nav.blade.php:114-150's own `− 3 +` — the ONE window that has
     * a span to state, and the six keys `AgendaHost.tsx` reads it by.
     *
     * ⚠️ `label` ARRIVES ALREADY SUBSTITUTED. `app.calendar_days_of` carries
     * `:count`, and it is one sentence for the whole response rather than one
     * per cell — so this method fills it, exactly as it does NOT fill
     * `grid.openDay`/`grid.addTaskOn` (35 cells, per this method's own note).
     */
    public function test_calendar_chrome_nav_span_states_the_days_windows_own_stepper(): void
    {
        $calendar = CalendarWindow::from('days', null, null, '2026-09-10', null, 3);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertSame(
            [
                'label' => __('app.calendar_days_of', ['count' => 3]),
                'more' => __('app.calendar_days_more'),
                'fewer' => __('app.calendar_days_fewer'),
                'value' => 3,
                'min' => CalendarWindow::MIN_SPAN,
                'max' => CalendarWindow::MAX_SPAN,
            ],
            $chrome['nav']['span'],
            'the days window must state its own width and the two words that step it — the three are root-group only, so a client cannot read them through PijuT.'
        );

        $this->assertStringNotContainsString(
            ':count',
            $chrome['nav']['span']['label'],
            'the group label must arrive resolved against the count, never with the placeholder still in it.'
        );
    }

    /** The clamps are stated so a client can DISABLE an end rather than draw a live-looking link that reloads the same page — `CalendarWindow::span()` clamps rather than refusing. */
    public function test_calendar_chrome_nav_span_states_the_clamps_at_both_ends(): void
    {
        foreach ([CalendarWindow::MIN_SPAN, CalendarWindow::MAX_SPAN] as $edge) {
            $calendar = CalendarWindow::from('days', null, null, '2026-09-10', null, (string) $edge);
            $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

            $this->assertSame($edge, $chrome['nav']['span']['value'], "a span of {$edge} must survive CalendarWindow::span()'s own clamp.");
            $this->assertSame(CalendarWindow::MIN_SPAN, $chrome['nav']['span']['min']);
            $this->assertSame(CalendarWindow::MAX_SPAN, $chrome['nav']['span']['max']);
        }
    }

    /** `@if ($calendar->isDays())` — every other window in this product is a calendar unit and knows its own length. */
    public function test_calendar_chrome_nav_span_is_null_on_every_window_but_days(): void
    {
        $windows = [
            'year' => CalendarWindow::from('year', null, null, null, '2026'),
            'month' => CalendarWindow::from('month', '2026-09', null),
            'week' => CalendarWindow::from('week', null, '2026-09-09'),
            'day' => CalendarWindow::from('day', null, null, '2026-09-10'),
        ];

        foreach ($windows as $name => $calendar) {
            $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

            $this->assertArrayHasKey('span', $chrome['nav'], "the key must be PRESENT on {$name} — null, never absent, so a client never has to guard the shape.");
            $this->assertNull($chrome['nav']['span'], "a {$name} window has no span to state.");
        }
    }

    /**
     * my-tasks.blade.php:412-418's own link — drawn on every calendar mode
     * this method is ever called against, and never carrying `?day=` because
     * `isDay()` is always false for year/month/week.
     */
    public function test_calendar_chrome_plan_link_is_the_bare_plan_route(): void
    {
        $calendar = CalendarWindow::from('month', '2026-09', null);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertSame(route('app.plan'), $chrome['plan']['href']);
        $this->assertSame(__('app.plan_title'), $chrome['plan']['label']);
    }

    /**
     * ⚠️ FIX ROUND, server review finding 12 — the test above exercises a
     * MONTH window only, so `isDay()`'s own `?day=` branch
     * (`MineScreen::calendarChrome()`'s `'plan' => [...]`) has never been
     * called against a day at all. `my-tasks.blade.php:412-418`'s own
     * template carries the same `?day=` on a day view — this is the day
     * half of {@see self::test_calendar_chrome_plan_link_is_the_bare_plan_route()},
     * proven the same way `route()` itself would build the href, rather than
     * a hand-typed query string that could drift from it.
     */
    public function test_calendar_chrome_plan_link_carries_the_day_on_a_day_window(): void
    {
        $calendar = CalendarWindow::from('day', null, null, '2026-09-20');
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertSame(route('app.plan', ['day' => '2026-09-20']), $chrome['plan']['href']);
        $this->assertStringContainsString('day=2026-09-20', $chrome['plan']['href']);
        $this->assertSame(__('app.plan_title'), $chrome['plan']['label']);
    }

    /**
     * `isDay()` alone gates `?day=` — NOT `isDay() || isDays()`, which would
     * be the easy mistake given the two share every other exception in this
     * method. A multi-day window has no single day to plan against, so it
     * stays bare, exactly like month/week/year.
     */
    public function test_calendar_chrome_plan_link_stays_bare_on_a_days_window(): void
    {
        $calendar = CalendarWindow::from('days', null, null, '2026-09-10', null, 3);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertSame(
            route('app.plan'),
            $chrome['plan']['href'],
            'isDay() is false for a multi-day window — only a single day carries `?day=`.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // FIX ROUND, server review finding 12 — the agenda chrome bundle.
    // `MineScreenTest.php` had zero occurrences of "agenda" before this.
    // `AgendaHost.tsx:325` degrades a missing/malformed `chrome.agenda` to
    // `FALLBACK_AGENDA_WORDS` — all ten fields the empty string, PER OBJECT
    // rather than per key — so a chip in the wrong field on either side of
    // the wire renders a blank `<Text>` silently, and nothing before this
    // would have caught it.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * All ten words, present and genuinely non-empty — `AgendaHost.tsx`'s
     * own `MineAgendaChromeStrings` (`props.ts:1743-1757`'s `agenda?: {...}`
     * shape), named exactly rather than asserted as "a truthy array": a
     * response missing one field entirely would still be `assertNotEmpty()`
     * on the array, and this is the test that has to notice.
     */
    public function test_calendar_chrome_agenda_carries_all_ten_words_on_a_day_window(): void
    {
        $calendar = CalendarWindow::from('day', null, null, '2026-09-10');
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertArrayHasKey('agenda', $chrome);

        $expected = [
            'allDay' => __('app.all_day'),
            'showEarlierHours' => __('app.show_earlier_hours'),
            'hideEarlierHours' => __('app.hide_earlier_hours'),
            'showLaterHours' => __('app.show_later_hours'),
            'hideLaterHours' => __('app.hide_later_hours'),
            'nothingDue' => __('app.nothing_due'),
            'agendaZoom' => __('app.agenda_zoom'),
            'agendaZoomIn' => __('app.agenda_zoom_in'),
            'agendaZoomOut' => __('app.agenda_zoom_out'),
            'runPresence' => __('app.run_presence_label'),
        ];

        $this->assertSame($expected, $chrome['agenda']);

        foreach ($expected as $key => $value) {
            $this->assertNotSame(
                '',
                $value,
                "app.* behind agenda.{$key} resolved to the empty string — AgendaHost.tsx's fallback is all "
                . 'ten fields blank, so a missing lang key would render exactly like the guard it is meant '
                . 'to replace.'
            );
        }
    }

    /** The `days` window's own copy of the same ten words — a second real request, not an assumption that `day`'s coverage extends to it. */
    public function test_calendar_chrome_agenda_carries_all_ten_words_on_a_days_window(): void
    {
        $calendar = CalendarWindow::from('days', null, null, '2026-09-10', null, 3);
        $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

        $this->assertArrayHasKey('agenda', $chrome);
        $this->assertSame(__('app.run_presence_label'), $chrome['agenda']['runPresence']);

        foreach ($chrome['agenda'] as $key => $value) {
            $this->assertNotSame('', $value, "agenda.{$key} must not be empty on a days window.");
        }
    }

    /**
     * `calendarChrome()`'s own comment: "PRESENT ONLY ON THE TWO CLOCKS" —
     * the bundle is OMITTED, not merely empty or null, on every window that
     * draws no hour to fold, zoom or leave empty. Omission rather than null
     * is what `AgendaHost.tsx`'s `chrome.agenda ?? FALLBACK_AGENDA_WORDS`
     * guard exists to cover; asserting only `assertNull()` here would leave
     * that branch of the fallback untested.
     */
    public function test_calendar_chrome_agenda_is_absent_on_every_window_but_day_and_days(): void
    {
        $windows = [
            'year' => CalendarWindow::from('year', null, null, null, '2026'),
            'month' => CalendarWindow::from('month', '2026-09', null),
            'week' => CalendarWindow::from('week', null, '2026-09-09'),
        ];

        foreach ($windows as $name => $calendar) {
            $chrome = $this->invokeCalendarChrome($this->calendarChromePayload($calendar));

            $this->assertArrayNotHasKey(
                'agenda',
                $chrome,
                "a {$name} window draws no hour to fold, zoom or leave empty — the bundle must be OMITTED "
                . "entirely, not merely null, or AgendaHost.tsx's fallback guard goes untested."
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Helpers.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `MineWire::forView('list', ...)`'s own return, off a REAL
     * `/mine?view=list` request — the production window's own response,
     * untouched. See {@see self::wireFor()}'s own docblock for why this is
     * no longer a second, hand-driven `forView()` call.
     *
     * @param User $reader
     * @return array<string, mixed>
     */
    private function payloadFor(User $reader): array
    {
        return $this->wireFor(null, $reader);
    }

    /**
     * The production window's own response (`$window === null`), or — for
     * the two `truncatedNote` tests, which need a window this reader's real
     * `/mine` request could never produce (`MineWire::PAGE_SIZE` is 258; no
     * fixture here seeds that many rows) — a second, real `forView()` call
     * over that same reader's real `Task` rows, windowed exactly as asked.
     *
     * ⚠️ NO PRE-WIRE `$data` SURVIVES A COMPLETED REQUEST ANY MORE —
     * {@see \Tests\Tasks\MineWirePropsContractTest}'s own class docblock
     * found the identical wall on a sibling file first: `/mine` answers
     * Inertia unconditionally now (`my-tasks.blade.php` and
     * `config('tasks.react_mine')` are both deleted), and
     * `MyTasksController::mine()` already calls
     * `app(MineWire::class)->forView('list', $props, ...)` on the
     * controller's own pre-wire `$props` — a local variable, never exposed
     * past the request. Two things are still real and reachable, though,
     * and read straight off rather than reconstructed by hand:
     *
     *   - `$response->viewData('page')['props']` — a plain `get()` (no
     *     `X-Inertia` header) still answers with the FULL HTML document,
     *     which Laravel serves as a real `View` whose own data this reads
     *     directly, exactly as {@see self::realSort()} does. ⚠️ THIS IS NOT
     *     `inertiaProps()` — {@see \Tests\Tasks\MinePageReactTest}'s own
     *     helper, used everywhere else in this suite. That helper
     *     deliberately round-trips through `json_encode`/`json_decode`
     *     (`AssertableInertia::fromTestResponse()`), which is exactly right
     *     for ASSERTING on a wire shape and exactly wrong here:
     *     `TaskSort`/`TaskGrouping`/`SpaceFilters`/`CalendarWindow`
     *     implement neither `Arrayable` nor `JsonSerializable`, so Inertia's
     *     own `PropsResolver` ships them onto the View untouched — still
     *     live objects — right up until Blade's `json_encode($page)`
     *     finally stringifies them for the browser. Every caller of this
     *     method feeds the result straight back into
     *     `MineScreen::chrome()`, which reads `sort`/`grouping`/`filters`/
     *     `calendar` as those live objects (`$sort = $payload['sort'];`, no
     *     `??`, no cast) — the array `inertiaProps()` hands back would fail
     *     the very next method call.
     *   - the reader's real `Task` rows, fetched directly rather than
     *     salvaged from the response — a live response's own `tasks` key is
     *     already {@see \App\Services\MineWire::rowsFor()}'s wire-shaped
     *     output (plain arrays), and
     *     {@see \App\Services\MineWire::pagedOwnAssigned()} type-hints
     *     `Task $task` throughout its slicing. Every fixture task in this
     *     file lives on the reader's own personal board
     *     ({@see self::seedOwnTasks()}), which is the whole 'own' arm; the
     *     'assigned' arm (a task assigned to the reader from someone ELSE's
     *     board) is never seeded here and so is always empty. Handing
     *     `forView()` an unanswered `MyTaskWindow` — this method never runs
     *     it through `MyTaskQuery`, so {@see MyTaskWindow::answer()} is
     *     never called — is the exact "hand-built `$data` in a test" shape
     *     {@see \App\Services\MineWire::pagedOwnAssigned()}'s own docblock
     *     names: `sortedInSql()` reads `false` (never answered), so the
     *     candidate set is sliced in PHP against `$window->size()` using the
     *     real `TaskSort` fetched below, exactly as a real over-full page
     *     would be.
     *
     * Everything else `forView()` reads off `$data` is a pass-through this
     * second call repeats verbatim — harmless run twice — or is unread by
     * the only two tests that ever hand this method a non-null window
     * (`ownSummary`/`assignedSummary`/`hasMore` alone).
     *
     * @param MyTaskWindow|null $window Null answers with the production
     *        window's own response, untouched. Non-null forces a second
     *        `forView()` call windowed exactly as asked.
     * @param User|null $reader Defaults to {@see self::$reader}.
     * @return array<string, mixed>
     */
    private function wireFor(?MyTaskWindow $window, ?User $reader = null): array
    {
        $reader ??= $this->reader;

        $response = $this->actingAs($reader)->get('/mine?view=list');
        $response->assertOk();

        /** @var array<string, mixed> $data */
        $data = $response->viewData('page')['props'];

        // ⚠️ `savedViews`/`savedViewCurrent`/`fields` NEEDED EVERY TIME, NOT
        // ONLY UNDER A CUSTOM WINDOW — unlike `tasks`/`space`/`spaces`/
        // `sections` below (which `MineScreen::chrome()` never reads off
        // `$payload` at all), these three ARE read straight back off
        // `$payload` by `chrome()`'s own `toolbarChrome()`/`columns()`:
        // `savedViewsChrome()` types `$payload['savedViews']` as
        // `Collection<int, SavedView>` and reads `$saved->view`/`->state`/
        // `->scope` on every row, and `toolbarChrome()`'s own
        // `$sortFieldMeta` loop reads `$field->id`/`->name`/`->type`. A live
        // response's own `savedViews`/`fields` are already THIS class's
        // wire-shaped arrays (Inertia's `PropsResolver` calls `->toArray()`
        // on every `Arrayable` prop — `SavedView`/`FieldDefinition`
        // collections included — before the `View` this method reads is
        // even built), so handing them to `chrome()` unfixed is the exact
        // "Attempt to read property on array" crash fixed below for `tasks`,
        // caught instead by {@see self::test_mines_saved_views_are_never_greyed_out()}
        // the moment a fixture seeds one. Re-fetched directly, the same way
        // `MyTasksController::mine()` builds them, rather than salvaged —
        // there is no live pre-wire source left for these either.
        $data['savedViews'] = app(TaskSavedViewService::class)->forMine((int) $this->personalSpaceId, (int) $reader->id);
        $data['savedViewCurrent'] = TaskSavedViewService::currentIn(
            $data['savedViews'],
            (string) ($data['view'] ?? 'list'),
            (string) ($data['savedViewState'] ?? ''),
            (string) ($data['scope'] ?? MyTaskQuery::SCOPE_ALL)
        );
        $data['fields'] = app(TaskFieldService::class)
            ->definitionsFor((int) $this->personalSpaceId)
            ->filter(fn (FieldDefinition $field): bool => $field->isTemplated())
            ->values();

        if ($window === null) {
            return $data;
        }

        // ⚠️ `Task::inSpace()`, NOT A BARE `where('space_id', ...)` —
        // {@see \App\Services\TaskGrouping::bySection()} refuses a row that
        // carries no `link_section_id` ("fetched without a space… compose
        // Task::inSpace()"), which a plain `where()` does not project.
        // {@see \App\Models\Task::scopeInSpace()} is the same join
        // `MyTaskQuery::tasks()` itself composes for the reader's own arm.
        $data['tasks'] = Task::inSpace($this->personalSpaceId)->orderBy('tasks.id')->get();
        $data['assignedGroup'] = [
            'label' => (string) ($data['assignedGroup']['label'] ?? ''),
            'tasks' => new EloquentCollection(),
        ];

        // ⚠️ THE OTHER THREE `$data` KEYS `forView()` ITSELF TRANSFORMS
        // RATHER THAN PASSES THROUGH — `space`/`spaces`
        // (`self::commonProps()`'s own `$space->id`/`$space->name`,
        // `self::completeSpaces()`'s own `$space->id`/`$space->name`/
        // `$space->tenant_id`) and `sections` (`self::slimSections()`'s own
        // `$section->id`/`->name`/…). Every one of them reads a LIVE model's
        // properties, exactly like `tasks` above, and a live response's own
        // `space`/`spaces`/`sections` are already this class's OWN
        // wire-shaped arrays from the FIRST `forView()` call — the identical
        // crash. Nulled/emptied rather than re-fetched, unlike
        // `savedViews`/`fields` above: neither test that ever hands this
        // method a real window reads `space`, `spaces` or `sections` off
        // the result (`chrome()` never does either — see this method's own
        // comment above), and every one of the three methods that build
        // them tolerates it (`space === null` short-circuits before `->id`;
        // `completeSpaces()`/`slimSections()` both simply iterate zero times
        // over `[]`).
        $data['space'] = null;
        $data['spaces'] = [];
        $data['sections'] = [];

        return app(MineWire::class)->forView('list', $data, (int) $reader->id, $window);
    }

    /**
     * The reader's own current sort — read off a fresh response rather than
     * assumed, so a caller building its own window states the order this
     * fixture is actually running under (MANUAL, by default). Reads
     * `viewData('page')['props']['sort']` rather than `inertiaProps('sort')`
     * for the same reason {@see self::wireFor()} does: a caller
     * ({@see self::wireFor()} itself, building a `MyTaskWindow`) needs the
     * live `TaskSort` object, not `inertiaProps()`'s JSON-round-tripped
     * array.
     */
    private function realSort(): TaskSort
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $sort = $response->viewData('page')['props']['sort'] ?? null;

        return $sort instanceof TaskSort ? $sort : TaskSort::from('', TaskSort::MINE_OPTIONS);
    }

    /**
     * @param array{label: string, items: array<int, array<string, mixed>>} $strip
     * @param string $key
     * @return array<string, mixed>
     */
    private function tabItem(array $strip, string $key): array
    {
        foreach ($strip['items'] as $item) {
            if ($item['key'] === $key) {
                return $item;
            }
        }

        $this->fail("no tab carries the key '{$key}'.");
    }

    /**
     * `MineScreen::calendarKeeps()`, invoked directly — the identical
     * `ReflectionMethod` idiom {@see self::invokeBoardChrome()}'s own
     * docblock names, over a `private static` method this time
     * (`invoke(null, ...)`, since there is no instance to bind).
     *
     * @param CalendarWindow|null $calendar
     * @return array<string, string>
     */
    private function invokeCalendarKeeps(?CalendarWindow $calendar): array
    {
        $method = new \ReflectionMethod(MineScreen::class, 'calendarKeeps');
        $method->setAccessible(true);

        /** @var array<string, string> $keeps */
        $keeps = $method->invoke(null, $calendar);

        return $keeps;
    }

    /**
     * `MineScreen::sortHref()`, invoked directly — returns the private
     * method's own `\Closure`, which the caller then presses with a sort
     * param exactly as {@see MineScreen::columns()} does internally.
     *
     * @param SpaceFilters $filters
     * @param string $scope
     * @param TaskGrouping $grouping
     * @param string $view
     * @param CalendarWindow|null $calendar
     * @return \Closure(string): string
     */
    private function invokeSortHref(
        SpaceFilters $filters,
        string $scope,
        TaskGrouping $grouping,
        string $view,
        ?CalendarWindow $calendar
    ): \Closure {
        $method = new \ReflectionMethod(MineScreen::class, 'sortHref');
        $method->setAccessible(true);

        /** @var \Closure $closure */
        $closure = $method->invoke(app(MineScreen::class), $filters, $scope, $grouping, $view, $calendar);

        return $closure;
    }

    /**
     * `MineScreen::boardChrome()`, invoked directly — it is `private`, like
     * every other chrome method on this class, so this reaches it the way
     * `tests/Tasks/AttachmentConversionTest.php::test_sanitize_filename_*()`
     * and `tests/Tasks/TaskReminderDispatchTest.php` already reach a private
     * method a fixture cannot otherwise isolate: `ReflectionMethod` +
     * `setAccessible(true)`, never a visibility change to the class under
     * test just to make it reachable.
     *
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    private function invokeBoardChrome(array $payload): array
    {
        $method = new \ReflectionMethod(MineScreen::class, 'boardChrome');
        $method->setAccessible(true);

        /** @var array<string, mixed> $chrome */
        $chrome = $method->invoke(app(MineScreen::class), $payload);

        return $chrome;
    }

    /**
     * The smallest payload {@see MineScreen::boardChrome()} can run against
     * — only the keys its own `hint` guard and card-detail panel read.
     * Built by hand, deliberately NOT through {@see self::payloadFor()}:
     * that helper's `sort`/`grouping` are whatever the reader's stored
     * preference happens to resolve to on a real request, and this method
     * exists precisely to drive `board-hint.blade.php`'s own three
     * REACHABLE conditions (`canEdit`, the order, the grouping)
     * independently of one another and of any stored state — see this
     * file's own "boardChrome" section header for why the fourth
     * (`$view === 'board'`) is proven elsewhere instead.
     *
     * @param bool $canEdit
     * @param TaskSort $sort
     * @param TaskGrouping $grouping
     * @return array<string, mixed>
     */
    private function boardChromePayload(bool $canEdit, TaskSort $sort, TaskGrouping $grouping): array
    {
        return [
            'canEdit' => $canEdit,
            'sort' => $sort,
            'grouping' => $grouping,
            // Present so the `details` half of boardChrome() has something
            // to walk, matching what `/mine` actually offers — not what
            // any of the five `hint` tests above assert on.
            'cardDetailChoices' => BoardPreference::DETAILS_ACROSS_SPACES,
            'cardDetails' => [],
            'cardEveryone' => [],
            'canSetDefault' => false,
        ];
    }

    /**
     * `MineScreen::calendarChrome()`, invoked directly — {@see self::invokeBoardChrome()}'s
     * own idiom, for the identical reason: `chrome()` only ever calls it
     * once `$view === 'calendar'`, which every other test in this file's own
     * fixture (`$this->payloadFor()`) never renders.
     *
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    private function invokeCalendarChrome(array $payload): array
    {
        $method = new \ReflectionMethod(MineScreen::class, 'calendarChrome');
        $method->setAccessible(true);

        /** @var array<string, mixed> $chrome */
        $chrome = $method->invoke(app(MineScreen::class), $payload);

        return $chrome;
    }

    /**
     * The smallest payload {@see MineScreen::calendarChrome()} can run
     * against — {@see self::boardChromePayload()}'s own twin, built by hand
     * for the identical reason: a real request's `detailChoices`/`everyone`/`canEdit`
     * are always the same three values on `/mine` (`canSetDefault` is
     * hard-`false`, `canEdit` is hard-`true`), so driving `everyone`'s or
     * `nav.hint`'s own branches needs a payload this helper's caller
     * overrides afterwards, exactly as
     * {@see self::test_calendar_everyone_names_the_whole_catalogue_including_assignee()}
     * and {@see self::test_calendar_chrome_nav_hint_is_null_when_the_reader_cannot_edit()}
     * do.
     *
     * @param CalendarWindow $calendar A REAL window — `switchTo()`,
     *        `previous()`, `next()`, `current()` and `label()` all run.
     * @return array<string, mixed>
     */
    private function calendarChromePayload(CalendarWindow $calendar): array
    {
        return [
            'calendar' => $calendar,
            'detailChoices' => CalendarPreference::DETAILS_ACROSS_SPACES,
            'canSetDefault' => false,
            'everyone' => [],
            'canEdit' => true,
        ];
    }

    /**
     * A templated custom field on the reader's own board — the only kind
     * this page ever draws a column for.
     *
     * @param string $name
     * @return int The field's id.
     */
    private function seedTemplatedField(string $name): int
    {
        TenantContext::actIn($this->workspaceA);

        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'name' => $name,
            'client_token' => sprintf('mine-screen-field-%s', uniqid('', true)),
            'type' => 'text',
            // ⚠️ NO tenant_id — Rls::protect() defaults it to the active
            // tenant and the INSERT policy refuses anything else, the same
            // rule SpaceTabs::set()'s own comment states.
            'template_key' => 'effort_' . uniqid(''),
            'rank' => 'f00001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        return $fieldId;
    }

    /**
     * `$count` top-level tasks on the reader's own personal board, each
     * assigned to them — {@see \Tests\Tasks\MinePageReactTest}'s own
     * `seedTask()` shape (both the `tasks` row and the `space_links` row a
     * real board task carries), restated rather than shared because that
     * one is `private` on a different class.
     *
     * @param int $count
     * @return void
     */
    private function seedOwnTasks(int $count): void
    {
        TenantContext::actIn($this->workspaceA);

        for ($i = 0; $i < $count; $i++) {
            $id = (int) DB::table('tasks')->insertGetId([
                'space_id' => $this->personalSpaceId,
                'title' => 'Mine screen fixture task ' . ($i + 1),
                'created_by' => (int) $this->reader->id,
                'assigned_to' => (int) $this->reader->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('space_links')->insert([
                'task_id' => $id,
                'space_id' => $this->personalSpaceId,
                'rank' => sprintf('a%05d', $i + 1),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => (int) $this->reader->id,
            ]);
        }

        app(TaskAccessService::class)->flush();
    }

    /**
     * One home-linked task on `$spaceId`, whoever's board it is — the
     * general form of {@see self::seedOwnTasks()}, parametrised by space
     * rather than hard-coded to `$this->personalSpaceId`, so a caller can
     * seed a row on a DIFFERENT workspace's personal board too. The caller
     * is responsible for `TenantContext::actIn()`-ing the right workspace
     * first, exactly as {@see self::seedOwnTasks()} does for its own.
     *
     * @param int $spaceId
     * @param int $createdBy
     * @return int The task's id.
     */
    private function seedTaskOnBoard(int $spaceId, int $createdBy): int
    {
        $id = (int) DB::table('tasks')->insertGetId([
            'space_id' => $spaceId,
            'title' => 'Mine screen fixture cross-workspace task',
            'created_by' => $createdBy,
            'assigned_to' => $createdBy,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $id,
            'space_id' => $spaceId,
            'rank' => 'a00001',
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $createdBy,
        ]);

        return $id;
    }

    /**
     * `MineScreen::columns()`'s own return, normalised to an
     * `{identity, label, hidden}` shape — `class` in place of `key` for the
     * one locked column, which carries no `data-col` on the wire either.
     * ⚠️ USED TO BE COMPARED AGAINST A `extractBladeColumns()` DOM SCRAPE OF
     * THE SAME PAGE'S BLADE RENDER — that helper, and the second rendering
     * it read, are both gone; see
     * {@see self::test_the_column_plan_includes_the_field_workspace_and_locked_name_columns_in_the_stored_order()}'s
     * own docblock. This normalisation survives on its own: the shape is
     * still the convenient one for the hand-specified identity/order/hidden
     * assertions that test makes.
     *
     * @param array<int, array<string, mixed>> $columns
     * @return array<int, array{identity: string, label: string, hidden: bool}>
     */
    private function reactColumns(array $columns): array
    {
        return array_map(static fn (array $column): array => [
            'identity' => $column['locked'] ? $column['class'] : $column['key'],
            'label' => $column['label'],
            'hidden' => $column['hidden'],
        ], $columns);
    }
}
