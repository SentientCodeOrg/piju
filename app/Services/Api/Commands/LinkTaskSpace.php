<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\SpaceLinkRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceLinkService;

/**
 * `task.link_space {task_id, space_id, section_id?, include_subtasks?}` — the
 * web's `TaskController::linkSpace()`. Idempotent: the service's unique key
 * makes a second link a no-op.
 *
 * ⚠️ THE SPACE IS RESOLVED FIRST AND THE TASK LAST, so `actIn` ends on the
 * TASK's workspace — the links it writes belong there. A board elsewhere is
 * still refused by the service's `acrossWorkspaces()`.
 */
final class LinkTaskSpace extends TaskCommand
{
    public function rules(): array
    {
        $web = (new SpaceLinkRequest())->rules();

        return [
            'task_id' => ['required', 'integer'],
            'space_id' => $web['space_id'],
            'section_id' => $web['section_id'],
            'include_subtasks' => $web['include_subtasks'],
        ];
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        // ⚠️ DEFENCE IN DEPTH, NOT THE GUARD: `acrossWorkspaces()` already
        // refuses a board in another workspace. The order only makes sure that,
        // if it ever did not, `actIn` ends on the task's workspace and RLS files
        // the write there rather than beside the board.
        $space = $this->space((int) $args['space_id'], $actorId);
        $task = $this->task((int) $args['task_id'], $actorId);

        $links = app(TaskSpaceLinkService::class);
        $links->link(
            $task,
            (int) $space->id,
            isset($args['section_id']) ? (int) $args['section_id'] : null,
            $actorId,
            // Absent means inherit, as on the web.
            (bool) ($args['include_subtasks'] ?? true)
        );

        return ['task_id' => (int) $task->id, 'spaces' => $links->linkedSpaceIds((int) $task->id, true)];
    }
}
