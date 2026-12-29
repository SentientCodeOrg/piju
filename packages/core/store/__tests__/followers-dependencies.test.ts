/**
 * Followers and "waiting for" on this device — 2s of
 * `dev-docs/2026-09-23-desktop-screens-parity.md`: `followers` from each
 * workspace's pull (whole set, absent = untouched), `task.follow`,
 * `task.followers` and `task.depend` drawn locally with the server's refusals,
 * replayed over a pull, following adoption — and the drawer's reads.
 */

import { describe, expect, it } from 'vitest';

import { adopt } from '../apply';
import {
  assignTask, completeTask, createTask, dependOn, editComment, editTask, followTask, sayOnTask, setTaskFollower,
} from '../../actions/write';
import { drawer } from '../../view/drawer';
import { pull } from '../../wire/pull';
import type { LinkRow, SpaceRow, SyncPage, TaskRow } from '../../wire/types';
import type { Db } from '../db';
import { freshDb } from '../node';
import { applyPull, forgetWorkspace, rememberMe, type Applicable } from '../store';

const HOME = 1;
const BOARD = 10;
const OTHER = 11;
const ME = 7;
const MARTA = 8;
const LUCA = 9;
const TODAY = '2026-09-23';

const space = (id: number): SpaceRow => ({
  id, name: `B${id}`, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: BOARD, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null, ...over,
});
const link = (taskId: number, spaceId = BOARD): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [space(BOARD), space(OTHER)], sections: [],
  // 1, 2, 3 on BOARD; 4 alone on OTHER; 5 assigned to Marta.
  tasks: [task(1), task(2), task(3), task(4, { space_id: OTHER }), task(5, { assigned_to: MARTA })],
  links: [link(1), link(2), link(3), link(4, OTHER), link(5)], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function world(): Promise<Db> {
  const db = await freshDb();

  await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
  await db.run(
    "insert into people (tenant_id, id, name, initials) values (?,?,?,?), (?,?,?,?), (?,?,?,?)",
    [HOME, ME, 'Me', 'ME', HOME, MARTA, 'Marta Rossi', 'MR', HOME, LUCA, 'Luca Bianchi', 'LB']
  );
  await applyPull(db, HOME, page({
    followers: [{ task_id: 1, user_id: ME }, { task_id: 5, user_id: MARTA }],
    dependencies: [],
  }));

  return db;
}

const followers = async (db: Db, taskId: number): Promise<number[]> =>
  (await db.all<{ user_id: number }>('select user_id from followers where task_id = ? order by rowid', [taskId])).map((r) => r.user_id);
const deps = async (db: Db): Promise<[number, number, number][]> =>
  (await db.all<{ blocked_task_id: number; blocker_task_id: number; blocker_open: number }>(
    'select blocked_task_id, blocker_task_id, blocker_open from dependencies order by rowid'
  )).map((d) => [d.blocked_task_id, d.blocker_task_id, d.blocker_open]);

describe('followers from the feed', () => {
  it('fills the set, replaces it whole, leaves it alone when absent, and forgets it with the workspace', async () => {
    const db = await world();

    expect(await followers(db, 1)).toEqual([ME]);

    await applyPull(db, HOME, page({ followers: [{ task_id: 2, user_id: LUCA }] }));
    expect(await followers(db, 1)).toEqual([]);
    expect(await followers(db, 2)).toEqual([LUCA]);

    await applyPull(db, HOME, page({}));
    expect(await followers(db, 2)).toEqual([LUCA]);

    await forgetWorkspace(db, HOME);
    expect(await followers(db, 2)).toEqual([]);
  });

  it('carries the key through a paged pull from its last page, and leaves it undefined when absent', async () => {
    const body: Partial<SyncPage> = {
      cursor: 'x', reset: true, more: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] },
      followers: [{ task_id: 1, user_id: ME }],
    };

    expect((await pull(async () => ({ status: 200, headers: {}, body }), { tenantId: HOME })).followers)
      .toEqual([{ task_id: 1, user_id: ME }]);

    delete body.followers;
    expect((await pull(async () => ({ status: 200, headers: {}, body }), { tenantId: HOME })).followers).toBeUndefined();
  });
});

