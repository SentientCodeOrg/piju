import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { rememberWorkspaces } from '../../store/store';
import { linkOptions } from '../linkOptions';

const GALA = 1;
const OTHER_TENANT = 2;
const SPACE = 10;
const OTHER_SPACE = 11;

let db: Db;

/**
 * Inserts the task AND its home `links` row (`is_home = 1`, `is_listed = 1`
 * unless told otherwise) — a task with no `links` row at all is offered
 * nowhere, on the server or here, so every test needs one to stand in for
 * "this board draws it".
 */
const task = (
  id: number,
  title: string,
  over: { space?: number; tenant?: number; completedAt?: string | null; isListed?: number | null } = {}
) => {
  const tenant = over.tenant ?? GALA;
  const space = over.space ?? SPACE;

  return db
    .run(
      "insert into tasks (tenant_id, id, space_id, title, type, priority, completed_at) values (?, ?, ?, ?, 'task', 'medium', ?)",
      [tenant, id, space, title, over.completedAt ?? null]
    )
    .then(() => link(id, space, { tenant, isHome: 1, isListed: over.isListed ?? 1 }));
};

const link = (
  taskId: number,
  spaceId: number,
  over: { tenant?: number; isHome?: number; isListed?: number | null } = {}
) =>
  db.run(
    'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, ?, ?, null, ?, ?, ?)',
    [over.tenant ?? GALA, taskId, spaceId, 'a0', over.isHome ?? 0, over.isListed ?? null]
  );

const note = (id: number, title: string, over: { space?: number; tenant?: number; updatedAt?: string } = {}) =>
  db.run(
    'insert into notes (tenant_id, id, space_id, title, updated_at) values (?, ?, ?, ?, ?)',
    [over.tenant ?? GALA, id, over.space ?? SPACE, title, over.updatedAt ?? '2026-09-01T00:00:00+00:00']
  );

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }, { id: OTHER_TENANT, name: 'Other', is_default: false }]);
});

afterEach(async () => {
  await db.close();
});

it('drops an empty group rather than drawing a heading with nothing under it', async () => {
  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups).toEqual([]);
});

it('answers tasks open first then id descending, and notes by updated_at descending', async () => {
  await task(1, 'Older open', { completedAt: null });
  await task(2, 'Newer open', { completedAt: null });
  await task(3, 'Done one', { completedAt: '2026-09-01T00:00:00+00:00' });
  await note(701, 'Earlier note', { updatedAt: '2026-09-01T00:00:00+00:00' });
  await note(702, 'Later note', { updatedAt: '2026-09-02T00:00:00+00:00' });

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  const tasks = groups.find((g) => g.key === 'tasks');
  const notes = groups.find((g) => g.key === 'notes');

  expect(tasks?.items.map((i) => i.title)).toEqual(['Newer open', 'Older open', 'Done one']);
  expect(tasks?.items.map((i) => i.done)).toEqual([false, false, true]);
  expect(tasks?.items.map((i) => i.url)).toEqual(['/items/2/open', '/items/1/open', '/items/3/open']);
  expect(notes?.items.map((i) => i.title)).toEqual(['Later note', 'Earlier note']);
  expect(notes?.items.map((i) => i.url)).toEqual(['/notes/702/open', '/notes/701/open']);
});

it('caps each group at 8 rows', async () => {
  for (let i = 1; i <= 9; i += 1) {
    await task(i, `Task ${i}`);
    await note(700 + i, `Note ${i}`);
  }

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')?.items).toHaveLength(8);
  expect(groups.find((g) => g.key === 'notes')?.items).toHaveLength(8);
});

it('matches case-insensitively, as a CONTAINS', async () => {
  await task(1, 'Confirm the AV hire');
  await task(2, 'Book the hall');
  await note(701, 'AV notes for the committee');

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: 'av' });

  expect(groups.find((g) => g.key === 'tasks')?.items.map((i) => i.title)).toEqual(['Confirm the AV hire']);
  expect(groups.find((g) => g.key === 'notes')?.items.map((i) => i.title)).toEqual(['AV notes for the committee']);
});

it('is scoped to the space, never the whole workspace', async () => {
  await task(1, 'On this board', { space: SPACE });
  await task(2, 'On another board', { space: OTHER_SPACE });
  await note(701, 'On this board too', { space: SPACE });
  await note(702, 'On another board too', { space: OTHER_SPACE });

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')?.items.map((i) => i.title)).toEqual(['On this board']);
  expect(groups.find((g) => g.key === 'notes')?.items.map((i) => i.title)).toEqual(['On this board too']);
});

it('excludes the note being written from its own group', async () => {
  await note(701, 'Being written');
  await note(702, 'Some other note');

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '', exclude: 701 });

  expect(groups.find((g) => g.key === 'notes')?.items.map((i) => i.title)).toEqual(['Some other note']);
});

it('never offers a negative, unsynced id — it would outlive the create that renumbers it', async () => {
  await task(-1, 'Captured offline, not synced');
  await task(1, 'Synced task');
  await note(-2, 'A note this device made up');
  await note(701, 'A synced note');

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')?.items.map((i) => i.title)).toEqual(['Synced task']);
  expect(groups.find((g) => g.key === 'notes')?.items.map((i) => i.title)).toEqual(['A synced note']);
});

it('offers a task linked onto this board from another board — membership, not home space', async () => {
  await task(1, 'Lives on the other board', { space: OTHER_SPACE });
  await link(1, SPACE, { isHome: 0, isListed: 1 });

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')?.items.map((i) => i.title)).toEqual(['Lives on the other board']);
});

it('never offers a sub-task whose only link to this board is unlisted', async () => {
  await task(1, 'Hidden sub-task', { isListed: 0 });

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')).toBeUndefined();
});

it('never crosses tenants, even at the same space id', async () => {
  await task(1, 'Gala task', { tenant: GALA, space: SPACE });
  await task(1, 'Other tenant task', { tenant: OTHER_TENANT, space: SPACE });

  const groups = await linkOptions(db, { tenantId: GALA, spaceId: SPACE, query: '' });

  expect(groups.find((g) => g.key === 'tasks')?.items.map((i) => i.title)).toEqual(['Gala task']);
});
