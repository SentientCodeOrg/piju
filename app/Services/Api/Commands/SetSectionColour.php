<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\SpaceColours;
use App\Services\TaskSpaceService;
use Illuminate\Validation\Rule;

/**
 * `section.colour` — `POST /sections/{section}/colour`. Null (or '') is no
 * colour; anything off the palette is refused here and stored as none by the
 * service. Answers the STORED colour, '' for none, as the route does.
 */
final class SetSectionColour extends TaskCommand
{
    public function rules(): array
    {
        return [
            'section_id' => ['required', 'integer'],
            // `SectionColourRequest`'s own rule.
            'color' => ['nullable', 'string', Rule::in(array_merge([''], array_values(SpaceColours::CHOICES)))],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);
        $said = trim((string) ($args['color'] ?? ''));

        $saved = app(TaskSpaceService::class)->setSectionColour($section, $said === '' ? null : $said, $actorId);

        return ['section_id' => (int) $saved->id, 'color' => $saved->color === null ? '' : (string) $saved->color];
    }
}
