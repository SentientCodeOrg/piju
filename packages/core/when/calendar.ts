/**
 * The month a date picker draws, and the four questions moving around one asks.
 *
 * ⚠️ IT IS THE WEB'S OWN CALENDAR, NOT A SECOND ONE. Every rule here was read
 * off `resources/js/web/schedule/picker.ts` — `monthGrid()` (`:375`),
 * `focusCell()` (`:651`), `isoWeekdayOf()` (`:323`), `seedMonth()` (`:3281`),
 * `stepMonth()` (`:3291`) and `onKeydown()`'s `ymd(shift(parseYmd(from),
 * days))` (`:3777`) — and the web's React host now delegates to this file
 * rather than keeping its own copy. The phone draws the same grid from the
 * same six functions.
 *
 * ⚠️ IT IS NOT A BYTE-FOR-BYTE COPY IN ONE PLACE, AND THE PLACE IS
 * UNREACHABLE. `picker.monthGrid(2026, 13, …)` answers 42 cells none of which
 * is `inMonth` (its test is `date.getMonth() === month - 1`, which 12 never
 * satisfies); {@link monthGrid} normalises 13 to next January instead, which
 * is what a caller handing it a month past December meant. Nothing can hand
 * either of them one: `ScheduleCalendar` only ever passes a month that came
 * out of {@link monthAround} or {@link stepMonth}, and both normalise. Said
 * here rather than matched, because matching it would mean reproducing a bug
 * on purpose.
 *
 * ⚠️ AND THE ARITHMETIC IS `./day`'s, NOT ITS OWN. `monthGrid` here is a
 * shape adapter over `monthGrid(day)` — the 42 cells, the six rows and the
 * Monday-first start are decided in exactly one place, and it is not this one.
 * A sum written here would be the third copy.
 *
 * ⚠️ NOT RE-EXPORTED FROM `./index`, ON PURPOSE. `./day` already exports a
 * `monthGrid` — a different question (which days, by `Y-m-d`) with the same
 * name — and two star-exports of one name resolve to nothing at all in ESM.
 * Import this module by its own path.
 *
 * ⚠️ NOTHING HERE ASKS WHAT DAY IT IS, which is `./day`'s rule and the reason
 * {@link monthAround} takes today as an argument. The browser's `new Date()`
 * lives in the host that builds the calculator.
 */

import { DAY_PATTERN, addDays, dayNumber, isDay, monthGrid as daysOfMonth, weekdayOf } from './day';

/** One box of the grid, as the web's picker has always shaped it. */
export interface MonthCell {
  ymd: string;
  /** The number drawn in the box. 1-31, never padded. */
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/**
 * A `Y-m-d` out of whatever a caller had, or null.
 *
 * ⚠️ SLICED TO TEN CHARACTERS FIRST, which is `web/dueLabel.ts`'s `parse()`
 * (`:55-74`) and therefore what every one of these functions has always
 * accepted: the column is date-only, but a caller holding a timestamp gets the
 * day out of it rather than a null. The round trip inside `isDay` is that
 * function's own rollover guard — `2026-02-30` is not a date.
 */
function dayOf(value: string | null | undefined): string | null {
  const text = String(value ?? '').slice(0, 10);

  return isDay(text) ? text : null;
}

/** A year and a month pair, whatever the month number was. `month` comes back 1-12. */
function normal(year: number, month: number): { year: number; month: number } {
  const total = Math.trunc(year) * 12 + Math.trunc(month) - 1;

  return { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1 };
}

function firstOf(year: number, month: number): string {
  const at = normal(year, month);

  return `${String(at.year).padStart(4, '0')}-${String(at.month).padStart(2, '0')}-01`;
}

/**
 * A month as the six weeks a calendar draws it in: always 42 cells, always six
 * rows, `firstDay` first, `month` 1-12.
 *
 * A grid that is five rows in February and six in March changes the height of
 * the panel as the year is paged, which moves the controls under it out from
 * under the pointer — or the thumb — that is paging.
 *
 * @param todayYmd The reader's own today, or null where no cell is today.
 * @param firstDay The ISO weekday (1|6|7) the grid starts on — plan D6.
 *   Defaults to Monday, which reproduces every existing caller's output
 *   unchanged.
 */
export function monthGrid(year: number, month: number, todayYmd: string | null, firstDay = 1): MonthCell[] {
  return daysOfMonth(firstOf(year, month), firstDay).map((cell) => ({
    ymd: cell.day,
    day: Number(cell.day.slice(8)),
    inMonth: cell.inMonth,
    isToday: cell.day === todayYmd,
  }));
}

/**
 * Which cell of a grid holds the one tab stop.
 *
 * ⚠️ NEVER `cells[0]` WHEN THAT IS A LEADING DAY OF THE MONTH BEFORE. Every
 * grid opens with up to six cells belonging to the previous month, so a step
 * to March that put the tab stop on `cells[0]` landed the reader — and the
 * focus ring — on 23 February, under a heading saying March. Today wins when
 * it is drawn, since that is where a reader looking at this month is looking.
 *
 * @param wanted The cell that had the tab stop, if any.
 * @param here Today, as `Y-m-d`.
 */
export function focusCell(
  cells: Array<{ ymd: string; inMonth: boolean }>,
  wanted: string | null,
  here: string | null
): string | null {
  const grid = cells ?? [];

  if (wanted !== null && grid.some((cell) => cell.ymd === wanted)) return wanted;

  const inMonth = grid.filter((cell) => cell.inMonth);

  if (here !== null && inMonth.some((cell) => cell.ymd === here)) return here;
  if (inMonth.length > 0) return inMonth[0].ymd;

  return grid.length > 0 ? grid[0].ymd : null;
}

/**
 * `seedMonth()`: the month a date sits in, or the month `today` is in when
 * there is no date — and when what arrived is not a date at all.
 */
export function monthAround(ymd: string | null, today: string): { year: number; month: number } {
  const at = dayOf(ymd) ?? today;

  // Throws a DayError rather than answering some other month for a `today`
  // the caller made up; every clock in this product hands over a real day.
  dayNumber(at);

  const parts = DAY_PATTERN.exec(at) as RegExpExecArray;

  return { year: Number(parts[1]), month: Number(parts[2]) };
}

/** `stepMonth()`: a month moved by `by`, normalised across a year boundary. */
export function stepMonth(year: number, month: number, by: number): { year: number; month: number } {
  return normal(year, month + Math.trunc(by));
}

/** A day walked, as a `Y-m-d`. Null when `from` is not a day. */
export function shiftYmd(from: string | null, days: number): string | null {
  const at = dayOf(from);

  return at === null ? null : addDays(at, days);
}

/** Monday is 1, Sunday is 7 — `task_recurrences.weekdays`'s own count. */
export function isoWeekdayOf(ymd: string | null): number | null {
  const at = dayOf(ymd);

  return at === null ? null : weekdayOf(at);
}
