import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { GALA, ME, STUDIO, TODAY, world } from './world';
import { bookedBlock, nextSlot, planScreen } from '../plan';
import fixture from '../fixtures/plan-day.json';

let db: Db | undefined;
afterEach(async () => { await db?.close(); db = undefined; });

describe('the offline planner', () => {
  it('matches the server planner for overlapping, future, past and midnight windows', async () => {
    for (const one of fixture.cases) {
      db = await world();
      if (one.start !== null && one.end !== null) {
        await db.run('insert into compose_prefs (id,work_start,work_end,chosen) values (1,?,?,1)', [one.start, one.end]);
      }
      for (const [index, block] of one.blocks.entries()) {
        await db.run('insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (?,?,?,?,?)',
          [GALA, index + 1, block.day, block.start, block.minutes]);
      }
      const plan = await planScreen(db, fixture.today, one.day, { now: one.now });
      expect(plan.window, one.name).toEqual(one.expected.window);
      expect(plan.capacity, one.name).toEqual(one.expected.capacity);
      expect(plan.week, one.name).toEqual(one.expected.week);
      expect(await nextSlot(db, one.day, one.now, one.wanted), one.name).toEqual(one.expected.nextSlot);
      await db.close();
      db = undefined;
    }
  });

  it('matches the server backlog when the shown day extends the rolling horizon', async () => {
    db = await world();
    for (const row of fixture.backlog.tasks) {
      await db.run('update tasks set assigned_to = ?, due_date = ?, completed_at = ? where tenant_id = ? and id = ?',
        [ME, row.due, row.done ? '2026-09-05T08:00:00+00:00' : null, GALA, row.id]);
    }
    const plan = await planScreen(db, fixture.today, fixture.backlog.day);
    const fixtureIds = new Set(fixture.backlog.tasks.map(row => row.id));
    for (const [pile, ids] of Object.entries(fixture.backlog.groups)) {
      const actual = plan.backlog[pile as keyof typeof plan.backlog]
        .filter(card => card.tenantId === GALA && fixtureIds.has(card.id))
        .map(card => card.id).sort((a, b) => a - b);
      expect(actual, pile).toEqual([...ids].sort((a, b) => a - b));
    }
  });
  it('keeps the rolling horizon, workspace identity, standing minutes and merged capacity', async () => {
    db = await world();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id in (1,3,7,12)', [ME, GALA]);
    await db.run('update tasks set assigned_to = ?, type = ? where tenant_id = ? and id in (12,13)', [ME, 'task', STUDIO]);
    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-09-12', GALA, 7]);
    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-09-13', STUDIO, 13]);
    await db.run('update tasks set duration_minutes = 60 where tenant_id = ? and id = ?', [GALA, 12]);
    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-09-01', STUDIO, 12]);
    for (const [tenant, id, task, start, minutes] of [
      [GALA, 1, 12, '09:00', 60], [STUDIO, 2, 12, '09:30', 60], [GALA, 3, 3, '11:00', 30],
    ] as const) {
      await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (?,?,?,?,?,?)', [tenant, id, task, TODAY, start, minutes]);
    }
    const plan = await planScreen(db, TODAY, TODAY, { now: 480 });
    expect(plan.backlog.overdue.map(card => `${card.tenantId}:${card.id}`)).toContain('1:12');
    expect(plan.backlog.overdue.map(card => `${card.tenantId}:${card.id}`)).toContain('2:12');
    expect(plan.backlog.week.map(card => card.id)).toContain(7);
    expect(plan.backlog.week.map(card => card.id)).not.toContain(13);
    expect(plan.planned['1:12']?.minutes).toBe(60);
    expect(plan.planned['2:12']?.minutes).toBe(60);
    expect(plan.settled['1:12']).toBe(true);
    // Task 3 (09:00, 90 min) has its own 11:00 block, so the block alone is booked (owner, 2026-09-29).
    expect(plan.capacity).toMatchObject({ planned: 150, free: 600, scope: 'left' });
  });

  it('uses the chosen window and finds the first whole slot, then the largest partial gap', async () => {
    db = await world();
    await db.run('insert into compose_prefs (id,work_start,work_end,duration,chosen) values (1,540,720,45,1)');
    await db.run('insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (?,?,?,?,?)', [GALA, 1, TODAY, '09:30', 30]);
    await db.run('insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (?,?,?,?,?)', [GALA, 2, TODAY, '10:30', 30]);
    expect(await nextSlot(db, TODAY, 540, 30)).toEqual({ start: 540, minutes: 30 });
    expect(await nextSlot(db, TODAY, 540, 90)).toEqual({ start: 660, minutes: 60 });
    expect(await planScreen(db, TODAY, TODAY, { now: 540 })).toMatchObject({ window: { start: 540, end: 720, chosen: true }, defaultMinutes: 45 });
  });
});

