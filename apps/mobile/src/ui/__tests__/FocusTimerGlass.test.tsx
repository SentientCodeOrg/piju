// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * ⚠️ THE SWIFTUI TREE AS DIVS: each view prints its name and its modifiers, so
 * the test reads the morph's wiring (shared ids, the animation key, the
 * VoiceOver labels). Whether SwiftUI then MORPHS is a device check.
 */
type Mod = { name: string; args: unknown[] };

vi.mock('@expo/ui/swift-ui/modifiers', () => {
  const mod = (name: string) => (...args: unknown[]): Mod => ({ name, args });
  return {
    accessibilityAddTraits: mod('accessibilityAddTraits'), accessibilityElement: mod('accessibilityElement'),
    accessibilityLabel: mod('accessibilityLabel'), animation: mod('animation'), buttonStyle: mod('buttonStyle'),
    font: mod('font'), foregroundStyle: mod('foregroundStyle'), glassEffect: mod('glassEffect'),
    glassEffectId: mod('glassEffectId'), monospacedDigit: mod('monospacedDigit'), padding: mod('padding'),
    kerning: mod('kerning'), textCase: mod('textCase'), fixedSize: mod('fixedSize'), frame: mod('frame'),
    Animation: { spring: () => 'spring', linear: () => 'linear' },
  };
});
/**
 * ⚠️ CAPTURED, NOT JUST STUBBED — mirrors `surface.test.tsx`'s own Reduce
 * Transparency mock: one module-level read at import plus a live listener,
 * so a test proves the on/off switch by firing the listener rather than by
 * mutating state before a render that already missed the one-time read.
 */
const state = vi.hoisted(() => ({ reduceMotion: false }));
const reduceMotionListener = vi.hoisted(() => ({ current: null as ((value: boolean) => void) | null }));

const laidOut = vi.hoisted(() => ({ current: null as null | ((event: { nativeEvent: { layout: { width: number } } }) => void) }));
vi.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: () => Promise.resolve(state.reduceMotion),
    addEventListener: (_event: string, cb: (value: boolean) => void) => {
      reduceMotionListener.current = cb;
      return { remove: () => { reduceMotionListener.current = null; } };
    },
  },
  // Keeps the wrapper's onLayout, so a test can lay it out at a width.
  View: ({ children, onLayout }: { children?: React.ReactNode; onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void }) => { laidOut.current = onLayout ?? null; return <>{children}</>; },
}));
vi.mock('@expo/ui/swift-ui', () => {
  const view = (kind: string) => ({ children, modifiers, label, onPress, id }: {
    children?: React.ReactNode; modifiers?: Mod[]; label?: string; onPress?: () => void; id?: string;
  }) => (
    <div data-kind={kind} data-mods={JSON.stringify(modifiers ?? [])} data-ns={id} onClick={onPress}>{label}{children}</div>
  );
  return {
    Host: view('Host'), Namespace: view('Namespace'), GlassEffectContainer: view('GlassEffectContainer'),
    HStack: view('HStack'), VStack: view('VStack'), Spacer: view('Spacer'), Text: view('Text'), Button: view('Button'),
  };
});
vi.mock('../theme', () => ({ activeScheme: () => 'light', colour: new Proxy({}, { get: () => '#000' }) }));

import { FocusTimerGlass } from '../FocusTimerGlass';

afterEach(() => {
  cleanup();
  state.reduceMotion = false;
  // ⚠️ NOT `reduceMotionListener.current = null` ANY MORE. `useReduceMotion`
  // subscribes to `AccessibilityInfo` once, ever, for the whole file (one
  // shared module-level store) — nulling the callback here after the first
  // test would strand every later test with a listener nothing can fire.
});

const mods = (el: Element): Mod[] => JSON.parse(el.getAttribute('data-mods') ?? '[]');
const find = (el: Element, name: string): Mod | undefined => mods(el).find((m) => m.name === name);
const ns = (): string => document.querySelector('[data-kind="Namespace"]')!.getAttribute('data-ns')!;

function draw(running: { clock: string; phase: string } | null, over: Partial<React.ComponentProps<typeof FocusTimerGlass>> = {}) {
  const props = { running, immersed: false, startLabel: 'Start 25 min', stopLabel: 'Stop', onStart: vi.fn(), onStop: vi.fn(), ...over };
  const view = render(<FocusTimerGlass {...props} />);
  return { ...view, props, rerun: (next: typeof running) => view.rerender(<FocusTimerGlass {...props} running={next} />) };
}

it('idle: Start is a labelled button carrying the timer glass id, and presses through', () => {
  const { props } = draw(null);
  const start = screen.getByText('Start 25 min');

  expect(start.getAttribute('data-kind')).toBe('Button');
  expect(find(start, 'glassEffectId')?.args).toEqual(['focus-timer', ns()]);
  fireEvent.click(start);
  expect(props.onStart).toHaveBeenCalledTimes(1);
});

it('running: the clock pill takes the SAME id Start had, so SwiftUI morphs one into the other', () => {
  const { container, rerun } = draw(null);
  const startId = find(screen.getByText('Start 25 min'), 'glassEffectId')?.args;

  rerun({ clock: '24:59', phase: 'Focus' });

  expect(screen.queryByText('Start 25 min')).toBeNull();
  const pill = [...container.querySelectorAll('[data-kind="HStack"]')].find((el) => find(el, 'glassEffectId'))!;
  expect(find(pill, 'glassEffectId')?.args).toEqual(startId);
  // The phase word sits beside the glass, not in it (it wrapped to "FOC / US" inside).
  expect(pill.textContent).not.toContain('Focus');
  // The clock takes the row; Stop sits under it, not beside it.
  expect(find(pill, 'frame')?.args).toEqual([{ maxWidth: 10000 }]);
  expect(pill.contains(screen.getByText('Stop'))).toBe(false);
  expect(screen.getByText('Stop').closest('[data-kind="VStack"]')).toBeTruthy();
  expect(find(screen.getByText('Stop'), 'glassEffectId')?.args).toEqual(['focus-stop', ns()]);
});

