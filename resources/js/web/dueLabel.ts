/**
 * A due date, said the way a person would say it — the browser half.
 *
 * The twin of App\Services\DueLabel, and it has to stay one: the drawer
 * edits a date and re-labels it without a round trip, so the label it writes
 * must be the one the server would have written for the same day. The
 * boundaries are copied deliberately rather than fetched — a round trip to
 * learn that tomorrow is called "Tomorrow" is a round trip nobody should pay
 * for — and `__tests__/dueLabel.test.ts` pins them against the PHP.
 *
 * ⚠️ WEEKDAY AND MONTH NAMES COME FROM Intl, NOT FROM A TABLE HERE. The product
 * runs in Italian on two of the three instances; a hard-coded English weekday
 * would be wrong on both, and shipping a third copy of the names is a third
 * thing to keep in step.
 *
 * Hangs off window.TasksDueLabel.
 */

/**
 * ⚠️ TYPE-ONLY, AND THAT IS THE WHOLE POINT. `web/seams.ts` is what every
 * React caller reaches this module through, and its `DueLabel` interface was
 * written by reading this file's own published object. Importing the interface
 * back — erased at build, so not one byte of `seams.ts` joins the chunk the
 * layout entry loads on every page in the product — turns that reading into a
 * compile error the day the two disagree, which is what `published` below is
 * annotated for.
 */
import type { DueLabel, DueLabelClassification } from './seams';

/** How far ahead a weekday name still names exactly one day. */
export const WEEKDAY_DAYS = 6;

/**
 * The page's language, for Intl.
 */
function locale(): string {
  // ⚠️ THE DETECT STAYS, AND `lib.dom` SAYS IT CANNOT FAIL. `documentElement`
  // is typed non-nullable there; it is null on a document whose parsing has
  // not reached `<html>`. The widening is on the local rather than a cast, so
  // the `?` below still narrows and the branch is still reachable.
  const root: { lang: string } | null = document.documentElement;
  const tag = root ? root.lang : '';

  return tag || 'en';
}

/**
 * A 'Y-m-d' string as a local Date at midnight, or null if it is not one.
 *
 * ⚠️ Parsed by hand rather than with `new Date(string)`. A bare
 * 'YYYY-MM-DD' is read as UTC MIDNIGHT by the Date constructor, so east of
 * UTC it lands on the previous local day — which would make a task due
 * today say "Yesterday" for every reader in Rome.
 */
export function parse(value: string | null): Date | null {
  const text = String(value == null ? '' : value).slice(0, 10);
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);

  if (!parts) {
    return null;
  }

  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const date = new Date(year, month - 1, day);

  // Round-tripped, because the Date constructor ROLLS OVER: month 13 and
  // day 45 both parse happily into some other date entirely.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }

  return date;
}

/**
 * Which form a date should be said in.
 *
 * Pure, and the same five answers the PHP gives.
 *
 * @param value A 'Y-m-d' date.
 * @param today Injected by the tests.
 */
