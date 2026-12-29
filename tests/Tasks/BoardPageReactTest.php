<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\MineWire;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * `GET /spaces/{space}` behind Inertia — the flip itself, and nothing else.
 *
 * ⚠️ THIS FILE PINS THE FORK, NOT THE PROPS. What the board puts ON that
 * response is {@see BoardWirePropsContractTest}'s subject (every key against
 * `props.ts`, both directions) and {@see BoardPagingTest}'s (the cursor, the
 * page, the pruned sub-trees). What is asserted here is the one thing neither
 * of those could assert while `SpaceController::show()` still returned a Blade
 * view: that the ROUTE answers Inertia at all, with the shared screen, for
 * every one of the four views a board draws — and that the window the
 * controller builds is handed to the two views that page and withheld from the
 * one that must not be cut.
 *
 * ⚠️ THE BOARD IS SEEDED PAST `MineWire::PAGE_SIZE`, AND THAT IS THE WHOLE
 * FIXTURE. A cursor is answered from an over-fetch of one row
 * ({@see \App\Services\MyTaskWindow::nextCursor()}), so on any smaller board a
 * windowed response and an unwindowed one are byte-for-byte identical — same
 * `cursor: null`, same `hasMore: false`, same `ceiling` — and a test written
 * against one could not tell a board that pages from a board that does not.
 *
 * ⚠️ AND {@see self::UNDATED} OF THE CARDS ARE UNDATED, FIRST BY RANK, WHICH
 * IS THE ONLY SHAPE THE TIMELINE DEFECT LIVES IN. `b4917889`: `/mine` lost 33
 * of 258 BARS the moment a window reached `?view=timeline`, because a SQL
 * `LIMIT` cuts by sort POSITION and spends seats on rows that draw no bar,
 * while the unwindowed path cuts by RELEVANCE
 * ({@see \App\Services\MineWire::seatByRelevance()}) and fills every seat with
 * one. Both responses carry exactly 258 rows, so COUNTING THE ROWS CANNOT SEE
 * IT — what separates them is how many of those rows are dated, which is what
 * {@see self::test_the_timeline_is_cut_by_relevance_and_never_by_a_window()}
 * asserts. On a board of dated cards alone the two answers are identical and
 * the test would pass over the defect.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=flip php vendor/bin/phpunit tests/Tasks/BoardPageReactTest.php
 */
final class BoardPageReactTest extends TestCase
{
    /**
     * Comfortably past the page, so the page and the whole set are different
     * answers and a second page has real rows on it.
     */
    private const CARDS = 300;

    /**
     * How many of them carry no date at all — and they are the FIRST rows by
     * rank, which is what makes the timeline assertion below able to see the
     * defect it is written for. See the class docblock.
     */
    private const UNDATED = 60;

    private User $reader;

    private User $viewer;

    private int $workspace = 0;

    private int $boardId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // An admin's first authenticated GET seeds a demo board of its own,
        // which would widen every count below with rows nothing here asked for
        // — {@see BoardWirePropsContractTest} disables it for the same reason.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'board_flip_reader',
            'email' => 'board.flip.reader@example.test',
            'full_name' => 'Board Flip Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // ⚠️ A VIEWER AS WELL AS AN OWNER, and the board is PRIVATE below for
        // the reason {@see BoardWirePropsContractTest} states at length:
        // `TaskAccessService::roleIn()` hands anybody reaching a
        // tenant-visible board the EDITOR role, so on such a board both people
        // here would answer `canManage: false`/`canEdit: true` alike and the
        // read-only arm would prove nothing.
        $viewerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'board_flip_viewer',
            'email' => 'board.flip.viewer@example.test',
            'full_name' => 'Board Flip Viewer',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->workspace = $provisioner->workspace('Board Flip Org', ownerId: $readerId);
        $provisioner->addMember($this->workspace, $viewerId);

        $this->reader = User::findOrFail($readerId);
        $this->viewer = User::findOrFail($viewerId);

        TenantContext::apply([$this->workspace], $this->workspace);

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