// ⚠️ THE HOST KEEPS ITS FIRST WIDTH: the wrapper's measured width is handed to SwiftUI as a frame.
it('sizes the glass to the width its wrapper is laid out at', () => {
  const { container } = draw(null);
  const frame = () => find(container.querySelector('[data-kind="GlassEffectContainer"]')!, 'frame')?.args[0];

  expect(frame()).toBeUndefined();
  act(() => laidOut.current!({ nativeEvent: { layout: { width: 374 } } }));
  expect(frame()).toEqual({ width: 374 });
});

it('animates on the idle/running flip', () => {
  const { container, rerun } = draw(null);
  const key = () => find(container.querySelector('[data-kind="GlassEffectContainer"]')!, 'animation')?.args[1];

  expect(key()).toBe(false);
  rerun({ clock: '24:59', phase: 'Focus' });
  expect(key()).toBe(true);
});

it('VoiceOver reads the running pill as one element, phase and remaining time; Stop presses through', () => {
  const { container, props } = draw({ clock: '12:03', phase: 'Focus' });
  const pill = [...container.querySelectorAll('[data-kind="HStack"]')].find((el) => find(el, 'accessibilityLabel'))!;

  expect(find(pill, 'accessibilityLabel')?.args).toEqual(['Focus, 12:03']);
  expect(find(pill, 'accessibilityElement')?.args).toEqual(['ignore']);
  fireEvent.click(screen.getByText('Stop'));
  expect(props.onStop).toHaveBeenCalledTimes(1);
});

it('draws the immersed clock at the immersed size', () => {
  draw({ clock: '24:59', phase: 'Focus' }, { immersed: true });

  expect((find(screen.getByText('24:59'), 'font')?.args[0] as { size: number }).size).toBe(56);
  // At 56pt the Spacer squeezed "24:59" onto two lines; fixed size keeps it on one.
  expect(find(screen.getByText('24:59'), 'fixedSize')).toBeTruthy();
});

it('the phase label matches FocusView.tsx\'s web styling — uppercase, 0.48 kerning, scaling with Dynamic Type', () => {
  draw({ clock: '12:03', phase: 'Focus' });
  const phase = screen.getByText('Focus');

  expect(find(phase, 'textCase')?.args).toEqual(['uppercase']);
  expect(find(phase, 'kerning')?.args).toEqual([0.48]);
  expect((find(phase, 'font')?.args[0] as { textStyle?: string }).textStyle).toBe('caption');
});

it('a second animation keys on `immersed`, so the clock size step (Focus phase only) animates too', () => {
  const { container, rerender, props } = draw({ clock: '24:59', phase: 'Focus' }, { immersed: false });
  const keys = () => mods(container.querySelector('[data-kind="GlassEffectContainer"]')!)
    .filter((m) => m.name === 'animation').map((m) => m.args[1]);

  expect(keys()).toEqual([true, false]);
  rerender(<FocusTimerGlass {...props} immersed />);
  expect(keys()).toEqual([true, true]);
});

/**
 * ⚠️ `resetModules`, NOT A REMOUNT — `useReduceMotion` is now one module-level
 * store shared by every caller (`reduceMotion.ts`'s own docblock: one
 * `AccessibilityInfo` listener total), so a plain remount here would reuse the
 * value every earlier test in this file already settled it to (`false`) and
 * never re-read `isReduceMotionEnabled`. A fresh module registry gets a fresh
 * store, the way a real cold start would; `reduceMotionListener.current` is
 * saved and put back after, so the LIVE-listener test below still reaches the
 * shared instance every other test in this file uses.
 */
it('Reduce Motion drops the spring for a plain, instant animation', async () => {
  const savedListener = reduceMotionListener.current;

  state.reduceMotion = true;
  vi.resetModules();

  const { FocusTimerGlass: Fresh } = await import('../FocusTimerGlass');
  const props = {
    running: null, immersed: false, startLabel: 'Start 25 min', stopLabel: 'Stop', onStart: vi.fn(), onStop: vi.fn(),
  };
  const { container, rerender } = render(<Fresh {...props} />);
  // The read is async (`isReduceMotionEnabled`); flush it before checking.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const key = () => find(container.querySelector('[data-kind="GlassEffectContainer"]')!, 'animation')?.args[0];

  rerender(<Fresh {...props} running={{ clock: '24:59', phase: 'Focus' }} />);
  expect(key()).toBe('linear');

  reduceMotionListener.current = savedListener;
});

it('the live Reduce Motion listener flips the animation without a remount', async () => {
  const { container, rerun } = draw(null);
  const key = () => find(container.querySelector('[data-kind="GlassEffectContainer"]')!, 'animation')?.args[0];

  // Flush the mount's own async read (resolves to `false`) before the
  // listener fires, or its later microtask undoes the listener's `true`.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(key()).toBe('spring');
  await act(async () => { reduceMotionListener.current?.(true); });
  rerun({ clock: '24:59', phase: 'Focus' });
  expect(key()).toBe('linear');
});
