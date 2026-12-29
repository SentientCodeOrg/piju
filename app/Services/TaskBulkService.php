<?php

namespace App\Services;

use App\Models\Task;
use App\Services\TaskService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * One act, applied to many tasks.
 *
 * ⚠️ IT OWNS NO WRITE OF ITS OWN. Every action here is one of TaskService's,
 * called once per task — which is what keeps the rules in one place: a done
 * section still completes what is moved into it, an assignee still has to be
 * able to see the space, a delete still takes the whole subtree, and every one
 * of them still records its event and sends its notification. A bulk path with
 * its own UPDATE would be a second opinion about all of that, and the second
 * opinion is the one nobody remembers to change.
 *
 * ⚠️ PARTIAL SUCCESS IS THE DESIGN, not a compromise. A selection spans boards
 * the reader may hold different roles on — My tasks lists work from every board
 * theirs sits on — so all-or-nothing would mean one row out of reach refuses
 * the whole act. Each task is tried, refusals are counted, and the first reason
 * travels back so the UI can say what happened rather than only how much.
 *
 * ⚠️ AND NO TRANSACTION AROUND THE LOOP, for the same reason. Rolling twenty
 * completions back because the twenty-first was on a board somebody had just
 * left is not what the reader asked for, and the completions are each atomic on
 * their own.
 *
 * @package App\Services
 */
class TaskBulkService
{
    /** Close them. Already-closed tasks are left alone and still counted. */
    public const COMPLETE = 'complete';

    /** Open them again. */
    public const REOPEN = 'reopen';

    /** Set one priority on all of them. */
    public const PRIORITY = 'priority';

    /** Give them all to one person, or to nobody. */
    public const ASSIGN = 'assign';

    /** Move them to one section, appended in the order they were selected. */
    public const SECTION = 'section';

    /** To the bin, subtrees and all. */
    public const DELETE = 'delete';

    /** Give them all one deadline, or none. */
    public const DUE = 'due';

    /**
     * Everything this endpoint will do.
     *
     * ⚠️ The list a request is validated against, so an action that is not
     * here cannot reach {@see one()} — the `default` there is a backstop, not
     * the gate.
     */
    public const ACTIONS = [
        self::COMPLETE,
        self::REOPEN,
        self::PRIORITY,
        self::ASSIGN,
        self::SECTION,
        self::DELETE,
        self::DUE,
    ];

    /**
     * How many tasks one call will act on.
     *
     * A selection comes from one screen's rows and a board is rendered whole,
     * so this is above anything a reader can select by hand — it is here so a
     * crafted payload cannot turn one request into ten thousand writes and a
     * timeout that leaves half of them applied.
     */
    public const MAX = 200;

    /**
     * @param TaskService $tasks
     */
    public function __construct(private readonly TaskService $tasks)
    {
    }

