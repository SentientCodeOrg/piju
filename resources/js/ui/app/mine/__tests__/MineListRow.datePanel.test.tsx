/**
 * `MineListRow` — the second date seam, `MineRowEditing.renderDatePanelCell`.
 *
 * The Blade `/mine` did not open a native date input: `app-my-tasks-6.js:55-68`
 * loaded `schedule-cell.js`, which took the click in the CAPTURE phase and
 * opened the product's own two-tab schedule panel, so `date-field.js`'s
 * `showPicker()` never ran there (that page and both vanilla files are gone
 * since round 6, 2026-09-18). This file pins the Tier A half of putting
 * that back — WHICH cell is drawn, WHAT the host is handed, and the two things
 * the host hands back — without any of Tier B's own machinery, which is
 * `resources/js/web/app/mine/__tests__/MineDateCell.test.tsx`'s.
 *
 * ⚠️ THE OTHER PATH IS TESTED HERE TOO, IN ONE TEST, DELIBERATELY. The
 * portable seam (`renderDateInput`) is what a native host has and what every
 * fixture written before this one gets; `MineListRow.editing.test.tsx` is its
 * suite, and the one assertion below only proves the new member's ABSENCE
 * still reaches it.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../tokens';
import {
  MineListRow,
  type MineDatePanelCellOptions,
  type MineListRowProps,
  type MineListRowTask,
  type MineRowEdit,
  type MineRowEditing,
  type MineRowVocabulary,
} from '../MineListRow';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `MineListRow.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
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
  dueField: 'Due',
  addDueDate: 'Add due date',
  clearDate: 'Clear the date',
};

const COLUMNS: MineColumn[] = [
  { key: 'due', label: 'Due', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
];

function writeMock(overrides: Partial<MineRowEdit> = {}): MineRowEdit {
  return {
    onUpdate: vi.fn().mockResolvedValue({ ok: true }),
    onAssign: vi.fn().mockResolvedValue({ ok: true }),
    onMove: vi.fn().mockResolvedValue({ ok: true, completed: false }),
    onField: vi.fn().mockResolvedValue({ ok: true }),
    onLabels: vi.fn().mockResolvedValue({ ok: true }),
    onPasteLink: vi.fn().mockResolvedValue({ ok: true, title: 'A page', sourceUrl: 'https://example.org/a' }),
    ...overrides,
  };
}

/** Every options object the row handed the host during one test, in order. */
let handed: MineDatePanelCellOptions[] = [];

/**
 * The host's own cell, cut to nothing: two buttons that call the two callbacks
 * back. What Tier B really draws is `MineDateCell.tsx`'s `DateCell` over the
 * shared `SchedulePickerHost`, and its own suite is where that is proved.
 */
function panelCell(options: MineDatePanelCellOptions): React.ReactNode {
  handed.push(options);

  return (
    <div data-testid="panel-cell">
      <span data-testid="panel-said">{options.said}</span>
      <button type="button" data-testid="panel-clear" onClick={() => options.onClear()}>
        x
      </button>
      <button type="button" data-testid="panel-saved" onClick={() => options.onPanelSaved('2026-10-02')}>
        saved
      </button>
    </div>
  );
}

