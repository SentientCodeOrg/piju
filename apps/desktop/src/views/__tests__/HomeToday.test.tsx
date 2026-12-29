import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeToday, useHomeToday, timelineRows } from '../HomeToday';
import type { Db } from '@piju/core/store/db';
import { world, TODAY, ME } from '@piju/core/view/__tests__/world';
import { home } from '@piju/core/view/home';
import type { Card } from '@piju/core/view/cards';
import type { Transport } from '@piju/core/wire/types';

let db: Db;
afterEach(async () => { cleanup(); await db?.close(); db = undefined as unknown as Db; });

function Draw({ tasks, transport, onOpenPlan = vi.fn(), onOpenTask = vi.fn(), onOpenJournal, onRowMenu, onBlockComplete, onEventHidden }: { tasks: Card[]; transport?: Transport; onOpenPlan?: () => void; onOpenJournal?: () => void; onOpenTask?: (task: { tenantId: number; taskId: number }) => void; onRowMenu?: (id: number, anchor: Element | null) => void; onBlockComplete?: (id: number, done: boolean) => void; onEventHidden?: (id: string, hidden: boolean) => void }) {
  const { card, openTask } = useHomeToday({ db, tasks, today: TODAY, now: 570, lens: null, revision: 0, online: !!transport, transport, shown: true });
  return <HomeToday card={card} onOpenTask={id => { void openTask(id, onOpenTask); }} onOpenPlan={onOpenPlan} onOpenJournal={onOpenJournal} onOpenEvent={vi.fn()} onRowMenu={onRowMenu} onBlockComplete={onBlockComplete} onEventHidden={onEventHidden} transport={transport} />;
}

it('draws planned blocks and assigned timed tasks, excluding all-day tasks and work outside My Tasks', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = ? where tenant_id = 1 and id = 1', [ME, TODAY, '10:00']);
  await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = null where tenant_id = 1 and id = 3', [ME, TODAY]);
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes,title) values (1,70,6,?,?,60,?)', [TODAY, '09:00', 'Deep work']);
  const data = await home(db, TODAY, { mineOnly: true });
  const openPlan = vi.fn(), openTask = vi.fn();
  render(<Draw tasks={data.today} onOpenPlan={openPlan} onOpenTask={openTask} />);
  await screen.findByText('Deep work');
  expect(screen.queryByText('Book the hall for the rehearsal')).toBeNull();
  expect(screen.getByTestId('home-today-timeline-now-line')).toBeTruthy();
  fireEvent.click(screen.getByText('Deep work'));
  await waitFor(() => expect(openTask).toHaveBeenCalledWith({ tenantId: 1, taskId: 6 }));
  fireEvent.click(screen.getByText('Plan my day'));
  expect(openPlan).toHaveBeenCalledTimes(1);
});

it('says what is on now, where the free time starts and how much is planned', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = ? where tenant_id = 1 and id = 1', [ME, TODAY, '10:00']);
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes,title) values (1,70,6,?,?,60,?)', [TODAY, '09:00', 'Deep work']);
  const data = await home(db, TODAY, { mineOnly: true });
  render(<Draw tasks={data.today} />);
  await screen.findByText('Deep work');
  await waitFor(() => expect(document.querySelector('[data-today-glance]')?.textContent).toMatch(/Deep work.*free.*11:00.*1h 30m/));
});

it('finds what is next among more than the eight drawn rows', async () => {
  db = await world();
  for (let i = 0; i < 8; i += 1) {
    await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes,title) values (1,?,6,?,?,5,?)', [80 + i, TODAY, `06:${String(i * 5).padStart(2, '0')}`, `Early ${i}`]);
  }
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes,title) values (1,90,6,?,?,60,?)', [TODAY, '14:00', 'Afternoon block']);
  const data = await home(db, TODAY, { mineOnly: true });
  render(<Draw tasks={data.today} />);
  await screen.findByText('Early 0');
  await waitFor(() => expect(document.querySelector('[data-today-glance]')?.textContent).toMatch(/Afternoon block/));
  expect(screen.queryByText('Afternoon block')).toBeNull();
});

it('includes an unassigned timed task listed on the personal board', async () => {
  db = await world();
  await db.run('update spaces set is_personal_mine = 1 where tenant_id = 1 and id = 10');
  render(<Draw tasks={[]} />);
  expect(await screen.findByText('Book the hall for the rehearsal')).toBeTruthy();
});

it('opens task menus from the whole Today row and the dots, and completes a block from its menu', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = ? where tenant_id = 1 and id = 1', [ME, TODAY, '10:00']);
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes,title) values (1,70,6,?,?,60,?)', [TODAY, '09:00', 'Deep work']);
  const menu = vi.fn(), complete = vi.fn();
  render(<Draw tasks={[]} onRowMenu={menu} onBlockComplete={complete} />);
  const task = (await screen.findByText('Send the caterer the final headcount')).closest('[data-today-row]')!;
  fireEvent.contextMenu(task);
  expect(menu).toHaveBeenCalledWith(1, expect.anything());
  fireEvent.click(task.querySelector('[data-row-menu]')!);
  expect(menu).toHaveBeenCalledTimes(2);
  const block = (await screen.findByText('Deep work')).closest('[data-today-row]')!;
  fireEvent.contextMenu(block);
  fireEvent.click(screen.getByRole('menuitem', { name: /mark.*done/i }));
  expect(complete).toHaveBeenCalledWith(70, true);
});

