/**
 * `/mine`'s timeline — a Gantt bar's own five gestures: drag the body and
 * both dates move together, drag the `start` grip and the start moves, drag
 * the `end` grip and the deadline does, `Shift`+Arrow moves the whole bar,
 * `Alt`+Arrow moves its due end.
 *
 * Ports `resources/js/app/gantt-drag.js` (541 lines), read in full. That
 * file is NOT edited, imported or loaded here: `resources/js/pages/
 * app-my-tasks-4.js` still loads it unchanged for the Blade `/mine` timeline
 * (`app-space-8.js` did too, until the board flipped at work surfaces page 12
 * and that entry was deleted), and `resources/js/app` is excluded from this
 * program (`allowJs: false`).
 *
 * ⚠️ ONE DATE IS ENOUGH, AND IT IS THE WHOLE REASON THIS FILE EXISTS RATHER
 * THAN A CALL INTO `spanDrag.ts`. `gantt-drag.js:170-178`: *"ONE DATE IS
 * ENOUGH, and requiring both was wrong. On the calendar a task with a
 * deadline and no start is a CHIP — a different element with a different
 * engine — so `.is-span` there means 'has both' by construction. This chart
 * has no such split: TimelineWindow::bar() draws a one-date task as a
 * one-day bar like any other, and demanding a pair here made most of a board
 * undraggable for a reason nothing on screen explained."* `spanDrag.ts:705`
 * requires both dates to arm and `:639` sends both unconditionally, so
 * reusing its commit path would make most bars undraggable and invent a date
 * on every bar it did arm. `mineTimelineMayMove()`/`mineTimelineSpanOf()`/
 * `mineTimelineForWire()` below are `gantt-drag.js:168-240` ported
 * faithfully; `spanDrag.ts` is neither imported nor edited.
 *
 * ⚠️ THE ARITHMETIC IS IMPORTED, NEVER RE-COPIED —
 * `dev-docs/2026-09-09-pijuapp-my-tasks.md` §6.5: *"Reuse, decided: import
 * the rule, never write a third copy."* `span-dates.js`'s nine pure
 * functions live in `resources/js/ui/app/mine/spanRules.ts` (Tier A) and are
 * imported below. What is NOT shared is the gating and the payload shaping,
 * for the reason above — that file's own docblock says so.
 *
 * ⚠️ A HIT-TEST NOWHERE. `gantt-drag.js:12-18`: the calendar asks
 * `elementFromPoint` which day cell is under the pointer because its days are
 * boxes; *"this chart's days are TRACKS in a grid — there is no element in a
 * bar's row to hit — so a pointer's x is turned into a date by arithmetic"*.
 * `mineTimelineColumnAt()` is `gantt-drag.js:93-99` verbatim, including its
 * clamp at zero (returning `null` over the frozen columns *"would freeze the
 * preview under the reader's hand for the whole width of the frozen
 * columns"*), and `dayAt()` keeps the clamp at the window's LAST column too.
 *
 * ⚠️ WHERE THE MEASUREMENT MOVED, AND WHY. Vanilla divides by
 * `getComputedStyle(grid)['--gantt-col-w']` and adds
 * `TasksTimeline.frozenWidth(grid)`, a sum over the first `data-gantt-labels`
 * children of one flat CSS grid. A React chart has neither: the column width
 * is `useMineTimelineZoom()`'s own published `columnWidthPx` — the very
 * number the grid draws its tracks from — and it arrives here as a REQUIRED
 * field of `MineTimelineChart`, refreshed on every render like the handlers
 * beside it. There is no default: `gantt.css:46`'s `30px` is the middle rung
 * of the DAY ladder only, and a silently-wrong default is this project's most
 * repeated defect. The FROZEN run is still measured, live, on every gesture —
 * `mineTimelineFrozenWidth()` below — because it is not a number any caller
 * has: `gantt.css:285-297` narrows it under `(max-width: 640px)`, and the
 * detail switch collapses the field columns to zero width
 * (`gantt-detail.js:151`, `gantt.css:575`). A frozen width cached at arm time
 * is a chart that writes the wrong day the first time the reader folds its
 * columns.
 *
 * ⚠️ A BAR NEVER MOVES BY A DOM REORDER, so `web/drag/engine.ts`'s `insertBefore`
 * direct-child trap cannot apply here and nothing below defends against it —
 * `gantt-drag.js` never calls `TasksDrag.enable()`, and §6.5 retires the
 * hazard for this slice by name. What vanilla does instead is rewrite the
 * bar's own `style.gridColumn` (`:297-318`). This file does not do that
 * either: it REPORTS the candidate pair through `onBarMoving()` and the host
 * paints, exactly as `spanDrag.ts` reports and `CalendarHost.tsx` paints.
 * ⚠️ WHICH MAKES ONE THING THE HOST'S OWN CONTRACT: paint the candidate by
 * restyling the SAME bar node — never by re-keying or remounting it. Vanilla
 * moves one unmoved node, so `setPointerCapture` survives a whole gesture;
 * `spanDrag.ts` had to grow `reacquireBar()` (drag review #3) precisely
 * because the calendar's own repaint unmounts the node mid-gesture. There is
 * no `reacquireBar()` here, deliberately, and a host that remounts the bar on
 * every previewed day would need one.
 *
 * ⚠️ THE BAR-PLACEMENT ARITHMETIC IS NOT IN THIS FILE, AND THAT IS
 * DELIBERATE. `gantt-drag.js:62-76`'s `columnFor()`/`spanColumns()` exist
 * there only to draw the preview — the *"second copy of one line of
 * arithmetic"* its own header admits to, pinned against
 * `TimelineWindow::labelOffset()` by `tests/js/tasks-gantt-drag.test.mjs:41-46`.
 * A React chart places every bar from that same rule on every render, in the
 * Tier A grid, so a copy here would be a FOURTH. This file needs only the
 * inverse (a pixel to a day), which the grid has no use for. Wherever the
 * placement rule lands in Tier A it still owes the PHP-pinning test that
 * `tests/js` file holds today.
 *
 * ⚠️ MOUSE ONLY, DOUBLE-ENFORCED, AND IT IS A SETTLED PRODUCT DECISION —
 * `gantt-drag.js:25-28`: *"three finger handles, a 300ms hold and a refused
 * pan did not work on a phone, and dropping it was the call rather than a
 * fourth attempt. On a touch screen a bar opens the drawer, where the two
 * dates are fields."* `draggableBy()` below refuses every `pointerType` but
 * `'mouse'`; `gantt.css:622-624` hides the grips entirely under
 * `(pointer: coarse)`, and the React chart owes the same rule — an
 * interaction gate without the visual gate is a grip that does nothing.
 *
 * ⚠️ OPTIMISTIC, AND A REFUSAL PUTS IT BACK. Matched from
 * `gantt-drag.js:327-367`: the bar sits where the reader dropped it while the
 * write is in flight (`onBarMoving` is fired once more with the pair, right
 * before the POST); a refusal AND a network failure take the same path —
 * vanilla's one `.catch()` — clearing the preview, reporting the ORIGINAL
 * pair through `onBarRefused` and raising a `danger` toast. ⚠️ NO OFFLINE
 * QUEUE, because vanilla has none: it is a bare `fetch`, and this file
 * deliberately does NOT send `X-Offline-Queue: '1'`, which is the only header
 * `offline-outbox.js` holds a write for. The `queued` branch below is not
 * dead code for all that — any interceptor can still answer the fabricated
 * `202 {queued:true}` `write.ts` reads — and it must not be mistaken for a
 * landed write.
 *
 * ⚠️ ON SUCCESS THE WHOLE VIEW IS ASKED FOR AGAIN, NOT THIS BAR —
 * `gantt-drag.js:30-36`: *"a date moved outside the window CHANGES THE
 * WINDOW — TimelineWindow computes the span from the tasks, so a task dragged
 * into next quarter re-lays every column, every header cell and the today
 * line. Patching one bar would leave a chart that is right about the task and
 * wrong about itself."* Vanilla calls `TasksViewRefresh.redrawOrReload()`;
 * the React answer is the host's own partial Inertia `visit()` with `only`
 * (`BoardHost.tsx:646-655`'s `redraw()`), never `router.reload()` — this file
 * imports no router, reports `onBarMoved` and lets the host decide.
 *
 * ⚠️ NO CLICK-SWALLOW, MATCHING VANILLA, AND IT IS A QUESTION RATHER THAN A
 * DECISION. `gantt-drag.js` binds no `'click'` listener at all (seven
 * listeners, zero clicks — `stage5-explore-drag.md` §2 confirms by absence),
 * and its own `release()` comment only promises the click through *"for the
 * unmoved case"*. `spanDrag.ts:814-826` and `agendaDrag.ts:963-991` both
 * treat swallowing the click after a REAL drag as load-bearing and cite the
 * bug reports for omitting it. The map raises this as a parity question for
 * the user rather than a code reading, so nothing is swallowed here and the
 * batch report carries the question; `agendaDrag.ts`'s window+capture
 * listener is the pattern if the answer is "add it".
 *
 * ⚠️ NEW DOM MARKERS THIS ENGINE NEEDS — declared here, and in the batch
 * report, because there is no stage 5 contract §0 to add them to. Every one
 * has a direct Blade twin:
 *   - `[data-mine-timeline-grid]` — the chart root, the node the host arms
 *     this engine on (`.tasks-gantt`).
 *   - `[data-mine-timeline-calendar]` — the first DAY column's own cell, or
 *     any element whose left edge is where the calendar begins. Its rect is
 *     how the frozen run is measured; see `mineTimelineFrozenWidth()`.
 *   - `[data-mine-timeline-bar][data-task-id]` with the bare, already
 *     cross-cutting `data-can-edit`, `data-start`, `data-due`
 *     (`.tasks-gantt-bar`, `timeline.blade.php:538-549`).
 *   - `[data-mine-timeline-summary]` — the `is-summary` half of
 *     `mayMove()`. A summary bar is its CHILDREN's span and the parent has no
 *     dates of its own (`gantt-drag.js:159-166`). A class cannot carry this:
 *     a Tier A row draws no `is-*` classes.
 *   - `[data-mine-timeline-grip="start"|"end"]` — the two grips
 *     (`[data-resize]`, `timeline.blade.php:568-569`).
 *   - `[data-mine-timeline-dragging]` — set on the GRID for the life of a
 *     gesture, from the PRESS and not the first move. ⚠️ FUNCTIONAL, NOT
 *     COSMETIC: it needs a CSS twin setting `user-select: none`
 *     (`gantt.css:628-629`'s own `.is-gantt-dragging`). `gantt-drag.js:424-436`
 *     explains why press-time: *"adding that on the first pointermove past
 *     the threshold is four pixels too late: the browser has already begun a
 *     native text selection from the mousedown."* `app.css` is the lead's
 *     file — flagged in the report, not written here.
 */

