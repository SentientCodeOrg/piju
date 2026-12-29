<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Bug reports from signed-in people, read by superadmins.
 *
 * ⚠️ NO `tenant_id`, AND FOR THE SAME REASON `system_audit` HAS NONE. Half of
 * what a report names is a workspace the reporter was in, so a `tenant_id` on
 * this table reads as the obvious thing to add — and the policies would then
 * hide the whole queue from the only people who read it. A superadmin is often
 * a member of none of the workspaces the reports came from, so `app.tenant_ids`
 * never contains the one a row is about. Enabled, forced, green, and blank.
 * The workspace is `workspace_id` / `workspace_label` — a reference and a copy,
 * not a scope.
 *
 * ⚠️ AND BOTH PERSON COLUMNS DANGLE ON PURPOSE. The reporter may erase their
 * account later; the superadmin who resolved a report may be revoked later.
 * Cascading either would erase the report of the bug (or of who closed it),
 * which is worse than a dangling id. `reporter_email` / `reporter_name` are
 * copies for the same reason: what they were called at submit time, never a
 * join. See `TaskPurgeService::KEPT_COLUMNS`.
 *
 * ⚠️ NOTHING PURGES THE ATTACHMENTS WITH THE PERSON. Files live on the private
 * `local` disk under `bug-reports/{id}/`; the row outlives the reporter, and
 * so do the screenshots they attached. A retention window is a later decision.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bug_reports', function (Blueprint $t) {
            $t->id();

            $t->string('title', 200);
            $t->text('description');
            $t->string('severity', 16);
            $t->string('status', 16)->default('open');

            // ⚠️ NOT A FOREIGN KEY — see the header. Both person columns outlive
            // the people they name, and `PurgeMapGuardTest` catches them by name
            // into `TaskPurgeService::KEPT_COLUMNS`.
            $t->bigInteger('reporter_user_id')->nullable();
            $t->string('reporter_email', 255);
            $t->string('reporter_name', 255)->nullable();

            $t->text('page_url')->nullable();
            $t->string('page_title', 255)->nullable();
            $t->string('route_name', 255)->nullable();
            $t->string('viewport', 32)->nullable();
            $t->text('user_agent')->nullable();
            $t->string('locale', 16)->nullable();
            $t->string('ip_address', 45)->nullable();

            // Reference only — never a scope. See the header.
            $t->bigInteger('workspace_id')->nullable();
            $t->string('workspace_label', 255)->nullable();

            $t->jsonb('attachments')->default('[]');

            // ⚠️ NOT NULL, because the list is ORDERed BY it — Postgres sorts
            // nulls LAST ascending where the ported code assumes first.
            $t->timestampTz('created_at');
            $t->timestampTz('resolved_at')->nullable();
            $t->bigInteger('resolved_by_user_id')->nullable();

            $t->index(['status']);
            $t->index(['severity']);
            $t->index(['created_at']);
            $t->index(['reporter_user_id']);
        });

        if (!array_key_exists('bug_reports', Rls::UNPROTECTED)) {
            throw new RuntimeException('bug_reports is not accounted for in Rls::UNPROTECTED.');
        }

        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON bug_reports TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('bug_reports');
    }
};
