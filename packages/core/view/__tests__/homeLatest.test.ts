import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { applyPull, rememberMe, rememberWorkspaces, writeMark, HOME_LATEST_MARK, type Applicable } from '../../store/store';
import type { HomeLatest } from '../../wire/types';
import { homeAssigned, homeCreated, homeSpaceCards, homeSpaceFigures } from '../homeCards';

const TODAY = '2026-09-21';
let db: Db;

const task = (tenant: number, id: number, title: string, over: Record<string, string | number | null> = {}) => {
  const row: Record<string, string | number | null> = { tenant_id: tenant, id, space_id: 10, title, type: 'task', priority: 'medium', ...over };
  const keys = Object.keys(row);
  return db.run(`insert into tasks (${keys.join(', ')}) values (${keys.map(() => '?').join(', ')})`, keys.map((key) => row[key]));
};
const link = (tenant: number, taskId: number, space = 10, listed = 1) =>
  db.run('insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, ?, ?, ?, 1, ?)', [tenant, taskId, space, 'a', listed]);
const latest = (over: Partial<HomeLatest>) =>
  writeMark(db, HOME_LATEST_MARK, JSON.stringify({ assigned: [], demo_spaces: [], space_cards: {}, ...over }));

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await db.run(`insert into spaces (tenant_id, id, name, visibility, icon_emoji) values
    (1, 10, 'Gala board', 'team', null), (2, 20, 'Studio board', 'team', '🎨'), (1, 30, 'Demo board', 'private', null)`);
  await rememberMe(db, { id: 900, name: 'Reader', initials: 'RE' });
});
afterEach(async () => { await db.close(); });

// ── Assigned to you ──────────────────────────────────────────────────────

it('keeps the synced order across workspaces, reads the task as it is now, and names the notified board', async () => {
  await task(1, 1, 'Older'); await task(2, 1, 'Newer', { space_id: 20, completed_at: '2026-09-20T10:00:00Z' });
  await applyPull(db, 1, {
    cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], task: [], section: [] },
    homeLatest: {
      assigned: [
        { tenant_id: 2, task_id: 1, space_name: 'Where it was raised', at: '2026-09-21T09:00:00+00:00' },
        { tenant_id: 1, task_id: 1, space_name: 'Gala board', at: '2026-09-20T09:00:00+00:00' },
      ],
      demo_spaces: [], space_cards: {},
    },
  } as unknown as Applicable);

  const rows = await homeAssigned(db, TODAY);
  expect(rows.map((row) => [row.card.tenantId, row.card.title, row.card.done, row.spaceName])).toEqual([
    [2, 'Newer', true, 'Where it was raised'],
    [1, 'Older', false, 'Gala board'],
  ]);
  expect((await homeAssigned(db, TODAY, 1)).map((row) => row.card.title)).toEqual(['Older']);
});

it('drops an assigned row whose task this device no longer sees', async () => {
  await task(1, 1, 'Gone board', { space_id: 999 });
  await latest({ assigned: [{ tenant_id: 1, task_id: 1, space_name: 'x', at: null }] });
  expect(await homeAssigned(db, TODAY)).toEqual([]);
});

// ── Added by you ─────────────────────────────────────────────────────────

it('lists what the reader created, newest first, undated last, done kept, capped', async () => {
  await task(1, 1, 'Undated', { created_by: 900 });
  await task(1, 2, 'Old', { created_by: 900, created_at: '2026-09-01T10:00:00Z' });
  await task(1, 3, 'New done', { created_by: 900, created_at: '2026-09-20T10:00:00Z', completed_at: '2026-09-20T11:00:00Z' });
  await task(1, 4, 'Somebody else', { created_by: 1, created_at: '2026-09-21T10:00:00Z' });
  await task(1, 5, 'Tie low', { created_by: 900, created_at: '2026-09-10T10:00:00Z' });
  await task(1, 6, 'Tie high', { created_by: 900, created_at: '2026-09-10T10:00:00Z' });

  expect((await homeCreated(db, TODAY)).map((row) => [row.card.title, row.card.done, row.spaceName])).toEqual([
    ['New done', true, 'Gala board'], ['Tie high', false, 'Gala board'], ['Tie low', false, 'Gala board'],
    ['Old', false, 'Gala board'], ['Undated', false, 'Gala board'],
  ]);
  expect(await homeCreated(db, TODAY, 2)).toHaveLength(2);
});

