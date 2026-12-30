<?php

namespace App\Services;

use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\Space;
use App\Services\EditorEngine;
use App\Support\SpacePath;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\ViewErrorBag;
use Inertia\Inertia;

/**
 * The `?view=notes` screen's own sentences, rows and hrefs — every scalar
 * `resources/js/web/screens/App/Notes.tsx` draws, read once here instead of
 * being decided a second time in a Blade `@php` block.
 *
 * See `scratchpad/notes-props-contract.md` §3 for the contract this builds,
 * key for key — {@see App\Services\SearchScreen} (page 6) is this class's
 * model: one static entry point, resolving collaborators through the
 * container rather than carrying them as constructor state.
 *
 * ⚠️ `for()` DOES NO QUERY OF ITS OWN, exactly as `SearchScreen::for()`
 * does not. `NoteController::forSpace()` keeps every query it runs today —
 * the folders, the two note queries, the groups, the selected note — and
 * this class only re-shapes what it is handed into the wire the screen
 * reads.
 *
 * ⚠️ THE EDITOR'S CHROME IS PROPS NOW, NOT RENDERED BLADE.
 * `resources/js/web/rich/chrome.ts` builds it in the browser — a line-by-line
 * port of `app.partials.rich-editor`, which is deleted now that the post-it
 * builds its box too — so `editor.chrome` is this box's own arguments and
 * `editor.labels` is the
 * forty words the partial used to resolve for itself. {@see RichEditorChrome}
 * says why those words cannot be looked up in the browser.
 *
 * ⚠️ `richHtml` IS NEVER PASSED HERE. It is the chrome's INPUT, not its
 * output — the contract's §3.4 correction — so `chrome` is seeded EMPTY (the
 * toolbar, the `/` menu, the link panel, none of it depending on which note
 * is open) and `prose` + `markdown` carry the note's own body separately, for the
 * container to inject into the contenteditable without re-mounting the chrome
 * every time the reader opens a different note.
 *
 * @package App\Services
 */
