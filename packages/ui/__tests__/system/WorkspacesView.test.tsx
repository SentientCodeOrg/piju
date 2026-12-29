/**
 * System › Orphaned workspaces — the row list, exercised the way the
 * container actually drives it: props and callbacks in, no transport, no
 * translator. See the component's own docblock for why `verb` alone decides
 * the action cell.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkspacesView, type WorkspaceListItem, type WorkspacesViewProps } from '../../components/system/WorkspacesView';

function labels(): WorkspacesViewProps['labels'] {
  return {
    colWorkspace: 'Workspace',
    colPlan: 'Plan',
    colMembers: 'People',
    colSpaces: 'Spaces',
    colTasks: 'Tasks',
    colReason: 'Why',
    colCreated: 'Created',
    searchLabel: 'Workspace name',
    searchPlaceholder: 'Workspace name',
    go: 'Show',
    cancel: 'Stop the clock',
    schedule: 'Start the clock',
    dialogCancel: 'Cancel',
    none: 'Every workspace has somebody in it.',
    pagerPrevious: 'Previous',
    pagerNext: 'Next',
  };
}

function item(over: Partial<WorkspaceListItem> = {}): WorkspaceListItem {
  return {
    id: 1,
    name: 'Alpha Ltd',
    href: '/system/workspaces/1',
    dueChip: null,
    plan: 'Individual',
    members: '0',
    spaces: '3',
    tasks: '11',
    reasonLabel: 'Everybody in it was deleted or removed',
    reasonHint: null,
    suspended: false,
    created: '01/02/2026',
    verb: 'schedule',
    confirmBody: 'In 7 days Alpha Ltd is deleted outright, with its 3 spaces and its 11 tasks.',
    confirmTyped: 'Type Alpha Ltd to confirm',
    ...over,
  };
}

function defaultProps(over: Partial<WorkspacesViewProps> = {}): WorkspacesViewProps {
  return {
    workspaces: [item()],
    lead: 'Workspaces nobody is in.',
    scheduleNote: 'Until then it is untouched, and the clock can be stopped from this page.',
    search: '',
    labels: labels(),
    pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false },
    onSearch: vi.fn(),
    onOpenWorkspace: vi.fn(),
    onSchedule: vi.fn(),
    onCancel: vi.fn(),
    onPreviousPage: vi.fn(),
    onNextPage: vi.fn(),
    ...over,
  };
}

describe('a row nobody may act on', () => {
  it('draws no action of any kind for a suspended workspace', () => {
    render(<WorkspacesView {...defaultProps({ workspaces: [item({ verb: null, suspended: true })] })} />);

    expect(screen.queryByText('Start the clock')).toBeNull();
    expect(screen.queryByText('Stop the clock')).toBeNull();
  });

  it('still shows the reason and its remedy hint', () => {
    render(
      <WorkspacesView
        {...defaultProps({
          workspaces: [
            item({
              verb: null,
              suspended: true,
              reasonLabel: 'Everybody in it is suspended',
              reasonHint: 'Recoverable. Lifting the suspension gives it back.',
            }),
          ],
        })}
      />
    );

    expect(screen.getByText('Everybody in it is suspended')).toBeTruthy();
    expect(screen.getByText('Recoverable. Lifting the suspension gives it back.')).toBeTruthy();
  });
});

describe('a workspace with a clock running', () => {
  it('offers only Stop the clock, and reaches onCancel with its id', () => {
    const onCancel = vi.fn();

    render(
      <WorkspacesView
        {...defaultProps({
          workspaces: [item({ id: 42, verb: 'cancel', dueChip: 'Deleting 12/09/2026' })],
          onCancel,
        })}
      />
    );

    expect(screen.queryByText('Start the clock')).toBeNull();
    expect(screen.getByText('Deleting 12/09/2026')).toBeTruthy();

    fireEvent.click(screen.getByText('Stop the clock'));

    expect(onCancel).toHaveBeenCalledWith(42);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('scheduling a workspace nobody is in', () => {
  it('does not touch the server before the dialog opens', () => {
    const onSchedule = vi.fn();

    render(<WorkspacesView {...defaultProps({ workspaces: [item({ id: 7 })], onSchedule })} />);

    expect(screen.queryByText('Type Alpha Ltd to confirm')).toBeNull();
    expect(onSchedule).not.toHaveBeenCalled();
  });

  it('opens the dialog with the row s own body and typed-name prompt', () => {
    render(
      <WorkspacesView
        {...defaultProps({
          workspaces: [
            item({
              confirmBody: 'In 7 days Alpha Ltd is deleted outright, with its 3 spaces and its 11 tasks.',
            }),
          ],
        })}
      />
    );

    fireEvent.click(screen.getByText('Start the clock'));

    expect(
      screen.getByText('In 7 days Alpha Ltd is deleted outright, with its 3 spaces and its 11 tasks.')
    ).toBeTruthy();
    expect(screen.getByText('Type Alpha Ltd to confirm')).toBeTruthy();
    expect(
      screen.getByText('Until then it is untouched, and the clock can be stopped from this page.')
    ).toBeTruthy();
  });

  /**
   * ⚠️ THE TYPED NAME HAS TO REACH `onSchedule` EXACTLY AS TYPED. A dialog
   * that opened correctly but silently dropped what was typed into it would
   * post an empty name and the controller would refuse it — the destructive
   * path failing quietly is worse than it failing loudly.
   */
  it('reaches onSchedule with the row s id and exactly what was typed', () => {
    const onSchedule = vi.fn();

    render(<WorkspacesView {...defaultProps({ workspaces: [item({ id: 7 })], onSchedule })} />);

    fireEvent.click(screen.getByText('Start the clock'));
    fireEvent.change(screen.getByLabelText('Type Alpha Ltd to confirm'), { target: { value: 'Alpha Ltd' } });

    // Scoped to the dialog itself, and the LAST match within it: its own
    // title repeats the same "Start the clock" text the confirm button does,
    // and the title is drawn first.
    const dialog = within(screen.getByTestId('system-workspace-schedule-7'));
    const buttons = dialog.getAllByText('Start the clock');

    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);

    expect(onSchedule).toHaveBeenCalledWith(7, 'Alpha Ltd');
  });

  it('closes the dialog and calls nothing when the reader cancels', () => {
    const onSchedule = vi.fn();

    render(<WorkspacesView {...defaultProps({ workspaces: [item({ id: 7 })], onSchedule })} />);

    fireEvent.click(screen.getByText('Start the clock'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(onSchedule).not.toHaveBeenCalled();
    expect(screen.queryByText('Type Alpha Ltd to confirm')).toBeNull();
  });

  it('only ever has one row s dialog open at a time', () => {
    render(
      <WorkspacesView
        {...defaultProps({
          workspaces: [item({ id: 1, name: 'Alpha Ltd' }), item({ id: 2, name: 'Beta Ltd', confirmTyped: 'Type Beta Ltd to confirm' })],
        })}
      />
    );

    // Scoped to each row's own testID, so opening the second row's dialog
    // cannot be confused with clicking the first row's own dialog title —
    // which repeats the same "Start the clock" text as every trigger button.
    fireEvent.click(within(screen.getByTestId('system-workspace-row-1')).getByText('Start the clock'));
    expect(screen.getByLabelText('Type Alpha Ltd to confirm')).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('system-workspace-row-2')).getByText('Start the clock'));
    expect(screen.queryByLabelText('Type Alpha Ltd to confirm')).toBeNull();
    expect(screen.getByLabelText('Type Beta Ltd to confirm')).toBeTruthy();
  });
});

