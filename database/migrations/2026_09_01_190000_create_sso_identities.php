<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Identities from an external sign-in, and the replay guard for their handoffs.
 *
 * Each Sentient OS instance is an identity provider for its own staff — three
 * instances, three providers, not one. A person can hold an identity at each,
 * and the whole point of the tenancy design is that those collapse to ONE user
 * row with several memberships.
 */
return new class extends Migration
{
    public function up(): void
    {
        // The tenant an incoming provider signs people into.
        //
        // ⚠️ A COLUMN, NOT A NAME LOOKUP. Matching the tenant by name would
        // make renaming a workspace in the UI silently start a second one
        // on the next SSO arrival, and the two would look identical in every
        // list.
        Schema::table('tenants', function (Blueprint $t) {
            $t->string('sso_provider', 64)->nullable()->unique();
        });

        Schema::create('identities', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();

            // The provider slug, and the subject AS THAT PROVIDER KNOWS IT.
            //
            // ⚠️ THE SUBJECT IS THE IDENTITY. THE EMAIL IS NEVER THE IDENTITY.
            // Matching an arrival to an existing user by address would mean
            // that anybody who can set an email at any one instance can take
            // over the account it matches — and the four rows this exists to
            // unify do not share an address anyway.
            $t->string('provider', 64);
            $t->string('subject', 191);

            // Kept for display and for the linking flow to show what is being
            // attached. Never read to decide WHO somebody is.
            $t->string('email', 191)->nullable();
            $t->string('display_name', 191)->nullable();

            $t->timestampTz('last_seen_at')->nullable();
            $t->timestampsTz();

            $t->unique(['provider', 'subject']);
        });

        // ⚠️ THE PRIMARY KEY IS THE TOKEN ID, deliberately against this
        // repository's "bigint identity primary keys" rule. The row exists to
        // make a second presentation of the same handoff fail, and the only
        // thing that can enforce that is a unique constraint on the id the
        // provider minted. A surrogate key with a unique index beside it would
        // be the same guarantee spelled at greater length.
        Schema::create('sso_handoffs', function (Blueprint $t) {
            $t->string('jti', 64)->primary();
            $t->string('provider', 64);
            $t->timestampTz('expires_at');
            $t->timestampTz('created_at')->nullable();

            $t->index('expires_at');
        });

        // Neither table carries a tenant. Recorded in Rls::UNPROTECTED with the
        // reason; SchemaGuardTest fails the build if a table is unprotected and
        // unexplained.
        foreach (['identities', 'sso_handoffs'] as $table) {
            if (!array_key_exists($table, Rls::UNPROTECTED)) {
                throw new RuntimeException("{$table} is not accounted for in Rls::UNPROTECTED.");
            }
        }

        // The provisioning role creates users at SSO arrival, so it needs the
        // identity row that goes with them. Reporting reads everything.
        $provisioning = config('database.connections.pgsql_provisioning.username');
        if (is_string($provisioning) && $provisioning !== '') {
            DB::statement("GRANT SELECT, INSERT, UPDATE ON identities TO {$provisioning}");
            DB::statement("GRANT SELECT, UPDATE ON tenants TO {$provisioning}");
            DB::statement("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {$provisioning}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('sso_handoffs');
        Schema::dropIfExists('identities');
        Schema::table('tenants', function (Blueprint $t) {
            $t->dropColumn('sso_provider');
        });
    }
};
