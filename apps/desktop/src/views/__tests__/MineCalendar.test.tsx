/**
 * 3d of `dev-docs/2026-09-23-desktop-board-views.md`: the calendar in month,
 * week and year, for a space and for My tasks — the web's Tier A grid, the
 * web's two drag engines and the web's day composer, each write one queued
 * command. The history hydration cases moved here from the retired
 * `Calendar.test.tsx`: the window is now this view's navigation.
 *
 * ⚠️ THE REAL ENGINES, DRIVEN BY POINTER EVENTS — `MineBoard.test.tsx`'s own
 * stubs for the three things jsdom has no layout for: boxes, the hit-test and
 * the frame.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

// A write refused by admission, and the projection's re-read held, while a test says so.
const { hold } = vi.hoisted(() => ({ hold: { refuse: null as string | null, gate: null as Promise<void> | null } }));
vi.mock('../../actions/commands', async (original) => {
  const real = await original<typeof import('../../actions/commands')>();
  return { ...real, createTaskActions: (...args: Parameters<typeof real.createTaskActions>) => {
    const actions = real.createTaskActions(...args);
    return { ...actions, execute: async (command: Parameters<typeof actions.execute>[0]) => {
      if (hold.refuse !== null && ['task.schedule', 'task.create', 'task.move'].includes(command.type)) throw new real.Refused(hold.refuse);
      return actions.execute(command);
    } };
  } };
});
vi.mock('../../screens/localProjection', async (original) => {
  const real = await original<typeof import('../../screens/localProjection')>();
  return { ...real, readLocal: async (...args: Parameters<typeof real.readLocal>) => { if (hold.gate) await hold.gate; return real.readLocal(...args); } };
});

// Counts the chip-drag engine's arming, so a mode can prove it never armed it.
const { armed } = vi.hoisted(() => ({ armed: { count: 0 } }));
vi.mock('../../../../../resources/js/web/app/mine/chipDrag', async (original) => {
  const real = await original<typeof import('../../../../../resources/js/web/app/mine/chipDrag')>();
  return { ...real, armChipDrag: (...args: Parameters<typeof real.armChipDrag>) => { armed.count += 1; return real.armChipDrag(...args); } };
});

import '../../../../../resources/js/web/drag/engine';
import { DesktopWork } from '../../screens/DesktopWork';
import { installDesktopContextMenu } from '../../chrome/contextMenu';
import { createHistoryHydrator } from '../../sync/history';
import { entries as queueEntries } from '@piju/core/store/queue';
import { knownHistoryRanges, readMark } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import { GALA, ME, world } from '@piju/core/view/__tests__/world';
import { listFirst, localDb, MY_BOARD, TODAY } from './fixture';
import { DEFAULT_REGION, publishRegion } from '../../region';
import { QUICK_ADD_HELD_FILES_MARK } from '../../chrome/quickAddPort';
import { forgetFlashes } from '../../../../../resources/js/web/chrome/flashStore';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

const BOXES = new WeakMap<Element, { top: number; height: number }>();
const realRect = Element.prototype.getBoundingClientRect;
let frames: FrameRequestCallback[] = [];
let under: Element | null = null;
type Enable = (options: { container: Element }) => void;
const tasksDrag = (window as unknown as { TasksDrag: { enable: Enable } }).TasksDrag;
let enable: MockInstance<Enable>;

beforeEach(() => {
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const { top, height } = BOXES.get(this) ?? { top: 0, height: 0 };
    return { top, bottom: top + height, height, left: 0, right: 200, width: this.hasAttribute('data-mine-arrange-layout') ? 1000 : 200, x: 0, y: top, toJSON: () => null } as DOMRect;
  };
  document.elementFromPoint = (() => under) as typeof document.elementFromPoint;
  enable = vi.spyOn(tasksDrag, 'enable');
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.classList.remove('tasks-dragging');
  under = null;
  hold.refuse = null;
  hold.gate = null;
  // A refused drop's toast lives in a module store; left over, its overlay-marked host covers the calendar keys of the next test.
  forgetFlashes();
});

const rail = (key: string): HTMLElement | null => document.querySelector(`[data-rail-link][data-nav-key="${key}"]`);
/** My tasks → Calendar: the web's rail has no Calendar row (`TasksNavigation::items()`), so neither does this one. */
async function openMyCalendar(): Promise<void> {
  fireEvent.click(rail('mine')!);
  fireEvent.click(await screen.findByTestId('view-switch-calendar'));
}
/** The panel starts closed until the reader opens it (2c01fb05). */
async function openArrange(): Promise<void> {
  // The remembered open state arrives with the saved mark: decide only once the panel is drawn, or a reader whose panel reopens by itself gets it toggled shut.
  await screen.findByTestId('mine-arrange-panel');
  if (document.querySelector('[data-testid="mine-arrange-panel"][data-open]')) return;
  fireEvent.click((await screen.findAllByRole('button', { name: 'Arrange tasks' }))[0]!);
}
const writes = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const day = (ymd: string): HTMLElement => document.querySelector(`[data-mine-cal-day="${ymd}"]`) as HTMLElement;
const onDay = (ymd: string): string[] =>
  [...day(ymd).querySelectorAll('[data-mine-cal-dayzone] [data-mine-cal-chip]')].map(node => node.textContent ?? '');
