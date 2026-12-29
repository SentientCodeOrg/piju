/**
 * `DeferChoices` — the "Not now" panel: a hint and a short list of dates.
 * Exercised with props and callbacks only.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DeferChoices, type DeferChoicesProps } from '../../components/app/DeferChoices';

function defaultProps(): DeferChoicesProps {
  return {
    open: true,
    hint: 'Push it to:',
    choices: [
      { key: 'today', label: 'Later today', date: '2026-09-06' },
      { key: 'tomorrow', label: 'Tomorrow', date: '2026-09-07' },
      { key: 'next_week', label: 'Next week', date: '2026-09-13' },
    ],
    onChoose: vi.fn(),
  };
}

function draw(over: Partial<DeferChoicesProps> = {}) {
  return render(<DeferChoices {...defaultProps()} {...over} />);
}

describe('closed', () => {
  it('renders nothing at all — not a hidden node', () => {
    draw({ open: false });

    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
    expect(screen.queryByTestId('focus-defer-hint')).toBeNull();
    expect(screen.queryByTestId('focus-defer-today')).toBeNull();
  });
});

describe('open', () => {
  it('draws the hint and one row per choice, in order', () => {
    draw();

    expect(screen.getByTestId('focus-defer-panel')).toBeTruthy();
    expect(screen.getByTestId('focus-defer-hint').textContent).toBe('Push it to:');
    expect(screen.getByTestId('focus-defer-today').textContent).toBe('Later today');
    expect(screen.getByTestId('focus-defer-tomorrow').textContent).toBe('Tomorrow');
    expect(screen.getByTestId('focus-defer-next_week').textContent).toBe('Next week');
  });

  it('a row hands back a DATE, not its key or label', () => {
    const onChoose = vi.fn();

    draw({ onChoose });
    fireEvent.click(screen.getByTestId('focus-defer-tomorrow'));

    expect(onChoose).toHaveBeenCalledWith('2026-09-07');
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it('draws exactly as many rows as it is given, enforcing no count of its own', () => {
    draw({ choices: [{ key: 'today', label: 'Later today', date: '2026-09-06' }] });

    expect(screen.getByTestId('focus-defer-today')).toBeTruthy();
    expect(screen.queryByTestId('focus-defer-tomorrow')).toBeNull();
  });
});
