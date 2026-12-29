<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;

/**
 * The server entry and the guest client entry reach the same screens.
 *
 * ⚠️ TWO ENTRIES MEAN TWO GLOBS, AND A DISAGREEMENT BETWEEN THEM IS INVISIBLE.
 * `resources/js/pages/inertia-auth.tsx` builds the browser's screen map;
 * `resources/js/ssr.tsx` builds the Node process's. A pattern that matches in
 * one and not the other does not fail a build and does not fail a request: the
 * server render throws, `HttpGateway` reads that as a failure, returns null,
 * and the page client-renders from the map that still works. The whole symptom
 * is a blank first frame and one `LogSsrFailure` line a minute.
 *
 * ⚠️ THE PATTERNS ARE COMPARED RESOLVED, NOT CHARACTER FOR CHARACTER, AND THE
 * DIFFERENCE IS THE POINT. `import.meta.glob` resolves its pattern against the
 * importing FILE, and these two files are in different directories —
 * `resources/js/pages/` and `resources/js/`. The plan (§3.3, §6) asked for "the
 * identical glob string"; identical strings here would mean one of the two
 * pointing at a directory that does not exist, matching nothing, and throwing
 * on every screen it was asked for. So both are resolved to repo-relative
 * paths first, which is what "the same set of screens" actually means.
 *
 * ⚠️ AND IT COMPARES THE GLOB ONLY. Their `setup`s are deliberately different:
 * the client one branches on `data-server-rendered` and MOUNTS; the server one
 * takes no element and RETURNS the tree, because on the server the return
 * value is what `renderToString` is handed. A test that compared them would
 * pin the exact bug `ssr.tsx` exists to avoid.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 *
 * @package Tests\Feature
 */
class TheSsrEntryAgreesWithTheGuestEntryTest extends TestCase
{
    private const GUEST_ENTRY = 'resources/js/pages/inertia-auth.tsx';

    private const SSR_ENTRY = 'resources/js/ssr.tsx';

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * `a/b/../c` as `a/c`, with any `./` dropped. Wildcards ride along.
     *
     * @param string $path
     * @return string
     */
    private function normalise(string $path): string
    {
        $out = [];

        foreach (explode('/', $path) as $segment) {
            if ($segment === '' || $segment === '.') {
                continue;
            }

            if ($segment === '..') {
                array_pop($out);

                continue;
            }

            $out[] = $segment;
        }

        return implode('/', $out);
    }

    /**
     * The `import.meta.glob` patterns in one entry, as repo-relative paths.
     *
     * A leading `!` is kept in place: an exclusion that resolved to the same
     * directory as an inclusion would otherwise compare equal to it.
     *
     * @param string $relative
     * @return array<int, string>
     */
    private function globs(string $relative): array
    {
        $source = (string) file_get_contents($this->root() . '/' . $relative);
        $from = dirname($relative);

        // The array form and the single-string form, exactly as
        // `EveryViteEntryExistsTest` reads them.
        preg_match_all(
            "/import\.meta\.glob<?[^>]*>?\(\s*(\[[^\]]*\]|'[^']+')/",
            $source,
            $calls
        );

        $found = [];

        foreach ($calls[1] as $argument) {
            preg_match_all("/'([^']+)'/", $argument, $patterns);

            foreach ($patterns[1] as $pattern) {
                $negated = str_starts_with($pattern, '!');
                $body = $negated ? substr($pattern, 1) : $pattern;

                $found[] = ($negated ? '!' : '') . $this->normalise($from . '/' . $body);
            }
        }

        sort($found);

        return $found;
    }

    /**
     * ⚠️ THE PREMISE. Two files with no glob call in them at all would agree
     * perfectly, and the test below would prove nothing.
     */
    public function test_both_entries_glob_something(): void
    {
        $this->assertNotSame([], $this->globs(self::GUEST_ENTRY), self::GUEST_ENTRY . ' globs nothing');
        $this->assertNotSame([], $this->globs(self::SSR_ENTRY), self::SSR_ENTRY . ' globs nothing');
    }

    public function test_the_two_entries_glob_the_same_screens(): void
    {
        $this->assertSame(
            $this->globs(self::GUEST_ENTRY),
            $this->globs(self::SSR_ENTRY),
            self::SSR_ENTRY . ' and ' . self::GUEST_ENTRY . ' must reach the same screens: a screen '
                . 'in one map and not the other renders on the client and throws on the server, '
                . 'and the only symptom is a blank first frame.'
        );
    }

    /**
     * ⚠️ AND BOTH MUST REFUSE THE TEST DIRECTORIES. The set comparison above
     * is satisfied by two entries that both ship the vitest suite, which is
     * the bug `TheBundleKeepsTheTestsOutTest` was written for.
     */
    public function test_both_entries_refuse_the_test_directories(): void
    {
        foreach ([self::GUEST_ENTRY, self::SSR_ENTRY] as $entry) {
            $refusals = array_filter(
                $this->globs($entry),
                static fn (string $pattern): bool => str_starts_with($pattern, '!')
                    && str_ends_with($pattern, '__tests__/**')
            );

            $this->assertNotSame([], $refusals, $entry . ' must exclude __tests__ from its screen glob');
        }
    }

    /**
     * ⚠️ THE SSR ENTRY MAY NOT LIVE UNDER `resources/js/pages/`. That
     * directory is globbed into `vite.config.js`'s CLIENT input array, so an
     * SSR entry there would be built for the browser — with
     * `@inertiajs/react/server` and node's `http`, `node:cluster` and
     * `node:os` inside it — and `EveryViteEntryExistsTest` would fail it as an
     * entry no view names.
     */
    public function test_the_ssr_entry_is_not_a_client_entry(): void
    {
        $this->assertFileExists($this->root() . '/' . self::SSR_ENTRY);
        $this->assertStringNotContainsString('resources/js/pages/', dirname(self::SSR_ENTRY) . '/');
        $this->assertStringContainsString(
            "ssr: 'resources/js/ssr.tsx'",
            (string) file_get_contents($this->root() . '/vite.config.js'),
            'the SSR entry reaches the build through laravel({ ssr: … }) and nothing else'
        );
    }
}
