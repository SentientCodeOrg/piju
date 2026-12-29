<?php

namespace App\Services;

use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\PublishedNote;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;

/**
 * Publishing one note — or one folder of them — to the web, and resolving the
 * address again for somebody who has no account.
 *
 * {@see SpacePublication} is this class one screen back, and every rule it
 * states holds here unchanged: the token names a PUBLISHER whose memberships
 * become the tenant context, every row is then read as that person, and there
 * is ONE answer for every refusal — null, rendered as one 404, because a
 * distinct status tells whoever holds a dead address why it died. Read that
 * class's header for the reasoning. This one records what is different.
 *
 * ⚠️ FIRST: THE SUBJECT IS A NOTE **OR** A FOLDER, and a folder publishes as a
 * SET whose membership is whatever is in it when somebody opens the link.
 * Moving a note into a published folder publishes it, with nobody pressing
 * anything — which is the useful behaviour and the dangerous one at once. The
 * product's answer is not to weaken it but to SAY so: the folder is marked as
 * shared everywhere a note can be put into it, and filing one there asks
 * first. See `NoteFolderShare` and the design doc.
 *
 * ⚠️ SECOND: PUBLISHING IS THE BOARD OWNER'S, exactly as a board's is, and
 * not the note's author's. It is tempting to let whoever wrote a note share
 * it — but a publication is an address, whoever holds it is a reader nobody
 * wrote down, and the person who has to answer for that is the person who
 * decides who the board is for. An editor arranges a board; the owner decides
 * who it is for.
 *
 * ⚠️ THIRD: A NOTE HAS NO SCREENS, so there is no `view` to fix and no
 * equivalent of `SpaceTabs::allows()` to re-ask. What a note is is prose, and
 * there is one way to read prose.
 *
 * @package App\Services
 */
class NotePublication
{
    /**
     * How long a fetch waits before writing `last_viewed_at` again.
     *
     * A published note can be embedded in a wallboard, exactly as a board can.
     */
    private const TOUCH_EVERY_SECONDS = 3600;

    /**
     * Largest number of notes a published FOLDER will draw.
     *
     * ⚠️ CAPPED IN SQL, like `PublishedBoard::MAX_CARDS`, because this is one
     * of the product's few unauthenticated endpoints that renders rows. A
     * folder with four thousand notes in it is a page nobody reads and a query
     * anybody on the internet can ask for.
     */
    public const MAX_NOTES = 200;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    // ---------------------------------------------------------------- reading

    /**
     * The publication on one note, for somebody who may decide about it.
     *
     * @param int $noteId
     * @param int $adminId
     * @return PublishedNote|null
     * @throws TaskAccessDenied
     */
    public function forNote(int $noteId, int $adminId): ?PublishedNote
    {
        $note = $this->noteOr404($noteId, $adminId);
        $this->assertMayPublish((int) $note->space_id, $adminId);

        return $this->row('note_id', $noteId);
    }

    /**
     * The publication on one folder, for somebody who may decide about it.
     *
     * @param int $folderId
     * @param int $adminId
     * @return PublishedNote|null
     * @throws TaskAccessDenied
     */
    public function forFolder(int $folderId, int $adminId): ?PublishedNote
    {
        $folder = $this->folderOr404($folderId, $adminId);
        $this->assertMayPublish((int) $folder->space_id, $adminId);

        return $this->row('folder_id', $folderId);
    }

    /**
     * Which of a board's folders are published, keyed by id.
     *
     * ⚠️ THE ONE READ THAT ASKS NOTHING ABOUT THE CALLER, and deliberately:
     * it feeds the WARNING on the filing controls, which everybody who can
     * file a note has to see. "This folder is shared" is not a credential —
     * the address is, and this never returns one.
     *
     * @param int|array<int, int> $space
     * @return array<int, bool> folder id => true
     */
    public function sharedFolderIds(int|array $space): array
    {
        $ids = array_values(array_filter(array_map('intval', is_array($space) ? $space : [$space])));

        if ($ids === []) {
            return [];
        }

        // ⚠️ AND EVERY SHELF UNDER A PUBLISHED ONE (D4): a folder publishes
        // its subtree, so the derived flag — and every client's filing warning
        // built on it — covers subfolders unchanged. One recursive query.
        try {
            $roots = PublishedNote::query()
                ->whereIn('space_id', $ids)
                ->whereNotNull('folder_id')
                ->pluck('folder_id')
                ->all();

            return array_fill_keys(NoteFolder::subtreeIds($roots), true);
        } catch (\Throwable $e) {
            // Degrades, like every read on a young table: the filing controls
            // lose their warning rather than the screen losing its notes.
            report($e);

            return [];
        }
    }

