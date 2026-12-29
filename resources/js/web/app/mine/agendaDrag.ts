/**
 * `/mine`'s agenda (`cal=day`/`cal=days`) — the hour grid's five gestures:
 * move a time block, resize a time block from either grip, and drag a task
 * chip onto the clock, the all-day band, or the "No due date" pile. A block
 * and an already-timed task chip share one wrapper shape on screen, so this
 * file also resizes a bare task chip from its own grip — see this file's own
 * report for why that sixth row exists beside the five the contract names.
 *
 * Ports `resources/js/app/agenda.js` (5,056 lines) — specifically the
 * `pointerdown` → `pointermove`/`track()` → `finish()`/`finishBlock()`/
 * `revert()` pipeline, quoted in full at
 * `stage4b-agenda-drag.md`. That document is this file's specification;
 * everything below cites it by section (`§n`) rather than re-deriving it.
 *
 * ⚠️ IT IMPORTS `web/drag/engine.ts` BEFORE IT BINDS ANYTHING, exactly as every other
 * engine in this directory does (`chipDrag:282`, `rowDrag:552`,
 * `cardDrag:313`, `columnDrag:332`, `sectionDrag:390`). It borrows seven
 * utilities off `window.TasksDrag` and every read is a `?.` with a fallback,
 * so for one stage this file armed WITHOUT the import and failed silently:
 * no edge-scroll (a day is ~2,300px inside a ~790px pane, so a chip could
 * not be dragged between the band and the pile at all), no scroll
 * compensation (a pane scrolled 192px under a parked pointer wrote a minute
 * 192px wrong — the line `agenda.js:3125-3136` exists because "the page
 * drifted 264px under a parked finger"), no touch-scroll refusal (the page
 * panned under the finger for the whole drag), and no haptic. And it was
 * NON-DETERMINISTIC: land on `?view=list` first and another engine's own
 * import had already put `TasksDrag` there, so the same gesture worked or
 * did not depending on how the reader arrived. Nothing binds until the
 * import lands — see `armMineAgendaDrag()` below.
 *
 * ⚠️ AND THE `[data-agenda-canvas]` RULE NOW CARRIES THE WHOLE WEIGHT.
 * `agenda.js:850-856` arms its own `.tasks-shell` listeners only if
 * `document.querySelectorAll('[data-agenda-canvas]')` is non-empty AND
 * `window.TasksDrag` exists. It used to fail on the second condition here;
 * with `web/drag/engine.ts` loaded it is contract §0's one rule — React's hour grid
 * never emits `data-agenda-canvas` — keeping two engines off every press.
 *
 * ⚠️ A CONTINUOUS-VALUE GESTURE, NOT `enableDrag()`'s ZONE MODEL —
 * `spanDrag.ts` is this file's architectural template for OWNING its own
 * pointer lifecycle, and `spanDrag.ts`'s own docblock states the boundary:
 * this file borrows `edgeScroll()`/`groundY()` off `window.TasksDrag`
 * exactly as that one does, never `.enable()`. Unlike a span bar (which
 * jumps whole days), a block's position is a NUMBER OF MINUTES computed
 * fresh every frame from raw pixels, so `enableDrag()`'s "insert between
 * two siblings" model has nothing to offer here.
 *
 * ⚠️ WHERE THIS FILE DELIBERATELY DOES NOT FOLLOW `spanDrag.ts` — captures
 * on the CONTAINER, not the chip. `agenda.js` itself calls
 * `shell.setPointerCapture(event.pointerId)` (§3), not
 * `chip.setPointerCapture(...)`; `calendar-span.js` (spanDrag.ts's own
 * source) captures on the BAR, which is why THAT file needs `reacquireBar()`
 * — the host's own optimistic repaint can unmount the very node holding
 * capture. Capturing on `container` (the stable host root batch H owns, not
 * the per-occupant chip/block a redraw can replace) sidesteps that class of
 * bug at the root rather than patching around it: pointer events keep
 * arriving at `container` regardless of what batch H mounts or unmounts
 * underneath. ⚠️ AND THE CLICK SWALLOWER GOES ON `window`, NOT ON A NODE,
 * for exactly that reason: a captured pointer makes the browser fire the
 * `click` at the CAPTURING CONTAINER and never at the chip the press began
 * on. `agenda.js:3170-3175` is the trap quoted; `:2544-2559` is the answer,
 * ported whole — `window`, capture phase, and an unconditional 400 ms
 * expiry, because a listener that only removes itself when a click actually
 * arrives survives a drag that ends without one and eats the reader's NEXT
 * genuine click instead.
 *
 * ⚠️ NO DOM SURGERY. `agenda.js`'s `adopt()`/`release()`/`shelve()` move a
 * real node between containers and its `draw()` writes CSS custom
 * properties every frame; none of that has an analogue here; a block
 * wrapper is React state, not a node this file can create or destroy. This
 * file reports the CANDIDATE geometry through `MineAgendaDragHandlers` on
 * every tracked frame (`onBlockMoving`/`onBlockResizing`/`onChipMoving`/
 * `onChipResizing`) and the settled fact once a write lands or is refused;
 * the host is the one that turns a fact into a paint. That is the
 * "state, not DOM" split `revert()`'s own section below asks a port to
 * design — see the four families' own docs for the exact contract, because
 * batch H codes against them.
 *
 * ⚠️ TWO OVERLAPPING GESTURES ON ONE OCCUPANT — the identical hazard
 * `spanDrag.ts`'s drag review #5 names. A write for occupant X can still be
 * in flight (this file's own `finish()` does not await it) when a SECOND
 * gesture starts on the SAME occupant. A per-subject generation counter
 * (`commitGenerations`, keyed `"block:<id>"`/`"task:<id>"` so the two id
 * spaces cannot collide) makes a superseded write's late answer a no-op —
 * the newer gesture owns the live paint and the eventual settle.
 *
 * ⚠️ NEW MARKERS, NONE IN CONTRACT §0 — declared here per its own rule.
 *   - `data-mine-agenda-dragging` (bare) — set on `container` for the
 *     duration of every `document.elementFromPoint()` hit-test this file
 *     makes (move/adopt only; a resize never hit-tests). Mirrors
 *     `spanDrag.ts`'s `data-mine-cal-span-dragging` lift, for the identical
 *     structural reason: without a CSS rule making
 *     `[data-mine-agenda-dragging] [data-mine-agenda-block] { pointer-events:
 *     none }`, a block dragged near the grid's own bottom edge could have
 *     its OWN rendered rectangle answer "what is under the pointer" instead
 *     of the pile/band actually beneath it — the risk is smaller here than a
 *     multi-day bar's (an agenda block is never DOM-parented under the
 *     wrong day the way a span bar can be), but not zero at that one
 *     boundary, and the fix is one CSS rule either way. `app.css` is the
 *     lead's file — flagged, not fixed, in this file's report.
 *   - `body.tasks-dragging` — not a marker of this file's own but the
 *     page's, and the one other modules read. `live.js:333-337`'s `busy()`
 *     refuses a live re-ask while it is set and names `agenda.js` as the
 *     caller it exists for; without it a `tasks:task-updated` arriving
 *     mid-drag redrew the page under the pointer and the held block snapped
 *     back, with the release then writing against geometry the reader could
 *     no longer see. Added where `agenda.js` adds it (`:3002`, a served
 *     touch hold; `:3213`, the first moved frame) and removed where it
 *     removes it (`:3457`), plus on teardown. It also carries `app.css`'s
 *     own `grabbing` cursor and its text-selection suppression.
 * No other marker is touched: target highlighting (which band/pile/canvas is
 * "live" under the pointer) is fully derivable by the host from a non-null
 * `onBlockMoving`/`onChipMoving` payload alone, so this file sets no separate
 * `-target` attribute the way `spanDrag.ts` does for day cells.
 *
 * ⚠️ THE RESIZE NO-OP GUARD (contract, `agenda.js:3524-3528`) — checked
 * BEFORE the task/block fork, for both, and only once the gesture has
 * actually crossed the 4px threshold (`moved`). `drawnStart`/`drawnMinutes`
 * are genuinely OPTIONAL fields on `HeldGesture`, absent rather than
 * defaulted, until the first tracked frame — an unmoved press never reaches
 * the comparison at all (mirrors `!settled.moved`'s own early return), and a
 * moved-then-settled-back press compares two real numbers rather than a
 * default against a real one.
 *
 * ⚠️ WHAT THIS FILE COULD NOT FULLY VERIFY OR CHOSE TO SIMPLIFY — named
 * here, and again at each call site:
 *   1. `crossesThisDay()` (spec §3.8) — ported as `refusesCrossDaySpan()`
 *      below, using the SAME `data-start`/`data-due` pair
 *      `MineCalendarChip.tsx:595-596,606-607` already stamps on every
 *      calendar chip (confirmed by reading that file; contract §0 does not
 *      list these two, matching that file's own "not in the contract's §0
 *      table" note). What this file could NOT confirm, without reading
 *      `stage4b-fixtures.md`/`stage4b-explore-markup.md` (outside this
 *      batch's required reading): whether `MineDaysAgendaColumn.timed[]`
 *      ever actually presents one multi-day task on more than one column at
 *      once, which is the only way this refusal is reachable at all. Ported
 *      because the data plainly exists and the spec names the behaviour;
 *      flagged because the one link that would make it reachable is
 *      unverified.
 *   2. `unfoldFor()` (spec §4) is not ported, and it is the one half of the
 *      fold contract this file cannot close: unfolding is host state. The
 *      CLAMPS are ported in full — `windowBoundsOf()` reads
 *      `data-window-start`/`data-window-end` back off the canvas under the
 *      pointer on EVERY frame, exactly as vanilla re-reads `windowStart()`/
 *      `windowEnd()` ("READ EVERY TIME, never cached") — so a move, an
 *      adopt and a head resize can no longer write a minute into a band the
 *      reader cannot see. Clamping against the whole day instead was worth
 *      8 hours: on a folded day (`data-window-start="480"`, which is EVERY
 *      ordinary day) the same drop wrote 09:20 where Blade wrote 17:30, and
 *      a head grip pulled above the window top wrote `07:00` where Blade,
 *      pinned at the top, wrote nothing at all. What is still missing is
 *      vanilla's other half: a FOOT resize grown past the late fold is
 *      deliberately NOT clamped (`agenda.js:3284` does not clamp it
 *      either), and vanilla then unfolds the band under it. Here it is
 *      written, correctly, into a band that stays folded. Only
 *      `AgendaHost.tsx` can open one; named in this file's report.
 *   3. `tasks:block-resized` — vanilla dispatches this `CustomEvent` on a
 *      successful block resize so `planner.js` can adjust its running
 *      total. `planner.js` is Blade-`/plan`-only (grep confirms no listener
 *      anywhere under `resources/js/web/`), so on React `/mine` there is
 *      nothing to reach; not dispatched. `onBlockResized`'s own payload
 *      already carries the settled `{start, minutes}`, and the host holds
 *      the prior value itself, so a future React running-total can derive
 *      the same fact without this file inventing a bus for it.
 *   4. Vanilla's forced-open tooltip on a mouse/grip cross-day refusal
 *      (`refuse()`, spec §3.8) has no analogue here — a React chip carries
 *      no UIkit tooltip to force open. `refuse()`'s OWN second branch is
 *      ported instead: the notification, with the same
 *      `span_not_on_a_clock` sentence, under vanilla's own condition
 *      (`agenda.js:2846-2852`) — a mouse press IS the gesture and a grip
 *      means "drag me" and nothing else, so both are answered; a finger on
 *      a chip's body is a tap until 300ms have gone by and is met with the
 *      silence the product already gives it.
 *
 * ⚠️ TOUCH NEEDS ITS OWN HOLD, WHICH `spanDrag.ts` DOES NOT HAVE —
 * `spanDrag.ts` is mouse-only by its own docblock (a bar reaching across a
 * stacked week has no gesture a finger can pull off); an agenda block does,
 * and `agenda.js` itself arms one (spec §3.11-12). `Hold.needsHold`/
 * `Hold.HOLD_MS`/`Hold.stillHolding`/`Hold.buzz`/`Hold.refuseTouchScroll`/
 * `Hold.refuseContextMenu`/`Hold.INTERACTIVE` are borrowed off
 * `window.TasksDrag` beside `edgeScroll`/`groundY`, with the same defensive,
 * narrower local cast `spanDrag.ts`'s own `dragWindow()` uses rather than
 * widening `seams.ts`'s typed `TasksDrag` interface (that interface types
 * only `.enable()`, for `enableDrag()`'s own callers, which this file is
 * not).
 */

