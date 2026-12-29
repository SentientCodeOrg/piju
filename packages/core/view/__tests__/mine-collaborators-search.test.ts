/**
 * My tasks' collaborators column and toolbar search on this device —
 * `TaskWireRow::collaboratorIdsFor()` (followers, less the assignee and the
 * reader on `/mine`) and `SpaceFilters`' `?q=` (title or description,
 * `piju_fold`: case and accents folded, wildcards literal).
 */

import { describe, expect, it } from 'vitest';

import { freshDb } from '../../store/node';
import { applyPull, rememberMe, type Applicable } from '../../store/store';
import type { Db } from '../../store/db';
import type { SpaceRow, TaskRow } from '../../wire/types';
import { countNarrowed, myTasks, searchTerm, type MineNarrow } from '../mine';

const TODAY = '2026-09-05';
const HOME = 1;
const ME = 501;
const LUCA = 502;
const MARTA = 503;
const GHOST = 599;
const MINE = 10;
const TEAM = 11;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, title: string, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: spaceId, title, parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null, ...over,
});

async function world(): Promise<Db> {
  const db = await freshDb();
  const tasks = [
    task(1, MINE, 'Pay the Èlite invoice'),
    task(2, MINE, 'Plain', { description: '<p>call about 50%_discount</p>' }),
    task(3, TEAM, 'Team review', { assigned_to: ME }),
    task(4, TEAM, 'Team handover', { assigned_to: ME }),
    task(5, MINE, 'Child of plain', { parent_task_id: 2 }),
  ];
  const page: Applicable = {
    cursor: 'c', reset: true, personalSpaceId: MINE, sections: [], labels: [],
    tombstones: { space: [], section: [], task: [] },
    spaces: [space(MINE, 'My tasks'), space(TEAM, 'Team')],
    tasks,
    links: tasks.map(one => ({
      task_id: one.id, space_id: one.space_id, section_id: null, rank: `a${one.id}`, is_home: true, is_listed: true,
    })),
    followers: [
      // The reader, then Luca, then somebody this device cannot name, then Marta.
      { task_id: 3, user_id: ME }, { task_id: 3, user_id: LUCA }, { task_id: 3, user_id: GHOST }, { task_id: 3, user_id: MARTA },
      { task_id: 4, user_id: LUCA },
      { task_id: 5, user_id: MARTA },
    ],
  };

  await applyPull(db, HOME, page);
  await db.run(
    'insert into people (tenant_id, id, name, initials) values (?,?,?,?), (?,?,?,?), (?,?,?,?)',
    [HOME, ME, 'Me', 'ME', HOME, LUCA, 'Luca Rossi', 'LR', HOME, MARTA, 'Marta Bianchi', 'MB'],
  );
  await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });

  return db;
}

const list = (db: Db, narrow: MineNarrow = {}, collaborators = true) =>
  myTasks(db, TODAY, null, 'all', narrow, [], 'date', 'asc', false, true, false, collaborators);
const titles = async (db: Db, narrow: MineNarrow) => (await list(db, narrow)).groups.flatMap(group => group.cards.map(card => card.title)).sort();

describe('the collaborators column', () => {
  it('names each drawn card\'s followers in the feed\'s order, less the reader and anybody unnamed', async () => {
    const db = await world();
    const data = await list(db);

    expect(data.collaborators?.[`${HOME}:3`]).toEqual([
      { id: LUCA, name: 'Luca Rossi', initials: 'LR' },
      { id: MARTA, name: 'Marta Bianchi', initials: 'MB' },
    ]);
    expect(data.collaborators?.[`${HOME}:4`]).toEqual([{ id: LUCA, name: 'Luca Rossi', initials: 'LR' }]);
    // A drawn child's too.
    expect(data.collaborators?.[`${HOME}:5`]).toEqual([{ id: MARTA, name: 'Marta Bianchi', initials: 'MB' }]);
    expect(data.collaborators?.[`${HOME}:1`]).toBeUndefined();
  });

  it('leaves the assignee out — they have a column of their own', async () => {
    const db = await world();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = ?', [LUCA, HOME, 4]);

    expect((await list(db)).collaborators?.[`${HOME}:4`]).toBeUndefined();
  });

  it('is not read unless asked for', async () => {
    const db = await world();

    expect((await list(db, {}, false)).collaborators).toBeUndefined();
  });
});

describe('the toolbar search', () => {
  it('finds a substring of the title, case folded past ASCII', async () => {
    const db = await world();

    expect(await titles(db, { q: '  èLITE ' })).toEqual(['Pay the Èlite invoice']);
    expect(await titles(db, { q: 'TEAM' })).toEqual(['Team handover', 'Team review']);
  });

  it('folds accents, as the server\'s piju_fold does (D6)', async () => {
    const db = await world();

    expect(await titles(db, { q: 'élite' })).toEqual(['Pay the Èlite invoice']);
    expect(await titles(db, { q: 'elite' })).toEqual(['Pay the Èlite invoice']);
  });

  it('finds the description, wildcards taken literally', async () => {
    const db = await world();

    expect(await titles(db, { q: '50%_d' })).toEqual(['Plain']);
    expect(await titles(db, { q: '5_%' })).toEqual([]);
  });

  it('narrows the branches too, as SpaceFilters::keep() does', async () => {
    const db = await world();

    expect((await list(db, { q: 'plain' })).children[`${HOME}:2`]?.map(card => card.title)).toEqual(['Child of plain']);
    expect((await list(db, { q: 'discount' })).children[`${HOME}:2`] ?? []).toEqual([]);
  });

  it('is nothing when blank, cut at 120 characters, and never counted as a filter', async () => {
    expect(searchTerm('   ')).toBeNull();
    expect(searchTerm(null)).toBeNull();
    expect(searchTerm(`${'é'.repeat(130)}`)).toBe('é'.repeat(120));
    expect(countNarrowed({ q: 'x' })).toBe(0);

    const db = await world();
    expect(await titles(db, { q: '   ' })).toHaveLength(4);
  });
});
