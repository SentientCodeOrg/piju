<?php

namespace App\Console;

use App\Support\Tenancy\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Symfony\Component\Console\Input\InputOption;

/**
 * Base for any command that reads tenant-scoped rows.
 *
 * ⚠️ A COMMAND WITH NO TENANT CONTEXT READS NOTHING AND REPORTS SUCCESS.
 * There is no request, so no middleware, so no `app.tenant_ids`. Under FORCE
 * every query returns zero rows, nothing errors, and the run looks clean.
 *
 * ⚠️ AND FOR SOME COMMANDS THE BROKEN OUTPUT IS BYTE-FOR-BYTE THE HEALTHY ONE.
 * A backfill prints "wrote 0 ranks" both when everything already has a rank —
 * the steady state, and what a deploy check expects — and when row-level
 * security hid the whole database. No exit code or log line separates them.
 *
 * So setting the context is NOT sufficient: that only moves the trust to
 * whoever wired the command up. {@see assertNotBlind()} makes the command prove
 * it saw what exists, by comparing against a count row-level security cannot
 * filter. A genuinely empty tenant then needs an explicit `--allow-empty`
 * instead of passing silently.
 */
abstract class TenantAwareCommand extends Command
{
    /** Tables whose visibility this command depends on. Override per command. */
    protected array $readsFrom = [];

    /**
     * Give every subclass `--allow-empty`, whatever its own signature says.
     *
     * ⚠️ THE ESCAPE HATCH USED TO EXIST ONLY IN THE BRANCH THAT NEEDED IT.
     * {@see assertNotBlind()} reads this option, and reads it ONLY when it has
     * already decided the run is blind — so a subclass that forgot to declare
     * it passed every ordinary run and then, on the one night the guard fired,
     * threw `InvalidArgumentException: The "allow-empty" option does not exist`
     * instead of the refusal that says what is wrong. The operator's documented
     * way out did not exist, and the diagnosis pointed at the option rather than
     * at the missing tenant context.
     *
     * Declared here rather than remembered eleven times. Guarded, because a
     * subclass that names it in its own signature would otherwise make Symfony
     * throw on a duplicate — and a subclass IS allowed to describe it better.
     *
     * @return void
     */
    protected function configure(): void
    {
        parent::configure();

        if (!$this->getDefinition()->hasOption('allow-empty')) {
            $this->addOption(
                'allow-empty',
                null,
                InputOption::VALUE_NONE,
                'Continue even when a table this command reads has rows it cannot see.'
            );
        }
    }

    /**
     * Run the callback once per tenant, with the context set for each.
     *
     * ⚠️ A NON-ZERO RETURN FROM THE WORK IS CARRIED OUT, and this was nearly
     * lost in the conversion. `tasks:purge-deleted` and `tasks:send-digest` both
     * exited non-zero when their own error counters were non-zero -- the only
     * signal the scheduler's logging has that a run did something it should not
     * have. Wrapping them in a sweep that always returned SUCCESS would have
     * deleted that signal silently: same log lines, same counts, exit 0 for
     * ever. (Caught by the agent doing the conversion, which flagged it rather
     * than dropping it.)
     *
     * The LAST non-zero wins rather than the first, so a sweep does not stop
     * reporting because an early tenant was fine. A callback returning void or
     * null is a success, which is what most of them are.
     *
     * @param callable(object):(int|null|void) $work
     */
    protected function eachTenant(callable $work): int
    {
        // ⚠️ THE LOOP ITSELF IS TenantContext::eachTenant() NOW, and what is
        // left here is what only a COMMAND wants: a word when there is nothing
        // to do, the memoised state flushed between workspaces, the
        // blindness check, and an exit code. A data migration needed the same
        // loop and wrote it out again — including the restore-rather-than-clear
        // this file's own comment below argues for — which is one place for the
        // next lesson to be learned and two places for it to be missing.
        $exit = self::SUCCESS;

        $ran = TenantContext::eachTenant(function (object $tenant) use ($work, &$exit): void {
            $this->forgetMemoisedState();
            $this->assertNotBlind((int) $tenant->id);

            $result = $work($tenant);

            if (is_int($result) && $result !== self::SUCCESS) {
                $exit = $result;
            }
        });

        // ⚠️ AFTER THE LOOP, NOT INSIDE ITS `finally`. The shared loop restores
        // the context; what it cannot know is that this class memoises things
        // KEYED by it, which have to go whether the run finished or threw.
        $this->forgetMemoisedState();

        if ($ran === 0) {
            $this->warn('No tenants exist. Nothing to do.');
        }

        return $exit;
    }

    /**
     * Refuse to continue when the context hides rows that exist.
     *
     * Compares what this connection can see against what the BYPASSRLS
     * reporting role can see. Zero visible with non-zero real is the silent
     * failure this whole class exists to make loud.
     *
     * @throws RuntimeException
     */
    protected function assertNotBlind(?int $tenantId = null): void
    {
        foreach ($this->readsFrom as $table) {
            // ⚠️ exists(), NOT count(), AND THE DIFFERENCE IS THE CADENCE.
            // `tasks:send-reminders` and `tasks:poll-inbound` run EVERY MINUTE,
            // so this runs twice per tenant per minute for ever — and the
            // question it asks is only "any rows at all", which `exists()`
            // answers by stopping at the first one. `count(*)` on a growing
            // `tasks` table is a sequential scan, and it would be paid on the
            // healthy path, sixty times an hour, to produce a number nothing
            // reads. The count IS taken below, where it goes into the message,
            // because that path throws and runs once.
            if (DB::table($table)->exists()) {
                continue;                       // seeing something — not blind
            }

            $real = DB::connection('pgsql_reporting')->table($table);
            if ($tenantId !== null) {
                $real->where($table === 'tenants' ? 'id' : 'tenant_id', $tenantId);
            }

            if (!$real->exists()) {
                continue;                       // genuinely empty — fine
            }

            $realCount = $real->count();

            if ($this->option('allow-empty')) {
                $this->warn("{$table}: 0 of {$realCount} row(s) visible — continuing on --allow-empty.");

                continue;
            }

            throw new RuntimeException(
                "Refusing to report success: {$table} has {$realCount} row(s) but this "
                . 'connection can see none of them. The tenant context is missing or wrong. '
                . 'Pass --allow-empty only if you have established that is expected.'
            );
        }
    }

    /**
     * Drop every answer memoised under the previous tenant.
     *
     * ⚠️ THE CONTEXT MOVING IS NOT ENOUGH, AND THE FAILURE IS SILENT. These
     * services are container SINGLETONS, memoising deliberately so that one
     * request does not ask the same question forty times — and a per-tenant
     * sweep is forty requests in one process. `Directory::viewerIds()` caches
     * the roster it read from `tenant_users`, which is tenant-scoped, so
     * without this the second workspace's digest goes to the FIRST
     * workspace's people. Row-level security cannot help: the rows were
     * already fetched, under a context that was correct at the time.
     *
     * Nothing errors, every count is plausible, and the mail is simply
     * addressed wrongly. So it is flushed here, once, rather than remembered at
     * eleven call sites — {@see \App\Services\TaskAccessService::flush()},
     * whose own docblock has asked for exactly this since it was written.
     *
     * @return void
     */
    protected function forgetMemoisedState(): void
    {
        app(\App\Services\TaskAccessService::class)->flush();
    }
}