describe('task.follow and task.followers on this device', () => {
  it('follows and unfollows the reader, and the drawer says so', async () => {
    const db = await world();

    await followTask(db, HOME, 2, true);
    expect(await followers(db, 2)).toEqual([ME]);
    expect((await drawer(db, HOME, 2, TODAY))?.following).toBe(true);
    // The comment composer's "will be notified" line reads these two.
    expect(await drawer(db, HOME, 2, TODAY)).toMatchObject({ followerIds: [ME], me: ME });

    await followTask(db, HOME, 2, false);
    expect(await followers(db, 2)).toEqual([]);
    expect((await drawer(db, HOME, 2, TODAY))?.following).toBe(false);
  });

  it('collapses the reader\'s own follows into the last, never two people into one', async () => {
    const db = await world();

    await followTask(db, HOME, 2, true);
    await followTask(db, HOME, 2, false);
    await setTaskFollower(db, HOME, 2, MARTA, true);
    await setTaskFollower(db, HOME, 2, LUCA, true);

    expect((await db.all<{ type: string; args: string }>('select type, args from queue order by seq')).map((q) => [q.type, JSON.parse(q.args)]))
      .toEqual([
        ['task.follow', { task_id: 2, on: false }],
        ['task.followers', { task_id: 2, admin_id: MARTA, on: true }],
        ['task.followers', { task_id: 2, admin_id: LUCA, on: true }],
      ]);
  });

  it('puts people on and takes them off, and the drawer lists the assignee first, then followers, once each', async () => {
    const db = await world();

    await setTaskFollower(db, HOME, 5, LUCA, true);
    await setTaskFollower(db, HOME, 5, ME, true);

    expect((await drawer(db, HOME, 5, TODAY))?.people).toEqual([
      { id: MARTA, name: 'Marta Rossi', initials: 'MR', avatar: null, assignee: true },
      { id: LUCA, name: 'Luca Bianchi', initials: 'LB', avatar: null, assignee: false },
      { id: ME, name: 'Me', initials: 'ME', avatar: null, assignee: false },
    ]);

    await setTaskFollower(db, HOME, 5, LUCA, false);
    expect(await followers(db, 5)).toEqual([MARTA, ME]);
  });

  it('keeps the assignee on when somebody else takes them off — removeFollower()\'s refusal', async () => {
    const db = await world();

    await setTaskFollower(db, HOME, 5, MARTA, false);
    expect(await followers(db, 5)).toEqual([MARTA]);
  });

  it('follows as the server does on create, assign and comment', async () => {
    const db = await world();

    const made = await createTask(db, HOME, {
      spaceId: BOARD, title: 'New', due_date: null, due_time: null, duration_minutes: null, priority: null,
    });
    await assignTask(db, HOME, 3, LUCA);
    await sayOnTask(db, HOME, 4, 'On it');

    expect(await followers(db, made.mintedLocalId!)).toEqual([ME]);
    expect(await followers(db, 3)).toEqual([LUCA]);
    expect(await followers(db, 4)).toEqual([ME]);
  });

  it('survives a pull that replaces the set, until the server answers it', async () => {
    const db = await world();

    await setTaskFollower(db, HOME, 2, LUCA, true);
    await applyPull(db, HOME, page({ followers: [] }));

    expect(await followers(db, 2)).toEqual([LUCA]);
  });
});

