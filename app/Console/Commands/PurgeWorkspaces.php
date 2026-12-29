<?php

/**
 * Purge Workspaces Command
 *
 * Removes workspaces whose grace period has run out. Deleting an
 * workspace in the interface writes a date and nothing else; this is the
 * only code in the product that issues the DELETE.
 *
 * ⚠️ IRREVERSIBLE, AND FAR MORE SO THAN `tasks:purge-deleted`. Every one of the
 * 34 tenant tables cascades from `tenants`, so one row going takes every board,
 * task, comment, attachment row, team, invitation and membership with it. There
 * is no trash for this. Run with --test first.
 *
 * ⚠️ IT DOES NOT EXTEND `TenantAwareCommand`, and that is deliberate rather
 * than an omission. That class exists to catch a command that reads TENANT data
 * with no context and reports success over an empty result; this one reads
 * `tenants` over `pgsql_reporting` — the role whose whole job is seeing across
 * workspaces — and its own blindness check is stronger than the base
 * class's: {@see \App\Services\WorkspaceDeletion::purge()} proves each row is
 * gone afterwards and throws if it is not.
 *
 * Usage:
 *   php artisan piju:purge-workspaces --test
 *   php artisan piju:purge-workspaces
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\WorkspaceDeletion;
use Illuminate\Console\Command;
use Throwable;

class PurgeWorkspaces extends Command
{
    /**
     * @var string
     */
    protected $signature = 'piju:purge-workspaces
                            {--test : Name what would go without deleting anything}';

    /**
     * @var string
     */
    protected $description = 'Delete workspaces whose grace period has run out, and everything in them';

    /**
     * @param WorkspaceDeletion $deletion
     * @return int
     */
    public function handle(WorkspaceDeletion $deletion): int
    {
        $due = $deletion->due();

        if ($due === []) {
            $this->info('No workspace is due for deletion.');

            return self::SUCCESS;
        }

        $test = (bool) $this->option('test');
        $gone = 0;

        foreach ($due as $tenant) {
            $line = sprintf('#%d %s (due %s)', $tenant->id, $tenant->name, $tenant->delete_after);

            if ($test) {
                $this->line('  would delete ' . $line);

                continue;
            }

            try {
                // ⚠️ ONE AT A TIME, EACH IN ITS OWN CONTEXT. The DELETE is
                // filtered by row-level security, so the context has to name
                // the workspace being removed — and a loop that set it once
                // for all of them would delete the first and silently match
                // nothing for the rest.
                $deletion->purge((int) $tenant->id);
                $gone++;
                $this->line('  deleted ' . $line);
            } catch (Throwable $e) {
                // ⚠️ ONE FAILURE DOES NOT STOP THE SWEEP, but it does change
                // the exit code. A workspace that refuses to go is a thing
                // somebody has to look at; the others being left behind as well
                // would only widen the problem.
                $this->error('  FAILED ' . $line . ' — ' . $e->getMessage());
            }
        }

        if ($test) {
            $this->info(count($due) . ' workspace(s) would be deleted.');

            return self::SUCCESS;
        }

        $this->info($gone . ' of ' . count($due) . ' workspace(s) deleted.');

        return $gone === count($due) ? self::SUCCESS : self::FAILURE;
    }
}
