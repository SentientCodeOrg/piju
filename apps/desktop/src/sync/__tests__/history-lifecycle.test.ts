import { expect, it } from 'vitest';
import { freshDb } from '@piju/core/store/node';
import { knownHistoryRanges } from '@piju/core/store/store';
import { recorded } from '@piju/core/wire/__tests__/fixtures';
import type { SyncPage, Transport, WireResponse } from '@piju/core/wire/types';
import { DesktopSyncCoordinator } from '../coordinator';

const range = { tenantId: 7, from: '2024-01-01', to: '2024-12-31' };

async function fixture(profileId: string) {
  const db = await freshDb();
  let member = true;
  let holdImport = false;
  let releaseImport!: () => void;
  let imported!: () => void;
  const importGate = new Promise<void>(resolve => { releaseImport = resolve; });
  const importStarted = new Promise<void>(resolve => { imported = resolve; });
  const run = db.run.bind(db);
  db.run = async (sql, params) => {
    await run(sql, params);
    if (holdImport && sql.includes('insert into tasks') && params?.includes(999)) {
      imported();
      await importGate;
    }
  };
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { entered = resolve; });
  const first = recorded.syncFirst.body as SyncPage;
  const transport: Transport = async (request): Promise<WireResponse> => {
    if (request.path === '/api/v1/workspaces') return {
      status: 200, headers: {}, body: { workspaces: member ? [{ id: 7, name: 'North', is_default: true }] : [] },
    };
    if (request.path === '/api/v1/tasks/sync') {
      if (request.query?.retain_completed_since === '2024-01-01') {
        entered();
        await waiting;
        return { ...recorded.syncFirst, headers: { 'X-Tenant-Id': '7' }, body: {
          ...first, tasks: [{ ...first.tasks[0], id: 999, title: 'Late history' }],
        } };
      }
      return { ...recorded.syncFirst, headers: { 'X-Tenant-Id': '7' } };
    }
    return { status: 404, headers: {}, body: {} };
  };
  const coordinator = new DesktopSyncCoordinator({ profileId, db, transport, isOnline: () => true });
  await coordinator.start();
  return { db, coordinator, requested, release, importStarted, releaseImport,
    holdImport() { holdImport = true; }, revoke() { member = false; } };
}

it('imports multiple requested history ranges through the live coordinator', async () => {
  const f = await fixture('history-success');
  try {
    f.release();
    await f.coordinator.history.hydrate([range, { tenantId: 7, from: '2025-01-01', to: '2025-12-31' }]);
    expect(await f.db.get('select title from tasks where id = 999')).toEqual({ title: 'Late history' });
    expect(await knownHistoryRanges(f.db, 7)).toEqual([
      { from: '2024-01-01', to: '2024-12-31' }, { from: '2025-01-01', to: '2025-12-31' },
    ]);
  } finally { await f.coordinator.suspend(); await f.db.close(); }
});

it('rolls back a history import invalidated during its SQLite transaction', async () => {
  const f = await fixture('history-rollback');
  try {
    f.holdImport();
    const history = f.coordinator.history.hydrate(range);
    const rejected = expect(history).rejects.toThrow();
    f.release();
    await f.importStarted;
    f.coordinator.stop();
    f.releaseImport();
    await rejected;
    expect(await f.db.get('select id from tasks where id = 999')).toBeNull();
    expect(await knownHistoryRanges(f.db, 7)).toEqual([]);
  } finally { f.releaseImport(); f.release(); await f.coordinator.suspend(); await f.db.close(); }
});

it('invalidates delayed history before membership reconciliation can forget its workspace', async () => {
  const f = await fixture('history-revocation');
  try {
    const history = f.coordinator.history.hydrate(range);
    const rejected = expect(history).rejects.toThrow();
    await f.requested;
    f.revoke();
    const refresh = f.coordinator.refresh();
    f.release();
    await rejected;
    await refresh;
    expect(await f.db.all('select * from tasks')).toEqual([]);
    expect(await f.db.all('select * from cursors')).toEqual([]);
    expect(await knownHistoryRanges(f.db, 7)).toEqual([]);
    await expect(f.coordinator.history.hydrate(range)).rejects.toThrow();
  } finally { f.release(); await f.coordinator.suspend(); await f.db.close(); }
});

it('does not import a late history response after stop and refuses update installation while it is pending', async () => {
  const f = await fixture('history-stop');
  try {
    const history = f.coordinator.history.hydrate(range);
    const rejected = expect(history).rejects.toThrow();
    await f.requested;
    const installed = await f.coordinator.installUpdate(async () => true);
    f.coordinator.stop();
    f.release();
    await rejected;
    expect(installed).toBe(false);
    expect(await f.db.get('select id from tasks where id = 999')).toBeNull();
    expect(await knownHistoryRanges(f.db, 7)).toEqual([]);
    await expect(f.coordinator.history.hydrate(range)).rejects.toThrow();
  } finally { f.release(); await f.coordinator.suspend(); await f.db.close(); }
});

it('waits for delayed history to settle before sign-out erases the profile', async () => {
  const f = await fixture('history-signout');
  const history = f.coordinator.history.hydrate(range);
  const rejected = expect(history).rejects.toThrow();
  await f.requested;
  let closed = false;
  const signingOut = f.coordinator.signOut().then(() => { closed = true; });
  await Promise.resolve();
  expect(closed).toBe(false);
  expect(await f.db.get('select 1 as still_open')).toEqual({ still_open: 1 });
  f.release();
  await rejected;
  await signingOut;
  expect(closed).toBe(true);
  await expect(f.coordinator.history.hydrate(range)).rejects.toThrow();
});
