import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import { applyPull, MY_REMINDERS_MARK, REMINDERS_MARK, writeMark } from '@piju/core/store/store';
import type { MyReminderRow, Tombstones } from '@piju/core/wire/types';
import { world, GALA, ME, MARTA } from '@piju/core/view/__tests__/world';
import { createTaskActions } from '../../actions/commands';
import { deviceReminders, reminderAction, sendReminders, SNOOZES_MARK, takeAnswers, type ReminderAnswer } from '../reminders';
import '../../../../../resources/js/lang/en.js';

/** S2a of `dev-docs/2026-09-25-desktop-os-integration.md`: main's side. Rust's tick is `reminders.rs`'s own test. */
const sent = vi.hoisted(() => [] as { schedule: { items: { identifier: string; at: number; body: string; taskId: number }[]; done: string; snooze: string } | null; generation: number }[]);
/** Rust's queue of notification answers, which `reminders_answers` empties (S2b). */
const queued = vi.hoisted(() => [] as ReminderAnswer[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: (typeof sent)[number]) => {
    if (command === 'reminders_schedule') sent.push(args);
    if (command === 'reminders_answers') return queued.splice(0);
  },
}));
/**
 * Fixed at `UTC` — matching every test's own `REMINDERS_MARK` zone — so
 * nothing here depends on the machine's own zone; one test names a different
 * device zone to prove `deviceReminders` rings on it, not `settings.zone`.
 */
const deviceZone = vi.hoisted(() => ({ current: 'UTC' }));
vi.mock('@piju/core/when/clock', async importOriginal => ({
  ...await importOriginal<typeof import('@piju/core/when/clock')>(),
  deviceClock: () => ({ zone: deviceZone.current, today: () => '2026-09-25', time: () => '10:00' }),
}));

const MIN = 60_000;
const NOW = Date.UTC(2026, 8, 25, 10, 0); // 10:00 UTC
const HEX = '0123456789abcdef0123456789abcdef';
let db: Db;

/** A task, and — unless `reminder_offset_minutes` is null — the reader's own offset on it in `my_reminders` (R3: the only source). */
async function task(id: number, fields: Record<string, string | number | null> = {}): Promise<void> {
  const { reminder_offset_minutes: offset = 0, ...rest } = fields;
  const row: Record<string, string | number | null> = {
    tenant_id: GALA, id, space_id: 10, title: `Task ${id}`, type: 'task', priority: 'medium',
    created_by: ME, due_date: '2026-09-25', due_time: '12:00', ...rest,
  };
  const names = Object.keys(row);
  await db.run(`insert into tasks (${names.join(',')}) values (${names.map(() => '?').join(',')})`, Object.values(row));
  if (offset !== null) await db.run('insert into my_reminders (tenant_id, task_id, offset_minutes) values (?, ?, ?)', [GALA, id, offset]);
}

beforeEach(async () => {
  sent.length = 0;
  deviceZone.current = 'UTC';
  db = await world();
  await writeMark(db, MY_REMINDERS_MARK, '1');
  // The account's reminder → push switch is OFF: the desktop is its own channel and rings regardless.
  await writeMark(db, REMINDERS_MARK, JSON.stringify({ zone: 'UTC', all_day_hour: 9, push: false }));
});
afterEach(() => db.close());

