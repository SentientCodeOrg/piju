/**
 * `StepList` — the head and the rows under a Focus task's title. Exercised
 * with props and callbacks only, the way `FocusView` actually drives it.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { StepList, type StepListProps } from '../../components/app/StepList';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(): StepListProps {
  return {
    steps: [
      { id: 1, title: 'Pull last year’s figures', writes: { complete: '/items/1/complete', reopen: '/items/1/reopen' } },
      { id: 2, title: 'Draft the summary', writes: { complete: '/items/2/complete', reopen: '/items/2/reopen' } },
    ],
    doneSteps: [],
    busySteps: [],
    icon,
    onStep: vi.fn(),
    label: 'Steps',
  };
}

function draw(over: Partial<StepListProps> = {}) {
  return render(<StepList {...defaultProps()} {...over} />);
}

describe('an empty list', () => {
  it('draws nothing at all, head included', () => {
    draw({ steps: [] });

    expect(screen.queryByTestId('focus-steps')).toBeNull();
    expect(screen.queryByTestId('focus-steps-head')).toBeNull();
  });
});

describe('the head', () => {
  it('prints the given label', () => {
    draw({ label: 'Steps' });

    expect(screen.getByTestId('focus-steps-head').textContent).toBe('Steps');
  });
});

describe('a row', () => {
  it('is drawn per step, in order, by testID', () => {
    draw();

    expect(screen.getByTestId('focus-step-1').textContent).toContain('Pull last year’s figures');
    expect(screen.getByTestId('focus-step-2').textContent).toContain('Draft the summary');
  });

  it('is announced by its own title, not left unnamed', () => {
    draw();

    expect(screen.getByTestId('focus-step-1').getAttribute('aria-label')).toBe('Pull last year’s figures');
    expect(screen.getByTestId('focus-step-2').getAttribute('aria-label')).toBe('Draft the summary');
  });

  it('presses with its own id and its ON-SCREEN done state — false when open', () => {
    const onStep = vi.fn();

    draw({ onStep });
    fireEvent.click(screen.getByTestId('focus-step-1'));

    expect(onStep).toHaveBeenCalledWith(1, false);
  });

  it('a done row presses back with true — the press is a REOPEN, not a repeat', () => {
    const onStep = vi.fn();

    draw({ doneSteps: [1], onStep });
    fireEvent.click(screen.getByTestId('focus-step-1'));

    expect(onStep).toHaveBeenCalledWith(1, true);
  });

  it('stays in the list once done — struck, not removed — and reports checked', () => {
    draw({ doneSteps: [1] });

    const row = screen.getByTestId('focus-step-1');

    expect(row).toBeTruthy();
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('focus-step-2').getAttribute('aria-checked')).toBe('false');
  });

  it('a busy row is disabled and does not press', () => {
    const onStep = vi.fn();

    draw({ busySteps: [1], onStep });

    const row = screen.getByTestId('focus-step-1');

    expect(row.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(row);

    expect(onStep).not.toHaveBeenCalled();
  });
});
