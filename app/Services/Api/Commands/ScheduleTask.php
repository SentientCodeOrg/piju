<?php

namespace App\Services\Api\Commands;

use App\Services\CalendarChip;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskReminder;
use App\Services\TaskService;

/**
 * `task.schedule` — the dates, time and length of a task, kept
 * separate from `task.update` so a caller that only ever touches scheduling
 * (the calendar drag, the agenda resize) does not carry `title`/`description`
 * rules it has no use for.
 *
 * Same two-step conflict dance as {@see UpdateTask} — see that class's
 * docblock for what `base` means and why a conflicting field is dropped
 * rather than failing the whole command. A non-null
 * `reminder_offset_minutes` is refused since R3, and a null one ignored
 * ({@see TaskReminder::legacyOffsetRefused()}); reminders are `task.reminders`.
 *
 * Idempotent under replay for the same reason as `task.update`: a second
 * application with the same `base` either matches the (now updated) row and
 * no-ops, or is caught as a conflict.
 *
 * @package App\Services\Api\Commands
 */
final class ScheduleTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'start_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'due_time' => ['nullable', 'date_format:H:i'],
            'duration_minutes' => ['nullable', 'integer', 'min:5', 'max:1440'],
            // Refused since R3 — reminders are `task.reminders`.
            'reminder_offset_minutes' => [TaskReminder::legacyOffsetRefused()],
            'base' => ['sometimes', 'array'],
            'base.*' => ['nullable'],
        ];
    }

    /**
     * `task_id` is referable: the task being given dates, a time, a length
     * or a reminder may be one this batch created earlier, still identified
     * only by its temp id.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id'];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 409 `conflict` when any field named in `base` has
     *         moved under the caller.
     */
    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);
        $tasks = app(TaskService::class);

        $base = $args['base'] ?? [];
        // A null `reminder_offset_minutes` passed the rule and means nothing.
        $edits = array_diff_key($args, ['task_id' => null, 'base' => null, 'reminder_offset_minutes' => null]);

        $split = $tasks->splitOnBase($task, $edits, $base, $actorId);

        // See UpdateTask::handle() for why a split with some agreed fields
        // still writes those fields even though others conflicted.
        if ($split['conflicts'] === [] || $split['applied'] !== []) {
            $tasks->update($task, $split['apply'], $actorId);
        }

        if ($split['conflicts'] !== []) {
            throw new CommandFailed(409, 'conflict', __('api.command_conflict'), [
                'conflicts' => $split['conflicts'],
                'applied' => $split['applied'],
            ]);
        }

        return [
            'task_id' => (int) $task->id,
            'start_date' => $task->start_date?->format('Y-m-d'),
            'due_date' => $task->due_date?->format('Y-m-d'),
            // ⚠️ `H:i`, THE SAME SHAPE THE FEED SENDS. `due_time` is a `time`
            // column, so reading it raw answers `09:00:00` — and the client
            // writes a command's reply straight back into its local row, so a
            // card the sync feed had drawn as "Friday 09:00" flipped to
            // "09:00:00" the moment the reader edited the time. The commit that
            // fixed the feed did not reach this, its sibling on the write path.
            // {@see CalendarChip::clockTime()} is the product's one answer to
            // "is this a clock time", and it is what the feed now uses too.
            'due_time' => CalendarChip::clockTime($task->due_time),
            'duration_minutes' => $task->duration_minutes,
        ];
    }
}
