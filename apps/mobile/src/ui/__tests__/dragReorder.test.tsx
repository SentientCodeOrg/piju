// @vitest-environment jsdom
/**
 * `useDragReorder` alone, over a harness list whose writes never land — so
 * what is drawn is the hook's own plan, not a store re-read: the plan must be
 * CUMULATIVE across lanes, a locked lane takes nothing, and the list's scroll
 * is off exactly while a row is lifted.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ pans: [] as any[], views: {} as Record<string, any>, quiet: false, sprung: 0, timed: 0 }));

vi.mock('../reduceMotion', () => ({ useReduceMotion: () => host.quiet }));

vi.mock('react-native', async () => {
  const web: any = await import('react-native-web' as string);
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  const AnimatedView = ReactModule.forwardRef((props: any, ref) => {
    if (props.testID) host.views[props.testID] = props;

    return ReactModule.createElement(web.Animated.View, { ...props, ref });
  });

  return {
    ...web,
    Animated: {
      ...web.Animated,
      View: AnimatedView,
      // ⚠️ COUNTED, NOT READ BACK THROUGH THE VALUE — react-native-web's own
      // spring/timing converge to their target SYNCHRONOUSLY in this jsdom
      // harness, so a value the reduce-motion snap should have reached is
      // reached either way; whether `Animated.spring`/`.timing` ran AT ALL is
      // the only signal `quiet`'s `.setValue` path actually took over.
      spring: (...args: unknown[]) => { host.sprung += 1; return web.Animated.spring(...args); },
      timing: (...args: unknown[]) => { host.timed += 1; return web.Animated.timing(...args); },
    },
    PanResponder: { create: (config: any) => { host.pans.push(config); return web.PanResponder.create(config); } },
  };
});

import { type DragDrop, type DragLane, useDragReorder } from '../dragReorder';

afterEach(() => {
  cleanup();
  host.pans = [];
  host.views = {};
  host.quiet = false;
  host.sprung = 0;
  host.timed = 0;
});

const words = { movedUp: 'up', movedDown: 'down', movedToSection: (name: string) => `to ${name}` };
const seen = { scrollEnabled: true, drops: [] as DragDrop[], menus: [] as string[] };

function List({ lanes }: { lanes: DragLane[] }): React.ReactElement {
  const drag = useDragReorder({
    enabled: true,
    lanes,
    version: lanes,
    words,
    // In flight for ever: the plan is all that draws the new order.
    onDrop: (drop) => { seen.drops.push(drop); return new Promise<void>(() => {}); },
  });
  const pool = new Map(lanes.flatMap((lane) => lane.ids).map((id) => [id, id]));

  seen.scrollEnabled = drag.scroll.scrollEnabled;
  (globalThis as any).press = (id: string) => drag.press(id, () => seen.menus.push(id));
  (globalThis as any).native = drag;

  return (
    <div>
      {lanes.map((lane) => (
        <React.Fragment key={lane.key}>
          <div data-testid={`drag-head:${lane.key}`} ref={() => { host.views[`drag-head:${lane.key}`] = drag.head(lane.key); }} />
          {drag.arrange(lane.key, lane.ids, pool).map((id) => (
            <div key={id} data-row={id} data-testid={`drag-row:${id}`} ref={() => { host.views[`drag-row:${id}`] = drag.row(id); }} />
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

const drawn = (): string[] => [...document.querySelectorAll('[data-row]')].map((node) => node.getAttribute('data-row')!);
const list = (): any => host.pans.find((one) => one.onMoveShouldSetPanResponderCapture);

/** Heads 40pt, rows 50pt, in drawing order. */
function layOut(): void {
  let y = 0;

  for (const node of document.querySelectorAll('[data-testid^="drag-"]')) {
    const id = node.getAttribute('data-testid')!;
    const height = id.startsWith('drag-head:') ? 40 : 50;

    act(() => host.views[id].onLayout({ nativeEvent: { layout: { x: 0, y, width: 320, height } } }));
    y += height;
  }
}

function drag(id: string, dy: number): void {
  const press = (globalThis as any).press(id);

  act(() => press.onLongPress({ x: 10, y: 10 }));
  act(() => { list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10 }); });
  act(() => press.onPressOut());
  act(() => list().onPanResponderMove({}, { dx: 0, dy: dy - 10, moveY: 0 }));
  act(() => list().onPanResponderRelease({}, {}));
}

