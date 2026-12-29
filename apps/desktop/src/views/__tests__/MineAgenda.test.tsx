/**
 * 3e of `dev-docs/2026-09-23-desktop-board-views.md`: the agenda — day and
 * days — over the store, with the web's own clock engine and composer, each
 * write one queued command, and a block's ⋯ that takes it off the day.
 *
 * ⚠️ THE REAL ENGINE, DRIVEN BY POINTER EVENTS — `MineCalendar.test.tsx`'s
 * stubs: boxes (all at the top, so a canvas starts at y = 0), the hit-test
 * and the hour, which jsdom has no stylesheet for and the engine reads as its
 * own 96px fallback.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A write refused by admission, while a test says so.
const { hold } = vi.hoisted(() => ({ hold: { refuse: null as string | null } }));
vi.mock('../../actions/commands', async (original) => {
  const real = await original<typeof import('../../actions/commands')>();
  return { ...real, createTaskActions: (...args: Parameters<typeof real.createTaskActions>) => {
    const actions = real.createTaskActions(...args);
    return { ...actions, execute: async (command: Parameters<typeof actions.execute>[0]) => {
      if (hold.refuse !== null && command.type.startsWith('block.')) throw new real.Refused(hold.refuse);
      return actions.execute(command);
    } };
  } };
});

import '../../../../../resources/js/web/drag/engine';
import { DesktopWork } from '../../screens/DesktopWork';
import { claim, entries as queueEntries, settle } from '@piju/core/store/queue';
import { applyPull, readMark } from '@piju/core/store/store';
import { QUICK_ADD_HELD_FILES_MARK } from '../../chrome/quickAddPort';
import { fixedRandom } from '@piju/core/wire/__tests__/fixtures';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { GALA, ME, STUDIO } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from './fixture';
import { loadQuickCreateSpaces } from '../quickCreateSpaces';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

const realRect = Element.prototype.getBoundingClientRect;
let under: Element | null = null;

beforeEach(() => {
  Element.prototype.getBoundingClientRect = function (): DOMRect {
    return { top: 0, bottom: 0, height: 0, left: 0, right: 200, width: 200, x: 0, y: 0, toJSON: () => null } as DOMRect;
  };
  document.elementFromPoint = (() => under) as typeof document.elementFromPoint;
  // The gestures below are measured in natural hours (96px); with no stored rung the agenda now opens
  // at 0.8x (`MINE_AGENDA_ZOOM_DEFAULT_STEP`, owner 2026-10-12), so pin the rung they were written for.
  localStorage.setItem('app.agenda.zoom', '2');
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  under = null;
  hold.refuse = null;
  localStorage.removeItem('app.agenda.zoom');
});

const DAY = '2026-09-08';
const writes = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const canvas = (day: string): HTMLElement => document.querySelector(`[data-mine-agenda-canvas="${day}"]`) as HTMLElement;
const block = (id: number): HTMLElement => document.querySelector(`[data-mine-cal-chip][data-block-id="${id}"]`) as HTMLElement;

function pointer(type: string, y: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

/** A planned hour on the 8th, the default workspace's — what the agenda reads blocks from. */
async function withBlock(db: Db): Promise<void> {
  await db.run(
    `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
     values (?, 70, null, 'Deep work', ?, '09:00', 60, null)`, [GALA, DAY]);
}

/**
 * A calendar — My tasks' (its view switch) or Gala's — its week of the 8th,
 * and the 8th's own heading: a day link opens its agenda.
 */
async function openDay(where: 'mine' | 'space' = 'mine'): Promise<void> {
  if (where === 'mine') {
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
  }
  await screen.findByTestId('mine-calendar');
  fireEvent.click(await screen.findByTestId('mine-calendar-modes-mode-link-week'));
  fireEvent.click(await screen.findByTestId('mine-calendar-nav-next'));
  fireEvent.click(await screen.findByTestId(`mine-calendar-day-${DAY}-jump`));
  await screen.findByTestId('mine-agenda');
  await waitFor(() => expect(canvas(DAY)).not.toBeNull());
}

