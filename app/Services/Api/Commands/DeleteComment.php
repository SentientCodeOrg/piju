<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskCommentService;

/**
 * `comment.delete` — withdraw what was said.
 *
 * ⚠️ REPLAY-SAFE THE WAY {@see \App\Services\Api\Commands\DeleteNote} AND
 * {@see \App\Services\Api\Commands\DeleteAttachment} ARE, AND NOT BY ORDINARY
 * IDEMPOTENCE. The first application soft-deletes the row; a second can no
 * longer find it through {@see \App\Services\Api\TaskCommand::comment()},
 * which resolves through `Comment::visibleTo()` and so excludes a trashed row
 * the same way `Note::visibleTo()` does — 404 rather than a second delete or a
 * second recorded act.
 *
 * ⚠️ THROUGH THE SERVICE, WHICH IS WHERE THE RIGHT LIVES. The author may
 * withdraw their own; only a space owner may remove somebody else's —
 * {@see TaskCommentService::delete()}'s own rule, narrower than an editor's
 * and never re-checked here.
 *
 * ⚠️ `COLLAPSIBLE` IS `false`, for `UpdateComment`'s reason: `collapse()`
 * decides sameness by `task_id`, this command carries none, and `NaN !== NaN`
 * refuses the fold regardless of the state being absolute.
 *
 * @package App\Services\Api\Commands
 */
final class DeleteComment extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'comment_id' => ['required', 'integer'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $comment = $this->comment((int) $args['comment_id'], $actorId);
        $taskId = (int) $comment->task_id;

        app(TaskCommentService::class)->delete($comment, $actorId);

        return [
            'comment_id' => (int) $comment->id,
            'task_id' => $taskId,
        ];
    }
}
