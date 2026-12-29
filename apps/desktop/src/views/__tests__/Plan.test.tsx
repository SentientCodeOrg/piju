import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { weekStart } from '@piju/core/when/day';
import { readFileSync } from 'node:fs';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { TODAY, world } from '@piju/core/view/__tests__/world';
import '../../../../../resources/js/web/drag/engine';
import { Plan } from '../Plan';
import { installDesktopContextMenu } from '../../chrome/contextMenu';
import { forgetFlashes, readFlashes } from '../../../../../resources/js/web/chrome/flashStore';
import '../../../../../resources/js/lang/en.js';
import '../../__tests__/wholeScreen';

let db: Db;
beforeAll(() => installDesktopContextMenu());
afterEach(async () => { cleanup(); await db?.close(); try { localStorage.removeItem('app.agenda.zoom'); } catch { /* none */ } });
// These tests measure the clock in natural hours (96px); a reader with no stored rung now opens at 0.8x
// (`MINE_AGENDA_ZOOM_DEFAULT_STEP`, owner 2026-10-12), so pin the natural rung they were written for.
beforeEach(() => { localStorage.setItem('app.agenda.zoom', '2'); });

it('uses the web planner scroll pane and sticky desktop layout', async () => {
  db = await world();
  render(<Plan db={db} today={TODAY} lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  const pane = await screen.findByTestId('desktop-plan');
  expect(pane.classList.contains('tasks-pane')).toBe(true);
  expect(pane.parentElement?.classList.contains('tasks-shell--page')).toBe(true);
  const css = readFileSync('src/styles.css', 'utf8');
  expect(css).toMatch(/\.desktop-plan \.tasks-plan-chrome\s*\{\s*position: sticky/);
  expect(css).toMatch(/\.desktop-plan \.tasks-plan-backlog\s*\{\s*position: sticky/);
});

/** A mouse pointer event the way the engines read it — jsdom has no PointerEvent. */
const pointer = (type: string, y: number, altKey = false) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, altKey, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
};

/** Plan §11c: carry the waiting task "Draft the running order" (task 6) onto the clock at `y`. */
async function carryDraft(): Promise<{ row: Element; canvas: HTMLElement }> {
  fireEvent.click(await screen.findByRole('tab', { name: /Next 7 days/ }));
  const row = (await screen.findByRole('link', { name: 'Draft the running order' })).closest('[data-plan-task]')!;
  const canvas = screen.getByRole('region', { name: 'Day clock' }).querySelector<HTMLElement>('[data-mine-agenda-canvas]')!;
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  canvas.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 500, width: 500, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
  await act(async () => { row.dispatchEvent(pointer('pointerdown', -20)); });
  await act(async () => { canvas.dispatchEvent(pointer('pointermove', 0)); });
  return { row, canvas };
}

it('dropping a waiting task on an hour books one linked block, no menu (plan §11c)', async () => {
  db = await world();
  const onBook = vi.fn(async (): Promise<number | null> => -1);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onSchedule={vi.fn(async () => null)} onBook={onBook} />);
  const { canvas } = await carryDraft();
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
  await waitFor(() => expect(onBook).toHaveBeenCalledTimes(1));
  expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }), '2026-09-08', '08:00', 60);
});

it('with ⌥ held the drop moves the due time instead, and the ghost says so live', async () => {
  db = await world();
  const onBook = vi.fn(async (): Promise<number | null> => -1);
  const onSchedule = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onSchedule={onSchedule} onBook={onBook} />);
  const { canvas } = await carryDraft();
  const says = () => screen.getByTestId('desktop-plan-drop-ghost-says').textContent;
  expect(says()).toBe('Block · 8:00 AM–9:00 AM');
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true })); });
  expect(says()).toBe('Move due to 8:00 AM');
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', altKey: false })); });
  expect(says()).toBe('Block · 8:00 AM–9:00 AM');
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0, true)); });
  await waitFor(() => expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }), { due_date: '2026-09-08', due_time: '08:00' }));
  expect(onBook).not.toHaveBeenCalled();
});

it('holds the grabbing hand for the whole drag and lets it go on drop', async () => {
  db = await world();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  const { canvas } = await carryDraft();
  expect(document.body.classList.contains('tasks-dragging')).toBe(true);
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  const css = readFileSync('../../resources/css/shared/mine.css', 'utf8');
  expect(css).toMatch(/body\.tasks-dragging \* \{ cursor: grabbing !important; \}/);
});

/** `onBook` as DesktopWork's admission leaves it: the block row is in the mirror under its `-seq` id. */
const bookInto = (into: Db, id: number) => vi.fn(async (card: { tenantId: number; id: number }, day: string, start: string, minutes: number) => {
  await into.run('insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (?, ?, ?, null, ?, ?, ?)',
    [card.tenantId, id, card.id, day, start, minutes]);
  return id;
});

const lastUndo = async (message: string) => {
  let offered: ReturnType<typeof readFlashes>[number] | undefined;
  await waitFor(() => { offered = readFlashes().filter(one => one.message === message).at(-1); expect(offered?.action).toBeTruthy(); });
  await act(async () => { offered!.action!.onPress(); });
};