import { flash, markTaskPending } from '../../seams';
import { t } from '../../t';
import { type Json, type WriteResult, post } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import {
  type MineSpanDatePair,
  type MineSpanHeld,
  mineSpanDayNumber,
  mineSpanDayString,
  mineSpanFor,
  mineSpanKeyed,
  mineSpanPayloadFor,
} from '@piju/ui/components/app/mine/spanRules';

/** The chart root — see this file's own top docblock on markers. `.tasks-gantt`'s twin. */
export const MINE_TIMELINE_GRID_SELECTOR = '[data-mine-timeline-grid]';

/** The element the horizontal scroll happens in — `.tasks-timeline-scroll[data-gantt-scroll]`'s twin. Named here because the chart's whole DOM vocabulary is declared in one place; read by `useMineTimelineZoom`/`useMineTimelineDetail`. */
export const MINE_TIMELINE_SCROLL_SELECTOR = '[data-mine-timeline-scroll]';

/** Where the calendar begins — the first day/week column's own cell. See `mineTimelineFrozenWidth()`. */
export const MINE_TIMELINE_CALENDAR_SELECTOR = '[data-mine-timeline-calendar]';

/** The today line — `.tasks-gantt-today`'s twin, read by `useMineTimelineZoom`'s opening re-aim. */
export const MINE_TIMELINE_TODAY_SELECTOR = '[data-mine-timeline-today]';

