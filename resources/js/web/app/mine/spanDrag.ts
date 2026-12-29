/**
 * `/mine`'s calendar — a multi-day bar's own three gestures: drag the body
 * and both dates move together, drag the `start` grip and the start moves,
 * drag the `end` grip and the due date moves. Same two arrow-key gestures
 * over a focused bar (Shift = move the whole bar, Alt = resize the due end).
 *
 * Ports `resources/js/app/calendar-span.js` (829 lines) and
 * `resources/js/app/span-dates.js` (238 lines), both read in full.
 *
 * ⚠️ A THIRD ENGINE, NOT AN `enableDrag()` CLIENT — `calendar-span.js:1-19`'s
 * own docblock says so, at the top: "calendar-dnd.js moves an item BETWEEN
 * cells… A bar is a PAIR of dates… so this file owns the pointer on
 * `.is-span`." It never calls `TasksDrag.enable()`; it binds its own
 * `pointerdown`/`pointermove`/`pointerup`/`pointercancel`/`keydown` directly.
 * This file does the same — no `seams.ts` `enableDrag()` call anywhere below.
 * The one thing it BORROWS from the shared engine is `edgeScroll()`/
 * `groundY()`, read straight off `window.TasksDrag` at drift time exactly as
 * `calendar-span.js:466,518,520` does — never `.enable()`.
 *
 * ⚠️ ITS OWN THRESHOLD, DELIBERATELY KEPT SEPARATE — `calendar-span.js:59`'s
 * own `THRESHOLD = 4`, where `web/drag/helpers.ts`'s shared one is `6`
 * (`web/drag/helpers.ts:83`, `chipDrag.ts`/`cardDrag.ts` inherit it transitively through
 * `enableDrag()`). Contract §2.6 says keep both: two different gestures, and
 * `MINE_CAL_SPAN_THRESHOLD` below is this file's own, never imported from or
 * exported to the other engines.
 *
 * ⚠️ MOUSE ONLY — `calendar-span.js:12-20`'s own docblock: a touch screen
 * opens the drawer instead, because a bar reaching across a week of stacked
 * rows has no gesture a finger can pull off. `draggableBy()` below refuses
 * every `pointerType` but `'mouse'`, ported unchanged.
 *
 * ⚠️ THE OPTIMISM IS A DELIBERATE IMPROVEMENT ON BLADE, settled with the user
 * 2026-09-10 (contract §2.2). `calendar-span.js:22-29`'s own bar NEVER moves
 * client-side — only `is-resizing`/`is-saving` classes and a day tint change,
 * and the real position appears only once a full-grid HTML `redraw()`
 * (`:613-704`) returns, because lanes are computed server-side across the
 * whole week. React cannot inject Blade HTML, so this file does not port
 * `redraw()` at all: `onSpanMoving()` reports the CANDIDATE `{startDate,
 * dueDate}` on every cell the gesture crosses (mirroring `markRange()`'s own
 * live tint, `calendar-span.js:386-407`) so the host can paint the bar
 * optimistically — same lane, shifted range — the way a chip already moves
 * live under the pointer. `onSpanMoved()` fires once the write lands, and the
 * host is the one that asks the server to redraw: an Inertia partial
 * `visit()` with `only` (contract §2.3, `BoardHost.tsx:646-655`'s own
 * `redraw()` is the template), NEVER `router.reload()`. This file imports
 * neither `@inertiajs/react` nor `router` — the engine reports facts, same as
 * `cardDrag.ts`/`chipDrag.ts`, and the host decides what a fact means for the
 * screen. ⚠️ A ROLLED-BACK PAINT RESTORES BOTH DATES — `onSpanRefused` always
 * carries the ORIGINAL `{startDate, dueDate}` pair the gesture started from,
 * never just the one end a grip happened to be moving, because a bar has two
 * ends and Blade's own refusal (nothing moved) trivially got this right by
 * never moving anything at all.
 *
 * ⚠️ NEW MARKERS THIS FILE NEEDS, NONE OF THEM IN CONTRACT §0 — declared
 * here per its own rule ("if you need one, add it HERE and say so in your
 * report"):
 *   - `data-start` / `data-due` (bare, unprefixed — matching
 *     `calendar-span.js:328-329`'s own `data-start`/`data-due` spelling, and
 *     `data-task-id`/`data-can-edit`'s own already-established bare,
 *     cross-cutting convention) on `[data-mine-cal-span]` — the bar's own
 *     current pair, read at gesture start.
 *   - `data-mine-cal-span-dragging` (bare) — set on the GRID root for the
 *     life of a gesture, lifting every bar out of hit-testing so `cellAt()`
 *     finds the day cell UNDER a bar rather than the bar itself (mirrors
 *     `.is-span-dragging`, `calendar-span.js:164-178`). ⚠️ FUNCTIONALLY
 *     REQUIRED, NOT COSMETIC — without a CSS rule making
 *     `[data-mine-cal-span-dragging] [data-mine-cal-span] { pointer-events:
 *     none }` (or equivalent), `document.elementFromPoint()` keeps hitting
 *     bars instead of days, reproducing exactly the bug `calendar-span.js`'s
 *     own docblock names: "dragging an end over Friday landed on a
 *     neighbouring bar… and the task was written to Tuesday." `app.css` is
 *     the lead's file — this is flagged, not fixed, in this file's report.
 *   - `data-mine-cal-span-resizing` (bare) — on the bar mid-gesture, mirrors
 *     `.is-resizing`. Visual only; the gesture is correct without it.
 *   - `data-mine-cal-span-saving` (bare) — on the bar while the write is
 *     inflight, mirrors `.is-saving`. Visual only.
 *   - `data-mine-cal-span-target` (bare) — on every day cell the pending
 *     gesture would cover, mirrors `.is-span-target`
 *     (`calendar-span.js:421-430`). Visual only.
 * None of these are CSS-hook markers this engine invented for its own
 * convenience — every one has a direct Blade twin, ported under a name that
 * fits contract §0's `data-mine-cal-*` shape (except the two bare, already-
 * cross-cutting ones).
 *
 * ⚠️ NOT PORTED, RAISED RATHER THAN DECIDED ALONE (contract §3): the
 * continuation-strip click/Enter/Space-to-open-drawer
 * (`calendar-span.js:180-227`, `openContinuation()`). A continuation is a
 * multi-week bar's second/third row, deliberately carrying no `data-task-id`
 * of its own, and opening one needs `openDrawer()` from `../../seams` — not a
 * drag gesture at all, and this batch does not own whichever Tier A component
 * ends up drawing a continuation strip (`MineCalendarGrid.tsx`, if it draws
 * one this stage). This file DOES still port the drag-specific half beside
 * it: the capture-once click-swallow after a real drag/resize
 * (`calendar-span.js:796-814`), because that one exists to stop a PLAIN
 * click on the bar — wherever it opens the drawer — from firing on the very
 * drop the reader just made, which is squarely this engine's own business.
 *
 * ⚠️ THE HOST'S OWN OPTIMISTIC REPAINT UNMOUNTS THE VERY NODE THIS ENGINE IS
 * HOLDING — drag review #3, fixed here rather than in `CalendarHost.tsx`,
 * because the paint itself (a bar moving to a new day on every
 * `onSpanMoving`) is the settled behaviour contract §2 decision 2 asks for.
 * `CalendarHost.tsx`'s `spanRowsFor()` sets the bar's OLD day's lane slot to
 * `null` and mounts a FRESH `MineCalendarChip` on the new day — two different
 * subtrees, so React always unmounts one node and mounts another; no key
 * makes it "the same" DOM element. Losing that element mid-gesture silently
 * breaks three things at once: `setPointerCapture` is implicitly released
 * (spec: capture ends when the capturing element leaves the document), so a
 * release outside the grid stops routing through `container` at all and
 * lands on `dropStrayGesture`'s "write nothing" branch instead; the
 * click-swallow listener (`:796-814` below) ends up armed on an orphaned
 * node, so the click that follows a real drop is never intercepted and the
 * drawer opens over the task the reader just rescheduled; and
 * `-resizing`/`-saving` toggle on a node nobody can see. `reacquireBar()` and
 * `commit()`'s own `liveBar()` below re-resolve the CURRENT node for this
 * `taskId` whenever the held reference goes stale, and re-arm pointer capture
 * on it — the same recovery a real re-parent already needs regardless of
 * which layer causes it.
 *
 * ⚠️ TWO OVERLAPPING GESTURES ON ONE BAR — drag review #5. `commit()` runs
 * detached (nulling `drag` and returning before its own `await` resolves), so
 * a second body-drag or grip-drag on the SAME bar can start, run and commit
 * WHILE an earlier commit for that same `taskId` is still in flight — drag it
 * forward, then drag it again before the first write answers. Without a
 * guard, the first commit's late resolution (a refusal, most dangerously)
 * fires `onSpanMoving`/`onSpanRefused` for the pair it started from, stomping
 * on the second gesture's own live paint or its own in-flight write. A
 * per-task generation counter (`commitGenerations`, the identical idea
 * `driftGeneration` already uses for the rAF loop, scoped per `taskId`
 * because two DIFFERENT bars committing concurrently must not invalidate each
 * other) makes a superseded commit's resolution a no-op: the newer gesture
 * owns the bar's saving indicator and the host's override from the moment it
 * starts, and the older one's answer, whenever it lands, touches nothing.
 */

