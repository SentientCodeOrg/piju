import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { cardsWhereEditable } from '../cards';

/**
 * `Card.canEdit` — the phone-side gate the Agenda's drag is offered on: the
 * reader's `space_roles` on the card's home board OR any board it is linked
 * onto (cross-posted), at editor or above, the same union
 * `TaskAccessService::canEditTask()` takes server-side. `true` when
 * `space_roles` was never sent at all (an older server, "cannot say"). Only
 * `cardsWhereEditable()` computes it — `cardsWhere()` itself (Home, search,
 * a board, subtasks) never pays for the correlated subquery.
 */

let db: Db;

beforeEach(async () => { db = await freshDb(); });
afterEach(async () => { await db.close(); });

const task = (id: number, space = 10) =>
  db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (10, ?, ?, 'Task', 'task', 'medium')", [id, space]);
const role = (space: number, roleName: string) =>
  db.run('insert into space_roles (tenant_id, space_id, role) values (10, ?, ?)', [space, roleName]);
const link = (taskId: number, space: number) =>
  db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (10, ?, ?, 'a', 0, 1)", [taskId, space]);

const editableOf = async (id: number): Promise<boolean | undefined> => {
  const cards = await cardsWhereEditable(db, 't.tenant_id = 10 and t.id = ?', [id], '2026-09-24', new Set());
  return cards[0]?.canEdit;
};

it('no space_roles row synced at all reads as "cannot say", allowed', async () => {
  await task(1);
  expect(await editableOf(1)).toBe(true);
});

it('owner and editor may edit; commenter and viewer (a guest) may not', async () => {
  await task(1, 10); await role(10, 'owner');
  await task(2, 11); await role(11, 'editor');
  await task(3, 12); await role(12, 'commenter');
  await task(4, 13); await role(13, 'viewer');

  expect(await editableOf(1)).toBe(true);
  expect(await editableOf(2)).toBe(true);
  expect(await editableOf(3)).toBe(false);
  expect(await editableOf(4)).toBe(false);
});

it('roles synced for other boards but none for this one is a real refusal, not "cannot say"', async () => {
  await task(1, 10);
  await role(99, 'editor');

  expect(await editableOf(1)).toBe(false);
});

it('a task cross-posted (linked) onto an editable board may still be dragged though its home board is view-only', async () => {
  await task(1, 10);
  await role(10, 'viewer');
  await role(20, 'editor');
  await link(1, 20);

  expect(await editableOf(1)).toBe(true);
});

it('a task linked onto a board with no role, and view-only at home, stays refused', async () => {
  await task(1, 10);
  await role(10, 'viewer');
  await role(30, 'editor');
  await link(1, 20);

  expect(await editableOf(1)).toBe(false);
});

/**
 * The correlated `links` subquery must SEARCH on `links`' own primary key
 * `(tenant_id, task_id, space_id)`, never SCAN the whole table — the same
 * concern `mine.test.ts`'s "reads the chosen board's links only" guards for
 * `myTasks()`'s own narrowing read. Captures the real SQL `cardsWhereEditable`
 * sends (rather than a copy that could drift from it) and runs SQLite's own
 * `EXPLAIN QUERY PLAN` over it.
 */
it('SEARCHes `links` by its primary key rather than SCANning it', async () => {
  await task(1, 10);
  await link(1, 20);
  await role(20, 'editor');

  const rawAll = db.all.bind(db);
  const captured: { sql: string; params: unknown[] }[] = [];

  vi.spyOn(db, 'all').mockImplementation(async (sql: string, params: unknown[] = []) => {
    captured.push({ sql, params });
    return rawAll(sql, params as never);
  });

  await editableOf(1);

  const cardQuery = captured.find(({ sql }) => /can_edit/.test(sql));
  expect(cardQuery).toBeDefined();

  const plan = await rawAll<{ detail: string }>(`explain query plan ${cardQuery!.sql}`, cardQuery!.params as never);
  // `detail` names the alias ("SEARCH l …"), not the bare table name — the index it picks does: `sqlite_autoindex_links_1`.
  const linkSteps = plan.filter((row) => /links/i.test(row.detail));

  expect(linkSteps.length).toBeGreaterThan(0);
  expect(linkSteps.every((row) => /^SEARCH\b/i.test(row.detail))).toBe(true);
  expect(linkSteps.some((row) => /^SCAN\b/i.test(row.detail))).toBe(false);
});
