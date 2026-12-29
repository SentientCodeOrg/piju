<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Contracts\HostNotifier;
use App\Jobs\SendTaskNotificationEmail;
use App\Jobs\SendTaskPushNotification;
use App\Models\Task;
use App\Models\Note;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Every task notification the header bell receives.
 *
 * ⚠️ EVERY ROW THIS WRITES IS ADDRESSED. `$recipientAdminId` is never null
 * here, because a task lives in a space that may be private and a broadcast row
 * — the shape almost every other writer produces — would put its title in front
 * of everybody holding `module_tasks`. That is leak surface #3 of the design
 * doc, and the only thing standing between the two is this argument.
 *
 * Addressing narrows and cannot widen: FanOutActivityNotification intersects
 * the addressee with the type's entitled audience, so naming an admin who has
 * lost the module tells nobody rather than telling them.
 *
 * ⚠️ EVERY NOTIFICATION GETS ITS OWN `activity_id`, FROM `task_notifications`.
 * `admin_notifications_cache` carries a UNIQUE key on
 * (activity_type, activity_id) and NotificationService writes with
 * `INSERT IGNORE`, so reusing the task's id meant a comment followed by five
 * people wrote ONE row and a second event on the same task wrote none —
 * silently. Verified on MySQL before and after.
 *
 * Widening that unique key would have been the obvious fix and is the wrong
 * one: MySQL counts each NULL as distinct, so adding recipient_admin_id to it
 * would break dedupe for the broadcast rows every other module writes. This
 * module brings its own sequence instead, and nothing outside Tasks changes.
 *
 * ⚠️ TWO CHANNELS, ONE AUDIENCE. Who hears about a task is decided here and
 * only here — by access, exactly as before. WHICH channel then carries it is
 * the recipient's own choice, held by
 * {@see TaskNotificationPreferences}: the bell and the inbox are both on for
 * everybody by default. A preference can only ever take a channel away from
 * somebody already entitled to the news, so no setting on that screen can
 * widen an audience.
 *
 * ⚠️ MAIL GOES THROUGH THE QUEUE. This class runs in the middle of a comment or
 * an assignment; SMTP does not belong on that path, and it may not fail the
 * write. The bell row stays synchronous — it is a local INSERT and the reader
 * expects it on the next page load.
 *
 * @package App\Services
 */
class TaskNotifier
{
    /**
     * The activity type these rows carry.
     */
    public const TYPE = 'task';

    /**
     * Actor names already looked up this request, keyed by admin id.
     *
     * @var array<int, string>
     */
    private array $actorNames = [];

    /**
     * How each recipient wants to hear about this.
     *
     * ⚠️ Optional in the CONSTRUCTOR and never null on the PROPERTY. Every
     * existing caller builds this class with one argument — the tests do too —
     * and a required second parameter would have been a change to all of them
     * for a dependency none of them has an opinion about.
     */
    private TaskNotificationPreferences $preferences;

    /**
     * @param TaskAccessService $access
     * @param TaskNotificationPreferences|null $preferences
     */
    public function __construct(
        private readonly TaskAccessService $access,
        ?TaskNotificationPreferences $preferences = null
    ) {
        $this->preferences = $preferences ?? app(TaskNotificationPreferences::class);
    }

    /**
     * Somebody was given a task.
     *
     * @param Task $task
     * @param int $assigneeId
     * @param int|null $actorId Who did the assigning; not notified.
     * @return void
     */
    public function assigned(Task $task, int $assigneeId, ?int $actorId = null): void
    {
        if ($assigneeId === $actorId) {
            // Assigning something to yourself is not news.
            return;
        }

        $this->tell($task, $assigneeId, 'assigned', $actorId);
    }

    /**
     * Somebody was put on a task by another person.
     *
     * ⚠️ THE NEWS IS "WHY AM I HEARING ABOUT THIS TASK". Being added is the
     * thing that starts every other notification on this task arriving, so
     * without this one the first a colleague knows of it is a comment on work
     * they had never been told they were part of.
     *
     * ⚠️ NOT SENT FOR FOLLOWING YOURSELF — that is `follow()`, not this, and it
     * does not come through here at all — nor for adding yourself, which is not
     * news. The same rule assigned() states one method up.
     *
     * ⚠️ AND NOT FOR THE ASSIGNEE'S OWN AUTO-FOLLOW. assign() calls follow()
     * directly and sends `assigned`; two notifications about one act would be
     * this event telling somebody they were added to a task they had just been
     * told was theirs.
     *
     * @param Task $task
     * @param int $adminId The person put on it.
     * @param int|null $actorId Who did it; not notified.
     * @return void
     */
    public function addedToTask(Task $task, int $adminId, ?int $actorId = null): void
    {
        if ($adminId === $actorId) {
            return;
        }

        $this->tell($task, $adminId, 'added_to_task', $actorId);
    }

