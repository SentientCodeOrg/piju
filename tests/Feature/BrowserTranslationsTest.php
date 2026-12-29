<?php

namespace Tests\Feature;

use Illuminate\Foundation\Vite;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

/**
 * The browser gets the reader's own language, and it gets it from `lang/`.
 *
 * ⚠️ THE ASSERTION THAT WOULD PASS OVER THE BUG HAS TO BE AVOIDED HERE, because
 * this product has been living inside that exact bug. "The translation layer is
 * wired" was true — 40 files each declared a `t()` shim, 489 call sites called
 * it — and every one of them returned its **English fallback** to Italian and
 * Spanish readers, because `window.t` was defined nowhere in this application.
 * Nothing errored. So a test may not assert that a string appears; it has to
 * assert that a string appears WHICH EXISTS IN ONE LOCALE AND NOT THE OTHER.
 *
 * ⚠️ IT RUNS THE GENERATOR ITSELF rather than trusting a build. The output of
 * `php artisan lang:js` is gitignored, so a clone that has never run npm has no
 * locale modules at all — and a test that skipped in that case would be absent
 * exactly where it is most needed. Running it here also means the generator is
 * under test rather than merely relied upon.
 */
class BrowserTranslationsTest extends TestCase
{
    /** What a browser-facing source file is written in. See {@see jsFiles()}. */
    private const SOURCE_SUFFIXES = ['.js', '.ts', '.tsx'];

    protected function setUp(): void
    {
        parent::setUp();

        Artisan::call('lang:js');
    }

    /**
     * @return array<string, string>
     */
    private function jsGroup(string $locale): array
    {
        /** @var array<string, mixed> $tasks */
        $tasks = require base_path('lang/' . $locale . '/app.php');

        return $tasks['js'];
    }

    /**
     * ⚠️ THE GENERATOR ALSO `export default`s THE MAP, beside the `load()`
     * side effect the eight desktop files still import for. The desktop's
     * literal-path loader (`{en: () => import('…/en.js'), …}`) needs a value
     * back from the import, which the side-effect-only module never gave it.
     */
    public function test_the_generated_module_exports_the_map_as_default(): void
    {
        $path = resource_path('js/lang/en.js');
        $source = file_get_contents($path);

        $this->assertNotFalse($source);
        $this->assertStringContainsString("\nexport default strings;\n", $source);
        $this->assertMatchesRegularExpression('/^const strings = (\{.*\});\s*$/ms', $source);

        preg_match('/^const strings = (\{.*\});\s*$/ms', $source, $match);
        $exported = json_decode($match[1], true);

        $this->assertIsArray($exported);
        $expected = array_map('strval', $this->jsGroup('en'));
        ksort($expected);
        ksort($exported);
        $this->assertSame($expected, $exported);
    }

    /**
     * ⚠️ THE PREMISE. Everything below compares Italian against English, which
     * proves nothing if the two are the same file.
     */
    public function test_italian_and_english_are_actually_different(): void
    {
        $en = $this->jsGroup('en');
        $it = $this->jsGroup('it');

        $this->assertGreaterThan(400, count($en), 'the js group is far smaller than expected');

        // ⚠️ THE SET, NOT THE SEQUENCE. The three files declare the same 600
        // keys in different orders, which is nobody's bug: the generator ksorts
        // its output, so declaration order reaches neither the browser nor any
        // reader. Comparing array_keys() directly fails on that and says
        // "different keys", which is not true and would send somebody hunting.
        $missing = array_diff(array_keys($en), array_keys($it));
        $extra = array_diff(array_keys($it), array_keys($en));

        $this->assertSame([], array_values($missing), 'English has keys Italian does not');
        $this->assertSame([], array_values($extra), 'Italian has keys English does not');

        $identical = count(array_intersect_assoc($en, $it));

        $this->assertLessThan(
            (int) (count($en) * 0.1),
            $identical,
            'most Italian strings are byte-identical to English; the comparison below would be vacuous'
        );
    }

    public function test_the_generated_module_carries_the_locale_it_names(): void
    {
        $en = $this->jsGroup('en');
        $it = $this->jsGroup('it');

        // A key whose Italian differs from its English, chosen from the data
        // rather than hard-coded, so this keeps working as the strings change.
        $key = null;
        foreach ($it as $candidate => $italian) {
            if (isset($en[$candidate]) && $en[$candidate] !== $italian && mb_strlen($italian) > 8) {
                $key = $candidate;
                break;
            }
        }

        $this->assertNotNull($key, 'no key differs between English and Italian; nothing here can discriminate');

        $module = (string) file_get_contents(resource_path('js/lang/it.js'));

        $this->assertStringContainsString(
            $it[$key],
            $module,
            sprintf('the Italian module does not carry the Italian for "%s"', $key)
        );
        $this->assertStringNotContainsString(
            $en[$key],
            $module,
            sprintf('the Italian module carries the ENGLISH for "%s" -- the fallback bug, in a new place', $key)
        );
    }

