/**
 * The drag engine's pure half: the arithmetic, the thresholds and the small
 * DOM readers that `engine.ts` and three React surfaces all ask rather than
 * restate.
 *
 * ⚠️ SPLIT OUT OF THE ENGINE, NOT WRITTEN FRESH. Everything here was the top of
 * the 2,089-line vanilla IIFE this directory replaces, and every comment below
 * records a bug that was paid for. The split is the one that file
 * already had: these functions were declared above `enable()` and published as
 * an object of their own, because they are the parts that can be wrong in a way
 * nobody notices and they are the parts other engines borrow. `engine.ts`
 * imports them and publishes them, with `enable`, as `window.TasksDrag` — one
 * publisher, one global, exactly as before.
 *
 * ⚠️ NOTHING HERE TOUCHES `window` AT MODULE SCOPE. Every reader below asks for
 * it inside a function, at gesture time, so importing this file on a document
 * that never drags — or in a renderer that has no document at all — does
 * nothing at all.
 */

import { t } from '../t';

/**
 * Where an item begins on the axis a zone reads, and how far it runs.
 *
 * ⚠️ THE KEYS STAY `top` AND `height` ON BOTH AXES — see `extent()` for why.
 */
export interface Extent {
  top: number;
  height: number;
}

/** A pointer position, in client space. */
export interface Point {
  x: number;
  y: number;
}

/** The two rows a dropped row now sits between, named by id. */
export interface NeighbourIds {
  after_id: string | null;
  before_id: string | null;
}

/**
 * What a preview drag marks: a row and which of its edges, or the zone itself.
 *
 * ⚠️ A UNION, BECAUSE `at` IS ABSENT AND NOT NULL ON THE ZONE ARM. The old
 * JSDoc said `{kind: string, at: number?}`, which reads as "sometimes
 * undefined"; the function has always returned an object with no `at` key at
 * all for an empty zone, and its own test asserts that by deep equality.
 */
export type MarkerPlan = { kind: 'zone' } | { kind: 'before' | 'after'; at: number };

/**
 * What `nudge()` actually answers.
 *
 * ⚠️ PIXELS, NOT FLAGS, AND THE OLD `@returns {{x: boolean, y: boolean}}` WAS
 * WRONG ABOUT IT. The fields start `false` and are overwritten with the
 * distance the element really moved — which is deliberate, and stated at
 * `nudge()`: a number is still falsy at zero, so every "did anything move" test
 * reads the same whichever value is in there.
 */
export interface Nudged {
  x: number | false;
  y: number | false;
}

/**
 * `window.TasksScroller`, read through the shape these two functions use.
 *
 * ⚠️ A LOCAL CAST, THE SAME ONE `web/app/mine/agendaDrag.ts` AND
 * `web/app/plan/planClockDrag.ts` KEEP FOR `window.TasksDrag`. `scroller.js` is
 * a vanilla module with no declaration file, and widening the global `Window`
 * from here would put a name on every module in the program for the sake of two
 * call sites.
 */
function scrollerWindow(): { TasksScroller?: { pane(): Element | null } } {
  return window as unknown as { TasksScroller?: { pane(): Element | null } };
}

/** How far a mouse must move before it is a drag and not a click. */
export const THRESHOLD = 6;

/**
 * How long a FINGER must hold a handle before the drag takes the gesture.
 *
 * ⚠️ THE HANDLE USED TO BE A DEAD STRIP. `touch-action: none` on the grip
 * says "the page does not scroll here", and the grips are a column down the
 * left edge of every row on the list — which on a phone is exactly where a
 * thumb lands. A swipe that started there scrolled nothing and reordered
 * the list after 6px instead. So the grip lets the browser pan again (see
 * `touch-action: manipulation` in the coarse-pointer block of tasks.css)
 * and the drag asks for a HOLD instead, which is what every touch list
 * anybody arrives here from asks for.
 *
 * ⚠️ MOUSE AND PEN ARE UNTOUCHED. Neither scrolls by dragging, so neither
 * has the conflict this solves, and making a mouse wait a third of a second
 * to move a card would be a regression on the pointer most of this product's
 * work is done with.
 */
export const HOLD_MS = 300;

/**
 * How far a finger may wander inside that hold and still be holding.
 *
 * Wider than THRESHOLD on purpose: a thumb resting on a 40px grip drifts a
 * few pixels without meaning to, and a hold cancelled at 6px would be a
 * handle most people cannot use. Past this the gesture is a scroll and the
 * candidacy is dropped outright — the browser is usually already panning
 * by then and has sent us a pointercancel of its own.
 */