const chip = (id: number): HTMLElement => document.querySelector(`[data-mine-cal-chip][data-task-id="${id}"]:not([data-mine-cal-span])`) as HTMLElement;
const bar = (id: number): HTMLElement => document.querySelector(`[data-mine-cal-span][data-task-id="${id}"]`) as HTMLElement;

const GOOGLE_CHIP = { id: null, event_id: 'google-standup', title: 'Google standup', type: 'gcal',
  due: TODAY, start: TODAY, time: '09:00', minutes: 30, color: '#4285f4', context: 'Work', event_hidden: false,
  url: 'https://calendar.google.com/' };
function googleTransport(posts: WireRequest[] = []) {
  let hidden = false;
  return async (request: WireRequest): Promise<WireResponse> => {
    if (request.path === '/api/v1/calendar/chips') return { status: 200, headers: {}, body: { google: [{ ...GOOGLE_CHIP, event_hidden: hidden }], subscribed: [] } };
    if (request.path.startsWith('/api/v1/calendar/event?')) return { status: 200, headers: {}, body: { success: true, event: {
      id: 'google-standup', title: 'Google standup', when: 'Mon 9:00', calendar: 'Work', organizer: 'Ada Lovelace', attendee_count: 1,
      attendees: [{ name: 'Grace Hopper', email: 'grace@example.com', status: 'accepted' }] } } };
    if (request.path === '/api/v1/calendar/event/hide') { hidden = true; posts.push(request); return { status: 200, headers: {}, body: { success: true } }; }
    return { status: 404, headers: {}, body: null };
  };
}

it('adds online Google chips to My tasks calendar and opens their details', async () => {
  const db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online transport={googleTransport()} />);
  await openMyCalendar();
  await waitFor(() => expect(onDay(TODAY).some(text => text.includes('Google standup'))).toBe(true));
  fireEvent.click(document.querySelector('[data-event-id="google-standup"]')!);
  const dialog = await screen.findByRole('dialog', { name: 'Google standup' });
  expect(dialog.querySelector('[data-testid="desktop-google-event-when"]')?.textContent).toContain('Work');
  expect(dialog.querySelector('[data-testid="desktop-google-event-hide"]')?.textContent).toContain('Hide from the calendar');
  expect(dialog.querySelector('[data-testid="desktop-google-event-google"]')?.textContent).toContain('Open in Google Calendar');
  expect(dialog.querySelector('[data-testid="desktop-google-event-close"]')).toBeTruthy();
  // The read fills in what the chip does not carry: the organiser and the guests.
  await waitFor(() => expect(dialog.textContent).toContain('Ada Lovelace'));
  expect(dialog.textContent).toContain('Grace Hopper');
});

it('draws a Google chip from the month stored on this device on a week page while offline', async () => {
  // The Monday..Sunday week holding TODAY, read once online, then the same account offline.
  const db = await localDb();
  const first = render(<DesktopWork db={db} today={TODAY} online transport={googleTransport()} />);
  await openMyCalendar();
  await waitFor(() => expect(onDay(TODAY).some(text => text.includes('Google standup'))).toBe(true));
  first.unmount();
  expect(await db.get('select month from calendar_feed where month = ?', [TODAY.slice(0, 7)])).not.toBeNull();

  render(<DesktopWork db={db} today={TODAY} online={false} />);
  await openMyCalendar();
  await chooseMode('week');
  await waitFor(() => expect(onDay(TODAY).some(text => text.includes('Google standup'))).toBe(true));
});

it('offers the meeting menu on right-click of a Google chip and hides it', async () => {
  installDesktopContextMenu();
  const posts: WireRequest[] = [];
  render(<DesktopWork db={await localDb()} today={TODAY} online transport={googleTransport(posts)} />);
  await openMyCalendar();
  await waitFor(() => expect(document.querySelector('[data-event-id="google-standup"]')).toBeTruthy());
  fireEvent.contextMenu(document.querySelector('[data-event-id="google-standup"]')!);
  expect(screen.getByRole('menuitem', { name: /Open the meeting/i })).toBeTruthy();
  expect(screen.getByRole('menuitem', { name: /Open in Google Calendar/i })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: /Hide from the calendar/i }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]!.body).toEqual({ id: 'google-standup', hidden: true });
  await waitFor(() => expect(document.querySelector('[data-event-id="google-standup"]')?.getAttribute('data-event-hidden')).toBe('1'));
});

