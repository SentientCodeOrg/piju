<?php

namespace Tests\Support;

use Illuminate\Foundation\Vite;
use Illuminate\Support\HtmlString;

/**
 * A test-time `@vite` that says what the entry actually loads.
 *
 * ⚠️ THE OBVIOUS ALTERNATIVE IS `withoutVite()`, AND IT IS A TRAP HERE. It
 * makes `@vite` emit nothing, which stops the suite dying on a missing manifest
 * — and silently voids two dozen assertions that were the only thing pinning
 * which script each screen loads. Roughly twenty are positive and fail loudly;
 * the rest are `assertStringNotContainsString`, and those keep passing. "The
 * planner must not load the refresher" is satisfied by a page that names no
 * script at all, which is every page under the real fake. It would have gone on
 * passing over a planner that started loading it.
 *
 * ⚠️ SO THIS RESOLVES INSTEAD OF ERASING. Each entry is read, its imports are
 * followed — static and dynamic alike, both being edges Rollup walks — and the
 * modules are named in the output. An assertion for `resources/js/web/runChip.ts`
 * is then true exactly when the page really does reach that module, which is a
 * stricter question than the old markup ever answered: the old tag had to be
 * written in that view, where this follows the graph into the shared files too.
 *
 * ⚠️ IT IS NOT A BUILD AND MAKES NO CLAIM TO BE. Nothing here checks that the
 * entry is an input in vite.config.js, that Vite can build it, or that the
 * output resolves — a fake that answered those would be inventing them.
 * EveryViteEntryExistsTest asks the real config and the real filesystem, and is
 * the only reason this shim is honest to keep.
 *
 * ⚠️ A MODULE CAN GO INVISIBLE TO THIS SHIM WITHOUT ANY TEST GOING RED. Before
 * `modulesReachedBy()` learned to try the TypeScript extensions and a
 * directory's `/index` the way `found()` in `vite-entries.mjs` always did (see
 * that method), every specifier under `resources/js/pages/app-layouts-admin-3.js`
 * was extensionless — `'../web/float'`, `'../web/notePostIt/index'`,
 * `'../web/noteMenu'` — so this walker named it ZERO modules, measured, while
 * that entry actually loads `web/float.ts`, `web/liveSave.ts`,
 * `web/notePostIt/index.ts`, `web/noteMenu.ts` and (behind a dynamic import
 * inside the post-it) `web/rich/editor.ts`: five. Nothing asserts on this
 * entry's module list today, so the drop from whatever the old `resources/js/app/*.js`
 * versions of these files reported to zero broke no test — it just meant this
 * shim had quietly stopped seeing the module that carries the note post-it,
 * the note menu, float and live-save. It reports five again now.
 */
class ResolvingVite extends Vite
{
    /**
     * The entry paths, plus every module they reach, as HTML comments.
     *
     * @param string|array<int, string> $entrypoints
     * @param string|null $buildDirectory
     * @return HtmlString
     */
    public function __invoke($entrypoints, $buildDirectory = null): HtmlString
    {
        $lines = [];

        foreach ((array) $entrypoints as $entry) {
            $lines[] = '<!-- vite entry: ' . $entry . ' -->';

            foreach ($this->modulesReachedBy($entry) as $module) {
                $lines[] = '<!-- vite module: ' . $module . ' -->';
            }
        }

        return new HtmlString(implode("\n", $lines));
    }

    /**
     * Every module one entry reaches, in execution order.
     *
     * A stylesheet reaches nothing and is reported as itself by the caller.
     *
     * @param string $entry Repo-relative path, as written in the view.
     * @return array<int, string> Repo-relative module paths.
     */
    private function modulesReachedBy(string $entry): array
    {
        if (!str_ends_with($entry, '.js')) {
            return [];
        }

        $root = base_path();
        $ordered = [];
        $seen = [];

        $visit = function (string $file) use (&$visit, &$ordered, &$seen, $root): void {
            // ⚠️ TYPESCRIPT IMPORTS CARRY NO EXTENSION, and trying only the
            // literal specifier made this walker blind to every one of them —
            // `import '../web/float'` and `import '../web/notePostIt/index'`
            // both answer `realpath() === false` before a directory ever
            // enters into it, and the walk stopped there without a word. That
            // is not hypothetical: measured against `app-layouts-admin-3.js`
            // at HEAD, this walker named ZERO modules — see the class
            // docblock for what it names now that this is fixed.
            //
            // `found()` in `tests/js/helpers/vite-entries.mjs` is this tree's
            // OTHER test-time walker, and it never had this hole: it already
            // tries the literal specifier, then `.ts`/`.tsx`/`.js`, then the
            // directory's `/index.ts`/`/index.tsx`/`/index.js`, in the order
            // `EveryViteEntryExistsTest.php` treats as `@vite`'s own. This
            // mirrors that resolution instead of skipping. A specifier that
            // names a directory (`import '../web/notePostIt'` with no
            // `/index`) now falls through to its index file rather than
            // contributing nothing — `web/settings/Dialog.tsx`'s note that a
            // directory import spells `/index` out still holds; it is just no
            // longer load-bearing for this walker the way it is for a bundler.
            $found = null;

            foreach ([$file, $file . '.ts', $file . '.tsx', $file . '.js',
                $file . '/index.ts', $file . '/index.tsx', $file . '/index.js'] as $candidate) {
                if (is_file($candidate)) {
                    $found = $candidate;
                    break;
                }
            }

            if ($found === null) {
                return;
            }

            $real = realpath($found);

            if ($real === false || isset($seen[$real])) {
                return;
            }

            $seen[$real] = true;

            $source = (string) file_get_contents($real);

            preg_match_all("/(?:^import\s+|\bimport\()\s*'([^']+)'/m", $source, $imports);

            foreach ($imports[1] as $specifier) {
                $visit(dirname($real) . '/' . $specifier);
            }

            // After its own imports, which is the order they run in.
            $ordered[] = str_replace($root . '/', '', $real);
        };

        $visit($root . '/' . $entry);

        // The entry itself is not a module any view asserts about.
        return array_values(array_filter(
            $ordered,
            static fn (string $path): bool => !str_starts_with($path, 'resources/js/pages/')
        ));
    }
}
