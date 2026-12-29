import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(async (..._args: unknown[]) => undefined), listener: null as ((urls: string[]) => void) | null, current: vi.fn(async (): Promise<string[] | null> => null) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true }));
vi.mock('@tauri-apps/plugin-deep-link', () => ({
  getCurrent: native.current,
  onOpenUrl: async (handler: (urls: string[]) => void) => { native.listener = handler; return () => { native.listener = null; }; },
}));

import { freshDb } from '@piju/core/store/node';
import type { Db } from '@piju/core/store/db';
import { itemLink, listenItemLinks, parseItemLink } from '../itemLinks';
import { forgetSpotlight, setSpotlightOn, spotlightItems, syncSpotlight } from '../spotlight';

async function db(): Promise<Db> {
  const made = await freshDb();
  await made.run(`insert into spaces (tenant_id, id, name, visibility) values (1, 5, 'Launch', 'private')`);
  await made.run(`insert into notes (tenant_id, id, space_id, title, body, rank, updated_at) values (1, 10, 5, 'Plan', '# Heading\n<b>bold</b> **text**', 'a', '2026-10-01 10:00:00')`);
  await made.run(`insert into tasks (tenant_id, id, space_id, title, description, type, priority, updated_at) values (1, 20, 5, 'Ship it', 'the description', 'task', 'none', '2026-10-02 10:00:00')`);
  await made.run(`insert into tasks (tenant_id, id, space_id, title, type, priority, completed_at, updated_at) values (1, 21, 5, 'Done one', 'task', 'none', '2026-10-01', '2026-10-03 10:00:00')`);
  // Offline creates: no link could name them for long.
  await made.run(`insert into tasks (tenant_id, id, space_id, title, type, priority, updated_at) values (1, -3, 5, 'Offline task', 'task', 'none', '2026-10-04 10:00:00')`);
  await made.run(`insert into notes (tenant_id, id, space_id, title, rank, updated_at) values (1, -4, 5, 'Offline note', 'b', '2026-10-04 10:00:00')`);
  return made;
}

const updates = () => native.invoke.mock.calls.filter(([name]) => name === 'spotlight_update').map(([, args]) => args as { items: { id: string }[]; removed: string[]; reset: boolean });

beforeEach(() => { native.invoke.mockClear(); setSpotlightOn(true); });

describe('item links', () => {
  it('round-trips a note and a task, and refuses everything else', () => {
    expect(itemLink('note', 3, 14, 'account-1')).toBe('piju://note/3/14?p=account-1');
    expect(parseItemLink('piju://note/3/14?p=account-1')).toEqual({ kind: 'note', tenantId: 3, id: 14 });
    expect(parseItemLink('piju://task/3/15')).toEqual({ kind: 'task', tenantId: 3, id: 15 });
    for (const bad of ['piju://auth?code=x', 'piju://note/3', 'piju://note/x/1', 'piju-dev://note/3/14', 'https://piju.app/note/3/14']) {
      expect(parseItemLink(bad)).toBeNull();
    }
  });

  it('opens each link heard, and the launch link once — not again when the listener already had it, nor on a later mount', async () => {
    const opened: unknown[] = [];
    native.current.mockImplementation(async () => { native.listener?.(['piju://task/1/20']); return ['piju://task/1/20']; });
    const stop = await listenItemLinks(link => opened.push(link));
    native.listener?.(['piju://note/1/10', 'piju://auth?code=x']);
    native.listener?.(['piju://note/1/10']);
    expect(opened).toEqual([{ kind: 'task', tenantId: 1, id: 20 }, { kind: 'note', tenantId: 1, id: 10 }, { kind: 'note', tenantId: 1, id: 10 }]);
    stop();
    opened.length = 0;
    await listenItemLinks(link => opened.push(link));
    expect(opened).toEqual([]);
  });
});

describe('spotlight', () => {
  it('indexes notes and open tasks with a plain snippet and the space, never a done task nor an offline create', async () => {
    const items = await spotlightItems(await db(), 'account-1');
    expect(items).toEqual([
      { id: 'piju://task/1/20?p=account-1', title: 'Ship it', snippet: 'the description', container: 'Launch' },
      { id: 'piju://note/1/10?p=account-1', title: 'Plan', snippet: 'Heading bold text', container: null },
    ]);
  });

  it('replaces the domain first, then sends only the difference, and forgets a signed-out profile', async () => {
    const store = await db();
    await syncSpotlight(store, 'p1');
    expect(updates()).toEqual([expect.objectContaining({ domain: 'profile:p1', reset: true, removed: [] })]);
    expect(updates()[0].items).toHaveLength(2);

    await syncSpotlight(store, 'p1');
    expect(updates()).toHaveLength(1);

    await store.run(`update notes set title = 'Plan B'`);
    await store.run(`update tasks set completed_at = '2026-10-02' where id = 20`);
    await syncSpotlight(store, 'p1');
    expect(updates()[1]).toEqual(expect.objectContaining({ reset: false, removed: ['piju://task/1/20?p=p1'] }));
    expect(updates()[1].items.map(item => item.id)).toEqual(['piju://note/1/10?p=p1']);

    // A refused send is not marked: the next revision sends it again.
    native.invoke.mockRejectedValueOnce('Spotlight did not answer');
    await store.run(`update notes set title = 'Plan C'`);
    await expect(syncSpotlight(store, 'p1')).rejects.toBe('Spotlight did not answer');
    await syncSpotlight(store, 'p1');
    expect(updates()[3].items.map(item => item.id)).toEqual(['piju://note/1/10?p=p1']);

    forgetSpotlight('p1');
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledWith('spotlight_clear', { domain: 'profile:p1' }));
    await syncSpotlight(store, 'p1');
    expect(updates()[4]).toEqual(expect.objectContaining({ reset: true }));
  });

  it('off clears everything and sends nothing until on again', async () => {
    const store = await db();
    setSpotlightOn(false);
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledWith('spotlight_clear', { domain: null }));
    await syncSpotlight(store, 'p2');
    expect(updates()).toEqual([]);
    setSpotlightOn(true);
    await syncSpotlight(store, 'p2');
    expect(updates()).toEqual([expect.objectContaining({ reset: true })]);
  });
});