    public function test_the_page_asks_for_the_readers_locale_and_not_a_fixed_one(): void
    {
        $vite = $this->app->make(Vite::class);
        $resolved = [];

        foreach (\App\Support\Locales::shipped() as $locale) {
            $this->app->setLocale($locale);
            $resolved[$locale] = $vite->asset('resources/js/lang/' . $this->app->getLocale() . '.js');
        }

        $this->assertCount(count(\App\Support\Locales::shipped()), array_unique($resolved), 'every locale resolved to the same asset');
        $this->assertStringContainsString('/it', $resolved['it'], 'the Italian reader is not served the Italian module');
    }

    /**
     * ⚠️ THE ROOT VIEW MUST COMPUTE THE LOCALE, not name one. A hard-coded
     * `@vite('resources/js/lang/en.js')` would satisfy every other test on this
     * page — the module would exist, carry English, and load correctly — while
     * serving English to everybody, which is the state this change ends.
     *
     * ⚠️ `inertia.blade.php`, NOT `layouts/admin.blade.php`. The layout chain is
     * deleted; this is the one standalone document every Inertia page renders
     * through now, and it carries the same computed `@vite` call the chain did.
     */
    public function test_the_layout_names_the_locale_by_computing_it(): void
    {
        $layout = (string) file_get_contents(resource_path('views/inertia.blade.php'));

        $this->assertStringContainsString(
            "@vite('resources/js/lang/' . app()->getLocale() . '.js')",
            $layout,
            'the root view does not load the strings for the reader\'s own locale'
        );

        foreach (\App\Support\Locales::shipped() as $locale) {
            $this->assertStringNotContainsString(
                "resources/js/lang/{$locale}.js'",
                $layout,
                'the layout names one locale outright, which serves that locale to everybody'
            );
        }
    }

    /**
     * Every key the browser asks for is a key every locale answers.
     *
     * ⚠️ READ FROM THE ARRAY, NEVER THROUGH `trans()`. A missing key comes back
     * as the key itself, which is truthy, so a `trans()`-based check passes on
     * exactly the keys it is meant to catch.
     */
    public function test_every_key_the_browser_asks_for_exists_in_every_locale(): void
    {
        $keys = $this->keysTheBrowserUses();

        $this->assertGreaterThan(300, count($keys), 'the scan found almost no call sites; it is reading the wrong thing');

        $missing = [];

        foreach (\App\Support\Locales::shipped() as $locale) {
            $group = $this->jsGroup($locale);

            foreach ($keys as $key) {
                if (!array_key_exists($key, $group)) {
                    $missing[] = $locale . ': ' . $key;
                }
            }
        }

        sort($missing);

        $this->assertSame([], $missing, "Keys the browser asks for that a locale cannot answer:\n" . implode("\n", $missing));
    }

    public function test_every_desktop_menu_label_exists_in_every_locale(): void
    {
        $source = (string) file_get_contents(base_path('apps/desktop/src/platform/menuLabels.ts'));
        preg_match_all("/t\\('([^']+)'/", $source, $matches);

        $this->assertNotEmpty($matches[1], 'No desktop menu translation keys found');

        foreach (\App\Support\Locales::shipped() as $locale) {
            $group = $this->jsGroup($locale);

            foreach ($matches[1] as $key) {
                $this->assertArrayHasKey($key, $group, "$locale desktop menu label is missing: $key");
            }
        }
    }

