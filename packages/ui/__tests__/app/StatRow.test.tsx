/**
 * `StatRow` — a two-abreast row that stacks under its OWN measured width
 * (576px, Blade's own `.tasks-stats-row--pair` breakpoint), not the
 * window's — see the component's own docblock for why `useBreakpoint()` was
 * wrong here and `.measure()` stands in for the `onLayout` prop `@piju/ui`
 * does not forward yet.
 *
 * ⚠️ `offsetWidth` IS SET BY HAND, ON THE NODE — jsdom has no layout engine,
 * so the real `.measure()` path (`UIManager.measure` → `node.offsetWidth`)
 * always reads 0 unless a test says otherwise. Overriding it here is the
 * same technique jsdom-based layout tests always reach for; it is not a
 * mock of `StatRow`'s own logic, only of the browser it runs without.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { StatRow } from '../../components/app/StatRow';

async function settle(): Promise<void> {
  // `.measure()`'s own callback is deferred a real tick (`setTimeout(fn, 0)`
  // inside react-native-web's `UIManager`) — see `StatRow`'s own docblock.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

describe('StatRow', () => {
  it('draws both children', () => {
    render(
      <StatRow>
        {[<span key="a">Left</span>, <span key="b">Right</span>]}
      </StatRow>
    );

    expect(screen.getByText('Left')).toBeTruthy();
    expect(screen.getByText('Right')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(
      <StatRow testID="stat-row">
        {[<span key="a">Left</span>, <span key="b">Right</span>]}
      </StatRow>
    );

    expect(screen.getByTestId('stat-row')).toBeTruthy();
  });

  it('draws side by side before anything has been measured', () => {
    render(
      <StatRow testID="stat-row">
        {[<span key="a">Left</span>, <span key="b">Right</span>]}
      </StatRow>
    );

    expect(screen.getByTestId('stat-row').style.flexDirection).toBe('row');
  });

  it('stacks once its own measured width is under 576px, even on a wide window', async () => {
    render(
      <StatRow testID="stat-row">
        {[<span key="a">Left</span>, <span key="b">Right</span>]}
      </StatRow>
    );

    Object.defineProperty(screen.getByTestId('stat-row'), 'offsetWidth', {
      configurable: true,
      value: 400,
    });

    await settle();

    expect(screen.getByTestId('stat-row').style.flexDirection).toBe('column');
  });

  it('stays side by side at 576px of its own width or wider', async () => {
    render(
      <StatRow testID="stat-row">
        {[<span key="a">Left</span>, <span key="b">Right</span>]}
      </StatRow>
    );

    Object.defineProperty(screen.getByTestId('stat-row'), 'offsetWidth', {
      configurable: true,
      value: 800,
    });

    await settle();

    expect(screen.getByTestId('stat-row').style.flexDirection).toBe('row');
  });
});
