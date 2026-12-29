/**
 * `/plan`'s backlog→clock drop — the one gesture on this page with no
 * equivalent inside `mine/agendaDrag.ts`, which only re-arranges a chip or a
 * block already ON an agenda canvas (`armMineAgendaDrag()`'s own four
 * families: move/resize a block, move/resize a bare timed chip — none of
 * them "pick up a row from an entirely different React tree and drop it
 * here"). Ports the pointer half of `resources/js/app/planner.js` that arms
 * a backlog row and tracks it onto the clock (`:1122-1472`) — the sticky
 * band's own ResizeObserver, the tab-narrowing and the settle/reseat
 * animation that file also does belong to the backlog (13b) and are not
 * reproduced here; this file's whole job is "which minute is the pointer
 * over, and did it let go inside the canvas".
 *
 * ⚠️ DOCUMENT-DELEGATED, NOT BOUND TO THE BACKLOG'S OWN ROOT. `ClockHost.tsx`
 * does not own — and cannot import — the backlog's rendered DOM (`ui/app/
 * plan/PlanBacklogRow.tsx`, batch 13b); all this file is handed is the
 * marker that component already writes for exactly this reason —
 * `data-plan-task="{id}"` (`PlanBacklogRow.tsx`'s own top docblock: "a later
 * drag engine has the same anchor Blade's version does"). A `pointerdown`
 * delegated on `document` and matched against `[data-plan-task]` needs no
 * reference into a sibling component's tree at all, mirroring how every
 * vanilla module on this page already finds the backlog (`planner.js:375`:
 * `document.querySelector('[data-plan-backlog]')`).
 *
 * ⚠️ A DISCLOSED SIMPLIFICATION, NOT A FULL PORT. `planner.js`'s own engine
 * carries edge-scroll (`Hold.edgeScroll`), a drift loop while parked at the
 * pane's edge, a touch/mouse split gated by `Hold.needsHold()` and a
 * `HOLD_MS` long-press before a TOUCH pointer arms at all (a mouse arms on a
 * plain 4px move — `MINE_AGENDA_MOVE_THRESHOLD`'s own value, matched here as
 * `PLAN_CLOCK_DROP_THRESHOLD`), a ghost that follows the pointer with real
 * DOM writes, and haptics. This file reproduces the touch/mouse split (a
 * touch pointer must hold for `PLAN_CLOCK_DROP_HOLD_MS` before a move starts
 * tracking; a mouse pointer arms on the threshold alone), the minute
 * arithmetic, edge-scroll/drift (below) and the touchmove/contextmenu
 * refusal (below) — but not haptics or the DOM-written ghost/carry card,
 * which is `ClockHost.tsx`'s own to draw (this file reports facts, never
 * touches the DOM — see this file's own next paragraph). A ghost/carry card
 * that also follows the pointer OFF the canvas is a real, disclosed gap; see
 * this batch's own report.
 *
 * ⚠️ EDGE-SCROLL/DRIFT ARE BORROWED OFF `window.TasksDrag`, THE IDENTICAL
 * PATTERN `web/app/mine/agendaDrag.ts` USES (that file's own top docblock:
 * "it borrows seven utilities off `window.TasksDrag`... every read is a `?.`
 * with a fallback"). `web/drag/engine.ts`'s module body publishes
 * `window.TasksDrag` the moment it evaluates; `armPlanClockDrop()` starts that
 * import (never awaited — a canvas armed before the chunk lands still works,
 * just without autoscroll until it does) and every read below falls back to a
 * value this file computes itself rather than failing outright. `edgeScroll()`/
 * `groundY()` are GENERIC — they scroll `.tasks-pane` or the window, not any
 * one canvas — so no canvas-specific wiring is needed beyond calling them.
 *
 * ⚠️ THE DRIFT LOOP NEEDS NO ORIGIN-DELTA BOOKKEEPING, UNLIKE `agendaDrag
 * .ts`'s OWN `driftFrame()`. That file measures a block's position as an
 * offset from a captured origin, so a scroll under a parked pointer has to
 * be measured (`groundY()` before/after) and the origin corrected by hand.
 * `minuteFor()` below instead reads `canvas.getBoundingClientRect()` FRESH
 * on every call, so the identical `clientY` against a canvas that has moved
 * under a page scroll already answers a different, correct minute with no
 * extra arithmetic — the drift loop's only job is to keep nudging the
 * scroll and to keep RE-REPORTING the still pointer's position so the host
 * redraws its ghost while nothing else is generating a `pointermove`.
 *
 * ⚠️ NO DOM SURGERY, MATCHING `agendaDrag.ts`'s OWN RULE. This file reports
 * facts (`onDragging`, `onDrop`) through `PlanClockDropHandlers`; drawing a
 * ghost or highlighting the canvas is `ClockHost.tsx`'s job, not this file's.
 *
 * ⚠️ `snap`/`minutesAt`/`clampStart` ARE `agendaCalc.ts`'s OWN, IMPORTED, NOT
 * RESTATED — the same pure geometry the reused grid already draws from, so a
 * drop always lands on a minute the grid itself could have drawn a block at.
 *
 * ⚠️ PART 2, 2026-09-15 — A SECOND DRAG SOURCE, THE SAME ENGINE. A task chip
 * already drawn on the clock (`ClockHost.tsx`'s own `buildTimedBlocks()` —
 * a due-time task/milestone/approval chip, never a `time_block` or a
 * Google/`ics` event) is now ALSO a valid press target, found by
 * `dragSource()` below alongside the backlog row it already matched.
 * The drop reports the minute and which write it means (`planClockDropBooks()`,
 * plan §11c: no menu; ⌥ picks the other write) — the host makes it. Gripping a
 * resize handle is NOT this gesture: `MINE_AGENDA_GRIP_SELECTOR` is refused
 * here so `agendaDrag.ts` can own duration changes on editable chips.
 *
 * ⚠️ AND IT DELIBERATELY NEVER READS `data-can-edit`. Body-drags on `/plan`
 * task chips are THIS file's, while grips go through
 * `agendaDrag.ts`. `data-task-id` alone is the gate for a chip source. A bare
 * calendar/`ics` chip still cannot arm this: it carries `data-event-id`,
 * never `data-task-id`.
 *
 * ⚠️ SCOPED TO THE ONE CANVAS THIS FILE WAS ARMED ON, NOT ANY TASK CHIP IN
 * THE DOCUMENT. `dragSource()` takes the SAME `canvas` element
 * `armPlanClockDrop()` already closes over and requires a matched chip to be
 * inside it (`canvas.contains(chip)`) — `PlanClockAllDayBand`'s own chips
 * (a sibling of the canvas, never a descendant) are excluded on purpose:
 * this batch's own brief names "this clock" (the hour grid), never the
 * all-day band, and the band is untested territory for a booking drop.
 */

