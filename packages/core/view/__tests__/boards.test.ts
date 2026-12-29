/**
 * `shapeBoards` — the shaping half of `boards()`, split out so it can be
 * tested with plain arrays and reused by a client with no local database of
 * its own. See `boards.ts`'s own docblock and `shape.test.ts`'s, which states
 * the same discipline for `home.ts`/`mine.ts`/`search.ts`: no database
 * anywhere near this file, and the fixtures are hand-built rather than routed
 * through the store.
 */

import { describe, expect, it } from 'vitest';

import { canEditBoard, canManageBoard, shapeBoards, spaceMarks, type BoardsRows } from '../boards';
import { freshDb } from '../../store/node';
import type { StoredWorkspace } from '../../store/store';
import type { SpaceRow } from '../../wire/types';

function workspace(over: Partial<StoredWorkspace> = {}): StoredWorkspace {
  return {
    tenantId: 1,
    name: 'Studio',
    isDefault: false,
    ...over,
  };
}

function space(over: Partial<SpaceRow & { tenant_id: number }> = {}): SpaceRow & { tenant_id: number } {
  return {
    id: 1,
    tenant_id: 1,
    name: 'Marketing',
    color: null,
    icon: null,
    icon_emoji: null,
    icon_url: null,
    visibility: 'private',
    archived_at: null,
    updated_at: null,
    ...over,
  };
}

function rows(over: Partial<BoardsRows> = {}): BoardsRows {
  return {
    workspaces: [workspace()],
    spaces: [],
    openCounts: [],
    pins: [],
    ...over,
  };
}

describe('shapeBoards', () => {
  it('groups boards under the workspace that owns them, and orders "name" A to Z with a numeric tie-break', () => {
    const list = shapeBoards(
      rows({
        workspaces: [workspace({ tenantId: 1, name: 'Alpha Org' }), workspace({ tenantId: 2, name: 'Beta Org' })],
        spaces: [
          space({ id: 1, tenant_id: 1, name: 'Zebra' }),
          space({ id: 2, tenant_id: 1, name: 'Alpha' }),
          space({ id: 3, tenant_id: 2, name: 'Beta Board' }),
        ],
      }),
      'name'
    );

    expect(list.workspaces.map((one) => one.name)).toEqual(['Alpha Org', 'Beta Org']);
    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual(['Alpha', 'Zebra']);
    expect(list.workspaces[1].boards.map((one) => one.name)).toEqual(['Beta Board']);
  });

  it('"recent" orders by updated_at, newest first, and falls back to name when it ties or is missing', () => {
    const list = shapeBoards(
      rows({
        spaces: [
          space({ id: 1, name: 'Older', updated_at: '2026-01-01T00:00:00Z' }),
          space({ id: 2, name: 'Newer', updated_at: '2026-06-01T00:00:00Z' }),
          space({ id: 3, name: 'Untouched B', updated_at: null }),
          space({ id: 4, name: 'Untouched A', updated_at: null }),
        ],
      }),
      'recent'
    );

    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual([
      'Newer', 'Older', 'Untouched A', 'Untouched B',
    ]);
  });

  it('"pinned" is a filter as well as an order: only pinned boards, ranked by the base-36 rank\'s own byte order', () => {
    const list = shapeBoards(
      rows({
        spaces: [
          space({ id: 1, name: 'Unpinned' }),
          space({ id: 2, name: 'Second Pin' }),
          space({ id: 3, name: 'First Pin' }),
        ],
        pins: [
          { tenant_id: 1, space_id: 3, rank: 'a0' },
          { tenant_id: 1, space_id: 2, rank: 'b0' },
        ],
      }),
      'pinned'
    );

    const boards = list.workspaces[0].boards;

    expect(boards.map((one) => one.name)).toEqual(['First Pin', 'Second Pin']);
    expect(boards.every((one) => one.pinned)).toBe(true);
    expect(boards.map((one) => one.pinRank)).toEqual(['a0', 'b0']);
  });

  it('an archived board is never drawn, whatever the order', () => {
    const list = shapeBoards(
      rows({
        spaces: [
          space({ id: 1, name: 'Alive' }),
          space({ id: 2, name: 'Archived', archived_at: '2026-01-01T00:00:00Z' }),
        ],
      }),
      'name'
    );

    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual(['Alive']);
  });

  it('archived = true draws only the archived boards', () => {
    const list = shapeBoards(
      rows({
        spaces: [
          space({ id: 1, name: 'Alive' }),
          space({ id: 2, name: 'Archived', archived_at: '2026-01-01T00:00:00Z' }),
        ],
      }),
      'name',
      true
    );

    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual(['Archived']);
  });

  it('a workspace with no boards pulled yet still appears, empty', () => {
    const list = shapeBoards(
      rows({
        workspaces: [workspace({ tenantId: 1, name: 'Empty So Far' })],
        spaces: [],
      }),
      'name'
    );

    expect(list.workspaces).toHaveLength(1);
    expect(list.workspaces[0]).toMatchObject({ tenantId: 1, name: 'Empty So Far', boards: [] });
  });

  it('a board whose workspace has not landed in the directory yet gets a placeholder name, not dropped', () => {
    const list = shapeBoards(
      rows({
        workspaces: [workspace({ tenantId: 1, name: 'Known' })],
        spaces: [space({ id: 9, tenant_id: 7, name: 'Orphan' })],
      }),
      'name'
    );

    const orphan = list.workspaces.find((one) => one.tenantId === 7);

    expect(orphan?.name).toBe('Workspace 7');
    expect(orphan?.boards.map((one) => one.name)).toEqual(['Orphan']);
  });

  it('open is how many of its cards are not done, straight off openCounts, and 0 without a row for it', () => {
    const list = shapeBoards(
      rows({
        spaces: [space({ id: 1, name: 'Busy' }), space({ id: 2, name: 'Quiet' })],
        openCounts: [{ tenant_id: 1, space_id: 1, n: 4 }],
      }),
      'name'
    );

    const boards = list.workspaces[0].boards;

    expect(boards.find((one) => one.name === 'Busy')?.open).toBe(4);
    expect(boards.find((one) => one.name === 'Quiet')?.open).toBe(0);
  });

  it('carries the space face and colour straight off the row', () => {
    const list = shapeBoards(
      rows({ spaces: [space({ id: 1, name: 'Marked', color: '#336699', icon: 'fas fa-rocket', icon_emoji: '🚀', icon_url: '/spaces/1/icon?v=one' })] }),
      'name'
    );

    expect(list.workspaces[0].boards[0]).toMatchObject({ color: '#336699', icon: 'fas fa-rocket', emoji: '🚀', image: '/spaces/1/icon?v=one' });
  });
});

