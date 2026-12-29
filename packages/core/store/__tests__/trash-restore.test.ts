/**
 * A restored task reappears on this device after the next sync — T of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md.
 *
 * `task.delete` (`applyLocally`'s own case) removes the row through
 * `forgetTaskRowsWithin()` — a hard local delete, not a soft `deleted_at`
 * flag. Before it is sent, `local_task_trash` can restore that snapshot.
 * Once it is sent, `applyPull()`'s `INSERT … ON CONFLICT
 * (tenant_id, id) DO UPDATE` for every task in `pull.tasks` freshly inserts
 * any id absent locally. Restoring on the server and pulling again already
 * puts the row back by construction; this test exists only to prove that
 * emergent property, since the two code paths that produce it live far apart.
 */

import { describe, expect, it } from 'vitest';

import { deleteTask } from '../../actions/write';
import { pendingTaskDeletes, restorePendingTaskDelete } from '../queue';
import { applyPull, rememberMe, type Applicable } from '../store';
import { freshDb } from '../node';
import type { LinkRow, SpaceRow, TaskRow } from '../../wire/types';

const HOME = 1;
const BOARD = 10;
const ME = 7;

const space = (id: number): SpaceRow => ({
  id, name: `B${id}`, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: BOARD, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null, ...over,
});
const link = (taskId: number, spaceId = BOARD): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [space(BOARD)], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

describe('a restore, pulled again', () => {
  it('recovers a task deleted while its command is still unsent', async () => {
    const db = await freshDb();
    await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
    await applyPull(db, HOME, page({ tasks: [task(1, { title: 'Book the venue' })], links: [link(1)] }));
    await deleteTask(db, HOME, 1);
    const pending = await pendingTaskDeletes(db);
    expect(pending).toMatchObject([{ title: 'Book the venue', taskId: 1 }]);
    expect(await restorePendingTaskDelete(db, pending[0].seq)).toBe(true);
    expect(await db.get<{ title: string }>('select title from tasks where tenant_id = ? and id = ?', [HOME, 1]))
      .toEqual({ title: 'Book the venue' });
    expect(await db.get('select * from links where tenant_id = ? and task_id = ?', [HOME, 1])).toBeTruthy();
    expect(await db.get('select * from queue where seq = ?', [pending[0].seq])).toBeNull();
  });

  it('discards an offline restore snapshot as soon as its delete leaves the queue', async () => {
    const db = await freshDb();
    await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
    await applyPull(db, HOME, page({ tasks: [task(1)], links: [link(1)] }));
    await deleteTask(db, HOME, 1);
    const [pending] = await pendingTaskDeletes(db);
    expect(pending).toBeTruthy();
    await db.run('delete from queue where seq = ?', [pending.seq]);
    expect(await db.get('select seq from local_task_trash where seq = ?', [pending.seq])).toBeNull();
  });

  it('restores a deleted subtask with its parent and board link', async () => {
    const db = await freshDb();
    await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
    await applyPull(db, HOME, page({
      tasks: [task(1), task(2, { parent_task_id: 1 })], links: [link(1), link(2)],
    }));
    await deleteTask(db, HOME, 1);
    const [pending] = await pendingTaskDeletes(db);
    expect(await db.get('select id from tasks where tenant_id = ? and id = ?', [HOME, 2])).toBeNull();
    expect(await restorePendingTaskDelete(db, pending.seq)).toBe(true);
    expect(await db.get<{ parent_task_id: number }>('select parent_task_id from tasks where tenant_id = ? and id = ?', [HOME, 2]))
      .toEqual({ parent_task_id: 1 });
    expect(await db.get('select task_id from links where tenant_id = ? and task_id = ?', [HOME, 2])).toBeTruthy();
  });

  it('reinserts a task this device had forgotten', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
    await applyPull(db, HOME, page({ tasks: [task(1, { title: 'Book the venue' })], links: [link(1)] }));

    expect(await db.get('select id from tasks where tenant_id = ? and id = ?', [HOME, 1])).toBeTruthy();

    // The bin, locally: `task.delete` hard-removes the row — the same
    // `forgetTaskRowsWithin()` a server tombstone drives.
    await deleteTask(db, HOME, 1);
    expect(await db.get('select id from tasks where tenant_id = ? and id = ?', [HOME, 1])).toBeFalsy();

    // ⚠️ THE QUEUE ROW IS CLEARED HERE, standing in for the delete having
    // already reached and been settled by the server (`queue.ts`'s own
    // `settle()` — a real batch/claim/settle round trip is not this test's
    // concern). Left in place, `applyPull()`'s own replay of every UNSENT
    // command would re-apply `task.delete` right after the restored row is
    // inserted below, and the test would be proving the replay's behaviour
    // instead of the restore's.
    await db.run('delete from queue where tenant_id = ?', [HOME]);

    // The next sync after a server-side restore: the row rides `pull.tasks`
    // again, with no tombstone naming it.
    await applyPull(db, HOME, page({ tasks: [task(1, { title: 'Book the venue' })], links: [link(1)] }));

    const row = await db.get<{ id: number; title: string }>(
      'select id, title from tasks where tenant_id = ? and id = ?', [HOME, 1]
    );
    expect(row).toEqual({ id: 1, title: 'Book the venue' });
  });
});
