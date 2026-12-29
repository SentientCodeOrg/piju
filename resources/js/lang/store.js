/**
 * The module's translations, in the browser.
 *
 * ⚠️ ONE SOURCE, TWO READERS. `lang/{locale}/app.php` is the only place a
 * string is written. PHP reads it with `__('app.js.key')`; the browser reads
 * the very same array through a generated module, emitted by `php artisan
 * lang:js` from that file's `js` group. There is no second list to keep in step
 * and no controller in the path.
 *
 * ⚠️ A MISS RETURNS THE KEY, exactly as `__()` does, and that is the point of
 * the rewrite rather than an accident of it. The layer this replaces took a
 * fallback — `t('save_failed', 'Could not save')` — so a key that resolved to
 * nothing produced a plausible English sentence and looked like a working
 * feature. It had been doing that for every string on every page in every
 * locale: `window.t` was defined NOWHERE in this application, so all 489 call
 * sites returned their English literal to Italian and Spanish readers with
 * nothing failing anywhere. An ugly `save_failed` on screen is a bug report.
 *
 * ⚠️ `:name` PLACEHOLDERS, NOT `:{name}`, matching Laravel's own convention and
 * the 87 values in the `js` group that carry one.
 */

/** @type {Record<string, string>} */
let strings = {};

/** @type {string} */
let active = '';

/**
 * Install one locale's strings. Called by the generated locale module.
 *
 * ⚠️ CALLED ONCE, FROM A <head> ENTRY, BEFORE ANY PAGE MODULE RUNS. Module
 * scripts execute in document order and every module that calls `t()` imports
 * this file, so the shared chunk is evaluated once and the head entry has
 * already filled it by the time a page entry's first statement runs.
 *
 * @param {string} locale
 * @param {Record<string, string>} map
 * @returns {void}
 */
export function load(locale, map) {
    active = locale;
    strings = map;

    // ⚠️ AND PUBLISHED ON THE WINDOW, WHICH IS NOT A RELAPSE. The 54 files that
    // call t() are browser IIFEs loaded as CLASSIC SCRIPTS -- 106 of the 118
    // Node test files read one with `new Function(source)`, where a top-level
    // `import` is a SyntaxError. So they cannot import this; they look it up on
    // the window they were handed, in one line, with no fallback string.
    //
    // What made the old `window.t` wrong was never that it was a global. It was
    // that it existed only where a CONTROLLER passed a $translations array (so a
    // view rendered by any other controller silently got nothing), and that its
    // callers each carried an English fallback (so getting nothing looked like
    // working). This is set by the layout's locale entry on every page, and a
    // miss returns the key. Both faults are gone; the global is the part the
    // test harness requires.
    // ⚠️ A BARE GLOBAL, read as `PijuT` rather than `window.PijuT`, because
    // that is the one spelling both worlds answer: in a browser the two are the
    // same object, and under Node's `new Function(source)` the scope chain ends
    // at globalThis, which the test harness fills from this same generated map.
    if (typeof globalThis !== 'undefined') {
        globalThis.PijuT = t;
    }
}

/**
 * The locale currently installed, or '' before one is.
 *
 * @returns {string}
 */
export function locale() {
    return active;
}

/**
 * One translated string.
 *
 * @param {string} key A key from the `js` group of lang/{locale}/app.php.
 * @param {Object<string, string|number>} [params] `:name` replacements.
 * @returns {string} The translation, or the key when there is none.
 */
export function t(key, params) {
    let value = Object.prototype.hasOwnProperty.call(strings, key) ? strings[key] : key;

    if (!params) {
        return value;
    }

    // ⚠️ LONGEST NAME FIRST, and it has to be sorted rather than merely said:
    // substituting `:count` before `:count_left` turns ":count of :count_left"
    // into "1 of 1_left". Insertion order is not length order, so a comment
    // claiming this without the sort is a guarantee nothing implements.
    const names = Object.keys(params).sort((a, b) => b.length - a.length);

    for (const name of names) {
        // Every occurrence, not the first: `split().join()` rather than
        // `replace()` with a string needle.
        value = value.split(':' + name).join(String(params[name]));
    }

    return value;
}
