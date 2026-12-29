<?php

namespace App\Services\Api\Commands;

use App\Contracts\HostClock;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.note {habit_id, day, note}` — `POST /habits/{habit}/note`, queued. The
 * day is always named, so a note written tonight and sent tomorrow lands
 * tonight; a null or blank note clears it. A state, so a replay is harmless.
 */
final class NoteHabit extends TaskCommand
{
    public function rules(): array
    {
        return [
            'habit_id' => ['required', 'integer'],
            'day' => ['required', 'date_format:Y-m-d'],
            'note' => ['present', 'nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @throws CommandFailed `future_day` for a day not yet come; `no_checkin` for a day with no check-in to hold it.
     */
    public function handle(array $args, int $actorId): array
    {
        $habit = $this->habit((int) $args['habit_id'], $actorId);

        if ((string) $args['day'] > app(HostClock::class)->nowFor($actorId)->format('Y-m-d')) {
            throw new CommandFailed(422, 'future_day', __('api.habit_future_day'));
        }

        if (!app(HabitService::class)->setNote($habit, $args['note'], (string) $args['day'])['saved']) {
            throw new CommandFailed(422, 'no_checkin', __('app.habits_note_needs_checkin'));
        }

        return [];
    }
}
