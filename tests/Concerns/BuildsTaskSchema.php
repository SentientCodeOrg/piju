<?php

namespace Tests\Concerns;

use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Kept as a no-op so the 16 test classes that declare it need no edit.
 *
 * ⚠️ IT USED TO BUILD THE SCHEMA, AND THAT IS THE POINT OF DELETING ITS BODY.
 * In Sentient OS the task tables were assembled per-fixture, three different
 * ways — 97 `MIGRATIONS` lists, 8 `base_path()` requires, 2 `database_path()`
 * requires — which is why a rename could be green in one fixture and red in
 * another, and why adding a table meant remembering three places.
 *
 * Here there is ONE baseline, run once per suite by {@see \Tests\TestCase}, so
 * a fixture cannot disagree with the schema about what exists. Nothing to
 * build.
 *
 * Delete the trait and its `use` lines when the tests are otherwise settled;
 * it is left in place now so that the move's diff stays about the move.
 */
trait BuildsTaskSchema
{
    protected function buildTaskSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * The name 110 call sites actually use. Seventeen of the classes calling it
     * never declared it themselves — they inherited it from this concern's
     * original, which is exactly what a no-op replacement has to keep doing.
     */
    protected function buildSchema(): void
    {
        \App\Support\Settings::clearCache();
    }

    /**
     * A person, and their membership.
     *
     * ⚠️ THE SECOND ARGUMENT USED TO BE MODULE PERMISSIONS AND IS NOW IGNORED.
     * Sentient OS granted `module_tasks_view` / `module_tasks_edit` rows and
     * `Directory::viewerIds()` read them. There is no module gate here — the
     * whole application is the module — so the same question is answered by
     * membership of the tenant, and every caller gets that.
     *
     * The parameter stays so the ~100 call sites need no edit. Access to a
     * SPACE was never decided here in either product; that is per-row, in
     * TaskAccessService.
     *
     * @param array<int,string> $permissions Ignored. See above.
     */
    protected function admin(string $name, array $permissions = []): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => \Tests\TestCase::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * An ADMIN of the workspace — the role that holds settings and billing.
     *
     * ⚠️ `admin()` MAKES A MEMBER, WHICH IS THE ORDINARY PERSON. The two words
     * collide unhelpfully: that method's name is Sentient OS's, where every
     * account was an "admin" of the host, and what it writes here is
     * `tenant_users.role = 'member'`. This is the other role — the one the
     * workspace's own settings screens ask for, and the one
     * `TenantProvisioner` gives whoever creates a workspace.
     *
     * @param string $name
     * @return User
     */
    protected function tenantAdmin(string $name): User
    {
        $user = $this->admin($name);

        DB::table('tenant_users')
            ->where('tenant_id', \Tests\TestCase::TENANT)
            ->where('user_id', (int) $user->id)
            ->update(['role' => \App\Support\Tenancy\Membership::ROLE_ADMIN]);

        return $user;
    }

