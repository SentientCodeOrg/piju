/**
 * `WorkList` — "Needs you now" and "Due soon", one component for both.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkList, type WorkListProps } from '../../../components/app/home/WorkList';
import type { HomeTaskRowShape } from '../../../components/app/home/HomeTaskRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<HomeTaskRowShape> = {}): HomeTaskRowShape {
  return {
    id: 1,
    title: 'Task',
    kind: 'task',
    canEdit: true,
    canTick: true,
    approval: false,
    priority: '',
    priorityChip: null,
    urgency: 'today',
    repeats: false,
    late: false,
    lateText: null,
    where: null,
    parent: null,
    waitingFor: null,
    due: { kind: 'none' },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<WorkListProps> = {}): WorkListProps {
  return {
    heading: 'Needs you now',
    headingId: 'needs-you',
    tone: 'late',
    glyph: 'fas fa-fire',
    rows: [],
    empty: 'Nothing due',
    menuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    icon,
    onOpenTask: vi.fn(),
    onOpenParent: vi.fn(),
    onRowMenu: vi.fn(),
    onComplete: vi.fn(),
    testID: 'list',
    ...overrides,
  };
}

function draw(overrides: Partial<WorkListProps> = {}) {
  return render(<WorkList {...defaultProps(overrides)} />);
}

describe('the "see all" link', () => {
  it('is drawn only when more is set, and is a real href', () => {
    const { container } = draw({ more: { href: '/mine?view=list', label: 'See all' } });

    expect((container.querySelector('a[href="/mine?view=list"]') as HTMLAnchorElement).textContent).toContain('See all');
  });
});

describe('the heading action group on a phone', () => {
  it('wraps and may shrink, so the "see all" link is not pushed past the card edge', () => {
    const { container } = draw({ more: { href: '/mine?view=list', label: 'See all' } });
    const group = (container.querySelector('a[href="/mine?view=list"]') as HTMLElement).parentElement as HTMLElement;

    expect(group.style.flexWrap).toBe('wrap');
    expect(group.style.minWidth).toBe('0px');
  });
});

describe('rows vs. the empty state', () => {
  it('draws the rows when there are any, never the empty sentence', () => {
    draw({ rows: [task({ id: 7, title: 'Ship the report' })], empty: 'Nothing due' });

    expect(screen.getByText('Ship the report')).toBeTruthy();
    expect(screen.queryByText('Nothing due')).toBeNull();
  });

  it('draws the glyph-and-sentence empty state for "needs you now" (emptyGlyph set)', () => {
    draw({ rows: [], empty: 'Nothing due', emptyGlyph: 'fas fa-circle-check' });

    expect(screen.getByText('Nothing due')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
  });

  it('draws a plain sentence for "due soon" (no emptyGlyph)', () => {
    draw({ rows: [], empty: 'Nothing in the next week', emptyGlyph: undefined });

    expect(screen.getByText('Nothing in the next week')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
  });
});

describe('the count badge — "due soon" only', () => {
  it('is drawn when count is a number', () => {
    draw({ count: 4 });

    expect(screen.getByText('4')).toBeTruthy();
  });

  it('is absent when count is null or undefined', () => {
    const { unmount } = draw({ count: null });

    expect(screen.queryByText('4')).toBeNull();
    unmount();

    draw({ count: undefined });
    expect(screen.queryByText('4')).toBeNull();
  });
});

describe('groups — Today / Overdue subheadings', () => {
  const groups = { today: 'Today', overdue: 'Overdue' };
  const rows = [
    task({ id: 1, urgency: 'today' }), task({ id: 2, urgency: 'today' }),
    task({ id: 3, urgency: 'overdue' }), task({ id: 4, urgency: 'overdue' }),
  ];

  it('draws one subheading where the urgency changes when both groups are present', () => {
    draw({ rows, groups });

    expect(screen.getAllByText('Today')).toHaveLength(1);
    expect(screen.getAllByText('Overdue')).toHaveLength(1);
    expect(screen.getByTestId('list-group-today')).toBeTruthy();
    expect(screen.getByTestId('list-group-overdue')).toBeTruthy();
    for (const id of ['list-group-today', 'list-group-overdue']) {
      expect(screen.getByTestId(id).getAttribute('role')).toBe('heading');
      expect(screen.getByTestId(id).getAttribute('aria-level')).toBe('3');
    }
  });

  it('draws none for a single group, nor without groups', () => {
    const { unmount } = draw({ rows: rows.slice(2), groups });
    expect(screen.queryByTestId('list-group-overdue')).toBeNull();
    unmount();

    draw({ rows });
    expect(screen.queryByTestId('list-group-today')).toBeNull();
  });
});

describe('bare — the rows alone, for the day sheet', () => {
  const groups = { today: 'Today', overdue: 'Overdue' };

  it('draws no card heading band but the rows still carry data-home-list', () => {
    const { container } = draw({ bare: true, rows: [task({ id: 7, title: 'Ship the report' })], more: { href: '/mine', label: 'See all' } });

    expect(screen.getByText('Ship the report')).toBeTruthy();
    expect(container.querySelector('[data-home-list="late"]')).not.toBeNull();
    expect(screen.queryByText('Needs you now')).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
  });

  it('is the card with its heading without bare', () => {
    draw({ rows: [task({ id: 7, title: 'Ship the report' })] });

    expect(screen.getByText('Needs you now')).toBeTruthy();
  });

  it('draws the empty sentence on its own', () => {
    draw({ bare: true, rows: [], empty: 'Nothing due' });

    expect(screen.getByText('Nothing due')).toBeTruthy();
    expect(screen.queryByText('Needs you now')).toBeNull();
  });

  it('heads even a single group when groups are given', () => {
    draw({ bare: true, groups, rows: [task({ id: 1, urgency: 'overdue' }), task({ id: 2, urgency: 'overdue' })] });

    expect(screen.getByTestId('list-group-overdue').textContent).toBe('Overdue');
    expect(screen.queryByTestId('list-group-today')).toBeNull();
  });

  it('still draws no group heading for a single group when not bare', () => {
    draw({ groups, rows: [task({ id: 1, urgency: 'overdue' })] });

    expect(screen.queryByTestId('list-group-overdue')).toBeNull();
    expect(screen.getByText('Needs you now')).toBeTruthy();
  });
});