describe('task.depend on this device', () => {
  it('links, is idempotent, cuts, and the drawer draws both directions', async () => {
    const db = await world();

    await dependOn(db, HOME, 1, 2, true);
    await dependOn(db, HOME, 1, 2, true);
    expect(await deps(db)).toEqual([[1, 2, 1]]);

    const waiting = await drawer(db, HOME, 1, TODAY);
    expect(waiting?.waitingFor).toEqual([{ id: 2, title: 'T2', done: false }]);
    expect((await drawer(db, HOME, 2, TODAY))?.waitingOnThis).toEqual([{ id: 1, title: 'T1', done: false }]);

    await dependOn(db, HOME, 1, 2, false);
    expect(await deps(db)).toEqual([]);
  });

  it('draws nothing for a refusal: itself, a ring (through a chain), no shared board, a task this store lacks', async () => {
    const db = await world();

    await dependOn(db, HOME, 1, 2, true);
    await dependOn(db, HOME, 2, 3, true);

    await dependOn(db, HOME, 3, 1, true); // 3 → 1 → 2 → 3
    await dependOn(db, HOME, 1, 1, true);
    await dependOn(db, HOME, 1, 4, true); // 4 is on OTHER alone
    await dependOn(db, HOME, 1, 999, true);

    expect(await deps(db)).toEqual([[1, 2, 1], [2, 3, 1]]);
  });

  it('shares a board through a link as well as a home', async () => {
    const db = await world();

    await applyPull(db, HOME, page({ links: [link(1), link(2), link(3), link(4, OTHER), link(4, BOARD), link(5)] }));
    await dependOn(db, HOME, 1, 4, true);

    expect(await deps(db)).toEqual([[1, 4, 1]]);
  });

  it('refuses a link past the cap at either end', async () => {
    const db = await world();

    for (let id = 100; id < 150; id += 1) {
      await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,1)', [HOME, id, 1]);
    }

    await dependOn(db, HOME, 1, 2, true);
    expect((await deps(db)).some(([blocked, blocker]) => blocked === 1 && blocker === 2)).toBe(false);
  });

  it('marks a blocker finished or open again as it is completed or reopened here', async () => {
    const db = await world();

    await dependOn(db, HOME, 1, 2, true);
    await completeTask(db, HOME, 2);

    expect(await deps(db)).toEqual([[1, 2, 0]]);
  });

  it('survives a pull that replaces the set, until the server answers it', async () => {
    const db = await world();

    await dependOn(db, HOME, 1, 2, true);
    await applyPull(db, HOME, page({ dependencies: [] }));

    expect(await deps(db)).toEqual([[1, 2, 1]]);
  });
});

describe('an adopted task keeps its followers and dependencies', () => {
  it('moves the rows and re-aims queued args at the server id, at either end', async () => {
    const db = await world();

    const made = await createTask(db, HOME, {
      spaceId: BOARD, title: 'New', due_date: null, due_time: null, duration_minutes: null, priority: null,
    });
    const localId = made.mintedLocalId!;

    await dependOn(db, HOME, 1, localId, true);
    await dependOn(db, HOME, localId, 2, true);
    await setTaskFollower(db, HOME, localId, LUCA, true);

    await adopt(db, HOME, localId, 900);

    expect(await deps(db)).toEqual([[1, 900, 1], [900, 2, 1]]);
    expect(await followers(db, 900)).toEqual([ME, LUCA]);
    expect(await followers(db, localId)).toEqual([]);

    const queued = (await db.all<{ type: string; args: string }>('select type, args from queue order by seq'))
      .filter((q) => q.type !== 'task.create')
      .map((q) => JSON.parse(q.args));
    expect(queued).toEqual([
      { task_id: 1, blocker_task_id: 900, on: true },
      { task_id: 900, blocker_task_id: 2, on: true },
      { task_id: 900, admin_id: LUCA, on: true },
    ]);
  });
});

