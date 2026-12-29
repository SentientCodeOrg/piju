<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\DB;

abstract class TestCase extends BaseTestCase
{
    /**
     * ⚠️ THE SUITE DOES NOT USE `RefreshDatabase`, AND THE REASON IS NOT SPEED.
     *
     * Three separate things break under row-level security, each silently:
     *
     *  1. `RefreshDatabase` transacts only the DEFAULT connection. Rows written
     *     through `pgsql_provisioning` are never rolled back and leak into the
     *     next test, which then dies on a duplicate key somewhere unrelated.
     *     Listing the others in `$connectionsToTransact` does not help: separate
     *     transactions against one database cannot see each other's uncommitted
     *     rows, so a provisioned fixture is invisible to the assertions.
     *
     *  2. Aliasing the connections to one object fixes that and breaks the point
     *     of having them — the provisioner then runs under RLS and cannot create
     *     a tenant at all.
     *
     *  3. `DELETE` IS FILTERED BY RLS. A `DELETE FROM tenants` with no tenant
     *     context deletes nothing and reports `DELETE 0` while eight rows sit
     *     there. Any cleanup built on DELETE therefore succeeds and does nothing
     *     — measured 2026-09-01.
     *
     * `TRUNCATE` is not filtered, so cleanup is explicit and truncation-based.
     * It is slower than a rollback, and correct, and that is the trade this
     * design forces.
     */
    protected array $keepTables = ['migrations'];

    /** Migrations are not run by a trait any more, so the suite runs them itself, once. */
    private static bool $migrated = false;

    /**
     * Whether tests/bootstrap.php copied this worker's schema from the
     * template, so the first `migrate:fresh` can be skipped.
     *
     * ⚠️ READ ONCE, AT CLASS LOAD, AND SPENT ONCE. It answers "is the schema
     * already here" for the first test of the process and nothing after it.
     */
    private static ?bool $templateSchema = null;

    /**
     * Set by {@see \Tests\Concerns\BuildsTaskSchema::dropTableForTest()}, which
     * removes a table on purpose and cannot put it back — see the reasoning
     * there for why a transaction is not an option.
     */
    public static function scheduleSchemaRebuild(): void
    {
        self::$migrated = false;
    }

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ `@vite` THROWS WITHOUT A BUILD, so a suite that renders views needs
        // a stand-in or every page test fails on a missing manifest rather than
        // on anything the test is about. NOT `withoutVite()`, which emits
        // nothing and thereby satisfies every `assertStringNotContainsString`
        // about a script for free -- see Tests\Support\ResolvingVite, which
        // names what the entry actually imports instead.
        $this->app->instance(\Illuminate\Foundation\Vite::class, new \Tests\Support\ResolvingVite());

        if (self::$templateSchema === null) {
            self::$templateSchema = ((string) (getenv('PIJU_TEST_SCHEMA_READY')
                ?: ($_SERVER['PIJU_TEST_SCHEMA_READY'] ?? ''))) === '1';
        }

        if (! self::$migrated) {
            // ⚠️ THE SCHEMA IS USUALLY ALREADY HERE NOW. tests/bootstrap.php
            // creates this worker's database with `CREATE DATABASE .. TEMPLATE`,
            // a file-level copy of a schema migrated once — measured, 350ms
            // against the 14.7 SECONDS the line below costs, and that line was
            // paid once per worker PROCESS, so a twelve-worker run replayed
            // twenty-seven migrations twelve times. The flag is set only when
            // the copy actually happened; every failure over there falls back
            // to here, slower and correct.
            //
            // ⚠️ AND IT ANSWERS THE FIRST QUESTION ONLY. `scheduleSchemaRebuild()`
            // exists because a test DROPPED A TABLE on purpose, and no copy made
            // before that can put it back — so the template is spent here and
            // `migrate:fresh` answers every rebuild after it.
            if (self::$templateSchema) {
                self::$templateSchema = false;
            } else {
                // `migrate` is a no-op once a migration is recorded, so an
                // EDITED migration would never reach the test database and the
                // suite would assert against a schema nobody has any more.
                // Fresh, once.
                $this->artisan('migrate:fresh', ['--force' => true])->run();
            }

            self::$migrated = true;
            // A rebuilt schema is an empty one, and the tally from before it
            // names tables that may not exist any more.
            self::$written = [];
            self::$sweepEverything = true;
        }

        // ⚠️ AND A FULL SWEEP AT EVERY CLASS BOUNDARY, WHICH IS WHAT BOUNDS
        // THE RISK THE TALLY TAKES ON. Within a class the tally is checkable by
        // reading the tests either side of it; across a boundary the previous
        // class may be any of 250, and one row it left behind reads as a defect
        // in whatever runs next — `TaskPurgeTest` selecting the oldest deleted
        // task and finding somebody else's is exactly the shape of it. On the
        // test cluster this costs ~250ms per class, about a second of wall
        // clock across a parallel run, and it is the difference between a
        // tracked reset and a trusted one.
        if (static::class !== self::$lastClass) {
            self::$lastClass = static::class;
            self::$sweepEverything = true;
        }

