<?php
/**
 * Sync Calendar Subscriptions Command
 *
 * Refills the cache My Tasks draws subscribed calendars from — the `.ics`
 * addresses staff pasted, as opposed to the Google accounts they connected.
 * Runs every fifteen minutes (see routes/console.php).
 *
 * ⚠️ THIS IS THE ONLY THING THAT FETCHES THEM. A page render never does: these
 * are addresses on the open internet, and one slow provider would hang My Tasks
 * for everybody who has subscribed to anything.
 *
 * ⚠️ ONE SUBSCRIPTION'S FAILURE IS NOT THE RUN'S. A provider that rotated an
 * address answers 404 for ever; that must not stop the other forty
 * subscriptions from refreshing.
 *
 * Usage:
 *   php artisan tasks:sync-calendar-subscriptions
 *   php artisan tasks:sync-calendar-subscriptions --id=7
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Models\CalendarSubscription;
use App\Services\Subscriptions\SubscriptionSync;
use Illuminate\Console\Command;
use Throwable;

class SyncCalendarSubscriptions extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:sync-calendar-subscriptions
                            {--id= : Refresh one subscription only}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Refresh the cached events of the calendars staff subscribed to';

    /**
     * Execute the console command.
     *
     * @param SubscriptionSync $sync
     * @return int
     */
    public function handle(SubscriptionSync $sync): int
    {
        $only = $this->option('id');

        if ($only !== null) {
            return $this->syncOne($sync, (int) $only);
        }

        $summary = $sync->syncAll();

        $this->info(sprintf(
            'Checked %d subscription(s): %d unchanged, %d event(s) cached, %d failed.',
            $summary['subscriptions'],
            $summary['unchanged'],
            $summary['events'],
            $summary['failed']
        ));

        // ⚠️ STILL ZERO WITH FAILURES IN IT. They are recorded on the rows and
        // shown to the readers they belong to; a non-zero exit would put one
        // dead address into the instance's cron mail every fifteen minutes
        // until somebody noticed, which is how a scheduler's output stops being
        // read at all.
        return 0;
    }

    /**
     * Refresh one subscription, for somebody who is watching.
     *
     * @param SubscriptionSync $sync
     * @param int $id
     * @return int
     */
    private function syncOne(SubscriptionSync $sync, int $id): int
    {
        /** @var CalendarSubscription|null $row */
        $row = CalendarSubscription::query()->find($id);

        if (!$row instanceof CalendarSubscription) {
            $this->error(sprintf('No subscription %d.', $id));

            return 1;
        }

        try {
            $count = $sync->sync($row);

            $this->info($count === null
                ? sprintf('"%s" is unchanged.', $row->name)
                : sprintf('%d event(s) cached for "%s".', $count, $row->name));

            return 0;
        } catch (Throwable $e) {
            // ⚠️ NON-ZERO HERE, unlike the sweep: this form was asked for by
            // hand about one row, so the caller wants to know it did not work.
            $this->error($e->getMessage());

            return 1;
        }
    }
}
