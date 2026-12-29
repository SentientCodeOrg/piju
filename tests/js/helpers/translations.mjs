/**
 * The real English strings, for every test that reads one.
 *
 * ⚠️ THE REAL ONES, NOT A STUB, and that is the point. Until now each of the 54
 * browser files carried its own English literal as a `t()` fallback, so a test
 * asserting "45m" was asserting a string that lived in the file under test. The
 * literals are gone; the strings live in lang/en/app.php and reach the browser
 * through `php artisan lang:js`. Loading that same generated module here means a
 * test asserting "45m" is now asserting what a reader actually sees, and it goes
 * red if somebody edits the lang file — which the old arrangement could not do.
 *
 * ⚠️ WIRED THROUGH `--import`, so a test file needing nothing from here by name
 * still gets the strings. package.json's `pretest` runs the generator first,
 * because the generated modules are not in git.
 *
 * ⚠️ AND NAMED AGAIN, AS A SIDE-EFFECT IMPORT, BY EVERY FILE WHOSE ASSERTIONS
 * ARE ENGLISH SENTENCES. `--import` is a flag on one command, and a bare
 * `node --test tests/js/*.test.mjs` — the obvious way to run one file, and what
 * an editor's runner issues — does not carry it. Without it `PijuT` is never
 * installed, every `t()` falls through to its key, and 51 assertions across 16
 * files failed as `'conflict_act_edit · conflict_task'` against `'An edit ·
 * Task #9'`: a green suite under `npm test` and a red one two keystrokes away,
 * saying nothing about which of the two was lying. Importing the module is free
 * when the flag already loaded it — same specifier, one evaluation — and it is
 * what makes the two commands agree.
 *
 * ⚠️ AND IT IS THE ENGLISH ONE ON PURPOSE. A test that wants to prove a string
 * is translated has no business reading it from here; that belongs to
 * BrowserTranslationsTest, which compares locales.
 */

import { t, load } from '../../../resources/js/lang/store.js';
import '../../../resources/js/lang/en.js';

// `load()` in en.js has already published `globalThis.PijuT`; naming the
// imports keeps this file honest about what it depends on.
export { t, load };

/**
 * Run `body` with `map` as the file translations, then put back what was there.
 *
 * ⚠️ AROUND THE EVALUATION, NOT AROUND THE ASSERTION. Each browser file reads
 * the translator ONCE, as its IIFE runs:
 *
 *     var t = typeof PijuT === 'function' ? PijuT : function (key) { return key; };
 *
 * so the binding a file keeps is whatever was installed at `new Function(...)`
 * time. Setting the map afterwards changes nothing the file can see.
 *
 * ⚠️ AND IT REPLACES `window.t` ON A STUB WINDOW, which no longer reaches
 * anything. Those stubs are inert now: the file looks the translator up as a
 * bare global, which in a browser IS a window property and under `new Function`
 * resolves to globalThis. A test still setting `t:` on its fake window is
 * quietly asserting against the real English strings this file installs.
 *
 * @param {Record<string, string>} map
 * @param {Function} body
 * @returns {*} whatever `body` returns
 */
export function withStrings(map, body) {
    const previous = globalThis.PijuT;

    globalThis.PijuT = function (key, params) {
        let value = Object.prototype.hasOwnProperty.call(map, key) ? map[key] : key;

        for (const name of Object.keys(params || {}).sort((a, b) => b.length - a.length)) {
            value = value.split(':' + name).join(String(params[name]));
        }

        return value;
    };

    try {
        return body();
    } finally {
        globalThis.PijuT = previous;
    }
}

/**
 * Run `body` recording every key the file asks to translate.
 *
 * The English string is still returned, so assertions about what a reader sees
 * keep working alongside assertions about which keys were reached for.
 *
 * @param {Array<{key: string, params: Object|null}>} into
 * @param {Function} body
 * @returns {*} whatever `body` returns
 */
export function recordWith(into, body) {
    const previous = globalThis.PijuT;

    globalThis.PijuT = function (key, params) {
        into.push({ key: key, params: params || null });

        return previous ? previous(key, params) : key;
    };

    try {
        return body();
    } finally {
        globalThis.PijuT = previous;
    }
}

/**
 * Run `body` with `fn` answering translations, falling through when it declines.
 *
 * `fn(key, params)` returning `undefined` means "not my business", and the real
 * English string is used instead — so a test can override one key and leave the
 * other six hundred alone without restating them.
 *
 * @param {(key: string, params: Object|undefined) => string|undefined} fn
 * @param {Function} body
 * @returns {*} whatever `body` returns
 */
export function withTranslator(fn, body) {
    const previous = globalThis.PijuT;

    globalThis.PijuT = function (key, params) {
        const said = fn(key, params);

        if (said !== undefined) {
            return said;
        }

        return previous ? previous(key, params) : key;
    };

    try {
        return body();
    } finally {
        globalThis.PijuT = previous;
    }
}
