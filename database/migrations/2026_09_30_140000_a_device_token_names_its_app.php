<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Which app holds a device token, and which build of it — for /system/apps
 * and the Apps table on /system/users/{id}.
 *
 * Written by {@see \App\Http\Middleware\RecordAppClient} from the
 * `X-Piju-Client` header the desktop and phone transports send. A token no
 * app header ever arrived on (a script's, an old build's) keeps NULL and is
 * listed on neither page.
 *
 * ⚠️ THE BACKFILL IS A GUESS FROM WHAT THE ROW ALREADY SAYS: the desktop
 * mints under the fixed name `PiJu Desktop`, and a phone that registered for
 * push names its platform on `push_devices`. The version stays NULL until that
 * install's next request from a build that sends the header.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('personal_access_tokens', function (Blueprint $t): void {
            $t->string('client_app', 16)->nullable();
            $t->string('client_version', 32)->nullable();
            $t->uuid('client_update')->nullable();
            $t->index('client_app', 'idx_personal_access_tokens_client_app');
        });

        DB::statement("UPDATE personal_access_tokens SET client_app = 'desktop' WHERE name = 'PiJu Desktop'");
        DB::statement(<<<'SQL'
            UPDATE personal_access_tokens p
               SET client_app = CASE d.platform WHEN 'apns' THEN 'ios' ELSE 'android' END
              FROM push_devices d
             WHERE d.token_id = p.id AND p.client_app IS NULL
        SQL);
    }

    public function down(): void
    {
        Schema::table('personal_access_tokens', function (Blueprint $t): void {
            $t->dropIndex('idx_personal_access_tokens_client_app');
            $t->dropColumn(['client_app', 'client_version', 'client_update']);
        });
    }
};
