<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskNoteService;

/**
 * `note.pin` — put a note at the top of its board, or take it back down.
 *
 * ⚠️ AN ABSOLUTE VALUE, NOT A TOGGLE — `pinned` states the wanted end state,
 * the same shape `space.pin` and `task.follow` already take, so a second
 * application of the same command lands exactly where the first did rather
 * than flipping it back.
 *
 * ⚠️ {@see TaskNoteService::pin()}'S OWN RULE, ROUTED THROUGH IT AND NOTHING
 * ELSE: edit rights on the board, never ownership of the note, and
 * `updated_at` is deliberately left alone — pinning is not an edit to what a
 * note says.
 *
 * @package App\Services\Api\Commands
 */
final class PinNote extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'note_id' => ['required', 'integer'],
            'pinned' => ['required', 'boolean'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` for a note this actor cannot see.
     */
    public function handle(array $args, int $actorId): array
    {
        $note = $this->note((int) $args['note_id'], $actorId);

        $saved = app(TaskNoteService::class)->pin($note, (bool) $args['pinned'], $actorId);

        return [
            'note_id' => (int) $saved->id,
            'space_id' => (int) $saved->space_id,
            'pinned_at' => $saved->pinned_at?->toIso8601String(),
        ];
    }
}
