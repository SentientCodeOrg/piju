/**
 * How wide a day is drawn on `/mine`'s timeline, and keeping your place while
 * it changes.
 *
 * Ports `resources/js/app/timeline-zoom.js` (386 lines) and the two functions
 * of `resources/js/app/timeline-scroll.js` (93) the zoom spends
 * (`frozenWidth`, `scrollTarget`), both read in full. Neither file is edited
 * or loaded here: `resources/js/pages/app-my-tasks-4.js` still runs that exact
 * trio against `.tasks-gantt` for the Blade `/mine` timeline, which is what a
 * reader gets while `config('tasks.react_mine')` is off. `app-space-8.js` ran
 * it too until the board flipped (work surfaces page 12) and that entry was
 * deleted; the vanilla copy now retires with the My tasks fallback, not with
 * the board.
 *
 * ⚠️ THE LADDER IS THE SERVER'S, AND IT NOW EXISTS THREE TIMES.
 * `App\Services\TimelineWindow::ZOOM_STEPS` (`TimelineWindow.php:66-69`) holds
 * it, the Blade view writes the middle rung as the natural width,
 * `timeline-zoom.js:55-58` carries the same numbers so the browser can climb
 * without asking — and this file is the third copy, for the React chart.
 * `tests/js/tasks-timeline.test.mjs:46-71` pins the second against the PHP by
 * reading the PHP source as text; this file's own suite does the same, for
 * the same reason its comment gives: *"a ladder that exists twice is a ladder
 * that comes to have two shapes."* Do not change the numbers here without
 * changing them there.
 *
 * ⚠️ THE ARITHMETIC THAT IS NOT ABOUT A LADDER IS IMPORTED, NOT WRITTEN AGAIN
 * — `dev-docs/2026-09-09-pijuapp-my-tasks.md` §6.5, which names this file:
 * *"`useMineAgendaZoom.ts:197-362`'s four ladder-agnostic functions are
 * imported by a `useMineTimelineZoom` that adds only the day/week ladder,
 * `fillWidth` and an X-axis anchor."* `mineAgendaClampStep`,
 * `mineAgendaKeepAnchored` and `mineAgendaBindPinch` are imported below
 * (`mineAgendaPinchRungs`, the fourth, is what `mineAgendaBindPinch` spends
 * internally — importing it here as well would be a binding nothing calls).
 * Their `mineAgenda*` names are kept exactly as that file exports them, so
 * nobody reading this one can mistake a shared function for a local copy.
 *
 * ⚠️ THE POINT IS AN X HERE, and it is the one real difference between the
 * two zooms — `timeline-zoom.js:317-320`: *"the agenda scales down the page
 * and holds a clientY, the chart scales across it and holds a clientX,
 * measured against the scroller the days live in rather than the window."*
 * The anchor arithmetic itself is axis-agnostic, which is why
 * `mineAgendaKeepAnchored` serves both unchanged.
 *
 * ⚠️ EXCEPT AT THE TOP, WHERE THE WINDOW HAS THE LAST WORD —
 * `timeline-zoom.js:17-22`. A chart of three weeks is 64px a day at the
 * widest rung and still ends a third of the way across a laptop; the last
 * rung is therefore the wider of the ladder's own number and the width that
 * makes the chart end exactly at the right edge. `mineTimelineFillWidth()`
 * has no analogue in the agenda hook at all.
 *
 * ⚠️ NO CSS CUSTOM PROPERTY IS WRITTEN, AND THAT IS THE ONE STRUCTURAL
 * DIVERGENCE FROM VANILLA. `timeline-zoom.js:256` sets `--gantt-col-w` on the
 * grid and that alone re-lays every bar, header cell and the today line,
 * because a Blade chart is one CSS grid whose tracks name the property. A
 * React chart draws its tracks from a NUMBER — `columnWidthPx` below, the
 * same role `useMineAgendaZoom`'s `hourHeightPx` already plays — and a hook
 * that also wrote the property would be a second source of truth for the same
 * width. ⚠️ WHICH MOVES THE ANCHOR ONE TICK LATER, deliberately.
 * `timeline-zoom.js:277-281` reads `scroller.scrollWidth` back *"not
 * computed"* immediately after its own synchronous write, because the browser
 * has already re-laid the grid by then and its answer *"includes the borders
 * and the min-content floor that a column count times a width does not"*. In
 * React the new width reaches the DOM through a RENDER, so that read-back is
 * only honest AFTER it: `apply()` snapshots the before-geometry and hands it
 * to a `useLayoutEffect` that runs once the grid has been committed at the
 * new width, reads the real `scrollWidth` there, and scrolls. Same two
 * measurements, same order, one commit apart — and never a computed content
 * width, which is the approximation vanilla explicitly refuses.
 *
 * ⚠️ THE FROZEN RUN IS MEASURED EVERY TIME, NEVER CARRIED —
 * `timeline-zoom.js:180-200` and `timeline-scroll.js:45-49`: `--gantt-name-w`
 * is a token the phone query overrides (`gantt.css:285-297`), and the Gantt
 * adds a track per column the reader kept. `mineTimelineFrozenWidth()` in
 * `./timelineDrag` is the one measurement all three of this stage's modules
 * spend (the drag turns a pointer into a day with it, the detail switch
 * decides there is room for a chart with it, and the fill shares out what is
 * left of the scroller with it) — one function, three callers, exactly as
 * `window.TasksTimeline.frozenWidth` is one measurement for both charts
 * today. It lives in `timelineDrag.ts` because that is this stage's
 * React-free module and the only one that must not import React; vanilla
 * keeps it in `timeline-scroll.js`, which no file in this round replaces
 * whole.
 *
 * ⚠️ REMEMBERED PER READER, PER SPACE, IN THE BROWSER, AND THE KEY IS
 * BYTE-IDENTICAL TO BLADE'S. `timeline-zoom.js:173-175`:
 * `'app.timeline.zoom.' + (window.TASKS_SPACE_ID || 'mine')`. On `/mine` that
 * global IS `MineCommonProps.rememberSpaceId` — `useMineCalendarCreate.ts:44-54`
 * already documents the substitution, cross-checked against
 * `MyTasksController.php:764` — so `spaceId` is a REQUIRED option here and
 * this hook invents no second way to reach it. A port that keys its own
 * bucket silently forgets the zoom of every reader who ever set one.
 *
 * ⚠️ WHAT THE ARROWS NEED IS A PROP, NOT A CALL. `timeline-zoom.js:266-268`
 * calls `TasksGanttDeps.redraw()` after every width change because an arrow is
 * a path between two measured boxes and both have just moved. This hook calls
 * nothing: it publishes `columnWidthPx`, and the arrows component re-measures
 * when that prop changes — which `stage5-explore-engine.md` §3 asks for by
 * name (*"arrows always read current layout on their own mount/update, never
 * rely on being told"*), because vanilla's own first `redraw()` call is a
 * guaranteed no-op of load order.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { mineAgendaBindPinch, mineAgendaClampStep, mineAgendaKeepAnchored } from './useMineAgendaZoom';
import {
  MINE_TIMELINE_SCROLL_SELECTOR,
  MINE_TIMELINE_TODAY_SELECTOR,
  MINE_TIMELINE_GRID_SELECTOR,
  mineTimelineFrozenWidth,
} from './timelineDrag';

/**
 * The rungs, by unit — `TimelineWindow::ZOOM_STEPS`, and
 * `timeline-zoom.js:55-58`'s own copy of it. A week column starts wider and
 * has further to shrink before "23/08" stops fitting, so the two units do not
 * share a ladder.
 */
