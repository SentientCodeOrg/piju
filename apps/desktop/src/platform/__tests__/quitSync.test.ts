import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshDb } from '@piju/core/store/node';
import { append } from '@piju/core/store/queue';
import { applyPull } from '@piju/core/store/store';
import { recorded } from '@piju/core/wire/__tests__/fixtures';
import type { SyncPage } from '@piju/core/wire/types';
import { idleSyncState, reviewState, type DesktopSyncState } from '../../sync/status';
import { forgetQuitSync, pressQuitNow, readQuitSync } from '../../chrome/quitSyncStore';
import { registerQuitSync } from '../quitSync';
import { quit } from '../quit';

const first = recorded.syncFirst.body as SyncPage;

let invoked: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (command: string) => { invoked.push(command); } }));

let shown: string[] = [];
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  show: async () => { shown.push('show'); },
  unminimize: async () => { shown.push('unminimize'); },
  setFocus: async () => { shown.push('focus'); },
}) }));

async function seeded() {
  const db = await freshDb();
  await applyPull(db, 1, first);
  return db;
}

/** A controllable `DesktopSyncCoordinator` stand-in — only what `quitSync.ts` reads. */
function fakeCoordinator(initial: DesktopSyncState = idleSyncState()) {
  let state = initial;
  const listeners = new Set<(next: DesktopSyncState) => void>();
  return {
    coordinator: {
      get state() { return state; },
      subscribe: (listener: (next: DesktopSyncState) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      refresh: vi.fn(async () => undefined),
    },
    push(next: DesktopSyncState) { state = next; listeners.forEach(listener => listener(next)); },
  };
}

async function tick(times = 5) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

afterEach(() => {
  invoked = [];
  shown = [];
  forgetQuitSync();
  vi.useRealTimers();
});

describe('quitSync', () => {
  it('exits at once with an empty queue — no modal', async () => {
    const db = await seeded();
    const { coordinator } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => true);

    await quit();

    expect(invoked).toEqual(['app_exit']);
    expect(readQuitSync()).toBeNull();
    expect(coordinator.refresh).not.toHaveBeenCalled();
    unregister();
  });

  it('exits at once offline, even with a held queue', async () => {
    const db = await seeded();
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' } });
    const { coordinator } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => false);

    await quit();

    expect(invoked).toEqual(['app_exit']);
    expect(readQuitSync()).toBeNull();
    unregister();
  });

  it('shows the modal for a pending queue, kicks a sync, and exits once it drains', async () => {
    const db = await seeded();
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' } });
    const { coordinator, push } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => true);

    const quitting = quit();
    await vi.waitFor(() => expect(shown).toContain('focus'));

    expect(readQuitSync()).toEqual({ remaining: 1, stuck: false });
    expect(coordinator.refresh).toHaveBeenCalledTimes(1);
    expect(invoked).toEqual([]);

    // The coordinator's own retry sent it: the queue is empty, and the next
    // settled state is what this file re-reads the depth against.
    await db.run('delete from queue');
    push(idleSyncState());
    await quitting;

    expect(invoked).toEqual(['app_exit']);
    expect(readQuitSync()).toBeNull();
    unregister();
  });

  it('switches to the stuck message when a sync attempt settles with the queue still held, and waits for "Quit now"', async () => {
    const db = await seeded();
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' } });
    const { coordinator, push } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => true);

    const quitting = quit();
    await tick(10);
    expect(readQuitSync()).toEqual({ remaining: 1, stuck: false });

    push(reviewState([]));
    await tick(10);
    expect(readQuitSync()).toEqual({ remaining: 1, stuck: true });
    expect(invoked).toEqual([]);

    pressQuitNow();
    await quitting;

    expect(invoked).toEqual(['app_exit']);
    expect(readQuitSync()).toBeNull();
    unregister();
  });

  it('"Quit now" exits immediately without waiting for the queue', async () => {
    const db = await seeded();
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' } });
    const { coordinator } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => true);

    const quitting = quit();
    await tick(10);
    expect(readQuitSync()).not.toBeNull();

    pressQuitNow();
    await quitting;

    expect(invoked).toEqual(['app_exit']);
    // The row itself is untouched — "Quit now" ends the wait, it does not pretend the queue sent.
    expect(await db.all('select * from queue')).toHaveLength(1);
    unregister();
  });

  it('caps the wait and exits even if the queue never drains', async () => {
    vi.useFakeTimers();
    const db = await seeded();
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' } });
    const { coordinator } = fakeCoordinator();
    const unregister = registerQuitSync(db, coordinator, () => true);

    const quitting = quit();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20_000);
    await quitting;

    expect(invoked).toEqual(['app_exit']);
    expect(readQuitSync()).toBeNull();
    unregister();
  });
});
