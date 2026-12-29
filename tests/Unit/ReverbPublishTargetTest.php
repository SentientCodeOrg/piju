<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Where PHP publishes a broadcast, which is not where a browser connects.
 *
 * ⚠️ WHAT THIS EXISTS FOR. `config/broadcasting.php` read REVERB_HOST/PORT/
 * SCHEME for the server-side publish. Those three are the PUBLIC name — the one
 * ReverbClientConfig hands to Echo, `web.piju.app:443` over https — so on the
 * only deployment that sets them, every broadcast went out through the proxy
 * and back to Apache. Laravel serves no `/apps/{id}/events`, so the publish got
 * the application's own 404 page and TaskLiveBroadcaster logged it as
 * `Pusher error: <!doctype html> …`.
 *
 * It fails as a WARNING and the write it belongs to still succeeds, so nothing
 * alerts, nothing 500s, and the only symptom is that boards stop moving. Live
 * updates were dead for every workspace on production for as long as the
 * variables had been set, and the instance looked healthy throughout.
 *
 * ⚠️ A UNIT TEST BECAUSE THE BUG IS THE MAPPING, not the driver. It evaluates
 * the config file under a chosen environment and reads the array back — no
 * container, no schema, and no Reverb. Standing one up would be a test of
 * Laravel, and it is the two names being confusable that has to stay caught.
 *
 * @package Tests\Unit
 */
final class ReverbPublishTargetTest extends TestCase
{
    /**
     * Every key these assertions depend on, so the ambient environment — CI, a
     * developer's shell, phpunit.xml, this checkout's own .env — cannot decide
     * the answer. Each is cleared from all THREE places `env()` reads.
     *
     * @var list<string>
     */
    private const KEYS = [
        'REVERB_HOST',
        'REVERB_PORT',
        'REVERB_SCHEME',
        'REVERB_SERVER_PORT',
        'REVERB_PUBLISH_HOST',
        'REVERB_PUBLISH_PORT',
        'REVERB_PUBLISH_SCHEME',
        'APP_ENV',
        'BROADCAST_CONNECTION',
        'REVERB_APP_KEY',
        'REVERB_APP_SECRET',
        'REVERB_APP_ID',
    ];

    /**
     * The publish target under a production-shaped environment: the browser has
     * a public name, and the publish still goes to the daemon beside it.
     *
     * @return void
     */
    public function test_publish_target_ignores_the_browser_facing_host(): void
    {
        $options = $this->publishOptions([
            'REVERB_HOST' => 'web.piju.app',
            'REVERB_PORT' => '443',
            'REVERB_SCHEME' => 'https',
        ]);

        $this->assertSame('127.0.0.1', $options['host']);
        $this->assertSame(8080, $options['port']);
        $this->assertSame('http', $options['scheme']);
        $this->assertFalse($options['useTLS']);
    }

    /**
     * Moving the daemon's port moves the publish with it — the two are one
     * process, and a listen port nothing publishes to is the same failure in a
     * different variable.
     *
     * @return void
     */
    public function test_publish_port_follows_the_daemons_listen_port(): void
    {
        $options = $this->publishOptions([
            'REVERB_HOST' => 'web.piju.app',
            'REVERB_PORT' => '443',
            'REVERB_SERVER_PORT' => '9090',
        ]);

        $this->assertSame(9090, $options['port']);
    }

    /**
     * The escape hatch: a daemon somewhere else is still configurable, and is
     * the only thing REVERB_PUBLISH_* is for.
     *
     * @return void
     */
    public function test_publish_target_can_be_moved_off_the_container(): void
    {
        $options = $this->publishOptions([
            'REVERB_HOST' => 'web.piju.app',
            'REVERB_PORT' => '443',
            'REVERB_PUBLISH_HOST' => 'reverb.internal',
            'REVERB_PUBLISH_PORT' => '8443',
            'REVERB_PUBLISH_SCHEME' => 'https',
        ]);

        $this->assertSame('reverb.internal', $options['host']);
        $this->assertSame(8443, $options['port']);
        $this->assertSame('https', $options['scheme']);
        $this->assertTrue($options['useTLS']);
    }

