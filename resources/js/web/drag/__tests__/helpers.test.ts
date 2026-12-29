/**
 * The drag engine's pure half — the arithmetic, the thresholds and the two
 * small readers every other engine on these pages borrows.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-drag.test.mjs`, ASSERTION FOR ASSERTION. That
 * file loaded the vanilla engine with `new Function(source)` under a
 * hand-stubbed DOM, which is what a classic script allows and a TypeScript
 * module does not — node's `.mjs` runner cannot import one. Nothing about what
 * is asserted changed with the runner; what changed is that `window` here is
 * jsdom's real one, so `groundY()`'s two scrollers are set on it rather than on
 * a stub object the IIFE closed over.
 *
 * ⚠️ AND THE MODULE IS IMPORTED FOR ITS SIDE EFFECT, WITH THE GLOBAL READ BACK.
 * `window.TasksDrag` was the door `resources/js/app/task-drawer.js` came
 * through; round 5 deleted that file, and the door now serves the TypeScript
 * drag surfaces instead — `drag/__tests__/global.test.ts`'s own count is at
 * least six live consumers. Asserting the EXPORT rather than the local was
 * the point of the first test below. Reading the published object is
 * therefore also a test that the publication happened.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '../engine';
import { flipStrip, groundX, type Extent, type MarkerPlan, type NeighbourIds } from '../helpers';

interface TasksDragGlobal {
  insertionIndex(boxes: Extent[], pointerY: number): number;
  extent(box: { top: number; height: number; left: number; width: number }, across: boolean): Extent;
  groundY(): number;
  movedEnough(dx: number, dy: number): boolean;
  mayStart(pointerType: string, onHandle: boolean, requireHandle?: boolean): boolean;
  needsHold(pointerType: string): boolean;
  stillHolding(dx: number, dy: number): boolean;
  firstSlot(zone: Element, headerSelector?: string): Node | null;
  markerPlan(count: number, index: number): MarkerPlan;
  rowId(row: Element | null): string | null;
  neighbourIds(group: ArrayLike<Element> | null | undefined, row: Element): NeighbourIds | null;
  scrollVelocity(at: number, lo: number, hi: number, edge: number, max: number): number;
  THRESHOLD: number;
  HOLD_MS: number;
  HOLD_SLOP: number;
  INTERACTIVE: string;
}

const drag = (window as unknown as { TasksDrag: TasksDragGlobal }).TasksDrag;

/**
 * ⚠️ ONE LIST OF WHAT A CONTROL IS, for every engine on these pages.
 *
 * The engine has always turned away a press that landed on a control INSIDE a
 * draggable item — picking a date in a list cell must open the picker, not drag
 * the row. `resources/js/app/agenda.js` ran a pointer loop of its own and had
 * no such rule, which went unnoticed while its only touch surfaces were grips
 * holding one <i>; they became the whole block and the whole chip, and a chip
 * carries a ⋯ that is the only way a finger reaches the task menu on that
 * screen — so a press held on it armed the chip's drag, ate the button's click,
 * and wrote a time onto the task if the thumb travelled. That file is deleted
 * and `web/app/mine/agendaDrag.ts` is the clock's pointer loop now; the list
 * below is still the engine's to say, and still read off the published object.
 *
 * ⚠️ AND THE EXPORT IS WHAT IS ASSERTED, not the literal. In the IIFE this
 * module replaces, `var` hoisted the name and not the value: listed in the
 * export object above its own assignment, this went out as `undefined` — which
 * is not an error anywhere, it is a `closest()` that quietly matches nothing
 * and a guard that never fires. So the published object is what is read here,
 * exactly as a vanilla reader reads it.
 */
it("what counts as a control is the engine's to say, and it is exported", () => {
  expect(typeof drag.INTERACTIVE).toBe('string');

  for (const control of ['input', 'select', 'textarea', 'button', 'a', 'label', 'option']) {
    expect(
      drag.INTERACTIVE.split(',').map((one) => one.trim()).includes(control),
      `${control} is not in TasksDrag.INTERACTIVE`
    ).toBe(true);
  }
});

// ⚠️ "agenda.js GUARDS ITS OWN POINTER LOOP WITH THAT SAME LIST" RETIRED WITH
// ITS SUBJECT. It read `resources/js/app/agenda.js` off disk through a `?raw`
// import and asserted two things about that file's text: that it called
// `closest(Hold.INTERACTIVE)` rather than keeping a copy of the list, and that
// it declared no `var INTERACTIVE` of its own. The file is deleted — a source
// grep over a file that does not exist is not a weaker assertion, it is no
// assertion — and the clock's pointer loop is `web/app/mine/agendaDrag.ts`
// now, which is inside this TypeScript program and needs no text scan to be
// held to anything.

