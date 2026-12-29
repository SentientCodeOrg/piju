<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What a superadmin did, and to whom.
 *
 * ⚠️ THE SECTION HAD NINE DESTRUCTIVE VERBS AND NO RECORD OF ANY OF THEM.
 * Suspending an account, erasing one across every workspace, binning a board
 * nobody can take back out, putting a clock on a company, granting a waiver,
 * emptying the log: each of them irreversible or near it, and none of them
 * leaving a trace a second superadmin could read. The sharpest of the nine is
 * the log: it is the one screen in the product with no undo, and the act of
 * emptying it was recorded in the file it had just emptied.
 *
 * The product already believes this matters ONE FLOOR DOWN.
 * `tenant_users.suspended_by` is a dangling id on purpose, and the migration
 * that added it says why in as many words: "losing the record of the act with
 * them would be worse than a dangling id". A workspace admin suspending one
 * colleague is recorded; a superadmin erasing that colleague from every
 * workspace in the product was not.
 *
 * ⚠️ NO `tenant_id`, AND NOT BECAUSE NOTHING HERE IS ABOUT A WORKSPACE — half
 * of it is. A `tenant_id` on this table would be seen by `SchemaGuardTest`,
 * which would rightly demand `Rls::protect()`, and the policies would then hide
 * the entire log from the only person who reads it: a superadmin is a member of
 * none of these workspaces, so `app.tenant_ids` never contains the workspace an
 * entry is about. The audit would be enabled, forced, correct by every check
 * this repository runs, and empty on screen. The workspace an act was aimed at
 * is `subject_id` under `subject_type = 'workspace'`, which is a reference and
 * not a scope.
 *
 * ⚠️ TWO ID COLUMNS FOR ONE SUBJECT, AND THE SECOND ONE EXISTS TO BE SEEN BY A
 * GUARD. `PurgeMapGuardTest` finds the columns that name a person by MATCHING
 * THEIR NAME — the foreign keys that used to say so were dropped on purpose —
 * so a person's id parked in a general-purpose `subject_id` is invisible to it,
 * and a table that survives an erasure would survive it silently, with nothing
 * written down anywhere. `subject_user_id` is caught by that guard and answered
 * in `TaskPurgeService::KEPT_COLUMNS`, where the reason an audit entry outlives
 * the person it names is stated and tested. Exactly one of the two is set on
 * any row: `subject_id` for a board or a workspace, `subject_user_id` for a
 * person.
 *
 * ⚠️ AND IT OUTLIVES BOTH PARTIES DELIBERATELY, so neither id is a foreign key.
 * The actor may be erased later — `piju:superadmin` will not revoke the last
 * one, but it will revoke any other — and the subject of the commonest entry
 * here is an account that no longer exists BY THE TIME THE ROW IS WRITTEN. A
 * cascade would delete the record of the deletion, which is the one thing the
 * table is for. `actor_email` and `subject_label` are copies for the same
 * reason: they are what those two were CALLED at the time, not a join.
 *
 * ⚠️ NOTHING PURGES IT. Every other growing table here has a retention window;
 * this one is the record of acts that cannot be undone, and a window on it is a
 * date after which nobody can answer who did them. It grows by one row per
 * superadmin act — a rate measured in acts per week, not per request.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('system_audit', function (Blueprint $t) {
            $t->id();

            // `noun.verb`, from the constants on App\Services\SystemAudit.
            $t->string('action', 40);

            // ⚠️ NULLABLE, AND NULL MEANS THE CONSOLE. `piju:erase-account` and
            // `piju:superadmin` are superadmin acts with no superadmin in them:
            // there is no request, no session and no person to name, and
            // AGENTS.md sends a reader to the first of those two by name when
            // an erasure fails on the page. Refusing to record the shell path
            // would leave the audit blind exactly where the page gives up.
            $t->bigInteger('actor_user_id')->nullable();
            $t->string('actor_email', 255)->nullable();

            // 'user' | 'space' | 'workspace' | 'product'.
            $t->string('subject_type', 16);

            // A board or a workspace. Null when the subject is a person, and
            // null for 'product', which names no row at all — the log file, the
            // mailbox settings.
            $t->bigInteger('subject_id')->nullable();

            // A person. See the header: it is a second column so that the purge
            // guard can see it.
            $t->bigInteger('subject_user_id')->nullable();

            // What they were called at the time — a board's name, a workspace's
            // name, an address. Never resolved by join: half of these rows name
            // something that has since been deleted, which is the point.
            $t->string('subject_label', 255)->nullable();

            // Whatever the act itself needs saying about it: the log file that
            // was emptied, the date a wind-up was set for, how a waiver was
            // decided. Read by the page and by nothing that branches on it.
            $t->jsonb('details')->default('{}');

            $t->string('ip_address', 45)->nullable();

            // ⚠️ NOT NULL, because the list is ORDERed BY it — Postgres sorts
            // nulls LAST ascending where the ported code assumes first. See
            // AGENTS.md's schema rules.
            $t->timestampTz('created_at');

            // ⚠️ NO `updated_at`. A record of an act is never edited; a column
            // offering to is an invitation to.

            $t->index(['action']);
            $t->index(['subject_type', 'subject_id']);
            $t->index(['subject_user_id']);
            $t->index(['created_at']);
        });

        if (!array_key_exists('system_audit', Rls::UNPROTECTED)) {
            throw new RuntimeException('system_audit is not accounted for in Rls::UNPROTECTED.');
        }

        // The grant every table in this section gets. The reporting role is
        // read-only and crosses tenants, which is the shape of every question
        // anybody will ever ask of an audit log.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON system_audit TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('system_audit');
    }
};
