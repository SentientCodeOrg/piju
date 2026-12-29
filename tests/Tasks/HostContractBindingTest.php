<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostAi;
use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Contracts\HostFileStore;
use App\Contracts\HostMailer;
use App\Contracts\HostNotifier;
use App\Support\Clock;
use App\Support\Ai;
use App\Support\Directory;
use App\Support\FileStore;
use App\Support\Mailer;
use App\Support\Notifier;
use Carbon\CarbonImmutable;
use DateTimeZone;
use ReflectionClass;
use ReflectionNamedType;
use Tests\TestCase;

/**
 * The six host contracts resolve, and `HostDirectory` resolves to ONE object.
 *
 * ⚠️ A FEATURE TEST, NOT A UNIT ONE, and the plan doc said otherwise. Anything
 * under `tests/Unit/` runs on the plain PHPUnit harness with no container
 * booted — `app()` throws there — so a test about container bindings cannot
 * live in it. `tests/Tasks/` boots the application, which is what this needs.
 *
 * ⚠️ NOTHING HERE TOUCHES THE DATABASE. Unit 1 binds the seam and rewrites no
 * call sites, so the only claims available to test are structural ones. That is
 * deliberate: `Directory`'s queries get their coverage in unit 2,
 * when something actually calls them, and a test that reached for `admins` here
 * would fail under sqlite for reasons that have nothing to do with the binding.
 */
final class HostContractBindingTest extends TestCase
{
    /**
     * Every contract resolves to this instance's implementation of it.
     *
     * @return void
     */
    public function testEveryHostContractResolves(): void
    {
        $expected = [
            HostDirectory::class => Directory::class,
            HostMailer::class    => Mailer::class,
            HostFileStore::class => FileStore::class,
            HostNotifier::class  => Notifier::class,
            HostAi::class        => Ai::class,
            HostClock::class     => Clock::class,
        ];

        foreach ($expected as $contract => $implementation) {
            $resolved = app($contract);

            $this->assertInstanceOf(
                $implementation,
                $resolved,
                $contract . ' should resolve to ' . $implementation
            );
        }
    }

    /**
     * ⚠️ THE ONE BINDING WHOSE LIFETIME IS LOAD-BEARING.
     *
     * `Directory` memoises the grant rosters, the module flag and
     * every person it resolves. Two instances mean two identical
     * `adminIdsWithGrant()` queries per request and a cache that is written
     * once and read never — the exact bug the AppearancePreference singleton
     * exists to prevent, one layer down.
     *
     * @return void
     */
    public function testDirectoryIsASingleton(): void
    {
        $this->assertSame(app(HostDirectory::class), app(HostDirectory::class));
    }

    /**
     * The instance clock answers, and answers the same for everybody.
     *
     * That sameness is today's behaviour stated as a test rather than an
     * accident: `QuietHours` uses the instance's clock deliberately, and a
     * standalone host is where per-reader timezones will arrive.
     *
     * @return void
     */
    public function testClockIsOneClockForEverybody(): void
    {
        $clock = app(HostClock::class);

        $this->assertInstanceOf(DateTimeZone::class, $clock->timezoneFor(1));
        $this->assertInstanceOf(CarbonImmutable::class, $clock->nowFor(1));

        $this->assertSame(
            $clock->timezoneFor(1)->getName(),
            $clock->timezoneFor(2)->getName(),
            'Clock must not vary by reader — see its class comment.'
        );
    }

    /**
     * The joinable projection names a table and two columns.
     *
     * The three `leftJoin('users')` sites in unit 3 build SQL out of this
     * array, so a missing key there is a broken query rather than a type error.
     *
     * @return void
     */
    public function testJoinableProjectionIsComplete(): void
    {
        $joinable = app(HostDirectory::class)->joinable();

        foreach (['table', 'id', 'name'] as $key) {
            $this->assertArrayHasKey($key, $joinable);
            $this->assertNotSame('', $joinable[$key]);
        }
    }

    /**
     * Every implementation really implements its contract, method for method.
     *
     * ⚠️ PHP ALREADY ENFORCES THIS AT COMPILE TIME — the value here is the
     * *count*. A method added to a contract without an implementation is a
     * fatal error somebody will meet in a browser; this fails the suite
     * instead, which is where units 2 to 4 will add methods.
     *
     * @return void
     */
    public function testImplementationsCoverTheirContracts(): void
    {
        $pairs = [
            [HostDirectory::class, Directory::class],
            [HostMailer::class,    Mailer::class],
            [HostFileStore::class, FileStore::class],
            [HostNotifier::class,  Notifier::class],
            [HostAi::class,        Ai::class],
            [HostClock::class,     Clock::class],
        ];

        foreach ($pairs as [$contract, $implementation]) {
            $contractMethods = (new ReflectionClass($contract))->getMethods();
            $class = new ReflectionClass($implementation);

            foreach ($contractMethods as $method) {
                $this->assertTrue(
                    $class->hasMethod($method->getName()),
                    $implementation . ' is missing ' . $method->getName() . '()'
                );

                $this->assertSame(
                    $method->getNumberOfParameters(),
                    $class->getMethod($method->getName())->getNumberOfParameters(),
                    $implementation . '::' . $method->getName() . '() has the wrong arity'
                );
            }
        }
    }

    /**
     * The contracts name no host class in a signature.
     *
     * ⚠️ THIS IS THE WHOLE POINT OF UNIT 1, AS AN ASSERTION. A contract that
     * type-hints `App\Models\User` or returns a `ClaudeResult` has moved the
     * coupling rather than removed it, and a standalone host could not
     * implement it. Arrays and scalars cross the seam; application classes do
     * not.
     *
     * @return void
     */
    public function testContractsExposeNoHostTypes(): void
    {
        $contracts = [
            HostDirectory::class,
            HostMailer::class,
            HostFileStore::class,
            HostNotifier::class,
            HostAi::class,
            HostClock::class,
        ];

        foreach ($contracts as $contract) {
            foreach ((new ReflectionClass($contract))->getMethods() as $method) {
                $types = $method->getParameters();
                $seen = [];

                foreach ($types as $parameter) {
                    $seen[] = $parameter->getType();
                }

                $seen[] = $method->getReturnType();

                foreach (array_filter($seen) as $type) {
                    if (!$type instanceof ReflectionNamedType || $type->isBuiltin()) {
                        continue;
                    }

                    $this->assertStringStartsNotWith(
                        'App\\',
                        $type->getName(),
                        $contract . '::' . $method->getName()
                        . '() exposes ' . $type->getName() . ' — the seam must carry '
                        . 'arrays and scalars, never host classes.'
                    );
                }
            }
        }
    }
}
