/**
 * `TimelineHost` — `/mine?view=timeline`'s container: the chart-layout
 * arithmetic that used to live in `timeline.blade.php`'s own `@php` block,
 * the eight-marker DOM vocabulary `timelineDrag.ts` binds against, the
 * `criticalOf()` walk order, the whole-view re-ask on a landed drag, the three
 * toolbar controls, and `gantt-cell.blade.php`'s own five cells.
 *
 * ⚠️ THE REAL `MineTimelineGrid`/`MineTimelineBar`/`MineTimelineArrows`
 * RENDER, UNMOCKED — `CalendarHost.test.tsx`'s own choice, for its own reason:
 * "a marker asserted against a hand-built stand-in proves nothing about what
 * the sibling batch actually shipped", and the markers are this round's whole
 * point. Every selector below is read from `timelineDrag.ts`'s own exported
 * constants rather than retyped, so a rename there fails this file rather than
 * the running page.
 *
 * ⚠️ `timelineDrag.ts` IS MOCKED AT ITS `arm*` BOUNDARY ONLY, exactly as
 * `CalendarHost.test.tsx` mocks `chipDrag`/`spanDrag`: this file asserts the
 * host arms the right node with handlers that reconcile state correctly, and
 * whether the engine's own selectors match a real pointer is that file's own
 * suite's job. `useMineTimelineZoom`/`useMineTimelineDetail`/
 * `useMineCalendarShell`/`useMineRowMenu` all run for real.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
// ⚠️ `node:fs`, NOT `?raw`, AND THE `@ts-expect-error` IS THIS PROGRAM'S OWN —
// `HabitsView.test.tsx:11-23` measured both halves for the same job: vitest
// stubs a `.css` import to an empty string whatever the query, so a rule can
// only be read off disk; and this tsconfig's `types` field names `vite/client`
// alone, so `node:fs` has no module declaration to find.
// @ts-expect-error - no Node types in this program's tsconfig.
import { readFileSync } from 'node:fs';
import '../../../dueLabel';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, armSpy, disarmSpy, openRowMenuSpy, criticalOfSpy, loadRowCursorSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  armSpy: vi.fn(),
  disarmSpy: vi.fn(),
  openRowMenuSpy: vi.fn(),
  criticalOfSpy: vi.fn(),
  loadRowCursorSpy: vi.fn(() => Promise.resolve()),
}));

vi.mock('@inertiajs/react', () => ({ router: { visit: routerVisitSpy } }));

const { openQuickAddSpy } = vi.hoisted(() => ({ openQuickAddSpy: vi.fn() }));
vi.mock('../../../chrome/quickAddStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../chrome/quickAddStore')>()),
  openQuickAdd: openQuickAddSpy,
}));

vi.mock('../timelineDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../timelineDrag')>();

  return { ...actual, armMineTimelineDrag: armSpy, disarmMineTimelineDrag: disarmSpy };
});

// ⚠️ THE PATH IS THE TEST FILE'S, NOT THE HOST'S — `vi.mock` resolves against
// the file it is written in, so `../../seams` (which is what `TimelineHost.tsx`
// itself imports) would mock a module that does not exist and leave the real
// seam wired, silently.
vi.mock('../../../seams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../seams')>();

  return { ...actual, openRowMenu: openRowMenuSpy };
});

// ⚠️ MOCKED AT THE LOADER, NOT BELOW IT, exactly as `ListHost.test.tsx:35`
// does: the real `loadRowCursor()` dynamically imports `resources/js/app`'s
// classic scripts, which this program excludes and vitest cannot evaluate.
// What this file asserts is that the host CALLS it — the walk itself is
// `resources/js/web/cursor/__tests__/row.test.ts`'s own suite.
vi.mock('../../../rowCursor', () => ({ loadRowCursor: loadRowCursorSpy }));

vi.mock('@piju/ui/components/app/mine/criticalPath', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@piju/ui/components/app/mine/criticalPath')>();

  criticalOfSpy.mockImplementation(actual.criticalOf);

  return { ...actual, criticalOf: criticalOfSpy };
});

import {
  MINE_TIMELINE_BAR_SELECTOR,
  MINE_TIMELINE_CALENDAR_SELECTOR,
  MINE_TIMELINE_GRID_SELECTOR,
  MINE_TIMELINE_GRIP_SELECTOR,
  MINE_TIMELINE_SCROLL_SELECTOR,
  MINE_TIMELINE_SUMMARY_ATTR,
  MINE_TIMELINE_TODAY_SELECTOR,
  type MineTimelineDragHandlers,
} from '../timelineDrag';
import {
  mineTimelineBarAt,
  mineTimelineChart,
  mineTimelineColumnPlan,
  mineTimelineCriticalKey,
  mineTimelineDatesOfChildren,
  mineTimelineHeaderColumns,
  mineTimelineLabelOffset,
  mineTimelineTodayColumn,
  shortDate,
  TimelineHost,
} from '../TimelineHost';
import type {
  MineFieldDefinition,
  MineFilters,
  MineSection,
  MineTaskRow,
  MineTimelineChrome,
  MineTimelineProps,
} from '../props';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
  window.localStorage.clear();
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────
// Fixtures — one window (2026-09-01..30, daily), four shapes of row: a
// two-date bar, a ONE-DATE bar, a dateless parent drawn as a summary over its
// dated child, and a branch with no dates anywhere (the undated pile).
// ─────────────────────────────────────────────────────────────────────────

function filters(over: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null,
    creator: null,
    priority: null,
    kind: null,
    label: null,
    search: null,
    hideDone: false,
    pinned: false,
    held: false,
    due: null,
    created: null,
    modified: null,
    completed: null,
    space: null,
    workspace: null,
    field: null,
    fieldOp: null,
    fieldValue: null,
    fieldType: null,
    fieldIds: [],
    ...over,
  };
}

const CHROME: MineTimelineChrome = {
  space: 'Board',
  timelineZoom: 'Chart zoom',
  timelineZoomIn: 'Zoom in',
  timelineZoomOut: 'Zoom out',
  ganttDetail: 'Chart detail',
  ganttCritical: 'Critical path',
  ganttCriticalShort: 'Path',
  ganttSummaryOf: 'Spans its sub-tasks',
  noDueDate: 'No due date',
};

const STAGE: MineFieldDefinition = {
  id: 7,
  tenant_id: 1,
  space_id: 4,
  name: 'Stage',
  client_token: null,
  type: 'select',
  template_key: 'stage',
  options: '["Doing","Done"]',
  rank: 'a0',
  created_by: null,
  created_at: null,
  updated_at: null,
};

const SECTIONS: MineSection[] = [{ id: 1, name: 'To do', description: '  The near stuff  ' }];

function task(over: Partial<MineTaskRow> & { id: number; title: string }): MineTaskRow {
  return { spaceId: 4, ...over };
}

function basePage(over: Partial<MineTimelineProps> & { truncatedNote?: string | null; url?: string } = {}) {
  const { truncatedNote = null, url = '/mine?view=timeline', ...rest } = over;

  return {
    view: 'timeline' as const,
    scope: 'all' as const,
    sort: { key: 'manual', direction: 'asc' as const, sorts: [] },
    filters: filters(),
    sortOptions: ['manual'],
    grouping: { key: 'section' },
    groupOptions: ['section'],
    sortQuery: [] as [],

    savedViews: [],
    savedViewCurrent: null,
    savedViewState: '',
    bareUrlClaimed: false,

    workspaceColumn: false,
    workspaces: [] as [],
    workspaceLens: null,

    rememberState: null,
    rememberSpaceId: 4,
    liveSpaceIds: [4],

    canEdit: true as const,
    editableSpaceIds: [4],
    bodyClass: 'tasks-page',

    labels: [
      { id: 9, name: 'Urgent bits', space_id: null, color: '#ff0000', tenant_id: 1, client_token: null, created_at: null, created_by: null },
    ],
    mineLabels: [],
    spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true as const }],
    space: { id: 4, name: 'My tasks' },

    readerNow: '2026-09-10T09:00:00+00:00',

    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 900,
    total: 5,
    fetchMoreOnly: ['tasks', 'window', 'dependencyLinks', 'subtasksByParent'],
    ownSummary: { count: 5, total: 5 },
    assignedSummary: { count: 1, total: 1, label: 'Assigned to you' },

    tasks: [
      task({ id: 11, title: 'Draft the brief', sectionId: 1, startDate: '2026-09-03', dueDate: '2026-09-05', priority: 'high', canEdit: true, rank: 'a0', labelIds: [9], assignedTo: 3 }),
      // ⚠️ ONE DATE. `TimelineWindow::bar()` draws it as a one-day bar, and
      // `mayMove()` arms on it — the bug the whole engine exists to avoid.
      task({ id: 12, title: 'Review the brief', dueDate: '2026-09-08', canEdit: true, rank: 'a1' }),
      // A dateless parent whose child IS dated: the hollow summary bracket.
      task({ id: 13, title: 'Launch', sectionId: 1, canEdit: true, rank: 'a2' }),
      // Nothing dated anywhere in the branch: the pile under the chart.
      task({ id: 15, title: 'Someday', sectionId: 1, canEdit: true, rank: 'a3', priority: 'low' }),
    ],
    assignedGroup: { tasks: [task({ id: 21, title: 'Somebody else’s board', dueDate: '2026-09-20', rank: 'b0' })] },
    people: { '3': { name: 'Ali Ricciuti', initials: 'AR' } },
    sections: SECTIONS,
    columnOrder: [
      // Not drawable on this chart at all — `timeline.blade.php:106-108` drops
      // a key that is neither a field nor one of the five built-ins.
      { key: 'title', hidden: false },
      { key: 'assignee', hidden: false },
      { key: 'due', hidden: false },
      { key: 'priority', hidden: false },
      { key: 'space', hidden: false },
      { key: 'field.7', hidden: false },
      // Hidden columns are left out entirely, never drawn `hidden`.
      { key: 'label', hidden: true },
    ],
    fields: [STAGE],
    fieldValues: { '11': { '7': 'Doing' } },
    colourMap: { '7': { name: 'Stage', colors: { Doing: '#336699' } } },
    assignable: [],
    window: { start: '2026-09-01T00:00:00+00:00', end: '2026-09-30T00:00:00+00:00', days: 30, unit: 'day' as const, columns: 30 },
    dependencyLinks: [{ blocker: 11, blocked: 12 }],
    subtasks: { '14': task({ id: 14, title: 'Book the room', startDate: '2026-09-10', dueDate: '2026-09-12', canEdit: true, rank: 'a2a' }) },
    subtasksByParent: { '13': [14] },
    // ⚠️ THE SERVER'S OWN NUMBER, not one derivable from the two keys above —
    // `subtasksByParent` is pruned to one level, so 14's own children can only
    // reach the chart this way. `MineWire::subtasksDeeperFor()`.
    subtasksDeeper: { '14': 2 },

    timelineChrome: CHROME,
    truncatedNote,
    url,
    ...rest,
  };
}

function renderHost(over: Parameters<typeof basePage>[0] = {}) {
  const page = basePage(over);

  render(<TimelineHost page={page} icon={icon} />);

  return { page };
}

/** The handlers the host armed the engine with — the object `timelineDrag.ts` would re-read at gesture time. */
function armedHandlers(): MineTimelineDragHandlers {
  expect(armSpy).toHaveBeenCalled();

  return armSpy.mock.calls[armSpy.mock.calls.length - 1][1] as MineTimelineDragHandlers;
}