        $this->seedCards();

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The fork.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ THE HEADLINE. All four of a board's work views answer Inertia with
     * the SAME component `/mine` answers, `App/Mine` — the whole claim of the
     * flip, and the thing that was a Blade view until it.
     *
     * **Regression:** any view falling back to `view('app.space', …)`, and a
     * screen named that does not exist on disk (`assertInertia`'s own
     * page-exists check, kept on in `config/inertia.php` for exactly that).
     */
    public function test_every_board_view_answers_inertia_with_the_shared_screen(): void
    {
        foreach (['board', 'list', 'calendar', 'timeline'] as $view) {
            $response = $this->actingAs($this->reader)->get($this->url('?view=' . $view));

            $response->assertOk();
            $response->assertInertia(
                fn (AssertableInertia $page) => $page
                    ->component('App/Mine')
                    ->where('view', $view)
            );
        }
    }

    /**
     * The bare board URL — no `?view=` at all, which is the link people copy
     * and the one a saved default or a stored preference answers.
     */
    public function test_the_bare_board_url_answers_inertia_too(): void
    {
        $response = $this->actingAs($this->reader)->get($this->url());

        $response->assertOk();
        $this->assertSame('App/Mine', $response->inertiaPage()['component']);
    }

    /**
     * The four props no React work surface can run without, which
     * `Inertia::render()` alone would not have sent —
     * {@see \App\Http\Controllers\Concerns\RendersAppScreen}. `url` is read by
     * `useChrome()` and split by `chrome/lights.ts`; sending the payload bare
     * left it `undefined` and killed `/mine` on `href.split('#')` before a row
     * was drawn.
     *
     * ⚠️ `url` IS THE PATH THE READER ARRIVED BY, and this asserts it against
     * the SPELLING THE REQUEST USED rather than against `SpacePath::for()`.
     */
    public function test_the_app_screen_props_ride_along_and_url_is_the_path_arrived_by(): void
    {
        // A board answers at any spelling of its slug; this one is not the
        // canonical name, and the page must keep it rather than rebuild it.
        $arrived = '/spaces/' . $this->boardId;

        $props = $this->actingAs($this->reader)->get($arrived)->inertiaProps();

        $this->assertSame($arrived, $props['url'], 'the page must keep the address the reader arrived by.');
        $this->assertSame('Marketing site', $props['title'], 'space.blade.php:15 put the board name in the tab.');
        $this->assertSame('tasks-page', $props['bodyClass']);
        $this->assertTrue($props['appShell']);
        $this->assertArrayHasKey('flash', $props);
    }

    // ─────────────────────────────────────────────────────────────────────
    // The window: which views get one.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ `MineWire::PAGED_VIEWS`, ASKED THROUGH THE ROUTE. `list` and `board`
     * are cut to one page and carry the cursor that fetches the next; the
     * response says `hasMore` and refuses to claim a `total` it did not count.
     *
     * **Regression:** the window built for one call and not the other (the
     * response then claims a page it never cut), or dropped entirely (the
     * whole 259-card board on one response).
     */
    public function test_the_two_paged_views_carry_a_page_and_a_cursor(): void
    {
        foreach (['list', 'board'] as $view) {
            $props = $this->actingAs($this->reader)->get($this->url('?view=' . $view))->inertiaProps();

            $this->assertIsString(
                $props['cursor'],
                "?view={$view}: a board past MineWire::PAGE_SIZE must carry the cursor that fetches the next page."
            );
            $this->assertNotSame('', $props['cursor']);
            $this->assertTrue($props['hasMore'], "?view={$view}: there is a 259th card.");
            $this->assertCount(
                MineWire::PAGE_SIZE,
                $props['tasks'],
                "?view={$view}: the response must carry ONE page, not the whole board."
            );
        }
    }

