<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.update {habit_id, ...changed fields}` — `POST /habits/{habit}`,
 * queued. Only the fields sent change ({@see HabitService::input()}), each to
 * the value it names, so a replay lands where the first application did. The
 * title too is optional here: a queued colour change must not put back a title
 * renamed on the web since.
 */
final class UpdateHabit extends TaskCommand
{
    public function rules(): array
    {
        return ['habit_id' => ['required', 'integer'], 'title' => ['sometimes', 'string', 'max:200']] + HabitService::rules();
    }

    public function handle(array $args, int $actorId): array
    {
        app(HabitService::class)->update($this->habit((int) $args['habit_id'], $actorId), HabitService::input($args));

        return [];
    }
}
