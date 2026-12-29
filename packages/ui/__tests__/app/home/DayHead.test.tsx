import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { DayHead } from '../../../components/app/home/DayHead';

describe('DayHead', () => {
  it('joins the date and the done text with a middle dot', () => {
    render(<DayHead date="Thursday 15 October" doneText="4 done this week" headline="Clear for today" testID="head" />);

    expect(screen.getByTestId('head-date').textContent).toBe('Thursday 15 October · 4 done this week');
  });

  it('draws the date alone without a done text', () => {
    render(<DayHead date="Thursday 15 October" doneText={null} headline="Clear for today" testID="head" />);

    expect(screen.getByTestId('head-date').textContent).toBe('Thursday 15 October');
  });

  it('draws the headline as the one level-1 heading', () => {
    render(<DayHead date="Thursday" headline="3 late, 2 today" />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('3 late, 2 today');
  });

  it('draws the subline only when given', () => {
    const { unmount } = render(<DayHead date="Thursday" headline="Hi" subline={null} testID="head" />);
    expect(screen.queryByTestId('head-subline')).toBeNull();
    unmount();

    render(<DayHead date="Thursday" headline="Hi" subline="First up: Book the venue" testID="head" />);
    expect(screen.getByTestId('head-subline').textContent).toBe('First up: Book the venue');
  });

  it('lays out the host\'s buttons in the actions slot', () => {
    const { container } = render(<DayHead date="Thursday" headline="Hi" actions={<button type="button">Add task</button>} />);

    expect(container.querySelector('[data-home-actions] button')?.textContent).toBe('Add task');
  });

  it('draws no actions slot without buttons', () => {
    const { container, unmount } = render(<DayHead date="Thursday" headline="Hi" />);
    expect(container.querySelector('[data-home-actions]')).toBeNull();
    unmount();

    const drawn = render(<DayHead date="Thursday" headline="Hi" actions={<button type="button">Add task</button>} />);
    expect(drawn.container.querySelector('[data-home-actions]')).not.toBeNull();
  });
});

describe('DayHead: wrap protection', () => {
  it('keeps the headline block wide enough that the buttons wrap under it, and caps the buttons at the row', () => {
    render(<DayHead date="Thursday" headline="3 late" actions={<span>Add</span>} testID="head" />);

    const copy = getComputedStyle(screen.getByTestId('head-headline').parentElement as HTMLElement);
    expect(copy.flexBasis).toBe('320px');
    expect(copy.minWidth).toBe('240px');
    expect(getComputedStyle(screen.getByText('Add').parentElement as HTMLElement).maxWidth).toBe('100%');
  });
});