final class NotesScreen
{
    /**
     * Everything `NotesProps` names, from what `forSpace()` already computed.
     *
     * @param Request $request
     * @param Space $found The board this screen arranges.
     * @param int $adminId
     * @param string|null $basePath Where the page's own links point — `/mine`
     *        under My tasks, `/notes` under the span-every-board index page,
     *        the board's numbered path otherwise.
     * @param string $spaceUrl Where this page LIVES — `$basePath` or
     *        `SpacePath::for($spaceId, $name)`.
     * @param string $spaceRoot The board's numbered path, which every
     *        ENDPOINT (not every link) is built from.
     * @param array<string, mixed> $boardQuery What the board put in the query
     *        string, carried through untouched.
     * @param bool $bareUrlClaimed Whether a bare board URL would answer with
     *        something other than the board — see `ViewPreference::claimsBareUrl()`.
     * @param bool $canWrite
     * @param bool $spansWorkspaces Whether this list reads more than one board
     *        (My tasks, spanning the reader's own boards).
     * @param bool $canDrag
     * @param TaskNoteFilters $filters
     * @param TaskNoteSort $sort
     * @param Collection<int, NoteFolder> $folders The reading scope's shelves —
     *        every board in the span under My tasks.
     * @param Collection<int, NoteFolder> $writeFolders The ACTIVE board's own
     *        shelves — what a row's "Move to" and the globals may offer.
     * @param Collection<int, NoteFolder> $composeFolders Every board's shelves
     *        under a span, the active board's otherwise — what the composer's
     *        picker may file into.
     * @param Collection<int, \App\Models\Label> $labels The reading scope's
     *        vocabulary.
     * @param Collection<int, \App\Models\Label> $writeLabels The active
     *        board's own vocabulary.
     * @param array<int, array{id: int, name: string}> $editors
     * @param array{rows: Collection<int, Note>, counts: array<string, int>, limits: array<string, int>} $notes
     *        {@see \App\Services\TaskNoteService::shelves()}, pinned notes excluded.
     * @param Collection<int, Note> $pinnedNotes The pinned strip, never paged.
     * @param array{unfiled: Collection<int, Note>, folders: array<int, array{folder: NoteFolder, notes: Collection<int, Note>}>} $groups
     * @param Note|null $selected The note being read or edited, resolved
     *        against this board already.
     * @param array|null $selectedProse `ProseContext::for()` of `$selected->body`
     *        with the note's own board's wiki resolver, or null when nothing is selected.
     * @param bool $writing The composer is open for a new note.
     * @param bool $editing `$selected` is being drawn as its own editor.
     * @param NoteFolder|null $renamingFolder The shelf whose heading is a form.
     * @param array<int, array{id: int, name: string, workspace: string|null, tenantId: int|null, personal: bool}> $noteComposeBoards
     * @param int $writeSpaceId The board a write from this page lands on.
     * @param array<int, string> $noteWorkspaces Board id => workspace name.
     * @param int $noteCount Every shelf's count plus the strip's.
     * @param string|null $journalDay `Y-m-d` when the composer is for that day's note
     *        (`NoteController::forSpace()` has checked the board is the reader's own).
     * @param string $journalBody The "Daily" template's body the day composer starts with.
     * @return array<string, mixed> NotesProps.
     */
    public static function for(
        Request $request,
        Space $found,
        int $adminId,
        ?string $basePath,
        string $spaceUrl,
        string $spaceRoot,
        array $boardQuery,
        bool $bareUrlClaimed,
        bool $canWrite,
        bool $spansWorkspaces,
        bool $canDrag,
        TaskNoteFilters $filters,
        TaskNoteSort $sort,
        Collection $folders,
        Collection $writeFolders,
        Collection $composeFolders,
        Collection $labels,
        Collection $writeLabels,
        array $editors,
        array $notes,
        Collection $pinnedNotes,
        array $groups,
        ?Note $selected,
        ?array $selectedProse,
        bool $writing,
        bool $editing,
        ?NoteFolder $renamingFolder,
        array $noteComposeBoards,
        int $writeSpaceId,
        array $noteWorkspaces,
        int $noteCount,
        ?string $journalDay = null,
        string $journalBody = '',
    ): array {
        $spaceId = (int) $found->id;
        $notesArePrivate = $found->isPersonal();
        // ⚠️ THE SHARE PANEL'S TWO FACTS, RESOLVED ONCE. `canShare` is the
        // board OWNER — publishing is not arranging — and the publication is
        // read only for the note actually open: a list of twenty-five notes
        // asking "are you shared" twenty-five times is twenty-five queries for
        // an answer nobody is reading.
        // ⚠️ A PERSONAL BOARD MAY NOW SHARE A NOTE, and this used to be the
        // one board that could not. `NotePublication` refused one, so offering
        // the control there threw `TaskRuleViolation` straight out of a GET
        // and the notes screen answered 500 — measured by
        // `MyTasksNotesSpanWorkspacesTest`, which opens a note on exactly that
        // board. The refusal is gone (a whole personal BOARD still cannot be
        // published; one note out of it can), so the gate is the role alone.
        //
        // ⚠️ ASKED OF THE SELECTED NOTE'S BOARD, NOT THE SCREEN'S. Under
        // `/mine` the two are different boards: the screen names one personal
        // board while the span reaches every one of them, so asking the
        // screen's board whether this reader may publish answers about a board
        // the note is not on. `NotePublication` resolves the note's own board
        // when the write arrives, so a screen that gated on the other one
        // would draw a control the server then refused.
        // ⚠️ ONE QUERY FOR THE WHOLE LIST, and it answers for the pinned strip
        // too. Which notes are readable from the open web — by their own
        // publication or through a shared folder — is what the globe on each
        // row is drawn from, and a lookup per row would be forty queries for a
        // page of forty notes.
        $onPage = $pinnedNotes->concat($notes['rows']);
        $publicNotes = app(NotePublication::class)->publicNoteIds(
            // Every board the rows on this page actually come from — one on a
            // board screen, several under `/mine`. Taken from the rows rather
            // than passed in, so it cannot drift from what is drawn.
            $onPage->map(static fn (Note $one): int => (int) $one->space_id)->unique()->values()->all(),
            $onPage->map(static fn (Note $one): int => (int) $one->id)->all(),
            $onPage->mapWithKeys(static fn (Note $one): array => [
                (int) $one->id => $one->folder_id === null ? null : (int) $one->folder_id,
            ])->all()
        );

        $canShare = app(TaskAccessService::class)->canManageSpace(
            $selected === null ? $spaceId : (int) $selected->space_id,
            $adminId
        );
        $shareOnSelected = null;

        if ($canShare && $selected !== null && !$writing) {
            $row = app(NotePublication::class)->forNote((int) $selected->id, $adminId);
            $shareOnSelected = $row === null
                ? null
                : \App\Http\Controllers\NoteShareController::payload($row);
        }

        // ⚠️ WHICH SHELVES ARE PUBLISHED, ONCE, FOR EVERY BOARD ON THIS PAGE.
        // It answers three questions now — the warning on the filing row, the
        // warning on the composer's own picker, and whether a folder heading
        // draws a share control — and one query answers all three. It used to
        // be asked inside the `pane()` call for the WRITE board alone, which
        // was already too narrow the moment the composer offered a span's
        // shelves: a shelf on another of the reader's boards is one a note can
        // be filed into from here, and it was being reported as private.
        //
        // ⚠️ THE BOARDS ARE TAKEN OFF THE SHELVES THEMSELVES, not passed in,
        // so this set cannot drift from what is drawn — the rule `$publicNotes`
        // above follows for its rows.
        //
        // ⚠️ PLAIN ARRAYS, NOT A COLLECTION CHAIN. These three are Eloquent
        // collections, and `Collection::unique()` on one asks every entry for
        // `getKey()` — mapping models to ints and then calling it is a
        // `Call to a member function getKey() on int`, a 500 on the page's
        // first render.
        $folderBoardIds = [$writeSpaceId > 0 ? $writeSpaceId : $spaceId];

        foreach ([$folders, $writeFolders, $composeFolders] as $shelves) {
            foreach ($shelves as $shelf) {
                $folderBoardIds[] = (int) $shelf->space_id;
            }
        }

        $sharedFolders = app(NotePublication::class)->sharedFolderIds(
            array_values(array_unique($folderBoardIds))
        );

        // ⚠️ ONE ROLE LOOKUP PER BOARD, MEMOISED — `TaskAccessService::roleIn()`
        // caches per (board, reader) for the request, and this keeps the
        // intent visible: a folder heading asks about the FOLDER's own board,
        // and under a span that is not the screen's. The same correction
        // `$canShare` above carries for the open note.
        $access = app(TaskAccessService::class);
        $manages = [];
        $mayManage = static function (int $board) use ($access, $adminId, &$manages): bool {
            return $manages[$board] ??= $access->canManageSpace($board, $adminId);
        };

        // ⚠️ A ROW OR A SHELF'S OWN BOARD, NEVER THE SCREEN'S — the same
        // correction `$mayManage` above states, for the same reason: under a
        // span the anchor board's `$canWrite` answers nothing about a row or
        // a shelf that lives on a DIFFERENT one. Memoised per board, and — on
        // `/notes` — a cache HIT for every board already in the reader's own
        // span: `NoteController::composeBoardsForIndex()` already primed
        // `TaskAccessService`'s per-(board, reader) cache with one batched
        // `rolesIn()` call before this method ever runs (it is `scoped()`,
        // one instance for the whole request — `TasksServiceProvider.php`).
        // So this costs one query per DISTINCT board this page draws that is
        // NOT already in that span (a board page, `/mine`), never one per row.
        $editableBoards = [];
        $mayEditBoard = static function (int $board) use ($access, $adminId, &$editableBoards): bool {
            return $editableBoards[$board] ??= $access->canEdit($board, $adminId);
        };

        // ⚠️ THE ADDRESS IS A CREDENTIAL, SO THIS IS GATED AND `sharedFolderIds()`
        // IS NOT. That method answers "is this shelf public", which everybody
        // who can file a note has to know; this one carries the token, the
        // passphrase state and when it was last opened, which only somebody who
        // may decide about the folder may see.
        //
        // ⚠️ ONE QUERY FOR EVERY PUBLISHED SHELF ON THE PAGE, never
        // `NotePublication::forFolder()` per heading — that is a lookup per row,
        // which is the trap the note panel avoids by reading its publication
        // for the OPEN note only. Nothing is read at all on the ordinary page,
        // where no shelf is published: `$sharedFolders` has already said so.
        //
        // ⚠️ AND `published_notes` IS UNPROTECTED (Category D), so the board is
        // named by hand twice over: in the query, and again when a row is
        // matched to the shelf it belongs to. A folder id is globally unique,
        // and a row whose `space_id` is not that folder's own board is dropped
        // rather than drawn.
        $folderShares = [];
        $wantedShelves = [];

        foreach ($groups['folders'] as $one) {
            $shelf = $one['folder'];

            if (array_key_exists((int) $shelf->id, $sharedFolders) && $mayManage((int) $shelf->space_id)) {
                $wantedShelves[(int) $shelf->id] = (int) $shelf->space_id;
            }
        }

        if ($wantedShelves !== []) {
            try {
                $rows = \App\Models\PublishedNote::query()
                    ->whereIn('space_id', array_values(array_unique($wantedShelves)))
                    ->whereIn('folder_id', array_keys($wantedShelves))
                    ->get();

                foreach ($rows as $row) {
                    $shelfId = (int) $row->folder_id;

                    if (($wantedShelves[$shelfId] ?? 0) !== (int) $row->space_id) {
                        continue;
                    }

                    $folderShares[$shelfId] = \App\Http\Controllers\NoteShareController::payload($row);
                }
            } catch (\Throwable $e) {
                // Degrades like every read on this table: the heading loses the
                // state of its publication, never the page its notes.
                report($e);
            }
        }

        // ⚠️ HOISTED, exactly as `notes.blade.php`'s own `$notesQuery` is: every
        // row, every picker option and both forms below build on the same base,
        // and a second idea of what rides along is how one of them comes to
        // clear a filter nothing asked it to.
        // ⚠️ AND EACH SHELF'S DEPTH, only where it is past the first chunk,
        // so a row opened, Back and a refresh all keep what Show more loaded.
        $depths = array_filter(
            $notes['limits'],
            static fn (int $limit): bool => $limit > TaskNoteService::SHELF_CHUNK
        );
        $notesState = array_merge(
            $filters->toQuery(),
            $sort->isManual() ? [] : ['nsort' => $sort->toQuery()],
            $depths === [] ? [] : ['nshow' => $depths]
        );

        $notesQuery = static function (array $extra) use ($spaceUrl, $boardQuery, $notesState): string {
            $parameters = array_filter(
                array_merge($boardQuery, ['view' => 'notes'], $notesState, $extra),
                static fn ($value): bool => $value !== null && $value !== ''
            );

            return $spaceUrl . '?' . http_build_query($parameters);
        };

        // A shelf's foot: Show N more, or at the cap a sentence with no link.
        $more = static function (string $key) use ($notes, $depths, $notesQuery, $selected, $writing, $journalDay): ?array {
            $count = $notes['counts'][$key] ?? 0;
            $loaded = $notes['limits'][$key] ?? 0;

            if ($loaded >= $count) {
                return null;
            }

            if ($loaded >= TaskNoteService::SHELF_CAP) {
                return ['label' => __('app.notes_show_rest'), 'href' => null];
            }

            $step = min(TaskNoteService::SHELF_CHUNK, $count - $loaded, TaskNoteService::SHELF_CAP - $loaded);

            return [
                'label' => trans_choice('app.notes_show_more', $step, ['count' => $step]),
                // The open note and the composer ride along: Show more must not close what is being read or written.
                'href' => $notesQuery(['nshow' => array_merge($depths, [$key => $loaded + $step]), 'note' => $selected?->id, 'new' => $writing ? 1 : null, 'nday' => $writing ? $journalDay : null]),
            ];
        };

        $sortNames = self::sortNames();

        $folderNames = [];

        foreach ($folders as $folderOption) {
            // Indented by level (D4): the picker lists the tree depth-first.
            $folderNames[(string) $folderOption->id] = str_repeat("\u{2003}", $folderOption->depth) . (string) $folderOption->name;
        }

        $editorNames = [];

        foreach ($editors as $editorOption) {
            $editorNames[(string) $editorOption['id']] = (string) $editorOption['name'];
        }

        $labelNames = [];

        foreach ($labels as $labelOption) {
            $labelNames[(string) $labelOption->id] = (string) $labelOption->name;
        }

        $folderChosen = $filters->unfiled
            ? TaskNoteFilters::UNFILED
            : ($filters->folderId === null ? '' : (string) $filters->folderId);
        $editorChosen = $filters->editorId === null ? '' : (string) $filters->editorId;
        $labelChosen = $filters->labelId === null ? '' : (string) $filters->labelId;

        $folderCount = count($groups['folders']);

        $listGroups = [];

        if ($groups['unfiled']->isNotEmpty() || ($canDrag && $folders->isNotEmpty())) {
            $listGroups[] = self::noteGroup(
                'unfiled',
                null,
                $folders->isEmpty() ? null : __('app.notes_unfiled'),
                'fas fa-inbox',
                $groups['unfiled'],
                null,
                $canDrag,
                null,
                $canWrite,
                $folderCount,
                $notesQuery,
                $noteWorkspaces,
                $writeSpaceId,
                $selected?->id,
                $renamingFolder?->id,
                $publicNotes,
                false,
                null,
                false,
                $mayEditBoard,
                $filters->search,
                count: $notes['counts']['unfiled'] ?? 0,
                more: $more('unfiled')
            );
        }

        // Whether ANY heading on this page may be shared — what decides
        // whether the panel's words are worth sending at all.
        $canShareAFolder = false;

        foreach ($groups['folders'] as $one) {
            $folder = $one['folder'];
            // ⚠️ THE FOLDER'S OWN BOARD, NOT THE SCREEN'S — the same
            // correction `$canShare` carries for the open note. Under a span
            // this list draws shelves from several boards, and the reader may
            // own one and merely edit the next.
            $folderCanShare = $mayManage((int) $folder->space_id);
            $canShareAFolder = $canShareAFolder || $folderCanShare;
            // ⚠️ THE SHELF'S OWN BOARD, NOT THE SCREEN'S — the same
            // correction `$folderCanShare` above makes for publishing: under a
            // span this shelf may belong to a board the reader can only VIEW,
            // and the screen's `$canWrite` (the anchor's) would draw a
            // rename/delete control that 403s the moment it is pressed.
            $folderCanWrite = $mayEditBoard((int) $folder->space_id);

            $listGroups[] = self::noteGroup(
                'folder-' . $folder->id,
                (int) $folder->id,
                (string) $folder->name,
                'fas fa-folder',
                $one['notes'],
                $folder,
                $canDrag,
                $noteWorkspaces[(int) $folder->space_id] ?? null,
                $folderCanWrite,
                $folderCount,
                $notesQuery,
                $noteWorkspaces,
                $writeSpaceId,
                $selected?->id,
                $renamingFolder?->id,
                $publicNotes,
                $folderCanShare,
                // Public or not is `$sharedFolders`' answer, for everybody; the
                // publication ITSELF only reaches somebody who may decide about
                // it, which is why the two are separate lookups.
                $folderCanShare ? ($folderShares[(int) $folder->id] ?? null) : null,
                array_key_exists((int) $folder->id, $sharedFolders),
                $mayEditBoard,
                $filters->search,
                // D4: public because a folder above it is — said, not offered.
                $folder->parent_id !== null && array_key_exists((int) $folder->parent_id, $sharedFolders)
                    ? __('app.share_folder_via_parent')
                    : null,
                count: $notes['counts']['folder-' . $folder->id] ?? 0,
                more: $more('folder-' . $folder->id)
            );
        }

        $pinnedGroup = $pinnedNotes->isEmpty() ? null : self::noteGroup(
            'pinned',
            null,
            __('app.notes_pinned'),
            'fas fa-thumbtack',
            $pinnedNotes,
            null,
            false,
            null,
            $canWrite,
            $folderCount,
            $notesQuery,
            $noteWorkspaces,
            $writeSpaceId,
            $selected?->id,
            $renamingFolder?->id,
            $publicNotes,
            false,
            null,
            false,
            $mayEditBoard,
            $filters->search
        );

        $listEmpty = ($noteCount === 0 && $groups['folders'] === [])
            ? [
                'title' => $filters->isNarrowed()
                    ? __('app.notes_empty_search')
                    : ($notesArePrivate ? __('app.notes_personal_empty') : __('app.notes_empty')),
                'hint' => $filters->isNarrowed()
                    ? null
                    : ($notesArePrivate ? __('app.notes_personal_empty_hint') : __('app.notes_empty_hint')),
            ]
            : null;

        // ⚠️ `show`/`hide` — hint.js's fix round. `app.partials.hint` puts BOTH
        // labels on the button as `data-hint-show`/`data-hint-hide` and swaps
        // the accessible name between them; the module has no default of its
        // own, so a hint shipped without them opens with no name at all.
        $listHint = ($canDrag && ($noteCount > 1 || $folders->isNotEmpty()))
            ? [
                'key' => 'notes',
                'text' => __('app.notes_drag_hint'),
                'show' => __('app.hint_show'),
                'hide' => __('app.hint_hide'),
            ]
            : null;

        $dragNotice = ($canWrite && !$canDrag && $noteCount > 0)
            ? ($spansWorkspaces
                ? __('app.notes_spanned_no_drag')
                : ($sort->isManual()
                    ? __('app.notes_filtered_no_drag')
                    : __('app.notes_sorted_no_drag', ['order' => $sortNames[$sort->key] ?? ''])))
            : null;

        // ⚠️ EVERY ERROR, NOT ONLY THE `note` KEY — `notes.blade.php:663`'s own
        // correction, carried over to the wire. A form request that refuses
        // `body` for being too long redirects back with the message under THAT
        // name, and a page reading one key drew nothing: the reader pressed
        // Save on a pasted document, landed back on the composer with their
        // text intact and no reason given. `$errors` is Blade's shared
        // variable; on an Inertia response nothing shares it, so it is read
        // straight off the session the same way `ShareErrorsFromSession`
        // does — `withErrors()` flashes a `ViewErrorBag` there, never a bare
        // `MessageBag`.
        $errorBag = $request->session()->get('errors');
        $refusal = ($errorBag instanceof ViewErrorBag && $errorBag->any())
            ? $errorBag->first()
            : null;

        // ⚠️ `/notes` IS A TOP-LEVEL PAGE, NOT A BOARD — no identity chips, no
        // access popover, no chevron back to a board, and no view switcher
        // (a span has no "Board"/"List"/… to switch to). `kind: 'notes'` is
        // the discriminator `Notes.tsx` branches on, the same idea
        // `MineScreen::mast()`'s own `kind: 'mine'` states for `/mine`.
        $isNotesIndex = $basePath === '/notes';

        $props = [
            'mast' => $isNotesIndex
                ? ['kind' => 'notes', 'title' => __('app.notes_index_title')]
                : SpaceMast::for($found, $adminId, $basePath),
            // ⚠️ TOP LEVEL, NOT NESTED IN `mast` — Files' own reason: Inertia's
            // `only` names top-level keys and cannot reach inside an array prop.
            'countChip' => trans_choice('app.notes_count', $noteCount, ['count' => $noteCount]),
            // Nothing on this screen answers a second stat beside the count —
            // kept for shape parity with Files' `countChip`/`totalChip` pair,
            // which the contract points to as this field's precedent.
            'totalChip' => null,
            'tabs' => $isNotesIndex ? null : SpaceTabStrip::for(
                $spaceId,
                $spaceUrl,
                $boardQuery,
                'notes',
                static function (?string $wanted) use ($spaceUrl, $boardQuery, $bareUrlClaimed): string {
                    $parameters = array_filter(
                        array_merge($boardQuery, [
                            'view' => TaskSavedViewService::switchTo($wanted, $bareUrlClaimed),
                        ]),
                        static fn ($value): bool => $value !== null && $value !== ''
                    );

                    return $spaceUrl . ($parameters === [] ? '' : '?' . http_build_query($parameters));
                },
                // ⚠️ `$basePath === '/mine'` IS DEAD ON EVERY LIVE ROUTE NOW —
                // `MyTasksController::mine()` no longer calls `forSpace()` for
                // `?view=notes`, it redirects to `/notes` before this class is
                // ever reached (see dev-docs/2026-09-23-notes-page.md). Left
                // exactly as it was (My tasks' own fixed strip, no Activity
                // view) rather than rewritten for a caller that no longer
                // exists — a caller could still reach it directly (as tests
                // do), and it should keep answering the way it always has.
                without: $basePath === '/mine' ? ['activity'] : null,
                tenantId: $basePath === '/mine' ? 0 : (int) $found->tenant_id
            ),
            // ⚠️ TOP LEVEL, THE SAME REASON, and both `Inertia::optional()` so
            // neither reaches the wire until a popover asks — see
            // `FilesController.php:240-247`.
            'access' => Inertia::optional(static fn (): array => SpaceMast::access($found, $adminId)),
            'identityCatalogue' => Inertia::optional(static fn (): array => SpaceMast::identityCatalogue()),
            'lensNote' => WorkspaceLensNote::for($request),
            'list' => [
                'pinned' => $pinnedGroup,
                'groups' => $listGroups,
                // ⚠️ EVERY SHELF IN THE READING SCOPE, as a tree (D4) — what a
                // heading's "Move to…" picks from. The groups above are only the
                // shelves this page draws; a move may go anywhere on the board.
                'folderTree' => $folders->map(static fn (NoteFolder $one): array => [
                    'id' => (int) $one->id,
                    'parentId' => $one->parent_id === null ? null : (int) $one->parent_id,
                    'spaceId' => (int) $one->space_id,
                    'name' => (string) $one->name,
                    'depth' => $one->depth,
                    'shared' => array_key_exists((int) $one->id, $sharedFolders),
                ])->values()->all(),
                'empty' => $listEmpty,
                'hint' => $listHint,
            ],
            'pane' => self::pane(
                $writing,
                $editing,
                $selected,
                $selectedProse,
                $canWrite,
                $notesArePrivate,
                $noteCount,
                $spaceRoot,
                $notesQuery,
                $noteWorkspaces,
                $folders,
                $writeFolders,
                // ⚠️ ONE READER'S ANSWER, resolved here rather than inside the
                // pane: this class runs no query of its own by design, so the
                // rows arrive already scoped to the person asking.
                $selected === null || $writing
                    ? []
                    : app(NoteLinkIndex::class)->backlinksFor((int) $selected->id, $adminId),
                // ⚠️ ASKED ONCE FOR THE WHOLE SCREEN, not per folder — hoisted
                // to the top of this method now that the composer's own picker
                // and every folder heading read the same answer. It feeds the
                // warning on every filing control, and one query answering
                // "which of these boards' folders are public" is cheaper than a
                // lookup per row of a picker.
                $sharedFolders,
                $canShare,
                $shareOnSelected,
                $journalDay,
                $journalBody
            ),
            // ⚠️ A TOP-LEVEL CLOSURE, NOT INSIDE `pane`, AND NOT `Inertia::optional()`: it is on the first
            // visit (the header is drawn with the note) but a partial reload that does not name `journal`
            // (the typing pause's `only: ['list', 'pane.note']`) never evaluates it. The day is the
            // composer's, or the open note's when the reader wrote it (someone else's facts are not its).
            'journal' => (static function () use ($adminId, $selected, $writing, $journalDay): ?\Closure {
                $day = $writing
                    ? $journalDay
                    : ($selected !== null && (int) $selected->created_by === $adminId ? $selected->journal_day?->format('Y-m-d') : null);

                return $day === null ? null : static fn (): array => JournalFacts::header($adminId, $day);
            })(),
            'toolbar' => [
                'pickers' => [
                    'folder' => $folders->isEmpty() ? null : self::folderPicker($folderChosen, $folderNames, $notesQuery),
                    'editor' => count($editors) <= 1 ? null : self::editorPicker($editorChosen, $editorNames, $notesQuery),
                    'label' => $labels->isEmpty() ? null : self::labelPicker($labelChosen, $labels, $labelNames, $notesQuery),
                    'sort' => self::sortPicker($sort, $sortNames, $notesQuery),
                ],
                'search' => [
                    'action' => $spaceUrl,
                    'value' => $filters->search ?? '',
                    'hidden' => self::searchHidden($boardQuery, $notesState),
                    'placeholder' => __('app.notes_search'),
                    'label' => __('app.notes_search'),
                ],
                'pinnedOnly' => [
                    'on' => $filters->pinnedOnly,
                    'href' => $notesQuery(['npin' => $filters->pinnedOnly ? null : '1', 'nshow' => null]),
                    'label' => __('app.note_pinned_only'),
                ],
                // ⚠️ THE SAME SHAPE AS THE PIN, and beside it. "What is out on
                // the web" is the question somebody asks about a board rather
                // than about a note, and until now the only way to answer it
                // was to open every note in turn and look at its panel.
                'sharedOnly' => [
                    'on' => $filters->sharedOnly,
                    'href' => $notesQuery(['nshared' => $filters->sharedOnly ? null : '1', 'nshow' => null]),
                    'label' => __('app.note_shared_only'),
                ],
                'clearHref' => $filters->isNarrowed() ? $notesQuery([
                    'nq' => null, 'nfolder' => null, 'nby' => null, 'npin' => null,
                    'nlabel' => null, 'nshared' => null, 'nshow' => null,
                ]) : null,
                'labels' => [
                    'folder' => __('app.note_folder'),
                    'editor' => __('app.note_by'),
                    'label' => __('app.note_label'),
                    'sort' => __('app.note_sort'),
                ],
            ],
            // ⚠️ NULL FOR A DAY COMPOSER: the board picker would let the person aim a day note at a team board.
            'compose' => $noteComposeBoards === [] || $journalDay !== null ? null : [
                'boards' => array_map(static fn (array $board): array => [
                    'id' => (int) $board['id'],
                    'name' => (string) $board['name'],
                    // ⚠️ THE GROUPED PICKER'S OWN THREE FIELDS — see
                    // `NoteController::composeBoardsForIndex()`'s own
                    // docblock: `workspace`/`tenantId`/`personal`, never a
                    // flattened "Workspace · Space" string, so the client can
                    // bucket by workspace and pin the personal board above
                    // every heading the way quick add's own picker does.
                    'workspace' => $board['workspace'] ?? null,
                    'tenantId' => $board['tenantId'] ?? null,
                    'personal' => (bool) ($board['personal'] ?? false),
                    // ⚠️ THE FINISHED CREATE ENDPOINT FOR THIS BOARD, because
                    // Tier A cannot build one. Picking a board in the composer
                    // moves the create — see `NoteController::forSpace()`'s own
                    // note — and this is what `pane.editor.createUrl` is
                    // replaced with on that press.
                    'url' => SpacePath::for((int) $board['id']) . '/notes',
                ], $noteComposeBoards),
                'folders' => $composeFolders->map(static fn (NoteFolder $folder): array => [
                    'id' => (int) $folder->id,
                    'name' => (string) $folder->name,
                    // The picker indents by it (D4).
                    'depth' => $folder->depth,
                    'spaceId' => (int) $folder->space_id,
                    // ⚠️ THE SAME FLAG `pane.editor.filing.folders` CARRIES, in
                    // the same shape, because it answers the same question at
                    // the other of the two places a note is filed. This list is
                    // the COMPOSER's picker; without the flag one of the two
                    // ways into a shared shelf asked before publishing somebody's
                    // prose and the other did it in silence. A folder shares as
                    // a SET, so filing into a shared one is a publication with
                    // nobody pressing publish.
                    'shared' => array_key_exists((int) $folder->id, $sharedFolders),
                ])->values()->all(),
            ],
            'folderForm' => $canWrite ? [
                'action' => $spaceRoot . '/notes/folders',
                'placeholder' => __('app.note_folder_new'),
                'submitLabel' => __('app.note_folder_add'),
            ] : null,
            'drag' => [
                'on' => $canDrag,
                'notice' => $dragNotice,
                // ⚠️ THE FIX ROUND'S WHOLE POINT — drag-reorder has never
                // saved in this product. `notes.js:387` built
                // `'/' + TASKS_SPACE_ID + '/notes'` and posted `/3/notes/
                // reorder`, which matches no route; every drop 404'd and
                // `notes.js`'s catch-all `window.location.reload()` is why a
                // dragged note always sprang back. `$spaceRoot` is the only
                // thing an endpoint may be built from (this class's own
                // note on `for()`'s parameters) and it already matches
                // `SpacePath::PATTERN`, exactly as `folderForm.action` and
                // `compose.boards[].url` build theirs.
                'reorderUrl' => $spaceRoot . '/notes/reorder',
                'folderReorderUrl' => $spaceRoot . '/notes/folders/reorder',
                // ⚠️ BUILT FROM `$spaceRoot` LIKE THE TWO ABOVE, and named
                // here rather than assembled in the browser for the reason
                // this block already gives: a second spelling of an endpoint
                // is a second thing to change the day the route moves — and
                // the last time one was assembled by hand, every drop 404'd.
                'importUrl' => $spaceRoot . '/notes/import',
                // ⚠️ A TEMPLATE, NOT AN ENDPOINT, and `__NOTE__` is
                // `pane.editor.deleteUrlTemplate`'s own convention — the id
                // is not known until a row is dropped, and the drop is the
                // only thing that knows it. NOT built from `$spaceRoot`: the
                // route is `/notes/{note}/pin` (`routes/app.php`), a
                // board-less path like `/notes/__NOTE__/delete` beside it,
                // because a note names its own board and a drag under a span
                // can carry one from a board this screen is not rooted at.
                'pinUrlTemplate' => '/notes/__NOTE__/pin',
                // The drop area's own words, and the only sentence it has.
                // Gated on `$canDrag` for the reason the area itself is: a
                // target that cannot take a drop is not drawn, so a label for
                // it would be a sentence sent for nothing.
                //
                'pinLabel' => $canDrag ? __('app.notes_pin_drop') : null,
            ],
            'globals' => [
                'spaceId' => $spaceId,
                'labels' => $writeLabels->map(static fn ($one): array => self::labelChip($one))->values()->all(),
                // `shared`: bulk Move asks before filing into a public shelf the list may not draw.
                'folders' => $writeFolders->map(static fn (NoteFolder $one): array => [
                    'id' => (int) $one->id,
                    'name' => (string) $one->name,
                    'depth' => $one->depth,
                    'shared' => array_key_exists((int) $one->id, $sharedFolders),
                ])->values()->all(),
                'labelFilter' => $filters->labelId !== null,
            ],
            'canWrite' => $canWrite,
            'spansWorkspaces' => $spansWorkspaces,
            'labels' => self::labels(),
            // ⚠️ THE FOLDER SHARE PANEL'S WORDS, SAID ONCE FOR THE SCREEN
            // rather than repeated inside every heading — `pane.note.shareLabels`
            // is the model, and a list of nine shelves would otherwise carry
            // twenty-seven sentences nine times over. Null when no heading on
            // this page may be shared, exactly as `shareLabels` is null for a
            // reader who may not decide about the open note.
            //
            // ⚠️ THE NOTE PANEL'S OWN KEYS WHEREVER THE SENTENCE IS THE SAME.
            // A folder needs different words in exactly three places — what it
            // is (`setHint`), what the heading's button is called
            // (`shareFolder`), and what stopping costs (`revokeConfirm`, which
            // for a folder takes every note in it off the web at once) — and
            // inventing a second spelling of "Public address" would be a second
            // string for translators to keep in step for nothing.
            'folderShareLabels' => $canShareAFolder ? self::folderShareLabels() : null,
            // ⚠️ TOP LEVEL, THREE PREVIOUSLY-HOMELESS FIELDS.
            // `newNoteHref` is a LINK, not a button — starting a note is a
            // state of this page with a URL of its own, so it works with no
            // JavaScript. Null when the reader may not write, exactly as
            // `notes.blade.php:616` gates the control.
            'newNoteHref' => $canWrite ? $notesQuery(['new' => 1]) : null,
            // "From template" (D3): every writable workspace's, each landing on
            // the board the screen stands on when it is that workspace's, else
            // that workspace's first composable board.
            'noteTemplates' => $canWrite ? self::templateTargets($found, $spaceRoot, $noteComposeBoards) : null,
            // The phone's way off an open note. `$notesQuery([])` — NOT a
            // shelf's `rename.cancelHref`, which is the same string said for
            // a different reason and a coincidence rather than a contract.
            'backHref' => $notesQuery([]),
            'refusal' => $refusal,
        ];

        return $props;
    }

