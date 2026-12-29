/**
 * `MineListRow` — the row and its folded children. Most of this file proves
 * the specific facts `mine-stage1-react-notes.md`'s own row-control table
 * calls out: the twisty gutter on a childless row, the sub-count reading off
 * whatever `subCount` it was handed (never a raw `subtasksCount`), the
 * repeat/blocked chips staying IN the tree while hidden, and a hidden column
 * still being walked rather than dropped.
 *
 * ⚠️ NO TEST HERE ASSERTS ON HIT-TESTING OR STACKING. jsdom computes neither
 * (`mine-stage1-react-notes.md`'s own warning, echoed from
 * `docs/handbook/frontend/react.md`'s "porting a Blade screen" list) —
 * every assertion below reads `textContent`, an attribute, or `.style`
 * directly, the same discipline `TaskRow.test.tsx` and
 * `SectionsPane.test.tsx` (`.style.display` on a `display: none` node) keep.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ⚠️ THE REAL CONSUMER, NOT A MOCK OF IT — Defect A's own regression test
// below renders this row for real and calls `toggle()` (the actual door
// `web/completeToggle.ts` publishes for a Tier A control) against the actual
// rendered DOM, so a `dataSet` key this file gets wrong (case, or a missing
// entry) fails the test the same way it fails a reader: silently skipping the
// "Complete it anyway?" question. `completeToggle.test.ts`'s own suite proves
// `blockedCountOf`/`confirmBlocked` against hand-built markup; it could not
// have caught a producer that never wrote the attribute in the first place.
import { toggle } from '../../../../web/completeToggle';

import { light } from '../../../../tokens';
import { MineListRow, type MineListChildTask, type MineListRowProps, type MineListRowTask, type MineRowVocabulary } from '../MineListRow';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `Toggle.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const VOCAB: MineRowVocabulary = {
  unassigned: 'unassigned',
  markComplete: 'mark_complete',
  markIncomplete: 'mark_incomplete',
  subtasks: 'subtasks',
  nestedSubtasks: 'nested_subtasks',
  repeats: 'repeat',
  milestone: 'type_milestone',
  approval: 'type_approval',
  sections: 'sections',
  selectTask: 'select_task',
};

// ⚠️ NEVER THE NAME COLUMN — `MineListView.tsx` slices `columns[0]` off
// before handing the rest to `MineListRow`; this row's own `columns` prop is
// always "the columns past the name", exactly as before `MineColumn` gained
// `locked`/`sort`.
const COLUMNS: MineColumn[] = [
  { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'collaborators', label: 'Collaborators', class: 'tasks-col-collaborators', cellClass: 'tasks-col-collaborators', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'assignee', label: 'Assignee', class: 'tasks-col-assignee', cellClass: 'tasks-col-assignee', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'priority', label: 'Priority', class: 'tasks-col-priority', cellClass: 'tasks-col-priority', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'space', label: 'Task visibility', class: 'tasks-col-space', cellClass: 'tasks-col-space', hidden: false, locked: false, sortable: false, groupable: false, sort: null },
];

function childTask(overrides: Partial<MineListChildTask> = {}): MineListChildTask {
  return {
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
    blockedTooltip: 'blocked_flag',
    nestedCount: null,
    collaborators: [],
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
    blockedTooltip: 'blocked_flag',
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

describe('the twisty', () => {
  it('draws the empty gutter on a childless row, never the pressable — list-row.blade.php:254 draws it on every row', () => {
    draw({ task: task({ children: [] }) });

    expect(screen.getByTestId('mine-row-twisty-empty-42')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-twisty-42')).toBeNull();
  });

  it('draws the pressable twisty, folded by default, when the row has children', () => {
    draw({ task: task({ children: [childTask()] }) });

    expect(screen.getByTestId('mine-row-twisty-42')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-twisty-empty-42')).toBeNull();
    expect(screen.queryByTestId('mine-row-child-title-100')).toBeNull();
  });

  it('expands and folds the children on press — plain local state, no request', () => {
    draw({ task: task({ children: [childTask({ id: 7, title: 'Draft the brief' })] }) });

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));
    expect(screen.getByTestId('mine-row-child-title-7').textContent).toContain('Draft the brief');

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));
    expect(screen.queryByTestId('mine-row-child-title-7')).toBeNull();
  });
});

describe('the done mark — finding 12: list-row.blade.php:48s $hasCheck = $canEdit && !isApproval(), not "circle-check when done, empty box otherwise"', () => {
  it('draws an inert, unchecked checkbox for a not-done row this reader may edit', () => {
    draw({ task: task({ done: false, canEdit: true, kind: 'task' }) });

    expect(screen.getByTestId('mine-row-checkbox-42')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
  });

  it('draws the SAME checkbox, in its checked visual, for a done row this reader may edit — never the static circle-check', () => {
    draw({ task: task({ done: true, canEdit: true, kind: 'task' }) });

    expect(screen.getByTestId('mine-row-checkbox-42')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
  });

  it('draws the static circle-check, never a checkbox, for a done row on a colleagues board (canEdit false)', () => {
    draw({ task: task({ done: true, canEdit: false, kind: 'task' }) });

    expect(screen.queryByTestId('mine-row-checkbox-42')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
  });

  it('draws neither mark for a not-done row this reader may not edit', () => {
    draw({ task: task({ done: false, canEdit: false, kind: 'task' }) });

    expect(screen.queryByTestId('mine-row-checkbox-42')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
  });

  it('draws the stamp ALONE for an unanswered approval — never a checkbox alongside it, even though $canEdit is true, the exact "a box and its stamp" defect this finding fixes', () => {
    draw({ task: task({ done: false, canEdit: true, kind: 'approval' }) });

    expect(screen.queryByTestId('mine-row-checkbox-42')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-stamp')).toBeTruthy();
  });

  it('draws no checkbox for a done approval either — $hasCheck excludes every approval regardless of $canEdit', () => {
    draw({ task: task({ done: true, canEdit: true, kind: 'approval' }) });

    expect(screen.queryByTestId('mine-row-checkbox-42')).toBeNull();
  });

  it('applies the identical rule to a child row', () => {
    const { unmount } = draw({ task: task({ children: [childTask({ id: 7, done: true, canEdit: false })] }) });

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.queryByTestId('mine-row-child-checkbox-7')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
    unmount();

    draw({ task: task({ children: [childTask({ id: 8, done: false, canEdit: true })] }) });
    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.getByTestId('mine-row-child-checkbox-8')).toBeTruthy();
  });
});

describe('the open-sub-tasks glyph — SUBTASK_TICK_GLYPH inside the checkbox, never the filtered subCount', () => {
  it('draws it on the parent checkbox when openSubtasks > 0 and the row is not done', () => {
    draw({ task: task({ openSubtasks: 2 }) });
    expect(screen.getByTestId('mine-row-checkbox-42').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('draws nothing at zero open sub-tasks, or once the row itself is done', () => {
    const { unmount } = draw({ task: task({ openSubtasks: 0 }) });
    expect(screen.queryByTestId('icon:fas fa-list-check')).toBeNull();
    unmount();

    draw({ task: task({ done: true, openSubtasks: 2 }), testID: 'mine-row-2' });
    expect(screen.queryByTestId('icon:fas fa-list-check')).toBeNull();
  });

  it('appends the open-sub-tasks word to the checkbox label when the vocabulary supplies it', () => {
    draw({ task: task({ openSubtasks: 3 }), vocabulary: { ...VOCAB, openSubtasks: (count) => `${count} sub-tasks still open` } });
    expect(screen.getByTestId('mine-row-checkbox-42').getAttribute('aria-label')).toBe('mark_complete, 3 sub-tasks still open');
  });

  it('draws it on a CHILD checkbox off the child\'s own openSubtasks, independent of the parent', () => {
    draw({ task: task({ openSubtasks: 0, children: [childTask({ id: 7, openSubtasks: 4 })] }) });
    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.getByTestId('mine-row-checkbox-42').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeNull();
    expect(screen.getByTestId('mine-row-child-checkbox-7').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });
});

describe('the sub-count chip', () => {
  it('marks parent and child cells with the same column keys as their headings', () => {
    draw({ task: task({ children: [childTask()] }) });
    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));
    expect(screen.getByTestId('mine-row-cell-due-42').getAttribute('data-mine-list-column')).toBe('due');
    expect(screen.getByTestId('mine-row-child-cell-due-100').getAttribute('data-mine-list-column')).toBe('due');
    expect(screen.getByTestId('mine-row-checkbox-42').parentElement?.getAttribute('data-mine-list-column')).toBe('title');
  });

  it.each([true, false])('places the disclosure gutter before completion (has children: %s)', (hasChildren) => {
    draw({ task: task({ canEdit: true, children: hasChildren ? [childTask()] : [] }) });
    const gutter = screen.getByTestId(`mine-row-${hasChildren ? 'twisty' : 'twisty-empty'}-42`);
    const completion = screen.getByTestId('mine-row-checkbox-42');
    expect(gutter.nextElementSibling).toBe(completion);
    const style = getComputedStyle(gutter);
    expect(style.width).toBe('18px');
    expect(style.flexShrink).toBe('0');
  });

  it('is absent (not merely empty) when subCount is null', () => {
    draw({ task: task({ subCount: null }) });

    expect(screen.queryByTestId('mine-row-subcount-42')).toBeNull();
  });

  it('prints exactly the done/total it was handed — the FILTERED count is ListHost.tsx job, this file only draws it', () => {
    draw({ task: task({ subCount: { done: 1, total: 3 }, children: [childTask()] }) });

    expect(screen.getByTestId('mine-row-subcount-42').textContent).toContain('1/3');
  });
});

describe('the repeat chip', () => {
  it('is rendered but display:none when the task does not repeat — never absent, exactly as list-row.blade.php:353 draws it with `hidden`', () => {
    draw({ task: task({ repeats: false }) });

    const chip = screen.getByTestId('mine-row-repeat-42');

    expect(chip).toBeTruthy();
    expect(chip.style.display).toBe('none');
  });

  it('is visible when the task repeats', () => {
    draw({ task: task({ repeats: true }) });

    expect(screen.getByTestId('mine-row-repeat-42').style.display).not.toBe('none');
  });
});

describe('the blocked chip', () => {
  it('is rendered but display:none when nothing blocks it — same always-rendered rule as the repeat chip', () => {
    draw({ task: task({ blockedCount: 0 }) });

    const chip = screen.getByTestId('mine-row-blocked-42');

    expect(chip).toBeTruthy();
    expect(chip.style.display).toBe('none');
  });

  it('is visible and prints the count when blocked', () => {
    draw({ task: task({ blockedCount: 2, blockedTooltip: 'Blocked by 2' }) });

    const chip = screen.getByTestId('mine-row-blocked-42');

    expect(chip.style.display).not.toBe('none');
    expect(chip.textContent).toContain('2');
  });
});

/**
 * Defect A — a blocked task ticked off from `/mine` (list view) skipped the
 * "Complete it anyway?" question and completed outright, because the chip
 * above carried a `testID` only: no `dataSet`, so `web/completeToggle.ts`'s
 * `blockedCountOf()` — `item.querySelector('[data-blocked-chip]')` — found
 * nothing on a React row and read every blocked task as unblocked.
 *
 * ⚠️ THIS RENDERS THE REAL ROW AND CALLS THE REAL DOOR. `toggle(node, done)`
 * is `completeToggle.ts`'s own exported bridge for a Tier A control
 * (`MineCard.tsx`'s docblock names it "the door a React screen comes
 * through"); calling it against this row's own rendered checkbox is what a
 * press on screen does. A test that mocked `blockedCountOf`/`confirmBlocked`
 * instead — the shape every prior suite here took — would stay green over
 * exactly this defect, because the mock never reads the chip this file draws.
 */