import { flash, markTaskPending } from '../../seams';
import { t } from '../../t';
import { type WriteResult, post } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { mineChipCanEdit } from './chipDrag';

/** A span bar — the whole bar is its own handle for a body-move; a grip narrows it to one end. `calendar-span.js:311`'s own selector, ported. */
export const MINE_CAL_SPAN_SELECTOR = '[data-mine-cal-span][data-task-id]';

/** One of the bar's two resize grips — contract §0's own `data-mine-cal-span-grip="start"|"end"`. */
export const MINE_CAL_SPAN_GRIP_SELECTOR = '[data-mine-cal-span-grip]';

/** A one-day chip that carries an end grip (`MineCalendarChip`'s `endGrip`, week only) — a bar only while its grip is held. */
const MINE_CAL_GRIP_CHIP_SELECTOR = '[data-mine-cal-chip][data-task-id]';

/** One day cell — contract §0's own `data-mine-cal-day="YYYY-MM-DD"`. */
export const MINE_CAL_DAY_SELECTOR = '[data-mine-cal-day]';

/** How far a mouse must move before this is a drag and not a click — `calendar-span.js:59`'s own, kept separate from `web/drag/helpers.ts`'s shared `6`. See this file's own top docblock. */
export const MINE_CAL_SPAN_THRESHOLD = 4;

