<?php

namespace App\Services;

use Exception;

/**
 * Thrown when a task is assigned to an admin who cannot see its space.
 *
 * Assignment deliberately does NOT grant access. Asana auto-adds the assignee;
 * here that would be wrong — a private space is private because of what is in
 * it, and one mis-click in an autocomplete would hand somebody the whole space
 * including every other task and every comment.
 *
 * Carries the assignee id so the caller can offer "add them to the space"
 * instead, which is one deliberate extra click and no accidental disclosure.
 *
 * @package App\Services
 */
class AssigneeHasNoAccess extends Exception
{
    /**
     * @param int $assigneeId The admin who cannot see the space.
     * @param int $spaceId
     */
    public function __construct(
        public readonly int $assigneeId,
        public readonly int $spaceId
    ) {
        parent::__construct('That admin cannot see this space, so they cannot be assigned to it.');
    }
}
