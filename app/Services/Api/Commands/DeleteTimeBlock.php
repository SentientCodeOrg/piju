<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * `block.delete` — take a planned block off the day, as the web's
 * `/blocks/{block}/delete` does ({@see TaskTimeBlockService::delete()}: hard,
 * no bin).
 *
 * Replay-safe the way {@see MoveTimeBlock} is: a block already gone — deleted
 * by the first application, or never this actor's — is the same terminal 404
 * inside the batch envelope, never an escaping `ModelNotFoundException`.
 */
final class DeleteTimeBlock extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'block_id' => ['required', 'integer'],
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
            app(TaskTimeBlockService::class)->delete($actorId, (int) $args['block_id']);
        } catch (ModelNotFoundException $e) {
            throw CommandFailed::notFound();
        }

        return ['block_id' => (int) $args['block_id']];
    }
}