function pointer(type: string, x: number, y: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

async function openGalaCalendar(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  fireEvent.click(await screen.findByTestId('view-switch-calendar'));
  await screen.findByTestId('mine-calendar');
}

/** Choose a mode from the dropdown in the calendar tab. */
async function chooseMode(mode: 'year' | 'month' | 'week' | 'schedule'): Promise<void> {
  fireEvent.click(await screen.findByTestId('mine-calendar-modes-trigger'));
  fireEvent.click(await screen.findByTestId(`mine-calendar-modes-mode-link-${mode}`));
}

/** Opens the separate details picker. */
function openDetails(): void {
  if (!screen.queryByTestId('mine-calendar-details-panel')) fireEvent.click(screen.getByTestId('mine-calendar-details-trigger'));
}

describe('the calendar, reached from My tasks', () => {
  afterEach(() => publishRegion(DEFAULT_REGION));

  it("a Sunday-start reader's month → week keeps the month's own anchor, not Monday's", async () => {
    publishRegion({ weekStart: 'sunday', timeFormat: 'auto' });
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();

    expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('September 2026');
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('October 2026'));

    await chooseMode('week');
    // October's own anchor (its 1st, a Thursday) falls in the Sunday-start week of 27 Sep – 3 Oct.
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('27 Sep – 3 Oct 2026'));
  });

  it('opens My tasks as its calendar from its view switch, and remembers the view on this device', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    // The web's rail has no Calendar row; the primary rows are `TasksNavigation::items()`'s.
    expect([...document.querySelectorAll('[data-rail-link]')].map(link => link.getAttribute('data-nav-key')))
      .toEqual(['search', 'home', 'mine', 'notes', 'boards', 'plan']);
    // Focus, Habits and Trash are folded under the shut More group.
    expect(document.querySelector('[data-rail-group="more"]')).not.toBeNull();
    expect(rail('calendar')).toBeNull();
    await openMyCalendar();
    await openArrange();

    await screen.findByTestId('mine-calendar');
    expect(screen.getByTestId('view-switch-calendar').classList.contains('active')).toBe(true);
    // My tasks: what is assigned to the reader — the Gala running order on the 8th, Studio's approval undated.
    await waitFor(() => expect(onDay('2026-09-08')).toEqual([expect.stringContaining('Draft the running order')]));
    expect(onDay('2026-09-05')).toEqual([]);
    expect(document.querySelector('[data-mine-cal-undated]')?.textContent).toContain('Sign off the seating plan');
    await waitFor(async () => expect(JSON.parse(await readMark(db, 'mine_view') ?? '{}').mine).toBe('calendar'));
  });
});

describe('month, week and year', () => {
  it('draws a space\'s tasks on their days, a week of them, and a year of counts', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();
    await openArrange();

    expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('September 2026');
    // The words are the lang file's, not their keys.
    // ⚠️ THE TRIGGER READS THE FIXED "Details" WORD NOW, NOT THE MODE — decision
    // C, step 1: the mode moved to `MineCalendarModes`, which marks it current.
    expect(screen.getByTestId('mine-calendar-details-trigger').textContent).toContain('Details');
    expect(screen.getByTestId('mine-calendar-modes-mode-link-month').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('mine-calendar-nav-prev').getAttribute('aria-label')).toBe('Previous month');
    expect(screen.getByTestId('mine-calendar-day-2026-09-10-add').getAttribute('aria-label')).toBe('Add a task on 10/09/2026');
    expect(onDay('2026-09-03')).toEqual([expect.stringContaining('Send the caterer the final headcount')]);
    expect(onDay(TODAY)).toHaveLength(3);
    expect(document.querySelector('[data-mine-cal-undated]')?.textContent).toContain('Find a spare projector');
    // Today is always drawn now (decision D, §7 T) — inert, not a link, on
    // the month holding today.
    expect(screen.getByTestId('mine-calendar-nav-today').tagName).not.toBe('A');

    await chooseMode('week');
    await waitFor(() => expect(document.querySelector('[data-mine-cal-grid]')?.getAttribute('data-mine-cal-grid')).toBe('week'));
    expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('31 Aug – 6 Sep 2026');
    expect(onDay(TODAY)).toHaveLength(3);
    expect(day('2026-09-08')).toBeNull();
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(onDay('2026-09-08')).toEqual([expect.stringContaining('Draft the running order')]));

    await chooseMode('year');
    const cell = await screen.findByTestId('mine-year-grid-day-2026-09-05');
    expect(cell.getAttribute('aria-label')).toBe('05/09/2026 — 3 tasks');
    expect(screen.queryByTestId('mine-year-grid-scale')).toBeNull();
    expect(cell.getAttribute('href')).toContain('#cal:week:');
    expect(screen.getByTestId('mine-year-grid-day-2026-08-20').getAttribute('aria-label')).toBe('20/08/2026 — 1 task');
  });

  it('lays a dated range out as a bar and counts it on every day it covers', async () => {
    const db = await localDb();
    await db.run("update tasks set start_date = '2026-09-01' where tenant_id = ? and id = 1", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();

    await waitFor(() => expect(bar(1)).not.toBeNull());
    expect(onDay('2026-09-03')).toEqual([]);
    await chooseMode('year');
    expect((await screen.findByTestId('mine-year-grid-day-2026-09-02')).getAttribute('aria-label')).toBe('02/09/2026 — 1 task');
  });
});

