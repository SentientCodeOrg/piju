import { afterEach, beforeEach, expect, it } from 'vitest';

import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { rememberWorkspaces } from '../../store/store';
import { allNotes, canEditBoard, noteFacts, noteFoldersFor } from '../allNotes';

const GALA = 1;
const OTHER_TENANT = 2;

let db: Db;

const space = (
  id: number,
  name: string,
  over: { tenant?: number; archivedAt?: string | null; personalMine?: number | null } = {}
) =>
  db.run(
    `insert into spaces (tenant_id, id, name, visibility, archived_at, is_personal_mine)
     values (?, ?, ?, 'private', ?, ?)`,
    [over.tenant ?? GALA, id, name, over.archivedAt ?? null, over.personalMine ?? null]
  );

const role = (spaceId: number, roleName: string, over: { tenant?: number } = {}) =>
  db.run('insert into space_roles (tenant_id, space_id, role) values (?, ?, ?)', [over.tenant ?? GALA, spaceId, roleName]);

const note = (
  id: number,
  spaceId: number,
  title: string,
  over: { tenant?: number; pinnedAt?: string | null; rank?: string; folderId?: number | null } = {}
) =>
  db.run(
    'insert into notes (tenant_id, id, space_id, title, rank, pinned_at, folder_id) values (?, ?, ?, ?, ?, ?, ?)',
    [over.tenant ?? GALA, id, spaceId, title, over.rank ?? 'a0', over.pinnedAt ?? null, over.folderId ?? null]
  );

beforeEach(async () => {
  db = await freshDb();
});

afterEach(async () => {
  await db.close();
});

it('answers nothing for a reader with no visible board', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);

  expect(await allNotes(db, { tenantId: null })).toEqual({ rows: [], count: 0, editableBoards: [], anchor: null });
});

it('carries the bare board name when the reader is in one workspace only', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await note(1, 10, 'Launch plan');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.map((r) => r.boardLabel)).toEqual(['Marketing']);
});

it('carries "Workspace · Space" once the reader is in more than one workspace', async () => {
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: OTHER_TENANT, name: 'North', is_default: false },
  ]);
  await space(10, 'Marketing');
  await space(20, 'Roadmap', { tenant: OTHER_TENANT });
  await note(1, 10, 'Launch plan');
  await note(2, 20, 'Q4 bets', { tenant: OTHER_TENANT });

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.map((r) => r.boardLabel)).toEqual(['Gala · Marketing', 'North · Roadmap']);
});

it('narrows to one workspace when a tenant lens is given', async () => {
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: OTHER_TENANT, name: 'North', is_default: false },
  ]);
  await space(10, 'Marketing');
  await space(20, 'Roadmap', { tenant: OTHER_TENANT });
  await note(1, 10, 'Launch plan');
  await note(2, 20, 'Q4 bets', { tenant: OTHER_TENANT });

  const result = await allNotes(db, { tenantId: GALA });

  expect(result.rows.map((r) => r.title)).toEqual(['Launch plan']);
});

it('excludes an archived board entirely', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(11, 'Retired', { archivedAt: '2026-01-01T00:00:00+00:00' });
  await note(1, 10, 'Kept');
  await note(2, 11, 'Gone');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.map((r) => r.title)).toEqual(['Kept']);
});

it('sets canEdit per row from the row\'s own board role, never a different board\'s', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(11, 'Design');
  await role(10, 'editor');
  await role(11, 'viewer');
  await note(1, 10, 'Editable note');
  await note(2, 11, 'Read-only note');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.find((r) => r.title === 'Editable note')?.canEdit).toBe(true);
  expect(result.rows.find((r) => r.title === 'Read-only note')?.canEdit).toBe(false);
});

it('lists only the editable boards for the compose picker', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(11, 'Design');
  await role(10, 'editor');
  await role(11, 'viewer');

  const result = await allNotes(db, { tenantId: null });

  expect(result.editableBoards).toEqual([
    { tenantId: GALA, spaceId: 10, boardLabel: 'Marketing', name: 'Marketing', workspace: null, personal: false },
  ]);
});

