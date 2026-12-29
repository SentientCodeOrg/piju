/**
 * `AgendaHost` — `/mine`'s day/days agenda container, stage 4b batch H. This
 * suite is deliberately weighted toward the SIX SEAMS the contract names as
 * the whole reason this batch exists (`stage4b-contract.md`'s own numbering,
 * kept below): nothing else in the pipeline could close them, since each one
 * sits between two OTHER batches' finished files.
 *
 * ⚠️ THE REAL `MineAgendaGrid`/`MineAgendaBand`/`MineAgendaFold`/
 * `MineAgendaComposer`/`MineCalendarChip`/`MineCalendarNav`/`MineCalendarDetails`
 * RENDER, UNMOCKED — `CalendarHost.test.tsx`'s own standing rule: a marker
 * asserted against a hand-built stand-in proves nothing about what the other
 * batches actually shipped. Likewise `useMineAgendaZoom`/`useMineAgendaNow`/
 * `useMineAgendaCompose`/`useMineCalendarShell` run for real.
 *
 * ⚠️ `agendaDrag.ts` IS MOCKED AT ITS OWN `arm*`/`disarm*` BOUNDARY, the
 * identical reason `CalendarHost.test.tsx` mocks `chipDrag.ts`/`spanDrag.ts`:
 * this file asserts AgendaHost arms the right container with handlers that
 * reconcile state correctly, and tears it down correctly; whether
 * `agendaDrag.ts`'s own pointer physics matches a real drag is that file's
 * own suite's job.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { router } from '@inertiajs/react';
import { TokensProvider } from '../../../../ui/tokens';
import { palette } from '@piju/ui/palette';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, routerReplaceSpy, armMineAgendaDragSpy, disarmMineAgendaDragSpy, loadDrawerSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  routerReplaceSpy: vi.fn(),
  armMineAgendaDragSpy: vi.fn<typeof import('../agendaDrag').armMineAgendaDrag>(() => () => undefined),
  disarmMineAgendaDragSpy: vi.fn<typeof import('../agendaDrag').disarmMineAgendaDrag>(() => undefined),
  // ⚠️ KEPT THOUGH `AgendaHost.tsx` NO LONGER CALLS IT, AND THAT IS THE
  // ASSERTION. §6 used to await `loadDrawer()` before it could install
  // `planFor`; it registers with `web/planFor.ts` on mount now, with nothing to
  // wait for. The spy stays wired to a promise that NEVER RESOLVES (see
  // `beforeEach`), so every §6 test below is also a statement that the seam
  // does not depend on that promise — a loader-shaped mock that is never
  // satisfied and a token that appears anyway.
  loadDrawerSpy: vi.fn<() => Promise<void>>(() => new Promise(() => undefined)),
}));

// `usePage().props.reader.region` — plan §5. `24h`/Monday by default, which
// reproduces every existing expectation in this file unchanged; a test that
// needs another clock mutates `regionStub` before rendering.
const regionStub = { weekStart: 1, clock: '24h' as '24h' | '12h' };

vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisitSpy, replace: routerReplaceSpy },
  usePage: () => ({ props: { reader: { region: regionStub } } }),
}));

vi.mock('../agendaDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../agendaDrag')>();

  return { ...actual, armMineAgendaDrag: armMineAgendaDragSpy, disarmMineAgendaDrag: disarmMineAgendaDragSpy };
});

// ⚠️ RESOLVED RELATIVE TO **THIS FILE** (`__tests__/`, one level deeper than
// `AgendaHost.tsx` itself) — both specifiers resolve to the same
// `resources/js/web/drawer.ts` module; see this file's own report for the
// arithmetic if this ever looks wrong.
vi.mock('../../../drawer', () => ({ loadDrawer: loadDrawerSpy }));

// `useMineDetailsEveryone`'s own `confirmThen()` — `CalendarHost.test.tsx`'s
// identical mock, so "Save for everyone" can be driven end to end.
vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { askConfirm } from '../../../chrome/confirmStore';
import { forgetEventDetail, readShowingEvent } from '../../../chrome/eventDetailStore';
import { AgendaHost } from '../AgendaHost';
import { forgetAgendaPlanFor, readAgendaPlanFor } from '../../../planFor';
import '../../../runChip';
import type {
  MineAgendaHour,
  MineAgendaTimedChip,
  MineBarChips,
  MineByDate,
  MineCalendarChip,
  MineCalendarChrome,
  MineCalendarProps,
  MineDayAgenda,
  MineDaysAgenda,
  MineFilters,
  MineSpanChips,
  MineSpanRows,
} from '../props';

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

/** `hours[0..23]`, `firstHour=8`/`lastHour=17` — early is 00:00-07:59, open is 08:00-17:59, late is 18:00-23:59. */
function hours(): MineAgendaHour[] {
  return Array.from({ length: 24 }, (_unused, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    band: hour < 8 ? 'early' : hour >= 18 ? 'late' : 'open',
  }));
}

const CHROME: MineCalendarChrome & {
  agenda: {
    allDay: string;
    showEarlierHours: string;
    hideEarlierHours: string;
    showLaterHours: string;
    hideLaterHours: string;
    nothingDue: string;
    agendaZoom: string;
    agendaZoomIn: string;
    agendaZoomOut: string;
  };
  /**
   * ⚠️ REQUIRED HERE THOUGH OPTIONAL ON THE WIRE — `plan` is absent on a
   * board (`MineScreen::calendarChrome()` omits it off `$space !== null`), so
   * `MineCalendarChrome.plan` is optional. This fixture is `/mine`'s own
   * personal calendar, which always carries it; pinning that here lets the
   * cases below spread `CHROME.plan` without a non-null assertion each time.
   * The board's absent-`plan` case builds its own `MineCalendarChrome` below.
   */
  plan: NonNullable<MineCalendarChrome['plan']>;
} = {
  details: {
    label: 'Day',
    icon: 'fas fa-sun',
    windowTitle: 'View',
    title: 'Details',
    modes: [
      { key: 'year', icon: 'fas fa-calendar', label: 'Year', href: '/mine?view=calendar&cal=year&year=2026', current: false },
      { key: 'month', icon: 'fas fa-calendar-days', label: 'Month', href: '/mine?view=calendar&cal=month&month=2026-09', current: false },
      { key: 'week', icon: 'fas fa-calendar-week', label: 'Week', href: '/mine?view=calendar&cal=week&week=2026-09-07', current: false },
      { key: 'days', icon: 'fas fa-table-columns', label: 'Days', href: '/mine?view=calendar&cal=days&day=2026-09-10&span=3', current: false },
      { key: 'day', icon: 'fas fa-calendar-day', label: 'Day', href: '/mine?view=calendar&cal=day&day=2026-09-10', current: true },
    ],
    choices: [{ key: 'due', label: 'Due date' }],
    everyone: null,
  },
  nav: {
    label: '10 September 2026',
    previous: { href: '/mine?view=calendar&cal=day&day=2026-09-09', label: 'Previous day' },
    next: { href: '/mine?view=calendar&cal=day&day=2026-09-11', label: 'Next day' },
    today: { href: '/mine?view=calendar&cal=day&day=2026-09-10', label: 'Today' },
    here: false,
    hint: { text: 'Drag a task onto an hour to schedule it.', show: 'Show hint', hide: 'Hide hint' },
    // `null` on `cal=day` — a day is a calendar unit and knows its own length.
    span: null,
  },
  grid: {
    openDay: 'Open :date',
    addTaskOn: 'Add a task on :date',
    noDueDate: 'No due date',
    undatedDropHint: 'Drop a task here to remove its due date',
    googleEvent: 'Google Calendar event',
    year: { keys: '', scale: 'How much is due', nothing: 'Nothing is due in :year.', steps: [] },
  },
  plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
  agenda: {
    allDay: 'All day',
    showEarlierHours: 'Earlier hours',
    hideEarlierHours: 'Hide earlier hours',
    showLaterHours: 'Later hours',
    hideLaterHours: 'Hide later hours',
    nothingDue: 'Nothing due on this day.',
    agendaZoom: 'How tall an hour is',
    agendaZoomIn: 'Taller hours',
    agendaZoomOut: 'Shorter hours',
    runPresence: 'Running timer',
  },
};

function dayAgenda(over: Partial<MineDayAgenda> = {}): MineDayAgenda {
  return {
    allDay: [],
    timed: [],
    hours: hours(),
    earlyOpen: false,
    lateOpen: false,
    earlyCount: 0,
    lateCount: 0,
    windowStart: 480,
    earlyMinutes: 480,
    lateMinutes: 1080,
    firstHour: 8,
    lastHour: 17,
    count: 0,
    isToday: true,
    nowMinutes: 600,
    ...over,
  };
}

function daysAgendaColumn(key: string, over: Partial<MineDaysAgenda['days'][number]> = {}) {
  return { key, date: `${key}T00:00:00+00:00`, isToday: false, allDay: [], timed: [], count: 0, ...over };
}

function daysAgenda(over: Partial<MineDaysAgenda> = {}): MineDaysAgenda {
  return {
    days: [daysAgendaColumn('2026-09-10', { isToday: true }), daysAgendaColumn('2026-09-11'), daysAgendaColumn('2026-09-12')],
    hours: hours(),
    earlyOpen: false,
    lateOpen: false,
    earlyCount: 0,
    lateCount: 0,
    windowStart: 480,
    earlyMinutes: 480,
    lateMinutes: 1080,
    firstHour: 8,
    lastHour: 17,
    count: 0,
    nowMinutes: 600,
    bandRows: 1,
    ...over,
  };
}

/** One day (`cal=day`), a Tuesday, `firstHour=8`/`lastHour=17` — a reasonably realistic fixture, not the edge case where `earlyMinutes`/`lateMinutes` hit 0/1440 (covered separately). */
function basePage(over: Partial<MineCalendarProps> & { truncatedNote?: string | null; url?: string; calendarChrome?: MineCalendarChrome } = {}) {
  const { truncatedNote = null, url = '/mine?view=calendar&cal=day&day=2026-09-10', ...rest } = over;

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
    fetchMoreOnly: ['agenda'],
    ownSummary: { count: 3, total: 3 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },

    calendar: { mode: 'day' as const, anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-10T10:00:00+00:00' },
    byDate: [] as MineByDate,
    spanRows: [] as MineSpanRows,
    spanChips: [] as MineSpanChips,
    barChips: [] as MineBarChips,
    agenda: dayAgenda(),
    daysAgenda: null,
    year: null,
    undated: [],
    arrange: { open: true, due: ['none'], group: 'list', space: null, hierarchy: true },
    detailChoices: ['due'],
    details: ['due'],
    canSetDefault: false as const,
    everyone: [] as readonly never[],
    newTaskMinutes: null,
    timeBlocks: true,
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
  const rendered = render(<AgendaHost page={page} icon={icon} />);

  return { page, ...rendered };
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  loadDrawerSpy.mockReturnValue(new Promise(() => undefined));
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
  forgetAgendaPlanFor();
  // `useMineAgendaReveal`'s own scroll-to-now — jsdom implements neither
  // method and logs "Not implemented" to stderr on every mount otherwise.
  window.scrollTo = vi.fn();
  window.scrollBy = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  // Measured in natural hours (96px); with nothing stored the agenda now opens at 0.8x
  // (`MINE_AGENDA_ZOOM_DEFAULT_STEP`, owner 2026-10-12), so pin the rung these were written for.
  window.localStorage.setItem('app.agenda.zoom', '2');
});

afterEach(() => {
  window.localStorage.removeItem('app.agenda.zoom');
  delete (window as unknown as Record<string, unknown>).PijuT;
  forgetAgendaPlanFor();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  regionStub.clock = '24h';
});

// ─────────────────────────────────────────────────────────────────────────
// Basic rendering — day and days.
// ─────────────────────────────────────────────────────────────────────────