it('skips a series\' live occurrence and a demo board, and answers nothing without an identity', async () => {
  await task(1, 1, 'Typed', { created_by: 900, created_at: '2026-09-01T10:00:00Z' });
  await task(1, 2, 'Series', { created_by: 900, created_at: '2026-09-20T10:00:00Z', recurrence: '{"frequency":"daily"}' });
  await task(1, 3, 'Example', { created_by: 900, created_at: '2026-09-20T10:00:00Z', space_id: 30 });
  await latest({ demo_spaces: [30] });

  expect((await homeCreated(db, TODAY)).map((row) => row.card.title)).toEqual(['Typed']);
  await db.run('delete from identity');
  expect(await homeCreated(db, TODAY)).toEqual([]);
});

// ── space cards ──────────────────────────────────────────────────────────

it('counts a board\'s listed work and ranks who carries it, in slot order', async () => {
  const rows: [number, Record<string, string | number | null>][] = [
    [1, { assigned_to: 1, due_date: '2026-09-20' }],                       // late
    [2, { assigned_to: 1, due_date: TODAY }],                               // soon (today)
    [3, { assigned_to: 2, due_date: '2026-09-28' }],                        // soon (+7)
    [4, { assigned_to: 2, due_date: '2026-09-29' }],                        // neither
    [5, { assigned_to: 3 }], [6, { assigned_to: 4 }], [7, { assigned_to: 5 }],
    [8, {}], [9, {}],                                                       // nobody yet
    [10, { assigned_to: 1, completed_at: '2026-09-15T12:00:00' }],         // done, six days back
    [11, { assigned_to: 1, completed_at: '2026-09-14T12:00:00' }],         // done, too old
  ];
  for (const [id, over] of rows) { await task(1, id, `T${id}`, over); await link(1, id); }
  await task(1, 12, 'Sub-task drawn under its parent', { assigned_to: 9 }); await link(1, 12, 10, 0);
  await db.run("insert into people (tenant_id, id, name) values (1, 1, 'Ada'), (1, 2, 'Bo'), (1, 3, 'Cy'), (1, 4, 'Di')");
  await latest({ space_cards: { 2: 10, 1: 20, 3: 999 } });

  const cards = await homeSpaceCards(db, TODAY);
  expect(cards.map((card) => [card.slot, card.name])).toEqual([[1, 'Studio board'], [2, 'Gala board']]);
  expect(cards[0]).toMatchObject({ open: 0, members: [], unassigned: 0, face: { kind: 'emoji', emoji: '🎨' } });
  expect(cards[1]).toMatchObject({
    tenantId: 1, spaceId: 10, open: 9, late: 1, soon: 2, doneWeek: 1, unassigned: 2, others: 1,
    members: [{ id: 1, name: 'Ada', open: 2 }, { id: 2, name: 'Bo', open: 2 }, { id: 3, name: 'Cy', open: 1 }, { id: 4, name: 'Di', open: 1 }],
    face: { kind: 'class', class: 'fas fa-table-columns' },
  });
  expect((await homeSpaceCards(db, TODAY, 2)).map((card) => card.slot)).toEqual([1]);
});

it('homeSpaceFigures: the slot cards\' own numbers, for any space this device holds', async () => {
  for (const [id, over] of [[1, { due_date: '2026-09-20' }], [2, { completed_at: '2026-09-18T12:00:00' }], [3, {}]] as [number, Record<string, string | number | null>][]) {
    await task(1, id, `T${id}`, over); await link(1, id);
  }
  await latest({ space_cards: { 1: 10 } });

  const [card] = await homeSpaceCards(db, TODAY);
  const [figures, none] = await homeSpaceFigures(db, TODAY, [{ tenantId: 1, spaceId: 10 }, { tenantId: 2, spaceId: 20 }]);

  expect(figures).toMatchObject({ tenantId: 1, spaceId: 10, open: 2, late: 1, doneWeek: 1 });
  expect(figures).toEqual({ ...figures, soon: card.soon, unassigned: card.unassigned, members: card.members, others: card.others });
  expect(none).toMatchObject({ tenantId: 2, spaceId: 20, open: 0, late: 0, doneWeek: 0, members: [] });
});

it('homeSpaceFigures: members of 0 states the figures and never reads who carries the work', async () => {
  await task(1, 1, 'T1', { assigned_to: 1 }); await link(1, 1);
  await task(1, 2, 'T2'); await link(1, 2);
  await db.run("insert into people (tenant_id, id, name) values (1, 1, 'Ada')");

  const [full] = await homeSpaceFigures(db, TODAY, [{ tenantId: 1, spaceId: 10 }]);
  const [tile] = await homeSpaceFigures(db, TODAY, [{ tenantId: 1, spaceId: 10 }], 0);

  expect(full).toMatchObject({ open: 2, unassigned: 1, members: [{ id: 1, name: 'Ada', open: 1 }] });
  expect(tile).toMatchObject({ open: 2, unassigned: 0, members: [], others: 0 });
});
