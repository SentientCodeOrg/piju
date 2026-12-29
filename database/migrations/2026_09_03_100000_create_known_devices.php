<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The browsers one person signs in from, and which of them may skip the second
 * factor.
 *
 * ⚠️ ONE TABLE, TWO QUESTIONS, AND THAT IS DELIBERATE. "Where have I signed in
 * from?" and "where am I not asked for a code?" are the same row seen twice: a
 * trusted device the reader does not recognise is the one thing on this screen
 * that means somebody else is inside the account, and a list that showed only
 * the trusted ones would be empty for everybody without a second factor — a
 * whole panel of dead weight for most of the product. `trusted_until` is what
 * separates them, and `null` is the ordinary case.
 *
 * ⚠️ THE COOKIE IS A BEARER TOKEN THAT SKIPS A FACTOR, so what is stored is a
 * sha256 of it and never the token. sha256 rather than bcrypt for the reason
 * `two_factor_codes` gives: the value came out of `random_bytes` at full
 * entropy, so the slow hash buys nothing and would be run on every sign-in,
 * which is the side an attacker controls.
 *
 * ⚠️ THE UNIQUE KEY IS `(user_id, token_hash)` AND NOT `token_hash` ALONE, which
 * is the opposite of what `passkeys.credential_id` and `client_token` do. Those
 * are global because they are looked up BEFORE there is a user; this one is
 * never looked up without one, and one browser shared between a personal and a
 * work account must produce two rows — trusting it for one account may not
 * trust it for the other.
 *
 * ⚠️ NO TENANT, like everything else about how a person proves who they are.
 * The trust check runs before anybody is signed in, so there is no context to
 * scope it to; recorded in `Rls::UNPROTECTED` with that reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('known_devices', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            $t->char('token_hash', 64);

            // ⚠️ TWO COLUMNS RATHER THAN ONE READABLE NAME, because the name is
            // drawn as "Chrome on macOS" and the word between them is English.
            // Composing it here would freeze whichever locale happened to be
            // active when the row was written into a column three locales read.
            // Nullable: a user agent we cannot place is a device with no name,
            // and the view says so in the reader's own language.
            $t->string('browser', 40)->nullable();
            $t->string('platform', 40)->nullable();

            $t->string('user_agent', 255)->nullable();
            $t->string('ip_address', 45)->nullable();

            // ⚠️ NULL IS THE ORDINARY CASE: a device that has signed in and was
            // never told to skip the second factor. A time rather than a flag,
            // because trust has to lapse — and it is fixed when granted rather
            // than rolled forward on use, so thirty days means thirty days and
            // not "thirty days after the last time anybody was on it".
            $t->timestampTz('trusted_until')->nullable();

            // ⚠️ NOT NULL, because the list is ORDERed BY it. Postgres sorts
            // nulls LAST ascending where the ported code assumes first — see
            // AGENTS.md's schema rules.
            $t->timestampTz('last_seen_at');

            $t->timestampsTz();

            $t->unique(['user_id', 'token_hash']);
            $t->index(['user_id', 'last_seen_at']);
        });

        if (!array_key_exists('known_devices', Rls::UNPROTECTED)) {
            throw new RuntimeException('known_devices is not accounted for in Rls::UNPROTECTED.');
        }

        // The same grant the second factors get, for the same reason: "how many
        // people have a trusted device" is a question somebody will ask, and
        // the reporting role is read-only and crosses tenants.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON known_devices TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('known_devices');
    }
};
