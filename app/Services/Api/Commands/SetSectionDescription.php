<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.description` — `POST /sections/{section}/description`. An emptied
 * box is no description. Answers the STORED description, '' for none.
 */
final class SetSectionDescription extends TaskCommand
{
    public function rules(): array
    {
        return [
            'section_id' => ['required', 'integer'],
            // `SectionDescriptionRequest`'s own rule.
            'description' => ['nullable', 'string', 'max:' . TaskSpaceService::MAX_SECTION_DESCRIPTION],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);
        $said = trim((string) ($args['description'] ?? ''));

        $saved = app(TaskSpaceService::class)->setSectionDescription($section, $said === '' ? null : $said, $actorId);

        return [
            'section_id' => (int) $saved->id,
            'description' => $saved->description === null ? '' : (string) $saved->description,
        ];
    }
}
