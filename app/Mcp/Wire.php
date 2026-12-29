<?php

namespace App\Mcp;

use App\Models\Attachment;
use App\Models\Comment;
use App\Models\Note;
use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\CalendarChip;
use App\Services\TaskAccessService;

/**
 * How a row is drawn for a model's context window: small, flat, ids first.
 * Dates are `Y-m-d`, stamps ISO 8601.
 *
 * ⚠️ `Wire::task()` READS `links` (the home section) AND `space`, `labels`,
 * `assignee`: eager-load {@see self::TASK_WITH} or every row costs four queries.
 *
 * @package App\Mcp
 */
final class Wire
{
    public const TASK_WITH = ['space', 'spaces', 'labels', 'assignee', 'links'];

    /**
     * ⚠️ THE BOARD NAMED IS ONE THE READER CAN SEE, NOT ALWAYS THE HOME. A task
     * reached through a board it was linked onto may be homed on a private one;
     * {@see Task::shownSpace()} picks theirs, and `section_id` is the task's
     * section ON that board. Its labels are named whatever board it is on.
     *
     * ⚠️ AND `parent_id` ONLY FOR A PARENT THE READER CAN SEE. A sub-task
     * shares its parent's home, so a home they can see answers that free; a
     * task they reach only through a link asks once.
     *
     * @param int $readerId Who is reading — passed, never read off the session.
     * @return array<string, mixed>
     */
    public static function task(Task $task, int $readerId): array
    {
        $visible = app(TaskAccessService::class)->visibleSpaceIds($readerId);
        $shown = $task->shownSpace($visible);
        $parentId = $task->parent_task_id === null ? null : (int) $task->parent_task_id;

        if ($parentId !== null && !in_array((int) $task->space_id, $visible, true)
            && !Task::visibleTo($readerId)->whereKey($parentId)->exists()) {
            $parentId = null;
        }

        return [
            'id' => (int) $task->id,
            'title' => (string) $task->title,
            'done' => $task->completed_at !== null,
            'space_id' => $shown === null ? null : (int) $shown->id,
            'space' => $shown?->name,
            'section_id' => $shown === null
                ? null
                : $task->links->first(fn ($link): bool => (int) $link->space_id === (int) $shown->id)?->section_id,
            'priority' => $task->priority,
            'start_date' => $task->start_date?->format('Y-m-d'),
            'due_date' => $task->due_date?->format('Y-m-d'),
            'due_time' => CalendarChip::clockTime($task->due_time),
            'assigned_to' => $task->assigned_to === null ? null : (int) $task->assigned_to,
            'assignee' => self::person($task->assignee),
            'labels' => $task->labels->map(fn ($label): array => ['id' => (int) $label->id, 'name' => (string) $label->name])->all(),
            'parent_id' => $parentId,
        ];
    }

