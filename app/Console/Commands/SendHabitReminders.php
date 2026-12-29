<?php
/**
 * Send Habit Reminders Command
 *
 * Delivers the per-habit wall-clock nudges a reader asked for on a habit —
 * `HH:MM` strings in their own timezone, claimed once via
 * `habit_reminder_sends`.
 *
 * Runs every minute (see routes/console.php), same cadence as
 * `tasks:send-reminders`: the picker stores whole minutes, so a coarser tick
 * would deliver late by design.
 *
 * ⚠️ NOT tenant-aware. Habits and `habit_reminder_sends` are Category C —
 * person-owned and orgless — so the scheduler already sees every row with no
 * `app.tenant_ids`. Extending TenantAwareCommand would be a guard that can
 * never fire (see the header on routes/console.php).
 *
 * ⚠️ QUIET HOURS DO NOT APPLY. Task reminders are exempt
 * ({@see \App\Services\QuietHours::EXEMPT_EVENTS} includes `reminder`) because
 * a reminder is the reader's own chosen moment. Habit reminders are the same
 * kind of moment: fire at the chosen time, never hold for quiet hours.
 *
 * Usage:
 *   php artisan habits:send-reminders
 *   php artisan habits:send-reminders --test
 *   php artisan habits:send-reminders --catch-up-minutes=0
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\HabitReminderService;
use Illuminate\Console\Command;

class SendHabitReminders extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'habits:send-reminders
                            {--test : Count what is due without claiming or sending anything}
                            {--catch-up-minutes= : How far back to still deliver; default 5}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Deliver the habit reminders that have fallen due';

    /**
     * Execute the console command.
     *
     * @param HabitReminderService $reminders
     * @return int
     */
    public function handle(HabitReminderService $reminders): int
    {
        $catchUp = $this->catchUpMinutes();

        if ($this->option('test')) {
            $this->warn('TEST MODE: nothing is claimed and nothing is sent.');
            $this->line(sprintf('%d habit reminder(s) are due.', $reminders->dueCount($catchUp)));

            return 0;
        }

        $result = $reminders->dispatchDue($catchUp);

        foreach ($result['log'] as $line) {
            $this->line($line);
        }

        $this->info(sprintf(
            'Sent %d, skipped %d.',
            $result['sent'],
            $result['skipped']
        ));

        return 0;
    }

    /**
     * Catch-up override, or null for the service default.
     *
     * is_numeric() rather than a cast so a typo does not read as the
     * destructive zero (exact-minute only, burn the rest of the window).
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
}