/** One draggable bar. */
export const MINE_TIMELINE_BAR_SELECTOR = '[data-mine-timeline-bar][data-task-id]';

/** One of the bar's two resize grips. */
export const MINE_TIMELINE_GRIP_SELECTOR = '[data-mine-timeline-grip]';

/** Present on a summary bar — the `is-summary` half of `mayMove()`. */
export const MINE_TIMELINE_SUMMARY_ATTR = 'data-mine-timeline-summary';

/** Set on the grid from the PRESS, for the life of a gesture — `is-gantt-dragging`'s twin, and it needs a `user-select: none` rule. */
export const MINE_TIMELINE_DRAGGING_ATTR = 'data-mine-timeline-dragging';

/**
 * How far a mouse must move before this is a drag and not a click —
 * `gantt-drag.js:46`'s own `THRESHOLD`.
 *
 * ⚠️ ONE AXIS, AND STRICTLY `<`. `gantt-drag.js:453` compares `clientX` alone
 * — a bar's row never changes mid-gesture — where `spanDrag.ts:756-762`
 * checks both axes (a calendar bar can land on another week) and gates on
 * `<=`. Both differences are kept: this is the Gantt's own model, and a
 * 4-pixel move here starts a drag exactly as it does in Blade.
 */
export const MINE_TIMELINE_THRESHOLD = 4;

/** Days in one column: 7 on a weekly chart, 1 otherwise — `TimelineWindow::bar()`'s own `per`, and `data-gantt-per`'s only two values. */
export function mineTimelineDaysPerColumn(unit: 'day' | 'week'): number {
  return unit === 'week' ? 7 : 1;
}

/**
 * Which column of the calendar a pointer is over, 0-based, never negative —
 * `gantt-drag.js:93-99`, ported verbatim.
 *
 * ⚠️ CLAMPED AT THE LEFT RATHER THAN REFUSED, its own words: *"The frozen
 * grid is painted OVER the chart, so a pointer dragged left across it is
 * still a pointer asking for an earlier day — and the earliest the chart has
 * is column zero. Returning null there would freeze the preview under the
 * reader's hand for the whole width of the frozen columns."* `null` only when
 * there is no width to divide by.
 */
