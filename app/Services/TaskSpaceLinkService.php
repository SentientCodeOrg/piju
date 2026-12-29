<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Task;
use App\Models\SpaceMember;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which boards a task is on.
 *
 * A task used to belong to exactly one space and `tasks.space_id` said which.
 * It can now be on several at once — the Asana idea, where a piece of work
 * shows up on the team's board and on the campaign's board and is still ONE
 * task with one assignee, one due date and one comment thread.
 *
 * ⚠️ NOTHING ELSE WRITES `task_space_links`. Membership is an access decision,
 * so it has one gate in one class, the way {@see TaskAccessService} is the one
 * gate for reading. Every method here asserts the actor's **edit** right on the
 * task's home space AND on the space being touched — because:
 *
 * > **Linking a task to a space GRANTS access to it**: its title, description,
 * > comments, attachments and whole event timeline become readable by everyone
 * > who can see that space.
 *
 * That is the exact inverse of the product's other rule, "assignment does not
 * grant access", which exists because auto-adding turns one mis-click in an
 * autocomplete into disclosure. Requiring editor on both ends is what keeps the
 * two rules consistent: you may push work across a boundary only where you
 * could already have written on both sides of it.
 *
 * ⚠️ AND UNLINKING CAN REVOKE IT — including from the task's own assignee, who
 * would then hold work that has left their My Tasks, their deadline bell and
 * their daily digest with nobody told. That case WARNS rather than refuses; see
 * {@see AssigneeWouldLoseAccess} for why it is a warning and
 * {@see AssigneeHasNoAccess} for the paths where it stays a refusal.
 *
 * ⚠️ `is_listed` IS NOT A PERMISSION. A sub-task can be kept off a board its
 * parent was added to — the "Include sub-tasks" choice, made once at link time
 * — and it still gets a row here, at `is_listed = 0`. It remains READABLE
 * through that board, because its parent is; it simply draws nowhere. The
 * reason is arithmetic rather than taste: a card states "2/5" and the drawer
 * lists every sub-task's title, both counted over the whole subtree, so a
 * genuinely invisible sub-task would leave a card claiming five above a
 * disclosure that opens on three. `Task::visibleTo()` must never mention this
 * column; `Task::inSpace()` must always require it.
 *
 * @package App\Services
 */
