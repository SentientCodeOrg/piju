/**
 * One whole gesture, driven through the real engine: press, travel, frame,
 * drop.
 *
 * ⚠️ NEW WITH THE TYPESCRIPT PORT, AND IT IS THE ONLY TEST THAT RUNS THE HOT
 * PATH. The engine's own suite has only ever asserted its pure half and the one
 * listener that fires before a pixel moves; everything between `pointerdown`
 * and `onDrop` — the closure the five listeners share, the frame loop, the
 * placement, the pair read back off the zone — was covered by nothing. A
 * translation of 2,000 lines is exactly the change that can leave all of that
 * green and broken, so this drives it end to end.
 *
 * ⚠️ jsdom HAS NO LAYOUT, which is why the three things a drag reads from it
 * are stubbed HERE and nowhere in the engine: `getBoundingClientRect` (every
 * box is 0×0 otherwise, so every slot answers 0), `elementFromPoint` (answers
 * null, so no zone is ever found) and `requestAnimationFrame` (the loop has to
 * be pumped a frame at a time, or a test either hangs or asserts before the
 * frame that does the work). Nothing else is faked: the elements, the classes,
 * the listeners, the DOM moves and the promise are all real.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { enable } from '../engine';
import type { NeighbourIds } from '../helpers';

/** Every box this test hands the engine, by element. */
const BOXES = new WeakMap<Element, { top: number; height: number; left: number; width: number }>();

function box(el: Element, top: number, height: number): void {
  BOXES.set(el, { top, height, left: 0, width: 200 });
}

let frames: FrameRequestCallback[] = [];
let hitTest: (x: number, y: number) => Element | null = () => null;

beforeEach(() => {
  frames = [];

  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const found = BOXES.get(this) ?? { top: 0, height: 0, left: 0, width: 0 };

    return {
      top: found.top,
      bottom: found.top + found.height,
      height: found.height,
      left: found.left,
      right: found.left + found.width,
      width: found.width,
      x: found.left,
      y: found.top,
      toJSON: () => found,
    } as DOMRect;
  };

  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => {
    frames.push(fn);

    return frames.length;
  });

  document.elementFromPoint = ((x: number, y: number) => hitTest(x, y)) as typeof document.elementFromPoint;
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.body.className = '';
  hitTest = () => null;
});

/** Run exactly one frame of whatever the engine has booked. */
function frame(): void {
  const booked = frames;

  frames = [];

  for (const fn of booked) {
    fn(0);
  }
}

/**
 * A pointer event jsdom will carry. `PointerEvent` is not implemented there, so
 * this is a `MouseEvent` wearing the two fields the engine reads off one —
 * which is all the engine ever asks for, and `button` already defaults to 0.
 */
function pointer(type: string, x: number, y: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });

  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });

  return event;
}

/**
 * Two zones, three rows: `a` and `b` in the first, `c` in the second. Laid out
 * as one column, 40px a row, with a 400px gap so a drop in the second zone is
 * unambiguous.
 */
function board(): { container: HTMLElement; rows: Record<string, HTMLElement>; zones: HTMLElement[] } {
  const container = document.createElement('div');
  const first = document.createElement('div');
  const second = document.createElement('div');

  first.className = 'zone';
  second.className = 'zone';
  container.append(first, second);
  document.body.append(container);

  const rows: Record<string, HTMLElement> = {};

  for (const [name, into] of [['a', first], ['b', first], ['c', second]] as Array<[string, HTMLElement]>) {
    const row = document.createElement('div');

    row.className = 'row';
    row.setAttribute('data-task-id', name === 'a' ? '11' : name === 'b' ? '22' : '33');
    into.append(row);
    rows[name] = row;
  }

  box(rows.a, 0, 40);
  box(rows.b, 40, 40);
  box(rows.c, 400, 40);

  return { container, rows, zones: [first, second] };
}

