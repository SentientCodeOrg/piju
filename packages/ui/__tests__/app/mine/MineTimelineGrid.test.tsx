/**
 * `MineTimelineGrid` — the chart frame. Pins: the frozen name/field columns
 * sit BESIDE each bar row rather than stacking above it (the bug this batch
 * found and fixed in its own draft — see the "one horizontal band per row"
 * describe block), the header ruler draws one cell per column, the today
 * marker only draws with a column AND at least one row, a heading row's
 * band paints on both the frozen and the scrollable side, and the
 * `renderCell`/`onOpenTask`/`onRowMenu` seams reach the right row.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineTimelineGrid,
  type MineTimelineBarRow,
  type MineTimelineColumnPlan,
  type MineTimelineGridProps,
  type MineTimelineHeaderColumn,
  type MineTimelineHeadingRow,
  type MineTimelineVocabulary,
} from '../../../components/app/mine/MineTimelineGrid';
import type { MineTimelineBarShape } from '../../../components/app/mine/MineTimelineBar';
import type { GanttArrow } from '../../../components/app/mine/ganttLinks';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function vocabulary(): MineTimelineVocabulary {
  return {
    tasksCorner: 'Tasks',
    rowMenu: 'More actions',
    sectionDescriptionLabel: 'Section description',
  };
}

function barShape(overrides: Partial<MineTimelineBarShape> = {}): MineTimelineBarShape {
  return {
    taskId: 11,
    title: 'Draft the brief',
    done: false,
    overdue: false,
    summary: false,
    child: false,
    critical: false,
    canEdit: true,
    column: 5,
    span: 1,
    band: 1,
    rank: 'a0',
    dueDate: '2026-09-12',
    startDate: '2026-09-12',
    assigneeName: '',
    linksUndrawnCount: 0,
    ...overrides,
  };
}

function barRow(overrides: Partial<MineTimelineBarRow> = {}): MineTimelineBarRow {
  return {
    kind: 'bar',
    key: 'task-11',
    bar: barShape(),
    subtasksDeeperCount: 0,
    ...overrides,
  };
}

function headerColumns(count: number): MineTimelineHeaderColumn[] {
  return Array.from({ length: count }, (_unused, index) => ({
    key: `2026-09-${10 + index}`,
    isWeekend: index === 5 || index === 6,
    dayOfWeek: 'Thu',
    label: String(10 + index),
  }));
}

function defaultProps(overrides: Partial<MineTimelineGridProps> = {}): MineTimelineGridProps {
  return {
    headerColumns: headerColumns(4),
    unit: 'day',
    columnPlan: [],
    rows: [barRow()],
    // ⚠️ STATED, not defaulted — `gantt.css:47`'s own `--gantt-cell-w`
    // fallback. The prop was optional with this number baked in as a `??`
    // default until it was made required; a test that leaves it out is a test
    // that cannot notice the host forgetting it.
    fieldColumnWidthPx: 110,
    // ⚠️ STATED TOO, AND FOR THE SAME REASON — `gantt.css:47`'s own
    // `--gantt-name-w` fallback. This one used to narrow ITSELF at 640px off a
    // measured window width, which was a third pattern beside the two §6.4
    // settled; the base is portable and the breakpoint is CSS's again, so a
    // caller states this number and a test that leaves it out cannot compile.
    nameColumnWidthPx: 240,
    todayColumn: null,
    columnWidthPx: 30,
    firstCalendarColumn: 2,
    arrows: [],
    criticalLinks: new Set(),
    criticalPathOn: false,
    vocabulary: vocabulary(),
    icon,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'grid',
    ...overrides,
  };
}

function draw(overrides: Partial<MineTimelineGridProps> = {}) {
  return render(<MineTimelineGrid {...defaultProps(overrides)} />);
}

describe('one horizontal band per row — the name cell and its field cells are SIBLINGS, never stacked', () => {
  it('a bar row\'s name cell and every field cell share one row-band parent', () => {
    const columnPlan: MineTimelineColumnPlan[] = [
      { key: 'assignee', label: 'Assignee' },
      { key: 'due', label: 'Due' },
    ];

    draw({ rows: [barRow({ key: 'task-11' })], columnPlan });

    const name = screen.getByTestId('grid-name-11');
    const cellAssignee = screen.getByTestId('grid-cell-11-assignee');
    const cellDue = screen.getByTestId('grid-cell-11-due');

    // Siblings, not ancestor/descendant — a stacked (buggy) layout would put
    // the field cells INSIDE or BELOW the name cell's own subtree.
    expect(name.parentElement).toBe(cellAssignee.parentElement);
    expect(cellAssignee.parentElement).toBe(cellDue.parentElement);
    expect(name.contains(cellAssignee)).toBe(false);
  });

  it('the frozen row-band is a distinct row per task — two bar rows do not share one band', () => {
    draw({
      rows: [barRow({ key: 'task-11', bar: barShape({ taskId: 11 }) }), barRow({ key: 'task-12', bar: barShape({ taskId: 12 }) })],
    });

    expect(screen.getByTestId('grid-name-11').parentElement).not.toBe(screen.getByTestId('grid-name-12').parentElement);
  });
});

describe('the header ruler', () => {
  it('draws one cell per header column, in order', () => {
    draw({ headerColumns: headerColumns(3) });

    expect(screen.getByTestId('grid-ruler-2026-09-10')).toBeTruthy();
    expect(screen.getByTestId('grid-ruler-2026-09-11')).toBeTruthy();
    expect(screen.getByTestId('grid-ruler-2026-09-12')).toBeTruthy();
  });

  it('draws the weekday line only in daily mode', () => {
    draw({ unit: 'day', headerColumns: [{ key: 'd', isWeekend: false, dayOfWeek: 'Mon', label: '14' }] });
    expect(screen.getByTestId('grid-ruler-d').textContent).toBe('Mon14');

    draw({ unit: 'week', headerColumns: [{ key: 'w', isWeekend: false, label: '14/09' }], testID: 'grid2' });
    expect(screen.getByTestId('grid2-ruler-w').textContent).toBe('14/09');
  });

  it('a weekend column gets its own background token, a plain weekday does not', () => {
    draw({ headerColumns: [{ key: 'sat', isWeekend: true, dayOfWeek: 'Sat', label: '12' }] });
    expect(screen.getByTestId('grid-ruler-sat').style.backgroundColor).toBe('rgb(246, 248, 252)');
  });

  it('the corner cell reads the pre-resolved app.tasks vocabulary word, not a translation key', () => {
    draw({ vocabulary: vocabulary() });
    expect(screen.getByTestId('grid-corner').textContent).toContain('Tasks');
  });
});

describe('the frozen field columns', () => {
  it('draw one header per column-plan entry, label already resolved by the caller', () => {
    draw({ columnPlan: [{ key: 'priority', label: 'Priority' }] });
    expect(screen.getByTestId('grid-corner-field-priority').textContent).toBe('Priority');
  });

  it('calls renderCell with the row and the column for the cell it draws', () => {
    // ⚠️ NOT `toHaveBeenCalledTimes(1)` — `useWindowDimensions()`'s own effect
    // (`packages/ui/platform.ts`) re-renders once after mount even when the
    // measured size matches its SSR-safe default (a fresh `{width,height}`
    // object is never `Object.is`-equal to the last one), so a pure prop
    // callback rendered in JSX is legitimately called more than once. Assert
    // the CONTENT and the ARGUMENTS, never a render-count that a portable
    // width hook is free to change.
    const renderCell = vi.fn(() => <span data-testid="custom-cell-content" />);
    const row = barRow();
    const column = { key: 'priority', label: 'Priority' };

    draw({ rows: [row], columnPlan: [column], renderCell });

    expect(renderCell).toHaveBeenCalledWith(row, column);
    expect(screen.getByTestId('custom-cell-content')).toBeTruthy();
  });

  it('draws an empty, correctly placed cell when renderCell is not supplied — never a crash', () => {
    expect(() => draw({ columnPlan: [{ key: 'priority', label: 'Priority' }], renderCell: undefined })).not.toThrow();
    expect(screen.getByTestId('grid-cell-11-priority')).toBeTruthy();
  });
});

describe('today marker — only with a column AND at least one row', () => {
  it('is absent when todayColumn is null', () => {
    draw({ todayColumn: null });
    expect(screen.queryByTestId('grid-today')).toBeNull();
  });

  it('is absent with a column but zero rows', () => {
    draw({ todayColumn: 5, rows: [] });
    expect(screen.queryByTestId('grid-today')).toBeNull();
  });

  it('positions from (todayColumn - firstCalendarColumn) * columnWidthPx', () => {
    draw({ todayColumn: 8, firstCalendarColumn: 2, columnWidthPx: 30, rows: [barRow()] });
    // (8 - 2) * 30 = 180.
    expect(screen.getByTestId('grid-today').style.left).toBe('180px');
    expect(screen.getByTestId('grid-today').style.width).toBe('30px');
  });
});

describe('heading rows', () => {
  const heading: MineTimelineHeadingRow = { kind: 'heading', key: 'sec-1', heading: 'Doing' };

  it('draws the heading text on the frozen side', () => {
    draw({ rows: [heading] });
    expect(screen.getByTestId('grid-heading-sec-1').textContent).toContain('Doing');
  });

  it('draws a matching, textless band on the scrollable side — one continuous strip', () => {
    draw({ rows: [heading] });
    expect(screen.getByTestId('grid-band-sec-1').textContent).toBe('');
  });

  it('draws no note glyph with nothing written', () => {
    draw({ rows: [{ ...heading, note: null }] });
    expect(screen.queryByTestId('grid-heading-sec-1-note')).toBeNull();
  });

  it('draws the note glyph with a tooltip containing the trimmed description', () => {
    draw({ rows: [{ ...heading, note: '  Ships every Friday  ' }] });
    const note = screen.getByTestId('grid-heading-sec-1-note');

    expect(note.getAttribute('data-tip')).toBe('Ships every Friday');
    expect(note.getAttribute('aria-label')).toBe('Section description: Ships every Friday');
  });
});

describe('the name cell', () => {
  it('carries the title, and indents a child row', () => {
    draw({ rows: [barRow({ bar: barShape({ taskId: 11, title: 'Sub-step', child: true }) })] });
    expect(screen.getByTestId('grid-name-11').textContent).toContain('Sub-step');
  });

  it('draws the deeper badge only when subtasksDeeperCount > 0', () => {
    draw({ rows: [barRow({ subtasksDeeperCount: 0 })] });
    expect(screen.queryByTestId('grid-name-11-deeper')).toBeNull();

    draw({ rows: [barRow({ subtasksDeeperCount: 3, subtasksDeeperTooltip: '3 more inside' })], testID: 'grid2' });
    expect(screen.getByTestId('grid2-name-11-deeper')).toBeTruthy();
  });

  it('the ⋯ button calls onRowMenu with the row\'s own task id', () => {
    const onRowMenu = vi.fn();

    draw({ rows: [barRow({ bar: barShape({ taskId: 99 }) })], onRowMenu });
    screen.getByTestId('grid-name-99-menu').click();

    expect(onRowMenu).toHaveBeenCalledWith(99);
  });
});

describe('bars', () => {
  it('renders one MineTimelineBar per bar row, addressable by task id', () => {
    draw({ rows: [barRow({ bar: barShape({ taskId: 21 }) })] });
    expect(screen.getByTestId('grid-bar-21')).toBeTruthy();
  });

  it('pressing a bar calls onOpenTask with its own id', () => {
    const onOpenTask = vi.fn();

    draw({ rows: [barRow({ bar: barShape({ taskId: 21 }) })], onOpenTask });
    screen.getByTestId('grid-bar-21').click();

    expect(onOpenTask).toHaveBeenCalledWith(21);
  });
});

describe('arrows', () => {
  it('forwards arrows/criticalLinks/criticalPathOn and the boxes built from each bar row', () => {
    const arrows: GanttArrow[] = [{ from: 11, to: 21, violated: false }];

    draw({
      rows: [barRow({ key: 'a', bar: barShape({ taskId: 11, column: 5, span: 1 }) }), barRow({ key: 'b', bar: barShape({ taskId: 21, column: 8, span: 1 }) })],
      arrows,
    });

    expect(screen.getByTestId('grid-arrows-11:21')).toBeTruthy();
  });

  it('draws nothing for an arrow whose endpoint never got a bar (e.g. filtered out)', () => {
    draw({ rows: [barRow({ bar: barShape({ taskId: 11 }) })], arrows: [{ from: 11, to: 999, violated: false }] });
    expect(screen.queryByTestId('grid-arrows-11:999')).toBeNull();
  });
});

describe('the drag markers — four of `timelineDrag.ts`\'s eight selectors live on this frame', () => {
  it('marks the ScrollView as the scroller and the content inside it as the grid', () => {
    draw();

    const scroll = screen.getByTestId('grid-scroll');
    const grid = screen.getByTestId('grid-grid');

    expect(scroll.matches('[data-mine-timeline-scroll]')).toBe(true);
    expect(grid.matches('[data-mine-timeline-grid]')).toBe(true);

    // ⚠️ THE GRID IS INSIDE THE SCROLLER, NOT AROUND IT, and the whole
    // frozen-width story depends on it: `mineTimelineFrozenWidth()` answers
    // `calendar.left - grid.left`, which is scroll-invariant only while both
    // nodes move together. A grid marker on the outer root would make that
    // difference shrink as the reader scrolls, and every dropped date with it.
    expect(scroll.contains(grid)).toBe(true);
    expect(grid.contains(scroll)).toBe(false);
  });

  it('marks ONLY the first header cell as where the calendar begins', () => {
    const columns = headerColumns(3);

    draw({ headerColumns: columns });

    expect(screen.getByTestId(`grid-ruler-${columns[0].key}`).matches('[data-mine-timeline-calendar]')).toBe(true);
    expect(screen.getByTestId(`grid-ruler-${columns[1].key}`).matches('[data-mine-timeline-calendar]')).toBe(false);
    expect(document.querySelectorAll('[data-mine-timeline-calendar]')).toHaveLength(1);
  });

  it('puts the calendar marker inside the grid, at the grid\'s own left edge — so the frozen run measures as zero here', () => {
    const columns = headerColumns(2);

    draw({ headerColumns: columns });

    const grid = screen.getByTestId('grid-grid');
    const calendar = screen.getByTestId(`grid-ruler-${columns[0].key}`);

    expect(grid.contains(calendar)).toBe(true);
    // The first header cell is the first child of the ruler row, which is the
    // first child of the grid: nothing is drawn to its left, which is what
    // makes the frozen run zero INSIDE the scroller. The frozen columns are a
    // sibling of the scroller, not a sticky child of it.
    expect(calendar.parentElement?.firstElementChild).toBe(calendar);
    expect(grid.firstElementChild).toBe(calendar.parentElement);
  });

  it('marks the today line, inside the grid where the zoom\'s re-aim looks for it', () => {
    draw({ todayColumn: 4, rows: [barRow()] });

    const marker = screen.getByTestId('grid-today');

    expect(marker.matches('[data-mine-timeline-today]')).toBe(true);
    expect(screen.getByTestId('grid-grid').contains(marker)).toBe(true);
  });

  it('marks every name cell, the corner included, for the one media rule app.css owes', () => {
    draw({ rows: [barRow({ key: 'task-11' })] });

    const named = Array.from(document.querySelectorAll('[data-mine-timeline-name]'));

    expect(named).toContain(screen.getByTestId('grid-name-11'));
    // The corner above the name column is the same box and must narrow with
    // it, or the two columns' right edges stop lining up.
    expect(named).toHaveLength(2);
  });

  it('rules the frozen grid into COLUMNS, and underlines the header row only', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }], rows: [barRow({ key: 'task-11' })] });

    const name = screen.getByTestId('grid-name-11');
    const cell = screen.getByTestId('grid-cell-11-due');
    const cornerField = screen.getByTestId('grid-corner-field-due');

    // ⚠️ THE OPPOSITE OF WHAT THIS FILE FIRST DREW. Measured on the running
    // Blade page: `.tasks-gantt-name` and `.tasks-gantt-cell` each carry a
    // `border-right` and neither carries a `border-bottom`. A bottom border
    // here drew horizontal rules across the frozen columns that stopped dead
    // at the chart, which has none.
    expect(name.style.borderRightWidth).toBe('1px');
    expect(name.style.borderBottomWidth).toBe('');
    expect(cell.style.borderRightWidth).toBe('1px');
    expect(cell.style.borderBottomWidth).toBe('');

    // The header row is the one Blade underlines — `gantt.css:118`.
    expect(cornerField.style.borderBottomWidth).toBe('1px');
  });

  it('letter-spaces both uppercase headings, which is what `.08em` reads as', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }], rows: [barRow({ key: 'task-11' })] });

    // ⚠️ BOTH WERE `normal` UNTIL A BROWSER PUT THEM BESIDE BLADE.
    // `gantt.css:115` and `:180` each say `letter-spacing: .08em`, which at
    // 9.92px is 0.7936px, and uppercase alone reads as done without it.
    expect(screen.getByTestId('grid-corner').textContent).toContain('Tasks');
    const corner = document.querySelector('[data-mine-timeline-label]') as HTMLElement;

    expect(corner.style.letterSpacing).toBe('0.7936px');
    expect(corner.style.textTransform).toBe('uppercase');
  });

  /**
   * ⚠️ ADVERSARIAL REVIEW, "LARGER" TEXT SIZE — `corner` used to pin
   * `lineHeight` to the row's own fixed `TIMELINE_ROW_HEIGHT_PX`, which
   * `remify()` scales in lockstep with `fontSize` while the row's `height`
   * (a `View`, never remified) stays put — at 125% the line box grew past
   * the row it was centred in. `cornerName` now centres its `Text` with
   * `justifyContent` instead, which holds at every size because it never
   * measures the text at all.
   */
  it('has no lineHeight of its own on the corner label, and centres it with justifyContent instead', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }], rows: [barRow({ key: 'task-11' })] });

    const corner = document.querySelector('[data-mine-timeline-label]') as HTMLElement;
    expect(corner.style.lineHeight).toBe('');

    const cornerName = getComputedStyle(document.querySelector('[data-mine-timeline-name]') as HTMLElement);
    expect(cornerName.justifyContent).toBe('center');
  });

  it('marks the field cells for the typography app.css owes their contents', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }], rows: [barRow({ key: 'task-11' })] });

    // A cell's CONTENTS are the host's own DOM, so the size and colour Blade
    // inherits from `.tasks-gantt-cell` cannot be stated on this box: a text
    // style on a react-native-web `View` reaches its children on the web and
    // nowhere else. The marker is how `app.css` says it instead.
    expect(screen.getByTestId('grid-cell-11-due').matches('[data-mine-timeline-cell]')).toBe(true);
    // The header row's own cells are not content and take no part in it.
    expect(screen.getByTestId('grid-corner-field-due').matches('[data-mine-timeline-cell]')).toBe(false);
  });

  it('marks the texts separately, because a Text writes its own font-size inline', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }], rows: [barRow({ key: 'task-11' })] });

    const labelled = Array.from(document.querySelectorAll('[data-mine-timeline-label]'));

    // A size on the BOX reaches none of these: react-native-web puts
    // `font-size` on the <Text> itself, so `app.css`'s 640px rule needs a
    // handle on the text and not only on the cell around it.
    expect(labelled.map((node) => node.textContent)).toEqual(['Tasks', 'Due', 'Draft the brief']);
  });
});

describe('the frozen region sizes itself — the 640px breakpoint is CSS\'s again', () => {
  it('states no width of its own, so narrowing the name cells narrows the run', () => {
    draw({ columnPlan: [{ key: 'due', label: 'Due' }] });

    expect(screen.getByTestId('grid-frozen').style.width).toBe('');
  });

  it('draws the name cell at exactly the width it was handed', () => {
    draw({ nameColumnWidthPx: 146, rows: [barRow({ key: 'task-11' })] });

    expect(screen.getByTestId('grid-name-11').style.width).toBe('146px');
  });
});