// ── Step 1 of the toolbar-popovers plan (decision C/D) — the desktop twin of
// `CalendarHost.test.tsx`'s own identical block. ────────────────────────────

describe('MineCalendarModes sits directly in the slot; MineCalendarDetails is its own popover', () => {
  it('draws the modes control unconditionally and wraps the details picker with data-picker-anchor', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();

    expect(screen.getByTestId('mine-calendar-modes-trigger').closest('[data-mine-calendar-tab-slot]')).not.toBeNull();

    const wrapper = document.querySelector('[data-picker-anchor="tasks-calendar-details"]');

    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('[data-picker-toggle="tasks-calendar-details"]')).not.toBeNull();
  });

  it('is absent on a year — no chip carries a fact to switch, so no wrapper and no trigger are drawn at all', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();

    await chooseMode('year');

    expect(document.querySelector('[data-picker-anchor="tasks-calendar-details"]')).toBeNull();
    expect(screen.queryByTestId('mine-calendar-details-trigger')).toBeNull();
    expect(screen.getByTestId('mine-calendar-modes-trigger').closest('[data-mine-calendar-tab-slot]')).not.toBeNull();
  });

  it('isOn is false on the default prefs ([]), and true once a detail is shown', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();

    expect(screen.getByTestId('mine-calendar-details-trigger').style.backgroundColor).toBe('');

    openDetails();
    fireEvent.click(await screen.findByTestId('mine-calendar-details-choice-labels'));

    expect(screen.getByTestId('mine-calendar-details-trigger').style.backgroundColor).not.toBe('');
  });
});

