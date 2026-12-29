<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskReminders;

/**
 * `task.reminders` — replace the WHOLE set of the ACTOR'S OWN reminders on a
 * task. R1 of dev-docs/2026-09-25-multiple-task-reminders.md (D4).
 *
 * ⚠️ THE `task.labels` SHAPE, on purpose: a whole set, idempotent on replay,
 * no temp ids — see {@see SetTaskLabels}. Two of one person's devices editing
 * the same task offline settle last-writer-wins, exactly as labels do.
 *
 * ⚠️ NEVER SOMEBODY ELSE'S REMINDERS. Unlike `task.labels`, which is a task
 * property anybody with edit rights can set, a reminder is per person —
 * {@see \App\Services\TaskReminders::replace()} is always called with the
 * ACTOR'S OWN id, never a payload field, so there is no argument here that
 * could name another person's row.
 *
 * @package App\Services\Api\Commands
 */
final class SetTaskReminders extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'reminders' => ['present', 'array', 'max:5'],
            'reminders.*' => ['array'],
            'reminders.*.offset' => ['nullable', 'integer'],
            'reminders.*.at' => ['nullable', 'string'],
        ];
    }

    /**
     * `task_id` is referable: the task whose reminders this replaces may be
     * one this batch created earlier, still identified only by its temp id.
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
        // ⚠️ VIEWING IS ENOUGH — the plan's own words: "anyone who can see the
        // task can add reminders for themselves." task() below resolves
        // through Task::visibleTo(), never assertCanEditTask(), and that is
        // the whole of the access rule this command needs.
        $task = $this->task((int) $args['task_id'], $actorId);

        $reminders = app(TaskReminders::class)->replace($task, $actorId, $args['reminders']);

        return [
            'task_id' => (int) $task->id,
            'reminders' => $reminders->map(fn ($row): array => $row->spec())->values()->all(),
        ];
    }
}
