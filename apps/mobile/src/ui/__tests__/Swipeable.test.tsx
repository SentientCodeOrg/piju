// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ config: null as any, values: [] as { v: number }[], sprung: 0, quiet: false, knock: vi.fn() }));

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  Animated: {
    Value: class {
      v: number; constructor(v: number) { this.v = v; host.values.push(this); } setValue(v: number): void { this.v = v; }
      interpolate(config: object) { return { toJSON: () => config }; }
    },
    // Styles land in `data-style`, interpolations as their config, so geometry and motion can be read back.
    View: ({ children, style }: { children: React.ReactNode; style?: unknown }) =>
      <div data-style={JSON.stringify([style].flat(3).filter(Boolean).reduce((all: object, one) => ({ ...all, ...(one as object) }), {}), (key, value) => (value && typeof value === 'object' && 'v' in value ? value.v : value))}>{children}</div>,
    spring: (value: { v: number }, { toValue }: { toValue: number }) => ({ start: (done?: (r: { finished: boolean }) => void) => { host.sprung += 1; value.v = toValue; done?.({ finished: true }); } }),
  },
  PanResponder: { create: (config: unknown) => { host.config = config; return { panHandlers: {} }; } },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../haptics', () => ({ knock: host.knock }));
vi.mock('../reduceMotion', () => ({ useReduceMotion: () => host.quiet }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 0 }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  radius: new Proxy({}, { get: (_all, key) => (key === 'lg' ? 14 : 4) }),
  shadow: new Proxy({}, { get: () => ({}) }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));

import { Swipeable, type SwipeButton } from '../parts';
import { closeOpenSwipe } from '../swipeOpen';

afterEach(() => { cleanup(); closeOpenSwipe(); host.values = []; host.sprung = 0; host.quiet = false; host.knock.mockClear(); });

const button = (key: string, onPress = vi.fn()): SwipeButton => ({ key, label: key, glyph: 'when', onPress });

/** One row: its responder, and the offset it is drawn at. */
function row(leading: SwipeButton[] = [button('when')], trailing: SwipeButton[] = [button('priority'), button('move')], bleed?: number) {
  const first = host.values.length;

  render(<Swipeable leading={leading} trailing={trailing} bleed={bleed}>row</Swipeable>);
  const config = host.config;
  const shift = host.values[first];

  return {
    shift,
    drag: (dx: number, x0 = 200) => act(() => {
      config.onPanResponderMove({}, { dx, dy: 0, x0 });
      config.onPanResponderRelease({}, { dx, dy: 0, x0, vx: 0 });
    }),
    // As PanResponder has it before the grant: `x0` still 0, `moveX` where the finger is now.
    claims: (dx: number, start: number) => config.onMoveShouldSetPanResponder({}, { dx, dy: 0, x0: 0, moveX: start + dx }),
    /** The whole path a finger takes: claimed (or not), then moved and released. */
    swipe(dx: number, start = 200) {
      if (!this.claims(Math.sign(dx) * 13, start)) return false;
      this.drag(dx, start);
      return true;
    },
  };
}

/** The style a mocked Animated.View was drawn with. */
const drawn = (node: Element | null) => JSON.parse((node as HTMLElement).dataset.style ?? '{}');

it('settles open past half a slot, at gutter + n × (tile + gutter), and springs back short of it', () => {
  const one = row();

  one.drag(-40);
  expect(one.shift.v).toBe(0);
  one.drag(-50);
  expect(one.shift.v).toBe(-176);
  expect(host.knock).toHaveBeenCalledOnce();
  // From open, a drag back that leaves less than half a slot closes it.
  one.drag(120);
  expect(one.shift.v).toBe(-176);
  one.drag(140);
  expect(one.shift.v).toBe(0);
  one.drag(50);
  expect(one.shift.v).toBe(92);
});

it('opens either side from rest, first time — the back-edge guard reads where the finger started, not x0', () => {
  // PanResponder leaves `x0` at 0 until the grant: read as the start, every right swipe looked like the back edge.
  const right = row();

  expect(right.swipe(80)).toBe(true);
  expect(right.shift.v).toBe(92);
  expect(screen.getByTestId('swipe-when')).toBeTruthy();
  cleanup();

  const left = row();

  expect(left.swipe(-80)).toBe(true);
  expect(left.shift.v).toBe(-176);
  expect(screen.getByTestId('swipe-priority')).toBeTruthy();
  expect(screen.getByTestId('swipe-move')).toBeTruthy();
  // Then close, and the other way.
  act(() => closeOpenSwipe());
  expect(left.shift.v).toBe(0);
  expect(left.swipe(80)).toBe(true);
  expect(left.shift.v).toBe(92);
  act(() => closeOpenSwipe());
  expect(left.swipe(-80)).toBe(true);
  expect(left.shift.v).toBe(-176);
});

it('never opens a side with no buttons', () => {
  const one = row([], [button('priority')]);

  one.drag(120);
  expect(one.shift.v).toBe(0);
  one.drag(-200);
  expect(one.shift.v).toBe(-92);
});

it('keeps one row open app-wide, and a scroll start closes it', () => {
  const a = row();
  const b = row();

  a.drag(-60);
  expect(a.shift.v).toBe(-176);
  b.drag(60);
  expect(b.shift.v).toBe(92);
  expect(a.shift.v).toBe(0);

  act(() => closeOpenSwipe());
  expect(b.shift.v).toBe(0);
});