it('an empty zone takes the item at index 0', () => {
  expect(drag.insertionIndex([], 100)).toBe(0);
});

it('a pointer above the first midpoint inserts before it', () => {
  const boxes = [{ top: 100, height: 40 }, { top: 150, height: 40 }];
  expect(drag.insertionIndex(boxes, 110)).toBe(0);
});

it('a pointer below every midpoint appends', () => {
  const boxes = [{ top: 100, height: 40 }, { top: 150, height: 40 }];
  expect(drag.insertionIndex(boxes, 400)).toBe(2);
});

/**
 * The axis. Every zone in this product but one is a column of rows; the
 * overview's quick links are a ROW of pills, and the same arithmetic decides
 * the slot from the pointer's X against each pill's left edge.
 */
it('a column reads a box top-down and ignores its horizontal extent', () => {
  const box = { top: 100, height: 40, left: 7, width: 999 };
  expect(drag.extent(box, false)).toEqual({ top: 100, height: 40 });
});

it('a row reads the same box left-to-right', () => {
  const box = { top: 100, height: 40, left: 7, width: 999 };
  expect(drag.extent(box, true)).toEqual({ top: 7, height: 999 });
});

/**
 * The composition is the thing that can actually be wrong: extents measured on
 * one axis and a pointer read on the other would place every drop at index 0,
 * silently, because a row of pills all share a `top`.
 */
it('three pills in a row, and the pointer picks the slot by X', () => {
  // Same line, so every top is identical — which is exactly what makes a
  // Y-measured drag useless here.
  const pills = [
    { top: 200, height: 26, left: 0, width: 100 },
    { top: 200, height: 26, left: 110, width: 80 },
    { top: 200, height: 26, left: 200, width: 90 },
  ].map((box) => drag.extent(box, true));

  // Left of the first pill's midpoint (50).
  expect(drag.insertionIndex(pills, 20)).toBe(0);
  // Between the first midpoint and the second (150).
  expect(drag.insertionIndex(pills, 120)).toBe(1);
  // Past the last midpoint (245): the end.
  expect(drag.insertionIndex(pills, 280)).toBe(3);
});

it('measured down instead, every pill in one line answers the same slot', () => {
  // The regression this guards: identical tops, so the first midpoint is the
  // only one the pointer is ever above, and every drop lands first.
  const wrong = [
    { top: 200, height: 26, left: 0, width: 100 },
    { top: 200, height: 26, left: 110, width: 80 },
  ].map((box) => drag.extent(box, false));

  expect(drag.insertionIndex(wrong, 20)).toBe(0);
  expect(drag.insertionIndex(wrong, 120)).toBe(0);
});

/**
 * What a preview drag marks — the list's gesture, where the rows stay still
 * and one row says where the drop lands.
 */
it('the slot is said by the row below the insert point', () => {
  expect(drag.markerPlan(3, 0)).toEqual({ kind: 'before', at: 0 });
  expect(drag.markerPlan(3, 2)).toEqual({ kind: 'before', at: 2 });
});

it('past the end, the last row carries the marker on its other edge', () => {
  expect(drag.markerPlan(3, 3)).toEqual({ kind: 'after', at: 2 });
  // insertionIndex never answers past the count, but a plan is a plan.
  expect(drag.markerPlan(3, 7)).toEqual({ kind: 'after', at: 2 });
});

it('an empty group has no row to say it, so the zone itself does', () => {
  expect(drag.markerPlan(0, 0)).toEqual({ kind: 'zone' });
});

/**
 * The edge-scroll ramp: still through the middle, fastest at the edge.
 */
it('a pointer through the middle scrolls nothing', () => {
  expect(drag.scrollVelocity(400, 0, 800, 56, 16)).toBe(0);
});

it('the band ramps toward the edge, on both ends', () => {
  expect(drag.scrollVelocity(28, 0, 800, 56, 16)).toBe(-8);
  expect(drag.scrollVelocity(0, 0, 800, 56, 16)).toBe(-16);
  expect(drag.scrollVelocity(772, 0, 800, 56, 16)).toBe(8);
  expect(drag.scrollVelocity(800, 0, 800, 56, 16)).toBe(16);
});

it('past the edge means keep going, not stop', () => {
  // Pointer capture reports positions outside the span; a reader dragging
  // hard against an edge is not asking the view to freeze.
  expect(drag.scrollVelocity(-40, 0, 800, 56, 16)).toBe(-16);
  expect(drag.scrollVelocity(900, 0, 800, 56, 16)).toBe(16);
});

