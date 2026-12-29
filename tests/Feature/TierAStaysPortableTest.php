<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use Tests\Support\FindsFiles;

/**
 * Nothing under `resources/js/ui/` reaches for the DOM.
 *
 * ⚠️ THIS IS WHAT MAKES "WE COULD MOVE TO REACT-NATIVE-WEB LATER" A FACT RATHER
 * THAN A HOPE. §13 of dev-docs/2026-09-05-pijuapp-react-frontend.md says Tier A
 * components draw with `@piju/ui` primitives and nothing else; a rule that lives
 * only in prose is followed until somebody is in a hurry, and the day of the
 * move is the day it gets checked — against thousands of lines, by whoever drew
 * the short straw.
 *
 * ⚠️ A TEST RATHER THAN AN ESLINT RULE, and that is a choice about this tree.
 * There is no ESLint here and no lint step in the build; every other structural
 * rule in this product is a test — `SchemaGuardTest` for policies,
 * `PurgeMapGuardTest` for columns, `EveryViteEntryExistsTest` for entries. One
 * more of those costs nothing and runs where everything else runs.
 *
 * ⚠️ IT IS A DENYLIST OVER SOURCE TEXT, which is weaker than a type and is the
 * strongest thing available without a compiler pass. What it catches is the
 * short list of things a web developer reaches for by habit and that have no
 * native equivalent at all — which is the failure mode that actually happens.
 * The complementary half is `@piju/ui`'s own `StyleSheet.create`, which throws
 * on a refused style property at import time.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 */
class TierAStaysPortableTest extends TestCase
{
    use FindsFiles;

    /** Where Tier A lives. Its tier is its directory, never a comment. */
    private const TIER_A = '/resources/js/ui';

    /**
     * What a Tier A file may import.
     *
     * `@piju/core` is here and unused today on purpose: Phase 4 is when the web
     * starts reading the shared view-models, and they are as portable as the
     * primitives are.
     *
     * @var array<int, string>
     */
    private const ALLOWED_PACKAGES = ['react', '@piju/ui', '@piju/core'];