    /**
     * `NoteGroup` — one heading and the rows under it.
     *
     * @param string $key
     * @param int|null $folderId
     * @param string|null $name
     * @param string $glyph
     * @param Collection<int, Note> $rows
     * @param NoteFolder|null $folder
     * @param bool $groupDrag
     * @param string|null $where
     * @param bool $canWrite
     * @param int $folderCount How many real shelves this board draws — the
     *        grip is furniture on a board with only one.
     * @param \Closure $notesQuery
     * @param array<int, string> $noteWorkspaces
     * @param int $writeSpaceId
     * @param int|null $selectedId
     * @param int|null $renamingFolderId
     * @param array<int, bool> $publicNotes
     * @param bool $canShareFolder Whether this reader may publish THIS shelf —
     *        `canManageSpace` on the folder's own board, which under a span is
     *        not the screen's. False for the unfiled bucket and the pinned
     *        strip, which are not shelves and cannot be published.
     * @param array<string, mixed>|null $folderShare
     *        {@see \App\Http\Controllers\NoteShareController::payload()} when
     *        this shelf is published, null when it is not — and null for
     *        anybody who may not decide about it, because the payload carries
     *        the address.
     * @param bool $isSharedFolder Whether this shelf is on the web — the bare
     *        fact, for EVERYBODY, `$sharedFolders`' answer rather than
     *        `$folderShare`'s. An editor may drag a note into a published
     *        shelf and the drop is what makes that note public, so they need
     *        this even though they may not have the address.
     * @param int|null $count The shelf's true count; null for the pinned strip,
     *        which ships every row it has.
     * @param array{label: string, href: string|null}|null $more The foot.
     * @return array<string, mixed>
     */
    private static function noteGroup(
        string $key,
        ?int $folderId,
        ?string $name,
        string $glyph,
        Collection $rows,
        ?NoteFolder $folder,
        bool $groupDrag,
        ?string $where,
        bool $canWrite,
        int $folderCount,
        \Closure $notesQuery,
        array $noteWorkspaces,
        int $writeSpaceId,
        ?int $selectedId,
        ?int $renamingFolderId,
        array $publicNotes,
        bool $canShareFolder = false,
        ?array $folderShare = null,
        bool $isSharedFolder = false,
        ?\Closure $mayEditBoard = null,
        ?string $search = null,
        ?string $sharedVia = null,
        ?int $count = null,
        ?array $more = null,
    ): array {
        // ⚠️ URLS, NOT A BOOLEAN — Tier A cannot build `/notes/folders/{id}/…`
        // itself. Non-null whenever this shelf may be renamed at all.
        //
        // ⚠️ `action` IS ALWAYS THE UPDATE ENDPOINT — F2. It used to switch,
        // by `$isRenaming`, between that endpoint and the `?rename_folder=`
        // link that starts renaming — right when opening the form was itself a
        // round trip and `renaming` was only ever true on the render that
        // follows a fresh POST. It is wrong now: `NoteGroup` opens the form
        // LOCALLY (the pencil is `onPress`, not a link), so on the ordinary,
        // no-round-trip path `renaming` is false on THIS wire and `action`
        // resolved to the START link — Save posted to a page URL, no
        // `Route::post` matched it, and the shelf was never renamed. The link
        // that starts renaming is no longer on this wire at all — see below,
        // conflated with the endpoint Save always posts to.
        $isRenaming = $folder !== null && $renamingFolderId !== null && $renamingFolderId === (int) $folder->id;

        $rename = ($folder !== null && $canWrite) ? [
            'action' => '/notes/folders/' . (int) $folder->id . '/update',
            // The `?rename_folder=` link — `note-group.blade.php`'s own way of
            // starting a rename before the pencil opened the form locally.
            // `NoteGroup` does not read this to open the form (that is
            // `onPress` alone, and reading it as an `href` would hand every
            // press to the screen's capture-phase listener and cost the round
            // trip this component exists to avoid); it is shipped because the
            // deep link itself — a reader who arrives already holding
            // `?rename_folder={id}` — is what `$isRenaming`/`renaming` below
            // still encodes, and because the round-one reconciliation settled
            // this as its own named field rather than left implicit in
            // `action`.
            // ⚠️ NO LONGER USED AS A NAVIGABLE `href` BY `NoteGroup` — F12.
            // Cancel is a local state change (it only closes the inline form
            // `openRename()` opened) and must navigate nowhere: this same
            // screen's one capture-phase click listener soft-visits ANY
            // `href` it is given, which used to drop `?note=` and close the
            // note the reader was reading. Kept on the wire, unconsumed, only
            // so the shape stays exactly what `NoteGroupRename` already
            // types and what `NoteGroup.test.tsx`'s fixtures already build —
            // dropping the key here would leave that TypeScript type wrong
            // for nothing (no batch is chartered to update that test file
            // this round). See `NoteGroup.tsx`'s own docblock for the same
            // decision from the consuming side.
            'cancelHref' => $notesQuery([]),
            'value' => (string) $folder->name,
            // ⚠️ THE PENCIL'S OWN ACCESSIBLE NAME, not the Save button's —
            // `note-group.blade.php:92`'s `aria-label` on the link that
            // STARTS renaming. Corrected in the fix round: this used to carry
            // `note_folder_rename_save`, which belongs to `saveLabel` below.
            'label' => __('app.note_folder_rename'),
            // ⚠️ THREE ADDITIONS, EACH A STRING THE INLINE FORM CANNOT DRAW
            // WITHOUT — `note-group.blade.php:53-59`.
            'nameLabel' => __('app.note_folder_name'),
            'saveLabel' => __('app.note_folder_rename_save'),
            'cancelLabel' => __('app.note_cancel'),
            // ⚠️ SAID OUT LOUD, NOT LEFT TO BE INFERRED FROM `action`
            // — now BOTH of those are invariant (F2 made `action` always the
            // same endpoint), so it
            // tells a component which state this render is in. Only `renaming`
            // does: a reader who holds `?rename_folder={id}` (a real URL — the
            // deep link this whole page still honours) arrives to a heading
            // with no form on it and no sign anything was different unless this
            // is threaded through. `NoteGroup` seeds its own open state from
            // this ONCE, on mount, and takes the pencil and Cancel locally
            // thereafter, which is how the deep link and the no-round-trip
            // press end up meaning the same thing.
            'renaming' => $isRenaming,
        ] : null;

        // ⚠️ ITS OWN DIALOG, NOT THE NOTE'S — §15 item 1. `costs` carries what
        // else the reader is told: throwing a shelf away keeps its notes,
        // unfiled.
        $deleteForm = ($folder !== null && $canWrite) ? [
            'action' => '/notes/folders/' . (int) $folder->id . '/delete',
            'confirm' => __('app.js.folder_confirm_delete'),
            'costs' => [__('app.js.folder_confirm_delete_cost')],
            // ⚠️ ADDED — the trash button's own accessible name
            // (`note-group.blade.php:106`), distinct from `confirm`, which is
            // the dialog's question.
            'label' => __('app.note_folder_delete'),
        ] : null;

        return [
            'key' => $key,
            'folderId' => $folderId,
            // ⚠️ THE TREE (D4): the heading indents by `depth`, a folded parent
            // hides its subtree, and "New subfolder" is offered while there is
            // a level left — its endpoint is the shelf's OWN board's, finished
            // here because Tier A cannot build one.
            'depth' => $folder?->depth ?? 0,
            'parentId' => $folder?->parent_id === null ? null : (int) $folder->parent_id,
            // Public through an ancestor's publication: a badge, and no share control of its own.
            'sharedVia' => $sharedVia,
            'subfolderAction' => ($folder !== null && $canWrite && $folder->depth + 1 < NoteFolder::MAX_DEPTH)
                ? SpacePath::for((int) $folder->space_id) . '/notes/folders'
                : null,
            'name' => $name,
            'glyph' => $glyph,
            'count' => $count ?? $rows->count(),
            'more' => $more,
            'where' => $where,
            // ⚠️ THE CONTAINER'S OWN STATE, HANDED BACK DOWN — the fold is
            // remembered in localStorage by the Tier B container, which Tier A
            // never reads itself. The server always answers "open": with no
            // JavaScript, and on the first paint before localStorage has been
            // consulted, every group is open — the same default the Blade page
            // ships.
            'folded' => false,
            'emptyText' => $rows->isEmpty() ? __('app.note_folder_empty') : null,
            'draggable' => $groupDrag && $folder !== null && $folderCount > 1,
            // ⚠️ SEPARATE FROM `draggable`, which is the GRIP rule (a real
            // shelf, and more than one of them). `zone` is "rows may be
            // dropped here" — `note-group.blade.php:120`'s `data-notes-zone`
            // sits on the group body whenever `$groupDrag` is true, with no
            // further condition, so the unfiled bucket and every single-shelf
            // board are drop targets too. Collapsing the two into one left
            // both with none.
            'zone' => $groupDrag,
            'rename' => $rename,
            'deleteForm' => $deleteForm,
            // ⚠️ A FOLDER SHARES AS A SET, AND UNTIL NOW NOTHING COULD PRESS
            // THE BUTTON. `routes/app.php` has carried `storeFolder`,
            // `regenerateFolder` and `destroyFolder` since sharing landed and
            // no screen has ever called them — so a `published_notes` row with
            // a `folder_id` could only be made by a test, which made
            // `sharedFolderIds()` always empty and every shared-folder warning
            // on this page dead code. These three fields are what the control
            // on this heading is drawn from.
            //
            // ⚠️ THE GATE IS THE BOARD OWNER, exactly as `pane.note.canShare`
            // is: publishing is not arranging, so an editor gets no control
            // rather than one that 403s.
            'canShare' => $canShareFolder,
            // Null when this shelf is not published — and null for anybody who
            // may not decide about it either way, because this object carries
            // the address.
            'share' => $canShareFolder ? $folderShare : null,
            // ⚠️ THE BARE FACT, FOR EVERYBODY, AND IT IS NOT `share !== null`.
            // Whether this shelf is on the web is a thing an EDITOR needs too:
            // they may drag a note into it, and the drop is what makes that
            // note public. `share` above is withheld from them deliberately —
            // it carries the address — so a page that read publication off it
            // asked the confirmation of the board's owner, who is the one
            // person who already knew, and stayed silent for everybody else.
            'shared' => $isSharedFolder,
            // ⚠️ THE THREE ENDPOINTS, FINISHED — `rename.action` and
            // `deleteForm.action` beside them follow the same rule, and it is
            // this screen's oldest one: Tier A cannot build a URL, and the last
            // path assembled in the browser (`notes.js`'s reorder) 404'd on
            // every drop for the life of the feature.
            'shareForm' => ($folder !== null && $canShareFolder) ? [
                'action' => '/notes/folders/' . (int) $folder->id . '/share',
                'regenerateUrl' => '/notes/folders/' . (int) $folder->id . '/share/regenerate',
                'revokeUrl' => '/notes/folders/' . (int) $folder->id . '/share/delete',
                // The heading button's own accessible name, in its siblings'
                // voice — "Rename the folder", "Delete the folder".
                'label' => __('app.note_folder_share'),
            ] : null,
            'rows' => $rows->map(
                static fn (Note $note): array => self::noteRow(
                    $note,
                    $notesQuery,
                    $selectedId,
                    $noteWorkspaces,
                    $writeSpaceId,
                    $groupDrag,
                    $publicNotes,
                    $mayEditBoard,
                    $search
                )
            )->values()->all(),
        ];
    }