export const HOLD_SLOP = 10;

/**
 * Where an item should land, given the boxes already in the zone and the
 * pointer.
 *
 * The only part of a drag that can be wrong in a way nobody notices, so it
 * is separated from the DOM and tested on its own.
 *
 * @param boxes In document order.
 * @returns The index to insert at.
 */
export function insertionIndex(boxes: Extent[], pointerY: number): number {
  for (let i = 0; i < boxes.length; i++) {
    const middle = boxes[i].top + (boxes[i].height / 2);

    if (pointerY < middle) {
      return i;
    }
  }

  return boxes.length;
}

/**
 * One item's extent along whichever axis a zone reads.
 *
 * ⚠️ THE KEYS STAY `top` AND `height` ON BOTH AXES, and that is not
 * sloppiness. insertionIndex() is the one part of a drag that can be wrong
 * in a way nobody notices, it is pure, and it is pinned by its own tests;
 * renaming its inputs to `start`/`size` for the sake of one caller
 * would rewrite those tests to prove the same arithmetic about
 * differently-spelled numbers. Read them as "where this item begins on the
 * axis, and how far it runs".
 *
 * @param box A DOMRect, or anything shaped like one.
 * @param across Whether the zone reads left-to-right.
 */
export function extent(box: { top: number; height: number; left: number; width: number }, across: boolean): Extent {
  return across
    ? { top: box.left, height: box.width }
    : { top: box.top, height: box.height };
}

/**
 * Whether a pointer has moved far enough to mean a drag.
 */
export function movedEnough(dx: number, dy: number): boolean {
  return Math.abs(dx) > THRESHOLD || Math.abs(dy) > THRESHOLD;
}

/**
 * Whether this pointer may start a drag at all.
 *
 * ⚠️ A touch that did not begin on a handle is a SCROLL. Returning true
 * here would mean the page stops scrolling wherever there are cards.
 *
 * ⚠️ `requireHandle` IS WHAT KEEPS NESTED DRAGGABLES APART. With a mouse
 * the whole item normally drags, which is right when one engine owns a
 * container — and wrong the moment another engine's items live INSIDE this
 * one's. The list is exactly that: a row is inside a section, both are
 * draggable, and without this a mouse press on a row's grip started the row
 * AND the section around it, so moving a task between sections reordered
 * the sections instead.
 *
 * @param pointerType 'mouse' | 'touch' | 'pen'
 * @param onHandle Whether the pointer went down on a drag handle.
 * @param requireHandle Whether the handle is the only way in.
 */
export function mayStart(pointerType: string, onHandle: boolean, requireHandle?: boolean): boolean {
  if (requireHandle) {
    return onHandle;
  }

  return pointerType === 'mouse' ? true : onHandle;
}

/**
 * Whether this pointer has to HOLD the handle before the drag starts.
 *
 * ⚠️ THE OTHER HALF OF mayStart(). That one answers "may this pointer drag
 * at all"; this one answers "and does it have to ask first". A finger has
 * to, because the same swipe means scroll — see HOLD_MS. A mouse never
 * does: it cannot scroll by dragging, so there is nothing to disambiguate
 * and a delay would only make the pointer this product is mostly used with
 * feel slower.
 *
 * @param pointerType 'mouse' | 'touch' | 'pen'
 */
export function needsHold(pointerType: string): boolean {
  return pointerType !== 'mouse';
}

/**
 * Whether a finger that has moved this far is still holding, or scrolling.
 */
export function stillHolding(dx: number, dy: number): boolean {
  return Math.abs(dx) <= HOLD_SLOP && Math.abs(dy) <= HOLD_SLOP;
}

/**
 * Where the FIRST item in a zone goes.
 *
 * ⚠️ NOT `zone.firstChild`. A zone can open with something that is not an
 * item and belongs above every item in it — the list's section heading
 * lives inside the tbody it heads — so inserting at the very front put the
 * dropped task above its own heading, where it stayed until the reader
 * reloaded. Only reachable when the zone has no items to anchor off; every
 * other drop lands next to a sibling.
 *
 * @param headerSelector What sits at the top and must stay there.
 * @returns What to insert before; null appends.
 */