describe('a drag is one queued task.schedule', () => {
  async function armed(): Promise<void> {
    await waitFor(() => expect(enable.mock.calls.some(([options]) => options.container.id === 'tasks-mine-calendar-scope')).toBe(true));
  }

  it('moves a chip to another day', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();
    await armed();

    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    const node = chip(1);
    const zone = screen.getByTestId('mine-calendar-day-2026-09-10-zone');
    BOXES.set(node, { top: 0, height: 20 });
    BOXES.set(zone, { top: 400, height: 40 });
    node.dispatchEvent(pointer('pointerdown', 10, 10));
    under = zone;
    node.dispatchEvent(pointer('pointermove', 10, 420));
    const booked = frames;
    frames = [];
    for (const fn of booked) fn(0);
    await act(async () => {
      node.dispatchEvent(pointer('pointerup', 10, 420));
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, due_date: '2026-09-10', base: { due_date: '2026-09-03' } }],
    ]));
    await waitFor(() => expect(onDay('2026-09-10')).toEqual([expect.stringContaining('Send the caterer the final headcount')]));
    expect(onDay('2026-09-03')).toEqual([]);
  });

  async function dragBar(db: Db, grip: 'body' | 'end', from: string, to: string): Promise<void> {
    await db.run("update tasks set start_date = '2026-09-01' where tenant_id = ? and id = 1", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();
    await armed();
    await waitFor(() => expect(bar(1)).not.toBeNull());
    const target = grip === 'end' ? bar(1).querySelector('[data-mine-cal-span-grip="end"]')! : bar(1);
    under = day(from);
    target.dispatchEvent(pointer('pointerdown', 10, 10));
    under = day(to);
    await act(async () => { target.dispatchEvent(pointer('pointermove', 60, 10)); });
    await act(async () => { bar(1).dispatchEvent(pointer('pointerup', 60, 10)); });
  }

  it('moves a bar by its body, both dates together', async () => {
    const db = await localDb();
    await dragBar(db, 'body', '2026-09-01', '2026-09-02');
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, start_date: '2026-09-02', due_date: '2026-09-04', base: { start_date: '2026-09-01', due_date: '2026-09-03' } }],
    ]));
  });

  it('keeps a bar in its lane while its end is dragged onto its start day', async () => {
    const db = await localDb();
    await db.run("update tasks set start_date = '2026-09-01' where tenant_id = ? and id = 1", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();
    await armed();
    await waitFor(() => expect(bar(1)).not.toBeNull());
    const grip = bar(1).querySelector('[data-mine-cal-span-grip="end"]')!;
    under = day('2026-09-03');
    grip.dispatchEvent(pointer('pointerdown', 10, 10));
    under = day('2026-09-01');
    await act(async () => { grip.dispatchEvent(pointer('pointermove', 60, 10)); });

    // Mid-drag: still a bar, one cell on the 1st, and no chip anywhere for it.
    expect(day('2026-09-01').querySelector('[data-mine-cal-span][data-task-id="1"]')?.getAttribute('data-due')).toBe('2026-09-01');
    expect(day('2026-09-02').querySelector('[data-mine-cal-span][data-task-id="1"]')).toBeNull();
    expect(chip(1)).toBeNull();
    await act(async () => { bar(1).dispatchEvent(pointer('pointerup', 60, 10)); });
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, start_date: '2026-09-01', due_date: '2026-09-01', base: { start_date: '2026-09-01', due_date: '2026-09-03' } }],
    ]));
  });

  it('says a refused move once — the engine\'s own toast', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaCalendar();
    await armed();
    hold.refuse = 'That day is closed.';

    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    const node = chip(1);
    const zone = screen.getByTestId('mine-calendar-day-2026-09-10-zone');
    BOXES.set(node, { top: 0, height: 20 });
    BOXES.set(zone, { top: 400, height: 40 });
    node.dispatchEvent(pointer('pointerdown', 10, 10));
    under = zone;
    node.dispatchEvent(pointer('pointermove', 10, 420));
    const booked = frames;
    frames = [];
    for (const fn of booked) fn(0);
    await act(async () => {
      node.dispatchEvent(pointer('pointerup', 10, 420));
      // The click a browser fires after the release — the engine swallows that one.
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    await waitFor(() => expect(screen.getAllByText('That day is closed.')).toHaveLength(1));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getAllByText('That day is closed.')).toHaveLength(1);
    expect(onDay('2026-09-03')).toEqual([expect.stringContaining('Send the caterer the final headcount')]);
    expect(await writes(db)).toEqual([]);
  });

  it('drags on My tasks with no personal board, and offers no + to land a new task on', async () => {
    const db = await world();
    await listFirst(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');
    await armed();
    expect(chip(6).getAttribute('data-can-edit')).toBe('1');
    expect(document.querySelector('[data-mine-cal-add]')).toBeNull();
    await db.close();
  });

  it('resizes a bar by its end grip, the due date alone', async () => {
    const db = await localDb();
    await dragBar(db, 'end', '2026-09-03', '2026-09-06');
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, start_date: '2026-09-01', due_date: '2026-09-06', base: { start_date: '2026-09-01', due_date: '2026-09-03' } }],
    ]));
  });
});

describe('a chip\'s ⋯', () => {
  it('opens the row menu of the task it names', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openGalaCalendar();
    fireEvent.click(chip(1).querySelector('[data-row-menu-for="1"]')!);
    expect(await screen.findByTestId(`mine-row-menu-${GALA}:1-panel`)).toBeTruthy();
  });
});

describe('each view\'s own toolbar', () => {
  it('a list that hides done work leaves the calendar\'s done work drawn', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
    await waitFor(() => expect(screen.queryByDisplayValue('Confirm the AV hire')).toBeNull());

    fireEvent.click(screen.getByTestId('view-switch-calendar'));
    await screen.findByTestId('mine-calendar');
    await waitFor(() => expect(onDay(TODAY).some(text => text.includes('Confirm the AV hire'))).toBe(true));
  });

  it('lands on today\'s window after another view, as a fresh /mine?view=calendar does', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('October 2026'));
    fireEvent.click(screen.getByTestId('view-switch-list'));
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('September 2026'));
  });
});

