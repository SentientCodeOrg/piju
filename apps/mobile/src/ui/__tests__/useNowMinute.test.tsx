// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ change: null as null | ((state: string) => void), removed: 0, minute: '09:00', renders: 0 }));

vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, listen: (state: string) => void) => { held.change = listen; return { remove: () => { held.removed += 1; } }; },
  },
}));
vi.mock('../state', () => ({ useApp: () => ({ clock: { time: () => held.minute } }) }));

import { useNowMinute } from '../useNowMinute';

function Probe({ seen }: { seen: number[] }) {
  seen.push(useNowMinute('2026-10-03', '2026-10-03'));

  return null;
}

beforeEach(() => { vi.useFakeTimers(); held.change = null; held.removed = 0; held.minute = '09:00'; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('ticks every minute while active, stops in the background, re-reads and restarts on active', () => {
  const seen: number[] = [];

  render(<Probe seen={seen} />);
  expect(seen).toEqual([540]);

  held.minute = '09:01';
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(seen.at(-1)).toBe(541);

  act(() => { held.change!('background'); });
  const before = seen.length;
  held.minute = '09:30';
  act(() => { vi.advanceTimersByTime(10 * 60_000); });
  expect(seen).toHaveLength(before);

  act(() => { held.change!('active'); });
  expect(seen.at(-1)).toBe(570);

  held.minute = '09:31';
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(seen.at(-1)).toBe(571);
});

it('stops listening on unmount', () => {
  render(<Probe seen={[]} />).unmount();
  expect(held.removed).toBe(1);
});
