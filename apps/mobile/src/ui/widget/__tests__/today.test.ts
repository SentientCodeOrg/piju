/**
 * The home-screen widget's data (D18b): the "Today" snapshot from a real store,
 * the tick drain into the real queue, and the refresh that clears only what it
 * drained. The host is an in-memory stand-in for the App Group.
 */
import { beforeEach, expect, it } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { HOME_LATEST_MARK, rememberMe, rememberWorkspaces, writeMark } from '@piju/core/store/store';

import {
  drainTicks, pendingTicks, plist, refreshWidget, resetWidgetMemo, resolveTask, todayEntries, todaySnapshot, widgetOwner,
  type WidgetHost, type WidgetSnapshot,
} from '../today';

const TODAY = '2026-09-24';
const ME = 7;
const T = 1;
const OWNER = 'https://web.piju.app#42';

let db: Db;

async function task(id: number, title: string, due: string | null, done = false): Promise<void> {
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to, completed_at) values (?, ?, 10, ?, 'task', 'medium', ?, ?, ?)",
    [T, id, title, due, ME, done ? '2026-09-24T08:00:00+00:00' : null],
  );
}

/** The App Group, in memory, through `plist()` as the iOS host writes: `write` keeps every tick it was not told it drained, on every entry. */
function host(owner: string | null, ticked: string[]) {
  const box = { entries: [{ owner, ticked }] as Partial<WidgetSnapshot>[], writes: 0 };
  const one: WidgetHost & { box: typeof box } = {
    box,
    read: async () => box.entries.map((entry) => ({ ...entry, ticked: [...(entry.ticked ?? [])] })),
    write: async (entries, drained) => {
      box.writes += 1;
      const still = pendingTicks(box.entries).filter((key) => !drained.includes(key));

      box.entries = entries ? entries.map((entry) => plist({ ...entry, ticked: still })) : [];
    },
  };

  return one;
}

const queued = async (): Promise<{ tenant_id: number; args: string }[]> =>
  db.all("select tenant_id, args from queue where type = 'task.complete' order by seq");

beforeEach(async () => {
  resetWidgetMemo();
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: T, name: 'Workspace', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Me', initials: 'M' });
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [T]);
});

async function localTask(id: number, token: string): Promise<void> {
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to, client_token) values (?, ?, 10, 'Made here', 'task', 'medium', ?, ?, ?)",
    [T, id, TODAY, ME, token],
  );
}

const account = { owner: OWNER, today: TODAY, locale: 'en' };

