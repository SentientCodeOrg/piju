/**
 * My tasks answers `MyTaskQuery`'s question, over SQLite.
 *
 * ⚠️ ITS OWN FIXTURE, AND NOT `world()`. This screen turns on facts no other
 * view reads — which board is the reader's OWN (the answer's whole-set
 * `personal_space_id`, kept as `spaces.is_personal_mine`), which links are
 * drawn as cards (`links.is_listed`), and who the reader is —
 * and giving the shared world a personal board would move the answer of every
 * board, search and notes test that reads it. The one thing kept from there is
 * the trap that matters: TWO WORKSPACES, EACH HOLDING A TASK 12.
 *
 * ⚠️ AND IT RUNS ON A REAL SQLITE FILE. `freshDb()` is `node:sqlite` through
 * core's own driver seam, so the clauses below are executed by the engine the
 * phone runs, not by a mock that agrees with whatever they say.
 */

import { describe, expect, it, vi } from 'vitest';

import { applyPull, rememberMe, rememberPeople, rememberWorkspaces } from '../../store/store';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { freshDb } from '../../store/node';
import { MINE_SCOPES, mineWhere, missingHalves, myTasks, readViewState, shapeMyTasks, writeViewState, type MineNarrow, type MineScope } from '../mine';
import type { Card } from '../cards';
import { UNASSIGNED } from '../search';
import { completeTask, createTask, editTask } from '../../actions/write';
import type { Applicable } from '../../store/store';
import type { Db } from '../../store/db';
import type { LinkRow, SpaceRow, TaskRow } from '../../wire/types';

const TODAY = '2026-09-05';

const GALA = 1;
const STUDIO = 2;

const ME = 501;
const MARTA = 502;

/** Gala: the reader's own board, a shared board, and a colleague's. */
const MINE_GALA = 10;
const SHARED_GALA = 11;
/** Studio: the reader's own board there, and the team's. */
const MINE_STUDIO = 20;
const SHARED_STUDIO = 21;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
  ...over,
});

const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: TODAY, due_time: null,
  duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00',
  ...over,
});

const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});

const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

/**
 * Two workspaces, a personal board in each, and one of every case the query
 * has an opinion about.
 *
 * | task        | where it sits                         | all | assigned | personal |
 * |-------------|---------------------------------------|-----|----------|----------|
 * | 1 Own       | the reader's own board, listed        | yes | no       | yes      |
 * | 2 Both      | own board, and assigned to the reader | yes | yes      | yes      |
 * | 3 Theirs    | own board, assigned to a colleague    | yes | no       | yes      |
 * | 4 Child     | sub-task of 1 on the own board        | no  | no       | no       |
 * | 5 MyChild   | sub-task of 1, assigned to the reader | yes | yes      | no       |
 * | 6 Elsewhere | shared board, assigned to the reader  | yes | yes      | no       |
 * | 7 Nobody    | shared board, assigned to nobody      | no  | no       | no       |
 * | 8 Carried   | own board at is_listed = 0            | no  | no       | no       |
 * | 12 Gala 12  | own board, listed                     | yes | no       | yes      |
 * | 12 Studio12 | Studio's own board, listed            | yes | no       | yes      |
 */
async function mineWorld(options: { told?: boolean; named?: boolean } = {}): Promise<Db> {
  const told = options.told ?? true;
  const db = await freshDb();

  await fill(db, told);

  if (options.named ?? true) {
    await rememberMe(db, { id: ME, name: 'Owner', initials: 'O' });
  }

  return db;
}

/** The whole set, as every pull carries it — see `TaskSyncFeed`'s header. */
const galaLinks = (): LinkRow[] => [
  link({ task_id: 1, space_id: MINE_GALA }),
  link({ task_id: 2, space_id: MINE_GALA }),
  link({ task_id: 3, space_id: MINE_GALA }),
  link({ task_id: 4, space_id: MINE_GALA }),
  link({ task_id: 5, space_id: MINE_GALA }),
  link({ task_id: 6, space_id: SHARED_GALA }),
  link({ task_id: 7, space_id: SHARED_GALA }),
  link({ task_id: 12, space_id: MINE_GALA }),
  // Task 8 lives on the shared board and was carried onto the reader's own
  // one with its parent: a row, and not a card.
  link({ task_id: 8, space_id: SHARED_GALA }),
  link({ task_id: 8, space_id: MINE_GALA, is_home: false, is_listed: false }),
];

/**
 * ⚠️ `told: false` IS AN OLDER SERVER, SPELLED THE WAY ONE ANSWERS: the
 * whole-set marker is simply absent from the answer and `is_listed` from the
 * rows, not `false`. Writing `false` would test a server that says "no board
 * is yours", which is a different claim and one no server makes.
 */
async function fill(db: Db, told: boolean): Promise<void> {
  const quiet = <T extends SpaceRow | LinkRow>(row: T): T => {
    if (told) {
      return row;
    }

    const { is_listed: _l, ...rest } = row as SpaceRow & LinkRow;

    return rest as unknown as T;
  };

  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: STUDIO, name: 'Studio', is_default: false },
  ]);

  await applyPull(db, GALA, page({
    personalSpaceId: told ? MINE_GALA : undefined,
    spaces: [
      space({ id: MINE_GALA, name: 'My tasks' }),
      space({ id: SHARED_GALA, name: 'Programme', visibility: 'team' }),
    ],
    tasks: [
      task({ id: 1, space_id: MINE_GALA, title: 'Own' }),
      task({ id: 2, space_id: MINE_GALA, title: 'Both', assigned_to: ME }),
      task({ id: 3, space_id: MINE_GALA, title: 'Theirs', assigned_to: MARTA }),
      task({ id: 4, space_id: MINE_GALA, title: 'Child', parent_task_id: 1 }),
      task({ id: 5, space_id: MINE_GALA, title: 'MyChild', parent_task_id: 1, assigned_to: ME }),
      task({ id: 6, space_id: SHARED_GALA, title: 'Elsewhere', assigned_to: ME }),
      task({ id: 7, space_id: SHARED_GALA, title: 'Nobody' }),
      task({ id: 8, space_id: SHARED_GALA, title: 'Carried' }),
      task({ id: 12, space_id: MINE_GALA, title: 'Gala twelve' }),
    ],
    links: galaLinks().map(quiet),
  }));

  await rememberPeople(db, GALA, [
    { id: ME, name: 'Owner', initials: 'O' },
    { id: MARTA, name: 'Marta Rossi', initials: 'MR' },
  ]);

  await applyPull(db, STUDIO, page({
    cursor: 'c2',
    personalSpaceId: told ? MINE_STUDIO : undefined,
    spaces: [
      space({ id: MINE_STUDIO, name: 'My tasks' }),
      space({ id: SHARED_STUDIO, name: 'Studio', visibility: 'team' }),
    ],
    tasks: [
      task({ id: 12, space_id: MINE_STUDIO, title: 'Studio twelve' }),
      task({ id: 13, space_id: SHARED_STUDIO, title: 'Studio thirteen' }),
    ],
    links: [
      link({ task_id: 12, space_id: MINE_STUDIO }),
      link({ task_id: 13, space_id: SHARED_STUDIO }),
    ].map(quiet),
  }));
}

const titles = async (db: Db, scope: MineScope, filter: number | null = null): Promise<string[]> =>
  (await myTasks(db, TODAY, filter, scope)).groups
    .flatMap((group) => group.cards)
    .map((card) => card.title)
    .sort();

