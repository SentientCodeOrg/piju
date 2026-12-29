<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `push_devices.apns_env` — which APNs gateway THIS token is valid on:
 * `'sandbox'` or `'production'`, or `null` meaning "the phone never said,
 * fall back to `config('push.apns.sandbox')`" (today's behaviour, unchanged
 * for every row written before this column existed).
 *
 * Store submission checklist, "Notifications" §`aps-environment`: a
 * Debug/dev-client build's token only answers on the sandbox gateway, a
 * Release build's only on production, and the server previously had ONE
 * global flag for every device. Sending to the wrong gateway is Apple's
 * `BadDeviceToken` — read by {@see \App\Support\Push\ApnsPushSender} as a
 * MISCONFIGURATION, not a dead handset, so this was never silently
 * deregistering anything; it was just failing every push from a mixed fleet
 * of Debug and Release phones under one flag.
 *
 * ⚠️ NO RLS CALL. `push_devices` is Category C — the same argument its own
 * create migration gives for having no `tenant_id` at all: a device belongs
 * to a person, who spans workspaces.
 *
 * ⚠️ A PLAIN `varchar`, NOT A DATABASE ENUM. Validated in
 * {@see \App\Http\Controllers\Api\PushDeviceController::store()} against the
 * literal two strings; matches how `push_devices.platform` is already
 * enforced in code rather than a Postgres check constraint.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('push_devices', function (Blueprint $t): void {
            $t->string('apns_env', 16)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('push_devices', function (Blueprint $t): void {
            $t->dropColumn('apns_env');
        });
    }
};
