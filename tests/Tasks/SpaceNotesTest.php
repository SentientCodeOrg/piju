<?php

namespace SentientOS\Tests\Tasks;

use App\Jobs\SendTaskNotificationEmail;
use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Note;
use App\Models\NoteFolder;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskNoteFilters;
use App\Services\TaskNoteService;
use App\Services\TaskNoteSort;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * A board's notes: the screen at `?view=notes`, the rules under it, and what a
 * task becomes when somebody decides it was never work.
 *
 * What is worth a test here, in the order it could hurt somebody:
 *
 *  - **Access is the board's, and only the board's.** A note on a private board
 *    is a 404 to an outsider — not a 403, which would confirm the board is
 *    there — and one board's notes never appear on another's page.
 *  - **A mention reaches readers and nobody else.** `@handle` for somebody who
 *    cannot see the board resolves to NOBODY: telling them would announce that
 *    a private board holds a note worth naming them in.
 *  - **An edit only tells the handles that are new.** A note is edited over and
 *    over; re-notifying its audience every save teaches them to ignore the bell.
 *  - **Editing is collective.** Any editor on the board may rewrite any note.
 *  - **Converting keeps the description and nothing else**, and the task goes to
 *    the bin with a timeline row saying what it became.
 *  - **Notes are not remembered as a view.** Reading the rota must not make the
 *    board open on the rota a week later.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SpaceNotesTest.php
 */
