import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { applyPull, forgetWorkspace, rememberWorkspaces, type Applicable } from '../../store/store';
import { completeTask } from '../../actions/write';
import { searchNotes, searchFiles } from '../searchContent';
import { MAX_RESULTS, search, UNASSIGNED, type Filters } from '../search';

const TODAY = '2026-09-20';
let db: Db;
const dirs: string[] = [];
const note = (tenant: number, id: number, title: string, body: string | null = null, space = 10) =>
  db.run('insert into notes (tenant_id, id, space_id, title, body) values (?, ?, ?, ?, ?)', [tenant, id, space, title, body]);
const file = (tenant: number, id: number, parent: number, name: string, stored = 'opaque.bin') =>
  db.run('insert into attachments (tenant_id, id, task_id, filename, original_name, size_bytes) values (?, ?, ?, ?, ?, ?)', [tenant, id, parent, stored, name, 1500]);
const task = (tenant: number, id: number, space = 10) =>
  db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, ?, ?, ?, 'task', 'medium')", [tenant, id, space, `Parent ${tenant}/${id}`]);
const page = (over: Partial<Applicable> = {}): Applicable => ({
  cursor: 'next', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], task: [], section: [] }, ...over,
});
async function seed() {
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Gala board', 'team'), (2, 10, 'Studio board', 'team'), (1, 11, 'Linked board', 'team'), (1, 12, 'Archive', 'team')");
  await db.run("update spaces set archived_at = '2026-01-01' where id = 12");
  await task(1, 1); await task(1, 2); await task(2, 1);
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home) values (1, 1, 10, 'a', 1), (1, 1, 11, 'b', 0), (1, 2, 10, 'b', 1), (2, 1, 10, 'a', 1)");
  await db.run("insert into note_folders (tenant_id, id, space_id, name) values (1, 8, 10, 'Minutes'), (2, 8, 10, 'Private plans')");
  await note(1, 1, 'Budget report', 'Agreed the launch.\nNext steps here.');
  await note(2, 1, 'Budget report', 'Studio body');
  await note(1, 2, 'Agenda', 'Review the budget.');
  await db.run('update notes set folder_id = 8 where id = 1');
  await file(1, 1, 1, 'Budget report.pdf');
  await file(1, 2, 2, 'Meeting notes.pdf');
  await file(2, 1, 1, 'Budget report.pdf');
}

beforeEach(async () => { db = await freshDb(); await seed(); });
afterEach(async () => { await db.close(); dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })); });

it('matches note title/body, trims the query and projects tenant-specific board/folder names', async () => {
  const found = await searchNotes(db, '  BUDGET ');
  expect(found.query).toBe('BUDGET');
  expect(found.results.map((n) => [n.tenantId, n.id])).toEqual([[1, 2], [1, 1], [2, 1]]);
  expect(found.results[1]).toMatchObject({ folderName: 'Minutes', spaceName: 'Gala board', workspaceName: 'Gala', preview: 'Agreed the launch. Next steps here.', spaceId: 10 });
  expect(found.results[2]).toMatchObject({ folderName: 'Private plans', spaceName: 'Studio board', workspaceName: 'Studio' });
  expect((await searchNotes(db, 'launch')).results.map((n) => n.id)).toEqual([1]);
});

it('carries canEdit off the note\'s own board role — allowed when the tenant has never sent one, refused once it has and says nothing about this board', async () => {
  // Tenant 1 has sent a role, but only for board 11 — board 10's notes get a
  // real refusal. Tenant 2 has sent none at all — "cannot say" reads as allowed.
  await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 11, 'editor')");

  const found = await searchNotes(db, 'BUDGET');

  expect(found.results.find((n) => n.tenantId === 1 && n.spaceId === 10)?.canEdit).toBe(false);
  expect(found.results.find((n) => n.tenantId === 2)?.canEdit).toBe(true);
});

it('matches only the displayed file name and hydrates the correct tenant parent', async () => {
  const found = await searchFiles(db, 'budget', TODAY);
  expect(found.results.map((f) => [f.id, f.card.tenantId, f.card.title])).toEqual([[1, 1, 'Parent 1/1'], [1, 2, 'Parent 2/1']]);
  expect(found.results[0]).toMatchObject({ size: '1.5 kB', sizeBytes: 1500, name: 'Budget report.pdf', card: { spaceName: 'Gala board', workspaceName: 'Gala' } });
  expect((await searchFiles(db, 'opaque', TODAY)).results).toEqual([]);
  await file(1, 3, 1, '', 'fallback.txt');
  expect((await searchFiles(db, 'fallback', TODAY)).results[0].name).toBe('fallback.txt');
  expect((await searchFiles(db, 'Parent', TODAY)).results).toEqual([]);
});

it.each(['100%', 'a_b', 'a\\b', "x' OR 1=1 --"] )('treats %s as a bound literal substring', async (literal) => {
  await note(1, 9, `Literal ${literal}`);
  await file(1, 9, 1, `${literal}.txt`);
  expect((await searchNotes(db, literal)).results.map((n) => n.id)).toEqual([9]);
  expect((await searchFiles(db, literal, TODAY)).results.map((f) => f.id)).toEqual([9]);
  expect((await searchNotes(db, '%%')).results).toEqual([]);
  expect((await searchFiles(db, '__', TODAY)).results).toEqual([]);
});