export function firstSlot(zone: Element, headerSelector?: string): Node | null {
  if (!headerSelector) {
    return zone.firstChild;
  }

  // `:scope >` so a heading belonging to some nested zone is never
  // mistaken for this one's.
  const headers = zone.querySelectorAll(':scope > ' + headerSelector);

  return headers.length === 0 ? zone.firstChild : headers[headers.length - 1].nextSibling;
}

/**
 * What a preview drag marks, given the zone's items and the slot.
 *
 * The marker is a fact about ONE row: the item lands above the row wearing
 * `before`, or under the last row when the slot is past everything. An
 * empty zone has no row to say it, so the zone itself is marked — the one
 * case the zone highlight survives in preview mode.
 *
 * Pure, so the three-way rule is testable without a table.
 *
 * @param count How many items the zone holds, the held one aside.
 * @param index insertionIndex()'s answer.
 * @returns kind 'before'|'after'|'zone'; `at` is the sibling to mark, absent
 *          for 'zone'.
 */
export function markerPlan(count: number, index: number): MarkerPlan {
  if (count === 0) {
    return { kind: 'zone' };
  }

  if (index >= count) {
    return { kind: 'after', at: count - 1 };
  }

  return { kind: 'before', at: index };
}

/**
 * The id a row answers to on the wire, or null when it has none.
 *
 * ⚠️ A PROVISIONAL ROW HAS NO ID AND THAT IS DELIBERATE. task-create.js
 * draws a task created offline with `data-task-id` REMOVED — see
 * provisional() in web/offline/offline.ts — precisely so that everything addressing
 * rows by that attribute is inert on one. It is a real row on screen, it
 * takes a real slot in the group, and it has nothing the server could
 * resolve; naming it as a neighbour would send an anchor the server must
 * refuse, and the reader's drop would fail for a reason they cannot see.
 *
 * ⚠️ AND THE EMPTY STRING IS NOT AN ID EITHER. `getAttribute` answers ''
 * for an attribute present and blank, which `Number('')` then turns into a
 * 0 that is somebody's task id. Read as a string, refused when blank.
 *
 * ⚠️ AND THE `typeof` GUARD IS NOT REDUNDANT, whatever `lib.dom` says.
 * `neighbourIds()` below walks whatever array its caller hands it, and a
 * caller whose ordering group spans several DOM fragments builds that array
 * itself — a stray text node or a bare object in it must read as "no id"
 * rather than throw in the middle of a drop.
 *
 * @returns The id as the DOM holds it — a string, never a Number.
 */
export function rowId(row: Element | null): string | null {
  if (!row || typeof row.getAttribute !== 'function') {
    return null;
  }

  const id = row.getAttribute('data-task-id');

  return id === null || String(id).trim() === '' ? null : String(id);
}

/**
 * The two rows a dropped row now sits between, named by id.
 *
 * This is the whole wire contract of the cutover: a move used to say "put
 * me at index 3", which is a claim about a list the server has to renumber
 * to honour, and now says "put me after A and before B", which is a claim
 * about two rows and is still true when somebody else has meanwhile
 * inserted a row above both of them.
 *
 * ⚠️ THE GROUP IS READ AFTER THE DROP, AND THE CALLER OWES THAT. Every
 * caller here passes a collection queried from the live DOM once the row is
 * already in place — never a snapshot taken when the gesture began. The
 * drag lasted seconds; in that time live.js may have taken a row away,
 * another reader may have moved one, and a start-state answer would name
 * neighbours that are no longer on either side of anything.
 *
 * ⚠️ AND THE GROUP IS THE ORDERING GROUP, NOT THE ADJACENT DOM. A section
 * heading, a collapsed branch's tbody, an empty-state placeholder and the
 * next section's first row are all adjacent in the document and none of
 * them is a sibling in the order. Callers whose group spans several DOM
 * fragments — the list's sections do, because every child branch opens a
 * tbody of its own in the middle of one — must build the array themselves
 * and hand it here; see `web/app/mine/mineRowOrder.ts`.
 *
 * ⚠️ ID-LESS ROWS ARE STEPPED OVER, NOT STOPPED AT. See rowId(). The
 * nearest row in each direction that HAS an id is the answer, so a drop
 * between two tasks created offline still names the real pair around them.
 *
 * @param group The destination group in order, the dropped row included.
 * @param row The row that was dropped.
 * @returns null when the row is not in the group at all — see
 *          withNeighbours() for why that is not the same answer as "both
 *          ends".
 */
