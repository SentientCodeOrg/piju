<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;

/**
 * Whether a person belongs to a given workspace.
 *
 * ⚠️ THE QUESTION EVERY "ADD" HAS TO ASK, AND NONE OF THEM DID. Reads span
 * every workspace the actor is in — that is the product — so `exists:users,id`
 * is satisfied by anybody at all, and an id lifted out of a picker is satisfied
 * by the OTHER workspace's roster. Granting one of those a role carries a row
 * across the boundary row-level security exists to hold, and nothing refuses it:
 * the write itself is in the right tenant. Only the thing it points at is not.
 *
 * ⚠️ AND THE FAILURE IS SILENT ON BOTH SIDES. The person added sees a board
 * they were never meant to; the workspace that owns it sees a name on the
 * roster and no reason to doubt it, because every screen resolves that name
 * through {@see \App\Support\Directory}, which answers for ids it is given
 * without asking where they came from.
 *
 * ⚠️ THE TENANT IS NAMED IN THE QUERY, never left to the policy, for the reason
 * {@see Workspaces} gives: the SELECT policy would answer this correctly
 * today, and that is exactly the reliance this repository has been bitten by.
 * A read that must be about one known workspace says which.
 */
final class Membership
{
    /**
     * Is this person in this workspace?
     *
     * @param int $tenantId The workspace the row being written belongs to.
     * @param int $userId
     * @return bool False for an unknown user, and for one in another workspace.
     */
    public static function has(int $tenantId, int $userId): bool
    {
        if ($tenantId === 0 || $userId === 0) {
            return false;
        }

        return DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->exists();
    }

    /**
     * Is this person an ADMIN of this workspace?
     *
     * ⚠️ THE TENANT ROLE, WHICH IS NOT A ROLE ON ANY BOARD. AGENTS.md states
     * the division: a tenant admin holds settings and billing and no space
     * access at all, while what somebody may do to WORK is decided per board by
     * TaskAccessService. This answers the first question and never the second.
     *
     * ⚠️ IT EXISTS BECAUSE THE GATE ON THE WORKSPACE'S OWN SETTINGS WENT
     * MISSING. Those screens were gated by `module:module_tasks,edit` — the
     * host's module permission, which this product does not have — and when
     * that middleware went, nothing replaced it: any member could change the
     * workspace's reminder defaults and its AI spend cap. `canEditApp()`
     * survived in both controllers, but it only decides whether to DRAW the
     * controls, and it answers true for every member here.
     *
     * @param int $tenantId
     * @param int $userId
     * @return bool False for a member, for an unknown user, and for somebody in
     *         another workspace.
     */
    public static function isAdmin(int $tenantId, int $userId): bool
    {
        if ($tenantId === 0 || $userId === 0) {
            return false;
        }

        return DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('role', self::ROLE_ADMIN)
            ->exists();
    }

    /** The workspace role that holds settings and billing. */
    public const ROLE_ADMIN = 'admin';
}
