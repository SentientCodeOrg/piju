/**
 * The real English sentences these tests assert, and the guard that keeps them real.
 *
 * ⚠️ NOT `resources/js/lang/en.js`, WHICH IS THE OBVIOUS ANSWER AND THE WRONG
 * ONE. `tests/js/helpers/translations.mjs` imports that generated module and
 * gets `PijuT` installed for free; it can, because `package.json`'s `pretest`
 * runs `php artisan lang:js` before `npm test`. `npm run test:web` has no
 * `pretest`, and `/resources/js/lang/*.js` is gitignored — so importing it here
 * would make this suite fail to RESOLVE in a clone that has not run the
 * generator, which is the same reason `EveryViteEntryExistsTest` drops `lang/`
 * from its walk.
 *
 * ⚠️ SO THE MAP IS WRITTEN OUT AND THEN CHECKED AGAINST `lang/en/app.php`
 * ITSELF, by `agreesWithTheLangFile()` below. A hand-kept copy of a string is
 * exactly the failure `helpers/translations.mjs` was built to end — a test
 * asserting a sentence that lives in the test — and the answer is not to keep
 * it honest by hand but to fail the build when it drifts.
 */

import enSource from '../../../../../lang/en/app.php?raw';

/**
 * Every sentence `web/offline/offline.ts` says, as `lang/en/app.php`'s `js`
 * group writes it.
 */
export const ENGLISH: Record<string, string> = {
  outbox_pending: ':count change saved on this device, waiting for the network.'
    + '|:count changes saved on this device, waiting for the network.',
  outbox_parked: ':count change is waiting for you to sign in again.'
    + '|:count changes are waiting for you to sign in again.',
  outbox_refused: ':count change could not be saved and was dropped.'
    + '|:count changes could not be saved and were dropped.',
  outbox_review: 'Review what was not saved'
};

/**
 * `PijuT`, over the map above, with the substitution `resources/js/lang/store.js`
 * actually performs.
 *
 * ⚠️ `split().join()`, EVERY OCCURRENCE — `store.js:97-99`'s own rule, and the
 * one a fake must copy. The harness this replaces copied `window.t` instead,
 * which is `replace()` with a string needle and fills the FIRST occurrence
 * only; that helper is defined nowhere in this application and the module has
 * not read it for a long time, so the fake was testing a translator nobody has.
 *
 * ⚠️ AND A MISS ANSWERS WITH THE KEY, which is the whole of `PijuT`'s contract.
 */
export function translator(key: string, params?: Record<string, string | number>): string {
  let out = Object.prototype.hasOwnProperty.call(ENGLISH, key) ? ENGLISH[key] : key;

  for (const name of Object.keys(params ?? {})) {
    out = out.split(':' + name).join(String((params ?? {})[name]));
  }

  return out;
}

/**
 * Is the map above still what the lang file says?
 *
 * Returns the keys that have drifted, so the caller can name them.
 */
export function agreesWithTheLangFile(): { size: number; drifted: string[] } {
  const drifted: string[] = [];

  for (const key of Object.keys(ENGLISH)) {
    // Every one of these is written on one line in `lang/en/app.php`, as a
    // single-quoted PHP string. A key that stops being so will show up here as
    // drift rather than passing quietly, which is the right way round.
    const found = new RegExp("'" + key + "'\\s*=>\\s*'((?:[^'\\\\]|\\\\.)*)'").exec(enSource);
    const said = found ? found[1].split("\\'").join("'") : null;

    if (said !== ENGLISH[key]) {
      drifted.push(key);
    }
  }

  return { size: enSource.length, drifted: drifted };
}
