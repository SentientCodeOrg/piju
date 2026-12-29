<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\SystemAudit;
use Illuminate\Console\Command;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;

/**
 * Who may open the system section.
 *
 * ⚠️ A CONSOLE COMMAND, AND NOTHING IN THE PRODUCT. `users.is_superadmin` is
 * the gate on `/system` — usage and AI spend across every workspace — and
 * once billing lands it is the one flag a customer must never be able to
 * reach, grant themselves, or be granted by another customer. So there is no
 * screen for it, no request that writes it (RegisterController guards it
 * against mass assignment, and RegisterTest pins that), and the only way to
 * set it is a shell on the server. That is the whole design: whoever can run
 * this already owns the deployment.
 *
 * ⚠️ `users` IS NOT TENANT-SCOPED — it is in Rls::UNPROTECTED, a person spans
 * workspaces by design — so this reads and writes it with no tenant context
 * and sees every account, which is what a command with no request must not
 * assume about any other table. See TenantAwareCommand for the ones that do.
 *
 * ⚠️ AND THE FLAG IS WRITTEN OVER `pgsql_provisioning`, NOT OVER THE DEFAULT
 * CONNECTION IT USED TO USE. The reason is not privilege — the application
 * role owns `users` and could write it perfectly well — it is that
 * `SystemUsersController::flipSuperadmin()` holds this same invariant and
 * takes a row lock to hold it, and a lock is only worth anything to a writer
 * that is looking at the same rows. Both call sites now lock and write over
 * this one connection, in the same order, with the same predicate. All three
 * Postgres connections address ONE database — one `DB_HOST`, one `DB_PORT`,
 * one `DB_DATABASE` in `config/database.php`, three ROLES over it — so row
 * locks would serialise the two even wearing different roles; they are named
 * the same so that neither file has to be read to trust the other.
 */
class Superadmin extends Command
{
    protected $signature = 'piju:superadmin
                            {action : grant, revoke or list}
                            {email? : The account, by the address they sign in with}';

    protected $description = 'Grant or revoke the superadmin flag, or list who holds it';

    /**
     * The connection the flag is decided and written on.
     *
     * ⚠️ THE SAME NAME `SystemUsersController::FLAG_CONNECTION` CARRIES, AND
     * THAT IS THE POINT OF NAMING IT. Two files hold one invariant; they are
     * only safe against each other while they lock the same rows, in the same
     * order, from the same place.
     */
    private const FLAG_CONNECTION = 'pgsql_provisioning';

    /** {@see revokeUnderLock()}: the flag moved, and the act is recorded. */
    private const FLAG_CHANGED = 'changed';

    /**
     * {@see revokeUnderLock()}: already in the state asked for. Reported, not
     * treated as a success worth an audit line.
     */
    private const FLAG_UNCHANGED = 'unchanged';

    /**
     * {@see revokeUnderLock()}: they hold the flag and nobody else does, so
     * taking it away would shut `/system` for the whole deployment.
     */
    private const FLAG_LAST = 'last';

    public function handle(): int
    {
        $action = strtolower(trim((string) $this->argument('action')));

        if ($action === 'list') {
            return $this->list();
        }

        if (!in_array($action, ['grant', 'revoke'], true)) {
            $this->error("Unknown action '{$action}': use grant, revoke or list.");

            return self::FAILURE;
        }

        $email = trim((string) $this->argument('email'));

        if ($email === '') {
            $this->error("{$action} needs an email address.");

            return self::FAILURE;
        }

        $user = User::where('email', $email)->first();

        if ($user === null) {
            $this->error("No account signs in as {$email}.");

            return self::FAILURE;
        }

        $wanted = $action === 'grant';

        // ⚠️ THE LAST ONE CANNOT BE REVOKED INTO NOBODY. A deployment with no
        // superadmin has a system section nobody can open and no way back but
        // the database — which is where this command exists not to send
        // anybody.
        //
        // ⚠️ AND FOLDING THE COUNT INTO THE UPDATE DID NOT CLOSE THAT, WHICH IS
        // WHY IT IS A LOCK NOW. The guard was first its own `select count(*)` a
        // few lines above the write; it then became
        // `and (select count(*) from users where is_superadmin) > 1` inside the
        // update itself, which looks atomic and is not. PostgreSQL runs at READ
        // COMMITTED: each statement takes its own snapshot and a scalar
        // subquery takes NO LOCKS, so two revokes aimed at DIFFERENT rows — two
        // shells, or a shell and the `/system/users/{user}` page — have no row
        // in common and never wait for one another. Both counted two, both
        // wrote, and the product was left with ZERO superadmins and `/system`
        // shut to everybody. The only way back is this command, from a shell on
        // the production host. So the decision is taken with `for update`, on
        // the connection that then does the write, inside one transaction:
        // {@see revokeUnderLock()}.
        $connection = DB::connection(self::FLAG_CONNECTION);

        // ⚠️ A GRANT TAKES NO LOCK, DELIBERATELY. It can only RAISE the number
        // of superadmins, so it cannot violate the invariant and has no floor
        // to fall through; there is nothing for a second session to race it to.
        // Its only zero is an account that already holds the flag.
        $outcome = $wanted
            ? ($connection->update(
                'update users set is_superadmin = true, updated_at = ? where id = ? and is_superadmin = false',
                [now(), $user->id]
            ) === 1 ? self::FLAG_CHANGED : self::FLAG_UNCHANGED)
            : self::revokeUnderLock($connection, (int) $user->id);

        if ($outcome !== self::FLAG_CHANGED) {
            // Which refusal this is was settled under the lock, not by a second
            // `select` afterwards — that read used to live here and could
            // describe a database another session had already moved on from.
            if ($outcome === self::FLAG_LAST) {
                $this->error("{$email} is the only superadmin; grant somebody else first.");

                return self::FAILURE;
            }

            $this->info("{$email} " . ($wanted ? 'is already a superadmin.' : 'is not a superadmin.'));

            return self::SUCCESS;
        }

        // ⚠️ RECORDED WITH NO ACTOR, WHICH IS THE HONEST ANSWER. There is no
        // request and no session here, so `SystemAudit` writes a null actor and
        // the log reads "from the console" — the alternative, naming the shell
        // user, would be a name the product cannot check. Granting somebody the
        // superadmin flag is the largest single act in the product and the one
        // most obviously worth a line: from here they can erase any account in
        // it. Resolved rather than injected because the flip happens below
        // `handle()`, which is where the container's injection reaches.
        app(SystemAudit::class)->user(
            $wanted ? SystemAudit::SUPERADMIN_GRANTED : SystemAudit::SUPERADMIN_REVOKED,
            (int) $user->id,
            $email,
            ['command' => 'piju:superadmin']
        );

        $this->info($wanted
            ? "{$email} is now a superadmin and can open /system."
            : "{$email} is no longer a superadmin.");

        return self::SUCCESS;
    }

