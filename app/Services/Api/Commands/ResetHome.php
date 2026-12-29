<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HomeScreen;

/**
 * `home.reset` — put this reader's front page back to the layout everybody
 * starts with.
 *
 * ⚠️ `{}`, NOT A TOGGLE OR A CONFIRMATION FLAG. There is nothing to say beyond
 * "do it" — the same shape the web's `POST /preferences/home/reset` carries —
 * and it is idempotent by construction: {@see HomeScreen::reset()} deletes two
 * rows, and a `DELETE` of a row that is already gone is a no-op the second
 * time, which is the whole of what replay-safety requires here.
 *
 * ⚠️ NOT A TASK-SHAPED ACCESS MODEL, PERSON-SCOPED LIKE {@see ArrangeHome} AND
 * THE `block.*` COMMANDS. Both tables it clears are Category D — never
 * RLS-protected — so `handle()` below resolves nothing through
 * {@see TaskCommand::task()} or {@see TaskCommand::space()} and moves no
 * tenant; the actor's own id is the only scope this write has or needs.
 *
 * ⚠️ BOTH TABLES, SHARING {@see HomeScreen::reset()} RATHER THAN COPYING IT —
 * see that method's own docblock, moved verbatim out of
 * {@see \App\Http\Controllers\HomeController::resetHome()}, for why clearing
 * one alone is not a reset.
 *
 * @package App\Services\Api\Commands
 */
final class ResetHome extends TaskCommand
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
     */
    public function handle(array $args, int $actorId): array
    {
        HomeScreen::reset($actorId);

        return [];
    }
}
