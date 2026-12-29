<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;

/**
 * Where the SSR build sits in the deploy, and what the restart is allowed to
 * excuse.
 *
 * ⚠️ TWO FACTS ABOUT A FILE NOTHING ELSE IN THIS SUITE READS, both of them
 * discovered by review rather than by a failure, because the failures they
 * describe report success. `scripts/hooks/post-receive.template` is the whole
 * deploy; it runs on a box, against live traffic, and every one of its steps
 * is ordered so that a failure leaves the previous commit serving.
 *
 * ⚠️ THE ORDER IS THE FIRST FACT. The SSR pass is the most memory-hungry step
 * in the hook (`ssr.noExternal: true`, ~2.9 MB of react-native-web), and it
 * used to sit between the client bundle's swap and `migrate --force`. An OOM
 * there `fail`ed the deploy with new JS live, new PHP checked out, the EXIT
 * trap gracefuling Apache — and the migration never run. Nothing between the
 * checkout and the restart needs that bundle, so it belongs below the
 * migration, where a failure costs only the server render.
 *
 * ⚠️ THE GUARD IS THE SECOND. `|| echo` excused every non-zero from
 * `supervisorctl` for ever and printed a cause it had never checked: a
 * renderer that dies at process start, or a supervisord that is gone while an
 * orphan node process keeps answering /health with the previous commit's
 * bundle, both reported a green deploy. Supervisor's own "no such process" —
 * the one deploy the documented install order really does run without the
 * program — is the only sentence that may be excused.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads a file.
 *
 * @package Tests\Feature
 */
class TheDeployHookRestartsTheRendererTest extends TestCase
{
    private const HOOK = 'scripts/hooks/post-receive.template';

    private function hook(): string
    {
        $path = dirname(__DIR__, 2) . '/' . self::HOOK;

        $this->assertFileExists($path, self::HOOK . ' is the deploy; it cannot be missing.');

        return (string) file_get_contents($path);
    }

    /**
     * The position of a line, ignoring everything commented out — the file
     * quotes its own commands inside its ⚠️ paragraphs, and a comment is not
     * a step.
     *
     * @param string $hook
     * @param string $needle
     * @return int
     */
    private function step(string $hook, string $needle): int
    {
        $offset = 0;

        foreach (explode("\n", $hook) as $line) {
            if (! str_starts_with(ltrim($line), '#') && str_contains($line, $needle)) {
                return $offset;
            }

            $offset += strlen($line) + 1;
        }

        $this->fail(self::HOOK . " runs no step containing: {$needle}");
    }

    public function test_the_ssr_bundle_is_built_after_the_migration_and_before_the_restart(): void
    {
        $hook = $this->hook();

        $migrate = $this->step($hook, 'artisan migrate --force');
        $build = $this->step($hook, 'vite build --ssr');
        $swap = $this->step($hook, 'mv bootstrap/ssr.next bootstrap/ssr');
        $restart = $this->step($hook, 'supervisorctl restart inertia-ssr');

        $this->assertGreaterThan(
            $migrate,
            $build,
            'The SSR build must come AFTER `migrate --force`: it is the step most likely to fail, and a failure above the migration ships new code against the old schema.'
        );

        $this->assertGreaterThan($build, $swap, 'A build that fails must never reach the swap.');
        $this->assertGreaterThan($swap, $restart, 'The renderer is restarted after the bundle it is meant to read is in place.');
    }

    public function test_the_bundle_is_handed_to_www_data_where_it_is_written(): void
    {
        $hook = $this->hook();

        $swap = $this->step($hook, 'mv bootstrap/ssr.next bootstrap/ssr');
        $chown = $this->step($hook, 'chown -R www-data:www-data /var/www/html/bootstrap/ssr');
        $restart = $this->step($hook, 'supervisorctl restart inertia-ssr');

        $this->assertGreaterThan($swap, $chown, 'Root writes the bundle; www-data reads it. The chown travels with the swap.');
        $this->assertLessThan($restart, $chown, 'The process that reads the bundle starts after it can read it.');
    }

    public function test_no_root_php_boot_loads_a_cache_file_www_data_can_write(): void
    {
        $hook = $this->hook();

        // Every root `docker exec` that boots PHP: composer (package:discover)
        // and the artisan calls not run `-u www-data`.
        $rootBoots = [];
        foreach (explode("\n", $hook) as $line) {
            if (str_starts_with(ltrim($line), '#') || ! str_contains($line, 'docker exec')
                || str_contains($line, '-u www-data')) {
                continue;
            }
            if (str_contains($line, 'php artisan') || str_contains($line, 'composer install')) {
                $rootBoots[] = $line;
            }
        }

        $this->assertCount(3, $rootBoots, 'composer install, lang:js and theme:css are the root PHP boots; a new one must be reviewed here.');
        foreach ($rootBoots as $line) {
            $this->assertStringContainsString('"${ROOT_BOOT[@]}"', $line, "A root PHP boot must point its caches out of bootstrap/cache: {$line}");
        }

        $defined = $this->step($hook, 'ROOT_BOOT=(');
        $this->assertLessThan($this->step($hook, 'composer install'), $defined);
        foreach (['PACKAGES', 'SERVICES', 'CONFIG', 'ROUTES', 'EVENTS'] as $cache) {
            $this->assertMatchesRegularExpression(
                '/^\s*-e "APP_' . $cache . '_CACHE=\$ROOT_CACHE\/[a-z0-9-]+\.php"$/m',
                $hook,
                "APP_{$cache}_CACHE must point into the root-only directory."
            );
        }
        $this->assertMatchesRegularExpression('/ROOT_CACHE=\$\(docker exec "\$CONTAINER" mktemp -d /', $hook);
        $this->assertMatchesRegularExpression('/docker exec "\$CONTAINER" chmod 700 "\$ROOT_CACHE"/', $hook);
        $this->assertMatchesRegularExpression('/trap .*rm -rf "\$ROOT_CACHE".* EXIT/', $hook);

        // The www-data rebuild must write the REAL cache files.
        $this->assertDoesNotMatchRegularExpression('/-u www-data[^\n]*ROOT_BOOT|ROOT_BOOT[^\n]*-u www-data/', $hook);
    }

    public function test_only_a_missing_program_is_excused_and_every_other_failure_fails_the_deploy(): void
    {
        $hook = $this->hook();

        $this->assertMatchesRegularExpression(
            '/supervisorctl restart inertia-ssr \|\| fail "ssr-restart"/',
            $hook,
            'A restart that fails must `fail` the deploy — `|| echo` reported success over a FATAL renderer.'
        );

        $this->assertStringNotContainsString(
            'supervisorctl restart inertia-ssr \\',
            $hook,
            'The restart no longer continues onto an `|| echo` line.'
        );

        $this->assertMatchesRegularExpression(
            "/grep -qi 'no such process'/",
            $hook,
            "The one excuse is supervisor's own words for a program the image does not carry yet."
        );

        $this->assertMatchesRegularExpression(
            '/supervisorctl status inertia-ssr \| grep -q RUNNING/',
            $hook,
            '`supervisorctl restart` exits 0 having merely spawned something; the state is re-read afterwards.'
        );

        $this->assertMatchesRegularExpression(
            '/fail "ssr-not-running"/',
            $hook,
            'A renderer that is not RUNNING after its own restart is a failed deploy, not a warning.'
        );
    }
}
