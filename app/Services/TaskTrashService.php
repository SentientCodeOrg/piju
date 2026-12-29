<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Note;
use App\Models\Task;
use App\Models\Activity;
use App\Models\SpaceMember;
use App\Support\LikeSearch;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The deleted tasks a reader can still get back.
 *
 * Deleting a task in this product is a SOFT delete, and until now nothing could
 * undo one: there was no restore route, so the row simply stopped being visible
 * and `tasks:purge-deleted` removed it for good after the retention window. The
 * window existed as an undo nobody could reach. This is the reach.
 *
 * ⚠️ CALLED TRASH, NOT ARCHIVE. "Archived" is already taken in this product and
 * means a SPACE somebody set aside on purpose (`task_spaces.archived_at`,
 * `/tasks/spaces?archived=1`) — a deliberate, reversible act with no deadline.
 * A deleted task is neither deliberate nor open-ended: it empties itself after
 * `tasks.purge_retention_days`. One word for both would have made the reversible
 * thing and the expiring thing look alike.
 *
 * ⚠️ WHAT RESTORING CANNOT BRING BACK IS THE REPEAT RULE.
 * `TaskService::delete()` calls `TaskRecurrenceService::forgetTasks()`, which
 * HARD-deletes the `task_recurrences` row — there is no soft delete on that
 * table and nothing keeps a copy. A restored task is therefore the task, not
 * the series: it comes back complete in every other respect and does not resume
 * repeating. The screen says so, because a series that silently stopped is the
 * kind of thing noticed months later.
 *
 * ⚠️ AND IT CLOSES THE WINDOW EARLY TOO. "Delete permanently" and "Empty the
 * trash" run the same hard delete `tasks:purge-deleted` runs — files first,
 * then rows, with the same live-child guard — through
 * {@see TaskPurgeService::purgeTaskIds()}. That class takes no actor and is
 * exempt from the visibility scope; THIS class is where the permission is
 * asserted, and it is the only thing between a request and an irreversible
 * delete. Gated on EDIT, the same right as the delete it finalises: an
 * owner-only rule would leave the person who deleted a task unable to finish
 * the job, and the row is already gone from every board either way.
 *
 * @package App\Services
 */
class TaskTrashService
{
    /**
     * How many tasks one bulk call will act on.
     *
     * The bin is a list of subtree TOPS, so this is well above anything a
     * reader can tick by hand — it is here so a crafted payload cannot turn one
     * request into ten thousand hard deletes and a timeout halfway through.
     */
    public const MAX_BULK = 200;

    /**
     * How many rows the bin draws at once.
     *
     * ⚠️ DELIBERATELY LARGER THAN {@see MAX_BULK}, so the screen and the button
     * are NOT the same number: one press of "Empty the trash" clears at most
     * MAX_BULK of the LIST_LIMIT rows on screen, and {@see emptyTrash()} says
     * how many are left rather than letting the page claim it finished.
     */
    public const LIST_LIMIT = 500;

    /** Put them back. */
    public const RESTORE = 'restore';

    /** Delete them for good, now. */
    public const PURGE = 'purge';

    /**
     * Everything the bulk endpoint will do.
     *
     * ⚠️ HERE AND NOT ON THE REQUEST, which is the rule {@see \App\Http\Requests\BulkRequest}
     * spells out for its own list: a validator holds a COPY, and a copy is what
     * keeps its old contents the day an act is added or dropped. The request
     * validates against this, and the controller dispatches on this.
     */
    public const ACTIONS = [self::RESTORE, self::PURGE];

