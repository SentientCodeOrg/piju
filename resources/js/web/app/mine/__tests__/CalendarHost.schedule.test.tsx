/**
 * `CalendarHost` on `cal=schedule` — the Agenda list, driven through the REAL
 * host (`dev-docs/2026-09-29-calendar-agenda-list.md` §6, §10 new 6 and 7).
 *
 * ⚠️ WIRING, NOT HELPERS. Every test mounts `CalendarHost` and reads the DOM
 * it drew: delete the `schedule` body arm, the `canStep` option, the
 * `scrollToScheduleDay` calls, `onOpenBlock` or the `a` key and one of them
 * goes red. `chipDrag.ts`/`spanDrag.ts` are mocked at their `arm*` boundary
 * (as `CalendarHost.test.tsx` does) to prove the list arms none; `web/menu/
 * row.ts` is loaded REAL for the right-click, so a menu that opens is the
 * product's, not a stand-in.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, routerReplaceSpy, armMineChipDragSpy, armMineSpanDragSpy, openDrawerSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  routerReplaceSpy: vi.fn(),
  armMineChipDragSpy: vi.fn<typeof import('../chipDrag').armMineChipDrag>(async () => undefined),
  armMineSpanDragSpy: vi.fn<typeof import('../spanDrag').armMineSpanDrag>(() => () => undefined),
  openDrawerSpy: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisitSpy, replace: routerReplaceSpy },
  usePage: () => ({ version: 'v1', props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));
vi.mock('../chipDrag', async (importOriginal) => ({ ...(await importOriginal<typeof import('../chipDrag')>()), armMineChipDrag: armMineChipDragSpy }));
vi.mock('../spanDrag', async (importOriginal) => ({ ...(await importOriginal<typeof import('../spanDrag')>()), armMineSpanDrag: armMineSpanDragSpy }));
vi.mock('../../../seams', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../seams')>()), openDrawer: openDrawerSpy }));

vi.mock('../../../drag/engine', () => ({}));

import menuSource from '../../../menu/row.ts?raw';
import overlayInertSource from '../../../chrome/overlayInert.ts?raw';
import { browserScript, preludeOf } from '../../../../../../tests/js/helpers/typescript.mjs';
import { CalendarHost } from '../CalendarHost';
import { calendarWindowKey, useCalendarPages, type CalendarPageProps } from '../calendarPages';
import type { MineCalendarChip, MineCalendarChrome } from '../props';

function chip(over: Partial<MineCalendarChip> & { id: number | null; title: string; due: string | null }): MineCalendarChip {
  return { can_edit: true, ...over };
}

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden />;

const shiftMonth = (ym: string, by: number): string => {
  const [y, m] = ym.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const href = (ym: string): string => `/mine?view=calendar&cal=schedule&month=${ym}`;

const WORDS = { empty: 'Nothing scheduled this month.', quiet: 'Nothing for three months', allDay: 'All day' };

function chromeFor(ym: string, here = false): MineCalendarChrome {
  return {
    details: {
      label: 'Agenda',
      icon: 'fas fa-bars-staggered',
      windowTitle: 'View',
      title: 'Details',
      modes: [
        { key: 'month', icon: 'fas fa-calendar-days', label: 'Month', href: '/mine?view=calendar&cal=month&month=2026-09', current: false },
        { key: 'day', icon: 'fas fa-sun', label: 'Day', href: '/mine?view=calendar&cal=day&day=2026-09-10', current: false },
        { key: 'schedule', icon: 'fas fa-bars-staggered', label: 'Agenda', href: href(ym), current: true },
      ],
      choices: [{ key: 'due', label: 'Due date' }],
      everyone: null,
    },
    nav: {
      label: new Date(`${ym}-01T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      previous: { href: href(shiftMonth(ym, -1)), label: 'Previous month' },
      next: { href: href(shiftMonth(ym, 1)), label: 'Next month' },
      today: { href: href('2026-09'), label: 'Today' },
      here,
      hint: null,
      span: null,
    },
    grid: { openDay: 'Open :date', addTaskOn: 'Add a task on :date', noDueDate: 'No due date', undatedDropHint: 'Drop here', googleEvent: 'Google Calendar event' },
    scheduleWords: WORDS,
    plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
  } as MineCalendarChrome;
}

/** One Agenda page as `calendarPageOnly` answers it. */
function scheduleProps(ym: string, days: Record<string, MineCalendarChip[]> = {}, here = false): CalendarPageProps {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();

  return {
    calendar: { mode: 'schedule', anchor: `${ym}-01T00:00:00+00:00`, gridStart: `${ym}-01`, gridEnd: `${ym}-${last}`, span: 30, now: '2026-09-10T09:00:00+00:00', firstDay: 1 },
    scheduleByDate: days,
    people: [],
    labels: [],
    spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true }],
    calendarChrome: chromeFor(ym, here),
    truncatedNote: null,
  } as unknown as CalendarPageProps;
}