describe('the three scopes', () => {
  it('answers `personal` with the listed top-level rows on the reader’s own board', async () => {
    const db = await mineWorld();

    expect(await titles(db, 'personal')).toEqual(['Both', 'Gala twelve', 'Own', 'Studio twelve', 'Theirs']);
  });

  it('answers `assigned` with everything given to the reader, sub-tasks included', async () => {
    const db = await mineWorld();

    expect(await titles(db, 'assigned')).toEqual(['Both', 'Elsewhere', 'MyChild']);
  });

  it('answers `all` with the union, counting the overlap once', async () => {
    const db = await mineWorld();
    const all = await titles(db, 'all');

    expect(all).toEqual(['Both', 'Elsewhere', 'Gala twelve', 'MyChild', 'Own', 'Studio twelve', 'Theirs']);
    // 'Both' is on the reader's own board AND assigned to them. The two halves
    // overlap on purpose; the OR must not draw it twice.
    expect(all.filter((title) => title === 'Both')).toHaveLength(1);
  });

  it('defaults to `all`', async () => {
    const db = await mineWorld();

    expect((await myTasks(db, TODAY)).scope).toBe('all');
    expect(await titles(db, 'all')).toEqual(
      (await myTasks(db, TODAY)).groups.flatMap((group) => group.cards).map((card) => card.title).sort()
    );
  });

  it('never lists a sub-task of the reader’s own as a card of its own', async () => {
    const db = await mineWorld();

    // 'Child' hangs off 'Own' on the reader's own board. The board draws it
    // under its parent; a list that drew it beside its parent would count the
    // same work twice.
    expect(await titles(db, 'personal')).not.toContain('Child');
    expect(await titles(db, 'all')).not.toContain('Child');
  });

  it('lists a sub-task somebody assigned to the reader', async () => {
    const db = await mineWorld();

    // The mirror of the test above, and the reason `parent_task_id is null`
    // sits inside the personal half rather than outside both of them.
    expect(await titles(db, 'assigned')).toContain('MyChild');
    expect(await titles(db, 'all')).toContain('MyChild');
  });

  it('excludes a task carried onto the reader’s board with its parent', async () => {
    const db = await mineWorld();

    // 'Carried' has a link to the reader's own board at is_listed = 0. Only
    // that clause keeps it out: it is top-level, so `parent_task_id is null`
    // lets it through.
    expect(await titles(db, 'personal')).not.toContain('Carried');
  });

  /**
   * ⚠️ AN ASSIGNMENT OUTLIVES THE MEMBERSHIP THAT ALLOWED IT, which is why the
   * server's own arm runs under `Task::visibleTo()` and says so in
   * `MyTaskQuery`'s docblock. When a board goes — `tombstones.space`, the feed
   * saying "you cannot see this any more" — the store drops the space and its
   * links and KEEPS the task, because a card can live on several boards. The
   * bare `assigned_to` clause then kept drawing it, on a board the reader has
   * been removed from, with no board name under it.
   */
  it('drops a task assigned to the reader on a board they can no longer see', async () => {
    const db = await mineWorld();

    expect(await titles(db, 'assigned')).toContain('Elsewhere');

    await applyPull(db, GALA, page({
      cursor: 'c3', reset: false, personalSpaceId: MINE_GALA, spaces: [], tasks: [],
      links: galaLinks().filter((one) => one.space_id !== SHARED_GALA),
      tombstones: { space: [SHARED_GALA], section: [], task: [] },
    }));

    expect(await titles(db, 'assigned')).not.toContain('Elsewhere');
    expect(await titles(db, 'all')).not.toContain('Elsewhere');
    // Sanity: the task itself is still in the store, which is what makes the
    // clause rather than the tombstone the thing under test.
    expect(await db.get('select id from tasks where tenant_id = ? and id = 6', [GALA])).toBeTruthy();
  });

  it('leaves somebody else’s board alone unless the work is the reader’s', async () => {
    const db = await mineWorld();

    expect(await titles(db, 'all')).not.toContain('Nobody');
    expect(await titles(db, 'all')).not.toContain('Studio thirteen');
  });
});

describe('across workspaces', () => {
  it('tells two workspaces’ task 12 apart', async () => {
    const db = await mineWorld();
    const twelves = (await myTasks(db, TODAY, null, 'personal')).groups
      .flatMap((group) => group.cards)
      .filter((card) => card.id === 12);

    expect(twelves).toHaveLength(2);
    expect(twelves.map((card) => card.workspaceName).sort()).toEqual(['Gala', 'Studio']);
  });

  it('narrows to one workspace without changing the question', async () => {
    const db = await mineWorld();

    expect(await titles(db, 'personal', GALA)).toEqual(['Both', 'Gala twelve', 'Own', 'Theirs']);
    expect(await titles(db, 'personal', STUDIO)).toEqual(['Studio twelve']);
  });

  /**
   * ⚠️ RESTORED FROM `views.test.ts`, WHICH THIS FILE REPLACED. A chip row
   * that can only ever say "All" costs a line of the screen to do nothing,
   * and one workspace is the common case — see `shapeMyTasks()`.
   */
  it('offers no chip row to somebody in one workspace', async () => {
    const db = await mineWorld();

    await db.run('delete from workspaces where tenant_id = ?', [STUDIO]);

    expect((await myTasks(db, TODAY)).workspaces).toEqual([]);
  });

  it('marks a held row on the workspace it is actually in', async () => {
    const db = await mineWorld();

    await editTask(db, STUDIO, 12, { priority: 'high' });

    const cards = (await myTasks(db, TODAY, null, 'personal')).groups.flatMap((group) => group.cards);

    expect(cards.find((card) => card.id === 12 && card.tenantId === STUDIO)?.pending).toBe(true);
    expect(cards.find((card) => card.id === 12 && card.tenantId === GALA)?.pending).toBe(false);
  });
});

describe('what the device has not been told', () => {
  it('says the personal half is unknown against a server that does not send the marker', async () => {
    const db = await mineWorld({ told: false });
    const view = await myTasks(db, TODAY, null, 'all');

    expect(view.unknown.personal).toBe(true);
    expect(view.unknown.assigned).toBe(false);
    // Narrowed, not widened: what is left is the half it CAN put.
    expect(view.groups.flatMap((group) => group.cards).map((card) => card.title).sort())
      .toEqual(['Both', 'Elsewhere', 'MyChild']);
  });

  it('answers `personal` with nothing, and says why, rather than with every cached task', async () => {
    const db = await mineWorld({ told: false });
    const view = await myTasks(db, TODAY, null, 'personal');

    expect(view.groups).toEqual([]);
    expect(missingHalves('personal', view.unknown)).toEqual(['personal']);
  });

  it('says the assigned half is unknown on a device nobody has named', async () => {
    const db = await mineWorld({ named: false });
    const view = await myTasks(db, TODAY, null, 'assigned');

    expect(view.unknown.assigned).toBe(true);
    expect(view.groups).toEqual([]);
    expect(missingHalves('assigned', view.unknown)).toEqual(['assigned']);
  });

  it('draws nothing at all, loudly, when it can put neither half', async () => {
    const db = await mineWorld({ told: false, named: false });
    const view = await myTasks(db, TODAY, null, 'all');

    expect(view.groups).toEqual([]);
    expect(view.open).toBe(0);
    expect(missingHalves('all', view.unknown)).toEqual(['personal', 'assigned']);
  });

  it('is known both ways against a server that sends the two keys', async () => {
    const db = await mineWorld();
    const view = await myTasks(db, TODAY);

    expect(view.unknown).toEqual({ personal: false, assigned: false });
    for (const scope of MINE_SCOPES) {
      expect(missingHalves(scope, view.unknown)).toEqual([]);
    }
  });

  it('never blames a half the scope on screen does not depend on', async () => {
    expect(missingHalves('assigned', { personal: true, assigned: false })).toEqual([]);
    expect(missingHalves('personal', { personal: false, assigned: true })).toEqual([]);
  });
});

describe('the date rules survive the new question', () => {
  it('keeps a done task whatever its due date, unless hideDone', async () => {
    const db = await mineWorld();

    await db.run(
      'update tasks set completed_at = ? where tenant_id = ? and id = ?',
      ['2026-09-05T08:00:00+00:00', GALA, 1]
    );
    await db.run(
      'update tasks set completed_at = ?, due_date = ? where tenant_id = ? and id = ?',
      ['2026-09-04T08:00:00+00:00', '2026-09-04', GALA, 3]
    );

    const shown = (await myTasks(db, TODAY, null, 'personal')).groups
      .flatMap((group) => group.cards)
      .map((card) => card.title)
      .sort();

    // ⚠️ BOTH DRAW — item 1's own fix. `SpaceFilters::hideDone` never asked
    // about the due date, and neither does this any more.
    expect(shown).toContain('Own');
    expect(shown).toContain('Theirs');
    expect((await myTasks(db, TODAY, null, 'personal')).open).toBe(shown.length - 2);
  });

  it('never calls a completed task late', async () => {
    const db = await mineWorld();

    await db.run(
      'update tasks set completed_at = ?, due_date = ? where tenant_id = ? and id = ?',
      ['2026-09-05T08:00:00+00:00', TODAY, GALA, 1]
    );

    const cards = (await myTasks(db, TODAY, null, 'personal')).groups
      .flatMap((group) => group.cards);

    expect(cards.filter((card) => card.done)).not.toEqual([]);
    expect(cards.filter((card) => card.done).every((card) => !card.late)).toBe(true);
  });

  it('counts the held writes, which is what Sync has the words for', async () => {
    const db = await mineWorld();

    expect((await myTasks(db, TODAY)).held).toBe(0);
    await editTask(db, GALA, 1, { priority: 'high' });
    expect((await myTasks(db, TODAY)).held).toBe(1);
    expect((await myTasks(db, TODAY, STUDIO)).held).toBe(0);
  });

  it('groups by when, in the product’s order', async () => {
    const db = await mineWorld();

    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-08-20', GALA, 1]);
    await db.run('update tasks set due_date = null where tenant_id = ? and id = ?', [GALA, 3]);

    expect((await myTasks(db, TODAY, null, 'personal')).groups.map((group) => group.key))
      .toEqual(['overdue', 'today', 'someday']);
  });
});

