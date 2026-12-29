<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A running clock gains a pause, without a second `time_entries` row for one
 * session. `stopRun()` still banks exactly one entry — this only changes what
 * elapsed means while a clock is open:
 *
 *     elapsed = accrued_seconds + (paused_at === null ? now() - started_at : 0)
 *
 * ⚠️ ADDITIVE AND SILENT ON EVERY ROW ALREADY RUNNING. `accrued_seconds`
 * defaults to 0 and `paused_at` defaults to null, which is exactly today's
 * reading — `TaskTimeService::runPayload()`'s old `now() - started_at` — so a
 * run open when this deploys keeps ticking precisely as it did before either
 * column existed.
 *
 * ⚠️ NO `tenant_id`, AND THAT IS NOT AN OVERSIGHT. `time_runs` is Category D —
 * see `App\Support\Tenancy\Rls::UNPROTECTED['time_runs']` — deliberately
 * unprotected because the clock is the PERSON's, not a workspace's: one
 * reader has at most one running timer across every workspace they belong to,
 * the same reason `time_blocks` beside it carries none either. Pausing that
 * clock does not make it about a workspace, so this migration adds no tenant
 * column and calls no `Rls::protect()`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('time_runs', function (Blueprint $t) {
            $t->timestampTz('paused_at')->nullable()->after('started_at');
            $t->bigInteger('accrued_seconds')->default(0)->after('paused_at');
        });
    }

    public function down(): void
    {
        Schema::table('time_runs', function (Blueprint $t) {
            $t->dropColumn(['paused_at', 'accrued_seconds']);
        });
    }
};
