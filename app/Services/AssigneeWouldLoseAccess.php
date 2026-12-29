<?php

namespace App\Services;

use Exception;

/**
 * Raised when taking a task off a board would leave its assignee unable to see
 * it at all.
 *
 * ⚠️ A WARNING, NOT A REFUSAL — which is the whole difference between this and
 * {@see AssigneeHasNoAccess}, and the reason there are two classes rather than
 * one with a flag.
 *
 * `AssigneeHasNoAccess` is thrown on **assign** and on **moveToSpace**, where
 * the product's rule is that assignment does not reach across a boundary and
 * there is no honest way to continue. This one is thrown on **unlink**, where
 * the person doing it may well know exactly what they are doing — the assignee
 * is leaving, the work is moving — and refusing would leave them with no way to
 * finish the act except by unassigning somebody first, which is an edit made
 * for the machine's benefit.
 *
 * So the controller answers 409 with the assignee named, the reader is told
 * what is about to happen, and the retry carries `confirm`.
 *
 * ⚠️ IT MATTERS BECAUSE NOTHING ELSE WOULD SAY SO. A task its assignee cannot
 * see does not merely disappear from their board: it leaves My Tasks, the
 * deadline bell stops naming it and the daily digest — which collects per admin
 * through `visibleSpaceIds()` — silently stops carrying it. There is no screen
 * anywhere that would show them the work they still nominally own.
 *
 * ⚠️ IT CARRIES EVERY PERSON AT RISK, NOT THE FIRST ONE FOUND. A sub-task
 * travels with its parent, so one unlink can strand several people at once —
 * and a warning that names one of three, is confirmed, and then silently takes
 * the task away from the other two is worse than no warning, because the reader
 * believes they have read it.
 *
 * @package App\Services
 */
class AssigneeWouldLoseAccess extends Exception
{
    /**
     * @param array<int, array{id: int, name: string}> $assignees Everybody who
     *        would be left holding a task they cannot open — this task's
     *        assignee and every sub-task's, since the subtree travels with it.
     * @param int $taskId
     * @param int $spaceId The membership being removed.
     */
    public function __construct(
        public readonly array $assignees,
        public readonly int $taskId,
        public readonly int $spaceId
    ) {
        parent::__construct(__('app.assignee_would_lose_access', [
            'names' => implode(', ', array_column($assignees, 'name')),
        ]));
    }

    /**
     * Just the ids, which is what a caller comparing sets wants.
     *
     * @return array<int, int>
     */
    public function assigneeIds(): array
    {
        return array_map('intval', array_column($this->assignees, 'id'));
    }
}