describe('Defect A — the blocked chip’s dataSet feeds the real completeToggle.ts confirm gate', () => {
  afterEach(() => {
    delete (window as unknown as { TasksConfirm?: unknown }).TasksConfirm;
    vi.unstubAllGlobals();
  });

  it('asks before completing a blocked task, and does not fetch when the reader says no', async () => {
    const ask = vi.fn().mockResolvedValue(false);

    (window as unknown as { TasksConfirm: { ask: typeof ask } }).TasksConfirm = { ask };
    vi.stubGlobal('fetch', vi.fn());

    const { container } = draw({ task: task({ blockedCount: 2, blockedTooltip: 'Waiting for 2 unfinished tasks' }) });

    // The row's own completion control — `dataSet={{ complete: String(task.id) }}`
    // on `MineListRow.tsx`'s checkbox `Pressable`, read here exactly as
    // `completeToggle.ts`'s `toggle()` reads it off a real press.
    const box = container.querySelector('[data-complete="42"]');

    expect(box).toBeTruthy();

    toggle(box as Element, true);

    // `confirmBlocked()` only reaches `TasksConfirm.ask` when
    // `blockedCountOf()` read a count greater than zero off the DOM — the
    // one fact this defect made impossible.
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));

    expect(String((ask.mock.calls[0][0] as { body: string }).body)).toContain('2');
    // The reader said no: the tick must not have gone to the server at all.
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the label cell on a row nobody may edit here', () => {
  // ⚠️ THE UNION, ON A ROW WITH NO MENU. A reader who cannot edit a task can
  // still have put one of their OWN labels on it — `mine_label_task` is
  // person-scoped and says nothing about the board's permissions — so the
  // read-only cell draws both runs, the personal one ringed.
  // dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8.
  it('draws the board labels and the reader’s own, in that order', () => {
    draw({
      task: task({
        canEdit: false,
        labels: [{ id: 1, name: 'Urgent', color: null }],
        mineLabels: [{ id: 90, name: 'Errands', color: '#7c5cff' }],
      }),
    });

    const cell = screen.getByTestId('mine-row-cell-label-42');

    expect(cell.textContent).toContain('Urgent');
    expect(cell.textContent).toContain('Errands');
    expect(screen.queryByTestId('mine-row-cell-label-42-menu')).toBeNull();
  });

  it('draws nothing at all when the row wears neither kind', () => {
    draw({ task: task({ canEdit: false, labels: [] }) });

    expect(screen.getByTestId('mine-row-cell-label-42').textContent).toBe('');
  });
});

