/**
 * The calendar's window and its layout, off the store — what the web's server
 * answers in `CalendarWindow` (the window, its steps and its label),
 * `CalendarSpans::plan()` (a bar's lane in each week) and `CalendarYear::build()`
 * (the year's twelve grids). The desktop has no server to ask, so the same
 * three rules are restated here, pure (3d of
 * `dev-docs/2026-09-23-desktop-board-views.md`).
 *
 * The agenda's day and days (3e) are windows here too; `buildAgenda` (the
 * all-day band, the clock's lanes, which folds hide work) lives in `agendaCalc`.
 */
import { addDays, daysBetween, isDay, weekStart } from '@piju/core/when/day';
import { stepMonth } from '@piju/core/when/calendar';
import { weekdayShortOf } from '../../../../resources/js/web/app/mine/calendarShape';

export type CalendarMode = 'year' | 'month' | 'week' | 'days' | 'day' | 'schedule';
/** `CalendarWindow::MODES`, in its order. */
export const CALENDAR_MODES: readonly CalendarMode[] = ['year', 'month', 'week', 'days', 'day', 'schedule'];

/** `CalendarWindow::GLYPHS`, one per mode. */
export const CALENDAR_GLYPH: Record<CalendarMode, string> = {
  year: 'fas fa-calendar', month: 'fas fa-calendar-days', week: 'fas fa-calendar-week', days: 'fas fa-table-columns', day: 'fas fa-calendar-day', schedule: 'fas fa-bars-staggered',
};

/** The Calendar tab's dropdown off the calendar — `SpaceTabStrip::for()`'s `modes`, each routed by the caller's `href`. */
export const calendarTabModes = (words: Record<CalendarMode, string>, href: (mode: CalendarMode) => string) =>
  CALENDAR_MODES.map(mode => ({ mode, label: words[mode], glyph: CALENDAR_GLYPH[mode], href: href(mode) }));

/** Off the calendar the tab reads the device's last-used mode — its word and glyph (the web's `SpaceTabStrip`). */
export const calendarTabFace = (mode: CalendarMode | undefined, words: Record<CalendarMode, string>) =>
  (mode ? { label: words[mode], glyph: CALENDAR_GLYPH[mode] } : {});

/** `CalendarWindow::DEFAULT_SPAN`/`MIN_SPAN`/`MAX_SPAN` — how many days `days` draws. */
export const DEFAULT_SPAN = 3;
export const MIN_SPAN = 2;
export const MAX_SPAN = 14;
const spanOf = (span: number | undefined): number => Math.max(MIN_SPAN, Math.min(MAX_SPAN, Math.round(span ?? DEFAULT_SPAN)));

/**
 * One window: its mode and its first day — January 1st, the 1st of the
 * month, the Monday, or the day itself — and, for `days`, how many.
 */
export interface CalendarWindow { mode: CalendarMode; anchor: string; span?: number }

/**
 * `CalendarWindow::from()` — any day inside the window, normalised to its anchor.
 * @param first The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10. Defaults to Monday.
 */
export function calendarWindowAt(mode: CalendarMode, day: string, span?: number, first: 1 | 6 | 7 = 1): CalendarWindow {
  if (mode === 'days') return { mode, anchor: day, span: spanOf(span) };
  return { mode, anchor: mode === 'year' ? `${day.slice(0, 4)}-01-01` : mode === 'month' || mode === 'schedule' ? `${day.slice(0, 7)}-01` : mode === 'week' ? weekStart(day, first) : day };
}

const ym = ({ year, month }: { year: number; month: number }): string => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
const monthOf = (day: string, by: number): string => ym(stepMonth(Number(day.slice(0, 4)), Number(day.slice(5, 7)), by));

/**
 * The days the window draws: the year, the reader's-first-day-to-last weeks
 * around a month, or one week.
 * @param first The reader's first day of the week (plan D10). Defaults to Monday.
 */
export function calendarRange(window: CalendarWindow, first: 1 | 6 | 7 = 1): { from: string; to: string } {
  const { mode, anchor } = window;
  if (mode === 'year') return { from: anchor, to: `${anchor.slice(0, 4)}-12-31` };
  if (mode === 'week') return { from: anchor, to: addDays(anchor, 6) };
  if (mode === 'day') return { from: anchor, to: anchor };
  if (mode === 'days') return { from: anchor, to: addDays(anchor, spanOf(window.span) - 1) };
  // The Agenda list: exactly the month, no padding.
  if (mode === 'schedule') return { from: anchor, to: addDays(`${monthOf(anchor, 1)}-01`, -1) };
  return { from: weekStart(anchor, first), to: addDays(weekStart(addDays(`${monthOf(anchor, 1)}-01`, -1), first), 6) };
}

