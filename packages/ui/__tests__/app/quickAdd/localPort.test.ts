// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { adopt } from '@piju/core/store/apply';
import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { entries } from '@piju/core/store/queue';
import { rememberWorkspaces } from '@piju/core/store/store';

import { localQuickAddPort, type LocalQuickAddHost } from '@piju/ui/components/app/quickAdd/localPort';
import type { Board } from '@piju/ui/components/app/quickAdd/quickAddSpec';

const GALA = 1;
const STUDIO = 2;

let db: Db;
let host: LocalQuickAddHost;
let page: { spaceId: number; sectionId?: number | null; parentTaskId?: number | null; parentClientToken?: string | null } | null;

async function space(tenantId: number, id: number, name: string, personal: number | null = 0): Promise<void> {
  await db.run(
    "insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (?, ?, ?, 'team', ?)",
    [tenantId, id, name, personal]
  );
}

const board = (spaceId: number | null, id: number | string = spaceId ?? 'personal'): Board =>
  ({ id, name: 'x', spaceId, workspace: '', tenantId: null });

beforeEach(async () => {
  db = await freshDb();
  page = null;
  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: STUDIO, name: 'Studio', is_default: false },
  ]);
  await space(GALA, 5, 'Mine', 1);
  await space(GALA, 10, 'Gala board');
  await space(GALA, 11, 'Read only');
  await space(STUDIO, 20, 'Studio board');
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (1, 100, 10, 'To do', 'a', 0)");
  host = {
    db,
    random: (length) => new Uint8Array(length).map((_, index) => index + 1),
    openTask: vi.fn(),
    changed: vi.fn(),
    locale: () => 'en',
    pageBoard: () => page,
  };
});

