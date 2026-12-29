<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.done` — `POST /sections/{section}/update` with `{is_done_section}`
 * alone, the Sections settings' "done" tick. Like a rename it names one key, so
 * `updateSection()` leaves the name untouched.
 */
final class SetSectionDone extends TaskCommand
{
    public function rules(): array
    {
        return [
            'section_id' => ['required', 'integer'],
            'is_done_section' => ['required', 'boolean'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);

        app(TaskSpaceService::class)->updateSection($section, ['is_done_section' => (bool) $args['is_done_section']], $actorId);

        return ['section_id' => (int) $section->id, 'is_done_section' => (bool) $section->is_done_section];
    }
}