    /**
     * @param iterable<Task> $subtasks
     * @param iterable<Comment> $comments Oldest first.
     * @return array<string, mixed>
     */
    public static function taskFull(Task $task, iterable $subtasks, iterable $comments, bool $commentsTruncated, int $readerId): array
    {
        $lite = ['id', 'title', 'done', 'due_date', 'assigned_to', 'assignee'];
        $rows = [];

        foreach ($subtasks as $subtask) {
            $rows[] = array_intersect_key(self::task($subtask, $readerId), array_flip($lite));
        }

        $notes = [];

        foreach ($comments as $comment) {
            // ⚠️ `personal: true` ONLY ON THE PERSON'S OWN NOTES, the one kind
            // get_task is handed; the key is absent on an ordinary comment.
            $notes[] = ($comment->isPersonal() ? ['personal' => true] : []) + [
                'id' => (int) $comment->id,
                'author' => self::person($comment->author),
                'body' => (string) $comment->body,
                'created_at' => $comment->created_at?->toIso8601String(),
                'edited_at' => $comment->edited_at?->toIso8601String(),
            ];
        }

        return self::task($task, $readerId) + [
            'description' => $task->description,
            'subtasks' => $rows,
            'comments' => $notes,
            'comments_truncated' => $commentsTruncated,
            'attachments' => self::attachments(Attachment::where('task_id', $task->id)),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function note(Note $note, ?string $around = null): array
    {
        return [
            'id' => (int) $note->id,
            'title' => (string) $note->title,
            'space_id' => (int) $note->space_id,
            'snippet' => $note->snippet(140, $around),
            'updated_at' => $note->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function noteFull(Note $note): array
    {
        $body = (string) ($note->body ?? '');

        return [
            'id' => (int) $note->id,
            'title' => (string) $note->title,
            'space_id' => (int) $note->space_id,
            'folder_id' => $note->folder_id === null ? null : (int) $note->folder_id,
            'body' => $body,
            'base' => sha1($body),
            'journal_day' => $note->journal_day?->format('Y-m-d'),
            'updated_at' => $note->updated_at?->toIso8601String(),
            'attachments' => self::attachments(Attachment::where('note_id', $note->id)),
        ];
    }

    /**
     * The files on a task or note, for `get_attachment`. No `storage_path`, and
     * none gone from the disk: `get_attachment` would call that id not found.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return array<int, array<string, mixed>>
     */
    private static function attachments($query): array
    {
        return $query->orderBy('id')->limit(100)->get()->filter(fn (Attachment $a): bool => $a->exists())->values()->map(fn (Attachment $a): array => [
            'id' => (int) $a->id,
            'filename' => (string) $a->original_name,
            'mime_type' => $a->mime_type,
            'size_bytes' => (int) $a->size_bytes,
        ])->all();
    }

    /**
     * @return array<string, mixed>
     */
    public static function space(Space $space, bool $canEdit): array
    {
        return [
            'id' => (int) $space->id,
            'name' => (string) $space->name,
            'workspace_id' => (int) $space->tenant_id,
            'personal' => $space->personal_user_id !== null,
            'can_edit' => $canEdit,
        ];
    }

    /**
     * One habit from `HabitService::forScreen()`, allowlisted: no notes, diary,
     * quotes or ledger.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function habit(array $row): array
    {
        $week = array_map(fn (array $d): array => [
            'day' => $d['day'], 'expected' => $d['expected'], 'amount' => $d['amount'], 'skipped' => $d['skipped'],
        ], $row['week']);
        $today = collect($row['week'])->firstWhere('isToday', true);

        return [
            'id' => (int) $row['id'],
            'title' => (string) $row['title'],
            'color' => $row['color'],
            'frequency' => $row['frequency'],
            'schedule' => $row['schedule'],
            'goal' => $row['goalTarget'] === null ? null : ['target' => $row['goalTarget'], 'unit' => $row['goalUnitName']],
            'streak' => $row['streak'],
            'longest_streak' => $row['streakLongest'],
            'paused_until' => $row['pausedUntil'],
            'ends_on' => $row['endsOn'],
            'today' => [
                'expected' => (bool) ($today['expected'] ?? false),
                'amount' => $row['todayAmount'],
                'met' => $row['todayMet'],
                'skipped' => $row['todaySkipped'],
            ],
            'week' => $week,
        ];
    }

    /**
     * Note folders as a tree, from `TaskNoteService::folders()` (depth-first, each
     * carrying `depth`).
     *
     * @param iterable<\App\Models\NoteFolder> $folders
     * @param array<int, int> $counts Notes per folder id.
     * @return array<int, array<string, mixed>>
     */
    public static function folderTree(iterable $folders, array $counts): array
    {
        $folders = collect($folders)->all();
        $nodes = [];
        $roots = [];

        foreach ($folders as $folder) {
            $nodes[(int) $folder->id] = ['id' => (int) $folder->id, 'name' => (string) $folder->name, 'notes' => $counts[(int) $folder->id] ?? 0, 'children' => []];
        }

        // Children first (reverse), so a node is complete before it is copied into its parent.
        foreach (array_reverse($folders) as $folder) {
            $parent = $folder->parent_id === null ? null : (int) $folder->parent_id;
            $node = $nodes[(int) $folder->id];

            if ($parent !== null && isset($nodes[$parent]) && $parent !== (int) $folder->id) {
                array_unshift($nodes[$parent]['children'], $node);
            } else {
                array_unshift($roots, $node);
            }
        }

        return $roots;
    }

    private static function person(?User $user): ?string
    {
        return $user === null ? null : ((string) ($user->full_name ?: $user->username));
    }
}
