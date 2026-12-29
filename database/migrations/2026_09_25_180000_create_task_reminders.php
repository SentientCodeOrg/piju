<?php

use App\Support\Tenancy\Rls;
use App\Support\Tenancy\TaskReminderBackfill;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Several reminders per task, each person's own — R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md.
 *
 * ⚠️ A TABLE, NOT JSONB ON `tasks`. Each reminder needs its own instant and its
 * own claim by the send job, so the scan stays one indexed range with a
 * one-row conditional UPDATE — see `idx_task_reminders_scan` below, the twin
 * of `idx_tasks_reminder_scan`.
 *
 * ⚠️ THE ERASURE GUARD IS SATISFIED BY THE FOREIGN KEY ALONE. `user_id`
 * cascades on user delete, which `PurgeMapGuardTest::cascadedFromUsers()`
 * accepts without a purge-map entry.
 *
 * ⚠️ THE BACKFILL RUNS PER TENANT, THROUGH `TenantContext::eachTenant()`. This
 * table and `tasks` are both RLS-protected and FORCE applies to the migration
 * connection too — an `INSERT … SELECT` with no context matches nothing,
 * reports success, and silently backfills zero rows. One recipient's row per
 * task with a non-null offset: `coalesce(assigned_to, created_by)`, skipped
 * when that is null. The recipient's `remind_at`/`reminder_sent_at` are
 * copied as-is, so the instant and the claim survive unchanged and nothing
 * re-rings.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_reminders', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('task_id')->constrained('tasks')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->integer('offset_minutes')->nullable();
            $t->timestampTz('at', 0)->nullable();
            $t->timestampTz('remind_at', 0)->nullable();
            $t->timestampTz('sent_at', 0)->nullable();
            $t->timestampsTz(0);

            $t->unique(['user_id', 'task_id', 'offset_minutes']);
            $t->unique(['user_id', 'task_id', 'at']);
            $t->index(['sent_at', 'remind_at'], 'idx_task_reminders_scan');
            $t->index('user_id');
        });

        DB::statement(
            'ALTER TABLE task_reminders ADD CONSTRAINT task_reminders_one_kind '
            . 'CHECK ((offset_minutes IS NULL) <> (at IS NULL))'
        );

        Rls::protect('task_reminders');

        TenantContext::eachTenant(function (object $tenant): void {
            TaskReminderBackfill::runForActiveTenant((int) $tenant->id);
        });
    }

    /**
     * ⚠️ WRITE THE CLAIM BACK BEFORE THE DROP. R1 stops writing
     * `tasks.remind_at`/`reminder_sent_at`, so after a bare drop the old scan
     * would re-ring whatever the new job already sent, or ring at an instant
     * the task has since moved from. The recipient's smallest-offset row is
     * what the mirror column names, so it is the one written back; a task
     * with no such row is disarmed. Per tenant, for the backfill's reason.
     */
    public function down(): void
    {
        if (Schema::hasTable('task_reminders')) {
            TenantContext::eachTenant(function (object $tenant): void {
                TaskReminderBackfill::writeBackForActiveTenant((int) $tenant->id);
            });
        }

        Schema::dropIfExists('task_reminders');
    }
};
