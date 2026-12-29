/**
 * `MineListRow` — stage 2b's own inline-editing behaviour, kept apart from
 * `MineListRow.test.tsx`'s stage-1 read-only suite so neither file has to
 * carry the other's fixtures. Every commit here goes through a MOCKED
 * `MineRowEdit` — this file asserts WHICH callback was called and with WHAT
 * arguments, never a real `fetch`; `useMineRowEdit.test.ts` (Tier B) is
 * where the request body and headers are pinned.
 *
 * ⚠️ TWO TESTS BELOW EXIST BECAUSE THE STAGE-2 MAP FOUND THEM AS DEFECTS THE
 * VANILLA FILES HAD (and the lead's own instructions say not to reproduce):
 * "a custom-field/label save flashes the row exactly like every other edit"
 * and "a section move that completes the task updates the row's own done
 * mark, not only under section grouping." Both are marked below.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../tokens';
import { MineListRow, type MineListRowProps, type MineListRowTask, type MineRowVocabulary } from '../MineListRow';
import type { MineRowEdit, MineRowEditing } from '../MineListRow';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `MineListRow.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const VOCAB: MineRowVocabulary = {
  unassigned: 'Unassigned',
  markComplete: 'Mark complete',
  markIncomplete: 'Mark incomplete',
  subtasks: 'Sub-tasks',
  nestedSubtasks: 'Sub-tasks',
  repeats: 'Repeats',
  milestone: 'Milestone',
  approval: 'Approval',
  sections: 'Sections',
  selectTask: 'select_task',
  tasksField: 'Tasks',
  priorityField: 'Priority',
  priorityLow: 'Low',
  priorityMedium: 'Medium',
  priorityHigh: 'High',
  priorityUrgent: 'Urgent',
  assigneeField: 'Assignee',
  dueField: 'Due',
  addDueDate: 'Add due date',
  clearDate: 'Clear the date',
  addLabel: 'Add label',
  collaborators: 'Collaborators',
  addCollaborator: 'Add collaborator',
  noColleaguesInSpace: 'No colleagues available in this space',
};

const COLUMNS: MineColumn[] = [
  { key: 'label', label: 'Labels', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'collaborators', label: 'Collaborators', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'assignee', label: 'Assignee', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'due', label: 'Due', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'priority', label: 'Priority', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'field.9', label: 'Stage', class: '', cellClass: '', hidden: false, locked: false, sortable: false, groupable: true, sort: null },
];

function writeMock(overrides: Partial<MineRowEdit> = {}): MineRowEdit {
  return {
    onUpdate: vi.fn().mockResolvedValue({ ok: true }),
    onAssign: vi.fn().mockResolvedValue({ ok: true }),
    onAddCollaborator: vi.fn().mockResolvedValue({ ok: true }),
    onMove: vi.fn().mockResolvedValue({ ok: true, completed: false }),
    onField: vi.fn().mockResolvedValue({ ok: true }),
    onLabels: vi.fn().mockResolvedValue({ ok: true }),
    onPasteLink: vi.fn().mockResolvedValue({ ok: true, title: 'A page', sourceUrl: 'https://example.org/a' }),
    ...overrides,
  };
}

function editingFixture(overrides: Partial<MineRowEditing> = {}): MineRowEditing {
  return {
    priorityValue: 'medium',
    dueValue: '',
    assignedTo: null,
    sectionId: null,
    labelIds: [],
    fields: [],
    sectionOptions: [
      { value: '', label: 'Unsectioned' },
      { value: '10', label: 'Backlog' },
      { value: '11', label: 'Done' },
    ],
    assigneeOptions: [
      { value: '', label: 'Unassigned' },
      { value: '5', label: 'Marta Reyes' },
    ],
    collaboratorOptions: [
      { value: '5', label: 'Marta Reyes' },
      { value: '6', label: 'Alex Chen' },
    ],
    labelOptions: [
      { id: 1, name: 'Urgent', color: '#dc4a4f' },
      { id: 2, name: 'Blocked', color: null },
    ],
    formatDue: (value) => (value === '' ? '' : `said:${value}`),
    // A fixed "today" of 2026-09-10, so a test can state a late date without
    // a clock — `date-field.js`'s own `overdue(value, done, today)` shape.
    isDueOverdue: (value, done) => !done && value !== '' && value < '2026-09-10',
    write: writeMock(),
    onAssigneeMenu: vi.fn(),
    onQueued: vi.fn(),
    onRefused: vi.fn(),
    onSaved: vi.fn(),
    onTitlePaste: vi.fn().mockResolvedValue(null),
    // ⚠️ A REAL `<input type="date">`, exactly as `ListHost.tsx` supplies —
    // the whole point of `renderDateInput` is that Tier B owns the element,
    // so a fixture that drew a text box would be testing something this page
    // does not ship. Kept to the members these tests read; the reveal
    // choreography is `ListHost.test.tsx`'s.
    renderDateInput: (options) => (
      <input
        type="date"
        aria-label={options.accessibilityLabel}
        data-testid={options.testID}
        data-open={options.open ? '1' : '0'}
        defaultValue={options.value}
        onChange={(event) => options.onCommit(event.currentTarget.value)}
        onBlur={options.onDismiss}
      />
    ),
    ...overrides,
  };
}

function task(overrides: Partial<MineListRowTask> = {}): MineListRowTask {
  return {
    id: 42,
    title: 'Ship the quarterly report',
    done: false,
    canEdit: true,
    kind: 'task',
    labels: [],
    assignee: null,
    collaborators: [],
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Personal task' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: 'Not blocked',
    boardCount: 1,
    sharedTooltip: null,
    repeats: false,
    promotedFrom: null,
    sectionName: null,
    subCount: null,
    children: [],
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineListRowProps> = {}): MineListRowProps {
  return {
    task: task(),
    columns: COLUMNS,
    vocabulary: VOCAB,
    icon,
    testID: 'mine-row',
    ...overrides,
  };
}

function draw(overrides: Partial<MineListRowProps> = {}) {
  return render(<MineListRow {...defaultProps(overrides)} />);
}

describe('a row this reader may not edit', () => {
  it('draws the plain read-only title, never a text field, when `editing` is absent', () => {
    draw({ task: task({ editing: undefined }) });

    const title = screen.getByTestId('mine-row-title-42');

    expect(title.tagName).not.toBe('INPUT');
    expect(title.textContent).toBe('Ship the quarterly report');
  });
});

describe('the title', () => {
  it('renders as a text field seeded with the row’s own title', () => {
    draw({ task: task({ editing: editingFixture() }) });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    expect(field.tagName).toBe('INPUT');
    expect(field.value).toBe('Ship the quarterly report');
  });

  it('commits on blur only — POST via onUpdate("title", next, base), matching list-inline.js’s own commit-on-blur rule', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    const field = screen.getByTestId('mine-row-title-42');

    fireEvent.change(field, { target: { value: 'Ship the annual report' } });
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.blur(field);

    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenCalledWith('title', 'Ship the annual report', 'Ship the quarterly report');
  });

  // Owner, 2026-10-12: a click opens the task, so the title is read-only
  // until F2 (a host's double-click arrives as F2).
  it('is read-only at rest, with the whole title as its tooltip', () => {
    draw({ task: task({ editing: editingFixture() }) });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    expect(field.readOnly).toBe(true);
    expect(field.getAttribute('data-tip')).toBe('Ship the quarterly report');
  });

  it('Enter at rest opens the task', () => {
    const onOpenTask = vi.fn();
    draw({ task: task({ editing: editingFixture(), onOpenTask }) });

    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'Enter' });

    expect(onOpenTask).toHaveBeenCalledWith(42);
  });

  it('F2 starts renaming: editable, focused, no tooltip', () => {
    draw({ task: task({ editing: editingFixture() }) });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;
    fireEvent.keyDown(field, { key: 'F2' });

    expect(field.readOnly).toBe(false);
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('data-tip')).toBe('');
  });

  it('Escape cancels a rename: the old title back, read-only, nothing sent', () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'F2' });
    fireEvent.change(screen.getByTestId('mine-row-title-42'), { target: { value: 'Typed, then thought better of' } });
    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'Escape' });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;
    expect(field.value).toBe('Ship the quarterly report');
    expect(field.readOnly).toBe(true);
    fireEvent.blur(field);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  // A browser blurs the focused node as the cancel's remount removes it; that
  // blur runs the OLD field's handler, which must not commit what was typed.
  it('Escape: a blur from the removed field commits nothing, and focus stays on the title', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    const old = screen.getByTestId('mine-row-title-42') as HTMLInputElement;
    fireEvent.keyDown(old, { key: 'F2' });
    fireEvent.change(old, { target: { value: 'Typed, then thought better of' } });
    const removeChild = Node.prototype.removeChild;
    const spy = vi.spyOn(Node.prototype, 'removeChild').mockImplementation(function (this: Node, child) {
      if (child.contains(old)) fireEvent.blur(old);
      return removeChild.call(this, child);
    } as typeof removeChild);
    fireEvent.keyDown(old, { key: 'Escape' });
    spy.mockRestore();

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;
    expect(field).not.toBe(old);
    expect(document.activeElement).toBe(field);
    expect(field.readOnly).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('a paste into the read-only title rewrites and saves nothing', () => {
    const onTitlePaste = vi.fn().mockResolvedValue({ ok: true, title: 'x', sourceUrl: 'https://example.org/a' });
    draw({ task: task({ editing: editingFixture({ onTitlePaste }) }) });

    fireEvent.paste(screen.getByTestId('mine-row-title-42'));

    expect(onTitlePaste).not.toHaveBeenCalled();
  });

  it('Enter commits a rename and puts the title back to read-only', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;
    fireEvent.keyDown(field, { key: 'F2' });
    fireEvent.change(field, { target: { value: 'Ship the annual report' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('title', 'Ship the annual report', 'Ship the quarterly report'));
    expect((screen.getByTestId('mine-row-title-42') as HTMLInputElement).readOnly).toBe(true);
  });

  it('sends nothing on a blur with no change', () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    fireEvent.blur(screen.getByTestId('mine-row-title-42'));

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('restores the previous title and flashes the row red when the server refuses', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: false, error: 'Someone else changed this.' });

    draw({ task: task({ editing: editingFixture({ write: writeMock({ onUpdate }) }) }) });

    const field = screen.getByTestId('mine-row-title-42');

    fireEvent.change(field, { target: { value: 'A title nobody confirms' } });
    fireEvent.blur(field);

    await waitFor(() => {
      const restored = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

      expect(restored.value).toBe('Ship the quarterly report');
    });

    const row = screen.getByTestId('mine-row-row-42') as HTMLElement;

    expect(row.style.backgroundColor).toBe(rgb(light['brick-tint']));
  });

  it('flashes the row green on a successful save', async () => {
    draw({ task: task({ editing: editingFixture() }) });

    const field = screen.getByTestId('mine-row-title-42');

    fireEvent.change(field, { target: { value: 'A confirmed title' } });
    fireEvent.blur(field);

    await waitFor(() => {
      const row = screen.getByTestId('mine-row-row-42') as HTMLElement;

      expect(row.style.backgroundColor).toBe(rgb(light['forest-tint']));
    });
  });
});

describe('the priority picker', () => {
  it('seeds from editing.priorityValue and posts the pressed option via onUpdate("priority", …)', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ priorityValue: 'medium', write: writeMock({ onUpdate }) }) }) });

    const cell = screen.getByTestId('mine-row-cell-priority-42');

    expect(cell.textContent).toContain('Medium');

    fireEvent.click(screen.getByTestId('mine-row-cell-priority-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-priority-42-picker-option-urgent'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('priority', 'urgent', 'medium'));
  });
});

describe('the due date field', () => {
  it('seeds from editing.dueValue as raw Y-m-d text, not a formatted word', () => {
    draw({ task: task({ editing: editingFixture({ dueValue: '2026-09-15' }) }) });

    const field = screen.getByTestId('mine-row-cell-due-42-input') as HTMLInputElement;

    expect(field.value).toBe('2026-09-15');
  });

  it('THE WORDS ARE THE CONTROL — formatDue()’s phrase is the button, never a caption beside a raw box (date-field.blade.php’s own first line)', () => {
    draw({ task: task({ editing: editingFixture({ dueValue: '2026-09-15' }) }) });

    expect(screen.getByTestId('mine-row-cell-due-42-open').textContent).toBe('said:2026-09-15');
  });

  it('draws the picker CLOSED but MOUNTED — an element that is display:none until the same tick cannot take focus in Safari (date-field.blade.php:67-69)', () => {
    draw({ task: task({ editing: editingFixture({ dueValue: '2026-09-15' }) }) });

    const field = screen.getByTestId('mine-row-cell-due-42-input');

    expect(field.getAttribute('data-open')).toBe('0');
    expect(screen.getByTestId('mine-row-cell-due-42-open')).toBeTruthy();
  });

  it('pressing the words opens the picker and takes the label away — .tasks-date.is-editing .tasks-date-label { display: none }', () => {
    draw({ task: task({ editing: editingFixture({ dueValue: '2026-09-15' }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-due-42-open'));

    expect(screen.getByTestId('mine-row-cell-due-42-input').getAttribute('data-open')).toBe('1');
    expect(screen.queryByTestId('mine-row-cell-due-42-open')).toBeNull();
  });

  it('paints a LATE date brick and bold, asked of the value ON SCREEN rather than of the wire’s own chip', () => {
    const { unmount } = draw({ task: task({ editing: editingFixture({ dueValue: '2026-08-01' }) }) });

    expect((screen.getByTestId('mine-row-cell-due-42-open').firstElementChild as HTMLElement).style.color).toBe(rgb(light.brick));

    unmount();
    draw({ task: task({ editing: editingFixture({ dueValue: '2026-12-01' }) }) });

    expect((screen.getByTestId('mine-row-cell-due-42-open').firstElementChild as HTMLElement).style.color).not.toBe(rgb(light.brick));
  });

  it('a FINISHED task with a past date is finished, not owed — date-field.js:44’s own rule', () => {
    draw({ task: task({ done: true, editing: editingFixture({ dueValue: '2026-08-01' }) }) });

    expect((screen.getByTestId('mine-row-cell-due-42-open').firstElementChild as HTMLElement).style.color).not.toBe(rgb(light.brick));
  });

  it('an empty cell invites a date rather than saying nothing — the outline calendar, and no clear button', () => {
    draw({ task: task({ editing: editingFixture({ dueValue: '' }) }) });

    expect(screen.queryByTestId('mine-row-cell-due-42-clear')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-due-42-open').querySelector('[data-testid="icon:far fa-calendar"]')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-due-42-open').getAttribute('title')).toBe('Add due date');
  });

  it('commits the chosen day on the date field’s own change, and closes the picker with it', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ dueValue: '', write: writeMock({ onUpdate }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-due-42-open'));

    const field = screen.getByTestId('mine-row-cell-due-42-input');

    fireEvent.change(field, { target: { value: '2026-10-01' } });

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('due_date', '2026-10-01', ''));
    expect(screen.getByTestId('mine-row-cell-due-42-input').getAttribute('data-open')).toBe('0');
  });

  it('the clear button sends an empty string immediately, no blur needed', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ dueValue: '2026-09-15', write: writeMock({ onUpdate }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-due-42-clear'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('due_date', '', '2026-09-15'));
  });
});

describe('the assignee picker', () => {
  it('is drawn on any row this reader may edit', () => {
    draw({ task: task({ editing: editingFixture() }) });

    expect(screen.getByTestId('mine-row-cell-assignee-42-picker')).toBeTruthy();
  });

  it('REGRESSION — a row on ANOTHER board is still reassignable: list-row.blade.php:580 gates the <select> on $canEdit alone, and the options are what a foreign board changes', () => {
    draw({ task: task({ assignee: { name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } }, editing: editingFixture({ assigneeOptions: [] }) }) });

    expect(screen.getByTestId('mine-row-cell-assignee-42-picker')).toBeTruthy();
  });

  it('asks the row’s own board for its people the first time the menu opens, and never on a row that owns the page’s pickers', () => {
    const onAssigneeMenu = vi.fn();

    const { unmount } = draw({ task: task({ editing: editingFixture({ onAssigneeMenu }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));

    expect(onAssigneeMenu).toHaveBeenCalledTimes(1);

    // Closing and reopening asks again — the CACHE is the caller's
    // (`assignee-pick.js` keeps the promise per space); this component only
    // reports the moment.
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));

    expect(onAssigneeMenu).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('posts the picked id via onAssign, with no base', async () => {
    const onAssign = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ write: writeMock({ onAssign }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-option-5'));

    await waitFor(() => expect(onAssign).toHaveBeenCalledWith(5));
  });

  it('posts null when the reader picks Unassigned', async () => {
    const onAssign = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ assignedTo: 5, write: writeMock({ onAssign }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-option-'));

    await waitFor(() => expect(onAssign).toHaveBeenCalledWith(null));
  });
});

describe('the section picker — moves into the tools cluster, replacing the static fact chip', () => {
  // ⚠️ ON EVERY EDITABLE ROW, `ownsPickers` HAVING GONE — a place is
  // `mine_links` now and files a task from any board into one of the reader's
  // own sections. `MineRowEditing.sectionOptions` carries the argument.
  it('is drawn instead of the static chip on any editable row', () => {
    draw({ task: task({ sectionName: 'Marketing pipeline', editing: editingFixture() }) });

    expect(screen.getByTestId('mine-row-section-pick-42')).toBeTruthy();
    // ⚠️ BY THE STATIC CHIP'S OWN ROLE, NOT BY THE GLYPH'S ABSENCE — the
    // editable trigger draws `fa-layer-group` too now (`list-row.blade.php:479`
    // and `:428` are one icon under two conditions), so only the role tells
    // the fact chip and the picker apart. See the twin in
    // `MineListRow.chrome.test.tsx`.
    expect(screen.queryByRole('img', { name: /Sections/ })).toBeNull();
  });

  it('falls back to the static chip on a row this reader may not edit', () => {
    draw({ task: task({ sectionName: 'Marketing pipeline', editing: undefined }) });

    const chip = screen.getByTestId('mine-row-section-pick-42');

    expect(chip.getAttribute('role')).toBe('img');
  });

  it('posts the picked section via onMove, with at:"end" left to the hook and no base', async () => {
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: false });

    draw({ task: task({ editing: editingFixture({ write: writeMock({ onMove }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-10'));

    await waitFor(() => expect(onMove).toHaveBeenCalledWith(10));
  });

  it('DEFECT GUARD — a move that completes the task ticks the row’s own checkbox, the exact thing list-inline.js:759 used to throw away', async () => {
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: true });

    draw({ task: task({ done: false, canEdit: true, kind: 'task', editing: editingFixture({ write: writeMock({ onMove }) }) }) });

    expect(screen.queryByTestId('icon:fas fa-check')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-11'));

    await waitFor(() => expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy());
  });

  it('DEFECT GUARD, the reverse — moving OUT of a done section un-ticks the row', async () => {
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: false });

    draw({ task: task({ done: true, canEdit: true, kind: 'task', editing: editingFixture({ write: writeMock({ onMove }) }) }) });

    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-10'));

    await waitFor(() => expect(screen.queryByTestId('icon:fas fa-check')).toBeNull());
  });
});

describe('the label menu', () => {
  it('replaces the plain chip list, drawing the row’s own vocabulary on any editable row — label-cell.blade.php’s own rule', () => {
    draw({ task: task({ editing: editingFixture() }) });

    expect(screen.getByTestId('mine-row-cell-label-42-menu')).toBeTruthy();
  });

  it('posts the whole new set via onLabels', async () => {
    const onLabels = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ labelIds: [1], write: writeMock({ onLabels }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-trigger'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-option-2'));

    await waitFor(() => expect(onLabels).toHaveBeenCalledWith([1, 2]));
  });

  // ⚠️ THE UNION, AND THE ROW DOES NOT KNOW THERE ARE TWO ENDPOINTS.
  // `editing.labelIds` carries board ids and the reader's own together; which
  // vocabulary each one resolves in is what decides whether its chip is
  // ringed, and `useMineRowEdit.ts` splits the array on the way out.
  it('draws the reader’s own labels ringed beside the board’s, from the one labelIds set', () => {
    draw({
      task: task({
        editing: editingFixture({
          labelIds: [1, 90],
          mineLabelOptions: [{ id: 90, name: 'Errands', color: '#7c5cff' }],
        }),
      }),
    });

    expect(screen.getByTestId('mine-row-cell-label-42-menu-chip-1')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-label-42-menu-mine-chip-90')).toBeTruthy();
  });

  it('posts the union when a personal label is added, keeping the board half', async () => {
    const onLabels = vi.fn().mockResolvedValue({ ok: true });

    draw({
      task: task({
        editing: editingFixture({
          labelIds: [1],
          mineLabelOptions: [{ id: 90, name: 'Errands', color: '#7c5cff' }],
          write: writeMock({ onLabels }),
        }),
      }),
    });

    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-trigger'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-option-90'));

    await waitFor(() => expect(onLabels).toHaveBeenCalledWith([1, 90]));
  });

  it('DEFECT GUARD — a label save flashes the row exactly like every other edit, which list-fields.js never did before 2026-09-09', async () => {
    draw({ task: task({ editing: editingFixture() }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-trigger'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-option-1'));

    await waitFor(() => {
      const row = screen.getByTestId('mine-row-row-42') as HTMLElement;

      expect(row.style.backgroundColor).toBe(rgb(light['forest-tint']));
    });
  });
});

describe('a board’s own custom fields', () => {
  it('draws a checkbox for a checkbox-type field, seeded from its raw "1"/"" answer', () => {
    draw({
      task: task({
        editing: editingFixture({ fields: [{ key: 'field.9', fieldId: 9, type: 'checkbox', value: '1', label: 'Reviewed' }] }),
      }),
    });

    expect(screen.getByTestId('mine-row-cell-field.9-42-checkbox').getAttribute('aria-checked')).toBe('true');
  });

  it('toggles the checkbox immediately (no blur needed) via onField, sending "1" then ""', async () => {
    const onField = vi.fn().mockResolvedValue({ ok: true });

    draw({
      task: task({
        editing: editingFixture({
          fields: [{ key: 'field.9', fieldId: 9, type: 'checkbox', value: '', label: 'Reviewed' }],
          write: writeMock({ onField }),
        }),
      }),
    });

    fireEvent.click(screen.getByTestId('mine-row-cell-field.9-42-checkbox'));

    await waitFor(() => expect(onField).toHaveBeenCalledWith(9, '1'));
  });

  it('DEFECT GUARD — a custom-field save flashes the row exactly like every other edit', async () => {
    draw({
      task: task({
        editing: editingFixture({ fields: [{ key: 'field.9', fieldId: 9, type: 'checkbox', value: '', label: 'Reviewed' }] }),
      }),
    });

    fireEvent.click(screen.getByTestId('mine-row-cell-field.9-42-checkbox'));

    await waitFor(() => {
      const row = screen.getByTestId('mine-row-row-42') as HTMLElement;

      expect(row.style.backgroundColor).toBe(rgb(light['forest-tint']));
    });
  });

  it('writes back the endpoint’s own normalised answer, not the typed one — "1,5" saved as "1.5"', async () => {
    const onField = vi.fn().mockResolvedValue({ ok: true, value: '1.5' });

    draw({
      task: task({
        editing: editingFixture({
          fields: [{ key: 'field.9', fieldId: 9, type: 'number', value: '', label: 'Budget' }],
          write: writeMock({ onField }),
        }),
      }),
    });

    const field = screen.getByTestId('mine-row-cell-field.9-42-input');

    fireEvent.change(field, { target: { value: '1,5' } });
    fireEvent.blur(field);

    await waitFor(() => {
      const restored = screen.getByTestId('mine-row-cell-field.9-42-input') as HTMLInputElement;

      expect(restored.value).toBe('1.5');
    });
  });

  it('draws a picker with a swatch for a select-type field’s coloured choice', () => {
    draw({
      task: task({
        editing: editingFixture({
          fields: [
            {
              key: 'field.9',
              fieldId: 9,
              type: 'select',
              value: 'todo',
              label: 'Stage',
              choices: [{ value: 'todo', label: 'To do', color: '#94a3b8' }],
            },
          ],
        }),
      }),
    });

    expect(screen.getByTestId('mine-row-cell-field.9-42-picker-control').textContent).toContain('To do');
  });

  it('reverts to the previous answer and flashes red when the server refuses', async () => {
    const onField = vi.fn().mockResolvedValue({ ok: false, error: 'That field no longer exists.' });

    draw({
      task: task({
        editing: editingFixture({
          fields: [{ key: 'field.9', fieldId: 9, type: 'text', value: 'Q3', label: 'Milestone' }],
          write: writeMock({ onField }),
        }),
      }),
    });

    const field = screen.getByTestId('mine-row-cell-field.9-42-input');

    fireEvent.change(field, { target: { value: 'Q4' } });
    fireEvent.blur(field);

    await waitFor(() => {
      const restored = screen.getByTestId('mine-row-cell-field.9-42-input') as HTMLInputElement;

      expect(restored.value).toBe('Q3');
    });

    const row = screen.getByTestId('mine-row-row-42') as HTMLElement;

    expect(row.style.backgroundColor).toBe(rgb(light['brick-tint']));
  });
});

describe('a child row', () => {
  it('carries the identical edit machinery as its parent — title, priority and labels all commit', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({
      task: task({
        children: [
          {
            id: 100,
            title: 'A sub-task',
            done: false,
            canEdit: true,
            kind: 'task',
            labels: [],
            assignee: null,
            due: null,
            priority: null,
            visibility: { ownBoard: true, label: 'Personal task' },
            workspaceName: null,
            fields: [],
            blockedCount: 0,
            blockedTooltip: 'Not blocked',
            nestedCount: null,
            editing: editingFixture({ write: writeMock({ onUpdate }) }),
          },
        ],
      }),
    });

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    const field = screen.getByTestId('mine-row-child-title-100');

    fireEvent.change(field, { target: { value: 'A renamed sub-task' } });
    fireEvent.blur(field);

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('title', 'A renamed sub-task', 'A sub-task'));
  });
});

// ─────────────────────────────────────────────────────────────────────────
// THE SEVEN PARITY REGRESSIONS — one describe each, every one written against
// the vanilla behaviour it restores rather than against what this file used
// to do.
// ─────────────────────────────────────────────────────────────────────────

/** Rename the title box and blur it — the one gesture that reaches `/update`. */
async function renameTo(next: string): Promise<void> {
  const field = screen.getByTestId('mine-row-title-42');

  fireEvent.change(field, { target: { value: next } });
  fireEvent.blur(field);

  await waitFor(() => expect((field as HTMLInputElement).value).toBe(next));
}