describe('the store on disk', () => {
  /**
   * ⚠️ REOPENED, BECAUSE V13 IS AN `alter table` AND THOSE ARE THE MIGRATIONS
   * THAT GO WRONG QUIETLY. A column added to the in-memory schema and not to
   * the migration answers every test in this file and none of the next
   * launch's queries.
   */
  it('keeps both new columns across a close and a reopen', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'piju-mine-')), 'store.sqlite');

    const first = await freshDb(file);
    await fill(first, true);
    await rememberMe(first, { id: ME, name: 'Owner', initials: 'O' });
    const before = await titles(first, 'personal');
    await first.close();

    expect(before).not.toEqual([]);

    // ⚠️ `freshDb` RUNS `migrate()` AGAIN, WHICH IS THE POINT. A second
    // `alter table spaces add column` on a file already at 13 would throw
    // "duplicate column name"; the `user_version` guard is what stops it, and
    // nothing else in the suite opens a migrated file twice.
    const second = await freshDb(file);

    expect(await titles(second, 'personal')).toEqual(before);
    expect((await myTasks(second, TODAY, null, 'personal')).unknown.personal).toBe(false);

    await second.close();
  });
});

describe('the two probes', () => {
  /**
   * ⚠️ BOTH TABLES ARE ASKED, NOT JUST `spaces`. They are filled by the same
   * answer today, so one probe reads as sufficient — and the day a server
   * sends one key and not the other, the personal list would simply be empty
   * with nothing said. This is that day, forced.
   */
  it('is unknown when the boards are marked and the links are not', async () => {
    const db = await mineWorld();

    await db.run('update links set is_listed = null');

    const view = await myTasks(db, TODAY, null, 'personal');

    expect(view.unknown.personal).toBe(true);
    expect(view.groups).toEqual([]);
  });

  it('is unknown when the links are marked and the boards are not', async () => {
    const db = await mineWorld();

    await db.run('update spaces set is_personal_mine = null');

    expect((await myTasks(db, TODAY, null, 'personal')).unknown.personal).toBe(true);
  });

  it('does not call a device with nothing in it "not told"', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: ME, name: 'Owner', initials: 'O' });

    expect((await myTasks(db, TODAY)).unknown).toEqual({ personal: false, assigned: false });
  });

  /**
   * ⚠️ THE WORKSPACE FILTER NARROWS THE PROBE TOO. A reader whose second
   * workspace has not been pulled since the upgrade must not be told that the
   * first one — the one on screen under a chip — is a mystery.
   */
  it('asks only about the workspace on screen', async () => {
    const db = await mineWorld();

    await db.run('update spaces set is_personal_mine = null where tenant_id = ?', [STUDIO]);

    expect((await myTasks(db, TODAY, GALA, 'personal')).unknown.personal).toBe(false);
    expect((await myTasks(db, TODAY, STUDIO, 'personal')).unknown.personal).toBe(true);
    expect((await myTasks(db, TODAY, null, 'personal')).unknown.personal).toBe(true);
  });
});

describe('the deploy', () => {
  /**
   * ⚠️ THE SCENARIO IS AN UPGRADE, NOT A FRESH INSTALL, AND IT IS THE ONE A
   * SCHEMA OR CURSOR VERSION CANNOT REACH. A device that has already synced
   * holds a valid cursor with a mark per resource; deploying a feature moves
   * no `spaces.updated_at`, so every later answer carries `spaces: []` — for
   * ever. A reader-scoped fact riding a row this feed delivers by row mtime
   * would therefore never arrive, and the personal half would stay
   * unanswerable until somebody signed out. That is why the marker is a
   * whole-set field of the ANSWER, like `links`, `labels` and `pins`.
   */
  it('learns which board is the reader’s own from an answer carrying no space rows', async () => {
    const db = await mineWorld({ told: false });

    expect((await myTasks(db, TODAY, GALA, 'personal')).unknown.personal).toBe(true);

    // The upgraded server, answering the cursor this device already holds.
    // Nothing about the boards changed, so the walk sends none of them.
    await applyPull(db, GALA, page({
      cursor: 'c3',
      reset: false,
      personalSpaceId: MINE_GALA,
      spaces: [],
      tasks: [],
      links: galaLinks(),
    }));

    const view = await myTasks(db, TODAY, GALA, 'personal');

    expect(view.unknown.personal).toBe(false);
    expect(view.groups.flatMap((group) => group.cards).map((card) => card.title).sort())
      .toEqual(['Both', 'Gala twelve', 'Own', 'Theirs']);
  });

  /**
   * ⚠️ AND "NO BOARD OF YOURS HERE" IS AN ANSWER, NOT A SILENCE. A workspace
   * where the reader has no personal board sends the field as null, and that
   * is a fact the device has been TOLD — the personal list is empty and the
   * screen says nothing, which is the one case the `unknown` sentence must
   * not claim.
   */
  it('takes "none of these is yours" as an answer rather than as silence', async () => {
    const db = await mineWorld({ told: false });

    await applyPull(db, GALA, page({
      cursor: 'c3', reset: false, personalSpaceId: null, spaces: [], tasks: [], links: galaLinks(),
    }));

    const view = await myTasks(db, TODAY, GALA, 'personal');

    expect(view.unknown.personal).toBe(false);
    expect(view.groups).toEqual([]);
  });
});

describe('a task this device made up', () => {
  /**
   * ⚠️ A CREATE IS NOT A THING THE DEVICE IS WAITING TO BE TOLD ABOUT. The
   * local create writes its own home link, and leaving `is_listed` NULL there
   * said "no server has said whether this board draws the card" about a row no
   * server has seen — which made My tasks read the whole workspace as a
   * mystery the moment anybody captured a task offline, and left the new card
   * in no scope at all.
   */
  it('lists a task captured onto the reader’s own board, and stays sure of itself', async () => {
    const db = await mineWorld();

    await createTask(db, GALA, {
      spaceId: MINE_GALA, title: 'Captured on the train',
      due_date: null, due_time: null, duration_minutes: null, priority: null,
    });

    const view = await myTasks(db, TODAY, null, 'personal');

    expect(view.unknown.personal).toBe(false);
    expect(view.groups.flatMap((group) => group.cards).map((card) => card.title))
      .toContain('Captured on the train');
  });
});

/**
 * Narrowing and ordering, which are the same list asked a smaller question.
 *
 * ⚠️ EVERY ONE OF THESE IS ANSWERED OFF A CARD THE DEVICE ALREADY HOLDS, so
 * they run with no server and no sync field — which is the point of doing it
 * this way rather than waiting for a query parameter.
 */
