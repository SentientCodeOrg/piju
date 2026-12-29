/**
 * `blocked.tsx` — "Waiting on somebody else". Unlike `approvals.tsx`, this
 * card always keeps its place and draws a real empty sentence.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import BlockedCardBody, { type TaskListCardShape } from '../../../../components/app/home/cards/blocked';
import type { HomeTaskRowShape } from '../../../../components/app/home/HomeTaskRow';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<HomeTaskRowShape> = {}): HomeTaskRowShape {
  return {
    id: 1,
    title: 'Waiting on the venue',
    kind: 'task',
    canEdit: true,
    canTick: true,
    approval: false,
    priority: '',
    priorityChip: null,
    urgency: 'soon',
    repeats: false,
    late: false,
    lateText: null,
    where: 'Events',
    parent: null,
    waitingFor: { count: 2, text: 'Waiting on 2' },
    due: { kind: 'none' },
    ...overrides,
  };
}

function card(overrides: Partial<TaskListCardShape> = {}): TaskListCardShape {
  return {
    card: 'blocked',
    name: 'Waiting on somebody else',
    glyph: 'fas fa-lock',
    count: 1,
    rows: [task()],
    empty: 'Nothing blocked',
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
    testID: 'blocked',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<BlockedCardBody {...defaultProps(overrides)} />);
}

describe('the rows', () => {
  it('draws the waitingFor count already embedded on the row, never the blocker\'s name', () => {
    draw({ card: card({ rows: [task({ waitingFor: { count: 3, text: 'Waiting on 3' } })] }) });

    expect(screen.getByText('Waiting on 3')).toBeTruthy();
  });
});

describe('the empty state', () => {
  it('draws the real sentence when there are no rows', () => {
    draw({ card: card({ rows: [], empty: 'Nothing blocked' }) });

    expect(screen.getByText('Nothing blocked')).toBeTruthy();
  });

  it('draws no rows and no empty text together', () => {
    draw({ card: card({ rows: [task({ title: 'Only row' })], empty: 'Nothing blocked' }) });

    expect(screen.getByText('Only row')).toBeTruthy();
    expect(screen.queryByText('Nothing blocked')).toBeNull();
  });
});

describe('show more', () => {
  it('reveals rows past the fold on press', () => {
    const rows = [task({ id: 1, title: 'One' }), task({ id: 2, title: 'Two' }), task({ id: 3, title: 'Three' }), task({ id: 4, title: 'Four' })];
    const onReveal = vi.fn();

    draw({ card: card({ rows, showMore: { text: 'Show 1 more', from: 3 } }), revealed: false, onReveal });

    expect(screen.queryByText('Four')).toBeNull();
    fireEvent.click(screen.getByText('Show 1 more'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});