it('draws the server timeline rather than the local due-today list', async () => {
  db = await world();
  const transport: Transport = vi.fn(async () => ({ status: 200, headers: {}, body: {
    card: 'today_plan', name: 'Today', glyph: '', face: null, count: 1,
    rows: [{ type: 'gcal', title: 'Server meeting', time: '10:00', minutes: 60, taskId: null, blockId: null, eventId: 'meeting-1', url: null }],
    nowLineIndex: 0, overflow: null, empty: 'No plan yet.', run: null, unclosed: null, lastWeek: null, cta: { href: '/plan', label: 'Plan my day' },
  } }));
  render(<Draw tasks={(await home(db, TODAY)).today} transport={transport} />);
  await screen.findByText('Server meeting');
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/v1/home/today' }));
  expect(screen.getByTestId('home-today-timeline-row-meeting-1')).toBeTruthy();
  fireEvent.click(screen.getByText('Server meeting'));
  expect(screen.getByRole('dialog', { name: 'Server meeting' })).toBeTruthy();
});

it('offers a meeting menu from right-click and the three dots', async () => {
  db = await world();
  const transport: Transport = vi.fn(async () => ({ status: 200, headers: {}, body: {
    rows: [{ type: 'gcal', title: 'Standup', time: '10:00', minutes: 30, taskId: null, blockId: null,
      eventId: 'meeting-1', eventUrl: 'https://calendar.google.com/event', url: null, muted: false, menued: true }],
    nowLineIndex: 0, overflow: null, empty: null, run: null, unclosed: null, lastWeek: null,
    cta: { href: '/plan', label: 'Plan my day' },
  } }));
  const hidden = vi.fn();
  render(<Draw tasks={[]} transport={transport} onEventHidden={hidden} />);
  const row = (await screen.findByText('Standup')).closest('[data-today-row]')!;
  fireEvent.contextMenu(row);
  fireEvent.click(screen.getByRole('menuitem', { name: /Hide from the calendar/i }));
  expect(hidden).toHaveBeenCalledWith('meeting-1', true);
  fireEvent.click(row.querySelector('[data-row-menu]')!);
  expect(screen.getByRole('menu', { name: 'Standup' })).toBeTruthy();
});

it('opens a meeting with its guests, and hides it from the dialog', async () => {
  db = await world();
  const transport: Transport = vi.fn(async request => {
    if (request.path.startsWith('/api/v1/calendar/event?')) return { status: 200, headers: {}, body: { success: true, event: {
      title: 'Standup', when: 'Today', attendee_count: 1, attendees: [{ name: 'Grace Hopper', status: 'accepted' }] } } };
    return { status: 200, headers: {}, body: { rows: [{ type: 'gcal', title: 'Standup', time: '10:00', minutes: 30, taskId: null, blockId: null,
      eventId: 'meeting-1', eventUrl: null, url: null, muted: false, menued: true }],
    nowLineIndex: 0, overflow: null, empty: null, run: null, unclosed: null, lastWeek: null, cta: { href: '/plan', label: 'Plan my day' } } };
  });
  const hidden = vi.fn(async () => true);
  render(<Draw tasks={[]} transport={transport} onEventHidden={hidden} />);
  fireEvent.click(await screen.findByText('Standup'));
  const dialog = await screen.findByRole('dialog', { name: 'Standup' });
  await waitFor(() => expect(dialog.textContent).toContain('Grace Hopper'));
  fireEvent.click(screen.getByTestId('desktop-google-event-hide'));
  await waitFor(() => expect(hidden).toHaveBeenCalledWith('meeting-1', true));
  await waitFor(() => expect(screen.getByTestId('desktop-google-event-hide').textContent).toContain('Show on the calendar'));
});

it('puts a next-up row beyond the eight-row cap in the overflow', () => {
  const rows = Array.from({ length: 9 }, (_, n) => ({ title: `Row ${n}`, time: `${String(n + 8).padStart(2, '0')}:00`, minutes: 30 }));
  const result = timelineRows(rows as Parameters<typeof timelineRows>[0], 16 * 60);
  expect(result.rows).toHaveLength(8);
  expect(result.nowLineIndex).toBeNull();
  expect(result.overflow).toBe(1);
  expect(result.overflowUpcoming).toBe(true);
});

it('draws Today\'s note offline and a press opens the note here, never the plan', async () => {
  db = await world();
  const openJournal = vi.fn(), openPlan = vi.fn();
  render(<Draw tasks={[]} onOpenPlan={openPlan} onOpenJournal={openJournal} />);

  fireEvent.click(await screen.findByText('Today\'s note'));

  expect(openJournal).toHaveBeenCalledTimes(1);
  expect(openPlan).not.toHaveBeenCalled();
});

it('says Today\'s note in the device\'s words online too, whatever the server\'s card carried', async () => {
  db = await world();
  const transport: Transport = async () => ({ status: 200, headers: {}, body: { rows: [], empty: 'Nothing planned, says the server.', journal: { href: '/notes/today', text: 'Server words' } } });
  render(<Draw tasks={[]} transport={transport} onOpenJournal={vi.fn()} />);

  await screen.findByText('Nothing planned, says the server.');
  expect(screen.getByText('Today\'s note')).toBeTruthy();
  expect(screen.queryByText('Server words')).toBeNull();
});

it('draws no Today\'s note line for a host that cannot open one', async () => {
  db = await world();
  render(<Draw tasks={[]} />);

  await screen.findByText('Plan my day');
  expect(screen.queryByText('Today\'s note')).toBeNull();
});