describe('a hidden column', () => {
  it('is still walked — its neighbours draw either side of it rather than the array being filtered before this file sees it', () => {
    const columns: MineColumn[] = [
      COLUMNS[0]!,
      { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: true, locked: false, sortable: true, groupable: false, sort: null },
      COLUMNS[4]!,
    ];

    draw({ columns, task: task({ labels: [{ id: 1, name: 'Urgent', color: null }], priority: { label: 'High', tone: 'high' } }) });

    // The hidden column draws no cell of its own…
    expect(screen.queryByTestId('mine-row-cell-due-42')).toBeNull();
    // …while its neighbours on either side are untouched by its absence.
    expect(screen.getByTestId('mine-row-cell-label-42')).toBeTruthy();
    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-priority-42')).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
  });
});

describe('the due cell — plain text, never a chip', () => {
  it('draws the finished word as bare text, with the raw value as its title — date-field.blade.php:87s own read-only span, not DateChips pill', () => {
    draw({ task: task({ due: { text: 'Tomorrow', title: '2026-09-10', tone: 'plain' } }) });

    const cell = screen.getByTestId('mine-row-cell-due-42');

    expect(cell.textContent).toBe('Tomorrow');
    expect(cell.querySelector('[title="2026-09-10"]')).toBeTruthy();
  });

  it('draws brick and bold when overdue — app.css:6084s .tasks-date.is-overdue .tasks-date-label, layered onto plain text rather than a chips own colours', () => {
    draw({ task: task({ due: { text: '3 days ago', title: '2026-09-05', tone: 'overdue' } }) });

    const text = screen.getByTestId('mine-row-cell-due-42').querySelector('[title="2026-09-05"]') as HTMLElement;

    expect(text.style.color).toBe(rgb(light.brick));
    expect(text.style.fontWeight).toBe('700');
  });

  it('never turns brick/bold for a plain (not overdue) date', () => {
    draw({ task: task({ due: { text: 'Tomorrow', title: '2026-09-10', tone: 'plain' } }) });

    const text = screen.getByTestId('mine-row-cell-due-42').querySelector('[title="2026-09-10"]') as HTMLElement;

    expect(text.style.color).not.toBe(rgb(light.brick));
    expect(text.style.fontWeight).not.toBe('700');
  });

  it('draws the empty-calendar glyph, no text, when the row has no due date — finding 13, date-field.blade.php:87s emptyIcon (far fa-calendar), not truly blank', () => {
    draw({ task: task({ due: null }) });

    const cell = screen.getByTestId('mine-row-cell-due-42');

    expect(cell.textContent).toBe('');
    expect(cell.querySelector('[data-testid="icon:far fa-calendar"]')).toBeTruthy();
  });
});