    /**
     * @param TaskAccessService $access
     * @param TaskTree $tree
     * @param TaskEventRecorder $events
     * @param TaskPurgeService $purge The hard delete itself. It knows nothing
     *        about who is asking — see {@see purgeOne()}.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskTree $tree,
        private readonly TaskEventRecorder $events,
        private readonly TaskPurgeService $purge
    ) {
    }

    /**
     * Deleted tasks this admin may see, newest deletion first.
     *
     * ⚠️ Scoped through `visibleTo()` like every other read here, which also
     * settles what happens to a deleted SPACE: it stops being visible, so its
     * tasks never appear in anybody's trash. That is the right answer rather
     * than an oversight — restoring a task into a space nobody can open would
     * put it somewhere it could not be found.
     *
     * ⚠️ A TERM NARROWS THE QUERY, NOT THE PAGE. The list is capped at
     * {@see self::LIST_LIMIT}, so filtering the array this returns would search
     * the first page of the bin and report "nothing" about everything past it —
     * which is exactly the failure a reader comes to the bin's search to fix.
     *
     * @param int $actorId
     * @param int|null $spaceId Limit to one board, for its `?view=trash`.
     * @param string|null $term Free text over the title and the description.
     *        Already trimmed and bounded by the caller; null is no narrowing.
     * @param bool $withNotes Include deleted notes.
     * @param bool $withTasks Include deleted tasks; false lists notes alone.
     * @return array<int, array<string, mixed>>
     */
    public function deletedFor(int $actorId, ?int $spaceId = null, ?string $term = null, bool $withNotes = false, bool $withTasks = true): array
    {
        $rows = $withTasks ? $this->deletedTops($actorId, $spaceId, null, null, $term) : collect();
        $notes = $withNotes ? $this->deletedNotes($actorId, $spaceId, null, $term) : collect();

        if ($rows->isEmpty() && $notes->isEmpty()) {
            return [];
        }

        $shown = $this->shownSpaceIds($rows, $actorId);
        $spaceNames = $this->spaceNames(array_merge(array_values($shown), $notes->pluck('space_id')->all()));
        $actors = $this->actorNames($rows->pluck('deleted_by')->merge($notes->pluck('deleted_by'))->filter()->all());
        $expiresAfter = (int) config('tasks.purge_retention_days', 90);

        $items = [];

        foreach ($rows as $task) {
            $deletedAt = $task->deleted_at instanceof Carbon ? $task->deleted_at : null;

            $items[] = [
                'kind' => 'task',
                'id' => (int) $task->id,
                'title' => (string) $task->title,
                // ⚠️ THE BOARD THE READER SEES IT ON, never a private home —
                // {@see self::shownSpaceIds()}. 0 and '' when none is left.
                'space_id' => $shown[(int) $task->id] ?? 0,
                'space_name' => $spaceNames[$shown[(int) $task->id] ?? 0] ?? '',
                'deleted_at' => $deletedAt?->toDateTimeString(),
                'deleted_by' => $task->deleted_by === null ? null : ($actors[(int) $task->deleted_by] ?? null),
                'deleted_by_you' => $task->deleted_by !== null && (int) $task->deleted_by === $actorId,
                // How long is left, so a reader can tell "next week" from "today".
                'days_left' => $deletedAt === null
                    ? null
                    : max(0, $expiresAfter - (int) $deletedAt->diffInDays(now())),
                'subtask_count' => $this->descendantCount((int) $task->id),
                // ⚠️ ONE KEY FOR BOTH ACTS, because it is one decision: putting
                // a task back and deleting it for good are both gated on edit,
                // and {@see assertMayPurge()} asserts the same right
                // {@see restore()} does. Two keys off one expression only look
                // like two rules — the screen would draw them from the same
                // boolean either way, and a reader of the payload would go
                // looking for the difference.
                //
                // ⚠️ THE HOME BOARD, EXACTLY AS restore() AND THE PURGE ASK — not
                // the union canEditTask() answers, which offered Restore to a
                // linked-board editor the server then refused. The home is the
                // right rule for both acts: a restore brings back the deleted
                // ancestors too, which live on the home and need not be on any
                // board the union reaches, and a purge by the union would let
                // somebody who merely deleted a task destroy it for good.
                'viewer_can_restore' => $this->access->canEdit((int) $task->space_id, $actorId),
            ];
        }

        foreach ($notes as $note) {
            $deletedAt = $note->deleted_at instanceof Carbon ? $note->deleted_at : null;

            $items[] = [
                'kind' => 'note',
                'id' => (int) $note->id,
                'title' => (string) $note->title,
                'space_id' => (int) $note->space_id,
                'space_name' => $spaceNames[(int) $note->space_id] ?? '',
                'deleted_at' => $deletedAt?->toDateTimeString(),
                'deleted_by' => $note->deleted_by === null ? null : ($actors[(int) $note->deleted_by] ?? null),
                'deleted_by_you' => $note->deleted_by !== null && (int) $note->deleted_by === $actorId,
                'days_left' => $deletedAt === null
                    ? null
                    : max(0, $expiresAfter - (int) $deletedAt->diffInDays(now())),
                'subtask_count' => 0,
                'viewer_can_restore' => $this->access->canEdit((int) $note->space_id, $actorId),
            ];
        }

        // One list, newest first, tasks and notes interleaved. The sort is
        // stable, so equal stamps keep tasks ahead of notes.
        usort($items, fn (array $a, array $b): int => strcmp((string) $b['deleted_at'], (string) $a['deleted_at']));

        return array_slice($items, 0, self::LIST_LIMIT);
    }

