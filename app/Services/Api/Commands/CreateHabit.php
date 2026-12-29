<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.create {client_token, ...the web's form}` — `POST /habits`, queued.
 *
 * ⚠️ MINTS A HABIT, NOT A TASK, so it takes no `temp_id` and the new id comes
 * back as `habit_id` — `section.create`'s shape. Replay-safe through the
 * required `client_token` (`uq_habits_client_token`): a retry answers with the
 * habit the first application made.
 */
final class CreateHabit extends TaskCommand
{
    public function rules(): array
    {
        return HabitService::rules() + ['client_token' => ['required', 'string', 'max:64']];
    }

    public function handle(array $args, int $actorId): array
    {
        $habit = app(HabitService::class)->create($actorId, HabitService::input($args) + ['client_token' => (string) $args['client_token']]);

        return ['habit_id' => (int) $habit->id];
    }
}
