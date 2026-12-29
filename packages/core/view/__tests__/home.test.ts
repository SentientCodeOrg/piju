import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { rememberMe, rememberWorkspaces } from '../../store/store';
import { datedDay } from '../../when/format';
import { home, shapeHome, WORK_ROWS, WORK_SOON_DAYS } from '../home';

/**
 * `home()`'s `needsYou`/`dueSoon`, checked clause for clause against the PHP
 * they mirror: `OverviewDigest::needsYouNow()`/`dueSoon()`
 * (`app/Services/OverviewDigest.php:242-327`) and `mineOpen()`/`unblocked()`
 * (`:1136,1185`).
 */

const TODAY = '2026-09-21';
const READER = 900;
let db: Db;

const task = (
  id: number, overrides: Partial<{ assignedTo: number | null; dueDate: string | null; type: string; completedAt: string | null; tenantId: number }> = {}
) => {
  const { assignedTo = READER, dueDate = TODAY, type = 'task', completedAt = null, tenantId = 1 } = overrides;

  return db.run(
    `insert into tasks (tenant_id, id, space_id, title, type, assigned_to, due_date, completed_at, priority)
     values (?, ?, 10, ?, ?, ?, ?, ?, 'medium')`,
    [tenantId, id, `Task ${id}`, type, assignedTo, dueDate, completedAt]
  );
};

const block = (tenantId: number, blockerTaskId: number, blockedTaskId: number) =>
  db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?, ?, ?, 1)', [tenantId, blockerTaskId, blockedTaskId]);

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Gala board', 'team'), (2, 10, 'Studio board', 'team')");
  await rememberMe(db, { id: READER, name: 'Reader', initials: 'RE' });
});

afterEach(async () => db.close());

it('needsYou: assigned to me, open, due today or before, today first, then by due date then id', async () => {
  await task(1, { dueDate: '2026-09-19' }); // late
  await task(2, { dueDate: TODAY });        // today
  await task(3, { dueDate: '2026-09-22' }); // not yet — dueSoon's, not this card's
  await task(4, { assignedTo: 800 });       // somebody else's
  await task(5, { completedAt: '2026-09-20T10:00:00Z' }); // done

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => c.id)).toEqual([2, 1]);
  expect(found.needsYou.count).toBe(2);
  expect(found.needsYou.seeAll).toBe(false);
});

it('needsYou: due-today rows come first; overdue follows, oldest-first, and takes the slots today leaves', async () => {
  for (let i = 1; i <= 7; i += 1) await task(i, { dueDate: `2026-09-${String(10 + i).padStart(2, '0')}` }); // 7 overdue, 11th..17th
  await task(20, { dueDate: TODAY });
  await task(21, { dueDate: TODAY });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => c.id)).toEqual([20, 21, 1, 2, 3, 4]);
  expect(found.needsYou.count).toBe(9);
});

it('needsYou: a full day of today rows still leaves three slots for the late ones', async () => {
  for (let i = 1; i <= 7; i += 1) await task(i, { dueDate: `2026-09-${String(10 + i).padStart(2, '0')}` });
  for (let i = 20; i <= 26; i += 1) await task(i, { dueDate: TODAY });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => c.id)).toEqual([20, 21, 22, 1, 2, 3]);
});

it('needsYou: mineOpen() is assigned_to = me — an unassigned task on my personal board is My tasks, not Needs you', async () => {
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 11, 'Mine', 'private', 1)");
  await task(1, { assignedTo: null });
  await db.run("insert into links (tenant_id, task_id, space_id, is_listed, rank, is_home) values (1, 1, 11, 1, 'a', 1)");
  await task(2);

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.today.map((c) => c.id)).toContain(1); // My tasks' membership still draws it
  expect(found.needsYou.cards.map((c) => c.id)).toEqual([2]);
  expect(found.needsYou.count).toBe(1);
});

it('needsYou: excludes approvals — mineOpen()’s own clause', async () => {
  await task(1, { type: 'approval' });
  await task(2);

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => c.id)).toEqual([2]);
});

it('needsYou: a blocked task is excluded from the list but stays in the reschedule backlog', async () => {
  await task(1, { dueDate: '2026-09-19' });
  await task(2, { dueDate: '2026-09-18', tenantId: 1 }); // the blocker, still open
  await block(1, 2, 1);

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => c.id)).not.toContain(1);
  // `late` — the reschedule control's own uncapped set — keeps the blocked task in,
  // matching `overdueDates()`'s own docblock.
  expect(found.late.cards.map((c) => c.id)).toContain(1);
});

