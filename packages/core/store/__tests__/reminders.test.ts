import { beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../db';
import { freshDb } from '../node';
import { applyPull, HOME_LATEST_MARK, rememberMe, rememberWorkspaces, writeMark, type Applicable } from '../store';
import { claim, settle as settleBatch } from '../queue';
import { fixedRandom } from '../../wire/__tests__/fixtures';
import { deleteTask } from '../../actions/write';
import { remindersFor, wantedReminders } from '../reminders';
import { setReminders } from '../../actions/write';
import { drawer } from '../../view/drawer';
import type { CommandType, MyReminderRow, ReminderSettings, Tombstones } from '../../wire/types';

const ME = 7;
const NOW = Date.UTC(2026, 8, 25, 8, 0); // 10:00 in Rome
const HEX = '0123456789abcdef0123456789abcdef';

let db: Db;

async function settle(reminders: ReminderSettings, myReminders?: MyReminderRow[], tenantId = 1): Promise<void> {
  const pull: Applicable = {
    cursor: 'c1', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
    tombstones: {} as Tombstones, reminders, myReminders,
  };

  await applyPull(db, tenantId, pull);
}

async function task(id: number, fields: Record<string, string | number | null>): Promise<void> {
  const row: Record<string, string | number | null> = {
    tenant_id: 1, id, space_id: 10, title: `Task ${id}`, type: 'task', priority: 'medium',
    created_by: ME, due_date: '2026-09-25', due_time: '12:00', ...fields,
  };
  const names = Object.keys(row);

  await db.run(`insert into tasks (${names.join(',')}) values (${names.map(() => '?').join(',')})`, Object.values(row));
}

/** The reader's own "on time" reminder on each task, as `my_reminders` sends it. */
const onTime = (...ids: number[]): MyReminderRow[] => ids.map((id) => ({ tenant_id: 1, task_id: id, offset: 0 }));

beforeEach(async () => {
  db = await freshDb();
  await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
});

describe('wantedReminders', () => {
  it('returns nothing before a pull has said, or with reminder push off', async () => {
    await task(1, {});
    expect(await wantedReminders(db, NOW)).toEqual([]);

    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: false }, onTime(1));
    expect(await wantedReminders(db, NOW)).toEqual([]);
  });

  it('R3: no fallback — before my_reminders has arrived, the legacy local column rings nothing', async () => {
    await task(1, { reminder_offset_minutes: 0 });
    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: true });

    expect(await wantedReminders(db, NOW)).toEqual([]);

    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: true }, onTime(1));
    expect((await wantedReminders(db, NOW)).map((w) => w.taskId)).toEqual([1]);
  });

  it('R3: a task row without reminder_offset_minutes applies cleanly, and clears a stale local one', async () => {
    await task(1, { reminder_offset_minutes: 30 }); // what a pre-R3 pull left behind
    await applyPull(db, 1, {
      cursor: 'c1', reset: false, spaces: [], sections: [], links: [], labels: [], tombstones: {} as Tombstones,
      tasks: [{
        id: 1, space_id: 10, parent_task_id: null, title: 'No legacy key', description: null, client_token: null,
        type: 'task', assigned_to: null, start_date: null, due_date: '2026-09-25', due_time: '14:00',
        duration_minutes: null, priority: 'medium', completed_at: null, updated_at: null,
      }],
      reminders: { zone: 'Europe/Rome', all_day_hour: 9, push: true }, myReminders: onTime(1),
    });

    expect(await db.get('select title, reminder_offset_minutes from tasks where id = 1'))
      .toEqual({ title: 'No legacy key', reminder_offset_minutes: null });
    expect((await wantedReminders(db, NOW)).map((w) => w.at)).toEqual([Date.UTC(2026, 8, 25, 12, 0)]);
  });

  it('a channel of its own (the desktop) ignores the reminder → push switch', async () => {
    await task(1, {});
    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: false }, onTime(1));
    expect((await wantedReminders(db, NOW, 60, false)).map((w) => w.taskId)).toEqual([1]);
  });

  it("keeps only the reader's open, future, non-demo reminders, nearest first", async () => {
    await writeMark(db, HOME_LATEST_MARK, JSON.stringify({ assigned: [], demo_spaces: [99], space_cards: {} }));

    await task(1, { due_time: '14:00', client_token: HEX });
    await task(2, { due_time: '11:00', client_token: 'ai-3f2a' });
    await task(3, { due_time: null, due_date: '2026-09-26' }); // all-day, 09:00 Rome
    await task(4, { assigned_to: 99 }); // somebody else's: no row in my set
    await task(5, { created_by: 99, assigned_to: ME });
    await task(6, { completed_at: '2026-09-24T10:00:00Z' });
    await task(7, { space_id: 99 }); // demo board
    await task(8, { due_time: '09:00' }); // already past
    await task(9, {}); // no reminder at all
    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: true }, onTime(1, 2, 3, 5, 6, 7, 8));

    const wanted = await wantedReminders(db, NOW);

    expect(wanted.map((w) => w.taskId)).toEqual([2, 5, 1, 3]);
    expect(wanted[0]).toEqual({
      identifier: `piju.r.i2.${Date.UTC(2026, 8, 25, 9, 0) / 1000}`,
      at: Date.UTC(2026, 8, 25, 9, 0), title: 'Task 2', taskId: 2, clientToken: 'ai-3f2a', spaceId: 10,
    });
    expect(wanted[2].identifier).toBe(`piju.r.${HEX}.${Date.UTC(2026, 8, 25, 12, 0) / 1000}`);
    expect(wanted[3].at).toBe(Date.UTC(2026, 8, 26, 7, 0));
  });

  it('rings on a passed zone, not settings.zone, when the caller (the desktop) names its own device clock', async () => {
    await task(1, { due_time: '14:00' });
    await settle({ zone: 'Europe/Rome', all_day_hour: 9, push: true }, onTime(1));

    const [onSettingsZone] = await wantedReminders(db, NOW);
    const [onDeviceZone] = await wantedReminders(db, NOW, 60, true, 'UTC');

    expect(onSettingsZone.at).toBe(Date.UTC(2026, 8, 25, 12, 0)); // 14:00 Rome
    expect(onDeviceZone.at).toBe(Date.UTC(2026, 8, 25, 14, 0)); // 14:00 UTC
  });

  it('stops at the budget', async () => {
    const ids = Array.from({ length: 65 }, (_, i) => i + 1);
    for (const id of ids) {
      await task(id, { due_date: '2026-10-01', due_time: `${String(id % 24).padStart(2, '0')}:${String(id % 60).padStart(2, '0')}` });
    }
    await settle({ zone: 'UTC', all_day_hour: 9, push: true }, onTime(...ids));

    const wanted = await wantedReminders(db, NOW);

    expect(wanted).toHaveLength(60);
    expect(wanted.every((w, i) => i === 0 || wanted[i - 1].at <= w.at)).toBe(true);
  });
});

