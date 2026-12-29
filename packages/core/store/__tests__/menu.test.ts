import { describe, expect, it } from 'vitest';
import type { CommentRow, SyncPage, WireResponse } from '../../wire/types';
import { pull } from '../../wire/pull';
import { readBatch } from '../../wire/results';
import syncWithReactions from '../../wire/fixtures/api/sync-with-reactions.json';
import commandsReact from '../../wire/fixtures/api/commands-react.json';
import commandsLinkSpace from '../../wire/fixtures/api/commands-link-space.json';
import commandsNeedsConfirm from '../../wire/fixtures/api/commands-unlink-needs-confirm.json';
import { applyPull, rememberMe, rememberPeople, type Applicable } from '../store';
import { COLLAPSIBLE, append, buried, claim, entries, settle } from '../queue';
import { forgetDepartedTask } from '../apply';
import {
  changeItBack, completeTask, convertType, deleteTask, linkSpace, reactToComment, removeAnyway, sayOnTask,
  setHomeSpace, unlinkSpace,
} from '../../actions/write';
import { deletePreview, drawer, linkTargets } from '../../view/drawer';
import { syncScreen } from '../../view/sync';
import { EMOJI } from '../../prose/emoji';
import { freshDb } from '../node';

const TODAY = '2026-09-22';
const response = (recorded: { status: number; headers: unknown; body: unknown }): WireResponse => ({
  status: recorded.status,
  headers: Array.isArray(recorded.headers) ? {} : (recorded.headers as Record<string, string>),
  body: recorded.body,
});
const recordedPage = syncWithReactions.body as unknown as SyncPage;

const walk = (over: Partial<Applicable> = {}): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

const space = (id: number, name: string, archived: string | null = null) => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private',
  archived_at: archived, updated_at: null,
});

const task = (id: number, spaceId: number, parent: number | null = null) => ({
  id, space_id: spaceId, parent_task_id: parent, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: '2026-09-01', due_date: null, due_time: null,
  duration_minutes: null, reminder_offset_minutes: null, priority: 'medium', completed_at: null, updated_at: null,
});

const link = (taskId: number, spaceId: number, home: boolean, listed = true) => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank: 'a', is_home: home, is_listed: listed,
});

async function reactionsOf(db: Awaited<ReturnType<typeof freshDb>>, id: number): Promise<unknown> {
  const row = await db.get<{ reactions: string | null }>('select reactions from comments where id = ?', [id]);

  return row?.reactions === null || row === null ? null : JSON.parse(row.reactions);
}

describe('the recorded fixtures', () => {
  it('parse: the feed carries reactions and roles, the batches read as the queue expects', async () => {
    const walked = await pull(async () => response(syncWithReactions), { tenantId: 1 });

    expect(walked.comments[0].reactions).toEqual([{ user_id: 1, emoji: '👍' }, { user_id: 2, emoji: '❤️' }]);
    expect(walked.spaceRoles).toEqual([{ space_id: 1, role: 'owner' }]);

    expect(readBatch(response(commandsReact)).verdict).toBe('applied');
    expect(readBatch(response(commandsLinkSpace)).verdict).toBe('applied');

    const refused = readBatch(response(commandsNeedsConfirm));

    expect(refused.verdict).toBe('refused');
    expect(refused.refusal?.error).toMatchObject({ code: 'needs_confirm', http_status: 409, space_id: 2 });
  });
});

