/**
 * `CalendarHost` — `/mine`'s month/week/year calendar container: the
 * `data-mine-cal-*`/`data-mine-year-*` marker vocabulary (contract §0), the
 * truncated note, the Inertia-partial redraw (never a reload) on a refused
 * chip drop and on a landed span move, and the composer's endpoint fix
 * (contract §8.1).
 *
 * ⚠️ THE REAL `MineCalendarNav`/`MineCalendarDetails`/`MineCalendarGrid`/
 * `MineCalendarChip`/`MineYearGrid` RENDER, UNMOCKED — unlike `BoardHost.test.tsx`'s
 * own choice to mock its Tier A siblings. This batch's own brief asks for the
 * opposite here: "Render the real host with a realistic page prop. Assert
 * every `data-mine-cal-*` marker from §0 appears" — a marker asserted against
 * a hand-built stand-in proves nothing about what batch A/B actually shipped.
 *
 * ⚠️ `chipDrag.ts`/`spanDrag.ts` ARE MOCKED AT THEIR OWN `arm*` BOUNDARY, same
 * as `BoardHost.test.tsx` mocks `cardDrag.ts`/`columnDrag.ts` — this file
 * asserts CalendarHost arms the right container with handlers that reconcile
 * state correctly; whether `chipDrag.ts`'s own selectors match the real DOM
 * is that file's own suite's job.
 *
 * ⚠️ `useMineCalendarCreate`/`useMineRowMenu`/`useMineLive` RUN FOR REAL — all
 * three are existing, already-tested files this batch reuses unchanged, and
 * `../../write`'s `post()` is exercised for real too (`global.fetch` stubbed,
 * the REQUEST asserted), never a mocked function call — `BoardHost.test.tsx`'s
 * own standing rule for this page.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { router } from '@inertiajs/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, armMineChipDragSpy, armMineSpanDragSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  armMineChipDragSpy: vi.fn<typeof import('../chipDrag').armMineChipDrag>(async () => undefined),
  armMineSpanDragSpy: vi.fn<typeof import('../spanDrag').armMineSpanDrag>(() => () => undefined),
}));

// `redraw()` is a real `router.visit` — mocked so it never attempts a real
// Inertia visit against a jsdom document with no Inertia runtime attached,
// matching `BoardHost.test.tsx`'s identical reason.
// `usePage().props.reader.region` — plan §5. `24h`/Monday by default, which
// reproduces every existing expectation in this file unchanged; a test that
// needs another clock mutates `regionStub` before rendering.
const regionStub = { weekStart: 1, clock: '24h' as '24h' | '12h' };

vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisitSpy },
  usePage: () => ({ props: { reader: { region: regionStub } } }),
}));

vi.mock('../chipDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../chipDrag')>();

  return { ...actual, armMineChipDrag: armMineChipDragSpy };
});

vi.mock('../spanDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../spanDrag')>();

  return { ...actual, armMineSpanDrag: armMineSpanDragSpy };
});

// `useMineDetailsEveryone`'s own `confirmThen()` — mocked the same way
// `useMineCardDetails.test.ts` mocks it, so "Save for everyone" can be driven
// end to end without mounting a real `ConfirmDialogHost`.
vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { light } from '@piju/ui/palette';
import { askConfirm } from '../../../chrome/confirmStore';
import { forgetEventDetail, readShowingEvent } from '../../../chrome/eventDetailStore';
import { CalendarHost, mineCalendarHref, resolveMineCalendarChip } from '../CalendarHost';
import type { MineCalendarChip, MineCalendarChrome, MineCalendarProps, MineFilters } from '../props';

/** A typed wire chip — avoids `can_edit`/`priority`'s own literal types widening to `boolean`/`string` the way an untyped object literal would. */
function chip(over: Partial<MineCalendarChip> & { id: number | null; title: string; due: string | null }): MineCalendarChip {
  return { can_edit: true, ...over };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

function answering(status: number, body: unknown = { success: true }): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

beforeEach(() => {
  // The toolbar's own portal target — `Toolbar.tsx`'s `[data-mine-view-tool-slot]`,
  // found rather than created, same as `BoardHost.test.tsx`'s identical setup.
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  regionStub.clock = '24h';
});

// ─────────────────────────────────────────────────────────────────────────
// Fixtures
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

const CHROME: MineCalendarChrome = {
  details: {
    label: 'Week',
    icon: 'fas fa-calendar-week',
    windowTitle: 'View',
    title: 'Details',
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
    // The fixture's own window (2026-09-07..13) is not "now" wherever this
    // suite runs — `here: false` draws Today as a live link, matching every
    // existing test below that clicks/asserts prev/next/today as anchors.
    here: false,
    hint: { text: 'Drag a task to reschedule it.', show: 'Show hint', hide: 'Hide hint' },
    // `null` on every window this host draws — `days` moved to `AgendaHost`.
    span: null,
  },
  grid: {
    openDay: 'Open :date',
    addTaskOn: 'Add a task on :date',
    noDueDate: 'No due date',
    undatedDropHint: 'Drop a task here to remove its due date',
    googleEvent: 'Google Calendar event',
    year: {
      keys: 'Arrow keys move a day, Page Up and Page Down a month, Home and End the first and last day of the month.',
      scale: 'How much is due',
      nothing: 'Nothing is due in :year.',
      steps: [
        { level: 0, label: 'Nothing' },
        { level: 1, label: '1–2' },
        { level: 2, label: '3–5' },
        { level: 3, label: '6 or more' },
      ],
    },
  },
  plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
};

/** A single week (2026-09-07..13), one single-day chip, one two-day bar, one undated chip. */
function basePage(
  over: Partial<MineCalendarProps> & { truncatedNote?: string | null; url?: string; calendarChrome?: MineCalendarChrome } = {}
) {
  const { truncatedNote = null, url = '/mine?view=calendar&cal=week&week=2026-09-07', ...rest } = over;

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
    total: 3,
    fetchMoreOnly: ['calendar', 'byDate', 'spanRows', 'spanChips', 'barChips', 'undated'],
    ownSummary: { count: 3, total: 3 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },

    calendar: { mode: 'week' as const, anchor: '2026-09-07T00:00:00+00:00', gridStart: '2026-09-07', gridEnd: '2026-09-13', span: 7, now: '2026-09-10T09:00:00+00:00' },
    byDate: { '2026-09-10': [chip({ id: 501, title: 'Ship the report', due: '2026-09-10', priority: 'high' })] },
    spanRows: {
      '2026-09-11': [{ id: 601, cells: 1, starts: true, ends: false }],
      '2026-09-12': [{ id: 601, cells: 1, starts: false, ends: true }],
    },
    spanChips: { '2026-09-11': [{ id: 601 }], '2026-09-12': [{ id: 601 }] },
    barChips: { '601': chip({ id: 601, title: 'Prep the launch', due: '2026-09-12', start: '2026-09-11', priority: 'urgent' }) },
    agenda: null,
    daysAgenda: null,
    year: null,
    undated: [chip({ id: 701, title: 'Someday task', due: null, priority: 'low' })],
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
    truncatedNote,
    url,
    ...rest,
  };
}

function renderHost(over: Parameters<typeof basePage>[0] = {}) {
  const page = basePage(over);

  render(<CalendarHost page={page} icon={icon} />);

  return { page };
}

// ─────────────────────────────────────────────────────────────────────────

describe('the data-mine-cal-* marker vocabulary — contract §0', () => {
  it('renders the scope, nav, grid, day, dayzone, chip (with the free row-menu attributes), undated, add and span markers', () => {
    renderHost();

    expect(document.querySelector('[data-mine-cal-scope]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-nav]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-grid]')).not.toBeNull();
    expect(document.querySelectorAll('[data-mine-cal-day]').length).toBe(7);
    expect(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-mine-cal-dayzone]')).not.toBeNull();

    const chip = document.querySelector('[data-mine-cal-chip][data-task-id="501"]');

    expect(chip).not.toBeNull();
    // `MineCard.tsx:757-768`'s own three, copied verbatim onto the chip —
    // `web/menu/row.ts`'s right-click/long-press opt-in reads the first two, and
    // `useMineRowMenu.ts`'s ⋯ bridge reads the third.
    expect(chip?.hasAttribute('data-task-row')).toBe(true);
    expect(document.querySelector('[data-row-menu-for="501"]')).not.toBeNull();

    expect(document.querySelector('[data-mine-cal-undated]')).not.toBeNull();
    // Week: the "+ Add task" row is the day's one add control — the head's `+` steps aside (plan §7 W).
    expect(document.querySelector('[data-mine-cal-addrow="2026-09-10"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-add]')).toBeNull();

    expect(document.querySelector('[data-mine-cal-span][data-task-id="601"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-span-grip="start"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-span-grip="end"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-spanlane]')).not.toBeNull();
  });

  it('renders the composer marker once a day\'s "+ Add task" is pressed', () => {
    renderHost();

    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    expect(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-mine-cal-composer]')).not.toBeNull();
    expect(screen.getByTestId('mine-cal-quick-create-field')).toBeTruthy();
  });
});