export function mineTimelineColumnAt(x: number, gridLeft: number, frozen: number, width: number): number | null {
  if (!(width > 0)) {
    return null;
  }

  return Math.max(0, Math.floor((x - gridLeft - frozen) / width));
}

/**
 * How wide the frozen run is drawn, measured rather than assumed —
 * `timeline-scroll.js:54-71`'s own `frozenWidth()`, re-expressed as ONE rect
 * subtraction instead of a sum over `data-gantt-labels` children.
 *
 * ⚠️ THE SAME NUMBER, BY A ROUTE A REACT CHART CAN HONOUR. Vanilla's chart is
 * one flat CSS grid whose first N children are the sticky cells, so it adds
 * their widths up; a React chart has no such guarantee about its own child
 * list. What both are really after is *where the calendar starts*, which is
 * the first day column's own left edge: the frozen cells are sticky, so they
 * paint over the days without moving them, and `grid.left + frozen` IS
 * `calendar.left` in client space at every scroll offset. Measuring the one
 * edge also survives what summing cannot: the detail switch collapses the
 * field columns to zero width (`gantt.css:575`) and a fold changes this
 * number mid-session.
 *
 * `null` — not `0` — when the calendar marker is absent. Vanilla falls back
 * to `0` there (`gantt-drag.js:262-264`), which is a pointer read as the
 * frozen run's width of days too early; that fallback only ever fired if a
 * script tag was missing. A React chart without the marker is a chart this
 * engine cannot place a pointer on, and refusing the gesture is the honest
 * answer — a wrong date written silently is not.
 */
export function mineTimelineFrozenWidth(grid: Element): number | null {
  const calendar = grid.querySelector(MINE_TIMELINE_CALENDAR_SELECTOR);

  if (calendar === null) {
    return null;
  }

  return Math.round(calendar.getBoundingClientRect().left - grid.getBoundingClientRect().left);
}

/**
 * Whether this bar may be dragged at all — `gantt-drag.js:168-179`, ported
 * faithfully.
 *
 * ⚠️ A SUMMARY IS REFUSED HERE AS WELL AS IN THE MARKUP, its own words: *"Its
 * bar is its CHILDREN's span and the parent has no dates of its own —
 * dragging one would write dates nobody chose onto a task that deliberately
 * has none."*
 *
 * ⚠️ AND ONE DATE IS ENOUGH — see this file's own top docblock. `data-start`
 * OR `data-due`, never both: this is the line the calendar's engine gets
 * wrong for this chart.
 */
export function mineTimelineMayMove(bar: Element): boolean {
  return (
    bar.getAttribute('data-can-edit') === '1' &&
    !bar.hasAttribute(MINE_TIMELINE_SUMMARY_ATTR) &&
    ((bar.getAttribute('data-start') ?? '') !== '' || (bar.getAttribute('data-due') ?? '') !== '')
  );
}

/** Which of the two dates a bar actually had — `gantt-drag.js:198`'s own `had`. */
export interface MineTimelineHad {
  start: boolean;
  due: boolean;
}

/** A bar's working pair, plus which half of it was real. */
export interface MineTimelineSpan {
  start: string;
  due: string;
  had: MineTimelineHad;
}

/**
 * The pair of dates a gesture works in, for a task that may only have one —
 * `gantt-drag.js:191-200`, ported verbatim.
 *
 * ⚠️ THE SAME FALLBACK `TimelineWindow::bar()` MAKES: *"one date is a one-day
 * bar on that date. Doing the arithmetic on a null would give NaN days and a
 * bar somewhere near 1970."*
 */
export function mineTimelineSpanOf(bar: Element): MineTimelineSpan {
  const start = bar.getAttribute('data-start') ?? '';
  const due = bar.getAttribute('data-due') ?? '';

  return {
    start: start !== '' ? start : due,
    due: due !== '' ? due : start,
    had: { start: start !== '', due: due !== '' },
  };
}

/**
 * What to actually send, given which dates the task had to begin with —
 * `gantt-drag.js:220-240`, ported verbatim, in the wire's own snake_case.
 *
 * ⚠️ A BODY DRAG NEVER INVENTS A DATE, its own words: *"Moving a one-day bar
 * three days to the right means 'this happens then' — it does not mean the
 * task has acquired a start it never had, and writing one would be this chart
 * making up a fact because its arithmetic needed a pair."*
 *
 * ⚠️ A GRIP DRAG DOES, AND THAT IS THE DIFFERENCE: *"Pulling the left end of
 * a bar out is the reader saying where this begins; refusing it because there
 * was no start before would make the one gesture that exists to ANSWER that
 * question the one gesture that cannot."*
 *
 * The `{}` a body drag over a bar with neither date would produce is
 * unreachable behind `mineTimelineMayMove()` and is left exactly as vanilla
 * leaves it rather than guarded twice.
 */