// ─────────────────────────────────────────────────────────────────────────
// `TimelineWindow`, in TypeScript.
// ─────────────────────────────────────────────────────────────────────────

describe('mineTimelineBarAt — TimelineWindow::bar(), ported', () => {
  const win = ['2026-09-01', '2026-09-30'] as const;

  it('places a two-date bar from the window start, 1-based and past the label columns', () => {
    // 2026-09-03 is two days in; labelOffset(1 + 5 kept columns) = 7.
    expect(mineTimelineBarAt('2026-09-03', '2026-09-05', win[0], win[1], 'day', 6)).toEqual({ column: 2 + 7, span: 3 });
  });

  it('draws ONE date as a one-day bar on that date, never from the window edge', () => {
    expect(mineTimelineBarAt(null, '2026-09-08', win[0], win[1], 'day', 1)).toEqual({ column: 7 + 2, span: 1 });
    expect(mineTimelineBarAt('2026-09-08', null, win[0], win[1], 'day', 1)).toEqual({ column: 7 + 2, span: 1 });
  });

  it('answers null for a task with no dates at all', () => {
    expect(mineTimelineBarAt(null, null, win[0], win[1], 'day', 1)).toBeNull();
  });

  it('never draws a bar backwards — a start after its due collapses onto the due date', () => {
    expect(mineTimelineBarAt('2026-09-09', '2026-09-04', win[0], win[1], 'day', 1)).toEqual({ column: 3 + 2, span: 1 });
  });

  it('clips at the window rather than dropping the row', () => {
    expect(mineTimelineBarAt('2026-08-20', '2026-09-02', win[0], win[1], 'day', 1)).toEqual({ column: 2, span: 2 });
    expect(mineTimelineBarAt('2026-09-29', '2026-10-20', win[0], win[1], 'day', 1)).toEqual({ column: 30, span: 2 });
  });

  it('drops a bar entirely outside the window', () => {
    expect(mineTimelineBarAt('2026-07-01', '2026-07-05', win[0], win[1], 'day', 1)).toBeNull();
    expect(mineTimelineBarAt('2026-11-01', '2026-11-05', win[0], win[1], 'day', 1)).toBeNull();
  });

  it('divides by 7 on a weekly window', () => {
    // 2026-09-16 is 15 days in → floor(15/7) = 2 columns in.
    expect(mineTimelineBarAt('2026-09-16', '2026-09-16', win[0], '2027-01-01', 'week', 1)).toEqual({ column: 2 + 2, span: 1 });
  });
});

