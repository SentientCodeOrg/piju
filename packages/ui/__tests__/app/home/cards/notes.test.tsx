/**
 * `notes.tsx` — "Recent notes". Two answers behind a tab pair, plus one
 * door out at the foot, outside both panels.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import NotesCardBody, { type NotesCardShape } from '../../../../components/app/home/cards/notes';
import type { HomeNoteRowShape } from '../../../../components/app/home/HomeNoteRow';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeNoteRowShape> = {}): HomeNoteRowShape {
  return {
    id: 1,
    title: 'Kickoff notes',
    pinned: false,
    href: '/notes/1/open',
    openHref: '/notes/1/open',
    offers: 'pin postit',
    where: 'Marketing',
    by: 'Alex',
    when: '1 day ago',
    ...overrides,
  };
}

function card(overrides: Partial<NotesCardShape> = {}): NotesCardShape {
  return {
    card: 'notes',
    name: 'Recent notes',
    glyph: 'fas fa-note-sticky',
    count: 1,
    tabs: { latest: 'Latest', pinned: 'Pinned', label: 'Recent notes' },
    latest: { rows: [row({ id: 1, title: 'Kickoff notes' })], empty: 'No notes', showMore: null },
    pinned: { rows: [row({ id: 2, title: 'Runbook', pinned: true })], empty: 'Nothing pinned', showMore: null },
    more: { href: '/mine?view=notes', label: 'Your notes' },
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
    testID: 'notes',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<NotesCardBody {...defaultProps(overrides)} />);
}

describe('the default tab', () => {
  it('opens on "Latest"', () => {
    draw();

    expect(screen.getByText('Kickoff notes')).toBeTruthy();
    expect(screen.queryByText('Runbook')).toBeNull();
  });
});

describe('switching tabs', () => {
  it('pressing "Pinned" swaps the visible list', () => {
    draw();

    fireEvent.click(screen.getByText('Pinned'));

    expect(screen.getByText('Runbook')).toBeTruthy();
    expect(screen.queryByText('Kickoff notes')).toBeNull();
  });
});

describe('the foot link', () => {
  it('is drawn outside both panels, unconditionally, with the mine?view=notes href', () => {
    const { container } = draw();

    expect(screen.getByText('Your notes')).toBeTruthy();
    expect(container.querySelector('a[href="/mine?view=notes"]')).toBeTruthy();

    fireEvent.click(screen.getByText('Pinned'));
    expect(screen.getByText('Your notes')).toBeTruthy();
  });
});

describe('onOpenNote', () => {
  it('fires with the note id on a plain click', () => {
    const onOpenNote = vi.fn();

    draw({ onOpenNote });

    fireEvent.click(screen.getByText('Kickoff notes'));
    expect(onOpenNote).toHaveBeenCalledWith(1);
  });
});

describe('each list\'s own empty state', () => {
  it('draws the latest empty sentence', () => {
    draw({ card: card({ latest: { rows: [], empty: 'No notes', showMore: null } }) });

    expect(screen.getByText('No notes')).toBeTruthy();
  });

  it('draws the pinned empty sentence on its own tab', () => {
    draw({ card: card({ pinned: { rows: [], empty: 'Nothing pinned', showMore: null } }) });

    fireEvent.click(screen.getByText('Pinned'));

    expect(screen.getByText('Nothing pinned')).toBeTruthy();
  });
});
