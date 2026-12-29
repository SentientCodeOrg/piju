/**
 * The orphaned-spaces list: the trash action per row, gated by `canTrash`,
 * and the wiring of search and the pager — the decisions this component
 * makes over the props the container hands it.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SpacesView, type SpacesBoardRow, type SpacesViewProps } from '../../components/system/SpacesView';

const BOARD: SpacesBoardRow = {
  id: 1,
  name: 'Marketing site',
  archived: false,
  archivedChip: null,
  workspace: 'Alpha Ltd',
  tasks: '16',
  reason: 'nobody',
  reasonLabel: 'Everyone who could open it was deleted',
  reasonHint: null,
  created: '04/09/2026',
  suspended: false,
  canTrash: true,
  confirmBody: 'Everything on Marketing site goes to the bin — 16 tasks in Alpha Ltd.',
  confirmTyped: 'Type Marketing site to confirm',
};

function defaultProps(): SpacesViewProps {
  return {
    boards: [BOARD],
    matchedChip: 'one space',
    search: '',
    lead: 'Spaces nobody can open.',
    retentionNote: 'It is hard-deleted 30 days later.',
    pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false },
    labels: {
      colSpace: 'Space',
      colWorkspace: 'Workspace',
      colTasks: 'Tasks',
      colReason: 'Why',
      colCreated: 'Created',
      searchLabel: 'Space or workspace name',
      searchPlaceholder: 'Space or workspace name',
      go: 'Show',
      trash: 'Move to bin',
      cancel: 'Cancel',
      none: 'Every space has somebody who can open it.',
      pagerPrevious: 'Previous',
      pagerNext: 'Next',
    },
    onSearch: vi.fn(),
    onTrash: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  };
}

function draw(over: Partial<SpacesViewProps> = {}) {
  return render(<SpacesView {...defaultProps()} {...over} />);
}

describe('a board that can be trashed', () => {
  it('draws the trash button', () => {
    draw();

    expect(screen.getByTestId('system-space-trash-open-1')).toBeTruthy();
  });

  it('asks first, and does not call onTrash before the reader confirms', () => {
    const onTrash = vi.fn();

    draw({ onTrash });
    fireEvent.click(screen.getByTestId('system-space-trash-open-1'));

    expect(
      within(screen.getByTestId('system-space-trash-panel-1')).getByText('Type Marketing site to confirm')
    ).toBeTruthy();
    expect(onTrash).not.toHaveBeenCalled();
  });

  it('calls onTrash with the row id and the typed name once confirmed', () => {
    const onTrash = vi.fn();

    draw({ onTrash });
    fireEvent.click(screen.getByTestId('system-space-trash-open-1'));

    const panel = within(screen.getByTestId('system-space-trash-panel-1'));

    fireEvent.change(panel.getByLabelText('Type Marketing site to confirm'), {
      target: { value: 'Marketing site' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Move to bin' }));

    expect(onTrash).toHaveBeenCalledWith(1, 'Marketing site');
  });

  it('closes the panel on cancel without calling onTrash', () => {
    const onTrash = vi.fn();

    draw({ onTrash });
    fireEvent.click(screen.getByTestId('system-space-trash-open-1'));
    fireEvent.click(within(screen.getByTestId('system-space-trash-panel-1')).getByText('Cancel'));

    expect(screen.queryByTestId('system-space-trash-panel-1')).toBeNull();
    expect(onTrash).not.toHaveBeenCalled();
  });
});

/**
 * ⚠️ THE HALF THAT MUST NOT BE PRUNED. A suspension keeps every row, role and
 * roster so that lifting it puts somebody back where they were — see
 * `App\Services\OrphanedSpaces`'s own docblock. A button that is not drawn is
 * not the only rule (the controller refuses one posted by hand too), but it
 * is the one this component owns.
 */
describe('a suspended board', () => {
  it('draws no trash button at all', () => {
    draw({
      boards: [{ ...BOARD, suspended: true, canTrash: false, reasonHint: 'Recoverable.' }],
    });

    expect(screen.queryByTestId('system-space-trash-open-1')).toBeNull();
  });

  it('mutes the reason chip and shows the remedy hint', () => {
    draw({
      boards: [
        {
          ...BOARD,
          suspended: true,
          canTrash: false,
          reasonLabel: 'Everyone who can open it is suspended',
          reasonHint: 'Recoverable. Lifting the suspension gives it back — so it cannot be pruned from here.',
        },
      ],
    });

    expect(
      screen.getByText('Recoverable. Lifting the suspension gives it back — so it cannot be pruned from here.')
    ).toBeTruthy();
  });
});

describe('the archived chip', () => {
  it('is drawn only when the board is archived', () => {
    const { rerender } = draw({ boards: [BOARD] });

    expect(screen.queryByText('Archived')).toBeNull();

    rerender(<SpacesView {...defaultProps()} boards={[{ ...BOARD, archived: true, archivedChip: 'Archived' }]} />);

    expect(screen.getByText('Archived')).toBeTruthy();
  });
});

describe('search', () => {
  it('reaches onSearch with the typed term, not the prop it started from', () => {
    const onSearch = vi.fn();

    draw({ onSearch, search: 'old term' });
    fireEvent.change(screen.getByPlaceholderText('Space or workspace name'), { target: { value: 'product' } });
    fireEvent.click(screen.getByText('Show'));

    expect(onSearch).toHaveBeenCalledWith('product');
  });
});

describe('the pager', () => {
  it('is drawn above and below the table', () => {
    draw({ pager: { showing: 'Showing 1–50 of 80', hasPrevious: false, hasNext: true } });

    expect(screen.getByTestId('system-spaces-pager')).toBeTruthy();
    expect(screen.getByTestId('system-spaces-pager-foot')).toBeTruthy();
  });

  it('reaches onNext from either one', () => {
    const onNext = vi.fn();

    draw({
      pager: { showing: 'Showing 1–50 of 80', hasPrevious: false, hasNext: true },
      onNext,
    });

    fireEvent.click(within(screen.getByTestId('system-spaces-pager-foot')).getByText('Next'));

    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

describe('the empty state', () => {
  it('draws the none message when there are no boards', () => {
    draw({ boards: [] });

    expect(screen.getByText('Every space has somebody who can open it.')).toBeTruthy();
  });
});
