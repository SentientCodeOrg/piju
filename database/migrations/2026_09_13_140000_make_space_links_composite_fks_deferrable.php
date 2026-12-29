<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Make composite foreign keys on space_links deferrable for in-place tenant transfers.
 *
 * See dev-docs/2026-09-13-pijuapp-one-my-tasks.md §7:
 * During an in-place transfer of a task from a personal workspace to a company workspace,
 * SET CONSTRAINTS ALL DEFERRED allows task and child tables to be updated to the target
 * tenant_id within a single transaction without violating composite foreign keys
 * mid-transaction.
 *
 * ⚠️ THIS RUNS BEFORE `2026_09_13_150000`, AND THE TIMESTAMP IS THE ONLY THING
 * SAYING SO. That sweep moves `tasks.tenant_id` while `space_links` still names
 * the old pair, which is the very thing `space_links_task_in_same_tenant`
 * refuses — the two cannot be updated in an order that satisfies it, because
 * each references the other. It needs these constraints already deferrable, so
 * this file was renumbered from `200000` to sort ahead of it. Re-running it on a
 * database that already applied the old name is harmless: `ALTER CONSTRAINT` to
 * the state it is already in.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(
            'ALTER TABLE space_links ALTER CONSTRAINT space_links_task_in_same_tenant DEFERRABLE INITIALLY IMMEDIATE'
        );
        DB::statement(
            'ALTER TABLE space_links ALTER CONSTRAINT space_links_space_in_same_tenant DEFERRABLE INITIALLY IMMEDIATE'
        );

        Rls::reloadPinFunction();
    }

    public function down(): void
    {
        DB::statement(
            'ALTER TABLE space_links ALTER CONSTRAINT space_links_task_in_same_tenant NOT DEFERRABLE'
        );
        DB::statement(
            'ALTER TABLE space_links ALTER CONSTRAINT space_links_space_in_same_tenant NOT DEFERRABLE'
        );
    }
};
