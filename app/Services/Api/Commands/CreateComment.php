<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskCommentService;

/**
 * `comment.create` — say something on a task.
 *
 * ⚠️ THE EASIEST COMMAND IN THE VOCABULARY TO MAKE REPLAY-SAFE, AND THE ONLY
 * ONE THAT DEMANDS ITS TOKEN. A thread is append-only: there is no last value
 * for two writers to fight over, no `base` map, and nothing to merge — the
 * whole conflict story that makes `task.update` hard does not arise. What
 * remains is the create's own hazard, a batch retried WHOLE after a reply died
 * in transport, and `comments.client_token` is globally unique precisely so the
 * retry is answered with the comment that already exists. So `client_token` is
 * `required` here rather than `nullable`: the base class only demands one from
 * a command that mints a TASK, and a create with no token has no protection at
 * all — see {@see \App\Services\Api\TaskCommand}'s note that a tenth command
 * which cannot be made idempotent must not be added without its own story.
 *
 * ⚠️ AND `task_id` IS REFERABLE, so a phone can capture a task and say
 * something on it in one batch, before either has reached the server. That is
 * the ordinary case on a train and it costs one line.
 *
 * ⚠️ `attachment_ids` ONLY NAMES FILES ALREADY UPLOADED. Files on a comment
 * are rows that must already exist on the task, and this client cannot upload
 * without signal, by §8's decision — so a client uploads FIRST, online, and
 * only then queues this command naming the real ids it got back. A queued
 * comment naming ids nothing has created yet could not be replayed honestly;
 * one naming real ids can. `TaskCommentService::carry()` still decides: only
 * files on THIS task (so in this tenant) and not already on a comment are
 * tied, anything else is silently left alone. A replay is answered by the
 * token lookup before `carry()` runs, so it ties nothing twice.
 *
 * Rules kept in step by hand with {@see \App\Http\Requests\CommentRequest} —
 * the web's are free to move under an app-store build this API may not.
 *
 * @package App\Services\Api\Commands
 */
final class CreateComment extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'body' => ['required', 'string', 'max:20000'],
            'client_token' => ['required', 'string', 'max:64'],
            'attachment_ids' => ['sometimes', 'array', 'max:' . TaskCommentService::MAX_CARRIED],
            'attachment_ids.*' => ['integer', 'min:1'],
            // A note for the actor alone: the service refuses files with it.
            'personal' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id'];
    }

    /**
     * ⚠️ THROUGH THE SERVICE, WHICH IS WHERE EVERY SIDE EFFECT LIVES: the
     * follow, the `@mention` resolution, the notifications, the activity entry
     * and the websocket touch. A handler that inserted the row itself would
     * post a comment nobody is told about — and `canCommentTask()` is checked
     * in there too, which is the rule this API must not restate.
     *
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $task = $this->task((int) $args['task_id'], $actorId);

        $comment = app(TaskCommentService::class)->create(
            $task,
            (string) $args['body'],
            $actorId,
            (array) ($args['attachment_ids'] ?? []),
            (string) $args['client_token'],
            (bool) ($args['personal'] ?? false)
        );

        return [
            'comment_id' => (int) $comment->id,
            'task_id' => (int) $task->id,
        ];
    }
}
