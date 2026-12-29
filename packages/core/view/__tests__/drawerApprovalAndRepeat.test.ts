import { describe, expect, it } from 'vitest';

import { GALA, ME, MARTA, world } from './world';
import { drawer, taskTimeEntries } from '../drawer';

describe('the drawer’s repeat and approval fields (A2)', () => {
  it('parses the stored recurrence JSON, and reads null as "does not repeat"', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.recurrence).toBeNull();

    await db.run('update tasks set recurrence = ? where tenant_id = ? and id = ?', [
      JSON.stringify({ frequency: 'weekly', interval: 1, weekdays: '1,4', mode: 'on_schedule', ends_on: null, max_occurrences: null }),
      GALA, 3,
    ]);

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.recurrence).toEqual({
      frequency: 'weekly', interval: 1, weekdays: '1,4', mode: 'on_schedule', ends_on: null, max_occurrences: null,
    });
  });

  it('reads unparsable recurrence text as "does not repeat" rather than throwing', async () => {
    const db = await world();

    await db.run('update tasks set recurrence = ? where tenant_id = ? and id = ?', ['not json', GALA, 3]);

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.recurrence).toBeNull();
  });

  it('carries the approval answer straight through', async () => {
    const db = await world();

    await db.run('update tasks set approval_status = ? where tenant_id = ? and id = ?', ['approved', GALA, 3]);

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.approvalStatus).toBe('approved');
  });

  it('canComplete is null when space_roles was never sent — "cannot say"', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.canComplete).toBeNull();
  });

  it('canComplete is true for an editor, and for the assignee at commenter or above', async () => {
    const db = await world();

    // Task 6 is assigned to ME (see world.ts). A commenter who is not the
    // editor still decides their own approval — `assertCanCompleteThis()`'s rule.
    await db.run('insert into space_roles (tenant_id, space_id, role) values (?, 10, ?)', [GALA, 'commenter']);

    expect((await drawer(db, GALA, 6, '2026-09-05'))?.canComplete).toBe(true);
  });

  it('canComplete is false for a commenter who is not the assignee', async () => {
    const db = await world();

    // Task 2 is assigned to MARTA, not ME.
    await db.run('insert into space_roles (tenant_id, space_id, role) values (?, 10, ?)', [GALA, 'commenter']);

    expect((await drawer(db, GALA, 2, '2026-09-05'))?.canComplete).toBe(false);
  });
});

describe('the drawer’s time entries (E)', () => {
  it('lists newest day first, with who logged it', async () => {
    const db = await world();

    await db.run('insert into time_entries (tenant_id, id, task_id, user_id, minutes, entry_date, note) values (?,?,?,?,?,?,?)', [
      GALA, 1, 3, ME, 30, '2026-09-01', 'first',
    ]);
    await db.run('insert into time_entries (tenant_id, id, task_id, user_id, minutes, entry_date, note) values (?,?,?,?,?,?,?)', [
      GALA, 2, 3, MARTA, 15, '2026-09-05', null,
    ]);

    expect(await taskTimeEntries(db, GALA, 3)).toEqual([
      { id: 2, minutes: 15, entryDate: '2026-09-05', note: null, who: 'Marta Rossi', viewerCanDelete: false },
      { id: 1, minutes: 30, entryDate: '2026-09-01', note: 'first', who: 'Owner', viewerCanDelete: true },
    ]);
  });

  it('the author may always delete their own entry, an editor any entry', async () => {
    const db = await world();

    await db.run('insert into time_entries (tenant_id, id, task_id, user_id, minutes, entry_date, note) values (?,?,?,?,?,?,?)', [
      GALA, 5, 3, MARTA, 20, '2026-09-01', null,
    ]);

    expect((await taskTimeEntries(db, GALA, 3))[0].viewerCanDelete).toBe(false);

    await db.run('insert into space_roles (tenant_id, space_id, role) values (?, 10, ?)', [GALA, 'editor']);

    expect((await taskTimeEntries(db, GALA, 3))[0].viewerCanDelete).toBe(true);
  });

  it('rides along on the drawer’s own view', async () => {
    const db = await world();

    await db.run('insert into time_entries (tenant_id, id, task_id, user_id, minutes, entry_date, note) values (?,?,?,?,?,?,?)', [
      GALA, 9, 3, ME, 45, '2026-09-05', null,
    ]);

    expect((await drawer(db, GALA, 3, '2026-09-05'))?.timeEntries).toEqual([
      { id: 9, minutes: 45, entryDate: '2026-09-05', note: null, who: 'Owner', viewerCanDelete: true },
    ]);
  });
});
