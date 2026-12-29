<?php

namespace App\Services\System;

use Cron\CronExpression;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * Whether the scheduler ran, and whether it worked.
 *
 * ⚠️ THE LIST OF WHAT SHOULD RUN COMES FROM THE SCHEDULER, NOT FROM THE TABLE,
 * and that is the whole design. A task that has NEVER run has no row — which is
 * precisely the state worth seeing, and a page built on the rows alone cannot
 * show it: a command registered last week and never once executed would simply
 * be absent, and absent reads as fine. So {@see rows()} walks
 * `Schedule::events()` and joins what has been recorded onto it.
 *
 * ⚠️ AND "LATE" IS COMPUTED FROM THE CRON EXPRESSION, not from a guess about
 * how often things run. `piju:purge-workspaces` at 03:30 that last finished the
 * day before yesterday is the single most valuable line this page can draw, and
 * it is only visible by asking the expression when the task was last DUE and
 * comparing.
 *
 * ⚠️ THE SCHEDULER'S ZONE IS THE MACHINE'S, AND IT IS THE ONE PLACE
 * `config('app.timezone')` IS THE RIGHT ANSWER. AGENTS.md's rule is about
 * whose DAY it is — a question about a person, answered by `HostClock`. This is
 * not that question: `dailyAt('03:30')` means 03:30 wherever the scheduler
 * thinks it is, and an event carries its own `->timezone` when it was given
 * one.
 *
 * @package App\Services\System
 */
final class ScheduleHealth
{
    public const TABLE = 'schedule_runs';

    public const OK = 'ok';
    public const FAILED = 'failed';
    public const SKIPPED = 'skipped';

    /**
     * A task is LATE when it has not finished since this many minutes after it
     * was last due.
     *
     * ⚠️ A GRACE, BECAUSE THE PAGE IS READ WHILE THINGS RUN. The scheduler
     * fires on the minute and a command that sweeps every workspace takes
     * longer than that, so comparing against the due time exactly would paint
     * a task red for the duration of its own healthy run — every night, on the
     * screen somebody opens BECAUSE something looks wrong.
     */
    public const GRACE_MINUTES = 30;

    /**
     * Note that a task has begun.
     *
     * @param string $name
     * @param string|null $command
     * @return void
     */
    public function starting(string $name, ?string $command): void
    {
        $this->write($name, [
            'command' => $command,
            'last_started_at' => now(),
        ]);
    }

    /**
     * Note that it finished, and how long it took.
     *
     * @param string $name
     * @param string|null $command
     * @param float $runtimeSeconds
     * @return void
     */
    public function finished(string $name, ?string $command, float $runtimeSeconds): void
    {
        $this->write($name, [
            'command' => $command,
            'last_finished_at' => now(),
            'last_ok_at' => now(),
            'last_outcome' => self::OK,
            'last_duration_ms' => (int) round($runtimeSeconds * 1000),
            'last_error' => null,
        ], runs: true, clears: true);
    }

    /**
     * Note that it threw.
     *
     * ⚠️ THE CLASS, NEVER THE MESSAGE. The rule `system_audit` states, and it
     * bites harder here: this row is written by a process nobody is watching,
     * and an exception message carries bound query parameters.
     *
     * @param string $name
     * @param string|null $command
     * @param Throwable $failure
     * @return void
     */
    public function failed(string $name, ?string $command, Throwable $failure): void
    {
        $this->write($name, [
            'command' => $command,
            'last_finished_at' => now(),
            'last_failed_at' => now(),
            'last_outcome' => self::FAILED,
            'last_error' => $failure::class,
        ], runs: true, failure: true);
    }

    /**
     * Note that a task launched with `runInBackground()` has actually ended.
     *
     * ⚠️ NO DURATION, AND THERE CANNOT BE ONE. The process that started the
     * task exited as soon as it had launched it; this event is dispatched by a
     * later `schedule:finish` run, which knows the exit code and nothing about
     * how long the work took. Recording a made-up runtime would be worse than
     * an empty cell.
     *
     * @param string $name
     * @param string|null $command
     * @param int|null $exitCode
     * @return void
     */
    public function finishedInBackground(string $name, ?string $command, ?int $exitCode): void
    {
        $ok = $exitCode === null || $exitCode === 0;

        // ⚠️ ONLY THE DATE THAT JUST HAPPENED IS WRITTEN. Setting the other one
        // to null would erase "it last worked on Tuesday", which is half of the
        // sentence this table exists to say — see the columns' own note.
        $this->write($name, [
            'command' => $command,
            'last_finished_at' => now(),
            'last_outcome' => $ok ? self::OK : self::FAILED,
            'last_duration_ms' => null,
            'last_error' => $ok ? null : 'exit ' . (int) $exitCode,
        ] + ($ok ? ['last_ok_at' => now()] : ['last_failed_at' => now()]), runs: true, failure: !$ok, clears: $ok);
    }

