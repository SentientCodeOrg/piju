<?php

namespace App\Services\Api\Commands;

use App\Models\Attachment;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskAttachmentService;

/**
 * `attachment.delete` — remove a file from a task.
 *
 * ⚠️ RESOLVED THROUGH `Attachment::visibleTo()`, NEVER `find()`. The base
 * class's own `task()`/`space()` helpers do not reach an attachment id, so
 * this handler resolves it by hand — but the rule is the same one they
 * enforce: a row this actor cannot see is a 404 through
 * {@see CommandFailed::notFound()}, not a 403 that would confirm it exists.
 * {@see Attachment::scopeVisibleTo()} is itself scoped through
 * `Task::visibleTo()`, so this already answers "no" for a file on a task in
 * a workspace this token is not in.
 *
 * ⚠️ THE DELETE ITSELF GOES THROUGH `TaskAttachmentService::delete()`, WHICH
 * IS WHERE THE RULE LIVES — `canViewTask()`, then uploader-or-`canEditTask()`
 * — and where the derived previews, the bytes and the live-broadcast touch
 * all happen. A handler that re-checked access or deleted the row itself
 * would be a second opinion free to disagree with the one the web already
 * enforces; see {@see TaskCommand}'s own docblock on why authorisation is
 * never done here.
 *
 * ⚠️ `$this->task()` IS CALLED FOR THE TENANT CONTEXT, NOT JUST THE MODEL.
 * The attachment is already known to be visible; what `task()` adds is
 * `TenantContext::actIn()`, which every write in this API takes from the row
 * it is acting on — see the base class's own note on why writes follow the
 * row rather than the broader read-time membership union.
 *
 * ⚠️ REPLAY-SAFE THE SAME WAY {@see DeleteTask} IS, AND NOT BY ORDINARY
 * IDEMPOTENCE. The first application deletes the row; a second application
 * of the identical command can no longer find it through `visibleTo()`, so
 * it 404s rather than deleting anything twice or re-running the side
 * effects. Nothing is destroyed twice, but the second answer is not the
 * first one repeated — see {@see DeleteTask}'s docblock for why that
 * distinction is spelled out rather than left to read as an ordinary retry.
 *
 * @package App\Services\Api\Commands
 */
final class DeleteAttachment extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'attachment_id' => ['required', 'integer'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $attachment = Attachment::visibleTo($actorId)->find((int) $args['attachment_id']);

        if ($attachment === null) {
            throw CommandFailed::notFound();
        }

        // A note's file asks the note (its `note()` 404s one seen only through
        // the task it was converted from) — and answers `note_id`, not `task_id`.
        if ($attachment->note_id !== null) {
            $note = $this->note((int) $attachment->note_id, $actorId);

            app(TaskAttachmentService::class)->delete($attachment, $actorId, $note);

            return [
                'attachment_id' => (int) $attachment->id,
                'note_id' => (int) $note->id,
            ];
        }

        $task = $this->task((int) $attachment->task_id, $actorId);

        app(TaskAttachmentService::class)->delete($attachment, $actorId, $task);

        return [
            'attachment_id' => (int) $attachment->id,
            'task_id' => (int) $task->id,
        ];
    }
}
