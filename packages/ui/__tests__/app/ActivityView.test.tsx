/**
 * `ActivityView`, exercised the way the container actually drives it: props
 * and callbacks in, no transport. `ActivityRow` and `DayHeading` get their
 * own files; this one proves the assembly — which day headings appear, where
 * the divider lands, and which of the narrowed/empty/list/foot branches draws.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ActivityView, type ActivityBundle, type ActivityLabels, type ActivityViewProps } from '../../components/app/ActivityView';

const LABELS: ActivityLabels = {
  more: 'Show more',
  loadFailed: 'Could not load more of the record.',
  newAbove: 'New since you last looked',
};

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function bundle(overrides: Partial<ActivityBundle> = {}): ActivityBundle {
  return {
    key: 'b1',
    day: { key: '2026-09-05', label: 'Today' },
    newAbove: false,
    type: 'completed',
    glyph: 'fas fa-check',
    actor: { name: 'Marta', href: '/activity?actor=41' },
    text: 'completed it',
    subject: { kind: 'task', title: 'Ship the thing', href: '/t/412', gone: false, done: false },
    space: { name: 'Marketing', href: '/activity?space=3' },
    time: '14:05',
    at: '2026-09-05 14:05',
    more: null,
    ...overrides,
  };
}

function defaultProps(): ActivityViewProps {
  return {
    bundles: [bundle()],
    cursor: null,
    narrowed: null,
    empty: null,
    labels: LABELS,
    loading: false,
    icon,
    onVisit: vi.fn(),
    onOpen: vi.fn(),
    onMore: vi.fn(),
  };
}

function draw(over: Partial<ActivityViewProps> = {}) {
  return render(<ActivityView {...defaultProps()} {...over} />);
}

describe('day headings', () => {
  it('draws one heading per distinct day, in order, and none for a repeated day', () => {
    draw({
      bundles: [
        bundle({ key: 'b1', day: { key: '2026-09-05', label: 'Today' } }),
        bundle({ key: 'b2', day: { key: '2026-09-05', label: 'Today' } }),
        bundle({ key: 'b3', day: { key: '2026-09-04', label: 'Yesterday' } }),
      ],
    });

    const headings = screen.getAllByRole('heading');

    expect(headings).toHaveLength(2);
    expect(headings[0].textContent).toBe('Today');
    expect(headings[1].textContent).toBe('Yesterday');

    expect(screen.getByTestId('activity-day-2026-09-05')).toBeTruthy();
    expect(screen.getByTestId('activity-day-2026-09-04')).toBeTruthy();
  });
});

describe('the divider', () => {
  it('is drawn once, immediately above the bundle whose newAbove is true', () => {
    draw({
      bundles: [
        bundle({ key: 'b1', newAbove: false }),
        bundle({ key: 'b2', newAbove: true }),
        bundle({ key: 'b3', newAbove: false }),
      ],
    });

    expect(screen.getAllByTestId('activity-divider')).toHaveLength(1);

    const list = screen.getByTestId('activity-list');
    const order = Array.from(list.children).map((child) => child.getAttribute('data-testid'));

    const dividerIndex = order.indexOf('activity-divider');
    const rowB1Index = order.indexOf('activity-row-b1');
    const rowB2Index = order.indexOf('activity-row-b2');

    expect(dividerIndex).toBeGreaterThan(rowB1Index);
    expect(dividerIndex).toBe(rowB2Index - 1);
  });

  it('is drawn nowhere when no bundle carries newAbove', () => {
    draw({
      bundles: [bundle({ key: 'b1', newAbove: false }), bundle({ key: 'b2', newAbove: false })],
    });

    expect(screen.queryByTestId('activity-divider')).toBeNull();
  });
});

describe('the narrowed line', () => {
  it('is absent when narrowed is null', () => {
    draw({ narrowed: null });

    expect(screen.queryByTestId('activity-narrowed')).toBeNull();
  });

  it('draws the sentence and reaches onVisit with the "everyone" href', () => {
    const onVisit = vi.fn();

    draw({
      narrowed: { text: 'Showing only Marta.', everyone: { label: 'Show everyone', href: '/activity' } },
      onVisit,
    });

    expect(screen.getByText('Showing only Marta.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('activity-everyone'));
    expect(onVisit).toHaveBeenCalledWith('/activity');
  });
});

describe('the empty state', () => {
  it('draws instead of the list when there are no bundles, with no "all kinds" button when allKinds is null', () => {
    draw({ bundles: [], empty: { text: 'Nothing in the last 30 days.', allKinds: null } });

    expect(screen.getByTestId('activity-empty')).toBeTruthy();
    expect(screen.getByText('Nothing in the last 30 days.')).toBeTruthy();
    expect(screen.queryByTestId('activity-list')).toBeNull();
    expect(screen.queryByTestId('activity-all-kinds')).toBeNull();
  });

  it('draws the "all kinds" button when given, reaching onVisit with its href', () => {
    const onVisit = vi.fn();

    draw({
      bundles: [],
      empty: {
        text: 'Nothing done in the last 30 days.',
        allKinds: { label: 'Everything', href: '/activity?days=30' },
      },
      onVisit,
    });

    fireEvent.click(screen.getByTestId('activity-all-kinds'));
    expect(onVisit).toHaveBeenCalledWith('/activity?days=30');
  });

  it('draws the list rather than the empty state when bundles are present, even if empty is somehow also set', () => {
    draw({ bundles: [bundle()], empty: { text: 'Nothing here.', allKinds: null } });

    expect(screen.getByTestId('activity-list')).toBeTruthy();
    expect(screen.queryByTestId('activity-empty')).toBeNull();
  });
});

describe('the "show more" foot', () => {
  it('is absent when cursor is null', () => {
    draw({ cursor: null });

    expect(screen.queryByTestId('activity-more')).toBeNull();
  });

  it('calls onMore when pressed', () => {
    const onMore = vi.fn();

    draw({ cursor: 'abc123', onMore });

    fireEvent.click(screen.getByTestId('activity-more'));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it('does not call onMore while loading', () => {
    const onMore = vi.fn();

    draw({ cursor: 'abc123', loading: true, onMore });

    fireEvent.click(screen.getByTestId('activity-more'));
    expect(onMore).not.toHaveBeenCalled();
  });
});

describe('routing a row through the view', () => {
  it('reaches onOpen with the subject href and onVisit with the space href', () => {
    const onOpen = vi.fn();
    const onVisit = vi.fn();

    draw({ bundles: [bundle({ key: 'b1' })], onOpen, onVisit });

    fireEvent.click(screen.getByTestId('activity-subject-b1'));
    expect(onOpen).toHaveBeenCalledWith('/t/412');

    fireEvent.click(screen.getByTestId('activity-space-b1'));
    expect(onVisit).toHaveBeenCalledWith('/activity?space=3');
  });

  /**
   * A bundle about the board itself, not a task — nobody was given the keys,
   * a note was written, the board was renamed. `ActivityRow` does not branch
   * on `subject.kind` at all (only `href`/`gone`/`done` decide what it draws)
   * but nothing in this suite had ever rendered one through the assembled
   * view until now.
   */
  it('renders a board-row bundle (subject.kind is "board") and opens it through onOpen', () => {
    const onOpen = vi.fn();

    draw({
      bundles: [
        bundle({
          key: 'board-row',
          subject: { kind: 'board', title: 'Marketing', href: '/spaces/3-marketing', gone: false, done: false },
          space: null,
        }),
      ],
      onOpen,
    });

    expect(screen.getByTestId('activity-row-board-row')).toBeTruthy();
    expect(screen.getByText('Marketing')).toBeTruthy();

    fireEvent.click(screen.getByTestId('activity-subject-board-row'));
    expect(onOpen).toHaveBeenCalledWith('/spaces/3-marketing');
  });
});

describe('the root', () => {
  it('carries the activity-view testID', () => {
    draw();

    expect(screen.getByTestId('activity-view')).toBeTruthy();
  });

  it('places rows inside the list card in the given order', () => {
    draw({ bundles: [bundle({ key: 'b1' }), bundle({ key: 'b2', day: { key: '2026-09-05', label: 'Today' } })] });

    const list = within(screen.getByTestId('activity-list'));

    expect(list.getByTestId('activity-row-b1')).toBeTruthy();
    expect(list.getByTestId('activity-row-b2')).toBeTruthy();
  });
});
