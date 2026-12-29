<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * `block.complete` — tick a planned block off, or take the tick back, as the
 * web's `/blocks/{block}/complete` does ({@see TaskTimeBlockService::complete()}).
 *
 * Absolute (`done` is the state, not a toggle), so replay-safe: a second
 * application lands where the first did, and a done block keeps its first
 * `completed_at`. A block gone underneath the queue is the terminal 404
 * {@see MoveTimeBlock} answers, inside the batch envelope.
 */
final class CompleteTimeBlock extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'block_id' => ['required', 'integer'],
            'done' => ['required', 'boolean'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` when `block_id` is not one of this actor's own blocks.
     */
    public function handle(array $args, int $actorId): array
    {
        try {
            $block = app(TaskTimeBlockService::class)->complete($actorId, (int) $args['block_id'], (bool) $args['done']);
        } catch (ModelNotFoundException $e) {
            throw CommandFailed::notFound();
        }

        return [
            'block_id' => (int) $block->id,
            'completed_at' => $block->completed_at?->toIso8601String(),
        ];
    }
}
