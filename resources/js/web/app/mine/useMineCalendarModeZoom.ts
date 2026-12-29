/**
 * Pinch between calendar modes — calendar-scroll plan, decision G, step 9.
 *
 * The ladder is year ↔ month ↔ week ↔ days ↔ day (§7 Z): pinching in (a
 * negative ctrl-wheel `deltaY`, or a Safari `scale` above 1) steps one mode
 * toward day, pinching out one toward year, landing on the date under the
 * pointer (`[data-mine-cal-day]`, a year cell, an agenda column), else on the
 * visible page's anchor. The step is the mode links' own `switchCalendarMode`
 * (POST, then a `preserveState` visit), so the page store re-seeds exactly as
 * it does for `w`/`m`.
 *
 * Month/week/year bind `useMineCalendarModeZoom` (ctrl-wheel only — a plain
 * scroll never switches mode, and a touch pinch is never taken). Day/days
 * have no second listener: `useMineAgendaZoom`'s `onPastEnd` calls
 * `mineCalendarZoom` when a pinch runs past its last hour rung.
 *
 * ⚠️ ONE STEP PER GESTURE, ACROSS A REMOUNT. A trackpad pinch is a burst of
 * ctrl-wheel events, and the rest of that burst lands on whichever host the
 * visit mounts next. So a step swallows every further ctrl-wheel (and Safari
 * `gesturechange`) at `window`, capture phase — module state, not a hook's —
 * until the visit has finished (`inertia:finish`), `MINE_CALENDAR_ZOOM_LOCK_MS`
 * have passed, the pointer has been quiet for `MINE_CALENDAR_ZOOM_QUIET_MS`,
 * and, for a Safari step, the fingers have lifted (`gestureend`: its `scale`
 * is cumulative, so any later `gesturechange` of that gesture is past the
 * threshold already). Never installed on `/plan`, which never steps a mode.
 *
 * Never while something else owns the input: a field has focus (a composer's
 * unsaved draft would be lost to the visit), a dialog, picker or popover is
 * open, the task panel has focus, or a drag is live — `mineCalendarBusy`,
 * the keyboard shortcuts' own guards.
 */

import { useEffect, useRef } from 'react';

import { dragging } from './calendarPages';
import { mineCalendarBusy } from './useMineCalendarKeys';

export type MineCalendarZoomMode = 'year' | 'month' | 'week' | 'days' | 'day';

const LADDER: readonly MineCalendarZoomMode[] = ['year', 'month', 'week', 'days', 'day'];

/** A pause this long ends a gesture. */
export const MINE_CALENDAR_ZOOM_QUIET_MS = 300;

/** A step holds the lock at least this long (plan, decision G). */
export const MINE_CALENDAR_ZOOM_LOCK_MS = 700;

/** |Σ deltaY| over one gesture that steps a mode — one mouse notch, a deliberate pinch. */
const WHEEL_SPAN = 100;

const DAY_SELECTOR = '[data-mine-cal-day], [data-mine-year-day], [data-mine-agenda-canvas], [data-mine-agenda-daycol], [data-mine-agenda-slot]';

/** The live lock: when it stepped, the last swallowed event, a Safari gesture still down, a visit in flight. */
let lock: { at: number; last: number; fingers: boolean; visiting: boolean } | null = null;

/** Whether the lock still holds — releasing it (and its listeners) once it does not. */
function locked(): boolean {
  if (lock === null) return false;

  const now = Date.now();

  if (lock.fingers || lock.visiting || now - lock.last < MINE_CALENDAR_ZOOM_QUIET_MS || now - lock.at < MINE_CALENDAR_ZOOM_LOCK_MS) return true;

  lock = null;
  window.removeEventListener('wheel', swallow, { capture: true });
  window.removeEventListener('gesturechange', swallow, { capture: true });
  window.removeEventListener('gestureend', lifted, { capture: true });
  document.removeEventListener('inertia:finish', landed);

  return false;
}

function swallow(event: Event): void {
  if ((event.type === 'wheel' && !(event as WheelEvent).ctrlKey) || !locked() || lock === null) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  lock.last = Date.now();
}

function lifted(): void {
  if (lock !== null) lock.fingers = false;
}

function landed(): void {
  if (lock !== null) lock.visiting = false;
}

