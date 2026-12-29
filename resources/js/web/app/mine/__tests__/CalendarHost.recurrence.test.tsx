/**
 * `CalendarHost`'s SEAM 7 fourth site — `data-block-recurrence`/
 * `data-block-repeat`, the two attributes `web/menu/row.ts:1326`'s own
 * `series = !!state.recurrence` reads off the DOM (never a React prop) to
 * decide whether a time block's ⋯ menu offers "Edit…"/"Stop repeating"
 * (a real series) or "Repeat…" (create a new one, with defaults, over the
 * reader's real rule).
 *
 * ⚠️ UNIT-SCOPED TO THE ATTRIBUTES THEMSELVES — whether the menu that reads
 * them can actually be reached on this host at all is
 * `mineCalendarRowMenu.test.ts`'s own question, not this file's.
 *
 * ⚠️ THE SAME HARNESS `CalendarHost.test.tsx` USES — router/chipDrag/spanDrag
 * mocked at their own boundary, the real `MineCalendarChip` rendering
 * unmocked, because a marker asserted against a hand-built stand-in proves
 * nothing about what this host actually stamps.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { armMineChipDragSpy, armMineSpanDragSpy } = vi.hoisted(() => ({
  armMineChipDragSpy: vi.fn<typeof import('../chipDrag').armMineChipDrag>(async () => undefined),
  armMineSpanDragSpy: vi.fn<typeof import('../spanDrag').armMineSpanDrag>(() => () => undefined),
}));

vi.mock('@inertiajs/react', () => ({ router: { visit: vi.fn() }, usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }) }));

vi.mock('../chipDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../chipDrag')>();

  return { ...actual, armMineChipDrag: armMineChipDragSpy };
});

vi.mock('../spanDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../spanDrag')>();

  return { ...actual, armMineSpanDrag: armMineSpanDragSpy };
});

import { CalendarHost } from '../CalendarHost';
import type { MineCalendarChip, MineCalendarChrome, MineCalendarProps, MineFilters } from '../props';

/** A time block wire chip — `id` is always null (`TimeBlockChip::from()`'s own contract; see `props.ts:667-681`). */
function blockChip(over: Partial<MineCalendarChip> = {}): MineCalendarChip {
  return { id: null, type: 'time_block', can_edit: true, title: 'Draft the memo', due: '2026-09-10', block_id: 88, ...over };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

function filters(over: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false, held: false,
    due: null, created: null, modified: null, completed: null, space: null, workspace: null,
    field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
    ...over,
  };
}

const CHROME: MineCalendarChrome = {
  details: {
    label: 'Week', icon: 'fas fa-calendar-week', windowTitle: 'View', title: 'Details',
    modes: [
      { key: 'year', icon: 'fas fa-calendar', label: 'Year', href: '/mine?view=calendar&cal=year&year=2026', current: false },
      { key: 'month', icon: 'fas fa-calendar-days', label: 'Month', href: '/mine?view=calendar&cal=month&month=2026-09', current: false },
      { key: 'week', icon: 'fas fa-calendar-week', label: 'Week', href: '/mine?view=calendar&cal=week&week=2026-09-07', current: true },
      { key: 'days', icon: 'fas fa-calendar-day', label: 'Days', href: '/mine?view=calendar&cal=days&day=2026-09-10&span=3', current: false },
      { key: 'day', icon: 'fas fa-sun', label: 'Day', href: '/mine?view=calendar&cal=day&day=2026-09-10', current: false },
    ],
    choices: [
      { key: 'due', label: 'Due date' },
      { key: 'labels', label: 'Labels' },
    ],
    everyone: null,
  },
  nav: {
    label: '7 – 13 September 2026',
    previous: { href: '/mine?view=calendar&cal=week&week=2026-08-31', label: 'Previous week' },
    next: { href: '/mine?view=calendar&cal=week&week=2026-09-14', label: 'Next week' },
    today: { href: '/mine?view=calendar&cal=week&week=2026-09-07', label: 'Today' },
    here: false,
    hint: { text: 'Drag a task to reschedule it.', show: 'Show hint', hide: 'Hide hint' },
    span: null,
  },
  grid: {
    openDay: 'Open :date', addTaskOn: 'Add a task on :date', noDueDate: 'No due date',
    undatedDropHint: 'Drop a task here to remove its due date', googleEvent: 'Google Calendar event',
    year: {
      keys: 'Arrow keys move a day, Page Up and Page Down a month, Home and End the first and last day of the month.',
      scale: 'How much is due', nothing: 'Nothing is due in :year.',
      steps: [
        { level: 0, label: 'Nothing' }, { level: 1, label: '1–2' }, { level: 2, label: '3–5' }, { level: 3, label: '6 or more' },
      ],
    },
  },
  plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
};