    /**
     * `NoteListRow`.
     *
     * @param Note $note
     * @param \Closure $notesQuery
     * @param int|null $selectedId
     * @param array<int, string> $noteWorkspaces
     * @param int $writeSpaceId
     * @param bool $rowDrag
     * @param \Closure|null $mayEditBoard {@see self::for()}'s own — null only
     *        for a caller that has not been updated to pass one, which
     *        `for()` itself no longer is.
     * @return array<string, mixed>
     */
    private static function noteRow(
        Note $note,
        \Closure $notesQuery,
        ?int $selectedId,
        array $noteWorkspaces,
        int $writeSpaceId,
        bool $rowDrag,
        array $publicNotes,
        ?\Closure $mayEditBoard = null,
        ?string $search = null,
    ): array {
        $editor = $note->editor;
        $onWriteBoard = (int) $note->space_id === $writeSpaceId;

        // ⚠️ SILENCE MEANS EVERYTHING — `web/noteMenu.ts` only narrows a row that
        // says so, which is why this is null for every row on the board a
        // write lands on. A row from elsewhere keeps Open, the post-it, the
        // pin and delete, and loses the two writes that need this board's own
        // vocabulary — see `note-row.blade.php`.
        //
        // ⚠️ AND ONLY WHEN THAT ROW'S OWN BOARD IS ONE THIS READER MAY EDIT.
        // Under `/notes` "elsewhere" can be a board the reader can only VIEW —
        // pin and delete are writes, and offering them there was a menu whose
        // presses 403. `postit` alone (read) is the fallback. Duplicate, Move to
        // space and Convert to task ask only for write on the note's own board,
        // so they ride with pin and delete — the editor's ⋯ offers them there too.
        $offers = $onWriteBoard
            ? null
            : (($mayEditBoard === null || $mayEditBoard((int) $note->space_id)) ? 'postit pin delete duplicate space totask' : 'postit');

        // ⚠️ A DAY NOTE NEVER OFFERS `space` — TaskNoteService::moveToSpace()
        // refuses it, and the row is the menu's only way to know. On the write
        // board that means spelling out "everything" without it.
        if ($note->journal_day !== null && $offers !== 'postit') {
            $offers = $offers === null ? 'postit labels move pin duplicate totask delete' : str_replace(' space', '', $offers);
        }

        return [
            'id' => (int) $note->id,
            'title' => (string) $note->title,
            // ⚠️ `snippet()`, NOT `previewOf()` — §3.3's correction. Strips
            // markdown before cutting at 140, and centres on the search's
            // match when the head would not show it (D6).
            'snippet' => $note->snippet(140, $search),
            'when' => inReaderZone($note->updated_at, 'd/m/Y'),
            // ⚠️ THE BARE NAME — §2. Only the pane says the sentence.
            'editedBy' => $editor === null ? null : ($editor->full_name ?: $editor->username),
            'pinned' => $note->isPinned(),
            'current' => $selectedId !== null && $selectedId === (int) $note->id,
            // ⚠️ THE PAGE'S OWN URL, carrying every filter, the sort, the
            // search and the page — never `/notes/{id}/open`, which is a
            // different thing (see `openHref` below).
            'href' => $notesQuery(['note' => $note->id]),
            'openHref' => '/notes/' . (int) $note->id . '/open',
            'workspace' => $noteWorkspaces[(int) $note->space_id] ?? null,
            'folderId' => $note->folder_id === null ? null : (int) $note->folder_id,
            'offers' => $offers,
            'draggable' => $rowDrag,
            // ⚠️ WHETHER THIS NOTE IS READABLE FROM THE OPEN WEB, by its own
            // publication OR through a shared folder. It is on the ROW because
            // that is the only place somebody scrolling a list of forty notes
            // would ever find out — the share panel answers for one note at a
            // time, and only for the one that is open.
            'shared' => array_key_exists((int) $note->id, $publicNotes),
            'labels' => $note->labels->map(static fn ($one): array => self::labelChip($one))->values()->all(),
        ];
    }