it('anchors on the personal board first, even when it is not editable-first alphabetically', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Alpha board');
  await space(11, 'Mine', { personalMine: 1 });
  await role(10, 'editor');
  await role(11, 'editor');

  const result = await allNotes(db, { tenantId: null });

  expect(result.anchor).toEqual({ tenantId: GALA, spaceId: 11 });
});

it('anchors on the first editable board when there is no personal one', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Alpha board');
  await space(11, 'Beta board');
  await role(11, 'editor');

  const result = await allNotes(db, { tenantId: null });

  expect(result.anchor).toEqual({ tenantId: GALA, spaceId: 11 });
});

it('anchors on the first visible board when nothing is editable either', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Alpha board');
  await space(11, 'Beta board');
  // A real "no role" answer for both — never the "cannot say" silence
  // {@see canEditBoard}'s own test covers below — or this reader would read
  // as allowed everywhere and the fallback this test means to exercise
  // would never run.
  await role(10, 'viewer');
  await role(11, 'viewer');

  const result = await allNotes(db, { tenantId: null });

  expect(result.anchor).toEqual({ tenantId: GALA, spaceId: 10 });
});

it('a tenant that has never sent ANY role is "cannot say" — every one of its boards reads as editable', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(11, 'Design');
  await note(1, 10, 'Note on Marketing');
  await note(2, 11, 'Note on Design');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.every((r) => r.canEdit)).toBe(true);
  expect(result.editableBoards.map((b) => b.spaceId).sort()).toEqual([10, 11]);
});

it('once a tenant has sent ANY role, a board missing from it is a real refusal, not "unknown"', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(11, 'Design');
  await role(10, 'editor');
  // 11 gets no role row at all, unlike the "nothing sent" case above.
  await note(1, 11, 'Note on Design');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.find((r) => r.title === 'Note on Design')?.canEdit).toBe(false);
});

it('the personal-board anchor prefers the lens tenant over a lower tenant id', async () => {
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: OTHER_TENANT, name: 'North', is_default: false },
  ]);
  await space(10, 'My Gala notes', { personalMine: 1 });
  await space(20, 'My North notes', { tenant: OTHER_TENANT, personalMine: 1 });

  const result = await allNotes(db, { tenantId: OTHER_TENANT });

  expect(result.anchor).toEqual({ tenantId: OTHER_TENANT, spaceId: 20 });
});

it('the personal-board anchor prefers the default workspace when there is no lens', async () => {
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: false },
    { id: OTHER_TENANT, name: 'North', is_default: true },
  ]);
  await space(10, 'My Gala notes', { personalMine: 1 });
  await space(20, 'My North notes', { tenant: OTHER_TENANT, personalMine: 1 });

  const result = await allNotes(db, { tenantId: null });

  expect(result.anchor).toEqual({ tenantId: OTHER_TENANT, spaceId: 20 });
});

it('editableBoards puts the anchor board first, then the rest by label, case-insensitively', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'zebra board');
  await space(11, 'Mine', { personalMine: 1 });
  await space(12, 'Alpha board');
  await role(10, 'editor');
  await role(11, 'editor');
  await role(12, 'editor');

  const result = await allNotes(db, { tenantId: null });

  expect(result.anchor).toEqual({ tenantId: GALA, spaceId: 11 });
  expect(result.editableBoards.map((b) => b.boardLabel)).toEqual(['Mine', 'Alpha board', 'zebra board']);
});

it('reads more than one workspace off the visible boards themselves, not only the reconciled workspace directory', async () => {
  // Only GALA is in `workspaces` — OTHER_TENANT has a board here (as it
  // would in the window between a restore and the first sync) but has not
  // been reconciled into the directory yet.
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await space(20, 'Roadmap', { tenant: OTHER_TENANT });
  await note(1, 10, 'Launch plan');

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.map((r) => r.boardLabel)).toEqual(['Gala · Marketing']);
});

/**
 * ⚠️ `TaskNoteService::pinnedFor()`'s OWN CEILING — `limit(20 * count($space))`
 * over ONE POOL of pins across every board, ordered by `pinned_at desc, id
 * desc`, never 20 per board individually. A busy board pinning more than its
 * even share still shows every one of them here, because the quiet board's
 * OWN pins are the ones sorted below the cut.
 */
