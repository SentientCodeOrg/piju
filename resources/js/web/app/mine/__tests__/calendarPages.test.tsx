/**
 * The calendar page store and the continuous month — calendar-scroll plan,
 * decisions A/B, step 5. The merge is tested as a pure function; everything
 * else through the REAL `CalendarHost`, so removing `useCalendarPages` from
 * the host fails "near the bottom it fetches nav.next.href" (the wiring test).
 *
 * ⚠️ jsdom HAS NO LAYOUT: `getBoundingClientRect` is stubbed with a fake one —
 * every week row 100px, stacked in DOM order, minus `scrollY` — and
 * `window.scrollBy` moves `scrollY`. That is enough to prove which row sits at
 * the viewport top before and after a commit.
 */

import { act, fireEvent, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, routerReplaceSpy, armMineSpanDragSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  routerReplaceSpy: vi.fn(),
  armMineSpanDragSpy: vi.fn<typeof import('../spanDrag').armMineSpanDrag>(() => () => undefined),
}));

vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisitSpy, replace: routerReplaceSpy },
  usePage: () => ({ version: 'v1', props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

vi.mock('../chipDrag', async (importOriginal) => ({ ...(await importOriginal<typeof import('../chipDrag')>()), armMineChipDrag: vi.fn(async () => undefined) }));
vi.mock('../spanDrag', async (importOriginal) => ({ ...(await importOriginal<typeof import('../spanDrag')>()), armMineSpanDrag: armMineSpanDragSpy }));

import { armMineChipDrag } from '../chipDrag';
import { CalendarHost, mineCalendarDaysBetween } from '../CalendarHost';
import { mergeCalendarPages, type CalendarPage, type CalendarPageProps } from '../calendarPages';
import type { MineCalendarChip, MineCalendarChrome } from '../props';

const KEYS = ['calendar', 'byDate', 'spanRows', 'spanChips', 'barChips', 'people', 'labels', 'spaces', 'calendarChrome', 'truncatedNote', 'timeBlocks'];

function chip(over: Partial<MineCalendarChip> & { id: number | null; title: string; due: string | null }): MineCalendarChip {
  return { can_edit: true, ...over };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

const iso = (date: Date): string => date.toISOString().slice(0, 10);

function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** `CalendarWindow::monthWindow()`: whole Monday-to-Sunday weeks around the month. */
function monthWindow(ym: string): { gridStart: string; gridEnd: string } {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));

  return {
    gridStart: iso(new Date(Date.UTC(y, m - 1, 1 - ((first.getUTCDay() + 6) % 7)))),
    gridEnd: iso(new Date(Date.UTC(y, m - 1, last.getUTCDate() + 6 - ((last.getUTCDay() + 6) % 7)))),
  };
}

const monthHref = (ym: string): string => `/mine?view=calendar&cal=month&month=${ym}`;

function chromeFor(ym: string): MineCalendarChrome {
  return {
    details: {
      label: 'Month',
      icon: 'fas fa-calendar-days',
      windowTitle: 'View',
      title: 'Details',
      modes: [
        { key: 'month', icon: 'fas fa-calendar-days', label: 'Month', href: monthHref(ym), current: true },
        { key: 'week', icon: 'fas fa-calendar-week', label: 'Week', href: `/mine?view=calendar&cal=week&week=${ym}-01`, current: false },
      ],
      choices: [{ key: 'due', label: 'Due date' }],
      everyone: null,
    },
    nav: {
      label: ym,
      previous: { href: monthHref(shiftMonth(ym, -1)), label: 'Previous month' },
      next: { href: monthHref(shiftMonth(ym, 1)), label: 'Next month' },
      today: { href: monthHref('2026-09'), label: 'Today' },
      here: ym === '2026-09',
      hint: null,
      span: null,
    },
    grid: {
      openDay: 'Open :date',
      addTaskOn: 'Add a task on :date',
      noDueDate: 'No due date',
      undatedDropHint: 'Drop here',
      googleEvent: 'Google Calendar event',
      year: { keys: '', scale: '', nothing: '', steps: [] },
    },
  } as MineCalendarChrome;
}

/** One month page, as `calendarPageOnly` answers it: one chip on the 15th. */
function monthProps(ym: string, over: Partial<CalendarPageProps> = {}): CalendarPageProps {
  const id = Number(ym.replace('-', ''));

  return {
    calendar: { mode: 'month', anchor: `${ym}-01T00:00:00+00:00`, ...monthWindow(ym), span: 30, now: '2026-09-10T09:00:00+00:00', firstDay: 1 },
    byDate: { [`${ym}-15`]: [chip({ id, title: `Due ${ym}`, due: `${ym}-15` })] },
    spanRows: {},
    spanChips: {},
    barChips: {},
    people: [],
    labels: [],
    spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true }],
    calendarChrome: chromeFor(ym),
    truncatedNote: null,
    ...over,
  } as CalendarPageProps;
}

/** The first paint: the whole `/mine` calendar response for September. */
function seedPage(over: Record<string, unknown> = {}) {
  return {
    view: 'calendar' as const,
    scope: 'all' as const,
    sort: { key: 'manual', direction: 'asc' as const, sorts: [] },
    filters: { assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, due: null, created: null, modified: null, completed: null, space: null, workspace: null, field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [] },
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
    mineLabels: [],
    space: { id: 4, name: 'My tasks' },
    readerNow: '2026-09-10T09:00:00+00:00',
    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 900,
    total: 1,
    fetchMoreOnly: ['calendar', 'byDate'],
    calendarPageOnly: KEYS,
    ownSummary: { count: 1, total: 1 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },
    agenda: null,
    daysAgenda: null,
    year: null,
    undated: [],
    arrange: { open: null, due: ['none'], group: 'list', space: null, hierarchy: true },
    detailChoices: ['due'],
    details: ['due'],
    canSetDefault: false as const,
    everyone: [],
    newTaskMinutes: null,
    timeBlocks: false,
    openRun: null,
    blockLogTime: false,
    fields: [],
    assignable: [],
    url: '/mine',
    ...monthProps('2026-09'),
    ...over,
  } as unknown as React.ComponentProps<typeof CalendarHost>['page'];
}

