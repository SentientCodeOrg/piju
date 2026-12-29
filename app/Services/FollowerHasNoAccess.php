<?php

namespace App\Services;

use Exception;

/**
 * Thrown when somebody is added to a task's people who cannot read that task.
 *
 * Following is not access, and adding a follower does not grant any: a
 * private board is private because of what is in it, and a mis-click in an
 * autocomplete must not hand somebody a task, its description, its comments
 * and its whole timeline. The same rule {@see AssigneeHasNoAccess} states for
 * assignment, and a separate class because it is a separate act — the message
 * a reader is shown says which one they were trying to do.
 *
 * Carries the admin id so the caller can offer "add them to a board this task
 * is on" instead, which is one deliberate extra click and no accidental
 * disclosure.
 *
 * @package App\Services
 */
class FollowerHasNoAccess extends Exception
{
    /**
     * @param int $adminId The admin who cannot see the task.
     * @param int $spaceId The task's home board, for the message the UI builds.
     */
    public function __construct(
        public readonly int $adminId,
        public readonly int $spaceId
    ) {
        parent::__construct('That admin cannot see this task, so they cannot be added to it.');
    }
}