const lanes = (): DragLane[] => [
  { key: 'a', head: true, name: 'A', ids: ['1', '2'] },
  { key: 'b', head: true, name: 'B', ids: ['3'] },
  { key: 'c', head: true, name: 'C', ids: ['4', '5'] },
];

it('draws every earlier drop while a later one lands in another lane — the plan is cumulative', async () => {
  seen.drops = [];
  render(<List lanes={lanes()} />);
  layOut();

  // Layout: A 0–40, 1 40–90 (65), 2 90–140 (115), B 140–180 (160), 3 180–230 (205), C 230–270 (250), 4 (295), 5 (345).
  // Row 1 (65) to 210: past B's heading and row 3 — the end of lane B.
  drag('1', 145);
  expect(drawn()).toEqual(['2', '3', '1', '4', '5']);
  await act(async () => {});
  expect(seen.drops.at(-1)).toMatchObject({ id: '1', from: 'a', to: 'b', ids: ['3', '1'], up: false });

  layOut();
  // Row 5 (345 in the new layout) up past row 4 (295): within lane C only.
  drag('5', -60);
  // ⚠️ Row 1 stays in B: a plan holding only lane C would have put it back in A.
  expect(drawn()).toEqual(['2', '3', '1', '5', '4']);
  await act(async () => {});
  expect(seen.drops.at(-1)).toMatchObject({ id: '5', from: 'c', to: 'c', ids: ['5', '4'], up: true });
});

it('a drop into a locked lane goes back where it came from, and sends nothing', async () => {
  seen.drops = [];
  render(<List lanes={[{ key: 'a', head: true, ids: ['1', '2'] }, { key: 'b', head: true, locked: true, ids: [] }]} />);
  layOut();

  // Row 1 (65) to 200: past row 2 (115) and B's heading (160).
  drag('1', 135);
  await act(async () => {});

  expect(seen.drops).toEqual([]);
  expect(drawn()).toEqual(['1', '2']);
});

it('the list scrolls again once the row is down, and a rest is the menu', () => {
  seen.menus = [];
  render(<List lanes={lanes()} />);
  layOut();

  const press = (globalThis as any).press('2');

  act(() => press.onLongPress({ x: 10, y: 10 }));
  expect(seen.scrollEnabled).toBe(false);
  act(() => press.onPressOut());
  expect(seen.scrollEnabled).toBe(true);
  expect(seen.menus).toEqual(['2']);
});

// ⚠️ THE LIFT IS FEEDBACK, NOT A FLOURISH — reduce motion snaps to the end
// value (`springScale`/`timeShift` in `dragReorder.tsx`) rather than skipping
// it, the same rule `FocusTimerGlass.tsx` states for its own morph.
//
// ⚠️ FLIPPED AFTER MOUNT, THEN A REAL PAN MOVE AND RELEASE — `handlers` (the
// root `PanResponder`) is a `useRef`, built once: its `onPanResponderMove`/
// `onPanResponderRelease` close over the FIRST render's `place`/`drop`/`lower`
// forever. Arming through `press.onLongPress` alone would not have caught
// this — `press` is handed back fresh every render — only a gesture actually
// dispatched through the captured `handlers.current` does. `live.current.quiet`
// is what lets a LATER flip still reach it.
it('a mid-drag flip to reduce motion still reaches the captured PanResponder, and snaps', () => {
  host.quiet = false;
  const { rerender } = render(<List lanes={lanes()} />);
  layOut();

  host.quiet = true;
  rerender(<List lanes={lanes()} />);

  const press = (globalThis as any).press('1');

  act(() => press.onLongPress({ x: 10, y: 10 }));
  act(() => { list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10 }); });
  act(() => press.onPressOut());
  // The move shifts row 2 out of the way — `place()`'s own `timeShift`.
  act(() => list().onPanResponderMove({}, { dx: 0, dy: 135, moveY: 0 }));
  // The release resets the lift — `drop()`'s own `lower()` → `springScale(1)`.
  act(() => list().onPanResponderRelease({}, {}));

  // Neither ran: both calls landed on `.setValue` instead, which react-native-web's
  // own spring/timing would otherwise converge to synchronously either way in this
  // harness — so reading the value back afterwards cannot tell snap from animate.
  expect(host.sprung).toBe(0);
  expect(host.timed).toBe(0);
});

