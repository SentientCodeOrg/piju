<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * Runs an operation once in EVERY tenant a user belongs to, and proves it did.
 *
 * ⚠️ THIS EXISTS FOR ERASURE, AND FOR A FAILURE NO OTHER GUARD HERE CAN SEE.
 *
 * {@see \App\Console\TenantAwareCommand::assertNotBlind()} catches an operation
 * running with NO tenant context: nothing is visible, nothing is deleted, and
 * it refuses to report success. That is the easy case.
 *
 * The dangerous case is a **correct** context. A purge built on plain
 * `DELETE .. WHERE user_id IN (..)` — which is what it looks like when the only
 * scope was ever "the whole database" — is silently narrowed by row-level
 * security to the ACTIVE tenant. Rows really are deleted, so the visible count
 * is non-zero and every blindness check passes. The person is erased from the
 * workspace whose admin pressed the button and left intact in every other
 * one they belong to.
 *
 * Erasure is the one operation where partial-but-plausible is worse than
 * failing outright: nobody files "my data is still in org B", because the only
 * person who would look is the one who asked to be forgotten. It is undetectable
 * by construction and it reports success.
 *
 * ⚠️ WHY IT LANDS HERE. Two decisions that are each correct alone. Dropping the
 * foreign keys made the module portable and made the purge maps the only rule.
 * But `ON DELETE CASCADE` is a database mechanism that a row policy CANNOT
 * narrow, and an application `DELETE` is one it can — so the deletion guarantee
 * moved from somewhere that could not fail quietly to somewhere that can, and
 * row-level security arrived afterwards.
 *
 * The alternative fix — run the purge as `BYPASSRLS` — is rejected on purpose:
 * it would make the whole erasure path invisible to the isolation suite, and a
 * purge is exactly the operation that suite should be watching.
 */
final class TenantSpan
{
    /**
     * ⚠️ `$alsoVisit` EXISTS BECAUSE A ROW OUTLIVES THE MEMBERSHIP THAT MADE
     * IT, and the membership list alone therefore under-counts the workspaces
     * a person is still in. {@see \App\Services\WorkspaceRoster::remove()} takes
     * somebody out of a workspace and deletes their seat, their board access
     * and the links they minted — and leaves every task, section, label, note
     * and alert of theirs exactly where it was. Span the memberships alone and
     * that workspace is never visited: the erasure reports success having
     * never gone there, and the proof afterwards throws over rows it was never
     * given a chance to reach — AFTER the account row has already gone.
     *
     * Measured in production on 2026-09-04: an account removed from its one
     * workspace and then deleted left 16 tasks, 3 sections, 3 labels, a board,
     * a preference and an alert behind, and answered the superadmin with a 500.
     *
     * @param  int $userId                     Whose tenants to span.
     * @param  callable(int):void $work        Called once per tenant, with the
     *                                         context already applied.
     * @param  array<int,int> $alsoVisit       Tenants the caller knows hold
     *                                         rows of theirs, membership or no.
     * @return array<int,int>                  The tenants actually visited.
     *
     * @throws RuntimeException when a tenant the user belongs to was not visited.
     */
    public static function forUser(int $userId, callable $work, array $alsoVisit = []): array
    {
        $expected = array_map('intval', array_merge(self::everyMembershipOf($userId), $alsoVisit));
        $expected = array_values(array_unique($expected));
        sort($expected);

        if ($expected === []) {
            return [];
        }

        $visited = [];

        foreach ($expected as $tenantId) {
            TenantContext::apply([$tenantId], $tenantId);
            $work($tenantId);
            $visited[] = $tenantId;
        }

        TenantContext::clear();

        $missed = array_diff($expected, $visited);

        if ($missed !== []) {
            throw new RuntimeException(
                "Refusing to report success: user {$userId} belongs to tenant(s) "
                . implode(', ', $missed) . ' that this operation never visited. '
                . 'A partial erasure that reports success is worse than a failure.'
            );
        }

        return $visited;
    }

