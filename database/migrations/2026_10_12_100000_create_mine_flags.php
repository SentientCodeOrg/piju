<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A person's pin, snooze or someday on a task (dev-docs/2026-10-12-simpler-surface-features.md D1).
 *
 * ⚠️ CATEGORY D, LIKE `mine_links` — the person's own, pointing into a
 * workspace: no `tenant_id`, no `Rls::protect()`, no foreign key. Swept by
 * both purge maps. One state at a time, so the check allows at most one.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mine_flags', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id');
            $t->timestampTz('pinned_at')->nullable();
            $t->date('snoozed_until')->nullable();
            $t->timestampTz('parked_at')->nullable();
            $t->timestampsTz();

            $t->unique(['user_id', 'task_id'], 'uq_mine_flags_user_task');
            $t->index(['task_id'], 'idx_mine_flags_task');
        });

        DB::statement('alter table mine_flags add constraint mine_flags_one_state '
            . 'check (num_nonnulls(pinned_at, snoozed_until, parked_at) <= 1)');
    }

    public function down(): void
    {
        Schema::dropIfExists('mine_flags');
    }
};
