<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskDependencyService;
use App\Services\TaskService;

/**
 * `task.complete` — mark a task done.
 *
 * ⚠️ IDEMPOTENT UNDER REPLAY BECAUSE COMPLETING AN ALREADY-COMPLETE TASK IS
 * THE REPLAY CASE, and {@see \App\Services\TaskService::complete()} is safe
 * for it: it re-asserts the same completer right and re-runs `markComplete()`
 * on a task that is already done, which is a no-op write, not a second event.
 * A second application of this command therefore lands exactly where the
 * first one did.
 *
 * @package App\Services\Api\Commands
 */
final class CompleteTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
        ];
    }

    /**
     * `task_id` is referable: the task being marked done may be one this
     * batch created a moment earlier and has not yet been given a real id.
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

        $task = app(TaskService::class)->complete($task, $actorId);

        return [
            'task_id' => (int) $task->id,
            'dependents' => app(TaskDependencyService::class)->directDependentIds((int) $task->id),
        ];
    }
}