it('leaves a rightward swipe from the left screen edge to the system back gesture', () => {
  const one = row();

  expect(one.claims(40, 10)).toBe(false);
  expect(one.claims(40, 30)).toBe(true);
  expect(one.claims(-40, 10)).toBe(true);
  expect(one.claims(8, 100)).toBe(false);
});

it('a button press runs its act and closes the row; a tap on the open row only closes it', () => {
  const priority = vi.fn();
  const one = row([button('when')], [button('priority', priority)]);

  one.drag(-60);
  fireEvent.click(screen.getByTestId('swipe-priority'));
  expect(priority).toHaveBeenCalledOnce();
  expect(one.shift.v).toBe(0);

  one.drag(-60);
  fireEvent.click(screen.getByTestId('swipe-shut'));
  expect(one.shift.v).toBe(0);
  expect(priority).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('swipe-shut')).toBeNull();
});

it('snaps without a spring under Reduce Motion, and its tiles only fade', () => {
  host.quiet = true;
  const one = row();

  one.drag(-60);
  expect(one.shift.v).toBe(-176);
  expect(host.sprung).toBe(0);
  expect(drawn(screen.getByTestId('swipe-move').parentElement).transform).toEqual([]);
});

it('mounts no buttons at rest or under a press, only the side being swiped', () => {
  const one = row();

  expect(screen.queryByTestId('swipe-when')).toBeNull();
  expect(screen.queryByTestId('swipe-priority')).toBeNull();
  act(() => host.config.onPanResponderMove({}, { dx: 40, dy: 0, x0: 200 }));
  expect(screen.getByTestId('swipe-when')).toBeTruthy();
  expect(screen.queryByTestId('swipe-priority')).toBeNull();
  one.drag(-60);
  expect(screen.queryByTestId('swipe-when')).toBeNull();
  expect(screen.getByTestId('swipe-priority')).toBeTruthy();
  one.drag(176);
  expect(screen.queryByTestId('swipe-priority')).toBeNull();
  expect(screen.queryByTestId('swipe-when')).toBeNull();
});

it('a swipe settles open without firing any act; its tile fires it', () => {
  const when = vi.fn();
  const priority = vi.fn();
  const one = row([button('when', when)], [button('priority', priority)]);

  one.drag(60);
  expect(one.shift.v).toBe(92);
  one.drag(-200);
  expect(one.shift.v).toBe(-92);
  expect(when).not.toHaveBeenCalled();
  expect(priority).not.toHaveBeenCalled();
  one.drag(200);
  fireEvent.click(screen.getByTestId('swipe-when'));
  expect(when).toHaveBeenCalledOnce();
  expect(one.shift.v).toBe(0);
});

it('draws inset tiles: 76pt wide, 8pt gutters, 6pt top and bottom, radius 14, over the tray', () => {
  const one = row();

  one.drag(-60);
  const priority = screen.getByTestId('swipe-priority');
  const side = priority.parentElement!.parentElement as HTMLElement;

  expect(drawn(priority.parentElement).width).toBe(76);
  expect(side.style.paddingLeft).toBe('8px');
  expect(side.style.paddingRight).toBe('8px');
  expect(side.style.paddingTop).toBe('6px');
  expect(side.style.paddingBottom).toBe('6px');
  expect(side.style.gap || side.style.columnGap).toMatch(/^8px/);
  expect(side.style.right).toBe('0px');
  expect(priority.style.borderTopLeftRadius || priority.style.borderRadius).toMatch(/^14px/);
});

it('draws an icon-only tile on deep, opaque fills', () => {
  const one = row();

  one.drag(60);
  const when = screen.getByTestId('swipe-when');

  expect(when.style.backgroundColor).toBe('rgb(84, 97, 200)');
  // Icon only: no words on the tile, the label is its accessible name.
  expect(when.textContent).toBe('');
  expect(when.getAttribute('aria-label')).toBeTruthy();
  one.drag(-200);
  expect(screen.getByTestId('swipe-priority').style.backgroundColor).toBe('rgb(163, 74, 6)');
  expect(screen.getByTestId('swipe-move').style.backgroundColor).toBe('rgb(51, 65, 85)');
});

it('fades and scales each tile in as the row uncovers it, nearest the edge first', () => {
  const one = row();

  one.drag(60);
  expect(drawn(screen.getByTestId('swipe-when').parentElement).opacity)
    .toEqual({ inputRange: [8, 92], outputRange: [0, 1], extrapolate: 'clamp' });
  one.drag(-200);
  const move = drawn(screen.getByTestId('swipe-move').parentElement);
  const priority = drawn(screen.getByTestId('swipe-priority').parentElement);

  expect(move.opacity).toEqual({ inputRange: [-92, -8], outputRange: [1, 0], extrapolate: 'clamp' });
  expect(move.transform).toEqual([{ scale: { inputRange: [-92, -8], outputRange: [1, 0.9], extrapolate: 'clamp' } }]);
  expect(priority.opacity).toEqual({ inputRange: [-176, -92], outputRange: [1, 0], extrapolate: 'clamp' });
});

it('the swiped row carries its own fill and the card padding it bleeds into', () => {
  const one = row(undefined, undefined, 16);
  const surface = screen.getByText('row') as HTMLElement;

  expect(drawn(surface).paddingHorizontal).toBe(16);
  expect(drawn(surface).backgroundColor).toBeTruthy();
  expect((surface.parentElement as HTMLElement).style.marginLeft).toBe('-16px');
  one.drag(-60);
  expect(drawn(screen.getByText('row')).borderTopRightRadius).toBe(12);
});
