<?php

namespace App\Listeners;

use App\Events\UserPurged;
use App\Services\TaskPurgeService;

/**
 * The product's answer when a host deletes somebody.
 *
 * ⚠️ THIS CLASS IS WHY UNIT 9 CAN DROP FORTY-FOUR FOREIGN KEYS. Until it
 * existed, `admins` deleting a row was what removed a person's preferences,
 * emptied their memberships and nulled their name off every task they touched —
 * all of it in the database, none of it in code. A package cannot ship those
 * constraints, because a standalone host has no `admins` table for them to
 * point at, so the behaviour has to live somewhere that travels. It lives here.
 *
 * ⚠️ IT LOOKS REDUNDANT UNTIL THOSE CONSTRAINTS ARE DROPPED, AND IT IS NOT.
 * While the foreign keys are still on the tables — which is the state of every
 * instance until unit 10 of the plan is deployed — the database does this work
 * too, and everything here is belt and braces. That is deliberate: the code
 * lands first, runs alongside the constraints, and only becomes the sole rule
 * when they go. **Do not delete it as dead weight in the meantime.**
 *
 * @package App\Listeners
 */
class ClearTasksForDeletedUser
{
    /**
     * @param TaskPurgeService $purge
     */
    public function __construct(private readonly TaskPurgeService $purge)
    {
    }

    /**
     * Clear the person out, once the host has decided.
     *
     * @param UserPurged $event
     * @return void
     */
    public function purge(UserPurged $event): void
    {
        $this->purge->purgeUser($event->userId);
    }
}