describe('the Task visibility cell', () => {
  it('draws the own-board word for a row on the readers own board', () => {
    draw({ task: task({ visibility: { ownBoard: true, label: 'Personal task' } }) });

    const cell = screen.getByTestId('mine-row-cell-space-42');

    expect(cell.textContent).toContain('Personal task');
    expect(cell.textContent).not.toMatch(/Marketing/);
  });

  it('draws the colleagues board name for a row from another board — a different word, not the same one repeated', () => {
    draw({ task: task({ visibility: { ownBoard: false, label: 'Marketing' } }) });

    const cell = screen.getByTestId('mine-row-cell-space-42');

    expect(cell.textContent).toContain('Marketing');
    expect(cell.textContent).not.toMatch(/Personal task/);
  });
});

describe('the assignee cell', () => {
  it('draws the unassigned word AND the outline disc — finding 14, person-disc.blade.php:26-31s null branch (far fa-circle-user), lost in the first port', () => {
    draw({ task: task({ assignee: null }) });

    const cell = screen.getByTestId('mine-row-cell-assignee-42');

    expect(cell.textContent).toBe('unassigned');
    expect(cell.querySelector('[data-testid="icon:far fa-circle-user"]')).toBeTruthy();
  });

  it('draws the disc AND the name together — list-row.blade.php:700-705s own read-only pairing, unlike search/TaskRow.tsx which draws one or the other', () => {
    draw({ task: task({ assignee: { name: 'Marta Reyes', avatar: { initials: 'MR', avatar: null } } }) });

    const cell = screen.getByTestId('mine-row-cell-assignee-42');

    expect(cell.textContent).toContain('Marta Reyes');
    expect(cell.textContent).toContain('MR');
  });
});