const KEYS = ['calendar', 'scheduleByDate', 'people', 'labels', 'spaces', 'calendarChrome', 'truncatedNote', 'timeBlocks'];

function seed(days: Record<string, MineCalendarChip[]>, over: Record<string, unknown> = {}) {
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
    fetchMoreOnly: ['calendar', 'scheduleByDate'],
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
    ...scheduleProps('2026-09', days, true),
    ...over,
  } as unknown as React.ComponentProps<typeof CalendarHost>['page'];
}

function inertia(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'X-Inertia': 'true', 'Content-Type': 'application/json' } });
}

/** Answers each page fetch with that month, from `months` or empty. */
function serve(months: Record<string, Record<string, MineCalendarChip[]>> = {}) {
  const fetching = vi.fn(async (url: string, _init?: RequestInit) => {
    const ym = new URL(url, 'http://localhost').searchParams.get('month') ?? '';

    return inertia({ component: 'App/Mine', props: scheduleProps(ym, months[ym] ?? {}) });
  });

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

const pageKeys = (): string[] => Array.from(document.querySelectorAll('[data-mine-cal-page]')).map((node) => node.getAttribute('data-mine-cal-page') ?? '');
const requested = (fetching: ReturnType<typeof serve>): string[] => fetching.mock.calls.map((call) => new URL(String(call[0]), 'http://localhost').searchParams.get('month') ?? '');

// ── A fake layout: every day row 100px, stacked in DOM order, minus scrollY ──

let scrollY = 0;

function box(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

/** Pages stack in DOM order, each `max(rows, 1)` rows of 100px (an empty page is its heading); a row sits at its page's top plus its index. */
function pageTops(): Map<Element, number> {
  const tops = new Map<Element, number>();
  let at = 0;

  for (const page of Array.from(document.querySelectorAll('[data-mine-cal-page]'))) {
    tops.set(page, at - scrollY);
    at += Math.max(page.querySelectorAll('[data-mine-cal-day]').length, 1) * 100;
  }

  return tops;
}

function fakeLayout(this: Element): DOMRect {
  if (this.hasAttribute('data-mine-cal-day')) {
    const page = this.closest('[data-mine-cal-page]') as Element;
    const top = (pageTops().get(page) ?? 0) + Array.from(page.querySelectorAll('[data-mine-cal-day]')).indexOf(this) * 100;

    return box(top, top + 100);
  }

  if (this.hasAttribute('data-mine-cal-page')) {
    const top = pageTops().get(this) ?? 0;

    return box(top, top + Math.max(this.querySelectorAll('[data-mine-cal-day]').length, 1) * 100);
  }

  return box(0, 0);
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
  vi.stubGlobal('fetch', vi.fn(async () => inertia({ component: 'App/Mine', props: scheduleProps('2026-10') })));
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  delete (window as unknown as Record<string, unknown>).TasksMenu;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

const TODAY_ROWS = {
  '2026-09-03': [chip({ id: 501, title: 'Earlier', due: '2026-09-03' })],
  '2026-09-10': [chip({ id: 502, title: 'Ship the report', due: '2026-09-10', priority: 'high' })],
  '2026-09-21': [chip({ id: 503, title: 'Later', due: '2026-09-21' })],
};

describe('the schedule window key and the visible page', () => {
  it('keys a schedule window schedule:Y-m, like month', () => {
    expect(calendarWindowKey(scheduleProps('2026-09').calendar)).toBe('schedule:2026-09');
  });

  it('names the page that holds the row at the top of the viewport (no boundary week: the row\'s own page)', async () => {
    serve({ '2026-10': { '2026-10-05': [chip({ id: 601, title: 'Oct thing', due: '2026-10-05' })] } });
    render(<CalendarHost page={seed({ '2026-09-29': [chip({ id: 600, title: 'Sep thing', due: '2026-09-29' })] })} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('schedule:2026-10'));

    // Rows: 09-29 (index 0), 10-05 (index 1). September's box still reaches the top by 10px,
    // but its row is above the fold: the row at the top is October's, and so is the page.
    act(() => {
      scrollY = 90;
      window.dispatchEvent(new Event('scroll'));
    });

    await waitFor(() => expect(routerReplaceSpy).toHaveBeenCalledWith({ url: href('2026-10'), preserveState: true, preserveScroll: true }));
  });
});

describe('the store stops an edge without failing', () => {
  function Probe(props: { canStep: (direction: -1 | 1) => boolean; onSteps: (direction: number) => void }): React.ReactElement {
    const [seedProps] = React.useState(() => scheduleProps('2026-09'));
    const store = useCalendarPages<CalendarPageProps>({
      seed: seedProps,
      resetKey: 'x',
      enabled: true,
      canStep: (_page, direction) => props.canStep(direction),
      step: async (from, direction) => {
        props.onSteps(direction);

        const ym = shiftMonth(from.key.slice(9), direction);

        return { href: href(ym), props: scheduleProps(ym) };
      },
    });

    return (
      <div data-failed={String(store.failed)}>
        {store.pages.map((one) => (
          <div key={one.key} data-mine-cal-page={one.key}>
            {one.key}
          </div>
        ))}
      </div>
    );
  }

  it('canStep false at the end skips that edge only — the other edge still loads and failed stays false', async () => {
    const steps: number[] = [];

    const { container } = render(<Probe canStep={(direction) => direction !== 1} onSteps={(direction) => steps.push(direction)} />);

    await waitFor(() => expect(container.textContent).toBe('schedule:2026-06schedule:2026-07schedule:2026-08schedule:2026-09'), { timeout: 3000 });

    expect(steps.every((direction) => direction === -1)).toBe(true);
    expect(container.querySelector('[data-failed]')?.getAttribute('data-failed')).toBe('false');
  });

  it('absent canStep keeps today\'s behaviour: both edges load', async () => {
    const steps = new Set<number>();

    render(<Probe canStep={() => true} onSteps={(direction) => steps.add(direction)} />);

    await waitFor(() => expect([...steps].sort()).toEqual([-1, 1]), { timeout: 3000 });
  });
});

describe('the body arm — the Agenda list inside #tasks-mine-calendar-scope', () => {
  it('mounts the list in the scope, under the month heading, and arms no drag engine', () => {
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    expect(document.querySelector('#tasks-mine-calendar-scope [data-mine-cal-page="schedule:2026-09"] [data-mine-cal-day="2026-09-10"]')).not.toBeNull();
    expect(screen.getAllByRole('heading', { name: 'September 2026' }).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-mine-cal-grid]')).toBeNull();
    expect(armMineChipDragSpy).not.toHaveBeenCalled();
    expect(armMineSpanDragSpy).not.toHaveBeenCalled();
  });

  it('draws the empty-month sentence under a month with no rows', async () => {
    serve();
    render(<CalendarHost page={seed({})} icon={icon} />);

    expect(screen.getByText(WORDS.empty)).toBeTruthy();
  });

  it('a is the Agenda key: it posts the mode and visits the schedule href', async () => {
    const fetching = serve();

    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);
    fetching.mockClear();

    fireEvent.keyDown(document, { key: 'a' });

    await act(async () => {
      await Promise.resolve();
    });

    const post = fetching.mock.calls.find((call) => call[0] === '/preferences/calendar') as [string, RequestInit];

    expect(JSON.parse(String(post[1].body))).toEqual({ mode: 'schedule', span: 30 });
    expect(routerVisitSpy).toHaveBeenCalledWith(href('2026-09'), { preserveState: true });
  });

  it('opens at today\'s row, and t / Today scrolls back to it — even where the nav says this month is current', () => {
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    // Rows: 09-03 (0), 09-10 (1), 09-21 (2) — today's is the second: 100px down.
    expect(scrollY).toBe(100);

    act(() => {
      scrollY = 500;
    });
    fireEvent.keyDown(document, { key: 't' });

    expect(routerVisitSpy).not.toHaveBeenCalled();
    expect(scrollY).toBe(100);
  });

  it('scrolls to the first row after today when today itself has none', () => {
    serve();
    render(<CalendarHost page={seed({ '2026-09-03': TODAY_ROWS['2026-09-03'], '2026-09-21': TODAY_ROWS['2026-09-21'] })} icon={icon} />);

    expect(scrollY).toBe(100);
  });

  it('three empty months at an edge draw the quiet row and load no further there — the reader at the end asks for no fourth', async () => {
    const fetching = serve({
      '2026-08': { '2026-08-20': [chip({ id: 700, title: 'August', due: '2026-08-20' })] },
      '2026-07': { '2026-07-20': [chip({ id: 701, title: 'July', due: '2026-07-20' })] },
      '2026-06': { '2026-06-20': [chip({ id: 702, title: 'June', due: '2026-06-20' })] },
    });

    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toEqual(['schedule:2026-06', 'schedule:2026-07', 'schedule:2026-08', 'schedule:2026-09', 'schedule:2026-10', 'schedule:2026-11', 'schedule:2026-12']), { timeout: 4000 });

    // Oct, Nov and Dec are empty: the end says so, and the start (June, July, August) does not.
    expect(screen.getAllByText(WORDS.quiet)).toHaveLength(1);

    // The reader arrives at November — near the end, where a store with no rule would ask for January.
    act(() => {
      scrollY = 700;
      window.dispatchEvent(new Event('scroll'));
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));

    expect(requested(fetching)).not.toContain('2027-01');
    expect(screen.queryByTestId('mine-calendar-retry')).toBeNull();
  }, 15000);
});

describe('a row is the grid\'s chip: tap opens the drawer, right-click the row menu', () => {
  it('a tap on a task row opens the task drawer', () => {
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-task-id="502"]') as Element);

    expect(openDrawerSpy).toHaveBeenCalledWith(502);
  });

  it('the ⋯ opens that task\'s row menu', () => {
    const openMenu = vi.fn();

    (window as unknown as Record<string, unknown>).TasksMenu = { openMenu };
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    fireEvent.click(document.querySelector('[data-row-menu-for="502"]') as Element);

    expect(openMenu).toHaveBeenCalledTimes(1);
    expect((openMenu.mock.calls[0][0] as Element).getAttribute('data-task-id')).toBe('502');
  });

  function loadMenu(): void {
    const host = {
      clearTimeout: window.clearTimeout.bind(window),
      setTimeout: window.setTimeout.bind(window),
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener: vi.fn(),
      alert: vi.fn(),
      location: { href: '' },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      TasksBlockRepeat: { ask: vi.fn() },
      document,
    };

    new Function('window', 'document', preludeOf(overlayInertSource, ['closeOverlayAround', 'OVERLAY_ROOTS']) + browserScript(menuSource))(host, document);
  }

  const menuActions = (): string[] => Array.from(document.querySelectorAll('[data-menu-action]')).map((el) => el.getAttribute('data-menu-action') ?? '');

  it('a real right-click on a task row opens the task\'s menu, whose first offer to finish it is Complete', () => {
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);
    loadMenu();

    fireEvent.contextMenu(document.querySelector('[data-mine-cal-chip][data-task-id="502"]') as Element, { clientX: 10, clientY: 10 });

    expect(menuActions()).toContain('complete');
  });

  it('D13: Complete in that menu posts the completion for the task', async () => {
    const fetching = serve();

    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);
    loadMenu();
    fireEvent.contextMenu(document.querySelector('[data-mine-cal-chip][data-task-id="502"]') as Element, { clientX: 10, clientY: 10 });
    fetching.mockClear();
    fireEvent.click(document.querySelector('[data-menu-action="complete"]') as Element);

    await waitFor(() => expect(fetching.mock.calls.some((call) => String(call[0]).includes('/items/502/complete'))).toBe(true));
  });

  it('a real right-click on a time block opens the block menu — the host stamps data-today-row and the series on list chips too', () => {
    serve();
    render(
      <CalendarHost
        page={seed({
          '2026-09-10': [
            chip({ id: null, type: 'time_block', title: 'Draft the memo', due: '2026-09-10', block_id: 88, recurrence: { id: 501, frequency: 'weekly', interval: 1, weekdays: 'MO', ends_on: null } } as Partial<MineCalendarChip> & { id: null; title: string; due: string }),
          ],
        })}
        icon={icon}
      />
    );
    loadMenu();

    const block = document.querySelector('[data-mine-cal-chip][data-block-id="88"]') as HTMLElement;

    expect(block.hasAttribute('data-today-row')).toBe(true);
    fireEvent.contextMenu(block, { clientX: 10, clientY: 10 });

    expect(menuActions()).toContain('block-recur-edit');
  });

  it('a press on a block that names a task visits the wire chip\'s open_url', () => {
    serve();
    render(
      <CalendarHost
        page={seed({
          '2026-09-10': [chip({ id: null, type: 'time_block', title: 'Draft the memo', due: '2026-09-10', block_id: 88, block_task: 42, open_url: '/tasks/42' } as Partial<MineCalendarChip> & { id: null; title: string; due: string })],
        })}
        icon={icon}
      />
    );

    fireEvent.click(document.querySelector('[data-mine-cal-chip][data-block-id="88"]') as Element);

    expect(routerVisitSpy).toHaveBeenCalledWith('/tasks/42');
  });

  it('a press on a meeting opens the shared event dialog store', async () => {
    serve();
    render(<CalendarHost page={seed({ '2026-09-10': [chip({ id: null, type: 'gcal', title: 'Standup', due: '2026-09-10', time: '09:30', event_id: 'evt-1', context: 'Work' })] })} icon={icon} />);

    const { readShowingEvent, forgetEventDetail } = await import('../../../chrome/eventDetailStore');

    fireEvent.click(document.querySelector('[data-event-id="evt-1"]') as Element);

    expect(readShowingEvent()).toBe('evt-1');
    forgetEventDetail();
  });
});

