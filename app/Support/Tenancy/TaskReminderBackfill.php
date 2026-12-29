<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;

/**
 * The `task_reminders` backfill's own SQL, pulled out of its migration so a
 * test can run it directly against seeded data rather than re-running the
 * whole migration — R1 of dev-docs/2026-09-25-multiple-task-reminders.md
 * (D5). See `database/migrations/2026_09_25_180000_create_task_reminders.php`.
 *
 * One recipient's row per task with a non-null `reminder_offset_minutes`:
 * `coalesce(assigned_to, created_by)`, skipped when that is null. The
 * recipient's `remind_at`/`reminder_sent_at` are copied as-is, so the instant
 * and the claim survive unchanged and nothing re-rings.
 */
final class TaskReminderBackfill
{
    /**
     * Run for the ACTIVE tenant — the caller applies context, exactly like
     * every other write in this product.
     *
     * @param int $tenantId
     * @return void
     */
    public static function runForActiveTenant(int $tenantId): void
    {
        DB::statement(<<<'SQL'
            INSERT INTO task_reminders
                (tenant_id, task_id, user_id, offset_minutes, remind_at, sent_at, created_at, updated_at)
            SELECT
                tasks.tenant_id,
                tasks.id,
                COALESCE(tasks.assigned_to, tasks.created_by),
                tasks.reminder_offset_minutes,
                tasks.remind_at,
                tasks.reminder_sent_at,
                now(),
                now()
            FROM tasks
            WHERE tasks.tenant_id = ?
              AND tasks.reminder_offset_minutes IS NOT NULL
              AND COALESCE(tasks.assigned_to, tasks.created_by) IS NOT NULL
            ON CONFLICT DO NOTHING
            SQL,
            [$tenantId]
        );
    }

    /**
     * The migration's `down()`: the recipient's smallest-offset row's instant
     * and claim, written back onto `tasks.remind_at`/`reminder_sent_at`, so a
     * rollback to the single-column scan re-rings nothing. A task with no
     * such row is disarmed.
     *
     * @param int $tenantId
     * @return void
     */
    public static function writeBackForActiveTenant(int $tenantId): void
    {
        DB::update(<<<'SQL'
            UPDATE tasks SET (remind_at, reminder_sent_at) = (
                SELECT r.remind_at, r.sent_at
                FROM task_reminders r
                WHERE r.task_id = tasks.id
                  AND r.user_id = COALESCE(tasks.assigned_to, tasks.created_by)
                  AND r.offset_minutes IS NOT NULL
                ORDER BY r.offset_minutes
                LIMIT 1
            )
            WHERE tasks.tenant_id = ?
              AND (tasks.remind_at IS NOT NULL OR tasks.reminder_offset_minutes IS NOT NULL)
            SQL, [$tenantId]);
    }
}
