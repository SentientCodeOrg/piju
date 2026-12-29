<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\SpaceLinkRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceLinkService;

/**
 * `task.unlink_space {task_id, space_id, confirm?}` — the web's
 * `TaskController::unlinkSpace()`. A second application finds no link and
 * returns.
 *
 * ⚠️ AN ASSIGNEE WHO WOULD LOSE SIGHT OF THE TASK is the service's
 * `AssigneeWouldLoseAccess`, which the controller answers as a per-command
 * 409 `needs_confirm`; the resend carries `confirm: true`.
 *
 * ⚠️ SPACE FIRST, TASK LAST — see {@see LinkTaskSpace}.
 */
final class UnlinkTaskSpace extends TaskCommand
{
    public function rules(): array
    {
        $web = (new SpaceLinkRequest())->rules();

        return [
            'task_id' => ['required', 'integer'],
            'space_id' => $web['space_id'],
            'confirm' => $web['confirm'],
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
        // so the service returns. The order only keeps `actIn` on the task's
        // workspace, where RLS scopes the delete, should that ever change.
        $space = $this->space((int) $args['space_id'], $actorId);
        $task = $this->task((int) $args['task_id'], $actorId);

        $links = app(TaskSpaceLinkService::class);
        $links->unlink($task, (int) $space->id, $actorId, (bool) ($args['confirm'] ?? false));

        return ['task_id' => (int) $task->id, 'spaces' => $links->linkedSpaceIds((int) $task->id, true)];
    }
}
