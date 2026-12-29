/**
 * `HomeTaskRow` — the row "Needs you now", "Due soon", approvals and blocked
 * all share. Most of this file is §10.2's own attribute table, asserted on
 * the real DOM — the same discipline `TaskRow.test.tsx` (page 6) already
 * keeps for its own row.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HomeTaskRow, type HomeTaskRowProps, type HomeTaskRowShape } from '../../../components/app/home/HomeTaskRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<HomeTaskRowShape> = {}): HomeTaskRowShape {
  return {
    id: 42,
    title: 'Ship the quarterly report',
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
    where: 'Marketing',
    parent: null,
    waitingFor: null,
    due: { kind: 'none' },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeTaskRowProps> = {}): HomeTaskRowProps {
  return {
    task: task(),
    menuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    icon,
    onOpen: vi.fn(),
    onOpenParent: vi.fn(),
    onRowMenu: vi.fn(),
    onComplete: vi.fn(),
    testID: 'row',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeTaskRowProps> = {}) {
  return render(<HomeTaskRow {...defaultProps(overrides)} />);
}

describe('§10.2 — the attributes a React row wears', () => {
  it('carries data-task-row (bare), data-task-id, data-task-type, data-can-edit, data-priority, data-urgency, data-repeats', () => {
    const { container } = draw({
      task: task({ id: 99, kind: 'milestone', canEdit: false, priority: 'high', urgency: 'overdue', repeats: true }),
    });

    const row = container.querySelector('[data-task-id="99"]') as HTMLElement;

    expect(row).toBeTruthy();
    expect(row.hasAttribute('data-task-row')).toBe(true);
    expect(row.getAttribute('data-task-type')).toBe('milestone');
    expect(row.getAttribute('data-can-edit')).toBe('0');
    expect(row.getAttribute('data-priority')).toBe('high');
    expect(row.getAttribute('data-urgency')).toBe('overdue');
    expect(row.getAttribute('data-repeats')).toBe('1');
  });

  it('the tick carries data-complete="{id}"', () => {
    const { container } = draw({ task: task({ id: 7, canTick: true }) });

    expect(container.querySelector('[data-complete="7"]')).toBeTruthy();
  });

  it('the ⋯ carries data-row-menu, and calls onRowMenu with the id', () => {
    const onRowMenu = vi.fn();

    draw({ task: task({ id: 7 }), onRowMenu });

    const menu = document.querySelector('[data-row-menu]') as HTMLElement;

    expect(menu).toBeTruthy();
    fireEvent.click(menu);
    expect(onRowMenu).toHaveBeenCalledWith(7);
  });

  it('the priority chip carries data-fact="priority"', () => {
    const { container } = draw({ task: task({ priorityChip: { text: 'High', tone: 'high' } }) });

    const chip = container.querySelector('[data-fact="priority"]') as HTMLElement;

    expect(chip).toBeTruthy();
    expect(chip.textContent).toBe('High');
  });

  it('draws no priority chip at all when priorityChip is null', () => {
    const { container } = draw({ task: task({ priorityChip: null }) });

    expect(container.querySelector('[data-fact="priority"]')).toBeNull();
  });

  it('the late badge carries data-late-badge and is drawn only when lateText is set and the date is not already red', () => {
    const { container: withLate, unmount } = draw({ task: task({ late: true, lateText: '3 days late' }) });

    expect(withLate.querySelector('[data-late-badge]')?.textContent).toBe('3 days late');
    unmount();

    const { container: notLate } = draw({ task: task({ late: false, lateText: null }) });

    expect(notLate.querySelector('[data-late-badge]')).toBeNull();
  });

  it('draws no late pill when the date is overdue, and carries the words into the chip tooltip and name', () => {
    const { container } = draw({
      task: task({ late: true, lateText: '20 days late', due: { kind: 'chip', text: '13 Sep', title: '13/09/2026', overdue: true } }),
    });

    expect(container.querySelector('[data-late-badge]')).toBeNull();
    const date = screen.getByText('13 Sep');

    expect(date.getAttribute('title')).toBe('13/09/2026, 20 days late');
    expect(date.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('13 Sep, 20 days late')).toBeTruthy();
  });

  it('draws no late pill beside an overdue editable date', () => {
    const { container } = draw({
      task: task({ late: true, lateText: '20 days late', due: { kind: 'edit', value: '2026-09-13', said: '13 Sep', overdue: true } }),
      renderDue: () => <span>cell</span>,
    });

    expect(container.querySelector('[data-late-badge]')).toBeNull();
  });
});

describe('the tick — no real checkbox, see this row\'s own docblock', () => {
  it('draws a checkbox-role tick when canTick, and calls onComplete on press', () => {
    const onComplete = vi.fn();

    draw({ task: task({ id: 12, canTick: true }), onComplete });

    const tick = screen.getByRole('checkbox');

    fireEvent.click(tick);
    expect(onComplete).toHaveBeenCalledWith(12);
  });

  it('draws no tick, and the approval stamp instead, when canTick is false and the row is an approval', () => {
    draw({ task: task({ canTick: false, approval: true }) });

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-stamp')).toBeTruthy();
  });

  it('draws the sub-task glyph in the tick only when there are open children, and appends the label', () => {
    const { unmount } = draw({ task: task({ openSubtasks: 3, openSubtasksLabel: '3 sub-tasks still open' }) });

    expect(screen.getByTestId('icon:fas fa-list-check')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Mark complete, 3 sub-tasks still open' })).toBeTruthy();
    unmount();

    draw({ task: task({ openSubtasks: 0, openSubtasksLabel: null }) });
    expect(screen.queryByTestId('icon:fas fa-list-check')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Mark complete' })).toBeTruthy();
  });

  it('also says the open sub-tasks on the meta line, and nothing when there are none', () => {
    const { unmount } = draw({ task: task({ openSubtasks: 2, openSubtasksLabel: '2 open sub-tasks' }) });
    // The tick's own label already says it; the visible copy is hidden from assistive tech so it is not read twice.
    expect(screen.getByText('2 open sub-tasks').closest('[aria-hidden="true"]')).toBeTruthy();
    unmount();

    draw({ task: task({ openSubtasks: 0, openSubtasksLabel: null }) });
    expect(screen.queryByText(/open sub-tasks/)).toBeNull();
  });
});

describe('the wrapping title + date row', () => {
  it('holds the title and the date together, with the ⋯ left as the row\'s last child', () => {
    draw({
      task: task({ due: { kind: 'edit', value: '2026-09-08', said: 'Tomorrow', overdue: false } }),
      renderDue: () => <span data-testid="the-date-cell" />,
    });

    const row = screen.getByTestId('row-row-42');
    const main = screen.getByTestId('row-title-42').parentElement!.parentElement!;

    expect(main.parentElement).toBe(row);
    expect(main.contains(screen.getByTestId('the-date-cell'))).toBe(true);
    expect(main.contains(screen.getByTestId('row-menu-42'))).toBe(false);
    expect(row.lastElementChild).toBe(screen.getByTestId('row-menu-42'));
  });
});

describe('the title, the parent and waitingFor', () => {
  it('opens the row on a title press', () => {
    const onOpen = vi.fn();

    draw({ task: task({ id: 5 }), onOpen });

    fireEvent.click(screen.getByText('Ship the quarterly report'));
    expect(onOpen).toHaveBeenCalledWith(5);
  });

  it('draws the parent chevron and opens the PARENT id, not the row\'s own', () => {
    const onOpenParent = vi.fn();

    draw({
      task: task({ id: 5, parent: { id: 99, title: 'Plan the launch', label: 'Sub-task of Plan the launch' } }),
      onOpenParent,
    });

    fireEvent.click(screen.getByText('Plan the launch'));
    expect(onOpenParent).toHaveBeenCalledWith(99);
  });

  it('draws the parent on the meta line after the space name, behind a separator', () => {
    const { container } = draw({
      task: task({ where: 'Demo space', parent: { id: 99, title: 'Plan the launch', label: 'Sub-task of Plan the launch' } }),
    });

    const parent = container.querySelector('[data-open-task="99"]') as HTMLElement;

    expect(parent.getAttribute('aria-label')).toBe('Sub-task of Plan the launch');
    // One non-wrapping group: the separator stays with the space name, the parent truncates.
    expect(parent.parentElement?.textContent).toBe('Demo space›Plan the launch');
  });

  it('draws the waitingFor count, never a blocker name', () => {
    draw({ task: task({ waitingFor: { count: 2, text: '2 blocking' } }) });

    expect(screen.getByText('2 blocking')).toBeTruthy();
  });
});

describe('the due cell — three kinds', () => {
  it('draws a DateChip for kind "chip"', () => {
    draw({ task: task({ due: { kind: 'chip', text: 'Tomorrow', title: '2026-09-08', overdue: false } }) });

    expect(screen.getByText('Tomorrow')).toBeTruthy();
  });

  it('draws nothing for kind "none"', () => {
    const { container } = draw({ task: task({ due: { kind: 'none' } }) });

    expect(container.querySelector('[data-date-cell]')).toBeNull();
  });

  it('calls renderDue for kind "edit", and never for "chip"/"none"', () => {
    const renderDue = vi.fn(() => <span data-testid="the-date-cell" />);

    const { unmount } = draw({ task: task({ due: { kind: 'edit', value: '2026-09-08', said: 'Tomorrow', overdue: false } }), renderDue });

    expect(renderDue).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('the-date-cell')).toBeTruthy();
    unmount();

    renderDue.mockClear();
    draw({ task: task({ due: { kind: 'chip', text: 'Tomorrow', title: '2026-09-08', overdue: false } }), renderDue });
    expect(renderDue).not.toHaveBeenCalled();
  });
});

describe('the facts the row menu and the booking drag read off it', () => {
  it('states its due time (data-time) beside an editable date, for the menu undo', () => {
    const row = draw({ task: task({ time: '09:30', due: { kind: 'edit', value: '2026-09-08', said: 'Tomorrow', overdue: false } }) }).container.querySelector('[data-task-row]') as HTMLElement;

    expect(row.getAttribute('data-time')).toBe('09:30');
    expect(draw({ task: task({ time: null, due: { kind: 'edit', value: '2026-09-08', said: 'Tomorrow', overdue: false } }) }).container.querySelectorAll('[data-time]').length).toBe(0);
  });

  it('states its date (data-due) only when it draws an editable date cell, and its length (data-minutes) when set', () => {
    const edit = draw({ task: task({ minutes: 45, due: { kind: 'edit', value: '2026-09-08', said: 'Tomorrow', overdue: false } }) }).container.querySelector('[data-task-row]') as HTMLElement;

    expect(edit.getAttribute('data-due')).toBe('2026-09-08');
    expect(edit.getAttribute('data-minutes')).toBe('45');
  });

  it('says an undated cell with an empty data-due, and a chip row nothing at all', () => {
    const undated = draw({ task: task({ due: { kind: 'edit', value: null, said: '', overdue: false } }) }).container.querySelector('[data-task-row]') as HTMLElement;

    expect(undated.getAttribute('data-due')).toBe('');
    expect(undated.hasAttribute('data-minutes')).toBe(false);

    const chip = draw({ task: task({ id: 43, due: { kind: 'chip', text: 'Tomorrow', title: '2026-09-08', overdue: false } }) }).container.querySelector('[data-task-id="43"]') as HTMLElement;

    expect(chip.hasAttribute('data-due')).toBe(false);
  });
});