describe('a mention follows the task on this device — `TaskMentions`/`followNamed()`, mirrored', () => {
  it('follows a comment\'s mention, only the ones the local directory knows', async () => {
    const db = await world();

    await sayOnTask(db, HOME, 1, `Loop in <@${MARTA}> and <@42> please`);

    // ME from saying it at all, MARTA from the mention; 42 is nobody this device has ever heard of.
    expect(await followers(db, 1)).toEqual([ME, MARTA]);
  });

  it('leaves a mention inside a code span alone, exactly as the server\'s `outsideCode()` does', async () => {
    const db = await world();

    await sayOnTask(db, HOME, 1, `See \`<@${MARTA}>\` for the syntax`);

    expect(await followers(db, 1)).toEqual([ME]);
  });

  it('follows a mention only when it is fresh on an edit, not one already sitting in the sentence', async () => {
    const db = await world();
    const said = await sayOnTask(db, HOME, 1, `Loop in <@${MARTA}>`);
    const commentId = -said.seq;

    await editComment(db, HOME, commentId, `Loop in <@${MARTA}>, typo fixed`);
    expect(await followers(db, 1)).toEqual([ME, MARTA]);

    await editComment(db, HOME, commentId, `Loop in <@${MARTA}> and <@${LUCA}>`);
    expect(await followers(db, 1)).toEqual([ME, MARTA, LUCA]);
  });

  it('follows a description\'s fresh mention on task.update, and only when description is among the edits', async () => {
    const db = await world();

    await editTask(db, HOME, 2, { title: 'Retitled' });
    expect(await followers(db, 2)).toEqual([]);

    await editTask(db, HOME, 2, { description: `cc <@${MARTA}>` });
    expect(await followers(db, 2)).toEqual([MARTA]);

    // The same name sitting in the sentence again is not news.
    await editTask(db, HOME, 2, { description: `cc <@${MARTA}> — updated` });
    expect(await followers(db, 2)).toEqual([MARTA]);
  });
});

describe('a personal note on this device — `TaskCommentService::create()`\'s skips, mirrored', () => {
  it('queues the flag, draws the line as personal, and follows nobody — not its author, not who it names', async () => {
    const db = await world();
    const said = await sayOnTask(db, HOME, 1, `For me only, <@${MARTA}>`, undefined, undefined, [], true);

    expect(JSON.parse((await db.get<{ args: string }>('select args from queue where seq = ?', [said.seq]))!.args))
      .toMatchObject({ task_id: 1, personal: true });
    expect((await drawer(db, HOME, 1, TODAY))?.comments.map((one) => ({ id: one.id, personal: one.personal })))
      .toEqual([{ id: -said.seq, personal: true }]);
    expect(await followers(db, 1)).toEqual([ME]); // ME was already following task 1 from the pull; nobody was ADDED

    // An ordinary comment names Marta in; a personal edit must not.
    await sayOnTask(db, HOME, 2, 'Plain');
    expect(await followers(db, 2)).toEqual([ME]);
    const note = await sayOnTask(db, HOME, 3, 'Mine', undefined, undefined, [], true);
    expect(await followers(db, 3)).toEqual([]);
    await editComment(db, HOME, -note.seq, `Mine, with <@${LUCA}>`);
    expect(await followers(db, 3)).toEqual([]);
  });

  it('sends no flag for an ordinary comment', async () => {
    const db = await world();
    const said = await sayOnTask(db, HOME, 1, 'Hello');

    expect(JSON.parse((await db.get<{ args: string }>('select args from queue where seq = ?', [said.seq]))!.args)).not.toHaveProperty('personal');
  });

  it('keeps the server\'s flag from the pull through the store to the drawer line', async () => {
    const db = await world();

    await applyPull(db, HOME, page({
      comments: [
        { id: 50, task_id: 1, user_id: ME, body: 'Note', created_at: '2026-09-23T08:00:00+00:00', edited_at: null, personal: true },
        { id: 51, task_id: 1, user_id: MARTA, body: 'Plain', created_at: '2026-09-23T09:00:00+00:00', edited_at: null },
      ],
    }));

    expect((await drawer(db, HOME, 1, TODAY))?.comments.map((one) => [one.id, one.personal])).toEqual([[50, true], [51, false]]);
  });
});
