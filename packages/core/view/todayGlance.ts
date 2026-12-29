/**
 * Today at a glance — what is next, where the free time starts and how much is left, from the
 * timeline rows the Today card already draws. Pure: `now` is minutes since midnight, the caller ticks.
 * Rows that have ended (or are done) count for nothing; meetings are busy but never "planned".
 */
import { gaps } from '../when/freeTime';
import { clampLength, minutesOf } from '../when/time';

export interface GlanceRow {
  type: string;
  title: string;
  time: string;
  minutes: number;
  done: boolean;
}

export interface TodayGlance {
  next: { title: string; inMinutes: number; running: boolean } | null;
  freeFrom: string | null;
  freeMinutes: number;
  plannedMinutes: number;
}

const OWN = new Set(['task', 'time_block']);
const face = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * One calendar meeting, one row: the same event can arrive from the server (Google or a subscribed feed) AND
 * from this device's own calendar. Event rows with the same normalised title, start and length collapse to the first;
 * tasks and time blocks are never touched. PHP twin: `HomeScreen::meetingChips()`.
 */
export function dedupeEvents<T extends GlanceRow>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (OWN.has(row.type)) return true;
    const key = `${row.title.trim().replace(/\s+/g, ' ').toLowerCase()}|${row.time}|${row.minutes || 60}`;
    return !seen.has(key) && !!seen.add(key);
  });
}

/** Sorted by start, the first not-yet-ended row marked `next`, capped at eight — the card's timeline. */
export function timelineRows<T extends GlanceRow & { next: boolean }>(rows: T[], now: number, overflow = 0) {
  const ordered = dedupeEvents(rows).sort((a, b) => (minutesOf(a.time) ?? 0) - (minutesOf(b.time) ?? 0) || a.title.localeCompare(b.title));
  const next = ordered.findIndex(row => {
    const start = minutesOf(row.time) ?? 0;
    return start + clampLength(row.minutes || 60, start) > now;
  });
  return {
    rows: ordered.slice(0, 8).map((row, index) => ({ ...row, next: index === next })),
    nowLineIndex: next >= 0 && next < 8 ? next : null,
    overflow: Math.max(0, ordered.length - 8) + overflow,
    overflowUpcoming: next >= 8,
  };
}

export function todayGlance(rows: GlanceRow[], now: number, hours: { start: string; end: string }): TodayGlance {
  const live = rows.flatMap(row => {
    if (row.done) return [];
    const start = minutesOf(row.time) ?? 0;
    const end = start + clampLength(row.minutes || 60, start);
    return end > now ? [{ row, start, end }] : [];
  }).sort((a, b) => a.start - b.start);
  const first = live[0];
  const free = gaps(Math.max(now, minutesOf(hours.start) ?? 0), minutesOf(hours.end) ?? 1440, live.map(({ start, end }): [number, number] => [start, end]));
  return {
    next: first ? { title: first.row.title, inMinutes: Math.max(0, first.start - now), running: first.start <= now } : null,
    freeFrom: free[0] ? face(free[0][0]) : null,
    freeMinutes: free.reduce((sum, [from, until]) => sum + until - from, 0),
    plannedMinutes: live.filter(({ row }) => OWN.has(row.type)).reduce((sum, { start, end }) => sum + end - Math.max(start, now), 0),
  };
}
