<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.follow {task_id, on}` — the web's `POST /items/{task}/follow`
 * (`TaskController::follow()`, whose `unfollow` flag is `on` inverted): the
 * reader starts or stops hearing about a task. Reading is the only right it
 * takes, as on the web.
 *
 * ⚠️ A STATE, NOT A TOGGLE, like {@see PinSpace}: both service calls are
 * already-in-that-state on a second application.
 */
final class FollowTask extends TaskCommand
{
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'on' => ['required', 'boolean'],
        ];
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);
        $tasks = app(TaskService::class);
        $on = (bool) $args['on'];

        $on ? $tasks->follow($task, $actorId) : $tasks->unfollow($task, $actorId);

        return ['task_id' => (int) $task->id, 'following' => $on];
    }
}
