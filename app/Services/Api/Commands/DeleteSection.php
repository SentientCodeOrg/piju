<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.delete` — `POST /sections/{section}/delete`. Its cards stay on the
 * board, unsectioned (`TaskSpaceService::deleteSection()`). A second
 * application is a 404, `note.delete`'s story.
 */
final class DeleteSection extends TaskCommand
{
    public function rules(): array
    {
        return ['section_id' => ['required', 'integer']];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);

        app(TaskSpaceService::class)->deleteSection($section, $actorId);

        return ['section_id' => (int) $section->id];
    }
}
