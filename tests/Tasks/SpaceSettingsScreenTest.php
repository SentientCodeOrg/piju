<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * The settings screen offers exactly what the reader may actually do.
 *
 * This screen spent its first release read-only, which meant a space could
 * never grow a section and a board could never become a board. It writes now,
 * and the thing worth pinning is not that the controls exist but that they
 * follow the TWO rights the endpoints behind them check:
 *
 *  - sections and labels need `canEdit`;
 *  - members and team grants need `canManage` (owner).
 *
 * Rendering one flag for both would offer an editor the membership controls the
 * service refuses — a 403 the reader reads as a bug.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SpaceSettingsScreenTest.php
 */
final class SpaceSettingsScreenTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // The column that says a space is one admin's own, and the unique key
        // that keeps it that way.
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
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private int $spaceId = 0;
    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // create() makes its author the owner, which is the role the membership
        // half of this screen needs.
        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    public function test_an_owner_is_offered_every_editor(): void
    {
        // ⚠️ THE PAGE IS REACT NOW (work surfaces page 9), SO READING THE
        // RESPONSE BODY AS HTML PROVES NOTHING HERE — `assertInertia()` reads
        // the props instead.
        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/SpaceSettings')
                ->where('canEdit', true)
                ->where('canManage', true)
                ->has('sections')
                ->has('labels')
                ->has('fields')
                ->has('tabs', 6)
                ->where('appShell', true)
                // ⚠️ AND NOT THE SHARING HALF. Who can see the board, who is
                // named on it and which teams hold it are asked from the
                // board's own header now — a copy here would be a second
                // place to change one thing. `SpaceMast::access()`, fetched
                // as a partial visit, is what carries them.
                ->missing('members')
                ->missing('teamGrants')
                ->missing('assignable')
                ->etc());
    }

    /**
     * The screen used to say so in a comment. Now it is a test: a reader who
     * lands here must be able to add a section, or the board cannot grow one.
     */
    public function test_a_section_can_be_added_from_the_screen(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/sections', ['name' => 'Doing'])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(1, DB::table('sections')->where('space_id', $this->spaceId)->count());
    }

    /**
     * An editor may shape the board but not its roster — the split the two
     * flags exist for.
     */
    public function test_an_editor_gets_the_section_editor_and_not_the_membership_one(): void
    {
        $editor = $this->admin('editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($editor)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('canEdit', true)
                ->where('canManage', false)
                ->has('tabs', 3)
                ->missing('members')
                ->etc());
    }

    /**
     * ⚠️ A PERSONAL SPACE GETS THE HALF OF THIS SCREEN THAT SHAPES THE WORK —
     * sections, labels and fields — and none of the half that shapes the space.
     * It cannot be renamed, recoloured, archived, linked to a project, deleted
     * or shared, so those controls would each be offering a 422.
     */
    public function test_a_personal_space_shapes_the_work_and_not_the_space(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($this->owner)->get('/spaces/' . $personal->id . '/settings')
            ->assertRedirect('/mine/settings');

        $this->actingAs($this->owner)->get('/mine/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('space.isPersonal', true)
                ->has('tabs', 3)
                ->where('publication', null)
                ->where('viewTabs', [])
                ->etc());
    }

    /**
     * A viewer gets a page to read and nothing to press.
     */
    public function test_a_viewer_is_offered_nothing_to_press(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        // ⚠️ THE FORM-ID/DOM CLAIMS MOVED TO VITEST — `SectionsPane.test.tsx`
        // asserts `canEdit:false` renders no `Pressable` and no `Field`. What
        // is left to pin server-side is the flag that DRIVES that rendering.
        $this->actingAs($viewer)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('canEdit', false)
                ->where('canManage', false)
                ->etc());
    }

    /**
     * ⚠️ The label colour reaches a `style` attribute.
     *
     * LabelRequest only started demanding a six-digit hex today, so rows that
     * predate it still exist. Blade escapes the quotes, but a semicolon inside
     * a style attribute opens a second CSS declaration — the view therefore
     * re-checks the shape and drops anything else rather than printing it.
     */
    public function test_a_colour_that_is_not_a_hex_is_not_printed_into_the_style_attribute(): void
    {
        DB::table('labels')->insert([
            'space_id' => $this->spaceId,
            'name' => 'Legacy',
            'color' => 'red;position:fixed',
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);

        $response = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('labels.0.name', 'Legacy')
            ->where('labels.0.colour.colored', null)
            ->where('labels.0.colour.hex', '#667eea')
            ->etc());

        // ⚠️ THE ONE RAW-HTML ASSERTION THIS PAGE KEEPS ON PURPOSE. The props
        // are escaped JSON in the document, and the whole point is that the
        // un-checked value never leaves the server — a props-JSON assertion
        // alone would not catch a re-validation that got skipped.
        $this->assertStringNotContainsString('position:fixed', $response->getContent());
    }

    /**
     * And the rule that stops the next one being stored at all.
     */
    public function test_a_colour_that_is_not_a_hex_is_refused_on_the_way_in(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/labels', [
                'name' => 'Injected',
                'color' => 'red;position:fixed',
            ])
            ->assertStatus(422);

        $this->assertSame(0, DB::table('labels')->where('name', 'Injected')->count());
    }

    /**
     * A space's description was storable from the first migration and printed
     * on the space card from the first list screen — and there was nowhere to
     * type it, so every card printed nothing. The box is the missing half.
     *
     * ⚠️ AND IT IS ON THE BOARD, NOT ON THIS SCREEN. It moved to the header it
     * is read in, along with the name, the colour and the icon — a field here
     * as well would be a second place to change one fact, free to disagree with
     * the first.
     *
     * ⚠️ THE FIELD IS THE PANEL'S NOW, not a textarea in the page flow. It was
     * drawn above the toolbar on EVERY board whether or not the board had
     * anything to say — 30px of every load holding a placeholder — and the icon
     * picker's panel had carried the same field all along. What the board shows
     * at rest is the note itself, beside the name, only when there is one.
     */
    public function test_the_description_box_is_on_the_board_and_not_on_the_settings_screen(): void
    {
        // ⚠️ THE MASTHEAD'S PROPS, NOT `tasks-identity-description`. The board
        // answers Inertia now, so the editor is `IdentityEditor.tsx` inside
        // `MastHost.tsx` and there is no server-written class to find. What
        // says the box is HERE is that the board's masthead carries the field's
        // value and tells the reader they may change it — the two things the
        // editor is built from.
        $mast = $this->boardMast();

        $this->assertArrayHasKey('description', $mast, 'the board must carry the field the editor edits.');
        $this->assertTrue($mast['canManage'], 'and tell an owner they may change it, or no editor is drawn.');

        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->missing('space.description')
                ->missing('space.color')
                ->missing('space.icon')
                ->etc());
    }

    /**
     * ⚠️ `SpaceRequest` STILL REQUIRES `name` ON EVERY UPDATE, whatever else a
     * caller sends. `?panel=settings` used to be fetched here to prove a
     * hidden `tasks-space-name` field rode along with the one Blade control
     * that posted to this endpoint without a visible name box — that
     * fragment (`space-settings-body.blade.php`) is gone, and with it the
     * reason to fetch it; the validation rule it existed to satisfy is not,
     * and stays pinned directly against the endpoint.
     */
    public function test_updating_a_space_without_a_name_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', ['project_id' => null])
            ->assertStatus(422);
    }

    /**
     * ⚠️ BOTH SCREENS, from one saved value. The card and the board header
     * answer "what is this space for", and a description that reached only one
     * of them would leave the other saying nothing about a space that has an
     * answer.
     */
    public function test_a_saved_description_reaches_the_spaces_list_and_the_board(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'description' => 'Everything that keeps the lights on.',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(
            'Everything that keeps the lights on.',
            DB::table('spaces')->where('id', $this->spaceId)->value('description')
        );

        // ⚠️ THE PROP, NOT THE MARKUP, SINCE PAGE 5 (2026-09-06). `/spaces`
        // answers Inertia, so `tasks-space-description` is a class the server
        // no longer writes — the card draws it from `spaces[].description`.
        // Asserting the prop says the same thing this test always meant: the
        // one saved value reached the list as well as the board.
        $row = collect(
            $this->actingAs($this->owner)->get('/spaces')->assertStatus(200)->inertiaProps()['spaces']
        )->firstWhere('id', $this->spaceId);

        $this->assertNotNull($row, 'the saved board is on the list');
        $this->assertSame('Everything that keeps the lights on.', $row['description']);

        // ⚠️ AND THE BOARD IS A PROP NOW TOO, for the same reason the list
        // became one a page earlier: `/spaces/{space}` answers Inertia, so
        // `app-bar-note` is a class the server no longer writes — the note is
        // drawn from `mast.description`. Asserting the prop says the same
        // thing this test always meant, and says it in a way the Inertia
        // payload cannot satisfy by accident: the props JSON carries every
        // string on the page, so `assertStringContainsString` on the body
        // would now pass whether or not the note reached the masthead at all.
        $this->assertSame(
            'Everything that keeps the lights on.',
            $this->boardMast()['description'],
            'the one saved value must reach the board\'s header as well as the list.'
        );
    }

    /**
     * Cleared rather than blanked: an empty box means the space has no
     * description, and a present-but-empty string would have the card reserve
     * a line for nothing.
     */
    public function test_an_empty_description_clears_the_column(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'description' => 'Temporary.',
            ])
            ->assertStatus(200);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'description' => null,
            ])
            ->assertStatus(200);

        $this->assertNull(DB::table('spaces')->where('id', $this->spaceId)->value('description'));

        // ⚠️ THE EMPTY STRING, NOT A MISSING KEY — and the distinction is the
        // whole test. `SpaceMast::for()` sends `(string) ($space->description
        // ?? '')`, so a cleared board says "I have nothing to say" rather than
        // "I was not asked"; `Mast.tsx` draws the note only on a non-empty
        // string, which is what keeps an empty board off "Owner · · 14 tasks".
        //
        // ⚠️ THE `hidden` NODE THAT USED TO BE ASSERTED HERE IS THE CLIENT'S
        // NOW. It was there because `space-identity.js` painted the note by
        // finding an existing `[data-identity-intro]` and writing into it, so
        // with no node at all the FIRST description typed into the panel saved
        // and changed nothing until the next load. React re-renders from the
        // prop instead, so there is nothing for a node to be reserved for —
        // `packages/ui/__tests__/app/Mast.test.tsx` owns that side.
        $owned = $this->boardMast();

        $this->assertSame('', $owned['description'], 'a cleared description is empty, never the old sentence.');
        $this->assertTrue($owned['canManage'], 'the owner may still set a new one.');

        // A reader who cannot edit it gets no editor at all, which is what the
        // paragraph always did.
        $viewer = $this->admin('intro-viewer', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $read = $this->boardMast($viewer);

        $this->assertSame('', $read['description']);
        $this->assertFalse(
            $read['canManage'],
            'a viewer must not be offered the identity editor — TaskSpaceService::update() calls '
            . 'assertCanManage(), so a field here would be offering a 403.'
        );
        $this->assertNull($read['settingsHref'], 'nor the gear behind it.');
    }

    /**
     * ⚠️ THE NAME AND THE ICON ARE EDITED WHERE THEY ARE READ, and by the
     * OWNER only — TaskSpaceService::update() calls assertCanManage(), so a
     * board an editor may fill with work is still a board they may not rename.
     */
    public function test_the_heading_is_a_field_for_an_owner_and_a_heading_for_an_editor(): void
    {
        // ⚠️ ONE BOOLEAN WHERE THERE WERE THREE CLASSES. `data-identity-open`,
        // `tasks-identity-pop` and `data-identity-field="name"` were three
        // server-written attributes the Blade header drew behind one `@if`;
        // the React masthead branches on `mast.canManage`
        // (`Mast.tsx:1142`, and the whole `IdentityEditor` behind it), so that
        // flag IS the control's presence. Both arms are asserted, or a
        // masthead that simply stopped drawing an editor would pass the second.
        $owned = $this->boardMast();

        $this->assertTrue($owned['canManage'], 'an owner gets the name as a FIELD.');
        $this->assertSame('Ops', $owned['name']);
        $this->assertNotNull($owned['settingsHref'], 'and the gear the editor sits beside.');

        $editor = $this->admin('identity-editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $read = $this->boardMast($editor);

        $this->assertFalse(
            $read['canManage'],
            'TaskSpaceService::update() calls assertCanManage(), so a board an editor may fill with work '
            . 'is still a board they may not rename — the field must not be offered.'
        );
        $this->assertNull($read['settingsHref']);
        // The name is still on screen; it is simply not a control.
        $this->assertSame('Ops', $read['name']);
    }

    /**
     * ⚠️ A PERSONAL BOARD REFUSES ALL OF IT. TaskSpaceService::update() calls
     * assertNotPersonal(), so a field there would be offering a 422.
     *
     * ⚠️ RE-POINTED AT `mast.kind`, NOT THE IDENTITY-EDITOR MARKUP — `/mine`
     * answers Inertia unconditionally now, so `data-identity-field`,
     * `data-identity-open`, `.app-bar-note` and `tasks-identity-description`
     * (all `IdentityEditor.tsx`/`Mast.tsx` DOM, mounted only by
     * `resources/js/web/app/board/MastHost.tsx`, a BOARD-only container
     * `/mine`'s own screen never imports) are never in this response at all.
     * The fact they stood for lives one level up, on the wire:
     * {@see \App\Services\Mine\MineScreen::mast()}'s own bundle is
     * `kind: 'mine'`, and unlike {@see \App\Services\SpaceMast::for()}'s
     * `'board'` bundle ({@see self::boardMast()}, this file's own sibling
     * check) it carries no `canManage`, no editable `name`, no
     * `settingsHref` at all — there is no space-shaped masthead here for an
     * identity editor to hang off, which is the same "refuses all of it"
     * the docblock above names, one layer down.
     */
    public function test_a_personal_board_keeps_a_plain_heading(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($this->owner)->get('/spaces/' . $personal->id)
            ->assertRedirect('/mine');

        $mast = $this->actingAs($this->owner)->get('/mine')
            ->assertStatus(200)
            ->inertiaProps('mast');

        $this->assertSame('mine', $mast['kind']);
        $this->assertArrayNotHasKey('canManage', $mast);
        $this->assertArrayNotHasKey('name', $mast);
        $this->assertArrayNotHasKey('settingsHref', $mast);
    }

    /**
     * The column is a `text` and the card clamps to three lines, so the rule
     * and the box agree on where the sentence stops.
     */
    public function test_a_description_longer_than_the_box_allows_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'description' => str_repeat('a', 1001),
            ])
            ->assertStatus(422);

        $this->assertNull(DB::table('spaces')->where('id', $this->spaceId)->value('description'));
    }

    /**
     * It is prose, not Markdown and not markup: the card and the board header
     * both print it into HTML.
     */
    public function test_a_description_is_escaped_on_both_screens(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'description' => '<script>alert(1)</script>',
            ])
            ->assertStatus(200);

        // ⚠️ THE BOARD IS THE SAME ESCAPE AS `/spaces` NOW. It printed the
        // description into HTML while it was Blade and `&lt;script&gt;` was
        // the proof; it answers Inertia, so the sentence rides inside
        // `data-page` and the danger has changed shape with it — not an
        // unescaped `<` in a header, but a `</script>` closing the tag the
        // page object sits in. Both halves are asserted, exactly as they are
        // for the list below: the value arrives intact as DATA, and no
        // executable form of it appears anywhere in the document.
        $boardResponse = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200);

        $this->assertSame(
            '<script>alert(1)</script>',
            $boardResponse->inertiaProps()['mast']['description'],
            'the text is data, kept whole'
        );

        $boardHtml = $boardResponse->getContent();

        $this->assertStringNotContainsString('<script>alert(1)', $boardHtml);
        $this->assertStringContainsString('\u003Cscript\u003Ealert(1)\u003C\/script\u003E', $boardHtml);

        // ⚠️ `/spaces` CARRIES IT AS JSON NOW, AND THAT IS A DIFFERENT ESCAPE.
        // The props travel inside `data-page` on one element, so the danger is
        // not an unescaped `<` in a card — there is no card in the document —
        // but a `</script>` closing the tag the page object might sit in, or
        // an attribute broken out of. Both are asserted: the value arrives
        // intact as DATA, and no executable form of it appears anywhere in the
        // document.
        $response = $this->actingAs($this->owner)->get('/spaces')->assertStatus(200);

        $row = collect($response->inertiaProps()['spaces'])->firstWhere('id', $this->spaceId);

        $this->assertSame('<script>alert(1)</script>', $row['description'], 'the text is data, kept whole');

        $html = $response->getContent();

        // `inertia.blade.php` encodes the page object with `JSON_HEX_TAG`, so
        // every `<` and `>` in it is `\u003C`/`\u003E` — which is what makes a
        // description holding `</script>` unable to close the tag it rides in.
        // That file's own docblock names the incident this guards against.
        $this->assertStringNotContainsString('<script>alert(1)', $html);
        $this->assertStringContainsString('\u003Cscript\u003Ealert(1)\u003C\/script\u003E', $html);
    }

    /**
     * ⚠️ A PANEL IS NOT A PERMISSION, and it still is not one now that the
     * roster is JSON rather than a Blade half. `SpaceMast::access()` sends an
     * editor the same members and teams an owner sees — `AccessRoster.tsx`
     * gates the controls on `canManage` alone — so what this test pins
     * server-side is that flag, not a class no longer drawn.
     */
    public function test_the_access_data_offers_an_editor_nothing_to_manage(): void
    {
        $editor = $this->admin('panel-editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $access = $this->boardAccess($editor);

        $this->assertFalse($access['canManage']);
        $this->assertNotEmpty($access['members']);
    }

    /**
     * The board's header is where the settings gear opens from — and the link
     * behind it is the page, so a reader with no JavaScript still gets there.
     *
     * ⚠️ `tasks-space-settings-open` WAS THE CLASS `space-panel.js` BOUND TO;
     * the React masthead reads `mast.settingsHref` instead
     * (`Mast.tsx:1142`, `web/app/board/MastHost.tsx:684`), so the href IS the
     * offer and the class is gone with the script. `space-panel.js` is not on
     * the board any more either — `MastHost.tsx` owns the gear now
     * (`SpaceSettingsModal`), and `resources/js/web/app/board/__tests__/
     * MastHost.test.tsx` is where "pressing the gear opens the dialog" is
     * pinned. What is still the SERVER's to promise, and is what stays here,
     * is that the address is named and really resolves.
     *
     * ⚠️ AND THE AUDIENCE CHIP NAMES NO ADDRESS AT ALL ANY MORE. It used to
     * carry `mast.audience.href` (`?panel=access`, a Blade fragment
     * `AccessRoster.tsx` never actually fetched — see `MastHost.tsx`'s own
     * docblock on `navigate()`); that field is gone from `SpaceMast::audience()`
     * with `space-access.blade.php`. The roster opens from a partial visit
     * naming `access` — {@see self::test_the_access_data_offers_an_editor_nothing_to_manage()}
     * is where that surface is pinned.
     */
    public function test_the_board_header_offers_the_settings_gear(): void
    {
        $mast = $this->boardMast();

        $this->assertSame(
            SpacePath::for($this->spaceId, 'Ops') . '/settings',
            $mast['settingsHref'],
            'the gear must name the board\'s own settings page.'
        );
        $this->assertArrayNotHasKey(
            'href',
            $mast['audience'],
            'the audience chip carries no address any more — the roster opens from a partial visit.'
        );

        $this->actingAs($this->owner)->get($mast['settingsHref'])
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/SpaceSettings')->etc());
    }

    /**
     * ⚠️ THE HEADER SAYS WHO CAN SEE THE BOARD BEFORE ANYBODY PRESSES ANYTHING.
     * The count is every reader, not the number of faces drawn — a "+0" that
     * appears and vanishes as somebody is added reads as a bug.
     */
    public function test_the_header_previews_the_audience(): void
    {
        $reader = $this->admin('audience-reader', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $preview = app(\App\Services\SpaceAudience::class)
            ->preview(Space::find($this->spaceId));

        $this->assertSame(2, $preview['count'], 'the owner and the viewer can both read it');

        // ⚠️ THE OWNER IS FIRST, which is the whole reason the preview is not a
        // LIMIT 3: the one face worth showing is the person to ask.
        $this->assertSame(
            (int) $this->owner->id,
            (int) $preview['people']->first()->id,
            'the owner should lead the pile'
        );

        // ⚠️ AND IT REACHES THE HEADER — the half the service assertions above
        // cannot say. `tasks-space-faces` and `tasks-space-people-count` were
        // the two nodes the Blade header drew; the React masthead draws them
        // from `mast.audience`, so the COUNT and the FACES are what is
        // asserted, and the count is asserted to be the preview's own rather
        // than the number of faces — the "+0 that appears and vanishes" this
        // test was written for.
        $audience = $this->boardMast()['audience'];

        $this->assertSame(2, $audience['count'], 'the header says every reader, not the faces it drew.');
        $this->assertNotSame([], $audience['faces'], 'and it draws some.');
        $this->assertLessThan(
            $audience['count'] + 1,
            count($audience['faces']),
            'the pile is a preview, never the whole roster.'
        );
        $this->assertSame(
            (int) $preview['count'],
            $audience['count'],
            'the header\'s count and SpaceAudience::preview()\'s must be one number.'
        );
    }

    /**
     * A personal board is an audience of one, and it has no panel to open — so
     * the preview is computed and simply not drawn.
     */
    public function test_a_personal_board_previews_its_one_reader(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $preview = app(\App\Services\SpaceAudience::class)->preview($personal);

        $this->assertSame(1, $preview['count']);
        $this->assertSame((int) $this->owner->id, (int) $preview['people']->first()->id);
    }

    /**
     * ⚠️ NOT ON A PERSONAL BOARD. It has no members, no team grants and no
     * audience to choose — the service refuses all three — so the button would
     * open a panel with nothing in it.
     *
     * ⚠️ RE-POINTED AT THE `mast` PROP, NOT THE MARKUP — `/mine` answers
     * Inertia unconditionally, and {@see \App\Services\Mine\MineScreen::mast()}'s
     * own docblock says why its bundle carries no `access` field at all:
     * `/mine`'s masthead is built fresh rather than through
     * {@see \App\Services\SpaceMast::for()} (the board's own bundle, `kind:
     * 'board'`, which is where `access`/the roster trigger live) — its keys
     * are `kind: 'mine'`, `title`, `personalNote`, `quickAdd` and `settings`
     * only. The absence this test pins is therefore a KEY never shipped at
     * all, not markup a component chose not to draw from one that was.
     */
    public function test_a_personal_board_gets_no_access_control(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($this->owner)->get('/spaces/' . $personal->id)
            ->assertRedirect('/mine');

        $mast = $this->actingAs($this->owner)->get('/mine')
            ->assertStatus(200)
            ->inertiaProps('mast');

        $this->assertSame('mine', $mast['kind'] ?? null);
        $this->assertArrayNotHasKey('access', $mast, "a personal board's masthead must carry no access control at all.");
        $this->assertNotNull($mast['settings'] ?? null, "a personal board's masthead must still offer its own settings gear.");
    }

    /**
     * ⚠️ A BOARD KEEPS ITS OWNER, AND THE ROLE MENU IS THE HOLE THAT WAS OPEN.
     * removeMember() has refused to take the last one off since it was written;
     * addMember() upserts the same row and did not, so choosing "Viewer" for the
     * only owner left a board nobody could share, rename or delete — every one
     * of those asks for a role no row held any more, and the only way back was
     * a database write.
     */
    public function test_the_last_owner_cannot_be_demoted_out_of_ownership(): void
    {
        $space = Space::find($this->spaceId);

        $this->assertTrue(
            $this->spaces->isLastOwner($space, (int) $this->owner->id),
            'the fixture board has exactly one owner'
        );

        try {
            $this->spaces->addMember($space, (int) $this->owner->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
            $this->fail('demoting the last owner should have been refused');
        } catch (TaskRuleViolation $e) {
            $this->assertStringContainsString('owner', $e->getMessage());
        }

        $this->assertSame(
            SpaceMember::ROLE_OWNER,
            DB::table('space_members')
                ->where('space_id', $this->spaceId)
                ->where('user_id', $this->owner->id)
                ->value('role'),
            'the refusal happens before the upsert, so the row is untouched'
        );
    }

    /**
     * The same rule from the other side: name a second owner and the first is
     * free to step down.
     */
    public function test_an_owner_may_be_demoted_once_there_is_another(): void
    {
        $space = Space::find($this->spaceId);
        $second = $this->admin('second-owner', ['module_tasks_view']);

        $this->spaces->addMember($space, (int) $second->id, SpaceMember::ROLE_OWNER, (int) $this->owner->id);
        $this->access->flush();

        $this->assertFalse($this->spaces->isLastOwner($space, (int) $this->owner->id));

        $this->spaces->addMember($space, (int) $this->owner->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);

        $this->assertSame(
            SpaceMember::ROLE_VIEWER,
            DB::table('space_members')
                ->where('space_id', $this->spaceId)
                ->where('user_id', $this->owner->id)
                ->value('role')
        );
    }

    /**
     * ⚠️ AND `isLastOwner()` IS FALSE FOR SOMEBODY WHO IS NOT AN OWNER AT ALL,
     * which is what keeps the guard from refusing every ordinary role change on
     * a board that happens to have one owner.
     */
    public function test_a_non_owner_is_never_the_last_owner(): void
    {
        $space = Space::find($this->spaceId);
        $viewer = $this->admin('ordinary-viewer', ['module_tasks_view']);

        $this->spaces->addMember($space, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->assertFalse($this->spaces->isLastOwner($space, (int) $viewer->id));

        // And the ordinary change goes through untouched.
        $this->spaces->addMember($space, (int) $viewer->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);

        $this->assertSame(
            SpaceMember::ROLE_EDITOR,
            DB::table('space_members')
                ->where('space_id', $this->spaceId)
                ->where('user_id', $viewer->id)
                ->value('role')
        );
    }

    /**
     * ⚠️ "NO SCRIPT ⇒ EVERY PANE VISIBLE, STRIP HIDDEN" CANNOT EXIST ON AN
     * INERTIA DOCUMENT (props contract §5/21) — that half of this test is
     * gone, deliberately, not silently. What is left to pin is the pane set
     * itself: six panes for an owner of a shared, non-personal board, in the
     * order the strip draws them.
     */
    public function test_the_settings_screen_ships_every_pane_and_the_strip_that_picks_one(): void
    {
        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('tabs', 6)
                ->where('tabs.0.key', 'sections')
                ->etc());
    }

    /**
     * ⚠️ NO PANE WHERE THERE IS NO TAB. An editor may shape the board and not
     * the board itself, so the fourth tab would open on nothing.
     */
    public function test_an_editor_gets_three_panes_and_three_tabs(): void
    {
        $editor = $this->admin('pane-editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($editor)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('tabs', 3)
                ->where('tabs.0.key', 'sections')
                ->where('tabs.1.key', 'labels')
                ->where('tabs.2.key', 'fields')
                ->where('publication', null)
                ->etc());
    }

    /**
     * ⚠️ THE PALETTE IS OFFERED, AND IT IS STILL NOT THE RULE. Every swatch
     * lands in a `style` attribute, so `SpaceRequest` keeps its hex check — a
     * picker can be bypassed by anything that can post.
     */
    public function test_the_identity_panel_offers_the_palette_and_the_endpoint_still_checks_the_hex(): void
    {
        // ⚠️ THE PALETTE IS AN `Inertia::optional()` PROP AND IS ABSENT FROM
        // THE FIRST RENDER BY DESIGN — `SpaceMast::popoverProps()`, which the
        // board ships as top-level `identityCatalogue` precisely so that
        // opening the editor is a partial visit naming one key rather than ten
        // catalogues on every board load. So this is fetched the way
        // `MastHost.tsx` fetches it, and its absence beforehand is asserted
        // too: an eager catalogue would not merely cost the query, it would
        // delete the loading state that file was fixed to have.
        $first = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertStatus(200);

        $this->assertArrayNotHasKey(
            'identityCatalogue',
            $first->inertiaProps(),
            'the face catalogues must not ride on every board load.'
        );

        $catalogue = $this->actingAs($this->owner)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (string) ($first->inertiaPage()['version'] ?? ''),
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => 'identityCatalogue',
            ])
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)
            ->json('props.identityCatalogue');

        $this->assertIsArray($catalogue, 'a partial visit naming the catalogue must be answered with one.');

        $offered = array_column($catalogue['colours'], 'hex');

        foreach (\App\Services\SpaceColours::CHOICES as $hex) {
            $this->assertContains($hex, $offered, $hex . ' is not offered by the identity editor.');
        }

        // ⚠️ THE OS PICKER IS THE CLIENT'S NOW. `id="tasks-identity-color"`
        // was the Blade `<input type="color">`; `FacePicker.tsx:115` draws it
        // from the same catalogue and
        // `packages/ui/__tests__/app/IdentityEditor.test.tsx` pins it.
        // What the server still owes is the palette above — and the rule
        // below, which no picker can be trusted for.
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/update', [
                'name' => 'Ops',
                'color' => 'rebeccapurple',
            ])
            ->assertStatus(422);
    }

    /**
     * ⚠️ THE PROPS BUDGET, AT A BOARD BIGGER THAN ANY FIXTURE. 50 sections,
     * 200 labels, 20 custom fields (10 of them `select`, 8 choices each) is
     * well past what any real board carries, and the whole point of dropping
     * `translations` (34,266 bytes, §1.4) was to keep this screen light at
     * that scale rather than merely at the dev fixture's.
     *
     * ⚠️ TWENTY, NOT THIRTY — `TaskFieldService::MAX_PER_SPACE` (`:57`) is a
     * hard 20-field ceiling per board (`TaskRuleViolation::tooManyFields()`
     * at the 21st), measured while writing this test; the props contract's
     * "30 fields" is past what the product will ever let a board hold, so
     * this test uses the real ceiling instead of the contract's number.
     */
    public function test_the_props_stay_inside_the_budget_at_scale(): void
    {
        $space = Space::find($this->spaceId);
        $fields = app(TaskFieldService::class);

        for ($i = 0; $i < 50; $i++) {
            $this->spaces->createSection($space, 'Section ' . $i, (int) $this->owner->id);
        }

        for ($i = 0; $i < 200; $i++) {
            $this->spaces->createLabel($space, 'Label ' . $i, '#3b82f6', (int) $this->owner->id);
        }

        for ($i = 0; $i < 20; $i++) {
            $isSelect = $i < 10;

            $fields->create($space, [
                'name' => 'Field ' . $i,
                'type' => $isSelect ? 'select' : 'text',
                'options' => $isSelect
                    ? array_map(
                        static fn (int $j): array => ['label' => 'Choice ' . $j, 'color' => null],
                        range(1, 8)
                    )
                    : null,
            ], (int) $this->owner->id);
        }

        $response = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200);

        $this->assertLessThan(200 * 1024, strlen(json_encode($response->viewData('page'))));
    }

    /**
     * One controller, one component, whichever door a reader came in by.
     */
    public function test_a_personal_board_and_a_shared_one_answer_the_same_component(): void
    {
        $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($this->owner)->get('/mine/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/SpaceSettings')->etc());

        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/SpaceSettings')->etc());
    }

    /**
     * ⚠️ 709 KEYS, 34,266 BYTES, AND NOBODY EVER READ THEM (§1.4). Pinned so
     * a later session cannot "restore" `translations` while chasing a
     * missing string — the string belongs in `text`, built with `__()`,
     * never in a bulk `(array) __('app.js')` dump.
     */
    public function test_the_settings_answer_carries_no_translations_bag(): void
    {
        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page->missing('translations')->etc());
    }

    /**
     * The board's own masthead, off a real `GET /spaces/{space}`.
     *
     * ⚠️ THE BOARD ANSWERS INERTIA SINCE THE FLIP, so everything this file
     * used to assert about the board's HEADER — the name field, the note, the
     * audience pile, the gear — is a prop on `mast` rather than a class in the
     * body. Reading the body instead would now pass for free: the props JSON
     * carries every one of those strings whether or not a header drew them.
     *
     * @return array<string, mixed>
     */
    private function boardMast(?User $who = null): array
    {
        $response = $this->actingAs($who ?? $this->owner)
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200);

        $this->assertSame(
            'App/Mine',
            $response->inertiaPage()['component'] ?? null,
            'the board did not answer the shared work screen.'
        );

        $mast = $response->inertiaProps()['mast'] ?? null;

        $this->assertIsArray($mast, 'the board shipped no masthead.');
        $this->assertSame('board', $mast['kind'], 'a board must not draw /mine\'s masthead.');

        return $mast;
    }

    /**
     * `SpaceMast::access()`, fetched exactly as `AccessRoster.tsx` fetches
     * it — a partial visit naming `access`, off the same board page
     * {@see self::boardMast()} reads.
     *
     * @param User $who
     * @return array<string, mixed>
     */
    private function boardAccess(User $who): array
    {
        $first = $this->actingAs($who)->get('/spaces/' . $this->spaceId)->assertStatus(200);

        $access = $this->actingAs($who)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Version' => (string) ($first->inertiaPage()['version'] ?? ''),
                'X-Inertia-Partial-Component' => 'App/Mine',
                'X-Inertia-Partial-Data' => 'access',
            ])
            ->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)
            ->json('props.access');

        $this->assertIsArray($access, 'a partial visit naming access must be answered with one.');

        return $access;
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