describe('a day\'s +', () => {
  it('queues task.create on the reader\'s own board, due that day', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');

    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', { space_id: MY_BOARD, title: 'Call the printer', due_date: '2026-09-10', client_token: expect.any(String) }],
    ]));
    await waitFor(() => expect(onDay('2026-09-10')).toEqual([expect.stringContaining('Call the printer')]));
  });

  it('an untouched space chip files where it says, even where My tasks\' own board is another', async () => {
    const db = await localDb();
    // A second marked board, lower id, in the other workspace: `personalBoard` is that one, the chip's first row is not.
    await db.run('create temp table old_personal as select * from spaces where tenant_id = 2 and id = 20');
    await db.run(`update old_personal set id = 5, name = 'Old personal', is_personal_mine = 1`);
    await db.run('insert into spaces select * from old_personal');
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');

    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    expect((await screen.findByTestId('mine-cal-quick-create-space')).textContent).toContain('My tasks');
    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', expect.objectContaining({ space_id: MY_BOARD, title: 'Call the printer' })],
    ]));
  });

  it('opens the popover with a date-only row and queues the description and priority, untimed', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');

    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    expect(screen.getByTestId('mine-cal-quick-create-clock').textContent).not.toContain(':');
    expect(screen.queryByTestId('mine-cal-quick-create-duration')).toBeNull();
    fireEvent.change(screen.getByTestId('mine-cal-quick-create-description'), { target: { value: 'Outline first' } });
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-priority-high'));
    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', expect.objectContaining({ space_id: MY_BOARD, title: 'Call the printer', due_date: '2026-09-10', description: 'Outline first', priority: 'high' })],
    ]));
    expect((await writes(db))[0][1]).not.toHaveProperty('due_time');
  });

  it('queues the `+` menu\'s repeat, label and assignee with the create, on the reader\'s own board', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');

    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-repeat'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-repeat-weekly'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-label'));
    // 902 is workspace-wide, so the reader's own board offers it beside its own.
    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-label-panel-row-902'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more-assignee'));
    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-people-panel-row-502'));
    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter', metaKey: true }); });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', expect.objectContaining({
        space_id: MY_BOARD, title: 'Call the printer', due_date: '2026-09-10',
        label_ids: [902], assigned_to: 502, repeat: { frequency: 'weekly', interval: 1 },
      })],
    ]));
  });

  it('holds a picked file for the created task (quick add\'s hold), from My tasks\' calendar', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} attachments={{ upload: vi.fn(), open: vi.fn() }} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');

    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    fireEvent.click(screen.getByTestId('mine-cal-quick-create-more'));
    fireEvent.click(await screen.findByTestId('mine-cal-quick-create-more-attachment'));
    fireEvent.change(document.querySelector('[data-testid="quick-create-file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'brief.pdf', { type: 'application/pdf' })] } });
    await screen.findByText('brief.pdf');
    fireEvent.change(field, { target: { value: 'Send the brief' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(async () => expect(await writes(db)).toEqual([['task.create', expect.objectContaining({ title: 'Send the brief' })]]));
    // Local until a pull adopts an id: only `quickCreateAdmitted()` at the call site puts the file in the hold.
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(JSON.stringify(['brief.pdf'])));
  });

  it('Escape closes it', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    fireEvent.keyDown(await screen.findByTestId('mine-cal-quick-create-field'), { key: 'Escape' });
    expect(screen.queryByTestId('mine-cal-quick-create')).toBeNull();
  });
});

describe('a refused create', () => {
  it('is said once, by the composer, which keeps what was typed', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-10-add'));
    hold.refuse = 'Not on a Thursday.';
    const field = await screen.findByTestId('mine-cal-quick-create-field');
    fireEvent.change(field, { target: { value: 'Call the printer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(() => expect(screen.getAllByText('Not on a Thursday.')).toHaveLength(1));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getAllByText('Not on a Thursday.')).toHaveLength(1);
    expect((screen.getByTestId('mine-cal-quick-create-field') as HTMLInputElement).value).toBe('Call the printer');
  });
});

describe('a refused board drop', () => {
  it('is said once — the card engine\'s own toast, not the desktop\'s too', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByTestId('view-switch-board'));
    await screen.findByTestId('mine-board');
    await waitFor(() => expect(enable.mock.calls.some(([options]) => options.container.id === 'tasks-board')).toBe(true));
    hold.refuse = 'That column is full.';

    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    const node = document.querySelector('[data-mine-board-column] [data-task-row][data-task-id="1"]') as HTMLElement;
    const last = screen.getByTestId(`mine-board-column-section:${GALA}:101`).querySelector('[data-tasks-dropzone]')!.lastElementChild as HTMLElement;
    BOXES.set(node, { top: 0, height: 40 });
    BOXES.set(last, { top: 400, height: 40 });
    node.dispatchEvent(pointer('pointerdown', 10, 10));
    under = last;
    node.dispatchEvent(pointer('pointermove', 10, 430));
    const booked = frames;
    frames = [];
    for (const fn of booked) fn(0);
    await act(async () => {
      node.dispatchEvent(pointer('pointerup', 10, 430));
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    await waitFor(() => expect(screen.getAllByText('That column is full.')).toHaveLength(1));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getAllByText('That column is full.')).toHaveLength(1);
  });
});

describe('remembered on this device', () => {
  it('keeps the mode and the details across a restart', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');
    await chooseMode('week');
    openDetails();
    fireEvent.click(await screen.findByTestId('mine-calendar-details-choice-labels'));

    await waitFor(async () => expect(JSON.parse(await readMark(db, 'mine_calendar') ?? '{}'))
      .toEqual({ calendar: { mode: 'week', details: ['labels'] } }));
    expect(document.querySelector('[data-mine-cal-scope]')?.getAttribute('data-details')).toBe('labels');

    view.unmount();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(document.querySelector('[data-mine-cal-grid]')?.getAttribute('data-mine-cal-grid')).toBe('week'));
    expect(document.querySelector('[data-mine-cal-scope]')?.getAttribute('data-details')).toBe('labels');
  });
});

