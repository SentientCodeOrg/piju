<?php

namespace Tests\Feature;

use App\Support\Ssr\BoundedGateway;
use Illuminate\Support\Facades\Http;
use Inertia\Ssr\Gateway;
use Inertia\Ssr\HttpGateway;
use Tests\TestCase;

/**
 * The SSR round trip has a clock on it, and the container knows.
 *
 * ⚠️ THIS IS THE TEST THAT KEEPS ONE PAGE FROM TAKING THE SITE DOWN. A *dead*
 * SSR process is instant: the connection is refused, the gateway catches it and
 * the page client-renders. A *wedged* one — a starved event loop, a render
 * loop, the box swapping — still `accept()`s and never answers, and the
 * library's own call is `Http::post($url, $page)` with Laravel's 30 SECOND
 * default and no config key. Every hit on the sign-in host would hold a PHP
 * worker for thirty seconds out of a pool the application host SHARES: one
 * container, one Apache. "Degraded, never broken" is true only while these two
 * numbers are.
 *
 * ⚠️ AND IT PINS THE BINDING AS WELL AS THE NUMBERS, because either alone is
 * green while the arrangement is broken. `Inertia\ServiceProvider` binds
 * `Gateway` to its own `HttpGateway`; `AppServiceProvider` binds it to the
 * subclass afterwards. Delete that line and the timeouts below still exist, in
 * a class nothing resolves.
 *
 * ⚠️ THE OPTIONS ARE READ FROM THE STUB, NOT FROM THE SOURCE. `Http::fake()`
 * hands its callback the Guzzle option array the pending request was built
 * with, which is the only place `connect_timeout` and `timeout` are observable
 * — a test reading them off the class would pass over a `dispatch()` that
 * never applied them.
 *
 * @package Tests\Feature
 */
class TheSsrGatewayIsBoundedTest extends TestCase
{
    /**
     * Every Guzzle option array the faked client was handed.
     *
     * @var array<int, array<string, mixed>>
     */
    private array $options = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->options = [];

        Http::fake(function ($request, array $options) {
            $this->options[] = $options;

            return Http::response(['head' => [], 'body' => ''], 200);
        });
    }

    public function test_the_container_answers_with_the_bounded_gateway(): void
    {
        $gateway = app(Gateway::class);

        $this->assertInstanceOf(BoundedGateway::class, $gateway);
        // It is still the library's gateway in every other respect — the
        // subclass changes one line of one method.
        $this->assertInstanceOf(HttpGateway::class, $gateway);
    }

    /**
     * ⚠️ THE SAME INSTANCE EVERY TIME, WHICH IS NOT DECORATION.
     * `Inertia::withoutSsr()`, `Inertia::disableSsr()` and
     * `Inertia\Middleware::handle()` all resolve this and MUTATE what comes
     * back. Bound without the singleton, each of those calls would be thrown
     * away and a path excluded from SSR would still be server-rendered.
     */
    public function test_the_gateway_is_one_object(): void
    {
        $this->assertSame(app(Gateway::class), app(Gateway::class));
    }

    /**
     * ⚠️ THE PACKAGE BINDS THE CONCRETE NAME AS WELL, AND IT USED TO WIN.
     * `Inertia\ServiceProvider::register()` does `singleton(HttpGateway::
     * class)` beside its `bind(Gateway::class, …)`, so rebinding the interface
     * alone left a SECOND, unbounded gateway in the container for anything
     * that resolves or type-hints the class — `inertia:stop-ssr` does exactly
     * that. Both names, one bounded object.
     */
    public function test_the_concrete_class_answers_with_the_same_bounded_object(): void
    {
        $this->assertInstanceOf(BoundedGateway::class, app(HttpGateway::class));
        $this->assertSame(app(Gateway::class), app(HttpGateway::class));
    }

    public function test_a_render_is_given_one_second_to_connect_and_two_in_total(): void
    {
        config(['inertia.ssr.enabled' => true, 'inertia.ssr.ensure_bundle_exists' => false]);

        app(Gateway::class)->dispatch(['component' => 'Auth/Login', 'props' => [], 'url' => '/login']);

        $this->assertCount(1, $this->options, 'the gateway did not dispatch');
        $this->assertSame(1, $this->options[0]['connect_timeout'] ?? null);
        $this->assertSame(2, $this->options[0]['timeout'] ?? null);
    }

    /**
     * ⚠️ THE HEALTH CHECK IS BOUNDED FOR A SHARPER REASON THAN THE RENDER.
     * `App\Services\System\SsrHealth` calls it from /system/jobs — the page a
     * superadmin opens BECAUSE something is wedged. Unbounded, the one screen
     * that could report the fault would hang for thirty seconds first.
     */
    public function test_the_health_check_is_bounded_too(): void
    {
        config(['inertia.ssr.enabled' => true]);

        app(Gateway::class)->isHealthy();

        $this->assertCount(1, $this->options, 'the gateway did not ask');
        $this->assertSame(1, $this->options[0]['connect_timeout'] ?? null);
        $this->assertSame(2, $this->options[0]['timeout'] ?? null);
    }

    /**
     * ⚠️ THE NUMBERS ARE NAMED ONCE. A test asserting `1` and `2` against
     * literals in the class would go green on a class that had quietly stopped
     * using its own constants.
     */
    public function test_the_two_numbers_are_the_classs_own(): void
    {
        $this->assertSame(1, BoundedGateway::CONNECT_TIMEOUT);
        $this->assertSame(2, BoundedGateway::TOTAL_TIMEOUT);
    }
}
