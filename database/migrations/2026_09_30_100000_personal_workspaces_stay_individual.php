<?php

use App\Support\Tenancy\Plans;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A personal workspace is one person's own, so it stays on the Individual plan.
 *
 * ⚠️ `pgsql_provisioning` WRITES, because `tenants` is FORCE-RLS and a
 * migration has no `app.tenant_ids`: through the request connection the UPDATE
 * would match nothing and report success. `pgsql_reporting` READS `teams`,
 * which the provisioning role holds no grant on.
 *
 * A personal workspace that already has a team is left alone rather than
 * stripped of a limit it is using.
 */
return new class extends Migration
{
    public function up(): void
    {
        $withTeams = DB::connection('pgsql_reporting')->table('teams')->distinct()->pluck('tenant_id')->all();
        $limits = Plans::limits(Plans::INDIVIDUAL);

        DB::connection('pgsql_provisioning')->table('tenants')
            ->whereNotNull('personal_for_user_id')
            ->where('plan', '<>', Plans::INDIVIDUAL)
            ->whereNotIn('id', $withTeams)
            ->update([
                'plan' => Plans::INDIVIDUAL,
                'max_teams' => $limits['max_teams'],
                'max_admins' => $limits['max_admins'],
                'updated_at' => now(),
            ]);
    }

    /** Irreversible: the plans the rows were on are not recorded. */
    public function down(): void
    {
    }
};