describe("this computer's reminders", () => {
  it("rings the core's trigger (parity is core's own test) for the reader's open tasks with an offset", async () => {
    await task(9001, { client_token: HEX, reminder_offset_minutes: 15 });
    await task(9002, { assigned_to: MARTA, reminder_offset_minutes: null }); // somebody else's, no reminder of mine
    await task(9003, { completed_at: '2026-09-24T10:00:00Z' });
    await task(9004, { reminder_offset_minutes: null });
    await sendReminders(db, NOW);
    expect(sent[0].schedule!.items).toEqual([
      { identifier: `piju.r.${HEX}.${Date.UTC(2026, 8, 25, 11, 45) / 1000}`, at: Date.UTC(2026, 8, 25, 11, 45), body: 'Task 9001', taskId: 9001, clientToken: HEX },
    ]);
    expect(sent[0].schedule).toMatchObject({ title: 'A reminder for one of your tasks is due', done: 'Done', snooze: 'Snooze 10 min' });
  });

  it('keeps what fell due under 120 minutes ago (a launch catches it up) and drops anything older', async () => {
    await task(9001, { due_time: '08:30' }); // 90 minutes ago
    await task(9002, { due_time: '07:30' }); // 150 minutes ago
    expect((await deviceReminders(db, NOW)).map(one => one.taskId)).toEqual([9001]);
  });

  it('stops at the nearest 60', async () => {
    for (let n = 0; n < 65; n++) await task(9000 + n, { due_date: '2026-09-26', due_time: `${String(n % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` });
    // A snooze counts against the same 60.
    await reminderAction(db, async () => undefined, { action: 'snooze', identifier: 'x', taskId: 9000, clientToken: null }, NOW);
    const items = await deviceReminders(db, NOW);
    expect(items).toHaveLength(60);
    expect(items[0].at).toBe(NOW + 10 * MIN);
    expect(items.every((one, i) => i === 0 || items[i - 1].at <= one.at)).toBe(true);
  });

  it("rings on this device's own clock, not settings.zone — a reader travelling without their phone", async () => {
    deviceZone.current = 'America/New_York';
    await writeMark(db, REMINDERS_MARK, JSON.stringify({ zone: 'Europe/Rome', all_day_hour: 9, push: false }));
    await task(9001, { due_time: '14:00' });
    const [one] = await deviceReminders(db, NOW);
    expect(one.at).toBe(Date.UTC(2026, 8, 25, 18, 0)); // 14:00 in New York (EDT, UTC-4), not 14:00 in Rome
  });

  it('a signed-out main (or one leaving for another account) sends null — Rust clears what already rang too', async () => {
    await task(9001);
    await sendReminders(null, NOW);
    expect(sent[0].schedule).toBeNull();
  });
});