// ─────────────────────────────────────────────────────────────────────────
// Pure arithmetic — `span-dates.js`, now SHARED rather than inlined. The
// block that used to stand here said the split was "the lead's to make the
// day a Gantt port needs the identical rule"; §6.5 of
// dev-docs/2026-09-09-pijuapp-my-tasks.md is that day ("import the rule,
// never write a third copy"), and the functions moved whole to
// `resources/js/ui/app/mine/spanRules.ts` — Tier A, because the Gantt screen
// that now shares them is. Re-exported here under the identical names: this
// file's own tests import them from `../spanDrag`, and a move is not a
// reason to rewrite a test.
//
// ⚠️ WHAT DID NOT MOVE, AND THE REASON IS A BUG THE VANILLA ALREADY FIXED
// ONCE. The GATING — `draggableBy()`, and this engine's requirement that a
// bar carry BOTH dates — is not shared and must not be. On a calendar a task
// with a deadline and no start is a chip with a different engine, so a span
// there has a pair by construction; a Gantt bar may honestly have one date,
// and `gantt-drag.js:170` records what demanding a pair did there: "made
// most of a board undraggable for a reason nothing on screen explained".
// `spanRules.ts` is the arithmetic only.
// ─────────────────────────────────────────────────────────────────────────

// ⚠️ IMPORTED *AND* RE-EXPORTED, WHICH IS TWO STATEMENTS AND NOT ONE.
// `export … from` forwards a binding without creating a local one, so the
// engine below — which calls `mineSpanFor()`, `mineSpanPayloadFor()`,
// `mineSpanKeyed()` and `mineSpanChanges()`, and names both types — would
// have compiled to a module whose own functions were not in scope. It fails
// as a `ReferenceError` on the first pointer move, and only there: every
// import of this file still resolves.
import {
  mineSpanChanges,
  mineSpanFor,
  mineSpanKeyed,
  mineSpanPayloadFor,
  type MineSpanDatePair,
  type MineSpanHeld,
} from '@piju/ui/components/app/mine/spanRules';

export type { MineSpanDatePair, MineSpanHeld };
export {
  mineSpanChanges,
  mineSpanFor,
  mineSpanKeyed,
  mineSpanPayloadFor,
};
export { mineSpanDayNumber, mineSpanDayString, mineSpanDaysBetween, mineSpanResized, mineSpanShifted } from '@piju/ui/components/app/mine/spanRules';

// ─────────────────────────────────────────────────────────────────────────
// The engine.
// ─────────────────────────────────────────────────────────────────────────

/** What a drop (or a keyboard commit) settles on. */
export interface MineSpanDrop extends MineSpanDatePair {
  taskId: number;
}

export interface MineSpanDragHandlers {
  /**
   * The gesture's candidate span for this task changed — fires once the drag
   * crosses `MINE_CAL_SPAN_THRESHOLD` and again on every day the pointer
   * newly settles over (`calendar-span.js`'s own `aimAt()`), and once more,
   * synchronously, immediately before a write goes out (pointer release or a
   * keyboard commit). `null` clears the preview — the gesture ended over the
   * day it started on, was cancelled, or was refused. The host applies a
   * non-null span as a client-side optimistic override of the bar's OWN
   * rendered start/due (same lane, shifted range) — see this file's own top
   * docblock.
   */
  onSpanMoving(taskId: number, span: MineSpanDatePair | null): void;
  /**
   * The write landed. The host may now ask the server to redraw (an Inertia
   * partial `visit()` with `only`, never `router.reload()`) for authoritative
   * lanes/geometry; until that answers, keep showing the pair this carries.
   */
  onSpanMoved(drop: MineSpanDrop): void;
  onSpanQueued?(taskId: number): void;
  /**
   * The write was refused. `original` is the pair the gesture STARTED from —
   * always both dates, because a rolled-back paint has to restore the end
   * the gesture was NOT touching too.
   */
  onSpanRefused?(taskId: number, original: MineSpanDatePair, error: string | null): void;
}

