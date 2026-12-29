/**
 * S1a of `dev-docs/2026-09-25-desktop-os-integration.md`: the Mac's own
 * calendars, drawn read-only beside the tasks — My tasks' month, week, day
 * and days, and Home's Today — as the ics chip, held in memory only. Rust's
 * EventKit side is stubbed at `invoke`; its mapping is `calendars.rs`'s tests.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalEvent } from '../../chrome/localEvents';

const tauri = vi.hoisted(() => ({
  calls: [] as [string, Record<string, unknown> | undefined][],
  events: [] as unknown[],
  heard: new Map<string, Set<() => void>>(),
}));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    tauri.calls.push([command, args]);
    if (command === 'local_pick') return { on: true, ids: ['cal-home'] };
    if (command === 'local_events') return tauri.events;
    return undefined;
  }),
}));
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: vi.fn(async (name: string, handler: () => void) => {
    const set = tauri.heard.get(name) ?? new Set();
    set.add(handler);
    tauri.heard.set(name, set);
    return () => { set.delete(handler); };
  }),
}));

import '../../../../../resources/js/web/drag/engine';
import { DesktopWork } from '../../screens/DesktopWork';
import { forgetPick, loadPick, savePick, todayItems } from '../../chrome/localEvents';
import type { Db } from '@piju/core/store/db';
import { localDb, TODAY } from './fixture';
import { GALA, ME } from '@piju/core/view/__tests__/world';

const event = (over: Partial<LocalEvent>): LocalEvent => ({
  eventId: 'mac:X', title: 'Event', start: '2026-09-08', due: '2026-09-08', time: null, minutes: null, allDay: false,
  color: '#ff9500', location: null, notes: null, calendar: 'Home', ...over,
});
// Rust's order is EventKit's, which is none: the projections sort.
const EVENTS: LocalEvent[] = [
  event({ eventId: 'mac:dentist', title: 'Dentist', time: '14:00', minutes: 60, location: 'Via Roma 1', notes: 'Bring the X-rays.\nFloor 2.' }),
  event({ eventId: 'mac:holiday', title: 'Holiday', allDay: true }),
  event({ eventId: 'mac:standup', title: 'Standup', time: '09:00', minutes: 30 }),
  event({ eventId: 'mac:conference', title: 'Conference', start: '2026-09-14', due: '2026-09-16', allDay: true }),
  event({ eventId: 'mac:coffee', title: 'Coffee', start: TODAY, due: TODAY, time: '10:00', minutes: 30 }),
];

const realRect = Element.prototype.getBoundingClientRect;
beforeEach(async () => {
  Element.prototype.getBoundingClientRect = function (): DOMRect {
    return { top: 0, bottom: 0, height: 0, left: 0, right: 200, width: 200, x: 0, y: 0, toJSON: () => null } as DOMRect;
  };
  tauri.calls.length = 0;
  tauri.events = EVENTS;
  tauri.heard.clear();
  await loadPick('account-7');
});
afterEach(async () => {
  Element.prototype.getBoundingClientRect = realRect;
  await forgetPick('account-7');
});

const asked = () => tauri.calls.filter(([command]) => command === 'local_events');
const todayMidnight = () => new Date(`${TODAY}T00:00:00`).getTime();
const calendarAsks = () => asked().filter(([, args]) => args?.from !== todayMidnight());
const day = (ymd: string): HTMLElement => document.querySelector(`[data-mine-cal-day="${ymd}"]`) as HTMLElement;
const onDay = (ymd: string): string[] =>
  [...day(ymd).querySelectorAll('[data-mine-cal-dayzone] [data-mine-cal-chip]')].map(node => node.textContent ?? '');
const chipOf = (title: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('[data-mine-cal-chip]')].find(node => node.textContent?.includes(title)) as HTMLElement;

/** Every write the store saw — none may carry an event. */
function spyWrites(db: Db): string[] {
  const seen: string[] = [];
  for (const method of ['run', 'exec', 'execute', 'executeScript'] as const) {
    const real = (db as unknown as Record<string, unknown>)[method];
    if (typeof real !== 'function') continue;
    (db as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => { seen.push(JSON.stringify(args)); return (real as (...a: unknown[]) => unknown).apply(db, args); };
  }
  return seen;
}

async function openMyCalendar(): Promise<void> {
  fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
  fireEvent.click(await screen.findByTestId('view-switch-calendar'));
  await screen.findByTestId('mine-calendar');
}

async function chooseMode(mode: 'month' | 'week' | 'year' | 'days'): Promise<void> {
  fireEvent.click(await screen.findByTestId(`mine-calendar-modes-mode-link-${mode}`));
}

/** The chip's read-only branch: no task, no Google id, no menu, no drag — a press that opens its panel, nothing more. */
function readOnly(node: HTMLElement): void {
  expect(node.getAttribute('data-task-id')).toBeNull();
  expect(node.getAttribute('data-event-id')).toBeNull();
  expect(node.getAttribute('data-can-edit')).toBeNull();
  expect(node.getAttribute('role')).toBe('button');
  expect(node.getAttribute('aria-haspopup')).toBe('dialog');
  expect(node.querySelector('button, [role="button"], [data-row-menu-for]')).toBeNull();
}

/** The panel, as the web's own `EventDetailDialog` draws it. */
async function panel(): Promise<ReturnType<typeof within>> {
  return within(await screen.findByTestId('mac-event-dialog'));
}

describe('Mac calendars in My tasks', () => {
  it('the month merges them after the tasks, sorted all-day first then by the clock, as read-only ics chips', async () => {
    const db = await localDb();
    const writes = spyWrites(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openMyCalendar();

    await waitFor(() => expect(onDay('2026-09-08')).toEqual([
      expect.stringContaining('Draft the running order'),
      expect.stringContaining('Holiday'),
      expect.stringContaining('Standup'),
      expect.stringContaining('Dentist'),
    ]));
    readOnly(chipOf('Dentist'));
    // The calendar rides in the context slot, as a feed's does on the web; the place is the panel's.
    expect(chipOf('Dentist').textContent).toContain('Home');
    expect(chipOf('Dentist').textContent).not.toContain('Via Roma 1');
    // A three-day conference is a bar, laid out with the tasks'.
    expect(document.querySelector('[data-mine-cal-span]')?.textContent).toContain('Conference');
    // The window asked for: the grid's first midnight to the one after its last day, the chosen calendars only.
    const [, args] = asked().at(-1)!;
    expect(args).toEqual({ from: new Date(2026, 7, 31).getTime(), to: new Date(2026, 9, 5).getTime(), calendarIds: ['cal-home'] });

    // Nothing reaches SQLite, the queue or the feed.
    expect(writes.join('\n')).not.toMatch(/mac:|Dentist|Holiday|Standup|Conference|Coffee/);
    expect(tauri.calls.map(([command]) => command).filter(command => command.startsWith('sqlite'))).toEqual([]);
  });

  it('the week draws them too; the year does not ask', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await chooseMode('week');
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(onDay('2026-09-08')).toEqual([
      expect.stringContaining('Draft the running order'),
      expect.stringContaining('Holiday'),
      expect.stringContaining('Standup'),
      expect.stringContaining('Dentist'),
    ]));
    readOnly(chipOf('Standup'));

    const before = asked().length;
    await chooseMode('year');
    await screen.findByTestId('mine-year-grid');
    expect(asked().length).toBe(before);
  });

  it('the day and days agenda: timed on the clock, all-day in the band', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await chooseMode('week');
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-next'));
    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-08-jump'));
    await screen.findByTestId('mine-agenda');

    const canvas = () => document.querySelector('[data-mine-agenda-canvas="2026-09-08"]') as HTMLElement;
    const band = () => document.querySelector('[data-mine-agenda-band="2026-09-08"]') as HTMLElement;
    await waitFor(() => expect(canvas()?.textContent).toContain('Dentist'));
    expect(canvas().textContent).toContain('Standup');
    expect(band().textContent).toContain('Holiday');
    readOnly(chipOf('Dentist'));

    await chooseMode('days');
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('8 Sep – 10 Sep 2026'));
    await waitFor(() => expect(canvas()?.textContent).toContain('Standup'));
  });

  it("a space's calendar never draws them", async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
    await waitFor(() => expect(onDay('2026-09-08')).toEqual([expect.stringContaining('Draft the running order')]));
    expect(calendarAsks()).toEqual([]); // the tray still reads Today's events
  });

  it('a change in the Mac store asks for the window again', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await waitFor(() => expect(onDay('2026-09-08').join('|')).toContain('Dentist'));
    const before = calendarAsks().length;

    tauri.events = [...EVENTS, event({ eventId: 'mac:late', title: 'Added in Calendar.app', time: '16:00', minutes: 30 })];
    await act(async () => { tauri.heard.get('local-events:changed')?.forEach(handler => handler()); });
    await waitFor(() => expect(onDay('2026-09-08').join('|')).toContain('Added in Calendar.app'));
    expect(calendarAsks().length).toBe(before + 1);
  });

  it('off, nothing is drawn and nothing is asked', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await waitFor(() => expect(onDay('2026-09-08').join('|')).toContain('Dentist'));

    await act(async () => { await savePick(() => ({ on: false, ids: ['cal-home'] })); });
    expect(tauri.calls).toContainEqual(['local_pick_set', { profileId: 'account-7', on: false, ids: ['cal-home'] }]);
    await waitFor(() => expect(onDay('2026-09-08')).toEqual([expect.stringContaining('Draft the running order')]));
    const before = calendarAsks().length;
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('October 2026'));
    expect(calendarAsks().length).toBe(before);
  });
});

