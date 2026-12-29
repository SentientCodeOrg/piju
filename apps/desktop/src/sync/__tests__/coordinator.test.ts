import { describe, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { append, entries } from '@piju/core/store/queue';
import { TransportError } from '@piju/core/wire/transport';
import type { Transport, WireRequest, WireResponse } from '@piju/core/wire/types';

import { DesktopSyncCoordinator, SYNC_STALL_MS, SyncOwnershipError } from '../coordinator';

const page = {
  cursor: 'cursor', reset: false, more: false,
  spaces: [], sections: [], tasks: [], links: [], labels: [], label_links: [], pins: [],
  notes: [], note_folders: [], attachments: [], comments: [],
  tombstones: { space: [], section: [], task: [] },
};

function server(events: string[]): { transport: Transport; rejectCommands: () => void; refuseCommands: () => void } {
  let reject = false;
  let refuse = false;

  return {
    transport: async (request: WireRequest): Promise<WireResponse> => {
      if (request.path === '/api/v1/workspaces') {
        return { status: 200, headers: {}, body: { workspaces: [{ id: 7, name: 'North', is_default: true }] } };
      }

      if (request.path === '/api/v1/tasks/commands') {
        events.push('drain');

        if (reject) {
          return { status: 401, headers: {}, body: {} };
        }

        const commands = (request.body as { commands: Array<{ id: string; type: string }> }).commands;

        if (refuse) {
          return {
            status: 200,
            headers: {},
            body: {
              results: commands.map((command) => ({
                id: command.id, type: command.type, status: 'error',
                error: { code: 'conflict', message: 'server detail stays in core', http_status: 422 },
              })),
            },
          };
        }

        return {
          status: 200,
          headers: {},
          body: { results: commands.map((command) => ({ id: command.id, type: command.type, status: 'ok', data: {} })) },
        };
      }

      if (request.path === '/api/v1/tasks/sync') {
        events.push('pull');

        return { status: 200, headers: { 'X-Tenant-Id': '7' }, body: page };
      }

      return { status: 404, headers: {}, body: {} };
    },
    rejectCommands: () => { reject = true; },
    refuseCommands: () => { refuse = true; },
  };
}

describe('DesktopSyncCoordinator', () => {
  it('holds all refreshes during installation and resumes after a deferred update', async () => {
    const db = await freshDb();
    const events: string[] = [];
    const coordinator = new DesktopSyncCoordinator({ profileId: 'update-lease', db, transport: server(events).transport, isOnline: () => true });
    await coordinator.start();
    events.splice(0);
    expect(await coordinator.installUpdate(async () => { await coordinator.refresh(); return false; })).toBe(false);
    expect(events).toEqual([]);
    await coordinator.refresh();
    expect(events).toContain('pull');
    events.splice(0);
    expect(await coordinator.installUpdate(async () => true)).toBe(true);
    await coordinator.refresh();
    expect(events).toEqual([]);
    coordinator.stop();
    await db.close();
  });
  it('drains commands before pulling and parks a dead credential', async () => {
    // Reversing the core protocol would make a returned pull stale before it
    // reaches the local store; treating 401 as offline would leave mutations
    // enabled against a credential the server has already rejected.
    const db = await freshDb();
    const events: string[] = [];
    const remote = server(events);
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'ada', db, transport: remote.transport, isOnline: () => true,
    });

    await coordinator.refresh();
    await append(db, { tenantId: 7, type: 'task.complete', args: { task_id: 1 } });
    events.splice(0);

    await coordinator.refresh();

    expect(events.filter((event) => event === 'drain' || event === 'pull')).toEqual(['drain', 'pull']);

    remote.rejectCommands();
    await append(db, { tenantId: 7, type: 'task.complete', args: { task_id: 1 } });
    await coordinator.refresh();

    expect(coordinator.state).toMatchObject({ kind: 'parked', mutationsLocked: true });
    coordinator.stop();
    await db.close();
  });

  it('park() — Settings\' refused credential — locks writes and keeps the queue and the database', async () => {
    const db = await freshDb();
    const remote = server([]);
    const coordinator = new DesktopSyncCoordinator({ profileId: 'ada', db, transport: remote.transport, isOnline: () => true });
    await coordinator.refresh();
    await append(db, { tenantId: 7, type: 'task.complete', args: { task_id: 1 } });

    coordinator.park();

    expect(coordinator.state).toMatchObject({ kind: 'parked', mutationsLocked: true });
    // Parked stays parked: a refresh does not revive it, and the queued write is still there.
    await coordinator.refresh();
    expect(coordinator.state.kind).toBe('parked');
    expect(await db.get<{ n: number }>('select count(*) as n from queue')).toMatchObject({ n: 1 });
    coordinator.stop();
    await db.close();
  });

  it('shares an in-flight refresh instead of starting a second sync', async () => {
    // Removing the shared promise would let two sync loops race the same
    // SQLite queue and issue duplicate network work for one profile.
    const db = await freshDb();
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const transport = vi.fn(async (request: WireRequest): Promise<WireResponse> => {
      if (request.path === '/api/v1/workspaces') {
        await waiting;
        return { status: 200, headers: {}, body: { workspaces: [] } };
      }

      return { status: 404, headers: {}, body: {} };
    });
    const coordinator = new DesktopSyncCoordinator({ profileId: 'grace', db, transport, isOnline: () => true });

    const first = coordinator.refresh();
    const second = coordinator.refresh();
    release?.();
    await Promise.all([first, second]);

    expect(transport.mock.calls.filter(([request]) => request.path === '/api/v1/workspaces')).toHaveLength(1);
    coordinator.stop();
    await db.close();
  });

  it('backs off only when the transport has no answer', async () => {
    // Retrying a malformed response or other decided failure can spin forever;
    // a TransportError is the one case where the request may safely be retried.
    const db = await freshDb();
    const schedule = vi.fn((_work: () => void, delay: number) => delay);
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'lin',
      db,
      transport: async () => { throw new TransportError('No route'); },
      isOnline: () => true,
      schedule,
    });

    await coordinator.refresh();

    expect(coordinator.state).toMatchObject({ kind: 'offline', mutationsLocked: false, retryInMs: 1_000 });
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 1_000);
    coordinator.stop();
    await db.close();
  });

  it('marks a completed attempt after the FIRST offline outcome, not before — an unreachable-server retry loop must not keep reading as a fresh launch', async () => {
    // App.tsx's `firstSync` bypasses the chip's long-sync delay while this is
    // false, so `Syncing…` shows at once. If it never flips true, every retry
    // in the loop re-enters `syncing` and flickers against the `Offline` chip
    // between them, `lastSuccessfulSync` still null throughout.
    const db = await freshDb();
    const schedule = vi.fn((_work: () => void, _delay: number) => 'handle');
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'winter',
      db,
      transport: async () => { throw new TransportError('No route'); },
      isOnline: () => true,
      schedule,
      cancelSchedule: () => undefined,
    });

    expect(coordinator.attemptedSync).toBe(false);
    await coordinator.refresh();
    expect(coordinator.attemptedSync).toBe(true);

    // The scheduled retry (never actually fired here) would re-enter `syncing`
    // on its next attempt; a second attempt, run directly, must find the flag
    // already set rather than resetting to "no attempt yet".
    await coordinator.refresh();
    expect(coordinator.attemptedSync).toBe(true);

    coordinator.stop();
    await db.close();
  });

  it('surfaces a refused command from the durable core queue without retrying it', async () => {
    // Replacing this with a retry scheduler would send a server-decided 422
    // again; replacing it with queue deletion would erase the reader's only
    // explanation of the failed saved change.
    const db = await freshDb();
    const events: string[] = [];
    const remote = server(events);
    const schedule = vi.fn();
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'margaret', db, transport: remote.transport, isOnline: () => true, schedule,
    });

    await coordinator.refresh();
    await append(db, { tenantId: 7, type: 'task.complete', args: { task_id: 1 } });
    remote.refuseCommands();
    await coordinator.refresh();

    expect(coordinator.state).toMatchObject({
      kind: 'review', commands: [{ id: expect.any(Number), type: 'task.complete', reason: 'refused' }],
    });
    expect(schedule).not.toHaveBeenCalled();
    coordinator.stop();
    await db.close();
  });

  it.each(['lost reply', '503'])('retries a held command after %s even when the pull succeeds', async failure => {
    const db = await freshDb();
    const remote = server([]);
    const keys: string[] = [];
    vi.useFakeTimers();
    const coordinator = new DesktopSyncCoordinator({
      profileId: `retry-${failure}`, db,
      transport: async request => {
        if (request.path === '/api/v1/tasks/commands') {
          keys.push(request.headers['X-Idempotency-Key']);
          if (keys.length === 1) {
            if (failure === 'lost reply') throw new TransportError('lost reply');
            return { status: 503, headers: {}, body: {} };
          }
        }
        return remote.transport(request);
      },
      isOnline: () => true,
    });
    try {
      await coordinator.start();
      await append(db, { tenantId: 7, type: 'task.complete', args: { task_id: 1 } });
      await coordinator.refresh();
      expect(await entries(db)).toHaveLength(1);
      expect(coordinator.state).toMatchObject({ kind: 'offline', retryInMs: 1_000 });
      await vi.advanceTimersByTimeAsync(999);
      expect(keys).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await entries(db)).toEqual([]);
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
      expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
    } finally {
      coordinator.stop();
      vi.useRealTimers();
      await db.close();
    }
  });

  it('closes only this profile before removing its credential and database', async () => {
    // Changing this order can leave an open handle over a deleted file or a
    // credential that silently restores the account after a claimed sign-out.
    const events: string[] = [];
    const db = { close: async () => { events.push('close'); } };
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'only-this-profile',
      db: db as never,
      transport: async () => ({ status: 200, headers: {}, body: { workspaces: [] } }),
      isOnline: () => true,
      vault: { remove: async (profileId) => { events.push(`credential:${profileId}`); } },
      removeProfileDatabase: async (profileId) => { events.push(`database:${profileId}`); },
    });

    await coordinator.signOut();

    expect(events).toEqual(['close', 'credential:only-this-profile', 'database:only-this-profile']);
  });

  it('projects durable review records before they reach desktop state', async () => {
    // Passing Buried through intact would put command args, server messages,
    // and arbitrary response detail inside React props even if the current UI
    // happened not to render them.
    const db = await freshDb();
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'dorothy',
      db,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      runSync: async () => ({ workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false }),
      readReview: async () => [{
        id: 1, tenantId: 7, seq: 2, type: 'task.update', args: { token: 'not-for-react' }, targetTaskId: 4,
        reason: 'refused', code: 'conflict', message: 'Bearer not-for-react', httpStatus: 422,
        detail: { token: 'not-for-react' }, at: 0,
      }],
    });

    await coordinator.start();

    expect(coordinator.state).toEqual({
      kind: 'review', mutationsLocked: false,
      commands: [{ id: 1, type: 'task.update', reason: 'refused' }],
    });
    coordinator.stop();
    await db.close();
  });

  it('does not let a stopped refresh update state, read review records, or schedule retries', async () => {
    // A late promise after stop must not overwrite a newly mounted profile's
    // state, reopen a recovery surface, or schedule a timer after cleanup.
    const db = await freshDb();
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const readReview = vi.fn(async () => []);
    const schedule = vi.fn();
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'katherine',
      db,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      runSync: async () => { await waiting; throw new TransportError('late network failure'); },
      readReview,
      schedule,
    });

    const refreshing = coordinator.start();
    await Promise.resolve();
    coordinator.stop();
    release?.();
    await refreshing;

    expect(coordinator.state).toEqual({ kind: 'syncing', mutationsLocked: false });
    expect(readReview).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
    await db.close();
  });

  it('does not let sign-out revive a late refresh after closing the profile database', async () => {
    // If the late failure schedules a retry after sign-out, it can reopen a
    // removed profile database and make a signed-out desktop look active.
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const close = vi.fn(async () => undefined);
    const readReview = vi.fn(async () => []);
    const schedule = vi.fn();
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'mary',
      db: { close } as never,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      runSync: async () => { await waiting; throw new TransportError('late network failure'); },
      readReview,
      schedule,
      vault: { remove: async () => undefined },
      removeProfileDatabase: async () => undefined,
    });

    const refreshing = coordinator.start();
    await Promise.resolve();
    const signingOut = coordinator.signOut();
    release?.();
    await Promise.all([refreshing, signingOut]);

    expect(close).toHaveBeenCalledWith();
    expect(readReview).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('waits for in-flight sync work to settle before erasing the profile', async () => {
    // Closing/removing the database while core still owns a transport-held
    // transaction races local erasure and can turn a clean sign-out into a
    // locked or partially recreated profile file.
    let release: (() => void) | undefined;
    let entered: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const events: string[] = [];
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'lillian',
      db: { close: async () => { events.push('close'); } } as never,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      runSync: async () => {
        events.push('sync');
        entered?.();
        await waiting;
        events.push('settled');

        return { workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false };
      },
      vault: { remove: async () => { events.push('credential'); } },
      removeProfileDatabase: async () => { events.push('database'); },
    });

    const refreshing = coordinator.start();
    await started;
    const signingOut = coordinator.signOut();
    await Promise.resolve();

    expect(events).toEqual(['sync']);
    release?.();
    await Promise.all([refreshing, signingOut]);

    expect(events).toEqual(['sync', 'settled', 'close', 'credential', 'database']);
  });

  it('ignores an already queued online event after stop', async () => {
    // An event queued by the browser before unlisten runs must not reacquire a
    // stopped profile and begin fresh network work in the background.
    const db = await freshDb();
    let online: (() => void) | undefined;
    const runSync = vi.fn(async () => ({ workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false }));
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'annie',
      db,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      onOnline: (listener) => { online = listener; return () => undefined; },
      runSync,
    });

    await coordinator.start();
    coordinator.stop();
    online?.();
    await Promise.resolve();

    expect(runSync).toHaveBeenCalledTimes(1);
    await db.close();
  });

  it('waits for stale work before restarting the profile under its new lifecycle', async () => {
    // React StrictMode stops then starts an effect while its first promise is
    // still live. Returning that stale promise without a follow-up refresh
    // leaves the restarted owner permanently in the old syncing state.
    const db = await freshDb();
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const coordinator = new DesktopSyncCoordinator({
      profileId: 'maria',
      db,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      isOnline: () => true,
      runSync: async () => {
        calls += 1;
        if (calls === 1) {
          await waiting;
        }

        return { workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false };
      },
    });

    const first = coordinator.start();
    await Promise.resolve();
    coordinator.stop();
    const restarted = coordinator.start();
    release?.();
    await Promise.all([first, restarted]);

    expect(calls).toBe(2);
    expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
    coordinator.stop();
    await db.close();
  });

  it('rejects a duplicate owner rather than silently dropping its start request', async () => {
    // Swallowing this error leaves a visible desktop without an active owner;
    // callers need a recoverable failure they can surface and retry later.
    const firstDb = await freshDb();
    const secondDb = await freshDb();
    const first = new DesktopSyncCoordinator({
      profileId: 'shared', db: firstDb, transport: async () => ({ status: 200, headers: {}, body: { workspaces: [] } }),
      isOnline: () => true,
    });
    const second = new DesktopSyncCoordinator({
      profileId: 'shared', db: secondDb, transport: async () => ({ status: 200, headers: {}, body: { workspaces: [] } }),
      isOnline: () => true,
    });

    await first.start();

    await expect(second.start()).rejects.toBeInstanceOf(SyncOwnershipError);
    expect(second.state).toEqual({ kind: 'review', mutationsLocked: false, commands: [] });
    first.stop();
    await firstDb.close();
    await secondDb.close();
  });

  describe('never stays in syncing', () => {
    const done = { workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false };

    it('abandons a run that stops answering, lands in the retry path and frees the next refresh', async () => {
      // A never-settling native call or fetch held `syncing` and `inFlight`
      // forever: every later refresh coalesced onto the dead run.
      vi.useFakeTimers();
      const db = await freshDb();
      const schedule = vi.fn((_work: () => void, delay: number) => delay);
      let calls = 0;
      let release: (() => void) | undefined;
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'stall', db, transport: async () => ({ status: 200, headers: {}, body: {} }), isOnline: () => true, schedule,
        runSync: async () => { calls += 1; if (calls === 1) await new Promise<void>(resolve => { release = resolve; }); return done; },
      });
      try {
        const first = coordinator.start();
        await vi.advanceTimersByTimeAsync(SYNC_STALL_MS - 1);
        expect(coordinator.state.kind).toBe('syncing');
        await vi.advanceTimersByTimeAsync(1);
        await first;
        expect(coordinator.state).toEqual({ kind: 'offline', mutationsLocked: false, retryInMs: 1_000 });
        expect(schedule).toHaveBeenCalledWith(expect.any(Function), 1_000);
        // The abandoned run still owns the connection: the retry waits for it.
        const retry = coordinator.refresh();
        await vi.advanceTimersByTimeAsync(0);
        expect(calls).toBe(1);
        release?.();
        await retry;
        expect(calls).toBe(2);
        expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
      } finally {
        coordinator.stop();
        vi.useRealTimers();
        await db.close();
      }
    });

    it('starves the abandoned run of further requests', async () => {
      vi.useFakeTimers();
      const db = await freshDb();
      const sent: string[] = [];
      let resume: (() => void) | undefined;
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'starve', db, isOnline: () => true, schedule: () => null,
        transport: async request => { sent.push(request.path); return { status: 200, headers: {}, body: {} }; },
        runSync: async (_db, transport) => {
          await new Promise<void>(resolve => { resume = resolve; });
          await transport({ method: 'GET', path: '/late', headers: {} });
          return done;
        },
      });
      try {
        const first = coordinator.start();
        await vi.advanceTimersByTimeAsync(SYNC_STALL_MS);
        await first;
        resume?.();
        await vi.advanceTimersByTimeAsync(0);
        expect(sent).toEqual([]);
      } finally {
        coordinator.stop();
        vi.useRealTimers();
        await db.close();
      }
    });

    it('does not abandon a long run that keeps answering', async () => {
      vi.useFakeTimers();
      const db = await freshDb();
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'slow', db, isOnline: () => true, schedule: () => null,
        transport: async () => { await new Promise(resolve => setTimeout(resolve, SYNC_STALL_MS - 1_000)); return { status: 200, headers: {}, body: {} }; },
        runSync: async (_db, transport) => {
          for (let page = 0; page < 3; page += 1) await transport({ method: 'GET', path: '/page', headers: {} });
          return done;
        },
      });
      try {
        const first = coordinator.start();
        await vi.advanceTimersByTimeAsync(3 * SYNC_STALL_MS);
        await first;
        expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
      } finally {
        coordinator.stop();
        vi.useRealTimers();
        await db.close();
      }
    });

    it('counts database work as activity, so a long local apply is not abandoned', async () => {
      // applyPull is one long transaction with no request in it.
      vi.useFakeTimers();
      const db = await freshDb();
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'apply', db, transport: async () => ({ status: 200, headers: {}, body: {} }), isOnline: () => true, schedule: () => null,
        runSync: async runDb => runDb.tx(async () => {
          for (let step = 0; step < 4; step += 1) {
            await new Promise(resolve => setTimeout(resolve, SYNC_STALL_MS - 1_000));
            await runDb.get('SELECT 1');
          }
          return done;
        }),
      });
      try {
        const first = coordinator.start();
        await vi.advanceTimersByTimeAsync(4 * SYNC_STALL_MS);
        await first;
        expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
      } finally {
        coordinator.stop();
        vi.useRealTimers();
        await db.close();
      }
    });

    it('signs out only after an abandoned run has settled', async () => {
      vi.useFakeTimers();
      const events: string[] = [];
      let release: (() => void) | undefined;
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'abandoned-out', db: { close: async () => { events.push('close'); } } as never,
        transport: async () => ({ status: 200, headers: {}, body: {} }), isOnline: () => true, schedule: () => null,
        removeProfileDatabase: async () => { events.push('remove'); },
        runSync: async () => { await new Promise<void>(resolve => { release = resolve; }); events.push('run settled'); return done; },
      });
      try {
        const first = coordinator.start();
        await vi.advanceTimersByTimeAsync(SYNC_STALL_MS);
        await first;
        const out = coordinator.signOut();
        await vi.advanceTimersByTimeAsync(0);
        expect(events).toEqual([]);
        release?.();
        await out;
        expect(events).toEqual(['run settled', 'close', 'remove']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves syncing for the generic review when the review read itself fails', async () => {
      // showReviewOrIdle threw into the catch, whose showReview threw again:
      // the refresh rejected with the chip still on Syncing.
      const db = await freshDb();
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'read-fails', db, transport: async () => ({ status: 200, headers: {}, body: {} }), isOnline: () => true,
        runSync: async () => done,
        readReview: async () => { throw new Error('disk'); },
      });
      await coordinator.start();
      expect(coordinator.state).toEqual({ kind: 'review', mutationsLocked: false, commands: [] });
      coordinator.stop();
      await db.close();
    });

    it('still refreshes a restarted lifecycle when the stale run rejected', async () => {
      const db = await freshDb();
      let fail: ((error: Error) => void) | undefined;
      let checks = 0;
      const runSync = vi.fn(async () => done);
      const coordinator = new DesktopSyncCoordinator({
        profileId: 'stale-reject', db, transport: async () => ({ status: 200, headers: {}, body: {} }), runSync,
        isOnline: () => (checks++ === 0 ? new Promise<boolean>((_, reject) => { fail = reject; }) : true),
      });
      const first = coordinator.start();
      coordinator.stop();
      const restarted = coordinator.start();
      fail?.(new Error('connectivity probe failed'));
      await expect(first).rejects.toThrow('connectivity probe failed');
      await restarted;
      expect(runSync).toHaveBeenCalledTimes(1);
      expect(coordinator.state).toEqual({ kind: 'idle', mutationsLocked: false });
      coordinator.stop();
      await db.close();
    });
  });
});