    /**
     * Apply one action to many tasks.
     *
     * @param array<int, mixed> $taskIds
     * @param string $action One of self::ACTIONS.
     * @param array<string, mixed> $arguments priority, assigned_to, section_id, due_date
     *        — whichever the action needs.
     * @param int $actorId
     * @return array{done: int, skipped: int, refused: int, reason: ?string}
     * @throws TaskRuleViolation When the action or the batch itself is refused.
     */
    public function apply(array $taskIds, string $action, array $arguments, int $actorId): array
    {
        if (!in_array($action, self::ACTIONS, true)) {
            throw TaskRuleViolation::unknownBulkAction();
        }

        // ⚠️ DE-DUPLICATED, AND IN THE ORDER THEY ARRIVED. A move appends in
        // this order, so it is the order the reader sees afterwards — and the
        // same id twice would complete a task, then count it again.
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if (count($ids) > self::MAX) {
            throw TaskRuleViolation::tooManyAtOnce(self::MAX);
        }

        // ⚠️ ONE QUERY, THROUGH THE VISIBILITY SCOPE, and an id that does not
        // come back is SKIPPED rather than fatal. A row deleted in another tab
        // is on the reader's screen until they reload, and failing the whole
        // act because of one is worse than saying nineteen of twenty went
        // through. Nothing leaks either way: "skipped" is the same answer for
        // an id that never existed and for one on a board they cannot see.
        $tasks = Task::visibleTo($actorId)->whereIn('id', $ids)->get()->keyBy('id');

        $done = 0;
        $skipped = 0;
        $refused = 0;
        $reason = null;

        // ⚠️ WHAT A DELETE ALREADY TOOK, reported by the delete itself. A
        // delete takes the whole subtree, so selecting a parent AND one of its
        // children is one delete and one no-op — counted as done, because from
        // the reader's side that child is gone, and reporting it as skipped
        // would say something false.
        $wentWithAnAncestor = [];

        // The tail of each group a move appends to, counted once and then
        // followed locally: a query per task would be two hundred round trips
        // to answer a question that only changes by one each time.
        $tails = [];

        foreach ($ids as $id) {
            $task = $tasks->get($id);

            if ($task === null) {
                $skipped++;

                continue;
            }

            if (isset($wentWithAnAncestor[$id])) {
                $done++;

                continue;
            }

            // ⚠️ THE WORKSPACE FOLLOWS THIS TASK, NOT THE SESSION, and it
            // is set per task rather than once for the batch because a
            // selection made from My Tasks can spa workspaces. Every write
            // `one()` performs — the row itself and the activity and bell rows
            // that go with it — takes its `tenant_id` from the column default,
            // which is the active tenant; without this line a batch touching
            // another workspace's tasks fails each of them with 42501, and
            // setting it once for the batch would file the second
            // workspace's history under the first. Controllers get this
            // from ResolvesTaskAccess; this service resolves its own rows, so
            // it has to say so itself.
            TenantContext::actIn((int) $task->tenant_id);

            try {
                // ⚠️ $wentWithAnAncestor IS FILLED BY THE DELETE ITSELF, from
                // what it reports having taken. It used to be filled from a
                // walk BEFORE the call — so a delete that was then refused
                // still marked every descendant as gone, and a selected child
                // was counted `done` while it was still sitting on the board.
                // It also paid for a second walk of a subtree delete() was
                // about to walk anyway.
                $applied = $this->one($task, $action, $arguments, $actorId, $tails, $wentWithAnAncestor);
            } catch (TaskAccessDenied | TaskRuleViolation | AssigneeHasNoAccess $e) {
                $refused++;
                // The FIRST reason, not the last: they are usually all the same
                // refusal, and the reader needs one sentence rather than a
                // count of how many ways it went wrong.
                $reason ??= $e->getMessage();

                continue;
            }

            if ($applied) {
                $done++;

                continue;
            }

            $skipped++;
        }

        return ['done' => $done, 'skipped' => $skipped, 'refused' => $refused, 'reason' => $reason];
    }

