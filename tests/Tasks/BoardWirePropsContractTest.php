<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Board\BoardWireData;
use App\Services\Mine\MineScreen;
use App\Services\MineWire;
use App\Services\MyTaskWindow;
use App\Services\SectionDuplicator;
use App\Services\SpaceMast;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\IgnoreFirstLoad;
use Inertia\OptionalProp;
use Tests\TestCase;

/**
 * `BoardWireData` + `MineWire::forView()` over a REAL `GET /spaces/{space}`
 * response — the twin of {@see MineWirePropsContractTest}, asked of the board
 * instead of `/mine`.
 *
 * ⚠️ IT EXISTS BECAUSE EVERY WAY THE BOARD CAN GET THIS WRONG IS SILENT.
 * `MineWire::commonProps()` fills a missing common key with
 * `$data[$key] ?? null` (`MineWire.php:1458`) and every other read of `$data`
 * is `?? []`/`?? null`, so a board caller that omits a key gets a complete,
 * non-fatal, WRONG payload. There is no exception to catch, no 500 to notice
 * and — until this file — nothing in the tree that fails. Three of those
 * silences are the reason this suite is written before anything can flip:
 *
 *   1. **`editableSpaceIds`** — {@see \App\Services\MineWire::rowFor()} decides
 *      a row's write rights with
 *      `in_array($task->space_id, $ctx['editableSpaceIds'], true)`
 *      (`MineWire.php:3643`). Default `[]` and EVERY row on the board comes
 *      back `canEdit: false`: a whole board read-only, drawn plausibly, with
 *      no failing test anywhere.
 *      {@see self::test_every_row_is_editable_for_a_reader_who_may_write_this_board()}
 *      is that defect, and it is written so that removing
 *      `BoardWireData`'s one line makes it fail loudly rather than subtly.
 *   2. **`byArea`** — the board's lanes under section grouping.
 *      {@see \App\Services\MineWire::boardLanes()} reads
 *      `MineArea::fromSections($data['byArea'] ?? [], …)` at `:2623` (live
 *      code — the design doc's §1a claim that `byArea` is "not read at all" is
 *      wrong), so the default is a board with NO COLUMNS.
 *   3. **`colourMap`** — every choice-field chip's colour on all three hosts.
 *      The Blade board has these today (`board.blade.php:128` rebuilds the map
 *      itself; `field-cell.blade.php:28-44` derives the same colours from the
 *      field definition), so `[]` is a regression, not the parity §1a assumes.
 *
 * ⚠️ AND IT READS `props.ts` RATHER THAN A KEY LIST OF ITS OWN, exactly as
 * {@see MineWirePropsContractTest} does and for the same reason: `vite build`
 * never reaches that file (nothing imports it yet) and vitest does not
 * typecheck, so a required key the board never sends is invisible to every
 * other suite in the repo. The parsing below is a deliberate copy of that
 * test's `declared()`/`braced()`/`topLevelSegments()`/`propsSource()` — copied
 * rather than extracted, because extracting would edit a file two other
 * conversions already depend on for a change neither of them asked for.
 *
 * ⚠️ WHAT THIS DOES **NOT** DO, AND ON PURPOSE: it does not walk the nested
 * shapes the way `MineWirePropsContractTest::walk()` does. Every nested shape
 * on this wire is built by the SAME `MineWire` methods that test already
 * covers over `/mine`'s fixture — the board changes what goes IN, never how a
 * row, a lane or a chip is shaped — so a second 900-line walk would re-assert
 * `/mine`'s own contract under a board's name. What is board-specific is the
 * TOP-LEVEL key set (which keys exist at all, and of what type), which is
 * exactly what {@see self::assertViewAgrees()} pins, on all four views.
 *
 * ⚠️ **IT READS THE LIVE INERTIA RESPONSE NOW.** Until the flip
 * `SpaceController::show()` returned `view('app.space', …)` and this file took
 * that array off `$response->original`, ran it through `BoardWireData::for()`
 * and `MineWire::forView()` ITSELF, and asserted over what its own two calls
 * produced. The method calls both of those now and answers Inertia, so
 * {@see self::viewData()} reads `inertiaProps()` and every assertion below is
 * made against a payload the server really sent — including the two dozen that
 * had never once run against one. What that cost is named at each site: three
 * tests used the controller's INTERNAL keys (`viewTabsWithout`, `promoted`,
 * `duplicateSpaces` as models) or called {@see MineScreen::chrome()} with an
 * argument omitted, and neither is reachable through a response.
 *
 * ⚠️ AND THE RESPONSE IS FOUR BUNDLES, OF WHICH `props.ts` DECLARES ONE.
 * Inertia's shared props ({@see self::SHARED_PROPS}), the wire,
 * {@see self::CHROME_PROPS} and {@see self::APP_SCREEN_PROPS} arrive in one
 * array; {@see self::wireFor()} SUBTRACTS the three that are not the wire
 * rather than `props.ts` being widened to admit them, because widening that
 * file would declare away exactly the missing keys this suite exists to catch.
 *
 * ⚠️ THE BOARD IS WINDOWED FOR `list` AND `board` SINCE THE FLIP, and the
 * paragraph that used to stand here said the opposite. `SpaceController::show()`
 * now builds a {@see \App\Services\MyTaskWindow} for
 * {@see MineWire::PAGED_VIEWS} and hands it to both `BoardWireData::for()` and
 * `forView()`; `calendar` and `timeline` get none (`b4917889`). This file's
 * fixture is five cards — far short of `MineWire::PAGE_SIZE` — so every view
 * here still reports `cursor: null`, `hasMore: false` and a counted `total`,
 * which is what {@see self::test_a_board_smaller_than_a_page_reports_the_whole_set_honestly()}
 * asserts. A board big enough to page is {@see BoardPagingTest}'s fixture and
 * the cursor, the ceiling and the display cap are its subject, not this one's.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=board php vendor/bin/phpunit tests/Tasks/BoardWirePropsContractTest.php
 */
final class BoardWirePropsContractTest extends TestCase
{
    /** Where the declaration lives — the same file `/mine`'s own contract reads. */
    private const PROPS_FILE = 'resources/js/web/app/mine/props.ts';

    /**
     * Inertia's own shared props — `HandleInertiaRequests::share()`'s five
     * plus the framework's `errors`. They ride on EVERY Inertia response in
     * the app and are no part of what a board sends, so they are subtracted
     * before the wire is compared against `props.ts`.
     */
    private const SHARED_PROPS = ['errors', 'reader', 'locale', 'chrome', 'settings', 'live', 'mineFlags'];

    /**
     * {@see MineScreen::chrome()}'s fourteen, added to the payload with `+=`
     * AFTER `forView()` returns — page chrome, deliberately not wire keys
     * (`SpaceController::show()`'s own note: none of it may enter
     * `MineWire::COMMON_KEYS` and ride on every page of a scroll).
     */
    private const CHROME_PROPS = [
        'mast', 'tabs', 'notices', 'columns', 'columnsChrome', 'emptyText', 'truncatedNote',
        'lensNote', 'schedule', 'boardChrome', 'calendarChrome', 'timelineChrome', 'toolbarChrome',
        'duplicateSpaces',
    ];

    /**
     * {@see \App\Http\Controllers\Concerns\RendersAppScreen::appScreen()}'s
     * own — `bodyClass` deliberately excluded, see {@see self::wireFor()}.
     */
    private const APP_SCREEN_PROPS = ['title', 'url', 'flash', 'appShell'];

    /** Which interface types each view's whole response. */
    private const PROPS_INTERFACE = [
        'list' => 'MineListProps',
        'board' => 'MineBoardProps',
        'calendar' => 'MineCalendarProps',
        'timeline' => 'MineTimelineProps',
    ];

    /**
     * The eight `COMMON_KEYS` `SpaceController::show()`'s 59-key view array
     * does not produce, each with the PHP type a board must answer with. Every
     * one is a REQUIRED field of `MineCommonProps` (`props.ts:1146`+), so a
     * `null` from `commonProps()`'s own `?? null` is a type error even where
     * it is harmless at runtime.
     *
     * @var array<string, string>
     */
    private const MISSING_COMMON = [
        'scope' => 'string',
        'editableSpaceIds' => 'array',
        'spaces' => 'array',
        'workspaceColumn' => 'boolean',
        'workspaces' => 'array',
        'workspaceLens' => 'NULL',
        'rememberSpaceId' => 'integer',
        'mineLabels' => 'array',
    ];

    private User $reader;
    private User $viewer;
    private int $workspace = 0;
    private int $boardId = 0;
    private int $backlogId = 0;
    private int $doingId = 0;
    private int $statusFieldId = 0;
    private int $rank = 0;

    /**
     * The promoted pair {@see self::seedWork()} builds: a parent the reader is
     * NOT assigned and a child they ARE, so that `?assignee=<reader>` drops
     * one and keeps the other. Recorded because the flip merged the promoted
     * rows into `tasks` before the response leaves the controller — there is
     * no `promoted` key left to read the id back off.
     */
    private int $promotedParentId = 0;
    private int $promotedChildId = 0;

    /** props.ts with its comments stripped, read once. */
    private ?string $propsSource = null;

    protected function setUp(): void
    {
        parent::setUp();

        // SeedTasksDemoSpace runs on every authenticated GET and would give
        // each reader a demo board nobody asked this fixture to seed.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'boardwire_reader',
            'email' => 'boardwire.reader@example.test',
            'full_name' => 'Board Wire Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $viewerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'boardwire_viewer',
            'email' => 'boardwire.viewer@example.test',
            'full_name' => 'Board Wire Viewer',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->workspace = $provisioner->workspace('Board Wire Org', ownerId: $readerId);
        $provisioner->addMember($this->workspace, $viewerId);

        $this->reader = User::findOrFail($readerId);
        $this->viewer = User::findOrFail($viewerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        // ⚠️ A **PRIVATE** BOARD, AND THAT IS WHAT MAKES THE VIEWER ARM REAL.
        // `TaskAccessService::roleIn()` (`:216-220`) hands anybody who reaches
        // a board only because it is module-visible the EDITOR role, so a
        // `tenant`-visible board would answer `canEdit: true` for both people
        // here and the read-only half of this suite would prove nothing.
        // Membership-only visibility plus an explicit `viewer` grant is the one
        // arrangement where `strongestGrantedRole()` is what answers.
        $this->boardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Marketing site',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $readerId,
            'created_by' => $readerId,
            'updated_by' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            [
                'space_id' => $this->boardId,
                'user_id' => $readerId,
                'role' => SpaceMember::ROLE_OWNER,
                'created_by' => $readerId,
                'created_at' => now(),
            ],
            [
                'space_id' => $this->boardId,
                'user_id' => $viewerId,
                'role' => SpaceMember::ROLE_VIEWER,
                'created_by' => $readerId,
                'created_at' => now(),
            ],
        ]);

