<?php

namespace Tests\Feature;

use App\Listeners\LogSsrFailure;
use App\Models\User;
use App\Services\System\SsrHealth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Inertia\Ssr\BundleDetector;
use Inertia\Ssr\SsrErrorType;
use Inertia\Ssr\SsrRenderFailed;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The two things that make a dead server renderer visible.
 *
 * ⚠️ NOTHING ELSE ON THE BOX WOULD SAY A WORD. A failed or refused render
 * returns null, the root view prints the ordinary script-and-div pair, and the
 * page is drawn by the browser one frame later — so `docker-compose.prod.yml`
 * (no healthcheck on `piju-app`), Traefik (routes by `Host()`) and `/up` (which
 * Apache answers) all read healthy while the sign-in host paints blank first.
 * {@see SsrHealth} is asked on /system/jobs; {@see LogSsrFailure} writes one
 * line a minute when something actually tried and failed.
 *
 * ⚠️ AND THE LISTENER MUST NOT LOG THE PAGE. `SsrRenderFailed` carries every
 * resolved prop of the request that failed — on these screens an email address,
 * a workspace name somebody else typed, a `status` sentence. The assertion
 * below is on the WHOLE serialised record, not on a key list, because a key
 * list goes green over a context that carries `page` under some other name.
 *
 * @package Tests\Feature
 */
class SsrHealthTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ `artisan` STANDS IN FOR A BUILT BUNDLE. `BundleDetector` looks at
        // `inertia.ssr.bundle` first and asks only whether the file exists —
        // `bootstrap/ssr/ssr.js` is gitignored and absent on every machine
        // that has not run `npm run build:ssr`, which would otherwise make
        // this test pass or fail on whether somebody had built one.
        config([
            'inertia.ssr.enabled' => true,
            'inertia.ssr.bundle' => base_path('artisan'),
        ]);
    }

    public function test_it_reports_unhealthy_when_nothing_answers(): void
    {
        Http::fake(fn () => Http::response('', 500));

        $rows = app(SsrHealth::class)->rows();

        $this->assertTrue($rows['enabled']);
        $this->assertTrue($rows['bundle']);
        $this->assertFalse($rows['healthy'], 'a port nothing answers must read unhealthy');
    }

    public function test_it_reports_healthy_when_the_process_answers(): void
    {
        Http::fake(fn () => Http::response(['status' => 'OK'], 200));

        $this->assertTrue(app(SsrHealth::class)->rows()['healthy']);
    }

    /**
     * ⚠️ "NOT ASKED" IS A THIRD STATE, AND IT IS THE STATE THIS INSTANCE IS IN
     * BETWEEN DEPLOYS. With no bundle on disk the gateway returns before it
     * dials, so nothing is failing and "unhealthy" would be a lie about a
     * process nobody is expecting to find. `Http::preventStrayRequests()` is
     * the assertion: if this state ever dialled, the test would throw.
     */
    public function test_it_asks_nothing_when_there_is_no_bundle(): void
    {
        // ⚠️ A STUB, NOT A CONFIGURED PATH. `BundleDetector::detect()` walks
        // six candidates and one of them is the real bootstrap/ssr/ssr.js, so
        // on a machine that has run `npm run build:ssr` no value of
        // `inertia.ssr.bundle` makes it answer null.
        $this->app->bind(BundleDetector::class, fn () => new class extends BundleDetector {
            public function detect()
            {
                return null;
            }
        });

        Http::fake();
        Http::preventStrayRequests();

        $rows = app(SsrHealth::class)->rows();

        $this->assertFalse($rows['bundle']);
        $this->assertNull($rows['healthy']);
    }

    /**
     * ⚠️ THE MISSING BUNDLE IS AN EXCUSE ONLY WHILE THE GATEWAY ACCEPTS IT.
     * `ensure_bundle_exists` is what makes the gateway return before it dials;
     * with the key false it dials anyway, on every guest hit, against a port
     * with nothing behind it. A card that still reported "Not asked" there
     * would be wrong twice over — something IS being asked, and it IS failing.
     */
    public function test_it_asks_anyway_when_the_bundle_check_is_switched_off(): void
    {
        config(['inertia.ssr.ensure_bundle_exists' => false]);

        $this->app->bind(BundleDetector::class, fn () => new class extends BundleDetector {
            public function detect()
            {
                return null;
            }
        });

        Http::fake(fn () => Http::response('', 500));

        $rows = app(SsrHealth::class)->rows();

        $this->assertFalse($rows['bundle']);
        $this->assertFalse($rows['healthy'], 'the gateway dials with no bundle here, so the card must say so');
    }

    public function test_it_asks_nothing_when_ssr_is_switched_off(): void
    {
        config(['inertia.ssr.enabled' => false]);
        Http::fake();
        Http::preventStrayRequests();

        $rows = app(SsrHealth::class)->rows();

        $this->assertFalse($rows['enabled']);
        $this->assertNull($rows['healthy']);
    }

    /**
     * The card itself, on the page it exists for.
     */
    public function test_the_jobs_page_carries_the_card(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => 971,
            'name' => 'Root',
            'email' => 'root@ssr.test',
            'password' => 'x',
            'is_superadmin' => true,
            'full_name' => 'Root',
        ]);

        Http::fake(fn () => Http::response('', 500));

        $props = [];

        $this->actingAs(User::find(971))
            ->get('/system/jobs')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page) use (&$props): void {
                $page->component('System/Jobs');
                $props = $page->toArray()['props'];
            });

        $this->assertArrayHasKey('ssr', $props);
        $this->assertSame(['renderer', 'bundle', 'hint'], array_keys($props['ssr']));
        // Every sentence is decided by the controller — the view reads no
        // translator. See the screen's own docblock.
        $this->assertIsString($props['ssr']['renderer']);
        $this->assertIsString($props['ssr']['hint']);
        $this->assertSame(
            ['ssrHeading', 'ssrRenderer', 'ssrBundle'],
            array_values(array_intersect(
                ['ssrHeading', 'ssrRenderer', 'ssrBundle'],
                array_keys($props['labels'])
            ))
        );
    }

    public function test_the_listener_logs_the_component_and_the_url_and_never_a_prop(): void
    {
        Log::spy();

        (new LogSsrFailure)->handle(new SsrRenderFailed(
            page: [
                'component' => 'Auth/Login',
                'url' => '/login',
                'props' => [
                    'email' => 'somebody@example.test',
                    'title' => 'Sign in',
                ],
            ],
            error: 'window is not defined',
            type: SsrErrorType::BrowserApi,
            hint: 'The global window object does not exist in Node.js.',
            browserApi: 'window',
            stack: "Error: window is not defined\n    at Login",
            sourceLocation: 'resources/js/web/screens/Auth/Login.tsx:12:3',
        ));

        Log::shouldHaveReceived('error')->once()->withArgs(
            function (string $message, array $context): bool {
                $this->assertSame('Auth/Login', $context['component'] ?? null);
                $this->assertSame('/login', $context['url'] ?? null);
                $this->assertSame('browser-api', $context['type'] ?? null);
                $this->assertSame('window', $context['browserApi'] ?? null);
                $this->assertSame('window is not defined', $context['error'] ?? null);
                $this->assertSame(
                    'resources/js/web/screens/Auth/Login.tsx:12:3',
                    $context['sourceLocation'] ?? null
                );

                // ⚠️ THE WHOLE RECORD, NOT A KEY LIST. A prop that reached the
                // log under any key at all, or through the stack trace, is the
                // failure this asserts against.
                $written = $message . ' ' . json_encode($context);
                $this->assertStringNotContainsString('somebody@example.test', $written);
                $this->assertStringNotContainsString('props', $written);
                $this->assertStringNotContainsString('at Login', $written);

                return true;
            }
        );
    }

    /**
     * ⚠️ THE FAILURE IS PER REQUEST, SO THE LOG WOULD BE THE FIRST CASUALTY.
     * A wedged process fails every hit on the sign-in host; unbounded, an SSR
     * outage would fill the log with itself. `Cache::add()` is the atomic form
     * — it writes only when the key is absent — so two workers failing in the
     * same second still produce one line.
     */
    public function test_a_second_failure_inside_the_minute_writes_nothing(): void
    {
        Cache::forget(LogSsrFailure::RATE_KEY);
        Log::spy();

        $event = new SsrRenderFailed(page: ['component' => 'Auth/Login', 'url' => '/login'], error: 'boom');

        (new LogSsrFailure)->handle($event);
        (new LogSsrFailure)->handle($event);

        Log::shouldHaveReceived('error')->once();
    }

    /**
     * ⚠️ THE LISTENER IS REGISTERED BY DISCOVERY AND NOTHING NAMES IT. Laravel
     * scans `app/Listeners` for a typed `handle()`, so there is no provider
     * line to read — which means a rename or a moved file would leave the
     * class perfectly correct and never called, and every SSR failure would go
     * back to being silent.
     */
    public function test_the_listener_is_actually_wired_to_the_event(): void
    {
        Cache::forget(LogSsrFailure::RATE_KEY);
        Log::spy();

        SsrRenderFailed::dispatch(['component' => 'Auth/Login', 'url' => '/login'], 'boom');

        Log::shouldHaveReceived('error')->once();
    }
}
