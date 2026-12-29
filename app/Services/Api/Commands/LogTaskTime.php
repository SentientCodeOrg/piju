<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\TimeEntryRequest;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskTimeService;

/**
 * `task.log_time` — file the minutes a focus run spent on a task, as the
 * web's `POST /items/{task}/time` does.
 *
 * ⚠️ `client_token` IS REQUIRED, and it is the whole replay story.
 * `time_entries.client_token` is globally unique, and
 * {@see TaskTimeService::log()} answers a retry with the entry that token
 * already filed — withdrawn or not — so a resend after a lost answer, or a
 * run filed from two code paths, is one entry. The phone mints the token when
 * the run starts (dev-docs/2026-09-23-mobile-focus.md, D10).
 *
 * ⚠️ WRITES FOLLOW THE ROW: {@see TaskCommand::task()} moves the tenant onto
 * the task's workspace, so the entry lands there whatever `X-Tenant-Id` said.
 * Access is the service's — commenter on the task — and its
 * `TaskAccessDenied`/`TaskRuleViolation` are already mapped by the
 * controller. Always the actor's own minutes: this transport never files for
 * somebody else.
 *
 * @package App\Services\Api\Commands
 */
final class LogTaskTime extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        // The web's own bounds, with the token made required (see above).
        return ['task_id' => ['required', 'integer'], 'client_token' => ['required', 'string', 'max:64']]
            + TimeEntryRequest::fields();
    }

    /**
     * `task_id` is referable: a run can be on a task captured offline.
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
     * @throws CommandFailed 409 `duplicate_token` when the token already filed
     *         an entry on another task.
     */
    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);
        $time = app(TaskTimeService::class);

        $entry = $time->log(
            $task,
            $actorId,
            (int) $args['minutes'],
            (string) $args['entry_date'],
            $args['note'] ?? null,
            $actorId,
            null,
            null,
            (string) $args['client_token']
        );

        // ⚠️ A TOKEN ANSWERS WITH WHATEVER IT FILED, ON ANY TASK. The same
        // token naming a different task is not a retry of this attempt, so it
        // is refused rather than reported as this task's entry.
        if ((int) $entry->task_id !== (int) $task->id) {
            throw new CommandFailed(409, 'duplicate_token', __('api.command_duplicate_token'));
        }

        return ['entry_id' => (int) $entry->id, 'total_minutes' => $time->totalForTask((int) $task->id)];
    }
}
