<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskCommentService;

/**
 * `comment.update` — rewrite what was said.
 *
 * ⚠️ `COLLAPSIBLE` IS `false`, AND `CreateComment`'s REASON EXTENDS TO IT.
 * Two edits are two commands applied in order, so the later of two really is
 * the whole truth — the rule `task.update` passes by — but `collapse()`
 * decides sameness by `task_id` and this command carries none, so
 * `NaN !== NaN` refuses the fold anyway, exactly as `note.update` is refused.
 *
 * ⚠️ `attachment_ids` ON `CreateComment`'s TERMS — the web's edit box sends
 * them through the same `CommentRequest`, so this does too: uploaded first,
 * online, and only real ids queued. `carry()` ties only files on the task and
 * not already on a comment, so a replayed edit ties nothing twice.
 *
 * ⚠️ NEITHER MINTS NOR NEEDS AN ADOPTION PATH. It names a comment that
 * already has a real id — `comment.create`'s own row, once settled, or one
 * that arrived off the feed — so there is no `-seq` here for `settle()` to
 * reconcile. What it DOES need is {@see \App\Services\Api\TaskCommand::comment()}'s
 * `note.update`-shaped resolution: a 404 for an invisible row, never a 403
 * that would confirm the row exists.
 *
 * ⚠️ THROUGH THE SERVICE, WHICH IS WHERE THE AUTHOR CHECK LIVES.
 * {@see TaskCommentService::edit()} refuses anybody but the comment's own
 * author — an editor may delete somebody else's line but never rewrite it —
 * and stamps `edited_at`, which is the field the desktop's thread reads back
 * once the feed carries this command's own write, not a guess drawn from the
 * device's own clock.
 *
 * @package App\Services\Api\Commands
 */
final class UpdateComment extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'comment_id' => ['required', 'integer'],
            'body' => ['required', 'string', 'max:20000'],
            'attachment_ids' => ['sometimes', 'array', 'max:' . TaskCommentService::MAX_CARRIED],
            'attachment_ids.*' => ['integer', 'min:1'],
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

        $edited = app(TaskCommentService::class)->edit($comment, (string) $args['body'], $actorId, (array) ($args['attachment_ids'] ?? []));

        return [
            'comment_id' => (int) $edited->id,
            'task_id' => (int) $edited->task_id,
            'edited_at' => $edited->edited_at?->toIso8601String(),
        ];
    }
}