    /**
     * The folder share panel's words — the screen's `folderShareLabels`, and
     * the desktop's `GET /api/v1/notes/folders/shares`.
     *
     * @return array<string, string>
     */
    public static function folderShareLabels(): array
    {
        return [
            'title' => __('app.share_tab'),
            'hint' => __('app.share_hint'),
            // The one sentence a note's panel has no use for: what a folder
            // IS as a publication — everything in it, and everything moved
            // into it later.
            'setHint' => __('app.share_hint_folder'),
            'security' => __('app.share_security_note'),
            'share' => __('app.share_do'),
            'shareFolder' => __('app.note_folder_share'),
            'save' => __('app.publish_save'),
            'address' => __('app.publish_address'),
            'open' => __('app.publish_open'),
            'copy' => __('app.feed_copy'),
            'copied' => __('app.js.feed_copied'),
            'pageTitle' => __('app.publish_title_label'),
            'showAuthors' => __('app.share_show_authors'),
            'showAuthorsHint' => __('app.share_show_authors_hint'),
            'followLinks' => __('app.share_follow_links'),
            'followLinksHint' => __('app.share_follow_links_hint'),
            'passphrase' => __('app.publish_passphrase_label'),
            'passphrasePlaceholder' => __('app.publish_passphrase_placeholder'),
            'passphraseClear' => __('app.publish_passphrase_clear'),
            'lockedOn' => __('app.publish_locked_on'),
            'lockedOff' => __('app.publish_locked_off'),
            // ⚠️ NOT `app.publish_regenerate`, WHICH IS IN THE `js` GROUP —
            // the same trap the note panel's own comment records: a missing
            // key returns ITSELF, so that one reached the panel as its raw
            // slug and was drawn on screen.
            'regenerate' => __('app.share_regenerate'),
            'regenerateConfirm' => __('app.share_regenerate_confirm'),
            'revoke' => __('app.share_revoke'),
            'revokeConfirm' => __('app.share_folder_revoke_confirm'),
            'neverSeen' => __('app.publish_never_seen'),
            // The badge on a heading that is already out on the web — the
            // same word the filing row's warning uses, because it is the
            // same fact about the same shelf.
            'sharedBadge' => __('app.share_folder_is_shared'),
        ];
    }