/** The date under the pointer: a month/week day, a year cell, an agenda column. */
export function mineCalendarZoomDate(target: EventTarget | null): string | null {
  const cell = target instanceof Element ? target.closest(DAY_SELECTOR) : null;

  if (cell === null) return null;

  for (const name of ['data-mine-cal-day', 'data-mine-year-day', 'data-mine-agenda-canvas', 'data-mine-agenda-daycol', 'data-mine-agenda-slot']) {
    const value = cell.getAttribute(name);

    if (value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  }

  return null;
}

/** The window query for `mode` holding `ymd` — `CalendarWindow`'s own shapes; the server snaps a week. */
export function mineCalendarZoomQuery(mode: MineCalendarZoomMode, ymd: string, span: number): string {
  switch (mode) {
    case 'year':
      return `cal=year&year=${ymd.slice(0, 4)}`;
    case 'month':
      return `cal=month&month=${ymd.slice(0, 7)}`;
    case 'week':
      return `cal=week&week=${ymd}`;
    case 'days':
      return `cal=days&day=${ymd}&span=${span}`;
    default:
      return `cal=day&day=${ymd}`;
  }
}

export interface MineCalendarZoomOptions {
  /** Desktop switches synchronously, without an Inertia finish event. */
  waitsForVisit?: boolean;
  mode: string;
  /** The reader's days width, carried on every window. */
  span: number;
  /** The visible page's anchor, `Y-m-d` — where a pinch over no date lands. */
  anchor: () => string;
  /** `switchCalendarMode(mode, mineCalendarHref(page.url, query))`. */
  onZoom: (mode: MineCalendarZoomMode, query: string) => void;
}

/**
 * One rung of the mode ladder from `options.mode` — at most once per gesture,
 * never during a drag or while `mineCalendarBusy`. Returns whether it stepped.
 */
export function mineCalendarZoom(direction: 1 | -1, event: { target: EventTarget | null }, options: MineCalendarZoomOptions): boolean {
  const from = LADDER.indexOf(options.mode as MineCalendarZoomMode);
  const to = from < 0 ? undefined : LADDER[from + direction];

  if (locked() || to === undefined || dragging() || mineCalendarBusy(document.activeElement)) return false;

  const now = Date.now();

  lock = { at: now, last: now, fingers: 'scale' in event, visiting: options.waitsForVisit !== false };
  window.addEventListener('wheel', swallow, { capture: true, passive: false });
  window.addEventListener('gesturechange', swallow, { capture: true });
  window.addEventListener('gestureend', lifted, { capture: true });
  document.addEventListener('inertia:finish', landed);
  options.onZoom(to, mineCalendarZoomQuery(to, mineCalendarZoomDate(event.target) ?? options.anchor(), options.span));

  return true;
}

/**
 * Month/week/year: a non-passive ctrl-wheel listener on `scope`, plus
 * Safari's `gesture*` (its ctrl-wheel echo is ignored while `gesturing`).
 */
export function useMineCalendarModeZoom(scope: HTMLElement | null, options: MineCalendarZoomOptions): void {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (scope === null) return undefined;

    let sum = 0;
    let last = -Infinity;
    let gesturing = false;

    function onWheel(event: WheelEvent): void {
      if (!event.ctrlKey) return;

      event.preventDefault();

      if (gesturing) return;

      if (event.timeStamp - last > MINE_CALENDAR_ZOOM_QUIET_MS) sum = 0;

      last = event.timeStamp;
      const delta = event.deltaY * (event.deltaMode === 2 ? 100 : event.deltaMode === 1 ? 40 : 1);

      // One event this large is a mouse notch (Chrome at 150% page zoom sends ~67), never a pinch's trickle.
      sum += Math.abs(delta) >= 50 ? Math.sign(delta) * WHEEL_SPAN : delta;

      if (Math.abs(sum) >= WHEEL_SPAN && mineCalendarZoom(sum < 0 ? 1 : -1, event, latest.current)) sum = 0;
    }

    function onGestureStart(event: Event): void {
      event.preventDefault();
      gesturing = true;
    }

    function onGestureChange(event: Event): void {
      event.preventDefault();

      const scale = (event as unknown as { scale?: number }).scale ?? 1;

      if (scale > 1.25 || scale < 0.8) mineCalendarZoom(scale > 1 ? 1 : -1, event, latest.current);
    }

    function onGestureEnd(): void {
      gesturing = false;
    }

    scope.addEventListener('wheel', onWheel, { passive: false });
    scope.addEventListener('gesturestart', onGestureStart);
    scope.addEventListener('gesturechange', onGestureChange);
    scope.addEventListener('gestureend', onGestureEnd);

    return () => {
      scope.removeEventListener('wheel', onWheel);
      scope.removeEventListener('gesturestart', onGestureStart);
      scope.removeEventListener('gesturechange', onGestureChange);
      scope.removeEventListener('gestureend', onGestureEnd);
    };
  }, [scope]);
}
