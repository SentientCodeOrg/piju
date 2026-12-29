<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One row per signed OTA update or rollback directive — Phase 2 of
 * dev-docs/2026-09-25-phone-ota-updates.md.
 *
 * ⚠️ UNPROTECTED, LIKE `system_settings`. It holds a product artefact, not
 * tenant data — a phone with no session and no tenant context is exactly
 * who reads it (see `Rls::UNPROTECTED['ota_updates']`). It names a git sha,
 * never a user id, so `PurgeMapGuardTest` needs no entry for it.
 *
 * `body` and `signature` are the exact bytes signed on the Mac — decision 7
 * — so the server never re-serializes or re-signs them. The unique index on
 * `commit_time DESC` per (platform, runtime_version) is what "the newest row
 * wins" (decision 92 in the protocol surface) turns into a plain query.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ota_updates', function (Blueprint $t) {
            $t->id();
            $t->uuid('update_id')->unique();
            $t->string('kind');
            $t->string('platform');
            $t->string('runtime_version');
            $t->timestampTz('commit_time');
            $t->text('body');
            $t->text('signature');
            $t->text('keyid');
            $t->string('git_sha')->nullable();
            $t->timestampTz('published_at')->useCurrent();
        });

        // DESC on commit_time, verbatim per the plan's protocol surface — "the
        // newest row for (platform, runtime_version) by commit_time" is this
        // index read forward rather than a plain ascending one read backward.
        DB::statement(
            'CREATE INDEX idx_ota_updates_selection ON ota_updates (platform, runtime_version, commit_time DESC)'
        );

        DB::statement("ALTER TABLE ota_updates ADD CONSTRAINT ota_updates_kind_check CHECK (kind IN ('update', 'rollback_embedded'))");
        DB::statement("ALTER TABLE ota_updates ADD CONSTRAINT ota_updates_platform_check CHECK (platform IN ('ios', 'android'))");

        DB::statement('ALTER TABLE ota_updates ALTER COLUMN kind SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN platform SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN runtime_version SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN commit_time SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN body SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN signature SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN keyid SET NOT NULL');
        DB::statement('ALTER TABLE ota_updates ALTER COLUMN published_at SET NOT NULL');

        // ⚠️ NO Rls::protect() — this table is deliberately unprotected. See
        // the class docblock and Rls::UNPROTECTED['ota_updates'].
    }

    public function down(): void
    {
        Schema::dropIfExists('ota_updates');
    }
};
