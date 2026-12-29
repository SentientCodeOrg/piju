/**
 * Home's two rows on this device — `day_priorities` and `week_intentions`
 * (dev-docs/2026-10-19-home-week-and-day-focus.md): the read by the device's
 * day, the linked task through core's own card rules, the two predicted
 * commands, and the whole sets a default pull replaces.
 */

import { describe, expect, it } from 'vitest';

import { setDayPriority, setWeekIntentions } from '../../actions/write';
import { applyPull, forgetEverything, forgetWorkspace, rememberWorkspaces, type Applicable } from '../../store/store';
import { freshDb } from '../../store/node';
import { pendingKeys } from '../cards';
import { dayFocus, PRIORITY_MAX, weekIntentionsOf } from '../dayFocus';
import { GALA, STUDIO, TODAY, world } from './world';

const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});
const MONDAY = '2026-08-31';
const priorities = (db: Awaited<ReturnType<typeof world>>) => db.all('select * from day_priorities order by day');
const lines = (db: Awaited<ReturnType<typeof world>>) => db.all('select * from week_intentions order by monday, position');

describe('the read', () => {
  it('answers null before any workspace is stored', async () => {
    expect(await dayFocus(await freshDb(), TODAY)).toBeNull();
  });

  it('reads today by the device’s day and the week by weekStart(today)', async () => {
    const db = await world();

    await applyPull(db, GALA, page({
      dayPriorities: [
        { day: '2026-09-04', title: 'Yesterday', task_id: null, tenant_id: null },
        { day: TODAY, title: 'Ship it', task_id: null, tenant_id: null },
      ],
      weekIntentions: [
        { monday: '2026-08-24', position: 1, title: 'Last week' },
        { monday: MONDAY, position: 2, title: 'Second' },
        { monday: MONDAY, position: 1, title: 'First' },
      ],
    }));

    const focus = await dayFocus(db, TODAY);

    expect(focus?.today).toEqual({ title: 'Ship it', task: null });
    expect(focus?.week).toEqual({ monday: MONDAY, titles: ['First', 'Second'] });
    expect((await dayFocus(db, '2026-09-06'))?.today.title).toBeNull();
    expect(await weekIntentionsOf(db, MONDAY)).toEqual(['First', 'Second', '', '', '']);
  });

  it('reads a linked task’s done, canTick through space_roles, and its open sub-tasks', async () => {
    const db = await world();
    const link = (id: number, tenant: number) => applyPull(db, GALA, page({
      dayPriorities: [{ day: TODAY, title: 'T', task_id: id, tenant_id: tenant }],
    }));

    await link(3, GALA);
    expect((await dayFocus(db, TODAY))?.today.task).toEqual({ id: 3, done: false, canTick: true });
    expect((await dayFocus(db, TODAY))?.card?.openSubtasks).toBeGreaterThan(0);

    await link(5, GALA);
    expect((await dayFocus(db, TODAY))?.today.task).toEqual({ id: 5, done: true, canTick: true });

    // An approval is granted, never ticked.
    await link(12, STUDIO);
    expect((await dayFocus(db, TODAY))?.today.task).toEqual({ id: 12, done: false, canTick: false });

    // A viewer may link but not tick.
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, 20, 'viewer')", [STUDIO]);
    await link(13, STUDIO);
    expect((await dayFocus(db, TODAY))?.today.task).toEqual({ id: 13, done: false, canTick: false });
  });

  it('gives task and card null for a task this device has not pulled, with `linked` still set', async () => {
    const db = await world();

    await applyPull(db, GALA, page({ dayPriorities: [{ day: TODAY, title: 'Gone', task_id: 999, tenant_id: GALA }] }));

    const focus = await dayFocus(db, TODAY);

    expect(focus?.today).toEqual({ title: 'Gone', task: null });
    expect(focus?.card).toBeNull();
    expect(focus?.linked).toEqual({ tenantId: GALA, id: 999 });
  });
});