describe('month mode — the day-count badge', () => {
  it('counts byDate plus spanChips for the day — calendar.blade.php:243, "the bars count too"', () => {
    renderHost({
      calendar: { mode: 'month', anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 30, now: '2026-09-10T09:00:00+00:00' },
    });

    // 2026-09-11 carries no single-day chip but is one day of the two-day
    // bar (601) — `spanChips['2026-09-11']` alone, so the badge reads 1. The
    // day-count link's own testID isolates the badge from the day NUMBER
    // ("11"), which `MineCalendarGrid.tsx` draws as a separate `Text`.
    expect(screen.getByTestId('mine-calendar-day-2026-09-11-link').textContent).toBe('1');

    // 2026-09-10 carries one single-day chip (501) and no bar — badge reads 1.
    expect(screen.getByTestId('mine-calendar-day-2026-09-10-link').textContent).toBe('1');
  });
});

describe('year mode — the data-mine-year-* markers', () => {
  it('renders the year grid, a day cell and the today marker', () => {
    renderHost({
      calendar: { mode: 'year', anchor: '2026-01-01T00:00:00+00:00', gridStart: '2026-01-01', gridEnd: '2026-12-31', span: 365, now: '2026-09-10T09:00:00+00:00' },
      year: {
        headers: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
        months: [
          {
            key: '2026-09',
            name: 'September',
            cells: [
              null,
              { day: 10, key: '2026-09-10', label: '10/09/2026', count: 2, level: 2, today: true },
            ],
          },
        ],
        total: 2,
        busiest: 2,
        focus: '2026-09-10',
      },
    });

    expect(document.querySelector('[data-mine-year-grid]')).not.toBeNull();
    expect(document.querySelector('[data-mine-year-day][data-level="2"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-year-today]')).not.toBeNull();
    // No chip/span/composer engine on a year — a heat map draws no drop zone.
    expect(document.querySelector('[data-mine-cal-grid]')).toBeNull();
    expect(armMineChipDragSpy).not.toHaveBeenCalled();
    expect(armMineSpanDragSpy).not.toHaveBeenCalled();
  });
});

describe('the truncated note', () => {
  it('reaches the view when the server sends one — the settled improvement over Blade, which draws none', () => {
    renderHost({ truncatedNote: 'Showing the first 258 of 400 tasks.' });

    expect(screen.getByTestId('mine-calendar-truncated').textContent).toBe('Showing the first 258 of 400 tasks.');
  });

  it('renders nothing when the response left nothing off', () => {
    renderHost({ truncatedNote: null });

    expect(screen.queryByTestId('mine-calendar-truncated')).toBeNull();
  });
});

describe('the redraw — an Inertia partial visit with `only`, never a reload', () => {
  it('reverts a refused chip drop to its own original day locally — no redraw needed (drag review #7, matching the span\'s own decision #2)', () => {
    renderHost();
    const handlers = armMineChipDragSpy.mock.calls.at(-1)?.[1];

    act(() => handlers?.onChipMoved?.({ taskId: 501, due: '2026-09-11' }));

    expect(document.querySelector('[data-mine-cal-day="2026-09-11"] [data-task-id="501"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-task-id="501"]')).toBeNull();

    act(() => handlers?.onChipRefused?.(501, '2026-09-10', 'Not allowed'));

    expect(routerVisitSpy).not.toHaveBeenCalled();
    expect(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-task-id="501"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-day="2026-09-11"] [data-task-id="501"]')).toBeNull();
  });

  it('redraws once a span move lands, for authoritative lane geometry', () => {
    const { page } = renderHost();
    const handlers = armMineSpanDragSpy.mock.calls.at(-1)?.[1];

    act(() => handlers?.onSpanMoved?.({ taskId: 601, startDate: '2026-09-12', dueDate: '2026-09-13' }));

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);

    const [target, options] = routerVisitSpy.mock.calls[0] as [string, Record<string, unknown>];

    expect(target).toBe(window.location.href);
    expect(options.only).toEqual(page.fetchMoreOnly);
    expect(options.preserveUrl).toBe(true);
    expect(options.preserveScroll).toBe(true);
    expect(options.preserveState).toBe(true);
    expect('reload' in options).toBe(false);
  });

  it('does NOT redraw on a refused span drop — it restores the carried original pair locally instead', () => {
    renderHost();
    const handlers = armMineSpanDragSpy.mock.calls.at(-1)?.[1];

    act(() => handlers?.onSpanRefused?.(601, { startDate: '2026-09-11', dueDate: '2026-09-12' }, 'Not allowed'));

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('never calls router.reload — the seam this file does not even import', () => {
    expect((router as unknown as { reload?: unknown }).reload).toBeUndefined();
  });
});

describe('arming the drag engines', () => {
  it('arms the chip engine on the scope container, and the span engine on the narrower [data-mine-cal-grid] inside it', () => {
    renderHost();

    expect(armMineChipDragSpy).toHaveBeenCalled();
    const [chipContainer] = armMineChipDragSpy.mock.calls.at(-1) as [HTMLElement, unknown];

    expect(chipContainer.id).toBe('tasks-mine-calendar-scope');
    expect(chipContainer.querySelector('[data-mine-cal-undated]')).not.toBeNull();

    expect(armMineSpanDragSpy).toHaveBeenCalled();
    const [spanContainer] = armMineSpanDragSpy.mock.calls.at(-1) as [HTMLElement, unknown];

    expect(spanContainer.hasAttribute('data-mine-cal-grid')).toBe(true);
  });
});

describe('the composer — contract §8.1', () => {
  it('posts to the endpoint endpointFor() chooses (page.rememberSpaceId, no personal-space id), with X-Offline-Queue: 1', async () => {
    const fetching = answering(200, { success: true, task_id: 999 });

    renderHost();

    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    const field = screen.getByTestId('mine-cal-quick-create-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    // The popover also reads quick add's board list when it opens; the create is the other call.
    const posts = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards');

    expect(posts).toHaveLength(1);

    const [url, init] = posts[0] as [string, RequestInit];

    expect(url).toBe('/spaces/4/items');

    const body = JSON.parse(init.body as string) as Record<string, unknown>;

    expect(body.title).toBe('Call the printer');
    expect(body.due_date).toBe('2026-09-10');

    const headers = init.headers as Record<string, string>;

    expect(headers['X-Offline-Queue']).toBe('1');
  });

  it('week\'s "+ Add task" under a day\'s chips opens that day\'s composer and posts that day (plan §7 W)', async () => {
    const fetching = answering(200, { success: true, task_id: 999 });

    renderHost();

    const row = document.querySelector('[data-mine-cal-day="2026-09-11"] [data-mine-cal-addrow="2026-09-11"]') as Element;

    expect(row.textContent).toContain('add_task');
    fireEvent.click(row);
    expect(document.querySelector('[data-mine-cal-day="2026-09-11"] [data-mine-cal-composer]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-addrow="2026-09-11"]')).toBeNull();

    const field = screen.getByTestId('mine-cal-quick-create-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Book the venue' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    expect(JSON.parse((fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards')[0] as [string, RequestInit])[1].body as string)).toMatchObject({ title: 'Book the venue', due_date: '2026-09-11' });
  });

  it('draws its placeholder in tokens.faint — react-native-web reads it off a `--placeholderTextColor` custom property, not a plain style', () => {
    renderHost();

    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    const field = screen.getByTestId('mine-cal-quick-create-field') as HTMLInputElement;

    expect(field.style.getPropertyValue('--placeholderTextColor')).toBe(light.faint);
  });

  it('opens the quick-create popover on the cell: date-only row, no duration chip, no task/block switch', () => {
    renderHost();

    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    const clock = screen.getByTestId('mine-cal-quick-create-clock').textContent ?? '';

    expect(clock).not.toContain(':');
    expect(clock).not.toContain('·');
    expect(screen.queryByTestId('mine-cal-quick-create-duration')).toBeNull();
    expect(screen.queryByTestId('mine-cal-quick-create-modes')).toBeNull();
    expect(screen.getByTestId('mine-cal-quick-create-description')).toBeTruthy();
    expect(screen.getByTestId('mine-cal-quick-create-priority')).toBeTruthy();
  });

  it('Enter posts a dated, untimed task carrying the description and priority', async () => {
    const fetching = answering(200, { success: true, task_id: 999 });

    renderHost();
    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);
    fireEvent.change(screen.getByTestId('mine-cal-quick-create-description'), { target: { value: 'Outline first' } });
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority-high'));

    const field = screen.getByTestId('mine-cal-quick-create-field');

    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });

    const posts = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards');
    const body = JSON.parse((posts[0] as [string, RequestInit])[1].body as string) as Record<string, unknown>;

    expect(body).toMatchObject({ title: 'Call the printer', due_date: '2026-09-10', description: 'Outline first', priority: 'high' });
    expect(body).not.toHaveProperty('due_time');
    expect(body).not.toHaveProperty('duration_minutes');
  });

  it('Escape closes the popover', () => {
    renderHost();
    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);
    fireEvent.keyDown(screen.getByTestId('mine-cal-quick-create-field'), { key: 'Escape' });

    expect(screen.queryByTestId('mine-cal-quick-create')).toBeNull();
  });
});

describe("the quick-create popover's `+` menu", () => {
  const VOCABULARY = {
    success: true,
    sections: [{ id: 3, name: 'Doing', is_done: false }],
    labels: [{ id: 5, name: 'Urgent', color: '#f00' }],
    users: [{ id: 8, name: 'Ada', username: 'ada' }],
  };

  function answeringWithVocabulary(created: Record<string, unknown>) {
    const fetching = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.endsWith('/quick-add') ? VOCABULARY : url === '/quick-add/boards' ? {} : created), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    vi.stubGlobal('fetch', fetching);

    return fetching;
  }

  const creates = (fetching: ReturnType<typeof answeringWithVocabulary>): [string, RequestInit][] =>
    (fetching.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url.endsWith('/items'));

  it('section, labels, assignee, repeat and priority reach a month cell\'s create; the files follow it', async () => {
    const fetching = answeringWithVocabulary({ success: true, task_id: 999 });

    renderHost();
    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-section'));
    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-section-panel-row-3'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-label'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-label-panel-row-5'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-assignee'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-people-panel-row-8'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-repeat'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-repeat-monthly'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority-urgent'));
    fireEvent.change(screen.getByTestId('quick-create-file'), { target: { files: [new File(['x'], 'brief.pdf')] } });
    fireEvent.change(screen.getByTestId('mine-cal-quick-create-field'), { target: { value: 'Call the printer' } });
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-submit'));

    await waitFor(() => expect(fetching.mock.calls.map((call) => call[0])).toContain('/items/999/attachments'));

    expect(creates(fetching)[0][0]).toBe('/spaces/4/items');
    expect(JSON.parse(String(creates(fetching)[0][1].body))).toMatchObject({
      title: 'Call the printer',
      due_date: '2026-09-10',
      priority: 'urgent',
      section_id: 3,
      label_ids: [5],
      assigned_to: 8,
      repeat: { frequency: 'monthly', interval: 1 },
    });
  });

  it('an untouched chip files where it says — its first row, even where the page\'s own space is another', async () => {
    const fetching = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url === '/quick-add/boards'
        ? { success: true, personal: { id: 7, name: 'My tasks' }, boards: [] }
        : { success: true, task_id: 999 }), { status: 200 })
    );

    vi.stubGlobal('fetch', fetching);
    renderHost();
    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);
    expect((await screen.findByTestId('mine-cal-quick-create-space')).textContent).toContain('My tasks');

    fireEvent.change(screen.getByTestId('mine-cal-quick-create-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-submit'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetching.mock.calls.map((call) => call[0])).toContain('/spaces/7/items');
  });

  it('changing the space clears the section: the create carries none of the old space\'s rows', async () => {
    const fetching = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url === '/quick-add/boards'
        ? { success: true, personal: { id: 4, name: 'My tasks' }, boards: [{ id: 9, name: 'Marketing', workspace: null, tenant_id: 2 }] }
        : url.endsWith('/quick-add') ? VOCABULARY : { success: true, task_id: 999 }), { status: 200 })
    );

    vi.stubGlobal('fetch', fetching);
    renderHost();
    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-section'));
    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-section-panel-row-3'));
    expect(screen.getByTestId('mine-cal-quick-create-section-chip')).toBeTruthy();

    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-space'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-space-9'));

    expect(screen.queryByTestId('mine-cal-quick-create-section-chip')).toBeNull();

    fireEvent.change(screen.getByTestId('mine-cal-quick-create-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const create = (fetching.mock.calls as unknown as [string, RequestInit][]).find(([url]) => url === '/spaces/9/items') as [string, RequestInit];

    expect(JSON.parse(String(create[1].body))).not.toHaveProperty('section_id');
  });
});

