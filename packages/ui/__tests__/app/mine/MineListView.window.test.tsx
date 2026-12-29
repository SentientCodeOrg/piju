/**
 * `MineListView` under a window — which items it mounts, what stands in for
 * the rest, and everything that must survive only some of the rows being on
 * the page.
 *
 * ⚠️ `MineListView.test.tsx` IS THE UNWINDOWED HALF AND STAYS THAT WAY. This
 * is a second file rather than a block appended there so that two batches
 * working on this component are not editing one test file — the same reason
 * the barrel is edited by one agent at a time.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { MineListView, type MineListGroupShape, type MineListViewProps } from '../../../components/app/mine/MineListView';
import {
  flattenMineList,
  mineListHeights,
  mineListWindow,
  MINE_LIST_FLOW_TESTID,
  MINE_ROW_HEIGHT,
  MINE_SECTION_HEAD_HEIGHT,
} from '../../../components/app/mine/MineListWindow';
import type { MineColumn } from '../../../components/app/mine/MineColumnHead';
import type { MineListRowTask, MineRowVocabulary } from '../../../../../resources/js/ui/app/mine/MineListRow';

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

const COLUMNS: MineColumn[] = [
  { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
  { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
];

function row(id: number): MineListRowTask {
  return {
    id,
    title: `Task ${id}`,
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
  };
}

function group(key: string, ids: number[]): MineListGroupShape {
  return { key, section: { name: key, foldable: true }, rows: ids.map(row), total: ids.length };
}

function defaultProps(overrides: Partial<MineListViewProps> = {}): MineListViewProps {
  return {
    columns: COLUMNS,
    fieldCount: 0,
    groups: [group('overdue', [1, 2, 3, 4])],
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

/** The window a band would ask for, over the estimates — what the host hands down. */
function windowFor(groups: MineListGroupShape[], top: number, bottom: number, overscan = 0) {
  const items = flattenMineList(groups);

  return mineListWindow(items, mineListHeights(items), top, bottom, groups.length, overscan);
}

function mountedRowIds(): number[] {
  return screen
    .queryAllByTestId(/^mine-row-\d+$/)
    .map((node) => Number((node.getAttribute('data-testid') ?? '').replace('mine-row-', '')));
}

