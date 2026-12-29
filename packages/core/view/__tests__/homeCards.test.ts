import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Db, SqlValue } from '../../store/db';
import { freshDb } from '../../store/node';
import { applyPull, rememberMe, rememberWorkspaces, type Applicable } from '../../store/store';
import {
  homeApprovals, homeBlocked, homeDoneThisWeek, homeFiles, homeMentions, homeNotes, homeOverdueDates, newForYou, parentTitles,
  HOME_APPROVAL_LIMIT, HOME_CARD_LIMIT, MENTION_SCAN_LIMIT, type HomeLatestRow, type HomeMention,
} from '../homeCards';
import { cardsWhere, type Card } from '../cards';

/** The reader is always seeded in `seed()` below; only one test removes the identity on purpose. */
async function mentionsOf(today: string): Promise<HomeMention[]> {
  const found = await homeMentions(db, today);
  expect(found).not.toBeNull();
  return (found as { mentions: HomeMention[] }).mentions;
}

const TODAY = '2026-09-21';
let db: Db;
const dirs: string[] = [];

const task = (tenant: number, id: number, title: string, space = 10) =>
  db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, ?, ?, ?, 'task', 'medium')", [tenant, id, space, title]);
const file = (tenant: number, id: number, taskId: number, name: string, createdAt: string, stored = 'opaque.bin') =>
  db.run('insert into attachments (tenant_id, id, task_id, filename, original_name, size_bytes, created_at) values (?, ?, ?, ?, ?, ?, ?)', [tenant, id, taskId, stored, name, 1500, createdAt]);
const comment = (tenant: number, id: number, taskId: number, body: string, createdAt: string, userId: number | null = 900) =>
  db.run('insert into comments (tenant_id, id, task_id, user_id, body, created_at) values (?, ?, ?, ?, ?, ?)', [tenant, id, taskId, userId, body, createdAt]);
const page = (over: Partial<Applicable> = {}): Applicable => ({
  cursor: 'next', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], task: [], section: [] }, ...over,
});

async function seed() {
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Gala board', 'team'), (2, 10, 'Studio board', 'team')");
  await task(1, 1, 'Parent 1/1'); await task(1, 2, 'Parent 1/2'); await task(2, 1, 'Parent 2/1');
  await rememberMe(db, { id: 900, name: 'Reader', initials: 'RE' });
}

beforeEach(async () => { db = await freshDb(); await seed(); });
afterEach(async () => { await db.close(); dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })); });

it('projects the most recently attached files, newest first, with their parent task hydrated', async () => {
  await file(1, 1, 1, 'Older.pdf', '2026-09-18T10:00:00Z');
  await file(1, 2, 2, 'Newer.pdf', '2026-09-19T10:00:00Z');
  const found = await homeFiles(db, TODAY);
  expect(found.files.map((f) => f.name)).toEqual(['Newer.pdf', 'Older.pdf']);
  expect(found.files[0]).toMatchObject({ id: 2, sizeBytes: 1500, task: { tenantId: 1, id: 2, title: 'Parent 1/2', spaceName: 'Gala board', workspaceName: 'Gala' } });
});

it('falls back to the stored filename when original_name is blank', async () => {
  await file(1, 1, 1, '', '2026-09-18T10:00:00Z', 'fallback.txt');
  expect((await homeFiles(db, TODAY)).files[0].name).toBe('fallback.txt');
});

it('cannot borrow a same-numbered file or task from another workspace', async () => {
  await file(1, 1, 1, 'Tenant one.pdf', '2026-09-18T10:00:00Z');
  await file(2, 1, 1, 'Tenant two.pdf', '2026-09-19T10:00:00Z');
  const found = await homeFiles(db, TODAY);
  expect(found.files).toHaveLength(2);
  const [newer, older] = found.files;
  expect(newer).toMatchObject({ id: 1, name: 'Tenant two.pdf', task: { tenantId: 2, id: 1, title: 'Parent 2/1', spaceName: 'Studio board' } });
  expect(older).toMatchObject({ id: 1, name: 'Tenant one.pdf', task: { tenantId: 1, id: 1, title: 'Parent 1/1', spaceName: 'Gala board' } });
});

