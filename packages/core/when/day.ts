/**
 * Days, as this product means them: `Y-m-d`, no clock and no zone.
 *
 * ⚠️ ARITHMETIC ON INTEGERS, NEVER ON A `Date` IN LOCAL TIME. `tasks.due_date`
 * is a date-only column and every rule that reads it — "is this late", "slide
 * the whole backlog forward", "what is Monday" — is counting days, not
 * instants. A `Date` built in the device's zone and advanced by 86,400,000 ms
 * lands on the previous day twice a year, in the two weeks either side of a
 * DST boundary, in whichever hemisphere the reader is in. Converting to a day
 * NUMBER through `Date.UTC` and back removes the question rather than testing
 * for it: UTC has no offset changes, so a day number is a day.
 *
 * ⚠️ AND NOTHING HERE ASKS WHAT DAY IT IS. `today` arrives from
 * {@link ../when/clock} as a `Y-m-d` the reader's own zone produced, so every
 * function in this file is pure and the zone is decided once, at the edge.
 * The server keeps the same split — `App\Contracts\HostClock` answers "whose
 * day is it" and nothing downstream re-derives it.
 */

/** `Y-m-d`, and nothing else. The feed sends exactly this for the two date columns. */
export const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `H:i`, which is what `tasks.due_time` holds. Seconds are not part of it. */
export const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class DayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DayError';
  }
}

const MS_PER_DAY = 86_400_000;

/**
 * Whether a string is a day this module can work with.
 *
 * ⚠️ THE PATTERN IS NOT ENOUGH ON ITS OWN. `2026-02-30` matches it and is not a
 * date; `Date.UTC` rolls it forward to 2 March rather than refusing, so the
 * round trip is the check. A column four years of installers have written into
 * is exactly where an impossible date comes from.
 */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const parts = DAY_PATTERN.exec(value);

  if (!parts) {
    return false;
  }

  return dayFrom(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) / MS_PER_DAY) === value;
}

/** Days since 1970-01-01, which is the only number this module counts in. */
export function dayNumber(day: string): number {
  if (!isDay(day)) {
    throw new DayError(`Not a day: ${JSON.stringify(day)}. Expected Y-m-d.`);
  }

  const parts = DAY_PATTERN.exec(day) as RegExpExecArray;

  return Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) / MS_PER_DAY;
}

/** The inverse. Always four-digit years — this product has no dates before 1000. */
export function dayFrom(number: number): string {
  const at = new Date(Math.round(number) * MS_PER_DAY);

  return [
    String(at.getUTCFullYear()).padStart(4, '0'),
    String(at.getUTCMonth() + 1).padStart(2, '0'),
    String(at.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

export function addDays(day: string, days: number): string {
  return dayFrom(dayNumber(day) + days);
}

/** `to` minus `from`, in days. Negative when `to` is the earlier of the two. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function compareDays(a: string, b: string): -1 | 0 | 1 {
  const left = dayNumber(a);
  const right = dayNumber(b);

  return left === right ? 0 : left < right ? -1 : 1;
}

/**
 * 1 for Monday through 7 for Sunday.
 *
 * ⚠️ ISO, NOT `Date.getDay()`. JavaScript numbers Sunday 0, which makes "the
 * next Monday" and "this week" two off-by-one bugs waiting in every caller.
 * The product's own week starts on Monday — the board's planner and the web's
 * date picker both draw M T W T F S S — so the numbering agrees with the
 * screens.
 */
export function weekdayOf(day: string): number {
  return ((dayNumber(day) + 3) % 7 + 7) % 7 + 1;
}

/**
 * The first day of `day`'s own week.
 *
 * ⚠️ `first` IS AN ISO WEEKDAY (1|6|7), NOT A CHOICE OF WORDS — plan D6:
 * `RegionPreference::isoDay()` on the PHP side answers the same three numbers
 * for `monday|sunday|saturday`, and this is the one function both sides bend
 * around. Defaults to Monday, which reproduces every existing caller's output
 * unchanged.
 */
export function weekStart(day: string, first = 1): string {
  return addDays(day, -((weekdayOf(day) - first + 7) % 7));
}

/**
 * The next `weekday` strictly after `day`.
 *
 * ⚠️ STRICTLY AFTER, WHICH IS WHAT THE WORD MEANS ON A TUESDAY. Somebody typing
 * "tuesday" on a Tuesday means next Tuesday — they would have typed "today"
 * otherwise — and a picker offering the day already on screen offers nothing.
 */
export function nextWeekday(day: string, weekday: number): string {
  const ahead = (weekday - weekdayOf(day) + 7) % 7;

  return addDays(day, ahead === 0 ? 7 : ahead);
}

/**
 * Every day of `day`'s month, and the blanks either side that fill a
 * first-day grid.
 *
 * @param firstDay The ISO weekday (1|6|7) the grid starts on — plan D6.
 *   Defaults to Monday, which reproduces every existing caller's output
 *   unchanged.
 */
export function monthGrid(day: string, firstDay = 1): { day: string; inMonth: boolean }[] {
  const parts = DAY_PATTERN.exec(day) as RegExpExecArray;
  const first = `${parts[1]}-${parts[2]}-01`;
  const month = parts[2];
  const start = weekStart(first, firstDay);
  const cells: { day: string; inMonth: boolean }[] = [];

  // Six rows always. A grid that changes height as the month is paged makes
  // every control under it move, which is how a thumb aimed at "next" lands on
  // a date instead.
  for (let at = 0; at < 42; at += 1) {
    const cell = addDays(start, at);

    cells.push({ day: cell, inMonth: cell.slice(0, 7) === `${parts[1]}-${month}` });
  }

  return cells;
}