describe('canEditBoard', () => {
  it('is true for an editor or owner of this board only, false for a viewer or a board with no row', async () => {
    const db = await freshDb();

    for (const [space, role] of [[1, 'editor'], [2, 'viewer'], [3, 'owner']] as const) {
      await db.run('insert into space_roles (tenant_id, space_id, role) values (10, ?, ?)', [space, role]);
    }

    expect(await Promise.all([1, 2, 3, 4].map((space) => canEditBoard(db, 10, space)))).toEqual([true, false, true, false]);
    expect(await canEditBoard(db, 11, 1)).toBe(false);
    await db.close();
  });
});

describe('canManageBoard', () => {
  it('is true for an owner of this board only (the web mast\'s Settings gate)', async () => {
    const db = await freshDb();

    for (const [space, role] of [[1, 'editor'], [2, 'viewer'], [3, 'owner']] as const) {
      await db.run('insert into space_roles (tenant_id, space_id, role) values (10, ?, ?)', [space, role]);
    }

    expect(await Promise.all([1, 2, 3, 4].map((space) => canManageBoard(db, 10, space)))).toEqual([false, false, true, false]);
    expect(await canManageBoard(db, 11, 3)).toBe(false);
    await db.close();
  });
});

describe('spaceMarks', () => {
  it('names the board and its pin, and per row the other boards, the 1 of 2 and whether the reader may edit it', async () => {
    const db = await freshDb();

    await db.run("insert into workspaces (tenant_id, name, is_default) values (10, 'Acme', 1)");
    for (const [id, name] of [[13, 'Marketing'], [14, 'Sales']] as const) {
      await db.run("insert into spaces (tenant_id, id, name, visibility) values (10, ?, ?, 'workspace')", [id, name]);
    }
    await db.run('insert into pins (tenant_id, space_id) values (10, 13)');
    for (const [id, home, parent] of [[1, 13, null], [2, 14, null], [3, 13, 1]] as const) {
      await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, parent_task_id, completed_at) values (10, ?, ?, 't', 'task', 'medium', ?, ?)", [id, home, parent, id === 3 ? '2026-09-20 10:00:00' : null]);
      await db.run('insert into links (tenant_id, task_id, space_id, rank, is_home) values (10, ?, 13, ?, ?)', [id, String(id), home === 13 ? 1 : 0]);
    }
    await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home) values (10, 2, 14, 'a', 1)");

    // No role sent yet: every row reads as editable, `cardsWhereEditable`'s rule.
    expect([...(await spaceMarks(db, 10, 13, [1, 2])).editable]).toEqual([1, 2]);

    // A viewer here who edits Sales may still edit the task homed there.
    await db.run("insert into space_roles (tenant_id, space_id, role) values (10, 13, 'viewer'), (10, 14, 'editor')");
    const marks = await spaceMarks(db, 10, 13, [1, 2]);

    expect(marks).toMatchObject({ name: 'Marketing', workspaceName: 'Acme', pinned: true });
    expect([...marks.editable]).toEqual([2]);
    expect(marks.alsoOn.get(2)).toEqual(['Sales']);
    expect(marks.subtasks.get(1)).toEqual({ done: 1, total: 1 });
    await db.close();
  });
});
