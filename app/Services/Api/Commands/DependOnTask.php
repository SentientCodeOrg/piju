<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\TaskDependencyRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskDependencyService;

/**
 * `task.depend {task_id, blocker_task_id, on}` — the web's
 * `POST /items/{task}/depends-on` (`on`) and `/depends-on/remove` (`!on`):
 * `task_id` waits for `blocker_task_id`. `TaskDependencyService::link()` /
 * `unlink()` hold every rule — editor on the waiting task, not itself, a board
 * the two share, no ring, the per-task cap — refused as `rule_violation`.
 *
 * ⚠️ BOTH TASKS RESOLVE THROUGH `task()`, the web's 404-not-403 for a blocker
 * the reader cannot open, and the WAITING task last so `actIn` ends on its
 * workspace, where the link is written.
 *
 * Replay-safe as the service is: a second link returns the first, a second cut
 * cuts nothing and records nothing.
 */
final class DependOnTask extends TaskCommand
{
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'blocker_task_id' => (new TaskDependencyRequest())->rules()['blocker_task_id'],
            'on' => ['required', 'boolean'],
        ];
    }

    public function taskRefs(): array
    {
        return ['task_id', 'blocker_task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        $blocker = $this->task((int) $args['blocker_task_id'], $actorId);
        $blocked = $this->task((int) $args['task_id'], $actorId);
        $dependencies = app(TaskDependencyService::class);
        $on = (bool) $args['on'];

        $on
            ? $dependencies->link($blocked, $blocker, $actorId)
            : $dependencies->unlink($blocked, $blocker, $actorId);

        return [
            'task_id' => (int) $blocked->id,
            'blocker_task_id' => (int) $blocker->id,
            'on' => $on,
            // The web's answer: whether the blocker is still in the way.
            'open' => $blocker->completed_at === null,
        ];
    }
}
