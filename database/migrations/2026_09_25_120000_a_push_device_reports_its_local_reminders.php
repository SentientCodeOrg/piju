<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `push_devices.local_reminders` — the reminder tags this phone has scheduled
 * as local notifications (`piju.r.<t>.<epoch>`), and `local_reminders_at`, when
 * it said so. {@see \App\Jobs\SendTaskPushNotification} skips a device whose
 * fresh report holds the reminder's tag. Null is a build that reports nothing.
 * See dev-docs/2026-09-25-phone-local-reminders.md.
 *
 * ⚠️ NO RLS CALL, NO PURGE-MAP ENTRY. `push_devices` is Category C, and the
 * tags name tasks, not people.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('push_devices', function (Blueprint $t): void {
            $t->jsonb('local_reminders')->nullable();
            $t->timestampTz('local_reminders_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('push_devices', function (Blueprint $t): void {
            $t->dropColumn(['local_reminders', 'local_reminders_at']);
        });
    }
};