import { clampStart, minutesAt, offerFace, rowTopsFrom, snap } from '../../../ui/app/mine/agendaCalc';
import { t } from '../../t';
import { MINE_AGENDA_CHIP_SELECTOR, MINE_AGENDA_GRIP_SELECTOR, mineAgendaMayMove } from '../mine/agendaDrag';

/** `agendaDrag.ts`'s own `MINE_AGENDA_MOVE_THRESHOLD` — matched, not re-derived, so a reader who has learnt one drag's feel gets the same one here. */
export const PLAN_CLOCK_DROP_THRESHOLD = 4;

/** `web/drag/helpers.ts`'s own `HOLD_MS` convention for a touch press before a drag arms — see this file's own top docblock. */
export const PLAN_CLOCK_DROP_HOLD_MS = 300;

/** `agendaDrag.ts`'s own `CLICK_SWALLOW_MS` — the click that follows a `pointerup` must not open the empty-slot composer over a just-dropped task. */
const PLAN_CLOCK_CLICK_SWALLOW_MS = 400;

/** `web/drag/helpers.ts`'s own `HOLD_SLOP` — how far a touch may drift while the hold timer is still pending before the whole press is abandoned as an ordinary scroll. Matched, with the identical fallback `agendaDrag.ts` uses when `window.TasksDrag` has not loaded yet. */
const FALLBACK_HOLD_SLOP = 10;

// ─────────────────────────────────────────────────────────────────────────
// `window.TasksDrag` — borrowed, never restated. See this file's own top
// docblock ("EDGE-SCROLL/DRIFT ARE BORROWED"). Every read is defensive: a
// page that has not finished importing `web/drag/engine.ts` yet (or one
// where the import fails outright) still runs this file's own pointer/minute
// arithmetic — it simply autoscrolls nothing until the chunk lands.
// ─────────────────────────────────────────────────────────────────────────