export function classify(value: string | null, today?: Date): DueLabelClassification {
  const date = parse(value);

  if (!date) {
    return { kind: 'none', date: null };
  }

  let start = today ? new Date(today.getFullYear(), today.getMonth(), today.getDate()) : null;

  if (!start) {
    const now = new Date();
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  // Rounded, for the two days a year that are 23 or 25 hours long.
  const days = Math.round((date.getTime() - start.getTime()) / 86400000);

  if (days === -1) {
    return { kind: 'yesterday', date: date };
  }

  if (days === 0) {
    return { kind: 'today', date: date };
  }

  if (days === 1) {
    return { kind: 'tomorrow', date: date };
  }

  if (days > 1 && days <= WEEKDAY_DAYS) {
    return { kind: 'weekday', date: date };
  }

  return {
    kind: date.getFullYear() === start.getFullYear() ? 'date' : 'date_with_year',
    date: date
  };
}

/**
 * The date, as a person would say it.
 *
 * @param value A 'Y-m-d' date.
 * @param translate A `(key, fallback)` translator — TWO arguments, not `t()`'s.
 * @param today Injected by the tests.
 * @returns Empty when there is no date.
 */
export function label(
  value: string | null,
  translate?: (key: string, fallback: string) => string,
  today?: Date
): string {
  const shape = classify(value, today);

  if (!shape.date) {
    return '';
  }

  const say = translate || function (key: string, fallback: string): string { return fallback; };

  if (shape.kind === 'yesterday') {
    return say('when_yesterday', 'Yesterday');
  }

  if (shape.kind === 'today') {
    return say('when_today', 'Today');
  }

  if (shape.kind === 'tomorrow') {
    return say('when_tomorrow', 'Tomorrow');
  }

  try {
    if (shape.kind === 'weekday') {
      return shape.date.toLocaleDateString(locale(), { weekday: 'long' });
    }

    // ⚠️ ASSEMBLED, not handed whole to toLocaleDateString. Asked for a
    // day and a short month together, en-US answers "Aug 27" while the
    // PHP side's `j M` gives "27 Aug" in every language — and the two
    // labels sit on the same screen, the list from the server and the
    // drawer from here. The month NAME still comes from Intl; only the
    // order is fixed, which is what the PHP format string fixes too.
    const month = shape.date.toLocaleDateString(locale(), { month: 'short' });
    const said = shape.date.getDate() + ' ' + month;

    return shape.kind === 'date_with_year' ? said + ' ' + shape.date.getFullYear() : said;
  } catch (error) {
    // An Intl that refuses the page's language tag must not take the
    // drawer down with it: the ISO date is worse, not broken.
    return String(value).slice(0, 10);
  }
}

/**
 * `window.TasksDueLabel` — the door three modules come through, two vanilla
 * and one React.
 *
 * ⚠️ ONE PUBLISHER, AT MODULE SCOPE, SO THE GLOBAL IS THERE THE MOMENT THIS
 * FILE RUNS. `web/schedule/picker.ts` (`:299`, `:1375`) reads it.
 * `date-field.js` read it too (`:53`, `:79`) until round 6 (2026-09-18)
 * deleted that file — it bound `[data-date]`, which nothing renders. `task-drawer.js` (`:6383`) read
 * it too, until round 5 (2026-09-18) deleted the file. `web/quickAdd/box.ts`
 * (`:3569`) was another reader until round 4b-ii (2026-09-18) deleted it;
 * `web/chrome/QuickAddHost.tsx`'s `datePill()` (`:313`) is the React one now,
 * through `web/seams.ts`'s `dueLabel()` accessor rather than off `window`
 * directly. Of the two vanilla readers `web/drawer.ts` once loaded, neither
 * remains: `task-drawer.js` went in round 5, and `date-field.js` went with
 * the other five round 6 pruned from that file's own list (see its
 * docblock); the React one used to come in
 * on `pages/app-layouts-admin-6.js`, a block below the entry that imports
 * this one — it comes in on `Shell.tsx`'s own bundle now, a separate entry
 * entirely. An effect or a hook would be too late for any of them.
 *
 * ⚠️ IT ASSIGNS RATHER THAN REFUSING, which is what the file it replaced did
 * (`window.TasksDueLabel = { … }`, unconditional). `app/layouts/admin.blade.php`
 * says why that was written to tolerate a second run: quick add is on every
 * page in the product, so the layout loads this module on pages the drawer
 * never opens on. Under ES module semantics that second run cannot happen —
 * one evaluation per document, however many entries import it — so this is the
 * old guarantee restated, not a branch anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/drag/engine.ts`, `web/liveSave.ts` and
 * `web/runChip.ts` publish under the same guard, for the same reason.
 */
const published: DueLabel = {
  WEEKDAY_DAYS: WEEKDAY_DAYS,
  parse: parse,
  classify: classify,
  label: label
};

if (typeof window !== 'undefined') {
  const host = window as unknown as { TasksDueLabel?: DueLabel };

  host.TasksDueLabel = published;
}
