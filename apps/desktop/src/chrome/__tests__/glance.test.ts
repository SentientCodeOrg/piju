import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { windowFor } from '@piju/core/sync/sync';
import { world, GALA, MARTA, ME, STUDIO, TODAY } from '@piju/core/view/__tests__/world';
import { readLocal } from '../../screens/localProjection';
import { glance, sendGlance } from '../glance';
import '../../../../../resources/js/lang/en.js';

/** The Dock badge and task panel lists, main's side. The toggles are Rust's (`glance_shown`). */
const sent = vi.hoisted(() => [] as { glance: unknown; generation: number }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: (typeof sent)[number]) => { if (command === 'glance_set') sent.push(args); },
}));

let db: Db;
beforeEach(async () => { sent.length = 0; db = await world(); });
afterEach(() => db.close());

/** Seven open tasks on the world's boards, given to the reader — the ones Home counts. */
async function mine(): Promise<number[]> {
  const rows = await db.all<{ id: number }>(
    `select t.id from tasks t where t.tenant_id = ? and t.completed_at is null and t.type != 'approval'
      and exists (select 1 from links l where l.tenant_id = t.tenant_id and l.task_id = t.id) order by t.id limit 7`, [GALA]);
  const ids = rows.map(row => Number(row.id));
  await db.run(`update tasks set assigned_to = ? where tenant_id = ? and id in (${ids.join(',')})`, [ME, GALA]);
  return ids;
}

describe('the Dock badge and the tray', () => {
  it("the badge is Home's own overdue count", async () => {
    const ids = await mine();
    await db.run(`update tasks set due_date = '2026-09-01' where tenant_id = ? and id in (${ids.slice(0, 3).join(',')})`, [GALA]);
    // Somebody else's late task is on the board, not on the reader's badge.
    await db.run(`update tasks set due_date = '2026-09-01', assigned_to = ? where tenant_id = ? and id = ?`, [MARTA, GALA, ids[3]]);
    const home = await readLocal(db, { kind: 'home' }, TODAY, windowFor(TODAY));
    const chip = home.kind === 'home' ? home.data.needsYouSlice.overdue : -1;
    expect(chip).toBeGreaterThanOrEqual(3);
    expect((await glance(db, TODAY)).overdue).toBe(chip);
  });

  it('the badge counts every workspace whatever the lens — the Dock is app-wide', async () => {
    const ids = await mine();
    await db.run(`update tasks set due_date = '2026-09-01' where tenant_id = ? and id in (${ids.slice(0, 2).join(',')})`, [GALA]);
    const studio = await db.get<{ id: number }>(
      `select t.id from tasks t where t.tenant_id = ? and t.completed_at is null and t.type != 'approval'
        and exists (select 1 from links l where l.tenant_id = t.tenant_id and l.task_id = t.id) order by t.id limit 1`, [STUDIO]);
    await db.run("update tasks set due_date = '2026-09-02', assigned_to = ? where tenant_id = ? and id = ?", [ME, STUDIO, studio!.id]);
    const chip = async (lens: number | null) => {
      const home = await readLocal(db, { kind: 'home' }, TODAY, windowFor(TODAY), lens);
      return home.kind === 'home' ? home.data.needsYouSlice.overdue : -1;
    };
    const all = await chip(null);
    expect(await chip(GALA)).toBeLessThan(all);
    expect(await chip(STUDIO)).toBeGreaterThanOrEqual(1);
    expect((await glance(db, TODAY)).overdue).toBe(all);
  });

  it("the tray's candidates preserve time order and include a later urgent task", async () => {
    const ids = await mine();
    expect(ids.length).toBeGreaterThan(5);
    await db.run(`update tasks set due_date = '2026-09-20' where tenant_id = ? and due_date = ?`, [GALA, TODAY]);
    for (const [n, id] of ids.entries()) {
      await db.run('update tasks set due_date = ?, due_time = ? where tenant_id = ? and id = ?', [TODAY, `${String(17 - n).padStart(2, '0')}:00`, GALA, id]);
    }
    // Finished today: not a row.
    await db.run("update tasks set completed_at = '2026-09-05T08:00:00Z' where tenant_id = ? and id = ?", [GALA, ids.at(-1)!]);
    await db.run("update tasks set priority = 'urgent' where tenant_id = ? and id = ?", [GALA, ids[0]]);
    const { rows, heading } = await glance(db, TODAY);
    expect(heading).toBe('Today');
    expect((await glance(db, TODAY))).toMatchObject({ openLabel: 'Open task details', completeLabel: 'Mark complete' });
    expect(rows).toHaveLength(ids.length - 1);
    expect(rows.slice(0, 5).map(row => row.taskId)).toEqual(ids.slice(0, -1).reverse().slice(0, 5));
    expect(rows.some(row => row.taskId === ids[0] && row.priority === 'urgent')).toBe(true);
    expect(rows[0]).toMatchObject({ tenantId: GALA, title: expect.any(String), priority: expect.any(String) });
  });

  it("the tray's needs list keeps due-then-id order past the cap, so the oldest overdue rows stay reachable", async () => {
    const ids = await mine();
    // Four today, three overdue: seven rows over the cap of six. Home draws today-first; the tray never did.
    await db.run(`update tasks set due_date = ? where tenant_id = ? and id in (${ids.slice(0, 4).join(',')})`, [TODAY, GALA]);
    await db.run(`update tasks set due_date = '2026-09-01' where tenant_id = ? and id in (${ids.slice(4).join(',')})`, [GALA]);
    const { needsRows } = await glance(db, TODAY);
    expect(needsRows).toHaveLength(6);
    expect(needsRows.slice(0, 3).map(row => row.taskId).sort((a, b) => a - b)).toEqual(ids.slice(4));
  });

  it('uses the exact Home Needs you now slice and carries space and subtask details', async () => {
    const ids = await mine();
    await db.run('update tasks set due_date = ?, priority = ? where tenant_id = ? and id = ?', [TODAY, 'urgent', GALA, ids[0]]);
    const panel = await glance(db, TODAY);
    const home = await readLocal(db, { kind: 'home' }, TODAY, windowFor(TODAY));
    expect(home.kind).toBe('home');
    if (home.kind !== 'home') return;
    // The same rows as Home's card (it draws today-first; the tray keeps due-then-id order).
    const key = (tenantId: number, id: number) => `${tenantId}:${id}`;
    expect(panel.needsRows.map(row => key(row.tenantId, row.taskId)).sort()).toEqual(
      home.data.needsYouSlice.cards.map(card => key(card.tenantId, card.id)).sort());
    expect(panel.needsRows[0]).toMatchObject({ spaceName: expect.any(String), workspaceName: expect.any(String), openSubtasks: expect.any(Number) });
  });

  it('marks tasks on the personal board without using the board name', async () => {
    const ids = await mine();
    expect((await glance(db, TODAY)).assignedRows.find(row => row.tenantId === GALA && row.taskId === ids[0])?.isPersonal).toBe(false);
    await db.run('update spaces set is_personal_mine = 1 where tenant_id = ? and id = 10', [GALA]);
    const rows = (await glance(db, TODAY)).assignedRows;
    expect(rows.find(row => row.tenantId === GALA && row.taskId === ids[0])?.isPersonal).toBe(true);
  });

  it('signed out, main sends nothing to show — Rust clears the badge and the rows', async () => {
    await sendGlance(db, TODAY);
    await sendGlance(null, TODAY);
    expect(sent.map(one => one.glance === null)).toEqual([false, true]);
    expect(sent[1].generation).toBeGreaterThan(sent[0].generation);
  });
});
