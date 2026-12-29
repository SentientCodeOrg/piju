<?php

namespace App\Services\Api;

use App\Models\Comment;
use App\Models\Habit;
use App\Models\Note;
use App\Models\SavedView;
use App\Models\Section;
use App\Models\Space;
use App\Models\Task;
use App\Services\HabitService;
use App\Http\Middleware\RecordAppClient;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Log;

/**
 * One command out of a batch — `task.create`, `task.complete`, and so on —
 * and the base every handler in `App\Services\Api\Commands` extends.
 *
 * ⚠️ EVERY COMMAND MUST BE IDEMPOTENT UNDER REPLAY. Not an observation about
 * the nine handlers as written — a requirement on the tenth. The offline
 * outbox replays writes that may already have landed, and the batch this
 * command belongs to is not transactional (see
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()}), so a
 * batch that fails halfway is retried WHOLE by the client and every command
 * before the failure runs a second time. This is why creates carry a
 * globally unique `client_token` rather than trusting the caller to send the
 * batch once, and why complete/reopen/assign/labels/update/schedule/move/delete
 * are all either last-write-wins or already-in-that-state on a second
 * application. A future command that cannot be made idempotent one of those
 * two ways cannot be added to {@see TaskCommandRegistry::COMMANDS} without a
 * different replay story than this file gives it for free.
 *
 * ⚠️ AUTHORISATION IS NOT DONE HERE AND MUST NOT BE. It lives inside the
 * `TaskService` methods a handler calls — `assertCanEdit()`,
 * `assertCanEditTask()`, `assertCanCompleteThis()` — the same ones the web
 * controller calls, thrown as `TaskAccessDenied` and mapped to a status by
 * the controller, not by the handler. A handler that reimplements one of
 * those checks would drift from the web the moment either side changes; a
 * handler that adds a check on top of them is asking the same question
 * twice, and the two answers can disagree. What {@see task()} and
 * {@see space()} below DO do is resolve an id through `visibleTo()`, which is
 * the web's own rule that an invisible row is a 404 rather than a 403 —
 * never `Task::find()` or `Space::find()`.
 *
 * @package App\Services\Api
 */
abstract class TaskCommand
{
    /**
     * Validation rules for this command's `args`.
     *
     * @return array<string, mixed>
     */
    abstract public function rules(): array;

    /**
     * @param array<string, mixed> $args    validated args
     * @param int                  $actorId the authenticated caller
     * @return array<string, mixed> the command's `data` payload in the response
     */
    abstract public function handle(array $args, int $actorId): array;

    /**
     * The arg keys of this command that name a TASK, and may therefore carry
     * a temp id minted by an earlier command in the same batch.
     *
     * ⚠️ THE DEFAULT IS NONE, AND OPTING IN IS PER-FIELD ON PURPOSE. A batch
     * resolver that substituted temp ids anywhere in `args` would corrupt
     * free text the moment a reader created a task whose title happened to
     * match a name the client had minted. `title` is something a person
     * typed; `task_id` is a reference; only the handler knows which of its
     * own arguments is which, so only the handler says. A new command that
     * forgets to declare its reference fields is not broken — it simply
     * cannot be pointed at an unsaved task, which fails closed.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return [];
    }

    /**
     * Whether this command can bring a NEW task into being — and so whether
     * it may carry a `temp_id` for later commands in the batch to name.
     *
     * ⚠️ THE DEFAULT IS NO, AND THE GATE THAT DEPENDS ON IT IS THE
     * `client_token` REQUIREMENT. That requirement exists so a named command
     * is stable under replay, and `client_token` is how a create declares it
     * is: the global unique index on `tasks.client_token` makes the retry
     * answer with the original row. Only {@see Commands\CreateTask} reads that
     * argument at all — the other eight strip it in `rules()` and never see
     * it. So without this method the envelope was demanding a token from
     * eight commands that discard it, satisfying a replay guarantee that
     * nothing was providing, and a tenth minting command written tomorrow
     * would have passed the same check while getting none of the protection
     * it describes.
     *
     * @return bool
     */
    public function mintsTask(): bool
    {
        return false;
    }

    /**
     * A task the caller can actually see, resolved the way the web resolves it.
     *
     * @param int $id
     * @param int $actorId
     * @return Task
     */
    protected function task(int $id, int $actorId): Task
    {
        $task = Task::visibleTo($actorId)->find($id);

        if ($task === null) {
            throw CommandFailed::notFound();
        }

        // ⚠️ THE WORKSPACE FOLLOWS THE ROW, exactly as it does in
        // ResolvesTaskAccess — these two methods are this API's equivalent of
        // that trait's two seams, and a batch of commands can name tasks in
        // more than one workspace. Set per command rather than per batch:
        // reads span every membership, so all of them are visible, but each
        // write and every child row it produces takes its `tenant_id` from the
        // active tenant, and one setting for a mixed batch would file the
        // second workspace's work under the first.
        TenantContext::actIn((int) $task->tenant_id);

        return $task;
    }

