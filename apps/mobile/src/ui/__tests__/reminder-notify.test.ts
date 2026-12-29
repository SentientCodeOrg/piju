/**
 * `reminder-notify.ts` against a mocked `expo-notifications` and a real
 * store: the diff cancels before it schedules and never cancels a wanted
 * identifier, Android forces a full re-schedule, the report is empty without
 * the exact grant, and a report is sent only when it changed (or always, on a
 * registration). dev-docs/2026-09-25-phone-local-reminders.md.
 */
import { beforeEach, expect, it, vi } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { MY_REMINDERS_MARK, REMINDERS_MARK, rememberMe, writeMark } from '@piju/core/store/store';

const native = vi.hoisted(() => ({
  os: 'ios' as 'ios' | 'android',
  exact: true,
  granted: true,
  applicationId: 'app.piju.mobile' as string | null,
  scheduled: new Map<string, { identifier: string; content: { title: string; body: string; data: Record<string, unknown> } }>(),
  log: [] as string[],
}));

vi.mock('react-native', () => ({ Platform: { get OS() { return native.os; } }, Linking: { openSettings: vi.fn(async () => {}) } }));
vi.mock('expo-application', () => ({ get applicationId() { return native.applicationId; } }));
vi.mock('../../../modules/exact-alarms', () => ({ canScheduleExactAlarms: () => native.exact, openExactAlarmSettings: vi.fn() }));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: vi.fn(async () => ({ granted: native.granted })),
  getAllScheduledNotificationsAsync: vi.fn(async () => [...native.scheduled.values()]),
  cancelScheduledNotificationAsync: vi.fn(async (id: string) => { native.log.push(`cancel ${id}`); native.scheduled.delete(id); }),
  scheduleNotificationAsync: vi.fn(async (request: { identifier: string; content: { title: string; body: string; data: Record<string, unknown> } }) => {
    native.log.push(`schedule ${request.identifier}`);
    native.scheduled.set(request.identifier, { identifier: request.identifier, content: request.content });

    return request.identifier;
  }),
  setNotificationChannelAsync: vi.fn(async () => null),
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

type Module = typeof import('../reminder-notify');

const ME = 7;
const NOW = Date.UTC(2026, 8, 25, 8, 0);
const LABELS = { title: 'A reminder for one of your tasks is due', channel: 'Task reminders' };
const at = (hour: number): number => Date.UTC(2026, 8, 25, hour, 0) / 1000;

let db: Db;
let mod: Module;

async function task(id: number, time: string, title = `Task ${id}`): Promise<void> {
  await db.run(
    `insert into tasks (tenant_id, id, space_id, title, type, priority, created_by, due_date, due_time)
     values (1, ?, 10, ?, 'task', 'medium', ?, '2026-09-25', ?)`,
    [id, title, ME, time]
  );
  // The reader's own "on time" reminder — `my_reminders` is the only source since R3.
  await db.run('insert into my_reminders (tenant_id, task_id, offset_minutes) values (1, ?, 0)', [id]);
}

async function plan(): Promise<void> {
  await mod.planReminders(db, LABELS, { now: NOW });
}

async function stored(): Promise<{ report: string[]; reported: string[] | null }> {
  const row = await db.get<{ at: string }>('select at from marks where name = ?', [mod.REMINDER_PLAN_MARK]);

  return JSON.parse(row!.at);
}

beforeEach(async () => {
  native.os = 'ios';
  native.exact = true;
  native.granted = true;
  native.applicationId = 'app.piju.mobile';
  native.scheduled.clear();
  native.log = [];
  vi.resetModules();
  mod = await import('../reminder-notify');
  db = await freshDb();
  await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
  await writeMark(db, REMINDERS_MARK, JSON.stringify({ zone: 'UTC', all_day_hour: 9, push: true }));
  await writeMark(db, MY_REMINDERS_MARK, '1');
});

it('schedules what the store wants, with the push’s title and the ids only', async () => {
  await task(1, '12:00', 'Book the hall');
  await plan();

  expect(native.scheduled.get(`piju.r.i1.${at(12)}`)?.content).toMatchObject({
    title: LABELS.title,
    body: 'Book the hall',
    data: { event: 'reminder', task_id: 1 },
    interruptionLevel: 'timeSensitive',
  });
  expect((await stored()).report).toEqual([`piju.r.i1.${at(12)}`]);
});

it('cancels first, never cancels a wanted identifier, and leaves an unchanged one alone', async () => {
  await task(1, '12:00');
  await task(2, '13:00');
  await task(3, '15:00');
  await plan();
  native.log = [];

  await db.run("update tasks set title = 'Renamed' where id = 2");
  await db.run("update tasks set due_time = '14:00' where id = 1");
  await plan();

  // Task 3 is unchanged and untouched; task 2 is re-scheduled in place.
  expect(native.log).toEqual([`cancel piju.r.i1.${at(12)}`, `schedule piju.r.i2.${at(13)}`, `schedule piju.r.i1.${at(14)}`]);
  expect(native.scheduled.get(`piju.r.i2.${at(13)}`)?.content.body).toBe('Renamed');
});

