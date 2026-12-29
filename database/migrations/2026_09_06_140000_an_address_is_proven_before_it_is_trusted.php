<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * An address is proven before it is trusted.
 *
 * `users.email_verified_at` has existed since the first migration and nothing
 * has ever written it. This table is what writes it: one row per outstanding
 * link, hashed, single-use, with an expiry.
 *
 * ⚠️ NOT A SIGNED URL, AND THE HOST SPLIT IS WHY.
 * `URL::temporarySignedRoute()` signs the absolute URL it builds from
 * `APP_URL` — the application host — and this link is served from `AUTH_HOST`.
 * The signature would be computed over one name and validated against another,
 * so it would never pass; and `absolute: false` plus `signed:relative`, the fix
 * that is reached for next, throws away the host binding that made a signature
 * worth having. `password_reset_tokens` and `invitations` already have the
 * right shape for this product, and this is a third of the same.
 *
 * ⚠️ NO `tenant_id`, ACCOUNTED FOR IN `Rls::UNPROTECTED` BESIDE `users`. A
 * person proves an address, not an address per workspace — the row belongs to
 * the same global identity `users` does. The check below fails the migration
 * rather than trusting that somebody remembered.
 *
 * ⚠️ THE ADDRESS IS ON THE ROW RATHER THAN READ OFF `users`, WHICH IS WHAT
 * MAKES THE TWO PURPOSES ONE TABLE. A signup proves the address already on the
 * account; a change proves one that is NOT on it yet and must not be written
 * there until the link is opened — so the address being proven lives here and
 * `users.email` is only touched when a `change` row is consumed. That is what
 * lets the old address keep signing in while a change is pending.
 *
 * ⚠️ `user_id` CASCADES, WHICH IS HOW ERASURE REACHES THIS TABLE — AND HOW
 * FAR THAT CLAIM GOES. `PurgeMapGuardTest` walks every `bigint` column in the
 * schema whose NAME says it holds a person, and accepts a real
 * `on delete cascade` from `users` as one of the four ways such a column may
 * be accounted for; `user_id` is that column, and the cascade is why erasing
 * an account takes this row with it. `email` is not something the guard has
 * an opinion about, twice over or otherwise: it is a `varchar`, the guard
 * never reads a `varchar` column at all, and there is no world in which it
 * "covers" an address. The address is erased anyway, as a side effect of the
 * whole row going — the cascade guarantees that on its own, before the guard
 * ever runs, and the guard's own accounting is only ever about `user_id`.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!array_key_exists('email_verifications', Rls::UNPROTECTED)) {
            throw new RuntimeException('email_verifications is not accounted for in Rls::UNPROTECTED.');
        }

        Schema::create('email_verifications', function (Blueprint $t): void {
            $t->id();

            // ⚠️ A REAL FOREIGN KEY WITH A CASCADE, which is rare in this
            // schema and deliberate here: the rows are worthless without the
            // account, and the cascade is what an erasure walks (see the
            // docblock). Category D's "soft reference" rule is about tenant
            // data a package may ship without its host; this is identity.
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();

            // The address being proven. The account's own for a signup, the
            // WANTED one for a change — see the docblock.
            $t->string('email', 191);

            // 'signup' or 'change'. `EmailConfirmations::SIGNUP` / `::CHANGE`.
            $t->string('purpose', 16);

            // sha256 of the token in the link. The token itself is shown once,
            // in one mail, and is never stored — the same bargain
            // `invitations.token_hash` makes.
            $t->char('token_hash', 64)->unique();

            $t->timestampTz('created_at');
            $t->timestampTz('expires_at');

            // Null while the link is live. Set — never deleted — so a second
            // click can be told "already used" rather than "never existed",
            // which are different sentences to somebody who clicked twice.
            $t->timestampTz('consumed_at')->nullable();

            // The live-row lookup: "has this person got an outstanding change".
            $t->index(['user_id', 'purpose']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_verifications');
    }
};