// Review H1: the create settles before the Undo — `adoptBlockWithin()` renumbers the row, or deletes it
// (a task outside the default workspace) and the default feed brings the server's copy back there.
it.each([
  ['renumbered to the server id', 'update time_blocks set id = 900 where tenant_id = 1 and id = -7', { tenantId: 1, blockId: 900 }],
  ['moved to the default workspace', `delete from time_blocks where id = -7;
    insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (2, 901, 6, null, '2026-09-08', '08:00:00', 60)`, { tenantId: 2, blockId: 901 }],
] as const)('Undo after the booked block has synced (%s) still deletes it', async (_name, settle, expected) => {
  forgetFlashes();
  db = await world();
  const onBlock = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={onBlock} onBook={bookInto(db, -7)} />);
  const { canvas } = await carryDraft();
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
  await waitFor(() => expect(readFlashes().some(one => one.message === 'Block added.')).toBe(true));
  for (const statement of settle.split(';')) await db.run(statement);
  await lastUndo('Block added.');
  await waitFor(() => expect(onBlock).toHaveBeenCalledWith({ type: 'block.delete', ...expected }));
});

it('Undo after a drop deletes the block it booked, or puts the due time back', async () => {
  forgetFlashes();
  db = await world();
  const [before] = await db.all<{ due_date: string | null; due_time: string | null }>('select due_date, due_time from tasks where tenant_id = 1 and id = 6');
  const onBlock = vi.fn(async () => null);
  const onSchedule = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={onBlock} onSchedule={onSchedule} onBook={bookInto(db, -7)} />);
  const undo = async (message: string) => {
    let offered: ReturnType<typeof readFlashes>[number] | undefined;
    await waitFor(() => { offered = readFlashes().find(one => one.message === message); expect(offered?.action).toBeTruthy(); });
    await act(async () => { offered!.action!.onPress(); });
  };
  const { canvas } = await carryDraft();
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
  await undo('Block added.');
  await waitFor(() => expect(onBlock).toHaveBeenCalledWith({ type: 'block.delete', tenantId: 1, blockId: -7 }));

  await act(async () => { screen.getByRole('link', { name: 'Draft the running order' }).closest('[data-plan-task]')!.dispatchEvent(pointer('pointerdown', -20)); });
  await act(async () => { canvas.dispatchEvent(pointer('pointermove', 0)); });
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0, true)); });
  await undo('Due time moved.');
  await waitFor(() => expect(onSchedule).toHaveBeenLastCalledWith(expect.objectContaining({ id: 6 }), { due_date: before.due_date, due_time: before.due_time }));
});

it.each([
  ['a ctrl-wheel', (canvas: HTMLElement) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, bubbles: true, cancelable: true }))],
  ['a WebKit gesturechange', (canvas: HTMLElement) => {
    const gesture = (type: string, scale: number) => { const event = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(event, 'scale', { value: scale }); canvas.dispatchEvent(event); };
    gesture('gesturestart', 1); gesture('gesturechange', 1.5); gesture('gestureend', 1.5);
  }],
] as const)('a trackpad pinch over the clock zooms its hours — %s', async (_name, pinch) => {
  db = await world();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await waitFor(() => expect(clock.querySelector('[data-mine-agenda-canvas]')).toBeTruthy());
  const scope = clock.querySelector<HTMLElement>('[data-mine-agenda-scope]')!;
  expect(scope.style.getPropertyValue('--agenda-hour')).toBe('');
  await act(async () => {
    const canvas = clock.querySelector<HTMLElement>('[data-mine-agenda-canvas]')!;
    canvas.dispatchEvent(new Event('pointerover', { bubbles: true }));
    pinch(canvas);
  });
  expect(scope.style.getPropertyValue('--agenda-hour')).toBe('130px');
});

it('with no stored rung the clock opens at 0.8x, and its scope says so for the drag engine', async () => {
  localStorage.removeItem('app.agenda.zoom');
  db = await world();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await waitFor(() => expect(clock.querySelector('[data-mine-agenda-canvas]')).toBeTruthy());
  // The clock mounts after the zoom hook (once the day is read): `agendaDrag.ts` reads this variable.
  await waitFor(() => expect(clock.querySelector<HTMLElement>('[data-mine-agenda-scope]')!.style.getPropertyValue('--agenda-hour')).toBe('77px'));
});

it('next slot books only the estimate still unplanned', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = ?', [501, 1, 3]);
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (?,?,?,?,?,?)',
    [1, 101, 3, '2026-09-08', '08:00', 60]);
  const onBook = vi.fn(async (): Promise<number | null> => -1);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={onBook} />);
  const task = await screen.findByRole('link', { name: 'Book the hall for the rehearsal' });
  fireEvent.click(within(task.closest('[data-plan-task]')!).getByRole('button', { name: 'More actions' }));
  fireEvent.click(within(screen.getByTestId('desktop-plan-row-menu')).getByRole('menuitem', { name: 'Plan the next free slot' }));
  await waitFor(() => expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }), '2026-09-08', '09:00', 30));
});

it('opens the right workspace when two waiting tasks share a numeric id', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ? where id = ?', [501, 12]);
  const onOpenTask = vi.fn();
  render(<Plan db={db} today={TODAY} lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={onOpenTask} onBook={vi.fn(async () => -1)} />);
  fireEvent.click(await screen.findByRole('link', { name: 'Gala twelve' }));
  fireEvent.click(screen.getByRole('tab', { name: /No date/ }));
  fireEvent.click(await screen.findByRole('link', { name: 'Sign off the seating plan' }));
  expect(onOpenTask.mock.calls.map(([card]) => `${card.tenantId}:${card.id}`)).toEqual(['1:12', '2:12']);
});

