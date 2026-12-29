<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Links\LinkRefused;
use App\Services\Links\LinkTitleResolver;
use App\Services\Links\OutboundUrlGuard;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Turning a pasted address into the name of the page it points at.
 *
 * ⚠️ THE ROUTE IS THE ONLY WAY THIS INSTANCE MAKES AN OUTBOUND REQUEST ON
 * SOMEBODY'S SAY-SO, so what is pinned here is mostly what it REFUSES to fetch
 * and how quietly it refuses. The rules themselves are unit-tested without a
 * container in tests/Unit/Tasks/OutboundUrlGuardTest.php; this is the wiring —
 * that the guard is actually consulted, that a redirect is re-guarded, that a
 * refusal costs the reader nothing, and that the answer is cached.
 *
 * ⚠️ DNS IS STUBBED for every case. A test that asked the real resolver about
 * example.com would be a test that fails on a laptop with no network, and it
 * could not stage the interesting case at all — a public name answering with a
 * private address.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/LinkTitleTest.php
 */
final class LinkTitleTest extends TestCase
{
    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        app(TaskAccessService::class)->flush();
        Cache::flush();
        RateLimiter::clear('tasks-link-title:1');

        // ⚠️ VIEW only. The comment editor is one of the boxes this serves, and
        // writing a comment is a view-plus-comment right.
        $this->reader = $this->admin('reader', ['module_tasks_view']);
        app(TaskAccessService::class)->flush();