describe('the details toggle — its own scope, its own endpoint', () => {
  it('carries data-details on the scope from mount, and posts mode+span+details (not board\'s /preferences/board) on a toggle', () => {
    vi.useFakeTimers();

    try {
      const fetching = answering(200);

      renderHost();

      const scope = document.querySelector('[data-mine-cal-scope]') as Element;

      // The mount effect's own `redrawScope()` — before any toggle at all.
      expect(scope.getAttribute('data-details')).toBe('due labels');
      expect(scope.hasAttribute('data-mine-board-scope')).toBe(true);

      fireEvent.click(screen.getByTestId('mine-calendar-details-trigger'));
      fireEvent.click(screen.getByTestId('mine-calendar-details-choice-due'));

      // Synchronous — the scope attribute updates before the debounced save.
      expect(scope.getAttribute('data-details')).toBe('labels');
      expect(fetching).not.toHaveBeenCalled();

      vi.advanceTimersByTime(250);

      expect(fetching).toHaveBeenCalledTimes(1);

      const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

      expect(url).toBe('/preferences/calendar');

      const body = JSON.parse(init.body as string) as Record<string, unknown>;

      expect(body).toEqual({ mode: 'week', span: 7, details: ['labels'] });
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── Step 1 of the toolbar-popovers plan (decision C/D) ──────────────────────

describe('the details wrapper carries the anchor popovers step 2 keys off', () => {
  it('data-picker-anchor="tasks-calendar-details" on a `.tasks-picker` wrapper around the trigger and panel', () => {
    renderHost();

    const wrapper = document.querySelector('[data-picker-anchor="tasks-calendar-details"]');

    expect(wrapper).not.toBeNull();
    expect(wrapper?.className).toContain('tasks-picker');
    expect(wrapper?.querySelector('[data-picker-toggle="tasks-calendar-details"]')).not.toBeNull();
  });

  it('is absent on a year — no chip carries a fact to switch, so no wrapper and no trigger are drawn at all', () => {
    renderHost({
      calendar: { mode: 'year', anchor: '2026-01-01T00:00:00+00:00', gridStart: '2026-01-01', gridEnd: '2026-12-31', span: 365, now: '2026-09-10T09:00:00+00:00' },
      calendarChrome: { ...CHROME, details: { ...CHROME.details, choices: [] } },
      detailChoices: [],
      year: {
        headers: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
        months: [{ key: '2026-09', name: 'September', cells: [null, { day: 10, key: '2026-09-10', label: '10/09/2026', count: 2, level: 2, today: true }] }],
        total: 2,
        busiest: 2,
        focus: '2026-09-10',
      },
    });

    expect(document.querySelector('[data-picker-anchor="tasks-calendar-details"]')).toBeNull();
    expect(screen.queryByTestId('mine-calendar-details-trigger')).toBeNull();
    // The modes control still draws on a year — only the details picker is gated.
    expect(document.querySelector('[data-mine-calendar-modes]')).not.toBeNull();
  });
});

describe('isOn — decision D, the mirror of the board\'s own rule but against the calendar\'s [] fallback', () => {
  it('is false when nothing offered is currently shown', () => {
    renderHost({ details: [] });

    expect(screen.getByTestId('mine-calendar-details-trigger').style.backgroundColor).toBe('');
  });

  it('is true the instant one offered detail is shown', () => {
    renderHost({ details: ['due'] });

    expect(screen.getByTestId('mine-calendar-details-trigger').style.backgroundColor).not.toBe('');
  });
});

describe('Save for everyone — the calendar\'s own gap, ported per decision C', () => {
  afterEach(() => {
    vi.mocked(askConfirm).mockReset();
  });

  it('draws nothing when calendarChrome.details.everyone is null — canSetDefault false, the /mine guarantee', () => {
    renderHost();

    expect(screen.queryByTestId('mine-calendar-details-everyone')).toBeNull();
  });

  it('with everyone set, the button asks through confirmThen, POSTs /preferences/calendar/default, and the sentence retells', async () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    const fetching = answering(200);

    renderHost({
      calendarChrome: {
        ...CHROME,
        details: {
          ...CHROME.details,
          everyone: {
            template: 'Everyone gets :what',
            sentence: 'Everyone gets nothing',
            none: 'nothing',
            names: { due: 'due date', labels: 'labels' },
            button: 'Save for everyone',
            spaceId: 7,
          },
        },
      },
    });

    fireEvent.click(screen.getByTestId('mine-calendar-details-trigger'));

    expect(screen.getByText('Everyone gets nothing')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId('mine-calendar-details-everyone-save'));
    });

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar/default');
    expect(JSON.parse(init.body as string)).toEqual({ mode: 'week', span: 7, details: ['due', 'labels'], space_id: 7 });

    await vi.waitFor(() => expect(screen.getByText('Everyone gets due date, labels')).toBeTruthy());
  });
});

describe('single-day Google/subscribed events — parity review #1, the most severe finding this batch owns', () => {
  it('renders and counts a chip whose id is null BY CONSTRUCTION, not just a real task', () => {
    renderHost({
      calendar: { mode: 'month', anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 30, now: '2026-09-10T09:00:00+00:00' },
      byDate: {
        '2026-09-10': [
          chip({ id: 501, title: 'Ship the report', due: '2026-09-10', priority: 'high' }),
          chip({ id: null, title: 'Standup', due: '2026-09-10', type: 'gcal', event_id: 'evt-1', context: 'Work calendar' }),
        ],
      },
    });

    // Kept — a real task chip, unaffected by the fix.
    expect(document.querySelector('[data-mine-cal-chip][data-task-id="501"]')).not.toBeNull();
    // The event chip has no `id`, so it carries no `data-task-id` at all —
    // found by its own `data-event-id` instead. Before the fix,
    // `mineCalendarSingleDayChipsById`'s `Map` keyed by `chip.id` dropped
    // this chip entirely (`chip.id !== null` skipped it in the loop), so a
    // reader with a connected calendar saw no meetings on this day.
    expect(document.querySelector('[data-event-id="evt-1"]')).not.toBeNull();

    // The day-count badge counts BOTH — `calendar.blade.php:243`'s own
    // formula, which the wire-level fix restores automatically since
    // `dayCountFor` reads off the same (now-complete) collection.
    expect(screen.getByTestId('mine-calendar-day-2026-09-10-link').textContent).toBe('2');
  });

  it('an event with no due date at all would land in the undated pile the same way a task does', () => {
    renderHost({
      byDate: {},
      undated: [chip({ id: null, title: 'A stray reminder', due: null, type: 'ics', context: 'Family calendar' })],
    });

    expect(document.querySelector('[data-mine-cal-undated] [data-mine-cal-chip]')).not.toBeNull();
  });
});

describe("D2 — resolveMineCalendarChip() resolves a task chip's board name off spaceId, never leaves it null (props.ts:628-630)", () => {
  it("a task chip on another (non-home) board resolves context to that board's raw name", () => {
    const shape = resolveMineCalendarChip(
      chip({ id: 501, title: 'Ship the report', due: '2026-09-10', spaceId: 9 }),
      [] as [],
      [] as [],
      {
        spaces: [
          { id: 4, name: 'My tasks', tenant_id: 1 },
          { id: 9, name: 'Marketing', tenant_id: 1 },
        ],
        home: { id: 4, name: 'My tasks' },
        personalLabel: 'Personal task',
        here: null,
      }
    );

    expect(shape.context).toBe('Marketing');
  });

  it("a task chip on the reader's own (home) board resolves to the personal label, never the raw 'My tasks' name — MineWire.php:1500-1512's own rule", () => {
    const shape = resolveMineCalendarChip(chip({ id: 501, title: 'Ship the report', due: '2026-09-10', spaceId: 4 }), [] as [], [] as [], {
      spaces: [{ id: 4, name: 'My tasks', tenant_id: 1 }],
      home: { id: 4, name: 'My tasks' },
      personalLabel: 'Personal task',
      here: null,
    });

    expect(shape.context).toBe('Personal task');
  });

  it("on a space page, a chip living on that space names none; one placed there from another space names its home", () => {
    const context = { spaces: [{ id: 9, name: 'Marketing', tenant_id: 1 }, { id: 12, name: 'Sales', tenant_id: 1 }], home: null, personalLabel: 'Personal task', here: 9 };

    expect(resolveMineCalendarChip(chip({ id: 501, title: 'Own', due: '2026-09-10', spaceId: 9 }), [] as [], [] as [], context).context).toBeNull();
    expect(resolveMineCalendarChip(chip({ id: 502, title: 'Placed', due: '2026-09-10', spaceId: 12 }), [] as [], [] as [], context).context).toBe('Sales');
  });

  it('a task chip whose board is missing from the catalogue resolves to null rather than throwing', () => {
    const shape = resolveMineCalendarChip(chip({ id: 501, title: 'Orphaned', due: '2026-09-10', spaceId: 999 }), [] as [], [] as [], {
      spaces: [],
      home: null,
      personalLabel: 'Personal task',
      here: null,
    });

    expect(shape.context).toBeNull();
  });

  it("an event chip's own context always wins, spaceContext or not", () => {
    const shape = resolveMineCalendarChip(
      chip({ id: null, title: 'Standup', due: '2026-09-10', type: 'gcal', event_id: 'evt-1', context: 'Team calendar' }),
      [] as [],
      [] as [],
      { spaces: [{ id: 4, name: 'My tasks', tenant_id: 1 }], home: { id: 4, name: 'My tasks' }, personalLabel: 'Personal task', here: null }
    );

    expect(shape.context).toBe('Team calendar');
  });

  // ⚠️ THE TEST THAT USED TO STAND HERE ASSERTED THE DEFECT. It pinned that a
  // three-argument call resolves `context` to null "so AgendaHost.tsx keeps
  // compiling and keeps its own existing behaviour" — and AgendaHost's own
  // existing behaviour was D2: no board name on any chip of the clock, the
  // band or the undated pile. The argument is required now and both hosts
  // pass it, so the case cannot be constructed; what it was really testing is
  // pinned where it belongs, on the agenda, in `AgendaHost.test.tsx`.
  it('a task chip whose board is not in the catalogue resolves to null rather than inventing a name', () => {
    const shape = resolveMineCalendarChip(
      chip({ id: 501, title: 'Ship the report', due: '2026-09-10', spaceId: 99 }),
      [] as [],
      [] as [],
      { spaces: [{ id: 4, name: 'My tasks', tenant_id: 1 }], home: { id: 4, name: 'My tasks' }, personalLabel: 'Personal task', here: null }
    );

    expect(shape.context).toBeNull();
  });

  // ⚠️ FIX REVIEW R3 — THE TRAPDOOR IS SHUT, AND THIS IS WHAT PROVES IT.
  // The body used to open `spaceContext === undefined || wire.spaceId ===
  // undefined ? null : …`. `tsc` rejects a three-argument call, so that first
  // half was unreachable from TypeScript — but it was also the exact silent
  // `null` that let D2 ship and stay invisible for a whole round, and it was
  // reachable from a `as any` test, a JS caller, or a future untyped seam.
  // Asserting a THROW rather than a `null` is the assertion: the function now
  // fails where it used to shrug. Nothing in the product constructs this
  // call; it exists only to keep the branch from being quietly re-added.
  it('a caller that omits the space context is no longer answered with a silent null', () => {
    const noContext = undefined as unknown as Parameters<typeof resolveMineCalendarChip>[3];

    expect(() => resolveMineCalendarChip(chip({ id: 501, title: 'Ship the report', due: '2026-09-10', spaceId: 9 }), [] as [], [] as [], noContext)).toThrow();
  });

  // …and an EVENT chip, which has no `spaceId` at all, is still answered
  // rather than thrown at: that half of the guard is load-bearing and stays.
  it('an event chip with no spaceId is answered, not thrown at', () => {
    const shape = resolveMineCalendarChip(
      chip({ id: null, title: 'Standup', due: '2026-09-10', type: 'gcal', event_id: 'evt-2' }),
      [] as [],
      [] as [],
      { spaces: [{ id: 4, name: 'My tasks', tenant_id: 1 }], home: { id: 4, name: 'My tasks' }, personalLabel: 'Personal task', here: null }
    );

    expect(shape.context).toBeNull();
  });
});

describe("D2, end to end — a task chip's calendar chip draws the board-name fact (calendar-chip-body.blade.php:171-178)", () => {
  it('week mode: a task chip on another board shows that board\'s name', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing', tenant_id: 1 },
      ],
      byDate: { '2026-09-10': [chip({ id: 501, title: 'Ship the report', due: '2026-09-10', priority: 'high', spaceId: 9 })] },
    });

    const chipRoot = document.querySelector('[data-mine-cal-chip][data-task-id="501"]');

    expect(chipRoot).not.toBeNull();
    expect(chipRoot?.textContent).toContain('Marketing');
  });

  it("week mode: a task chip on the reader's own board shows the personal-task translation, never the raw board name", () => {
    renderHost({
      byDate: { '2026-09-10': [chip({ id: 501, title: 'Ship the report', due: '2026-09-10', priority: 'high', spaceId: 4 })] },
    });

    const chipRoot = document.querySelector('[data-mine-cal-chip][data-task-id="501"]');

    // `PijuT` is stubbed `(key) => key` in this suite's own `beforeEach` — the
    // literal KEY, not "Personal task", is exactly what proves `t('personal_task')`
    // was actually called, rather than the raw space name ("My tasks") leaking through.
    expect(chipRoot?.textContent).toContain('personal_task');
    expect(chipRoot?.textContent).not.toContain('My tasks');
  });

  it('month mode gains the identical fact — MineCalendarChip is shared with week/year, not agenda-only', () => {
    renderHost({
      calendar: { mode: 'month', anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 30, now: '2026-09-10T09:00:00+00:00' },
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing', tenant_id: 1 },
      ],
      byDate: { '2026-09-10': [chip({ id: 501, title: 'Ship the report', due: '2026-09-10', priority: 'high', spaceId: 9 })] },
    });

    const chipRoot = document.querySelector('[data-mine-cal-chip][data-task-id="501"]');

    expect(chipRoot?.textContent).toContain('Marketing');
  });

  it('a multi-day bar (spanRows/barChips) also resolves its board name, not only single-day chips', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing', tenant_id: 1 },
      ],
      barChips: { '601': chip({ id: 601, title: 'Prep the launch', due: '2026-09-12', start: '2026-09-11', priority: 'urgent', spaceId: 9 }) },
    });

    const barRoot = document.querySelector('[data-mine-cal-chip][data-task-id="601"]');

    expect(barRoot).not.toBeNull();
    expect(barRoot?.textContent).toContain('Marketing');
  });

  it('an event chip keeps drawing its OWN context untouched, unaffected by this fix', () => {
    renderHost({
      byDate: {
        '2026-09-10': [chip({ id: null, title: 'Standup', due: '2026-09-10', type: 'gcal', event_id: 'evt-1', context: 'Team calendar' })],
      },
    });

    const eventRoot = document.querySelector('[data-event-id="evt-1"]');

    expect(eventRoot?.textContent).toContain('Team calendar');
  });
});