it('keeps online reviews unavailable with a connection note while offline', async () => {
  db = await world();
  render(<Plan db={db} today={TODAY} lens={null} revision={0} locked={false} online={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  await screen.findByTestId('desktop-plan');
  expect(screen.queryByRole('button', { name: 'Close the day' })).toBeNull();
  expect(screen.getByText('Needs a connection')).toBeTruthy();
});

it('opens the backlog menu beside a right-clicked row instead of a modal', async () => {
  db = await world();
  const onOpenTask = vi.fn();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={onOpenTask} onFocus={vi.fn()} onBook={vi.fn(async () => -1)} />);
  fireEvent.click(await screen.findByRole('tab', { name: /Next 7 days/ }));
  const row = (await screen.findByRole('link', { name: 'Draft the running order' })).closest('[data-plan-task]')!;
  fireEvent.contextMenu(row, { clientX: 120, clientY: 180 });
  const menu = screen.getByTestId('desktop-plan-row-menu');
  expect(menu.getAttribute('role')).toBe('menu');
  expect(menu.style.left).toBe('120px');
  expect(screen.queryByRole('dialog', { name: 'Draft the running order' })).toBeNull();
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open task' }));
  expect(onOpenTask).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }));
});

it('keeps due tasks in the backlog rather than duplicating them in the all-day band', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = ?', [501, 1, 4]);
  render(<Plan db={db} today={TODAY} lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  expect(await screen.findByRole('link', { name: 'Programmes at the printer' })).toBeTruthy();
  expect(screen.getByTestId('mine-agenda-band').textContent).not.toContain('Programmes at the printer');
});


it('shares the web date jump, Today shortcut, zoom, and week controls', async () => {
  db = await world();
  const onDay = vi.fn();
  render(<Plan db={db} today="2026-09-09" day="2026-09-10" lens={null} revision={0} locked={false}
    onDay={onDay} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  await screen.findByText('Planned 0h');
  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  expect(onDay).toHaveBeenCalledWith('2026-09-09');
  expect(screen.getByRole('button', { name: 'Taller hours' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Full week/ }));
  expect(localStorage.getItem('app.plan.week')).toBe('full');
});

it('shows and opens linked blocks outside the working hours', async () => {
  db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,71,6,?,?,30)', ['2026-09-08', '06:00']);
  const onOpenTaskRef = vi.fn();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onOpenTaskRef={onOpenTaskRef} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await within(clock).findAllByText('Draft the running order');
  fireEvent.click(clock.querySelector('[data-block-id="71"]')!);
  expect(onOpenTaskRef).toHaveBeenCalledWith({ tenantId: 1, taskId: 6 });
});

it('uses the saved work window for the calendar folds', async () => {
  db = await world();
  await db.run('insert into compose_prefs (id,work_start,work_end,chosen) values (1,600,1080,1)');
  // A block in each stretch, so no mid-day fold (plan §11) turns an hour `quiet`.
  await db.run("insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (1,91,'2026-09-08','10:00',30),(1,92,'2026-09-08','12:00',30),(1,93,'2026-09-08','14:00',30),(1,94,'2026-09-08','16:00',30)");
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  await screen.findByText('Planned 2h');
  expect(document.querySelector('[data-mine-agenda-hour="9"]')?.getAttribute('data-band')).toBe('early');
  expect(document.querySelector('[data-mine-agenda-hour="10"]')?.getAttribute('data-band')).toBe('open');
  expect(document.querySelector('[data-mine-agenda-hour="18"]')?.getAttribute('data-band')).toBe('late');
});


it('does not reload the plan when an empty local calendar rerenders', async () => {
  db = await world();
  const all = vi.spyOn(db, 'all');
  render(<Plan db={db} today="2026-09-09" day="2026-09-10" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  await screen.findByText('Planned 0h');
  const reads = all.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(all.mock.calls.length).toBe(reads);
});

it('resizes a block through the real pointer engine after the asynchronous plan load', async () => {
  db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,71,6,?,?,60)', ['2026-09-08', '09:00']);
  const onBlock = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={onBlock} onBook={vi.fn(async () => -1)} />);
  await within(screen.getByRole('region', { name: 'Day clock' })).findAllByText('Draft the running order');
  const block = document.querySelector('[data-block-id="71"]')!.closest('[data-mine-agenda-block]')!;
  const grip = block.querySelector('[data-mine-agenda-grip="bottom"]')!;
  const canvas = block.closest('[data-mine-agenda-canvas]')!;
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  const pointer = (type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    return event;
  };
  await act(async () => {});
  const originalHit = document.elementFromPoint;
  document.elementFromPoint = () => canvas;
  grip.dispatchEvent(pointer('pointerdown', 100));
  await act(async () => { grip.dispatchEvent(pointer('pointermove', 148)); });
  await act(async () => { document.dispatchEvent(pointer('pointerup', 148)); });
  document.elementFromPoint = originalHit;
  await waitFor(() => expect(onBlock).toHaveBeenCalledWith({ type: 'block.resize', tenantId: 1, blockId: 71, durationMinutes: 90 }));
});

it.each([
  ['bottom', 48, '09:00', 90],
  ['top', -48, '08:30', 90],
] as const)('resizes a scheduled task from its %s grip', async (edge, delta, time, minutes) => {
  db = await world();
  await db.run('update tasks set due_time = ?, duration_minutes = ? where tenant_id = 1 and id = 6', ['09:00', 60]);
  const onSchedule = vi.fn(async () => null), onOpenTask = vi.fn();
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={onOpenTask} onSchedule={onSchedule} onBlock={vi.fn(async () => null)} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await within(clock).findByText('Draft the running order');
  const chip = clock.querySelector('[data-mine-agenda-block]')!;
  const grip = chip.querySelector(`[data-mine-agenda-grip="${edge}"]`)!;
  const canvas = chip.closest('[data-mine-agenda-canvas]')!;
  await act(async () => {});
  const originalHit = document.elementFromPoint;
  document.elementFromPoint = () => canvas;
  const pointer = (type: string, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    return event;
  };
  try {
    grip.dispatchEvent(pointer('pointerdown', 100));
    await act(async () => { grip.dispatchEvent(pointer('pointermove', 100 + delta)); });
    await act(async () => { document.dispatchEvent(pointer('pointerup', 100 + delta)); });
    await waitFor(() => expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 6, tenantId: 1 }), { duration_minutes: minutes, ...(edge === 'top' ? { due_time: time } : {}) }));
    expect(onOpenTask).not.toHaveBeenCalled();
  } finally { document.elementFromPoint = originalHit; }
});