/** `previous()`/`next()` — a year, a month, a week. */
export function calendarStep(window: CalendarWindow, by: -1 | 1): CalendarWindow {
  const { mode, anchor } = window;
  if (mode === 'week') return { mode, anchor: addDays(anchor, 7 * by) };
  if (mode === 'day') return { mode, anchor: addDays(anchor, by) };
  if (mode === 'days') return { mode, anchor: addDays(anchor, spanOf(window.span) * by), span: spanOf(window.span) };
  if (mode === 'month' || mode === 'schedule') return { mode, anchor: `${monthOf(anchor, by)}-01` };
  return { mode, anchor: `${String(Number(anchor.slice(0, 4)) + by).padStart(4, '0')}-01-01` };
}

/** `isCurrent()` — whether today is inside the window; its "this month" link is drawn only when not. */
export function calendarIsCurrent(window: CalendarWindow, today: string, first: 1 | 6 | 7 = 1): boolean {
  if (window.mode === 'days') { const { from, to } = calendarRange(window, first); return today >= from && today <= to; }
  return calendarWindowAt(window.mode, today, undefined, first).anchor === window.anchor;
}

/** `switchTo()` — the window a mode link opens: today's when the one on screen holds it, else the one on screen. */
export function calendarSwitchTo(window: CalendarWindow, mode: CalendarMode, today: string, span?: number, first: 1 | 6 | 7 = 1): CalendarWindow {
  if (mode === window.mode) return window;
  // `gridStartInside()`: a month's own 1st, any other window's first day.
  const inside = window.mode === 'month' || window.mode === 'schedule' ? window.anchor : calendarRange(window, first).from;
  if (mode === 'day') return calendarWindowAt('day', calendarIsCurrent(window, today, first) ? today : inside, undefined, first);
  if (mode === 'days') return calendarWindowAt('days', calendarIsCurrent(window, today, first) ? today : inside, span, first);
  if (mode === 'week') return calendarWindowAt('week', window.mode !== 'day' && calendarIsCurrent(window, today, first) ? today : window.anchor, undefined, first);
  if (mode === 'schedule') return calendarWindowAt('schedule', calendarIsCurrent(window, today, first) ? today : inside, undefined, first);
  if (mode === 'month') return calendarWindowAt('month', window.mode === 'year' && calendarIsCurrent(window, today, first) ? today : window.anchor, undefined, first);
  return calendarWindowAt('year', window.anchor, undefined, first);
}

const format = (day: string, locale: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: 'UTC' });

/** `label()` — "2026", "September 2026", "21 Sep – 27 Sep 2026" (the year on the first day too when the week crosses one). */
export function calendarLabel(window: CalendarWindow, locale: string, first: 1 | 6 | 7 = 1): string {
  const { mode, anchor } = window;
  if (mode === 'year') return anchor.slice(0, 4);
  if (mode === 'month' || mode === 'schedule') return format(anchor, locale, { month: 'long', year: 'numeric' });
  // Carbon's `l j F Y`.
  if (mode === 'day') return `${format(anchor, locale, { weekday: 'long' })} ${Number(anchor.slice(8))} ${format(anchor, locale, { month: 'long' })} ${anchor.slice(0, 4)}`;
  const end = calendarRange(window, first).to;
  // Carbon's `j M` / `j M Y`, whatever order the locale's own date would take.
  const short = (day: string, year: boolean): string => `${Number(day.slice(8))} ${format(day, locale, { month: 'short' })}${year ? ` ${day.slice(0, 4)}` : ''}`;
  return `${short(anchor, anchor.slice(0, 4) !== end.slice(0, 4))} – ${short(end, true)}`;
}

/** What a bar needs to be laid out: its identity and its two dates. */
export interface SpanItem<T> { item: T; id: number; start: string; due: string }
/** One lane's slot on one day — `CalendarSpans::lanes()`' own three answers. */
export type SpanSlot<T> = null | { item: T; continues: true } | { item: T; cells: number; starts: boolean; ends: boolean };

/** `CalendarSpans::isBar()` — two real dates, the start before the due. */
export function isBar(start: string | null | undefined, due: string | null | undefined): boolean {
  return isDay(start) && isDay(due) && start < due;
}

