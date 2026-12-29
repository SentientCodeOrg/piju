<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Settings that belong to the product, not to a workspace.
 *
 * ⚠️ DELIBERATELY UNPROTECTED, and recorded as such in `Rls::UNPROTECTED`.
 * `settings` is tenant-scoped, which is right for everything a workspace
 * sets for itself and wrong for the one thing that is the product's: the
 * tasks mailbox. Stored there it was a mailbox PER WORKSPACE, saved under
 * whichever one the superadmin's session was in — and read by a console poller
 * with no tenant context, which under FORCE row-level security reads nothing
 * and reports "not configured" for ever. A key here means the same thing from
 * a request and from cron.
 *
 * Written only from the system section, which is superadmin-gated as a group.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('system_settings', function (Blueprint $t) {
            $t->id();
            $t->string('setting_key', 255)->unique('uq_system_settings_key');
            $t->text('setting_value');
            $t->timestampTz('updated_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('system_settings');
    }
};
