<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.create` — `POST /spaces/{space}/sections`
 * (`SpaceSettingsController::createSection()`), queued.
 *
 * ⚠️ MINTS A SECTION, NOT A TASK, so it takes no `temp_id` and the new id comes
 * back as `section_id` — `note.create`'s shape. Replay-safe through
 * `client_token`, which `TaskSpaceService::createSection()` already answers a
 * retry out of (`uniq_task_sections_client_token`).
 */
final class CreateSection extends TaskCommand
{
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            // `SectionRequest`'s own rules.
            'name' => ['required', 'string', 'max:120'],
            'is_done_section' => ['nullable', 'boolean'],
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $space = $this->space((int) $args['space_id'], $actorId);

        $section = app(TaskSpaceService::class)->createSection(
            $space,
            (string) $args['name'],
            $actorId,
            (bool) ($args['is_done_section'] ?? false),
            $args['client_token'] ?? null
        );

        return ['section_id' => (int) $section->id, 'space_id' => (int) $section->space_id];
    }
}
