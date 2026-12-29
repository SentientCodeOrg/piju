<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;

/**
 * The rich editor / Markdown rendering rules live in one file,
 * `resources/css/shared/rich.css`, imported by `app.css`. A rule that draws
 * `.tasks-markdown` or `.tasks-rich*` directly — no surface ancestor in front
 * of it — belongs there, not back in the 26k-line web cascade, or the next
 * such rule only ever draws on the web.
 *
 * ⚠️ "SURFACE ANCESTOR" IS WHAT MAKES AN OVERRIDE LEGITIMATE. `.tasks-postit
 * .tasks-rich-button { ... }` scopes a tweak to one surface (the note post-it)
 * and stays in app.css by design — moving every such override would pull
 * surface layout into a file every client loads. A bare `.tasks-rich-button`
 * or `.tasks-markdown` — nothing before it in the selector — has no surface to
 * scope it to, so it is either already in rich.css or a regression.
 */
class RichStylesLiveInOneFileTest extends TestCase
{
    private const TARGET = '/^(\.tasks-markdown|\.tasks-rich[a-zA-Z0-9_-]*|\[data-rich[a-zA-Z0-9_-]*)/';

    public function test_app_css_has_no_unscoped_rich_selector(): void
    {
        $root = dirname(__DIR__, 2);
        $css = file_get_contents($root . '/resources/css/app.css');
        $this->assertNotFalse($css, 'app.css must be readable');

        $this->assertStringStartsWith(
            "@import './shared/rich.css';",
            ltrim($css),
            'app.css must import shared/rich.css as its first rule, or every rich style vanishes from the web silently.'
        );

        $violations = $this->unscopedRichSelectors($css);

        $this->assertSame(
            [],
            $violations,
            "app.css draws these rich selectors with no surface ancestor; they belong in resources/css/shared/rich.css:\n"
                . implode("\n", $violations)
        );
    }

    /**
     * Proves the guard actually looks: a bare `.tasks-markdown` rule dropped
     * into a scratch stylesheet must be caught.
     */
    public function test_guard_catches_a_bare_rule(): void
    {
        $violations = $this->unscopedRichSelectors('.tasks-markdown { color: red; }');
        $this->assertSame(['.tasks-markdown'], $violations);

        $violations = $this->unscopedRichSelectors('.tasks-rich-button:hover { color: red; }');
        $this->assertSame(['.tasks-rich-button:hover'], $violations);
    }

    /**
     * And it must NOT flag a surface-scoped override, or the real test above
     * would fail on the rules that are supposed to stay.
     */
    public function test_guard_allows_a_surface_scoped_rule(): void
    {
        $this->assertSame(
            [],
            $this->unscopedRichSelectors('.tasks-postit .tasks-rich-button { color: red; }')
        );
    }

    /**
     * The trap this guard exists to close: a combinator after the rich
     * subject is not a surface ancestor, it is the rich subject styling one
     * of its own descendants. `.tasks-markdown a`, `.tasks-markdown table td`
     * and `.tasks-rich-input mark` all belong in shared/rich.css, and the
     * old "any combinator = scoped" rule let every one of them slip.
     */
    public function test_guard_catches_a_descendant_of_the_rich_subject(): void
    {
        $this->assertSame(
            ['.tasks-markdown a'],
            $this->unscopedRichSelectors('.tasks-markdown a { color: red; }')
        );
        $this->assertSame(
            ['.tasks-markdown table td'],
            $this->unscopedRichSelectors('.tasks-markdown table td { color: red; }')
        );
        $this->assertSame(
            ['.tasks-rich-input mark'],
            $this->unscopedRichSelectors('.tasks-rich-input mark { color: red; }')
        );
    }

    /**
     * @return array<int, string>
     */
    private function unscopedRichSelectors(string $css): array
    {
        // Strip comments first so a commented-out example never counts.
        $css = preg_replace('#/\*.*?\*/#s', '', $css) ?? $css;

        $violations = [];

        preg_match_all('/([^{}]+)\{/', $css, $matches);

        foreach ($matches[1] as $prelude) {
            $prelude = trim($prelude);

            // An at-rule's own condition (@media, @supports, @keyframes, ...),
            // not a selector list.
            if ($prelude === '' || $prelude[0] === '@') {
                continue;
            }

            foreach ($this->splitSelectorList($prelude) as $selector) {
                $selector = trim($selector);
                if ($selector === '') {
                    continue;
                }

                $leftmost = $this->stripPseudo($this->leftmostCompound($selector));

                if (preg_match(self::TARGET, $leftmost) === 1) {
                    $violations[] = $selector;
                }
            }
        }

        sort($violations);

        return array_values(array_unique($violations));
    }

    /**
     * Top-level comma split: a comma inside :not(...) / :is(...) is not a
     * list separator.
     *
     * @return array<int, string>
     */
    private function splitSelectorList(string $prelude): array
    {
        $parts = [];
        $depth = 0;
        $current = '';

        foreach (str_split($prelude) as $char) {
            if ($char === '(') {
                $depth++;
            } elseif ($char === ')') {
                $depth--;
            }

            if ($char === ',' && $depth === 0) {
                $parts[] = $current;
                $current = '';
                continue;
            }

            $current .= $char;
        }
        $parts[] = $current;

        return $parts;
    }

    /**
     * The compound before the FIRST top-level combinator (space, >, +, ~) —
     * the selector's own subject-of-the-rule when read right to left is the
     * last compound, but "surface-scoped" only means something when the
     * SUBJECT drawn directly (leftmost, this rule's own selector) is the
     * surface, not the rich element. `.tasks-postit .tasks-rich-button`'s
     * leftmost compound is `.tasks-postit` — scoped. `.tasks-markdown a`'s
     * leftmost compound is `.tasks-markdown` — the rich element itself,
     * reaching into its own descendants, which is exactly what belongs in
     * shared/rich.css.
     */
    private function leftmostCompound(string $selector): string
    {
        $depth = 0;
        $end = strlen($selector);

        foreach (str_split($selector) as $i => $char) {
            if ($char === '(') {
                $depth++;
            } elseif ($char === ')') {
                $depth--;
            } elseif ($depth === 0 && ($char === ' ' || $char === '>' || $char === '+' || $char === '~')) {
                $end = $i;
                break;
            }
        }

        return substr($selector, 0, $end);
    }

    /**
     * Drops a trailing pseudo-class/element chain (`:hover`, `::before`, ...)
     * so `.tasks-rich-button:hover` still reads as the class it decorates.
     */
    private function stripPseudo(string $selector): string
    {
        $result = preg_replace('/:{1,2}[a-zA-Z-]+(\([^)]*\))?/', '', $selector);

        return $result ?? $selector;
    }
}