/** Press, carry `dy` pixels (96 an hour), let go — the engine's live gesture. */
async function drag(node: Element, dy: number, over: Element): Promise<void> {
  node.dispatchEvent(pointer('pointerdown', 100));
  under = over;
  await act(async () => { node.dispatchEvent(pointer('pointermove', 100 + dy)); });
  // Released where the pointer is — the pressed node may have been redrawn elsewhere under it.
  const at = node.isConnected ? node : over;
  await act(async () => {
    at.dispatchEvent(pointer('pointerup', 100 + dy));
    at.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

describe('the agenda', () => {
  it('opens from a day\'s own link, and draws the day\'s work on its clock and in its band', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();

    expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('Tuesday 8 September 2026');
    expect(screen.getByTestId('mine-calendar-modes-mode-link-day').getAttribute('aria-current')).toBe('true');
    // The running order has no time: the all-day band. The block sits on the clock.
    expect(document.querySelector(`[data-mine-agenda-band="${DAY}"]`)?.textContent).toContain('Draft the running order');
    expect(canvas(DAY).textContent).toContain('Deep work');
    // Day and days are offered again.
    expect(screen.getByTestId('mine-calendar-modes-mode-link-days')).toBeTruthy();
    // The hour-height pair sits in the toolbar's view-tool slot.
    expect(screen.getByTestId('mine-view-tool-slot').querySelector('[data-testid="mine-agenda-zoom-in"]')).not.toBeNull();
  });

  it('a days window\'s own day heading opens that day', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openDay('space');
    fireEvent.click(screen.getByTestId('mine-calendar-modes-mode-link-days'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('8 Sep – 10 Sep 2026'));
    fireEvent.click(screen.getByTestId('mine-agenda-day-head-2026-09-09'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('Wednesday 9 September 2026'));
  });

  // "Sat26" — the weekday name and the day number were two bare `<Text>`
  // siblings inside the day-head link, which has no flex layout of its own,
  // so they sat on one inline line with no gap. `AgendaHost.tsx`'s identical fix.
  it('sets the day-head weekday name and day number apart on one line', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openDay('space');
    fireEvent.click(screen.getByTestId('mine-calendar-modes-mode-link-days'));
    await waitFor(() => expect(screen.getByTestId('mine-agenda-day-head-2026-09-09')).toBeTruthy());
    const link = screen.getByTestId('mine-agenda-day-head-2026-09-09');
    const stack = link.firstElementChild as HTMLElement;
    expect(stack?.style.flexDirection).toBe('row');
    expect(stack?.style.gap).toBe('4px');
  });
});

describe('a time block is one queued command a gesture', () => {
  it('is made from a bare hour, in block mode', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();

    // The fold is shut (no early work): the canvas starts at 08:00.
    fireEvent.click(canvas(DAY), { clientY: 0 });
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-mode-block'));
    const field = await screen.findByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Rehearsal notes' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['block.create', { title: 'Rehearsal notes', block_date: DAY, start_time: '08:00', duration_minutes: 60, client_token: expect.any(String) }],
    ]));
    await waitFor(() => expect(canvas(DAY).textContent).toContain('Rehearsal notes'));
  });

  it('a task made from a bare hour is due that day at that time, on the page\'s board', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay('space');
    fireEvent.click(canvas(DAY), { clientY: 96 });
    const field = await screen.findByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Call the caterer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await writes(db)).toEqual([
      // The length the card shows (sixty, with no reader default) is the length stored.
      ['task.create', { space_id: 10, title: 'Call the caterer', due_date: DAY, due_time: '09:00', duration_minutes: 60, client_token: expect.any(String) }],
    ]));
  });

  it('My tasks: an untouched space chip files where it says — its first row, the board its fields were read from', async () => {
    const db = await localDb();
    // A device still holding a second marked board, lower id, in the other workspace: My tasks' own
    // `personalBoard` is that one (lowest id), while the chip's first row is the default workspace's.
    await db.run('create temp table old_personal as select * from spaces where tenant_id = ? and id = 20', [STUDIO]);
    await db.run(`update old_personal set id = 5, name = 'Old personal', is_personal_mine = 1`);
    await db.run('insert into spaces select * from old_personal');
    const [first] = await loadQuickCreateSpaces(db);
    expect(first).toMatchObject({ tenantId: GALA, spaceId: 13 });
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(canvas(DAY), { clientY: 96 });
    const field = await screen.findByTestId('mine-agenda-compose-field');
    expect((await screen.findByTestId('mine-agenda-compose-space')).textContent).toContain(first.name);
    fireEvent.change(field, { target: { value: 'Call the caterer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await entries(db, first.tenantId)).toHaveLength(1));
    const [made] = await entries(db, first.tenantId);
    expect(made.args).toMatchObject({ space_id: first.spaceId, title: 'Call the caterer' });
  });

  it('a draft whose day leaves the window closes, rather than waiting for a canvas that is not coming', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(canvas(DAY), { clientY: 96 });
    await screen.findByTestId('mine-agenda-compose-field');
    fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(canvas(DAY)).toBeNull());
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-prev'));
    await waitFor(() => expect(canvas(DAY)).not.toBeNull());
    expect(screen.queryByTestId('mine-agenda-compose-field')).toBeNull();
  });

  it('a task made on a space page carries the `+` menu\'s section and repeat, from that page\'s own board', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay('space');
    fireEvent.click(canvas(DAY), { clientY: 96 });
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-section'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-section-panel-row-101'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-repeat'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-repeat-monthly'));
    const field = screen.getByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Call the caterer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', { space_id: 10, title: 'Call the caterer', due_date: DAY, due_time: '09:00', duration_minutes: 60, section_id: 101, repeat: { frequency: 'monthly', interval: 1 }, client_token: expect.any(String) }],
    ]));
  });

  it('Plan\'s popover queues the chosen label and assignee on the board it names', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="plan"]') as HTMLElement);
    const clock = await screen.findByRole('region', { name: 'Day clock' });
    const grid = await waitFor(() => { const one = clock.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
    await waitFor(() => expect(grid.getAttribute('data-window-start')).not.toBeNull());
    fireEvent.click(grid, { clientY: 96 });
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-label'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-label-panel-row-902'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
    fireEvent.click(screen.getByTestId('mine-agenda-compose-more-assignee'));
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-people-panel-row-502'));
    const field = screen.getByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Call the caterer' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.create', expect.objectContaining({ title: 'Call the caterer', label_ids: [902], assigned_to: 502, due_time: expect.any(String) })],
    ]));
  });

  async function openPlanPopover(): Promise<void> {
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="plan"]') as HTMLElement);
    const clock = await screen.findByRole('region', { name: 'Day clock' });
    const grid = await waitFor(() => { const one = clock.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
    await waitFor(() => expect(grid.getAttribute('data-window-start')).not.toBeNull());
    fireEvent.click(grid, { clientY: 96 });
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more'));
  }

  it('Plan\'s popover holds a picked file under the created task\'s token, offline, and its chip can be removed', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} attachments={{ upload: vi.fn(), open: vi.fn() }} />);
    await openPlanPopover();
    fireEvent.click(await screen.findByTestId('mine-agenda-compose-more-attachment'));
    const input = document.querySelector('[data-testid="quick-create-file"]') as HTMLInputElement;
    const pick = (...names: string[]) => fireEvent.change(input, { target: { files: names.map(name => new File(['x'], name, { type: 'application/pdf' })) } });

    pick('gone.pdf', 'brief.pdf');
    const chips = await screen.findAllByText(/\.pdf$/);
    expect(chips.map(one => one.textContent)).toEqual(['gone.pdf', 'brief.pdf']);
    fireEvent.click(screen.getByRole('button', { name: /gone\.pdf/ }));
    await waitFor(() => expect(screen.queryByText('gone.pdf')).toBeNull());

    const field = screen.getByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Send the brief' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await writes(db)).toEqual([['task.create', expect.objectContaining({ title: 'Send the brief' })]]));
    // Local until a pull adopts an id: the file waits in quick add's own hold.
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(JSON.stringify(['brief.pdf'])));
  });

  it.each([
    ['below the visible window', 96 * 5, true],
    ['already in view', 96, false],
  ])('a create that walks on to the next slot scrolls only when it is %s', async (_where, clientY, scrolls) => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="plan"]') as HTMLElement);
    const clock = await screen.findByRole('region', { name: 'Day clock' });
    const grid = await waitFor(() => { const one = clock.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
    await waitFor(() => expect(grid.getAttribute('data-window-start')).not.toBeNull());
    // jsdom lays nothing out: a 600 px pane over a grid that starts at its top, 96 px an hour.
    const pane = document.querySelector('.tasks-pane') as HTMLElement;
    pane.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 900, width: 900, height: 600, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(grid, { clientY });

    const field = await screen.findByTestId('mine-agenda-compose-field');
    fireEvent.change(field, { target: { value: 'Chained' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await waitFor(async () => expect(await writes(db)).toEqual([['task.create', expect.objectContaining({ title: 'Chained' })]]));

    expect(pane.scrollTop > 0).toBe(scrolls);
  });

  it('offers no Attachment where nothing can upload (a signed-out preview)', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPlanPopover();

    expect(screen.queryByTestId('mine-agenda-compose-more-attachment')).toBeNull();
    expect(screen.getByTestId('mine-agenda-compose-more-priority')).not.toBeNull();
  });

  it('moves by its body', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    await drag(block(70), 96, canvas(DAY));
    await waitFor(async () => expect(await writes(db)).toEqual([['block.move', { block_id: 70, block_date: DAY, start_time: '10:00' }]]));
  });

  it('resizes by its bottom grip', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    const grip = block(70).closest('[data-mine-agenda-block]')!.querySelector('[data-mine-agenda-grip="bottom"]')!;
    await drag(grip, 48, canvas(DAY));
    await waitFor(async () => expect(await writes(db)).toEqual([['block.resize', { block_id: 70, duration_minutes: 90 }]]));
  });

  it('a task chip carried from the band onto the clock queues one task.schedule with its time', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay('space');
    const chip = document.querySelector(`[data-mine-agenda-band="${DAY}"] [data-mine-cal-chip][data-task-id="6"]`)!;
    await drag(chip, 96, canvas(DAY));
    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toEqual(['task.schedule']));
    const [[, args]] = await writes(db);
    expect(args).toMatchObject({ task_id: 6, due_date: DAY, due_time: expect.stringMatching(/^\d\d:\d\d$/) });
  });

  it('"Plan time…" on a task\'s ⋯ queues a block for it on the day on screen', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(document.querySelector(`[data-mine-agenda-band="${DAY}"] [data-row-menu-for="6"]`)!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Plan time…' }));
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['block.create', { task_id: 6, block_date: DAY, start_time: '08:00', duration_minutes: 60, client_token: expect.any(String) }],
    ]));
  });

  it('comes off the day from its ⋯', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(block(70).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="70"]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    // `askAboutBlockRemoval()` first — nothing goes until it is answered.
    expect(await screen.findByText('Remove this time block?')).toBeTruthy();
    expect(await writes(db)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(async () => expect(await writes(db)).toEqual([['block.delete', { block_id: 70 }]]));
    await waitFor(() => expect(block(70)).toBeNull());
    expect(await db.get('select id from time_blocks where id = 70')).toBeFalsy();
  });

  it('dragged offline, it replays to the same minute after a restart and a pull', async () => {
    const db = await localDb();
    await withBlock(db);
    const first = render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    await drag(block(70), 96, canvas(DAY));
    await waitFor(async () => expect(await writes(db)).toEqual([['block.move', { block_id: 70, block_date: DAY, start_time: '10:00' }]]));
    first.unmount();

    // The server still says 09:00 — the move has not left this device.
    await applyPull(db, GALA, {
      cursor: 'later', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] },
      blocks: [{ id: 70, task_id: null, title: 'Deep work', block_date: DAY, start_time: '09:00', duration_minutes: 60, completed_at: null }],
      retention: { retainCompletedSince: '2026-06-01', calendarFrom: '2026-09-01', calendarTo: '2026-09-30' },
    } as unknown as Applicable);

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // The device remembers the agenda: My tasks opens on today's day, three days before the 8th.
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
    await screen.findByTestId('mine-agenda');
    for (const day of ['6', '7', '8']) {
      fireEvent.click(screen.getByTestId('mine-calendar-nav-next'));
      await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toContain(` ${day} September`));
    }
    await waitFor(() => expect(block(70)?.getAttribute('data-time')).toBe('10:00'));
    expect(await db.get('select start_time from time_blocks where tenant_id = ? and id = 70', [GALA])).toEqual({ start_time: '10:00' });
  });
});

