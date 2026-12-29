<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Attachment;
use App\Models\Task;
use App\Models\Note;
use App\Models\Label;
use App\Models\NoteFolder;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Collab\CollabDocs;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * A board's notes: what the team knows, as opposed to what it has to do.
 *
 * ⚠️ ACCESS IS THE BOARD'S, AND ONLY THE BOARD'S. A note has no assignee, no
 * followers and no membership of its own, so every question here is asked of
 * {@see TaskAccessService} about `space_id`. That is deliberately weaker
 * machinery than a task's: `roleInTask()` exists because a task can be on
 * several boards, and a note is on exactly one.
 *
 * ⚠️ EDITING IS COLLECTIVE. Anybody with the board's editor role may rewrite
 * any note on it, including one somebody else began — shared knowledge with a
 * single owner is knowledge that goes stale the day they leave. `updated_by` is
 * therefore "ask this person", not a lock: it names who touched it last and
 * gates nothing. A comment works the other way round (only its author may
 * rewrite it) because a comment is somebody's words and a note is the board's.
 *
 * ⚠️ **THIS CLASS DUAL-WRITES `position` AND `rank`, AND THE TWO DO NOT MEAN
 * THE SAME THING.** Phase 3 stage 2 of
 * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`, and **stage 4
 * has since flipped the read onto `rank`** — {@see TaskNoteSort::apply()} and
 * {@see self::folders()} compose the two ranks the list is drawn in, with
 * `position` kept underneath as the tie-break. `position` is still WRITTEN
 * everywhere it was, because the wire is still an absolute index until stage 5.
 * The invariant this class is worth anything for is therefore still mechanical:
 * *wherever this class writes `position`, it writes a `rank` in the same
 * breath* — and, because a note's rank is scoped to its shelf, *wherever
 * this class moves a note between shelves* as well, since that changes which
 * ranks it is compared against. {@see self::noteRankAt()},
 * {@see self::nextFolderRank()} and {@see self::spreadRanksOver()} are the only
 * three places that mint one.
 *
 * ⚠️ **WITH ONE ARGUED EXCEPTION, AND IT IS THE INTERESTING LINE IN THE FILE.**
 * {@see self::renumber()} rewrites `position` for EVERY note on the board after
 * a drop, because a board-wide integer leaves it no choice, and rewrites `rank`
 * on the ONE shelf that was dropped into. The notes on the other shelves sit in
 * the same order relative to each other as they did before the drop, and their
 * ranks already say so — so a rank write there would be the space-wide
 * renumbering this phase exists to delete, performed in the representation
 * built to avoid it. The two loops standing side by side in that method are the
 * old shape and the new one, and stage 3 keeps the second.
 *
 * ⚠️ **A NOTE'S RANK IS PER SHELF; `position` IS PER BOARD. THEY ARE NOT
 * EXPECTED TO SORT THE SAME ON THEIR OWN.** {@see self::renumber()} walks the
 * whole space with a single counter — unfiled notes first, then each shelf in
 * the shelves' own order — so `task_notes.position` is not "where this note
 * sits on its shelf": it is a **composite**, the folder's order and the note's
 * order within it flattened into one integer. Two consequences, and the second
 * is the reason this class does not copy the shape:
 *
 *  1. To compare the two orderings you must **compose** the rank side —
 *     `(unfiled first, folder rank, note rank)` — never read `task_notes.rank`
 *     on its own. A test that sorts notes by rank alone and expects the
 *     `position` order is asserting something this design deliberately does not
 *     promise.
 *  2. **Moving one folder renumbers every note in the space** under `position`.
 *     A space-wide rank would reproduce exactly that, which is the one property
 *     worth spending a phase to be rid of. Scoped to the folder,
 *     {@see self::reorderFolders()} writes `task_note_folders.rank` and touches
 *     no note at all, and a drop writes ranks for the one shelf it landed on.
 *
 * ⚠️ **AND THE COMPOSED ORDER IS THE ORDER THE SCREEN DRAWS, WHICH `position`
 * ONLY AGREES WITH AFTER A RENUMBER.** Two paths write a `position` that is
 * momentarily not the reading order: {@see self::create()} gives a new note the
 * top of the WHOLE board's numbering even when it is filed on the last shelf,
 * and {@see self::reorderFolders()} moves a shelf without renumbering the notes
 * under it. In both the screen is right and the flat `position` sequence is
 * stale until the next drop. The composed rank order is right in both cases
 * immediately — which is the improvement, not a disagreement to reconcile.
 *
 * ⚠️ **NEVER `<`, `>`, `sort()`, `max()` OR `min()` ON A RANK.** PHP compares
 * numeric strings numerically, so `'9' < '10'` is true here and false in every
 * collation and in SQLite: `sort(['11','9','i'])` gives `9,11,i` where the
 * database gives `11,9,i`. This class uses `strcmp()` and `ORDER BY` only. See
 * {@see Rank}'s header, which is the argument for every other choice the column
 * embodies.
 *
 * @package App\Services
 */
class TaskNoteService
{
    /**
     * @param TaskAccessService $access
     * @param TaskNotifier $notifier
     * @param TaskEventRecorder $events
     * @param TaskService $tasks
     * @param NoteLinkIndex $links
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskNotifier $notifier,
        private readonly TaskEventRecorder $events,
        private readonly TaskService $tasks,
        private readonly NoteLinkIndex $links = new NoteLinkIndex()
    ) {
    }

    /**
     * How many notes a shelf shows before its "Show more", and how many each
     * press adds (dev-docs/2026-10-03-notes-lazy-loading.md).
     */
    public const SHELF_CHUNK = 50;

    /**
     * The deepest a shelf goes (owner decision 4): past it the foot says to
     * search or filter, because every re-ask ships every loaded row.
     */
    public const SHELF_CAP = 300;

    /**
     * How many pinned notes the strip at the top will draw.
     *
     * ⚠️ NOT PAGINATED, AND THAT IS THE POINT: a pin means "read this first",
     * and a first thing on page four is not one. The cap exists only so a board
     * that pinned everything cannot push the list off the screen — reaching it
     * is a filing problem, and the strip says so.
     */
    public const PINNED_CEILING = 20;

    /**
     * Every shelf's true count and its first rows, narrowed and ordered as the
     * reader asked — rows replaced on every ask, never merged, so no sort can
     * duplicate or drop one.
     *
     * ⚠️ THE PINNED ONES ARE NOT IN HERE. They are their own strip — see
     * {@see self::pinnedFor()}.
     *
     * ⚠️ THE CALLER HAS ALREADY RESOLVED THE BOARD through the 404 scope; the
     * `visibleTo()` inside the filters is the second gate, not the first.
     *
     * ⚠️ AN ARRAY IS A SPAN (My tasks, /notes). See {@see TaskNoteFilters::scope()}.
     *
     * @param int|array<int, int> $space One board, or a span.
     * @param int $adminId
     * @param TaskNoteFilters $filters
     * @param TaskNoteSort $sort
     * @param iterable<NoteFolder> $folders The scope's shelves; a note on any
     *        other is unfiled, as in {@see self::groupRows()}.
     * @param array<string, int> $show Depth per group key (`unfiled`,
     *        `folder-<id>`); clamped here to [SHELF_CHUNK, SHELF_CAP] and the count.
     * @return array{rows: Collection<int, Note>, counts: array<string, int>, limits: array<string, int>}
     */
    public function shelves(
        int|array $space,
        int $adminId,
        TaskNoteFilters $filters,
        TaskNoteSort $sort,
        iterable $folders,
        array $show = []
    ): array {
        $query = $filters->scope($space, $adminId)->whereNull('notes.pinned_at');

        // ⚠️ THE ARRANGED ORDER IS ONE BOARD'S, so a span reads them a board at
        // a time. A note's rank is scoped to its shelf and a shelf to its board
        // ({@see TaskNoteSort::apply()}); across four boards those numbers were
        // minted against four different sets of neighbours. Only under MANUAL.
        if (is_array($space) && count($space) > 1 && $sort->isManual()) {
            $query->orderBy('notes.space_id');
        }

        // ⚠️ THE SELECT COMES AFTER apply(), so it replaces AUTHOR's `notes.*`.
        // ponytail: a board with ~50k notes ships 50k ids to PHP; move to row_number() over (partition by folder_id) if a profile shows it.
        $scan = $sort->apply($query)->select('notes.id', 'notes.folder_id')->toBase()->get();

        $known = [];

        foreach ($folders as $folder) {
            $known[(int) $folder->id] = true;
        }

        $counts = [];
        $keep = [];

        foreach ($scan as $one) {
            $key = ($one->folder_id !== null && isset($known[(int) $one->folder_id]))
                ? 'folder-' . (int) $one->folder_id
                : 'unfiled';
            $counts[$key] = ($counts[$key] ?? 0) + 1;

            if ($counts[$key] <= max(self::SHELF_CHUNK, min(self::SHELF_CAP, $show[$key] ?? 0))) {
                $keep[] = (int) $one->id;
            }
        }

        $limits = [];

        foreach ($counts as $key => $count) {
            $limits[$key] = min($count, max(self::SHELF_CHUNK, min(self::SHELF_CAP, $show[$key] ?? 0)));
        }

        $order = array_flip($keep);
        $rows = Note::query()
            ->whereIn('notes.id', $keep === [] ? [0] : $keep)
            ->with(['editor', 'folder', 'labels'])
            ->get()
            ->sortBy(static fn (Note $note): int => $order[(int) $note->id])
            ->values();

        return ['rows' => $rows, 'counts' => $counts, 'limits' => $limits];
    }

    /**
     * What the board put at the top.
     *
     * ⚠️ THE CEILING SCALES WITH THE SPAN. One `LIMIT 20` across `/notes`'
     * every visible board let one board's pins crowd out another's entirely;
     * 20 per board in the span keeps one query and loses nothing a single
     * board would have shown.
     *
     * @param int|array<int, int> $space One board, or a span.
     * @param int $adminId
     * @param TaskNoteFilters $filters
     * @return Collection<int, Note>
     */
    public function pinnedFor(int|array $space, int $adminId, TaskNoteFilters $filters): Collection
    {
        return $filters->withoutPinned()
            ->scope($space, $adminId)
            ->whereNotNull('notes.pinned_at')
            ->with(['editor', 'folder', 'labels'])
            // Most recently pinned first: two pins need an order, and this is
            // the one that needs no second column.
            ->orderByDesc('notes.pinned_at')
            ->orderByDesc('notes.id')
            ->limit(self::PINNED_CEILING * (is_array($space) ? max(1, count($space)) : 1))
            ->get();
    }

    /**
     * Write a note.
     *
     * ⚠️ AN ATTRIBUTE ARRAY, like {@see TaskService::create()} — and its
     * sibling {@see self::update()} needs it for a reason this one does not: a
     * key that is absent there means "leave it alone", which a positional
     * argument cannot say.
     *
     * ⚠️ IDEMPOTENT WHERE THE CALLER MINTED A TOKEN, and the reason is a
     * composer that saves itself: its FIRST save is a create, and a create that
     * saves itself is a create that RETRIES itself with nobody asked whether it
     * should. The failure is the one {@see TaskService::create()} closes for
     * tasks — the request that failed IN TRANSPORT after this method committed
     * — and it is closed here the same way, in the same two layers:
     *
     *   - the LOOKUP below is the polite path, which answers a retry with the
     *     note it already made;
     *   - `uniq_task_notes_client_token` is the guard, because two retries
     *     arriving at the same moment both find nothing and both insert. Only
     *     the database can break that tie; the loser reads the winner back
     *     rather than failing a create that, from outside, worked.
     *
     * A caller that mints nothing — `fromTask()`, the seeder, the composer's
     * form as it stands — is unaffected: the column stays NULL, and a UNIQUE
     * index holds any number of those.
     *
     * ⚠️ `journal_day` (`Y-m-d`) MAKES IT THE DAY NOTE (D1 of
     * dev-docs/2026-10-29-daily-note.md): only on a personal board the actor
     * owns, one live note per person per day per WORKSPACE, filed by the server
     * (`folder_id` is ignored), titled with the day when untitled, and seeded
     * from the workspace's "Daily" template when the `body` KEY is absent, a
     * body of `''` stays empty. A day that already has a live note answers THAT
     * note, and the caller tells it apart by `foundForDay` (a replay of the caller's
     * OWN token also answers the note it made, and is not "found": nothing else wrote it).
     *
     * @param int $spaceId
     * @param array<string, mixed> $attributes title, body, folder_id, client_token, heard, journal_day.
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function create(int $spaceId, array $attributes, int $actorId): Note
    {
        $this->assertCanWrite($spaceId, $actorId);

        $day = $this->journalDayOf($attributes);
        $token = $this->clientToken($attributes);
        $space = null;

        // ⚠️ BEFORE THE TOKEN LOOKUP: a fresh token for a day that is already
        // written is not a retry, it is a second composer, and both must land on
        // the one note. Asked of the board's WORKSPACE only: the index is per
        // workspace, and a day note in a workspace the person has left is not seen.
        if ($day !== null) {
            $space = Space::visibleTo($actorId)->find($spaceId);

            if ($space === null || !$space->isPersonalMineTo($actorId)) {
                throw new TaskRuleViolation(__('api.journal_not_personal'));
            }

            $today = $this->journalOn($actorId, $day, (int) $space->tenant_id);

            if ($today !== null) {
                return $this->foundForDay($today, $token);
            }
        }

        $body = $day !== null && !array_key_exists('body', $attributes)
            ? $this->journalTemplate((int) $space->tenant_id)
            : (string) ($attributes['body'] ?? '');

        // ⚠️ BEFORE THE INSERT, so an ordinary retry never reaches the index at
        // all. It is checked AFTER the write right can be asserted, because an
        // answer here still tells the caller a note exists.
        if ($token !== null) {
            $already = $this->noteForToken($token, $spaceId, $actorId);

            if ($already !== null) {
                return $already;
            }
        }

        $folderId = $day === null
            ? $this->folderFor($attributes['folder_id'] ?? null, $spaceId)
            : $this->journalFolder($spaceId, $actorId);
        // ⚠️ AT THE TOP OF THE ARRANGED ORDER, not the bottom. A note somebody
        // has just written is the one they are about to look for, and a list
        // whose newest entry is 40 rows down is a list that needs scrolling to
        // confirm the save worked.

        $fields = [
            'space_id' => $spaceId,
            'folder_id' => $folderId,
            'title' => $day !== null && trim((string) ($attributes['title'] ?? '')) === ''
                ? $day
                : $this->cleanTitle((string) ($attributes['title'] ?? '')),
            'body' => $body,
            // ⚠️ THE SAME PLACE, SAID THE OTHER WAY. `position` puts this note
            // above every note on the BOARD; the rank puts it above every note
            // on ITS SHELF, which is where the screen actually draws it — the
            // two agree about what the reader sees and disagree about the flat
            // sequence, exactly as the class header describes. Passing the
            // note's own id as 0 is safe because it has none yet and nothing on
            // the shelf can tie with a position nothing else holds.
            'rank' => $this->noteRankAt($spaceId, $folderId, 0),
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ];

        // ⚠️ ONLY WHERE THERE IS ONE, and not merely for tidiness — the reason
        // TaskService states at the same point. Writing `client_token => null`
        // would put the column in every INSERT this method makes, and every
        // fixture that builds `task_notes` from a list of migrations would have
        // to gain this one to write a note at all. A create with no token says
        // nothing about the column.
        //
        // ⚠️ `rank` IS THE OPPOSITE CASE AND PAYS THAT PRICE ON PURPOSE. It is
        // in EVERY insert above, because "wherever this class writes
        // `position` it writes a rank" is the whole content of this commit and
        // an exception for the un-ranked note would be the one row the backfill
        // and the cutover cannot reason about. So every fixture that builds
        // `task_notes` and reaches this method does need
        // `2026_08_31_162250_add_rank_to_task_notes` in its migration list —
        // five of them, and they say so where they list it.
        if ($token !== null) {
            $fields['client_token'] = $token;
        }

        if ($day !== null) {
            $fields['journal_day'] = $day;
        }

        try {
            // ⚠️ ITS OWN TRANSACTION: a SAVEPOINT under the caller's, which
            // every caller opens. A failed statement aborts the transaction it
            // runs in, so without one the re-read below would run aborted (the
            // trap `createFolder()` documents).
            $note = DB::transaction(fn (): Note => Note::create($fields));
        } catch (QueryException $e) {
            $winner = ($day === null ? null : $this->journalOn($actorId, $day, (int) $space->tenant_id))
                ?? ($token === null ? null : $this->noteForToken($token, $spaceId, $actorId));

            if ($winner === null) {
                throw $e;
            }

            return $day === null ? $winner : $this->foundForDay($winner, $token);
        }

        // `heard`: the people a fork's original already named — {@see save()}
        // tells only the ones the copy adds, as update() would have.
        $this->notifier->noteMentioned($note, array_values(array_diff(
            $this->mentionedAdminIds($body, $spaceId),
            (array) ($attributes['heard'] ?? [])
        )), $actorId);

        // ⚠️ THE BACKLINKS INDEX IS REBUILT WHEREVER A BODY IS WRITTEN, and
        // there are three such places in this class. It is derived from the
        // prose, so a save that skipped it would leave the panel describing a
        // sentence that is no longer there. Not on the idempotent-retry path
        // above, which returns the note the first attempt already indexed.
        $this->links->forNote($note);

        // ⚠️ AND THE OTHER DIRECTION: A NEW TITLE ANSWERS OLD QUESTIONS. Every
        // `[[Cash-up]]` typed on this board before anybody wrote Cash-up is
        // sitting in `note_links` unresolved, which is the whole point of
        // keeping those rows — and until this call they stayed unresolved until
        // somebody happened to re-save the note that held them. A create is a
        // rename from nothing, so it is the same method.
        $this->links->retitled($spaceId, (int) $note->id, null, (string) $note->title);

        // ⚠️ A BOARD ROW, BECAUSE A NOTE HAS NO TASK — that is what a note is.
        // Until `task_events.task_id` could be null the product recorded
        // conversions INTO notes and nothing that happened to one afterwards.
        // Not reached on the idempotent-retry path above, which returns the
        // note the first attempt already wrote and already recorded.
        $this->events->note($spaceId, $actorId, (int) $note->id, (string) $note->title, 'created');

        return $note;
    }

    /**
     * Mark a day's note a create answered: "found" unless it carries this call's own token.
     */
    private function foundForDay(Note $note, ?string $token): Note
    {
        $note->foundForDay = $token === null || $note->client_token !== $token;

        return $note;
    }

    /**
     * The client's idempotency key for this create, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It would be a perfectly good unique
     * value, so the SECOND tokenless-but-present create would collide with the
     * first and be answered with somebody else's note. Normalised to null,
     * which the unique index lets any number of rows share.
     *
     * @param array<string, mixed> $attributes
     * @return string|null
     */
    private function clientToken(array $attributes): ?string
    {
        $token = $attributes['client_token'] ?? null;

        if (!is_string($token)) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, not refused: a client that mints something longer
        // is still identifying one attempt, and a 500 would be a worse answer
        // than a shorter key.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The note a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE BOARD AND THE ACTOR, though the index is unique across
     * the whole table — the rule {@see TaskService} states for the same lookup.
     * What this is for is one client retrying one create, and that retry
     * carries the same board and the same signed-in admin; anything else
     * bearing that token is not the attempt being retried and must not be
     * handed back. Unscoped it would answer a create posted to a board the
     * caller CAN write on with a note from one they cannot see, for anybody who
     * came by a token they did not mint.
     *
     * ⚠️ withTrashed(), because the unique index does not care that a row was
     * soft-deleted. Skipping the bin would miss the winner and turn a collision
     * into a 500 instead of an answer.
     *
     * @param string $token
     * @param int $spaceId
     * @param int $actorId
     * @return Note|null
     */
    private function noteForToken(string $token, int $spaceId, int $actorId): ?Note
    {
        // access-checked: keyed by a token the caller minted, on a board whose
        // write right the caller asserted before it got here, and narrowed to
        // rows this same admin created.
        return Note::withTrashed()
            ->where('client_token', $token)
            ->where('space_id', $spaceId)
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * The `journal_day` a create asked for, or null for an ordinary note.
     *
     * @param array<string, mixed> $attributes
     */
    private function journalDayOf(array $attributes): ?string
    {
        $day = $attributes['journal_day'] ?? null;

        return is_string($day) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $day, $m) === 1 && checkdate((int) $m[2], (int) $m[3], (int) $m[1])
            ? $day
            : null;
    }

    /**
     * The live note this person wrote for a day, on ANY board they can read.
     *
     * ⚠️ ACROSS BOARDS, AND ACROSS WORKSPACES UNLESS ONE IS NAMED: `uq_notes_journal_day`
     * is `(tenant_id, created_by, journal_day)`, so a create asks about its own
     * workspace (`$tenantId`) and the doors, which want "the" note for the day, ask
     * about all of them and get the oldest.
     *
     * @param int $actorId
     * @param string $day `Y-m-d`.
     * @param int|null $tenantId Only this workspace's note.
     */
    public function journalOn(int $actorId, string $day, ?int $tenantId = null): ?Note
    {
        return Note::visibleTo($actorId)->where('created_by', $actorId)->where('journal_day', $day)
            ->when($tenantId !== null, fn ($query) => $query->where('tenant_id', $tenantId))
            ->orderBy('id')->first();
    }

    /**
     * The shelf a new day note goes on: where this person's latest one on the
     * board already sits, else a get-or-create "Journal".
     *
     * ⚠️ THE LATEST NOTE'S SHELF, NOT THE NAME, so a rename sticks; a locale
     * change after a rename can make a second shelf, which the next create heals.
     * Binned notes count, the shelf is the same one.
     */
    private function journalFolder(int $spaceId, int $actorId): int
    {
        // access-checked: this board's write right was asserted by the caller, and
        // the read is narrowed to the actor's own notes.
        $latest = Note::withTrashed()
            ->where('space_id', $spaceId)
            ->where('created_by', $actorId)
            ->whereNotNull('journal_day')
            ->whereIn('folder_id', NoteFolder::inSpace($spaceId)->select('id'))
            ->orderByDesc('journal_day')
            ->orderByDesc('id')
            ->value('folder_id');

        return $latest !== null
            ? (int) $latest
            : (int) $this->createFolder($spaceId, (string) __('app.journal_folder'), $actorId)->id;
    }

    /**
     * The body a new day note starts with: the workspace's template named "Daily"
     * (in the reader's language, or `daily`), lowest id; empty without one.
     */
    public function journalTemplate(int $tenantId): string
    {
        $names = array_values(array_unique([TextFold::fold((string) __('app.journal_template_name')), 'daily']));

        return (string) (DB::table('note_templates')
            ->where('tenant_id', $tenantId)
            ->whereRaw(TextFold::sql('name') . ' in (' . implode(', ', array_fill(0, count($names), '?')) . ')', $names)
            ->orderBy('id')
            ->value('body') ?? '');
    }

    /**
     * Rewrite one, or fork the writer's text into a copy when the body moved
     * under them (D1 of `dev-docs/2026-09-30-notes-improvements.md`).
     *
     * ⚠️ ONLY THE BODY IS CHECKED, AND ONLY AGAINST A `base`. No base is
     * exactly {@see update()} — old phones, cached web bundles. A base equal to
     * the stored body, or a body already equal to it (a replay), applies.
     * Anything else leaves the note as it is ("theirs") and writes "mine" as a
     * new note, "‹title› (‹writer›'s version)", on the same board and shelf.
     *
     * ⚠️ RE-READ UNDER `lockForUpdate()`, so two saves holding one stale base
     * cannot both read the old body and both apply: the second waits, sees the
     * first's body and forks. Must run inside the caller's transaction.
     *
     * ⚠️ THE COPY'S TOKEN IS DETERMINISTIC — note, writer, base, body — so a
     * replayed batch, a keepalive resend or a retry after a lost answer finds
     * the same copy through {@see noteForToken()}.
     * ponytail: typing on after a lost answer makes a second copy, losing
     * nothing; a token without the body would let two tabs overwrite one copy.
     *
     * ⚠️ A BINNED NOTE FORKS ONLY WHEN SOMEBODY ELSE BINNED IT and a base was
     * sent; the writer's own delete, no base, a pre-`deleted_by` bin, or a copy
     * `create()` refuses (a trashed or unwritable board) is "gone": 404.
     *
     * @param Note $note Resolved by the caller (withTrashed when a base came).
     * @param array<string, mixed> $fields As {@see update()} takes them.
     * ⚠️ `$fork`: a close while disconnected from a live room (plan
     * `2026-10-05-collaborative-editing-build-plan.md` §4.5, §5.5). Whatever
     * the base says, the room may already have moved the body, so the text
     * always forks unless the note already says exactly it.
     *
     * @param string|null $baseBody The body the client last knew; null = no base.
     * @param int $actorId
     * @param bool $fork Fork unless the body is already the stored one.
     * @return array{note: Note, forked: ?Note}
     * @throws ModelNotFoundException The note is gone for this writer.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function save(Note $note, array $fields, ?string $baseBody, int $actorId, bool $fork = false): array
    {
        // access-checked: the caller resolved this id through visibleTo().
        $note = Note::withTrashed()->whereKey($note->id)->lockForUpdate()->first();
        $gone = (new ModelNotFoundException())->setModel(Note::class);

        if ($note === null) {
            throw $gone;
        }

        $based = ($baseBody !== null || $fork) && array_key_exists('body', $fields);

        if ($note->trashed()) {
            if (!$based || $note->deleted_by === null || (int) $note->deleted_by === $actorId) {
                throw $gone;
            }
        } elseif (!$based
            || (!$fork && self::sameBody($baseBody, $note->body))
            || self::sameBody($fields['body'], $note->body)) {
            return ['note' => $this->update($note, $fields, $actorId), 'forked' => null];
        }

        $mine = (string) $fields['body'];

        try {
            $copy = $this->forkCopy(
                $note,
                $mine,
                $actorId,
                $actorId,
                'fork-' . sha1(implode("\0", [$note->id, $actorId, self::bodyOf($baseBody), self::bodyOf($mine)])),
                $fields
            );
        } catch (TaskAccessDenied $e) {
            // A binned note on a board the writer can no longer write on, or a
            // binned board: "gone, text kept" — the client still holds it.
            if ($note->trashed()) {
                throw $gone;
            }

            throw $e;
        }

        return ['note' => $note, 'forked' => $copy];
    }

    /**
     * "‹title› (‹writer›'s version)" holding `$body`, on the note's board and shelf —
     * {@see save()}'s fork, and a live room's fold that could not place a hunk
     * (`CollabDocs`, which keeps the column as the copy). The token makes a retry
     * find the same copy.
     *
     * @param array<string, mixed> $fields A save's own title/shelf, which win over the note's.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function forkCopy(Note $note, string $body, int $writerId, int $actorId, string $token, array $fields = []): Note
    {
        $name = (string) (app(HostDirectory::class)->user($writerId)['name'] ?? '');
        // ⚠️ THE SOURCE TITLE IS CUT FIRST, by the rendered suffix's length, so
        // cleanTitle()'s 200 never cuts "(‹name›'s version)" off the end.
        $suffix = mb_strlen((string) __('app.note_conflicted_copy', ['title' => '', 'name' => $name]));
        $title = $this->cleanTitle((string) (array_key_exists('title', $fields) ? $fields['title'] : $note->title));
        $title = (string) __('app.note_conflicted_copy', [
            'title' => mb_substr($title, 0, max(0, 200 - $suffix)),
            'name' => $name,
        ]);

        return $this->create((int) $note->space_id, [
            'title' => $title,
            'body' => $body,
            'folder_id' => array_key_exists('folder_id', $fields) ? $fields['folder_id'] : $note->folder_id,
            'client_token' => $token,
            'heard' => $this->mentionedAdminIds((string) ($note->body ?? ''), (int) $note->space_id),
        ], $actorId);
    }

    /**
     * A body as compared: `\r\n` folded to `\n`, null equal to `''`, and TRIMMED —
     * TrimStrings trims what arrives, so an imported body stored with a leading
     * indent would otherwise never equal the base its own author sends back.
     */
    private static function bodyOf(?string $body): string
    {
        return trim(str_replace("\r\n", "\n", (string) $body));
    }

    private static function sameBody(?string $a, ?string $b): bool
    {
        return EditBase::same(self::bodyOf($a), self::bodyOf($b));
    }

    /**
     * Rewrite one.
     *
     * ⚠️ ONLY THE HANDLES THAT ARE NEW GET TOLD. A note is edited over and over
     * — that is what a note is for — and re-notifying everybody named in it on
     * every save would teach the people most involved to ignore the bell. The
     * previous body is the record of who has already heard.
     *
     * ⚠️ A KEY THAT IS NOT THERE IS NOT A CHANGE. `folder_id => null` files a
     * note nowhere; leaving the key out leaves it where it is. This used to be
     * a nullable positional argument, which could only say the first — so any
     * caller that did not care about folders silently unfiled every note it
     * touched.
     *
     * @param Note $note
     * @param array<string, mixed> $attributes title, body, folder_id.
     * @param int $actorId
     * @param bool $live A live room's store (plan §5.5): versions turn by the clock, not by who typed last.
     * @param bool $first The room's first body-changing store: it always keeps a version.
     * @return Note
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function update(Note $note, array $attributes, int $actorId, bool $live = false, bool $first = false): Note
    {
        $spaceId = (int) $note->space_id;

        $this->assertCanWrite($spaceId, $actorId);

        $before = $this->mentionedAdminIds((string) ($note->body ?? ''), $spaceId);
        // ⚠️ READ BEFORE THE ASSIGNMENT BELOW, because the backlinks index has
        // to be told what the note STOPPED answering to — see the two calls at
        // the end of this method.
        $titleWas = (string) $note->title;

        if (array_key_exists('title', $attributes)) {
            $note->title = $this->cleanTitle((string) $attributes['title']);
        }

        if (array_key_exists('body', $attributes)) {
            $note->body = (string) $attributes['body'];
        }

        // ⚠️ A KEY THAT IS NOT THERE LEAVES THE COLOUR ALONE, and `null` clears
        // it back to "the reader's own default" — the same rule `folder_id`
        // states above. Validated by the caller against `AppearancePreference::
        // postitColours()`; nothing here re-checks it.
        if (array_key_exists('postit_colour', $attributes)) {
            $note->postit_colour = $attributes['postit_colour'] === null
                ? null
                : (string) $attributes['postit_colour'];
        }

        if (array_key_exists('folder_id', $attributes)) {
            $was = $note->folder_id === null ? null : (int) $note->folder_id;
            $now = $this->folderFor($attributes['folder_id'], $spaceId);

            $note->folder_id = $now;

            // ⚠️ A SHELF CHANGE IS A RANK CHANGE EVEN THOUGH `position` IS NOT
            // TOUCHED, and that asymmetry is the folder-scoped design showing
            // through. `position` is board-wide, so refiling a note through the
            // composer leaves its number meaning the same thing; a rank is only
            // ever compared to the ranks on ITS OWN shelf, so carrying the old
            // one across would compare it against strangers — quite possibly
            // landing on one of them, since two shelves may legitimately hold
            // the same rank string.
            //
            // The new rank reproduces where `position` puts it: between the
            // notes the target shelf already has above and below that number.
            // Same shelf in and out is left alone — an edit that re-states the
            // folder it is already on must not move it.
            if ($was !== $now) {
                $note->rank = $this->noteRankAt($spaceId, $now, (int) $note->id);
            }
        }

        // ⚠️ ASKED BEFORE `save()`, WHICH IS THE ONLY MOMENT THEY ARE STILL
        // TRUE. `isDirty()` compares against what came out of the database, and
        // a save resets that.
        $bodyChanged = $note->isDirty('body');
        $titleChanged = $note->isDirty('title');

        // ⚠️ A COLOUR IS NOT AN EDIT TO WHAT THE NOTE SAYS — the same
        // reasoning `pin()`'s own docblock states for `pinned_at`. Picking a
        // colour must not put somebody's name on "who last edited this" or add
        // a row to the board's timeline; it is presentation, chosen the same
        // way an accent or a theme is. `array_diff` rather than `count($attributes)
        // === 1` on purpose: a caller could in principle send `postit_colour`
        // alongside `title`/`body`/`folder_id` in one call, and that IS an
        // edit — only a request carrying colour and NOTHING else skips both.
        $colourOnly = array_key_exists('postit_colour', $attributes)
            && array_diff(array_keys($attributes), ['postit_colour']) === [];

        // D2: the body this save replaces, once per editing turn — skipped
        // under restoreVersion(), which has just kept it.
        if ($bodyChanged && !$this->restoring) {
            app(NoteVersions::class)->keepIfDue($note, $actorId, $live, $first);
        }

        if (!$colourOnly) {
            $note->updated_by = $actorId;
        }

        $note->save();

        $added = array_values(array_diff(
            $this->mentionedAdminIds((string) ($note->body ?? ''), $spaceId),
            $before
        ));

        $this->notifier->noteMentioned($note, $added, $actorId);

        // ⚠️ NOT ON EVERY SAVE ANY MORE, AND THE REASON IS `web/liveSave.ts`.
        // `NoteController::writtenFields()` builds its `$fields` from the keys
        // the request actually carried, so "Move to folder" arrives as
        // `['folder_id' => 3]` — and every such write used to pay a DELETE, an
        // INSERT and, whenever the body held a `[[Title]]`, a scan of every
        // note title on the board. The editor autosaves on each 1.2 s pause in
        // somebody's typing through this same method, so a large board paid
        // that dozens of times per editing session.
        //
        // ⚠️ AND "THE BODY DID NOT CHANGE" IS NOT ENOUGH ON ITS OWN. A RENAME
        // changes what `[[Rota]]` means in everybody ELSE's prose, which is
        // what the second call is — see NoteLinkIndex::retitled() for the three
        // kinds of row a rename moves and why they are re-resolved rather than
        // rebuilt.
        if ($bodyChanged) {
            $this->links->forNote($note);
        }

        if ($titleChanged) {
            $this->links->retitled($spaceId, (int) $note->id, $titleWas, (string) $note->title);
        }

        // ⚠️ THE FACT, NEVER THE BODY, on Activity::TYPE_DESCRIBED's reasoning:
        // a note is rewritten far more often than it is written, and a copy in
        // the record would be a second place to redact from.
        //
        // ⚠️ NEVER FOR A COLOUR-ONLY SAVE — see `$colourOnly` above. The sync
        // feed still sees it: `notes_touched` (the trigger `2026_09_24_120000
        // _a_note_says_when_it_changed.php` installed) bumps `touched_at` on
        // ANY changed column, activity row or none.
        if (!$colourOnly) {
            $this->events->note($spaceId, $actorId, (int) $note->id, (string) $note->title, $this->restoring ? 'restored_version' : 'edited');
        }

        return $note;
    }

    /**
     * Put an earlier version's body back (D2). Must run inside the caller's
     * transaction: {@see save()}'s row lock is taken FIRST, the current body is
     * kept as a version, then saved over with that same body as the base — so
     * no save lands between the two, and a writer still holding an older base
     * forks on their next save instead of overwriting the restore.
     *
     * @return Note
     * @throws ModelNotFoundException
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function restoreVersion(Note $note, int $versionId, int $actorId): Note
    {
        $this->assertCanWrite((int) $note->space_id, $actorId);

        $locked = Note::query()->whereKey($note->id)->lockForUpdate()->firstOrFail();
        $body = (string) DB::table('note_versions')
            ->where('note_id', $locked->id)->where('id', $versionId)->value('body');

        if ($body === '') {
            throw (new ModelNotFoundException())->setModel(Note::class);
        }

        // Already what the note says: nothing to write, keep or record.
        if (self::sameBody($body, $locked->body)) {
            return $locked;
        }

        $versions = app(NoteVersions::class);
        $kept = $versions->keep($locked, $versionId);
        $this->restoring = true;

        try {
            $saved = $this->save($locked, ['body' => $body], (string) $locked->body, $actorId)['note'];
        } finally {
            $this->restoring = false;
        }

        // The next edit is a new turn, so what was just put back is kept too.
        if ($kept !== null) {
            $versions->endTurn($kept);
        }

        return $saved;
    }

    /** Set only for the length of {@see restoreVersion()}'s save. */
    private bool $restoring = false;

    /**
     * Put a set of labels on a note, replacing whatever it wore.
     *
     * ⚠️ THE SET, NOT A DIFFERENCE. The picker sends what the note should wear
     * when it closes; an add/remove pair would need the caller to know what was
     * there, which is the thing that goes stale while a menu is open.
     *
     * ⚠️ A LABEL FROM ANOTHER BOARD IS DROPPED, NOT REFUSED — the rule
     * {@see \App\Services\TaskService::setLabels()} states, for the
     * same reason. `task_labels` rows are per-board or org-wide
     * (`space_id IS NULL`), and an id from a board the actor cannot see would
     * otherwise be a probe: a 422 says "that label exists", silence says
     * nothing. Whatever survives the filter is what gets written.
     *
     * ⚠️ NO NOTIFICATION AND NO TIMELINE ROW. A note has neither — labelling one
     * is filing, which is what the shelf already is, and the product tells people
     * about notes only when they are NAMED in one.
     *
     * @param Note $note
     * @param int[] $labelIds
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     */
    public function setLabels(Note $note, array $labelIds, int $actorId): Note
    {
        $spaceId = (int) $note->space_id;

        $this->assertCanWrite($spaceId, $actorId);

        $note->labels()->sync($this->labelsAllowedIn($spaceId, $labelIds));

        return $note;
    }

    /**
     * The labels a board may actually use, out of the ids it was handed.
     *
     * ⚠️ ITS OWN AND THE ORG-WIDE ONES. `space_id IS NULL` means "every board",
     * which is how the product ships a shared vocabulary; anything else is
     * another board's word and is silently not written.
     *
     * @param int $spaceId
     * @param int[] $labelIds
     * @return int[]
     */
    private function labelsAllowedIn(int $spaceId, array $labelIds): array
    {
        $ids = array_values(array_filter(array_map('intval', $labelIds), fn (int $id): bool => $id > 0));

        if ($ids === []) {
            return [];
        }

        // access-checked: the caller asserted write on this board, and this
        // reads only labels belonging to it or shared across its workspace.
        return Label::query()
            ->usableOn($spaceId)
            ->whereIn('id', $ids)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * The labels a board offers, for a picker to draw.
     *
     * ⚠️ THE SAME LIST A TASK'S PICKER OFFERS, and deliberately one query
     * rather than a second source of truth: the two pickers must not come to
     * disagree about what words this board has.
     *
     * ⚠️ A SPAN IS THE UNION, AND EVERY BOARD IN IT IS CHECKED. The picker on
     * My tasks offers the words of every personal board it is drawing, so a
     * label put on a note in one workspace can be filtered for in the one list
     * — and `canView()` runs per board rather than once, because a span is
     * still a list of ids and an unchecked one is an unchecked one.
     *
     * @param int|array<int, int> $space One board, or the span My tasks reads.
     * @param int $actorId
     * @return Collection<int, Label>
     * @throws TaskAccessDenied
     */
    public function labelsFor(int|array $space, int $actorId): Collection
    {
        $spaceIds = array_map('intval', is_array($space) ? $space : [$space]);

        foreach ($spaceIds as $spaceId) {
            if (!$this->access->canView($spaceId, $actorId)) {
                throw TaskAccessDenied::invisible($spaceId, $actorId);
            }
        }

        // access-checked: canView() above, for every board in the span.
        return Label::query()
            ->usableOn($spaceIds)
            ->orderBy('name')
            ->get();
    }

    /**
     * Bin a note.
     *
     * ⚠️ SOFT. The task bin lists it ({@see TaskTrashService::restoreNote()}),
     * so `deleted_at` and `deleted_by` here are the undo.
     *
     * @param Note $note
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(Note $note, int $actorId): void
    {
        $this->assertCanWrite((int) $note->space_id, $actorId);
        // D-A: the binned row holds what was typed in the live body; the room freezes, and ends below.
        app(CollabDocs::class)->flush($note, end: true);

        // ⚠️ READ BEFORE THE DELETE. After it the title is only in this row,
        // which is the whole reason the row is written.
        $spaceId = (int) $note->space_id;
        $title = (string) $note->title;
        $noteId = (int) $note->id;

        // ⚠️ WHO, before the soft delete, which writes only `deleted_at`:
        // save() forks a writer's text off a note somebody ELSE binned.
        $note->deleted_by = $actorId;
        $note->save();
        $note->delete();
        app(CollabDocs::class)->end('note', [$noteId]);

        $this->events->note($spaceId, $actorId, $noteId, $title, 'deleted');
    }

    /**
     * Turn a task into a note.
     *
     * ⚠️ THE DESCRIPTION AND THE FILES SURVIVE AND NOTHING ELSE DOES. Not the
     * assignee, the deadline, the labels, the section, the custom fields or the
     * comments — a note has nowhere to put any of them, and a column that quietly
     * kept the due date would be a note that could be overdue. What is left is
     * the title and the prose, which is what somebody who says "this was never
     * a task" means.
     *
     * ⚠️ THE TASK GOES TO THE BIN, not to the shredder. Converting is a
     * judgement about what a piece of writing IS, and judgements are wrong
     * sometimes; the bin holds the comments and the files that did not come
     * across for as long as the retention window lasts.
     *
     * ⚠️ AND ITS SUB-TASKS GO WITH IT, because {@see TaskService::delete()}
     * takes the whole subtree — a sub-task of a task that is no longer work is
     * not work either. The caller is expected to have said so out loud first;
     * this method is not the place to argue with a decision already taken.
     *
     * ⚠️ THE NOTE LANDS ON THE HOME BOARD, whichever board the reader was
     * looking at. A task can be on several and a note is on exactly one, so
     * something has to choose — and `tasks.space_id` is the product's one
     * unambiguous answer to "which board does this belong to".
     *
     * @param Task $task
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     */
    public function fromTask(Task $task, int $actorId): Note
    {
        $spaceId = (int) $task->space_id;

        // ⚠️ BOTH RIGHTS, ASKED SEPARATELY. Deleting the task is checked by
        // TaskService::delete() against every board it is on; writing the note
        // is checked here against the home board, which the actor may reach the
        // task through without being able to write on. Either one alone would
        // let somebody move work out of a board they cannot edit.
        $this->assertCanWrite($spaceId, $actorId);
        // D-A: the note body is what was typed in the live description, and the subtree binned
        // below keeps its own. Here, because delete() cannot flush inside this transaction.
        app(CollabDocs::class)->flushTree($task, end: true);

        // ⚠️ ONE TRANSACTION: the note, the files changing owner and the task
        // going to the bin happen together or not at all (plan 2026-10-02 D1
        // A0). A failure half-way used to leave nothing worse than a stray
        // note; now it would leave the files on a note while the task stayed
        // live. TaskService::delete()'s own transaction nests as a savepoint.
        $note = DB::transaction(function () use ($task, $actorId, $spaceId): Note {
            $body = (string) ($task->description ?? '');

            // ⚠️ THE FILES GO WITH THE NOTE. Left on the binned task they 404
            // at once (Attachment::visibleTo() reads live tasks only) and are
            // deleted when the bin purges it. Every task-level file goes, plus
            // any comment file the description names; a task-level file the
            // description does not name is appended as a link, so the note
            // still reaches it. access-checked: the actor may delete this task
            // (TaskService::delete() asserts it below, inside this transaction).
            $named = Attachment::namedIn($body);
            $files = Attachment::goingWithNote((int) $task->id, $body)->orderBy('id')->get(['id', 'original_name']);
            $unnamed = $files->reject(fn (Attachment $file): bool => in_array((int) $file->id, $named, true));

            if ($unnamed->isNotEmpty()) {
                $body = ($body === '' ? '' : rtrim($body) . "\n\n") . $unnamed
                    ->map(fn (Attachment $file): string => sprintf(
                        '- [%s](/attachments/%d/preview)',
                        addcslashes((string) $file->original_name, '\\[]'),
                        (int) $file->id
                    ))
                    ->implode("\n");
            }

            $note = Note::create([
                'space_id' => $spaceId,
                'title' => $this->cleanTitle((string) $task->title),
                'body' => $body,
                // ⚠️ THE UNFILED SHELF, WHICH IS WHY `null` IS PASSED RATHER THAN
                // READ BACK. A converted task names no folder — the insert above
                // does not mention `folder_id` at all — so its rank belongs to the
                // `folder_id IS NULL` group, and that group is as real a shelf as
                // any named one as far as a rank is concerned.
                'rank' => $this->noteRankAt($spaceId, null, 0),
                'created_by' => $actorId,
                'updated_by' => $actorId,
                'converted_from_task_id' => (int) $task->id,
            ]);

            Attachment::query()
                ->whereIn('id', $files->pluck('id'))
                ->where('task_id', (int) $task->id)
                ->update(['task_id' => null, 'note_id' => (int) $note->id, 'comment_id' => null]);

            // ⚠️ BEFORE THE DELETE. The event is recorded on the task's own
            // timeline, which is read when somebody restores it from the bin and
            // wonders where the work went.
            $this->events->convertedToNote($task, $actorId, (int) $note->id, (string) $note->title);

            // ⚠️ AND A SUB-TASK ON A BOARD OF ITS OWN OUTLIVES THE CONVERSION. That
            // is TaskService::keepIndependentDescendants()'s rule, it is a property of
            // DELETING a task rather than of the delete button, and this path gets
            // it whether it asked or not — so it is stated here rather than left to
            // be discovered. It is the right answer for the same reason it is right
            // there: the sub-task is on a board that never had anything to do with
            // this task, somebody put it there deliberately, and turning a task
            // into a note is no reason to take their card away. Everything else
            // under the task goes with it, as before; no answer is asked for,
            // because a conversion is not a delete the reader is choosing about.
            // ⚠️ WITHOUT A `deleted` ROW: the conversion above is already on this
            // timeline, and it is what the reader restoring the task came to read.
            $this->tasks->delete($task, $actorId, false, false);

            return $note;
        });

        $body = (string) $note->body;

        $this->notifier->noteMentioned($note, $this->mentionedAdminIds($body, $spaceId), $actorId);

        // The third body-writing path — see create() for why every one of them
        // rebuilds. A task's description becomes a note's prose here, links
        // and all, and the title it arrives under is new to the board, so the
        // pages that were already asking for it are re-resolved with it.
        $this->links->forNote($note);
        $this->links->retitled($spaceId, (int) $note->id, null, (string) $note->title);

        return $note;
    }

    /**
     * Copy a note, beside itself.
     *
     * ⚠️ THE SAME SHELF, THE SAME LABELS, AND THE SLOT RIGHT BELOW THE ORIGINAL
     * — a copy somebody is about to edit into a variant belongs next to what it
     * is a variant of. Through {@see create()}, so the index, the board's
     * activity row and the folder check are the ones every note gets.
     *
     * ⚠️ NOBODY IS TOLD TWICE. Everybody the body names heard about it when the
     * original was written; `heard` is that list, so a copy mentions nobody new.
     *
     * ⚠️ THE FILES ARE COPIED, NOT SHARED. A note's files are its own rows in its
     * own folder and the purge deletes what a row names, so the copy gets its own
     * rows and bytes and its body is re-pointed at them. Left on the original's,
     * they 404 for the copy's readers once the original is binned or moved.
     *
     * @param Note $note
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function duplicate(Note $note, int $actorId): Note
    {
        $spaceId = (int) $note->space_id;

        $this->assertCanWrite($spaceId, $actorId);
        // D-A: the copy says what was typed in the live body, not its last store.
        app(CollabDocs::class)->flush($note);

        return DB::transaction(function () use ($note, $spaceId, $actorId): Note {
            $body = (string) $note->body;
            $rank = $this->rankBelow($note);

            $copy = $this->create($spaceId, [
                'title' => __('app.copy_of', ['title' => (string) $note->title]),
                'body' => $body,
                'folder_id' => $note->folder_id,
                'heard' => $this->mentionedAdminIds($body, $spaceId),
            ], $actorId);

            $labelIds = $note->labels()->pluck('labels.id')->all();

            if ($labelIds !== []) {
                $copy->labels()->sync($labelIds);
            }

            // access-checked: the original's own files, on a board write was asserted for.
            // ponytail: bytes copied before a later rollback stay on disk unnamed; the folder sweep is the upgrade.
            $files = app(TaskAttachmentService::class);
            $copied = [];

            // EVERY file it owns, not only those its body names: attach_file adds one with no link.
            foreach (Attachment::query()->where('note_id', (int) $note->id)->orderBy('id')->get() as $file) {
                $made = $files->duplicateTo($file, $copy, $actorId);

                if ($made !== null) {
                    $copied[(int) $file->id] = (int) $made->id;
                }
            }

            $fields = $rank === null ? [] : ['rank' => $rank];

            if ($copied !== []) {
                $fields['body'] = preg_replace_callback(
                    '~/attachments/(\d+)(?!\d)~',
                    fn (array $m): string => '/attachments/' . ($copied[(int) $m[1]] ?? $m[1]),
                    $body
                );
            }

            // ⚠️ `toBase()`, as pin() and reorder() write: create() has just
            // stamped the row, and neither the slot nor a re-pointed link is an edit.
            if ($fields !== []) {
                Note::query()->whereKey((int) $copy->id)->toBase()->update($fields);
            }

            return $copy->refresh();
        });
    }

    /**
     * The rank of the slot right below a note on its own shelf, or null.
     */
    private function rankBelow(Note $note): ?string
    {
        $mine = (string) ($note->rank ?? '');

        if ($mine === '') {
            return null;
        }

        // `COLLATE "C"` on every rank column, so `>` is the order `orderBy('rank')` draws.
        $next = $this->shelfQuery((int) $note->space_id, $note->folder_id === null ? null : (int) $note->folder_id)
            ->where('rank', '>', $mine)
            ->value('rank');

        try {
            return Rank::between($mine, $next === null ? null : (string) $next);
        } catch (InvalidArgumentException $e) {
            return null;
        }
    }

    /**
     * Move a note to another board of the same workspace.
     *
     * ⚠️ WRITE ON BOTH BOARDS: taking it off one and putting it on the other are
     * two acts, and either right alone would let somebody empty a board they
     * cannot edit or fill one they cannot.
     *
     * ⚠️ WHAT BELONGS TO THE OLD BOARD STAYS THERE. The folder is that board's
     * shelf, so the note lands unfiled, at the top; a label survives only where
     * the new board may use it too (an org-wide one) — {@see labelsAllowedIn()},
     * the rule every label write applies; a pin was the old board's statement
     * about what to read first, so it comes down.
     *
     * ⚠️ AND THE BOARD-KEYED ROWS FOLLOW: `published_notes.space_id` (what the
     * board sweep takes down with a board; or the row goes, when its publisher
     * may not publish on the new board) and `note_links` — its own links
     * rebuilt against the new board's titles, the old board's `[[Title]]`s
     * re-resolved without it, the new board's resolved to it.
     *
     * @param Note $note
     * @param int $spaceId The board it goes to.
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function moveToSpace(Note $note, int $spaceId, int $actorId): Note
    {
        $from = (int) $note->space_id;

        $this->assertCanWrite($from, $actorId);
        $this->assertCanWrite($spaceId, $actorId);

        // access-checked: assertCanWrite() above, on this very board.
        $target = Space::query()->find($spaceId, ['id', 'tenant_id', 'archived_at']);

        // ⚠️ A RULE, NOT ISOLATION: reads span every workspace the person is in,
        // so their board elsewhere is visible here — and a note never changes
        // workspace (`Rls::pinTenant()` would refuse it as a 500).
        if ($spaceId === $from || $target === null || $target->archived_at !== null
            || (int) $target->tenant_id !== (int) $note->tenant_id) {
            throw new TaskRuleViolation(__('app.note_move_refused'));
        }

        // ⚠️ A DAY NOTE STAYS PUT: journalOn() finds it by its author and day, not
        // its board, so /notes/today and append_journal would go on writing that
        // person's journal onto whatever board it was moved to.
        if ($note->journal_day !== null) {
            throw new TaskRuleViolation(__('app.note_move_journal'));
        }

        // D-A: the links rebuilt below read the live body, not its last store.
        app(CollabDocs::class)->flush($note);

        DB::transaction(function () use ($note, $from, $spaceId): void {
            $labelIds = $this->labelsAllowedIn($spaceId, $note->labels()->pluck('labels.id')->all());

            $note->forceFill([
                'space_id' => $spaceId,
                'folder_id' => null,
                'rank' => $this->noteRankAt($spaceId, null, (int) $note->id),
                'pinned_at' => null,
            ]);
            // Arranging, not an edit — see pin().
            $note->timestamps = false;
            $note->save();
            $note->timestamps = true;

            $note->labels()->sync($labelIds);

            // ⚠️ THE PUBLICATION FOLLOWS ONLY WHERE ITS PUBLISHER MAY STILL PUBLISH —
            // NotePublication::assertMayPublish()'s rule, asked of the new board.
            // Anywhere else it comes down: the mover may not hold that right.
            // access-checked: keyed by this note, which write on both boards was asserted for.
            $published = DB::table('published_notes')->where('note_id', (int) $note->id);
            $publisher = (clone $published)->value('user_id');

            if ($publisher !== null && $this->access->canManageSpace($spaceId, (int) $publisher)) {
                $published->update(['space_id' => $spaceId]);
            } else {
                $published->delete();
            }

            // How a device that sees the old board and not this one drops it — see the note_departures migration.
            DB::table('note_departures')->insert(['tenant_id' => (int) $note->tenant_id, 'note_id' => (int) $note->id]);

            $this->links->forNote($note);
            // ⚠️ AN EMPTY TITLE IS "IT ANSWERS TO NOTHING THERE ANY MORE": the old
            // board's rows that resolved to it fall to a namesake, or to none.
            $this->links->retitled($from, (int) $note->id, (string) $note->title, '');
            // `''`, not a create's null: a moved note may be OLDER than a namesake
            // there, and the older one wins the rows that namesake held.
            $this->links->retitled($spaceId, (int) $note->id, '', (string) $note->title);
        });

        return $note;
    }

    /**
     * Turn a note into a task — {@see fromTask()} the other way round.
     *
     * ⚠️ THE TITLE, THE PROSE, THE LABELS AND THE FILES GO; the note goes to the
     * bin through {@see delete()}, so the bin can give it back. The files change
     * owner rather than being copied: a body the task now carries names them by
     * id, and the binned note's purge would otherwise delete them.
     *
     * ⚠️ THROUGH {@see TaskService::create()}, so the task is ranked, recorded and
     * checked as any new task is — write on the note's board, which is also the
     * right delete() asks for, and the board the task lands on.
     *
     * @param Note $note
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function toTask(Note $note, int $actorId): Task
    {
        $spaceId = (int) $note->space_id;

        $this->assertCanWrite($spaceId, $actorId);
        // D-A: the description is what was typed in the live body; the room ends
        // with the note below. Here, because delete() cannot flush inside the transaction.
        app(CollabDocs::class)->flush($note, end: true);

        $task = DB::transaction(function () use ($note, $spaceId, $actorId): Task {
            $task = $this->tasks->create($spaceId, [
                'title' => (string) $note->title,
                'description' => (string) $note->body,
                'label_ids' => $note->labels()->pluck('labels.id')->all(),
            ], $actorId);

            // access-checked: the note's own files, on a board write was asserted for.
            Attachment::query()
                ->where('note_id', (int) $note->id)
                ->update(['note_id' => null, 'task_id' => (int) $task->id]);

            $this->events->convertedFromNote($task, $actorId, (int) $note->id, (string) $note->title);

            $this->delete($note, $actorId);

            return $task;
        });

        // The prose's links, now a task's — what TaskController::indexNewTask() does for any create.
        $this->links->forTask($task);

        return $task;
    }

    /**
     * One page of notes, in the shape the screen draws them.
     *
     * ⚠️ EVERY FOLDER IS LISTED, including the empty ones. A shelf you cannot
     * see is a shelf you cannot file anything on, rename or throw away — and
     * the one moment a folder is certainly empty is just after somebody made
     * it.
     *
     * ⚠️ UNFILED IS THE FALLBACK, not `folder_id IS NULL`. A note pointing at a
     * shelf that is no longer there — a folder deleted in the window between
     * the two queries, a row somebody edited by hand — used to be drawn under
     * NO heading at all while still being counted, so the list quietly held one
     * fewer note than it claimed. Anything not on a listed shelf is unfiled,
     * which also self-heals the moment somebody saves it.
     *
     * @param iterable<Note> $notes The page's rows.
     * @param \Illuminate\Support\Collection<int, NoteFolder> $folders
     * @param bool $withEmpty Whether shelves with nothing on this page are drawn.
     * @return array{unfiled: \Illuminate\Support\Collection, folders: array<int, array{folder: NoteFolder, notes: \Illuminate\Support\Collection}>}
     */
    public function groupRows(iterable $notes, $folders, bool $withEmpty = true): array
    {
        $rows = collect($notes);
        $known = collect($folders)->keyBy(fn (NoteFolder $folder): int => (int) $folder->id);

        $groups = [];

        foreach ($folders as $folder) {
            $inside = $rows->filter(
                fn (Note $note): bool => (int) $note->folder_id === (int) $folder->id
            )->values();

            if (!$withEmpty && $inside->isEmpty()) {
                continue;
            }

            $groups[] = ['folder' => $folder, 'notes' => $inside];
        }

        return [
            'unfiled' => $rows->filter(
                fn (Note $note): bool => $note->folder_id === null
                    || !$known->has((int) $note->folder_id)
            )->values(),
            'folders' => $groups,
        ];
    }

    /**
     * One board's shelves, by name.
     *
     * ⚠️ A SPAN KEEPS EACH BOARD'S SHELVES TOGETHER, which is why `space_id`
     * leads the order there. Two workspaces can each have a shelf called
     * Ricette and they are two shelves; interleaving them by rank would draw
     * the two headings apart with nothing saying why.
     *
     * @param int|array<int, int> $space One board, or the span My tasks reads.
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Collection<int, NoteFolder>
     */
    public function folders(int|array $space, int $adminId)
    {
        // ⚠️ THE ARRANGED ORDER, not the alphabet. Shelves are dragged, and
        // `rank` is what that writes now — `position` is kept underneath it as
        // the tie-break, and the name below that for rows made before there was
        // an order and for two dropped in the same millisecond.
        //
        // ⚠️ AND THIS IS HALF OF THE COMPOSED NOTE ORDER. A note's rank is
        // scoped to its SHELF, so the reading order is
        // *(unfiled first, folder rank, note rank)* and neither half means
        // anything alone — {@see TaskNoteSort::apply()} is the other half, and
        // it has to agree with this one or the page a note is on and the shelf
        // it is drawn under stop matching.
        $shelves = NoteFolder::visibleTo($adminId);
        $shelves = is_array($space) ? $shelves->inSpaces($space) : $shelves->inSpace($space);

        if (is_array($space) && count($space) > 1) {
            $shelves->orderBy('space_id');
        }

        // ⚠️ DEPTH-FIRST (D4): rank orders SIBLINGS, so the flat rank order
        // would interleave levels; each shelf is followed by its subtree, and
        // carries `depth` for the indent.
        return NoteFolder::depthFirst(RankOrder::of()->by(
            $shelves,
            'note_folders',
            RankOrder::COLUMN,
            'name',
            'id'
        )->get());
    }

    /**
     * Everybody who has touched a note on this board, for the "whose" picker.
     *
     * ⚠️ THE PEOPLE IN THE ROWS, not the board's members. A picker built from
     * the membership offers colleagues who have never written a note here —
     * every one of them a filter that answers nothing — and misses the person
     * who wrote the runbook and has since left the team.
     *
     * @param int|array<int, int> $space One board, or the span My tasks reads.
     * @param int $adminId
     * @return array<int, array{id: int, name: string}>
     */
    public function editorsFor(int|array $space, int $adminId): array
    {
        // access-checked: the notes are scoped through visibleTo(), so this
        // names only people whose work this reader can already see.
        $seen = Note::visibleTo($adminId);
        $ids = (is_array($space) ? $seen->inSpaces($space) : $seen->inSpace($space))
            ->whereNotNull('notes.updated_by')
            ->distinct()
            ->pluck('notes.updated_by')
            ->map(fn ($id): int => (int) $id)
            ->all();

        if ($ids === []) {
            return [];
        }

        // ⚠️ SORTED ON THE NAME AS DRAWN, not on the raw `full_name` this used
        // to ORDER BY. They differ only for an admin with no full name, who
        // used to sort to the top under an empty string and now sorts under the
        // handle the list actually shows — which is the order a reader can
        // follow.
        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => $person['id'],
            'name' => $person['name'],
        ], $people);
    }

    /**
     * Make a shelf.
     *
     * ⚠️ NOT `client_token`-IDEMPOTENT, DELIBERATELY, though
     * `task_note_folders.client_token` and `uniq_task_note_folders_client_token`
     * exist (Phase 2b of dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md).
     * That migration's own docblock argues `uniq_task_note_folder_name` on
     * `(space_id, name)` cannot tell a retry apart from a second, deliberate
     * request — but this method does not need to, because it already answers
     * both the same way: the RE-USED paragraph below is not a description of a
     * special case, it is the whole rule, unconditional on who asked or how
     * many times. The identity of a folder-create request IS `(space_id,
     * name)` — there is no way to mean "a SECOND, DIFFERENT shelf with this
     * same name on this same board" — so the pre-insert lookup and the
     * `catch (QueryException)` re-lookup below already give a retry of THIS
     * create exactly the answer a `client_token` lookup would: the same row,
     * every time. A second mechanism keyed on a column nothing here reads
     * would do nothing a working one does not already do — see
     * {@see \SentientOS\Tests\Tasks\SpaceNotesTest::test_a_repeated_folder_name_is_re_used_when_filing_and_refused_when_renaming()},
     * which already pins this without any token in sight. Neither
     * {@see \App\Http\Requests\NoteFolderRequest} nor
     * {@see \App\Http\Controllers\NoteController::storeFolder()} accepts
     * `client_token` for the same reason: offering a field with no effect
     * would tell a client its retry is protected by something it is not.
     *
     * ⚠️ `$parentId` NESTS IT (D4): the parent must be this board's, and the
     * new shelf may not sit deeper than {@see NoteFolder::MAX_DEPTH}. The
     * re-use rule is among SIBLINGS — a cousin of the same name is another
     * shelf.
     *
     * @param int $spaceId
     * @param string $name
     * @param int $actorId
     * @param int|null $parentId
     * @return NoteFolder
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function createFolder(int $spaceId, string $name, int $actorId, ?int $parentId = null): NoteFolder
    {
        $this->assertCanWrite($spaceId, $actorId);

        $name = $this->cleanFolderName($name);
        $parentId = $this->folderFor($parentId, $spaceId);

        // ⚠️ UNDER THE BOARD LOCK, `moveFolder()`'s: a parent moved deeper (or
        // deleted) between the depth check and the insert would otherwise
        // leave a fourth level. The unique-race catch sits OUTSIDE the
        // transaction, because a failed statement aborts the transaction the
        // re-read would run in.
        try {
            return DB::transaction(fn (): NoteFolder => $this->createLocked($spaceId, $name, $actorId, $parentId));
        } catch (QueryException $e) {
            // ⚠️ THE UNIQUE INDEX IS THE GUARD, and this is the other half of
            // it: two readers filing into "Receipts" at the same moment both
            // found nothing. The second one lands here, and the shelf the
            // first made is the answer to the question they asked — so this is
            // a re-read, not an error.
            $raced = $this->folderNamed($spaceId, $name, $parentId);

            if ($raced !== null) {
                return $raced;
            }

            throw $e;
        }
    }

    /**
     * {@see createFolder()}'s checks and insert, with the board's shelves locked.
     *
     * @throws TaskRuleViolation
     */
    private function createLocked(int $spaceId, string $name, int $actorId, ?int $parentId): NoteFolder
    {
        $shelves = $this->boardShelves($spaceId, true);

        if ($parentId !== null && !$shelves->has($parentId)) {
            throw TaskRuleViolation::folderBelongsToAnotherSpace();
        }

        if ($parentId !== null && $this->levelOf($parentId, $shelves) + 1 > NoteFolder::MAX_DEPTH) {
            throw TaskRuleViolation::folderTooDeep();
        }

        // ⚠️ RE-USED RATHER THAN REFUSED WHEN THE NAME IS ALREADY THERE. This
        // is reached from the composer's "New folder…", where the reader is
        // filing a note and not administering shelves: answering "this board
        // already has a folder called Receipts" would lose the note they were
        // writing over a distinction they do not care about.
        $existing = $this->folderNamed($spaceId, $name, $parentId);

        if ($existing !== null) {
            return $existing;
        }

        return NoteFolder::create([
            'space_id' => $spaceId,
            'parent_id' => $parentId,
            'name' => $name,
            // ⚠️ THE BOTTOM SAID TWICE, and unlike a note's two answers
            // these really do agree: a shelf's `position` and its `rank`
            // are both ordered against the board's other shelves and
            // nothing else, so there is no composition to do and no shelf
            // for the rank to be scoped to. `task_note_folders` is the
            // simple half of this table pair.
            'rank' => $this->nextFolderRank($spaceId, $parentId),
            'created_by' => $actorId,
        ]);
    }

    /**
     * Rename one.
     *
     * @param NoteFolder $folder
     * @param string $name
     * @param int $actorId
     * @return NoteFolder
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function renameFolder(NoteFolder $folder, string $name, int $actorId): NoteFolder
    {
        $spaceId = (int) $folder->space_id;

        $this->assertCanWrite($spaceId, $actorId);

        $name = $this->cleanFolderName($name);

        // ⚠️ REFUSED here where createFolder() re-uses, and the difference is
        // what the reader is doing: renaming IS administering shelves, and
        // silently merging two of them behind somebody's back would move notes
        // they never touched.
        $clash = $this->folderNamed($spaceId, $name, $folder->parent_id === null ? null : (int) $folder->parent_id);

        if ($clash !== null && (int) $clash->id !== (int) $folder->id) {
            throw TaskRuleViolation::duplicateFolder($name);
        }

        $folder->name = $name;
        $folder->save();

        return $folder;
    }

    /**
     * Put a shelf (and everything under it) inside another, or back at the top.
     *
     * Refused: another board's parent, a cycle (into itself or its own
     * subtree), a same-name sibling at the target (the rename's refusal — a
     * silent merge would move notes nobody touched), and a depth past
     * {@see NoteFolder::MAX_DEPTH} counting the moved subtree's height.
     *
     * ⚠️ THE BOARD'S SHELVES ARE LOCKED FIRST (`for update`), so two moves
     * racing — A into B while B goes into A — cannot both pass the cycle test
     * on a picture the other is about to change. The second waits and then
     * reads the first's answer.
     *
     * @param NoteFolder $folder
     * @param int|null $parentId Null is the top level.
     * @param int $actorId
     * @return NoteFolder
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function moveFolder(NoteFolder $folder, ?int $parentId, int $actorId): NoteFolder
    {
        $spaceId = (int) $folder->space_id;

        $this->assertCanWrite($spaceId, $actorId);

        try {
            return $this->moveLocked($folder, $parentId, $spaceId);
        } catch (QueryException $e) {
            // A same-name sibling that arrived after the check (a create that
            // does not lock an empty level): the rename's refusal, not a 500.
            if ($e->getCode() === '23505') {
                throw TaskRuleViolation::duplicateFolder((string) $folder->name);
            }

            throw $e;
        }
    }

    /**
     * {@see moveFolder()}'s checks and write, with the board's shelves locked.
     *
     * @throws TaskRuleViolation
     */
    private function moveLocked(NoteFolder $folder, ?int $parentId, int $spaceId): NoteFolder
    {
        return DB::transaction(function () use ($folder, $parentId, $spaceId): NoteFolder {
            // access-checked: edit rights on this board were asserted above.
            $shelves = $this->boardShelves($spaceId, true);
            $id = (int) $folder->id;
            $parentId = $parentId !== null && $parentId > 0 ? $parentId : null;

            if ($parentId !== null && !$shelves->has($parentId)) {
                throw TaskRuleViolation::folderBelongsToAnotherSpace();
            }

            $current = $shelves->get($id);
            $was = $current?->parent_id === null ? null : (int) $current->parent_id;

            if ($was === $parentId) {
                return $folder;
            }

            if ($parentId !== null && in_array($parentId, $this->subtreeOf($id, $shelves), true)) {
                throw TaskRuleViolation::folderCycle();
            }

            $level = $parentId === null ? 0 : $this->levelOf($parentId, $shelves);

            if ($level + $this->heightOf($id, $shelves) > NoteFolder::MAX_DEPTH) {
                throw TaskRuleViolation::folderTooDeep();
            }

            $clash = $this->folderNamed($spaceId, (string) $folder->name, $parentId);

            if ($clash !== null && (int) $clash->id !== $id) {
                throw TaskRuleViolation::duplicateFolder((string) $folder->name);
            }

            $folder->parent_id = $parentId;
            $folder->rank = $this->nextFolderRank($spaceId, $parentId) ?? '';
            $folder->save();

            return $folder;
        });
    }

    /**
     * One board's shelves, id => row, for the tree arithmetic.
     *
     * @param int $spaceId
     * @param bool $lock `for update` — the move's and delete's guard.
     * @return \Illuminate\Support\Collection<int, NoteFolder>
     */
    private function boardShelves(int $spaceId, bool $lock = false)
    {
        // access-checked: private, every caller asserted edit rights first.
        $query = NoteFolder::inSpace($spaceId)->orderBy('id');

        if ($lock) {
            $query->lockForUpdate();
        }

        return $query->get(['id', 'space_id', 'parent_id', 'name', 'rank'])
            ->keyBy(fn (NoteFolder $one): int => (int) $one->id);
    }

    /**
     * 1 for a top-level shelf, 2 for its child, … — a parent this board does
     * not have reads as top level. Bounded by the board's size, so a cycle
     * written by hand cannot spin it.
     *
     * @param int $id
     * @param \Illuminate\Support\Collection<int, NoteFolder> $shelves
     * @return int
     */
    private function levelOf(int $id, $shelves): int
    {
        $level = 0;

        for ($at = $shelves->get($id); $at !== null && $level <= $shelves->count(); $level++) {
            $at = $at->parent_id === null ? null : $shelves->get((int) $at->parent_id);
        }

        return $level;
    }

    /**
     * The shelf and everything under it.
     *
     * @param int $id
     * @param \Illuminate\Support\Collection<int, NoteFolder> $shelves
     * @return array<int, int>
     */
    private function subtreeOf(int $id, $shelves): array
    {
        $out = [$id];

        for ($i = 0; $i < count($out); $i++) {
            foreach ($shelves as $one) {
                if ($one->parent_id !== null && (int) $one->parent_id === $out[$i] && !in_array((int) $one->id, $out, true)) {
                    $out[] = (int) $one->id;
                }
            }
        }

        return $out;
    }

    /**
     * Levels in the subtree under a shelf, itself counted: a leaf is 1.
     *
     * @param int $id
     * @param \Illuminate\Support\Collection<int, NoteFolder> $shelves
     * @return int
     */
    private function heightOf(int $id, $shelves): int
    {
        $base = $this->levelOf($id, $shelves);
        $deepest = $base;

        foreach ($this->subtreeOf($id, $shelves) as $one) {
            $deepest = max($deepest, $this->levelOf($one, $shelves));
        }

        return $deepest - $base + 1;
    }

    /**
     * Throw a shelf away, and lift what was on it one level up.
     *
     * ⚠️ THE NOTES SURVIVE. A folder is a heading; deleting one is saying the
     * heading was wrong, never that what was under it should go. The cascade is
     * here because the table deliberately declares no foreign key.
     *
     * ⚠️ NOTES AND SUBFOLDERS GO TO ITS PARENT (D4) — unfiled for a top-level
     * shelf, the rule it always had, one level up. A lifted subfolder whose
     * name a new sibling already has is RENAMED " (2)", " (3)" — never merged
     * (that would move notes nobody touched) and never refused (the reader
     * asked to delete, not to tidy names first); the sibling unique index
     * would otherwise answer a 500.
     *
     * @param NoteFolder $folder
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function deleteFolder(NoteFolder $folder, int $actorId): void
    {
        $spaceId = (int) $folder->space_id;

        $this->assertCanWrite($spaceId, $actorId);

        DB::transaction(fn () => $this->liftAndDelete($folder, $spaceId));
    }

    /**
     * {@see deleteFolder()}'s writes, under the board lock.
     *
     * @param NoteFolder $folder
     * @param int $spaceId
     * @return void
     */
    private function liftAndDelete(NoteFolder $folder, int $spaceId): void
    {
        $shelves = $this->boardShelves($spaceId, true);
        $up = $shelves->get((int) $folder->id)?->parent_id;
        $up = $up === null ? null : (int) $up;

        // ⚠️ THE ROW GOES FIRST: a child named like its parent joins the
        // parent's own level, and the parent must not be there to clash.
        $folder->delete();

        // The siblings the children are about to join, by folded name.
        $taken = [];

        foreach ($shelves as $one) {
            if ((int) $one->id !== (int) $folder->id && ($one->parent_id === null ? null : (int) $one->parent_id) === $up) {
                $taken[TextFold::fold((string) $one->name)] = true;
            }
        }

        foreach ($shelves as $child) {
            if ($child->parent_id === null || (int) $child->parent_id !== (int) $folder->id) {
                continue;
            }

            $name = (string) $child->name;

            for ($n = 2; isset($taken[TextFold::fold($name)]); $n++) {
                $name = mb_substr((string) $child->name, 0, 120 - mb_strlen(" ({$n})")) . " ({$n})";
            }

            $taken[TextFold::fold($name)] = true;

            // ⚠️ `toBase()` — a heading moving is not an edit to it.
            NoteFolder::where('id', (int) $child->id)->toBase()->update([
                'parent_id' => $up,
                'name' => $name,
                'rank' => $this->nextFolderRank($spaceId, $up) ?? '',
            ]);
        }

        // ⚠️ `toBase()`, AND THAT IS THE WHOLE POINT OF THE LINE. An Eloquent
        // mass update appends `updated_at` — measured: the SQL comes out as
        // `set "folder_id" = ?, "updated_at" = ?` — so throwing a shelf away
        // re-dated every note that was on it. The list is ordered by that
        // column and the row prints it beside a name, so the notes jumped to
        // the top claiming an edit that never happened, under the name of
        // whoever last really wrote them. Same reasoning as pin() below.
        //
        // access-checked: edit rights on the folder's board were asserted
        // above, and every note being touched is on that same board.
        Note::withTrashed()
            ->where('folder_id', (int) $folder->id)
            ->toBase()
            ->update(['folder_id' => $up]);

        // ⚠️ THE ONE RANK WRITE THAT IS NOT BESIDE A `position` WRITE, and the
        // reason is the whole shape of the design. Throwing a shelf away does
        // not renumber anything — `position` is board-wide, so the notes that
        // came off it keep numbers that still mean what they meant. A rank is
        // read inside its shelf, and these notes have just been moved to a
        // different one: their old ranks were minted against the shelf that no
        // longer exists and would now be compared against the unfiled notes,
        // where they can tie and where they say nothing about the order the
        // screen draws.
        //
        // The whole unfiled shelf is respread rather than each arrival being
        // slotted in, because the arrivals interleave with what was already
        // there — `Rank::between()` once per note against a set that is moving
        // under it deepens the strings for no gain — and because the spread
        // also repairs any NULL a not-yet-backfilled row was carrying. Bounded
        // by a board's notes, which is tens of rows, on a path that already
        // rewrites all of them.
        $this->spreadRanksOver($this->shelfOrder($spaceId, $up));
    }

    /**
     * Put a note at the top of the board, or take it back down.
     *
     * ⚠️ EDIT RIGHTS, NOT OWNERSHIP. A pin is the board's statement about what
     * to read first, so it is the same right that writes the note — see the
     * class comment on collective editing.
     *
     * @param Note $note
     * @param bool $pinned
     * @param int $actorId
     * @return Note
     * @throws TaskAccessDenied
     */
    public function pin(Note $note, bool $pinned, int $actorId): Note
    {
        $this->assertCanWrite((int) $note->space_id, $actorId);

        // ⚠️ ALREADY IN THE WANTED STATE IS A NO-OP, NOT A REORDER — an
        // absolute value replayed by the offline outbox (`PinNote`'s own
        // docblock) must land exactly where the first application did.
        // Without this, replaying `pinned: true` on a note pinned seconds ago
        // bumps `pinned_at` to a NEW `now()`, moving it to the top of the
        // strip as if freshly pinned a second time — the write this method
        // would otherwise make is not a no-op, it is a visible reorder.
        if (($note->pinned_at !== null) === $pinned) {
            return $note;
        }

        // ⚠️ `updated_at` IS DELIBERATELY LEFT ALONE, which is what
        // `timestamps = false` buys — `saveQuietly()` would not do it, since
        // that suppresses model EVENTS and writes the timestamp anyway. The
        // list says who edited a note and when, and pinning is not an edit to
        // what it says: pinning six notes in a row would otherwise rewrite the
        // board's whole "last edited" column in one afternoon, and `updated_by`
        // would name the person who tidied rather than the person to ask.
        $note->pinned_at = $pinned ? now() : null;
        $note->timestamps = false;
        $note->save();
        $note->timestamps = true;

        return $note;
    }

    /**
     * Put the notes of one shelf in the order the reader dragged them into.
     *
     * ⚠️ ONE ZONE AT A TIME, and the zone is a folder (or the unfiled bucket).
     * The browser sends the ids it drew, in the order it drew them; every id
     * that is not this board's is dropped rather than refused, because a stale
     * page — a note deleted by somebody else while this one was open — must not
     * make an honest drag fail.
     *
     * ⚠️ IT REFILES AS WELL AS REORDERS. Dragging a note onto another shelf is
     * one gesture and one round trip; without this a reader would drop it and
     * then have to open it and pick the folder from a select.
     *
     * ⚠️ POSITIONS ARE RENUMBERED FOR THE WHOLE BOARD afterwards, so the
     * numbers stay dense and every drag lands somewhere findable. Cheap: a
     * board's notes are tens of rows.
     *
     * ⚠️ `updated_at` IS NOT TOUCHED, for the reason deleteFolder() and pin()
     * give: arranging is not an edit to what a note says, and a drag that
     * re-dated six notes would rewrite the board's "last edited" column and
     * name the person who tidied.
     *
     * @param int $spaceId
     * @param int|null $folderId The shelf they landed on, or null for unfiled.
     * @param int[] $noteIds In the order they were drawn.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function reorder(int $spaceId, ?int $folderId, array $noteIds, int $actorId): void
    {
        $this->assertCanWrite($spaceId, $actorId);

        $folderId = $this->folderFor($folderId, $spaceId);

        $ids = array_values(array_unique(array_map('intval', $noteIds)));

        if ($ids === []) {
            return;
        }

        // access-checked: only rows on the board whose edit right was asserted
        // above are touched, whatever ids the browser sent.
        $mine = Note::query()
            ->where('space_id', $spaceId)
            ->whereIn('id', $ids)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $ordered = array_values(array_filter($ids, static fn (int $id): bool => in_array($id, $mine, true)));

        if ($ordered === []) {
            return;
        }

        DB::transaction(function () use ($spaceId, $folderId, $ordered): void {
            // The shelf first: a note carried onto another heading is refiled
            // and reordered by one gesture, so the numbering below has to see
            // it where it landed.
            Note::withTrashed()
                ->whereIn('id', $ordered)
                ->toBase()
                ->update(['folder_id' => $folderId]);

            $this->renumber($spaceId, $folderId, $ordered);
        });
    }

    /**
     * Renumber a whole board in the order the screen draws it.
     *
     * ⚠️ THE WHOLE BOARD, NOT THE ZONE. `position` is one sequence per board —
     * numbering inside a folder would mean renumbering everything when a shelf
     * is thrown away — so after a drop the numbers are laid down in the order
     * the LIST reads them: the unfiled notes first, then each shelf in the
     * order the shelves themselves are in. Anything else and the flat query
     * behind the page would return a sequence the groups do not draw.
     *
     * ⚠️ THE DROPPED ZONE'S ORDER COMES FROM THE BROWSER, every other zone
     * keeps the order it had. A drag says nothing about the shelves it did not
     * touch.
     *
     * ⚠️ AND THE BROWSER ONLY SPEAKS FOR ONE PAGE OF IT — see the slot
     * rewriting below. `$zoneOrder` is what the screen was DRAWING, which on a
     * board deeper than SHELF_CHUNK notes a shelf is a window onto the shelf
     * and not the shelf.
     *
     * ⚠️ AND THE FIRST TRY DID IT WITH NEGATIVE NUMBERS — write the run below
     * the floor, then close the gaps. It could not work: new notes are already
     * given negative positions (a note goes to the TOP of the arranged order),
     * so the run landed among them, tied, and the tie-break by id put the
     * dragged note somewhere nobody asked for. Measured by the test that
     * expects Three, One, Two.
     *
     * ⚠️ AND IT DUAL-WRITES `rank`, FOR THE DROPPED SHELF AND NOTHING ELSE.
     * See the paragraph at the write itself: the board-wide `position` sweep
     * and the one-shelf `rank` write are the old shape and the new one side by
     * side, and the second is what stage 3 keeps.
     *
     * @param int $spaceId
     * @param int|null $zoneFolderId The shelf that was dropped into.
     * @param int[] $zoneOrder Its notes, in the order the browser drew them.
     * @return void
     */
    private function renumber(int $spaceId, ?int $zoneFolderId = null, array $zoneOrder = []): void
    {
        // access-checked: private, and every caller asserted edit rights on
        // this board before reaching it.
        $notes = Note::withTrashed()
            ->where('space_id', $spaceId)
            ->orderBy('rank')
            ->orderBy('id')
            ->get(['id', 'folder_id']);

        $byFolder = [];

        foreach ($notes as $note) {
            $key = $note->folder_id === null ? '' : (string) $note->folder_id;
            $byFolder[$key][] = (int) $note->id;
        }

        $zoneKey = $zoneFolderId === null ? '' : (string) $zoneFolderId;

        if (isset($byFolder[$zoneKey]) && $zoneOrder !== []) {
            $inZone = $byFolder[$zoneKey];
            // What the browser named, in its order. Anything else on that shelf
            // keeps the order it had: a page drawn before somebody else filed a
            // note there does not get to lose it.
            $named = array_values(array_filter($zoneOrder, static fn (int $id): bool => in_array($id, $inZone, true)));

            // ⚠️ THE NAMED NOTES GO BACK INTO THE SLOTS THEY CAME OUT OF, and
            // this is the whole reason the shelf is not simply rebuilt as
            // `$named` followed by everything else. THE BROWSER ONLY EVER
            // NAMES A WINDOW: a shelf loads SHELF_CHUNK at a time, so a drop
            // once made on page two named two or three ids out of thirty — and appending
            // "everything else" behind them put the whole of page two ABOVE
            // the whole of page one. From the reader's seat the note they
            // dragged did not move, it VANISHED, because it had been carried
            // onto a page they were not looking at.
            //
            // The paginator orders by the same `position, id` this method
            // reads back, so a page's notes are a contiguous run of slots on
            // their shelf: rewriting exactly those slots with exactly those
            // ids reorders inside the page and leaves every other page where
            // it was. On a shelf that fits on one page every slot is named,
            // which is the arrangement this used to produce anyway.
            $slots = [];

            foreach ($inZone as $slot => $id) {
                if (in_array($id, $named, true)) {
                    $slots[] = $slot;
                }
            }

            foreach ($slots as $offset => $slot) {
                $inZone[$slot] = $named[$offset];
            }

            $byFolder[$zoneKey] = $inZone;
        }

        // The order the list reads: unfiled, then the shelves in their own
        // order. `folders()` is not used here — this runs inside a write and
        // needs no visibility scope, the board having been asserted already.
        $shelves = NoteFolder::inSpace($spaceId)
            ->orderBy('rank')
            ->orderBy('name')
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): string => (string) $id)
            ->all();

        // ⚠️ RANKS FOR THE DROPPED SHELF ONLY, WHERE THE POSITIONS BELOW ARE
        // FOR THE WHOLE BOARD. That difference is the point of the phase, and
        // it is visible in one screen here: a drop rewrites every `position` in
        // the space because a board-wide integer leaves no choice, and rewrites
        // `rank` on exactly the shelf whose order changed because a rank is
        // only ever compared inside its own shelf. Every other shelf's notes
        // sit in the same order relative to each other as they did a line ago,
        // and their ranks already say so.
        //
        // ⚠️ AND THIS IS WHERE THE RANK PATH MEETS THE SLOT REWRITE ABOVE.
        // `$inZone` is the shelf's FULL order — the browser's page put back
        // into the slots it came out of, with the notes it never drew left
        // where they were — so spreading ranks across it is spreading them
        // across a sequence that is already correct for the whole shelf, and
        // the pagination trap is answered before this line rather than by it.
        // Once the wire contract changes in stage 4 the slot rewrite goes away
        // and this becomes a single `Rank::between()` against the two
        // neighbours the reader actually dropped between: the browser will name
        // those two ids instead of a page of them, and "between X and Y" is
        // true no matter what else is on the page, which is precisely the
        // property the slot rewrite is a workaround for. It is not deleted here
        // because `position` is still authoritative and still needs it.
        $zoneRanks = [];

        if (isset($byFolder[$zoneKey]) && $byFolder[$zoneKey] !== []) {
            $zoneRanks = array_combine(
                $byFolder[$zoneKey],
                Rank::sequence(null, null, count($byFolder[$zoneKey]))
            );
        }

        $at = 1;

        foreach (array_merge([''], $shelves) as $key) {
            foreach ($byFolder[$key] ?? [] as $id) {
                // ⚠️ NOTHING TO WRITE IS NOTHING TO WRITE. This used to set a
                // `position` on every row and a `rank` on the ones it had one
                // for; with the index retired a note whose zone produced no
                // rank has no column left to update, and an empty SET is a
                // syntax error rather than a no-op.
                if (isset($zoneRanks[$id])) {
                    Note::withTrashed()
                        ->where('id', $id)
                        ->toBase()
                        ->update(['rank' => $zoneRanks[$id]]);
                }

                $at++;
            }
        }

        // A note filed on a shelf that is no longer there keeps whatever number
        // it had rather than being renumbered into somebody else's sequence.
        // groupRows() draws it as unfiled, which is where the next save puts it.
    }

    /**
     * Put a board's shelves in the order they were dragged into.
     *
     * @param int $spaceId
     * @param int[] $folderIds In the order they were drawn.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function reorderFolders(int $spaceId, array $folderIds, int $actorId): void
    {
        $this->assertCanWrite($spaceId, $actorId);

        $ids = array_values(array_unique(array_map('intval', $folderIds)));

        if ($ids === []) {
            return;
        }

        // access-checked: as above — the board's edit right was asserted, and
        // only its own shelves are touched.
        $shelves = $this->boardShelves($spaceId);

        // The shelves this board actually owns, in the order they were drawn.
        $named = array_values(array_filter($ids, static fn (int $id): bool => $shelves->has($id)));

        if ($named === []) {
            return;
        }

        // ⚠️ RANKED AMONG SIBLINGS (D4), one spread per parent the list
        // touches, keeping the list's relative order — so an old client's flat
        // rail that mixes levels still lands every shelf beside its own
        // siblings. A sibling the list did not name follows the named ones,
        // in the order it had.
        $byParent = [];

        foreach ($named as $id) {
            $byParent[(string) ($shelves->get($id)->parent_id ?? '')][] = $id;
        }

        $plan = [];

        foreach ($byParent as $parent => $order) {
            $rest = $shelves
                ->filter(static fn (NoteFolder $one): bool => (string) ($one->parent_id ?? '') === (string) $parent
                    && !in_array((int) $one->id, $order, true))
                ->sort(static fn (NoteFolder $a, NoteFolder $b): int => RankOrder::compare($a->rank, $b->rank) ?: ((int) $a->id <=> (int) $b->id))
                ->map(static fn (NoteFolder $one): int => (int) $one->id)
                ->values()
                ->all();
            $all = array_merge($order, $rest);

            foreach (Rank::sequence(null, null, count($all)) as $offset => $rank) {
                $plan[$all[$offset]] = $rank;
            }
        }

        // ⚠️ AN EVEN SPREAD, NOT A `between()` PER SHELF, because the browser
        // hands over the WHOLE rail: the shelf strip is not paginated, so
        // "these are the shelves in this order" is a complete statement and
        // rewriting all of them is the faithful mirror of the `position` sweep
        // beside it. Rank::sequence() with no neighbours spreads across the
        // whole space in four characters, which also means a rail that has been
        // dragged a thousand times never deepens.
        //
        // ⚠️ AND THIS METHOD WRITES NO NOTE'S RANK AT ALL, WHICH IS THE WHOLE
        // ARGUMENT FOR SCOPING A NOTE'S RANK TO ITS FOLDER. `position` cannot
        // do this: a note's number encodes its shelf's order as well as its
        // own, so under `position` alone a shelf that moves leaves every note
        // on the board describing an arrangement that is no longer true, until
        // the next drop happens to renumber them. The composed rank order
        // — unfiled first, then folder rank, then note rank — is right the
        // instant these four characters land, and it cost this board's notes
        // nothing.
        DB::transaction(function () use ($plan): void {
            foreach ($plan as $id => $rank) {
                NoteFolder::where('id', $id)
                    ->toBase()
                    ->update(['rank' => $rank]);
            }
        });
    }



    /**
     * The rank a brand-new shelf takes: below every shelf the board has.
     *
     * ⚠️ THE HIGHEST RANK BY `strcmp()`, NOT THE LAST ONE IN `position` ORDER,
     * and not `max()` under any circumstances — PHP compares numeric strings
     * numerically, so `max(['11', '9'])` is `'9'` here and `'9'` is the SMALLER
     * of the two in every collation the column can carry. Reading the highest
     * rather than the last also survives the one state a partly-backfilled
     * board can be in: if some shelf's rank disagreed with its `position`, going
     * below the last-by-position could mint a rank that is not below the others
     * at all, and a new shelf that is not at the bottom is the one thing this
     * method exists to promise.
     *
     * ⚠️ NULL WHERE THE ANSWER WOULD BE A LIE. A board whose shelves have no
     * ranks yet — every row on every instance, until the backfill lands — has
     * no neighbour to go below, so this is `Rank::first()`; a board holding a
     * rank the allocator refuses to insert against leaves the column NULL,
     * which is exactly what "not ranked yet" is spelled as and what the backfill
     * is for. Never a rank that would sort somewhere nobody chose.
     *
     * ⚠️ AMONG ITS SIBLINGS (D4) — a rank is only ever compared with theirs.
     *
     * @param int $spaceId
     * @param int|null $parentId
     * @return string|null
     */
    private function nextFolderRank(int $spaceId, ?int $parentId = null): ?string
    {
        // access-checked: private, and every caller asserted edit rights first.
        $highest = null;
        $siblings = NoteFolder::inSpace($spaceId);
        $parentId === null ? $siblings->whereNull('parent_id') : $siblings->where('parent_id', $parentId);

        foreach ($siblings->pluck('rank') as $rank) {
            $rank = (string) ($rank ?? '');

            if ($rank !== '' && ($highest === null || strcmp($rank, $highest) > 0)) {
                $highest = $rank;
            }
        }

        try {
            return Rank::between($highest, null);
        } catch (InvalidArgumentException $e) {
            return null;
        }
    }

    /**
     * One shelf's notes, in the order `position` puts them.
     *
     * ⚠️ A SHELF, NOT A FOLDER — `$folderId === null` is the unfiled bucket,
     * which is as real a group as any named one as far as a rank is concerned
     * and is the group most of a young board's notes are in.
     *
     * ⚠️ `withTrashed()`, matching {@see self::renumber()}. A binned note still
     * holds a slot in the numbering (nothing renumbers around it) and can be
     * restored at the database level, so leaving it out of a spread would mint
     * a rank a live note already holds.
     *
     * @param int $spaceId
     * @param int|null $folderId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function shelfQuery(int $spaceId, ?int $folderId)
    {
        // access-checked: private, and every caller asserted edit rights first.
        $query = Note::withTrashed()->where('space_id', $spaceId);

        if ($folderId === null) {
            $query->whereNull('folder_id');
        } else {
            $query->where('folder_id', $folderId);
        }

        return $query->orderBy('rank')->orderBy('id');
    }

    /**
     * The ids on one shelf, in the order `position` puts them.
     *
     * @param int $spaceId
     * @param int|null $folderId
     * @return int[]
     */
    private function shelfOrder(int $spaceId, ?int $folderId): array
    {
        return $this->shelfQuery($spaceId, $folderId)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Give a shelf's notes fresh ranks, evenly spread, in the order handed in.
     *
     * ⚠️ THE ORDER OF THE ARGUMENT IS THE ORDER THE SHELF ENDS UP IN — the rule
     * {@see Rank::renormalise()} states about its own return value, and the
     * reason this takes ids rather than reading them itself in one place
     * ({@see self::renumber()}) and reads them itself in the other
     * ({@see self::deleteFolder()}): in the first the new order exists only in
     * memory, because the positions that would express it have not been written
     * yet.
     *
     * ⚠️ AN EVEN SPREAD RATHER THAN A RUN OF `between()` CALLS. Inserting each
     * note against the ones already placed walks into the same gap over and
     * over and deepens the strings linearly; `Rank::sequence()` with no
     * neighbours hands back four characters for any shelf this product can hold.
     * It also repairs, without a special case, the two states a shelf can be in
     * before the backfill: every rank NULL, and some ranks NULL.
     *
     * ⚠️ `toBase()` ON EVERY WRITE, for the reason {@see self::deleteFolder()}
     * and {@see self::pin()} give at length. Arranging is not an edit to what a
     * note says, and an Eloquent mass update would append `updated_at` and
     * rewrite the board's "last edited" column under the name of whoever last
     * really wrote each note.
     *
     * @param int[] $ids In the order they should end up in.
     * @return void
     */
    private function spreadRanksOver(array $ids): void
    {
        $ids = array_values($ids);

        if ($ids === []) {
            return;
        }

        $ranks = Rank::sequence(null, null, count($ids));

        foreach ($ids as $offset => $id) {
            // access-checked: private, and every caller asserted edit rights
            // on the board these notes are on.
            Note::withTrashed()->where('id', $id)->toBase()->update(['rank' => $ranks[$offset]]);
        }
    }

    /**
     * The rank that puts a note where `position` would put it on a given shelf.
     *
     * The dual write's one interesting question, asked wherever a note gets a
     * `position` without the shelf around it being rewritten: a create, a
     * conversion, and a refile through the composer. `position` answers it with
     * a number; this answers it with the two neighbours that number falls
     * between **on that shelf**, which is the same place said in the
     * representation stage 3 will read.
     *
     * ⚠️ NEIGHBOURS ARE FOUND BY `position`, AND THE UNRANKED ONES ARE STEPPED
     * OVER. A row whose `rank` is still NULL — every row on every instance until
     * the backfill lands — says nothing about where anything goes, so the answer
     * is taken from the nearest neighbour on each side that DOES have one. On a
     * shelf where none do, both sides are absent, `Rank::between(null, null)` is
     * `Rank::first()`, and the note is simply the first ranked thing on it.
     *
     * ⚠️ NULL RATHER THAN A GUESS WHEN THE ALLOCATOR REFUSES. `Rank::between()`
     * throws when its two neighbours are not in order — which for two rows read
     * out of one shelf means the shelf's ranks disagree with its `position`, a
     * state only a half-finished backfill or a hand-edited row can produce. A
     * rank minted out of neighbours that are already wrong would be a wrong
     * order written down as if it were chosen; NULL is the column's own word for
     * "not ranked yet" and is what the backfill goes looking for. It cannot cost
     * the reader anything today, because nothing reads the column — and a save
     * that 500s because the ORDERING was unhappy would be a real cost, on a
     * commit whose entire point is to be invisible.
     *
     * @param int $spaceId
     * @param int|null $folderId The shelf, `null` being the unfiled bucket.
     * @param int $position The `position` this note has, or is about to get.
     * @param int $noteId The note's own id, so it is not read as its own
     *          neighbour; 0 for a row that does not exist yet.
     * @return string|null
     */
    private function noteRankAt(int $spaceId, ?int $folderId, int $noteId): ?string
    {
        $before = null;
        $after = null;

        // ⚠️ THE TOP OF THE SHELF, WHICH IS WHERE A NEW NOTE GOES. This used to
        // reproduce a `position` — scanning for the rows either side of a
        // number the caller had already been handed. With the index retired
        // there is no number to reproduce, and both callers mean the same
        // thing: a note is WRITTEN and then looked for, so it belongs above
        // what is already there. {@see nextPosition()} said exactly that, by
        // taking `min(position) - 1`.
        foreach ($this->shelfQuery($spaceId, $folderId)->get(['id', 'rank']) as $row) {
            if ((int) $row->id === $noteId) {
                continue;
            }

            $rank = (string) ($row->rank ?? '');

            if ($rank === '') {
                continue;
            }

            // Rows arrive in rank order, so the first real one IS the top.
            $after = $rank;
            break;
        }

        try {
            return Rank::between($before, $after);
        } catch (InvalidArgumentException $e) {
            return null;
        }
    }

    /**
     * A board's shelf with this name, whatever case it was typed in.
     *
     * ⚠️ `LOWER()` ON BOTH SIDES rather than a bare `where('name', …)`. That
     * comparison is the COLLATION's opinion: case-insensitive under MySQL's
     * utf8mb4_unicode_ci and case-sensitive on the SQLite the suite runs on, so
     * "Receipts" and "receipts" were one shelf in production and two in every
     * test. The rule belongs to the code.
     *
     * ⚠️ AND BOTH `LOWER()`S ARE {@see TextFold}, NOT A BARE `mb_strtolower()`
     * NEEDLE — the same collation problem one layer down. Getting the rule out
     * of the collation and into the code does not help if the two HALVES of
     * the code disagree with each other: PostgreSQL's `lower()` and PHP's
     * `mb_strtolower()` are two more case tables that do not agree, this time
     * about which letters have a lowercase and what it is. U+0130 `İ` folds to
     * `i` + U+0307 under `mb_strtolower()` and to a plain `i` under `lower()`,
     * so a needle folded the PHP way could never equal `LOWER(name)` for a
     * shelf already carrying it — a Turkish or Azerbaijani board name is
     * ordinary product data, not an edge case. And this lookup missing costs
     * more than an order: `task_note_folders`' own unique index is on the
     * literal `name`, not `lower(name)`, so it gives no backstop either.
     * {@see createFolder()} treats "found nothing" as "make one", so a repeat
     * of a shelf name that only clashes under the correct fold silently made a
     * second shelf instead of re-using the first; {@see renameFolder()}
     * treats "found nothing" as "nothing to refuse", so the same miss let a
     * rename through onto a name another shelf already had. Neither raised
     * anything — both are proven wrong in
     * {@see \SentientOS\Tests\Tasks\SpaceNotesTest::test_a_repeated_folder_name_under_the_correct_fold_is_still_re_used_when_filing()}
     * and
     * {@see \SentientOS\Tests\Tasks\SpaceNotesTest::test_a_folder_rename_that_clashes_only_under_the_correct_fold_is_still_refused()}.
     * `TextFold` is the fold that agrees with `lower()`, swept codepoint by
     * codepoint against the live cluster by
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}.
     *
     * ⚠️ AMONG SIBLINGS (D4): a cousin of the same name is another shelf.
     *
     * @param int $spaceId
     * @param string $name Already cleaned.
     * @param int|null $parentId Null is the top level.
     * @return NoteFolder|null
     */
    private function folderNamed(int $spaceId, string $name, ?int $parentId = null): ?NoteFolder
    {
        $query = NoteFolder::inSpace($spaceId)
            ->whereRaw(TextFold::sql('name') . ' = ?', [TextFold::fold($name)]);

        return ($parentId === null ? $query->whereNull('parent_id') : $query->where('parent_id', $parentId))->first();
    }

    /**
     * The admins named in a note who can actually read the board.
     *
     * ⚠️ THE RULE LIVES IN {@see TaskMentions} NOW — this was the same twenty
     * lines as {@see TaskCommentService::mentionedAdminIds()} with a different
     * access question, and a description's mentions would have made a third
     * copy.
     *
     * ⚠️ `app()` RATHER THAN A CONSTRUCTOR ARGUMENT, and only here. This class
     * is built by hand in several fixtures with a fixed argument list; adding a
     * fifth would break every one of them for a dependency with no state and
     * one call site. The comment service takes it properly, because its
     * constructor was already being touched.
     *
     * @param string $body
     * @param int $spaceId
     * @return int[] User ids, ascending, no duplicates.
     */
    public function mentionedAdminIds(string $body, int $spaceId): array
    {
        return app(TaskMentions::class)->inSpace($body, $spaceId);
    }

    /**
     * Editor rights on the board, or a refusal the controller can answer with.
     *
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanWrite(int $spaceId, int $actorId): void
    {
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    /**
     * The folder id to store, or null, having checked it is this board's.
     *
     * ⚠️ REFUSED, NOT COERCED TO NULL. The id in the request came from a select
     * built out of THIS board's folders, so anything else is a crafted request
     * trying to write across the boundary access is decided on — and quietly
     * filing the note as unfiled would hide that.
     *
     * @param mixed $folderId
     * @param int $spaceId
     * @return int|null
     * @throws TaskRuleViolation
     */
    private function folderFor(mixed $folderId, int $spaceId): ?int
    {
        $folderId = is_numeric($folderId) ? (int) $folderId : 0;

        if ($folderId <= 0) {
            return null;
        }

        $belongs = NoteFolder::inSpace($spaceId)->where('id', $folderId)->exists();

        if (!$belongs) {
            throw TaskRuleViolation::folderBelongsToAnotherSpace();
        }

        return $folderId;
    }

    /**
     * A folder name a heading can draw.
     *
     * @param string $name
     * @return string
     * @throws TaskRuleViolation
     */
    private function cleanFolderName(string $name): string
    {
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');

        if ($name === '') {
            // ⚠️ REFUSED where an empty NOTE title is given the product's word
            // for one. A note with no title is a draft somebody will come back
            // to; a folder with no name is a heading nobody can aim at, and
            // there is nothing under it yet to lose by asking again.
            throw TaskRuleViolation::folderNeedsAName();
        }

        return mb_substr($name, 0, 120);
    }

    /**
     * A title the column can draw.
     *
     * ⚠️ CUT TO THE COLUMN'S WIDTH, not to the database's. `title` is
     * varchar(200); MySQL in non-strict mode would truncate a longer one
     * silently and sqlite would store it whole, so the two would disagree about
     * what was saved.
     *
     * @param string $title
     * @return string
     */
    private function cleanTitle(string $title): string
    {
        $title = trim(preg_replace('~\s+~u', ' ', $title) ?? '');

        return $title === '' ? (string) __('app.note_untitled') : mb_substr($title, 0, 200);
    }
}