/**
 * The engine's handlers: the web's, plus the one write a commit means.
 *
 * ⚠️ `send` IS REQUIRED — `cardDrag.ts`'s split. An optional one with a
 * default would draw a draggable bar that quietly wrote nothing. Its answer is
 * read back as the web's post was: `refused` rolls the paint back and toasts,
 * `queued` marks the task pending, anything else is `onSpanMoved`.
 */
export interface MineSpanEngineHandlers extends MineSpanDragHandlers {
  send(drop: MineSpanDrop): Promise<WriteResult>;
}

/** The web's write for one bar — `POST /items/{id}/schedule`, both dates, admitted to the offline queue when the server cannot be reached. */
export async function postMineSpanMove(drop: MineSpanDrop): Promise<WriteResult> {
  const body = { start_date: drop.startDate, due_date: drop.dueDate };

  return admitUnreachable(
    await post(`/items/${drop.taskId}/schedule`, body, { 'X-Offline-Queue': '1' }),
    { type: 'task.schedule', args: { task_id: drop.taskId, ...body } },
    commandQueue()
  );
}

/** The web's calendar: the engine with {@link postMineSpanMove} as its send. */
export function armMineSpanDrag(container: HTMLElement, handlers: MineSpanDragHandlers): () => void {
  return armSpanDrag(container, { ...handlers, send: postMineSpanMove });
}

/** One `armSpanDrag()` container's live gesture, or none. */
interface SpanDrag {
  bar: Element;
  taskId: number;
  edge: 'start' | 'end' | null;
  /**
   * `Y-m-d` — never actually `null` in practice, since `from` was already
   * found via `.closest(MINE_CAL_DAY_SELECTOR)`, which only matches an
   * element THAT HAS the attribute. Typed non-null (matching `MineSpanHeld`)
   * with a `?? ''` fallback at the one assignment site rather than carrying
   * a nullable type the arithmetic would have to re-guard everywhere it is
   * read — an empty string is not a valid `Y-m-d` either, so `dayNumber()`
   * still answers `null` and the gesture still safely no-ops.
   */
  fromDay: string;
  start: string;
  due: string;
  x: number;
  y: number;
  day: string | null;
  moved: boolean;
  pointerId: number;
  at?: { x: number; y: number };
  ground?: number;
  /** The calendar strip's `scrollLeft` — a page flip moves the day under a still pointer too. */
  groundX?: number;
}

/** Containers whose span engine is registered — a SEPARATE set from `chipDrag.ts`'s/`cardDrag.ts`'s. */
const ARMED = new WeakSet<Element>();

/** The latest handlers for a container, re-read on every commit rather than closed over at arm time — `cardDrag.ts`'s own discipline. */
const HANDLERS = new WeakMap<Element, MineSpanEngineHandlers>();

/**
 * Every armed container's own teardown, set once on the FIRST successful
 * `armMineSpanDrag()` call and returned again by every later call on the same
 * container — `armMineSpanDrag()` is called fresh on every render
 * (`CalendarHost.tsx`'s own docblock: "kept fresh every render"), and every
 * call after the first is a no-op past `ARMED`'s guard, so a caller needs
 * somewhere stable to fetch the REAL teardown from rather than a fresh
 * no-op closure. Drag review finding #10.
 */
const TEARDOWN = new WeakMap<Element, () => void>();

/**
 * Whether this pointer may begin a gesture — `calendar-span.js:243-249`'s own
 * `draggableBy()`, ported unchanged. See this file's own top docblock on why
 * this is mouse-only.
 */
function draggableBy(event: PointerEvent): boolean {
  if (event.button !== undefined && event.button !== 0) {
    return false;
  }

  return event.pointerType === 'mouse';
}

/**
 * The minimal shape this file reads off `window.TasksDrag` — `edgeScroll()`/
 * `groundY()` only, for the edge-scroll drift below. `seams.ts`'s own
 * `TasksDrag` interface types only `enable()` (`enableDrag()`'s own need);
 * extending it for two functions this file alone reads would be a change to
 * a file this batch does not own, so this is a local, narrower cast instead
 * — the same shape `calendar-span.js:466,518,520` itself reads off the
 * global, borrowed rather than called through `.enable()`.
 */
function dragWindow(): { TasksDrag?: { edgeScroll?: (at: { x: number; y: number }) => void; groundY?: () => number; groundX?: () => number } } {
  return window as unknown as { TasksDrag?: { edgeScroll?: (at: { x: number; y: number }) => void; groundY?: () => number; groundX?: () => number } };
}