    /**
     * Every literal key passed to `t()` anywhere under resources/js.
     *
     * ⚠️ FOUR STEMS ARE NOT KEYS. `t('priority_' + level)` puts `priority_` in
     * the source and asks for `priority_high` at runtime, so the stems are
     * dropped here and their families are covered by the test below — which is
     * the reason the generator ships the WHOLE group rather than only the keys
     * this scan can see.
     *
     * ⚠️ IT READS COMMENTS TOO, AND CANNOT TELL THEM FROM CODE. A comment
     * explaining why a key is NOT fetched this way puts the call shape in the
     * source, and this scan then demands a key nothing asks for. Twice on
     * 2026-09-11, in `TimelineHost.tsx`. Stripping comments here would mean
     * parsing TypeScript with a regex — `//` inside a string literal is a URL,
     * not a comment — so the house answer is the one
     * {@see \Tests\Feature\TierAStaysPortableTest} already takes with
     * `var(--` : do not write the pattern in prose. Say what the call WOULD
     * do, not how it is spelled.
     *
     * @return array<int, string>
     */
    private function keysTheBrowserUses(): array
    {
        $keys = [];

        foreach ($this->jsFiles() as $file) {
            $source = (string) file_get_contents($file);

            if (preg_match_all("/(?<![.\\w\\$])t\\(\\s*'([^']+)'/", $source, $matches) === 0) {
                continue;
            }

            foreach ($matches[1] as $key) {
                if (!str_ends_with($key, '_')) {
                    $keys[$key] = true;
                }
            }
        }

        $keys = array_keys($keys);
        sort($keys);

        return $keys;
    }

    /**
     * ⚠️ THE DYNAMIC FAMILIES, which no scan of the source can enumerate.
     */
    public function test_the_dynamically_built_keys_are_answered_too(): void
    {
        $families = [
            'approval_' => ['approved', 'rejected', 'changes_requested'],
            'priority_' => ['urgent', 'high', 'medium', 'low'],
            'type_' => ['task', 'milestone', 'approval'],
            'day_close_verb_' => ['done', 'tomorrow', 'letgo'],
        ];

        $missing = [];

        foreach (\App\Support\Locales::shipped() as $locale) {
            $group = $this->jsGroup($locale);

            foreach ($families as $stem => $tails) {
                foreach ($tails as $tail) {
                    if (!array_key_exists($stem . $tail, $group)) {
                        $missing[] = $locale . ': ' . $stem . $tail;
                    }
                }
            }
        }

        $this->assertSame([], $missing, "Dynamically built keys no locale answers:\n" . implode("\n", $missing));
    }

    /**
     * ⚠️ `.ts` AND `.tsx` TOO, AND LEAVING THEM OUT WAS THE WHOLE HOLE. This
     * walk used to keep only `.js`, which in practice is `resources/js/app/` —
     * the vanilla scripts. Every React call site lives in `resources/js/web/`
     * or `resources/js/ui/` and is written in TypeScript, so **not one of them
     * was ever scanned**: a key a React screen asks for that no locale answers
     * renders as its own literal key, and nothing in the suite failed. The two
     * sibling guards (`TasksTranslationsTest::test_every_key_the_javascript
     * _asks_for_is_in_the_js_block` and `TranslationUsageTest::testEveryKeyThe
     * BrowserAsksForIsInTheJsGroup`) glob `resources/js/app/*.js` outright and
     * are blind for the same reason.
     *
     * Found while checking a single key added for the agenda's preview panel:
     * the key was fine, and this guard could not have said so.
     *
     * @return array<int, string>
     */
    private function jsFiles(): array
    {
        $found = [];
        $root = resource_path('js');

        /** @var \SplFileInfo $file */
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root)) as $file) {
            if (!$file->isFile()) {
                continue;
            }

            // ⚠️ `__tests__` IS NOT THE BROWSER, AND ITS `t(` IS NOT THIS `t(`.
            // The house answer {@see \Tests\Feature\EveryFormPostsSomewhereRealTest}
            // already takes for the same reason: a vitest fixture builds
            // synthetic material to exercise a module in isolation, and none
            // of it is shipped, so none of it is this scan's subject.
            //
            // The collision is real and will recur as Phase 8 moves suites in
            // from `tests/js/`. `resources/js/web/rich/__tests__/text.test.ts`
            // — the port of `tests/js/tasks-rich-text.test.mjs`, 2026-09-16 —
            // names its two DOM builders `e()` and `t()`, so `t('Ship the ')`
            // makes a TEXT NODE. Read as call sites those are 69 keys no
            // locale can answer, in three locales. The old file said exactly
            // the same thing and this guard never saw it, because `tests/js`
            // is outside `resources/js`: what changed was the file's address,
            // not its content.
            if (str_contains($file->getPathname(), DIRECTORY_SEPARATOR . '__tests__' . DIRECTORY_SEPARATOR)) {
                continue;
            }

            foreach (self::SOURCE_SUFFIXES as $suffix) {
                if (str_ends_with($file->getFilename(), $suffix)) {
                    $found[] = $file->getPathname();
                    break;
                }
            }
        }

        return $found;
    }
}