    /**
     * Which of these notes are readable from the open web, keyed by id.
     *
     * ⚠️ TWO WAYS TO BE PUBLIC, AND BOTH COUNT. A note has a publication of
     * its own, or it sits in a folder that has one — a folder publishes as a
     * SET. An icon that showed only the first would be telling somebody a note
     * is private on the very screen where they filed it into a shared folder.
     *
     * ⚠️ ASKS NOTHING ABOUT THE CALLER, like {@see sharedFolderIds()} beside
     * it, and for the same reason: "this is public" is not a credential, and
     * everybody who can see the note needs to know it. The address is the
     * credential and this never returns one.
     *
     * @param int|array<int, int> $space One board, or every board the page
     *        can draw a note from.
     * @param array<int, int> $noteIds
     * @param array<int, int|null> $folderOf note id => its folder, or null.
     * @return array<int, bool> note id => true
     */
    public function publicNoteIds(int|array $space, array $noteIds, array $folderOf): array
    {
        // ⚠️ BOARDS, PLURAL, because `/mine` spans every personal board the
        // reader has and a note on any of them can be on the page. Scoped to
        // one board, a note published on ANOTHER of them drew no globe while
        // the toolbar's "shared only" filter — which correlates
        // `published_notes.space_id` with `notes.space_id` per row — listed it
        // anyway: a list of shared notes, none of which looked shared.
        $spaceIds = array_values(array_unique(array_filter(
            array_map('intval', is_array($space) ? $space : [$space])
        )));

        if ($noteIds === [] || $spaceIds === []) {
            return [];
        }

        try {
            $rows = PublishedNote::query()
                ->whereIn('space_id', $spaceIds)
                ->where(function ($scoped) use ($noteIds): void {
                    $scoped->whereIn('note_id', $noteIds)->orWhereNotNull('folder_id');
                })
                ->get(['note_id', 'folder_id']);
        } catch (\Throwable $e) {
            report($e);

            return [];
        }

        $ownIds = [];
        $roots = [];

        foreach ($rows as $row) {
            if ($row->folder_id !== null) {
                $roots[] = (int) $row->folder_id;

                continue;
            }

            $ownIds[(int) $row->note_id] = true;
        }

        // A published folder publishes its subtree (D4).
        try {
            $shelves = array_fill_keys(NoteFolder::subtreeIds($roots), true);
        } catch (\Throwable $e) {
            report($e);
            $shelves = [];
        }

        $public = [];

        foreach ($noteIds as $id) {
            $id = (int) $id;
            $shelf = $folderOf[$id] ?? null;

            if (array_key_exists($id, $ownIds) || ($shelf !== null && array_key_exists((int) $shelf, $shelves))) {
                $public[$id] = true;
            }
        }

        return $public;
    }

    /**
     * The row, with no question asked about who is looking.
     *
     * @param string $column
     * @param int $id
     * @return PublishedNote|null
     */
    private function row(string $column, int $id): ?PublishedNote
    {
        try {
            /** @var PublishedNote|null $row */
            $row = PublishedNote::query()->where($column, $id)->first();
        } catch (\Throwable $e) {
            report($e);

            return null;
        }

        return $row;
    }

    // ---------------------------------------------------------------- writing