describe('reactions', () => {
  it('replaying a queued reaction after a pull that does not carry it shows it exactly once', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 1, name: 'Me', initials: 'ME' });
    await applyPull(db, 1, walk({ ...recordedPage, spaceRoles: recordedPage.space_roles }));
    await reactToComment(db, 1, 1, '👏', true);

    const mine = { user_id: 1, emoji: '👏' };

    expect(await reactionsOf(db, 1)).toEqual([...recordedPage.comments[0].reactions!, mine]);

    // The next pull still has not heard of it; replay lays it back once.
    await applyPull(db, 1, walk({ comments: recordedPage.comments }));
    expect(await reactionsOf(db, 1)).toEqual([...recordedPage.comments[0].reactions!, mine]);

    // And once the server has it, the replay adds nothing.
    const landed: CommentRow = { ...recordedPage.comments[0], reactions: [...recordedPage.comments[0].reactions!, mine] };

    await applyPull(db, 1, walk({ comments: [landed] }));
    expect(await reactionsOf(db, 1)).toEqual(landed.reactions);
  });

  it('withdraws only the reader\'s own, and a reaction on an unsent comment waits for it', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 1, name: 'Me', initials: 'ME' });
    await applyPull(db, 1, walk({ ...recordedPage }));
    await reactToComment(db, 1, 1, '👍', false);

    expect(await reactionsOf(db, 1)).toEqual([{ user_id: 2, emoji: '❤️' }]);

    await append(db, { tenantId: 1, type: 'comment.create', args: { task_id: 1, body: 'hi' } });

    const local = (await entries(db, 1)).find((one) => one.type === 'comment.create')!;

    await reactToComment(db, 1, -local.seq, '🎉', true);

    expect(await reactionsOf(db, -local.seq)).toEqual([{ user_id: 1, emoji: '🎉' }]);

    // The create is in the batch; the reaction naming its local id is cut behind it.
    const claimed = await claim(db, { tenantId: 1 });

    expect(claimed?.commands.map((one) => one.type)).toEqual(['comment.react', 'comment.create']);
  });

  it('starts a line written here with [] only where the server is known to send reactions', async () => {
    const db = await freshDb();
    const one = walk({ spaces: [space(1, 'Home')], tasks: [task(10, 1)], links: [link(10, 1, true)] });
    const local = async () => (await db.get<{ reactions: string | null }>(
      'select reactions from comments where id < 0 order by id limit 1'
    ))?.reactions;

    await applyPull(db, 1, one);
    await sayOnTask(db, 1, 10, 'old server');
    expect(await local()).toBeNull();

    await applyPull(db, 1, { ...one, spaceRoles: [{ space_id: 1, role: 'editor' }] });
    await sayOnTask(db, 1, 10, 'new server');
    expect(await local()).toBe('[]');
  });

  it('stays null from an old server, never []', async () => {
    const db = await freshDb();
    const old = { ...recordedPage.comments[0] };

    delete old.reactions;
    await rememberMe(db, { id: 1, name: 'Me', initials: 'ME' });
    await applyPull(db, 1, walk({ ...recordedPage, comments: [old] }));
    await reactToComment(db, 1, 1, '👏', true);

    expect(await reactionsOf(db, 1)).toBeNull();
    expect((await drawer(db, 1, 1, TODAY))?.comments[0].reactions).toBeNull();
  });

  it('groups them in the drawer, names from people, mine marked', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 1, name: 'Me', initials: 'ME' });
    await rememberPeople(db, 1, [{ id: 1, name: 'Me', initials: 'ME' }, { id: 2, name: 'Pia', initials: 'PI' }]);
    await applyPull(db, 1, walk({ ...recordedPage }));

    expect((await drawer(db, 1, 1, TODAY))?.comments[0].reactions).toEqual([
      { emoji: '👍', count: 1, mine: true, who: ['Me'], more: 0 },
      { emoji: '❤️', count: 1, mine: false, who: ['Pia'], more: 0 },
    ]);
  });
});

describe('the drawer\'s permission facts', () => {
  const board = walk({
    spaces: [space(1, 'Home'), space(2, 'Linked'), space(3, 'Free'), space(4, 'Old', '2026-01-01'), space(5, 'Viewer')],
    tasks: [task(10, 1), task(11, 1, 10)],
    links: [link(10, 1, true), link(10, 2, false), link(11, 1, true), link(11, 3, false, false)],
  });

  it('are null while the server has never sent space_roles', async () => {
    const db = await freshDb();

    await applyPull(db, 1, board);

    const shaped = await drawer(db, 1, 10, TODAY);

    expect(shaped).toMatchObject({ canEdit: null, canComment: null });
    expect(await linkTargets(db, 1, 10)).toBeNull();
  });

  it('take the strongest role over the home and every link', async () => {
    const db = await freshDb();

    await applyPull(db, 1, { ...board, spaceRoles: [
      { space_id: 1, role: 'viewer' }, { space_id: 2, role: 'editor' }, { space_id: 3, role: 'owner' },
      { space_id: 4, role: 'owner' }, { space_id: 5, role: 'viewer' },
    ] });

    expect(await drawer(db, 1, 10, TODAY)).toMatchObject({
      canEdit: true, canComment: true,
      links: [
        { spaceId: 1, name: 'Home', isHome: true, isListed: true },
        { spaceId: 2, name: 'Linked', isHome: false, isListed: true },
      ],
    });

    // Not archived, editor or better, not already listed — an inherited row is still offered.
    expect((await linkTargets(db, 1, 10))?.map((one) => one.spaceId)).toEqual([3]);
    expect((await linkTargets(db, 1, 11))?.map((one) => one.spaceId)).toEqual([3, 2]);

    await applyPull(db, 1, { ...board, spaceRoles: [{ space_id: 1, role: 'commenter' }, { space_id: 2, role: 'viewer' }] });
    expect(await drawer(db, 1, 10, TODAY)).toMatchObject({ canEdit: false, canComment: true });
  });
});