        // ⚠️ THE STATIC CACHES, WHICH A TRUNCATE CANNOT REACH. `Settings` and
        // `AdminAuthService` memoise in class properties that outlive a test —
        // so a row emptied here is still being answered from PHP memory by the
        // next one, and a test that passes alone fails in its file for a reason
        // no fixture explains. Individual files had learnt to call these; the
        // suite owes it to all of them, and doing it here is what stops the
        // next file having to find out.
        \App\Support\Settings::clearCache();
        \App\Services\Admin\AdminAuthService::clearCache();

        $this->resetConnections();
        $this->truncateEverything();
        $this->seedDefaultTenant();

        // ⚠️ LAST, AFTER THE SEED, AND THAT ORDER IS THE WHOLE TRICK. The two
        // lines above are writes like any other; recorded, they would put
        // `tenants` in the tally on every test, so every test would truncate it
        // and re-seed it and the skip below would never fire. What the reset
        // owes cleaning is what the TEST BODY dirtied.
        $this->watchWrites();
    }

    /**
     * Which tables have been written since the last reset.
     *
     * ⚠️ WHY THIS EXISTS: `TRUNCATE` costs by the TABLE, not by the row.
     * Measured on this schema — 5 tables 67ms, 15 tables 87ms, 78 tables 816ms
     * — while a whole 16-test file was found to write 18 of the 78. Emptying
     * all of them after every test was ~90% of a test's fixed cost and ~85% of
     * the suite's wall clock.
     *
     * @var array<string, true>
     */
    private static array $written = [];

    /**
     * When the next reset must empty EVERYTHING rather than the tally.
     *
     * ⚠️ TRUE AT THE START OF A PROCESS, because this one inherits whatever the
     * last run left in the database, and true again after anything this file
     * could not read as a write against a named table. A tally that is not sure
     * is not a tally: the safe answer is the old behaviour, paid once.
     */
    private static bool $sweepEverything = true;

    /**
     * Whether the last reset emptied `tenants`, and therefore whether the seed
     * has anything to write.
     */
    private static bool $tenantWiped = true;

    /** The class the last test belonged to, for the boundary sweep above. */
    private static ?string $lastClass = null;

    /**
     * Tables the tally cannot see, and must therefore always empty.
     *
     * ⚠️ THE TALLY WATCHES LARAVEL'S CONNECTIONS, and a write that goes round
     * them is invisible to it. `App\Services\Ai\AiUsage` takes a bare PDO —
     * `Database::getConnection()` — and prepares its own INSERT, so neither
     * `beforeExecuting` nor the `QueryExecuted` listener ever hears about it,
     * and `ai_usage` kept rows across tests inside one class. Measured on
     * TasksAiMeterTest, where a test asserting "a free failure records nothing"
     * counted the row the test before it had written.
     *
     * ⚠️ THIS LIST IS THE HOLE, NAMED. Anything added here is cheap — one more
     * table in a TRUNCATE that already names several — but a raw-PDO writer
     * that is NOT here leaks silently, in the direction that makes a test pass
     * for the wrong reason as often as it fails. Grep for `->prepare(` outside
     * the query builder before assuming a table is safe.
     *
     * @var array<int, string>
     */
    private const ALWAYS_EMPTY = ['ai_usage'];

    /**
     * Statements that write nothing, so the tally may ignore them.
     *
     * ⚠️ `select` COVERS `select set_config(...)`, which is how TenantContext
     * sets the active tenant — the single most-run statement in this suite.
     *
     * ⚠️ `with` IS DELIBERATELY ABSENT. A CTE may carry `delete`/`update`
     * inside it, so it falls through to the sweep.
     */
    private const READ_ONLY = [
        'select', 'show', 'set', 'begin', 'start transaction', 'commit',
        'rollback', 'savepoint', 'release', 'explain', 'analyze', 'vacuum',
        'listen', 'unlisten', 'deallocate', 'discard', 'alter sequence',
        'comment on', 'reset',
    ];

    /**
     * Record every write the test body makes, on all three connections.
     *
     * ⚠️ TWO HOOKS, NOT ONE, AND THEY CATCH DIFFERENT MISSES.
     * `beforeExecuting` fires on the ATTEMPT, which is what a suite about
     * row-level security needs: a refused INSERT still consumed a sequence
     * value, and the only way to put that sequence back is to truncate the
     * table with RESTART IDENTITY. `QueryExecuted` fires on the app's
     * dispatcher instead of on a Connection object, so it survives a test that
     * calls `DB::purge()` mid-body and throws the hooked connection away —
     * which several tenancy tests do.
     *
     * @return void
     */
    protected function watchWrites(): void
    {
        $note = static function (string $query): void {
            self::noteWrite($query);
        };

        foreach (['pgsql', 'pgsql_provisioning', 'pgsql_reporting'] as $name) {
            try {
                // Resolving a connection does NOT open a socket — the PDO is a
                // closure Laravel calls on the first query — so this costs
                // nothing on a connection the test never uses.
                DB::connection($name)->beforeExecuting(static function ($query) use ($note): void {
                    $note((string) $query);
                });
            } catch (\Throwable $e) {
                // A connection this environment does not define is not an error
                // here, exactly as in resetConnections().
            }
        }

        $this->app['events']->listen(
            \Illuminate\Database\Events\QueryExecuted::class,
            static function ($event) use ($note): void {
                $note((string) $event->sql);
            }
        );
    }

    /**
     * Read one statement and file the table it writes to.
     *
     * @param string $query
     * @return void
     */
    private static function noteWrite(string $query): void
    {
        if (self::$sweepEverything) {
            return;
        }

        $head = strtolower(ltrim($query));

        foreach (self::READ_ONLY as $prefix) {
            if (str_starts_with($head, $prefix)) {
                return;
            }
        }

        // Our own reset, and the sequence restart beside it.
        if (str_starts_with($head, 'truncate')) {
            return;
        }

        // ⚠️ THE SCHEMA PREFIX IS OPTIONAL AND MUST BE SKIPPED, not captured.
        // Laravel writes `insert into "tasks"`, but raw SQL in this repository
        // writes `public.tasks` — and a tally that recorded `public` as the
        // table would leave the real one full and truncate nothing.
        if (preg_match('/^(?:insert\s+into|update|delete\s+from|copy)\s+(?:only\s+)?(?:"?[a-z0-9_]+"?\.)?"?([a-z0-9_]+)"?/', $head, $found) === 1) {
            self::$written[$found[1]] = true;

            return;
        }

        // ⚠️ ANYTHING ELSE IS A SWEEP, and DDL is the case that matters: a test
        // that drops or rebuilds a table has changed what "every table" even
        // means. Cheaper to empty the schema once than to reason about it.
        self::$sweepEverything = true;
    }

    /**
     * Every fixture runs inside one workspace.
     *
     * The moved tests were written for a product where one database WAS one
     * workspace, so they create people and expect them to see things. Here a
     * person sees nothing until they belong to a tenant and the connection is
     * told which — so the suite provides tenant 1 and puts the context on the
     * connection before any test body runs.
     */
    protected function seedDefaultTenant(): void
    {
        // ⚠️ NOTHING TO DO WHEN THE ROW WAS NEVER TAKEN AWAY. The reset only
        // empties what the last test wrote, so on a test that never touched
        // `tenants` the seeded workspace is still sitting there — and this
        // early return is what keeps the SECOND connection out of the test
        // entirely. `pgsql_provisioning` is a separate PDO with its own
        // handshake, measured at 38ms to open, and the row it was re-writing
        // was identical to the one already there.
        if (! self::$tenantWiped) {
            \App\Support\Tenancy\TenantContext::apply([self::TENANT], self::TENANT);

            return;
        }

        self::$tenantWiped = false;

        // ⚠️ `insertOrIgnore`, FOR THE SAME REASON THE RESET ABOVE EXISTS. If a
        // truncate is ever skipped — an aborted session, a table added to
        // `keepTables`, a future cleanup that misses one — the tenant is
        // already there and a bare insert turns that into a duplicate-key error
        // in every test that follows, which reads as 60 broken tests rather
        // than one skipped truncate. The row is identical either way.
        DB::connection('pgsql_provisioning')->table('tenants')->insertOrIgnore([
            'id' => self::TENANT,
            'name' => 'Test Org',
            'plan' => 'max',
            'max_teams' => 50,
            'max_admins' => 20,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::statement('ALTER SEQUENCE tenants_id_seq RESTART WITH ' . (self::TENANT + 1));

        \App\Support\Tenancy\TenantContext::apply([self::TENANT], self::TENANT);
    }

    /** The tenant every fixture writes into. */
    public const TENANT = 1;

    /**
     * Sentient OS's TestCase memoised which columns a model may fill, and the
     * fixtures dropped that memo whenever they rebuilt a table. Nothing rebuilds
     * tables here, so there is nothing to forget — but the call sites remain.
     */
    protected function forgetGuardableColumns(): void
    {
        \Illuminate\Database\Eloquent\Model::clearBootedModels();
    }

    /**
     * Hand every test a connection with no history on it.
     *
     * ⚠️ POSTGRES ABORTS THE WHOLE TRANSACTION ON ONE FAILED STATEMENT, which
     * MySQL does not, and that turns a single failing test into a cascade. The
     * failure leaves the session in `25P02`, every later statement on it is
     * refused with "current transaction is aborted", and the NEXT test's
     * `truncateEverything()` is one of them — so the tables it meant to empty
     * keep last test's rows and it dies on a duplicate key that has nothing to
     * do with what it was testing. Measured here as
     * `tenants_pkey` collisions appearing in tests whose own subject was fine.
     *
     * ⚠️ AND IT IS A RECONNECT RATHER THAN A ROLLBACK, because Laravel's
     * `transactionLevel()` counts only transactions IT opened. A statement that
     * aborted a server-side transaction leaves the level at zero and the
     * session unusable, so there is nothing for `rollBack()` to find. Throwing
     * the connection away is the only reset that does not depend on the
     * framework having noticed.
     *
     * @return void
     */
    protected function resetConnections(): void
    {
        foreach (['pgsql', 'pgsql_provisioning', 'pgsql_reporting'] as $name) {
            try {
                DB::purge($name);
            } catch (\Throwable $e) {
                // A connection this environment does not define is not an error
                // here: the reset is a precaution, not a requirement.
            }
        }

        // ⚠️ AND `purge()` IS NOT WHAT CLOSES THE SOCKET, WHICH IS THE WHOLE
        // REASON THIS LINE IS HERE. Purging drops the manager's reference, but
        // the Connection it dropped is reachable from a REFERENCE CYCLE the
        // framework leaves behind per test, so its PDO — and the server-side
        // backend — survives until PHP's cycle collector happens to run. It
        // does run, on its own schedule: measured on this suite a worker
        // climbed to 26 backends and collapsed back to 8, over and over.
        //
        // ⚠️ THAT SAWTOOTH IS WHAT EXHAUSTS THE CLUSTER. Multiply a peak
        // nobody chose by `--parallel`'s worker count — one per core — and a
        // run hits `max_connections` from the side, as
        // `SQLSTATE[08006] .. FATAL: sorry, too many clients already` and
        // `remaining connection slots are reserved for roles with the
        // SUPERUSER attribute`, spread across whatever tests happened to be
        // running. Measured 2026-09-03: 49 of a run's 59 failures were this,
        // every one of them a page returning 500 in a test about something
        // else — the misleading-wall-of-regressions shape AGENTS.md warns
        // about, arriving from the connection pool rather than the database.
        //
        // Collecting here makes the release deterministic: the same two files
        // hold flat at 4-5 backends instead of sawtoothing to 26, and a whole
        // parallel run went from a peak of 141 backends to 50. It is not a
        // tax on the suite — the cycles were going to be collected anyway,
        // only later and in a batch: measured at 0.48ms a test, about 230ms
        // per worker across all 4,837 of them.
        gc_collect_cycles();
    }

    protected function truncateEverything(): void
    {
        $tables = DB::select(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
        );

        $names = array_diff(
            array_map(static fn ($t) => $t->tablename, $tables),
            $this->keepTables
        );

        // ⚠️ ONLY WHAT THE LAST TEST WROTE — see $written for the measurements
        // that motivate it. Intersected with what is actually in the schema,
        // because a tally naming a table that has since been dropped would make
        // every reset after it fail on a missing relation.
        //
        // ⚠️ AND `CASCADE` STILL DOES THE REST. A child table holding rows that
        // reference a truncated parent is emptied with it whether or not this
        // tally knows about it, which is the same guarantee the full sweep had.
        if (! self::$sweepEverything) {
            $names = array_intersect(
                $names,
                array_merge(array_keys(self::$written), self::ALWAYS_EMPTY)
            );
        }

        // Whatever this reset was asked to do, the tally starts again — and the
        // seed below needs to know whether its row survived.
        self::$sweepEverything = false;
        self::$written = [];
        self::$tenantWiped = self::$tenantWiped || in_array('tenants', $names, true);

        if ($names === []) {
            return;
        }

        $quoted = implode(', ', array_map(static fn ($n) => '"'.$n.'"', $names));

        // RESTART IDENTITY so ids are comparable between tests; CASCADE because
        // the tenancy tables reference each other.
        DB::statement("TRUNCATE {$quoted} RESTART IDENTITY CASCADE");
    }

    /**
     * Undo anything {@see \Tests\Concerns\BuildsTaskSchema::dropTableForTest()}
     * dropped, including when the test failed before it could tidy up.
     */
    protected function tearDown(): void
    {
        try {
            while (DB::transactionLevel() > 0) {
                DB::rollBack();
            }
        } catch (\Throwable) {
            // A session PostgreSQL has aborted cannot roll back; setUp()'s
            // reconnect is what recovers it.
            DB::purge();
        }

        parent::tearDown();
    }
}
