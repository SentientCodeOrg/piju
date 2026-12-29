/**
 * The reader's own My tasks arrangement on this device — B1b of
 * `dev-docs/2026-09-23-desktop-mine-unified-list.md`: `mine_links` and
 * `mine_label_task` from the default workspace's pull (whole set, absent =
 * untouched), `task.place` / `task.mine_labels` drawn locally and replayed,
 * and both forgotten with the workspace or the account.
 */

import { describe, expect, it } from 'vitest';

import { editTask, placeTask, setMineLabels } from '../../actions/write';
import { recorded, replaying } from '../../wire/__tests__/fixtures';
import { pull } from '../../wire/pull';
import { readBatch } from '../../wire/results';
import type { LinkRow, SectionRow, SpaceRow, TaskRow } from '../../wire/types';
import { replayQueue } from '../apply';
import type { Db } from '../db';
import { freshDb } from '../node';
import { applyPull, forgetEverything, forgetWorkspace, type Applicable } from '../store';

const HOME = 1;
const TEAM = 2;
const MINE_BOARD = 10;
const TEAM_BOARD = 20;
const LATER = 101;
const DONE = 102;
const TEAM_LANE = 201;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const section = (id: number, spaceId: number, done = false): SectionRow => ({
  id, space_id: spaceId, name: `S${id}`, rank: String(id), is_done_section: done, updated_at: null,
});
const task = (id: number, spaceId: number, completedAt: string | null = null): TaskRow => ({
  id, space_id: spaceId, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: completedAt, updated_at: null,
});
const link = (taskId: number, spaceId: number, sectionId: number | null = null): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: sectionId, rank: 'a', is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

/** HOME holds the personal board (Later, Done) and task 1 on it; TEAM holds task 2 on a team board. */
async function world(): Promise<Db> {
  const db = await freshDb();

  await applyPull(db, HOME, page({
    personalSpaceId: MINE_BOARD,
    spaces: [space(MINE_BOARD, 'Mine')],
    sections: [section(LATER, MINE_BOARD), section(DONE, MINE_BOARD, true)],
    tasks: [task(1, MINE_BOARD)],
    links: [link(1, MINE_BOARD, LATER)],
    labels: [{ id: 301, space_id: MINE_BOARD, name: 'Focus', color: null }],
    mineLinks: [],
    mineLabels: [],
  }));
  await applyPull(db, TEAM, page({
    personalSpaceId: null,
    spaces: [space(TEAM_BOARD, 'Team')],
    sections: [section(TEAM_LANE, TEAM_BOARD)],
    tasks: [task(2, TEAM_BOARD)],
    links: [link(2, TEAM_BOARD, TEAM_LANE)],
  }));

  return db;
}

