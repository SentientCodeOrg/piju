<?php
/**
 * Sync Google Calendars Command
 *
 * Refills the cache My Tasks draws Google events from. Runs every fifteen
 * minutes (see routes/console.php).
 *
 * ⚠️ THIS IS THE ONLY THING THAT TALKS TO GOOGLE ON A SCHEDULE. A page render
 * never does: a third-party HTTP call on the hot path of the product's busiest
 * screen would hang My Tasks for everybody who has connected the moment Google
 * is slow.
 *
 * ⚠️ ONE ACCOUNT'S FAILURE IS NOT THE RUN'S. A grant one reader revoked in
 * their own Google settings must not stop the other eleven from refreshing —
 * {@see \App\Services\Google\GoogleCalendarSync::syncAll()} records the
 * reason on the row and carries on.
 *
 * Usage:
 *   php artisan tasks:sync-google-calendars
 *   php artisan tasks:sync-google-calendars --admin=42
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\Google\GoogleCalendarConnection;
use App\Services\Google\GoogleCalendarSettings;
use App\Services\Google\GoogleCalendarSync;
use Illuminate\Console\Command;
use Throwable;

class SyncGoogleCalendars extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:sync-google-calendars
                            {--admin= : Refresh one admin\'s account only}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Refresh the cached Google Calendar events drawn on My Tasks';

    /**
     * Execute the console command.
     *
     * @param GoogleCalendarSync $sync
     * @param GoogleCalendarConnection $connection
     * @return int
     */
    public function handle(GoogleCalendarSync $sync, GoogleCalendarConnection $connection): int
    {
        // ⚠️ NOT AN ERROR. An instance whose superadmin has never set up an
        // OAuth client is a supported instance, and the scheduler runs this on
        // all three of them — a non-zero exit here would be a failing cron on
        // two instances for ever.
        if (!GoogleCalendarSettings::isConfigured()) {
            $this->line('No Google client configured on this instance; nothing to sync.');

            return 0;
        }

        $only = $this->option('admin');

        if ($only !== null) {
            return $this->syncOne($sync, $connection, (int) $only);
        }

        $summary = $sync->syncAll();

        $this->info(sprintf(
            'Synced %d account(s), %d event(s) cached, %d failed.',
            $summary['accounts'],
            $summary['events'],
            $summary['failed']
        ));

        // ⚠️ STILL ZERO WITH FAILURES IN IT. The failures are recorded on the
        // rows and shown to the readers they belong to; a non-zero exit would
        // put one revoked grant into the instance's cron mail every fifteen
        // minutes until somebody noticed, which is how a scheduler's output
        // stops being read.
        return 0;
    }

    /**
     * Refresh EVERY account this admin has attached.
     *
     * ⚠️ NOT "sync the first one and call it done" — the reason
     * `GoogleCalendarConnection::forAdmin()` does not exist any more. A reader
     * who connected a work inbox and a personal one asked for this exact
     * command to check both, not to be told it worked while the second was
     * quietly left stale.
     *
     * ⚠️ NON-ZERO ON ANY FAILURE HERE, unlike the sweep above: this form was
     * asked for by hand about one admin, so the caller is watching and wants
     * to know when even one of several accounts did not work.
     *
     * @param GoogleCalendarSync $sync
     * @param GoogleCalendarConnection $connection
     * @param int $adminId
     * @return int
     */
    private function syncOne(GoogleCalendarSync $sync, GoogleCalendarConnection $connection, int $adminId): int
    {
        $accounts = $connection->allForAdmin($adminId);

        if ($accounts->isEmpty()) {
            $this->error(sprintf('User %d has no Google account attached.', $adminId));

            return 1;
        }

        $failed = false;

        foreach ($accounts as $account) {
            $label = $account->account_email !== '' ? $account->account_email : sprintf('account %d', $account->id);

            try {
                $count = $sync->syncAccount($account);
                $this->info(sprintf('%s: %d event(s) cached.', $label, $count));
            } catch (Throwable $e) {
                // ⚠️ ONE ACCOUNT'S FAILURE DOES NOT STOP THE OTHERS — the
                // sweep's own rule, held to here too now that one admin can
                // have several — but it DOES flip this command's exit code.
                $failed = true;
                $this->error(sprintf('%s: %s', $label, $e->getMessage()));
            }
        }

        return $failed ? 1 : 0;
    }
}