import { flash, markTaskPending } from '../../seams';
import { t } from '../../t';
import { minutesAt, rowTopsFrom, stripAt } from '../../../ui/app/mine/agendaCalc';
import { type Json, type WriteResult, post } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { mineChipCanEdit, MINE_ARRANGE_OVERDUE_SELECTOR, MINE_CAL_UNDATED_SELECTOR } from './chipDrag';

// ─────────────────────────────────────────────────────────────────────────
// Vocabulary — contract §0, plus this file's own `data-mine-agenda-dragging`
// (see this file's own top docblock).
// ─────────────────────────────────────────────────────────────────────────

/** One day column's hour canvas. */
export const MINE_AGENDA_CANVAS_SELECTOR = '[data-mine-agenda-canvas]';
/** A positioned block wrapper — also carries `data-start`/`data-minutes`, both MINUTES, never confused with the chip's own date-valued `data-start`/`data-due` (see `refusesCrossDaySpan()` below). */
export const MINE_AGENDA_BLOCK_SELECTOR = '[data-mine-agenda-block]';
/** One of the two resize grips. */
export const MINE_AGENDA_GRIP_SELECTOR = '[data-mine-agenda-grip]';
/** One all-day cell — the node that directly parents that day's chips. */
export const MINE_AGENDA_BAND_SELECTOR = '[data-mine-agenda-band]';
/** The chip inside a block or a band cell — identity lives here, never on the wrapper. */
export const MINE_AGENDA_CHIP_SELECTOR = '[data-mine-cal-chip]';
/** The "No due date" pile — already exists (contract §0); re-exported rather than respelled so the two engines cannot drift, `spanDrag.ts`'s own reason for borrowing `mineChipCanEdit`. */
export const MINE_AGENDA_UNDATED_SELECTOR = MINE_CAL_UNDATED_SELECTOR;

/** `agenda.js:3166`'s own threshold — kept separate from `web/drag/helpers.ts`'s shared `6` (contract §2.7, §8). */
export const MINE_AGENDA_MOVE_THRESHOLD = 4;

const STEP = 5;
const MIN_MINUTES = 5;
const DEFAULT_MINUTES = 60;
const DAY_MINUTES = 1440;
const FALLBACK_HOUR_HEIGHT = 96;
const FALLBACK_HOLD_MS = 300;
const FALLBACK_HOLD_SLOP = 10;
const FALLBACK_INTERACTIVE = 'input, select, textarea, button, a, label, option';
/** `agenda.js:3002`/`:3213` add it and `:3457` removes it — and `live.js:333-337`'s own `busy()` reads exactly this class, naming `agenda.js` as the caller it exists for. See this file's own top docblock. */
const DRAGGING_CLASS = 'tasks-dragging';
/** `agenda.js:2545`'s own 400ms. ⚠️ THE SWALLOWER HAS TO EXPIRE — see `swallowNextClick()` below. */
const CLICK_SWALLOW_MS = 400;

// ─────────────────────────────────────────────────────────────────────────
// Pure geometry — `agenda.js` §1, ported. TEMPORARY: contract §4 assigns
// these (as `snap`/`minutesAt`/`clampStart`/`clampLength`/`hhmm`) to batch
// T's `resources/js/ui/app/mine/agendaCalc.ts`, which does not exist yet at
// the time of this batch's work (confirmed: the directory has no such file).
// Kept IN this file rather than blocked on a file this batch does not own —
// `spanDrag.ts`'s own top docblock states the identical reasoning for
// `span-dates.js`'s arithmetic ("this batch's owned-file list names
// spanDrag.ts and nothing else... that split is the lead's to make"). Once
// `agendaCalc.ts` lands, these five should be deleted here and imported from
// there instead — said again in this file's own report.
// ─────────────────────────────────────────────────────────────────────────

/** `agenda.js:192-196`'s own `snap()` — NEAREST multiple of `step`, never floored. */
export function mineAgendaSnap(minutes: number, step: number = STEP): number {
  const size = step || STEP;

  return Math.round(minutes / size) * size;
}

/** `agenda.js:206-208`'s own `minutesAt()` — unsnapped, unclamped pixel-to-minute conversion relative to the drawn window's own top. */
export function mineAgendaMinutesAt(offsetY: number, hourHeight: number, windowStart: number, rows?: readonly number[]): number {
  return minutesAt(offsetY, hourHeight, windowStart, rows);
}

/** Plan §11: the canvas's own `data-row-tops` (a folded mid-day stretch), or `undefined` — then every conversion stays linear. */
export function agendaRowsOf(canvas: Element | null): number[] | undefined {
  return rowTopsFrom(canvas?.getAttribute('data-row-tops'));
}

/** The minute drawn under a viewport `y` on `canvas`, through its row tops as they are now — unsnapped. */
function minuteUnder(canvas: Element, y: number, hour: number): number {
  return mineAgendaMinutesAt(y - canvas.getBoundingClientRect().top, hour, windowBoundsOf(canvas).start, agendaRowsOf(canvas));
}

/** Records the minute under the press (plan §11) — see `HeldGesture.pressMinute`. */
function pressAt(h: HeldGesture): void {
  h.pressMinute = h.canvas === null ? undefined : minuteUnder(h.canvas, h.pointerStart, h.hour);
  h.pressFolded = agendaRowsOf(h.canvas) !== undefined;
}

/** `agenda.js:238-244`'s own `clampStart()` — also the head resize's own bound, with `minutes = MIN_MINUTES` and `windowEnd` = the foot; see this file's own resize computation below. `Math.max` last, so a window too short for the block answers its own top rather than something above it. */
export function mineAgendaClampStart(start: number, minutes: number, windowStart: number, windowEnd: number = DAY_MINUTES): number {
  const last = windowEnd - minutes;

  return Math.max(windowStart, Math.min(start, last));
}