describe('narrowing My tasks', () => {
  const titles = (view: { groups: { cards: { title: string }[] }[] }): string[] =>
    view.groups.flatMap((group) => group.cards).map((card) => card.title);

  it('keeps only one priority when asked for one', async () => {
    const db = await mineWorld();

    await db.run('update tasks set priority = ? where tenant_id = ? and id = ?', ['high', GALA, 1]);

    expect(titles(await myTasks(db, TODAY, null, 'all', { priority: 'high' }))).toEqual(['Own']);
  });

  it('keeps only one kind when asked for one', async () => {
    const db = await mineWorld();

    await db.run('update tasks set type = ? where tenant_id = ? and id = ?', ['milestone', GALA, 1]);

    expect(titles(await myTasks(db, TODAY, null, 'all', { kind: 'milestone' }))).toEqual(['Own']);
    expect(titles(await myTasks(db, TODAY, null, 'all', { kind: 'approval' }))).toEqual([]);
  });

  it('keeps only one board when asked for one', async () => {
    const db = await mineWorld();

    const view = await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA });

    expect(titles(view)).toEqual(['Elsewhere']);
  });

  /**
   * Core bug, fix round: board ids restart per tenant, so a raw `spaceId`
   * can collide across two workspaces. The narrow's own SQL used to resolve
   * "which tenant(s) hold this board" with `tenant_id in (select tenant_id
   * from spaces where id = ?)` and NOTHING further — every tenant in the
   * whole `spaces` table, not only ones this device is a member of. A stale
   * or foreign row sharing the filtered board's raw id would leak its cards
   * into the answer. `FOREIGN` here is deliberately never passed to
   * `rememberWorkspaces()` — this device holds no membership for it — yet its
   * `spaces`/`tasks`/`links` rows share `SHARED_GALA`'s own numeric id.
   */
  it('never leaks another tenant’s board across a colliding raw space id', async () => {
    const db = await mineWorld();
    const FOREIGN = 99;

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, ?, 'Foreign board', 'team')", [FOREIGN, SHARED_GALA]);
    await db.run(
      `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to)
       values (?, 1, ?, 'Foreign task', 'task', 'medium', ?, ?)`,
      [FOREIGN, SHARED_GALA, TODAY, ME]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,1,?,null,?,1,1)',
      [FOREIGN, SHARED_GALA, 'a']
    );

    const view = await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA });

    expect(titles(view)).toEqual(['Elsewhere']);
    expect(titles(view)).not.toContain('Foreign task');
  });

  /**
   * Fix round #6 — the collision `spaceTenantId` actually exists for: not a
   * foreign tenant, but TWO OF THE READER'S OWN workspaces sharing the same
   * raw board id. An unmigrated caller (no `spaceTenantId`) still gets the
   * previous round's ambiguous answer — both; naming the tenant picks one.
   */
  it('disambiguates a colliding board id between the reader’s own two workspaces', async () => {
    const db = await mineWorld();
    const COLLIDING_ID = 42;

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, ?, 'Gala 42', 'team')", [GALA, COLLIDING_ID]);
    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, ?, 'Studio 42', 'team')", [STUDIO, COLLIDING_ID]);

    await db.run(
      `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to)
       values (?, 90, ?, 'Gala forty-two', 'task', 'medium', ?, ?)`,
      [GALA, COLLIDING_ID, TODAY, ME]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,90,?,null,?,1,1)',
      [GALA, COLLIDING_ID, 'a']
    );

    await db.run(
      `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to)
       values (?, 91, ?, 'Studio forty-two', 'task', 'medium', ?, ?)`,
      [STUDIO, COLLIDING_ID, TODAY, ME]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,91,?,null,?,1,1)',
      [STUDIO, COLLIDING_ID, 'a']
    );

    // No `spaceTenantId` — the previous round's fix, still ambiguous between
    // the reader's OWN two workspaces sharing this raw id.
    const ambiguous = await myTasks(db, TODAY, null, 'all', { spaceId: COLLIDING_ID });

    expect(titles(ambiguous).sort()).toEqual(['Gala forty-two', 'Studio forty-two']);

    const galaOnly = await myTasks(db, TODAY, null, 'all', { spaceId: COLLIDING_ID, spaceTenantId: GALA });

    expect(titles(galaOnly)).toEqual(['Gala forty-two']);

    const studioOnly = await myTasks(db, TODAY, null, 'all', { spaceId: COLLIDING_ID, spaceTenantId: STUDIO });

    expect(titles(studioOnly)).toEqual(['Studio forty-two']);
  });

  /**
   * Fix round #6, the empty-workspaces regression: `spaceTenantId` names its
   * own tenant directly, so a board filter works even before `workspaces`
   * has a single row in it (this device's first pull has not landed yet).
   */
  it('a board filter works before this device’s first pull, given spaceTenantId', async () => {
    const db = await freshDb();
    const TENANT = 5;
    const BOARD = 7;

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, ?, 'Early board', 'team')", [TENANT, BOARD]);
    await db.run(
      `insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to)
       values (?, 1, ?, 'Before the pull', 'task', 'medium', ?, ?)`,
      [TENANT, BOARD, TODAY, ME]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,1,?,null,?,1,1)',
      [TENANT, BOARD, 'a']
    );
    await rememberMe(db, { id: ME, name: 'Owner', initials: 'O' });

    const view = await myTasks(db, TODAY, null, 'all', { spaceId: BOARD, spaceTenantId: TENANT });

    expect(titles(view)).toEqual(['Before the pull']);
  });

  it('keeps a task listed on the chosen board wherever it is homed — `SpaceFilters`\' "on that board"', async () => {
    const db = await mineWorld();

    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,?,?,null,?,0,1)', [GALA, 1, SHARED_GALA, 'b']);
    // Listed nowhere but its home: an unlisted link does not count.
    await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,?,?,null,?,0,0)', [GALA, 3, SHARED_GALA, 'c']);

    expect(titles(await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA })).sort()).toEqual(['Elsewhere', 'Own']);
  });

  it('reads the chosen board\'s links only, and none unnarrowed — every screen calls this', async () => {
    const db = await mineWorld();
    const all = vi.spyOn(db, 'all');
    const linkReads = () => all.mock.calls.map(([sql]) => String(sql)).filter((sql) => /from links\b/.test(sql) && !/join/.test(sql));

    await myTasks(db, TODAY);
    expect(linkReads()).toEqual([]);

    await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA });
    expect(linkReads()).toHaveLength(1);
    expect(linkReads()[0]).toMatch(/space_id = \?/);
  });

  it('offers every board this device holds, not only the ones the rows come from — `Space::visibleTo()`', async () => {
    const db = await mineWorld();

    await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 999, 'Quiet board', 'team')", [GALA]);

    expect((await myTasks(db, TODAY)).offered.spaces.map((one) => one.name)).toContain('Quiet board');
  });

  it('keeps one person, and separately the work nobody is holding', async () => {
    const db = await mineWorld();

    expect(titles(await myTasks(db, TODAY, null, 'all', { assigneeId: MARTA }))).toEqual(['Theirs']);

    const loose = titles(await myTasks(db, TODAY, null, 'all', { assigneeId: UNASSIGNED }));

    expect(loose).toContain('Own');
    expect(loose).not.toContain('Both');
  });

  /**
   * ⚠️ THE TRAP `view/search.ts` NAMES: a label belongs to a board, so two
   * boards can hold an "Urgent" that is a different row. Nothing may be
   * offered until a board is chosen, or a chip would filter on whichever id
   * came first.
   */
  it('offers a label only once a board has been chosen', async () => {
    const db = await mineWorld();

    await db.run(
      'insert into labels (tenant_id, id, space_id, name, color) values (?,?,?,?,?)',
      [GALA, 77, MINE_GALA, 'Urgent', '#f00']
    );
    await db.run(
      'insert into label_links (tenant_id, task_id, label_id) values (?,?,?)',
      [GALA, 1, 77]
    );

    expect((await myTasks(db, TODAY)).offered.labels).toEqual([]);

    const onBoard = await myTasks(db, TODAY, null, 'all', { spaceId: MINE_GALA });

    expect(onBoard.offered.labels.map((one) => one.name)).toEqual(['Urgent']);
    expect(titles(await myTasks(db, TODAY, null, 'all', { spaceId: MINE_GALA, labelId: 77 })))
      .toEqual(['Own']);
  });

  it('offers the boards and the people the work actually names', async () => {
    const db = await mineWorld();

    const offered = (await myTasks(db, TODAY)).offered;

    expect(offered.spaces.map((one) => one.name)).toContain('Programme');
    expect(offered.people.map((one) => one.name)).toContain('Marta Rossi');
    // Strongest first, and only what something wears.
    expect(offered.priorities).toEqual(['medium']);
  });

  /**
   * ⚠️ OFFERED FROM THE UNNARROWED SET. A picker that only offered what
   * survives the current narrowing strands somebody on a choice they cannot
   * undo from inside it.
   */
  it('still offers the other boards while one is chosen', async () => {
    const db = await mineWorld();

    const offered = (await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA })).offered;

    expect(offered.spaces.length).toBeGreaterThan(1);
  });

  it('orders inside a group by title, by priority, and by who holds it', async () => {
    const db = await mineWorld();

    await db.run('update tasks set priority = ? where tenant_id = ? and id = ?', ['urgent', GALA, 12]);

    expect(titles(await myTasks(db, TODAY, null, 'personal', {}, 'title')))
      .toEqual(['Both', 'Gala twelve', 'Own', 'Studio twelve', 'Theirs']);

    expect(titles(await myTasks(db, TODAY, null, 'personal', {}, 'priority'))[0])
      .toBe('Gala twelve');

    // Unassigned sorts last whatever the alphabet.
    expect(titles(await myTasks(db, TODAY, null, 'personal', {}, 'assignee')).slice(-3).sort())
      .toEqual(['Gala twelve', 'Own', 'Studio twelve']);
  });

  /**
   * `modified` — `TaskSort::ARIA_SORT`'s `MODIFIED` entry, ported: newest
   * edited first under `asc`, the same inversion `completed` takes.
   */
  it('orders by modified, newest edit first', async () => {
    const db = await mineWorld();

    for (const [id, stamp] of [
      [1, '2026-01-01T00:00:00Z'], [2, '2026-08-01T00:00:00Z'],
      [3, '2026-09-04T00:00:00Z'], [12, '2026-06-01T00:00:00Z'],
    ] as const) {
      await db.run('update tasks set updated_at = ? where tenant_id = ? and id = ?', [stamp, GALA, id]);
    }

    expect(titles(await myTasks(db, TODAY, GALA, 'personal', {}, 'modified')))
      .toEqual(['Theirs', 'Both', 'Gala twelve', 'Own']);
  });

  /**
   * A stack is `TaskSort::compare()`'s chain: the second key decides only
   * among ties on the first, and a card with no answer goes last in BOTH
   * directions at whichever depth it is asked.
   */
  it('orders by a stack of sorts, the second key breaking the first key\'s ties', async () => {
    const db = await mineWorld();

    for (const [id, priority] of [[1, 'high'], [3, 'high'], [2, 'low'], [12, 'low']] as const) {
      await db.run('update tasks set priority = ? where tenant_id = ? and id = ?', [priority, GALA, id]);
    }

    // Priority alone leaves the ties in `byWhen`'s title order.
    expect(titles(await myTasks(db, TODAY, null, 'personal', {}, 'priority')))
      .toEqual(['Own', 'Theirs', 'Studio twelve', 'Both', 'Gala twelve']);

    const stacked = await myTasks(db, TODAY, null, 'personal', {}, [
      { key: 'priority', direction: 'asc' },
      { key: 'title', direction: 'desc' },
    ]);

    expect(titles(stacked)).toEqual(['Theirs', 'Own', 'Studio twelve', 'Gala twelve', 'Both']);
    expect(stacked.sort).toBe('priority');
    expect(stacked.sorts).toHaveLength(2);

    // Nobody holds Own: after Theirs (Marta) whichever way the second key runs.
    for (const direction of ['asc', 'desc'] as const) {
      expect(titles(await myTasks(db, TODAY, null, 'personal', {}, [
        { key: 'priority', direction: 'asc' },
        { key: 'assignee', direction },
      ])).slice(0, 2)).toEqual(['Theirs', 'Own']);
    }
  });

  /** The groups are the spine; a sort orders rows inside them and never across. */
  it('leaves the groups exactly where they were', async () => {
    const db = await mineWorld();

    const plain = (await myTasks(db, TODAY)).groups.map((group) => group.key);
    const sorted = (await myTasks(db, TODAY, null, 'all', {}, 'title')).groups.map((group) => group.key);

    expect(sorted).toEqual(plain);
  });

  /**
   * ⚠️ NEITHER THE WORKSPACE CHIP NOR THE SCOPE, EVER — `MineScreen::
   * filtersClearHref`'s own rule (~1420-1508): Clear touches the FILTERS
   * only, so the number on its button must count only what Clear would
   * undo. A count that included the scope or the workspace would put a "1"
   * on the button for somebody who has only ever picked a chip, and pressing
   * Clear would then silently undo a choice it says nothing about.
   */
  it('counts what is on, and nothing when nothing is', async () => {
    const db = await mineWorld();

    expect((await myTasks(db, TODAY)).narrowed).toBe(0);
    expect((await myTasks(db, TODAY, null, 'assigned')).narrowed).toBe(0);
    expect((await myTasks(db, TODAY, GALA, 'assigned', { priority: 'high' })).narrowed).toBe(1);
  });

  /**
   * ⚠️ ABSENT/FALSE IS HEAD'S OWN DEFAULT — a card done today still draws.
   * `hideDone: true` is the one that narrows further, dropping it regardless
   * of due date; that is the phone's own opt-out, never this default.
   */
  it('shows a card finished today by default; hideDone drops it', async () => {
    const db = await mineWorld();

    await db.run(
      'update tasks set completed_at = ?, due_date = ? where tenant_id = ? and id = ?',
      ['2026-09-05T08:00:00+00:00', TODAY, GALA, 1]
    );

    const plain = titles(await myTasks(db, TODAY, null, 'all'));

    expect(plain).toContain('Own');

    const hidden = titles(await myTasks(db, TODAY, null, 'all', { hideDone: true }));

    expect(hidden).not.toContain('Own');
    expect((await myTasks(db, TODAY, null, 'all')).open).toBe(plain.length - 1);
    expect((await myTasks(db, TODAY, null, 'all', { hideDone: true })).narrowed).toBe(1);
    expect((await myTasks(db, TODAY, null, 'all')).narrowed).toBe(0);
  });
});

