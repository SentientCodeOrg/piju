// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ quiet: false }));

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...await import('@piju/ui') }));
vi.mock('../reduceMotion', () => ({ useReduceMotion: () => host.quiet }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  font: new Proxy({}, { get: () => 'serif' }),
  textFactor: () => 1,
}));

import { flight, praise, useFocusSparks } from '../FocusSparks';

let fire: (at: { x: number; y: number }) => void;

function Harness(): React.ReactElement {
  const sparks = useFocusSparks(['Nice.', 'That is one.']);

  fire = sparks.fire;

  return <div data-testid="layer">{sparks.layer}</div>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('praise walks the words in turn, and the fan rises', () => {
  expect([0, 1, 2].map((n) => praise(n, ['a', 'b']))).toEqual(['a', 'b', 'a']);
  expect(praise(3, [])).toBe('');
  // Every piece goes up first, inside the 1.5 rad fan around straight up.
  for (let index = 0; index < 7; index++) expect(flight(index, () => 0.5).dy).toBeLessThan(0);
});

it('a finished step throws seven sparks and the next word, then clears', () => {
  vi.useFakeTimers();
  host.quiet = false;
  render(<Harness />);

  act(() => fire({ x: 100, y: 200 }));
  act(() => fire({ x: 100, y: 240 }));

  expect(screen.getByText('Nice.')).toBeTruthy();
  expect(screen.getByText('That is one.')).toBeTruthy();
  // 7 sparks + 1 word per burst.
  expect(screen.getByTestId('layer').firstElementChild?.children.length).toBe(16);

  act(() => { vi.advanceTimersByTime(1500); });
  expect(screen.queryByText('Nice.')).toBeNull();
});

it('Reduce Motion keeps the word and drops the sparks', () => {
  host.quiet = true;
  render(<Harness />);

  act(() => fire({ x: 100, y: 200 }));

  expect(screen.getByText('Nice.')).toBeTruthy();
  expect(screen.getByTestId('layer').firstElementChild?.children.length).toBe(1);
});