        $this->seedVocabulary();
        $this->seedWork();

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The trap. §7d of the design: "the one thing that cannot be deferred".
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ THE HEADLINE. A reader who may write this board must get rows that say
     * so — on the board AND on the list, because `rowFor()` is shared and a
     * suite that checked one view would leave the other free to regress.
     *
     * ⚠️ IT ASSERTS THE BOARD-LEVEL KEY **AND** EVERY ROW, because the two can
     * come apart: shipping `editableSpaceIds` while `rowFor()` compared it
     * against the wrong id (a string `'13'` against an int `13` — `in_array`
     * is called with `strict: true` at `MineWire.php:3643`) would pass a
     * key-only assertion and still render the board read-only.
     */
    public function test_every_row_is_editable_for_a_reader_who_may_write_this_board(): void
    {
        foreach (['board', 'list'] as $view) {
            $wire = $this->wireFor($view, $this->reader);

            $this->assertSame(
                [$this->boardId],
                $wire['editableSpaceIds'],
                "?view={$view}: an editor's own board must be the one entry in editableSpaceIds."
            );
            $this->assertTrue($wire['canEdit'], "?view={$view}: the page-wide fallback must agree with it.");

            $rows = $wire['tasks'];
            $this->assertNotSame([], $rows, "?view={$view}: the fixture shipped no rows — nothing below proves anything.");

            foreach ($rows as $row) {
                $this->assertTrue(
                    $row['canEdit'] ?? false,
                    "?view={$view}: row {$row['id']} came back canEdit: false for an EDITOR of this board. "
                    . 'MineWire::rowFor() reads $ctx[\'editableSpaceIds\'] (MineWire.php:3643); '
                    . 'BoardWireData::for() is what fills it, and without it every row on every '
                    . 'board is silently read-only with nothing else in the tree failing.'
                );
            }
        }
    }

