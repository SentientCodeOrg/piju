<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Two states a workspace and a membership could not be in.
 *
 * ⚠️ `tenants.delete_after` IS A DEADLINE, NOT A `deleted_at`. Every one of the
 * 34 tenant tables carries `ON DELETE CASCADE` from `tenants`, so removing the
 * row takes every board, task, comment, attachment row and invitation with it
 * in one statement — and there is no undo for that anywhere in this product.
 * So the button does not delete: it writes the date the purge may run, the
 * workspace stays completely usable until then, any of its admins can clear
 * it, and {@see \App\Console\Commands\PurgeWorkspaces} is the only thing
 * that ever issues the DELETE.
 *
 * ⚠️ AND IT IS NOT A SOFT DELETE. Nothing filters on it, no policy reads it,
 * and a workspace with a date on it behaves exactly as it did the day
 * before — because a "deleted" workspace that still half-works is the state
 * nobody can reason about. It is either here or it is gone.
 *
 * ⚠️ `tenant_users.suspended_at` IS ENFORCED IN ONE PLACE AND IT IS NOT A
 * `where` CLAUSE ON ANY SCREEN. {@see \App\Support\Tenancy\TenantContext::membershipsFor()}
 * is the single reader that builds `app.tenant_ids`, so a suspended membership
 * is simply not in the list Postgres is given — and from there every policy in
 * the database refuses that workspace's rows without a single page having to
 * remember to ask. AGENTS.md's rule: isolation is the database's job.
 *
 * ⚠️ THE ROW IS KEPT, AND SO ARE THEIR TEAMS. Suspending is not removing:
 * unsuspending has to put somebody back exactly where they were, roles and
 * rosters intact, or an admin who suspends by mistake has destroyed something.
 * That also means a suspended person still holds their SEAT, because a seat is
 * counted off `team_members` and they are still on those teams. Said on the
 * screen rather than left to be discovered on an invoice.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $t) {
            $t->timestampTz('delete_after')->nullable();
        });

        // ⚠️ PARTIAL, because the column is null on every row but the handful
        // being wound up. The purge scans `tenants` daily across every
        // workspace on the instance; a full index on a column that is almost
        // entirely null is mostly empty pages.
        DB::statement(
            'CREATE INDEX idx_tenants_delete_after ON tenants (delete_after) WHERE delete_after IS NOT NULL'
        );

        Schema::table('tenant_users', function (Blueprint $t) {
            $t->timestampTz('suspended_at')->nullable();
            // Who did it, for the roster to say. Not a foreign key: the admin
            // who suspended somebody may themselves be removed later, and
            // losing the record of the act with them would be worse than a
            // dangling id.
            $t->bigInteger('suspended_by')->nullable();
        });
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS idx_tenants_delete_after');

        Schema::table('tenants', function (Blueprint $t) {
            $t->dropColumn('delete_after');
        });

        Schema::table('tenant_users', function (Blueprint $t) {
            $t->dropColumn(['suspended_at', 'suspended_by']);
        });
    }
};