    /**
     * Note that a filter said no — `withoutOverlapping()`, usually.
     *
     * ⚠️ NOT A FAILURE, AND NOT SUCCESS EITHER. A skipped run means the
     * PREVIOUS one is still going, which on a nightly sweep is either normal or
     * the first sign of a command that no longer finishes; recording it as
     * either of the other two answers would hide which.
     *
     * @param string $name
     * @param string|null $command
     * @return void
     */
    public function skipped(string $name, ?string $command): void
    {
        $this->write($name, [
            'command' => $command,
            'last_finished_at' => now(),
            'last_outcome' => self::SKIPPED,
        ]);
    }

    /**
     * Every registered task, with what is known about its last run.
     *
     * @param Schedule|null $schedule
     * @return array<int, array<string, mixed>>
     */
    public function rows(?Schedule $schedule = null): array
    {
        $schedule ??= $this->registered();

        $recorded = Schema::hasTable(self::TABLE)
            ? DB::table(self::TABLE)->get()->keyBy('name')
            : collect();

        $rows = [];

        foreach ($schedule->events() as $event) {
            $name = self::nameOf($event);
            $row = $recorded->get($name);
            $due = self::lastDue($event);

            $rows[] = [
                'name' => $name,
                'command' => self::commandOf($event),
                'expression' => $event->expression,
                'due' => $due,
                'last_started_at' => $row->last_started_at ?? null,
                'last_finished_at' => $row->last_finished_at ?? null,
                'last_outcome' => $row->last_outcome ?? null,
                'last_duration_ms' => isset($row->last_duration_ms) ? (int) $row->last_duration_ms : null,
                'last_ok_at' => $row->last_ok_at ?? null,
                'last_failed_at' => $row->last_failed_at ?? null,
                'last_error' => $row->last_error ?? null,
                'consecutive_failures' => isset($row->consecutive_failures) ? (int) $row->consecutive_failures : 0,
                'runs' => isset($row->runs) ? (int) $row->runs : 0,
                'late' => self::isLate($row->last_finished_at ?? null, $due),
                // ⚠️ NEVER RUN IS ITS OWN STATE, not a kind of late. A task
                // registered this morning has no row and is not overdue; one
                // that has never run since this table shipped is the line a
                // superadmin most needs to see.
                'never' => $row === null,
            ];
        }

        usort($rows, static fn (array $a, array $b): int => [$b['late'], $a['name']] <=> [$a['late'], $b['name']]);

        return $rows;
    }

    /**
     * The application's own schedule, with `routes/console.php` actually loaded.
     *
     * ⚠️ A WEB REQUEST NEVER LOADS THAT FILE, AND THE TEST SUITE ALWAYS DOES.
     * `ApplicationBuilder::withCommandRouting()` registers it behind
     * `afterResolving(ConsoleKernel::class)`, which a web process has no reason
     * to trigger — so `app(Schedule::class)` in a controller is an EMPTY
     * schedule. Measured 2026-09-04 against a real HTTP request through the
     * HTTP kernel: **0 events before the console kernel bootstraps and 15
     * after**. `php artisan test` boots the console kernel to run at all, so
     * without this line the page is green in every test and reads "Nothing is
     * scheduled" in production — on the one screen whose job is to notice that
     * scheduled work stopped.
     *
     * The cost is loading the console kernel's commands on a page a superadmin
     * opens occasionally, which is the same thing `Artisan::call()` does two
     * files away in {@see \App\Http\Controllers\SystemJobsController::retry()}.
     *
     * @return Schedule
     */
    private function registered(): Schedule
    {
        app(ConsoleKernel::class)->bootstrap();

        return app(Schedule::class);
    }

    /**
     * How many of them are late.
     *
     * @param array<int, array<string, mixed>> $rows
     * @return int
     */
    public function lateCount(array $rows): int
    {
        return count(array_filter($rows, static fn (array $row): bool => $row['late']));
    }

