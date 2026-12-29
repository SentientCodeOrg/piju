<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\TaskFollowerRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskService;
use Illuminate\Support\Facades\DB;

/**
 * `task.followers {task_id, admin_id, on}` — the web's
 * `POST /items/{task}/followers` (`on`) and `/followers/remove` (`!on`):
 * put somebody on a task, or take them off, through
 * `TaskService::addFollower()` / `removeFollower()`, which hold every rule —
 * editor to act on somebody else, never somebody who cannot read the task
 * (`FollowerHasNoAccess`), never the assignee off on another's say-so,
 * yourself always.
 *
 * ⚠️ `admin_id`, THE WEB'S WIRE NAME, not the column's `user_id` — see
 * {@see TaskFollowerRequest}.
 *
 * ⚠️ REPLAY-SAFE BY SKIPPING A NO-OP. Both service calls notify or record an
 * event every time they run, so a batch retried after a lost answer would tell
 * somebody twice that they were added. When the person is already in the
 * wanted state nothing is called — the state asked for is already true.
 */
final class SetTaskFollower extends TaskCommand
{
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'admin_id' => (new TaskFollowerRequest())->rules()['admin_id'],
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
        $person = (int) $args['admin_id'];
        $on = (bool) $args['on'];

        // access-checked: the task was resolved through Task::visibleTo().
        $following = DB::table('followers')->where('task_id', $task->id)->where('user_id', $person)->exists();

        if ($following !== $on) {
            $on
                ? $tasks->addFollower($task, $person, $actorId)
                : $tasks->removeFollower($task, $person, $actorId);
        }

        return ['task_id' => (int) $task->id, 'admin_id' => $person, 'on' => $on];
    }
}
