<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\Mine\MineVocabulary;

/**
 * `task.mine_labels {task_id, label_ids}` — the web's
 * `POST /mine/items/{task}/labels` (`MineItemController::labels()`): the
 * reader's OWN labels on a task, from their personal board's vocabulary.
 *
 * ⚠️ THE WHOLE SET, REPLACED, `task.labels`' reason: an empty array clears,
 * and a replay syncs to the same set. An id that is not one of the reader's
 * personal labels is dropped, not refused ({@see MineVocabulary::syncLabels()}),
 * and the answer's `label_ids` is what was stored.
 */
final class SetMineLabels extends TaskCommand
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

        $stored = app(MineVocabulary::class)->syncLabels(
            $actorId,
            $task,
            array_values(array_map('intval', $args['label_ids']))
        );

        return ['task_id' => (int) $task->id, 'label_ids' => array_values($stored)];
    }
}