    /**
     * Decide the last-superadmin question under a row lock, then write.
     *
     * ⚠️ THE TWIN OF `SystemUsersController::revokeUnderLock()`, WORD FOR WORD
     * IN ITS SQL, AND IT HAS TO STAY THAT WAY. The two are the only writers of
     * `users.is_superadmin` in the product and they hold one invariant between
     * them; a change to the predicate or the lock order here that is not made
     * there re-opens the race, or turns it into a deadlock. They are duplicated
     * rather than shared because a console command and a controller have no
     * honest common home, and because the duplication is two files a grep for
     * `is_superadmin` finds together.
     *
     * ⚠️ `select .. for update` IS THE LOCK, NOT A READ. It holds every row it
     * returns until this transaction commits, so a concurrent revoke — another
     * shell, or the `/system/users/{user}` page — waits here instead of taking
     * its own snapshot, counting the same superadmins and writing over this
     * decision. Once the lock is granted PostgreSQL re-checks
     * `is_superadmin = true` against the newest COMMITTED row version, so a
     * session that waited does not count the row the other one just cleared.
     *
     * ⚠️ `order by id` IS LOAD-BEARING, AND IT IS EXACTLY THE LINE A LATER
     * READER DELETES AS REDUNDANT BECAUSE NOTHING READS THE ORDER. Both call
     * sites lock this same set; two sessions taking it in DIFFERENT orders each
     * end up holding a row the other wants, and PostgreSQL settles that by
     * killing one of them with a deadlock error. Ordered the same, they queue.
     * A bare `select` returns rows in whatever order the plan produces, which
     * is not a promise. Change it here and you must change it there.
     *
     * @param Connection $connection The connection that then does the write —
     *        a lock belongs to a PostgreSQL SESSION, so it cannot be another.
     * @param int $user
     * @return string One of the three `FLAG_*` outcomes.
     */
    private static function revokeUnderLock(Connection $connection, int $user): string
    {
        return $connection->transaction(static function () use ($connection, $user): string {
            // ⚠️ `selectFromWriteConnection`, NOT `select`. A lock belongs to
            // the session that took it, and Laravel's `select()` reaches for
            // the READ pdo — which happens to be this same handle today, both
            // because no replica is configured and because `getReadPdo()`
            // returns the write one inside a transaction. Neither of those is
            // a promise, and the day one of them changes this would take its
            // lock on a connection that never writes: green, silent, and no
            // guard at all.
            $held = $connection->selectFromWriteConnection(
                'select id from users where is_superadmin = true order by id for update'
            );

            $ids = array_map(static fn (object $row): int => (int) $row->id, $held);

            if (!in_array($user, $ids, true)) {
                return self::FLAG_UNCHANGED;
            }

            if (count($ids) < 2) {
                return self::FLAG_LAST;
            }

            // ⚠️ `is_superadmin = true` STAYS ON THE WRITE though the lock has
            // already proved it: it keeps the statement true wherever it is
            // read, and keeps "already revoked" a zero rather than a write that
            // reports success over nothing.
            return $connection->update(
                'update users set is_superadmin = false, updated_at = ? where id = ? and is_superadmin = true',
                [now(), $user]
            ) === 1 ? self::FLAG_CHANGED : self::FLAG_UNCHANGED;
        });
    }

    private function list(): int
    {
        $rows = User::where('is_superadmin', true)
            ->orderBy('email')
            ->get(['id', 'email', 'full_name', 'is_active']);

        if ($rows->isEmpty()) {
            $this->warn('Nobody is a superadmin. Grant one: php artisan piju:superadmin grant <email>');

            return self::SUCCESS;
        }

        $this->table(
            ['id', 'email', 'name', 'active'],
            $rows->map(static fn (User $u): array => [
                $u->id, $u->email, (string) $u->full_name, $u->is_active ? 'yes' : 'no',
            ])->all()
        );

        return self::SUCCESS;
    }
}