it('omits a file whose parent task was deleted locally, ahead of its sync tombstone', async () => {
  await file(1, 1, 1, 'Attached.pdf', '2026-09-18T10:00:00Z');
  await db.run('delete from tasks where tenant_id = 1 and id = 1');
  expect((await homeFiles(db, TODAY)).files).toEqual([]);
});

it('omits a file whose task has no visible board left', async () => {
  await task(1, 9, 'Orphan board', 999);
  await file(1, 9, 9, 'Orphan.pdf', '2026-09-18T10:00:00Z');
  expect((await homeFiles(db, TODAY)).files).toEqual([]);
});

it('reflects a whole-set attachment replacement from sync', async () => {
  await file(1, 1, 1, 'First.pdf', '2026-09-18T10:00:00Z');
  await file(1, 2, 2, 'Second.pdf', '2026-09-19T10:00:00Z');
  expect((await homeFiles(db, TODAY)).files).toHaveLength(2);
  await applyPull(db, 1, page({ attachments: [{ id: 2, task_id: 2, filename: 'second.bin', original_name: 'Second.pdf', mime_type: null, size_bytes: 1500, created_at: '2026-09-19T10:00:00Z' }] }));
  expect((await homeFiles(db, TODAY)).files.map((f) => f.name)).toEqual(['Second.pdf']);
});

it('caps at the fetch limit', async () => {
  for (let i = 1; i <= HOME_CARD_LIMIT + 3; i++) await file(1, i, 1, `File ${i}.pdf`, `2026-09-${String(i).padStart(2, '0')}T10:00:00Z`);
  expect((await homeFiles(db, TODAY)).files).toHaveLength(HOME_CARD_LIMIT);
});

it('returns the same file projection after the real database file is reopened', async () => {
  await file(1, 1, 1, 'Persisted.pdf', '2026-09-18T10:00:00Z');
  const dir = mkdtempSync(join(tmpdir(), 'piju-home-cards-')); dirs.push(dir);
  const path = join(dir, 'home.sqlite');
  await db.close(); db = await freshDb(path); await seed(); await file(1, 1, 1, 'Persisted.pdf', '2026-09-18T10:00:00Z');
  const before = await homeFiles(db, TODAY);
  await db.close(); db = await freshDb(path);
  expect(await homeFiles(db, TODAY)).toEqual(before);
});

// ── mentions ──────────────────────────────────────────────────────────────

it('answers null, not a fabricated empty list, until the reader has a stored identity', async () => {
  await db.run('delete from identity');
  await comment(1, 1, 1, 'Hey <@900>, look at this.', '2026-09-18T10:00:00Z');
  expect(await homeMentions(db, TODAY)).toBeNull();
});

it('finds a comment naming the reader and carries a plain-text, truncated snippet', async () => {
  await comment(1, 1, 1, 'Hey <@900>, **please** check the *budget* before Friday.', '2026-09-18T10:00:00Z');
  const found = await mentionsOf(TODAY);
  expect(found).toHaveLength(1);
  expect(found[0].card).toMatchObject({ tenantId: 1, id: 1, title: 'Parent 1/1' });
  expect(found[0].snippet).toBe('Hey @Reader, please check the budget before Friday.');
});

it('spells the mention as the person’s name, not the parser’s "@person"', async () => {
  await db.run("insert into people (tenant_id, id, name) values (1, 901, 'Marta Rossi')");
  await comment(1, 1, 1, 'Ciao <@900> e <@901>, riesci a fare?', '2026-09-18T10:00:00Z');
  expect((await mentionsOf(TODAY))[0].snippet).toBe('Ciao @Reader e @Marta Rossi, riesci a fare?');
});

