<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * Whether this person runs the workspace, or merely works in it.
 *
 * `tenant_users.role` has held `admin | member` since the tenancy tables were
 * created and, until this class, NOTHING READ IT — there was no middleware, no
 * helper and no navigation gate, so the column was a comment. Settings, billing
 * and creating teams are the admin's, and none of them was gated on the one
 * fact the schema already recorded.
 *
 * ⚠️ NOT `is_superadmin`, AND THE DISTINCTION IS LOAD-BEARING. Platform staff
 * operate the product across every workspace; an admin here runs exactly one
 * and is a FREE SEAT until they join a team — see
 * {@see \App\Http\Middleware\EnsureSuperadmin}, whose docblock states the other
 * half of the same rule. Conflating them would make free admin accounts worth
 * farming.
 *
 * ⚠️ IT CONFERS NO SPACE ACCESS. The tenant role grants settings and billing
 * and nothing on a board — that is the whole reason an admin in no team can be
 * free. Space access comes from a team grant or direct membership, decided by
 * {@see \App\Services\TaskAccessService}, which never asks this class anything.
 *
 * ⚠️ THE ANSWER FOLLOWS THE ACTIVE WORKSPACE, because the role does. The
 * same person is an admin in one workspace and a member in the next, and
 * `TenantContext::actIn()` moves the active one PER ROW mid-request — so this
 * is keyed by tenant, the rule {@see \App\Services\TaskAccessService}'s grant
 * cache already follows for the same reason.
 *
 * ⚠️ THE TENANT IS NAMED IN THE QUERY, never left to the policy — the rule
 * {@see Membership} and {@see Workspaces} both state. The SELECT policy on
 * `tenant_users` would answer this correctly today, and that is exactly the
 * reliance this repository has been bitten by.
 */
final class TenantRole
{
    public const ADMIN = 'admin';

    public const MEMBER = 'member';

    /**
     * Answers already read, keyed "tenant:user".
     *
     * ⚠️ DROPPED ON EVERY apply() AND clear(), which `SetTenantContext` calls
     * unconditionally on every request — the rule {@see TenantContext::$written}
     * states for itself. A reused PHP-FPM worker must not carry one person's
     * role into the next person's request, and the test suite truncates between
     * tests while reusing the same ids, which is the same staleness with a
     * faster reproduction.
     *
     * @var array<string, bool>
     */
    private static array $cache = [];

    /**
     * Does the signed-in person run the workspace they are acting in?
     *
     * This is the question a gate and a navigation filter both ask, so both ask
     * it here rather than each reading the column their own way.
     *
     * @return bool False for a guest, and for somebody with no active workspace.
     */
    public static function isAdmin(): bool
    {
        return self::isAdminOf(TenantContext::active(), (int) (Auth::id() ?? 0));
    }

    /**
     * Does the signed-in person run the workspace the request ARRIVED in?
     *
     * ⚠️ THE QUESTION A LINK TO A `tenant.admin` ROUTE MUST ASK. The middleware
     * answers about the active workspace as SetTenantContext applied it; a
     * view is drawn after the controller has moved the connection to the row
     * on screen ({@see TenantContext::actIn()}), so {@see isAdmin()} asked
     * there answers about a board's workspace while the link it gates lands
     * in the session's. Presentation gates ask this; writes that follow a row
     * keep asking {@see isAdmin()}.
     *
     * @return bool False for a guest, and for somebody with no active workspace.
     */
    public static function isAdminOfSession(): bool
    {
        return self::isAdminOf(TenantContext::applied(), (int) (Auth::id() ?? 0));
    }

    /**
     * Does this person run this workspace?
     *
     * @param int $tenantId The workspace being asked about.
     * @param int $userId
     * @return bool False for an unknown user, a member, and one in another workspace.
     */
    public static function isAdminOf(int $tenantId, int $userId): bool
    {
        if ($tenantId === 0 || $userId === 0) {
            return false;
        }

        $key = $tenantId . ':' . $userId;

        return self::$cache[$key] ??= DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('role', self::ADMIN)
            ->exists();
    }

    /**
     * Every workspace this person RUNS, out of the ones they belong to.
     *
     * One query for the whole membership list, because the caller that needs
     * this — the profile page, which decides per workspace whether to draw
     * the Invite control — needs the answer for all of them at once, and
     * asking {@see isAdminOf()} in a loop is one round trip per row.
     *
     * ⚠️ IT SEEDS THE PAIR MEMO, AND THAT IS THE POINT RATHER THAN AN
     * OPTIMISATION. The affordance and the gate behind it used to be two
     * queries in two classes that happened to agree; after this they are one
     * read, so a later {@see isAdminOf()} for any of these workspaces
     * answers from what this method saw. Two readers of one column cannot
     * disagree if there is only ever one read.
     *
     * ⚠️ THE ID SET IS NAMED, never left to the policy. The SELECT policy on
     * `tenant_users` would filter this correctly today — the docblock on
     * ProfileController::workspaces() says so about its own query, three
     * lines above the query that did leave it to the policy — and that is
     * exactly the reliance this repository has been bitten by.
     *
     * @param int|null $userId Defaults to whoever is signed in.
     * @return array<int, int> Tenant ids, in membership order.
     */
    public static function adminTenantIds(?int $userId = null): array
    {
        $userId = $userId ?? (int) (Auth::id() ?? 0);
        $ids = TenantContext::current()['ids'];

        if ($userId === 0 || $ids === []) {
            return [];
        }

        // ⚠️ CAST BOTH SIDES. Postgres hands `bigint` back as a string through
        // PDO, so a `pluck('role', 'tenant_id')` keyed on it misses every
        // integer lookup and reports the whole list as members.
        $roles = [];

        foreach (
            DB::table('tenant_users')
                ->where('user_id', $userId)
                ->whereIn('tenant_id', $ids)
                ->get(['tenant_id', 'role'])
            as $row
        ) {
            $roles[(int) $row->tenant_id] = (string) $row->role;
        }

        $admin = [];

        foreach ($ids as $tenantId) {
            $isAdmin = ($roles[$tenantId] ?? '') === self::ADMIN;

            self::$cache[$tenantId . ':' . $userId] = $isAdmin;

            if ($isAdmin) {
                $admin[] = $tenantId;
            }
        }

        return $admin;
    }

    /** Drop every memoised answer. Called by {@see TenantContext} on apply() and clear(). */
    public static function forget(): void
    {
        self::$cache = [];
    }
}
