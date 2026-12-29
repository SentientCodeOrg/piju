/**
 * `MineListRow` — stage 2b round 2's own row CHROME: the DOM contract batch A
 * and batch E read (`taskRowDataSet`), the tools cluster (`open` + `⋯` +
 * the moved section picker), the real grip, the row's own hover/focus, and
 * the four colour/shape corrections the exploration report found. Kept apart
 * from `MineListRow.test.tsx` (stage-1 read-only) and `MineListRow.editing
 * .test.tsx` (stage-2b's own field-by-field editing) so none of the three
 * has to carry another's fixtures — the same split those two already keep.
 *
 * ⚠️ NO TEST HERE ASSERTS ON HIT-TESTING OR STACKING, jsdom computes neither
 * — `MineListRow.test.tsx`'s own warning, still true. Every assertion below
 * reads an attribute, `textContent`, or `.style`/`getComputedStyle` directly.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { computeAccessibleDescription, computeAccessibleName } from 'dom-accessibility-api';

import { light } from '../../../../tokens';
import {
  MINE_ROW_GLYPHS,
  MineListRow,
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
  dragHint: 'Drag to reorder',
  openTaskDetails: 'Open task details',
  rowMenu: 'More actions',
};

const COLUMNS: MineColumn[] = [];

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
    ],
    assigneeOptions: [],
    labelOptions: [],
    formatDue: (value) => value,
    isDueOverdue: () => false,
    write: writeMock(),
    onAssigneeMenu: vi.fn(),
    onQueued: vi.fn(),
    onRefused: vi.fn(),
    onSaved: vi.fn(),
    onTitlePaste: vi.fn().mockResolvedValue(null),
    renderDateInput: (options) => <input type="date" data-testid={options.testID} defaultValue={options.value} onChange={() => undefined} />,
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

function draw(overrides: Partial<MineListRowProps> = {}) {
  const props: MineListRowProps = {
    task: task(),
    columns: COLUMNS,
    vocabulary: VOCAB,
    icon,
    testID: 'mine-row',
    ...overrides,
  };

  return render(<MineListRow {...props} />);
}

describe('the row DOM contract — taskRowDataSet', () => {
  it('always carries taskRow, taskId, done and canEdit, whatever else is set', () => {
    draw({ task: task({ id: 7, canEdit: false, done: true }) });

    const row = screen.getByTestId('mine-row-row-7');

    expect(row.getAttribute('data-task-row')).toBe('');
    expect(row.getAttribute('data-task-id')).toBe('7');
    expect(row.getAttribute('data-done')).toBe('1');
    expect(row.getAttribute('data-can-edit')).toBe('0');
  });

  it('reads data-done off the LIVE completion state, not the wire’s static done — a section move can flip it mid-session', async () => {
    const onMove = vi.fn().mockResolvedValue({ ok: true, completed: true });

    draw({ task: task({ done: false, editing: editingFixture({ write: writeMock({ onMove }) }) }) });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-done')).toBe('0');

    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-42-option-10'));

    await waitFor(() => expect(screen.getByTestId('mine-row-row-42').getAttribute('data-done')).toBe('1'));
  });

  it('falls back data-task-type to the required kind field when the new taskType prop is absent', () => {
    draw({ task: task({ kind: 'milestone' }) });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-task-type')).toBe('milestone');
  });

  it('prefers an explicit taskType over kind when both are given', () => {
    draw({ task: task({ kind: 'task', taskType: 'approval' }) });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-task-type')).toBe('approval');
  });

  it('always states data-depth, 0 by default for a top-level row', () => {
    draw({ task: task() });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-depth')).toBe('0');
  });

  it('is ABSENT — canArrange, spaceId, sectionId, priority, rank, childOf, subtreeHeight — when the fixture never set the new prop behind it', () => {
    draw({ task: task() });

    const row = screen.getByTestId('mine-row-row-42');

    expect(row.hasAttribute('data-can-arrange')).toBe(false);
    expect(row.hasAttribute('data-space-id')).toBe(false);
    expect(row.hasAttribute('data-section-id')).toBe(false);
    expect(row.hasAttribute('data-priority')).toBe(false);
    expect(row.hasAttribute('data-rank')).toBe(false);
    expect(row.hasAttribute('data-child-of')).toBe(false);
    expect(row.hasAttribute('data-subtree-height')).toBe(false);
  });

  it('states canArrange, spaceId, priority and rank verbatim once the row carries them', () => {
    draw({ task: task({ canArrange: true, spaceId: 3, priorityValue: 'urgent', rank: 12 }) });

    const row = screen.getByTestId('mine-row-row-42');

    expect(row.getAttribute('data-can-arrange')).toBe('1');
    expect(row.getAttribute('data-space-id')).toBe('3');
    expect(row.getAttribute('data-priority')).toBe('urgent');
    expect(row.getAttribute('data-rank')).toBe('12');
  });

  it('draws canArrange false as "0", never simply absent', () => {
    draw({ task: task({ canArrange: false }) });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-can-arrange')).toBe('0');
  });

  it('sectionId: undefined is absent (a derived bucket), null is an EMPTY attribute (genuinely unsectioned), a number is populated', () => {
    const { rerender } = draw({ task: task({ sectionId: undefined }) });

    expect(screen.getByTestId('mine-row-row-42').hasAttribute('data-section-id')).toBe(false);

    rerender(<MineListRow task={task({ sectionId: null })} columns={COLUMNS} vocabulary={VOCAB} icon={icon} testID="mine-row" />);
    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-section-id')).toBe('');

    rerender(<MineListRow task={task({ sectionId: 9 })} columns={COLUMNS} vocabulary={VOCAB} icon={icon} testID="mine-row" />);
    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-section-id')).toBe('9');
  });

  it('states data-child-of only when parentId is a real, non-null id', () => {
    const { rerender } = draw({ task: task({ parentId: undefined }) });

    expect(screen.getByTestId('mine-row-row-42').hasAttribute('data-child-of')).toBe(false);

    rerender(<MineListRow task={task({ parentId: null })} columns={COLUMNS} vocabulary={VOCAB} icon={icon} testID="mine-row" />);
    expect(screen.getByTestId('mine-row-row-42').hasAttribute('data-child-of')).toBe(false);

    rerender(<MineListRow task={task({ parentId: 5 })} columns={COLUMNS} vocabulary={VOCAB} icon={icon} testID="mine-row" />);
    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-child-of')).toBe('5');
  });

  it('states data-subtree-height only when the fixture set one', () => {
    draw({ task: task({ subtreeHeight: 4 }) });

    expect(screen.getByTestId('mine-row-row-42').getAttribute('data-subtree-height')).toBe('4');
  });
});

describe('the real grip — canArrange && editing', () => {
  it('draws the gap, never a handle, on a read-only row', () => {
    draw({ task: task({ canArrange: true }) });

    expect(screen.getByTestId('mine-row-grip-gap-42')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-grip-42')).toBeNull();
  });

  it('draws the gap, never a handle, on an editable row this reader may not arrange', () => {
    draw({ task: task({ canArrange: false, editing: editingFixture() }) });

    expect(screen.getByTestId('mine-row-grip-gap-42')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-grip-42')).toBeNull();
  });

  it('draws the real handle only when both are true, carrying data-mine-grip for rowDrag.ts', () => {
    draw({ task: task({ canArrange: true, editing: editingFixture() }) });

    const grip = screen.getByTestId('mine-row-grip-42');

    expect(grip.hasAttribute('data-mine-grip')).toBe(true);
    expect(screen.queryByTestId('mine-row-grip-gap-42')).toBeNull();
  });

  it('is invisible at rest and opaque once the row is hovered', () => {
    draw({ task: task({ canArrange: true, editing: editingFixture() }) });

    const grip = screen.getByTestId('mine-row-grip-42');

    expect(getComputedStyle(grip).opacity).toBe('0');

    fireEvent.pointerEnter(screen.getByTestId('mine-row-row-42'));

    expect(getComputedStyle(grip).opacity).toBe('1');
  });

  it('is permanently opaque on a coarse pointer, hover or not', () => {
    draw({ task: task({ canArrange: true, editing: editingFixture() }), pointerIsCoarse: true });

    expect(getComputedStyle(screen.getByTestId('mine-row-grip-42')).opacity).toBe('1');
  });
});

describe('the tools cluster — open + ⋯ + the moved section picker', () => {
  it('is entirely absent when there is nothing to put in it', () => {
    draw({ task: task({ sectionName: 'Backlog' }) });

    expect(screen.queryByTestId('mine-row-tools-42')).toBeNull();
    // The static chip still draws — a fact, not a tool.
    expect(screen.getByTestId('mine-row-section-pick-42').getAttribute('role')).toBe('img');
  });

  /**
   * ⚠️ A READ-ONLY ROW STILL GETS BOTH BUTTONS — `list-row.blade.php:451`'s
   * tool span is UNGATED, and `:527-529` argues it: "what is left for a
   * read-only reader — open it, copy its link — is worth a button." Hung off
   * `editing`, which is `undefined` for every row this reader may not edit,
   * they drew nothing at all, and on a touch device with no right-click the
   * task was unreachable. Found by review, 2026-09-10.
   */
  it('draws open and ⋯ on a row with no editing at all, and no picker beside them', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();

    draw({ task: task({ canEdit: false, sectionName: 'Backlog', onOpenTask, onRowMenu }) });

    expect(screen.getByTestId('mine-row-open-42')).toBeTruthy();
    expect(screen.getByTestId('mine-row-row-menu-42')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-section-pick-42-control')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-row-row-menu-42'));

    expect(onRowMenu).toHaveBeenCalledWith(42);
  });

  it('draws no open button at all when onOpenTask is absent — never a button that does nothing', () => {
    draw({ task: task({ onRowMenu: vi.fn(), editing: editingFixture() }) });

    expect(screen.queryByTestId('mine-row-open-42')).toBeNull();
  });

  it('draws no ⋯ button at all when onRowMenu is absent', () => {
    draw({ task: task({ onOpenTask: vi.fn(), editing: editingFixture() }) });

    expect(screen.queryByTestId('mine-row-row-menu-42')).toBeNull();
  });

  it('draws both, with the DOM hooks rowDrag.ts/useMineRowMenu.ts read', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), editing: editingFixture() }) });

    const open = screen.getByTestId('mine-row-open-42');
    const menu = screen.getByTestId('mine-row-row-menu-42');

    expect(open.getAttribute('data-open-task')).toBe('42');
    expect(menu.getAttribute('data-row-menu')).toBe('');
    expect(menu.getAttribute('data-row-menu-for')).toBe('42');
    expect(menu.getAttribute('aria-haspopup')).toBe('true');
  });

  it('calls onOpenTask/onRowMenu with this row’s own id', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();

    draw({ task: task({ onOpenTask, onRowMenu, editing: editingFixture() }) });

    fireEvent.click(screen.getByTestId('mine-row-open-42'));
    fireEvent.click(screen.getByTestId('mine-row-row-menu-42'));

    expect(onOpenTask).toHaveBeenCalledWith(42);
    expect(onRowMenu).toHaveBeenCalledWith(42);
  });

  // ⚠️ ON ANY EDITABLE ROW NOW, whatever board it is from — the gate used to
  // be `editing.ownsPickers` and the flag is gone: a place is `mine_links`,
  // person-scoped, so every editable row can be filed into one of the
  // reader's sections. See `MineRowEditing.sectionOptions`.
  it('moves the section picker into the cluster and draws no static chip on an editable row', () => {
    draw({ task: task({ sectionName: 'Backlog', editing: editingFixture() }) });

    const cluster = screen.getByTestId('mine-row-tools-42');

    expect(cluster.querySelector('[data-testid="mine-row-section-pick-42-control"]')).toBeTruthy();
    // ⚠️ THE STATIC CHIP BY ITS OWN ROLE, NOT BY THE ABSENCE OF THE GLYPH.
    // This used to assert no `fa-layer-group` was drawn anywhere, which was
    // only true while the editable trigger said the section's NAME. It draws
    // the same glyph Blade's editable control draws (`list-row.blade.php:479`
    // and `:428` are one icon under two conditions), so the question that
    // actually distinguishes them is which control is on screen — the
    // `role="img"` fact, or the `role="combobox"` picker.
    expect(screen.queryByRole('img', { name: /Sections/ })).toBeNull();
  });

  it('draws the static chip and no picker on a row this reader may not edit', () => {
    draw({ task: task({ sectionName: 'Backlog', editing: undefined }) });

    // Not editable and both callbacks absent — nothing left to draw.
    expect(screen.queryByTestId('mine-row-tools-42')).toBeNull();
    expect(screen.getByTestId('mine-row-section-pick-42').getAttribute('role')).toBe('img');
  });

  it('is hidden at rest and reveals when the row is hovered', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), editing: editingFixture() }) });

    const cluster = screen.getByTestId('mine-row-tools-42');

    expect(getComputedStyle(cluster).opacity).toBe('0');

    fireEvent.pointerEnter(screen.getByTestId('mine-row-row-42'));
    expect(getComputedStyle(cluster).opacity).toBe('1');

    fireEvent.pointerLeave(screen.getByTestId('mine-row-row-42'));
    expect(getComputedStyle(cluster).opacity).toBe('0');
  });

  it('reveals when the open button itself takes focus, even with the row never hovered', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), editing: editingFixture() }) });

    fireEvent.focus(screen.getByTestId('mine-row-open-42'));

    expect(getComputedStyle(screen.getByTestId('mine-row-tools-42')).opacity).toBe('1');
  });

  it('hides again once that focus leaves, if nothing else is keeping it open', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), editing: editingFixture() }) });

    const open = screen.getByTestId('mine-row-open-42');

    fireEvent.focus(open);
    fireEvent.blur(open);

    expect(getComputedStyle(screen.getByTestId('mine-row-tools-42')).opacity).toBe('0');
  });

  it('is permanently opaque on a coarse pointer, hover or not', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), editing: editingFixture() }), pointerIsCoarse: true });

    expect(getComputedStyle(screen.getByTestId('mine-row-tools-42')).opacity).toBe('1');
  });
});

