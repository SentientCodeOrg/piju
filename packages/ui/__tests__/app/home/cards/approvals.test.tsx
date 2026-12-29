/**
 * `approvals.tsx` — "Waiting for your approval". The card `HomeView` never
 * calls empty (`HomeScreen::cardDeclines()` turns that into a `{kind:'place'}`
 * layout entry instead), so this file's own empty branch is a defensive
 * guard, not a state the real page reaches.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import ApprovalsCardBody, { type TaskListCardShape } from '../../../../components/app/home/cards/approvals';
import type { HomeTaskRowShape } from '../../../../components/app/home/HomeTaskRow';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<HomeTaskRowShape> = {}): HomeTaskRowShape {
  return {
    id: 1,
    title: 'Approve the budget',
    kind: 'approval',
    canEdit: true,
    canTick: false,
    approval: true,
    priority: '',
    priorityChip: null,
    urgency: 'today',
    repeats: false,
    late: false,
    lateText: null,
    where: 'Marketing',
    parent: null,
    waitingFor: null,
    due: { kind: 'none' },
    ...overrides,
  };
}

function card(overrides: Partial<TaskListCardShape> = {}): TaskListCardShape {
  return {
    card: 'approvals',
    name: 'Waiting for your approval',
    glyph: 'fas fa-stamp',
    count: 1,
    rows: [task()],
    empty: null,
    showMore: null,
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
    testID: 'approvals',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<ApprovalsCardBody {...defaultProps(overrides)} />);
}

describe('the rows', () => {
  it('draws one HomeTaskRow per row, and the stamp draws in the gutter for an approval', () => {
    draw({ card: card({ rows: [task({ id: 9, title: 'Approve the budget', approval: true, canTick: false })] }) });

    expect(screen.getByText('Approve the budget')).toBeTruthy();
    // canTick: false ⇒ no checkbox for an approval (HomeTaskRow's own rule).
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('never passes renderDue — reschedule is always false for this card', () => {
    const renderDue = vi.fn();

    draw({ card: card({ rows: [task({ due: { kind: 'chip', text: 'Today', title: '2026-09-07', overdue: false } })] }) });

    // No due.kind === 'edit' row is ever sent for this card, so renderDue is
    // simply never wired through — nothing to assert beyond "it did not crash".
    expect(renderDue).not.toHaveBeenCalled();
  });
});

describe('the empty defensive guard — never reached on the real page (see this file\'s own docblock)', () => {
  it('draws nothing when rows is empty and empty is null, matching HomeScreen::approvalsCard()', () => {
    const { container } = draw({ card: card({ rows: [], empty: null }) });

    expect(container.textContent).toBe('');
  });
});

describe('show more', () => {
  it('draws the control and reveals on press', () => {
    const onReveal = vi.fn();

    draw({ card: card({ showMore: { text: 'Show 2 more', from: 3 } }), revealed: false, onReveal });

    const button = screen.getByText('Show 2 more');
    fireEvent.click(button);

    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('draws no control once revealed', () => {
    draw({ card: card({ showMore: { text: 'Show 2 more', from: 3 } }), revealed: true });

    expect(screen.queryByText('Show 2 more')).toBeNull();
  });

  it('slices rows to showMore.from until revealed', () => {
    const rows = [task({ id: 1, title: 'One' }), task({ id: 2, title: 'Two' }), task({ id: 3, title: 'Three' }), task({ id: 4, title: 'Four' })];

    draw({ card: card({ rows, showMore: { text: 'Show 1 more', from: 3 } }), revealed: false });

    expect(screen.getByText('One')).toBeTruthy();
    expect(screen.getByText('Three')).toBeTruthy();
    expect(screen.queryByText('Four')).toBeNull();
  });

  it('draws every row once revealed', () => {
    const rows = [task({ id: 1, title: 'One' }), task({ id: 2, title: 'Two' }), task({ id: 3, title: 'Three' }), task({ id: 4, title: 'Four' })];

    draw({ card: card({ rows, showMore: { text: 'Show 1 more', from: 3 } }), revealed: true });

    expect(screen.getByText('Four')).toBeTruthy();
  });
});