it('needsYou: capped at WORK_ROWS, with the uncapped count and seeAll behind it', async () => {
  for (let id = 1; id <= WORK_ROWS + 2; id += 1) {
    await task(id, { dueDate: '2026-09-19' });
  }

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards).toHaveLength(WORK_ROWS);
  expect(found.needsYou.count).toBe(WORK_ROWS + 2);
  expect(found.needsYou.seeAll).toBe(true);
});

it('needsYou: a blocked task counts toward See all, as urgency() does, without being a row', async () => {
  await task(1, { dueDate: '2026-09-19' });
  await task(2, { dueDate: '2026-09-18', tenantId: 1 }); // the blocker, overdue itself
  await block(1, 2, 1);

  const found = await home(db, TODAY, { mineOnly: true });

  // Rows: only the unblocked blocker. Count: both — `dueCount()` never asks `unblocked()`.
  expect(found.needsYou.cards.map((c) => c.id)).toEqual([2]);
  expect(found.needsYou.count).toBe(2);
  expect(found.needsYou.seeAll).toBe(true);
});

it('dueSoon: strictly after today, through today + WORK_SOON_DAYS, unblocked and mine', async () => {
  await task(1, { dueDate: TODAY });                                   // needsYou's, not this one
  await task(2, { dueDate: '2026-09-22' });                            // tomorrow — in
  await task(3, { dueDate: '2026-09-28' });                            // today + 7 — in (SOON_DAYS)
  await task(4, { dueDate: '2026-09-29' });                            // one day past the window — out
  await task(5, { dueDate: '2026-09-23', assignedTo: 800 });           // not mine

  expect(WORK_SOON_DAYS).toBe(7);
  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.dueSoon.cards.map((c) => c.id)).toEqual([2, 3]);
  expect(found.dueSoon.count).toBe(2);
});

it('dueSoon: a blocked task is excluded, same rule as needsYou', async () => {
  await task(1, { dueDate: '2026-09-23' });
  await task(2, { dueDate: '2026-09-18' });
  await block(1, 2, 1);

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.dueSoon.cards).toHaveLength(0);
  expect(found.dueSoon.count).toBe(0);
});

it('without a stored identity, both cards are empty rather than widened to every task', async () => {
  await task(1, { dueDate: '2026-09-19' });

  // `shapeHome()` with no `mine` argument at all — the identity-less half,
  // same fact `today`'s own docblock states for its own split.
  const found = shapeHome(await (async () => {
    const { cardsWhere, pendingKeys } = await import('../cards');
    return cardsWhere(db, '1 = 1', [], TODAY, await pendingKeys(db));
  })(), TODAY);

  expect(found.needsYou).toEqual({ cards: [], count: 0, seeAll: false, dueOrder: [] });
  expect(found.dueSoon).toEqual({ cards: [], count: 0 });
});

it('mixes two workspaces’ own id spaces without treating a shared numeric id as one task', async () => {
  await task(1, { dueDate: '2026-09-19', tenantId: 1 });
  await task(1, { dueDate: '2026-09-20', tenantId: 2 });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.needsYou.cards.map((c) => `${c.tenantId}:${c.id}`)).toEqual(['1:1', '2:1']);
});

/**
 * Adversarial review finding 1: `home()`'s own `clock` option, threaded to
 * `cardsWhere` and on into `toCard` — Home's rows must not be stuck at 24h.
 */
it('draws a card’s own `when` at 12h when the reader’s clock option says so', async () => {
  await task(1, { dueDate: TODAY });
  await db.run("update tasks set due_time = '14:00' where tenant_id = 1 and id = 1");

  const at24h = await home(db, TODAY, { mineOnly: true });
  const at12h = await home(db, TODAY, { mineOnly: true, clock: '12h' });

  expect(at24h.needsYou.cards[0]?.when).toContain('14:00');
  expect(at12h.needsYou.cards[0]?.when).toContain('2:00 PM');
});

it('late.stale: more than 14 days late, oldest first, capped at 20 — exactly 14 days is not stale', async () => {
  await task(1, { dueDate: '2026-09-07' }); // exactly 14 days late: not stale
  await task(2, { dueDate: '2026-09-06' }); // 15 days: stale
  await task(3, { dueDate: '2026-08-01' }); // older: first

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.late.count).toBe(3);
  expect(found.late.stale.map((c) => c.id)).toEqual([3, 2]);

  for (let i = 10; i < 40; i += 1) await task(i, { dueDate: '2026-07-01' });

  expect((await home(db, TODAY, { mineOnly: true })).late.stale).toHaveLength(20);
});