    /**
     * Somebody commented. Every follower hears, except the author.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return void
     */
    public function commented(Task $task, ?int $actorId): void
    {
        foreach ($this->commentAudience($task, $actorId) as $adminId) {
            $this->tell($task, $adminId, 'commented', $actorId);
        }
    }

    /**
     * Who a comment reaches.
     *
     * ⚠️ Public and pure because this is the security decision, and the write
     * it feeds cannot be exercised everywhere: NotificationService uses
     * `INSERT IGNORE`, which is MySQL-only, so a test on SQLite can never see a
     * row. Testing the audience instead tests the part that can be wrong.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return int[] Ascending, no duplicates.
     */
    public function commentAudience(Task $task, ?int $actorId): array
    {
        return $this->readableOnly($task, $this->followersExcept($task, $actorId));
    }

    /**
     * Somebody was named in a comment.
     *
     * The caller passes ids already filtered by
     * {@see TaskCommentService::mentionedAdminIds()}, which drops anybody who
     * cannot read the space — a mention of them would announce that a task
     * worth mentioning them on exists, which is the thing they may not know.
     * Re-checked here anyway: this class is the last gate before a write.
     *
     * @param Task $task
     * @param int[] $adminIds
     * @param int|null $actorId
     * @return void
     */
    public function mentioned(Task $task, array $adminIds, ?int $actorId = null): void
    {
        foreach ($adminIds as $adminId) {
            if ((int) $adminId === $actorId) {
                continue;
            }

            $this->tell($task, (int) $adminId, 'mentioned', $actorId);
        }
    }

    /**
     * Somebody was named in a note.
     *
     * ⚠️ SPACE-LEVEL NEWS, WITH NO TASK ID — the shape `addedToSpace()` uses,
     * and for the same reason: `task_notifications.task_id` is nullable
     * precisely because not everything that happens on a board happens to a
     * task. The bell's readability check reads `space_id` off that row, so a
     * note mention is scoped exactly like every other Tasks notification and a
     * membership revoked afterwards hides it.
     *
     * ⚠️ THE CALLER HAS ALREADY DROPPED ANYBODY WITHOUT ACCESS
     * ({@see TaskNoteService::mentionedAdminIds()}), and this checks again:
     * naming somebody who cannot read the board would announce that a private
     * board holds a note worth naming them in, which is the fact they may not
     * have.
     *
     * @param Note $note
     * @param int[] $adminIds
     * @param int|null $actorId
     * @return void
     */
    public function noteMentioned(Note $note, array $adminIds, ?int $actorId = null): void
    {
        $spaceId = (int) $note->space_id;
        // The one link that resolves a note to a place, exactly as
        // `/tasks/items/{id}/open` does for a task.
        $link = '/notes/' . (int) $note->id . '/open';

        foreach ($adminIds as $adminId) {
            $adminId = (int) $adminId;

            if ($adminId === $actorId) {
                continue;
            }

            if (!$this->access->canView($spaceId, $adminId)) {
                continue;
            }

            $this->alsoQueue($adminId, $spaceId, 'note_mentioned', null, (string) $note->title, $actorId, $link);
            $this->alsoPush($adminId, $spaceId, 'note_mentioned', null, (string) $note->title, $actorId, $link);

            if (!$this->preferences->wants($adminId, 'note_mentioned', 'internal')) {
                continue;
            }

            $activityId = $this->record($spaceId, $adminId, 'note_mentioned', null);

            if ($activityId === null) {
                continue;
            }

            app(HostNotifier::class)->notify(
                $adminId,
                self::TYPE,
                $activityId,
                // ⚠️ 0, NOT THE NOTE'S ID. The task id is a separate argument
                // from the event id for exactly this reason, and the bell has
                // one column for it — a note id there would be read as a task
                // id by anything that later learns to link these rows.
                0,
                (string) $note->title,
                [
                    'event' => 'note_mentioned',
                    'note_id' => (int) $note->id,
                    'space_id' => $spaceId,
                ]
            );
        }
    }

