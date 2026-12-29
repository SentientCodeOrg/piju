<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Note and task search folds accents: "cafe" finds "Café"
 * (dev-docs/2026-09-30-notes-improvements.md D6).
 *
 * `piju_fold(text)` is `lower(unaccent(…))`, and the four trigram indexes the
 * searches read are REPLACED by the same index over `piju_fold(col)` — one
 * index per column before and after, so write cost does not move. Every
 * caller asks {@see \App\Support\LikeSearch::folded()} for the matching
 * expression.
 *
 * ⚠️ EVERY NAME INSIDE `piju_fold` IS SCHEMA-QUALIFIED. PostgreSQL 17 runs
 * `CREATE INDEX`, `REINDEX`, `ANALYZE` and autovacuum with
 * `search_path = pg_catalog, pg_temp`; an unqualified `unaccent` is not found
 * there, so the index build — and every `pg_restore` — would fail.
 * `SearchFoldsAccentsTest` REINDEXes all four.
 *
 * ⚠️ IMMUTABLE IS A PROMISE WE MAKE FOR unaccent, which is only STABLE because
 * its dictionary could change. Editing `unaccent.rules` on a server means
 * REINDEXing these four indexes.
 *
 * Created by the migration role (`piju_app`, which owns `public`), so the
 * function belongs with the tables it indexes.
 */
return new class extends Migration
{
    /**
     * ⚠️ OUTSIDE A TRANSACTION, because CREATE/DROP INDEX CONCURRENTLY cannot run
     * inside one. A plain DROP + CREATE held ACCESS EXCLUSIVE on `tasks` and
     * `notes` for the whole build. Each swap is build `<name>_new` → drop the old
     * → rename, and re-running after a failure is safe: an INVALID leftover from
     * a failed CONCURRENTLY is dropped first, a finished swap is simply redone.
     */
    public $withinTransaction = false;

    /** @var array<string, array{0: string, 1: string}> index => [table, column] */
    private const INDEXES = [
        'idx_tasks_title_trgm' => ['tasks', 'title'],
        'idx_tasks_description_trgm' => ['tasks', 'description'],
        'idx_notes_title_trgm' => ['notes', 'title'],
        'idx_notes_body_trgm' => ['notes', 'body'],
    ];

    public function up(): void
    {
        $this->ensureUnaccent();

        DB::statement(<<<'SQL'
            CREATE OR REPLACE FUNCTION public.piju_fold(text) RETURNS text
            LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
            AS $$ SELECT pg_catalog.lower(public.unaccent('public.unaccent'::regdictionary, $1)) $$
            SQL);

        foreach (self::INDEXES as $name => [$table, $column]) {
            $this->swap($name, $table, "public.piju_fold({$column}) gin_trgm_ops");
        }
    }

    public function down(): void
    {
        foreach (self::INDEXES as $name => [$table, $column]) {
            $this->swap($name, $table, "{$column} gin_trgm_ops");
        }

        DB::statement('DROP FUNCTION IF EXISTS public.piju_fold(text)');
        // unaccent stays, for the reason pg_trgm does
        // (2026_09_07_100000_indexes_lead_with_the_tenant.php).
    }

    /** Replace index `$name` with a GIN index over `$definition`, never locking writes. */
    private function swap(string $name, string $table, string $definition): void
    {
        $new = $name . '_new';

        // A failed CONCURRENTLY leaves an INVALID index behind; IF NOT EXISTS would keep it.
        DB::statement("DROP INDEX CONCURRENTLY IF EXISTS {$new}");
        DB::statement("CREATE INDEX CONCURRENTLY {$new} ON {$table} USING gin ({$definition})");
        DB::statement("DROP INDEX CONCURRENTLY IF EXISTS {$name}");
        DB::statement("ALTER INDEX {$new} RENAME TO {$name}");
    }

    /**
     * Install unaccent if this database does not already have it.
     *
     * ⚠️ THE SAME TRAP AS pg_trgm ({@see 2026_09_07_100000_indexes_lead_with_the_tenant.php}
     * `ensureTrigrams()`): unaccent is TRUSTED, so `piju_app` may create it in
     * the `piju_test*` databases it owns, but not in `piju`, which `piju_root`
     * owns. The init scripts create it on a fresh cluster; an EXISTING server
     * needs the one-off before this migration deploys:
     *
     *     docker exec piju-db psql -U piju_root -d piju \
     *         -c 'CREATE EXTENSION IF NOT EXISTS unaccent'
     */
    private function ensureUnaccent(): void
    {
        $present = DB::selectOne("SELECT 1 AS ok FROM pg_extension WHERE extname = 'unaccent'");

        if ($present !== null) {
            return;
        }

        DB::statement('CREATE EXTENSION IF NOT EXISTS unaccent SCHEMA public');
    }
};
