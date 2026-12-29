<?php
/**
 * Purge Deleted Tasks Command
 *
 * Hard-deletes tasks and spaces that have been soft-deleted longer than the
 * retention window, and removes the uploaded files that go with them. Without
 * it nothing ever reclaims those bytes: deleting a task is a soft delete, so
 * the `ON DELETE CASCADE` on `task_attachments.task_id` never fires and the
 * files under `storage/app/private/tasks/{id}/` stay for ever.
 *
 * ⚠️ IRREVERSIBLE. The window is the whole of a deleted task's undo — the trash
 * screen reaches into it, and this is what closes it. Run with --test first on
 * an instance that has never purged: the first run has every deletion ever made
 * waiting for it.
 *
 * Usage:
 *   php artisan tasks:purge-deleted --test
 *   php artisan tasks:purge-deleted
 *   php artisan tasks:purge-deleted --days=180 --limit=100
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Services\TaskPurgeService;

class PurgeDeletedTasks extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:purge-deleted
                            {--test : Report what would go without deleting anything}
                            {--days= : Retention window in days, overriding tasks.purge_retention_days}
                            {--limit= : Largest number of tasks to purge in this run}';

    /**
     * Blind on `spaces` or `tasks` and this command reports "0 purged" whether
     * the retention window is genuinely empty or row-level security hid every
     * space and task there was to remove.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['spaces', 'tasks', 'notes'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Hard-delete long-deleted tasks and spaces and reclaim their attachment files';

    /**
     * Execute the console command.
     *
     * @param TaskPurgeService $purge
     * @return int
     */
    public function handle(TaskPurgeService $purge): int
    {
        // A held-back task is reported, not failed: it is a data oddity to look
        // at rather than a reason for the scheduler to mail every night. An
        // error IS a failure — it means bytes or rows the run meant to remove
        // are still there.
        //
        // Literals rather than Command::SUCCESS / Command::FAILURE for the same
        // reason SendTaskDigest uses them: the constants exist at runtime but
        // PHPStan cannot resolve them through Laravel's subclass at level 1,
        // and the static-analysis gate fires on new findings.
        return $this->eachTenant(function (object $tenant) use ($purge): int {
            $this->line(sprintf('— %s', $tenant->name));

            return $this->purgeFor($purge);
        });
    }

    /**
     * Purge one workspace's long-deleted tasks and spaces.
     *
     * @param TaskPurgeService $purge
     * @return void
     */
    private function purgeFor(TaskPurgeService $purge): int
    {
        $testMode = (bool) $this->option('test');

        $days = $this->option('days') !== null
            ? (int) $this->option('days')
            : (int) config('tasks.purge_retention_days', 90);

        $limit = $this->option('limit') !== null
            ? (int) $this->option('limit')
            : TaskPurgeService::DEFAULT_LIMIT;

        if ($testMode) {
            $this->warn('TEST MODE: nothing is deleted, on disk or in the database.');
        }

        $result = $purge->purge($days, $testMode, $limit);

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        $this->info(sprintf(
            '%s: %d space(s), %d task(s), %d note(s), %d file(s), %s reclaimed. Held back: %d, remaining: %d, errors: %d.',
            $testMode ? 'Would purge' : 'Purged',
            $result['spaces'],
            $result['tasks'],
            $result['notes'],
            $result['files'],
            $purge->humanBytes($result['bytes']),
            $result['skipped'],
            $result['remaining'],
            $result['errors']
        ));

        // ⚠️ AN ERROR IS A FAILURE, AND IT HAS TO SURVIVE THE SWEEP. A file the
        // purge could not remove leaves a task half-deleted, and this exit code
        // is the only thing the scheduler's own logging has to notice it by.
        // eachTenant() carries a non-zero return out of the loop for exactly
        // this — a sweep that always returned SUCCESS would have deleted the
        // signal while keeping every log line that suggests it still works.
        return $result['errors'] > 0 ? 1 : 0;
    }
}
