<?php

namespace Tests\Feature;

use App\Support\Tenancy\Rls;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Structural guard. The isolation model fails silently when a table is added
 * and nobody remembers the policies, so this asks the database rather than
 * trusting a checklist.
 */
class SchemaGuardTest extends TestCase
{
    public function test_every_table_with_a_tenant_id_is_protected(): void
    {
        $rows = DB::select(
            "SELECT c.relname AS table_name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'r'
                AND EXISTS (
                    SELECT 1 FROM information_schema.columns col
                     WHERE col.table_name = c.relname AND col.column_name = 'tenant_id'
                )
              ORDER BY 1"
        );

        $this->assertNotEmpty($rows, 'no tenant-scoped tables found — the guard would pass vacuously');

        foreach ($rows as $row) {
            $this->assertTrue((bool) $row->enabled, "{$row->table_name} has a tenant_id but no row-level security");
            $this->assertTrue(
                (bool) $row->forced,
                "{$row->table_name} has RLS ENABLEd but not FORCEd — the owner, which the application "
                . 'connects as, bypasses every policy and the table is not isolated at all'
            );
        }
    }

    /**
     * R3 of dev-docs/2026-09-25-multiple-task-reminders.md: `task_reminders`
     * is the only reminder store, and the single-reminder columns are gone.
     */
    public function test_the_legacy_task_reminder_columns_and_index_are_gone(): void
    {
        $this->assertTrue(\Illuminate\Support\Facades\Schema::hasTable('task_reminders'), 'the guard would pass on a missing schema');
        $this->assertSame([], array_values(array_filter(
            ['reminder_offset_minutes', 'remind_at', 'reminder_sent_at'],
            static fn (string $c): bool => \Illuminate\Support\Facades\Schema::hasColumn('tasks', $c)
        )));
        $this->assertSame([], DB::select("SELECT 1 FROM pg_indexes WHERE indexname = 'idx_tasks_reminder_scan'"));
    }

    public function test_every_unprotected_table_is_there_on_purpose(): void
    {
        $rows = DB::select(
            "SELECT c.relname AS table_name
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false
              ORDER BY 1"
        );

        $unexplained = array_diff(
            array_map(static fn ($r) => $r->table_name, $rows),
            array_keys(Rls::UNPROTECTED)
        );

        $this->assertSame(
            [],
            array_values($unexplained),
            "Unprotected table(s) with no recorded reason. Add a tenant_id and Rls::protect(), "
            . 'or list them in Rls::UNPROTECTED with why: ' . implode(', ', $unexplained)
        );
    }

    public function test_the_application_role_is_not_a_superuser_and_holds_no_bypass(): void
    {
        $row = DB::selectOne(
            'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
        );

        $this->assertFalse((bool) $row->rolsuper, 'a superuser bypasses RLS unconditionally, FORCE included');
        $this->assertFalse((bool) $row->rolbypassrls, 'the request role must never hold BYPASSRLS');
    }
}
