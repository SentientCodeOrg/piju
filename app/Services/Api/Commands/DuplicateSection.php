<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\SectionDuplicator;

/**
 * `section.duplicate` — `POST /sections/{section}/duplicate`, the same answers
 * read the same way (`SpaceSettingsController::duplicateSection()`): a named
 * new board beats a picked one, a picked one is resolved through
 * `visibleTo()`, and no pick is the section's own board.
 *
 * ⚠️ TOKENED: a batch resent after a 5xx drops the idempotency record, so
 * the duplicator answers a repeated `client_token` with the copy that landed
 * rather than copying twice (see its own docblock).
 */
final class DuplicateSection extends TaskCommand
{
    public function rules(): array
    {
        $rules = [
            'section_id' => ['required', 'integer'],
            // `DuplicateSectionRequest`'s own rules.
            'name' => ['required', 'string', 'max:120'],
            'target_space_id' => ['nullable', 'integer'],
            'new_space_name' => ['nullable', 'string', 'max:160'],
            'copy_tasks' => ['nullable', 'boolean'],
            'details' => ['nullable', 'array'],
            'shift_to' => ['nullable', 'date_format:Y-m-d'],
            'client_token' => ['nullable', 'string', 'max:64'],
        ];

        foreach (SectionDuplicator::DETAILS as $detail) {
            $rules['details.' . $detail] = ['nullable', 'boolean'];
        }

        return $rules;
    }

    public function handle(array $args, int $actorId): array
    {
        $newSpace = trim((string) ($args['new_space_name'] ?? ''));
        // The target first: resolving it moves the workspace, and the section's
        // own must be the one standing when the copy is written.
        $target = $newSpace === '' && isset($args['target_space_id'])
            ? $this->space((int) $args['target_space_id'], $actorId)
            : null;
        $section = $this->section((int) $args['section_id'], $actorId);
        $answers = [
            (string) $args['name'],
            (bool) ($args['copy_tasks'] ?? true),
            (array) ($args['details'] ?? []),
            $args['shift_to'] ?? null,
            $actorId,
            ($args['client_token'] ?? '') === '' ? null : (string) $args['client_token'],
        ];
        $duplicator = app(SectionDuplicator::class);

        $copy = $newSpace !== ''
            ? $duplicator->duplicateIntoNewSpace($section, $newSpace, ...$answers)
            : $duplicator->duplicate($section, $target ?? $this->space((int) $section->space_id, $actorId), ...$answers);

        return ['section_id' => (int) $copy->id, 'space_id' => (int) $copy->space_id];
    }
}
