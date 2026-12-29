<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskService;

/**
 * `task.labels` — replace the whole set of labels on a task.
 *
 * ⚠️ THIS REPLACES THE SET, IT DOES NOT ADD TO IT, and that is what makes it
 * idempotent under replay: sending the same list twice syncs to the same
 * final set both times, where an add/remove pair replayed twice would drift.
 * {@see \App\Services\TaskService::setLabels()} also records no event when
 * the before and after sets are the same — see its own docblock — so a
 * genuine replay is silent on the timeline too, unlike {@see AssignTask}.
 *
 * `label_ids` is `present` rather than merely `required`: an empty array is
 * how a caller clears every label, and it has to be told apart from the key
 * being left out of the payload altogether, which this command has no
 * meaning for.
 *
 * ⚠️ THE RETURNED `label_ids` IS WHAT WAS ACTUALLY STORED, NOT AN ECHO OF THE
 * PAYLOAD. `setLabels()` silently drops any id belonging to a space the actor
 * cannot see or that does not exist at all (see its docblock on why a label
 * from elsewhere is dropped rather than refused), so a caller reading
 * `label_ids` back off the response finds out about a drop it would
 * otherwise have no way to see.
 *
 * @package App\Services\Api\Commands
 */
final class SetTaskLabels extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'label_ids' => ['present', 'array', 'max:50'],
            'label_ids.*' => ['integer', 'min:1'],
        ];
    }

    /**
     * `task_id` is referable: the task whose label set this command replaces
     * may be one this batch created earlier, still identified only by its
     * temp id.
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

        $task = app(TaskService::class)->setLabels($task, $args['label_ids'], $actorId);

        return [
            'task_id' => (int) $task->id,
            'label_ids' => $task->labels()->pluck('labels.id')->map(fn ($id): int => (int) $id)->values()->all(),
        ];
    }
}