describe('a Mac event opens its panel (owner report A)', () => {
  it('a month chip, by click or by Enter: the title, the one line, where and the notes — no Hide, no way out', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await waitFor(() => expect(chipOf('Dentist')).toBeTruthy());
    fireEvent.click(chipOf('Dentist'));
    const box = await panel();
    expect(box.getByRole('heading', { level: 2 }).textContent).toBe('Dentist');
    expect(box.getByTestId('mac-event-when').textContent).toBe('Tuesday, September 8, 2026 · 2:00 PM – 3:00 PM · Home');
    expect(box.getByTestId('mac-event-where').textContent).toBe('Via Roma 1');
    expect(box.getByTestId('mac-event-notes').textContent).toBe('Bring the X-rays.\nFloor 2.');
    expect(box.queryByTestId('mac-event-hide')).toBeNull();
    expect(box.queryByTestId('mac-event-google')).toBeNull();
    expect(screen.getByTestId('mac-event-dialog').getAttribute('aria-labelledby')).toBe('mac-event-title');
    expect(document.activeElement).toBe(box.getByTestId('mac-event-close'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('mac-event-dialog')).toBeNull());

    // The keyboard: a native, focusable <button>, so Enter and Space click it (jsdom synthesises no click from a key).
    expect(chipOf('Holiday').tagName).toBe('BUTTON');
    expect(chipOf('Holiday').tabIndex).toBe(0);
    fireEvent.click(chipOf('Holiday'));
    expect((await panel()).getByTestId('mac-event-when').textContent).toBe('Tuesday, September 8, 2026 · All day · Home');
    fireEvent.click(screen.getByTestId('mac-event-close'));
    await waitFor(() => expect(screen.queryByTestId('mac-event-dialog')).toBeNull());
  });

  it("the agenda's block opens it too, and a timed event past midnight is clipped at 24:00", async () => {
    tauri.events = [...EVENTS, event({ eventId: 'mac:late', title: 'Late show', time: '23:00', minutes: 120 })];
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await chooseMode('week');
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-next'));
    fireEvent.click(await screen.findByTestId('mine-calendar-day-2026-09-08-jump'));
    await screen.findByTestId('mine-agenda');
    await waitFor(() => expect(chipOf('Late show')).toBeTruthy());
    expect(chipOf('Late show').closest('[data-mine-agenda-block]')?.getAttribute('data-minutes')).toBe('60');
    fireEvent.click(chipOf('Late show'));
    expect((await panel()).getByTestId('mac-event-when').textContent).toBe('Tuesday, September 8, 2026 · 11:00 PM – 1:00 AM · Home');
  });
});