it('never mistakes a colleague’s mention, or a mere numeric neighbour, for the reader’s own', async () => {
  await comment(1, 1, 1, 'Hey <@901>, not you.', '2026-09-18T10:00:00Z');
  await comment(1, 2, 2, 'Ping <@9000>, unrelated id.', '2026-09-19T10:00:00Z');
  expect(await mentionsOf(TODAY)).toEqual([]);
});

it('rejects a literal <@id> sitting in a code span rather than a real mention token', async () => {
  await comment(1, 1, 1, 'Paste this verbatim: `<@900>` is the syntax.', '2026-09-18T10:00:00Z');
  expect(await mentionsOf(TODAY)).toEqual([]);
});

it('keeps one row per task, the newest mention on it, task order newest first', async () => {
  await comment(1, 1, 1, 'First mention <@900>.', '2026-09-18T09:00:00Z');
  await comment(1, 2, 1, 'Second, newer mention <@900>.', '2026-09-18T11:00:00Z');
  await comment(1, 3, 2, 'A different task <@900>.', '2026-09-19T09:00:00Z');
  const found = await mentionsOf(TODAY);
  expect(found.map((m) => [m.card.id, m.snippet])).toEqual([
    [2, 'A different task @Reader.'],
    [1, 'Second, newer mention @Reader.'],
  ]);
});

it('cannot borrow a same-numbered mention or task from another workspace', async () => {
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await comment(2, 1, 1, 'Studio also mentions <@900>.', '2026-09-20T09:00:00Z');
  await comment(1, 1, 1, 'Gala mentions <@900>.', '2026-09-18T09:00:00Z');
  const found = await mentionsOf(TODAY);
  expect(found.map((m) => [m.card.tenantId, m.card.id, m.card.workspaceName])).toEqual([
    [2, 1, 'Studio'],
    [1, 1, 'Gala'],
  ]);
});

it('omits a mention whose parent task was deleted locally, ahead of its sync tombstone', async () => {
  await comment(1, 1, 1, 'Look at this <@900>.', '2026-09-18T10:00:00Z');
  await db.run('delete from tasks where tenant_id = 1 and id = 1');
  expect(await mentionsOf(TODAY)).toEqual([]);
});

it('drops a mention once its comment is tombstoned by sync', async () => {
  await comment(1, 1, 1, 'Look at this <@900>.', '2026-09-18T10:00:00Z');
  expect(await mentionsOf(TODAY)).toHaveLength(1);
  await applyPull(db, 1, page({ tombstones: { space: [], section: [], task: [], comment: [1] } }));
  expect(await mentionsOf(TODAY)).toEqual([]);
});

it('returns the same mentions projection after the real database file is reopened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'piju-home-cards-mentions-')); dirs.push(dir);
  const path = join(dir, 'home.sqlite');
  await db.close(); db = await freshDb(path); await seed();
  await comment(1, 1, 1, 'Persisted mention <@900>.', '2026-09-18T10:00:00Z');
  const before = await homeMentions(db, TODAY);
  await db.close(); db = await freshDb(path);
  expect(await homeMentions(db, TODAY)).toEqual(before);
});

/**
 * ⚠️ THE SCAN IS BOUNDED, AND NOT BY THE CARD'S OWN FIVE. SQLite cannot pick
 * the winners here — the parser does, after the LIKE has over-matched — so the
 * query over-fetches; what it may not do is materialise every comment body in
 * every workspace this device holds, on every `app.revision`, the way
 * `homeFiles()` at its own `limit ?` never does.
 */
it('reads a bounded window of comments rather than every body that names the reader', async () => {
  for (let i = 1; i <= MENTION_SCAN_LIMIT + 50; i++) {
    await comment(1, i, 1, `Mention ${i} <@900>.`, '2026-09-18T10:00:00Z');
  }

  let widest = 0;
  const watched: Db = {
    ...db,
    async all<T>(sql: string, params?: SqlValue[]): Promise<T[]> {
      const rows = await db.all<T>(sql, params);

      if (sql.includes('from comments')) {
        widest = Math.max(widest, rows.length);
      }

      return rows;
    },
  };

  const found = await homeMentions(watched, TODAY);

  expect(found?.mentions).toHaveLength(1);
  expect(widest).toBeGreaterThan(0);
  expect(widest).toBeLessThanOrEqual(MENTION_SCAN_LIMIT);
});