    /**
     * ⛔ AND THE TIMELINE GETS NO WINDOW AT ALL — `b4917889`, on the board.
     * {@see MineWire::PAGED_VIEWS} is the gate, never "does this view have a
     * React component": a `LIMIT` reaching the chart cuts it by sort POSITION
     * and spends seats on rows that draw no bar.
     *
     * ⚠️ THE ROW COUNT IS THE SAME EITHER WAY — 258, the in-memory cut
     * {@see \App\Services\MineWire::windowedOwnAssigned()} has always made for
     * this view — so this counts the DATED rows instead. Unwindowed, every seat
     * goes to a row with a bar first (the {@see self::UNDATED} undated rows are
     * seated last, and only if seats remain); windowed, the first
     * {@see self::UNDATED} seats would go to the undated rows this fixture
     * ranks first, and that many bars would simply be absent from the chart.
     *
     * **Regression:** gating the window on anything that answers true for
     * `timeline`.
     */
    public function test_the_timeline_is_cut_by_relevance_and_never_by_a_window(): void
    {
        $props = $this->actingAs($this->reader)->get($this->url('?view=timeline'))->inertiaProps();

        $this->assertNull($props['cursor'], 'a timeline that pages is the b4917889 defect, on a board.');
        $this->assertTrue(
            $props['truncated'],
            'the board is bigger than one response and no cursor can reach the rest — that is what the '
            . 'unwindowed cut looks like on the wire.'
        );
        $this->assertCount(MineWire::PAGE_SIZE, $props['tasks'], 'the in-memory cut, unchanged.');

        $this->assertSame(
            self::CARDS - self::UNDATED,
            $this->dated($props['tasks']),
            'every seat on the chart must go to a row that draws a bar before an undated row takes one. '
            . 'A window here would have spent the first ' . self::UNDATED . ' seats on the undated rows '
            . 'this fixture ranks first, and lost that many bars off the end of the board.'
        );

        // The whole set was in hand, so the count is real rather than null —
        // which a windowed response could never say.
        $this->assertSame(self::CARDS, $props['total']);
    }

    /**
     * A `?cursor=` on the timeline is not an instruction — there is no window
     * to obey it, and the chart comes back whole rather than resuming at a
     * page it never cut.
     *
     * ⚠️ `total` IS THE SHARP HALF. It is an integer exactly when the whole
     * matching set was in hand ({@see \App\Services\MineWire::wholeSetInHand()}),
     * and a window carrying a cursor can never say that — so an integer here
     * proves no window was built, whatever the rows look like.
     */
    public function test_a_cursor_in_the_url_cannot_page_the_timeline(): void
    {
        $paged = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        $props = $this->actingAs($this->reader)
            ->get($this->url('?view=timeline&cursor=' . urlencode((string) $paged['cursor'])))
            ->inertiaProps();

        $this->assertNull($props['cursor']);
        $this->assertSame(self::CARDS, $props['total'], 'a cursor cannot make the chart claim a page.');
        $this->assertSame(self::CARDS - self::UNDATED, $this->dated($props['tasks']));
    }

