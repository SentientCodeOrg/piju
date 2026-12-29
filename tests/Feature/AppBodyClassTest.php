<?php

namespace Tests\Feature;

use App\Services\AppearancePreference;
use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * A class on the BODY is never also the class of something drawn inside it.
 *
 * ⚠️ THE ONE THAT SHIPPED. `module-bar` (the body: "this page wears the bar")
 * and `module-app-bar` (the `<header>` that IS the bar) were two names, and the
 * module -> app rename collapsed both onto `app-bar` — `module-app-` folds to
 * `app-`, `module-` to `app-`, and the two rules met in the middle. Nothing
 * conflicted, nothing warned, and every rule written for the bar element began
 * matching the body as well: `display: flex`, `height: 52px`,
 * `justify-content: space-between`, a border and a background. Measured on Home
 * at a 1280px window, `.app-shell` became a flex ITEM and shrank to 703px, so
 * the bar and every page under it stopped filling the window — the whole
 * product about 550px narrower than the display, on every page. `.app-bar *`
 * and `.app-bar a` reached the entire document with it.
 *
 * ⚠️ AND IT IS INVISIBLE TO EVERY OTHER TEST WE HAVE. The markup is unchanged,
 * every route answers 200, every string is where it was, and the stylesheet is
 * valid CSS that does exactly what it says. Only a browser laying the two out
 * together can see it — which is what this test replaces, cheaply.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files and a constant.
 */
class AppBodyClassTest extends TestCase
{
    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * Every class this product can put on `<body>`.
     *
     * Four sources, because there are four: the app layout's own literals, the
     * `bodyClass` a controller passes in view data, the appearance answers —
     * whose map is a constant rather than a string in a Blade file — and the
     * ones the browser adds while the page is open.
     *
     * @return array<int, string>
     */
    private function bodyClasses(): array
    {
        $classes = array_values(AppearancePreference::CLASSES);

        // ⚠️ `inertia.blade.php`, NOT `app/layouts/admin.blade.php`. The layout
        // chain is gone; this is the only view left composing `$bodyClass`, and
        // its own docblock (:125-133) says it restates
        // `app/layouts/admin.blade.php:101-105`'s expression with the three
        // `@extends` arguments substituted for the props/vars an Inertia
        // response actually carries.
        $layout = (string) file_get_contents(
            $this->root() . '/resources/views/inertia.blade.php'
        );

        // The `$bodyClass = trim(…);` statement, then every string literal in
        // it. The empty ones are the `?? ''` and `: ''` arms and drop out.
        //
        // ⚠️ BRACKETED SUBSCRIPTS ARE STRIPPED FIRST, WHICH THE OLD EXPRESSION
        // NEVER NEEDED. The old capture started AFTER `'bodyClass' => `, so the
        // only quotes inside it were class names. The new statement's OWN left
        // side reads `$inertiaProps['bodyClass']` — an array-key string, not a
        // class — and multi-line capture (`/s`) means that quote pair is now
        // inside the captured text. A lookbehind on the opening quote alone
        // does not work: it excludes `[` from starting a match, but the engine
        // then starts the NEXT match at `'bodyClass'`'s own closing quote,
        // which re-pairs every quote after it with the wrong partner. Removing
        // `[...]` outright, before the literal scan runs, drops the one
        // offending string and leaves every other quote correctly paired.
        if (preg_match('/\$bodyClass\s*=\s*(.+?)\n\s*\);/s', $layout, $expression) === 1) {
            $withoutSubscripts = (string) preg_replace('/\[[^\]]*\]/', '', $expression[1]);
            preg_match_all("/'([^']*)'/", $withoutSubscripts, $literals);

            foreach ($literals[1] as $literal) {
                foreach (preg_split('/\s+/', trim($literal), -1, PREG_SPLIT_NO_EMPTY) ?: [] as $class) {
                    $classes[] = $class;
                }
            }
        }

        foreach ($this->filesUnder($this->root() . '/app', '.php') as $file) {
            preg_match_all(
                "/'bodyClass'\s*=>\s*'([^']+)'/",
                (string) file_get_contents($file),
                $passed
            );

            foreach ($passed[1] as $literal) {
                foreach (preg_split('/\s+/', trim($literal), -1, PREG_SPLIT_NO_EMPTY) ?: [] as $class) {
                    $classes[] = $class;
                }
            }
        }

        return array_values(array_unique(array_merge($classes, $this->scriptedBodyClasses())));
    }

