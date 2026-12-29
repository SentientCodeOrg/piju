<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * `piju:host-check` goes red for the things it exists to catch.
 *
 * ⚠️ A CHECK THAT CANNOT FAIL IS WORSE THAN NONE, so every case but the first
 * breaks exactly one answer and expects the command to say so. The third is
 * the defect it was written for, as measured on 2026-10-03: the sign-in page
 * linked a manifest, the application served it, and WordPress answered a 404
 * for each icon in it.
 *
 * @package Tests\Feature
 */
class HostCheckCommandTest extends TestCase
{
    /** What every WordPress response carries. */
    private const WORDPRESS = ['Link' => '<https://piju.app/wp-json/>; rel="https://api.w.org/"'];

    /**
     * Both hosts answering as they should, with `$over` laid on top.
     *
     * @param array<string, mixed> $over
     * @return void
     */
    private function hosts(array $over = []): void
    {
        Http::preventStrayRequests();

        Http::fake($over + [
            'https://web.piju.app/site.webmanifest' => Http::response($this->committed('site.webmanifest')),
            'https://web.piju.app/icon-192.png*' => Http::response($this->committed('icon-192.png')),
            'https://web.piju.app/icon-512.png*' => Http::response($this->committed('icon-512.png')),
            'https://web.piju.app/icon-maskable-512.png*' => Http::response($this->committed('icon-maskable-512.png')),

            'https://web.piju.app/collab/health' => Http::response('ok'),

            'https://piju.app/' => Http::response('<html>the front page</html>', 200, self::WORDPRESS),

            // A file it loads by a relative path, one by an absolute one, a
            // sign-in page, and a link to a page WordPress is MEANT to answer.
            'https://piju.app/login' => Http::response(
                '<link rel="icon" href="/favicon.svg?v=1">'
                . '<script src="https://piju.app/build/assets/auth.js"></script>'
                . '<link rel="alternate" href="https://piju.app/login?lang=it">'
                . '<a href="https://piju.app/privacy">Privacy</a>'
            ),
            'https://piju.app/favicon.svg*' => Http::response($this->committed('favicon.svg')),
            'https://piju.app/build/assets/auth.js' => Http::response('built on the server'),
            'https://piju.app/privacy' => Http::response('<html>a WordPress page</html>', 200, self::WORDPRESS),

            // Every other path on `auth_paths`: the application, refusing a GET.
            'https://piju.app/*' => Http::response('', 405),
        ]);
    }

    private function committed(string $file): string
    {
        return (string) file_get_contents(public_path($file));
    }

    public function test_a_collab_server_that_is_not_deployed_yet_warns_and_stays_green(): void
    {
        $this->hosts(['https://web.piju.app/collab/health' => Http::response('Not Found', 404)]);

        $this->artisan('piju:host-check')->assertExitCode(0);
    }

    public function test_require_collab_fails_when_the_collab_server_does_not_answer_ok(): void
    {
        $this->hosts(['https://web.piju.app/collab/health' => Http::response('Not Found', 404)]);

        $this->artisan('piju:host-check', ['--require-collab' => true])->assertExitCode(1);
    }

    public function test_it_passes_when_both_hosts_answer_what_their_pages_ask_for(): void
    {
        $this->hosts();

        $this->artisan('piju:host-check')->assertExitCode(0);
    }

    public function test_it_fails_when_an_edge_cache_serves_an_old_icon(): void
    {
        $this->hosts(['https://web.piju.app/icon-192.png*' => Http::response('the icon before the deploy')]);

        $this->artisan('piju:host-check')
            ->expectsOutputToContain('icon-192.png')
            ->assertExitCode(1);
    }

    public function test_it_fails_when_the_sign_in_page_links_a_manifest_whose_icons_wordpress_answers(): void
    {
        $this->hosts([
            'https://piju.app/login' => Http::response('<link rel="manifest" href="/site.webmanifest?v=1">'),
            'https://piju.app/site.webmanifest*' => Http::response($this->committed('site.webmanifest')),
            'https://piju.app/icon-*' => Http::response('<html>Page not found</html>', 404, self::WORDPRESS),
        ]);

        $this->artisan('piju:host-check')
            ->expectsOutputToContain('icon-maskable-512.png?v=')
            ->expectsOutputToContain('WordPress answered (404)')
            ->assertExitCode(1);
    }

    public function test_it_fails_when_wordpress_answers_a_sign_in_path(): void
    {
        $this->hosts(['https://piju.app/passkey' => Http::response('<html>Page not found</html>', 404, self::WORDPRESS)]);

        $this->artisan('piju:host-check')
            ->expectsOutputToContain('missing from the piju-wp router')
            ->assertExitCode(1);
    }

    public function test_it_fails_when_it_can_no_longer_tell_wordpress_from_the_application(): void
    {
        $this->hosts(['https://piju.app/' => Http::response('<html>the front page</html>')]);

        $this->artisan('piju:host-check')
            ->expectsOutputToContain('nothing here looks like WordPress')
            ->assertExitCode(1);
    }
}