    /**
     * One task, one action.
     *
     * @param Task $task
     * @param string $action
     * @param array<string, mixed> $arguments
     * @param int $actorId
     * @param array<string, int> $tails Running end-of-group positions, by
     *        space and section. Carried between calls by reference.
     * @param array<int, bool> $gone Ids a delete has already taken, filled here
     *        and read by the caller. By reference for the same reason $tails
     *        is: it is state that spans the batch, not this one task.
     * @return bool False when the action does not apply to this task at all,
     *         which is not a refusal — see the section case.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess
     */
    private function one(
        Task $task,
        string $action,
        array $arguments,
        int $actorId,
        array &$tails,
        array &$gone
    ): bool {
        switch ($action) {
            case self::COMPLETE:
                // Already closed is not an error and not a no-op worth
                // reporting: the reader asked for an end state, and it holds.
                $this->tasks->complete($task, $actorId);

                return true;

            case self::REOPEN:
                $this->tasks->reopen($task, $actorId);

                return true;

            case self::PRIORITY:
                // ⚠️ ONLY the priority. update() fills what it is given and
                // leaves the rest — a payload carrying the whole task would
                // hand every other field back to the server unchanged and
                // overwrite anything edited between the page load and the
                // click.
                $this->tasks->update($task, ['priority' => $arguments['priority'] ?? null], $actorId);

                return true;

            case self::DUE:
                // Only the date, like PRIORITY above: update() keeps the start
                // on or before it and drops a time left without a day.
                $this->tasks->update($task, ['due_date' => $arguments['due_date'] ?? null], $actorId);

                return true;

            case self::ASSIGN:
                $assigneeId = $arguments['assigned_to'] ?? null;
                $this->tasks->assign($task, $assigneeId === null ? null : (int) $assigneeId, $actorId);

                return true;

            case self::SECTION:
                // ⚠️ NOT APPLICABLE TO A SUB-TASK, and that is a skip rather
                // than a refusal. A sub-task is drawn under its parent on every
                // screen and never as a card, so moving it between sections is
                // a write with nothing to show for it — and a control whose
                // effect is invisible is worse than one that says it passed
                // this row by.
                if ($task->parent_task_id !== null) {
                    return false;
                }

                $sectionId = $arguments['section_id'] ?? null;
                $sectionId = $sectionId === null || $sectionId === '' ? null : (int) $sectionId;

                // ⚠️ SEVEN ARGUMENTS, AND IT WAS CALLED WITH EIGHT. The extra
                // one was the running tail — the index `move()` used to take
                // before an end could be named — so every argument after it was
                // shifted: `$actorId` took the slot for the tail, `$actorId`
                // itself landed on `$spaceId`, and `AT_END` fell off the end.
                // `assertCanEditTask($task, <a tail count>)` then refused every
                // row, and a bulk section move answered `done: 0` having done
                // nothing, silently, because refusing a row is a normal outcome
                // here.
                //
                // ⚠️ AND THE TAIL IS GONE WITH IT. It was kept to write the
                // `position` column beside the rank; that column has since been
                // dropped, and appending is what `AT_END` says.
                $this->tasks->move(
                    $task,
                    $sectionId,
                    $actorId,
                    null,
                    null,
                    null,
                    TaskService::AT_END
                );

                return true;

            case self::DELETE:
                // ⚠️ FROM THE DELETE'S OWN ANSWER, and only once it has
                // happened. See where $gone is declared for what asking first
                // cost.
                //
                // ⚠️ AND A SUB-TASK ON A BOARD OF ITS OWN IS NOT IN THAT ANSWER,
                // because it was not deleted — see
                // TaskService::keepIndependentDescendants(). Which is what this
                // list wants: not being marked gone, it is still eligible for
                // its own row later in the same batch, so a reader who ticked
                // both the parent and that sub-task gets both deleted, and one
                // who ticked only the parent leaves the sub-task standing.
                // Bulk asks no question about sub-tasks; it takes the subtree,
                // which is what every caller predating the choice expects.
                foreach ($this->tasks->delete($task, $actorId) as $descendantId) {
                    $gone[$descendantId] = true;
                }

                return true;
        }

        // Unreachable: apply() checks the action against self::ACTIONS first.
        return false;
    }

    /**
     * How many top-level tasks a section already holds.
     *
     * The position a move appends at. Counted rather than passed as a huge
     * number: move() writes `position` before resequence() clamps it, so a
     * sentinel would be stored — briefly, and in a signed `int` column — as the
     * value it was never meant to have.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @return int
     */
    private function tailOf(int $spaceId, ?int $sectionId): int
    {
        // access-checked: the caller's right on this task is asserted by the
        // move() that follows, and this counts rows without reading them.
        // ⚠️ THE BOARD'S OWN LIST. Where a card sits is
        // a fact about the board looking at it; counting the home column would
        // hand move() an index from a different arrangement of a different set
        // of rows.
        //
        // ⚠️ THE BOARD IS THE TASK'S HOME, which is what move() defaults to and
        // what a selection made anywhere in this product has always meant. A
        // bulk move that named the board it happened on would be a better
        // answer and is not one this endpoint carries.
        return DB::table('space_links as l')
            ->join('tasks as t', 't.id', '=', 'l.task_id')
            ->where('l.space_id', $spaceId)
            ->where('l.is_listed', true)
            ->whereNull('t.deleted_at')
            ->whereNull('t.parent_task_id')
            ->when(
                $sectionId === null,
                fn ($query) => $query->whereNull('l.section_id'),
                fn ($query) => $query->where('l.section_id', $sectionId)
            )
            ->count();
    }
}
