<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;

/**
 * What one workspace is actually using of what its plan allows.
 *
 * Two numbers, read the same way twice: by the screen that shows an admin where
 * they stand, and by the two writes that refuse to take them past it. One class
 * so the screen cannot say "4 of 5" over an endpoint that counts differently.
 *
 * ⚠️ THE TENANT IS NAMED IN EVERY QUERY, never left to the policy — the rule
 * {@see Workspaces} gives at length. These reads spa workspaces by
 * design: an admin of two sees both on one page, and the SELECT policy
 * (`tenant_id = ANY (app.tenant_ids)`) would happily answer for both at once.
 * A count that must be about ONE known workspace says which.
 */
final class PlanUsage
{
    /**
     * Teams in this workspace, archived ones included.
     *
     * ⚠️ ARCHIVED TEAMS COUNT. Archiving takes a team out of the pickers and
     * keeps every space grant it carries — {@see \App\Services\TaskTeamService::archive()}
     * says so — so a team that still opens boards is a team the plan is paying
     * for. Excluding them would make "archive, create another" a free way past
     * the limit that also doubles the access it was meant to cap.
     *
     * @param int $tenantId
     * @return int
     */
    public static function teams(int $tenantId): int
    {
        if ($tenantId === 0) {
            return 0;
        }

        return (int) DB::table('teams')->where('tenant_id', $tenantId)->count();
    }

    /**
     * Seats in this workspace: distinct people on at least one of its teams.
     *
     * ⚠️ COUNTED OFF `team_members`, NOT `tenant_users`. The two answer different
     * questions and AGENTS.md is explicit about which one is billed: a tenant
     * admin in no team is free, because the tenant role grants settings and
     * billing and no space access at all. Counting memberships instead would
     * charge for the person who set the workspace up and never opened a board.
     *
     * ⚠️ AND DISTINCT, because one person on four teams is one seat. The same
     * user_id appears once per team they are on; `team_members` has a unique key
     * on (team_id, user_id) and none across teams.
     *
     * @param int $tenantId
     * @return int
     */
    public static function seats(int $tenantId): int
    {
        if ($tenantId === 0) {
            return 0;
        }

        return (int) DB::table('team_members')
            ->where('tenant_id', $tenantId)
            ->distinct()
            ->count('user_id');
    }

    /**
     * Teams per workspace, for a page that shows several at once.
     *
     * ⚠️ ONE QUERY, NOT ONE PER ROW. {@see teams()} answers about a single
     * workspace, which is right where a limit is being checked and wrong for
     * a table: the Collaboration page lists every workspace the reader is in
     * and each row carries its own usage, so asking per row is one round trip
     * per company somebody belongs to.
     *
     * ⚠️ AND EVERY ID IS RETURNED, INCLUDING THE ONES WITH NOTHING. `GROUP BY`
     * has no row for a workspace with no teams, and a lookup that fell
     * through to null would draw a blank where "0" belongs.
     *
     * @param array<int, int> $tenantIds
     * @return array<int, int> tenant id => count, one entry per id given.
     */
    public static function teamsForEach(array $tenantIds): array
    {
        return self::countBy('teams', 'id', $tenantIds, false);
    }

    /**
     * Seats per workspace, counted the way {@see seats()} counts one.
     *
     * @param array<int, int> $tenantIds
     * @return array<int, int> tenant id => count, one entry per id given.
     */
    public static function seatsForEach(array $tenantIds): array
    {
        return self::countBy('team_members', 'user_id', $tenantIds, true);
    }

    /**
     * @param string $table
     * @param string $column
     * @param array<int, int> $tenantIds
     * @param bool $distinct
     * @return array<int, int>
     */
    private static function countBy(string $table, string $column, array $tenantIds, bool $distinct): array
    {
        $tenantIds = array_values(array_unique(array_map('intval', $tenantIds)));
        $counts = array_fill_keys($tenantIds, 0);

        if ($tenantIds === []) {
            return $counts;
        }

        $expression = $distinct
            ? "count(distinct {$column}) as n"
            : "count(*) as n";

        // ⚠️ THE IDS ARE NAMED, never left to the policy — the rule
        // {@see Workspaces} states at length. The SELECT policy would answer
        // for the reader's whole membership list, which is very nearly this set
        // and not reliably it.
        $rows = DB::table($table)
            ->whereIn('tenant_id', $tenantIds)
            ->groupBy('tenant_id')
            ->selectRaw('tenant_id, ' . $expression)
            ->get();

        foreach ($rows as $row) {
            $counts[(int) $row->tenant_id] = (int) $row->n;
        }

        return $counts;
    }

    /**
     * Whether this person already holds a seat here.
     *
     * The question the seat check has to ask before refusing: adding somebody
     * who is already on another of the workspace's teams costs nothing, so
     * a workspace at its limit can still shuffle its own people between
     * teams. Refusing that would be a limit on rosters rather than on seats.
     *
     * @param int $tenantId
     * @param int $userId
     * @return bool
     */
    public static function holdsSeat(int $tenantId, int $userId): bool
    {
        if ($tenantId === 0 || $userId === 0) {
            return false;
        }

        return DB::table('team_members')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->exists();
    }
}