export const MINE_TIMELINE_ZOOM_STEPS = {
  day: [14, 20, 30, 44, 64],
  week: [26, 34, 46, 66, 92],
} as const;

/** The rung the server draws unasked — `TimelineWindow::ZOOM_DEFAULT`. */
export const MINE_TIMELINE_ZOOM_DEFAULT_STEP = 2;

/** Where the choice is kept, per board — `timeline-zoom.js:74`. Do not change. */
export const MINE_TIMELINE_ZOOM_KEY_PREFIX = 'app.timeline.zoom.';

/**
 * The bucket a board's remembered choice lives in —
 * `KEY_PREFIX + (window.TASKS_SPACE_ID || 'mine')`, with `||`'s own falsy
 * reading kept: `'mine'` is *"the fallback for a page that draws this chart
 * without declaring one at all, which is a bucket shared rather than a
 * preference silently written to whichever board was last open"*
 * (`timeline-zoom.js:63-73`).
 */
export function mineTimelineStorageBucket(spaceId: number | string | null | undefined): string {
  return spaceId === null || spaceId === undefined || spaceId === 0 || spaceId === '' ? 'mine' : String(spaceId);
}

/** This board's zoom key. See {@link mineTimelineStorageBucket}. */
export function mineTimelineZoomKey(spaceId: number | string | null | undefined): string {
  return MINE_TIMELINE_ZOOM_KEY_PREFIX + mineTimelineStorageBucket(spaceId);
}