export function mineTimelineForWire(payload: MineSpanDatePair | null, edge: 'start' | 'end' | null, had: MineTimelineHad): Json | null {
  if (payload === null) {
    return null;
  }

  if (edge !== null) {
    return { start_date: payload.startDate, due_date: payload.dueDate };
  }

  const out: Json = {};

  if (had.start) {
    out.start_date = payload.startDate;
  }

  if (had.due) {
    out.due_date = payload.dueDate;
  }

  return out;
}

/**
 * The chart's own facts, as the host holds them — `gantt-drag.js:134-141`'s
 * own `chart()`.
 *
 * ⚠️ READ AT GESTURE TIME, NOT AT ARM TIME, and the reason is this feature's
 * own (`gantt-drag.js:124-130`): a drag ends in a re-fetch, and the answer
 * may carry a DIFFERENT window, because `TimelineWindow` computes the span
 * from the tasks. Vanilla re-reads four `data-gantt-*` attributes on every
 * gesture; this engine re-reads this object out of `HANDLERS` instead, which
 * the host replaces on every render — the same freshness, one render behind
 * nothing.
 */
export interface MineTimelineChart {
  /** The window's first day, `Y-m-d` — `TimelineWindow::from()`'s own `start`, `data-gantt-start`'s value. */
  start: string;
  /** `'day'` or `'week'` — chooses `per`, exactly as `data-gantt-per` states it. */
  unit: 'day' | 'week';
  /** How many day/week columns the window draws — `data-gantt-columns`. The pointer is clamped to the last of them. */
  columns: number;
  /**
   * What ONE column is drawn at, right now, in pixels — `useMineTimelineZoom`'s
   * own `columnWidthPx`, which is the number the grid lays its tracks with.
   * Required, and deliberately undefaulted: see this file's own top docblock.
   */
  columnWidthPx: number;
}

/** What landed, once the server agreed. */
export interface MineTimelineDrop {
  taskId: number;
  /** The pair the chart now draws — both dates, exactly what the preview showed. */
  startDate: string;
  dueDate: string;
  /**
   * EXACTLY the JSON body that went to the server. `{start_date}` alone for a
   * body drag on a bar that never had a due date, both fields for any grip
   * drag — the one-date rule, and the thing a host must read rather than
   * assume if it is keeping its own optimistic copy of the row.
   */
  wrote: Json;
}

export interface MineTimelineDragHandlers {
  /** The chart's own window facts — replaced on every render. See {@link MineTimelineChart}. */
  chart: MineTimelineChart;
  /**
   * The gesture's candidate pair for this bar changed — once past
   * {@link MINE_TIMELINE_THRESHOLD}, again on every day the pointer newly
   * settles over, and once more synchronously before a write goes out.
   * `null` clears the preview: the gesture ended where it began, was
   * cancelled, or was refused. ⚠️ The host paints by RESTYLING the bar it
   * already has — see this file's own top docblock.
   */
  onBarMoving(taskId: number, span: MineSpanDatePair | null): void;
  /**
   * The write landed. The host asks the SERVER for the whole view now (a
   * partial Inertia `visit()` with `only`), because a date outside the window
   * changes the window — `gantt-drag.js:349-357`.
   */
  onBarMoved(drop: MineTimelineDrop): void;
  /**
   * A write an outbox took rather than the server. Cannot fire on this
   * engine's own request — it sends no `X-Offline-Queue` header, matching
   * vanilla — but a fabricated `202` from any interceptor must not be read as
   * a landed write.
   */
  onBarQueued?(taskId: number): void;
  /**
   * Refused, or the network failed — vanilla does not tell the two apart and
   * neither does this. `original` is the pair the gesture STARTED from, both
   * dates, because a rolled-back paint has to restore the end the gesture was
   * not touching too.
   */
  onBarRefused?(taskId: number, original: MineSpanDatePair, error: string | null): void;
}

/** What {@link MineTimelineEngineHandlers.send} is handed: the bar and EXACTLY the body the web posts — one date or both, {@link mineTimelineForWire}'s rule. */
export interface MineTimelineSend {
  taskId: number;
  wire: Json;
}

/**
 * The engine's handlers: the web's, plus the one write a gesture means.
 *
 * ⚠️ `send` IS REQUIRED — `cardDrag.ts`'s split. An optional one with a
 * default would draw a draggable chart that quietly wrote nothing. Its answer
 * is read back as the web's post was: `refused` rolls back and toasts,
 * `queued` marks pending, anything else is `onBarMoved`.
 */
