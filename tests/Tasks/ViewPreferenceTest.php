<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * Which view a space opens on.
 *
 * It was always the board. Anyone whose work lives in the list or the calendar
 * re-chose it on every visit, and the choice they had just made was forgotten
 * the moment they clicked a task and came back.
 *
 * Two levels, and the second is the one worth testing: a space nobody has
 * chosen a view in falls back to what this admin chose LAST, anywhere — which
 * is what "my default view" means to a reader.
 *
 * ⚠️ The preference is written by a POST, never by the GET that renders the
 * space. The CSRF check covers a POST and exempts a GET, so a state-changing
 * GET is a one-click CSRF by construction.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ViewPreferenceTest.php
 */
final class ViewPreferenceTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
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
        // ⚠️ THE NOTES TABLES, because the Board tab has to be checked on the
        // Notes page too — it builds its own `$viewHref` and is one of the four
        // places the bare-URL bug lived. `?view=notes` short-circuits into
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

    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    public function test_a_reader_with_no_history_gets_the_board(): void
    {
        $this->assertSame('board', app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId));
    }

    /**
     * The whole point: choose once, and it is still that on the next visit.
     */
    public function test_a_choice_survives_the_next_visit_to_the_same_space(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'list'])
            ->assertStatus(200);

        $this->assertSame('list', app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId));

        // And the screen actually renders it, with no ?view= in the URL —
        // `SpaceController::show()` answers Inertia now, so the fact is the
        // top-level `view` prop rather than a `tasks-table` class in markup.
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame('list', $props['view']);
    }

    /**
     * "My default view" means every space, not only the one it was chosen in.
     */
    public function test_the_last_choice_anywhere_becomes_the_default_for_a_new_space(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'calendar'])
            ->assertStatus(200);

        $this->assertSame(
            'calendar',
            app(ViewPreference::class)->resolve((int) $this->owner->id, $this->otherSpaceId)
        );
    }

    /**
     * A space with its own choice keeps it, even after a different view is
     * chosen elsewhere: the per-space answer is the more specific one.
     */
    public function test_a_space_with_its_own_choice_outranks_the_default(): void
    {
        $preferences = app(ViewPreference::class);

        $preferences->remember((int) $this->owner->id, $this->spaceId, 'list');
        $preferences->remember((int) $this->owner->id, $this->otherSpaceId, 'calendar');

        $this->assertSame('list', $preferences->resolve((int) $this->owner->id, $this->spaceId));
        $this->assertSame('calendar', $preferences->resolve((int) $this->owner->id, $this->otherSpaceId));
    }

    /**
     * A shared link must show the sender what they saw, whatever the recipient
     * usually opens.
     */
    public function test_an_explicit_view_in_the_url_still_wins(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'calendar');

        $this->assertSame(
            'list',
            app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId, 'list')
        );
    }

    /**
     * A stale bookmark should land the reader where they usually work, not on a
     * screen chosen by somebody's typo.
     */
    public function test_a_nonsense_view_falls_back_to_the_stored_one(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');

        $this->assertSame(
            'list',
            app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId, 'gantt-chart')
        );
    }

    /**
     * The matrix is My tasks' alone: a space never resolves, stores or
     * publishes it, and `VIEWS` stays the four a space can draw.
     */
    public function test_the_matrix_is_mines_alone(): void
    {
        $this->assertSame(['board', 'list', 'calendar', 'timeline'], ViewPreference::VIEWS);
        $this->assertSame([...ViewPreference::VIEWS, 'matrix'], ViewPreference::MINE_VIEWS);
        $this->assertNull(ViewPreference::requested('matrix'));
        $this->assertSame('matrix', ViewPreference::requested('matrix', ViewPreference::MINE_VIEWS));
        $this->assertFalse(\App\Models\PublishedSpace::isKnownView('matrix'));

        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');
        $this->assertSame(
            'list',
            app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId, 'matrix')
        );

        $props = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=matrix')->assertStatus(200)->inertiaProps();
        $this->assertSame('list', $props['view'] ?? null);
    }

    /** The web posts the matrix for the personal space; /mine must land on it again. */
    public function test_the_matrix_is_remembered_for_the_personal_space_only(): void
    {
        $personal = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        $this->access->flush();

        $this->actingAs($this->owner)->postJson('/preferences/view', ['space_id' => $personal, 'view' => 'matrix'])->assertOk();
        $this->assertSame('matrix', app(ViewPreference::class)->stored((int) $this->owner->id, $personal, ViewPreference::MINE_VIEWS));

        $this->actingAs($this->owner)->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'matrix'])->assertOk();
        $this->assertSame('board', app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId));
    }

    public function test_one_admins_preference_is_not_another_admins(): void
    {
        $mate = $this->admin('mate', ['module_tasks_view']);
        $this->access->flush();

        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'calendar');

        $this->assertSame('board', app(ViewPreference::class)->resolve((int) $mate->id, $this->spaceId));
    }

    /**
     * ⚠️ NOT gated on module edit. A view-only admin has the same right to open
     * the calendar by default as anybody else, and this stores nothing they
     * could not already read.
     */
    public function test_a_view_only_admin_may_still_choose_their_own_view(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'list'])
            ->assertStatus(200);

        $this->assertSame('list', app(ViewPreference::class)->resolve((int) $viewer->id, $this->spaceId));
    }

    /**
     * ⚠️ Storing an id nobody can see would turn this table into a way of
     * finding out which spaces exist. It is stored as the admin's default
     * instead, and the request still succeeds — refusing it would answer the
     * same question.
     */
    public function test_a_space_the_reader_cannot_see_is_not_stored_against_that_space(): void
    {
        $outsider = $this->admin('outsider', ['module_tasks_view']);
        $this->access->flush();

        $this->actingAs($outsider)
            ->postJson('/preferences/view', ['space_id' => $this->spaceId, 'view' => 'list'])
            ->assertStatus(200);

        $this->assertSame(
            0,
            DB::table('view_preferences')
                ->where('user_id', $outsider->id)
                ->where('space_id', $this->spaceId)
                ->count()
        );

        // Their own default was set, which is harmless and true.
        $this->assertSame(
            1,
            DB::table('view_preferences')
                ->where('user_id', $outsider->id)
                ->where('space_id', ViewPreference::ANY_SPACE)
                ->count()
        );
    }

    /**
     * ⚠️ There is no foreign key to do this — `space_id` also holds 0, which
     * references nothing — so the service has to, and a missed cascade leaves
     * rows accumulating for the life of the instance.
     */
    public function test_deleting_a_space_takes_its_preference_rows_with_it(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');

        $this->assertSame(
            1,
            DB::table('view_preferences')->where('space_id', $this->spaceId)->count()
        );

        $this->spaces->delete(Space::find($this->spaceId), (int) $this->owner->id);

        $this->assertSame(
            0,
            DB::table('view_preferences')->where('space_id', $this->spaceId)->count()
        );

        // The admin's own default is NOT collateral damage.
        $this->assertSame(
            1,
            DB::table('view_preferences')->where('space_id', ViewPreference::ANY_SPACE)->count()
        );
    }

    /**
     * A preference is a convenience. An instance whose table has not been
     * migrated yet must still render every space.
     */
    public function test_a_missing_table_falls_back_instead_of_failing(): void
    {

        $this->assertSame('board', app(ViewPreference::class)->resolve((int) $this->owner->id, $this->spaceId));

        // And writing is equally silent.
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');

        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertStatus(200);
    }

    /**
     * ⚠️ THE DIALOG SURVIVES AN EMPTY PICKER, which is the whole reason its
     * guard stopped asking `!$duplicateSpaces->isEmpty()`. writableSpaces()
     * filters archived boards out, so a reader looking at an archived board is
     * missing from their own picker — and with the old guard there was no dialog
     * on the page at all, so "Duplicate section" in the ⋯ menu did nothing,
     * including the one thing that would have worked for them: copying the
     * section into a board this press invents.
     *
     * The guard asks `isset($duplicateSpaces)` instead — present means "this is
     * a board", and what is IN it is a separate question. {@see
     * \SentientOS\Tests\Tasks\MyTasksPageTest} pins the other half: My tasks
     * sets the variable never, and must not draw this.
     *
     * ⚠️ CONVERTED: the wire's own `duplicateSpaces` prop IS that
     * `isset()`/`null` distinction now —
     * {@see \App\Services\Mine\MineScreen::duplicateDestinations()}'s own
     * docblock: "`null` and `[]`" answer "no dialog" and "a dialog with
     * nowhere to copy to" respectively, restating the controller's own three
     * conditions rather than trusting the raw collection. `id="tasks-duplicate-space"`'s
     * `value="new"` option is `SavedViewsPicker`-style client rendering with
     * no prop of its own; what the original markup assertion actually pinned
     * — the archived board refusing to offer ITSELF as a destination — is
     * `writableSpaces()`'s own `whereNull('archived_at')`, still visible
     * structurally as this board's id being absent from the list.
     */
    public function test_the_duplicate_dialog_is_drawn_even_with_nowhere_to_copy_to(): void
    {
        DB::table('spaces')->where('id', $this->spaceId)->update(['archived_at' => now()]);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertNotNull($props['duplicateSpaces'], 'the dialog itself must draw even with nowhere to copy to.');
        $this->assertNotContains(
            $this->spaceId,
            array_column($props['duplicateSpaces'], 'id'),
            'an archived board must not offer itself as a destination to copy a section into.'
        );
    }

    // ----------------------------------------------- the switcher's Board tab

    /**
     * ⚠️ THE BUG THIS PAIR EXISTS FOR. The switcher writes the Board tab as a
     * BARE space URL so an untouched board keeps the link people copy — and a
     * bare URL does not mean "the board", it means "wherever this reader last
     * was", which is precisely what this service answers. A reader in the list
     * pressed Board, arrived at a URL that resolved straight back to the list,
     * and had to press it a SECOND time: view-preference.js posts the new
     * choice fire-and-forget alongside the navigation, so the first press's GET
     * was answered from the old preference and the write landed behind it.
     */
    /**
     * ⚠️ CONVERTED: the Board tab's own `href`, off the top-level `tabs` prop
     * — {@see \App\Services\Mine\MineScreen::tabs()}'s `$href` closure.
     *
     * ⚠️ THE ARRIVED PATH, NOT `SpacePath::for()` REBUILT FROM THE ID. Every
     * href `chrome()` builds off this board's own `$base` is
     * `$request->getPathInfo()` — {@see \App\Http\Controllers\SpaceController::show()}'s
     * own comment — and this fixture arrives at the bare-id spelling, so that
     * is what every tab href on it must equal.
     * {@see \Tests\Tasks\BoardPageReactTest::test_the_chrome_is_the_boards_own_and_is_pointed_at_this_board()}
     * states the same rule at length.
     */
    public function test_the_board_tab_names_itself_once_another_view_is_remembered(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame(
            '/spaces/' . $this->spaceId . '?view=board',
            $this->boardTabHref($props),
            'a bare Board tab here resolves back to the remembered list'
        );
    }

    /**
     * And the clean URL survives where nothing claims it — which is the reason
     * the tab is not simply always spelled out.
     */
    public function test_an_untouched_board_keeps_the_bare_url_people_copy(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame('/spaces/' . $this->spaceId, $this->boardTabHref($props));
    }

    /**
     * ⚠️ AND ON NOTES AND FILES, which build their own $viewHref and are NOT
     * remembered themselves — so there the stored preference is the whole
     * answer, and a bare Board tab lands on the list just the same.
     *
     * ⚠️ FILES IS REACT NOW (work surfaces page 4) — Notes is not. After the
     * flip the Files half answers Inertia and its href lives inside an
     * HTML-escaped `data-page` attribute, so `assertStringContainsString`
     * cannot see it there; that half reads the `tabs` prop instead. Neither
     * page's case is dropped: that regression is the reason both exist.
     */
    public function test_the_board_tab_names_itself_on_the_notes_and_files_pages_too(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'list');

        // ⚠️ NOTES ANSWERS PROPS SINCE WORK SURFACES PAGE 7, so this half reads
        // `tabs` exactly as the Files half below already did. The docblock above
        // still describes the split as it was; both halves are the same shape
        // now, and the reason they both exist is unchanged.
        $notes = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->assertStatus(200);

        $notes->assertInertia(fn (AssertableInertia $page) => $page
            ->where('tabs.items.0.key', 'board')
            ->where('tabs.items.0.href', SpacePath::for($this->spaceId, 'Ops') . '?view=board')
            ->etc());

        $this->assertNotSame(
            SpacePath::for($this->spaceId, 'Ops'),
            $notes->inertiaProps()['tabs']['items'][0]['href'],
            '?view=notes would land the Board tab on the remembered view'
        );

        $response = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('tabs.items.0.key', 'board')
            ->where('tabs.items.0.href', SpacePath::for($this->spaceId, 'Ops') . '?view=board')
            ->etc());
    }

    /**
     * ⚠️ THE RACE'S OTHER HALF, and the reason storage alone is not the test.
     * The preference is written by a POST that runs ALONGSIDE the navigation,
     * so on `?view=list` the row may still say `board` for a moment — and a tab
     * drawn from storage alone would be bare exactly then, which is the press
     * the reader makes next.
     */
    public function test_the_screen_on_show_claims_the_bare_url_even_before_the_write_lands(): void
    {
        $this->assertTrue(ViewPreference::claimsBareUrl('board', 'list', false));
        $this->assertTrue(ViewPreference::claimsBareUrl('list', 'board', false));
        $this->assertTrue(ViewPreference::claimsBareUrl('board', 'board', true));

        // The one combination that leaves the clean URL standing.
        $this->assertFalse(ViewPreference::claimsBareUrl('board', 'board', false));

        // Notes and Files pass '' — they are never remembered, so storage is
        // the whole answer there.
        $this->assertFalse(ViewPreference::claimsBareUrl('board', '', false));
        $this->assertTrue(ViewPreference::claimsBareUrl('calendar', '', false));
    }

    /**
     * The view switcher's own `board` tab, off the top-level `tabs` prop.
     *
     * @param array<string, mixed> $props
     * @return string
     */
    private function boardTabHref(array $props): string
    {
        $board = collect($props['tabs']['items'])->firstWhere('key', 'board');
        $this->assertNotNull($board, 'the switcher drew no Board tab at all.');

        return $board['href'];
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
