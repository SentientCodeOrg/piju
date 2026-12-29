<?php

/**
 * Comment Controller
 *
 * Discussion on a task.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Support\Tenancy\TenantContext;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\CommentPinRequest;
use App\Http\Requests\CommentReactionRequest;
use App\Http\Requests\CommentRequest;
use App\Models\Comment;
use App\Services\TaskAccessDenied;
use App\Services\TaskCommentService;
use App\Services\TaskRuleViolation;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class CommentController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param TaskCommentService $comments
     */
    public function __construct(private readonly TaskCommentService $comments)
    {
    }

    /**
     * Post a comment.
     *
     * POST /tasks/items/{task}/comments
     *
     * @param CommentRequest $request
     * @param int $task
     * @return JsonResponse
     */
    public function store(CommentRequest $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        try {
            $comment = $this->comments->create(
                $found,
                (string) $request->validated('body'),
                $this->adminId(),
                (array) $request->validated('attachment_ids', []),
                $request->validated('client_token'),
                (bool) $request->validated('personal', false)
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'comment_id' => (int) $comment->id,
            // Only admins who can actually read the task, through any board it
            // is on; a mention of anyone else stays plain text and notifies
            // nobody.
            // A personal note reaches nobody, so it names nobody.
            'mentioned' => $comment->isPersonal() ? [] : $this->comments->mentionedAdminIds(
                (string) $request->validated('body'),
                $found
            ),
        ]);
    }

    /**
     * Edit a comment. Author only.
     *
     * POST /tasks/comments/{comment}/update
     *
     * @param CommentRequest $request
     * @param int $comment
     * @return JsonResponse
     */
    public function update(CommentRequest $request, int $comment): JsonResponse
    {
        $found = $this->findCommentOr404($comment);

        try {
            $this->comments->edit(
                $found,
                (string) $request->validated('body'),
                $this->adminId(),
                (array) $request->validated('attachment_ids', [])
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * Withdraw a comment. Author, or a space owner.
     *
     * POST /tasks/comments/{comment}/delete
     *
     * @param int $comment
     * @return JsonResponse
     */
    public function destroy(int $comment): JsonResponse
    {
        $found = $this->findCommentOr404($comment);

        try {
            $this->comments->delete($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Hold a comment at the top of its thread, or let it fall back.
     *
     * POST /tasks/comments/{comment}/pin
     *
     * ⚠️ THE WANTED STATE COMES FROM THE CALLER, not from what the row says
     * now. Two people pressing the button at the same moment would otherwise
     * flip past each other and settle on whichever answer landed second; this
     * way both are asking for the same thing and both get it.
     *
     * ⚠️ AND `pinned` IS REQUIRED, which is what CommentPinRequest is for. This
     * read it off a bare Request, where a MISSING field and an explicit `false`
     * were the same answer — so a call that never said which way it meant
     * quietly unpinned whatever was at the top.
     *
     * @param CommentPinRequest $request
     * @param int $comment
     * @return JsonResponse
     */
    public function pin(CommentPinRequest $request, int $comment): JsonResponse
    {
        $found = $this->findCommentOr404($comment);

        try {
            $pinned = $this->comments->pin(
                $found,
                $this->adminId(),
                (bool) $request->validated('pinned')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'pinned' => $pinned->isPinned(),
            'pinned_at' => $pinned->pinned_at?->toIso8601String(),
        ]);
    }

    /**
     * Add or withdraw this reader's reaction to a comment.
     *
     * POST /tasks/comments/{comment}/react
     *
     * @param CommentReactionRequest $request
     * @param int $comment
     * @return JsonResponse
     */
    public function react(CommentReactionRequest $request, int $comment): JsonResponse
    {
        $found = $this->findCommentOr404($comment);

        try {
            $on = $this->comments->react($found, $this->adminId(), (string) $request->validated('emoji'));
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['reacted' => $on]);
    }

    /**
     * A comment on a task the admin may read, or a 404.
     *
     * @param int $commentId
     * @return Comment
     * @throws NotFoundHttpException
     */
    private function findCommentOr404(int $commentId): Comment
    {
        $comment = Comment::visibleTo($this->adminId())->find($commentId);

        if ($comment === null) {
            throw new NotFoundHttpException();
        }

        // The workspace follows the row — the same seam ResolvesTaskAccess
        // gives a task and a space. A pin or a reaction on a comment in another
        // workspace was 42501 without it.
        TenantContext::actIn((int) $comment->tenant_id);

        return $comment;
    }
}