function basePage(over: Partial<MineCalendarProps> & { url?: string; calendarChrome?: MineCalendarChrome } = {}) {
  const { url = '/mine?view=calendar&cal=week&week=2026-09-07', ...rest } = over;

  return {
    view: 'calendar' as const,
    scope: 'all' as const,
    sort: { key: 'manual', direction: 'asc' as const, sorts: [] },
    filters: filters(),
    sortOptions: ['manual'],
    grouping: { key: 'due' },
    groupOptions: ['due'],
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
    labels: [],
    mineLabels: [],
    spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true as const }],
    space: { id: 4, name: 'My tasks' },
    readerNow: '2026-09-10T09:00:00+00:00',
    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 900,
    total: 1,
    fetchMoreOnly: ['calendar', 'byDate', 'spanRows', 'spanChips', 'barChips', 'undated'],
    ownSummary: { count: 1, total: 1 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },
    calendar: { mode: 'week' as const, anchor: '2026-09-07T00:00:00+00:00', gridStart: '2026-09-07', gridEnd: '2026-09-13', span: 7, now: '2026-09-10T09:00:00+00:00' },
    byDate: {},
    spanRows: {},
    spanChips: {},
    barChips: {},
    agenda: null,
    daysAgenda: null,
    year: null,
    undated: [],
    arrange: { open: true, due: ['none'], group: 'list', space: null, hierarchy: true },
    detailChoices: ['due', 'labels'],
    details: ['due', 'labels'],
    canSetDefault: false as const,
    everyone: [],
    newTaskMinutes: null,
    timeBlocks: false,
    openRun: null,
    blockLogTime: false,
    fields: [],
    assignable: [],
    people: [] as [],
    calendarChrome: CHROME,
    truncatedNote: null,
    url,
    ...rest,
  };
}