describe('a space\'s agenda', () => {
  it('draws none of the reader\'s blocks and offers no block mode or "Plan time…"', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay('space');
    expect(block(70)).toBeNull();
    fireEvent.click(canvas(DAY), { clientY: 0 });
    await screen.findByTestId('mine-agenda-compose-field');
    expect(screen.queryByTestId('mine-agenda-compose-mode-block')).toBeNull();
    fireEvent.click(document.querySelector(`[data-mine-agenda-band="${DAY}"] [data-row-menu-for="6"]`)!);
    await screen.findByRole('menuitem', { name: 'Open task details' });
    expect(screen.queryByRole('menuitem', { name: 'Plan time…' })).toBeNull();
  });
});

describe('blocks across workspaces', () => {
  /** Studio's task 13, the reader's and due on the 8th — a task in the workspace that is not the default. */
  async function studioTask(db: Db): Promise<void> {
    await db.run('update tasks set assigned_to = ?, due_date = ? where tenant_id = ? and id = 13', [ME, DAY, STUDIO]);
  }

  it('"Plan time…" on another workspace\'s task draws its block, and settling hands it to the default feed', async () => {
    const db = await localDb();
    await studioTask(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(document.querySelector(`[data-mine-agenda-band="${DAY}"] [data-row-menu-for="13"]`)!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Plan time…' }));
    await waitFor(() => expect(canvas(DAY).textContent).toContain('Studio thirteen'));

    const [made] = await entries(db, STUDIO);
    const claimed = await claim(db, { tenantId: STUDIO, random: fixedRandom });
    await settle(db, claimed!, { verdict: 'applied', minted: new Map(), replayed: false,
      results: [{ id: `c${made.seq}`, type: 'block.create', status: 'ok', data: { block_id: 950 } }] });
    expect(await db.all('select tenant_id, id from time_blocks')).toEqual([]);
    await applyPull(db, GALA, {
      cursor: 'later', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] },
      blocks: [{ id: 950, task_id: 13, title: null, block_date: DAY, start_time: '08:00', duration_minutes: 60, completed_at: null }],
      retention: { retainCompletedSince: '2026-06-01', calendarFrom: '2026-09-01', calendarTo: '2026-09-30' },
    } as unknown as Applicable);
    fireEvent.click(screen.getByTestId('mine-calendar-nav-prev'));
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-next'));
    await waitFor(() => expect(block(950)?.textContent).toContain('Studio thirteen'));
    expect(document.querySelectorAll('[data-mine-cal-chip][data-block-id]')).toHaveLength(1);
  });

  it('a block opens its task in the task\'s own workspace', async () => {
    const db = await localDb();
    await studioTask(db);
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (?, 71, 13, null, ?, '10:00', 60, null)`, [GALA, DAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(block(71));
    // Opened under Gala — the block's workspace — task 13 is nobody there, and the panel says the task is missing.
    await waitFor(() => expect(document.querySelector('[aria-label="Studio thirteen"][role="region"], [aria-label="Studio thirteen"][role="dialog"]')).not.toBeNull());
  });

  it('names a block whose task is not on this device as the web does', async () => {
    const db = await localDb();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (?, 72, 4242, null, ?, '10:00', 60, null)`, [GALA, DAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    await waitFor(() => expect(block(72)?.textContent).toContain('A task you can no longer open'));
  });
});

describe('a block\'s ⋯', () => {
  it('offers the shared repeat form online and posts its rule to the block endpoint', async () => {
    const db = await localDb();
    await withBlock(db);
    const posted: string[] = [];
    const asked: string[] = [];
    const transport: Transport = async request => {
      asked.push(request.path);
      if (request.path === '/api/v1/calendar/chips') return { status: 200, headers: {}, body: {
        google: [], subscribed: [], blocks: { [DAY]: [{ block_id: 70, recurrence: null }] },
        block_repeat_labels: { repeat: 'Repeat', repeatDaily: 'Daily', repeatWeekly: 'Weekly', repeatMonthly: 'Monthly', repeatYearly: 'Yearly',
          repeatEvery: 'Every', repeatOnDays: 'On days', repeatEndsOn: 'Until', repeatEndsNever: 'Never' },
      } };
      if (request.method === 'POST') { posted.push(request.path); return { status: 200, headers: {}, body: { recurrence: { id: 9 } } }; }
      return { status: 404, headers: {}, body: {} };
    };
    const prototype = HTMLDialogElement.prototype;
    const show = prototype.showModal, close = prototype.close;
    Object.defineProperty(prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', ''); } });
    Object.defineProperty(prototype, 'close', { configurable: true, value() { this.removeAttribute('open'); } });
    try {
      render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
      await openDay();
      fireEvent.click(block(70).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="70"]')!);
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Repeat…' }));
      await screen.findByTestId('desktop-block-repeat');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(posted).toContain('/api/v1/blocks/70/repeat'));
      // The month rows still say "no rule" and are minutes old: the write must re-read them, or the next edit posts a second repeat.
      await waitFor(() => expect(asked.slice(asked.indexOf('/api/v1/blocks/70/repeat'))).toContain('/api/v1/calendar/chips'));
    } finally {
      Object.defineProperty(prototype, 'showModal', { configurable: true, value: show });
      Object.defineProperty(prototype, 'close', { configurable: true, value: close });
    }
  });

  it('offers an editable time entry only after the server confirms a fresh tick', async () => {
    const db = await localDb();
    await db.run('insert into focus_prefs (tenant_id, log_time) values (?, 1)', [GALA]);
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (?, 74, 6, null, ?, '10:00', 60, null)`, [GALA, DAY]);
    const sent: Array<{ path: string; body: unknown }> = [];
    const transport: Transport = async request => {
      if (request.path === '/api/v1/calendar/chips') return { status: 200, headers: {}, body: { google: [], subscribed: [], blocks: {} } };
      if (request.method === 'POST') {
        sent.push({ path: request.path, body: request.body });
        if (request.path === '/api/v1/blocks/74/complete') return { status: 200, headers: {}, body: {
          changed: true, already_logged: false, can_log: true,
          block: { id: 74, task_id: 6, block_date: DAY, duration_minutes: 60 },
        } };
        return { status: 200, headers: {}, body: { success: true } };
      }
      return { status: 404, headers: {}, body: {} };
    };
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    await openDay();
    fireEvent.click(block(74).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="74"]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark done' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log this time?' });
    fireEvent.change(dialog.querySelector('input')!, { target: { value: '1h30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }));
    await waitFor(() => expect(sent).toContainEqual({ path: '/api/v1/tasks/6/time',
      body: { minutes: 90, entry_date: DAY, block_id: 74, note: 'Time block' } }));
  });

  it('ticks it done, then back', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    const menu = (): void => { fireEvent.click(block(70).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="70"]')!); };
    menu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark done' }));
    await waitFor(async () => expect(await writes(db)).toEqual([['block.complete', { block_id: 70, done: true }]]));
    await waitFor(() => { menu(); expect(screen.getByRole('menuitem', { name: 'Mark not done' })).toBeTruthy(); });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark not done' }));
    await waitFor(async () => expect((await writes(db)).map(([, args]) => args)).toEqual([{ block_id: 70, done: true }, { block_id: 70, done: false }]));
  });

  it('"Mark done and complete" ticks the block and completes its task', async () => {
    const db = await localDb();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (?, 73, 6, null, ?, '10:00', 60, null)`, [GALA, DAY]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    fireEvent.click(block(73).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="73"]')!);
    const labels = [...(await screen.findAllByRole('menuitem'))].map(item => item.getAttribute('aria-label'));
    expect(labels).toEqual(['Mark done', 'Mark done and complete', 'Open task', 'Open in focus', 'Remove']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark done and complete' }));
    await waitFor(async () => expect(await writes(db)).toEqual([
      ['block.complete', { block_id: 73, done: true }], ['task.complete', { task_id: 6 }],
    ]));
  });

  it('says a refused removal', async () => {
    const db = await localDb();
    await withBlock(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay();
    hold.refuse = 'That block is not yours to remove.';
    fireEvent.click(block(70).closest('[data-mine-agenda-block]')!.querySelector('[data-row-menu-block="70"]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.getAllByText('That block is not yours to remove.')).toHaveLength(1));
    expect(block(70)).not.toBeNull();
  });
});

describe('a chip\'s ⋯ on a calendar', () => {
  it('offers the quick deadlines and Priority, as `menuOffers: \'dates ranks\'` does', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openDay('space');
    const menu = (): void => { fireEvent.click(document.querySelector(`[data-mine-agenda-band="${DAY}"] [data-row-menu-for="6"]`)!); };
    menu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tomorrow' }));
    await waitFor(async () => expect(await writes(db)).toEqual([['task.schedule', { task_id: 6, due_date: '2026-09-06', base: { due_date: DAY } }]]));
    // The chip has moved to the 6th; the day's band on the 8th is empty. Priority on the space's own chip for the 5th's card instead.
    fireEvent.click(screen.getByTestId('mine-calendar-nav-prev'));
    fireEvent.click(await screen.findByTestId('mine-calendar-nav-prev'));
    await waitFor(() => expect(document.querySelector('[data-mine-agenda-band="2026-09-06"] [data-row-menu-for="6"]')).not.toBeNull());
    fireEvent.click(document.querySelector('[data-mine-agenda-band="2026-09-06"] [data-row-menu-for="6"]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Priority' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'High' }));
    await waitFor(async () => expect((await writes(db))[1]).toEqual(['task.update', expect.objectContaining({ task_id: 6, priority: 'high' })]));
  });
});

describe('the fold clock', () => {
  it('keeps the reader\'s minute current: a later window opens its folds on the time it is now', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 8, 5, 6, 0));
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openDay();
    // Three hours on — past the early fold's 08:00.
    vi.setSystemTime(new Date(2026, 8, 5, 9, 0));
    act(() => { vi.advanceTimersByTime(60000); });
    // Today's window: nothing early, and it is 09:00, so the early hours stay folded.
    for (let at = 0; at < 3; at += 1) fireEvent.click(screen.getByTestId('mine-calendar-nav-prev'));
    await waitFor(() => expect(screen.getByTestId('mine-calendar-nav-label').textContent).toBe('Saturday 5 September 2026'));
    expect(document.querySelector('[data-mine-agenda-scope]')?.hasAttribute('data-early-open')).toBe(false);
  });
});
