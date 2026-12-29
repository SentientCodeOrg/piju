<?php

namespace Tests\Feature;

use App\Services\Ordering\TextFold;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use Tests\UnitTestCase;

/**
 * Structural guard: one fold in the product, not two.
 *
 * ⚠️ PHP'S `mb_strtolower()` AND POSTGRESQL'S `lower()` ARE TWO CASE TABLES.
 * {@see TextFold} names the 29 codepoints and the Final_Sigma rule they
 * disagree about; the one that costs money is U+0130 `İ`, the dotted capital I
 * of Turkish and Azerbaijani, which `mb_strtolower()` folds to `i` + U+0307 and
 * `lower()` folds to a plain `i`. Laravel's `email` rule accepts such an
 * address, so registration really does store one.
 *
 * ⚠️ AND A NEEDLE FOLDED ONE WAY, COMPARED AGAINST A COLUMN FOLDED THE OTHER,
 * MISSES A ROW THAT EXISTS. Not an error — a miss. Eight of them were found at
 * once: the already-a-member guard on invitations minted a link for somebody
 * already in; the old `WorkspaceRoster` direct-add lookup told an admin nobody went by the
 * address of a colleague sitting next to them; the address-is-free guards let a
 * second account settle at one mailbox and social sign-in made it; and the
 * duplicate-name guards on labels, fields and note shelves let a clash through.
 * Every one went green, because every fixture in the tree was ASCII.
 *
 * ⚠️ SO THE SWEEP THAT PROVES THE TWO FOLDS AGREE IS NOT ENOUGH ON ITS OWN.
 * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}
 * proves {@see TextFold} is RIGHT; it cannot prove anybody USES it. `TextFold`
 * had existed for a day, with one caller, while eight other sites went on
 * folding by hand. This is the half that fails the build for the ninth.
 *
 * @package Tests\Feature
 */
class TheTwoFoldsAreOneFoldTest extends UnitTestCase
{
    /**
     * A raw SQL `lower(` anywhere but {@see TextFold::sql()} itself.
     *
     * ⚠️ THE RULE IS THE SPELLING, NOT THE PAIRING, and deliberately so. A
     * guard that only complained when `lower(` and `mb_strtolower()` appeared
     * on ONE line would be satisfied by moving the fold to the line above, and
     * says nothing at all about the shape that actually bit — a fold applied by
     * a CALLER, one file away, which no per-line rule can see. So every raw
     * fold in the product is written by one function, and the pair is then a
     * single grep rather than a judgement.
     */
    public function test_no_raw_sql_lower_is_written_outside_text_fold(): void
    {
        $offenders = [];

        foreach ($this->sourceFiles() as $path) {
            if (str_ends_with($path, 'app/Services/Ordering/TextFold.php')) {
                continue;
            }

            foreach ($this->codeLines($path) as $number => $line) {
                // ⚠️ THE LOOKBEHIND EARNS ITS KEEP THREE TIMES OVER.
                // `addFollower(` really does end in "lower("; `Str::lower()`
                // and `mb_strtolower()` are PHP folds, not SQL ones, and
                // `Str::lower()` is right where it appears — a rate-limit key
                // is not compared against a column.
                if (preg_match('/(?<![\w:>\\\\])lower\s*\(/i', $line) !== 1) {
                    continue;
                }

                $offenders[] = $this->relative($path) . ':' . $number . ': ' . trim($line);
            }
        }

        $this->assertSame(
            [],
            $offenders,
            "Raw SQL lower() outside TextFold. Write it as TextFold::sql('column') and fold the PHP "
            . 'half with TextFold::fold(), so the two halves of the comparison are one function. '
            . "PostgreSQL's lower() and PHP's mb_strtolower() disagree about U+0130 and 29 other "
            . "codepoints, and a comparison split between them misses rows instead of erroring:\n"
            . implode("\n", $offenders)
        );
    }