describe('wantedReminders over my_reminders (R2)', () => {
  const ROME = { zone: 'Europe/Rome', all_day_hour: 9, push: true };

  it('once the set has arrived, reads only it: exact times, other people\'s tasks, no legacy column', async () => {
    await task(1, {}); // the legacy offset, ignored now
    await task(2, { assigned_to: 99, due_date: null, due_time: null, reminder_offset_minutes: null });
    await task(3, { assigned_to: 99, due_time: '15:00', reminder_offset_minutes: null });
    await task(4, { completed_at: '2026-09-24T10:00:00Z' });
    await settle(ROME, [
      { tenant_id: 1, task_id: 2, at: '2026-09-25T11:30:00+00:00' }, // undated task, exact time
      { tenant_id: 1, task_id: 2, offset: 30 }, // an offset on an undated task is dormant
      { tenant_id: 1, task_id: 3, offset: 60 }, // 14:00 Rome
      { tenant_id: 1, task_id: 4, offset: 0 },
      { tenant_id: 1, task_id: 5, offset: 0 }, // a task this device does not hold
    ]);

    const wanted = await wantedReminders(db, NOW);

    expect(wanted.map((w) => [w.taskId, w.at])).toEqual([
      [2, Date.UTC(2026, 8, 25, 11, 30)],
      [3, Date.UTC(2026, 8, 25, 12, 0)],
    ]);
    expect(wanted[0].identifier).toBe(`piju.r.i2.${Date.UTC(2026, 8, 25, 11, 30) / 1000}`);
  });

  it('two reminders of one task at one instant ring once; past ones not at all', async () => {
    await task(1, { due_time: '14:00' });
    await settle(ROME, [
      { tenant_id: 1, task_id: 1, offset: 0 },
      { tenant_id: 1, task_id: 1, at: '2026-09-25T12:00:00Z' },
      { tenant_id: 1, task_id: 1, at: '2026-09-25T07:00:00Z' },
    ]);

    expect((await wantedReminders(db, NOW)).map((w) => w.at)).toEqual([Date.UTC(2026, 8, 25, 12, 0)]);
  });

  it('stops at the budget', async () => {
    await task(1, { due_date: '2026-10-01' });
    await settle({ ...ROME, zone: 'UTC' }, Array.from({ length: 70 }, (_, i) => ({
      tenant_id: 1, task_id: 1, at: new Date(NOW + (i + 1) * 60_000).toISOString(),
    })));

    const wanted = await wantedReminders(db, NOW);

    expect(wanted).toHaveLength(60);
    expect(wanted[59].at).toBe(NOW + 60 * 60_000);
  });

  it('an absent key leaves the set alone; [] empties it', async () => {
    await task(1, { due_time: '14:00' });
    await settle(ROME, [{ tenant_id: 1, task_id: 1, offset: 30 }]);
    await settle(ROME);
    expect(await remindersFor(db, 1, 1)).toEqual([{ offset: 30 }]);

    await settle(ROME, []);
    expect(await remindersFor(db, 1, 1)).toEqual([]);
    expect(await wantedReminders(db, NOW)).toEqual([]); // the mark stays: no fallback to the legacy offset
  });

  it('task.reminders is drawn at once, and survives a pull of the whole set until it is sent', async () => {
    await task(1, { due_time: '14:00' });
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, due_time) values (2, 8, 20, 'Elsewhere', 'task', 'medium', '2026-09-25', '16:00')");
    await settle(ROME, [{ tenant_id: 1, task_id: 1, offset: 30 }]);

    await setReminders(db, 1, 1, [{ offset: 0 }, { at: '2026-09-25T09:00:00Z' }]);
    await setReminders(db, 2, 8, [{ offset: 5 }]);
    expect(await remindersFor(db, 1, 1)).toEqual([{ offset: 0 }, { at: '2026-09-25T09:00:00Z' }]);

    // The server has not seen either yet: its set still says 30.
    await settle(ROME, [{ tenant_id: 1, task_id: 1, offset: 30 }]);

    expect(await remindersFor(db, 1, 1)).toEqual([{ offset: 0 }, { at: '2026-09-25T09:00:00Z' }]);
    expect(await remindersFor(db, 2, 8)).toEqual([{ offset: 5 }]);
    expect((await drawer(db, 1, 1, '2026-09-25'))?.reminders).toEqual([{ offset: 0 }, { at: '2026-09-25T09:00:00Z' }]);
    expect((await wantedReminders(db, NOW)).map((w) => [w.taskId, w.at])).toEqual([
      [1, Date.UTC(2026, 8, 25, 9, 0)], [1, Date.UTC(2026, 8, 25, 12, 0)], [8, Date.UTC(2026, 8, 25, 13, 55)],
    ]);
  });
});