it('includes Google meetings in the day clock and opens their details', async () => {
  db = await world();
  const transport: import('@piju/core/wire/types').Transport = vi.fn(async request => ({ status: 200, headers: {}, body: request.path.startsWith('/api/v1/calendar/chips') ? {
    google: [{ id: null, event_id: 'meeting-1', title: 'Google planning meeting', type: 'gcal', due: '2026-09-08', start: null,
      time: '10:00', minutes: 60, color: null, context: 'Work' }], subscribed: [],
  } : {} }));
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false} online transport={transport}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onBook={vi.fn(async () => -1)} />);
  fireEvent.click(await within(screen.getByRole('region', { name: 'Day clock' })).findByText('Google planning meeting'));
  expect(screen.getByRole('dialog', { name: 'Google planning meeting' })).toBeTruthy();
});

it('right-clicking anywhere on a clock block or task chip opens its menu at the pointer', async () => {
  db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,72,6,?,?,30)', ['2026-09-08', '09:00']);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await within(clock).findAllByText('Draft the running order');
  fireEvent.contextMenu(clock.querySelector('[data-block-id="72"]')!, { clientX: 300, clientY: 260 });
  const menu = await screen.findByTestId('mine-agenda-block-menu');
  expect(menu.style.left).toBe('300px');
});

it('quick-adds a task from a bare hour: title, day, time and length reach onCreate', async () => {
  db = await world();
  const onCreate = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} />);
  const canvas = await waitFor(() => { const one = document.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  fireEvent.click(canvas, { clientY: 96 });
  const field = await screen.findByTestId('mine-agenda-compose-field');
  // The DEFAULT path: the chip untouched names its first row, and that is where the task goes, at the length shown.
  expect((await screen.findByTestId('mine-agenda-compose-space')).textContent).toContain('Gala');
  fireEvent.change(field, { target: { value: 'Call the caterer' } });
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Call the caterer', '2026-09-08',
    expect.objectContaining({ time: '09:00', minutes: 60, description: null, priority: null, space: expect.objectContaining({ tenantId: 1, spaceId: 10, name: 'Gala' }) })));
  // It stays open for the next, and says what it did.
  await waitFor(() => expect(screen.getByTestId('mine-agenda-compose-notice').textContent).toBe('✓ Added “Call the caterer” · 09:00'));
});

it('the all-day band\'s + opens the same popover, date-only, and creates an untimed task', async () => {
  db = await world();
  const onCreate = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} />);
  fireEvent.click(await screen.findByTestId('mine-agenda-band-add-2026-09-08'));
  const field = await screen.findByTestId('mine-agenda-band-composer-field-field');
  expect(screen.getByTestId('mine-agenda-band-composer-field-clock').textContent).not.toContain(':');
  expect(screen.queryByTestId('mine-agenda-band-composer-field-duration')).toBeNull();
  expect(screen.queryByTestId('mine-agenda-band-composer-field-modes')).toBeNull();
  expect((await screen.findByTestId('mine-agenda-band-composer-field-space')).textContent).toContain('Gala');
  fireEvent.change(field, { target: { value: 'Renew the licence' } });
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Renew the licence', '2026-09-08',
    expect.objectContaining({ description: null, priority: null, space: expect.objectContaining({ tenantId: 1, spaceId: 10 }) })));
});

it('the popover sends its description, chosen length and priority, and its button submits', async () => {
  db = await world();
  const onCreate = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} />);
  const canvas = await waitFor(() => { const one = document.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  fireEvent.click(canvas, { clientY: 96 });
  fireEvent.change(await screen.findByTestId('mine-agenda-compose-field'), { target: { value: 'Call the caterer' } });
  fireEvent.change(screen.getByTestId('mine-agenda-compose-description'), { target: { value: 'Ask about vegan options' } });
  fireEvent.click(screen.getByTestId('mine-agenda-compose-duration'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-duration-45'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-priority'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-priority-urgent'));
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-compose-submit')); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Call the caterer', '2026-09-08',
    expect.objectContaining({ time: '09:00', minutes: 45, description: 'Ask about vegan options', priority: 'urgent' })));
});

it('the space chip lists the local boards and the picked one reaches onCreate with its workspace', async () => {
  db = await world();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 910, 'Gala board', 'team', 0)");
  const onCreate = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} />);
  const canvas = await waitFor(() => { const one = document.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  fireEvent.click(canvas, { clientY: 96 });
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-space'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-space-1:910'));
  fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Book the hall' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-compose-submit')); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Book the hall', '2026-09-08', expect.objectContaining({ space: expect.objectContaining({ spaceId: 910, tenantId: 1 }) })));
});

/** Gala's own board: sections 100–102, labels 900 and 902, and the people of its workspace. */
async function openTimedPopover(onCreate: (title: string, day: string, clock?: unknown) => Promise<string | null>, over: Record<string, unknown> = {}) {
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} {...over} />);
  const canvas = await waitFor(() => { const one = document.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  fireEvent.click(canvas, { clientY: 96 });
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-space'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-space-1:10'));
}

