import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { StaleReview, type StaleReviewProps } from '../../../components/app/home/StaleReview';

const labels = { title: 'Still relevant?', progress: ':n of :total', reschedule: 'Reschedule', tomorrow: 'Tomorrow', nextWeek: 'Next week',
  someday: 'Someday', done: 'Done', drop: 'Drop', skip: 'Skip', close: 'Close', empty: 'Nothing left to review.' };

function draw(over: Partial<StaleReviewProps> = {}) {
  const props: StaleReviewProps = { items: [{ id: 7, title: 'Call the bank', where: 'Home', meta: '20 days late' }, { id: 8, title: 'B', where: null, meta: 'm' }],
    index: 0, labels, onReschedule: vi.fn(), onDone: vi.fn(), onDrop: vi.fn(), onSkip: vi.fn(), onClose: vi.fn(), ...over };
  const view = render(<StaleReview {...props} />);
  return { props, ...view };
}

describe('StaleReview', () => {
  it('shows the task, the progress and a heading', () => {
    const { container } = draw({ index: 1 });
    expect(screen.getByRole('heading', { name: 'Still relevant?' })).toBeTruthy();
    expect(screen.getByText('2 of 2')).toBeTruthy();
    expect(container.querySelector('[data-stale-review]')).not.toBeNull();
  });

  it('fires each action with the current id', () => {
    const { props, container } = draw();
    const click = (name: string) => fireEvent.click(container.querySelector(`[data-stale-action="${name}"]`)!);
    click('tomorrow'); click('next_week'); click('someday'); click('done'); click('drop'); click('skip'); click('close');
    expect(props.onReschedule).toHaveBeenNthCalledWith(1, 7, 'tomorrow');
    expect(props.onReschedule).toHaveBeenNthCalledWith(2, 7, 'next_week');
    expect(props.onReschedule).toHaveBeenNthCalledWith(3, 7, 'someday');
    expect(props.onDone).toHaveBeenCalledWith(7);
    expect(props.onDrop).toHaveBeenCalledWith(7);
    expect(props.onSkip).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it('disables actions while busy', () => {
    const { props } = draw({ busy: true });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.onDone).not.toHaveBeenCalled();
  });

  it('shows only empty and Close past the end', () => {
    const { container } = draw({ index: 2 });
    expect(screen.getByText('Nothing left to review.')).toBeTruthy();
    expect(container.querySelectorAll('[data-stale-action]')).toHaveLength(1);
  });
});