it('a mouse drag across two zones moves the row and reports where it landed', async () => {
  const { container, rows, zones } = board();
  const dropped: Array<[Element, Element, number, NeighbourIds | null]> = [];

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    onDrop: (item, zone, index, neighbours) => {
      dropped.push([item, zone, index, neighbours]);
    },
  });

  // The press. A mouse needs no handle and serves no hold.
  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  expect(rows.a.getAttribute('draggable')).toBe('false');
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);

  // Past THRESHOLD, which is what makes a mouse press a drag.
  hitTest = () => rows.c;
  rows.a.dispatchEvent(pointer('pointermove', 12, 405));
  expect(rows.a.classList.contains('is-dragging')).toBe(true);
  expect(document.body.classList.contains('tasks-dragging')).toBe(true);

  // One frame: the loop drains the pointer, hit-tests, and places the row.
  frame();
  expect(zones[1].classList.contains('is-drop-target')).toBe(true);
  expect(Array.from(zones[1].children)).toEqual([rows.a, rows.c]);
  expect(Array.from(zones[0].children)).toEqual([rows.b]);

  // The release. The pair is read back off the zone AFTER the move.
  rows.a.dispatchEvent(pointer('pointerup', 12, 405));
  await Promise.resolve();

  expect(dropped).toHaveLength(1);
  expect(dropped[0][0]).toBe(rows.a);
  expect(dropped[0][1]).toBe(zones[1]);
  expect(dropped[0][2]).toBe(0);
  expect(dropped[0][3]).toEqual({ after_id: null, before_id: '33' });

  // And the engine let go of everything it had taken.
  expect(rows.a.classList.contains('is-dragging')).toBe(false);
  expect(rows.a.hasAttribute('draggable')).toBe(false);
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  expect(zones[1].classList.contains('is-drop-target')).toBe(false);
});

it('Escape puts the row back where the gesture began and posts nothing', async () => {
  const { container, rows, zones } = board();
  const dropped: Element[] = [];

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    onDrop: (item) => {
      dropped.push(item);
    },
  });

  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  hitTest = () => rows.c;
  // ⚠️ PAST THE LAST ROW'S MIDPOINT, which is the OTHER placement branch: after
  // the last ITEM rather than before a sibling.
  rows.a.dispatchEvent(pointer('pointermove', 12, 430));
  frame();
  expect(Array.from(zones[1].children)).toEqual([rows.c, rows.a]);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  expect(Array.from(zones[0].children)).toEqual([rows.a, rows.b]);
  expect(Array.from(zones[1].children)).toEqual([rows.c]);

  // The release that follows the key belongs to a drag that no longer exists.
  rows.a.dispatchEvent(pointer('pointerup', 12, 430));
  await Promise.resolve();

  expect(dropped).toHaveLength(0);
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);
});

it('a preview drag keeps the rows still, marks the slot, and moves once at the drop', async () => {
  const { container, rows, zones } = board();
  const landed: Array<[Element, Element, number, NeighbourIds | null]> = [];

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    preview: (item) => item.getAttribute('data-task-id') ?? '',
    onDrop: (item, zone, index, neighbours) => {
      landed.push([item, zone, index, neighbours]);
    },
  });

  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  hitTest = () => rows.c;
  rows.a.dispatchEvent(pointer('pointermove', 12, 405));

  // ⚠️ THE OTHER GESTURE. The item is dimmed rather than moved, and what rides
  // the pointer is a ghost hanging off <body>.
  expect(rows.a.classList.contains('is-drag-source')).toBe(true);
  expect(rows.a.classList.contains('is-dragging')).toBe(false);
  const ghost = document.querySelector('.tasks-drag-ghost');
  expect(ghost?.textContent).toBe('11');

  frame();

  // The row stayed in its own zone; one row below the insert point is marked.
  expect(Array.from(zones[0].children)).toEqual([rows.a, rows.b]);
  expect(rows.c.classList.contains('is-drop-before')).toBe(true);
  expect(zones[1].classList.contains('is-drop-target')).toBe(false);

  rows.a.dispatchEvent(pointer('pointerup', 12, 405));
  await Promise.resolve();

  // The one DOM move of a preview drag, made only now that the drop is real.
  expect(Array.from(zones[1].children)).toEqual([rows.a, rows.c]);
  expect(landed).toHaveLength(1);
  expect(landed[0][3]).toEqual({ after_id: null, before_id: '33' });
  expect(document.querySelector('.tasks-drag-ghost')).toBe(null);
  expect(rows.c.classList.contains('is-drop-before')).toBe(false);
});