it('Today is overdue then due today, done and later left out, capped at five, with its total and words', async () => {
  await task(1, 'Late one', '2026-09-20');
  await task(2, 'Late two', '2026-09-23');
  for (const id of [3, 4, 5, 6]) await task(id, `Today ${id}`, TODAY);
  await task(8, 'Done today', TODAY, true);
  await task(9, 'Tomorrow', '2026-09-25');
  await task(10, 'No date', null);

  const snap = await todaySnapshot(db, TODAY, 'en', OWNER, 5);
  const today = snap.kinds.today!;

  expect(snap).toMatchObject({ v: 1, owner: OWNER, locale: 'en', at: 5, ticked: [] });
  expect(today.rows.map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
  expect(today.rows[0]).toEqual({ tenantId: T, id: 1, clientToken: null, title: 'Late one', due: '2026-09-20', late: true });
  expect(today.rows[2].late).toBe(false);
  expect(today.total).toBe(6);
  expect(today).toMatchObject({
    title: 'Today', late: 'Overdue', tick: 'Mark complete', empty: 'Nothing late, nothing due today.',
    more: { one: 'Show :count more', many: 'Show :count more' },
  });
});

it('the second entry is tomorrow’s list, from the next local midnight', async () => {
  await task(1, 'Today', TODAY);
  await task(2, 'Tomorrow', '2026-09-25');

  const [now, midnight] = await todayEntries(db, TODAY, 'en', OWNER, 123);

  expect(now.at).toBe(123);
  expect(midnight.at).toBe(new Date(2026, 8, 25).getTime());
  expect(now.kinds.today!.rows.map((row) => [row.id, row.late])).toEqual([[1, false]]);
  expect(midnight.kinds.today!.rows.map((row) => [row.id, row.late])).toEqual([[1, true], [2, false]]);
});

it('its words follow the locale, and an empty day says so', async () => {
  const words = (await todaySnapshot(db, TODAY, 'it', OWNER)).kinds.today!;

  expect(words.rows).toEqual([]);
  expect(words.total).toBe(0);
  expect(words.title).toBe('Oggi');
  expect(words.empty).toBe('Niente in ritardo, niente in scadenza oggi.');
});

it('the owner is the server and the token id, never the secret', () => {
  expect(widgetOwner({ baseUrl: 'https://web.piju.app', token: '42|secret-part' })).toBe(OWNER);
});

it('two ticks drain into two queued completes, and the tasks read done at once', async () => {
  await task(1, 'A', TODAY);
  await task(2, 'B', TODAY);

  expect(await drainTicks(db, [{ owner: OWNER, ticked: ['1:1', '1:2'] }], OWNER)).toEqual({ queued: 2, drained: ['1:1', '1:2'] });
  expect((await queued()).map((row) => JSON.parse(row.args).task_id)).toEqual([1, 2]);
  expect(await db.get('select 1 from tasks where id = 1 and completed_at is null')).toBeNull();
});

it('ticks are the union of every entry’s: whichever one was on screen took it', async () => {
  await task(1, 'A', TODAY);
  await task(2, 'B', TODAY);

  expect((await drainTicks(db, [{ owner: OWNER, ticked: ['1:1'] }, { owner: OWNER, ticked: ['1:2', '1:1'] }], OWNER)).queued).toBe(2);
});

it('a duplicate tick queues one complete; an unknown or already-done task queues none', async () => {
  await task(1, 'A', TODAY);
  await task(2, 'Done', TODAY, true);

  expect((await drainTicks(db, [{ owner: OWNER, ticked: ['1:1', '1:1', '1:999', '1:2', 'junk'] }], OWNER)).queued).toBe(1);
  expect(await queued()).toHaveLength(1);
});

it('a tick written under another account is dropped, never queued', async () => {
  await task(1, 'A', TODAY);

  expect(await drainTicks(db, [{ owner: 'https://web.piju.app#41', ticked: ['1:1'] }], OWNER)).toEqual({ queued: 0, drained: ['1:1'] });
  expect(await queued()).toEqual([]);
});

it('a tick on a task made here survives its create settling: the row’s client token finds the real id', async () => {
  await localTask(55, 'tok');
  const rows = [{ tenantId: T, id: -5, clientToken: 'tok', title: 'Made here', due: TODAY, late: false }];
  const entries = [{ owner: OWNER, ticked: ['1:-5'], kinds: { today: { rows } } }] as Partial<WidgetSnapshot>[];

  expect((await drainTicks(db, entries, OWNER)).queued).toBe(1);
  expect((await queued()).map((row) => JSON.parse(row.args).task_id)).toEqual([55]);
});

it('a refresh drains, then writes both entries clearing only what it drained', async () => {
  await task(1, 'A', TODAY);
  await task(2, 'B', TODAY);
  const box = host(OWNER, ['1:1']);
  const write = box.write;

  // A tick landing while the drain runs survives it, on every entry.
  box.write = async (entries, drained) => { box.box.entries[0].ticked!.push('1:2'); await write(entries, drained); };

  expect(await refreshWidget(box, db, account)).toBe(1);
  expect(box.box.entries.map((entry) => entry.ticked)).toEqual([['1:2'], ['1:2']]);
  expect(box.box.entries[0].kinds?.today?.rows.map((row) => row.id)).toEqual([2]);

  // Replayed after a "crash" before the clear: the task is already done, so nothing more is queued.
  box.write = write;
  box.box.entries[1].ticked = ['1:1', '1:2'];
  expect(await refreshWidget(box, db, account)).toBe(1);
  expect((await queued()).map((row) => JSON.parse(row.args).task_id)).toEqual([1, 2]);
  expect(pendingTicks(box.box.entries)).toEqual([]);
});

it('entries unchanged in STORAGE are not written again; changed there (the extension wrote back), they are', async () => {
  await task(1, 'A', TODAY);
  const box = host(OWNER, []);

  await refreshWidget(box, db, account);
  await refreshWidget(box, db, account);
  expect(box.box.writes).toBe(1);

  box.box.entries[0].kinds!.today!.title = 'Stale';
  await refreshWidget(box, db, account);
  expect(box.box.writes).toBe(2);
});

/** `home_latest` as a pull stores it: the assigned rows and the space-card slots. */
const homeLatest = (assigned: { task_id: number; space_name: string }[], cards: Record<string, number>) => writeMark(db, HOME_LATEST_MARK, JSON.stringify({
  assigned: assigned.map((row) => ({ tenant_id: T, at: null, ...row })), demo_spaces: [], space_cards: cards,
}));

it('Latest tasks is Home’s "assigned to you", in the synced order, the task as it is now, with Home’s words', async () => {
  await task(1, 'Older', null);
  await task(2, 'Newer', null, true);
  await homeLatest([{ task_id: 2, space_name: 'Board' }, { task_id: 99, space_name: 'Gone' }, { task_id: 1, space_name: 'Board' }], {});

  const latest = (await todaySnapshot(db, TODAY, 'en', OWNER)).kinds.latest!;

  expect(latest).toMatchObject({ title: 'Latest tasks', subtitle: 'Assigned to you', empty: 'Nothing new has been assigned to you.' });
  expect(latest.rows).toEqual([
    { tenantId: T, id: 2, clientToken: null, title: 'Newer', space: 'Board', done: true },
    { tenantId: T, id: 1, clientToken: null, title: 'Older', space: 'Board', done: false },
  ]);
  expect((await todaySnapshot(db, TODAY, 'it', OWNER)).kinds.latest!.subtitle).not.toBe('Assigned to you');
});

it('Spaces is Home’s space cards in slot order: open, late and next-7-days counts, with Home’s words', async () => {
  await db.run("insert into spaces (tenant_id, id, name, visibility, icon_emoji) values (?, 20, 'Second', 'team', '🎨')", [T]);
  await task(1, 'Late', '2026-09-20');
  await task(2, 'Soon', '2026-09-26');
  await task(3, 'Done', null, true);
  for (const id of [1, 2, 3]) await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, ?, 10, 'a', 1, 1)", [T, id]);
  await homeLatest([], { 2: 10, 1: 20, 3: 404 });

  const spaces = (await todaySnapshot(db, TODAY, 'en', OWNER)).kinds.spaces!;

  expect(spaces).toMatchObject({ title: 'Spaces', empty: 'No spaces yet.', open: 'Open', late: 'Late', soon: 'Next 7 days' });
  expect(spaces.rows).toEqual([
    { tenantId: T, id: 20, name: 'Second', emoji: '🎨', open: 0, late: 0, soon: 0 },
    { tenantId: T, id: 10, name: 'Board', open: 2, late: 1, soon: 1, emoji: null },
  ]);
  expect((await todaySnapshot(db, TODAY, 'it', OWNER)).kinds.spaces!.title).toBe('Spazi');
  expect((await todaySnapshot(db, TODAY, 'it', OWNER)).kinds.spaces!.empty).toBe('Nessuno spazio.');
});

