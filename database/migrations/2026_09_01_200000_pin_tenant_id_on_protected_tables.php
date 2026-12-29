<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A protected row may not change workspace.
 *
 * ⚠️ THE POLICY NEVER ENFORCED THIS, though `Rls`'s docblock said it did.
 * `WITH CHECK (tenant_id = {active})` is handed the NEW row only, so it refuses
 * an ordinary edit to a row that STAYS in another workspace and permits the
 * move it was credited with. Measured before this migration was written, as a
 * member of tenants 1 and 2 with 1 active and team 1 in tenant 2:
 *
 *     UPDATE teams SET tenant_id = 1 WHERE id = 1;   -- UPDATE 1   (moved it)
 *     UPDATE teams SET name = 'x'    WHERE id = 1;   -- 42501      (refused)
 *
 * "Did this value change" needs the old row and the new one, and only a trigger
 * is given both.
 *
 * ⚠️ IT ENUMERATES FROM THE CATALOGUE, NOT FROM A LIST. A hand-written list of
 * protected tables is a second place for the truth to live and would silently
 * skip whatever was added since; `relforcerowsecurity` is set by `Rls::protect()`
 * and by nothing else, so asking Postgres which tables have it asks the only
 * record that cannot be out of date.
 */
return new class extends Migration
{
    public function up(): void
    {
        Rls::definePinFunction();

        foreach ($this->protectedTablesWithATenantColumn() as $table) {
            Rls::pinTenant($table);
        }
    }

    /**
     * ⚠️ IT ENUMERATES THE TRIGGERS, NOT THE TABLES, AND THE TWO ARE NOT THE
     * SAME LIST ON THE WAY DOWN. `up()` asks which tables have FORCE row-level
     * security, which is the right question while the isolation migration is
     * still applied. Rolling back is not ordered that way: whoever reverts
     * `2026_09_01_130100_apply_tenant_isolation` first turns FORCE off, and
     * every one of those tables then disappears from that query — so a
     * table-driven `down()` would skip them, leave their triggers in place,
     * and then drop the function all of them call. The next UPDATE touching
     * `tenant_id` on any of them would fail with `function
     * piju_tenant_is_pinned() does not exist`, which is a refusal nobody
     * wrote and a message that names nothing a reader could act on.
     *
     * `pg_trigger` is the record of what was actually created, so it stays
     * right whatever order the rollback happens in.
     */
    public function down(): void
    {
        foreach ($this->installedPins() as $pin) {
            DB::statement("DROP TRIGGER IF EXISTS {$pin->trigger} ON {$pin->table}");
        }

        DB::statement('DROP FUNCTION IF EXISTS piju_tenant_is_pinned()');
    }

    /**
     * Every trigger this migration installed, by name, with its table.
     *
     * @return array<int, object{trigger: string, table: string}>
     */
    private function installedPins(): array
    {
        return DB::select(<<<'SQL'
            SELECT t.tgname AS trigger, c.relname AS table
            FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND NOT t.tgisinternal
              AND t.tgname LIKE '%\_tenant\_pinned'
            ORDER BY c.relname
        SQL);
    }

    /**
     * Every table `Rls::protect()` has forced, except `tenants` itself — its
     * tenant column is its own primary key, which no update path touches and
     * which foreign keys already hold still.
     *
     * @return array<int, string>
     */
    private function protectedTablesWithATenantColumn(): array
    {
        $rows = DB::select(<<<'SQL'
            SELECT c.relname AS name
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN information_schema.columns col
              ON col.table_schema = n.nspname
             AND col.table_name = c.relname
             AND col.column_name = 'tenant_id'
            WHERE n.nspname = 'public'
              AND c.relkind = 'r'
              AND c.relforcerowsecurity
            ORDER BY c.relname
        SQL);

        return array_map(static fn (object $row): string => (string) $row->name, $rows);
    }
};
