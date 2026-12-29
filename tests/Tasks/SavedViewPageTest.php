<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * What a board opens on, once a reader has named an arrangement.
 *
 * ⚠️ THE PRECEDENCE IS THE WHOLE FILE. Three things can answer "what am I
 * looking at" — the URL, the reader's named default, and where they last were —
 * and the order is not obvious in either direction. Get it wrong one way and a
 * pasted link shows the recipient their own board; the other way and a default
 * applies on the first visit and never again.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SavedViewPageTest.php
 */
final class SavedViewPageTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // The personal space, which is what /tasks/mine keys its views on.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_143810_create_task_view_preferences_table',
        // The two this file is about, and the one they sit next to.
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        // ⚠️ THE NOTES TABLES, because the Board tab has to be checked on the
        // Notes page too — it builds its own `$viewHref` and was the second
        // place the bare-URL bug lived. `?view=notes` short-circuits into
        // NoteController before any of the board's own reads run.
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskSavedViewService $views;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->views = new TaskSavedViewService();

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- the picker

    /**
     * ⚠️ CONVERTED FOR THE BOARD FLIP. `data-picker-toggle`, `data-picker-panel`
     * and the `js/app/saved-views.js` script tag were vanilla-JS wiring with no
     * prop behind them — the toggle/panel behaviour is now
     * `SavedViewsPicker.tsx`'s own, covered by
     * resources/js/web/app/mine/__tests__/SavedViewsPicker.test.tsx. What
     * SURVIVES structurally is which route family the picker posts to —
     * `data-saved-endpoint` — which is `toolbarChrome.savedViews.endpoint` now,
     * {@see \App\Services\Mine\MineScreen::savedViewsChrome()}'s own docblock
     * ("THE ENDPOINT IS THE SURFACE'S ANSWER … the page states which one it
     * posts to").
     */
    public function test_the_toolbar_chrome_carries_the_saved_views_endpoint(): void
    {
        $props = $this->page()->inertiaProps();

        $this->assertSame(
            '/spaces/' . $this->spaceId . '/views',
            $props['toolbarChrome']['savedViews']['endpoint'],
            "the picker must post to this board's own saved-view route family, never /mine's."
        );
    }

    /**
     * ⚠️ WHAT THE PAGE WAS RENDERED WITH, NOT WHAT THE URL SAID. A board
     * answered from the reader's remembered filters has a state the URL does
     * not name, and saving THAT is the whole point — the alternative is a
     * saved view that comes back emptier than the screen it was saved from.
     */
    public function test_the_state_offered_for_saving_is_the_one_on_screen(): void
    {
        $props = $this->page('?view=list&priority=urgent')->inertiaProps();

        $this->assertSame('priority=urgent', $props['savedViewState']);
        $this->assertSame('list', $props['view']);
    }

    public function test_a_saved_view_is_offered_as_a_link_that_restores_it(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'My overdue', 'list', ['assignee' => 'me']);

        $props = $this->page()->inertiaProps();

        $this->assertSame(
            $this->arrivedBoardPath() . '?view=list&assignee=me',
            $this->rowFor($props, 'My overdue')['href']
        );
    }

    /**
     * ⚠️ AN EMPTY SAVED VIEW NEEDS reset=1 OR IT CANNOT BE OPENED. `?view=list`
     * names no state, so the page answers it from the reader's remembered
     * filters — which is the one screen "the whole board, in list view" is not.
     */
    public function test_a_view_of_the_whole_board_says_the_empty_state_out_loud(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Everything', 'list', []);

        $props = $this->page()->inertiaProps();

        $this->assertSame(
            $this->arrivedBoardPath() . '?view=list&reset=1',
            $this->rowFor($props, 'Everything')['href']
        );
    }

    /**
     * ⚠️ MATCHED, NOT REMEMBERED — the button names the arrangement in force
     * whether it was opened by name or rebuilt out of the pickers by hand.
     */
    public function test_the_button_names_the_view_the_reader_is_looking_at(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Urgent', 'list', ['priority' => 'urgent']);

        $matched = $this->page('?view=list&priority=urgent')->inertiaProps();
        $this->assertNotNull($matched['savedViewCurrent']);
        $this->assertSame('Urgent', $matched['savedViewCurrent']['name']);

        // One more filter and it is not that view any more.
        $onOther = $this->page('?view=list&priority=urgent&assignee=me')->inertiaProps();
        $this->assertSame('assignee=me&priority=urgent', $onOther['savedViewState']);
        $this->assertNull($onOther['savedViewCurrent'], 'an extra filter must un-name the button.');
    }

    // ---------------------------------------------------------- where you land

    /**
     * ⚠️ THE DEFAULT BEATS BOTH of the things that used to answer this. Where
     * the reader last was is an accident of what they did most recently; a name
     * is a choice. If "where I was" won, a default would apply on the first
     * visit and never again.
     */
    public function test_a_bare_board_URL_opens_the_default_view(): void
    {
        // ⚠️ BOTH OF THE THINGS IT HAS TO BEAT, set up deliberately. Without
        // the view preference the fallback is the board anyway, and the test
        // would pass while proving nothing.
        $this->actingAs($this->owner)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'list'])
            ->assertStatus(200);
        // ⚠️ POSTED, not rendered — the page does not write the state it was
        // read with, view-state.js does, and a fixture that only rendered would
        // be asserting against an empty table.
        $this->remember('list', 'priority=urgent');

        $this->assertSame('list', $this->page()->inertiaProps('view'), 'the fixture did not take');

        // ⚠️ A NON-EMPTY STATE, deliberately. An empty one passes whether or
        // not the default's FILTERS are applied — the board's own remembered
        // state is empty too — and that is exactly how a half-applied default
        // (the view taken, the filters not) shipped once and went unnoticed.
        $this->views->create(
            $this->spaceId,
            (int) $this->owner->id,
            'Urgent board',
            'board',
            ['priority' => 'urgent'],
            true
        );

        $props = $this->page()->inertiaProps();

        $this->assertSame('board', $props['view']);
        $this->assertSame('priority=urgent', $props['savedViewState']);
        // And the picker knows the reader is looking at it.
        $this->assertNotNull($props['savedViewCurrent']);
        $this->assertSame('Urgent board', $props['savedViewCurrent']['name']);
    }

    /**
     * ⚠️ ONLY A URL THAT SAYS NOTHING. `?view=list` is somebody asking for the
     * list, and the default must not send them somewhere else.
     */
    public function test_asking_for_a_view_is_not_overridden_by_the_default(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Plain board', 'board', [], true);

        $this->assertSame('list', $this->page('?view=list')->inertiaProps('view'));
    }

    /**
     * ⚠️ AND NEITHER IS A URL THAT NAMES A FILTER, which has beaten storage
     * since the view state shipped — it is what keeps a pasted link showing
     * what its sender saw.
     */
    public function test_a_url_naming_a_filter_is_not_overridden_by_the_default(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Plain board', 'board', [], true);

        $this->assertSame(
            'assignee=me',
            $this->page('?assignee=me')->inertiaProps('savedViewState')
        );
    }

    public function test_a_board_with_no_default_falls_back_to_where_the_reader_was(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Not the default', 'board', []);

        $this->actingAs($this->owner)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'list'])
            ->assertStatus(200);
        $this->remember('list', 'priority=urgent');

        $props = $this->page()->inertiaProps();

        $this->assertSame('list', $props['view']);
        $this->assertSame('priority=urgent', $props['savedViewState']);
    }

    /**
     * ⚠️ THE BOARD TAB HAS TO NAME ITSELF ONCE A DEFAULT EXISTS, and this was a
     * real bug: the switcher writes the board as a BARE URL so an untouched
     * board keeps the link people copy — and a bare URL is exactly the request
     * a starred view answers. A reader whose default was the list pressed
     * "Board" and stayed on the list, the only inert tab this switcher has ever
     * had.
     *
     * ⚠️ CONVERTED: `bareUrlClaimed` (top-level) is the exact boolean the tab's
     * href is built from — {@see \App\Services\Mine\MineScreen::tabs()}'s own
     * `$href` closure, through {@see \App\Services\TaskSavedViewService::switchTo()}
     * — so this asserts both that fact and its visible effect on the `board`
     * tab's own `href`.
     */
    public function test_the_board_tab_stops_being_a_bare_url_once_a_view_is_starred(): void
    {
        $before = $this->page()->inertiaProps();
        $this->assertFalse($before['bareUrlClaimed'], 'an untouched board should keep the clean URL people copy');
        $this->assertSame($this->arrivedBoardPath(), $this->boardTabHref($before));

        $this->views->create($this->spaceId, (int) $this->owner->id, 'My list', 'list', [], true);

        $after = $this->page()->inertiaProps();
        $this->assertTrue($after['bareUrlClaimed']);
        $this->assertSame($this->arrivedBoardPath() . '?view=board', $this->boardTabHref($after));
    }

    /**
     * ⚠️ AND IT NAMES ITSELF ON EVERY SCREEN OF THE BOARD, not only the one the
     * default opens. On `?view=list` the default did not apply — but the tab
     * beside it is still a bare URL, and pressing it would still land on the
     * default.
     */
    public function test_the_board_tab_names_itself_from_the_other_views_too(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'My list', 'list', [], true);

        $props = $this->page('?view=calendar')->inertiaProps();

        $this->assertSame($this->arrivedBoardPath() . '?view=board', $this->boardTabHref($props));
    }

    /**
     * ⚠️ THE LINK IS FOLLOWED, not merely asserted as a string. The empty-state
     * case is the one that needs it: `?view=list&reset=1` is the only spelling
     * that survives the resolver, and a change to ViewState::query() or to the
     * RESET sentinel would keep a string assertion passing while making the
     * link open the reader's remembered filters instead of the empty board the
     * view names. `hrefOf()` reads the SAME `toolbarChrome.savedViews`/
     * `savedViews` props {@see self::test_a_saved_view_is_offered_as_a_link_that_restores_it()}
     * already pins the construction of, so this test's job stays exactly what
     * it always was: following the link, not building it.
     */
    public function test_following_a_saved_view_restores_the_arrangement_it_names(): void
    {
        // What the reader has left in the list, and must NOT get back.
        $this->remember('list', 'priority=urgent');

        $this->views->create($this->spaceId, (int) $this->owner->id, 'Everything', 'list', []);

        $href = $this->hrefOf('Everything');
        $props = $this->actingAs($this->owner)->get($href)->assertStatus(200)->inertiaProps();

        $this->assertSame('list', $props['view']);
        $this->assertSame('', $props['savedViewState']);
        $this->assertNotNull($props['savedViewCurrent']);
        $this->assertSame('Everything', $props['savedViewCurrent']['name']);
    }

    public function test_following_a_filtered_saved_view_brings_its_filters_back(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Urgent', 'board', ['priority' => 'urgent']);

        $props = $this->actingAs($this->owner)->get($this->hrefOf('Urgent'))->assertStatus(200)->inertiaProps();

        $this->assertSame('board', $props['view']);
        $this->assertSame('priority=urgent', $props['savedViewState']);
    }

    /**
     * ⚠️ A DEFAULT MUST NOT BE WRITTEN BACK AS THE REMEMBERED STATE. The old
     * Blade page emitted window.TASKS_VIEW_STATE only when the URL said what it
     * wanted; the same fact now rides top-level as `rememberState`
     * ({@see \App\Http\Controllers\SpaceController::show()}: `'rememberState' =>
     * ViewState::isExplicit(...) ? $canonicalState : null`) — if it were ever
     * non-null on a default landing, view-state.js would POST the DEFAULT's
     * arrangement into task_view_states for that view on every bare visit —
     * silently destroying what the reader had left in it, and making
     * `?view=list` return the default's filters ever after.
     */
    public function test_landing_on_a_default_does_not_overwrite_where_the_reader_was(): void
    {
        $this->remember('board', 'assignee=me');
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Urgent', 'board', ['priority' => 'urgent'], true);

        $this->assertNull(
            $this->page()->inertiaProps('rememberState'),
            'a default landing must not re-post the arrangement it opened — that would overwrite what the '
            . 'reader had left.'
        );

        // And an explicit URL still posts, or nothing would ever be remembered.
        $this->assertSame(
            'assignee=me',
            $this->page('?view=board&assignee=me')->inertiaProps('rememberState')
        );
    }

    /**
     * ⚠️ THE BOARD TAB IS FIXED ON EVERY PAGE THAT DRAWS THE SWITCHER, not just
     * the board's own. Notes and Files build their own $viewHref, and the first
     * fix went into space.blade.php alone — leaving two pages whose Board tab
     * still landed on the default. All three go through
     * TaskSavedViewService::switchTo() now.
     */
    public function test_the_board_tab_names_itself_on_the_notes_and_files_pages_too(): void
    {
        $this->views->create($this->spaceId, (int) $this->owner->id, 'My list', 'list', [], true);

        // ⚠️ AND NOTES IS INERTIA NOW TOO (work surfaces page 7) — this half
        // read raw HTML until then, and the comment above it said "Notes stays
        // Blade". Both halves of the page now answer props, for the same reason
        // and in the same shape.
        $notes = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=notes');

        $notes->assertInertia(fn (AssertableInertia $page) => $page
            ->where('tabs.items.0.key', 'board')
            ->where('tabs.items.0.href', SpacePath::for($this->spaceId, 'Ops') . '?view=board')
            ->etc());

        $this->assertNotSame(
            SpacePath::for($this->spaceId, 'Ops'),
            $notes->inertiaProps()['tabs']['items'][0]['href'],
            '?view=notes would land the Board tab on the default'
        );

        // ⚠️ FILES IS INERTIA NOW (work surfaces page 4): the href lives
        // inside an HTML-escaped `data-page` attribute, so
        // `assertStringContainsString('href="…"')` cannot see it there — read
        // the `tabs` prop instead. Neither the "names itself" half nor the
        // "the bare URL must still be absent" half is dropped, which is the
        // regression this test exists to catch.
        $response = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=files');

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('tabs.items.0.key', 'board')
            ->where('tabs.items.0.href', SpacePath::for($this->spaceId, 'Ops') . '?view=board')
            ->etc());

        $this->assertNotSame(
            SpacePath::for($this->spaceId, 'Ops'),
            $response->inertiaProps()['tabs']['items'][0]['href'],
            '?view=files would land the Board tab on the default'
        );
    }

    // ---------------------------------------------------------------- writing

    public function test_saving_starring_and_deleting_go_through_the_endpoints(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/views', [
                'name' => 'Mine',
                'view' => 'list',
                'state' => 'assignee=me',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $saved = $this->views->forSpace($this->spaceId, (int) $this->owner->id)->first();
        $this->assertSame('assignee=me', $saved->state);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/views/' . $saved->id, ['is_default' => true])
            ->assertStatus(200);
        $this->assertTrue((bool) $saved->fresh()->is_default);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/views/' . $saved->id . '/delete', [])
            ->assertStatus(200);
        $this->assertCount(0, $this->views->forSpace($this->spaceId, (int) $this->owner->id));
    }

    /**
     * ⚠️ 404, NOT 403 — a view that is not this reader's and one that was never
     * there have to be the same answer, or an id is a way to find out what
     * exists.
     */
    public function test_a_view_that_is_not_yours_is_not_there(): void
    {
        $other = $this->admin('other', ['module_tasks_view']);
        $theirs = $this->views->create($this->spaceId, (int) $other->id, 'Theirs', 'list', []);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/views/' . $theirs->id, ['name' => 'Mine now'])
            ->assertStatus(404);

        $this->assertSame('Theirs', $theirs->fresh()->name);
    }

    /**
     * ⚠️ THE BOARD IS RESOLVED THROUGH THE SAME SCOPE THE PAGE USES, so an id
     * nobody can see is a 404 rather than a row — the table must not become a
     * way to find out which boards exist.
     */
    public function test_a_board_the_caller_cannot_see_takes_no_views(): void
    {
        $outsider = $this->admin('outsider', ['module_tasks_view']);

        $this->actingAs($outsider)
            ->postJson('/spaces/' . $this->spaceId . '/views', [
                'name' => 'Nope',
                'view' => 'list',
                'state' => '',
            ])
            ->assertStatus(404);

        $this->assertCount(0, $this->views->forSpace($this->spaceId, (int) $outsider->id));
    }

    /**
     * ⚠️ NO `,edit`. The point of these endpoints is that view-level rights are
     * enough: how somebody arranges a board they can already open is not module
     * data. Pinned here as well as in the two route guards, because those read
     * middleware and this actually posts.
     */
    public function test_a_view_only_reader_can_save_one(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->spaces->addMember(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $viewer->id,
            'viewer',
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/spaces/' . $this->spaceId . '/views', [
                'name' => 'Mine',
                'view' => 'list',
                'state' => 'assignee=me',
            ])
            ->assertStatus(200);

        $this->assertCount(1, $this->views->forSpace($this->spaceId, (int) $viewer->id));
    }

    public function test_a_view_with_no_name_is_refused_with_a_sentence(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/views', [
                'name' => '  ',
                'view' => 'list',
                'state' => '',
            ])
            ->assertStatus(422)
            ->assertJson(['success' => false]);
    }

    /**
     * ⚠️ THE CALL SITE, NOT THE SERVICE METHOD. Each preference table has a
     * `forgetSpace()` with a unit test proving it deletes rows — and none of
     * that catches the defect this product actually had, which is a MISSING
     * CALL: `task_column_preferences` was swept by TaskSpaceService and not by
     * TaskPurgeService, so every hard-purged board left its column rows behind
     * for the life of the instance.
     *
     * ⚠️ AND THE SOFT DELETE IS WHERE ALL FOUR MATTER. A space is soft-deleted,
     * so the row stays and NOTHING cascades — not even the two tables that do
     * state a foreign key. Removing any one of the four calls in
     * TaskSpaceService::delete() must fail here. The purge half is pinned in
     * TaskPurgeTest, where two of them are the database's job instead.
     */
    public function test_deleting_a_board_takes_its_saved_views_and_state_with_it(): void
    {
        $adminId = (int) $this->owner->id;

        $this->views->create($this->spaceId, $adminId, 'Mine', 'list', ['assignee' => 'me'], true);
        $this->remember('list', 'assignee=me');

        $this->assertSame(1, DB::table('saved_views')->where('space_id', $this->spaceId)->count());
        $this->assertSame(1, DB::table('view_states')->where('space_id', $this->spaceId)->count());

        $this->spaces->delete(\App\Models\Space::findOrFail($this->spaceId), $adminId);

        // ⚠️ THE ROW IS STILL THERE — that is what makes this the interesting
        // case. A soft delete fires no cascade, so only the app-code sweep can
        // have removed these.
        $this->assertNotNull(DB::table('spaces')->where('id', $this->spaceId)->value('deleted_at'));

        $this->assertSame(
            0,
            DB::table('saved_views')->where('space_id', $this->spaceId)->count(),
            'a binned board kept its saved views'
        );
        $this->assertSame(
            0,
            DB::table('view_states')->where('space_id', $this->spaceId)->count(),
            'a binned board kept the filters somebody left in it'
        );
    }

    // ------------------------------------------------------------- stock views

    /**
     * ⚠️ THE STOCK FIVE ARE ALWAYS THERE — they are a constant, not rows — and
     * each link keeps the reader's current screen: a stock view answers
     * "which rows", so it must not flip a board-dweller onto the list.
     */
    public function test_the_stock_views_are_drawn_and_keep_the_current_screen(): void
    {
        $props = $this->page('?view=board')->inertiaProps();
        $presets = $props['toolbarChrome']['savedViews']['presets'];

        $keys = array_column($presets, 'key');
        $this->assertSame(array_column(TaskSavedViewService::presetsFor('board'), 'key'), $keys);

        $overdue = collect($presets)->firstWhere('key', 'overdue');
        $this->assertNotNull($overdue);
        $this->assertSame(
            $this->arrivedBoardPath() . '?view=board&done=hide&due=overdue',
            $overdue['href'],
            'a stock view must keep the reader on the screen they are looking at rather than flip them to the list.'
        );
    }

    /**
     * ⚠️ LIT BY THE SAME STRING COMPARISON the saved rows use, and OUTRANKED
     * by a saved row when both match — the reader named that one.
     *
     * ⚠️ CONVERTED: `tasks-saved-row--stock is-current` was the picker's own
     * class on the lit preset — {@see \App\Services\Mine\MineScreen::savedViewsChrome()}'s
     * `isOn`, on `toolbarChrome.savedViews.presets`, is what it is computed
     * from (`$savedViewCurrent === null && … && $preset['state'] === $savedViewState`),
     * and top-level `savedViewCurrent` is what "outranked" means once a saved
     * row also matches.
     */
    public function test_a_stock_view_lights_up_unless_a_named_one_matches(): void
    {
        $lit = $this->page('?view=list&done=hide&due=week')->inertiaProps();
        $litWeek = collect($lit['toolbarChrome']['savedViews']['presets'])->firstWhere('key', 'due-week');
        $this->assertNotNull($litWeek);
        $this->assertTrue($litWeek['isOn']);
        $this->assertNull($lit['savedViewCurrent']);

        $this->views->create($this->spaceId, (int) $this->owner->id, 'My week', 'list', ['done' => 'hide', 'due' => 'week']);

        $named = $this->page('?view=list&done=hide&due=week')->inertiaProps();
        $namedWeek = collect($named['toolbarChrome']['savedViews']['presets'])->firstWhere('key', 'due-week');
        $this->assertFalse($namedWeek['isOn'], 'a saved row must outrank the stock preset it also matches.');
        $this->assertNotNull($named['savedViewCurrent']);
        $this->assertSame('My week', $named['savedViewCurrent']['name']);
    }

    /**
     * ⚠️ ON MY TASKS THEY CARRY THE WORKLOAD TOO, for the same reason they
     * carry the view: a stock view must not move the reader off the scope
     * they are reading.
     */
    public function test_the_stock_views_keep_the_scope_on_my_tasks(): void
    {
        $this->personalId();

        $props = $this->minePage('?view=list&scope=assigned');
        $presets = $props['toolbarChrome']['savedViews']['presets'];

        $overdue = collect($presets)->firstWhere('key', 'overdue');
        $this->assertNotNull($overdue);
        $this->assertSame(
            '/mine?view=list&scope=assigned&done=hide&due=overdue',
            $overdue['href'],
            'a stock view must keep the reader on the scope they are reading rather than flip them to the default workload.'
        );
    }

    /**
     * ⚠️ THE NAME BOX EARNS ITS ROW. An untouched screen has nothing to save
     * and a stock view already has a name — both get the sentence instead. An
     * arrangement of the reader's own keeps the box.
     *
     * ⚠️ CONVERTED, PARTIALLY. `id="tasks-saved-name"` / `tasks-saved-hint` are
     * `SavedViewsPicker.tsx`'s own DOM branch and have no prop of their own —
     * but the THREE server facts that branch reads are all real props:
     * `savedViewState` (empty on "untouched"), top-level `savedViewCurrent`
     * (non-null the moment a saved row matches) and
     * `toolbarChrome.savedViews.presets[].isOn` (true on a stock match). This
     * pins those three combinations exactly as the old markup assertions did;
     * whether the COMPONENT still branches on them the same way is outside a
     * PHPUnit test's reach and is not, itself, covered by
     * resources/js/web/app/mine/__tests__/SavedViewsPicker.test.tsx today
     * (that file exercises the five writes and the open-a-row/preset clicks,
     * not this show/hide branch) — worth a vitest case, reported rather than
     * invented here.
     */
    public function test_the_name_box_stands_only_where_there_is_something_to_save(): void
    {
        // "Arranged": matches neither a stock preset nor anything saved — the
        // one case with something new to offer to save.
        $arranged = $this->page('?view=list&priority=urgent')->inertiaProps();
        $this->assertNull($arranged['savedViewCurrent']);
        $this->assertFalse($this->anyPresetOn($arranged['toolbarChrome']['savedViews']['presets']));

        // "Untouched": the empty state — nothing to name.
        $untouched = $this->page('?view=list&reset=1')->inertiaProps();
        $this->assertSame('', $untouched['savedViewState']);
        $this->assertNull($untouched['savedViewCurrent']);
        $this->assertFalse($this->anyPresetOn($untouched['toolbarChrome']['savedViews']['presets']));

        // "Stock": lights a preset instead — also nothing new to name.
        $stock = $this->page('?view=list&done=hide&due=week')->inertiaProps();
        $this->assertNull($stock['savedViewCurrent']);
        $this->assertTrue($this->anyPresetOn($stock['toolbarChrome']['savedViews']['presets']));

        // ⚠️ A PERSONAL TWIN OF A STOCK STATE MUST NOT BRING THE BOX BACK. The
        // reader's own row outranks the preset — {@see MineScreen::savedViewsChrome()}'s
        // `isOn` requires `$savedViewCurrent === null`, so a matched saved row
        // turns every preset's `isOn` false on its own.
        $this->views->create($this->spaceId, (int) $this->owner->id, 'My week', 'list', ['done' => 'hide', 'due' => 'week']);
        $named = $this->page('?view=list&done=hide&due=week')->inertiaProps();
        $this->assertNotNull($named['savedViewCurrent']);
        $this->assertFalse(
            $this->anyPresetOn($named['toolbarChrome']['savedViews']['presets']),
            'a matched saved row must outrank the stock preset it also matches.'
        );

        // And an arrangement of the reader's own that is NOT stock: named is
        // named — no box either.
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Urgent', 'list', ['priority' => 'urgent']);
        $own = $this->page('?view=list&priority=urgent')->inertiaProps();
        $this->assertNotNull($own['savedViewCurrent']);
    }

    // ---------------------------------------------------------------- My tasks

    /**
     * ⚠️ TWO PICKERS, ONE SPACE ID. My Tasks keys its views on the personal
     * board — the id that board's own page uses too — and `scope` is the only
     * thing keeping each picker out of the other's rows.
     */
    public function test_my_tasks_and_the_personal_board_keep_separate_pickers(): void
    {
        $personalId = $this->personalId();

        $this->views->create($personalId, (int) $this->owner->id, 'Mine only', 'list', [], false, 'all');
        $this->views->create($personalId, (int) $this->owner->id, 'Board only', 'list', []);

        $mine = $this->minePage('?view=list');

        $names = collect($mine['savedViews'])->pluck('name')->all();
        $this->assertContains('Mine only', $names);
        $this->assertNotContains('Board only', $names, 'a board-scoped saved view bled into the mine picker.');

        $this->assertSame('all', $mine['scope'] ?? null);
        $this->assertSame(
            '/mine/views',
            $mine['toolbarChrome']['savedViews']['endpoint'] ?? null,
            'the mine picker must post to its own route family, never a board\'s.'
        );

        $this->actingAs($this->owner)->get('/spaces/' . $personalId . '?view=list')
            ->assertRedirect('/mine?view=list');
    }

    /**
     * ⚠️ THE WORKLOAD RIDES IN THE LINK, spelled as every other link on the
     * page spells it: `all` is the default and writes as nothing.
     */
    public function test_a_my_tasks_view_carries_its_scope_in_the_link(): void
    {
        $personalId = $this->personalId();

        $this->views->create(
            $personalId,
            (int) $this->owner->id,
            'Assigned week',
            'list',
            ['due' => 'week'],
            false,
            'assigned'
        );
        $this->views->create($personalId, (int) $this->owner->id, 'Everything', 'list', [], false, 'all');

        $props = $this->minePage('?view=list');

        $this->assertSame(
            '/mine?view=list&scope=assigned&due=week',
            $this->rowFor($props, 'Assigned week')['href']
        );
        // The whole page under the default workload is an empty state plus a
        // scope that writes as nothing — so reset=1 has to say it out loud,
        // exactly as it does on a board (see
        // test_a_view_of_the_whole_board_says_the_empty_state_out_loud()).
        $this->assertSame(
            '/mine?view=list&reset=1',
            $this->rowFor($props, 'Everything')['href']
        );
    }

    /**
     * ⚠️ THE SAME PRECEDENCE AS A BOARD, WITH ONE MORE PARAMETER. A bare
     * /tasks/mine is the one request the starred view answers; `?scope=` is
     * the reader saying what they want and must survive, exactly as `?view=`
     * does.
     */
    public function test_a_bare_my_tasks_URL_opens_the_default_and_a_named_scope_survives(): void
    {
        $personalId = $this->personalId();

        $this->views->create(
            $personalId,
            (int) $this->owner->id,
            'Assigned urgent',
            'board',
            ['priority' => 'urgent'],
            true,
            'assigned'
        );

        $props = $this->minePage();
        $this->assertSame('board', $props['view']);
        $this->assertSame('priority=urgent', $props['savedViewState']);
        $this->assertSame('assigned', $props['scope']);
        $this->assertNotNull($props['savedViewCurrent']);
        $this->assertSame('Assigned urgent', $props['savedViewCurrent']['name']);

        // A reader who names a workload is not sent to the default's.
        $scoped = $this->minePage('?scope=personal&view=list');
        $this->assertSame('personal', $scoped['scope']);
        $this->assertNull($scoped['savedViewCurrent']);
    }

    /**
     * ⚠️ THE SURFACE IS THE ROUTE, NOT THE PAYLOAD. /tasks/mine/views writes
     * My Tasks views (scope required, personal space resolved server-side);
     * the board family never reads a scope at all — a crafted one posted
     * there, even with the personal space's own id, writes the board view the
     * endpoint has always written. The two pickers' separation is enforced on
     * the server, not by which Blade template rendered an attribute.
     */
    public function test_each_route_family_writes_only_its_own_picker(): void
    {
        $personalId = $this->personalId();

        $this->actingAs($this->owner)
            ->postJson('/mine/views', [
                'name' => 'My week',
                'view' => 'list',
                'state' => 'due=week',
                'scope' => 'assigned',
            ])
            ->assertStatus(200);

        $mine = $this->views->forMine($personalId, (int) $this->owner->id);
        $this->assertSame(['My week'], $mine->pluck('name')->all());
        $this->assertSame('assigned', $mine->first()->scope);

        // A mine save that names no workload is refused, not stored as a
        // board row the poster would never find in this picker.
        $this->actingAs($this->owner)
            ->postJson('/mine/views', [
                'name' => 'No workload',
                'view' => 'list',
                'state' => '',
            ])
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        // The board family ignores a crafted scope — on any space, the
        // reader's own personal one included.
        foreach ([$this->spaceId => 'Not mine', $personalId => 'Board side'] as $spaceId => $name) {
            $this->actingAs($this->owner)
                ->postJson('/spaces/' . $spaceId . '/views', [
                    'name' => $name,
                    'view' => 'list',
                    'state' => '',
                    'scope' => 'assigned',
                ])
                ->assertStatus(200);

            $this->assertSame(
                [$name],
                $this->views->forSpace($spaceId, (int) $this->owner->id)->pluck('name')->all()
            );
        }

        $this->assertSame(['My week'], $mine->pluck('name')->all(), 'the mine picker gained nothing');
    }

    /**
     * ⚠️ UPDATE REFRESHES FILTERS AND SCREEN, NEVER THE WORKLOAD — through the
     * endpoint as well as the service, and the mine update route takes no
     * scope at all.
     */
    public function test_updating_through_the_mine_endpoint_keeps_the_workload(): void
    {
        $personalId = $this->personalId();
        $saved = $this->views->create(
            $personalId,
            (int) $this->owner->id,
            'Assigned week',
            'list',
            ['due' => 'week'],
            false,
            'assigned'
        );

        $this->actingAs($this->owner)
            ->postJson('/mine/views/' . $saved->id, [
                'view' => 'board',
                'state' => 'priority=urgent',
                'scope' => 'personal',
            ])
            ->assertStatus(200);

        $fresh = $saved->fresh();
        $this->assertSame('assigned', $fresh->scope, 'the posted scope must be ignored');
        $this->assertSame('board', $fresh->view);
        $this->assertSame('priority=urgent', $fresh->state);

        // And a board view's id is not reachable through the mine family.
        $board = $this->views->create($this->spaceId, (int) $this->owner->id, 'Board', 'list', []);

        $this->actingAs($this->owner)
            ->postJson('/mine/views/' . $board->id, ['name' => 'Stolen'])
            ->assertStatus(404);
    }

    /**
     * ⚠️ A NARROWED WORKLOAD IS AN ARRANGEMENT. `scope=assigned` with no
     * filters canonicalises to the empty state — scope is a column, not a
     * state parameter — and it is the case the column exists for, so the box
     * stands where the default workload draws the how-to sentence. And under
     * a narrowed scope no stock row lights: "Overdue, assigned" is not the
     * stock "Overdue", so it stays nameable too.
     */
    public function test_a_scoped_workload_is_nameable_and_no_preset_claims_it(): void
    {
        $this->personalId();

        $scoped = $this->minePage('?view=list&scope=assigned&reset=1');
        $this->assertTrue($this->nameBoxShows($scoped), 'a narrowed, filterless workload has something new to save.');

        $scopedStock = $this->minePage('?view=list&scope=assigned&done=hide&due=overdue');
        $this->assertTrue(
            $this->nameBoxShows($scopedStock),
            '"Overdue, assigned" is not the stock "Overdue" — it stays nameable.'
        );
        $this->assertFalse(
            $this->anyPresetOn($scopedStock['toolbarChrome']['savedViews']['presets']),
            'no stock preset may claim a scoped workload.'
        );

        // The default workload keeps the gate: a stock preset lights, so
        // there is nothing new to name.
        $stock = $this->minePage('?view=list&done=hide&due=overdue');
        $this->assertFalse($this->nameBoxShows($stock));
        $this->assertTrue($this->anyPresetOn($stock['toolbarChrome']['savedViews']['presets']));
    }

    // --------------------------------------------------------- calendar mode

    /**
     * dev-docs/2026-09-24-mine-views-menu.md, Phase 1: a default with a
     * calendar mode opens that window, on a board as well as on My Tasks.
     * `?cal=` still beats it, and a null mode (every calendar view saved
     * before this column existed) behaves exactly as it did.
     */
    public function test_a_board_default_with_a_mode_opens_that_calendar_window(): void
    {
        // ⚠️ BARE — a `?view=` on the URL is the reader speaking, and
        // `landingIn()` would answer null. Only a bare visit is the request
        // this default exists to answer. {@see TaskSavedViewService::landingIn()}.
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Agenda', 'calendar', [], true, null, 'day');

        $props = $this->page()->inertiaProps();

        $this->assertSame('calendar', $props['view']);
        $this->assertSame('day', $props['calendar']['mode']);
    }

    public function test_cal_beats_the_boards_default_mode(): void
    {
        // `cal` is not a ViewState::PARAMS key, so it alone does not make the
        // request "explicit" — the default's VIEW still lands, only its mode
        // is overridden by the URL.
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Agenda', 'calendar', [], true, null, 'day');

        $props = $this->page('?cal=month')->inertiaProps();

        $this->assertSame('calendar', $props['view']);
        $this->assertSame('month', $props['calendar']['mode']);
    }

    public function test_a_board_default_with_no_mode_behaves_as_before(): void
    {
        // The reader's own last window, not the fallback: a null mode leaves it alone.
        app(\App\Services\CalendarPreference::class)->remember((int) $this->owner->id, \App\Services\CalendarWindow::MODE_WEEK, []);
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Board calendar', 'calendar', [], true);

        $props = $this->page()->inertiaProps();

        $this->assertSame(\App\Services\CalendarWindow::MODE_WEEK, $props['calendar']['mode']);
    }

    public function test_a_my_tasks_default_with_a_mode_opens_that_calendar_window(): void
    {
        $personalId = $this->personalId();
        $this->views->create($personalId, (int) $this->owner->id, 'Agenda', 'calendar', [], true, 'all', 'days');

        $props = $this->minePage();

        $this->assertSame('calendar', $props['view']);
        $this->assertSame('days', $props['calendar']['mode']);
    }

    public function test_cal_beats_the_my_tasks_default_mode(): void
    {
        $personalId = $this->personalId();
        $this->views->create($personalId, (int) $this->owner->id, 'Agenda', 'calendar', [], true, 'all', 'days');

        $props = $this->minePage('?cal=year');

        $this->assertSame('calendar', $props['view']);
        $this->assertSame('year', $props['calendar']['mode']);
    }

    public function test_a_my_tasks_default_with_no_mode_behaves_as_before(): void
    {
        $personalId = $this->personalId();
        app(\App\Services\CalendarPreference::class)->remember((int) $this->owner->id, \App\Services\CalendarWindow::MODE_WEEK, []);
        $this->views->create($personalId, (int) $this->owner->id, 'Mine calendar', 'calendar', [], true, 'all');

        $props = $this->minePage();

        $this->assertSame(\App\Services\CalendarWindow::MODE_WEEK, $props['calendar']['mode']);
    }

    /** A picked row names `?view=`, so its link must carry the row's own `cal` — `savedViewsChrome()`. */
    public function test_a_calendar_views_row_link_carries_its_mode(): void
    {
        $personalId = $this->personalId();
        $this->views->create($personalId, (int) $this->owner->id, 'Agenda', 'calendar', ['due' => 'week'], false, 'all', 'day');
        $this->views->create($personalId, (int) $this->owner->id, 'Plain', 'calendar', ['due' => 'week'], false, 'all');
        $this->views->create($this->spaceId, (int) $this->owner->id, 'Board week', 'calendar', ['due' => 'week'], false, null, 'week');

        $mine = $this->minePage('?view=list');
        $this->assertSame('/mine?view=calendar&cal=day&due=week', $this->rowFor($mine, 'Agenda')['href']);
        $this->assertSame('/mine?view=calendar&due=week', $this->rowFor($mine, 'Plain')['href']);

        $board = $this->page('?view=list')->inertiaProps();
        $this->assertSame($this->arrivedBoardPath() . '?view=calendar&cal=week&due=week', $this->rowFor($board, 'Board week')['href']);
    }

    // ---------------------------------------------------------------- helpers

    /**
     * The reader's personal space, made the way /tasks/mine makes it.
     *
     * @return int
     */
    private function personalId(): int
    {
        $id = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    /**
     * ⚠️ RETURNS PROPS, NOT MARKUP — REVISED. `/mine` answers Inertia now
     * (the Blade page and `tasks.react_mine` are both gone), the same flip
     * {@see self::page()}'s own docblock already records for `/spaces/…`.
     * Every caller below used to scrape `saved-views.blade.php`'s own
     * `data-saved-*` attributes and CSS classes, none of which exist in the
     * DOM any more — the same three server facts
     * `SavedViewsPicker.tsx` draws them from (`view`/`scope`/`savedViewState`
     * top-level, `savedViewCurrent`, `toolbarChrome.savedViews.presets[].isOn`/
     * `.rows[].href`) are real props instead. See
     * {@see self::rowFor()}/{@see self::anyPresetOn()}/{@see self::nameBoxShows()}.
     *
     * @param string $query
     * @return array<string, mixed>
     */
    private function minePage(string $query = ''): array
    {
        return $this->actingAs($this->owner)
            ->get('/mine' . $query)
            ->assertStatus(200)
            ->inertiaProps();
    }

    /**
     * The URL the picker offers for one saved view, by name.
     *
     * ⚠️ CONVERTED FOR THE BOARD FLIP. The markup this used to scrape
     * (`saved-views.blade.php`'s `<a class="tasks-saved-option">`) is gone
     * from a board response; the same fact is now {@see self::rowFor()}'s own
     * `href`, read off the live page rather than rebuilt by hand — which is
     * what keeps this helper's promise ("the link is followed, not merely
     * asserted as a string") true of its two remaining callers.
     *
     * @param string $name
     * @return string
     */
    private function hrefOf(string $name): string
    {
        return $this->rowFor($this->page()->inertiaProps(), $name)['href'];
    }

    /**
     * One of this board's saved-view rows, by name — the top-level
     * `savedViews` entry (name, id, …) merged with its
     * `toolbarChrome.savedViews.rows` counterpart (href, unavailable),
     * matched by `id` the way `props.ts`'s own `MineSavedViewRowChrome`
     * docblock says the two are joined ("One entry per `savedViews` row, same
     * order, matched by `id`.").
     *
     * @param array<string, mixed> $props
     * @param string $name
     * @return array<string, mixed>
     */
    private function rowFor(array $props, string $name): array
    {
        $saved = collect($props['savedViews'])->firstWhere('name', $name);
        $this->assertNotNull($saved, sprintf('no saved view called "%s" is drawn', $name));

        $chrome = collect($props['toolbarChrome']['savedViews']['rows'])->firstWhere('id', $saved['id']);
        $this->assertNotNull($chrome, sprintf('"%s" has no matching row in toolbarChrome.savedViews.rows', $name));

        return $saved + $chrome;
    }

    /**
     * The path this board answers at when `page()` asks for it — bare id, no
     * slug. Every href `MineScreen::chrome()` builds off this board's own
     * `$base` is the PATH THE READER ARRIVED BY
     * ({@see \App\Http\Controllers\SpaceController::show()}'s own comment on
     * `$request->getPathInfo()`), never `SpacePath::for()` rebuilt from the
     * id — {@see \Tests\Tasks\BoardPageReactTest::test_the_chrome_is_the_boards_own_and_is_pointed_at_this_board()}
     * states the same rule at length. `page()` always asks via the bare id, so
     * this is what every such href must equal.
     *
     * @return string
     */
    private function arrivedBoardPath(): string
    {
        return '/spaces/' . $this->spaceId;
    }

    /**
     * The view switcher's own `board` tab, off the top-level `tabs` prop —
     * {@see \App\Services\Mine\MineScreen::tabs()}'s `$href` closure.
     *
     * @param array<string, mixed> $props
     * @return array<string, mixed>
     */
    private function boardTabHref(array $props): string
    {
        $board = collect($props['tabs']['items'])->firstWhere('key', 'board');
        $this->assertNotNull($board, 'the switcher drew no Board tab at all.');

        return $board['href'];
    }

    /**
     * Whether any stock preset is lit — `toolbarChrome.savedViews.presets[].isOn`.
     *
     * @param array<int, array<string, mixed>> $presets
     * @return bool
     */
    private function anyPresetOn(array $presets): bool
    {
        return in_array(true, array_column($presets, 'isOn'), true);
    }

    /**
     * Whether the picker's name box would be drawn —
     * `useSavedViews.ts`'s own `showAddBox`:
     *
     *     const scopeNarrows = options.scope !== 'all';
     *     const showAddBox = (options.state !== '' || scopeNarrows)
     *         && stockState === null && currentRow === null;
     *
     * On a BOARD, which carries no scope axis, `scope` is always `'all'` and
     * this collapses to the three-fact rule
     * {@see self::test_the_name_box_stands_only_where_there_is_something_to_save()}'s
     * own docblock names (nothing new to save the moment `savedViewCurrent`
     * names a row, a stock preset is lit, or the screen is untouched). On My
     * tasks a NARROWED SCOPE counts as something new even with an otherwise
     * empty state — "scope is a column, not a state parameter" — which is
     * the fact {@see \Tests\Tasks\SavedViewPageTest::test_a_scoped_workload_is_nameable_and_no_preset_claims_it()}
     * exists to pin. `stockState` is folded into `anyPresetOn()` here rather
     * than kept as its own branch: {@see \App\Services\Mine\MineScreen::savedViewsChrome()}'s
     * own `isOn` is already `$savedViewCurrent === null && !$savedScopeNarrows
     * && …`, so a narrowed scope already forces every preset's `isOn` false
     * server-side.
     *
     * @param array<string, mixed> $props
     */
    private function nameBoxShows(array $props): bool
    {
        $scopeNarrows = ($props['scope'] ?? 'all') !== 'all';

        return ($props['savedViewState'] !== '' || $scopeNarrows)
            && !$this->anyPresetOn($props['toolbarChrome']['savedViews']['presets'])
            && $props['savedViewCurrent'] === null;
    }

    /**
     * @param string $view
     * @param string $state
     * @return void
     */
    private function remember(string $view, string $state): void
    {
        $this->actingAs($this->owner)
            ->postJson('/preferences/view-state', [
                'space_id' => $this->spaceId,
                'view' => $view,
                'state' => $state,
            ])
            ->assertStatus(200);
    }

    /**
     * ⚠️ RETURNS THE RESPONSE, NOT THE MARKUP — the board flip
     * (`SpaceController::show()`) answers all four work views with Inertia
     * now, so a caller reads `->inertiaProps()` off this rather than a string.
     * `?view=notes`/`?view=files` still hand off to their own controllers,
     * which answer Inertia too (a separate, earlier stage) but with different
     * props — no caller here still needs their markup.
     *
     * ⚠️ ASSERTS 200 REGARDLESS, because half this file's assertions are
     * NEGATIVE (`assertNull`, "no preset is on") and an error page would
     * satisfy those just as emptily as a real one — the status check is what
     * keeps a 500 from turning every one of them vacuously green.
     *
     * @param string $query
     * @return TestResponse
     */
    private function page(string $query = ''): TestResponse
    {
        return $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . $query)
            ->assertStatus(200);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