    /**
     * Put a deleted task back, with everything that one delete took.
     *
     * @param int $taskId
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function restore(int $taskId, int $actorId): Task
    {
        $task = Task::withTrashed()->visibleTo($actorId)->find($taskId);

        if ($task === null) {
            throw TaskRuleViolation::taskNotRecoverable();
        }

        $spaceId = (int) $task->space_id;

        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        // Restoring is an edit, and it is gated like one: whoever could have
        // deleted it can put it back.
        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }

        if ($task->deleted_at === null) {
            throw TaskRuleViolation::taskNotRecoverable();
        }

        // ⚠️ THE WORKSPACE FOLLOWS THIS TASK, NOT THE SESSION. Restoring is an
        // UPDATE on tasks and space_links and an INSERT into task_events, which
        // RLS checks against the active tenant alone. Sibling controllers get
        // this from ResolvesTaskAccess; this service resolves its own rows (and
        // restoreMany spans workspaces), so it has to say so itself.
        TenantContext::actIn((int) $task->tenant_id);

        $deletedAt = $task->deleted_at;

        // ⚠️ DOWN: the descendants THIS delete took, identified by sharing its
        // timestamp. A sub-task deleted separately, earlier, stays deleted —
        // restoring the parent is not a claim about it.
        $subtree = $this->sameDeleteDescendants((int) $task->id, $deletedAt);

        // ⚠️ UP: any still-deleted ancestor, or the restored task renders
        // nowhere. Every view draws a sub-task underneath its parent, so a task
        // whose parent is gone is back in the data and absent from the screen —
        // which reads as the restore having silently failed.
        $ancestors = $this->trashedAncestors((int) $task->id);

        $ids = array_values(array_unique(array_merge([(int) $task->id], $subtree, $ancestors)));

        DB::transaction(function () use ($ids) {
            // access-checked: the actor's edit right on this task's space was
            // asserted above, and both the subtree and the ancestor chain are
            // in that same space.
            DB::table('tasks')->whereIn('id', $ids)->update([
                'deleted_at' => null,
                'deleted_by' => null,
                // ⚠️ MOVED, OR THE FEED NEVER SENDS IT BACK. A device already
                // holds the tombstone and walks `updated_at` from its cursor; a
                // restore that left the stamp where the delete put it sat behind
                // that cursor for good. The DB clock, as the delete's own stamp.
                'updated_at' => DB::raw('now()'),
            ]);

            $this->detachMissingSections($ids);
        });

        $task->refresh();

        $this->events->restored($task, $actorId, count($ids) - 1);

        return $task;
    }

    // ----------------------------------------------------- permanent deletes

    /**
     * Delete one task in the bin for good, now, with everything it took.
     *
     * ⚠️ IRREVERSIBLE, AND THE ONLY GUARD IS THIS METHOD. Everything below it
     * — {@see TaskPurgeService::purgeTaskIds()} and the file reclaim it runs —
     * takes no actor and asks no questions. What is checked here is exactly
     * what {@see restore()} checks, in the same order and for the same reason:
     * an invisible space is a 404, a role too weak is a 403, and a task that is
     * not in the bin is refused rather than hard-deleted out of a live board.
     *
     * ⚠️ IT ANSWERS ABOUT THE TASK THAT WAS NAMED, and nothing else.
     * `purgeTaskIds()` reports how many ROWS it deleted, which includes
     * descendants and can be non-zero while THIS task is still in the bin: the
     * live-child guard holds back a task and every ancestor of it, so a delete
     * can take a sibling branch and leave the one the reader clicked exactly
     * where it was. Reading that total as success told the screen to remove a
     * row that had not gone.
     *
     * @param int $taskId
     * @param int $actorId
     * @return array{purged: bool, tasks: int, files: int, bytes: int} `purged`
     *         is about this task; `tasks` is how many rows went with it.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function purgeOne(int $taskId, int $actorId): array
    {
        $task = $this->assertMayPurge($taskId, $actorId);

        TenantContext::actIn((int) $task->tenant_id);

        $result = $this->purge->purgeTaskIds([$taskId]);

        return [
            'purged' => in_array($taskId, $result['purged_ids'], true),
            'tasks' => (int) $result['tasks'],
            'files' => (int) $result['files'],
            'bytes' => (int) $result['bytes'],
        ];
    }

    /**
     * Empty the bin — everything in it this admin may delete for good.
     *
     * ⚠️ WHAT THIS ADMIN MAY DELETE, not what is in the table and not even
     * everything on their page. The bin is scoped to what they can SEE, and
     * seeing is weaker than writing — so this narrows again to the spaces they
     * can EDIT. "Empty the trash" is a claim about what the button can do.
     *
     * ⚠️ NARROWED IN THE QUERY, NOT AFTER SELECTION, and that is the whole
     * point. Taking the newest MAX_BULK rows and *then* refusing the ones on
     * read-only boards meant an admin whose newest deletions were all on such a
     * board pressed the button, was told "0 done, 200 left alone", and pressed
     * it again onto the identical set — for ever, never reaching the rows they
     * could actually delete. It is the starvation
     * {@see TaskPurgeService::purgeTasks()} already had to fix in its own
     * candidate query, for the same reason.
     *
     * ⚠️ ONE SCREENFUL AT A TIME. {@see deletedTops()} is capped, so a bin with
     * more in it than the cap empties over several presses. `remaining` says so
     * rather than letting the screen claim it is done.
     *
     * @param int $actorId
     * @param int|null $spaceId Limit to one board, for its `?view=trash`.
     * @param bool $withNotes Also empty deleted notes.
     * @param bool $withTasks False empties notes alone (the API's `kinds=note`).
     * @return array{purged: int, skipped: int, remaining: int, reason: string|null}
     */
    public function emptyTrash(int $actorId, ?int $spaceId = null, bool $withNotes = false, bool $withTasks = true): array
    {
        $editable = $this->editableSpaceIds($actorId);

        if ($editable === []) {
            return ['purged' => 0, 'skipped' => 0, 'remaining' => 0, 'reason' => null];
        }

        // ⚠️ MAX_BULK, not LIST_LIMIT. The screen draws up to LIST_LIMIT rows
        // and one call hard-deletes at most MAX_BULK of them, so a fuller bin
        // empties over several presses — `remaining` is counted against every
        // row the button could still take, so the screen says how many are left
        // rather than reporting done and leaving three hundred behind.
        $rows = $withTasks ? $this->deletedTops($actorId, $spaceId, self::MAX_BULK, $editable) : collect();

        // ⚠️ NOTES ONLY WHEN ASKED (`kinds` has note): a client that never drew
        // them must not purge them. They share the one MAX_BULK budget.
        $noteIds = [];
        $noteTotal = 0;

        if ($withNotes) {
            $notes = $this->deletedNotes($actorId, $spaceId, $editable);
            $noteTotal = $notes->count();
            $noteIds = $notes->take(self::MAX_BULK - $rows->count())->pluck('id')->map(fn ($id) => (int) $id)->all();
        }

        return $this->purgeMany(
            $rows->pluck('id')->map(fn ($id) => (int) $id)->all(),
            $actorId,
            ($withTasks ? $this->deletedTopCount($actorId, $spaceId, $editable) : 0) + $noteTotal,
            $noteIds
        );
    }

