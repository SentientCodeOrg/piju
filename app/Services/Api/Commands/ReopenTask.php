<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskDependencyService;
use App\Services\TaskService;

/**
 * `task.reopen` — mirror of {@see CompleteTask}, with `reopen()` in place of
 * `complete()`.
 *
 * ⚠️ IDEMPOTENT UNDER REPLAY BECAUSE REOPENING AN ALREADY-OPEN TASK IS THE
 * REPLAY CASE, and {@see \App\Services\TaskService::reopen()} is safe for it:
 * `markReopened()` no-ops when `completed_at` is already null, so a second
 * application of this command lands exactly where the first one did.
 *
 * @package App\Services\Api\Commands
 */
final class ReopenTask extends TaskCommand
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
     * `task_id` is referable: the task being reopened may be one this batch
     * both created and completed earlier, still identified only by its temp
     * id.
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

        $task = app(TaskService::class)->reopen($task, $actorId);

        return [
            'task_id' => (int) $task->id,
            'dependents' => app(TaskDependencyService::class)->directDependentIds((int) $task->id),
        ];
    }
}
