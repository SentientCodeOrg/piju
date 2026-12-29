<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Every index in this schema was global. Under row-level security that is the
 * wrong population to scan.
 *
 * 35 tables carry `tenant_id`; six had an index leading with it. The cause is
 * one line of framework behaviour: `foreignId()->constrained()` creates a
 * foreign KEY, and PostgreSQL — unlike MySQL — does not index one for you.
 *
 * ⚠️ THE SYMPTOM IS NOT A BROKEN QUERY, WHICH IS WHY NOTHING REPORTED IT. RLS
 * appends `tenant_id = ANY(...)` as a security qual to every statement, so the
 * ANSWERS stay right; what goes wrong is the row set the planner walks to get
 * them. `idx_tasks_due_date` is `btree (due_date)` with no tenant column, so
 * "what is due today" reads EVERY workspace's tasks due today and RLS discards
 * the ones that do not belong. At 15 workspaces that is invisible. At 15,000 it
 * is three orders of magnitude of wasted index scan on a per-request path.
 *
 * ⚠️ AND THIS IS DELIBERATELY NOT AN INDEX PER `tenant_id` COLUMN. A table only
 * ever read by a selective key — `where task_id = ?` — needs none: the RLS qual
 * is then a recheck over a handful of already-fetched rows, and a `tenant_id`
 * prefix would buy nothing but write cost on every insert. Everything anchored
 * on `space_id`, `task_id` or `assigned_to`/`user_id` stays cheap forever,
 * because those cardinalities scale with one board or one person and never with
 * the platform's tenant count. The reasoning per call site, including the
 * fourteen candidates that were examined and refused, is in
 * dev-docs/2026-09-07-pijuapp-database-capacity.md.
 *
 * ⚠️ PLAIN `CREATE INDEX`, NOT `CONCURRENTLY`, AND THAT IS THE POINT OF DOING
 * THIS NOW. Concurrent builds cannot run inside a transaction, so the migration
 * would have to give up the atomicity that makes it safe, and a failed
 * concurrent build leaves an INVALID index behind that somebody has to notice
 * and drop by hand. Production is 17MB; every index below builds in
 * milliseconds. The day a table is large enough to need CONCURRENTLY, these
 * already exist.
 */
