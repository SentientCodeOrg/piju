<?php
/**
 * Spawn Recurring Tasks Command
 *
 * Creates the next occurrence of every task whose rule says "on schedule" — the
 * mode that does not wait for the last one to be finished, because a monthly
 * report is due in March whether or not February's is closed.
 *
 * Rules in the other mode (`after_completion`) are untouched here: they produce
 * their successor at the moment somebody completes one, and a scheduled run
 * that also spawned them would double every series.
 *
 * Usage:
 *   php artisan tasks:spawn-recurring
 *   php artisan tasks:spawn-recurring --test
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Services\TaskRecurrenceService;

class SpawnRecurringTasks extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:spawn-recurring
                            {--test : List what is due without creating anything}';

    /**
     * Due rules live in `recurrences` — blind here and a whole series stalls
     * silently, reported as nothing due rather than as something wrong.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['recurrences'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Create the next occurrence of scheduled repeating tasks';

    /**
     * Execute the console command.
     *
     * @param TaskRecurrenceService $recurrences
     * @return int
     */
    public function handle(TaskRecurrenceService $recurrences): int
    {
        // The exit code now comes from eachTenant(), not a literal here.
        // Command::SUCCESS exists at runtime (0, from Symfony's Command) but
        // PHPStan cannot resolve it through Laravel's subclass at this level,
        // and the static-analysis gate fires on new findings — the same reason
        // SendTaskDigest returns literals.
        return $this->eachTenant(function (object $tenant) use ($recurrences): void {
            $this->line(sprintf('— %s', $tenant->name));
            $this->spawnFor($recurrences);
        });
    }

    /**
     * Spawn one workspace's next occurrence of every scheduled rule due.
     *
     * @param TaskRecurrenceService $recurrences
     * @return void
     */
    private function spawnFor(TaskRecurrenceService $recurrences): void
    {
        if ($this->option('test')) {
            // ⚠️ Deliberately not a dry run of the spawner. Predicting what it
            // would create means running its date arithmetic twice and trusting
            // the two to agree; counting what is DUE is a fact the database can
            // state on its own.
            $this->warn('TEST MODE: nothing is created.');
            $this->line(sprintf('%d rule(s) are due to spawn.', $this->dueCount()));

            return;
        }

        $result = $recurrences->spawnDue();

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        $this->info(sprintf('Created %d, skipped %d.', $result['created'], $result['skipped']));

        // Skipped rules are reported but are NOT a failure exit: a series whose
        // assignee lost the space is a thing to look at, not a reason for the
        // scheduler to start mailing failures every night.
    }

    /**
     * How many scheduled rules are due, without touching any of them.
     *
     * @return int
     */
    private function dueCount(): int
    {
        try {
            return (int) \Illuminate\Support\Facades\DB::table('recurrences')
                ->where('mode', \App\Services\RecurrenceRule::ON_SCHEDULE)
                ->whereNotNull('next_run_on')
                ->whereDate('next_run_on', '<=', now()->format('Y-m-d'))
                ->count();
        } catch (\Throwable $e) {
            $this->error('recurrences is not available: ' . $e->getMessage());

            return 0;
        }
    }
}
