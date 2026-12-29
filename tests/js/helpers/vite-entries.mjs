import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * The file an import specifier names, with the extension Vite fills in.
 *
 * ⚠️ THIS HELPER HAD GONE SILENTLY BLIND, AND ITS OWN DOCBLOCK NAMES THE FAILURE.
 * `existsSync(resolve('resources/js/web/searchModal'))` was false — the page
 * entry wrote `import '../web/searchModal'` without an extension, exactly as
 * every other one does — so the walk returned at its guard and the module was
 * never counted. (That particular file was deleted in round 4b-i when the
 * quick-search overlay became React; the shape of the bug is what this
 * paragraph is about, and every other `web/*.ts` import is still written the
 * same way.) Every module Phase 8 moved out of `resources/js/app/*.js` fell out of
 * this helper's sight as it crossed: measured on `app/layouts/admin.blade.php`,
 * it answered 22 modules and not ONE of them was a `resources/js/web/*.ts`.
 * `loadsModule()`'s positive assertions went on passing only for the files that
 * had not moved yet, and its negative ones — the ones this file's docblock
 * warns about above — would have passed for a module that HAD.
 *
 * The candidate order is `tests/Feature/EveryViteEntryExistsTest.php`'s, which
 * is this tree's authority on how `@vite` resolves a specifier: the literal
 * path first, then the three extensions, then the directory's index.
 *
 * @param {string} real An absolute path, extension or not.
 * @returns {?string} The absolute path of the file, or null when there is none.
 */
function found(real) {
    for (const candidate of [real, real + '.ts', real + '.tsx', real + '.js',
        real + '/index.ts', real + '/index.tsx', real + '/index.js']) {
        if (existsSync(candidate) && !statSync(candidate).isDirectory()) {
            return candidate;
        }
    }

    return null;
}

/**
 * Which modules does one Blade file load, and in what order?
 *
 * ⚠️ THIS REPLACES A REGEX OVER THE VIEW, and it has to, because the thing that
 * regex looked for is gone. A view used to name each script it wanted:
 *
 *     <script src="{{ versionedAsset('/assets/js/app/<name>.js') }}">
 *
 * so a regex for that file's name in the Blade was a fair question. (The name is
 * a placeholder on purpose: moved-tree-paths-resolve.test.mjs scans comments too
 * and would read a real one here as a link this file makes.)
 * Under Vite the view names an ENTRY, and the entry imports the modules — so
 * that regex now matches nothing on any view, for any module.
 *
 * ⚠️ WHICH MATTERS MOST FOR THE NEGATIVE ASSERTIONS. `assert.match` at least
 * fails loudly when the mechanism moves out from under it. `doesNotMatch` does
 * not: "the planner must not load created-live.js" passes on a view that names
 * no module at all, which is now every view. It would have gone on passing, and
 * it would have stopped meaning anything.
 *
 * ⚠️ ONE FILE, NOT THE RENDERED PAGE. `@extends` is deliberately not followed,
 * because that is the question the tests were already asking: a view's own
 * block, not the shell it inherits. Following it would quietly turn every
 * negative assertion into a claim about the layout too.
 *
 * @param {string} bladePath Repo-relative path to a .blade.php file.
 * @returns {string[]} Repo-relative module paths, in execution order, deduped.
 */
export function modulesLoadedBy(bladePath) {
    const blade = readFileSync(bladePath, 'utf8');
    const ordered = [];
    const seen = new Set();

    const visit = (file) => {
        const real = found(resolve(file));

        if (!real || seen.has(real)) {
            return;
        }

        seen.add(real);

        const source = readFileSync(real, 'utf8');
        // Static and dynamic alike: both are edges Rollup walks, and both mean
        // "this page can run that module".
        const imports = [...source.matchAll(/(?:^import\s+|\bimport\()\s*'([^']+)'/gm)];

        for (const [, specifier] of imports) {
            visit(join(dirname(real), specifier));
        }

        // After its own imports: an entry's imports run before anything the
        // entry itself does, and a module's imports run before the module.
        ordered.push(relative(process.cwd(), real));
    };

    for (const [, call] of blade.matchAll(/@vite\((.*)\)/g)) {
        for (const [, entry] of call.matchAll(/'([^']+)'/g)) {
            if (entry.endsWith('.js')) {
                visit(entry);
            }
        }
    }

    return ordered.filter((p) => !p.startsWith('resources/js/pages/'));
}

/**
 * Does this view load that module?
 *
 * @param {string} bladePath Repo-relative path to a .blade.php file.
 * @param {string} moduleName Bare name, e.g. 'created-live.js'.
 * @returns {boolean}
 */
export function loadsModule(bladePath, moduleName) {
    return modulesLoadedBy(bladePath).some((p) => p.endsWith('/' + moduleName));
}

/**
 * Where in the execution order does this view reach that module?
 *
 * @param {string} bladePath Repo-relative path to a .blade.php file.
 * @param {string} moduleName Bare name, e.g. 'task-place.js'.
 * @returns {number} -1 when the view does not load it at all.
 */
export function moduleOrder(bladePath, moduleName) {
    return modulesLoadedBy(bladePath).findIndex((p) => p.endsWith('/' + moduleName));
}
