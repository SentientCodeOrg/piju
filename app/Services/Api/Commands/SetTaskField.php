<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskFieldService;

/**
 * `task.field {task_id, field_id, value}` — the web's
 * `POST /items/{task}/fields` (`TaskController::field()`): answer one of a
 * board's custom fields, or clear the answer.
 *
 * `value` is `present` and nullable, {@see \App\Http\Requests\FieldValueRequest}'s
 * rules verbatim: null or an empty string CLEARS. What the string may be is the
 * field's type's question, answered by {@see TaskFieldService::setValue()},
 * which also holds the permission (editor on any board the task is on) and the
 * "field of a board this task is on" check — refused, never coerced.
 *
 * Replay-safe: the answer is a whole value, last write wins, and the service
 * records no event when it did not move. The returned `value` is what was
 * STORED — the service normalises ("1,5" is "1.5", a checkbox "1").
 */
final class SetTaskField extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'field_id' => ['required', 'integer'],
            'value' => ['present', 'nullable', 'string', 'max:2000'],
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
        $fields = app(TaskFieldService::class);
        $fieldId = (int) $args['field_id'];

        $fields->setValue($task, $fieldId, $args['value'] === null ? null : (string) $args['value'], $actorId);

        return [
            'task_id' => (int) $task->id,
            'field_id' => $fieldId,
            'value' => $fields->valuesFor([(int) $task->id])[(int) $task->id][$fieldId] ?? null,
        ];
    }
}
