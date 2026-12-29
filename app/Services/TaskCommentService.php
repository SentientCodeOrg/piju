<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Attachment;
use App\Models\Comment;
use App\Models\CommentReaction;
use App\Models\SpaceMember;
use Illuminate\Database\QueryException;

/**
 * Discussion on a task, and the `@mentions` inside it.
 *
 * @package App\Services
 */
class TaskCommentService
{
    /**
     * How many files one comment may carry in.
     *
     * ⚠️ ONE NUMBER, TWO PLACES THAT NEED IT. {@see \App\Http\Requests\CommentRequest}
     * rejects a longer list and this refuses to write one; stating it twice
     * meant raising the request's limit would silently cap the write instead,
     * accepting files the endpoint then never tied to the comment.
     */
    public const MAX_CARRIED = 20;

    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     * @param TaskService $tasks
     * @param TaskNotifier $notifier
     * @param TaskMentions $mentions
     * @param TaskLiveBroadcaster $live Told whenever the thread changes, so an
     *        open drawer somewhere else re-fetches the task — see
     *        {@see TaskLiveBroadcaster::touchTask()} for why every board the
     *        task is on hears about it and not just its home one.
     *        ⚠️ INJECTED, NEVER `new`ed OR RESOLVED AT THE CALL SITE. It is a
     *        singleton that COLLECTS touches and flushes when the request ends
     *        — a second instance would gather them and be thrown away with them
     *        still in it, which is a broadcaster that silently sends nothing.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events,
        private readonly TaskService $tasks,
        private readonly TaskNotifier $notifier,
        private readonly TaskMentions $mentions,
        private readonly TaskLiveBroadcaster $live
    ) {
    }

    /**
     * Post a comment.
     *
     * Commenting is the commenter role's whole purpose, so it needs less than
     * editing does.
     *
     * ⚠️ IDEMPOTENT WHERE THE CALLER MINTED A TOKEN — the same failure
     * {@see TaskService::insert()} closes for tasks, closed here for
     * `task_comments` the same way: a post whose response died in transport
     * AFTER the insert committed must not become a second comment when the
     * composer's obvious retry fires. Answered with the comment that already
     * exists rather than an error, and with none of the side effects run a
     * second time — no second `@mention` notification, no second follow.
     *
     * @param Task $task
     * @param string $body
     * @param int $actorId
     * @param array<int> $attachmentIds Files already stored against this task,
     *        chosen from the comment box and not yet tied to a comment.
     * @param string|null $clientToken The client's idempotency key for one
     *        post attempt, or null for a caller that minted none.
     * @param bool $personal A note for the author alone. ⚠️ IT KEEPS THE INSERT
     *        AND THE TOKEN PATH AND NOTHING ELSE: no live touch (it names the
     *        task to every board), no files, follow, activity, notification or
     *        mention — nobody else learns it happened.
     * @return Comment
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function create(
        Task $task,
        string $body,
        int $actorId,
        array $attachmentIds = [],
        ?string $clientToken = null,
        bool $personal = false
    ): Comment {
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        if ($personal && $attachmentIds !== []) {
            throw TaskRuleViolation::aPersonalNoteHasNoFiles();
        }

        $token = $this->clientToken($clientToken);

        // ⚠️ BEFORE THE INSERT, so an ordinary retry never reaches the index at
        // all — checked only once access is asserted, so a token nobody minted
        // cannot be used to probe whether a comment exists on a task the caller
        // may not even read.
        if ($token !== null) {
            $existing = $this->commentForToken($token, (int) $task->id, $actorId);

            if ($existing !== null) {
                // ⚠️ A RETRY STILL TIES ITS FILES. Nothing here is one
                // transaction: a first run that died between the insert and
                // carry() left the comment without them. carry() only ties files
                // on no comment yet, so running it again is harmless.
                return $this->replay($task, $existing, $personal, $attachmentIds);
            }
        }

        $fields = [
            'task_id' => $task->id,
            'user_id' => $actorId,
            'body' => $body,
            'created_at' => now(),
        ];

        if ($personal) {
            $fields['private_user_id'] = $actorId;
        }

        // ⚠️ ONLY WHERE THERE IS ONE, and not merely for tidiness — the reason
        // TaskService::insert() states at the same point. Writing
        // `client_token => null` would put the column in every INSERT this
        // method makes, and every fixture that builds `task_comments` from a
        // list of migrations would have to gain this one to post a comment at
        // all. A create with no token says nothing about the column.
        if ($token !== null) {
            $fields['client_token'] = $token;
        }

        try {
            $comment = Comment::create($fields);
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path. Two retries arriving at the SAME MOMENT both find nothing
            // there and both come here; `uniq_task_comments_client_token`
            // breaks the tie, and the loser reads the winner back rather than
            // failing a post that, as far as anybody outside can tell, worked.
            $winner = $token === null ? null : $this->commentForToken($token, (int) $task->id, $actorId);

            if ($winner === null) {
                throw $e;
            }

            return $this->replay($task, $winner, $personal, $attachmentIds);
        }

        if ($personal) {
            return $comment;
        }

        // ⚠️ THE MOMENT THE ROW EXISTS, AND BEFORE THE SIDE EFFECTS. Nothing
        // below is inside a transaction, so the comment is committed here — and
        // a throw from the notifier (an unreachable queue, a bad address) would
        // otherwise 500 the request with the comment saved and every other
        // reader's drawer left stale until they reloaded, which is the exact
        // failure this call exists to remove. It costs nothing to be early: the
        // broadcaster COLLECTS and flushes when the request ends, so the message
        // still goes out after the attachments below are tied on.
        $this->live->touchTask($task);

        $this->carry($task, (int) $comment->id, $attachmentIds);

        // Saying something about a task is the clearest signal that you want to
        // hear what happens to it next.
        $this->tasks->follow($task, $actorId);

        $this->events->commented($task, $actorId, (int) $comment->id);

        // Followers first, then the people named. Somebody both following and
        // mentioned gets two rows, which is right: they are two different
        // reasons to look, and collapsing them would hide the mention.
        $named = $this->mentionedAdminIds($body, $task);

        $this->notifier->commented($task, $actorId);
        $this->notifier->mentioned($task, $named, $actorId);
        $this->followNamed($task, $named);

        return $comment;
    }

    /**
     * Answer a retry with the comment its token already made.
     *
     * ⚠️ THE KIND MUST MATCH, and a personal note never carries. A token that
     * names a note of the other kind is a different post, not a retry; and
     * carry() on a personal row would tie files to it that the rest of the task
     * could then see.
     *
     * @param Task $task
     * @param Comment $existing
     * @param bool $personal
     * @param array<int> $attachmentIds
     * @return Comment
     * @throws TaskRuleViolation
     */
    private function replay(Task $task, Comment $existing, bool $personal, array $attachmentIds): Comment
    {
        if ($existing->isPersonal() !== $personal) {
            throw TaskRuleViolation::aTokenNamesTheOtherKind();
        }

        if (!$existing->isPersonal()) {
            $this->carry($task, (int) $existing->id, $attachmentIds);
        }

        return $existing;
    }

    /**
     * The client's idempotency key for this create, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so the SECOND tokenless-but-present create would collide with the first
     * and be answered with somebody else's comment. Normalised to null, which
     * the nullable unique index lets any number of rows share.
     *
     * ⚠️ A NON-STRING IS REFUSED TOO, but by the parameter's own type rather
     * than a runtime check here: {@see create()} declares `?string
     * $clientToken`, so anything else never reaches this method at all — PHP
     * itself is the guard {@see TaskService::clientToken()} needs a manual
     * `is_string()` for, because that sibling reads the key out of a loosely
     * typed attributes array instead.
     *
     * @param string|null $token
     * @return string|null
     */
    private function clientToken(?string $token): ?string
    {
        if ($token === null) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, not refused: a client that mints something longer
        // is still identifying one attempt, and a 500 would be a worse answer
        // than a shorter key.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The comment a given post attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE TASK AND THE AUTHOR, though the index is unique across
     * the whole table. What this is for is one client retrying one post, and
     * that retry carries the same task and the same signed-in admin — so
     * anything else bearing that token is not the attempt being retried and
     * must not be handed back. Unscoped it would answer a post aimed at a
     * task the caller may comment on with the id of a comment on one they
     * cannot, for anybody who came by a token they did not mint.
     *
     * ⚠️ withTrashed(), because the unique index does not care that a comment
     * was soft-deleted. Skipping the bin here would miss the winner and turn a
     * collision into a 500 instead of an answer — the same reason
     * {@see taskOf()} reads through a binned task for the access question.
     *
     * @param string $token
     * @param int $taskId
     * @param int $actorId
     * @return Comment|null
     */
    private function commentForToken(string $token, int $taskId, int $actorId): ?Comment
    {
        // access-checked: keyed by a token the caller minted, on a task whose
        // comment right the caller asserted before it got here, and narrowed
        // to rows this same admin authored.
        //
        // ⚠️ forReader(), OR A RETRIED PERSONAL POST CANNOT FIND ITS OWN FIRST
        // ROW, hits the unique index and 500s.
        return Comment::withTrashed()
            ->forReader($actorId)
            ->where('client_token', $token)
            ->where('task_id', $taskId)
            ->where('user_id', $actorId)
            ->first();
    }

    /**
     * Tie files already stored against the task to the comment carrying them.
     *
     * ⚠️ SCOPED TO THIS TASK, and that is the whole guard. The ids come from
     * the browser, so an id belonging to somebody else's task would otherwise
     * move a file into a comment on a task its owner cannot see. `task_id` in
     * the where clause makes a wrong id match nothing rather than match
     * something private.
     *
     * ⚠️ AND ONLY ONES NOT ALREADY CARRIED. Re-posting an id would move a file
     * off the comment it arrived with and onto a newer one, which is a way to
     * blank out somebody else's comment attachment by guessing a number.
     *
     * @param Task $task
     * @param int $commentId
     * @param array<int> $attachmentIds
     * @return void
     */
    private function carry(Task $task, int $commentId, array $attachmentIds): void
    {
        $wanted = array_values(array_filter(array_map('intval', $attachmentIds), static function (int $id): bool {
            return $id > 0;
        }));

        if ($wanted === []) {
            return;
        }

        // access-checked: the caller asserted this task above, and `task_id`
        // in the where clause is what keeps an id from a browser inside it —
        // this is a write keyed by a task, not a read of somebody's files.
        Attachment::query()
            ->where('task_id', (int) $task->id)
            ->whereNull('comment_id')
            ->whereIn('id', array_slice($wanted, 0, self::MAX_CARRIED))
            ->update(['comment_id' => $commentId]);
    }

    /**
     * Edit a comment.
     *
     * Only its author, and only while they can still comment on the space. An
     * editor or owner may delete somebody else's comment but never rewrite it —
     * putting words in another person's mouth is not a moderation power.
     *
     * @param Comment $comment
     * @param string $body
     * @param int $actorId
     * @param array<int> $attachmentIds Files already stored against the
     *        task, chosen from the SAME edit box the composer's own
     *        `attachment_ids` carries — `carry()` ties in only the ones not
     *        already tied to a comment, so re-sending an id a previous save
     *        (or the original post) already carried is a no-op rather than
     *        a way to move a file off the comment it arrived with.
     * @return Comment
     * @throws TaskAccessDenied
     */
    public function edit(Comment $comment, string $body, int $actorId, array $attachmentIds = []): Comment
    {
        $task = $this->taskOf($comment);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if ($comment->user_id === null || (int) $comment->user_id !== $actorId) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, 'author');
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        // A personal note's files are refused, as on create. Its edit also skips
        // the mention pass and the live touch, below.
        $personal = $comment->isPersonal();

        if ($personal && $attachmentIds !== []) {
            throw TaskRuleViolation::aPersonalNoteHasNoFiles();
        }

        // A note names nobody, so there is no "before" to compute.
        if ($personal) {
            $comment->body = $body;
            $comment->edited_at = now();
            $comment->save();

            return $comment;
        }

        // ⚠️ READ BEFORE THE OVERWRITE. Who was already named is the only way
        // to tell a NEW mention from one that has been sitting in the sentence
        // since it was posted — and re-notifying the second kind on every typo
        // fix is how a mention comes to mean nothing.
        $before = $this->mentionedAdminIds((string) $comment->body, $task);

        $comment->body = $body;
        $comment->edited_at = now();
        $comment->save();

        // Immediately after the write, for the reason create() states.
        $this->live->touchTask($task);

        // ⚠️ THE EDIT BOX CARRIES A PAPERCLIP TOO (`task-detail.blade.php`'s
        // "a box that could not do what the one above it did would turn an
        // edit into a way of losing things"), and `carry()` is create()'s own
        // — a file chipped in while editing is exactly as orphaned on the
        // task as one chipped in while composing until something ties it on.
        $this->carry($task, (int) $comment->id, $attachmentIds);

        // ⚠️ A MENTION ADDED WHILE EDITING IS STILL A MENTION. Naming somebody
        // in a correction reached nobody at all before this: the notify was on
        // create only, so the commonest way to pull a colleague into a thread —
        // remembering them one line later — was silent.
        $fresh = TaskMentions::added($before, $this->mentionedAdminIds($body, $task));

        $this->notifier->mentioned($task, $fresh, $actorId);
        $this->followNamed($task, $fresh);

        return $comment;
    }

    /**
     * Put the people just named on the task.
     *
     * ⚠️ NAMING SOMEBODY PUTS THEM ON IT, which is what everybody arriving from
     * Asana expects and what makes the notification worth sending: before this
     * they were told once and then heard nothing further about the thread they
     * had been pulled into.
     *
     * ⚠️ follow(), NOT addFollower(). The ids have already been through
     * mentionedAdminIds(), which drops anybody who cannot read the task — so
     * the access question addFollower() exists to ask has been asked, and
     * asking it again with an editor check would refuse a COMMENTER the right
     * to pull somebody into their own thread.
     *
     * ⚠️ AND NO `added_to_task` NOTIFICATION. They are being told already, by
     * the mention itself; two rows for one act would be the product talking over
     * itself.
     *
     * @param Task $task
     * @param int[] $adminIds
     * @return void
     */
    private function followNamed(Task $task, array $adminIds): void
    {
        foreach ($adminIds as $adminId) {
            $this->tasks->follow($task, $adminId);
        }
    }

    /**
     * Soft-delete a comment.
     *
     * The author may withdraw their own; a space owner may remove anybody's.
     *
     * @param Comment $comment
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(Comment $comment, int $actorId): void
    {
        $task = $this->taskOf($comment);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        $isAuthor = $comment->user_id !== null && (int) $comment->user_id === $actorId;

        // ⚠️ A personal note is its author's alone, a board owner's moderation
        // power included: the ordinary callers never reach it, a future one might.
        if ($comment->isPersonal() && !$isAuthor) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        // ⚠️ OWNERSHIP OF ANY BOARD IT IS ON, which is what `roleInTask()`
        // returns the strongest of. Removing somebody else's comment is a
        // moderation power, and a board owner moderates the work on their own
        // board whichever board the task calls home.
        if (!$isAuthor && $this->access->roleInTask($task, $actorId) !== SpaceMember::ROLE_OWNER) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_OWNER);
        }

        $comment->delete();

        $this->touchUnlessPersonal($task, $comment);
    }

    /**
     * Hold a comment at the top of its thread, or let it fall back into place.
     *
     * ⚠️ COMMENTER-LEVEL, NOT EDITOR. Pinning says "read this one first" about
     * a discussion, and the people who most need to say it are the ones having
     * it: a board's commenters. It changes no field of the task, creates
     * nothing and destroys nothing — the strongest thing it can do is reorder
     * a list, which any reader may already do for themselves with the sort
     * button. Deciding otherwise would leave the commenter role able to start
     * a thread and unable to say which part of it matters.
     *
     * ⚠️ AND IT IS NOT A TOGGLE THE CALLER GUESSES AT. The wanted state is
     * passed in rather than derived here, so two people pressing the button at
     * once settle on the same answer instead of flipping past each other.
     *
     * @param Comment $comment
     * @param int $actorId
     * @param bool $pinned
     * @return Comment
     * @throws TaskAccessDenied
     */
    public function pin(Comment $comment, int $actorId, bool $pinned): Comment
    {
        $task = $this->taskOf($comment);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        // Already where it was asked to be: writing would move `pinned_at` and
        // reorder two pinned comments for nothing.
        // ⚠️ A NOTE STAYS WHERE ITS AUTHOR PUT IT: pinning is "read this first"
        // said to the thread, and a personal note is not in it.
        if ($comment->isPersonal()) {
            throw TaskRuleViolation::aPersonalNoteCannotBePinned();
        }

        if ($comment->isPinned() === $pinned) {
            return $comment;
        }

        $comment->pinned_at = $pinned ? now() : null;
        $comment->pinned_by = $pinned ? $actorId : null;
        $comment->save();

        // Immediately after the write, for the reason create() states.
        $this->live->touchTask($task);

        // ⚠️ RECORDED, BECAUSE THIS RIGHT IS COMMENTER-LEVEL. Anybody in the
        // discussion can take an owner's pin back down — and the write above
        // nulls `pinned_by` as it goes, so the row that said who decided is
        // gone with it. Without this the Activity tab, whose whole purpose is
        // "what happened to this task", has no answer to "who moved this".
        $this->events->commentPinned($task, $actorId, (int) $comment->id, $pinned);

        return $comment;
    }

    /**
     * Add or withdraw one person's reaction to a comment.
     *
     * ⚠️ A TOGGLE, AND THE DATABASE HOLDS THE RULE. The unique key on
     * (comment_id, user_id, emoji) is what makes a double press leave one row
     * rather than two; this decides which way the press goes and lets the
     * constraint be the arbiter when two tabs ask at once.
     *
     * ⚠️ COMMENTER-LEVEL, for the reason {@see pin()} is: reacting is the
     * shortest way of joining a discussion, and the role whose purpose is
     * joining discussions must not be the one that cannot.
     *
     * ⚠️ `$on` STATES THE WANTED STATE for a caller that replays — the
     * offline queue's `comment.react`. Null keeps the web's toggle.
     *
     * @param Comment $comment
     * @param int $actorId
     * @param string $emoji
     * @param bool|null $on
     * @return bool Whether the reaction is now ON.
     * @throws TaskAccessDenied
     */
    public function react(Comment $comment, int $actorId, string $emoji, ?bool $on = null): bool
    {
        $task = $this->taskOf($comment);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        // access-checked: the comment was asserted above, and both clauses key
        // this reader's own row on it.
        $existing = CommentReaction::query()
            ->where('comment_id', (int) $comment->id)
            ->where('user_id', $actorId)
            ->where('emoji', $emoji)
            ->first();

        if ($existing !== null) {
            if ($on === true) {
                return true;
            }

            $existing->delete();

            $this->touchUnlessPersonal($task, $comment);

            return false;
        }

        if ($on === false) {
            return false;
        }

        // ⚠️ CAUGHT, NOT PRE-CHECKED. The row above can appear between the read
        // and this write — a second tab, a double press the network reordered —
        // and the unique key is what stops it becoming two. Landing on "it is
        // on" is the right answer for both racers.
        try {
            CommentReaction::create([
                'comment_id' => (int) $comment->id,
                'user_id' => $actorId,
                'emoji' => $emoji,
                'created_at' => now(),
            ]);

            // ⚠️ INSIDE THE TRY, SO THE CAUGHT DUPLICATE SAYS NOTHING. Reaching
            // the catch means the row was already there and this request wrote
            // nothing — announcing would wake every drawer on every board the
            // task is on to re-fetch a thread that did not change. Same rule
            // {@see create()} applies to its idempotent retry, which returns
            // before any message at all.
            $this->touchUnlessPersonal($task, $comment);
        } catch (QueryException $error) {
            if (!$this->isDuplicate($error)) {
                throw $error;
            }
        }

        return true;
    }

    /**
     * Wake the other drawers — unless the comment is a personal note.
     *
     * ⚠️ `touchTask()` IS NOT CONTENTLESS: it names the task to every board it
     * is on, so a note's edit, delete or reaction would tell colleagues
     * somebody is writing on it.
     *
     * @param Task $task
     * @param Comment $comment
     * @return void
     */
    private function touchUnlessPersonal(Task $task, Comment $comment): void
    {
        if (!$comment->isPersonal()) {
            $this->live->touchTask($task);
        }
    }

    /**
     * Whether a failed write was the unique key refusing a second identical row.
     *
     * ⚠️ THE SQLSTATE, NOT THE MESSAGE. MySQL says errno 1062 and sqlite says
     * 19, and the sentence each wraps them in is neither stable nor translated
     * the same way.
     *
     * ⚠️ 23505, NOT ONLY 23000 — and this asked for the class alone until
     * 2026-09-04, which made it ALWAYS FALSE on this product's own database.
     * `23000` is the integrity-constraint CLASS, which is what MySQL and sqlite
     * report; **Postgres reports the specific code `23505` and never the bare
     * class**, so the one branch this guards — two tabs pressing the same
     * reaction at the same moment — re-threw and answered a 500 instead of "it
     * is on". The sentence above is inherited from Sentient OS, where the suite
     * ran on sqlite; here it runs on Postgres, and AGENTS.md says as much under
     * "SQLSTATEs worth knowing". {@see \App\Http\Middleware\IdempotentWrite}
     * has carried the correct spelling all along, which is the one copied here.
     *
     * Both are matched, and as strings and ints: `getCode()` is typed loosely
     * enough that a driver returning an int would slip past a string compare.
     *
     * @param QueryException $error
     * @return bool
     */
    private function isDuplicate(QueryException $error): bool
    {
        return in_array($error->getCode(), ['23505', '23000', 23505, 23000], true);
    }

    /**
     * The admins named in a comment who can actually read the task.
     *
     * ⚠️ THE RULE LIVES IN {@see TaskMentions} NOW, because a description's
     * mentions would have been a third copy of it — this method and
     * {@see TaskNoteService::mentionedAdminIds()} were the same twenty lines
     * with a different access question. Kept as a method rather than replaced
     * at its call sites: two controllers and a test ask this class who a
     * comment reaches, which is a question about comments.
     *
     * @param string $body
     * @param Task $task
     * @return int[] User ids, ascending, no duplicates.
     */
    public function mentionedAdminIds(string $body, Task $task): array
    {
        return $this->mentions->inTask($body, $task);
    }

    /**
     * The task a comment hangs off, for the access question.
     *
     * ⚠️ `withTrashed()`. A comment on a task somebody has binned is still a
     * comment its author may withdraw, and a soft-deleted task would otherwise
     * make every check here refuse for a reason nobody could act on.
     *
     * @param Comment $comment
     * @return Task
     */
    private function taskOf(Comment $comment): Task
    {
        // access-checked: the row is the input to the access check the callers
        // above then perform against it.
        return Task::withTrashed()->findOrFail($comment->task_id);
    }
}