describe('basic rendering', () => {
  it('names the running-timer group with the server-provided sentence', () => {
    renderHost({ openRun: {
      task_id: 501, title: 'Write the brief', url: '/items/501',
      started_at: '2026-09-10T09:00:00Z', elapsed_seconds: 60,
      elapsed_minutes: 1, elapsed_said: '1m', can_stop: true,
      can_discard: true, unattended: false, proposed_minutes: 1,
      paused: false,
    } });
    expect(screen.getByTestId('mine-agenda-run-presence').getAttribute('aria-label')).toBe('Running timer');
  });

  it('renders the nav, the band, the grid and the Arrange panel for a single day', () => {
    renderHost();

    expect(screen.getByTestId('mine-agenda-nav')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-band')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-grid')).toBeTruthy();
    // decision E, step 3 — the inline pile is `MineArrangePanel.tsx` now.
    expect(screen.getByTestId('mine-arrange-panel')).toBeTruthy();
    // Every hour is drawn — contract L30 — even though the fold is closed.
    //
    // ⚠️ COUNTED ON THE RULER, NOT ACROSS THE PAGE. Parity review #7 gave the
    // CANVAS gridlines `data-mine-agenda-hour` as well, because `app.css`'s
    // fold transition names that marker and a gridline carrying only
    // `data-band` snapped to its final height while the ruler was still
    // rolling. So a bare document-wide count is 24 per node type, not 24 —
    // one ruler row plus one gridline per hour per canvas. Both are asserted,
    // because the whole point of #7 is that the two numbers move together.
    const ruler = screen.getByTestId('mine-agenda-grid-ruler');
    expect(ruler.querySelectorAll('[data-mine-agenda-hour]').length).toBe(24);
    expect(document.querySelectorAll('[data-mine-agenda-canvas] [data-mine-agenda-hour]').length).toBe(24);
  });

  it('uses the active dark palette for zoom and planning controls', () => {
    const tokens = palette('dark', 'indigo');
    render(<TokensProvider tokens={tokens}><AgendaHost page={basePage()} icon={icon} /></TokensProvider>);
    const expected = document.createElement('span');
    expected.style.color = tokens['ink-soft'];
    const zoom = screen.getByTestId('mine-agenda-zoom-in').querySelector('[dir="auto"]')!;
    expect(getComputedStyle(zoom).color).toBe(expected.style.color);
    const plan = screen.getByTestId('mine-agenda-plan');
    expect(getComputedStyle(plan.querySelector('[dir="auto"]')!).color).toBe(expected.style.color);
  });

  it('keeps an all-day task in today’s band when its due date is later', () => {
    renderHost({ agenda: dayAgenda({ count: 1, allDay: [
      { id: 78, title: 'Across several days', start: '2026-09-09', due: '2026-09-12', spaceId: 4 },
    ] }) });
    expect(screen.getByTestId('mine-agenda-band').textContent).toContain('Across several days');
  });

  it('draws a spanning task once in each server-assigned day band', () => {
    renderHost({
      calendar: { ...basePage().calendar, mode: 'days' },
      daysAgenda: daysAgenda({ days: ['2026-09-10', '2026-09-11', '2026-09-12'].map((day) =>
        daysAgendaColumn(day, { count: 1, allDay: [
          { id: 78, title: 'Across several days', start: '2026-09-09', due: '2026-09-12', spaceId: 4 },
        ] })
      ) }),
    });
    for (const day of ['2026-09-10', '2026-09-11', '2026-09-12']) {
      expect(screen.getByTestId(`mine-agenda-band-zone-${day}`).textContent).toContain('Across several days');
    }
    expect(screen.getAllByText('Across several days')).toHaveLength(3);

    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)?.[1];
    expect(handlers).toBeDefined();
    act(() => handlers!.onChipMoving?.(78, { taskId: 78, due: '2026-09-11', time: null }));
    expect(screen.getAllByText('Across several days')).toHaveLength(1);
    expect(screen.getByTestId('mine-agenda-band-zone-2026-09-11').textContent).toContain('Across several days');

    act(() => handlers!.onChipScheduleRefused?.(78, { taskId: 78, due: '2026-09-12', time: null }, 'refused'));
    expect(screen.getAllByText('Across several days')).toHaveLength(3);
  });

  /**
   * D2, on the agenda's own three surfaces.
   *
   * ⚠️ THIS IS THE CASE `CalendarHost.test.tsx` USED TO PIN THE WRONG WAY
   * ROUND. `resolveMineCalendarChip`'s `spaceContext` landed OPTIONAL so the
   * batch fixing the calendar grid need not touch this file, and a test there
   * asserted that a three-argument call resolves `context` to null "so
   * AgendaHost.tsx keeps compiling and keeps its own existing behaviour" — but
   * that behaviour was the defect: Blade's chip reads
   * `11/09 · DA Dev Admin · Cotton · Medium · ⊞ Personal task` and every chip
   * here stopped at `Medium`. The argument is required now; these three pin
   * that the agenda actually passes it, on the clock, in the band and in the
   * undated pile alike.
   */
  it('a timed chip on the clock draws its board name', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing site', tenant_id: 1 },
      ],
      agenda: dayAgenda({
        count: 1,
        timed: [{ id: 77, title: 'Ship the report', due: '2026-09-10', time: '10:00', spaceId: 9, startMinutes: 600, endMinutes: 660, lane: 0, lanes: 1 }],
      }),
    });

    expect(screen.getByText('Marketing site')).toBeTruthy();
  });

  it("a band chip on the reader's own board says Personal task, not the board's name", () => {
    renderHost({
      agenda: dayAgenda({ count: 1, allDay: [{ id: 78, title: 'Testing', due: '2026-09-10', spaceId: 4 }] }),
    });

    // ⚠️ THE LITERAL KEY, NOT "Personal task", AND THAT IS THE ASSERTION.
    // No locale module is loaded here, so `t('personal_task')` returns
    // its own key — which is what proves the label came from that lookup
    // rather than from the board's name. `CalendarHost.test.tsx:624` pins the
    // grid's half of this the same way.
    expect(screen.getByText('personal_task')).toBeTruthy();
    expect(screen.queryByText('My tasks')).toBeNull();
  });

  it('places a task moved from the undated pile at the top of the all-day band', () => {
    renderHost({
      agenda: dayAgenda({ count: 1, allDay: [{ id: 78, title: 'Already here', due: '2026-09-10' }] }),
      undated: [{ id: 79, title: 'Moved here', due: null }],
    });
    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];
    act(() => handlers.onChipMoving(79, { taskId: 79, due: '2026-09-10', time: null }));
    const zone = screen.getByTestId('mine-agenda-band-zone-2026-09-10');
    expect(Array.from(zone.children).map((child) => child.getAttribute('data-task-id'))).toEqual(['79', '78']);
    expect(screen.getByTestId('mine-agenda-band-list-2026-09-10').getAttribute('data-mine-agenda-band-scroll')).toBe('2026-09-10');
  });

  it('an undated chip in the pile draws its board name too', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing site', tenant_id: 1 },
      ],
      undated: [{ id: 79, title: 'No date yet', due: null, spaceId: 9 }],
    });

    expect(screen.getByText('Marketing site')).toBeTruthy();
  });

  it('draws no day-head row in `day` mode', () => {
    renderHost();
    expect(screen.queryByTestId('mine-agenda-day-head')).toBeNull();
  });

  it('draws the day-head row in `days` mode', () => {
    renderHost({ calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' }, agenda: null, daysAgenda: daysAgenda() });
    expect(screen.getByTestId('mine-agenda-day-head')).toBeTruthy();
  });

  it('draws one canvas per days-mode column, each with its own weekday link', () => {
    renderHost({
      calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda(),
    });

    expect(document.querySelectorAll('[data-mine-agenda-canvas]').length).toBe(3);
    expect(screen.getByTestId('mine-agenda-day-head-2026-09-10')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-day-head-2026-09-11')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-day-head-2026-09-12')).toBeTruthy();
  });

  // "Sat26" — the weekday name and the day number rendered as two bare
  // `<Text>` siblings inside the day-head anchor, which has no flex layout of
  // its own, so they sat on one inline line with no gap. A gapped row keeps them
  // on the one line the fixed 34px sticky header has room for.
  it('sets the day-head weekday name and day number apart on one line', () => {
    renderHost({ calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' }, agenda: null, daysAgenda: daysAgenda() });
    const link = screen.getByTestId('mine-agenda-day-head-2026-09-10');
    const stack = link.firstElementChild as HTMLElement;
    expect(stack?.style.flexDirection).toBe('row');
    expect(stack?.style.gap).toBe('4px');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 1 — `data-mine-agenda-scope`.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 1 — data-mine-agenda-scope', () => {
  it('is rendered on the host\'s own root', () => {
    renderHost();

    const scope = document.querySelector('[data-mine-agenda-scope]');

    expect(scope).not.toBeNull();
    expect(scope?.id).toBe('tasks-mine-agenda-scope');
  });

  it('is the same node that carries data-details/data-details-other for the shared five-fact CSS gate', () => {
    renderHost({ details: ['due'], detailChoices: ['due'] });

    const scope = document.querySelector('[data-mine-agenda-scope]');

    expect(scope?.hasAttribute('data-mine-board-scope')).toBe(true);
    expect(scope?.getAttribute('data-details')).toBe('due');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 2 — data-mine-agenda-days / -row / -body.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 2 — data-mine-agenda-days / -row / -body', () => {
  it('does not carry data-mine-agenda-days in `day` mode', () => {
    renderHost();
    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-mine-agenda-days')).toBe(false);
  });

  it('carries data-mine-agenda-days in `days` mode', () => {
    renderHost({ calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' }, agenda: null, daysAgenda: daysAgenda() });
    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-mine-agenda-days')).toBe(true);
  });

  it('wraps both the day-head row and the all-day band in data-mine-agenda-row', () => {
    renderHost({ calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' }, agenda: null, daysAgenda: daysAgenda() });

    const rows = document.querySelectorAll('[data-mine-agenda-row]');

    expect(rows.length).toBe(2);
    expect(rows[0]?.contains(screen.getByTestId('mine-agenda-day-head'))).toBe(true);
    expect(rows[1]?.contains(screen.getByTestId('mine-agenda-band'))).toBe(true);
  });

  it('wraps the hour grid in data-mine-agenda-body', () => {
    renderHost();

    const body = document.querySelector('[data-mine-agenda-body]');

    expect(body).not.toBeNull();
    expect(body?.contains(screen.getByTestId('mine-agenda-grid'))).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 3 — data-window-start / data-window-end.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 3 — data-window-start / data-window-end', () => {
  it('defaults to earlyMinutes/lateMinutes (both folds closed)', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, lateOpen: false, earlyMinutes: 480, lateMinutes: 1080 }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas]');

    expect(canvas?.getAttribute('data-window-start')).toBe('480');
    expect(canvas?.getAttribute('data-window-end')).toBe('1080');
  });

  // ⚠️ AND THE ATTRIBUTES ARE NOT THE POINT — WHERE THE LINE LANDS IS, AND
  // WHEN. The case above passes with the now-line several hours out of place:
  // that is how `/plan`'s own copy of this seam shipped (a reader saw the line
  // 768px below the grid, "then after some seconds it loads normally" — the
  // next minute boundary). Here the damage was one PAINTED FRAME rather than a
  // minute, because this host's seam and the ticker's own mount effect are
  // both passive and run in declaration order — but the frame is real:
  // `useMineAgendaNow()`'s corrector is a LAYOUT effect (its own fix review
  // R6), so it ticks before any passive effect on the commit, and with no
  // window attributes written yet it falls back to `0` and writes midnight's
  // offset onto the line the browser is about to paint.
  //
  // ⚠️ WHICH IS WHY IT IS READ FROM A SIBLING'S OWN LAYOUT EFFECT. Everything
  // that flushes a render in a test — RTL's `render()`, `act()`, even
  // `flushSync()` — flushes the passive effects with it, so by the time any
  // of them returns the line has already been corrected and the frame is
  // invisible. That is exactly why a green suite said nothing about this.
  // Layout effects run in tree order, so a probe mounted AFTER the host sees
  // the DOM the browser would paint.
  //
  // ⚠️ FALSIFIED: turning SEAM 3 back into a `useEffect` turns this red at
  // `960px` (`600/60 × 96`, midnight's own origin) against the window's
  // `192px`.
  it('has the now-line at the drawn window, not at midnight, in the frame it first paints', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 10, 10, 0, 0));

    let painted: string | null = null;

    function PaintProbe(): null {
      React.useLayoutEffect(() => {
        painted = (document.querySelector('[data-mine-agenda-now]') as HTMLElement | null)?.style.top ?? null;
      });

      return null;
    }

    try {
      const page = basePage({ agenda: dayAgenda({ earlyOpen: false, earlyMinutes: 480, lateOpen: false, lateMinutes: 1080, nowMinutes: 600 }) });

      render(
        <>
          <AgendaHost page={page} icon={icon} />
          <PaintProbe />
        </>
      );

      // The hour height this render actually drew with — read off an open
      // hour's own gridline rather than restated here, so a change to the
      // zoom ladder's default cannot make this assert the wrong pixel.
      const hourHeightPx = parseFloat((document.querySelector('[data-mine-agenda-hour="12"]') as HTMLElement).style.height);

      expect(painted).toBe(`${((600 - 480) / 60) * hourHeightPx}px`);
      expect((document.querySelector('[data-mine-agenda-now]') as HTMLElement).hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reveals new work after an in-window refresh without closing manually opened hours', () => {
    const { rerender, page } = renderHost();
    // A redraw parses a fresh `calendar` — the page store's own "new seed" rule.
    rerender(<AgendaHost page={{ ...page, calendar: { ...page.calendar }, agenda: dayAgenda({ earlyCount: 1, lateCount: 1, earlyOpen: true, lateOpen: true }) }} icon={icon} />);
    const canvas = () => document.querySelector('[data-mine-agenda-canvas]');
    expect(canvas()?.getAttribute('data-window-start')).toBe('0');
    expect(canvas()?.getAttribute('data-window-end')).toBe('1440');

    rerender(<AgendaHost page={{ ...page, calendar: { ...page.calendar }, agenda: dayAgenda() }} icon={icon} />);
    expect(canvas()?.getAttribute('data-window-start')).toBe('0');
    expect(canvas()?.getAttribute('data-window-end')).toBe('1440');
  });

  it.each(['onChipResizing', 'onBlockResizing'] as const)('%s reveals a resize that crosses a folded boundary', (handler) => {
    renderHost();
    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];
    const canvas = () => document.querySelector('[data-mine-agenda-canvas]');

    // Ending exactly at the evening boundary still fits in the open hours.
    act(() => handlers[handler](78, { start: 1020, minutes: 60 }));
    expect(canvas()?.getAttribute('data-window-end')).toBe('1080');
    act(() => handlers[handler](78, { start: 1020, minutes: 65 }));
    expect(canvas()?.getAttribute('data-window-end')).toBe('1440');

    act(() => handlers[handler](78, { start: 475, minutes: 60 }));
    expect(canvas()?.getAttribute('data-window-start')).toBe('0');
    // Ending/cancelling a preview leaves the revealed hours available.
    act(() => handlers[handler](78, null));
    expect(canvas()?.getAttribute('data-window-start')).toBe('0');
    expect(canvas()?.getAttribute('data-window-end')).toBe('1440');
  });

  it('moves to 0/1440 once both folds are opened by a press', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, lateOpen: false, earlyCount: 0, lateCount: 0 }) });

    fireEvent.click(screen.getByTestId('mine-agenda-fold-early'));
    fireEvent.click(screen.getByTestId('mine-agenda-fold-late'));

    const canvas = document.querySelector('[data-mine-agenda-canvas]');

    expect(canvas?.getAttribute('data-window-start')).toBe('0');
    expect(canvas?.getAttribute('data-window-end')).toBe('1440');
  });

  it('is written onto EVERY canvas in `days` mode, each with the same window-wide numbers', () => {
    renderHost({
      calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda({ earlyMinutes: 480, lateMinutes: 1080 }),
    });

    document.querySelectorAll('[data-mine-agenda-canvas]').forEach((canvas) => {
      expect(canvas.getAttribute('data-window-start')).toBe('480');
      expect(canvas.getAttribute('data-window-end')).toBe('1080');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 4 — data-early-open.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 4 — data-early-open', () => {
  it('is absent while the early band is folded', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false }) });

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-early-open')).toBe(false);
  });

  it('appears the moment the early band opens — derived from windowStart === 0, never a second flag', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyCount: 0 }) });

    fireEvent.click(screen.getByTestId('mine-agenda-fold-early'));

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-early-open')).toBe(true);
  });

  it('is already present on first paint when the server itself resolved earlyOpen true', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, earlyCount: 2 }) });

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-early-open')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 5 — data-mine-agenda-folding, transient.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 5 — data-mine-agenda-folding is transient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is set the instant a fold press changes state, and cleared 260ms later', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyCount: 0 }) });

    act(() => {
      fireEvent.click(screen.getByTestId('mine-agenda-fold-early'));
    });

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-mine-agenda-folding')).toBe(true);

    act(() => {
      vi.advanceTimersByTime(260);
    });

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-mine-agenda-folding')).toBe(false);
  });

  it('is never set at all for a REFUSED fold (a band holding work cannot close)', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, earlyCount: 3 }) });

    act(() => {
      fireEvent.click(screen.getByTestId('mine-agenda-fold-early'));
    });

    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-mine-agenda-folding')).toBe(false);
    // And the state genuinely did not change either — still open.
    expect(document.querySelector('[data-mine-agenda-canvas]')?.getAttribute('data-window-start')).toBe('0');
  });

  it('is cleared on unmount, mid-transition', () => {
    const { unmount } = renderHost({ agenda: dayAgenda({ earlyOpen: false, earlyCount: 0 }) });
    const scope = document.querySelector('[data-mine-agenda-scope]') as Element;

    act(() => {
      fireEvent.click(screen.getByTestId('mine-agenda-fold-early'));
    });

    expect(scope.hasAttribute('data-mine-agenda-folding')).toBe(true);

    unmount();

    expect(scope.hasAttribute('data-mine-agenda-folding')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ SEAM 6 — armMineAgendaDrag / disarmMineAgendaDrag.
// ─────────────────────────────────────────────────────────────────────────

describe('seam 6 — the drag engine is armed on the scope root, and torn down on unmount', () => {
  it('arms with the scope root as the container', () => {
    renderHost();

    expect(armMineAgendaDragSpy).toHaveBeenCalled();
    const [container] = armMineAgendaDragSpy.mock.calls[armMineAgendaDragSpy.mock.calls.length - 1] ?? [];

    expect(container).toBe(document.getElementById('tasks-mine-agenda-scope'));
  });

  it('calls disarmMineAgendaDrag with the same container exactly once, on unmount', () => {
    const { unmount } = renderHost();

    expect(disarmMineAgendaDragSpy).not.toHaveBeenCalled();

    const scope = document.getElementById('tasks-mine-agenda-scope');

    unmount();

    expect(disarmMineAgendaDragSpy).toHaveBeenCalledTimes(1);
    expect(disarmMineAgendaDragSpy).toHaveBeenCalledWith(scope);
  });

  it('a landed block move redraws (never a router.reload) — the handler this file wires', () => {
    renderHost();

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];

    act(() => handlers?.onBlockMoved({ blockId: 1, day: '2026-09-10', start: 600, minutes: 30 }));

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy.mock.calls[0]?.[1]).toMatchObject({ preserveUrl: true, preserveScroll: true, preserveState: true });
  });

  it('a queued chip schedule marks the task pending — MineCalendarChip.tsx draws no data attribute for it, only its own `.chipPending` STYLE (an inline outline, verified directly: react-native-web resolves it to `style`, not a new class)', () => {
    renderHost({
      agenda: dayAgenda({
        timed: [
          { ...chip({ id: 501, title: 'Write the brief', due: '2026-09-10' }), time: '09:00', startMinutes: 540, endMinutes: 600, lane: 0, lanes: 1 },
        ],
      }),
    });

    const before = (document.querySelector('[data-mine-cal-chip][data-task-id="501"]') as HTMLElement | null)?.style.outlineStyle;

    expect(before ?? '').toBe('');

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];

    act(() => handlers?.onChipScheduleQueued?.(501));

    const after = (document.querySelector('[data-mine-cal-chip][data-task-id="501"]') as HTMLElement | null)?.style.outlineStyle;

    expect(after).toBe('dashed');
  });

  it('restores a refused block move to its original day and geometry', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockChip()], count: 1 }) });

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];
    const block = document.querySelector('[data-mine-agenda-block][data-start="540"]') as HTMLElement;

    act(() => handlers?.onBlockMoving?.(77, { blockId: 77, day: '2026-09-10', start: 720, minutes: 90 }));
    expect(document.querySelector('[data-mine-agenda-block][data-start="720"]')).not.toBeNull();

    act(() => handlers?.onBlockMoveRefused?.(77, { blockId: 77, day: '2026-09-10', start: 540, minutes: 60 }, 'refused'));
    expect(document.querySelector('[data-mine-agenda-block][data-start="540"]')).toBe(block);
    expect(block.getAttribute('data-minutes')).toBe('60');
  });

  it('restores a refused block resize to its original geometry', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockChip()], count: 1 }) });

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];
    const block = document.querySelector('[data-mine-agenda-block][data-start="540"]') as HTMLElement;

    act(() => handlers?.onBlockResizing?.(77, { start: 480, minutes: 120 }));
    expect(block.getAttribute('data-start')).toBe('480');
    expect(block.getAttribute('data-minutes')).toBe('120');

    act(() => handlers?.onBlockResizeRefused?.(77, { start: 540, minutes: 60 }, 'refused'));
    expect(block.getAttribute('data-start')).toBe('540');
    expect(block.getAttribute('data-minutes')).toBe('60');
  });

  it('restores a refused chip schedule to its original day and clock time', () => {
    renderHost({ agenda: dayAgenda({ timed: [
      { ...chip({ id: 501, title: 'Write the brief', due: '2026-09-10' }), time: '09:00', startMinutes: 540, endMinutes: 600, lane: 0, lanes: 1 },
    ], count: 1 }) });

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];
    act(() => handlers?.onChipMoving?.(501, { taskId: 501, due: '2026-09-10', time: 720 }));
    expect(document.querySelector('[data-mine-cal-chip][data-task-id="501"]')?.closest('[data-mine-agenda-block]')?.getAttribute('data-start')).toBe('720');

    act(() => handlers?.onChipScheduleRefused?.(501, { taskId: 501, due: '2026-09-10', time: 540 }, 'refused'));
    expect(document.querySelector('[data-mine-cal-chip][data-task-id="501"]')?.closest('[data-mine-agenda-block]')?.getAttribute('data-start')).toBe('540');
  });

  it('restores a refused chip resize to its original time and duration', () => {
    renderHost({ agenda: dayAgenda({ timed: [
      { ...chip({ id: 501, title: 'Write the brief', due: '2026-09-10' }), time: '09:00', startMinutes: 540, endMinutes: 600, lane: 0, lanes: 1 },
    ], count: 1 }) });

    const handlers = armMineAgendaDragSpy.mock.calls[0]?.[1];
    const task = document.querySelector('[data-mine-cal-chip][data-task-id="501"]') as HTMLElement;
    const block = task.closest('[data-mine-agenda-block]') as HTMLElement;

    act(() => handlers?.onChipResizing?.(501, { start: 480, minutes: 120 }));
    expect(block.getAttribute('data-start')).toBe('480');
    expect(block.getAttribute('data-minutes')).toBe('120');

    act(() => handlers?.onChipResizeRefused?.(501, { start: 540, minutes: 60 }, 'refused'));
    expect(block.getAttribute('data-start')).toBe('540');
    expect(block.getAttribute('data-minutes')).toBe('60');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// §6 "Plan time…" — register with `web/planFor.ts`, and declare `plan` only
// once that has happened.
//
// ⚠️ WHAT THESE TESTS USED TO ASK, AND WHY THE QUESTION CHANGED. Until
// `resources/js/app/agenda.js` was deleted the host awaited `loadDrawer()` and
// then installed `planFor` onto `window.TasksAgenda` — but only if that object
// already existed, which it did solely because that script assigned it. So the
// old cases were "the loader resolves late", "the loader had already resolved"
// and "the global never appears at all": three orderings of a race. There is no
// race now, because the registry is linked by the bundler. What replaces them
// is the pair that still matters — the function really is registered, and
// really is withdrawn — plus the `timeBlocks` gate, which was a product rule
// rather than a symptom of the loader.
// ─────────────────────────────────────────────────────────────────────────

describe('"Plan time…" — data-menu-offers gains plan only once this host has registered', () => {
  /**
   * ⚠️ THE ONE ORDERING THIS GATE EXISTS TO FORBID, READ AT THE ONLY MOMENT
   * IT IS VISIBLE. `web/menu/row.ts` reads the registry at PRESS time, so the
   * failure to guard against is `data-menu-offers` carrying `plan` while
   * nothing can answer it — the exact arrangement that told `/plan`'s readers
   * their block crossed midnight at ten in the morning. `planForReady` and the
   * registration are set by the SAME passive effect, so the token can only
   * follow the function, never lead it.
   *
   * ⚠️ AND A `useLayoutEffect` PROBE IS WHAT SEES IT, because every other
   * assertion in this file is made after `act()` has flushed the passive
   * effects — by which time both facts are in place and dropping `planForReady`
   * from `menuOffers` changes nothing any of them can reach. Layout effects run
   * at COMMIT, after the DOM is written and before any passive effect, so the
   * probe below reads the painted attribute in the frame where the registry is
   * still empty. Rendered as a SIBLING after the host so its own layout effect
   * runs last on that commit.
   */
  it('never paints the plan token in a frame where nothing is registered', () => {
    const frames: Array<{ offers: string | null; answering: boolean }> = [];

    function Probe(): null {
      React.useLayoutEffect(() => {
        frames.push({
          offers: document.querySelector('[data-mine-agenda-scope]')?.getAttribute('data-menu-offers') ?? null,
          answering: readAgendaPlanFor() !== null,
        });
      });

      return null;
    }

    render(
      <>
        <AgendaHost page={basePage()} icon={icon} />
        <Probe />
      </>
    );

    expect(frames.length, 'the probe never ran — this test is reading nothing').toBeGreaterThan(0);
    expect(frames[0].offers, 'the scope root did not render, or drew no offers at all').not.toBeNull();

    for (const frame of frames) {
      expect(
        frame.offers?.includes('plan') === true ? frame.answering : true,
        `a frame painted ${JSON.stringify(frame.offers)} with nothing registered to answer it`
      ).toBe(true);
    }

    // And once the effects have settled, the token really is there — so the
    // loop above is not passing by the token never appearing at all.
    expect(document.querySelector('[data-mine-agenda-scope]')?.getAttribute('data-menu-offers')).toBe('dates ranks plan');
    expect(typeof readAgendaPlanFor()).toBe('function');
  });

  it('registers on mount and joins the token, with the drawer loader left unresolved for ever', async () => {
    // ⚠️ `loadDrawerSpy` IS A PROMISE THAT NEVER SETTLES, and that is the
    // assertion: §6 used to be gated on it, and the token below appears anyway.
    loadDrawerSpy.mockReturnValue(new Promise(() => undefined));

    await act(async () => {
      renderHost();
      await Promise.resolve();
    });

    expect(document.querySelector('[data-mine-agenda-scope]')?.getAttribute('data-menu-offers')).toBe('dates ranks plan');
    expect(typeof readAgendaPlanFor()).toBe('function');
    expect(loadDrawerSpy).not.toHaveBeenCalled();
  });

  it('withdraws its registration when the screen unmounts', async () => {
    // ⚠️ A HOST THAT REGISTERS AND NEVER UNREGISTERS LEAVES A FUNCTION READING
    // A DOM THAT IS GONE. `mineAgendaPlanFor` queries the document for
    // `[data-mine-agenda-canvas]` at press time, so a stale registration on a
    // screen with no clock left would answer for a row that has nothing to do
    // with an agenda instead of the menu standing the row down.
    let unmountHost: () => void = () => undefined;

    await act(async () => {
      const { unmount } = render(<AgendaHost page={basePage()} icon={icon} />);

      unmountHost = unmount;
      await Promise.resolve();
    });

    expect(typeof readAgendaPlanFor()).toBe('function');

    act(() => unmountHost());

    expect(readAgendaPlanFor()).toBeNull();
  });

  // ⚠️ THE SPACE CALENDAR'S HALF, and the one this file was blind to until
  // 2026-09-15: every case above holds `timeBlocks` at the fixture's `true`,
  // so the token tracked the registration alone and nothing noticed that
  // `SpaceController.php:1154` sends `false` into this same host. The press
  // it left offered there SUCCEEDED server-side (`POST /tasks/blocks` carries
  // no `,edit`, and a board's task is `Task::visibleTo()`), writing a block
  // the reloaded board then drew nowhere.
  it('never carries plan when the screen draws no blocks, however registered it is — a space’s own calendar', async () => {
    await act(async () => {
      renderHost({ timeBlocks: false });
      await Promise.resolve();
    });

    // Both halves stated: the host really did register — so this is the gate
    // refusing the token, not the §6 precondition simply never having been met.
    expect(typeof readAgendaPlanFor()).toBe('function');
    expect(document.querySelector('[data-mine-agenda-scope]')?.getAttribute('data-menu-offers')).toBe('dates ranks');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The composer and the ghost — batch C's hook, rendered for the first time.
// ─────────────────────────────────────────────────────────────────────────

describe('the minute composer', () => {
  it('opens on a bare-grid click, at the pressed minute, in the pressed column', () => {
    // Both folds open — `windowStart` is 0, so the canvas's own top really is
    // midnight and `clientY` converts to minutes with no offset to account
    // for (a closed early fold would start the canvas's own pixel 0 at
    // `earlyMinutes`, not midnight).
    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }) });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });

    fireEvent.click(canvas, { clientY: 96 * 9 }); // 9 hours down from midnight, at the natural 96px/hour step → 09:00

    expect(screen.getByTestId('mine-agenda-compose')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-compose-clock').textContent).toContain('09:00 – 10:00');
  });

  /**
   * ⚠️ RE-HOMED FROM THE DELETED `tests/js/tasks-agenda.test.mjs` ("block mode
   * is offered only where the canvas says so"), AND MADE BEHAVIOURAL. Half of
   * that test read `agenda.js`'s own `composesBlocks()` gate —
   * `canvas.hasAttribute('data-agenda-blocks')` — and died with the file. The
   * other half was a SOURCE GREP for `showModeToggle={page.timeBlocks}` here
   * and `{props.showModeToggle && (` in `MineAgendaComposer.tsx`: a live
   * question about live files, with nothing else asking it. The component's own
   * half is covered behaviourally by `MineAgendaComposer.test.tsx`; THIS half
   * — that the host carries the wire's `timeBlocks` into that prop — was
   * covered by the grep alone, so it is asked properly here instead.
   *
   * ⚠️ AND IT IS THE SAME FACT `data-menu-offers` READS, which is why it
   * matters: `SpaceController.php:1154` sends `timeBlocks: false` for a space's
   * own day calendar, where a block created here would be drawn nowhere. The
   * composer's block mode and the menu's "Plan time…" are the two controls
   * that CREATE one, and both must stand down together.
   */
  it('offers the composer\u2019s block mode only where the wire says blocks are drawn', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }), timeBlocks: true });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 * 9 });

    expect(screen.getByTestId('mine-agenda-compose-modes')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-compose-mode-block')).toBeTruthy();
  });

  it('draws no block mode at all when the wire says this screen shows no blocks — a space\u2019s own calendar', () => {
    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }), timeBlocks: false });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 * 9 });

    // The composer still opens — a task can always be made here.
    expect(screen.getByTestId('mine-agenda-compose')).toBeTruthy();
    expect(screen.queryByTestId('mine-agenda-compose-modes')).toBeNull();
  });

  it('POSTs the agenda task day, clock and chosen duration before redrawing', async () => {
    const fetching = answering(200, { success: true, task_id: 9001 });
    renderHost({ newTaskMinutes: 45 });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });

    // The early fold is closed, so pixel 0 is 08:00 — 96px down is 09:00.
    fireEvent.click(canvas, { clientY: 96 });

    const field = screen.getByTestId('mine-agenda-compose-field');

    fireEvent.change(field, { target: { value: 'Write the brief' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // The popover also reads quick add's board list when it opens; the create is the other call.
    const posts = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards');

    expect(posts).toHaveLength(1);
    expect(posts[0]?.[0]).toBe('/spaces/4/items');
    expect(posts[0]?.[1]).toMatchObject({
      method: 'POST',
      headers: expect.objectContaining({
        'Content-Type': 'application/json',
        'X-Offline-Queue': '1',
      }),
    });
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({
      title: 'Write the brief',
      due_date: '2026-09-10',
      due_time: '09:00',
      duration_minutes: 45,
      client_token: expect.any(String),
    });
    expect(routerVisitSpy).toHaveBeenCalled();
  });

  it.each([
    ['below the visible window', 96 * 8, true],
    ['already in view', 96, false],
  ])('a create that walks on scrolls only when the next slot is %s', async (_where, clientY, scrolls) => {
    answering(200, { success: true, task_id: 9002 });
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    renderHost({ newTaskMinutes: 60 });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY });

    const field = screen.getByTestId('mine-agenda-compose-field');

    fireEvent.change(field, { target: { value: 'Chained' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(scrollBy).toHaveBeenCalledTimes(scrolls ? 1 : 0);
  });

  it('the popover keeps the dashed ghost as the slot marker, and its button POSTs the description and the chosen length', async () => {
    const fetching = answering(200, { success: true, task_id: 9002 });
    renderHost({ newTaskMinutes: null });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 });

    expect(canvas.querySelector('[data-mine-agenda-ghost]')).not.toBeNull();

    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Write the brief' } });
    fireEvent.change(screen.getByTestId('mine-agenda-compose-description'), { target: { value: 'Outline first' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-duration'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-duration-90'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const posts = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards');

    expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({
      title: 'Write the brief',
      description: 'Outline first',
      due_date: '2026-09-10',
      due_time: '09:00',
      duration_minutes: 90,
      client_token: expect.any(String),
    });
  });

  it('a space page fixes the space: no chip, no board list read, the priority chip stays', async () => {
    const fetching = answering(200, { success: true });
    renderHost({ url: '/spaces/4-marketing' });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 });

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.queryByTestId('mine-agenda-compose-space')).toBeNull();
    expect(screen.queryByTestId('mine-agenda-compose-priority')).not.toBeNull();
    expect(fetching.mock.calls.filter((call) => call[0] === '/quick-add/boards')).toHaveLength(0);
  });

  it('an untouched chip files where it says — its first row, even where the page\'s own space is another', async () => {
    const fetching = vi.fn(async (url: string) =>
      url === '/quick-add/boards'
        ? new Response(JSON.stringify({ success: true, personal: { id: 7, name: 'My tasks' }, boards: [] }), { status: 200 })
        : new Response(JSON.stringify({ success: true, task_id: 9003 }), { status: 200 })
    );

    vi.stubGlobal('fetch', fetching);
    renderHost();

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 });
    expect((await screen.findByTestId('mine-agenda-compose-space')).textContent).toContain('My tasks');
    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards')[0]?.[0]).toBe('/spaces/7/items');
  });

  it('the space chip lists quick add\'s boards on /mine, and a picked space and priority land in the POST', async () => {
    const fetching = vi.fn(async (url: string) =>
      url === '/quick-add/boards'
        ? new Response(JSON.stringify({ success: true, personal: { id: 4, name: 'My tasks' }, boards: [{ id: 9, name: 'Marketing', workspace: null, tenant_id: 2 }] }), { status: 200 })
        : new Response(JSON.stringify({ success: true, task_id: 9003 }), { status: 200 })
    );

    vi.stubGlobal('fetch', fetching);
    renderHost({ newTaskMinutes: 45 });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 });

    const chip = await screen.findByTestId('mine-agenda-compose-space');

    expect(chip.textContent).toContain('My tasks');

    fireEvent.click(chip);
    fireEvent.click(screen.getByTestId('mine-agenda-compose-space-9'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-priority'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-priority-high'));
    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const posts = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards');

    expect(posts[0]?.[0]).toBe('/spaces/9/items');
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toMatchObject({ title: 'Brief', priority: 'high' });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// FIX ROUND, stage 4b. Each block below names the review finding it closes.
// ─────────────────────────────────────────────────────────────────────────

