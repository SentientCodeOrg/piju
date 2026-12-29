<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Comment;
use App\Models\Task;
use App\Services\Collab\CollabDocs;
use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Ordering\Rank;
use App\Services\Ordering\TextFold;
use App\Services\Ordering\RankOrder;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use Throwable;

/**
 * Creating, editing, moving and completing tasks.
 *
 * Holds the invariants the schema deliberately does not express:
 *
 *  - sub-tasks NEST, to TaskTree::MAX_DEPTH and no further;
 *  - a task is only ever grouped by a section of its own space;
 *  - assignment does NOT grant access, so an assignee who cannot see the space
 *    is refused rather than quietly added to it;
 *  - a soft-deleted task takes its sub-tasks with it, because the FK cascade
 *    fires on hard deletes only.
 *
 * ⚠️ WHERE A CARD SITS IS WRITTEN TWICE, AND THE TWO MUST AGREE. Every write
 * to `task_space_links.position` in this class also writes a
 * `task_space_links.rank` that puts the same rows in the same order — phase 3
 * stage 2 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`.
 * ⚠️ AND SINCE STAGE 4 THE **RANK** IS THE ONE THAT IS READ, with `position`
 * kept underneath it as the tie-break — see
 * {@see \App\Services\Ordering\RankOrder}. That does not make
 * `position` optional here: the WIRE is still an absolute index and every write
 * in this class still maintains it, which is what stage 5 changes. See
 * {@see rankAtEndOfGroup()} and {@see groupRanks()} for the two shapes the rank
 * write takes. ⚠️ THE WRITE IS UNCONDITIONAL NOW — the column is declared
 * NOT NULL in this product's own schema, so there is no instance without it and
 * nothing left to guard against. The `linksHaveRank()` probe that stood here
 * existed for Sentient OS, where a fixture could build the table from a
 * migration list that predated the column.
 *
 * ⚠️ A WRONG RANK WAS INVISIBLE UNTIL THAT FLIP, which is what
 * `tests/Tasks/OrderingRankTest.php` was written for: it asserts, group by
 * group, that ordering by `rank` and ordering by `position` are the same
 * sequence. `tests/Tasks/RankReadOrderTest.php` is the other half, and it comes
 * at it from the other direction — ranks that DISAGREE with the positions
 * beside them, so that a read still on `position` is a failing test.
 *
 * @package App\Services
 */
class TaskService
{
    /**
     * Every column {@see update()} can write.
     *
     * ⚠️ THE FILL LIST AND THE CONFLICT LIST ARE ONE LIST, and they have to be.
     * {@see splitOnBase()} refuses a field that has moved under the client, and
     * a field it checked but `update()` did not write would be a refusal about
     * a value nothing was going to store — while a field `update()` wrote but
     * this list did not name would be exactly the silent overwrite the whole of
     * Phase 4 exists to end. One constant, read in both places.
     *
     * The last three are not in `update()`'s `array_intersect_key()` because
     * each carries a rule that list cannot express — a parent to come back
     * with, a space to resolve an activity against — but all three ARE written
     * from the payload, which is the only question this list asks.
     *
     * @var array<int, string>
     */
    /**
     * The two ends of a group, for a drop that has no neighbour to name.
     *
     * ⚠️ AN ABSENCE COULD NOT CARRY THIS, WHICH IS THE WHOLE REASON THEY EXIST.
     * In the neighbour contract a null already means "no row on that side", so
     * `{after_id: null, before_id: null}` means head AND tail — an empty group.
     * An append that reused it would be indistinguishable from a drop into an
     * empty list, and the two want different ranks. Two callers genuinely mean
     * "the end" without being able to see it: the collapsed-heading promotion,
     * and the section picker, whose reader routinely has the target section's
     * rows off screen entirely.
     *
     * ⚠️ AND THEY REPLACE A SENTINEL WHOSE VALUE COLLIDED WITH A REAL LIMIT.
     * `section-move.js` said "the end" as `position: 100000`, which is also
     * {@see \App\Services\Ordering\Rank::MAX_GROUP} — the size past which a
     * group refuses to be ranked. Nothing depended on the coincidence, and a
     * sentinel that happens to equal a boundary is the kind of thing found by a
     * bug report rather than by reading.
     */
    public const AT_START = 'start';
    public const AT_END = 'end';