it('without reduce motion, the same gesture animates — the control for the test above', () => {
  render(<List lanes={lanes()} />);
  layOut();

  const press = (globalThis as any).press('1');

  act(() => press.onLongPress({ x: 10, y: 10 }));
  act(() => { list().onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10 }); });
  act(() => press.onPressOut());
  act(() => list().onPanResponderMove({}, { dx: 0, dy: 135, moveY: 0 }));
  act(() => list().onPanResponderRelease({}, {}));

  expect(host.sprung).toBeGreaterThan(0);
  expect(host.timed).toBeGreaterThan(0);
});

it('a press with no point (a screen reader) opens the menu at once, and lifts nothing', () => {
  seen.menus = [];
  render(<List lanes={lanes()} />);

  const press = (globalThis as any).press('2');

  act(() => press.onLongPress(undefined));
  expect(seen.menus).toEqual(['2']);
  expect(seen.scrollEnabled).toBe(true);
});

// ── iOS: UIKit's drag (`DragMenuRow`/`DropArea`) feeding the same lane math ──

/** A native drag of `id`, the finger (the row's centre) to `to` in the list's points; `land` false is a cancel. */
function nativeDrag(id: string, to: number, land = true): void {
  const native = (globalThis as any).native;

  act(() => native.hold(id).onDragBegin());
  act(() => native.zone.onDragMove({ nativeEvent: { y: to, windowY: 0 } }));
  if (land) act(() => native.zone.onDrop());
  // Every native drag ends, a drop included.
  act(() => (globalThis as any).native.hold(id).onDragEnd());
}

it('a native drag reorders across lanes by the same math, and the plan stays cumulative', async () => {
  seen.drops = [];
  render(<List lanes={lanes()} />);
  layOut();

  nativeDrag('1', 210);
  expect(drawn()).toEqual(['2', '3', '1', '4', '5']);
  await act(async () => {});
  expect(seen.drops.at(-1)).toMatchObject({ id: '1', from: 'a', to: 'b', ids: ['3', '1'], up: false });

  layOut();
  nativeDrag('5', 285);
  expect(drawn()).toEqual(['2', '3', '1', '5', '4']);
  await act(async () => {});
  expect(seen.drops).toHaveLength(2);
});

it('a native drag that ends without a drop goes back, and sends nothing', async () => {
  seen.drops = [];
  render(<List lanes={lanes()} />);
  layOut();

  nativeDrag('1', 210, false);
  await act(async () => {});

  expect(seen.drops).toEqual([]);
  expect(drawn()).toEqual(['1', '2', '3', '4', '5']);
  // Down again: the next drag starts from idle.
  nativeDrag('2', 55);
  await act(async () => {});
  expect(seen.drops.at(-1)).toMatchObject({ id: '2', ids: ['2', '1'], up: true });
});

it('a row in a locked lane is not draggable natively, and its drag does nothing', async () => {
  seen.drops = [];
  render(<List lanes={[{ key: 'a', head: true, ids: ['1', '2'] }, { key: 'b', head: true, locked: true, ids: ['3'] }]} />);
  layOut();

  expect((globalThis as any).native.hold('1').draggable).toBe(true);
  expect((globalThis as any).native.hold('3').draggable).toBe(false);
  nativeDrag('3', 20);
  await act(async () => {});
  expect(seen.drops).toEqual([]);
});

it('a native drag hides the row’s own place (UIKit’s preview carries it), and shows it again after', () => {
  render(<List lanes={lanes()} />);
  layOut();

  const native = (globalThis as any).native;
  const hidden = (): boolean => host.views['drag-row:1'].style.flat().some((one: any) => one?.opacity === 0);

  act(() => native.hold('1').onDragBegin());
  act(() => (globalThis as any).native.zone.onDragMove({ nativeEvent: { y: 85, windowY: 0 } }));
  expect(hidden()).toBe(true);
  act(() => (globalThis as any).native.hold('1').onDragEnd());
  expect(hidden()).toBe(false);
});

it('a row a sync removes mid-drag ends the drag, so the next one can start', async () => {
  seen.drops = [];
  const { rerender } = render(<List lanes={lanes()} />);
  layOut();

  // Row 1 lifts, then vanishes before UIKit reports any end.
  act(() => (globalThis as any).native.hold('1').onDragBegin());
  rerender(<List lanes={[{ key: 'a', head: true, name: 'A', ids: ['2'] }, ...lanes().slice(1)]} />);
  layOut();

  nativeDrag('5', 230);
  await act(async () => {});
  expect(seen.drops.at(-1)).toMatchObject({ id: '5', ids: ['5', '4'] });
});