/** quick add's `GET /{space}/quick-add`, and the create's own answer for every other call. */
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

/** The create POSTs — not the boards or vocabulary reads, not an upload. */
function createPosts(fetching: ReturnType<typeof answeringWithVocabulary>): [string, RequestInit][] {
  return (fetching.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url.endsWith('/items') || url === '/blocks');
}

describe("the quick-create popover's `+` menu", () => {
  const press = (canvas: HTMLElement): void => {
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 });
  };

  it('section, labels, assignee, repeat and priority reach the timed create as the modal sends them', async () => {
    const fetching = answeringWithVocabulary({ success: true, task_id: 9100 });

    renderHost({ newTaskMinutes: 45 });
    press(document.querySelector('[data-mine-agenda-canvas]') as HTMLElement);

    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-section'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-section-panel-row-3'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-label'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-label-panel-row-5'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-assignee'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-people-panel-row-8'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-repeat'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-repeat-weekdays'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-priority'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-priority-high'));
    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const posts = createPosts(fetching);

    expect(fetching.mock.calls.map((call) => call[0])).toContain('/4/quick-add');
    expect(posts[0][0]).toBe('/spaces/4/items');
    expect(JSON.parse(String(posts[0][1].body))).toMatchObject({
      title: 'Brief',
      due_time: '09:00',
      priority: 'high',
      section_id: 3,
      label_ids: [5],
      assigned_to: 8,
      repeat: { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' },
    });
  });

  /** Two spaces with their own people: 4 has Ada and Bob, 9 has Ada and Cy. */
  async function assigneeAcrossSpaces(person: number): Promise<{ posts: [string, RequestInit][]; rows: () => (string | null)[] }> {
    const people: Record<string, { id: number; name: string }[]> = { '/4/quick-add': [{ id: 8, name: 'Ada' }, { id: 6, name: 'Bob' }], '/9/quick-add': [{ id: 8, name: 'Ada' }, { id: 7, name: 'Cy' }] };
    const fetching = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url === '/quick-add/boards'
        ? { success: true, personal: { id: 4, name: 'My tasks' }, boards: [{ id: 9, name: 'Marketing', workspace: null, tenant_id: 2 }] }
        : url.endsWith('/quick-add') ? { ...VOCABULARY, users: people[url] } : { success: true, task_id: 9200 }), { status: 200 })
    );

    vi.stubGlobal('fetch', fetching);
    renderHost({ newTaskMinutes: 45 });
    press(document.querySelector('[data-mine-agenda-canvas]') as HTMLElement);
    await screen.findByTestId('mine-agenda-compose-space');
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more-assignee'));
    fireEvent.click(await screen.findByTestId(`mine-agenda-compose-people-panel-row-${person}`));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-space'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-space-9'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more-assignee'));
    // Only the new space's people, never the list of the space before.
    await waitFor(() => expect(screen.queryByTestId('mine-agenda-compose-people-panel-row-7')).not.toBeNull());
    const rows = (): (string | null)[] => Array.from(document.querySelectorAll('[data-testid^="mine-agenda-compose-people-panel-row-"]')).map((one) => one.getAttribute('data-testid'));
    const listed = rows();
    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    return { posts: createPosts(fetching), rows: () => listed };
  }

  it('a new space keeps an assignee who is one of its people', async () => {
    const { posts, rows } = await assigneeAcrossSpaces(8);

    expect(rows().sort()).toEqual(['mine-agenda-compose-people-panel-row-7', 'mine-agenda-compose-people-panel-row-8']);
    expect(posts[0][0]).toBe('/spaces/9/items');
    expect(JSON.parse(String(posts[0][1].body)).assigned_to).toBe(8);
  });

  it('a new space clears an assignee who is not one of its people', async () => {
    const { posts, rows } = await assigneeAcrossSpaces(6);

    expect(rows()).not.toContain('mine-agenda-compose-people-panel-row-6');
    expect(posts[0][0]).toBe('/spaces/9/items');
    expect(JSON.parse(String(posts[0][1].body))).not.toHaveProperty('assigned_to');
  });

  it('a held file uploads to the new task after the create, and the card empties', async () => {
    const fetching = answeringWithVocabulary({ success: true, task_id: 9101 });

    renderHost({ newTaskMinutes: 45 });
    press(document.querySelector('[data-mine-agenda-canvas]') as HTMLElement);

    const file = new File(['x'], 'brief.pdf', { type: 'application/pdf' });

    fireEvent.change(screen.getByTestId('quick-create-file'), { target: { files: [file] } });
    expect(screen.getByTestId('mine-agenda-compose').textContent).toContain('brief.pdf');

    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Brief' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await waitFor(() => expect(fetching.mock.calls.map((call) => call[0])).toContain('/items/9101/attachments'));

    const upload = (fetching.mock.calls as unknown as [string, RequestInit][]).find(([url]) => url === '/items/9101/attachments') as [string, RequestInit];

    expect((upload[1].body as FormData).get('file')).toBeInstanceOf(File);
    expect(screen.queryByText('brief.pdf')).toBeNull();
  });

  it('block mode disables the menu and sends none of it', async () => {
    const fetching = answeringWithVocabulary({ success: true, block: { id: 7 } });

    renderHost({ agenda: dayAgenda({ earlyOpen: true, lateOpen: true }), timeBlocks: true });

    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 2304, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientY: 96 * 9 });

    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-repeat'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-repeat-daily'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-mode-block'));

    expect((screen.getByTestId('mine-agenda-compose-more') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Focus' } });
    fireEvent.click(screen.getByTestId('mine-agenda-compose-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const posts = createPosts(fetching);

    expect(posts[0][0]).toBe('/blocks');
    expect(JSON.parse(String(posts[0][1].body))).not.toHaveProperty('repeat');
  });

  it('the all-day band\'s popover has the same menu and files a dated task with it', async () => {
    const fetching = answeringWithVocabulary({ success: true, task_id: 9102 });

    renderHost();
    fireEvent.click(screen.getByTestId('mine-agenda-band-add-2026-09-10'));
    fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-more-label'));
    fireEvent.click(await screen.findByTestId('mine-agenda-band-composer-field-label-panel-row-5'));
    fireEvent.change(screen.getByTestId('mine-agenda-band-composer-field-field'), { target: { value: 'Ring the vet' } });
    fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-submit'));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(JSON.parse(String(createPosts(fetching)[0][1].body))).toMatchObject({ title: 'Ring the vet', due_date: '2026-09-10', label_ids: [5] });
  });
});

