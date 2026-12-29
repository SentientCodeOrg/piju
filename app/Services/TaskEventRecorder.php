<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Activity;

/**
 * Writes a task's append-only timeline.
 *
 * ⚠️ INSERTS ONLY. There is no update and no delete here, deliberately: a
 * timeline that can be rewritten answers no question worth asking. If an event
 * was recorded wrongly, the correction is another event.
 *
 * The recorder does not decide *whether* something may happen — callers have
 * already been through `TaskAccessService` by the time they get here. It only
 * records that it did.
 *
 * @package App\Services
 */
class TaskEventRecorder
{
    /**
     * How much of a title or a field answer a payload may carry.
     *
     * ⚠️ A TIMELINE ROW IS A SENTENCE, NOT A DOCUMENT. A long-text field answer
     * and a pasted title both belong to the task itself; what the record needs
     * is enough to recognise which one moved.
     */
    private const VALUE_LIMIT = 120;

    /**
     * A task was created.
     *
     * @param Task $task
     * @param int|null $adminId Null for system actions.
     * @return Activity
     */
    public function created(Task $task, ?int $adminId): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_CREATED, [
            'title' => $task->title,
        ]);
    }

    /**
     * A task arrived by email.
     *
     * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. Recorded
     * immediately after {@see created()} rather than instead of it — see
     * {@see Activity::TYPE_EMAIL_INBOUND} for why both rows exist.
     *
     * ⚠️ `$adminId` IS THE RECIPIENT, NOT THE SENDER. The person whose secret
     * address the message was written to is the one who created the task, as far
     * as this product is concerned; the sender is a stranger who has no account
     * here in the ordinary case. Putting the sender in `user_id` would make the
     * timeline claim somebody acted in a module they may not even have.
     *
     * ⚠️ `$receivedAt` IS A STRING IN `Y-m-d H:i:s`, NOT A CARBON. The payload is
     * JSON, and a Carbon serialised by the framework's own default hands a
     * consumer east of UTC the wrong day — {@see \App\Services\TaskWeekCloseService}
     * makes the same argument about every date it returns.
     *
     * @param Task $task
     * @param int|null $adminId The recipient — whose address it was sent to.
     * @param string $fromEmail The sender, as provenance only.
     * @param string|null $fromName Their display name, when the message had one.
     * @param string|null $receivedAt `Y-m-d H:i:s`, the message's own clock.
     * @return Activity
     */
    public function arrivedByEmail(
        Task $task,
        ?int $adminId,
        string $fromEmail,
        ?string $fromName = null,
        ?string $receivedAt = null
    ): Activity {
        return $this->record($task, $adminId, Activity::TYPE_EMAIL_INBOUND, [
            'from' => $fromEmail,
            'from_name' => $fromName,
            'received_at' => $receivedAt,
        ]);
    }

    /**
     * A task changed hands, or was un-assigned.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int|null $assigneeId Null records an un-assignment.
     * @param int|null $previousAssigneeId
     * @return Activity
     */
    public function assigned(Task $task, ?int $adminId, ?int $assigneeId, ?int $previousAssigneeId = null): Activity
    {
        return $this->record(
            $task,
            $adminId,
            $assigneeId === null ? Activity::TYPE_UNASSIGNED : Activity::TYPE_ASSIGNED,
            ['to' => $assigneeId, 'from' => $previousAssigneeId]
        );
    }

    /**
     * A task moved between sections, or between spaces.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param array<string, int|null> $from Keys: space_id, section_id.
     * @param array<string, int|null> $to Keys: space_id, section_id.
     * @return Activity
     */
    public function moved(Task $task, ?int $adminId, array $from, array $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_MOVED, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * A move, recorded only if the task actually went anywhere.
     *
     * ⚠️ THIS EXISTS BECAUSE DRAGGING A CARD ONE PLACE UP ITS OWN COLUMN IS NOT
     * NEWS. Every reorder in the product routes through the same method a move
     * between columns does, so the record filled with rows reading "moved it
     * from No section to No section" — a sentence that is true, useless, and
     * repeated more often than anything else in the log. Position within a
     * section is not carried here at all, so there is nothing left to record
     * once the board and the section are unchanged.
     *
     * ⚠️ NOTHING ELSE CHANGES: a move that IS a move records exactly what it
     * always did, through {@see moved()}.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param array<string, int|null> $from Keys: space_id, section_id.
     * @param array<string, int|null> $to Keys: space_id, section_id.
     * @return Activity|null Null where the task did not move.
     */
    public function movedIfSomewhereElse(Task $task, ?int $adminId, array $from, array $to): ?Activity
    {
        $same = ($from['space_id'] ?? null) === ($to['space_id'] ?? null)
            && ($from['section_id'] ?? null) === ($to['section_id'] ?? null);

        return $same ? null : $this->moved($task, $adminId, $from, $to);
    }

    /**
     * A task was completed.
     *
     * @param Task $task
     * @param int|null $adminId
     * @return Activity
     */
    public function completed(Task $task, ?int $adminId): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_COMPLETED, []);
    }

    /**
     * A completed task was reopened.
     *
     * @param Task $task
     * @param int|null $adminId
     * @return Activity
     */
    public function reopened(Task $task, ?int $adminId): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_REOPENED, []);
    }

    /**
     * A deleted task was brought back out of the trash.
     *
     * ⚠️ The count is of what came WITH it — the sub-tasks that one delete took
     * and any ancestor that had to return for this task to be reachable. It is
     * recorded because "restored" on its own does not say whether the thing you
     * are looking at arrived alone or with a subtree.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $alsoRestored
     * @return Activity
     */
    public function restored(Task $task, ?int $adminId, int $alsoRestored = 0): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_RESTORED, [
            'also_restored' => max(0, $alsoRestored),
        ]);
    }

    /**
     * Somebody commented.
     *
     * The comment body is NOT copied into the payload: it can be edited and
     * deleted, and a timeline holding a stale copy would outlive both.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $commentId
     * @return Activity
     */
    public function commented(Task $task, ?int $adminId, int $commentId): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_COMMENTED, [
            'comment_id' => $commentId,
        ]);
    }

    /**
     * A comment was pinned to the top of its thread, or let fall back.
     *
     * ⚠️ THE COMMENT BODY IS NOT COPIED, for the reason {@see commented()}
     * gives: it can be edited and deleted, and a timeline holding a stale copy
     * would outlive both. The id is enough to say which remark moved.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $commentId
     * @param bool $pinned Which way it went.
     * @return Activity
     */
    public function commentPinned(Task $task, ?int $adminId, int $commentId, bool $pinned): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_COMMENT_PINNED, [
            'comment_id' => $commentId,
            'pinned' => $pinned,
        ]);
    }

    /**
     * A file was attached.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $attachmentId
     * @param string $originalName
     * @return Activity
     */
    public function attached(Task $task, ?int $adminId, int $attachmentId, string $originalName): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_ATTACHED, [
            'attachment_id' => $attachmentId,
            'original_name' => $originalName,
        ]);
    }

    /**
     * The labels on a task changed.
     *
     * Names, not only ids: a label can be deleted, and a timeline entry reading
     * "added label 14" after that is a row nobody can interpret. The ids travel
     * too, for anything that wants to link back while the label still exists.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param array<int, array{id: int, name: string}> $added
     * @param array<int, array{id: int, name: string}> $removed
     * @return Activity
     */
    public function labelled(Task $task, ?int $adminId, array $added, array $removed): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_LABELLED, [
            'added' => array_values($added),
            'removed' => array_values($removed),
        ]);
    }

    /**
     * A copy of this task was made.
     *
     * Recorded on the ORIGINAL: the copy has a "created" event of its own, and
     * what neither of them could otherwise say is that they are related.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $copyId
     * @param string $title
     * @return Activity
     */
    public function duplicated(Task $task, ?int $adminId, int $copyId, string $title): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_DUPLICATED, [
            'task_id' => $copyId,
            // The title too, for the same reason the label event stores names:
            // the copy can be deleted, and "duplicated to 412" is a row nobody
            // can interpret afterwards.
            'title' => $title,
        ]);
    }

    /**
     * Another task was folded into this one.
     *
     * ⚠️ ON THE SURVIVOR ALONE, and it is the merge's whole entry in the record.
     * The absorbed task keeps its own history and goes to the bin holding it:
     * an event is a statement about a task at a time, and re-attributing
     * "Marta created this" to a task Marta never touched is a claim the
     * timeline has no way to qualify.
     *
     * ⚠️ THE TITLE IS STORED, like the duplicate's — and here it matters more,
     * because the task it names is in the bin from the moment this row is
     * written and gone for good when the retention window closes.
     *
     * ⚠️ AND THE COUNTS, which is what makes this row an honest substitute for
     * the history that stayed behind. "Where did these three comments come
     * from" is the question a reader asks the day after a merge.
     *
     * @param Task $task The survivor.
     * @param int|null $adminId
     * @param int $absorbedId
     * @param string $title The absorbed task's title.
     * @param array<string, int|bool> $moved What came across.
     * @return Activity
     */
    public function merged(Task $task, ?int $adminId, int $absorbedId, string $title, array $moved): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_MERGED, [
            'task_id' => $absorbedId,
            'title' => $title,
            'moved' => $moved,
        ]);
    }

    /**
     * A dependency was drawn, or cut.
     *
     * ⚠️ RECORDED ON BOTH TASKS, and this is the one event that is. A link is a
     * fact about two tasks equally — "this waits for the audit" and "finishing
     * the audit releases this" are the same row read from either end — and a
     * reader looking at the blocker has to be able to see that somebody hung
     * work off it. The two rows differ in `blocking`, which says which end this
     * task is.
     *
     * ⚠️ THE OTHER TASK'S TITLE IS STORED, for the reason the duplicate event
     * stores one: the other task can be deleted, and "depends on 412" is a row
     * nobody can read afterwards.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $otherId
     * @param string $title The other task's title.
     * @param bool $blocking True on the BLOCKER's own timeline.
     * @param bool $added False when the link was cut.
     * @return Activity
     */
    public function dependency(
        Task $task,
        ?int $adminId,
        int $otherId,
        string $title,
        bool $blocking,
        bool $added
    ): Activity {
        return $this->record($task, $adminId, Activity::TYPE_DEPENDENCY, [
            'task_id' => $otherId,
            'title' => $title,
            'blocking' => $blocking,
            'added' => $added,
        ]);
    }

    /**
     * The task was put on a board.
     *
     * ⚠️ THE SUB-TASK ANSWER IS RECORDED TOO. Whether the subtree came along is
     * decided once, at this moment, and never again — so a timeline that did
     * not say which way it was answered leaves the one question this act
     * carries unanswerable a week later.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $spaceId
     * @param bool $withSubtasks
     * @return Activity
     */
    public function linked(Task $task, ?int $adminId, int $spaceId, bool $withSubtasks): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_SPACE_LINK, [
            'space_id' => $spaceId,
            'added' => true,
            'with_subtasks' => $withSubtasks,
        ]);
    }

    /**
     * The task was taken off a board.
     *
     * ⚠️ THE ROW THAT SURVIVES THE ACCESS IT RECORDS. Everyone on that board
     * could read this task a moment ago and now cannot; the timeline is the
     * only place that says when that stopped being true, and it stays readable
     * from every board the task is still on.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $spaceId
     * @return Activity
     */
    public function unlinked(Task $task, ?int $adminId, int $spaceId): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_SPACE_LINK, [
            'space_id' => $spaceId,
            'added' => false,
        ]);
    }

    /**
     * A different board became the task's home.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $from
     * @param int $to
     * @return Activity
     */
    public function homeChanged(Task $task, ?int $adminId, int $from, int $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_HOME_CHANGED, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * This task led to another.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $followUpId
     * @param string $title
     * @return Activity
     */
    public function followedUp(Task $task, ?int $adminId, int $followUpId, string $title): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_FOLLOWED_UP, [
            'task_id' => $followUpId,
            'title' => $title,
        ]);
    }

    /**
     * Somebody was put on this task, or taken off it.
     *
     * ⚠️ THE NAME IS STORED, like every other event here that points at a row
     * somewhere else: an admin can be deactivated or renamed, and "added 41" is
     * a row nobody can read afterwards.
     *
     * @param Task $task
     * @param int|null $adminId Who did it.
     * @param int $personId Who it was done to.
     * @param string $name Their name at the time.
     * @param bool $added False when they were taken off.
     * @return Activity
     */
    public function follower(Task $task, ?int $adminId, int $personId, string $name, bool $added): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_FOLLOWER, [
            'user_id' => $personId,
            'name' => $name,
            'added' => $added,
        ]);
    }

    /**
     * The task became a space.
     *
     * ⚠️ THE NAME IS STORED, like the note conversion's title below: a space can
     * be renamed or archived, and "became space 41" is a row nobody can read
     * afterwards.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $spaceId
     * @param string $name
     * @return Activity
     */
    public function convertedToSpace(Task $task, ?int $adminId, int $spaceId, string $name): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_CONVERTED_TO_SPACE, [
            'space_id' => $spaceId,
            'name' => $name,
        ]);
    }

    /**
     * This task is not work any more; it is a note on the board.
     *
     * ⚠️ THE NOTE'S TITLE IS STORED, for the reason the duplicate event stores
     * one: a note can itself be deleted, and "became note 412" is a row nobody
     * can read afterwards.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $noteId
     * @param string $title The note's title.
     * @return Activity
     */
    public function convertedToNote(Task $task, ?int $adminId, int $noteId, string $title): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_CONVERTED_TO_NOTE, [
            'note_id' => $noteId,
            'title' => $title,
        ]);
    }

    /**
     * This task was a note, {@see convertedToNote()}'s other way round — the
     * title stored for the same reason.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $noteId
     * @param string $title The note's title.
     * @return Activity
     */
    public function convertedFromNote(Task $task, ?int $adminId, int $noteId, string $title): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_CONVERTED_FROM_NOTE, [
            'note_id' => $noteId,
            'title' => $title,
        ]);
    }

    /**
     * A task became a different kind of thing.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string $from
     * @param string $to
     * @return Activity
     */
    public function typeChanged(Task $task, ?int $adminId, string $from, string $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_TYPE_CHANGED, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * An approval was answered.
     *
     * ⚠️ Separate from `completed`. Two of the three outcomes also complete the
     * task and will record that as well; the third does not complete anything,
     * and a timeline that only had completions could not show it at all.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string $outcome One of Task::APPROVAL_OUTCOMES.
     * @return Activity
     */
    public function approved(Task $task, ?int $adminId, string $outcome): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_APPROVAL, [
            'outcome' => $outcome,
        ]);
    }

    /**
     * The deadline moved, was set, or was taken off.
     *
     * ⚠️ `Y-m-d` STRINGS, NEVER CARBONS. The payload is JSON, and a Carbon
     * serialised by the framework's own default hands a consumer east of UTC
     * the wrong day — the same argument {@see arrivedByEmail()} makes about
     * `received_at`.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string|null $from `Y-m-d`, or null where nothing was owed.
     * @param string|null $to `Y-m-d`, or null where the date was removed.
     * @return Activity
     */
    public function dueDateChanged(Task $task, ?int $adminId, ?string $from, ?string $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_DUE_DATE, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * The priority changed.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string|null $from One of Task::PRIORITIES, or null.
     * @param string|null $to One of Task::PRIORITIES, or null where it was cleared.
     * @return Activity
     */
    public function priorityChanged(Task $task, ?int $adminId, ?string $from, ?string $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_PRIORITY, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * The task was given a different name.
     *
     * ⚠️ THE OLD TITLE IS THE ROW'S REASON FOR EXISTING. The new one is on the
     * task and always current; the old one exists nowhere else the moment the
     * save lands. Both are stored, so the sentence reads without a lookup.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string $from What it was called.
     * @param string $to What it is called now.
     * @return Activity
     */
    public function renamed(Task $task, ?int $adminId, string $from, string $to): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_RENAMED, [
            'from' => $this->trimmed($from),
            'to' => $this->trimmed($to),
        ]);
    }

    /**
     * The description was edited.
     *
     * ⚠️ NO PAYLOAD AT ALL, deliberately: the fact, never the text. See
     * {@see Activity::TYPE_DESCRIBED}.
     *
     * ⚠️ `$live` COALESCES PER AUTHOR (D12 of the collaborative-editing plan): a
     * room stores every 10–60 s, so while one person keeps editing their own
     * newest entry is moved to now instead of adding another. A new entry starts
     * after {@see self::DESCRIBED_TURN_MINUTES} without a store from them, or when
     * somebody OUTSIDE this store's typists ($together: a classic save, MCP, an
     * earlier typist) has a later entry. People typing in the same store never split
     * each other's. Never one entry credited to the last of several typists.
     * `$at` is one stamp per store: the column is timestamp(0), so co-typists must
     * land in the same second.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param bool $live
     * @param array<int, int> $together
     * @param \DateTimeInterface|null $at
     * @return Activity
     */
    public function described(Task $task, ?int $adminId, bool $live = false, array $together = [], ?\DateTimeInterface $at = null): Activity
    {
        $at = \Illuminate\Support\Carbon::instance($at ?? now());
        $entries = fn () => Activity::query()->where('task_id', $task->id)->where('event_type', Activity::TYPE_DESCRIBED)
            // A legacy row with no date sorts first under DESC and would block coalescing for good.
            ->whereNotNull('created_at');
        $open = !$live || $adminId === null ? null : $entries()->where('user_id', $adminId)
            ->where('created_at', '>=', $at->copy()->subMinutes(self::DESCRIBED_TURN_MINUTES))
            ->orderByDesc('created_at')->orderByDesc('id')->first();

        // D12: only somebody outside this store's typists coming between closes it; co-typists never split each other.
        if ($open !== null && !$entries()->where('created_at', '>', $open->created_at)
            ->where(fn ($q) => $q->whereNull('user_id')->orWhereNotIn('user_id', [...$together, $adminId]))->exists()) {
            $open->forceFill(['created_at' => $at])->save();

            return $open;
        }

        return $this->record($task, $adminId, Activity::TYPE_DESCRIBED, [], $at);
    }

    /** D12: a live description entry closes after this long without a store from its author. */
    public const DESCRIBED_TURN_MINUTES = 5;

    /**
     * The task went to the bin.
     *
     * ⚠️ The count is of what went WITH it — the mirror of {@see restored()}'s,
     * and the two may differ: a sub-task somebody had put on a board of their
     * own is never taken by this delete in the first place.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $alsoDeleted
     * @return Activity
     */
    public function deleted(Task $task, ?int $adminId, int $alsoDeleted = 0): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_DELETED, [
            'also_deleted' => max(0, $alsoDeleted),
        ]);
    }

    /**
     * One of the board's own fields was answered, or cleared.
     *
     * ⚠️ THE FIELD'S NAME IS STORED, like the label event's names: a field can
     * be renamed or deleted, and "set field 14" is a row nobody can read
     * afterwards.
     *
     * ⚠️ AND THE VALUES ARE TRIMMED. Every field type the product offers answers
     * in a word or two except long text, and a timeline row is not the place a
     * paragraph belongs — the task carries the answer itself.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param int $fieldId
     * @param string $name The field's name at the time.
     * @param string|null $from The previous answer, null where there was none.
     * @param string|null $to The new answer, null where it was cleared.
     * @return Activity
     */
    public function fieldSet(
        Task $task,
        ?int $adminId,
        int $fieldId,
        string $name,
        ?string $from,
        ?string $to
    ): Activity {
        return $this->record($task, $adminId, Activity::TYPE_FIELD_SET, [
            'field_id' => $fieldId,
            'name' => $this->trimmed($name),
            'from' => $from === null ? null : $this->trimmed($from),
            'to' => $to === null ? null : $this->trimmed($to),
        ]);
    }

    /**
     * Somebody filed minutes against this task.
     *
     * @param Task $task
     * @param int|null $adminId Who filed them — not necessarily whose they are.
     * @param int $minutes
     * @param string $entryDate `Y-m-d`, the day being claimed for.
     * @return Activity
     */
    public function timeLogged(Task $task, ?int $adminId, int $minutes, string $entryDate): Activity
    {
        return $this->record($task, $adminId, Activity::TYPE_TIME_LOGGED, [
            'minutes' => max(0, $minutes),
            'date' => $entryDate,
        ]);
    }

    /**
     * A string short enough to live in a timeline row.
     *
     * ⚠️ CHARACTERS, NOT BYTES. `substr()` on a multibyte title cuts a
     * character in half and the row then holds invalid UTF-8, which
     * `json_encode()` refuses — turning a rename into a write that fails.
     *
     * @param string $value
     * @return string
     */
    private function trimmed(string $value): string
    {
        return mb_substr(trim($value), 0, self::VALUE_LIMIT);
    }

    // ── The rows that are about a BOARD and not about any task ──────────────
    //
    // ⚠️ EVERY ONE OF THESE WRITES `task_id` NULL, which the column has allowed
    // since 2026_08_31_140000_allow_board_rows_in_task_events. They exist
    // because the acts a record is most often asked about — who was given the
    // keys to a private board, what it used to be called, where a note went —
    // have no task in them at all, so the product kept a scrupulous history of
    // its tasks and none whatever of its boards.
    //
    // ⚠️ AND `space_id` IS THE ACCESS CHECK ON THEM. On a task row it is display
    // only; here there is no task to scope through, so the board named in the
    // row is who may read it. `TaskActivityFeed` spells both halves out.

    /**
     * A board was made.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param string $name Its name at the time.
     * @return Activity
     */
    public function spaceCreated(int $spaceId, ?int $adminId, string $name): Activity
    {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_CREATED, [
            'name' => $this->trimmed($name),
        ]);
    }

    /**
     * A board was made by duplicating another.
     *
     * @param int $spaceId The new board.
     * @param int|null $adminId
     * @param string $name Its name at the time.
     * @param int $sourceSpaceId The board it was copied from.
     * @param string $sourceName That board's name at the time.
     * @return Activity
     */
    public function spaceDuplicated(
        int $spaceId,
        ?int $adminId,
        string $name,
        int $sourceSpaceId,
        string $sourceName
    ): Activity {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_DUPLICATED, [
            'name' => $this->trimmed($name),
            'source_space_id' => $sourceSpaceId,
            'source_name' => $this->trimmed($sourceName),
        ]);
    }

    /**
     * A board was given a different name.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param string $from What it was called.
     * @param string $to What it is called now.
     * @return Activity
     */
    public function spaceRenamed(int $spaceId, ?int $adminId, string $from, string $to): Activity
    {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_RENAMED, [
            'from' => $this->trimmed($from),
            'to' => $this->trimmed($to),
        ]);
    }

    /**
     * Somebody was given a role on a board, or taken off it.
     *
     * ⚠️ THE NAME AND THE ROLE ARE STORED, like every other row here that points
     * at something that can change: an account is closed, a role is raised, and
     * "gave 41 access" is a row nobody can read a year later.
     *
     * @param int $spaceId
     * @param int|null $adminId Who did it.
     * @param int $personId Who it was done to.
     * @param string $name Their name at the time.
     * @param string|null $role The role granted; null on a removal.
     * @param bool $added False when they were taken off.
     * @return Activity
     */
    public function spaceMember(
        int $spaceId,
        ?int $adminId,
        int $personId,
        string $name,
        ?string $role,
        bool $added
    ): Activity {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_MEMBER, [
            'user_id' => $personId,
            'name' => $this->trimmed($name),
            'role' => $role,
            'added' => $added,
        ]);
    }

    /**
     * A whole team was given a role on a board, or taken off it.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param int $teamId
     * @param string $name The team's name at the time.
     * @param string|null $role
     * @param bool $granted
     * @return Activity
     */
    public function spaceTeam(
        int $spaceId,
        ?int $adminId,
        int $teamId,
        string $name,
        ?string $role,
        bool $granted
    ): Activity {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_TEAM, [
            'team_id' => $teamId,
            'name' => $this->trimmed($name),
            'role' => $role,
            'added' => $granted,
        ]);
    }

    /**
     * A board changed who may see it at all.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param string $from One of Space's visibilities.
     * @param string $to
     * @return Activity
     */
    public function spaceVisibility(int $spaceId, ?int $adminId, string $from, string $to): Activity
    {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_VISIBILITY, [
            'from' => $from,
            'to' => $to,
        ]);
    }

    /**
     * A board was set aside, or brought back.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param bool $archived Which way it went.
     * @return Activity
     */
    public function spaceArchived(int $spaceId, ?int $adminId, bool $archived): Activity
    {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_SPACE_ARCHIVED, [
            'archived' => $archived,
        ]);
    }

    /**
     * A page of the board's knowledge was written, rewritten or deleted.
     *
     * ⚠️ THE TITLE IS STORED AND THE BODY IS NOT. The note can be deleted — one
     * of the three acts this records IS the deletion — and a body copied here
     * would be a second place to redact from, which is the argument
     * {@see described()} makes about a task's own prose.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param int $noteId
     * @param string $title The note's title at the time.
     * @param string $action One of created, edited, deleted.
     * @return Activity
     */
    public function note(int $spaceId, ?int $adminId, int $noteId, string $title, string $action): Activity
    {
        return $this->recordBoard($spaceId, $adminId, Activity::TYPE_NOTE, [
            'note_id' => $noteId,
            'title' => $this->trimmed($title),
            'action' => $action,
        ]);
    }

    // ── The rows that are about the WORKSPACE and not about any board ────
    //
    // ⚠️ BOTH `task_id` AND `space_id` ARE NULL ON THESE, which is what tells
    // them apart from the board rows above — there is no board to file a join
    // under, because somebody joining a workspace can read none of them yet.
    //
    // ⚠️ AND `tenant_id` IS THE ACCESS CHECK ON THEM, narrowed to the people
    // who RUN the workspace. `TaskActivityFeed::readable()` states the ground;
    // the column itself is written by the tenancy default, never by hand.

    /**
     * Somebody took an invitation and is in the workspace now.
     *
     * ⚠️ THE ACTOR IS THE JOINER, and the row carries no name of its own —
     * see {@see Activity::TYPE_MEMBER_JOINED}, which gives the reasoning for
     * both.
     *
     * ⚠️ IT WRITES INTO WHATEVER WORKSPACE IS ACTIVE, like every other row
     * this class inserts: the tenancy default supplies `tenant_id` and the
     * INSERT policy refuses anything else. The caller has just added the
     * membership, so the caller is what makes that workspace active — see
     * {@see \App\Services\Invitations::recordTheJoin()}.
     *
     * @param int|null $adminId The person who joined. Null is not expected here.
     * @param string $role The role the invitation carried — admin or member.
     * @param string $via `invitation` for a link bound to their address, `link` for one anybody holding it could take.
     * @return Activity
     */
    public function memberJoined(?int $adminId, string $role, string $via): Activity
    {
        return Activity::create([
            'task_id' => null,
            'space_id' => null,
            'user_id' => $adminId,
            'event_type' => Activity::TYPE_MEMBER_JOINED,
            'payload' => ['role' => $role, 'via' => $via],
            'created_at' => now(),
        ]);
    }

    /**
     * Insert one row about a board.
     *
     * ⚠️ NO TASK, AND THAT IS THE WHOLE DIFFERENCE FROM {@see record()}. The
     * foreign key on `task_id` is skipped by a NULL, so these rows outlive every
     * task on the board — which is what a record of who could read it has to do.
     *
     * @param int $spaceId
     * @param int|null $adminId
     * @param string $type
     * @param array<string, mixed> $payload
     * @return Activity
     */
    private function recordBoard(int $spaceId, ?int $adminId, string $type, array $payload): Activity
    {
        return Activity::create([
            'task_id' => null,
            'space_id' => $spaceId,
            'user_id' => $adminId,
            'event_type' => $type,
            'payload' => $payload === [] ? null : $payload,
            'created_at' => now(),
        ]);
    }

    /**
     * Insert one row.
     *
     * @param Task $task
     * @param int|null $adminId
     * @param string $type
     * @param array<string, mixed> $payload
     * @return Activity
     */
    private function record(Task $task, ?int $adminId, string $type, array $payload, ?\DateTimeInterface $at = null): Activity
    {
        return Activity::create([
            'task_id' => $task->id,
            // ⚠️ THE BOARD AS IT IS NOW, WHICH IS THE POINT OF STORING IT. A
            // task that moves house later must not take its history with it:
            // "moved it to Doing" happened on the board it was on that
            // afternoon, and a join to `tasks` at read time would file the
            // whole of a task's spring under an address it only acquired in
            // June. Display only — see the column's own migration; nothing may
            // read it to decide who sees a row.
            'space_id' => $task->space_id === null ? null : (int) $task->space_id,
            'user_id' => $adminId,
            'event_type' => $type,
            'payload' => $payload === [] ? null : $payload,
            'created_at' => $at ?? now(),
        ]);
    }
}