// ── approvals ─────────────────────────────────────────────────────────────

/** `OverviewDigest::approvals()`'s four clauses as rows: type, assignee, completion, and a date that may be absent. */
const approval = (
  tenant: number, id: number, title: string,
  over: { dueDate?: string | null; assignedTo?: number | null; completedAt?: string | null; type?: string; space?: number } = {}
) => db.run(
  'insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, due_date, completed_at) values (?, ?, ?, ?, ?, \'medium\', ?, ?, ?)',
  [
    tenant, id, over.space ?? 10, title, over.type ?? 'approval',
    over.assignedTo === undefined ? 900 : over.assignedTo,
    over.dueDate ?? null, over.completedAt ?? null,
  ]
);

async function approvalsOf(today: string): Promise<Card[]> {
  const found = await homeApprovals(db, today);
  expect(found.mine).toBe(true);
  return found.approvals;
}

/**
 * ⚠️ IT WIDENS, IT DOES NOT REFUSE. A server with no `/api/v1/people` never
 * lands an identity at all and `sync()` swallows that, so answering `null`
 * here hid every approval on that server permanently rather than momentarily.
 * The rows come back unfiltered and `mine` tells the caller not to head them
 * "yours" — which is the heading `home()`'s own `waiting` was drawn under.
 */
it('widens to every open approval, rather than refusing, until the reader has a stored identity', async () => {
  await approval(1, 50, 'Mine, waiting');
  await approval(1, 51, 'A colleague’s', { assignedTo: 901 });
  await approval(1, 52, 'Nobody’s', { assignedTo: null });
  await approval(1, 53, 'Already granted', { completedAt: '2026-09-20T09:00:00Z' });
  await db.run('delete from identity');

  const found = await homeApprovals(db, TODAY);

  expect(found.mine).toBe(false);
  expect(found.approvals.map((card) => card.title)).toEqual(['Mine, waiting', 'A colleague’s', 'Nobody’s']);
});

it('projects the approvals assigned to the reader with their card hydrated', async () => {
  await approval(1, 50, 'Sign the contract', { dueDate: '2026-09-22' });
  const found = await approvalsOf(TODAY);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({
    tenantId: 1, id: 50, title: 'Sign the contract', type: 'approval',
    spaceName: 'Gala board', workspaceName: 'Gala', done: false,
  });
});

it('excludes a completed approval, one assigned to nobody, one assigned to somebody else, and an ordinary task', async () => {
  await approval(1, 50, 'Already granted', { completedAt: '2026-09-20T09:00:00Z' });
  await approval(1, 51, 'Nobody’s', { assignedTo: null });
  await approval(1, 52, 'A colleague’s', { assignedTo: 901 });
  await approval(1, 53, 'An ordinary task of mine', { type: 'task' });
  await approval(1, 54, 'A milestone of mine', { type: 'milestone' });
  await approval(1, 55, 'Mine, waiting');
  expect((await approvalsOf(TODAY)).map((card) => card.title)).toEqual(['Mine, waiting']);
});

/**
 * ⚠️ BOTH ROWS, EACH WITH ITS OWN WORKSPACE. Two workspaces are two id spaces:
 * a projection keyed by the bare number would answer with one of them twice,
 * which is the defect batch 1's review found in the row callbacks.
 */
it('cannot borrow a same-numbered approval from another workspace', async () => {
  await approval(1, 50, 'Gala’s own 50', { dueDate: '2026-09-22' });
  await approval(2, 50, 'Studio’s own 50', { dueDate: '2026-09-23' });
  const found = await approvalsOf(TODAY);
  expect(found.map((card) => [card.tenantId, card.id, card.title, card.workspaceName])).toEqual([
    [1, 50, 'Gala’s own 50', 'Gala'],
    [2, 50, 'Studio’s own 50', 'Studio'],
  ]);
});