    /**
     * Somebody signed in who belongs to NO workspace.
     *
     * ⚠️ THE BOUNDARY THAT REPLACED THE MODULE GRANTS. {@see admin()} cannot
     * make one — it always writes the tenant membership, because that is what
     * every other fixture here needs — so a test that wants somebody the
     * product refuses has to build them. In Sentient OS that person was "an
     * admin without `module_tasks_view`"; here there is no module to hold, and
     * the only thing left outside is an account in no workspace.
     *
     * ⚠️ IT IS A REAL STATE, not a contrivance: an account whose last
     * membership was removed while they were signed in is exactly this, and it
     * is the state that crashed My tasks until TaskAccessDenied learnt to
     * render.
     *
     * @param string $name
     * @return User
     */
    protected function memberless(string $name): User
    {
        return User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]));
    }

    /**
     * Drop a table for the duration of ONE test, and rebuild the schema after.
     *
     * ⚠️ THESE TESTS EXIST TO PROVE THE APPLICATION DEGRADES RATHER THAN 500s
     * WHEN A TABLE IS NOT THERE YET — a real posture on an instance that has
     * not run every migration. The drop is the fixture, not an accident.
     *
     * ⚠️ AND IN SENTIENT OS IT WAS FREE, WHICH IS WHY NOTHING RESTORED IT.
     * Every fixture there rebuilt its own tables in setUp(), so a dropped table
     * came back on its own. Here one baseline builds the schema ONCE PER
     * PROCESS, `truncateEverything()` silently skips a table that is already
     * gone, and PostgreSQL commits DDL immediately. So a drop-and-forget
     * removed the table for the REST OF THE RUN, and every later test failed on
     * a relation that existed when the suite started — 272 failures, none of
     * them anywhere near the cause.
     *
     * ⚠️ AND THE OBVIOUS FIX IS THE WRONG ONE. PostgreSQL makes DDL
     * transactional, so wrapping the drop in a transaction and rolling back
     * restores the table exactly — and BREAKS THE ASSERTION THE TEST IS MAKING.
     * The application survives a missing table by catching the error and
     * carrying on; on PostgreSQL that first failed statement ABORTS the
     * transaction, so every query after it dies with 25P02 and the page 500s.
     * Graceful degradation depends on a failed query being survivable, which is
     * true on MySQL and false inside a PostgreSQL transaction.
     *
     * So the drop is real and uncontained, exactly as production would see it,
     * and the schema is rebuilt afterwards instead. {@see \Tests\TestCase::tearDown()}
     */
    /**
     * A second workspace this person belongs to.
     *
     * ⚠️ THROUGH `TenantProvisioner`, WHICH AGENTS.md NAMES AS THE ONLY WAY A
     * TENANT IS CREATED — "Signup cannot use the request connection", because
     * the INSERT policy on `tenants` wants an active tenant that does not exist
     * yet and `INSERT .. RETURNING` applies the SELECT policy to the new row.
     * Two test files had hand-rolled the raw inserts, which duplicated the
     * `tenant_users` column set in places nobody would look when it changes.
     *
     * @param string $name
     * @param User   $member The person to make a member of it.
     * @return int the new tenant id
     */
    protected function secondWorkspace(string $name, User $member): int
    {
        $id = (new \App\Services\TenantProvisioner())->workspace($name, (int) $member->id);

        // ⚠️ THE CONTEXT IS PUT BACK. `workspace()` writes over the
        // provisioning connection and leaves nothing applied to this one, but a
        // caller that then reads through the application role needs the
        // membership list to include what it just made.
        \App\Support\Tenancy\TenantContext::apply(
            \App\Support\Tenancy\TenantContext::membershipsFor((int) $member->id),
            \Tests\TestCase::TENANT
        );

        return $id;
    }

    /**
     * Drop a COLUMN for the duration of ONE test, and rebuild the schema after.
     *
     * ⚠️ THE SAME TRAP AS {@see dropTableForTest()}, one level down, and it had
     * no helper. PostgreSQL commits DDL immediately and this suite builds the
     * schema ONCE PER PROCESS, so a column dropped and forgotten is gone for
     * every test after it — in that file and in whatever the worker runs next.
     * Measured: `ComposeSettingsScreenTest` dropped
     * `compose_preferences.default_duration_minutes` to prove the tab degrades
     * without it, and the four tests after it then failed on writes that had
     * nothing to do with a length.
     *
     * ⚠️ AND THE REBUILD IS SCHEDULED RATHER THAN DONE HERE, exactly as it is
     * for a table: the next setUp runs `migrate:fresh`, which is the one place
     * that knows how to put the schema back.
     *
     * @param string $table
     * @param string ...$columns
     * @return void
     */
    protected function dropColumnForTest(string $table, string ...$columns): void
    {
        \Illuminate\Support\Facades\Schema::table($table, static function ($blueprint) use ($columns): void {
            $blueprint->dropColumn($columns);
        });

        \Tests\TestCase::scheduleSchemaRebuild();
    }

    protected function dropTableForTest(string ...$tables): void
    {
        foreach ($tables as $table) {
            // ⚠️ CASCADE, BECAUSE OTHER TABLES POINT AT THESE. `Schema::drop()`
            // is a bare `DROP TABLE`, and PostgreSQL refuses one while a
            // foreign key references it (2BP01) — so dropping `tasks` to prove
            // a page degrades without it failed on the arrangement instead.
            // The schema is rebuilt afterwards either way, so taking the
            // dependents with it costs nothing.
            \Illuminate\Support\Facades\DB::statement(
                'DROP TABLE IF EXISTS ' . '"' . str_replace('"', '""', $table) . '" CASCADE'
            );
        }

        \Tests\TestCase::scheduleSchemaRebuild();
    }
}
