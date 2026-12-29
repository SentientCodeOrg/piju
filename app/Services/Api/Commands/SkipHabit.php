<?php

namespace App\Services\Api\Commands;

use App\Contracts\HostClock;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.skip {habit_id, day}` — `POST /habits/{habit}/skip`, queued with the
 * day named, so a skip made tonight and sent tomorrow skips tonight. A state:
 * a replay finds the day already skipped, and a kept day is never skipped.
 * Undone by `habit.checkin` with amount 0.
 */
final class SkipHabit extends TaskCommand
{
    public function rules(): array
    {
        return ['habit_id' => ['required', 'integer'], 'day' => ['required', 'date_format:Y-m-d']];
    }

    /**
     * @throws CommandFailed `future_day` for a day not yet come.
     */
    public function handle(array $args, int $actorId): array
    {
        $habit = $this->habit((int) $args['habit_id'], $actorId);

        if ((string) $args['day'] > app(HostClock::class)->nowFor($actorId)->format('Y-m-d')) {
            throw new CommandFailed(422, 'future_day', __('api.habit_future_day'));
        }

        app(HabitService::class)->skip($habit, (string) $args['day']);

        return [];
    }
}
