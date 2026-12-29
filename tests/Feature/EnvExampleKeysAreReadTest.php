<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Every setting `.env.example` offers must be one something actually reads.
 *
 * ⚠️ WHAT THIS EXISTS FOR. `.env.example` set `BROADCAST_CONNECTION=log` while
 * `config/broadcasting.php` read `BROADCAST_DRIVER` — a name inherited from
 * Sentient OS. The line was inert in every .env copied from it, so every
 * environment broadcast to Reverb while its configuration said `log`, and
 * nothing failed, because the driver actually in use was the one anybody would
 * have chosen anyway. A dead setting is worse than a missing one: it reads as a
 * decision that was taken.
 *
 * ⚠️ THIS DIRECTION ONLY. The reverse — every `env()` call having a line in
 * `.env.example` — is not a rule: the framework and its packages read dozens of
 * keys nobody should have to list. A key OFFERED and read by NOTHING is the
 * failure with no legitimate case.
 *
 * @package Tests\Feature
 */
class EnvExampleKeysAreReadTest extends TestCase
{
    /**
     * Keys nothing in this repository reads by name, with the reason.
     *
     * ⚠️ EVERY ENTRY IS A LIABILITY, not a waiver. Adding one says "the reader
     * is somewhere I cannot grep", which is true of the framework's own
     * bootstrap and false of everything else.
     *
     * @var array<string, string>
     */
    private const READ_ELSEWHERE = [
        'APP_KEY'            => 'Illuminate\Encryption\EncryptionServiceProvider, via config/app.php cipher setup',
        'APP_MAINTENANCE_STORE' => 'framework maintenance mode, commented out in .env.example',
        'PHP_CLI_SERVER_WORKERS' => 'the PHP built-in server, not the application',
        'BCRYPT_ROUNDS'      => 'config/hashing.php ships with the framework defaults',
    ];

    /**
     * @return void
     */
    public function test_every_key_offered_by_env_example_is_read_somewhere(): void
    {
        $example = base_path('.env.example');
        $this->assertFileExists($example);

        $keys = [];
        foreach (file($example, FILE_IGNORE_NEW_LINES) as $line) {
            // Commented-out keys are documentation, not settings in force.
            if (preg_match('/^([A-Z][A-Z0-9_]*)=/', $line, $m)) {
                $keys[] = $m[1];
            }
        }

        // ⚠️ THE PREMISE, ASSERTED. A regex that matched nothing would make
        // every claim below vacuously true and this test permanently green.
        $this->assertGreaterThan(
            30,
            count($keys),
            'Parsed too few keys out of .env.example — the test is not reading the file it thinks it is.'
        );

        $haystack = '';
        foreach (['config', 'app', 'bootstrap', 'routes', 'database'] as $dir) {
            foreach ($this->phpFilesIn(base_path($dir)) as $file) {
                $haystack .= file_get_contents($file);
            }
        }

        $dead = [];
        foreach ($keys as $key) {
            if (isset(self::READ_ELSEWHERE[$key])) {
                continue;
            }
            if (!str_contains($haystack, "'{$key}'") && !str_contains($haystack, "\"{$key}\"")) {
                $dead[] = $key;
            }
        }

        $this->assertSame([], $dead, sprintf(
            ".env.example offers %d setting(s) that nothing reads: %s\n"
            . "Either the name is wrong (which is what BROADCAST_DRIVER was), "
            . "or the line should go, or it belongs in READ_ELSEWHERE with a reason.",
            count($dead),
            implode(', ', $dead)
        ));
    }

    /**
     * @param string $dir
     * @return array<int, string>
     */
    private function phpFilesIn(string $dir): array
    {
        if (!is_dir($dir)) {
            return [];
        }

        $files = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if ($file->isFile() && $file->getExtension() === 'php') {
                $files[] = $file->getPathname();
            }
        }

        return $files;
    }
}