describe('a range that began before the row', () => {
  it('draws in the all-day section with its dates, never as a timed row at its deadline', () => {
    serve();
    render(
      <CalendarHost
        page={seed({
          '2026-09-01': [chip({ id: 510, title: 'Ends on the 1st', due: '2026-09-01', start: '2026-08-28', time: '17:00', minutes: 30 })],
        })}
        icon={icon}
      />
    );

    const when = Array.from(document.querySelectorAll('[data-mine-cal-day="2026-09-01"] [data-mine-sched-when]'));

    expect(when.map((node) => [node.getAttribute('data-mine-sched-when'), Array.from(node.querySelectorAll('[data-mine-sched-line]')).map((line) => line.textContent).join('|')])).toEqual([['range', '28 Aug|– 1 Sep']]);
  });

  it('a task still running today also stands at today\'s row', () => {
    serve();
    render(<CalendarHost page={seed({ '2026-09-08': [chip({ id: 511, title: 'Launch', due: '2026-09-12', start: '2026-09-08' })] })} icon={icon} />);

    expect(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-task-id="511"]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-day="2026-09-08"] [data-task-id="511"]')).not.toBeNull();
  });
});

describe('phase-2 review fixes', () => {
  const RUNNING = { '2026-09-08': [chip({ id: 511, title: 'Launch', due: '2026-09-12', start: '2026-09-08' })] };

  it('M1: the ⋯ on today\'s repeat of a running task opens the menu on TODAY\'s row, not the earlier one', () => {
    const openMenu = vi.fn();

    (window as unknown as Record<string, unknown>).TasksMenu = { openMenu };
    serve();
    render(<CalendarHost page={seed(RUNNING)} icon={icon} />);

    fireEvent.click(document.querySelector('[data-mine-cal-day="2026-09-10"] [data-row-menu-for="511"]') as Element);

    expect(openMenu).toHaveBeenCalledTimes(1);
    expect((openMenu.mock.calls[0][0] as Element).closest('[data-mine-cal-day]')?.getAttribute('data-mine-cal-day')).toBe('2026-09-10');
  });

  it('L6: the ⋯ on a meeting opens the meeting menu on that chip', () => {
    const openEventMenu = vi.fn();

    (window as unknown as Record<string, unknown>).TasksMenu = { openEventMenu };
    serve();
    render(<CalendarHost page={seed({ '2026-09-10': [chip({ id: null, type: 'gcal', title: 'Standup', due: '2026-09-10', time: '09:30', event_id: 'evt-1', context: 'Work' })] })} icon={icon} />);

    fireEvent.click(document.querySelector('[data-row-menu-for="evt-1"]') as Element);

    expect(openEventMenu).toHaveBeenCalledTimes(1);
    expect((openEventMenu.mock.calls[0][0] as Element).getAttribute('data-event-id')).toBe('evt-1');
  });

  it('M2: an engine armed on the scope node (as a month left it) cannot start a drag on a list chip', async () => {
    const enable = vi.fn();
    const { armMineChipDrag } = await vi.importActual<typeof import('../chipDrag')>('../chipDrag');

    (window as unknown as Record<string, unknown>).TasksDrag = { enable };
    serve();
    render(<CalendarHost page={seed(TODAY_ROWS)} icon={icon} />);

    await armMineChipDrag(document.querySelector('#tasks-mine-calendar-scope') as Element, { onChipMoved: vi.fn(), onChipRefused: vi.fn() } as never);

    const options = enable.mock.calls[0][0] as { canStart(item: Element): boolean };

    expect(options.canStart(document.querySelector('[data-mine-cal-chip][data-task-id="502"]') as Element)).toBe(false);
    delete (window as unknown as Record<string, unknown>).TasksDrag;
  });

  it('M3: an empty month at the top of the viewport is the current page (URL and label), not the next one', async () => {
    serve({ '2026-11': { '2026-11-05': [chip({ id: 610, title: 'Nov thing', due: '2026-11-05' })] } });
    render(<CalendarHost page={seed({}, scheduleProps('2026-10'))} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('schedule:2026-11'));
    routerReplaceSpy.mockClear();

    act(() => {
      // Every empty page is 100px tall: put October's heading at the top.
      scrollY = pageKeys().indexOf('schedule:2026-10') * 100 + 10;
      window.dispatchEvent(new Event('scroll'));
    });

    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));

    // October is the page the URL already names; the bug replaced it with November's.
    expect(routerReplaceSpy).not.toHaveBeenCalledWith(expect.objectContaining({ url: href('2026-11') }));
  });

  it('M4: › from August into today\'s month lands on September\'s top, not on today\'s row', async () => {
    serve({ '2026-09': TODAY_ROWS });
    render(<CalendarHost page={seed({ '2026-08-20': [chip({ id: 700, title: 'August', due: '2026-08-20' })] }, scheduleProps('2026-08'))} icon={icon} />);

    await waitFor(() => expect(pageKeys()).toContain('schedule:2026-09'));
    act(() => {
      scrollY = 0;
    });

    fireEvent.keyDown(document, { key: 'j' });

    // September's page starts after August's single row (100px): its top, and today's row is the 2nd of three (200px).
    expect(scrollY).toBe(100);
  });

  it('L3: one quiet note when both edges stand over the same empty run', async () => {
    serve();
    render(<CalendarHost page={seed({})} icon={icon} />);

    await waitFor(() => expect(pageKeys().length).toBeGreaterThanOrEqual(3), { timeout: 4000 });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));

    expect(screen.getAllByText(WORDS.quiet)).toHaveLength(1);
  }, 10000);
});