    /**
     * The classes a browser module puts on `<body>` after the page has loaded.
     *
     * ⚠️ THE FAILURE THIS TEST EXISTS FOR DOES NOT CARE WHO WROTE THE CLASS.
     * `app-bar` collided because Blade wrote it; `is-tasks-offline` would
     * collide in exactly the same way, and the only difference is that nothing
     * on the server would ever mention it — so scanning views alone leaves half
     * the surface unwatched, and the half that is harder to notice, because the
     * page only breaks while somebody is offline or mid-drag.
     *
     * Two spellings, because both are used: the literal (`classList.add(
     * 'tasks-dragging')`) and a module-level constant (`var BODY_CLASS =
     * 'is-tasks-offline'`, then `classList.toggle(BODY_CLASS, offline)`), which
     * is resolved against the same file. A class assembled at runtime —
     * `resources/js/web/settings/answers.ts`'s `dressShellClasses()` toggles
     * whatever `name` a write's `shell` answer holds, which is the appearance
     * map above — cannot be read statically and is covered by that map instead.
     *
     * @return array<int, string>
     */
    private function scriptedBodyClasses(): array
    {
        $found = [];

        // ⚠️ `.js`, `.ts` AND `.tsx` — the shell moved to TypeScript
        // (`resources/js/web/chrome/Shell.tsx`, `resources/js/web/settings/
        // answers.ts`) and a body class named there is exactly the failure
        // this test exists for: nothing about the collision `app-bar` caused
        // cares which extension the offending file has.
        foreach (['.js', '.ts', '.tsx'] as $suffix) {
            foreach ($this->filesUnder($this->root() . '/resources/js', $suffix) as $file) {
                $source = (string) file_get_contents($file);

                // `var` is the `.js` spelling; TypeScript's own is `const` —
                // `answers.ts` and `Shell.tsx` write neither `var` nor a
                // module-level literal, but a class assembled the way
                // MoreSheet.tsx's `ANIMATION_CLASS` is would be missed by
                // `var` alone once such a file names one.
                preg_match_all("/^\s*(?:export\s+)?(?:var|const)\s+([A-Z][A-Z0-9_]*)\s*=\s*'([^']+)'/m", $source, $constants);
                $named = array_combine($constants[1], $constants[2]) ?: [];

                preg_match_all(
                    "/(?:body[A-Za-z]*|(?:document|doc)\.body\??)\.classList\.(?:add|toggle|remove)\(\s*(?:'([^']+)'|([A-Za-z_$][A-Za-z0-9_$]*))/",
                    $source,
                    $calls
                );

                foreach ($calls[1] as $index => $literal) {
                    $class = $literal !== '' ? $literal : ($named[$calls[2][$index]] ?? '');

                    if (preg_match('/^[a-z][a-z0-9_-]*$/', $class) === 1) {
                        $found[] = $class;
                    }
                }
            }
        }

        return array_values(array_unique($found));
    }

    /**
     * Every class a Blade file writes into a literal `class="…"`.
     *
     * A token carrying `{{`, `@` or `$` is a Blade expression rather than a
     * name and is skipped — those are the ones only a render can resolve.
     *
     * @return array<string, array<int, string>> class => the files naming it.
     */
    private function markupClasses(): array
    {
        $found = [];

        foreach ($this->filesUnder($this->root() . '/resources/views', '.blade.php') as $file) {
            preg_match_all('/class="([^"]*)"/', (string) file_get_contents($file), $attributes);

            foreach ($attributes[1] as $attribute) {
                foreach (preg_split('/\s+/', $attribute, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $class) {
                    if (preg_match('/^[a-z][a-z0-9_-]*$/', $class) !== 1) {
                        continue;
                    }

                    $found[$class][] = str_replace($this->root() . '/', '', $file);
                }
            }
        }

        return $found;
    }

    /**
     * @return array<int, string>
     */
    private function filesUnder(string $root, string $suffix): array
    {
        $files = [];

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root)) as $file) {
            if ($file->isFile() && str_ends_with($file->getFilename(), $suffix)) {
                $files[] = $file->getPathname();
            }
        }

        sort($files);

        return $files;
    }

    /**
     * ⚠️ THE PREMISE. A scan that quietly found nothing would pass the test
     * below over a layout that had lost its body classes altogether.
     */
    public function test_the_scan_finds_the_body_classes_and_the_markup(): void
    {
        $body = $this->bodyClasses();

        // One from each of the four sources: the layout's literals, a
        // controller's `bodyClass`, AppearancePreference::CLASSES, and the two
        // spellings a browser module writes — `tasks-dragging` as a literal,
        // `is-tasks-offline` through offline-view.js's own `BODY_CLASS`.
        foreach ([
            'app-chrome', 'app', 'tasks-section', 'tasks-page', 'tasks-compact',
            'tasks-dragging', 'is-tasks-offline',
        ] as $class) {
            $this->assertContains($class, $body, $class . ' goes on the body and the scan missed it');
        }

        $markup = $this->markupClasses();

        // The bar element, which is what the body class collided with.
        $this->assertArrayHasKey('app-bar', $markup);
    }

    public function test_no_body_class_is_also_the_class_of_an_element(): void
    {
        $markup = $this->markupClasses();

        foreach ($this->bodyClasses() as $class) {
            $this->assertArrayNotHasKey(
                $class,
                $markup,
                sprintf(
                    '`%s` is on the body AND on an element in %s — so every rule written for '
                        . 'that element also styles the body, and the page is laid out by the '
                        . 'bar\'s geometry. Rename one of the two.',
                    $class,
                    implode(', ', array_unique($markup[$class] ?? []))
                )
            );
        }
    }
}
