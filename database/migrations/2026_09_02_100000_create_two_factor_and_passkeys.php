<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Second factors, and passkeys.
 *
 * Three things a person can prove they are with, beyond a password: a code
 * from an authenticator app, a code sent to their address, and a key their
 * device holds. Plus the recovery codes that are the way back when the phone
 * is in a river.
 *
 * ⚠️ NONE OF IT IS ON `users`, and that is a decision rather than tidiness.
 * `Auth::user()` is a `SELECT *`, so a TOTP secret stored there would be in
 * memory on every authenticated request, in every `dd()`, in every exception
 * report that serialises the model, and in every log line that dumps it. A
 * separate table is read by the two services that need it and by nothing else.
 *
 * ⚠️ AND NONE OF IT CARRIES A TENANT. How somebody proves who they are is a
 * fact about the person, not about a workspace they belong to — the whole
 * tenancy design exists to collapse one person's several memberships onto one
 * user row, and a second factor scoped to one of them would mean signing in
 * worked in one workspace and not another. Recorded in `Rls::UNPROTECTED`
 * with that reason; `SchemaGuardTest` fails the build if a table is unprotected
 * and unexplained.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ------------------------------------------------------- the settings

        Schema::create('two_factor_settings', function (Blueprint $t) {
            // ⚠️ THE USER IS THE KEY, against this repository's "bigint
            // identity primary keys" rule and for the same reason
            // `sso_handoffs` breaks it: there is exactly one of these per
            // person, and a surrogate key with a unique index beside it would
            // be the same guarantee spelled at greater length.
            $t->foreignId('user_id')->primary()->constrained()->cascadeOnDelete();

            // ⚠️ ENCRYPTED AT REST, cast on the model. The secret is a
            // bearer credential: anybody holding it can generate this person's
            // codes for ever, so a database dump must not be a list of them.
            // `text`, not a fixed width — ciphertext is much longer than the
            // 32-character base32 secret it wraps.
            $t->text('totp_secret')->nullable();

            // ⚠️ CONFIRMED, NOT ENABLED. A secret is written when the QR code
            // is shown and this is set only once the person has typed a code
            // it generated — otherwise somebody who scanned nothing, or
            // scanned it wrong, would be locked out on their next sign-in by a
            // factor they never finished setting up.
            $t->timestampTz('totp_confirmed_at')->nullable();

            // ⚠️ THE LAST TIME SLICE A CODE WAS ACCEPTED FOR. TOTP codes are
            // valid for thirty seconds and this application accepts a window
            // either side, so without this a code read over somebody's
            // shoulder — or replayed off a phished page — works a second time
            // for up to ninety seconds. Storing the slice makes every code
            // single-use.
            $t->bigInteger('totp_last_slice')->nullable();

            $t->boolean('email_enabled')->default(false);

            // ⚠️ HASHES, NOT CODES, and one row holds all of them because they
            // are generated, shown and replaced as a set. A used code is
            // removed from the array rather than flagged: what is left is
            // exactly what still works, which is also what the screen counts.
            $t->jsonb('recovery_codes')->nullable();
            $t->timestampTz('recovery_codes_generated_at')->nullable();

            $t->timestampsTz();
        });

        // --------------------------------------------------- the mailed codes

        Schema::create('two_factor_codes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // ⚠️ A HASH. A six-digit code is short enough to brute-force from
            // a database dump in no time at all, but it is also short enough
            // that storing it in the clear means a dump IS the code — and
            // these are live for ten minutes. sha256 rather than bcrypt: see
            // the note on recovery codes in TwoFactorService for why a fast
            // hash is right for a value the server generated at full entropy
            // and wrong for one a person chose.
            $t->char('code_hash', 64);

            $t->timestampTz('expires_at');
            $t->timestampTz('used_at')->nullable();

            // Who asked. Not read by the check — it is here so that a burst of
            // codes from one address is visible afterwards.
            $t->string('ip_address', 45)->nullable();
            $t->string('user_agent', 255)->nullable();

            $t->timestampTz('created_at')->nullable();

            $t->index(['user_id', 'expires_at']);
        });

        // ------------------------------------------------------- the passkeys

        Schema::create('passkeys', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // ⚠️ UNIQUE ACROSS EVERY USER, not per user. A credential id
            // identifies one key on one authenticator; the same id appearing
            // against two accounts would mean one of them is wrong, and
            // discoverable sign-in looks a credential up by this alone —
            // before there is a user to scope it to.
            $t->text('credential_id')->unique();

            // ⚠️ THE WHOLE SOURCE, SERIALISED, rather than a public key column
            // and a counter column of our own. The library's own serializer
            // round-trips a `PublicKeyCredentialSource`, which carries the COSE
            // key, the transports, the AAGUID, the backup flags and the signature
            // counter together — and the counter is REWRITTEN on every
            // successful assertion, so splitting the record would mean keeping
            // two copies of it in step by hand.
            $t->jsonb('source');

            // What the person calls it, and what it is. Display only.
            $t->string('name', 100);
            $t->string('aaguid', 64)->nullable();

            $t->timestampTz('last_used_at')->nullable();
            $t->timestampsTz();

            $t->index('user_id');
        });

        foreach (['two_factor_settings', 'two_factor_codes', 'passkeys'] as $table) {
            if (!array_key_exists($table, Rls::UNPROTECTED)) {
                throw new RuntimeException("{$table} is not accounted for in Rls::UNPROTECTED.");
            }
        }

        // ⚠️ THE REPORTING ROLE READS THESE AND THE PROVISIONING ROLE DOES NOT.
        // Signup creates an account with no second factor; everything here is
        // written afterwards by a signed-in person on the ordinary connection.
        // Reporting is BYPASSRLS and read-only, and "how many accounts have a
        // second factor" is a question somebody will ask.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            foreach (['two_factor_settings', 'two_factor_codes', 'passkeys'] as $table) {
                DB::statement("GRANT SELECT ON {$table} TO {$reporting}");
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('passkeys');
        Schema::dropIfExists('two_factor_codes');
        Schema::dropIfExists('two_factor_settings');
    }
};
