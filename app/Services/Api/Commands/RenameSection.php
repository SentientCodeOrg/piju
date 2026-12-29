<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.rename` — `POST /sections/{section}/update` with `{name}`, the
 * heading's and the column's rename. The name alone: `updateSection()` fills
 * only the keys it is handed, so a rename never touches the done flag.
 */
final class RenameSection extends TaskCommand
{
    public function rules(): array
    {
        return [
            'section_id' => ['required', 'integer'],
            'name' => ['required', 'string', 'max:120'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);

        app(TaskSpaceService::class)->updateSection($section, ['name' => (string) $args['name']], $actorId);

        return ['section_id' => (int) $section->id];
    }
}
