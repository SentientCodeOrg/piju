<?php

namespace Tests\Feature;

use App\Console\TenantAwareCommand;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The class that exists to stop a nightly job reporting success over a database
 * row-level security has hidden from it — tested by provoking that case.
 *
 * ⚠️ IT HAD NO TESTS AT ALL, which is the wrong state for the one guard whose
 * whole subject is a failure that produces no error, no log line and no
 * different exit code. Eleven ported commands are about to be moved onto it.
 *
 * ⚠️ AND ITS ESCAPE HATCH WAS ONLY REACHABLE IN THE BRANCH THAT NEEDED IT.
 * `assertNotBlind()` reads `--allow-empty`, and reads it only after deciding the
 * run is blind, so a subclass that never declared the option ran clean for
 * months and then threw `InvalidArgumentException: The "allow-empty" option does
 * not exist` on the one night the guard fired — pointing the operator at the
 * option instead of at the missing tenant context. The base class declares it
 * now, and {@see test_a_subclass_gets_allow_empty_without_declaring_it} is why.
 */
class TenantAwareCommandTest extends TestCase
{
    use BuildsTaskSchema;

    private int $otherTenant;

    /**
     * Register the fixture commands. Artisan resolves by name, so this has to
     * happen before any artisan() call in the test.
     */
    protected function setUp(): void
    {
        parent::setUp();

        Artisan::registerCommand(new FixtureBlindnessCommand());
        Artisan::registerCommand(new FixtureEachTenantCommand());
        Artisan::registerCommand(new FixtureRosterCommand());
        Artisan::registerCommand(new FixtureExplodingCommand());
        Artisan::registerCommand(new FixtureExitCodeCommand());

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 41, 'name' => 'Owner', 'email' => 'owner@example.test', 'password' => 'x'],
        ]);

        $this->otherTenant = (new TenantProvisioner())->workspace('Second Org', ownerId: 41);
    }

    /**
     * A team under the default tenant, so there is something for a wrong
     * context to be blind to.
     */
    private function seedTeamInDefaultTenant(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        DB::table('teams')->insert([
            'tenant_id' => self::TENANT,
            'name' => 'Visible only to tenant 1',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    // ------------------------------------------------- the option itself

    /**
     * THE FIX. FixtureBlindnessCommand's signature does not mention
     * `--allow-empty`; the base class must still offer it.
     */
    public function test_a_subclass_gets_allow_empty_without_declaring_it(): void
    {
        $command = new FixtureBlindnessCommand();

        $this->assertStringNotContainsString(
            'allow-empty',
            $command->declaredSignature(),
            'The fixture must NOT declare the option, or this test proves nothing.'
        );

        $this->assertTrue(
            $command->getDefinition()->hasOption('allow-empty'),
            'Every TenantAwareCommand must accept --allow-empty, whatever its own signature says.'
        );
    }

    // ------------------------------------------------- the guard firing

    /**
     * ⚠️ THE CASE THE WHOLE CLASS EXISTS FOR. A context that names a tenant with
     * no rows, while rows exist under another: every query returns zero, nothing
     * errors, and without the guard the command reports success.
     */
    public function test_it_refuses_when_rows_exist_that_the_context_cannot_see(): void
    {
        $this->seedTeamInDefaultTenant();

        TenantContext::apply([$this->otherTenant], $this->otherTenant);

        $this->assertSame(0, DB::table('teams')->count(), 'the premise: the context is blind');
        $this->assertGreaterThan(
            0,
            DB::connection('pgsql_reporting')->table('teams')->count(),
            'the premise: the rows are really there'
        );

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Refusing to report success');

        $this->artisan('fixture:blindness');
    }

    /**
     * The same run, waved through explicitly. The point is that it takes a
     * DECISION — a flag someone typed — rather than silence.
     */
    public function test_allow_empty_warns_and_continues(): void
    {
        $this->seedTeamInDefaultTenant();

        TenantContext::apply([$this->otherTenant], $this->otherTenant);

        $this->artisan('fixture:blindness', ['--allow-empty' => true])
            ->expectsOutputToContain('0 of')
            ->assertExitCode(0);
    }

    /**
     * A tenant that genuinely has nothing is NOT blindness, and must not need a
     * flag — otherwise every new workspace's first night is a false alarm and
     * operators learn to pass --allow-empty always, which retires the guard.
     */
    public function test_a_genuinely_empty_table_passes_without_the_flag(): void
    {
        TenantContext::apply([$this->otherTenant], $this->otherTenant);

        $this->artisan('fixture:blindness')->assertExitCode(0);
    }

    // ------------------------------------------------- the memoised roster

    /**
     * ⚠️ THE CONTEXT MOVING IS NOT ENOUGH. Directory is a container singleton
     * and memoises the roster it read from `tenant_users`; a sweep that only
     * changed the context would hand the second workspace's digest to the
     * FIRST workspace's people, with no error and a plausible count. Row-
     * level security cannot help — those rows were fetched under a context that
     * was correct when they were read.
     *
     * Asserted on the ROSTER each visit sees, not on whether flush() was
     * called: a spy on the call proves the wiring and not the effect, and it is
     * the effect that was wrong.
     */
    public function test_each_tenant_sees_its_own_roster_and_not_the_previous_one(): void
    {
        // The default tenant keeps its own member; the second gets a different
        // one, so a stale answer is a DIFFERENT id rather than a missing one.
        $here = $this->admin('here');

        // ⚠️ THE PROVISIONING CONNECTION, because this row belongs to the OTHER
        // workspace and row-level security is doing its job: an INSERT lands
        // in the active tenant and refuses any other, which is 42501 here and
        // is the rule the rest of this file relies on.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->otherTenant,
            'user_id' => $this->admin('there')->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        FixtureRosterCommand::$seen = [];
        $this->artisan('fixture:roster')->assertExitCode(0);

        $rosters = FixtureRosterCommand::$seen;

        $this->assertArrayHasKey(self::TENANT, $rosters);
        $this->assertArrayHasKey($this->otherTenant, $rosters);
        $this->assertContains((int) $here->id, $rosters[self::TENANT]);
        $this->assertNotContains(
            (int) $here->id,
            $rosters[$this->otherTenant],
            'the second workspace must not be handed the first one\'s people'
        );
    }

    // ------------------------------------------------- eachTenant

    /**
     * Every tenant is visited, and the context is that tenant's while it is —
     * which is what makes a per-tenant sweep complete rather than a sweep of
     * whichever tenant happened to be active.
     */
    public function test_each_tenant_visits_every_tenant_with_its_own_context(): void
    {
        FixtureEachTenantCommand::$seen = [];

        $this->artisan('fixture:each-tenant')->assertExitCode(0);

        $expected = DB::connection('pgsql_reporting')
            ->table('tenants')->orderBy('id')->pluck('id')->map(fn ($id) => (int) $id)->all();

        $this->assertSame($expected, FixtureEachTenantCommand::$seen);
        $this->assertGreaterThan(1, count($expected), 'the premise: more than one tenant exists');
    }

    /**
     * ⚠️ THE CONTEXT THE CALLER HAD IS PUT BACK. A command that leaves the last
     * tenant's context behind in a worker turns the next job on that worker into
     * a cross-tenant read — but an unconditional CLEAR is wrong for the opposite
     * reason, and only in-process. Artisan::call() from a test or a request runs
     * in the caller's process, so clearing destroys the context the caller was
     * working in and every read after the call comes back empty. Two purge tests
     * found exactly that, counting 0 rows where they had just written 1.
     */
    public function test_each_tenant_puts_the_callers_context_back(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->artisan('fixture:each-tenant')->assertExitCode(0);

        $context = TenantContext::current();

        $this->assertSame([self::TENANT], $context['ids'], 'the caller was working in this span');
        $this->assertSame(self::TENANT, $context['active']);
    }

    /**
     * And a caller that had none still has none — which is the property the
     * clear was there for, and the shape every scheduled run actually has.
     */
    public function test_a_caller_with_no_context_is_left_with_none(): void
    {
        TenantContext::clear();

        $this->artisan('fixture:each-tenant')->assertExitCode(0);

        $context = TenantContext::current();

        $this->assertSame([], $context['ids'], 'the last tenant swept must not linger');
        $this->assertSame(0, $context['active'], 'nor become the active tenant for the next job');
    }

    // ------------------------------------------------- the exit code

    /**
     * ⚠️ A FAILING TENANT FAILS THE RUN, AND THIS WAS NEARLY LOST IN THE
     * CONVERSION. `tasks:purge-deleted` and `tasks:send-digest` both exited
     * non-zero when their own error counters were, which is the only signal the
     * scheduler's logging has that a run did something it should not have.
     * Wrapping them in a sweep that always returned SUCCESS would have deleted
     * that signal silently — same log lines, same counts, exit 0 for ever.
     *
     * Asserted on the code the COMMAND returns, not on what the callback did: a
     * test that checked the callback would pass against a sweep that ignored it,
     * which is exactly the state this is here to prevent.
     */
    public function test_a_tenant_that_fails_fails_the_whole_run(): void
    {
        FixtureExitCodeCommand::$failOn = $this->otherTenant;

        $this->artisan('fixture:exit-code')->assertExitCode(1);
    }

    /**
     * And a clean sweep still says so — otherwise the assertion above passes
     * against a command that has simply become unable to succeed.
     */
    public function test_a_clean_sweep_still_reports_success(): void
    {
        FixtureExitCodeCommand::$failOn = null;

        $this->artisan('fixture:exit-code')->assertExitCode(0);
    }

    /**
     * ⚠️ THE LAST NON-ZERO WINS, so a sweep does not stop reporting a failure
     * because a later tenant was fine. Tenant order is by id, so failing on the
     * FIRST and succeeding after is the case that would be masked by keeping
     * only the final callback's answer.
     */
    public function test_an_early_failure_is_not_masked_by_a_later_success(): void
    {
        FixtureExitCodeCommand::$failOn = self::TENANT;

        $this->artisan('fixture:exit-code')->assertExitCode(1);
    }

    /**
     * ⚠️ INCLUDING WHEN THE GUARD REFUSES, which is the case that most needs it:
     * the point of that throw is that somebody investigates, and leaving the
     * last tenant's context set while they do would have them reading a database
     * that is not the one they think it is.
     */
    public function test_the_context_is_put_back_even_when_the_sweep_throws(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        try {
            $this->artisan('fixture:blows-up');
        } catch (\RuntimeException) {
            // expected
        }

        $context = TenantContext::current();

        $this->assertSame([self::TENANT], $context['ids']);
        $this->assertSame(self::TENANT, $context['active']);
    }
}

/**
 * A command that only asks whether it can see what exists. `readsFrom` is
 * `teams` because that table is tenant-scoped and the fixture can put a row in
 * one tenant and ask from another.
 */
class FixtureBlindnessCommand extends TenantAwareCommand
{
    protected $signature = 'fixture:blindness';
    protected $description = 'Fixture: assert the current context is not blind.';

    /** @var array<int, string> */
    protected array $readsFrom = ['teams'];

    /** The signature as written, so a test can prove what it does NOT declare. */
    public function declaredSignature(): string
    {
        return $this->signature;
    }

    public function handle(): int
    {
        $this->assertNotBlind();

        return self::SUCCESS;
    }
}

/** A command that sweeps every tenant and records the order it saw them in. */
class FixtureEachTenantCommand extends TenantAwareCommand
{
    protected $signature = 'fixture:each-tenant';
    protected $description = 'Fixture: visit every tenant.';

    /** @var array<int, int> Tenant ids visited, in order. */
    public static array $seen = [];

    public function handle(): int
    {
        self::$seen = [];

        return $this->eachTenant(function (object $tenant): void {
            self::$seen[] = (int) $tenant->id;
        });
    }
}

/** A command that records the roster each tenant's visit can see. */
class FixtureRosterCommand extends TenantAwareCommand
{
    protected $signature = 'fixture:roster';
    protected $description = 'Fixture: record each tenant\'s roster.';

    /** @var array<int, int[]> Tenant id => user ids visible during its visit. */
    public static array $seen = [];

    public function handle(): int
    {
        self::$seen = [];

        return $this->eachTenant(function (object $tenant): void {
            self::$seen[(int) $tenant->id] = app(\App\Contracts\HostDirectory::class)->viewerIds();
            // ⚠️ THE INTERFACE, NOT THE CLASS. HostDirectory is the singleton;
            // resolving App\Support\Directory directly builds a FRESH instance
            // with an empty memo every visit, so this test would pass with the
            // flush removed — it would be asserting that a new object has not
            // cached anything yet.
        });
    }
}

/** A sweep whose per-tenant work throws, to prove the context is still put back. */
class FixtureExplodingCommand extends TenantAwareCommand
{
    protected $signature = 'fixture:blows-up';
    protected $description = 'Fixture: throw part-way through a sweep.';

    public function handle(): int
    {
        return $this->eachTenant(static function (object $tenant): void {
            throw new \RuntimeException('the work failed on tenant ' . $tenant->id);
        });
    }
}

/** A sweep where one named tenant's work reports a failure. */
class FixtureExitCodeCommand extends TenantAwareCommand
{
    protected $signature = 'fixture:exit-code';
    protected $description = 'Fixture: fail on one tenant.';

    /** Tenant whose work returns non-zero, or null for a clean run. */
    public static ?int $failOn = null;

    public function handle(): int
    {
        return $this->eachTenant(static fn (object $tenant): int => (int) $tenant->id === self::$failOn ? 1 : 0);
    }
}
