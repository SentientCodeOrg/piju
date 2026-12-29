import { describe, expect, it } from 'vitest';
import type { SyncPage } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import { announceForkKept, append, buried, claim, entries, onForkKept, settle } from '../queue';
import { readBatch } from '../../wire/results';
import { applyPull } from '../store';
import { editTask } from '../../actions/write';
import { freshDb } from '../node';
import { writeFreshTask } from '../freshNote';

/** P6 (collab plan §4.5): a task description left in a live room with text it never stored. */
const first = recorded.syncFirst.body as SyncPage;
const task = first.tasks[0];

async function seeded() {
  const db = await freshDb();

  await applyPull(db, 1, first);

  return db;
}

describe('a description kept from a live room', () => {
  it('rides as fork: true, and never folds into the description save after it', async () => {
    const db = await seeded();

    await editTask(db, 1, task.id, { description: 'A' }, undefined, { description: 'Stored by the room' }, true);
    await editTask(db, 1, task.id, { description: 'AB' }, undefined, { description: 'A' });

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([
      { task_id: task.id, description: 'A', base: { description: 'Stored by the room' }, fork: true },
      { task_id: task.id, description: 'AB', base: { description: 'A' } },
    ]);
  });

  it('refused 409, it is not buried for the tray: the server kept it as a comment, and the host hears so (P6 review G-1)', async () => {
    const db = await seeded();
    const heard: Array<[number, number]> = [];
    const off = onForkKept((tenantId, taskId) => heard.push([tenantId, taskId]));
    const refuse = async (fork?: true): Promise<void> => {
      await editTask(db, 1, task.id, { description: 'A' }, undefined, { description: 'Stored by the room' }, fork);

      const claimed = await claim(db, { tenantId: 1 });
      const conflicts = [{ field: 'description', yours: 'A', theirs: 'The room says this' }];

      await settle(db, claimed!, readBatch({ status: 200, headers: {}, body: { success: true, results: [
        { id: claimed!.commands[0].id, type: 'task.update', status: 'error', error: { code: 'edit_conflict', message: 'Changed elsewhere.', http_status: 409, conflicts } },
      ] } }));
    };

    await refuse(true);
    expect(await entries(db, 1)).toEqual([]);
    expect(await buried(db)).toEqual([]);
    expect(heard).toEqual([[1, task.id]]);

    // An ordinary description save refused the same way is still the tray's.
    await refuse();
    expect(await buried(db)).toHaveLength(1);
    expect(heard).toHaveLength(1);
    off();
  });

  it('is not sent for an edit that carries no description', async () => {
    const db = await seeded();

    await editTask(db, 1, task.id, { priority: 'high' }, undefined, {}, true);

    expect((await entries(db, 1))[0]!.args).not.toHaveProperty('fork');
  });
});

describe('a room\'s store written as the task row', () => {
  it('lands over an older row and never while a task.update of that task waits', async () => {
    const db = await seeded();

    await db.run('update tasks set updated_at = ? where id = ?', ['2026-10-01T00:00:00Z', task.id]);
    expect(await writeFreshTask(db, { tenantId: 1, id: task.id, description: 'Stored by the room', updatedAt: '2026-10-02T00:00:00Z' })).toBe(true);
    expect(await db.get('select description from tasks where id = ?', [task.id])).toEqual({ description: 'Stored by the room' });

    // Older or equal: a pull already wrote it.
    expect(await writeFreshTask(db, { tenantId: 1, id: task.id, description: 'Older', updatedAt: '2026-10-02T00:00:00Z' })).toBe(false);

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: task.id, title: 'Typed' } });
    expect(await writeFreshTask(db, { tenantId: 1, id: task.id, description: 'Newer', updatedAt: '2026-10-03T00:00:00Z' })).toBe(false);
    expect(await db.get('select description from tasks where id = ?', [task.id])).toEqual({ description: 'Stored by the room' });
  });
});

describe('a task window hears a kept fork from main (collab P8 review S4)', () => {
  it('announceForkKept reaches the window\'s own listeners, as the queue would in main', () => {
    const heard: Array<[number, number]> = [];
    const off = onForkKept((tenantId, taskId) => heard.push([tenantId, taskId]));
    announceForkKept(3, 9);
    off();
    announceForkKept(3, 10);
    expect(heard).toEqual([[3, 9]]);
  });
});
