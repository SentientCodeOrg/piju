<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * An invitation into a workspace: the general way in.
 *
 * Until this, the only way into a workspace was to have been imported into
 * it, or to sign in through the Sentient OS instance that IS it. An admin of an
 * workspace mints a link here; whoever opens it while signed in — or after
 * registering — becomes a member, with the role the link carries.
 *
 * ⚠️ THE TOKEN IS STORED HASHED. The link carries the raw token, once, to the
 * person it was sent to; a row here cannot be turned back into a link, so a
 * read of this table is not a way into every workspace on it.
 *
 * ⚠️ TENANT-SCOPED, AND ACCEPTED THROUGH THE PROVISIONING ROLE. The admin who
 * mints it is a member and reads it through the policies like anything else
 * of the workspace's. The person accepting it is, by definition, NOT yet a
 * member — through the application role the row is invisible to them — so
 * the accept path reads and updates it as `piju_provisioning`, the role that
 * writes the membership itself. Same shape as signup, for the same reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invitations', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('token_hash', 64)->unique('uq_invitations_token');
            // admin | member — the tenant role the acceptor gets.
            $t->string('role', 16);
            // Restricts who may accept, when set: the address must match.
            $t->string('email', 190)->nullable();
            $t->bigInteger('created_by');
            $t->timestampTz('expires_at');
            $t->bigInteger('accepted_by')->nullable();
            $t->timestampTz('accepted_at')->nullable();
            $t->timestampTz('created_at')->useCurrent();
        });

        Rls::protect('invitations');

        $provisioning = config('database.connections.pgsql_provisioning.username');
        if ($provisioning) {
            DB::statement("GRANT SELECT, UPDATE ON invitations TO {$provisioning}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('invitations');
    }
};
