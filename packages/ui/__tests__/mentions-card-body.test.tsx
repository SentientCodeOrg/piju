/**
 * `MentionsCardBody` — "You were mentioned". The only one of the Home event
 * lists whose rows can carry a snippet. Props are `MentionsCardBodyProps` —
 * see `FilesCardBody.tsx`'s own docblock on the same narrowing.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MentionsCardBody, type MentionsCardBodyProps, type EventListCardShape } from '../components/app/home/cards/MentionsCardBody';
import type { HomeEventRowShape } from '../components/app/home/HomeEventRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeEventRowShape> = {}): HomeEventRowShape {
  return {
    taskId: 21,
    title: 'You were mentioned',
    done: false,
    kind: 'task',
    canEdit: true,
    priority: '',
    href: '/items/21/open',
    where: 'Marketing',
    when: '3 hours ago',
    snippet: 'left a comment about the deadline',
    ...overrides,
  };
}

function card(overrides: Partial<EventListCardShape> = {}): EventListCardShape {
  return {
    rows: [row()],
    empty: 'No mentions',
    showMore: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MentionsCardBodyProps> = {}): MentionsCardBodyProps {
  return {
    card: card(),
    revealed: false,
    onReveal: vi.fn(),
    icon,
    rowMenuLabel: 'Row menu',
    onOpenEvent: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'mentions',
    ...overrides,
  };
}

function draw(overrides: Partial<MentionsCardBodyProps> = {}) {
  return render(<MentionsCardBody {...defaultProps(overrides)} />);
}

describe('the rows', () => {
  it('draws the snippet, unlike assigned/added rows', () => {
    draw();

    expect(screen.getByText('left a comment about the deadline')).toBeTruthy();
  });

  it('onOpenEvent fires with the task id on a plain click', () => {
    const onOpenEvent = vi.fn();

    draw({ onOpenEvent });

    fireEvent.click(screen.getByText('You were mentioned'));
    expect(onOpenEvent).toHaveBeenCalledWith(21, '21');
  });
});

describe('the empty state', () => {
  it('draws the sentence with no rows', () => {
    draw({ card: card({ rows: [], empty: 'No mentions' }) });

    expect(screen.getByText('No mentions')).toBeTruthy();
  });
});

describe('show more', () => {
  it('reveals on press', () => {
    const rows = [row({ taskId: 1, title: 'One' }), row({ taskId: 2, title: 'Two' }), row({ taskId: 3, title: 'Three' }), row({ taskId: 4, title: 'Four' })];
    const onReveal = vi.fn();

    draw({ card: card({ rows, showMore: { text: 'Show 1 more', from: 3 } }), revealed: false, onReveal });

    expect(screen.queryByText('Four')).toBeNull();
    fireEvent.click(screen.getByText('Show 1 more'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

/** See `files-card-body.test.tsx`'s own block of this name — the same fact, on the mentions rows. */
describe('two workspaces, one numeric task id', () => {
  const gala = () => row({ taskId: 6, rowKey: '7:6', title: 'Gala’s own task 6' });
  const studio = () => row({ taskId: 6, rowKey: '8:6', title: 'Studio’s own task 6' });

  it('gives each row its own testID rather than one shared identifier', () => {
    draw({ card: card({ rows: [gala(), studio()] }) });

    expect(screen.getByTestId('mentions-row-7:6')).toBeTruthy();
    expect(screen.getByTestId('mentions-row-8:6')).toBeTruthy();
  });

  it('tells the container WHICH row was pressed, not merely its task id', () => {
    const onOpenEvent = vi.fn();

    draw({ card: card({ rows: [gala(), studio()] }), onOpenEvent });

    fireEvent.click(screen.getByText('Studio’s own task 6'));
    expect(onOpenEvent).toHaveBeenCalledWith(6, '8:6');
  });

  it('keeps a row on its own node when a newer row arrives at the top', () => {
    const rows = [gala(), studio()];
    const { rerender } = draw({ card: card({ rows }) });
    const before = screen.getByText('Gala’s own task 6').closest('[data-event-row]');

    rerender(<MentionsCardBody {...defaultProps({ card: card({ rows: [row({ taskId: 9, rowKey: '7:9', title: 'Fresh mention' }), ...rows] }) })} />);

    expect(screen.getByText('Gala’s own task 6').closest('[data-event-row]')).toBe(before);
  });
});

describe('the workspace a row belongs to', () => {
  it('draws it as its own meta part where the client supplies one', () => {
    draw({ card: card({ rows: [row({ workspace: 'Gala' })] }) });

    expect(screen.getByText('Gala')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('hands the client\'s workspace mark to its rows, glyph and name in place of the diamond', () => {
    draw({ card: card({ rows: [row({ workspace: 'Gala' })] }), workspaceMark: { glyph: <span data-testid="ws-glyph" />, label: 'Workspace' } });

    expect(screen.getByTestId('ws-glyph')).toBeTruthy();
    expect(screen.getByLabelText('Workspace: Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('draws none where there is none — the web sends no workspace at all', () => {
    draw({ card: card({ rows: [row()] }) });

    expect(screen.queryByText(/◇/)).toBeNull();
  });
});
