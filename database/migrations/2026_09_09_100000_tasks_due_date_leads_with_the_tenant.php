<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * `idx_tasks_due_date` is the index
 * dev-docs/2026-09-07-pijuapp-database-capacity.md §6 opens with — its worked
 * example of a global index under row-level security — and the migration that
 * followed it, 2026_09_07_100000_indexes_lead_with_the_tenant, added eight
 * indexes and never fixed the one it quoted. It is not in §9's refused list
 * either. This closes it, and applies that migration's own `SUPERSEDED` rule:
 * on a `FORCE ROW LEVEL SECURITY` table every request-role query already
 * carries the tenant qual, so a `(tenant_id, …)` composite is a strict superset
 * of the narrower index and keeping both would pay the write cost twice.
 *
 * ⚠️ THE REPORTING ROLE DOES NOT NEED THE GLOBAL ONE, WHICH WAS CHECKED RATHER
 * THAN ASSUMED. `piju_reporting` is `rolbypassrls = true` — AGENTS.md's "reads
 * across tenants and writes nothing" — so a cross-workspace report would carry
 * no tenant qual and could not use this composite. But no such reader of
 * `due_date` exists: the only reporting reads of `tasks` are
 * {@see \App\Services\ProductTotals} (a `count(*)` correlated on `tenant_id`)
 * and {@see \App\Services\System\WorkspaceRecord} (`tenant_id` plus
 * `completed_at`), and every other product read on that role goes through
 * {@see \App\Support\Tenancy\Reporting::asWorkspace()}, which sets
 * `app.tenant_ids` to ONE workspace precisely so each report's own
 * `where tenant_id = …` narrows it. Nothing orders or filters by `due_date`
 * across tenants, so the global index is write cost on every task insert and
 * every due-date edit, serving no reader.
 *
 * ⚠️ WHAT THE COMPOSITE ACTUALLY BUYS, measured, and it is NOT what a first
 * reading suggests. `MyTaskQuery::tasks()` takes an optional `MyTaskWindow` as
 * of `113a834a`, and on a bounded `?sort=due` page the composite moves the
 * tenant predicate from a FILTER to an INDEX COND: the scan touches only the
 * reader's own workspaces' rows instead of walking every workspace's tasks in
 * due-date order and letting RLS discard them. That is §6's pathology, and it
 * is the whole win.
 *
 * ⚠️ IT DOES NOT LET THE `LIMIT` BOUND THE SORT, and an earlier version of this
 * comment implied it did by quoting a single-tenant plan. RLS emits
 * `tenant_id = ANY(...)`, a ScalarArrayOp, never a single-value equality — and
 * PostgreSQL will not produce a `due_date`-ordered stream from a composite
 * whose leading column is one. With a reader in two workspaces, which is what
 * `/mine` is FOR, the real plan is:
 *
 *     Limit
 *       -> Sort   Sort Key: due_date, id
 *         -> Index Scan using idx_tasks_tenant_due_date on tasks
 *            Index Cond: (tenant_id = ANY (...))
 *
 * so every matching row is fetched and sorted on every page. `113a834a`'s
 * "page two costs what page one costs" still holds — both pages sort the
 * reader's own set rather than re-fetching and re-sorting in PHP — but the
 * sort is not bounded, and `?sort=due:desc` is unchanged for the same reason.
 * Making `LIMIT` bound the sort would need a different shape (a per-tenant
 * `UNION ALL` merge, say) and is not this migration's to attempt.
 *
 * ⚠️ Plain `CREATE INDEX`, not `CONCURRENTLY`, for the reason the earlier
 * migration gives at length: a concurrent build cannot run inside a
 * transaction, so the migration would give up the atomicity that makes it
 * safe, and a failed one leaves an INVALID index for somebody to find by hand.
 * Production is 17 MB.
 *
 * ⚠️ `deleted_at` is deliberately not a third column: the selective work is
 * done by the first two, `idx_tasks_tenant_deleted` already exists as a partial
 * index for the opposite question, and a third column would pay write cost on
 * every insert to save a recheck over rows already fetched.
 */
return new class extends Migration
{
    private const ADDED = 'idx_tasks_tenant_due_date';

    private const SUPERSEDED = 'idx_tasks_due_date';

    /** ⚠️ `IF NOT EXISTS`, so a rollback is safe whatever order this landed in. */
    private const SUPERSEDED_DEFINITION = 'CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks (due_date)';

    public function up(): void
    {
        DB::statement('CREATE INDEX IF NOT EXISTS ' . self::ADDED . ' ON tasks (tenant_id, due_date)');
        DB::statement('DROP INDEX IF EXISTS ' . self::SUPERSEDED);
    }

    public function down(): void
    {
        DB::statement(self::SUPERSEDED_DEFINITION);
        DB::statement('DROP INDEX IF EXISTS ' . self::ADDED);
    }
};
