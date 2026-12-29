<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;

/**
 * My tasks' shared rules — the view switch, the toolbar and its pickers, the
 * search box, the list's caps and drag marks, the row cursor, the calendar,
 * agenda and timeline twins — live in one file, `resources/css/shared/mine.css`,
 * which `app.css` and the desktop window's `apps/desktop/src/styles.css` both
 * import. The desktop used to carry a byte copy of each; a copy drifts the first
 * time one side is edited, so the desktop may add rules of its own but never
 * repeat a selector of the partial.
 *
 * ⚠️ A DESKTOP-ONLY OVERRIDE IS WRITTEN UNDER A SELECTOR OF ITS OWN. Anything
 * the partial states is the web's too; the desktop's differences sit in its
 * own labelled block, where this guard can tell them from a re-copy.
 */
class MineStylesLiveInOneFileTest extends TestCase
{
    private const PARTIAL = 'resources/css/shared/mine.css';

    private const DESKTOP = 'apps/desktop/src/styles.css';

    public function test_both_sheets_import_the_partial(): void
    {
        $this->assertMatchesRegularExpression(
            "#^@import '\\./shared/mine\\.css';$#m",
            $this->read('resources/css/app.css'),
            'app.css must import shared/mine.css, or every My tasks rule vanishes from the web.'
        );
        $this->assertMatchesRegularExpression(
            "#^@import '\\.\\./\\.\\./\\.\\./resources/css/shared/mine\\.css';$#m",
            $this->read(self::DESKTOP),
            'styles.css must import shared/mine.css, or every My tasks rule vanishes from the desktop.'
        );
    }

    public function test_the_desktop_repeats_none_of_the_partials_selectors(): void
    {
        $repeated = $this->repeated($this->read(self::PARTIAL), $this->read(self::DESKTOP));

        $this->assertSame(
            [],
            $repeated,
            "styles.css repeats these selectors of shared/mine.css; the rule belongs in the partial, or the override under a selector of its own:\n"
                . implode("\n", $repeated)
        );
    }

    /**
     * Proves the guard looks: a rule copied back into the desktop sheet —
     * reformatted, inside a list, inside a query — is caught.
     */
    public function test_guard_catches_a_re_copy(): void
    {
        $partial = ".tasks-toolbar { gap: 1rem; }\n@media (max-width: 640px) { .tasks-picker-btn:hover { color: red; } }";

        $this->assertSame([], $this->repeated($partial, '.desktop-work { padding: 0; }'));
        $this->assertSame(['.tasks-toolbar'], $this->repeated($partial, ".desktop-work,\n.tasks-toolbar{gap:0}"));
        $this->assertSame(['.tasks-picker-btn:hover'], $this->repeated($partial, '@media (min-width: 1px) { .tasks-picker-btn:hover { color: blue; } }'));
        // Respaced combinators, the other quote, or straight after an @import.
        $this->assertSame(['.tasks-toolbar>[data-x="y"]'], $this->repeated('.tasks-toolbar > [data-x="y"] { gap: 0; }', "@import 'a.css';\n.tasks-toolbar>[data-x='y'] { gap: 1rem; }"));
        // A commented-out example is not a rule.
        $this->assertSame([], $this->repeated($partial, '/* .tasks-toolbar { gap: 0; } */'));
    }

    /**
     * @return array<int, string>
     */
    private function repeated(string $partial, string $sheet): array
    {
        $repeated = array_values(array_intersect($this->selectors($sheet), $this->selectors($partial)));
        sort($repeated);

        return array_values(array_unique($repeated));
    }

    /**
     * Every selector of every rule, one per list member, whitespace collapsed.
     *
     * @return array<int, string>
     */
    private function selectors(string $css): array
    {
        $css = preg_replace('#/\*.*?\*/#s', '', $css) ?? $css;
        preg_match_all('/([^{}]+)\{/', $css, $matches);

        $selectors = [];
        foreach ($matches[1] as $prelude) {
            // A rule right after an `@import …;` shares its prelude; keep the rule's half.
            $prelude = trim((string) strrchr(';' . $prelude, ';'), "; \t\n\r");
            if ($prelude === '' || $prelude[0] === '@') {
                continue;
            }

            $depth = 0;
            $current = '';
            foreach (str_split($prelude) as $char) {
                $depth += $char === '(' ? 1 : ($char === ')' ? -1 : 0);
                if ($char === ',' && $depth === 0) {
                    $selectors[] = $current;
                    $current = '';

                    continue;
                }
                $current .= $char;
            }
            $selectors[] = $current;
        }

        return array_values(array_filter(array_map(
            // Spacing around a combinator and the quote style do not make a new selector.
            fn (string $selector): string => str_replace("'", '"', trim(preg_replace(['/\s+/', '/\s*([>+~])\s*/'], [' ', '$1'], $selector) ?? $selector)),
            $selectors
        )));
    }

    private function read(string $path): string
    {
        $css = file_get_contents(dirname(__DIR__, 2) . '/' . $path);
        $this->assertNotFalse($css, "{$path} must be readable");

        return $css;
    }
}
