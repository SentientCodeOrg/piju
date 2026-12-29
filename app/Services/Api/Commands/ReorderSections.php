<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.reorder` — `POST /spaces/{space}/sections/reorder`. The whole
 * order, so a replay lands where the first one did; ids not on this board are
 * ignored by the service, never moved.
 */
final class ReorderSections extends TaskCommand
{
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            // `ReorderSectionsRequest`'s own rules.
            'section_ids' => ['required', 'array'],
            'section_ids.*' => ['integer'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $space = $this->space((int) $args['space_id'], $actorId);

        app(TaskSpaceService::class)->reorderSections($space, array_map('intval', (array) $args['section_ids']), $actorId);

        return ['space_id' => (int) $space->id];
    }
}