export function neighbourIds(group: ArrayLike<Element> | null | undefined, row: Element): NeighbourIds | null {
  const rows: Element[] = Array.prototype.slice.call(group || []);
  const at = rows.indexOf(row);
  const pair: NeighbourIds = { after_id: null, before_id: null };
  let i: number;

  if (at < 0) {
    return null;
  }

  for (i = at - 1; i >= 0; i--) {
    if (rowId(rows[i]) !== null) {
      pair.after_id = rowId(rows[i]);

      break;
    }
  }

  for (i = at + 1; i < rows.length; i++) {
    if (rowId(rows[i]) !== null) {
      pair.before_id = rowId(rows[i]);

      break;
    }
  }

  return pair;
}

/**
 * Put the neighbours onto a payload that already carries its `position`.
 *
 * ⚠️ `position` STAYS, EXACTLY AS IT WAS, AND IS NOT NEGOTIABLE. The server
 * reads the neighbours when they are there and the index when they are not,
 * and goes on taking both for a release — because either half of this
 * change can be rolled back on its own, and because public/sw.js caches
 * these scripts on purpose. A reader can be running a cached OLD script
 * against a NEW server, or a cached NEW script against a server mid-deploy;
 * sending both makes every one of those four combinations correct.
 *
 * ⚠️ AN EXPLICIT `null` IS AN ANSWER AND A MISSING KEY IS NOT. `after_id:
 * null` says "nothing above it — the head of the group", which is a fact
 * the reader chose; leaving the key out says "this client did not work it
 * out", which is what makes the server fall back to the index. So the pair
 * is written whenever it could be worked out, nulls and all, and written
 * NOWHERE ELSE — a row that is not in the group it was supposedly dropped
 * into is the one case we do not know, and claiming both ends there would
 * describe an empty group and move the row to a place nobody pointed at.
 *
 * @param payload Mutated in place, and handed back for chaining.
 * @param group The destination group, in order.
 * @param row The dropped row.
 * @returns The same payload.
 */
export function withNeighbours<T extends Record<string, unknown>>(
  payload: T,
  group: ArrayLike<Element> | null | undefined,
  row: Element
): T & Partial<NeighbourIds> {
  const pair = neighbourIds(group, row);
  // The same object, read through the two keys this function may add to it —
  // it is the CALLER's payload and is handed back, mutated, for chaining.
  const carrying = payload as T & Partial<NeighbourIds>;

  if (pair === null) {
    return carrying;
  }

  carrying.after_id = pair.after_id;
  carrying.before_id = pair.before_id;

  return carrying;
}

/** How close to an edge, in px, a held pointer starts the view scrolling. */
export const SCROLL_EDGE = 56;

/** The fastest an edge scrolls, in px per frame. */
export const SCROLL_MAX = 16;

/**
 * How fast a held pointer scrolls a span, given where it sits in it.
 *
 * Zero through the middle; within EDGE of either end it ramps toward MAX,
 * fastest at the very edge — and a pointer past the end scrolls at MAX,
 * not zero, because pointer capture keeps reporting positions outside the
 * span and the reader dragging hard against an edge means "keep going",
 * not "stop".
 *
 * A span too short to hold two bands and a middle shrinks its bands to a
 * quarter each, so a dead zone always survives — without one, every
 * position in a short scroller is an edge and the view never settles.
 *
 * Pure, so the ramp is testable without a screen.
 *
 * @param at Where the pointer is, on the span's own axis.
 * @param lo The span's near edge.
 * @param hi The span's far edge.
 * @param edge The band width, normally SCROLL_EDGE.
 * @param max The top speed, normally SCROLL_MAX.
 * @returns Signed px per frame: negative scrolls toward lo.
 */
export function scrollVelocity(at: number, lo: number, hi: number, edge: number, max: number): number {
  const band = Math.min(edge, (hi - lo) / 4);

  if (band <= 0) {
    return 0;
  }

  if (at < lo + band) {
    return -Math.ceil(max * Math.min(1, (lo + band - at) / band));
  }

  if (at > hi - band) {
    return Math.ceil(max * Math.min(1, (at - (hi - band)) / band));
  }

  return 0;
}

