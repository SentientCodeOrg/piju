/**
 * The browser translator, for the React tree.
 *
 * ⚠️ THE SAME `PijuT` EVERY OTHER BROWSER MODULE READS, and deliberately not a
 * second mechanism. `php artisan lang:js` projects the `js` group of
 * `lang/{locale}/app.php` into `resources/js/lang/{locale}.js`, the layout loads
 * the reader's own FIRST, and `store.js` publishes `PijuT` from it. A React tree with its
 * own string source would be a second place a sentence lives.
 *
 * ⚠️ A MISS RETURNS THE KEY, AND THERE IS NO FALLBACK ARGUMENT. `t('save_failed',
 * 'Could not save')` is what this product replaced: for the whole life of the
 * repository it answered working English to Italian and Spanish readers, because
 * `window.t` was defined nowhere. `save_failed` on screen is a bug report; a
 * plausible English sentence is a bug nobody reports.
 *
 * ⚠️ A BARE `PijuT`, NOT `window.PijuT`. Same object in a browser, and the
 * bare name is what the 118 files in `tests/js` can resolve under
 * `new Function(source)`. Matching them costs nothing here.
 */

declare const PijuT: undefined | ((key: string, params?: Record<string, string | number>) => string);

export function t(key: string, params?: Record<string, string | number>): string {
  return typeof PijuT === 'function' ? PijuT(key, params) : key;
}

/**
 * One branch of a Laravel choice string, for a count decided in the browser.
 *
 * ⚠️ THIS EXISTS BECAUSE THE COUNT CHANGES AFTER THE SERVER HAS SPOKEN. The
 * bin's masthead says "7 tasks", and restoring one has to make it say "6 tasks"
 * without a round trip — so the sentence is chosen here. `trans_choice` is a
 * server function and there is no second copy of it: what crosses is Laravel's
 * own source string, and this picks it apart.
 *
 * ⚠️ IT UNDERSTANDS `{n}`, `[a,*]` AND THE PLAIN `singular|plural`, AND NOTHING
 * ELSE. The first two are what a hand-written string uses when it needs a word
 * for zero; the third is what 23 of the 24 choice strings in the `js` group
 * actually are, because it is what Laravel's own files look like. A locale
 * whose plural rule needs more than two branches — Polish, Russian, Arabic —
 * must have its sentence chosen on the server and passed as a finished string;
 * guessing at those rules here would produce confident nonsense, which is worse
 * than the key.
 *
 * ⚠️ AND AN UNLABELLED BRANCH IS CHOSEN BY POSITION, NOT KEPT AS A FALLBACK.
 * That is the whole of Laravel's rule for the three locales this product ships:
 * `MessageSelector` asks `getPluralIndex`, which for `en`, `es` and `it` is
 * `n === 1 ? 0 : 1`. Treating the branches as "try the labels, else take the
 * last one" is the shape this had, and it answered ":count comments" to a count
 * of one for every plain string in the group — the singular branch was written,
 * parsed, and then passed over.
 *
 * ⚠️ AND A STRING WITH NO BRANCHES IS RETURNED AS IT IS, not treated as a miss.
 * `PijuT` already answers a missing key WITH the key, and a key coming back
 * from here unchanged is that same signal reaching the screen.
 */
export function tChoice(key: string, count: number, params?: Record<string, string | number>): string {
  const source = t(key, { ...params, count });

  if (!source.includes('|')) return source;

  // The unlabelled branches, in the order they were written. They are the
  // `singular|plural` shape and are chosen by POSITION once every labelled
  // branch has declined; collecting them costs one pass either way.
  const plain: string[] = [];

  for (const raw of source.split('|')) {
    const segment = raw.trim();
    const exact = /^\{(-?\d+)\}\s*/.exec(segment);

    if (exact !== null) {
      if (Number(exact[1]) === count) return finish(segment.slice(exact[0].length), count, params);

      continue;
    }

    const range = /^\[(-?\d+|\*),\s*(-?\d+|\*)\]\s*/.exec(segment);

    if (range !== null) {
      const low = range[1] === '*' ? -Infinity : Number(range[1]);
      const high = range[2] === '*' ? Infinity : Number(range[2]);

      if (count >= low && count <= high) return finish(segment.slice(range[0].length), count, params);

      continue;
    }

    plain.push(segment);
  }

  if (plain.length === 0) return key;

  // ⚠️ `en`, `es` AND `it` SHARE ONE PLURAL RULE, and this is it. A fourth
  // locale with a different one does not belong in this function — see the
  // docblock.
  const chosen = plain[count === 1 ? 0 : 1] ?? plain[plain.length - 1];

  return finish(chosen ?? key, count, params);
}

function finish(text: string, count: number, params?: Record<string, string | number>): string {
  let out = text.split(':count').join(String(count));

  for (const name of Object.keys(params ?? {})) {
    out = out.split(':' + name).join(String((params ?? {})[name]));
  }

  return out;
}