describe('the row’s own hover wash', () => {
  it('washes the whole row --surface-2 on pointer enter, and clears on leave', () => {
    draw({ task: task() });

    const row = screen.getByTestId('mine-row-row-42');

    fireEvent.pointerEnter(row);
    expect(row.style.backgroundColor).toBe(rgb(light['surface-2']));

    fireEvent.pointerLeave(row);
    expect(row.style.backgroundColor).not.toBe(rgb(light['surface-2']));
  });
});

describe('the inline title underline — MineEditableText', () => {
  it('is transparent at rest and turns --accent while renaming', () => {
    draw({ task: task({ editing: editingFixture() }) });

    const title = screen.getByTestId('mine-row-title-42');
    // jsdom's own normalisation of the CSS keyword `transparent` — not a
    // colour this file chose to compare against `rgb(...)`.
    const transparent = 'rgba(0, 0, 0, 0)';

    expect(title.style.borderBottomColor).toBe(transparent);

    // A focused title that is not being renamed is a way to open the task, not an editor.
    fireEvent.focus(title);
    expect(title.style.borderBottomColor).toBe(transparent);

    fireEvent.keyDown(title, { key: 'F2' });
    expect(title.style.borderBottomColor).toBe(rgb(light.accent));

    fireEvent.blur(title);
    expect(title.style.borderBottomColor).toBe(transparent);
  });
});