describe('the priority chip', () => {
  it('draws no chip at all when priority is null (medium or unset)', () => {
    draw({ task: task({ priority: null }) });

    const cell = screen.getByTestId('mine-row-cell-priority-42');

    expect(cell.textContent).toBe('');
  });

  it('draws the label for a low priority even though it carries no colour tone', () => {
    draw({ task: task({ priority: { label: 'Low', tone: 'low' } }) });

    expect(screen.getByTestId('mine-row-cell-priority-42').textContent).toBe('Low');
  });
});

describe('the promoted-parent chip', () => {
  it('is absent for an ordinary row', () => {
    draw({ task: task({ promotedFrom: null }) });

    expect(screen.queryByTestId('mine-row-promoted-42')).toBeNull();
  });

  it('names the parent it was promoted from, as a fact rather than a working link — this page has no task-detail URL to send a press to', () => {
    draw({ task: task({ promotedFrom: { id: 9, title: 'Plan the launch', tooltip: 'Sub-task of Plan the launch' } }) });

    expect(screen.getByTestId('mine-row-promoted-42').textContent).toContain('Plan the launch');
  });

  it('caps the chip width at 40% with min-width 0 and flex-shrink so a long parent title cannot crowd out the subtask name', () => {
    draw({ task: task({ promotedFrom: { id: 9, title: 'Plan the launch', tooltip: 'Sub-task of Plan the launch' } }) });

    const chip = screen.getByTestId('mine-row-promoted-42');
    expect(chip.style.maxWidth).toBe('40%');
    expect(chip.style.minWidth).toBe('0px');
    expect(chip.style.flexShrink).toBe('1');
  });

  it('carries a tooltip via data-tip and no native title attribute', () => {
    draw({ task: task({ promotedFrom: { id: 9, title: 'Plan the launch', tooltip: 'Sub-task of Plan the launch' } }) });

    const chip = screen.getByTestId('mine-row-promoted-42');
    expect(chip.getAttribute('data-tip')).toBe('Sub-task of Plan the launch');
    expect(chip.getAttribute('title')).toBeNull();
  });
});