describe('the Apple nav row — calendar-scroll plan, decision D, step 1', () => {
  it('Today is inert on the current window — chrome.nav.here reaches MineCalendarNav', () => {
    renderHost({ calendarChrome: { ...CHROME, nav: { ...CHROME.nav, here: true } } });

    const today = screen.getByTestId('mine-calendar-nav-today');

    expect(today.tagName).not.toBe('A');
    expect(today.hasAttribute('href')).toBe(false);
  });

  it('Today is a real, clickable link when the window is not the current one', () => {
    renderHost({ calendarChrome: { ...CHROME, nav: { ...CHROME.nav, here: false } } });

    const today = screen.getByTestId('mine-calendar-nav-today');

    expect(today.tagName).toBe('A');
    expect(today.getAttribute('href')).toBe(CHROME.nav.today.href);
  });
});

describe('the drag hint and "Plan my day" — parity review #17/#18', () => {
  it('omits the month/week question-mark hint', () => {
    renderHost();
    expect(screen.queryByTestId('mine-calendar-hint')).toBeNull();
  });

  it('draws "Plan my day" in the TOOLBAR, with its glyph read off the wire', () => {
    renderHost();

    const plan = screen.getByTestId('mine-calendar-plan');
    const navRow = document.querySelector('[data-mine-cal-nav-row]');

    // In the toolbar slot, not the nav row it used to sit in.
    expect(navRow?.contains(plan)).toBe(false);
    expect(document.querySelector('[data-mine-view-tool-slot]')?.contains(plan)).toBe(true);
    // The glyph — `chrome.plan.glyph`, previously never read.
    expect(plan.querySelector('.fas.fa-wand-magic-sparkles')).not.toBeNull();
    expect(plan.textContent).toContain('Plan my day');
  });

  /**
   * ⚠️ SEAMS REVIEW #2 — `pointsAtBladeCalendarWindow()` was deleted (rightly:
   * every calendar WINDOW this file links to is React now) and "Plan my day"
   * went with it. `/plan` is still Blade (contract §7), and an Inertia visit
   * that gets a plain HTML 200 back does not fall back to a full load — it
   * opens the error dialog. Measured on the running page: `{ errDialog: true,
   * hasPlanBody: false }`.
   */
  it('"Plan my day" is a real document load — /plan is still Blade', () => {
    const assign = vi.fn();
    const original = window.location;

    Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });

    try {
      renderHost();

      fireEvent.click(screen.getByTestId('mine-calendar-plan'));

      expect(assign).toHaveBeenCalledWith('/plan');
      expect(routerVisitSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
    }
  });
});