    /**
     * Delete many tasks in the bin for good.
     *
     * ⚠️ PARTIAL SUCCESS IS THE DESIGN, exactly as it is in
     * {@see TaskBulkService}: the bin spans every board this reader can see,
     * and they hold different roles on them. All-or-nothing would mean one row
     * out of reach refuses the whole act. Each id is checked on its own, the
     * refusals are counted, and the FIRST reason travels back so the screen can
     * say what stopped the rest.
     *
     * ⚠️ THE PERMISSION CHECK IS PER TASK AND HAPPENS FIRST, before anything is
     * handed to the purge service. Filtering afterwards would mean the ids of
     * tasks on boards this reader cannot write to had already been hard-deleted.
     *
     * @param array<int, mixed> $taskIds
     * @param int $actorId
     * @param int|null $total How many are in the bin altogether, when the
     *        caller knows — {@see emptyTrash()} does, a hand-picked selection
     *        does not.
     * @return array{purged: int, skipped: int, remaining: int, reason: string|null}
     * @throws TaskRuleViolation When more ids arrive than one call may take.
     */
    public function purgeMany(array $taskIds, int $actorId, ?int $total = null, array $noteIds = []): array
    {
        $ids = $this->boundedIds($taskIds);
        $noteIds = $this->boundedIds($noteIds, count($ids));

        // ⚠️ ONE QUERY FOR THE WHOLE SELECTION, the shape
        // {@see TaskBulkService::apply()} uses and for its reason: resolving
        // each id on its own was up to MAX_BULK round trips before a single row
        // was deleted. An id that does not come back is refused below exactly
        // as it was — "invisible" and "does not exist" stay indistinguishable.
        $tasks = Task::withTrashed()->visibleTo($actorId)->whereIn('id', $ids)->get()->keyBy('id');

        $allowed = [];
        $skipped = 0;
        $reason = null;

        foreach ($ids as $id) {
            try {
                $this->assertTaskMayBePurged($tasks->get($id), $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped++;
                $reason ??= $e->getMessage();

                continue;
            }

            $allowed[] = $id;
        }

        $purged = 0;

        if ($allowed !== []) {
            $result = $this->purge->purgeTaskIds($allowed);

            // ⚠️ ROWS OF THE BIN, NOT TASKS. `$result['tasks']` counts every
            // row the delete took, descendants included, so a selection of
            // three parents each with a sub-task reported "6 deleted" over
            // three removed rows — and `remaining`, computed against a count of
            // rows, underflowed to zero and told the reader an unfinished bin
            // was empty. `purged_ids` is the subset of what was NAMED that
            // actually went, which is the unit every caller here works in.
            $purged = count(array_intersect($allowed, $result['purged_ids']));

            // Whatever was allowed and did not go is still on the screen — a
            // live sub-task under it, or files that would not unlink.
            $skipped += count($allowed) - $purged;

            if ($purged < count($allowed)) {
                $reason ??= TaskRuleViolation::taskNotPurgeable()->getMessage();
            }
        }

        // Notes: same per-row check, no live-child guard and no files.
        $notes = Note::withTrashed()->visibleTo($actorId)->whereIn('id', $noteIds)->get()->keyBy('id');

        foreach ($noteIds as $id) {
            try {
                $note = $this->assertNoteMayBePurged($notes->get($id), $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped++;
                $reason ??= $e->getMessage();

                continue;
            }

            TenantContext::actIn((int) $note->tenant_id);

            $purged += $this->purge->purgeNoteIds([$id])['notes'];
        }

        return [
            'purged' => $purged,
            'skipped' => $skipped,
            'remaining' => $total === null ? 0 : max(0, $total - $purged),
            'reason' => $reason,
        ];
    }

    /**
     * Put many tasks back.
     *
     * Each one is {@see restore()}, so the subtree rule, the ancestor rule and
     * the timeline entry are all the single-task ones — a bulk path with its
     * own UPDATE would be a second opinion about every one of them.
     *
     * @param array<int, mixed> $taskIds
     * @param int $actorId
     * @return array{restored: int, skipped: int, reason: string|null}
     * @throws TaskRuleViolation When more ids arrive than one call may take.
     */
    public function restoreMany(array $taskIds, int $actorId, array $noteIds = []): array
    {
        $ids = $this->boundedIds($taskIds);
        $noteIds = $this->boundedIds($noteIds, count($ids));

        $restored = 0;
        $skipped = 0;
        $reason = null;

        foreach ($ids as $id) {
            try {
                $this->restore($id, $actorId);
                $restored++;
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped++;
                $reason ??= $e->getMessage();
            }
        }

        foreach ($noteIds as $id) {
            try {
                $this->restoreNote($id, $actorId);
                $restored++;
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped++;
                $reason ??= $e->getMessage();
            }
        }

        return ['restored' => $restored, 'skipped' => $skipped, 'reason' => $reason];
    }

    /**
     * Refuse unless this admin may delete this task for good.
     *
     * @param int $taskId
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    /**
     * Put a note back.
     *
     * ⚠️ EDIT, LIKE THE DELETE. `visibleTo` leaves a trashed board's notes out,
     * so a note on a binned board is "not recoverable" rather than restored
     * into a board nobody can open. `deleted_at`/`deleted_by` are cleared with a
     * query-builder update, so `updated_at` (the note's "edited" stamp) does
     * not move; the `touched_at` trigger re-sends it to the offline feed. Its
     * labels, backlinks and public link were never touched by the delete.
     *
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function restoreNote(int $noteId, int $actorId): Note
    {
        $note = Note::withTrashed()->visibleTo($actorId)->find($noteId);

        if ($note === null || $note->deleted_at === null) {
            throw TaskRuleViolation::taskNotRecoverable();
        }

        $this->assertNoteEditor((int) $note->space_id, $actorId);

        TenantContext::actIn((int) $note->tenant_id);

        // A shelf deleted meanwhile already nulled `folder_id` on this note
        // (deleteFolder() updates withTrashed), so it comes back unfiled.
        //
        // ⚠️ A DAY NOTE COMES BACK ORDINARY WHEN ANOTHER NOW HOLDS ITS DAY: `uq_notes_journal_day`
        // would refuse the restore (a 500, or a whole bulk restore), and the live one wins. The index
        // is per workspace, so the clash is asked of THIS note's workspace (acted in just above).
        $day = $note->journal_day?->format('Y-m-d');
        // access-checked: the restored note's own workspace, creator and day, read only to keep a
        // unique index from refusing the update.
        $clash = $day !== null && Note::where('tenant_id', $note->tenant_id)->where('created_by', $note->created_by)
            ->where('journal_day', $day)->where('id', '!=', $noteId)->exists();
        $back = ['deleted_at' => null, 'deleted_by' => null];

        try {
            // ⚠️ A SAVEPOINT, so a note created between the check and the update (a 23505) leaves the
            // caller's transaction usable for the retry below.
            DB::transaction(fn () => DB::table('notes')->where('id', $noteId)->update($back + ($clash ? ['journal_day' => null] : [])));
        } catch (QueryException $e) {
            if ($day === null || $clash || $e->getCode() !== '23505') {
                throw $e;
            }

            DB::table('notes')->where('id', $noteId)->update($back + ['journal_day' => null]);
        }

        $note->refresh();

        $this->events->note((int) $note->space_id, $actorId, $noteId, (string) $note->title, 'restored');

        return $note;
    }

    /**
     * @return array{purged: bool, notes: int}
     */
    public function purgeNoteOne(int $noteId, int $actorId): array
    {
        $note = $this->assertNoteMayBePurged(Note::withTrashed()->visibleTo($actorId)->find($noteId), $actorId);

        TenantContext::actIn((int) $note->tenant_id);

        $result = $this->purge->purgeNoteIds([$noteId]);

        return ['purged' => $result['notes'] > 0, 'notes' => $result['notes']];
    }

    private function assertNoteEditor(int $spaceId, int $actorId): void
    {
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    private function assertNoteMayBePurged(?Note $note, int $actorId): Note
    {
        if ($note === null || $note->deleted_at === null) {
            throw TaskRuleViolation::taskNotPurgeable();
        }

        $this->assertNoteEditor((int) $note->space_id, $actorId);

        return $note;
    }

    /**
     * The notes in the bin this reader may see, newest first.
     *
     * @param array<int, int>|null $spaceIds
     */
    private function deletedNotes(int $actorId, ?int $spaceId = null, ?array $spaceIds = null, ?string $term = null)
    {
        return Note::withTrashed()->visibleTo($actorId)
            ->whereNotNull('deleted_at')
            ->when($spaceId !== null, fn ($q) => $q->where('space_id', $spaceId))
            ->when($spaceIds !== null, fn ($q) => $q->whereIn('space_id', $spaceIds))
            ->when($term !== null && $term !== '', function ($q) use ($term) {
                $like = LikeSearch::contains($term);

                // Folded, the same rule the search uses (D6).
                $q->where(function ($scoped) use ($like) {
                    $scoped->whereRaw(LikeSearch::folded('title'), [$like])
                        ->orWhereRaw(LikeSearch::folded('body'), [$like]);
                });
            })
            ->orderByDesc('deleted_at')
            ->limit(self::LIST_LIMIT)
            ->get();
    }

    private function assertMayPurge(int $taskId, int $actorId): Task
    {
        $task = Task::withTrashed()->visibleTo($actorId)->find($taskId);

        $this->assertTaskMayBePurged($task, $actorId);

        return $task;
    }

    /**
     * The same rules, for a task already resolved through the scope.
     *
     * ⚠️ IT TAKES THE MODEL, NOT AN ID, so the bulk path can resolve a whole
     * selection in one query and still be checked by exactly this code. A
     * second copy of these four rules for the bulk path is how one of them
     * comes to be weaker than the other.
     *
     * ⚠️ THE ARGUMENT IS NULLABLE ON PURPOSE. Null means the scope did not
     * return it, which covers "no such task" and "on a board you cannot see"
     * alike — and they must stay indistinguishable, or a 403 on a private space
     * confirms it exists.
     *
     * @param Task|null $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function assertTaskMayBePurged(?Task $task, int $actorId): void
    {
        if ($task === null) {
            throw TaskRuleViolation::taskNotPurgeable();
        }

        $spaceId = (int) $task->space_id;

        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }

        // ⚠️ NOT IN THE BIN IS A REFUSAL, not a delete. Without this a live
        // task id posted at this endpoint would be hard-deleted with no undo
        // at all — the one delete in this product that has none.
        if ($task->deleted_at === null) {
            throw TaskRuleViolation::taskNotPurgeable();
        }
    }

    /**
     * De-duplicated ids, in the order they arrived, capped.
     *
     * @param array<int, mixed> $taskIds
     * @return array<int, int>
     * @throws TaskRuleViolation
     */
    private function boundedIds(array $taskIds, int $already = 0): array
    {
        $ids = array_values(array_filter(
            array_unique(array_map('intval', $taskIds)),
            fn (int $id): bool => $id > 0
        ));

        if (count($ids) + $already > self::MAX_BULK) {
            throw TaskRuleViolation::tooManyAtOnce(self::MAX_BULK);
        }

        return $ids;
    }

    // --------------------------------------------------------------- the list

    /**
     * The tops of every deleted subtree this admin may see, newest first.
     *
     * @param int $actorId
     * @param int|null $spaceId
     * @param int|null $limit How many at most. Null is the screen's own cap.
     * @param array<int, int>|null $spaceIds Narrow to these boards as well.
     * @param string|null $term Free text over the title and the description.
     * @return \Illuminate\Database\Eloquent\Collection<int, Task>
     */
    private function deletedTops(
        int $actorId,
        ?int $spaceId = null,
        ?int $limit = null,
        ?array $spaceIds = null,
        ?string $term = null
    ) {
        return $this->deletedTopsQuery($actorId, $spaceId, $spaceIds, $term)
            ->orderByDesc('deleted_at')
            ->limit($limit ?? self::LIST_LIMIT)
            ->get();
    }

    /**
     * How many there are altogether, cap or no cap.
     *
     * @param int $actorId
     * @param int|null $spaceId
     * @param array<int, int>|null $spaceIds
     * @return int
     */
    private function deletedTopCount(int $actorId, ?int $spaceId = null, ?array $spaceIds = null): int
    {
        return (int) $this->deletedTopsQuery($actorId, $spaceId, $spaceIds)->count();
    }

    /**
     * The spaces this admin may write in, out of the ones they may read.
     *
     * ⚠️ ASKED THROUGH `visibleSpaceIds()` FIRST, never over `task_spaces`:
     * that method IS the visibility rule, and a second implementation of it
     * here is how a private board leaks. `canEdit()` is memoised per space, so
     * the loop is one query's worth of work.
     *
     * @param int $actorId
     * @return array<int, int> Empty means they may write nowhere, and every
     *         caller must treat that as "do nothing" rather than "no filter".
     */
    private function editableSpaceIds(int $actorId): array
    {
        return array_values(array_filter(
            $this->access->visibleSpaceIds($actorId),
            fn (int $spaceId): bool => $this->access->canEdit($spaceId, $actorId)
        ));
    }

    /**
     * The one query both of those are built from.
     *
     * @param int $actorId
     * @param int|null $spaceId
     * @param array<int, int>|null $spaceIds A further narrowing, for callers
     *        that act rather than list. Null is no narrowing; an EMPTY array is
     *        "nowhere", and `whereIn(…, [])` compiles to a false predicate, so
     *        it fails closed.
     * @param string|null $term Free text over the title and the description.
     * @return \Illuminate\Database\Eloquent\Builder<Task>
     */
    private function deletedTopsQuery(
        int $actorId,
        ?int $spaceId = null,
        ?array $spaceIds = null,
        ?string $term = null
    ) {
        return Task::withTrashed()->visibleTo($actorId)
            ->whereNotNull('deleted_at')
            ->when($spaceId !== null, fn ($query) => $query->where('space_id', $spaceId))
            // ⚠️ THE SAME TWO COLUMNS AND THE SAME ESCAPE THE PRODUCT'S SEARCH
            // USES — see SpaceFilters::apply(). A reader arriving here from a
            // fruitless search is retyping the words that found nothing, and a
            // bin that matched on a narrower rule than the search would answer
            // "not here either" about a task sitting in it.
            //
            // ⚠️ `ESCAPE` STATED EXPLICITLY, and therefore whereRaw: MySQL
            // treats a backslash as LIKE's escape by default and SQLite has no
            // default at all, so the unstated form means two different things on
            // prod and in the suite. Grouped, or the orWhere would escape the
            // visibility scope and match every deleted task in the database.
            ->when($term !== null && $term !== '', function ($query) use ($term) {
                // ⚠️ contains(), NOT escape() WITH THE `%` WRITTEN OUT HERE.
                // That helper exists because this exact pair was spelled six
                // times across the application; its own docblock scopes
                // escape() to a caller supplying its own wildcard.
                $like = LikeSearch::contains($term);
                // ⚠️ AND THE SAME FOLDED MATCH. The paragraph above says this
                // bin must match on the same rule the search does — case- and
                // accent-blind (D6) — or it answers "not here either" about a
                // task sitting in it.
                $query->where(function ($scoped) use ($like) {
                    $scoped->whereRaw(LikeSearch::folded('title'), [$like])
                        ->orWhereRaw(LikeSearch::folded('description'), [$like]);
                });
            })
            ->when($spaceIds !== null, fn ($query) => $query->whereIn('space_id', $spaceIds))
            // ⚠️ Only the tops of each deleted subtree. A delete takes the whole
            // subtree with one timestamp, so listing descendants too would show
            // one act as a dozen rows and invite a reader to restore the middle
            // of a tree.
            //
            // ⚠️ THE NULL BRANCH IS NOT OPTIONAL. A top-level task has
            // `parent_task_id IS NULL`, and `NULL NOT IN (…)` is NULL rather
            // than true — so a bare whereNotIn() silently dropped every
            // top-level task, which is most of them.
            ->where(function ($query) {
                $query->whereNull('parent_task_id')
                    ->orWhereNotIn('parent_task_id', function ($inner) {
                        $inner->select('id')->from('tasks')->whereNotNull('deleted_at');
                    });
            });
    }

    /**
     * Descendants soft-deleted by the same act, at any depth.
     *
     * @param int $taskId
     * @param Carbon $deletedAt
     * @return array<int, int>
     */
    private function sameDeleteDescendants(int $taskId, Carbon $deletedAt): array
    {
        $descendants = $this->tree->descendantIds($taskId, true);

        if ($descendants === []) {
            return [];
        }

        // access-checked: same space as the task whose edit right was asserted.
        return DB::table('tasks')
            ->whereIn('id', $descendants)
            ->where('deleted_at', $deletedAt)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Every still-deleted ancestor, nearest first.
     *
     * Bounded by the nesting cap and cycle-safe, like every other walk here.
     *
     * @param int $taskId
     * @return array<int, int>
     */
    private function trashedAncestors(int $taskId): array
    {
        $found = [];
        $seen = [$taskId => true];
        $current = $taskId;

        for ($depth = 0; $depth < TaskTree::MAX_DEPTH; $depth++) {
            // access-checked: walking parents inside one space, for a task
            // whose space the caller already asserted.
            $row = DB::table('tasks')
                ->select('parent_task_id', 'deleted_at')
                ->where('id', $current)
                ->first();

            $parentId = $row === null ? null : (int) ($row->parent_task_id ?? 0);

            if ($parentId === null || $parentId === 0 || isset($seen[$parentId])) {
                break;
            }

            $seen[$parentId] = true;

            // access-checked: as above.
            $parent = DB::table('tasks')->select('deleted_at')->where('id', $parentId)->first();

            if ($parent === null || $parent->deleted_at === null) {
                // A live ancestor: everything above it is live too.
                break;
            }

            $found[] = $parentId;
            $current = $parentId;
        }

        return $found;
    }

    /**
     * Null out section pointers whose section no longer exists.
     *
     * A section deleted while the task was in the bin leaves the pointer
     * dangling, and `task_space_links.section_id` is nullable exactly so a task
     * can sit on a board without one. Without this the restored task lands in a
     * column the board does not draw.
     *
     * ⚠️ ONE ROW PER BOARD, and every one of them is checked. A task in the bin
     * may be on three boards, and the section that vanished under it could be
     * any of theirs — the pointer is per membership, so the repair is too.
     *
     * @param array<int, int> $ids
     * @return void
     */
    private function detachMissingSections(array $ids): void
    {
        // access-checked: the ids were resolved under the assertion above, and
        // these are those tasks' own membership rows.
        $orphaned = DB::table('space_links')
            ->whereIn('task_id', $ids)
            ->whereNotNull('section_id')
            // ⚠️ SOFT-DELETED COUNTS AS GONE. `task_sections` soft-deletes, so
            // a subquery over the whole table finds the row of a section that
            // was deleted through TaskSpaceService and leaves the pointer in
            // place — this method could only ever catch a HARD delete, while
            // its docblock claimed the case above. Both are repaired now.
            ->whereNotIn('section_id', function ($query) {
                $query->select('id')->from('sections')->whereNull('deleted_at');
            })
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($orphaned === []) {
            return;
        }

        // access-checked: as above.
        DB::table('space_links')->whereIn('id', $orphaned)->update(['section_id' => null]);
    }

    /**
     * How many descendants a deleted task carries, for the row's count.
     *
     * @param int $taskId
     * @return int
     */
    private function descendantCount(int $taskId): int
    {
        return count($this->tree->descendantIds($taskId, true));
    }

    /**
     * Space names for the rows, in one query.
     *
     * @param array<int, mixed> $spaceIds
     * @return array<int, string>
     */
    /**
     * The board each deleted task is named by for this reader: its home when
     * they can see it, else the first board of theirs it is linked onto —
     * {@see Task::shownSpace()}'s answer, for the whole page in one query.
     *
     * ⚠️ `visibleTo()` ADMITS A TASK THROUGH ANY BOARD IT IS ON, so a bin row
     * can be a task homed on a board this reader has no role in; naming
     * `space_id` printed that private board's name.
     *
     * @param \Illuminate\Support\Collection<int, Task> $rows
     * @return array<int, int> Task id => space id; absent when none is theirs.
     */
    private function shownSpaceIds($rows, int $actorId): array
    {
        $visible = $this->access->visibleSpaceIds($actorId);
        $shown = [];
        $linkOnly = [];

        foreach ($rows as $task) {
            if (in_array((int) $task->space_id, $visible, true)) {
                $shown[(int) $task->id] = (int) $task->space_id;
            } else {
                $linkOnly[] = (int) $task->id;
            }
        }

        if ($linkOnly !== [] && $visible !== []) {
            // access-checked: only boards in this reader's own visible set.
            $linked = DB::table('space_links')
                ->whereIn('task_id', $linkOnly)
                ->whereIn('space_id', $visible)
                ->groupBy('task_id')
                ->selectRaw('task_id, min(space_id) as space_id')
                ->pluck('space_id', 'task_id');

            foreach ($linked as $taskId => $spaceId) {
                $shown[(int) $taskId] = (int) $spaceId;
            }
        }

        return $shown;
    }

    private function spaceNames(array $spaceIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $spaceIds)));

        if ($ids === []) {
            return [];
        }

        // access-checked: naming spaces whose tasks visibleTo() already cleared.
        return DB::table('spaces')
            ->whereIn('id', $ids)
            ->pluck('name', 'id')
            ->map(fn ($name) => (string) $name)
            ->all();
    }

    /**
     * Who deleted them, in one query.
     *
     * @param array<int, mixed> $adminIds
     * @return array<int, string>
     */
    private function actorNames(array $adminIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $adminIds)));

        if ($ids === []) {
            return [];
        }

        // ⚠️ THE LOGIN HANDLE NOW STANDS IN FOR A MISSING FULL NAME, which this
        // did not do: it plucked `full_name` alone, so a deleter with none was
        // named by an empty string in the bin's "deleted by" column. Every
        // other surface in the product falls through to the handle, and a blank
        // there says nothing happened.
        return array_map(
            static fn (array $person): string => $person['name'],
            app(HostDirectory::class)->users($ids)
        );
    }

    /**
     * The event type a restore records, exposed for the timeline's benefit.
     *
     * @return string
     */
    public static function eventType(): string
    {
        return Activity::TYPE_RESTORED;
    }
}
