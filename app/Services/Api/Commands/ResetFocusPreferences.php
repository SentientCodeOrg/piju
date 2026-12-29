<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\FocusTimerPreferences;

/**
 * `focus.reset` — put this reader's focus timer back on the defaults.
 *
 * ⚠️ `{}`, AND IDEMPOTENT BY CONSTRUCTION, {@see ResetHome}'s story:
 * {@see FocusTimerPreferences::forget()} deletes one row, and deleting a row
 * that is already gone is a no-op the second time.
 *
 * ⚠️ PERSON-SCOPED LIKE {@see SetFocusPreferences}, and a `false` from
 * `forget()` is refused for that class's reason. Its answer is that class's too.
 *
 * @package App\Services\Api\Commands
 */
final class ResetFocusPreferences extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed `not_saved` when the delete did not land.
     */
    public function handle(array $args, int $actorId): array
    {
        $timer = app(FocusTimerPreferences::class);

        if (!$timer->forget($actorId)) {
            throw CommandFailed::notSaved();
        }

        return ['preferences' => $timer->wire($actorId)];
    }
}
