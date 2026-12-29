<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use Tests\Support\FindsFiles;

/**
 * Testing Library and vitest do not ship to readers.
 *
 * ⚠️ THIS IS A REGRESSION TEST FOR A BUG THAT FAILED NOTHING. The Inertia entry
 * builds its screen map with `import.meta.glob('../web/screens/**\/*.tsx')`, and
 * that pattern matches `screens/__tests__/Trash.test.tsx` — so Rollup followed
 * the test file into `@testing-library/react`, `vitest` and a locale module and
 * put all of it in the production bundle. It went from 336 kB to 787 kB. The
 * page worked. The suite was green. The only symptom was a number in the build
 * output nobody had reason to read, which is exactly the kind of thing that
 * survives to production and then survives there.
 *
 * ⚠️ THE CHECK IS ON THE SOURCE, NOT ON THE BUILD, because the build is not
 * here. `public/build` is gitignored and the suite renders views with
 * `withoutVite()`, so a test that measured a chunk would be skipped on every
 * machine that has not just run `npm run build` — which is every machine in CI.
 * What is always true is the import graph: an entry reaches only files that a
 * production module names, so a production module naming a test package is the
 * whole of the failure. It is `EveryViteEntryExistsTest`'s bargain exactly.
 *
 * ⚠️ AND THE NEGATIVE GLOB IS CHECKED TOO. It is the fix that shipped, it is
 * one character from being wrong, and a `**\/*.tsx` written back on a tidy-up
 * would put the tests back in the bundle without changing any file this test
 * would otherwise read.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 *
 * @package Tests\Feature
 */
class TheBundleKeepsTheTestsOutTest extends TestCase
{
    use FindsFiles;

    /**
     * The trees and files a Vite entry can reach.
     *
     * ⚠️ `ssr.tsx` IS A FILE, NOT A TREE, AND IT WOULD HAVE ESCAPED THIS GUARD
     * ENTIRELY. It is a real entry — the one `laravel({ ssr: … })` builds — and
     * it lives BESIDE `pages/` rather than in it, deliberately, so that
     * `vite.config.js`'s client glob does not also build it for a browser. The
     * three names above are directories; bare `resources/js/` is not one of
     * them, so nothing here read that file at all.
     *
     * `apps/desktop/src/rich` ships in the desktop bundle and
     * `apps/mobile/editor` in the phone's web-view page (D8 of
     * `dev-docs/2026-09-23-rich-editor-on-every-client.md`).
     *
     * @var array<int, string>
     */
    private const SHIPPED = [
        '/resources/js/pages',
        '/resources/js/web',
        '/resources/js/ui',
        '/resources/js/ssr.tsx',
        '/apps/desktop/src/rich',
        '/apps/mobile/editor',
    ];

    /**
     * Packages that exist to be run by a test runner and by nothing else.
     *
     * @var array<int, string>
     */
    private const TEST_ONLY = ['vitest', '@testing-library/', 'jsdom', '@vitest/'];

    /**
     * The three entries whose globs decide what each bundle holds.
     *
     * ⚠️ THREE, AND EACH SPELLS THE EXCLUSION DIFFERENTLY, WHICH IS WHY THE
     * CHECK BELOW READS THE PATTERN RATHER THAN THE LINE. The app entry
     * excludes `../web/screens/**\/__tests__/**`; the guest entry narrows to
     * `Auth/` and excludes `../web/screens/Auth/**\/__tests__/**`; and
     * `ssr.tsx` sits one directory higher, so its otherwise identical pattern
     * begins `./` rather than `../` — `import.meta.glob` resolves against the
     * importing file, and a literal copy of either of the others there would
     * name a directory that does not exist and match nothing.
     *
     * @var array<int, string>
     */
    private const ENTRIES = [
        '/resources/js/pages/inertia.tsx',
        '/resources/js/pages/inertia-auth.tsx',
        '/resources/js/ssr.tsx',
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * Every shipped browser module, with the test files left out.
     *
     * @return array<int, string>
     */
    private function shipped(): array
    {
        $found = [];

        foreach (self::SHIPPED as $tree) {
            if (is_file($this->root() . $tree)) {
                $found[] = $this->root() . $tree;

                continue;
            }

            foreach (['.ts', '.tsx'] as $suffix) {
                foreach ($this->filesUnder($this->root() . $tree, $suffix) as $file) {
                    if (str_contains($file, '/__tests__/') || str_contains($file, '.test.')) {
                        continue;
                    }

                    $found[] = $file;
                }
            }
        }

        sort($found);

        return $found;
    }

    /**
     * ⚠️ THE PREMISE, IN BOTH DIRECTIONS. With no shipped modules the import
     * check proves nothing; with no test files beside them there is nothing for
     * a glob to pick up by mistake, and the bug this guards could not recur.
     */
    public function test_there_are_shipped_modules_and_tests_living_beside_them(): void
    {
        $this->assertNotSame([], $this->shipped(), 'no shipped browser modules; the check below would prove nothing');

        $tests = array_filter(
            $this->filesUnder($this->root() . '/resources/js/web', '.tsx'),
            static fn (string $file): bool => str_contains($file, '/__tests__/')
        );

        $this->assertNotSame(
            [],
            $tests,
            'no test files under resources/js/web/**/__tests__/; the glob this guards cannot go wrong yet'
        );
    }

    public function test_no_shipped_module_imports_a_test_package(): void
    {
        $problems = [];

        foreach ($this->shipped() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            foreach (explode("\n", (string) file_get_contents($file)) as $number => $line) {
                // Only real import statements. Every file in this product
                // explains itself, and one of the explanations names vitest.
                if (preg_match("/^\\s*(?:import|export)\\b[^\\n]*['\"]([^'\"]+)['\"]/", $line, $found) !== 1) {
                    continue;
                }

                foreach (self::TEST_ONLY as $package) {
                    if (str_starts_with($found[1], $package)) {
                        $problems[] = sprintf('%s:%d imports %s', $relative, $number + 1, $found[1]);
                    }
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "A Vite entry reaches these, so this is the test runner in the reader's bundle:\n"
                . implode("\n", $problems)
        );
    }

    public function test_every_entry_glob_still_refuses_the_test_directories(): void
    {
        foreach (self::ENTRIES as $entry) {
            $source = (string) file_get_contents($this->root() . $entry);

            preg_match_all(
                "/import\.meta\.glob<?[^>]*>?\(\s*(\[[^\]]*\]|'[^']+')/",
                $source,
                $calls
            );

            $this->assertNotSame([[]], [$calls[1]], $entry . ' has no import.meta.glob to check');

            foreach ($calls[1] as $argument) {
                preg_match_all("/'([^']+)'/", $argument, $patterns);

                $refusals = array_filter(
                    $patterns[1],
                    static fn (string $pattern): bool => str_starts_with($pattern, '!')
                        && str_ends_with($pattern, '__tests__/**')
                );

                $this->assertNotSame(
                    [],
                    $refusals,
                    $entry . ' must exclude __tests__ from its screen glob, or the suite ships with the bundle'
                );
            }
        }
    }
}
