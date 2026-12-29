/**
 * The background task's body (`../backgroundSync`), off-device: unpaired is a
 * no-op, paired pulls (and the pulled row actually lands) then refreshes the
 * widget, and a thrown pull answers `false` rather than throwing —
 * `backgroundTask.ts`'s own `defineTask` names `expo-task-manager`/
 * `expo-background-task` and cannot be imported here, see that file's own
 * docblock. Also the shared sync lock `unpair()` (`ui/state.tsx`) relies on.
 */
import { beforeEach, expect, it } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import type { SyncPage, Transport, WireResponse, WorkspaceRow } from '@piju/core/wire/types';
import { recorded } from '@piju/core/wire/__tests__/fixtures';

import { resetSyncLock, runBackgroundSync, syncSettled, withSyncLock } from '../backgroundSync';
import { resetWidgetMemo, type WidgetHost } from '../../ui/widget/today';

const PAIRING = { baseUrl: 'https://piju.test', token: 't', locale: 'en' };
const WORKSPACES: WorkspaceRow[] = [{ id: 1, name: 'Test Org', is_default: true }];
const FIRST_PAGE = recorded.syncFirst.body as SyncPage;
const random = (n: number) => new Uint8Array(n);

const noWorkspaces: Transport = async (request) => (
  request.path === '/api/v1/workspaces'
    ? { status: 200, headers: {}, body: { success: true, workspaces: [] } }
    : { status: 404, headers: {}, body: null }
);

/** One workspace, one first-sync page carrying task 1 ("Seed"). */
const onePull: Transport = async (request): Promise<WireResponse> => {
  if (request.path === '/api/v1/workspaces') return { status: 200, headers: {}, body: { success: true, workspaces: WORKSPACES } };
  if (request.path === '/api/v1/tasks/commands') return { status: 200, headers: {}, body: { success: true, results: [] } };

  return { status: 200, headers: { 'X-Tenant-Id': '1' }, body: FIRST_PAGE };
};

function fakeHost(): WidgetHost & { writes: number } {
  const box: WidgetHost & { writes: number } = {
    writes: 0,
    read: async () => [],
    write: async () => { box.writes += 1; },
  };

  return box;
}

let db: Db;

beforeEach(async () => {
  resetWidgetMemo();
  resetSyncLock();
  db = await freshDb();
});

it('does nothing when nobody is paired', async () => {
  const host = fakeHost();

  await expect(runBackgroundSync(null, noWorkspaces, db, host, random)).resolves.toBe(true);
  expect(host.writes).toBe(0);
});

it('pulls a real row, then refreshes the widget, when paired', async () => {
  const host = fakeHost();

  await expect(runBackgroundSync(PAIRING, onePull, db, host, random)).resolves.toBe(true);
  expect(host.writes).toBe(1);

  const task = await db.get<{ title: string }>('select title from tasks where tenant_id = 1 and id = 1');
  expect(task?.title).toBe('Seed');
});

it('reports local reminders before the pull, and plans them after it', async () => {
  const order: string[] = [];
  const logging: Transport = async (request) => { order.push(request.path); return onePull(request); };

  await runBackgroundSync(PAIRING, logging, db, null, random, {
    report: async (always) => { order.push(`report ${always}`); },
    plan: async () => { order.push('plan'); },
  });

  // Every run reports (`always`) before the pull, then plans, then reports a moved set.
  expect(order[0]).toBe('report true');
  expect(order.slice(-2)).toEqual(['plan', 'report false']);
  expect(order.length).toBeGreaterThan(3);
});

it('reports failure without throwing when the pull throws', async () => {
  const failing: Transport = async () => { throw new Error('offline'); };
  const host = fakeHost();

  await expect(runBackgroundSync(PAIRING, failing, db, host, random)).resolves.toBe(false);
  expect(host.writes).toBe(0);
});

it('skips rather than doubles up when a sync is already running', async () => {
  let calls = 0;
  const counting: Transport = async (request) => { calls += 1; return onePull(request); };
  const host = fakeHost();

  const first = runBackgroundSync(PAIRING, counting, db, host, random);
  const second = runBackgroundSync(PAIRING, counting, db, host, random);

  await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  // The second call saw `syncRunning()` already true and skipped its own pull.
  expect(host.writes).toBe(1);
});

it('syncSettled waits for an in-flight run before resolving — what unpair relies on before wiping', async () => {
  const order: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });

  const running = withSyncLock(async () => {
    await gate;
    order.push('run finished');
  });
  const settled = syncSettled().then(() => order.push('settled'));

  await Promise.resolve();
  expect(order).toEqual([]);

  release();
  await Promise.all([running, settled]);
  expect(order).toEqual(['run finished', 'settled']);
});

it('asks for note files and note templates (phase P)', async () => {
  const asked: Array<Record<string, string> | undefined> = [];
  const logging: Transport = async (request) => { if (request.path === '/api/v1/tasks/sync') asked.push(request.query); return onePull(request); };

  await runBackgroundSync(PAIRING, logging, db, null, random);

  expect(asked[0]?.note_files).toBe('1');
  expect(asked[0]?.note_templates_sig).toBe('0');
});