interface TasksDragUtilities {
  edgeScroll?: (at: { x: number; y: number }) => void;
  groundY?: () => number;
  stillHolding?: (dx: number, dy: number) => boolean;
  refuseTouchScroll?: (event: Event) => void;
  refuseContextMenu?: (event: Event) => void;
}

function dragWindow(): { TasksDrag?: TasksDragUtilities } {
  return window as unknown as { TasksDrag?: TasksDragUtilities };
}

/** `web/drag/engine.ts`, whose module body publishes `window.TasksDrag` the moment it evaluates. Never cached on failure — `agendaDrag.ts`'s own `loadTasksDrag()` rule: a chunk that was slow, blocked, or 404'd by a deploy mid-session must not leave this drop looking armed with autoscroll silently dead and no second try. */
function loadTasksDrag(): Promise<boolean> {
  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  return import('../../drag/engine').then(
    () => true,
    () => false
  );
}

function stillHolding(dx: number, dy: number): boolean {
  const fn = dragWindow().TasksDrag?.stillHolding;

  return fn !== undefined ? fn(dx, dy) : Math.abs(dx) <= FALLBACK_HOLD_SLOP && Math.abs(dy) <= FALLBACK_HOLD_SLOP;
}

function edgeScroll(at: { x: number; y: number }): void {
  dragWindow().TasksDrag?.edgeScroll?.(at);
}

function groundY(): number {
  return dragWindow().TasksDrag?.groundY?.() ?? 0;
}

function refuseTouchScrollEvent(event: Event): void {
  const fn = dragWindow().TasksDrag?.refuseTouchScroll;

  if (fn !== undefined) {
    fn(event);
  } else {
    event.preventDefault();
  }
}

function refuseContextMenuEvent(event: Event): void {
  const fn = dragWindow().TasksDrag?.refuseContextMenu;

  if (fn !== undefined) {
    fn(event);
  } else {
    event.preventDefault();
  }
}

export interface PlanClockDropHandlers {
  /**
   * The task is being carried over the clock — from the backlog, or from a
   * due-time chip already drawn on this same canvas (Part 2 — see this
   * file's own top docblock). `minutes` is already snapped and clamped to
   * the drawn window, or `null` once the pointer leaves the canvas (or the
   * gesture ends). The host is expected to draw (or clear) a ghost/preview
   * off this; this file draws nothing itself.
   */
  onDragging(taskId: number, minutes: number | null, book: boolean): void;
  /**
   * The pointer let go over the canvas at a valid minute. `book` says which
   * write it means — see {@link planClockDropBooks}.
   */
  onDrop(taskId: number, minutes: number, at: { x: number; y: number }, book: boolean): void;
  /** The gesture ended with nothing to write (released off-canvas, or cancelled). */
  onCancel(taskId: number): void;
}

interface PlanClockWindow {
  windowStart: number;
  windowEnd: number;
  hourHeightPx: number;
}

interface Held {
  taskId: number;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  /** Updated on every move — the drift loop's own last-known point, read while the pointer sits still at the canvas's edge. */
  lastX: number;
  lastY: number;
  /** Past the move threshold (mouse) or the hold timer (touch) — only then does `onDragging` fire. */
  tracking: boolean;
  holdTimer: number | null;
  /** Carried from a due-time chip on the canvas, not a backlog row. */
  chip: boolean;
  /** ⌥ Option, as last seen on a pointer or key event. */
  alt: boolean;
  /** The last `onDragging` sent, so the drift loop repeats nothing — see `report()`. */
  said: string;
}

/**
 * Plan §11c (owner, 2026-09-29): a backlog row dropped on the clock BOOKS a
 * block; holding ⌥ moves the task's due time instead. A due-time chip already
 * on the clock is the other way round — it moves, and ⌥ books.
 */
export function planClockDropBooks(chip: boolean, alt: boolean): boolean {
  return chip ? alt : !alt;
}

