import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SectionHead } from '../../../components/app/home/SectionHead';

describe('SectionHead', () => {
  it('draws the title as a level-2 heading, carrying the id', () => {
    render(<SectionHead title="Needs you" id="needs-you" />);

    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Needs you');
    expect(heading.id).toBe('needs-you');
  });

  it('draws the link as a real anchor when it has an href', () => {
    const { container } = render(<SectionHead title="Needs you" link={{ label: 'See all', href: '/mine' }} />);

    expect(container.querySelector('a[href="/mine"]')?.textContent).toBe('See all');
  });

  it('presses instead of linking when the host passes onPress', () => {
    const onPress = vi.fn();
    const { container } = render(<SectionHead title="Needs you" link={{ label: 'See all', href: '/mine', onPress }} />);

    expect(container.querySelector('a')).toBeNull();
    fireEvent.click(screen.getByText('See all'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws no link without one', () => {
    const { container } = render(<SectionHead title="Needs you" link={null} />);

    expect(container.querySelector('a')).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
    expect(screen.getByText('Needs you')).toBeTruthy();
  });
});

describe('SectionHead: wrap protection', () => {
  it('lets a long title shrink and wrap while the link keeps its width', () => {
    render(<SectionHead title="A very long section title" link={{ label: 'See all', href: '/mine' }} testID="head" />);

    expect(getComputedStyle(screen.getByRole('heading', { level: 2 })).flexShrink).toBe('1');
    expect(getComputedStyle(screen.getByTestId('head-link')).flexShrink).toBe('0');
  });
});
