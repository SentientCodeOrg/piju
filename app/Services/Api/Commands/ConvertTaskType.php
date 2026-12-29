<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\ConvertTaskRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.type {task_id, type}` — the web's `TaskController::convert()`. The
 * same type again is the service's own no-op.
 */
final class ConvertTaskType extends TaskCommand
{
    public function rules(): array
    {
        return ['task_id' => ['required', 'integer']] + (new ConvertTaskRequest())->rules();
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        $task = app(TaskService::class)->convertType(
            $this->task((int) $args['task_id'], $actorId),
            (string) $args['type'],
            $actorId
        );

        return [
            'task_id' => (int) $task->id,
            'type' => $task->kind(),
            // A milestone drops its start date; the web's answer says so too.
            'start_date' => $task->start_date?->format('Y-m-d'),
        ];
    }
}