    /**
     * Publish a note or a folder, or edit the publication it already has.
     *
     * ⚠️ THE ADDRESS SURVIVES AN EDIT, and {@see regenerate()} is the
     * deliberate way to break it — the rule `SpacePublication` states.
     *
     * @param string $kind `note` or `folder`.
     * @param int $id
     * @param int $adminId
     * @param array{title?: mixed, show_authors?: mixed, follow_links?: mixed, passphrase?: mixed, clear_passphrase?: mixed} $options
     * @return PublishedNote
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function publish(string $kind, int $id, int $adminId, array $options): PublishedNote
    {
        [$column, $spaceId] = $this->subject($kind, $id, $adminId);

        $attributes = [
            $column => $id,
            'space_id' => $spaceId,
            // Rewritten on every save: the page is rendered AS this person, so
            // whoever last edited the publication is who answers for it.
            'user_id' => $adminId,
            'title' => $this->title($options['title'] ?? null),
            'show_authors' => (bool) ($options['show_authors'] ?? false),
            'follow_links' => (bool) ($options['follow_links'] ?? false),
        ];

        // Three states, not two — see SpacePublication::publish().
        if (($options['clear_passphrase'] ?? false) === true) {
            $attributes['passphrase_hash'] = null;
        } elseif (is_string($options['passphrase'] ?? null) && $options['passphrase'] !== '') {
            $attributes['passphrase_hash'] = Hash::make($this->passphrase($options['passphrase']));
        }

        $row = $this->row($column, $id);

        if ($row === null) {
            $attributes['token'] = self::mintToken();

            /** @var PublishedNote $row */
            $row = PublishedNote::create($attributes);