describe('1 — a queued write says it is still on this machine', () => {
  it('tells the host when the answer is `queued`, so the marker can go on every element drawing this task', async () => {
    const onQueued = vi.fn();
    const onUpdate = vi.fn().mockResolvedValue({ ok: true, queued: true });

    draw({ task: task({ editing: editingFixture({ onQueued, write: writeMock({ onUpdate }) }) }) });

    await renameTo('Held on this laptop');

    await waitFor(() => expect(onQueued).toHaveBeenCalledTimes(1));
  });

  it('says nothing at all for a write that really landed — the marker IS the difference', async () => {
    const onQueued = vi.fn();
    const onSaved = vi.fn();
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw({ task: task({ editing: editingFixture({ onQueued, onSaved, write: writeMock({ onUpdate }) }) }) });

    await renameTo('Saved for real');

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onQueued).not.toHaveBeenCalled();
  });

  it('omits row-level sync markers when the host supplies no pending label', () => {
    const { unmount } = draw({ task: task({ pending: true }) });
    const row = screen.getByTestId('mine-row-row-42');

    expect(row.style.outlineStyle).toBe('');
    expect(screen.queryByTestId('mine-row-pending-42')).toBeNull();

    unmount();
    draw({ task: task({ pending: false }) });

    expect(screen.getByTestId('mine-row-row-42').style.outlineStyle).toBe('');
  });
});

