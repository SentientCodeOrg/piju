<?php
/**
 * Spawn Recurring Time Blocks Command
 *
 * Fills every block series' fortnight — "Deep work, weekdays 9–11" drawn on the
 * planner two weeks ahead, without the reader redrawing it every Monday. See
 * dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
 *
 * ⚠️ THE SIBLING OF `tasks:spawn-recurring` AND NOT A BRANCH OF IT. That one
 * creates ONE task per rule per run and repoints the rule at it; this one fills
 * a WINDOW of ordinary block rows and moves a watermark. The two tables answer
 * different questions — a task has at most one live occurrence, a block series
 * must show many at once — so they have two commands, five minutes apart.
 *
 * ⚠️ A MISSED RUN SELF-HEALS AND NEVER BACK-FILLS. The window is
 * `(max(spawned_until, today), today + 14]`, so a scheduler that was down for a
 * week resumes from today rather than writing a week of mornings that are
 * already over.
 *
 * Usage:
 *   php artisan tasks:spawn-recurring-blocks
 *   php artisan tasks:spawn-recurring-blocks --test
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Models\TimeBlockRecurrence;
use App\Services\TaskTimeBlockRecurrenceService;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

class SpawnRecurringBlocks extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:spawn-recurring-blocks
                            {--test : Count the rules that are behind, without creating anything}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Fill the next fortnight of every repeating time block';

    /**
     * Execute the console command.
     *
     * @param TaskTimeBlockRecurrenceService $series
     * @return int
     */
    public function handle(TaskTimeBlockRecurrenceService $series): int
    {
        if ($this->option('test')) {
            // ⚠️ Deliberately not a dry run of the spawner —
            // SpawnRecurringTasks' own words. Predicting what it would create
            // means running the date arithmetic twice and trusting the two to
            // agree; counting what is BEHIND is a fact the database states on
            // its own.
            $this->warn('TEST MODE: nothing is created.');
            $this->line(sprintf('%d rule(s) are behind the horizon.', $this->behindCount()));

            return 0;
        }

        $result = $series->spawnDue();

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        $this->info(sprintf('Created %d, skipped %d.', $result['created'], $result['skipped']));

        // Skipped rules are reported but are NOT a failure exit: a series whose
        // task the owner has lost is a thing to look at, not a reason for the
        // scheduler to start mailing failures every night.
        //
        // The literal is deliberate. Command::SUCCESS exists at runtime (0,
        // from Symfony's Command) but PHPStan cannot resolve it through
        // Laravel's subclass at this level, and the static-analysis gate fires
        // on new findings — the same reason SpawnRecurringTasks returns
        // literals.
        return 0;
    }

    /**
     * How many rules have not been filled to the horizon, without touching any
     * of them.
     *
     * @return int
     */
    private function behindCount(): int
    {
        $horizon = Carbon::today()
            ->addDays(TaskTimeBlockRecurrenceService::HORIZON_DAYS)
            ->format('Y-m-d');

        try {
            return (int) TimeBlockRecurrence::query()
                ->where(function ($behind) use ($horizon): void {
                    $behind->whereNull('spawned_until')
                        // A plain comparison against the raw column, never
                        // `whereDate()` — the blocks-family rule.
                        ->orWhere('spawned_until', '<', $horizon);
                })
                ->count();
        } catch (\Throwable $e) {
            // ⚠️ ROOT-RELATIVE `\Throwable`. A bare `catch (Throwable)` inside
            // this namespace catches `App\Console\Commands\Throwable`, which is
            // nothing, and the guard never fires.
            $this->error('time_block_recurrences is not available: ' . $e->getMessage());

            return 0;
        }
    }
}
