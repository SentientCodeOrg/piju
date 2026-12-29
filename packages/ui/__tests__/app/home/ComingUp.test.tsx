/**
 * `ComingUp` measures its own width through `onLayout`, which jsdom cannot
 * drive (no layout, no ResizeObserver), so every case here draws the layout it
 * starts in, before a first measurement: the horizontal scroller of cells. The
 * seven-equal-cells branch is not reachable from this file; the cells
 * themselves, their links and presses, and the Show/Hide are identical in both.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ComingUp, type ComingUpProps, type ComingUpShape } from '../../../components/app/home/ComingUp';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const DAYS = ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22'];

function shape(overrides: Partial<ComingUpShape> = {}): ComingUpShape {
  return {
    heading: 'Coming up',
    week: { label: 'This week', href: '/plan?view=week' },
    days: DAYS.map((day, index) => ({
      day, name: ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'][index], date: String(16 + index),
      first: index === 0 ? 'Book the venue' : null, firstId: index === 0 ? 5 : null, more: index === 0 ? '2 more' : null, href: `/plan?day=${day}`,
    })),
    pull: null,
    ...overrides,
  };
}

function soon(overrides: Partial<NonNullable<ComingUpProps['soon']>> = {}): NonNullable<ComingUpProps['soon']> {
  return {
    heading: 'Next 7 days', count: 4, open: false, onToggle: vi.fn(), showLabel: 'Show', hideLabel: 'Hide',
    children: <span>Soon row</span>, ...overrides,
  };
}

function draw(overrides: Partial<ComingUpProps> = {}) {
  return render(<ComingUp data={shape()} none="Nothing due" icon={icon} testID="up" {...overrides} />);
}

describe('the cells', () => {
  it('draws seven, naming the weekday, the date and the first task', () => {
    const { container } = draw();

    expect(container.querySelectorAll('[data-coming-day]')).toHaveLength(7);
    const first = screen.getByTestId('up-day-2026-10-16');
    expect(first.textContent).toContain('Fri');
    expect(first.textContent).toContain('16');
    expect(first.textContent).toContain('Book the venue');
    expect(first.textContent).toContain('2 more');
  });

  it('says "none" on an empty day, and only there', () => {
    draw();

    expect(screen.getByTestId('up-day-2026-10-17').textContent).toContain('Nothing due');
    expect(screen.getByTestId('up-day-2026-10-16').textContent).not.toContain('Nothing due');
    expect(screen.getAllByText('Nothing due')).toHaveLength(6);
  });

  it('presses with the day when the host passes onOpenDay, and draws no anchor', () => {
    const onOpenDay = vi.fn();
    const { container } = draw({ onOpenDay });

    fireEvent.click(screen.getByTestId('up-day-2026-10-18'));

    expect(onOpenDay).toHaveBeenCalledWith('2026-10-18');
    expect(container.querySelector('a[href^="/plan?day="]')).toBeNull();
  });

  it('opens an empty day too', () => {
    const onOpenDay = vi.fn();
    draw({ onOpenDay });

    fireEvent.click(screen.getByTestId('up-day-2026-10-17'));

    expect(onOpenDay).toHaveBeenCalledWith('2026-10-17');
  });

  it('is a real link to the day without onOpenDay', () => {
    draw();

    expect(screen.getByTestId('up-day-2026-10-19').getAttribute('href')).toBe('/plan?day=2026-10-19');
  });
});

describe('the Week link', () => {
  it('is a real link to the week without onWeek', () => {
    draw();

    expect(screen.getByTestId('up-head-link').getAttribute('href')).toBe('/plan?view=week');
    expect(screen.getByTestId('up-head-link').textContent).toBe('This week');
  });

  it('presses onWeek when the host passes it', () => {
    const onWeek = vi.fn();
    draw({ onWeek });

    fireEvent.click(screen.getByText('This week'));

    expect(onWeek).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('up-head-link').getAttribute('href')).toBeNull();
  });
});

describe('the Next-7-days toggle', () => {
  it('is absent without soon, null or undefined', () => {
    const { container, unmount } = draw({ soon: null });
    expect(container.querySelector('[data-soon-toggle]')).toBeNull();
    unmount();

    const absent = draw();
    expect(absent.container.querySelector('[data-soon-toggle]')).toBeNull();
    absent.unmount();

    const drawn = draw({ soon: soon() });
    expect(drawn.container.querySelector('[data-soon-toggle]')).not.toBeNull();
  });

  it('draws its rows only while open, with the label and aria-expanded to match', () => {
    const shut = draw({ soon: soon({ open: false }) });
    expect(screen.queryByText('Soon row')).toBeNull();
    const shutToggle = shut.container.querySelector('[data-soon-toggle]') as HTMLElement;
    expect(shutToggle.textContent).toContain('Show');
    expect(shutToggle.getAttribute('aria-expanded')).toBe('false');
    shut.unmount();

    const open = draw({ soon: soon({ open: true }) });
    expect(screen.getByText('Soon row')).toBeTruthy();
    const openToggle = open.container.querySelector('[data-soon-toggle]') as HTMLElement;
    expect(openToggle.textContent).toContain('Hide');
    expect(openToggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the heading and the count, and fires onToggle', () => {
    const onToggle = vi.fn();
    draw({ soon: soon({ onToggle }) });

    expect(screen.getByText('Next 7 days')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    fireEvent.click(screen.getByTestId('up-toggle'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('leaves the count out when it is null', () => {
    draw({ soon: soon({ count: null }) });

    expect(screen.getByText('Next 7 days')).toBeTruthy();
    expect(screen.queryByText('4')).toBeNull();
  });
});

describe('the Next-7-days toggle: wrap protection', () => {
  it('lets a long heading shrink instead of pushing Show off the row', () => {
    draw({ soon: soon() });

    const heading = screen.getByTestId('up-toggle').firstElementChild as HTMLElement;
    expect(getComputedStyle(heading).flexShrink).toBe('1');
  });
});
