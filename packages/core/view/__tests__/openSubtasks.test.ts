/**
 * `Card.openSubtasks` (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md):
 * direct children with `completed_at is null`, unfiltered, keyed by
 * `(tenant_id, parent_task_id)` because a list spans workspaces.
 */

import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { cardsWhere, cardsWhereEditable } from '../cards';
import { board } from '../boards';

let db: Db;

beforeEach(async () => { db = await freshDb(); });
afterEach(async () => { await db.close(); });

const task = (
  tenant: number, id: number,
  over: { space?: number; parent?: number | null; done?: string | null; title?: string } = {}
) => db.run(
  'insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority, completed_at) values (?, ?, ?, ?, ?, \'task\', \'medium\', ?)',
  [tenant, id, over.space ?? 10, over.parent ?? null, over.title ?? `Task ${id}`, over.done ?? null]
);

it('counts open direct children only, keyed by the tenant so two workspaces sharing a parent id never mix', async () => {
  await task(1, 1); await task(1, 2, { parent: 1 }); await task(1, 3, { parent: 1 });
  await task(2, 1); await task(2, 2, { parent: 1 });

  const [gala] = await cardsWhere(db, 't.tenant_id = 1 and t.id = 1', [], '2026-09-26', new Set());
  const [studio] = await cardsWhere(db, 't.tenant_id = 2 and t.id = 1', [], '2026-09-26', new Set());

  expect(gala.openSubtasks).toBe(2);
  expect(studio.openSubtasks).toBe(1);
});

it('never counts a done child', async () => {
  await task(1, 1);
  await task(1, 2, { parent: 1, done: '2026-09-25T10:00:00Z' });
  await task(1, 3, { parent: 1 });

  const [parent] = await cardsWhere(db, 't.tenant_id = 1 and t.id = 1', [], '2026-09-26', new Set());

  expect(parent.openSubtasks).toBe(1);
});

it('is 0 for a card with no children, never undefined', async () => {
  await task(1, 1);

  const [parent] = await cardsWhere(db, 't.tenant_id = 1 and t.id = 1', [], '2026-09-26', new Set());

  expect(parent.openSubtasks).toBe(0);
});

it('never counts a grandchild', async () => {
  await task(1, 1);
  await task(1, 2, { parent: 1 });
  await task(1, 3, { parent: 2 });

  const [parent] = await cardsWhere(db, 't.tenant_id = 1 and t.id = 1', [], '2026-09-26', new Set());

  expect(parent.openSubtasks).toBe(1);
});

it('the board path carries it', async () => {
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Gala board', 'team')");
  await task(1, 1);
  await task(1, 2, { parent: 1 });
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (1, 1, 10, 'a', 1, 1), (1, 2, 10, 'b', 1, 1)");

  const view = await board(db, 1, 10, '2026-09-26');

  expect(view.cards.find((c) => c.id === 1)?.openSubtasks).toBe(1);
  expect(view.cards.find((c) => c.id === 2)?.openSubtasks).toBe(0);
});

it('Calendar\'s cardsWhereEditable carries it too', async () => {
  await task(1, 1, { title: 'Parent' });
  await db.run("update tasks set due_date = '2026-09-26' where tenant_id = 1 and id = 1");
  await task(1, 2, { parent: 1 });

  const [parent] = await cardsWhereEditable(
    db, 't.tenant_id = 1 and t.due_date >= ? and t.due_date <= ?', ['2026-09-01', '2026-09-30'], '2026-09-26', new Set()
  );

  expect(parent.openSubtasks).toBe(1);
});
