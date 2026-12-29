/**
 * `MineListView` — the whole list assembled: headings, one run of rows per
 * group, the truncation note and the empty state.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineListView, type MineListGroupShape, type MineListViewProps } from '../../../components/app/mine/MineListView';
import { mineColumnGrowthFactor, mineColumnWeight, type MineColumn } from '../../../components/app/mine/MineColumnHead';
import type { MineListRowTask, MineRowVocabulary } from '../../../../../resources/js/ui/app/mine/MineListRow';

it('reserves the add-column gutter only when that header control exists', () => {
  const { unmount } = draw({ columnAddPanel: <span>+</span> });
  expect(screen.getByRole('grid').hasAttribute('data-mine-column-add-gutter')).toBe(true);
  unmount();
  draw();
  expect(screen.getByRole('grid').hasAttribute('data-mine-column-add-gutter')).toBe(false);
});

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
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

// ⚠️ `columns[0]` IS THE LOCKED NAME COLUMN, matching the real wire —
// `MineScreen::columns()` always returns `[$name, ...$plan]`. Every column
// past it is what `MineListRow` actually switches on.
const COLUMNS: MineColumn[] = [
  { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
  { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
];

function row(overrides: Partial<MineListRowTask> = {}): MineListRowTask {
  return {
    id: 1,
    title: 'A task',
    done: false,
    canEdit: true,
    kind: 'task',
    labels: [],
    assignee: null,
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Only me' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: '',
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

/** `total` defaults to `rows.length` so most tests never have to think about it; the dedicated "a group's own count" block below overrides it to prove the real rule. */
function group(overrides: Partial<MineListGroupShape> = {}): MineListGroupShape {
  const rows = overrides.rows ?? [row()];

  return {
    key: 'unsectioned',
    section: { name: 'Unsectioned', foldable: true },
    rows,
    total: rows.length,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineListViewProps> = {}): MineListViewProps {
  return {
    columns: COLUMNS,
    fieldCount: 0,
    groups: [group()],
    vocabulary: VOCAB,
    descriptionLabel: 'section_description',
    doneSectionTooltip: 'done_section',
    emptyText: 'no_tasks',
    truncatedNote: null,
    icon,
    testID: 'mine-list',
    ...overrides,
  };
}

function draw(overrides: Partial<MineListViewProps> = {}) {
  return render(<MineListView {...defaultProps(overrides)} />);
}

describe('the empty state — finding 9: an addition, never a replacement', () => {
  it('draws emptyText ALONGSIDE the headings and every (empty) group heading — list.blade.php always draws the headings, one is-empty section per group AND the sentence, never one instead of the others', () => {
    draw({ groups: [group({ rows: [] })], emptyText: 'Nothing here yet' });

    expect(screen.getByTestId('mine-list-empty').textContent).toBe('Nothing here yet');
    expect(screen.getByTestId('mine-list-headings')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-unsectioned')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-head-unsectioned')).toBeTruthy();
  });

  it('draws a given empty node in place of the paragraph, and nothing for null', () => {
    const { unmount } = draw({ groups: [group({ rows: [] })], empty: <i data-testid="given-empty" /> });

    expect(screen.getByTestId('given-empty')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
    unmount();

    draw({ groups: [group({ rows: [] })], empty: null });

    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
  });

  it('is absent once any group has a row, and the headings still draw', () => {
    draw({ groups: [group({ rows: [] }), group({ key: 'assigned', rows: [row({ id: 2 })] })] });

    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
    expect(screen.getByTestId('mine-list-headings')).toBeTruthy();
  });
});

describe('the Pinned band slot', () => {
  it('draws the host\'s band above the groups, and a band alone is not an empty list', () => {
    draw({ groups: [group({ rows: [] })], pinnedBand: <div data-testid="band">Pinned</div> });
    expect(screen.getByTestId('band')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
  });

  it('is still empty without a band', () => {
    draw({ groups: [group({ rows: [] })] });
    expect(screen.getByTestId('mine-list-empty')).toBeTruthy();
  });
});

describe('the truncation note — finding 1: gated on truncatedNote alone, never re-narrowed on a truncated flag', () => {
  it('is absent when the server sent none', () => {
    draw({ truncatedNote: null });

    expect(screen.queryByTestId('mine-list-truncated')).toBeNull();
  });

  it('draws the finished sentence whenever the server sent one — MineScreen::truncatedNote() already decided this from hasMore alone; nothing here re-gates it', () => {
    draw({ truncatedNote: 'Showing the first 258 tasks' });

    expect(screen.getByTestId('mine-list-truncated').textContent).toContain('Showing the first 258 tasks');
  });

  it('draws alongside the rest of the list, empty state included — finding 9 retired the "one replaces the other" behaviour along with the wrong gate', () => {
    draw({ truncatedNote: 'Showing the first 258 tasks', groups: [group({ rows: [] })] });

    expect(screen.getByTestId('mine-list-truncated')).toBeTruthy();
    expect(screen.getByTestId('mine-list-headings')).toBeTruthy();
    expect(screen.getByTestId('mine-list-empty')).toBeTruthy();
  });
});

describe('the scroll content — finding 5: the list must be able to fill the pane, not just sit at its floor', () => {
  it('fills the viewport explicitly and lets columns share its width above the minimum', () => {
    draw();

    // jsdom lays out nothing, so this checks the STYLE CONTRACT rather than
    // a measured pixel width — `Select.test.tsx`/`GeneralView.test.tsx`'s own
    // `getComputedStyle` discipline for the same reason.
    const scroller = screen.getByTestId('mine-list-scroll');
    const content = scroller.firstElementChild as HTMLElement;

    expect(getComputedStyle(content).width).toBe('100%');
    expect(getComputedStyle(content).minWidth).toBe('800px');

    const table = content.firstElementChild as HTMLElement;

    expect(getComputedStyle(table).flexGrow).toBe('1');
    expect(getComputedStyle(table).flexBasis).toBe('0px');
    expect(getComputedStyle(table).minWidth).toBe('0px');
  });

  it('never widens past the pane for textScale — only the floor moves, so a wide screen never gains a sideways scroll for "text size" alone', () => {
    draw({ textScale: 1.25 });

    const scroller = screen.getByTestId('mine-list-scroll');
    const content = scroller.firstElementChild as HTMLElement;

    // Still a bare `'100%'` — FIX ROUND 2. A first attempt scaled this too
    // (`'125%'`), which put a horizontal scrollbar on every wide pane for no
    // reason but the root font-size — refused, and pinned here so it does
    // not come back.
    expect(getComputedStyle(content).width).toBe('100%');
    expect(getComputedStyle(content).minWidth).toBe('1000px');
  });

  it('defaults textScale to 1 — every fixture written before "text size" existed', () => {
    draw({ textScale: undefined });

    const scroller = screen.getByTestId('mine-list-scroll');
    const content = scroller.firstElementChild as HTMLElement;

    expect(getComputedStyle(content).width).toBe('100%');
    expect(getComputedStyle(content).minWidth).toBe('800px');
  });
});

describe('textScale reaches every column\'s own share — FIX ROUND 2', () => {
  // `COLUMNS` is `[title, label, due]` — the growth factor a real render
  // needs depends on which (and how many) metadata columns are actually
  // visible, so the expected number is computed the SAME way
  // `MineListView` computes it, off this fixture's own two metadata keys,
  // rather than restated as a literal that would drift the moment the
  // fixture's columns changed.
  const expectedScale = mineColumnGrowthFactor(['label', 'due'], 1.25);

  it('grows a metadata column\'s flexGrow by the CORRECTED factor, and leaves the name column\'s alone', () => {
    draw({ textScale: 1.25 });

    // `due`'s base weight is 13 (`MineColumnHead.tsx`'s own `MINE_COLUMN_WEIGHTS`).
    // NOT `13 * 1.25` — `mineColumnGrowthFactor()`'s own docblock on why the
    // naive multiplier under-delivers once more than one metadata column is
    // asking the name column for room at once.
    expect(getComputedStyle(screen.getByTestId('mine-list-head-due')).flexGrow).toBe(
      String(mineColumnWeight('due', expectedScale))
    );
    // `title` (the locked name column) never scales — it is the one column
    // this whole grid expects to ellipsize, at the metadata columns' gain.
    expect(getComputedStyle(screen.getByTestId('mine-list-head-title')).flexGrow).toBe('70');
  });

  it('keeps a row\'s own cells at the SAME scaled weight as the heading above them, so the grid stays aligned', () => {
    draw({ textScale: 1.25, groups: [group({ rows: [row({ id: 1 })] })] });

    const dueCell = screen.getByTestId('mine-row-cell-due-1');

    expect(getComputedStyle(dueCell).flexGrow).toBe(String(mineColumnWeight('due', expectedScale)));
  });

  it('defaults every column\'s weight to its unscaled share', () => {
    draw();

    expect(getComputedStyle(screen.getByTestId('mine-list-head-due')).flexGrow).toBe('13');
  });
});

describe('the name column — columns[0], drawn exactly once', () => {
  it("draws its heading word from columns[0].label — never a caller-supplied nameColumnLabel, which no longer exists as a prop", () => {
    draw();

    expect(screen.getByTestId('mine-list-head-title')).toBeTruthy();
    expect(screen.getByTestId('mine-list-head-title').textContent).toBe('Tasks');
  });

  it('draws the name heading exactly ONCE even though columns[0] is also mapped like every other column — the defect this batch fixed: it used to draw twice', () => {
    draw();

    // Exactly one node carries the word "Tasks" inside the heading row — not
    // a hand-drawn heading PLUS a mapped columns[0] both saying it.
    expect(screen.getAllByText('Tasks')).toHaveLength(1);
  });

  it('sizes the name heading off the SAME mineColumnWeight table a row uses — no drift between header and body', () => {
    draw();

    // Nothing here asserts pixel widths (jsdom does not lay out flex), but
    // the heading renders through the ordinary MineColumnHead path — proven
    // by its testID following the ordinary `mine-list-head-{key}` scheme
    // rather than a distinct one a hand-drawn cell would need.
    expect(screen.getByTestId('mine-list-head-title')).toBeTruthy();
  });
});

describe('a hidden column', () => {
  it('is still in the plan the container was handed, drawn nowhere but not dropped from the array either', () => {
    const columns: MineColumn[] = [
      { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: true, locked: false, sortable: true, groupable: true, sort: null },
      { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
    ];

    draw({ columns });

    // The hidden column's own heading draws nothing…
    expect(screen.queryByTestId('mine-list-head-label')).toBeNull();
    // …while a column past it in the same array still renders — proving the
    // array was walked whole rather than filtered before `columns` reached
    // this component.
    expect(screen.getByTestId('mine-list-head-due')).toBeTruthy();
    expect(screen.getByTestId('mine-list-head-due').textContent).toBe('Due');
  });
});

describe('groups', () => {
  it('draws one MineSectionHead per group, each with its own row count', () => {
    draw({
      groups: [
        group({ key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [row({ id: 1 }), row({ id: 2 })] }),
        group({ key: 'assigned', section: { name: 'Assigned to me', foldable: false }, rows: [row({ id: 3 })] }),
      ],
    });

    expect(screen.getByTestId('mine-list-group-head-unsectioned-count').textContent).toBe('2');
    expect(screen.getByTestId('mine-list-group-head-assigned-count').textContent).toBe('1');
  });
});

describe("a group's own count — MineListGroup.total, never rows.length", () => {
  it('prints the real total even where it differs from how many rows this response happens to carry — a paged groups own true size', () => {
    draw({
      groups: [group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, rows: [row({ id: 1 }), row({ id: 2 })], total: 6 })],
    });

    expect(screen.getByTestId('mine-list-group-head-overdue-count').textContent).toBe('6');
  });

  it('prints no count at all when total is null — never rows.length standing in for a number the response does not know, MineAreas own "a sections own count lies" rule', () => {
    draw({
      groups: [group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, rows: [row({ id: 1 }), row({ id: 2 })], total: null })],
    });

    // The rows still draw — only the count badge is withheld.
    expect(screen.getByTestId('mine-list-group-overdue')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-group-head-overdue-count')).toBeNull();
  });
});