describe('history, on the calendar\'s own navigation', () => {
  /** One old task of the reader's in Gala, due in March 2024 — what the history pull brings back. */
  const transport = (requests: number[]): Transport => async (request) => {
    requests.push(Number(request.headers['X-Tenant-Id']));
    const gala = Number(request.headers['X-Tenant-Id']) === GALA;
    return { status: 200, headers: { 'X-Tenant-Id': request.headers['X-Tenant-Id'] }, body: {
      cursor: 'history', more: false, reset: false, spaces: [], sections: [], labels: [],
      tasks: gala ? [{
        id: 50, space_id: 10, parent_task_id: null, title: 'Book the 2024 hall', description: null, client_token: null, type: 'task',
        assigned_to: ME, start_date: null, due_date: '2024-03-10', due_time: null, duration_minutes: null,
        reminder_offset_minutes: null, priority: 'medium', completed_at: '2024-03-10T10:00:00+00:00', updated_at: '2024-03-10T10:00:00+00:00',
      }] : [],
      links: gala ? [{ task_id: 50, space_id: 10, section_id: 100, rank: 'z', is_home: true, is_listed: true }] : [],
      tombstones: { space: [], section: [], task: [] },
    } };
  };

  async function toYear2024(): Promise<void> {
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');
    await chooseMode('year');
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-prev'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('2025'));
    fireEvent.click(screen.getByTestId('mine-calendar-nav-prev'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('2024'));
  }

  it('offers nothing to load inside retention, and says so offline outside it', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await screen.findByTestId('mine-calendar');
    expect(screen.queryByText(/Some history for these dates/)).toBeNull();

    await toYear2024();
    expect(await screen.findByText('Some history for these dates is not saved on this device. Go online to load it.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load history for these dates' })).toBeNull();
  });

  it('hydrates the window navigated into only on request, then draws what landed', async () => {
    const db = await localDb();
    const requests: number[] = [];
    render(<DesktopWork db={db} today={TODAY} online history={createHistoryHydrator(db, transport(requests), () => true)} />);
    await toYear2024();

    const load = await screen.findByRole('button', { name: 'Load history for these dates' });
    expect(requests).toEqual([]);
    fireEvent.click(load);

    await waitFor(async () => expect(await knownHistoryRanges(db, 1)).toEqual([{ from: '2024-01-01', to: '2024-12-31' }]));
    expect(requests.sort()).toEqual([1, 2]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Load history for these dates' })).toBeNull());
    // What landed is drawn: the year counts it, and its month shows it.
    await waitFor(() => expect(screen.getByTestId('mine-year-grid-day-2024-03-10').getAttribute('aria-label')).toBe('10/03/2024 — 1 task'));
    fireEvent.click(screen.getByTestId('mine-year-grid-month-link-2024-03'));
    await waitFor(() => expect(onDay('2024-03-10')).toEqual([expect.stringContaining('Book the 2024 hall')]));
  });

  it('never offers the window just left while the next one is still being read', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online history={createHistoryHydrator(db, transport([]), () => true)} />);
    await toYear2024();
    await screen.findByRole('button', { name: 'Load history for these dates' });

    let release!: () => void;
    hold.gate = new Promise<void>(resolve => { release = resolve; });
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('2025'));
    // The kept read is 2024's: it may not stand for 2025, nor load 2024 from it.
    expect(screen.queryByRole('button', { name: 'Load history for these dates' })).toBeNull();
    hold.gate = null;
    release();
    expect(await screen.findByRole('button', { name: 'Load history for these dates' })).toBeTruthy();
    expect(await knownHistoryRanges(db, 1)).toEqual([]);
  });
});


describe('desktop calendar catch-up', () => {
  it('uses calendar keys and guards typing, draws continuous months and week add rows/grips', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openGalaCalendar();
    expect(document.querySelector('[data-mine-cal-banner]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-page="month:2026-09"]')).not.toBeNull();
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.keyDown(document.body, { key: 'w' });
    await waitFor(() => expect(document.querySelector('[data-mine-cal-grid="week"]')).not.toBeNull());
    expect(document.querySelector('[data-mine-cal-strip]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-addrow]')).not.toBeNull();
    expect(document.querySelector('[data-mine-cal-span-grip]')).not.toBeNull();
    const input = document.createElement('input'); document.body.append(input); input.focus();
    fireEvent.keyDown(input, { key: 'y' });
    expect(document.querySelector('[data-mine-cal-grid="week"]')).not.toBeNull();
    input.remove();
  });

  it('remembers Arrange grouping separately from mode and details', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await openArrange();
    fireEvent.click(await screen.findByTestId('mine-arrange-panel-group-priority'));
    await waitFor(async () => expect(JSON.parse(await readMark(db, 'calendar_arrange') ?? '{}').group).toBe('priority'));
    view.unmount();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await openArrange();
    expect((await screen.findByTestId('mine-arrange-panel-group-priority')).hasAttribute('data-active')).toBe(true);
  });
});

