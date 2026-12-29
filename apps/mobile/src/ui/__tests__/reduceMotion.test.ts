// @vitest-environment jsdom
/**
 * Row 7c: the effective value is the OS's own `isReduceMotionEnabled` OR'd
 * with the stored `app.look.reduceMotion` `state.tsx` tells this module about
 * through `setStoredReduceMotion` — never the stored setting alone, and never
 * the OS alone.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({ value: false, changed: undefined as ((v: boolean) => void) | undefined }));

vi.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: () => Promise.resolve(os.value),
    addEventListener: (_event: string, cb: (v: boolean) => void) => { os.changed = cb; },
  },
}));

import { setStoredReduceMotion, useReduceMotion } from '../reduceMotion';

let latest: boolean | undefined;

function Probe(): null {
  latest = useReduceMotion();

  return null;
}

beforeEach(() => {
  // ⚠️ `os.changed` IS NEVER RESET — `reduceMotion.ts`'s own `started` guard
  // means `AccessibilityInfo.addEventListener` is called exactly once for the
  // whole file (its first `subscribe()`), so this is the only handle later
  // tests have on the OS half at all.
  os.value = false;
  setStoredReduceMotion(false);
  act(() => os.changed?.(false));
});

afterEach(() => cleanup());

it('is false when neither the OS nor the stored setting asks for it', async () => {
  render(React.createElement(Probe));
  await act(async () => {});
  expect(latest).toBe(false);
});

it('follows a true stored setting even while the OS says false', async () => {
  setStoredReduceMotion(true);
  render(React.createElement(Probe));
  await act(async () => {});
  expect(latest).toBe(true);
});

// ⚠️ `os.value` ALONE ONLY DRIVES THE VERY FIRST TEST'S SUBSCRIBE — the
// module's own `started` guard (`reduceMotion.ts`) reads `isReduceMotionEnabled()`
// once, ever, so every later "OS says X" here fires the `reduceMotionChanged`
// listener directly, exactly as the real `AccessibilityInfo` would.
it('follows a true OS read even while the stored setting is false', async () => {
  render(React.createElement(Probe));
  await act(async () => {});
  act(() => os.changed?.(true));
  expect(latest).toBe(true);
});

it('stays true if the OS turns off but the stored setting is on, and the reverse', async () => {
  render(React.createElement(Probe));
  await act(async () => {});
  act(() => os.changed?.(true));
  expect(latest).toBe(true);

  act(() => os.changed?.(false));
  // Stored is still false here — OS alone flipping off with nothing stored drops it.
  expect(latest).toBe(false);

  act(() => setStoredReduceMotion(true));
  expect(latest).toBe(true);

  act(() => setStoredReduceMotion(false));
  expect(latest).toBe(false);
});
