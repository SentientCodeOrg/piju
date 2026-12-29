<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\SpaceFileLister;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The board's file cabinet at `/tasks/{space}?view=files`.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 4), SO READING THE RESPONSE
 * BODY AS HTML PROVES NOTHING HERE. `assertInertia()`/`inertiaProps()` read
 * the props instead — see dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.4
 * and `tests/Tasks/ActivityPageTest.php`/`FocusPageTest.php`, whose idiom this
 * file's HTTP-facing tests are copied from. The tests that call
 * `SpaceFileLister` directly are untouched: they proved the lister's own rules
 * before this page existed and still do.
 *
 * Four things are worth a test here, and the first is the only one that could
 * hurt somebody:
 *
 *  - ⚠️ **Leak surface #5, at board scale.** The page lists files across a
 *    whole board, so a scope that reached past `Task::visibleTo()` would
 *    disclose a private board's cabinet to anybody holding the module. An
 *    outsider gets a 404 on the page, and a reader of one board never sees a
 *    file from another.
 *  - A file attached to a sub-task that draws NOWHERE on the board is still in
 *    the cabinet — the deliberate divergence from `Task::inSpace()`.
 *  - The three filters and the four orders do what they say.
 *  - Opening Files does not overwrite the view the reader actually works in.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/SpaceFilesPageTest.php
 */