    /** Shared by the web pane and the desktop's online publication read. */
    public static function shareLabels(): array
    {
        return [
            'title' => __('app.share_tab'),
            'hint' => __('app.share_hint'),
            'security' => __('app.share_security_note'),
            'share' => __('app.share_do'),
            'save' => __('app.publish_save'),
            'address' => __('app.publish_address'),
            'open' => __('app.publish_open'),
            'copy' => __('app.feed_copy'),
            'copied' => __('app.js.feed_copied'),
            'pageTitle' => __('app.publish_title_label'),
            'showAuthors' => __('app.share_show_authors'),
            'showAuthorsHint' => __('app.share_show_authors_hint'),
            'followLinks' => __('app.share_follow_links'),
            'followLinksHint' => __('app.share_follow_links_hint'),
            'passphrase' => __('app.publish_passphrase_label'),
            'passphrasePlaceholder' => __('app.publish_passphrase_placeholder'),
            'passphraseClear' => __('app.publish_passphrase_clear'),
            'lockedOn' => __('app.publish_locked_on'),
            'lockedOff' => __('app.publish_locked_off'),
            'regenerate' => __('app.share_regenerate'),
            'regenerateConfirm' => __('app.share_regenerate_confirm'),
            'revoke' => __('app.share_revoke'),
            'revokeConfirm' => __('app.share_revoke_confirm'),
            'neverSeen' => __('app.publish_never_seen'),
        ];
    }

