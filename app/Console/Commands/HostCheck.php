<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * What the two hosts answer, asked from outside.
 *
 * ⚠️ THE SIGN-IN HOST IS SHARED WITH WORDPRESS, AND THE SPLIT IS NOT IN THIS
 * REPOSITORY. On `piju.app` a Traefik router belonging to the WordPress stack
 * (`piju-wp`, `production/compose.yaml`) takes every path it does not exclude,
 * and it outranks this application's own router. So a file a sign-in page
 * loads, or a path added to `config('piju.auth_paths')`, answers a WordPress
 * 404 there until somebody adds it to that list — and no test in this suite
 * can see it, because the suite never meets the proxy. Measured 2026-10-03:
 * the sign-in page linked a manifest whose three icons were all WordPress 404s.
 *
 * ⚠️ A 200 IS NOT PROOF EITHER. Cloudflare keeps files under `public/` for four
 * hours per host, so a committed file is compared byte for byte with what the
 * host served, and a WordPress answer is recognised by the `Link` header every
 * WordPress response carries rather than by its status — the application
 * answers 404, 405 and 302 on its own paths perfectly legitimately.
 *
 * Run it after a deploy, from a checkout at the deployed commit. See
 * docs/handbook/routing/hosts.md.
 */
class HostCheck extends Command
{
    protected $signature = 'piju:host-check
                            {--app=https://web.piju.app : The application host}
                            {--auth=https://piju.app : The sign-in host}
                            {--require-collab : Fail, rather than warn, when the collaboration server does not answer}';

    protected $description = 'Ask both hosts, from outside, for what their pages load, and prove the application answered';

    /** In the `Link` header of every WordPress response and of no Laravel one. */
    private const WORDPRESS = 'api.w.org';

    private int $failures = 0;

    public function handle(): int
    {
        $app = rtrim((string) $this->option('app'), '/');
        $auth = rtrim((string) $this->option('auth'), '/');

        // The application host is the installable one: its manifest, and
        // every icon the manifest it SERVED names.
        $this->manifest($app, '/site.webmanifest');

        $this->collab($app);

        // ⚠️ THE CONTROL. Everything below says "WordPress did not answer
        // this". If nothing on the host looks like WordPress, the marker has
        // changed and those lines would all pass while proving nothing.
        $this->verdict(
            $this->isWordPress($this->fetch($auth . '/')),
            "{$auth}/ is the WordPress front page",
            'nothing here looks like WordPress, so no line below can tell it from the application',
        );

        $login = $this->fetch($auth . '/login');
        $this->verdict(
            $login->status() === 200 && ! $this->isWordPress($login),
            "{$auth}/login is the sign-in page",
            "answered {$login->status()}" . ($this->isWordPress($login) ? ' from WordPress' : ''),
        );

        foreach ($this->loadedFrom($login->body(), $auth) as $path) {
            str_contains($path, '.webmanifest') ? $this->manifest($auth, $path) : $this->file($auth, $path);
        }

        foreach ((array) config('piju.auth_paths', []) as $path) {
            $answer = $this->fetch($auth . '/' . $path);
            $this->verdict(
                ! $this->isWordPress($answer),
                "{$auth}/{$path} reaches the application ({$answer->status()})",
                'WordPress answered: the path is missing from the piju-wp router\'s exclusions',
            );
        }

        if ($this->failures > 0) {
            $this->error("{$this->failures} failed.");

            return self::FAILURE;
        }

        $this->info('Both hosts answer what their pages ask for.');

        return self::SUCCESS;
    }

    /**
     * The collaboration server, through the `piju-collab` router: `/collab/health` answers
     * `ok`. Until the owner has rebuilt the image and set the secrets (rollout stage 2) it
     * does not exist, and the application answers its own 404 — a WARNING, not a failure,
     * so this command stays green over a deploy that is not meant to have it yet. Once it
     * is deployed, `--require-collab` makes the same answer a failure.
     * See docs/handbook/collab/server.md.
     */
    private function collab(string $app): void
    {
        $answer = $this->fetch($app . '/collab/health');

        if ($answer->status() === 200 && trim($answer->body()) === 'ok') {
            $this->line("ok    {$app}/collab/health");

            return;
        }

        $why = "answered {$answer->status()}, not ok";

        if ($this->option('require-collab')) {
            $this->verdict(false, "{$app}/collab/health", $why);

            return;
        }

        $this->warn("warn  {$app}/collab/health — {$why}: not deployed yet (rollout stage 2); --require-collab makes this a failure");
    }

    /**
     * A manifest, and every icon it names, on the host that served it.
     */
    private function manifest(string $origin, string $path): void
    {
        $manifest = json_decode($this->file($origin, $path)->body(), true);

        foreach ((array) ($manifest['icons'] ?? []) as $icon) {
            $this->file($origin, (string) ($icon['src'] ?? ''));
        }
    }

    /**
     * One file: a 200, not from WordPress, and — when it is committed under
     * `public/` — the committed bytes. `build/` is gitignored and built on the
     * server, so a local copy of it proves nothing either way.
     */
    private function file(string $origin, string $path): Response
    {
        $answer = $this->fetch($origin . $path);
        $local = public_path(ltrim((string) parse_url($path, PHP_URL_PATH), '/'));
        $committed = is_file($local) && ! str_starts_with($path, '/build/');

        $why = match (true) {
            $this->isWordPress($answer) => "WordPress answered ({$answer->status()})",
            $answer->status() !== 200 => "answered {$answer->status()}",
            $committed && $answer->body() !== file_get_contents($local) => sprintf(
                'served %d bytes that are not the %d committed (an edge cache holds a file four hours)',
                strlen($answer->body()),
                filesize($local),
            ),
            default => null,
        };

        $this->verdict($why === null, $origin . $path . ($committed ? ' (as committed)' : ''), (string) $why);

        return $answer;
    }

    /**
     * Every path a page LOADS from its own host: `<link>`, `<script>` and
     * `<img>`, never `<a>` — a link to the front page is meant to reach
     * WordPress. The pages on `auth_paths` are left to the loop that asks for
     * each of them.
     *
     * @return list<string>
     */
    private function loadedFrom(string $html, string $origin): array
    {
        preg_match_all('/<(?:link|script|img)\b[^>]*?\b(?:href|src)="([^"]+)"/i', $html, $found);

        $paths = [];

        foreach ($found[1] as $url) {
            $url = html_entity_decode($url);
            $path = str_starts_with($url, $origin . '/') ? substr($url, strlen($origin)) : $url;

            if (! str_starts_with($path, '/') || str_starts_with($path, '//') || $this->isAuthPath($path)) {
                continue;
            }

            $paths[] = $path;
        }

        return array_values(array_unique($paths));
    }

    /**
     * Whole segments, as `RouteByHost` matches them.
     */
    private function isAuthPath(string $path): bool
    {
        $path = trim((string) parse_url($path, PHP_URL_PATH), '/');

        foreach ((array) config('piju.auth_paths', []) as $allowed) {
            if ($path === $allowed || str_starts_with($path, $allowed . '/')) {
                return true;
            }
        }

        return false;
    }

    private function fetch(string $url): Response
    {
        return Http::withoutRedirecting()->timeout(20)->get($url);
    }

    private function isWordPress(Response $answer): bool
    {
        return str_contains($answer->header('Link'), self::WORDPRESS);
    }

    private function verdict(bool $holds, string $what, string $why): void
    {
        if ($holds) {
            $this->line("ok    {$what}");

            return;
        }

        $this->failures++;
        $this->error("FAIL  {$what} — {$why}");
    }
}