function editingFixture(overrides: Partial<MineRowEditing> = {}): MineRowEditing {
  return {
    priorityValue: 'medium',
    dueValue: '2026-09-15',
    assignedTo: null,
    sectionId: null,
    labelIds: [],
    fields: [],
    sectionOptions: [],
    assigneeOptions: [],
    labelOptions: [],
    formatDue: (value) => (value === '' ? '' : `said:${value}`),
    // A fixed "today" of 2026-09-10 — `date-field.js`'s own
    // `overdue(value, done, today)` shape, with no clock in it.
    isDueOverdue: (value, done) => !done && value !== '' && value < '2026-09-10',
    write: writeMock(),
    onAssigneeMenu: vi.fn(),
    onQueued: vi.fn(),
    onRefused: vi.fn(),
    onSaved: vi.fn(),
    onTitlePaste: vi.fn().mockResolvedValue(null),
    renderDateInput: (options) => (
      <input type="date" data-testid={options.testID} defaultValue={options.value} onChange={() => undefined} />
    ),
    renderDatePanelCell: panelCell,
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

function draw(editing: MineRowEditing, over: Partial<MineListRowTask> = {}) {
  handed = [];

  const props: MineListRowProps = {
    task: task({ editing, ...over }),
    columns: COLUMNS,
    vocabulary: VOCAB,
    icon,
    testID: 'mine-row',
  };

  return render(<MineListRow {...props} />);
}

/** The options the row handed the host on its LAST render. */
function latest(): MineDatePanelCellOptions {
  expect(handed.length).toBeGreaterThan(0);

  return handed[handed.length - 1];
}

describe('which cell is drawn', () => {
  it('draws the host’s cell and none of its own — no words, no date input, no ✕', () => {
    draw(editingFixture());

    expect(screen.getByTestId('panel-cell')).toBeTruthy();
    // The three things `MineDueCell` draws on the portable path.
    expect(screen.queryByTestId('mine-row-cell-due-42-open')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-due-42-input')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-due-42-clear')).toBeNull();
  });

  it('keeps the gridcell — the column is still Tier A’s — and hands the id to the host', () => {
    // ⚠️ THE `testID` MOVED INSIDE, and it had to. The host's node is handed
    // the same id (`-open`, `-said` and `-clear` are derived from it), and two
    // nodes wearing one id make `getByTestId` THROW rather than fail a
    // comparison — every test that reached for an editable due cell would
    // have died on the ambiguity, not on the assertion. Found by review,
    // 2026-09-10.
    const { container } = draw(editingFixture());

    const cell = container.querySelector('[role="gridcell"]');

    expect(cell).toBeTruthy();
    expect(cell?.getAttribute('data-testid')).toBeNull();
    expect(cell?.querySelector('[data-testid="panel-cell"]')).toBeTruthy();
  });

  it('is unchanged when the host offers no panel — the portable path is the default', () => {
    draw(editingFixture({ renderDatePanelCell: undefined }));

    expect(screen.queryByTestId('panel-cell')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-due-42-open')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-due-42-input')).toBeTruthy();
  });
});

describe('what the host is handed', () => {
  it('carries the raw day, the finished words and the labels — nothing for it to recompute', () => {
    draw(editingFixture({ dueValue: '2026-09-15' }));

    expect(latest().value).toBe('2026-09-15');
    expect(latest().said).toBe('said:2026-09-15');
    expect(latest().accessibilityLabel).toBe('Due');
    expect(latest().addLabel).toBe('Add due date');
    expect(latest().clearLabel).toBe('Clear the date');
    expect(latest().testID).toBe('mine-row-cell-due-42');
  });

  it('says a past day is late, and says it about the value on screen', () => {
    draw(editingFixture({ dueValue: '2026-08-01' }));

    expect(latest().overdue).toBe(true);
    expect(latest().done).toBe(false);
  });

  it('never calls a finished task late — the row’s own live completion state rides with it', () => {
    draw(editingFixture({ dueValue: '2026-08-01' }), { done: true });

    expect(latest().overdue).toBe(false);
    expect(latest().done).toBe(true);
  });

  it('hands an empty day as `` and empty words, not as a formatted nothing', () => {
    draw(editingFixture({ dueValue: '' }));

    expect(latest().value).toBe('');
    expect(latest().said).toBe('');
  });
});

describe('the ✕', () => {
  it('goes through this row’s own inline write, exactly as it did before the panel existed', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw(editingFixture({ dueValue: '2026-09-15', write: writeMock({ onUpdate }) }));

    fireEvent.click(screen.getByTestId('panel-clear'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('due_date', '', '2026-09-15'));
  });

  it('empties the cell optimistically, so the words go the moment it is pressed', async () => {
    draw(editingFixture({ dueValue: '2026-09-15' }));

    fireEvent.click(screen.getByTestId('panel-clear'));

    await waitFor(() => expect(latest().value).toBe(''));
    expect(latest().said).toBe('');
  });
});

describe('a day the panel wrote itself', () => {
  it('lands on the cell, because this row re-seeds from props never', async () => {
    draw(editingFixture({ dueValue: '2026-09-15' }));

    fireEvent.click(screen.getByTestId('panel-saved'));

    await waitFor(() => expect(latest().value).toBe('2026-10-02'));
    expect(screen.getByTestId('panel-said').textContent).toBe('said:2026-10-02');
  });

  it('flashes the row green and asks the host to re-place it — `inline.flash` and `inline.resort`', async () => {
    const onSaved = vi.fn();

    draw(editingFixture({ dueValue: '2026-09-15', onSaved }));

    fireEvent.click(screen.getByTestId('panel-saved'));

    await waitFor(() => {
      expect(screen.getByTestId('mine-row-row-42').style.backgroundColor).toBe(rgb(light['forest-tint']));
    });
    expect(onSaved).toHaveBeenCalledWith({ fact: 'due' });
  });

  it('sends nothing — the save has already landed', async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true });

    draw(editingFixture({ dueValue: '2026-09-15', write: writeMock({ onUpdate }) }));

    fireEvent.click(screen.getByTestId('panel-saved'));

    await waitFor(() => expect(latest().value).toBe('2026-10-02'));
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