/**
 * `PlannerPageTest::test_my_tasks_calendar_offers_the_way_in_and_a_space_calendar_does_not()`'s
 * client half — a shared board's calendar carries no `plan` key at all now
 * (`MineScreen::calendarChrome()` omits it off `$space !== null`), and
 * `chrome.plan` reads `undefined` there. Before this fix, `CalendarHost.tsx`
 * read `chrome.plan.href` unconditionally inside the toolbar portal and would
 * have thrown a `TypeError` the moment a board's calendar rendered.
 */
describe('the plan link is gated on the wire — the shared-board regression fix', () => {
  it('renders without throwing and draws no plan link when calendarChrome carries no `plan`', () => {
    const chromeWithoutPlan: MineCalendarChrome = { ...CHROME };

    delete chromeWithoutPlan.plan;

    expect(() => renderHost({ calendarChrome: chromeWithoutPlan })).not.toThrow();

    expect(screen.queryByTestId('mine-calendar-plan')).toBeNull();
    // Only the plan item is gated — the rest of the toolbar portal still draws.
    expect(screen.getByTestId('mine-calendar-details-trigger')).not.toBeNull();
  });

  it('still draws "Plan my day" when calendarChrome carries a `plan` — `/mine`\'s own personal calendar', () => {
    renderHost();

    expect(screen.getByTestId('mine-calendar-plan')).not.toBeNull();
  });
});

// ⚠️ INVERTED, STAGE 4B (BATCH H) — this block used to pin
// `pointsAtBladeCalendarWindow()`'s own special-casing: a `cal=day`/`cal=days`
// link had to be a real document load because those two windows still
// answered plain Blade HTML, and `@inertiajs/core@3.7.0`'s
// `handleNonInertiaResponse()` opens its error dialog rather than falling
// back on a non-Inertia 200 (server review #1's own browser-proven finding).
// `AgendaHost.tsx` now renders both in React, `MyTasksController::rendersReact()`
// answers true for every `CalendarWindow` mode, and `pointsAtBladeCalendarWindow()`
// itself is deleted (`CalendarHost.tsx`'s own top docblock) — every link this
// file builds is an ordinary Inertia visit again, day/days and the year's 365
// day squares included. See `stage4b-explore-reuse.md`'s own identical note.
describe('every link is an ordinary Inertia visit now that day/days render in React too', () => {
  it("the mode picker's Agenda/Days entries visit through Inertia, exactly like Month/Week/Year", () => {
    renderHost();

    // `MineCalendarModes` sits directly in the slot now (decision C) — no
    // trigger to open, unlike the details switches below it.
    const agenda = document.querySelector('a[href*="cal=day&"]') as HTMLAnchorElement;
    const days = document.querySelector('a[href*="cal=days&"]') as HTMLAnchorElement;

    expect(agenda).not.toBeNull();
    expect(days).not.toBeNull();

    fireEvent.click(agenda);
    fireEvent.click(days);

    expect(routerVisitSpy).toHaveBeenCalledTimes(2);
    expect(routerVisitSpy.mock.calls[0]?.[0]).toContain('cal=day&');
    expect(routerVisitSpy.mock.calls[1]?.[0]).toContain('cal=days&');
  });

  it("the mode picker's Month/Week/Year entries keep the Inertia visit", () => {
    renderHost();

    fireEvent.click(document.querySelector('a[href*="cal=month&"]') as HTMLAnchorElement);

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
  });

  it("every one of the year grid's day squares visits through Inertia too", () => {
    renderHost({
      calendar: { mode: 'year', anchor: '2026-01-01T00:00:00+00:00', gridStart: '2026-01-01', gridEnd: '2026-12-31', span: 365, now: '2026-09-10T09:00:00+00:00' },
      year: {
        headers: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
        months: [{ key: '2026-09', name: 'September', cells: [null, { day: 10, key: '2026-09-10', label: '10/09/2026', count: 2, level: 2, today: true }] }],
        total: 2,
        busiest: 2,
        focus: '2026-09-10',
      },
    });

    const dayLink = document.querySelector('a[data-mine-year-day]') as HTMLAnchorElement;

    expect(dayLink).not.toBeNull();
    expect(dayLink.getAttribute('href')).toContain('cal=week');

    fireEvent.click(dayLink);

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0]?.[0]).toContain('cal=week');
  });
});

