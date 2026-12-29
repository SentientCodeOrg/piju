<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\Mine\MineFlags;

/**
 * `task.flags {task_id, pinned?, snoozed_until?, parked?}` — the reader's own
 * pin, snooze or someday on a task, the web's `POST /mine/items/{task}/flags`
 * (dev-docs/2026-10-12-simpler-surface-features.md D1).
 *
 * An absent key leaves its state; `null` or `false` clears it. A state, never
 * a toggle, so a replay lands where the first one did. Person-scoped: the
 * actor's own row, never a payload field naming somebody else.
 */
final class SetTaskFlags extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'pinned' => ['sometimes', 'nullable', 'boolean'],
            'snoozed_until' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'parked' => ['sometimes', 'nullable', 'boolean'],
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

        $changes = array_intersect_key($args, array_flip(['pinned', 'snoozed_until', 'parked']));

        return ['task_id' => (int) $task->id, ...app(MineFlags::class)->set($actorId, $task, $changes)];
    }
}