    /**
     * A task was completed. Its creator and followers hear.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return void
     */
    public function completed(Task $task, ?int $actorId): void
    {
        foreach ($this->completionAudience($task, $actorId) as $adminId) {
            $this->tell($task, $adminId, 'completed', $actorId);
        }
    }

    /**
     * Who a completion reaches: followers, plus whoever asked for the work.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return int[] Ascending, no duplicates.
     */
    public function completionAudience(Task $task, ?int $actorId): array
    {
        $audience = $this->followersExcept($task, $actorId);

        if ($task->created_by !== null && (int) $task->created_by !== $actorId) {
            $audience[] = (int) $task->created_by;
        }

        return $this->readableOnly($task, $audience);
    }

    /**
     * The last thing holding a task up has been finished.
     *
     * ⚠️ "READY TO START" IS A CLAIM, and the caller is what makes it true:
     * {@see TaskDependencyService::released()} sends this only where the
     * completed task was the LAST open blocker. A message per blocker would be
     * three for one piece of work, two of them false.
     *
     * @param Task $task The task that is now free to start.
     * @param Task $blocker What was finished to free it.
     * @param int|null $actorId
     * @return void
     */
    public function unblocked(Task $task, Task $blocker, ?int $actorId = null): void
    {
        foreach ($this->unblockedAudience($task, $actorId) as $adminId) {
            $this->tell($task, $adminId, 'unblocked', $actorId);
        }
    }

    /**
     * Who hears that work is ready to start: whoever is on the hook for it.
     *
     * ⚠️ THE ASSIGNEE, ELSE WHOEVER ASKED FOR IT — the same audience a reminder
     * has, and for the same reason. This is a nudge to somebody who can now act,
     * not news about the task: telling every follower that a dependency cleared
     * is a message none of them can do anything with.
     *
     * ⚠️ AND NEVER THE PERSON WHO JUST TICKED THE BLOCKER. They know.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return int[] Ascending, no duplicates — in practice zero or one.
     */
    public function unblockedAudience(Task $task, ?int $actorId = null): array
    {
        $recipient = $task->assigned_to ?? $task->created_by;

        if ($recipient === null || (int) $recipient === $actorId) {
            return [];
        }

        return $this->readableOnly($task, [(int) $recipient]);
    }

    /**
     * One person's own reminder came due — `task_reminders`, R1 of
     * dev-docs/2026-09-25-multiple-task-reminders.md (D3). Told WHO by the
     * caller, because a `task_reminders` row already names the person it is
     * for.
     *
     * @param Task $task
     * @param int $userId
     * @param string|null $tag {@see \App\Services\TaskReminder::identifier()} —
     *        unchanged, so push/phone/desktop dedup keeps working.
     * @return bool False when the audience filter burned it — the person lost
     *        the board since the row was armed.
     */
    public function remindOne(Task $task, int $userId, ?string $tag): bool
    {
        if ($this->readableOnly($task, [$userId]) === []) {
            return false;
        }

        $this->tell($task, $userId, 'reminder', null, $tag);

        return true;
    }

    /**
     * Whether this admin would be told about this task at all.
     *
     * @param Task $task
     * @param int $adminId
     * @return bool
     */
    public function wouldTell(Task $task, int $adminId): bool
    {
        return $this->access->canViewTask($task, $adminId);
    }

    /**
     * Keep only the admins who can still read the task — through any board.
     *
     * ⚠️ A follower row outlives the membership that justified it — following
     * is not access — so this is what stops a comment reaching somebody removed
     * from the space between the follow and the comment.
     *
     * @param Task $task
     * @param int[] $adminIds
     * @return int[]
     */
    private function readableOnly(Task $task, array $adminIds): array
    {
        $allowed = array_values(array_unique(array_filter(
            array_map('intval', $adminIds),
            fn (int $adminId): bool => $this->wouldTell($task, $adminId)
        )));

        sort($allowed);

        return $allowed;
    }