describe('localQuickAddPort', () => {
  it('reads synced compose defaults offline and picks up later changes or a reset', async () => {
    const port = localQuickAddPort(host);
    expect((await port.loadBoards()).defaults).toBeNull();
    await db.run("insert into compose_prefs (id, due, priority, duration, chosen) values (1, 'tomorrow', 'high', 45, 1)");
    expect((await port.loadBoards()).defaults).toMatchObject({ due: 'tomorrow', priority: 'high', duration: 45 });
    await db.run('update compose_prefs set due = null, priority = null, duration = null, chosen = 0 where id = 1');
    expect((await port.loadBoards()).defaults).toMatchObject({ due: null, priority: null, duration: null });
  });

  it('offers every board of a workspace with no roles, and only writable ones where roles exist', async () => {
    await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 10, 'editor'), (1, 11, 'viewer')");

    const answer = await localQuickAddPort(host).loadBoards();

    expect(answer.personal).toEqual({ id: 5, name: 'Mine' });
    expect(answer.preferred).toBe(GALA);
    expect(answer.boards).toEqual([
      { id: 10, name: 'Gala board', workspace: 'Gala', tenant_id: GALA },
      { id: 20, name: 'Studio board', workspace: 'Studio', tenant_id: STUDIO },
    ]);
  });

  it('queues a create under a minted negative id, falling back to the page section', async () => {
    page = { spaceId: 10, sectionId: 100 };
    const port = localQuickAddPort(host);

    const made = await port.create(board(10), { title: 'Ring the caterer', due_date: '2026-09-23', client_token: 'ignored' });

    expect(made.ok).toBe(true);
    expect(Number(made.answer.task_id)).toBeLessThan(0);

    const [create] = await entries(db, GALA);

    expect(create.type).toBe('task.create');
    expect(create.args).toMatchObject({ space_id: 10, section_id: 100, title: 'Ring the caterer', due_date: '2026-09-23' });
    expect(create.args.client_token).not.toBe('ignored');

    // Not the page's board: no section is carried across.
    await port.create(board(20), { title: 'Elsewhere' });
    const [studio] = await entries(db, STUDIO);

    expect(studio.args.section_id).toBeUndefined();
  });

  it('queues the reminders of a `remind …` token on the minted id, after the create', async () => {
    const made = await localQuickAddPort(host).create(board(10), {
      title: 'Ring the caterer', due_date: '2026-09-23', reminders: [{ offset: 10 }, { at: '2026-09-23T07:00:00.000Z' }],
    });

    const rows = await entries(db, GALA);

    expect(rows.map((row) => row.type)).toEqual(['task.create', 'task.reminders']);
    expect(rows[1].args).toMatchObject({ task_id: made.answer.task_id, reminders: [{ offset: 10 }, { at: '2026-09-23T07:00:00.000Z' }] });

    await localQuickAddPort(host).create(board(10), { title: 'No reminder' });
    expect((await entries(db, GALA)).filter((row) => row.type === 'task.reminders')).toHaveLength(1);
  });

  it('reads the host\'s first day of the week, Monday when it has none', () => {
    expect(localQuickAddPort(host).weekStart!()).toBe(1);
    expect(localQuickAddPort({ ...host, weekStart: () => 7 }).weekStart!()).toBe(7);
  });

  it('suggests the reader\'s own finished tasks out of the local store', async () => {
    await db.run("insert into identity (who, id, name, initials) values (1, 7, 'Me', 'M')");
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, assigned_to, priority, completed_at) values (1, 300, 10, 'Call the dentist', 'task', 7, 'high', ?)", [new Date().toISOString()]);

    expect(await localQuickAddPort(host).suggest!('dent')).toEqual([
      { title: 'Call the dentist', spaceId: 10, priority: 'high', labelNames: [] },
    ]);
  });

  it('carries a preset parent through to the queued create (D24, Add subtask)', async () => {
    page = { spaceId: 10, parentTaskId: 900 };

    await localQuickAddPort(host).create(board(10), { title: 'Wrap the gifts' });

    const [create] = await entries(db, GALA);

    expect(create.args).toMatchObject({ parent_task_id: 900 });
  });

  it('drops the parent when the create lands on another board (D24: the server refuses a cross-space parent)', async () => {
    page = { spaceId: 10, parentTaskId: 900 };

    await localQuickAddPort(host).create(board(20), { title: 'Somewhere else' });

    const [create] = await entries(db, STUDIO);

    expect(create.args.parent_task_id).toBeUndefined();
  });

  it('files under a local parent\'s real id once a drain has renamed it', async () => {
    const port = localQuickAddPort(host);
    const parent = await port.create(board(10), { title: 'Parent' });
    const local = Number(parent.answer.task_id);
    const token = (await entries(db, GALA))[0].args.client_token as string;

    page = { spaceId: 10, parentTaskId: local, parentClientToken: token };
    await adopt(db, GALA, local, 900);
    await port.create(board(10), { title: 'Child' });

    const child = (await entries(db, GALA)).find((one) => one.args.title === 'Child')!;

    expect(child.args.parent_task_id).toBe(900);
  });

  it('reads the page board before its first await, so a later open cannot lend its parent', async () => {
    page = { spaceId: 10 };

    const made = localQuickAddPort(host).create(board(10), { title: 'Mine alone' });

    page = { spaceId: 10, parentTaskId: 900 };
    await made;

    const [create] = await entries(db, GALA);

    expect(create.args.parent_task_id).toBeUndefined();
  });

  it('carries no parent when none is preset', async () => {
    page = { spaceId: 10 };

    await localQuickAddPort(host).create(board(10), { title: 'A task of its own' });

    const [create] = await entries(db, GALA);

    expect(create.args.parent_task_id).toBeUndefined();
  });

  it('carries labels, new labels and a repeat on the queued create', async () => {
    await localQuickAddPort(host).create(board(10), {
      title: 'Water the plants',
      label_ids: [900],
      new_labels: ['garden'],
      repeat: { frequency: 'weekly', interval: 1, weekdays: '1' },
    });

    const [create] = await entries(db, GALA);

    expect(create.args).toMatchObject({
      label_ids: [900],
      new_labels: ['garden'],
      repeat: { frequency: 'weekly', interval: 1, weekdays: '1' },
    });
    expect(create.args.parsed).toBeUndefined();
  });

  it('undoes against the real id once the create has been adopted', async () => {
    const port = localQuickAddPort(host);
    const made = await port.create(board(10), { title: 'Adopted soon' });
    const local = Number(made.answer.task_id);

    await adopt(db, GALA, local, 900);
    expect(await port.undo(local)).toEqual({ ok: true, answer: { success: true } });

    const deletes = (await entries(db, GALA)).filter((one) => one.type === 'task.delete');

    expect(deletes.map((one) => one.args.task_id)).toEqual([900]);
    expect(host.changed).toHaveBeenCalled();
  });

  it('lands on the default workspace\'s first board when there is no personal one', async () => {
    await db.run('update spaces set is_personal_mine = null');

    const port = localQuickAddPort(host);
    const answer = await port.loadBoards();

    expect(answer.personal).toEqual({ id: 5, name: 'Mine' });
    expect(answer.boards?.map((one) => one.id)).toEqual([10, 11, 20]);

    await port.create(board(5, 'personal'), { title: 'From Home' });
    const [create] = await entries(db, GALA);

    expect(create.args).toMatchObject({ space_id: 5, title: 'From Home' });
  });

  it('lands on the default workspace\'s first WRITABLE board, never a viewer-only one, when there is no personal board', async () => {
    await db.run('update spaces set is_personal_mine = null');
    // Space 10 (lower id, so `captureTarget()`'s own pick) is viewer-only;
    // 11 is where this reader may actually write.
    await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 10, 'viewer'), (1, 11, 'editor')");

    const answer = await localQuickAddPort(host).loadBoards();

    expect(answer.personal).toEqual({ id: 11, name: 'Read only' });
  });

  it('lands on "no board" when every space in the default workspace is viewer-only', async () => {
    await db.run('update spaces set is_personal_mine = null');
    await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 10, 'viewer'), (1, 11, 'viewer')");

    const answer = await localQuickAddPort(host).loadBoards();

    expect(answer.personal).toEqual({ id: null, name: '' });
  });

  it('refuses a personal space that does not exist yet', async () => {
    const made = await localQuickAddPort(host).create(board(null), { title: 'Nowhere' });

    expect(made.ok).toBe(false);
    expect(await entries(db)).toEqual([]);
  });
});