    /**
     * Outside local/testing a missing or default Reverb secret refuses to boot,
     * from both config files — it would otherwise let anyone sign a private
     * channel subscription with the literal committed in this repository.
     *
     * @return void
     */
    public function test_production_refuses_missing_or_default_reverb_secret(): void
    {
        foreach (['config/broadcasting.php', 'config/reverb.php'] as $file) {
            foreach ([[], ['REVERB_APP_KEY' => 'k', 'REVERB_APP_SECRET' => 'sentient-os-secret']] as $extra) {
                try {
                    $this->publishOptions(['APP_ENV' => 'production'] + $extra, $file);
                    $this->fail("$file booted on a default secret");
                } catch (\RuntimeException $e) {
                    $this->assertStringContainsString('REVERB_APP_', $e->getMessage());
                }
            }
        }
    }

    /**
     * A generated pair boots in production; the public literals still work
     * under local/testing, and a non-Reverb driver needs neither.
     *
     * @return void
     */
    public function test_production_accepts_real_secret_and_dev_keeps_defaults(): void
    {
        $real = ['APP_ENV' => 'production', 'REVERB_APP_KEY' => 'abc', 'REVERB_APP_SECRET' => 'def'];

        $this->assertSame('def', $this->publishOptions($real, 'config/reverb.php', 'secret'));
        $this->assertSame('sentient-os-secret', $this->publishOptions(['APP_ENV' => 'local'], 'config/reverb.php', 'secret'));
        $this->assertSame('reverb', $this->publishOptions(['APP_ENV' => 'production', 'BROADCAST_CONNECTION' => 'log'], 'config/broadcasting.php', 'driver'));
    }

    /**
     * Evaluate config/broadcasting.php under exactly the given environment and
     * return the reverb connection's publish options.
     *
     * @param array<string, string> $env
     * @param string|null $field When set, return that field of the app (reverb.php) or connection instead of its options
     * @return mixed
     */
    private function publishOptions(array $env, string $file = 'config/broadcasting.php', ?string $field = null)
    {
        $env += ['APP_ENV' => 'testing'];

        $restore = [];

        // ⚠️ `putenv()` TOO, AND IT IS THE ONE THAT MATTERS. `env()` reads
        // through Illuminate\Support\Env, whose repository is $_ENV, $_SERVER
        // AND — appended by Env::getRepository() — Dotenv's PutenvAdapter. The
        // first adapter holding the key answers, so clearing the superglobals
        // alone does not silence a value; it PROMOTES getenv() to decide.
        //
        // Nothing in this file puts anything there, and Dotenv does: booting
        // the framework putenv()s every line of this checkout's .env, which
        // sets REVERB_SERVER_PORT=8085 on purpose (the sentient-os-app
        // container holds 8080). A unit test knows nothing of that — until it
        // shares a paratest worker process with a test that boots the
        // application, at which point `test_publish_target_ignores_the_browser
        // _facing_host` reads 8085 and fails asserting 8080. Which is why it
        // passed alone, passed across `--parallel tests/Unit`, and failed only
        // in a full parallel run: the leak is per PROCESS, and which files
        // share one is decided by the scheduler.
        foreach (self::KEYS as $key) {
            $previousGetenv = getenv($key);

            $restore[$key] = [
                $_ENV[$key] ?? null,
                $_SERVER[$key] ?? null,
                $previousGetenv === false ? null : $previousGetenv,
            ];

            unset($_ENV[$key], $_SERVER[$key]);
            putenv($key);
        }

        foreach ($env as $key => $value) {
            $_ENV[$key] = $value;
            $_SERVER[$key] = $value;
            putenv($key . '=' . $value);
        }

        try {
            // Plain `require`, so the file is re-evaluated per case.
            $config = require dirname(__DIR__, 2) . '/' . $file;
        } finally {
            foreach ($restore as $key => [$previousEnv, $previousServer, $previousGetenv]) {
                unset($_ENV[$key], $_SERVER[$key]);
                putenv($key);

                if ($previousEnv !== null) {
                    $_ENV[$key] = $previousEnv;
                }

                if ($previousServer !== null) {
                    $_SERVER[$key] = $previousServer;
                }

                if ($previousGetenv !== null) {
                    putenv($key . '=' . $previousGetenv);
                }
            }
        }

        if ($file === 'config/reverb.php') {
            return $field === null ? $config['apps']['apps'][0] : $config['apps']['apps'][0][$field];
        }

        return $field === null ? $config['connections']['reverb']['options'] : $config['connections']['reverb'][$field];
    }
}