    /**
     * Somebody was added to a space.
     *
     * Carries the space, not a task: there may not be a task yet, and the news
     * is the access rather than any particular piece of work.
     *
     * @param int $spaceId
     * @param string $spaceName
     * @param int $adminId
     * @param int|null $actorId
     * @return void
     */
    public function addedToSpace(int $spaceId, string $spaceName, int $adminId, ?int $actorId = null): void
    {
        if ($adminId === $actorId) {
            return;
        }

        if (!$this->access->canView($spaceId, $adminId)) {
            return;
        }

        $this->alsoQueue($adminId, $spaceId, 'added_to_space', null, $spaceName, $actorId);
        $this->alsoPush($adminId, $spaceId, 'added_to_space', null, $spaceName, $actorId);

        if (!$this->preferences->wants($adminId, 'added_to_space', 'internal')) {
            return;
        }

        $activityId = $this->record($spaceId, $adminId, 'added_to_space', null);

        if ($activityId === null) {
            return;
        }

        app(HostNotifier::class)->notify(
            $adminId,
            self::TYPE,
            $activityId,
            // Not about one task, so no task to open — see the note mention.
            0,
            $spaceName,
            ['event' => 'added_to_space', 'space_id' => $spaceId]
        );
    }

    /**
     * Write one addressed row, if the recipient can still read the task.
     *
     * ⚠️ THE ACCESS CHECK IS HERE, NOT ONLY AT THE CALL SITE. A follower row
     * outlives the membership that justified it — following is not access — so
     * without this a notification would keep reaching somebody removed from the
     * space between the follow and the comment.
     *
     * ⚠️ THE ACCESS CHECK GATES BOTH CHANNELS, and the preference gates only
     * which of them run. That order is what makes the preferences screen
     * unable to disclose anything: a channel somebody switched on still tells
     * them nothing they could not already read.
     *
     * @param Task $task
     * @param int $adminId
     * @param string $event
     * @param int|null $actorId Who caused it; named in the mail.
     * @param string|null $tag A reminder's tag, for the push; see {@see remindOne()}.
     * @return void
     */
    private function tell(Task $task, int $adminId, string $event, ?int $actorId = null, ?string $tag = null): void
    {
        // ⚠️ ANY BOARD IT IS ON, since a task can be on several. A follower who
        // reaches it through a board they were added to hears about it; one who
        // reaches it through none of them hears nothing, which is the rule this
        // check has always enforced and the reason it is here rather than at
        // the point somebody presses Follow.
        if (!$this->access->canViewTask($task, $adminId)) {
            return;
        }

        $this->alsoQueue(
            $adminId,
            (int) $task->space_id,
            $event,
            (int) $task->id,
            (string) $task->title,
            $actorId
        );

        // ⚠️ AFTER THE ACCESS CHECK ABOVE, LIKE THE MAIL. This is the funnel
        // reminders come through — the reason the plan puts push in Phase 6 at
        // all — so it is also the one that most needs the check above it
        // rather than beside it.
        $this->alsoPush(
            $adminId,
            (int) $task->space_id,
            $event,
            (int) $task->id,
            (string) $task->title,
            $actorId,
            null,
            $tag
        );

        if (!$this->preferences->wants($adminId, $event, 'internal')) {
            return;
        }

        $activityId = $this->record((int) $task->space_id, $adminId, $event, (int) $task->id);

        if ($activityId === null) {
            return;
        }

        app(HostNotifier::class)->notify(
            $adminId,
            self::TYPE,
            // ⚠️ The task_notifications id, NOT the task's. Two people told
            // about one comment need two rows, and the cache's unique key is on
            // this column.
            $activityId,
            // The task id rides separately, so a reader can get from a bell row
            // back to the task without another lookup.
            (int) $task->id,
            (string) $task->title,
            [
                'event' => $event,
                'task_id' => (int) $task->id,
                'space_id' => (int) $task->space_id,
            ]
        );
    }