/**
 * R2 review MED-1: `my_reminders` rides the DEFAULT workspace's answer, hash-
 * gated, so a refusal elsewhere must make that answer resend it.
 */
describe('a refusal elsewhere resends the default workspace\'s set', () => {
  const ROME = { zone: 'Europe/Rome', all_day_hour: 9, push: true };
  const refuse = async (tenantId: number, type: CommandType, seq: number) => {
    const claimed = await claim(db, { tenantId, random: fixedRandom });

    await settleBatch(db, claimed!, {
      verdict: 'refused', minted: new Map(), replayed: false,
      results: [{ id: `c${seq}`, type, status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } }],
    });
  };
  const cursors = async () => (await db.all<{ tenant_id: number }>('select tenant_id from cursors order by tenant_id')).map((one) => Number(one.tenant_id));

  beforeEach(async () => {
    await rememberWorkspaces(db, [{ id: 1, name: 'Home', is_default: true }, { id: 2, name: 'Team', is_default: false }]);
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, due_time) values (2, 8, 20, 'Elsewhere', 'task', 'medium', '2026-09-25', '16:00')");
    await settle_(ROME);
  });

  async function settle_(reminders: ReminderSettings): Promise<void> {
    await settleIn(1, reminders);
    await settleIn(2, reminders);
  }

  async function settleIn(tenantId: number, reminders: ReminderSettings): Promise<void> {
    await applyPull(db, tenantId, {
      cursor: `c${tenantId}`, reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: {} as Tombstones, reminders,
    });
  }

  it('a refused task.reminders in another workspace drops the default cursor too', async () => {
    expect(await cursors()).toEqual([1, 2]);
    const sent = await setReminders(db, 2, 8, [{ offset: 5 }]);

    await refuse(2, 'task.reminders', sent.seq);

    expect(await cursors()).toEqual([]);
  });

  it('so does a refused task.delete, whose overlay took the task\'s reminders', async () => {
    const sent = await deleteTask(db, 2, 8);

    await refuse(2, 'task.delete', sent.seq);

    expect(await cursors()).toEqual([]);
  });

  it('any other refusal elsewhere leaves the default cursor alone', async () => {
    const sent = await setReminders(db, 2, 8, [{ offset: 5 }]);

    await db.run("update queue set type = 'task.labels' where seq = ?", [sent.seq]);
    await refuse(2, 'task.labels', sent.seq);

    expect(await cursors()).toEqual([1]);
  });
});