it('a short span shrinks its bands so a dead zone survives', () => {
  // 100px of scroller with two 56px bands would be all edge: every position
  // scrolls, and the view never settles. Bands cap at a quarter each.
  expect(drag.scrollVelocity(50, 0, 100, 56, 16)).toBe(0);
  expect(drag.scrollVelocity(10, 0, 100, 56, 16)).toBe(-10);
  expect(drag.scrollVelocity(0, 0, 0, 56, 16)).toBe(0);
});

/**
 * groundY(): how far the page has travelled, for the three engines that drive
 * their own pointer loop and have to notice.
 *
 * ⚠️ THE SUM IS THE WHOLE POINT, and it is what separates this from
 * TasksScroller.position(). That answers "the pane, or else the window", which
 * is right for a reader's place in a document; here the caller wants a number
 * that MOVES whenever the ground did, and edgeScroll() decides between the two
 * on its own — it nudges the pane and hands the window whatever the pane would
 * not take. A caller reading only the pane is correct on the app-shell pages
 * and silently frozen on the one where the window is the scroller.
 *
 * ⚠️ THE STUBS GO ON THE REAL `window` NOW. The IIFE this replaces closed over
 * a hand-made one, so setting a key on it WAS setting what the function read;
 * the module reads the document's own `window`, and jsdom's `scrollY` is an
 * accessor rather than a writable field — hence `defineProperty` rather than an
 * assignment, which would silently do nothing.
 */
function ground(paneTop: number | null, scrollY: number | undefined): number {
  (window as unknown as { TasksScroller?: { pane(): Element | null } }).TasksScroller =
    paneTop === null ? undefined : { pane: () => ({ scrollTop: paneTop }) as unknown as Element };
  Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true, writable: true });

  return drag.groundY();
}

afterEach(() => {
  delete (window as unknown as { TasksScroller?: unknown }).TasksScroller;
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
});

it('the pane\'s scroll is the ground where the pane is the scroller', () => {
  expect(ground(0, 0)).toBe(0);
  expect(ground(240, 0)).toBe(240);
});

it('the window\'s scroll is the ground where there is no pane at all', () => {
  // Settings, Trash and the Spaces list still scroll like documents.
  expect(ground(null, 0)).toBe(0);
  expect(ground(null, 240)).toBe(240);
});

it('a pane that does not scroll does not hide the window that does', () => {
  // Measured on a phone: `.tasks-pane` was 1485px tall inside an 812px
  // viewport with scrollHeight === clientHeight, so the WINDOW was the
  // scroller. position() would answer 0 forever here and the drift loop would
  // conclude the page had not moved.
  expect(ground(0, 264)).toBe(264);
});

it('nothing scrolling reads the same as no scroller', () => {
  // A number and not a flag: every caller subtracts two of these, so the
  // resting value has to be a real zero rather than undefined or NaN.
  expect(ground(0, undefined)).toBe(0);
  expect(ground(null, undefined)).toBe(0);
});

it('a small movement is a click, not a drag', () => {
  // Without a threshold every click on a card would be a zero-distance drag,
  // and the drawer would stop opening.
  expect(drag.movedEnough(0, 0)).toBe(false);
  expect(drag.movedEnough(3, 3)).toBe(false);
  expect(drag.movedEnough(0, 20)).toBe(true);
  expect(drag.movedEnough(-20, 0)).toBe(true);
});

it('a touch that did not begin on a handle is a scroll', () => {
  // ⚠️ The rule that keeps the page scrollable. Returning true for a bare
  // touch would mean the board stops scrolling wherever there are cards.
  expect(drag.mayStart('touch', false)).toBe(false);
  expect(drag.mayStart('touch', true)).toBe(true);
  expect(drag.mayStart('pen', false)).toBe(false);
});

it('a mouse drags from anywhere on the item', () => {
  expect(drag.mayStart('mouse', false)).toBe(true);
});

it('a finger has to hold the handle; a mouse never does', () => {
  // The handle scrolls the page like everything else until the hold is served
  // — which is what stopped the grip column being a dead strip down the left
  // edge of the list on a phone.
  expect(drag.needsHold('touch')).toBe(true);
  expect(drag.needsHold('pen')).toBe(true);
  expect(drag.needsHold('mouse')).toBe(false);
});