    /**
     * The upsert.
     *
     * ⚠️ IT MUST NOT TAKE THE SCHEDULER DOWN. A recorder that throws turns a
     * missing row into a missing RUN, which is far worse than the blindness it
     * exists to fix — a mid-deploy checkout that lands before the migration is
     * the ordinary case. The failure goes to the log, and the page shows the
     * task as never run, which is visible rather than silent.
     *
     * @param string $name
     * @param array<string, mixed> $values
     * @param bool $runs Whether this counts as a completed run.
     * @param bool $failure Whether to advance the consecutive-failure count.
     * @param bool $clears Whether to reset it — a success, which is what makes
     *                     the count a STREAK rather than a total.
     * @return void
     */
    private function write(
        string $name,
        array $values,
        bool $runs = false,
        bool $failure = false,
        bool $clears = false
    ): void {
        try {
            if (!Schema::hasTable(self::TABLE)) {
                return;
            }

            // ⚠️ UPDATE FIRST, INSERT ONLY IF IT MATCHED NOTHING, AND UPDATE
            // AGAIN IF SOMEBODY BEAT US TO THE INSERT. Reading the row and then
            // branching on it loses a run: two overlapping scheduler
            // invocations — the cron tick and somebody running `schedule:run`
            // by hand, which is what `withoutOverlapping()` and the `skipped`
            // outcome exist for — both see no row for a task running for the
            // first time, both INSERT, and one takes a 23505 into the catch
            // below. The page then says "Never run" about a task that just ran.
            //
            // ⚠️ AND THE COUNTERS ARE RAW EXPRESSIONS, so the increment happens
            // in the database rather than around a read. That is what makes
            // this safe rather than merely narrower.
            $counters = [];

            if ($runs) {
                $counters['runs'] = DB::raw('runs + 1');
            }

            if ($clears) {
                $counters['consecutive_failures'] = 0;
            } elseif ($failure) {
                $counters['consecutive_failures'] = DB::raw('consecutive_failures + 1');
            }

            $updated = DB::table(self::TABLE)->where('name', $name)
                ->update($values + $counters + ['updated_at' => now()]);

            if ($updated > 0) {
                return;
            }

            try {
                DB::table(self::TABLE)->insert($values + [
                    'name' => $name,
                    'runs' => $runs ? 1 : 0,
                    'consecutive_failures' => ($failure && !$clears) ? 1 : 0,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            } catch (UniqueConstraintViolationException) {
                DB::table(self::TABLE)->where('name', $name)
                    ->update($values + $counters + ['updated_at' => now()]);
            }
        } catch (Throwable $e) {
            Log::warning('schedule health: could not record ' . $name . ': ' . $e::class);
        }
    }

    /**
     * What the scheduler calls this task.
     *
     * ⚠️ `->name()` FIRST, WHICH EVERY ENTRY IN routes/console.php SETS. The
     * mutex name it produces is stable across deploys where the command string
     * is not — `tasks:digest` stays itself when the command behind it grows an
     * argument.
     *
     * @param Event $event
     * @return string
     */
    public static function nameOf(Event $event): string
    {
        $described = $event->description;

        if (is_string($described) && $described !== '') {
            return mb_substr($described, 0, 120);
        }

        return mb_substr(self::commandOf($event) ?? $event->mutexName(), 0, 120);
    }

    /**
     * The command line behind it, tidied of the PHP binary and artisan path so
     * a reader can retype it.
     *
     * @param Event $event
     * @return string|null
     */
    public static function commandOf(Event $event): ?string
    {
        $command = $event->command;

        if (!is_string($command) || $command === '') {
            return null;
        }

        $command = preg_replace('/^.*artisan[\'"]?\s+/', '', $command) ?? $command;

        return mb_substr(trim($command, " '\""), 0, 255);
    }

    /**
     * When this task was last due, in its own zone.
     *
     * @param Event $event
     * @return Carbon|null
     */
    private static function lastDue(Event $event): ?Carbon
    {
        try {
            $zone = $event->timezone ?: config('app.timezone');
            $previous = (new CronExpression($event->expression))
                ->getPreviousRunDate(Carbon::now($zone), 0, true, is_string($zone) ? $zone : null);

            return Carbon::instance($previous);
        } catch (Throwable) {
            // An expression this library cannot read is a task with no
            // opinion about lateness rather than a page that 500s.
            return null;
        }
    }

    /**
     * @param mixed $finished
     * @param Carbon|null $due
     * @return bool
     */
    private static function isLate(mixed $finished, ?Carbon $due): bool
    {
        if ($due === null) {
            return false;
        }

        $deadline = $due->copy()->addMinutes(self::GRACE_MINUTES);

        if ($deadline->isFuture()) {
            return false;
        }

        if ($finished === null) {
            return true;
        }

        return Carbon::parse((string) $finished)->lt($due);
    }
}
