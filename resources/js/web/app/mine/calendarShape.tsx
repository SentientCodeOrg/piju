/**
 * The calendar's pure parts, out of `CalendarHost.tsx` so a host with no
 * Inertia — the desktop's `MineCalendar.tsx` — draws the same grid with the
 * same arithmetic. `CalendarHost.tsx` re-exports
 * every name here, so its callers and suites import as before.
 */
import type { MineCalendarCalc } from '../../../ui/app/mine/MineCalendarGrid';

// ─────────────────────────────────────────────────────────────────────────
// Pure UTC day-string arithmetic — `MineCalendarCalc`'s own implementation.
// `MineCalendarGrid.tsx`'s own top docblock: "A real implementation lives in
// Tier B, wherever `CalendarHost.tsx` builds one." UTC throughout, matching
// `MineYearGrid.tsx`'s own identical `parseYmd`/`formatYmd`/`shiftYmd` and
// `spanDrag.ts`'s own `dayNumber`/`dayString` — the established, reviewed
// pattern in this exact codebase for exactly this class of calendar-grid
// arithmetic (never a local-timezone `new Date('2026-08-04')`, which is a day
// behind for anybody east of Greenwich once read back through a UTC getter).
// ─────────────────────────────────────────────────────────────────────────

function parseYmd(ymd: string): [number, number, number] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;

  return ymd.split('-').map(Number) as [number, number, number];
}

function formatYmd(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${month}-${day}`;
}

/** Exported for its own tests — `MineCalendarCalc.shiftYmd`'s real body. */
export function mineCalendarShiftYmd(from: string, days: number): string | null {
  const parts = parseYmd(from);

  if (parts === null) return null;

  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));

  date.setUTCDate(date.getUTCDate() + days);

  return formatYmd(date);
}

/** Exported for its own tests — `MineCalendarCalc.isoWeekdayOf`'s real body. Monday is 1, Sunday is 7. */
export function mineCalendarIsoWeekdayOf(ymd: string): number | null {
  const parts = parseYmd(ymd);

  if (parts === null) return null;

  const jsDay = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();

  return jsDay === 0 ? 7 : jsDay;
}

/** Exported for its own tests — `MineCalendarCalc.daysBetween`'s real body. */
export function mineCalendarDaysBetween(start: string, end: string): string[] {
  const from = parseYmd(start);
  const to = parseYmd(end);

  if (from === null || to === null) return [];

  const startDate = Date.UTC(from[0], from[1] - 1, from[2]);
  const endDate = Date.UTC(to[0], to[1] - 1, to[2]);

  if (endDate < startDate) return [];

  const out: string[] = [];

  for (let at = startDate; at <= endDate; at += 86400000) {
    out.push(formatYmd(new Date(at)));
  }

  return out;
}

/**
 * A short, localised weekday name — `Carbon::translatedFormat('D')`'s
 * equivalent (`calendar.blade.php:184`, `agenda-days.blade.php:82`),
 * confirmed as three letters, not `ScheduleCalc.weekdayName`'s own two.
 * `Intl`, on a known Monday-anchored week (2024-01-01 is a Monday, chosen
 * only as a stable anchor — no calendar meaning attaches to the year).
 * Exported: `AgendaHost.tsx`'s own day-head row (`agenda-days.blade.php:74-87`)
 * needs the identical locale-aware abbreviation and is not this file's own
 * grid arithmetic to duplicate a second time.
 */
export function weekdayShortOf(iso: number, locale: string): string {
  try {
    const anchor = new Date(Date.UTC(2024, 0, 1 + ((iso - 1) % 7)));

    return anchor.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
  } catch {
    return String(iso);
  }
}

/** Exported alongside `weekdayShortOf()` — `AgendaHost.tsx`'s day-head row reads the reader's own document locale exactly the same way. */
export function pageLocale(): string {
  const tag = typeof document === 'undefined' ? '' : (document.documentElement?.lang ?? '');

  return tag === '' ? 'en' : tag;
}

/** `locale` is the page's own unless a host with no page language names one. */
export function buildCalendarCalc(locale: string = pageLocale()): MineCalendarCalc {

  return {
    daysBetween: mineCalendarDaysBetween,
    isoWeekdayOf: mineCalendarIsoWeekdayOf,
    shiftYmd: mineCalendarShiftYmd,
    dayOfMonth: (ymd) => Number(ymd.slice(8, 10)),
    monthOf: (ymd) => ymd.slice(0, 7),
    weekdayShort: (iso) => weekdayShortOf(iso, locale),
  };
}