describe('choosing a window is remembered — parity review #8', () => {
  it('posts mode+span, and NO details, to /preferences/calendar, keepalive, on a mode-picker click — a mode switch must not pin the workspace default into the reader\'s own row', async () => {
    const fetching = answering(200);

    renderHost();

    await act(async () => {
      fireEvent.click(document.querySelector('a[href*="cal=month&"]') as HTMLAnchorElement);
    });

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar');
    expect(init.keepalive).toBe(true);

    const body = JSON.parse(init.body as string) as Record<string, unknown>;

    expect(body).toEqual({ mode: 'month', span: 7 });

    // And the navigation itself still happens.
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
  });

  it('does not post a preference for an ordinary nav arrow, which carries no calendarMode', () => {
    const fetching = answering(200);

    renderHost();

    fireEvent.click(screen.getByTestId('mine-calendar-nav-prev'));

    expect(fetching).not.toHaveBeenCalled();
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
  });
});

/**
 * The calendar's own keyboard shortcuts — calendar-scroll plan, decision F,
 * step 2. `useMineCalendarKeys.test.ts` owns the guard exhaustiveness (typing,
 * a picker open, `tasks-dragging`, a Tab-held chord, repeat, a modifier); this
 * describe proves the WIRING — `CalendarHost` actually calls the hook, and
 * `m`/`t`/`j`/`k` do exactly what their own link/pill does, never a second
 * copy of the POST-then-visit `switchCalendarMode` makes.
 *
 * ⚠️ WIRING TEST — removing `useMineCalendarKeys(…)` from `CalendarHost`
 * fails every test in this block, since none of them touches a link or pill
 * directly.
 */