/** `orderByRaw('due_date IS NULL')` then the date then the id — undated LAST, never first. */
it('orders by due date with the undated last, then by id', async () => {
  await approval(1, 53, 'No date at all');
  await approval(1, 52, 'Latest', { dueDate: '2026-09-30' });
  await approval(1, 51, 'Earliest', { dueDate: '2026-09-01' });
  await approval(1, 50, 'Also no date');
  await approval(1, 54, 'Earliest, later id', { dueDate: '2026-09-01' });
  expect((await approvalsOf(TODAY)).map((card) => card.title)).toEqual([
    'Earliest', 'Earliest, later id', 'Latest', 'Also no date', 'No date at all',
  ]);
});

/**
 * ⚠️ THE LIMIT IS THE QUERY'S, not a slice of a loaded set — so the rows the
 * cap discards are never materialised. A watcher over `db.all` is the only way
 * to tell the two apart from outside.
 */
it('bounds the fetch in SQL rather than loading every approval and slicing', async () => {
  for (let i = 1; i <= HOME_APPROVAL_LIMIT + 4; i++) {
    await approval(1, 60 + i, `Approval ${i}`, { dueDate: `2026-09-${String(i).padStart(2, '0')}` });
  }

  let widest = 0;
  const watched: Db = {
    ...db,
    async all<T>(sql: string, params?: SqlValue[]): Promise<T[]> {
      const rows = await db.all<T>(sql, params);
      if (sql.includes('from tasks t') && sql.includes('limit')) widest = Math.max(widest, rows.length);
      return rows;
    },
  };

  const found = await homeApprovals(watched, TODAY);
  expect(found.approvals).toHaveLength(HOME_APPROVAL_LIMIT);
  expect(widest).toBe(HOME_APPROVAL_LIMIT);
});

/**
 * ⚠️ SIX, THE NUMBER `OverviewDigest::approvals()` TAKES — not the five a card
 * of events takes. A reader with six saw six on the web and five here.
 */
it('draws the server approvals card\u2019s own six rather than a card of events\u2019 five', async () => {
  for (let i = 1; i <= 8; i++) {
    await approval(1, 70 + i, `Approval ${i}`, { dueDate: `2026-09-${String(i).padStart(2, '0')}` });
  }

  expect((await approvalsOf(TODAY)).map((card) => card.title)).toEqual([
    'Approval 1', 'Approval 2', 'Approval 3', 'Approval 4', 'Approval 5', 'Approval 6',
  ]);
  expect(HOME_APPROVAL_LIMIT).toBeGreaterThan(HOME_CARD_LIMIT);
});

/** The desktop draws the whole list; `null` is "every one", never a cap this file invented. */
it('answers every approval when the caller asks for no cap at all', async () => {
  for (let i = 1; i <= 8; i++) {
    await approval(1, 80 + i, `Approval ${i}`, { dueDate: `2026-09-${String(i).padStart(2, '0')}` });
  }

  expect((await homeApprovals(db, TODAY, null)).approvals).toHaveLength(8);
});

it('omits an approval whose task has no visible board left', async () => {
  await approval(1, 50, 'On a board this device cannot see', { space: 999 });
  expect(await approvalsOf(TODAY)).toEqual([]);
});

it('returns the same approvals projection after the real database file is reopened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'piju-home-cards-approvals-')); dirs.push(dir);
  const path = join(dir, 'home.sqlite');
  await db.close(); db = await freshDb(path); await seed();
  await approval(1, 50, 'Persisted approval', { dueDate: '2026-09-22' });
  const before = await homeApprovals(db, TODAY);
  await db.close(); db = await freshDb(path);
  expect(await homeApprovals(db, TODAY)).toEqual(before);
});

// ── the reader's own open work — `OverviewDigestTest`'s cases, locally ─────

