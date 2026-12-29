/**
 * Time blocks across workspaces (3e review): blocks ride the DEFAULT
 * workspace's feed, whatever workspace their task is in — so a settled block
 * planned from another workspace is not kept there, a task's removal takes
 * its blocks from every workspace, a replayed removal that finds nothing has
 * settled, and a tick is a state.
 */
import { describe, expect, it } from 'vitest';
import type { BatchOutcome } from '../../wire/results';
import { fixedRandom } from '../../wire/__tests__/fixtures';
import { append, buried, claim, depth, settle } from '../queue';
import { rememberWorkspaces } from '../store';
import { freshDb } from '../node';

const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({
  verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over,
});

/** Two workspaces, the first the default. */
async function twoWorkspaces() {
  const db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  return db;
}

const plan = { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 };

describe('time blocks across workspaces', () => {
  it('keeps a settled block in the default workspace, and drops another workspace\'s copy for the default feed to bring', async () => {
    const db = await twoWorkspaces();
    const home = await append(db, { tenantId: 1, type: 'block.create', args: plan });
    const away = await append(db, { tenantId: 2, type: 'block.create', args: { block_date: plan.block_date, start_time: '11:00', duration_minutes: 60, task_id: 5 } });

    for (const [tenantId, made, id] of [[1, home, 900], [2, away, 901]] as const) {
      const claimed = await claim(db, { tenantId, random: fixedRandom });
      await settle(db, claimed!, outcome({ results: [{ id: `c${made.seq}`, type: 'block.create', status: 'ok', data: { block_id: id } }] }));
    }

    expect(await db.all('select tenant_id, id from time_blocks order by id')).toEqual([{ tenant_id: 1, id: 900 }]);
  });

  it('takes a deleted task\'s blocks from every workspace', async () => {
    const db = await twoWorkspaces();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (1, 900, 55, null, '2026-09-22', '09:00', 60, null), (1, 901, null, 'Bare', '2026-09-22', '11:00', 60, null)`);
    await db.run(`insert into tasks (tenant_id, id, space_id, title, type, priority) values (2, 55, 20, 'Elsewhere', 'task', 'medium')`);

    await append(db, { tenantId: 2, type: 'task.delete', args: { task_id: 55 } });

    expect(await db.all('select id from time_blocks')).toEqual([{ id: 901 }]);
  });

  it('settles a replayed removal that finds the block already gone', async () => {
    const db = await twoWorkspaces();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (1, 900, null, 'Gone', '2026-09-22', '09:00', 60, null)`);
    const gone = await append(db, { tenantId: 1, type: 'block.delete', args: { block_id: 900 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${gone.seq}`, type: 'block.delete', status: 'error', error: { code: 'not_found', message: 'Not found.', http_status: 404 } }],
    }));

    expect(await depth(db, 1)).toBe(0);
    expect(await buried(db, 1)).toEqual([]);
  });

  it('ticks a block and keeps its first tick; untick clears it', async () => {
    const db = await twoWorkspaces();
    await db.run(`insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
      values (1, 900, null, 'Tick', '2026-09-22', '09:00', 60, null)`);
    await append(db, { tenantId: 1, type: 'block.complete', args: { block_id: 900, done: true } }, Date.parse('2026-09-22T10:00:00Z'));
    const first = (await db.get<{ completed_at: string }>('select completed_at from time_blocks where id = 900'))!.completed_at;
    expect(first).not.toBeNull();
    await append(db, { tenantId: 1, type: 'block.complete', args: { block_id: 900, done: true } }, Date.parse('2026-09-22T11:00:00Z'));
    expect((await db.get<{ completed_at: string }>('select completed_at from time_blocks where id = 900'))!.completed_at).toBe(first);
    await append(db, { tenantId: 1, type: 'block.complete', args: { block_id: 900, done: false } });
    expect(await db.get('select completed_at from time_blocks where id = 900')).toEqual({ completed_at: null });
  });
});