    /**
     * The second page is a different page, reached the way the container
     * reaches it — the cursor off the first response, in the URL.
     */
    public function test_the_cursor_walks_the_board_onto_a_second_page(): void
    {
        $first = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        $second = $this->actingAs($this->reader)
            ->get($this->url('?view=list&cursor=' . urlencode((string) $first['cursor'])))
            ->inertiaProps();

        $this->assertCount(
            self::CARDS - MineWire::PAGE_SIZE,
            $second['tasks'],
            'the cards left over the first page.'
        );
        $this->assertFalse($second['hasMore']);
        $this->assertSame(
            [],
            array_intersect(
                array_column($first['tasks'], 'id'),
                array_column($second['tasks'], 'id')
            ),
            'a page that repeats a row is a pager reusing the first page\'s cursor.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The chrome the four board arguments buy.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * The masthead is the BOARD's, not `/mine`'s, and the chrome's self-links
     * are built off the path the reader arrived by — the two halves of
     * `MineScreen::chrome()`'s `$space` and `$basePath`.
     *
     * ⚠️ `mast.kind` IS HOW THE TWO BUNDLES ARE TOLD APART, never their shape
     * — {@see \App\Services\Mine\MineScreen::mast()}'s own `kind`.
     */
    public function test_the_chrome_is_the_boards_own_and_is_pointed_at_this_board(): void
    {
        // ⚠️ THE BARE-ID SPELLING, DELIBERATELY. A board answers at more than
        // one address and `MineScreen::chrome()` is handed the one the reader
        // ARRIVED BY — so asserting against the canonical `SpacePath::for()`
        // form would pass just as happily against a chrome that rebuilt the
        // path from the id, which is the one thing that docblock forbids.
        $arrived = '/spaces/' . $this->boardId;

        $props = $this->actingAs($this->reader)->get($arrived . '?view=list')->inertiaProps();

        $this->assertSame('board', $props['mast']['kind'], "a board must not draw /mine's masthead.");

        $hrefs = [];

        array_walk_recursive($props['tabs'], static function ($value, $key) use (&$hrefs): void {
            if ($key === 'href' && is_string($value)) {
                $hrefs[] = $value;
            }
        });

        $this->assertNotSame([], $hrefs, 'the view switcher draws no tabs at all.');

        foreach ($hrefs as $href) {
            // ⚠️ THE PATH, THEN A QUERY STRING OR NOTHING — never merely
            // "starts with". `/spaces/13-marketing-site` starts with
            // `/spaces/13` too, so a prefix assertion is green against exactly
            // the canonical-address mutation this test exists to catch.
            $this->assertSame(
                $arrived,
                explode('?', $href)[0],
                "a board's own view tab names `{$href}` — either /mine's literal, or this board's canonical "
                . 'address rebuilt from the id rather than the spelling the reader arrived by.'
            );
        }
    }

    /**
     * Every view tab inside a React board is an Inertia visit. The board is
     * React with no flag to read, so a tab left full-loading tore the whole
     * shell down for a full document load on every press.
     *
     * ⚠️ THE GUARD IS GONE, NOT JUST THE FLAG. This used to open by pinning
     * `config('tasks.react_mine')` off, so the test was not vacuous against
     * the OLD default (`/mine` full-loading while a board's own tabs visited)
     * — `config/tasks.php` carries no `react_mine` key any more, so that
     * assertion could only ever pass or explode, never guard anything again.
     * The test itself still has teeth without it: `MineScreen::tabs()` marks
     * `inertia: true` on `list`/`board`/`calendar`/`timeline` by literal key
     * (that method's own docblock — "THE BUG CLASS THAT ALREADY BIT `board`
     * ONCE"), so a tab quietly dropped from that list, on THIS board, is
     * exactly what this loop still catches.
     */
    public function test_a_boards_view_tabs_are_inertia_visits(): void
    {
        $props = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        foreach ($props['tabs']['items'] as $item) {
            if (!in_array($item['key'], ['list', 'board', 'calendar', 'timeline'], true)) {
                continue;
            }

            $this->assertTrue(
                $item['inertia'],
                "the `{$item['key']}` tab full-loads the board instead of visiting it."
            );
        }
    }

    /**
     * The two heavy popover bundles are TOP-LEVEL and absent from the first
     * render — `Inertia::optional()`, which is what `MastHost.tsx`'s loading
     * state is keyed on. A first render carrying them is not merely two
     * queries per board load; it deletes that state.
     */
    public function test_the_popover_bundles_are_absent_from_the_first_render(): void
    {
        $props = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        $this->assertArrayNotHasKey('access', $props);
        $this->assertArrayNotHasKey('identityCatalogue', $props);

        // And a partial visit naming one gets exactly it — which is the whole
        // reason they are top-level rather than nested inside `mast`.
        //
        // ⚠️ THE VERSION HEADER IS THE FIRST RESPONSE'S OWN. Inertia answers a
        // 409 to a visit carrying any other value, which would make this test
        // pass or fail on the asset manifest rather than on the props.
        $partial = $this->actingAs($this->reader)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (string) ($this->actingAs($this->reader)
                    ->get($this->url('?view=list'))
                    ->inertiaPage()['version'] ?? ''),
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => 'access',
            ])
            ->get($this->url('?view=list'));

        $partial->assertOk();
        $this->assertArrayHasKey('access', $partial->json('props'));
    }

