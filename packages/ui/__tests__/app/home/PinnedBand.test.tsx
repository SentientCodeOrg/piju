/**
 * `PinnedBand` — the countdown replaces the date chip, only on dated rows;
 * Home's limit ends in "See all"; presses go up as ids. Driven through the
 * real `HomeTaskRow`, so the tick and the ⋯ are the lists' own.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { HomeTaskRowShape } from '../../../components/app/home/HomeTaskRow';
import { PinnedBand, type PinnedBandProps, type PinnedRow } from '../../../components/app/home/PinnedBand';

const shape = (id: number, over: Partial<HomeTaskRowShape> = {}): HomeTaskRowShape => ({
  id, title: `Task ${id}`, kind: 'task', canEdit: true, canTick: true, approval: false, priority: '',
  priorityChip: null, urgency: 'today', repeats: false, late: false, lateText: null, where: null,
  parent: null, waitingFor: null, due: { kind: 'edit', value: '2026-10-20', said: '20 Oct', overdue: false },
  ...over,
});
const row = (id: number, days: number | null, over: Partial<HomeTaskRowShape> = {}): PinnedRow => ({ task: shape(id, over), days });

function draw(rows: PinnedRow[], over: Partial<PinnedBandProps> = {}) {
  const props: PinnedBandProps = {
    heading: 'Pinned',
    rows,
    countdown: { left: (n) => `${n} days left`, today: 'Due today', late: (n) => `${n} days late` },
    menuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    icon: (glyph) => <span aria-hidden data-testid={`icon:${glyph}`} />,
    onOpenTask: vi.fn(), onOpenParent: vi.fn(), onRowMenu: vi.fn(), onComplete: vi.fn(),
    testID: 'band',
    ...over,
  };

  return { props, ...render(<PinnedBand {...props} />) };
}

describe('the countdown', () => {
  it('says days left, due today and days late in place of the date, and nothing on an undated row', () => {
    draw([row(1, 3), row(2, 0), row(3, -2, { due: { kind: 'none' }, lateText: '2 days late' }), row(4, null)]);

    expect(screen.getByText('3 days left')).toBeTruthy();
    expect(screen.getByText('Due today')).toBeTruthy();
    // The late row says it once, in the chip.
    expect(screen.getAllByText('2 days late')).toHaveLength(1);
    expect(screen.queryByText('20 Oct')).toBeNull();
    expect(screen.getAllByText(/days? (left|late)|Due today/)).toHaveLength(3);
  });
});

describe('the band', () => {
  it('draws nothing when no task is pinned', () => {
    const { container } = draw([]);

    expect(container.textContent).toBe('');
  });

  it('ends in the host\'s "See all" when it says there are more, which calls back', () => {
    const onPress = vi.fn();
    draw([1, 2, 3, 4, 5].map((id) => row(id, id)), { more: { label: 'See all', onPress } });

    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(5);
    fireEvent.click(screen.getByText('See all'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws every pin, and no "See all", without `more`', () => {
    draw([1, 2, 3, 4, 5, 6].map((id) => row(id, id)));

    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(6);
    expect(screen.queryByText('See all')).toBeNull();
  });

  it('sends the tick, the title and the ⋯ up as task ids', () => {
    const { props } = draw([row(7, 1)]);

    fireEvent.click(document.querySelector('[data-complete="7"]')!);
    fireEvent.click(screen.getByText('Task 7'));
    fireEvent.click(document.querySelector('[data-row-menu]')!);
    expect(props.onComplete).toHaveBeenCalledWith(7);
    expect(props.onOpenTask).toHaveBeenCalledWith(7);
    expect(props.onRowMenu).toHaveBeenCalledWith(7);
  });
});