/**
 * ⚠️ ITS OWN FIXTURE, LIKE `mineWorld()` ABOVE — `fill()`'s own links carry
 * no `section_id` at all, and every other test in this file reads that
 * fixture. Sections are the one fact `group: 'section'` needs that nothing
 * else in this file has ever had to set up.
 */
async function sectionWorld(extra: Partial<Applicable> = {}): Promise<Db> {
  const db = await freshDb();

  await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
  await applyPull(db, GALA, page({
    ...extra,
    personalSpaceId: MINE_GALA,
    spaces: [
      space({ id: MINE_GALA, name: 'My tasks' }),
      space({ id: SHARED_GALA, name: 'Programme', visibility: 'team' }),
    ],
    sections: [
      { id: 1, space_id: MINE_GALA, name: 'Doing', rank: 'a', is_done_section: false, updated_at: null },
      { id: 2, space_id: MINE_GALA, name: 'Later', rank: 'b', is_done_section: false, updated_at: null },
    ],
    tasks: [
      task({ id: 1, space_id: MINE_GALA, title: 'Doing A', priority: 'low', due_date: TODAY }),
      task({ id: 2, space_id: MINE_GALA, title: 'Doing B', priority: 'urgent', due_date: TODAY }),
      task({ id: 3, space_id: MINE_GALA, title: 'Unsectioned', priority: 'medium' }),
      task({ id: 4, space_id: MINE_GALA, title: 'Done today', completed_at: '2026-09-05T08:00:00+00:00' }),
      task({ id: 6, space_id: SHARED_GALA, title: 'Elsewhere', assigned_to: ME }),
    ],
    links: [
      link({ task_id: 1, space_id: MINE_GALA, section_id: 1 }),
      link({ task_id: 2, space_id: MINE_GALA, section_id: 1 }),
      link({ task_id: 3, space_id: MINE_GALA, section_id: null }),
      link({ task_id: 4, space_id: MINE_GALA, section_id: 1 }),
      link({ task_id: 6, space_id: SHARED_GALA }),
    ],
  }));
  await rememberPeople(db, GALA, [{ id: ME, name: 'Owner', initials: 'O' }]);
  await rememberMe(db, { id: ME, name: 'Owner', initials: 'O' });

  return db;
}

describe('section grouping', () => {
  it('draws No section first, then every real section in rank order, empty ones included, then Assigned to me', async () => {
    const db = await sectionWorld();
    const view = await myTasks(db, TODAY, null, 'all', {}, 'when', 'section');

    expect(view.group).toBe('section');
    // `MineWire::listGroupsBySection()`'s own order.
    expect(view.groups.map((g) => g.label)).toEqual(['No section', 'Doing', 'Later', 'Assigned to me']);
    // 'Later' has no task at all and is STILL drawn — the web board's own rule.
    expect(view.groups.find((g) => g.label === 'Later')?.cards).toEqual([]);
  });

  it('draws the personal board\'s No section even when no task sits there, as the web does', async () => {
    const db = await sectionWorld();

    // No unsectioned task on the reader's own board this time.
    await db.run('update links set section_id = 1 where tenant_id = ? and task_id = 3', [GALA]);

    const view = await myTasks(db, TODAY, null, 'all', {}, 'when', 'section');

    expect(view.groups[0]).toMatchObject({ label: 'No section', cards: [] });
  });

  it('puts a task assigned elsewhere, never on the personal board, under Assigned to me', async () => {
    const db = await sectionWorld();
    const view = await myTasks(db, TODAY, null, 'all', {}, 'when', 'section');
    const assigned = view.groups.find((g) => g.label === 'Assigned to me');

    expect(assigned?.cards.map((c) => c.title)).toEqual(['Elsewhere']);
  });

  it('sorts INSIDE each section, the group itself untouched', async () => {
    const db = await sectionWorld();
    // ⚠️ `hideDone: true` — HEAD's own default now shows 'Done today' too
    // (it is due today), which this test is not about; the dedicated test
    // below covers that default on its own.
    const view = await myTasks(db, TODAY, null, 'all', { hideDone: true }, 'priority', 'section');
    const doing = view.groups.find((g) => g.label === 'Doing');

    // Strongest priority first, same rule `orderBy('priority')` gives every
    // other group in this file.
    expect(doing?.cards.map((c) => c.title)).toEqual(['Doing B', 'Doing A']);
  });

  it('keeps a completed card in its section by default, and hideDone drops it', async () => {
    const db = await sectionWorld();
    const shown = await myTasks(db, TODAY, null, 'all', {}, 'when', 'section');

    expect(shown.groups.find((g) => g.label === 'Doing')?.cards.map((c) => c.title))
      .toContain('Done today');

    const hidden = await myTasks(db, TODAY, null, 'all', { hideDone: true }, 'when', 'section');

    expect(hidden.groups.find((g) => g.label === 'Doing')?.cards.map((c) => c.title))
      .not.toContain('Done today');
  });
});