describe('the keyboard shortcuts — decision F, step 2', () => {
  it('m switches to Month exactly like the mode-picker link — same POST, same visit', async () => {
    const fetching = answering(200);

    renderHost();

    fireEvent.keyDown(document, { key: 'm' });

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar');
    expect(JSON.parse(String(init.body))).toEqual({ mode: 'month', span: 7 });
    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=month&month=2026-09', { preserveState: true });
  });

  it('t visits nav.today.href, same as the Today pill', () => {
    renderHost();

    fireEvent.keyDown(document, { key: 't' });

    expect(routerVisitSpy).toHaveBeenCalledWith(CHROME.nav.today.href, { preserveState: true });
  });

  it('t does nothing when the reader is already on this window (here) — the pill is inert there too', () => {
    renderHost({ calendarChrome: { ...CHROME, nav: { ...CHROME.nav, here: true } } });

    fireEvent.keyDown(document, { key: 't' });

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('j visits next, k visits previous — same hrefs as the pills', () => {
    renderHost();

    fireEvent.keyDown(document, { key: 'j' });
    expect(routerVisitSpy).toHaveBeenLastCalledWith(CHROME.nav.next.href, { preserveState: true });

    fireEvent.keyDown(document, { key: 'k' });
    expect(routerVisitSpy).toHaveBeenLastCalledWith(CHROME.nav.previous.href, { preserveState: true });
  });

  it('does nothing while typing in a field', () => {
    renderHost();

    fireEvent.click(document.querySelector('[data-mine-cal-addrow="2026-09-10"]') as Element);

    const field = screen.getByTestId('mine-cal-quick-create-field');

    fireEvent.keyDown(field, { key: 'm' });

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('does nothing under body.tasks-dragging', () => {
    renderHost();
    document.body.classList.add('tasks-dragging');

    fireEvent.keyDown(document, { key: 't' });

    document.body.classList.remove('tasks-dragging');

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('does nothing with the mode picker itself open ([data-picker-panel])', () => {
    renderHost();

    const panel = document.createElement('div');

    panel.setAttribute('data-picker-panel', 'tasks-calendar-details');
    document.body.appendChild(panel);

    fireEvent.keyDown(document, { key: 'm' });

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });
});

describe('pinch between modes — calendar-scroll plan, decision G, step 9', () => {
  const month = { mode: 'month' as const, anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 3, now: '2026-09-10T09:00:00+00:00', firstDay: 1 };

  afterEach(() => {
    // A step locks until its visit finishes (never, with the visit mocked) — end it for the next test.
    document.dispatchEvent(new Event('inertia:finish'));
    vi.setSystemTime(Date.now() + 1000);
    window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }));
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  it('a plain wheel over a day never switches mode', () => {
    renderHost({ calendar: month });

    fireEvent.wheel(document.querySelector('[data-mine-cal-day="2026-09-16"]') as Element, { deltaY: -120 });

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('never while a field has focus — a composer\'s unsaved draft is not lost to the visit', () => {
    renderHost({ calendar: month });

    const field = document.body.appendChild(document.createElement('textarea'));

    field.focus();
    fireEvent.wheel(document.querySelector('[data-mine-cal-day="2026-09-16"]') as Element, { deltaY: -120, ctrlKey: true });

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('ctrl-wheel −120 over a month day POSTs the mode and visits that week — wiring: removing the host call fails this', async () => {
    const fetching = answering(200);

    renderHost({ calendar: month });

    fireEvent.wheel(document.querySelector('[data-mine-cal-day="2026-09-16"]') as Element, { deltaY: -120, ctrlKey: true });

    await act(async () => {
      await Promise.resolve();
    });

    expect(JSON.parse(String((fetching.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({ mode: 'week', span: 3 });
    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=week&week=2026-09-16', { preserveState: true });
  });
});

describe('a Google chip opens the shared meeting dialog — parity review #13', () => {
  afterEach(() => forgetEventDetail());

  it('a press on a Google chip opens the store on its event id', () => {
    renderHost({
      byDate: {
        '2026-09-10': [chip({ id: null, title: 'Standup', due: '2026-09-10', time: '09:30', type: 'gcal', event_id: 'evt-1', context: 'Work calendar' })],
      },
    });

    fireEvent.click(document.querySelector('[data-event-id="evt-1"]') as Element);

    expect(readShowingEvent()).toBe('evt-1');
  });

  it('never opens for a subscribed (ics) chip — Blade draws no dialog for that kind either', () => {
    renderHost({
      byDate: {
        '2026-09-10': [chip({ id: null, title: 'Busy', due: '2026-09-10', type: 'ics', context: 'Family calendar' })],
      },
    });

    expect(readShowingEvent()).toBeNull();
  });
});

describe('a span override feeds its own dates into the painted bar — drag review #4', () => {
  it('data-start/data-due on the bar follow the candidate range, not the unmodified wire chip', () => {
    renderHost();

    const handlers = armMineSpanDragSpy.mock.calls.at(-1)?.[1];

    act(() => handlers?.onSpanMoving?.(601, { startDate: '2026-09-13', dueDate: '2026-09-14' }));

    const bar = document.querySelector('[data-mine-cal-span][data-task-id="601"]');

    expect(bar).not.toBeNull();
    expect(bar?.getAttribute('data-start')).toBe('2026-09-13');
    expect(bar?.getAttribute('data-due')).toBe('2026-09-14');
  });
});

describe('a one-day chip pulled by its end grip paints as a bar at once — calendar-scroll plan H (step 10)', () => {
  const tuesday = { byDate: { '2026-09-08': [chip({ id: 502, title: 'Draft the brief', due: '2026-09-08' })] } };
  const barDays = (): string[] =>
    Array.from(document.querySelectorAll('[data-mine-cal-span][data-task-id="502"]')).map((bar) => bar.closest('[data-mine-cal-day]')?.getAttribute('data-mine-cal-day') ?? '');
  const oneDayChip = (): Element | null => document.querySelector('[data-mine-cal-chip]:not([data-mine-cal-span])[data-task-id="502"]');

  it('after the drop and before the server answers, a bar spans Tue–Thu and the one-day chip is gone', async () => {
    const { armMineSpanDrag } = await vi.importActual<typeof import('../spanDrag')>('../spanDrag');

    armMineSpanDragSpy.mockImplementation(armMineSpanDrag);
    // The write never answers: whatever is painted now is the optimistic paint.
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));

    try {
      renderHost(tuesday);

      const cell = (day: string): Element => document.querySelector(`[data-mine-cal-day="${day}"]`)!;
      const pointer = (type: string, clientX = 0): PointerEvent => new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, pointerId: 1, clientX });

      document.elementFromPoint = () => cell('2026-09-08');
      act(() => {
        oneDayChip()!.querySelector('[data-mine-cal-span-grip="end"]')!.dispatchEvent(pointer('pointerdown'));
      });
      document.elementFromPoint = () => cell('2026-09-10');
      act(() => {
        cell('2026-09-10').dispatchEvent(pointer('pointermove', 90));
      });
      await act(async () => {
        cell('2026-09-10').dispatchEvent(pointer('pointerup', 90));
      });

      expect(barDays()).toEqual(['2026-09-08', '2026-09-09', '2026-09-10']);
      expect(oneDayChip()).toBeNull();
    } finally {
      armMineSpanDragSpy.mockImplementation(() => () => undefined);
      delete (document as unknown as Record<string, unknown>).elementFromPoint;
    }
  });

  it('a queued (offline) write keeps the bar until the sync redraws', () => {
    renderHost(tuesday);

    const handlers = armMineSpanDragSpy.mock.calls.at(-1)?.[1];

    act(() => handlers?.onSpanMoving?.(502, { startDate: '2026-09-08', dueDate: '2026-09-10' }));
    act(() => handlers?.onSpanQueued?.(502));

    expect(barDays()).toEqual(['2026-09-08', '2026-09-09', '2026-09-10']);
    expect(oneDayChip()).toBeNull();

    // Pulled back to one day, it is a chip again.
    act(() => handlers?.onSpanMoving?.(502, { startDate: '2026-09-08', dueDate: '2026-09-08' }));

    expect(barDays()).toEqual([]);
    expect(oneDayChip()).not.toBeNull();
  });
});

it('keeps calendar explicit in drilldown and span links from a remembered-view URL', () => {
  const href = mineCalendarHref('/mine?cal=month&month=2026-09&scope=all', 'cal=day&day=2026-09-07');
  const query = new URL(href, 'https://piju.test').searchParams;
  expect(query.get('view')).toBe('calendar');
  expect(query.get('scope')).toBe('all');
  expect(query.get('day')).toBe('2026-09-07');
  expect(query.has('month')).toBe(false);
});

/**
 * ⚠️ AND THE PATH IS THE PAGE'S OWN, NOT THE `/mine` LITERAL THIS FILE USED TO
 * BUILD — work-surfaces page 12. `/spaces/{space}` answers this same screen
 * now, so every drilldown a board's calendar draws has to stay on THAT board:
 * a link back to `/mine` would silently swap the reader's single-board month
 * for their whole workload, which looks like a calendar that simply grew rows.
 * `mineCalendarUrlBase()` takes `AppScreenProps.url` and strips only the
 * window keys, so the board's own slugged path — hyphen, digits and all —
 * survives untouched.
 */
it('stays on the board it was read from when the page is /spaces/{space}', () => {
  const href = mineCalendarHref('/spaces/13-marketing-site?cal=month&month=2026-09&scope=all', 'cal=day&day=2026-09-07');
  const url = new URL(href, 'https://piju.test');

  expect(url.pathname).toBe('/spaces/13-marketing-site');
  expect(url.searchParams.get('view')).toBe('calendar');
  expect(url.searchParams.get('day')).toBe('2026-09-07');
  expect(url.searchParams.has('month')).toBe(false);
});

describe('wiring — the Arrange panel replaces the grid\'s own inline pile (calendar-scroll plan, step 3)', () => {
  it('draws MineArrangePanel.tsx inside the SAME scope chipDrag.ts is armed on, and it alone owns [data-mine-cal-undated] — removing <MineArrangePanel> from CalendarHost.tsx would fail this and drop-to-clear with it', () => {
    renderHost();

    const scope = document.getElementById('tasks-mine-calendar-scope');
    const panel = document.querySelector('[data-mine-arrange-panel]');

    expect(scope).not.toBeNull();
    expect(panel).not.toBeNull();
    // The panel is a DESCENDANT of the armed scope — the same container
    // `armMineChipDrag()` is called on, so the panel's own zone is reachable
    // by the one chip engine with no selector change.
    expect(scope?.contains(panel as Node)).toBe(true);

    // MineCalendarGrid.tsx draws NEITHER `data-mine-cal-undated-block` nor a
    // second `[data-mine-cal-undated]` any more — the web calendar stopped
    // passing it `undated` (M8). Exactly one zone, owned by the panel.
    expect(document.querySelectorAll('[data-mine-cal-undated-block]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-mine-cal-undated]')).toHaveLength(1);
    expect((panel as Element).contains(document.querySelector('[data-mine-cal-undated]'))).toBe(true);
  });

  // review m1/m3 — `renderMenu={hoistArrangeMenu}` was untested at the host:
  // `MineArrangePanel.test.tsx`'s own equivalent can only prove the panel
  // calls whatever `renderMenu` it is given, never that a host still passes
  // its own `hoistArrangeMenu`. This drives it end to end: opening "All
  // lists" must draw its listbox through `HoistedPanel`'s own portal
  // (`[data-mine-floating]`, OUTSIDE the panel's own `overflow-y: auto`
  // scroller), never in place — dropping the `renderMenu={hoistArrangeMenu}`
  // call at this host fails this.
  it('"All lists" draws through HoistedPanel, hoisted OUT of the panel\'s own scroller — removing renderMenu={hoistArrangeMenu} at this host would fail this', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing', tenant_id: 1 },
      ],
      undated: [
        chip({ id: 701, title: 'Someday task', due: null, priority: 'low', spaceId: 4 }),
        chip({ id: 702, title: 'Another list task', due: null, priority: 'low', spaceId: 9 }),
      ],
    });

    fireEvent.click(screen.getByTestId('mine-arrange-panel-space-control'));

    const hoisted = document.querySelector('[data-mine-floating]');
    const panel = document.querySelector('[data-mine-arrange-panel]');

    expect(hoisted).not.toBeNull();
    expect(panel?.contains(hoisted)).toBe(false);
  });
});

describe('the docked/overlay switch — useMineArrangeOpen (calendar-scroll plan, step 3 review m3/M4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // review m3 — this hook was never exercised: jsdom has zero width and no
  // ResizeObserver by default, so every test fell through to the Tier A
  // fallback regardless of what the hook actually measured. Mocking
  // `getBoundingClientRect` the way `AppBar.test.tsx` already does for its
  // own ResizeObserver-driven measurement proves the real wiring: a narrow
  // ROW closes the panel even though the window itself stays wide.
  it('closes the panel when the measured [data-mine-arrange-layout] row is under 760px, even at a wide window', () => {
    vi.stubGlobal('innerWidth', 1440);
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const narrow = this.hasAttribute('data-mine-arrange-layout');

      return { width: narrow ? 500 : 0 } as DOMRect;
    });

    renderHost();

    expect(screen.queryByTestId('mine-arrange-panel')?.hasAttribute('data-open')).toBe(false);
    expect(screen.getByTestId('mine-arrange-panel-toggle')).toBeTruthy();

    rect.mockRestore();
  });

  it('starts closed on a wide row when the reader never chose', () => {
    vi.stubGlobal('innerWidth', 390);
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const wide = this.hasAttribute('data-mine-arrange-layout');

      return { width: wide ? 900 : 0 } as DOMRect;
    });

    renderHost({ arrange: { open: null, due: ['none'], group: 'list', space: null, hierarchy: true } });

    expect(screen.getByTestId('mine-arrange-panel').hasAttribute('data-open')).toBe(false);

    rect.mockRestore();
  });

  // review m6 — Escape closes the panel from a document-level listener
  // (`useMineArrangeOpen.ts`'s own top docblock: `View` never forwards
  // `onKeyDown`, so this cannot live inside `MineArrangePanel.tsx` itself).
  it('Escape closes the open panel', () => {
    vi.stubGlobal('innerWidth', 1440);
    renderHost();

    expect(screen.getByTestId('mine-arrange-panel').hasAttribute('data-open')).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('mine-arrange-panel')?.hasAttribute('data-open')).toBe(false);
  });
});