it('the `+` menu offers the chosen board\'s sections, labels and people, and no Attachment', async () => {
  db = await world();
  await openTimedPopover(vi.fn(async () => null));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  expect(screen.getByTestId('mine-agenda-compose-more-section')).toBeTruthy();
  expect(screen.getByTestId('mine-agenda-compose-more-label')).toBeTruthy();
  expect(screen.getByTestId('mine-agenda-compose-more-assignee')).toBeTruthy();
  expect(screen.getByTestId('mine-agenda-compose-more-repeat')).toBeTruthy();
  // A file waits on the task's server id, which a popover create has no channel for.
  expect(screen.queryByTestId('mine-agenda-compose-more-attachment')).toBeNull();
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-section'));
  expect(await screen.findByTestId('mine-agenda-compose-section-panel-row-101')).toBeTruthy();
});

it('section, labels, assignee, repeat and priority reach onCreate with the chosen board', async () => {
  db = await world();
  const onCreate = vi.fn(async () => null);
  await openTimedPopover(onCreate);
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-section'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-section-panel-row-101'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-label'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-label-panel-row-900'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-label-panel-row-902'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-assignee'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-people-panel-row-502'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-repeat'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-repeat-weekdays'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-priority'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-priority-high'));
  fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Call the caterer' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-compose-submit')); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Call the caterer', '2026-09-08', expect.objectContaining({
    time: '09:00',
    priority: 'high',
    space: expect.objectContaining({ spaceId: 10, tenantId: 1 }),
    fields: { section_id: 101, label_ids: [900, 902], assigned_to: 502, repeat: { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' } },
  })));
});

it('changing the space clears the section, and the create then carries none', async () => {
  db = await world();
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 910, 'Gala board', 'team', 0)");
  const onCreate = vi.fn(async () => null);
  await openTimedPopover(onCreate);
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-section'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-section-panel-row-101'));
  expect(screen.getByTestId('mine-agenda-compose-section-chip')).toBeTruthy();
  fireEvent.click(screen.getByTestId('mine-agenda-compose-space'));
  fireEvent.click(await screen.findByTestId('mine-agenda-compose-space-1:910'));
  expect(screen.queryByTestId('mine-agenda-compose-section-chip')).toBeNull();
  fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Book the hall' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-compose-submit')); });
  await waitFor(() => expect(onCreate).toHaveBeenCalled());
  expect((onCreate.mock.calls[0] as unknown[])[2]).not.toHaveProperty('fields', expect.anything());
});

it('block mode dims the menu and never sends it; the block call is the block\'s own', async () => {
  db = await world();
  const onBlock = vi.fn(async () => null);
  const onCreate = vi.fn(async () => null);
  await openTimedPopover(onCreate, { onBlock });
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-more-repeat'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-repeat-daily'));
  fireEvent.click(screen.getByTestId('mine-agenda-compose-mode-block'));
  expect((screen.getByTestId('mine-agenda-compose-more') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByTestId('mine-agenda-compose-field'), { target: { value: 'Focus' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-compose-submit')); });
  await waitFor(() => expect(onBlock).toHaveBeenCalledTimes(1));
  expect(onCreate).not.toHaveBeenCalled();
  expect(JSON.stringify(onBlock.mock.calls[0])).not.toContain('repeat');
});

it('the all-day band\'s popover carries the same fields to onCreate', async () => {
  db = await world();
  const onCreate = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onCreate={onCreate} onBook={vi.fn(async () => -1)} />);
  fireEvent.click(await screen.findByTestId('mine-agenda-band-add-2026-09-08'));
  fireEvent.click(await screen.findByTestId('mine-agenda-band-composer-field-space'));
  fireEvent.click(await screen.findByTestId('mine-agenda-band-composer-field-space-1:10'));
  fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-more'));
  fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-more-section'));
  fireEvent.click(await screen.findByTestId('mine-agenda-band-composer-field-section-panel-row-100'));
  fireEvent.change(screen.getByTestId('mine-agenda-band-composer-field-field'), { target: { value: 'Renew the licence' } });
  await act(async () => { fireEvent.click(screen.getByTestId('mine-agenda-band-composer-field-submit')); });
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Renew the licence', '2026-09-08', expect.objectContaining({ fields: { section_id: 100 } })));
});

// Owner, §11c: a due chip already on the desktop clock behaves as the web's — a drag moves its due
// time, ⌥ books a block, the ghost says which, and both offer Undo. Read-only chips stay put.
it('a due chip on the clock: dragging moves its due time, ⌥ books a block, and Undo reverts each', async () => {
  forgetFlashes();
  db = await world();
  await db.run(`update tasks set due_date = '2026-09-08', due_time = '10:30' where tenant_id = 1 and id = 6`);
  const onBlock = vi.fn(async () => null);
  const onSchedule = vi.fn(async () => null);
  const onBook = bookInto(db, -8);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={onBlock} onSchedule={onSchedule} onBook={onBook} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await within(clock).findByText('Draft the running order');
  const canvas = clock.querySelector<HTMLElement>('[data-mine-agenda-canvas]')!;
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).toBe('480'));
  canvas.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 500, width: 500, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
  const chip = () => canvas.querySelector<HTMLElement>('[data-mine-cal-chip][data-task-id]')!;
  // Live hit-testing, so `agendaDrag.ts` WOULD move the chip too were `[data-plan-clock]` not refusing it.
  const originalHit = document.elementFromPoint;
  document.elementFromPoint = () => canvas;
  onTestFinished(() => { document.elementFromPoint = originalHit; });
  const carry = async (alt: boolean) => {
    await act(async () => { chip().dispatchEvent(pointer('pointerdown', 5)); });
    await act(async () => { canvas.dispatchEvent(pointer('pointermove', 0, alt)); });
  };

  await carry(false);
  expect(screen.getByTestId('desktop-plan-drop-ghost-says').textContent).toBe('Move due to 8:00 AM');
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0)); });
  await waitFor(() => expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }), { due_date: '2026-09-08', due_time: '08:00' }));
  expect(onBook).not.toHaveBeenCalled();
  expect(onSchedule).toHaveBeenCalledTimes(1);
  await lastUndo('Due time moved.');
  await waitFor(() => expect(onSchedule).toHaveBeenLastCalledWith(expect.objectContaining({ id: 6 }), { due_date: '2026-09-08', due_time: '10:30' }));

  await carry(true);
  expect(screen.getByTestId('desktop-plan-drop-ghost-says').textContent).toMatch(/^Block · 8:00 AM/);
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0, true)); });
  await waitFor(() => expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }), '2026-09-08', '08:00', expect.any(Number)));
  expect(onSchedule).toHaveBeenCalledTimes(2);
  await lastUndo('Block added.');
  await waitFor(() => expect(onBlock).toHaveBeenCalledWith({ type: 'block.delete', tenantId: 1, blockId: -8 }));
  // Two drags and two Undos, ~15 awaited steps: ~170 ms alone, past 5 s on a loaded full run (CPU, not a hang).
}, 20_000);