it('a hold tolerates more drift than a mouse drag needs to start', () => {
  // ⚠️ The two thresholds must not be the same number. A thumb resting on a
  // 40px grip drifts, and cancelling the hold at the mouse's 6px would be a
  // handle most people cannot use.
  expect(drag.HOLD_SLOP > drag.THRESHOLD).toBe(true);

  expect(drag.stillHolding(0, 0)).toBe(true);
  expect(drag.stillHolding(8, -8)).toBe(true);
  expect(drag.stillHolding(0, drag.HOLD_SLOP)).toBe(true);
  expect(drag.stillHolding(0, drag.HOLD_SLOP + 1)).toBe(false);
  expect(drag.stillHolding(-40, 0)).toBe(false);
});

it('the hold is long enough to tell from a flick and short enough to serve', () => {
  expect(drag.HOLD_MS >= 200).toBe(true);
  expect(drag.HOLD_MS <= 600).toBe(true);
});

// ⚠️ "a finger drags a calendar chip by the chip" WAS HERE AND ITS SUBJECT IS
// GONE. It pinned `calendar-dnd.js`'s `HANDLE_SELECTOR` — the chip itself being
// the handle, with `:not(.is-span)` keeping bars out — and that module was
// deleted with `my-tasks.blade.php`, the only page that loaded it. The calendar
// is React now and `MineCalendarChip.tsx` owns the question.
//
// Its second half asserted the engine rule that made the chip a handle for a
// finger and free for a mouse (`mayStart` with `requireHandle` left off). That
// rule is NOT lost with the test: "a touch that did not begin on a handle is a
// scroll" and "a mouse drags from anywhere on the item" above assert the same
// method on the same three pointer types. Keeping this one for its sake would
// have been a duplicate wrapped around a `readFileSync` that throws.

/**
 * ⚠️ The first item in an EMPTY zone. Every other drop anchors off a sibling;
 * this is the one path that has to know what a zone opens with.
 *
 * ⚠️ THE ZONES BELOW ARE STILL HAND-MADE, AND THAT IS THE POINT. `firstSlot()`
 * never reads a header's VALUE — the selector is only the key the fake zone
 * answers `querySelectorAll` on — so an object with the three members the
 * function touches proves exactly what a real tree would, and says which three
 * they are.
 */
function fakeZone(zone: { firstChild: unknown; querySelectorAll: (selector: string) => unknown[] }): Element {
  return zone as unknown as Element;
}

describe('the first slot in a zone', () => {
  it('a drop into an empty zone with no header goes to the front', () => {
    const zone = fakeZone({ firstChild: 'first-node', querySelectorAll: () => [] });

    expect(drag.firstSlot(zone)).toBe('first-node');
    expect(drag.firstSlot(zone, '.tasks-table-section')).toBe('first-node');
  });

  it('a drop into an emptied list group lands under its heading, not above it', () => {
    // The list's section name is a row inside the tbody it heads, so `firstChild`
    // put the task above its own heading — where it stayed until the reader
    // reloaded, because a move is not reloaded unless it also completed the task.
    const addRow = 'add-row';
    const heading = { nextSibling: addRow };
    const zone = fakeZone({
      firstChild: heading,
      querySelectorAll: (selector: string) =>
        selector === ':scope > .tasks-table-section' ? [heading] : [],
    });

    expect(drag.firstSlot(zone, '.tasks-table-section')).toBe(addRow);
  });

  // ⚠️ THE DAY NUMBER USED TO END UP UNDER THE TASK. A cell opens with its
  // number, and with no chip to anchor off the engine inserted at `firstChild`.
  it('a drop into a zone that opens with headers lands under the last of them', () => {
    // ⚠️ THE SELECTOR IS A LITERAL, AND IT WAS calendar-dnd.js's OWN. That
    // module was deleted with `my-tasks.blade.php`; the rule being driven here
    // was never its, though — it is `firstSlot()`'s, and the selector is only
    // the key the fake zone answers `querySelectorAll` on. The engine never
    // reads its VALUE, so a literal proves exactly what the constant did.
    //
    // ⚠️ AND IT IS NOT THE SIBLING ABOVE. That one hands `firstSlot` a zone with
    // ONE header; this one has three and pins that the slot is what follows the
    // LAST — the case that put the day number under the task when the engine
    // inserted at `firstChild` instead.
    const headerSelector = '.zone-head';
    const chipSlot = 'first-chip-or-null';
    const addButton = { nextSibling: chipSlot };
    const zone = fakeZone({
      firstChild: 'day-number',
      querySelectorAll: (selector: string) =>
        selector === ':scope > ' + headerSelector
          ? ['day-number', 'day-name', addButton]
          : [],
    });

    expect(drag.firstSlot(zone, headerSelector)).toBe(chipSlot);
  });
});

/**
 * flipStrip(): a drag held at the calendar strip's edge turns ONE pane —
 * calendar-scroll plan, C (B3). jsdom has no layout, so the strip's box and
 * its `scrollBy` are stubbed; the clock is `Date.now`.
 */
