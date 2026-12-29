<?php
/**
 * Send Batched Task Notifications Command
 *
 * Turns each reader's pile of held notifications into one message.
 *
 * ⚠️ HOURLY, AND THAT IS THE PROMISE THE SETTINGS SCREEN MAKES. "Batched
 * notifications arrive on the hour" is something a reader can predict without a
 * second setting to tune; a per-admin interval would be a number nobody has a
 * basis for choosing. The consequence is that a notification held at 10:59
 * waits a minute and one held at 11:01 waits an hour, which is the honest cost
 * of a fixed sweep and is stated on the screen.
 *
 * ⚠️ IT RESPECTS QUIET HOURS AND NOTHING ELSE DOES, for that item. A held
 * notification was never given a queue delay — see TaskNotifier::heldForLater()
 * — precisely so the two mechanisms do not stack and turn "you will hear at
 * 08:00" into 09:00. A reader inside their window is skipped entirely and their
 * pile is left for the next sweep.
 *
 * ⚠️ ONE READER AT A TIME, AND A FAILURE COSTS ONLY THEIRS. A single query for
 * the whole instance would hold every backlog in memory for the length of the
 * run, and one bad row would take everybody's mail with it.
 *
 * Usage:
 *   php artisan tasks:send-batched-notifications
 *   php artisan tasks:send-batched-notifications --test
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Jobs\SendBatchedTaskNotificationEmail;
use App\Services\QuietHours;
use App\Services\TaskNotificationBatch;
use App\Services\TaskNotificationPreferences;
use Throwable;

class SendBatchedTaskNotifications extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:send-batched-notifications
                            {--test : Report what would be sent without sending or clearing anything}';

    /**
     * The held notifications waiting to be summarised live in `alert_batches`
     * — blind here and every reader's backlog looks empty, so the sweep sends
     * nothing and calls it done.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['alert_batches'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Send each admin their held task notifications as one message';

    /**
     * Execute the console command.
     *
     * @param TaskNotificationBatch $batches
     * @param TaskNotificationPreferences $preferences
     * @return int
     */
    public function handle(TaskNotificationBatch $batches, TaskNotificationPreferences $preferences): int
    {
        // ⚠️ THE EXIT CODE NOW COMES FROM eachTenant(), NOT A LITERAL HERE.
        // `self::SUCCESS` reads better and phpstan cannot resolve it here — the
        // constant comes from Symfony's Command through Laravel's, and the gate
        // reports it as undefined. `tasks:send-reminders` returns 0 for the
        // same reason.
        return $this->eachTenant(function (object $tenant) use ($batches, $preferences): void {
            $this->line(sprintf('— %s', $tenant->name));
            $this->sendBatchFor($batches, $preferences);
        });
    }

    /**
     * Send one workspace's held task notifications as batched summaries.
     *
     * @param TaskNotificationBatch $batches
     * @param TaskNotificationPreferences $preferences
     * @return void
     */
    private function sendBatchFor(TaskNotificationBatch $batches, TaskNotificationPreferences $preferences): void
    {
        $testMode = (bool) $this->option('test');

        if ($testMode) {
            $this->warn('TEST MODE: nothing is sent and nothing is cleared.');
        }

        $sent = 0;
        $held = 0;

        foreach ($batches->waiting() as $adminId) {
            $items = $batches->itemsFor($adminId);

            if ($items === []) {
                continue;
            }

            // ⚠️ THE WINDOW IS CHECKED HERE AND NOT AT HOLD TIME, because the
            // question is "may this leave NOW" and the answer changes between
            // the comment and the sweep. Left alone entirely: the pile is not
            // partially sent, because half a summary is a summary that lies
            // about being one.
            if (QuietHours::releaseAt($preferences->quietHours($adminId)) !== null) {
                $held++;
                $this->line(sprintf('admin %d: inside their quiet hours, %d item(s) left', $adminId, count($items)));
                continue;
            }

            $summarised = array_slice($items, 0, TaskNotificationBatch::MAX_ITEMS);
            $alsoWaiting = count($items) - count($summarised);

            $this->line(sprintf(
                'admin %d: %d item(s)%s',
                $adminId,
                count($summarised),
                $alsoWaiting > 0 ? sprintf(' (+%d over the cap, left for the next sweep)', $alsoWaiting) : ''
            ));

            if ($testMode) {
                continue;
            }

            try {
                // ⚠️ QUEUED FIRST, CLEARED SECOND. A queue that will not accept
                // the job leaves the pile untouched and the next sweep tries
                // again; clearing first would lose the news outright. The
                // reverse risk — a duplicate summary if the delete fails — is
                // the one worth taking.
                dispatch(new SendBatchedTaskNotificationEmail(
                    $adminId,
                    array_map(static fn (object $row): array => [
                        'space_id' => (int) $row->space_id,
                        'event' => (string) $row->event,
                        'task_id' => $row->task_id === null ? null : (int) $row->task_id,
                        'subject_line' => (string) $row->subject_line,
                        'actor_name' => (string) ($row->actor_name ?? ''),
                        'link_path' => $row->link_path === null ? null : (string) $row->link_path,
                    ], $summarised),
                    // ⚠️ ONLY WHAT THIS SWEEP LEAVES BEHIND. The next sweep
                    // sends them for real, so the sentence in the mail is "and
                    // more are waiting", never "and more were dropped".
                    $alsoWaiting
                ))->onQueue('notifications');
            } catch (Throwable $e) {
                $this->error(sprintf('admin %d: could not queue the summary — %s', $adminId, $e->getMessage()));
                continue;
            }

            $batches->forget(array_map(static fn (object $row): int => (int) $row->id, $summarised));
            $sent++;
        }

        $this->info(sprintf('%d summary/summaries queued, %d reader(s) still in their quiet hours.', $sent, $held));
    }
}
