<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Task;
use App\Services\TaskAccessDenied;
use App\Services\TaskAttachmentService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Attach a file to a task from the offline outbox's own upload — `POST
 * /api/v1/tasks/{task}/attachments`. The counterpart to
 * {@see \App\Http\Controllers\AttachmentController}, which is the web
 * equivalent this endpoint reuses rather than reimplements — the same
 * {@see TaskAttachmentService::store()} call, the same 404-not-403 rule for a
 * task the caller cannot see, and the same two exception types caught.
 *
 * ⚠️ NOT A COMMAND. `TaskCommandController` deliberately has no room for
 * this: the batch envelope is JSON, and a binary upload cannot ride inside
 * one without base64 — which would turn a 25 MB photo into roughly 33 MB of
 * text sitting in a single `commands[].args` value, well past
 * `TaskCommandController::MAX_COMMANDS`' assumption that a batch is cheap to
 * hold in memory and to retry whole. A dedicated endpoint with its own
 * multipart body is the honest shape for a photo, not a workaround.
 *
 * @package App\Http\Controllers\Api
 */
class TaskAttachmentController extends Controller
{
    /**
     * @param TaskAttachmentService $attachments
     */
    public function __construct(private readonly TaskAttachmentService $attachments)
    {
    }

    /**
     * Validate and store one file on a task.
     *
     * ⚠️ `Task::visibleTo()`, NEVER `Task::find()`. A task the caller cannot
     * see must answer 404, never 403 — a 403 would confirm the row exists,
     * exactly the disclosure a private space exists to prevent. See
     * `TaskCommand`'s own docblock for the same rule applied to a command's
     * task id.
     *
     * ⚠️ ONLY THE SAME TWO EXCEPTION TYPES {@see AttachmentController::store()}
     * CATCHES. `TaskAccessDenied` covers both authorisation failures the
     * service can raise — an actor with no role at all on the task's space
     * (which `Task::visibleTo()` above should already have ruled out, and is
     * handled here defensively the same way) and one with a role too weak to
     * comment. `RuntimeException` covers every considered refusal of the file
     * itself: too large, a blocked extension, storage unwritable, no free
     * name. Anything else is a bug or an infrastructure failure, not a
     * refusal, and is left to become an ordinary 500 — the same rule
     * `TaskCommandController`'s class docblock states about its own four
     * caught types.
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function store(Request $request, int $task): JsonResponse
    {
        $found = Task::visibleTo((int) Auth::id())->find($task);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // Writes follow the row: the file and its timeline entry belong to
        // the task's workspace, not whichever one the device is acting in.
        TenantContext::actIn((int) $found->tenant_id);

        // Laravel's own `file` rule already requires a successfully uploaded
        // file — `UploadedFile::isValid()` underneath — so there is nothing
        // left for the controller to check by hand. Size and extension stay
        // TaskAttachmentService::validateBasics()'s job; duplicating either
        // rule here would be a second place for the two limits to drift apart.
        $validated = $request->validate([
            'file' => ['required', 'file'],
        ], [
            'file.required' => __('api.attachment_missing'),
            'file.file' => __('api.attachment_missing'),
        ]);

        $actorId = (int) Auth::id();

        try {
            $attachment = $this->attachments->store($found, $validated['file'], $actorId);
        } catch (TaskAccessDenied $e) {
            if (!$e->hadAnyRole) {
                // Never 403 here either: it would confirm the space exists.
                throw new NotFoundHttpException();
            }

            return response()->json(['success' => false, 'error' => $e->getMessage()], 403);
        } catch (RuntimeException $e) {
            // The service's own message is not always translated — its size
            // and extension refusals are plain English sprintf() text, see
            // TaskAttachmentService::validateBasics() — so it is never echoed
            // back here. One generic, translated sentence covers every
            // refusal this catch can see.
            return response()->json(['success' => false, 'error' => __('api.attachment_refused')], 422);
        }

        return response()->json([
            'success' => true,
            'attachment' => $this->present($attachment),
        ]);
    }

    /**
     * Validate and store one file in a note — `POST /api/v1/notes/{note}/attachments`.
     * {@see store()}'s rules (404 for a note the caller cannot see, the same
     * two caught types and the same envelope), the note's board deciding.
     *
     * @param Request $request
     * @param int $note
     * @return JsonResponse
     */
    public function storeOnNote(Request $request, int $note): JsonResponse
    {
        $actorId = (int) Auth::id();
        $found = Note::visibleTo($actorId)->find($note);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // Writes follow the row.
        TenantContext::actIn((int) $found->tenant_id);

        $validated = $request->validate([
            'file' => ['required', 'file'],
        ], [
            'file.required' => __('api.attachment_missing'),
            'file.file' => __('api.attachment_missing'),
        ]);

        try {
            $attachment = $this->attachments->storeOnNote($found, $validated['file'], $actorId);
        } catch (TaskAccessDenied $e) {
            if (!$e->hadAnyRole) {
                throw new NotFoundHttpException();
            }

            return response()->json(['success' => false, 'error' => $e->getMessage()], 403);
        } catch (RuntimeException $e) {
            return response()->json(['success' => false, 'error' => __('api.attachment_refused')], 422);
        }

        return response()->json([
            'success' => true,
            'attachment' => $this->present($attachment),
        ]);
    }

    /**
     * Fetch an attachment's bytes.
     *
     * GET /api/v1/attachments/{attachment}
     *
     * ⚠️ THE SAME 404 RULE AS {@see \App\Http\Controllers\AttachmentController::download()},
     * and now literally the same code: {@see TaskAttachmentService::readableBy()}
     * resolves through `Attachment::visibleTo()`, never `Attachment::find()`,
     * and answers null both for a row the caller may not see and for one whose
     * stored file is gone. Either way this is a 404 and never a 403 — the
     * file's existence is itself the disclosure, the rule this class's docblock
     * states for a task id and {@see store()} applies above.
     *
     * ⚠️ NOT `idempotent`, AND GATED ON `DeviceTokens::READ` RATHER THAN
     * `WRITE` — see routes/api.php's own comments on the upload route's
     * middleware trio and on the push registry's ability, and the same
     * argument applies here: bytes of a file on a task this token can already
     * read — {@see store()}'s own response hands back `filename` and
     * `original_name` for this row — are strictly less than the sync feed
     * already discloses.
     *
     * @param int $attachment
     * @return BinaryFileResponse
     * @throws NotFoundHttpException
     */
    public function download(int $attachment): BinaryFileResponse
    {
        $found = $this->attachments->readableBy($attachment, (int) Auth::id());

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        return response()->download($this->attachments->absolutePath($found), (string) $found->original_name)->setPrivate();
    }

    /**
     * The attachment fields a client is told about.
     *
     * ⚠️ NO `storage_path`. It is an internal detail — the path relative to
     * the `local` disk that {@see TaskAttachmentService::absolutePath()}
     * resolves — and the download route is how a client fetches bytes, not
     * this response.
     *
     * @param Attachment $attachment
     * @return array<string, mixed>
     */
    private function present(Attachment $attachment): array
    {
        return [
            'id' => (int) $attachment->id,
            'filename' => $attachment->filename,
            'original_name' => $attachment->original_name,
            'mime_type' => $attachment->mime_type,
            'size_bytes' => (int) $attachment->size_bytes,
            'created_at' => $attachment->created_at,
        ];
    }
}