/** The ladder a unit climbs — an unknown unit reads as days, `timeline-zoom.js:95`'s own fallback. */
export function mineTimelineLadder(unit: 'day' | 'week'): readonly number[] {
  return MINE_TIMELINE_ZOOM_STEPS[unit] ?? MINE_TIMELINE_ZOOM_STEPS.day;
}

/** Which rung a step lands on, whatever it was asked for — `timeline-zoom.js:83-85`, over the shared, ladder-agnostic clamp. */
export function mineTimelineClampStep(unit: 'day' | 'week', step: number | string): number {
  return mineAgendaClampStep(mineTimelineLadder(unit), step, MINE_TIMELINE_ZOOM_DEFAULT_STEP);
}

/** How wide one column is at a step, before the window is consulted — `timeline-zoom.js:94-98`. */
export function mineTimelineWidthAt(unit: 'day' | 'week', step: number): number {
  return mineTimelineLadder(unit)[mineTimelineClampStep(unit, step)];
}

/**
 * The width that leaves no gap: what one column must be for the chart to end
 * exactly at the scroller's right edge — `timeline-zoom.js:122-128`, ported
 * verbatim.
 *
 * ⚠️ THE NAME COLUMN IS NOT PART OF THE CHART — it is sticky, its width never
 * changes, and the room the columns share is what is left after it. ⚠️
 * FLOORED, *"so the last pixel of rounding leaves a sliver of background
 * rather than a horizontal scrollbar on a chart that was meant to fit"*. It
 * is allowed to answer narrower than the ladder's top rung; the caller takes
 * the larger of the two.
 */
export function mineTimelineFillWidth(viewport: number, nameWidth: number, columns: number): number {
  if (!(columns > 0)) {
    return 0;
  }

  return Math.max(0, Math.floor((viewport - nameWidth) / columns));
}

/**
 * How wide a column is drawn at a step, once the window has had its say —
 * `timeline-zoom.js:218-226`.
 *
 * ⚠️ ONLY THE TOP RUNG STRETCHES: every step below it is the ladder's own
 * number, so the natural chart is the chart this product has always drawn and
 * *"all the way out" is the one that means "use the screen"*. `fixed` is the
 * frozen run, measured by the caller — vanilla passes it in for the same
 * reason, *"measuring it again here was a second forced layout per press and
 * per frame of a window drag"*.
 */
export function mineTimelineDrawnWidth(unit: 'day' | 'week', at: number, viewport: number, fixed: number, columns: number): number {
  const ladder = mineTimelineLadder(unit);
  const rung = mineTimelineClampStep(unit, at);
  const width = ladder[rung];

  if (rung < ladder.length - 1) {
    return width;
  }

  return Math.max(width, mineTimelineFillWidth(viewport, fixed, columns));
}