    /**
     * The other direction, and it is not decoration: a test that only ever
     * asserted `canEdit: true` would also pass against a `BoardWireData` that
     * hard-coded `[$spaceId]` regardless of the reader's role — which is a
     * viewer shown drag grips and inline editors whose every write 403s.
     */
    public function test_a_viewer_gets_no_editable_space_ids_and_no_editable_row(): void
    {
        $wire = $this->wireFor('board', $this->viewer);

        $this->assertFalse($wire['canEdit'], 'the fixture\'s viewer must not have board-wide edit rights.');
        $this->assertSame([], $wire['editableSpaceIds']);

        $this->assertNotSame([], $wire['tasks'], 'a viewer must still SEE the board, or this proves nothing.');

        foreach ($wire['tasks'] as $row) {
            $this->assertFalse(
                $row['canEdit'] ?? false,
                "row {$row['id']} is editable for a viewer — editableSpaceIds must follow the reader's role, not the board's id."
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // The other seven of the eight, plus the three silent non-common ones.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Each of the eight keys `SpaceController::show()` does not produce, with
     * a DEFINED value of the right type on every one of the four views —
     * never `commonProps()`'s `?? null`, which `props.ts` types as an error
     * for all eight and which for `rememberSpaceId` is also a wrong WRITE
     * (`Mine.tsx:318` POSTs it to `/preferences/view` on every load).
     */
    public function test_the_eight_missing_common_keys_are_answered_on_every_view(): void
    {
        foreach (array_keys(self::PROPS_INTERFACE) as $view) {
            $wire = $this->wireFor($view, $this->reader);

            foreach (self::MISSING_COMMON as $key => $type) {
                $this->assertArrayHasKey($key, $wire, "?view={$view}: {$key} is not on the wire at all.");
                $this->assertSame(
                    $type,
                    gettype($wire[$key]),
                    "?view={$view}: {$key} came back " . gettype($wire[$key]) . " rather than {$type}. "
                    . 'MineWire::commonProps() defaults a missing common key to null (MineWire.php:1458), '
                    . 'so this is what an unfilled key looks like.'
                );
            }
        }
    }

    /**
     * `rememberSpaceId` is THIS board, not the reader's personal one and not
     * `0`. It is the only one of the eight whose wrong value writes to the
     * database rather than merely rendering wrong: `Mine.tsx:318` POSTs it to
     * `/preferences/view` on every load, so a board `0` (what `(int) null`
     * gives) or a personal-board id silently files this board's filters, order
     * and grouping against another row.
     */
    public function test_remember_space_id_is_this_board(): void
    {
        foreach (array_keys(self::PROPS_INTERFACE) as $view) {
            $wire = $this->wireFor($view, $this->reader);

            $this->assertSame(
                $this->boardId,
                $wire['rememberSpaceId'],
                "?view={$view}: the reader's stored view preference for this board is keyed on this id."
            );
        }
    }

    /**
     * `spaces` is the board itself, in the shape `completeSpaces()` produces —
     * and the assertion is as much about the INPUT as the output: the design
     * doc's §1c suggests an associative array, which
     * `MineWire::completeSpaces()` (`:1712-1722`, property access) would fatal
     * on. A `TypeError` in a service `/mine` also runs is not a failure a board
     * flip may discover in production.
     */
    public function test_spaces_carries_this_board_and_survives_complete_spaces(): void
    {
        $wire = $this->wireFor('list', $this->reader);

        $this->assertSame(
            [$this->boardId],
            array_column($wire['spaces'], 'id'),
            'a single-board response names exactly its own board.'
        );
        $this->assertSame('Marketing site', $wire['spaces'][0]['name']);
        $this->assertArrayHasKey('tenant_id', $wire['spaces'][0]);
        $this->assertArrayNotHasKey(
            'personal',
            $wire['spaces'][0],
            'a shared board must not be stamped personal — completeSpaces() omits the key on false.'
        );

        // `space` is the same board, slimmed — the key every host falls back to
        // when `spaces` misses (`TimelineHost.tsx:1068`).
        $this->assertSame($this->boardId, $wire['space']['id']);

        // ⚠️ AND OVER A BOARD WITH NO ROWS, WHICH IS THE ONLY CASE THAT PROVES
        // THE ADAPTER FILLS IT. `MineWire::completeSpaces()` recovers a board
        // from the kept rows themselves (`:1740-1760`), so on a board that has
        // cards the catalogue comes out right WHETHER OR NOT the caller seeded
        // it — an assertion over the populated board alone passes with
        // `BoardWireData`'s `spaces` line deleted, measured. Narrow the board
        // to nothing and the seed is the only thing left that can name it,
        // which is what an empty board, a filtered-to-nothing board and a
        // reader who may see none of its rows all reach.
        $empty = $this->wireFor('list', $this->reader, '&q=nothingonthisboardmatchesthis');

        $this->assertSame([], $empty['tasks'], 'the fixture did not actually empty the board.');
        $this->assertSame(
            [$this->boardId],
            array_column($empty['spaces'], 'id'),
            'an empty board must still name itself in `spaces` — `ListHost.tsx:403` does '
            . '`page.spaces.map(...)` with no guard, and nothing else on the response can supply it.'
        );
    }

    /**
     * `assignedGroup` is a documented EMPTY arm. A board is one board:
     * everything on it is already in `tasks`, which is why
     * `board.blade.php:642`, `list.blade.php:1100` and `timeline.blade.php:331`
     * all gate on `!empty($assignedGroup)`.
     *
     * ⚠️ THIS PINS THE WIRE'S ANSWER, NOT `BoardWireData`'s LINE, AND THE
     * DIFFERENCE IS MEASURED. Deleting the adapter's `assignedGroup` line
     * leaves this test green: `commonProps()` composes `assignedSummary` from
     * `$data['assignedGroup']['label'] ?? ''` and the kept `$assigned` array
     * (`MineWire.php:1569-1585`), and `listProps()` builds
     * `['tasks' => rowsFor([])]` either way — so the key's absence and its
     * documented-empty presence produce byte-identical output. The design
     * doc's §1a instruction "do NOT omit the key: `assignedSummary` is
     * required" is therefore right about the requirement and wrong about what
     * satisfies it. The adapter keeps the line as a statement of the board's
     * own answer; what must not regress is the summary below.
     */
    public function test_the_assigned_arm_is_present_and_empty(): void
    {
        $wire = $this->wireFor('list', $this->reader);

        $this->assertSame(
            ['label' => '', 'count' => 0, 'total' => 0],
            $wire['assignedSummary'],
            'a board has one arm; the second must state itself as empty rather than as unknown.'
        );
        $this->assertSame([], $wire['assignedGroup']['tasks']);
        $this->assertSame(count($wire['tasks']), $wire['ownSummary']['count']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // pickerSpaceId — the fourth silent default, and the second that writes.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ THE SECOND HEADLINE. `pickerSpaceId` is supplied by NOBODY on a board:
     * `MyTasksController.php:1285` sets it to the reader's personal board and
     * `SpaceController` never sets it at all, because every Blade site that
     * reads it is written as `!isset($pickerSpaceId)` (`card.blade.php:249`,
     * `list-row.blade.php:71`, `list-subtree.blade.php:75,548`) and a board
     * has always been the "unset" side of that test.
     *
     * `MineWire` reads it at `:2046` (list) and `:2728` (board) as
     * `$data['pickerSpaceId'] ?? null` and it is in `PROPS_BY_VIEW` for both
     * — so an unfilled board puts a well-typed `null` on the wire
     * (`props.ts:1356,1557` say `number | null`) and NOTHING FAILS. In the
     * browser `ListHost.tsx:1838,1853` and `BoardHost.tsx:811,815,984` spend
     * it as `page.pickerSpaceId ?? 0`: the space a NEW SECTION and a NEW TASK
     * are composed into. A board that shipped `null` would post both against
     * space `0`.
     *
     * ⚠️ BOTH VIEWS THAT DECLARE IT, because they are two separate lines in
     * `MineWire` (`listProps()` and `boardProps()`) and two separate
     * interfaces in `props.ts` — threading one and not the other is a live
     * shape of this mistake.
     */
    public function test_the_pickers_and_the_composers_are_pointed_at_this_board(): void
    {
        foreach (['list', 'board'] as $view) {
            $wire = $this->wireFor($view, $this->reader);

            $this->assertSame(
                $this->boardId,
                $wire['pickerSpaceId'],
                "?view={$view}: pickerSpaceId came back " . var_export($wire['pickerSpaceId'], true)
                . ". `null` is what MineWire's own `?? null` produces, and ListHost.tsx:1838,1853 / "
                . 'BoardHost.tsx:811,815,984 turn it into `?? 0` — a board composing sections and tasks '
                . 'into space 0.'
            );
        }
    }

    /**
     * `mineLabelIds` — the id half of the personal-label overlay
     * `mineLabels` above is the vocabulary for
     * ({@see \App\Services\Mine\MineVocabulary}`:361`: "the wire needs
     * both"). `MineWire::rowContext()` reads it at `:3976` and spends it per
     * row at `:4011`; a board has no overlay, so `[]` is correct.
     *
     * ⚠️ IT USED TO BE ASSERTED AT `BoardWireData::for()`'s OWN BOUNDARY, AND
     * THE FLIP TOOK THAT BOUNDARY AWAY. The adapter's input is
     * `SpaceController::show()`'s 59-key array with a live `Space` under
     * `space` (`BoardWireData.php:151-160` throws without one); while the
     * method returned `view('app.space', …)` a test could take that array off
     * the response, and now that the method calls the adapter itself there is
     * no supported way to obtain it — the response carries the adapter's
     * OUTPUT. So the `mineLabelIds` half, which the adapter's own comment
     * measures as changing no byte of the response ("deleting this line
     * changes no byte"), has no live anchor left and is not asserted here.
     * See this batch's report: the proposal is that `BoardWireData`'s own unit
     * test owns the stated-empty pair, not a page test.
     *
     * ⚠️ WHAT THE RESPONSE CAN STILL PROVE IS ASSERTED, AND IT IS THE HALF
     * THAT MATTERS. `mineLabels` IS a wire key, and the per-row half is
     * observable in the one direction that counts: `TaskWireRow` emits a row's
     * `mineLabelIds` only when the row has some, so a board — which has no
     * personal-label overlay at all — must ship no row carrying the key. A
     * board that started resolving somebody's personal labels would show up
     * here, which the old boundary assertion could not have seen either.
     */
    public function test_the_personal_label_overlay_is_empty_on_a_board(): void
    {
        $wire = $this->wireFor('list', $this->reader);

        $this->assertSame(
            [],
            $wire['mineLabels'],
            'a board has no personal-label overlay — the vocabulary half must be empty rather than absent.'
        );

        $this->assertNotSame([], $wire['tasks'], 'the fixture shipped no rows, so the loop below proves nothing.');

        foreach ($wire['tasks'] as $row) {
            $this->assertArrayNotHasKey(
                'mineLabelIds',
                $row,
                "row {$row['id']} carries a personal-label overlay on a BOARD. MineWire::rowContext() reads "
                . '$data[\'mineLabelIds\'] (MineWire.php:3976) and spends it per row at :4011; a board fills '
                . 'it empty, and TaskWireRow omits the key on a row that has none.'
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // MineScreen::chrome()'s $viewTabsWithout and savedViews.endpoint.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `SpaceController.php:992` computes `SpaceTabs::hiddenIn($tabs)` and
     * hands it to Blade as `viewTabsWithout`; `space.blade.php` puts it in
     * scope and BOTH `app.partials.view-switch` and
     * `app.partials.saved-views` read it. `MineScreen` had it nowhere —
     * `tabs()` hard-coded the literal `['activity']` and `savedViewsChrome()`
     * hard-coded `unavailable => false` — so a board rendering this chrome
     * would draw every view its owner has turned OFF, and offer a saved view
     * pointing at one of them as a live link.
     *
     * ⚠️ THE ROW IS THE HALF THAT SILENTLY LOSES WORK. Pressing an
     * unavailable row asks for `?view=timeline` on a board with no Timeline,
     * which `SpaceController::show()` answers with a redirect to the BARE
     * board — so every filter, order and grouping the row was saved for is
     * dropped without a word. `saved-views.blade.php:255-256` draws that row
     * as an `<a>` with no `href` for exactly this reason, and
     * `props.ts:2044` already declares `href` as `null` exactly when
     * `unavailable`.
     *
     * ⚠️ BOTH DIRECTIONS IN ONE TEST, like the base-path test above: the
     * control arm must still get the full strip and a live row, or a builder
     * that simply greyed everything would pass.
     *
     * ⚠️ AND THE CONTROL ARM IS THE SAME BOARD BEFORE IT HID ANYTHING, WHICH
     * IS THE FLIP'S OWN IMPROVEMENT. It used to be a second
     * `MineScreen::chrome()` call with the `$viewTabsWithout` argument omitted
     * — a builder asked what it does when a caller passes nothing. A live
     * response has no such argument to omit, so the control is a real `GET` of
     * this board while every tab is still on: the strip and the picker are
     * then proven to CHANGE with the board's own setting, which is the claim,
     * rather than proven to change with a parameter.
     */
    public function test_a_boards_own_hidden_tabs_reach_the_strip_and_grey_the_rows_that_name_them(): void
    {
        TenantContext::actIn($this->workspace);

        $offRow = $this->seedSavedView('Old roadmap', 'timeline');
        $liveRow = $this->seedSavedView('Everything', 'list');

        $spaceUrl = SpacePath::for($this->boardId, 'Marketing site');

        // ─ The control arm, FIRST: nothing hidden yet.
        $control = $this->chromeFor('list', $this->reader);

        $this->assertContains(
            'timeline',
            array_column($control['tabs']['items'], 'key'),
            'the control arm has hidden nothing and still lost Timeline — the default has drifted.'
        );

        $controlRows = $this->savedViewRows($control);

        $this->assertFalse(
            $controlRows[$offRow]['unavailable'],
            'the control arm has hidden no view and greyed one anyway — `/mine`, which never hides a view, '
            . 'would start greying rows it must never grey.'
        );
        $this->assertIsString($controlRows[$offRow]['href']);

        // ─ The board's owner turns Timeline off — notes, files and activity
        //   stay, which is what makes the strip assertion below two-sided.
        TenantContext::actIn($this->workspace);
        app(SpaceTabs::class)->set($this->boardId, ['notes', 'files', 'activity'], (int) $this->reader->id);

        // The INPUT is real — `SpaceTabs::hiddenIn()` is asked the same
        // question `SpaceController::show()` asks before it builds the chrome,
        // so a fixture that failed to hide anything cannot pass as a strip
        // that failed to draw it.
        $this->assertContains(
            'timeline',
            app(SpaceTabs::class)->hiddenFor($this->boardId),
            'the board does not report Timeline as hidden; the fixture, not the code, is wrong.'
        );

        $chrome = $this->chromeFor('list', $this->reader);

        $keys = array_column($chrome['tabs']['items'], 'key');

        $this->assertNotContains(
            'timeline',
            $keys,
            'the board turned Timeline off and the React strip drew it anyway — MineScreen::tabs() is still '
            . 'hard-coding its own $without.'
        );
        $this->assertContains(
            'activity',
            $keys,
            "a board DOES offer Activity — only /mine never does, and only because it has no board to ask. "
            . 'Carrying /mine\'s literal onto a board would hide a tab the board offers.'
        );

        $rows = $this->savedViewRows($chrome);

        $this->assertArrayHasKey($offRow, $rows, 'the saved view naming the hidden view is not in the picker at all.');
        $this->assertArrayHasKey($liveRow, $rows);

        $this->assertTrue(
            $rows[$offRow]['unavailable'],
            'a saved view naming a screen this board turned off must be marked unavailable — '
            . 'saved-views.blade.php:140 greys it today.'
        );
        $this->assertNull(
            $rows[$offRow]['href'],
            'and must carry NO href: props.ts:2044 declares `null` exactly when unavailable, and a live link '
            . 'here redirects to the bare board, dropping every filter the row was saved for.'
        );

        $this->assertFalse($rows[$liveRow]['unavailable'], 'the row naming a view that IS offered stays openable.');
        $this->assertIsString($rows[$liveRow]['href']);
        $this->assertStringStartsWith($spaceUrl, $rows[$liveRow]['href']);
    }

    /**
     * The saved-view picker's rows off a chrome bundle, keyed by id.
     *
     * @param array<string, mixed> $chrome
     * @return array<int, array<string, mixed>>
     */
    private function savedViewRows(array $chrome): array
    {
        $rows = [];

        foreach ($chrome['toolbarChrome']['savedViews']['rows'] ?? [] as $row) {
            $rows[(int) $row['id']] = $row;
        }

        $this->assertNotSame([], $rows, 'the saved-view picker drew no rows at all.');

        return $rows;
    }

    /**
     * `useSavedViews.ts:71` hard-codes `const ENDPOINT = '/mine/views'`, and
     * the board's three acts are a SEPARATE ROUTE FAMILY —
     * `routes/app.php:2030,2037,2041` against `:2053,2056,2060`, whose own
     * note says why ("/tasks/mine and the personal board's own page post the
     * same space id for the same admin, so with one family the only thing
     * separating the two pickers was which Blade template rendered a
     * data-saved-scope attribute"). `saved-views.blade.php:160` already forks
     * on exactly this and states the rule: "THE ENDPOINT IS THE SURFACE …
     * the page states which one it posts to, and the script never infers it."
     *
     * A board left on the client's constant would post its arrangements to
     * `storeMine()`, which resolves the space through `personalId()` — the
     * row would be written against the reader's PERSONAL board and never
     * appear in the picker that saved it.
     *
     * ⚠️ AND THE SLUG FORM IS PROVEN TO ROUTE, NOT ASSUMED. The endpoint is
     * derived from the page's own address, so a board's is
     * `/spaces/13-marketing-site/views` where `saved-views.blade.php:160`
     * writes the bare `/spaces/13/views`. Both match
     * {@see \App\Support\SpacePath}::PATTERN and both reach the same action
     * — the router is asked here rather than trusted.
     */
    public function test_the_saved_views_endpoint_names_the_surface_the_picker_posts_to(): void
    {
        $spaceUrl = SpacePath::for($this->boardId, 'Marketing site');

        $endpoint = $this->chromeFor('list', $this->reader)['toolbarChrome']['savedViews']['endpoint'];

        $this->assertSame(
            $spaceUrl . '/views',
            $endpoint,
            'a board must post to its own route family; /mine/views files the row against the reader\'s '
            . 'personal board through SavedViewController::personalId().'
        );

        // ⚠️ AND `/mine` IS ASKED, RATHER THAN A `chrome()` CALL WITH THE
        // ARGUMENT OMITTED. The claim is about two SURFACES, not about a
        // builder's default, and since the flip both surfaces answer through
        // the route — so the control arm is the real one.
        $this->assertSame(
            '/mine/views',
            $this->mineChrome()['toolbarChrome']['savedViews']['endpoint'],
            '/mine still posts to its own family — a board endpoint leaking onto /mine would file every '
            . 'personal arrangement against a board.'
        );

        $matched = app('router')->getRoutes()->match(Request::create($endpoint, 'POST'));

        $this->assertSame(
            'app.spaces.views.store',
            $matched->getName(),
            "POST {$endpoint} does not reach the board's own store action."
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // MineScreen::chrome()'s $duplicateSpaces — "Duplicate section"'s picker.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ THE PICKER OFFERS ONLY BOARDS THE READER MAY **WRITE**, NEVER BOARDS
     * THEY CAN SEE. `SpaceController::writableSpaces()` asks `canEdit()` about
     * every visible board and drops the ones it refuses, so a reader never
     * chooses a destination and then meets a 403 they cannot act on —
     * `section-duplicate.blade.php:42-46`'s own promise. Widening this list to
     * "every board on this page's workspace" would turn a silent guarantee
     * into a refusal a reader can walk into.
     *
     * ⚠️ BOTH DIRECTIONS, AND THE VISIBLE ARM IS WHAT MAKES IT REAL. A test
     * that only asserted the writable board is present would pass against a
     * list that simply returned everything; this fixture therefore adds a
     * board the reader can SEE (they are a member) and may NOT write (their
     * grant is `viewer`), and asserts `Space::visibleTo()` really does carry
     * it — otherwise the absence below would be proving the fixture, not the
     * filter.
     */
    public function test_the_duplicate_picker_offers_only_boards_this_reader_may_write(): void
    {
        $readOnly = $this->seedBoardTheReaderMayOnlyView();

        // ⚠️ THE WIRE'S OWN LIST, WHICH IS ONE STEP FURTHER ALONG THAN THE
        // CONTROLLER'S. It used to read `SpaceController::show()`'s
        // `duplicateSpaces` collection of `Space` models off the Blade view
        // data; the response now carries `MineScreen::duplicateDestinations()`'s
        // `{id, name}` rows built from that same collection, so the filter
        // being asserted is unchanged and the assertion is made where a reader
        // would actually meet it.
        $offered = array_column(
            $this->chromeFor('list', $this->reader)['duplicateSpaces'] ?? [],
            'id'
        );

        $visible = Space::visibleTo((int) $this->reader->id)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $this->assertContains(
            $readOnly,
            $visible,
            'the fixture\'s read-only board is not even visible to this reader — the assertion below would prove nothing.'
        );
        $this->assertContains(
            $this->boardId,
            $offered,
            'a board this reader owns must be offered as a destination; the fixture, not the filter, is wrong.'
        );
        $this->assertNotContains(
            $readOnly,
            $offered,
            'a board this reader may only VIEW was offered as a duplicate destination. '
            . 'SpaceController::writableSpaces() filters on canEdit() precisely so the picker cannot '
            . 'hand somebody a choice POST /sections/{id}/duplicate would refuse.'
        );
    }

    /**
     * The list reaches the wire, as `{id, name}`, under the same conditions
     * `SpaceController.php:960` computes it under — and `/mine`'s own control
     * arm (no list handed over at all) still gets `null`.
     *
     * ⚠️ `null` IS THE ANSWER THAT MEANS "NO DIALOG", AND `[]` IS NOT.
     * `list.blade.php:1186-1202` is the written account of the defect that
     * distinction closes: a reader whose only board is archived gets an EMPTY
     * writable list (archived boards are filtered out) and must still be shown
     * the dialog, because the picker's "New space…" entry resolves no board at
     * all. Blade asks `isset($duplicateSpaces)`; the wire asks `!== null`.
     */
    public function test_the_duplicate_destinations_reach_the_chrome_and_mine_gets_none(): void
    {
        $board = $this->chromeFor('list', $this->reader);
        $mine = $this->mineChrome();

        $this->assertNull(
            $mine['duplicateSpaces'],
            '/mine draws no duplicate dialog at all — MyTasksController never computes the list, so the '
            . 'chrome must answer null rather than the empty array a board with nowhere to copy to sends.'
        );

        $this->assertIsArray($board['duplicateSpaces'], 'a section-grouped board list must carry its own destinations.');
        $this->assertNotSame([], $board['duplicateSpaces'], 'the fixture\'s own board is writable and must be in the list.');

        foreach ($board['duplicateSpaces'] as $row) {
            $this->assertSame(
                ['id', 'name'],
                array_keys($row),
                'a destination is {id, name} and nothing else — a whole Space model on the wire would carry '
                . 'owner_user_id, visibility and the rest to anybody who can open a board.'
            );
            $this->assertIsInt($row['id']);
            $this->assertIsString($row['name']);
        }

        $this->assertContains(
            $this->boardId,
            array_column($board['duplicateSpaces'], 'id'),
            'the board being read is itself a destination — "In this space" is the dialog\'s own first row.'
        );
    }

    /**
     * ⚠️ AND THE THREE CONDITIONS ARE RE-ASKED OF THE PAYLOAD, NEVER TRUSTED
     * FROM THE CALLER. `SpaceController::show()` sets `duplicateSpaces` to an
     * EMPTY COLLECTION on every view but the section-grouped list — not to
     * nothing — so a `MineScreen` that simply mapped whatever it was handed
     * would put a duplicate dialog on the board, the calendar and the
     * timeline, all of which draw no section headings to open it from. On the
     * reading above ("empty means the dialog is drawn and there is nowhere to
     * go") that is not a cosmetic slip: it is a dialog on a page whose only
     * way into it does not exist.
     *
     * ⚠️ WHAT THE FLIP NARROWED, STATED. The old arms handed the LIST's own
     * `duplicateSpaces` to a board/timeline `chrome()` call on purpose — "a
     * caller that reached for the wrong view's value must still be refused" —
     * which a live response cannot reproduce, because the caller is now
     * `SpaceController::show()` and it passes its own view's value. What is
     * still pinned, and is the behaviour a reader meets, is that none of the
     * three pages that draw no section headings carries the destinations. The
     * re-asking itself is `MineScreen::duplicateDestinations()`'s own unit
     * ground; see this batch's report.
     */
    public function test_a_board_off_the_section_grouped_list_carries_no_destinations(): void
    {
        // The section-grouped list DOES carry them — without this the three
        // nulls below would pass just as well against a board that had lost
        // the dialog everywhere.
        $this->assertNotNull(
            $this->chromeFor('list', $this->reader)['duplicateSpaces'],
            'the section-grouped list carries no destinations either, so nothing below is a narrowing.'
        );

        foreach (['board', 'timeline', 'calendar'] as $view) {
            $this->assertNull(
                $this->chromeFor($view, $this->reader)['duplicateSpaces'],
                "?view={$view}: this page draws no section headings and therefore no way into the duplicate "
                . 'dialog, so the destinations must not be on its wire.'
            );
        }

        $this->assertNull(
            $this->chromeFor('list', $this->reader, '&group=label')['duplicateSpaces'],
            'a list grouped by something other than section has no real section headings — '
            . 'list.blade.php:1203 gates the dialog on $grouping->isSection() for exactly that reason.'
        );
    }

    /**
     * A reader who may only VIEW this board gets no dialog at all, whatever
     * list a caller hands over — `list.blade.php:1203`'s own `$canEdit` half,
     * which `SpaceController.php:962` already applies before computing one.
     */
    public function test_a_viewer_gets_no_duplicate_destinations(): void
    {
        // The owner's own list carries them, so the viewer's null below is the
        // reader's role answering and not the page having lost the dialog.
        $this->assertNotNull($this->chromeFor('list', $this->reader)['duplicateSpaces']);

        $viewer = $this->chromeFor('list', $this->viewer);

        $this->assertFalse($viewer['duplicateSpaces'] === [], 'an empty array is the dialog DRAWN with nowhere to go.');
        $this->assertNull(
            $viewer['duplicateSpaces'],
            'a reader who may only VIEW this board must get null: the dialog is gated on canEdit, and an '
            . 'empty array would draw it with "In this space" and "In a new space…" live.'
        );
    }

    /**
     * The eight boxes the dialog draws ARE the eight keys the server allows,
     * and the SERVER is the authority.
     *
     * ⚠️ THE TWO LISTS ARE IN DIFFERENT ORDERS ON PURPOSE, SO THIS COMPARES
     * SETS. `App\Services\SectionDuplicator::DETAILS` is an ALLOW-LIST — what
     * `DuplicateSectionRequest::rules()` builds one `details.<key>` rule from,
     * and what `flags()` filters by — while
     * `section-duplicate.blade.php:101-121` and its React twin are in READING
     * order ("what the task IS, then who is around it, then what hangs off
     * it"). Neither may be sorted into the other.
     *
     * ⚠️ AND A DISAGREEMENT IS SILENT IN BOTH DIRECTIONS. A key the service
     * gains and the dialog does not is a detail no reader can ask for; a key
     * the dialog offers and the service does not know is a box that is
     * validated away before `validated()` ever sees it and a copy that
     * quietly arrives without the thing the reader ticked. Nothing else in
     * the tree compares them: vitest owns one side, PHPUnit the other.
     */
    public function test_the_dialogs_eight_boxes_are_the_services_own_allow_list(): void
    {
        $source = (string) file_get_contents(
            dirname(__DIR__, 2) . '/packages/ui/components/app/mine/MineSectionDuplicate.tsx'
        );

        $block = strstr($source, 'MINE_SECTION_DUPLICATE_DETAILS');
        $this->assertIsString($block, 'MineSectionDuplicate.tsx no longer declares MINE_SECTION_DUPLICATE_DETAILS.');

        $block = substr($block, 0, (int) strpos($block, '];'));

        $this->assertSame(
            1,
            preg_match_all("/\{ key: '([a-z]+)'/", $block, $found) > 0 ? 1 : 0,
            'no detail entries were parsed out of MINE_SECTION_DUPLICATE_DETAILS — the shape changed.'
        );

        $drawn = $found[1];
        $allowed = SectionDuplicator::DETAILS;

        sort($drawn);
        sort($allowed);

        $this->assertSame(
            $allowed,
            $drawn,
            'the duplicate dialog and SectionDuplicator::DETAILS no longer offer the same eight details. '
            . 'The SERVICE is the authority: a key it allows and the dialog does not is a detail no reader '
            . 'can ask for, and a key the dialog offers and it does not know is validated away in silence.'
        );
    }

    /**
     * A board the reader can SEE and may not WRITE — a private board owned by
     * the fixture's other member, with an explicit `viewer` grant to the
     * reader. Private plus membership is the one arrangement where
     * `strongestGrantedRole()` is what answers, exactly as this fixture's own
     * board comment explains for the opposite direction.
     */
    private function seedBoardTheReaderMayOnlyView(): int
    {
        $id = (int) DB::table('spaces')->insertGetId([
            'name' => 'Legal review',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => (int) $this->viewer->id,
            'created_by' => (int) $this->viewer->id,
            'updated_by' => (int) $this->viewer->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            [
                'space_id' => $id,
                'user_id' => (int) $this->viewer->id,
                'role' => SpaceMember::ROLE_OWNER,
                'created_by' => (int) $this->viewer->id,
                'created_at' => now(),
            ],
            [
                'space_id' => $id,
                'user_id' => (int) $this->reader->id,
                'role' => SpaceMember::ROLE_VIEWER,
                'created_by' => (int) $this->viewer->id,
                'created_at' => now(),
            ],
        ]);

        app(TaskAccessService::class)->flush();

        return $id;
    }

    /**
     * One board saved view, written the way `TaskSavedViewService::forSpace()`
     * reads them back: `scope` NULL is what makes a row a BOARD view rather
     * than one of `/mine`'s.
     */
    private function seedSavedView(string $name, string $view): int
    {
        return (int) DB::table('saved_views')->insertGetId([
            'tenant_id' => $this->workspace,
            'space_id' => $this->boardId,
            'user_id' => (int) $this->reader->id,
            'created_by' => (int) $this->reader->id,
            'visibility' => 'private',
            'name' => $name,
            'view' => $view,
            'scope' => null,
            'state' => '',
            'is_default' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    // ─────────────────────────────────────────────────────────────────────
    // promoted — the one genuine shape divergence (design §1b).
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `SpaceController.php:1196` ships `promoted` BESIDE `$tasks` ("BESIDE
     * `$tasks`, NOT INSIDE IT") and `list.blade.php:117-124` merges at render
     * time; `MyTasksController` merges first (`:734-756`) and `MineWire` never
     * reads `$data['promoted']` at all. So a board caller handing over `$tasks`
     * unmerged loses every promoted sub-task row **in silence** — the rows
     * simply are not there, and `promotedIds`/`promotedParents` (which ARE on
     * the wire) point at nothing.
     *
     * ⚠️ THE FIXTURE PRODUCES A REAL ONE, NOT A HAND-BUILT ARRAY.
     * `PromotedSubtasks::among()` promotes a matching sub-task exactly when its
     * parent does not match, and refuses to promote anything at all while
     * nothing narrows (`PromotedSubtasks.php:66`) — so this needs a real
     * narrowing request (`?assignee=`) over a parent the filter drops and a
     * child it keeps. Anything less would assert the merge over an empty
     * collection and pass with the merge deleted.
     */
    public function test_a_promoted_subtask_reaches_the_list_wire_as_a_row_of_its_own(): void
    {
        $query = '&assignee=' . (int) $this->reader->id;

        // ⚠️ THE FIXTURE'S OWN CHILD, NOT THE CONTROLLER'S `promoted` LIST.
        // That key was `SpaceController::show()`'s internal — shipped BESIDE
        // `$tasks` for `list.blade.php:117-124` to merge at render time — and
        // the flip moved the merge into `BoardWireData::withPromoted()` before
        // anything leaves the method, so there is no longer a response on
        // which the row is separate. The assertion that it was ("the
        // controller must still be shipping it BESIDE $tasks") had no meaning
        // left and is gone; what it was guarding — that the row is not lost on
        // the way through — is what the three below say, against the id this
        // fixture deliberately created for it.
        $promotedId = $this->promotedChildId;

        $wire = $this->wireFor('list', $this->reader, $query);

        $this->assertArrayHasKey(
            (string) $promotedId,
            $wire['promotedIds'],
            'the fixture did not produce a promoted sub-task, so the merge below is asserted over nothing. '
            . 'PromotedSubtasks::among() needs a NARROWING filter and a parent that does not match.'
        );
        $this->assertNotContains(
            $this->promotedParentId,
            array_column($wire['tasks'], 'id'),
            'the parent does not match the filter and must not be drawn — without that the child would have '
            . 'somewhere to hang and nothing would be promoted.'
        );

        $this->assertContains(
            $promotedId,
            array_column($wire['tasks'], 'id'),
            "promoted sub-task {$promotedId} is missing from the list wire's rows. BoardWireData::withPromoted() "
            . 'is the merge list.blade.php:117-124 does at render time; without it the row vanishes silently '
            . 'while promotedIds still names it.'
        );

        $this->assertArrayHasKey(
            (string) $promotedId,
            $wire['promotedParents'],
            'and it must keep the chip naming the task it came out of.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The two silences the design doc got wrong.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `byArea` under section grouping. `MineWire::boardLanes()` reads
     * `MineArea::fromSections($data['byArea'] ?? [], …)` at `:2623` — live
     * code, contrary to the design doc's §1a ("not read at all") — and the
     * board's own `byArea` is computed in the Blade (`space.blade.php:31`),
     * never by the controller. Left to `[]` the React board draws no columns.
     */
    public function test_section_lanes_reach_the_board_wire(): void
    {
        $wire = $this->wireFor('board', $this->reader);

        $lanes = $wire['byArea'];
        $this->assertArrayHasKey(
            (string) $this->backlogId,
            $lanes,
            'the board came back with no lane for a section that has cards in it. BoardWireData::byArea() '
            . 'is space.blade.php:31 ported; MineArea::fromSections([]) is an empty board.'
        );
        $this->assertNotSame([], $lanes[(string) $this->backlogId]['ids']);

        // Every id a lane names resolves against a row this same response
        // carries — MineArea's own contract, and the half a wrong `byArea`
        // source would break first.
        $known = array_column($wire['tasks'], 'id');

        foreach ($lanes as $key => $lane) {
            foreach ($lane['ids'] as $id) {
                $this->assertContains($id, $known, "byArea[{$key}] names task {$id}, which `tasks` does not carry.");
            }
        }
    }

    /**
     * `colourMap`. The design doc's §1a reasons that the board omits it today
     * so carrying the omission across is parity — that is true only of the
     * TIMELINE (`timeline.blade.php:70`'s `$ganttColourMap = $colourMap ?? []`).
     * `board.blade.php:128` rebuilds the identical map locally as
     * `$cardChoiceColors`, and `field-cell.blade.php:28-44` derives the same
     * colours from the field definition itself — so the Blade board's cards
     * and list cells ARE coloured, and a React board sent `[]` loses them.
     */
    public function test_choice_field_colours_reach_the_wire(): void
    {
        foreach (['board', 'list'] as $view) {
            $wire = $this->wireFor($view, $this->reader);

            $entry = $wire['colourMap'][(string) $this->statusFieldId] ?? null;

            $this->assertNotNull(
                $entry,
                "?view={$view}: the board's own choice field has no colourMap entry. board.blade.php:128 "
                . 'draws these colours today; an empty map is a regression, not parity.'
            );
            $this->assertSame('#2563eb', $entry['colors']['Doing'] ?? null);
        }
    }

    /**
     * Calendar's two `/mine`-only keys. `calendarProps()` walks
     * `PROPS_BY_VIEW['calendar']` and ships `slimCalendarStructure($data[$key]
     * ?? null)` for each (`MineWire.php:2901-2913`), which for an absent key
     * is `null` — and `props.ts:1586` types `blockLogTime` as a required
     * `boolean`. So "simply will not be present" (design §2a) is in fact
     * "present, and of the wrong type". `false` is the answer
     * `calendar.blade.php:79` already reads on a board.
     */
    public function test_the_calendars_two_mine_only_keys_are_answered_rather_than_null(): void
    {
        $wire = $this->wireFor('calendar', $this->reader);

        $this->assertFalse($wire['blockLogTime'], 'a board has no run-presence partial, and props.ts types this boolean.');
        $this->assertNull($wire['openRun'], 'and no running clock — null is a declared value here, unlike above.');
    }

    // ─────────────────────────────────────────────────────────────────────
    // MineScreen::chrome()'s $basePath — design §3f.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `MineScreen` hard-coded `'/mine'` at ten sites, and every one of them is
     * a SELF-link: the sort href (`:290`), the group href (`:1293`), the tab
     * strip's two (`:558`, `:561`), the quick chips (`:1047`), the filter
     * panel's Clear (`:1132`), the saved-view links (`:1335`) and the
     * calendar's four stepper/mode links (`:1736`, `:1777`, `:1778`, `:1784`).
     * `space.blade.php:411-413` builds the identical controls off `$spaceUrl`
     * where `my-tasks.blade.php:307-309` writes the literal — so a board
     * rendering this chrome unchanged would draw a toolbar every press of
     * which walks the reader off the board and onto `/mine`.
     *
     * ⚠️ BOTH DIRECTIONS IN ONE TEST, ON PURPOSE. A parameterised builder
     * whose default drifted would be just as broken as one that ignored the
     * argument, and only comparing the two builds catches both.
     */
    public function test_the_chrome_base_path_moves_every_self_link_onto_the_board(): void
    {
        $spaceUrl = SpacePath::for($this->boardId, 'Marketing site');

        foreach (['list', 'calendar'] as $view) {
            // ⚠️ `mast` IS LIFTED OUT OF BOTH SIDES, AND ONLY `mast`. The two
            // arms are two REAL surfaces now rather than one builder called
            // twice, and a board's masthead is not `MineScreen::mast()`'s at
            // all — it is {@see SpaceMast::for()}'s, with its own `back`, `bin`
            // and `settingsHref` that `/mine` has no counterpart for, so the
            // count comparison below would be comparing two different bundles.
            // None of `MineScreen`'s ten hard-coded self-link sites is inside
            // `mast`; the masthead has its own two tests, immediately below.
            $mineChrome = $this->withoutMast($this->mineChrome($view));
            $boardChrome = $this->withoutMast($this->chromeFor($view, $this->reader));

            $default = $this->hrefsIn($mineChrome);
            $board = $this->hrefsIn($boardChrome);

            $this->assertNotSame([], $default, "?view={$view}: /mine's chrome built no hrefs at all.");
            $this->assertNotSame([], $board, "?view={$view}: the board's chrome built no hrefs at all.");

            // ⚠️ THE ANTI-VACUITY GUARD IS PER BUNDLE NOW, NOT A COUNT, AND
            // THE FLIP IS WHY. While both arms were one `chrome()` call over
            // ONE payload, `count($default) === count($board)` was exactly
            // right: the two builds could differ only in the base path, so a
            // site that stopped emitting an href showed up as a smaller set.
            // The arms are two real surfaces now and their DATA differs
            // honestly — `/mine` spans boards and offers `sort=space`, this
            // board has a custom field and offers `sort=field.N`, and only a
            // board offers Activity — so equal counts would now be a
            // coincidence to engineer rather than a property to assert. What a
            // board still may not do is go QUIET where `/mine` speaks: every
            // bundle emitting a self-link on `/mine` must emit one here, or
            // the prefix loop below is passing over a bundle that drew
            // nothing. The one permitted extra is spelt out rather than
            // allowed as slack.
            $mineBundles = $this->bundlesWithHrefs($mineChrome);
            $boardBundles = $this->bundlesWithHrefs($boardChrome);

            $this->assertSame(
                [],
                array_values(array_diff($mineBundles, $boardBundles)),
                "?view={$view}: a chrome bundle that emits self-links on /mine emits none on the board — "
                . 'the prefix loop below would then be passing over a bundle that simply drew nothing.'
            );
            $this->assertSame(
                ['columnsChrome'],
                array_values(array_diff($boardBundles, $mineBundles)),
                "?view={$view}: the ONE bundle a board emits a link from and /mine does not is "
                . '`columnsChrome` — "Manage custom fields", which /mine correctly has no board to open. '
                . 'A second board-only emitter is a link nothing here has argued for.'
            );

            foreach ($default as $href) {
                $this->assertStringStartsWith(
                    '/mine',
                    $href,
                    "?view={$view}: /mine's own chrome must be unchanged by the board flip."
                );
            }

            foreach ($board as $href) {
                $this->assertStringStartsWith(
                    $spaceUrl,
                    $href,
                    "?view={$view}: `{$href}` still names /mine on a board's chrome. One of MineScreen's ten "
                    . 'hard-coded sites was not threaded, and a reader pressing it leaves the board.'
                );
            }
        }
    }

    /**
     * @param array<string, mixed> $chrome
     * @return array<string, mixed>
     */
    private function withoutMast(array $chrome): array
    {
        unset($chrome['mast']);

        return $chrome;
    }

    /**
     * Which of a chrome bundle's top-level keys contain at least one
     * root-relative self-link — see the base-path test for why this and not a
     * count.
     *
     * @param array<string, mixed> $chrome
     * @return array<int, string>
     */
    private function bundlesWithHrefs(array $chrome): array
    {
        $keys = [];

        foreach ($chrome as $key => $value) {
            if ($this->hrefsIn(['x' => $value]) !== []) {
                $keys[] = (string) $key;
            }
        }

        sort($keys);

        return $keys;
    }

    /**
     * Every self-link in a chrome bundle, in a stable order — `mast`'s own
     * `settings`/`quickAdd` hrefs included, which is why the assertion above
     * compares COUNTS as well as prefixes: a site that stopped emitting an
     * href would otherwise pass both loops vacuously.
     *
     * ⚠️ RELATIVE HREFS ONLY, AND THE RULE IS A PROPERTY RATHER THAN A LIST.
     * Every one of `MineScreen`'s ten self-links is built by concatenation
     * onto the base path and is therefore root-relative; the one ABSOLUTE
     * href in the bundle is `mast.settings` (`MineScreen.php:485-498`), a
     * `route()` to `/mine/settings`, and its own comment is explicit that it
     * must never become the numeric board path — "the rail cannot tell the
     * reader's own board from anybody else's by the numeric prefix alone".
     * It is not a self-link, it is not `$basePath`'s to move, and a board's
     * masthead comes from {@see \App\Services\SpaceMast::for()} rather than
     * from `MineScreen::mast()` at all. Filtering on the shape rather than on
     * a name means a new self-link cannot hide behind an exclusion list.
     *
     * @param array<string, mixed> $chrome
     * @return array<int, string>
     */
    private function hrefsIn(array $chrome): array
    {
        $found = [];

        $walk = static function ($node) use (&$walk, &$found): void {
            if (is_array($node)) {
                foreach ($node as $key => $value) {
                    if ($key === 'href' && is_string($value) && str_starts_with($value, '/')) {
                        $found[] = $value;

                        continue;
                    }

                    $walk($value);
                }
            }
        };

        $walk($chrome);
        sort($found);

        return $found;
    }

    // ─────────────────────────────────────────────────────────────────────
    // MineScreen::chrome()'s $space — the board's own masthead, discriminated.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ THE HEADLINE OF THIS SECTION. `MineScreen::mast()` draws `/mine`'s
     * masthead and says so in its own docblock: no space identity, no audience
     * roster, no pin, no back chevron. A board needs all four, and
     * {@see \App\Services\SpaceMast::for()} has built them since page 4 —
     * `Files.tsx` and `Notes.tsx` draw exactly that bundle today through
     * `MastHost.tsx`. So `chrome()` takes the board and returns THAT, rather
     * than growing a second masthead builder beside the one that exists.
     *
     * ⚠️ BOTH ARMS IN ONE TEST, this file's own habit: the control passes no
     * board and must still get `/mine`'s, or a `chrome()` that had simply
     * REPLACED the masthead would pass the board half and break `/mine`
     * silently — which is the one thing this change is not allowed to do.
     *
     * ⚠️ AND THE DISCRIMINATOR IS ASSERTED ON BOTH, not just the board. `kind`
     * is the contract the React screen branches on; a bundle that carried it
     * on one shape only would leave the other arm to be sniffed structurally,
     * which is the failure the key exists to prevent.
     */
    public function test_a_board_handed_to_chrome_replaces_mines_masthead_with_the_boards_own(): void
    {
        $space = $this->boardModel('board');

        $board = $this->chromeFor('board', $this->reader)['mast'];
        // ⚠️ THE CONTROL IS `/mine` ITSELF NOW. It used to be a `chrome()` call
        // with the `$space` argument omitted; the two bundles are shipped by
        // two real surfaces, so the two real surfaces are what is compared.
        $mine = $this->mineChrome()['mast'];

        $this->assertSame(
            'board',
            $board['kind'] ?? null,
            'a board\'s masthead must say which bundle it is — the React screen branches on this word and '
            . 'must never sniff for `spaceId`.'
        );
        $this->assertSame(
            'mine',
            $mine['kind'] ?? null,
            'the control arm named no board and still got the board bundle — /mine has lost its own masthead.'
        );

        $this->assertSame($this->boardId, $board['spaceId']);
        $this->assertSame('Marketing site', $board['name']);
        $this->assertSame(route('app.spaces'), $board['back']['href'], 'the back chevron /mine has no room for.');
        $this->assertNotNull($board['audience'], 'a shared board states its audience; /mine has no roster at all.');
        $this->assertNotNull($board['pin'], 'and its pin.');
        $this->assertSame(space_path($space, '/settings'), $board['settingsHref'], 'an owner reaches the gear.');

        $this->assertSame(
            __('app.my_tasks'),
            $mine['title'],
            '/mine\'s masthead is unconditional — MineScreen::mast()\'s own argued decision, unchanged.'
        );
        $this->assertArrayNotHasKey('spaceId', $mine);
    }

    /**
     * And it is `SpaceMast::for()`'s bundle UNCHANGED — not a copy, not a
     * subset, not reshaped on the way through.
     *
     * ⚠️ WHY AN EQUALITY AND NOT A KEY WALK. Every one of the ~20 keys is
     * already argued for, tested and consumed where `FilesController.php:183`
     * sends it; what this change could get wrong is not any single key's
     * value but the seam — reordering, dropping `writes`, rebuilding `back`,
     * or passing the wrong `$adminId` so that `canManage`/`pin`/`personalMine`
     * answer for somebody else. An identity against the same call made
     * directly catches all of those at once, and nothing else has to be
     * restated here.
     *
     * ⚠️ AND IT PINS THE READER. `chrome()` resolves the reader through the
     * guard ({@see \App\Services\Mine\MineScreen::readerId()}); this compares
     * against `for()` called with the reader's own id, so a seam that reached
     * for the wrong identity fails on `canManage` and `pin.on` together.
     */
    public function test_the_board_masthead_is_space_masts_own_bundle_verbatim(): void
    {
        $space = $this->boardModel('board');
        $spaceUrl = SpacePath::for($this->boardId, 'Marketing site');

        $mast = $this->chromeFor('board', $this->reader)['mast'];

        // ⚠️ THE EXPECTATION GOES THROUGH JSON TOO. The response's copy has
        // been encoded and decoded, so an `int`-keyed array on one side and a
        // JSON object on the other would fail on shape rather than on the
        // seam this test is about. Round-tripping both makes the comparison
        // the one the browser actually receives.
        $this->assertSame(
            json_decode((string) json_encode(SpaceMast::for($space, (int) $this->reader->id, $spaceUrl)), true),
            $mast,
            'the board must ship SpaceMast::for()\'s bundle untouched — Files and Notes draw this exact bundle, '
            . 'and a seam that reordered it, dropped `writes` or passed the wrong reader fails here.'
        );
    }

    /**
     * ⛔ THE WORKSPACE CHIP — `space.blade.php:66-73`, which no React host of
     * this masthead has drawn since its own flip.
     *
     * ⚠️ TWO ARMS, AND THE ABSENT ONE IS THE POINT. Blade draws the chip ONLY
     * for a reader acting across more than one workspace
     * (`Workspaces::several(Workspaces::names())`), because on the commonest
     * account it would state the only possible answer. A `workspace` key that
     * was always present would look right on every screenshot taken by
     * somebody with two workspaces and be a permanent extra chip for everybody
     * else.
     *
     * ⚠️ THE CONDITION IS THE READER'S AND THE NAME IS THE BOARD'S. The second
     * arm puts the reader in a SECOND workspace and asserts the chip still
     * names the board's own — `Board Wire Org` — never the newcomer and never
     * whichever one the reader happens to be lensed on. This is also why the
     * arm re-fetches through `SpaceController::show()`: the tenant context the
     * chip reads is the one the request applies, not one this test asserts
     * into place by hand.
     */
    public function test_the_workspace_chip_is_drawn_only_for_a_reader_in_more_than_one_workspace(): void
    {
        $alone = SpaceMast::for($this->boardModel('board'), (int) $this->reader->id);

        $this->assertArrayHasKey(
            'workspace',
            $alone,
            'the chip is a key that is sometimes null, never a key that is sometimes absent — a consumer '
            . 'reading an absent key is the same silent nothing as a wrong one.'
        );
        $this->assertNull(
            $alone['workspace'],
            'a reader in one workspace gets no chip — space.blade.php:71 draws it behind Workspaces::several().'
        );

        (new TenantProvisioner())->workspace('Board Wire Second Org', ownerId: (int) $this->reader->id);
        app(TaskAccessService::class)->flush();

        $chip = SpaceMast::for($this->boardModel('board'), (int) $this->reader->id)['workspace'];

        $this->assertNotNull(
            $chip,
            'the reader is now in two workspaces and two boards can share a name — the header is where somebody '
            . 'checks which one they opened.'
        );
        $this->assertSame(
            'Board Wire Org',
            $chip['name'],
            'the chip names the BOARD\'s workspace, never the reader\'s newest or their current lens.'
        );
        $this->assertSame(__('app.workspace'), $chip['label']);
        $this->assertSame('fas fa-building', $chip['glyph'], 'space.blade.php:72\'s own glyph.');
    }

    /**
     * ⛔ THE BOARD'S BIN — `space-header-menus.blade.php:104`, and that
     * partial's own words for why it matters: the page has answered
     * `?view=trash` since Phase 2 and "nothing anywhere linked to it, so the
     * only way in was typing the URL". Nothing in `SpaceMast::for()` carried
     * it, so Files and Notes have had no door to a board's own bin at all.
     *
     * ⚠️ THE HREF IS PROVEN TO OPEN THE PAGE, NOT ASSUMED TO. A label and a
     * string that 404s is the same defect with a nicer shape, so the link is
     * followed: `TrashController::forSpace()` answers it, as Inertia, and
     * narrowed to THIS board.
     *
     * ⚠️ AND IT IS NOT A TAB. `SpaceTabs.php:137-139` is explicit that
     * `?view=trash` is deliberately in neither `CATALOGUE` nor `REACT_VIEWS` —
     * the seven tabs are ways of looking at the work and an owner may turn
     * them off; the bin is an errand and is nobody's to turn off. Asserting
     * that here is what stops a later round "tidying" this link into the strip
     * it was argued out of.
     */
    public function test_the_boards_bin_is_on_the_masthead_and_its_href_opens_the_bin(): void
    {
        $space = $this->boardModel('board');
        $spaceUrl = SpacePath::for($this->boardId, 'Marketing site');

        $mast = SpaceMast::for($space, (int) $this->reader->id, $spaceUrl);

        $this->assertArrayHasKey(
            'bin',
            $mast,
            'no key, no door: Files and Notes draw this bundle and a board\'s own bin is reachable from nowhere '
            . 'else — space-header-menus.blade.php:80-99 argues exactly that.'
        );

        $bin = $mast['bin'];

        $this->assertSame($spaceUrl . '?view=trash', $bin['href']);
        $this->assertSame(__('app.trash'), $bin['label']);
        $this->assertSame('fas fa-trash-can', $bin['glyph'], 'space-header-menus.blade.php:107\'s own glyph.');

        $this->assertArrayNotHasKey(
            'trash',
            SpaceTabs::CATALOGUE,
            'the bin is a masthead errand, never an eighth view tab — SpaceTabs.php:137-139 says so in as many words.'
        );
        $this->assertNotContains('trash', SpaceTabs::REACT_VIEWS);

        $response = $this->actingAs($this->reader)->get($bin['href']);
        $response->assertOk();

        $this->assertSame(
            'Trash',
            $response->inertiaPage()['component'],
            'the bin link must open the bin — TrashController::forSpace(), the same list narrowed to one board.'
        );
    }

    /**
     * The two heavy popover bundles, as the board must ship them: TOP-LEVEL
     * props, and `Inertia::optional()` rather than a plain closure.
     *
     * ⚠️ `IgnoreFirstLoad` IS THE ASSERTION THAT MATTERS, not the class name.
     * `Inertia::optional()`'s whole point is that the prop is omitted from the
     * FIRST render too — `Inertia\OptionalProp` says so by implementing that
     * interface, where a closure or `Inertia::defer()` would not. `MastHost.tsx`
     * keys each popover's body on its prop ARRIVING (`'loading'` vs
     * `'loaded'`), so an eager bundle here would not merely cost a query on
     * every board load, it would delete the loading state that file was fixed
     * to have.
     *
     * ⚠️ AND TOP-LEVEL, NEVER INSIDE `mast`: Inertia's `only` names top-level
     * keys and cannot reach into an array prop — `SpaceMast::access()`'s own
     * docblock, `FilesController.php:246` and `SpaceController.php:168-181`
     * all state the same rule, and the popover's open is a partial visit
     * naming exactly one of these two.
     */
    public function test_the_boards_two_popover_bundles_are_optional_top_level_props(): void
    {
        $space = $this->boardModel('board');
        $adminId = (int) $this->reader->id;

        $props = SpaceMast::popoverProps($space, $adminId);

        $this->assertSame(
            ['access', 'identityCatalogue'],
            array_keys($props),
            'the same two names FilesController.php:249-250 and NotesScreen.php:476-477 already ship.'
        );

        foreach ($props as $key => $prop) {
            $this->assertInstanceOf(OptionalProp::class, $prop, "`{$key}` must be Inertia::optional().");
            $this->assertInstanceOf(
                IgnoreFirstLoad::class,
                $prop,
                "`{$key}` must be absent from the FIRST render — that interface is the behaviour, and a plain "
                . 'closure or Inertia::defer() would not carry it.'
            );
        }

        $this->assertSame(SpaceMast::access($space, $adminId), ($props['access'])());
        $this->assertSame(SpaceMast::identityCatalogue(), ($props['identityCatalogue'])());
    }

    /**
     * `SpaceController::show()`'s own `space` model — the board every test in
     * this section builds a masthead from.
     *
     * ⚠️ IT IS STILL THE ROW THE PAGE RESOLVED, THROUGH THE ID THE PAGE SENT.
     * It used to be the live `Space` model off the Blade view data; a wire
     * carries `space` slimmed to `{id, name}` ({@see MineWire}'s own shape),
     * so the model is loaded back — but from THAT id, under the tenant context
     * the request itself applied, and never from `$this->boardId`. A page that
     * resolved a different board, or that stopped naming one at all, still
     * fails here rather than quietly building a masthead for the fixture's
     * board while the response was about another.
     */
    private function boardModel(string $view): Space
    {
        $space = $this->viewData($view, $this->reader)['space'] ?? null;

        $this->assertIsArray(
            $space,
            'SpaceController::show() no longer names a `space` on its response — BoardWireData needs it too.'
        );
        $this->assertArrayHasKey('id', $space, 'the response\'s `space` carries no id.');

        return Space::findOrFail((int) $space['id']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // The whole top-level key set, against props.ts, both directions.
    // ─────────────────────────────────────────────────────────────────────

    public function test_the_list_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('list');
    }

    public function test_the_board_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('board');
    }

    public function test_the_calendar_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('calendar');
    }

    public function test_the_timeline_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('timeline');
    }

    /**
     * Every key `props.ts` declares REQUIRED is on the board's wire, and every
     * key the board's wire carries is declared. The second direction matters
     * as much as the first: `BoardWireData` returns the controller's array
     * WIDENED, so a key it forgot to consume (`promoted`, had it been left in
     * place) would ride through `forView()`'s own `array_intersect_key()` only
     * if it were in `PROPS_BY_VIEW` — and a common key it invented would not
     * be caught by anything else.
     */
    private function assertViewAgrees(string $view): void
    {
        $wire = $this->wireFor($view, $this->reader);
        $where = '/spaces/{board}?view=' . $view;

        $interface = self::PROPS_INTERFACE[$view];
        $declared = $this->declared($interface);
        $known = array_merge($declared['required'], $declared['optional']);

        $actual = array_keys($wire);
        sort($actual);

        $undeclared = array_values(array_diff($actual, $known));
        $missing = array_values(array_diff($declared['required'], $actual));

        $this->assertSame(
            [],
            $undeclared,
            "{$where} carries " . implode(', ', $undeclared) . ", which `{$interface}` in "
            . self::PROPS_FILE . ' does not declare.'
        );

        $this->assertSame(
            [],
            $missing,
            "{$where} is missing " . implode(', ', $missing) . ", which `{$interface}` in "
            . self::PROPS_FILE . ' declares as REQUIRED (no `?`). A board caller reaches this by'
            . ' not filling a key MineWire then defaults to null — see BoardWireData.'
        );

        // Required keys are not merely PRESENT — a `?? null` default is
        // present too. Nothing declared required on a board's response may be
        // null unless `props.ts` spells `| null` for it.
        foreach ($declared['required'] as $key) {
            if ($wire[$key] !== null) {
                continue;
            }

            $this->assertTrue(
                $this->declaresNull($interface, $key),
                "{$where}: `{$key}` is null and `{$interface}` does not declare `| null` for it. "
                . 'That is what MineWire::commonProps()\'s `$data[$key] ?? null` looks like on the wire.'
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fetching. THE LIVE INERTIA RESPONSE — see the class docblock's flip note.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `GET /spaces/{board}?view=…` as `$who`, and the props Inertia really
     * sent.
     *
     * ⚠️ THIS IS THE WHOLE RESPONSE, NOT THE WIRE. A board's props are four
     * bundles in one array — Inertia's {@see self::SHARED_PROPS}, the wire,
     * {@see self::CHROME_PROPS} and {@see self::APP_SCREEN_PROPS} — and the
     * three tests that read a chrome key want this, while everything asked of
     * `props.ts` wants {@see self::wireFor()}'s subtraction.
     *
     * @return array<string, mixed>
     */
    private function viewData(string $view, User $who, string $query = ''): array
    {
        $url = SpacePath::for($this->boardId, 'Marketing site') . '?view=' . $view . $query;

        $response = $this->actingAs($who)->get($url);
        $response->assertOk();

        $this->assertSame(
            'App/Mine',
            $response->inertiaPage()['component'] ?? null,
            "GET {$url} did not answer the shared work screen."
        );

        $props = $response->inertiaProps();
        $this->assertIsArray($props, "GET {$url} carried no props.");

        // The request really resolved to the view being asked about — a stored
        // preference or a saved view could land it elsewhere, and typing the
        // wrong view's response would be a green test asserting nothing.
        $this->assertSame($view, $props['view'] ?? null, "GET {$url} resolved elsewhere.");

        return $props;
    }

    /**
     * The wire alone: the live response with the three bundles `props.ts` does
     * not declare subtracted.
     *
     * ⚠️ SUBTRACTED, NEVER WIDENED. `resources/js/web/app/mine/props.ts` types
     * the WIRE — `MineWire::forView()`'s return — and the board's response
     * carries three other things on top of it. Adding the chrome, the shared
     * props and `appScreen()`'s own to that file to make
     * {@see self::assertViewAgrees()} green would delete the very check this
     * suite exists for (a key `MineWire` defaults to `null` would simply be
     * declared), so the subtraction is here and that file is untouched.
     *
     * ⚠️ `bodyClass` IS NOT IN {@see self::APP_SCREEN_PROPS}, and that is not
     * an oversight: it is a `MineWire` COMMON_KEY (`MineWire.php:503`) AND an
     * `appScreen()` default, and the trait's `$props + [...]` keeps the wire's
     * — so it is the wire's key, declared by `props.ts`, and subtracting it
     * would report it missing.
     *
     * @return array<string, mixed>
     */
    private function wireFor(string $view, User $who, string $query = ''): array
    {
        return array_diff_key(
            $this->viewData($view, $who, $query),
            array_flip(array_merge(self::SHARED_PROPS, self::CHROME_PROPS, self::APP_SCREEN_PROPS))
        );
    }

    /**
     * The other half of the same response: exactly the fourteen keys
     * {@see MineScreen::chrome()} returns, and nothing else.
     *
     * ⚠️ IT ASSERTS ITS OWN COMPLETENESS. A chrome key that stopped being sent
     * would otherwise turn every assertion below it into a read of `null`, and
     * a test reading `$chrome['duplicateSpaces']` on a response that carries no
     * such key would report "null, as expected" for a board that ships no
     * chrome at all.
     *
     * @return array<string, mixed>
     */
    private function chromeFor(string $view, User $who, string $query = ''): array
    {
        $chrome = array_intersect_key(
            $this->viewData($view, $who, $query),
            array_flip(self::CHROME_PROPS)
        );

        $missing = array_values(array_diff(self::CHROME_PROPS, array_keys($chrome)));

        $this->assertSame(
            [],
            $missing,
            "?view={$view}: the response is missing " . implode(', ', $missing)
            . ' — MineScreen::chrome() returns all fourteen unconditionally, so this is the whole bundle '
            . 'failing to reach the response rather than one key answering null.'
        );

        return $chrome;
    }

    /**
     * `/mine`'s own chrome, off `/mine`'s own route — the control arm every
     * two-sided test in this file used to build by calling
     * {@see MineScreen::chrome()} with the board arguments omitted.
     *
     * ⚠️ IT IS A REAL REQUEST NOW, AND THAT IS STRICTLY MORE THAN IT WAS. The
     * old control proved that `chrome()` behaves when a caller passes nothing;
     * this proves that the surface which passes nothing — `/mine` — is still
     * getting that behaviour, which is the thing the board flip was never
     * allowed to change.
     *
     * @return array<string, mixed>
     */
    private function mineChrome(string $view = 'list'): array
    {
        // ⚠️ NO FLAG TO TURN ON, AND NO VALUE TO PUT BACK. This used to set
        // `tasks.react_mine` true for the duration of the read and restore it
        // in a `finally`, because `/mine` answered BLADE while the flag was off
        // — the board's own flip did not carry `/mine` across — and the restore
        // existed so nothing after this call saw a `/mine` the rest of the
        // suite did not have. Work surfaces stage 7 deleted the flag and
        // `my-tasks.blade.php` with it: `/mine` answers Inertia to everyone,
        // there is no state to borrow, and the `try`/`finally` guarded nothing.
        $response = $this->actingAs($this->reader)->get('/mine?view=' . $view);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertSame($view, $props['view'] ?? null, "GET /mine?view={$view} resolved elsewhere.");

        return array_intersect_key($props, array_flip(self::CHROME_PROPS));
    }

    /**
     * A sanity anchor for the paging story: this fixture's board is far short
     * of a page, so the windowed views still report the whole set rather than
     * claiming a page they never cut.
     *
     * ⚠️ RENAMED AND RE-PREMISED AT THE FLIP. It used to assert that the board
     * is UNWINDOWED — true while `SpaceController::show()` fetched the whole
     * board and handed `forView()` a `null` window. The flip builds a
     * {@see MyTaskWindow} for `MineWire::PAGED_VIEWS` (`list`, `board`), so
     * "no window" is no longer the board's answer and asserting it would pin
     * the flip's opposite. What survives, and is what this test was really
     * for, is that a board SMALLER THAN A PAGE answers honestly on all four
     * views: no cursor, nothing behind it, and a `total` it actually counted.
     * The windowed half now belongs to {@see BoardPagingTest}, which seeds a
     * board big enough to page.
     */
    public function test_a_board_smaller_than_a_page_reports_the_whole_set_honestly(): void
    {
        foreach (array_keys(self::PROPS_INTERFACE) as $view) {
            $wire = $this->wireFor($view, $this->reader);

            $this->assertNull($wire['cursor'], "?view={$view}: a board of five cards has no second page.");
            $this->assertFalse($wire['hasMore'], "?view={$view}");
            $this->assertFalse($wire['truncated'], "?view={$view}");
            $this->assertIsInt(
                $wire['total'],
                "?view={$view}: the whole matching set was in hand, so `total` is a count rather than the "
                . '`null` a windowed response has to answer.'
            );
            $this->assertSame(
                MineWire::PAGE_SIZE,
                $wire['ceiling'],
                "?view={$view}: the ceiling is the constant — a window this small board never filled "
                . 'must not shrink it.'
            );

            // ⚠️ THE CALENDAR IS EXEMPT FROM THIS ONE AND ONLY THIS ONE: it
            // ships no `tasks` at all (`MineWire::PROPS_BY_VIEW['calendar']`
            // drops it for `byDate`/`undated`/`agenda`), so there is no row
            // list to count `total` against there.
            if (!array_key_exists('tasks', $wire)) {
                continue;
            }

            $this->assertSame(
                count($wire['tasks']),
                $wire['total'],
                "?view={$view}: every matching row is on this one response, so `total` must be its length."
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // props.ts parsing — MineWirePropsContractTest's own, copied. See the
    // class docblock for why copied rather than extracted.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array{required: string[], optional: string[]}
     */
    private function declared(string $interface): array
    {
        $source = $this->propsSource();

        $found = preg_match(
            '/\bexport\s+interface\s+' . preg_quote($interface, '/') . '\s*(extends\s+([A-Za-z0-9_]+)\s*)?\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            "`export interface {$interface}` is not in " . self::PROPS_FILE . '.'
        );

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open, $interface);

        $required = [];
        $optional = [];

        foreach ($this->topLevelSegments($body) as $segment) {
            if (preg_match('/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(\?)?\s*:/', $segment, $property) !== 1) {
                continue;
            }

            if (($property[2] ?? '') === '?') {
                $optional[] = $property[1];
            } else {
                $required[] = $property[1];
            }
        }

        if (($match[2][0] ?? '') !== '') {
            $base = $this->declared($match[2][0]);
            $required = array_merge($required, $base['required']);
            $optional = array_merge($optional, $base['optional']);
        }

        $required = array_values(array_unique($required));
        $optional = array_values(array_diff(array_unique($optional), $required));

        $this->assertNotSame(
            [],
            array_merge($required, $optional),
            "`{$interface}` in " . self::PROPS_FILE . ' parsed to no properties at all, which would'
            . ' make every check against it pass for the wrong reason.'
        );

        return ['required' => $required, 'optional' => $optional];
    }

    /**
     * Whether `$interface` (or a base it extends) spells `null` in `$key`'s
     * own declared type — the difference between a legitimate `null` and
     * `commonProps()`'s silent default.
     */
    private function declaresNull(string $interface, string $key): bool
    {
        $source = $this->propsSource();

        $found = preg_match(
            '/\bexport\s+interface\s+' . preg_quote($interface, '/') . '\s*(extends\s+([A-Za-z0-9_]+)\s*)?\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        if ($found !== 1) {
            return false;
        }

        $open = $match[0][1] + strlen($match[0][0]) - 1;

        foreach ($this->topLevelSegments($this->braced($source, $open, $interface)) as $segment) {
            if (preg_match('/^\s*' . preg_quote($key, '/') . '\s*\??\s*:(.*)$/s', $segment, $type) === 1) {
                return preg_match('/\bnull\b/', $type[1]) === 1;
            }
        }

        return ($match[2][0] ?? '') !== '' && $this->declaresNull($match[2][0], $key);
    }

    /** The text between `$open`'s `{` and its matching `}`. */
    private function braced(string $source, int $open, string $interface): string
    {
        $depth = 0;
        $length = strlen($source);

        for ($i = $open; $i < $length; $i++) {
            if ($source[$i] === '{') {
                $depth++;
            } elseif ($source[$i] === '}') {
                $depth--;

                if ($depth === 0) {
                    return substr($source, $open + 1, $i - $open - 1);
                }
            }
        }

        $this->fail("`{$interface}` in " . self::PROPS_FILE . ' has an unbalanced body.');
    }

    /**
     * An interface body split on the `;` that end its own properties — never
     * one inside a nested object type.
     *
     * @return string[]
     */
    private function topLevelSegments(string $body): array
    {
        $segments = [];
        $buffer = '';
        $depth = 0;
        $length = strlen($body);

        for ($i = 0; $i < $length; $i++) {
            $char = $body[$i];

            if ($char === '{' || $char === '(' || $char === '[') {
                $depth++;
            } elseif ($char === '}' || $char === ')' || $char === ']') {
                $depth--;
            } elseif ($char === ';' && $depth === 0) {
                $segments[] = $buffer;
                $buffer = '';

                continue;
            }

            $buffer .= $char;
        }

        $segments[] = $buffer;

        return $segments;
    }

    /** props.ts with every comment removed — a docblock naming a key must not be read as declaring one. */
    private function propsSource(): string
    {
        if ($this->propsSource !== null) {
            return $this->propsSource;
        }

        $path = base_path(self::PROPS_FILE);
        $this->assertFileExists($path, self::PROPS_FILE . ' is what this test compares the wire against.');

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);
        $source = (string) preg_replace('#//[^\n]*#', '', $source);

        return $this->propsSource = $source;
    }

    // ─────────────────────────────────────────────────────────────────────
    // The fixture — raw inserts, MyTasksScaleTest's own technique.
    // ─────────────────────────────────────────────────────────────────────

    private function seedVocabulary(): void
    {
        TenantContext::actIn($this->workspace);

        $this->backlogId = $this->createSection('Backlog');
        $this->doingId = $this->createSection('Doing');

        // A choice field WITH colours — what `colourMap` is a map of, and the
        // one thing the Blade board draws from a map it rebuilds itself.
        $this->statusFieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->boardId,
            'name' => 'Status',
            'type' => 'select',
            'options' => json_encode([
                ['label' => 'Doing', 'color' => '#2563eb'],
                ['label' => 'Blocked', 'color' => '#dc2626'],
            ]),
            'rank' => 'f00001',
            'client_token' => 'bw-field-' . uniqid('', true),
            'created_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function seedWork(): void
    {
        TenantContext::actIn($this->workspace);

        $readerId = (int) $this->reader->id;

        // Three top-level cards: one per section plus one unsectioned, so
        // `byArea` has a real lane and a real '' bucket.
        $backlogTask = $this->createTask(['title' => 'Draft the copy', 'assigned_to' => $readerId]);
        $this->linkHome($backlogTask, $this->backlogId);

        $doingTask = $this->createTask([
            'title' => 'Wire the form',
            'assigned_to' => $readerId,
            'due_date' => now()->addDays(3)->toDateString(),
            'start_date' => now()->toDateString(),
        ]);
        $this->linkHome($doingTask, $this->doingId);

        $loose = $this->createTask(['title' => 'Nobody owns this']);
        $this->linkHome($loose, null);

        DB::table('field_values')->insert([
            'task_id' => $doingTask,
            'field_id' => $this->statusFieldId,
            'value' => 'Doing',
            'updated_by' => $readerId,
            'updated_at' => now(),
        ]);

        // ⚠️ THE PROMOTED PAIR. A parent NOT assigned to the reader with a
        // child that IS: under `?assignee=<reader>` the filter drops the
        // parent and keeps the child, which leaves the child with nowhere to
        // hang — `PromotedSubtasks::among()`'s one rule.
        $this->promotedParentId = $this->createTask(['title' => 'Somebody else\'s epic']);
        $this->linkHome($this->promotedParentId, $this->backlogId);

        $this->promotedChildId = $this->createTask([
            'title' => 'The bit that is mine',
            'assigned_to' => $readerId,
            'parent_task_id' => $this->promotedParentId,
        ]);
        $this->linkHome($this->promotedChildId, null);
    }

    /**
     * @param array<string, mixed> $overrides
     */
    private function createTask(array $overrides = []): int
    {
        $token = 'bw-task-' . uniqid('', true);

        return (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $this->boardId,
            'title' => 'Board wire task ' . $token,
            'client_token' => $token,
            'description' => null,
            'type' => 'task',
            'priority' => 'medium',
            'due_date' => null,
            'start_date' => null,
            'assigned_to' => null,
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides));
    }

    private function linkHome(int $taskId, ?int $sectionId): void
    {
        $this->rank++;

        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $this->boardId,
            'section_id' => $sectionId,
            'rank' => sprintf('a%05d', $this->rank),
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => (int) $this->reader->id,
        ]);
    }

    private function createSection(string $name): int
    {
        $this->rank++;

        return (int) DB::table('sections')->insertGetId([
            'space_id' => $this->boardId,
            'name' => $name,
            'wip_limit' => null,
            'is_done_section' => false,
            'rank' => sprintf('s%05d', $this->rank),
            'client_token' => 'bw-section-' . uniqid('', true),
            'created_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_by' => (int) $this->reader->id,
            'updated_at' => now(),
        ]);
    }
}