    /**
     * The one channel that leaves this machine: mail, queued.
     *
     * ⚠️ NEVER CALLED BEFORE THE ACCESS CHECK. Both callers check first; this
     * method does not, because a second opinion here would read as though the
     * check were optional at the call site. The job checks again when it runs,
     * which is the gate that matters for something sitting in a queue.
     *
     * ⚠️ Fire and forget in the strongest sense: a queue that will not accept
     * work must not cost somebody their comment, so nothing in here may throw.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $event
     * @param int|null $taskId Null for space-level news.
     * @param string $subjectLine The task's title, or the board's or note's name.
     * @param int|null $actorId
     * @param string|null $linkPath Where the news points when it is not a task.
     * @return void
     */
    private function alsoQueue(
        int $adminId,
        int $spaceId,
        string $event,
        ?int $taskId,
        string $subjectLine,
        ?int $actorId,
        ?string $linkPath = null
    ): void {
        if (!$this->preferences->wants($adminId, $event, 'email')) {
            return;
        }

        $actorName = $actorId !== null ? $this->actorName($actorId) : '';

        // ⚠️ BEFORE THE DISPATCH, AND INSTEAD OF IT. A reader who asked for this
        // event to come with the others gets a row in their pile and no job at
        // all; the hourly sweep is what turns the pile into one message.
        //
        // ⚠️ AND BEFORE THE WINDOW IS EVEN READ, because the two never both
        // apply to one item: a batched event is released by
        // {@see \App\Console\Commands\SendBatchedTaskNotifications}, which
        // asks about the window itself. Working one out here first and then
        // discarding it read as though a held item were also delayed.
        if ($this->heldForLater($adminId, $spaceId, $event, $taskId, $subjectLine, $actorName, $linkPath)) {
            return;
        }

        // ⚠️ HERE AND NOWHERE ELSE ON THIS PATH, which is the whole reason this
        // method exists as one funnel. The bell row was written by the caller
        // before this was reached and is deliberately untouched: a row in a
        // list somebody chooses to open is not an interruption, it is a place
        // they went to look. {@see QuietHours}.
        //
        // ⚠️ AND IT IS A DELAY, NOT A REFUSAL. Nothing here decides whether
        // somebody is told; the job is queued either way and told to wait.
        // ⚠️ THE READER'S CLOCK, ASKED OF THE HOST. A quiet-hours window is
        // "not before 8am" as the person reading it means it, so which 8am
        // depends on where they are. Clock answers with the org's
        // timezone for everybody, which is exactly today's behaviour and the
        // right answer for one office; a host selling to strangers binds
        // something that reads a column instead, and this line does not change.
        $releaseAt = QuietHours::isExempt($event)
            ? null
            : QuietHours::releaseAt(
                $this->preferences->quietHours($adminId),
                app(HostClock::class)->nowFor($adminId)
            );

        try {
            $mail = dispatch(new SendTaskNotificationEmail(
                $adminId,
                $spaceId,
                $event,
                $taskId,
                $subjectLine,
                $actorName,
                $linkPath
            ))->onQueue('notifications');

            if ($releaseAt !== null) {
                $mail->delay($releaseAt);
            }
        } catch (Throwable $e) {
            // Same bargain as record(): telling somebody must never fail the
            // thing they are being told about.
            error_log('TaskNotifier: could not queue a notification — ' . $e->getMessage());
        }
    }

    /**
     * And push it to whatever handsets this person has paired, if they asked.
     *
     * ⚠️ A SEPARATE FUNNEL FROM {@see alsoQueue()} RATHER THAN A BRANCH INSIDE
     * IT. That method returns early when somebody has switched EMAIL off for
     * this event, and the two preferences are independent — a reader who wants
     * a push and no mail is an ordinary thing to want, and would have got
     * neither. Two funnels, one per channel, is what keeps the matrix meaning
     * what the settings screen says it means.
     *
     * ⚠️ QUIET HOURS APPLY HERE AND DELIBERATELY NOT TO THE BELL. The comment
     * on `alsoQueue()` puts it well: a row in a list somebody chooses to open
     * is not an interruption, it is a place they went to look. A push is the
     * opposite — it is the one channel that makes a phone light up on a
     * bedside table at 3am — so if any channel honours the window this one
     * must, and it uses the same {@see QuietHours} exemptions so that whatever
     * is urgent enough to bypass the window bypasses it on every channel at
     * once.
     *
     * ⚠️ BATCHING IS NOT CONSULTED, AND THAT IS NOT AN OVERSIGHT. Batching
     * exists to turn many mails into one hourly summary; a push summary is a
     * different product decision — what would it say, and what would tapping
     * it open? — and quietly reusing the mail pile would put items into a
     * summary that only the mail sweep ever reads, so a batched push would
     * simply never arrive. Held items still get their push now.
     *
     * @param int         $adminId
     * @param int         $spaceId
     * @param string      $event
     * @param int|null    $taskId
     * @param string      $subjectLine
     * @param int|null    $actorId
     * @param string|null $linkPath
     * @param string|null $tag
     * @return void
     */
    private function alsoPush(
        int $adminId,
        int $spaceId,
        string $event,
        ?int $taskId,
        string $subjectLine,
        ?int $actorId,
        ?string $linkPath = null,
        ?string $tag = null
    ): void {
        if (!$this->preferences->wants($adminId, $event, 'push')) {
            return;
        }

        $actorName = $actorId !== null ? $this->actorName($actorId) : '';

        $releaseAt = QuietHours::isExempt($event)
            ? null
            : QuietHours::releaseAt(
                $this->preferences->quietHours($adminId),
                app(HostClock::class)->nowFor($adminId)
            );

        try {
            $push = dispatch(new SendTaskPushNotification(
                $adminId,
                $spaceId,
                $event,
                $taskId,
                $subjectLine,
                $actorName,
                $linkPath,
                $tag
            ))->onQueue('notifications');

            if ($releaseAt !== null) {
                $push->delay($releaseAt);
            }
        } catch (Throwable $e) {
            // Same bargain as everything else on this path: telling somebody
            // must never fail the thing they are being told about.
            error_log('TaskNotifier: could not queue a push — ' . $e->getMessage());
        }
    }