class TaskSpaceLinkService
{
    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events
    ) {
    }

    /**
     * The tree walker.
     *
     * Resolved from the container rather than injected, exactly as
     * {@see TaskService::tree()} does it and for the same reason: the tests in
     * this product build these services by hand.
     *
     * @return TaskTree
     */
    private function tree(): TaskTree
    {
        return app(TaskTree::class);
    }

    /**
     * Every board a task is on, home first.
     *
     * ⚠️ HOME FIRST IS NOT COSMETIC. The drawer draws these as a list and the
     * first one is the board the task calls home — the one its activity link is
     * validated against and the one a one-line summary names. An order that
     * moved when somebody added a board would move that meaning with it.
     *
     * @param int $taskId
     * @param bool $listedOnly Only the boards it actually draws on. False —
     *        the default — includes the inherited rows, which is what an
     *        access question wants and what a membership list does not.
     * @return array<int, int>
     */
    public function linkedSpaceIds(int $taskId, bool $listedOnly = false): array
    {
        // access-checked: this reads no task content — only which boards a task
        // whose id the caller already holds is on. Every caller that acts on
        // the answer asserts its own right first.
        return DB::table('space_links')
            ->where('task_id', $taskId)
            ->when($listedOnly, fn ($query) => $query->where('is_listed', true))
            ->orderByDesc('is_home')
            ->orderBy('id')
            ->pluck('space_id')
            ->map('intval')
            ->all();
    }

    /**
     * Which section a task sits in on one particular board.
     *
     * @param int $taskId
     * @param int $spaceId
     * @return int|null Null both for "no section" and for "not on that board" —
     *         the caller knows which it asked about.
     */
    public function sectionFor(int $taskId, int $spaceId): ?int
    {
        // access-checked: a section id on a board the caller named, for a task
        // it already holds. Reads no content.
        $value = DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->value('section_id');

        return $value === null ? null : (int) $value;
    }

    /**
     * Record the board a newly created task calls home.
     *
     * ⚠️ CALLED FROM INSIDE {@see TaskService}'s CREATE TRANSACTION, so a row in
     * `tasks` and its first membership commit together. A task with no
     * membership is invisible to every board query in the product — not deleted,
     * not hidden, simply absent from the only kind of query that looks for it.
     *
     * ⚠️ NO ACCESS CHECK, ALONE AMONG THE METHODS HERE. Creating the task was
     * itself gated on editing that board, one call up; re-asserting it would be
     * the same question asked twice, and asking it inside the transaction would
     * hold the lock across a permission read.
     *
     * ⚠️ THE PLACE IS PASSED IN, and `tasks` has no opinion about it. Where a
     * task sits is a fact about a MEMBERSHIP, so the caller — which has just
     * resolved the section and taken `nextPosition()` under the create's own
     * lock — states it here rather than staging it on the model for this method
     * to read back.
     *
     * ⚠️ IDEMPOTENT, because create retries on a duplicate client token and
     * because a restore re-runs this path for a task that may still have its
     * row.
     *
     * @param Task $task Already saved, so it has an id.
     * @param int $actorId
     * @param int|null $sectionId The section on this board, or null for none.
     * @param int $position Where it lands in that group.
     * @return void
     */
    public function createHome(Task $task, int $actorId, ?int $sectionId): void
    {
        // access-checked: creating the task was itself gated on editing this
        // board one call up — see the docblock for why it is not asked twice.
        DB::table('space_links')->updateOrInsert(
            ['task_id' => (int) $task->id, 'space_id' => (int) $task->space_id],
            [
                'section_id' => $sectionId,
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => $actorId,
            ]
        );
    }

    /**
     * A task stays in its workspace; a board in another is refused.
     *
     * ⚠️ REFUSED HERE, IN WORDS, RATHER THAN BY THE DATABASE. The composite
     * foreign key `space_links_task_in_same_tenant` already refuses this row —
     * measured in production as a 23503 under the "Add to space" menu, which
     * the reader saw as a 500. The rule is the separation design's (§5.1):
     * nothing moves between workspaces, and the answer is a sentence.
     *
     * @throws TaskRuleViolation
     */
    private function assertSameWorkspace(Task $task, int $spaceId): void
    {
        $spaceTenant = (int) DB::table('spaces')->where('id', $spaceId)->value('tenant_id');
        // ⚠️ THE TASK'S TENANT IS READ BACK, NOT TRUSTED FROM THE MODEL. A
        // task just made by TaskService::create() carries no `tenant_id`
        // attribute at all — the column took its default in the database and
        // Eloquent never asked for it back — so `(int) $task->tenant_id` is 0
        // on the very object most service callers hand in, and 0 is nobody's
        // workspace.
        $taskTenant = (int) ($task->tenant_id ?? DB::table('tasks')->where('id', (int) $task->id)->value('tenant_id'));

        if ($spaceTenant !== 0 && $taskTenant !== 0 && $spaceTenant !== $taskTenant) {
            throw TaskRuleViolation::acrossWorkspaces();
        }
    }

    /**
     * Put a task on a board.
     *
     * ⚠️ IDEMPOTENT. Two people pressing the same button at the same moment
     * both find nothing there; the unique key makes the second a no-op rather
     * than a duplicate membership every count would then report twice.
     *
     * ⚠️ EXCEPT THAT LINKING AN ALREADY-INHERITED SUB-TASK PROMOTES IT. A
     * sub-task carried onto a board at `is_listed = 0` and then linked in its
     * own right becomes listed there. That is the only way to change the
     * Include-sub-tasks answer after the fact, and it is deliberately the same
     * act rather than a second endpoint.
     *
     * @param Task $task
     * @param int $spaceId The board to add it to.
     * @param int|null $sectionId Where in that board. A section belonging to
     *        another board is dropped to null rather than refused — the same
     *        answer {@see TaskService::resolveSectionId()} gives.
     * @param int $actorId
     * @param bool $includeSubtasks Whether the subtree draws on that board too.
     *        TRUE is the default and the answer a client that omits the key
     *        must get: inheriting is what every path did before this existed.
     * @return void
     * @throws TaskAccessDenied When the actor cannot edit either board.
     * @throws TaskRuleViolation When the board is in another workspace.
     */
    public function link(
        Task $task,
        int $spaceId,
        ?int $sectionId,
        int $actorId,
        bool $includeSubtasks = true
    ): void {
        $this->assertCanEditTask($task, $actorId);
        $this->assertCanEdit($spaceId, $actorId);
        $this->assertSameWorkspace($task, $spaceId);

        $sectionId = $this->sectionInSpace($sectionId, $spaceId);

        // ⚠️ WALKED BEFORE THE WRITE, and with the trashed rows included: a
        // sub-task in the bin is restored into whatever board its parent is on,
        // so leaving it out here would restore it onto a board that has since
        // been removed.
        $descendants = $this->tree()->descendantIds((int) $task->id, true);

        // ⚠️ EVERY SUB-TASK IT WOULD ADD MUST BE THE ACTOR'S TO ADD. Editing is a
        // union over a task's boards, so a row written here hands the target's
        // editors a sub-task somebody deliberately kept off it.
        $this->assertSubtreeMayFollow($descendants, $spaceId, $actorId);

        DB::transaction(function () use ($task, $spaceId, $sectionId, $actorId, $includeSubtasks, $descendants): void {
            $existing = $this->linksOn(array_merge([(int) $task->id], $descendants), $spaceId);

            $this->writeLink(
                (int) $task->id,
                $spaceId,
                $sectionId,
                true,
                $actorId,
                $existing,
                // ⚠️ RE-DERIVED INSIDE THE CLOSURE: DB::transaction retries, and
                // a rank computed above it would be reused after a rollback.
                //
                // ⚠️ AND THE PARENT NARROWS THE GROUP. A sub-task linked onto a
                // board on its own is ranked among its parent's children, not
                // among that board's top-level unsectioned cards.
                $this->nextRank($spaceId, $sectionId, $task->parent_task_id)
            );

            foreach ($descendants as $descendantId) {
                // ⚠️ NO SECTION. A sub-task is drawn under its parent in every
                // view, so it has no place of its own in a column; its rank is
                // its order among its siblings, which is the same on every
                // board its parent is on.
                $this->writeLink(
                    $descendantId,
                    $spaceId,
                    null,
                    $includeSubtasks,
                    $actorId,
                    $existing,
                    $this->siblingRank($descendantId, $spaceId)
                );
            }
        }, 3);

        $this->events->linked($task, $actorId, $spaceId, $includeSubtasks);
    }

    /**
     * Take a task off a board.
     *
     * @param Task $task
     * @param int $spaceId
     * @param int $actorId
     * @param bool $confirmed The reader has been told who loses sight of it and
     *        said go on. See {@see AssigneeWouldLoseAccess}.
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation The last board, or the home without a successor.
     * @throws AssigneeWouldLoseAccess Unless $confirmed.
     */
    public function unlink(Task $task, int $spaceId, int $actorId, bool $confirmed = false): void
    {
        $this->assertCanEditTask($task, $actorId);
        $this->assertCanEdit($spaceId, $actorId);

        $link = $this->linkRow((int) $task->id, $spaceId);

        if ($link === null) {
            return;
        }

        // ⚠️ THE LAST-BOARD CHECK COMES FIRST, and the order is the advice
        // rather than the logic: the last board is always the home, so both
        // refusals fire — and "make another board the home first" is useless
        // counsel when there is no other board. "Delete it instead" is the act
        // the reader actually wants.
        if ($link->is_listed && count($this->linkedSpaceIds((int) $task->id, true)) === 1) {
            throw TaskRuleViolation::aTaskNeedsABoard();
        }

        if ($link->is_home) {
            throw TaskRuleViolation::homeBoardNeedsASuccessor();
        }

        $descendants = $this->tree()->descendantIds((int) $task->id, true);
        $moving = array_merge([(int) $task->id], $descendants);

        $remaining = array_values(array_diff($this->linkedSpaceIds((int) $task->id), [$spaceId]));

        if (!$confirmed) {
            $this->assertNobodyIsStranded($task, $moving, $remaining, $spaceId);
        }

        DB::transaction(function () use ($moving, $spaceId, $remaining): void {
            // access-checked: the actor's edit right on both boards was
            // asserted above, and these are that task's own descendants.
            DB::table('space_links')
                ->whereIn('task_id', $moving)
                ->where('space_id', $spaceId)
                ->delete();

            // ⚠️ THE ANSWERS TO THAT BOARD'S FIELDS GO WITH IT — but only the
            // ones no remaining board still draws a column for. A field belongs
            // to a board, and there is no honest way to guess which field over
            // here meant the same thing as one over there.
            app(TaskFieldService::class)->dropValuesOutsideSpaces($remaining, $moving);
        }, 3);

        $this->events->unlinked($task, $actorId, $spaceId);
    }

    /**
     * Name a different board as the task's home.
     *
     * The home is `tasks.space_id`: NOT NULL, and the single unambiguous answer
     * the activity link, the personal space, inline label creation, the restore
     * path and every one-line summary each need.
     *
     * ⚠️ NO ASSIGNEE WARNING HERE, deliberately. Changing which board is home
     * removes nothing and so revokes nothing; the board that is being dropped
     * is dropped by {@see unlink()}, which runs the check itself. A warning on
     * both would fire twice for one act.
     *
     * ⚠️ THE ACTIVITY LINK IS RE-VALIDATED. An activity belongs to a PROJECT
     * and is anchored to the home board, so a home that has moved to a board of
     * another project must not go on counting toward the old project's progress
     * and staff-time totals from a board that project's readers cannot see.
     *
     * ⚠️ THE SUBTREE'S HOME MOVES WITH IT. A sub-task lives in its parent's
     * space, and every parent check on write depends on that. Left behind, the
     * parent's old children kept the old home while a new one landed on the
     * new board, so siblings split across two homes. Taking the old board away
     * then deleted the children's only home rows. See
     * {@see carrySubtreeHome()}.
     *
     * @param Task $task
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When the task is not on that board, or a
     *         sub-task the actor may not edit would be carried onto it.
     */
    public function setHome(Task $task, int $spaceId, int $actorId): void
    {
        $this->assertCanEditTask($task, $actorId);
        $this->assertCanEdit($spaceId, $actorId);

        $from = (int) $task->space_id;
        $alreadyHome = $from === $spaceId;
        $link = $alreadyHome ? null : $this->linkRow((int) $task->id, $spaceId);

        if (!$alreadyHome && ($link === null || !$link->is_listed)) {
            throw TaskRuleViolation::homeBoardMustBeLinked();
        }

        // ⚠️ THE BINNED ONES TOO. A binned sub-task is restored onto its home;
        // left behind, an unlink of the old board deletes its only row.
        $descendants = $this->tree()->descendantIds((int) $task->id, true);

        $this->assertSubtreeMayFollow($descendants, $spaceId, $actorId);

        // access-checked: the boards this task's own subtree is leaving, for
        // the live signal below. Reads no content.
        $leftBoards = DB::table('tasks')
            ->whereIn('id', $descendants)
            ->where('space_id', '!=', $spaceId)
            ->distinct()
            ->pluck('space_id')
            ->map('intval')
            ->all();

        // ⚠️ ALREADY HOME IS NOT DONE WHILE THE SUBTREE IS NOT. The delete path
        // re-homes a kept sub-task that may already live on the target, and its
        // own children must still follow it.
        if ($alreadyHome && $leftBoards === []) {
            return;
        }

        DB::transaction(function () use ($task, $spaceId, $link, $actorId, $descendants, $alreadyHome): void {
            if (!$alreadyHome) {
                // access-checked: this task's own rows, on boards the actor's
                // edit right was asserted for.
                DB::table('space_links')
                    ->where('task_id', (int) $task->id)
                    ->update(['is_home' => false]);

                // access-checked: this task's own row, on a board the actor's
                // edit right was asserted for at the top of setHome().
                DB::table('space_links')
                    ->where('id', (int) $link->id)
                    ->update(['is_home' => true]);

                // ⚠️ THE HOME BOARD IS ALL THE TASK ITSELF RECORDS. Where it
                // sits on that board — its section and its place in the column
                // — is the membership row's, and was already there before this
                // ran: making a link home does not move the card.
                $task->space_id = $spaceId;

                $task->updated_by = $actorId;
                $task->updated_at = now();
                $task->save();
            }

            $this->carrySubtreeHome($descendants, $spaceId, $actorId);
        }, 3);

        // ⚠️ THE SUBTREE IS WRITTEN THROUGH THE QUERY BUILDER, so Task::updated
        // never fires for it. The task's own save() signals its two boards;
        // a descendant homed somewhere else is signalled here.
        $live = app(TaskLiveBroadcaster::class);

        foreach (array_unique([...$leftBoards, $spaceId]) as $board) {
            $live->touch($board, (int) $task->id);
        }

        if (!$alreadyHome) {
            $this->events->homeChanged($task, $actorId, $from, $spaceId);
        }
    }

    /**
     * Refuse a new home that would hand a sub-task to a board's editors when
     * the actor could not edit that sub-task themselves.
     *
     * ⚠️ ONLY THE DESCENDANTS WITH NO ROW ON THE TARGET. Editing is a union
     * over a task's boards and the actor edits the target, so one already
     * there is already theirs. One kept off it — unlinked by somebody who
     * could — is not, and carrying it across would be a takeover.
     *
     * ⚠️ BINNED ONES ARE ASKED TOO. Carried, a binned sub-task is restorable by
     * the target's editors, which is the same takeover one restore later.
     *
     * ⚠️ link() ASKS THE SAME QUESTION, and it runs first on the move and
     * delete paths, so by the time setHome() asks it every descendant already
     * has a row here and only link()'s answer can refuse.
     *
     * @param int[] $descendants
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertSubtreeMayFollow(array $descendants, int $spaceId, int $actorId): void
    {
        $missing = array_diff($descendants, array_keys($this->linksOn($descendants, $spaceId)));

        if ($missing === []) {
            return;
        }

        // access-checked: this task's own descendants, loaded to ask the gate.
        foreach (Task::withTrashed()->whereIn('id', $missing)->get(['id', 'space_id']) as $descendant) {
            if (!$this->access->canEditTask($descendant, $actorId)) {
                throw TaskRuleViolation::subtreeNeedsEveryBoard();
            }
        }
    }

    /**
     * Re-home a parent's whole subtree on the board the parent now lives on.
     *
     * ⚠️ THE WHOLE SUBTREE, not one level. A move that took only the direct
     * children would leave grandchildren in a space their parent has left.
     *
     * ⚠️ A ROW ON THE TARGET IS MADE FIRST, LISTED, like {@see link()} with
     * sub-tasks included. A child kept off that board, or added after the
     * parent was linked, has no listed row to become home. A home must be a
     * listed link. `writeLink()` only ever raises the listing, and copies the
     * sibling rank.
     *
     * ⚠️ `tasks.space_id` AND `is_home` TOGETHER. They are two records of the
     * same fact. If only one moved, the queries that join the column and
     * {@see linkedSpaceIds()} would answer differently for ever.
     *
     * @param int[] $descendants Live and binned, walked before the transaction.
     * @param int $spaceId
     * @param int $actorId
     * @return void
     */
    private function carrySubtreeHome(array $descendants, int $spaceId, int $actorId): void
    {
        if ($descendants === []) {
            return;
        }

        $existing = $this->linksOn($descendants, $spaceId);

        foreach ($descendants as $descendantId) {
            // The rank is only read for a new row, so it is only computed for one.
            $rank = isset($existing[$descendantId]) ? null : $this->siblingRank($descendantId, $spaceId);
            $this->writeLink($descendantId, $spaceId, null, true, $actorId, $existing, $rank);
        }

        // access-checked: setHome() asserted the actor's edit right on the task
        // and on this board, and these are that task's own descendants.
        // Binned ones included, so a restore finds its home on this board.
        DB::table('tasks')
            ->whereIn('id', $descendants)
            ->where('space_id', '!=', $spaceId)
            ->update(['space_id' => $spaceId, 'updated_by' => $actorId, 'updated_at' => now()]);

        // access-checked: as above — the subtree's own membership rows.
        DB::table('space_links')->whereIn('task_id', $descendants)->update(['is_home' => false]);

        // access-checked: as above, one board narrower.
        DB::table('space_links')
            ->whereIn('task_id', $descendants)
            ->where('space_id', $spaceId)
            ->update(['is_home' => true]);
    }

    /**
     * Who would be left holding a task they cannot open.
     *
     * ⚠️ THE WHOLE SUBTREE'S ASSIGNEES, not only this task's — a sub-task
     * travels with its parent, so one unlink can strand several people at once.
     * A warning that named one of three, was confirmed, and then quietly took
     * the task away from the other two would be worse than none, because the
     * reader believes they have read it.
     *
     * ⚠️ COMPUTED WITH THE SAME PREDICATE THE ASSIGN PATH USES —
     * `visibleSpaceIds()` against the boards the task would have AFTER the
     * removal — so the two can never disagree about who can see what.
     *
     * @param Task $task
     * @param int[] $moving The task and its descendants.
     * @param int[] $remaining The boards it would still be on.
     * @param int $spaceId The board being removed, for the exception.
     * @return void
     * @throws AssigneeWouldLoseAccess
     */
    private function assertNobodyIsStranded(Task $task, array $moving, array $remaining, int $spaceId): void
    {
        // access-checked: the actor's edit right on this task's home was
        // asserted by the caller, and these are that task's own descendants.
        $assigneeIds = DB::table('tasks')
            ->whereIn('id', $moving)
            ->whereNull('deleted_at')
            ->whereNotNull('assigned_to')
            ->distinct()
            ->pluck('assigned_to')
            ->map('intval')
            ->all();

        $stranded = [];

        foreach ($assigneeIds as $assigneeId) {
            if (array_intersect($remaining, $this->access->visibleSpaceIds($assigneeId)) !== []) {
                continue;
            }

            $stranded[] = $assigneeId;
        }

        if ($stranded === []) {
            return;
        }

        // ⚠️ ONE QUERY, NOT TWO. This used to ask `admins` for the handles and
        // then ask it again for the full names — the contract's `name` already
        // applies the product's rule (full name first, login handle second) so a
        // warning does not call somebody by a different name from the assignee
        // chip beside it.
        $people = app(HostDirectory::class)->users($stranded);

        throw new AssigneeWouldLoseAccess(
            array_map(fn (int $id) => [
                'id' => $id,
                // ⚠️ A FALLBACK RATHER THAN A SKIP. An admin row that has gone
                // is still an `assigned_to` this warning has to account for, and
                // dropping them would make the warning say nobody is at risk.
                // `event_someone` is the product's existing word for a person it
                // can no longer name — one word for one idea. An id the
                // directory cannot resolve is simply absent from its answer,
                // which is what makes the `??` below the same test as before.
                'name' => ($people[$id]['name'] ?? '') ?: __('app.event_someone'),
            ], $stranded),
            (int) $task->id,
            $spaceId
        );
    }

    /**
     * Insert a membership, or promote one that is already there.
     *
     * @param int $taskId
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int $position
     * @param bool $listed
     * @param int $actorId
     * @param array<int, object> $existing Rows already on that board, by task id.
     * @return void
     */
    private function writeLink(
        int $taskId,
        int $spaceId,
        ?int $sectionId,
        bool $listed,
        int $actorId,
        array $existing,
        ?string $rank = null
    ): void {
        $row = $existing[$taskId] ?? null;

        if ($row !== null) {
            // ⚠️ LISTING ONLY EVER GOES UP HERE. Linking is an additive act;
            // taking a sub-task off a board its parent is on is what unlink is
            // for, and doing it as a side effect of somebody re-adding the
            // parent would be a removal nobody asked for.
            if ($listed && !$row->is_listed) {
                // access-checked: this task's own row, on a board link()
                // asserted the actor's edit right for.
                DB::table('space_links')
                    ->where('id', (int) $row->id)
                    ->update(['is_listed' => true]);
            }

            return;
        }

        // access-checked: link() asserted the actor's edit right on both the
        // task and the board before opening the transaction this runs in.
        //
        // ⚠️ THE RANK GOES IN THE SAME INSERT AS THE POSITION. Writing it
        // afterwards would leave a window in which the row exists with a NULL
        // rank, and a NULL rank sorts FIRST — so a concurrent read would draw
        // the task at the head of a board it has just been added to the end of.
        $row = [
            'task_id' => $taskId,
            'space_id' => $spaceId,
            'section_id' => $sectionId,
            'is_home' => false,
            'is_listed' => $listed,
            'linked_at' => now(),
            'linked_by' => $actorId,
        ];

        // The column is absent on an instance that has not migrated yet, and on
        // the ~79 fixtures that build this table from a hand-written migration
        // list. Naming it there is a "no such column", not a degraded ordering.
        if (RankOrder::of()->has('space_links')) {
            $row['rank'] = $rank;
        }

        // access-checked: link() asserted the actor's edit right on both the
        // task and the board before opening the transaction this runs in. The
        // waiver is repeated here rather than only above the array, because
        // TaskQueryScopeTest waives the statement IMMEDIATELY after an
        // `access-checked:` block and building the row first puts a line
        // between the two — which is the point of that rule, not a limitation
        // of it: the exception has to sit where the query is.
        DB::table('space_links')->insert($row);
    }

    /**
     * The rows some tasks already have on one board, keyed by task id.
     *
     * @param int[] $taskIds
     * @param int $spaceId
     * @return array<int, object>
     */
    private function linksOn(array $taskIds, int $spaceId): array
    {
        // access-checked: the caller asserted its edit right on $spaceId, and
        // these are one task's own subtree.
        $rows = DB::table('space_links')
            ->whereIn('task_id', $taskIds)
            ->where('space_id', $spaceId)
            ->get();

        $byTask = [];

        foreach ($rows as $row) {
            $byTask[(int) $row->task_id] = $row;
        }

        return $byTask;
    }

    /**
     * @param int $taskId
     * @param int $spaceId
     * @return object|null
     */
    private function linkRow(int $taskId, int $spaceId): ?object
    {
        // access-checked: one membership row, for a task and a board the caller
        // has already asserted its right on.
        return DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->first();
    }

    /**
     * Where a new card goes: the end of the group it is joining.
     *
     * ⚠️ `lockForUpdate()`, AND IT ONLY MEANS ANYTHING INSIDE A TRANSACTION —
     * which {@see link()} opens. `idx_task_space_links_board` is
     * (space_id, is_listed, section_id, position), so the gap lock this takes
     * is scoped to the group being appended to rather than the table. On SQLite
     * it compiles to nothing, which is why the unit suite cannot show it
     * working, and why {@see link()}'s closure re-derives the number rather
     * than being handed one computed outside the retry.
     *
     * ⚠️ THE PARENT NARROWS IT. A sub-task is ordered among its parent's
     * children rather than among a section's cards, and it carries no section —
     * so asking for "the unsectioned bucket" counted the board's top-level
     * cards too and handed back a number from a group the row is never drawn
     * in. Same gap, same fix, as TaskService::nextPosition().
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId Null for a top-level task.
     * @return int
     */
    /**
     * The rank a row appended to that same group takes.
     *
     * ⚠️ THIS EXISTS BECAUSE ITS ABSENCE WAS A LIVE BUG. Until it was added,
     * {@see writeLink()} wrote a `position` and no rank — and since reads order
     * by `rank, position` with NULL sorting FIRST, a task put on a second board
     * drew at the TOP of it however late its position said it belonged. Every
     * insert into `task_space_links` has to carry both columns or the two
     * orderings disagree, and the one nobody wrote wins.
     *
     * ⚠️ THE GROUP IS nextPosition()'s GROUP, ARGUMENT FOR ARGUMENT. The two
     * are called together from one place with one set of values; if they ever
     * disagree about which rows are siblings, the rank says one thing and the
     * number says another and only the rank is read.
     *
     * ⚠️ READ BY `ORDER BY … DESC`, NEVER `max()`. PHP compares numeric strings
     * numerically, so `max(['11', '9'])` is `'11'` where the column's greatest
     * is `'9'` — see {@see Rank}'s header. The database's own comparison is the
     * only one that agrees with the index.
     *
     * ⚠️ A REFUSED RANK IS A NULL, NOT A 500. `Rank::between()` refuses rather
     * than truncate when it cannot fit one, and failing to put a task on a
     * board over that is a far worse trade than a row that sorts to the head
     * until the group's next drag re-ranks it — which is the same answer
     * TaskService::rankAtEndOfGroup() gives.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId Null for a top-level task.
     * @return string|null Null when the column is not there yet, or refused.
     */
    /**
     * The rank a sub-task takes on a board it is being carried onto.
     *
     * ⚠️ IT WAS CALLED AND NEVER WRITTEN — a `Call to undefined method` in the
     * one path that carries a subtree onto a second board, and a fatal rather
     * than a wrong answer, which is why nothing about it was subtle.
     *
     * ⚠️ THE ORDER IS CARRIED, NOT RECOMPUTED, which is what the call site
     * promises: a sub-task has no place of its own in a column — it is drawn
     * under its parent in every view — so its rank is its order among its
     * siblings, and that order is the same on every board its parent is on.
     * Appending each descendant to the arriving board instead would reorder a
     * subtree by the order this loop happened to visit it in.
     *
     * ⚠️ AND `rank` IS NOT NULL, so this may not answer null while the column
     * is there. A descendant with no row anywhere to carry — nothing reaches
     * this with one today — falls back to an append among its own siblings.
     *
     * @param int $descendantId
     * @param int $spaceId The board being linked to.
     * @return string|null Null only on an instance whose column is absent, where
     *         writeLink() omits the column entirely.
     */
    private function siblingRank(int $descendantId, int $spaceId): ?string
    {
        if (!RankOrder::of()->has('space_links')) {
            return null;
        }

        // access-checked: link() asserted the actor's edit right on the task and
        // the board; this reads one rank off a row of the subtree being carried.
        // ⚠️ THE HOME ROW FIRST. Every board holds the same sibling order, so
        // any row would do — but "the one it lives on" is the one to copy when
        // an older link has been left behind by a move.
        $carried = DB::table('space_links')
            ->where('task_id', $descendantId)
            ->orderByDesc('is_home')
            ->value('rank');

        if ($carried !== null) {
            return (string) $carried;
        }

        // access-checked: the same waiver; this reads one task's parent id.
        $parentId = DB::table('tasks')->where('id', $descendantId)->value('parent_task_id');

        return $this->nextRank($spaceId, null, $parentId === null ? null : (int) $parentId);
    }

    private function nextRank(int $spaceId, ?int $sectionId, ?int $parentId = null): ?string
    {
        if (!RankOrder::of()->has('space_links')) {
            return null;
        }

        // access-checked: the caller asserted its edit right on $spaceId, and
        // this reads no task content — only the highest rank on it.
        $last = DB::table('space_links')
            ->join('tasks', 'tasks.id', '=', 'space_links.task_id')
            ->where('space_links.space_id', $spaceId)
            ->where('space_links.is_listed', true)
            ->whereNull('tasks.deleted_at')
            ->whereNotNull('space_links.rank')
            ->when(
                $parentId === null,
                fn ($query) => $query->whereNull('tasks.parent_task_id')
                    ->when(
                        $sectionId === null,
                        fn ($inner) => $inner->whereNull('space_links.section_id'),
                        fn ($inner) => $inner->where('space_links.section_id', $sectionId)
                    ),
                fn ($query) => $query->where('tasks.parent_task_id', $parentId)
            )
            ->orderByDesc('space_links.rank')
            ->value('space_links.rank');

        try {
            return Rank::between($last === null ? null : (string) $last, null);
        } catch (Throwable $e) {
            return null;
        }
    }



    /**
     * A section id that belongs to the board being written, or null.
     *
     * @param int|null $sectionId
     * @param int $spaceId
     * @return int|null
     */
    private function sectionInSpace(?int $sectionId, int $spaceId): ?int
    {
        if ($sectionId === null) {
            return null;
        }

        // access-checked: the caller asserted its edit right on $spaceId, and
        // this reads only whether a section id is one of that board's own.
        $exists = DB::table('sections')
            ->where('id', $sectionId)
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->exists();

        return $exists ? $sectionId : null;
    }

    /**
     * The actor's right over the TASK, across every board it is already on.
     *
     * ⚠️ THE UNION, like every other write about a task. Somebody who may edit
     * a task on one of its boards may add it to another — and the second half
     * of that sentence, {@see assertCanEdit()} on the target, is what stops it
     * being a way to publish work into a board they have no role on.
     *
     * @param \App\Models\Task $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEditTask(\App\Models\Task $task, int $actorId): void
    {
        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible((int) $task->space_id, $actorId);
        }

        if (!$this->access->canEditTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $task->space_id, $actorId, SpaceMember::ROLE_EDITOR);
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
}
