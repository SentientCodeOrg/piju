<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.assign` — assign a task, or clear its assignee with a null.
 *
 * ⚠️ `assigned_to` IS `present`, NOT `required`. Unassigning IS sending
 * `null` — that is the whole shape of "take this off me" — so a `required`
 * rule would reject the one payload that means it, and a bare `nullable`
 * with no presence rule would let the key be omitted entirely, which this
 * command has no meaning for: every `task.assign` is a caller stating an
 * assignee, even when that assignee is "nobody".
 *
 * State is idempotent under replay: assigning the same id twice, or clearing
 * an already-clear assignee, leaves `assigned_to` exactly where the first
 * application left it, so a batch retried whole converges rather than
 * drifting. ⚠️ THE SIDE EFFECTS ARE NOT GUARDED THE WAY {@see SetTaskLabels}'s
 * ARE, though — unlike `setLabels()`, which only records an event when the
 * before/after sets actually differ, {@see \App\Services\TaskService::assign()}
 * writes its `events->assigned()` row and, when the assignee is non-null,
 * re-sends the "you have been assigned" notification on EVERY application,
 * with no comparison against the previous value. A replayed `task.assign`
 * therefore leaves the same final state but can re-notify the assignee and
 * add a repeated line to the task's timeline.
 *
 * @package App\Services\Api\Commands
 */
final class AssignTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'assigned_to' => ['present', 'nullable', 'integer', 'exists:users,id'],
        ];
    }

    /**
     * `task_id` is referable: the task being assigned, or unassigned, may be
     * one this batch created earlier and has not yet been given a real id.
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
        $assigneeId = $args['assigned_to'] === null ? null : (int) $args['assigned_to'];

        $task = app(TaskService::class)->assign($task, $assigneeId, $actorId);

        return [
            'task_id' => (int) $task->id,
            'assigned_to' => $task->assigned_to === null ? null : (int) $task->assigned_to,
        ];
    }
}
