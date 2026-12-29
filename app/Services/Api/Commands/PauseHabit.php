<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.pause {habit_id, paused_until}` — `POST /habits/{habit}/pause`,
 * queued: paused until a day, or resumed with null. A state.
 */
final class PauseHabit extends TaskCommand
{
    public function rules(): array
    {
        return ['habit_id' => ['required', 'integer'], 'paused_until' => ['present', 'nullable', 'date_format:Y-m-d']];
    }

    public function handle(array $args, int $actorId): array
    {
        app(HabitService::class)->setPause($this->habit((int) $args['habit_id'], $actorId), $args['paused_until']);

        return [];
    }
}
