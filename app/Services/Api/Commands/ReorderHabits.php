<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\HabitService;

/**
 * `habit.reorder {habit_ids}` — `POST /habits/reorder`, queued: the whole
 * order, so a replay states it again. {@see HabitService::reorder()} drops any
 * id that is not the actor's own active habit.
 */
final class ReorderHabits extends TaskCommand
{
    public function rules(): array
    {
        return ['habit_ids' => ['required', 'array', 'min:1'], 'habit_ids.*' => ['integer', 'min:1']];
    }

    public function handle(array $args, int $actorId): array
    {
        app(HabitService::class)->reorder($actorId, array_map('intval', $args['habit_ids']));

        return [];
    }
}
