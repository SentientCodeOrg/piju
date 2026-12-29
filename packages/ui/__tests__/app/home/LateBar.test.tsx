import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LateBar, type LateBarProps } from '../../../components/app/home/LateBar';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function draw(overrides: Partial<LateBarProps> = {}) {
  return render(
    <LateBar
      title="3 late"
      oldest="Oldest: 2 Oct"
      open={false}
      onToggle={vi.fn()}
      showLabel="Show"
      hideLabel="Hide"
      icon={icon}
      testID="late"
      {...overrides}
    >
      <span>Late row</span>
    </LateBar>
  );
}

describe('LateBar', () => {
  it('draws the title and the oldest date', () => {
    draw();

    expect(screen.getByText('3 late')).toBeTruthy();
    expect(screen.getByText('Oldest: 2 Oct')).toBeTruthy();
  });

  it('draws the rows only while open', () => {
    const { unmount } = draw({ open: false });
    expect(screen.queryByText('Late row')).toBeNull();
    unmount();

    draw({ open: true });
    expect(screen.getByText('Late row')).toBeTruthy();
  });

  it('names the toggle Show while shut and Hide while open, with aria-expanded to match', () => {
    const { container, unmount } = draw({ open: false });
    const shut = container.querySelector('[data-late-toggle]') as HTMLElement;
    expect(shut.textContent).toContain('Show');
    expect(shut.getAttribute('aria-expanded')).toBe('false');
    unmount();

    const drawn = draw({ open: true });
    const open = drawn.container.querySelector('[data-late-toggle]') as HTMLElement;
    expect(open.textContent).toContain('Hide');
    expect(open.getAttribute('aria-expanded')).toBe('true');
  });

  it('fires onToggle when the toggle is pressed', () => {
    const onToggle = vi.fn();
    draw({ onToggle });

    fireEvent.click(screen.getByTestId('late-toggle'));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('draws Review and Reschedule only when given, and fires each callback', () => {
    const { container, unmount } = draw();
    expect(container.querySelector('[data-home-review]')).toBeNull();
    expect(container.querySelector('[data-shift-open]')).toBeNull();
    unmount();

    const onReview = vi.fn();
    const onShift = vi.fn();
    const drawn = draw({ review: { label: 'Review', onPress: onReview }, shift: { label: 'Reschedule all', onPress: onShift, count: 3 } });

    fireEvent.click(screen.getByText('Review'));
    fireEvent.click(screen.getByText('Reschedule all'));

    expect(onReview).toHaveBeenCalledTimes(1);
    expect(onShift).toHaveBeenCalledTimes(1);
    expect(drawn.container.querySelector('[data-home-review]')).not.toBeNull();
  });

  it('marks the shift button so the shift dialog finds it, carrying the overdue count', () => {
    const { container } = draw({ shift: { label: 'Reschedule all', onPress: vi.fn(), count: 3 } });
    const shift = container.querySelector('[data-shift-open]') as HTMLElement;

    expect(shift.textContent).toBe('Reschedule all');
    expect(shift.getAttribute('data-overdue')).toBe('3');
  });
});

describe('LateBar: wrap protection', () => {
  it('keeps the title block from shrinking into a sliver beside the buttons', () => {
    draw();

    const copy = getComputedStyle(screen.getByText('3 late').parentElement as HTMLElement);
    expect(copy.flexBasis).toBe('160px');
    expect(copy.minWidth).toBe('160px');
  });
});