    /**
     * Source that says this file is not portable, and what to write instead.
     *
     * @var array<string, string>
     */
    private const REFUSED = [
        'className=' => 'no class names in Tier A — style with objects from useTokens()',
        'dangerouslySetInnerHTML' => 'no HTML in Tier A — @piju/core/prose parses to a tree for this reason',
        'document.' => 'no DOM in Tier A — take a prop or a callback',
        'window.' => 'no DOM in Tier A — take a prop or a callback',
        'localStorage' => 'no web storage in Tier A — the store is @piju/core/store',
        'PijuT' => 'no translator in Tier A — strings arrive already translated, as props',
        'var(--' => 'no CSS custom properties in Tier A — read useTokens()',
        // ⚠️ A DOM *TYPE* IS A DOM DEPENDENCY TOO, AND THE LIST ABOVE MISSED
        // IT UNTIL 2026-09-06: `SettingsRail.tsx` named `HTMLElement` for the
        // handle react-native-web attaches `.clear()` to, which compiles only
        // where `lib.dom` is loaded and says nothing on a phone. Name what
        // the file actually uses instead — `{ clear?: () => void }` — and let
        // the platform's own instance satisfy it.
        'HTMLElement' => 'no DOM types in Tier A — describe the handle by the members you use',
        'HTMLInputElement' => 'no DOM types in Tier A — describe the handle by the members you use',
        'HTMLDivElement' => 'no DOM types in Tier A — describe the handle by the members you use',
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * @return array<int, string>
     */
    private function tierA(): array
    {
        $found = array_merge(
            $this->filesUnder($this->root() . self::TIER_A, '.tsx'),
            $this->filesUnder($this->root() . self::TIER_A, '.ts'),
            $this->filesUnder($this->root() . '/packages/ui/components', '.tsx'),
            $this->filesUnder($this->root() . '/packages/ui/components', '.ts')
        );

        // ⚠️ A COMPONENT'S TESTS ARE NOT THE COMPONENT, AND THEY RUN UNDER
        // jsdom. They render into a document, they import Testing Library, and
        // they say `document.` in every other line — all of which is the point
        // of them and none of which would ever run on a phone. Tier A is what
        // SHIPS to Tier A, which is what `TheBundleKeepsTheTestsOutTest` is
        // separately holding to.
        return array_values(array_filter(
            $found,
            static fn (string $file): bool => !str_contains($file, '/__tests__/')
        ));
    }

    /**
     * ⚠️ THE PREMISE. An empty directory would make every test below pass.
     */
    public function test_there_is_a_tier_a_to_check(): void
    {
        $this->assertNotSame([], $this->tierA(), 'resources/js/ui/ is empty; the checks below would prove nothing');
    }

    public function test_no_tier_a_file_reaches_for_the_dom(): void
    {
        $problems = [];

        foreach ($this->tierA() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            foreach (explode("\n", (string) file_get_contents($file)) as $number => $line) {
                // ⚠️ COMMENTS ARE SKIPPED, AND THEY HAVE TO BE. Every file in
                // this product explains itself, and the explanation for "no DOM
                // here" contains the words it is refusing.
                $trimmed = ltrim($line);

                if ($trimmed === '' || str_starts_with($trimmed, '*') || str_starts_with($trimmed, '//') || str_starts_with($trimmed, '/*')) {
                    continue;
                }

                foreach (self::REFUSED as $needle => $why) {
                    if (str_contains($line, $needle)) {
                        $problems[] = sprintf('%s:%d says %s — %s', $relative, $number + 1, $needle, $why);
                    }
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "Tier A is meant to run under react-native-web unchanged:\n" . implode("\n", $problems)
        );
    }

    public function test_no_tier_a_file_renders_an_html_element(): void
    {
        // The elements a React component actually reaches for. A native
        // renderer has none of them; `View`, `Text` and `Pressable` are the
        // whole vocabulary.
        $html = 'div|span|p|a|button|input|label|ul|ol|li|table|tr|td|th|img|form|section|header|footer|nav|h1|h2|h3|h4|h5|h6|strong|em|i|br|hr|svg';
        $problems = [];

        foreach ($this->tierA() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            // ⚠️ COMMENTS OUT FIRST, FOR THE REASON THE CHECK ABOVE SKIPS THEM.
            // Every file in this product explains itself, and the paragraph
            // explaining why the tick is a `Pressable` rather than a checkbox
            // says the words `<label>` and `<i>` — which is how the first run
            // of this test reported two elements the component does not draw.
            $source = (string) preg_replace(
                ['#/\*.*?\*/#s', '#^\s*//.*$#m'],
                '',
                (string) file_get_contents($file)
            );

            if (preg_match_all('#<(' . $html . ')[\s/>]#', $source, $found) === 0) {
                continue;
            }

            foreach (array_unique($found[1]) as $tag) {
                $problems[] = sprintf('%s draws <%s>', $relative, $tag);
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "Tier A draws with @piju/ui primitives, which are the only ones both renderers have:\n"
            . implode("\n", $problems)
        );
    }

    public function test_no_tier_a_file_imports_outside_the_allowed_set(): void
    {
        $problems = [];

        foreach ($this->tierA() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);
            $source = (string) file_get_contents($file);

            preg_match_all("/(?:^(?:import|export)\s+[^';]*?from\s*|^import\s*|\bimport\()\s*'([^']+)'/m", $source, $imports);

            foreach ($imports[1] as $specifier) {
                // A relative import stays inside Tier A, which the directory
                // scan already covers.
                if (str_starts_with($specifier, '.')) {
                    if (str_contains($specifier, '/web/') || str_ends_with($specifier, '.css')) {
                        $problems[] = sprintf('%s imports %s', $relative, $specifier);
                    }

                    continue;
                }

                $package = str_starts_with($specifier, '@')
                    ? implode('/', array_slice(explode('/', $specifier), 0, 2))
                    : explode('/', $specifier)[0];

                if (!in_array($package, self::ALLOWED_PACKAGES, true)) {
                    $problems[] = sprintf('%s imports %s', $relative, $specifier);
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "Tier A may import react, @piju/ui and @piju/core, and nothing else:\n" . implode("\n", $problems)
        );
    }
}
