<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskService;
use Illuminate\Validation\Rule;

/**
 * `task.move` — drag a card to another section, another position, or
 * another board.
 *
 * Rules copied from {@see \App\Http\Requests\MoveTaskRequest}, unchanged: the
 * web already retired the absolute `position` shape at stage 3.6 of
 * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`, so this API
 * never had a legacy shape to carry.
 *
 * ⚠️ THE DROP IS A CLAIM ABOUT WHO SITS EITHER SIDE OF IT, READ AT THE
 * MOMENT OF THE WRITE — NOT AN ABSOLUTE INDEX. `after_id`/`before_id` name
 * the rows the card now sits between; an index would be a claim about a
 * list two other people may have reordered while this command sat queued in
 * an offline outbox, and applying it would silently overwrite whatever they
 * did. `at: start|end` exists for the one caller with no neighbour on
 * screen to name (a collapsed heading's promoted rows, a section picker
 * whose target board is off screen). A neighbour pair that has moved since
 * the caller last saw it is REFUSED —
 * {@see \App\Services\TaskService::move()} raises `TaskRuleViolation`, which
 * this handler lets propagate rather than catching — where a stale index
 * would have been applied silently. That refusal is the feature: it is what
 * tells a caller replaying a queued move that the board has changed under
 * it, instead of scrambling the list.
 *
 * Idempotent under replay: a second application naming the same neighbours
 * either finds the card already between them (a no-op recompute of the same
 * rank — {@see \App\Services\TaskService::events} only records a move when
 * something actually changed, via `movedIfSomewhereElse()`) or, if somebody
 * else has since moved a neighbour, is refused rather than silently
 * reordering the list a second time.
 *
 * @package App\Services\Api\Commands
 */
final class MoveTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'section_id' => ['nullable', 'integer'],
            'after_id' => ['nullable', 'integer'],
            'before_id' => ['nullable', 'integer'],
            'at' => ['required_without_all:after_id,before_id', Rule::in([
                TaskService::AT_START,
                TaskService::AT_END,
            ])],
            'space_id' => ['nullable', 'integer'],
        ];
    }

    /**
     * `task_id` is referable — the card being dropped may itself have been
     * created earlier in the same batch. `after_id` and `before_id` are also
     * referable: they name the neighbour tasks the card is dropped between,
     * and either neighbour may itself be a task minted earlier in this batch
     * rather than one that already existed. `section_id` and `space_id` are
     * deliberately NOT in this list — they name a section and a space, not a
     * task, and this batch protocol mints temp ids for tasks only.
     *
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

        $task = app(TaskService::class)->move(
            $task,
            isset($args['section_id']) ? (int) $args['section_id'] : null,
            $actorId,
            isset($args['space_id']) ? (int) $args['space_id'] : null,
            isset($args['after_id']) ? (int) $args['after_id'] : null,
            isset($args['before_id']) ? (int) $args['before_id'] : null,
            $args['at'] ?? null
        );

        return [
            'task_id' => (int) $task->id,
            'completed' => $task->fresh()?->completed_at !== null,
        ];
    }
}
