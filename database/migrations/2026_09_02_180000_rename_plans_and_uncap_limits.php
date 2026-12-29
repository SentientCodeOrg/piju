<?php

use App\Support\Tenancy\Plans;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Three plans renamed, and their ceilings taken off.
 *
 * `free | team | workspace` at 0/5/50 teams and 1/10/20 seats becomes
 * `individual | plus | max` at 0/3/unlimited teams and 1/unlimited/unlimited
 * seats. See {@see Plans} for what each one is now for.
 *
 * ⚠️ `null` HAD NO MEANING ON THESE COLUMNS AND NOW IT IS THE INTERESTING ONE.
 * `0` means "none" and `null` means "as many as you like": two facts a NOT NULL
 * integer cannot tell apart, which is why the old catalogue said 50 teams where
 * it meant unlimited. Fifty is a cap somebody eventually hits for no reason
 * anybody can explain, and the message they get names a number nobody chose.
 *
 * ⚠️ EVERY READER HAS TO BRANCH, AND A MISSED ONE REFUSES EVERYTHING. `$used >=
 * $max` against a null reads as `$used >= 0`, so an unlimited plan would turn
 * away every create while reporting a limit of nought. {@see Plans::roomFor()}
 * is that branch written once; the two checks in `TaskTeamService` and the one
 * on the plan screen all call it.
 *
 * ⚠️ THE DATA MIGRATION RUNS ON `pgsql_provisioning`, AND IT HAS TO. `tenants`
 * is protected with FORCE ROW LEVEL SECURITY, which applies to the table owner —
 * and a migration has no request, so no context, so `app.tenant_ids` is empty
 * and an UPDATE through the application connection matches nothing. It would
 * not error: it would report success and leave every workspace on a plan
 * name nothing in the code recognises any more, which is the failure AGENTS.md
 * names for console work generally. The provisioning role holds BYPASSRLS and
 * is granted UPDATE on this table.
 */
return new class extends Migration
{
    /**
     * ⚠️ NO TRANSACTION, AND WITHOUT THIS THE MIGRATION HANGS FOR EVER.
     * Postgres has transactional DDL, so Laravel wraps a migration in one — and
     * `ALTER TABLE tenants` takes an ACCESS EXCLUSIVE lock that is held until
     * that transaction commits. The data rewrite below then runs on
     * `pgsql_provisioning`, which is a SEPARATE SESSION, and its UPDATE on the
     * same table waits on a lock the migration will not release until the
     * update it is waiting for has finished. Measured: `php artisan migrate`
     * with no output and no error, and a test suite that never starts.
     *
     * Autocommit instead: each ALTER releases its lock the moment it returns,
     * and the provisioning session finds the table free. The cost is that a
     * failure half way leaves the columns nullable with the rows unmapped —
     * which is a state the next run fixes, because both halves are idempotent:
     * DROP NOT NULL on a nullable column is a no-op, and the rename matches
     * only rows still on the old names.
     *
     * @var bool
     */
    public $withinTransaction = false;

    public function up(): void
    {
        // ⚠️ RAW ALTER RATHER THAN A `change()`, because `doctrine/dbal` is not
        // installed and Laravel's column modification needs it on this version.
        // Two statements, and they say exactly what they do.
        DB::statement('ALTER TABLE tenants ALTER COLUMN max_teams DROP NOT NULL');
        DB::statement('ALTER TABLE tenants ALTER COLUMN max_admins DROP NOT NULL');

        $db = DB::connection('pgsql_provisioning');

        foreach (Plans::RENAMED_FROM as $was => $now) {
            $limits = Plans::limits($now);

            // ⚠️ THE PLAN AND ITS TWO LIMITS MOVE TOGETHER, the same rule the
            // plan-change endpoint follows. A row left on the old numbers is a
            // plan that is a label with no effect — the failure that looks
            // exactly like success.
            $db->table('tenants')->where('plan', $was)->update([
                'plan' => $now,
                'max_teams' => $limits['max_teams'],
                'max_admins' => $limits['max_admins'],
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        $db = DB::connection('pgsql_provisioning');

        // ⚠️ THE OLD NUMBERS, NOT THE NEW ONES, because the columns are about to
        // stop accepting null. A workspace that was on `max` had no ceiling;
        // rolling back has to give it one, and 50/20 is the ceiling it had
        // before this migration ran.
        $wasLimits = [
            'free' => ['max_teams' => 0, 'max_admins' => 1],
            'team' => ['max_teams' => 5, 'max_admins' => 10],
            'workspace' => ['max_teams' => 50, 'max_admins' => 20],
        ];

        foreach (Plans::RENAMED_FROM as $was => $now) {
            $db->table('tenants')->where('plan', $now)->update([
                'plan' => $was,
                'max_teams' => $wasLimits[$was]['max_teams'],
                'max_admins' => $wasLimits[$was]['max_admins'],
                'updated_at' => now(),
            ]);
        }

        DB::statement('ALTER TABLE tenants ALTER COLUMN max_teams SET NOT NULL');
        DB::statement('ALTER TABLE tenants ALTER COLUMN max_admins SET NOT NULL');
    }
};
