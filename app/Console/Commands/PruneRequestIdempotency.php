<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Removes rows from `request_idempotency` older than the retention window.
 *
 * ⚠️ WHY THIS EXISTS AT ALL: the table takes one row per replayable write and
 * nothing ever deleted one. Its whole purpose expires — a key is interesting
 * only for as long as a client might still present it, and the offline outbox
 * gives up on an entry after twelve attempts. What it cannot bound is the wall
 * clock: a queue on a laptop closed on Friday is presented on Monday.
 *
 * ⚠️ THE WINDOW IS A CORRECTNESS SETTING, NOT A DISK ONE. Pruning a key the
 * client may still send un-protects that write: the replay would find no row,
 * claim the key afresh and execute a second time. Seven days is chosen against
 * a closed laptop and a long weekend, and shortening it trades safety for rows.
 *
 * ⚠️ AND IT IS A PLAIN Command, NOT A {@see \App\Console\TenantAwareCommand},
 * WHICH IS THE EXCEPTION RATHER THAN AN OVERSIGHT. That base exists because a
 * command reading tenant-scoped rows with no context reads NOTHING and reports
 * success. This table has no `tenant_id` and no policy — deliberately, see
 * {@see \App\Support\Tenancy\Rls::UNPROTECTED} — so there is no context for it
 * to be missing, and `assertNotBlind()` has nothing to compare against. It also
 * must NOT run per tenant: a key belongs to a person, who spans workspaces,
 * and looping the tenants would delete each row once per tenant they belong to
 * and report the count several times over.
 *
 * Usage:
 *   php artisan requests:prune-idempotency --test
 *   php artisan requests:prune-idempotency
 *   php artisan requests:prune-idempotency --days=30
 */
class PruneRequestIdempotency extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'requests:prune-idempotency
                            {--days=7 : Keep rows younger than this many days}
                            {--test : Count what would go, delete nothing}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Delete expired idempotency keys for replayable writes';

    /**
     * Execute the console command.
     *
     * @return int
     */
    public function handle(): int
    {
        // A deploy that has not migrated yet is not a failure — the scheduler
        // runs the moment this command ships, and a missing table would put a
        // red line in the log every night until the migration lands.
        if (!Schema::hasTable('request_idempotency')) {
            $this->info('request_idempotency does not exist yet — nothing to prune.');

            return self::SUCCESS;
        }

        $days = max(1, (int) $this->option('days'));
        $cutoff = now()->subDays($days);

        $expired = DB::table('request_idempotency')->where('created_at', '<', $cutoff);

        if ($this->option('test')) {
            $this->info(sprintf('%d row(s) older than %d day(s) would be deleted.', $expired->count(), $days));

            return self::SUCCESS;
        }

        $deleted = $expired->delete();

        $this->info(sprintf('Deleted %d idempotency key(s) older than %d day(s).', $deleted, $days));

        return self::SUCCESS;
    }
}