describe('the Arrange panel\'s own memory — calendar-scroll plan, step 4', () => {
  // §7 P — a stored `false` applies where the panel DOCKS; the overlay
  // (≤759px of the row) ignores it on load and always starts closed.
  it('a stored open:false applies where the panel docks', () => {
    vi.stubGlobal('innerWidth', 1440);
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.hasAttribute('data-mine-arrange-layout') ? 900 : 0 } as DOMRect;
    });

    renderHost({ arrange: { open: false, due: ['none'], group: 'list', space: null, hierarchy: true } });

    expect(screen.queryByTestId('mine-arrange-panel')?.hasAttribute('data-open')).toBe(false);

    rect.mockRestore();
  });

  it('a stored open:true is IGNORED where the panel is an overlay — it still starts closed', () => {
    vi.stubGlobal('innerWidth', 390);
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.hasAttribute('data-mine-arrange-layout') ? 500 : 0 } as DOMRect;
    });

    renderHost({ arrange: { open: true, due: ['none'], group: 'list', space: null, hierarchy: true } });

    expect(screen.queryByTestId('mine-arrange-panel')?.hasAttribute('data-open')).toBe(false);
    expect(screen.getByTestId('mine-arrange-panel-toggle')).toBeTruthy();

    rect.mockRestore();
  });

  it('seeds the funnel/grouping from props.arrange, and a change POSTs the whole document to /preferences/calendar/arrange', async () => {
    vi.stubGlobal('innerWidth', 1440);
    const fetching = answering(200);

    renderHost({ arrange: { open: true, due: ['none'], group: 'priority', space: null, hierarchy: false } });

    // Seeded — grouping starts on Priority, never List.
    expect(screen.getByTestId('mine-arrange-panel-group-priority').getAttribute('data-active')).toBe('');

    fireEvent.click(screen.getByTestId('mine-arrange-panel-group-list'));

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar/arrange');
    expect(JSON.parse(String(init.body))).toEqual({
      open: true,
      due: ['none'],
      group: 'list',
      space: null,
      hierarchy: false,
      hideCompleted: false,
    });
  });

  it('omits `space` from the POST on a space page — "All lists" is a /mine-only concept', () => {
    vi.stubGlobal('innerWidth', 1440);
    const fetching = answering(200);

    renderHost({ url: '/spaces/4-my-board?view=calendar&cal=week&week=2026-09-07' });

    fireEvent.click(screen.getByTestId('mine-arrange-panel-group-priority'));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;

    expect('space' in body).toBe(false);
  });

  // ⚠️ REVIEW #6 — an overlay toggle is never remembered, and a filter POST
  // fired while the overlay happens to be open still carries the STORED
  // value, never the merely-measured one. `useMineArrangeOpen.ts`'s own top
  // docblock: "an overlay toggle is never remembered".
  it('an overlay toggle is not persisted, and a filter POST made while it is open still carries the stored value', () => {
    vi.stubGlobal('innerWidth', 390);
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.hasAttribute('data-mine-arrange-layout') ? 500 : 0 } as DOMRect;
    });
    const fetching = answering(200);

    renderHost({ arrange: { open: false, due: ['none'], group: 'list', space: null, hierarchy: true } });

    // The overlay starts closed (stored `false`, and it docks nowhere at
    // this width) — open it, an overlay toggle.
    fireEvent.click(screen.getByTestId('mine-arrange-panel-toggle'));
    expect(screen.getByTestId('mine-arrange-panel').hasAttribute('data-open')).toBe(true);
    // No POST for the overlay toggle itself.
    expect(fetching).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mine-arrange-panel-group-priority'));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;

    // The STORED value (`false`) — never the measured `true` the overlay
    // happens to show right now.
    expect(body.open).toBe(false);

    rect.mockRestore();
  });

  it('ticking Overdue in the funnel triggers a redraw, so the (absent-until-now) overdue prop is re-read', async () => {
    vi.stubGlobal('innerWidth', 1440);
    answering(200);
    renderHost();

    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel'));
    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel-overdue'));

    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalledTimes(1));
    const [target, options] = routerVisitSpy.mock.calls[0] as [string, Record<string, unknown>];

    expect(target).toBe(window.location.href);
    expect('only' in options).toBe(true);
  });

  // ⚠️ REVIEW #2 — the redraw races the save without this: a redraw that
  // lands BEFORE the POST re-reads `page.overdue` off a still-current
  // preference row, and the toggle this very click just made is not on it
  // yet. Proven by holding the fetch open and asserting `router.visit` is
  // not called until it resolves.
  it('redraws only AFTER the arrange POST resolves, never before (review #2)', async () => {
    vi.stubGlobal('innerWidth', 1440);
    let resolveFetch: (response: Response) => void = () => undefined;
    const fetching = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    }));
    vi.stubGlobal('fetch', fetching);

    renderHost();

    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel'));
    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel-overdue'));

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveFetch(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
  });

  // ⚠️ WIRING TEST — the plan's own words: "removing the host's `overdue`
  // read fails 'Overdue lists overdue tasks'." Proven here by exercising the
  // real read this host does (`page.overdue` mapped into the panel's own
  // `overdueChips`), not by mocking it away.
  it('Overdue lists overdue tasks', () => {
    vi.stubGlobal('innerWidth', 1440);
    renderHost({
      arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
      overdue: [chip({ id: 801, title: 'Way overdue', due: '2026-09-01', priority: 'high' })],
    });

    const overdueZone = document.querySelector('[data-mine-arrange-overdue]') as HTMLElement;

    expect(overdueZone).not.toBeNull();
    expect(overdueZone.querySelector('[data-mine-cal-chip][data-task-id="801"]')).not.toBeNull();
  });

  it('does not list an overdue task a second time when it is also drawn on this window\'s grid (defensive dedupe)', () => {
    vi.stubGlobal('innerWidth', 1440);
    renderHost({
      arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
      // Task 501 is ALSO `byDate`'s own single-day chip on 2026-09-10 (see `basePage`).
      overdue: [chip({ id: 501, title: 'Ship the report', due: '2026-08-20', priority: 'high' })],
    });

    const overdueZone = document.querySelector('[data-mine-arrange-overdue]') as HTMLElement;

    expect(document.querySelectorAll('[data-mine-cal-chip][data-task-id="501"]')).toHaveLength(1);
    expect(overdueZone?.querySelector('[data-task-id="501"]')).toBeNull();
  });

  // ⚠️ REVIEW #1 — an overdue chip dragged onto a day used to be read by
  // nothing: `mineCalendarSingleDayChips()` built its grid from `byDate`/
  // `undated` alone, so the override `onChipMoved` sets was never applied to
  // a chip that started in Overdue, and `overdueChips` never filtered it out
  // either. Both now read the SAME overdue source, so a move shows up in
  // both places at once.
  it('overdue → day drag: the chip is drawn on the dropped day AND leaves the Overdue list', () => {
    vi.stubGlobal('innerWidth', 1440);
    renderHost({
      arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
      overdue: [chip({ id: 801, title: 'Way overdue', due: '2026-08-01', priority: 'high' })],
    });

    const handlers = armMineChipDragSpy.mock.calls.at(-1)?.[1];

    expect(document.querySelector('[data-mine-arrange-overdue] [data-task-id="801"]')).not.toBeNull();

    act(() => handlers?.onChipMoved?.({ taskId: 801, due: '2026-09-11' }));

    expect(document.querySelector('[data-mine-cal-day="2026-09-11"] [data-task-id="801"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-arrange-overdue] [data-task-id="801"]')).toBeNull();
  });

  it('a mini-month pick three months ahead visits the right month=', () => {
    vi.stubGlobal('innerWidth', 1440);
    renderHost({
      calendar: { mode: 'month' as const, anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-11', span: 30, now: '2026-09-10T09:00:00+00:00' },
    });

    const next = screen.getByTestId('mine-arrange-panel-month-cal-next');

    fireEvent.click(next);
    fireEvent.click(next);
    fireEvent.click(next);

    const decemberDay = document.querySelector('[data-testid^="mine-arrange-panel-month-cal-day-2026-12-"]') as HTMLElement;

    expect(decemberDay).not.toBeNull();
    fireEvent.click(decemberDay);

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0]?.[0]).toContain('month=2026-12');
  });
});