const placements = (db: Db) => db.all('select tenant_id, task_id, section_id from mine_links order by tenant_id, task_id');
const completedAt = async (db: Db, tenantId: number, id: number) =>
  (await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = ?', [tenantId, id]))?.completed_at ?? null;
const links = (db: Db) => db.all('select tenant_id, task_id, space_id, section_id from links order by tenant_id, task_id');

describe('the arrangement from the feed', () => {
  it('replaces both sets whole from the default answer and leaves them alone when the key is absent', async () => {
    const db = await world();

    await applyPull(db, HOME, page({
      spaces: [space(MINE_BOARD, 'Mine')], links: [link(1, MINE_BOARD, LATER)],
      mineLinks: [{ tenant_id: TEAM, task_id: 2, section_id: LATER, rank: 'm' }],
      mineLabels: [{ tenant_id: TEAM, task_id: 2, label_id: 301 }],
    }));
    expect(await placements(db)).toEqual([{ tenant_id: TEAM, task_id: 2, section_id: LATER }]);

    // Another workspace's answer (no key) touches nothing; nor does its reset.
    await applyPull(db, TEAM, page({ reset: true, tasks: [task(2, TEAM_BOARD)], links: [link(2, TEAM_BOARD, TEAM_LANE)] }));
    expect(await placements(db)).toEqual([{ tenant_id: TEAM, task_id: 2, section_id: LATER }]);
    expect(await db.all('select label_id from mine_label_task')).toEqual([{ label_id: 301 }]);

    // The next default answer is the whole truth: an empty set clears.
    await applyPull(db, HOME, page({ links: [link(1, MINE_BOARD, LATER)], mineLinks: [], mineLabels: [] }));
    expect(await placements(db)).toEqual([]);
    expect(await db.all('select * from mine_label_task')).toEqual([]);
  });

  it('reads the recorded feed answer into the store', async () => {
    const db = await freshDb();
    const walked = await pull(replaying([recorded.syncWithMineArrangement]).transport, { tenantId: 1 });

    expect(walked.mineLinks?.length).toBe(1);
    await applyPull(db, 1, walked);
    expect(await db.all('select tenant_id, task_id, section_id from mine_links')).toEqual(
      walked.mineLinks!.map(({ tenant_id, task_id, section_id }) => ({ tenant_id, task_id, section_id }))
    );
    expect(await db.all('select label_id from mine_label_task')).toEqual(walked.mineLabels!.map(({ label_id }) => ({ label_id })));
  });

  it('reads the recorded command answer as two oks', () => {
    const outcome = readBatch(recorded.commandsPlace);

    expect(outcome.results.map((result) => result.status)).toEqual(['ok', 'ok']);
  });
});

describe('task.place, drawn here', () => {
  it('places a team task in a personal section and never moves its board link', async () => {
    const db = await world();
    const before = await links(db);

    await placeTask(db, TEAM, 2, LATER);

    expect(await placements(db)).toEqual([{ tenant_id: TEAM, task_id: 2, section_id: LATER }]);
    expect(await links(db)).toEqual(before);
    expect(await db.all('select type, args from queue')).toEqual([
      { type: 'task.place', args: JSON.stringify({ task_id: 2, section_id: LATER, at: 'end' }) },
    ]);
  });

  it('completes on entering a done section, reopens on leaving, and a replay over a pull-replaced store changes nothing', async () => {
    const db = await world();

    await placeTask(db, HOME, 1, DONE, Date.parse('2026-09-23T10:00:00Z'));
    expect(await completedAt(db, HOME, 1)).toBe('2026-09-23T10:00:00.000Z');

    // ⚠️ A PULL, NOT A BARE `replayQueue` CALL. `applyPull` wipes and reinserts
    // `mine_links` before its own trailing replay lays the queue back on top —
    // the state the replay actually runs over in production, and a different
    // one from replaying straight over an already-applied store.
    await applyPull(db, HOME, page({ links: [link(1, MINE_BOARD, LATER)], mineLinks: [], mineLabels: [] }));
    expect(await completedAt(db, HOME, 1)).toBe('2026-09-23T10:00:00.000Z');
    expect(await placements(db)).toEqual([{ tenant_id: HOME, task_id: 1, section_id: DONE }]);

    await placeTask(db, HOME, 1, LATER);
    expect(await completedAt(db, HOME, 1)).toBeNull();

    await applyPull(db, HOME, page({ links: [link(1, MINE_BOARD, LATER)], mineLinks: [], mineLabels: [] }));
    // The final state is the reopened one — never the completed-then-reopened
    // intermediate a naive re-run of both queued placements in order would
    // pass through and briefly persist.
    expect(await completedAt(db, HOME, 1)).toBeNull();
    expect(await placements(db)).toEqual([{ tenant_id: HOME, task_id: 1, section_id: LATER }]);
  });

  it('marks a blocker finished dropping into a done section, and open again leaving it — `task.complete`/`task.reopen`\'s own rule', async () => {
    const db = await world();
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,1)', [HOME, 1, 999]);
    const blockerOpen = async () => (await db.get<{ blocker_open: number }>(
      'select blocker_open from dependencies where tenant_id = ? and blocker_task_id = ? and blocked_task_id = ?', [HOME, 1, 999]
    ))?.blocker_open;

    await placeTask(db, HOME, 1, DONE);
    expect(await blockerOpen()).toBe(0);

    await placeTask(db, HOME, 1, LATER);
    expect(await blockerOpen()).toBe(1);
  });

  it('reopens a task leaving a done section it sat in by its own board link', async () => {
    const db = await world();
    await db.run('update links set section_id = ? where tenant_id = ? and task_id = 1', [DONE, HOME]);
    await db.run("update tasks set completed_at = '2026-09-01' where tenant_id = ? and id = 1", [HOME]);

    await placeTask(db, HOME, 1, null);

    expect(await completedAt(db, HOME, 1)).toBeNull();
  });

  it('ranks the placement between the rows a drag names — `determineRank()` — and at the end when it names none', async () => {
    const db = await world();
    // Later reads 1 (board link, 'a'), 3 (placed off "No section", 'c'), 4 (board link, 'e').
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) select tenant_id, 3, space_id, 'T3', type, priority from tasks where tenant_id = ? and id = 1", [HOME]);
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) select tenant_id, 4, space_id, 'T4', type, priority from tasks where tenant_id = ? and id = 1", [HOME]);
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 3, ?, null, 'z', 1, 1)", [HOME, MINE_BOARD]);
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 4, ?, ?, 'e', 1, 1)", [HOME, MINE_BOARD, LATER]);
    await db.run("insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 3, ?, 'c')", [HOME, LATER]);
    const order = async () => (await db.all<{ task_id: number }>(
      `select task_id from (select task_id, rank from mine_links where section_id = ${LATER}
        union all select task_id, rank from links where section_id = ${LATER} and not exists (select 1 from mine_links m where m.task_id = links.task_id))
       order by rank, task_id`
    )).map(row => Number(row.task_id));

    await placeTask(db, TEAM, 2, LATER, undefined, { afterId: 3, beforeId: 4 });
    expect(await order()).toEqual([1, 3, 2, 4]);
    expect(JSON.parse((await db.get<{ args: string }>('select args from queue order by seq desc'))!.args)).toEqual({ task_id: 2, section_id: LATER, after_id: 3, before_id: 4 });

    await placeTask(db, TEAM, 2, LATER, undefined, { beforeId: 1 });
    expect(await order()).toEqual([2, 1, 3, 4]);

    await placeTask(db, TEAM, 2, LATER);
    expect(await order()).toEqual([1, 3, 4, 2]);
  });

  it.each([[['', '', 'm']], [['i', 'i', 'm']]])('renumbers a tied or empty group first, saving every row — `renormaliseGroup()` — ranks %j', async (ranks) => {
    const db = await world();
    // Later reads 1 (board link), 4 (placed off "No section"), 3 (board link) at `ranks`; 9 comes from TEAM.
    for (const id of [3, 4]) {
      await db.run(`insert into tasks (tenant_id, id, space_id, title, type, priority) select tenant_id, ${id}, space_id, 'T', type, priority from tasks where tenant_id = ? and id = 1`, [HOME]);
    }
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) select tenant_id, 9, space_id, 'T9', type, priority from tasks where tenant_id = ? and id = 2", [TEAM]);
    await db.run('update links set rank = ? where tenant_id = ? and task_id = 1', [ranks[0], HOME]);
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 4, ?, null, 'z', 1, 1)", [HOME, MINE_BOARD]);
    await db.run('insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 4, ?, ?)', [HOME, LATER, ranks[1]]);
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 3, ?, ?, ?, 1, 1)', [HOME, MINE_BOARD, LATER, ranks[2]]);

    await placeTask(db, TEAM, 9, LATER, undefined, { afterId: 1, beforeId: 4 });

    const saved = await db.all<{ task_id: number; section_id: number; rank: string }>('select task_id, section_id, rank from mine_links order by rank, task_id');
    expect(saved.map(row => Number(row.task_id))).toEqual([1, 9, 4, 3]);
    expect(saved.every(row => Number(row.section_id) === LATER && row.rank !== '')).toBe(true);
    expect(new Set(saved.map(row => row.rank)).size).toBe(4);
    // The board links keep their own ranks — `space_links` is left alone.
    expect((await db.all<{ rank: string }>('select rank from links where tenant_id = ? and task_id in (1, 3) order by task_id', [HOME])).map(row => row.rank)).toEqual([ranks[0], ranks[2]]);
  });

  it('renumbers only the rows My Tasks draws in the section — not one placed elsewhere, a sub-task, a carried link or somebody else\'s task', async () => {
    const db = await world();
    // Later's board links tie at 'i': 1 and 3 are its rows; 4 is placed in
    // Done; 5 is 1's sub-task; 6 is carried (unlisted); TEAM's 2 is placed
    // here but lives on a board the reader cannot arrange.
    for (const [id, parent] of [[3, null], [4, null], [5, 1], [6, null]]) {
      await db.run(`insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority) select tenant_id, ${id}, space_id, ?, 'T', type, priority from tasks where tenant_id = ? and id = 1`, [parent, HOME]);
    }
    await db.run("update links set rank = 'i' where tenant_id = ? and task_id = 1", [HOME]);
    for (const [id, listed] of [[3, 1], [4, 1], [5, 1], [6, 0]]) {
      await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, ?, ?, ?, 'i', 1, ?)", [HOME, id, MINE_BOARD, LATER, listed]);
    }
    await db.run("insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 4, ?, 'm')", [HOME, DONE]);
    await db.run("insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 2, ?, 'i')", [TEAM, LATER]);
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) select tenant_id, 9, space_id, 'T9', type, priority from tasks where tenant_id = ? and id = 2", [TEAM]);

    await placeTask(db, TEAM, 9, LATER, undefined, { afterId: 1 });

    const saved = await db.all<{ tenant_id: number; task_id: number; section_id: number; rank: string }>(
      'select tenant_id, task_id, section_id, rank from mine_links order by tenant_id, task_id'
    );
    expect(saved.map(row => [Number(row.tenant_id), Number(row.task_id), Number(row.section_id)])).toEqual([
      [HOME, 1, LATER], [HOME, 3, LATER], [HOME, 4, DONE], [TEAM, 2, LATER], [TEAM, 9, LATER],
    ]);
    const rank = (tenantId: number, id: number) => saved.find(row => Number(row.tenant_id) === tenantId && Number(row.task_id) === id)!.rank;
    expect([rank(HOME, 4), rank(TEAM, 2)]).toEqual(['m', 'i']);
    expect(rank(HOME, 1) < rank(TEAM, 9) && rank(TEAM, 9) < rank(HOME, 3)).toBe(true);
  });

  it('draws nothing for a section off every personal board', async () => {
    const db = await world();

    await placeTask(db, TEAM, 2, TEAM_LANE);

    expect(await placements(db)).toEqual([]);
  });

  it('survives the default workspace\'s pull while still queued in another workspace', async () => {
    const db = await world();

    await placeTask(db, TEAM, 2, DONE, Date.parse('2026-09-23T10:00:00Z'));
    // The server has not run it yet: its answer still has no placement.
    await applyPull(db, HOME, page({ links: [link(1, MINE_BOARD, LATER)], mineLinks: [], mineLabels: [] }));

    expect(await placements(db)).toEqual([{ tenant_id: TEAM, task_id: 2, section_id: DONE }]);
    expect(await completedAt(db, TEAM, 2)).toBe('2026-09-23T10:00:00.000Z');
  });

  it('re-applies only the queued place for another still-queued workspace, not its whole queue', async () => {
    const db = await world();

    // TEAM's queue mixes an unrelated field edit with a placement.
    await editTask(db, TEAM, 2, { title: 'locally queued title' });
    await placeTask(db, TEAM, 2, DONE, Date.parse('2026-09-23T10:00:00Z'));

    // Stand in for a value TEAM's own pull already brought down for that same
    // field — this is what the queued task.update has not yet been laid back
    // over, because TEAM has not pulled or replayed since.
    await db.run("update tasks set title = 'server title' where tenant_id = ? and id = 2", [TEAM]);

    await applyPull(db, HOME, page({ links: [link(1, MINE_BOARD, LATER)], mineLinks: [], mineLabels: [] }));

    // The queued place (and the completion it causes) is re-applied here.
    expect(await placements(db)).toEqual([{ tenant_id: TEAM, task_id: 2, section_id: DONE }]);
    expect(await completedAt(db, TEAM, 2)).toBe('2026-09-23T10:00:00.000Z');

    // The queued task.update is untouched until TEAM's own pull/replay —
    // replaying it here would have overwritten the row back to
    // 'locally queued title'.
    const row = await db.get<{ title: string }>('select title from tasks where tenant_id = ? and id = 2', [TEAM]);
    expect(row?.title).toBe('server title');
  });
});

describe('task.mine_labels, drawn here', () => {
  it('replaces the reader\'s own set, and an empty set clears it', async () => {
    const db = await world();

    await setMineLabels(db, TEAM, 2, [301]);
    expect(await db.all('select tenant_id, task_id, label_id from mine_label_task')).toEqual([{ tenant_id: TEAM, task_id: 2, label_id: 301 }]);

    await setMineLabels(db, TEAM, 2, []);
    expect(await db.all('select * from mine_label_task')).toEqual([]);
  });
});

describe('forgetting', () => {
  it('drops a workspace\'s tasks\' rows with it, and everything on sign-out', async () => {
    const db = await world();
    await placeTask(db, TEAM, 2, LATER);
    await placeTask(db, HOME, 1, LATER);
    await setMineLabels(db, TEAM, 2, [301]);

    await forgetWorkspace(db, TEAM);
    expect(await placements(db)).toEqual([{ tenant_id: HOME, task_id: 1, section_id: LATER }]);
    expect(await db.all('select * from mine_label_task')).toEqual([]);

    await forgetEverything(db);
    expect(await placements(db)).toEqual([]);
  });
});
