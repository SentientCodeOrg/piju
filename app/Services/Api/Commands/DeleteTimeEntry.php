<?php

namespace App\Services\Api\Commands;

use App\Models\TimeEntry;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskTimeService;

/**
 * `time.delete {entry_id}` — the web's `POST /time/{entry}/delete`
 * (`TaskController::deleteTime()`): withdraw a time entry.
 *
 * ⚠️ THE WEB'S ORDER: the entry, then its task through {@see TaskCommand::task()}
 * (`visibleTo()` and `TenantContext::actIn()`), then `TaskTimeService::withdraw()`,
 * which owns the author-or-editor rule. `time_entries` is RLS-protected, so an
 * entry in a workspace this token is not in is not found at all — a 404.
 *
 * ⚠️ REPLAY-SAFE THE WAY {@see DeleteTask} IS: the withdrawal is soft, so a
 * second application finds nothing and 404s rather than withdrawing twice.
 */
final class DeleteTimeEntry extends TaskCommand
{
    public function rules(): array
    {
        return ['entry_id' => ['required', 'integer']];
    }

    public function handle(array $args, int $actorId): array
    {
        $entry = TimeEntry::find((int) $args['entry_id']);

        if ($entry === null) {
            throw CommandFailed::notFound();
        }

        $task = $this->task((int) $entry->task_id, $actorId);
        $time = app(TaskTimeService::class);

        $time->withdraw($entry, $actorId);

        return [
            'entry_id' => (int) $entry->id,
            'task_id' => (int) $task->id,
            'total_minutes' => $time->totalForTask((int) $task->id),
        ];
    }
}