    /**
     * A note the caller can actually see, with the workspace moved onto it.
     *
     * ⚠️ A THIRD HELPER HERE RATHER THAN A HAND-WRITTEN RESOLUTION IN EACH
     * HANDLER, WHICH IS WHERE {@see Commands\DeleteAttachment} LEFT THE
     * PRECEDENT. That one resolves its own row because it is the only command
     * that ever names an attachment; `note.update` and `note.delete` both name
     * a note, and two hand-written resolutions of one row are two places for
     * the 404-never-403 rule to drift.
     *
     * ⚠️ AND A NOTE HAS NO ACCESS MODEL OF ITS OWN. {@see Note::scopeVisibleTo()}
     * IS `Space::visibleTo` on the note's board, which is why the tenant is
     * taken from that board through {@see space()} rather than from a column
     * this method reads itself — the workspace follows the row, and a note's
     * row is its board.
     *
     * ⚠️ SO THE FIRST LINE BELOW IS DEFENCE IN DEPTH AND NOT THE GUARD, WHICH
     * IS WORTH SAYING OUT LOUD: because a note is visible exactly when its
     * board is, `Note::find()` here would reach the same 404 one line later,
     * out of `space()`. It is written `visibleTo()` anyway because this class's
     * own docblock forbids a bare `find()` — a resolution whose safety depends
     * on a second call nobody must forget is a resolution somebody will
     * eventually copy without it.
     *
     * @param int $id
     * @param int $actorId
     * @return Note
     */
    protected function note(int $id, int $actorId): Note
    {
        $note = Note::visibleTo($actorId)->find($id);

        if ($note === null) {
            throw CommandFailed::notFound();
        }

        $this->space((int) $note->space_id, $actorId);

        return $note;
    }

    /**
     * A comment the caller can actually see, with the workspace moved onto its
     * task.
     *
     * ⚠️ A FOURTH HELPER HERE RATHER THAN A HAND-WRITTEN RESOLUTION IN EACH
     * HANDLER, FOR {@see note()}'S OWN REASON: `comment.update` and
     * `comment.delete` both name a comment, and two hand-written resolutions
     * of one row are two places for the 404-never-403 rule to drift.
     *
     * ⚠️ AND A COMMENT HAS NO ACCESS MODEL OF ITS OWN EITHER.
     * {@see Comment::scopeVisibleTo()} IS `Task::visibleTo()` on the comment's
     * task, so the tenant is taken from that task through {@see task()} rather
     * than a column read here directly — the workspace follows the row, and a
     * comment's row is its task.
     *
     * ⚠️ SO THE FIRST LINE BELOW IS DEFENCE IN DEPTH, FOR THE SAME REASON
     * {@see note()} GIVES ONE: because a comment is visible exactly when its
     * task is, `Comment::find()` here would reach the same 404 one line
     * later, out of {@see task()}. Written `visibleTo()` anyway, for the same
     * reason.
     *
     * @param int $id
     * @param int $actorId
     * @return Comment
     */
    protected function comment(int $id, int $actorId): Comment
    {
        $comment = Comment::visibleTo($actorId)->find($id);

        if ($comment === null) {
            throw CommandFailed::notFound();
        }

        $this->task((int) $comment->task_id, $actorId);

        return $comment;
    }

    /**
     * A section the caller can actually see, with the workspace moved onto its
     * board — `SpaceSettingsController::findSectionOr404()`, whose rule this is:
     * a section on an invisible board is a 404, never a 403.
     *
     * @param int $id
     * @param int $actorId
     * @return Section
     */
    protected function section(int $id, int $actorId): Section
    {
        $section = Section::find($id);

        if ($section === null) {
            throw CommandFailed::notFound();
        }

        $this->space((int) $section->space_id, $actorId);

        return $section;
    }

    /**
     * The actor's own habit — Category C, keyed by user and never RLS-protected,
     * so {@see HabitService::findOwned()} is the whole gate and no workspace
     * moves. Somebody else's habit is `not_found`, as the web's 404.
     */
    protected function habit(int $id, int $actorId, bool $archived = false): Habit
    {
        return app(HabitService::class)->findOwned($actorId, $id, $archived) ?? throw CommandFailed::notFound();
    }

    /**
     * The actor's own saved view, across every workspace they belong to —
     * `saved_views` is RLS-protected, and `TenantContext::apply()` already
     * seeds `app.tenant_ids` with every membership, so a plain `user_id`
     * match finds it without knowing which tenant it is on first.
     *
     * ⚠️ `user_id` MATCHED EXACTLY, {@see \App\Services\TaskSavedViewService::owned()}'s
     * own reason: a board-owned view (`NULL`) is not this actor's to change
     * through here, and a colleague's is a 404, never a 403.
     *
     * @param int $id
     * @param int $actorId
     * @return SavedView
     */
    protected function savedView(int $id, int $actorId): SavedView
    {
        $saved = SavedView::query()
            ->where('id', $id)
            ->where('user_id', $actorId)
            ->first();

        if ($saved === null) {
            throw CommandFailed::notFound();
        }

        // The workspace follows the row; see task() above.
        TenantContext::actIn((int) $saved->tenant_id);

        return $saved;
    }

    /**
     * A space the caller can actually see.
     *
     * @param int $id
     * @param int $actorId
     * @return Space
     */
    protected function space(int $id, int $actorId): Space
    {
        $space = Space::visibleTo($actorId)->find($id);

        if ($space === null) {
            throw CommandFailed::notFound();
        }

        // The workspace follows the row; see task() above.
        TenantContext::actIn((int) $space->tenant_id);

        return $space;
    }

    /**
     * One log line for a save that lost a body to a conflict (phone live-editing plan §5.2): a note
     * that forked, a description that 409'd. `classic_fork` is a writer outside a room; `room_fork`
     * is a `fork: true` save, a room's own keep path. The client is the request's `X-Piju-Client`,
     * and only when it matches {@see RecordAppClient::PATTERN}: caller text is never logged.
     * (The token's `client_update` is stamped after the response, so it names the previous update.)
     * A replayed batch logs again.
     */
    protected function logFork(string $doc, int $id, int $actorId, bool $room): void
    {
        $header = request()->header(RecordAppClient::HEADER);

        Log::info($room ? 'room_fork' : 'classic_fork', [
            'doc' => $doc . ':' . $id,
            'actor' => $actorId,
            'client' => is_string($header) && preg_match(RecordAppClient::PATTERN, $header) ? $header : 'unknown',
        ]);
    }
}