    /**
     * Erasure, with the completeness check the caller cannot forget.
     *
     * Re-reads the user's memberships AFTER the work and asserts nothing of
     * theirs survives anywhere — which is the assertion a per-tenant delete
     * cannot make about itself.
     *
     * ⚠️ AND IT SPANS THE WORKSPACES THE ROWS ARE IN, NOT THE MEMBERSHIPS. The
     * fix for the 2026-09-04 production failure first landed in
     * {@see \App\Services\AccountDeletion} alone, which left THIS method — the
     * one AGENTS.md names as the mandatory way to erase anything — still
     * spanning `tenant_users` and still reproducing it: rows in a workspace the
     * person was removed from survive, and the proof below then throws after
     * the writes have gone in. It asks its own tables where the person's rows
     * actually are.
     *
     * @param  array<int,string> $tables  table => column holding the user id
     * @return array<int,int>             tenants visited
     */
    public static function erase(int $userId, array $tables): array
    {
        $visited = self::forUser($userId, function () use ($userId, $tables): void {
            foreach ($tables as $table => $column) {
                DB::table($table)->where($column, $userId)->delete();
            }
        }, self::tenantsHolding($userId, $tables));

        // ⚠️ AND ONE PASS WITH NO CONTEXT AT ALL, for the tables that need
        // none. An orgless table — no `tenant_id`, no policy — is reached
        // whatever the context is, but a person in NO workspace has nothing to
        // span, so without this the loop above never runs and their rows in
        // those tables survive an erasure that reported success. The same pass
        // {@see \App\Services\AccountDeletion::eraseRows()} makes, for the same
        // reason, and it is not a substitute for the span: under `FORCE ROW
        // LEVEL SECURITY` a cleared context matches nothing at all.
        TenantContext::clear();

        foreach ($tables as $table => $column) {
            if (Schema::hasTable($table) && !Schema::hasColumn($table, 'tenant_id')) {
                DB::table($table)->where($column, $userId)->delete();
            }
        }

        // The proof. Read past every policy: a leftover row in a tenant the
        // actor was never in is invisible to the connection that did the work.
        foreach ($tables as $table => $column) {
            $left = DB::connection('pgsql_reporting')->table($table)->where($column, $userId)->count();

            if ($left > 0) {
                throw new RuntimeException(
                    "Erasure incomplete: {$left} row(s) for user {$userId} remain in {$table}. "
                    . 'Visited tenants: ' . implode(', ', $visited) . '.'
                );
            }
        }

        return $visited;
    }

    /**
     * Every workspace holding a row of theirs in the given tables.
     *
     * ⚠️ OVER `pgsql_reporting`, because a row in a workspace the actor was
     * never in is invisible to the connection that would do the deleting —
     * which is the whole set this exists to reach.
     *
     * ⚠️ AND A TABLE WITHOUT `tenant_id` CONTRIBUTES NOTHING, correctly: it is
     * orgless, so no context is needed to reach it and no workspace has to be
     * visited for its sake.
     *
     * @param  int $userId
     * @param  array<int,string> $tables  table => column holding the user id
     * @return array<int,int>
     */
    private static function tenantsHolding(int $userId, array $tables): array
    {
        $found = [];

        foreach ($tables as $table => $column) {
            // Mid-deploy: the checkout lands before the migration runs.
            if (!Schema::hasTable($table) || !Schema::hasColumn($table, 'tenant_id')) {
                continue;
            }

            $ids = DB::connection('pgsql_reporting')
                ->table($table)
                ->where($column, $userId)
                ->distinct()
                ->pluck('tenant_id');

            foreach ($ids as $id) {
                $found[(int) $id] = true;
            }
        }

        $ids = array_keys($found);
        sort($ids);

        return $ids;
    }

    /**
     * Every workspace this person has a row in — SUSPENDED ONES INCLUDED.
     *
     * ⚠️ AND THAT IS THE DIFFERENCE FROM {@see TenantContext::membershipsFor()},
     * which this used to call. That one is the ACCESS question: it drops a
     * suspended membership, because `app.tenant_ids` is what every policy in
     * the database reads and a suspended person must not reach the
     * workspace. This is the ERASURE question, and the two have opposite
     * answers.
     *
     * A suspension keeps the row, the role and the teams — that is what makes
     * lifting one exact — so it keeps everything the person made there too.
     * Spanning the access list would have visited every workspace except the
     * ones they had been suspended from, deleted rows in each, reported the
     * tenants it visited, and passed its own completeness check: it never
     * expected the ones it skipped. Silently partial, and reported as success.
     *
     * ⚠️ OVER `pgsql_reporting`, so a membership in a tenant the actor is not
     * in is still counted. The application role would answer for the actor.
     *
     * @param int $userId
     * @return array<int, int>
     */
    private static function everyMembershipOf(int $userId): array
    {
        return DB::connection('pgsql_reporting')
            ->table('tenant_users')
            ->where('user_id', $userId)
            ->orderBy('tenant_id')
            ->pluck('tenant_id')
            ->map('intval')
            ->unique()
            ->values()
            ->all();
    }
}