/** `agenda.js:285-287`'s own `clampLength()` — floor `MIN_MINUTES` applied last, so a very late start can still answer `MIN_MINUTES` even past midnight; callers are expected to have already clamped `start`. */
export function mineAgendaClampLength(minutes: number, start: number): number {
  return Math.max(MIN_MINUTES, Math.min(minutes, DAY_MINUTES - start));
}

/** `agenda.js:343-348`'s own `hhmm()` — clamps into `[0, 1439]` BEFORE formatting; can never emit `24:00` (that is `endClock()`'s alone, and this file never needs a display-only face). */
export function mineAgendaHhmm(minutes: number): string {
  const whole = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  const hour = Math.floor(whole / 60);
  const minute = whole % 60;

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * `agenda.js:1461-1484`'s own `mayMove()`. ⚠️ A BLOCK HAS NO `can_edit` AND
 * IS STILL DRAGGABLE — `MineCalendarChip.tsx`'s own block branch
 * (`:604-616`) sets no `identity.canEdit` at all, confirmed by reading it;
 * `data-block-id` alone is the gate, checked FIRST, exactly as
 * `agenda.js:1466-1474` short-circuits ("a time block is its owner's own,
 * and there is no other reader"). A task needs `mineChipCanEdit()`'s own
 * `'1'` check — borrowed from `chipDrag.ts` rather than re-spelled, its own
 * reason applying unchanged: "so the two cannot drift." No page-wide
 * `TASKS_CAN_EDIT` fallback — `chipDrag.ts`'s own note that `/mine` always
 * renders the attribute explicitly applies here too, since both chip kinds
 * share one component.
 */
export function mineAgendaMayMove(chip: Element): boolean {
  if (chip.hasAttribute('data-agenda-drag-disabled')) return false;
  const start = chip.getAttribute('data-start');
  const due = chip.getAttribute('data-due');
  if (chip.closest(MINE_AGENDA_BAND_SELECTOR) && start && due && start < due) return false;
  if (chip.getAttribute('data-block-id') !== null) {
    return true;
  }

  if (chip.getAttribute('data-task-id') === null) {
    return false;
  }

  return mineChipCanEdit(chip);
}

/**
 * `agenda.js:1168-1183`'s own `crossesThisDay()` — true only when the
 * chip's OWN `data-start`/`data-due` (dates, stamped by
 * `MineCalendarChip.tsx:595-596,606-607` on every calendar chip — NOT this
 * file's own minutes-valued `data-start` read off `[data-mine-agenda-block]`
 * elsewhere below; the two share a bare attribute name on different nodes,
 * exactly as vanilla's own chip-level `data-start`/`data-due` and
 * `.tasks-agenda-block`'s block-level `data-start` do) says this chip spans
 * more than one day, AND the column the press landed in is not the chip's
 * own due day — i.e. a continuation segment on `days` mode, not the
 * instance that actually owns the drag. See this file's own top docblock,
 * point 1, for what could not be verified.
 */
export function refusesCrossDaySpan(chip: Element, surfaceDay: string | null): boolean {
  const chipStart = chip.getAttribute('data-start');
  const due = chip.getAttribute('data-due');

  if (chipStart === null || chipStart === '' || due === null || due === '') {
    return false;
  }

  return chipStart < due && surfaceDay !== due;
}

// ─────────────────────────────────────────────────────────────────────────
// The four settled shapes, and the handler contract batch H codes against.
// ─────────────────────────────────────────────────────────────────────────

/** A block's (or a bare timed chip's) geometry — minutes after midnight and a length, both in minutes. */
export interface MineAgendaPosition {
  start: number;
  minutes: number;
}

/** `POST /blocks/{id}/move` — `{block_date, start_time}`. */
export interface MineAgendaBlockMove extends MineAgendaPosition {
  blockId: number;
  /** `Y-m-d` — the column the block is over right now, or landed on. */
  day: string;
}

/** `POST /blocks/{id}/resize` — `{duration_minutes}`, plus `start_time` from the head. Day never changes. */
export interface MineAgendaBlockResize extends MineAgendaPosition {
  blockId: number;
}

/** `POST /items/{id}/schedule` for a chip moved onto the clock, the band, or the pile — one shape for all three, exactly as `agenda.js`'s own `finish()` dispatches all three off one payload family. */
export interface MineAgendaChipSchedule {
  taskId: number;
  /** `Y-m-d`, or null for the undated pile — a real instruction, mirrors `chipDrag.ts`'s own `MineChipDrop`. */
  due: string | null;
  /** Minutes after midnight; null for the band or the pile (untimed). */
  time: number | null;
}

/** `POST /items/{id}/schedule` for a bare (blockless) timed chip resized from its own grip — `{duration_minutes}`, plus `due_time` from the head. The task's OWN due time, never a block's `start_time`. */
export interface MineAgendaChipResize extends MineAgendaPosition {
  taskId: number;
}

/**
 * The whole contract. Four gesture families, each `Moving` (live, fires on
 * every tracked frame and once more immediately before a write goes out;
 * `null` clears any optimistic override — the gesture ended with nothing to
 * write), `Moved`/`Resized`/`Scheduled` (the write landed; the host may now
 * keep showing this until an authoritative redraw answers, mirroring
 * `spanDrag.ts`'s own `onSpanMoved`), `Queued` (optional — sitting in the
 * outbox) and `Refused` (optional — `original` is the FULL pre-drag
 * geometry, enough to hard-revert on its own; no DOM to rebuild, only state
 * to set back, per this file's own top docblock on why `revert()` disappears
 * in a React port).
 *
 * ⚠️ NO `markTaskPending()` FOR A BLOCK. That function
 * (`seams.ts:1176-1178`) queries `[data-task-id="<id>"]` by construction
 * (`web/offline/offline.ts:813-822`) — a block's own chip carries `data-block-id`, never
 * `data-task-id`, so calling it with a block id would silently match
 * nothing. `onBlockMoveQueued`/`onBlockResizeQueued` exist for the host to
 * track its own pending visual instead; this file calls `markTaskPending()`
 * only for the two task-subject families, where it actually marks the right
 * node.
 */
export interface MineAgendaDragHandlers {
  onBlockMoving(blockId: number, live: MineAgendaBlockMove | null): void;
  onBlockMoved(drop: MineAgendaBlockMove): void;
  onBlockMoveQueued?(blockId: number): void;
  onBlockMoveRefused?(blockId: number, original: MineAgendaBlockMove, error: string | null): void;

  onBlockResizing(blockId: number, live: MineAgendaPosition | null): void;
  onBlockResized(drop: MineAgendaBlockResize): void;
  onBlockResizeQueued?(blockId: number): void;
  onBlockResizeRefused?(blockId: number, original: MineAgendaPosition, error: string | null): void;

  onChipMoving(taskId: number, live: MineAgendaChipSchedule | null): void;
  onChipScheduled(drop: MineAgendaChipSchedule): void;
  onChipScheduleQueued?(taskId: number): void;
  onChipScheduleRefused?(taskId: number, original: MineAgendaChipSchedule, error: string | null): void;

  onChipResizing(taskId: number, live: MineAgendaPosition | null): void;
  onChipResized(drop: MineAgendaChipResize): void;
  onChipResizeQueued?(taskId: number): void;
  onChipResizeRefused?(taskId: number, original: MineAgendaPosition, error: string | null): void;
}

/** The one command a settled gesture means — the same `{type, args}` the web's outbox admits. */
export interface MineAgendaWrite {
  type: 'task.schedule' | 'block.move' | 'block.resize';
  args: Json;
}

/**
 * The engine's handlers: the web's, plus the one write a gesture means.
 *
 * ⚠️ `send` IS REQUIRED — `cardDrag.ts`'s split. An optional one with a
 * default would draw a draggable clock that quietly wrote nothing. It is
 * handed the web's own route and body too, and the command they mean (`null`
 * only for a route no command names). Its answer is read back as the web's
 * post was: `refused` reverts and toasts, `queued` marks pending, anything
 * else settles.
 */
export interface MineAgendaEngineHandlers extends MineAgendaDragHandlers {
  send(url: string, body: Json, write: MineAgendaWrite | null): Promise<WriteResult>;
}

/** The web's write: the route posted, admitted to the queue when the server cannot be reached. */
export async function postMineAgendaWrite(url: string, body: Json, write: MineAgendaWrite | null): Promise<WriteResult> {
  // Every current caller maps to a command. Keeping an unknown future route on
  // the legacy outbox is safer than leaving its optimistic gesture unsettled.
  const commands = write === null ? undefined : commandQueue();
  const posted = await post(url, body, commands === undefined ? { 'X-Offline-Queue': '1' } : undefined);

  return write === null ? posted : admitUnreachable(posted, write, commands);
}

/** The web's clock: the engine with {@link postMineAgendaWrite} as its send. */
export function armMineAgendaDrag(container: HTMLElement, handlers: MineAgendaDragHandlers): () => void {
  return armAgendaDrag(container, { ...handlers, send: postMineAgendaWrite });
}

// ─────────────────────────────────────────────────────────────────────────
// The engine.
// ─────────────────────────────────────────────────────────────────────────

interface HeldOrigin {
  /** The day this gesture reverts to — a BLOCK's own canvas (a DOM fact that cannot be blank), a task's own `data-due`. See `originOf()`. Null for a pile-origin chip. */
  day: string | null;
  /** `data-start` off the wrapper, in MINUTES — null for a chip with no wrapper yet (band/pile origin, vanilla's "adopt"). */
  start: number | null;
  minutes: number;
}

interface HeldGesture {
  chip: Element;
  /** The canvas the press landed in, or null for a band/pile origin — the node a RESIZE reads its own window bounds back off, every frame. A move reads the canvas under the pointer instead. */
  canvas: Element | null;
  blockId: number | null;
  taskId: number | null;
  mode: 'move' | 'resize';
  edge: 'top' | 'bottom' | null;
  onGrip: boolean;
  /** px per hour, snapshotted once — never re-measured mid-gesture (`agenda.js`'s own reason: the toolbar is not reachable with a pointer captured). */
  hour: number;
  pointerStart: number;
  /**
   * Plan §11: the minute under the press, through the rows as they were then —
   * a move is measured from it, so rows changing mid-drag (a fold opened by
   * the dwell, a live refresh) never shift the item off the pointer. Unset
   * with no press canvas; `pressFolded` says the press canvas had row tops.
   */
  pressMinute?: number;
  pressFolded?: boolean;
  pointerX: number;
  ground: number;
  /** The calendar strip's `scrollLeft` — re-aims on a page flip, which leaves `ground` still. */
  groundX: number;
  holding: boolean;
  armed: boolean;
  holdTimer: number | null;
  holdY?: number;
  pointerId?: number;
  origin: HeldOrigin;
  /**
   * step 4 — this gesture's chip sat inside the Arrange panel's own Overdue
   * block when the press landed. Read once, at press time, off the real DOM
   * (the block is never itself a registered target — see
   * `MINE_ARRANGE_OVERDUE_SELECTOR`'s own docblock) — a pile drop by one of
   * these chips must write nothing, exactly as a "No date"-origin chip
   * already does not, even though its own `origin.day` is a real, past date
   * rather than `null`.
   */
  startedInOverdue: boolean;
  /** The ACTIVE day — mutated on cross-column hand-off and band hover; starts as `origin.day`. */
  day: string | null;
  moved: boolean;
  at?: { x: number; y: number };
  /** Absent until the first tracked frame — see this file's own top docblock on the resize no-op guard. */
  drawnStart?: number;
  drawnMinutes?: number;
  target?: 'pile' | 'band' | 'canvas' | null;
}

type CanvasTarget = { day: string; canvas: Element };
type MoveTarget = { kind: 'pile' } | { kind: 'band'; day: string } | { kind: 'canvas'; day: string; canvas: Element } | { kind: 'none' };

/** Containers whose agenda engine is registered — a SEPARATE set from every other drag engine's, `rowDrag.ts`'s own rule. */
const ARMED = new WeakSet<Element>();
/** The latest handlers for a container, re-read on every commit rather than closed over at arm time. */
const HANDLERS = new WeakMap<Element, MineAgendaEngineHandlers>();
/** Every armed container's own teardown — `spanDrag.ts`'s own reason: `armMineAgendaDrag()` is called fresh on every render, and every call past the first is a no-op past `ARMED`'s guard, so a caller needs somewhere stable to fetch the REAL teardown from. */
const TEARDOWN = new WeakMap<Element, () => void>();
/** Every container whose `web/drag/engine.ts` import is in flight — `chipDrag.ts`'s own `ARMING`, for its own reason: this function is called fresh on every render and the second call must not start a second import (nor bind a second engine) while the first is still landing. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

interface TasksDragUtilities {
  edgeScroll?: (at: { x: number; y: number }) => void;
  groundY?: () => number;
  groundX?: () => number;
  needsHold?: (pointerType: string) => boolean;
  stillHolding?: (dx: number, dy: number) => boolean;
  buzz?: () => void;
  refuseTouchScroll?: (event: Event) => void;
  refuseContextMenu?: (event: Event) => void;
  INTERACTIVE?: string;
  HOLD_MS?: number;
}

/** The minimal shape this file reads off `window.TasksDrag` — see this file's own top docblock on why this is a local, narrower cast rather than a change to `seams.ts`'s typed `TasksDrag` interface. */
function dragWindow(): { TasksDrag?: TasksDragUtilities } {
  return window as unknown as { TasksDrag?: TasksDragUtilities };
}

/**
 * `web/drag/engine.ts`, whose module body publishes `window.TasksDrag`
 * (`web/drag/engine.ts:1502-1558`) the moment it evaluates — the seven utilities below
 * are its, and this file's own top docblock says what each silently costs
 * when they are absent.
 *
 * ⚠️ A FAILED LOAD IS NOT CACHED — `chipDrag.ts`'s own rule, for the same
 * reason: a chunk that was slow, blocked, or 404'd by a deploy mid-session
 * must not leave the agenda looking armed with every gesture silently dead
 * and no second try.
 */
function loadTasksDrag(): Promise<boolean> {
  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  return import('../../drag/engine').then(
    () => true,
    () => false
  );
}

function needsHold(pointerType: string): boolean {
  return dragWindow().TasksDrag?.needsHold?.(pointerType) ?? pointerType !== 'mouse';
}

function stillHolding(dx: number, dy: number): boolean {
  const fn = dragWindow().TasksDrag?.stillHolding;

  return fn !== undefined ? fn(dx, dy) : Math.abs(dx) <= FALLBACK_HOLD_SLOP && Math.abs(dy) <= FALLBACK_HOLD_SLOP;
}

function holdMs(): number {
  return dragWindow().TasksDrag?.HOLD_MS ?? FALLBACK_HOLD_MS;
}

function buzz(): void {
  dragWindow().TasksDrag?.buzz?.();
}

function groundY(): number {
  return dragWindow().TasksDrag?.groundY?.() ?? 0;
}

function groundX(): number {
  return dragWindow().TasksDrag?.groundX?.() ?? 0;
}

function edgeScroll(at: { x: number; y: number }): void {
  dragWindow().TasksDrag?.edgeScroll?.(at);
}

function interactiveSelector(): string {
  return dragWindow().TasksDrag?.INTERACTIVE ?? FALLBACK_INTERACTIVE;
}

function identityOf(chip: Element): { blockId: number | null; taskId: number | null } | null {
  const blockAttr = chip.getAttribute('data-block-id');

  if (blockAttr !== null) {
    const blockId = Number(blockAttr);

    return Number.isFinite(blockId) ? { blockId, taskId: null } : null;
  }

  const taskAttr = chip.getAttribute('data-task-id');

  if (taskAttr !== null) {
    const taskId = Number(taskAttr);

    return Number.isFinite(taskId) ? { blockId: null, taskId } : null;
  }

  return null;
}

function originOf(chip: Element, block: Element | null): HeldOrigin {
  const due = chip.getAttribute('data-due');
  const dueDay = due === null || due === '' ? null : due;

  if (block === null) {
    return { day: dueDay, start: null, minutes: DEFAULT_MINUTES };
  }

  // ⚠️ A BLOCK'S HOME DAY IS ITS CANVAS, NOT ITS `data-due` (drag review #9).
  // Vanilla reverts to `settled.homeCanvas` — a DOM fact that cannot be
  // blank — while `data-due` is a rendered attribute one empty value away
  // from sending a refused cross-day move back onto the WRONG day, because
  // `finish()`'s own `h.origin.day ?? day` then falls back to the day the
  // move was refused ON. A TASK chip keeps reading its own `data-due`: that
  // IS the fact its revert is about (`onChipScheduleRefused`'s `due`), and
  // the two agree on every day a timed chip is actually drawn.
  const home = chip.getAttribute('data-block-id') !== null ? surfaceDayOf(block) : null;
  const day = home ?? dueDay;

  const startAttr = block.getAttribute('data-start');
  const minutesAttr = block.getAttribute('data-minutes');
  const start = startAttr === null ? Number.NaN : Number(startAttr);
  const minutes = minutesAttr === null ? Number.NaN : Number(minutesAttr);

  return {
    day,
    start: Number.isFinite(start) ? start : null,
    minutes: Number.isFinite(minutes) ? minutes : DEFAULT_MINUTES,
  };
}

/** `agenda.js:1372-1385`'s own `hourHeight()` — CSS custom property first, a measured `[data-mine-agenda-hour][data-band="open"]` gridline second, `96` last. */
function hourHeightOf(container: Element): number {
  const declared = Number.parseFloat(window.getComputedStyle(container).getPropertyValue('--agenda-hour'));

  if (declared > 0) {
    return declared;
  }

  const line = container.querySelector('[data-mine-agenda-hour][data-band="open"]');
  const measured = line !== null ? line.getBoundingClientRect().height : 0;

  return measured > 0 ? measured : FALLBACK_HOUR_HEIGHT;
}

/** "Which column's day is the pressed node drawn under" — the AGENDA COLUMN the press landed in, never the chip's own `data-due` (see `refusesCrossDaySpan()`'s own doc for why the two can differ on a `days`-mode continuation). */
function surfaceDayOf(node: Element): string | null {
  const canvas = node.closest(MINE_AGENDA_CANVAS_SELECTOR);

  if (canvas !== null) {
    return canvas.getAttribute('data-mine-agenda-canvas');
  }

  const band = node.closest(MINE_AGENDA_BAND_SELECTOR);

  return band !== null ? band.getAttribute('data-mine-agenda-band') : null;
}

/** The drawn window, in minutes from midnight — `agenda.js:1153-1155`'s own `windowStart()` and `:1061-1063`'s own `windowEnd()`, read back off the canvas. */
interface MineAgendaWindow {
  start: number;
  end: number;
}

/**
 * ⚠️ NOT `0`..`1440` (drag review #2, #5). Vanilla's `windowStart()` is
 * `Number(canvas.getAttribute('data-window-start')) || 0` and its
 * `windowEnd()` is the late fold's own minute unless that band is open;
 * contract §0 resolves BOTH into two symmetric numbers that
 * `AgendaHost.tsx:478-488` stamps on every canvas and keeps current with the
 * fold state. Clamping against the whole day instead put a drop eight hours
 * early on every ordinary (folded) day.
 *
 * ⚠️ READ EVERY FRAME, NEVER CACHED — vanilla's own words: "unfolding the
 * early hours moves the top of the grid from 08:00 to midnight, and a value
 * read once at load would place every drag eight hours out for the rest of
 * the page's life."
 */
function windowBoundsOf(canvas: Element | null): MineAgendaWindow {
  return {
    start: attributeMinutes(canvas, 'data-window-start', 0),
    end: attributeMinutes(canvas, 'data-window-end', DAY_MINUTES),
  };
}

/** `agenda.js:1098-1113`'s own `attributeMinutes()`. ⚠️ AND ZERO IS A REAL ANSWER — a window beginning at midnight has no early band at all, so this cannot be `Number(...) || fallback`. */
function attributeMinutes(canvas: Element | null, name: string, fallback: number): number {
  const raw = canvas === null ? null : canvas.getAttribute(name);

  if (raw === null || raw === '') {
    return fallback;
  }

  const minutes = Number(raw);

  return Number.isFinite(minutes) && minutes >= 0 && minutes <= DAY_MINUTES ? minutes : fallback;
}

function subjectKey(blockId: number | null, taskId: number | null): string {
  return blockId !== null ? `block:${blockId}` : `task:${String(taskId)}`;
}

/**
 * Register the agenda engine over one container, once, and keep its
 * callbacks fresh — the identical arm-once shape every engine in this
 * directory establishes.
 *
 * @param container An ancestor of every `[data-mine-agenda-canvas]`,
 *        `[data-mine-agenda-band]`, `[data-mine-agenda-grip]`,
 *        `[data-mine-cal-chip]` AND `[data-mine-cal-undated]` (the pile)
 *        node this page renders — `agenda.js` itself binds on `.tasks-shell`
 *        for the identical reason (§3): "so the undated pile below the grid
 *        is reachable by the same listener." Pointer capture is also taken
 *        HERE (see this file's own top docblock on why, unlike
 *        `spanDrag.ts`'s own choice to capture on the dragged item).
 * @returns A teardown — cancels a live gesture and stops its drift loop.
 *          Call it when `container` is going away. Idempotent, and it can
 *          only ever de-register the arm that handed it out (fix-round
 *          review R1): a stale one — kept past a `disarm`, or left over from
 *          a call whose `web/drag/engine.ts` import failed — is inert rather than a
 *          remote control over whichever engine is live now.
 */
export function armAgendaDrag(container: HTMLElement, handlers: MineAgendaEngineHandlers): () => void {
  HANDLERS.set(container, handlers);

  // ⚠️ `ARMING` TOO, NOT ONLY `ARMED` — nothing is in `ARMED` until
  // `web/drag/engine.ts` has landed (below), and this function is called fresh on every
  // render, so a guard on `ARMED` alone would start an import and an engine
  // per render for as long as the load took.
  if (ARMED.has(container) || ARMING.has(container)) {
    return TEARDOWN.get(container) ?? ((): void => undefined);
  }

  let held: HeldGesture | null = null;
  let driftGeneration = 0;
  let disarmed = false;

  /** Per-subject (`"block:<id>"`/`"task:<id>"`) commit generation — drag review #5's own guard, ported. */
  const commitGenerations = new Map<string, number>();

  function withLift<T>(fn: () => T): T {
    const already = container.hasAttribute('data-mine-agenda-dragging');

    if (!already) {
      container.setAttribute('data-mine-agenda-dragging', '');
    }

    try {
      return fn();
    } finally {
      if (!already) {
        container.removeAttribute('data-mine-agenda-dragging');
      }
    }
  }

  function elementAt(x: number, y: number): Element | null {
    return withLift(() => document.elementFromPoint(x, y));
  }

  /** Pile/band/canvas, in that order — `agenda.js:3312-3323`'s own deliberate order, ported. Never called for a block gesture (see `canvasTargetAt()` below). */
  function moveTargetAt(x: number, y: number): MoveTarget {
    const found = elementAt(x, y);

    if (found === null) {
      return { kind: 'none' };
    }

    if (found.closest(MINE_AGENDA_UNDATED_SELECTOR) !== null) {
      return { kind: 'pile' };
    }

    const band = found.closest(MINE_AGENDA_BAND_SELECTOR);
    const bandDay = band !== null ? band.getAttribute('data-mine-agenda-band') : null;

    if (band !== null && bandDay !== null && bandDay !== '') {
      return { kind: 'band', day: bandDay };
    }

    const canvas = found.closest(MINE_AGENDA_CANVAS_SELECTOR);
    const canvasDay = canvas !== null ? canvas.getAttribute('data-mine-agenda-canvas') : null;

    if (canvas !== null && canvasDay !== null && canvasDay !== '') {
      return { kind: 'canvas', day: canvasDay, canvas };
    }

    return { kind: 'none' };
  }

  /** A block never offers the pile or the band as a target — `agenda.js:3324-3357`'s own `!held.blockId` guards, structural here rather than a runtime check: this function simply never asks. */
  function canvasTargetAt(x: number, y: number): CanvasTarget | null {
    const found = elementAt(x, y);
    const canvas = found?.closest(MINE_AGENDA_CANVAS_SELECTOR) ?? null;

    if (canvas === null) {
      return null;
    }

    const day = canvas.getAttribute('data-mine-agenda-canvas');

    return day !== null && day !== '' ? { day, canvas } : null;
  }

  /**
   * ⚠️ `undefined !== null` IS TRUE (drag review #6). Written with optional
   * chaining this answered "yes, over the pile" for a pointer over NOTHING —
   * which is a pointer outside the viewport, which is precisely when a drag
   * needs the edge scroll this guard turns off. Vanilla skips the scroll only
   * over the pile, because the pile is pinned to the scrollport's own bottom.
   */
  function overPile(x: number, y: number): boolean {
    const found = elementAt(x, y);

    return found !== null && found.closest(MINE_AGENDA_UNDATED_SELECTOR) !== null;
  }

  /** The pointer's travel in minutes — around a folded stretch, the minute under it now less the one recorded under the press (plan §11). */
  function grownMinutes(at: { x: number; y: number }, h: HeldGesture, canvas: Element | null): number {
    if (canvas === null || h.pressMinute === undefined || (!h.pressFolded && agendaRowsOf(canvas) === undefined)) return ((at.y - h.pointerStart) / h.hour) * 60;

    return minuteUnder(canvas, at.y, h.hour) - h.pressMinute;
  }

  /**
   * `agenda.js:3399-3409`'s own grab-offset rule. An "adopt" (no prior
   * wrapper) has no on-screen top edge to offset from, so the pointer IS the
   * top edge, measured against the CURRENTLY hovered canvas — vanilla's own
   * `minuteUnder()` (`agenda.js:2699-2705`); a real move offsets from the
   * ORIGINAL press point instead and never re-anchors to whichever canvas is
   * under the pointer now.
   *
   * ⚠️ AND BOTH ARE CLAMPED TO THE HOVERED CANVAS'S OWN WINDOW, read fresh —
   * `minuteUnder()`'s `top = windowStart()` is the whole of drag review #2,
   * and vanilla's move branch passes `windowStart(), windowEnd()` for the
   * identical reason.
   */
  function moveDrawnStart(origin: HeldOrigin, grown: number, hour: number, at: { x: number; y: number }, canvas: Element): number {
    const bounds = windowBoundsOf(canvas);

    // Plan §11: on a closed fold's strip the pointer means the fold's start, like a backlog drop — no grab offset.
    const strip = origin.start === null ? null : stripAt(at.y - canvas.getBoundingClientRect().top, hour, agendaRowsOf(canvas));

    if (origin.start === null || strip !== null) {
      return mineAgendaClampStart(mineAgendaSnap(strip ?? minuteUnder(canvas, at.y, hour)), origin.minutes, bounds.start, bounds.end);
    }

    return mineAgendaClampStart(mineAgendaSnap(origin.start + grown), origin.minutes, bounds.start, bounds.end);
  }

  /**
   * `agenda.js:3247-3286`'s own resize branch.
   *
   * ⚠️ THE HEAD IS BOUNDED BY THE WINDOW TOP AND THE FOOT IS NOT BOUNDED AT
   * ALL, and that asymmetry is vanilla's, not a shortcut. A head pulled above
   * the drawn window would be drawn at a negative offset, behind the sticky
   * all-day band, so it pins at `windowStart()` — and a resize that cannot
   * move then writes nothing at all, through the no-op guard. A FOOT grown
   * past the late fold is allowed, because vanilla answers it by unfolding
   * the band under it (`unfoldFor()`); this file cannot unfold — see its own
   * top docblock, point 2.
   */
  function resizeDrawn(origin: HeldOrigin, edge: 'top' | 'bottom', grown: number, canvas: Element | null): { start: number; minutes: number } {
    const originStart = origin.start ?? 0;

    if (edge === 'top') {
      const foot = originStart + origin.minutes;
      const start = mineAgendaClampStart(mineAgendaSnap(originStart + grown), MIN_MINUTES, windowBoundsOf(canvas).start, foot);
      const minutes = mineAgendaClampLength(foot - start, start);

      return { start, minutes };
    }

    return { start: originStart, minutes: mineAgendaClampLength(mineAgendaSnap(origin.minutes + grown), originStart) };
  }

  function clearMoving(h: HeldGesture): void {
    const handlersNow = HANDLERS.get(container);

    if (handlersNow === undefined) {
      return;
    }

    if (h.mode === 'resize') {
      if (h.blockId !== null) {
        handlersNow.onBlockResizing(h.blockId, null);
      } else if (h.taskId !== null) {
        handlersNow.onChipResizing(h.taskId, null);
      }

      return;
    }

    if (h.blockId !== null) {
      handlersNow.onBlockMoving(h.blockId, null);
    } else if (h.taskId !== null) {
      handlersNow.onChipMoving(h.taskId, null);
    }
  }

  function track(at: { x: number; y: number }): void {
    if (held === null) {
      return;
    }

    const h = held;
    const grown = grownMinutes(at, h, h.canvas ?? canvasTargetAt(at.x, at.y)?.canvas ?? null);
    const handlersNow = HANDLERS.get(container);

    if (h.mode === 'resize') {
      const edge = h.edge ?? 'bottom';
      const drawn = resizeDrawn(h.origin, edge, grown, h.canvas);

      h.drawnStart = drawn.start;
      h.drawnMinutes = drawn.minutes;

      if (h.blockId !== null) {
        handlersNow?.onBlockResizing(h.blockId, { start: drawn.start, minutes: drawn.minutes });
      } else if (h.taskId !== null) {
        handlersNow?.onChipResizing(h.taskId, { start: drawn.start, minutes: drawn.minutes });
      }

      return;
    }

    // --- move / adopt ---

    if (h.blockId !== null) {
      const target = canvasTargetAt(at.x, at.y);

      h.target = target !== null ? 'canvas' : null;

      if (target === null) {
        h.drawnStart = undefined;
        handlersNow?.onBlockMoving(h.blockId, null);

        return;
      }

      h.day = target.day;

      const drawnStart = moveDrawnStart(h.origin, grown, h.hour, at, target.canvas);

      h.drawnStart = drawnStart;
      handlersNow?.onBlockMoving(h.blockId, { blockId: h.blockId, day: target.day, start: drawnStart, minutes: h.origin.minutes });

      return;
    }

    if (h.taskId === null) {
      return;
    }

    const target = moveTargetAt(at.x, at.y);

    h.target = target.kind === 'none' ? null : target.kind;

    if (target.kind === 'pile') {
      h.drawnStart = undefined;
      handlersNow?.onChipMoving(h.taskId, { taskId: h.taskId, due: null, time: null });

      return;
    }

    if (target.kind === 'band') {
      h.day = target.day;
      h.drawnStart = undefined;
      handlersNow?.onChipMoving(h.taskId, { taskId: h.taskId, due: target.day, time: null });

      return;
    }

    if (target.kind === 'none') {
      h.drawnStart = undefined;
      handlersNow?.onChipMoving(h.taskId, null);

      return;
    }

    h.day = target.day;

    const drawnStart = moveDrawnStart(h.origin, grown, h.hour, at, target.canvas);

    h.drawnStart = drawnStart;
    handlersNow?.onChipMoving(h.taskId, { taskId: h.taskId, due: target.day, time: drawnStart });
  }

  function startDrift(): void {
    const generation = ++driftGeneration;

    window.requestAnimationFrame(() => {
      driftFrame(generation);
    });
  }

  /** `agenda.js:3098-3143`'s own `driftFrame()`/`startDrift()` — a generation counter, not a boolean latch, for the identical reason: `requestAnimationFrame` does not fire while the tab is hidden, and a stale boolean would permanently wedge scheduling. Skips edge-scroll while over the pile, which is pinned to the scrollport's own bottom. */
  function driftFrame(generation: number): void {
    if (generation !== driftGeneration || held === null || held.holding || !held.moved || held.at === undefined) {
      return;
    }

    if (!overPile(held.at.x, held.at.y)) {
      edgeScroll(held.at);
    }

    const ground = groundY();
    const scrolled = ground - held.ground;
    const flipped = groundX() !== held.groundX;

    if (scrolled || flipped) {
      held.ground = ground;
      held.groundX = groundX();
      held.pointerStart -= scrolled;
      track(held.at);
    }

    window.requestAnimationFrame(() => {
      driftFrame(generation);
    });
  }

  /** The pending click swallower's own cancel, or null — held so a teardown can drop one that is still standing. */
  let pendingSwallowDrop: (() => void) | null = null;

  function dropClickSwallow(): void {
    const drop = pendingSwallowDrop;

    pendingSwallowDrop = null;
    drop?.();
  }

  /**
   * `agenda.js:2544-2559`'s own `swallowNextClick()`, ported whole — see this
   * file's own top docblock (drag review #4) for why it goes on `window` in
   * the capture phase rather than on the chip, and why the 400 ms expiry is
   * not optional.
   */
  function swallowNextClick(): void {
    dropClickSwallow();

    const timer = window.setTimeout(drop, CLICK_SWALLOW_MS);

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

  /** One post, one settle — shared by all four families. Generation-guarded per subject (drag review #5): a superseded write's answer, whenever it lands, touches nothing. */
  async function commitWrite(
    key: string,
    url: string,
    body: Json,
    onQueued: (() => void) | undefined,
    onOk: () => void,
    onRefused: (error: string | null) => void
  ): Promise<void> {
    const generation = (commitGenerations.get(key) ?? 0) + 1;

    commitGenerations.set(key, generation);

    const isLatest = (): boolean => commitGenerations.get(key) === generation;

    const task = /^\/items\/(\d+)\/schedule$/.exec(url);
    const resize = /^\/blocks\/(\d+)\/resize$/.exec(url);
    const move = /^\/blocks\/(\d+)\/move$/.exec(url);
    const command: MineAgendaWrite | null = task !== null
      ? { type: 'task.schedule', args: { task_id: Number(task[1]), ...body } }
      : resize !== null
        ? { type: 'block.resize', args: { block_id: Number(resize[1]), ...body } }
        : move !== null
          ? { type: 'block.move', args: { block_id: Number(move[1]), ...body } }
          : null;
    const result = await HANDLERS.get(container)!.send(url, body, command);

    if (!isLatest()) {
      return;
    }

    if (result.kind === 'refused') {
      onRefused(result.error);
      flash(result.error !== null && result.error !== '' ? result.error : t('save_failed'), 'danger');

      return;
    }

    if (result.kind === 'queued') {
      onQueued?.();

      return;
    }

    onOk();
  }

  function blockResizeBody(minutes: number, edge: 'top' | 'bottom', start: number): Json {
    const body: Json = { duration_minutes: minutes };

    if (edge === 'top') {
      body.start_time = mineAgendaHhmm(start);
    }

    return body;
  }

  function chipResizeBody(minutes: number, edge: 'top' | 'bottom', start: number): Json {
    const body: Json = { duration_minutes: minutes };

    if (edge === 'top') {
      body.due_time = mineAgendaHhmm(start);
    }

    return body;
  }

  /**
   * `agenda.js:3441-3612`/`3632-3695`'s own `finish()`/`finishBlock()`,
   * merged into one dispatcher since every branch below is reached through
   * the identical release path. `event` is `undefined` for the
   * pointerdown-time "any stale drag is force-finished" call (spec §3.2) —
   * `swallowNextClick()` never fires in that case, matching vanilla's own
   * `finish(event)` being called with the STALE press's own event there,
   * which by definition cannot be the click this NEW press might open.
   */
  function finish(event: PointerEvent | undefined): void {
    if (held === null) {
      return;
    }

    const h = held;

    held = null;
    driftGeneration++;

    if (h.holdTimer !== null) {
      window.clearTimeout(h.holdTimer);
    }

    document.removeEventListener('touchmove', refuseTouchScrollListener);
    document.removeEventListener('contextmenu', refuseContextMenuListener);
    // `agenda.js:3457` — the same line, in the same place.
    document.body.classList.remove(DRAGGING_CLASS);

    const handlersNow = HANDLERS.get(container);
    const isPointerUp = event !== undefined && event.type === 'pointerup';

    // Branch 1 — un-tap. Nothing was ever drawn differently.
    if (!h.moved) {
      if (h.armed && h.onGrip && isPointerUp) {
        swallowNextClick();
      }

      return;
    }

    // The click that follows a REAL drag is never a click, on pointerup only
    // — "a cancelled drag fires no click" (spec §5).
    if (isPointerUp) {
      swallowNextClick();
    }

    // Branch 2 — resize no-op short-circuit, checked BEFORE the task/block
    // fork, for both (spec §5, and this file's own top docblock).
    if (h.mode === 'resize') {
      const drawnStart = h.drawnStart;
      const drawnMinutes = h.drawnMinutes;

      if (drawnStart === undefined || drawnMinutes === undefined) {
        clearMoving(h);

        return;
      }

      if (drawnStart === h.origin.start && drawnMinutes === h.origin.minutes) {
        clearMoving(h);

        return;
      }

      const edge = h.edge ?? 'bottom';

      if (h.blockId !== null) {
        const blockId = h.blockId;
        const original: MineAgendaPosition = { start: h.origin.start ?? 0, minutes: h.origin.minutes };

        commitWrite(
          subjectKey(blockId, null),
          `/blocks/${blockId}/resize`,
          blockResizeBody(drawnMinutes, edge, drawnStart),
          () => {
            handlersNow?.onBlockResizeQueued?.(blockId);
          },
          () => {
            handlersNow?.onBlockResized({ blockId, start: drawnStart, minutes: drawnMinutes });
          },
          (error) => {
            handlersNow?.onBlockResizing(blockId, null);
            handlersNow?.onBlockResizeRefused?.(blockId, original, error);
          }
        ).catch(() => undefined);

        return;
      }

      if (h.taskId !== null) {
        const taskId = h.taskId;
        const original: MineAgendaPosition = { start: h.origin.start ?? 0, minutes: h.origin.minutes };

        commitWrite(
          subjectKey(null, taskId),
          `/items/${taskId}/schedule`,
          chipResizeBody(drawnMinutes, edge, drawnStart),
          () => {
            markTaskPending(taskId);
            handlersNow?.onChipResizeQueued?.(taskId);
          },
          () => {
            handlersNow?.onChipResized({ taskId, start: drawnStart, minutes: drawnMinutes });
          },
          (error) => {
            handlersNow?.onChipResizing(taskId, null);
            handlersNow?.onChipResizeRefused?.(taskId, original, error);
          }
        ).catch(() => undefined);
      }

      return;
    }

    // Branch 3 — the fork, before anything reads a task payload (spec §5).
    if (h.blockId !== null) {
      const blockId = h.blockId;

      if (h.target !== 'canvas' || h.drawnStart === undefined || h.day === null) {
        clearMoving(h);

        return;
      }

      const day = h.day;
      const drawnStart = h.drawnStart;
      const original: MineAgendaBlockMove = { blockId, day: h.origin.day ?? day, start: h.origin.start ?? 0, minutes: h.origin.minutes };

      commitWrite(
        subjectKey(blockId, null),
        `/blocks/${blockId}/move`,
        { block_date: day, start_time: mineAgendaHhmm(drawnStart) },
        () => {
          handlersNow?.onBlockMoveQueued?.(blockId);
        },
        () => {
          handlersNow?.onBlockMoved({ blockId, day, start: drawnStart, minutes: h.origin.minutes });
        },
        (error) => {
          handlersNow?.onBlockMoving(blockId, null);
          handlersNow?.onBlockMoveRefused?.(blockId, original, error);
        }
      ).catch(() => undefined);

      return;
    }

    if (h.taskId === null) {
      return;
    }

    const taskId = h.taskId;
    const original: MineAgendaChipSchedule = { taskId, due: h.origin.day, time: h.origin.start };

    if (h.target === 'pile') {
      // m8/M9 — a chip that started undated (the Arrange panel's own zone,
      // now the main drag source for every undated task) dropped back onto
      // the pile/panel resolves to the SAME `null` due date it already had:
      // nothing changed, so nothing is written.
      //
      // step 4 — and a chip that started in the Overdue block writes nothing
      // either, even though its own due date is real and past: the plan's
      // own rule ("a drop on the undated zone by a chip that started in the
      // panel — No date OR Overdue — POSTs nothing").
      if (original.due === null || h.startedInOverdue) {
        return;
      }

      commitWrite(
        subjectKey(null, taskId),
        `/items/${taskId}/schedule`,
        { due_date: null },
        () => {
          markTaskPending(taskId);
          handlersNow?.onChipScheduleQueued?.(taskId);
        },
        () => {
          handlersNow?.onChipScheduled({ taskId, due: null, time: null });
        },
        (error) => {
          handlersNow?.onChipMoving(taskId, null);
          handlersNow?.onChipScheduleRefused?.(taskId, original, error);
        }
      ).catch(() => undefined);

      return;
    }

    if (h.target === 'band' && h.day !== null) {
      const day = h.day;

      // The host puts adopted tasks first. Reveal that row on release,
      // not on hover; the drop zone itself is inside RN's scroll container.
      const scroller = Array.from(container.querySelectorAll<HTMLElement>('[data-mine-agenda-band-scroll]'))
        .find((node) => node.getAttribute('data-mine-agenda-band-scroll') === day);
      if (scroller !== undefined) scroller.scrollTop = 0;


      commitWrite(
        subjectKey(null, taskId),
        `/items/${taskId}/schedule`,
        { due_date: day, due_time: null },
        () => {
          markTaskPending(taskId);
          handlersNow?.onChipScheduleQueued?.(taskId);
        },
        () => {
          handlersNow?.onChipScheduled({ taskId, due: day, time: null });
        },
        (error) => {
          handlersNow?.onChipMoving(taskId, null);
          handlersNow?.onChipScheduleRefused?.(taskId, original, error);
        }
      ).catch(() => undefined);

      return;
    }

    if (h.target === 'canvas' && h.day !== null && h.drawnStart !== undefined) {
      const day = h.day;
      const drawnStart = h.drawnStart;

      commitWrite(
        subjectKey(null, taskId),
        `/items/${taskId}/schedule`,
        { due_date: day, due_time: mineAgendaHhmm(drawnStart) },
        () => {
          markTaskPending(taskId);
          handlersNow?.onChipScheduleQueued?.(taskId);
        },
        () => {
          handlersNow?.onChipScheduled({ taskId, due: day, time: drawnStart });
        },
        (error) => {
          handlersNow?.onChipMoving(taskId, null);
          handlersNow?.onChipScheduleRefused?.(taskId, original, error);
        }
      ).catch(() => undefined);

      return;
    }

    // Refused — dropped on dead space, or a block target this subject was
    // never offered in the first place.
    clearMoving(h);
  }

  function refuseTouchScrollListener(event: Event): void {
    dragWindow().TasksDrag?.refuseTouchScroll?.(event);
  }

  function refuseContextMenuListener(event: Event): void {
    dragWindow().TasksDrag?.refuseContextMenu?.(event);
    event.preventDefault();
  }

  function armHold(): void {
    if (held === null || !held.holding) {
      return;
    }

    held.pointerStart = held.holdY ?? held.pointerStart;
    pressAt(held);
    held.ground = groundY();
    held.holding = false;
    held.armed = true;
    held.holdTimer = null;

    document.addEventListener('touchmove', refuseTouchScrollListener, { passive: false });
    document.addEventListener('contextmenu', refuseContextMenuListener);
    // `agenda.js:3002` — a served hold IS the lift on touch, so the page is
    // busy from here even though nothing has moved yet.
    document.body.classList.add(DRAGGING_CLASS);

    buzz();
  }

  function abandonHold(): void {
    if (held === null) {
      return;
    }

    if (held.holdTimer !== null) {
      window.clearTimeout(held.holdTimer);
    }

    held = null;
  }

  function onPointerDown(event: PointerEvent): void {
    if (disarmed) {
      return;
    }

    // "ANY DRAG STILL STANDING IS OVER" — spec §3.2, ported.
    if (held !== null) {
      finish(undefined);
    }

    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const grip = target.closest(MINE_AGENDA_GRIP_SELECTOR);
    const block = target.closest(MINE_AGENDA_BLOCK_SELECTOR);
    const chip = block !== null ? block.querySelector(MINE_AGENDA_CHIP_SELECTOR) : target.closest(MINE_AGENDA_CHIP_SELECTOR);

    if (chip === null || !mineAgendaMayMove(chip)) {
      return;
    }

    // A control inside the surface owns its own press — spec §3.6, ported.
    //
    // ⚠️ AND THE CHIP ITSELF IS NEVER ONE OF THEM (drag review #3). Vanilla
    // says the same thing with `control !== surface` and gives its reason —
    // "the chip may BE one of these… refusing the whole element would make
    // those chips undraggable rather than their buttons clickable" — but
    // Blade renders a task chip as a `<span role="button">`, so there the
    // chip never resolves as a control in the first place. RNW renders it as
    // a REAL `<button>` (`MineCalendarChip.tsx:861` is a `Pressable`), so
    // for a chip INSIDE a block the surface is the wrapper, `interactive`
    // resolves to the chip, and the gesture returned before it began.
    // Measured: pressing a timed task chip's own title line and dragging
    // 96px wrote `due_time: "11:00"` on Blade and nothing at all here — and
    // a `.is-brief`/`.is-snug` block is ENTIRELY chip, so there was no
    // draggable sliver on those at all.
    const interactive = target.closest(interactiveSelector());
    const surface = block ?? chip;

    if (interactive !== null && interactive !== surface && interactive !== chip && surface.contains(interactive)) {
      return;
    }

    const identity = identityOf(chip);

    if (identity === null) {
      return;
    }

    if (identity.blockId === null && refusesCrossDaySpan(chip, surfaceDayOf(surface))) {
      // ⚠️ AND THE REFUSAL IS SPOKEN (drag review #10). `agenda.js:2846-2852`
      // answers only a press that ASKED for a drag: a mouse press IS the
      // gesture and a grip means "drag me" and nothing else, while a finger
      // on a chip's body is a tap until 300ms have gone by and gets the
      // silence the product already gives it. See this file's own top
      // docblock, point 4, for why this is the notification rather than
      // vanilla's forced-open tooltip.
      if (!needsHold(event.pointerType) || grip !== null) {
        flash(t('span_not_on_a_clock'), 'danger');
      }

      return;
    }

    const origin = originOf(chip, block);
    const mode: 'move' | 'resize' = grip !== null ? 'resize' : 'move';

    // `/plan`'s clock (web and desktop): body-drags on task chips move or book
    // (`planClockDrag.ts` → `ClockHost`). Grips still resize here — only the
    // move family is refused so the two engines never double-write.
    if (mode === 'move' && identity.blockId === null && chip.closest('[data-plan-clock]') !== null) {
      return;
    }

    // Resize is only reachable on an already-positioned wrapper — a grip
    // only ever exists inside `[data-mine-agenda-block]`.
    if (mode === 'resize' && origin.start === null) {
      return;
    }

    const edge: 'top' | 'bottom' | null = mode === 'resize' ? (grip?.getAttribute('data-mine-agenda-grip') === 'top' ? 'top' : 'bottom') : null;

    const next: HeldGesture = {
      chip,
      canvas: (block ?? chip).closest(MINE_AGENDA_CANVAS_SELECTOR),
      blockId: identity.blockId,
      taskId: identity.taskId,
      mode,
      edge,
      onGrip: grip !== null,
      hour: hourHeightOf(container),
      pointerStart: event.clientY,
      pointerX: event.clientX,
      ground: groundY(),
      groundX: groundX(),
      holding: false,
      armed: false,
      holdTimer: null,
      origin,
      startedInOverdue: chip.closest(MINE_ARRANGE_OVERDUE_SELECTOR) !== null,
      day: origin.day,
      moved: false,
    };

    pressAt(next);

    if (needsHold(event.pointerType)) {
      next.holding = true;
      next.holdY = event.clientY;
      next.holdTimer = window.setTimeout(armHold, holdMs());
      held = next;

      return;
    }

    held = next;

    // No preventDefault() — "suppressing the default on pointerdown
    // suppresses the CLICK that follows it" (spec §3.9).
  }

  function onPointerMove(event: PointerEvent): void {
    if (held === null) {
      return;
    }

    if (held.holding) {
      held.holdY = event.clientY;

      if (!stillHolding(event.clientX - held.pointerX, event.clientY - held.pointerStart)) {
        abandonHold();
      }

      return;
    }

    if (!held.moved && Math.abs(event.clientY - held.pointerStart) < MINE_AGENDA_MOVE_THRESHOLD) {
      return;
    }

    if (!held.moved) {
      try {
        container.setPointerCapture(event.pointerId);
        held.pointerId = event.pointerId;
      } catch {
        held.pointerId = undefined;
      }

      held.ground = groundY();
    }

    held.moved = true;
    // `agenda.js:3213` — "the same class the list engine sets": it carries
    // the `grabbing` cursor wherever the pointer goes and refuses text
    // selection, and `live.js`'s `busy()` reads it to refuse a re-ask that
    // would redraw the page out from under this gesture.
    document.body.classList.add(DRAGGING_CLASS);
    held.at = { x: event.clientX, y: event.clientY };
    track(held.at);
    startDrift();
  }

  function release(event: PointerEvent): void {
    if (held === null) {
      return;
    }

    if (held.holding) {
      abandonHold();

      return;
    }

    if (held.pointerId !== undefined && container.hasPointerCapture?.(held.pointerId)) {
      container.releasePointerCapture(held.pointerId);
    }

    finish(event);
  }

  function bind(): void {
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
  }

  /**
   * Drop this call's OWN registrations, and only this call's — fix-round
   * review R1.
   *
   * ⚠️ `TEARDOWN.get(container) === teardown`. The three maps are keyed by
   * container, not by arm: a teardown handed back by an EARLIER call and run
   * after a LATER one has registered would otherwise delete the live engine's
   * entries while its listeners stayed bound — `mineAgendaDragArmed()` then
   * answered `false` about a container that was still listening, so the next
   * render armed a SECOND engine over the first. Measured on the unfixed
   * file: one press+move raised `onBlockMoving` twice, and one drag posted
   * twice.
   *
   * ⚠️ AND IT IS THE SECOND OF TWO, NOT THE FIRST — said plainly because no
   * test can fail on this line alone. `teardown`'s own `if (disarmed) return`
   * already stops a spent teardown reaching this far, and the `!loaded`
   * branch sets `disarmed` for the same reason; both callers are therefore
   * only ever this arm's own by the time they get here. This stays as the
   * braces to that belt: it is what keeps the registries safe the day
   * somebody gives this closure a second life.
   */
  function releaseRegistration(): void {
    if (TEARDOWN.get(container) !== teardown) {
      return;
    }

    ARMED.delete(container);
    ARMING.delete(container);
    TEARDOWN.delete(container);
  }

  const teardown = (): void => {
    // ⚠️ IDEMPOTENT (fix-round review R1). Everything below is a removal, and
    // a second run of it would reach past this engine: `document.body`'s own
    // dragging class and the `pointerup`/`pointercancel` net are SHARED, so a
    // spent teardown called again mid-gesture would unmark a drag it does not
    // own. Nothing here needs doing twice.
    if (disarmed) {
      return;
    }

    disarmed = true;
    driftGeneration++;

    if (held !== null && held.holdTimer !== null) {
      window.clearTimeout(held.holdTimer);
    }

    held = null;

    document.removeEventListener('touchmove', refuseTouchScrollListener);
    document.removeEventListener('contextmenu', refuseContextMenuListener);
    document.body.classList.remove(DRAGGING_CLASS);
    dropClickSwallow();

    // ⚠️ THE CONTAINER'S OWN TWO GO WITH THE DOCUMENT'S (drag review #7).
    // They were bound as anonymous closures and could not be removed at all,
    // so a "disarmed" engine still ran `pointerdown` and `pointermove` over
    // a container the host had already given up on.
    container.removeEventListener('pointerdown', onPointerDown);
    container.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', release);
    document.removeEventListener('pointercancel', release);

    // ⚠️ AND THE CONTAINER LEAVES `ARMED` (drag review #7). Left in it, the
    // next `armMineAgendaDrag()` on the same node returned early and handed
    // back this same, already-spent teardown — the engine dead for the life
    // of that node, which is the exact stage-4a failure mode. `ARMING` and
    // `TEARDOWN` go with it so a re-arm starts clean — but only while they
    // are still this call's own; see `releaseRegistration()` above.
    releaseRegistration();
  };

  TEARDOWN.set(container, teardown);

  // ⚠️ `web/drag/engine.ts` FIRST, AND NOTHING IS BOUND UNTIL IT LANDS — see this
  // file's own top docblock. A gesture that begins before the seven
  // utilities exist is a gesture that silently loses the edge scroll, the
  // scroll compensation, the touch-scroll refusal and the haptic, and no
  // amount of `?.` makes that visible to the reader.
  const loading = loadTasksDrag();

  ARMING.set(container, loading);

  void loading.then((loaded) => {
    if (disarmed) {
      return;
    }

    if (!loaded) {
      // ⚠️ A FAILED LOAD IS NOT CACHED — `chipDrag.ts`/`cardDrag.ts`'s own
      // house rule: a chunk that was slow, blocked, or 404'd by a deploy
      // mid-session must not leave the page looking armed with dragging
      // silently dead and no second try. The next render arms again, from
      // scratch.
      //
      // ⚠️ AND THIS CALL'S TEARDOWN IS SPENT WITH IT (fix-round review R1):
      // it now owns nothing, so a caller still holding it — this function's
      // own `@returns` invites exactly that — must not be able to reach in and
      // de-register whichever arm succeeded afterwards.
      disarmed = true;
      releaseRegistration();

      return;
    }

    ARMED.add(container);
    bind();
  });

  return teardown;
}

/**
 * Whether this container's agenda engine is live — `false` until its own
 * `web/drag/engine.ts` import has landed, and `false` again once it has been torn down.
 *
 * ⚠️ THE SECOND HALF IS THE POINT (drag review #7). A teardown that left the
 * container registered made every later arm a no-op, so this is the fact
 * both a host and a test need to be able to ask.
 */
export function mineAgendaDragArmed(container: Element): boolean {
  return ARMED.has(container);
}

/**
 * Tear down a container's agenda engine without having to re-supply
 * handlers just to reach the teardown `armMineAgendaDrag()` already
 * returned. A no-op for a container this file never armed.
 */
export function disarmMineAgendaDrag(container: Element): void {
  TEARDOWN.get(container)?.();
}