it('caps pinned notes at 20 × the span\'s own board count, over one pool ordered by pinned_at desc — never 20 per board', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Busy board');
  await space(11, 'Quiet board');

  // Busy: 25 pins, every one more recent than Quiet's — a board pinning more
  // than its even share (20 * 2 boards = 40, split evenly would be 20 each).
  for (let i = 1; i <= 25; i += 1) {
    await note(i, 10, `Busy pin ${i}`, { pinnedAt: `2026-09-${String(i).padStart(2, '0')}T00:00:00+00:00` });
  }
  // Quiet: 20 pins, all older — only the newest 15 fit under the pool's cut
  // (40 total - Busy's 25 = 15), dropping the 5 oldest.
  for (let i = 1; i <= 20; i += 1) {
    await note(100 + i, 11, `Quiet pin ${i}`, { pinnedAt: `2026-08-${String(i).padStart(2, '0')}T00:00:00+00:00` });
  }

  const result = await allNotes(db, { tenantId: null });

  const busyPins = result.rows.filter((r) => r.spaceId === 10 && r.pinned);
  const quietPins = result.rows.filter((r) => r.spaceId === 11 && r.pinned);

  // ⚠️ ALL 25 OF BUSY'S, not capped at 20 — proves the ceiling is NOT per board.
  expect(busyPins).toHaveLength(25);
  // Only the 15 most recently pinned of Quiet's 20 survive the shared pool.
  expect(quietPins).toHaveLength(15);
  expect(quietPins.map((r) => r.title)).not.toContain('Quiet pin 1');
  expect(quietPins.map((r) => r.title)).toContain('Quiet pin 20');
});

it('orders pinned notes most-recently-pinned first, then the rest by rank', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Board');
  await note(1, 10, 'Older pin', { pinnedAt: '2026-09-01T00:00:00+00:00', rank: 'a0' });
  await note(2, 10, 'Newer pin', { pinnedAt: '2026-09-05T00:00:00+00:00', rank: 'a1' });
  await note(3, 10, 'Second unpinned', { rank: 'b0' });
  await note(4, 10, 'First unpinned', { rank: 'a5' });

  const result = await allNotes(db, { tenantId: null });

  expect(result.rows.map((r) => r.title)).toEqual(['Newer pin', 'Older pin', 'First unpinned', 'Second unpinned']);
});

// ⚠️ `canEditBoard` — the same `editableFromRole` rule, read for one board at
// a time (the per-board Notes screen, a search hit) rather than a span.

it('canEditBoard: true for owner/editor, false for a real role that is not one of those', async () => {
  await space(10, 'Marketing');
  await space(11, 'Design');
  await space(12, 'Support');
  await role(10, 'owner');
  await role(11, 'editor');
  await role(12, 'viewer');

  expect(await canEditBoard(db, GALA, 10)).toBe(true);
  expect(await canEditBoard(db, GALA, 11)).toBe(true);
  expect(await canEditBoard(db, GALA, 12)).toBe(false);
});

it('canEditBoard: "cannot say" (no role sent for this tenant at all) reads as allowed', async () => {
  await space(10, 'Marketing');

  expect(await canEditBoard(db, GALA, 10)).toBe(true);
});

it('canEditBoard: a tenant with SOME roles but none for this board is a real refusal', async () => {
  await space(10, 'Marketing');
  await space(11, 'Design');
  await role(10, 'editor');

  expect(await canEditBoard(db, GALA, 11)).toBe(false);
});

// ── noteFoldersFor ──────────────────────────────────────────────────────

const folder = (id: number, spaceId: number, name: string, over: { tenant?: number; rank?: string } = {}) =>
  db.run('insert into note_folders (tenant_id, id, space_id, name, rank) values (?, ?, ?, ?, ?)', [
    over.tenant ?? GALA, id, spaceId, name, over.rank ?? 'a0',
  ]);

it('noteFoldersFor: a board with no notes still lists its shelves, by rank', async () => {
  await space(10, 'Board');
  await folder(800, 10, 'Minutes', { rank: 'b' });
  await folder(801, 10, 'Ideas', { rank: 'a' });

  const found = await noteFoldersFor(db, { tenantId: null });

  expect(found.map((f) => f.name)).toEqual(['Ideas', 'Minutes']);
  expect(found.every((f) => f.spaceId === 10)).toBe(true);
});

