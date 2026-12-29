/**
 * F of dev-docs/2026-10-02-notes-bigger-items.md on the device: V45 adds
 * `note_folders.parent_id`, the store writes it, and both folder reads come
 * back depth-first with a depth.
 */

import { describe, expect, it } from 'vitest';

import { openDb } from '../db';
import { freshDb, nodeDriver } from '../node';
import { SCHEMA_VERSION, migrate } from '../schema';
import { applyPull } from '../store';
import { boardNotes, depthFirst } from '../../view/notes';
import { noteFoldersFor } from '../../view/allNotes';
import { pull } from '../../wire/pull';
import { recorded } from '../../wire/__tests__/fixtures';
import type { NoteFolderRow, SyncPage } from '../../wire/types';

const first = recorded.syncFirst.body as SyncPage;
const spaceId = first.spaces[0].id;

// Ranks put the child BEFORE its parent's sibling and the grandchild first of all,
// so only a depth-first walk reads A, A1, A1a, B.
const folders: NoteFolderRow[] = [
  { id: 4, space_id: spaceId, parent_id: 2, name: 'A1a', rank: '0', published: false },
  { id: 2, space_id: spaceId, parent_id: 1, name: 'A1', rank: '1', published: false },
  { id: 1, space_id: spaceId, parent_id: null, name: 'A', rank: '2', published: false },
  { id: 3, space_id: spaceId, parent_id: null, name: 'B', rank: '3', published: false },
];

describe('nested folders on the device', () => {
  it('brings a 44 forward with parent_id (V48 drops the cursors)', async () => {
    const db = openDb(nodeDriver());
    await migrate(db);
    await db.run('alter table note_folders drop column parent_id');
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");
    await db.exec('pragma user_version = 44');

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect((await db.all<{ name: string }>('pragma table_info(note_folders)')).map((one) => one.name)).toContain('parent_id');
    expect(await db.all('select cursor from cursors')).toEqual([]);
  });

  it('writes parent_id from the pull, and an older server (no key) reads as top level', async () => {
    const db = await freshDb();
    const legacy = { id: 9, space_id: spaceId, name: 'Old', rank: '9', published: false } as NoteFolderRow;
    const transport = async () => ({ status: 200, headers: {}, body: { ...first, note_folders: [...folders, legacy] } });

    await applyPull(db, 1, await pull(transport, { tenantId: 1 }));

    const stored = await db.all<{ id: number; parent_id: number | null }>('select id, parent_id from note_folders order by id');
    expect(stored).toEqual([
      { id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: null }, { id: 4, parent_id: 2 }, { id: 9, parent_id: null },
    ]);

    const board = await boardNotes(db, 1, spaceId);
    expect(board.groups.filter((one) => one.folderId !== null).map((one) => [one.name, one.depth, one.parentId])).toEqual([
      ['A', 0, null], ['A1', 1, 1], ['A1a', 2, 2], ['B', 0, null], ['Old', 0, null],
    ]);
    expect(board.folders?.map((one) => one.depth)).toEqual([0, 1, 2, 0, 0]);

    const spanning = await noteFoldersFor(db, { tenantId: 1 });
    expect(spanning.map((one) => [one.name, one.depth, one.parentId])).toEqual([
      ['A', 0, null], ['A1', 1, 1], ['A1a', 2, 2], ['B', 0, null], ['Old', 0, null],
    ]);
  });

  it('depthFirst treats an unknown or self parent as top level and survives a cycle', () => {
    expect(depthFirst([
      { id: 1, parentId: 99 },
      { id: 2, parentId: 2 },
      { id: 3, parentId: 4 },
      { id: 4, parentId: 3 },
    ]).map((one) => [one.id, one.depth])).toEqual([[1, 0], [2, 0], [3, 0], [4, 1]]);
  });
});
