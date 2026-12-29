<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpacePins;

/**
 * `space.reorder_pins` — the reader's rail in a new order, the command twin of
 * `POST /spaces/pins/reorder` ({@see \App\Http\Controllers\SpaceController::reorderPins()}).
 *
 * ⚠️ THE SERVICE DECIDES EVERYTHING, AS FOR {@see PinSpace}. `reorder()` is
 * scoped by `user_id`, keeps every pin it was not given in its slot, and
 * ignores an id the reader never pinned — so a rail narrowed by the lens
 * names only its own workspace's pins and nothing else moves. It states the
 * whole wanted order, so a replay lands where the first one did.
 *
 * ⚠️ NO `taskRefs()`: every id names a board, never a task a batch minted.
 *
 * @package App\Services\Api\Commands
 */
final class ReorderPins extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_ids' => ['present', 'array'],
            'space_ids.*' => ['integer'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        // Bounded before the service sees it, as the web route bounds it: a
        // rail holds LIMIT rows, and anything past that is ids this reader
        // cannot own — an `in_array` scan each, in a payload they size.
        $ids = array_slice(array_map('intval', (array) $args['space_ids']), 0, TaskSpacePins::LIMIT);

        app(TaskSpacePins::class)->reorder($ids, $actorId);

        return ['reordered' => count($ids)];
    }
}
