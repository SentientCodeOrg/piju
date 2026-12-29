<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\ApprovalRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.approve {task_id, outcome}` — the web's `POST /items/{task}/approve`
 * (`TaskController::approve()`), through the same `TaskService::approve()`.
 *
 * ⚠️ THE OUTCOME IS ABSOLUTE, SO A REPLAY LANDS WHERE THE FIRST DID (D5): the
 * service answers an approval already in that state without a second write.
 */
final class ApproveTask extends TaskCommand
{
    public function rules(): array
    {
        return ['task_id' => ['required', 'integer']] + (new ApprovalRequest())->rules();
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        $task = app(TaskService::class)->approve(
            $this->task((int) $args['task_id'], $actorId),
            (string) $args['outcome'],
            $actorId
        );

        return [
            'task_id' => (int) $task->id,
            'approval_status' => $task->approval_status,
            // Two outcomes close the task and one does not — the web's answer.
            'completed' => $task->fresh()?->completed_at !== null,
        ];
    }
}
