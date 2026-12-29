<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per physical device a person's push notifications should reach.
 *
 * Phase 6 of `dev-docs/2026-08-31-tasks-full-offline-plan.md` ("the phone").
 * This is the registry only — who to push to, and on which channel. Nothing
 * here sends anything; that is a separate, later commit.
 *
 * ⚠️ NO `tenant_id`, AND NO `Rls::protect()`. This is Category C, per
 * `dev-docs/2026-09-01-pijuapp-tenancy-design.md` §4: a device belongs to a
 * person, who spans workspaces. A phone does not stop being that person's
 * phone because they switched org, and scoping it to one tenant would
 * silently stop their notifications the moment they did. Recorded in
 * {@see \App\Support\Tenancy\Rls::UNPROTECTED} with the same argument.
 *
 * ⚠️ `token_id` IS NOT NULL AND CASCADES. A device that no credential stands
 * behind has no revocation story; see the column's own comment below for the
 * hole that nullability opened and why the foreign key, rather than the
 * service sweep, is what closes it.
 *
 * ⚠️ THE UNIQUE INDEX ON `(platform, device_token)` IS GLOBAL — ACROSS ALL
 * USERS — AND THAT IS DELIBERATE, NOT AN OMISSION OF `user_id`. A physical
 * phone has exactly one APNs (or FCM) registration token; that token
 * identifies the DEVICE, not the account currently signed into it. Scoping
 * the uniqueness to `(user_id, platform, device_token)` would let the same
 * physical phone collect one row per person who ever signed in on it — the
 * previous owner's row would sit there for ever, undead, still eligible to
 * receive a push. The global index is what makes
 * {@see \App\Services\Api\PushDevices::register()}'s upsert-and-take-ownership
 * behaviour possible in the first place: see that method's own docblock for
 * why registering MUST move a device rather than duplicate it.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('push_devices', function (Blueprint $table) {
            $table->id();

            // ⚠️ THE PERSON, SOFT-REFERENCED — MATCHING THE OTHER CATEGORY C
            // TABLES (`google_accounts`, `calendar_feeds`, …) IN THIS SCHEMA.
            // A plain `bigInteger`, not `foreignId()->constrained()`: there is
            // no tenant on this table for a foreign key to be scoped by, and
            // the prevailing idiom here is a soft reference swept in the
            // service rather than a hard constraint the database enforces.
            $table->bigInteger('user_id');
            $table->index('user_id', 'idx_push_devices_user');

            // ⚠️ NOT NULL, AND A CASCADING FOREIGN KEY — BECAUSE REVOCATION
            // IS THE WHOLE POINT OF THIS TABLE AND MUST NOT BE SOMETHING A
            // SERVICE CAN FORGET.
            //
            // This column was nullable in the first cut, "because a device
            // may be registered by a session caller with no token yet". That
            // sounded accommodating and quietly opened the exact hole the
            // registry exists to close: `PushDevices::forgetForToken()` sweeps
            // by `token_id`, so a row with NULL there is unreachable by
            // `DeviceTokens::revoke()`. A lost phone whose registration
            // predated its token would keep receiving task titles on its lock
            // screen after the owner revoked it in the UI and was told it was
            // gone — which is verbatim the failure the service's own docblock
            // promises to prevent.
            //
            // So a push registration is now tied to the credential it will be
            // pushed through, and the DATABASE enforces the purge: deleting a
            // token deletes its devices, whether that delete came from
            // `revoke()`, from `revokeAll()`, from Sanctum's own
            // `sanctum:prune-expired`, or from a path nobody has written yet.
            // The service still sweeps explicitly — belt and braces, and it
            // keeps the intent legible at the call site — but the guarantee
            // no longer depends on remembering to.
            //
            // ⚠️ AND AN EXPIRED TOKEN TAKING ITS DEVICE WITH IT IS CORRECT,
            // not collateral damage: a token that can no longer authenticate
            // cannot be used to re-register, so its device row is already
            // dead. Better deleted than left as a live push target nothing
            // can revoke.
            $table->foreignId('token_id')
                ->constrained('personal_access_tokens')
                ->cascadeOnDelete();

            // ⚠️ THE INDEX IS SEPARATE, AND POSTGRES WILL NOT ADD IT FOR YOU.
            // A foreign key indexes the REFERENCED side — `personal_access_tokens.id`
            // is already a primary key — and leaves the referencing column
            // bare. Without this, both `PushDevices::forgetForToken()` and the
            // ON DELETE CASCADE itself scan the whole table: deleting one
            // token means a sequential scan to find its devices, and
            // `revokeAll()` on somebody holding the full twenty tokens means
            // twenty of them. Verified missing by reading `\d push_devices`
            // after the FK replaced an earlier hand-written index — the
            // migration read as though it still had one.
            $table->index('token_id', 'idx_push_devices_token');

            // 'apns' or 'fcm' — see PushDevices::PLATFORMS. Long enough for
            // either name with room to spare; refused outside the const by
            // the service, not by a database check constraint, matching how
            // DeviceTokens::ABILITIES is enforced in code rather than SQL.
            $table->string('platform', 16);

            // The APNs/FCM registration token. 512 is generous: an FCM token
            // is typically a few hundred characters and has no documented
            // hard ceiling.
            $table->string('device_token', 512);

            $table->timestampTz('last_seen_at')->nullable();
            $table->timestampTz('created_at')->nullable();
            $table->timestampTz('updated_at')->nullable();

            // ⚠️ LOAD-BEARING — see the class docblock. GLOBAL across every
            // user, not per-user: this is what lets register() find and take
            // over an existing row for the same physical device rather than
            // insert a second one.
            $table->unique(['platform', 'device_token'], 'uq_push_devices_platform_token');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('push_devices');
    }
};