/**
 * B1b: the reader's own placement (`mine_links`) wins over the board's section,
 * as the web's `Task::scopeWithPlaceOn()` reads it — for a row on the personal
 * board. A team-board task placed in a personal section stays "Assigned to me"
 * (the web groups sections over its own-board rows only).
 */
describe('section grouping reads the reader\'s placement first', () => {
  it('moves a board row into its placed section, and a placement in No section overrides the board', async () => {
    const db = await sectionWorld({
      mineLinks: [
        { tenant_id: GALA, task_id: 3, section_id: 2, rank: 'a' },
        { tenant_id: GALA, task_id: 1, section_id: null, rank: 'a' },
      ],
    });
    const view = await myTasks(db, TODAY, null, 'all', {}, 'when', 'section');
    const titles = (label: string) => view.groups.find((g) => g.label === label)?.cards.map((c) => c.title);

    expect(titles('Later')).toEqual(['Unsectioned']);
    expect(titles('No section')).toEqual(['Doing A']);
    expect(view.taskSections.find((row) => row.id === 3)).toMatchObject({ sectionId: 2, onBoard: true });
  });

  it('keeps a team-board task placed in a personal section under "Assigned to me", as the web does, with its placement on the row', async () => {
    const placed = await myTasks(await sectionWorld({
      mineLinks: [{ tenant_id: GALA, task_id: 6, section_id: 1, rank: 'a' }],
    }), TODAY, null, 'all', {}, 'when', 'section');

    expect(placed.groups.find((g) => g.label === 'Doing')?.cards.map((c) => c.title)).not.toContain('Elsewhere');
    expect(placed.groups.find((g) => g.label === 'Assigned to me')?.cards.map((c) => c.title)).toEqual(['Elsewhere']);
    // The section chip still reads the placement.
    expect(placed.taskSections.find((row) => row.id === 6)).toMatchObject({ sectionId: 1, onBoard: false });

    const unplaced = await myTasks(await sectionWorld({
      mineLinks: [{ tenant_id: GALA, task_id: 6, section_id: null, rank: 'a' }],
    }), TODAY, null, 'all', {}, 'when', 'section');

    expect(unplaced.groups.find((g) => g.label === 'Assigned to me')?.cards.map((c) => c.title)).toEqual(['Elsewhere']);
  });

  it('keeps the personal board\'s sections and a placed team task\'s placement under another workspace\'s filter', async () => {
    // The personal board lives in Gala; a Studio task is placed in its "Later".
    const db = await sectionWorld({
      mineLinks: [{ tenant_id: STUDIO, task_id: 60, section_id: 2, rank: 'a' }],
    });
    await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }, { id: STUDIO, name: 'Studio', is_default: false }]);
    await applyPull(db, STUDIO, page({
      personalSpaceId: null,
      spaces: [space({ id: SHARED_STUDIO, name: 'Studio', visibility: 'team' })],
      tasks: [task({ id: 60, space_id: SHARED_STUDIO, title: 'Studio work', assigned_to: ME })],
      links: [link({ task_id: 60, space_id: SHARED_STUDIO })],
    }));

    const view = await myTasks(db, TODAY, STUDIO, 'all', {}, 'when', 'section');

    expect(view.personalBoard).toEqual({ tenantId: GALA, spaceId: MINE_GALA });
    expect(view.sections.map((one) => one.name)).toEqual(['Doing', 'Later']);
    expect(view.taskSections.find((row) => row.id === 60)).toMatchObject({ sectionId: 2, onBoard: false });
    expect(view.groups.find((g) => g.label === 'Assigned to me')?.cards.map((c) => c.title)).toEqual(['Studio work']);
  });

  it('reports each section\'s done flag and the reader\'s own labels per task', async () => {
    const db = await sectionWorld({
      labels: [{ id: 9, space_id: MINE_GALA, name: 'Focus', color: '#00aa00' }],
      mineLabels: [{ tenant_id: GALA, task_id: 6, label_id: 9 }],
    });
    const view = await myTasks(db, TODAY, null, 'all', {}, 'when', 'date', 'asc', true);

    expect(view.sections.map((one) => one.isDone)).toEqual([false, false]);
    expect(view.mineLabels).toEqual([{ tenantId: GALA, id: 6, labels: [{ id: 9, name: 'Focus', color: '#00aa00' }] }]);
  });
});

describe('section lanes hold only what the server files there (`MineWire::listGroups()`, c3751fd3)', () => {
  it('draws a placed task in a section only when it is listed, top-level, on the personal board', async () => {
    const db = await sectionWorld();
    await applyPull(db, GALA, page({
      cursor: 'c9',
      personalSpaceId: MINE_GALA,
      spaces: [space({ id: MINE_GALA, name: 'My tasks' }), space({ id: SHARED_GALA, name: 'Programme', visibility: 'team' })],
      sections: [
        { id: 1, space_id: MINE_GALA, name: 'Doing', rank: 'a', is_done_section: false, updated_at: null },
        { id: 2, space_id: MINE_GALA, name: 'Later', rank: 'b', is_done_section: false, updated_at: null },
      ],
      tasks: [
        task({ id: 1, space_id: MINE_GALA, title: 'Doing A', priority: 'low', due_date: TODAY }),
        task({ id: 6, space_id: SHARED_GALA, title: 'Elsewhere', assigned_to: ME }),
        task({ id: 7, space_id: MINE_GALA, title: 'Sub listed', parent_task_id: 6, assigned_to: ME }),
        task({ id: 8, space_id: MINE_GALA, title: 'Unlisted', assigned_to: ME }),
      ],
      links: [
        link({ task_id: 1, space_id: MINE_GALA, section_id: 1 }),
        link({ task_id: 6, space_id: SHARED_GALA }),
        link({ task_id: 7, space_id: MINE_GALA, section_id: 2 }),
        link({ task_id: 8, space_id: MINE_GALA, section_id: 2, is_listed: false }),
      ],
      mineLinks: [
        { tenant_id: GALA, task_id: 6, section_id: 2, rank: 'a' },
        { tenant_id: GALA, task_id: 7, section_id: 2, rank: 'a' },
        { tenant_id: GALA, task_id: 8, section_id: 2, rank: 'a' },
      ],
    }));
    const view = await myTasks(db, TODAY, null, 'all', {}, [], 'section', 'asc', true);

    expect(view.groups.map((g) => [g.label, g.cards.map((c) => c.title)])).toEqual([
      ['No section', []], ['Doing', ['Doing A']], ['Later', []], ['Assigned to me', ['Elsewhere', 'Sub listed', 'Unlisted']],
    ]);
  });
});