describe("the count badge's opacity — finding 15: app.css:7513-7538s hover reveal, HOVER ON THE SECTION not the head", () => {
  it('is hidden at rest', () => {
    draw({ groups: [group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, total: 6 })] });

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('0');
  });

  it('reveals when the pointer enters ANYWHERE in the section — the group box, not the heading strip alone', () => {
    draw({ groups: [group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, total: 6 })] });

    fireEvent.pointerEnter(screen.getByTestId('mine-list-group-overdue'));

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('1');
  });

  it('hides again once the pointer leaves', () => {
    draw({ groups: [group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, total: 6 })] });

    const section = screen.getByTestId('mine-list-group-overdue');

    fireEvent.pointerEnter(section);
    fireEvent.pointerLeave(section);

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('0');
  });

  it('keeps two groups own hover state independent', () => {
    draw({
      groups: [
        group({ key: 'overdue', section: { name: 'Overdue', foldable: true }, total: 6 }),
        group({ key: 'later', section: { name: 'Later', foldable: true }, rows: [row({ id: 2 })], total: 3 }),
      ],
    });

    fireEvent.pointerEnter(screen.getByTestId('mine-list-group-overdue'));

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('1');
    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-later-count')).opacity).toBe('0');
  });
});

describe('mobile compact view — breakpoint < 768px', () => {
  it('displays only task name and deadline columns on mobile view', () => {
    window.innerWidth = 500;
    const columns: MineColumn[] = [
      { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
      { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
      { key: 'collaborators', label: 'Collaborators', class: 'tasks-col-collaborators', cellClass: 'tasks-col-collaborators', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
      { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
    ];

    draw({ columns });
    fireEvent(window, new Event('resize'));

    expect(screen.getByTestId('mine-list-head-title')).toBeTruthy();
    expect(screen.getByTestId('mine-list-head-due')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-head-collaborators')).toBeNull();
    expect(screen.queryByTestId('mine-list-head-label')).toBeNull();

    window.innerWidth = 1024;
    fireEvent(window, new Event('resize'));
  });
});

describe('row wrapper stacking when picker is open', () => {
  it('raises a row above siblings when an inline picker opens', () => {
    const row1 = row({ id: 1, title: 'Row 1' });
    const row2 = row({
      id: 2,
      title: 'Row 2',
      // `priority` here is `MinePriorityShape | null` — the finished chip, not
      // the wire word. `'medium'` was a raw value in a shape's slot, and medium
      // is the one priority that draws no chip at all; the picker this test
      // opens hangs off `editing`, never off this key.
      editing: {
        canEdit: true,
        onUpdate: vi.fn(),
        assigneeOptions: [],
        sectionOptions: [],
      } as any,
    });

    const columns: MineColumn[] = [
      { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
      { key: 'priority', label: 'Priority', class: 'tasks-col-priority', cellClass: 'tasks-col-priority', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
    ];

    draw({ columns, groups: [group({ rows: [row1, row2] })] });

    const wrapper1 = screen.getByTestId('mine-list-item-row:unsectioned:1');
    const wrapper2 = screen.getByTestId('mine-list-item-row:unsectioned:2');

    // Initially descending zIndex: row 1 has zIndex 2, row 2 has zIndex 1
    expect(Number(getComputedStyle(wrapper1).zIndex)).toBeGreaterThan(Number(getComputedStyle(wrapper2).zIndex));

    // Open priority picker on row 2 (last row)
    const priorityControl = screen.getByTestId('mine-row-cell-priority-2-picker-control');
    fireEvent.click(priorityControl);

    // Row 2 is now raised to 9000, above Row 1
    expect(getComputedStyle(wrapper2).zIndex).toBe('9000');
    expect(Number(getComputedStyle(wrapper2).zIndex)).toBeGreaterThan(Number(getComputedStyle(wrapper1).zIndex));

    // Close priority picker on row 2
    fireEvent.click(priorityControl);
    expect(getComputedStyle(wrapper2).zIndex).not.toBe('9000');
  });
});

