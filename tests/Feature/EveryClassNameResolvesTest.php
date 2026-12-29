<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * Every class name this application writes down resolves to a class.
 *
 * ⚠️ WRITTEN AFTER THE THIRD ONE IN A DAY. A PHP class reference that resolves
 * to nothing is legal, silent, and fails only when its line runs — and during a
 * port, the lines that run in a test suite are a small fraction of the lines
 * that exist. The three:
 *
 *   - `App\Services\Notifications\ActivityType`, a sibling file the copy plan
 *     missed. 430 failures, but only because a Blade component on every page
 *     happened to reach it.
 *   - `App\Http\Concerns\ReadsScalarRequestInput`, a trait that never came
 *     across. Every time-block move was a 500 and nothing else noticed.
 *   - `App\Support\Config` in Formatter — the worst of the three, because
 *     nothing was missing. `Config::get()` was written with no import, so PHP
 *     resolved it against the file's OWN namespace and looked for a class that
 *     has never existed anywhere. Eight call sites, live, in a class three
 *     Blade views call directly.
 *
 * That third kind is why this test tokenises rather than reading `use` lines.
 * An unimported name is invisible to an import check: there is no import to be
 * wrong.
 *
 * ⚠️ NO CONTAINER, DELIBERATELY — extends PHPUnit's TestCase, not the
 * application's. This asks the AUTOLOADER whether a name maps to a file, which
 * needs no database, no tenant context and no migration, and takes about a
 * second. Booting the app to ask would make the cheapest guard here as
 * expensive as everything else.
 */
class EveryClassNameResolvesTest extends TestCase
{
    /**
     * Names that are not classes and never will be.
     *
     * @var array<int, string>
     */
    private const NOT_CLASSES = ['self', 'static', 'parent', 'class'];

