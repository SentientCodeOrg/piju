<?php

/**
 * Note Controller
 *
 * One board's notes: what the team knows, as opposed to what it has to do.
 *
 * ⚠️ IT IS A VIEW OF A BOARD AND IT LIVES AT THE BOARD'S URL, routed here from
 * {@see SpaceController::show()} on `?view=notes` exactly as Files and the bin
 * are. The switcher that reaches it is the board's, and a reader who copies the
 * link hands somebody the board they were looking at — with the note they were
 * reading, because `?note=` rides along.
 *
 * ⚠️ NOT ONE OF `ViewPreference::VIEWS`, for the reason Files is not: the four
 * views are how you like to look at this WORK and are remembered, and landing
 * on the board's filing cabinet a week later because you once went looking for
 * the rota would hide the board behind an errand.
 *
 * ⚠️ EVERY WRITE HERE ANSWERS BOTH LANGUAGES, DECIDED BY THE CALLER —
 * `$request->expectsJson() || $request->ajax()` — because the screen is
 * React now (work surfaces page 7) and every write from it goes through
 * `resources/js/web/write.ts`, which reads `{success, error}` back rather than
 * a redirect. {@see store()}, {@see update()}, {@see destroy()}, {@see pin()},
 * {@see storeFolder()}, {@see renameFolder()} and {@see destroyFolder()} all
 * make this split; the redirect branch on each survives for an out-of-band
 * caller (a bookmarked form action, a client with no JavaScript) rather than
 * because the UI still posts one. {@see update()} is the one endpoint that
 * takes only the fields it was SENT rather than the full validated set: a
 * note is edited WHERE IT IS READ and saves itself on every pause, so an
 * autosave carrying just `body` must not silently unfile the note.
 *
 * The other JSON route here is the `/` picker, which is a lookup and not a
 * write.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Support\LikeSearch;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Middleware\RemembersWorkspaceLens;
use App\Http\Requests\NoteFolderRequest;
use App\Http\Requests\NoteLabelsRequest;
use App\Http\Requests\NoteRequest;
use App\Contracts\HostClock;
use App\Models\Task;
use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Collab\CollabDocs;
use App\Services\DataExport;
use App\Services\Markdown\ProseContext;
use App\Services\NotePostItChrome;
use App\Services\NotesScreen;
use App\Services\NoteWikiLinks;
use App\Services\RichEditorChrome;
use App\Services\AssigneeHasNoAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskMarkdown;
use App\Services\TaskNoteFilters;
use App\Services\TaskNoteService;
use App\Services\TaskNoteSort;
use App\Services\TaskRuleViolation;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use App\Support\SpacePath;

class NoteController extends Controller
{
    use RendersAppScreen;
    use ResolvesTaskAccess;
    use NarrowsToWorkspace;

    /** How many tasks the `/` picker offers at once. */
    private const PICKER_LIMIT = 8;

    /**
     * @param TaskNoteService $notes
     */
    public function __construct(private readonly TaskNoteService $notes)
    {
    }

    /**
     * Every note the reader can see, across every workspace — GET /notes.
     *
     * ⚠️ THE SAME SCREEN {@see forSpace()} DRAWS FOR ONE BOARD, spanning
     * every ACTIVE board {@see TaskAccessService::visibleSpaceIds()} answers
     * for this reader — the dedicated index page (`App/NotesIndex`,
     * `NotesIndex`) it replaced is gone; see dev-docs/2026-09-23-notes-page.md.
     * `Chrome::REACT_EXACT` carries `/notes`, not `Chrome::REACT`, so
     * `/notes/{note}/open` and `/notes/{note}/card` stay their own thing.
     *
     * ⚠️ LENSED, LIKE `/spaces` — `?workspace=` narrows the span to one
     * workspace, the same pill row {@see MyTasksController::mine()} reads,
     * and the anchor board follows it: {@see TaskSpaceService::personalSpaceIn()}
     * under a pill, {@see TaskSpaceService::personalFor()} otherwise — the
     * same fork `mine()` makes for `$lensBoard`.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function index(Request $request): InertiaResponse|RedirectResponse
    {
        $adminId = $this->adminId();
        $lens = $this->workspaceLens($request);

        return $this->underLens(
            $lens['lens'],
            function () use ($request, $adminId, $lens): InertiaResponse|RedirectResponse {
                // ⚠️ ACTIVE ONLY — a listing concern, never an access one, the
                // same split {@see NotesIndex} (deleted) stated: the archived
                // filter narrows what is LISTED, never what `visibleSpaceIds()`
                // itself allows. Already narrowed to the lens, since it is
                // resolved inside `underLens()`.
                $span = Space::active()
                    ->whereIn('id', $this->access()->visibleSpaceIds($adminId))
                    ->pluck('id')
                    ->map(static fn ($id): int => (int) $id)
                    ->all();

                $lensBoard = $lens['lens'] === null
                    ? 0
                    : app(TaskSpaceService::class)->personalSpaceIn($adminId, $lens['lens']);

                $anchorId = $lensBoard;

                // ⚠️ UNLENSED, NO PERSONAL BOARD YET: MAKE ONE — `personalFor()`'s
                // own rule, lazily, in the active workspace. ⚠️ AND NEVER FOR A
                // READER WITH NO EDIT ACCESS TO THE MODULE AT ALL: that throws
                // `TaskAccessDenied` (`personalFor()`'s own docblock), and a
                // view-only-app reader asking for their notes must see the
                // (possibly team-board) span they CAN see, not a 403.
                if ($anchorId <= 0 && $lens['lens'] === null) {
                    try {
                        $anchorId = (int) app(TaskSpaceService::class)->personalFor($adminId)->id;
                    } catch (TaskAccessDenied) {
                        $anchorId = 0;
                    }
                }

                // ⚠️ NO PERSONAL BOARD (a pill with none there, or no module
                // edit access): THE FIRST EDITABLE SPAN BOARD, so the composer
                // still makes sense wherever something is. One batched
                // `rolesIn()` — this branch is the uncommon case (most requests
                // resolve a personal or lensed board above and never reach it).
                if ($anchorId <= 0 && $span !== []) {
                    $roles = $this->access()->rolesIn($span, $adminId);

                    foreach ($span as $candidate) {
                        if (in_array($roles[$candidate] ?? null, [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_OWNER], true)) {
                            $anchorId = $candidate;

                            break;
                        }
                    }
                }

                // Nothing editable either — the first board this reader may at
                // least VIEW, so the page still shows something rather than
                // nothing at all.
                if ($anchorId <= 0) {
                    $anchorId = (int) ($span[0] ?? 0);
                }

                if ($anchorId <= 0) {
                    // ⚠️ NOTHING TO ANCHOR ON, ANYWHERE. A hard 404 here would
                    // stick: `RemembersWorkspaceLens` re-applies a narrowed
                    // workspace on every later `/notes` visit too, so the dead
                    // end would repeat until the reader thought to clear it by
                    // hand. Drop the narrowing instead and answer with
                    // whatever the FULL span has (almost always the reader's
                    // own default board) rather than serve a page that leaks a
                    // board from OUTSIDE the workspace the pill promised —
                    // `forSpace()` always folds its anchor into the read span.
                    if ($lens['lens'] !== null) {
                        // ⚠️ FORGOTTEN, NOT MERELY DROPPED FROM THIS URL.
                        // `RemembersWorkspaceLens` re-fills a bare `/notes`
                        // from the session on the VERY NEXT visit, so leaving
                        // the remembered id in place would turn this into a
                        // redirect loop the reader can only break by pressing
                        // "All" themselves — the same clearing that middleware
                        // does for `?workspace=all`.
                        $request->session()->forget(RemembersWorkspaceLens::SESSION_KEY);

                        $kept = $request->query();
                        unset($kept['workspace']);

                        return redirect('/notes' . ($kept === [] ? '' : '?' . http_build_query($kept)));
                    }

                    // Unlensed and genuinely nothing: no module access at all.
                    // `auth`/the module gate should already have stopped this
                    // reader well before here; answered with the boards list's
                    // own (equally empty, equally honest) screen rather than a
                    // 404 on a page whose whole point is "your notes".
                    return redirect('/spaces');
                }

                return $this->forSpace($request, $anchorId, '/notes', $span, $lens);
            }
        );
    }

    /**
     * Every note on one board, and the one being read.
     *
     * GET /tasks/{space}?view=notes[&note={id}][&new=1][&nq=words]
     *
     * ⚠️ THE PAGE IS REACT NOW (work surfaces page 7). `appScreen()` renders
     * `App/Notes`; {@see \App\Services\NotesScreen::for()} turns everything
     * this method resolves below into that screen's props, the way
     * {@see FilesController::forSpace()} hands its own rows to
     * `SpaceMast`/`SpaceTabStrip` rather than a Blade `View`. This method's own
     * job is unchanged: resolve the board, the span, the filters and the
     * page of notes, exactly as it always has.
     *
     * ⚠️ AND GET /notes, THE SAME SCREEN AT A SECOND PATH — {@see index()}
     * resolves the anchor and the span (every ACTIVE board this reader can
     * see, not only their own) and delegates here exactly as
     * {@see \App\Http\Controllers\MyTasksController::mine()} used to for
     * `/tasks/mine?view=notes`, which now REDIRECTS to `/notes` instead of
     * reaching this method a second way — that path is not a destination any
     * more, only a link some session may still have bookmarked.
     *
     * ⚠️ NAVIGATION AND PAGE IDENTITY, NOT ENDPOINTS. `$basePath` reaches the
     * view as `spaceUrl` and the pager's path, and — since saved views landed —
     * it is also how this screen knows WHOSE tabs it is drawing: non-null means
     * My tasks', so the Board tab's bare-URL claim asks My Tasks' starred
     * default rather than the personal board's
     * ({@see \App\Services\TaskSavedViewService::defaultForScreen()}).
     * The ENDPOINTS this page posts to are `/tasks/{space}/notes` and
     * `/tasks/{space}/notes/folders`, both `whereNumber`, so they are built
     * from `spaceRoot` instead. Handing one variable to both is how
     * `/tasks/mine/notes` — a route that does not exist — becomes the action of
     * the composer.
     *
     * ⚠️ AND `$span` IS WHAT MAKES THE SECOND PATH TELL THE TRUTH. A personal
     * board is per WORKSPACE — somebody in four workspaces has four of them,
     * one per tenant, since the 2026_09_01_200000 migration — so "the reader's
     * own board" is four rows and this screen was drawing whichever one the
     * ACTIVE workspace owns. The note was in the front page's card, which spans
     * every board the reader can see, and missing from the tab named after
     * them: the same reader, the same note, two answers. My tasks hands the
     * whole span here, exactly as it hands MyTaskQuery every personal board for
     * the work on them — one list across every workspace, which is the rule the
     * page is built on and not an exception made for notes.
     *
     * ⚠️ IT IS STILL NOT AN AGGREGATE. The span is the reader's OWN boards and
     * nothing else; a colleague's board, and a team board this reader edits,
     * are as absent as they ever were.
     *
     * ⚠️ AND WRITES DO NOT SPAN. `$spaceRoot` stays the ACTIVE workspace's
     * personal board, so a note written here lands where every other create on
     * My tasks lands. Everything a row can do afterwards — pin, refile, rename,
     * delete — goes through `/notes/{note}/…`, which resolves the note and
     * moves the workspace to follow it.
     *
     * @param Request $request
     * @param int $space
     * @param string|null $basePath Where the page's own links point. The
     *                              board's numbered path when absent.
     * @param array<int, int> $span Every board this list reads. Empty — which is
     *                              every caller but My tasks — means `$space`
     *                              alone.
     * @param array{workspaces?: array<int, string>, lens?: int|null} $lens What
     *        the pill row draws, from {@see NarrowsToWorkspace::workspaceLens()}.
     *        Empty on every screen but My tasks: a board page is one
     *        workspace's by definition, so a row of pills there would be a
     *        control with one answer. Under a pill My tasks hands this screen
     *        that workspace's personal board and NO span, which is what turns
     *        dragging back on — see `canDrag` below.
     * @return InertiaResponse|RedirectResponse A redirect for a day-note composer whose day
     *         already has its note.
     */
    public function forSpace(
        Request $request,
        int $space,
        ?string $basePath = null,
        array $span = [],
        array $lens = []
    ): InertiaResponse|RedirectResponse
    {
        $found = $this->findSpaceOr404($space);
        $adminId = $this->adminId();
        $spaceId = (int) $found->id;
        // ⚠️ THE CANONICAL ADDRESS, NOT `spacePath()`. This is where the page
        // LIVES and every self-link on it — the view switcher's Board tab most
        // of all — is built from it, so the numbered form would send a reader
        // leaving Notes through a redirect. `$spaceRoot` below stays numbered:
        // that one is what the page POSTS to.
        $pagePath = $basePath ?? SpacePath::for($spaceId, $found->name);

        // ⚠️ THE PRIMARY BOARD IS ALWAYS IN IT, and a span that is only the
        // primary board is not a span: `$reads` stays an int then, so every
        // query below is the one this screen has always run and nothing about a
        // single-workspace reader's page changes.
        $span = array_values(array_unique(array_map('intval', array_merge([$spaceId], $span))));
        $spans = count($span) > 1;
        $reads = $spans ? $span : $spaceId;

        $filters = TaskNoteFilters::from($request->query());
        $sort = TaskNoteSort::from($request->query('nsort'));
        $canWrite = $this->access()->canEdit($spaceId, $adminId);

        // ⚠️ `nday` IS READ ONLY FOR A COMPOSER ON THE READER'S OWN PERSONAL BOARD: a day note
        // lives nowhere else, and on any other board the parameter is just noise. A day that
        // already has its note is that note's address, not a second composer (a stale link, a
        // second tab); `today()`/`day()` check first, so this is the race and the pasted URL.
        $journalDay = null;

        if ($canWrite && $request->query('new') !== null && $found->isPersonalMineTo($adminId)) {
            $journalDay = $this->validDay($request->query('nday'));
            $written = $journalDay === null ? null : $this->notes->journalOn($adminId, $journalDay);

            if ($written !== null) {
                return redirect($this->noteUrl((int) $written->space_id, (int) $written->id));
            }
        }

        // ⚠️ ASKED ONCE AND HANDED ROUND. The groups, the composer's select and
        // the folder filter all need this board's shelves, and it used to be
        // two identical queries per render because groupsFor() fetched its own.
        $folders = $this->notes->folders($reads, $adminId);

        // ⚠️ READING SPANS AND WRITING DOES NOT, AND THE PICKERS SPLIT ON THAT.
        // A shelf and a label belong to ONE board: `folderFor()` refuses a
        // shelf from another and `labels()` silently drops a word from one, so
        // a "Move to" flyout offering four boards' shelves is a menu whose
        // items 4xx, and a label strip offering four boards' words is one whose
        // presses do nothing at all. The FILTERS take the whole span — a reader
        // narrowing to a shelf is reading — and the two things that WRITE take
        // the board a write lands on, which is the same board the composer
        // posts to.
        $writeFolders = $spans ? $this->notes->folders($spaceId, $adminId) : $folders;

        // ⚠️ THE BOARD'S OWN WORDS, which the toolbar filters by and the row
        // menu assigns from — one list, so the two cannot disagree about what
        // this board can say. Two lists under a span, for the reason above.
        $labels = $this->notes->labelsFor($reads, $adminId);
        $writeLabels = $spans ? $this->notes->labelsFor($spaceId, $adminId) : $labels;

        // ⚠️ DEPTH PER SHELF, FROM THE URL (`nshow[unfiled]=100`): anything
        // not an array, not a group key, or not a number is ignored, and
        // shelves() clamps what is left. A key naming no drawn group finds no
        // notes and does nothing.
        $show = [];

        $asked = $request->query('nshow');

        foreach (is_array($asked) ? $asked : [] as $key => $depth) {
            $depth = is_scalar($depth) ? filter_var($depth, FILTER_VALIDATE_INT) : false;

            if (is_string($key) && preg_match('/^(unfiled|folder-\d+)$/', $key) === 1 && $depth !== false) {
                $show[$key] = $depth;
            }
        }

        $notes = $this->notes->shelves($reads, $adminId, $filters, $sort, $folders, $show);
        $pinned = $this->notes->pinnedFor($reads, $adminId, $filters);

        // ⚠️ WHETHER THIS IS /notes — the span-across-every-board index page,
        // rather than one board's own screen or `/mine`'s span of the
        // reader's own boards. A few things below draw differently under it.
        $isNotesIndex = $basePath === '/notes';

        // ⚠️ EMPTY SHELVES ARE DRAWN ONLY WHEN NOTHING IS NARROWED: under a
        // search they are a column of headings with nothing under them. A
        // shelf with notes always has a loaded row, so it is always drawn.
        //
        // ⚠️ NEVER UNDER /notes, whatever page or filter — the span can hold
        // dozens of boards' shelves, and an empty one drawn for every board
        // the reader merely CAN see (not one they use) is a column of
        // headings nobody asked for.
        $groups = $this->notes->groupRows(
            $notes['rows'],
            $folders,
            !$isNotesIndex && $filters->wantsEmptyFolders()
        );

        // ⚠️ RESOLVED THROUGH THE LIST'S OWN SCOPE AND THEN AGAINST THIS BOARD.
        // `?note=` is a number from the reader, and a note id from another
        // board — or from a board they cannot see — must be nothing here rather
        // than a page drawn from somebody else's filing cabinet.
        $wanted = (int) $request->query('note', 0);
        // ⚠️ `labels` EAGER-LOADED, because the pane draws them in its meta
        // line: without it every open note is one more query, and the strip was
        // added precisely because a label put on from the list used to be
        // invisible in the note it was put on.
        $selected = $wanted > 0
            ? ($spans
                ? Note::visibleTo($adminId)->inSpaces($span)->with('labels')->find($wanted)
                : Note::visibleTo($adminId)->inSpace($spaceId)->with('labels')->find($wanted))
            : null;

        // Writing a new one is a state of this page, not a page of its own: the
        // list stays on screen beside it, which is what stops somebody starting
        // a second note about something already written down.
        $writing = $canWrite && $request->query('new') !== null;
        // ⚠️ NO `?edit=` ANY MORE, AND THAT IS THE POINT. A note used to be
        // read, then re-opened at a second URL to be changed, then saved back —
        // three states for one act. An editor now lands IN the note: the title
        // is a field, the prose is the box, and note-inline in notes.js posts
        // every pause. The query parameter is still swept out of boardQuery()
        // so an old link carrying it changes nothing.
        // ⚠️ `$selected`'s OWN BOARD, NEVER `$canWrite` (the anchor's) — under
        // a span the two can differ, and a note on a board this reader may
        // only VIEW was opening in edit mode anyway (saveUrl included, every
        // autosave then refused with a 403) because `$canWrite` answered for
        // the wrong board. `canEdit()` is cheap here: one lookup for the ONE
        // open note, not a query per row.
        $editing = !$writing && $selected !== null
            && $this->access()->canEdit((int) $selected->space_id, $adminId);

        // ⚠️ A URL, NOT A JAVASCRIPT STATE. Renaming a folder turns its heading
        // into a form, and which heading that is rides in the query string like
        // everything else on this page — so it works with no JavaScript, and
        // pressing Escape is the browser's Back rather than a handler nobody
        // wrote. Resolved against THIS board, so a folder id from elsewhere
        // renames nothing.
        $renaming = (int) $request->query('rename_folder', 0);
        $renamingFolder = $canWrite && $renaming > 0
            ? $folders->firstWhere('id', $renaming)
            : null;

        // ⚠️ `$lens` NAMES NOTHING BELOW ANY MORE. `workspaces`/`workspaceLens`
        // were this screen's own pill row, and `§3.13` of the props contract
        // drops both: the pill row is drawn by the rail now
        // (`resources/js/web/chrome/`), not by this page. The parameter stays
        // — `MyTasksController::mine()` still resolves and hands it, and that
        // call site is outside this batch's file list — so it is accepted and
        // deliberately unused rather than renamed away.

        // ⚠️ DRAWN IN THE BROWSER (`packages/core/prose/html.ts`), which is sent
        // what it cannot know: the names behind the body's `<@id>`s and the notes
        // behind its `[[Title]]`s. The same context draws the read pane and seeds
        // the editor's contenteditable, so what somebody types into cannot
        // disagree with what they were reading.
        //
        // ⚠️ THE WIKI RESOLVER IS THE NOTE'S OWN BOARD'S, scoped to the reader and
        // excluding the note being drawn (see {@see NoteWikiLinks}), so a note
        // naming itself does not offer a link back to where you are.
        //
        // ⚠️ THE NOTE'S BOARD, NEVER `$spaceId`. Under a span the two are
        // different boards: `$spaceId` is the board this SCREEN is rooted at
        // and `$selected` was resolved with `inSpaces($span)`, so a note on
        // board B was being resolved with board A's notes. `[[Groceries]]`
        // written in B then linked to A's "Groceries" — a link to prose the
        // sentence was never about — or drew as unwritten when only B had one.
        // And {@see NoteLinkIndex::forNote()} indexes against `$note->space_id`
        // either way, so the rendered link and the backlinks panel disagreed
        // about the same body. {@see card()} always had this right, off
        // `$found->space_id`.
        $selectedProse = $selected === null
            ? null
            : ProseContext::for(
                [(string) $selected->body],
                new NoteWikiLinks((int) $selected->space_id, $adminId, (int) $selected->id)
            );

        // ⚠️ EVERY SHELF'S TRUE COUNT PLUS THE STRIP'S. `shelves()` leaves the
        // pinned notes out, so a masthead reading the shelves alone said
        // "1 note" over a board drawing two.
        $noteCount = array_sum($notes['counts']) + $pinned->count();

        // ⚠️ WHETHER THE BOARD TAB MAY STAY A BARE URL. A bare board URL is the
        // request a starred saved view answers AND the one the remembered view
        // preference answers, so a reader whose usual seat is the list pressed
        // "Board" here and landed on the list.
        // {@see TaskSavedViewService::switchTo()}, which every page drawing the
        // switcher goes through.
        //
        // ⚠️ '' FOR THE VIEW ON SCREEN, and deliberately: this screen is not
        // one of ViewPreference::VIEWS and is never remembered, so storage is
        // the whole answer here. {@see ViewPreference::claimsBareUrl()}.
        $bareUrlClaimed = ViewPreference::claimsBareUrl(
            app(ViewPreference::class)->stored($adminId, $spaceId),
            '',
            // ⚠️ WHOSE DEFAULT DEPENDS ON WHOSE TABS THESE ARE — the rule
            // lives in the service, because this exact branch was pasted into
            // two controllers. {@see TaskSavedViewService::defaultForScreen()}.
            app(TaskSavedViewService::class)->defaultForScreen($basePath, $spaceId, $adminId) !== null
        );

        // ⚠️ A BOARD LABEL, NOT A WORKSPACE NAME, under /notes — "Workspace ·
        // Space" (several workspaces) or the bare space name, on every row
        // and shelf, because the span there is every board the reader can
        // see rather than one workspace's four "My tasks". Under `/mine` the
        // old rule stands: a workspace name, and only where there is more
        // than one to tell apart.
        $boardLabels = $isNotesIndex
            ? $this->boardLabelsOf($span)
            : ($spans ? $this->workspaceOf($span) : []);

        $props = NotesScreen::for(
            request: $request,
            found: $found,
            adminId: $adminId,
            basePath: $basePath,
            spaceUrl: $pagePath,
            // ⚠️ THE BOARD'S NUMBERED PATH, AND THE ONLY THING AN ENDPOINT MAY
            // BE BUILT FROM — see this method's own note on `$spaceRoot`.
            spaceRoot: $this->spacePath($spaceId),
            boardQuery: $this->boardQuery($request),
            bareUrlClaimed: $bareUrlClaimed,
            canWrite: $canWrite,
            spansWorkspaces: $spans,
            // ⚠️ DRAGGING IS OFF UNDER ANY OTHER ORDER, and under a filter, and
            // under a search, and across a span — the rule the board and the
            // list follow: `position`/`rank` are what a drop writes and what
            // the arranged order reads back, and a note dropped under any of
            // those would be given a place nobody can see or that a different
            // board's shelf does not read.
            canDrag: $canWrite && !$spans && $sort->isManual() && !$filters->isNarrowed(),
            filters: $filters,
            sort: $sort,
            folders: $folders,
            writeFolders: $writeFolders,
            // ⚠️ EVERY BOARD'S SHELVES UNDER A SPAN, because the composer may
            // now post to any of them; the active board's otherwise, because
            // refiling a note (the row menu's "Move to") is not a create.
            composeFolders: $spans ? $folders : $writeFolders,
            labels: $labels,
            writeLabels: $writeLabels,
            editors: $this->notes->editorsFor($reads, $adminId),
            notes: $notes,
            pinnedNotes: $pinned,
            groups: $groups,
            selected: $selected,
            selectedProse: $selectedProse,
            writing: $writing,
            editing: $editing,
            renamingFolder: $renamingFolder,
            // ⚠️ WHERE A NEW NOTE MAY LAND, WHICH UNDER A SPAN IS A QUESTION —
            // empty for everybody reading one board, which is the same rule
            // the workspace column follows. Under /notes: every EDITABLE
            // board in the span, not every one merely visible — see
            // {@see composeBoardsForIndex()}.
            noteComposeBoards: $isNotesIndex
                ? $this->composeBoardsForIndex($span, $spaceId)
                : ($spans ? $this->composeBoards($span, $spaceId) : []),
            // ⚠️ WHICH BOARD A WRITE LANDS ON, so a row that is NOT on it can
            // say so and stand its two writing sections down.
            writeSpaceId: $spaceId,
            // ⚠️ WHICH BOARD EACH ROW CAME FROM, empty whenever the answer is
            // "the only one there is" — the rule the task list already
            // follows. See `$boardLabels` above.
            noteWorkspaces: $boardLabels,
            noteCount: $noteCount,
            journalDay: $journalDay,
            journalBody: $journalDay === null ? '' : $this->notes->journalTemplate((int) $found->tenant_id),
        );

        return $this->appScreen(
            $request,
            'App/Notes',
            $isNotesIndex ? __('app.notes_index_title') : ($found->name . ' · ' . __('app.notes_view')),
            $props
        );
    }

    /**
     * What the BOARD put in the query string, carried through untouched.
     *
     * ⚠️ For the reason Files states: a reader arrives here from the board's
     * own switcher with their filters and order in the URL, and stepping in and
     * back out must not empty controls they set and never touched. This page's
     * own parameters are excluded so the two sets can share one query string.
     *
     * ⚠️ THE LIST IS THIS PAGE'S WHOLE `n` PREFIX, AND `nshared` WAS MISSING
     * FROM IT. Silence here is not neutral: what this method does not exclude
     * it CLAIMS, as the board's own, and {@see NotesScreen} merges the result
     * into every tab of the view switcher. So `?nshared=1` came back out as
     * `/tasks/{id}?nshared=1&view=board` — a notes filter riding into a screen
     * that has no such control, and none to clear it with. Adding it to
     * {@see TaskNoteFilters::toQuery()} was the other half: a parameter has to
     * be claimed by exactly one of the two sets.
     *
     * @param Request $request
     * @return array<string, mixed>
     */
    private function boardQuery(Request $request): array
    {
        return array_diff_key(
            $request->query(),
            array_flip([
                'view', 'note', 'edit', 'new', 'nday', 'rename_folder',
                'nq', 'nfolder', 'nby', 'npin', 'nlabel', 'nshared', 'nsort', 'npage', 'nshow',
            ])
        );
    }

    /**
     * Write a new note on a board.
     *
     * POST /tasks/{space}/notes
     *
     * ⚠️ TWO ANSWERS, THE SAME SPLIT {@see update()} MAKES, and for the reason
     * that made the token above necessary: the composer saves itself now, so
     * its FIRST save is this endpoint and everything after it is `update()`.
     * A redirect would throw away the box mid-sentence, so a fetch is answered
     * with the note's own id and the furniture the page needs to become that
     * note's editor without a reload.
     *
     * ⚠️ AND NOTHING ON THE NOTES SCREEN POSTS THE FORM HALF ANY MORE, the
     * same gap {@see update()} states. The composer stopped being a `<form>`
     * when its Save button went: a reader whose JavaScript never arrived kept a
     * create they could post only because the markup still carried buttons
     * everybody else was shown and then had hidden, and they had already lost
     * in-place editing. The redirect branch is kept because it costs a line and
     * an out-of-band client still reaches it — not because the UI uses it.
     *
     * @param NoteRequest $request
     * @param int $space
     * @return RedirectResponse|JsonResponse
     */
    public function store(NoteRequest $request, int $space): RedirectResponse|JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            // ⚠️ ONE TRANSACTION FOR THE SHELF AND THE NOTE. folderFrom() may
            // CREATE a folder, and it used to run as an argument expression —
            // so a note write that then failed left an empty shelf behind that
            // nothing removes.
            $day = $request->validated('journal_day');
            $note = DB::transaction(fn (): Note => $this->notes->create(
                (int) $found->id,
                [
                    'title' => (string) ($request->validated('title') ?? ''),
                    // ⚠️ THE KEY ONLY WHEN IT WAS SENT: a day note seeds its template from an
                    // ABSENT body, and `''` means "start empty". Nothing else cares.
                    ...(array_key_exists('body', $request->validated()) ? ['body' => (string) $request->validated('body')] : []),
                    // ⚠️ NEVER A SHELF FOR A DAY NOTE: the service files it itself, and
                    // folderFrom() would make a "New folder…" before that is known.
                    'folder_id' => $day === null ? $this->folderFrom($request, (int) $found->id) : null,
                    // ⚠️ PASSED THROUGH UNTOUCHED, INCLUDING ITS ABSENCE. The
                    // service normalises — a missing key, an empty string and a
                    // non-string are all "no token", which is the one thing an
                    // empty string must not become a valid one of.
                    'client_token' => $request->validated('client_token'),
                    'journal_day' => $day,
                ],
                $this->adminId()
            ));
        } catch (TaskAccessDenied $e) {
            if ($wantsJson) {
                return $this->refusedJson($e);
            }

            return $this->refused($e, (int) $found->id);
        } catch (TaskRuleViolation $e) {
            if ($wantsJson) {
                return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
            }

            return $this->broken($e, (int) $found->id);
        }

        if ($wantsJson) {
            // ⚠️ THE FILING IS ALWAYS "TOUCHED" ON A CREATE, because every
            // create decides it — even deciding on nothing. So the shelf's name
            // comes back, which is what lets a composer that made a folder on
            // its way in show that folder without asking again.
            return $this->savedNote($note, true, $note->foundForDay);
        }

        return redirect($this->noteUrl((int) $found->id, (int) $note->id));
    }

    /**
     * Rewrite one.
     *
     * POST /tasks/notes/{note}/update
     *
     * ⚠️ ONLY THE FIELDS IT WAS SENT. The note is edited in place now and saves
     * itself, so a request carrying nothing but `body` is the ordinary case —
     * and building the full three-key shape from `validated()` turned every one
     * of those into "title: '', folder: none", which renamed the note to the
     * product's word for an untitled one and tipped it off its shelf.
     * {@see \App\Services\TaskNoteService::update()} already reads the
     * array with array_key_exists(); this is the half that was lying to it.
     *
     * ⚠️ TWO ANSWERS, DECIDED BY THE CALLER. The in-place editor asks for JSON,
     * because a redirect on every pause would throw the page away under the
     * caret. A refusal follows the same split: {@see refused()} and
     * {@see broken()} answer a form, and this answers a fetch in the envelope
     * the rest of the product's JavaScript reads (`success`/`error`).
     *
     * ⚠️ NOTHING ON THE NOTES SCREEN POSTS THE FORM HALF ANY MORE, and saying
     * otherwise would be worse than the gap itself. The pane that edits a note
     * is not a `<form>` — the pin and the delete are forms of their own and sit
     * inside its header, which rules out nesting — so the redirect branch is
     * reached only by an out-of-band client. A reader whose JavaScript never
     * arrived can still READ every note (the box is seeded by the server) and
     * still write a NEW one through the composer, but can no longer rewrite an
     * existing one. The prose half of that was never available to them anyway:
     * the box is a contenteditable that JavaScript serialises, so a form post
     * from such a reader has only ever carried the title and the shelf.
     *
     * @param NoteRequest $request
     * @param int $note
     * @return RedirectResponse|JsonResponse
     */
    public function update(NoteRequest $request, int $note): RedirectResponse|JsonResponse
    {
        $base = (array) ($request->validated('base') ?? []);
        $base = array_key_exists('body', $base) ? (string) ($base['body'] ?? '') : null;
        $fork = $request->boolean('fork');

        if ($base === null && !$fork) {
            $found = $this->findNoteOr404($note);
        } else {
            // ⚠️ WITH THE BIN when a base came: a note somebody else binned
            // while this reader typed forks their text rather than losing it
            // (TaskNoteService::save() decides; the rest is still a 404).
            $found = Note::withTrashed()->visibleTo($this->adminId())->find($note)
                ?? throw new NotFoundHttpException();
            TenantContext::actIn((int) $found->tenant_id);
        }

        $spaceId = (int) $found->space_id;
        $wantsJson = $request->expectsJson() || $request->ajax();

        $fields = $this->writtenFields($request, $spaceId);

        // An unload right after typing (56a66ebd's twin): the room may hold this text unstored, or be storing it
        // now. Asked first, outside save()'s transaction, so a body that then says it forks no false copy.
        if ($fork && array_key_exists('body', $fields)) {
            app(CollabDocs::class)->flush($found);
        }

        try {
            // One transaction, for the reason store() gives — and save()'s
            // row lock.
            ['note' => $saved, 'forked' => $copy] = DB::transaction(fn (): array => $this->notes->save(
                $found,
                $fields,
                $base,
                $this->adminId(),
                $fork
            ));
        } catch (ModelNotFoundException) {
            throw new NotFoundHttpException();
        } catch (TaskAccessDenied $e) {
            if ($wantsJson) {
                return $this->refusedJson($e);
            }

            return $this->refused($e, $spaceId);
        } catch (TaskRuleViolation $e) {
            if ($wantsJson) {
                return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
            }

            return $this->broken($e, $spaceId);
        }

        if ($copy !== null) {
            // ⚠️ THE ANSWER IS THE COPY: the writer's text lives there now, and
            // the page moves its editor and its next save onto it.
            if (!$wantsJson) {
                return redirect($this->noteUrl($spaceId, (int) $copy->id));
            }

            $answer = $this->savedNote($copy, true);

            return $answer->setData($answer->getData(true) + [
                'forked_from' => (int) $saved->id,
                'notice' => __('app.note_forked_notice', ['title' => (string) $copy->title]),
            ]);
        }

        if ($wantsJson) {
            return $this->savedNote($saved, array_key_exists('folder_id', $fields));
        }

        return redirect($this->noteUrl($spaceId, (int) $found->id));
    }

    /**
     * The fields a request actually carried, in the shape the service takes.
     *
     * ⚠️ PRESENCE, NOT TRUTHINESS. An empty title and an empty body are both
     * things somebody meant — clearing a heading is an edit — so the test is
     * whether the key was SENT, which is exactly the test the service makes on
     * the way back out.
     *
     * ⚠️ THE SHELF IS ONE FIELD MADE OF TWO. `folder_new` wins over `folder_id`
     * (see folderFrom()), so either one arriving means the filing was being
     * changed and neither arriving means it was not touched.
     *
     * @param NoteRequest $request
     * @param int $spaceId
     * @return array<string, mixed>
     */
    private function writtenFields(NoteRequest $request, int $spaceId): array
    {
        $fields = [];

        if ($request->has('title')) {
            $fields['title'] = (string) ($request->validated('title') ?? '');
        }

        if ($request->has('body')) {
            $fields['body'] = (string) ($request->validated('body') ?? '');
        }

        if ($request->has('folder_id') || $request->has('folder_new')) {
            $fields['folder_id'] = $this->folderFrom($request, $spaceId);
        }

        if ($request->has('postit_colour')) {
            $fields['postit_colour'] = $request->validated('postit_colour');
        }

        return $fields;
    }

    /**
     * A refusal, in the envelope a fetch reads.
     *
     * ⚠️ STILL A 404 FOR SOMEBODY WITH NO ROLE AT ALL, which is what
     * {@see refused()} decides and why the check is made here too rather than
     * skipped: whether the board exists is a disclosure question, and it does
     * not change with the response format.
     *
     * @param TaskAccessDenied $e
     * @return JsonResponse
     * @throws NotFoundHttpException
     */
    private function refusedJson(TaskAccessDenied $e): JsonResponse
    {
        if (!$e->hadAnyRole) {
            throw new NotFoundHttpException();
        }

        return response()->json(['success' => false, 'error' => $e->getMessage()], 403);
    }

    /**
     * What the in-place editor needs to redraw the note's own furniture.
     *
     * ⚠️ NOT THE PROSE. The box on screen IS the prose and the reader may have
     * typed since the request left; sending the body back would invite a
     * caller to write it in and lose whatever came after. What the page cannot
     * work out for itself is what the SERVICE decided — an empty heading gets
     * the product's word for one, and "New folder…" becomes a shelf with an id.
     *
     * ⚠️ NO RELATIONS ARE LOADED FOR THE COMMON CASE, and that is the point of
     * the flag. This answers EVERY PAUSE somebody types through — the ordinary
     * request carries `body` and nothing else — so eager-loading `editor` and
     * `folder` here was two SELECTs per pause per writer for two values that
     * such a request cannot have changed. Who edited it is whoever is signed
     * in, which needs no query at all; the shelf's NAME is needed only where
     * the filing was actually touched, because that is the only case where the
     * page may be holding a folder it has never heard of.
     *
     * @param Note $note
     * @param bool $filingTouched Whether the request carried folder input.
     * @param bool $existing A create that wrote nothing: the day already had a note another create
     *        made. A retry of the caller's own token is not that.
     * @return JsonResponse
     */
    private function savedNote(Note $note, bool $filingTouched, bool $existing = false): JsonResponse
    {
        // ⚠️ THE ACTOR, NOT `$note->editor`. The service has just written
        // `updated_by` from this same admin, so the relation would be a query
        // whose answer is already in memory.
        $editor = Auth::user();
        $folderId = $note->folder_id === null ? null : (int) $note->folder_id;
        $folderName = null;

        if ($filingTouched && $folderId !== null) {
            $note->load('folder');
            $folderName = $note->folder === null ? null : (string) $note->folder->name;
        }

        $name = $editor === null ? null : ($editor->full_name ?: $editor->username);

        return response()->json([
            'success' => true,
            // ⚠️ THE ID, ON EVERY ANSWER AND NOT ONLY ON A CREATE. It is what a
            // composer needs to become the note's own editor — where the next
            // save goes, where its bin points, which row the list gains — and
            // an update answering with it too means the page reads ONE shape
            // whichever endpoint it asked. Where the note's URL is is the
            // page's business, not this one's: `/tasks/mine` draws the same
            // screen, and a path built here would walk that reader off it.
            'note_id' => (int) $note->id,
            'existing' => $existing,
            'title' => (string) $note->title,
            'folder_id' => $folderId,
            'folder_name' => $folderName,
            // The sentence the meta line prints, and the bare name the list row
            // beside it prints. Two spellings of one fact, so neither caller
            // has to take the other one apart.
            'edited_by' => $name === null ? null : __('app.note_edited_by', ['name' => $name]),
            'editor_name' => $name,
            // The reader's clock, not storage — inReaderZone()'s default
            // draws 'd/m/Y' beside this reader's own 12h/24h label. Null
            // preserved rather than '', matching what
            // optional($note->updated_at)->format(...) used to answer when
            // there was nothing to draw.
            'edited_when' => $note->updated_at === null ? null : inReaderZone($note->updated_at),
        ]);
    }

    /**
     * Put a set of labels on one note.
     *
     * POST /tasks/notes/{note}/labels
     *
     * ⚠️ THE WHOLE SET, EVERY TIME. The picker sends what the note should wear
     * when it closes; an add/remove pair would need the page to know what was
     * there, and what was there is exactly what goes stale while a menu is
     * open. An empty array is "no labels", which is a thing somebody means.
     *
     * ⚠️ JSON ONLY. This is fired from a menu over a list that has already
     * drawn the chips optimistically; a redirect would reload the board under
     * the reader's pointer to tell them something they can see.
     *
     * ⚠️ THROUGH A FORM REQUEST, like every other write in this product — and
     * this one had to learn that the hard way. Reading `$request->input()` and
     * checking only `is_array()` let a NESTED array through to
     * `array_map('intval', …)`, where a non-empty array evaluates to the
     * integer 1: `{"label_ids": [["x"]]}` attached label 1 to the note and
     * logged an array-to-int warning per element. `label_ids.*` refuses it at
     * the edge. {@see NoteLabelsRequest}
     *
     * @param NoteLabelsRequest $request
     * @param int $note
     * @return JsonResponse
     */
    public function labels(NoteLabelsRequest $request, int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);

        try {
            $saved = $this->notes->setLabels(
                $found,
                (array) $request->validated('label_ids'),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->refusedJson($e);
        }

        // ⚠️ WHAT WAS WRITTEN, NOT WHAT WAS SENT. A label from another board is
        // dropped rather than refused (see TaskNoteService::setLabels()), so
        // the page has to redraw from the answer or it would keep showing a
        // chip the database does not have.
        return response()->json([
            'success' => true,
            'labels' => $saved->labels()->orderBy('name')->get()
                ->map(fn ($label): array => [
                    'id' => (int) $label->id,
                    'name' => (string) $label->name,
                    'color' => $label->color === null ? null : (string) $label->color,
                ])
                ->values()
                ->all(),
        ]);
    }

    /**
     * Bin one.
     *
     * POST /tasks/notes/{note}/delete
     *
     * @param int $note
     * @return RedirectResponse
     */
    public function destroy(Request $request, int $note): RedirectResponse|JsonResponse
    {
        $found = $this->findNoteOr404($note);
        $spaceId = (int) $found->space_id;
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            $this->notes->delete($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $wantsJson ? $this->refusedJson($e) : $this->refused($e, $spaceId);
        }

        // The same split the pin makes, and for the same reason: the row's menu
        // deletes by fetch and reloads on the answer.
        if ($wantsJson) {
            return response()->json(['success' => true]);
        }

        // The list, with nothing selected: the note the reader was on is gone,
        // and landing on `?note=` for a row that is no longer there would draw
        // the "not here any more" panel at somebody who knows perfectly well
        // why it is not there.
        return redirect($this->noteUrl($spaceId, 0));
    }

    /**
     * Turn a task into a note.
     *
     * POST /tasks/items/{task}/to-note
     *
     * ⚠️ THE ONE WRITE HERE THAT ANSWERS JSON, and it is not this screen's: it
     * is the right-click menu's, on a board, and that menu posts and reads a
     * reply like every other act in it. What comes back is where the note now
     * is, because the task the reader was pointing at has gone to the bin and
     * leaving them looking at the space where it used to be would be the one
     * outcome that explains nothing.
     *
     * ⚠️ THE READER IS ASKED FIRST, IN THE BROWSER. What conversion drops —
     * the assignee, the dates, the labels, the comments, the files, and any
     * sub-tasks — cannot be inferred from the word "note", and this endpoint
     * does not stop to argue: by the time a request arrives the decision has
     * been taken. See web/menu/row.ts.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function fromTask(int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $note = $this->notes->fromTask($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ CAUGHT HERE TOO, as every other write in this controller does.
            // Nothing in the conversion path throws one today; the day a rule
            // lands in it, the right-click menu has to be able to say what the
            // rule was rather than showing an error page through a fetch().
            return $this->ruleBroken($e);
        }

        return response()->json([
            'success' => true,
            'note_id' => (int) $note->id,
            'url' => $this->noteUrl((int) $note->space_id, (int) $note->id),
        ]);
    }

    /**
     * Copy a note, beside itself.
     *
     * POST /notes/{note}/duplicate — JSON, the row's menu reads it.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function duplicate(int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);

        try {
            $copy = $this->notes->duplicate($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return response()->json([
            'success' => true,
            'note_id' => (int) $copy->id,
            'url' => $this->noteUrl((int) $copy->space_id, (int) $copy->id),
        ]);
    }

    /**
     * The boards a note could move to.
     *
     * GET /notes/{note}/space-options
     *
     * ⚠️ THE NOTE'S OWN WORKSPACE, EDITABLE, UNARCHIVED, NOT ITS OWN BOARD — the
     * list {@see TaskNoteService::moveToSpace()} accepts, in the shape (and under
     * the key) the task's picker reads, from the one helper both use.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function spaceOptions(int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);

        return $this->ok(['spaces' => $this->editableSpaceOptions((int) $found->tenant_id, [(int) $found->space_id])]);
    }

    /**
     * Move a note to another board of its workspace.
     *
     * POST /notes/{note}/move — `space_id`.
     *
     * @param Request $request
     * @param int $note
     * @return JsonResponse
     */
    public function move(Request $request, int $note): JsonResponse
    {
        $spaceId = (int) $request->validate(['space_id' => 'required|integer|min:1'])['space_id'];
        $found = $this->findNoteOr404($note);

        try {
            $this->notes->moveToSpace($found, $spaceId, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return response()->json([
            'success' => true,
            'note_id' => (int) $found->id,
            'space_id' => $spaceId,
            'url' => $this->noteUrl($spaceId, (int) $found->id),
        ]);
    }

    /**
     * Turn a note into a task — {@see fromTask()} the other way round.
     *
     * POST /notes/{note}/to-task — the task's own page comes back, since the
     * note the reader was on has gone to the bin.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function toTask(int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);

        try {
            $task = $this->notes->toTask($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (AssigneeHasNoAccess $e) {
            return $this->assigneeRefused($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return response()->json([
            'success' => true,
            'task_id' => (int) $task->id,
            'url' => '/items/' . (int) $task->id . '/open',
        ]);
    }

    /**
     * Put a note at the top of the board, or take it back down.
     *
     * POST /tasks/notes/{note}/pin
     *
     * ⚠️ A POST WITH THE STATE IT WANTS, not a toggle. Two readers pressing pin
     * on the same note at the same moment both mean "pinned"; a toggle would
     * make the second one an unpin, and the note would come back down for
     * reasons neither of them could see.
     *
     * @param Request $request
     * @param int $note
     * @return RedirectResponse
     */
    public function pin(Request $request, int $note): RedirectResponse|JsonResponse
    {
        $found = $this->findNoteOr404($note);
        $spaceId = (int) $found->space_id;
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            $this->notes->pin($found, (string) $request->input('pinned', '1') === '1', $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $wantsJson ? $this->refusedJson($e) : $this->refused($e, $spaceId);
        }

        // ⚠️ THE ROW'S MENU FIRES THIS TOO, and it reads an envelope. Answering
        // it with the redirect alone meant fetch() followed it, got the page's
        // HTML back, failed to parse it and reported a save that had in fact
        // just happened — so the pin was written and the list never redrawn,
        // which on this screen looks exactly like a pin that did nothing.
        return $wantsJson
            ? response()->json(['success' => true, 'pinned' => $found->isPinned()])
            : redirect($this->noteUrl($spaceId, (int) $found->id));
    }

    /**
     * Make a shelf.
     *
     * POST /tasks/{space}/notes/folders
     *
     * ⚠️ JSON, NOW, TO A CALLER THAT ASKS — the same split {@see store()}
     * makes and for the reason the props contract states (work surfaces page
     * 7, §12): the React folder-create form writes through
     * `resources/js/web/write.ts`, whose `send()` reads `response.ok` and
     * `payload.success === true` before it will call the write a success.
     * Answered with the redirect alone, a create that SUCCEEDED 302s, the
     * fetch follows it, `response.json()` throws on the HTML it gets back,
     * and the reader is shown a refusal with no message over a shelf that
     * now exists. The redirect branch stays for the same out-of-band caller
     * every other write here keeps it for.
     *
     * @param NoteFolderRequest $request
     * @param int $space
     * @return RedirectResponse|JsonResponse
     */
    public function storeFolder(NoteFolderRequest $request, int $space): RedirectResponse|JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            $parent = $request->validated('parent_id');
            $folder = $this->notes->createFolder(
                (int) $found->id,
                (string) $request->validated('name'),
                $this->adminId(),
                $parent === null ? null : (int) $parent
            );
        } catch (TaskAccessDenied $e) {
            if ($wantsJson) {
                return $this->refusedJson($e);
            }

            return $this->refused($e, (int) $found->id);
        } catch (TaskRuleViolation $e) {
            if ($wantsJson) {
                return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
            }

            return $this->broken($e, (int) $found->id);
        }

        if ($wantsJson) {
            return response()->json([
                'success' => true,
                'folder_id' => (int) $folder->id,
                'folder_name' => (string) $folder->name,
            ]);
        }

        return redirect($this->noteUrl((int) $found->id, 0));
    }

    /**
     * Rename one.
     *
     * POST /tasks/notes/folders/{folder}/update
     *
     * ⚠️ JSON, NOW, TO A CALLER THAT ASKS — see {@see storeFolder()}'s note.
     * The heading's own pencil turns it into a form that writes through
     * `write.ts`; the redirect branch is kept for an out-of-band caller.
     *
     * @param NoteFolderRequest $request
     * @param int $folder
     * @return RedirectResponse|JsonResponse
     */
    public function renameFolder(NoteFolderRequest $request, int $folder): RedirectResponse|JsonResponse
    {
        $found = $this->findFolderOr404($folder);
        $spaceId = (int) $found->space_id;
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            // ⚠️ `parent_id` MOVES IT (D4) — null to the top level; a request
            // without the key (every older client) only renames. Both or
            // neither: a refused rename must not leave the move behind.
            $renamed = DB::transaction(function () use ($request, $found): NoteFolder {
                if ($request->has('parent_id')) {
                    $parent = $request->validated('parent_id');
                    $found = $this->notes->moveFolder($found, $parent === null ? null : (int) $parent, $this->adminId());
                }

                return $request->has('name')
                    ? $this->notes->renameFolder($found, (string) $request->validated('name'), $this->adminId())
                    : $found;
            });
        } catch (TaskAccessDenied $e) {
            if ($wantsJson) {
                return $this->refusedJson($e);
            }

            return $this->refused($e, $spaceId);
        } catch (TaskRuleViolation $e) {
            if ($wantsJson) {
                return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
            }

            return $this->broken($e, $spaceId);
        }

        if ($wantsJson) {
            return response()->json([
                'success' => true,
                'folder_id' => (int) $renamed->id,
                'folder_name' => (string) $renamed->name,
            ]);
        }

        return redirect($this->noteUrl($spaceId, 0));
    }

    /**
     * Throw a shelf away. Its notes and subfolders move up a level (D4).
     *
     * POST /tasks/notes/folders/{folder}/delete
     *
     * ⚠️ JSON, NOW, TO A CALLER THAT ASKS — see {@see storeFolder()}'s note.
     * ⚠️ AND IT TAKES A `Request` NOW, where it took none before: it could not
     * even ask which language to answer in. The route still binds `{folder}`
     * alone; Laravel resolves the `Request` by type rather than by position.
     *
     * @param Request $request
     * @param int $folder
     * @return RedirectResponse|JsonResponse
     */
    public function destroyFolder(Request $request, int $folder): RedirectResponse|JsonResponse
    {
        $found = $this->findFolderOr404($folder);
        $spaceId = (int) $found->space_id;
        $wantsJson = $request->expectsJson() || $request->ajax();

        try {
            $this->notes->deleteFolder($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $wantsJson ? $this->refusedJson($e) : $this->refused($e, $spaceId);
        }

        if ($wantsJson) {
            return response()->json(['success' => true]);
        }

        return redirect($this->noteUrl($spaceId, 0));
    }

    /**
     * Put a shelf's notes in the order they were dragged into.
     *
     * POST /tasks/{space}/notes/reorder
     *
     * ⚠️ THE ONE WRITE ON THIS SCREEN THAT ANSWERS JSON, and for the reason the
     * conversion does: it is fired by a POINTER GESTURE, not by a form. The
     * drag has already moved the rows optimistically; a redirect would reload
     * the page under the reader's hand and undo the animation they just
     * watched.
     *
     * ⚠️ IT CARRIES THE SHELF AS WELL AS THE ORDER, because dropping a note on
     * another heading is one gesture — refile and reorder in a single round
     * trip.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function reorder(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $folder = $request->input('folder_id');

        try {
            $this->notes->reorder(
                (int) $found->id,
                is_numeric($folder) && (int) $folder > 0 ? (int) $folder : null,
                (array) $request->input('note_ids', []),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return response()->json(['success' => true]);
    }

    /**
     * Put a board's shelves in the order they were dragged into.
     *
     * POST /tasks/{space}/notes/folders/reorder
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function reorderFolders(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->notes->reorderFolders(
                (int) $found->id,
                (array) $request->input('folder_ids', []),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return response()->json(['success' => true]);
    }

    /**
     * The product's one stable link to a note.
     *
     * GET /tasks/notes/{note}/open
     *
     * ⚠️ IT EXISTS FOR THE SAME REASON `/tasks/items/{task}/open` DOES. A note
     * has no page of its own — it is a panel beside its board's list — so a
     * mention email, a Slack message and a link somebody pastes into a chat all
     * need something that resolves an id to a place. A GET that changes
     * nothing, which is why one is right here and wrong for every write above.
     *
     * @param int $note
     * @return RedirectResponse
     */
    public function open(int $note): RedirectResponse
    {
        $found = $this->findNoteOr404($note);

        return redirect($this->noteUrl((int) $found->space_id, (int) $found->id));
    }

    /**
     * The reader's note for today, in their own zone: GET /notes/today.
     *
     * @return RedirectResponse
     */
    public function today(): RedirectResponse
    {
        $adminId = $this->adminId();

        return $this->journalDoor($adminId, app(HostClock::class)->nowFor($adminId)->format('Y-m-d'));
    }

    /**
     * The reader's note for one day: GET /notes/day/{day}. A date the calendar does not have is a 404.
     *
     * @param string $day `Y-m-d`.
     * @return RedirectResponse
     */
    public function day(string $day): RedirectResponse
    {
        $valid = $this->validDay($day);

        if ($valid === null) {
            throw new NotFoundHttpException();
        }

        return $this->journalDoor($this->adminId(), $valid);
    }

    /**
     * Where a day's note is: its address when it exists, else the composer seeded for the day.
     *
     * ⚠️ NEITHER BRANCH WRITES. The web creates the note on the first keystroke, and the one board
     * that may be made on a GET (`index()` makes the personal one) is made by the page this
     * redirects to, never here: nothing below calls `personalFor()`.
     *
     * ⚠️ THE COMPOSER'S BOARD IS CHOSEN SO THE REMEMBERED LENS SURVIVES: the personal board in the
     * workspace the reader last narrowed to, else the one in their own personal workspace, else any.
     * `readingPath()` adds `?workspace=` for a board outside the lens, and that would flip it.
     *
     * @param int $adminId
     * @param string $day `Y-m-d`.
     * @return RedirectResponse
     */
    private function journalDoor(int $adminId, string $day): RedirectResponse
    {
        $note = $this->notes->journalOn($adminId, $day);

        if ($note !== null) {
            return redirect($this->noteUrl((int) $note->space_id, (int) $note->id));
        }

        $spaces = app(TaskSpaceService::class);
        $lens = request()->session()->get(RemembersWorkspaceLens::SESSION_KEY);
        $board = (is_numeric($lens) ? $spaces->personalSpaceIn($adminId, (int) $lens) : 0)
            ?: $spaces->personalIdFor($adminId)
            ?: ($spaces->personalSpaceIds($adminId)[0] ?? 0);
        [$path, $extra] = $board === 0 ? ['/notes', []] : $this->readingPath($board);

        return redirect($path . '?' . http_build_query($extra + ['view' => 'notes', 'new' => 1, 'nday' => $day]));
    }

    /**
     * A `Y-m-d` that is a real calendar day, or null.
     *
     * @param mixed $day
     * @return string|null
     */
    private function validDay(mixed $day): ?string
    {
        $parsed = is_string($day) ? \DateTimeImmutable::createFromFormat('!Y-m-d', $day) : false;

        return $parsed !== false && $parsed->format('Y-m-d') === $day ? $day : null;
    }

    /**
     * One note as a file: a `.md`, or a zip when its body names an attachment
     * the reader can see ({@see DataExport::noteDownload()}).
     *
     * GET /notes/{note}/download, and its bearer twin /api/v1/notes/{note}/download;
     * `?format=rtf|docx|odt` answers that instead ({@see DataExport::noteAs()}).
     *
     * ⚠️ READ-GATED EXACTLY LIKE {@see open()}: a note the reader cannot see
     * is a 404. A plain response, never an Inertia page.
     */
    public function download(int $note): BinaryFileResponse
    {
        $export = app(DataExport::class);
        $found = $this->findNoteOr404($note);
        // The export is the column, which trails the room by up to 10 s.
        app(CollabDocs::class)->flush($found);
        $format = request()->query('format');

        return $this->sendExport(is_string($format) && isset(DataExport::NOTE_FORMATS[$format])
            ? $export->noteAs($found, $this->adminId(), $format)
            : $export->noteDownload($found, $this->adminId()));
    }

    /**
     * Every note on one shelf, zipped. GET /notes/folders/{folder}/download, and its
     * bearer twin /api/v1/notes/folders/{folder}/download.
     *
     * ⚠️ READ-GATED LIKE {@see download()}: a shelf the reader cannot see is a 404.
     */
    public function downloadFolder(int $folder): BinaryFileResponse
    {
        return $this->sendExport(app(DataExport::class)->folderZip($this->findFolderOr404($folder), $this->adminId()));
    }

    /**
     * @param array{path: string, name: string, type: string} $file
     */
    private function sendExport(array $file): BinaryFileResponse
    {
        return response()->download($file['path'], $file['name'], ['Content-Type' => $file['type']])->setPrivate()->deleteFileAfterSend(true);
    }

    /**
     * One note, as a post-it: the prose and nothing else.
     *
     * GET /tasks/notes/{note}/card
     *
     * ⚠️ THE SECOND ANSWER TO THE SAME QUESTION {@see open()} ANSWERS, and the
     * difference is where the reader ends up. `open()` resolves an id to a
     * PLACE, which is right for a link somebody was sent; this resolves it to a
     * PANEL the page can lay over what is already on screen — which is what
     * pressing a note on the front page or in a search result now does. Reading
     * a note there used to cost the page you were reading it from: you left
     * Home, read four lines of the rota, and came back to a front page scrolled
     * to the top with the drawer you had open gone.
     *
     * ⚠️ IT ANSWERS WITH THE PANEL'S FACTS AND ITS WORDS, AND NO MARKUP BUT THE
     * PROSE. `resources/js/web/notePostIt/chrome.ts` builds the panel in the
     * browser from the fields below. It used to answer with `html` — the whole
     * of `app.partials.note-postit`, rendered here because the labels are
     * TRANSLATIONS and a box built in script would have printed their keys —
     * and that partial is gone with this round.
     *
     * ⚠️ THE WORDS COME FROM HERE BECAUSE THEY CANNOT COME FROM ANYWHERE ELSE.
     * Six of the panel's ten strings are ROOT-group keys in
     * `lang/{locale}/app.php`, and `php artisan lang:js` emits only the `js`
     * group — so a box built in script and left to ask the browser's
     * translator prints its own key, in every locale. {@see NotePostItChrome}
     * states the whole of it, and the editor's forty ride the same way
     * ({@see RichEditorChrome}).
     *
     * ⚠️ `note.body` IS THE RAW MARKDOWN AND IT IS NOT A DUPLICATE OF
     * `note.html`. The panel draws a HIDDEN `<textarea>` beside the editor,
     * which is the field `web/rich/editor.ts` serialises into on every
     * keystroke and the one the save posts — a host that draws the box and
     * forgets the field gets an editor that formats perfectly and saves
     * nothing. It used to ride inside `html` and would otherwise have nowhere
     * to come from.
     *
     * ⚠️ NO STRING IN THIS ANSWER IS HTML (the flagless reply's `note.html`
     * apart, for a tab that predates `?prose=1`): the browser draws `body`
     * itself, `prose` carrying the names and notes its mentions and `[[…]]`
     * point at. Nothing in it may be written into a document unescaped.
     *
     * ⚠️ A READ, so no `,edit` on the route: a viewer on the board may open a
     * post-it and is handed one with no editor in it. `canWrite` decides which
     * of the two panels is built, and `update()` refuses regardless — this is
     * presentation and must never be the thing enforcing it.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function card(Request $request, int $note): JsonResponse
    {
        $found = $this->findNoteOr404($note);
        $spaceId = (int) $found->space_id;
        $canWrite = $this->access()->canEdit($spaceId, $this->adminId());
        $wiki = new NoteWikiLinks($spaceId, $this->adminId(), (int) $found->id);
        // ⚠️ THE SERVER'S URL. `/tasks/mine` draws the same screen for the
        // reader's own board, which is not something a script could work out —
        // the rule {@see noteUrl()} states.
        $openUrl = $this->noteUrl($spaceId, (int) $found->id);
        $spaceName = $found->space === null ? null : (string) $found->space->name;
        $defaultPostitColour = app(\App\Services\AppearancePreference::class)
            ->forAdmin($this->adminId())['postit_colour'];

        return response()->json([
            'success' => true,
            'note_id' => (int) $found->id,
            // ⚠️ THE TITLE TWICE OVER — it is inside `note` as well — because
            // the page needs it before it has anywhere to put a panel: a
            // second press on a note that is already open raises that post-it
            // rather than drawing another, and the failure message names the
            // note.
            'title' => (string) $found->title,
            // ⚠️ `html` ONLY FOR A TAB THAT PREDATES `?prose=1` (dropped in step 9);
            // the post-it draws `body` itself with `prose`'s names and links.
            'note' => [
                'body' => (string) $found->body,
                'prose' => ProseContext::for([(string) $found->body], $wiki),
            ] + ($request->query->has('prose') ? [] : ['html' => TaskMarkdown::render($found->body, $wiki)]),
            'canWrite' => $canWrite,
            'openUrl' => $openUrl,
            'spaceName' => $spaceName,
            'postitColour' => $found->postit_colour,
            'defaultPostitColour' => $defaultPostitColour,
            // ⚠️ THE PARTIAL UPDATE, the endpoint the note's own editor saves
            // through: it takes only the fields it was SENT, so a post-it
            // posting the prose and — where somebody has just renamed it — the
            // heading leaves the shelf and the labels exactly where they were.
            'saveUrl' => '/notes/' . (int) $found->id . '/update',
            'labels' => NotePostItChrome::labels($defaultPostitColour),
            'rich' => ['labels' => RichEditorChrome::labels()],
        ]);
    }

    /**
     * What the `/` picker inside a note offers.
     *
     * GET /tasks/{space}/notes/link-options?q=words[&not=12]
     *
     * ⚠️ ONE TRIGGER, TWO KINDS, GROUPED. A note points at two things — the
     * work it is about and the other notes it follows on from — and a trigger
     * apiece would be two conventions to teach, two pickers to keep in step
     * and two places to get the escaping wrong. The picker draws a heading per
     * group; the browser knows nothing about what a group means.
     *
     * ⚠️ EACH GROUP IS SCOPED ON ITS OWN TERMS. Both are this board's and are
     * filtered by `visibleTo()`.
     *
     * ⚠️ A READ, so no `,edit` on the route — though a reader who cannot write
     * on the board never sees the box this feeds.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function linkOptions(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $spaceId = (int) $found->id;
        $query = trim((string) $request->query('q', ''));
        // The note being written, which must not be offered as a link to
        // itself — the one row in this answer that is certainly useless.
        $exclude = (int) $request->query('not', 0);

        $groups = [
            [
                'key' => 'tasks',
                'label' => (string) __('app.note_link_tasks'),
                'items' => $this->taskOptions($spaceId, $query),
            ],
            [
                'key' => 'notes',
                'label' => (string) __('app.note_link_notes'),
                'items' => $this->noteOptions($spaceId, $query, $exclude),
            ],
        ];

        return response()->json([
            'success' => true,
            // ⚠️ EMPTY GROUPS ARE DROPPED HERE rather than in the browser: a
            // heading with nothing under it is a heading that says the picker
            // is broken.
            'groups' => array_values(array_filter($groups, static fn (array $g): bool => $g['items'] !== [])),
        ]);
    }

    /**
     * This board's tasks, for the picker.
     *
     * @param int $spaceId
     * @param string $query
     * @return array<int, array<string, mixed>>
     */
    private function taskOptions(int $spaceId, string $query): array
    {
        return Task::visibleTo($this->adminId())
            ->inSpace($spaceId)
            ->when($query !== '', fn ($builder) => $builder->whereRaw(LikeSearch::folded('tasks.title'), [$this->like($query)]))
            // Open work first: a note that links a task is almost always
            // pointing at something still to be done.
            ->orderByRaw('CASE WHEN tasks.completed_at IS NULL THEN 0 ELSE 1 END')
            ->orderByDesc('tasks.id')
            ->limit(self::PICKER_LIMIT)
            ->get(['tasks.id', 'tasks.title', 'tasks.completed_at'])
            ->map(fn (Task $task): array => [
                'title' => (string) $task->title,
                'done' => $task->completed_at !== null,
                // ⚠️ THE LINK IS BUILT HERE, not in the browser. What a link to
                // each kind looks like is the product's decision, and a second
                // spelling of it in JavaScript is a second thing to change the
                // day one of them moves.
                'url' => '/items/' . (int) $task->id . '/open',
            ])->all();
    }

    /**
     * This board's other notes.
     *
     * @param int $spaceId
     * @param string $query
     * @param int $exclude The note being written.
     * @return array<int, array<string, mixed>>
     */
    private function noteOptions(int $spaceId, string $query, int $exclude): array
    {
        return Note::visibleTo($this->adminId())
            ->inSpace($spaceId)
            ->when($exclude > 0, fn ($builder) => $builder->where('id', '!=', $exclude))
            ->when($query !== '', fn ($builder) => $builder->whereRaw(LikeSearch::folded('title'), [$this->like($query)]))
            ->orderByDesc('updated_at')
            ->limit(self::PICKER_LIMIT)
            ->get(['id', 'title'])
            ->map(fn (Note $note): array => [
                'title' => (string) $note->title,
                'done' => false,
                'url' => '/notes/' . (int) $note->id . '/open',
            ])->all();
    }

    /**
     * A LIKE needle with the wildcards the reader typed left as text.
     *
     * ⚠️ ESCAPED. A note called "50% off" is one somebody will look for, and an
     * unescaped `%` matches everything — a picker that quietly answers "all of
     * them".
     *
     * @param string $query
     * @return string
     */
    private function like(string $query): string
    {
        return \App\Support\LikeSearch::contains($query);
    }

    /**
     * A note the signed-in admin may read, or a 404.
     *
     * ⚠️ THE SAME 404-NEVER-403 RULE the rest of the product follows: a note on
     * a board the reader cannot see must be indistinguishable from one that
     * does not exist, or the response confirms the private board is there.
     *
     * @param int $noteId
     * @return Note
     * @throws NotFoundHttpException
     */
    private function findNoteOr404(int $noteId): Note
    {
        $note = Note::visibleTo($this->adminId())->find($noteId);

        if ($note === null) {
            throw new NotFoundHttpException();
        }

        // The workspace follows the row; see ResolvesTaskAccess::findTaskOr404().
        TenantContext::actIn((int) $note->tenant_id);

        return $note;
    }

    /**
     * Which shelf a posted note asked for, making it first where it has to.
     *
     * ⚠️ THE NAME WINS OVER THE ID. The composer's select carries "New folder…"
     * as its own option and reveals a text box beside it; a request carrying
     * both is a reader who typed a name after choosing a shelf, and the thing
     * they typed last is the thing they meant.
     *
     * @param NoteRequest $request
     * @param int $spaceId
     * @return int|null
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function folderFrom(NoteRequest $request, int $spaceId): ?int
    {
        $name = trim((string) ($request->validated('folder_new') ?? ''));

        if ($name !== '') {
            return (int) $this->notes->createFolder($spaceId, $name, $this->adminId())->id;
        }

        $id = (int) ($request->validated('folder_id') ?? 0);

        return $id > 0 ? $id : null;
    }

    /**
     * A folder the signed-in admin may read, or a 404 — the product's rule.
     *
     * @param int $folderId
     * @return NoteFolder
     * @throws NotFoundHttpException
     */
    private function findFolderOr404(int $folderId): NoteFolder
    {
        $folder = NoteFolder::visibleTo($this->adminId())->find($folderId);

        if ($folder === null) {
            throw new NotFoundHttpException();
        }

        // The workspace follows the row; see ResolvesTaskAccess::findTaskOr404().
        TenantContext::actIn((int) $folder->tenant_id);

        return $folder;
    }

    /**
     * The board's own path, which every link on this page is built from.
     *
     * ⚠️ ONE SPELLING. Four places used to write `'/' . $spaceId` and the
     * pager needs a fifth; a page whose pager and whose switcher disagree about
     * where the board is is a page that loses its filters on Next.
     *
     * ⚠️ THE NUMBERED FORM, WITHOUT THE NAME SLUG, AND DELIBERATELY. This is
     * what the page's forms and fetches are built from; the slug is decoration
     * that {@see SpacePath::id()} throws away, so adding it here would put the
     * board's name into every POST body's action for no gain. `$spaceUrl`
     * above — where the page LIVES — is the one that carries it.
     *
     * @param int $spaceId
     * @return string
     */
    private function spacePath(int $spaceId): string
    {
        return SpacePath::for($spaceId);
    }

    /**
     * Which workspace each board in a span belongs to, by name.
     *
     * ⚠️ NAMES THE READER IS IN, AND THAT IS THE ACCESS CHECK. `Workspaces::names()`
     * reads `app.tenant_ids` — the membership list `TenantContext::apply()`
     * wrote out of `tenant_users` — so a board whose tenant is not one of theirs
     * gets no name and draws none, rather than leaking what a workspace they do
     * not belong to is called.
     *
     * @param array<int, int> $spaceIds
     * @return array<int, string> Board id => workspace name.
     */
    private function workspaceOf(array $spaceIds): array
    {
        $names = Workspaces::names();

        if (!Workspaces::several($names)) {
            return [];
        }

        $out = [];

        // access-checked: the caller resolved every board in the span, and the
        // names come from this reader's own membership list.
        foreach (Space::query()->whereIn('id', $spaceIds)->pluck('tenant_id', 'id') as $id => $tenantId) {
            $name = $names[(int) $tenantId] ?? null;

            if ($name !== null) {
                $out[(int) $id] = (string) $name;
            }
        }

        return $out;
    }

    /**
     * "Workspace · Space", or the bare space name where there is only one
     * workspace to tell apart — {@see NotesIndex}'s deleted `heading()`,
     * moved here for `/notes`' rows and shelves. Unlike {@see workspaceOf()}
     * this still answers a label with ONE workspace but SEVERAL boards in
     * it, because "Groceries" on one board and "Groceries" on another need
     * telling apart even when there is only one workspace to name.
     *
     * ⚠️ EMPTY FOR A SPAN OF ONE. A single board is the screen's whole
     * reading scope — there is nothing beside it to tell it apart FROM —
     * and a label on every row of a board page that is not spanning
     * anything would be a workspace/board name repeated down the entire
     * list for no reason.
     *
     * @param array<int, int> $spaceIds
     * @return array<int, string> Board id => label.
     */
    private function boardLabelsOf(array $spaceIds): array
    {
        if (count($spaceIds) < 2) {
            return [];
        }

        $names = Workspaces::names();
        $several = Workspaces::several($names);
        $out = [];

        // access-checked: every id here was already resolved into the
        // caller's own visible span.
        foreach (Space::query()->whereIn('id', $spaceIds)->get(['id', 'name', 'tenant_id']) as $space) {
            $workspace = $several ? ($names[(int) $space->tenant_id] ?? null) : null;

            $out[(int) $space->id] = $workspace === null
                ? (string) $space->name
                : $workspace . ' · ' . $space->name;
        }

        return $out;
    }

    /**
     * The boards a new note may be written on under `/notes` — every span
     * board this reader may EDIT, not merely see.
     *
     * ⚠️ ONE {@see TaskAccessService::rolesIn()} CALL, NEVER ONE `canEdit()`
     * PER BOARD — {@see NotesIndex}'s deleted `picker()` made the same call.
     *
     * ⚠️ `workspace`/`tenantId`/`personal`, NOT A FLATTENED "Workspace · Space"
     * STRING — the picker groups by workspace and pins the personal board
     * above every heading, the same shape `SpaceController::quickAddBoards()`
     * answers `/quick-add/boards` with. `boardLabelsOf()`'s own flattened
     * label is still what a NOTE ROW and a shelf heading print (`noteWorkspaces`
     * below); this is the composer's OWN list, and it needs the parts kept
     * apart rather than joined.
     *
     * @param array<int, int> $span
     * @param int $spaceId The anchor board, offered first.
     * @return array<int, array{id: int, name: string, workspace: string|null, tenantId: int|null, personal: bool}>
     */
    private function composeBoardsForIndex(array $span, int $spaceId): array
    {
        $roles = $this->access()->rolesIn($span, $this->adminId());
        $editable = [];

        foreach ($span as $boardId) {
            $role = $roles[$boardId] ?? null;

            if (in_array($role, [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_OWNER], true)) {
                $editable[] = $boardId;
            }
        }

        // ⚠️ ONE EDITABLE BOARD IS NO PICKER AT ALL — {@see composeBoards()}'s
        // own rule for the same reason.
        if (count($editable) < 2) {
            return [];
        }

        $names = Workspaces::names();
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($this->adminId());
        $out = [];

        // access-checked: every id here was already resolved into the
        // caller's own visible span.
        foreach (Space::query()->whereIn('id', $editable)->get(['id', 'name', 'tenant_id']) as $space) {
            $personal = in_array((int) $space->id, $personalIds, true);

            $out[] = [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
                // ⚠️ NEVER A HEADING FOR THE PERSONAL BOARD — see this
                // method's own docblock.
                'workspace' => $personal ? null : ($names[(int) $space->tenant_id] ?? null),
                'tenantId' => $personal ? null : (int) $space->tenant_id,
                'personal' => $personal,
            ];
        }

        // ⚠️ THE ANCHOR'S OWN WORKSPACE NEXT, AFTER THE PERSONAL GROUP —
        // `groupBoards()`'s own "preferred" rule, ported: the workspace the
        // reader is already looking at is offered without scrolling for it.
        $anchorWorkspace = null;

        foreach ($out as $board) {
            if ($board['id'] === $spaceId && !$board['personal']) {
                $anchorWorkspace = $board['workspace'];
                break;
            }
        }

        usort($out, static function (array $a, array $b) use ($spaceId, $anchorWorkspace): int {
            if ($a['personal'] !== $b['personal']) {
                return $a['personal'] ? -1 : 1;
            }

            if (!$a['personal'] && $a['workspace'] !== $b['workspace']) {
                $aPreferred = $a['workspace'] === $anchorWorkspace;
                $bPreferred = $b['workspace'] === $anchorWorkspace;

                if ($aPreferred !== $bPreferred) {
                    return $aPreferred ? -1 : 1;
                }
            }

            if ($a['id'] === $spaceId || $b['id'] === $spaceId) {
                return $a['id'] === $spaceId ? -1 : 1;
            }

            return strcasecmp($a['name'], $b['name']);
        });

        return $out;
    }

    /**
     * The boards a new note may be written on, in the order they are offered.
     *
     * ⚠️ THE READER'S OWN PERSONAL BOARDS AND NOTHING ELSE — the span the list
     * was built from, which My tasks resolved through `personalSpaceIds()`. One
     * per workspace, named by the workspace, because a reader has one "My
     * tasks" per workspace and the name of the board is the same word four
     * times over.
     *
     * ⚠️ THE ACTIVE WORKSPACE FIRST, and it is what the composer opens on: a
     * create with no choice made lands exactly where every other create on this
     * page lands, so the picker changes nothing for a reader who ignores it.
     *
     * ⚠️ EVERY ROW HERE IS A PERSONAL BOARD — one per workspace, named by the
     * workspace rather than joined into a "Workspace · Space" string — so
     * `workspace` is always `null` and `personal` always `true`: there is no
     * heading to draw them under, the same "no heading for the personal
     * board" rule {@see composeBoardsForIndex()} states at length.
     *
     * @param array<int, int> $span
     * @param int $spaceId The board the page arranges.
     * @return array<int, array{id: int, name: string, workspace: string|null, tenantId: int|null, personal: bool}>
     */
    private function composeBoards(array $span, int $spaceId): array
    {
        $names = $this->workspaceOf($span);

        // ⚠️ ONE UNNAMED BOARD IS NO PICKER AT ALL. workspaceOf() answers empty
        // for a reader in one workspace and drops any board whose tenant is not
        // in their membership list, so a picker built from it can be shorter
        // than the span — and a list of one is a control that offers the reader
        // what they already have.
        if (count($names) < 2) {
            return [];
        }

        $out = [];

        foreach ($span as $boardId) {
            if (isset($names[$boardId])) {
                $out[] = [
                    'id' => (int) $boardId,
                    'name' => (string) $names[$boardId],
                    'workspace' => null,
                    'tenantId' => null,
                    'personal' => true,
                ];
            }
        }

        usort($out, static function (array $a, array $b) use ($spaceId): int {
            if ($a['id'] === $spaceId || $b['id'] === $spaceId) {
                return $a['id'] === $spaceId ? -1 : 1;
            }

            return strcasecmp($a['name'], $b['name']);
        });

        return $out;
    }

    /**
     * Where a note is read.
     *
     * ⚠️ THROUGH readingPath(), SO A WRITE ON YOUR OWN BOARD COMES BACK TO MY
     * TASKS. Every form on the notes screen posts to a numbered route and is
     * redirected by one of these; built on the numbered path alone, saving a
     * note from `/tasks/mine?view=notes` landed the reader on
     * `/tasks/{id}?view=notes` — the same screen, but with a switcher whose
     * Board tab is now the personal board's own page rather than My tasks. The
     * reader lost the work assigned to them elsewhere by pressing Save.
     *
     * @param int $spaceId
     * @param int $noteId 0 for the list with nothing selected.
     * @return string
     */
    private function noteUrl(int $spaceId, int $noteId): string
    {
        $parameters = ['view' => 'notes'];

        if ($noteId > 0) {
            $parameters['note'] = $noteId;
        }

        [$path, $extra] = $this->readingPath($spaceId);

        return $path . '?' . http_build_query($extra + $parameters);
    }

    /**
     * Where a board's notes are READ, which is not always where they live.
     *
     * The reader's own board is the one board in the product with two paths, and
     * `/notes` is the canonical one now — `/mine`'s own claim to that word, "the
     * reader's own board is the one whose URL nobody should have to learn",
     * moved with it (see {@see \App\Http\Controllers\MyTasksController::mine()},
     * which redirects `?view=notes` there instead of drawing it itself). Both
     * paths still draw the identical notes screen, so answering with the
     * canonical one is never a move to a different place.
     *
     * ⚠️ THE ACTING ADMIN'S OWN PERSONAL BOARDS, AND NOTHING ELSE — a TEAM
     * board this reader can see (even every board, under `/notes`' own span)
     * still answers with its numbered path. `/notes` is where somebody looks
     * for THEIR notes; a note on a colleague's board that happens to be
     * reachable from that span is not "theirs" in the sense this redirect
     * means, and widening it to "any visible board" walked every write there
     * off the board it was made on.
     *
     * ⚠️ THE LENS MUST NOT SWALLOW THE NOTE. `/notes` with no `?workspace=`
     * re-applies whatever workspace {@see \App\Http\Middleware\RemembersWorkspaceLens}
     * still has in session — a reader who last narrowed to Beta, then wrote a
     * note on their Alpha personal board, would land back on `/notes` with
     * Beta still remembered, Alpha excluded from the span, and `$selected`
     * resolving to null. `?workspace=` is added, but ONLY when the remembered
     * lens would actually exclude this board's own tenant — an unset or
     * already-matching lens needs nothing added.
     *
     * ⚠️ IT NEVER THROWS AND NEVER 404s. It is called on the way OUT of a write
     * that already succeeded, so a space that has since gone falls back to the
     * numbered path rather than turning a saved note into an error page.
     *
     * @param int $spaceId
     * @return array{0: string, 1: array<string, mixed>} The path, and any
     *         extra query parameters `noteUrl()` must merge in (never both a
     *         `?` on the path AND one appended after it).
     */
    private function readingPath(int $spaceId): array
    {
        $adminId = $this->adminId();

        if ($adminId < 1) {
            return [$this->spacePath($spaceId), []];
        }

        // ⚠️ ASKED THIS WAY ROUND ON PURPOSE. Reading `personal_user_id` off
        // the space being written to would be an unscoped read of a row this
        // reader may not own — the thing TaskQueryScopeTest exists to stop, and
        // it caught exactly that here. Asking "which space is MINE" instead can
        // only ever return the caller's own.
        //
        // ⚠️ THE WAIVER MARKER MUST BE THE LINE BEFORE THE QUERY. The detector
        // waives the first statement after it and nothing else, so a `$mine =`
        // above with the read on the next line spends the waiver on the
        // assignment and reports the read.
        //
        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition — this reads no space anybody else can own. The
        // same read, with the same reasoning, as TaskSpaceService::findPersonal().
        // ⚠️ ANY OF THEM. A personal board is per workspace and `/notes`
        // is one page across all of them, so a note on any personal board
        // goes home there.
        $mine = Space::where('personal_user_id', $adminId)->pluck('id')->map(fn ($id): int => (int) $id)->all();

        if (!in_array($spaceId, $mine, true)) {
            return [$this->spacePath($spaceId), []];
        }

        $request = request();
        $remembered = $request === null ? null : $request->session()->get(RemembersWorkspaceLens::SESSION_KEY);

        if (!is_numeric($remembered)) {
            return ['/notes', []];
        }

        $tenantId = (int) (Space::where('id', $spaceId)->value('tenant_id') ?? 0);

        return (int) $remembered === $tenantId
            ? ['/notes', []]
            : ['/notes', ['workspace' => $tenantId]];
    }

    /**
     * Turn a broken invariant into somewhere to be.
     *
     * ⚠️ NOT `ruleBroken()`, WHICH ANSWERS JSON WITH A 422 — the same reasoning
     * `refused()` gives: these are browser forms, and a JSON body would be
     * rendered to the reader as a page of text where they expected their note.
     *
     * @param TaskRuleViolation $e
     * @param int $spaceId
     * @return RedirectResponse
     */
    private function broken(TaskRuleViolation $e, int $spaceId): RedirectResponse
    {
        return redirect($this->noteUrl($spaceId, 0))->withErrors(['note' => $e->getMessage()]);
    }

    /**
     * Turn a refusal into somewhere to be.
     *
     * ⚠️ NOT `denied()`, WHICH ANSWERS JSON. These are browser forms: a 403
     * body would be rendered as a page of text where the reader expects their
     * note. Somebody who cannot see the board at all still gets the 404 that
     * trait raises, because that is a disclosure question rather than a
     * presentation one.
     *
     * @param TaskAccessDenied $e
     * @param int $spaceId
     * @return RedirectResponse
     * @throws NotFoundHttpException
     */
    private function refused(TaskAccessDenied $e, int $spaceId): RedirectResponse
    {
        if (!$e->hadAnyRole) {
            throw new NotFoundHttpException();
        }

        return redirect($this->noteUrl($spaceId, 0))->withErrors(['note' => $e->getMessage()]);
    }
}
