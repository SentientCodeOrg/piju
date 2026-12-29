<?php

namespace App\Console\Commands;

use App\Services\NonprofitWaivers;
use Illuminate\Console\Command;

/**
 * Tell the admins of a waived workspace, once, that renewal is due.
 *
 * ⚠️ NOT tenant-aware in the `TenantAwareCommand` sense — see ExpireWaivers.
 * Reads `tenants` over `pgsql_reporting`, writes `waiver_reminded_at` through
 * `pgsql_provisioning`.
 */
class RemindWaivers extends Command
{
    protected $signature = 'piju:waivers-remind';

    protected $description = 'Remind the admins of a waived workspace that the waiver is about to run out';

    public function handle(NonprofitWaivers $waivers): int
    {
        $reminded = $waivers->remind();

        $this->info(sprintf('%d workspace(s) reminded.', count($reminded)));

        return self::SUCCESS;
    }
}