function renderHost(over: Parameters<typeof basePage>[0] = {}) {
  const page = basePage(over);
  const { rerender } = render(<CalendarHost page={page} icon={icon} />);

  return {
    page,
    rerender: (nextOver: Parameters<typeof basePage>[0]) => {
      const nextPage = basePage(nextOver);

      rerender(<CalendarHost page={nextPage} icon={icon} />);

      return nextPage;
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SEAM 7, the fourth site — CalendarHost stamps a repeating block\'s two attributes', () => {
  // ⚠️ FALSIFIED: removing this effect from `CalendarHost.tsx` turns this
  // red — the chip carries no `data-block-recurrence`, so
  // `web/menu/row.ts:1326`'s own `series` reads `false` for a block that
  // genuinely repeats.
  it('carries data-block-recurrence (the rule\'s id) and data-block-repeat (the shape without it) for a block in byDate', () => {
    renderHost({
      byDate: {
        '2026-09-10': [blockChip({
          block_id: 88,
          due: '2026-09-10',
          recurrence: { id: 501, frequency: 'weekly', interval: 1, weekdays: 'MO,WE', ends_on: null },
        })],
      },
    });

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="88"]');

    expect(chipEl).not.toBeNull();
    // `web/menu/row.ts` posts `block-recur-stop` to the RULE's id, read off
    // this attribute — never the block's own.
    expect(chipEl?.getAttribute('data-block-recurrence')).toBe('501');
    expect(JSON.parse(chipEl?.getAttribute('data-block-repeat') ?? '{}')).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: 'MO,WE',
      ends_on: null,
    });
    // `Arr::except($chip['recurrence'], 'id')` — the id is the OTHER attribute.
    expect(chipEl?.getAttribute('data-block-repeat')).not.toContain('"id"');
  });

  it('carries NEITHER attribute for a block naming no rule this reader can read', () => {
    renderHost({
      byDate: { '2026-09-10': [blockChip({ block_id: 89, due: '2026-09-10', recurrence: null })] },
    });

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="89"]');

    expect(chipEl).not.toBeNull();
    expect(chipEl?.hasAttribute('data-block-recurrence')).toBe(false);
    expect(chipEl?.hasAttribute('data-block-repeat')).toBe(false);
  });

  // `props.ts:673`'s own note — `recurrence` is PRESENT AND NULL on a block
  // that repeats nothing, never simply absent. Confirms the `?? null` in the
  // effect's filter treats the two the same way.
  it('carries neither attribute for a block whose recurrence key is absent outright', () => {
    renderHost({
      byDate: { '2026-09-10': [blockChip({ block_id: 91, due: '2026-09-10' })] },
    });

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="91"]');

    expect(chipEl?.hasAttribute('data-block-recurrence')).toBe(false);
    expect(chipEl?.hasAttribute('data-block-repeat')).toBe(false);
  });

  // ⚠️ THE PILE, NOT JUST THE GRID — `mineCalendarSingleDayChips()` flattens
  // `page.undated` alongside `page.byDate`, and a block with no due date is
  // exactly as real a series member as a dated one.
  it('reaches a repeating block sitting in the undated pile the same way', () => {
    renderHost({
      undated: [blockChip({
        block_id: 90,
        due: null,
        recurrence: { id: 9, frequency: 'daily', interval: 1, weekdays: null, ends_on: null },
      })],
    });

    const chipEl = document.querySelector('[data-mine-cal-undated] [data-mine-cal-chip][data-block-id="90"]');

    expect(chipEl).not.toBeNull();
    expect(chipEl?.getAttribute('data-block-recurrence')).toBe('9');
    expect(JSON.parse(chipEl?.getAttribute('data-block-repeat') ?? '{}')).toEqual({
      frequency: 'daily',
      interval: 1,
      weekdays: null,
      ends_on: null,
    });
  });

  // ⚠️ A STALE ATTRIBUTE IS A LIVE LIE — the reason the effect REMOVES both
  // rather than only ever adding them. A reader who presses "Stop repeating"
  // gets a redraw back with `recurrence: null` on the SAME block id; without
  // the two `removeAttribute` calls the chip would keep answering
  // `series === true` forever, offering "Edit…"/"Stop repeating" again for a
  // series that no longer exists.
  it('removes both attributes on a redraw once the block\'s series is gone', () => {
    const { rerender } = renderHost({
      byDate: {
        '2026-09-10': [blockChip({
          block_id: 93,
          due: '2026-09-10',
          recurrence: { id: 501, frequency: 'weekly', interval: 1, weekdays: null, ends_on: null },
        })],
      },
    });

    expect(document.querySelector('[data-mine-cal-chip][data-block-id="93"]')?.getAttribute('data-block-recurrence')).toBe('501');

    rerender({
      byDate: {
        '2026-09-10': [blockChip({ block_id: 93, due: '2026-09-10', recurrence: null })],
      },
    });

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="93"]');

    expect(chipEl?.hasAttribute('data-block-recurrence')).toBe(false);
    expect(chipEl?.hasAttribute('data-block-repeat')).toBe(false);
  });

  // ⚠️ THE ATTRIBUTE THAT MAKES THE OTHER TWO REACHABLE AT ALL — a finding
  // from review, not this file's own first draft. `web/menu/row.ts`'s own
  // `BLOCK_TARGETS` (`.tasks-calendar-item[data-block-id], .tasks-today-row
  // [data-block-id], [data-today-row][data-block-id]`) only ever matches a
  // Tier A chip (no `className` route at all) through its third, class-less
  // spelling — so without `data-today-row`, a right-click never reaches this
  // chip, and `data-block-recurrence`/`data-block-repeat` are dead letters
  // regardless of what they say. Asserted on BOTH a repeating and a plain
  // block, because the stamp is unconditional — it runs before the
  // recurrence branch, not inside its "found a rule" half.
  it('carries data-today-row unconditionally, the one spelling of BLOCK_TARGETS a class-less Tier A chip can ever match', () => {
    renderHost({
      byDate: {
        '2026-09-10': [
          blockChip({ block_id: 94, due: '2026-09-10', recurrence: { id: 501, frequency: 'weekly', interval: 1, weekdays: null, ends_on: null } }),
          blockChip({ block_id: 95, due: '2026-09-10', recurrence: null }),
        ],
      },
    });

    const repeating = document.querySelector('[data-mine-cal-chip][data-block-id="94"]');
    const plain = document.querySelector('[data-mine-cal-chip][data-block-id="95"]');

    expect(repeating?.matches('[data-today-row][data-block-id]')).toBe(true);
    expect(plain?.matches('[data-today-row][data-block-id]')).toBe(true);
  });
});