it('re-schedules everything on Android’s first plan of a process, and on an exact-grant flip', async () => {
  native.os = 'android';
  await task(1, '12:00');
  native.scheduled.set(`piju.r.i1.${at(12)}`, { identifier: `piju.r.i1.${at(12)}`, content: { title: LABELS.title, body: 'Task 1', data: { event: 'reminder', task_id: 1 } } });

  await plan();
  expect(native.log).toEqual([`schedule piju.r.i1.${at(12)}`]);

  native.log = [];
  await plan();
  expect(native.log).toEqual([]);

  native.exact = false;
  await plan();
  expect(native.log).toEqual([`schedule piju.r.i1.${at(12)}`]);
  expect((await stored()).report).toEqual([]);
});

it('`force` re-schedules everything, on iOS too', async () => {
  await task(1, '12:00');
  await plan();
  native.log = [];

  await mod.planReminders(db, LABELS, { now: NOW, force: true });

  expect(native.log).toEqual([`schedule piju.r.i1.${at(12)}`]);
});

it('schedules nothing, and cancels what it held, with notifications denied', async () => {
  await task(1, '12:00');
  await plan();
  native.granted = false;

  await plan();

  expect(native.scheduled.size).toBe(0);
});

it('schedules nothing, and cancels what it held, for the "PiJu Dev" bundle id (pairs with the release app)', async () => {
  await task(1, '12:00');
  await plan();
  expect(native.scheduled.size).toBe(1);

  native.applicationId = 'app.piju.mobile.dev';
  await plan();

  expect(native.scheduled.size).toBe(0);
});

it('keeps reporting a reminder that rang, for three hours', async () => {
  await task(1, '09:00');
  await plan();

  await mod.planReminders(db, LABELS, { now: NOW + 2 * 3600_000 });
  expect((await stored()).report).toEqual([`piju.r.i1.${at(9)}`]);

  await mod.planReminders(db, LABELS, { now: NOW + 5 * 3600_000 });
  expect((await stored()).report).toEqual([]);
});

it('reports only a changed set, remembers what the server took, and always reports on a registration', async () => {
  await task(1, '12:00');
  await plan();
  const sent: (string[] | undefined)[] = [];
  const send = async (tags: string[] | undefined): Promise<boolean> => { sent.push(tags); return true; };

  await mod.reportReminders(db, send);
  await mod.reportReminders(db, send);
  expect(sent).toEqual([[`piju.r.i1.${at(12)}`]]);
  expect((await stored()).reported).toEqual([`piju.r.i1.${at(12)}`]);

  await mod.reportReminders(db, send, true);
  expect(sent).toHaveLength(2);

  // A refused registration is tried again next time.
  await db.run('update tasks set completed_at = ? where id = 1', ['2026-09-25T08:00:00Z']);
  await plan();
  await mod.reportReminders(db, async () => false);
  await mod.reportReminders(db, send);
  expect(sent.at(-1)).toEqual([]);
});

it('cancelReminders clears every piju.r.* and nothing else', async () => {
  await task(1, '12:00');
  await plan();
  native.scheduled.set('piju.focus.run', { identifier: 'piju.focus.run', content: { title: '', body: '', data: {} } });

  await mod.cancelReminders();

  expect([...native.scheduled.keys()]).toEqual(['piju.focus.run']);
});

it('sends an unchanged report again once the server’s copy is a day old', async () => {
  await task(1, '12:00');
  await plan();
  const sent: (string[] | undefined)[] = [];
  const send = async (tags: string[] | undefined): Promise<boolean> => { sent.push(tags); return true; };

  await mod.reportReminders(db, send, false, NOW);
  await mod.reportReminders(db, send, false, NOW + 23 * 3600_000);
  expect(sent).toHaveLength(1);

  await mod.reportReminders(db, send, false, NOW + 25 * 3600_000);
  expect(sent).toHaveLength(2);
});

it('a registration still goes out, without a report, when the plan cannot be read', async () => {
  await db.run("insert into marks (name, at) values ('reminder_plan', 'not json')");
  const sent: (string[] | undefined)[] = [];

  await mod.reportReminders(db, async (tags) => { sent.push(tags); return true; }, true);

  expect(sent).toEqual([undefined]);
});

it('creates the Android channel even with nothing to schedule', async () => {
  native.os = 'android';
  const { setNotificationChannelAsync } = await import('expo-notifications');

  await plan();

  expect(setNotificationChannelAsync).toHaveBeenCalledWith('reminders', expect.objectContaining({ name: LABELS.channel }));
});

it('a cancel waits behind a plan already queued, so nothing is left scheduled', async () => {
  await task(1, '12:00');

  const queued = mod.planReminders(db, LABELS, { now: NOW });
  const cancelled = mod.cancelReminders();
  await Promise.all([queued, cancelled]);

  expect(native.scheduled.size).toBe(0);
});