    /**
     * Put this one in the reader's pile instead of posting it, if they asked.
     *
     * ⚠️ QUIET HOURS AND BATCHING ARE NOT STACKED. A held item is not also
     * delayed: the sweep that sends the summary is the thing that respects the
     * window, so an item batched at 23:40 goes out in the first summary after
     * the window closes rather than an hour after that. Two delays applied to
     * one message is how "you will hear at 08:00" quietly becomes 09:00.
     *
     * ⚠️ AND A REFUSAL FROM THE PILE SENDS IT NOW. {@see TaskNotificationBatch::hold()}
     * answers false where it could not take the row — a table an instance has
     * not migrated yet, a write that lost a race — and the mail then goes out
     * on its own, which is exactly the behaviour that shipped before batching
     * existed. Losing somebody's news to protect a courtesy would be the worst
     * possible trade.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $event
     * @param int|null $taskId
     * @param string $subjectLine
     * @param string $actorName
     * @param string|null $linkPath
     * @return bool Whether it is now waiting, and must not also be posted.
     */
    private function heldForLater(
        int $adminId,
        int $spaceId,
        string $event,
        ?int $taskId,
        string $subjectLine,
        string $actorName,
        ?string $linkPath
    ): bool {
        if (!$this->preferences->isBatched($adminId, $event)) {
            return false;
        }

        return app(TaskNotificationBatch::class)
            ->hold($adminId, $spaceId, $event, $taskId, $subjectLine, $actorName, $linkPath);
    }

    /**
     * Who caused the event, by name.
     *
     * @param int $adminId
     * @return string
     */
    private function actorName(int $adminId): string
    {
        // ⚠️ THE LOCAL CACHE STAYS. HostDirectory memoises too, but this class
        // is also constructed by hand in a dozen fixtures with a container that
        // may not survive between them — the property is what makes the
        // per-notifier repeat lookup free either way.
        if (!isset($this->actorNames[$adminId])) {
            $this->actorNames[$adminId] = app(HostDirectory::class)->user($adminId)['name'] ?? '';
        }

        return $this->actorNames[$adminId];
    }

    /**
     * Log one notification and return the id the bell will key on.
     *
     * ⚠️ This row is also what the bell reads to decide whether the reader may
     * still see the notification: it carries `space_id`, so a space-level
     * notification is scoped exactly like a task-level one, and a membership
     * revoked after the write hides both.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param string $event
     * @param int|null $taskId Null for a space-level notification.
     * @return int|null Null when the row could not be written.
     */
    private function record(int $spaceId, int $adminId, string $event, ?int $taskId): ?int
    {
        try {
            return (int) DB::table('alerts')->insertGetId([
                'task_id' => $taskId,
                'space_id' => $spaceId,
                'user_id' => $adminId,
                'event' => $event,
                'created_at' => now(),
            ]);
        } catch (Throwable $e) {
            // ⚠️ FAILING TO NOTIFY MUST NEVER FAIL THE ACTION. A partially
            // migrated instance, or a table that is not there yet, would
            // otherwise make commenting on a task throw — losing the comment to
            // protect a notification. NotificationService takes the same view
            // of its own writes.
            error_log('TaskNotifier: could not record a notification — ' . $e->getMessage());

            return null;
        }
    }

    /**
     * Followers of a task, minus the person who caused the event.
     *
     * @param Task $task
     * @param int|null $actorId
     * @return int[]
     */
    private function followersExcept(Task $task, ?int $actorId): array
    {
        return DB::table('followers')
            ->where('task_id', $task->id)
            ->when($actorId !== null, fn ($q) => $q->where('user_id', '!=', $actorId))
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }
}