    /**
     * Every file that can write a class name down.
     *
     * ⚠️ BLADE TOO, AND IT WAS NOT AT FIRST. `resources/views/app/stats.blade.php`
     * (since deleted — the page is React) called `\App\Services\Projects\TimeAmount::format()` — a class from the
     * module this application was extracted OUT of — six times, and this guard
     * did not look at views, so it passed. A Blade file writes fully-qualified
     * names exactly as PHP does; excluding it left the largest surface that
     * does so unchecked.
     *
     * ⚠️ THE COMPILED VIEWS ARE NOT SCANNED. `storage/framework/views` holds
     * generated copies whose failures are the source file's, reported at a line
     * number nobody can act on.
     *
     * @return array<int, string>
     */
    private function phpFiles(): array
    {
        $root = dirname(__DIR__, 2);
        $files = [];

        foreach (['/app', '/resources/views', '/routes', '/config'] as $dir) {
            /** @var \SplFileInfo $file */
            foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . $dir)) as $file) {
                if ($file->isFile() && in_array($file->getExtension(), ['php'], true)) {
                    $files[] = $file->getPathname();
                }
            }
        }

        sort($files);

        return $files;
    }

    /**
     * Every `Name::` in one file, resolved the way PHP would resolve it.
     *
     * @param string $path
     * @return array<string, int> Fully-qualified name => line it appeared on.
     */
    private function staticReferencesIn(string $path): array
    {
        $tokens = token_get_all((string) file_get_contents($path));
        $depths = $this->depths($tokens);

        $namespace = '';
        $imports = [];
        $found = [];

        $count = count($tokens);

        for ($i = 0; $i < $count; $i++) {
            $token = $tokens[$i];

            if (!is_array($token)) {
                continue;
            }

            if ($token[0] === T_NAMESPACE) {
                $namespace = $this->nameAfter($tokens, $i);
                continue;
            }

            // ⚠️ `use` inside a class body is a TRAIT, and it is already
            // resolved against the file's imports — counting it as an import
            // would map a short trait name onto nothing.
            if ($token[0] === T_USE && $depths[$i] === 0) {
                foreach ($this->importsAfter($tokens, $i) as $alias => $fqn) {
                    $imports[$alias] = $fqn;
                }
                continue;
            }

            if ($token[0] !== T_DOUBLE_COLON) {
                continue;
            }

            [$name, $line] = $this->nameBefore($tokens, $i);

            if ($name === null || in_array(strtolower($name), self::NOT_CLASSES, true)) {
                continue;
            }

            $found[$this->qualify($name, $namespace, $imports)] = $line;
        }

        return $found;
    }

    /**
     * Apply PHP's own resolution rules to a written name.
     *
     * @param string                $name
     * @param string                $namespace
     * @param array<string, string> $imports
     * @return string
     */
    private function qualify(string $name, string $namespace, array $imports): string
    {
        if (str_starts_with($name, '\\')) {
            return ltrim($name, '\\');                      // already absolute
        }

        $head = explode('\\', $name)[0];

        if (isset($imports[$head])) {
            $rest = substr($name, strlen($head));

            return $imports[$head] . $rest;                 // imported, possibly a prefix
        }

        // ⚠️ THE CASE THAT BIT. An unqualified, unimported name is resolved
        // against the CURRENT NAMESPACE, not against the global one — which is
        // how `Config::get()` in App\Support became App\Support\Config rather
        // than a missing import anybody would have spotted.
        return $namespace === '' ? $name : $namespace . '\\' . $name;
    }

    /**
     * Brace depth at every token, so a `use` can be placed.
     *
     * ⚠️ DEPTH, NOT "WHAT CAME BEFORE". The first version asked whether the
     * previous token was `{`, which is true of the FIRST trait `use` in a class
     * body and false of every one after it — so a class using two traits had its
     * second one read as a file-level import of a bare name, and nineteen
     * controllers were reported missing a class that was never missing.
     *
     * @param array<int, mixed> $tokens
     * @return array<int, int>
     */
    private function depths(array $tokens): array
    {
        $depths = [];
        $depth = 0;

        foreach ($tokens as $i => $token) {
            if (is_string($token) && $token === '}') {
                $depth--;
            }

            $depths[$i] = $depth;

            if (is_string($token) && $token === '{') {
                $depth++;
                continue;
            }

            // `{$x}` and `${x}` inside a string open a brace a plain `}` closes.
            if (is_array($token) && in_array($token[0], [T_CURLY_OPEN, T_DOLLAR_OPEN_CURLY_BRACES], true)) {
                $depth++;
            }
        }

        return $depths;
    }

    /**
     * @param array<int, mixed> $tokens
     * @param int               $i
     * @return string
     */
    private function nameAfter(array $tokens, int $i): string
    {
        $name = '';

        for ($j = $i + 1; $j < count($tokens); $j++) {
            $token = $tokens[$j];

            if (is_string($token)) {
                break;                                      // ; or {
            }

            if ($token[0] === T_WHITESPACE) {
                continue;
            }

            if (in_array($token[0], [T_STRING, T_NAME_QUALIFIED, T_NAME_FULLY_QUALIFIED, T_NS_SEPARATOR], true)) {
                $name .= $token[1];
                continue;
            }

            break;
        }

        return trim($name, '\\');
    }

    /**
     * @param array<int, mixed> $tokens
     * @param int               $i
     * @return array<string, string> alias => fully-qualified name.
     */
    private function importsAfter(array $tokens, int $i): array
    {
        $buffer = '';

        for ($j = $i + 1; $j < count($tokens); $j++) {
            $token = $tokens[$j];

            if (is_string($token) && $token === ';') {
                break;
            }

            $buffer .= is_string($token) ? $token : $token[1];
        }

        // `use function x;` and `use const X;` are not classes; a group import
        // (`use A\{B, C};`) is rare here and skipped rather than half-parsed.
        $buffer = trim($buffer);
        if (
            str_starts_with($buffer, '(')                 // a closure's `use ($x)`
            || str_starts_with($buffer, 'function ')      // `use function foo;`
            || str_starts_with($buffer, 'const ')
            || str_contains($buffer, '{')                 // a group import, rare here
        ) {
            return [];
        }

        $imports = [];

        foreach (explode(',', $buffer) as $clause) {
            $clause = trim($clause);

            if ($clause === '') {
                continue;
            }

            if (preg_match('/^(.+?)\s+as\s+(\w+)$/i', $clause, $m) === 1) {
                $imports[$m[2]] = trim($m[1], '\\');
                continue;
            }

            $fqn = trim($clause, '\\');
            $parts = explode('\\', $fqn);
            $imports[end($parts)] = $fqn;
        }

        return $imports;
    }

    /**
     * @param array<int, mixed> $tokens
     * @param int               $i
     * @return array{0: string|null, 1: int}
     */
    private function nameBefore(array $tokens, int $i): array
    {
        for ($j = $i - 1; $j >= 0; $j--) {
            $token = $tokens[$j];

            if (is_array($token) && $token[0] === T_WHITESPACE) {
                continue;
            }

            if (
                is_array($token)
                && in_array($token[0], [T_STRING, T_NAME_QUALIFIED, T_NAME_FULLY_QUALIFIED, T_STATIC], true)
            ) {
                return [$token[1], $token[2]];
            }

            // `$var::method()`, `(expr)::CONST` — not a written class name.
            return [null, 0];
        }

        return [null, 0];
    }

    // ------------------------------------------------------------ the guards

    /**
     * ⚠️ THE PREMISE, ASSERTED. A tokeniser that silently found nothing would
     * make every test below pass over a broken tree.
     */
    public function test_the_scan_actually_reads_the_application(): void
    {
        $files = $this->phpFiles();
        $this->assertGreaterThan(400, count($files), 'app/, views, routes and config hold hundreds of files');

        $names = [];
        foreach ($files as $file) {
            $names += $this->staticReferencesIn($file);
        }

        $this->assertGreaterThan(200, count($names), 'the tokeniser found almost no class references');
    }

    /**
     * Every imported name maps to a file the autoloader can find.
     */
    public function test_every_import_resolves(): void
    {
        $missing = [];

        foreach ($this->phpFiles() as $file) {
            $tokens = token_get_all((string) file_get_contents($file));
            $depths = $this->depths($tokens);

            for ($i = 0, $n = count($tokens); $i < $n; $i++) {
                if (!is_array($tokens[$i]) || $tokens[$i][0] !== T_USE || $depths[$i] !== 0) {
                    continue;
                }

                foreach ($this->importsAfter($tokens, $i) as $fqn) {
                    if (!$this->exists($fqn)) {
                        $missing[] = sprintf('%s imports %s', $this->short($file), $fqn);
                    }
                }
            }
        }

        $this->assertSame([], $missing, "Imported names that resolve to nothing:\n" . implode("\n", $missing));
    }

    /**
     * ⚠️ AND THE ONES WITH NO IMPORT TO BE WRONG. This is the test that would
     * have caught `Config::get()` in App\Support\Formatter: an unqualified name
     * resolves against the file's own namespace, so a forgotten import does not
     * read as a missing import — it reads as a class this application ought to
     * have and does not.
     */
    public function test_every_written_class_name_resolves(): void
    {
        $missing = [];

        foreach ($this->phpFiles() as $file) {
            foreach ($this->staticReferencesIn($file) as $fqn => $line) {
                if (!$this->exists($fqn)) {
                    $missing[] = sprintf('%s:%d names %s', $this->short($file), $line, $fqn);
                }
            }
        }

        sort($missing);

        $this->assertSame(
            [],
            $missing,
            "Class names written down that resolve to nothing:\n" . implode("\n", $missing)
        );
    }

    /**
     * @param string $fqn
     * @return bool
     */
    private function exists(string $fqn): bool
    {
        return class_exists($fqn) || interface_exists($fqn) || trait_exists($fqn) || enum_exists($fqn);
    }

    /**
     * @param string $path
     * @return string
     */
    private function short(string $path): string
    {
        return str_replace(dirname(__DIR__, 2) . '/', '', $path);
    }
}