/**
 * Scroll one element toward a pointer held at its edge.
 *
 * Each axis asks only when the pointer is over the element on the
 * OTHER axis — a pointer held at the bottom of the screen must not
 * scroll a sidebar it is nowhere near. Whether anything moved is read
 * back off the element, because a scroller already at its end takes
 * the assignment and goes nowhere.
 *
 * ⚠️ PER AXIS, and in PIXELS rather than flags — a number is still falsy
 * at zero, so every "did anything move" test reads the same.
 *
 * ⚠️ PER AXIS, not one boolean. The list's horizontal scroller sits
 * around a list the WINDOW scrolls vertically: a single flag let a
 * sideways nudge claim the whole frame, and a drag held down the
 * grip gutter starved the page of vertical scrolling until the table
 * hit its left stop.
 *
 * @returns Which axes actually scrolled, in pixels — see `Nudged`.
 */
export function nudge(el: Element, at: Point): Nudged {
  const rect = el.getBoundingClientRect();
  const moved: Nudged = { x: false, y: false };

  if (at.x >= rect.left && at.x <= rect.right) {
    const vy = scrollVelocity(at.y, rect.top, rect.bottom, SCROLL_EDGE, SCROLL_MAX);

    if (vy !== 0) {
      const hadTop = el.scrollTop;
      el.scrollTop = hadTop + vy;
      moved.y = el.scrollTop - hadTop;
    }
  }

  if (at.y >= rect.top && at.y <= rect.bottom) {
    const vx = scrollVelocity(at.x, rect.left, rect.right, SCROLL_EDGE, SCROLL_MAX);

    if (vx !== 0) {
      const hadLeft = el.scrollLeft;
      el.scrollLeft = hadLeft + vx;
      moved.x = el.scrollLeft - hadLeft;
    }
  }

  return moved;
}

/**
 * The window is the outermost scroller, asked per axis for whatever
 * no inner scroller claimed. No over-the-element check: the pointer
 * is in the viewport by definition — and past its edge with capture,
 * which scrollVelocity reads as "keep going".
 *
 * ⚠️ PIXELS, NOT A FLAG, and the sign is the page's. A caller that measures
 * anything against a pointer position taken BEFORE the scroll has to know
 * how far the ground moved — see agenda.js, where a drag is a delta from
 * where the finger went down and a scroll silently invalidates it.
 *
 * ⚠️ AND `skipX`/`skipY` TAKE A NUMBER AS READILY AS A FLAG, because
 * `nudge()` above answers in pixels and its caller passes that answer
 * straight through. Only truthiness is read.
 *
 * @param skipX An inner scroller took the horizontal.
 * @param skipY An inner scroller took the vertical.
 * @returns How far the window actually moved vertically.
 */
export function nudgeWindow(at: Point, skipX: boolean | number, skipY: boolean | number): number {
  const vy = skipY ? 0 : scrollVelocity(at.y, 0, window.innerHeight, SCROLL_EDGE, SCROLL_MAX);
  const vx = skipX ? 0 : scrollVelocity(at.x, 0, window.innerWidth, SCROLL_EDGE, SCROLL_MAX);

  if (vy === 0 && vx === 0) {
    return 0;
  }

  const hadY = window.scrollY;
  window.scrollBy(vx, vy);

  return window.scrollY - hadY;
}

/**
 * Edge-scroll the page for an engine that runs its own pointer loop.
 *
 * ⚠️ THE ONLY WAY A TOUCH DRAG CAN REACH ANYTHING OFF-SCREEN, and the
 * reason is the bargain every engine here strikes: from the moment a hold
 * is served the browser's pan is refused move by move, so the finger that
 * is dragging is also the finger that would have scrolled. This engine's
 * own loop has edge-scrolled since it was written; agenda.js and
 * `web/app/mine/spanDrag.ts` drive their own pointers — a minute and a pair
 * of dates are not places in a list — and had no way to.
 *
 * ⚠️ MEASURED FAILURE: on a phone the week stacks into seven full-width
 * rows, so a bar lasting five days has its far end four rows below the
 * fold. Dragging its end grip there landed on the bottom navigation bar,
 * `cellAt()` answered null, and the gesture wrote nothing.
 *
 * ⚠️ IT ANSWERS IN PIXELS. A caller whose gesture is a delta from where the
 * finger went down must add this back, or the ground moves and the drag
 * does not — see driftFrame() in agenda.js.
 *
 * ⚠️ THE PANE, NOT THE WINDOW, wherever the page has one: on a work surface
 * `<html>` and `<body>` are one viewport with `overflow: hidden` and
 * `.tasks-pane` is what scrolls. The window then gets whatever the pane did
 * not take, which is NOT an else — a pane exists on every page of this
 * product but does not always scroll. Measured on a phone: `.tasks-pane` was
 * 1485px tall inside an 812px viewport with `scrollHeight === clientHeight`,
 * so the window was the scroller and an early return left an armed drag
 * unable to reach the day four rows below the fold.
 *
 * @param at Where the pointer is, in client space.
 * @returns How far the page actually moved vertically.
 */
