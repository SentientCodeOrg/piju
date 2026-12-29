<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A person's top priority for one day (dev-docs/2026-10-19-home-week-and-day-focus.md).
 *
 * ⚠️ CATEGORY D, LIKE `mine_flags` — the person's own, optionally pointing at
 * a task in any workspace they belong to: no `tenant_id`, no `Rls::protect()`,
 * no foreign key. `WHERE user_id = ?` everywhere. A cleared priority deletes
 * its row; no row is ever blank.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('day_priorities', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->date('day');
            $t->string('title', 160);
            $t->bigInteger('task_id')->nullable();
            $t->timestampsTz();

            $t->unique(['user_id', 'day'], 'uq_day_priorities_user_day');
            $t->index(['task_id'], 'idx_day_priorities_task');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('day_priorities');
    }
};