/**
 * Where to scroll so the today marker sits about a third into the CALENDAR —
 * `timeline-scroll.js:35-40`, ported verbatim.
 *
 * ⚠️ A THIRD OF THE CALENDAR, NOT A THIRD OF THE SCROLLER, and the difference
 * is a whole feature: *"The frozen columns are painted OVER the chart… a
 * third of the scroller is inside them on any chart with more than a name
 * column. Measured on the Gantt with five columns kept: today landed behind
 * the grid and the chart opened five days late."*
 */
export function mineTimelineScrollTarget(markerLeft: number, viewportWidth: number, maxScroll: number, frozenWidth: number): number {
  const frozen = Math.max(0, Math.min(viewportWidth, frozenWidth || 0));
  const calendar = Math.max(0, viewportWidth - frozen);

  return Math.max(0, Math.min(maxScroll, Math.round(markerLeft - frozen - calendar / 3)));
}

/**
 * What was stored, if anything readable — `zoom-stepper.js:271-279`'s own
 * `stored()`, keyed and laddered per call because this chart has two ladders
 * and one bucket per board (`useMineAgendaZoom`'s own `mineAgendaStoredStep`
 * bakes in its single key and cannot serve here). `null` — not the fallback —
 * means nothing is stored or storage threw; the caller then draws what the
 * server sent.
 */
export function mineTimelineStoredStep(spaceId: number | string | null | undefined, unit: 'day' | 'week'): number | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }

    const raw = window.localStorage.getItem(mineTimelineZoomKey(spaceId));

    return raw === null ? null : mineTimelineClampStep(unit, raw);
  } catch {
    // Safari in private mode throws rather than answering, and a chart that
    // will not draw because it could not read a preference is worse than a
    // chart at its natural width.
    return null;
  }
}

/** Keep the choice, if the browser will have it — `zoom-stepper.js:288-295`. */
export function mineTimelineRememberStep(spaceId: number | string | null | undefined, value: number): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    window.localStorage.setItem(mineTimelineZoomKey(spaceId), String(value));
  } catch {
    // A browser that will not remember is a browser that will not remember;
    // the chart is still zoomed for as long as the page is open.
  }
}

export interface UseMineTimelineZoomOptions {
  /** `MineCommonProps.rememberSpaceId` — the localStorage bucket, REQUIRED. See this file's own top docblock. */
  spaceId: number | string;
  /** `MineTimelineWindow.unit` — which ladder this chart climbs. */
  unit: 'day' | 'week';
  /** `MineTimelineWindow.columns` — how many day/week columns the window draws. Only the top rung spends it, and it must be the CURRENT count: a drag that moves a task into next quarter re-lays the window. */
  columns: number;
  /**
   * Whether the chart is drawn in full — `useMineTimelineDetail`'s own `full`.
   * REQUIRED, and the reason is a gap in the vanilla: folding the field
   * columns widens the calendar by the width they were taking, and
   * `gantt-detail.js` never tells the zoom, so a chart at the top rung stayed
   * at a fill width computed for the unfolded frozen run until the next
   * resize. Handing it here re-fills on the commit that folds them.
   */
  detailFull: boolean;
}

export interface UseMineTimelineZoomResult {
  /**
   * What ONE column is drawn at, in pixels — the ladder's rung, or the fill
   * width at the top one. The chart's tracks and `timelineDrag.ts`'s own
   * `MineTimelineChart.columnWidthPx` both take this number; it is the single
   * source of truth for the width, which is why no CSS custom property is
   * written (see this file's own top docblock).
   */
  columnWidthPx: number;
  /** The ladder index in force, 0-4. Nothing renders a numeral — `zoom-stepper.js`'s own "the range is the only readout" rule. */
  step: number;
  /** `step <= 0` — wire straight to the zoom-out button's `disabled`, which is what `stepper.refresh()` does to Blade's. */
  zoomOutDisabled: boolean;
  /** `step >= ladder.length - 1`. */
  zoomInDisabled: boolean;
  /** One rung out, anchored on the viewport's middle — the only honest guess for a button press. */
  zoomOut: () => void;
  /** One rung in, anchored on the viewport's middle. */
  zoomIn: () => void;
}