final class SpaceFilesPageTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ THE REAL MIGRATION, not a hand-rolled table: ViewPreference
        // swallows every failure, so a fixture whose table is the wrong shape
        // would let "Files is not remembered" pass for the wrong reason.
        '2026_08_18_143810_create_task_view_preferences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Storage::fake('local');

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // Private, so "holds the module" and "may see this board" stay different
        // facts — which is what the first test below is about.
        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Receipts'], (int) $this->owner->id)->id;
    }

    public function test_the_page_lists_every_file_on_the_board_with_its_task(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $other = (int) $this->tasks->create($this->spaceId, ['title' => 'Venue'], (int) $this->owner->id)->id;
        $this->attach($other, 'floorplan.png');

        $response = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200);

        // ⚠️ NOT `assertInertia(fn ($page) => $page->component(...))` — that
        // assertion also checks the component file EXISTS on disk
        // (`config('inertia.testing.ensure_pages_exist')`), which is
        // `resources/js/web/screens/App/Files.tsx`, batch 4d's file and not
        // this batch's. `inertiaProps()` reads the props without that check.
        $props = $response->inertiaProps();
        $this->assertCount(2, $props['files']);
        $names = array_column($props['files'], 'name');
        $taskTitles = array_column($props['files'], 'taskTitle');

        $this->assertContains('receipt.pdf', $names);
        $this->assertContains('floorplan.png', $names);
        // The task a file came from is half the answer somebody came here for.
        $this->assertContains('Receipts', $taskTitles);
        $this->assertContains('Venue', $taskTitles);
    }

    /**
     * ⚠️ FIXER ROUND, 2026-09-06 — `openLabel`/`saveLabel` DROPPED FROM THE
     * ROW. Neither was a translated sentence: both were a literal `': '` join
     * of `labels.preview`/`labels.download` with `name`, both already on the
     * wire, and the view now composes them itself. `taskLabel` stays — it is
     * a real translated placeholder (`"Open :task"`) and letting the browser
     * substitute it would put word order at the mercy of the locale.
     */
    public function test_the_row_carries_no_precomposed_open_or_save_label(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertArrayNotHasKey('openLabel', $props['files'][0]);
        $this->assertArrayNotHasKey('saveLabel', $props['files'][0]);
        $this->assertArrayHasKey('taskLabel', $props['files'][0]);

        // ⚠️ AND WHAT THE VIEW NEEDS TO COMPOSE THEM ITSELF IS STILL THERE —
        // `labels.preview`/`labels.download`, both unchanged by this trim.
        // The join the view does (`FileRow.tsx`'s `openLabelFor()`/
        // `saveLabelFor()`) reproduces the same literal `': '` this
        // controller used to do, over the same two strings, so the
        // accessible name is byte for byte what shipped before the trim —
        // `"Preview: Old logo, do not use.png"`, `"Download: schedule.ics"`.
        $this->assertSame(__('app.files_preview'), $props['labels']['preview']);
        $this->assertSame(__('app.files_download'), $props['labels']['download']);
    }

    /**
     * ⚠️ THE TWO FACTS SOMEBODY CLEARING SPACE CAME FOR, and they are stated
     * about the list ON SCREEN rather than about the board: a reader who has
     * narrowed to images is asking what the images weigh, and a total that
     * ignored the filter would answer a question nobody asked while looking
     * like the answer to the one they did.
     *
     * The strings are built through `__()` rather than typed out: the suite
     * runs under `APP_LOCALE=it`, so a literal "2 files" here would assert
     * against a translation that is not the one drawn.
     */
    public function test_the_masthead_says_how_many_files_and_what_they_weigh(): void
    {
        $this->attach($this->taskId, 'receipt.pdf', 12);
        $this->attach($this->taskId, 'floorplan.png', 500);

        $url = '/spaces/' . $this->spaceId . '?view=files';

        $props = $this->actingAs($this->owner)->get($url)->assertStatus(200)->inertiaProps();

        $this->assertSame(trans_choice('app.files_count', 2, ['count' => 2]), $props['countChip']);
        $this->assertSame(__('app.files_total_size', ['size' => '512 KB']), $props['totalChip']);

        $narrowed = $this->actingAs($this->owner)->get($url . '&ftype=image')->assertStatus(200)->inertiaProps();

        $this->assertSame(trans_choice('app.files_count', 1, ['count' => 1]), $narrowed['countChip']);
        $this->assertSame(__('app.files_total_size', ['size' => '500 KB']), $narrowed['totalChip']);
    }

    /**
     * ⚠️ THE CHEVRON IS A CONTROL, AND THE PORT DROPPED IT ONCE ALREADY.
     * `files.blade.php` drew `<x-slot:back>` — a link to the boards list with
     * the word "Spaces" as its accessible name — and the first React masthead
     * had nowhere to put it, so a board opened from a link had no step out
     * except the rail. Both halves are asserted because both are built here:
     * a route the browser must not compose and a translated word the browser
     * must not translate.
     */
    /**
     * ⚠️ EACH PICKER'S OWN ✕, WHICH IS NOT THE TOOLBAR'S. `clearHref` at the top
     * of the props empties the type, the uploader AND the words together; these
     * three undo one control each and leave the rest of the query alone. The
     * assertion that matters is the second half: clearing the TYPE while a
     * search is running must keep `fq`, or the ✕ beside the funnel is the ✕
     * beside "Clear" wearing a different glyph.
     */
    public function test_each_picker_carries_its_own_clear_and_only_undoes_itself(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $url = '/spaces/' . $this->spaceId . '?view=files';

        $resting = $this->actingAs($this->owner)->get($url)->assertStatus(200)->inertiaProps();

        $this->assertNull($resting['pickers']['type']['clearHref']);
        $this->assertNull($resting['pickers']['sort']['clearHref']);

        $narrowed = $this->actingAs($this->owner)
            ->get($url . '&ftype=image&fsort=name&fq=receipt')
            ->assertStatus(200)
            ->inertiaProps();

        $typeClear = $narrowed['pickers']['type']['clearHref'];
        $sortClear = $narrowed['pickers']['sort']['clearHref'];

        $this->assertIsString($typeClear);
        $this->assertIsString($sortClear);

        // The type's ✕ drops `ftype` and keeps everything else standing.
        $this->assertStringNotContainsString('ftype=image', $typeClear);
        $this->assertStringContainsString('fsort=name', $typeClear);
        $this->assertStringContainsString('fq=receipt', $typeClear);

        // The order's ✕ goes back to RECENT, which the query says by saying nothing.
        $this->assertStringNotContainsString('fsort=', $sortClear);
        $this->assertStringContainsString('ftype=image', $sortClear);
    }

    /**
     * The panel's ✕ is drawn by the React screen, so its word has to travel as
     * a prop — on a Blade page `toolbar-picker.js` reads the same key through
     * `PijuT` and injects the button itself.
     */
    public function test_the_panel_close_is_said_by_the_server(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame(__('app.js.close_panel'), $props['labels']['closePanel']);
        $this->assertNotSame('app.js.close_panel', $props['labels']['closePanel']);
    }

    public function test_the_masthead_carries_the_step_back_to_the_boards_list(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame(route('app.spaces'), $props['mast']['back']['href']);
        $this->assertSame(__('app.spaces'), $props['mast']['back']['label']);
    }

    /**
     * ⚠️ THE RAIL-HIGHLIGHT REGRESSION. `?view=files` on `/spaces/{id}` is
     * dispatched to this controller by `SpaceController::show()` BEFORE that
     * method's own redirect to `/mine` for a personal board runs (the redirect
     * sits after the `trash`/`files`/`notes` dispatches and before `activity`'s)
     * — so a reader's OWN personal board, opened at its numbered URL with
     * `?view=files`, renders this screen with the URL still `/spaces/{id}`.
     * `TasksNavigation::resolve()` is pure path — no request, no auth, no
     * database — so it cannot tell this reader's own board from anybody
     * else's and the rail lit Spaces instead of My tasks.
     *
     * `mast.personalMine` ({@see \App\Models\Space::isPersonalMineTo()}) is
     * the fix: compared by id against the signed-in reader, never merely
     * `mast.personal`, exactly the distinction `chrome-side.blade.php` already
     * argues for the Blade rail. `Files.tsx`'s own `useChrome()` reads it to
     * light `'mine'` explicitly on this one board tab.
     */
    public function test_the_readers_own_personal_board_says_so_on_the_mast_even_at_its_numbered_url(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $personal->id . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertTrue(
            $props['mast']['personalMine'],
            'mast.personalMine was not true on the reader\'s own personal board at its numbered /spaces/{id}?view=files URL — '
                . 'Files.tsx has nothing to tell it this numbered URL is the reader\'s own board, so the rail would light Spaces instead of My tasks.'
        );
    }

    /**
     * ⚠️ THE WEAKER PREDICATE STAYS `personal`, ON AN ORDINARY BOARD, and
     * `personalMine` is false alongside it — the two are not synonyms, and
     * this pins that an ordinary shared board never claims the reader's own
     * pin.
     */
    public function test_an_ordinary_boards_mast_is_not_personal_or_mine(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertFalse($props['mast']['personal']);
        $this->assertFalse($props['mast']['personalMine']);
    }

    /**
     * ⚠️ THROUGH THE ROUTE, NOT THROUGH THE SERVICE. Every other filter and
     * order assertion in this file calls SpaceFileLister directly, which proves
     * the lister reads `fq`/`ftype` and proves nothing about the controller
     * handing them over. Renaming the controller's read to `$query['q']`, or
     * dropping the `$query` argument from its `forSpace()` call, left every one
     * of those green while the page's own controls silently stopped narrowing
     * anything.
     */
    public function test_the_pages_own_filters_narrow_what_it_draws(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $venue = (int) $this->tasks->create($this->spaceId, ['title' => 'Venue'], (int) $this->owner->id)->id;
        $this->attach($venue, 'floorplan.png');

        $url = '/spaces/' . $this->spaceId . '?view=files';

        $byType = $this->actingAs($this->owner)->get($url . '&ftype=image')->assertStatus(200)->inertiaProps();
        $this->assertContains('floorplan.png', array_column($byType['files'], 'name'));
        $this->assertNotContains('receipt.pdf', array_column($byType['files'], 'name'));

        $bySearch = $this->actingAs($this->owner)->get($url . '&fq=recei')->assertStatus(200)->inertiaProps();
        $this->assertContains('receipt.pdf', array_column($bySearch['files'], 'name'));
        $this->assertNotContains('floorplan.png', array_column($bySearch['files'], 'name'));

        $byUploader = $this->actingAs($this->owner)
            ->get($url . '&fby=' . (int) $this->owner->id)
            ->assertStatus(200)
            ->inertiaProps();
        $this->assertContains('receipt.pdf', array_column($byUploader['files'], 'name'));

        // ⚠️ AND THE ORDER REACHES IT TOO. Asserted on the ORDER of `files`
        // rather than on presence, since both names are on the page under
        // every order — which is the only thing that can tell `fsort`
        // arriving from a `fsort` the controller never read.
        $bySort = $this->actingAs($this->owner)->get($url . '&fsort=name')->assertStatus(200)->inertiaProps();

        $this->assertSame(
            ['floorplan.png', 'receipt.pdf'],
            array_column($bySort['files'], 'name'),
            'By name, floorplan.png comes before receipt.pdf.'
        );
    }

    /**
     * ⚠️ Leak surface #5, as a page rather than as one download.
     */
    public function test_the_module_alone_does_not_open_another_boards_cabinet(): void
    {
        $this->attach($this->taskId, 'private.pdf');

        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // 404 and not 403: a 403 confirms the board is there.
        $this->actingAs($outsider)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(404);
    }

    /**
     * A reader of one board must not meet another board's files on it.
     */
    public function test_a_file_from_another_board_is_not_listed(): void
    {
        $this->attach($this->taskId, 'ours.pdf');

        $elsewhere = (int) $this->spaces->create(
            ['name' => 'Elsewhere', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        $theirs = (int) $this->tasks->create($elsewhere, ['title' => 'Theirs'], (int) $this->owner->id)->id;
        $this->attach($theirs, 'theirs.pdf');

        $response = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200);

        // ⚠️ PAYLOAD-WIDE, NOT AGAINST ONE PROP — leak surface #5's own rule:
        // a name from another board must be nowhere in the response at all,
        // not merely absent from `files`.
        $payload = (string) json_encode($response->inertiaProps());

        $this->assertStringContainsString('ours.pdf', $payload);
        $this->assertStringNotContainsString('theirs.pdf', $payload);
    }

    /**
     * ⚠️ THE ONE PLACE THIS DIVERGES FROM `Task::inSpace()`. A sub-task carried
     * onto a board with `is_listed = 0` draws no card anywhere on it and is
     * still readable through it — the drawer lists it under its parent. Its
     * file is part of this board's work, so the cabinet has it.
     */
    public function test_a_file_on_an_unlisted_subtask_is_still_in_the_cabinet(): void
    {
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Scan the receipt', 'parent_task_id' => $this->taskId],
            (int) $this->owner->id
        )->id;

        DB::table('space_links')
            ->where('task_id', $child)
            ->where('space_id', $this->spaceId)
            ->update(['is_listed' => false]);

        $this->attach($child, 'scan.png');

        $rows = app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->owner->id);

        $this->assertSame(['scan.png'], array_column($rows, 'name'));

        // And `inSpace()` — which every OTHER board query uses — would not have
        // found it. Stated here so a later "simplification" onto that scope
        // fails loudly rather than quietly emptying this page.
        $this->assertSame(
            0,
            Task::visibleTo((int) $this->owner->id)->inSpace($this->spaceId)->where('tasks.id', $child)->count()
        );
    }

    public function test_the_type_filter_and_the_search_narrow_the_list(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        // ⚠️ ON A DIFFERENTLY NAMED TASK, and that is the point of the search
        // assertions below: the name filter matches the TASK's title as well as
        // the file's, so two files under one task would make "recei" match both
        // and prove nothing about either.
        $venue = (int) $this->tasks->create($this->spaceId, ['title' => 'Venue'], (int) $this->owner->id)->id;
        $this->attach($venue, 'floorplan.png');

        $lister = app(SpaceFileLister::class);
        $adminId = (int) $this->owner->id;

        $this->assertSame(
            ['floorplan.png'],
            array_column($lister->forSpace($this->spaceId, $adminId, ['ftype' => 'image']), 'name')
        );

        $this->assertSame(
            ['receipt.pdf'],
            array_column($lister->forSpace($this->spaceId, $adminId, ['fq' => 'RECEI']), 'name')
        );

        // The task's name is searched too: people remember the work, not the
        // filename their colleague chose.
        $this->assertSame(
            ['floorplan.png'],
            array_column($lister->forSpace($this->spaceId, $adminId, ['fq' => 'venue']), 'name')
        );

        // A type nobody asked for is ignored rather than obeyed, so a stale
        // link narrows nothing to nothing.
        $this->assertCount(
            2,
            $lister->forSpace($this->spaceId, $adminId, ['ftype' => 'nonsense'])
        );
    }

    public function test_the_orders_do_what_they_say(): void
    {
        $this->attach($this->taskId, 'alpha.pdf', 3);
        $this->attach($this->taskId, 'zulu.pdf', 1);
        $this->attach($this->taskId, 'middle.pdf', 9);

        $lister = app(SpaceFileLister::class);
        $adminId = (int) $this->owner->id;

        $named = static fn (array $rows): array => array_column($rows, 'name');

        // Newest first is the default, and "newest" is by id: three uploads in
        // one second share a timestamp to the second.
        $this->assertSame(
            ['middle.pdf', 'zulu.pdf', 'alpha.pdf'],
            $named($lister->forSpace($this->spaceId, $adminId))
        );

        $this->assertSame(
            ['alpha.pdf', 'zulu.pdf', 'middle.pdf'],
            $named($lister->forSpace($this->spaceId, $adminId, ['fsort' => SpaceFileLister::OLDEST]))
        );

        $this->assertSame(
            ['alpha.pdf', 'middle.pdf', 'zulu.pdf'],
            $named($lister->forSpace($this->spaceId, $adminId, ['fsort' => SpaceFileLister::NAME]))
        );

        $this->assertSame(
            ['middle.pdf', 'alpha.pdf', 'zulu.pdf'],
            $named($lister->forSpace($this->spaceId, $adminId, ['fsort' => SpaceFileLister::LARGEST]))
        );
    }

    /**
     * ⚠️ A file in the bin goes with its task and comes back with it. The list
     * leans on `Task`'s soft deletes for this, so it is pinned here.
     */
    public function test_a_deleted_tasks_file_leaves_the_cabinet(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $this->tasks->delete(Task::findOrFail($this->taskId), (int) $this->owner->id);

        $this->assertSame(
            [],
            app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ Files is a tab, not a view of the work. Landing on the cabinet a week
     * later because somebody once went looking for a receipt would hide the
     * board behind an errand.
     */
    public function test_opening_files_does_not_become_the_boards_remembered_view(): void
    {
        $preferences = app(ViewPreference::class);
        $adminId = (int) $this->owner->id;

        $preferences->remember($adminId, $this->spaceId, 'list');

        // What view-preference.js posts alongside the link.
        $preferences->remember($adminId, $this->spaceId, 'files');

        $this->assertSame('list', $preferences->resolve($adminId, $this->spaceId));
    }

    /**
     * The uploader filter offers only people who have actually put something
     * here — including somebody who has since lost the board.
     */
    public function test_the_uploader_filter_lists_only_people_with_files_here(): void
    {
        $mate = $this->admin('mate', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->attach($this->taskId, 'mine.pdf');
        $this->attach($this->taskId, 'theirs.pdf', 4, $mate);

        $lister = app(SpaceFileLister::class);
        $adminId = (int) $this->owner->id;

        $this->assertSame(
            ['Mate', 'Owner'],
            array_column($lister->uploadersFor($this->spaceId, $adminId), 'name')
        );

        $this->assertSame(
            ['theirs.pdf'],
            array_column(
                $lister->forSpace($this->spaceId, $adminId, ['fby' => (string) $mate->id]),
                'name'
            )
        );
    }

    /**
     * ⚠️ `preview_kind` is the SERVER's answer and the page must not hold its
     * own. A .docx on an instance with no LibreOffice is a download, and a tile
     * that offered a lightbox for it would 404 on every click.
     */
    public function test_a_document_is_not_previewable_without_a_converter(): void
    {
        $this->attach($this->taskId, 'notes.docx');

        $lister = app(SpaceFileLister::class);
        $adminId = (int) $this->owner->id;

        $with = $lister->forSpace($this->spaceId, $adminId, [], true);
        $without = $lister->forSpace($this->spaceId, $adminId, [], false);

        $this->assertSame('doc', $with[0]['preview_kind']);
        $this->assertNull($without[0]['preview_kind']);

        // The TYPE is what the file is, either way — the filter says
        // "documents" whether or not this machine can render one.
        $this->assertSame('doc', $without[0]['type']);
    }

    /**
     * ⚠️ A TILE IS 190px WIDE AND THE PREVIEW ROUTE STREAMS THE FILE WHOLE.
     * There is no resizing route, so an image drawn as a thumbnail costs its
     * full size — and a board that has collected photographs at the 25 MB
     * upload cap would pull every original the reader scrolls past. Over the
     * cap the tile is a glyph; the file is still previewable either way, which
     * is the part that must not drift.
     */
    public function test_an_image_too_big_to_scroll_past_is_not_drawn_as_a_thumbnail(): void
    {
        $this->attach($this->taskId, 'small.png', 64);
        $this->attach($this->taskId, 'huge.png', (int) (SpaceFileLister::THUMBNAIL_MAX_BYTES / 1024) + 64);

        $rows = collect(app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->owner->id))
            ->keyBy('name');

        $this->assertTrue($rows['small.png']['thumbnail']);
        $this->assertFalse($rows['huge.png']['thumbnail']);

        // ⚠️ BOTH STILL OPEN IN THE LIGHTBOX. The cap is about what the GRID
        // costs to scroll, never about what may be shown.
        $this->assertSame('image', $rows['small.png']['preview_kind']);
        $this->assertSame('image', $rows['huge.png']['preview_kind']);

        // And nothing that is not a picture claims a thumbnail.
        $this->attach($this->taskId, 'notes.pdf', 4);
        $pdf = collect(app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->owner->id))
            ->firstWhere('name', 'notes.pdf');

        $this->assertFalse($pdf['thumbnail']);
    }

    /**
     * ⚠️ The drawer's own rule, in PHP. The same file reading "1.4 MB" in one
     * place and "1434 KB" in the other is a disagreement nobody reports.
     */
    public function test_a_size_is_said_the_way_the_drawer_says_it(): void
    {
        $this->assertSame('900 B', SpaceFileLister::sizeLabel(900));
        $this->assertSame('1 KB', SpaceFileLister::sizeLabel(1024));
        $this->assertSame('500 KB', SpaceFileLister::sizeLabel(512000));
        $this->assertSame('1.4 MB', SpaceFileLister::sizeLabel(1468006));
    }

    /**
     * ⚠️ A TOTAL IS NOT A FILE, and this is the one place the PHP and the JS
     * part. One upload is capped at 25 MB, so `sizeLabel()` can stop at
     * megabytes and still match `fileSize()` in task-drawer.js. A SUM has no
     * such cap — a board at the 2000-file ceiling read "51200 MB", which is a
     * number to decode rather than a size.
     */
    public function test_a_total_is_said_in_the_biggest_unit_that_fits(): void
    {
        // Below a gigabyte it IS sizeLabel, so a small board's total and the
        // files on it are worded the same way.
        $this->assertSame('500 KB', SpaceFileLister::weightLabel(512000));
        $this->assertSame('1.4 MB', SpaceFileLister::weightLabel(1468006));

        $gigabyte = 1024 * 1024 * 1024;

        // ⚠️ AND NOTHING EVER READS "1024 MB". A shade under a gigabyte rounds
        // to 1024.0 at one decimal, so the step has to be decided on the label
        // rather than on the raw bytes.
        $this->assertSame('1 GB', SpaceFileLister::weightLabel($gigabyte - 1));
        $this->assertSame('1023.9 MB', SpaceFileLister::weightLabel($gigabyte - 100 * 1024));
        $this->assertSame('1 GB', SpaceFileLister::weightLabel($gigabyte));
        $this->assertSame('50 GB', SpaceFileLister::weightLabel(50 * $gigabyte));
        $this->assertSame('1.5 TB', SpaceFileLister::weightLabel(1536 * $gigabyte));
    }

    /**
     * ⚠️ THIS PAGE CAN BE THE BIGGEST YET — SpaceFileLister::CEILING is 2000
     * and every row draws at once, with no paging. Printed rather than
     * asserted, twice: once on a small fixture and once at the ceiling, so the
     * checkpoint in dev-docs/2026-09-06-pijuapp-work-surfaces.md §14 can
     * record both without re-running the suite. The orchestrator decides the
     * budget.
     */
    public function test_the_props_are_measured_on_the_fixture(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $bytes = strlen((string) json_encode($props));

        fwrite(STDERR, sprintf("\n[SpaceFilesPageTest] props payload on the fixture: %d bytes\n", $bytes));

        $this->assertGreaterThan(0, $bytes);
    }

    /**
     * @see self::test_the_props_are_measured_on_the_fixture()
     */
    public function test_the_props_are_measured_at_the_ceiling(): void
    {
        $rows = [];

        for ($i = 0; $i < SpaceFileLister::CEILING; $i++) {
            $rows[] = [
                'tenant_id' => self::TENANT,
                'task_id' => $this->taskId,
                'comment_id' => null,
                'filename' => 'file' . $i . '.pdf',
                'original_name' => 'file' . $i . '.pdf',
                'mime_type' => 'application/pdf',
                'size_bytes' => 1024,
                'storage_path' => 'attachments/file' . $i . '.pdf',
                'sha256' => null,
                'uploaded_by' => (int) $this->owner->id,
                'created_at' => now(),
            ];
        }

        DB::table('attachments')->insert($rows);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertCount(SpaceFileLister::CEILING, $props['files']);

        $bytes = strlen((string) json_encode($props));

        fwrite(STDERR, sprintf(
            "\n[SpaceFilesPageTest] props payload at CEILING (%d rows): %d bytes\n",
            SpaceFileLister::CEILING,
            $bytes
        ));

        $this->assertGreaterThan(0, $bytes);
    }

    /**
     * ⚠️ BOTH `Inertia::optional()` BUNDLES ARE ABSENT FROM A PLAIN VISIT —
     * that is the whole point of `optional()` over a plain closure — and
     * PRESENT on the partial visit that names them, the same request a
     * popover's own open fires.
     */
    public function test_access_and_identity_catalogue_are_optional(): void
    {
        $this->attach($this->taskId, 'receipt.pdf');

        $bare = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertArrayNotHasKey('access', $bare);
        $this->assertArrayNotHasKey('identityCatalogue', $bare);

        $version = (new HandleInertiaRequests())->version($this->app['request']);

        $withAccess = $this->actingAs($this->owner)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Files',
                'X-Inertia-Partial-Data' => 'access',
                'X-Inertia-Version' => $version,
            ])
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->json();

        $this->assertArrayHasKey('access', $withAccess['props']);
        $this->assertArrayNotHasKey('identityCatalogue', $withAccess['props']);

        $withCatalogue = $this->actingAs($this->owner)
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Files',
                'X-Inertia-Partial-Data' => 'identityCatalogue',
                'X-Inertia-Version' => $version,
            ])
            ->get('/spaces/' . $this->spaceId . '?view=files')
            ->assertStatus(200)
            ->json();

        $this->assertArrayHasKey('identityCatalogue', $withCatalogue['props']);
        $this->assertArrayNotHasKey('access', $withCatalogue['props']);
    }

    /**
     * @param int $taskId
     * @param string $name
     * @param int $kilobytes
     * @param User|null $as
     * @return void
     */
    private function attach(int $taskId, string $name, int $kilobytes = 12, ?User $as = null): void
    {
        $this->actingAs($as ?? $this->owner)
            ->post('/items/' . $taskId . '/attachments', [
                'file' => UploadedFile::fake()->create($name, $kilobytes),
            ])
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
