/**
 * `require()`, minus the one thing `require()` can no longer do here.
 *
 * ⚠️ THIS EXISTS BECAUSE THE PIN IS GOING. `offline-outbox.js` and
 * `offline-store.js` are the last `tests/js` dependencies still loaded with a
 * bare `require('../../resources/js/offline-outbox.js')`, which only works
 * because `resources/js/package.json` pins `"type": "commonjs"` for the
 * directory Node's resolver would otherwise read as ESM (the root
 * `package.json` says `"type": "module"`, for Vite). Once that pin is gone,
 * the same `require()` throws `ERR_REQUIRE_ESM` — Node decides a `.js` file's
 * module system from the nearest `package.json`, and there is no longer a
 * nearer one saying otherwise. `readFileSync` + `new Function` never consults
 * `package.json` at all, so evaluating the source directly is the way off the
 * pin, and this is `require()` rebuilt on top of that: read the file, hand it
 * a `module` object exactly as Node's own CommonJS wrapper would, and return
 * whatever the file assigned to `module.exports`.
 *
 * ⚠️ AND THE `module` OBJECT IS THE WHOLE POINT, NOT A FORMALITY. Both files
 * end in a UMD tail:
 *
 *     if (typeof module !== 'undefined' && module.exports) {
 *         module.exports = api;      // test / CommonJS context — no install
 *     } else {
 *         global.SentientOutbox = api;
 *         install(global);           // offline-outbox.js only
 *     }
 *
 * A bare `new Function('window', 'document', source)` — what `helpers/dom
 * .mjs`'s `evaluate()` does for every OTHER browser file here — leaves
 * `module` undefined, so this tail takes the ELSE branch and calls
 * `install()`, which the suites in this directory test separately and on
 * their own terms. Taking the wrong branch would not fail loudly; it would
 * silently exercise a different half of the file than `require()` always did.
 * So this evaluates the source the way Node's real module wrapper does —
 * `(exports, require, module, __filename, __dirname)`, called with `this`
 * bound to the starting `module.exports` — which is what makes the `if` true
 * and keeps these suites on the branch they have always been on.
 *
 * ⚠️ THE NESTED `require()` IS REAL, AND ONE CALLER DEPENDS ON IT.
 * `offline-outbox.js`'s own `ports()` falls back to `require('./offline-store
 * .js')` when no `window.SentientOfflineStore` is around to find — which is
 * exactly the Node suite's situation, and exactly how `makeStore(fakeStorage
 * ())` (most of `offline-outbox.test.mjs` and everything downstream of it)
 * resolves a store without being handed one. A `require` that threw or was
 * simply absent would turn that `try { … } catch (e) { return null; }` into a
 * silent `null`, and every one of those tests into `offline-outbox: offline-
 * store.js is not loaded`. So the `require` passed into the evaluated source
 * is this same function, recursively, resolving `./offline-store.js` against
 * the directory of the file that asked for it — the one part of `require()`'s
 * job that a flat `readFileSync` cannot skip.
 *
 * ⚠️ CACHED BY RESOLVED PATH, ONE MODULE CACHE PER PROCESS — same as
 * `require()`. `offline-outbox.test.mjs` loads `offline-outbox.js` directly
 * AND (through the fallback above) indirectly; both calls resolve to the same
 * absolute path and this returns the same `module.exports` object for both,
 * exactly as Node's own cache would. Nothing here clears the cache between
 * tests in one file, which is also what `require()` never did.
 *
 * ⚠️ WHAT THIS DELIBERATELY DOES NOT DO. No `package.json`/`exports` field
 * resolution, no extension probing — every call site in this codebase spells
 * the `.js` out, so there is nothing to infer. No circular-require guard:
 * neither file here requires the other, so the half-built-exports case
 * `require()` handles for a cycle never arises, and adding it would be
 * plumbing for a bug this codebase does not have. And no `window`/`document`
 * — that is `helpers/dom.mjs`'s `evaluate()`, for files whose UMD tail is
 * MEANT to install onto a page; passing them here would just mean deciding
 * which of the two harnesses' fakes wins, for no file that needs both.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';

const cache = new Map();

/**
 * Evaluate one CommonJS-shaped browser script and return its `module.exports`.
 *
 * @param {string} path Repository-relative, exactly as `require()`'s argument
 *   read once it was resolved — e.g. `'resources/js/offline-outbox.js'`.
 * @returns {*} whatever the file assigned to `module.exports`.
 */
export function requireBrowserScript(path) {
    return load(resolve(path));
}

/**
 * @param {string} absolute
 * @returns {*}
 */
function load(absolute) {
    if (cache.has(absolute)) {
        return cache.get(absolute);
    }

    const source = readFileSync(absolute, 'utf8');
    const module = { exports: {} };
    const dir = dirname(absolute);

    /** @param {string} specifier */
    const nestedRequire = (specifier) => load(resolve(join(dir, specifier)));

    const wrapper = new Function('exports', 'require', 'module', '__filename', '__dirname', source);

    wrapper.call(module.exports, module.exports, nestedRequire, module, absolute, dir);

    cache.set(absolute, module.exports);

    return module.exports;
}