describe('the static section-pick chip — finding 8: list-row.blade.php:423-429, the only place a rows own board section is written at all', () => {
  it('is absent when the row has no resolved section', () => {
    draw({ task: task({ sectionName: null }) });

    expect(screen.queryByTestId('mine-row-section-pick-42')).toBeNull();
  });

  it("draws the fa-layer-group glyph with the section's name in the tooltip and a prefixed accessible label", () => {
    draw({ task: task({ sectionName: 'Marketing pipeline > In review' }) });

    const glyph = screen.getByTestId('mine-row-section-pick-42');

    expect(glyph.querySelector('[data-testid="icon:fas fa-layer-group"]')).toBeTruthy();
    expect(glyph.getAttribute('title')).toBe('Marketing pipeline > In review');
    expect(glyph.getAttribute('aria-label')).toBe('sections: Marketing pipeline > In review');
    // `list-row.blade.php:427`'s own `role="img"` — a `Text`, unlike `View`,
    // forwards it to the DOM (`packages/ui/primitives.tsx`'s own `Text`
    // destructures and passes `role` straight to `RNText`).
    expect(glyph.getAttribute('role')).toBe('img');
  });

  it('is never drawn for a child row — list-subtree.blade.php draws no fa-layer-group of any kind', () => {
    draw({ task: task({ sectionName: 'Overdue', children: [childTask({ id: 7 })] }) });

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.queryByTestId('mine-row-child-section-pick-7')).toBeNull();
  });
});

