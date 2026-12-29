<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use Tests\Support\FindsFiles;

/**
 * Nothing the SSR bundle imports touches a browser as it loads.
 *
 * ⚠️ THE FAILURE THIS GUARDS AGAINST IS INVISIBLE IN EVERY OTHER SIGNAL. A
 * module that reads `window` or `document` while it is being IMPORTED throws
 * inside the Node process; `@inertiajs/core` classifies it, answers 500,
 * `HttpGateway` reads that as a failure and returns null, and the root view
 * falls through to the client pair. The page is correct. The build was green.
 * The suite is green — `phpunit.xml` pins `INERTIA_SSR_ENABLED=false`, and
 * `AssertableInertia` reads `viewData('page')` rather than the HTML, so no
 * existing assertion anywhere can tell whether a render happened. What is left
 * is a blank first frame on eight pages and one `LogSsrFailure` line a minute.
 *
 * ⚠️ MODULE SCOPE, AND HERE IS EXACTLY HOW THAT IS DECIDED. The source has its
 * comments removed and is then walked character by character, tracking string
 * and template literals and counting `{` / `}`. A needle counts only when it
 * is outside every brace block and outside every string. So:
 *
 * - a component body, a hook, a handler, a class method — all inside braces,
 *   all allowed, because none of them runs at import;
 * - a top-level `const x = window.matchMedia(…)` — refused, including the
 *   multi-line form, since parentheses are not counted;
 * - a sentence in a docblock naming `document.` — invisible, comments first.
 *
 * ⚠️ AND THE KNOWN GAP IS NAMED RATHER THAN PAPERED OVER. A browser call
 * inside a module-scope OBJECT literal is inside braces and would be missed.
 * Nothing in this tree writes one, and this is a SOURCE denylist — the
 * complement is `classifySSRError`, which detects the same thing at runtime and
 * is what `LogSsrFailure` reports. Neither is enough alone.
 *
 * ⚠️ IT WALKS FROM `resources/js/ssr.tsx`, NOT OVER A DIRECTORY, which is the
 * only framing that stays right as batches land. The guest screens arrive one
 * at a time under `web/screens/Auth/`, reached through the entry's own
 * `import.meta.glob` — the same edge `EveryViteEntryExistsTest` has to follow,
 * and for the same reason.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 *
 * @package Tests\Feature
 */
class TheSsrBundleNeedsNoBrowserTest extends TestCase
{
    use FindsFiles;

    private const ENTRY = 'resources/js/ssr.tsx';