        $this->resolveWith(['93.184.216.34']);
    }

    protected function tearDown(): void
    {
        \App\Services\Admin\AdminAuthService::clearCache();

        parent::tearDown();
    }

    /**
     * Bind a resolver whose DNS answers with whatever this test needs.
     *
     * @param array<int, string> $addresses
     * @return void
     */
    private function resolveWith(array $addresses): void
    {
        $this->app->bind(
            LinkTitleResolver::class,
            static fn (): LinkTitleResolver => new LinkTitleResolver(
                new OutboundUrlGuard(static fn (string $host): array => $addresses)
            )
        );
    }

    /**
     * @param string $url
     * @return \Illuminate\Testing\TestResponse
     */
    private function ask(string $url)
    {
        return $this->actingAs($this->reader)->postJson('/links/title', ['url' => $url]);
    }

    public function test_it_answers_with_the_page_title(): void
    {
        Http::fake(['*' => Http::response(
            '<html><head><title>Annual report 2026 | Example</title>'
            . '<meta property="og:title" content="Annual report 2026"></head></html>',
            200,
            ['Content-Type' => 'text/html; charset=utf-8']
        )]);

        $this->ask('https://example.com/annual-report')
            ->assertStatus(200)
            ->assertJson([
                'success' => true,
                'title' => 'Annual report 2026',
                'url' => 'https://example.com/annual-report',
                'host' => 'example.com',
            ]);
    }

    /**
     * ⚠️ THE REQUEST IS NEVER MADE. A refusal that still connected would be a
     * port scan that merely does not report what it found.
     */
    public function test_an_address_inside_this_network_is_refused_without_being_fetched(): void
    {
        Http::fake();

        $this->ask('http://127.0.0.1/admin')
            ->assertStatus(200)
            ->assertJson(['success' => false, 'reason' => LinkRefused::PRIVATE_ADDRESS]);

        Http::assertNothingSent();
    }

    /**
     * The case a literal-only check misses: an ordinary-looking name whose
     * owner has pointed it at the loopback address.
     */
    public function test_a_public_name_that_resolves_inside_this_network_is_refused(): void
    {
        Http::fake();
        $this->resolveWith(['127.0.0.1']);

        $this->ask('https://rebind.example.com/')
            ->assertJson(['success' => false, 'reason' => LinkRefused::PRIVATE_ADDRESS]);

        Http::assertNothingSent();
    }

    /**
     * ⚠️ 100.64.0.0/10 IS THE ONE THAT MATTERS HERE. It is Tailscale's range,
     * which is how this application's production host is administered.
     */
    public function test_the_tailscale_range_is_refused(): void
    {
        Http::fake();
        $this->resolveWith(['100.64.0.1']);

        $this->ask('https://box.example.com/')
            ->assertJson(['success' => false, 'reason' => LinkRefused::PRIVATE_ADDRESS]);

        Http::assertNothingSent();
    }

    public function test_a_container_name_is_refused(): void
    {
        Http::fake();

        $this->ask('http://db/')->assertJson(['success' => false, 'reason' => LinkRefused::HOST]);
        $this->ask('http://example.com:3306/')->assertJson(['success' => false, 'reason' => LinkRefused::PORT]);
        $this->ask('https://example.com@127.0.0.1/')->assertJson(['success' => false, 'reason' => LinkRefused::CREDENTIALS]);

        Http::assertNothingSent();
    }

    /**
     * ⚠️ THE WHOLE REASON REDIRECTS ARE WALKED BY HAND. A client told to follow
     * them has already made the request before anything could look at where it
     * was sent.
     */
    public function test_a_redirect_into_this_network_is_refused_at_the_hop(): void
    {
        Http::fake([
            'example.com/*' => Http::response('', 302, ['Location' => 'http://169.254.169.254/latest/meta-data/']),
        ]);

        $this->ask('https://example.com/r')
            ->assertJson(['success' => false, 'reason' => LinkRefused::PRIVATE_ADDRESS]);

        Http::assertSentCount(1);
    }

    public function test_an_ordinary_redirect_is_followed_and_the_final_address_is_reported(): void
    {
        Http::fake([
            'start.example.com/here' => Http::response('', 302, ['Location' => 'https://end.example.com/final']),
            'end.example.com/final' => Http::response(
                '<head><title>Where it ended up</title></head>',
                200,
                ['Content-Type' => 'text/html']
            ),
        ]);

        $this->ask('https://start.example.com/here')
            ->assertJson([
                'success' => true,
                'title' => 'Where it ended up',
                'url' => 'https://end.example.com/final',
                'host' => 'end.example.com',
            ]);
    }

    public function test_a_redirect_loop_gives_up_rather_than_following_forever(): void
    {
        Http::fake(['*' => Http::response('', 302, ['Location' => 'https://example.com/again'])]);

        $this->ask('https://example.com/start')
            ->assertJson(['success' => false, 'reason' => LinkRefused::REDIRECTS]);
    }

    /**
     * A PDF has no title, and reading 64KB of one to find that out is 64KB
     * nobody needed.
     */
    public function test_something_that_is_not_a_page_is_refused(): void
    {
        Http::fake(['*' => Http::response('%PDF-1.7', 200, ['Content-Type' => 'application/pdf'])]);

        $this->ask('https://example.com/report.pdf')
            ->assertJson(['success' => false, 'reason' => LinkRefused::NOT_HTML]);
    }

    public function test_a_page_that_does_not_answer_is_refused_quietly(): void
    {
        Http::fake(['*' => Http::response('nope', 404, ['Content-Type' => 'text/html'])]);

        $this->ask('https://example.com/gone')
            ->assertJson(['success' => false, 'reason' => LinkRefused::UNREACHABLE]);
    }

    /**
     * ⚠️ THE READ STOPS AT A BYTE COUNT. A `<title>` past the cap is a title
     * this deliberately never sees — the alternative is downloading whatever
     * the far end decides to send.
     */
    public function test_only_the_first_kilobytes_of_a_page_are_read(): void
    {
        config(['tasks.link_titles.max_bytes' => 1024]);

        Http::fake(['*' => Http::response(
            '<head>' . str_repeat('<meta name="filler" content="x">', 200)
            . '<title>Too far down to be read</title></head>',
            200,
            ['Content-Type' => 'text/html']
        )]);

        $this->ask('https://example.com/huge')
            ->assertJson(['success' => false, 'reason' => LinkRefused::NO_TITLE]);
    }

    public function test_an_answer_is_asked_for_once(): void
    {
        Http::fake(['*' => Http::response('<head><title>Cached</title></head>', 200, ['Content-Type' => 'text/html'])]);

        $this->ask('https://example.com/page')->assertJson(['title' => 'Cached']);
        $this->ask('https://example.com/page')->assertJson(['title' => 'Cached']);

        Http::assertSentCount(1);
    }

    /**
     * ⚠️ FAILURES ARE CACHED TOO, and for a shorter while. Without it a dead
     * link pasted into a busy space is one outbound request per paste, per
     * reader, for ever.
     */
    public function test_a_failure_is_remembered_as_well_as_an_answer(): void
    {
        Http::fake(['*' => Http::response('', 500, ['Content-Type' => 'text/html'])]);

        $this->ask('https://example.com/broken')->assertJson(['reason' => LinkRefused::UNREACHABLE]);
        $this->ask('https://example.com/broken')->assertJson(['reason' => LinkRefused::UNREACHABLE]);

        Http::assertSentCount(1);
    }

    /**
     * ⚠️ AND A REFUSAL ABOUT THE MOMENT IS NOT REMEMBERED LIKE ONE ABOUT THE
     * PAGE. Measured in production: a single DNS answer that arrived empty
     * cached `unresolved` against a good article, and every paste of that link
     * for the next hour was told there was no title — without the server ever
     * asking again. Clearing the one cache key by hand resolved it instantly.
     *
     * @param string $reason
     * @param bool $isAboutTheMoment
     * @return void
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('refusalsAndWhetherTheyAreTransient')]
    public function test_a_transient_refusal_is_forgotten_long_before_a_permanent_one(
        string $reason,
        bool $isAboutTheMoment
    ): void {
        config(['tasks.link_titles.retry_after_seconds' => 30]);
        config(['tasks.link_titles.miss_cache_minutes' => 60]);

        $kept = null;
        Cache::shouldReceive('get')->andReturn(null);
        Cache::shouldReceive('put')->andReturnUsing(function ($key, $value, $ttl) use (&$kept) {
            $kept = ['value' => $value, 'ttl' => $ttl];

            return true;
        });

        // ⚠️ THE GUARD'S ANSWER IS PART OF THE ARRANGEMENT. `unresolved` is the
        // guard's refusal and never reaches a request at all, so that case
        // needs a resolver that answers with nothing.
        $addresses = $this->fakeRefusalOf($reason);

        $resolver = new LinkTitleResolver(new OutboundUrlGuard(
            static fn (string $host): array => $addresses
        ));

        try {
            $resolver->resolve('https://example.com/page');
            $this->fail('The arrangement did not produce a ' . $reason . ' refusal.');
        } catch (LinkRefused $refused) {
            $this->assertSame($reason, $refused->reason);
        }

        $this->assertSame(['reason' => $reason], $kept['value']);
        $this->assertSame(
            $isAboutTheMoment ? 30 : 3600,
            $kept['ttl'],
            $reason . ' is cached for the wrong length of time'
        );
    }

    /**
     * @return array<string, array{0: string, 1: bool}>
     */
    public static function refusalsAndWhetherTheyAreTransient(): array
    {
        return [
            // About the moment: a resolver hiccup, a site that was down.
            'unresolved' => [LinkRefused::UNRESOLVED, true],
            'unreachable' => [LinkRefused::UNREACHABLE, true],
            // About the page, and still true in an hour.
            'no title' => [LinkRefused::NO_TITLE, false],
            'not html' => [LinkRefused::NOT_HTML, false],
        ];
    }

    /**
     * Arrange whichever refusal the case above is about.
     *
     * @param string $reason
     * @return array<int, string> What the guard's resolver should answer with.
     */
    private function fakeRefusalOf(string $reason): array
    {
        if ($reason === LinkRefused::UNRESOLVED) {
            // The guard's own refusal: no request is ever made.
            Http::fake();

            return [];
        }

        $body = match ($reason) {
            LinkRefused::UNREACHABLE => Http::response('', 500, ['Content-Type' => 'text/html']),
            LinkRefused::NOT_HTML => Http::response('%PDF', 200, ['Content-Type' => 'application/pdf']),
            default => Http::response('<p>no head</p>', 200, ['Content-Type' => 'text/html']),
        };

        Http::fake(['*' => $body]);

        return ['93.184.216.34'];
    }

    /**
     * ⚠️ THE SHAPE RULES RUN BEFORE THE CACHE, always. Whether an address is
     * one this instance will speak to at all must not depend on somebody having
     * asked about a similar one an hour ago — and `https://x@127.0.0.1/`
     * normalises towards the same key as the address it is pretending to be.
     */
    public function test_the_shape_rules_run_before_the_cache_is_consulted(): void
    {
        Http::fake(['*' => Http::response('<head><title>Fine</title></head>', 200, ['Content-Type' => 'text/html'])]);

        $this->ask('https://example.com/page')->assertJson(['title' => 'Fine']);

        $this->ask('https://example.com@127.0.0.1/page')
            ->assertJson(['success' => false, 'reason' => LinkRefused::CREDENTIALS]);
        $this->ask('http://example.com:3306/page')
            ->assertJson(['success' => false, 'reason' => LinkRefused::PORT]);
    }

    /**
     * ⚠️ AND THE ADDRESS RULE — the one that needs DNS — RUNS ONLY ON THE WAY
     * TO A FETCH. It is what makes fetching safe, and a cache hit fetches
     * nothing: the answer is a string this instance already holds. Paying for a
     * lookup to hand back a title we have is a lookup for nothing, and on a
     * slow resolver it is the whole latency of a paste that had an answer
     * waiting.
     */
    public function test_a_cached_answer_costs_no_lookup(): void
    {
        Http::fake(['*' => Http::response('<head><title>Fine</title></head>', 200, ['Content-Type' => 'text/html'])]);

        $lookups = 0;
        $this->app->bind(
            LinkTitleResolver::class,
            static function () use (&$lookups): LinkTitleResolver {
                return new LinkTitleResolver(new OutboundUrlGuard(
                    static function (string $host) use (&$lookups): array {
                        $lookups++;

                        return ['93.184.216.34'];
                    }
                ));
            }
        );

        $this->ask('https://example.com/page')->assertJson(['title' => 'Fine']);
        $this->assertSame(1, $lookups, 'The fetch has to resolve the name it is about to dial.');

        $this->ask('https://example.com/page')->assertJson(['title' => 'Fine']);
        $this->assertSame(1, $lookups, 'A title already held was asked of DNS a second time.');
        Http::assertSentCount(1);
    }

    /**
     * ⚠️ WHERE IT ENDED UP, NOT WHERE IT WAS ASKED — on the second paste as
     * much as the first. A shortlink resolves through redirects to somewhere
     * else, so caching the title alone meant one action stored the destination
     * in one task and the shortlink in the next, with nothing on either to say
     * why.
     */
    public function test_a_cached_answer_reports_the_address_that_answered(): void
    {
        Http::fake([
            'sho.rt/*' => Http::response('', 302, ['Location' => 'https://blog.example.com/the-post']),
            'blog.example.com/*' => Http::response(
                '<head><title>The post</title></head>',
                200,
                ['Content-Type' => 'text/html']
            ),
        ]);

        $first = $this->ask('https://sho.rt/abc')->assertJson(['success' => true])->json();
        $second = $this->ask('https://sho.rt/abc')->assertJson(['success' => true])->json();

        $this->assertSame('https://blog.example.com/the-post', $first['url']);
        $this->assertSame($first['url'], $second['url'], 'The second paste stored a different link from the first.');
        $this->assertSame($first['host'], $second['host']);
    }

    public function test_turning_the_feature_off_stops_it_reaching_the_network(): void
    {
        config(['tasks.link_titles.enabled' => false]);
        Http::fake();

        $this->ask('https://example.com/page')
            ->assertStatus(200)
            ->assertJson(['success' => false, 'reason' => LinkRefused::DISABLED]);

        Http::assertNothingSent();
    }

    /**
     * ⚠️ IT WAS "SOMEBODY WITHOUT THE MODULE", AND THE MODULE IS THE PRODUCT.
     * `module_tasks_view` was the host application's gate on a section of
     * itself; here there is no section and no host, so what is left in front of
     * this endpoint is `auth` — and that is the whole of it, because this route
     * reads nothing belonging to anybody: it renders what the caller posted.
     *
     * So the refusal worth asserting is the one that still exists, and the
     * person it refuses is a guest.
     */
    public function test_a_guest_cannot_reach_it(): void
    {
        $this->postJson('/links/title', ['url' => 'https://example.com/'])->assertStatus(401);
    }

    /**
     * ⚠️ AND SOMEBODY IN NO WORKSPACE IS NOT A GUEST. An account whose last
     * membership was removed is still a signed-in person, and this endpoint has
     * nothing of a workspace's to withhold from them.
     */
    public function test_somebody_in_no_workspace_may_still_reach_it(): void
    {
        $orgless = $this->memberless('orgless');

        \App\Services\Admin\AdminAuthService::clearCache();
        app(TaskAccessService::class)->flush();

        $this->actingAs($orgless)->postJson('/links/title', ['url' => 'https://example.com/'])->assertStatus(200);
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    /**
     * Somebody signed in who belongs to no workspace — the boundary that
     * replaced the module grants. `admin()` below always writes the membership,
     * so a person outside has to be built.
     */
    private function memberless(string $name): User
    {
        return User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]));
    }

    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