it('a refused drop puts the row back and says so', async () => {
  const { container, rows, zones } = board();
  const said: string[] = [];

  (window as unknown as { TasksFlash: { say: (message: string) => void } }).TasksFlash = {
    say: (message: string) => said.push(message),
  };

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    onDrop: () => Promise.reject(new Error('the server said no')),
  });

  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  hitTest = () => rows.c;
  rows.a.dispatchEvent(pointer('pointermove', 12, 405));
  frame();
  expect(Array.from(zones[1].children)).toEqual([rows.a, rows.c]);

  rows.a.dispatchEvent(pointer('pointerup', 12, 405));
  // ⚠️ A MACROTASK, NOT A MICROTASK HOP. `onDrop` hands back a rejected
  // promise, so the engine's own `.then(...)` has to adopt it before the
  // `.catch(...)` that restores the row can run at all — a fixed number of
  // `await Promise.resolve()` is a count of ticks nobody should have to keep
  // right.
  await new Promise((resolve) => { setTimeout(resolve, 0); });

  // ⚠️ OPTIMISTIC, AND ROLLED BACK. The row went back to the parent and the
  // sibling the gesture began at, and the reader was told.
  expect(Array.from(zones[0].children)).toEqual([rows.a, rows.b]);
  expect(said).toEqual(['the server said no']);

  delete (window as unknown as { TasksFlash?: unknown }).TasksFlash;
});

it('a press that goes nowhere is a click, and the engine never takes the page', () => {
  const { container, rows, zones } = board();

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    onDrop: () => {},
  });

  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  rows.a.dispatchEvent(pointer('pointermove', 12, 12));
  frame();

  expect(rows.a.classList.contains('is-dragging')).toBe(false);
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  expect(Array.from(zones[0].children)).toEqual([rows.a, rows.b]);

  rows.a.dispatchEvent(pointer('pointerup', 12, 12));
});

it('a press on a control inside a row belongs to the control', () => {
  const { container, rows } = board();
  const field = document.createElement('input');

  rows.a.append(field);

  enable({
    container,
    itemSelector: '.row',
    zoneSelector: '.zone',
    onDrop: () => {},
  });

  field.dispatchEvent(pointer('pointerdown', 10, 10));
  hitTest = () => rows.c;
  field.dispatchEvent(pointer('pointermove', 12, 405));
  frame();

  // Picking a date in a list cell must open the picker, not drag the row.
  expect(rows.a.classList.contains('is-dragging')).toBe(false);
  expect(rows.a.hasAttribute('draggable')).toBe(false);
});

it("the frame loop turns the calendar strip one pane while a drag is held at its edge — chipDrag's only way into the next week", () => {
  const { container, rows } = board();
  const strip = document.createElement('div');
  const scrollBy = vi.fn();
  let now = 50_000;

  vi.spyOn(Date, 'now').mockImplementation(() => now);
  strip.setAttribute('data-mine-cal-strip', '');
  strip.scrollBy = scrollBy as unknown as HTMLElement['scrollBy'];
  Object.defineProperty(strip, 'clientWidth', { value: 800 });
  BOXES.set(strip, { top: 0, height: 600, left: 0, width: 800 });
  container.append(strip);
  hitTest = () => strip;

  enable({ container, itemSelector: '.row', zoneSelector: '.zone', onDrop: () => {} });

  rows.a.dispatchEvent(pointer('pointerdown', 10, 10));
  // Picked up inside the left band: the flip arms only once the pointer has crossed the middle.
  rows.a.dispatchEvent(pointer('pointermove', 400, 300));
  now += 16;
  frame();
  rows.a.dispatchEvent(pointer('pointermove', 790, 300));

  // A pointer held still: only the loop is running.
  for (let spent = 0; spent < 560; spent += 16) {
    now += 16;
    frame();
  }

  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(scrollBy).toHaveBeenCalledWith(800, 0);

  rows.a.dispatchEvent(pointer('pointerup', 790, 300));
  vi.restoreAllMocks();
});
