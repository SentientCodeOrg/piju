import { act, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, useReducedMotion } from '../reducedMotion';

function Probe(): React.ReactElement {
  return <span data-testid="p">{String(useReducedMotion())}</span>;
}

afterEach(() => {
  document.body.classList.remove('tasks-reduce-motion');
  vi.unstubAllGlobals();
});

describe('reduced motion', () => {
  it('answers no by default, yes for the account switch, yes for the OS', () => {
    expect(prefersReducedMotion()).toBe(false);

    document.body.classList.add('tasks-reduce-motion');
    expect(prefersReducedMotion()).toBe(true);
    document.body.classList.remove('tasks-reduce-motion');

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} }));
    expect(prefersReducedMotion()).toBe(true);
  });

  it('re-renders when the account switch flips without a reload', async () => {
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('p').textContent).toBe('false');

    await act(async () => {
      document.body.classList.add('tasks-reduce-motion');
      await Promise.resolve();
    });
    expect(getByTestId('p').textContent).toBe('true');
  });
});
