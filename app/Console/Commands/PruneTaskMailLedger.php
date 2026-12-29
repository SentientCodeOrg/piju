<?php
/**
 * Prune Task Mail Ledger Command
 *
 * Removes the skip rows in `task_mail_messages` that are older than the
 * retention window, and keeps every row that points at a task.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md and
 * dev-docs/modules/tasks/email-to-task.md.
 *
 * ⚠️ WHY THIS EXISTS AT ALL: the tasks mailbox is a published address, so every
 * stranger's letter, every newsletter a stale forwarding rule keeps pushing at
 * it and every bounce leaves one row saying nothing was created. Nothing ever
 * deleted one. The ledger is the product's answer to "my forward vanished", and
 * a table that only grows is an answer with a bill attached.
 *
 * ⚠️ IT NEVER TOUCHES A ROW WITH A `task_id`, AT ANY AGE.
 * {@see \App\Services\Mail\TasksInboundMailService::pruneLedger()} carries
 * the argument: that row is the only record that the message already became a
 * task, and deleting it would let a re-forward mint a second one — the exact bug
 * the create migration declined a foreign key to avoid.
 *
 * Usage:
 *   php artisan tasks:prune-mail-ledger --test
 *   php artisan tasks:prune-mail-ledger
 *   php artisan tasks:prune-mail-ledger --days=180
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\Mail\TasksInboundMailService;
use Illuminate\Console\Command;

class PruneTaskMailLedger extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:prune-mail-ledger
                            {--test : Report what would go without deleting anything}
                            {--days= : Retention window in days, overriding tasks.mail_ledger_retention_days}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Trim old skip rows from the email-to-task ledger, keeping every row that made a task';

    /**
     * Execute the console command.
     *
     * @param TasksInboundMailService $inbound
     * @return int
     */
    public function handle(TasksInboundMailService $inbound): int
    {
        $testMode = (bool) $this->option('test');

        $days = $this->option('days') !== null
            ? (int) $this->option('days')
            : (int) config('tasks.mail_ledger_retention_days', 90);

        if ($testMode) {
            $this->warn('TEST MODE: nothing is deleted.');
        }

        $result = $inbound->pruneLedger($days, $testMode);

        $this->info(sprintf(
            '%s %d skip row(s) older than %d days; %d row(s) remain.',
            $testMode ? 'Would remove' : 'Removed',
            $result['deleted'],
            $days,
            $result['kept']
        ));

        // Literals rather than Command::SUCCESS, the convention of every command
        // in this family: the constant exists at runtime but PHPStan cannot
        // resolve it through Laravel's subclass at this level, and the
        // static-analysis gate fires on new findings.
        return 0;
    }
}