describe('the multi-board badge — after the title, fa-clone, UIkit tooltip', () => {
  it('is absent when the task is on one board only', () => {
    draw({ task: task({ boardCount: 1 }) });

    expect(screen.queryByTestId('mine-row-shared-42')).toBeNull();
  });

  it('draws fa-clone after the title with a UIkit tooltip and no native title', () => {
    draw({ task: task({ boardCount: 3, sharedTooltip: 'On 3 spaces', title: 'Ship the brief' }) });

    const shared = screen.getByTestId('mine-row-shared-42');
    const title = screen.getByTestId('mine-row-title-42');

    expect(shared.querySelector('[data-testid="icon:fas fa-clone"]')).toBeTruthy();
    expect(shared.getAttribute('data-tip')).toBe('On 3 spaces');
    expect(shared.getAttribute('title')).toBeNull();
    expect(shared.getAttribute('aria-label')).toBe('On 3 spaces');
    // After the title in document order — not before it with the kind icons.
    expect(title.compareDocumentPosition(shared) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('stays distinct from the section chip when both are drawn', () => {
    draw({
      task: task({
        boardCount: 2,
        sharedTooltip: 'On 2 spaces',
        sectionName: 'Backlog',
      }),
    });

    expect(screen.getByTestId('mine-row-shared-42').querySelector('[data-testid="icon:fas fa-clone"]')).toBeTruthy();
    expect(screen.getByTestId('mine-row-section-pick-42').querySelector('[data-testid="icon:fas fa-layer-group"]')).toBeTruthy();
  });
});

describe('a childs own nested count', () => {
  it('draws a passive count, never a second twisty — list-subtree.blade.php:254-264s own "a sign, not a disclosure"', () => {
    draw({ task: task({ children: [childTask({ nestedCount: { done: 1, total: 2 } })] }) });

    fireEvent.click(screen.getByTestId('mine-row-twisty-42'));

    expect(screen.getByTestId('mine-row-child-nested-100').textContent).toContain('1/2');
    // No twisty of any kind on the child row.
    expect(screen.queryByTestId('mine-row-child-twisty-100')).toBeNull();
    expect(screen.queryByTestId('mine-row-child-twisty-empty-100')).toBeNull();
  });
});

it('exposes expanded children as direct drag items in their own parent zone', () => {
  draw({ task: task({ expanded: true, onToggleExpanded: () => {}, children: [childTask({ canArrange: true, sortable: true, parentId: 42 })] }) });
  const child = screen.getByTestId('mine-row-child-row-100');
  expect(child.getAttribute('data-mine-row-for')).toBe('100');
  expect(child.parentElement?.getAttribute('data-mine-children-of')).toBe('42');
  expect(screen.getByTestId('mine-row-child-grip-100')).toBeTruthy();
});

describe('the collaborators cell', () => {
  it('draws collaborators avatars with initials or image, with data-tip on hover', () => {
    draw({
      task: task({
        collaborators: [
          { id: 10, name: 'Alice Cooper', avatar: { initials: 'AC', avatar: null } },
          { id: 11, name: 'Bob Dylan', avatar: { initials: 'BD', avatar: 'https://example.com/bd.jpg' } },
        ],
      }),
    });

    const cell = screen.getByTestId('mine-row-cell-collaborators-42');
    expect(cell).toBeTruthy();
    expect(cell.textContent).toContain('AC');

    const bobImg = cell.querySelector('img');
    expect(bobImg?.getAttribute('src')).toBe('https://example.com/bd.jpg');

    const aliceTooltip = cell.querySelector('[data-tip="Alice Cooper"]');
    expect(aliceTooltip).toBeTruthy();
    const bobTooltip = cell.querySelector('[data-tip="Bob Dylan"]');
    expect(bobTooltip).toBeTruthy();
  });
});


describe('disabled', () => {
  it('refuses the ○ and the selection tick while the host says so, and reports it', () => {
    const onToggleDone = vi.fn();
    const onPick = vi.fn();
    const { rerender } = draw({ task: task({ onToggleDone, disabled: true }) });
    const circle = screen.getByTestId('mine-row-checkbox-42');
    fireEvent.click(circle);
    expect(onToggleDone).not.toHaveBeenCalled();
    expect(circle.getAttribute('aria-disabled')).toBe('true');

    rerender(<MineListRow {...defaultProps({ task: task({ onPick, selecting: true, disabled: true }) })} />);
    fireEvent.click(screen.getByTestId('mine-row-select-42'));
    expect(onPick).not.toHaveBeenCalled();

    rerender(<MineListRow {...defaultProps({ task: task({ onToggleDone }) })} />);
    fireEvent.click(screen.getByTestId('mine-row-checkbox-42'));
    expect(onToggleDone).toHaveBeenCalledWith(42);
  });
});