/**
 * `CalendarSpans::plan()`'s lanes and covering counts: each week of the
 * window packs its bars earliest first (longest first on a tie, then by id)
 * into the first lane free since the day before, and each day lists its
 * lanes — a segment where a bar starts in that week, `continues` after,
 * `null` for a gap.
 */
export function planSpans<T>(bars: SpanItem<T>[], days: string[]): { rows: Map<string, SpanSlot<T>[]>; covering: Map<string, number> } {
  const rows = new Map<string, SpanSlot<T>[]>();
  const covering = new Map<string, number>();
  if (days.length === 0) return { rows, covering };
  const first = days[0];
  const last = days[days.length - 1];
  const clipped = bars
    .map(bar => ({ ...bar, from: bar.start > first ? bar.start : first, to: bar.due < last ? bar.due : last }))
    .filter(bar => bar.from <= bar.to);
  for (const bar of clipped) for (let day = bar.from; day <= bar.to; day = addDays(day, 1)) covering.set(day, (covering.get(day) ?? 0) + 1);
  for (let at = 0; at < days.length; at += 7) {
    const week = days.slice(at, at + 7);
    const rowStart = week[0];
    const rowEnd = week[week.length - 1];
    const here = clipped.filter(bar => bar.from <= rowEnd && bar.to >= rowStart)
      .sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to) || a.id - b.id);
    const lastEnd: string[] = [];
    const placed = here.map((bar) => {
      const from = bar.from > rowStart ? bar.from : rowStart;
      const to = bar.to < rowEnd ? bar.to : rowEnd;
      let lane = 0;
      while (lastEnd[lane] !== undefined && lastEnd[lane] >= from) lane += 1;
      lastEnd[lane] = to;
      return { bar, lane, from, to };
    });
    for (const day of week) {
      const crossing: SpanSlot<T>[] = [];
      for (const { bar, lane, from, to } of placed) {
        if (day < from || day > to) continue;
        crossing[lane] = day === from
          ? { item: bar.item, cells: daysBetween(from, to) + 1, starts: from === bar.start, ends: to === bar.due }
          : { item: bar.item, continues: true };
      }
      if (crossing.length > 0) rows.set(day, Array.from(crossing, slot => slot ?? null));
    }
  }
  return { rows, covering };
}

/** `CalendarYear::BANDS` — the three floors a day's count is shaded by. */
const BANDS = [1, 3, 6];

/**
 * `CalendarYear::build()` — twelve Monday-first month grids with a count per
 * day (a bar counts on every day it covers), the busiest day, and the day the
 * keyboard starts on.
 */
/** @param firstDay The reader's first day of the week (plan D10). Defaults to Monday. */
export function buildYear(year: string, items: { start: string | null; due: string | null }[], today: string, locale: string, firstDay: 1 | 6 | 7 = 1) {
  const counts = new Map<string, number>();
  const jan1 = `${year}-01-01`;
  const last = `${year}-12-31`;
  for (const { start, due } of items) {
    if (!isDay(due)) continue;
    const from = isBar(start, due) ? (start! > jan1 ? start! : jan1) : due;
    const to = due < last ? due : last;
    for (let day = from; day <= to; day = addDays(day, 1)) if (day >= jan1) counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const months = Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, '0')}`;
    const cells: ({ day: number; key: string; label: string; count: number; level: number; today: boolean } | null)[] =
      Array.from({ length: daysBetween(weekStart(`${key}-01`, firstDay), `${key}-01`) }, () => null);
    for (let day = `${key}-01`; day.startsWith(key); day = addDays(day, 1)) {
      const count = counts.get(day) ?? 0;
      cells.push({
        day: Number(day.slice(8)), key: day, label: `${day.slice(8)}/${day.slice(5, 7)}/${year}`, count,
        level: BANDS.filter(floor => count >= floor).length, today: day === today,
      });
    }
    return { key, name: format(`${key}-01`, locale, { month: 'long' }), cells };
  });
  // The reader's own first day, then the next six in ISO order — never the Monday-first literal.
  const headerOrder = Array.from({ length: 7 }, (_, index) => (((firstDay - 1 + index) % 7) + 1));
  return {
    headers: headerOrder.map(iso => weekdayShortOf(iso, locale).slice(0, 2)),
    months,
    total: [...counts.values()].reduce((sum, count) => sum + count, 0),
    busiest: Math.max(0, ...counts.values()),
    focus: today.startsWith(year) ? today : jan1,
  };
}