export function edgeScroll(at: Point): number {
  flipStrip(at);

  const pane = scrollerWindow().TasksScroller?.pane();
  const took: Nudged = pane ? nudge(pane, at) : { x: 0, y: 0 };

  return took.y || nudgeWindow(at, true, !!took.y);
}

/** The calendar's sideways strip of pages — `web/app/mine/calendarPages.ts`' `CalendarStrip`. */
const STRIP_SELECTOR = '[data-mine-cal-strip]';
const FLIP_EDGE = 32;
const FLIP_HOLD_MS = 500;
const FLIP_EVERY_MS = 900;

/** The edge being held (−1 left, 1 right, 0 none), since when, the last frame that asked, and whether this gesture has been outside the bands yet. */
let flipHeld = { edge: 0, since: 0, asked: 0, armed: false };

/**
 * Turn the calendar strip one pane toward a pointer held at its edge —
 * calendar-scroll plan, C (B3). After 500 ms within 32px of the strip's left
 * or right edge, `scrollBy(±pane)`; again every 900 ms while held; nothing once
 * the pointer moves away. A whole pane, never a continuous nudge: a pane is a
 * week, and a drag wants the next week, not a sliver of it.
 *
 * ⚠️ CALLED EVERY FRAME BY BOTH LOOPS — `edgeScroll()` (agendaDrag, spanDrag)
 * and the engine's own (chipDrag). The clock is module state; a gap of more
 * than a few frames is a new gesture, so a hold never carries over a drop.
 *
 * @returns How far the strip moved, in pixels (0 with no strip).
 */
export function flipStrip(at: Point): number {
  const strip = document.querySelector<HTMLElement>(STRIP_SELECTOR);
  const box = strip?.getBoundingClientRect();
  const now = Date.now();
  // Only over the strip itself — never the "remove the date" band or a panel laid over it.
  const under = strip === null ? null : document.elementFromPoint(at.x, at.y);
  const edge =
    strip === null || box === undefined || at.y < box.top || at.y > box.bottom || under?.closest(STRIP_SELECTOR) !== strip || under.closest('[data-mine-cal-undated]') !== null
      ? 0
      : at.x >= box.left && at.x < box.left + FLIP_EDGE
        ? -1
        : at.x <= box.right && at.x > box.right - FLIP_EDGE
          ? 1
          : 0;
  const gesture = now - flipHeld.asked > 100;
  const fresh = gesture || edge !== flipHeld.edge;

  // A pickup inside a band does not flip: the pointer must leave the bands once first.
  flipHeld = { edge, since: fresh ? now : flipHeld.since, asked: now, armed: edge === 0 || (!gesture && flipHeld.armed) };

  if (strip === null || edge === 0 || !flipHeld.armed || now - flipHeld.since < FLIP_HOLD_MS) return 0;

  // The next turn is due FLIP_EVERY_MS from this one.
  flipHeld.since = now + FLIP_EVERY_MS - FLIP_HOLD_MS;

  const had = strip.scrollLeft;
  const pane = strip.querySelector('[data-mine-cal-page]')?.getBoundingClientRect().width || strip.clientWidth;

  strip.scrollBy(edge * pane, 0);

  return strip.scrollLeft - had;
}

/** How far the calendar strip has scrolled sideways — `groundY()`'s twin for the one horizontal ground (0 with no strip). */
export function groundX(): number {
  return document.querySelector(STRIP_SELECTOR)?.scrollLeft ?? 0;
}

/**
 * How far the ground has travelled, on every scroller at once.
 *
 * ⚠️ WHAT THE THREE ENGINES THAT DRIVE THEIR OWN POINTER MEASURE THE SCROLL
 * WITH, and it lives here because edgeScroll() above is the thing it is
 * measuring: that function nudges the pane and hands the WINDOW whatever
 * the pane would not take, so which of the two moved is its business and
 * not the caller's. A caller reading only one of them is right on most
 * pages and silently wrong on the page where the other is the scroller.
 *
 * ⚠️ A SUM, AND NOT TasksScroller.position(). That answers "the pane, or
 * else the window", which is the right answer for a reader's place in a
 * document and the wrong one here: on a page where a pane exists but does
 * not scroll, position() never moves while the ground does. The two are
 * never both scrolling one drag, so adding them is one number that changes
 * whichever of them actually carried the page.
 *
 * ⚠️ AND IT IS MEASURED RATHER THAN TAKEN FROM edgeScroll()'s RETURN,
 * which is the whole reason a caller wants it: the edge is not the only
 * thing that moves a page. A mouse has a wheel and a trackpad has two
 * fingers, and both keep working with a button held down — a reader who
 * reaches for one mid-drag moves the ground by an amount no engine here
 * was ever told about.
 *
 * @returns Pixels from the top, summed over pane and window.
 */