describe('the Agenda list (schedule)', () => {
  it('lists a block and a Google chip beside the tasks, arms no drag, draws no Arrange, and right-click completes', async () => {
    installDesktopContextMenu();
    const db = await localDb();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (?, 70, null, 'Deep work', ?, '10:00', 60)`, [GALA, TODAY]);
    render(<DesktopWork db={db} today={TODAY} online transport={googleTransport()} />);
    await openMyCalendar();
    await screen.findByTestId('mine-arrange-panel');
    armed.count = 0;
    await chooseMode('schedule');
    const listed = (): string => document.querySelector(`[data-mine-cal-page^="schedule:"] [data-mine-cal-day="${TODAY}"]`)?.textContent ?? '';
    await waitFor(() => expect(listed()).toContain('Google standup'));
    expect(listed()).toContain('Deep work');
    // A month heading, and the month's rows are the list's, not a grid's.
    expect(document.querySelector('[data-mine-sched-heading]')?.textContent).toBe('September 2026');
    expect(document.querySelector('[data-mine-cal-grid]')).toBeNull();
    expect(screen.queryByTestId('mine-arrange-panel')).toBeNull();
    expect(armed.count).toBe(0);

    const task = await waitFor(() => { const node = document.querySelector('[data-mine-cal-page^="schedule:"] [data-mine-cal-chip][data-task-id]'); expect(node).toBeTruthy(); return node as HTMLElement; });
    fireEvent.contextMenu(task);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark complete' }));
    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toContain('task.complete'));
  });

  it('opens a Google row in the event dialog on a tap', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online transport={googleTransport()} />);
    await openMyCalendar();
    await chooseMode('schedule');
    const row = await waitFor(() => { const node = document.querySelector('[data-mine-cal-page^="schedule:"] [data-event-id="google-standup"]'); expect(node).toBeTruthy(); return node as HTMLElement; });
    fireEvent.click(row);
    expect(await screen.findByRole('dialog', { name: 'Google standup' })).toBeTruthy();
  });

  it("opens the meeting menu from a Google row's ⋯, in the list and in the month grid", async () => {
    installDesktopContextMenu();
    render(<DesktopWork db={await localDb()} today={TODAY} online transport={googleTransport()} />);
    await openMyCalendar();
    const dots = (): HTMLElement => document.querySelector('[data-row-menu-for="google-standup"]') as HTMLElement;
    await waitFor(() => expect(dots()).toBeTruthy());
    fireEvent.click(dots());
    expect(await screen.findByRole('menuitem', { name: /Open the meeting/i })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await chooseMode('schedule');
    await waitFor(() => expect(document.querySelector('[data-mine-cal-page^="schedule:"] [data-row-menu-for="google-standup"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-mine-cal-page^="schedule:"] [data-row-menu-for="google-standup"]')!);
    expect(await screen.findByRole('menuitem', { name: /Open the meeting/i })).toBeTruthy();
  });

  it('gives a listed block the block menu on right-click, and its Mark done queues block.complete', async () => {
    installDesktopContextMenu();
    const db = await localDb();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (?, 70, null, 'Deep work', ?, '10:00', 60)`, [GALA, TODAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await chooseMode('schedule');
    const block = await waitFor(() => { const node = document.querySelector('[data-mine-cal-page^="schedule:"] [data-mine-cal-chip][data-block-id="70"]'); expect(node).toBeTruthy(); return node as HTMLElement; });
    fireEvent.contextMenu(block);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark done' }));
    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toContain('block.complete'));
  });

  it("`t` scrolls the list to today even while today's month is on screen", async () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    const db = await localDb();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (?, 70, null, 'Deep work', ?, '10:00', 60)`, [GALA, TODAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();
    await chooseMode('schedule');
    await waitFor(() => expect(document.querySelector(`[data-mine-cal-page^="schedule:"] [data-mine-cal-day="${TODAY}"]`)).toBeTruthy());
    scrollBy.mockClear();
    fireEvent.keyDown(document.body, { key: 't' });
    expect(scrollBy).toHaveBeenCalled();
    scrollBy.mockRestore();
  });
});
