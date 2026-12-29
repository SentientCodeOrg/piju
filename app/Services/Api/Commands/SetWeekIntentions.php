<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskWeekCloseService;
use InvalidArgumentException;

/**
 * `week.intentions {monday, titles}` — a week's whole list of intentions, for
 * the devices' offline "What this week is for" editor
 * (dev-docs/2026-10-19-home-week-and-day-focus.md).
 *
 * ⚠️ THE WEB'S OWN WRITE, {@see TaskWeekCloseService::putIntentions()}: the
 * same normalising, the same reach check and the same lock. Person-scoped like
 * `focus.*` and a whole state, so a replay lands where the first one did.
 *
 * ⚠️ THE CEILING COUNTS FROM THE ACCOUNT'S TODAY + 2, as `day.priority`'s does
 * ({@see SetDayPriority}): a device east of the account's zone is on its Monday
 * while the account is still on Saturday, and its "next week" must not dead-letter.
 *
 * @package App\Services\Api\Commands
 */
final class SetWeekIntentions extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'monday' => ['required', 'date_format:Y-m-d'],
            'titles' => ['present', 'array'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed `invalid` for a day that is not a Monday or a week out of reach.
     */
    public function handle(array $args, int $actorId): array
    {
        try {
            app(TaskWeekCloseService::class)->putIntentions($actorId, (string) $args['monday'], array_values($args['titles']), 2);
        } catch (InvalidArgumentException $e) {
            throw new CommandFailed(422, 'invalid', $e->getMessage());
        }

        return [];
    }
}