it('noteFoldersFor: carries the published flag, false when unset', async () => {
  await space(10, 'Board');
  await folder(800, 10, 'Minutes', { rank: 'a' });
  await folder(801, 10, 'Public', { rank: 'b' });
  await db.run('update note_folders set published = 1 where id = 801');

  expect((await noteFoldersFor(db, { tenantId: null })).map((f) => f.published)).toEqual([false, true]);
});

it('noteFoldersFor: a span keeps each board\'s shelves together, board first (by name) then rank', async () => {
  await space(10, 'Marketing');
  await space(11, 'Design');
  await folder(800, 11, 'Design shelf');
  await folder(801, 10, 'Marketing second', { rank: 'b' });
  await folder(802, 10, 'Marketing first', { rank: 'a' });

  const found = await noteFoldersFor(db, { tenantId: null });

  // ⚠️ "Design" BEFORE "Marketing" — the same `order by tenant_id, name, id`
  // {@link allNotes}'s own board query uses, not insertion order.
  expect(found.map((f) => f.name)).toEqual(['Design shelf', 'Marketing first', 'Marketing second']);
});

it('noteFoldersFor: the board label, shared with allNotes\' own — "Workspace · Board" once more than one workspace owns a shelf', async () => {
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: OTHER_TENANT, name: 'Studio', is_default: false },
  ]);
  await space(10, 'Board');
  await space(20, 'Other board', { tenant: OTHER_TENANT });
  await folder(800, 10, 'Minutes');
  await folder(900, 20, 'Call sheets', { tenant: OTHER_TENANT });

  const found = await noteFoldersFor(db, { tenantId: null });

  expect(found.map((f) => f.boardLabel)).toEqual(['Gala · Board', 'Studio · Other board']);
});

it('noteFoldersFor: an archived board\'s shelves do not appear', async () => {
  await space(10, 'Live');
  await space(11, 'Gone', { archivedAt: '2026-08-01T00:00:00+00:00' });
  await folder(800, 10, 'Kept');
  await folder(801, 11, 'Dropped');

  expect((await noteFoldersFor(db, { tenantId: null })).map((f) => f.name)).toEqual(['Kept']);
});

it('noteFoldersFor: a workspace lens narrows to its own boards\' shelves', async () => {
  await space(10, 'Marketing');
  await space(20, 'Other board', { tenant: OTHER_TENANT });
  await folder(800, 10, 'Kept');
  await folder(900, 20, 'Excluded', { tenant: OTHER_TENANT });

  expect((await noteFoldersFor(db, { tenantId: GALA })).map((f) => f.name)).toEqual(['Kept']);
});

it('names the last editor and draws the labels, by name, with a bad colour dropped', async () => {
  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await space(10, 'Marketing');
  await note(1, 10, 'Launch plan');
  await note(2, 10, 'Bare');
  await db.run('update notes set updated_by = 7 where id = 1');
  await db.run("insert into people (tenant_id, id, name) values (?, 7, 'Nika Anglani')", [OTHER_TENANT]);
  await db.run("insert into labels (tenant_id, id, space_id, name, color) values (?, 3, 10, 'Urgent', '#ff0000'), (?, 4, null, 'Admin', 'red')", [GALA, GALA]);
  await db.run('insert into note_labels (tenant_id, note_id, label_id) values (?, 1, 3), (?, 1, 4)', [GALA, GALA]);

  const rows = (await allNotes(db, { tenantId: null })).rows;
  const expected = {
    editorName: 'Nika Anglani',
    labels: [{ id: 4, name: 'Admin', color: null }, { id: 3, name: 'Urgent', color: '#ff0000' }],
  };

  expect(rows.map((r) => [r.id, r.editorName, r.labels])).toEqual([[1, expected.editorName, expected.labels], [2, null, []]]);
  expect(await noteFacts(db, GALA, 1)).toEqual(expected);
  expect(await noteFacts(db, GALA, 2)).toEqual({ editorName: null, labels: [] });
});
