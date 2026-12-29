// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../tabBarInset', () => ({ barClearance: (bottom: number) => bottom + 60 }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../icons', () => ({ Glyph: ({ name }: { name: string }) => <span data-testid="fab-glyph">{name}</span>, ICON: { rail: 24 } }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  radius: new Proxy({}, { get: () => 4 }),
  shadow: {},
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));

/**
 * ⚠️ `Chrome` STANDS IN, RECORDING WHAT IT WAS ASKED FOR — the real material
 * ladder is `surface.test.tsx`'s; this is only whether the Fab hands `Chrome`
 * the right `shape` and `tint` (P4, D13), and whether the touch target and
 * accessibility stay the Pressable's, not lost inside the swap.
 */
const seen = vi.hoisted(() => ({ shape: undefined as string | undefined, tint: undefined as string | undefined }));
// `useMaterial` only feeds the Fab's own pressed-opacity choice here (D13:
// dimming a glass ancestor breaks it) — the material ladder itself is
// `surface.test.tsx`'s, so a fixed 'opaque' keeps that choice out of the way.
vi.mock('../surface', () => ({
  RAIL_CLEARANCE: 0,
  useMaterial: () => 'opaque',
  Chrome: ({ children, shape, tint }: { children: React.ReactNode; shape?: string; tint?: string }) => {
    seen.shape = shape;
    seen.tint = tint;
    return <>{children}</>;
  },
}));

import { Fab, MoreOpenContext } from '../parts';

afterEach(cleanup);

it('is a circle tinted with the accent colour, glass on iOS 26 and solid accent otherwise (P4)', () => {
  render(<Fab label="Add a task" onPress={() => {}} />);

  expect(seen.shape).toBe('circle');
  expect(seen.tint).toBe('colour.accent');
});

it('keeps its hit target and accessibility role/label once wrapped in glass', () => {
  const onPress = vi.fn();
  render(<Fab label="Add a task" onPress={onPress} />);

  const button = screen.getByRole('button', { name: 'Add a task' });
  fireEvent.click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('fab-glyph').textContent).toBe('add');
});

it('steps aside while More is open (owner: it sat half under the grown bar)', () => {
  render(<MoreOpenContext.Provider value><Fab onPress={() => {}} label="Add" /></MoreOpenContext.Provider>);
  expect(screen.queryByLabelText('Add')).toBeNull();
});
