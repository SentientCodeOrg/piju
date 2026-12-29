<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The Sign in with Apple refresh token, kept only so a deletion can revoke it.
 *
 * ⚠️ APP STORE GUIDELINE 5.1.1(v): an app offering Sign in with Apple must
 * revoke the person's tokens when the account is deleted, and revocation needs
 * a token Apple issued. `client_id` is the one that issued it — revocation is
 * refused under any other.
 *
 * ⚠️ CATEGORY C, LIKE `google_accounts`: global identity, no `tenant_id`, no
 * `Rls::protect()`. Names a person, so it is in
 * `TaskPurgeService::USER_OWNED_TABLES`; the token is encrypted at rest by
 * {@see \App\Models\AppleGrant}'s cast.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('apple_grants', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('client_id', 191);
            $t->text('refresh_token');
            $t->timestampsTz();

            $t->unique(['user_id', 'client_id'], 'uq_apple_grants_user_client');
        });

        if (!array_key_exists('apple_grants', Rls::UNPROTECTED)) {
            throw new RuntimeException('apple_grants is not accounted for in Rls::UNPROTECTED.');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('apple_grants');
    }
};