/** What the drag ghost says — "Block · 14:00–14:45" / "Move due to 14:00". */
export function planClockDropSays(book: boolean, start: number, minutes: number, clock: '24h' | '12h' = '24h'): string {
  return book
    ? t('plan_drop_ghost_block', { range: offerFace(start, minutes, true, clock) })
    : t('plan_drop_ghost_move', { time: offerFace(start, minutes, false, clock) });
}

/** One armed container at a time — `agendaDrag.ts`'s own `ARMED`/`TEARDOWN` shape, in miniature: this file has exactly one canvas per page. */
const ARMED = new WeakMap<Element, () => void>();

/** A bare `data-*` id attribute read off an element, `> 0` or `null` — the one parse both branches below share. */
function positiveIntAttribute(node: Element, name: string): number | null {
  const raw = node.getAttribute(name);
  const id = raw === null ? NaN : Number(raw);

  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * The two drag sources this file arms, in the one document-level listener —
 * see this file's own top docblock, "PART 2" addendum. `[data-plan-task]`
 * (a backlog row, anywhere in the document — unchanged) is tried first;
 * failing that, `MINE_AGENDA_CHIP_SELECTOR` (`[data-mine-cal-chip]`) is
 * tried, but ONLY counts as a drag source when it also carries
 * `data-task-id` (a task-kind chip; a block or a Google/`ics` event chip
 * matches the selector and stops here, same as a miss) AND sits inside the
 * one `canvas` this call was armed on (`PlanClockAllDayBand`'s own chips
 * are a sibling of the canvas, never a descendant, so they never match) AND
 * passes `mineAgendaMayMove()` — the gate `agendaDrag.ts` moved these chips
 * under before this file took their body-drag (drag-disabled, a spanning band
 * chip, `data-can-edit="1"`), so a read-only chip stays put here too.
 */
function dragSource(target: EventTarget | null, canvas: Element): { taskId: number; chip: boolean } | null {
  if (!(target instanceof Element)) {
    return null;
  }

  // Resize grips belong to `agendaDrag.ts` — never arm a booking/move drop off one.
  if (target.closest(MINE_AGENDA_GRIP_SELECTOR) !== null) {
    return null;
  }

  const row = target.closest('[data-plan-task]');

  if (row !== null) {
    const taskId = positiveIntAttribute(row, 'data-plan-task');

    return taskId === null ? null : { taskId, chip: false };
  }

  const chip = target.closest(MINE_AGENDA_CHIP_SELECTOR);

  // `mineAgendaMayMove()` — the gate `agendaDrag.ts` moved these chips under: drag-disabled, a spanning band chip, `can_edit`.
  if (chip === null || !chip.hasAttribute('data-task-id') || !mineAgendaMayMove(chip) || !canvas.contains(chip)) {
    return null;
  }

  const taskId = positiveIntAttribute(chip, 'data-task-id');

  return taskId === null ? null : { taskId, chip: true };
}

function pointOverCanvas(canvas: Element, clientX: number, clientY: number): boolean {
  const rect = canvas.getBoundingClientRect();

  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

function minuteFor(canvas: Element, clientY: number, getWindow: () => PlanClockWindow): number {
  const rect = canvas.getBoundingClientRect();
  const { windowStart, windowEnd, hourHeightPx } = getWindow();
  const raw = minutesAt(clientY - rect.top, hourHeightPx, windowStart, rowTopsFrom(canvas.getAttribute('data-row-tops')));

  return clampStart(snap(raw), 0, windowStart, windowEnd);
}

/**
 * Arm the backlog→clock drop for one canvas. Call once per mount
 * (`ClockHost.tsx`'s own `useEffect`) — a second call on the same element is
 * a no-op, matching `armMineAgendaDrag()`'s own re-entrancy guard. Returns
 * the teardown; call it on unmount.
 */
export function armPlanClockDrop(
  canvas: HTMLElement,
  getWindow: () => PlanClockWindow,
  handlers: PlanClockDropHandlers
): () => void {
  const existing = ARMED.get(canvas);

  if (existing !== undefined) {
    return existing;
  }

  // Never awaited — a canvas armed before the chunk lands still tracks and
  // drops correctly, it simply autoscrolls nothing until `window.TasksDrag`
  // exists. See this file's own top docblock.
  void loadTasksDrag();

  let held: Held | null = null;
  /** Bumped on every abandon/end — the drift loop's own generation guard, `agendaDrag.ts`'s identical reason: `requestAnimationFrame` keeps no cancel token worth holding across a gesture that may restart. */
  let driftGeneration = 0;
  /** Pending capture-phase click swallower after a canvas drop — see `swallowNextClick()`. */
  let pendingSwallowDrop: (() => void) | null = null;

  function dropClickSwallow(): void {
    const drop = pendingSwallowDrop;

    pendingSwallowDrop = null;
    drop?.();
  }

  /**
   * `agendaDrag.ts`'s own `swallowNextClick()` — a tracked drop's `pointerup`
   * is followed by a `click` on whatever is under the pointer (often bare
   * canvas). Without this, `ClockHost`'s empty-slot composer opens under the
   * block the drop just booked.
   */
  function swallowNextClick(): void {
    dropClickSwallow();

    const timer = window.setTimeout(drop, PLAN_CLOCK_CLICK_SWALLOW_MS);

    function drop(): void {
      window.clearTimeout(timer);
      window.removeEventListener('click', swallow, true);

      if (pendingSwallowDrop === drop) {
        pendingSwallowDrop = null;
      }
    }

    function swallow(event: Event): void {
      event.stopPropagation();
      event.preventDefault();
      drop();
    }

    pendingSwallowDrop = drop;
    window.addEventListener('click', swallow, true);
  }

  /**
   * Take from the browser what a tracked gesture may not leave it —
   * `planner.js`'s own `refuse()`: a touch pan would otherwise scroll the
   * page under the row, and Android's own long-press context menu would
   * open over a gesture already running.
   */
  function refuse(): void {
    document.addEventListener('touchmove', refuseTouchScrollEvent, { passive: false });
    document.addEventListener('contextmenu', refuseContextMenuEvent, true);
  }

  function allow(): void {
    document.removeEventListener('touchmove', refuseTouchScrollEvent);
    document.removeEventListener('contextmenu', refuseContextMenuEvent, true);
  }

  /**
   * `planner.js`'s own `driftFrame()`/`startDrift()` — keeps nudging the
   * scroll and re-reporting the still pointer's last known position for as
   * long as the gesture is tracked, so a row parked at the canvas's bottom
   * edge keeps moving even though nothing is generating a fresh
   * `pointermove`. See this file's own top docblock on why no origin-delta
   * bookkeeping is needed here, unlike `agendaDrag.ts`'s own version.
   */
  function startDrift(): void {
    const generation = ++driftGeneration;

    window.requestAnimationFrame(() => driftFrame(generation));
  }

  function driftFrame(generation: number): void {
    if (generation !== driftGeneration || held === null || !held.tracking) {
      return;
    }

    edgeScroll({ x: held.lastX, y: held.lastY });
    report(held);

    window.requestAnimationFrame(() => driftFrame(generation));
  }

  function report(entry: Held): void {
    const minutes = pointOverCanvas(canvas, entry.lastX, entry.lastY) ? minuteFor(canvas, entry.lastY, getWindow) : null;
    const book = planClockDropBooks(entry.chip, entry.alt);
    const said = `${minutes}:${book}`;

    // ⚠️ ONLY WHAT CHANGED. The drift loop reports every frame, and each call
    // is a host state update: under a still pointer that re-rendered the
    // whole screen at 60 Hz — on a slow CPU, faster than it could finish,
    // starving the page (and hanging every `act()` on the CI runner).
    if (said === entry.said) {
      return;
    }

    entry.said = said;
    handlers.onDragging(entry.taskId, minutes, book);
  }

  /** ⌥ pressed or let go with the pointer still — the ghost flips at once. */
  function onKey(event: KeyboardEvent): void {
    if (held === null || !held.tracking) {
      return;
    }

    if (event.key === 'Escape' && event.type === 'keydown') {
      event.preventDefault();
      event.stopPropagation();
      abandon();

      return;
    }

    if (event.key !== 'Alt') {
      return;
    }

    // A lone Alt focuses a Windows menu bar; on Linux WMs Alt+drag moves the window.
    event.preventDefault();
    held.alt = event.altKey;
    report(held);
  }

  function startTracking(next: Held): void {
    next.tracking = true;
    refuse();
    startDrift();
  }

  function onPointerDown(event: PointerEvent): void {
    if (held !== null) {
      return;
    }

    // Only the primary button/contact — `agendaDrag.ts`'s own posture on a
    // plain click passing through untouched.
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const source = dragSource(event.target, canvas);

    if (source === null) {
      return;
    }

    const next: Held = {
      ...source,
      alt: event.altKey,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      tracking: false,
      holdTimer: null,
      said: '',
    };

    // ⚠️ TOUCH HOLDS BEFORE IT TRACKS, A MOUSE DOES NOT — `planner.js`'s own
    // `Hold.needsHold(pointerType)` split. Without the hold, a finger meaning
    // to SCROLL the backlog past this row would arm a drag on its first few
    // pixels of drift instead.
    if (event.pointerType !== 'mouse') {
      next.holdTimer = window.setTimeout(() => {
        if (held === next) {
          startTracking(next);
        }
      }, PLAN_CLOCK_DROP_HOLD_MS);
    }

    held = next;
  }

  function clearHoldTimer(entry: Held): void {
    if (entry.holdTimer !== null) {
      window.clearTimeout(entry.holdTimer);
      entry.holdTimer = null;
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (held === null || event.pointerId !== held.pointerId) {
      return;
    }

    held.lastX = event.clientX;
    held.lastY = event.clientY;
    held.alt = event.altKey;

    if (!held.tracking) {
      if (held.pointerType !== 'mouse') {
        // ⚠️ ABANDONED, NOT MERELY IGNORED, once the finger has drifted past
        // `Hold.stillHolding()`'s own slop while the hold timer is still
        // pending — `planner.js`'s own `pointermove` handler: "a finger that
        // wanders before the hold is served is scrolling, and the press goes
        // back to the page." Continuing to wait for the timer here would
        // still arm a drag once it fired even though the finger has long
        // since left the row to scroll the backlog past it.
        const dx = event.clientX - held.startX;
        const dy = event.clientY - held.startY;

        if (!stillHolding(dx, dy)) {
          clearHoldTimer(held);
          held = null;
        }

        return;
      }

      const dx = event.clientX - held.startX;
      const dy = event.clientY - held.startY;

      if (Math.hypot(dx, dy) < PLAN_CLOCK_DROP_THRESHOLD) {
        return;
      }

      startTracking(held);
    }

    edgeScroll({ x: event.clientX, y: event.clientY });
    report(held);
  }

  function endGesture(event: PointerEvent, drop: boolean): void {
    if (held === null || event.pointerId !== held.pointerId) {
      return;
    }

    finish(event.clientX, event.clientY, event.altKey, drop);
  }

  /** Ends whatever is held — a pointer let go, Escape, a blur, or a teardown mid-drag (`drop: false` for all but the first). */
  function finish(x: number, y: number, alt: boolean, drop: boolean): void {
    const current = held;

    if (current === null) {
      return;
    }

    held = null;
    clearHoldTimer(current);

    if (!current.tracking) {
      // A plain tap/click, or a touch that never held long enough to arm —
      // nothing was ever shown as dragging, so there is nothing to clear or
      // to cancel out loud.
      return;
    }

    allow();
    driftGeneration++;

    const book = planClockDropBooks(current.chip, alt);

    handlers.onDragging(current.taskId, null, book);

    if (drop && pointOverCanvas(canvas, x, y)) {
      swallowNextClick();
      handlers.onDrop(current.taskId, minuteFor(canvas, y, getWindow), { x, y }, book);

      return;
    }

    handlers.onCancel(current.taskId);
  }

  /** Escape (or the window losing focus) abandons a tracked drag in place — `engine.ts`'s own Escape. */
  function abandon(): void {
    if (held !== null) {
      finish(held.lastX, held.lastY, held.alt, false);
    }
  }

  function onPointerUp(event: PointerEvent): void {
    endGesture(event, true);
  }

  function onPointerCancel(event: PointerEvent): void {
    endGesture(event, false);
  }

  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerCancel);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', abandon);

  const teardown = (): void => {
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', abandon);

    dropClickSwallow();
    // A teardown mid-drag (unmount, re-arm) tells the host, so its ghost and `tasks-dragging` go.
    abandon();
    allow();
    driftGeneration++;

    ARMED.delete(canvas);
  };

  ARMED.set(canvas, teardown);

  return teardown;
}

export function disarmPlanClockDrop(canvas: Element): void {
  ARMED.get(canvas)?.();
}
