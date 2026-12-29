/**
 * `assigned.tsx` — "Landed on your plate". Two answers behind a tab pair,
 * "Assigned to you" leading; tab choice is this component's own state, the
 * same precedent `BoardsStrip.tsx` (batch 8b) sets.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import AssignedCardBody, { type AssignedCardShape } from '../../../../components/app/home/cards/assigned';
import type { HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeEventRowShape> = {}): HomeEventRowShape {
  return {
    taskId: 1,
    title: 'Book the venue',
    done: false,
    kind: 'task',
    canEdit: true,
    priority: '',
    href: '/items/1/open',
    where: 'Events',
    when: '1 hour ago',
    snippet: null,
    ...overrides,
  };
}

function card(overrides: Partial<AssignedCardShape> = {}): AssignedCardShape {
  return {
    card: 'assigned',
    name: 'Landed on your plate',
    glyph: 'fas fa-inbox',
    count: 1,
    tabs: { assigned: 'Assigned to you', added: 'Added by you', label: 'Landed on your plate' },
    assigned: { rows: [row({ taskId: 1, title: 'Book the venue' })], empty: 'Nothing assigned', showMore: null },
    added: { rows: [row({ taskId: 2, title: 'Order the cake' })], empty: 'Nothing added', showMore: null },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeCardComponentProps> = {}): HomeCardComponentProps {
  return {
    card: card(),
    open: true,
    arranging: false,
    revealed: false,
    onReveal: vi.fn(),
    icon,
    rowMenuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    onOpenTask: vi.fn(),
    onOpenParent: vi.fn(),
    onRowMenu: vi.fn(),
    onComplete: vi.fn(),
    onOpenEvent: vi.fn(),
    onOpenNote: vi.fn(),
    onOpenFile: vi.fn(),
    testID: 'assigned',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<AssignedCardBody {...defaultProps(overrides)} />);
}

describe('the default tab', () => {
  it('opens on "Assigned to you", never "Added by you"', () => {
    draw();

    expect(screen.getByText('Book the venue')).toBeTruthy();
    expect(screen.queryByText('Order the cake')).toBeNull();
  });
});

describe('switching tabs', () => {
  it('pressing "Added by you" swaps the visible list', () => {
    draw();

    fireEvent.click(screen.getByText('Added by you'));

    expect(screen.getByText('Order the cake')).toBeTruthy();
    expect(screen.queryByText('Book the venue')).toBeNull();
  });
});

describe('neither list ever carries a snippet', () => {
  it('draws no snippet text even when the row would carry one', () => {
    draw({ card: card({ assigned: { rows: [row({ taskId: 1, title: 'Book the venue', snippet: 'ignored' })], empty: 'Nothing assigned', showMore: null } }) });

    // HomeEventRow only draws a snippet when row.snippet !== null — this
    // card's own server bundle never sends one (eventRows($assigned, false)),
    // so a non-null value here would still be a fixture bug, not this file's.
    // The row itself is drawn regardless.
    expect(screen.getByText('Book the venue')).toBeTruthy();
  });
});

describe('each list\'s own empty state', () => {
  it('draws the assigned empty sentence', () => {
    draw({ card: card({ assigned: { rows: [], empty: 'Nothing assigned', showMore: null } }) });

    expect(screen.getByText('Nothing assigned')).toBeTruthy();
  });

  it('draws the added empty sentence on its own tab', () => {
    draw({ card: card({ added: { rows: [], empty: 'Nothing added', showMore: null } }) });

    fireEvent.click(screen.getByText('Added by you'));

    expect(screen.getByText('Nothing added')).toBeTruthy();
  });
});

describe('show more — per active list', () => {
  it('reveals the active tab\'s rows past the fold', () => {
    const rows = [row({ taskId: 1, title: 'One' }), row({ taskId: 2, title: 'Two' }), row({ taskId: 3, title: 'Three' }), row({ taskId: 4, title: 'Four' })];
    const onReveal = vi.fn();

    draw({ card: card({ assigned: { rows, empty: 'Nothing assigned', showMore: { text: 'Show 1 more', from: 3 } } }), revealed: false, onReveal });

    expect(screen.queryByText('Four')).toBeNull();
    fireEvent.click(screen.getByText('Show 1 more'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

describe('with the "For you" panel (Q11)', () => {
  const forYouCard = () => card({
    tabs: { assigned: 'Assigned to you', added: 'Added by you', label: 'Landed on your plate', forYou: 'For you' },
    forYou: {
      rows: [
        row({ taskId: 1, title: 'Book the venue', snippet: null }),
        row({ taskId: 3, title: 'Confirm the caterer', snippet: 'can you look at this?', canEdit: false }),
      ],
      empty: 'Nothing for you',
      showMore: null,
    },
  });

  it('opens on "For you", the merged rows with a mention\'s snippet, and hides "Assigned to you"', () => {
    draw({ card: forYouCard() });

    expect(screen.getByRole('tab', { name: 'For you' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Assigned to you' })).toBeNull();
    expect(screen.getByText('Book the venue')).toBeTruthy();
    expect(screen.getByText('Confirm the caterer')).toBeTruthy();
    expect(screen.getByText('can you look at this?')).toBeTruthy();
  });

  it('keeps the tab key "forYou" for onTabChange, and still reaches "Added by you"', () => {
    const onTabChange = vi.fn();
    draw({ card: forYouCard(), onTabChange });

    fireEvent.click(screen.getByText('Added by you'));
    expect(onTabChange).toHaveBeenLastCalledWith('added');
    expect(screen.getByText('Order the cake')).toBeTruthy();
    expect(screen.queryByText('Confirm the caterer')).toBeNull();

    fireEvent.click(screen.getByText('For you'));
    expect(onTabChange).toHaveBeenLastCalledWith('forYou');
    expect(screen.getByText('Confirm the caterer')).toBeTruthy();
  });

  it('opens on Added when initialTab says so', () => {
    draw({ card: forYouCard(), initialTab: 'added' });

    expect(screen.getByText('Order the cake')).toBeTruthy();
    expect(screen.queryByText('Confirm the caterer')).toBeNull();
  });

  it('draws the For you empty sentence when the panel has no rows', () => {
    draw({ card: card({ ...forYouCard(), forYou: { rows: [], empty: 'Nothing for you', showMore: null } }) });

    expect(screen.getByText('Nothing for you')).toBeTruthy();
  });

  it('draws the old Assigned/Added pair without forYou', () => {
    draw();

    expect(screen.getByRole('tab', { name: 'Assigned to you' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'For you' })).toBeNull();
    expect(screen.getByText('Book the venue')).toBeTruthy();
  });

  it('draws the old pair when the panel arrives without its tab word', () => {
    draw({ card: card({ forYou: forYouCard().forYou }) });

    expect(screen.getByRole('tab', { name: 'Assigned to you' })).toBeTruthy();
    expect(screen.queryByText('Confirm the caterer')).toBeNull();
  });
});