it('late.stale: only my own open tasks — a teammate\'s or an approval never enters; staleCount is uncapped, mineCount is mine only', async () => {
  await task(1, { dueDate: '2026-08-01' });
  await task(2, { dueDate: '2026-08-01', assignedTo: 800 });   // a teammate's, editable but not mine
  await task(3, { dueDate: '2026-08-01', type: 'approval' });  // an approval
  await task(4, { dueDate: '2026-09-18' });                    // late, not stale

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.late.count).toBe(4);
  expect(found.late.stale.map((c) => c.id)).toEqual([1]);
  expect(found.late.staleCount).toBe(1);
  expect(found.late.mineCount).toBe(2);

  for (let i = 10; i < 40; i += 1) await task(i, { dueDate: '2026-07-01' });

  const many = await home(db, TODAY, { mineOnly: true });

  expect(many.late.stale).toHaveLength(20);
  expect(many.late.staleCount).toBe(31);
});

it('late.mineCount is 0 when only a teammate\'s task is late', async () => {
  await task(1, { dueDate: '2026-09-01', assignedTo: 800 });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.late.count).toBe(1);
  expect(found.late.mineCount).toBe(0);
  expect(found.late.staleCount).toBe(0);
});

// ── comingUp: OverviewDigest::comingUp() on this device's rows ─────────────

it('comingUp: an empty week is seven days, tomorrow through today + 7, each with nothing', async () => {
  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.comingUp.map((day) => day.day)).toEqual([
    '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27', '2026-09-28',
  ]);
  expect(found.comingUp.every((day) => day.count === 0 && day.first === null)).toBe(true);
});

it('comingUp: counts every task on a day, past the cap, and leads with the lowest id', async () => {
  await task(8, { dueDate: '2026-09-24' });
  await task(3, { dueDate: '2026-09-24' });
  for (let id = 20; id < 28; id += 1) await task(id, { dueDate: '2026-09-25' }); // more than dueSoon's six rows

  const found = await home(db, TODAY, { mineOnly: true });
  const byDay = Object.fromEntries(found.comingUp.map((day) => [day.day, day]));

  expect(byDay['2026-09-24'].count).toBe(2);
  expect(byDay['2026-09-24'].first?.id).toBe(3);
  expect(byDay['2026-09-25'].count).toBe(8);
  expect(found.dueSoon.cards).toHaveLength(WORK_ROWS);
});

it('comingUp: the dueSoon set — a blocked, somebody else\'s, done, undated, today or past-the-week task is not counted', async () => {
  await task(1, { dueDate: '2026-09-23' });                                 // counted
  await task(2, { dueDate: '2026-09-23' }); await block(1, 9, 2);           // blocked
  await task(3, { dueDate: '2026-09-23', assignedTo: 800 });                // a teammate's
  await task(4, { dueDate: '2026-09-23', completedAt: '2026-09-20T10:00:00Z' });
  await task(5, { dueDate: TODAY });                                        // today is needsYou's
  await task(6, { dueDate: '2026-09-29' });                                 // day 8
  await task(7, { dueDate: null });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.comingUp.map((day) => day.count)).toEqual([0, 1, 0, 0, 0, 0, 0]);
  expect(found.comingUp[1].first?.id).toBe(1);
  expect(found.comingUp.reduce((sum, day) => sum + day.count, 0)).toBe(found.dueSoon.count);
});

it('late.mineOldestLabel: the oldest of MY late tasks, so a teammate\'s older one never moves the late bar', async () => {
  await task(1, { dueDate: '2026-09-01', assignedTo: 800 }); // a teammate's, older
  await task(2, { dueDate: '2026-09-15' });
  await task(3, { dueDate: '2026-09-18' });

  const found = await home(db, TODAY, { mineOnly: true });

  expect(found.late.count).toBe(3);
  expect(found.late.mineCount).toBe(2);
  expect(found.late.oldestLabel).toContain('1');
  expect(found.late.mineOldestLabel).toBe(datedDay('2026-09-15', TODAY));
  expect(found.late.mineOldestLabel).not.toBe(found.late.oldestLabel);
});

it('late.mineOldestLabel is null when nothing of mine is late', async () => {
  await task(1, { dueDate: '2026-09-01', assignedTo: 800 });

  expect((await home(db, TODAY, { mineOnly: true })).late.mineOldestLabel).toBeNull();
});