it('a change only a new kind shows is written; the same again is not', async () => {
  const box = host(OWNER, []);

  await refreshWidget(box, db, account);
  await homeLatest([], { 1: 10 });
  await refreshWidget(box, db, account);
  expect(box.box.writes).toBe(2);
  expect(box.box.entries[0].kinds?.spaces?.rows.map((row) => row.id)).toEqual([10]);

  await refreshWidget(box, db, account);
  expect(box.box.writes).toBe(2);

  await task(1, 'Mine now', null);
  await homeLatest([{ task_id: 1, space_name: 'Board' }], { 1: 10 });
  await refreshWidget(box, db, account);
  expect(box.box.writes).toBe(3);
  expect(box.box.entries.map((entry) => entry.kinds?.latest?.rows.map((row) => row.title))).toEqual([['Mine now'], ['Mine now']]);
});

it('signed out, the new kinds go with the rest', async () => {
  await task(1, 'Mine', null);
  await homeLatest([{ task_id: 1, space_name: 'Board' }], { 1: 10 });
  const box = host(OWNER, []);

  await refreshWidget(box, db, account);
  expect(box.box.entries[0].kinds?.latest?.rows).toHaveLength(1);

  await refreshWidget(box, db, null);
  expect(box.box.entries).toEqual([]);
});

it('calls arriving while a refresh runs share ONE more run, with the latest arguments', async () => {
  const box = host(OWNER, []);
  let reads = 0;
  const read = box.read;

  box.read = async () => { reads += 1; return read(); };

  await Promise.all([refreshWidget(box, db, account), refreshWidget(box, db, account), refreshWidget(box, db, null)]);
  expect(reads).toBe(2);
  expect(box.box.entries).toEqual([]);
});

it('signed out, the snapshot and every pending tick are cleared — every time storage holds any', async () => {
  await task(1, 'A', TODAY);
  const box = host(OWNER, ['1:1']);

  await refreshWidget(box, db, account);
  box.box.entries[0].ticked = ['1:1'];
  await refreshWidget(box, db, null);
  expect(box.box.entries).toEqual([]);

  // The extension wrote an old entry back after the clear: the next signed-out refresh clears it again.
  box.box.entries = [{ owner: OWNER, ticked: [] }];
  await refreshWidget(box, db, null);
  expect(box.box.entries).toEqual([]);
  expect(box.box.writes).toBe(3);

  await refreshWidget(box, db, null);
  expect(box.box.writes).toBe(3);
});

it('a link opens only a task this store holds, a made-here one through its token', async () => {
  await task(1, 'A', TODAY);
  await localTask(55, 'tok');

  expect(await resolveTask(db, { tenantId: T, id: 1 })).toEqual({ tenantId: T, id: 1, clientToken: null });
  expect(await resolveTask(db, { tenantId: T, id: 2 })).toBeNull();
  expect(await resolveTask(db, { tenantId: 2, id: 1 })).toBeNull();
  expect(await resolveTask(db, { tenantId: T, id: -5, clientToken: 'tok' })).toEqual({ tenantId: T, id: 55, clientToken: 'tok' });
  expect(await resolveTask(db, { tenantId: T, id: -5, clientToken: 'other' })).toBeNull();
});

it('plist() drops nulls and sorts keys, so a read-back compares equal', () => {
  expect(JSON.stringify(plist({ b: 1, a: { d: null, c: [{ y: null, x: 2 }] } }))).toBe('{"a":{"c":[{"x":2}]},"b":1}');
});
