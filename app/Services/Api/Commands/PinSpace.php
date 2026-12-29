<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskSpacePins;

/**
 * `space.pin` — put a board in this reader's rail, or take it back out.
 *
 * ⚠️ THE TENTH COMMAND, AND THE FIRST THAT IS NOT ABOUT A TASK. Every other
 * type in {@see \App\Services\Api\TaskCommandRegistry::COMMANDS} is `task.*`,
 * which was not a rule anybody wrote down — it was the scope of the offline
 * plan's Phase 6, which is capture and triage. This one is here because the
 * sync feed already SENDS `pins` and the phone could therefore read a rail it
 * had no way to change: a filter with no control behind it. The prefix says
 * what the command is about, so a second non-task act tomorrow reads as one
 * more member of a namespace rather than as an exception to `task.`.
 *
 * ⚠️ IT TAKES THE STATE IT WANTS, NEVER A TOGGLE, and that is what makes it
 * idempotent under replay — the requirement {@see TaskCommand}'s docblock puts
 * on every command, and on this one specifically since it is the tenth. A
 * toggle replayed twice ends where it started; `pinned: true` replayed twice is
 * pinned both times. It is also the shape the web already posts — originally
 * `resources/js/app/space-pin.js` sending `{pinned: bool}` to
 * `/spaces/{space}/pin`; round 6 (2026-09-18) deleted that file, and
 * `resources/js/web/chrome/Rail.tsx`'s `unpin()` sends the same shape to the
 * same route today — for the same reason its own route comment gives about
 * two readers pressing the same control at once.
 *
 * ⚠️ AND IT DECLARES NO `taskRefs()`, WHICH IS THE DEFAULT AND IS CORRECT.
 * `space_id` names a board, and a board is never minted by a batch — only
 * {@see CreateTask} mints anything, and only tasks. A temp id substituted into
 * this argument would be a board id taken from a task's name space.
 *
 * ⚠️ THE RAIL'S OWN RULES ARE THE SERVICE'S AND ARE NOT REPEATED HERE. A full
 * rail and a personal board are {@see \App\Services\TaskRuleViolation}s, which
 * {@see \App\Http\Controllers\Api\TaskCommandController} already answers as a
 * 422 `rule_violation` — the same refusal the web gets, in the same words, from
 * the same method. A handler that pre-checked either would be a second opinion
 * free to disagree with the one that actually decides.
 *
 * @package App\Services\Api\Commands
 */
final class PinSpace extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            // ⚠️ `required`, NOT `nullable` WITH A DEFAULT. "Pin" and "unpin"
            // are the whole of what this command says; a missing `pinned` is a
            // client that did not say which, and guessing would be guessing at
            // the one thing the command is for.
            'pinned' => ['required', 'boolean'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        // Resolves through `Space::visibleTo()` — a board this reader cannot
        // see is a 404 here as everywhere else — and moves the active
        // workspace onto the row, as every other handler does.
        $space = $this->space((int) $args['space_id'], $actorId);

        $pins = app(TaskSpacePins::class);
        $pinned = (bool) $args['pinned'];

        if ($pinned) {
            $pins->pin((int) $space->id, $actorId);
        } else {
            $pins->unpin((int) $space->id, $actorId);
        }

        return [
            'space_id' => (int) $space->id,
            // ⚠️ READ BACK RATHER THAN ECHOED. `pin()` returns quietly when the
            // board is already in the rail, and a client that trusted its own
            // payload would learn nothing from a command that did nothing —
            // which is the same reason {@see SetTaskLabels} returns the set
            // that was actually stored.
            'pinned' => $pins->has((int) $space->id, $actorId),
        ];
    }
}
