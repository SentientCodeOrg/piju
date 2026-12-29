<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.checkin {habit_id, day, amount}` — the amount a named day holds, for
 * the phone's Habits tab (D14/D15, dev-docs/2026-09-23-mobile-web-parity.md).
 *
 * ⚠️ PERSON-SCOPED LIKE `focus.*`. The habit tables are Category C, keyed by
 * user and never RLS-protected, so nothing here resolves through `task()` or
 * moves a tenant: {@see HabitService::findOwned()} with the actor's own id is
 * the whole gate, and somebody else's habit is `not_found`.
 *
 * ⚠️ A STATE, NOT A TAP — {@see HabitService::setDay()}. A replay lands where
 * the first application did, on the day it names. A future day is refused.
 *
 * @package App\Services\Api\Commands
 */
final class CheckInHabit extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'habit_id' => ['required', 'integer'],
            'day' => ['required', 'date_format:Y-m-d'],
            'amount' => ['required', 'integer', 'min:0', 'max:1000000'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed `not_found` for a habit that is not the actor's; `future_day` for a day not yet come.
     */
    public function handle(array $args, int $actorId): array
    {
        $habits = app(HabitService::class);
        $habit = $habits->findOwned($actorId, (int) $args['habit_id']);

        if ($habit === null) {
            throw CommandFailed::notFound();
        }

        if (!$habits->setDay($habit, (string) $args['day'], (int) $args['amount'])) {
            throw new CommandFailed(422, 'future_day', __('api.habit_future_day'));
        }

        return [];
    }
}
