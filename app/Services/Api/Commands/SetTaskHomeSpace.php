<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceLinkService;

/**
 * `task.set_home_space {task_id, space_id}` — the web's
 * `TaskController::homeSpace()`. Already home returns without writing.
 *
 * ⚠️ SPACE FIRST, TASK LAST — see {@see LinkTaskSpace}.
 */
final class SetTaskHomeSpace extends TaskCommand
{
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'space_id' => ['required', 'integer'],
        ];
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        // ⚠️ DEFENCE IN DEPTH, NOT THE GUARD: a board in another workspace has
        // no link to this task (`link()` refuses it with `acrossWorkspaces()`),
        // so the service answers `homeBoardMustBeLinked`. The order only keeps
        // `actIn` on the task's workspace, where RLS scopes the write.
        $space = $this->space((int) $args['space_id'], $actorId);
        $task = $this->task((int) $args['task_id'], $actorId);

        app(TaskSpaceLinkService::class)->setHome($task, (int) $space->id, $actorId);

        return ['task_id' => (int) $task->id, 'space_id' => (int) $task->space_id];
    }
}