    /**
     * What a module may not reach for while it is being imported.
     *
     * @var array<string, string>
     */
    private const REFUSED = [
        'window.' => 'there is no window in Node; read it in an effect or a handler',
        'document.' => 'there is no document in Node; read it in an effect or a handler',
        'localStorage' => 'there is no localStorage in Node; read it in an effect',
        'matchMedia' => 'there is no matchMedia in Node — the guest tree decides its theme in CSS (plan §3.5)',
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * The source with every comment replaced by spaces of the same length.
     *
     * Offsets are preserved so the reported line number is the real one.
     *
     * @param string $source
     * @return string
     */
    private function withoutComments(string $source): string
    {
        $out = '';
        $length = strlen($source);
        $i = 0;

        while ($i < $length) {
            $two = substr($source, $i, 2);

            if ($two === '//') {
                while ($i < $length && $source[$i] !== "\n") {
                    $out .= ' ';
                    $i++;
                }

                continue;
            }

            if ($two === '/*') {
                while ($i < $length && substr($source, $i, 2) !== '*/') {
                    $out .= $source[$i] === "\n" ? "\n" : ' ';
                    $i++;
                }

                $out .= '  ';
                $i += 2;

                continue;
            }

            // A string may hold a `//` that is not a comment, so strings are
            // stepped over here rather than after.
            if ($source[$i] === "'" || $source[$i] === '"' || $source[$i] === '`') {
                $quote = $source[$i];
                $out .= $source[$i];
                $i++;

                while ($i < $length) {
                    if ($source[$i] === '\\') {
                        $out .= substr($source, $i, 2);
                        $i += 2;

                        continue;
                    }

                    $out .= $source[$i];

                    if ($source[$i] === $quote) {
                        $i++;

                        break;
                    }

                    $i++;
                }

                continue;
            }

            $out .= $source[$i];
            $i++;
        }

        return $out;
    }

    /**
     * Every refused needle this source names outside a brace block.
     *
     * @param string $source
     * @return array<int, array{0: string, 1: int}> needle, line number.
     */
    private function browserApisAtModuleScope(string $source): array
    {
        $clean = $this->withoutComments($source);
        $length = strlen($clean);
        $depth = 0;
        $line = 1;
        $found = [];

        for ($i = 0; $i < $length; $i++) {
            $char = $clean[$i];

            if ($char === "\n") {
                $line++;

                continue;
            }

            // Strings survived `withoutComments`; step over them so a brace or
            // a needle inside one counts for nothing.
            if ($char === "'" || $char === '"' || $char === '`') {
                $quote = $char;
                $i++;

                while ($i < $length) {
                    if ($clean[$i] === '\\') {
                        $i += 2;

                        continue;
                    }

                    if ($clean[$i] === "\n") {
                        $line++;
                    } elseif ($clean[$i] === $quote) {
                        break;
                    }

                    $i++;
                }

                continue;
            }

            if ($char === '{') {
                $depth++;

                continue;
            }

            if ($char === '}') {
                $depth = max(0, $depth - 1);

                continue;
            }

            if ($depth !== 0) {
                continue;
            }

            foreach (array_keys(self::REFUSED) as $needle) {
                if (substr($clean, $i, strlen($needle)) === $needle) {
                    $found[] = [$needle, $line];
                }
            }
        }

        return $found;
    }

    /**
     * The files a specifier could mean — `EveryViteEntryExistsTest`'s list.
     *
     * ⚠️ A DIRECTORY SPECIFIER NEVER OFFERS ITSELF AS A CANDIDATE, for the
     * same reason `EveryViteEntryExistsTest::candidates()` carries this same
     * `is_dir()` check: a barrel import such as `from '../../../ui/auth'`
     * resolves `realpath()` against the directory `ui/auth` as readily as
     * against a file, `reached()` below enqueues every candidate that
     * resolves rather than stopping at the first, and the bare directory
     * then reached `file_get_contents()`, which raises "Is a directory"
     * rather than returning source to scan.
     *
     * @param string $specifier
     * @param string $from The directory the specifier is resolved against — the importing file's own directory.
     * @return array<int, string>
     */
    private function candidates(string $specifier, string $from): array
    {
        if (!str_starts_with($specifier, '.')) {
            return [];
        }

        if (is_dir($from . '/' . $specifier)) {
            return [
                $specifier . '/index.ts',
                $specifier . '/index.tsx',
                $specifier . '/index.js',
            ];
        }

        return [
            $specifier,
            $specifier . '.ts',
            $specifier . '.tsx',
            $specifier . '.js',
            $specifier . '/index.ts',
            $specifier . '/index.tsx',
            $specifier . '/index.js',
        ];
    }

    /**
     * `$file` as a specifier would spell it from `$from`, dots and all —
     * `EveryViteEntryExistsTest::relativeTo()`'s own copy, duplicated for the
     * same reason `candidates()` above already is: this file reads only
     * `ssr.tsx`'s graph and that one reads the client entries', so a shared
     * helper would be the one place neither test owns alone.
     *
     * @param string $from
     * @param string $file
     * @return string
     */
    private function relativeTo(string $from, string $file): string
    {
        $fromParts = explode('/', trim((string) realpath($from), '/'));
        $fileParts = explode('/', trim((string) realpath($file), '/'));

        while ($fromParts !== [] && $fileParts !== [] && $fromParts[0] === $fileParts[0]) {
            array_shift($fromParts);
            array_shift($fileParts);
        }

        if ($fromParts === []) {
            return './' . implode('/', $fileParts);
        }

        return str_repeat('../', count($fromParts)) . implode('/', $fileParts);
    }

    /**
     * Does one of `import.meta.glob`'s `!` patterns exclude this file?
     *
     * ⚠️ A REGEX BUILT FROM THE WHOLE PATTERN, NOT A SUBSTRING TAKEN FROM
     * ONE PIECE OF IT. What this replaced took the literal text before a
     * refusal pattern's first wildcard — for the `__tests__` exclusion that
     * is the fragment `/web/screens/Auth/`, dots trimmed — and asked whether
     * the CANDIDATE FILE's path merely CONTAINED that fragment, which every
     * file under `Auth/` does, `__tests__` or not, so this refused all eight
     * guest screens along with the seven test files it was written to drop,
     * and `reached()` walked none of them. `EveryViteEntryExistsTest::
     * refusedBy()`/`glob()` already solve this correctly: turn the pattern
     * into an anchored regex (a double wildcard for any depth, a single one
     * for one path segment) and match it against the file's path AS A
     * SPECIFIER RELATIVE TO `$from`, the shape `import.meta.glob` itself
     * matches against.
     *
     * @param array<int, string> $refused Patterns with their leading `!` already stripped.
     * @param string $from
     * @param string $file
     * @return bool
     */
    private function refusedBy(array $refused, string $from, string $file): bool
    {
        $relative = $this->relativeTo($from, $file);

        foreach ($refused as $pattern) {
            $quoted = preg_quote($pattern, '#');
            $regex = '#^' . str_replace(
                ['\*\*/', '\*\*', '\*'],
                ['(?:.*/)?', '.*', '[^/]*'],
                $quoted
            ) . '$#';

            if (preg_match($regex, $relative) === 1) {
                return true;
            }
        }

        return false;
    }

    /**
     * Every file one `import.meta.glob` pattern reaches, from one directory.
     *
     * ⚠️ SIMPLER THAN `EveryViteEntryExistsTest`'s, ON PURPOSE. That one has to
     * decide reachability exactly, because a false positive there is an orphan
     * report about a file that is fine. Here a slightly WIDE walk is the safe
     * direction: it scans a module that would not have shipped, which at worst
     * asks a question about a file nobody imports.
     *
     * @param string $from
     * @param string $pattern
     * @return array<int, string>
     */
    private function glob(string $from, string $pattern): array
    {
        $base = realpath($from . '/' . rtrim(explode('*', $pattern)[0], '/'));

        if ($base === false || !is_dir($base)) {
            return [];
        }

        $found = [];

        foreach (['.ts', '.tsx', '.js'] as $extension) {
            foreach ($this->filesUnder($base, $extension) as $file) {
                $found[] = $file;
            }
        }

        return $found;
    }

    /**
     * Every module the SSR entry reaches, entry included.
     *
     * @return array<int, string>
     */
    private function reached(): array
    {
        $queue = [$this->root() . '/' . self::ENTRY];
        $seen = [];

        while ($queue !== []) {
            $file = array_pop($queue);
            $real = realpath($file);

            if ($real === false || isset($seen[$real])) {
                continue;
            }

            $seen[$real] = true;
            $source = (string) file_get_contents($real);

            // The three import spellings, verbatim from
            // `EveryViteEntryExistsTest::test_every_module_is_reached_by_some_entry`.
            preg_match_all(
                "/(?:^import\s+[^';]*?from\s*|^import\s*|\bimport\()\s*'([^']+)'/m",
                $source,
                $imports
            );

            foreach ($imports[1] as $specifier) {
                foreach ($this->candidates($specifier, dirname($real)) as $candidate) {
                    $target = realpath(dirname($real) . '/' . $candidate);

                    if ($target !== false) {
                        $queue[] = $target;
                    }
                }
            }

            preg_match_all(
                "/import\.meta\.glob<?[^>]*>?\(\s*(\[[^\]]*\]|'[^']+')/",
                $source,
                $calls
            );

            foreach ($calls[1] as $argument) {
                preg_match_all("/'([^']+)'/", $argument, $patterns);

                $wanted = [];
                $refused = [];

                foreach ($patterns[1] as $pattern) {
                    if (str_starts_with($pattern, '!')) {
                        $refused[] = substr($pattern, 1);
                    } else {
                        $wanted[] = $pattern;
                    }
                }

                foreach ($wanted as $pattern) {
                    foreach ($this->glob(dirname($real), $pattern) as $target) {
                        if ($this->refusedBy($refused, dirname($real), $target)) {
                            continue;
                        }

                        $queue[] = $target;
                    }
                }
            }
        }

        return array_keys($seen);
    }

    /**
     * ⚠️ THE PREMISE. A walk that reached only the entry would pass over a
     * `GuestAppearance` that read `matchMedia` at the top of the file.
     */
    public function test_the_walk_reaches_what_the_entry_imports(): void
    {
        $reached = array_map(fn (string $file): string => str_replace($this->root() . '/', '', $file), $this->reached());

        $this->assertContains(self::ENTRY, $reached);
        $this->assertContains('resources/js/web/guest/GuestAppearance.tsx', $reached);
        $this->assertContains('resources/js/ui/tokens.tsx', $reached);
    }

    /**
     * ⚠️ THE GUARD, PROVEN ALIVE, NOT ONLY FIXED. `refusedBy()`'s old
     * substring check refused every file under `web/screens/Auth/` — the
     * `__tests__` exclusion pattern's own directory, dots and all — so
     * `reached()` walked the entry and stopped: not one guest screen was
     * ever scanned by `test_no_module_in_the_ssr_graph_touches_a_browser_
     * as_it_loads()`, and that test stayed green regardless of what any of
     * them did. Asserting the walked set is non-empty AND names each screen
     * is what would have caught that: a guard that silently scans nothing is
     * indistinguishable from a passing test until something asks what it
     * actually looked at.
     */
    public function test_the_walk_reaches_every_guest_screen_the_ssr_entry_globs(): void
    {
        $reached = array_map(fn (string $file): string => str_replace($this->root() . '/', '', $file), $this->reached());

        $this->assertNotEmpty($reached, 'the walk reached nothing at all');

        foreach ([
            'AppConfirm.tsx',
            'AppDeclined.tsx',
            'ForgotPassword.tsx',
            'Join.tsx',
            'Login.tsx',
            'Register.tsx',
            'ResetPassword.tsx',
            'TwoFactorChallenge.tsx',
            'passkeys.ts',
        ] as $screen) {
            $this->assertContains(
                'resources/js/web/screens/Auth/' . $screen,
                $reached,
                sprintf('the walk did not reach %s — the refusal pattern is refusing it again', $screen)
            );
        }

        // ⚠️ AND THE EXCLUSION STILL EXCLUDES. Widening the match must not
        // widen it into refusing nothing — the seven files under
        // `__tests__/` are exactly what the pattern names, and none of them
        // should be part of what the SSR process actually loads.
        foreach ($reached as $file) {
            $this->assertStringNotContainsString(
                '/web/screens/Auth/__tests__/',
                $file,
                'a test file reached the SSR walk — the refusal pattern stopped excluding it'
            );
        }
    }

    public function test_no_module_in_the_ssr_graph_touches_a_browser_as_it_loads(): void
    {
        $problems = [];

        foreach ($this->reached() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            foreach ($this->browserApisAtModuleScope((string) file_get_contents($file)) as [$needle, $line]) {
                $problems[] = sprintf('%s:%d reads %s — %s', $relative, $line, $needle, self::REFUSED[$needle]);
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "The SSR process imports these, so each one throws at module load and every guest page "
                . "silently client-renders:\n" . implode("\n", $problems)
        );
    }

    /**
     * ⚠️ THE SCANNER ITSELF, BECAUSE A SCANNER THAT MATCHED NOTHING WOULD MAKE
     * THE TEST ABOVE PASS OVER ANYTHING. Four cases: the one that must be
     * caught, and the three that must not.
     */
    public function test_the_scanner_tells_module_scope_from_a_function_body(): void
    {
        $caught = $this->browserApisAtModuleScope("const dark = window.matchMedia('(prefers-color-scheme: dark)');\n");
        $this->assertSame([['window.', 1], ['matchMedia', 1]], $caught);

        $this->assertSame(
            [],
            $this->browserApisAtModuleScope("function paint() {\n  document.title = 'x';\n}\n"),
            'a function body does not run at import'
        );

        $this->assertSame(
            [],
            $this->browserApisAtModuleScope("// window.foo is fine in a comment\n/* and document.bar too */\n"),
            'comments are not code'
        );

        $this->assertSame(
            [],
            $this->browserApisAtModuleScope("const why = 'window.location is what this refuses';\n"),
            'a string is not an access'
        );
    }
}