const mine = (tenant: number, id: number, title: string, over: { due?: string | null; type?: string; assignee?: number | null; done?: string | null; space?: number; parent?: number | null } = {}) =>
  db.run(
    'insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority, assigned_to, due_date, completed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [tenant, id, over.space ?? 10, over.parent ?? null, title, over.type ?? 'task', 'medium', over.assignee === undefined ? 900 : over.assignee, over.due ?? null, over.done ?? null]
  );
const blocks = (tenant: number, blocked: number, blocker: number, open: boolean) =>
  db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?, ?, ?, ?)', [tenant, blocker, blocked, open ? 1 : 0]);

it('blocked: only work waiting on something unfinished, with the open-blocker count', async () => {
  await mine(1, 20, 'Book the venue'); await mine(1, 21, 'Sign off the budget'); await blocks(1, 20, 21, true);
  await mine(1, 22, 'Send the invitations'); await mine(1, 23, 'Draft the list', { done: '2026-09-20T10:00:00Z' }); await blocks(1, 22, 23, false);
  const found = await homeBlocked(db, TODAY);
  expect(found.map((card) => card.title)).toEqual(['Book the venue']);
  expect(found[0].blockedCount).toBe(1);
});

it('blocked: never somebody else\'s, never an approval, undated last, capped like approvals', async () => {
  await mine(1, 30, 'Theirs', { assignee: 901 }); await blocks(1, 30, 1, true);
  await mine(1, 31, 'An approval', { type: 'approval' }); await blocks(1, 31, 1, true);
  await mine(1, 32, 'Undated'); await blocks(1, 32, 1, true);
  for (let i = 1; i <= HOME_APPROVAL_LIMIT; i++) { await mine(2, 40 + i, `Dated ${i}`, { due: `2026-09-${String(10 + i).padStart(2, '0')}` }); await blocks(2, 40 + i, 1, true); }
  const found = await homeBlocked(db, TODAY);
  expect(found).toHaveLength(HOME_APPROVAL_LIMIT);
  expect(found.map((card) => card.title)).not.toContain('Undated');
  expect(found.map((card) => card.title)).not.toContain('Theirs');
  expect(found[0].title).toBe('Dated 1');
  expect((await homeBlocked(db, TODAY, 99)).at(-1)?.title).toBe('Undated');
});

it('the shift backlog is every overdue task, strictly before today, blocked ones included, never somebody else\'s', async () => {
  for (let i = 1; i <= 9; i++) await mine(1, 50 + i, `Late ${i}`, { due: `2026-09-${String(20 - i).padStart(2, '0')}` });
  await mine(1, 60, 'Today', { due: TODAY });
  await mine(1, 61, 'Waits, and is late', { due: '2026-09-18' }); await blocks(1, 61, 1, true);
  await mine(1, 62, 'Theirs', { due: '2026-09-18', assignee: 901 });
  await mine(1, 63, 'Approval', { due: '2026-09-18', type: 'approval' });
  await mine(1, 64, 'Finished', { due: '2026-09-18', done: '2026-09-19T10:00:00Z' });
  const found = await homeOverdueDates(db, TODAY);
  expect(found).toHaveLength(10);
  expect(found.map((row) => row.id)).toContain(61);
  expect(found.map((row) => row.id)).not.toContain(60);
  expect(found[0]).toEqual({ tenantId: 1, id: 59, dueDate: '2026-09-11' });
  expect(await homeOverdueDates(db, TODAY, 2)).toEqual([]);
});

it('done this week counts what the reader was assigned and closed since Monday, and nothing without an identity', async () => {
  // 2026-09-21 is a Monday.
  await mine(1, 70, 'Closed today', { done: new Date(2026, 8, 21, 9).toISOString() });
  await mine(1, 71, 'Closed Sunday night', { done: new Date(2026, 8, 20, 23, 30).toISOString() });
  await mine(1, 72, 'Somebody else closed it', { done: new Date(2026, 8, 21, 9).toISOString(), assignee: 901 });
  await mine(1, 73, 'An approval granted', { done: new Date(2026, 8, 21, 10).toISOString(), type: 'approval' });
  expect(await homeDoneThisWeek(db, TODAY)).toBe(2);
  await db.run('delete from identity');
  expect(await homeDoneThisWeek(db, TODAY)).toBe(0);
});

