<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\FocusSettingsRequest;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\FocusTimerPreferences;

/**
 * `focus.preferences` — store how long this reader's focus run and break are,
 * and whether a finished run files a time entry.
 *
 * ⚠️ STATE, NOT A TOGGLE, LIKE {@see ArrangeHome} — all three values, every
 * time, which {@see FocusTimerPreferences::remember()} demands anyway. A
 * replay lands exactly where the first application did.
 *
 * ⚠️ PERSON-SCOPED LIKE `home.*`. `focus_preferences` is keyed by user and
 * never RLS-protected, so `handle()` resolves nothing through
 * {@see TaskCommand::task()} or {@see TaskCommand::space()} and moves no
 * tenant; the actor's own id is the whole scope.
 *
 * ⚠️ `log_time` IS `required` HERE, UNLIKE THE WEB FORM. The web's checkbox
 * posts nothing when it is off, so absent means false there; a command is
 * JSON a client wrote on purpose, and an absent switch that silently turned
 * time-logging off would be a guess about the one value that decides what
 * lands in a timesheet.
 *
 * ⚠️ A `false` FROM `remember()` IS A REFUSAL, NOT A SUCCESS — the same
 * reading {@see \App\Http\Controllers\FocusSettingsController::update()}
 * gives it. The service swallows its own exception, so an `ok` here would
 * tell the phone a save landed that never did.
 *
 * ⚠️ IT ANSWERS `preferences` IN THE SYNC FEED'S OWN SHAPE, READ BACK RATHER
 * THAN ECHOED ({@see FocusTimerPreferences::wire()}; the service clamps).
 * Null there means the save landed and the read-back failed — the next pull
 * carries the truth.
 *
 * @package App\Services\Api\Commands
 */
final class SetFocusPreferences extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return FocusSettingsRequest::fields() + ['log_time' => ['required', 'boolean']];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed `not_saved` when the write did not land.
     */
    public function handle(array $args, int $actorId): array
    {
        $timer = app(FocusTimerPreferences::class);

        if (!$timer->remember($actorId, (int) $args['focus_minutes'], (int) $args['break_minutes'], (bool) $args['log_time'])) {
            throw CommandFailed::notSaved();
        }

        return ['preferences' => $timer->wire($actorId)];
    }
}
