import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from '../../store/node';
import { applyPull, task, rememberWorkspaces } from '../../store/store';
import { entries } from '../../store/queue';
import { createTask, completeTask, scheduleTask } from '../../actions/write';
import { recorded } from '../../wire/__tests__/fixtures';
import type { SyncPage, Transport, WireResponse } from '../../wire/types';
import { sync } from '../sync';

const directories: string[] = [];
afterEach(() => directories.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

it('persists offline create, complete and schedule through reopen, then reconciles the server ID', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'piju-mobile-flow-'));
  directories.push(dir);
  const path = join(dir, 'tasks.sqlite');
  let db = await freshDb(path);
  const first = recorded.syncFirst.body as SyncPage;
  await applyPull(db, 1, first);
  await rememberWorkspaces(db, [{ id: 1, name: 'Workspace', is_default: true }]);
  const made = await createTask(db, 1, { spaceId: first.spaces[0].id, title: 'Finish on the train', due_date: null, due_time: null, duration_minutes: null, priority: null });
  const localId = made.mintedLocalId!;
  await completeTask(db, 1, localId);
  await scheduleTask(db, 1, localId, { due_date: '2026-09-21', due_time: '10:30', duration_minutes: 30 });
  const before = await task(db, 1, localId);
  expect(before?.completed_at).toBeTruthy();
  expect(before?.due_date).toBe('2026-09-21');
  const queued = await entries(db);
  await db.close();
  db = await freshDb(path);
  try {
    expect(await task(db, 1, localId)).toEqual(before);
    expect(await entries(db)).toEqual(queued);
    await expect(sync(db, async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(await entries(db)).toEqual(queued);
    const sent: string[] = [];
    const online: Transport = async (request): Promise<WireResponse> => {
      if (request.path === '/api/v1/workspaces') return { status: 200, headers: {}, body: { workspaces: [{ id: 1, name: 'Workspace', is_default: true }] } };
      if (request.path === '/api/v1/tasks/commands') {
        const commands = (request.body as { commands: { id: string; type: string; temp_id?: string; args: Record<string, unknown> }[] }).commands;
        sent.push(...commands.map((c) => c.type));
        expect(commands.map((c) => c.type)).toEqual(['task.create', 'task.complete', 'task.schedule']);
        expect(commands[1].args.task_id).toBe(commands[0].temp_id);
        expect(commands[2].args.task_id).toBe(commands[0].temp_id);
        return { status: 200, headers: {}, body: { success: true, results: commands.map((c) => ({ id: c.id, type: c.type, status: 'ok', temp_id: c.temp_id, data: { task_id: 800 } })) } };
      }
      if (request.path === '/api/v1/tasks/sync') return { status: 200, headers: { 'X-Tenant-Id': '1' }, body: { ...first, reset: false, more: false, cursor: 'after-reconnect', tasks: [{ ...before, id: 800 }] } };
      return { status: 404, headers: {}, body: {} };
    };
    await sync(db, online);
    expect(sent).toHaveLength(3);
    expect(await entries(db)).toEqual([]);
    expect(await task(db, 1, localId)).toBeNull();
    const reconciled = await task(db, 1, 800);
    expect(reconciled?.title).toBe('Finish on the train');
    expect(reconciled?.completed_at).toBeTruthy();
    expect(reconciled?.due_time).toBe('10:30');
    await db.close();
    db = await freshDb(path);
    expect(await task(db, 1, 800)).toEqual(reconciled);
    expect(await entries(db)).toEqual([]);
  } finally { await db.close(); }
});