describe('milestone and approval colours', () => {
  it('draws a milestone’s diamond --gold', () => {
    draw({ task: task({ kind: 'milestone' }) });

    const glyph = screen.getByTestId('icon:fas fa-diamond');

    expect((glyph.parentElement as HTMLElement).style.color).toBe(rgb(light.gold));
  });

  it('draws an approval’s stamp --accent-deep, not gold', () => {
    draw({ task: task({ kind: 'approval', canEdit: false }) });

    const glyph = screen.getByTestId('icon:fas fa-stamp');

    expect((glyph.parentElement as HTMLElement).style.color).toBe(rgb(light['accent-deep']));
  });
});

describe('the blocked chip’s own colours', () => {
  it('draws --brick text on --brick-tint, not the neutral pill', () => {
    draw({ task: task({ blockedCount: 2, blockedTooltip: 'Waiting for 2' }) });

    const chip = screen.getByTestId('mine-row-blocked-42');

    expect(chip.style.backgroundColor).toBe(rgb(light['brick-tint']));

    // Not `chip.querySelector('span')` — that would match the icon's own
    // `aria-hidden` span (the mock `icon()` above) before the text element
    // carrying the colour. `title` is unique to the text: it is this chip's
    // own `blockedTooltip`.
    const text = chip.querySelector('[title="Waiting for 2"]') as HTMLElement;

    expect(text.style.color).toBe(rgb(light.brick));
  });
});