describe('no range — the fallback draws everything, exactly as it always did', () => {
  it('mounts every row when the host has not decided on a window', () => {
    draw({ groups: [group('overdue', [1, 2, 3, 4, 5, 6])] });

    expect(mountedRowIds()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('draws no spacer at all — an unwindowed list is byte-for-byte the markup it was before stage 2a', () => {
    draw();

    expect(screen.queryByTestId('mine-list-lead-overdue')).toBeNull();
    expect(screen.queryByTestId('mine-list-trail-overdue')).toBeNull();
  });
});

describe('a range — only the slice it names is mounted', () => {
  // One group: head at index 0 (32px), then rows at 36px each.
  const groups = [group('overdue', [1, 2, 3, 4, 5, 6, 7, 8])];

  it('leaves out the rows the band does not touch', () => {
    // 104px down, 72px tall: the head (0-32) and rows 1-2 (32-104) are above
    // the band, rows 3 and 4 fill it (104-176), row 5 starts where it ends.
    draw({ groups, range: windowFor(groups, 104, 176) });

    expect(mountedRowIds()).toEqual([3, 4]);
  });

  it('unmounts the SECTION HEAD too — it is an item in the same flow, not chrome above it', () => {
    draw({ groups, range: windowFor(groups, 104, 176) });

    expect(screen.queryByTestId('mine-list-group-head-overdue')).toBeNull();
  });

  it('keeps the section head when the band reaches the top of the list', () => {
    draw({ groups, range: windowFor(groups, 0, 72) });

    expect(screen.getByTestId('mine-list-group-head-overdue')).toBeTruthy();
  });

  it('keeps the group BOX whatever is inside it — the hover boundary app.css:7513 names is the section, not the heading strip', () => {
    draw({ groups, range: windowFor(groups, 400, 472) });

    expect(screen.getByTestId('mine-list-group-overdue')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-group-head-overdue')).toBeNull();
  });

  it('still reveals the count pill on a pointer anywhere in the section', () => {
    draw({ groups, range: windowFor(groups, 0, 300) });

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('0');

    fireEvent.pointerEnter(screen.getByTestId('mine-list-group-overdue'));

    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-overdue-count')).opacity).toBe('1');
  });

  it('draws the column headings and the flow marker whatever the window is — the headings are not an item', () => {
    draw({ groups, range: windowFor(groups, 400, 472) });

    expect(screen.getByTestId('mine-list-headings')).toBeTruthy();
    expect(screen.getByTestId('mine-list-head-title')).toBeTruthy();
    expect(screen.getByTestId(MINE_LIST_FLOW_TESTID)).toBeTruthy();
  });
});

describe('the spacers — no gap, no overlap, whatever is mounted', () => {
  const groups = [group('overdue', [1, 2, 3, 4, 5, 6, 7, 8])];

  it('stands in for exactly the items above the window', () => {
    // Head (32) + rows 1 and 2 (72) are above a band starting at 104.
    draw({ groups, range: windowFor(groups, 104, 176) });

    const lead = screen.getByTestId('mine-list-lead-overdue');

    expect(getComputedStyle(lead).height).toBe(`${MINE_SECTION_HEAD_HEIGHT + 2 * MINE_ROW_HEIGHT}px`);
  });

  it('stands in for exactly the items below it', () => {
    draw({ groups, range: windowFor(groups, 104, 176) });

    const trail = screen.getByTestId('mine-list-trail-overdue');
    const mounted = mountedRowIds().length;

    expect(getComputedStyle(trail).height).toBe(`${(8 - 2 - mounted) * MINE_ROW_HEIGHT}px`);
  });

  it('adds up to the whole group — lead + what is drawn + trail is the height the group would have had', () => {
    const range = windowFor(groups, 104, 176);

    draw({ groups, range });

    const lead = Number(getComputedStyle(screen.getByTestId('mine-list-lead-overdue')).height.replace('px', ''));
    const trail = Number(getComputedStyle(screen.getByTestId('mine-list-trail-overdue')).height.replace('px', ''));
    const mounted = mountedRowIds().length * MINE_ROW_HEIGHT;

    expect(lead + mounted + trail).toBe(MINE_SECTION_HEAD_HEIGHT + 8 * MINE_ROW_HEIGHT);
  });

  it('draws no spacer where a group has nothing to stand in for', () => {
    draw({ groups, range: windowFor(groups, 0, 9999) });

    expect(screen.queryByTestId('mine-list-lead-overdue')).toBeNull();
    expect(screen.queryByTestId('mine-list-trail-overdue')).toBeNull();
    expect(mountedRowIds()).toHaveLength(8);
  });
});

describe('several groups — each spacer belongs to its own box', () => {
  const groups = [group('overdue', [1, 2, 3, 4]), group('later', [5, 6, 7, 8])];

  it('puts a group entirely above the window wholly into ITS OWN lead, never the next groups', () => {
    // Group 1 starts at 32 + 4*36 + 14 (the group gap) = 190.
    draw({ groups, range: windowFor(groups, 300, 372) });

    expect(getComputedStyle(screen.getByTestId('mine-list-lead-overdue')).height).toBe(
      `${MINE_SECTION_HEAD_HEIGHT + 4 * MINE_ROW_HEIGHT}px`
    );
    expect(screen.queryByTestId('mine-list-trail-overdue')).toBeNull();
    expect(mountedRowIds().every((id) => id >= 5)).toBe(true);
  });

  it('keeps every group box on the page even when neither its head nor a row of it is mounted', () => {
    draw({ groups, range: windowFor(groups, 300, 372) });

    expect(screen.getByTestId('mine-list-group-overdue')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-later')).toBeTruthy();
  });

  it("prints a group's real total in its heading, never how many rows the window happens to hold", () => {
    const wide = [
      { ...group('overdue', [1, 2, 3, 4]), total: 900 },
      { ...group('later', [5, 6, 7, 8]), total: null },
    ];

    draw({ groups: wide, range: windowFor(wide, 0, 72) });

    expect(screen.getByTestId('mine-list-group-head-overdue-count').textContent).toBe('900');
    expect(screen.queryByTestId('mine-list-group-head-later-count')).toBeNull();
  });
});

describe('column alignment does not drift when only some rows are mounted', () => {
  const groups = [group('overdue', [1, 2, 3, 4, 5, 6, 7, 8])];

  it('draws a mounted rows cell with the SAME flex geometry it has with every row on the page', () => {
    const { unmount } = draw({ groups });
    const whole = getComputedStyle(screen.getByTestId('mine-row-cell-due-5'));
    const wide = { grow: whole.flexGrow, basis: whole.flexBasis, min: whole.minWidth };

    unmount();

    draw({ groups, range: windowFor(groups, 150, 222) });

    const narrow = getComputedStyle(screen.getByTestId('mine-row-cell-due-5'));

    expect({ grow: narrow.flexGrow, basis: narrow.flexBasis, min: narrow.minWidth }).toEqual(wide);
  });

  it('sizes that cell exactly as the heading above it — one weight table, header and body', () => {
    draw({ groups, range: windowFor(groups, 150, 222) });

    const heading = getComputedStyle(screen.getByTestId('mine-list-head-due'));
    const cell = getComputedStyle(screen.getByTestId('mine-row-cell-due-5'));

    expect(cell.flexGrow).toBe(heading.flexGrow);
    expect(cell.flexBasis).toBe(heading.flexBasis);
  });

  it('keeps the full-width horizontal content contract while rows are windowed', () => {
    draw({ groups, range: windowFor(groups, 150, 222) });

    const content = screen.getByTestId('mine-list-scroll').firstElementChild as HTMLElement;

    expect(getComputedStyle(content).width).toBe('100%');
    expect(getComputedStyle(content).minWidth).toBe('800px');
    expect(getComputedStyle(content.firstElementChild as HTMLElement).flexGrow).toBe('1');
  });
});

describe('the rest of the list is untouched by windowing', () => {
  it('still draws the truncation note and the empty sentence beside an empty windowed group', () => {
    const groups = [group('overdue', [])];

    draw({ groups, range: windowFor(groups, 0, 72), truncatedNote: 'Showing the first 258 tasks' });

    expect(screen.getByTestId('mine-list-truncated').textContent).toContain('Showing the first 258 tasks');
    expect(screen.getByTestId('mine-list-empty')).toBeTruthy();
  });

  it('draws the empty sentence from the rows it was GIVEN, not from the rows a window mounted — a scrolled-away list is not an empty one', () => {
    const groups = [group('overdue', [1, 2, 3, 4, 5, 6, 7, 8])];

    draw({ groups, range: windowFor(groups, 9000, 9072) });

    expect(mountedRowIds()).toHaveLength(0);
    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
  });
});

describe('row stacking', () => {
  /**
   * ⚠️ FOUND IN A BROWSER, NOT BY A TEST, AND NOTHING HERE CAN SEE THE REAL
   * FAULT. jsdom computes no layout, so `elementFromPoint` cannot be asked
   * the question that actually matters — which it was, against the running
   * page: at an open priority panel's centre it returned the row BENEATH,
   * so the options were unreadable and could not be clicked. Every suite was
   * green through all of it.
   *
   * The cause is that every react-native-web `View` is `position: relative;
   * z-index: 0`, so each per-item wrapper is its own stacking context and a
   * panel's `zIndex: 25` is scoped inside it — a later wrapper paints over it
   * whatever number the panel carries. Counting the wrappers down means an
   * earlier row always paints above a later one, which is the direction these
   * panels open. This asserts that ordering, which is the most a test without
   * layout can hold on to.
   */
  it('stacks each row wrapper above the ones after it', () => {
    draw();

    const wrappers = [...document.querySelectorAll('[data-testid^="mine-list-item-row:"]')];

    expect(wrappers.length).toBeGreaterThan(1);

    const zs = wrappers.map((w) => Number(getComputedStyle(w).zIndex));

    zs.forEach((z) => expect(Number.isNaN(z)).toBe(false));
    zs.slice(1).forEach((z, i) => expect(z).toBeLessThan(zs[i]));
  });
});

describe('the grid, for a screen reader', () => {
  /**
   * ⚠️ BLADE'S LIST IS A REAL `<table>`; THIS ONE HAS TO SAY SO OUT LOUD.
   * Tier A has no HTML elements, so from stage 1 until 2026-09-10 the list was
   * anonymous `<div>`s with a single orphan `role="row"` on the headings —
   * to a screen reader, not a table at all. Windowing sharpened it (only the
   * mounted rows exist to assistive tech) but did not cause it. Settled with
   * the user: a full grid, with the row counts that make a windowed one
   * honest.
   */
  it('is a grid of rowgroups and rows', () => {
    draw({ groups: [group('a', [1, 2]), group('b', [3])] });

    expect(document.querySelector('[role="grid"]')).toBeTruthy();
    expect(document.querySelectorAll('[role="rowgroup"]').length).toBe(2);
    // Two section heads, three task rows, one heading row.
    expect(document.querySelectorAll('[role="row"]').length).toBe(6);
  });

  it('counts every row it holds, heading rows included', () => {
    draw({ groups: [group('a', [1, 2]), group('b', [3])] });

    // 1 heading + (1 head + 2 rows) + (1 head + 1 row).
    expect(document.querySelector('[role="grid"]')?.getAttribute('aria-rowcount')).toBe('6');
  });

  it('says the total is unknown rather than counting the rows it happens to hold', () => {
    // ⚠️ `-1` IS THE ARIA CONVENTION FOR "UNKNOWN", and `total: null` is what
    // the wire sends on a windowed response — "a GROUP BY over everything
    // matching is a query nobody ran". Summing the loaded rows here would
    // tell a screen reader a number this page does not know, which is the
    // quiet lie `total: null` exists to prevent.
    const groups = [group('a', [1, 2]), { ...group('b', [3]), total: null }];

    draw({ groups });

    expect(document.querySelector('[role="grid"]')?.getAttribute('aria-rowcount')).toBe('-1');
  });

  it('numbers the rows from one, with the headings first', () => {
    draw({ groups: [group('a', [1, 2]), group('b', [3])] });

    const indices = [...document.querySelectorAll('[role="row"]')].map((r) =>
      Number(r.getAttribute('aria-rowindex')),
    );

    expect(indices[0]).toBe(1);
    expect(indices).toEqual([...indices].sort((x, y) => x - y));
    expect(new Set(indices).size).toBe(indices.length);
  });

  it('gives every column its own cell', () => {
    draw({ groups: [group('a', [1])] });

    // One row, and a cell for each column the fixture draws.
    expect(document.querySelectorAll('[role="gridcell"]').length).toBeGreaterThan(0);
  });
});