it('waits for two characters unless a supported filter is set', async () => {
  for (const query of ['', ' a ']) {
    expect(await searchNotes(db, query)).toEqual({ query: query.trim(), waiting: true, results: [], capped: false });
    expect((await searchFiles(db, query, TODAY)).waiting).toBe(true);
  }
  expect((await searchNotes(db, 'x', 10)).results).toHaveLength(3);
  expect((await searchNotes(db, '', 11)).results).toEqual([]);
  expect((await searchFiles(db, 'x', TODAY, { done: false })).results).toHaveLength(3);
});

it('filters notes by their own board and files by linked-board membership', async () => {
  await note(1, 3, 'Linked note', null, 11);
  expect((await searchNotes(db, '', 11)).results.map((n) => n.id)).toEqual([3]);
  expect((await searchFiles(db, '', TODAY, { spaceId: 11 })).results.map((f) => [f.card.tenantId, f.card.id])).toEqual([[1, 1]]);
});

it('spaceTenantId keeps a same-id board in another workspace out of tasks, files and notes', async () => {
  const ids = (r: { results: { tenantId?: number; card?: { tenantId: number } }[] }) => r.results.map((x) => x.tenantId ?? x.card!.tenantId);
  expect(ids(await search(db, '', TODAY, { spaceId: 10 }))).toEqual(expect.arrayContaining([1, 2]));
  expect(ids(await search(db, '', TODAY, { spaceId: 10, spaceTenantId: 1 }))).toEqual([1, 1]);
  expect(ids(await searchFiles(db, '', TODAY, { spaceId: 10, spaceTenantId: 2 }))).toEqual([2]);
  expect(ids(await searchNotes(db, '', 10, 2))).toEqual([2]);
});

it('shares all task-filter semantics, including labels, status, kind and unassigned', async () => {
  await db.run("update tasks set type = 'milestone', assigned_to = 50, completed_at = '2026-09-20' where tenant_id = 1 and id = 1");
  await db.run("insert into labels (tenant_id, id, name) values (1, 9, 'Urgent')");
  await db.run('insert into label_links (tenant_id, task_id, label_id) values (1, 1, 9)');
  const filters: Filters[] = [{ kind: 'milestone' }, { done: true }, { done: false }, { assigneeId: 50 }, { assigneeId: UNASSIGNED }, { labelId: 9 }, { spaceId: 11 }, { spaceId: 10, kind: 'milestone', done: true, assigneeId: 50, labelId: 9 }];
  for (const filter of filters) {
    const expected = (await search(db, '', TODAY, filter)).results.map((c) => `${c.tenantId}:${c.id}`).sort();
    const found = (await searchFiles(db, '', TODAY, filter)).results.map((f) => `${f.card.tenantId}:${f.card.id}`).sort();
    expect(found).toEqual(expected);
  }
  expect((await searchFiles(db, '', TODAY, { labelId: 9 })).results[0].card.labels[0].name).toBe('Urgent');
});

/**
 * Adversarial review finding 1: `search()`'s own trailing `clock` option,
 * threaded through `cardsWhere` and on into `toCard` — Search's rows must
 * not be stuck at 24h.
 */
it('draws a card’s own `when` at 12h when the reader’s clock option says so', async () => {
  await db.run('update tasks set due_date = ?, due_time = ? where tenant_id = 1 and id = 1', [TODAY, '14:00']);

  const at24h = (await search(db, 'Parent 1/1', TODAY)).results[0];
  const at12h = (await search(db, 'Parent 1/1', TODAY, {}, '12h')).results[0];

  expect(at24h?.when).toContain('14:00');
  expect(at12h?.when).toContain('2:00 PM');
});

it('keeps archived boards searchable just like task search', async () => {
  await task(1, 9, 12); await note(1, 9, 'Archived content', null, 12); await file(1, 9, 9, 'Archived content.txt');
  expect((await searchNotes(db, 'Archived')).results).toHaveLength(1);
  expect((await searchFiles(db, 'Archived', TODAY)).results).toHaveLength(1);
  expect((await search(db, 'Parent 1/9', TODAY)).results).toHaveLength(1);
});

it('omits orphaned parents and cannot borrow another workspace’s matching board/task ID', async () => {
  await note(3, 1, 'Orphan note');
  await note(1, 9, 'Orphan board', null, 999);
  await file(3, 1, 1, 'Orphan parent.txt');
  await file(1, 9, 999, 'Orphan parent.txt');
  await task(3, 1); await file(3, 2, 1, 'Orphan board.txt');
  expect((await searchNotes(db, 'Orphan')).results).toEqual([]);
  expect((await searchFiles(db, 'Orphan', TODAY)).results).toEqual([]);
  await db.run('update notes set folder_id = 8, space_id = 11 where tenant_id = 1 and id = 1');
  expect((await searchNotes(db, 'launch')).results[0].folderName).toBeNull();
});