describe('the sub-task count — a sign, not a chip', () => {
  it('carries no border and no pill background', () => {
    draw({ task: task({ subCount: { done: 1, total: 3 } }) });

    const disclose = screen.getByTestId('mine-row-subcount-42');

    expect(disclose.style.borderWidth).not.toBe('1px');
    expect(disclose.style.backgroundColor).not.toBe(rgb(light['surface-2']));
  });
});

describe('a bulk-picked row', () => {
  it('washes the whole row --accent-tint, not only the tiny checkbox', () => {
    draw({ task: task({ selecting: true, picked: true }) });

    expect(screen.getByTestId('mine-row-row-42').style.backgroundColor).toBe(rgb(light['accent-tint']));
  });
});

describe('MineListRow — which task a control is about, and a queued row in words', () => {
  const child = {
    id: 100, title: 'A sub-task', done: false, canEdit: true, kind: 'task' as const, labels: [], assignee: null, due: null,
    priority: null, visibility: { ownBoard: true, label: 'Personal task' }, workspaceName: null, fields: [],
    blockedCount: 0, blockedTooltip: 'Not blocked', nestedCount: null, onOpenTask: vi.fn(), onRowMenu: vi.fn(),
  };

  it('names the focusable row by its title and describes the tick, open and ⋯ by it — the child row too', () => {
    draw({ task: task({ onOpenTask: vi.fn(), onRowMenu: vi.fn(), onToggleDone: vi.fn(), children: [child], expanded: true, onToggleExpanded: vi.fn() }) });

    const row = screen.getByTestId('mine-row-row-42');
    expect(row.getAttribute('tabindex')).toBe('0');
    expect(computeAccessibleName(row)).toBe('Ship the quarterly report');
    for (const id of ['mine-row-checkbox-42', 'mine-row-open-42', 'mine-row-row-menu-42']) {
      expect(computeAccessibleDescription(screen.getByTestId(id))).toBe('Ship the quarterly report');
    }
    // The names are the product's own words, unchanged.
    expect(computeAccessibleName(screen.getByTestId('mine-row-open-42'))).toBe('Open task details');

    expect(computeAccessibleName(screen.getByTestId('mine-row-child-row-100'))).toBe('A sub-task');
    for (const id of ['mine-row-child-checkbox-100', 'mine-row-child-open-100', 'mine-row-child-menu-100']) {
      expect(computeAccessibleDescription(screen.getByTestId(id))).toBe('A sub-task');
    }
  });

  it('describes the selecting tick by the title too', () => {
    draw({ task: task({ selecting: true, onPick: vi.fn() }) });

    expect(computeAccessibleDescription(screen.getByTestId('mine-row-select-42'))).toBe('Ship the quarterly report');
  });

  it('says a queued row is waiting, in words, only while it is pending', () => {
    const { rerender } = draw({ task: task({ pending: true }), vocabulary: { ...VOCAB, pending: 'Waiting to sync' } });

    expect(screen.getByTestId('mine-row-pending-42').textContent).toBe('Waiting to sync');

    rerender(<MineListRow task={task({ pending: false })} columns={COLUMNS} vocabulary={{ ...VOCAB, pending: 'Waiting to sync' }} icon={icon} testID="mine-row" />);
    expect(screen.queryByTestId('mine-row-pending-42')).toBeNull();
  });

  it('draws the held list\'s chip and a way back only on a held row', () => {
    const onBack = vi.fn();
    const { rerender } = draw({ task: task({ held: { chip: 'Until Fri 17', backLabel: 'Back to my lists', onBack } }) });

    expect(screen.getByTestId('mine-row-held-42').textContent).toBe('Until Fri 17');
    fireEvent.click(screen.getByTestId('mine-row-held-back-42'));
    expect(onBack).toHaveBeenCalledTimes(1);

    rerender(<MineListRow task={task()} columns={COLUMNS} vocabulary={VOCAB} icon={icon} testID="mine-row" />);
    expect(screen.queryByTestId('mine-row-held-42')).toBeNull();
    expect(screen.queryByTestId('mine-row-held-back-42')).toBeNull();
  });

  it('draws no words when the host supplies none — the outline alone, as before', () => {
    draw({ task: task({ pending: true }) });

    expect(screen.queryByTestId('mine-row-pending-42')).toBeNull();
  });

  it('asks the host only for glyphs in its exported table', () => {
    const asked = new Set<string>();
    const recording = (glyph: string): React.ReactNode => { asked.add(glyph); return null; };
    draw({
      icon: recording,
      columns: (['assignee', 'due', 'space', 'workspace'] as const).map((key) => ({
        key, label: key, class: '', cellClass: '', hidden: false, locked: false, sortable: false, groupable: false, sort: null,
      })),
      task: task({ done: true, canEdit: false, kind: 'milestone', workspaceName: 'Gala', boardCount: 2, sharedTooltip: 'On 2 boards', blockedCount: 1, onOpenTask: vi.fn(), onRowMenu: vi.fn() }),
    });

    const table = new Set<string>(Object.values(MINE_ROW_GLYPHS));
    expect(asked.size).toBeGreaterThan(3);
    for (const glyph of asked) expect(table.has(glyph), glyph).toBe(true);
  });
});