describe('mineTimelineLabelOffset / mineTimelineTodayColumn', () => {
  it('is max(1, labelColumns) + 1 — the one place the +2 lives', () => {
    expect(mineTimelineLabelOffset(1)).toBe(2);
    expect(mineTimelineLabelOffset(6)).toBe(7);
    expect(mineTimelineLabelOffset(0)).toBe(2);
  });

  it('places today, and answers null off the window', () => {
    expect(mineTimelineTodayColumn('2026-09-10', '2026-09-01', '2026-09-30', 'day', 1)).toBe(9 + 2);
    expect(mineTimelineTodayColumn('2026-10-10', '2026-09-01', '2026-09-30', 'day', 1)).toBeNull();
    expect(mineTimelineTodayColumn('2026-08-10', '2026-09-01', '2026-09-30', 'day', 1)).toBeNull();
  });
});

describe('mineTimelineHeaderColumns — TimelineWindow::columns() plus the two formats Blade prints', () => {
  it('says the day of the month under a short weekday, daily', () => {
    const cells = mineTimelineHeaderColumns('2026-09-01', 'day', 3, 'en');

    expect(cells.map((cell) => cell.key)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
    expect(cells[0].label).toBe('1');
    expect(cells[0].dayOfWeek).toBe('Tue');
  });

  it('says d/m, zero-padded, weekly — and never calls a weekly column "the weekend"', () => {
    const cells = mineTimelineHeaderColumns('2026-09-01', 'week', 2, 'en');

    expect(cells[1].key).toBe('2026-09-08');
    expect(cells[1].label).toBe('08/09');
    expect(cells.every((cell) => !cell.isWeekend)).toBe(true);
  });

  it('marks Saturday and Sunday on a daily window', () => {
    const cells = mineTimelineHeaderColumns('2026-09-04', 'day', 4, 'en');

    // 2026-09-04 is a Friday.
    expect(cells.map((cell) => cell.isWeekend)).toEqual([false, true, true, false]);
  });
});

describe('mineTimelineColumnPlan — $ganttPlan', () => {
  it('keeps the reader\'s order, drops a hidden column and one this chart cannot draw, and names a field by the field', () => {
    const plan = mineTimelineColumnPlan(
      [
        { key: 'title', hidden: false },
        { key: 'due', hidden: false },
        { key: 'label', hidden: true },
        { key: 'field.7', hidden: false },
        { key: 'field.99', hidden: false },
      ],
      [STAGE],
      { due: 'Due', label: 'Labels' }
    );

    expect(plan.map((column) => column.key)).toEqual(['due', 'field.7']);
    expect(plan[1].label).toBe('Stage');
    expect(plan[1].field).toBe(STAGE);
    expect(plan[0].field).toBeNull();
  });
});

describe('mineTimelineChart — the @php block', () => {
  const input = {
    tasks: [
      task({ id: 12, title: 'Unsectioned', dueDate: '2026-09-08' }),
      task({ id: 11, title: 'Sectioned', sectionId: 1, startDate: '2026-09-03', dueDate: '2026-09-05' }),
      task({ id: 13, title: 'Parent', sectionId: 1 }),
      task({ id: 15, title: 'Nothing dated', sectionId: 1 }),
    ],
    assigned: [task({ id: 21, title: 'Elsewhere', dueDate: '2026-09-20' })],
    assignedLabel: 'Assigned to you',
    sections: SECTIONS,
    unsectionedLabel: 'No section',
    subtasks: { '14': task({ id: 14, title: 'Child', startDate: '2026-09-10', dueDate: '2026-09-12' }) },
    subtasksByParent: { '13': [14] },
    subtasksDeeper: { '14': 2 },
    windowStart: '2026-09-01',
    windowEnd: '2026-09-30',
    unit: 'day' as const,
    labelColumns: 1,
  };

  it('draws the unsectioned band first, then each section, then the assigned arm', () => {
    const chart = mineTimelineChart(input);

    expect(chart.rows.filter((row) => row.kind === 'heading').map((row) => (row.kind === 'heading' ? row.heading : ''))).toEqual([
      'No section',
      'To do',
      'Assigned to you',
    ]);
  });

  it('takes the "N deeper" badge from the server\'s own count, never from subtasksByParent', () => {
    const chart = mineTimelineChart(input);
    const child = chart.rows.find((row) => row.kind === 'bar' && row.task.id === 14);

    // ⚠️ 2, WHICH `subtasksByParent` CANNOT SAY. That map is `{ '13': [14] }`
    // — pruned to one level below a kept parent, so 14 never appears in it as
    // a parent however many children it has, and counting it answers 0 for
    // every child on every chart. That is what the React chart drew next to a
    // row Blade badged, until `MineWire::subtasksDeeperFor()` shipped the
    // number. `timeline.blade.php:498` reads the controller's unpruned tree.
    expect(child?.kind === 'bar' && child.deeper).toBe(2);
  });

  it('badges no child the server said nothing about', () => {
    const chart = mineTimelineChart({ ...input, subtasksDeeper: [] });
    const child = chart.rows.find((row) => row.kind === 'bar' && row.task.id === 14);

    expect(child?.kind === 'bar' && child.deeper).toBe(0);
  });

  it('nests a dated child under its parent and draws the dateless parent as a summary over the child\'s span', () => {
    const chart = mineTimelineChart(input);
    const parent = chart.rows.find((row) => row.kind === 'bar' && row.task.id === 13);
    const child = chart.rows.find((row) => row.kind === 'bar' && row.task.id === 14);

    expect(parent?.kind === 'bar' && parent.summary).toBe(true);
    expect(parent?.kind === 'bar' && parent.dates).toEqual({ start: '2026-09-10', due: '2026-09-12' });
    expect(child?.kind === 'bar' && child.child).toBe(true);
    // The parent's OWN dates stay empty — the bracket is a claim about the
    // children, and `$ganttBars` must carry the drawn ones so the critical
    // path and the arrows agree with what is on screen.
    expect(chart.bars[13]).toEqual({ start: '2026-09-10', due: '2026-09-12' });
  });

  it('puts a branch with nothing dated under the chart, once', () => {
    const chart = mineTimelineChart(input);

    expect(chart.undated.map((row) => row.id)).toEqual([15]);
    expect(chart.rows.some((row) => row.kind === 'bar' && row.task.id === 15)).toBe(false);
  });

  it('numbers the bands 1-up and stamps each row with its own', () => {
    const chart = mineTimelineChart(input);
    const bands = chart.rows.flatMap((row) => (row.kind === 'bar' ? [[row.task.id, row.band]] : []));

    expect(bands).toEqual([
      [12, 1],
      [11, 2],
      [13, 2],
      [14, 2],
      [21, 3],
    ]);
  });

  it('answers `order` as the DRAWN ROW ORDER, which is not ascending id', () => {
    const chart = mineTimelineChart(input);

    // 12 draws first (unsectioned band), and the child 14 follows its parent
    // 13 — an ascending-id walk would answer 11, 12, 13, 14, 21 and mark a
    // different set of tasks on a tie.
    expect(chart.order).toEqual([12, 11, 13, 14, 21]);
    expect(chart.order).not.toEqual([...chart.order].sort((a, b) => a - b));
  });

  it('draws no heading over a section whose every task is undated', () => {
    const chart = mineTimelineChart({
      ...input,
      tasks: [task({ id: 15, title: 'Nothing dated', sectionId: 1 })],
      assigned: [],
    });

    expect(chart.rows).toEqual([]);
    expect(chart.undated.map((row) => row.id)).toEqual([15]);
  });

  it('trims a section note and answers null for a blank one', () => {
    const chart = mineTimelineChart(input);
    const heading = chart.rows.find((row) => row.kind === 'heading' && row.heading === 'To do');

    expect(heading?.kind === 'heading' && heading.note).toBe('The near stuff');
  });

  it('lists an undated CHILD under the chart while its parent still draws', () => {
    const chart = mineTimelineChart({
      ...input,
      subtasks: {
        '14': task({ id: 14, title: 'Child', startDate: '2026-09-10', dueDate: '2026-09-12' }),
        '16': task({ id: 16, title: 'Undated child' }),
      },
      subtasksByParent: { '13': [14, 16] },
    });

    expect(chart.undated.map((row) => row.id)).toEqual([16, 15]);
  });
});

describe('mineTimelineDatesOfChildren', () => {
  it('spans the earliest start to the latest end, reading one date as a moment', () => {
    expect(
      mineTimelineDatesOfChildren([
        task({ id: 1, title: 'a', startDate: '2026-09-10', dueDate: '2026-09-12' }),
        task({ id: 2, title: 'b', dueDate: '2026-09-20' }),
      ])
    ).toEqual({ start: '2026-09-10', due: '2026-09-20' });
  });

  it('answers null when nothing under it is dated', () => {
    expect(mineTimelineDatesOfChildren([task({ id: 1, title: 'a' })])).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The rendered chart.
// ─────────────────────────────────────────────────────────────────────────

describe('the marker vocabulary — every selector `timelineDrag.ts` exports, on the node it expects', () => {
  it('renders the grid inside the scroller, the calendar marker, the today line and one bar per drawn row', () => {
    renderHost();

    const scroll = document.querySelector(MINE_TIMELINE_SCROLL_SELECTOR);
    const grid = document.querySelector(MINE_TIMELINE_GRID_SELECTOR);
    const calendar = document.querySelector(MINE_TIMELINE_CALENDAR_SELECTOR);

    expect(scroll).not.toBeNull();
    expect(grid).not.toBeNull();
    expect(calendar).not.toBeNull();
    expect(scroll?.contains(grid as Node)).toBe(true);
    expect(grid?.contains(calendar as Node)).toBe(true);
    expect(document.querySelector(MINE_TIMELINE_TODAY_SELECTOR)).not.toBeNull();

    // 11, 12, 13 (summary), 14 (child), 21 (assigned) — never 15, which has no
    // dates anywhere in its branch.
    // ⚠️ IN CHART ORDER, WHICH IS NOT ASCENDING ID: the unsectioned band is
    // drawn FIRST (12), then the section (11, then the summary 13 with its
    // child 14 under it), then the assigned arm (21). This is the same order
    // `criticalOf()` is handed below, and the reason it has to be.
    const bars = Array.from(document.querySelectorAll(MINE_TIMELINE_BAR_SELECTOR)).map((bar) => bar.getAttribute('data-task-id'));

    expect(bars).toEqual(['12', '11', '13', '14', '21']);
  });

  it('refuses a summary bar the gesture by attribute, and gives an editable ordinary bar its two grips', () => {
    renderHost();

    const summary = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="13"]`);
    const ordinary = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`);

    expect(summary?.hasAttribute(MINE_TIMELINE_SUMMARY_ATTR)).toBe(true);
    expect(summary?.querySelectorAll(MINE_TIMELINE_GRIP_SELECTOR)).toHaveLength(0);
    expect(ordinary?.hasAttribute(MINE_TIMELINE_SUMMARY_ATTR)).toBe(false);
    expect(ordinary?.querySelectorAll(MINE_TIMELINE_GRIP_SELECTOR)).toHaveLength(2);
  });

  it('gives a ONE-DATE bar both attributes, one empty, so the engine still arms on it', () => {
    renderHost();

    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="12"]`);

    expect(bar?.getAttribute('data-start')).toBe('');
    expect(bar?.getAttribute('data-due')).toBe('2026-09-08');
    expect(bar?.getAttribute('data-can-edit')).toBe('1');
  });

  it('titles a summary bar with the chrome\'s own suffix after an em dash — `app.gantt_summary_of`', () => {
    renderHost();

    expect(document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="13"]`)?.getAttribute('title')).toBe('Launch — Spans its sub-tasks');
    expect(document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`)?.getAttribute('title')).toBe('Draft the brief');
  });

  it('lends a summary bar NO dates of its own — the bracket is the children\'s span, the attributes are the parent\'s nothing', () => {
    renderHost();

    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="13"]`);

    expect(bar?.getAttribute('data-start')).toBe('');
    expect(bar?.getAttribute('data-due')).toBe('');
  });
});