/** The scroller, found fresh — never cached across a render, `useMineAgendaZoom`'s own discipline. */
function scrollerEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(MINE_TIMELINE_SCROLL_SELECTOR);
}

/** The chart root, found fresh. */
function gridEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(MINE_TIMELINE_GRID_SELECTOR);
}

/**
 * The pinch's own anchor point.
 *
 * ⚠️ THE SHARED BINDER DECLARES ITS CALLBACK'S EVENT AS `{clientY: number}`,
 * because the agenda is the axis it was written for, and a function parameter
 * is contravariant: a callback asking for `{clientX: number}` would not be
 * assignable to it (`rnw-textinput-overwrites-onkeydown`'s own lesson — *"a
 * callback param must be a SUPERtype of the DOM event"*). Both events that
 * reach it carry an x all the same — one is a real `WheelEvent`, the other
 * Safari's `GestureEvent`, which extends `MouseEvent` — so the x is read here
 * defensively rather than the binder being widened, because
 * `useMineAgendaZoom.ts` is not this batch's file to edit. An x that is not
 * there answers `undefined`, and `mineAgendaKeepAnchored` then holds the
 * viewport's middle, which is exactly what a button press does.
 */
function pinchClientX(event: { clientY: number }): number | undefined {
  const x = (event as { clientX?: unknown }).clientX;

  return typeof x === 'number' && isFinite(x) ? x : undefined;
}

/** What `apply()` measured before the width changed, waiting for the commit that draws it. */
interface PendingAnchor {
  left: number;
  viewport: number;
  fixed: number;
  content: number;
  at?: number;
}

/**
 * The timeline's column-width zoom. Call once per mounted timeline screen.
 */