return new class extends Migration
{
    /**
     * Indexes superseded by one of the tenant-leading composites below.
     *
     * Each of these three tables is `FORCE ROW LEVEL SECURITY`, so EVERY query
     * against them carries the tenant qual — which makes a `(tenant_id, ...)`
     * composite a strict superset of the narrower index it replaces, not merely
     * an alternative to it. Keeping both would pay the write cost twice.
     *
     * @var array<string, string>
     */
    private const SUPERSEDED = [
        // Only two call sites read `spaces.visibility`: the hot one is
        // TaskAccessService::moduleVisibleSpaceIds(), which pairs it with
        // `deleted_at is null` and is served better by the partial index below;
        // the other is a `case` expression inside OrphanedSpaces' raw SQL,
        // which no index on this column could serve anyway.
        'idx_spaces_visibility' => 'CREATE INDEX idx_spaces_visibility ON spaces (visibility)',
        'idx_batch_user' => 'CREATE INDEX idx_batch_user ON alert_batches (user_id, created_at)',
        'idx_recurrence_due' => 'CREATE INDEX idx_recurrence_due ON recurrences (mode, next_run_on)',
    ];

    /**
     * The indexes this migration adds, keyed by name.
     *
     * @var array<string, string>
     */
    private const ADDED = [
        // ── Per-request ─────────────────────────────────────────────────────
        // TaskAccessService::moduleVisibleSpaceIds() resolves on EVERY request
        // that touches the module and had no tenant scoping of its own at all.
        'idx_spaces_tenant_visibility' =>
            'CREATE INDEX idx_spaces_tenant_visibility ON spaces (tenant_id, visibility) WHERE deleted_at IS NULL',

        // The other half of the same per-request visibility resolution. Nothing
        // led with `user_id` before this — `team_members` had only the
        // `(team_id, user_id)` unique — so looking a person's teams up was a
        // sequential scan on every page load.
        'idx_team_members_user' =>
            'CREATE INDEX idx_team_members_user ON team_members (user_id, team_id)',

        // ── Search ──────────────────────────────────────────────────────────
        // ⚠️ GIN + gin_trgm_ops BECAUSE THE PATTERN HAS A LEADING WILDCARD.
        // Every search box in the product builds `ILIKE '%term%'` through
        // App\Support\LikeSearch, and no btree can serve that — each of these
        // was a sequential scan of the whole GLOBAL table, per search, per
        // term. `gin_trgm_ops` accelerates ILIKE natively, so no case-folding
        // column or expression index is needed, and LikeSearch::escape()
        // already neutralises `%`, `_` and `\` so the semantics do not move.
        //
        // ⚠️ THE TWO `text` COLUMNS ARE THE ONES TO WATCH. `tasks.description`
        // and `notes.body` are rewritten on every edit and a trigram index over
        // long prose is the most expensive thing in this migration to maintain.
        // They are here because body text, not the title, is what most searches
        // actually match. If autovacuum starts complaining, these two are the
        // first candidates to reconsider — not the three varchar ones.
        'idx_tasks_title_trgm' =>
            'CREATE INDEX idx_tasks_title_trgm ON tasks USING gin (title gin_trgm_ops)',
        'idx_tasks_description_trgm' =>
            'CREATE INDEX idx_tasks_description_trgm ON tasks USING gin (description gin_trgm_ops)',
        'idx_notes_title_trgm' =>
            'CREATE INDEX idx_notes_title_trgm ON notes USING gin (title gin_trgm_ops)',
        'idx_notes_body_trgm' =>
            'CREATE INDEX idx_notes_body_trgm ON notes USING gin (body gin_trgm_ops)',
        'idx_attachments_original_name_trgm' =>
            'CREATE INDEX idx_attachments_original_name_trgm ON attachments USING gin (original_name gin_trgm_ops)',

        // ── Scheduled sweeps ────────────────────────────────────────────────
        // ⚠️ FORMALLY "SCHEDULED", AND SEVERAL ARE MORE URGENT THAN THE
        // PER-REQUEST ONES ABOVE. Six of the eight sweep commands run inside
        // TenantAwareCommand::eachTenant(), which sets the context and runs the
        // query ONCE PER TENANT. None of the tables they read led with
        // `tenant_id`. At 10,000 workspaces that is 10,000 near-full scans of
        // the same table on every tick — and because each pass returns the
        // right answer, the only symptom is the scheduler taking longer every
        // week until it stops finishing between ticks.
        'idx_batch_tenant_user' =>
            'CREATE INDEX idx_batch_tenant_user ON alert_batches (tenant_id, user_id, created_at)',
        'idx_tasks_tenant_deleted' =>
            'CREATE INDEX idx_tasks_tenant_deleted ON tasks (tenant_id, deleted_at) WHERE deleted_at IS NOT NULL',
        'idx_spaces_tenant_deleted' =>
            'CREATE INDEX idx_spaces_tenant_deleted ON spaces (tenant_id, deleted_at) WHERE deleted_at IS NOT NULL',
        'idx_events_tenant_created' =>
            'CREATE INDEX idx_events_tenant_created ON activity (tenant_id, created_at)',
        'idx_recurrences_tenant_due' =>
            'CREATE INDEX idx_recurrences_tenant_due ON recurrences (tenant_id, mode, next_run_on)',

        // ⚠️ NO `tenant_id` ON THIS ONE, AND THAT IS CORRECT. `mail_messages`
        // is the inbound-mail ledger and is deliberately NOT an RLS-protected
        // table — it carries no `tenant_id` column to lead with. The prune
        // sweep runs once globally rather than per tenant.
        'idx_mail_messages_pending' =>
            'CREATE INDEX idx_mail_messages_pending ON mail_messages (received_at) WHERE task_id IS NULL',
    ];

    public function up(): void
    {
        $this->ensureTrigrams();

        foreach (self::SUPERSEDED as $name => $_recreate) {
            DB::statement("DROP INDEX IF EXISTS {$name}");
        }

        foreach (self::ADDED as $name => $ddl) {
            DB::statement(str_replace('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS ', $ddl));
        }
    }

    public function down(): void
    {
        foreach (array_keys(self::ADDED) as $name) {
            DB::statement("DROP INDEX IF EXISTS {$name}");
        }

        foreach (self::SUPERSEDED as $name => $recreate) {
            DB::statement(str_replace('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS ', $recreate));
        }

        // The extension is deliberately left in place: another migration may
        // have come to depend on it, and dropping it would take its indexes
        // with it via CASCADE.
    }

    /**
     * Install pg_trgm if this database does not already have it.
     *
     * ⚠️ THE EXISTENCE CHECK IS NOT AN OPTIMISATION, IT IS THE WHOLE POINT.
     * pg_trgm is a TRUSTED extension, so a non-superuser may install it — but
     * only with CREATE on the DATABASE. `piju_app` has that on the `piju_test*`
     * databases, which it owns, and NOT on `piju`, which `piju_root` created:
     *
     *     ERROR:  permission denied to create extension "pg_trgm"
     *     HINT:   Must have CREATE privilege on current database.
     *
     * So the test databases create it here, and a server must already have it.
     *
     * ⚠️ AND `docker/postgres/init-prod/01-roles.sh` DOES NOT COVER AN EXISTING
     * SERVER, WHICH IS THE TRAP. Postgres runs /docker-entrypoint-initdb.d only
     * on an EMPTY data directory, so the line added there today will fire on a
     * rebuilt cluster and never on the one already running. The production host was
     * therefore seeded by hand before this migration was deployed:
     *
     *     docker exec piju-db psql -U piju_root -d piju \
     *         -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm'
     *
     * Any OTHER existing instance needs the same one-off. Without it this
     * migration dies inside `migrate --force`, after the deploy hook has
     * already checked out the new tree and built the assets.
     */
    private function ensureTrigrams(): void
    {
        $present = DB::selectOne("SELECT 1 AS ok FROM pg_extension WHERE extname = 'pg_trgm'");

        if ($present !== null) {
            return;
        }

        DB::statement('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    }
};