export interface MineTimelineEngineHandlers extends MineTimelineDragHandlers {
  send(drop: MineTimelineSend): Promise<WriteResult>;
}

/**
 * The web's write for one bar — `POST /items/{id}/schedule`, and, when the
 * server cannot be reached, the queue's `task.schedule` (`admitUnreachable`,
 * the path every other web drag takes).
 *
 * ⚠️ NO `X-Offline-Queue` HEADER, still. The route outbox never held this
 * chart's write (`gantt-drag.js` sent none, and neither does this); what was
 * missing was the command queue, which the other drags reach through
 * `admitUnreachable` — a write the network lost is queued there once it is
 * open, instead of being refused and rolled back.
 */
export async function postMineTimelineMove(drop: MineTimelineSend): Promise<WriteResult> {
  return admitUnreachable(
    await post(`/items/${drop.taskId}/schedule`, drop.wire),
    { type: 'task.schedule', args: { task_id: drop.taskId, ...drop.wire } },
    commandQueue()
  );
}

/** The web's chart: the engine with {@link postMineTimelineMove} as its send. */
export function armMineTimelineDrag(grid: Element, handlers: MineTimelineDragHandlers): () => void {
  return armTimelineDrag(grid, { ...handlers, send: postMineTimelineMove });
}

/** One armed grid's live gesture, or none. */
interface TimelineDrag extends MineSpanHeld {
  bar: Element;
  taskId: number;
  /** The press's own `clientX`. One axis — see {@link MINE_TIMELINE_THRESHOLD}. */
  x: number;
  had: MineTimelineHad;
  pointerId: number;
}

/** Grids whose timeline engine is registered — a SEPARATE set from every other engine's. */
const ARMED = new WeakSet<Element>();

/** The latest handlers for a grid, re-read at gesture time rather than closed over at arm time — `cardDrag.ts`'s own discipline, and what keeps {@link MineTimelineChart} fresh. */
const HANDLERS = new WeakMap<Element, MineTimelineEngineHandlers>();

/** Every armed grid's own teardown, set once on the first successful arm and returned again by every later call — `spanDrag.ts`'s own shape (drag review #10). */
const TEARDOWN = new WeakMap<Element, () => void>();

/**
 * Whether this pointer may begin a gesture — `gantt-drag.js:246-252`, ported
 * unchanged. Mouse only; see this file's own top docblock.
 */
function draggableBy(event: PointerEvent): boolean {
  if (event.button !== undefined && event.button !== 0) {
    return false;
  }

  return event.pointerType === 'mouse';
}

/**
 * Register the timeline engine over one chart GRID, once, and keep its
 * handlers fresh.
 *
 * @param grid `[data-mine-timeline-grid]` — the chart root itself, the same
 *        node vanilla binds every listener to (`gantt-drag.js:382`), not a
 *        wider shell. Its own box is what a pointer's x is measured against.
 * @returns A teardown that cancels a live gesture and drops the document-level
 *          release net. Call it when the grid is going away; every later arm
 *          on the same grid returns this same function.
 */