it('includes timed meetings in free time, week totals, and the next available slot', async () => {
  db = await world();
  const meetings = [{ day: '2026-09-08', start: 480, minutes: 90 }];
  const plan = await planScreen(db, TODAY, '2026-09-08', { meetings });
  expect(plan.capacity).toMatchObject({ meetings: 90, free: 630 });
  expect(plan.week.days.find(day => day.day === '2026-09-08')).toMatchObject({ meetings: 90, total: 90 });
  expect(await nextSlot(db, '2026-09-08', 0, 60, meetings)).toEqual({ start: 570, minutes: 60 });
});

it('resolves a block carried by the personal feed to its task in another workspace', async () => {
  db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,88,13,?,?,30)', [TODAY, '08:00']);
  const plan = await planScreen(db, TODAY, TODAY);
  expect(plan.blocks[0]).toMatchObject({ tenantId: 1, taskId: 13, taskTenantId: 2 });
  expect(plan.planned['2:13'].minutes).toBe(30);
});

// Booked time (owner, 2026-09-29) — the four fixtures `PlannerPageTest::bookedTimeCases()` runs through the server,
// for the same planned and free figures on an empty day ahead in the default 08:00–20:00 window.
describe('booked time, one case per rule, as the server counts it', () => {
  const DAY = '2026-09-08';
  it.each([
    ['a timed task with a duration is booked', { due: '10:00', minutes: 45 }, null, 45, 675],
    ['a bare due time is a deadline, not booked', { due: '12:00', minutes: null }, null, 0, 720],
    ['a done timed task is not booked', { due: '14:00', minutes: 60, done: true }, null, 0, 720],
    ['a task with its own block is booked by the block alone', { due: '16:00', minutes: 30 }, '18:00', 60, 660],
  ] as const)('%s', async (_name, task, blockAt, planned, free) => {
    db = await world();
    expect((await planScreen(db, TODAY, DAY)).capacity).toMatchObject({ planned: 0, free: 720 });
    await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = ?, duration_minutes = ?, completed_at = ? where tenant_id = ? and id = 3',
      [ME, DAY, `${task.due}:00`, task.minutes, 'done' in task ? '2026-09-05T08:00:00+00:00' : null, GALA]);
    if (blockAt !== null) await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (?,?,?,?,?,?)', [GALA, 991, 3, DAY, blockAt, 60]);
    const plan = await planScreen(db, TODAY, DAY);
    expect(plan.capacity).toMatchObject({ planned, free });
    expect(plan.week.days.find(one => one.day === DAY)?.planned).toBe(planned);
  });

  it('next free slot steps over a booked timed task', async () => {
    db = await world();
    await db.run('update tasks set assigned_to = ?, due_date = ?, due_time = ?, duration_minutes = 90, completed_at = null where tenant_id = ? and id = 3', [ME, DAY, '08:00:00', GALA]);
    expect(await nextSlot(db, DAY, 0, 60)).toEqual({ start: 570, minutes: 60 });
  });

  it('every pill\'s over reads the merged claim, as the head does', async () => {
    db = await world();
    // An 11h block inside 11h of meetings on the Wednesday: 11h claimed of a 12h window, not 22h.
    await db.run('insert into time_blocks (tenant_id,id,block_date,start_time,duration_minutes) values (?,?,?,?,?)', [GALA, 992, '2026-09-09', '08:00', 660]);
    const plan = await planScreen(db, TODAY, DAY, { meetings: [{ day: '2026-09-09', start: 480, minutes: 660 }] });
    expect(plan.week.days.find(one => one.day === '2026-09-09')).toMatchObject({ total: 1320, over: false });
  });
});

describe('bookedBlock', () => {
  const made = { tenantId: GALA, blockId: -3, taskId: 12, day: '2026-09-06', start: '10:00', minutes: 45 };
  const insert = (id: number, minutes = 45) => db!.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (?,?,?,?,?,?)',
    [GALA, id, 12, '2026-09-06', '10:00:00', minutes]);

  it('finds the block under its own id', async () => {
    db = await world();
    await insert(-3);
    expect(await bookedBlock(db, made)).toEqual({ tenant_id: GALA, id: -3 });
  });

  it('finds a block the server renumbered, by what it is', async () => {
    db = await world();
    await insert(77);
    expect(await bookedBlock(db, made)).toEqual({ tenant_id: GALA, id: 77 });
  });

  it('answers null when the block is gone or differs', async () => {
    db = await world();
    await insert(78, 30);
    expect(await bookedBlock(db, made)).toBeNull();
  });
});