            return $row;
        }

        $row->fill($attributes);
        $row->save();

        return $row;
    }

    /**
     * A new address for something already published, breaking the old one.
     *
     * @param string $kind
     * @param int $id
     * @param int $adminId
     * @return PublishedNote
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function regenerate(string $kind, int $id, int $adminId): PublishedNote
    {
        [$column] = $this->subject($kind, $id, $adminId);

        $row = $this->row($column, $id);

        if ($row === null) {
            throw new TaskRuleViolation(__('app.share_not_published'));
        }

        $row->token = self::mintToken();
        $row->save();

        return $row;
    }

    /**
     * Take a note or a folder off the web.
     *
     * A delete, not a flag — the rule `SpacePublication::revoke()` states.
     *
     * @param string $kind
     * @param int $id
     * @param int $adminId
     * @return void
     * @throws TaskAccessDenied
     */
    public function revoke(string $kind, int $id, int $adminId): void
    {
        [$column] = $this->subject($kind, $id, $adminId);

        PublishedNote::query()->where($column, $id)->delete();
    }

    // ----------------------------------------------------------- the open path

    /**
     * The publication one address names, or null.
     *
     * ⚠️ READ `SpacePublication::resolve()`'s HEADER BEFORE CHANGING A LINE OF
     * THIS. The order is: shape, row, CONTEXT, then every access question —
     * asking any of them before the context is applied answers "no" for
     * everybody, indistinguishably from a revoked token.
     *
     * @param string $token
     * @return PublishedNote|null
     */
    public function resolve(string $token): ?PublishedNote
    {
        if (!preg_match('/^[a-f0-9]{' . PublishedNote::TOKEN_LENGTH . '}$/', $token)) {
            return null;
        }

        // The read degrades rather than throwing: a 404 on a published note is
        // the right answer in the window between a deploy's checkout and its
        // migrate, and a 500 on an unauthenticated page is never one.
        try {
            /** @var PublishedNote|null $row */
            $row = PublishedNote::query()->where('token', $token)->first();
        } catch (\Throwable $e) {
            error_log('published note: lookup failed: ' . $e->getMessage());

            return null;
        }

        if ($row === null) {
            return null;
        }

        // ⚠️ THE ROW IS READ FIRST, BEFORE ANY OF IT. `published_notes` is
        // Category D in `Rls::UNPROTECTED`, so it is visible with no context
        // at all. Everything after this line is not.
        TenantContext::apply(TenantContext::membershipsFor((int) $row->user_id));

        if (!$this->access->canViewApp((int) $row->user_id)) {
            return null;
        }

        if (!$this->access->canView((int) $row->space_id, (int) $row->user_id)) {
            return null;
        }

        $space = Space::query()->find((int) $row->space_id);

        if ($space === null || $space->archived_at !== null || $space->deleted_at !== null) {
            return null;
        }

        // ⚠️ AND THE SUBJECT ITSELF, RE-READ ON EVERY FETCH. Binning a note is
        // how somebody says "this is no longer true"; a public page that went
        // on serving it would publish a retraction as though it were current.
        if ($row->isFolder()) {
            $folder = NoteFolder::query()->find((int) $row->folder_id);

            return $folder === null || (int) $folder->space_id !== (int) $row->space_id ? null : $row;
        }

        $note = Note::query()->find((int) $row->note_id);

        if ($note === null || $note->deleted_at !== null) {
            return null;
        }

        // A note moved to another board is not the note this address was
        // minted for, and the board is what the access questions above asked
        // about.
        return (int) $note->space_id === (int) $row->space_id ? $row : null;
    }

    /**
     * The prose one publication serves, read AS its publisher.
     *
     * ⚠️ `visibleTo($row->user_id)`, NEVER a bare board query. It is the same
     * rule the published board follows: a visitor sees exactly what the
     * publisher can see and not one row more, so a note the publisher lost
     * access to stops being served without anything having to notice.
     *
     * ⚠️ ONE MORE ROW THAN THE PAGE DRAWS, the rule
     * {@see PublishedBoard::tasks()} states beside `MAX_CARDS + 1`. The extra
     * row is how `PublicNoteController::forPage()` tells a folder of exactly
     * MAX_NOTES from one that was cut, without a second COUNT over the same
     * predicate — and without it, truncation was being guessed from a count
     * SQL had already capped, so a folder of exactly 200 said it was showing
     * "the first 200" of more. THE CALLER TRIMS; this hands back what it read.
     *
     * ⚠️ THE AUTHOR IS EAGER-LOADED ONLY WHERE THE PAGE PRINTS ONE. `editedBy`
     * reads `$note->editor` per note, which is a query per note — up to 200 of
     * them on an unauthenticated `no-store` route that a wallboard refetches.
     * But `show_authors` is OFF by default and short-circuits before the
     * relation is touched, so loading it unconditionally would ADD a join to
     * every page that does not print a name to pay for one that does. The
     * condition is the toggle, not the branch.
     *
     * @param PublishedNote $published
     * @return \Illuminate\Support\Collection<int, Note>
     */
    public function notesFor(PublishedNote $published)
    {
        $wanted = $published->show_authors ? ['editor'] : [];

        return $this->pageQuery($published)->with($wanted)->get();
    }

    /**
     * Whether one note is on this publication's page — the ids alone, never
     * the bodies (`PublicNoteController::file()` asks once per picture).
     *
     * @param PublishedNote $published
     * @param int $noteId
     * @return bool
     */
    public function draws(PublishedNote $published, int $noteId): bool
    {
        return $this->pageQuery($published)->limit(self::MAX_NOTES)
            ->pluck('notes.id')->map(static fn ($id): int => (int) $id)->contains($noteId);
    }

    /**
     * The page's notes, in its order, one past the cap — see {@see notesFor()}.
     *
     * @param PublishedNote $published
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function pageQuery(PublishedNote $published)
    {
        if (!$published->isFolder()) {
            return Note::visibleTo((int) $published->user_id)
                ->where('notes.id', (int) $published->note_id)
                ->limit(1);
        }

        // ⚠️ THE SUBTREE, GROUPED BY SHELF IN READING ORDER (D4): the page
        // draws a heading per subfolder, so a shelf's notes sit together.
        $order = array_keys($this->shelvesFor($published));

        return Note::visibleTo((int) $published->user_id)
            ->inSpace((int) $published->space_id)
            ->whereIn('notes.folder_id', $order === [] ? [0] : $order)
            ->orderByRaw('array_position(?::bigint[], notes.folder_id)', ['{' . implode(',', $order) . '}'])
            ->orderByRaw('CASE WHEN notes.pinned_at IS NULL THEN 1 ELSE 0 END')
            ->orderBy('notes.rank')
            ->orderBy('notes.id')
            ->limit(self::MAX_NOTES + 1);
    }

    /**
     * A published folder's shelves in reading order — itself first, then its
     * subtree depth-first — id => name, depth below it (0 for itself), and
     * the path of names from just under the published folder ("Deploy / Rollback").
     *
     * @param PublishedNote $published
     * @return array<int, array{id: int, name: string, depth: int, path: string}>
     */
    public function shelvesFor(PublishedNote $published): array
    {
        if (!$published->isFolder()) {
            return [];
        }

        $root = (int) $published->folder_id;
        $ids = NoteFolder::subtreeIds([$root]);
        $rows = NoteFolder::query()
            ->whereIn('id', $ids)
            ->where('space_id', (int) $published->space_id)
            ->orderBy('rank')->orderBy('name')->orderBy('id')
            ->get(['id', 'space_id', 'parent_id', 'name', 'rank']);

        // The root first, so it reads as depth 0 whatever its own parent is.
        $rows = $rows->sortBy(static fn (NoteFolder $one): int => (int) $one->id === $root ? 0 : 1)->values();
        $rows->firstWhere('id', $root)?->setAttribute('parent_id', null);

        $out = [];

        foreach (NoteFolder::depthFirst($rows) as $one) {
            $above = $one->depth > 1 ? ($out[(int) $one->parent_id]['path'] ?? '') . ' / ' : '';
            $out[(int) $one->id] = ['id' => (int) $one->id, 'name' => (string) $one->name, 'depth' => $one->depth, 'path' => $above . $one->name];
        }

        return $out;
    }

    /**
     * Whether a typed passphrase opens this one.
     *
     * @param PublishedNote $published
     * @param string $passphrase
     * @return bool
     */
    public function unlocks(PublishedNote $published, string $passphrase): bool
    {
        if (!$published->isLocked()) {
            return true;
        }

        return Hash::check($passphrase, (string) $published->passphrase_hash);
    }

    /**
     * Record that somebody opened it, at most once an hour.
     *
     * Never throws and never blocks the page — bookkeeping on a request a
     * stranger made.
     *
     * @param PublishedNote $published
     * @return void
     */
    public function markViewed(PublishedNote $published): void
    {
        $last = $published->last_viewed_at;

        if ($last instanceof Carbon && $last->diffInSeconds(Carbon::now()) < self::TOUCH_EVERY_SECONDS) {
            return;
        }

        try {
            PublishedNote::query()
                ->where('id', $published->id)
                ->update(['last_viewed_at' => Carbon::now()]);
        } catch (\Throwable $e) {
            error_log('published note: touch failed: ' . $e->getMessage());
        }
    }

    // ----------------------------------------------------------------- helpers

    /**
     * A new address. 32 random bytes, hex.
     *
     * @return string
     */
    public static function mintToken(): string
    {
        return bin2hex(random_bytes(PublishedNote::TOKEN_LENGTH / 2));
    }

    /**
     * Which column a kind writes, and which board it is on — asking every
     * access question on the way.
     *
     * @param string $kind
     * @param int $id
     * @param int $adminId
     * @return array{0: string, 1: int}
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function subject(string $kind, int $id, int $adminId): array
    {
        if ($kind === 'folder') {
            $folder = $this->folderOr404($id, $adminId);
            $this->assertMayPublish((int) $folder->space_id, $adminId);

            return ['folder_id', (int) $folder->space_id];
        }

        if ($kind !== 'note') {
            throw new TaskRuleViolation(__('app.share_not_published'));
        }

        $note = $this->noteOr404($id, $adminId);
        $this->assertMayPublish((int) $note->space_id, $adminId);

        return ['note_id', (int) $note->space_id];
    }

    /**
     * ⚠️ THE REFUSAL CARRIES A SPACE ID AND NOTHING ELSE MAY GO IN THAT SLOT.
     * {@see TaskAccessDenied}'s own header — "Carries the space id, so a caller
     * must decide deliberately what to reveal" — is the contract every one of
     * the product's other call sites keeps, and these two were passing the
     * NOTE's id and the FOLDER's. Nothing reads it today, which is exactly why
     * it was wrong for as long as it was: the first reader of it would have
     * been a log line naming a board that does not exist, or a screen offering
     * somebody a board id that is really a note's.
     *
     * ⚠️ AND ZERO IS THE HONEST ANSWER HERE. A note the caller cannot see is
     * also a note whose BOARD they cannot be told about, and finding one out
     * would mean re-reading the row outside the visibility scope that just
     * refused it — a read across the boundary to fill a field nobody prints.
     * Zero names no board, which is what this knows.
     *
     * @param int $noteId
     * @param int $adminId
     * @return Note
     * @throws TaskAccessDenied
     */
    private function noteOr404(int $noteId, int $adminId): Note
    {
        /** @var Note|null $note */
        $note = Note::visibleTo($adminId)->where('notes.id', $noteId)->first();

        if ($note === null) {
            throw TaskAccessDenied::invisible(0, $adminId);
        }

        return $note;
    }

    /**
     * ⚠️ THE SPACE IS KNOWN HERE, unlike {@see noteOr404()} above it, because
     * the folder is found with a bare `find()` and then asked about. So the
     * refusal names the board that refused — and only zero where there is no
     * folder and therefore no board to name.
     *
     * @param int $folderId
     * @param int $adminId
     * @return NoteFolder
     * @throws TaskAccessDenied
     */
    private function folderOr404(int $folderId, int $adminId): NoteFolder
    {
        /** @var NoteFolder|null $folder */
        $folder = NoteFolder::query()->find($folderId);

        if ($folder === null) {
            throw TaskAccessDenied::invisible(0, $adminId);
        }

        if (!$this->access->canView((int) $folder->space_id, $adminId)) {
            throw TaskAccessDenied::invisible((int) $folder->space_id, $adminId);
        }

        return $folder;
    }

    /**
     * The board, if this person may decide who its prose is for.
     *
     * ⚠️ `canManageSpace()`, WHICH IS THE OWNER — see this class's header for
     * why it is not the note's author.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return Space
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function assertMayPublish(int $spaceId, int $adminId): Space
    {
        $space = Space::query()->find($spaceId);

        if ($space === null || !$this->access->canView($spaceId, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        if (!$this->access->canManageSpace($spaceId, $adminId)) {
            throw TaskAccessDenied::needsRole($spaceId, $adminId, SpaceMember::ROLE_OWNER);
        }

        // ⚠️ A PERSONAL BOARD IS ALLOWED HERE, AND IS NOT ON A BOARD.
        // {@see SpacePublication::assertMayPublish()} refuses one, because
        // publishing a whole personal board puts a person's own working list
        // on the web as a surface. A NOTE is the other case: somebody keeps a
        // recipe, a reading list or a handover in their own notes and wants to
        // send one of them to somebody, and there is no workspace board that
        // it belongs on. The reader is the board's owner by construction
        // (`personalFor()` writes the `space_members` row at ROLE_OWNER), so
        // the check above already asked the only question that matters, and
        // `/n/{token}` renders as the publisher either way — see resolve().
        return $space;
    }

    /**
     * The publication's own name, trimmed, or null for the subject's.
     *
     * @param mixed $title
     * @return string|null
     */
    private function title($title): ?string
    {
        $words = trim((string) (is_string($title) ? $title : ''));

        return $words === '' ? null : mb_substr($words, 0, 160);
    }

    /**
     * A passphrase, or a refusal saying why.
     *
     * @param string $passphrase
     * @return string
     * @throws TaskRuleViolation
     */
    private function passphrase(string $passphrase): string
    {
        if (mb_strlen($passphrase) < PublishedNote::PASSPHRASE_MIN) {
            throw new TaskRuleViolation(__('app.publish_passphrase_short', [
                'min' => PublishedNote::PASSPHRASE_MIN,
            ]));
        }

        return $passphrase;
    }
}