    /**
     * A tab this board has turned off is missing from the React strip —
     * `MineScreen::chrome()`'s `$viewTabsWithout`, fed from the SAME
     * `SpaceTabs::hiddenIn($tabs)` read the redirect gate at the top of
     * `show()` is made from.
     *
     * ⚠️ TWO-SIDED, OR A STRIP THAT SIMPLY DREW NOTHING WOULD PASS. Activity
     * is a tab `/mine` NEVER draws (its literal `['activity']` fallback) and a
     * board always does, so it is the one key that tells "the board's answer
     * reached the strip" apart from "/mine's literal did".
     */
    public function test_a_boards_hidden_tab_is_missing_from_the_react_strip(): void
    {
        TenantContext::actIn($this->workspace);

        app(SpaceTabs::class)->set($this->boardId, ['notes', 'files', 'activity'], (int) $this->reader->id);

        $props = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        $keys = array_column($props['tabs']['items'], 'key');

        $this->assertNotContains('timeline', $keys, 'this board turned Timeline off and the strip drew it.');
        $this->assertContains(
            'activity',
            $keys,
            "a board DOES offer Activity — carrying /mine's own literal onto a board hides a tab it offers."
        );
    }

    /**
     * ⛔ "Manage custom fields" — `list.blade.php:781-793`, the one control in
     * the column menu that is not a column, and the one the flip had to carry
     * across by hand because `/mine` has no board whose settings it could open.
     *
     * ⚠️ BOTH ARMS. It is gated on `canManage`, NOT on `canEdit`: a viewer
     * gets `null` rather than a link to a page the endpoint would refuse them.
     */
    public function test_the_column_menu_carries_manage_custom_fields_for_a_manager_only(): void
    {
        $manager = $this->actingAs($this->reader)->get($this->url('?view=list'))->inertiaProps();

        $this->assertSame(
            [
                // `space_path($space, …)` off the MODEL, so the slug is on it
                // — exactly what `list.blade.php:783` writes.
                'href' => $this->url('/settings#tasks-field-list'),
                'label' => (string) __('app.manage_fields'),
                'glyph' => 'fas fa-sliders',
            ],
            $manager['columnsChrome']['manageFields'],
            'the anchor, the label key and the glyph are the Blade\'s own, grepped out of it.'
        );

        $viewer = $this->actingAs($this->viewer)->get($this->url('?view=list'))->inertiaProps();

        $this->assertNull(
            $viewer['columnsChrome']['manageFields'],
            'a reader who may not manage this board must not be offered its field settings.'
        );
    }

