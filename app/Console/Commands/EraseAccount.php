<?php

/**
 * Erase Account Command
 *
 * Ends an account from a shell, and — the reason it exists — FINISHES one the
 * screen could not.
 *
 * ⚠️ A HALF-ERASED ACCOUNT CANNOT BE RETRIED FROM THE PAGE. `AccountDeletion`
 * commits the row deletions and then proves, over `pgsql_reporting`, that
 * nothing of the person survives; a proof that fails throws AFTER the `users`
 * row has gone. The superadmin gets a 500, the account is deleted, and the
 * screen that would run the erasure again now answers `system_user_unknown`
 * because there is no account left to name. The rows sit there with nothing
 * pointing at them and nobody looking.
 *
 * That is not hypothetical either: it happened on 2026-09-04, to an account
 * removed from its workspace before it was deleted — see
 * {@see \App\Support\Tenancy\TenantSpan::forUser()} for the measurement.
 *
 * ⚠️ IT TAKES AN ID, NOT AN ADDRESS, for the same reason. The address lives on
 * the `users` row, which in the case this exists for is the one thing already
 * gone. `--test` prints what is still out there and writes nothing.
 *
 * ⚠️ IT DOES NOT EXTEND `TenantAwareCommand`, on the same grounds
 * {@see PurgeWorkspaces} gives: that class catches a command reading TENANT
 * data with no context and reporting success over an empty result, and this one
 * reads nothing itself. {@see \App\Services\AccountDeletion} applies a context
 * per workspace and then proves past every policy that nothing is left —
 * a stronger check than the base class's, and the one that would refuse.
 *
 * Usage:
 *   php artisan piju:erase-account 5 --test
 *   php artisan piju:erase-account 5
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Services\AccountDeletion;
use App\Services\System\AccountFootprint;
use App\Services\SystemAudit;
use App\Support\Tenancy\Reporting;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

class EraseAccount extends Command
{
    /**
     * @var string
     */
    protected $signature = 'piju:erase-account
                            {user : The user id, which may no longer exist in `users`}
                            {--test : List what survives and write nothing}';

    /**
     * @var string
     */
    protected $description = 'Erase an account across every workspace, or finish an erasure that failed part-way';

    /**
     * @param AccountDeletion $accounts
     * @return int
     */
    public function handle(AccountDeletion $accounts, SystemAudit $audit, AccountFootprint $footprint): int
    {
        $userId = (int) $this->argument('user');

        if ($userId <= 0) {
            $this->error('A user id is required.');

            return self::FAILURE;
        }

        $survivors = $footprint->goes($userId);

        $email = DB::connection(Reporting::CONNECTION)->table('users')->where('id', $userId)->value('email');

        $this->line($email === null
            ? "User {$userId}: no account row — this would finish an erasure already begun."
            : "User {$userId}: {$email}");

        // ⚠️ READ BEFORE THE EARLY RETURN BELOW, NOT AFTER IT. Somebody whose
        // only remaining trace is a KEPT column — the AI spend, the audit
        // trail — has no survivors at all, so a
        // report that answered "nothing of theirs is left" and returned would
        // be silent about precisely the rows they came to ask about.
        $kept = $footprint->stays($userId);

        if ($survivors === []) {
            $this->info($kept === []
                ? 'Nothing of theirs is left. There is nothing to do.'
                : 'Nothing an erasure would take is left. What remains is kept on purpose:');

            foreach ($kept as $where => $count) {
                $this->warn("  {$where}: {$count} — kept, not erased");
            }

            return self::SUCCESS;
        }

        foreach ($survivors as $where => $count) {
            $this->line("  {$where}: {$count}");
        }

        // ⚠️ AND WHAT IT WILL LEAVE, WHICH THE SURVIVOR LIST ABOVE CANNOT
        // SHOW. `TaskPurgeService::KEPT_COLUMNS` names the columns an erasure
        // deliberately does not touch, so they are not in `provenColumns()` and
        // `prove()` never asks about them — which means this command could
        // print "nothing of theirs is left" over rows that plainly are.
        foreach ($kept as $where => $count) {
            $this->warn("  {$where}: {$count} — kept, not erased");
        }

        if ($this->option('test')) {
            $this->comment('--test: nothing was written.');

            return self::SUCCESS;
        }

        // ⚠️ THE BLOCKERS ARE NOT CHECKED HERE, and the split is the one
        // `AccountDeletion::erase()` documents: this is what a caller runs once
        // it has decided. The screen asks; a shell that has been handed an id
        // has been asked already — and the lines above are what it was asked
        // about.
        // ⚠️ AND THIS IS THE PATH AGENTS.md SENDS PEOPLE DOWN WHEN THE PAGE
        // GIVES UP — the proof runs after the commit, so a failed erasure
        // cannot be retried from /system/users and the operator is told to
        // finish it here. An audit log blind on exactly that path would be
        // blind on the erasures that went wrong, which are the ones anybody
        // would ever go looking for. The class of the failure and not its
        // message, for the reason SystemUsersController::destroy() gives.
        try {
            $result = $accounts->erase($userId);
        } catch (Throwable $e) {
            $audit->user(SystemAudit::USER_ERASED, $userId, is_string($email) ? $email : null, [
                'command' => 'piju:erase-account',
                'failed' => true,
                'error' => $e::class,
            ]);

            $this->error('Erasure refused to report success: ' . $e->getMessage());

            return self::FAILURE;
        }

        $audit->user(SystemAudit::USER_ERASED, $userId, is_string($email) ? $email : null, [
            'command' => 'piju:erase-account',
            'workspaces_visited' => $result['tenants'],
            'workspaces_deleted' => $result['workspaces_deleted'],
        ]);

        $this->info(sprintf(
            'Erased across %d workspace(s); %d workspace(s) deleted with them.',
            count($result['tenants']),
            count($result['workspaces_deleted'])
        ));

        // ⚠️ SAID AGAIN AFTERWARDS, because "erased" is the word somebody will
        // quote back. What is kept is kept on purpose and is still there.
        foreach ($kept as $where => $count) {
            $this->warn("Kept: {$where}: {$count}. See TaskPurgeService::KEPT_COLUMNS for why.");
        }

        return self::SUCCESS;
    }
}
