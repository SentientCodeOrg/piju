<?php
/**
 * Purge Task Events Command
 *
 * Forgets what happened longer ago than the product remembers.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md, phase 7.
 *
 * ⚠️ WHY THIS EXISTS: `task_events` is the one table in this product that only
 * ever grows. Every create, move, comment, completion, deadline change and
 * access grant since the product shipped is a row in it, and until this ran
 * nothing had ever removed one.
 *
 * ⚠️ IT PRUNES THE DRAWER'S TIMELINE AS WELL AS THE ACTIVITY PAGE. They are the
 * same rows. A task worked on for longer than the window shows its history back
 * to the cutoff and nothing before it — which is the trade a bounded table asks
 * for, and the reason the window is a year rather than a month.
 *
 * ⚠️ THE ROW THAT SAYS A THING BEGAN IS NEVER REMOVED, at any age. A timeline
 * whose first line is "moved it to Doing" reads as data loss rather than as a
 * retention window.
 *
 * Usage:
 *   php artisan tasks:purge-events --test
 *   php artisan tasks:purge-events
 *   php artisan tasks:purge-events --days=730 --limit=200000
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Services\TaskPurgeService;

class PurgeTaskEvents extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:purge-events
                            {--test : Report what would go without deleting anything}
                            {--days= : Retention window in days, overriding tasks.event_retention_days}
                            {--limit= : Largest number of rows to remove in this run}';

    /**
     * `activity` is what the driving query actually deletes from — blind here
     * and a real backlog looks exactly like a table that was already tidy.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['activity', 'note_versions'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Remove task history older than the retention window, keeping every "created" row';

    /**
     * Execute the console command.
     *
     * @param TaskPurgeService $purge
     * @return int
     */
    public function handle(TaskPurgeService $purge): int
    {
        // ⚠️ THE EXIT CODE NOW COMES FROM eachTenant(), NOT A BARE 0 — PHPStan
        // at this level cannot see Command's constants, every older command
        // using them has an "Access to undefined constant" line in
        // phpstan-baseline.neon, and there is no reason to add another.
        return $this->eachTenant(function (object $tenant) use ($purge): void {
            $this->line(sprintf('— %s', $tenant->name));
            $this->purgeEventsFor($purge);
        });
    }

    /**
     * Purge one workspace's task history older than the retention window.
     *
     * @param TaskPurgeService $purge
     * @return void
     */
    private function purgeEventsFor(TaskPurgeService $purge): void
    {
        $testMode = (bool) $this->option('test');

        $days = $this->option('days') !== null
            ? (int) $this->option('days')
            : (int) config('tasks.event_retention_days', 365);

        $limit = $this->option('limit') !== null
            ? (int) $this->option('limit')
            : TaskPurgeService::EVENT_LIMIT;

        if ($testMode) {
            $this->warn('TEST MODE: nothing is deleted.');
        }

        $result = $purge->purgeEvents($days, $testMode, $limit);

        $this->info(sprintf(
            '%s %d row(s) older than %s; %d row(s) remain.',
            $testMode ? 'Would remove' : 'Removed',
            $result['deleted'],
            $result['cutoff'],
            $result['kept']
        ));

        // D2: a note's versions share the window.
        $versions = app(\App\Services\NoteVersions::class)->purgeOlderThan($days, $testMode, $limit);
        $this->info(sprintf('%s %d note version(s).', $testMode ? 'Would remove' : 'Removed', $versions));

        // ⚠️ SAID OUT LOUD, because a first run on an instance with years of
        // history stops at the limit and otherwise looks finished. The weekly
        // schedule takes the next slice; an operator in a hurry raises --limit.
        if ($result['more']) {
            $this->warn('More rows are past the window than this run removed — the next run takes the rest.');
        }
    }
}