describe('the engine, armed on the grid with the chart\'s own live facts', () => {
  it('arms `[data-mine-timeline-grid]` itself, never a wider shell', () => {
    renderHost();

    expect(armSpy).toHaveBeenCalled();
    expect(armSpy.mock.calls[0][0]).toBe(document.querySelector(MINE_TIMELINE_GRID_SELECTOR));
  });

  it('hands over the window as Y-m-d, the unit, the column count and the CURRENT drawn column width', () => {
    renderHost();

    expect(armedHandlers().chart).toEqual({ start: '2026-09-01', unit: 'day', columns: 30, columnWidthPx: 30 });
  });

  it('tears down on unmount, through the engine\'s own cached teardown', () => {
    const page = basePage();
    const view = render(<TimelineHost page={page} icon={icon} />);
    const grid = document.querySelector(MINE_TIMELINE_GRID_SELECTOR);

    view.unmount();

    expect(disarmSpy).toHaveBeenCalledWith(grid);
  });
});

describe('a drag, reported back', () => {
  it('repaints the SAME bar node at the candidate span — never a remount', () => {
    renderHost();

    const before = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;
    const leftBefore = before.style.left;

    act(() => {
      armedHandlers().onBarMoving(11, { startDate: '2026-09-10', dueDate: '2026-09-12' });
    });

    const after = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;

    // ⚠️ THE SAME NODE. `timelineDrag.ts` captures the pointer on the bar and
    // has no `reacquireBar()`: a host that remounted it on every previewed day
    // would drop the gesture.
    expect(after).toBe(before);
    expect(after.style.left).not.toBe(leftBefore);
    // 2026-09-10 is 9 days in; the chart keeps 5 columns, so labelOffset is 7
    // and the bar's own left is (9 + 7 - 7) × 30 + 1.
    expect(after.style.left).toBe(`${9 * 30 + 1}px`);
    expect(after.style.width).toBe(`${3 * 30 - 2}px`);
  });

  it('clears the preview when the gesture reports null', () => {
    renderHost();

    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;
    const original = bar.style.left;

    act(() => armedHandlers().onBarMoving(11, { startDate: '2026-09-10', dueDate: '2026-09-12' }));
    act(() => armedHandlers().onBarMoving(11, null));

    expect(bar.style.left).toBe(original);
  });

  it('keeps the bar drawn when a keyed nudge would put it off the window, rather than un-drawing it mid-gesture', () => {
    renderHost();

    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;
    const original = bar.style.left;

    act(() => armedHandlers().onBarMoving(11, { startDate: '2026-12-01', dueDate: '2026-12-03' }));

    expect(document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`)).toBe(bar);
    expect(bar.style.left).toBe(original);
  });

  // ⚠️ THE WHOLE VIEW, AND AS A PARTIAL VISIT — `gantt-drag.js:30-36`. A
  // `router.reload()` here would force an async, uninterruptible visit a
  // matching prefetch could answer from cache.
  it('re-asks the whole view on a landed write, with the response\'s own `only` list', () => {
    renderHost();

    act(() => armedHandlers().onBarMoved({ taskId: 11, startDate: '2026-09-10', dueDate: '2026-09-12', wrote: { due_date: '2026-09-12' } }));

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);

    const [, options] = routerVisitSpy.mock.calls[0];

    expect(options.only).toEqual(['tasks', 'window', 'dependencyLinks', 'subtasksByParent']);
    expect(options.preserveUrl).toBe(true);
    expect(options.preserveScroll).toBe(true);
    expect(options.preserveState).toBe(true);
  });

  it('puts a refused bar back where the server still has it', () => {
    renderHost();

    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;
    const original = bar.style.left;

    act(() => armedHandlers().onBarMoving(11, { startDate: '2026-09-20', dueDate: '2026-09-22' }));
    expect(bar.style.left).not.toBe(original);

    act(() => armedHandlers().onBarRefused?.(11, { startDate: '2026-09-03', dueDate: '2026-09-05' }, 'Refused'));

    expect(bar.style.left).toBe(original);
    // A refusal is not a redraw — the server already has these dates.
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });
});

describe('an optimistic preview never outlives the response that was going to settle it', () => {
  it('clears every candidate the moment a new `page` object arrives', () => {
    const page = basePage();
    const view = render(<TimelineHost page={page} icon={icon} />);
    const bar = document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement;
    const original = bar.style.left;

    act(() => armedHandlers().onBarMoving(11, { startDate: '2026-09-20', dueDate: '2026-09-22' }));
    expect(bar.style.left).not.toBe(original);

    // The redraw landed: a NEW props object, same values. `BoardHost.tsx`'s
    // own `lastPage !== page` rule — identity, never a deep compare.
    view.rerender(<TimelineHost page={basePage()} icon={icon} />);

    expect((document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement).style.left).toBe(original);
  });
});

describe('the engine\'s answers about which work is critical', () => {
  it('calls criticalOf with the DRAWN ROW IDS in chart order, never Object.keys(bars)', () => {
    renderHost();

    expect(criticalOfSpy).toHaveBeenCalled();

    const [bars, links, order] = criticalOfSpy.mock.calls[0];

    expect(order).toEqual([12, 11, 13, 14, 21]);
    expect(Object.keys(bars as Record<number, unknown>).map(Number)).toEqual([11, 12, 13, 14, 21]);
    expect(links).toEqual([{ blocker: 11, blocked: 12 }]);
  });

  it('draws an arrow between two drawn bars', () => {
    renderHost();

    expect(document.querySelector('[data-gantt-arrow="11:12"]')).not.toBeNull();
  });
});

describe('the toolbar controls, portalled into the view-tool slot', () => {
  it('draws the zoom pair, the detail switch and the critical toggle from the chrome, never from t()', () => {
    renderHost();

    const slot = document.querySelector('[data-mine-view-tool-slot]') as HTMLElement;

    expect(slot.querySelector('[data-testid="mine-timeline-zoom-out"]')?.getAttribute('aria-label')).toBe('Zoom out');
    expect(slot.querySelector('[data-testid="mine-timeline-zoom-in"]')?.getAttribute('aria-label')).toBe('Zoom in');
    expect(slot.querySelector('[data-testid="mine-timeline-detail"]')?.getAttribute('aria-label')).toBe('Chart detail');
    expect(slot.querySelector('[data-testid="mine-timeline-critical"]')?.textContent).toContain('Path');
    expect(slot.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Chart zoom');
  });

  it('disables zoom-out at the bottom rung and zoom-in at the top, which is the only readout there is', () => {
    renderHost();

    const out = screen.getByTestId('mine-timeline-zoom-out') as HTMLButtonElement;
    const inward = screen.getByTestId('mine-timeline-zoom-in') as HTMLButtonElement;

    // The server's own rung is 2 of 0..4: neither end.
    expect(out.disabled).toBe(false);
    expect(inward.disabled).toBe(false);

    act(() => fireEvent.click(out));
    act(() => fireEvent.click(out));

    expect((screen.getByTestId('mine-timeline-zoom-out') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a zoom step re-draws the chart at the new column width, and tells the engine about it', () => {
    renderHost();

    act(() => fireEvent.click(screen.getByTestId('mine-timeline-zoom-in')));

    // Rung 3 of the day ladder is 44px.
    expect(armedHandlers().chart.columnWidthPx).toBe(44);
    expect((document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement).style.width).toBe(`${3 * 44 - 2}px`);
  });

  it('folds the field columns AWAY, not to zero, keeping every bar where the server put it', () => {
    renderHost();

    const before = (document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement).style.left;

    act(() => fireEvent.click(screen.getByTestId('mine-timeline-detail')));

    // ⚠️ THIS ASSERTION USED TO READ `expect(cell.style.width).toBe('0px')`,
    // and it was pinning a defect a browser found: five zero-width cells kept
    // their 8px of padding each and drew slivers of clipped text down the
    // chart. `gantt.css:570-581` states both halves of Blade's own answer and
    // says why — the zero-width TRACK stays so a bar keeps its `grid-column`,
    // and the CELLS are `display: none`, because "a chip is not clipped by a
    // track that has no width." Nothing here needs the track: the chart is a
    // pixel-positioned sibling of the frozen run, which is why the bar below
    // has not moved.
    expect(screen.queryByTestId('mine-timeline-cell-11-due')).toBeNull();
    expect(screen.queryByTestId('mine-timeline-corner-field-due')).toBeNull();
    expect((document.querySelector(`${MINE_TIMELINE_BAR_SELECTOR}[data-task-id="11"]`) as HTMLElement).style.left).toBe(before);
  });

  it('takes the "N not drawn here" badge away with the arrows when the links fold', () => {
    renderHost({ dependencyLinks: [{ blocker: 11, blocked: 999 }] });

    expect(screen.getByTestId('mine-timeline-bar-11-more').textContent).toBe('1');

    act(() => fireEvent.click(screen.getByTestId('mine-timeline-detail')));

    expect(screen.queryByTestId('mine-timeline-bar-11-more')).toBeNull();
  });

  it('remembers the critical toggle under gantt-critical.js\'s own key, per board', () => {
    renderHost();

    act(() => fireEvent.click(screen.getByTestId('mine-timeline-critical')));

    expect(mineTimelineCriticalKey(4)).toBe('app.timeline.critical.4');
    expect(window.localStorage.getItem('app.timeline.critical.4')).toBe('on');
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true');
  });

  it('opens with the path lit when the reader lit it last time', () => {
    window.localStorage.setItem('app.timeline.critical.4', 'on');

    renderHost();

    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('gantt-cell.blade.php, in the frozen columns', () => {
  it('draws the label chips, the person disc, the due date, the priority chip, the board name and a field answer', () => {
    renderHost();

    expect(screen.getByTestId('mine-timeline-cell-11-assignee').textContent).toContain('AR');
    expect(screen.getByTestId('mine-timeline-cell-11-due').textContent).toContain('5 Sep');
    expect(screen.getByTestId('mine-timeline-cell-11-priority').textContent).toBe('priority_high');
    expect(screen.getByTestId('mine-timeline-cell-11-space').textContent).toBe('My tasks');
    expect(screen.getByTestId('mine-timeline-cell-11-field.7').textContent).toBe('Doing');
  });

  it('colours a field answer from the colour map, and leaves an uncoloured one plain', () => {
    renderHost();

    const answer = screen.getByTestId('mine-timeline-cell-11-field.7').firstElementChild as HTMLElement;

    expect(answer.getAttribute('style')).toContain('--answer-color: #336699');
  });

  it('says nothing at all for medium priority — the value every task has until somebody decides otherwise', () => {
    renderHost();

    expect(screen.getByTestId('mine-timeline-cell-12-priority').textContent).toBe('');
  });

  it('draws an empty cell where a task has no answer, never a crash', () => {
    renderHost();

    expect(screen.getByTestId('mine-timeline-cell-12-field.7').textContent).toBe('');
    expect(screen.getByTestId('mine-timeline-cell-12-assignee').textContent).toBe('');
  });

  it('swaps a checkbox field for Yes/No, which is the one thing TaskFieldService::display() actually changes', () => {
    renderHost({
      fields: [{ ...STAGE, type: 'checkbox' }],
      fieldValues: { '11': { '7': '1' }, '12': { '7': '0' } },
      colourMap: [],
    });

    expect(screen.getByTestId('mine-timeline-cell-11-field.7').textContent).toBe('field_yes');
    expect(screen.getByTestId('mine-timeline-cell-12-field.7').textContent).toBe('field_no');
  });

  it('formats a date field against the reader day and keeps its raw-value colour', () => {
    renderHost({
      readerNow: '2026-09-10T23:30:00-10:00',
      fields: [{ ...STAGE, type: 'date' }],
      fieldValues: { '11': { '7': '2026-09-11' } },
      colourMap: { '7': { name: 'Date', colors: { '2026-09-11': '#ff0000' } } },
    });

    const cell = screen.getByTestId('mine-timeline-cell-11-field.7');
    expect(cell.textContent).toBe('when_tomorrow');
    expect((cell.firstElementChild as HTMLElement).style.getPropertyValue('--answer-color')).toBe('#ff0000');
  });

  it('heads the board column with the chrome\'s own word — `app.space` is not in the `js` group', () => {
    renderHost();

    expect(screen.getByTestId('mine-timeline-corner-field-space').textContent).toBe('Board');
  });
});

describe('the undated pile', () => {
  it('draws every branch with no dates under the chart, wearing the classes the stylesheet already has', () => {
    renderHost();

    const item = screen.getByTestId('mine-timeline-undated-15');

    expect(item.className).toContain('tasks-calendar-item');
    expect(item.getAttribute('data-task-id')).toBe('15');
    expect(item.getAttribute('data-due')).toBe('');
    expect(item.getAttribute('style')).toContain('--lane-color: var(--line-strong)');
    // The opt-in `web/menu/row.ts` needs for a right-click, since a React row
    // wears no class it can match.
    expect(item.matches('[data-task-row][data-task-id]')).toBe(true);
    expect(screen.getByText('No due date')).not.toBeNull();
  });

  it('draws the wrapper even when the pile is empty — `data-undated-block` is a refresh surface', () => {
    renderHost({ tasks: [task({ id: 11, title: 'Draft', dueDate: '2026-09-05' })], subtasks: [], subtasksByParent: [] });

    expect(document.querySelector('[data-undated-block]')).not.toBeNull();
    expect(screen.queryByTestId('mine-timeline-undated-15')).toBeNull();
  });
});

describe('the row menu — the one bridge this chart cannot take from useMineRowMenu', () => {
  it('opens at the ⋯\'s own rect, handing the BAR as the row', () => {
    renderHost();

    act(() => screen.getByTestId('mine-timeline-name-11-menu').click());

    expect(openRowMenuSpy).toHaveBeenCalledTimes(1);

    const [row, at] = openRowMenuSpy.mock.calls[0];

    // The bar carries the identity `web/menu/row.ts` reads; the name cell, which
    // holds the button, deliberately does not (`timeline.blade.php:506-509`).
    expect((row as Element).matches(MINE_TIMELINE_BAR_SELECTOR)).toBe(true);
    expect((row as Element).getAttribute('data-task-id')).toBe('11');
    expect(at).toEqual({ x: 0, y: 4 });
  });
});

describe('the truncated note', () => {
  it('prints the server\'s own sentence when this response was short', () => {
    renderHost({ truncatedNote: 'Showing the first 258 tasks.' });

    expect(screen.getByTestId('mine-timeline-truncated').textContent).toBe('Showing the first 258 tasks.');
  });

  it('prints nothing when it was not', () => {
    renderHost();

    expect(screen.queryByTestId('mine-timeline-truncated')).toBeNull();
  });
});

describe('shortDate — the due cell\'s own `j M`', () => {
  it('is the day and a short month, never DueLabel\'s words', () => {
    expect(shortDate('2026-09-05', 'en')).toBe('5 Sep');
  });

  it('answers the raw date rather than throwing on a locale the browser refuses', () => {
    expect(shortDate('2026-09-05', '!!!')).toBe('2026-09-05');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The keyboard row cursor — ↑/↓ over the bars, Enter on the one it rests on.
// ─────────────────────────────────────────────────────────────────────────

describe('the keyboard row cursor', () => {
  it('loads the row cursor on mount, the way ListHost does for the view next door', () => {
    renderHost();

    expect(loadRowCursorSpy).toHaveBeenCalledTimes(1);
  });

  it('gives the BAR the two marks the row cursor walks, and gives them to nothing else on the row', () => {
    renderHost();

    // `ROWS`'s own class-less half (`web/cursor/row.ts:90`): a React drawing wears
    // no `.tasks-row`, so `[data-task-row][data-task-id]` is the opt-in.
    const bar = screen.getByTestId('mine-timeline-bar-11');

    expect(bar.matches('[data-task-row][data-task-id]')).toBe(true);
    expect(bar.matches(MINE_TIMELINE_BAR_SELECTOR)).toBe(true);

    // ⚠️ AND THE FROZEN NAME CELL DOES NOT, which is what keeps `rowFor()`
    // from landing the cursor 190px away from the span it belongs to: the
    // bar is the only drawing of task 11 that answers the selector.
    expect(screen.getByTestId('mine-timeline-name-11').matches('[data-task-row], [data-task-id]')).toBe(false);
    expect(document.querySelectorAll('[data-task-row][data-task-id="11"]').length).toBe(1);
  });
});

describe('the keyboard row cursor — what the reader actually SEES, read out of the real stylesheets', () => {
  /**
   * One rule block, lifted from the file that ships it — `tests/js/
   * mine-layout-css.test.mjs`'s own method, for the same reason: a rule
   * retyped into a test is a test of the typing.
   */
  function rule(file: string, pattern: RegExp): string {
    const found = readFileSync(`resources/css/${file}`, 'utf8').match(pattern);

    expect(found).not.toBeNull();

    return (found as RegExpMatchArray)[0];
  }

  /**
   * The React LIST row's own two rules, found however they are spelled —
   * deliberately NOT by the exact selector this change gave them. What has to
   * hold is that the rule does not REACH a bar; pinning the spelling would
   * turn "somebody dropped the exclusion" into "the rule was not found",
   * which reads like a broken test rather than a broken screen. The
   * `matches()` assertions below are what state the fact.
   */
  function listRowSelector(state: 'cursor' | 'open'): string {
    return rule('shared/mine.css', new RegExp(`\\[data-task-row\\][^{\\n]*\\.is-${state}(?= \\{)`));
  }

  /** `var(--accent)` → a colour jsdom's CSSOM can parse — see this block's own note below. */
  const ACCENT = 'rgb(37, 99, 235)';
  const ACCENT_DEEP = 'rgb(21, 60, 150)';
  const ACCENT_TINT = 'rgb(232, 240, 254)';

  /**
   * ⚠️ THE TOKENS ARE SUBSTITUTED, AND ONLY THE TOKENS. jsdom's CSSOM
   * (`cssstyle`) stores `outline-color: var(--accent) !important` but drops
   * the PRIORITY off it — `getPropertyPriority('outline-color')` answers `''`
   * — because it cannot parse the value as a colour, so an inline colour
   * would appear to win here while winning nothing in a browser. Every
   * selector, every property and every `!important` below is the shipped
   * file's; only the three token names are swapped for literals jsdom can
   * read. The colours themselves are pinned by the text assertion further
   * down, which reads the file unaltered.
   */
  function sheet(): string {
    return [
      rule('gantt.css', /\[data-mine-timeline-bar\]\.is-cursor \{[^}]*\}/),
      rule('gantt.css', /\[data-mine-timeline-bar\]\.is-open \{[^}]*\}/),
      rule('shared/mine.css', /\[data-task-row\][^{\n]*\.is-cursor \{[^}]*\}/),
      rule('shared/mine.css', /\[data-task-row\][^{\n]*\.is-open \{[^}]*\}/),
    ]
      .join('\n')
      .replace(/var\(--accent\)/g, ACCENT)
      .replace(/var\(--accent-deep\)/g, ACCENT_DEEP)
      .replace(/var\(--accent-tint\)/g, ACCENT_TINT);
  }

  function paint(): void {
    const style = document.createElement('style');

    style.textContent = sheet();
    document.head.append(style);
  }

  /** The fixture, with task 11 carrying the wire's own `overdue` flag. */
  function overdueTasks(): MineTaskRow[] {
    return basePage().tasks.map((row) => (row.id === 11 ? { ...row, overdue: true } : row));
  }

  it('rings a cursored bar in the accent — over the overdue ring it writes INLINE, which is why the rule is !important', () => {
    renderHost({ tasks: overdueTasks() });
    paint();

    // An overdue bar is drawing `styles.overdueRing` — four inline longhands.
    // Asserted first, because a rule that beat nothing would pass the next
    // block silently.
    const bar = screen.getByTestId('mine-timeline-bar-11');

    expect(bar.style.outlineStyle).toBe('solid');
    expect(bar.style.outlineColor).not.toBe('');

    const brick = bar.style.outlineColor;

    bar.classList.add('is-cursor');

    const drawn = window.getComputedStyle(bar);

    expect(drawn.outlineColor).toBe(ACCENT);
    expect(drawn.outlineColor).not.toBe(brick);
    expect(drawn.outlineStyle).toBe('solid');
    expect(drawn.outlineWidth).toBe('2px');
    expect(drawn.outlineOffset).toBe('1px');
  });

  it('leaves the bar its own priority colour — the list\'s `!important` tint no longer reaches it', () => {
    renderHost();
    paint();

    const bar = screen.getByTestId('mine-timeline-bar-11');
    const fill = bar.style.backgroundColor;

    expect(fill).not.toBe('');

    bar.classList.add('is-cursor');

    const drawn = window.getComputedStyle(bar);

    expect(drawn.backgroundColor).toBe(fill);
    expect(drawn.backgroundColor).not.toBe(ACCENT_TINT);
    // And no 3px inset spine down the left edge of a span.
    expect(drawn.boxShadow === '' || drawn.boxShadow === 'none').toBe(true);

    // ⚠️ AND THE SAME FACT AS A SELECTOR, for BOTH states: the list's two
    // rules must not REACH a bar. `data-task-row` is an opt-in the bar takes
    // for `web/menu/row.ts`'s sake, and `app.css` excludes it by name for
    // exactly this — `is-open` has no assertion of its own above because
    // `web/cursor/row.ts` writes it onto the very same node.
    bar.classList.add('is-open');
    expect(bar.matches(listRowSelector('cursor'))).toBe(false);
    expect(bar.matches(listRowSelector('open'))).toBe(false);
  });

  it('rings the bar the PANEL is showing a step deeper, and that ring wins when the cursor is on it too', () => {
    renderHost();
    paint();

    const bar = screen.getByTestId('mine-timeline-bar-12');

    bar.classList.add('is-open');
    expect(window.getComputedStyle(bar).outlineColor).toBe(ACCENT_DEEP);

    bar.classList.add('is-cursor');
    expect(window.getComputedStyle(bar).outlineColor).toBe(ACCENT_DEEP);
  });

  it('does not over-reach: a drawing on this same screen that IS a row still takes the list\'s tint', () => {
    renderHost();
    paint();

    // The undated pile's item — `[data-task-row][data-task-id]` and no bar.
    const item = screen.getByTestId('mine-timeline-undated-15');

    item.classList.add('is-cursor');

    expect(item.matches(listRowSelector('cursor'))).toBe(true);

    const drawn = window.getComputedStyle(item);

    expect(drawn.backgroundColor).toBe(ACCENT_TINT);
    expect(drawn.boxShadow).toContain('inset');
  });

  it('declares the accent tokens, not a literal, and keeps `!important` on all four longhands', () => {
    const cursor = rule('gantt.css', /\[data-mine-timeline-bar\]\.is-cursor \{[^}]*\}/);
    const open = rule('gantt.css', /\[data-mine-timeline-bar\]\.is-open \{[^}]*\}/);

    // `gantt.css:266-267`'s own two colours, drawn for the class-less bar.
    expect(cursor).toContain('outline-color: var(--accent) !important');
    expect(open).toContain('outline-color: var(--accent-deep) !important');

    for (const block of [cursor, open]) {
      expect(block).toContain('outline-style: solid !important');
      expect(block).toContain('outline-width: 2px !important');
      expect(block).toContain('outline-offset: 1px !important');
    }
  });
});


// ─────────────────────────────────────────────────────────────────────────
// The empty state — an icon, one sentence, one action.
// ─────────────────────────────────────────────────────────────────────────
describe('empty state', () => {
  beforeEach(() => {
    openQuickAddSpy.mockClear();
    routerVisitSpy.mockClear();
  });

  it('offers Add a task on an empty page, and the press opens quick add', () => {
    renderHost({ tasks: [], assignedGroup: { tasks: [] } });

    expect(screen.getByTestId('mine-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).toHaveBeenCalledTimes(1);
  });

  it('offers Clear filters under a filter, and the press visits the page without them', () => {
    renderHost({ tasks: [], assignedGroup: { tasks: [] }, filters: { ...basePage().filters, priority: 'high' } });

    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).not.toHaveBeenCalled();
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    const url = String(routerVisitSpy.mock.calls[0][0]);
    expect(url).not.toContain('priority');
    expect(url).toContain('reset=1');
  });
});