describe('flipStrip', () => {
  function strip(): { node: HTMLElement; scrollBy: ReturnType<typeof vi.fn> } {
    const node = document.createElement('div');
    const scrollBy = vi.fn();

    node.setAttribute('data-mine-cal-strip', '');
    node.getBoundingClientRect = () => ({ top: 100, bottom: 700, left: 200, right: 1000, width: 800, height: 600, x: 200, y: 100, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(node, 'clientWidth', { value: 800, configurable: true });
    node.scrollBy = scrollBy as unknown as HTMLElement['scrollBy'];
    document.body.append(node);
    // What is under the pointer: the strip inside its box, the page elsewhere.
    document.elementFromPoint = (x: number, y: number) => (x >= 200 && x <= 1000 && y >= 100 && y <= 700 ? node : document.body);

    return { node, scrollBy };
  }

  let now = 0;

  beforeEach(() => {
    // Forward only, and a gap: each test is a new gesture.
    now += 100_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  /** One call per 16ms frame, for `ms`. */
  function hold(at: { x: number; y: number }, ms: number): void {
    for (let spent = 0; spent < ms; spent += 16) {
      now += 16;
      flipStrip(at);
    }
  }

  /** The gesture starts mid-strip: a flip arms only once the pointer has been outside the bands. */
  const pickUp = (): void => hold({ x: 600, y: 300 }, 16);

  it('held 500ms within 32px of the right edge scrolls one pane right, then again every 900ms', () => {
    const { scrollBy } = strip();

    pickUp();
    hold({ x: 990, y: 300 }, 480);
    expect(scrollBy).not.toHaveBeenCalled();
    hold({ x: 990, y: 300 }, 48);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenLastCalledWith(800, 0);

    hold({ x: 990, y: 300 }, 880);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    hold({ x: 990, y: 300 }, 48);
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  it('the left edge scrolls one pane left', () => {
    const { scrollBy } = strip();

    pickUp();
    hold({ x: 210, y: 300 }, 528);
    expect(scrollBy).toHaveBeenCalledWith(-800, 0);
  });

  it('stops when the pointer moves away, and the clock starts over on return', () => {
    const { scrollBy } = strip();

    pickUp();
    hold({ x: 990, y: 300 }, 400);
    hold({ x: 600, y: 300 }, 32);
    hold({ x: 990, y: 300 }, 400);
    expect(scrollBy).not.toHaveBeenCalled();

    hold({ x: 990, y: 300 }, 528);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    hold({ x: 600, y: 300 }, 2000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('nothing happens above or below the strip, or with no strip at all', () => {
    hold({ x: 990, y: 300 }, 1000);

    const { scrollBy } = strip();

    hold({ x: 990, y: 50 }, 1000);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('edgeScroll() turns it too — agendaDrag and spanDrag reach it through their drift loop', () => {
    const { scrollBy } = strip();

    pickUp();
    for (let spent = 0; spent < 528; spent += 16) {
      now += 16;
      (window as unknown as { TasksDrag: { edgeScroll(at: { x: number; y: number }): number } }).TasksDrag.edgeScroll({ x: 990, y: 300 });
    }

    expect(scrollBy).toHaveBeenCalledWith(800, 0);
  });

  it('a pickup inside the band does not flip, however long it is held; leaving and coming back does, after 500ms', () => {
    const { scrollBy } = strip();

    hold({ x: 210, y: 300 }, 600);
    expect(scrollBy).not.toHaveBeenCalled();

    hold({ x: 600, y: 300 }, 32);
    hold({ x: 210, y: 300 }, 480);
    expect(scrollBy).not.toHaveBeenCalled();
    hold({ x: 210, y: 300 }, 48);
    expect(scrollBy).toHaveBeenCalledWith(-800, 0);

    // A new gesture (a gap between frames) starts disarmed again.
    now += 1000;
    hold({ x: 210, y: 300 }, 1000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('only over the strip itself: not while the "remove the date" band (or anything else) is under the pointer', () => {
    const { node, scrollBy } = strip();
    const band = document.createElement('div');

    band.setAttribute('data-mine-cal-undated', '');
    node.append(band);
    pickUp();
    document.elementFromPoint = () => band;
    hold({ x: 990, y: 300 }, 1000);
    document.elementFromPoint = () => document.body;
    hold({ x: 990, y: 300 }, 1000);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('groundX() is the strip\'s scrollLeft, 0 with no strip', () => {
    expect(groundX()).toBe(0);

    const { node } = strip();

    node.scrollLeft = 1600;
    expect(groundX()).toBe(1600);
  });
});
