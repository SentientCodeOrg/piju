<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\Mine\MineVocabulary;
use Illuminate\Validation\Rule;

/**
 * `task.place {task_id, section_id, after_id?, before_id?, at?}` — the web's
 * `POST /mine/items/{task}/place` (`MineItemController::place()`), the
 * reader's own My tasks placement in a section of their personal board.
 *
 * ⚠️ IT NEVER TOUCHES `space_links`. That is the difference from `task.move`:
 * a placement is the person's (`mine_links`, `user_id`-scoped), so a task on a
 * team board can sit in a personal section without moving on that board.
 *
 * ⚠️ AND IT COMPLETES OR REOPENS, as {@see MineVocabulary::place()} does:
 * entering an `is_done_section` section completes the task, leaving one
 * reopens it. Replay-safe: a second application finds the task already in
 * the section it names, so nothing enters or leaves, and the rank stays at
 * the same end of the same group.
 */
final class PlaceTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'section_id' => ['present', 'nullable', 'integer'],
            'after_id' => ['nullable', 'integer'],
            'before_id' => ['nullable', 'integer'],
            'at' => ['nullable', Rule::in(['start', 'end'])],
        ];
    }

    /**
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id', 'after_id', 'before_id'];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);

        $link = app(MineVocabulary::class)->place(
            $actorId,
            $task,
            isset($args['section_id']) ? (int) $args['section_id'] : null,
            isset($args['after_id']) ? (int) $args['after_id'] : null,
            isset($args['before_id']) ? (int) $args['before_id'] : null,
            $args['at'] ?? null
        );

        return [
            'task_id' => (int) $task->id,
            'section_id' => $link->mine_section_id === null ? null : (int) $link->mine_section_id,
            'completed' => $task->fresh()?->completed_at !== null,
        ];
    }
}