// ── The fake layout ─────────────────────────────────────────────────────

let scrollY = 0;
const ROW = 100;

function box(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

function fakeLayout(this: Element): DOMRect {
  // ⚠️ A DAY'S PLACE IS COUNTED OVER ITS OWN PAGE AND THE SIBLING PAGES BEFORE IT, never a
  // document-wide query per rect: `pageAtTop` reads a rect per cell, and that walk made these tests crawl.
  const rowTop = (node: Element): number => {
    const page = node.closest('[data-mine-cal-page]') as Element;
    let at = Array.from(page.querySelectorAll('[data-mine-cal-day]')).indexOf(node);

    for (let before = page.previousElementSibling; before !== null; before = before.previousElementSibling) {
      if (before.hasAttribute('data-mine-cal-page')) at += before.querySelectorAll('[data-mine-cal-day]').length;
    }

    return Math.floor(at / 7) * ROW - scrollY;
  };

  if (this.hasAttribute('data-mine-cal-day') && this.closest('[data-mine-cal-page]') !== null) return box(rowTop(this), rowTop(this) + ROW);

  if (this.hasAttribute('data-mine-cal-page')) {
    const own = this.querySelectorAll('[data-mine-cal-day]');

    return own.length === 0 ? box(0, 0) : box(rowTop(own[0]), rowTop(own[own.length - 1]) + ROW);
  }

  return box(0, 0);
}

function inertia(body: unknown, init: { redirected?: boolean; inertia?: boolean } = {}): Response {
  const response = new Response(JSON.stringify(body), { headers: init.inertia === false ? {} : { 'X-Inertia': 'true', 'Content-Type': 'application/json' } });

  if (init.redirected === true) Object.defineProperty(response, 'redirected', { value: true });

  return response;
}

/** Answers each page fetch with that month, or with `pages[ym]` when given. */
function serve(pages: Record<string, CalendarPageProps> = {}) {
  const fetching = vi.fn(async (url: string, _init?: RequestInit) => {
    const ym = new URL(url, 'http://localhost').searchParams.get('month') ?? '';

    return inertia({ component: 'App/Mine', props: pages[ym] ?? monthProps(ym) });
  });

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function pageKeys(): string[] {
  return Array.from(document.querySelectorAll('[data-mine-cal-page]')).map((node) => node.getAttribute('data-mine-cal-page') ?? '');
}

function scrollTo(y: number): void {
  act(() => {
    scrollY = y;
    window.dispatchEvent(new Event('scroll'));
  });
}

/** Drops a chip through the host's own chip-engine handler — an optimistic override. */
function moveChip(taskId: number, due: string): void {
  const handlers = vi.mocked(armMineChipDrag).mock.calls.at(-1)?.[1];

  act(() => handlers?.onChipMoved({ taskId, due }));
}

const chipOn = (ymd: string, id: number): boolean => document.querySelector(`[data-mine-cal-day="${ymd}"] [data-task-id="${id}"]`) !== null;
const staleKeys = (): string[] => Array.from(document.querySelectorAll('[data-mine-cal-page][data-stale]')).map((node) => node.getAttribute('data-mine-cal-page') ?? '');

/** Every fetch held until the test answers it. */
function held() {
  const calls: Array<{ url: string; answer: (props: CalendarPageProps) => Promise<void> }> = [];
  const fetching = vi.fn(
    (url: string) =>
      new Promise<Response>((resolve) => {
        calls.push({ url, answer: async (props) => {
            await act(async () => resolve(inertia({ component: 'App/Mine', props })));
          },
        });
      })
  );

  vi.stubGlobal('fetch', fetching);

  return { fetching, calls };
}

function partialVisitStarts(): void {
  document.dispatchEvent(new CustomEvent('inertia:start', { detail: { visit: { only: KEYS } } }));
}

const settle = (ms = 400): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function topOf(ymd: string): number {
  return (document.querySelector(`[data-mine-cal-page] [data-mine-cal-day="${ymd}"]`) as Element).getBoundingClientRect().top;
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  document.body.className = '';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
  scrollY = 0;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(fakeLayout);
  vi.stubGlobal('scrollBy', (_x: number, y: number) => {
    scrollY += y;
  });
  vi.stubGlobal('innerHeight', 300);
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Mounts September with the reader 150px down: Oct loads below, then Aug above. */
async function mountThree(over: Record<string, unknown> = {}): Promise<ReturnType<typeof render>> {
  scrollY = 150;
  const view = render(<CalendarHost page={seedPage(over)} icon={icon} />);

  await waitFor(() => expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10']), { timeout: 3000 });

  return view;
}

// ─────────────────────────────────────────────────────────────────────────

describe('mergeCalendarPages — the ownership rule', () => {
  function page(ym: string, byDate: Record<string, MineCalendarChip[]>): CalendarPage {
    return { key: `month:${ym}`, href: monthHref(ym), props: monthProps(ym, { byDate }), stale: false };
  }

  it('takes a boundary week from the page whose month holds its first day, and draws it once', () => {
    const sep = page('2026-09', { '2026-10-01': [chip({ id: 1, title: 'from September', due: '2026-10-01' })] });
    const oct = page('2026-10', { '2026-10-01': [chip({ id: 2, title: 'from October', due: '2026-10-01' })] });

    const merged = mergeCalendarPages([sep, oct], mineCalendarDaysBetween);

    expect(merged.byDate['2026-10-01'].map((one) => one.id)).toEqual([1]);
    expect(merged.weeks['month:2026-09'].at(-1)?.[0]).toBe('2026-09-28');
    expect(merged.weeks['month:2026-10'][0][0]).toBe('2026-10-05');
  });

  it('a padding week whose owner is not mounted comes from the page that has it', () => {
    const oct = page('2026-10', { '2026-10-01': [chip({ id: 2, title: 'from October', due: '2026-10-01' })] });

    const merged = mergeCalendarPages([oct], mineCalendarDaysBetween);

    expect(merged.byDate['2026-10-01'].map((one) => one.id)).toEqual([2]);
    expect(merged.weeks['month:2026-10'][0][0]).toBe('2026-09-28');
  });

  it('unions overdue by id across pages, and is absent when no page carried the key', () => {
    const sep = { ...page('2026-09', {}), props: monthProps('2026-09', { overdue: [chip({ id: 801, title: 'A', due: '2026-08-01' })] }) };
    const oct = { ...page('2026-10', {}), props: monthProps('2026-10', { overdue: [chip({ id: 801, title: 'A', due: '2026-08-01' }), chip({ id: 802, title: 'B', due: '2026-08-02' })] }) };

    expect(mergeCalendarPages([sep, oct], mineCalendarDaysBetween).overdue?.map((one) => one.id)).toEqual([801, 802]);
    expect(mergeCalendarPages([page('2026-09', {})], mineCalendarDaysBetween).overdue).toBeUndefined();
  });
});

describe('the continuous month — loading at the edges', () => {
  it('near the bottom it fetches nav.next.href with the partial headers and exactly calendarPageOnly', async () => {
    const fetching = serve();

    render(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;

    expect(url).toBe(monthHref('2026-10'));
    expect(headers['X-Inertia']).toBe('true');
    expect(headers['X-Inertia-Version']).toBe('v1');
    expect(headers['X-Inertia-Partial-Component']).toBe('App/Mine');
    expect(headers['X-Inertia-Partial-Data']).toBe(KEYS.join(','));
    expect(headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(init.credentials).toBe('same-origin');
    await waitFor(() => expect(pageKeys()).toContain('month:2026-10'));
  });

  it('keeps one fetch in flight, however much the reader scrolls', async () => {
    const fetching = vi.fn(() => new Promise<Response>(() => undefined));

    vi.stubGlobal('fetch', fetching);
    render(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    scrollTo(10);
    scrollTo(-100);
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['redirected', () => inertia({ component: 'App/Mine', props: monthProps('2026-10') }, { redirected: true })],
    ['not an Inertia response', () => inertia({ component: 'App/Mine', props: monthProps('2026-10') }, { inertia: false })],
    ['another component', () => inertia({ component: 'Auth/Login', props: {} })],
  ])('refuses a %s answer, stops extending and draws the retry row', async (_name, answer) => {
    const fetching = vi.fn(async () => answer());

    vi.stubGlobal('fetch', fetching);
    const view = render(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(view.getByTestId('mine-calendar-retry')).toBeTruthy());
    scrollTo(-100);
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(pageKeys()).toEqual(['month:2026-09']);

    fireEvent.click(view.getByTestId('mine-calendar-retry'));
    expect(routerVisitSpy).toHaveBeenCalledWith(window.location.href);
  });

  it('a filter change resets the store and aborts the page in flight', async () => {
    let signal: AbortSignal | undefined;
    const fetching = vi.fn((_url: string, init: RequestInit) => {
      // The FIRST page asked for: a slow rerender may let the reset ask again past the 300 ms spacing.
      signal ??= init.signal ?? undefined;

      return new Promise<Response>(() => undefined);
    });

    vi.stubGlobal('fetch', fetching);
    const view = render(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const narrowed = seedPage();

    (narrowed as unknown as { filters: { priority: string } }).filters.priority = 'high';
    view.rerender(<CalendarHost page={narrowed} icon={icon} />);

    expect(signal?.aborted).toBe(true);
    expect(pageKeys()).toEqual(['month:2026-09']);
  });

  it('a prepend keeps the top day row where it was (±1px), across the boundary week that moves to August', async () => {
    serve();
    scrollY = 150;
    render(<CalendarHost page={seedPage()} icon={icon} />);

    // Row 1 of September (the 7th) sits 50px above the viewport top.
    expect(topOf('2026-09-07')).toBe(-50);

    await waitFor(() => expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10']), { timeout: 3000 });

    // The week of 31 August now belongs to August, above; the 7th did not move.
    expect(document.querySelector('[data-mine-cal-page="month:2026-08"] [data-mine-cal-day="2026-08-31"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-mine-cal-day="2026-08-31"]')).toHaveLength(1);
    expect(Math.abs(topOf('2026-09-07') - -50)).toBeLessThanOrEqual(1);
  });

  it('loaded at the top, September stays the visible page when August prepends its boundary week above it (no drift to month=2026-08)', async () => {
    serve();
    render(<CalendarHost page={seedPage()} icon={icon} />);

    expect(topOf('2026-08-31')).toBe(0);

    await waitFor(() => expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10']), { timeout: 3000 });
    await settle();

    // The row of 31 Aug–6 Sep is August's last now, and still the top row.
    expect(document.querySelector('[data-mine-cal-page="month:2026-08"] [data-mine-cal-day="2026-08-31"]')).not.toBeNull();
    expect(Math.abs(topOf('2026-08-31'))).toBeLessThanOrEqual(1);
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('2026-09');

    // In the browser the nav row above the grid scrolls off as the anchor
    // holds that row, baring a 30px sliver of August's 24th over it.
    scrollTo(scrollY + topOf('2026-08-31') - 30);
    await settle();

    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('2026-09');
    expect(routerReplaceSpy).not.toHaveBeenCalled();
  });

  it('an 8th page evicts the one farthest from the visible page', async () => {
    const fetching = serve();

    vi.stubGlobal('innerHeight', 5000);
    render(<CalendarHost page={seedPage()} icon={icon} />);

    // September ±3 fills the cap; scrolling up to June asks for May, an 8th.
    await waitFor(() => expect(pageKeys()).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((ym) => `month:${ym}`)), { timeout: 5000 });
    scrollTo(0);
    await waitFor(() => expect(fetching.mock.calls.map(([url]) => url)).toContain(monthHref('2026-05')), { timeout: 5000 });
    await waitFor(() => expect(pageKeys()).toEqual(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((ym) => `month:${ym}`)));

    // December was loaded, then dropped: the 8th page cost the far end.
    expect(fetching.mock.calls.map(([url]) => url)).toContain(monthHref('2026-12'));
  }, 10000);

  it('nothing loads, evicts or replaces under body.tasks-dragging — a result waits for the drop', async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetching = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));

    vi.stubGlobal('fetch', fetching);
    document.body.classList.add('tasks-dragging');
    render(<CalendarHost page={seedPage()} icon={icon} />);
    scrollTo(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fetching).not.toHaveBeenCalled();

    act(() => document.body.classList.remove('tasks-dragging'));
    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    act(() => document.body.classList.add('tasks-dragging'));
    await act(async () => answer(inertia({ component: 'App/Mine', props: monthProps('2026-10') })));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pageKeys()).toEqual(['month:2026-09']);

    act(() => document.body.classList.remove('tasks-dragging'));
    await waitFor(() => expect(pageKeys()).toContain('month:2026-10'));
  });
});

describe('the continuous month — the visible page', () => {
  it('redraw() replaces the visible page and marks the others stale, which then refetch — never the visible one', async () => {
    const fetching = serve();
    const view = await mountThree();

    fetching.mockClear();
    const redrawn = seedPage({ byDate: { '2026-09-16': [chip({ id: 9, title: 'Moved', due: '2026-09-16' })] } });

    view.rerender(<CalendarHost page={redrawn} icon={icon} />);

    expect(document.querySelector('[data-mine-cal-day="2026-09-16"] [data-task-id="9"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-page="month:2026-09"]')?.hasAttribute('data-stale')).toBe(false);
    expect(document.querySelector('[data-mine-cal-page="month:2026-10"]')?.hasAttribute('data-stale')).toBe(true);

    await waitFor(() => expect(fetching.mock.calls.map(([url]) => url)).toContain(monthHref('2026-10')), { timeout: 3000 });
    expect(fetching.mock.calls.map(([url]) => url)).not.toContain(monthHref('2026-09'));
  });

  it("the mode picker's week href, the title and the URL follow the visible page", async () => {
    serve();
    await mountThree();

    // August's 6 rows, September's 4 (7th–28th): October starts at row 10.
    scrollTo(1000);

    await waitFor(() => expect(document.querySelector('a[data-calendar-mode="week"]')?.getAttribute('href')).toBe('/mine?view=calendar&cal=week&week=2026-10-01'));
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('2026-10');
    expect(routerReplaceSpy).toHaveBeenCalledWith({ url: monthHref('2026-10'), preserveState: true, preserveScroll: true });
  });

  it("j scrolls one page instead of visiting — to the row holding the month's 1st, even in the page above", async () => {
    serve();
    await mountThree();

    fireEvent.keyDown(document, { key: 'j' });

    expect(routerVisitSpy).not.toHaveBeenCalled();
    // The week of 28 September holds 1 October and belongs to September's page.
    expect(document.querySelector('[data-mine-cal-page="month:2026-09"] [data-mine-cal-day="2026-10-01"]')).not.toBeNull();
    expect(topOf('2026-10-01')).toBe(0);
  });

  it('arms the span engine on every grid — a bar on page 3 drags too', async () => {
    serve({
      '2026-10': monthProps('2026-10', {
        spanRows: { '2026-10-13': [{ id: 601, cells: 2, starts: true, ends: true }] },
        spanChips: { '2026-10-13': [{ id: 601 }], '2026-10-14': [{ id: 601 }] },
        barChips: { '601': chip({ id: 601, title: 'Launch', start: '2026-10-13', due: '2026-10-14' }) },
      }),
    });
    await mountThree();

    const third = document.querySelector('[data-mine-cal-page="month:2026-10"] [data-mine-cal-grid]');

    expect(third?.querySelector('[data-mine-cal-span][data-task-id="601"]')).not.toBeNull();
    expect(armMineSpanDragSpy.mock.calls.some(([grid]) => grid === third)).toBe(true);
  });

  it('Overdue lists the union of every page’s overdue, once, minus what any page draws', async () => {
    vi.stubGlobal('innerWidth', 1440);
    const late = (id: number) => chip({ id, title: `Late ${id}`, due: '2026-07-01' });

    serve({
      // 202609 is September's own chip on the 15th — drawn, so never listed.
      '2026-10': monthProps('2026-10', { overdue: [late(801), late(802), late(202609)] }),
    });
    await mountThree({ arrange: { open: true, due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true }, overdue: [late(801)] });

    const listed = Array.from(document.querySelectorAll('[data-mine-arrange-overdue] [data-task-id]')).map((node) => node.getAttribute('data-task-id'));

    expect(listed.sort()).toEqual(['801', '802']);
  });
});

describe('the continuous month — seeds, replaces and races', () => {
  it('a router.replace (same calendar, new props) fetches nothing, marks nothing stale, keeps overrides and never resets — even once the first page is evicted', async () => {
    const fetching = serve();
    const seed = seedPage();

    scrollY = 150;
    const view = render(<CalendarHost page={seed} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10']), { timeout: 3000 });
    moveChip(202609, '2026-09-20');
    expect(chipOn('2026-09-20', 202609)).toBe(true);

    fetching.mockClear();
    view.rerender(<CalendarHost page={{ ...seed }} icon={icon} />);
    await settle();

    expect(fetching).not.toHaveBeenCalled();
    expect(staleKeys()).toEqual([]);
    expect(chipOn('2026-09-20', 202609)).toBe(true);

    // Scroll down until September itself is evicted.
    for (let at = 0; at < 12 && pageKeys().includes('month:2026-09'); at++) {
      const lastKey = pageKeys().at(-1);
      const last = Array.from(document.querySelectorAll('[data-mine-cal-page]')).at(-1) as Element;

      scrollTo(scrollY + last.getBoundingClientRect().top);
      await waitFor(() => expect(pageKeys().at(-1)).not.toBe(lastKey), { timeout: 3000 });
    }
    expect(pageKeys()).not.toContain('month:2026-09');

    const before = pageKeys();

    view.rerender(<CalendarHost page={{ ...seed }} icon={icon} />);

    expect(pageKeys()).toEqual(before);
    expect(staleKeys()).toEqual([]);
  }, 20000);

  it('a redraw landing mid-drag leaves the overrides alone until the drop', async () => {
    serve();
    const view = await mountThree();

    moveChip(202609, '2026-09-20');
    act(() => document.body.classList.add('tasks-dragging'));
    await settle(50);
    view.rerender(<CalendarHost page={seedPage()} icon={icon} />);
    await settle(50);

    expect(chipOn('2026-09-20', 202609)).toBe(true);

    act(() => document.body.classList.remove('tasks-dragging'));

    await waitFor(() => expect(chipOn('2026-09-15', 202609)).toBe(true));
    expect(chipOn('2026-09-20', 202609)).toBe(false);
  });

  it('a refetch that started before a newer redraw does not overwrite it: the page stays stale and asks again', async () => {
    serve();
    const view = await mountThree();
    const { calls } = held();

    view.rerender(<CalendarHost page={seedPage()} icon={icon} />);
    await waitFor(() => expect(calls).toHaveLength(1), { timeout: 3000 });
    expect(calls[0].url).toBe(monthHref('2026-08'));

    view.rerender(<CalendarHost page={seedPage()} icon={icon} />);
    await calls[0].answer(monthProps('2026-08', { byDate: { '2026-08-12': [chip({ id: 777, title: 'Old', due: '2026-08-12' })] } }));

    expect(chipOn('2026-08-12', 777)).toBe(false);
    expect(staleKeys()).toContain('month:2026-08');
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });
    expect(calls[1].url).toBe(monthHref('2026-08'));
  }, 10000);

  it('a neighbour asked for before a redraw lands stale, and is refetched', async () => {
    const { calls } = held();
    const view = render(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].url).toBe(monthHref('2026-10'));

    view.rerender(<CalendarHost page={seedPage()} icon={icon} />);
    await calls[0].answer(monthProps('2026-10'));

    expect(pageKeys()).toEqual(['month:2026-09', 'month:2026-10']);
    expect(staleKeys()).toEqual(['month:2026-10']);
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });
    expect(calls[1].url).toBe(monthHref('2026-10'));
  });

  it('a refetch answering another window stops, instead of refetching every 300 ms', async () => {
    serve();
    const view = await mountThree();
    const fetching = vi.fn(async () => inertia({ component: 'App/Mine', props: monthProps('2030-01') }));

    vi.stubGlobal('fetch', fetching);
    view.rerender(<CalendarHost page={seedPage()} icon={icon} />);

    await waitFor(() => expect(view.getByTestId('mine-calendar-retry')).toBeTruthy(), { timeout: 3000 });
    await settle(700);

    expect(fetching).toHaveBeenCalledTimes(1);
    expect(pageKeys()).not.toContain('month:2030-01');
  });

  it('a redraw whose window was evicted joins beside an edge, or is dropped — never a reset', async () => {
    serve();
    const view = await mountThree();

    partialVisitStarts();
    view.rerender(<CalendarHost page={seedPage(monthProps('2026-11'))} icon={icon} />);

    expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10', 'month:2026-11']);
    expect(staleKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10']);

    partialVisitStarts();
    view.rerender(<CalendarHost page={seedPage(monthProps('2027-03'))} icon={icon} />);

    expect(pageKeys()).toEqual(['month:2026-08', 'month:2026-09', 'month:2026-10', 'month:2026-11']);
    expect(pageKeys()).not.toContain('month:2027-03');
  });

  it('a real visit to a window that is not mounted still re-seeds the store', async () => {
    serve();
    const view = await mountThree();

    document.dispatchEvent(new CustomEvent('inertia:start', { detail: { visit: { only: [] } } }));
    view.rerender(<CalendarHost page={seedPage(monthProps('2027-03'))} icon={icon} />);

    expect(pageKeys()).toEqual(['month:2027-03']);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The continuous year — calendar-scroll plan, step 6. Reuses the month
// suite's own `CalendarHost`/`chip`/`icon` imports; the year fixture and its
// own fake layout are local to this block, since a year page draws
// `[data-mine-year-day]`, not `[data-mine-cal-day]` — `fakeLayout` above
// answers `box(0, 0)` for one, which is fine for `pageAtTop()` (it falls
// back to the box-reached page) but wrong for the near-edge check this
// block's own tests drive, so each `it` below stubs its OWN
// `getBoundingClientRect`, page-sized rather than row-sized (a year page has
// no boundary-week ambiguity to resolve, so there is nothing finer to fake).
// ─────────────────────────────────────────────────────────────────────────

describe('the continuous year — step 6', () => {
  const YEAR_KEYS = [...KEYS, 'year'];
  const PAGE_HEIGHT = 900;

  function buildYear(year: number, focus: string, levels: Record<string, number> = {}) {
    const months = [];

    for (let month = 1; month <= 12; month += 1) {
      const first = new Date(Date.UTC(year, month - 1, 1));
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const leadingPad = (first.getUTCDay() + 6) % 7;
      const cells: Array<{ day: number; key: string; label: string; count: number; level: number; today: boolean } | null> = [];

      for (let i = 0; i < leadingPad; i += 1) cells.push(null);

      for (let day = 1; day <= daysInMonth; day += 1) {
        const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

        cells.push({ day, key, label: key, count: 0, level: levels[key] ?? 0, today: false });
      }

      months.push({ key: `${year}-${String(month).padStart(2, '0')}`, name: String(month), cells });
    }

    return { headers: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], months, total: Object.keys(levels).length, busiest: 0, focus };
  }

  const yearHref = (y: number): string => `/mine?view=calendar&cal=year&year=${y}`;

  function chromeForYear(y: number): MineCalendarChrome {
    return {
      ...chromeFor(`${y}-01`),
      nav: {
        label: String(y),
        previous: { href: yearHref(y - 1), label: 'Previous year' },
        next: { href: yearHref(y + 1), label: 'Next year' },
        today: { href: yearHref(2026), label: 'Today' },
        here: y === 2026,
        hint: null,
        span: null,
      },
    } as MineCalendarChrome;
  }

  function yearProps(y: number, over: Partial<CalendarPageProps> = {}, levels: Record<string, number> = {}): CalendarPageProps {
    return {
      calendar: { mode: 'year', anchor: `${y}-01-01T00:00:00+00:00`, gridStart: `${y}-01-01`, gridEnd: `${y}-12-31`, span: 365, now: '2026-09-10T09:00:00+00:00', firstDay: 1 },
      year: buildYear(y, `${y}-01-01`, levels),
      calendarChrome: chromeForYear(y),
      truncatedNote: null,
      ...over,
    } as CalendarPageProps;
  }

  function seedYearPage(y: number, levels: Record<string, number> = {}, over: Record<string, unknown> = {}) {
    return seedPage({
      calendarPageOnly: YEAR_KEYS,
      url: yearHref(y),
      ...yearProps(y, {}, levels),
      ...over,
    });
  }

  /**
   * A page's place among the mounted pages, counted over its siblings.
   * ⚠️ NOT A DOCUMENT-WIDE querySelectorAll PER RECT: `pageAtTop` reads the
   * rect of every one of a year's 365 cells, and a jsdom query per read made
   * each year test take 6–13 s.
   */
  function pageIndex(page: Element): number {
    let at = 0;

    for (let node = page.previousElementSibling; node !== null; node = node.previousElementSibling) {
      if (node.hasAttribute('data-mine-cal-page')) at += 1;
    }

    return at;
  }

  /** Stacks each mounted page as a fixed-height block, in DOM order — a year page has no boundary-week row to fake finer than that. */
  function fakeYearLayout(this: Element): DOMRect {
    if (this.hasAttribute('data-mine-cal-page')) {
      const at = pageIndex(this);

      return box(at * PAGE_HEIGHT - scrollY, at * PAGE_HEIGHT + PAGE_HEIGHT - scrollY);
    }

    return box(0, 0);
  }

  function serveYear(pages: Record<string, CalendarPageProps> = {}) {
    const fetching = vi.fn(async (url: string, _init?: RequestInit) => {
      const y = Number(new URL(url, 'http://localhost').searchParams.get('year') ?? '0');

      return inertia({ component: 'App/Mine', props: pages[y] ?? yearProps(y) });
    });

    vi.stubGlobal('fetch', fetching);

    return fetching;
  }

  it('near the bottom it fetches year=2027 with the partial headers and exactly calendarPageOnly', async () => {
    const fetching = serveYear();

    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(fakeYearLayout);
    scrollY = 700;

    render(<CalendarHost page={seedYearPage(2026)} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('year:2027'));

    const [url, init] = fetching.mock.calls[0];
    const headers = (init?.headers ?? {}) as Record<string, string>;

    expect(url).toBe(yearHref(2027));
    expect(headers['X-Inertia']).toBe('true');
    expect(headers['X-Inertia-Partial-Component']).toBe('App/Mine');
    expect(headers['X-Inertia-Partial-Data']).toBe(YEAR_KEYS.join(','));
  });

  it('draws one heading per mounted year page', async () => {
    serveYear();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(fakeYearLayout);
    scrollY = 700;

    render(<CalendarHost page={seedYearPage(2026)} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('year:2027'));

    const headings = Array.from(document.querySelectorAll('[data-mine-cal-year-heading]'));

    expect(headings.map((node) => node.textContent)).toEqual(['2026', '2027']);
  });

  it('data-level counts for 2026 are unchanged by the per-page store', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => box(0, 0));

    const levels = { '2026-01-05': 1, '2026-01-06': 1, '2026-06-14': 2, '2026-12-25': 3 };

    render(<CalendarHost page={seedYearPage(2026, levels)} icon={icon} />);

    expect(document.querySelectorAll('[data-mine-year-day][data-level="1"]').length).toBe(2);
    expect(document.querySelectorAll('[data-mine-year-day][data-level="2"]').length).toBe(1);
    expect(document.querySelectorAll('[data-mine-year-day][data-level="3"]').length).toBe(1);
    expect(document.querySelectorAll('[data-mine-year-day]').length).toBe(365);
  });

  /**
   * The browser's own geometry, reduced: a sticky 60px nav row (no weekday
   * banner in year mode), then each page as a 60px heading and one 60px
   * row per month whose days all sit in that row's top 40px.
   */
  function fakeStickyYearLayout(this: Element): DOMRect {
    const NAV = 60;
    const pageTop = (page: Element): number => NAV + pageIndex(page) * 780 - scrollY;

    if (this.hasAttribute('data-mine-cal-nav-row')) return box(0, NAV);
    if (this.hasAttribute('data-mine-cal-page')) return box(pageTop(this), pageTop(this) + 780);

    const ymd = this.getAttribute('data-mine-year-day');
    const page = this.closest('[data-mine-cal-page]');

    if (ymd === null || page === null) return box(0, 0);

    const top = pageTop(page) + 60 + (Number(ymd.slice(5, 7)) - 1) * 60;

    return box(top, top + 40);
  }

  it('loaded at the top, 2026 stays the visible page when 2025 prepends under the sticky nav row (no drift to year=2025)', async () => {
    serveYear();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(fakeStickyYearLayout);

    render(<CalendarHost page={seedYearPage(2026)} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toEqual(expect.arrayContaining(['year:2025', 'year:2026'])), { timeout: 3000 });
    await settle();

    // The anchor held 1 January under the nav row; 2025's December is hidden behind it.
    expect(scrollY).toBe(780);
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('2026');
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).not.toContain('2025');
    expect(routerReplaceSpy).not.toHaveBeenCalled();

    // Scrolled on into 2027: the chrome, and the mode picker built from it, follow.
    scrollTo(scrollY + 780);
    await waitFor(() => expect(pageKeys()).toContain('year:2027'), { timeout: 3000 });
    scrollTo(scrollY);

    await waitFor(() => expect(document.querySelector('a[data-calendar-mode="month"]')?.getAttribute('href')).toBe(monthHref('2027-01')));
    expect(routerReplaceSpy).toHaveBeenCalledWith({ url: yearHref(2027), preserveState: true, preserveScroll: true });
  });

  it('ArrowLeft on 1 January 2026 focuses 31 December 2025 once 2025 has mounted above — no visit, however old the page closure', async () => {
    serveYear();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(fakeStickyYearLayout);

    render(<CalendarHost page={seedYearPage(2026)} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('year:2025'), { timeout: 3000 });

    fireEvent.keyDown(document.querySelector('[data-mine-year-day="2026-01-01"]') as Element, { key: 'ArrowLeft' });

    expect(document.activeElement?.getAttribute('data-mine-year-day')).toBe('2025-12-31');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  // ⚠️ NO SEPARATE "WIRING" TEST HERE, ON PURPOSE — matching this suite's
  // own convention for month (its top docblock names "near the bottom it
  // fetches nav.next.href" as ITSELF the wiring test, with no dummy second
  // one beside it). `CalendarHost.tsx` calls `useCalendarPages` exactly
  // once, gated by `scrolls = continuous || mode === 'year'`; deleting that
  // call, or narrowing `scrolls` back to month alone, fails "near the bottom
  // it fetches year=2027 …" above — the same one call, the same test.
});

// ─────────────────────────────────────────────────────────────────────────

describe('the week strip — step 7 (decision C)', () => {
  const PANE = 800;
  const weekHref = (start: string): string => `/mine?view=calendar&cal=week&week=${start}`;
  const shiftDays = (ymd: string, by: number): string => iso(new Date(Date.parse(`${ymd}T00:00:00Z`) + by * 86_400_000));

  function weekProps(start: string): CalendarPageProps {
    const chrome = chromeFor('2026-09');

    return {
      ...monthProps('2026-09'),
      calendar: { mode: 'week', anchor: `${start}T00:00:00+00:00`, gridStart: start, gridEnd: shiftDays(start, 6), span: 7, now: '2026-09-10T09:00:00+00:00', firstDay: 1 },
      byDate: {},
      calendarChrome: {
        ...chrome,
        nav: {
          ...chrome.nav,
          label: `Week of ${start}`,
          previous: { href: weekHref(shiftDays(start, -7)), label: 'Previous week' },
          next: { href: weekHref(shiftDays(start, 7)), label: 'Next week' },
          today: { href: weekHref('2026-09-07'), label: 'Today' },
          here: start === '2026-09-07',
        },
      },
    } as CalendarPageProps;
  }

  /** Panes side by side, 800px each, under the strip's own `scrollLeft`. */
  function stripLayout(this: Element): DOMRect {
    const strip = document.querySelector('[data-mine-cal-strip]') as HTMLElement | null;

    if (this.hasAttribute('data-mine-cal-strip')) return { ...box(0, 600), left: 0, right: PANE, width: PANE } as DOMRect;

    if (strip !== null && this.hasAttribute('data-mine-cal-page') && this.parentElement === strip) {
      const left = Array.from(strip.children).indexOf(this) * PANE - strip.scrollLeft;

      return { ...box(0, 600), left, right: left + PANE, width: PANE } as DOMRect;
    }

    return box(0, 0);
  }

  const stripNode = (): HTMLElement => document.querySelector('[data-mine-cal-strip]') as HTMLElement;
  /** `Element.scrollTo` — the strip's smooth turn to a pane. */
  const turn = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 641px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(stripLayout);
    (Element.prototype as unknown as { scrollTo: unknown }).scrollTo = turn;
    turn.mockReset();
  });

  afterEach(() => {
    delete (Element.prototype as unknown as { scrollTo?: unknown }).scrollTo;
  });

  function serveWeeks() {
    const fetching = vi.fn(async (url: string) => {
      const start = new URL(url, 'http://localhost').searchParams.get('week') ?? '';

      return inertia({ component: 'App/Mine', props: weekProps(start) });
    });

    vi.stubGlobal('fetch', fetching);

    return fetching;
  }

  /** Seeds 7 September; the store fills 24 Aug … 21 Sep around it. */
  async function mountFive(): Promise<void> {
    render(<CalendarHost page={seedPage({ ...weekProps('2026-09-07'), url: '/mine' })} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toEqual(['week:2026-08-24', 'week:2026-08-31', 'week:2026-09-07', 'week:2026-09-14', 'week:2026-09-21']), { timeout: 4000 });
  }

  it('draws the weeks side by side in the strip, five panes, and the prepends leave the seed week where it was (no load drift)', async () => {
    serveWeeks();
    await mountFive();

    expect(document.querySelectorAll('[data-mine-cal-strip] > [data-mine-cal-page]')).toHaveLength(5);
    // Two panes prepended on the left: scrollLeft moved by exactly two panes.
    expect(stripNode().scrollLeft).toBe(2 * PANE);
    expect(routerReplaceSpy).not.toHaveBeenCalled();
  });

  it('a settle on the next pane replaces week= and loads the pane beyond the edge, evicting the farthest', async () => {
    const fetching = serveWeeks();

    await mountFive();
    fetching.mockClear();

    act(() => {
      stripNode().scrollLeft = 3 * PANE;
      stripNode().dispatchEvent(new Event('scroll'));
    });
    // Nothing is decided mid-scroll.
    expect(routerReplaceSpy).not.toHaveBeenCalled();

    await settle(200);

    expect(routerReplaceSpy).toHaveBeenCalledWith({ url: weekHref('2026-09-14'), preserveState: true, preserveScroll: true });
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('Week of 2026-09-14');
    await waitFor(() => expect(fetching.mock.calls.map(([url]) => url)).toContain(weekHref('2026-09-28')));
    await waitFor(() => expect(pageKeys()).toEqual(['week:2026-08-31', 'week:2026-09-07', 'week:2026-09-14', 'week:2026-09-21', 'week:2026-09-28']));
  });

  it('› and ‹ scroll one pane smoothly instead of visiting; a ⌘-click is left to the browser', async () => {
    serveWeeks();
    await mountFive();

    fireEvent.click(document.querySelector('[data-testid="mine-calendar-nav-next"]') as Element);
    expect(turn).toHaveBeenLastCalledWith({ left: 3 * PANE, behavior: 'smooth' });
    // Mid-turn, ‹ steps back from the pane › aimed at; after a settle, from the visible one.
    fireEvent.click(document.querySelector('[data-testid="mine-calendar-nav-prev"]') as Element);
    expect(turn).toHaveBeenLastCalledWith({ left: 2 * PANE, behavior: 'smooth' });
    act(() => {
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    fireEvent.click(document.querySelector('[data-testid="mine-calendar-nav-prev"]') as Element);
    expect(turn).toHaveBeenLastCalledWith({ left: PANE, behavior: 'smooth' });
    expect(routerVisitSpy).not.toHaveBeenCalled();

    turn.mockClear();
    const next = document.querySelector('[data-testid="mine-calendar-nav-next"]') as HTMLAnchorElement;

    expect(next.getAttribute('href')).toBe(weekHref('2026-09-14'));
    expect(fireEvent.click(next, { metaKey: true })).toBe(true);
    expect(turn).not.toHaveBeenCalled();
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('j scrolls a pane; Today scrolls to the mounted pane holding today', async () => {
    serveWeeks();
    await mountFive();

    fireEvent.keyDown(document, { key: 'j' });
    expect(turn).toHaveBeenLastCalledWith({ left: 3 * PANE, behavior: 'smooth' });

    act(() => {
      stripNode().scrollLeft = 4 * PANE;
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    fireEvent.click(document.querySelector('[data-testid="mine-calendar-nav-today"]') as Element);
    expect(turn).toHaveBeenLastCalledWith({ left: 2 * PANE, behavior: 'smooth' });
    expect(routerVisitSpy).not.toHaveBeenCalled();
  });

  it('arms the span engine on the strip itself, not per grid — a bar dragged into the next pane stays one gesture', async () => {
    serveWeeks();
    await mountFive();

    const armed = armMineSpanDragSpy.mock.calls.map(([node]) => node);

    expect(armed.at(-1)).toBe(stripNode());
    expect(armed.every((node) => node === stripNode())).toBe(true);
  });

  it('› › pressed inside one smooth turn moves two weeks — the second steps from the pane the first aimed at, until the settle', async () => {
    serveWeeks();
    await mountFive();

    const next = document.querySelector('[data-testid="mine-calendar-nav-next"]') as Element;

    fireEvent.click(next);
    fireEvent.click(next);
    expect(turn).toHaveBeenLastCalledWith({ left: 4 * PANE, behavior: 'smooth' });

    // A settle that never left the pane: the aim is spent, `›` steps from the visible pane again.
    act(() => {
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    fireEvent.click(next);
    expect(turn).toHaveBeenLastCalledWith({ left: 3 * PANE, behavior: 'smooth' });
  });

  it('a span bar drag freezes the strip: a settle after a flip fetches, evicts and replaces nothing until the drop', async () => {
    const fetching = serveWeeks();

    await mountFive();
    fetching.mockClear();

    act(() => {
      stripNode().setAttribute('data-mine-cal-span-dragging', '');
      stripNode().scrollLeft = 3 * PANE;
      stripNode().dispatchEvent(new Event('scroll'));
    });
    await settle(500);

    expect(routerReplaceSpy).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
    expect(pageKeys()).toEqual(['week:2026-08-24', 'week:2026-08-31', 'week:2026-09-07', 'week:2026-09-14', 'week:2026-09-21']);

    act(() => {
      stripNode().removeAttribute('data-mine-cal-span-dragging');
    });

    await waitFor(() => expect(routerReplaceSpy).toHaveBeenCalledWith({ url: weekHref('2026-09-14'), preserveState: true, preserveScroll: true }));
    await waitFor(() => expect(fetching.mock.calls.map(([url]) => url)).toContain(weekHref('2026-09-28')));
  });

  it('wide → narrow → wide keeps the week: the strip reopens on the visible pane, not the first', async () => {
    const listeners: Array<(event: { matches: boolean }) => void> = [];
    let wide = true;
    const resize = (to: boolean): void =>
      act(() => {
        wide = to;
        listeners.forEach((fn) => fn({ matches: to }));
      });

    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return wide;
      },
      addEventListener: (_type: string, fn: (event: { matches: boolean }) => void) => listeners.push(fn),
      removeEventListener: vi.fn(),
    }));
    serveWeeks();
    await mountFive();

    act(() => {
      stripNode().scrollLeft = 3 * PANE;
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    await waitFor(() => expect(pageKeys()).toEqual(['week:2026-08-31', 'week:2026-09-07', 'week:2026-09-14', 'week:2026-09-21', 'week:2026-09-28']));
    await settle(400);
    routerReplaceSpy.mockClear();

    resize(false);
    expect(document.querySelector('[data-mine-cal-strip]')).toBeNull();
    resize(true);
    await settle(400);

    expect(stripNode().scrollLeft).toBe(2 * PANE);
    expect(routerReplaceSpy).not.toHaveBeenCalled();
    expect(document.querySelector('[data-mine-cal-nav]')?.textContent).toContain('Week of 2026-09-14');
  });

  it('a reset (a visit to a week not mounted) reopens the strip on its seed, wherever the old strip had scrolled', async () => {
    serveWeeks();

    const view = render(<CalendarHost page={seedPage({ ...weekProps('2026-09-07'), url: '/mine' })} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

    act(() => {
      stripNode().scrollLeft = 4 * PANE;
      stripNode().dispatchEvent(new Event('scrollend'));
    });
    await settle(400);

    document.dispatchEvent(new CustomEvent('inertia:start', { detail: { visit: { only: [] } } }));
    view.rerender(<CalendarHost page={seedPage({ ...weekProps('2027-01-04'), url: '/mine' })} icon={icon} />);
    await waitFor(() => expect(pageKeys()).toHaveLength(5), { timeout: 4000 });

    expect(document.querySelector('[data-mine-cal-page="week:2027-01-04"]')?.getBoundingClientRect().left).toBe(0);
  });

  it('at 640px and under, week is one stacked page whose ‹ › visit — no strip, no loading', async () => {
    const fetching = serveWeeks();

    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<CalendarHost page={seedPage({ ...weekProps('2026-09-07'), url: '/mine' })} icon={icon} />);
    await settle(400);

    expect(document.querySelector('[data-mine-cal-strip]')).toBeNull();
    expect(pageKeys()).toEqual(['week:2026-09-07']);
    expect(fetching).not.toHaveBeenCalled();

    fireEvent.click(document.querySelector('[data-testid="mine-calendar-nav-next"]') as Element);
    expect(routerVisitSpy).toHaveBeenCalledWith(weekHref('2026-09-14'), { preserveState: true });
  });
});
