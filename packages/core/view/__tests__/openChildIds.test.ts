/**
 * `openChildIds()` (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md):
 * ids of a task's open, direct children the local actor may EDIT — the
 * toast's "Complete them" reads this before it writes. Same rule as
 * `cardsWhereEditable`'s `canEdit` (`cards.ts`'s `CAN_EDIT_EXISTS`).
 */

import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { openChildIds } from '../cards';

let db: Db;

beforeEach(async () => { db = await freshDb(); });
afterEach(async () => { await db.close(); });

const task = (
  tenant: number, id: number,
  over: { space?: number; parent?: number | null; done?: string | null } = {}
) => db.run(
  'insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority, completed_at) values (?, ?, ?, ?, ?, \'task\', \'medium\', ?)',
  [tenant, id, over.space ?? 10, over.parent ?? null, `Task ${id}`, over.done ?? null]
);
const role = (tenant: number, space: number, roleName: string) =>
  db.run('insert into space_roles (tenant_id, space_id, role) values (?, ?, ?)', [tenant, space, roleName]);

it('an open, editable child comes back', async () => {
  await task(1, 1); await task(1, 2, { parent: 1 });
  await role(1, 10, 'editor');

  expect(await openChildIds(db, 1, 1)).toEqual([2]);
});

it('a completed child is excluded', async () => {
  await task(1, 1);
  await task(1, 2, { parent: 1, done: '2026-09-25T10:00:00Z' });
  await role(1, 10, 'editor');

  expect(await openChildIds(db, 1, 1)).toEqual([]);
});

it('a read-only child (viewer role on its board) is excluded', async () => {
  await task(1, 1, { space: 10 }); await task(1, 2, { parent: 1, space: 10 });
  await role(1, 10, 'viewer');

  expect(await openChildIds(db, 1, 1)).toEqual([]);
});

it('no space_roles synced at all reads as "cannot say", allowed', async () => {
  await task(1, 1); await task(1, 2, { parent: 1 });

  expect(await openChildIds(db, 1, 1)).toEqual([2]);
});

it('never crosses into another tenant\'s same-numbered task', async () => {
  await task(1, 1); await task(1, 2, { parent: 1 });
  await task(2, 1); await task(2, 2, { parent: 1 });
  await role(1, 10, 'editor'); await role(2, 10, 'editor');

  expect(await openChildIds(db, 1, 1)).toEqual([2]);
  expect(await openChildIds(db, 2, 1)).toEqual([2]);
});
