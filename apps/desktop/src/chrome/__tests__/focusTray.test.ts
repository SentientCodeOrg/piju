import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { saveFocusRun } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import { world, GALA } from '@piju/core/view/__tests__/world';
import { sendSchedule } from '../focusTray';

/** Q3 of `dev-docs/2026-09-24-desktop-post-its.md`: what main tells Rust about the run. Rust's tick is `lib.rs`'s own test. */
const sent = vi.hoisted(() => [] as { schedule: Record<string, unknown> | null; generation: number }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: (typeof sent)[number]) => { if (command === 'focus_schedule') sent.push(args); },
}));

const T0 = Date.parse('2026-09-05T09:00:00Z');
let db: Db;
let taskId: number;
beforeEach(async () => {
  sent.length = 0;
  db = await world();
  taskId = Number((await db.get<{ id: number }>('select id from tasks where tenant_id = ? and completed_at is null order by id limit 1', [GALA]))!.id);
});
afterEach(() => db.close());

describe("the focus run, described to Rust", () => {
  it('a focus run: its token, both deadlines and the words to say them in', async () => {
    const run = startRun({ tenantId: GALA, taskId, minutes: 25, breakMinutes: 5, now: T0 });
    await saveFocusRun(db, run);
    await sendSchedule(db);
    expect(sent[0].schedule).toEqual({
      token: run.clientToken, focusEndsAt: run.focusEndsAt, breakEndsAt: run.breakEndsAt,
      focusWord: 'Focus', breakWord: 'Break', title: 'Focus', focusDone: 'Run finished.', breakOver: 'Break over.',
    });
  });

  it('no run, no db, or a drawer clock (no phases to count down): null', async () => {
    await sendSchedule(db);
    await sendSchedule(null);
    await saveFocusRun(db, startRun({ tenantId: GALA, taskId, minutes: 25, breakMinutes: 5, now: T0, kind: 'drawer' }));
    await sendSchedule(db);
    expect(sent.map(one => one.schedule)).toEqual([null, null, null]);
  });

  it('a later send outranks an earlier one still reading the db', async () => {
    await saveFocusRun(db, startRun({ tenantId: GALA, taskId, minutes: 25, breakMinutes: 5, now: T0 }));
    await Promise.all([sendSchedule(db), sendSchedule(null)]);
    const run = sent.find(one => one.schedule !== null)!;
    const clear = sent.find(one => one.schedule === null)!;
    expect(clear.generation).toBeGreaterThan(run.generation);
  });
});