describe('3 — a refusal says why', () => {
  it('raises the server’s own message, never a generic one', async () => {
    const onRefused = vi.fn();
    const onUpdate = vi.fn().mockResolvedValue({ ok: false, error: 'Somebody else changed this.' });

    draw({ task: task({ editing: editingFixture({ onRefused, write: writeMock({ onUpdate }) }) }) });

    await renameTo('A rename nobody may make');

    await waitFor(() => expect(onRefused).toHaveBeenCalledWith('Somebody else changed this.'));
  });

  it('passes null where the server said nothing — the container owns the fallback word, because Tier A cannot translate', async () => {
    const onRefused = vi.fn();
    const onAssign = vi.fn().mockResolvedValue({ ok: false });

    draw({ task: task({ editing: editingFixture({ onRefused, write: writeMock({ onAssign }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-option-5'));

    await waitFor(() => expect(onRefused).toHaveBeenCalledWith(null));
  });

  it('says nothing on a write that landed', async () => {
    const onRefused = vi.fn();
    const onSaved = vi.fn();

    draw({ task: task({ editing: editingFixture({ onRefused, onSaved }) }) });

    await renameTo('A rename that lands');

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onRefused).not.toHaveBeenCalled();
  });
});

describe('4 — pasting a URL into a title', () => {
  it('hands the real ClipboardEvent and the row’s own base to the container, and applies what it settles as', async () => {
    const onTitlePaste = vi
      .fn()
      .mockResolvedValue({ ok: true, title: 'Example — a page', sourceUrl: 'https://example.org/stored' });
    const onSaved = vi.fn();

    draw({
      task: task({ title: 'The old name', editing: editingFixture({ onTitlePaste, onSaved }) }),
      renderSourceLink: (url) => (
        <a data-testid="source-link" href={url}>
          link
        </a>
      ),
    });

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-42'));

    await waitFor(() => expect(onTitlePaste).toHaveBeenCalledTimes(1));
    expect(onTitlePaste.mock.calls[0][1]).toBe('The old name');

    // The glyph grows without a reload — `paintSource()`'s own reason for
    // existing, done in state because a React row is not Blade's markup.
    await waitFor(() => expect(screen.getByTestId('source-link').getAttribute('href')).toBe('https://example.org/stored'));
    expect(onSaved).toHaveBeenCalledWith({ fact: 'title' });
  });

  it('does nothing at all when the container answers null — no flash, no glyph, no re-place', async () => {
    const onTitlePaste = vi.fn().mockResolvedValue(null);
    const onSaved = vi.fn();

    draw({
      task: task({ editing: editingFixture({ onTitlePaste, onSaved }) }),
      renderSourceLink: (url) => <a data-testid="source-link" href={url} />,
    });

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-42'));

    await waitFor(() => expect(onTitlePaste).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('source-link')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('keeps the caret in the box a reader is standing in — a successful paste must not remount the field under them', async () => {
    const onTitlePaste = vi
      .fn()
      .mockResolvedValue({ ok: true, title: 'Example — a page', sourceUrl: 'https://example.org/a' });

    draw({ task: task({ title: 'The old name', editing: editingFixture({ onTitlePaste }) }) });

    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    field.focus();
    expect(document.activeElement).toBe(field);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(field, { key: 'F2' });
    fireEvent.paste(field);

    await waitFor(() => expect(onTitlePaste).toHaveBeenCalledTimes(1));
    // The SAME node, still focused: `MineEditableText`'s `resetToken` is what
    // keeps a value change from remounting the box — see its own docblock.
    await waitFor(() => expect(screen.getByTestId('mine-row-title-42')).toBe(field));
    expect(document.activeElement).toBe(field);
  });

  it('a refused paste puts the row’s own title back and says why', async () => {
    const onTitlePaste = vi
      .fn()
      .mockResolvedValue({ ok: false, title: 'Example — a page', sourceUrl: null, error: 'That address is not allowed.' });
    const onRefused = vi.fn();

    draw({ task: task({ title: 'The old name', editing: editingFixture({ onTitlePaste, onRefused }) }) });

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-42'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-42'));

    await waitFor(() => expect(onRefused).toHaveBeenCalledWith('That address is not allowed.'));
    expect((screen.getByTestId('mine-row-title-42') as HTMLInputElement).value).toBe('The old name');
  });
});

describe('5 — an edited row reports the fact it moved', () => {
  it('names the sort/grouping key for every field, so the container can decide alone', async () => {
    const onSaved = vi.fn();

    draw({
      task: task({
        editing: editingFixture({
          onSaved,
          fields: [{ key: 'field.9', fieldId: 9, type: 'text', value: '', label: 'Stage' }],
        }),
      }),
    });

    await renameTo('A new name');
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'title' }));

    fireEvent.click(screen.getByTestId('mine-row-cell-priority-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-priority-42-picker-option-urgent'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'priority' }));

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-42-picker-option-5'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'assignee' }));

    fireEvent.click(screen.getByTestId('mine-row-cell-due-42-open'));
    fireEvent.change(screen.getByTestId('mine-row-cell-due-42-input'), { target: { value: '2026-11-02' } });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'due' }));

    const field = screen.getByTestId('mine-row-cell-field.9-42-input');

    fireEvent.change(field, { target: { value: 'In review' } });
    fireEvent.blur(field);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'field.9' }));
  });

  it('reports nothing at all when the write was refused — a row that did not move must not cost a round trip', async () => {
    const onSaved = vi.fn();
    const onUpdate = vi.fn().mockResolvedValue({ ok: false, error: 'No.' });

    draw({ task: task({ editing: editingFixture({ onSaved, write: writeMock({ onUpdate }) }) }) });

    await renameTo('A refused rename');

    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('6 — a section move reports the completion bit with it', () => {
  it('carries `completionMoved` when the target section completes the task', async () => {
    const onSaved = vi.fn();
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: true });

    draw({ task: task({ editing: editingFixture({ onSaved, write: writeMock({ onMove }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-11'));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'section', completionMoved: true }));
  });

  it('carries it in the REVERSE direction too — a live section un-completing a done row (`body.completed || row.is-done`)', async () => {
    const onSaved = vi.fn();
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: false });

    draw({ task: task({ done: true, editing: editingFixture({ sectionId: 11, onSaved, write: writeMock({ onMove }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-10'));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'section', completionMoved: true }));
  });

  it('carries `false` where completion is not involved either way — the flash-only branch', async () => {
    const onSaved = vi.fn();
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: false });

    draw({ task: task({ editing: editingFixture({ onSaved, write: writeMock({ onMove }) }) }) });

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-10'));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ fact: 'section', completionMoved: false }));
  });
});

describe('7 — the fold is the host’s when the host asks for it', () => {
  const child = {
    id: 100,
    title: 'A sub-task',
    done: false,
    canEdit: true,
    kind: 'task' as const,
    labels: [],
    assignee: null,
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Personal task' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: 'Not blocked',
    nestedCount: null,
  };

  it('draws the branch open from the prop and never toggles on its own — the press only reports', () => {
    const onToggleExpanded = vi.fn();

    draw({ task: task({ children: [child], expanded: true, onToggleExpanded }) });

    expect(screen.getByTestId('mine-row-children-42')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
    // Still open: the HOST decides, which is what survives the window
    // unmounting this row.
    expect(screen.getByTestId('mine-row-children-42')).toBeTruthy();
  });

  it('says whether it is expanded to a screen reader', () => {
    draw({ task: task({ children: [child], expanded: true, onToggleExpanded: vi.fn() }) });

    expect(screen.getByTestId('mine-row-twisty-42').getAttribute('aria-expanded')).toBe('true');
  });

  it('falls back to its own state when no host owns it — every fixture that predates the hoist', () => {
    draw({ task: task({ children: [child] }) });

    expect(screen.queryByTestId('mine-row-children-42')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.getByTestId('mine-row-children-42')).toBeTruthy();
  });
});

describe('adding a collaborator', () => {
  it('reveals the + button, calls onCollaboratorMenu on open, and commits adding a collaborator via onAddCollaborator', async () => {
    const onAddCollaborator = vi.fn().mockResolvedValue({ ok: true });
    const onCollaboratorMenu = vi.fn();
    const write = writeMock({ onAddCollaborator });
    const editing = editingFixture({
      write,
      canAddCollaborators: true,
      onCollaboratorMenu,
      collaboratorOptions: [
        { value: '5', label: 'Marta Reyes' },
        { value: '6', label: 'Alex Chen' },
      ],
    });

    draw({
      task: task({
        editing,
        collaborators: [{ id: 5, name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } }],
      }),
      pointerIsCoarse: true,
    });

    const cell = screen.getByTestId('mine-row-cell-collaborators-42');
    expect(cell).toBeTruthy();
    expect(cell.textContent).toContain('MR');

    // The add collaborator picker trigger
    const addTrigger = screen.getByTestId('mine-row-cell-collaborators-42-picker-control');
    expect(addTrigger).toBeTruthy();

    fireEvent.click(addTrigger);
    expect(onCollaboratorMenu).toHaveBeenCalledTimes(1);

    // Option for Alex Chen (id 6) should be offered since Marta Reyes (id 5) is already a collaborator
    const alexOption = screen.getByTestId('mine-row-cell-collaborators-42-picker-option-6');
    expect(alexOption).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-picker-option-5')).toBeNull();

    fireEvent.click(alexOption);

    expect(onAddCollaborator).toHaveBeenCalledWith(6);
  });

  it('does not render the + button when canAddCollaborators is false or absent', () => {
    const editing = editingFixture({
      canAddCollaborators: false,
      collaboratorOptions: [
        { value: '5', label: 'Marta Reyes' },
        { value: '6', label: 'Alex Chen' },
      ],
    });

    draw({
      task: task({
        editing,
        collaborators: [{ id: 5, name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } }],
      }),
      pointerIsCoarse: true,
    });

    const cell = screen.getByTestId('mine-row-cell-collaborators-42');
    expect(cell).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-picker-control')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-collaborators-42-info')).toBeTruthy();
  });

  it('draws the discs and no personal-only notice when the host offers no add at all (absent)', () => {
    draw({
      task: task({
        editing: editingFixture({}),
        collaborators: [{ id: 5, name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } }],
      }),
      pointerIsCoarse: true,
    });

    expect(screen.getByTestId('mine-row-cell-collaborators-42').textContent).toContain('MR');
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-picker-control')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-info')).toBeNull();
  });

  it('excludes the current task assignee from offered collaborator options', async () => {
    const editing = editingFixture({
      canAddCollaborators: true,
      assignedTo: 7,
      collaboratorOptions: [
        { value: '5', label: 'Marta Reyes' },
        { value: '6', label: 'Alex Chen' },
        { value: '7', label: 'David Kim' },
      ],
    });

    draw({
      task: task({
        editing,
        // The assignee's id lives on `editing.assignedTo` (set just above) and
        // nowhere else — a row carries `assignee: { name, avatar }`, which has
        // no id. `assignedTo` here was a key `MineListRowTask` never declared.
        collaborators: [{ id: 5, name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } }],
      }),
      pointerIsCoarse: true,
    });

    const addTrigger = screen.getByTestId('mine-row-cell-collaborators-42-picker-control');
    fireEvent.click(addTrigger);

    expect(screen.getByTestId('mine-row-cell-collaborators-42-picker-option-6')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-picker-option-7')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-collaborators-42-picker-option-5')).toBeNull();
  });

  it('says when no colleagues are available in the space instead of showing an empty dropdown', async () => {
    const editing = editingFixture({
      canAddCollaborators: true,
      collaboratorOptions: [],
    });

    draw({
      task: task({
        editing,
        collaborators: [],
      }),
      pointerIsCoarse: true,
    });

    const addTrigger = screen.getByTestId('mine-row-cell-collaborators-42-picker-control');
    fireEvent.click(addTrigger);

    const emptyMsg = screen.getByTestId('mine-row-cell-collaborators-42-picker-empty');
    expect(emptyMsg).toBeTruthy();
    expect(emptyMsg.textContent).toBe('No colleagues available in this space');
  });
});


// ⚠️ PLAN B0b — a live redraw reaches the row BY VALUE. `ListHost.tsx`
// rebuilds `editing.labelIds` (and every other seed) on each render, so these
// rerenders pass FRESH objects throughout: an identity re-seed would fail the
// "keeps" tests, and the old seed-once row fails the "shows" ones.
describe('B0b — the row follows its props by value', () => {
  function redraw(view: ReturnType<typeof draw>, overrides: Partial<MineListRowTask>, editing: Partial<MineRowEditing>): void {
    view.rerender(<MineListRow {...defaultProps({ task: task({ ...overrides, editing: editingFixture(editing) }) })} />);
  }

  it('a rerender with equal values keeps a just-committed title the server has not answered yet', () => {
    const write = writeMock({ onUpdate: vi.fn(() => new Promise<never>(() => {})) });
    const view = draw({ task: task({ editing: editingFixture({ write }) }) });
    const field = screen.getByTestId('mine-row-title-42');

    fireEvent.change(field, { target: { value: 'Mine, in flight' } });
    fireEvent.blur(field);
    redraw(view, {}, { write });

    expect((screen.getByTestId('mine-row-title-42') as HTMLInputElement).value).toBe('Mine, in flight');
  });

  it('a just-saved label set survives a parent render still carrying the old labelIds', async () => {
    const write = writeMock();
    const view = draw({ task: task({ editing: editingFixture({ labelIds: [1], write }) }) });

    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-trigger'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-42-menu-option-2'));
    await waitFor(() => expect(write.onLabels).toHaveBeenCalledWith([1, 2]));

    redraw(view, {}, { labelIds: [1], write });

    expect(screen.getByTestId('mine-row-cell-label-42-menu-chip-2')).toBeTruthy();
  });

  it('a changed title, priority and label set from props show in the row', () => {
    const view = draw({ task: task({ editing: editingFixture({ labelIds: [1] }) }) });

    redraw(view, { title: 'A colleague renamed it' }, { priorityValue: 'urgent', labelIds: [2] });

    expect((screen.getByTestId('mine-row-title-42') as HTMLInputElement).value).toBe('A colleague renamed it');
    expect(screen.getByTestId('mine-row-cell-priority-42').textContent).toContain('Urgent');
    expect(screen.getByTestId('mine-row-cell-label-42-menu-chip-2')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-label-42-menu-chip-1')).toBeNull();
  });

  it('never overwrites a focused title box with unsaved typing — the blur saves the reader’s text over the colleague’s', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    const write = writeMock({ onUpdate });
    const view = draw({ task: task({ editing: editingFixture({ write }) }) });
    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    field.focus();
    fireEvent.change(field, { target: { value: 'What I am typing' } });
    redraw(view, { title: 'A colleague renamed it' }, { write });

    expect(screen.getByTestId('mine-row-title-42')).toBe(field);
    expect(field.value).toBe('What I am typing');

    fireEvent.blur(field);

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('title', 'What I am typing', 'A colleague renamed it'));
  });

  it('a focused box with no typing writes nothing back on blur, and then shows the colleague’s title', () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    const write = writeMock({ onUpdate });
    const view = draw({ task: task({ editing: editingFixture({ write }) }) });
    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    field.focus();
    redraw(view, { title: 'A colleague renamed it' }, { write });
    fireEvent.blur(field);

    expect(onUpdate).not.toHaveBeenCalled();
    expect((screen.getByTestId('mine-row-title-42') as HTMLInputElement).value).toBe('A colleague renamed it');
  });

  it('never overwrites a focused custom-field box with unsaved typing', async () => {
    const onField = vi.fn().mockResolvedValue({ ok: true });
    const write = writeMock({ onField });
    const fields = (value: string) => [{ key: 'field.9', fieldId: 9, type: 'text' as const, value, label: 'Stage' }];
    const view = draw({ task: task({ editing: editingFixture({ fields: fields('draft'), write }) }) });
    const field = screen.getByTestId('mine-row-cell-field.9-42-input') as HTMLInputElement;

    field.focus();
    fireEvent.change(field, { target: { value: 'mine' } });
    redraw(view, {}, { fields: fields('theirs'), write });

    expect(screen.getByTestId('mine-row-cell-field.9-42-input')).toBe(field);
    expect(field.value).toBe('mine');

    fireEvent.blur(field);

    await waitFor(() => expect(onField).toHaveBeenCalledWith(9, 'mine'));
  });

  it('a pasted address swapped for its page’s name is not written back as the raw address on blur', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    const onTitlePaste = vi.fn().mockResolvedValue({ ok: true, title: 'Example — a page', sourceUrl: 'https://example.org/a' });
    const view = draw({ task: task({ editing: editingFixture({ onTitlePaste, write: writeMock({ onUpdate }) }) }) });
    const field = screen.getByTestId('mine-row-title-42') as HTMLInputElement;

    field.focus();
    // The browser's own paste lands the raw address (an `input` event); the
    // swap to the name is written in script, which fires none.
    fireEvent.change(field, { target: { value: 'https://example.org/a' } });
    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(field, { key: 'F2' });
    fireEvent.paste(field);
    await waitFor(() => expect(onTitlePaste).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('mine-row-row-42').style.backgroundColor).toBe(rgb(light['forest-tint'])));
    field.value = 'Example — a page';
    fireEvent.blur(field);

    expect(onUpdate).not.toHaveBeenCalled();
    view.unmount();
  });

  // ⚠️ REVIEW OF ebff27a2 — a redraw whose query ran between two of the
  // reader's saves carries the EARLIER one; by value alone it would win.
  function titleBox(): HTMLInputElement {
    return screen.getByTestId('mine-row-title-42') as HTMLInputElement;
  }

  function save(text: string): void {
    fireEvent.change(titleBox(), { target: { value: text } });
    fireEvent.blur(titleBox());
  }

  it('a redraw carrying the reader’s earlier save, arriving while the later one is in flight, does not win', async () => {
    let land: (value: { ok: true }) => void = () => {};
    const onUpdate = vi.fn()
      .mockResolvedValueOnce({ ok: true })
      .mockImplementationOnce(() => new Promise((resolve) => { land = resolve; }));
    const write = writeMock({ onUpdate });
    const view = draw({ task: task({ title: 'A', editing: editingFixture({ write }) }) });

    save('B');
    await waitFor(() => expect(screen.getByTestId('mine-row-row-42').style.backgroundColor).toBe(rgb(light['forest-tint'])));
    save('C');
    redraw(view, { title: 'B' }, { write });
    land({ ok: true });
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    await Promise.resolve();

    expect(titleBox().value).toBe('C');
  });

  it('a redraw carrying the reader’s earlier save, arriving after the later one landed, does not win — and a colleague’s edit still does', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    const write = writeMock({ onUpdate });
    const view = draw({ task: task({ title: 'A', editing: editingFixture({ write }) }) });

    save('B');
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    save('C');
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    redraw(view, { title: 'B' }, { write });

    expect(titleBox().value).toBe('C');

    redraw(view, { title: 'C' }, { write });
    redraw(view, { title: 'A colleague renamed it' }, { write });

    expect(titleBox().value).toBe('A colleague renamed it');
  });

  it('typing back to the original text under a colleague’s redraw saves nothing, and the blur shows the colleague’s title', () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });
    const write = writeMock({ onUpdate });
    const view = draw({ task: task({ editing: editingFixture({ write }) }) });
    const field = titleBox();

    field.focus();
    fireEvent.change(field, { target: { value: 'Ship the quarterly report, maybe' } });
    redraw(view, { title: 'A colleague renamed it' }, { write });
    fireEvent.change(field, { target: { value: 'Ship the quarterly report' } });
    fireEvent.blur(field);

    expect(onUpdate).not.toHaveBeenCalled();
    expect(titleBox().value).toBe('A colleague renamed it');
  });

  it('a box remounted under the caret by a refused paste still follows a later redraw', async () => {
    const onTitlePaste = vi.fn().mockResolvedValue({ ok: false, error: null });
    const write = writeMock();
    const view = draw({ task: task({ editing: editingFixture({ onTitlePaste, write }) }) });
    const field = titleBox();

    field.focus();
    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(field, { key: 'F2' });
    fireEvent.paste(field);
    await waitFor(() => expect(titleBox()).not.toBe(field));
    redraw(view, { title: 'A colleague renamed it' }, { write, onTitlePaste });

    expect(titleBox().value).toBe('A colleague renamed it');
  });
});
