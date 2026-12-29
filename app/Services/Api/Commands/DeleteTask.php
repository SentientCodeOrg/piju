<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.delete` — soft-delete a task, with its sub-tasks or leaving them
 * behind.
 *
 * ⚠️ SOFT DELETE, WHICH IS WHAT MAKES A REPLAY HARMLESS RATHER THAN WHAT
 * MAKES IT A NO-OP. `Task::visibleTo()` — what {@see TaskCommand::task()}
 * resolves through — inherits Eloquent's `SoftDeletingScope`, so once the
 * first application has set `deleted_at`, a second application of this exact
 * command cannot even find the row: `$this->task()` throws
 * {@see \App\Services\Api\CommandFailed::notFound()} and the command's slot
 * in the batch answers 404 rather than a second `deleted_ids` payload. That
 * refusal is the safe outcome — nothing is deleted twice, no descendant walk
 * runs twice — it is just not literally the same response on both
 * applications, which is why it is called out here rather than left to look
 * like ordinary idempotence.
 *
 * @package App\Services\Api\Commands
 */
final class DeleteTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'subtasks' => ['sometimes', 'string', 'in:delete,promote'],
        ];
    }

    /**
     * `task_id` is referable: a task created and then deleted within the
     * same batch is deleted by its temp id, never having needed a real one.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id'];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);
        $taskId = (int) $task->id;

        // ⚠️ read BEFORE the call: delete() soft-deletes $task itself, and
        // asking for its id afterwards risks reading it off a model whose
        // deletion has already cleared attributes save() would normally leave
        // alone.
        $descendantIds = app(TaskService::class)->delete(
            $task,
            $actorId,
            ($args['subtasks'] ?? null) === 'promote'
        );

        return [
            'task_id' => $taskId,
            // ⚠️ DESCENDANTS ONLY — TaskService::delete() returns the ids that
            // went with the task, not the task's own id, which this handler
            // already has as `task_id`. A caller wanting the full set of rows
            // that left the board concatenates the two rather than assuming
            // `deleted_ids` already includes `task_id`.
            'deleted_ids' => $descendantIds,
        ];
    }
}
