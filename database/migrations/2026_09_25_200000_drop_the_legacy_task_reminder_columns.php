<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * R3 of dev-docs/2026-09-25-multiple-task-reminders.md: `task_reminders` is the
 * only reminder store, so the single-reminder columns on `tasks` and their scan
 * index go.
 *
 * ⚠️ `down()` RE-ADDS THE COLUMNS EMPTY. They come back nullable with no data —
 * nothing is written back from `task_reminders`. That is enough for the R1
 * migration's own `down()` to run after this one (it writes the recipient's
 * claim back onto them), and a rollback that stops here rings from
 * `task_reminders` alone, which never read these columns.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tasks', function (Blueprint $t) {
            $t->dropIndex('idx_tasks_reminder_scan');
            $t->dropColumn(['reminder_offset_minutes', 'remind_at', 'reminder_sent_at']);
        });
    }

    public function down(): void
    {
        Schema::table('tasks', function (Blueprint $t) {
            $t->bigInteger('reminder_offset_minutes')->nullable();
            $t->timestampTz('remind_at')->nullable();
            $t->timestampTz('reminder_sent_at')->nullable();
            $t->index(['reminder_sent_at', 'remind_at'], 'idx_tasks_reminder_scan');
        });
    }
};