describe('seams #2 — "Plan my day" is a real document load, never an Inertia visit', () => {
  it('assigns window.location for /plan, and never calls router.visit', () => {
    const assign = vi.fn();
    const original = window.location;

    Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });

    try {
      renderHost({ calendarChrome: { ...CHROME, plan: { ...CHROME.plan, href: '/plan?day=2026-09-10' } } });

      fireEvent.click(screen.getByTestId('mine-agenda-plan'));

      // `/plan` is still Blade (contract §7) and Inertia does NOT fall back to
      // a full visit on a plain HTML 200 — it opens its error dialog.
      expect(assign).toHaveBeenCalledWith('/plan?day=2026-09-10');
      expect(routerVisitSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
    }
  });

  it('leaves the five calendar-window links as ordinary Inertia visits', () => {
    const assign = vi.fn();
    const original = window.location;

    Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });

    try {
      renderHost();

      fireEvent.click(screen.getByTestId('mine-agenda-nav-next'));

      expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=day&day=2026-09-11', { preserveState: true });
      expect(assign).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
    }
  });
});

describe('pinch between modes — calendar-scroll plan, decision G, step 9', () => {
  const days = { mode: 'days' as const, anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:00:00+00:00', firstDay: 1 };

  async function pinchIn(target: Element): Promise<void> {
    // The pointer is over the clock first — the zoom holds its wheel listener only then.
    fireEvent.pointerOver(target);
    fireEvent.wheel(target, { deltaY: -120, ctrlKey: true });

    await act(async () => {
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    // Only the clock: a step locks the next 700ms, and each test here steps.
    vi.useFakeTimers({ toFake: ['Date'] });
    window.localStorage.setItem('app.agenda.zoom', '4');
    answering(200);
  });

  afterEach(() => {
    document.dispatchEvent(new Event('inertia:finish'));
    vi.setSystemTime(Date.now() + 1000);
    window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }));
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('at the last hour rung a ctrl-wheel over a days column steps to that day — wiring through onPastEnd', async () => {
    renderHost({ calendar: days, agenda: null, daysAgenda: daysAgenda() });

    await pinchIn(document.querySelector('[data-mine-agenda-canvas="2026-09-11"]') as Element);

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=day&day=2026-09-11', { preserveState: true });
  });

  it('anywhere over a column of the day head — not only its link — it steps to that column', async () => {
    renderHost({ calendar: days, agenda: null, daysAgenda: daysAgenda() });

    await pinchIn(screen.getByTestId('mine-agenda-day-head-2026-09-12').parentElement as Element);

    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=day&day=2026-09-12', { preserveState: true });
  });

  it('over no date it steps to the strip\'s leftmost visible column, not the page\'s first day', async () => {
    renderHost({ calendar: days, agenda: null, daysAgenda: daysAgenda() });

    const left: Record<string, number> = { '2026-09-10': -500, '2026-09-11': 500, '2026-09-12': 900 };

    for (const canvas of document.querySelectorAll<HTMLElement>('[data-mine-cal-strip] [data-mine-agenda-canvas]')) {
      canvas.getBoundingClientRect = () => ({ left: left[canvas.dataset.mineAgendaCanvas ?? ''] ?? 0 }) as DOMRect;
    }

    await pinchIn(screen.getByTestId('mine-agenda-day-head-gutter'));

    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=day&day=2026-09-11', { preserveState: true });
  });
});

/**
 * The calendar's own keyboard shortcuts — calendar-scroll plan, decision F,
 * step 2, the SIBLING host's twin of `CalendarHost.test.tsx`'s identical
 * block. `useMineCalendarKeys.test.ts` owns the guard exhaustiveness; this
 * proves `AgendaHost` actually calls the hook and that `m`/`t`/`j`/`k` do
 * exactly what their own link/pill does.
 *
 * ⚠️ WIRING TEST — removing `useMineCalendarKeys(…)` from `AgendaHost` fails
 * every test in this block.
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
    expect(JSON.parse(String(init.body))).toEqual({ mode: 'month', span: 3 });
    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=month&month=2026-09', { preserveState: true });
  });

  it('t visits nav.today.href, same as the Today pill, when today is not mounted in the strip', () => {
    renderHost({ calendar: { mode: 'day' as const, anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-20T10:00:00+00:00' } });

    fireEvent.keyDown(document, { key: 't' });

    expect(routerVisitSpy).toHaveBeenCalledWith(CHROME.nav.today.href, { preserveState: true });
  });

  it('t scrolls the strip to today\'s column when it is mounted (step 8), instead of visiting', () => {
    renderHost();

    fireEvent.keyDown(document, { key: 't' });

    expect(Element.prototype.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('t does nothing when the reader is already on this window (here)', () => {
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

    const input = document.createElement('input');

    document.body.appendChild(input);

    fireEvent.keyDown(input, { key: 'm' });

    expect(routerVisitSpy).not.toHaveBeenCalled();

    document.body.removeChild(input);
  });

  it('does nothing under body.tasks-dragging', () => {
    renderHost();
    document.body.classList.add('tasks-dragging');

    fireEvent.keyDown(document, { key: 't' });

    document.body.classList.remove('tasks-dragging');

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('does nothing with a [data-task-panel] overlay open', () => {
    renderHost();

    const panel = document.createElement('div');

    panel.setAttribute('data-task-panel', 'side');
    document.body.appendChild(panel);

    fireEvent.keyDown(document, { key: 'j' });

    document.body.removeChild(panel);

    expect(routerVisitSpy).not.toHaveBeenCalled();
  });
});

/**
 * `PlannerPageTest::test_my_tasks_calendar_offers_the_way_in_and_a_space_calendar_does_not()`'s
 * client half, for the OTHER host — the twin of the block of the same name in
 * `CalendarHost.test.tsx`. A shared board's calendar carries no `plan` key at
 * all now (`MineScreen::calendarChrome()` omits it off `$space !== null`), and
 * `Mine.tsx` dispatches `day`/`days` to THIS host for `/mine` and a board
 * alike — so a board's agenda reads `chrome.plan` as `undefined`. Before this
 * fix `AgendaHost.tsx` read `chrome.plan.href` unconditionally inside the
 * toolbar portal and would have thrown a `TypeError` the moment a board's day
 * or multi-day calendar rendered.
 */
describe('the plan link is gated on the wire — the shared-board regression fix', () => {
  it('renders without throwing and draws no plan link when calendarChrome carries no `plan`', () => {
    const chromeWithoutPlan: MineCalendarChrome = { ...CHROME };

    delete chromeWithoutPlan.plan;

    expect(() => renderHost({ calendarChrome: chromeWithoutPlan })).not.toThrow();

    expect(screen.queryByTestId('mine-agenda-plan')).toBeNull();
    // Only the plan item is gated — the rest of the toolbar portal still draws.
    expect(screen.getByTestId('mine-agenda-details-trigger')).not.toBeNull();
    expect(screen.getByTestId('mine-agenda-zoom-in')).not.toBeNull();
  });

  it('still draws "Plan my day" when calendarChrome carries a `plan` — `/mine`\'s own personal calendar', () => {
    renderHost();

    expect(screen.getByTestId('mine-agenda-plan')).not.toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────

/**
 * Mount the host and hand back the function it registered, which is exactly
 * what `web/menu/row.ts`'s `planTime()` reaches for at press time.
 *
 * ⚠️ READ OUT OF THE REGISTRY, NOT OFF THE WINDOW — and not out of the
 * module's own export either. `mineAgendaPlanFor` takes three arguments;
 * what the menu calls takes two, because the host binds its own
 * `page.newTaskMinutes` into the middle one. Calling the export directly here
 * would test the arithmetic while leaving the BINDING untested, which is the
 * half every case below is actually about.
 */
async function planForAfterMount(over: Parameters<typeof basePage>[0] = {}): Promise<(on: unknown, stated?: unknown) => unknown> {
  await act(async () => {
    renderHost(over);
    await Promise.resolve();
  });

  const installed = readAgendaPlanFor();

  expect(typeof installed).toBe('function');

  return installed as unknown as (on: unknown, stated?: unknown) => unknown;
}

describe('seams #3 — planFor starts at the wall clock ONLY on today', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 10:55 on 2026-09-10 — the review's own measured minute.
    vi.setSystemTime(new Date(2026, 8, 10, 10, 55, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("books from the drawn window's own start on a day that is not today — Blade 08:00, not 10:55", async () => {
    const planFor = await planForAfterMount({
      calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:55:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda(),
    });

    // A press inside the 2026-09-12 column — two days out, window opens 08:00.
    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-12"]') as HTMLElement;

    expect(canvas.getAttribute('data-window-start')).toBe('480');

    expect(planFor(canvas)).toEqual({ block_date: '2026-09-12', start_time: '08:00', duration_minutes: 60 });
  });

  it('still books from the wall clock on today', async () => {
    const planFor = await planForAfterMount({
      calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T10:55:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda(),
    });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-10"]') as HTMLElement;

    // `planSlot` ceils to the 5-minute grid, never `snap()` — 10:55 is already on it.
    expect(planFor(canvas)).toEqual({ block_date: '2026-09-10', start_time: '10:55', duration_minutes: 60 });
  });

  it('after 23:55 a FUTURE day still plans, instead of "a time block cannot cross midnight"', async () => {
    vi.setSystemTime(new Date(2026, 8, 10, 23, 58, 0));

    const planFor = await planForAfterMount({
      calendar: { mode: 'days', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: '2026-09-10T23:58:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda(),
    });

    const today = document.querySelector('[data-mine-agenda-canvas="2026-09-10"]') as HTMLElement;
    const future = document.querySelector('[data-mine-agenda-canvas="2026-09-12"]') as HTMLElement;

    // Today really has no room left — that refusal is correct and kept.
    expect(planFor(today)).toBe(false);
    // A day with all 24 hours free must not inherit it.
    expect(planFor(future)).toEqual({ block_date: '2026-09-12', start_time: '08:00', duration_minutes: 60 });
  });
});

describe("seams #4 — planFor reads the chip's own drawn length", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 10, 10, 55, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plans 120 minutes for a chip drawn inside a 120-minute block, not the composer default', async () => {
    const planFor = await planForAfterMount();

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-10"]') as HTMLElement;
    const block = document.createElement('div');

    block.setAttribute('data-mine-agenda-block', '');
    block.setAttribute('data-minutes', '120');

    const chip = document.createElement('span');

    block.appendChild(chip);
    canvas.appendChild(block);

    expect(planFor(chip)).toEqual({ block_date: '2026-09-10', start_time: '10:55', duration_minutes: 120 });
  });

  it('falls through to the composer length for a chip in no block at all', async () => {
    const planFor = await planForAfterMount({ newTaskMinutes: 45 });

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-10"]') as HTMLElement;

    expect(planFor(canvas)).toEqual({ block_date: '2026-09-10', start_time: '10:55', duration_minutes: 45 });
  });

  it('prefers a length the caller states over the block it is drawn in — agenda.js:2431', async () => {
    const planFor = await planForAfterMount();

    const canvas = document.querySelector('[data-mine-agenda-canvas="2026-09-10"]') as HTMLElement;
    const block = document.createElement('div');

    block.setAttribute('data-mine-agenda-block', '');
    block.setAttribute('data-minutes', '120');
    canvas.appendChild(block);

    expect(planFor(block, 30)).toEqual({ block_date: '2026-09-10', start_time: '10:55', duration_minutes: 30 });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Fix review R2 — the nine agenda words degrade PER KEY, not per object.
//
// ⚠️ THE SERVER SIDE IS PINNED HARD ALREADY (`MineScreenTest.php:1399-1490`:
// all nine by `assertSame`, non-empty per key, on day AND days, in en/es/it),
// so this is belt-and-braces. What it pins is that the CLIENT can tell
// "absent" from "malformed": `chrome.agenda ?? FALLBACK_AGENDA_WORDS` fired
// only when the whole key was missing, so a bundle of eight satisfied it and
// then handed `undefined` to a `title=` — which React drops entirely rather
// than rendering empty.
// ─────────────────────────────────────────────────────────────────────────

describe('fix review R2 — one missing agenda word degrades alone', () => {
  it('renders every word the server DID send, with the complete bundle', () => {
    renderHost();

    expect(screen.getByTestId('mine-agenda-zoom-in').getAttribute('title')).toBe('Taller hours');
    expect(screen.getByTestId('mine-agenda-zoom-out').getAttribute('title')).toBe('Shorter hours');
  });

  it('falls back for the ONE word a bundle of eight forgot, and keeps the other eight', () => {
    // Exactly the shape the review describes: `MineScreen.php` ships eight of
    // nine, one misspelled or newly added and not yet sent.
    const { agendaZoomIn: _dropped, ...eightOfNine } = CHROME.agenda;

    renderHost({ calendarChrome: { ...CHROME, agenda: eightOfNine as MineCalendarChrome['agenda'] } });

    // The attribute is PRESENT and empty — not absent, which is what
    // `title={undefined}` produces and what the whole-object `??` allowed.
    expect(screen.getByTestId('mine-agenda-zoom-in').getAttribute('title')).toBe('');
    // …and the eight that did arrive are untouched: the degrade is per key.
    expect(screen.getByTestId('mine-agenda-zoom-out').getAttribute('title')).toBe('Shorter hours');
  });

  it('treats a malformed value as absent too — null is not a word', () => {
    renderHost({
      calendarChrome: { ...CHROME, agenda: { ...CHROME.agenda, agendaZoomIn: null } as unknown as MineCalendarChrome['agenda'] },
    });

    expect(screen.getByTestId('mine-agenda-zoom-in').getAttribute('title')).toBe('');
    expect(screen.getByTestId('mine-agenda-zoom-out').getAttribute('title')).toBe('Shorter hours');
  });

  it('still answers every word for a response carrying no agenda bundle at all', () => {
    const { agenda: _absent, ...withoutAgenda } = CHROME;

    renderHost({ calendarChrome: withoutAgenda as MineCalendarChrome });

    expect(screen.getByTestId('mine-agenda-zoom-in').getAttribute('title')).toBe('');
    expect(screen.getByTestId('mine-agenda-zoom-out').getAttribute('title')).toBe('');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Fix review D1 — the one route seams #3 did not cover: a chip in NO column.
//
// ⚠️ THE PRESS THESE TESTS MAKE IS THE REAL ONE. The undated pile's chips are
// rendered with `offerRowMenu`, so `web/menu/row.ts` really does offer
// "Plan time…" on them (`data-menu-offers` measured `dates ranks plan`), and
// what it hands `planFor` is `state.on` — that chip element, which
// `closest()` matches neither a canvas nor a band for. Blade answers with the
// module-level `day` (`agenda.js:900-901`), the day being looked at; React
// used to answer with the WALL CLOCK's date, which is a different day
// entirely the moment the reader navigates off today.
// ─────────────────────────────────────────────────────────────────────────

describe('fix review D1 — planFor answers for a chip in NO column with the day on screen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The review's own measured wall clock: 15:00 on 2026-09-11, while the
    // page is showing 2026-09-20.
    vi.setSystemTime(new Date(2026, 8, 11, 15, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("plans the DAY ON SCREEN for an undated-pile chip, not the wall clock's date", async () => {
    const planFor = await planForAfterMount({
      url: '/mine?view=calendar&cal=day&day=2026-09-20',
      calendar: { mode: 'day', anchor: '2026-09-20T00:00:00+00:00', gridStart: '2026-09-20', gridEnd: '2026-09-20', span: 3, now: '2026-09-20T15:00:00+00:00' },
      agenda: dayAgenda({ isToday: false }),
      undated: [{ id: 79, title: 'No date yet', due: null }],
    });

    const pile = screen.getByTestId('mine-arrange-panel-chip-0');

    // The premise, asserted rather than assumed: this chip is in no column
    // and in no band, which is exactly why the old fallback fired.
    expect(pile.closest('[data-mine-agenda-canvas]')).toBeNull();
    expect(pile.closest('[data-mine-agenda-band]')).toBeNull();

    // Blade, measured: `{block_date: "2026-09-20", start_time: "08:00",
    // duration_minutes: 60}`. React used to say `2026-09-11` at `15:00`.
    expect(planFor(pile)).toEqual({ block_date: '2026-09-20', start_time: '08:00', duration_minutes: 60 });
  });

  it('takes the FIRST column of a days window, even when none of them is today', async () => {
    const planFor = await planForAfterMount({
      url: '/mine?view=calendar&cal=days&day=2026-09-20&span=3',
      calendar: { mode: 'days', anchor: '2026-09-20T00:00:00+00:00', gridStart: '2026-09-20', gridEnd: '2026-09-22', span: 3, now: '2026-09-20T15:00:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda({
        days: [daysAgendaColumn('2026-09-20'), daysAgendaColumn('2026-09-21'), daysAgendaColumn('2026-09-22')],
      }),
      undated: [{ id: 79, title: 'No date yet', due: null }],
    });

    // Three columns, none of them today — `canvases[0]` is 2026-09-20.
    expect(document.querySelectorAll('[data-mine-agenda-canvas]').length).toBe(3);
    expect(document.querySelector('[data-mine-agenda-canvas]')?.getAttribute('data-mine-agenda-canvas')).toBe('2026-09-20');

    expect(planFor(screen.getByTestId('mine-arrange-panel-chip-0'))).toEqual({ block_date: '2026-09-20', start_time: '08:00', duration_minutes: 60 });
  });

  it('past 23:55 an undated chip still plans, instead of "a time block cannot cross midnight"', async () => {
    // 23:58 on 2026-09-11 — the wall-clock fallback left no room in the day
    // and `planSlot` refused outright, on a page whose every hour is free.
    vi.setSystemTime(new Date(2026, 8, 11, 23, 58, 0));

    const planFor = await planForAfterMount({
      url: '/mine?view=calendar&cal=day&day=2026-09-20',
      calendar: { mode: 'day', anchor: '2026-09-20T00:00:00+00:00', gridStart: '2026-09-20', gridEnd: '2026-09-20', span: 3, now: '2026-09-20T23:58:00+00:00' },
      agenda: dayAgenda({ isToday: false }),
      undated: [{ id: 79, title: 'No date yet', due: null }],
    });

    expect(planFor(screen.getByTestId('mine-arrange-panel-chip-0'))).toEqual({ block_date: '2026-09-20', start_time: '08:00', duration_minutes: 60 });
  });

  it('still answers today for a press on a page drawing no clock at all', async () => {
    const planFor = await planForAfterMount({
      calendar: { mode: 'day', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-10T10:00:00+00:00' },
      // No `agenda` at all — `columns` is empty, so the grid draws no canvas.
      agenda: null,
    });

    expect(document.querySelectorAll('[data-mine-agenda-canvas]').length).toBe(0);

    const loose = document.createElement('span');

    document.body.appendChild(loose);

    expect(planFor(loose)).toEqual({ block_date: '2026-09-11', start_time: '15:00', duration_minutes: 60 });
  });
});

// ─────────────────────────────────────────────────────────────────────────

/** `chrome.nav.span` as `MineScreen::calendarChrome()` sends it on `cal=days`. */
function spanWords(value: number, over: Partial<{ min: number; max: number }> = {}) {
  return { label: `${value} days`, more: 'One more day', fewer: 'One day fewer', value, min: 2, max: 14, ...over };
}

function daysPage(span: number, over: Parameters<typeof basePage>[0] = {}) {
  return {
    calendar: { mode: 'days' as const, anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-12', span, now: '2026-09-10T10:00:00+00:00' },
    agenda: null,
    daysAgenda: daysAgenda(),
    url: '/mine?view=calendar&cal=days&day=2026-09-10&span=3',
    calendarChrome: { ...CHROME, nav: { ...CHROME.nav, span: spanWords(span) } },
    ...over,
  };
}

describe('seams #10 — the `days` span ± stepper', () => {
  it('draws − value + from chrome.nav.span, with CalendarWindow::widened()\'s own query', () => {
    renderHost(daysPage(3));

    expect(screen.getByTestId('mine-agenda-nav-span-count').textContent).toBe('3');
    expect(screen.getByTestId('mine-agenda-nav-span-fewer').getAttribute('href')).toBe('/mine?view=calendar&cal=days&day=2026-09-10&span=2');
    expect(screen.getByTestId('mine-agenda-nav-span-more').getAttribute('href')).toBe('/mine?view=calendar&cal=days&day=2026-09-10&span=4');
    // The group names itself; the numeral alone says nothing to a screen reader.
    expect(screen.getByTestId('mine-agenda-nav-span').getAttribute('aria-label')).toBe('3 days');
    expect(screen.getByTestId('mine-agenda-nav-span-fewer').getAttribute('aria-label')).toBe('One day fewer');
    expect(screen.getByTestId('mine-agenda-nav-span-more').getAttribute('aria-label')).toBe('One more day');
  });

  it('is absent on every window that states no span', () => {
    renderHost();

    expect(screen.queryByTestId('mine-agenda-nav-span')).toBeNull();
  });

  it('draws an INERT end rather than a link that reloads the page it is on — MIN_SPAN', () => {
    renderHost(daysPage(2));

    expect(screen.queryByTestId('mine-agenda-nav-span-fewer')).toBeNull();
    expect(screen.getByTestId('mine-agenda-nav-span-fewer-spent')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-nav-span-more')).toBeTruthy();
  });

  it('draws an INERT end at MAX_SPAN too', () => {
    renderHost(daysPage(14));

    expect(screen.queryByTestId('mine-agenda-nav-span-more')).toBeNull();
    expect(screen.getByTestId('mine-agenda-nav-span-more-spent')).toBeTruthy();
    expect(screen.getByTestId('mine-agenda-nav-span-fewer')).toBeTruthy();
  });

  it("carries Blade's own two attributes on each step — data-calendar-mode and data-calendar-days", () => {
    renderHost(daysPage(3));

    const more = screen.getByTestId('mine-agenda-nav-span-more');
    const fewer = screen.getByTestId('mine-agenda-nav-span-fewer');

    expect(more.getAttribute('data-calendar-mode')).toBe('days');
    expect(more.getAttribute('data-calendar-days')).toBe('4');
    expect(fewer.getAttribute('data-calendar-days')).toBe('2');
  });

  /**
   * ⚠️ AND THE ORDER THE CLICK HANDLER ASKS ITS TWO QUESTIONS IN IS LOAD-
   * BEARING. Both steps carry `data-calendar-mode="days"` as well as their
   * own width, so a handler that asked about the MODE first would match them,
   * post `page.calendar.span`, and save the width the reader just pressed
   * AWAY from. The width is asked for first; the five pure mode links carry no
   * width at all and fall through to the mode branch, which is theirs.
   */
  it('saves the width the press is going TO, never the one on screen — calendar-view.js:170-180', async () => {
    const fetching = answering(200);

    renderHost(daysPage(3));

    fireEvent.click(screen.getByTestId('mine-agenda-nav-span-more'));

    await act(async () => {
      await Promise.resolve();
    });

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar');
    expect(JSON.parse(String(init.body))).toEqual({ mode: 'days', span: 4 });
    expect(routerVisitSpy).toHaveBeenCalledWith('/mine?view=calendar&cal=days&day=2026-09-10&span=4', { preserveState: true });
  });
});

// Calendar-scroll plan, decision D, step 1 — the same wiring `CalendarHost.
// test.tsx`'s own "the Apple nav row" describe checks for its host: `here`
// has to actually reach `MineCalendarNav` (`AgendaHost.tsx`'s
// `here={chrome.nav.here}`), not just exist on the wire. Delete that prop
// from the call and this test is the one that fails.
describe('the Apple nav row — calendar-scroll plan, decision D, step 1', () => {
  it('Today is inert on the current window — chrome.nav.here reaches MineCalendarNav', () => {
    renderHost({ calendarChrome: { ...CHROME, nav: { ...CHROME.nav, here: true } } });

    const today = screen.getByTestId('mine-agenda-nav-today');

    expect(today.tagName).not.toBe('A');
    expect(today.hasAttribute('href')).toBe(false);
  });

  it('Today is a real, clickable link when the window is not the current one', () => {
    renderHost({ calendarChrome: { ...CHROME, nav: { ...CHROME.nav, here: false } } });

    const today = screen.getByTestId('mine-agenda-nav-today');

    expect(today.tagName).toBe('A');
    expect(today.getAttribute('href')).toBe(CHROME.nav.today.href);
  });
});

describe('the shared vocabulary this batch owes the others', () => {
  it('marks the day-head row with data-mine-agenda-dayhead', () => {
    renderHost(daysPage(3));

    const head = screen.getByTestId('mine-agenda-day-head');

    expect(head.hasAttribute('data-mine-agenda-dayhead')).toBe(true);
    // And keeps the row marker it already had — the 900px min-width floor.
    expect(head.hasAttribute('data-mine-agenda-row')).toBe(true);
  });

  it('sizes the day head\'s own gutter from useMineAgendaZoom\'s gutterPx, never a hardcoded 62', () => {
    renderHost(daysPage(3));

    expect(screen.getByTestId('mine-agenda-day-head-gutter').style.flexBasis).toBe('62px');

    // A phone crossing 640px: `app.css:3096` re-declares `--agenda-gutter` as
    // 46px on this very scope. A hardcoded 62 cannot follow it (parity review
    // #10 measured the canvas starting at x=82 against Blade's x=67).
    const scope = document.querySelector('[data-mine-agenda-scope]') as HTMLElement;

    scope.style.setProperty('--agenda-gutter', '46px');

    // `useMineAgendaZoom`'s resize handler is rAF-gated (`agenda-zoom.js:
    // 303-316`'s own listener); jsdom's rAF is a real timer, so it is run
    // straight through here — `useMineAgendaZoom.test.ts`'s own stub.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
      cb(0);

      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);

    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(screen.getByTestId('mine-agenda-day-head-gutter').style.flexBasis).toBe('46px');
  });
});

// ─────────────────────────────────────────────────────────────────────────

describe('parity #12 — the band\'s + makes an ALL-DAY task, not a timed one', () => {
  it('opens the quick-create popover, date-only, from the band\'s own chip list — never the minute composer', () => {
    renderHost();

    fireEvent.click(screen.getByTestId('mine-agenda-band-add-2026-09-10'));

    // The card is hoisted to <body>; its anchor is what stays in the band.
    expect(screen.getByTestId('mine-agenda-band-composer-field')).toBeTruthy();
    expect(document.querySelector('[data-mine-agenda-band="2026-09-10"] div[style*="relative"]')).not.toBeNull();
    // Date only: no clock, no duration chip, no task/block switch.
    expect(screen.getByTestId('mine-agenda-band-composer-field-clock').textContent).not.toContain(':');
    expect(screen.queryByTestId('mine-agenda-band-composer-field-duration')).toBeNull();
    expect(screen.queryByTestId('mine-agenda-band-composer-field-modes')).toBeNull();
    // And the minute composer — the clock's own — is untouched.
    expect(screen.queryByTestId('mine-agenda-compose')).toBeNull();
  });

  it('posts a bare due_date with no clock on it at all', async () => {
    const fetching = answering(200, { success: true, task_id: 4242 });

    renderHost();

    fireEvent.click(screen.getByTestId('mine-agenda-band-add-2026-09-10'));

    const field = screen.getByTestId('mine-agenda-band-composer-field-field');

    fireEvent.change(field, { target: { value: 'Ring the vet' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const [url, init] = fetching.mock.calls.filter((call) => call[0] !== '/quick-add/boards')[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;

    expect(url).toBe('/spaces/4/items');
    expect(body.title).toBe('Ring the vet');
    expect(body.due_date).toBe('2026-09-10');
    // The whole of the defect: this press used to open the MINUTE composer
    // snapped near "now", so the task landed on the clock with a time.
    expect(body).not.toHaveProperty('due_time');
    expect(body).not.toHaveProperty('duration_minutes');
  });

  it('opens on the column that was pressed, in `days`', () => {
    renderHost(daysPage(3));

    fireEvent.click(screen.getByTestId('mine-agenda-band-add-2026-09-12'));

    expect(document.querySelector('[data-mine-agenda-band="2026-09-12"] div[style*="relative"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-agenda-band="2026-09-10"] div[style*="relative"]')).toBeNull();
    expect(screen.getByTestId('mine-agenda-band-composer-field')).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────

/** One time block on the clock, as `MineWire` slims it — a `MineAgendaTimedChip`, so `hasAgendaLayout()` admits it. */
function blockChip(over: Partial<MineAgendaTimedChip> = {}): MineAgendaTimedChip {
  return {
    id: null,
    title: 'Morning planning',
    due: '2026-09-10',
    time: '09:00',
    type: 'time_block',
    block_id: 77,
    startMinutes: 540,
    endMinutes: 600,
    lane: 0,
    lanes: 1,
    ...over,
  };
}

describe('parity #3/#8 — a time block\'s menu is reachable, and its series travels', () => {
  it('wears data-today-row, the third class-less spelling web/menu/row.ts\'s BLOCK_TARGETS already matches', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockChip()], count: 1 }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="77"]') as HTMLElement;

    expect(chip).not.toBeNull();
    // `.tasks-calendar-item[data-block-id], .tasks-today-row[data-block-id],
    // [data-today-row][data-block-id]` — a Tier A chip can wear no class at
    // all, so only the third arm can ever match it.
    expect(chip.matches('[data-today-row][data-block-id]')).toBe(true);
  });

  it('splits a repeating block\'s rule in two: the id, and the shape without it', () => {
    renderHost({
      agenda: dayAgenda({
        timed: [blockChip({ recurrence: { id: 9, frequency: 'daily', interval: 1, weekdays: null, ends_on: null } })],
        count: 1,
      }),
    });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="77"]') as HTMLElement;

    // `web/menu/row.ts` posts `block-recur-stop` to the RULE's id, read off
    // the first attribute — never the block's own.
    expect(chip.getAttribute('data-block-recurrence')).toBe('9');
    expect(JSON.parse(chip.getAttribute('data-block-repeat') ?? '{}')).toEqual({
      frequency: 'daily',
      interval: 1,
      weekdays: null,
      ends_on: null,
    });
    // `Arr::except($chip['recurrence'], 'id')` — the id is the OTHER attribute.
    expect(chip.getAttribute('data-block-repeat')).not.toContain('"id"');
  });

  it('carries NEITHER attribute for a block naming no rule this reader can read', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockChip({ recurrence: null })], count: 1 }) });

    const chip = document.querySelector('[data-mine-cal-chip][data-block-id="77"]') as HTMLElement;

    expect(chip.hasAttribute('data-block-recurrence')).toBe(false);
    expect(chip.hasAttribute('data-block-repeat')).toBe(false);
  });

  it('the block\'s own ⋯ raises a real contextmenu on the row, at the button\'s corner', () => {
    renderHost({ agenda: dayAgenda({ timed: [blockChip()], count: 1 }) });

    const button = document.querySelector('[data-row-menu-block="77"]') as HTMLElement;

    expect(button).not.toBeNull();

    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      left: 210,
      bottom: 96,
      top: 74,
      right: 232,
      width: 22,
      height: 22,
      x: 210,
      y: 74,
      toJSON: () => ({}),
    });

    // `web/menu/row.ts`'s own listener is what actually answers this on a
    // real document; here we prove the event is raised, on the element
    // BLOCK_TARGETS matches, at web/menu/row.ts's own two numbers.
    const seen: MouseEvent[] = [];
    const listen = (event: Event): void => {
      seen.push(event as MouseEvent);
    };

    document.addEventListener('contextmenu', listen);

    try {
      fireEvent.click(button);
    } finally {
      document.removeEventListener('contextmenu', listen);
    }

    expect(seen.length).toBe(1);
    expect((seen[0].target as HTMLElement).matches('[data-today-row][data-block-id="77"]')).toBe(true);
    expect(seen[0].clientX).toBe(210);
    expect(seen[0].clientY).toBe(100);
  });
});


describe('the assembled agenda timer controls', () => {
  const running = {
    task_id: 501, title: 'Morning planning', url: '/items/501',
    started_at: '2026-09-10T09:00:00Z', elapsed_seconds: 120,
    elapsed_minutes: 2, elapsed_said: '2m', can_stop: true,
    can_discard: true, unattended: false, proposed_minutes: 2,
    paused: false,
  };
  const planned = () => dayAgenda({ timed: [blockChip({ block_task: 501, block_task_time: true })], count: 1 });

  it('starts the block task and updates both the block controls and presence', async () => {
    const fetching = answering(200, { success: true, timer: running });
    renderHost({ agenda: planned() });
    fireEvent.click(document.querySelector('[data-run-start]')!);
    await vi.waitFor(() => expect(screen.getByTestId('mine-agenda-run-presence').getAttribute('aria-label')).toBe('Running timer'));
    expect(fetching.mock.calls[0][0]).toBe('/items/501/timer/start');
    expect(JSON.parse(fetching.mock.calls[0][1].body)).toEqual({});
    expect(document.querySelector('[data-mine-agenda-block] [data-run-stop]')).not.toBeNull();
  });

  it('stops from the block with its id and banks the running timer minutes', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-10T09:02:00Z'));
    const fetching = answering(200);
    renderHost({ agenda: planned(), openRun: running });
    fireEvent.click(document.querySelector('[data-mine-agenda-block] [data-run-stop]')!);
    await vi.waitFor(() => expect(screen.queryByTestId('mine-agenda-run-presence')).toBeNull());
    expect(fetching.mock.calls[0][0]).toBe('/timer/stop');
    expect(JSON.parse(fetching.mock.calls[0][1].body)).toEqual({ minutes: 2, entry_date: '2026-09-10', note: null, started_at: running.started_at, block_id: 77 });
    expect(document.querySelector('[data-run-start]')).not.toBeNull();
  });

  it('retains the running task after a refused discard, then clears both faces on success', async () => {
    const fetching = answering(403, { success: false, error: 'Cannot discard' });
    renderHost({ agenda: planned(), openRun: running });
    fireEvent.click(document.querySelector('[data-mine-agenda-block] [data-run-discard]')!);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByTestId('mine-agenda-run-presence')).not.toBeNull();
    fetching.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    fireEvent.click(document.querySelector('[data-mine-agenda-block] [data-run-discard]')!);
    await vi.waitFor(() => expect(screen.queryByTestId('mine-agenda-run-presence')).toBeNull());
    expect(fetching.mock.calls.map((call) => call[0])).toEqual(['/timer/discard', '/timer/discard']);
    expect(document.querySelector('[data-run-start]')).not.toBeNull();
  });
});

describe('zoom anchoring on the rendered agenda', () => {
  it('keeps the same minute at the pane centre after React resizes its hour rows', () => {
    const pane = document.createElement('div');
    pane.className = 'tasks-pane';
    document.body.appendChild(pane);
    render(<AgendaHost page={basePage()} icon={icon} />, { container: pane });
    const canvas = document.querySelector('[data-mine-agenda-canvas]') as HTMLElement;
    Object.defineProperty(pane, 'clientHeight', { value: 400, configurable: true });
    pane.scrollTop = 200;
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 400 } as DOMRect);
    // jsdom has no layout: model the canvas height from the real rendered
    // gridline heights. A CSS-variable write alone cannot resize these rows.
    vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => ({
      top: 100 - pane.scrollTop,
      height: [...canvas.querySelectorAll<HTMLElement>('[data-mine-agenda-hour]')].reduce((sum, row) => sum + parseFloat(row.style.height || '0'), 0),
    } as DOMRect));
    fireEvent.click(screen.getByTestId('mine-agenda-zoom-in'));
    // Natural hours are 96px; next rung is 130px. The held minute is 300px
    // into the clock. 300 * 130/96 + 100 fixed - 200 half-viewport = 306.
    expect(pane.scrollTop).toBe(306);
    localStorage.removeItem('app.agenda.zoom');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Event dialog — a Google chip press hands the meeting to the shared dialog.
// ─────────────────────────────────────────────────────────────────────────

function gcalTimedChip(over: Partial<MineAgendaTimedChip> = {}): MineAgendaTimedChip {
  return {
    id: null,
    type: 'gcal',
    title: 'Design review',
    due: '2026-09-10',
    start: '2026-09-10',
    time: '09:00',
    minutes: 30,
    startMinutes: 540,
    endMinutes: 570,
    lane: 0,
    lanes: 1,
    event_id: 'evt-9',
    ...over,
  };
}

describe('a press on a Google chip opens the shared meeting dialog', () => {
  afterEach(() => forgetEventDetail());

  it('opens the store on the chip\'s event id', () => {
    renderHost({ agenda: dayAgenda({ timed: [gcalTimedChip()], count: 1 }) });

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-event-id="evt-9"]') as HTMLElement);

    expect(readShowingEvent()).toBe('evt-9');
  });
});

// ── Step 1 of the toolbar-popovers plan (decision C/D) — `CalendarHost.test
// .tsx`'s own identical block, restated here since this host owns its own
// wiring around the same Tier A components. ──────────────────────────────────

describe('the details wrapper carries the anchor popovers step 2 keys off', () => {
  it('data-picker-anchor="tasks-calendar-details" on a `.tasks-picker` wrapper around the trigger and panel', () => {
    renderHost();

    const wrapper = document.querySelector('[data-picker-anchor="tasks-calendar-details"]');

    expect(wrapper).not.toBeNull();
    expect(wrapper?.className).toContain('tasks-picker');
    expect(wrapper?.querySelector('[data-picker-toggle="tasks-calendar-details"]')).not.toBeNull();
  });
});

describe('isOn — decision D, the mirror of the board\'s own rule but against the calendar\'s [] fallback', () => {
  it('is false when nothing offered is currently shown', () => {
    renderHost({ details: [] });

    expect(screen.getByTestId('mine-agenda-details-trigger').style.backgroundColor).toBe('');
  });

  it('is true the instant one offered detail is shown', () => {
    renderHost({ details: ['due'] });

    expect(screen.getByTestId('mine-agenda-details-trigger').style.backgroundColor).not.toBe('');
  });
});

describe('Save for everyone — the calendar\'s own gap, ported per decision C', () => {
  afterEach(() => {
    vi.mocked(askConfirm).mockReset();
  });

  it('draws nothing when calendarChrome.details.everyone is null — canSetDefault false, the /mine guarantee', () => {
    renderHost();

    expect(screen.queryByTestId('mine-agenda-details-everyone')).toBeNull();
  });

  it('with everyone set, the button asks through confirmThen and POSTs /preferences/calendar/default', async () => {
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
            names: { due: 'due date' },
            button: 'Save for everyone',
            spaceId: 7,
          },
        },
      },
    });

    fireEvent.click(screen.getByTestId('mine-agenda-details-trigger'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('mine-agenda-details-everyone-save'));
    });

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar/default');
    expect(JSON.parse(init.body as string)).toEqual({ mode: 'day', span: 3, details: ['due'], space_id: 7 });
  });
});

describe('wiring — the Arrange panel replaces the agenda\'s own inline pile (calendar-scroll plan, step 3)', () => {
  it('draws MineArrangePanel.tsx inside the SAME scope agendaDrag.ts is armed on, and it alone owns [data-mine-cal-undated] — removing <MineArrangePanel> from AgendaHost.tsx would fail this and drop-to-clear with it', () => {
    renderHost();

    const scope = document.getElementById('tasks-mine-agenda-scope');
    const panel = document.querySelector('[data-mine-arrange-panel]');

    expect(scope).not.toBeNull();
    expect(panel).not.toBeNull();
    expect(scope?.contains(panel as Node)).toBe(true);

    expect(document.querySelectorAll('[data-mine-cal-undated-block]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-mine-cal-undated]')).toHaveLength(1);
    expect((panel as Element).contains(document.querySelector('[data-mine-cal-undated]'))).toBe(true);
  });

  // review m1/m3, `CalendarHost.test.tsx`'s own twin — `renderMenu=
  // {hoistArrangeMenu}` was untested at either host.
  it('"All lists" draws through HoistedPanel, hoisted OUT of the panel\'s own scroller — removing renderMenu={hoistArrangeMenu} at this host would fail this', () => {
    renderHost({
      spaces: [
        { id: 4, name: 'My tasks', tenant_id: 1, personal: true as const },
        { id: 9, name: 'Marketing', tenant_id: 1 },
      ],
      undated: [
        { id: 701, title: 'Someday task', due: null, spaceId: 4 },
        { id: 702, title: 'Another list task', due: null, spaceId: 9 },
      ],
    });

    fireEvent.click(screen.getByTestId('mine-arrange-panel-space-control'));

    const hoisted = document.querySelector('[data-mine-floating]');
    const panel = document.querySelector('[data-mine-arrange-panel]');

    expect(hoisted).not.toBeNull();
    expect(panel?.contains(hoisted)).toBe(false);
  });
});

describe('the Arrange panel\'s own memory — calendar-scroll plan, step 4', () => {
  it('seeds the funnel/grouping from props.arrange, and a change POSTs the whole document to /preferences/calendar/arrange', () => {
    const fetching = answering(200);

    renderHost({ arrange: { open: true, due: ['none'], group: 'priority', space: null, hierarchy: false } });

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

  // ⚠️ REVIEW #6 — see `CalendarHost.test.tsx`'s identical twin: an overlay
  // toggle is never remembered, and a filter POST made while it happens to
  // be open still carries the STORED value.
  it('an overlay toggle is not persisted, and a filter POST made while it is open still carries the stored value', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.hasAttribute('data-mine-arrange-layout') ? 500 : 0 } as DOMRect;
    });
    const fetching = answering(200);

    renderHost({ arrange: { open: false, due: ['none'], group: 'list', space: null, hierarchy: true } });

    fireEvent.click(screen.getByTestId('mine-arrange-panel-toggle'));
    expect(screen.getByTestId('mine-arrange-panel').hasAttribute('data-open')).toBe(true);
    expect(fetching).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mine-arrange-panel-group-priority'));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;

    expect(body.open).toBe(false);

    rect.mockRestore();
  });

  it('ticking Overdue in the funnel triggers a redraw, so the (absent-until-now) overdue prop is re-read', async () => {
    answering(200);
    renderHost();

    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel'));
    fireEvent.click(screen.getByTestId('mine-arrange-panel-funnel-overdue'));

    await vi.waitFor(() => expect(routerVisitSpy).toHaveBeenCalledTimes(1));
    const [target, options] = routerVisitSpy.mock.calls[0] as [string, Record<string, unknown>];

    expect(target).toBe(window.location.href);
    expect('only' in options).toBe(true);
  });

  // ⚠️ REVIEW #2 — see `CalendarHost.test.tsx`'s identical twin: the redraw
  // must happen AFTER the arrange POST resolves, never alongside it.
  it('redraws only AFTER the arrange POST resolves, never before (review #2)', async () => {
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

  // ⚠️ WIRING TEST — see `CalendarHost.test.tsx`'s identical twin: removing
  // this host's `overdue` read (its `page.overdue` → `overdueChips` map)
  // fails this test rather than merely drawing an empty block.
  it('Overdue lists overdue tasks', () => {
    renderHost({
      arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
      overdue: [chip({ id: 801, title: 'Way overdue', due: '2026-09-01' })],
    });

    const overdueZone = document.querySelector('[data-mine-arrange-overdue]') as HTMLElement;

    expect(overdueZone).not.toBeNull();
    expect(overdueZone.querySelector('[data-mine-cal-chip][data-task-id="801"]')).not.toBeNull();
  });

  // ⚠️ REVIEW #1 — see `CalendarHost.test.tsx`'s identical twin: an overdue
  // chip's move was never read by `flatTaskChips`, so it neither appeared on
  // the day it was dropped on nor left the Overdue list.
  it('overdue → day drag: the chip is drawn on the dropped day AND leaves the Overdue list', () => {
    renderHost({
      arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
      overdue: [chip({ id: 801, title: 'Way overdue', due: '2026-08-01' })],
    });

    expect(document.querySelector('[data-mine-arrange-overdue] [data-task-id="801"]')).not.toBeNull();

    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)?.[1];
    act(() => handlers?.onChipMoving?.(801, { taskId: 801, due: '2026-09-10', time: null }));

    expect(screen.getByTestId('mine-agenda-band-zone-2026-09-10').querySelector('[data-task-id="801"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-arrange-overdue] [data-task-id="801"]')).toBeNull();
  });

  it('a mini-month pick visits this day/days window\'s own date param, three months ahead', () => {
    renderHost();

    const next = screen.getByTestId('mine-arrange-panel-month-cal-next');

    fireEvent.click(next);
    fireEvent.click(next);
    fireEvent.click(next);

    const decemberDay = document.querySelector('[data-testid^="mine-arrange-panel-month-cal-day-2026-12-"]') as HTMLElement;

    expect(decemberDay).not.toBeNull();
    fireEvent.click(decemberDay);

    expect(routerVisitSpy).toHaveBeenCalledTimes(1);
    const [href] = routerVisitSpy.mock.calls[0] as [string];

    expect(href).toContain('cal=day');
    expect(href).toContain('day=2026-12-');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ STEP 8 — day/days scroll sideways (calendar-scroll plan, C): the page
// store's strip, one pinned ruler, one fold, a mirrored header, snapping per
// column with the URL at page granularity. jsdom has no layout: panes sit
// side by side under the strip's own `scrollLeft`, 3 columns of 246px each,
// after a 62px ruler; `scroll-padding-left` comes from a real rule.
// ─────────────────────────────────────────────────────────────────────────

describe('the day/days strip — step 8', () => {
  const GUTTER = 62;
  const COL = 246;
  const PAGE = 3 * COL;
  const KEYS = ['calendar', 'daysAgenda', 'agenda', 'people', 'spaces', 'calendarChrome', 'truncatedNote'];
  const shift = (ymd: string, by: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
  const daysHref = (start: string): string => `/mine?view=calendar&cal=days&day=${start}&span=3`;
  const stripNode = (): HTMLElement => document.querySelector('[data-mine-cal-strip]') as HTMLElement;
  const headNode = (): HTMLElement => document.querySelector('[data-mine-agenda-head-strip]') as HTMLElement;
  const pageKeys = (): string[] => Array.from(document.querySelectorAll('[data-mine-cal-strip] > [data-mine-cal-page]'), (node) => node.getAttribute('data-mine-cal-page') ?? '');
  const settle = (ms = 400): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const turn = vi.fn();

  function daysProps(start: string, over: Partial<MineDaysAgenda> = {}) {
    return {
      calendar: { mode: 'days' as const, anchor: `${start}T00:00:00+00:00`, gridStart: start, gridEnd: shift(start, 2), span: 3, now: '2026-09-25T10:00:00+00:00' },
      agenda: null,
      daysAgenda: daysAgenda({ days: [0, 1, 2].map((at) => daysAgendaColumn(shift(start, at), { isToday: shift(start, at) === '2026-09-25' })), ...over }),
      people: [] as [],
      spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true as const }],
      truncatedNote: null,
      calendarChrome: {
        ...CHROME,
        nav: {
          ...CHROME.nav,
          label: `Days from ${start}`,
          previous: { href: daysHref(shift(start, -3)), label: 'Previous' },
          next: { href: daysHref(shift(start, 3)), label: 'Next' },
          today: { href: daysHref('2026-09-24'), label: 'Today' },
          here: start === '2026-09-24',
        },
      },
    };
  }

  function stripLayout(this: Element): DOMRect {
    const strip = document.querySelector('[data-mine-cal-strip]') as HTMLElement | null;
    const rect = (left: number, width: number): DOMRect => ({ top: 0, bottom: 600, left, right: left + width, width, height: 600, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;

    if (this === strip) return rect(0, 800);
    if (strip !== null && this.parentElement === strip && this.hasAttribute('data-mine-cal-page')) {
      return rect(GUTTER + (Array.from(strip.children).indexOf(this) - 1) * PAGE - strip.scrollLeft, PAGE);
    }

    const page = this.hasAttribute('data-mine-agenda-canvas') ? this.closest('[data-mine-cal-page]') : null;

    if (page !== null) {
      const at = Array.from(page.querySelectorAll('[data-mine-agenda-canvas]')).indexOf(this);

      return rect(page.getBoundingClientRect().left + at * COL, COL);
    }

    return rect(0, 0);
  }

  function serve(over: Record<string, Partial<MineDaysAgenda>> = {}, gate: Promise<void> = Promise.resolve()) {
    const fetching = vi.fn(async (url: string) => {
      const start = new URL(url, 'http://localhost').searchParams.get('day') ?? '';

      await gate;

      return new Response(JSON.stringify({ component: 'App/Mine', props: daysProps(start, over[start]) }), { headers: { 'X-Inertia': 'true', 'Content-Type': 'application/json' } });
    });

    vi.stubGlobal('fetch', fetching);

    return fetching;
  }

  /** Seeds 24 September; the store fills 18 … 30 September around it. */
  async function mountFive(): Promise<void> {
    renderHost({ ...daysProps('2026-09-24'), calendarPageOnly: KEYS, url: '/mine' });

    await vi.waitFor(() => expect(pageKeys()).toEqual(['days:2026-09-18+3', 'days:2026-09-21+3', 'days:2026-09-24+3', 'days:2026-09-27+3', 'days:2026-09-30+3']), { timeout: 4000 });
  }

  let rule: HTMLStyleElement;

  beforeEach(() => {
    rule = document.createElement('style');
    rule.textContent = '[data-mine-agenda-strips] [data-mine-cal-strip] { scroll-padding-left: 62px; }';
    document.head.appendChild(rule);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(stripLayout);
    Element.prototype.scrollTo = turn;
    turn.mockReset();
  });

  afterEach(() => {
    rule.remove();
  });

  it('draws five panes of ruler-less grids beside ONE pinned ruler, and the prepends leave the seed page where it was', async () => {
    serve();
    await mountFive();

    expect(document.querySelectorAll('[data-mine-agenda-ruler-pin]')).toHaveLength(1);
    expect(screen.getAllByTestId('mine-agenda-grid-ruler')).toHaveLength(1);
    expect(document.querySelectorAll('[data-mine-cal-page] [data-testid="mine-agenda-grid-ruler"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-mine-cal-page] [data-mine-agenda-canvas]')).toHaveLength(15);
    // Two pages prepended on the left: scrollLeft moved by exactly two pages.
    expect(stripNode().scrollLeft).toBe(2 * PAGE);
    expect(routerReplaceSpy).not.toHaveBeenCalled();
    // The head names every mounted column, in order, once.
    expect(document.querySelectorAll('[data-mine-agenda-head-strip] [data-mine-agenda-daycol]')).toHaveLength(15);
  });

  it('one fold spans every pane: a page with early work opens the early hours on all of them', async () => {
    serve({ '2026-09-30': { earlyOpen: true, earlyCount: 1 } });
    await mountFive();

    const starts = Array.from(document.querySelectorAll('[data-mine-agenda-canvas]'), (canvas) => canvas.getAttribute('data-window-start'));

    expect(new Set(starts)).toEqual(new Set(['0']));
    expect(screen.getByTestId('mine-agenda-grid-hour-7').style.height).not.toBe('0px');
  });

  it('the header mirrors the body strip\'s scrollLeft — at rest and on every scroll', async () => {
    serve();
    await mountFive();

    expect(headNode().scrollLeft).toBe(2 * PAGE);

    act(() => {
      stripNode().scrollLeft = 2 * PAGE + COL;
      stripNode().dispatchEvent(new Event('scroll'));
    });
    expect(headNode().scrollLeft).toBe(2 * PAGE + COL);
  });

  it('snaps per column, and the URL names the page holding the first visible column — never the column', async () => {
    serve();
    await mountFive();

    // The first visible column is 29 September, the THIRD of the 27th's page;
    // the 30th's page is the nearer one to the edge, and is not named.
    act(() => {
      stripNode().scrollLeft = 3 * PAGE + 2 * COL;
      stripNode().dispatchEvent(new Event('scroll'));
    });
    await settle(250);

    expect(routerReplaceSpy).toHaveBeenLastCalledWith({ url: daysHref('2026-09-27'), preserveState: true, preserveScroll: true });
    expect(document.querySelector('[data-mine-agenda-nav-row]')?.textContent).toContain('Days from 2026-09-27');
  });

  it('› scrolls one page smoothly, from the ruler\'s edge; Today scrolls to today\'s column', async () => {
    serve();
    await mountFive();

    fireEvent.click(screen.getByTestId('mine-agenda-nav-next'));
    expect(turn).toHaveBeenLastCalledWith({ left: 3 * PAGE, behavior: 'smooth' });

    // Settled on the 30th's page (Today is inert while the reader is on today's).
    act(() => {
      stripNode().scrollLeft = 4 * PAGE;
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    fireEvent.keyDown(document, { key: 't' });
    // 25 September is the second column of the seed page, two pages back.
    expect(turn).toHaveBeenLastCalledWith({ left: 2 * PAGE + COL, behavior: 'smooth' });
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  /** Three days from `start`, the first holding block 77 at `startMinutes`. */
  const withBlock = (start: string, startMinutes: number): Partial<MineDaysAgenda> => ({
    days: [0, 1, 2].map((at) =>
      daysAgendaColumn(shift(start, at), at === 0 ? { timed: [blockChip({ due: start, startMinutes, endMinutes: startMinutes + 60 })], count: 1 } : {})
    ),
  });

  it('a neighbour opening the early hours after the reveal scrolls the pane by their height, so nothing on screen moves', async () => {
    const pane = document.body.appendChild(document.createElement('div'));

    pane.className = 'tasks-pane';
    pane.scrollTop = 500;
    // A ruler row sits below the rows above it: the host's anchor.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.closest('[data-mine-agenda-ruler-pin]') === null || !this.hasAttribute('data-mine-agenda-hour')) return stripLayout.call(this);

      let top = 0;

      for (let row = this.previousElementSibling; row !== null; row = row.previousElementSibling) top += parseFloat((row as HTMLElement).style.height) || 0;

      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    let release!: () => void;

    // The neighbours land after the reveal has had its frame.
    serve({ '2026-09-27': { earlyCount: 1 } }, new Promise<void>((resolve) => (release = resolve)));
    renderHost({ ...daysProps('2026-09-24'), calendarPageOnly: KEYS, url: '/mine' });
    await settle(50);
    release();
    await vi.waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

    const hour = parseFloat(screen.getByTestId('mine-agenda-grid-hour-7').style.height);

    expect(hour).toBeGreaterThan(0);
    // Eight early hours (00:00–08:00) opened above what the reader was on.
    expect(pane.scrollTop).toBe(500 + 8 * hour);
  });

  it('the fold counts the visible page, not every mounted one', async () => {
    serve({ '2026-09-27': { earlyCount: 2 }, '2026-09-21': { earlyCount: 3 } });
    renderHost({ ...daysProps('2026-09-24', { earlyCount: 1 }), calendarPageOnly: KEYS, url: '/mine' });
    await vi.waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

    expect(screen.getByTestId('mine-agenda-fold-early-count').textContent).toBe('1');
  });

  it('a block moved on a page the redraw did not reload keeps its new slot until that page refetches', async () => {
    serve({ '2026-09-27': withBlock('2026-09-27', 540) });
    const { rerender, page } = renderHost({ ...daysProps('2026-09-24'), calendarPageOnly: KEYS, url: '/mine' });

    await vi.waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

    const at = (start: number) => document.querySelectorAll(`[data-mine-cal-page="days:2026-09-27+3"] [data-mine-agenda-block][data-start="${start}"]`).length;
    const handlers = armMineAgendaDragSpy.mock.calls.at(-1)![1];

    expect(at(540)).toBe(1);
    act(() => handlers.onBlockMoving?.(77, { blockId: 77, day: '2026-09-27', start: 720, minutes: 60 }));

    // The write lands; the redraw answers the URL's page (24th) only, and the
    // 27th goes stale — its refetch held at the gate.
    let release!: () => void;
    const refetch = serve({ '2026-09-27': withBlock('2026-09-27', 720) }, new Promise<void>((resolve) => (release = resolve)));

    rerender(<AgendaHost page={{ ...page, calendar: { ...page.calendar } }} icon={icon} />);
    await vi.waitFor(() => expect(refetch).toHaveBeenCalled(), { timeout: 4000 });

    expect(at(540)).toBe(0);
    expect(at(720)).toBe(1);

    release();
    await settle(100);

    expect(at(540)).toBe(0);
    expect(at(720)).toBe(1);
  });

  it('the head drives the body back, never with a value it got from the body, and a sideways wheel over it turns the body', async () => {
    serve();
    await mountFive();

    act(() => {
      headNode().scrollLeft = 2 * PAGE + COL;
      headNode().dispatchEvent(new Event('scroll'));
    });
    expect(stripNode().scrollLeft).toBe(2 * PAGE + COL);

    // A smooth turn: the body moved on before the head's (late) `scroll` for
    // the value mirrored into it arrives — the body keeps going.
    act(() => {
      stripNode().scrollLeft = 2 * PAGE + 2 * COL;
      stripNode().dispatchEvent(new Event('scroll'));
      stripNode().scrollLeft = 3 * PAGE;
      headNode().dispatchEvent(new Event('scroll'));
    });
    expect(stripNode().scrollLeft).toBe(3 * PAGE);

    fireEvent.wheel(headNode(), { deltaX: 120 });
    expect(stripNode().scrollLeft).toBe(3 * PAGE + 120);
    expect(stripNode().style.scrollSnapType).toBe('none');
    fireEvent.wheel(headNode(), { deltaY: 120 });
    expect(stripNode().scrollLeft).toBe(3 * PAGE + 120);

    // Quiet: the snap comes back and settles the body on a column.
    await settle(200);
    expect(stripNode().style.scrollSnapType).toBe('');
  });

  it('Today stays live on today\'s own page once today\'s column is scrolled out of view', async () => {
    serve();
    await mountFive();

    // Settled on the 24th's page with today (25th) in view: inert.
    expect(screen.getByTestId('mine-agenda-nav-today').tagName).not.toBe('A');

    // The first column is now the 26th — still the 24th's page, today off to the left.
    act(() => {
      stripNode().scrollLeft = 2 * PAGE + 2 * COL;
      stripNode().dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByTestId('mine-agenda-nav-today').tagName).toBe('A');

    fireEvent.keyDown(document, { key: 't' });
    expect(turn).toHaveBeenLastCalledWith({ left: 2 * PAGE + COL, behavior: 'smooth' });
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('the reveal looks for its mark in the visible pane only', async () => {
    const pane = document.body.appendChild(document.createElement('div'));

    pane.className = 'tasks-pane';
    // Held before `load`, so the neighbours are mounted when the reveal runs.
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!this.matches('[data-mine-agenda-block], [data-mine-agenda-now]')) return stripLayout.call(this);

      // The 27th's block (the visible pane) sits at 2000; any other mark at 1500.
      const top = this.closest('[data-mine-cal-page]')?.getAttribute('data-mine-cal-page') === 'days:2026-09-27+3' ? 2000 : 1500;

      return { top, bottom: top + 60, left: 0, right: 0, width: 0, height: 60, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });

    try {
      serve({ '2026-09-24': withBlock('2026-09-24', 540), '2026-09-21': withBlock('2026-09-21', 540) });
      renderHost({ ...daysProps('2026-09-27', withBlock('2026-09-27', 600)), calendarPageOnly: KEYS, url: '/mine' });
      await vi.waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

      window.dispatchEvent(new Event('load'));
      await settle(50);

      const hour = parseFloat(screen.getByTestId('mine-agenda-grid-hour-9').style.height);

      expect(pane.scrollTop).toBe(2000 - 1.5 * hour);
    } finally {
      // The own property goes; `Document.prototype`'s getter answers again.
      delete (document as unknown as Record<string, unknown>).readyState;
    }
  });
});