it('a read-only due chip on the clock does not drag', async () => {
  db = await world();
  await db.run(`update tasks set due_date = '2026-09-08', due_time = '10:30' where tenant_id = 1 and id = 6`);
  const onSchedule = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  await within(clock).findByText('Draft the running order');
  const canvas = clock.querySelector<HTMLElement>('[data-mine-agenda-canvas]')!;
  expect(canvas.querySelector('[data-mine-cal-chip][data-task-id]')).toBeTruthy();
  canvas.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 500, width: 500, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
  await act(async () => { canvas.querySelector<HTMLElement>('[data-mine-cal-chip][data-task-id]')!.dispatchEvent(pointer('pointerdown', 5)); });
  await act(async () => { canvas.dispatchEvent(pointer('pointermove', 0)); });
  expect(screen.queryByTestId('desktop-plan-drop-ghost')).toBeNull();
  expect(onSchedule).not.toHaveBeenCalled();
});

// Review L1: the store may hold `H:i:s` (an older server's feed); ScheduleRequest takes `H:i` only.
it('Undo of a ⌥ move sends the old due time back as H:i', async () => {
  forgetFlashes();
  db = await world();
  await db.run(`update tasks set due_date = '2026-09-10', due_time = '10:30:00' where tenant_id = 1 and id = 6`);
  const onSchedule = vi.fn(async () => null);
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onSchedule={onSchedule} onBook={vi.fn(async () => -1)} />);
  const { canvas } = await carryDraft();
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', 0, true)); });
  await lastUndo('Due time moved.');
  await waitFor(() => expect(onSchedule).toHaveBeenLastCalledWith(expect.objectContaining({ id: 6 }), { due_date: '2026-09-10', due_time: '10:30' }));
});

// Review M2: a lock (or any re-arm) mid-drag must not strand the ghost or the grabbing hand.
it('locking mid-drag drops the ghost and the grabbing hand', async () => {
  db = await world();
  const props = { db, today: TODAY, day: '2026-09-08', lens: null, revision: 0, onDay: vi.fn(), onOpenTask: vi.fn(), onBook: vi.fn(async () => -1) };
  const { rerender } = render(<Plan {...props} locked={false} />);
  await carryDraft();
  expect(screen.getByTestId('desktop-plan-drop-ghost')).toBeTruthy();
  rerender(<Plan {...props} locked />);
  expect(screen.queryByTestId('desktop-plan-drop-ghost')).toBeNull();
  expect(document.body.classList.contains('tasks-dragging')).toBe(false);
});

// Plan §11 — free time and mid-day folds on the desktop's clock, from the same web pieces.
async function foldedDay(over: { day?: string; reuse?: boolean; onBook?: (...args: unknown[]) => Promise<number | null> } = {}) {
  if (!over.reuse) db = await world();
  // 08:00–09:00 and 13:00–14:00 booked in the default 08:00–20:00 window: 09–13 folds; 14–20 runs to the edge and does not.
  await db.run('insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (1,81,?,?,60),(1,82,?,?,60)', [over.day ?? '2026-09-08', '08:00', over.day ?? '2026-09-08', '13:00']);
  render(<Plan db={db} today={TODAY} day={over.day ?? '2026-09-08'} lens={null} revision={0} locked={false}
    onDay={vi.fn()} onOpenTask={vi.fn()} onSchedule={vi.fn(async () => null)} onBook={over.onBook ?? vi.fn(async () => -1)} />);
  const canvas = await waitFor(() => {
    const found = screen.getByRole('region', { name: 'Day clock' }).querySelector<HTMLElement>('[data-mine-agenda-canvas]');
    expect(found?.querySelector('[data-block-id="82"]')).toBeTruthy();
    return found!;
  });
  canvas.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 500, width: 500, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
  return canvas;
}
const rowsOf = (canvas: Element) => canvas.getAttribute('data-row-tops')?.split(',').map(Number);
const blockTopOf = (canvas: Element, id: number) => getComputedStyle(canvas.querySelector(`[data-block-id="${id}"]`)!.closest('[data-mine-agenda-block]')!).top;