describe('sub-tasks, as the web list draws them', () => {
  const tree = (db: Db, scope: MineScope = 'all', narrow = {}) =>
    myTasks(db, TODAY, null, scope, narrow, 'title', 'date', 'asc', false, true);
  const top = (view: Awaited<ReturnType<typeof tree>>): string[] =>
    view.groups.flatMap((group) => group.cards).map((card) => card.title).sort();

  /** Two grandchildren under Child (4): one done, one open. */
  async function withGrandchildren(db: Db): Promise<void> {
    await applyPull(db, GALA, page({
      cursor: 'c3', reset: false, personalSpaceId: MINE_GALA, spaces: [], links: galaLinks(),
      tasks: [
        task({ id: 9, space_id: MINE_GALA, title: 'Grand done', parent_task_id: 4, completed_at: '2026-09-04T09:00:00+00:00' }),
        task({ id: 10, space_id: MINE_GALA, title: 'Grand open', parent_task_id: 4 }),
      ],
    }));
  }

  it('folds a sub-task assigned to the reader under its drawn parent, once', async () => {
    const view = await tree(await mineWorld());

    expect(top(view)).not.toContain('MyChild');
    expect(view.children[`${GALA}:1`].map((card) => card.title)).toEqual(['Child', 'MyChild']);
    expect(view.promotedFrom).toEqual({});
  });

  it('leaves the phone’s list alone when no tree is asked for', async () => {
    const view = await myTasks(await mineWorld(), TODAY, null, 'all');

    expect(top(view)).toContain('MyChild');
    expect(view.children).toEqual({});
  });

  it('promotes a sub-task whose parent is not on the list, naming the parent', async () => {
    const view = await tree(await mineWorld(), 'assigned');

    expect(top(view)).toContain('MyChild');
    expect(view.promotedFrom[`${GALA}:5`]).toEqual({ id: 1, title: 'Own' });
    expect(view.children[`${GALA}:5`]).toBeUndefined();
  });

  it('counts a child’s own children, filtered like the rest', async () => {
    const db = await mineWorld();
    await withGrandchildren(db);

    expect((await tree(db)).nested[`${GALA}:4`]).toEqual({ done: 1, total: 2 });
    // Grandchildren are counted, never drawn as children of the top row.
    expect((await tree(db)).children[`${GALA}:1`].map((card) => card.title)).toEqual(['Child', 'MyChild']);
    expect((await tree(db, 'all', { hideDone: true })).nested[`${GALA}:4`]).toEqual({ done: 0, total: 1 });
  });

  it('narrows the branches with the list: hideDone drops a finished child', async () => {
    const db = await mineWorld();
    await completeTask(db, GALA, 4);

    expect((await tree(db)).children[`${GALA}:1`].map((card) => card.title)).toEqual(['Child', 'MyChild']);
    expect((await tree(db, 'all', { hideDone: true })).children[`${GALA}:1`].map((card) => card.title)).toEqual(['MyChild']);
  });
});

describe('sub-tasks: order, totals and promotion by a filter', () => {
  const tree = (db: Db, narrow = {}, direction: 'asc' | 'desc' = 'asc') =>
    myTasks(db, TODAY, null, 'all', narrow, 'title', 'date', direction, false, true);

  /** Re-sends task 5 (MyChild) with `over`, and adds `extra` — the whole link set, as every pull does. */
  async function repull(db: Db, over: Partial<TaskRow>, extra: TaskRow[] = []): Promise<void> {
    await applyPull(db, GALA, page({
      cursor: 'c3', reset: false, personalSpaceId: MINE_GALA, spaces: [],
      links: [...galaLinks(), ...extra.map((row) => link({ task_id: row.id, space_id: MINE_GALA }))],
      tasks: [task({ id: 5, space_id: MINE_GALA, title: 'MyChild', parent_task_id: 1, assigned_to: ME, ...over }), ...extra],
    }));
  }

  it('orders a branch by the list’s sort, not by id', async () => {
    const db = await mineWorld();
    // Id 20 sorts FIRST by title and last by id.
    await repull(db, {}, [task({ id: 20, space_id: MINE_GALA, title: 'Aardvark', parent_task_id: 1 })]);

    expect((await tree(db)).children[`${GALA}:1`].map((card) => card.id)).toEqual([20, 4, 5]);
    expect((await tree(db, {}, 'desc')).children[`${GALA}:1`].map((card) => card.id)).toEqual([5, 4, 20]);
  });

  it('leaves a folded child out of open, count and every group', async () => {
    const db = await mineWorld();
    const flat = await myTasks(db, TODAY, null, 'all', {}, 'title', 'date', 'asc');
    const view = await tree(db);
    const drawn = view.groups.flatMap((group) => group.cards);

    expect(flat.groups.flatMap((group) => group.cards).map((card) => card.id)).toContain(5);
    expect(drawn.map((card) => card.id)).not.toContain(5);
    expect(view.count).toBe(flat.count - 1);
    expect(view.open).toBe(flat.open - 1);
    expect(drawn).toHaveLength(view.count);
  });

  it('promotes a sub-task whose parent a filter dropped, and draws no branch under the dropped one', async () => {
    const db = await mineWorld();
    await repull(db, { priority: 'high' });
    const view = await tree(db, { priority: 'high' });

    expect(view.groups.flatMap((group) => group.cards).map((card) => card.id)).toEqual([5]);
    expect(view.promotedFrom[`${GALA}:5`]).toEqual({ id: 1, title: 'Own' });
    expect(view.children).toEqual({});
  });
});

/** A hand-built card for the pure half — `shapeMyTasks`. */
function bare(over: Partial<Card> & { id: number }): Card {
  return {
    tenantId: GALA, title: `Task ${over.id}`, type: 'task', priority: 'medium', dueDate: null, dueTime: null,
    durationMinutes: null, completedAt: null, updatedAt: null, parentTaskId: null, spaceId: MINE_GALA, spaceName: 'Mine',
    workspaceName: null, pending: false, local: false, done: false, late: false, when: null, labels: [],
    assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0,
    ...over,
  };
}

const ids = (cards: Card[], around: Partial<Parameters<typeof shapeMyTasks>[2]>): number[] =>
  shapeMyTasks(cards, TODAY, { filter: null, workspaces: [], held: 0, group: 'space', ...around }).groups.flatMap((g) => g.cards.map((c) => c.id));

describe('manual order and the web\'s tie-breaks (`TaskSort::compare()`)', () => {
  const places = { [`${GALA}:3`]: 'b', [`${GALA}:1`]: 'c', [`${GALA}:4`]: '' };

  it('an empty stack is manual: placed by rank (unranked first), unplaced last, then the id — never the deadline', () => {
    const cards = [bare({ id: 1, dueDate: TODAY }), bare({ id: 2, dueDate: '2026-09-01' }), bare({ id: 3 }), bare({ id: 4 }), bare({ id: 5 })];

    expect(ids(cards, { sort: [], places })).toEqual([4, 3, 1, 2, 5]);
  });

  it('after the stack: the deadline when the stack did not name it, date only, then the place, then the id', () => {
    const cards = [
      bare({ id: 1, priority: 'high', dueDate: TODAY, dueTime: '18:00' }),
      bare({ id: 2, priority: 'high', dueDate: '2026-09-04' }),
      bare({ id: 3, priority: 'high', dueDate: TODAY, dueTime: '09:00' }),
      bare({ id: 5, priority: 'high', dueDate: TODAY }),
      bare({ id: 4, priority: 'urgent' }),
    ];

    // Same day: the time does not count (`dueKey`), the place does, then the id.
    expect(ids(cards, { sort: [{ key: 'priority', direction: 'asc' }], places })).toEqual([4, 2, 3, 1, 5]);
  });

  it('a stack naming the deadline asks it once, in its own direction, and still falls to the place', () => {
    const cards = [bare({ id: 1, dueDate: TODAY }), bare({ id: 3, dueDate: TODAY }), bare({ id: 2, dueDate: '2026-09-09' }), bare({ id: 6 })];

    expect(ids(cards, { sort: [{ key: 'when', direction: 'desc' }], places })).toEqual([2, 3, 1, 6]);
  });

  it('reads the reader\'s placement over the personal board\'s rank, and a task on neither as unplaced', async () => {
    const db = await mineWorld();
    await db.run('update links set rank = ? where tenant_id = ? and task_id = 1', ['m', GALA]);
    await db.run('update links set rank = ? where tenant_id = ? and task_id = 2', ['n', GALA]);
    await db.run(`insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 2, null, '0')`, [GALA]);

    // One bucket (every card is medium), so the order is the whole list's.
    const view = await myTasks(db, TODAY, GALA, 'all', {}, [], 'priority');
    const order = view.groups.flatMap((g) => g.cards.map((c) => c.title));

    expect(order[0]).toBe('Both');
    expect(order.indexOf('Theirs')).toBeLessThan(order.indexOf('Own'));
    expect(order.at(-1)).toBe('Elsewhere');
  });
});

