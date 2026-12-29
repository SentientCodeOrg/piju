// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * ⚠️ MUTABLE, SO EACH TEST CAN SET PLATFORM AND REDUCE TRANSPARENCY WITHOUT
 * `resetModules`. That dance (`PdfPage.test.tsx`'s own pattern) exists for a
 * module that PICKS its renderer at import; `surface.tsx`'s `glass` does too,
 * but `expo-glass-effect`'s real package fails to resolve under vitest either
 * way (`require` is Node's own CJS resolution, not the ESM graph `vi.mock`
 * instruments — the file's own "vitest has no suffixes" note), so `glass` is
 * `null` here regardless of `state.os`. Only `Chrome`'s RENDER-time read of
 * `Platform.OS` needs to vary, and a getter does that with no reset.
 */
const state = vi.hoisted(() => ({ os: 'ios' as 'ios' | 'android', reduceTransparency: false }));

/**
 * ⚠️ CAPTURED, NOT JUST STUBBED — `surface.tsx` now reads Reduce Transparency
 * ONCE at import (module-level, D-something P4 review) and fires this
 * listener on every later change, so a test proves the live path by calling
 * it directly rather than by mutating `state` before a render that already
 * missed the one-time read.
 */
const transparencyListener = vi.hoisted(() => ({ current: null as ((value: boolean) => void) | null }));

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  get Platform() { return { OS: state.os }; },
  AccessibilityInfo: {
    isReduceTransparencyEnabled: () => Promise.resolve(state.reduceTransparency),
    addEventListener: (_event: string, cb: (value: boolean) => void) => {
      transparencyListener.current = cb;
      return { remove: () => { transparencyListener.current = null; } };
    },
  },
}));
// RN flattens a `style` array through `StyleSheet`; a plain `<div>` does not, so this does it by hand.
const flatten = (style: unknown): object =>
  Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean).map(flatten)) : (style as object) ?? {};

vi.mock('expo-blur', () => ({
  BlurView: ({ children, style }: { children: React.ReactNode; style?: unknown }) =>
    <div data-testid="blur" style={flatten(style)}>{children}</div>,
}));
vi.mock('../theme', () => ({
  activeScheme: () => 'light',
  colour: new Proxy({}, { get: () => '#000' }),
  radius: { lg: 14, pill: 999 },
  themed: (factory: () => unknown) => factory(),
}));

import { Chrome, materialFor } from '../surface';

/**
 * ⚠️ `materialFor` IS THE WHOLE FALLBACK DECISION, WITH NO NATIVE MODULE
 * INVOLVED — see its own doc comment. This is what proves the decision is
 * right without needing the real `GlassView`, which stays a device check.
 */
it('picks glass only with every gate open, on iOS', () => {
  expect(materialFor({ ios: true, hasGlass: true, apiMatches: true, reduceTransparency: false, tinted: false })).toBe('glass');
  expect(materialFor({ ios: true, hasGlass: true, apiMatches: true, reduceTransparency: false, tinted: true })).toBe('glass');
});

// ⚠️ THE MUTATION EACH LINE CATCHES: deleting that one gate from `materialFor`
// would still answer 'glass' here.
it('drops out of glass when any one gate closes', () => {
  expect(materialFor({ ios: false, hasGlass: true, apiMatches: true, reduceTransparency: false, tinted: false })).not.toBe('glass');
  expect(materialFor({ ios: true, hasGlass: false, apiMatches: true, reduceTransparency: false, tinted: false })).not.toBe('glass');
  expect(materialFor({ ios: true, hasGlass: true, apiMatches: false, reduceTransparency: false, tinted: false })).not.toBe('glass');
  expect(materialFor({ ios: true, hasGlass: true, apiMatches: true, reduceTransparency: true, tinted: false })).not.toBe('glass');
});

it('blurs on iOS with no glass, for an untinted piece not reducing transparency', () => {
  expect(materialFor({ ios: true, hasGlass: false, apiMatches: false, reduceTransparency: false, tinted: false })).toBe('blur');
});

// ⚠️ A TINTED PIECE (the Fab, the banner) SKIPS BLUR — `expo-blur` carries no
// colour of its own (file header). Deleting `tinted` from the blur gate would
// blur the Fab instead of keeping its solid accent.
it('goes straight to opaque for a tinted piece with no glass, never blur', () => {
  expect(materialFor({ ios: true, hasGlass: false, apiMatches: false, reduceTransparency: false, tinted: true })).toBe('opaque');
});

it('is opaque whenever Reduce Transparency is on, even on iOS with glass available', () => {
  expect(materialFor({ ios: true, hasGlass: true, apiMatches: true, reduceTransparency: true, tinted: false })).toBe('opaque');
});

it('is opaque off iOS, whatever the other gates say', () => {
  expect(materialFor({ ios: false, hasGlass: true, apiMatches: true, reduceTransparency: false, tinted: false })).toBe('opaque');
});

/**
 * `Chrome` itself, in the branches this test environment can reach: no
 * native `expo-glass-effect` module resolves here, so `glass` is always
 * `null` and `Chrome` draws blur or opaque — this is what catches a wiring
 * mistake `materialFor`'s own unit tests cannot (a `shape`/`tint`/`style`
 * prop lost on the way to the rendered element).
 */
afterEach(() => {
  cleanup();
  state.os = 'ios';
  state.reduceTransparency = false;
  // ⚠️ THE MODULE'S OWN VALUE OUTLIVES THE TEST that flips it (module-level
  // state, by design — see the header note) — reset it through the same
  // listener so tests stay order-independent.
  transparencyListener.current?.(false);
});

/** Flushes the async `isReduceTransparencyEnabled` read inside `useReduceTransparency`. */
async function settle() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

/** Fires the module's one live listener, the way `AccessibilityInfo` would. */
async function fireReduceTransparency(value: boolean) {
  await act(async () => { transparencyListener.current?.(value); });
}

it('draws the untinted menu piece as blur on iOS with no native glass module', async () => {
  render(<Chrome>content</Chrome>);
  await settle();

  expect(screen.getByTestId('blur').textContent).toBe('content');
});

it('draws a tinted piece (the Fab) as opaque with its tint, skipping blur, on iOS with no glass', async () => {
  render(<Chrome tint="rgb(1,2,3)" shape="circle">content</Chrome>);
  await settle();

  expect(screen.queryByTestId('blur')).toBeNull();
  expect(screen.getByText('content').style.backgroundColor).toBe('rgb(1, 2, 3)');
});

// ⚠️ UNTINTED ON PURPOSE — the Fab's own tint already forces opaque
// regardless of platform (the test above), so tinted content here would
// pass even with the `ios` gate deleted from `materialFor`'s blur branch.
// Untinted content would blur on iOS (the first test above), so staying
// opaque here is what actually proves `Chrome` wires Android's `Platform.OS`
// into the decision rather than defaulting to blur.
it('is opaque on Android for untinted content, which would have blurred on iOS', async () => {
  state.os = 'android';
  render(<Chrome>content</Chrome>);
  await settle();

  expect(screen.queryByTestId('blur')).toBeNull();
});

it('is opaque once the reduce-transparency listener fires true, even for the untinted menu', async () => {
  render(<Chrome>content</Chrome>);
  await settle();
  expect(screen.getByTestId('blur')).toBeTruthy();

  await fireReduceTransparency(true);

  expect(screen.queryByTestId('blur')).toBeNull();
  expect(screen.getByText('content')).toBeTruthy();
});
