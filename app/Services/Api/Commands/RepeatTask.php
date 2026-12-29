<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\RecurrenceRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskRecurrenceService;

/**
 * `task.repeat {task_id, rule|null}` — the web's `POST /items/{task}/recurrence`
 * (`TaskController::recurrence()`): set how a task repeats, or stop it. `rule`
 * carries `RecurrenceRequest`'s own keys; null, or a null `frequency`, clears —
 * the web's "an empty frequency is stop repeating", unchanged.
 *
 * ⚠️ A STATE, NOT A DELTA (D1 of dev-docs/2026-09-23-mobile-web-parity.md).
 * `set()` updates the task's one rule row in place and `clear()` deletes it,
 * so a replay lands where the first application did, with one row.
 */
final class RepeatTask extends TaskCommand
{
    public function rules(): array
    {
        $rules = ['task_id' => ['required', 'integer'], 'rule' => ['present', 'nullable', 'array']];

        foreach ((new RecurrenceRequest())->rules() as $key => $rule) {
            $rules['rule.' . $key] = $rule;
        }

        return $rules;
    }

    public function taskRefs(): array
    {
        return ['task_id'];
    }

    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);
        $recurrences = app(TaskRecurrenceService::class);
        $rule = $args['rule'] ?? null;

        if (($rule['frequency'] ?? null) === null) {
            $recurrences->clear($task, $actorId);

            return ['task_id' => (int) $task->id, 'repeats' => false];
        }

        $recurrences->set($task, $rule, $actorId);

        return ['task_id' => (int) $task->id, 'repeats' => true];
    }
}
