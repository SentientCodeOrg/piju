<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.archive {habit_id}` — `POST /habits/{habit}/archive`, queued. A habit
 * already archived is left alone, so a replay neither 404s nor moves
 * `archived_at`. {@see RestoreHabit} is its inverse.
 */
class ArchiveHabit extends TaskCommand
{
    /** The state this command wants. */
    protected const ARCHIVED = true;

    public function rules(): array
    {
        return ['habit_id' => ['required', 'integer']];
    }

    public function handle(array $args, int $actorId): array
    {
        $habit = $this->habit((int) $args['habit_id'], $actorId, true);

        if (($habit->archived_at !== null) !== static::ARCHIVED) {
            static::ARCHIVED ? app(HabitService::class)->archive($habit) : app(HabitService::class)->restore($habit);
        }

        return [];
    }
}
