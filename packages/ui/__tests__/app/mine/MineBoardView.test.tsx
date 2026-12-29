/**
 * `MineBoardView` — `.tasks-board-scroll.tasks-board-scope` >
 * `#tasks-board.tasks-board`, composing every column, the optional assigned
 * arm, and the optional add-section stub. See the component's own top
 * docblock for the empty-board and `data-details` rules these tests hold it
 * to.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { MineBoardChrome } from '../../../../../resources/js/web/app/mine/props';
import { MineBoardView, type MineBoardViewColumn, type MineBoardViewProps } from '../../../components/app/mine/MineBoardView';
import type { MineBoardColumnShape } from '../../../components/app/mine/MineBoardColumn';
import type { MineCardTask, MineCardVocabulary } from '../../../components/app/mine/MineCard';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const chrome: MineBoardChrome = {
  unsectioned: 'No section',
  addSection: 'Add section',
  addTask: 'Add task',
  sectionAddTask: 'Add a task to this section',
  columnActions: 'Column actions',
  dragHint: 'Drag to move',
  sectionName: 'Section name',
  doneSection: 'Completes tasks dropped here',
  moveColumn: 'Move column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideLane: 'Hide this column',
  hideLaneLast: 'The last column cannot be hidden',
  hiddenLanes: 'Hidden columns',
  details: { label: 'Board details', title: 'Card details', choices: [], everyone: null },
  hint: null,
};

const cardVocabulary: MineCardVocabulary = {
  markComplete: 'Mark complete',
  markIncomplete: 'Mark incomplete',
  rowMenu: 'More actions',
  priorityUrgent: 'Urgent',
  repeats: 'Repeat',
  subtasks: 'Sub-tasks',
};

function task(overrides: Partial<MineCardTask> = {}): MineCardTask {
  return {
    id: 1,
    title: 'A task',
    kind: 'task',
    kindLabel: null,
    done: false,
    canEdit: true,
    priority: 'medium',
    rank: '',
    dueValue: '',
    due: null,
    assignee: null,
    labels: [],
    fields: [],
    fieldsOwned: true,
    approval: null,
    repeats: false,
    blockedCount: 0,
    blockedTooltip: '',
    subtasksCount: 0,
    completedSubtasksCount: 0,
    boardCount: 1,
    context: null,
    ...overrides,
  };
}

function columnShape(overrides: Partial<MineBoardColumnShape> = {}): MineBoardColumnShape {
  return {
    id: '4',
    name: 'In progress',
    hideKey: '4',
    isDone: false,
    ...overrides,
  };
}

function columnEntry(overrides: Partial<MineBoardViewColumn> = {}): MineBoardViewColumn {
  return {
    column: columnShape(),
    tasks: [],
    putAway: false,
    hideDisabled: false,
    wipTooltip: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineBoardViewProps> = {}): MineBoardViewProps {
  return {
    columns: [],
    assigned: null,
    isSectionGrouping: true,
    canEdit: true,
    mayMoveColumns: true,
    details: ['due', 'assignee', 'labels', 'priority', 'fields'],
    detailsOther: [],
    menuOffersPlace: true,
    chrome,
    descriptionLabel: 'Section description',
    cardVocabulary,
    icon,
    onAddTask: vi.fn(),
    onRenameCommit: vi.fn(),
    onRenameCancel: vi.fn(),
    onMoveLeft: vi.fn(),
    onMoveRight: vi.fn(),
    onHide: vi.fn(),
    onAddSection: vi.fn(),
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    onToggleDone: vi.fn(),
    testID: 'view',
    ...overrides,
  };
}

function draw(overrides: Partial<MineBoardViewProps> = {}) {
  return render(<MineBoardView {...defaultProps(overrides)} />);
}

describe('the scope and the board container', () => {
  it('draws #tasks-board inside the scroller', () => {
    draw();
    expect(screen.getByTestId('view-board').getAttribute('id')).toBe('tasks-board');
  });

  it('joins the chosen details with a space, and the remainder separately', () => {
    draw({ details: ['due', 'labels'], detailsOther: ['assignee'] });

    const scope = screen.getByTestId('view');

    expect(scope.getAttribute('data-details')).toBe('due labels');
    expect(scope.getAttribute('data-details-other')).toBe('assignee');
  });

  it('writes empty strings, not absent attributes, when nothing is chosen', () => {
    draw({ details: [], detailsOther: [] });

    const scope = screen.getByTestId('view');

    expect(scope.hasAttribute('data-details')).toBe(true);
    expect(scope.getAttribute('data-details')).toBe('');
  });

  it('data-menu-offers is "ranks" plus " place" only when the caller says cards may be manually reordered', () => {
    draw({ menuOffersPlace: true });
    expect(screen.getByTestId('view').getAttribute('data-menu-offers')).toBe('ranks place');

    draw({ menuOffersPlace: false, testID: 'view2' });
    expect(screen.getByTestId('view2').getAttribute('data-menu-offers')).toBe('ranks');
  });
});

describe('a fully empty board — a real state, no invented message', () => {
  it('draws #tasks-board with zero column children when nothing matches', () => {
    draw({ columns: [], assigned: null, isSectionGrouping: false, canEdit: true });

    expect(screen.getByTestId('view-board').children.length).toBe(0);
  });

  it('draws no fallback text of any kind', () => {
    draw({ columns: [], assigned: null, isSectionGrouping: false });
    expect(screen.getByTestId('view-board').textContent).toBe('');
  });
});

describe('columns, in the order the caller supplies', () => {
  it('draws one MineBoardColumn per entry, in array order', () => {
    draw({
      columns: [
        columnEntry({ column: columnShape({ id: '1', hideKey: '1', name: 'First' }) }),
        columnEntry({ column: columnShape({ id: '2', hideKey: '2', name: 'Second' }) }),
      ],
    });

    const board = screen.getByTestId('view-board');
    const names = Array.from(board.querySelectorAll('[data-lane-key]')).map((node) => node.getAttribute('data-lane-name'));

    expect(names).toEqual(['First', 'Second']);
  });

  it('binds onAddTask/onRenameCommit/onHide to the RIGHT column when several are on screen', () => {
    const onAddTask = vi.fn();
    const onRenameCommit = vi.fn();
    const onHide = vi.fn();

    draw({
      columns: [
        columnEntry({ column: columnShape({ id: '1', hideKey: '1', name: 'First' }) }),
        columnEntry({ column: columnShape({ id: '2', hideKey: '2', name: 'Second' }) }),
      ],
      onAddTask,
      onRenameCommit,
      onHide,
    });

    fireEvent.click(screen.getByTestId('view-column-2-foot-add'));
    expect(onAddTask).toHaveBeenCalledTimes(1);
    expect(onAddTask.mock.calls[0][0]).toMatchObject({ id: '2', name: 'Second' });

    fireEvent.change(screen.getByTestId('view-column-1-name-field'), { target: { value: 'Renamed' } });
    fireEvent.blur(screen.getByTestId('view-column-1-name-field'));
    expect(onRenameCommit).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }), 'Renamed');

    fireEvent.click(screen.getByTestId('view-column-2-menu-button'));
    fireEvent.click(screen.getByTestId('view-column-2-menu-hide'));
    expect(onHide).toHaveBeenCalledWith('2');
  });

  it('passes putAway and hideDisabled straight through, per entry', () => {
    draw({
      columns: [
        columnEntry({ column: columnShape({ id: '1', hideKey: '1' }), putAway: true }),
        columnEntry({ column: columnShape({ id: '2', hideKey: '2' }), putAway: false }),
      ],
    });

    expect(getComputedStyle(screen.getByTestId('view-column-1')).display).toBe('none');
    expect(getComputedStyle(screen.getByTestId('view-column-2')).display).not.toBe('none');
  });

  // N5 — this file owns `openMenuColumnKey`, the fix for the ⋯ panel
  // painting behind its own cards and behind the next column. See this
  // file's own top docblock and `MineBoardColumn.tsx`'s.
  describe('raising the column whose ⋯ menu is open (N5)', () => {
    it('raises ONLY the column whose menu is open, and un-raises it on close', () => {
      draw({
        columns: [
          columnEntry({ column: columnShape({ id: '1', hideKey: '1' }) }),
          columnEntry({ column: columnShape({ id: '2', hideKey: '2' }) }),
        ],
      });

      fireEvent.click(screen.getByTestId('view-column-2-menu-button'));

      expect(getComputedStyle(screen.getByTestId('view-column-1')).zIndex).not.toBe('9999');
      expect(getComputedStyle(screen.getByTestId('view-column-2')).zIndex).toBe('9999');

      fireEvent.click(screen.getByTestId('view-column-2-menu-hide'));
      expect(getComputedStyle(screen.getByTestId('view-column-2')).zIndex).not.toBe('9999');
    });

    it('opening a second column\'s menu moves the raise, never leaving two columns raised at once', () => {
      draw({
        columns: [
          columnEntry({ column: columnShape({ id: '1', hideKey: '1' }) }),
          columnEntry({ column: columnShape({ id: '2', hideKey: '2' }) }),
        ],
      });

      fireEvent.click(screen.getByTestId('view-column-1-menu-button'));
      expect(getComputedStyle(screen.getByTestId('view-column-1')).zIndex).toBe('9999');

      fireEvent.click(screen.getByTestId('view-column-2-menu-button'));
      expect(getComputedStyle(screen.getByTestId('view-column-1')).zIndex).not.toBe('9999');
      expect(getComputedStyle(screen.getByTestId('view-column-2')).zIndex).toBe('9999');
    });

    it('composes with, never replaces, the caller\'s own onMenuOpenChange', () => {
      const onMenuOpenChange = vi.fn();

      draw({
        columns: [columnEntry({ column: columnShape({ id: '1', hideKey: '1' }) })],
        onMenuOpenChange,
      });

      fireEvent.click(screen.getByTestId('view-column-1-menu-button'));
      expect(onMenuOpenChange).toHaveBeenCalledWith('1', true);
      expect(getComputedStyle(screen.getByTestId('view-column-1')).zIndex).toBe('9999');
    });
  });
});

describe('the assigned column — section grouping AND at least one task', () => {
  it('never gives the last visible movable section a Move right control, even with a fixed assigned arm after it', () => {
    draw({
      columns: [
        columnEntry({ column: columnShape({ id: '1', hideKey: '1' }) }),
        columnEntry({ column: columnShape({ id: '2', hideKey: '2' }), putAway: true }),
        columnEntry({ column: columnShape({ id: '3', hideKey: '3' }) }),
      ],
      assigned: { label: 'Assigned to me', tasks: [task({ id: 9 })] },
      isSectionGrouping: true,
    });

    fireEvent.click(screen.getByTestId('view-column-3-menu-button'));
    expect(screen.queryByTestId('view-column-3-menu-move-right')).toBeNull();
    expect(screen.getByTestId('view-column-3-menu-move-left')).toBeTruthy();
  });

  it('is absent when there is no assigned arm at all', () => {
    draw({ assigned: null, isSectionGrouping: true });
    expect(screen.queryByTestId('view-assigned')).toBeNull();
  });

  it('is absent when the assigned arm has no tasks', () => {
    draw({ assigned: { label: 'Assigned to me', tasks: [] }, isSectionGrouping: true });
    expect(screen.queryByTestId('view-assigned')).toBeNull();
  });

  it('is absent under any grouping other than section, even with assigned tasks in hand', () => {
    draw({ assigned: { label: 'Assigned to me', tasks: [task({ id: 1 })] }, isSectionGrouping: false });
    expect(screen.queryByTestId('view-assigned')).toBeNull();
  });

  it('is present, with its own label and count, once both hold', () => {
    draw({
      assigned: { label: 'Assigned to me', tasks: [task({ id: 1 }), task({ id: 2 })] },
      isSectionGrouping: true,
    });

    expect(screen.getByTestId('view-assigned')).toBeTruthy();
    expect(screen.getByText('Assigned to me')).toBeTruthy();
    expect(screen.getByTestId('view-assigned-count').textContent).toBe('2');
  });

  it('carries data-mine-board-column AND data-mine-assigned on its own root — the six selectors\' own [data-mine-board-column]:not([data-mine-assigned]) is what excludes it from the draggable card set', () => {
    draw({
      assigned: { label: 'Assigned to me', tasks: [task({ id: 1 })] },
      isSectionGrouping: true,
    });

    const assigned = screen.getByTestId('view-assigned');

    expect(assigned.matches('[data-mine-board-column]')).toBe(true);
    expect(assigned.matches('[data-mine-assigned]')).toBe(true);
  });

  it('the fixed marker sits on a zone View INSIDE the ScrollView, never on the ScrollView itself (C1, same fix as MineBoardColumn\'s own dropzone)', () => {
    draw({
      assigned: { label: 'Assigned to me', tasks: [task({ id: 1 })] },
      isSectionGrouping: true,
    });

    const zone = screen.getByTestId('view-assigned-zone');

    expect(zone.matches('[data-tasks-column-fixed]')).toBe(true);
    expect(screen.getByTestId('view-assigned-cards').matches('[data-tasks-column-fixed]')).toBe(false);
    expect(screen.getByTestId('view-assigned-cards').contains(zone)).toBe(true);
  });

  it('reaches onOpenTask/onRowMenu/onToggleDone for its own cards', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();
    const onToggleDone = vi.fn();

    draw({
      assigned: { label: 'Assigned to me', tasks: [task({ id: 7 })] },
      isSectionGrouping: true,
      onOpenTask,
      onRowMenu,
      onToggleDone,
    });

    fireEvent.click(screen.getByTestId('view-assigned-card-7-open'));
    expect(onOpenTask).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByTestId('view-assigned-card-7-menu'));
    expect(onRowMenu).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByTestId('view-assigned-card-7-checkbox'));
    expect(onToggleDone).toHaveBeenCalledWith(7);
  });
});

describe('the "+ Add section" column — canEdit && section grouping only', () => {
  it('is present when both hold', () => {
    draw({ canEdit: true, isSectionGrouping: true });
    expect(screen.getByTestId('view-add-section')).toBeTruthy();
    expect(screen.getByText('Add section')).toBeTruthy();
  });

  it('is absent without canEdit', () => {
    draw({ canEdit: false, isSectionGrouping: true });
    expect(screen.queryByTestId('view-add-section')).toBeNull();
  });

  it('is absent under a non-section grouping — the button would add a column nothing is showing', () => {
    draw({ canEdit: true, isSectionGrouping: false });
    expect(screen.queryByTestId('view-add-section')).toBeNull();
  });

  it('presses through onAddSection', () => {
    const onAddSection = vi.fn();

    draw({ onAddSection });
    fireEvent.click(screen.getByTestId('view-add-section-button'));

    expect(onAddSection).toHaveBeenCalledTimes(1);
  });
});

it('draws columns, the assigned arm and the add-section stub in that order', () => {
  draw({
    columns: [columnEntry({ column: columnShape({ id: '1', hideKey: '1' }) })],
    assigned: { label: 'Assigned to me', tasks: [task({ id: 1 })] },
    isSectionGrouping: true,
    canEdit: true,
  });

  const board = screen.getByTestId('view-board');
  const children = Array.from(board.children);

  expect(children[0]).toBe(screen.getByTestId('view-column-1'));
  expect(children[1]).toBe(screen.getByTestId('view-assigned'));
  expect(children[2]).toBe(screen.getByTestId('view-add-section'));
});