describe('a burst of store changes (review #3)', () => {
  it('is one read in flight and one after it, never one each', async () => {
    let answer: (() => void) | undefined;
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openMyCalendar();
    await waitFor(() => expect(onDay('2026-09-08').join('|')).toContain('Dentist'));
    const before = calendarAsks().length;
    const { invoke } = await import('@tauri-apps/api/core');
    const real = vi.mocked(invoke).getMockImplementation()!;
    // Each read held open until answered, and counted when asked.
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command !== 'local_events' || (args as Record<string, unknown> | undefined)?.from === todayMidnight()) return real(command, args);
      tauri.calls.push([command, args as Record<string, unknown>]);
      await new Promise<void>(done => { answer = done; });
      return tauri.events;
    });
    try {
      await act(async () => { for (let i = 0; i < 5; i++) tauri.heard.get('local-events:changed')?.forEach(handler => handler()); });
      expect(calendarAsks().length).toBe(before + 1);
      await act(async () => { answer?.(); });
      await waitFor(() => expect(calendarAsks().length).toBe(before + 2));
      await act(async () => { answer?.(); });
      expect(calendarAsks().length).toBe(before + 2);
    } finally {
      answer?.();
      vi.mocked(invoke).mockImplementation(real);
    }
  });
});

describe("Mac calendars on Home's Today", () => {
  it("today's timed events merge with the tasks by minute, open their panel, and count; an all-day one has none", async () => {
    tauri.events = [...EVENTS, event({ eventId: 'mac:allday', title: 'Bank holiday', start: TODAY, due: TODAY, allDay: true })];
    const db = await localDb();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 3', [ME, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const row = (await within(await screen.findByTestId('home-card-today_plan')).findByText('Coffee')).closest('[data-today-row]')!;
    expect(row.textContent).toContain('Coffee');
    expect(row.textContent).toContain('10:00');
    expect(row.getAttribute('data-event-id')).toBe('mac:coffee');
    expect(within(row as HTMLElement).getByRole('button').getAttribute('aria-haspopup')).toBe('dialog');
    expect(screen.queryByText('Bank holiday')).toBeNull();
    expect(screen.queryByText('Dentist')).toBeNull();
    expect(asked()[0][1]).toEqual({ from: new Date(2026, 8, 5).getTime(), to: new Date(2026, 8, 6).getTime(), calendarIds: ['cal-home'] });

    // Timed assigned tasks and meetings share the timeline; untimed work stays outside it.
    const card = screen.getByTestId('home-card-today_plan');
    await within(card).findByText('Book the hall for the rehearsal');
    const text = card.textContent ?? '';
    expect(text.indexOf('Book the hall for the rehearsal')).toBeLessThan(text.indexOf('Coffee'));
    expect(text).not.toContain('Programmes at the printer');
    fireEvent.click(within(row as HTMLElement).getByRole('button'));
    expect((await panel()).getByRole('heading', { level: 2 }).textContent).toBe('Coffee');
  });

  it('meetings and no task: the meetings alone, never "Nothing is due today." under them, and the count is theirs', async () => {
    const db = await localDb();
    await db.run('delete from tasks where due_date = ?', [TODAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await within(await screen.findByTestId('home-card-today_plan')).findByText('Coffee');
    const card = screen.getByTestId('home-card-today_plan');
    expect(card.textContent).not.toContain('Nothing is due today.');
    // The badge: 1 — the old count said 0, which an open card hides.
    expect([...card.querySelectorAll('*')].some(node => node.children.length === 0 && node.textContent === '1')).toBe(true);
  });

  it('a hidden Today card asks for nothing', async () => {
    const db = await localDb();
    await db.run('delete from home_cards');
    await db.run('insert into home_cards (tenant_id, stacks, stock) values (?,?,?)', [GALA, JSON.stringify([['-today_plan'], ['approvals'], [], []]), '[]']);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-measured');
    await new Promise(done => setTimeout(done, 50));
    expect(screen.queryByTestId('home-card-today_plan')).toBeNull();
    expect(asked()).toHaveLength(1); // the tray remains visible when Home's Today card is hidden
  });

  it("`todayItems`: the next row not yet over is next up, whether it is a task or an event", () => {
    const task = (title: string, dueTime: string | null, durationMinutes: number | null = null) => ({ title, dueTime, durationMinutes });
    const tasks = [task('Hall', '09:00', 90), task('Printer', null)];
    const events = [event({ eventId: 'mac:a', title: 'Coffee', start: TODAY, time: '10:00', minutes: 30 }),
      event({ eventId: 'mac:b', title: 'Call', start: TODAY, time: '12:00', minutes: 30 })];
    const shape = (now: number) => todayItems(tasks, events, TODAY, now).map(item => 'task' in item ? item.task.title : `${item.event.title}${item.next ? '*' : ''}`);
    expect(shape(8 * 60)).toEqual(['Hall', 'Coffee', 'Call', 'Printer']); // the task is next: no event wears it
    expect(shape(10 * 60 + 35)).toEqual(['Hall', 'Coffee', 'Call*', 'Printer']); // 09:00–10:30 and 10:00–10:30 are over
    expect(shape(13 * 60)).toEqual(['Hall', 'Coffee', 'Call', 'Printer']); // all passed
  });
});