export function groundY(): number {
  const pane = scrollerWindow().TasksScroller?.pane();

  return (pane ? pane.scrollTop : 0) + (window.scrollY || 0);
}

/**
 * Refuse the browser the scroll it was about to make.
 *
 * ⚠️ NEEDED BECAUSE THE HANDLES CARRY `touch-action: manipulation`, and the
 * reason they do is at the foot of tasks.css: `none` says "the page does not
 * scroll here", which on a grip gutter down every row is a dead strip a
 * thumb wide. So the page keeps its scroll until the hold is served, and
 * from that moment this says no to each move instead.
 *
 * ⚠️ AND ONLY WHILE IT IS STILL CANCELLABLE. Once a pan has begun the
 * browser sends uncancellable moves, and calling preventDefault on one is a
 * console warning per frame for no effect.
 */
export function refuseTouchScroll(event: TouchEvent): void {
  if (event.cancelable) {
    event.preventDefault();
  }
}

/**
 * Refuse the menu a long press is also asking for — the BROWSER's own.
 *
 * The product's long press already stands down on a handle (web/menu/row.ts,
 * HANDLES). This is Android, which fires `contextmenu` from a press held
 * about half a second — well after a drag armed at 300ms — and would open
 * the native panel over something the reader is in the middle of moving.
 * iOS raises its selection callout instead, which `-webkit-touch-callout`
 * refuses in the stylesheet.
 */