describe('the web\'s /mine filter windows (`TaskDateWindow`)', () => {
  const shaped = (cards: Card[], narrow: MineNarrow): number[] => ids(cards, { narrow, sort: [] });
  const due = [
    bare({ id: 1, dueDate: '2026-09-04' }), bare({ id: 2, dueDate: TODAY }), bare({ id: 3, dueDate: '2026-09-11' }),
    bare({ id: 4, dueDate: '2026-09-12' }), bare({ id: 5, dueDate: '2026-10-04' }), bare({ id: 6, dueDate: '2026-10-05' }), bare({ id: 7 }),
  ];

  it('the deadline looks forward: 7 and 30 days counting today, overdue, dated, undated', () => {
    expect(shaped(due, { due: 'overdue' })).toEqual([1]);
    expect(shaped(due, { due: 'today' })).toEqual([2]);
    expect(shaped(due, { due: 'week' })).toEqual([2, 3]);
    expect(shaped(due, { due: 'month' })).toEqual([2, 3, 4, 5]);
    expect(shaped(due, { due: 'set' })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shaped(due, { due: 'none' })).toEqual([7]);
  });

  it('a finished or changed stamp looks back, on the local day', () => {
    const at = (day: string): string => new Date(`${day}T12:00:00`).toISOString();
    const cards = [
      bare({ id: 1, done: true, completedAt: at(TODAY), updatedAt: at('2026-08-01') }),
      bare({ id: 2, done: true, completedAt: at('2026-08-30'), updatedAt: at('2026-08-30') }),
      bare({ id: 3, done: true, completedAt: at('2026-08-06'), updatedAt: at(TODAY) }),
      bare({ id: 4, updatedAt: null }),
    ];

    expect(shaped(cards, { completed: 'today' })).toEqual([1]);
    expect(shaped(cards, { completed: 'week' })).toEqual([1, 2]);
    expect(shaped(cards, { completed: 'month' })).toEqual([1, 2]);
    expect(shaped(cards, { completed: 'set' })).toEqual([1, 2, 3]);
    expect(shaped(cards, { completed: 'none' })).toEqual([4]);
    expect(shaped(cards, { modified: 'today' })).toEqual([3]);
    expect(shaped(cards, { modified: 'month' })).toEqual([2, 3]);
  });

  it('"Unlabelled" is the sentinel label id, and every window counts as one filter', () => {
    const cards = [bare({ id: 1, labels: [{ id: 9, name: 'Bug', color: null }] }), bare({ id: 2 })];

    expect(shaped(cards, { labelId: UNASSIGNED })).toEqual([2]);
    expect(shaped(cards, { labelId: 9 })).toEqual([1]);
    expect(shapeMyTasks(cards, TODAY, { filter: null, workspaces: [], held: 0, narrow: { due: 'none', modified: 'week', completed: 'set' } }).narrowed).toBe(3);
  });
});

describe('B4d/B5 review: branch order and the space filter', () => {
  it('orders a branch by the personal board\'s link rank alone, never the reader\'s placement — `descendantsOf()`', async () => {
    const db = await mineWorld();
    await db.run('update links set rank = ? where tenant_id = ? and task_id = 4', ['b', GALA]);
    await db.run('update links set rank = ? where tenant_id = ? and task_id = 5', ['c', GALA]);
    await db.run(`insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 5, null, '0')`, [GALA]);

    const view = await myTasks(db, TODAY, null, 'all', {}, [], 'date', 'asc', false, true);

    expect(view.children[`${GALA}:1`].map((card) => card.title)).toEqual(['Child', 'MyChild']);
  });

  it('does not keep a card for its home board when its link there is unlisted — `SpaceFilters`', async () => {
    const db = await mineWorld();
    await db.run('update links set is_listed = 0 where tenant_id = ? and task_id = 6 and space_id = ?', [GALA, SHARED_GALA]);

    const view = await myTasks(db, TODAY, null, 'all', { spaceId: SHARED_GALA });

    expect(view.groups.flatMap((g) => g.cards.map((c) => c.title))).not.toContain('Elsewhere');
  });

  /**
   * Adversarial review finding 1: `myTasks()`'s own trailing `clock` option,
   * threaded through `cardsWhere` and on into `toCard` — My tasks' rows must
   * not be stuck at 24h.
   */
  it('draws a card’s own `when` at 12h when the reader’s clock option says so', async () => {
    const db = await mineWorld();
    await db.run('update tasks set due_time = ? where tenant_id = ? and id = 1', ['14:00', GALA]);

    const cardOf = (view: Awaited<ReturnType<typeof myTasks>>) =>
      view.groups.flatMap((g) => g.cards).find((c) => c.title === 'Own');

    const at24h = await myTasks(db, TODAY, null, 'all', {}, 'when', 'date', 'asc', false, false, false, false, null, '24h');
    const at12h = await myTasks(db, TODAY, null, 'all', {}, 'when', 'date', 'asc', false, false, false, false, null, '12h');

    expect(cardOf(at24h)?.when).toContain('14:00');
    expect(cardOf(at12h)?.when).toContain('2:00 PM');
  });
});

describe('pins and holds', () => {
  const flag = (db: Db, taskId: number, set: string, tenant = GALA) =>
    db.run(`insert into mine_flags (tenant_id, task_id, ${set.split('=')[0]}) values (?, ?, ${set.split('=')[1]})`, [tenant, taskId]);
  const drawn = async (db: Db, narrow: MineNarrow = {}, today = TODAY): Promise<string[]> =>
    (await myTasks(db, today, null, 'all', narrow)).groups.flatMap((g) => g.cards.map((c) => c.title)).sort();

  it('hides a parked task and a snooze past today, and brings the snooze back on its day', async () => {
    const db = await mineWorld();
    await flag(db, 1, 'parked=1');
    await flag(db, 2, "snoozed_until='2026-09-06'");

    expect(await drawn(db)).not.toContain('Own');
    expect(await drawn(db)).not.toContain('Both');
    expect(await drawn(db)).toContain('Theirs');
    expect(await drawn(db, {}, '2026-09-06')).toContain('Both');
    expect(await drawn(db, {}, '2026-09-06')).not.toContain('Own');
    // Another workspace's task 1 is a different task.
    await db.run('delete from mine_flags');
    await flag(db, 12, 'parked=1', STUDIO);
    expect((await drawn(db)).filter((title) => title.endsWith('twelve'))).toEqual(['Gala twelve']);
  });

  it('`held=only` draws just the held ones, and `pinned=only` just the pinned', async () => {
    const db = await mineWorld();
    await flag(db, 1, 'parked=1');
    await flag(db, 2, "snoozed_until='2026-09-06'");
    await flag(db, 3, "pinned_at='2026-09-04T10:00:00Z'");

    expect(await drawn(db, { held: true })).toEqual(['Both', 'Own']);
    expect(await drawn(db, { pinned: true })).toEqual(['Theirs']);
    expect(await drawn(db, { held: true }, '2026-09-06')).toEqual(['Own']);
  });

  it('`pinned=only` reaches a pin that is off the plate, as the list\'s band does', async () => {
    const db = await mineWorld();
    const plate = await db.all<{ id: number }>(`select t.id from tasks t where ${mineWhere(ME, 'all', TODAY, 'hide').sql}`, mineWhere(ME, 'all', TODAY, 'hide').params);
    const off = (await db.all<{ id: number; title: string }>('select id, title from tasks where tenant_id = ? order by id', [GALA])).find((t) => !plate.some((p) => p.id === t.id));

    expect(off).toBeDefined();
    await flag(db, off!.id, "pinned_at='2026-09-04T10:00:00Z'");
    expect(await drawn(db, { pinned: true })).toEqual([off!.title]);
  });

  it('mineWhere hides held work for every caller unless asked to show it', async () => {
    const db = await mineWorld();
    await flag(db, 6, 'parked=1');
    const ids = async (held: 'hide' | 'only' | 'show') => {
      const where = mineWhere(ME, 'assigned', TODAY, held);

      return (await db.all<{ id: number }>(`select t.id from tasks t where ${where.sql} order by t.id`, where.params)).map((r) => r.id);
    };

    expect(await ids('hide')).toEqual([2, 5]);
    expect(await ids('only')).toEqual([6]);
    expect(await ids('show')).toEqual([2, 5, 6]);
  });

  it('`assignee=others` is assigned and not to the reader; the held and pinned flags survive a saved view', async () => {
    const db = await mineWorld();
    const state = readViewState('assignee=others&pinned=only&held=only', ME);

    expect(state.narrow).toMatchObject({ notAssigneeId: ME, pinned: true, held: true, assigneeId: null });
    expect(writeViewState({ ...state, sort: 'when' }, ME)).toBe('assignee=others&held=only&pinned=only&sort=due');
    expect(await drawn(db, { notAssigneeId: ME })).toEqual(['Theirs']);
    expect(readViewState('assignee=me', ME).narrow.notAssigneeId).toBeNull();
  });
});