/**
 * Register the span engine over one calendar GRID, once, and keep its
 * callbacks fresh.
 *
 * @param container The calendar GRID itself (`[data-mine-cal-grid]`) — NOT a
 *        wider shell. `calendar-span.js` binds every listener directly on
 *        `.tasks-calendar`, unlike `calendar-dnd.js`'s own climb to
 *        `.tasks-shell` — this file keeps that asymmetry, so a caller that
 *        hands `armMineChipDrag()` a shell and this function the grid inside
 *        it is matching vanilla, not making a mistake.
 * @returns A teardown — cancels a live gesture, stops the drift loop for
 *          good, and drops the document-level release net. Call it when the
 *          GRID this was armed on is going away (unmount, or a mode switch to
 *          `year`, which has none) — drag review finding #10: nothing
 *          disarmed this engine before, so a drag held across an unmount left
 *          the rAF drift loop running forever against a detached grid. Safe
 *          to ignore for a caller that never tears its container down.
 */
export function armSpanDrag(container: HTMLElement, handlers: MineSpanEngineHandlers): () => void {
  HANDLERS.set(container, handlers);

  if (ARMED.has(container)) {
    // Past the first arm, every later call only needs to refresh HANDLERS
    // (above) — but a caller still needs a real teardown back, not a fresh
    // no-op closure that could never reach this container's actual `drag`.
    return TEARDOWN.get(container) ?? ((): void => undefined);
  }

  ARMED.add(container);

  let drag: SpanDrag | null = null;
  let driftGeneration = 0;

  /**
   * The generation of the latest commit for each task id — drag review #5.
   * Bumped at the START of every `commit()` call; a commit whose own
   * generation no longer matches the map by the time its write answers has
   * been superseded by a later gesture on the SAME bar and touches nothing.
   */
  const commitGenerations = new Map<number, number>();

  /** The day cell under a point — `calendar-span.js:164-178`'s own `cellAt()`. See this file's own top docblock on why `data-mine-cal-span-dragging` needs a CSS twin. */
  function cellAt(x: number, y: number): Element | null {
    const already = container.hasAttribute('data-mine-cal-span-dragging');

    if (!already) {
      container.setAttribute('data-mine-cal-span-dragging', '');
    }

    const found = document.elementFromPoint(x, y);

    if (!already) {
      container.removeAttribute('data-mine-cal-span-dragging');
    }

    return found === null ? null : found.closest(MINE_CAL_DAY_SELECTOR);
  }

  /**
   * Re-resolve the live node for the gesture's own bar, and re-arm pointer
   * capture on it — see this file's own top docblock, drag review #3. Called
   * at the top of every handler that is about to read or mutate `drag.bar`
   * across a frame boundary (a real gap in which the host's own repaint may
   * already have unmounted it); a no-op whenever the held reference is still
   * connected, which is every gesture whose day never changed under it.
   */
  function reacquireBar(): void {
    if (drag === null || drag.bar.isConnected) {
      return;
    }

    // A bar redrawn in two strip panes: the one in the pane under the pointer (calendar-scroll plan, C).
    const bars = Array.from(container.querySelectorAll(`${MINE_CAL_SPAN_SELECTOR}[data-task-id="${drag.taskId}"]`));
    const pane = drag.at === undefined || bars.length < 2 ? null : document.elementFromPoint(drag.at.x, drag.at.y)?.closest('[data-mine-cal-page]');
    const found = bars.find((bar) => pane?.contains(bar)) ?? bars[0] ?? null;

    if (found === null) {
      // The redraw dropped the bar entirely (a real Inertia response landed
      // mid-drag) — nothing left to hold onto; later handlers still guard on
      // `drag`/`held` being non-null and simply do their best with the stale
      // reference, matching how a mid-air redraw is already handled elsewhere
      // in this file.
      return;
    }

    drag.bar = found;

    try {
      found.setPointerCapture(drag.pointerId);
    } catch {
      /* Capture is a nicety; the release net still fires. */
    }
  }

  /** Tint every day the gesture would cover, and none of the others — `calendar-span.js:421-430`'s own `markRange()`. `Y-m-d` sorts lexicographically the same as chronologically, so the string comparison is exact. */
  function markRange(span: MineSpanDatePair | null): void {
    const cells = container.querySelectorAll(MINE_CAL_DAY_SELECTOR);

    for (const cell of Array.from(cells)) {
      const day = cell.getAttribute('data-mine-cal-day');
      const inside = span !== null && day !== null && day >= span.startDate && day <= span.dueDate;

      cell.toggleAttribute('data-mine-cal-span-target', inside);
    }
  }

  /** `calendar-span.js:397-407`'s own `aimAt()` — re-tints and re-reports only when the day under the pointer actually changes. */
  function aimAt(at: { x: number; y: number }): void {
    if (drag === null) {
      return;
    }

    const cell = cellAt(at.x, at.y);
    const day = cell === null ? null : cell.getAttribute('data-mine-cal-day');

    if (day === drag.day) {
      return;
    }

    drag.day = day;

    const span = mineSpanFor(drag);

    markRange(span);
    HANDLERS.get(container)?.onSpanMoving(drag.taskId, span);
  }

  /** `calendar-span.js:458-482`'s own `startDrift()` — a no-op wherever `web/drag/engine.ts` has not loaded `edgeScroll`/`groundY`, exactly as vanilla degrades. */
  function startDrift(): void {
    const tasksDrag = dragWindow().TasksDrag;

    if (drag === null || tasksDrag?.edgeScroll === undefined || tasksDrag.groundY === undefined) {
      return;
    }

    drag.ground = tasksDrag.groundY();
    drag.groundX = tasksDrag.groundX?.() ?? 0;

    const generation = ++driftGeneration;

    window.requestAnimationFrame(() => {
      driftFrame(generation);
    });
  }

  /** `calendar-span.js:513-530`'s own `driftFrame()` — carries the page under a drag whose end has scrolled off-screen. A counter, not a boolean: a queued frame waking into the NEXT gesture must not scroll it. */
  function driftFrame(generation: number): void {
    const tasksDrag = dragWindow().TasksDrag;

    if (
      generation !== driftGeneration ||
      drag === null ||
      !drag.moved ||
      drag.at === undefined ||
      tasksDrag?.edgeScroll === undefined ||
      tasksDrag.groundY === undefined
    ) {
      return;
    }

    tasksDrag.edgeScroll(drag.at);

    const ground = tasksDrag.groundY();
    const groundX = tasksDrag.groundX?.() ?? 0;

    // Either axis: a strip page flip (calendar-scroll plan, C) moves the day
    // under a still pointer sideways while `groundY` stands still.
    if (ground !== drag.ground || groundX !== drag.groundX) {
      drag.ground = ground;
      drag.groundX = groundX;
      aimAt(drag.at);
    }

    window.requestAnimationFrame(() => {
      driftFrame(generation);
    });
  }

  function dropNet(): void {
    document.removeEventListener('pointerup', dropStrayGesture);
    document.removeEventListener('pointercancel', dropStrayGesture);
  }

  /** `calendar-span.js:270-282`'s own `dropStrayGesture()` — the release net for a gesture whose `setPointerCapture` was refused and whose release then lands outside the grid. Writes nothing, deliberately: there is no day under a release this file never saw. */
  function dropStrayGesture(): void {
    dropNet();

    if (drag === null) {
      return;
    }

    reacquireBar();

    const held = drag;

    drag = null;
    driftGeneration++;
    held.bar.removeAttribute('data-mine-cal-span-resizing');
    markRange(null);
    container.removeAttribute('data-mine-cal-span-dragging');
    HANDLERS.get(container)?.onSpanMoving(held.taskId, null);
  }

  /**
   * Send a pair of dates, then report what came back — `calendar-span.js:545-573`'s
   * own `write()`, minus the HTML `redraw()` this file deliberately does not
   * port (see this file's own top docblock). ONE PATH FOR BOTH GESTURES: a
   * drag and a key press differ in how they arrive at the pair and in
   * nothing after it.
   *
   * ⚠️ TWO GUARDS AGAINST THE HOST'S OWN REPAINT, BOTH FROM THIS FILE'S OWN
   * TOP DOCBLOCK: `liveBar()` re-resolves the CURRENT node for `taskId`
   * whenever the one this call started with has been unmounted (drag review
   * #3), so the `-saving` mark lands on (and comes back off) whatever node is
   * actually on screen; `isLatest()` makes a commit superseded by a LATER
   * gesture on the same bar a no-op once its own write answers (drag review
   * #5), so an earlier write's late refusal or success can never stomp on a
   * newer gesture's own paint.
   */
  async function commit(initialBar: Element, taskId: number, payload: MineSpanDatePair, original: MineSpanDatePair, onSettled?: () => void): Promise<void> {
    let bar = initialBar;

    function liveBar(): Element {
      if (!bar.isConnected) {
        const found = container.querySelector(`${MINE_CAL_SPAN_SELECTOR}[data-task-id="${taskId}"]`);

        if (found !== null) {
          bar = found;
        }
      }

      return bar;
    }

    const generation = (commitGenerations.get(taskId) ?? 0) + 1;

    commitGenerations.set(taskId, generation);

    function isLatest(): boolean {
      return commitGenerations.get(taskId) === generation;
    }

    liveBar().setAttribute('data-mine-cal-span-saving', '');
    HANDLERS.get(container)?.onSpanMoving(taskId, payload);

    const result = await HANDLERS.get(container)!.send({ taskId, startDate: payload.startDate, dueDate: payload.dueDate });

    if (!isLatest()) {
      // A later gesture on this SAME bar has already taken over — it owns
      // the saving indicator and the host's override now, and it will report
      // its own resolution when ITS OWN write answers. Touching anything
      // here (clearing `-saving`, or firing a handler with this commit's
      // stale pair) would stomp on that newer gesture. Drag review #5.
      onSettled?.();

      return;
    }

    liveBar().removeAttribute('data-mine-cal-span-saving');

    if (result.kind === 'refused') {
      onSettled?.();
      HANDLERS.get(container)?.onSpanMoving(taskId, null);
      HANDLERS.get(container)?.onSpanRefused?.(taskId, original, result.error);
      // ⚠️ `span_move_failed`, `calendar-span.js:571`'s own key, via `flash()`
      // rather than a thrown `Error` — this file has no `web/drag/engine.ts` `onDrop`
      // wrapper to catch one, so it raises the toast itself, the way
      // vanilla's own `warn()` does.
      flash(result.error !== null && result.error !== '' ? result.error : t('span_move_failed'), 'danger');

      return;
    }

    if (result.kind === 'queued') {
      markTaskPending(taskId);
      HANDLERS.get(container)?.onSpanQueued?.(taskId);

      return;
    }

    HANDLERS.get(container)?.onSpanMoved({ taskId, startDate: payload.startDate, dueDate: payload.dueDate });
  }

  container.addEventListener('pointerdown', (event: PointerEvent): void => {
    // ⚠️ ONE GESTURE AT A TIME — `calendar-span.js:294-302`'s own rule: a
    // live gesture keeps the engine, so a second press on another bar is
    // ignored rather than reassigning `drag` out from under the first.
    if (drag !== null || !draggableBy(event)) {
      return;
    }

    const target = event.target;
    const grip = target instanceof Element ? target.closest(MINE_CAL_SPAN_GRIP_SELECTOR) : null;
    // A one-day chip's end grip (week only, calendar-scroll plan H): the chip is the bar.
    const bar = target instanceof Element ? (target.closest(MINE_CAL_SPAN_SELECTOR) ?? grip?.closest(MINE_CAL_GRIP_CHIP_SELECTOR) ?? null) : null;

    if (bar === null || !mineChipCanEdit(bar)) {
      return;
    }

    const from = cellAt(event.clientX, event.clientY);

    if (from === null) {
      return;
    }

    const taskIdRaw = bar.getAttribute('data-task-id');
    const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);
    const due = bar.getAttribute('data-due');
    // A one-day chip writes `data-start=""`: its start is its due.
    const start = bar.getAttribute('data-start') || due;

    if (!Number.isFinite(taskId) || start === null || due === null) {
      return;
    }

    const edgeRaw = grip?.getAttribute('data-mine-cal-span-grip') ?? null;

    drag = {
      bar,
      taskId,
      edge: edgeRaw === 'start' || edgeRaw === 'end' ? edgeRaw : null,
      fromDay: from.getAttribute('data-mine-cal-day') ?? '',
      start,
      due,
      x: event.clientX,
      y: event.clientY,
      day: null,
      moved: false,
      pointerId: event.pointerId,
    };

    document.addEventListener('pointerup', dropStrayGesture);
    document.addEventListener('pointercancel', dropStrayGesture);
    container.setAttribute('data-mine-cal-span-dragging', '');

    // ⚠️ TRY/CAUGHT, WHERE `calendar-span.js:352`'s OWN CALL IS BARE — a
    // small, precedented hardening over vanilla rather than a silent
    // divergence. Vanilla's own comment on `dropStrayGesture()` already
    // anticipates this call refusing ("setPointerCapture throws for a
    // pointer the browser no longer considers active") and relies on an
    // uncaught exception being swallowed at the browser's own event-dispatch
    // boundary — true in a real browser, not a contract worth leaning on
    // silently. `Rail.tsx:485-489` already wraps the identical call in this
    // codebase for the identical reason ("Capture is a nicety; the window
    // listener still fires") — the release net below (`dropStrayGesture` on
    // `document`) is what actually recovers a refused capture either way.
    try {
      bar.setPointerCapture(event.pointerId);
    } catch {
      /* Capture is a nicety; the release net still fires. */
    }

    // A drag over text selects it otherwise, and the selection then rides the
    // pointer instead of the bar.
    event.preventDefault();
  });

  container.addEventListener('pointermove', (event: PointerEvent): void => {
    if (drag === null) {
      return;
    }

    if (
      !drag.moved &&
      Math.abs(event.clientX - drag.x) <= MINE_CAL_SPAN_THRESHOLD &&
      Math.abs(event.clientY - drag.y) <= MINE_CAL_SPAN_THRESHOLD
    ) {
      return;
    }

    if (!drag.moved) {
      drag.moved = true;
      startDrift();
    }

    // The host's own repaint may have unmounted `drag.bar` since the last
    // frame — reacquire the live node (and its pointer capture) before
    // touching it. Drag review #3.
    reacquireBar();

    drag.bar.setAttribute('data-mine-cal-span-resizing', '');
    drag.at = { x: event.clientX, y: event.clientY };
    aimAt(drag.at);
  });

  container.addEventListener('pointerup', (event: PointerEvent): void => {
    if (drag === null) {
      return;
    }

    // Reacquire BEFORE `held` is captured — see drag review #3, and the
    // `pointermove` listener's identical call above.
    reacquireBar();

    const held = drag;

    drag = null;
    driftGeneration++;
    markRange(null);
    held.bar.removeAttribute('data-mine-cal-span-resizing');

    // ⚠️ THE DAY UNDER THE RELEASE, not the day under the last move —
    // `calendar-span.js:774-780`'s own reason: the browser coalesces
    // `pointermove`, so a fast drag can deliver its final move short of
    // where the button actually came up.
    const released = cellAt(event.clientX, event.clientY);

    held.day = (released === null ? null : released.getAttribute('data-mine-cal-day')) ?? held.day;

    dropNet();
    container.removeAttribute('data-mine-cal-span-dragging');

    const payload = mineSpanPayloadFor(held);

    if (payload === null) {
      HANDLERS.get(container)?.onSpanMoving(held.taskId, null);

      return;
    }

    // ⚠️ THE CLICK THAT FOLLOWS A DRAG IS NOT A CLICK —
    // `calendar-span.js:796-814`'s own reason, ported: without this,
    // whatever opens the bar on a plain click (the Tier A component's own
    // `onPress`, or a document-level delegated handler — either way, not
    // this file's concern) would fire on the very drop the reader just made.
    // Taken back on refusal, so a reader whose drag failed and who clicks
    // again to fix it by hand is not left with a swallowed click.
    function swallow(click: Event): void {
      click.stopPropagation();
      click.preventDefault();
    }

    held.bar.addEventListener('click', swallow, { capture: true, once: true });

    void commit(held.bar, held.taskId, payload, { startDate: held.start, dueDate: held.due }, () => {
      held.bar.removeEventListener('click', swallow, true);
    });
  });

  container.addEventListener('pointercancel', (): void => {
    if (drag === null) {
      return;
    }

    reacquireBar();

    const held = drag;

    dropNet();
    held.bar.removeAttribute('data-mine-cal-span-resizing');
    drag = null;
    driftGeneration++;
    markRange(null);
    container.removeAttribute('data-mine-cal-span-dragging');
    HANDLERS.get(container)?.onSpanMoving(held.taskId, null);
  });

  // ⚠️ THE KEYBOARD GESTURE — `calendar-span.js:205-227`'s own `Shift`/`Alt`
  // + Arrow branch only; the `Enter`/`' '` → `openContinuation()` branch is
  // NOT ported here, see this file's own top docblock.
  container.addEventListener('keydown', (event: KeyboardEvent): void => {
    const target = event.target;
    const bar = target instanceof Element ? target.closest(MINE_CAL_SPAN_SELECTOR) : null;

    if (bar === null || !mineChipCanEdit(bar)) {
      return;
    }

    const start = bar.getAttribute('data-start');
    const due = bar.getAttribute('data-due');

    if (start === null || due === null) {
      return;
    }

    const payload = mineSpanKeyed({ key: event.key, shiftKey: event.shiftKey, altKey: event.altKey }, start, due);

    if (payload === null || !mineSpanChanges(payload, start, due)) {
      return;
    }

    const taskIdRaw = bar.getAttribute('data-task-id');
    const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);

    if (!Number.isFinite(taskId)) {
      return;
    }

    // The grid scrolls on a bare arrow; this one is ours.
    event.preventDefault();
    void commit(bar, taskId, payload, { startDate: start, dueDate: due });
  });

  /**
   * Tear down this grid's engine for good — drag review #10. Stops the drift
   * loop (bumping `driftGeneration` makes any already-queued `driftFrame`
   * a no-op, `:515` above), cancels a live gesture without touching host
   * state (nobody is left mounted to receive it, and the grid may already be
   * detached), and drops the document-level release net a live gesture would
   * otherwise leave behind forever. Does NOT unbind `container`'s own
   * listeners — the container is the thing going away, so they leave with
   * it; a `pointerdown` on a truly detached node fires nothing.
   */
  const teardown = (): void => {
    driftGeneration++;

    if (drag !== null) {
      const held = drag;

      drag = null;
      dropNet();
      held.bar.removeAttribute('data-mine-cal-span-resizing');
      markRange(null);
      container.removeAttribute('data-mine-cal-span-dragging');
    }
  };

  TEARDOWN.set(container, teardown);

  return teardown;
}

/**
 * Tear down a container's span engine without having to re-supply handlers
 * just to reach the teardown `armMineSpanDrag()` already returned — for a
 * caller like `CalendarHost.tsx`'s own unmount effect, which knows only the
 * DOM node, not the handlers object the LAST render armed it with. A no-op
 * for a container this file never armed. Drag review finding #10.
 */
export function disarmMineSpanDrag(container: Element): void {
  TEARDOWN.get(container)?.();
}
