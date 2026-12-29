<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Links\LinkTitleResolver;
use App\Services\Links\OutboundUrlGuard;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * S3a of dev-docs/2026-09-25-desktop-os-integration.md: `POST
 * /api/v1/links/title` — the device counterpart of the web's `POST
 * /links/title` (see tests/Tasks/LinkTitleTest.php), behind the same
 * {@see \App\Services\Links\OutboundUrlGuard}.
 *
 * ⚠️ WHAT IS PINNED HERE IS THE SHAPE OF THIS ENDPOINT, not the guard's own
 * rules — those are covered exhaustively by the web route's test and by
 * tests/Unit/Tasks/OutboundUrlGuardTest.php. This asserts: success returns
 * `{title}`, a refusal by the guard is still a 200 with `title: null`, a
 * malformed scheme is a 422 (unlike the web route's 200), and the door is
 * `auth:sanctum`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=s3a php vendor/bin/phpunit tests/Feature/ApiLinkTitleTest.php
 */
final class ApiLinkTitleTest extends TestCase
{
    use BuildsTaskSchema;

    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        Cache::flush();
        RateLimiter::clear('api-link-title:1');

        $this->reader = $this->admin('reader');

        $this->resolveWith(['93.184.216.34']);
    }

    /**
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

    private function tokenFor(User $user): string
    {
        return $user->createToken('probe')->plainTextToken;
    }

    public function test_it_answers_with_the_page_title(): void
    {
        Http::fake(['*' => Http::response(
            '<head><title>Annual report 2026</title></head>',
            200,
            ['Content-Type' => 'text/html']
        )]);

        $this->withHeaders(['Authorization' => 'Bearer ' . $this->tokenFor($this->reader)])
            ->postJson('/api/v1/links/title', ['url' => 'https://example.com/annual-report'])
            ->assertStatus(200)
            ->assertExactJson(['title' => 'Annual report 2026', 'url' => 'https://example.com/annual-report']);
    }

    /**
     * ⚠️ THE ADDRESS THAT ANSWERED, NOT THE ONE ASKED — a shortlink resolves
     * through redirects, and a caller holding the address it pasted rather
     * than the one that answered would attach the wrong link.
     */
    public function test_it_answers_with_the_address_the_redirect_ended_at(): void
    {
        Http::fake([
            'sho.rt/*' => Http::response('', 302, ['Location' => 'https://blog.example.com/the-post']),
            'blog.example.com/*' => Http::response(
                '<head><title>The post</title></head>',
                200,
                ['Content-Type' => 'text/html']
            ),
        ]);

        $this->withHeaders(['Authorization' => 'Bearer ' . $this->tokenFor($this->reader)])
            ->postJson('/api/v1/links/title', ['url' => 'https://sho.rt/abc'])
            ->assertStatus(200)
            ->assertExactJson(['title' => 'The post', 'url' => 'https://blog.example.com/the-post']);
    }

    /**
     * ⚠️ REFUSED BY THE GUARD, AND STILL A 200. A private address is an
     * ordinary outcome of asking about somebody else's URL, not a malformed
     * request — the same reasoning as the web route's own 200-with-refusal.
     */
    public function test_a_private_address_is_refused_with_a_null_title_not_an_error(): void
    {
        Http::fake();

        $this->withHeaders(['Authorization' => 'Bearer ' . $this->tokenFor($this->reader)])
            ->postJson('/api/v1/links/title', ['url' => 'http://127.0.0.1/admin'])
            ->assertStatus(200)
            ->assertExactJson(['title' => null, 'url' => null]);

        Http::assertNothingSent();
    }

    /**
     * ⚠️ UNLIKE THE WEB ROUTE: a scheme this is not `http`/`https` is malformed
     * input for a device caller, and answered 422 rather than folded into the
     * guard's own quiet refusal.
     */
    public function test_a_non_http_scheme_is_a_validation_error(): void
    {
        $this->withHeaders(['Authorization' => 'Bearer ' . $this->tokenFor($this->reader)])
            ->postJson('/api/v1/links/title', ['url' => 'file:///etc/passwd'])
            ->assertStatus(422);
    }

    public function test_an_unauthenticated_caller_is_refused(): void
    {
        $this->postJson('/api/v1/links/title', ['url' => 'https://example.com/'])
            ->assertStatus(401);
    }
}
