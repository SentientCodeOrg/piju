<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\CommentReactionRequest;
use App\Services\Api\TaskCommand;
use App\Services\TaskCommentService;

/**
 * `comment.react {comment_id, emoji, on}` — add or withdraw the actor's own
 * reaction.
 *
 * ⚠️ A STATE, NOT A TOGGLE, like {@see PinSpace}. The web's button toggles;
 * a toggle replayed after a lost answer would undo itself.
 */
final class ReactToComment extends TaskCommand
{
    public function rules(): array
    {
        return [
            'comment_id' => ['required', 'integer'],
            // The web's own shape rule, not a copy of it.
            'emoji' => (new CommentReactionRequest())->rules()['emoji'],
            'on' => ['required', 'boolean'],
        ];
    }

    public function handle(array $args, int $actorId): array
    {
        $comment = $this->comment((int) $args['comment_id'], $actorId);

        $on = app(TaskCommentService::class)->react($comment, $actorId, (string) $args['emoji'], (bool) $args['on']);

        return [
            'comment_id' => (int) $comment->id,
            'task_id' => (int) $comment->task_id,
            'emoji' => (string) $args['emoji'],
            'on' => $on,
        ];
    }
}
