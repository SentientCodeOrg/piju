<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * An invitee may decline: the acceptor's role gains DELETE on `invitations`.
 *
 * ⚠️ THE INVITEE IS NOT A MEMBER, so through the request connection the row is
 * invisible to them and a DELETE would report `DELETE 0`. Declining runs as
 * `piju_provisioning` (BYPASSRLS) like accepting does, and
 * {@see \App\Services\Invitations::declineAddressedTo()} names the address and
 * the proven gate in the query itself.
 */
return new class extends Migration
{
    public function up(): void
    {
        $provisioning = config('database.connections.pgsql_provisioning.username');
        if ($provisioning) {
            DB::statement("GRANT DELETE ON invitations TO {$provisioning}");
        }
    }

    public function down(): void
    {
        $provisioning = config('database.connections.pgsql_provisioning.username');
        if ($provisioning) {
            DB::statement("REVOKE DELETE ON invitations FROM {$provisioning}");
        }
    }
};
