<?php
/**
 * Send Task Reminders Command
 *
 * Delivers the reminders whose moment has come — the per-task nudge a reader
 * asked for in the drawer's schedule picker, not the 09:20 digest, which is a
 * different mail with a different opt-out.
 *
 * Runs every minute (see routes/console.php): the smallest offset the picker
 * offers IS five minutes, so anything coarser would deliver "5 minutes early"
 * late enough to be wrong.
 *
 * Usage:
 *   php artisan tasks:send-reminders
 *   php artisan tasks:send-reminders --test
 *   php artisan tasks:send-reminders --catch-up-minutes=600
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Console\TenantAwareCommand;
use App\Services\TaskReminderService;

class SendTaskReminders extends TenantAwareCommand
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'tasks:send-reminders
                            {--test : Count what is due without claiming or sending anything}
                            {--catch-up-minutes= : How far back to still deliver; overrides the instance setting for this run}';

    /**
     * Reminders are read off `task_reminders` (joined to `tasks` and
     * `spaces`) since R1 of dev-docs/2026-09-25-multiple-task-reminders.md —
     * blind here and a full backlog of due reminders looks like none are due
     * at all.
     *
     * @var array<int, string>
     */
    protected array $readsFrom = ['task_reminders', 'tasks'];

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Deliver the task reminders that have fallen due';

    /**
     * Execute the console command.
     *
     * @param TaskReminderService $reminders
     * @return int
     */
    public function handle(TaskReminderService $reminders): int
    {
        // The exit code now comes from eachTenant(), not a literal here.
        // Command::SUCCESS exists at runtime (0, from Symfony's Command) but
        // PHPStan cannot resolve it through Laravel's subclass at this level,
        // and the static-analysis gate fires on new findings — the same reason
        // SpawnRecurringTasks (:72-77) and SendTaskDigest return literals.
        return $this->eachTenant(function (object $tenant) use ($reminders): void {
            $this->line(sprintf('— %s', $tenant->name));
            $this->sendRemindersFor($reminders);
        });
    }

    /**
     * Deliver one workspace's task reminders that have fallen due.
     *
     * @param TaskReminderService $reminders
     * @return void
     */
    private function sendRemindersFor(TaskReminderService $reminders): void
    {
        $catchUp = $this->catchUpMinutes();

        if ($this->option('test')) {
            // ⚠️ Deliberately not a dry run of the scan. Predicting what it
            // would deliver means running the same clock arithmetic twice and
            // trusting the two to agree; counting what is ARMED AND DUE is a
            // fact the database can state on its own — the same reasoning
            // SpawnRecurringTasks gives for its own --test.
            $this->warn('TEST MODE: nothing is claimed and nothing is sent.');
            $this->line(sprintf('%d reminder(s) are due.', $this->dueCount()));

            return;
        }

        $result = $reminders->dispatchDue(null, $catchUp);

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        $this->info(sprintf(
            'Sent %d, burned %d as stale, skipped %d.',
            $result['sent'],
            $result['stale'],
            $result['skipped']
        ));

        // Burned and skipped reminders are reported but are NOT a failure exit.
        // A scan that woke up after an outage burns its backlog by design, and
        // a scheduler that mailed a failure every minute for it would be worse
        // than the reminders it lost.
    }

    /**
     * The catch-up override, or null to let the service resolve the instance's
     * own window — the Settings › Reminders row first, `tasks.reminder_catch_up_minutes`
     * behind it. See App\Services\TaskSettings.
     *
     * ⚠️ Null and zero are different answers here, exactly as they are in the
     * offset column: an absent option means "whatever the instance is set to",
     * while `--catch-up-minutes=0` means "no catch-up", which burns everything
     * already past. is_numeric() rather than a cast, so a typo does not read as
     * the destructive zero.
     *
     * @return int|null
     */
    private function catchUpMinutes(): ?int
    {
        $raw = $this->option('catch-up-minutes');

        if ($raw === null || $raw === '' || !is_numeric($raw)) {
            return null;
        }

        return max(0, (int) $raw);
    }

    /**
     * How many reminders are armed and due, without claiming any of them.
     *
     * @return int
     */
    private function dueCount(): int
    {
        try {
            // The same bound the scan uses, and for the same reason: read from
            // PHP, never from SQL NOW(). See TaskReminderService's header for
            // what the session time zone does to a DATETIME wall clock.
            return (int) \Illuminate\Support\Facades\DB::table('task_reminders')
                ->whereNull('sent_at')
                ->whereNotNull('remind_at')
                ->where('remind_at', '<=', now()->format('Y-m-d H:i:s'))
                ->count();
        } catch (\Throwable $e) {
            $this->error('Task reminders are not available yet: ' . $e->getMessage());

            return 0;
        }
    }
}