describe('the menu\'s queued verbs', () => {
  const tree = walk({
    spaces: [space(1, 'Home'), space(2, 'Other')],
    tasks: [task(10, 1), task(11, 1, 10), task(12, 1, 11), task(13, 1, 10)],
    links: [link(10, 1, true), link(11, 1, true, false), link(12, 1, true, false), link(13, 1, true, false), link(13, 2, false)],
  });

  it('links the subtree unlisted unless asked, unlinks it all, and survives replay', async () => {
    const db = await freshDb();

    await applyPull(db, 1, tree);
    await linkSpace(db, 1, 10, 2, { includeSubtasks: false });

    const on2 = async () => db.all('select task_id, is_listed from links where space_id = 2 order by task_id');

    // 13 was already listed on 2 and stays so: listing only ever goes up.
    expect(await on2()).toEqual([
      { task_id: 10, is_listed: 1 }, { task_id: 11, is_listed: 0 }, { task_id: 12, is_listed: 0 }, { task_id: 13, is_listed: 1 },
    ]);

    await applyPull(db, 1, tree);
    expect(await on2()).toHaveLength(4);

    await unlinkSpace(db, 1, 10, 2);
    expect(await on2()).toEqual([]);

    // Never the home board: the server refuses it.
    await unlinkSpace(db, 1, 10, 1);
    expect(await db.all('select task_id from links where space_id = 1 and task_id = 10')).toHaveLength(1);
  });

  it('never folds two links, and does fold two conversions', async () => {
    expect(COLLAPSIBLE['task.link_space']).toBe(false);
    expect(COLLAPSIBLE['task.unlink_space']).toBe(false);
    expect(COLLAPSIBLE['task.type']).toBe(true);
    expect(COLLAPSIBLE['task.set_home_space']).toBe(true);

    const db = await freshDb();

    await applyPull(db, 1, tree);
    await linkSpace(db, 1, 10, 2);
    await linkSpace(db, 1, 10, 3);
    await convertType(db, 1, 10, 'approval');
    await convertType(db, 1, 10, 'milestone');

    expect((await entries(db, 1)).map((one) => one.type)).toEqual(['task.link_space', 'task.link_space', 'task.type']);
    expect(await db.get('select type, start_date from tasks where id = 10')).toEqual({ type: 'milestone', start_date: null });
  });

  it('moves the home onto a board the task is already on, and nowhere else', async () => {
    const db = await freshDb();

    await applyPull(db, 1, tree);
    await setHomeSpace(db, 1, 13, 2);

    expect(await db.get('select space_id from tasks where id = 13')).toEqual({ space_id: 2 });
    expect(await db.all('select space_id, is_home from links where task_id = 13 order by space_id')).toEqual([
      { space_id: 1, is_home: 0 }, { space_id: 2, is_home: 1 },
    ]);

    await setHomeSpace(db, 1, 10, 2);
    expect(await db.get('select space_id from tasks where id = 10')).toEqual({ space_id: 1 });

    // An inherited (unlisted) row cannot become the home either.
    await applyPull(db, 1, { ...tree, links: [...tree.links, link(11, 2, false, false)] });
    await setHomeSpace(db, 1, 11, 2);
    expect(await db.get('select space_id from tasks where id = 11')).toEqual({ space_id: 1 });
  });

  it('never unlinks the last board a task is a card on', async () => {
    const db = await freshDb();

    // 13's home row on 1 is unlisted; 2 is the only board it is a card on.
    await applyPull(db, 1, tree);
    await unlinkSpace(db, 1, 13, 2);

    expect(await db.all('select space_id from links where task_id = 13 order by space_id')).toEqual([
      { space_id: 1 }, { space_id: 2 },
    ]);
  });

  it('previews a delete: 13 is listed elsewhere and kept, 11 and 12 go', async () => {
    const db = await freshDb();

    await applyPull(db, 1, tree);

    expect(await deletePreview(db, 1, 10)).toEqual({ subtasks: 2, kept: [13], asked: [11], subtree: [11, 12] });

    await deleteTask(db, 1, 10);

    // The kept one survives lifted to the top, as the server reparents it.
    expect(await db.all('select id, parent_task_id from tasks order by id')).toEqual([{ id: 13, parent_task_id: null }]);
    expect((await entries(db, 1))[0].args).toEqual({ task_id: 10 });
  });

  it('promotes the asked children instead, when told to', async () => {
    const db = await freshDb();

    await applyPull(db, 1, tree);
    await deleteTask(db, 1, 10, undefined, 'promote');

    expect(await db.all('select id, parent_task_id from tasks order by id')).toEqual([
      { id: 11, parent_task_id: null }, { id: 12, parent_task_id: 11 }, { id: 13, parent_task_id: null },
    ]);
    expect(await db.get('select is_listed from links where task_id = 11 and space_id = 1')).toEqual({ is_listed: 1 });
    expect((await entries(db, 1))[0].args).toEqual({ task_id: 10, subtasks: 'promote' });
  });

  it('forgets a transferred task and its subtree', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 1, name: 'Me', initials: 'ME' });
    await applyPull(db, 1, { ...tree, tasks: [...tree.tasks, task(20, 1)], links: [...tree.links, link(20, 1, true)], comments: [{
      id: 5, task_id: 12, user_id: 1, body: 'on a descendant', created_at: null, edited_at: null, reactions: [],
    }] });
    await completeTask(db, 1, 12);
    await reactToComment(db, 1, 5, '👍', true);
    await completeTask(db, 1, 20);
    await forgetDepartedTask(db, 1, 10);

    expect(await db.all('select id from tasks')).toEqual([{ id: 20 }]);
    expect(await db.all('select task_id from links')).toEqual([{ task_id: 20 }]);
    // The descendant's writes are buried, not sent to a workspace that no longer has them.
    expect((await entries(db, 1)).map((one) => one.args)).toEqual([{ task_id: 20 }]);
    expect((await buried(db)).map((one) => [one.type, one.reason])).toEqual([
      ['task.complete', 'orphaned'], ['comment.react', 'orphaned'],
    ]);
  });
});