const note = (id: number, title: string, updatedAt: string, pinnedAt: string | null = null, space = 10, tenant = 1) =>
  db.run('insert into notes (tenant_id, id, space_id, title, rank, pinned_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)', [tenant, id, space, title, '', pinnedAt, updatedAt]);

it('notes: latest is what was edited last, a pin holds no place, and the card stops at its cap', async () => {
  await note(1, 'Written today, untouched', '2026-09-20T09:00:00Z');
  await note(2, 'Pinned in March, fixed today', '2026-09-21T09:00:00Z', '2026-03-01T09:00:00Z');
  await note(3, 'Pinned in March', '2026-03-01T09:00:00Z', '2026-03-02T09:00:00Z');
  expect((await homeNotes(db)).latest.map((row) => row.title)).toEqual(['Pinned in March, fixed today', 'Written today, untouched', 'Pinned in March']);
  for (let i = 4; i <= HOME_CARD_LIMIT + 5; i++) await note(i, `Note ${i}`, `2026-08-${String(i).padStart(2, '0')}T09:00:00Z`);
  expect((await homeNotes(db)).latest).toHaveLength(HOME_CARD_LIMIT);
});

it('notes: pinned is ordered by the pin, an unpinned note is not in it, a board this device lacks hides its notes', async () => {
  await note(1, 'Pinned first', '2026-09-20T09:00:00Z', '2026-08-01T09:00:00Z');
  await note(2, 'Pinned second', '2026-08-02T09:00:00Z', '2026-08-20T09:00:00Z');
  await note(3, 'Just written', '2026-09-21T09:00:00Z');
  await note(4, 'Secret runbook', '2026-09-21T09:00:00Z', '2026-09-21T09:00:00Z', 999);
  const found = await homeNotes(db);
  expect(found.pinned.map((row) => row.title)).toEqual(['Pinned second', 'Pinned first']);
  expect(found.latest.map((row) => row.title)).not.toContain('Secret runbook');
  expect((await homeNotes(db, HOME_CARD_LIMIT, 2)).latest).toEqual([]);
});

it('names each sub-task\'s parent, never a same-numbered task in another workspace', async () => {
  await mine(2, 80, 'Child', { parent: 1 });
  const [child] = await cardsWhere(db, 't.tenant_id = 2 and t.id = 80', [], TODAY, new Set());
  expect((await parentTitles(db, [child])).get('2:1')).toBe('Parent 2/1');
});

it('reads "mine" as the web does — assigned to the reader; an unnamed task on their own board is not theirs here', async () => {
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 13, 'My tasks', 'private', 1)");
  await mine(1, 90, 'Mine, unnamed, late', { assignee: null, space: 13, due: '2026-09-18' });
  await db.run('insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (1, 90, 13, ?, 1, 1)', ['a']);
  await blocks(1, 90, 1, true);
  await mine(1, 91, 'Mine, named, late', { space: 13, due: '2026-09-18', done: null });
  await blocks(1, 91, 1, true);
  expect((await homeOverdueDates(db, TODAY)).map((row) => row.id)).toEqual([91]);
  expect((await homeBlocked(db, TODAY)).map((card) => card.id)).toEqual([91]);
});



it('notes carry their folder name from the same workspace and board', async () => {
  await note(1, 'Runbook', '2026-09-21T09:00:00Z');
  await db.run("insert into note_folders (tenant_id, id, space_id, name, rank) values (1, 8, 10, 'Launch', 'a'), (2, 8, 10, 'Other workspace', 'a')");
  await db.run('update notes set folder_id = 8 where tenant_id = 1 and id = 1');
  expect((await homeNotes(db)).latest[0].folderName).toBe('Launch');
  await db.run('update note_folders set space_id = 999 where tenant_id = 1 and id = 8');
  expect((await homeNotes(db)).latest[0].folderName).toBeNull();
});