describe('the predicted commands', () => {
  it('puts, relinks, unlinks and clears day.priority', async () => {
    const db = await world();

    await setDayPriority(db, TODAY, '  Send the update  ', { tenantId: STUDIO, id: 13 });
    expect(await priorities(db)).toEqual([{ day: TODAY, title: 'Send the update', task_id: 13, task_tenant_id: STUDIO }]);

    // A task still waiting for its server id (negative) is never linked: the server would store it unlinked.
    await setDayPriority(db, TODAY, 'Offline task', { tenantId: STUDIO, id: -4 });
    expect(await priorities(db)).toEqual([{ day: TODAY, title: 'Offline task', task_id: null, task_tenant_id: null }]);
    expect(JSON.parse((await db.all<{ args: string }>('select args from queue order by seq desc limit 1'))[0].args).task_id).toBeNull();

    await setDayPriority(db, TODAY, 'x'.repeat(PRIORITY_MAX + 40), null);
    expect(await priorities(db)).toEqual([{ day: TODAY, title: 'x'.repeat(PRIORITY_MAX), task_id: null, task_tenant_id: null }]);

    await setDayPriority(db, TODAY, null, null);
    expect(await priorities(db)).toEqual([]);

    await setDayPriority(db, TODAY, '   ', null);
    expect(await priorities(db)).toEqual([]);
  });

  it('normalises week.intentions: blanks dropped, trimmed, cut, five kept', async () => {
    const db = await world();

    await setWeekIntentions(db, MONDAY, [' a ', '', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect((await lines(db)).map((row: any) => [row.position, row.title])).toEqual([[1, 'a'], [2, 'b'], [3, 'c'], [4, 'd'], [5, 'e']]);

    await setWeekIntentions(db, MONDAY, []);
    expect(await lines(db)).toEqual([]);
  });

  it('cuts a title by characters: an emoji straddling the cap is kept whole, never half-sent', async () => {
    const db = await world();
    const title = `${'a'.repeat(PRIORITY_MAX - 1)}😀x`;
    const whole = `${'a'.repeat(PRIORITY_MAX - 1)}😀`;

    await setDayPriority(db, TODAY, title, null);
    await setWeekIntentions(db, MONDAY, [title]);

    const queued = await db.all<{ args: string }>('select args from queue order by seq');
    expect(JSON.parse(queued[0].args).title).toBe(whole);
    expect(JSON.parse(queued[1].args).titles).toEqual([whole]);
    expect(await priorities(db)).toEqual([{ day: TODAY, title: whole, task_id: null, task_tenant_id: null }]);
    expect((await lines(db)).map((row: any) => row.title)).toEqual([whole]);
  });

  it('queues both under the default workspace, never the linked task’s', async () => {
    const db = await world();

    await setDayPriority(db, TODAY, 'Linked elsewhere', { tenantId: STUDIO, id: 13 });
    await setWeekIntentions(db, MONDAY, ['a']);

    const queued = await db.all<{ tenant_id: number; type: string; args: string }>('select tenant_id, type, args from queue order by seq');

    expect(queued.map((row) => [row.tenant_id, row.type])).toEqual([[GALA, 'day.priority'], [GALA, 'week.intentions']]);
    expect(JSON.parse(queued[0].args)).toEqual({ day: TODAY, title: 'Linked elsewhere', task_id: 13 });
  });

  it('never holds the linked task as pending: the link is no write on the task', async () => {
    const db = await world();

    await setDayPriority(db, TODAY, 'Linked', { tenantId: GALA, id: 3 });

    expect(await db.get('select target_task_id from queue')).toEqual({ target_task_id: null });
    expect(await pendingKeys(db)).toEqual(new Set());
    expect((await dayFocus(db, TODAY))?.card?.pending).toBe(false);
  });

  it('throws when no workspace is stored', async () => {
    const db = await freshDb();

    await expect(setDayPriority(db, TODAY, 'x', null)).rejects.toThrow(/No workspace/);
    await expect(setWeekIntentions(db, MONDAY, [])).rejects.toThrow(/No workspace/);
  });
});

describe('from the feed', () => {
  it('replaces both sets whole, leaves them alone when absent, and an empty set clears', async () => {
    const db = await world();

    await applyPull(db, GALA, page({
      dayPriorities: [{ day: TODAY, title: 'One', task_id: 3, tenant_id: GALA }],
      weekIntentions: [{ monday: MONDAY, position: 1, title: 'W' }],
    }));
    expect(await priorities(db)).toEqual([{ day: TODAY, title: 'One', task_id: 3, task_tenant_id: GALA }]);

    // Another workspace's answer names neither key.
    await applyPull(db, STUDIO, page({}));
    expect((await priorities(db)).length).toBe(1);
    expect((await lines(db)).length).toBe(1);

    await applyPull(db, GALA, page({ dayPriorities: [], weekIntentions: [] }));
    expect(await priorities(db)).toEqual([]);
    expect(await lines(db)).toEqual([]);
  });

  it('lays a still-queued day.priority and week.intentions back over the pull', async () => {
    const db = await world();

    await setDayPriority(db, TODAY, 'Unsent', { tenantId: STUDIO, id: 13 });
    await setWeekIntentions(db, MONDAY, ['Unsent line']);
    await applyPull(db, GALA, page({
      dayPriorities: [{ day: TODAY, title: 'Older server copy', task_id: null, tenant_id: null }],
      weekIntentions: [{ monday: MONDAY, position: 1, title: 'Older line' }],
    }));

    expect(await priorities(db)).toEqual([{ day: TODAY, title: 'Unsent', task_id: 13, task_tenant_id: STUDIO }]);
    expect((await lines(db)).map((row: any) => row.title)).toEqual(['Unsent line']);
  });

  it('survives leaving the linked workspace, and is gone with the account', async () => {
    const db = await world();

    await applyPull(db, GALA, page({ dayPriorities: [{ day: TODAY, title: 'Keep me', task_id: 13, tenant_id: STUDIO }] }));
    await forgetWorkspace(db, STUDIO);

    const focus = await dayFocus(db, TODAY);

    expect(focus?.today).toEqual({ title: 'Keep me', task: null });
    expect(focus?.linked).toEqual({ tenantId: STUDIO, id: 13 });

    await forgetEverything(db);
    await rememberWorkspaces(db, [{ id: GALA, name: 'Gala', is_default: true }]);
    expect(await priorities(db)).toEqual([]);
    expect(await lines(db)).toEqual([]);
  });
});