export function armTimelineDrag(grid: Element, handlers: MineTimelineEngineHandlers): () => void {
  HANDLERS.set(grid, handlers);

  if (ARMED.has(grid)) {
    return TEARDOWN.get(grid) ?? ((): void => undefined);
  }

  ARMED.add(grid);

  let drag: TimelineDrag | null = null;

  /**
   * The generation of the latest commit for each task id — `spanDrag.ts`'s
   * own drag review #5, borrowed whole. Drag a bar, then drag it again before
   * the first write answers, and the first one's late refusal would otherwise
   * roll the bar back to a pair the reader has already moved on from.
   */
  const commitGenerations = new Map<number, number>();

  function chartNow(): MineTimelineChart | null {
    return HANDLERS.get(grid)?.chart ?? null;
  }

  /**
   * The day under a pointer, as `Y-m-d`, or `null` off the chart's ends —
   * `gantt-drag.js:260-283`.
   *
   * ⚠️ CLAMPED TO THE WINDOW'S LAST COLUMN as well as its first, its own
   * words: *"A pointer dragged past the right edge of the chart is asking for
   * a day the chart does not draw; the honest answer is its last one, and the
   * server will re-lay the window around the new date on the next redraw
   * anyway."*
   */
  function dayAt(x: number): string | null {
    const chart = chartNow();

    if (chart === null) {
      return null;
    }

    const frozen = mineTimelineFrozenWidth(grid);

    if (frozen === null) {
      return null;
    }

    const column = mineTimelineColumnAt(x, grid.getBoundingClientRect().left, frozen, chart.columnWidthPx);

    if (column === null) {
      return null;
    }

    const held = chart.columns > 0 && column > chart.columns - 1 ? chart.columns - 1 : column;
    const day = mineSpanDayNumber(chart.start);

    return day === null ? null : mineSpanDayString(day + held * mineTimelineDaysPerColumn(chart.unit));
  }

  /**
   * Send a pair of dates, then report what came back — `gantt-drag.js:327-367`'s
   * own `write()`. ONE PATH FOR BOTH GESTURES: a drag and a key press differ
   * in how they arrive at the pair and in nothing after it.
   *
   * ⚠️ `/items/…`, NOT `/tasks/items/…` — `gantt-drag.js:330-335` keeps a
   * standing comment about this exact wrong prefix: *"the product is served
   * from the ROOT… several comments in this product (theirs included) write
   * the endpoint with a `/tasks` prefix it has never had; the code is the
   * truth, and a wrong path here is a drag that 404s on every release."*
   */
  async function commit(taskId: number, payload: MineSpanDatePair, wire: Json, original: MineSpanDatePair): Promise<void> {
    const generation = (commitGenerations.get(taskId) ?? 0) + 1;

    commitGenerations.set(taskId, generation);

    // The bar stays where the reader dropped it while the write is in flight
    // — vanilla's own optimism, which is simply the preview never being put
    // back until something says otherwise.
    HANDLERS.get(grid)?.onBarMoving(taskId, payload);

    const result = await HANDLERS.get(grid)!.send({ taskId, wire });

    if (commitGenerations.get(taskId) !== generation) {
      // A later gesture on this SAME bar owns the preview now, and will
      // report its own resolution. Touching anything here would stomp on it.
      return;
    }

    if (result.kind === 'refused') {
      // ⚠️ PUT IT BACK WHERE THE SERVER STILL HAS IT — `gantt-drag.js:360-366`:
      // *"An optimistic move that is never rolled back lies about what was
      // saved, which is worse than never having moved."* A refusal and a
      // dead network land here alike, exactly as vanilla's one `.catch()`
      // takes both.
      HANDLERS.get(grid)?.onBarMoving(taskId, null);
      HANDLERS.get(grid)?.onBarRefused?.(taskId, original, result.error);
      flash(result.error !== null && result.error !== '' ? result.error : t('save_failed'), 'danger');

      return;
    }

    if (result.kind === 'queued') {
      markTaskPending(taskId);
      HANDLERS.get(grid)?.onBarQueued?.(taskId);

      return;
    }

    HANDLERS.get(grid)?.onBarMoved({ taskId, startDate: payload.startDate, dueDate: payload.dueDate, wrote: wire });
  }

  /** `gantt-drag.js:374-380`'s own `commit()` — a payload of `null` writes nothing. */
  function send(taskId: number, payload: MineSpanDatePair | null, wire: Json | null, original: MineSpanDatePair): void {
    if (payload === null || wire === null) {
      return;
    }

    void commit(taskId, payload, wire, original);
  }

  /**
   * End the gesture, writing whatever it came to — `gantt-drag.js:475-497`'s
   * own `release()`.
   *
   * ⚠️ THE DAY IS THE LAST ONE A MOVE SETTLED ON, not one re-derived at the
   * release point: vanilla reads `held.day` and never hit-tests the pointer
   * again (`:485`), which is why this net can safely be the document's own —
   * a release the grid never saw still writes the right pair.
   */
  function release(): void {
    if (drag === null) {
      return;
    }

    const held = drag;

    drag = null;
    dropNet();
    grid.removeAttribute(MINE_TIMELINE_DRAGGING_ATTR);

    const payload = mineSpanPayloadFor(held);

    if (payload === null) {
      // A drag that landed where it began, or never moved at all: put the bar
      // back and let the click through to the drawer — vanilla's own words.
      HANDLERS.get(grid)?.onBarMoving(held.taskId, null);

      return;
    }

    send(held.taskId, payload, mineTimelineForWire(payload, held.edge, held.had), { startDate: held.start, dueDate: held.due });
  }

  function dropNet(): void {
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
  }

  function onPointerDown(event: PointerEvent): void {
    // One gesture at a time — `gantt-drag.js:383-385`: a second press would
    // reassign `drag`, and the first pointer's release would then write the
    // second bar's dates.
    if (drag !== null || !draggableBy(event)) {
      return;
    }

    const target = event.target;
    const bar = target instanceof Element ? target.closest(MINE_TIMELINE_BAR_SELECTOR) : null;

    if (bar === null || !mineTimelineMayMove(bar)) {
      return;
    }

    const from = dayAt(event.clientX);

    if (from === null) {
      return;
    }

    const taskIdRaw = bar.getAttribute('data-task-id');
    const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);

    if (!Number.isFinite(taskId)) {
      return;
    }

    const grip = target instanceof Element ? target.closest(MINE_TIMELINE_GRIP_SELECTOR) : null;
    const edgeRaw = grip?.getAttribute('data-mine-timeline-grip') ?? null;
    const span = mineTimelineSpanOf(bar);

    drag = {
      bar,
      taskId,
      edge: edgeRaw === 'start' || edgeRaw === 'end' ? edgeRaw : null,
      fromDay: from,
      start: span.start,
      due: span.due,
      had: span.had,
      x: event.clientX,
      day: null,
      moved: false,
      pointerId: event.pointerId,
    };

    // ⚠️ THE DOCUMENT NET IS CAPTURE PHASE, where `gantt-drag.js:505-506`
    // registers on the bubble. It is the same net for the same reason — a
    // gesture whose capture was refused, whose `pointerup` then lands on the
    // toolbar — but this tree has react-native-web between the pointer and
    // the document, and a `Pressable` calls `stopPropagation()` before it
    // checks for an `onPress` (the product's own `rnw-pressable-stops-clicks`
    // finding: "capture 1 / bubble 0 is the signature"). Bound only while a
    // gesture is live, and dropped by `dropNet()` on every path out.
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);

    // ⚠️ THE PRESS TAKES THE SELECTION, NOT THE FIRST MOVE —
    // `gantt-drag.js:424-436`. `preventDefault()` is the other half, because
    // the selection a mousedown starts is the default action rather than a
    // style; it does not stop the click that follows, so a press that never
    // became a drag still opens the drawer.
    event.preventDefault();
    grid.setAttribute(MINE_TIMELINE_DRAGGING_ATTR, '');

    try {
      bar.setPointerCapture(event.pointerId);
    } catch {
      /* A pointer the browser no longer considers active. The net above still ends the gesture. */
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (drag === null) {
      return;
    }

    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.x) < MINE_TIMELINE_THRESHOLD) {
        return;
      }

      drag.moved = true;
    }

    const day = dayAt(event.clientX);

    if (day === null || day === drag.day) {
      return;
    }

    drag.day = day;
    HANDLERS.get(grid)?.onBarMoving(drag.taskId, mineSpanFor(drag));
  }

  /**
   * ⚠️ AND THE KEYBOARD, because the grips are a mouse affordance and an
   * affordance with nothing behind it is a promise the screen cannot keep —
   * `gantt-drag.js:508-540`. `Shift`+Arrow moves the whole bar, `Alt`+Arrow
   * moves its due end. Bare arrows are left alone: they scroll the chart.
   *
   * ⚠️ SHIFT IS A BODY DRAG AND ALT IS A GRIP, which is why `event.altKey`
   * chooses the `edge` handed to `mineTimelineForWire()` — the first must not
   * invent a date, the second may.
   */
  function onKeyDown(event: KeyboardEvent): void {
    const target = event.target;
    const bar = target instanceof Element ? target.closest(MINE_TIMELINE_BAR_SELECTOR) : null;

    if (bar === null || !mineTimelineMayMove(bar)) {
      return;
    }

    const span = mineTimelineSpanOf(bar);
    const payload = mineSpanKeyed({ key: event.key, shiftKey: event.shiftKey, altKey: event.altKey }, span.start, span.due);
    const wire = mineTimelineForWire(payload, event.altKey ? 'end' : null, span.had);

    if (payload === null || wire === null) {
      return;
    }

    const taskIdRaw = bar.getAttribute('data-task-id');
    const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);

    if (!Number.isFinite(taskId)) {
      return;
    }

    event.preventDefault();
    send(taskId, payload, wire, { startDate: span.start, dueDate: span.due });
  }

  grid.addEventListener('pointerdown', onPointerDown as EventListener);
  grid.addEventListener('pointermove', onPointerMove as EventListener);
  grid.addEventListener('keydown', onKeyDown as EventListener);

  const teardown = (): void => {
    if (drag !== null) {
      const held = drag;

      drag = null;
      dropNet();
      grid.removeAttribute(MINE_TIMELINE_DRAGGING_ATTR);
      HANDLERS.get(grid)?.onBarMoving(held.taskId, null);
    }

    grid.removeEventListener('pointerdown', onPointerDown as EventListener);
    grid.removeEventListener('pointermove', onPointerMove as EventListener);
    grid.removeEventListener('keydown', onKeyDown as EventListener);
    ARMED.delete(grid);
    HANDLERS.delete(grid);
    TEARDOWN.delete(grid);
  };

  TEARDOWN.set(grid, teardown);

  return teardown;
}

/**
 * Tear a grid's engine down without having to re-supply handlers just to
 * reach the teardown `armMineTimelineDrag()` already returned — the shape
 * `CalendarHost.tsx`'s own unmount effect needs (`spanDrag.ts`'s drag review
 * #10). A no-op for a grid this file never armed.
 */
export function disarmMineTimelineDrag(grid: Element): void {
  TEARDOWN.get(grid)?.();
}
