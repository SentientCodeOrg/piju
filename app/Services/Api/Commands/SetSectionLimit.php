<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpaceService;

/**
 * `section.limit` — `POST /sections/{section}/limit`. Answers the STORED limit,
 * as the route does: the service clamps.
 */
final class SetSectionLimit extends TaskCommand
{
    public function rules(): array
    {
        return [
            'section_id' => ['required', 'integer'],
            // `SectionLimitRequest`'s own rule.
            'limit' => ['nullable', 'integer', 'between:1,' . TaskSpaceService::MAX_WIP_LIMIT],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $section = $this->section((int) $args['section_id'], $actorId);
        $limit = $args['limit'] ?? null;

        $saved = app(TaskSpaceService::class)->setSectionLimit($section, $limit === null ? null : (int) $limit, $actorId);

        return ['section_id' => (int) $saved->id, 'limit' => $saved->wip_limit === null ? null : (int) $saved->wip_limit];
    }
}
