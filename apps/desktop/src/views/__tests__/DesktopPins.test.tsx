/**
 * Pin, snooze and someday on the real desktop screens (B3d): the row menu's
 * rows queue `task.flags`, the pinned band draws on Mine and Home with the
 * countdown, a pinned task is drawn once, a held task leaves the list, the
 * twelve-pin limit is said, and the palette's Go to rows navigate.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { setTaskFlags } from '@piju/core/actions/write';
import { writeMark } from '@piju/core/store/store';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { PARENT, SOLO, TODAY, WS, rowMenuWorld } from './rowMenuWorld';
import { readLocal } from '../../screens/localProjection';
import { windowFor } from '@piju/core/sync/sync';

const opened: Db[] = [];
beforeEach(() => { Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1000 }); });
afterEach(async () => { cleanup(); vi.restoreAllMocks(); await Promise.all(opened.splice(0).map(db => db.close())); });

const drawnIds = () => [...document.querySelectorAll<HTMLElement>('[data-task-row]')].map(node => Number(node.dataset.taskId));

async function world() {
  const db = await rowMenuWorld();
  opened.push(db);
  return db;
}

async function openMine(db: Db) {
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await screen.findByDisplayValue('Plan the menu');
}

async function openMenu(id: number) {
  fireEvent.contextMenu(await screen.findByTestId(`mine-row-row-${id}`), { clientX: 40, clientY: 20 });
  return screen.findByRole('menu', { name: 'More actions' });
}

const queued = async (db: Db) => (await entries(db, WS)).filter(entry => entry.type === 'task.flags').map(entry => entry.args);

describe('the list\'s Pinned band', () => {
  const band = async (db: Db, narrow: Record<string, unknown>) => {
    const read = await readLocal(db, { kind: 'mine', narrow } as never, TODAY, windowFor(TODAY));
    return (read as { pinnedTasks: { id: number }[] }).pinnedTasks.map(card => card.id);
  };

  it('obeys the list\'s filters and search, and is not drawn on the Pinned or Snoozed lists', async () => {
    const db = await world();
    await setTaskFlags(db, WS, SOLO, { pinned: true });

    expect(await band(db, {})).toEqual([SOLO]);
    expect(await band(db, { hideDone: true })).toEqual([SOLO]);
    expect(await band(db, { priority: 'urgent' })).toEqual([]);
    expect(await band(db, { q: 'Ship' })).toEqual([SOLO]);
    expect(await band(db, { q: 'menu' })).toEqual([]);
    expect(await band(db, { pinned: true })).toEqual([]);
    expect(await band(db, { held: true })).toEqual([]);
  });
});

describe('the row menu', () => {
  it('pins, and the task moves up into the band instead of repeating below it', async () => {
    const db = await world();
    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-09-08', WS, SOLO]);
    await openMine(db);

    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin' }));

    await waitFor(async () => expect(await queued(db)).toEqual([{ task_id: SOLO, pinned: true }]));
    const band = await screen.findByTestId('mine-pinned-band');
    expect(within(band).getByText('Ship the thing')).toBeTruthy();
    // The countdown replaces the date chip.
    expect(within(band).getByText('3 days left')).toBeTruthy();
    await waitFor(() => expect(drawnIds().filter(id => id === SOLO)).toHaveLength(1));
    expect(drawnIds()).toContain(PARENT);
  });

  it('unpins from the band\'s own ⋯, which opens the same menu', async () => {
    const db = await world();
    await setTaskFlags(db, WS, SOLO, { pinned: true });
    await openMine(db);

    const band = await screen.findByTestId('mine-pinned-band');
    fireEvent.click(band.querySelector('[data-row-menu]') as HTMLElement);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Unpin' }));

    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual({ task_id: SOLO, pinned: false }));
    await waitFor(() => expect(screen.queryByTestId('mine-pinned-band')).toBeNull());
    expect(drawnIds()).toContain(SOLO);
  });

  it.each([['Tomorrow', '2026-09-06'], ['This weekend', '2026-09-12'], ['Next week', '2026-09-07']])('snoozes to %s, and the held task leaves the list', async (name, day) => {
    const db = await world();
    await openMine(db);

    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Snooze' }));
    fireEvent.click(await screen.findByRole('menuitem', { name }));
    await waitFor(async () => expect(await queued(db)).toEqual([{ task_id: SOLO, snoozed_until: day }]));
    await waitFor(() => expect(drawnIds()).not.toContain(SOLO));
  });

  it('picks a date with the browser\'s own field', async () => {
    const db = await world();
    await openMine(db);

    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Snooze' }));
    const field = (await screen.findByRole('menuitem', { name: 'Pick a date…' })).querySelector('input[type="date"]') as HTMLInputElement;
    expect(field.min).toBe('2026-09-06');
    fireEvent.change(field, { target: { value: '2026-09-20' } });

    await waitFor(async () => expect(await queued(db)).toEqual([{ task_id: SOLO, snoozed_until: '2026-09-20' }]));
  });

  it('moves to Someday, and a held task offers Unsnooze, which clears both', async () => {
    const db = await world();
    await openMine(db);

    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Snooze' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to Someday' }));
    await waitFor(async () => expect(await queued(db)).toEqual([{ task_id: SOLO, parked: true }]));
    await waitFor(() => expect(drawnIds()).not.toContain(SOLO));

    // Back through the "Snoozed & someday" smart list, where the row menu says what to undo.
    fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
    fireEvent.click(within(await screen.findByTestId('desktop-saved-views-preset-held')).getByText('Snoozed & someday'));
    await waitFor(() => expect(drawnIds()).toEqual([SOLO]));
    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Unsnooze' }));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual({ task_id: SOLO, snoozed_until: null, parked: false }));
  });

  it('draws the held list\'s chip, and its "Back to my lists" queues both flags cleared', async () => {
    const db = await world();
    await setTaskFlags(db, WS, SOLO, { snoozed_until: '2026-09-12' });
    await openMine(db);
    await waitFor(() => expect(drawnIds()).not.toContain(SOLO));

    fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
    fireEvent.click(within(await screen.findByTestId('desktop-saved-views-preset-held')).getByText('Snoozed & someday'));
    const chip = await screen.findByTestId(`mine-row-held-${SOLO}`);
    expect(chip.textContent).toMatch(/12/);
    fireEvent.click(screen.getByTestId(`mine-row-held-back-${SOLO}`));

    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual({ task_id: SOLO, snoozed_until: null, parked: false }));
    await waitFor(() => expect(drawnIds()).not.toContain(SOLO));
  });

  it('offers Pin and Snooze on an open approval', async () => {
    const db = await world();
    await db.run("update tasks set type = 'approval' where tenant_id = ? and id = ?", [WS, SOLO]);
    await openMine(db);

    await openMenu(SOLO);
    expect(await screen.findByRole('menuitem', { name: 'Pin' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Snooze' })).toBeTruthy();
  });

  it('offers neither on a finished task', async () => {
    const db = await world();
    await db.run("update tasks set completed_at = '2026-09-04T09:00:00+00:00' where tenant_id = ? and id = ?", [WS, SOLO]);
    // The list hides finished tasks by default; this one asks to see them.
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ narrow: { hideDone: false } }));
    await openMine(db);

    await openMenu(SOLO);
    expect(await screen.findByRole('menuitem', { name: 'Duplicate task' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Snooze' })).toBeNull();
  });

  it('says the twelve-pin limit instead of queueing a thirteenth', async () => {
    const db = await world();
    for (let id = 100; id < 112; id += 1) {
      await db.run(
        `insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, updated_at) values (?, ?, 11, ?, 'task', 'medium', 501, '2026-09-01T09:00:00+00:00')`,
        [WS, id, `Pinned ${id}`]);
      await db.run('insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, ?, 11, ?, 1, 1)', [WS, id, `z${id}`]);
      await setTaskFlags(db, WS, id, { pinned: true });
    }
    await openMine(db);

    await openMenu(SOLO);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin' }));

    const flash = await screen.findByTestId('desktop-flash');
    await waitFor(() => expect(flash.textContent).toMatch(/pin_limit_reached|up to 12/));
    expect((await queued(db)).some(args => (args as { task_id: number }).task_id === SOLO)).toBe(false);
  });
});

describe('Home', () => {
  it('draws the band at the top of Needs you with the countdown, and the task once', async () => {
    const db = await world();
    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', [TODAY, WS, SOLO]);
    await setTaskFlags(db, WS, SOLO, { pinned: true });
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    const band = await screen.findByTestId('pinned-band');
    expect(within(band).getByText('Pinned')).toBeTruthy();
    expect(within(band).getByText('Due today')).toBeTruthy();
    await waitFor(() => expect(drawnIds().filter(id => id === SOLO)).toHaveLength(1));
    expect(band.closest('[data-testid="home-measured"]')).toBeTruthy();
    // It heads the Needs-you column: above that column's own heading.
    // eslint-disable-next-line no-bitwise
    expect(band.compareDocumentPosition(screen.getByTestId('home-needs-head')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps only five pins and ends the band in "See all", which opens My tasks on the pinned list', async () => {
    const db = await world();
    for (let id = 100; id < 106; id += 1) {
      await db.run(
        `insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, updated_at) values (?, ?, 11, ?, 'task', 'medium', 501, '2026-09-01T09:00:00+00:00')`,
        [WS, id, `Pinned ${id}`]);
      await db.run('insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, ?, 11, ?, 1, 1)', [WS, id, `z${id}`]);
      await setTaskFlags(db, WS, id, { pinned: true });
    }
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    const band = await screen.findByTestId('pinned-band');
    await waitFor(() => expect(band.querySelectorAll('[data-task-row]')).toHaveLength(5));
    fireEvent.click(within(band).getByText('See all pinned'));

    await screen.findByTestId('mine-surface');
    // Pinned only: the band steps aside (the whole list is the pins) and six rows are drawn.
    await waitFor(() => expect(drawnIds().filter(id => id >= 100)).toHaveLength(6));
    expect(screen.queryByTestId('mine-pinned-band')).toBeNull();
  });
});

describe('the palette', () => {
  // The rail's own button: on My tasks the bare `s` belongs to the toolbar's search box.
  const press = () => fireEvent.click(screen.getAllByRole('button', { name: 'Search' })[0]);

  it('Go to Plan, My tasks and Home change the route', async () => {
    const db = await world();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-measured');

    press();
    fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-plan'));
    await screen.findByTestId('desktop-plan');

    press();
    fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-mine'));
    await screen.findByDisplayValue('Plan the menu');

    press();
    fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-home'));
    await screen.findByTestId('home-measured');
  });

  it('"Snoozed & someday" opens My tasks on the held list', async () => {
    const db = await world();
    await setTaskFlags(db, WS, SOLO, { parked: true });
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-measured');

    press();
    fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-held'));
    await waitFor(() => expect(drawnIds()).toEqual([SOLO]));
  });

  it('Settings opens the settings panel', async () => {
    const db = await world();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-measured');

    press();
    fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-settings'));
    await screen.findByTestId('settings');
  });
});