it('labels the free gaps and folds the long ones, a block after a fold drawn where the rows put it (plan §11)', async () => {
  const canvas = await foldedDay();
  await waitFor(() => expect([...canvas.querySelectorAll('[data-plan-free]')].map(one => one.textContent)).toEqual(['4h free', '6h free']));
  const rows = rowsOf(canvas)!;
  expect(canvas.querySelectorAll('[data-mine-agenda-quiet]')).toHaveLength(1);
  expect(blockTopOf(canvas, 82)).toBe(`${rows[13]}px`);
  expect(rows[13]).toBeLessThan(5 * (rows[9] - rows[8]));
});

// Owner, 2026-09-29: a timed task is busy for its drawn length, and one after 20:00 stretches the day to it.
it('a timed task after the window is booked: the gap up to it is labelled and folds (plan §11)', async () => {
  db = await world();
  await db.run('update tasks set due_time = ?, duration_minutes = 60 where tenant_id = 1 and id = 6', ['21:00:00']);
  const canvas = await foldedDay({ reuse: true });
  await waitFor(() => expect([...canvas.querySelectorAll('[data-plan-free]')].map(one => one.textContent)).toEqual(['4h free', '7h free']));
  expect([...canvas.querySelectorAll('[data-mine-agenda-quiet]')].map(one => one.getAttribute('data-mine-agenda-quiet'))).toEqual(['540', '840']);
});

// Owner, 2026-09-29: a bare due time is a deadline — it neither takes free time nor stretches the day.
it('a timed task without a duration is not booked (plan §11)', async () => {
  db = await world();
  await db.run('update tasks set due_time = ?, duration_minutes = null where tenant_id = 1 and id = 6', ['21:00:00']);
  const canvas = await foldedDay({ reuse: true });
  await waitFor(() => expect([...canvas.querySelectorAll('[data-plan-free]')].map(one => one.textContent)).toEqual(['4h free', '6h free']));
});

it('a past day draws no free time and folds nothing', async () => {
  const canvas = await foldedDay({ day: '2026-09-01' });
  expect(canvas.querySelector('[data-plan-free]')).toBeNull();
  expect(canvas.getAttribute('data-row-tops')).toBeNull();
});

it('a fold opens after a 350 ms dwell while dragging', async () => {
  const canvas = await foldedDay();
  const rows = rowsOf(canvas)!;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    document.body.classList.add('tasks-dragging');
    act(() => { document.dispatchEvent(pointer('pointermove', rows[9] + 4)); });
    act(() => { vi.advanceTimersByTime(349); });
    expect(canvas.querySelectorAll('[data-mine-agenda-quiet]')).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(canvas.querySelectorAll('[data-mine-agenda-quiet]')).toHaveLength(0);
  } finally {
    document.body.classList.remove('tasks-dragging');
    vi.useRealTimers();
  }
});

it('a backlog drop past a fold books the minute drawn under the pointer', async () => {
  const onBook = vi.fn(async (): Promise<number | null> => -1);
  const canvas = await foldedDay({ onBook });
  const rows = rowsOf(canvas)!;
  fireEvent.click(await screen.findByRole('tab', { name: /Next 7 days/ }));
  const row = (await screen.findByRole('link', { name: 'Draft the running order' })).closest('[data-plan-task]')!;
  const y = rows[13] + (rows[14] - rows[13]) / 2;
  await act(async () => { row.dispatchEvent(pointer('pointerdown', -20)); });
  await act(async () => { canvas.dispatchEvent(pointer('pointermove', y)); });
  expect(screen.getByTestId('desktop-plan-drop-ghost').style.top).toBe(`${rows[13] + (rows[14] - rows[13]) / 2}px`);
  await act(async () => { canvas.dispatchEvent(pointer('pointerup', y)); });
  await waitFor(() => expect(onBook).toHaveBeenCalledTimes(1));
  expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }), '2026-09-08', '13:30', 60);
  // ~150 ms alone; timed out at 5 s under a loaded full run (CPU, not a hang).
}, 20_000);

