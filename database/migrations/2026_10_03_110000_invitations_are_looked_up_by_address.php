<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * `Invitations::awaitingFor()` runs on every page of a signed-in reader
 * (the banner under the bar) and filters `invitations.email`, which nothing
 * indexed. Partial, because only a pending invitation is ever looked up this
 * way — the accepted rows are the bulk and are never read by address.
 *
 * ⚠️ Plain `CREATE INDEX`, not `CONCURRENTLY`, for the reason
 * 2026_09_09_100000_tasks_due_date_leads_with_the_tenant gives: atomicity
 * matters more on a table this small. No tenant column leads it on purpose —
 * `invitations` is read on `pgsql_provisioning` (BYPASSRLS), by address.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('CREATE INDEX IF NOT EXISTS idx_invitations_pending_email ON invitations (email) WHERE accepted_at IS NULL');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS idx_invitations_pending_email');
    }
};