    /**
     * `NotePane` — the one object replacing the `$noteEditor` @php block that
     * used to decide "create or update" three times.
     *
     * @param bool $writing
     * @param bool $editing
     * @param Note|null $selected
     * @param array|null $selectedProse
     * @param bool $canWrite
     * @param bool $notesArePrivate
     * @param int $noteCount
     * @param string $spaceRoot
     * @param \Closure $notesQuery
     * @param array<int, string> $noteWorkspaces
     * @param Collection<int, NoteFolder> $folders The reading scope's shelves,
     *        used to name the open note's own folder and, while editing, to
     *        offer only the shelves on the note's own board.
     * @param Collection<int, NoteFolder> $writeFolders The active board's own
     *        shelves — the filing row's list while composing.
     * @return array<string, mixed>
     */
    private static function pane(
        bool $writing,
        bool $editing,
        ?Note $selected,
        ?array $selectedProse,
        bool $canWrite,
        bool $notesArePrivate,
        int $noteCount,
        string $spaceRoot,
        \Closure $notesQuery,
        array $noteWorkspaces,
        Collection $folders,
        Collection $writeFolders,
        array $backlinks = [],
        /** @var array<int, bool> Folder ids that are published — see NotePublication::sharedFolderIds(). */
        array $sharedFolders = [],
        bool $canShare = false,
        /** @var array<string, mixed>|null NoteShareController::payload(), or null when it is not shared. */
        ?array $share = null,
        ?string $journalDay = null,
        string $journalBody = '',
    ): array {
        $kind = $writing ? 'compose' : ($selected !== null ? ($editing ? 'edit' : 'read') : 'pick');

        $note = null;

        if (!$writing && $selected !== null) {
            $editor = $selected->editor;

            $note = [
                'id' => (int) $selected->id,
                'title' => (string) $selected->title,
                // ⚠️ THE MARKDOWN AND WHAT ITS MENTIONS POINT AT, NOT HTML: the
                // container draws the read pane, its contents list (the ids and
                // the two-headings rule) and the print view with `toHtml()`.
                'body' => (string) $selected->body,
                'prose' => $selectedProse,
                // ⚠️ THE SAME STRING FOR THE TEXT AND ITS `title=` — §2's second
                // correction. `inReaderZone()`'s default format already carries
                // the time.
                'when' => inReaderZone($selected->updated_at),
                // D5: what the presence ping says it already holds.
                'updatedAt' => $selected->updated_at?->toIso8601String(),
                'editedBy' => $editor === null ? null : __('app.note_edited_by', [
                    'name' => $editor->full_name ?: $editor->username,
                ]),
                'pinned' => $selected->isPinned(),
                'canWrite' => $canWrite,
                // "Report" is for what somebody else wrote: nothing to report in a workspace of one.
                'canReport' => DB::table('tenant_users')->where('tenant_id', (int) $selected->tenant_id)->limit(2)->count() > 1,
                // D6: which AI actions the menu draws, for this note's workspace.
                'ai' => \App\Services\Ai\AiSettings::noteActionsFor((int) $selected->tenant_id) + ['spaceId' => (int) $selected->space_id],
                'labels' => $selected->labels->map(static fn ($one): array => self::labelChip($one))->values()->all(),
                'deleteForm' => [
                    'action' => '/notes/' . (int) $selected->id . '/delete',
                    'confirm' => __('app.js.note_confirm_delete'),
                ],
                'pinForm' => [
                    'action' => '/notes/' . (int) $selected->id . '/pin',
                    'label' => $selected->isPinned() ? __('app.note_unpin') : __('app.note_pin'),
                ],
                // ⚠️ NOT IN §3.4'S LIST — an addition. `notes.blade.php` prints
                // `__('app.note_from_task')` in the meta line whenever
                // `converted_from_task_id` is set, and nothing named in the
                // contract carries it; dropping it would lose a fact the
                // reader currently sees.
                'fromTask' => $selected->converted_from_task_id ? __('app.note_from_task') : null,
                // ⚠️ WHAT POINTS AT THIS NOTE, and it is the one prop on this
                // pane that costs a query — two, in fact, one per kind. They
                // run for the OPEN note only, never per row: a list of
                // twenty-five notes asking "who links to you" twenty-five
                // times is twenty-five joins for an answer nobody is reading.
                'backlinks' => $backlinks,
                'backlinksLabel' => __('app.note_linked_from'),
                'contentsLabel' => __('app.note_contents'),
                // ⚠️ THE SHARE PANEL, AND IT IS DRAWN ONLY FOR SOMEBODY WHO
                // MAY DECIDE. `canShare` is the board OWNER — publishing is
                // not arranging, the rule NotePublication states — and an
                // editor gets no control rather than a control that 403s.
                'canShare' => $canShare,
                'share' => $share,
                'shareLabels' => $canShare ? self::shareLabels() : null,
                // ⚠️ ALSO NOT IN §3.4'S LIST — another addition, and a genuine
                // gap rather than a style choice: `notes.blade.php:1081-1086`
                // prints `tasks-note-where-said` in the meta line whenever the
                // open note's board has a name (My tasks, spanning more than
                // one workspace). `NoteListRow.workspace` covers the row; the
                // pane had nowhere named for the identical fact about the note
                // ON SCREEN, and a reader opening a note from a four-workspace
                // list would lose the one thing that says whose filing cabinet
                // they are reading.
                'workspace' => $noteWorkspaces[(int) $selected->space_id] ?? null,
                // ⚠️ ONLY WHERE THE SHELF IS NOT A CONTROL — `notes.blade.
                // php:1056-1065`'s own gate. An editing note draws the filing
                // row below instead, and stating the folder twice on one
                // screen invites the two to disagree the moment one changes.
                // Read off `$folders` (already in hand) rather than the
                // relation, so this class still runs no query of its own.
                'folderName' => (function () use ($editing, $selected, $folders): ?string {
                    if ($editing || $selected->folder_id === null) {
                        return null;
                    }

                    $noteFolder = $folders->firstWhere('id', (int) $selected->folder_id);

                    return $noteFolder === null ? null : (string) $noteFolder->name;
                })(),
            ];
        }

        $editor = null;

        if ($writing || $editing) {
            // ⚠️ THE NOTE'S OWN BOARD WHEN EDITING, the board a create lands on
            // otherwise — `NoteController::forSpace()`'s own reasoning for
            // `$noteRoot`, carried here unchanged.
            $noteRoot = $editing && $selected !== null ? SpacePath::for((int) $selected->space_id) : $spaceRoot;

            // ⚠️ THE WORDS AND FLAGS COME FROM `RichEditorChrome::spec()` —
            // only `box`/`value` (static, this screen has one box) and
            // `placeholder` (private vs. shared boards) stay here, both
            // overwriting a key `spec()` already placed, so the array's order
            // is unchanged.
            $noteChrome = ['box' => 'tasks-note-box', 'value' => 'tasks-note-body']
                + RichEditorChrome::spec('note');
            $noteChrome['placeholder'] = $notesArePrivate
                ? __('app.note_personal_body_placeholder')
                : __('app.note_body_placeholder');
            // A note that exists takes files into its prose (A1); one being
            // written has no id to post them to yet.
            $noteChrome['uploads'] = $editing && $selected !== null ? 'inline' : false;

            $editor = [
                // ⚠️ THE BOX'S OWN ARGUMENTS — an EMPTY seed, deliberately.
                // `richHtml` is the chrome's INPUT and this is what builds it;
                // the note's body ships separately as `markdown` + `prose` below. See
                // this class's own docblock.
                'chrome' => $noteChrome,
                // ⚠️ THE WORDS, RESOLVED SERVER-SIDE. Beside `chrome` rather
                // than inside it because the shape is the task detail's too,
                // where ONE bundle serves three boxes — {@see RichEditorChrome}.
                // A notes screen has one editor, so here it is a bundle of one.
                'labels' => RichEditorChrome::labels(),
                // ⚠️ `markdown` + `prose` ARE THE SEED: the container draws the
                // contenteditable's first HTML from them (the note's own `pane.note`
                // is re-asked after a save, this object is not).
                'prose' => $editing && $selected !== null ? $selectedProse : null,
                // ⚠️ THE NOTE'S OWN MARKDOWN — `notes.blade.php:1189`'s hidden
                // `<textarea id="tasks-note-body">`, rendered OUTSIDE the
                // partial. `web/rich/editor.ts`'s `fill(boxId, html, markdown,
                // editable)` takes both halves; without this the field starts
                // empty until a keystroke serialises the box back into it,
                // which is one keystroke too late for an autosave that fires
                // on a pause with nothing typed yet.
                //
                // ⚠️ A DAY COMPOSER STARTS WITH THE TEMPLATE, through this field and not an `onChange`: it is
                // liveSave's baseline, so nothing is created until the person types.
                'markdown' => $editing && $selected !== null ? (string) $selected->body : ($journalDay !== null ? $journalBody : ''),
                'boxId' => 'tasks-note-box',
                'valueId' => 'tasks-note-body',
                'saveUrl' => ($editing && $selected !== null) ? ('/notes/' . (int) $selected->id . '/update') : null,
                'uploadsUrl' => ($editing && $selected !== null) ? ('/notes/' . (int) $selected->id . '/attachments') : null,
                'createUrl' => $writing ? ($spaceRoot . '/notes') : null,
                'peopleUrl' => $noteRoot . '/assignable',
                'linksUrl' => $noteRoot . '/notes/link-options'
                    . (($editing && $selected !== null) ? ('?not=' . (int) $selected->id) : ''),
                'noteUrlTemplate' => $notesQuery(['note' => '__NOTE__']),
                'deleteUrlTemplate' => '/notes/__NOTE__/delete',
                // ⚠️ THE COMPOSER'S OWN CONFIRM, AND IT CANNOT COME FROM
                // `pane.note`. The bin appears the moment the first save turns
                // a draft into a note (`notes.js:929-932`), and at that instant
                // `pane.note` is still `null` — the pane is a composer until
                // the server is asked again. Without this the composer's delete
                // fell through to `confirm-dialog.js`'s generic title.
                'deleteConfirm' => __('app.js.note_confirm_delete'),
                // ⚠️ THE BIGGEST GAP THE FIX ROUND FOUND. `.tasks-note-filing`
                // — a folder `<select>` plus a free-text "or a new shelf" box
                // — is drawn in BOTH the compose and edit states, on EVERY
                // board, not only under a span (`notes.blade.php:879-911` and
                // `:1134-1159`). `compose.folders` (§3.6) is a DIFFERENT
                // thing — the span's board-scoped list for the workspace
                // picker's own re-filtering. Without this a note cannot be
                // refiled from the pane and a shelf cannot be made from the
                // composer.
                'filing' => $journalDay !== null ? null : [
                    'folders' => (($editing && $selected !== null)
                        ? $folders->where('space_id', (int) $selected->space_id)
                        : $writeFolders)
                        ->map(static fn (NoteFolder $one): array => [
                            'id' => (int) $one->id,
                            'name' => (string) $one->name,
                            'depth' => $one->depth,
                            // ⚠️ WHETHER PUTTING A NOTE HERE PUBLISHES IT. A
                            // folder shares as a SET, so filing into a shared
                            // one is a publication with nobody pressing
                            // publish — the screen has to say so where the
                            // choice is made, and ask before it happens.
                            'shared' => array_key_exists((int) $one->id, $sharedFolders),
                        ])->values()->all(),
                    'value' => ($editing && $selected !== null && $selected->folder_id !== null)
                        ? (int) $selected->folder_id
                        : null,
                    'newLabel' => __('app.note_folder_or_new'),
                    'selectLabel' => __('app.note_folder'),
                    // The warning beside a shared folder, and the question
                    // asked before a note lands in one. `:folder` is filled in
                    // by the browser, which is the only place that knows which
                    // one was chosen.
                    'sharedNote' => __('app.share_folder_is_shared'),
                    'sharedConfirm' => __('app.share_folder_confirm'),
                    'placeholder' => __('app.note_folder_or_new'),
                    // ⚠️ THE EMPTY OPTION IS A REAL ANSWER, NOT AN ABSENCE.
                    // `notes.blade.php` drew `<option value="">` carrying this
                    // word, because "Unfiled" is a shelf a reader picks on
                    // purpose — it is where a note goes when it belongs on no
                    // shelf, and the list's own first group is named for it.
                    // Left off the wire the select's first row draws blank, and
                    // a blank row reads as a broken control rather than as a
                    // choice.
                    'unfiledLabel' => __('app.notes_unfiled'),
                ],
            ];
        }

        // ⚠️ A READER WITHOUT WRITE RIGHTS WATCHES THE ROOM (D9): where the document runs on `prose`
        // with collab, the read pane's body is a read-only box (`pane.viewer`: just its chrome),
        // which joins the room on a `ro` ticket. Any other engine or `off` keeps the read body.
        $viewer = null;

        if ($kind === 'read' && EditorEngine::meta(auth()->user()) === 'prose on') {
            $viewer = [
                'chrome' => ['box' => 'tasks-note-box', 'value' => 'tasks-note-body'] + RichEditorChrome::spec('note'),
                'labels' => RichEditorChrome::labels(),
                'boxId' => 'tasks-note-box',
                'valueId' => 'tasks-note-body',
            ];
        }

        $pick = null;

        if ($kind === 'pick') {
            $pick = [
                'title' => $noteCount === 0
                    ? ($notesArePrivate ? __('app.notes_personal_empty') : __('app.notes_empty'))
                    : __('app.note_pick'),
                'hint' => $canWrite ? __('app.note_pick_hint') : null,
            ];
        }

        return [
            'kind' => $kind,
            'note' => $note,
            'editor' => $editor,
            'viewer' => $viewer,
            // ⚠️ `data-note-live`'s VALUE — §15 item 2. `note-postit.js` and
            // `web/noteMenu.ts` both read this to stop a reader opening a post-it
            // on the note they are already editing in the pane.
            'live' => $editing && $selected !== null ? (string) $selected->id : null,
            'pick' => $pick,
            // ⚠️ THERE IS NO `stateLine` ON THIS WIRE, AND THAT IS THE
            // ANSWER, NOT AN OMISSION. It shipped here as a hard-coded `null`
            // so the wire would name the `{text, bad}` shape — but the server
            // can never say anything else: `notes.blade.php:1118`'s live region
            // starts empty and is filled only by an autosave that has not
            // happened. The container owns the sentence (`liveSave.ts` hands
            // it `say(message, bad)`) and passes `NotePane` its own object, so
            // a field that is always null could only ever overwrite the one
            // that is sometimes true.
            // ⚠️ NOT IN §3.4 — an addition. `notes.js:934` disabled the board
            // picker after the FIRST save, because every save after the
            // create goes to `update()`, which ignores it. True whenever the
            // note this compose pane is drawing already exists — ordinarily
            // false, since a genuine `?new=1` has no `$selected` yet, but a
            // real answer rather than a hard-coded one for whatever reaches
            // this state with both set.
            'compose' => $writing
                ? ['locked' => $selected !== null] + ($journalDay === null ? [] : ['journal' => ['day' => $journalDay]])
                : null,
            // The title field's starting text: a day note is named for its day.
            'titleDefault' => $journalDay ?? '',
        ];
    }

    /**
     * The sort picker.
     *
     * @param TaskNoteSort $sort
     * @param array<string, string> $sortNames
     * @param \Closure $notesQuery
     * @return array<string, mixed>
     */
    private static function sortPicker(TaskNoteSort $sort, array $sortNames, \Closure $notesQuery): array
    {
        $options = [];

        foreach ($sortNames as $key => $said) {
            $options[] = [
                'href' => $notesQuery(['nsort' => $key, 'nshow' => null]),
                'label' => $said,
                'glyph' => $key === '' ? 'fas fa-grip-lines' : 'fas fa-arrow-down-a-z',
                'color' => null,
                'current' => $sort->key === $key,
            ];
        }

        return [
            'on' => !$sort->isManual(),
            'glyph' => 'fas fa-arrow-down-short-wide',
            'tooltip' => __('app.note_sort'),
            'current' => $sortNames[$sort->key] ?? $sortNames[''],
            'title' => __('app.note_sort'),
            'options' => $options,
        ];
    }

    /**
     * The folder picker.
     *
     * ⚠️ THE SENTINEL FIRST, THEN THE CONSTANT, THEN THE SHELVES — §3.5's
     * warning. Built any other order and "Any" and "Unfiled" swap.
     *
     * @param string $folderChosen
     * @param array<string, string> $folderNames
     * @param \Closure $notesQuery
     * @return array<string, mixed>
     */
    private static function folderPicker(string $folderChosen, array $folderNames, \Closure $notesQuery): array
    {
        $choices = ['' => __('app.note_folder_any')]
            + [TaskNoteFilters::UNFILED => __('app.notes_unfiled')]
            + $folderNames;

        $options = [];

        foreach ($choices as $key => $said) {
            $options[] = [
                'href' => $notesQuery(['nfolder' => $key, 'nshow' => null]),
                'label' => $said,
                'glyph' => $key === '' ? 'fas fa-asterisk' : ($key === TaskNoteFilters::UNFILED ? 'fas fa-inbox' : 'fas fa-folder'),
                'color' => null,
                'current' => (string) $folderChosen === (string) $key,
            ];
        }

        $current = $folderChosen === ''
            ? __('app.note_folder_any')
            : ($folderChosen === TaskNoteFilters::UNFILED
                ? __('app.notes_unfiled')
                : (string) preg_replace('/^\x{2003}+/u', '', $folderNames[$folderChosen] ?? __('app.note_folder_any')));

        return [
            'on' => $folderChosen !== '',
            'glyph' => 'fas fa-folder',
            'tooltip' => __('app.note_folder'),
            'current' => $current,
            'title' => __('app.note_folder'),
            'options' => $options,
            // A chip's ✕: this narrowing dropped, every other kept, back to page one.
            'clearHref' => $notesQuery(['nfolder' => null, 'nshow' => null]),
        ];
    }