it('hides what the reader snoozed or parked from the shift backlog and the blocked card, back on its day; finished work still counts', async () => {
  await mine(1, 70, 'Snoozed', { due: '2026-09-18' });
  await mine(1, 71, 'Parked', { due: '2026-09-18' });
  await mine(1, 72, 'Back today', { due: '2026-09-18' });
  await mine(1, 73, 'Blocked and parked', { due: '2026-09-18' }); await blocks(1, 73, 1, true);
  await db.run("insert into mine_flags (tenant_id, task_id, snoozed_until, parked) values (1, 70, '2026-09-22', 0), (1, 71, null, 1), (1, 72, ?, 0), (1, 73, null, 1)", [TODAY]);
  expect((await homeOverdueDates(db, TODAY)).map((row) => row.id)).toEqual([72]);
  expect(await homeBlocked(db, TODAY)).toEqual([]);
  await mine(1, 74, 'Done and parked', { done: '2026-09-21T08:00:00Z' });
  await db.run('insert into mine_flags (tenant_id, task_id, parked) values (1, 74, 1)');
  expect(await homeDoneThisWeek(db, TODAY)).toBeGreaterThanOrEqual(1);
});

// ── New for you: assigned and mentions, one feed ─────────────────────────

const forYouCard = (id: number, tenantId = 1) => ({ tenantId, id, title: `Task ${tenantId}/${id}` }) as unknown as Card;
const handed = (id: number, at: string | null, tenantId = 1): HomeLatestRow => ({ card: forYouCard(id, tenantId), spaceName: 'Gala board', at });
const named = (id: number, commentedAt: string | null, tenantId = 1): HomeMention => ({ card: forYouCard(id, tenantId), snippet: `about ${id}`, commentedAt });
const ids = (rows: ReturnType<typeof newForYou>) => rows.map((row) => `${row.kind}:${row.kind === 'assigned' ? row.row.card.id : row.mention.card.id}`);

it('newForYou: merges both feeds newest first, a mention keeping its words', () => {
  const rows = newForYou(
    [handed(1, '2026-09-20T09:00:00Z'), handed(2, '2026-09-18T09:00:00Z')],
    [named(3, '2026-09-19T09:00:00Z'), named(4, '2026-09-21T09:00:00Z')]
  );

  expect(ids(rows)).toEqual(['mention:4', 'assigned:1', 'mention:3', 'assigned:2']);
  expect(rows[0]).toMatchObject({ kind: 'mention', mention: { snippet: 'about 4' } });
});

it('newForYou: an undated row goes last, and at one instant the hand-over leads', () => {
  const rows = newForYou([handed(1, null), handed(2, '2026-09-20T09:00:00Z')], [named(3, '2026-09-20T09:00:00Z'), named(4, null)]);

  expect(ids(rows)).toEqual(['assigned:2', 'mention:3', 'assigned:1', 'mention:4']);
});

it('newForYou: a task both handed over and mentioned is one row, on its newest event; another workspace\'s same id is another task', () => {
  const rows = newForYou(
    [handed(1, '2026-09-20T09:00:00Z'), handed(1, '2026-09-10T09:00:00Z', 2)],
    [named(1, '2026-09-21T09:00:00Z')]
  );

  expect(ids(rows)).toEqual(['mention:1', 'assigned:1']);
  expect(rows[1]).toMatchObject({ row: { card: { tenantId: 2 } } });
});

it('newForYou: capped like either list', () => {
  const many = Array.from({ length: 8 }, (_, at) => handed(at + 1, `2026-09-1${at}T09:00:00Z`));

  expect(newForYou(many, [])).toHaveLength(HOME_CARD_LIMIT);
  expect(newForYou(many, [], 2)).toHaveLength(2);
  expect(newForYou([], [])).toEqual([]);
});