export function useMineTimelineZoom(options: UseMineTimelineZoomOptions): UseMineTimelineZoomResult {
  const { spaceId, unit, columns, detailFull } = options;
  const ladder = mineTimelineLadder(unit);

  const [step, setStep] = useState<number>(MINE_TIMELINE_ZOOM_DEFAULT_STEP);
  const [columnWidthPx, setColumnWidthPx] = useState<number>(() => mineTimelineWidthAt(unit, MINE_TIMELINE_ZOOM_DEFAULT_STEP));

  // The latest of each, for the closures (the resize listener, the pinch
  // callback) that must never read a value captured at bind time —
  // `useMineAgendaZoom`'s own `stepRef`.
  const stepRef = useRef(step);
  const unitRef = useRef(unit);
  const columnsRef = useRef(columns);
  const spaceIdRef = useRef(spaceId);

  unitRef.current = unit;
  columnsRef.current = columns;
  spaceIdRef.current = spaceId;

  /** The geometry `apply()` measured, spent by the layout effect below once the new width is on screen. */
  const pendingAnchor = useRef<PendingAnchor | null>(null);

  /** Whether the opening sequence still owes `timeline-scroll.js`'s aim at today, re-run at the new width. */
  const pendingReaim = useRef(false);

  /** Bumped by every `apply()`, so the layout effect runs even when the width itself did not change. */
  const [tick, setTick] = useState(0);

  /**
   * Draw the chart at a step, keeping the reader's place —
   * `timeline-zoom.js:241-293`'s own `apply()`, in the same order: guard,
   * snapshot the geometry, choose the width, publish it. The scroll half
   * happens in the layout effect below; see this file's own top docblock.
   *
   * ⚠️ THE GUARD IS `wanted === step && anchor`, NOT JUST EQUALITY — a resize
   * and a fold both call this with the CURRENT step and `anchor: false`
   * precisely to redo the fill against a viewport or a frozen run that has
   * changed under it.
   */
  function apply(next: number, anchor: boolean, at?: number): void {
    const nowUnit = unitRef.current;
    const wanted = mineTimelineClampStep(nowUnit, next);

    if (wanted === stepRef.current && anchor) {
      return;
    }

    const scroller = scrollerEl();
    const grid = gridEl();
    const fixed = grid === null ? 0 : mineTimelineFrozenWidth(grid) ?? 0;
    const before: PendingAnchor = {
      left: scroller?.scrollLeft ?? 0,
      viewport: scroller?.clientWidth ?? 0,
      fixed,
      content: scroller?.scrollWidth ?? 0,
      // ⚠️ CLAMPED INTO THE VIEWPORT — `timeline-zoom.js:282-288`: a pinch's
      // pointer can be over the name column or past the chart's right edge,
      // and *"a point outside it is an anchor the reader is not looking at,
      // and it scrolls the days away from them rather than under them."*
      at: typeof at === 'number' ? Math.max(0, Math.min(scroller?.clientWidth ?? 0, at)) : undefined,
    };

    stepRef.current = wanted;

    if (anchor) {
      pendingAnchor.current = before;
    }

    setStep(wanted);
    setColumnWidthPx(mineTimelineDrawnWidth(nowUnit, wanted, before.viewport, fixed, columnsRef.current));
    setTick((was) => was + 1);
  }

  /** `timeline-zoom.js:300-309`'s own `nudge()`. `by` is a rung COUNT, not a direction: a fast pinch earns more than one at a time. */
  function nudge(by: number, at?: number): void {
    const next = mineTimelineClampStep(unitRef.current, stepRef.current + by);

    if (next === stepRef.current) {
      return;
    }

    apply(next, true, at);
    mineTimelineRememberStep(spaceIdRef.current, next);
  }

  // ── The scroll half of `apply()`, one commit later. Reads the REAL
  // `scrollWidth` the browser has just laid out at the new column width — the
  // read-back `timeline-zoom.js:277-281` insists on, which a computed
  // `columns × width` cannot answer because it knows nothing of borders or
  // the grid's own min-content floor.
  useLayoutEffect(() => {
    const held = pendingAnchor.current;
    const reaim = pendingReaim.current;

    pendingAnchor.current = null;
    pendingReaim.current = false;

    if (!reaim && held === null) {
      return;
    }

    const scroller = scrollerEl();

    if (scroller === null) {
      return;
    }

    if (held !== null) {
      scroller.scrollLeft = mineAgendaKeepAnchored(held.left, held.viewport, held.fixed, held.content, scroller.scrollWidth, held.at);
    }

    if (!reaim) {
      return;
    }

    // ⚠️ AND THE OPENING IS RE-RUN AT THE NEW WIDTH, because the offset
    // `timeline-scroll.js` computed was in the old one
    // (`timeline-zoom.js:365-382`). Guarded: a chart with no today marker —
    // a finished project, or one that has not started — was never scrolled in
    // the first place.
    const grid = gridEl();
    const marker = scroller.querySelector(MINE_TIMELINE_TODAY_SELECTOR);

    if (grid === null || marker === null) {
      return;
    }

    // The marker's offset within the scrolling CONTENT — `marker.offsetLeft`'s
    // own meaning, read off the two rects instead so it does not depend on
    // which ancestor happens to be positioned in a React chart.
    const markerLeft = marker.getBoundingClientRect().left - grid.getBoundingClientRect().left;

    scroller.scrollLeft = mineTimelineScrollTarget(
      markerLeft,
      scroller.clientWidth,
      scroller.scrollWidth - scroller.clientWidth,
      // ⚠️ THE SAME FOURTH ARGUMENT `timeline-scroll.js` PASSES — handing the
      // re-aim a different idea of where the calendar starts would make the
      // two disagree by the width of the frozen grid.
      mineTimelineFrozenWidth(grid) ?? 0
    );
  }, [tick]);

  // ── Mount: the opening sequence, `timeline-zoom.js:346-383`.
  //
  // ⚠️ TWO REASONS TO REDRAW ON LOAD, AND ONE PATH FOR BOTH. The obvious one
  // is a remembered step the server did not draw. The other is the top rung,
  // whose width is not the ladder's number but the window's — the server
  // cannot know the viewport, so a chart that opens there has a fill to
  // compute even though nothing changed. Written as an `else if` the second
  // case silently skipped the re-aim, which `tests/js/tasks-timeline.test.mjs:
  // 221-236` pins as a single `if`.
  //
  // ⚠️ `useLayoutEffect`, NOT `useEffect` — `useMineAgendaZoom`'s own L39 /
  // seams review #9: a passive effect runs after the browser has painted, so
  // the chart would be drawn once at the server's width and again one frame
  // later at the reader's.
  //
  // ⚠️ AND THE STORED STEP IS APPLIED WITHOUT ANCHORING: there is no "before"
  // to preserve on the first paint, and re-aiming at the middle of a viewport
  // would undo the aim at today this effect then re-runs itself.
  useLayoutEffect(() => {
    const remembered = mineTimelineStoredStep(spaceIdRef.current, unitRef.current);
    const opening = remembered ?? stepRef.current;

    if (opening !== stepRef.current || opening === mineTimelineLadder(unitRef.current).length - 1) {
      pendingReaim.current = true;
      apply(opening, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── The window's own width changed, or the chart's shape did.
  //
  // ⚠️ ONLY THE TOP RUNG CARES ABOUT A RESIZE — `timeline-zoom.js:325-344`:
  // *"the ladder's own numbers do not care how wide the laptop is, and
  // re-applying them would be a scroll thrown away for nothing."* rAF-gated,
  // because a drag of a window edge fires this by the dozen and each one
  // re-lays the grid. (`useMineAgendaZoom` had to drop the equivalent
  // bail-out because ITS ladder is a factor on a breakpoint-dependent base;
  // this ladder is pixels, so the vanilla rule stands.)
  useEffect(() => {
    let pending = false;
    let rafId: number | null = null;

    function onResize(): void {
      if (stepRef.current < mineTimelineLadder(unitRef.current).length - 1 || pending) {
        return;
      }

      pending = true;
      rafId = window.requestAnimationFrame(() => {
        pending = false;
        apply(stepRef.current, false);
      });
    }

    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── The columns folded, the window changed under a write, or the unit
  // flipped between day and week. All three change what the top rung's fill
  // has to share out, and the last changes which ladder the step is even on.
  // Skipped on the very first commit, where the opening sequence above owns
  // the width.
  const settled = useRef(false);

  useLayoutEffect(() => {
    if (!settled.current) {
      settled.current = true;

      return;
    }

    apply(stepRef.current, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailFull, columns, unit]);

  // ── The pinch, bound to the SCROLLER and anchored on an x —
  // `timeline-zoom.js:321-323`. `mineAgendaBindPinch` is the shared binder;
  // what is local is the axis. See `pinchClientX()` above.
  useEffect(() => {
    const scroller = scrollerEl();

    if (scroller === null) {
      return undefined;
    }

    return mineAgendaBindPinch(scroller, (rungs, event) => {
      const x = pinchClientX(event);

      nudge(rungs, x === undefined ? undefined : x - scroller.getBoundingClientRect().left);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    columnWidthPx,
    step,
    zoomOutDisabled: step <= 0,
    zoomInDisabled: step >= ladder.length - 1,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    zoomOut: useCallback(() => nudge(-1), []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    zoomIn: useCallback(() => nudge(1), []),
  };
}
