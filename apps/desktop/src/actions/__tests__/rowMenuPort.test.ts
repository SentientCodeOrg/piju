import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import type { WireRequest } from '@piju/core/wire/types';
import { cardsWhere } from '@piju/core/view/cards';
import { completeTask } from '@piju/core/actions/write';
import { createRowPort } from '../rowMenuPort';
import { ME, PARENT, SOLO, LOOKED_AT, TODAY, WS, rowMenuWorld } from '../../views/__tests__/rowMenuWorld';

const opened: Db[] = [];
afterEach(async () => { await Promise.all(opened.splice(0).map(db => db.close())); });

async function setup(online = true) {
  const db = await rowMenuWorld();
  opened.push(db);
  const requests: WireRequest[] = [];
  const transport = vi.fn(async (request: WireRequest) => {
    requests.push(request);
    return { status: 200, headers: {}, body: request.method === 'GET' ? { success: true, options: [{ id: 9, title: 'Hold' }] } : { success: true, task_id: 99 } };
  });
  const say = vi.fn();
  const onChanged = vi.fn();
  const port = createRowPort({ db, transport, isOnline: () => online, onChanged, say, words: { waitForSync: 'wait', saveFailed: 'failed' } });
  const card = async (id: number) => (await cardsWhere(db, 't.tenant_id = ? and t.id = ?', [WS, id], TODAY, new Set()))[0];
  return { db, port, requests, say, onChanged, card };
}

describe('facts', () => {
  it('offers the reader alone on the personal board, and the workspace — never another — on a team board', async () => {
    const { port, card } = await setup();

    expect((await port.facts(await card(SOLO))).people).toEqual([{ id: ME, name: 'Reader', initials: 'R', avatar: null }]);
    expect((await port.facts(await card(PARENT))).people).toEqual([{ id: 502, name: 'Ada', initials: 'A', avatar: null }, { id: ME, name: 'Reader', initials: 'R', avatar: null }]);
  });

  it('reads canEdit off the roles, the delete preview and the link targets', async () => {
    const { port, card } = await setup();
    const parent = await port.facts(await card(PARENT));

    expect(parent.canEdit).toBe(true);
    expect(parent.preview).toMatchObject({ subtasks: 2, asked: [3, 4] });
    expect(parent.targets.map(target => target.spaceId)).toEqual([11]);
    expect((await port.facts(await card(LOOKED_AT))).canEdit).toBe(false);
  });
});

describe('online', () => {
  it('sends the verb with its body and a fresh idempotency key, asks for a sync, and hands back the answer', async () => {
    const { port, card, requests, onChanged, say } = await setup();

    expect(await port.online(await card(PARENT), 'follow-up', {})).toMatchObject({ task_id: 99 });
    expect(await port.online(await card(PARENT), 'parent', { parent_task_id: 9, at: 'end' })).toMatchObject({ success: true });

    expect(requests.map(request => [request.method, request.path, request.body])).toEqual([
      ['POST', `/api/v1/tasks/${PARENT}/follow-up`, {}],
      ['POST', `/api/v1/tasks/${PARENT}/parent`, { parent_task_id: 9, at: 'end' }],
    ]);
    const keys = requests.map(request => request.headers?.['X-Idempotency-Key']);
    expect(keys[0]).toMatch(/^.{32}$/);
    expect(keys[0]).not.toBe(keys[1]);
    expect(onChanged).toHaveBeenCalledTimes(2);
    // Saying it is the caller's — the row menu and the drawer differ.
    expect(say).not.toHaveBeenCalled();
  });

  it('sends nothing offline, and waits while something under the task is queued', async () => {
    const offline = await setup(false);
    expect(await offline.port.online(await offline.card(PARENT), 'duplicate', {})).toBeNull();
    expect(offline.requests).toEqual([]);

    const { db, port, card, requests, say } = await setup();
    await completeTask(db, WS, 3);
    expect((await port.facts(await card(PARENT))).pending).toBe(true);
    expect(await port.online(await card(PARENT), 'duplicate', {})).toBeNull();
    expect(requests).toEqual([]);
    expect(say).toHaveBeenCalledWith('wait', 'danger');
  });

  it('lists the server\'s parents', async () => {
    const { port, card, requests } = await setup();
    expect(await port.parents(await card(SOLO))).toEqual([{ id: 9, title: 'Hold' }]);
    expect(requests[0]).toMatchObject({ method: 'GET', path: `/api/v1/tasks/${SOLO}/parent-options` });
  });
});

describe('pending — a merge\'s absorbed task', () => {
  it('holds a task that is unsent, or has writes queued under it, and clears one that has none', async () => {
    const { db, port } = await setup();

    expect(await port.pending(WS, -4)).toBe(true);
    expect(await port.pending(WS, SOLO)).toBe(false);
    await completeTask(db, WS, SOLO);
    expect(await port.pending(WS, SOLO)).toBe(true);
  });
});

describe('openChildren — the "still open" toast\'s own read', () => {
  it('lists both open direct children, unfiltered', async () => {
    const { port, card } = await setup();
    expect(await port.openChildren(await card(PARENT))).toEqual([3, 4]);
  });

  it('drops a child once it is completed, and never counts a grandchild', async () => {
    const { db, port, card } = await setup();
    await completeTask(db, WS, 4);
    expect(await port.openChildren(await card(PARENT))).toEqual([3]);
  });

  it('answers empty for a task with no sub-tasks', async () => {
    const { port, card } = await setup();
    expect(await port.openChildren(await card(SOLO))).toEqual([]);
  });
});
