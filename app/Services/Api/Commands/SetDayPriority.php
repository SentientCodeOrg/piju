<?php

namespace App\Services\Api\Commands;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskDayCloseService;

/**
 * `day.priority {day, title|null, task_id|null}` — the reader's top priority
 * for the day the DEVICE names (dev-docs/2026-10-19-home-week-and-day-focus.md).
 *
 * ⚠️ PERSON-SCOPED LIKE `focus.*` AND A WHOLE STATE: all three keys are
 * `present`, a null title deletes the day's row link included, and a replay
 * lands on the day it names, never on today (`habit.checkin`'s rule).
 *
 * ⚠️ THE CEILING IS TODAY + 2 IN THE READER'S ZONE, not +1: zones span 26
 * hours, so for about two hours a device's day is the account's + 2, and a
 * refusal would dead-letter a sentence the reader just saw saved.
 *
 * ⚠️ AN UNSEEN `task_id` STORES THE SENTENCE UNLINKED. A replay must not lose
 * words over a link the reader can no longer see. No `actIn()`: nothing
 * tenant-scoped is written, and devices send the verb for a synced task only,
 * so {@see taskRefs()} stays empty.
 *
 * @package App\Services\Api\Commands
 */
final class SetDayPriority extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'day' => ['required', 'date_format:Y-m-d'],
            'title' => ['present', 'nullable', 'string'],
            'task_id' => ['present', 'nullable', 'integer'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed `future_day` for a day later than the reader's today + 2.
     */
    public function handle(array $args, int $actorId): array
    {
        $ceiling = app(HostClock::class)->nowFor($actorId)->addDays(2)->format('Y-m-d');

        if ((string) $args['day'] > $ceiling) {
            throw new CommandFailed(422, 'future_day', __('api.command_invalid_args'));
        }

        $taskId = $args['task_id'] === null ? null : (int) $args['task_id'];

        if ($taskId !== null && !Task::visibleTo($actorId)->whereKey($taskId)->exists()) {
            $taskId = null;
        }

        app(TaskDayCloseService::class)->putPriority(
            $actorId,
            (string) $args['day'],
            $args['title'] === null ? null : (string) $args['title'],
            $taskId
        );

        return [];
    }
}
