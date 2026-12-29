<?php

namespace App\Events;

/**
 * A host is deleting somebody, and every module must clear up after them.
 *
 * ⚠️ THIS IS THE OTHER FORTY-THREE FOREIGN KEYS, MOVED INTO PHP. Nineteen of
 * them are `ON DELETE CASCADE` — a person's preferences, memberships, pins,
 * notifications, reactions — and twenty-four are `ON DELETE SET NULL`, the
 * audit columns that must survive the account they name: who created a board,
 * who completed a task, who wrote a comment. Unit 9 drops all of them, and this
 * event is what keeps the two behaviours once the database has stopped
 * providing them.
 *
 * ⚠️ FIRED INSIDE THE HOST'S OWN TRANSACTION, and before the row goes. The
 * listener works by id, so it would function either side of the delete — but
 * inside the transaction is what makes a failure half-way leave nothing behind.
 *
 * ⚠️ IT IS NOT A VETO. By the time this is dispatched the host has decided.
 *
 * @package App\Events
 */
class UserPurged
{
    /**
     * @param int $userId Who is being deleted.
     */
    public function __construct(public readonly int $userId)
    {
    }
}