describe('the search field', () => {
  it('submits the typed term, not the prop it started from', () => {
    const onSearch = vi.fn();

    render(<WorkspacesView {...defaultProps({ search: 'old term', onSearch })} />);

    const field = screen.getByPlaceholderText('Workspace name');

    fireEvent.change(field, { target: { value: 'Marketing' } });
    fireEvent.click(screen.getByText('Show'));

    expect(onSearch).toHaveBeenCalledWith('Marketing');
  });
});

describe('the workspace name', () => {
  it('reaches onOpenWorkspace with the row s own href, a full page load', () => {
    const onOpenWorkspace = vi.fn();

    render(
      <WorkspacesView
        {...defaultProps({ workspaces: [item({ href: '/system/workspaces/9', name: 'Ghost Co' })], onOpenWorkspace })}
      />
    );

    fireEvent.click(screen.getByText('Ghost Co'));

    expect(onOpenWorkspace).toHaveBeenCalledWith('/system/workspaces/9');
  });
});

describe('the pager', () => {
  it('draws top and bottom, each reaching its own callback', () => {
    const onPreviousPage = vi.fn();
    const onNextPage = vi.fn();

    render(
      <WorkspacesView
        {...defaultProps({
          pager: { showing: 'Showing 51–100 of 340', hasPrevious: true, hasNext: true },
          onPreviousPage,
          onNextPage,
        })}
      />
    );

    const nexts = screen.getAllByText('Next');
    const previouses = screen.getAllByText('Previous');

    expect(nexts).toHaveLength(2);
    expect(previouses).toHaveLength(2);

    fireEvent.click(nexts[0] as HTMLElement);
    expect(onNextPage).toHaveBeenCalledTimes(1);

    fireEvent.click(previouses[1] as HTMLElement);
    expect(onPreviousPage).toHaveBeenCalledTimes(1);
  });
});

describe('the empty state', () => {
  it('draws the none sentence when there are no workspaces', () => {
    render(<WorkspacesView {...defaultProps({ workspaces: [] })} />);

    expect(within(screen.getByTestId('system-workspaces-table')).getByText('Every workspace has somebody in it.')).toBeTruthy();
  });
});