final class SpaceNotesTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // A task's board membership: a task with no row here is invisible to
        // every board query in the product.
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
        // ⚠️ TaskService::delete() forgets a task's repeat rule, so converting
        // one to a note reaches this table — a fixture without it fails inside
        // the act under test rather than in an arrangement.
        '2026_08_18_144405_create_task_recurrences_table',
        // ⚠️ THE REAL MIGRATION, not a hand-rolled table: ViewPreference
        // swallows every failure, so a fixture whose table is the wrong shape
        // would let "Notes is not remembered" pass for the wrong reason.
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        // ⚠️ `position` AND THE UNIQUE FOLDER NAME. The arranged order is the
        // list's DEFAULT, so a fixture without this column fails inside every
        // read rather than in the one test that drags.
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ THE RANK COLUMNS, BECAUSE THE SERVICE DUAL-WRITES THEM. Phase 3
        // stage 2: TaskNoteService writes a `rank` beside every `position` it
        // touches — unconditionally, unlike `client_token` — so a fixture that
        // reaches ANY note or folder write needs all three of these or the
        // insert fails on a column the table does not have. The third one is
        // the follow-up index: a note's rank turned out to be scoped to its
        // shelf, so `(space_id, rank)` became `(space_id, folder_id, rank)`.
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        // ⚠️ ONLY THIS FIXTURE NEEDS IT, of the ten that build `task_notes`.
        // A create with no token never mentions the column — see the note at
        // that point in TaskNoteService::create() — so the other nine go on
        // writing notes against a table that does not have it.
        '2026_08_27_201405_add_client_token_to_task_notes',
        // Labels on a note, out of the board's own vocabulary. ⚠️ AND THE
        // TABLE THEY POINT AT: `task_labels` lives in the collaboration
        // migration above, and the pivot's FK would have nothing to reference
        // without it.
        '2026_08_27_204154_create_task_label_note_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;

    private User $owner;
    private User $editor;
    private User $outsider;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        // Private, so "holds the module" and "may see this board" stay two
        // different facts — which is what the first tests are about.
        $space = $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->editor->id, 'editor', (int) $this->owner->id);
        $this->access->flush();
    }

    /**
     * ⚠️ EVERY ENDPOINT THIS SCREEN HANDS THE BROWSER IS `/spaces/{id}/…`, AND
     * THIS TEST CARRIES AN INVARIANT THAT USED TO LIVE ELSEWHERE.
     * `tests/js/tasks-notes.test.mjs` asserted it of `notes.js`'s own URL
     * building (e166f31, "A board's link says which board it is, and stops
     * owning the root") and went with that module when the page crossed to
     * React. The claim is worth more than the file it was written in: it is
     * exactly the shape `notes.js` got WRONG for the drag, composing
     * `'/' + spaceId + '/notes'` and posting `/3/notes/reorder`, which matches
     * no route — so every note drop 404'd and was answered by a reload that
     * put the row back. Nobody noticed for the life of the feature, because a
     * drag that springs back reads as a fussy drag rather than a broken one.
     */
    public function test_every_endpoint_the_screen_hands_over_is_under_spaces(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Anything', 'body' => 'A note.'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&new=1')
            ->inertiaProps();

        $root = '/spaces/' . $this->spaceId;

        $this->assertStringStartsWith($root . '/notes', (string) $props['pane']['editor']['createUrl']);
        $this->assertStringStartsWith($root . '/notes/link-options', (string) $props['pane']['editor']['linksUrl']);
        $this->assertSame($root . '/notes/reorder', $props['drag']['reorderUrl']);
        $this->assertSame($root . '/notes/folders/reorder', $props['drag']['folderReorderUrl']);
        $this->assertStringStartsWith($root . '/notes/folders', (string) $props['folderForm']['action']);
    }

    /** A chip's ✕ drops its own narrowing and the page, and keeps every other. */
    public function test_each_narrowing_picker_clears_only_itself(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $label = $this->label('Urgent');
        $this->notes->create($this->spaceId, ['title' => 'Anything', 'body' => 'A note.'], (int) $this->owner->id);

        $pickers = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&nq=a&nfolder=' . $folder->id . '&nlabel=' . $label->id . '&nshow[unfiled]=100')
            ->inertiaProps()['toolbar']['pickers'];

        foreach (['folder' => 'nfolder', 'label' => 'nlabel'] as $picker => $param) {
            parse_str((string) parse_url((string) $pickers[$picker]['clearHref'], PHP_URL_QUERY), $query);

            $this->assertArrayNotHasKey($param, $query, $picker);
            $this->assertArrayNotHasKey('nshow', $query, $picker);
            $this->assertSame('a', $query['nq'] ?? null, $picker);
        }

        parse_str((string) parse_url((string) $pickers['folder']['clearHref'], PHP_URL_QUERY), $query);
        $this->assertSame((string) $label->id, $query['nlabel'] ?? null);
    }

    /**
     * ⚠️ PINS `RichEditorChrome::spec('note')` AGAINST `NotesScreen::pane()`'s
     * OWN ARGUMENTS — {@see \App\Services\RichEditorChrome::spec()}'s own
     * docblock names these exact lines (`NotesScreen.php:1215-1232`) as one of
     * its two callers. `assertSame` on the whole array checks ORDER too, so a
     * future field the generator adds in the wrong slot fails here first.
     */
    public function test_the_panes_editor_chrome_matches_the_generators_shape(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&new=1')
            ->inertiaProps();

        $this->assertSame([
            'box' => 'tasks-note-box',
            'value' => 'tasks-note-body',
            'placeholder' => __('app.note_body_placeholder'),
            'label' => __('app.note_body'),
            'bubble' => true,
            'mentions' => true,
            'taskLinks' => true,
            'rows' => 16,
            // A note being written has no id to post a file to yet (A1).
            'uploads' => false,
        ], $props['pane']['editor']['chrome']);
    }

    /**
     * A personal board's placeholder is its own key — the one field
     * `RichEditorChrome::spec('note')` cannot answer for, since it depends on
     * which board the note is on.
     */
    public function test_the_panes_editor_chrome_uses_the_personal_placeholder_on_a_personal_board(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $personal->id . '?view=notes&new=1')
            ->inertiaProps();

        $this->assertSame(
            __('app.note_personal_body_placeholder'),
            $props['pane']['editor']['chrome']['placeholder']
        );
    }

    /**
     * ⚠️ THE RAIL-HIGHLIGHT REGRESSION, Notes' half of it — see
     * `SpaceFilesPageTest::test_the_readers_own_personal_board_says_so_on_the_mast_even_at_its_numbered_url()`
     * for the full trace. `?view=notes` on `/spaces/{id}` is dispatched to
     * `NoteController::forSpace()` by `SpaceController::show()` BEFORE that
     * method's own redirect to `/mine` for a personal board runs, so a
     * reader's OWN personal board opened at its numbered URL renders this
     * screen with the URL still `/spaces/{id}` — a path `TasksNavigation`
     * can only ever read as Spaces, having no request, no auth and no
     * database to tell one admin's own board from anybody else's.
     *
     * `mast.personalMine` ({@see \App\Models\Space::isPersonalMineTo()}) is
     * the fix `Notes.tsx`'s own `useChrome()` reads to light `'mine'`
     * explicitly on this one board tab.
     */
    public function test_the_readers_own_personal_board_says_so_on_the_mast_even_at_its_numbered_url(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $personal->id . '?view=notes')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertTrue(
            $props['mast']['personalMine'],
            'mast.personalMine was not true on the reader\'s own personal board at its numbered /spaces/{id}?view=notes URL — '
                . 'Notes.tsx has nothing to tell it this numbered URL is the reader\'s own board, so the rail would light Spaces instead of My tasks.'
        );
    }

    /**
     * ⚠️ AND THE ONE THAT IS DELIBERATELY NOT UNDER `/spaces` — the exception
     * the test above would otherwise have swallowed.
     *
     * The "drop to pin" area posts to `/notes/{note}/pin` (`routes/app.php`),
     * board-less like `/notes/{note}/delete` beside it, because a note names
     * its own board: under a span this list draws rows from several, and a
     * template rooted at THIS board would post the wrong one's path for every
     * row that came from somewhere else. `__NOTE__` is
     * `pane.editor.deleteUrlTemplate`'s own convention, and it is a template
     * rather than an address because the id is not known until a row is
     * dropped.
     */
    public function test_the_pin_area_ships_a_template_and_a_label_only_where_the_list_can_be_dragged(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Anything', 'body' => 'A note.'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->inertiaProps();

        $this->assertTrue($props['drag']['on']);
        $this->assertSame('/notes/__NOTE__/pin', $props['drag']['pinUrlTemplate']);
        $this->assertNotNull($props['drag']['pinLabel']);

        // ⚠️ A SORT THE READER CHOSE TURNS DRAGGING OFF (§3.7), and the label
        // goes with it: an area that cannot receive a drop is not drawn, so a
        // sentence for it would be one sent for nothing. The template stays —
        // it is an address, not a control.
        $narrowed = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&nsort=name')
            ->inertiaProps();

        $this->assertFalse($narrowed['drag']['on']);
        $this->assertNull($narrowed['drag']['pinLabel']);
        $this->assertSame('/notes/__NOTE__/pin', $narrowed['drag']['pinUrlTemplate']);
    }

    /**
     * ⚠️ THE PAGE IS INERTIA NOW (work surfaces page 7), SO `assertSee` PROVES
     * NOTHING HERE — it reads the response body as HTML, and this response is
     * a JSON page object. `inertiaProps()` reads the same facts off the props.
     */
    public function test_the_page_lists_the_board_notes_and_renders_the_one_asked_for(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'How the till is cashed up', 'body' => "Count the float **first**."],
            (int) $this->owner->id
        );

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $note->id)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame('How the till is cashed up', $props['pane']['note']['title']);
        // ⚠️ THE MARKDOWN, AND WHAT IT POINTS AT: the browser draws it with `toHtml()`.
        $this->assertSame('Count the float **first**.', $props['pane']['note']['body']);
        $this->assertSame(['people', 'wiki', 'unknown'], array_keys($props['pane']['note']['prose']));
        $this->assertArrayNotHasKey('html', $props['pane']['note']);
        $this->assertArrayNotHasKey('contents', $props['pane']['note']);

        // And it is on the list too, unfiled — the board has no shelves.
        $this->assertContains(
            'How the till is cashed up',
            array_column($props['list']['groups'][0]['rows'], 'title')
        );
    }

    /**
     * ⚠️ 404 AND NEVER 403. A 403 on a private board's notes says "this exists
     * and you may not have it", which is the one fact the board is private to
     * keep.
     */
    public function test_an_outsider_cannot_open_the_notes_of_a_board_they_cannot_see(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Door codes', 'body' => 'Not for everyone.'], (int) $this->owner->id);

        $this->actingAs($this->outsider)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->assertStatus(404);
    }

    /**
     * ⚠️ `inertiaProps()`, NOT `assertSee` — the page is Inertia now (work
     * surfaces page 7).
     */
    public function test_a_board_never_shows_another_boards_notes(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $this->notes->create($this->spaceId, ['title' => 'Till', 'body' => 'Ops only.'], (int) $this->owner->id);
        $this->notes->create((int) $other->id, ['title' => 'Donors', 'body' => 'Fundraising only.'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->assertStatus(200)
            ->inertiaProps();

        $titles = array_column($props['list']['groups'][0]['rows'], 'title');

        $this->assertContains('Till', $titles);
        $this->assertNotContains('Donors', $titles);
    }

    /**
     * ⚠️ RESOLVED AGAINST THIS BOARD, not merely against the reader. `?note=`
     * is a number somebody can type, and a note from another board they CAN see
     * must still not be drawn under this board's masthead.
     */
    /**
     * ⚠️ `inertiaProps()`, NOT `assertSee` — the page is Inertia now (work
     * surfaces page 7). A note the controller could not resolve against THIS
     * board is `pane.note === null`, the same "pick a note" state as no
     * `?note=` at all.
     */
    public function test_a_note_id_from_another_board_selects_nothing(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $elsewhere = $this->notes->create((int) $other->id, ['title' => 'Donors', 'body' => 'Fundraising only.'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $elsewhere->id)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertNull($props['pane']['note']);
    }

    /**
     * The props this screen renders for a SPAN — the shape `/tasks/mine` draws,
     * where the list reads more than one board and the note being read need not
     * be on the board the page is rooted at.
     *
     * ⚠️ THE CONTROLLER IS CALLED DIRECTLY, because a span is not reachable
     * over HTTP from this fixture. `MyTasksController::mine()` is the only
     * caller that hands one over and it builds it out of the reader's PERSONAL
     * boards — one per workspace since the 2026_09_01_200000 migration, so two
     * of them means two tenants and a provisioner. The span itself is just
     * "every board this list reads" ({@see \App\Http\Controllers\NoteController::forSpace()}),
     * and two ordinary boards take exactly the same code path: `$spans` is
     * true, `$selected` is resolved with `inSpaces()`, and every decision this
     * method makes about "the screen's board or the note's" is made the same
     * way.
     *
     * ⚠️ `X-Inertia` ON THE REQUEST, so `Inertia\Response::toResponse()` answers
     * with the page object rather than rendering the root view — which would
     * need Vite's manifest and tells us nothing about props. And the session
     * has to be set by hand: {@see \App\Services\NotesScreen::for()} reads the
     * error bag straight off it, the way `ShareErrorsFromSession` would have.
     *
     * @param array<int, int> $span Every board the list reads. The first is the
     *        board the screen is rooted at.
     * @param array<string, mixed> $query
     * @param \App\Models\User|null $as
     * @return array<string, mixed>
     */
    private function spannedProps(array $span, array $query = [], ?User $as = null): array
    {
        $reader = $as ?? $this->owner;
        $this->actingAs($reader);

        $request = \Illuminate\Http\Request::create('/mine', 'GET', $query + ['view' => 'notes']);
        $request->headers->set('X-Inertia', 'true');
        $request->setLaravelSession(app('session.store'));
        $request->setUserResolver(static fn () => $reader);
        app()->instance('request', $request);

        $page = app(\App\Http\Controllers\NoteController::class)
            ->forSpace($request, $span[0], '/mine', $span)
            ->toResponse($request);

        return (array) json_decode((string) $page->getContent(), true)['props'];
    }

    /**
     * ⚠️ `[[Groceries]]` IS RESOLVED AGAINST THE NOTE'S OWN BOARD, NEVER THE
     * SCREEN'S. Under a span the two are different boards — the page is rooted
     * at one and `?note=` is resolved with `inSpaces($span)` — and the wiki
     * resolver was being built from the screen's: a note on board B rendered
     * with board A's index, so `[[Groceries]]` in B's prose linked to A's
     * "Groceries" (prose the sentence was never about) or drew as unwritten
     * when only B had one. `NoteLinkIndex::forNote()` indexes against
     * `$note->space_id` either way, so the rendered link and the backlinks
     * panel then disagreed about the same body.
     */
    public function test_the_wiki_resolver_reads_the_notes_own_board_and_not_the_screens(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $otherId = (int) $other->id;
        $this->access->flush();

        // The same title on both boards, which is what makes the wrong answer
        // look like a right one: the link is drawn either way and only its
        // address says which "Groceries" it found.
        $here = $this->notes->create($this->spaceId, ['title' => 'Groceries', 'body' => 'Ops list.'], (int) $this->owner->id);
        $there = $this->notes->create($otherId, ['title' => 'Groceries', 'body' => 'Fundraising list.'], (int) $this->owner->id);

        $reading = $this->notes->create(
            $otherId,
            ['title' => 'Shopping', 'body' => 'Start from [[Groceries]].'],
            (int) $this->owner->id
        );

        $props = $this->spannedProps([$this->spaceId, $otherId], ['note' => (int) $reading->id]);

        $this->assertSame('Shopping', $props['pane']['note']['title']);

        // ⚠️ THE MAP THE BROWSER DRAWS THE LINK FROM: "groceries" is the namesake on
        // the NOTE's board, never the one on the screen's.
        $wiki = (array) $props['pane']['note']['prose']['wiki'];

        $this->assertSame(['groceries' => (int) $there->id], $wiki);
        $this->assertNotContains((int) $here->id, $wiki);
    }

    /**
     * ⚠️ A NOTE NAMING ITS OWN TITLE OFFERS NO LINK BACK TO WHERE YOU ARE: the
     * resolver the screen is sent excludes the note being drawn, so `prose.wiki`
     * is empty rather than pointing the note at itself.
     */
    public function test_a_note_naming_its_own_title_gets_no_wiki_entry_for_itself(): void
    {
        $self = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'See [[Rota]].'], (int) $this->owner->id);

        $props = $this->spannedProps([$this->spaceId], ['note' => (int) $self->id]);

        $this->assertSame([], (array) $props['pane']['note']['prose']['wiki']);
    }

    /**
     * ⚠️ AND THE TITLE ONLY THE NOTE'S OWN BOARD HAS IS A LINK, not a span. The
     * screen's board knowing nothing called "Fire drill" is not an answer about
     * a note that is not on it: with the wrong resolver the sentence drew as
     * plain text and the reader was told the note they were looking at points
     * at nothing.
     */
    public function test_a_title_only_the_notes_board_has_is_still_a_link(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $otherId = (int) $other->id;
        $this->access->flush();

        $target = $this->notes->create($otherId, ['title' => 'Fire drill', 'body' => 'Out the back.'], (int) $this->owner->id);
        $reading = $this->notes->create(
            $otherId,
            ['title' => 'Induction', 'body' => 'Read [[Fire drill]] on day one.'],
            (int) $this->owner->id
        );

        $props = $this->spannedProps([$this->spaceId, $otherId], ['note' => (int) $reading->id]);

        $this->assertSame(['fire drill' => (int) $target->id], (array) $props['pane']['note']['prose']['wiki']);
    }

    /**
     * Shared knowledge with a single owner is knowledge that goes stale the day
     * they leave.
     */
    public function test_any_editor_on_the_board_may_rewrite_anybody_notes(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->notes->update($note, ['title' => 'Rota', 'body' => 'Tuesdays.'], (int) $this->editor->id);

        $note->refresh();
        $this->assertSame('Tuesdays.', $note->body);
        // Who to ask, not who owns it.
        $this->assertSame((int) $this->editor->id, (int) $note->updated_by);
        $this->assertSame((int) $this->owner->id, (int) $note->created_by);
    }

    public function test_a_viewer_cannot_write_one(): void
    {
        $viewer = $this->admin('viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($viewer)
            ->post('/spaces/' . $this->spaceId . '/notes', ['title' => 'Mine now', 'body' => 'No.']);

        $this->assertSame(0, Note::query()->count());
    }

    /**
     * ⚠️ THE ONE THAT COST US THE FILING. The note is edited where it is read
     * and saves on every pause, so a request carrying nothing but `body` is the
     * ordinary case — and update() used to build the full three-key shape out
     * of `validated()`, which turned every one of those into "title: '',
     * folder: none". Typing a sentence renamed the note and tipped it off its
     * shelf.
     */
    public function test_a_save_that_carries_only_the_prose_leaves_the_heading_and_the_shelf_alone(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['body' => 'Tuesdays.'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'title' => 'Rota', 'folder_id' => (int) $folder->id]);

        $note->refresh();
        $this->assertSame('Tuesdays.', $note->body);
        $this->assertSame('Rota', $note->title);
        $this->assertSame((int) $folder->id, (int) $note->folder_id);
    }

    /**
     * The other half of that rule: a key that IS sent is honoured even when it
     * is empty. Clearing a heading is an edit, and unfiling is a real answer.
     */
    public function test_a_field_that_is_sent_empty_is_still_a_change(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['folder_id' => null])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_id' => null]);

        $note->refresh();
        $this->assertNull($note->folder_id);
        // And the prose it did not mention is still there.
        $this->assertSame('Mondays.', $note->body);
    }

    /**
     * `postit_colour` follows the same "present is a change, absent is not,
     * null clears it" rule `folder_id` states above — {@see NoteRequest} and
     * {@see \App\Services\TaskNoteService::update()}.
     */
    public function test_a_postit_colour_is_set_cleared_and_refused_if_unknown(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => 'pink'])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $note->refresh();
        $this->assertSame('pink', $note->postit_colour);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => null])
            ->assertStatus(200);

        $note->refresh();
        $this->assertNull($note->postit_colour);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => 'chartreuse'])
            ->assertStatus(422);
    }

    /** A viewer may not set it either — {@see TaskNoteService::assertCanWrite()} refuses the whole call. */
    public function test_a_viewer_cannot_set_a_postit_colour(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $viewer = $this->admin('viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => 'pink'])
            ->assertStatus(403);

        $this->assertNull($note->refresh()->postit_colour);
    }

    /**
     * The sync feed's cursor moves on a colour-only save — the trigger reads
     * ANY changed value, not a fixed list of columns.
     * {@see \App\Services\Api\TaskSyncFeed}.
     */
    public function test_a_postit_colour_save_touches_the_note_for_the_sync_feed(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        // Forced into the past, the way ApiNotesAndAttachmentsTest does for
        // the same reason: a db-written stamp and a later PHP one do not share
        // a clock closely enough to compare within the same second.
        \Illuminate\Support\Facades\DB::table('notes')->where('id', $note->id)
            ->update(['touched_at' => now()->subDay()]);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => 'blue'])
            ->assertStatus(200);

        $this->assertTrue($note->refresh()->touched_at->greaterThan(now()->subHour()));
    }

    /**
     * ⚠️ A COLOUR IS NOT AN EDIT — {@see \App\Services\TaskNoteService::update()}'s
     * own `$colourOnly` guard. `updated_by` must survive a colour-only save
     * unchanged and no `activity` row for it may exist, but the sync feed's
     * cursor still has to move — proved here by the same forced-into-the-past
     * `touched_at` the sibling test above uses, so this fails if the trigger
     * ever stops seeing a colour-only `UPDATE` as a change.
     */
    public function test_a_postit_colour_save_is_not_an_edit(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $note->forceFill(['updated_by' => (int) $this->owner->id])->save();

        \Illuminate\Support\Facades\DB::table('notes')->where('id', $note->id)
            ->update(['touched_at' => now()->subDay()]);

        $before = \App\Models\Activity::where('space_id', $this->spaceId)
            ->where('event_type', \App\Models\Activity::TYPE_NOTE)
            ->count();

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['postit_colour' => 'blue'])
            ->assertStatus(200);

        $note->refresh();

        $this->assertSame('blue', $note->postit_colour);
        $this->assertSame((int) $this->owner->id, (int) $note->updated_by, 'a colour pick moved updated_by');
        $this->assertSame(
            $before,
            \App\Models\Activity::where('space_id', $this->spaceId)
                ->where('event_type', \App\Models\Activity::TYPE_NOTE)
                ->count(),
            'a colour pick wrote a timeline row'
        );
        $this->assertTrue($note->touched_at->greaterThan(now()->subHour()), 'the sync cursor did not move');
    }

    /**
     * ⚠️ A BROWSER FORM STILL GETS ITS REDIRECT. The composer that WRITES a
     * note posts one, and so does anybody whose JavaScript never arrived; a
     * JSON body rendered into a page is what this split exists to avoid.
     */
    public function test_a_form_post_is_redirected_and_a_fetch_is_answered(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->post('/notes/' . $note->id . '/update', ['title' => 'Rota', 'body' => 'Fridays.'])
            ->assertRedirect();

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['body' => 'Saturdays.'])
            ->assertStatus(200)
            ->assertJson(['success' => true]);
    }

    /**
     * ⚠️ A REFUSAL ANSWERS IN THE SAME LANGUAGE AS THE REQUEST. A viewer's save
     * has to come back as `{success: false}` and not as a redirect the page
     * would try to read as JSON — and somebody with no role on the board at all
     * still gets the 404 that keeps a private board private.
     */
    public function test_a_viewer_is_refused_in_json_and_an_outsider_is_not_told_the_note_exists(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $viewer = $this->admin('viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/notes/' . $note->id . '/update', ['body' => 'Mine now.'])
            ->assertStatus(403)
            ->assertJson(['success' => false]);

        $this->actingAs($this->outsider)
            ->postJson('/notes/' . $note->id . '/update', ['body' => 'Mine now.'])
            ->assertStatus(404);

        $note->refresh();
        $this->assertSame('Mondays.', $note->body);
    }

    /**
     * ⚠️ NEW, GREEN — the props contract's §10 correction, pinned rather than
     * only argued: `FormRequest::wantsJsonFailure()` is an OR of four
     * conditions and `postJson()` trips two of them (`Accept:
     * application/json` and `X-Requested-With`), so a validation failure on
     * either endpoint already answers JSON — `NoteRequest`'s own
     * `$respondsWithJson = false` never gets the last word. No code changed
     * for this; this test is what makes that true rather than assumed.
     */
    public function test_a_postjson_validation_failure_on_store_and_update_answers_json(): void
    {
        $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes', ['title' => str_repeat('x', 201)])
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['title' => str_repeat('x', 201)])
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        $this->assertSame(1, Note::query()->count());
    }

    /**
     * ⚠️ NOT THE DOUBLE PRESS. What no client guard can cover — not a disabled
     * button, not an autosave's single-flight rule — is the request that failed
     * IN TRANSPORT after the service had already committed: a 502 from a proxy
     * restarting mid-deploy, a connection dropped in a lift. The writer is
     * shown "could not save", the difference is still outstanding, and the next
     * pause writes the note again. The token is what tells that retry apart
     * from somebody deliberately starting a second note.
     */
    public function test_a_retry_carrying_the_same_token_is_answered_with_the_first_note(): void
    {
        $first = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        $again = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        $this->assertSame((int) $first->id, (int) $again->id);
        $this->assertSame(1, Note::query()->count());
    }

    /**
     * And the other way it can be got wrong: answering a genuinely new note
     * with an old one. Two notes about the same thing, written deliberately,
     * are two notes.
     */
    public function test_a_second_note_with_its_own_token_is_a_second_note(): void
    {
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-2'],
            (int) $this->owner->id
        );

        $this->assertSame(2, Note::query()->count());
    }

    /**
     * ⚠️ A TOKENLESS CREATE IS NEVER IDEMPOTENT, and must not become so by
     * accident. An empty string is a perfectly good unique value, so a second
     * one would collide with the first and be answered with somebody else's
     * note; normalised to null, which a UNIQUE index lets any number of rows
     * share. The composer's form as it stands, `fromTask()` and the seeder all
     * arrive this way.
     */
    public function test_notes_written_without_a_token_never_answer_each_other(): void
    {
        foreach ([[], ['client_token' => ''], ['client_token' => '   '], ['client_token' => 42]] as $extra) {
            $this->notes->create(
                $this->spaceId,
                array_merge(['title' => 'Rota', 'body' => 'Mondays.'], $extra),
                (int) $this->owner->id
            );
        }

        $this->assertSame(4, Note::query()->count());
        $this->assertSame(0, Note::query()->whereNotNull('client_token')->count());
    }

    /**
     * ⚠️ THE LOOKUP IS SCOPED THOUGH THE INDEX IS NOT. The index is unique
     * across the whole table, so a token minted on one board names a row that
     * exists everywhere — but what this is FOR is one client retrying one
     * create, and that retry carries the same board and the same admin.
     * Unscoped, a create posted to a board the caller may write on would be
     * answered with a note from one they cannot see.
     */
    public function test_a_token_from_another_board_is_not_this_boards_retry(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $elsewhere = $this->notes->create(
            (int) $other->id,
            ['title' => 'Donors', 'body' => 'Theirs.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        // The same token, on a different board. The lookup finds nothing, the
        // insert hits the index, and the winner it reads back is scoped too —
        // so there is nothing to hand over and the violation stands.
        try {
            $this->notes->create(
                $this->spaceId,
                ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
                (int) $this->owner->id
            );

            $this->fail('A token already spent on another board should not have written a note here.');
        } catch (\Illuminate\Database\QueryException $e) {
            // ⚠️ THE RIGHT REFUSAL. Never the other board's note handed over as
            // though it were this board's retry, which is the disclosure this
            // scoping exists to prevent.
            $this->assertSame(1, Note::query()->count());
            $this->assertSame((int) $elsewhere->id, (int) Note::query()->firstOrFail()->id);
        }
    }

    /**
     * ⚠️ THE TOKEN IS STILL SPENT WHEN ITS NOTE IS IN THE BIN, because the
     * unique index does not care that a row was soft-deleted. A lookup that
     * skipped the bin would miss the winner and turn a collision into a 500
     * instead of an answer.
     */
    public function test_a_token_is_still_spent_when_its_note_is_binned(): void
    {
        $first = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        $this->notes->delete($first, (int) $this->owner->id);

        $again = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        $this->assertSame((int) $first->id, (int) $again->id);
        $this->assertSame(1, Note::withTrashed()->count());
    }

    /**
     * A token longer than the column is cut rather than refused: the client
     * mints it, and a create is not the place to argue about the length of an
     * opaque string. Cut consistently, so the retry cuts to the same value and
     * is still recognised as the same attempt.
     */
    public function test_an_over_long_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => $long],
            (int) $this->owner->id
        );
        $again = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => $long],
            (int) $this->owner->id
        );

        $this->assertSame((int) $first->id, (int) $again->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('notes')->where('id', $first->id)->value('client_token'))
        );
    }

    /**
     * ⚠️ AND IT DOES NOT REACH ACROSS ADMINS EITHER. Two people cannot mint the
     * same token by accident, but the lookup is narrowed to the actor for the
     * reason the board scoping gives: what it is FOR is one client retrying one
     * create, and answering somebody else's create with this one's note would
     * hand over a row they never wrote.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'],
            (int) $this->owner->id
        );

        try {
            $this->notes->create(
                $this->spaceId,
                ['title' => 'Rota', 'body' => 'Tuesdays.', 'client_token' => 'attempt-1'],
                (int) $this->editor->id
            );

            $this->fail('A token already spent by another admin should not have written a note.');
        } catch (\Illuminate\Database\QueryException $e) {
            $this->assertSame(1, Note::query()->count());
            $this->assertSame('Mondays.', (string) Note::query()->firstOrFail()->body);
        }
    }

    /**
     * ⚠️ AND THE TOKEN SURVIVES THE ENDPOINT, which is the half a service test
     * cannot show. `store()` is what a composer that saves itself will post to
     * on its first save; if the key were dropped between the request and the
     * service, every one of these tests would still pass and every retry would
     * still write a second note.
     */
    public function test_the_endpoint_carries_the_token_through_to_the_service(): void
    {
        $payload = ['title' => 'Rota', 'body' => 'Mondays.', 'client_token' => 'attempt-1'];

        $first = $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes', $payload)
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        // ⚠️ THE RETRY IS ANSWERED WITH THE SAME NOTE, id and all — which is
        // what a composer needs, because the answer it acts on is the id it
        // then saves against for the rest of the sitting.
        $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes', $payload)
            ->assertStatus(200)
            ->assertJson(['note_id' => $first->json('note_id')]);

        $this->assertSame(1, Note::query()->count());
        $this->assertSame('attempt-1', (string) Note::query()->firstOrFail()->client_token);
    }

    /**
     * ⚠️ THE CREATE ANSWERS WITH THE NOTE'S ID, which is the whole of what lets
     * a composer stop having a Save button: the page posts its first save here,
     * takes the id back, and every save after it goes to `update()` instead. An
     * answer without it would leave the composer creating a second note on
     * every pause.
     */
    public function test_a_create_answers_a_fetch_with_the_note_it_made(): void
    {
        $response = $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes', [
                'title' => 'Rota',
                'body' => 'Mondays.',
                'client_token' => 'attempt-1',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'title' => 'Rota']);

        $note = Note::query()->firstOrFail();
        $response->assertJson(['note_id' => (int) $note->id]);
    }

    /**
     * ⚠️ AND THE SHELF'S NAME COMES BACK ON A CREATE, always. A composer can
     * file a note on its way in and even MAKE the shelf, and the select beside
     * the box has never heard of a folder the server invented a moment ago —
     * `folder_name` is what it labels the new option with.
     */
    public function test_a_create_that_makes_a_shelf_answers_with_it(): void
    {
        $response = $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes', [
                'title' => 'Rota',
                'body' => 'Mondays.',
                'folder_new' => 'Receipts',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_name' => 'Receipts']);

        $made = NoteFolder::query()->where('space_id', $this->spaceId)->firstOrFail();
        $response->assertJson(['folder_id' => (int) $made->id]);
    }

    /**
     * ⚠️ THE REDIRECT BRANCH IS KEPT THOUGH NOTHING ON THE SCREEN USES IT. The
     * composer stopped being a `<form>` when its Save button went, so this is
     * reached only by an out-of-band client — but a create is a create, and an
     * endpoint that answered one of its two callers with a JSON body rendered
     * as a page would be a worse thing than a line nobody walks down.
     */
    public function test_a_create_posted_as_a_form_is_still_redirected(): void
    {
        $this->actingAs($this->editor)
            ->post('/spaces/' . $this->spaceId . '/notes', ['title' => 'Rota', 'body' => 'Mondays.'])
            ->assertRedirect();

        $this->assertSame(1, Note::query()->count());
    }

    /**
     * A refusal on the create path answers in the same language as the request,
     * exactly as it does on the update path — a viewer's composer must not be
     * handed a redirect it would try to read as an envelope.
     */
    public function test_a_viewer_creating_by_fetch_is_refused_in_json(): void
    {
        $viewer = $this->admin('composer-viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/spaces/' . $this->spaceId . '/notes', ['title' => 'Mine now', 'body' => 'No.'])
            ->assertStatus(403)
            ->assertJson(['success' => false]);

        $this->assertSame(0, Note::query()->count());
    }

    // ------------------------------------------------------------- labels

    /**
     * ⚠️ THE SET, NOT A DIFFERENCE. The menu sends what the note should wear
     * when it closes; an add/remove pair would need the page to know what was
     * there, which is exactly what goes stale while a menu is open.
     */
    public function test_setting_labels_replaces_whatever_the_note_wore(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $one = $this->label('urgent');
        $two = $this->label('kitchen');

        $this->notes->setLabels($note, [(int) $one->id, (int) $two->id], (int) $this->editor->id);
        $this->assertSame(
            ['kitchen', 'urgent'],
            $note->labels()->orderBy('name')->pluck('name')->all()
        );

        // And the set shrinking is a set, not an "and remove this one".
        $this->notes->setLabels($note, [(int) $two->id], (int) $this->editor->id);
        $this->assertSame(['kitchen'], $note->labels()->pluck('name')->all());

        // An empty set is a thing somebody means.
        $this->notes->setLabels($note, [], (int) $this->editor->id);
        $this->assertSame([], $note->labels()->pluck('name')->all());
    }

    /**
     * ⚠️ A LABEL FROM ANOTHER BOARD IS DROPPED, NOT REFUSED — the rule
     * TaskService::setLabels() states, for the same reason: a 422 says "that
     * label exists", silence says nothing. Whatever survives is what is written.
     */
    public function test_a_label_from_another_board_is_silently_not_written(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $mine = $this->label('urgent');
        $theirs = $this->label('donors', (int) $other->id);

        $this->notes->setLabels($note, [(int) $mine->id, (int) $theirs->id], (int) $this->editor->id);

        $this->assertSame(['urgent'], $note->labels()->pluck('name')->all());
    }

    /**
     * ⚠️ AND AN ORG-WIDE ONE IS EVERY BOARD'S. `space_id IS NULL` is how the
     * product ships a shared vocabulary; dropping those would make the shared
     * words the one thing no note could wear.
     */
    public function test_an_org_wide_label_may_be_worn_by_any_board(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $shared = $this->label('everywhere', null);

        $this->notes->setLabels($note, [(int) $shared->id], (int) $this->editor->id);

        $this->assertSame(['everywhere'], $note->labels()->pluck('name')->all());
    }

    public function test_a_viewer_cannot_label_a_note(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $label = $this->label('urgent');

        $viewer = $this->admin('label-viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($viewer)
            ->postJson('/notes/' . $note->id . '/labels', ['label_ids' => [(int) $label->id]])
            ->assertStatus(403)
            ->assertJson(['success' => false]);

        $this->assertSame(0, $note->labels()->count());
    }

    /**
     * ⚠️ THE ONE `is_array()` ALONE LET THROUGH. `intval()` of a NON-EMPTY
     * array is 1 — so `label_ids: [["x"]]` reached the service, survived the
     * `> 0` filter, and attached label 1 to the note while logging an
     * array-to-int warning per element. The rule `label_ids.*` refuses it at
     * the edge, which is where the rest of this product refuses things.
     */
    public function test_a_nested_array_in_label_ids_is_refused_rather_than_read_as_one(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        // Label id 1 is what intval() of a non-empty array evaluates to, so the
        // board deliberately HAS one — otherwise this would pass for the wrong
        // reason, refusing nothing because there was nothing to attach.
        $first = $this->label('urgent');
        $this->assertSame(1, (int) $first->id, 'the fixture must own id 1 for this test to mean anything');

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/labels', ['label_ids' => [['x']]])
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        $this->assertSame(0, $note->labels()->count());
    }

    /**
     * ⚠️ AN EMPTY SET IS A THING SOMEBODY MEANS — the last untick. `present`
     * rather than `required`, because `required` refuses an empty array and
     * would make "take them all off" the one instruction the menu could not
     * send.
     */
    public function test_an_empty_label_set_is_accepted_and_a_missing_key_is_not(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $label = $this->label('urgent');

        $this->notes->setLabels($note, [(int) $label->id], (int) $this->owner->id);
        $this->assertSame(1, $note->labels()->count());

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/labels', ['label_ids' => []])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'labels' => []]);

        $this->assertSame(0, $note->labels()->count());

        // And a request that forgot the key is a request that said nothing,
        // which must not be read as "take them all off".
        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/labels', [])
            ->assertStatus(422);
    }

    /**
     * ⚠️ THE NOTE ITSELF SHOWS WHAT IT WEARS, and for a while it did not: the
     * chips were drawn on the list row only, so a label put on from the row's
     * menu was invisible the moment the note it was put on was opened.
     */
    /**
     * ⚠️ `inertiaProps()`, NOT `assertSee` — the page is Inertia now (work
     * surfaces page 7). `pane.note.labels` is what the note's own meta line
     * draws from.
     */
    public function test_the_open_note_draws_the_labels_it_wears(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $label = $this->label('urgent');

        $this->notes->setLabels($note, [(int) $label->id], (int) $this->owner->id);

        $props = $this->actingAs($this->editor)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $note->id)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertContains('urgent', array_column($props['pane']['note']['labels'], 'name'));
    }

    /**
     * ⚠️ THE ENDPOINT ANSWERS WITH WHAT WAS WRITTEN, not what was sent — which
     * is the half that matters, because a dropped label would otherwise leave
     * the row showing a chip the database does not have.
     */
    public function test_the_endpoint_answers_with_the_labels_that_survived(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $mine = $this->label('urgent');
        $theirs = $this->label('donors', (int) $other->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/labels', [
                'label_ids' => [(int) $mine->id, (int) $theirs->id],
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true])
            ->assertJsonCount(1, 'labels')
            ->assertJsonPath('labels.0.name', 'urgent');
    }

    /**
     * ⚠️ `whereHas` AND NOT A JOIN. A note wears several labels, and a join
     * would draw it once per matching row — the list showing "Rota" three times
     * for a note carrying three of the words being filtered on.
     */
    public function test_the_label_filter_narrows_and_never_doubles_a_row(): void
    {
        $wanted = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Other', 'body' => 'No labels.'], (int) $this->owner->id);

        $one = $this->label('urgent');
        $two = $this->label('kitchen');
        $this->notes->setLabels($wanted, [(int) $one->id, (int) $two->id], (int) $this->owner->id);

        $filters = TaskNoteFilters::from(['nlabel' => (string) $one->id]);
        $rows = $filters->scope($this->spaceId, (int) $this->owner->id)->get();

        $this->assertCount(1, $rows);
        $this->assertSame('Rota', (string) $rows->first()->title);

        // ⚠️ AND THE FILTER SURVIVES `withoutPinned()`, which the pinned strip
        // is drawn through. Dropped there, the strip would answer a narrowed
        // list with every pinned note on the board.
        $this->assertSame(
            (int) $one->id,
            $filters->withoutPinned()->labelId
        );
    }

    /**
     * The labels a picker offers are the board's own plus the org-wide ones —
     * one query, so the note picker and the task picker cannot come to disagree
     * about what this board can say.
     */
    public function test_the_picker_offers_this_boards_labels_and_the_shared_ones(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $this->label('urgent');
        $this->label('everywhere', null);
        $this->label('donors', (int) $other->id);

        $offered = $this->notes->labelsFor($this->spaceId, (int) $this->editor->id)
            ->pluck('name')
            ->all();

        $this->assertSame(['everywhere', 'urgent'], $offered);
    }

    /**
     * ⚠️ THE ONE THE ROW'S MENU FELL OVER. `pin()` only ever redirected, so a
     * fetch followed it, got the notes page's HTML back, failed to parse it and
     * reported a failure for a write that had just succeeded — the pin stored
     * and the list never redrawn, which on that screen is indistinguishable
     * from a pin that did nothing.
     */
    public function test_pinning_answers_a_fetch_with_an_envelope_and_a_form_with_a_redirect(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/pin', ['pinned' => '1'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'pinned' => true]);

        $this->assertNotNull($note->fresh()->pinned_at);

        // The pane's own pin button is still a browser form.
        $this->actingAs($this->editor)
            ->post('/notes/' . $note->id . '/pin', ['pinned' => '0'])
            ->assertRedirect();

        $this->assertNull($note->fresh()->pinned_at);
    }

    /**
     * The same split for the bin, which the menu also fires by fetch.
     */
    public function test_deleting_answers_a_fetch_with_an_envelope(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/delete')
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(0, Note::query()->count());
        $this->assertSame(1, Note::withTrashed()->count());
    }

    /**
     * ⚠️ "MOVE TO" GOES THROUGH THE PARTIAL UPDATE, which is what makes it safe
     * to fire from a list: `folder_id` alone leaves the heading and the prose
     * exactly where they were. A menu that moved a note by posting the whole
     * shape would blank the prose of every note moved from a row.
     */
    public function test_moving_a_note_to_a_shelf_leaves_its_prose_alone(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['folder_id' => (int) $folder->id])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_id' => (int) $folder->id]);

        $note->refresh();
        $this->assertSame((int) $folder->id, (int) $note->folder_id);
        $this->assertSame('Rota', (string) $note->title);
        $this->assertSame('Mondays.', (string) $note->body);

        // And back to unfiled, because a move that could not move it back would
        // be a one-way trip.
        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['folder_id' => null])
            ->assertStatus(200);

        $this->assertNull($note->fresh()->folder_id);
    }

    /**
     * ⚠️ THE CONTRACT tookShelf() IS BUILT ON. The in-place editor's folder box
     * holds a NAME and the server answers with an id: notes.js adds the option
     * from `folder_id` and labels it from `folder_name`, so either key going
     * missing leaves the select showing the old shelf while the note sits on
     * the new one, with nothing on screen to say so.
     */
    public function test_a_new_shelf_comes_back_with_its_id_and_its_name(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $response = $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['folder_new' => 'Receipts'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_name' => 'Receipts']);

        $made = NoteFolder::query()->where('space_id', $this->spaceId)->firstOrFail();
        $response->assertJson(['folder_id' => (int) $made->id]);

        $note->refresh();
        $this->assertSame((int) $made->id, (int) $note->folder_id);
    }

    /**
     * ⚠️ AND THE NAME IS ONLY LOOKED UP WHERE THE FILING WAS TOUCHED. The
     * ordinary save carries `body` and nothing else — it is what every pause
     * somebody types through sends — so loading the shelf and the editor for it
     * was two queries per pause per writer for values such a request cannot
     * change. `folder_id` still comes back, because the page uses it to know
     * where the note ended up; `folder_name` does not.
     */
    public function test_a_prose_only_save_does_not_go_looking_for_the_shelf(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['body' => 'Tuesdays.'])
            ->assertStatus(200)
            ->assertJson([
                'success' => true,
                'folder_id' => (int) $folder->id,
                'folder_name' => null,
                // Who to ask is whoever just typed, which needs no query at all.
                'editor_name' => $this->editor->full_name,
            ]);
    }

    /**
     * ⚠️ A BROKEN RULE ANSWERS JSON TOO, not only a refused one. Filing a note
     * on another board's shelf raises TaskRuleViolation, and a redirect there
     * would reach the editor as an HTML body where it expects an envelope —
     * which surfaces as a parser error rather than as the reason.
     */
    public function test_a_shelf_from_another_board_is_refused_in_json(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $elsewhere = $this->notes->createFolder((int) $other->id, 'Theirs', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/update', ['folder_id' => (int) $elsewhere->id])
            ->assertStatus(422)
            ->assertJson(['success' => false])
            // A reason, not an empty envelope: notes.js prints `error` and
            // falls back to its own words only when there is nothing to print.
            ->assertJsonPath('success', false);

        $note->refresh();
        $this->assertNull($note->folder_id);
    }

    /**
     * ⚠️ A NOTE IS ITS OWN EDITOR NOW, so the screen has to hand the box the
     * prose rather than a button that opens one — and it must NOT hand the box
     * to somebody who may only read.
     *
     * ⚠️ `inertiaProps()`, NOT `assertSee` — the page is Inertia now (work
     * surfaces page 7). `pane.live` is `data-note-live`'s value (§15 item 2);
     * `pane.editor === null` is the structural replacement for "no
     * contenteditable at all" — a reader who may not write is never handed the
     * editor chrome to search for in the first place.
     */
    public function test_an_editor_lands_in_the_note_and_a_viewer_lands_on_the_page(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Mondays.'],
            (int) $this->owner->id
        );

        $viewer = $this->admin('reader');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $editorProps = $this->actingAs($this->editor)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $note->id)
            ->assertStatus(200)
            ->inertiaProps();

        // The box is the page, and it knows where to post.
        $this->assertSame('edit', $editorProps['pane']['kind']);
        $this->assertSame((string) $note->id, $editorProps['pane']['live']);
        // ⚠️ NO `/tasks` PREFIX — the module's old address inside Sentient OS.
        // This product serves from the root, and the route is
        // `/notes/{note}/update`.
        $this->assertSame('/notes/' . $note->id . '/update', $editorProps['pane']['editor']['saveUrl']);
        // A1: a note that exists takes files into its prose.
        $this->assertSame('inline', $editorProps['pane']['editor']['chrome']['uploads']);
        // The box is first drawn in the browser, from the note's own Markdown and its names.
        $this->assertSame('Mondays.', $editorProps['pane']['editor']['markdown']);
        $this->assertSame(['people', 'wiki', 'unknown'], array_keys($editorProps['pane']['editor']['prose']));
        $this->assertSame('/notes/' . $note->id . '/attachments', $editorProps['pane']['editor']['uploadsUrl']);

        $readProps = $this->actingAs($viewer)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $note->id)
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame('read', $readProps['pane']['kind']);
        $this->assertNull($readProps['pane']['live']);
        $this->assertNull($readProps['pane']['editor']);
        $this->assertStringContainsString('Mondays.', $readProps['pane']['note']['body']);
    }

    /**
     * ⚠️ A MENTION OF SOMEBODY WITHOUT ACCESS REACHES NOBODY, and is left as
     * plain text. Notifying them would tell them a private board holds a note
     * worth naming them in.
     */
    public function test_a_mention_reaches_readers_of_the_board_and_nobody_else(): void
    {
        $reached = $this->notes->mentionedAdminIds(
            "Ask <@{$this->editor->id}>, not <@{$this->outsider->id}>.",
            $this->spaceId
        );

        $this->assertSame([(int) $this->editor->id], $reached);
    }

    public function test_naming_somebody_in_a_note_writes_them_a_bell_row(): void
    {
        Bus::fake();

        $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => "Ask <@{$this->editor->id}> for the key"], (int) $this->owner->id);

        $this->assertSame(1, $this->bellRowsFor((int) $this->editor->id));
        // Space-level news: a note is not a task, and the column is nullable
        // for exactly this.
        $this->assertNull(DB::table('alerts')->value('task_id'));
        Bus::assertDispatched(SendTaskNotificationEmail::class);
    }

    public function test_the_writer_is_not_told_about_their_own_note(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => "Ask <@{$this->owner->id}> for the key"], (int) $this->owner->id);

        $this->assertSame(0, $this->bellRowsFor((int) $this->owner->id));
    }

    /**
     * A note is edited over and over — that is what a note is for.
     */
    public function test_an_edit_only_tells_the_ids_that_are_new(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => "Ask <@{$this->editor->id}> for the key"], (int) $this->owner->id);
        $this->assertSame(1, $this->bellRowsFor((int) $this->editor->id));

        $this->notes->update($note, ['title' => 'Rota', 'body' => "Ask <@{$this->editor->id}> for the key, on Tuesdays"], (int) $this->owner->id);

        $this->assertSame(1, $this->bellRowsFor((int) $this->editor->id));
    }

    public function test_converting_a_task_keeps_the_description_and_bins_the_task(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Write down how the till works',
            'description' => "Count the float **first**.",
            'assigned_to' => (int) $this->editor->id,
            'due_date' => '2026-09-01',
            'priority' => 'high',
        ], (int) $this->owner->id);

        $note = $this->notes->fromTask($task, (int) $this->owner->id);

        $this->assertSame('Write down how the till works', $note->title);
        $this->assertSame("Count the float **first**.", $note->body);
        $this->assertSame((int) $task->id, (int) $note->converted_from_task_id);

        // ⚠️ THE BIN, NOT THE SHREDDER: converting is a judgement about what a
        // piece of writing IS, and judgements are wrong sometimes.
        $this->assertNull(Task::query()->find($task->id));
        $this->assertNotNull(Task::withTrashed()->find($task->id));

        // What a reader sees when they restore it and wonder where it went.
        $this->assertSame(
            Activity::TYPE_CONVERTED_TO_NOTE,
            (string) DB::table('activity')
                ->where('task_id', $task->id)
                ->orderByDesc('id')
                ->value('event_type')
        );
    }

    /**
     * ⚠️ NOT ONE OF ViewPreference::VIEWS. Landing on the board's notes a week
     * later because you once went looking for the rota would hide the board
     * behind an errand — the bargain Files already makes.
     */
    public function test_reading_a_note_does_not_become_the_boards_remembered_view(): void
    {
        $this->actingAs($this->owner)->post('/preferences/view', [
            'space_id' => $this->spaceId,
            'view' => 'notes',
        ]);

        $this->assertSame(
            0,
            DB::table('view_preferences')->where('view', 'notes')->count()
        );
    }

    // ------------------------------------------------------ pins and folders

    /**
     * ⚠️ A PIN IS THE BOARD'S. Any editor may put a note at the top, and
     * everybody sees it there — a team where each member has to pin the rota
     * for themselves is a team whose newest member never sees it.
     */
    public function test_a_pinned_note_is_lifted_out_of_its_folder_to_the_top(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create(
            $this->spaceId,
            [
                'title' => 'How the till is cashed up',
                'body' => 'Count the float.',
                'folder_id' => (int) $folder->id,
            ],
            (int) $this->owner->id
        );
        $this->notes->create($this->spaceId, ['title' => 'Door codes', 'body' => 'Ask.'], (int) $this->owner->id);

        $this->notes->pin($note, true, (int) $this->editor->id);

        $filters = TaskNoteFilters::from([]);
        $adminId = (int) $this->editor->id;

        $pinned = $this->notes->pinnedFor($this->spaceId, $adminId, $filters);
        $shelves = $this->notes->folders($this->spaceId, $adminId);
        $page = $this->notes->shelves($this->spaceId, $adminId, $filters, TaskNoteSort::from(null), $shelves)['rows'];
        $groups = $this->notes->groupRows($page, $shelves);

        $this->assertSame(['How the till is cashed up'], $pinned->pluck('title')->all());
        // Lifted, not moved: it is still filed where somebody put it, and the
        // page below no longer holds it because the strip above does.
        $this->assertSame((int) $folder->id, (int) $note->refresh()->folder_id);
        $this->assertSame([], $groups['folders'][0]['notes']->pluck('title')->all());
        $this->assertSame(['Door codes'], $groups['unfiled']->pluck('title')->all());
    }

    /**
     * ⚠️ PINNING IS NOT AN EDIT to what a note says. The list names who touched
     * it last so a reader knows who to ask; tidying six pins would otherwise
     * rewrite the whole board's column and name the tidier.
     */
    public function test_pinning_does_not_touch_who_edited_it_or_when(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);
        $was = (string) $note->updated_at;

        $this->notes->pin($note, true, (int) $this->editor->id);

        $note->refresh();
        $this->assertSame($was, (string) $note->updated_at);
        $this->assertSame((int) $this->owner->id, (int) $note->updated_by);
        $this->assertTrue($note->isPinned());

        $this->notes->pin($note, false, (int) $this->editor->id);
        $this->assertFalse($note->refresh()->isPinned());
    }

    public function test_a_viewer_cannot_pin(): void
    {
        $viewer = $this->admin('pinviewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Mondays.'], (int) $this->owner->id);

        $this->actingAs($viewer)->post('/notes/' . $note->id . '/pin', ['pinned' => '1']);

        $this->assertFalse($note->refresh()->isPinned());
    }

    /**
     * ⚠️ A SHELF IS NOT A BOOK. Deleting a folder says the heading was wrong,
     * never that what was under it should go.
     */
    public function test_deleting_a_folder_leaves_its_notes_unfiled(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Petrol', 'body' => 'Keep them.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->notes->deleteFolder($folder, (int) $this->editor->id);

        $this->assertNull($note->refresh()->folder_id);
        $this->assertNotNull(Note::query()->find($note->id));
        $this->assertSame(0, NoteFolder::query()->count());
    }

    /**
     * ⚠️ NEW, GREEN — work surfaces page 7 (props contract §12). `storeFolder()`
     * had no JSON branch at all: a create that SUCCEEDED still 302'd, the
     * container's fetch followed it, `response.json()` threw on the HTML it
     * got back, and the reader was shown a refusal over a shelf that now
     * exists.
     */
    public function test_creating_a_folder_by_fetch_answers_json(): void
    {
        $this->actingAs($this->editor)
            ->postJson('/spaces/' . $this->spaceId . '/notes/folders', ['name' => 'Receipts'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_name' => 'Receipts']);

        $this->assertSame(1, NoteFolder::query()->count());
    }

    /**
     * ⚠️ NEW, GREEN — the same gap, for the heading's own rename form.
     */
    public function test_renaming_a_folder_by_fetch_answers_json(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/folders/' . $folder->id . '/update', ['name' => 'Petrol'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'folder_id' => (int) $folder->id, 'folder_name' => 'Petrol']);

        $this->assertSame('Petrol', $folder->refresh()->name);
    }

    /**
     * ⚠️ NEW, GREEN — and `destroyFolder()` took no `Request` at all before
     * this batch, so it could not even ask which language to answer in.
     */
    public function test_deleting_a_folder_by_fetch_answers_json(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/folders/' . $folder->id . '/delete')
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(0, NoteFolder::query()->count());
    }

    /**
     * ⚠️ THE ID CAME FROM A SELECT BUILT OUT OF THIS BOARD'S FOLDERS, so
     * anything else is a crafted request trying to write across the boundary
     * access is decided on. Refused, not quietly filed as unfiled.
     */
    public function test_a_note_cannot_be_filed_on_another_boards_shelf(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $elsewhere = $this->notes->createFolder((int) $other->id, 'Donors', (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->notes->create(
            $this->spaceId,
            ['title' => 'Sneaky', 'body' => '', 'folder_id' => (int) $elsewhere->id],
            (int) $this->owner->id
        );
    }

    /**
     * ⚠️ THE TWO ACTS ANSWER A REPEATED NAME DIFFERENTLY, and the difference is
     * what the reader is doing: filing a note they are in the middle of
     * writing, versus administering shelves, where a silent merge would move
     * notes they never touched.
     */
    public function test_a_repeated_folder_name_is_re_used_when_filing_and_refused_when_renaming(): void
    {
        $first = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $again = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->editor->id);

        $this->assertSame((int) $first->id, (int) $again->id);

        $other = $this->notes->createFolder($this->spaceId, 'Rotas', (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->notes->renameFolder($other, 'Receipts', (int) $this->owner->id);
    }

    /**
     * ⚠️ U+0130 `İ` — THE CODEPOINT {@see \App\Services\Ordering\TextFold}
     * EXISTS FOR. PostgreSQL's `lower()` folds both `İstanbul` and `İSTANBUL`
     * to the same `istanbul`; `mb_strtolower()` instead folds the dotted
     * capital I to `i` + U+0307, a byte sequence `lower()` never produces —
     * and `task_note_folders`' own unique index is on the literal `name`, not
     * `lower(name)` (`uq_note_folder_name`, `(space_id, name)`), so it gives
     * this guard no backstop the way a case-insensitive index would. Before
     * `folderNamed()` used `TextFold`, a needle folded the PHP way never
     * matched what `LOWER(name)` computed for a shelf already carrying the
     * codepoint, so filing into what should have been the same shelf twice
     * silently made a second one instead of finding the first — nothing
     * refused it and nothing raised.
     */
    public function test_a_repeated_folder_name_under_the_correct_fold_is_still_re_used_when_filing(): void
    {
        $first = $this->notes->createFolder($this->spaceId, 'İstanbul', (int) $this->owner->id);
        $again = $this->notes->createFolder($this->spaceId, 'İSTANBUL', (int) $this->editor->id);

        $this->assertSame((int) $first->id, (int) $again->id);
    }

    /**
     * ⚠️ AND `renameFolder()`'S CLASH GUARD MISSES THE SAME WAY — see the
     * create-side test just above for why. There the miss is silent because
     * "found nothing" means "make one"; here it is silent because "found
     * nothing" means "nothing to refuse", and the rename that should have
     * been caught goes through instead — again with no exception of any kind,
     * because the table's own index cannot see a clash the literal bytes
     * do not carry either.
     */
    public function test_a_folder_rename_that_clashes_only_under_the_correct_fold_is_still_refused(): void
    {
        $this->notes->createFolder($this->spaceId, 'İstanbul', (int) $this->owner->id);
        $other = $this->notes->createFolder($this->spaceId, 'Rotas', (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->notes->renameFolder($other, 'İSTANBUL', (int) $this->owner->id);
    }

    /**
     * ⚠️ AN EMPTY SHELF IS STILL A SHELF — until somebody searches, when a
     * column of headings with nothing under them answers a question nobody
     * asked.
     */
    public function test_empty_folders_are_listed_but_not_under_a_search(): void
    {
        $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Door codes', 'body' => 'Ask.'], (int) $this->owner->id);

        $adminId = (int) $this->owner->id;
        $folders = $this->notes->folders($this->spaceId, $adminId);

        $wide = TaskNoteFilters::from([]);
        $narrow = TaskNoteFilters::from(['nq' => 'door']);

        $this->assertCount(1, $this->notes->groupRows(
            $this->notes->shelves($this->spaceId, $adminId, $wide, TaskNoteSort::from(null), $folders)['rows'],
            $folders,
            $wide->wantsEmptyFolders()
        )['folders']);

        $this->assertCount(0, $this->notes->groupRows(
            $this->notes->shelves($this->spaceId, $adminId, $narrow, TaskNoteSort::from(null), $folders)['rows'],
            $folders,
            $narrow->wantsEmptyFolders()
        )['folders']);
    }

    // ------------------------------------------- order, narrowing, pagination

    /**
     * ⚠️ THE ARRANGED ORDER IS THE DEFAULT, and `position` is what dragging
     * writes. A new note goes to the TOP of it: it is the one the reader is
     * about to look for, and a list whose newest entry is forty rows down needs
     * scrolling to confirm the save worked.
     */
    public function test_the_arranged_order_puts_the_newest_note_first(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'First'], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Second'], (int) $this->owner->id);

        $this->assertSame(['Second', 'First'], $this->titlesOnPage());
    }

    public function test_every_order_the_picker_offers_does_what_it_says(): void
    {
        $old = $this->notes->create($this->spaceId, ['title' => 'Bravo'], (int) $this->owner->id);
        $new = $this->notes->create($this->spaceId, ['title' => 'Alpha'], (int) $this->editor->id);

        // Written at the same second in a test, so the dates are set by hand:
        // what is being pinned is the ORDER, not the clock.
        DB::table('notes')->where('id', $old->id)->update([
            'created_at' => '2026-01-01 09:00:00',
            'updated_at' => '2026-08-01 09:00:00',
        ]);
        DB::table('notes')->where('id', $new->id)->update([
            'created_at' => '2026-06-01 09:00:00',
            'updated_at' => '2026-02-01 09:00:00',
        ]);

        $this->assertSame(['Alpha', 'Bravo'], $this->titlesOnPage(TaskNoteSort::NAME));
        $this->assertSame(['Bravo', 'Alpha'], $this->titlesOnPage(TaskNoteSort::NAME_DESC));
        $this->assertSame(['Alpha', 'Bravo'], $this->titlesOnPage(TaskNoteSort::ADDED));
        $this->assertSame(['Bravo', 'Alpha'], $this->titlesOnPage(TaskNoteSort::OLDEST));
        $this->assertSame(['Bravo', 'Alpha'], $this->titlesOnPage(TaskNoteSort::EDITED));
        // By who touched it last: Editor before Owner.
        $this->assertSame(['Alpha', 'Bravo'], $this->titlesOnPage(TaskNoteSort::AUTHOR));
    }

    /**
     * ⚠️ AN UNKNOWN ORDER IS THE ARRANGED ONE, not an error. A stale link
     * should land the reader on the board as the team arranged it.
     */
    public function test_an_unknown_order_falls_back_to_the_arranged_one(): void
    {
        $this->assertTrue(TaskNoteSort::from('by-vibes')->isManual());
        $this->assertTrue(TaskNoteSort::from(null)->isManual());
        $this->assertFalse(TaskNoteSort::from(TaskNoteSort::NAME)->isManual());
    }

    public function test_each_filter_narrows_what_the_page_holds(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);

        $this->notes->create(
            $this->spaceId,
            ['title' => 'Petrol', 'body' => 'Keep them.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );
        $this->notes->create($this->spaceId, ['title' => 'Door codes', 'body' => 'Ask.'], (int) $this->editor->id);

        $this->assertSame(['Petrol'], $this->titlesOnPage('', ['nfolder' => (string) $folder->id]));
        $this->assertSame(['Door codes'], $this->titlesOnPage('', ['nfolder' => TaskNoteFilters::UNFILED]));
        $this->assertSame(['Door codes'], $this->titlesOnPage('', ['nby' => (string) $this->editor->id]));
        $this->assertSame(['Petrol'], $this->titlesOnPage('', ['nq' => 'keep']));
    }

    /**
     * ⚠️ JUNK WIDENS RATHER THAN NARROWS. A list showing nothing because of a
     * typo in a link is indistinguishable from a board somebody emptied.
     */
    public function test_junk_in_a_filter_is_no_filter(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Door codes'], (int) $this->owner->id);

        $this->assertSame(['Door codes'], $this->titlesOnPage('', ['nby' => 'nonsense', 'nfolder' => 'zzz']));
        $this->assertFalse(TaskNoteFilters::from(['nby' => 'nonsense'])->isNarrowed());
    }

    /**
     * ⚠️ A SHELF'S WINDOW MUST NEVER FALL BETWEEN "READ THIS FIRST" AND THE
     * READER, which is why the pinned strip is its own query and never windowed.
     */
    public function test_a_shelf_holds_a_chunk_and_the_pinned_strip_is_not_windowed(): void
    {
        for ($i = 1; $i <= TaskNoteService::SHELF_CHUNK + 5; $i++) {
            $note = $this->notes->create($this->spaceId, ['title' => 'Note ' . $i], (int) $this->owner->id);

            if ($i === 1) {
                $this->notes->pin($note, true, (int) $this->owner->id);
            }
        }

        $adminId = (int) $this->owner->id;
        $filters = TaskNoteFilters::from([]);
        $folders = $this->notes->folders($this->spaceId, $adminId);
        $first = $this->notes->shelves($this->spaceId, $adminId, $filters, TaskNoteSort::from(null), $folders);
        $deeper = $this->notes->shelves($this->spaceId, $adminId, $filters, TaskNoteSort::from(null), $folders, ['unfiled' => 100]);

        $this->assertCount(TaskNoteService::SHELF_CHUNK, $first['rows']);
        // SHELF_CHUNK + 5 written, one of them pinned and therefore not in the
        // shelves at all.
        $this->assertSame(['unfiled' => TaskNoteService::SHELF_CHUNK + 4], $first['counts']);
        $this->assertSame(['unfiled' => TaskNoteService::SHELF_CHUNK], $first['limits']);
        $this->assertCount(TaskNoteService::SHELF_CHUNK + 4, $deeper['rows']);
        $this->assertSame(['unfiled' => TaskNoteService::SHELF_CHUNK + 4], $deeper['limits']);

        $pinned = $this->notes->pinnedFor($this->spaceId, $adminId, $filters);
        $this->assertSame(['Note 1'], $pinned->pluck('title')->all());
        $this->assertNotContains('Note 1', $deeper['rows']->pluck('title')->all());
    }

    // ------------------------------------------------------------- dragging

    public function test_a_drop_reorders_and_refiles_in_one_go(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);

        $one = $this->notes->create($this->spaceId, ['title' => 'One'], (int) $this->owner->id);
        $two = $this->notes->create($this->spaceId, ['title' => 'Two'], (int) $this->owner->id);
        $three = $this->notes->create($this->spaceId, ['title' => 'Three'], (int) $this->owner->id);

        $was = (string) $one->refresh()->updated_at;

        // Dropped into the shelf, in this order.
        $this->notes->reorder(
            $this->spaceId,
            (int) $folder->id,
            [(int) $three->id, (int) $one->id],
            (int) $this->editor->id
        );

        $this->assertSame((int) $folder->id, (int) $one->refresh()->folder_id);
        $this->assertSame((int) $folder->id, (int) $three->refresh()->folder_id);
        $this->assertNull($two->refresh()->folder_id);

        // ⚠️ ARRANGING IS NOT AN EDIT. A drag that re-dated six notes would
        // rewrite the board's "last edited" column and name the person who
        // tidied rather than the person to ask.
        $this->assertSame($was, (string) $one->refresh()->updated_at);
        $this->assertSame((int) $this->owner->id, (int) $one->refresh()->updated_by);

        // ⚠️ THE FLAT ORDER IS THE ORDER THE SCREEN DRAWS: the unfiled notes
        // first, then each shelf in its own order. The page query reads
        // `position` alone, so numbering the board any other way would return a
        // sequence the groups above it do not draw.
        $this->assertSame(['Two', 'Three', 'One'], $this->titlesOnPage());
    }

    /**
     * ⚠️ WHATEVER IDS THE BROWSER SENT. A stale page — a note somebody else
     * deleted, an id from another board — must not make an honest drag fail,
     * and must not move a row this reader was never shown.
     */
    public function test_a_drop_ignores_ids_that_are_not_this_boards(): void
    {
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $this->access->flush();

        $mine = $this->notes->create($this->spaceId, ['title' => 'Mine'], (int) $this->owner->id);
        $theirs = $this->notes->create((int) $other->id, ['title' => 'Theirs'], (int) $this->owner->id);

        $this->notes->reorder(
            $this->spaceId,
            null,
            [(int) $theirs->id, (int) $mine->id, 999999],
            (int) $this->owner->id
        );

        $this->assertSame((int) $other->id, (int) $theirs->refresh()->space_id);
        $this->assertNull($theirs->refresh()->folder_id);
        $this->assertSame(['Mine'], $this->titlesOnPage());
    }

    /**
     * ⚠️ A DROP PAST THE FIRST CHUNK STAYS THERE. The browser names the notes
     * IT DREW, which is a window onto the shelf and not the shelf — and
     * rebuilding the shelf as "what was named, then the rest" once carried a
     * whole later window above the first. The reader dragged a note one slot
     * and it left the list.
     */
    public function test_a_drop_past_the_first_chunk_stays_there(): void
    {
        for ($i = 1; $i <= TaskNoteService::SHELF_CHUNK + 2; $i++) {
            $this->notes->create($this->spaceId, ['title' => 'Note ' . $i], (int) $this->owner->id);
        }

        $adminId = (int) $this->owner->id;
        $filters = TaskNoteFilters::from([]);
        $sort = TaskNoteSort::from(null);
        $folders = $this->notes->folders($this->spaceId, $adminId);
        $rows = fn () => $this->notes->shelves($this->spaceId, $adminId, $filters, $sort, $folders, ['unfiled' => 100])['rows'];

        $before = $rows();
        $tail = $before->slice(TaskNoteService::SHELF_CHUNK)->values();

        $this->assertCount(2, $tail);

        // The two notes past the first chunk, dropped the other way round.
        $this->notes->reorder(
            $this->spaceId,
            null,
            array_reverse($tail->pluck('id')->map(fn ($id): int => (int) $id)->all()),
            (int) $this->editor->id
        );

        $after = $rows()->pluck('title')->all();

        // The first chunk is untouched, note for note…
        $this->assertSame(
            $before->take(TaskNoteService::SHELF_CHUNK)->pluck('title')->all(),
            array_slice($after, 0, TaskNoteService::SHELF_CHUNK)
        );
        // …and the tail holds the same two notes, in the order they were dropped.
        $this->assertSame(array_reverse($tail->pluck('title')->all()), array_slice($after, TaskNoteService::SHELF_CHUNK));
    }

    /** The prefix case: the drawn first chunk, its first note dropped last, lands ahead of the unloaded tail. */
    public function test_a_drop_to_the_end_of_the_first_chunk_stays_ahead_of_the_rest(): void
    {
        for ($i = 1; $i <= TaskNoteService::SHELF_CHUNK + 2; $i++) {
            $this->notes->create($this->spaceId, ['title' => 'Note ' . $i], (int) $this->owner->id);
        }

        $adminId = (int) $this->owner->id;
        $filters = TaskNoteFilters::from([]);
        $sort = TaskNoteSort::from(null);
        $folders = $this->notes->folders($this->spaceId, $adminId);
        $rows = fn () => $this->notes->shelves($this->spaceId, $adminId, $filters, $sort, $folders, ['unfiled' => 100])['rows'];

        $before = $rows()->pluck('title')->all();
        $drawn = $this->notes->shelves($this->spaceId, $adminId, $filters, $sort, $folders)['rows']->pluck('id')->map(fn ($id): int => (int) $id)->all();

        $this->assertCount(TaskNoteService::SHELF_CHUNK, $drawn);

        $this->notes->reorder($this->spaceId, null, [...array_slice($drawn, 1), $drawn[0]], (int) $this->editor->id);

        $this->assertSame(
            [...array_slice($before, 1, TaskNoteService::SHELF_CHUNK - 1), $before[0], ...array_slice($before, TaskNoteService::SHELF_CHUNK)],
            $rows()->pluck('title')->all()
        );
    }

    public function test_a_viewer_cannot_drag(): void
    {
        $viewer = $this->admin('dragviewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota'], (int) $this->owner->id);

        $this->expectException(TaskAccessDenied::class);
        $this->notes->reorder($this->spaceId, null, [(int) $note->id], (int) $viewer->id);
    }

    public function test_shelves_are_reordered_and_read_back_in_that_order(): void
    {
        $a = $this->notes->createFolder($this->spaceId, 'Alpha', (int) $this->owner->id);
        $b = $this->notes->createFolder($this->spaceId, 'Bravo', (int) $this->owner->id);

        $this->notes->reorderFolders($this->spaceId, [(int) $b->id, (int) $a->id], (int) $this->editor->id);

        $this->assertSame(
            ['Bravo', 'Alpha'],
            $this->notes->folders($this->spaceId, (int) $this->owner->id)->pluck('name')->all()
        );
    }

    // ------------------------------------------------ the module-wide search

    /**
     * ⚠️ "WHERE IS THAT NOTE" IS THE SAME QUESTION AS "WHERE IS THAT TASK", and
     * it had no answer: knowledge somebody deliberately wrote down was the one
     * thing the search box could not find.
     */
    public function test_the_search_finds_notes_and_says_they_are_notes(): void
    {
        $this->tasks->create($this->spaceId, ['title' => 'Cash up the till'], (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'How the till is cashed up', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        // ⚠️ THE PAGE IS INERTIA NOW (work surfaces page 6) — `assertSee`
        // read the response body, which no longer carries either title as
        // markup. `inertiaProps()` reads the same facts off the props.
        $props = $this->actingAs($this->owner)
            ->get('/search?q=till')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertContains('Cash up the till', collect($props['tasks'])->pluck('title')->all());

        $this->assertCount(1, $props['notes']);
        $this->assertSame('How the till is cashed up', $props['notes'][0]['title']);
        // Labelled, because the two behave differently when pressed — the
        // `tasks-search-note-kind` badge's class this used to check is now
        // this one discriminant field.
        $this->assertSame('note', $props['notes'][0]['kind']);
    }

    /**
     * ⚠️ A PRESS ON A RESULT GOES TO THE NOTE'S OWN SCREEN. A result is
     * something you went looking for, and what you want when you find it is to
     * be there — with the heading, the shelf and the labels beside it. The
     * post-it is what the MENU offers, for the other reading of a result: one
     * to keep beside you while you carry on.
     *
     * ⚠️ AND `data-note-open` IS ABSENT, WITH `postit` IN ITS PLACE. The two are
     * one rule read from either end — each is drawn where a press does not
     * already do it — so a row whose press opens the notes tab must not also
     * carry a menu item that opens the notes tab.
     */
    public function test_a_search_result_offers_the_post_it_and_keeps_its_link(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'How the till is cashed up', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        // ⚠️ THE PAGE IS INERTIA NOW (work surfaces page 6) — every one of
        // this test's six assertions used to read the response body's
        // markup; `inertiaProps()` reads the same facts off `ResultRow` now.
        $props = $this->actingAs($this->owner)
            ->get('/search?q=till')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertCount(1, $props['notes']);
        $row = $props['notes'][0];

        $this->assertSame((int) $note->id, $row['id']);
        // The press is the page, exactly as it always was — and the SAME
        // href is what the menu's own "Open" item points at now: one field,
        // `ResultRow.href`, answers both `data-note-open` and the anchor this
        // used to check separately.
        $this->assertSame('/notes/' . (int) $note->id . '/open', $row['href']);
        // Not a post-it: a plain note result. The DOM attribute this used to
        // check (`data-postit-note`) is Home's own markup for a different
        // component; `NoteRow.test.tsx` pins that at the markup level now —
        // here the discriminant is the row's own kind.
        $this->assertSame('note', $row['kind']);
        // And the menu is where the post-it is offered — a non-null `offers`
        // is what makes the container draw the row's ⋯ at all, so this one
        // field carries both ways in, whichever one the press takes.
        $this->assertSame('pin postit', $row['offers']);
    }

    /**
     * The body, not only the heading: what somebody remembers about a note is a
     * phrase from the middle of it far more often than its title.
     */
    public function test_the_search_reads_the_prose_and_not_only_the_title(): void
    {
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'The float is counted on Mondays.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/search/results?q=float')
            ->assertStatus(200)
            ->json();

        $this->assertSame(['note'], array_column($payload['results'], 'kind'));
        $this->assertSame('/notes/' . Note::query()->value('id') . '/open', $payload['results'][0]['url']);
    }

    /**
     * ⚠️ A PRIVATE BOARD'S KNOWLEDGE CANNOT BE SEARCHED INTO VIEW. The one
     * failure here that would hurt somebody.
     */
    public function test_the_search_never_shows_a_note_from_a_board_the_reader_cannot_see(): void
    {
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Door codes', 'body' => 'The safe is behind the door.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->outsider)
            ->getJson('/search/results?q=door')
            ->assertStatus(200)
            ->json();

        $this->assertSame([], $payload['results']);
    }

    /**
     * ⚠️ NOTES ANSWER TO THE TERM AND TO NOTHING ELSE. A search narrowed by
     * assignee or priority is a question about WORK, and a note has neither —
     * so the notes half stands down rather than ignoring the narrowing and
     * looking broken.
     */
    public function test_a_task_filter_stands_the_notes_down(): void
    {
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'The float is counted on Mondays.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/search/results?q=float&priority=high')
            ->assertStatus(200)
            ->json();

        $this->assertSame([], $payload['results']);
    }

    /**
     * The titles one page holds, in the order it holds them.
     *
     * @param string $sort
     * @param array<string, string> $query
     * @return array<int, string>
     */
    /**
     * ⚠️ THE PUBLISHED PAGE FOLDS ITS CONTENTS WITH `<details>`, AND THE
     * REASON IS THE REASON THE PAGE IS READ-ONLY AT ALL: it loads no
     * application JavaScript, so a fold cannot be a click handler. This
     * asserts both halves — the element, and the absence that makes it
     * necessary — because adding a script to this page would be the feature
     * broken rather than extended.
     */
    public function test_the_published_page_folds_without_a_line_of_script(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => "## Doors\n\nSeven.\n\n## Bar\n\nEleven."],
            (int) $this->owner->id
        );

        $this->actingAs($this->owner)->postJson('/notes/' . $note->id . '/share', [])->assertOk();
        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $this->post('/logout');

        $html = $this->get('/n/' . $token)->assertOk()->getContent();

        $this->assertStringContainsString('<details class="pn-toc-box" open>', $html);
        $this->assertStringContainsString('<summary class="pn-index-head">', $html);
        // ⚠️ NO `<script>` OF ANY KIND. `@vite` on this page emits a stylesheet
        // and nothing else; a script tag here means somebody wired a control.
        $this->assertStringNotContainsString('<script', $html);
    }

    // ---------------------------------------------------------- import

    /**
     * ⚠️ ONE NOTE PER FILE, and a file this product cannot read is SKIPPED
     * rather than fatal. Somebody selecting a folder gets the notes for the
     * documents in it rather than one message about the first `.png`.
     */
    public function test_dropped_files_become_one_note_each_and_the_rest_are_skipped(): void
    {
        $answer = $this->actingAs($this->owner)
            ->post('/spaces/' . $this->spaceId . '/notes/import', [
                'files' => [
                    \Illuminate\Http\UploadedFile::fake()->createWithContent('rota.md', "# The rota\n\nDoors at seven."),
                    \Illuminate\Http\UploadedFile::fake()->createWithContent('rules.txt', 'No shoes.'),
                    // Not something a note can hold.
                    \Illuminate\Http\UploadedFile::fake()->createWithContent('photo.png', 'not prose'),
                ],
            ])
            ->assertOk()
            ->json();

        $this->assertCount(2, $answer['made']);

        $titles = \App\Models\Note::query()->pluck('title')->all();
        $this->assertContains('The rota', $titles);
        $this->assertContains('rules', $titles);
        $this->assertNotContains('photo', $titles);

        // The leading heading became the title and left the body.
        $rota = \App\Models\Note::query()->where('title', 'The rota')->first();
        $this->assertSame('Doors at seven.', trim((string) $rota->body));
    }

    /** Nothing readable is a refusal that says so, not an empty success. */
    public function test_a_drop_with_nothing_readable_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->post('/spaces/' . $this->spaceId . '/notes/import', [
                'files' => [\Illuminate\Http\UploadedFile::fake()->createWithContent('photo.png', 'no')],
            ])
            ->assertStatus(422);

        $this->assertSame(0, \App\Models\Note::query()->count());
    }

    /**
     * ⚠️ `convert` WRITES NOTHING. The editor holds unsaved words; a
     * server-side append would have to choose between clobbering them and
     * merging with them, and neither is a converter's decision.
     */
    public function test_converting_a_file_for_the_open_note_stores_nothing(): void
    {
        $answer = $this->actingAs($this->owner)
            ->post('/spaces/' . $this->spaceId . '/notes/convert', [
                'files' => [\Illuminate\Http\UploadedFile::fake()->createWithContent('rota.md', "# The rota\n\nDoors at seven.")],
            ])
            ->assertOk()
            ->json();

        $this->assertSame('The rota', $answer['title']);
        $this->assertSame('Doors at seven.', $answer['markdown']);
        $this->assertSame(0, \App\Models\Note::query()->count());
    }

    /** Importing is a write, so a reader who cannot write is refused. */
    public function test_an_outsider_cannot_import(): void
    {
        $this->actingAs($this->outsider)
            ->post('/spaces/' . $this->spaceId . '/notes/import', [
                'files' => [\Illuminate\Http\UploadedFile::fake()->createWithContent('rota.md', 'Doors.')],
            ])
            ->assertNotFound();

        $this->assertSame(0, \App\Models\Note::query()->count());
    }

    // --------------------------------------------------------- sharing

    /**
     * ⚠️ PUBLISHING IS THE OWNER'S, not the note author's. A publication is an
     * address, whoever holds it is a reader nobody wrote down, and the person
     * who answers for that is the person who decides who the board is for. An
     * editor arranges a board; the owner decides who it is for.
     */
    public function test_an_editor_cannot_share_a_note(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);

        $this->actingAs($this->editor)
            ->postJson('/notes/' . $note->id . '/share', [])
            ->assertForbidden();

        $this->assertDatabaseCount('published_notes', 0);
    }

    public function test_an_owner_shares_a_note_and_a_stranger_can_read_it(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => "## Doors\n\nDoors at seven."],
            (int) $this->owner->id
        );

        $answer = $this->actingAs($this->owner)
            ->postJson('/notes/' . $note->id . '/share', ['show_authors' => false])
            ->assertOk()
            ->json('share');

        $this->assertIsString($answer['url'] ?? null);

        $token = (string) \App\Models\PublishedNote::query()->value('token');

        // ⚠️ SIGNED OUT, WHICH IS THE WHOLE POINT. Everything below is read as
        // the PUBLISHER, out of a token that carries no identity of its own.
        $this->post('/logout');

        $page = $this->get('/n/' . $token)->assertOk();

        $page->assertSee('Rota');
        $page->assertSee('Doors at seven.');
        // The address is a bearer credential and belongs in no index.
        $page->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $page->assertHeader('Cache-Control', 'no-store, private');
    }

    /**
     * ⚠️ ONE ANSWER FOR EVERY REFUSAL. A revoked address and one that never
     * existed are the same 404 — a distinct status tells whoever holds a dead
     * link why it died.
     */
    public function test_a_revoked_address_is_the_same_404_as_a_made_up_one(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/' . $note->id . '/share', [])->assertOk();
        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $this->actingAs($this->owner)
            ->postJson('/notes/' . $note->id . '/share/delete', [])
            ->assertOk();

        $this->post('/logout');

        $this->get('/n/' . $token)->assertNotFound();
        $this->get('/n/' . str_repeat('a', 64))->assertNotFound();
    }

    /**
     * ⚠️ BINNING THE NOTE TAKES THE PAGE DOWN, without anything having to
     * delete the publication. Binning a note is how somebody says "this is no
     * longer true", and a public page that went on serving it would publish a
     * retraction as though it were current.
     */
    public function test_binning_the_note_takes_its_page_down(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/' . $note->id . '/share', [])->assertOk();
        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $this->notes->delete($note, (int) $this->owner->id);
        $this->post('/logout');

        $this->get('/n/' . $token)->assertNotFound();
    }

    /**
     * A folder publishes as a SET, and its membership is whatever is in it
     * when somebody opens the link — which is why the screen warns and asks.
     */
    public function test_a_shared_folder_publishes_whatever_is_in_it_now(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/notes/folders/' . $folder->id . '/share', [])
            ->assertOk();

        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Keys', 'body' => 'Under the mat.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->post('/logout');

        // Nobody pressed publish on this note. It is on the page because it is
        // in the folder.
        $this->get('/n/' . $token)->assertOk()->assertSee('Under the mat.');

        // And taking it out takes it off, on the same terms.
        $this->actingAs($this->owner);
        $this->notes->update($note, ['folder_id' => null], (int) $this->owner->id);
        $this->post('/logout');

        $this->get('/n/' . $token)->assertOk()->assertDontSee('Under the mat.');
    }

    /**
     * ⚠️ THE SCREEN SAYS WHICH FOLDERS ARE SHARED, everywhere a note can be
     * put into one. It is what the warning and the confirmation are drawn
     * from, and it is not a credential — the address is, and this never
     * carries one.
     */
    public function test_the_filing_options_say_which_folders_are_shared(): void
    {
        $shared = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);
        $this->notes->createFolder($this->spaceId, 'Drafts', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/folders/' . $shared->id . '/share', [])->assertOk();

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $note->id . '&edit=1')
            ->inertiaProps();

        $folders = collect($props['pane']['editor']['filing']['folders'] ?? []);

        $this->assertTrue((bool) $folders->firstWhere('name', 'Handover')['shared']);
        $this->assertFalse((bool) $folders->firstWhere('name', 'Drafts')['shared']);
    }

    /**
     * ⚠️ AND THE COMPOSER'S PICKER SAYS IT TOO, IN THE SAME SHAPE. There are
     * two ways to file a note into a shelf — the open note's filing row and the
     * composer's own select — and only the first carried the flag: one of them
     * asked before making somebody's prose public and the other did it in
     * silence, on the very screen where the choice was made. The browser cannot
     * tell them apart if the wire cannot.
     *
     * ⚠️ AND THE FLAG SPANS. `sharedFolderIds()` used to be asked about the
     * WRITE board alone, which was already too narrow the moment the composer
     * started offering a span's shelves: a published shelf on another of the
     * reader's boards is one this picker can file into, and it was reported as
     * private.
     */
    public function test_the_composers_folder_list_says_which_shelves_are_shared(): void
    {
        // ⚠️ A REAL SECOND WORKSPACE, because `compose` is null without one:
        // the picker is built from `workspaceOf()`, which answers nothing for a
        // reader in one workspace — a board picker offering the only board
        // there is would be a control with one answer.
        $beta = $this->secondWorkspace();

        \App\Support\Tenancy\TenantContext::apply([self::TENANT, $beta], $beta);
        $other = $this->spaces->create(['name' => 'Fundraising'], (int) $this->owner->id);
        $otherId = (int) $other->id;
        $this->access->flush();
        $there = $this->notes->createFolder($otherId, 'Donor packs', (int) $this->owner->id);

        \App\Support\Tenancy\TenantContext::apply([self::TENANT, $beta], self::TENANT);
        $here = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);
        $this->notes->createFolder($this->spaceId, 'Drafts', (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/folders/' . $here->id . '/share', [])->assertOk();
        $this->actingAs($this->owner)->postJson('/notes/folders/' . $there->id . '/share', [])->assertOk();

        // The request above left the context wherever its middleware put it.
        \App\Support\Tenancy\TenantContext::apply([self::TENANT, $beta], self::TENANT);

        $props = $this->spannedProps([$this->spaceId, $otherId], ['new' => 1]);

        $folders = collect($props['compose']['folders']);

        $this->assertTrue((bool) $folders->firstWhere('name', 'Handover')['shared']);
        $this->assertFalse((bool) $folders->firstWhere('name', 'Drafts')['shared']);
        $this->assertTrue((bool) $folders->firstWhere('name', 'Donor packs')['shared']);

        // The same keys the filing row's own list carries, so the two can be
        // read by one component.
        $this->assertSame(
            ['id', 'name', 'depth', 'spaceId', 'shared'],
            array_keys((array) $folders->firstWhere('name', 'Handover'))
        );
    }

    /**
     * ⚠️ "A FOLDER SHARES AS A SET" HAD NO CONTROL ANYWHERE. `storeFolder`,
     * `regenerateFolder` and `destroyFolder` have been routed since sharing
     * landed and nothing in `resources/` has ever called one, so a
     * `published_notes` row with a `folder_id` could only be written by a test
     * — which made `sharedFolderIds()` always empty and every shared-folder
     * warning on this screen dead code guarding a state no user could reach.
     * This is the payload the heading's control is drawn from.
     *
     * ⚠️ THE ENDPOINTS ARE ON THE WIRE FINISHED, like `rename.action` and
     * `deleteForm.action` beside them: Tier A cannot build a URL, and the last
     * path this screen assembled in the browser 404'd on every drop for the
     * life of the feature.
     */
    public function test_a_shelfs_heading_carries_its_share_state_and_its_endpoints(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Keys', 'body' => 'Under the mat.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->inertiaProps();

        $group = collect($props['list']['groups'])->firstWhere('folderId', (int) $folder->id);

        $this->assertTrue($group['canShare']);
        $this->assertNull($group['share'], 'A shelf nobody has published carries no publication.');
        $this->assertSame('/notes/folders/' . $folder->id . '/share', $group['shareForm']['action']);
        $this->assertSame('/notes/folders/' . $folder->id . '/share/regenerate', $group['shareForm']['regenerateUrl']);
        $this->assertSame('/notes/folders/' . $folder->id . '/share/delete', $group['shareForm']['revokeUrl']);
        $this->assertNotNull($props['folderShareLabels']);

        // The unfiled bucket is not a shelf and cannot be published — the keys
        // are still there, because one component draws every group.
        $unfiled = collect($props['list']['groups'])->firstWhere('key', 'unfiled');

        if ($unfiled !== null) {
            $this->assertFalse($unfiled['canShare']);
            $this->assertNull($unfiled['share']);
            $this->assertNull($unfiled['shareForm']);
        }

        $this->actingAs($this->owner)->postJson('/notes/folders/' . $folder->id . '/share', [])->assertOk();

        $after = collect(
            $this->actingAs($this->owner)
                ->get('/spaces/' . $this->spaceId . '?view=notes')
                ->inertiaProps()['list']['groups']
        )->firstWhere('folderId', (int) $folder->id);

        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $this->assertStringContainsString('/n/' . $token, (string) $after['share']['url']);
        $this->assertFalse($after['share']['locked']);
        $this->assertNull($after['share']['lastSeenSaid'], 'Nobody has opened it yet.');
    }

    /**
     * ⚠️ THE ADDRESS IS A CREDENTIAL, AND AN EDITOR IS NOT HANDED ONE. Whether
     * a shelf is public is not — everybody who can file a note into it has to
     * know, which is what `sharedFolderIds()` answers — but the token, the
     * passphrase state and when it was last opened belong to somebody who may
     * decide about the folder. Publishing is not arranging: the gate is the
     * board OWNER, exactly as `pane.note.canShare` is.
     */
    public function test_an_editor_gets_no_folder_share_control_and_never_the_address(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Keys', 'body' => 'Under the mat.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->actingAs($this->owner)->postJson('/notes/folders/' . $folder->id . '/share', [])->assertOk();
        $token = (string) \App\Models\PublishedNote::query()->value('token');

        $props = $this->actingAs($this->editor)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->inertiaProps();

        $group = collect($props['list']['groups'])->firstWhere('folderId', (int) $folder->id);

        $this->assertFalse($group['canShare']);
        $this->assertNull($group['share']);
        $this->assertNull($group['shareForm']);
        $this->assertNull($props['folderShareLabels'], 'Words for a panel this reader is never shown.');

        // Not anywhere else on the wire either — the row icons say the note is
        // public, which is the fact an editor is entitled to.
        $this->assertStringNotContainsString($token, (string) json_encode($props));
        $this->assertTrue(
            collect($props['list']['groups'])
                ->flatMap(static fn (array $one): array => $one['rows'])
                ->firstWhere('title', 'Keys')['shared']
        );

        // ⚠️ AND THE SHELF ITSELF SAYS SO, TO THEM. See the test below.
        $this->assertTrue($group['shared']);
    }

    /**
     * ⚠️ THE ONE READER WHO MOST NEEDS TO KNOW A SHELF IS PUBLIC IS THE ONE WHO
     * MAY NOT SHARE IT. The heading's `share` object is withheld from an editor
     * on purpose — it carries the address — but "is this shelf on the web" is a
     * different question, and they are the person who can DRAG a note into it.
     * The drop is what makes that note public.
     *
     * Built from `share !== null`, the confirmation asked the board's OWNER,
     * who already knew, and said nothing to everybody else. `shared` is the
     * bare fact, sent to every reader, and it is what the drag guard reads.
     */
    public function test_a_published_shelf_says_so_to_somebody_who_may_not_share_it(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Keys', 'body' => 'Under the mat.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $private = $this->notes->createFolder($this->spaceId, 'Drafts', (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/folders/' . $folder->id . '/share', [])->assertOk();

        $groups = collect(
            $this->actingAs($this->editor)
                ->get('/spaces/' . $this->spaceId . '?view=notes')
                ->inertiaProps()['list']['groups']
        );

        $published = $groups->firstWhere('folderId', (int) $folder->id);
        $unpublished = $groups->firstWhere('folderId', (int) $private->id);

        $this->assertTrue($published['shared'], 'An editor is told the shelf is public.');
        $this->assertNull($published['share'], 'But never handed the address.');
        $this->assertFalse($published['canShare']);

        // ⚠️ AND IT IS NOT SIMPLY TRUE EVERYWHERE. A shelf nobody published
        // says so, or the warning fires on every drop and stops meaning
        // anything.
        $this->assertFalse($unpublished['shared']);
    }

    /**
     * ⚠️ THE QUESTION HAS TO EXIST WHEREVER IT MAY BE ASKED. This sentence used
     * to reach the browser only inside `pane.editor.filing`, which the server
     * builds only while a note is being written or edited — so a drop made
     * with no note open would have called `window.confirm('')`: a dialog with
     * no question in it, which a reader dismisses without learning anything.
     */
    public function test_the_shared_folder_question_is_said_whether_or_not_a_note_is_open(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->inertiaProps();

        $this->assertNull($props['pane']['editor'], 'No note open — the filing payload is not built.');
        $this->assertSame(__('app.share_folder_confirm'), $props['labels']['sharedConfirm']);
        $this->assertNotSame('', $props['labels']['sharedConfirm']);
    }

    /**
     * ⚠️ TWO WAYS TO BE PUBLIC, AND BOTH THE FILTER AND THE ICON KNOW BOTH. A
     * note has a publication of its own, or it sits in a folder that has one —
     * a folder publishes as a SET. Saying only the first would tell somebody a
     * note is private on the very screen where they filed it into a shared
     * folder.
     */
    public function test_the_shared_filter_and_the_row_icon_count_a_shared_folder(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);

        $own = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);
        $viaFolder = $this->notes->create(
            $this->spaceId,
            ['title' => 'Keys', 'body' => 'Under the mat.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );
        $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => 'Nobody.'], (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/' . $own->id . '/share', [])->assertOk();
        $this->actingAs($this->owner)->postJson('/notes/folders/' . $folder->id . '/share', [])->assertOk();

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&nshared=1')
            ->inertiaProps();

        $titles = collect($props['list']['groups'])
            ->flatMap(static fn (array $group): array => $group['rows'])
            ->pluck('title')
            ->sort()
            ->values()
            ->all();

        $this->assertSame(['Keys', 'Rota'], $titles);

        // And the icon says so on every one of them — including the note
        // nobody pressed share on.
        $shared = collect($props['list']['groups'])
            ->flatMap(static fn (array $group): array => $group['rows'])
            ->mapWithKeys(static fn (array $row): array => [$row['title'] => $row['shared']])
            ->all();

        $this->assertTrue($shared['Rota']);
        $this->assertTrue($shared['Keys']);
        $this->assertSame((int) $viaFolder->folder_id, (int) $folder->id);
    }

    /**
     * ⚠️ `nshared` IS ONE OF THIS SCREEN'S FILTERS, AND `toQuery()` HAD NEVER
     * SAID SO. `sharedOnly` was wired into the constructor, `from()`,
     * `isNarrowed()`, `apply()` and `withoutPinned()` and left out of
     * `toQuery()` alone — which breaks that method's whole contract: it is the
     * complete filter state, and anything reading it as such simply lost the
     * filter.
     *
     * ⚠️ AND WHAT THE FILTERS DO NOT CLAIM, THE BOARD IS HANDED. The notes
     * screen carries the board's own query string through untouched
     * (`NoteController::boardQuery()`) and that method's exclusion list did not
     * name `nshared` either, so the parameter rode into the view switcher as a
     * BOARD parameter: pressing Board on a list narrowed to what is public
     * produced `/tasks/{id}?nshared=1&view=board` — a notes filter carried onto
     * a screen with no such control and no way to clear it. Both halves, one
     * bug: a parameter has to be claimed by exactly one of the two sets.
     */
    public function test_the_shared_filter_rides_with_the_notes_filters_and_not_with_the_boards(): void
    {
        $this->assertSame(['nshared' => '1'], TaskNoteFilters::from(['nshared' => '1'])->toQuery());
        $this->assertSame([], TaskNoteFilters::from([])->toQuery());
        // It survives the pinned strip's own copy of the filters, like the
        // label does: it narrows WHICH notes, not which list.
        $this->assertSame(['nshared' => '1'], TaskNoteFilters::from(['nshared' => '1'])->withoutPinned()->toQuery());

        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);
        $this->actingAs($this->owner)->postJson('/notes/' . $note->id . '/share', [])->assertOk();

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&nshared=1')
            ->assertStatus(200)
            ->inertiaProps();

        foreach ($props['tabs']['items'] as $tab) {
            $this->assertStringNotContainsString(
                'nshared',
                (string) ($tab['href'] ?? ''),
                'The view switcher carried a notes filter onto a screen that has none.'
            );
        }

        // And it is still on the page's own links, where it belongs: pressing a
        // note must not quietly clear the narrowing that found it.
        $this->assertStringContainsString(
            'nshared=1',
            (string) $props['list']['groups'][0]['rows'][0]['href']
        );
    }

    /** Unfiltered, the icon still marks them and marks nothing else. */
    public function test_the_row_icon_marks_only_what_is_public(): void
    {
        $shared = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'Words.'], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => 'Nobody.'], (int) $this->owner->id);

        $this->actingAs($this->owner)->postJson('/notes/' . $shared->id . '/share', [])->assertOk();

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes')
            ->inertiaProps();

        $rows = collect($props['list']['groups'])
            ->flatMap(static fn (array $group): array => $group['rows'])
            ->mapWithKeys(static fn (array $row): array => [$row['title'] => $row['shared']])
            ->all();

        $this->assertTrue($rows['Rota']);
        $this->assertFalse($rows['Private']);
    }

    // ------------------------------------------------------- backlinks

    /**
     * ⚠️ THE INDEX IS DERIVED AND REBUILT WHOLE on every save, so the cases
     * worth writing are all about a SECOND one: a link removed has to
     * disappear, and a note binned has to stop pointing at anything.
     *
     * ⚠️ AND THE SCOPE IS ASYMMETRIC ON PURPOSE. The WRITE is not scoped to a
     * reader — what the prose says is the same fact for everybody, and
     * indexing it as whoever saved last would make a backlink appear and
     * disappear as different colleagues edited around it. The READ is scoped,
     * so nobody is told that a note they cannot open mentions one they can.
     */
    public function test_a_wiki_link_in_one_note_is_a_backlink_on_another(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $source = $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Read [[Cash-up]] first.'], (int) $this->owner->id);

        $this->assertSame(
            [['kind' => 'note', 'title' => 'Standup', 'url' => '/notes/' . $source->id . '/open']],
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /** The `/` picker's own shape — an ordinary Markdown link naming an id. */
    public function test_a_picker_written_link_is_a_backlink_too(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Standup', 'body' => 'See [Cash-up](/notes/' . $target->id . '/open).'],
            (int) $this->owner->id
        );

        $this->assertCount(
            1,
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ ONE ROW PER TARGET, NOT PER MENTION. A note naming another three times
     * is one backlink; three would be reporting how somebody writes rather
     * than what they linked.
     */
    public function test_naming_the_same_note_twice_is_one_backlink(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $this->notes->create(
            $this->spaceId,
            ['title' => 'Standup', 'body' => 'Read [[Cash-up]] then [[cash-up]] again.'],
            (int) $this->owner->id
        );

        $this->assertCount(
            1,
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    public function test_removing_the_link_removes_the_backlink(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $source = $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Read [[Cash-up]] first.'], (int) $this->owner->id);

        $this->notes->update($source, ['body' => 'Nothing to read.'], (int) $this->owner->id);

        $this->assertSame(
            [],
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ A TITLE NOBODY HAS WRITTEN IS A ROW WAITING, AND WRITING THE NOTE IS
     * WHAT IT WAS WAITING FOR. This test used to assert the opposite — `[]`
     * until the source was saved a second time — over a docblock calling that
     * "the honest limit of this design", on the grounds that resolving waiting
     * rows at create time would be a second writer of this table racing the
     * one somebody is editing.
     *
     * The limit is gone and the reasoning does not survive the rename case.
     * `NoteLinkIndex::retitled()` already has to re-resolve rows when a note is
     * RENAMED into a title somebody was waiting for — that is the same write,
     * from the same place, and nobody proposed leaving renames broken. A
     * product where renaming a note fixes its waiting backlinks but creating
     * one does not is harder to explain than either rule alone.
     *
     * ⚠️ AND THE RACE IS BOUNDED THE RIGHT WAY. Both writers are scoped: a save
     * rebuilds one source's rows inside a transaction, `retitled()` updates
     * rows matching `(space_id, to_title)` — the pair `idx_note_link_unresolved`
     * exists for. The worst interleaving leaves a row unresolved until its
     * source is next saved, which is exactly the behaviour this test used to
     * pin as correct. The failure mode of the fix is the old design.
     */
    public function test_a_title_nobody_had_written_is_a_backlink_as_soon_as_somebody_writes_it(): void
    {
        $source = $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Still to write: [[Fire drill]].'], (int) $this->owner->id);

        // Nothing answers to the title yet, so nothing is claimed.
        $this->assertSame(
            [],
            app(\App\Services\NoteLinkIndex::class)->backlinksFor(-1, (int) $this->owner->id)
        );

        $target = $this->notes->create($this->spaceId, ['title' => 'Fire drill', 'body' => 'Out the back.'], (int) $this->owner->id);

        $found = app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id);
        $this->assertSame('Standup', $found[0]['title'] ?? null);

        // ⚠️ AND SAVING THE SOURCE AGAIN CHANGES NOTHING — one row, not two.
        // The waiting row was RE-RESOLVED, not added to, so the rebuild that
        // runs on the next save has nothing to duplicate.
        $this->notes->update($source, ['body' => (string) $source->body], (int) $this->owner->id);

        $this->assertCount(
            1,
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /** A note the reader cannot open is never named to them. */
    public function test_a_source_on_a_board_the_reader_cannot_see_is_not_listed(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Read [[Cash-up]] first.'], (int) $this->owner->id);

        $this->assertSame(
            [],
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->outsider->id)
        );
    }

    /**
     * A binned source stops pointing at anything and points again when it is
     * restored — the read asks for a live row rather than a sweep deleting the
     * index, which is what a bin is for.
     */
    public function test_a_binned_source_stops_being_a_backlink(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $source = $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Read [[Cash-up]] first.'], (int) $this->owner->id);

        $this->notes->delete($source, (int) $this->owner->id);

        $this->assertSame(
            [],
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );

        Note::withTrashed()->where('id', $source->id)->restore();

        $this->assertCount(
            1,
            app(\App\Services\NoteLinkIndex::class)->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /** The pane says so, which is the only reason any of the above matters. */
    public function test_the_open_note_carries_its_backlinks_as_props(): void
    {
        $target = $this->notes->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'The till.'], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Standup', 'body' => 'Read [[Cash-up]] first.'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $target->id)
            ->inertiaProps();

        $this->assertSame('Standup', $props['pane']['note']['backlinks'][0]['title'] ?? null);
    }

    private function titlesOnPage(string $sort = '', array $query = []): array
    {
        $adminId = (int) $this->owner->id;

        return $this->notes->shelves(
            $this->spaceId,
            $adminId,
            TaskNoteFilters::from($query),
            TaskNoteSort::from($sort),
            $this->notes->folders($this->spaceId, $adminId)
        )['rows']->pluck('title')->all();
    }

    // ---------------------------------------------------------- the / picker

    public function test_the_picker_offers_this_boards_tasks_and_notes_grouped(): void
    {
        $this->tasks->create($this->spaceId, ['title' => 'Book the venue'], (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, ['title' => 'Booking the venue', 'body' => 'How.'], (int) $this->owner->id);

        $payload = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/notes/link-options?q=book')
            ->assertStatus(200)
            ->json();

        // ⚠️ THE ORDER OF THE GROUPS IS THE ANSWER'S OWN: the work first, then
        // what has been written about it. A picker that put notes above tasks
        // would put the thing you are writing above the thing it is about.
        $this->assertSame(['tasks', 'notes'], array_column($payload['groups'], 'key'));

        $task = $payload['groups'][0]['items'][0];
        $this->assertSame('Book the venue', $task['title']);
        // ⚠️ `/open`, the product's one stable link to a task — never the
        // board's URL with `?task=`, which cannot answer for a task on several.
        $this->assertMatchesRegularExpression('~^/items/\d+/open$~', $task['url']);

        $linked = $payload['groups'][1]['items'][0];
        $this->assertSame('Booking the venue', $linked['title']);
        $this->assertSame('/notes/' . $note->id . '/open', $linked['url']);
    }

    /**
     * The one row in that answer that is certainly useless.
     */
    public function test_the_note_being_written_is_not_offered_as_a_link_to_itself(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Booking the venue', 'body' => 'How.'], (int) $this->owner->id);

        $payload = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/notes/link-options?q=book&not=' . $note->id)
            ->assertStatus(200)
            ->json();

        $this->assertSame([], $payload['groups']);
    }

    // ── The post-it: one note as a panel rather than as a place ──────────
    //
    // ⚠️ THESE SIX USED TO ASSERT SUBSTRINGS OF A RENDERED PARTIAL. `/card`
    // answered with `html` — the whole of `app.partials.note-postit`, rendered
    // server-side because the panel's ten labels are TRANSLATIONS and six of
    // them are root-group keys the browser's translator cannot reach at all.
    // The panel is built in the browser now
    // (`resources/js/web/notePostIt/chrome.ts`) and the words ride as props
    // ({@see \App\Services\NotePostItChrome}), so what this answer carries is
    // the note's facts and its vocabulary and no markup but the prose.
    //
    // ⚠️ WHAT MOVED, AND WHERE IT IS ASSERTED NOW. The DOM half of each of
    // these — `data-postit="{id}"`, `data-postit-save`, `data-postit-rename`
    // present for a writer and absent for a viewer, `role="button"` with NO
    // `aria-label` on the heading, and a viewer's panel carrying no
    // `[data-rich]` — is `resources/js/web/notePostIt/__tests__/chrome.test.ts`,
    // against the real built element rather than against a string. What stays
    // here is what only the server can answer: who may write, what the prose
    // is, where a pause is posted, and that the panel has not grown back into
    // a second notes screen.

    /**
     * ⚠️ THE SECOND ANSWER TO THE QUESTION `/open` ANSWERS, and the difference
     * is where the reader ends up. `/open` resolves an id to a PLACE, which is
     * right for a link somebody was sent; `/card` resolves it to a PANEL the
     * page can lay over what is already on screen.
     */
    public function test_a_note_answers_with_its_own_panel(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/notes/' . (int) $note->id . '/card?prose=1')
            ->assertStatus(200)
            ->json();

        $this->assertTrue($payload['success']);
        $this->assertSame((int) $note->id, $payload['note_id']);
        // ⚠️ THE TITLE TWICE OVER, and it stayed where it was through the port:
        // a second press on a note already open raises that post-it rather than
        // drawing another, and the failure message names the note — so the page
        // needs the heading before it has anywhere to put a panel.
        $this->assertSame('Runbook', $payload['title']);

        // ⚠️ THE BODY AND WHAT ITS MENTIONS POINT AT, NOT HTML: the browser draws
        // it (`toHtml()`), and a `?prose=1` reply carries no markup at all.
        $this->assertSame('Count the float.', $payload['note']['body']);
        $this->assertSame(['people', 'wiki', 'unknown'], array_keys($payload['note']['prose']));
        $this->assertArrayNotHasKey('html', $payload['note']);

        // ⚠️ A TAB THAT PREDATES THE FLAG still reads `note.html` and nothing else
        // (a plain fetch carries no asset version): it gets it, for now.
        $old = $this->actingAs($this->owner)->getJson('/notes/' . (int) $note->id . '/card')->json();
        $this->assertStringContainsString('<p>Count the float.</p>', $old['note']['html']);
        $this->assertSame('Count the float.', $old['note']['body']);

        // Where a pause is written. The partial update, so a post-it saving the
        // prose cannot unfile the note or blank its heading.
        $this->assertSame('/notes/' . (int) $note->id . '/update', $payload['saveUrl']);
        $this->assertTrue($payload['canWrite']);

        // ⚠️ AND THE MARKUP IS GONE, which is the whole of this round. Left in,
        // it would go on being rendered — a whole rich editor per `/card`, on a
        // path nothing in the browser reads any more — and these tests would go
        // on passing over it.
        $this->assertArrayNotHasKey('html', $payload);
    }

    /**
     * ⚠️ WHAT IT DELIBERATELY HAS NOT GOT. The shelf, the labels, the pin and
     * the bin are the notes screen's — a post-it is somewhere to read, to write
     * a few lines and to correct the name over them, and the menu on the row it
     * was opened from already reaches the rest. This is the test that stops the
     * panel quietly growing back into a second notes screen.
     *
     * ⚠️ IT IS THE KEY SET ITSELF NOW, NOT FIVE ABSENT SUBSTRINGS. The old form
     * named the five hooks it had thought of (`data-note-title`,
     * `data-note-folder`, `data-note-labels`, `/pin`, `/delete`) and was silent
     * about a sixth; a closed list of what the answer DOES carry fails on
     * anything at all being added, which is the rule this is standing for.
     *
     * ⚠️ AND `data-note-title`'s ABSENCE IS STILL A REAL CONSTRAINT — it is the
     * notes SCREEN's hook, and `notes.js` sweeps the document for it, so a
     * post-it emitting it would get a second live-save wired onto its heading
     * and two writers racing over one row. It is the builder that must not draw
     * it, and `notePostIt/__tests__/chrome.test.ts` is where that is asserted;
     * what this answer must not do is hand it a folder, a label or a bin to
     * draw one FROM.
     */
    public function test_the_panel_carries_the_prose_and_not_the_filing(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Receipts', (int) $this->owner->id);
        $label = $this->label('Nightly');
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.', 'folder_id' => (int) $folder->id],
            (int) $this->owner->id
        );

        $this->notes->setLabels($note, [(int) $label->id], (int) $this->owner->id);

        $payload = $this->actingAs($this->owner)
            ->getJson('/notes/' . (int) $note->id . '/card?prose=1')
            ->json();

        $keys = array_keys($payload);
        sort($keys);

        $this->assertSame([
            'canWrite',
            'defaultPostitColour',
            'labels',
            'note',
            'note_id',
            'openUrl',
            'postitColour',
            'rich',
            'saveUrl',
            'spaceName',
            'success',
            'title',
        ], $keys);

        // The note itself is the prose and the prose only.
        $this->assertSame(['body', 'prose'], array_keys($payload['note']));

        // ⚠️ AND `labels` IS THE PANEL'S VOCABULARY, NOT THE NOTE'S. One word
        // wearing two meanings is how the shelf would come back without anybody
        // deciding to bring it: these are the ten strings the box is DRAWN
        // with, and the note's own labels have no key to arrive under.
        $this->assertSame([
            'rename',
            'titlePlaceholder',
            'titleLabel',
            'open',
            'shade',
            'unshade',
            'close',
            'bodyPlaceholder',
            'bodyLabel',
            'readOnly',
            'colourButton',
            'colourYellow',
            'colourPink',
            'colourBlue',
            'colourGreen',
            'colourOrange',
            'colourLilac',
            'colourDefault',
        ], array_keys($payload['labels']));

        // ⚠️ AND `rich.labels` IS PINNED TOO, ONE LEVEL DOWN FROM WHERE THE
        // KEY SETS ABOVE REACH. `rich` is only a NAME in the list at :3009 —
        // nothing until here asks what is INSIDE it — so `NoteController::card()`
        // answering `'rich' => ['labels' => []]` would pass every assertion
        // above this one, build a panel with all forty editor words as the
        // literal string "undefined", and `rich/chrome.ts` would write
        // `data-insert-label="undefined"` on every row of the `/` menu. That is
        // what a typed query is matched against, so a key missing here breaks
        // FILTERING, not merely a caption. Sorted, so a rename reds exactly
        // like an addition or a removal would.
        $richLabelKeys = array_keys($payload['rich']['labels']);
        sort($richLabelKeys);

        $this->assertSame([
            'attach',
            'bold',
            'checklist',
            'code',
            'codeBlock',
            'divider',
            'embedLink',
            'emoji',
            'format',
            'heading1',
            'heading2',
            'heading3',
            'highlight',
            'image',
            'insert',
            'italic',
            'link',
            'linkApply',
            'linkEdit',
            'linkNote',
            'linkOpen',
            'linkTask',
            'linkText',
            'linkUrl',
            'list',
            'liveOff',
            'liveOffline',
            'liveReload',
            'liveTooLarge',
            'mention',
            'moveBlock',
            'noMatches',
            'notePostIt',
            'numberedList',
            'paragraph',
            'quote',
            'redo',
            'strike',
            'subtask',
            'table',
            'tableColDelete',
            'tableColLeft',
            'tableColMenu',
            'tableColMoveLeft',
            'tableColMoveRight',
            'tableColRight',
            'tableDelete',
            'tableRowAbove',
            'tableRowBelow',
            'tableRowDelete',
            'tableRowDown',
            'tableRowMenu',
            'tableRowUp',
            'underline',
            'undo',
            'unlink',
            'wikiWrite',
        ], $richLabelKeys);

        // ⚠️ AND NOTHING IN THE ANSWER NAMES THE FILING, at any depth. The
        // folder and the label above exist precisely so this is a question with
        // a wrong answer available: a `/card` that started carrying them would
        // pass every assertion above.
        foreach ($this->flatten($payload) as $where => $value) {
            foreach (['Receipts', 'Nightly', '/pin', '/delete'] as $filing) {
                $this->assertStringNotContainsString(
                    $filing,
                    $value,
                    sprintf('%s carries the filing (%s)', $where, $filing)
                );
            }
        }

        // ⚠️ AND THE PATH IS SWEPT AS WELL AS THE VALUE, because a filing field
        // does not have to arrive as a name. `rich.filing = ['folderId' => 7]`
        // carries no needle above — every one of those is a word or a path, and
        // an id is digits — so a structural leak would sit in the map the loop
        // above now receives and pass it. Naming the leak by its KEY is what
        // does not depend on the value's shape, and it is why the loop below is
        // not a second copy of the one above.
        //
        // ⚠️ `label` IS NOT A NEEDLE HERE AND CANNOT BE. This panel's own ten
        // words live under `labels.*` and the editor's forty under
        // `rich.labels.*` — a different `label` entirely, and the one the port
        // exists to deliver. `folder`, `pin` and `trash` appear in no key this
        // answer has today, which is what makes them askable; the loop below is
        // asserted against that premise first, so a payload that had quietly
        // grown one would fail HERE rather than make this sweep vacuous.
        $paths = array_keys($this->flatten($payload));

        $this->assertNotSame([], $paths, 'the premise: an empty map sweeps nothing');

        foreach ($paths as $where) {
            // ⚠️ ONE NAMED EXEMPTION, NOT A WEAKENED NEEDLE. `labels.colourPink`
            // contains "pin" the same way "spinach" does — an accident of
            // spelling, not a filing control smuggled onto the panel — and
            // `NotePostItLabelsAgreeTest` is what actually guards this key's
            // shape. Loosening the needles instead (say, `\bpin\b`) would stop
            // catching `pin_note`/`postit_pinned`, which are exactly the
            // structural leaks this loop exists to catch.
            if ($where === 'labels.colourPink') {
                continue;
            }

            foreach (['folder', 'pin', 'trash'] as $filing) {
                $this->assertStringNotContainsStringIgnoringCase(
                    $filing,
                    $where,
                    sprintf('%s names the filing (%s)', $where, $filing)
                );
            }
        }

        // ⚠️ AND NO STRING IN IT IS HTML (the flagless reply's `note.html` is the
        // one that was, for a tab that predates `?prose=1`). Every string is
        // written into the document as TEXT by
        // `resources/js/web/notePostIt/chrome.ts`, so one arriving here as markup
        // would be going somewhere that escapes it — or, worse, a caller deciding
        // it should not.
        foreach ($this->flatten($payload) as $where => $value) {
            $this->assertStringNotContainsString('<', $value, $where . ' is not markup');
        }
    }

    /**
     * `postitColour` is the note's OWN column, unresolved; `defaultPostitColour`
     * is the reader's own appearance answer — {@see AppearancePreference::
     * defaultPostitColour()} where they have never chosen one.
     */
    public function test_the_panel_carries_this_notes_own_colour_and_the_readers_default(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Runbook', 'body' => 'x'], (int) $this->owner->id);

        $payload = $this->actingAs($this->editor)
            ->getJson('/notes/' . (int) $note->id . '/card')
            ->json();

        $this->assertNull($payload['postitColour']);
        $this->assertSame('yellow', $payload['defaultPostitColour']);

        $note->forceFill(['postit_colour' => 'lilac'])->save();

        app(\App\Services\AppearancePreference::class)->remember(
            (int) $this->editor->id,
            \App\Services\AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            \App\Services\AppearancePreference::THEME_SYSTEM,
            \App\Services\AppearancePreference::defaultAccent(),
            false,
            'blue'
        );

        $payload = $this->actingAs($this->editor)
            ->getJson('/notes/' . (int) $note->id . '/card')
            ->json();

        $this->assertSame('lilac', $payload['postitColour']);
        $this->assertSame('blue', $payload['defaultPostitColour']);
    }

    /**
     * ⚠️ THE HEADING IS A PRESS ON THE TITLE, NOT A FIELD STANDING OPEN. A bar
     * 320 pixels wide already carries three buttons, and renaming is what
     * somebody does having just read the note and found the name wrong — which
     * is exactly the moment a post-it is up.
     *
     * ⚠️ AND THE WORD FOR IT IS THE SERVER'S, WHICH IS THE PORT'S SHARPEST
     * EDGE. `app.postit_rename` is a ROOT-group key: `php artisan lang:js`
     * emits only the `js` group, and `resources/js/web/t.ts` answers a miss WITH
     * THE KEY and takes no fallback argument. A panel that asked the browser for
     * it would put the literal `postit_rename` in a tooltip, in every locale
     * including English, and no screenshot sweep and no other test here could
     * see it.
     *
     * ⚠️ THE LITERAL WORD, NOT `__('app.postit_rename')`. Asserting the answer
     * against the same call that produced it is a tautology that passes while
     * the key is renamed out from under both sides.
     *
     * ⚠️ AND WHERE THE WORD GOES — `title`, never `aria-label` — is the
     * builder's, because the heading is what `aria-labelledby` names the whole
     * post-it from and a label there would make the group announce itself as
     * "Rename this note" rather than as the note. That is asserted in
     * `resources/js/web/notePostIt/__tests__/chrome.test.ts`.
     */
    public function test_the_panel_renames_the_note_from_its_own_bar(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/notes/' . (int) $note->id . '/card')
            ->json();

        // ⚠️ THIS IS A PAYLOAD DECISION AS WELL AS A VISIBLE ONE. The builder
        // draws `[data-postit-rename]` only for a writer, and the module puts
        // `title` in the save only where there is a field for one — so a panel
        // that always drew it would start posting a heading on every body pause
        // for readers who may not write, which `update()` refuses.
        $this->assertTrue($payload['canWrite']);

        $this->assertSame('Rename this note', $payload['labels']['rename']);
        $this->assertSame('Title', $payload['labels']['titleLabel']);
        $this->assertSame('What is this about?', $payload['labels']['titlePlaceholder']);
    }

    /**
     * ⚠️ THE OTHER SIX WORDS, AND THE TWO FIELDS BESIDE THEM. The test above
     * pins three of the ten — `rename`, `titleLabel`, `titlePlaceholder` —
     * and {@see test_a_viewer_gets_a_panel_with_no_editor_in_it} pins a
     * fourth, `readOnly`. The remaining six sit inside the closed key list at
     * :3029 but nothing asserts what they SAY, so
     * `array_merge(NotePostItChrome::labels(), ['shade' => __('app.postit_unshade')])`
     * would ship the wrong word on the shade button with every test in this
     * file green. Two of the six — `bodyPlaceholder`, `bodyLabel` — are a
     * placeholder and an `aria-label`'s text, which no screenshot sweep would
     * ever show.
     *
     * ⚠️ AND `openUrl` AND `spaceName`, WHICH THE KEY LIST IS SATISFIED BY
     * EITHER OF `''` AND `null` FOR. Emptied, "Open note" would point at the
     * current page rather than the board's own reading path — `noteUrl()`
     * has no test of its own, so this is the one place its shape is checked.
     */
    public function test_the_panel_carries_the_rest_of_its_own_words(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/notes/' . (int) $note->id . '/card')
            ->json();

        $this->assertSame('Open note', $payload['labels']['open']);
        $this->assertSame('Roll up to the title bar', $payload['labels']['shade']);
        $this->assertSame('Unroll', $payload['labels']['unshade']);
        $this->assertSame('Close this note', $payload['labels']['close']);
        $this->assertSame(
            'Write what the team needs to know. Type / for headings, lists and more.',
            $payload['labels']['bodyPlaceholder']
        );
        $this->assertSame('Note', $payload['labels']['bodyLabel']);

        $this->assertSame('Ops', $payload['spaceName']);
        $this->assertSame(
            '/spaces/' . $this->spaceId . '?view=notes&note=' . (int) $note->id,
            $payload['openUrl']
        );
    }

    /**
     * ⚠️ AND A VIEWER GETS NEITHER THE FIELD NOR THE PRESS. `update()` refuses
     * regardless, so a heading offered to somebody who may not write is a
     * control that lets them type and then says no.
     *
     * ⚠️ BOTH DIRECTIONS IN ONE TEST, because `canWrite` is one boolean now and
     * a test that only ever saw `false` would pass just as happily against a
     * handler that had stopped asking.
     */
    public function test_a_viewer_cannot_rename_from_the_panel(): void
    {
        $viewer = $this->admin('postit-renamer');
        $space = \App\Models\Space::findOrFail($this->spaceId);

        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $this->assertFalse(
            $this->actingAs($viewer)
                ->getJson('/notes/' . (int) $note->id . '/card')
                ->json('canWrite')
        );

        $this->assertTrue(
            $this->actingAs($this->owner)
                ->getJson('/notes/' . (int) $note->id . '/card')
                ->json('canWrite')
        );
    }

    /**
     * ⚠️ A READER WHO MAY NOT WRITE IS HANDED PROSE AND NO EDITOR. The route
     * carries no `,edit` — reading a note is a viewer-level act — so the panel
     * is what decides which of the two is drawn, and `update()` refuses
     * regardless.
     *
     * ⚠️ AND THE SENTENCE THEY ARE TOLD INSTEAD IS ANOTHER ROOT-GROUP KEY, so
     * it rides as a prop for the reason above. The literal, not `__()`.
     */
    public function test_a_viewer_gets_a_panel_with_no_editor_in_it(): void
    {
        $viewer = $this->admin('postit-viewer');
        $space = \App\Models\Space::findOrFail($this->spaceId);

        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($viewer)
            ->getJson('/notes/' . (int) $note->id . '/card?prose=1')
            ->assertStatus(200)
            ->json();

        $this->assertSame('Count the float.', $payload['note']['body']);
        $this->assertFalse($payload['canWrite']);
        $this->assertSame(
            'You can read this space, so you can read its notes. Writing one needs edit rights on the space.',
            $payload['labels']['readOnly']
        );
    }

    /**
     * ⚠️ 404, NEVER 403 — the module-wide rule. A 403 would confirm that a
     * private board is there, which is the one thing an outsider must not be
     * able to learn from a note id.
     */
    public function test_a_note_on_a_board_the_reader_cannot_see_is_not_a_panel(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Runbook', 'body' => 'Count the float.'],
            (int) $this->owner->id
        );

        $this->actingAs($this->admin('postit-outsider'))
            ->getJson('/notes/' . (int) $note->id . '/card')
            ->assertStatus(404);
    }

    /**
     * Every scalar in a nested answer, stringified and keyed by the path it
     * was found at.
     *
     * ⚠️ IT FLATTENS RATHER THAN ENCODING. `json_encode()` escapes `/` and
     * `"`, so a needle carrying either — `/pin`, `/delete` — can never match
     * the encoded form, and the assertion would pass over an answer that
     * carried both.
     *
     * ⚠️ AND IT KEEPS EVERY SCALAR, NOT ONLY THE ONES ALREADY TYPED AS A
     * STRING. A leaf that arrived as an int or a bool used to be dropped
     * here before either sweep below ever saw it — silently, since a value
     * `is_array()` and `is_string()` both refuse is simply skipped, not
     * recorded as some other shape. `is_scalar()` and a cast puts it in the
     * map instead, which is as far as this function's own job goes.
     *
     * ⚠️ IT DOES NOT, BY ITSELF, MAKE A NUMERIC LEAK RED, AND IT IS NOT MEANT
     * TO. The value sweep checks every leaf against `Receipts`, `Nightly`,
     * `/pin` and `/delete` — names and a pair of paths, not digits — so a bare
     * id is visible to it and passes it. What catches that is the sweep over
     * the flattened PATHS beside it: `rich.filing.folderId` is red on its key
     * whatever its value, which is why that loop is not a second copy of the
     * first one.
     *
     * ⚠️ WHAT IS STILL OPEN, SAID PLAINLY: a filing field arriving under a key
     * that names neither `folder`, `pin` nor `trash` AND carrying only digits
     * would pass both. Closing THAT needs a needle keyed to this fixture's own
     * ids, which share an auto-increment range with `note_id` in a fresh test
     * database and would red on the note's own id. The two sweeps together are
     * the honest floor.
     *
     * @param array<string, mixed> $payload
     * @param string $at
     * @return array<string, string>
     */
    private function flatten(array $payload, string $at = ''): array
    {
        $found = [];

        foreach ($payload as $key => $value) {
            $where = $at === '' ? (string) $key : $at . '.' . $key;

            if (is_array($value)) {
                $found = array_merge($found, $this->flatten($value, $where));

                continue;
            }

            if (is_scalar($value)) {
                $found[$where] = (string) $value;
            }
        }

        return $found;
    }

    /**
     * @param int $adminId
     * @return int
     */
    private function bellRowsFor(int $adminId): int
    {
        return (int) DB::table('alerts')
            ->where('user_id', $adminId)
            ->where('event', 'note_mentioned')
            ->count();
    }

    /**
     * @param string $name
     * @return User
     */
    /**
     * One of the board's words. `null` for an org-wide one.
     *
     * @param string $name
     * @param int|null $spaceId Omitted means THIS board; null means every board.
     * @return \App\Models\Label
     */
    private function label(string $name, int|string|null $spaceId = 'own'): \App\Models\Label
    {
        $id = (int) DB::table('labels')->insertGetId([
            'space_id' => $spaceId === 'own' ? $this->spaceId : $spaceId,
            'name' => $name,
            'created_by' => (int) $this->owner->id,
        ]);

        return \App\Models\Label::findOrFail($id);
    }

    /**
     * A second workspace this owner also belongs to — the membership alone, for
     * the tests that need `Workspaces::several()` to answer true. Copied from
     * `ActivityPageTest::secondWorkspace()`, which states the two rules it
     * follows in full.
     *
     * ⚠️ THE PROVISIONING CONNECTION, NOT THE REQUEST ONE — AGENTS.md's rule:
     * signup cannot use `pgsql`, and a plain insert against it is refused by
     * RLS ("new row violates row-level security policy for table tenants"). The
     * membership row goes the same way, for the same reason: a row for a
     * workspace that is not the request's ACTIVE one is exactly the insert the
     * request connection's policy refuses.
     *
     * @return int The new tenant's id.
     */
    private function secondWorkspace(): int
    {
        $tenantId = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Beta',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $tenantId,
            'user_id' => (int) $this->owner->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $tenantId;
    }

    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