export function refuseContextMenu(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Say, on the one sense a reader has left while their finger covers the
 * screen, that the hold was served.
 *
 * ⚠️ GUARDED AND IGNORED IF IT THROWS. `vibrate` is absent on iOS, refused
 * outright in a page that has had no user gesture on some Android builds,
 * and is the last thing that should be able to abandon a drag.
 *
 * ⚠️ AND READ THROUGH A SHAPE THAT ADMITS ITS ABSENCE. `lib.dom` declares
 * `Navigator.vibrate` as always present, which would make the guard above
 * unwritable — and the guard is the behaviour: it is the line that keeps
 * every iPhone out of the `try`.
 */
export function buzz(): void {
  const navigating = window.navigator as unknown as
    { vibrate?: (pattern: number) => boolean } | undefined;

  if (!navigating || !navigating.vibrate) {
    return;
  }

  try {
    navigating.vibrate(10);
  } catch {
    // A phone that will not buzz is a phone that will not buzz.
  }
}

/**
 * Controls that own their own pointer.
 *
 * ⚠️ The list view's cells are real inputs inside a row that drags. Without
 * this, picking a date would drag the row instead of opening the picker.
 *
 * ⚠️ EXPORTED, AND THE ORDER OF THE DECLARATIONS USED TO BE THE WHOLE OF IT.
 * In the IIFE this file replaces, `var` hoisted the NAME and not the value, so
 * listing this member in the export object above its own assignment sent it out
 * as `undefined` — which is not an error anywhere, it is a `closest()` that
 * quietly matches nothing and a guard that never fires. A module `const` in the
 * temporal dead zone would throw instead, loudly, and `engine.ts` builds the
 * published object below every declaration it names. agenda.js runs a pointer
 * loop of its own and needs the same list: a chip on the day view is its own
 * drag handle now and carries a ⋯ button inside it, which is one press meaning
 * two things unless both files agree on what a control is.
 */
export const INTERACTIVE = 'input, select, textarea, button, a, label, option';

/**
 * Swallow the click that follows the pointer's release, once.
 *
 * ⚠️ After a drop AND after a cancelled drag alike: the release lands on
 * whatever row is under the pointer, and the click that follows would open
 * the drawer on it — for a cancel, on a row the reader was merely carrying
 * something across.
 *
 * ⚠️ NEVER PUBLISHED ON `window.TasksDrag`, and it was not published from the
 * IIFE either — it sat below the export object there for exactly that reason.
 * Exported here only so `engine.ts` can reach it across the file boundary.
 */
export function swallowNextClick(): void {
  const swallow = function (click: Event): void {
    click.stopPropagation();
    click.preventDefault();
    document.removeEventListener('click', swallow, true);
  };

  document.addEventListener('click', swallow, true);
  window.setTimeout(function () {
    document.removeEventListener('click', swallow, true);
  }, 400);
}

/**
 * The scrollable elements a drag inside this container can push against.
 *
 * Walked once per drag, upward from the container: the list's horizontal
 * scroller, the board's, the drawer's own panel. Capped at three because
 * past that it is nested scrollers scrolling scrollers, which no screen
 * here has and no reader could steer.
 *
 * ⚠️ BY DECLARED OVERFLOW, not by whether it overflows right now. The
 * drawer's scroller holds a sparse task without overflowing at the moment
 * a drag starts, and content grows DURING drags — a scroller gated on its
 * current size fell through to the window, which scrolled the page behind
 * the fixed panel. A container with nothing to scroll costs nothing:
 * nudge() reads the movement back off the element, and an assignment that
 * goes nowhere claims no axis.
 *
 * ⚠️ NEVER PUBLISHED ON `window.TasksDrag` — see swallowNextClick().
 *
 * @returns Innermost first.
 */
export function scrollableAncestors(node: Element | null): Element[] {
  const found: Element[] = [];
  let current: Node | null = node ? node.parentNode : null;

  while (current && current.nodeType === 1 && current !== document.body && found.length < 3) {
    // `nodeType === 1` IS `Node.ELEMENT_NODE`, and the walk stops the moment
    // it is not — so this is an Element, read as one for `getComputedStyle`.
    const element = current as Element;
    const style = window.getComputedStyle(element);

    if (/(auto|scroll)/.test(style.overflowY) || /(auto|scroll)/.test(style.overflowX)) {
      found.push(element);
    }

    current = current.parentNode;
  }

  return found;
}

/**
 * Say a move failed. One builder for every catch in this file, because
 * three hand-rolled copies had already started to drift.
 *
 * ⚠️ THE MESSAGE IS NOT ESCAPED ANY MORE, AND MUST NOT BE. It used to go
 * through an `escapeHtml()` this file kept for the purpose, because
 * `UIkit.notification` rendered `message` as markup and a server's error
 * string — or the "<!DOCTYPE …" a JSON parse of an HTML error page embeds
 * — had to stop being markup before it reached a toast. `ui/app/Flash.tsx`
 * draws the string instead, so that escaping would now reach the reader as
 * a literal `&#39;` in the middle of the sentence meant for them. The
 * helper had no other caller and went with this call.
 *
 * ⚠️ `pos` AND `timeout` ARE UIkit's OWN DEFAULTS, NOW STATED. This call
 * passed neither, so it has always drawn top-center for 5000ms;
 * `TasksFlash.say` defaults to bottom-center at 6000, and silence here
 * would both move this toast and lengthen it.
 *
 * ⚠️ THE TRANSLATOR IS `web/t.ts`'s `t()`, WHICH IS WHAT THIS FILE ALWAYS
 * HAD: a bare `PijuT` with no English fallback, so a key with no translation
 * comes back AS THE KEY, exactly as `__()` answers on the server. The layer
 * this replaced took a fallback, so a string that resolved to nothing produced
 * a plausible English sentence and looked like a working feature — which is
 * what it had been doing for every string, on every page, in every locale,
 * because `window.t` was defined nowhere here.
 *
 * ⚠️ NEVER PUBLISHED ON `window.TasksDrag` — see swallowNextClick().
 */
export function moveFailedToast(error?: { message?: string } | null): void {
  // `window.TasksFlash` is `web/chrome/flashStore.ts`'s own shim, published
  // from ITS module scope for the vanilla modules that still read it; there is
  // no global declaration for it, so it is read through its shape here exactly
  // as that file writes it.
  const flashing = window as unknown as {
    TasksFlash?: {
      say?: (message: string, status?: string, options?: { pos?: string; timeout?: number }) => unknown;
    };
  };

  if (!flashing.TasksFlash || !flashing.TasksFlash.say) {
    return;
  }

  flashing.TasksFlash.say(
    (error && error.message)
      || (t('move_failed')),
    'danger',
    { pos: 'top-center', timeout: 5000 }
  );
}
