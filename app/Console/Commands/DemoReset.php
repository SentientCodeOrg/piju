<?php

/**
 * Demo Reset Command
 *
 * Wipes the shared demo account and reseeds it. Scheduled every 30 minutes;
 * unless `piju.demo` is configured it only locks the account.
 *
 * ⚠️ IT DOES NOT EXTEND `TenantAwareCommand`, for the reason
 * {@see PurgeWorkspaces} gives. It never sweeps tenants: it reads the demo's
 * workspace ids over `pgsql_reporting`, deletes only through
 * {@see \App\Services\WorkspaceDeletion::purge()} (which applies the right
 * context and proves the row gone), and proves the whole reset over the same
 * reader before it reopens the account.
 *
 * Usage:
 *   php artisan piju:demo-reset
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D5
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\Demo\DemoAccount;
use App\Support\Demo;
use Carbon\CarbonInterval;
use Illuminate\Console\Command;
use Illuminate\Contracts\Console\Isolatable;
use Throwable;

/**
 * ⚠️ ISOLATED BY DEFAULT. `withoutOverlapping()` guards only scheduler runs; a
 * run by hand overlapping one would wipe the other's half-seeded workspaces.
 */
class DemoReset extends Command implements Isolatable
{
    /** @var bool */
    protected $isolated = true;

    /**
     * @var string
     */
    protected $signature = 'piju:demo-reset';

    /**
     * @var string
     */
    protected $description = 'Wipe the shared demo account and reseed it';

    /**
     * @param DemoAccount $demo
     * @return int
     */
    public function handle(DemoAccount $demo): int
    {
        if (!Demo::enabled()) {
            // ⚠️ OFF LOCKS THE ACCOUNT; see DemoAccount::lockRecorded().
            $id = $demo->lockRecorded();
            $this->info($id === null ? 'Demo account is off.' : "Demo account is off; #{$id} is locked.");

            return self::SUCCESS;
        }

        try {
            $done = $demo->reset();
        } catch (Throwable $e) {
            // ⚠️ THE DEMO STAYS LOCKED. Only the last step opens it, so a run
            // that throws leaves the sign-in box saying "resetting" and the
            // next run starts again from step 1.
            $this->error('Demo reset FAILED — ' . $e->getMessage());

            return self::FAILURE;
        }

        $this->info(sprintf(
            'Demo reset: removed %d workspace(s), seeded #%d and #%d — %s.',
            count($done['removed']),
            $done['team'],
            $done['personal'],
            collect($done['seeded'])->map(fn (int $n, string $what): string => "{$n} {$what}")->implode(', ')
        ));

        return self::SUCCESS;
    }

    /** As `withoutOverlapping(25)`: a run killed outright frees the next-but-one tick. */
    public function isolationLockExpiresAt(): CarbonInterval
    {
        return CarbonInterval::minutes(25);
    }
}
