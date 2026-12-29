/**
 * The `/system` pager: drawn only when there is something to page through,
 * and firing the right callback for the right link.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Pager, type PagerProps } from '../../components/system/Pager';

function defaultProps(): PagerProps {
  return {
    showing: 'Showing 1–50 of 340',
    hasPrevious: false,
    hasNext: true,
    previousLabel: 'Previous',
    nextLabel: 'Next',
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  };
}

describe('when there is nothing to page through', () => {
  it('renders nothing', () => {
    const { container } = render(<Pager {...defaultProps()} hasPrevious={false} hasNext={false} />);

    expect(container.firstChild).toBeNull();
  });
});

describe('when there is a next page only', () => {
  it('shows the sentence and Next, but not Previous', () => {
    render(<Pager {...defaultProps()} />);

    expect(screen.getByText('Showing 1–50 of 340')).toBeTruthy();
    expect(screen.getByText('Next')).toBeTruthy();
    expect(screen.queryByText('Previous')).toBeNull();
  });

  it('calls onNext when Next is pressed', () => {
    const onNext = vi.fn();

    render(<Pager {...defaultProps()} onNext={onNext} />);
    fireEvent.click(screen.getByText('Next'));

    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

describe('when there is a previous page only', () => {
  it('shows Previous, but not Next', () => {
    render(<Pager {...defaultProps()} hasPrevious hasNext={false} />);

    expect(screen.getByText('Previous')).toBeTruthy();
    expect(screen.queryByText('Next')).toBeNull();
  });

  it('calls onPrevious when Previous is pressed', () => {
    const onPrevious = vi.fn();

    render(<Pager {...defaultProps()} hasPrevious hasNext={false} onPrevious={onPrevious} />);
    fireEvent.click(screen.getByText('Previous'));

    expect(onPrevious).toHaveBeenCalledTimes(1);
  });
});

it('draws both links, each with role link, when both directions are open', () => {
  render(<Pager {...defaultProps()} hasPrevious hasNext />);

  expect(screen.getByRole('link', { name: 'Previous' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Next' })).toBeTruthy();
});