it('caps notes at forty with an honest exact/over boundary and stable tie order', async () => {
  for (let i = 1; i <= MAX_RESULTS; i++) await note(1, 100 + i, 'Matching note');
  const exact = await searchNotes(db, 'Matching');
  expect(exact.results).toHaveLength(MAX_RESULTS); expect(exact.capped).toBe(false);
  await note(1, 999, 'Matching note');
  const over = await searchNotes(db, 'Matching');
  expect(over.capped).toBe(true); expect(over.results).toEqual(exact.results);
});

it('caps matching files across more than forty parents, not the first forty parent tasks', async () => {
  for (let i = 1; i <= 85; i++) {
    await task(1, 100 + i);
    await file(1, 100 + i, 100 + i, i <= 45 ? 'Not relevant.txt' : 'Matching file.txt');
  }
  const exact = await searchFiles(db, 'Matching', TODAY);
  expect(exact.results).toHaveLength(MAX_RESULTS); expect(exact.capped).toBe(false);
  expect(exact.results[0].card.id).toBe(146);
  await file(1, 999, 185, 'Matching file.txt');
  const over = await searchFiles(db, 'Matching', TODAY);
  expect(over.capped).toBe(true); expect(over.results).toEqual(exact.results);
});

it('caps files rather than deduplicating files sharing one parent', async () => {
  for (let i = 1; i <= 41; i++) await file(1, 100 + i, 1, 'Shared parent.txt');
  const found = await searchFiles(db, 'Shared', TODAY);
  expect(found.results).toHaveLength(40); expect(found.capped).toBe(true);
  expect(new Set(found.results.map((f) => f.card.id))).toEqual(new Set([1]));
});

it('reflects local completion overlays in file parent cards', async () => {
  await completeTask(db, 1, 1);
  expect((await searchFiles(db, 'Budget', TODAY, { done: true })).results[0].card).toMatchObject({ pending: true, done: true, tenantId: 1 });
  expect((await searchFiles(db, 'Budget', TODAY, { done: false })).results[0].card.tenantId).toBe(2);
});

it('removes sync tombstones, replaced attachment sets and lost workspace content', async () => {
  await applyPull(db, 1, page({ tombstones: { space: [], section: [], task: [], note: [1] }, attachments: [] }));
  expect((await searchNotes(db, 'Budget')).results.map((n) => [n.tenantId, n.id])).toEqual([[1, 2], [2, 1]]);
  expect((await searchFiles(db, 'Budget', TODAY)).results.map((f) => f.card.tenantId)).toEqual([2]);
  await forgetWorkspace(db, 2);
  expect((await searchFiles(db, 'Budget', TODAY)).results).toEqual([]);
  expect((await searchNotes(db, 'Budget')).results.map((n) => n.tenantId)).toEqual([1]);
});

it('removes files when their task or board is tombstoned', async () => {
  await applyPull(db, 1, page({ tombstones: { space: [], section: [], task: [1] } }));
  expect((await searchFiles(db, 'Budget', TODAY)).results.map((f) => f.card.tenantId)).toEqual([2]);
  await applyPull(db, 2, page({ tombstones: { space: [10], section: [], task: [] } }));
  expect((await searchFiles(db, 'Budget', TODAY)).results).toEqual([]);
  expect((await searchNotes(db, 'Budget')).results.every((n) => n.tenantId === 1)).toBe(true);
});

it('returns the same note/file projections after the real database file is reopened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'piju-search-content-')); dirs.push(dir);
  const path = join(dir, 'content.sqlite');
  await db.close(); db = await freshDb(path); await seed();
  const notes = await searchNotes(db, 'budget'); const files = await searchFiles(db, 'budget', TODAY);
  await db.close(); db = await freshDb(path);
  expect(await searchNotes(db, 'budget')).toEqual(notes);
  expect(await searchFiles(db, 'budget', TODAY)).toEqual(files);
});


it('finds files through a visible linked board when the private home board is unavailable', async () => {
  await task(1, 50, 999);
  await file(1, 50, 50, 'Linked visibility.txt');
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home) values (1, 50, 11, 'a', 0), (1, 50, 10, 'a', 0)");
  const unfiltered = await searchFiles(db, 'Linked visibility', TODAY);
  expect(unfiltered.results).toHaveLength(1);
  expect(unfiltered.results[0]).toMatchObject({ id: 50, card: { tenantId: 1, id: 50, spaceId: 999, spaceName: null } });
  expect((await searchFiles(db, 'Linked visibility', TODAY, { spaceId: 11 })).results).toEqual(unfiltered.results);
  expect((await searchFiles(db, '', TODAY, { spaceId: 11 })).results.some((hit) => hit.id === 50)).toBe(true);

  // A link cannot borrow a same-numbered board from another workspace.
  await task(3, 50, 999);
  await file(3, 50, 50, 'Linked visibility.txt');
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home) values (3, 50, 11, 'a', 0)");
  expect((await searchFiles(db, 'Linked visibility', TODAY)).results).toEqual(unfiltered.results);
  expect((await searchFiles(db, 'Linked visibility', TODAY, { spaceId: 11 })).results).toEqual(unfiltered.results);
});