    /**
     * And the other direction, which is how a guard stops being one.
     *
     * ⚠️ A FOLD IS ONLY HALF A COMPARISON. `TextFold::sql()` on the SQL side
     * with an `mb_strtolower()` binding on the PHP side is the original defect
     * wearing the new spelling, and the test above cannot see it — that one
     * polices how the SQL is SPELLED, and this spelling is now correct.
     *
     * ⚠️ AND IT ASKS ABOUT THE CALL, NOT THE FILE. A file may hold both names
     * perfectly legitimately: {@see \App\Services\TaskFieldService} folds a
     * checkbox value with `mb_strtolower()` to test it against `['1', 'true',
     * 'yes', 'on']`, which is ASCII on both sides and no business of this
     * rule. What is never right is `mb_strtolower()` inside the argument list
     * of a raw query — that is a needle folded by one case table on its way to
     * a column folded by the other.
     */
    public function test_no_raw_query_binds_an_mb_strtolower_needle(): void
    {
        $offenders = [];

        foreach ($this->sourceFiles() as $path) {
            $lines = $this->codeLines($path);
            $code = implode("\n", $lines);

            foreach ($this->rawQueryArguments($code) as $offset => $arguments) {
                if (!str_contains($arguments, 'mb_strtolower')) {
                    continue;
                }

                $offenders[] = $this->relative($path) . ':' . (substr_count($code, "\n", 0, $offset) + 1);
            }
        }

        $this->assertSame(
            [],
            $offenders,
            'Raw quer(ies) binding an mb_strtolower() needle. Fold the needle with TextFold::fold() '
            . 'instead: mb_strtolower() and PostgreSQL lower() disagree about U+0130 and 29 other '
            . 'codepoints, so such a comparison misses rows that exist rather than erroring: '
            . implode(', ', $offenders)
        );
    }

    /**
     * The argument text of every raw-query call in a source file, keyed by the
     * byte offset the call starts at.
     *
     * ⚠️ BALANCED, NOT A FIXED WINDOW. `whereRaw(TextFold::sql('name') . ' = ?',
     * [TextFold::fold($name)])` is two nested calls and a array literal, and a
     * regular expression that stopped at the first `)` would read none of it.
     *
     * @param string $code Source with comments already blanked.
     * @return array<int, string>
     */
    private function rawQueryArguments(string $code): array
    {
        $found = [];
        $pattern = '/\b(?:where|orWhere|order|orderBy|select|having|join|group|groupBy)Raw\s*\(|\bDB::raw\s*\(/i';

        if (preg_match_all($pattern, $code, $matches, PREG_OFFSET_CAPTURE) === 0) {
            return $found;
        }

        foreach ($matches[0] as [$text, $start]) {
            $at = $start + strlen($text);
            $depth = 1;
            $length = strlen($code);

            for ($i = $at; $i < $length && $depth > 0; $i++) {
                if ($code[$i] === '(') {
                    $depth++;
                } elseif ($code[$i] === ')') {
                    $depth--;
                }
            }

            $found[$start] = substr($code, $at, $i - $at - 1);
        }

        return $found;
    }

    /**
     * The two arms this guard is built on, asserted rather than assumed.
     *
     * ⚠️ IF `TextFold::sql()` EVER STOPPED EMITTING `lower(`, the first test
     * above would pass by finding nothing anywhere — a green guard over a
     * product that folds every which way. And the U+0130 line is what the whole
     * rule is FOR, stated once in a place a reader meets before the greps.
     */
    public function test_the_guard_is_guarding_something(): void
    {
        $this->assertSame("lower(email)", TextFold::sql('email'));

        $this->assertSame('inci@example.test', TextFold::fold('İnci@example.test'));
        $this->assertNotSame(mb_strtolower('İnci@example.test'), TextFold::fold('İnci@example.test'));
    }

    /**
     * Every PHP file under `app/`.
     *
     * @return array<int, string>
     */
    private function sourceFiles(): array
    {
        $paths = [];
        $root = dirname(__DIR__, 2) . '/app';

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root)) as $file) {
            if ($file->isFile() && $file->getExtension() === 'php') {
                $paths[] = $file->getPathname();
            }
        }

        sort($paths);

        return $paths;
    }

    /**
     * A file's lines with every comment blanked, keyed by 1-based line number.
     *
     * ⚠️ THE TOKENISER, NOT A REGULAR EXPRESSION. Half the explanation of this
     * defect in the product is written in prose that quotes `lower()` and
     * `mb_strtolower()` by name — including the comment you are reading — and a
     * guard that read those as code would fail on its own documentation.
     * Blanking rather than dropping keeps the line numbers true.
     *
     * @param string $path
     * @return array<int, string>
     */
    private function codeLines(string $path): array
    {
        $code = '';

        foreach (token_get_all((string) file_get_contents($path)) as $token) {
            if (!is_array($token)) {
                $code .= $token;

                continue;
            }

            $code .= in_array($token[0], [T_COMMENT, T_DOC_COMMENT], true)
                ? str_repeat("\n", substr_count($token[1], "\n"))
                : $token[1];
        }

        $lines = [];

        foreach (explode("\n", $code) as $at => $line) {
            $lines[$at + 1] = $line;
        }

        return $lines;
    }

    private function relative(string $path): string
    {
        return ltrim(str_replace(dirname(__DIR__, 2), '', $path), '/');
    }
}
