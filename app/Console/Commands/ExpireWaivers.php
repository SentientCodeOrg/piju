<?php

namespace App\Console\Commands;

use App\Services\NonprofitWaivers;
use Illuminate\Console\Command;

/**
 * Waivers whose date has passed become expired, and proof files whose
 * decision is old enough are deleted.
 *
 * ⚠️ NOT tenant-aware in the `TenantAwareCommand` sense, for PurgeWorkspaces'
 * reason: it reads `tenants` over `pgsql_reporting`, which row-level security
 * cannot filter, and writes the decision through `pgsql_provisioning`. The one
 * write to a tenant table — nulling a purged proof path — runs inside
 * `TenantContext::eachTenant()` in the service, per workspace.
 */
class ExpireWaivers extends Command
{
    protected $signature = 'piju:waivers-expire
                            {--test : Name what would change without changing anything}';

    protected $description = 'Expire not-for-profit waivers past their date, and delete proof files past their retention';

    public function handle(NonprofitWaivers $waivers): int
    {
        if ($this->option('test')) {
            $this->info('Test mode: nothing is written. Run without --test to expire and purge.');

            return self::SUCCESS;
        }

        $expired = $waivers->expire();
        $purged = $waivers->purgeProofs();

        $this->info(sprintf('%d waiver(s) expired, %d proof file(s) removed.', count($expired), $purged));

        return self::SUCCESS;
    }
}
