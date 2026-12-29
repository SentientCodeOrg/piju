/**
 * A due date, said the way a person would say it — the desktop's own copy of
 * the PURE half of `resources/js/web/dueLabel.ts` (`parse`/`classify`/`label`,
 * verbatim), itself the twin of `App\Services\DueLabel`. Copied rather than
 * imported: the web file publishes `window.TasksDueLabel` at module scope and
 * types itself against `web/seams.ts`, neither of which this app carries. The
 * one change is the language — `desktopLocale()`, not `<html lang>`. Keep the
 * two in step; `__tests__/dueLabel.test.ts` pins the boundaries here.
 */

import { desktopLocale } from '../screens/workLabels';

type DueLabelKind = 'none' | 'yesterday' | 'today' | 'tomorrow' | 'weekday' | 'date' | 'date_with_year';

/** How far ahead a weekday name still names exactly one day. */
export const WEEKDAY_DAYS = 6;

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
export function classify(value: string | null, today?: Date): { kind: DueLabelKind; date: Date | null } {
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
      return shape.date.toLocaleDateString(desktopLocale(), { weekday: 'long' });
    }

    // ⚠️ ASSEMBLED, not handed whole to toLocaleDateString. Asked for a
    // day and a short month together, en-US answers "Aug 27" while the
    // PHP side's `j M` gives "27 Aug" in every language — and the two
    // labels sit on the same screen, the list from the server and the
    // drawer from here. The month NAME still comes from Intl; only the
    // order is fixed, which is what the PHP format string fixes too.
    const month = shape.date.toLocaleDateString(desktopLocale(), { month: 'short' });
    const said = shape.date.getDate() + ' ' + month;

    return shape.kind === 'date_with_year' ? said + ' ' + shape.date.getFullYear() : said;
  } catch (error) {
    // An Intl that refuses the page's language tag must not take the
    // drawer down with it: the ISO date is worse, not broken.
    return String(value).slice(0, 10);
  }
}