    public const EDITABLE_FIELDS = [
        'title', 'description', 'source_url', 'start_date', 'due_date',
        'due_time', 'duration_minutes', 'priority',
        'repeats_with_parent',
    ];

    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     * @param TaskNotifier $notifier
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events,
        private readonly TaskNotifier $notifier
    ) {
    }

    /**
     * The tree walker.
     *
     * Resolved from the container rather than injected: every test in this
     * product builds TaskService by hand with three arguments, and a fourth
     * would break all of them to say something none of them is about.
     *
     * @return TaskTree
     */
    private function tree(): TaskTree
    {
        return app(TaskTree::class);
    }

    /**
     * Who is named in a piece of prose.
     *
     * Resolved from the container for the reason tree() gives above.
     *
     * @return TaskMentions
     */
    private function mentions(): TaskMentions
    {
        return app(TaskMentions::class);
    }

    /**
     * The live channel.
     *
     * Resolved from the container for the reason tree() gives above — and it
     * MUST be the container's, never a `new` one: the broadcaster COLLECTS
     * touches and flushes when the request ends, so a second instance would
     * gather them and be thrown away with them still in it.
     *
     * ⚠️ THE TABLES BELOW ARE THE ONES `Task` MODEL EVENTS CANNOT SEE.
     * `registerTaskLiveBroadcaster()` hooks `Task::created/updated/deleted`, so
     * every ordinary edit already announces itself — but `followers` is written
     * with `DB::table()` and labels with a pivot `sync()`, and neither fires a
     * model event on the task. Both are drawn in the drawer and on the card, so
     * without this a colleague adding a label or following was invisible until
     * a reload, exactly as a comment was.
     *
     * @return TaskLiveBroadcaster
     */
    private function live(): TaskLiveBroadcaster
    {
        return app(TaskLiveBroadcaster::class);
    }

    /**
     * Create a task in a space.
     *
     * @param int $spaceId
     * @param array<string, mixed> $attributes title, description, section_id,
     *          parent_task_id, assigned_to, start_date, due_date, due_time,
     *          priority — plus `label_ids` and `new_labels`, which the
     *          quick-add box sends and {@see labelOnCreate()} applies inside
     *          the insert's own transaction, and `repeat`, which
     *          {@see repeatOnCreate()} applies in the same one.
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function create(int $spaceId, array $attributes, int $actorId): Task
    {
        $this->assertCanEdit($spaceId, $actorId);

        return $this->insert($spaceId, $attributes, $actorId);
    }

    /**
     * Create a task WITHOUT checking the actor may edit the space.
     *
     * ⚠️ SYSTEM CALLERS ONLY — today that is {@see TaskRecurrenceService} and
     * nothing else. It exists because a repeating task's authorisation happened
     * when the rule was written, not when the occurrence appears:
     *
     *  - the scheduled spawner has no actor at all, and
     *  - completing a task you were assigned may spawn the next one, and
     *    completing is a COMMENTER-level right — requiring edit here would mean
     *    a recurring task assigned to a commenter silently stopped repeating
     *    the first time they closed one.
     *
     * Every other rule still applies: the assignee is checked, the parent and
     * section must belong to the space, and the event is recorded.
     *
     * ⚠️ `$notify` IS THE ONE THING A BULK CALLER TURNS OFF, and it is the same
     * argument {@see copyDescendants()} makes: copying a plan with twenty rows
     * in it is ONE act, and twenty "you have been assigned" notifications for
     * work that already existed is the product teaching people to ignore it.
     * Everything else insert() does — the event, the follower, the reminder,
     * the kind rules, the position — happens either way, because a task that
     * skipped those is not a task, it is a row.
     *
     * @param int $spaceId
     * @param array<string, mixed> $attributes As {@see create()}.
     * @param int $actorId Who the occurrence is recorded as created by.
     * @param bool $notify Whether an assignee is told. False for bulk copies.
     * @return Task
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function createForSystem(int $spaceId, array $attributes, int $actorId, bool $notify = true): Task
    {
        // ⚠️ THE ONE KEY THIS PATH MAY NOT CARRY. `new_labels` makes a label
        // that did not exist, which needs edit on the board — and this method
        // exists precisely to skip the edit check. No system caller sends it
        // today; stripping it here means none can start to by accident, rather
        // than the rule living in a comment somebody has to read. Attaching
        // labels that already exist is still allowed: `label_ids` is filtered
        // against the board either way.
        // ⚠️ AND THE RULE, for the same reason and one more. Writing one needs
        // edit on the space, which this path does not check — and the only
        // system caller there is IS the spawner, which repoints the rule it
        // already has onto the occurrence it just made. A `repeat` arriving
        // here would give that occurrence a second rule of its own.
        unset($attributes['new_labels'], $attributes['repeat']);

        return $this->insert($spaceId, $attributes, $actorId, $notify);
    }

    /**
     * The mechanical half of creating a task, with no access check of its own.
     *
     * @param int $spaceId
     * @param array<string, mixed> $attributes
     * @param int $actorId
     * @return Task
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    private function insert(int $spaceId, array $attributes, int $actorId, bool $notify = true): Task
    {
        $token = $this->clientToken($attributes);

        // ⚠️ A RETRY IS NOT A SECOND TASK. Every composer shuts its input for
        // the round trip, so nobody adds a task twice by pressing Enter twice —
        // but no client guard can cover a request that failed IN TRANSPORT
        // AFTER THIS METHOD COMMITTED. A timeout, a 502, a connection dropped
        // on a train: the reader is told "Could not save", the box comes back,
        // and pressing Enter again is the obvious thing to do. At this endpoint
        // that second press is indistinguishable from somebody deliberately
        // adding a second task with the same name — unless the client says so,
        // which is what the token is.
        //
        // Answered with the task that already exists rather than an error: from
        // where the reader stands the create DID work, and the row they end up
        // looking at is the one the first attempt made.
        if ($token !== null) {
            $existing = $this->taskForToken($token, $spaceId, $actorId);

            // ⚠️ A TRASHED ROW IS NOT ADOPTED. The token is still spent
            // (`uniq_tasks_client_token` is global and does not exempt the
            // bin), but resurrecting a binned task under a client that
            // thinks it is minting a fresh one is worse than the 500 this
            // used to avoid — the insert below collides with the very same
            // index and is refused the same way a genuine duplicate is,
            // through the `catch (QueryException $e)` below.
            if ($existing !== null && !$existing->trashed()) {
                return $existing;
            }
        }

        $sectionId = $this->resolveSectionId($spaceId, $attributes['section_id'] ?? null);
        $parentId = $this->resolveParentId($spaceId, $attributes['parent_task_id'] ?? null);
        $assigneeId = $attributes['assigned_to'] ?? null;

        if ($assigneeId !== null) {
            $this->assertAssigneeCanSee((int) $assigneeId, $spaceId);
        }

        $task = new Task(array_intersect_key(
            $attributes,
            array_flip([
                'title', 'description', 'source_url', 'start_date', 'due_date',
                'due_time', 'duration_minutes',
                'priority',
            ])
        ));


        // The kind, validated here rather than trusted: this is the only path
        // that creates a task, so an unknown string reaching the column would
        // reach every screen that switches on it.
        $type = (string) ($attributes['type'] ?? Task::TYPE_TASK);
        $task->type = in_array($type, Task::TYPES, true) ? $type : Task::TYPE_TASK;

        $this->applyKindRules($task);
        // ⚠️ BEFORE THE REMINDER, like every other rule that can move a date:
        // the trigger is derived from the dates once they are settled.
        $this->applyDateOrder($task);

        // ⚠️ `priority` is NOT NULL with a database default, and a default only
        // applies when the column is left OUT of the insert. Passing an
        // explicit null — which is exactly what copying an unsaved model's
        // unread attribute does — puts null in the statement and the insert
        // fails. Said here rather than left to the callers, because every one
        // of them would have to remember it.
        if (($task->priority ?? '') === '') {
            $task->priority = Task::PRIORITY_MEDIUM;
        }

        // ⚠️ A SUB-TASK HAS NO SECTION — the rule reparent() has always
        // enforced ("a section on one is a claim no screen makes"), now
        // enforced on CREATE too rather than left to client discipline. A
        // hand-crafted POST carrying both keys used to write a sub-task INTO
        // a section: drawn under its parent yet counted by the section — and
        // filed into a DONE section it arrived already completed, ticked by a
        // column it is never drawn in.
        if ($parentId !== null) {
            $sectionId = null;
        }

        $task->space_id = $spaceId;
        $task->parent_task_id = $parentId;
        $task->assigned_to = $assigneeId;
        $task->created_by = $actorId;
        $task->updated_by = $actorId;
        $task->created_at = now();
        $task->updated_at = now();

        // ⚠️ READ AND WRITE IN ONE TRANSACTION. nextPosition() is a `max()`, so
        // two creates landing in the same group at the same moment both read
        // the same highest position and both claim it — two rows numbered 3,
        // and an order that then depends on which id the list happens to sort
        // by. Measured on the dev database: a double-submit put two sub-tasks
        // at position 2.
        //
        // ⚠️ AROUND THE INSERT AND NOTHING ELSE. The followers, the event and
        // the assignment notification below all write too, and holding this
        // lock across them would keep every other create in the same group
        // waiting on a notification.
        // ⚠️ ASSIGNED ONLY WHEN THERE IS ONE, and not merely for tidiness:
        // setting it to null would put the column in every INSERT this method
        // makes, and every fixture that builds a `tasks` table from a list of
        // migrations — a dozen of them — would have to gain this one to create
        // a task at all. A create with no token says nothing about the column.
        if ($token !== null) {
            $task->client_token = $token;
        }

        try {
            // ⚠️ THE LABELS ARE IN HERE, AND THE NOTIFICATIONS ARE NOT, and
            // that division is the whole reason this stayed inside the existing
            // transaction rather than growing an outer one around the method. A
            // label typed as `#urgent` in the quick-add box may have to be
            // CREATED, and a label that outlived the task it was invented for is
            // vocabulary nobody chose — so the two writes commit together. The
            // notifier below must stay outside: it queues a job, and a job
            // dispatched inside an open transaction can be picked up by a worker
            // before the row it is about is visible.
            DB::transaction(function () use ($task, $spaceId, $sectionId, $parentId, $attributes, $actorId) {
                // ⚠️ READ BESIDE nextPosition() AND FROM THE SAME GROUP. Both
                // say "the end of this list" and they have to mean the same
                // list, or the two orderings disagree the moment a sub-task is
                // created — see rankAtEndOfGroup(), which takes the same three
                // arguments for exactly that reason. Read BEFORE the row
                // exists, like the position it stands beside.
                $rank = $this->rankAtEndOfGroup($spaceId, $sectionId, $parentId);

                $task->save();

                // ⚠️ THE MEMBERSHIP IS WRITTEN HERE, IN THE SAME TRANSACTION.
                // A task is on at least one board, and a row in `tasks` with no
                // row in `task_space_links` is invisible to every board query
                // in the product — so the two commit together or neither does.
                // Membership itself belongs to TaskSpaceLinkService, which is
                // the one gate for an act that decides who can read a task.
                app(TaskSpaceLinkService::class)->createHome($task, $actorId, $sectionId);

                // ⚠️ A SECOND STATEMENT RATHER THAN A FIFTH ARGUMENT TO
                // createHome(). That method belongs to TaskSpaceLinkService,
                // which has its own membership writes to dual-write and its own
                // commit to do it in; widening its signature from here would
                // land the same change in two commits at once and leave
                // whichever went second rebasing over it. Inside the create's
                // own transaction, so the row and its rank commit together —
                // and skipped entirely while the column is absent.
                $this->writeLinkRank((int) $task->id, $spaceId, $rank);

                $this->labelOnCreate($task, $spaceId, $attributes, $actorId);
                $this->repeatOnCreate($task, $attributes, $actorId);
            });
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path. Two retries arriving at the SAME MOMENT both find nothing
            // there and both come here; `uniq_tasks_client_token` breaks the
            // tie, and the loser reads the winner back rather than failing a
            // create that, as far as anybody outside can tell, worked.
            $duplicate = $token === null
                ? null
                : $this->taskForToken($token, $spaceId, $actorId);

            // ⚠️ A TRASHED WINNER IS REFUSED, NOT READ BACK — same rule as
            // the lookup above. Rethrown as the SAME exception, so a caller
            // that reached here because a trashed row's token collided sees
            // the ordinary duplicate-token refusal, never an adopted task.
            if ($duplicate === null || $duplicate->trashed()) {
                throw $e;
            }

            return $duplicate;
        }

        if ($sectionId !== null && $this->sectionCompletes($sectionId)) {
            $this->markComplete($task, $actorId);
        }

        $this->follow($task, $actorId);

        if ($assigneeId !== null) {
            $this->follow($task, (int) $assigneeId);

            // ⚠️ `$notify` is false for the sub-tasks of a DUPLICATE, and for
            // nothing else. Copying a plan with twenty rows in it is one act,
            // and twenty "you have been assigned" notifications for work that
            // already existed is the product teaching people to ignore it. The
            // top-level copy still announces itself: that one IS new work.
            if ($notify) {
                $this->notifier->assigned($task, (int) $assigneeId, $actorId);
            }
        }

        $this->events->created($task, $actorId);

        return $task;
    }

    /**
     * Split an edit into what may be written and what has moved underneath it.
     *
     * Phase 4 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. An
     * edit may say what it was BASED on — field name to the value the client
     * last saw — and this answers, per field, whether that is still true. What
     * the answer means is argued in {@see EditBase}; this method is the part
     * that needs a task and a reader.
     *
     * ⚠️ A SEPARATE METHOD RATHER THAN AN ARGUMENT TO update(), AND THAT IS THE
     * WHOLE OF HOW "NO BASE, NO BEHAVIOUR" IS KEPT TRUE. `update()` is reached
     * from four places in application code — the edit endpoint, the schedule
     * endpoint, the checklist tick and the bulk priority change — and from
     * eleven test files besides, and every one of them keeps the method it has
     * always called, byte for byte. A caller that wants the check asks for the
     * split first and hands on what came back; a caller that does not never
     * learns this exists.
     *
     * ⚠️ IT ASSERTS EDIT RIGHTS, though `update()` will assert them again.
     * Otherwise an edit whose every field conflicted would be answered 409 —
     * "the state has moved" — to somebody who was never allowed to write in the
     * first place, and the honest answer to them is the 403 or 404 they would
     * have got before this phase existed. The check is memoised in
     * TaskAccessService, so asking twice costs nothing.
     *
     * ⚠️ ONLY THE FIELDS THIS SERVICE WRITES ARE CHECKED — see
     * {@see EDITABLE_FIELDS}. `label_ids`, `client_token` and `repeat` travel
     * through untouched: they are not columns `update()` fills, so a base
     * naming one would raise a conflict about a value nothing was going to
     * store, and a reader would have no way to clear it.
     *
     * @param Task $task
     * @param array<string, mixed> $attributes What is being written.
     * @param array<string, mixed> $base What the client last saw, per field.
     * @param int $actorId
     * @param bool $fork A close while disconnected from a live room (plan
     *        `2026-10-05-collaborative-editing-build-plan.md` §5.5): the room may have
     *        moved the description, so it is a conflict (`yours`) unless it already says it.
     * @return array{
     *     apply: array<string, mixed>,
     *     applied: array<int, string>,
     *     conflicts: array<int, array{field: string, yours: string|null, theirs: string|null}>
     * }
     * @throws TaskAccessDenied
     */
    public function splitOnBase(Task $task, array $attributes, array $base, int $actorId, bool $fork = false): array
    {
        $this->assertCanEditTask($task, $actorId);

        $checkable = array_flip(self::EDITABLE_FIELDS);
        $written = array_intersect_key($attributes, $checkable);

        if ($fork && array_key_exists('description', $written)) {
            // A base no stored value can equal: only the description itself applies.
            $base['description'] = "\u{1}fork";
            // An unload right after typing: the room may hold these words unstored, or be storing
            // them now. Asked first, so a column that then says them is no conflict and no comment.
            app(CollabDocs::class)->flush($task);
        }

        if ($base === []) {
            // The path every caller written before this phase takes, and it
            // reads the payload's own values rather than re-deriving them.
            return [
                'apply' => $attributes,
                'applied' => array_keys($written),
                'conflicts' => [],
            ];
        }

        // ⚠️ getOriginal() AND NOT THE MODEL'S CURRENT ATTRIBUTES, for the same
        // reason update() reads it before filling: what a field WAS is
        // unreadable the moment anything has filled the model. It applies the
        // casts, so `due_date` arrives here as a Carbon — which is why EditBase
        // compares in string space rather than with `===`.
        $split = EditBase::split(
            $written,
            array_intersect_key($base, $checkable),
            array_intersect_key($task->getOriginal(), $checkable)
        );

        if ($fork) {
            foreach ($split['conflicts'] as $conflict) {
                if ($conflict['field'] === 'description') {
                    $this->keepForkedDescription($task, (string) $conflict['yours'], $actorId);
                }
            }
        }

        return [
            // The keys this endpoint does not write are added back unchanged:
            // they were never checked, so they were never refused.
            'apply' => array_diff_key($attributes, $checkable) + $split['apply'],
            'applied' => $split['applied'],
            'conflicts' => $split['conflicts'],
        ];
    }

    /**
     * P8: a `fork` description save that finds its task in the bin — the words were typed in a room
     * the bin ended. A classic save answers 404 there and the words are in no row; these are kept as
     * a comment on the binned task (D13's rule), which restoring it brings back.
     *
     * @return array<int, array{field: string, yours: string, theirs: string}>|null Null: not in the
     *         reader's bin, the caller's 404 stands. Empty: the bin row already says the words.
     * @throws TaskAccessDenied
     */
    public function keepForkOnBinned(int $taskId, string $text, int $actorId): ?array
    {
        $task = Task::onlyTrashed()->visibleTo($actorId)->find($taskId);

        if ($task === null) {
            return null;
        }

        TenantContext::actIn((int) $task->tenant_id);
        $this->assertCanEditTask($task, $actorId);
        $theirs = (string) $task->description;

        if (trim($text) === trim($theirs)) {
            return [];
        }

        $this->keepForkedDescription($task, $text, $actorId);

        return [['field' => 'description', 'yours' => $text, 'theirs' => $theirs]];
    }

    /**
     * A description a client left a live room holding, refused as a conflict (`fork`): the 409 answers
     * a page that may be gone (an unload), so the words are kept as a comment by their writer, once.
     * Written straight to `comments`, as the collaboration store's D13 does, so no mention or follow
     * notifies anybody a second time.
     */
    private function keepForkedDescription(Task $task, string $text, int $actorId): void
    {
        $token = 'fork-' . sha1($task->id . "\0" . $actorId . "\0" . $text);

        if (trim($text) === '' || Comment::withTrashed()->withoutGlobalScope(Comment::PERSONAL_SCOPE)->where('client_token', $token)->exists()) {
            return;
        }

        Comment::create([
            'task_id' => $task->id, 'user_id' => $actorId, 'client_token' => $token, 'created_at' => now(),
            'body' => __('app.collab_description_kept') . "\n\n" . $text,
        ]);
        $this->live()->touchTask($task);
    }

    /**
     * Edit a task's own fields.
     *
     * Assignment, section and space are not settable here — each changes who is
     * notified or who can read the task, so each has its own method.
     *
     * ⚠️ THIS METHOD KNOWS NOTHING ABOUT CONFLICTS, DELIBERATELY. Phase 4's
     * per-field check lives in {@see splitOnBase()}, which a caller runs FIRST
     * and whose `apply` list it then hands here. Teaching this method to take a
     * base would have changed the behaviour of all eleven of its callers at
     * once, and the one rule that phase has is that an edit carrying no base
     * behaves exactly as it did before.
     *
     * @param Task $task
     * @param array<string, mixed> $attributes
     * @param int $actorId
     * @param bool $live A live room's store (plan §5.5): the `described` entry
     *        coalesces per author (D12) and the space's message says `live_doc`.
     * @param array<int,int> $typists A live store's people who typed since the last one, oldest
     *        first: each gets their own `described` entry (D12), not only the writer.
     * @return Task
     * @throws TaskAccessDenied
     */
    public function update(Task $task, array $attributes, int $actorId, bool $live = false, array $typists = []): Task
    {
        $this->assertCanEditTask($task, $actorId);

        // ⚠️ READ BEFORE fill(), FOR THE SAME REASON THE MENTIONS ARE. What a
        // field WAS is unreadable the moment the model is filled, and four of
        // the timeline's sentences are about exactly that — "moved the deadline
        // from the 4th", "it was called X". Eloquent's own `getChanges()` says
        // what moved; only this says what it moved from.
        $before = $task->getOriginal();

        // ⚠️ READ BEFORE fill(), and only when the payload carries the prose.
        // Who was already named is the only way to tell a NEW mention from one
        // that has been in the description since somebody wrote it — and the
        // drawer saves on every pause, so notifying everybody named on each
        // save would tell the same three people once a sentence.
        $namedBefore = array_key_exists('description', $attributes)
            ? $this->mentions()->inTask((string) ($task->description ?? ''), $task)
            : null;

        $task->fill(array_intersect_key(
            $attributes,
            array_flip([
                'title', 'description', 'source_url', 'start_date', 'due_date',
                'due_time', 'duration_minutes',
                'priority',
            ])
        ));

        // ⚠️ HANDLED HERE RATHER THAN IN THE fill() LIST ABOVE, because it
        // carries a rule that list cannot express: it means nothing on a
        // top-level task, which has no parent to come back with. Storing true
        // on one would be a fact no screen could show and no spawn could read.
        //
        // Absent means "leave it", like every field on this path.
        if (array_key_exists('repeats_with_parent', $attributes) && $task->parent_task_id !== null) {
            $task->repeats_with_parent = (bool) $attributes['repeats_with_parent'];
        }

        // Absent means "leave it": the drawer edits one field at a time and
        // posts only what changed, so a payload without the key must not
        // unlink the task from its activity.
        // ⚠️ A time with no date is invisible. Every screen keys off due_date —
        // the board chip, the calendar grid, the digest, the header bell — so a
        // due_time left behind by a cleared date is data nobody can see and the
        // next date silently inherits it.
        //
        // ⚠️ THE LENGTH IS NOT CLEARED WITH IT, and that is the difference
        // between the two. A time is WHEN, and a when with no day is a lie; a
        // duration is HOW LONG, which is still true of the task while nobody
        // has said when — and a reader who clears a date to reschedule should
        // not have to retype "45 minutes" when they set the new one.
        if ($task->due_date === null) {
            $task->due_time = null;
        }

        // And the kind's own rules, which used to be applied on create and on
        // conversion but not here — so editing a milestone, or dragging one on
        // the calendar (which routes through this method), could give it back
        // the start date the conversion had just warned the reader it would
        // lose, and the timeline would draw it as a bar again.
        $this->applyKindRules($task);
        // ⚠️ AND THE ORDER OF THE TWO DATES, which a payload carrying only one
        // of them cannot be checked for anywhere else. See applyDateOrder().
        $this->applyDateOrder($task);

        $task->updated_by = $actorId;
        $task->updated_at = now();
        $task->save();

        // ⚠️ AFTER THE SAVE, and after every date rule above has settled —
        // TaskReminders::rearm() re-derives every person's `task_reminders`
        // row from the task's OWN dates, in each row's owner's zone, and
        // clears a row's `sent_at` only when its instant actually moved. This
        // replaces the old `applyReminder()`, which materialised a single
        // `tasks.remind_at` — see dev-docs/2026-09-25-multiple-task-reminders.md.
        app(TaskReminders::class)->rearm($task);

        // ⚠️ AFTER THE SAVE, BECAUSE `getChanges()` IS ONLY TRUE THEN. Before
        // it, `isDirty()` would report what was filled rather than what
        // actually differed — a drawer that posts the field it just re-typed
        // identically would write a row saying nothing happened.
        $this->recordEdits($task, $actorId, $before, $live, $typists);

        if ($live) {
            app(TaskLiveBroadcaster::class)->liveDoc();
        }

        // ⚠️ A HANDLE IN A DESCRIPTION USED TO NOTIFY NOBODY, and the @ picker
        // was switched off in the box for exactly that reason — a tag that does
        // nothing is worse than no tag. It reaches people now, on the same
        // terms a comment's does: only the ones who can already read the task
        // (mentions never grant anything), only the ones newly named, and
        // naming somebody puts them on it so the notification is the start of
        // something rather than a single ping about a task they then hear
        // nothing more about.
        if ($namedBefore !== null) {
            $fresh = TaskMentions::added(
                $namedBefore,
                $this->mentions()->inTask((string) ($task->description ?? ''), $task)
            );

            $this->notifier->mentioned($task, $fresh, $actorId);

            foreach ($fresh as $adminId) {
                $this->follow($task, $adminId);
            }
        }

        return $task;
    }

    /**
     * One row per field that actually moved.
     *
     * ⚠️ ONE ROW PER FACT, NEVER ONE "UPDATED" ROW WITH A DIFF IN IT. A type
     * per fact is what lets the feed filter, count and translate; a diff blob
     * is a payload nothing can index and every reader has to re-interpret. The
     * drawer saves one field at a time in the ordinary case, so this usually
     * writes one row — but a paste into the quick editor can move three, and
     * three sentences is what happened.
     *
     * ⚠️ FOUR FIELDS, AND THE OTHERS ARE DELIBERATELY SILENT. A start date, a
     * duration, a reminder offset and a repeat rule are all edited far more
     * often than they are asked about, and a timeline that recorded every one
     * of them would bury "she moved the deadline" under bookkeeping. They can
     * be added the day somebody asks the record a question it cannot answer.
     *
     * @param Task $task Already saved.
     * @param int $actorId
     * @param array<string, mixed> $before `getOriginal()` from before the fill.
     * @param bool $live A live room's store: see TaskEventRecorder::described().
     * @param array<int,int> $typists See update().
     * @return void
     */
    private function recordEdits(Task $task, int $actorId, array $before, bool $live = false, array $typists = []): void
    {
        $changes = $task->getChanges();

        if (array_key_exists('title', $changes)) {
            $this->events->renamed(
                $task,
                $actorId,
                (string) ($before['title'] ?? ''),
                (string) $changes['title']
            );
        }

        if (array_key_exists('due_date', $changes)) {
            $this->events->dueDateChanged(
                $task,
                $actorId,
                $this->ymd($before['due_date'] ?? null),
                $this->ymd($changes['due_date'])
            );
        }

        if (array_key_exists('priority', $changes)) {
            $this->events->priorityChanged(
                $task,
                $actorId,
                $this->knownPriority($before['priority'] ?? null),
                $this->knownPriority($changes['priority'])
            );
        }

        if (array_key_exists('description', $changes)) {
            // The fact, never the text — see Activity::TYPE_DESCRIBED.
            $together = $live && $typists !== [] ? $typists : [$actorId];
            $at = now();

            foreach ($together as $who) {
                $this->events->described($task, $who, $live, $together, $at);
            }
        }
    }

    /**
     * A stored date as the payload wants it: `Y-m-d`, or null.
     *
     * ⚠️ THE COLUMN AND THE CAST DISAGREE ABOUT SHAPE, which is why this
     * exists. `getOriginal()` hands back what MySQL returned — a string, and on
     * some paths one with a time on the end — while `getChanges()` can hand
     * back whatever was filled, including a Carbon. Both have to leave here as
     * the same ten characters or a sentence built from them reads two ways.
     *
     * @param mixed $value
     * @return string|null
     */
    private function ymd($value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }

        return substr((string) $value, 0, 10);
    }

    /**
     * A stored priority, or null for anything that is not one.
     *
     * ⚠️ Checked because the sentence builds a translation key out of it, and
     * `__('app.priority_' . $whatever)` returns the key itself — which is
     * truthy, and would be printed at the reader.
     *
     * @param mixed $value
     * @return string|null
     */
    private function knownPriority($value): ?string
    {
        return in_array($value, Task::PRIORITIES, true) ? (string) $value : null;
    }

    /**
     * The facts a task's KIND decides, wherever the task was written.
     *
     * ⚠️ One place, called by every write. A milestone is a point in time, so
     * it has no start date; an approval is the only kind that can carry a
     * decision. Both rules used to be spelled out at each write site, and the
     * one that was missed — {@see update()} — is reachable from the drawer and
     * from a calendar drag.
     *
     * @param Task $task
     * @return void
     */
    /**
     * A task never starts after it is due.
     *
     * ⚠️ THE WRITE THAT BREAKS IT SENDS ONE DATE, WHICH IS WHY THIS IS HERE AND
     * NOT IN A FORM REQUEST. {@see \App\Http\Requests\ScheduleRequest}
     * refuses an inverted PAIR — but the right-click menu's deadline strip, the
     * agenda's all-day drop and the chip drag all send `due_date` ALONE, so the
     * pair rule has nothing to compare and the row lands with a start after its
     * due date. Nothing rejected it, and nothing drew it either: the calendar
     * stopped treating it as work that lasts, and the timeline drew a bar of
     * negative width.
     *
     * ⚠️ THE START MOVES, NOT THE DUE DATE. The reader said "due Tuesday" and
     * that is the instruction; a range that cannot contain it collapses onto
     * it, which is a thing the calendar can say — a task on one day. Clearing
     * the start instead would throw away the fact that this is work that lasts,
     * and shifting it by the same distance would invent a plan nobody typed.
     *
     * One place, called by every write, exactly like {@see applyKindRules()}.
     *
     * @param Task $task
     * @return void
     */
    private function applyDateOrder(Task $task): void
    {
        if ($task->start_date === null || $task->due_date === null) {
            return;
        }

        if ($task->start_date->greaterThan($task->due_date)) {
            $task->start_date = $task->due_date->copy();
        }
    }

    private function applyKindRules(Task $task): void
    {
        if ($task->kind() === Task::TYPE_MILESTONE) {
            $task->start_date = null;
        }

        if ($task->kind() !== Task::TYPE_APPROVAL) {
            $task->approval_status = null;
        }
    }

    /**
     * Replace the labels on a task.
     *
     * The whole set, not a delta: the picker knows what it is showing, and a
     * bad add/remove pair on a task two people are editing leaves a set neither
     * of them chose. Sending the set makes the last writer's intent the result.
     *
     * ⚠️ A LABEL FROM ANOTHER SPACE IS DROPPED, NOT REFUSED. `task_labels` rows
     * are per-space or org-wide (`space_id IS NULL`), and an id from a space
     * the actor cannot see would otherwise be a probe: a 422 says "that label
     * exists", silence says nothing. Whatever survives the filter is what gets
     * written.
     *
     * @param Task $task
     * @param int[] $labelIds
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     */
    public function setLabels(Task $task, array $labelIds, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);

        $before = $task->labels()->get(['labels.id', 'labels.name'])
            ->map(fn ($label): array => ['id' => (int) $label->id, 'name' => (string) $label->name])
            ->keyBy('id');

        $allowed = $this->labelsAllowedIn((int) $task->space_id, $labelIds)
            ->map(fn ($label): array => ['id' => (int) $label->id, 'name' => (string) $label->name])
            ->keyBy('id');

        $task->labels()->sync($allowed->keys()->all());

        $added = $allowed->diffKeys($before)->values()->all();
        $removed = $before->diffKeys($allowed)->values()->all();

        // No event for a no-op: syncing the same set is not a thing that
        // happened, and a timeline full of them hides the changes.
        //
        // ⚠️ AND NO LIVE MESSAGE EITHER, FOR THE SAME REASON. `sync()` fires no
        // model event on the task — a pivot write is not a `Task::updated`, and
        // neither model declares `$touches` — so this is the only thing telling
        // the boards that a label moved. Gated on the same condition as the
        // timeline entry: the picker sends its whole set on every close, so an
        // ungated touch would make merely opening it a redraw for everybody.
        if ($added !== [] || $removed !== []) {
            $this->events->labelled($task, $actorId, $added, $removed);
            $this->live()->touchTask($task);
        }

        return $task;
    }

    /**
     * The labels a task is born with, attached inside the create's own
     * transaction.
     *
     * ⚠️ NO EVENT IS RECORDED. `TaskEventRecorder::labelled()` says "these were
     * added and those taken away", which is a change to a task that already
     * existed; on a create there is nothing to change from, and the timeline
     * already opens with the create itself. A first line reading "added
     * urgent" under a line reading "created" is one act told twice.
     *
     * ⚠️ AND NOT {@see setLabels()}, for the same reason plus two more: it
     * re-asserts an edit right the caller already asserted, and it reads the
     * labels the task carries before the write — which on a row saved one
     * statement ago is a query with a known answer.
     *
     * @param Task $task Already saved.
     * @param int $spaceId
     * @param array<string, mixed> $attributes The create's own payload.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function labelOnCreate(Task $task, int $spaceId, array $attributes, int $actorId): void
    {
        $ids = array_map('intval', (array) ($attributes['label_ids'] ?? []));
        $names = (array) ($attributes['new_labels'] ?? []);

        if ($names !== []) {
            $ids = array_merge($ids, $this->labelIdsForNames($spaceId, $names, $actorId));
        }

        if ($ids === []) {
            return;
        }

        // ⚠️ FILTERED EVEN THOUGH HALF OF THESE WERE JUST MADE HERE. The other
        // half came out of a request, and an id naming another board's label is
        // the thing this allowlist exists to drop — the same guard setLabels()
        // makes on every edit.
        $task->labels()->sync($this->labelsAllowedIn($spaceId, $ids)->pluck('id')->all());
    }

    /**
     * The repeat rule a create was written with.
     *
     * ⚠️ INSIDE THE CREATE'S OWN TRANSACTION, for the reason `new_labels` is:
     * the quick-add box reads "every monday" out of the same sentence it reads
     * the title out of, and a rule written by a SECOND request is a rule that
     * is quietly absent whenever that request is the one that fails. A task
     * that was asked to repeat and does not is indistinguishable, on every
     * screen in this product, from one nobody asked to repeat.
     *
     * ⚠️ THE RULE SERVICE IS THE ONE THAT WRITES IT, never this class reaching
     * into `task_recurrences`. It clamps the interval, refuses a sub-task,
     * chooses the mode and decides the first run date — four decisions that
     * would otherwise have a second opinion here.
     *
     * ⚠️ AND IT CHECKS EDIT RIGHTS AGAIN, which is not redundant: this method
     * is reached from {@see createForSystem()} too, and that path skipped the
     * check on purpose. The key is stripped there rather than trusted not to
     * be sent — see the note on it.
     *
     * ⚠️ A REPEAT FILED INTO A DONE SECTION COMPLETES ON ARRIVAL and spawns its
     * next occurrence immediately, because the section rule below the
     * transaction calls markComplete(). That is the honest reading of both
     * instructions given at once; it is not a case worth a special rule.
     *
     * @param Task $task
     * @param array<string, mixed> $attributes
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function repeatOnCreate(Task $task, array $attributes, int $actorId): void
    {
        $rule = $attributes['repeat'] ?? null;

        if (!is_array($rule) || ($rule['frequency'] ?? null) === null) {
            return;
        }

        $this->recurrences()->set($task, $rule, $actorId);
    }

    /**
     * The rule writer.
     *
     * ⚠️ RESOLVED RATHER THAN INJECTED, and here that is a necessity rather
     * than the convenience tree() and mentions() explain: TaskRecurrenceService
     * takes a TaskService of its own — it is what spawns the next occurrence —
     * so a constructor argument in this direction would be a cycle the
     * container cannot resolve.
     *
     * @return TaskRecurrenceService
     */
    private function recurrences(): TaskRecurrenceService
    {
        return app(TaskRecurrenceService::class);
    }

    /**
     * Turn label NAMES into ids, making the ones that do not exist yet.
     *
     * ⚠️ FIND FIRST, CREATE SECOND, and case-insensitively — because the client
     * only sends a name it believed was new. Between the menu deciding that and
     * the request arriving, somebody else may have made it; creating blindly
     * would fail the whole create on a duplicate-name refusal about a label the
     * reader would have been happy to reuse.
     *
     * ⚠️ ORG-WIDE LABELS COUNT AS EXISTING. A name matching one of those
     * resolves to it rather than making a board-local twin, which is what the
     * menu offered and what {@see setLabels()} would accept.
     *
     * ⚠️ CREATED WITH NO COLOUR, deliberately: nobody picked one. A colour
     * invented here would be a decision the label carries for good, made by a
     * box that never asked.
     *
     * @param int $spaceId
     * @param array<int, mixed> $names
     * @param int $actorId
     * @return array<int, int>
     * @throws TaskAccessDenied When the actor may not add labels to this board.
     * @throws TaskRuleViolation
     */
    private function labelIdsForNames(int $spaceId, array $names, int $actorId): array
    {
        $wanted = [];

        foreach ($names as $name) {
            $name = trim((string) $name);

            if ($name === '') {
                continue;
            }

            // `#urgent #Urgent` is one label asked for twice, not two — and
            // the FIRST spelling is the one that becomes the label's name.
            // Last-one-wins would make the word on the board depend on how
            // somebody happened to capitalise a repeat of it.
            //
            // ⚠️ AND THE FOLD IS {@see TextFold}, BECAUSE THIS SCAN HAS TO
            // AGREE WITH THE GUARD IT EXISTS TO DODGE. The docblock above says
            // this method finds first and creates second so that a name
            // somebody else has just made is reused rather than sent to
            // {@see TaskSpaceService::createLabel()} to be refused. That guard
            // asks `lower(name)`, and `mb_strtolower()` is a different case
            // table: it folds `İstanbul` to `i` + U+0307 + `stanbul`, which
            // does not equal the `istanbul` `lower()` answers for an ASCII
            // `Istanbul` already on the board. So the scan called the name new,
            // `createLabel()` called it a duplicate, and the refusal — thrown
            // inside the create's own transaction — failed the WHOLE task.
            $wanted[TextFold::fold($name)] = $wanted[TextFold::fold($name)] ?? $name;
        }

        if ($wanted === []) {
            return [];
        }

        // access-checked: the caller asserted edit on this space — create()
        // does it, and createForSystem() strips `new_labels` rather than
        // reaching here at all — and this reads only that space's labels and
        // its OWN workspace's shared ones (see Label::scopeUsableOn()).
        $existing = Label::query()
            ->usableOn($spaceId)
            ->get(['id', 'name'])
            ->keyBy(fn ($label): string => TextFold::fold((string) $label->name));

        $space = null;
        $ids = [];

        foreach ($wanted as $key => $name) {
            if ($existing->has($key)) {
                $ids[] = (int) $existing->get($key)->id;

                continue;
            }

            // Resolved once, and only if something actually has to be made.
            //
            // access-checked: the caller asserted the actor's edit right on
            // THIS space id — create() does, and createForSystem() strips
            // `new_labels` rather than reaching here — so this loads the space
            // that right was checked against. It cannot carry visibleTo():
            // TaskSpaceService::createLabel() takes the model, and re-scoping
            // by the reader here would answer null for a board a SYSTEM actor
            // is legitimately writing to.
            $space = $space ?? Space::find($spaceId);

            if ($space === null) {
                continue;
            }

            $ids[] = (int) app(TaskSpaceService::class)
                ->createLabel($space, $name, null, $actorId)
                ->id;
        }

        return $ids;
    }

    /**
     * Of these label ids, the ones this board may actually carry.
     *
     * A board's own labels plus the org-wide ones — the allowlist that keeps a
     * foreign id in a request from being attached to anything. Shared by
     * {@see setLabels()} and {@see labelOnCreate()} so an edit and a create
     * cannot come to disagree about what a board's vocabulary is.
     *
     * ⚠️ NOT ACCESS-SCOPED ITSELF. Both callers assert the actor's edit right
     * on the space first; this only narrows a list of ids to that space.
     *
     * @param int $spaceId
     * @param array<int, mixed> $labelIds
     * @return \Illuminate\Database\Eloquent\Collection
     */
    private function labelsAllowedIn(int $spaceId, array $labelIds)
    {
        // access-checked: the caller asserted edit on this space, and this
        // reads only labels belonging to it or shared across its workspace.
        return Label::query()
            ->usableOn($spaceId)
            ->whereIn('id', array_map('intval', $labelIds))
            ->get(['id', 'name']);
    }

    /**
     * Assign a task, or clear its assignee by passing null.
     *
     * ⚠️ Assignment does not grant access. An assignee who cannot see the space
     * is refused with {@see AssigneeHasNoAccess}, which carries their id so the
     * caller can offer to add them as a member instead. Auto-adding them — what
     * Asana does — would turn one mis-click in an autocomplete into disclosure
     * of every task and comment in a private space.
     *
     * @param Task $task
     * @param int|null $assigneeId
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws AssigneeHasNoAccess
     */
    public function assign(Task $task, ?int $assigneeId, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);

        if ($assigneeId !== null) {
            $this->assertAssigneeCanSee($assigneeId, (int) $task->space_id);
        }

        $previous = $task->assigned_to === null ? null : (int) $task->assigned_to;

        $task->assigned_to = $assigneeId;

        $task->updated_by = $actorId;
        $task->updated_at = now();
        $task->save();

        // ⚠️ REASSIGNMENT MOVES NO REMINDER — since R1, deliberately (decision
        // 5 of dev-docs/2026-09-25-multiple-task-reminders.md): a
        // `task_reminders` row belongs to whoever set it, not to
        // `assigned_to`, so the old recipient's stays theirs and the new
        // assignee gets none unless they add one. This is a real behaviour
        // change from the single-offset column, which DID follow the
        // assignee — see that section's docblock.

        if ($assigneeId !== null) {
            $this->follow($task, $assigneeId);
            $this->notifier->assigned($task, $assigneeId, $actorId);
        }

        $this->events->assigned($task, $actorId, $assigneeId, $previous);

        return $task;
    }

    /**
     * Move a task within its space — to another section, another position, or
     * both.
     *
     * Dropping into a section marked as done completes the task, and dragging
     * it back out reopens it: the board is the control, so it has to mean what
     * it looks like it means.
     *
     * ⚠️ WHERE IT LANDS CAN BE SAID TWO WAYS, AND BOTH ARE ACCEPTED. Phase 3
     * stage 5 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`
     * turns the wire from an absolute index into a claim about neighbours:
     * `$afterId` and `$beforeId` name the rows the card now sits between, which
     * is the only shape of drop that is still TRUE when it arrives late — a
     * position is a fact about a list two other people have since reordered,
     * and replaying it overwrites their work. `$position` remains the answer
     * when neither neighbour is given.
     *
     * ⚠️ AND `$position` IS NOT DEPRECATED BY THIS COMMIT. `public/sw.js`
     * caches board pages and their assets deliberately, so for as long as a
     * cached page can still be open somewhere there is a reader running the
     * OLD JavaScript who will post the OLD shape; a hard swap would silently
     * misplace their drops. Taking the index out — with {@see resequence()},
     * {@see inGroupLock()} and the {@see linksHaveRank()} guard — is stage 3.6,
     * once no cached client can still send it. Keeping both is also what keeps
     * a rollback available.
     *
     * @param Task $task
     * @param int|null $sectionId Null moves it to the space's default bucket.
     * @param int $position Where the reader dropped it, as an absolute index
     *        into the group. Read ONLY when neither neighbour is given.
     * @param int $actorId
     * @param int|null $spaceId The board the drop happened on. Null is home.
     * @param int|null $afterId The id of the task the dropped one now sits
     *        AFTER. Null is the head of the group.
     * @param int|null $beforeId The id of the task it now sits BEFORE. Null is
     *        the tail of the group.
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function move(
        Task $task,
        ?int $sectionId,
        int $actorId,
        ?int $spaceId = null,
        ?int $afterId = null,
        ?int $beforeId = null,
        ?string $anchor = null
    ): Task {
        $this->assertCanEditTask($task, $actorId);

        // ⚠️ WHICH BOARD IS BEING REARRANGED. A task can be on several and sits
        // in a different section, at a different place, on each — so a drop
        // names the board it happened on. Absent, it is the home, which is what
        // every caller meant before a task could be anywhere else.
        $spaceId = $this->resolveMoveSpace($task, $spaceId, $actorId);

        $from = ['space_id' => $spaceId, 'section_id' => $this->sectionOnBoard($task, $spaceId)];
        $sectionId = $this->resolveSectionId($spaceId, $sectionId);

        $task->updated_by = $actorId;
        $task->updated_at = now();

        // ⚠️ WITHOUT resequence() THE MOVE DOES NOT SURVIVE A RELOAD. The
        // position was only ever written on the task being moved, so dropping
        // one at index 2 gave it the position the task already there has — and
        // the list is ordered by (position, id), which breaks that tie by id
        // rather than by where the reader just put it. Dragging a sub-task to
        // the end of three showed it at the end and reloaded it back into the
        // middle.
        //
        // ⚠️ AND IT IS A READ FOLLOWED BY A WRITE, so it needs the group to
        // itself. Two drops in the same group at once both read the old
        // numbering and both wrote a whole new one over it — the second from a
        // list that no longer existed — and the group came back with two rows
        // sharing a position, which is the exact state resequence() is there to
        // prevent. inGroupLock() holds the group across all of it; see it for
        // how the lock is taken and why it may run this closure twice.
        //
        // ⚠️ EVERYTHING THE CLOSURE NEEDS IS DERIVED INSIDE IT, because
        // inGroupLock() may run it twice. `$position` and the two neighbour ids
        // are the reader's own drop and survive a retry unchanged; the group's
        // numbering does not, which is why place() reads it fresh each time
        // rather than being handed a list from before the lock was taken.
        // ⚠️ ONE ROW, SO NO GROUP TO HOLD. A drop names its neighbours or an
        // end, and the rank minted between them belongs to the moving row
        // alone — nothing else in the group is rewritten, so there is no
        // read-then-rewrite for a lock to make safe. The transaction stays
        // because {@see renormaliseGroup()} may rewrite the group first and
        // that rescue and this write want to land together.
        DB::transaction(function () use (
            $task,
            $spaceId,
            $sectionId,
            $afterId,
            $beforeId,
            $anchor
        ): void {
            $this->place($task, $spaceId, $sectionId, $afterId, $beforeId, $anchor);
        });

        // ⚠️ AFTER the renumbering rather than between the save and it, which
        // is where this used to sit. Neither reads the other — resequence()
        // numbers rows and this one closes or reopens one — but completing a
        // REPEATING task creates its successor, and creating it inside the
        // group lock would hold that lock across a notification.
        //
        // ⚠️ REOPENING IS ABOUT LEAVING A DONE SECTION, not about changing
        // section. "Dragging it back out reopens it" means out of the section
        // whose meaning IS "done" — a task ticked complete in "To do" and then
        // filed under "In progress" was completed by a person, and a drag that
        // silently undoes that decision reads as data loss. This used to fire
        // on ANY section change of a completed task.
        if ($sectionId !== null && $this->sectionCompletes($sectionId)) {
            $this->markComplete($task, $actorId);
        } elseif (
            $task->completed_at !== null
            && $from['section_id'] !== null
            && $from['section_id'] !== $sectionId
            && $this->sectionCompletes((int) $from['section_id'])
        ) {
            $this->markReopened($task, $actorId);
        }

        $this->events->movedIfSomewhereElse($task, $actorId, $from, [
            'space_id' => $spaceId,
            'section_id' => $sectionId,
        ]);

        return $task;
    }

    /**
     * Tell every OTHER board the task draws on that its nesting changed.
     *
     * ⚠️ NESTING IS A FACT ABOUT THE TASK; A SECTION IS A FACT ABOUT A BOARD.
     * So `parent_task_id` changes once and is true everywhere, while the
     * section it was dropped into is true on one board only. The other boards
     * get the honest answer rather than a guess: a demoted task loses its
     * section there (a sub-task is drawn inside its parent and takes no place
     * in a column), and a promoted one arrives in the unsectioned bucket at the
     * end. There is no way to know which section over there means the same as
     * the one named here — the same reasoning that drops a task's field answers
     * when it leaves a board.
     *
     * @param Task $task Already carrying its new `parent_task_id`.
     * @param int $actingSpaceId The board the reader did it on, left alone here.
     * @param int|null $landsIn Only for the comment above; not written anywhere.
     * @return void
     */
    private function spreadReparentToOtherBoards(Task $task, int $actingSpaceId, ?int $landsIn): void
    {
        // access-checked: the actor's edit right over this task was asserted by
        // the caller, and these are that task's own membership rows.
        $others = DB::table('space_links')
            ->where('task_id', (int) $task->id)
            ->where('space_id', '!=', $actingSpaceId)
            ->pluck('space_id')
            ->map('intval')
            ->all();

        foreach ($others as $spaceId) {
            $parentId = $task->parent_task_id === null ? null : (int) $task->parent_task_id;

            $place = ['section_id' => null];

            // ⚠️ THE SAME APPEND, SAID THE OTHER WAY. The row is landing at the
            // end of that board's unsectioned bucket (or of its new parent's
            // children), so its rank has to be after everything already in the
            // group nextPosition() just counted — same board, same
            // `is_listed`, same section, same parent. Read BEFORE the update,
            // because the row is in that group once the update lands and
            // "after the last rank" would then mean after its own.
            //
            // ⚠️ AND A NULL IS WRITTEN AS A NULL. An unallocatable rank is the
            // same state as a row the backfill has not reached, which every
            // read falls through to `position` for — where keeping the rank the
            // row carried on its OLD group would be a claim about a list it has
            // just left, and since stage 4 a claim that DRAWS.
            $place['rank'] = $this->rankAtEndOfGroup($spaceId, null, $parentId);

            // access-checked: the ids came from the task's own membership rows
            // one block up, on a task whose edit right the caller asserted.
            DB::table('space_links')
                ->where('task_id', (int) $task->id)
                ->where('space_id', $spaceId)
                ->update($place);
        }
    }

    /**
     * Which board a move is happening on.
     *
     * ⚠️ IT MUST BE A BOARD THE TASK IS LISTED ON AND THE ACTOR CAN EDIT. The
     * union in {@see assertCanEditTask()} says they may rearrange this task
     * SOMEWHERE; it does not say they may rearrange it on a board they have no
     * role on, and a `space_id` in a payload is a number anybody can change.
     *
     * ⚠️ THE HOME BOARD INCLUDED. It used to be returned unchecked, so a
     * viewer on the home who edits the task through another board could
     * rearrange the home's columns — while the same reader as a viewer on a
     * linked board was refused there.
     *
     * @param Task $task
     * @param int|null $spaceId Null means the home board.
     * @param int $actorId
     * @param bool $checkHome False only for a reparent nobody dragged — the
     *        sub-tasks a delete promotes, whose right is the delete's own.
     * @return int
     * @throws TaskAccessDenied
     */
    private function resolveMoveSpace(Task $task, ?int $spaceId, int $actorId, bool $checkHome = true): int
    {
        if ($spaceId === null || $spaceId === (int) $task->space_id) {
            if ($checkHome) {
                $this->assertCanEdit((int) $task->space_id, $actorId);
            }

            return (int) $task->space_id;
        }

        $this->assertCanEdit($spaceId, $actorId);

        // access-checked: the actor's edit right on $spaceId was asserted one
        // line up, and this reads only whether the task draws there.
        $listed = DB::table('space_links')
            ->where('task_id', (int) $task->id)
            ->where('space_id', $spaceId)
            ->where('is_listed', true)
            ->exists();

        if (!$listed) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        return $spaceId;
    }

    /**
     * Which section a task sits in on one particular board.
     *
     * @param Task $task
     * @param int $spaceId
     * @return int|null
     */
    private function sectionOnBoard(Task $task, int $spaceId): ?int
    {
        // access-checked: a section id on a board the caller has asserted its
        // right on, for a task it already holds.
        $value = DB::table('space_links')
            ->where('task_id', (int) $task->id)
            ->where('space_id', $spaceId)
            ->value('section_id');

        return $value === null ? null : (int) $value;
    }

    /**
     * Put a task's membership row where the reader dropped it.
     *
     * ⚠️ AND NOWHERE ELSE. This is the only write that says where a card sits;
     * `tasks` carried a mirror of the home board's answer until the day the
     * second board arrived, and a drop on either board is now one UPDATE.
     *
     * ⚠️ `$rank` NULL MEANS "LEAVE THE COLUMN ALONE", NOT "CLEAR IT". The two
     * callers that pass nothing — the opening write in {@see move()} and in
     * {@see reparent()} — are each followed, inside the same group lock, by a
     * {@see resequence()} that computes the whole group's ranks and calls this
     * again with this row's own. Clearing here would blank a rank for the
     * length of one statement and, if the rank half were then refused, leave it
     * blank; leaving it alone means the row keeps its old rank until the new
     * one is known. There is no path that writes a place through this method
     * without a resequence() behind it.
     *
     * @param Task $task
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int $position
     * @param string|null $rank The row's new rank, or null to leave it as it is.
     * @return void
     */
    private function writeLinkPlace(
        Task $task,
        int $spaceId,
        ?int $sectionId,
        ?string $rank = null
    ): void {
        $place = ['section_id' => $sectionId];

        if ($rank !== null) {
            $place['rank'] = $rank;
        }

        // access-checked: the board was resolved through resolveMoveSpace(),
        // which asserted the actor's edit right on it.
        DB::table('space_links')
            ->where('task_id', (int) $task->id)
            ->where('space_id', $spaceId)
            ->update($place);
    }

    /**
     * Write where a dropped row now sits, from whichever wire the caller used.
     *
     * The one place that knows the product accepts TWO answers to "where":
     *
     *  - **after X, before Y** — the stage 5 wire. One row is written, with a
     *    rank strictly between its two neighbours, and the group's positions
     *    are renumbered underneath it so both orderings still agree.
     *  - **an absolute index** — everything sent before stage 5, and everything
     *    a client running cached JavaScript still sends. Unchanged: the group
     *    is renumbered 0..n-1 and re-ranked evenly, exactly as it was.
     *
     * ⚠️ THE OLD SHAPE IS NOT A LEGACY BRANCH TO BE TIDIED AWAY IN THIS COMMIT.
     * `public/sw.js` caches board pages on purpose, so a reader on a cached page
     * after a deploy is running the OLD JavaScript and posts the OLD shape; a
     * hard swap would silently misplace their drops. It comes out at stage 3.6,
     * once no cached client can still send it — and until then it is also the
     * rollback.
     *
     * ⚠️ AND THE NEIGHBOUR PATH FALLS BACK TO IT WHEN THERE IS NO RANK TO MINT
     * — the deploy window before the column exists, or a group too large to
     * allocate across. That is NOT the silent "drop it at the end" this stage
     * exists to remove: the INDEX is still the neighbour-derived one, so the row
     * still lands exactly between the two rows the reader dropped it between.
     * Only the representation degrades, to the one the product used last week.
     *
     * @param Task $task Already carrying its new parent, if this is a reparent.
     * @param int $spaceId The board being rearranged.
     * @param int|null $sectionId The section the row is landing in.
     * @param int $position The absolute index, read only when no neighbour is
     *        named.
     * @param int|null $afterId
     * @param int|null $beforeId
     * @return void
     * @throws TaskRuleViolation If a named neighbour is not in the group the
     *         row is landing in, or the two are not in the order given.
     */
    private function place(
        Task $task,
        int $spaceId,
        ?int $sectionId,
        ?int $afterId,
        ?int $beforeId,
        ?string $anchor = null
    ): void {
        $between = $this->placeBetweenNeighbours($task, $spaceId, $sectionId, $afterId, $beforeId, $anchor);

        // ⚠️ DEFENSIVE, AND UNREACHABLE FROM HTTP. MoveTaskRequest requires a
        // pair or an anchor, so a drop that names no place is refused before it
        // arrives. This catches an internal caller that forgot — loudly, rather
        // than by writing the row somewhere arbitrary, which is what the index
        // fallback used to do.
        if ($between === null) {
            throw TaskRuleViolation::dropNamesNoPlace();
        }

        $this->writeLinkPlace($task, $spaceId, $sectionId, $between['rank']);
        $task->save();
    }

    /**
     * Turn "after X, before Y" into a rank and the index that agrees with it.
     *
     * ⚠️ A NEIGHBOUR ID IS A NUMBER ANYBODY CAN PUT IN A PAYLOAD, so it is
     * checked exactly as {@see resolveMoveSpace()} checks a `space_id`: it must
     * be a row of the group this task is LANDING in — same board, same
     * `is_listed`, same section for a card; the same parent's children, by
     * their home rows, for a sub-task. That is what {@see appendGroup()}
     * encodes — and not the moved row itself, which is excluded from the read
     * below and so fails the same test. A neighbour from another list is a
     * refusal and never a silent fall back to the end of it: falling back would
     * put the card somewhere nobody asked for and answer 200, which is the
     * failure mode this whole stage exists to remove.
     *
     * ⚠️ `after_id` IS `Rank::between()`'s **FIRST** ARGUMENT, NOT ITS SECOND.
     * The wire says "the row I now sit AFTER"; the allocator says "the rank I
     * must come after", which it calls `$before`. The two vocabularies are
     * mirror images and swapping them puts every card at the wrong end of its
     * gap, silently and in the right group, which is the hardest kind of wrong
     * to see.
     *
     * ⚠️ THE UNNAMED SIDE IS TAKEN FROM THE GROUP, NOT LEFT UNBOUNDED. "Only
     * one neighbour" means the other side is open **when the named one is at
     * the edge** — and only then. {@see Rank::successor()} is documented as
     * asserting that its argument is the GREATEST rank in the group, so passing
     * a null upper bound against a neighbour sitting in the MIDDLE (a stale
     * page, which is the normal reason a client gets this wrong) would mint a
     * rank that collides with, or sorts below, the rows above it. Reading the
     * adjacent row out of the group instead makes the edge case an append and
     * every other case a true bisection.
     *
     * ⚠️ AND THE AFTER SIDE WINS WHEN BOTH ARE GIVEN. If a row has been
     * inserted between X and Y since the page was drawn, "between X and Y" no
     * longer names one gap — the card could land either side of the newcomer,
     * and rank order and position order would then disagree about which.
     * Landing immediately under X is the reader's own gesture (the pointer was
     * under X) and is the only reading that keeps ONE index and ONE rank
     * describing the same slot.
     *
     * @param Task $task
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $afterId
     * @param int|null $beforeId
     * @return array{position: int, rank: string|null}|null Null when neither
     *         neighbour was named, which is the caller's signal to read the
     *         absolute index instead.
     * @throws TaskRuleViolation
     */
    private function placeBetweenNeighbours(
        Task $task,
        int $spaceId,
        ?int $sectionId,
        ?int $afterId,
        ?int $beforeId,
        ?string $anchor = null
    ): ?array {
        $named = $afterId !== null || $beforeId !== null;

        // ⚠️ REFUSED RATHER THAN RANKED BY PRECEDENCE. A caller that sends both
        // an anchor and a neighbour has said where the row went twice, and the
        // two claims are checkable against different things — the pair against
        // this group's membership, the anchor against nothing at all. Picking
        // one is guessing which half of the caller to believe, which is the
        // argument {@see TaskRuleViolation::dropNeighboursAreOutOfOrder()}
        // already makes about two neighbours. No client sends both, so this can
        // only fire on a bug, which is exactly when it should be loud.
        if ($named && $anchor !== null) {
            throw TaskRuleViolation::dropSaysTwoThings();
        }

        if (!$named && $anchor === null) {
            return null;
        }

        $rows = $this->groupInReadOrder($task, $spaceId, $sectionId);
        $at = [];

        foreach ($rows as $index => $row) {
            $at[(int) $row->task_id] = $index;
        }

        foreach ([$afterId, $beforeId] as $neighbour) {
            if ($neighbour !== null && !array_key_exists($neighbour, $at)) {
                throw TaskRuleViolation::dropNeighbourIsNotHere();
            }
        }

        if ($afterId !== null && $beforeId !== null && $at[$afterId] >= $at[$beforeId]) {
            throw TaskRuleViolation::dropNeighboursAreOutOfOrder();
        }

        // ⚠️ THE RESCUE, ASKED **BEFORE** THE INSERT AND OFF THE READ THE
        // NEIGHBOUR CHECK ALREADY NEEDED — so it costs no query, and its answer
        // is `false` for every group a person has ever dragged by hand. See
        // {@see renormaliseGroup()} for the whole argument about where it goes.
        //
        // ⚠️ AND IT LEAVES `$at` VALID, because the rewrite hands out ranks in
        // the order the rows were read: same rows, same order, new strings.
        if (Rank::needsRenormalising($this->ranksOf($rows))) {
            $rows = $this->renormaliseGroup($rows);
        }

        // ⚠️ `groupInReadOrder()` EXCLUDES THE MOVING ROW, which is what makes
        // both anchors plain counts rather than off-by-one traps: `count()` is
        // "after everyone else" and `0` is "before them", with no adjustment
        // for whether the row was already in this group.
        if ($anchor !== null) {
            $index = $anchor === self::AT_END ? count($rows) : 0;
        } else {
            $index = $afterId !== null ? $at[$afterId] + 1 : $at[$beforeId];
        }

        return ['rank' => $this->rankAt($rows, $index)];
    }

    /**
     * The group a drop is landing in, in the order the reader sees it.
     *
     * ⚠️ ORDERED BY `rank` FIRST, WHICH IS WHAT STAGE 4 MADE THE TRUTH. Every
     * screen in the product reads `ORDER BY rank, position` now
     * ({@see RankOrder::by()}), so an index into THIS list is what "where the
     * reader dropped it" means. {@see resequence()} still splices by `position`
     * — the two agree in every group this class has written, which is the claim
     * `tests/Tasks/OrderingRankTest.php` makes group by group, and the
     * renormalise rescue restores it in the one state that can break it: a row
     * carrying no rank at all, which sorts to the HEAD under `ORDER BY rank`
     * however late its position says it is.
     *
     * ⚠️ THE MOVED ROW IS EXCLUDED. It is leaving its slot, so its own rank is
     * not a bound anything should be placed against — and excluding it is also
     * what makes "a neighbour that is the moved task itself" fail the
     * membership check for free, rather than needing a rule of its own.
     *
     * @param Task $task
     * @param int $spaceId
     * @param int|null $sectionId
     * @return array<int, object> Sequentially indexed from 0.
     */
    private function groupInReadOrder(Task $task, int $spaceId, ?int $sectionId): array
    {
        $parentId = $task->parent_task_id === null ? null : (int) $task->parent_task_id;
        $query = $this->appendGroup($spaceId, $sectionId, $parentId)
            ->where('l.task_id', '!=', (int) $task->id);

        RankOrder::of()->by($query, 'space_links', 'l.rank', 'l.task_id');

        return $query->get(['l.id', 'l.task_id', 'l.rank'])->all();
    }

    /**
     * Every rank in a group, as strings, with an absent one read as `''`.
     *
     * `''` is what {@see Rank::needsRenormalising()} takes to mean "a rank
     * nothing can be inserted against", which is exactly what a NULL is.
     *
     * @param array<int, object> $rows
     * @return array<int, string>
     */
    private function ranksOf(array $rows): array
    {
        return array_map(
            static fn ($row): string => isset($row->rank) ? (string) $row->rank : '',
            $rows
        );
    }

    /**
     * A rank for the slot at $index of a group read in order.
     *
     * ⚠️ THE BOUNDS ARE THE ROWS EITHER SIDE OF THE SLOT, so an index of 0 has
     * no lower bound and an index of `count($rows)` has no upper one — the two
     * cases the wire spells `after_id: null` and `before_id: null`, arrived at
     * from the group rather than taken on trust from the payload.
     *
     * ⚠️ A REFUSAL FROM THE ALLOCATOR IS AN ANSWER, NOT A 500. `Rank::between()`
     * refuses rather than truncates past `Rank::MAX_LENGTH`, and a truncated
     * rank is a DIFFERENT rank — the row would file wherever the shortened
     * string happens to sort. It should be unreachable here, because the rescue
     * above rewrites any group holding a rank at `Rank::RENORMALISE_AT` (32) and
     * a bisection of two ranks under 32 characters cannot reach 255. If it ever
     * is reached, the caller falls back to renumbering the whole group evenly,
     * which is both the pre-stage-5 behaviour and a renormalisation in its own
     * right — so the next drop has room again.
     *
     * @param array<int, object> $rows The group, in order.
     * @param int $index The slot, 0..count($rows).
     * @return string|null Null when there is no rank column, or none could be
     *         allocated.
     */
    private function rankAt(array $rows, int $index): ?string
    {
        $low = $index > 0 && isset($rows[$index - 1]->rank) ? (string) $rows[$index - 1]->rank : null;
        $high = $index < count($rows) && isset($rows[$index]->rank) ? (string) $rows[$index]->rank : null;

        try {
            return Rank::between($low, $high);
        } catch (InvalidArgumentException $e) {
            Log::warning('Tasks: could not allocate a rank between two neighbours', [
                'after' => $low,
                'before' => $high,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * `space_links`, and its `rank` column, quoted for whichever engine.
     *
     * ⚠️ NOT BACKTICKS, AND NOT DOUBLE QUOTES EITHER — THE GRAMMAR'S ANSWER.
     * `rank` is a reserved word in BOTH MySQL 8 and Postgres (it is the window
     * function), so these hand-written statements have to quote it. But the
     * quoting characters differ: MySQL wants backticks and rejects double
     * quotes, Postgres wants double quotes and rejects backticks. A literal of
     * either kind is a syntax error on the other engine that no test on this
     * one can catch — which is exactly how ``, `rank` =`` survived the move and
     * failed with `42601 syntax error at or near "\`"` on the first Postgres
     * run.
     *
     * ⚠️ THE SAME ARGUMENT {@see \App\Models\Task::scopeInSpace()} MAKES for
     * handing `rank` to `addSelect()` as a plain string rather than wrapping it
     * in `DB::raw()`: let the grammar quote it, because the grammar knows which
     * engine it is talking to and this file does not.
     *
     * @param string $identifier
     * @return string
     */
    private function quoted(string $identifier): string
    {
        return DB::getQueryGrammar()->wrap($identifier);
    }

    /**
     * Spread a group's ranks evenly again, and its positions with them.
     *
     * ⚠️ THIS IS THE RESCUE {@see Rank::needsRenormalising()} WAS WRITTEN FOR,
     * AND UNTIL THIS COMMIT NOTHING CALLED IT. Both it and
     * {@see Rank::renormalise()} were unreferenced: the append path was given a
     * geometric {@see Rank::successor()} instead (`d42705474`), which cannot
     * deepen, but a BISECTION can and does — about a character per five drops
     * into one gap — and stage 5 is the commit that makes bisection the normal
     * way a card moves.
     *
     * ⚠️ ASKED BEFORE THE INSERT, NEVER AFTER, AND THAT IS THE WHOLE ARGUMENT
     * ABOUT WHERE THE CHECK GOES. Rewriting a group AFTER a failed drop means
     * the reader saw an error and has to drag again; rewriting it before means
     * they saw a drop that worked. It is asked in
     * {@see placeBetweenNeighbours()} because that is the one place that has
     * already read the whole group — for the neighbour check it must do anyway
     * — so the question costs NO extra query, and the answer is `false` for
     * every group a person has ever dragged by hand. An ordinary drag therefore
     * writes one rank and the positions that shifted, exactly as before.
     *
     * ⚠️ AND IT REWRITES `position` TOO. The rows are handed fresh ranks in the
     * order they are READ (`ORDER BY rank`), so leaving the positions alone
     * would leave the two orderings disagreeing wherever they already did — and
     * "a row with no rank at all", which sorts to the head under `ORDER BY rank`
     * whatever its position says, is precisely the state that gets here.
     * `TaskSpaceLinkService::link()` still writes a position and no rank, so
     * that state is reachable today and not only in the backfill's window.
     *
     * ⚠️ ONE STATEMENT, TWO `CASE`s, AND `rank` IS BACKTICKED. RANK is a
     * RESERVED WORD in MySQL 8 (it is the window function), so an unquoted one
     * in hand-written SQL is a syntax error rather than a column — and SQLite
     * accepts backticks, so the suite exercises the same string production
     * runs. {@see resequence()} carries the same warning over the same shape.
     *
     * @param array<int, object> $rows The group, in the order it is read.
     * @return array<int, object> The same rows, carrying their new ranks.
     */
    private function renormaliseGroup(array $rows): array
    {
        if ($rows === [] || count($rows) > Rank::MAX_GROUP) {
            if ($rows !== []) {
                Log::warning('Tasks: a group is too large to renormalise', ['count' => count($rows)]);
            }

            return $rows;
        }

        $ranks = Rank::renormalise(count($rows));
        $fresh = [];
        $ids = [];

        foreach ($rows as $index => $row) {
            $ids[] = (int) $row->id;
            $fresh[] = (int) $row->id;
            $fresh[] = $ranks[$index];
        }

        // ⚠️ THE `THEN` VALUES ARE CAST, AND POSTGRES CANNOT DO WITHOUT IT.
        // MySQL infers a CASE's result type from the column being assigned;
        // Postgres infers it from the BRANCHES, and a PDO placeholder arrives
        // untyped — so `SET position = CASE id WHEN $1 THEN $2 END` is a `text`
        // expression assigned to a bigint, and fails with `42804 column
        // "position" is of type bigint but expression is of type text`. The
        // cast states what the placeholder is instead of leaving it to be
        // guessed, and `rank` needs its own because the two columns differ.
        $case = ' CASE id' . str_repeat(' WHEN ? THEN ?::bigint', count($rows)) . ' END';
        $rankCase = ' CASE id' . str_repeat(' WHEN ? THEN ?::varchar', count($rows)) . ' END';

        // access-checked: the rows came from appendGroup(). For a card, that is
        // one board's column, which the caller asserted its edit right over.
        // For a sub-task it is the parent's children by their HOME rows, and a
        // sibling homed on another board has its rank rewritten there — on a
        // board the actor may hold no role on. Accepted: only `rank` changes,
        // the siblings share one parent and one workspace, RLS still bounds
        // the write, and every board draws a sub-task in that same one order.
        DB::update(
            'UPDATE ' . $this->quoted('space_links') . ' SET ' . $this->quoted('rank') . ' =' . $rankCase
                . ' WHERE id IN (' . implode(', ', array_fill(0, count($rows), '?')) . ')',
            array_merge($fresh, $ids)
        );

        foreach ($rows as $index => $row) {
            $row->rank = $ranks[$index];
        }

        return $rows;
    }

    /**
     * Make a task a sub-task of another, or promote it to top level.
     *
     * The operation nesting implies: indent and outdent. Without it a task's
     * place in the tree is decided once, when it is created, and fixing a
     * mistake means deleting it and typing it again.
     *
     * ⚠️ FOUR REFUSALS, and each is a different way to break the tree:
     *
     *  - a parent in another SPACE, because access is a property of the space,
     *    and a sub-task in a different one would be readable through its parent
     *    by somebody with no role on it;
     *  - a parent that is the task ITSELF or one of its own descendants, which
     *    makes a ring nothing can reach and nothing can delete;
     *  - a move that would push the subtree's leaves past MAX_DEPTH — the
     *    subtree's own HEIGHT matters here, not only the new parent's depth;
     *  - a parent that does not exist.
     *
     * @param Task $task
     * @param int|null $parentId Null promotes the task to top level.
     * @param int $actorId
     * @param int|null $sectionId Where a PROMOTED task lands. Ignored while it
     *        stays a sub-task. Only read when $sectionNamed is true.
     * @param bool $sectionNamed Whether the caller MEANT the $sectionId it
     *        passed. A drag names one — including null, for the unsectioned
     *        bucket — and the outdent button names none, so the two cases have
     *        to be told apart and a null alone cannot do it.
     * @param int|null $position Where in the ARRIVING group the task lands. A
     *        drag drops the row between two particular siblings and sends
     *        their index; the indent/outdent buttons send null and the task
     *        is appended. Clamped by resequence(), so a stale index past the
     *        end is the append it was aiming at rather than a refusal.
     * @param int|null $spaceId The board the act happened on. Null is the home.
     *        ⚠️ A PROMOTION LANDS IN THE NAMED SECTION ON THAT BOARD AND IN THE
     *        UNSECTIONED BUCKET OF EVERY OTHER BOARD THE TASK DRAWS ON. Nesting
     *        is a fact about the task and so changes everywhere at once, while
     *        a section belongs to one board — and there is no honest way to
     *        guess which section over there means the same as the one named
     *        here. The same reasoning drops a task's field answers when it
     *        leaves a board.
     * @param bool $applySectionRules Whether landing in a done section completes
     *        this task, and leaving one reopens it.
     *
     *        ⚠️ FALSE IS FOR A REPARENT NOBODY DRAGGED. The rule is "a reader
     *        who drops a card into Done meant to finish it", and a delete is
     *        not a drop: promoting the sub-tasks of a card that happened to be
     *        sitting in Done would tick off work nobody had done, and spawn the
     *        next occurrence of any of them that repeats. See
     *        keepIndependentDescendants(), promoteChildren() and
     *        TaskMergeService::mergeSubtasks(), the only callers that pass
     *        false — and false also skips the editor check on the home board
     *        in resolveMoveSpace(), since the enclosing act asserted its own.
     * @param int|null $afterId The id of the sibling the task now sits AFTER in
     *        the group it is ARRIVING in — its new parent's children, or the
     *        section it was promoted into. Null is the head of that group.
     *
     *        ⚠️ THE SAME WIRE CHANGE {@see move()} CARRIES, and for the same
     *        reason: a list drag can reparent and reorder in one gesture, so
     *        `list-dnd.js` posts here as well as there. `$position` stays
     *        accepted and stays the answer when neither neighbour is given —
     *        see move() for why a cached client makes that mandatory.
     * @param int|null $beforeId The id of the sibling it now sits BEFORE in
     *        that group. Null is the tail of it.
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function reparent(
        Task $task,
        ?int $parentId,
        int $actorId,
        ?int $sectionId = null,
        bool $sectionNamed = false,
        ?int $spaceId = null,
        bool $applySectionRules = true,
        ?int $afterId = null,
        ?int $beforeId = null,
        ?string $anchor = null
    ): Task {
        $this->assertCanEditTask($task, $actorId);

        // ⚠️ `$applySectionRules` IS FALSE ONLY FOR A REPARENT NOBODY DRAGGED
        // (see its parameter): a delete promoting sub-tasks, whose right to
        // touch the board is the delete's own — asking again here would refuse
        // a delete the union allows.
        $spaceId = $this->resolveMoveSpace($task, $spaceId, $actorId, $applySectionRules);

        $from = ['space_id' => $spaceId, 'section_id' => $this->sectionOnBoard($task, $spaceId)];

        // ⚠️ READ BEFORE THE PARENT IS OVERWRITTEN. A promotion that names no
        // section inherits the FORMER parent's, and two lines down there is no
        // former parent left to ask.
        $formerParentId = $task->parent_task_id === null ? null : (int) $task->parent_task_id;

        if ($parentId === null) {
            $task->parent_task_id = null;
        } else {
            // ⚠️ A PARENT THE ACTOR MAY EDIT, asked FIRST and answered exactly
            // as a missing one is. resolveParentId() reads under RLS only, so
            // without this a reader editing the task through a linked board
            // could nest it under a task on a board they cannot open — and
            // probe that board's ids by which refusal came back. EDIT, not
            // view: nesting adds a sub-task to the parent, which create()
            // refuses to a mere viewer of the parent's board.
            $parent = Task::find($parentId);

            if ($parent === null || !$this->access->canEditTask($parent, $actorId)) {
                throw TaskRuleViolation::parentBelongsToAnotherSpace();
            }

            if ($this->tree()->wouldCycle((int) $task->id, $parentId)) {
                throw TaskRuleViolation::parentWouldCycle();
            }

            // Existence and same-space, reusing the one place that decides it.
            // It also checks the PARENT's depth, which is the common case.
            $this->resolveParentId((int) $task->space_id, $parentId);

            // ⚠️ And here the subtree's own height, which resolveParentId()
            // cannot see: it is asked about the parent, not about what is being
            // moved. A two-deep branch under a task already three deep puts its
            // leaves at five.
            if (
                $this->tree()->depthOf($parentId) + 1 + $this->tree()->heightOf((int) $task->id)
                >= TaskTree::MAX_DEPTH
            ) {
                throw TaskRuleViolation::subtaskTooDeep();
            }

            $task->parent_task_id = $parentId;
        }

        // A sub-task is drawn inside its parent, never as a card of its own, so
        // a section on one is a claim no screen makes.
        //
        // ⚠️ A PROMOTION MAY NAME ONE, and that is what the drag needs. Dropping
        // a sub-task into a section's group is a drop onto a place the reader
        // can see; promoting it and then filing it under "no section" made the
        // target a lie, and the row jumped elsewhere on the reload.
        //
        // ⚠️ AND ONE THAT NAMES NONE INHERITS THE FORMER PARENT'S. Outdenting
        // makes a task a SIBLING of the task it was under, and a sibling of a
        // task in "In progress" belongs in "In progress" — it used to land in
        // the unsectioned bucket at the top of the board, which is a different
        // place from the one the reader was looking at and reads as the row
        // having been thrown away. It is the same rule the drag already
        // follows, applied to the only target the button has.
        //
        // Nothing to inherit when the task was already top-level (a promotion
        // that promotes nothing) or when the parent had no section either:
        // resolveSectionId() takes null and gives null back.
        $landsIn = null;

        if ($parentId === null) {
            $landsIn = $this->resolveSectionId(
                $spaceId,
                $sectionNamed ? $sectionId : $this->sectionOf($formerParentId, $spaceId)
            );
        }

        $task->updated_by = $actorId;
        $task->updated_at = now();

        // ⚠️ EVERY OTHER BOARD IT DRAWS ON GETS THE SAME NEWS, in the only way
        // that is honest there: no section, appended to the end. Nesting is a
        // fact about the task, so a promotion makes it a card everywhere at
        // once — and a section belongs to one board, so the one named here
        // cannot travel. See the parameter's own comment.
        $this->spreadReparentToOtherBoards($task, $spaceId, $landsIn);

        // The group the task is ARRIVING in — its new parent's children, or
        // the section it was promoted into — held for the read, the append and
        // the renumbering together. See move() for why all three.
        //
        // ⚠️ THE APPEND COUNTS THE ARRIVING GROUP, not nextPosition()'s. That
        // helper is keyed by (space, section), which for a task STAYING a
        // sub-task is the top-level unsectioned bucket — a group this move is
        // not entering. Its answer only looked right because resequence()
        // clamps a too-large index to the end; a small one (that bucket near
        // empty) spliced the task near the TOP of its new siblings while every
        // caller was promised an append. groupQuery() reads the parent and
        // section this method just set, so it counts the right rows — and
        // inside the lock, so a retry recounts rather than reusing.
        //
        // ⚠️ Re-derived inside the closure for the same reason move() re-applies
        // $position there: inGroupLock() may run this twice.
        DB::transaction(function () use (
            $task,
            $spaceId,
            $landsIn,
            $afterId,
            $beforeId,
            $anchor
        ): void {
            $this->place($task, $spaceId, $landsIn, $afterId, $beforeId, $anchor);
        });

        // ⚠️ THE SAME RULE A MOVE FOLLOWS, and BOTH halves of it. A done
        // section completes what is dropped into it, and leaving one reopens
        // what leaves — a promotion that carried only the first half left a
        // completed sub-task promoted into "To do" still struck through, while
        // dragging the equivalent top-level card reopened it.
        //
        // ⚠️ AND REOPENING NEEDS THE DONE SECTION, exactly as move() states: a
        // completed SUB-TASK has no section at all, so promoting it anywhere
        // used to read as "changed section" and quietly un-ticked work
        // somebody had finished; nesting a completed top-level task did the
        // same in the other direction.
        if ($applySectionRules && $landsIn !== null && $this->sectionCompletes($landsIn)) {
            $this->markComplete($task, $actorId);
        } elseif (
            $applySectionRules
            && $task->completed_at !== null
            && $from['section_id'] !== null
            && $from['section_id'] !== $landsIn
            && $this->sectionCompletes((int) $from['section_id'])
        ) {
            $this->markReopened($task, $actorId);
        }

        $this->events->movedIfSomewhereElse($task, $actorId, $from, [
            'space_id' => (int) $task->space_id,
            'section_id' => $landsIn,
        ]);

        return $task;
    }

    /**
     * Move a task so it lives on ONE board — the target — and no other.
     *
     * ⚠️ THE ACT IS UNCHANGED AND SO IS ITS NAME: "this task lives over there
     * now". What changed underneath is that it is expressed in the three
     * membership operations rather than in an UPDATE, so there is one place
     * that decides who may put a task on a board and one place that decides
     * what leaving one costs.
     *
     * ⚠️ THE SUBTREE ALWAYS TRAVELS, no question asked. Include-sub-tasks is a
     * choice when ADDING a board; leaving one behind here would strand a branch
     * on a board its parent has left, which is exactly what
     * TaskSpaceLinkService::setHome() carries the subtree to prevent.
     *
     * ⚠️ THE ASSIGNEE IS REFUSED HERE, NOT WARNED. Unlinking warns because the
     * task stays somewhere the reader can reason about; a move has no "after"
     * to be warned about, and the product's rule is that assignment does not
     * reach across a boundary. That is why the unlink below is passed
     * `confirmed: true` — this method has already made the stricter check.
     *
     * @param Task $task
     * @param int $targetSpaceId
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function moveToSpace(Task $task, int $targetSpaceId, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);
        $this->assertCanEdit($targetSpaceId, $actorId);

        if ($task->parent_task_id !== null) {
            throw TaskRuleViolation::parentBelongsToAnotherSpace();
        }

        // ⚠️ THE WHOLE SUBTREE'S ASSIGNEES, not only this task's. A sub-task
        // travels with its parent, so a move can hand somebody a task in a
        // space they have no role on — and "assignment does NOT grant access"
        // is this class's invariant, which would then hold for the parent and
        // quietly not for anything under it. Checked BEFORE any write, so a
        // refusal leaves the whole tree where it was.
        $descendants = $this->tree()->descendantIds((int) $task->id);
        $moving = array_merge([(int) $task->id], $descendants);

        // access-checked: the actor's edit right on both spaces was asserted
        // above, and these are that task's own descendants.
        $assignees = DB::table('tasks')
            ->whereIn('id', $moving)
            ->whereNull('deleted_at')
            ->whereNotNull('assigned_to')
            ->distinct()
            ->pluck('assigned_to');

        foreach ($assignees as $assigneeId) {
            $this->assertAssigneeCanSee((int) $assigneeId, $targetSpaceId);
        }

        $links = app(TaskSpaceLinkService::class);

        $from = [
            'space_id' => (int) $task->space_id,
            'section_id' => $this->sectionOnBoard($task, (int) $task->space_id),
        ];

        $leaving = array_values(array_diff(
            $links->linkedSpaceIds((int) $task->id),
            [$targetSpaceId]
        ));

        // ⚠️ ONE TRANSACTION. Each step asserts its own rights, and unlink()
        // asks for editor on every board being left — which a reader who edits
        // this task through another board may not have on its home. Unwrapped,
        // that refusal arrived AFTER link() and setHome() had committed: a 403,
        // and the task's home had moved anyway.
        DB::transaction(function () use ($links, $task, $targetSpaceId, $actorId, $leaving): void {
            $links->link($task, $targetSpaceId, null, $actorId, true);
            $links->setHome($task, $targetSpaceId, $actorId);

            // ⚠️ setHome() CARRIES THE SUBTREE'S HOME, so it comes BEFORE the
            // unlinks, which delete every row the subtree has on those boards.
            foreach ($leaving as $spaceId) {
                $links->unlink($task, $spaceId, $actorId, true);
            }
        });

        // setHome() has already re-validated it against the target; this
        // refreshes the model the caller is holding.
        $task->refresh();

        $this->events->moved($task, $actorId, $from, ['space_id' => $targetSpaceId, 'section_id' => null]);

        return $task;
    }

    /**
     * Mark a task done.
     *
     * A commenter may complete a task assigned to them — that is the whole
     * point of being given one — but may not complete anybody else's.
     *
     * @param Task $task
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     */
    public function complete(Task $task, int $actorId): Task
    {
        $this->assertCanCompleteThis($task, $actorId);
        $this->markComplete($task, $actorId);

        return $task;
    }

    /**
     * Reopen a completed task.
     *
     * @param Task $task
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     */
    public function reopen(Task $task, int $actorId): Task
    {
        $this->assertCanCompleteThis($task, $actorId);
        $this->markReopened($task, $actorId);

        return $task;
    }

    /**
     * Soft-delete a task — with its sub-tasks, or leaving them behind.
     *
     * ⚠️ The `parent_task_id` cascade only fires on a hard delete, so without
     * this a sub-task would outlive its parent and show up as a top-level card.
     *
     * ⚠️ $promoteSubtasks IS THE READER'S ANSWER, NOT A DEFAULT WE PICKED FOR
     * THEM. Both answers are right about different work: sub-tasks that only
     * described HOW the parent got done go with it, and sub-tasks that are
     * pieces of work in their own right — the ones somebody put on a second
     * board, or is carrying in My Tasks — should outlive it. Asana answers this
     * for you by always orphaning, and its orphans are drawn nowhere; this asks,
     * and the promoted ones land somewhere the reader can see.
     *
     * ⚠️ IT PROMOTES ONE LEVEL, NOT THE SUBTREE. A grandchild belongs to the
     * sub-task it is under, and that sub-task is surviving — flattening the
     * whole branch onto the board would answer a question nobody asked.
     *
     * @param Task $task
     * @param int $actorId
     * @param bool $promoteSubtasks Direct children become top-level tasks
     *        instead of being deleted. Their own subtrees stay under them.
     * @param bool $recordDelete Whether to write the `deleted` row.
     *        ⚠️ FALSE FROM THE THREE PATHS THAT ALREADY SAY WHY THE TASK WENT —
     *        the two conversions and the merge. Each records its own reason
     *        first, and "moved it to the bin" on top of "turned this into a
     *        note" is a second row for one act, and the less true of the two.
     * @return array<int, int> The descendants that went with it, so a caller
     *         deleting several tasks at once does not have to walk the same
     *         subtree a second time to find out. Empty for a leaf, and empty
     *         when everything under it was promoted.
     * @throws TaskAccessDenied
     */
    public function delete(
        Task $task,
        int $actorId,
        bool $promoteSubtasks = false,
        bool $recordDelete = true
    ): array {
        $this->assertCanEditTask($task, $actorId);
        // D-A: what a live description still holds goes into the rows this bins; the rooms freeze.
        app(CollabDocs::class)->flushTree($task, end: true);

        // ⚠️ ONE TRANSACTION, AND THE REARRANGEMENT IS INSIDE IT. This method
        // used to write two statements and could not be caught half-done; it
        // now promotes children, moves homes and drags subtrees between boards
        // BEFORE it deletes anything, and each of those commits on its own. A
        // deadlock or a lock-wait timeout on the delete below therefore left
        // five sub-tasks standing as permanent top-level cards under a parent
        // that was still there — a rearrangement nobody asked for, with no
        // control anywhere to undo it. Nested transactions here are SAVEPOINTs
        // on the one PDO, so reparent()'s own still behave.
        //
        // ⚠️ THE CLOSURE MAY RUN TWICE. Everything in it re-reads what it acts
        // on — childIdsInOrder() no longer returns a child already promoted,
        // link() and setHome() are idempotent — so a retry does less, not the
        // same thing again.
        return DB::transaction(function () use ($task, $actorId, $promoteSubtasks, $recordDelete): array {
            $gone = $this->deleteWithin($task, $actorId, $promoteSubtasks, $recordDelete);

            // P8 review S1: only the rooms of what went, after the (outermost) commit; a kept sub-task's stays.
            app(CollabDocs::class)->end('task', [(int) $task->id, ...$gone]);

            return $gone;
        }, 3);
    }

    /**
     * The body of {@see delete()}, run inside its transaction.
     *
     * Split out only so the transaction is one line and this stays readable;
     * it has no other caller and asserts nothing, because delete() has.
     *
     * @param Task $task
     * @param int $actorId
     * @param bool $promoteSubtasks
     * @param bool $recordDelete False where the caller has already recorded WHY
     *        the task went — see the note beside the event itself.
     * @return array<int, int>
     * @throws TaskAccessDenied
     */
    private function deleteWithin(Task $task, int $actorId, bool $promoteSubtasks, bool $recordDelete = true): array
    {
        // ⚠️ BEFORE THE QUESTION, AND WHATEVER THE ANSWER TO IT WAS. A sub-task
        // that somebody put on a board of their own is not this delete's to
        // take, so it is never one of the ones being asked about — see
        // keepIndependentDescendants().
        $this->keepIndependentDescendants($task, $actorId);

        if ($promoteSubtasks) {
            $this->promoteChildren($task, $actorId);
        }

        // ⚠️ WALKED AFTER BOTH, so it sees what is actually still under this
        // task. A child that was kept or promoted has no parent any more and is
        // not in this list — which is what makes the delete below take the
        // subtree that is left rather than the one that was there on entry.
        //
        // ⚠️ THE WHOLE SUBTREE, not one level. This used to delete the direct
        // children only, which was right while sub-tasks could not nest; with
        // nesting it leaves grandchildren alive inside a task that is gone —
        // present in every count, reachable from nothing.
        $descendants = $this->tree()->descendantIds((int) $task->id);

        if ($descendants !== []) {
            // access-checked: the actor's edit right on this task's space was
            // asserted above, and a descendant is always in that same space.
            DB::table('tasks')
                ->whereIn('id', $descendants)
                ->whereNull('deleted_at')
                ->update(['deleted_at' => now(), 'deleted_by' => $actorId]);
        }

        $task->deleted_by = $actorId;
        $task->save();
        $task->delete();

        // ⚠️ RECORDED ON A TASK THAT IS NOW IN THE BIN, and that is where it is
        // read: the drawer of a task somebody has just restored, asking why it
        // went and what went with it. There was a `restored` row and no
        // `deleted` one, so the timeline of every restored task began in the
        // middle of the story.
        //
        // ⚠️ AND NOT WHEN SOMETHING ELSE ALREADY SAID WHY IT WENT. A conversion
        // to a note or to a space writes its own row FIRST and a merge writes
        // one on the survivor; a `deleted` row on top of any of them is a second
        // row for one act, and the wrong one — "moved it to the bin" is a
        // half-truth about a task that became a note, and it is what the reader
        // restoring it would see at the top of the list. So this type means
        // exactly one thing: somebody chose to bin this.
        if ($recordDelete) {
            $this->events->deleted($task, $actorId, count($descendants));
        }

        // ⚠️ AND THE RULES, because this delete is a SOFT one. The
        // `ON DELETE CASCADE` on task_recurrences.task_id fires on a purge and
        // never here, so without this the rule outlives the task and the
        // scheduled spawner keeps producing occurrences from a deleted
        // anchor — for ever, with nothing left on screen to turn it off.
        //
        // Resolved from the container for the same reason markComplete() does:
        // TaskRecurrenceService depends on this class, so a constructor
        // argument would be a cycle.
        $gone = array_merge([(int) $task->id], $descendants);

        app(TaskRecurrenceService::class)->forgetTasks($gone);

        // ⚠️ AND THE DEPENDENCIES STAY, which is the opposite of the line
        // above and deliberately so. THIS DELETE IS A SOFT ONE and the reader
        // can undo it from the bin, so a hard DELETE here would make restoring
        // a task return it stripped of every link on both ends — its blockers
        // gone, the three tasks that were waiting for it no longer marked, and
        // nothing on any timeline to say why. That is the rule
        // task_field_values already follows: its cascade is a foreign key that
        // fires on the PURGE and never on this, precisely to keep the values
        // around for an undelete.
        //
        // Nothing reads a link into a deleted task in the meantime:
        // openBlockersFor() joins `tasks` and filters `deleted_at`, and
        // linksFor() reads through relations the SoftDeletes scope covers. When
        // the retention window closes, TaskPurgeService::purgeTaskIds() sweeps
        // task_dependencies from BOTH ends — and there, with the row itself
        // going, the explicit delete is the whole cascade, because the
        // migration deliberately declares no foreign key to `tasks`.

        return $descendants;
    }

    /**
     * What a delete would take, so the reader can be asked about it.
     *
     * ⚠️ IT ANSWERS IN THE SAME THREE PIECES {@see delete()} ACTS IN, and the
     * question on screen is only about the middle one. `kept` is decided for
     * the reader, `asked` is the number the choice applies to, and `subtree` is
     * what "take them with it" would actually cost — the branches under the
     * kept children are not in it, because they are not going anywhere.
     *
     * ⚠️ A READ, AND IT WRITES NOTHING. Called from a dialog that the reader
     * may well dismiss.
     *
     * @param Task $task
     * @param int $actorId
     * @return array{subtasks: int, kept: int, asked: int, subtree: int}
     * @throws TaskAccessDenied
     */
    public function deletionPreview(Task $task, int $actorId): array
    {
        $this->assertCanEditTask($task, $actorId);

        // ⚠️ THE SAME WALK THE DELETE ITSELF RUNS, not a second reading of the
        // same rule. See independentNodesUnder() for why there is one copy.
        $children = $this->childIdsInOrder((int) $task->id, (int) $task->space_id);
        $kept = array_keys($this->independentNodesUnder($task));

        // ⚠️ ONE BATCHED WALK FOR EVERY KEPT BRANCH. descendantIds() costs a
        // query per level, so asking it once per branch cost that many times
        // over — to populate a dialog the reader may well dismiss.
        $staying = array_merge($kept, ...array_values($this->tree()->descendantIdsOf($kept)));
        $subtree = array_diff($this->tree()->descendantIds((int) $task->id), $staying);

        // ⚠️ `asked` IS ABOUT THE DIRECT CHILDREN ONLY, because that is what
        // the question on screen is about — the buttons promote one level. A
        // kept GRANDCHILD is counted in `kept` and is not one of the ones being
        // asked about, so it must not come off this number.
        $askedAbout = array_diff($children, $kept);

        return [
            'subtasks' => count($children),
            'kept' => count($kept),
            'asked' => count($askedAbout),
            'subtree' => count($subtree),
        ];
    }

    /**
     * The direct children of a task, in the order they are drawn under it.
     *
     * ⚠️ ORDERED OFF THE HOME MEMBERSHIP, not off `tasks`. A sub-task's place
     * among its siblings is a fact about a link row — see
     * {@see TaskSpaceLinkService::siblingPosition()} — and promoting them in
     * screen order is what makes the promoted cards land in that same order.
     *
     * @param int $taskId
     * @param int $spaceId The task's home board, which its children share.
     * @return array<int, int>
     */
    private function childIdsInOrder(int $taskId, int $spaceId): array
    {
        return $this->childIdsInOrderOf([$taskId], $spaceId)[$taskId] ?? [];
    }

    /**
     * The same, for several parents in one query.
     *
     * ⚠️ ONE ROUND TRIP PER LEVEL, NOT PER PARENT. The subtree walk in
     * {@see independentNodesUnder()} asks this about a whole level at a time,
     * and a level is as wide as the branch is bushy.
     *
     * ⚠️ NULL POSITIONS LAST, and the `IS NULL` term is not decoration. The
     * join is a LEFT one, so a child with no membership row on this board comes
     * back with `position = NULL` — and MySQL sorts NULLs FIRST ascending, so
     * that child jumped ahead of every properly-placed sibling and was promoted
     * to the top of the section instead of into its drawn order. An unplaced
     * row belongs at the end, which is where every other append puts one.
     *
     * @param array<int, int> $parentIds
     * @param int $spaceId The board the parents live on, which their children
     *        share.
     * @return array<int, array<int, int>> Keyed by parent id, every id present.
     */
    private function childIdsInOrderOf(array $parentIds, int $spaceId): array
    {
        $ids = array_values(array_unique(array_map('intval', $parentIds)));

        if ($ids === []) {
            return [];
        }

        $children = array_fill_keys($ids, []);

        // access-checked: every caller asserts its edit right on the task these
        // hang from, and a child is always in the same space as its parent.
        $rows = DB::table('tasks as t')
            ->leftJoin('space_links as l', function ($join) use ($spaceId): void {
                $join->on('l.task_id', '=', 't.id')->where('l.space_id', '=', $spaceId);
            })
            ->whereIn('t.parent_task_id', $ids)
            ->whereNull('t.deleted_at')
            ->orderBy('l.rank')
            ->orderBy('t.id')
            ->get(['t.id', 't.parent_task_id']);

        foreach ($rows as $row) {
            $children[(int) $row->parent_task_id][] = (int) $row->id;
        }

        return $children;
    }

    /**
     * Boards a task is drawn on, oldest membership first.
     *
     * ⚠️ THE ORDER IS LOAD-BEARING FOR ONE CALLER and free for the others.
     * {@see keepIndependentDescendants()} re-homes a sub-task onto the FIRST board
     * of its own, and a sub-task can be on two — so without an ORDER BY, which
     * board a delete moves it to is whatever the storage engine felt like
     * returning. Oldest first, because the board somebody put it on first is the
     * one it has been work for the longest. `linked_at` is nullable on rows
     * older than the column, so the id breaks the tie and nothing is ever
     * ambiguous.
     *
     * @param int $taskId
     * @return array<int, int>
     */
    private function listedBoardIds(int $taskId): array
    {
        return $this->listedBoardIdsFor([$taskId])[$taskId] ?? [];
    }

    /**
     * The same, for several tasks in one query.
     *
     * ⚠️ ONE ROUND TRIP, NOT ONE PER CHILD. Both callers ask about every direct
     * child of a task at once, and a task with fifty sub-tasks was fifty
     * queries — half of them to populate a dialog the reader may well dismiss
     * without deleting anything.
     *
     * @param array<int, int> $taskIds
     * @return array<int, array<int, int>> Keyed by task id, every id present.
     */
    private function listedBoardIdsFor(array $taskIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === []) {
            return [];
        }

        $boards = array_fill_keys($ids, []);

        // access-checked: these tasks' own membership rows, read by callers that
        // have asserted their edit right over the task they all hang from.
        $rows = DB::table('space_links')
            ->whereIn('task_id', $ids)
            ->where('is_listed', true)
            ->orderBy('linked_at')
            ->orderBy('id')
            ->get(['task_id', 'space_id']);

        foreach ($rows as $row) {
            $boards[(int) $row->task_id][] = (int) $row->space_id;
        }

        return $boards;
    }

    /**
     * Every task under this one that is a piece of work in its own right, and
     * the boards that make it so.
     *
     * ⚠️ ONE PLACE FOR THE TEST, because two things ask it and they must never
     * disagree: {@see keepIndependentDescendants()} acts on the answer and
     * {@see deletionPreview()} tells the reader what that answer will cost. A
     * dialog stating a price the delete does not charge is the one thing a
     * confirmation must not do, and the test written out twice is how that
     * happens.
     *
     * ⚠️ THE WHOLE SUBTREE, NOT THE FIRST LEVEL. A GRANDCHILD can be linked to
     * a board of its own just as easily as a child, and it used to be deleted
     * anyway — taking a card off a board that never had anything to do with the
     * dying task, which is the exact fault this rule exists to prevent, one
     * level lower down where nobody was looking.
     *
     * ⚠️ EACH NODE IS TESTED AGAINST ITS OWN PARENT, not against the task being
     * deleted. "Listed somewhere my parent is not" is what can only have come
     * from somebody linking THIS row on its own; measured against a
     * grandparent it would also catch every board the node merely inherited
     * from its parent.
     *
     * @param Task $task The task being deleted.
     * @return array<int, array<int, int>> Task id => the boards that are its
     *         own. Nodes with none are absent, as is everything under a node
     *         that is present. Breadth-first, so a parent is always listed
     *         before anything beneath it.
     */
    private function independentNodesUnder(Task $task): array
    {
        $spaceId = (int) $task->space_id;
        $independent = [];
        $frontier = [(int) $task->id => $this->listedBoardIds((int) $task->id)];
        $depth = 0;

        // Bounded by the nesting cap, like every other walk in this product.
        while ($frontier !== [] && $depth < TaskTree::MAX_DEPTH) {
            $childrenOf = $this->childIdsInOrderOf(array_keys($frontier), $spaceId);
            $level = array_merge(...array_values($childrenOf));

            if ($level === []) {
                break;
            }

            $boards = $this->listedBoardIdsFor($level);
            $next = [];

            foreach ($childrenOf as $parentId => $childIds) {
                foreach ($childIds as $childId) {
                    $own = array_values(array_diff($boards[$childId] ?? [], $frontier[$parentId]));

                    if ($own !== []) {
                        // ⚠️ AND THE WALK STOPS HERE. This node is leaving the
                        // dying subtree and taking its branch with it, so what
                        // is under it is not this delete's to examine — a
                        // grandchild of a kept node travels with its own parent
                        // and must not be lifted out from under it as well.
                        $independent[$childId] = $own;

                        continue;
                    }

                    $next[$childId] = $boards[$childId] ?? [];
                }
            }

            $frontier = $next;
            $depth++;
        }

        return $independent;
    }

    /**
     * Sub-tasks that are pieces of work in their own right survive the delete,
     * and nobody is asked about them.
     *
     * ⚠️ THE TEST IS "ON A BOARD ITS PARENT IS NOT ON", and it is the only
     * honest one available. `task_space_links` records no difference between a
     * sub-task LINKED to a board by somebody who wanted it there and one
     * CARRIED there by {@see TaskSpaceLinkService::link()} with
     * include-sub-tasks — both rows read `is_listed = 1`. But a listed row on a
     * board the parent has no row on can only have come from somebody linking
     * that sub-task on its own. That is the multi-homing Asana keeps alive, and
     * it is the case where deleting the parent would take a card off a board
     * that never had anything to do with the parent.
     *
     * ⚠️ IT MOVES HOME TO THAT BOARD. The board it was inherited onto is the
     * dying task's, and a task whose home is the board it is only visiting is
     * how the activity link, the space's counts and every "which board is this
     * on" answer go wrong later. It keeps its place on the old board — see
     * {@see promoteChildren()} for why a promotion does not take the card away.
     *
     * ⚠️ THE WHOLE BRANCH TRAVELS. A grandchild lives in its parent's space and
     * every parent check on write depends on that, so re-homing a sub-task
     * without carrying what is under it leaves the branch in a space its own
     * parent has left. link() is called with include-sub-tasks BEFORE the home
     * moves for the same reason: a home board a descendant has no row on is a
     * home board it is invisible from.
     *
     * @param Task $task The task being deleted.
     * @param int $actorId
     * @return void
     */
    private function keepIndependentDescendants(Task $task, int $actorId): void
    {
        // Hoisted: the same service for every node, and resolving it per
        // iteration was a container lookup a busy subtree paid for twice over.
        $links = app(TaskSpaceLinkService::class);

        foreach ($this->independentNodesUnder($task) as $childId => $ownBoards) {
            // access-checked: the id came from beneath this task, whose edit
            // right was asserted by delete(). There is no reader to scope
            // against — a sub-task is kept because of where IT is listed, not
            // because of who is looking.
            $child = Task::find($childId);

            if ($child === null) {
                continue;
            }

            // The oldest board of its own. array_diff() keeps the left
            // operand's order, and listedBoardIds() sorts — see its docblock.
            $target = (int) $ownBoards[0];

            // ⚠️ A CARD OF ITS OWN, AND NOT A FINISHED ONE. `false` is the
            // section rules: it inherits the section its former parent's card
            // was in, and if that section happens to be a DONE one, applying
            // the drop rule would tick off work nobody had done — see
            // reparent()'s own parameter.
            // ⚠️ AND AT THE END, SAID OUT LOUD. This used to pass a null
            // position and let the append fall out of the index path; since
            // stage 3.6 there is no index path, and a promotion that names no
            // place at all is refused.
            // ⚠️ TEN ARGUMENTS, AND IT WAS CALLED WITH ELEVEN. An extra null
            // sat in slot 7, so every argument after $spaceId was shifted one
            // along: $applySectionRules took the null (a TypeError, since it is
            // declared bool), $afterId took the `false` meant for it, and
            // `AT_END` — the whole point of the call, per the note above — fell
            // off the end onto a parameter that does not exist. Fatal, in the
            // one path that keeps a deleted parent's sub-tasks.
            $this->reparent(
                $child,
                null,
                $actorId,
                null,
                false,
                null,
                false,
                null,
                null,
                self::AT_END
            );

            // ⚠️ THE RE-HOME IS THE PART THAT MAY BE REFUSED, AND SURVIVING IS
            // NOT. Whoever may edit this task ANYWHERE may delete it — that is
            // the union assertCanEditTask() applies — so the actor can perfectly
            // well be an editor on the dying parent's board and nothing at all
            // on the board the sub-task was independently put on. Both of the
            // calls below demand editor on THAT board and would throw. The
            // sub-task still must not be deleted: it stays promoted, on the
            // board it was already drawn on, with its home where it was. The
            // alternative is refusing the delete for a permission the reader
            // cannot be expected to have, over a task they were not told about.
            try {
                // Idempotent, and here for the descendants rather than the
                // child: the child is listed on $target already — that is what
                // put it in this branch — but its own subtree may not be.
                // setHome() carries the child's own subtree with it.
                $links->link($child, $target, null, $actorId, true);
                $links->setHome($child, $target, $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                // Deliberately swallowed. See above: the child is already out
                // of the subtree by the time this can throw, which is the part
                // that mattered. Logged rather than only shrugged at, because a
                // half-moved child — listed on the new board, homed on the old
                // one — is otherwise a state nobody can account for afterwards.
                Log::warning('tasks: kept sub-task could not be re-homed', [
                    'task_id' => $childId,
                    'target_space_id' => $target,
                    'actor_id' => $actorId,
                    'reason' => $e->getMessage(),
                ]);
            }
        }
    }

    /**
     * Promote every remaining direct child to a task of its own.
     *
     * ⚠️ ONE LEVEL. A grandchild belongs to the sub-task it is under and that
     * sub-task is surviving, so the branch keeps its shape and only its top
     * joins the board.
     *
     * ⚠️ IT LEAVES THEM ON THE BOARD THEY WERE ON, in the section the deleted
     * parent's card was in — which is {@see reparent()}'s own rule for a
     * promotion that names no section, and the whole point of the choice. A
     * promoted sub-task that vanished from the board would be Asana's orphan:
     * alive in the data, drawn nowhere, and found only by searching for it.
     *
     * @param Task $task The task being deleted.
     * @param int $actorId
     * @return void
     */
    private function promoteChildren(Task $task, int $actorId): void
    {
        foreach ($this->childIdsInOrder((int) $task->id, (int) $task->space_id) as $childId) {
            // access-checked: as in keepIndependentDescendants() — this task's
            // own children, for an actor whose edit right delete() asserted.
            $child = Task::find($childId);

            if ($child === null) {
                continue;
            }

            // ⚠️ `false` FOR THE SECTION RULES, exactly as the kept ones get
            // it. Deleting a card that was sitting in Done and choosing to keep
            // its sub-tasks must not tick those sub-tasks off — and for any of
            // them that repeats, completing it would spawn the next occurrence
            // of a series the reader was in the middle of dismantling.
            // ⚠️ AND AT THE END, SAID OUT LOUD. This used to pass a null
            // position and let the append fall out of the index path; since
            // stage 3.6 there is no index path, and a promotion that names no
            // place at all is refused.
            // ⚠️ TEN ARGUMENTS, AND IT WAS CALLED WITH ELEVEN. An extra null
            // sat in slot 7, so every argument after $spaceId was shifted one
            // along: $applySectionRules took the null (a TypeError, since it is
            // declared bool), $afterId took the `false` meant for it, and
            // `AT_END` — the whole point of the call, per the note above — fell
            // off the end onto a parameter that does not exist. Fatal, in the
            // one path that keeps a deleted parent's sub-tasks.
            $this->reparent(
                $child,
                null,
                $actorId,
                null,
                false,
                null,
                false,
                null,
                null,
                self::AT_END
            );
        }
    }

    /**
     * Copy a task, and everything under it.
     *
     * What is copied is what describes the WORK: the title the caller chose,
     * the description, the kind, where it sits, who it is for, its dates, its
     * priority, its labels, its custom-field answers, and its whole subtree.
     *
     * ⚠️ What is NOT copied is what describes the work's HISTORY — comments,
     * attachments, the timeline, followers other than the people the copy
     * itself involves, and its completion. A duplicate that arrived already
     * finished, carrying a conversation nobody in it had, is not a copy of the
     * task; it is a copy of the record of the task.
     *
     * ⚠️ Recurrence is not copied either. A rule points at the currently-live
     * occurrence and there is exactly one per series — duplicating it would
     * make two tasks claim to be the same series, and the next spawn would pick
     * one of them.
     *
     * @param Task $task
     * @param string $title The copy's title. Chosen by the caller, because the
     *        wording ("Copy of …") is a translated string and this is not where
     *        translations live.
     * @param int $actorId
     * @return Task The copy.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function duplicate(Task $task, string $title, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);
        // D-A: the copy says what was typed in the live description, not its last store.
        app(CollabDocs::class)->flush($task);

        $links = app(TaskSpaceLinkService::class);
        $boards = $links->linkedSpaceIds((int) $task->id, true);

        // ⚠️ EVERY BOARD THE COPY LANDS ON, BEFORE THE FIRST WRITE. Editing the
        // original is a union, but the copy is CREATED on its home and then
        // linked onto each other board, and each of those is a write on that
        // board. Asked afterwards, link() refused only once the copy was
        // already committed on the home — a 403 that left a task behind.
        // Asked up front rather than inside an outer transaction because
        // insert() queues its notification outside its own, on purpose.
        foreach (array_unique([(int) $task->space_id, ...$boards]) as $spaceId) {
            $this->assertCanEdit((int) $spaceId, $actorId);
        }

        $copy = $this->insert((int) $task->space_id, $this->copyableAttributes($task, $title), $actorId);

        // ⚠️ ONTO EVERY BOARD THE ORIGINAL IS ON, unsectioned and appended. A
        // copy that appeared on one board of three is a copy of the wrong
        // thing: the reader duplicated a piece of work that several teams were
        // watching, and only one of them would see the second one.
        //
        // ⚠️ NOT the sections, for the same reason a move does not carry one.
        // The copy lands in each board's default bucket, which is where a new
        // card arrives everywhere else in this product.
        foreach ($boards as $spaceId) {
            if ($spaceId === (int) $task->space_id) {
                continue;
            }

            $links->link($copy, $spaceId, null, $actorId, true);
        }

        $this->copyBelongings($task, $copy, $actorId);
        // The actor's own reminders only — "Decided by default" §3 of
        // dev-docs/2026-09-25-multiple-task-reminders.md.
        app(TaskReminders::class)->copy($task, $copy, 0, $actorId);
        $this->copyDescendants($task, $copy, $actorId);

        $this->events->duplicated($task, $actorId, (int) $copy->id, (string) $copy->title);

        return $copy;
    }

    /**
     * Start the next piece of work this one leads to.
     *
     * A sibling, not a sub-task: a follow-up is what happens AFTER, and putting
     * it underneath would make finishing the original impossible to read —
     * every progress count would say 1/2 forever.
     *
     * ⚠️ Dates are deliberately NOT carried over. The follow-up is not due when
     * its predecessor was; inheriting a date that has often already passed
     * would put it straight into the overdue pile on the day it is created.
     *
     * ⚠️ AND NEITHER IS `source_url`, where {@see duplicate()} DOES carry it.
     * The two differ on purpose: a duplicate is the same work again and is
     * therefore about the same page, while a follow-up is the NEXT piece of
     * work — it is what the article led to, not the article.
     *
     * ⚠️ And the reminder goes with them, dropped by leaving the key out of the
     * list below rather than by clearing it afterwards. An offset with no date
     * arms nothing, so carrying one over would be a setting the reader can see
     * on a task that could never act on it.
     *
     * @param Task $task
     * @param string $title
     * @param string|null $description
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    public function followUp(Task $task, string $title, ?string $description, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);
        // ⚠️ AND THE HOME ITSELF, which is where the follow-up is created. The
        // union above lets an editor on a linked board work on this task; it
        // does not let them add work to a board they may only read.
        $this->assertCanEdit((int) $task->space_id, $actorId);

        $next = $this->insert((int) $task->space_id, [
            'title' => $title,
            'description' => $description,
            // ⚠️ THE SECTION ON THE BOARD IT IS BEING CREATED ON, which is the
            // original's home — insert() is given that space id above, and a
            // section from any other board would be refused as foreign to it.
            'section_id' => $this->sectionOnBoard($task, (int) $task->space_id),
            'parent_task_id' => $task->parent_task_id,
            'assigned_to' => $task->assigned_to,
            'priority' => $task->priority,
        ], $actorId);

        // Recorded on the ORIGINAL. The follow-up has its own "created" event;
        // what the timeline cannot otherwise say is that this task led to it.
        $this->events->followedUp($task, $actorId, (int) $next->id, (string) $next->title);

        return $next;
    }

    /**
     * Change what kind of thing a task is.
     *
     * @param Task $task
     * @param string $type One of {@see Task::TYPES}.
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function convertType(Task $task, string $type, int $actorId): Task
    {
        $this->assertCanEditTask($task, $actorId);

        if (!in_array($type, Task::TYPES, true)) {
            throw TaskRuleViolation::unknownTaskType();
        }

        $from = $task->kind();

        if ($from === $type) {
            return $task;
        }

        $task->type = $type;

        // ⚠️ A milestone loses its start date, and this is a real loss the
        // reader should be warned about before they confirm — a milestone is a
        // point in time, and a marker drawn from a range has to pick an end. A
        // decision recorded on something that is no longer an approval is a
        // decision no screen draws. Both live in one place now, so a fourth
        // write path cannot forget them the way update() did.
        $this->applyKindRules($task);
        $this->applyDateOrder($task);

        $task->updated_by = $actorId;
        $task->updated_at = now();
        $task->save();

        // Beside it, and always beside it: TaskReminders::rearm() is the
        // product's ONE recomputation point, and a kind rule that ever
        // touched a due field would otherwise leave every row's trigger
        // pointing at a date the task no longer has. Today it is a no-op — no
        // rule above moves `due_date`, `due_time` or an offset — and that is
        // the cheapest moment to make the contract true rather than the
        // moment it stops being.
        app(TaskReminders::class)->rearm($task);

        $this->events->typeChanged($task, $actorId, $from, $type);

        return $task;
    }

    /**
     * Answer an approval.
     *
     * ⚠️ THE SAME GATE AS COMPLETING, not as editing. Approving IS completing —
     * with an answer attached — so the person a decision was assigned to can
     * make it without being able to edit the board, which is the whole point of
     * assigning it to them.
     *
     * ⚠️ `changes_requested` does not close the task, and REOPENS it if it was
     * closed. That is the outcome that is not an ending, and the reason the
     * answer cannot live in `completed_at`.
     *
     * @param Task $task
     * @param string $outcome One of {@see Task::APPROVAL_OUTCOMES}.
     * @param int $actorId
     * @return Task
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function approve(Task $task, string $outcome, int $actorId): Task
    {
        $this->assertCanCompleteThis($task, $actorId);

        if (!$task->isApproval()) {
            throw TaskRuleViolation::notAnApproval();
        }

        if (!in_array($outcome, Task::APPROVAL_OUTCOMES, true)) {
            throw TaskRuleViolation::unknownApprovalOutcome();
        }

        // ⚠️ ALREADY IN THAT STATE — the answer AND the open/closed it implies
        // — IS A NO-OP, so an offline `task.approve` replayed after a lost
        // answer (or a double click) records one decision, not two.
        $closes = $outcome !== Task::APPROVAL_CHANGES_REQUESTED;

        if ($task->approval_status === $outcome && ($task->completed_at !== null) === $closes) {
            return $task;
        }

        $task->approval_status = $outcome;
        $task->updated_by = $actorId;
        $task->updated_at = now();
        $task->save();

        $this->events->approved($task, $actorId, $outcome);

        if ($outcome === Task::APPROVAL_CHANGES_REQUESTED) {
            if ($task->completed_at !== null) {
                $this->markReopened($task, $actorId);
            }

            return $task;
        }

        if ($task->completed_at === null) {
            $this->markComplete($task, $actorId);
        }

        return $task;
    }

    /**
     * The attributes a copy inherits from its original.
     *
     * @param Task $task
     * @param string $title
     * @return array<string, mixed>
     */
    private function copyableAttributes(Task $task, string $title): array
    {
        return [
            'title' => $title,
            'description' => $task->description,
            // A copy of a task made from a link is a task about the same page.
            'source_url' => $task->source_url,
            'type' => $task->kind(),
            // ⚠️ THE HOME BOARD'S SECTION. A copy is created on the original's
            // home board and then linked onto the rest; the sections of those
            // other boards are theirs, and duplicate() carries each link's own.
            //
            // ⚠️ NOT ASKED FOR A SUB-TASK, which has no section anywhere and
            // would have insert() clear it regardless. This method runs once
            // per node of a copied subtree, so the question skipped is a query
            // per row rather than a tidiness.
            'section_id' => $task->parent_task_id === null
                ? $this->sectionOnBoard($task, (int) $task->space_id)
                : null,
            'parent_task_id' => $task->parent_task_id,
            'assigned_to' => $task->assigned_to,
            'start_date' => $task->start_date?->format('Y-m-d'),
            'due_date' => $task->due_date?->format('Y-m-d'),
            'due_time' => $task->due_time,
            // A copy of an hour-long review is an hour long.
            'duration_minutes' => $task->duration_minutes,
            'priority' => $task->priority,
        ];
    }

    /**
     * The labels and field answers that travel with a copy.
     *
     * @param Task $from
     * @param Task $to
     * @param int $actorId
     * @return void
     */
    private function copyBelongings(Task $from, Task $to, int $actorId): void
    {
        $labelIds = $from->labels()->pluck('labels.id')->map(fn ($id): int => (int) $id)->all();

        if ($labelIds !== []) {
            $to->labels()->sync($labelIds);
        }

        // Resolved from the container rather than injected, for the same reason
        // TaskTree is: every test in this product builds TaskService by hand
        // with three arguments.
        app(TaskFieldService::class)->copyValues($from, $to, $actorId);
    }

    /**
     * Copy a task's whole subtree under its copy.
     *
     * ⚠️ Iterative with an explicit queue, and capped, like every other walk in
     * this product. A duplicate is one click; without a bound it is one click
     * that can write an unbounded number of rows.
     *
     * @param Task $source
     * @param Task $copy
     * @param int $actorId
     * @return void
     */
    private function copyDescendants(Task $source, Task $copy, int $actorId): void
    {
        $this->walkCopy($source, $copy, $actorId, false, null);
    }

    /**
     * Copy only the sub-tasks that say they come back, for one occurrence of a
     * repeating task.
     *
     * ⚠️ FLAGGED-ONLY AT EVERY LEVEL, which is what makes the walk terminate
     * correctly rather than merely quickly: an unflagged child is not copied,
     * so its own descendants are unreachable and a flagged grandchild under an
     * unflagged parent never comes back. That is the rule the drawer greys the
     * control out for, rather than a silent surprise.
     *
     * ⚠️ AND THE FLAG COPIES ITSELF. Without that the routine survives exactly
     * one occurrence and then quietly stops — the bug this method would
     * otherwise ship with, and the reason it is stated here as well as in the
     * attribute list.
     *
     * ⚠️ DATES ARE SHIFTED BY THE PARENT'S OWN MOVE, not carried. A step due ten
     * days before its parent must still be ten days before it next month; a date
     * carried unchanged would arrive already overdue, on work that has not
     * started. A child with no date keeps none.
     *
     * @param Task $source The occurrence being repeated.
     * @param Task $copy The occurrence just created.
     * @param int $actorId
     * @param int $dayShift Days between the two occurrences' due dates.
     * @return void
     */
    public function copyRepeatingDescendants(Task $source, Task $copy, int $actorId, int $dayShift): void
    {
        $this->walkCopy($source, $copy, $actorId, true, $dayShift);
    }

    /**
     * The walk both of the above are.
     *
     * @param Task $source
     * @param Task $copy
     * @param int $actorId
     * @param bool $flaggedOnly Whether to take only `repeats_with_parent` rows.
     * @param int|null $dayShift Days to move every copied date by, or null.
     * @return void
     */
    private function walkCopy(Task $source, Task $copy, int $actorId, bool $flaggedOnly, ?int $dayShift): void
    {
        $queue = [[(int) $source->id, $copy]];
        $made = 0;

        while ($queue !== []) {
            [$oldId, $newParent] = array_shift($queue);

            // access-checked: the actor's edit right on this task's space was
            // asserted by duplicate(), and a descendant is always in that same
            // space — the product refuses to parent across one. The recurrence
            // caller has no actor at all and is authorised by the rule having
            // been written, exactly as spawn() itself is.
            $children = Task::where('parent_task_id', $oldId)
                ->when($flaggedOnly, fn ($query) => $query->where('repeats_with_parent', true))
                ->inSiblingOrder()
                ->get();

            foreach ($children as $child) {
                if ($made >= TaskTree::MAX_NODES) {
                    return;
                }

                $attributes = $this->copyableAttributes($child, (string) $child->title);
                $attributes['parent_task_id'] = (int) $newParent->id;

                if ($flaggedOnly) {
                    $attributes['start_date'] = self::shiftDay($attributes['start_date'] ?? null, $dayShift);
                    $attributes['due_date'] = self::shiftDay($attributes['due_date'] ?? null, $dayShift);
                }

                // ⚠️ A REFUSED CHILD COSTS THE STEP, NEVER THE OCCURRENCE. An
                // assignee who has since lost the space, a stale activity link
                // — the same failures spawn() already absorbs for the task
                // itself, and a routine losing one step is a smaller failure
                // than a month with no task at all.
                try {
                    $childCopy = $this->insert((int) $child->space_id, $attributes, $actorId, false);
                } catch (Throwable $e) {
                    continue;
                }

                $made++;

                if ($flaggedOnly) {
                    // ⚠️ SET HERE AND NOT THROUGH insert()'s ATTRIBUTE LIST, on
                    // purpose. That list is what every create path in the product
                    // may fill — quick add, the API, the composers — and no form
                    // request validates this column. Widening it would make an
                    // unvalidated field settable from all of them to save one
                    // UPDATE per copied step.
                    //
                    // ⚠️ AND WITHOUT THIS THE ROUTINE SURVIVES EXACTLY ONE
                    // OCCURRENCE: the copy would come back unflagged and never
                    // be a source again. It is the bug this method would
                    // otherwise ship with.
                    $childCopy->repeats_with_parent = true;
                    $childCopy->save();
                }

                $this->copyBelongings($child, $childCopy, $actorId);
                // A duplicate copies the actor's reminders, a recurrence
                // everybody's (§2 and §3 of the reminders plan).
                app(TaskReminders::class)->copy($child, $childCopy, $dayShift ?? 0, $flaggedOnly ? null : $actorId);

                $queue[] = [(int) $child->id, $childCopy];
            }
        }
    }

    /**
     * One `Y-m-d` moved by a number of days, or null.
     *
     * ⚠️ FORMATTED BY HAND FROM A DATE, never through a timestamp. The product's
     * standing rule: local midnight serialised as UTC is the day before east of
     * Greenwich, which is the bug that walked every due date one day earlier.
     *
     * @param string|null $day
     * @param int|null $shift
     * @return string|null
     */
    private static function shiftDay(?string $day, ?int $shift): ?string
    {
        if ($day === null || $day === '' || $shift === null || $shift === 0) {
            return $day;
        }

        return Carbon::parse($day)->startOfDay()->addDays($shift)->format('Y-m-d');
    }

    /**
     * Add a follower.
     *
     * Following is not access: a follower who loses the space stops being able
     * to read the task, and the notification path checks the space rather than
     * this list.
     *
     * @param Task $task
     * @param int $adminId
     * @return void
     */
    public function follow(Task $task, int $adminId): void
    {
        DB::table('followers')->updateOrInsert(
            ['task_id' => $task->id, 'user_id' => $adminId],
            ['created_at' => now()]
        );

        // ⚠️ CALLED IN LOOPS AND FROM INSIDE OTHER WRITES, AND THAT IS FINE.
        // The broadcaster is a collector keyed by board, so three mentions
        // followed in one request are still one message — see touchTask().
        $this->live()->touchTask($task);
    }

    /**
     * Remove a follower.
     *
     * @param Task $task
     * @param int $adminId
     * @return void
     */
    public function unfollow(Task $task, int $adminId): void
    {
        DB::table('followers')
            ->where('task_id', $task->id)
            ->where('user_id', $adminId)
            ->delete();

        $this->live()->touchTask($task);
    }

    /**
     * Put somebody ELSE on a task's people.
     *
     * ⚠️ NOT follow(), WHICH IS THE UNCHECKED WRITE. That one is called by
     * assign(), by commenting, and by the reader following a task themselves —
     * three acts already gated by their own callers. This is the one that acts
     * on another person, and it asks both questions.
     *
     * ⚠️ EDITOR, THE SAME BAR AS ASSIGNING. Putting somebody on a task decides
     * what reaches them; it is a smaller act than handing them the work, and it
     * is the same kind of act, so it takes the same rights. A commenter who
     * wants to pull somebody in has @mention, which is the act that says so out
     * loud in the thread.
     *
     * ⚠️ AND FOLLOWING IS NOT ACCESS. A person who cannot already read the task
     * is refused rather than quietly granted it — see FollowerHasNoAccess, and
     * assign() above, which draws the same line for the same reason. Asked with
     * canViewTask(), the union across every board the task is on, because that
     * is what "can read this task" means here.
     *
     * @param Task $task
     * @param int $adminId The person being added.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws FollowerHasNoAccess
     */
    public function addFollower(Task $task, int $adminId, int $actorId): void
    {
        $this->assertCanEditTask($task, $actorId);

        if (!$this->access->canViewTask($task, $adminId)) {
            throw new FollowerHasNoAccess($adminId, (int) $task->space_id);
        }

        $this->follow($task, $adminId);

        // ⚠️ AND THEY ARE TOLD. Being put on a task is what starts every other
        // notification about it arriving; without this the first somebody knows
        // is a comment on work nobody told them they were part of. Sent from
        // here rather than from follow(), which is also the assignee's
        // auto-follow and the reader following a task themselves — neither of
        // which is news, and the first of which already sends `assigned`.
        $this->notifier->addedToTask($task, $adminId, $actorId);

        // ⚠️ AND IT IS ON THE RECORD. The notification tells the one person; the
        // timeline is what answers "why is Marta on this" for everybody else,
        // three weeks later, when the notification is long gone. Recorded here
        // rather than in follow() for the same reason the notification is: that
        // one is also the assignee's auto-follow and the reader following a
        // task themselves, neither of which is anybody else's business.
        $this->events->follower($task, $actorId, $adminId, $this->personName($adminId), true);
    }

    /**
     * Take somebody off a task's people.
     *
     * ⚠️ LEAVING IS ALWAYS YOURS. Anybody who can read a task may stop hearing
     * about it — that is what the follow toggle in the drawer's menu has always
     * meant — so only removing SOMEBODY ELSE needs editor.
     *
     * ⚠️ AND THE ASSIGNEE CANNOT BE REMOVED BY SOMEBODY ELSE. They are on the
     * task because the task is theirs: assign() follows them, the people row
     * lists them whether or not that row exists, and deleting it would leave
     * them drawn on the task and silently no longer told about it. Change the
     * assignee to take them off. They may still leave it themselves, which is a
     * decision about their own notifications rather than one made for them.
     *
     * @param Task $task
     * @param int $adminId The person being removed.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function removeFollower(Task $task, int $adminId, int $actorId): void
    {
        if ($adminId === $actorId) {
            if (!$this->access->canViewTask($task, $actorId)) {
                throw TaskAccessDenied::invisible((int) $task->space_id, $actorId);
            }

            $this->unfollow($task, $adminId);

            return;
        }

        $this->assertCanEditTask($task, $actorId);

        if ($task->assigned_to !== null && (int) $task->assigned_to === $adminId) {
            throw TaskRuleViolation::assigneeStaysOnTheTask();
        }

        $this->unfollow($task, $adminId);

        // ⚠️ ONLY THIS BRANCH RECORDS. Leaving a task yourself is a decision
        // about your own notifications — the early return above — and putting
        // it on a timeline everybody reads would make a private choice public.
        // Taking somebody ELSE off is a decision made for them, and that is
        // what belongs on the record.
        $this->events->follower($task, $actorId, $adminId, $this->personName($adminId), false);
    }

    /**
     * One admin's name, for an event that has to survive them being renamed.
     *
     * ⚠️ THE HANDLE STANDS IN for an admin with no full name, rather than an
     * empty string: the sentence this feeds reads "put ___ on this task", and a
     * blank there is a row that says nothing happened.
     *
     * @param int $adminId
     * @return string
     */
    private function personName(int $adminId): string
    {
        // access-checked: the caller has already asserted its right to put this
        // person on the task, and this reads nothing but their name.
        //
        // Resolved from the container for the reason tree() gives: every test
        // in this product builds TaskService by hand with three arguments.
        return app(HostDirectory::class)->user($adminId)['name'] ?? '';
    }

    // ----------------------------------------------------------- invariants

    /**
     * A task is grouped by a section of its own space, or by none.
     *
     * @param int $spaceId
     * @param mixed $sectionId
     * @return int|null
     * @throws TaskRuleViolation
     */
    /**
     * Which section a task sits in ON ONE BOARD, given only its id.
     *
     * ⚠️ THE BOARD IS PART OF THE QUESTION NOW. The one caller is reparent(),
     * asking where the former parent sits so an outdented task can land beside
     * it — and that parent sits in a different section on each board it is on,
     * so the answer without a board named would be one board's answer applied
     * to another.
     *
     * @param int|null $taskId
     * @param int $spaceId
     * @return int|null Null when there is no task, or it has no section there.
     */
    private function sectionOf(?int $taskId, int $spaceId): ?int
    {
        if ($taskId === null) {
            return null;
        }

        // access-checked: the one caller is reparent(), which asserted the
        // actor's edit right on this board above — and $taskId is the task's
        // own former PARENT, which the product refuses to place in any other
        // space.
        $sectionId = DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->value('section_id');

        return $sectionId === null ? null : (int) $sectionId;
    }


    private function resolveSectionId(int $spaceId, $sectionId): ?int
    {
        if ($sectionId === null || $sectionId === '') {
            return null;
        }

        $belongs = Section::query()
            ->where('id', (int) $sectionId)
            ->where('space_id', $spaceId)
            ->exists();

        if (!$belongs) {
            throw TaskRuleViolation::sectionBelongsToAnotherSpace();
        }

        return (int) $sectionId;
    }

    /**
     * A sub-task lives in its parent's space, and nests no deeper than
     * TaskTree::MAX_DEPTH.
     *
     * @param int $spaceId
     * @param int|null $parentId
     * @return int|null
     * @throws TaskRuleViolation
     */
    private function resolveParentId(int $spaceId, $parentId): ?int
    {
        if ($parentId === null || $parentId === '') {
            return null;
        }

        // access-checked: the caller's edit right on $spaceId was asserted
        // before this runs, and the row is constrained to that same space.
        $parent = DB::table('tasks')
            ->where('id', (int) $parentId)
            ->whereNull('deleted_at')
            ->first(['space_id', 'parent_task_id']);

        if ($parent === null || (int) $parent->space_id !== $spaceId) {
            throw TaskRuleViolation::parentBelongsToAnotherSpace();
        }

        // ⚠️ A DEPTH CHECK, not "the parent must be top-level". Sub-tasks nest
        // now, and the only thing standing between that and an unbounded tree
        // is this number — every walk in TaskTree is bounded by the same one.
        if ($this->tree()->depthOf((int) $parentId) + 1 >= TaskTree::MAX_DEPTH) {
            throw TaskRuleViolation::subtaskTooDeep();
        }

        return (int) $parentId;
    }

    /**
     * @param int $assigneeId
     * @param int $spaceId
     * @return void
     * @throws AssigneeHasNoAccess
     */
    private function assertAssigneeCanSee(int $assigneeId, int $spaceId): void
    {
        if (!$this->access->canView($spaceId, $assigneeId)) {
            throw new AssigneeHasNoAccess($assigneeId, $spaceId);
        }
    }

    /**
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEdit(int $spaceId, int $actorId): void
    {
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    /**
     * The same question about a TASK, which can be on several boards.
     *
     * ⚠️ EDITING IS A UNION, exactly as reading is. An editor on any board a
     * task is on may edit it — which is what makes a card on your own board one
     * you can actually work on, and is how Asana decides it. Asserting the home
     * board instead would draw a read-only card on a board somebody was invited
     * to precisely so they could work on it.
     *
     * ⚠️ THE GATE ON THAT WIDENING IS AT LINK TIME, not here:
     * {@see TaskSpaceLinkService::link()} demands editor on both ends, so
     * putting a private board's task onto a shared one — and handing every
     * editor there the power to rename, reschedule and delete it — is an act
     * only somebody who could already write on both sides can perform.
     *
     * ⚠️ THE SPACE ID IN THE REFUSAL IS THE HOME, for want of a better one. It
     * reaches a log line and never a screen; every caller turns a
     * TaskAccessDenied into the product's one 404.
     *
     * @param Task $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEditTask(Task $task, int $actorId): void
    {
        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible((int) $task->space_id, $actorId);
        }

        if (!$this->access->canEditTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $task->space_id, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    /**
     * Editors may complete anything; a commenter only what is theirs.
     *
     * ⚠️ ASKED ACROSS EVERY BOARD THE TASK IS ON, like every other write —
     * including the commenter half. Somebody given a task on a board where they
     * may comment can close it there, which is the whole point of being given
     * one.
     *
     * @param Task $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanCompleteThis(Task $task, int $actorId): void
    {
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if ($this->access->canEditTask($task, $actorId)) {
            return;
        }

        $isTheirs = $task->assigned_to !== null && (int) $task->assigned_to === $actorId;

        if ($isTheirs && $this->access->canCommentTask($task, $actorId)) {
            return;
        }

        throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
    }

    // -------------------------------------------------------------- plumbing

    /**
     * @param Task $task
     * @param int $actorId
     * @return void
     */
    private function markComplete(Task $task, int $actorId): void
    {
        if ($task->completed_at !== null) {
            return;
        }

        $now = now();

        // ⚠️ THE GUARD IS THE `WHERE`, NOT THE `if` ABOVE. Read-then-write is
        // not a guard when two requests are in flight at once: both load the
        // task with a null `completed_at`, both pass that check, and both fall
        // through to the spawner below — so completing a REPEATING task twice
        // over produced TWO successors, which is a task nobody added appearing
        // on a board. Measured, not theorised: two concurrent POSTs to
        // /complete on one daily rule left three rows where there should have
        // been two.
        //
        // Reachable from the list without trying: the drawer's "Mark complete"
        // fires on every click and the row's tick box on every change, and
        // neither waits for the answer before it can be pressed again.
        //
        // So the claim is the UPDATE itself — only the request whose statement
        // actually moved the column from null goes on to announce it and to
        // repeat it. `update()` reports rows CHANGED, and null-to-a-timestamp
        // always changes.
        //
        // access-checked: a write keyed by the id of a task whose space every
        // caller has already asserted — and the query builder rather than
        // $task->save() only because a save() cannot carry the whereNull that
        // IS the guard.
        $claimed = DB::table('tasks')
            ->where('id', $task->id)
            ->whereNull('completed_at')
            ->update([
                'completed_at' => $now,
                'completed_by' => $actorId,
                'updated_by' => $actorId,
                'updated_at' => $now,
            ]);

        if ($claimed === 0) {
            return;
        }

        // The model in hand now says what the row says. syncOriginal() so a
        // later save() in the same request does not write these a second time.
        $task->completed_at = $now;
        $task->completed_by = $actorId;
        $task->updated_by = $actorId;
        $task->updated_at = $now;
        $task->syncOriginal();

        $this->events->completed($task, $actorId);
        $this->notifier->completed($task, $actorId);

        // ⚠️ AND WHOEVER WAS WAITING FOR IT. Finishing a blocker is the only
        // moment a dependency does anything, and the only moment somebody can
        // act on it — a plan that records what is waiting and never says when it
        // stopped waiting is a plan nobody reads twice.
        //
        // ⚠️ IT NEVER THROWS: see released(). A completion that already happened
        // must not be undone by a message that could not be sent.
        //
        // Resolved from the container, like the two beside it: a constructor
        // argument would be a cycle.
        app(TaskDependencyService::class)->released($task, $actorId);

        // A repeating task produces its successor here rather than in
        // complete(), because a card dropped into a done column is completed
        // too and must repeat the same way.
        //
        // Resolved from the container, not injected: TaskRecurrenceService
        // depends on this class, and a constructor argument would be a cycle —
        // and would break every test that builds TaskService by hand.
        try {
            app(TaskRecurrenceService::class)->onCompleted($task, $actorId);
        } catch (Throwable $e) {
            // ⚠️ A missing next occurrence must never cost the completion. An
            // instance whose recurrence table is not migrated yet still closes
            // tasks.
        }
    }

    /**
     * @param Task $task
     * @param int $actorId
     * @return void
     */
    private function markReopened(Task $task, int $actorId): void
    {
        if ($task->completed_at === null) {
            return;
        }

        $task->completed_at = null;
        $task->completed_by = null;
        $task->updated_by = $actorId;
        $task->save();

        $this->events->reopened($task, $actorId);

        // ⚠️ AND THE OCCURRENCE THE COMPLETION PRODUCED GOES BACK WITH IT.
        // markCompleted() spawns the successor of a repeating task; without
        // this, reopening left the reader with both — the task they took back
        // AND the one the tick had created. Only an untouched successor is
        // removed; see onReopened().
        //
        // ⚠️ IT NEVER THROWS, for the same reason the spawn beside it never
        // does: a reopen that already happened must not be undone by
        // bookkeeping that could not be written.
        try {
            $this->recurrences()->onReopened($task, $actorId);
        } catch (Throwable $e) {
            // An instance whose recurrence table is not migrated yet still
            // reopens tasks.
        }
    }

    /**
     * The client's idempotency key for this create, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It would be a perfectly good unique
     * value, so the SECOND tokenless-but-present create would collide with the
     * first and be answered with somebody else's task. Normalised to null,
     * which the unique index lets any number of rows share.
     *
     * @param array<string, mixed> $attributes
     * @return string|null
     */
    private function clientToken(array $attributes): ?string
    {
        $token = $attributes['client_token'] ?? null;

        if (!is_string($token)) {
            return null;
        }

        $token = trim($token);

        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The task a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE SPACE AND THE ACTOR, though the index is unique across
     * the whole table. What this is for is one client retrying one create, and
     * that retry carries the same space and the same signed-in admin — so
     * anything else bearing that token is not the attempt being retried and
     * must not be handed back. Unscoped it would answer a create posted to a
     * board the caller CAN edit with the id of a task on one they cannot, for
     * anybody who came by a token they did not mint.
     *
     * ⚠️ withTrashed(), because the unique index does not care that a row was
     * soft-deleted. Skipping the bin here would miss the winner and turn a
     * collision into a 500 instead of an answer.
     *
     * @param string $token
     * @param int $spaceId
     * @param int $actorId
     * @return Task|null
     */
    private function taskForToken(string $token, int $spaceId, int $actorId): ?Task
    {
        // access-checked: keyed by a token the caller minted, in a space whose
        // edit right the caller asserted before it got here, and narrowed to
        // rows this same admin created.
        return Task::withTrashed()
            ->where('client_token', $token)
            ->where('space_id', $spaceId)
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * The rows {@see nextPosition()} counts, as a query anything else can reuse.
     *
     * ⚠️ EXTRACTED SO THE RANK CANNOT DRIFT FROM THE POSITION. The whole of the
     * dual write rests on "the end of this group" meaning ONE set of rows, and
     * the bug this shape already survived once is what a second, hand-copied
     * predicate would reintroduce: {@see nextPosition()}'s own docblock records
     * a sub-task landing at position 41 among two siblings because the
     * unsectioned bucket had been asked about the board's top-level cards as
     * well. Sharing the builder makes that class of mistake unstateable rather
     * than merely unlikely.
     *
     * ⚠️ AND THE ONE GROUP A MOVE CHECKS ITS NEIGHBOURS AGAINST —
     * {@see groupInReadOrder()} reads this too, so "where an append lands" and
     * "which rows a drop may name" cannot disagree.
     *
     * What decides the group, and each part is load-bearing:
     *
     *  - for a top-level card, `l.space_id`, `l.is_listed` and `l.section_id`,
     *    because a card is third here and eleventh there, and a sub-task
     *    carried onto a board draws inside its parent, not in a column;
     *  - for a sub-task, its PARENT and each sibling's HOME row, on whatever
     *    board that is. This is {@see Task::scopeInSiblingOrder()}'s definition,
     *    the order every client draws and names neighbours from. Filtering a
     *    sub-task by one board refused a sibling homed on another as "not on
     *    this list" (`dropNeighbourIsNotHere`), and appended a new sub-task
     *    after only the siblings on its own board;
     *  - `t.deleted_at`, by hand, because this is the query builder and the
     *    soft-delete scope does not apply to it.
     *
     * ⚠️ IT DOES NOT EXCLUDE THE ROW BEING PLACED, and neither did
     * nextPosition() before it. A row already in the group counts itself, so an
     * "append" of a row that is already there lands after its own place rather
     * than in it — which is what every caller of nextPosition() has always got,
     * and the rank has to agree with the position rather than be cleverer.
     *
     * @param int $spaceId
     * @param int|null $sectionId Read only when $parentId is null.
     * @param int|null $parentId Null for a top-level task.
     * @return \Illuminate\Database\Query\Builder
     */
    private function appendGroup(int $spaceId, ?int $sectionId, ?int $parentId)
    {
        // access-checked: callers assert their edit right on $spaceId first,
        // and this reads no task content — only where its rows sit.
        return DB::table('space_links as l')
            ->join('tasks as t', 't.id', '=', 'l.task_id')
            ->when(
                $parentId === null,
                fn ($q) => $q->whereNull('t.parent_task_id')
                    ->where('l.space_id', $spaceId)
                    ->where('l.is_listed', true)
                    ->when($sectionId === null, fn ($inner) => $inner->whereNull('l.section_id'))
                    ->when($sectionId !== null, fn ($inner) => $inner->where('l.section_id', $sectionId)),
                fn ($q) => $q->where('t.parent_task_id', $parentId)
                    ->where('l.is_home', true)
            )
            ->whereNull('t.deleted_at');
    }

    /**
     * A rank for a row being appended to the end of a group.
     *
     * The rank half of {@see nextPosition()}, over exactly the rows
     * {@see appendGroup()} defines — same board, same `is_listed`, same
     * section, same parent. Ask the two together or not at all.
     *
     * ⚠️ THE GROUP'S GREATEST RANK IS READ WITH `ORDER BY … DESC`, NOT `max()`
     * AND CERTAINLY NOT IN PHP. PHP compares two numeric strings NUMERICALLY,
     * so `'9' < '10'` is true here and false in every collation the column can
     * carry — `Rank`'s own header calls this the easiest way to get a rank
     * wrong. Letting the database order the column with its own comparison is
     * the only reading that is right by construction, and it is the read
     * `idx_task_space_links_rank` was added for.
     *
     * ⚠️ EVERY EXISTING ROW HAS `rank = NULL` UNTIL THE BACKFILL LANDS, so a
     * group is legitimately a mixture and this must cope with both extremes.
     * `whereNotNull()` steps over the un-ranked rows wherever they sit —
     * including in the middle — and a group with no ranks at all falls back to
     * {@see Rank::first()}, the midpoint of the whole space, which is what an
     * empty ordering gets. Nothing here writes a rank onto anybody else's row:
     * this is an append, not the backfill.
     *
     * ⚠️ NO `lockForUpdate()`, DELIBERATELY. It is called immediately after
     * {@see nextPosition()}, which takes whatever lock its path takes over
     * these very rows through `idx_tasks_board`; asking for a SECOND set of
     * locks over the SAME rows through `idx_task_space_links_rank` is precisely
     * the two-index pattern {@see inGroupLock()}'s docblock records as having
     * deadlocked six concurrent drops. The rank read adds no window the
     * position read did not already have.
     *
     * ⚠️ NULL IS AN ANSWER, NOT AN ERROR. `Rank::between()` refuses rather than
     * truncates when it cannot fit a rank inside `MAX_LENGTH`. Appending is no
     * longer the way to provoke that — `successor()` widens geometrically, so
     * 100,000 consecutive appends reach seven characters and the ceiling is not
     * reachable by appending at all. What can still provoke it is repeated
     * insertion into ONE gap between two close neighbours, which is real
     * bisection and deepens by about a character per five. Refusing the CREATE
     * over that would be a far worse trade than what an un-ranked row costs: it
     * lands in the same state
     * as one the backfill has not reached — drawn at the head of its group
     * rather than nowhere, `position` still breaking the tie — and the group's
     * next {@see resequence()} spreads the whole thing afresh and heals it.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return string|null The rank to write, or null if none could be made.
     */
    private function rankAtEndOfGroup(int $spaceId, ?int $sectionId, ?int $parentId): ?string
    {
        $last = $this->appendGroup($spaceId, $sectionId, $parentId)
            ->whereNotNull('l.rank')
            ->orderByDesc('l.rank')
            ->value('l.rank');

        try {
            return Rank::between($last === null ? null : (string) $last, null);
        } catch (InvalidArgumentException $e) {
            Log::warning('Tasks: could not allocate a rank at the end of a group', [
                'space_id' => $spaceId,
                'section_id' => $sectionId,
                'parent_task_id' => $parentId,
                'after' => $last,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * One rank per index for a group being renumbered 0..n-1.
     *
     * ⚠️ `Rank::sequence(null, null, …)` RATHER THAN `between()` IN A LOOP, and
     * that is not a micro-optimisation: with both neighbours null the allocator
     * spreads the whole space evenly — four characters for any group this
     * product can hold — where repeated appends against a fixed neighbour deepen
     * linearly and reach 201 characters over a thousand rows. The class header
     * measured both.
     *
     * ⚠️ DETERMINISTIC IN THE COUNT ALONE, which is what keeps
     * {@see resequence()} writing the same rows it always wrote: a row whose
     * index is unchanged is handed back the rank it already has and drops out
     * of the statement.
     *
     * ⚠️ A GROUP PAST {@see Rank::MAX_GROUP} GETS NULL, NOT AN EXCEPTION. A
     * hundred thousand cards in one column is a bug worth hearing about — and
     * hearing about it must not be a 500 on a drag that is otherwise perfectly
     * legal. Logged, and the caller falls back to renumbering positions alone,
     * which still orders the group: every read keeps `position` as the
     * tie-break underneath the rank.
     *
     * @param int $count How many rows the group holds after the splice.
     * @return array<int, string>|null Ascending, indexed 0..n-1, or null.
     */
    private function groupRanks(int $count): ?array
    {
        if ($count > Rank::MAX_GROUP) {
            Log::warning('Tasks: a group is too large to rank', ['count' => $count]);

            return null;
        }

        return Rank::sequence(null, null, $count);
    }

    /**
     * Put a rank on one membership row, leaving everything else alone.
     *
     * The create path's half of the dual write: {@see insert()} hands the
     * position to `TaskSpaceLinkService::createHome()` and the rank to this,
     * inside the same transaction. See the call site for why the two are not
     * one statement.
     *
     * @param int $taskId
     * @param int $spaceId
     * @param string|null $rank Null writes nothing at all — see
     *        {@see rankAtEndOfGroup()} for when there is no rank to write.
     * @return void
     */
    private function writeLinkRank(int $taskId, int $spaceId, ?string $rank): void
    {
        if ($rank === null) {
            return;
        }

        // access-checked: the caller created this very task on this very board,
        // having asserted its right to.
        DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->update(['rank' => $rank]);
    }


    /**
     * @param int $sectionId
     * @return bool
     */
    private function sectionCompletes(int $sectionId): bool
    {
        return Section::query()
            ->where('id', $sectionId)
            ->where('is_done_section', true)
            ->exists();
    }
}