describe('Done and Snooze', () => {
  const actions = () => createTaskActions({ db, locked: () => false, today: '2026-09-25' });

  it('Done queues task.complete, offline like any write, and the reminder is gone', async () => {
    await task(9001, { client_token: HEX });
    const [one] = await deviceReminders(db, NOW);
    await reminderAction(db, command => actions().execute(command), { action: 'done', identifier: one.identifier, taskId: 9001, clientToken: HEX }, NOW);
    expect((await entries(db, GALA)).map(command => [command.type, command.args?.task_id])).toEqual([['task.complete', 9001]]);
    expect(await deviceReminders(db, NOW)).toEqual([]);
  });

  it('a notification for a task reassigned away from me, with no reminder of mine on it, answers nothing', async () => {
    await task(9001, { client_token: HEX, reminder_offset_minutes: null });
    await db.run('update tasks set assigned_to = ? where id = 9001', [MARTA]);
    const run = vi.fn(async () => undefined);
    await reminderAction(db, run, { action: 'done', identifier: 'x', taskId: 9001, clientToken: HEX }, NOW);
    expect(run).not.toHaveBeenCalled();
    await reminderAction(db, run, { action: 'snooze', identifier: 'x', taskId: 9001, clientToken: HEX }, NOW);
    expect(await deviceReminders(db, NOW)).toEqual([]);
  });

  it('nothing rings for a task completed locally, snoozed or not', async () => {
    await task(9001);
    await reminderAction(db, async () => undefined, { action: 'snooze', identifier: 'x', taskId: 9001, clientToken: null }, NOW);
    await actions().execute({ type: 'task.complete', tenantId: GALA, taskId: 9001 });
    expect(await deviceReminders(db, NOW)).toEqual([]);
  });

  it('S2b: an answer that fails is taken again at the next take, once, and never by another account', async () => {
    await task(9001);
    const done: ReminderAnswer = { action: 'done', identifier: 'x', taskId: 9001, clientToken: null };
    const run = vi.fn(async () => { throw new Error('busy'); });
    queued.push(done);
    expect(await takeAnswers(db, run)).toBe(true);
    expect(await takeAnswers(db, run)).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    expect(await takeAnswers(db, run)).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    // Kept for this db only: another account's take drops it.
    queued.push(done);
    await takeAnswers(db, run);
    const other = await world();
    try {
      expect(await takeAnswers(other, run)).toBe(false);
    } finally {
      await other.close();
    }
    expect(await takeAnswers(db, run)).toBe(false);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('Snooze adds one local trigger 10 minutes out, sends nothing and leaves due_time alone', async () => {
    await task(9001, { due_time: '09:55' });
    const run = vi.fn(async () => undefined);
    await reminderAction(db, run, { action: 'snooze', identifier: 'x', taskId: 9001, clientToken: null }, NOW);
    expect(run).not.toHaveBeenCalled();
    expect(await entries(db, GALA)).toEqual([]);
    expect(await db.get('select due_date, due_time from tasks where id = 9001')).toEqual({ due_date: '2026-09-25', due_time: '09:55' });
    const snoozed = NOW + 10 * MIN;
    expect((await deviceReminders(db, NOW)).map(one => [one.taskId, one.at, one.identifier])).toEqual([
      [9001, Date.UTC(2026, 8, 25, 9, 55), `piju.r.i9001.${Date.UTC(2026, 8, 25, 9, 55) / 1000}`],
      [9001, snoozed, `piju.r.i9001.${snoozed / 1000}`],
    ]);
    // A snooze older than the catch-up window is let go.
    expect(await deviceReminders(db, snoozed + 121 * MIN)).toEqual([]);
    expect(JSON.parse((await db.get<{ at: string }>('select at from marks where name = ?', [SNOOZES_MARK]))!.at)).toHaveLength(1);
  });
});

/** R2 of dev-docs/2026-09-25-multiple-task-reminders.md: once a pull has said, the Mac rings the reader's own set. */
describe('the reader\'s own reminders (my_reminders)', () => {
  const actions = () => createTaskActions({ db, locked: () => false, today: '2026-09-25' });
  const said = (myReminders: MyReminderRow[]) => applyPull(db, GALA, {
    cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: {} as Tombstones, myReminders,
  });

  it('rings an offset and an exact time the reader set, on a task assigned to somebody else, and no legacy offset', async () => {
    await task(9001, { client_token: HEX, assigned_to: MARTA, reminder_offset_minutes: null });
    await task(9002, { reminder_offset_minutes: 15 }); // replaced by the pull's whole set below
    await said([{ tenant_id: GALA, task_id: 9001, offset: 30 }, { tenant_id: GALA, task_id: 9001, at: '2026-09-25T13:00:00Z' }]);

    await sendReminders(db, NOW);
    expect(sent[0].schedule!.items.map(one => [one.taskId, one.at])).toEqual([
      [9001, Date.UTC(2026, 8, 25, 11, 30)], [9001, Date.UTC(2026, 8, 25, 13, 0)],
    ]);

    // Done still answers for it: the reader holds a reminder on it.
    const [one] = await deviceReminders(db, NOW);
    await reminderAction(db, command => actions().execute(command), { action: 'done', identifier: one.identifier, taskId: 9001, clientToken: HEX }, NOW);
    expect((await entries(db, GALA)).map(command => command.type)).toEqual(['task.complete']);
  });

  it('follows the drawer: a queued task.reminders rings at once, and the whole set replaces it on the next pull', async () => {
    await task(9001, { reminder_offset_minutes: null });
    await said([]);
    await actions().execute({ type: 'task.reminders', tenantId: GALA, taskId: 9001, reminders: [{ offset: 60 }] });

    expect((await deviceReminders(db, NOW)).map(one => one.at)).toEqual([Date.UTC(2026, 8, 25, 11, 0)]);
    expect((await entries(db, GALA)).map(command => [command.type, command.args])).toEqual([['task.reminders', { task_id: 9001, reminders: [{ offset: 60 }] }]]);
  });
});