describe('an unlink that would strand somebody', () => {
  it('reaches the Inbox as a question, and removeAnyway resends it confirmed', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      spaces: [space(1, 'Home'), space(2, 'Other')],
      tasks: [task(10, 1)],
      links: [link(10, 1, true), link(10, 2, false)],
    }));
    await unlinkSpace(db, 1, 10, 2);

    const claimed = await claim(db, { tenantId: 1 });

    expect(claimed?.commands[0].id).toBe('c1');
    await settle(db, claimed!, readBatch(response(commandsNeedsConfirm)));

    const view = await syncScreen(db, TODAY);

    expect(view.lost).toEqual([]);
    expect(view.news).toHaveLength(1);
    expect(view.news[0]).toMatchObject({ taskId: 10, confirm: { spaceId: 2, atRisk: [{ id: 3, name: 'Pia' }] } });

    const dead = (await buried(db))[0];

    // "Change it back" would only earn the same 409: it refuses, and keeps the row.
    expect(await changeItBack(db, dead.id)).toBeNull();
    expect(await buried(db)).toHaveLength(1);

    expect(await removeAnyway(db, dead.id)).not.toBeNull();
    expect(await buried(db)).toEqual([]);
    expect((await entries(db, 1)).map((one) => one.args)).toEqual([{ task_id: 10, space_id: 2, confirm: true }]);
  });
});

describe('removeAnyway', () => {
  it('answers only a needs_confirm unlink', async () => {
    const db = await freshDb();

    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, http_status, at)
       values (1, 1, 'task.unlink_space', '{"task_id":10,"space_id":2}', 10, 'refused', 'rule_violation', 422, 0)`
    );

    expect(await removeAnyway(db, (await buried(db))[0].id)).toBeNull();
    expect(await entries(db, 1)).toEqual([]);
    expect(await buried(db)).toHaveLength(1);
  });
});

describe('the emoji list', () => {
  it('offers each face once', () => {
    expect(new Set(EMOJI).size).toBe(EMOJI.length);
  });
});