it.each([[true], [false]])('a block on the clock offers Repeat… only online, and a save re-reads the week (online %s)', async online => {
  db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (?,?,?,?,?,?)', [1, 70, 3, '2026-09-08', '10:00', 60]);
  const asked: string[] = [];
  const posted: string[] = [];
  const transport: Transport = async request => {
    asked.push(request.path);
    if (request.path === '/api/v1/calendar/chips') return { status: 200, headers: {}, body: {
      google: [], subscribed: [], blocks: { '2026-09-08': [{ block_id: 70, block_task_do: true, recurrence: null }] },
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
  onTestFinished(() => {
    Object.defineProperty(prototype, 'showModal', { configurable: true, value: show });
    Object.defineProperty(prototype, 'close', { configurable: true, value: close });
  });
  render(<Plan db={db} today={TODAY} day="2026-09-08" lens={null} revision={0} locked={false} online={online} transport={transport}
    onDay={vi.fn()} onOpenTask={vi.fn()} onBlock={vi.fn(async () => null)} onBook={vi.fn(async () => -1)} />);
  const clock = screen.getByRole('region', { name: 'Day clock' });
  const more = await waitFor(() => { const found = clock.querySelector<HTMLElement>('[data-row-menu-block="70"]'); expect(found).toBeTruthy(); return found!; });
  if (online) await waitFor(() => expect(asked).toContain('/api/v1/calendar/chips'));
  fireEvent.click(more);
  const menu = await screen.findByTestId('mine-agenda-block-menu');
  if (!online) { expect(within(menu).queryByRole('menuitem', { name: 'Repeat…' })).toBeNull(); return; }
  fireEvent.click(await within(menu).findByRole('menuitem', { name: 'Repeat…' }));
  await screen.findByTestId('desktop-block-repeat');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(posted).toContain('/api/v1/blocks/70/repeat'));
  await waitFor(() => expect(asked.slice(asked.indexOf('/api/v1/blocks/70/repeat'))).toContain('/api/v1/calendar/chips'));
});

/**
 * Today's top priority above the week line (dev-docs/2026-10-19-home-week-and-day-focus.md, Q7): a local read, so it draws
 * offline; the save, the tick and the week editor's save are the host's callbacks.
 */
describe('the top priority row', () => {
  const MONDAY = weekStart(TODAY);
  const row = () => screen.queryByTestId('desktop-plan-priority');
  const mount = async (over: Partial<React.ComponentProps<typeof Plan>> = {}) => {
    db = await world();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [TODAY, 'Ship the gala', 3, 1]);
    await db.run('insert into week_intentions (monday, position, title) values (?,?,?)', [MONDAY, 1, 'Close the Q4 budget']);
    return render(<Plan db={db} today={TODAY} lens={null} revision={0} locked={false}
      onDay={vi.fn()} onOpenTask={vi.fn()} onBook={vi.fn(async () => -1)} {...over} />);
  };

  it('draws on today and not on another day', async () => {
    await mount();
    await waitFor(() => expect(row()?.textContent).toContain('Ship the gala'));
    cleanup(); await db.close();
    await mount({ day: '2026-09-08' });
    await screen.findByTestId('desktop-plan');
    expect(row()).toBeNull();
  });

  it('saves through onDayFocus with the device\'s today and the stored link, and Unlink sends none', async () => {
    const onDayFocus = vi.fn(async (): Promise<string | null> => null);
    await mount({ onDayFocus });
    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-said'));
    fireEvent.change(await screen.findByPlaceholderText('One sentence: the thing that makes today count'), { target: { value: 'Ship it today' } });
    fireEvent.click(screen.getByTestId('desktop-plan-priority-row-priority-save'));
    await waitFor(() => expect(onDayFocus).toHaveBeenCalledWith({ type: 'day.priority', day: TODAY, title: 'Ship it today', task: { tenantId: 1, id: 3 } }));

    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-said'));
    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-unlink'));
    await waitFor(() => expect(onDayFocus).toHaveBeenLastCalledWith({ type: 'day.priority', day: TODAY, title: 'Ship the gala', task: null }));
  });

  it('draws inert when locked, and the tick runs the Needs-you path on the linked card', async () => {
    const onCommand = vi.fn(async () => true);
    await mount({ onCommand, onDayFocus: vi.fn(async () => null) });
    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-tick'));
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ type: 'task.complete', tenantId: 1, taskId: 3 }));
    cleanup(); await db.close();
    await mount({ locked: true, onCommand, onDayFocus: vi.fn(async () => null) });
    await waitFor(() => expect(row()?.textContent).toContain('Ship the gala'));
    expect(screen.queryByTestId('desktop-plan-priority-row-priority-tick')).toBeNull();
    expect(screen.queryByTestId('desktop-plan-priority-row-priority-said')?.tagName).not.toBe('BUTTON');
  });

  it('a double press on the tick sends one command: the second waits for the first', async () => {
    let release!: () => void;
    const onCommand = vi.fn(() => new Promise<boolean>(resolve => { release = () => resolve(true); }));
    await mount({ onCommand, onDayFocus: vi.fn(async () => null) });
    const tick = await screen.findByTestId('desktop-plan-priority-row-priority-tick');
    fireEvent.click(tick);
    fireEvent.click(tick);
    await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(1));
    await act(async () => { release(); });
    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-tick'));
    await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(2));
  });

  it('sits below the sticky head, not in it: the head keeps its height for the agenda', async () => {
    await mount({ onDayFocus: vi.fn(async () => null) });
    const priority = await screen.findByTestId('desktop-plan-priority');
    expect(priority.closest('.tasks-plan-chrome')).toBeNull();
    expect(priority.parentElement).toBe(screen.getByTestId('desktop-plan'));
  });

  it('opens the week editor from the week line, seeded from the local rows, and saves week.intentions', async () => {
    const onDayFocus = vi.fn(async (): Promise<string | null> => null);
    const transport: Transport = async request => ({ status: 200, headers: {}, body: request.path.startsWith('/api/v1/plan/facts')
      ? { day: TODAY, closeNudge: false, bookend: { monday: MONDAY, isCurrent: true, openOffered: true, openNudge: false, closeOffered: false, closeNudge: false,
          lastMonday: null, lastOffered: false, lastNudge: false, line: 'Close the Q4 budget', more: 0 },
        weekLine: { label: 'What this week is for', said: 'Close the Q4 budget' } }
      : { google: [], subscribed: [], blocks: {} } });
    await mount({ online: true, transport, onDayFocus, onChanged: vi.fn(), onComplete: vi.fn(async () => true), onFlags: vi.fn(async () => true), onOpenTaskRef: vi.fn() });
    const line = await screen.findByRole('button', { name: 'What this week is for' });
    await waitFor(() => expect((line as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(line);
    // Re-found: the boxes remount once the local rows have been read.
    await waitFor(() => expect((screen.getByTestId('desktop-plan-week-open-line-1') as HTMLInputElement).value).toBe('Close the Q4 budget'));
    fireEvent.change(screen.getByTestId('desktop-plan-week-open-line-2'), { target: { value: 'Rest' } });
    fireEvent.click(screen.getByTestId('desktop-plan-week-open-go'));

    await waitFor(() => expect(onDayFocus).toHaveBeenCalledWith({ type: 'week.intentions', monday: MONDAY, titles: ['Close the Q4 budget', 'Rest', '', '', ''] }));
  });
});