    /**
     * A sub-task the filter KEEPS whose parent it DROPS still reaches the list
     * as a row of its own — {@see \App\Services\PromotedSubtasks}, through the
     * flipped route.
     *
     * ⚠️ IT IS HERE BECAUSE OF WHAT THE FLIP WAS ASKED TO DO NEXT AND DID NOT.
     * `SpaceController::show()` still fetches EVERY sub-task on the board
     * unbounded, and the bounded walk built to replace it
     * ({@see \App\Services\Board\BoardTaskQuery::descendantsOf()}) descends
     * from the page's own rows — which are the rows the FILTER kept. A promoted
     * row's parent is by definition one the filter dropped, so a walk rooted in
     * the kept rows can never reach it and every promoted row on a filtered
     * list would silently disappear. The two fetches are NOT set-equal on a
     * filtered request, and this test is what says so out loud.
     *
     * ⚠️ THE FILTER NAMES THE VIEWER, NOT THE READER, SO THE PAGE IS THE LAST
     * ONE. A promoted row rides on the last page alone
     * ({@see \App\Services\Board\BoardWireData::paged()}: it has no rank a
     * keyset cursor could resume at), and every one of this fixture's 300 cards
     * is the reader's — filtering by the reader would leave a first page of 258
     * with more behind it, and the row would honestly not be on it.
     */
    public function test_a_promoted_subtask_reaches_the_list_when_the_filter_drops_its_parent(): void
    {
        TenantContext::actIn($this->workspace);

        // ⚠️ ONE MATCHING TOP-LEVEL CARD FIRST, AND IT IS NOT A CONVENIENCE.
        // `SpaceController::show()` short-circuits the sub-task fetch entirely
        // when the filtered board has no top-level rows at all
        // (`$tasks->isEmpty() ? collect() : …`), so a filter matching nothing
        // but the child would leave nothing to promote and this test would
        // assert over an empty collection.
        $mate = $this->createCard(
            ['title' => 'Their own card', 'assigned_to' => (int) $this->viewer->id],
            'z00000'
        );

        $parent = $this->createCard(['title' => 'Somebody else\'s epic', 'assigned_to' => null], 'z00001');
        $child = $this->createCard(
            [
                'title' => 'The bit that is theirs',
                'assigned_to' => (int) $this->viewer->id,
                'parent_task_id' => $parent,
            ],
            'z00002'
        );

        $props = $this->actingAs($this->reader)
            ->get($this->url('?view=list&assignee=' . (int) $this->viewer->id))
            ->inertiaProps();

        $ids = array_column($props['tasks'], 'id');

        $this->assertContains(
            $child,
            $ids,
            'the sub-task the filter kept has nowhere to hang — it must stand as a row of its own, or the '
            . 'control says it is showing that person\'s work while hiding some of it.'
        );
        $this->assertContains($mate, $ids, 'the one top-level card the filter keeps.');
        $this->assertNotContains($parent, $ids, 'the parent does not match the filter and must not be drawn.');
        $this->assertArrayHasKey(
            (string) $child,
            $props['promotedIds'],
            'the row must still be MARKED promoted rather than laundered into an ordinary task.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The fixture.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * How many of the rows on a response carry a date — the only thing that
     * separates a chart cut by relevance from one cut by a window, since both
     * carry the same NUMBER of rows.
     *
     * @param array<int, array<string, mixed>> $tasks
     * @return int
     */
    private function dated(array $tasks): int
    {
        $dated = 0;

        foreach ($tasks as $task) {
            if (($task['dueDate'] ?? null) !== null || ($task['startDate'] ?? null) !== null) {
                $dated++;
            }
        }

        return $dated;
    }

    /**
     * One card, linked to this board at the rank given — for the tests that
     * need a SHAPE the bulk seeder does not build (a parent with a child under
     * it), rather than another 300 rows.
     *
     * @param array<string, mixed> $overrides
     * @return int
     */
    private function createCard(array $overrides, string $rank): int
    {
        $token = 'board-flip-' . uniqid('', true);

        $id = (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $this->boardId,
            'title' => 'Card ' . $token,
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

        DB::table('space_links')->insert([
            'task_id' => $id,
            'space_id' => $this->boardId,
            'section_id' => null,
            'rank' => $rank,
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => (int) $this->reader->id,
        ]);

        return $id;
    }

    private function url(string $tail = ''): string
    {
        return SpacePath::for($this->boardId, 'Marketing site') . $tail;
    }

    /**
     * `MineWire::PAGE_SIZE` + 1 top-level cards, ranked in seed order, every
     * one of them dated. Two bulk inserts rather than 259 round trips —
     * `MyTasksScaleTest::bulkTasks()`'s own technique.
     */
    private function seedCards(): void
    {
        TenantContext::actIn($this->workspace);

        $readerId = (int) $this->reader->id;
        $now = now();
        $rows = [];

        for ($i = 0; $i < self::CARDS; $i++) {
            $rows[] = [
                'space_id' => $this->boardId,
                'title' => sprintf('Card %03d', $i),
                'client_token' => sprintf('board-flip-%d-%s', $i, uniqid('', true)),
                'description' => null,
                'type' => 'task',
                'priority' => 'medium',
                // ⚠️ THE FIRST `UNDATED` ROWS BY RANK CARRY NO DATE — see the
                // class docblock. They are what a window would spend the head
                // of the chart's seats on, and what the relevance cut seats
                // last.
                'due_date' => $i < self::UNDATED
                    ? null
                    : $now->copy()->addDays($i % 30)->toDateString(),
                'start_date' => null,
                'assigned_to' => $readerId,
                'created_by' => $readerId,
                'updated_by' => $readerId,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        $ids = DB::table('tasks')
            ->whereIn('client_token', $tokens)
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $links = [];

        foreach ($ids as $index => $taskId) {
            $links[] = [
                'task_id' => $taskId,
                'space_id' => $this->boardId,
                'section_id' => null,
                'rank' => sprintf('a%05d', $index + 1),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => $now,
                'linked_by' => $readerId,
            ];
        }

        foreach (array_chunk($links, 500) as $chunk) {
            DB::table('space_links')->insert($chunk);
        }
    }
}