    /**
     * The "whose" picker.
     *
     * @param string $editorChosen
     * @param array<string, string> $editorNames
     * @param \Closure $notesQuery
     * @return array<string, mixed>
     */
    private static function editorPicker(string $editorChosen, array $editorNames, \Closure $notesQuery): array
    {
        $choices = ['' => __('app.note_by_anyone')] + $editorNames;

        $options = [];

        foreach ($choices as $key => $said) {
            $options[] = [
                'href' => $notesQuery(['nby' => $key, 'nshow' => null]),
                'label' => $said,
                'glyph' => $key === '' ? 'fas fa-asterisk' : 'fas fa-user',
                'color' => null,
                'current' => (string) $editorChosen === (string) $key,
            ];
        }

        return [
            'on' => $editorChosen !== '',
            'glyph' => 'fas fa-user-pen',
            'tooltip' => __('app.note_by'),
            'current' => $editorChosen === '' ? __('app.note_by_anyone') : ($editorNames[$editorChosen] ?? __('app.note_by_anyone')),
            'title' => __('app.note_by'),
            'options' => $options,
            // A chip's ✕: this narrowing dropped, every other kept, back to page one.
            'clearHref' => $notesQuery(['nby' => null, 'nshow' => null]),
        ];
    }

    /**
     * The board's own words.
     *
     * @param string $labelChosen
     * @param Collection<int, \App\Models\Label> $labels
     * @param array<string, string> $labelNames
     * @param \Closure $notesQuery
     * @return array<string, mixed>
     */
    private static function labelPicker(string $labelChosen, Collection $labels, array $labelNames, \Closure $notesQuery): array
    {
        $options = [[
            'href' => $notesQuery(['nlabel' => null, 'nshow' => null]),
            'label' => __('app.note_label_any'),
            'glyph' => 'fas fa-asterisk',
            'color' => null,
            'current' => $labelChosen === '',
        ]];

        foreach ($labels as $one) {
            $chip = self::labelChip($one);

            $options[] = [
                'href' => $notesQuery(['nlabel' => $chip['id'], 'nshow' => null]),
                'label' => $chip['name'],
                'glyph' => null,
                'color' => $chip['color'],
                'current' => (string) $labelChosen === (string) $chip['id'],
            ];
        }

        return [
            'on' => $labelChosen !== '',
            'glyph' => 'fas fa-tag',
            'tooltip' => __('app.note_label'),
            'current' => $labelChosen === '' ? __('app.note_label_any') : ($labelNames[$labelChosen] ?? __('app.note_label_any')),
            'title' => __('app.note_label'),
            'options' => $options,
            // A chip's ✕: this narrowing dropped, every other kept, back to page one.
            'clearHref' => $notesQuery(['nlabel' => null, 'nshow' => null]),
        ];
    }

    /**
     * The search form's hidden fields — `$boardQuery`, already flattened, then
     * this page's own state minus the words themselves.
     *
     * @param array<string, mixed> $boardQuery
     * @param array<string, string> $notesState
     * @return array<int, array{name: string, value: string}>
     */
    private static function searchHidden(array $boardQuery, array $notesState): array
    {
        $hidden = [['name' => 'view', 'value' => 'notes']];

        foreach ($boardQuery as $key => $value) {
            foreach ((is_array($value) ? $value : [$value]) as $one) {
                if (is_scalar($one)) {
                    $hidden[] = [
                        'name' => $key . (is_array($value) ? '[]' : ''),
                        'value' => (string) $one,
                    ];
                }
            }
        }

        foreach (\Illuminate\Support\Arr::except($notesState, ['nq', 'nshow']) as $key => $value) {
            $hidden[] = ['name' => $key, 'value' => (string) $value];
        }

        return $hidden;
    }

    /**
     * Every order this screen offers, named — `notes.blade.php`'s own
     * `$sortNames` build.
     *
     * @return array<string, string>
     */
    private static function sortNames(): array
    {
        $names = [];

        foreach (TaskNoteSort::OPTIONS as $key) {
            $names[$key] = __('app.note_sort_' . ($key === '' ? 'manual' : $key));
        }

        return $names;
    }

    /**
     * `LabelChipShape`, colour re-validated exactly as `SearchScreen::labelChip()`
     * does — a row predating `LabelRequest`'s regex reaches this unguarded
     * otherwise.
     *
     * @param \App\Models\Label $label
     * @return array{id: int, name: string, color: string|null}
     */
    private static function labelChip($label): array
    {
        $color = preg_match('/^#[0-9a-fA-F]{6}$/', (string) $label->color) === 1 ? $label->color : null;

        return [
            'id' => (int) $label->id,
            'name' => (string) $label->name,
            'color' => $color,
        ];
    }

    /**
     * `NotesLabels` — the top-level sentence bag.
     *
     * ⚠️ EIGHT FIELDS BEYOND §3.11'S FIFTEEN, REPORTED RATHER THAN SILENT:
     * `titleLabel`/`titlePlaceholder` (the title field's aria-label and
     * placeholder — `note_title`/`note_title_placeholder`, used by both the
     * composer and the editing pane and named nowhere in the contract),
     * `delete` (`note_delete`, the note's own delete button), `deleteFolder`
     * (`note_folder_delete`, the shelf's delete button — distinct from
     * `NoteGroup.deleteForm.confirm`, which is the dialog's own text),
     * `renameFolder` (`note_folder_rename`, the pencil's tooltip — the fix
     * round corrected `NoteGroup.rename.label` to say the same thing; this
     * top-level copy is unread today and kept rather than removed, since a
     * batch's report named it and nothing in this round asked for it gone),
     * `folderOrNew` (`note_folder_or_new`, the composer's inline
     * shelf-or-new-name field), and `workspaceHint`/`workspaceLabel`
     * (`note_workspace_hint`/`workspace`, the composer's board picker). None
     * of `notes.blade.php`'s 79 `__()` calls is left stranded; see this
     * class's own report for the full accounting.
     *
     * ⚠️ THE FIX ROUND'S OWN THREE ADDITIONS: `noteMenu` (`app.note_menu`,
     * the row's ⋯), `closePanel` (`app.js.close_panel`, a picker's own ✕ —
     * read from the `js` group by name, the same way `refused` already is).
     *
     * @return array<string, string>
     */
    private static function labels(): array
    {
        return [
            'countChipTitle' => __('app.notes_count_title'),
            'newNote' => __('app.note_new'),
            'importNote' => __('app.note_import'),
            'importHint' => __('app.note_import_hint'),
            'newFolder' => __('app.note_folder_new'),
            'folderNamePrompt' => __('app.note_folder_name'),
            'searchPlaceholder' => __('app.notes_search'),
            'searchLabel' => __('app.notes_search'),
            'clear' => __('app.notes_clear'),
            'pinnedOnly' => __('app.note_pinned_only'),
            // ⚠️ THE SAME STRING AS `notes.blade.php`'s `aria-label` on
            // `<aside class="tasks-notes-list">`, reused rather than shipped
            // twice.
            'backToList' => __('app.notes_view'),
            'readOnly' => __('app.note_read_only'),
            'pickHint' => __('app.note_pick_hint'),
            // ⚠️ READ FROM THE `js` GROUP BY NAME, exactly as
            // `FilesController::pickers()` reads `closePanel` — one sentence,
            // defined once, rather than a second top-level key saying the
            // same words.
            'refused' => __('app.js.save_failed'),
            'titleLabel' => __('app.note_title'),
            'titlePlaceholder' => __('app.note_title_placeholder'),
            'delete' => __('app.note_delete'),
            'deleteFolder' => __('app.note_folder_delete'),
            'renameFolder' => __('app.note_folder_rename'),
            'folderOrNew' => __('app.note_folder_or_new'),
            'workspaceHint' => __('app.note_workspace_hint'),
            'workspaceLabel' => __('app.workspace'),
            // ⚠️ QUICK ADD'S OWN TWO WORDS, READ FROM THE SAME KEYS
            // `QuickAddChrome::labels()` does (`pickFilter`/`boardNoMatch`) —
            // the composer's board picker now draws quick add's own
            // `BoardPanel`, so the filter field and the no-match line say
            // exactly what that panel already says everywhere else.
            'workspacePickFilter' => __('app.search_pick_filter'),
            'workspaceNoMatch' => __('app.js.board_no_match'),
            'noteMenu' => __('app.note_menu'),
            'closePanel' => __('app.js.close_panel'),
            // ⚠️ THE ONE STRING OF THE SIXTY THAT REACHED NOTHING until the
            // review found it — `note-row.blade.php:83`'s `title=` on a pinned
            // row's thumbtack. The glyph is drawn; only the word a reader gets
            // by hovering it was lost.
            'pinnedTitle' => __('app.note_pinned'),
            'sharedTitle' => __('app.note_is_shared'),
            // ⚠️ SAID AT SCREEN LEVEL, AND UNGATED. This sentence used to
            // reach the browser only inside `pane.editor.filing`, which the
            // server builds only while a note is being written or edited — so
            // the moment the drag confirmation began firing with no note open
            // it would have asked `window.confirm('')`: a dialog with no
            // question in it. It is not a fact about the open note; it is what
            // this page says before a drop makes somebody's note public, and
            // anybody who can drag needs it whether or not they may share.
            'sharedConfirm' => __('app.share_folder_confirm'),
            // Nested folders (D4): "Move to…"'s top level, and the question
            // before a folder moves under a published one. Root keys, off the
            // browser's `js` payload — this screen hears them from the server.
            'folderTopLevel' => __('app.folder_top_level'),
            'folderMoveConfirm' => __('app.share_folder_move_confirm'),
        ];
    }

    /**
     * Where "From template" creates, one per writable workspace, the anchor's first.
     *
     * @param array<int, array{id: int, workspace?: ?string}> $boards
     * @return list<array{tenantId: int, createUrl: string, name: ?string}> `name`: the workspace's, off the boards the reader writes to.
     */
    private static function templateTargets(Space $found, string $spaceRoot, array $boards): array
    {
        $tenants = $boards === [] ? [] : DB::table('spaces')->whereIn('id', array_column($boards, 'id'))->pluck('tenant_id', 'id')->all();
        $out = [(int) $found->tenant_id => $spaceRoot . '/notes'];
        $names = [];

        foreach ($boards as $board) {
            $tenant = (int) ($tenants[(int) $board['id']] ?? 0);
            $names[$tenant] ??= $board['workspace'] ?? null;

            if ($tenant !== 0 && !isset($out[$tenant])) {
                $out[$tenant] = SpacePath::for((int) $board['id']) . '/notes';
            }
        }

        return array_map(static fn (int $tenant, string $url): array => ['tenantId' => $tenant, 'createUrl' => $url, 'name' => $names[$tenant] ?? null], array_keys($out), array_values($out));
    }
}
