import { describe, expect, it } from 'vitest';

import { GALA, STUDIO, TODAY, world } from '../../view/__tests__/world';
import { due, DRAWER_CEILING_MINUTES, phaseAt, RUNAWAY_MINUTES, startRun, type FocusRun } from '../focusRun';
import { fixedClock } from '../clock';
import {
  FOCUS_CLAMPS, createTask, logTime, reconcileRun, resetFocusPreferences, saveFocusPreferences, settleDrawerRun, settleRun,
} from '../../actions/write';
import { COLLAPSIBLE, TASK_REFS, append, entries } from '../../store/queue';
import { DRAWS, adopt, replayQueue } from '../../store/apply';
import {
  applyPull, clearFocusRun, forgetEverything, forgetWorkspace, readFocusRun, saveFocusRun, storedFocusPrefs, storedFocusRun,
  type Applicable,
} from '../../store/store';
import type { Db } from '../../store/db';
import type { FocusPreferences } from '../../wire/types';
import pickFixture from '../../view/fixtures/focus-pick.json';

const MIN = 60_000;
/** 09:00 UTC on {@link TODAY}. */
const T0 = Date.parse(`${TODAY}T09:00:00Z`);
const clock = fixedClock(TODAY);
const NOTE = 'Focus timer';

const walk = (over: Partial<Applicable> = {}): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

const prefs = (over: Partial<FocusPreferences> = {}): FocusPreferences => ({
  focus_minutes: 25, break_minutes: 5, log_time: true, chosen: true,
  default_focus_minutes: 25, default_break_minutes: 5, ...over,
});

const logs = async (db: Db) => (await entries(db)).filter((one) => one.type === 'task.log_time').map((one) => one.args);

/** A world whose reader has logging on, with a run on task 3 started at T0. */
async function running(over: { logTime?: boolean; startedAt?: number } = {}): Promise<{ db: Db; run: FocusRun }> {
  const db = await world();

  await applyPull(db, GALA, walk({ focusPreferences: prefs({ log_time: over.logTime ?? true }) }));

  const run = startRun({ tenantId: GALA, taskId: 3, minutes: 25, breakMinutes: 5, now: over.startedAt ?? T0 });

  await saveFocusRun(db, run);

  return { db, run };
}

describe('the run, as arithmetic', () => {
  it('records both deadlines at start and a token of its own', () => {
    const run = startRun({ tenantId: GALA, taskId: 3, minutes: 25, breakMinutes: 5, now: T0 });

    expect(run).toMatchObject({ startedAt: T0, focusEndsAt: T0 + 25 * MIN, breakEndsAt: T0 + 30 * MIN, filed: false });
    expect(run.clientToken).toMatch(/^[0-9a-f]{32}$/);
    expect(phaseAt(run, T0 + 25 * MIN - 1)).toBe('focus');
    expect(phaseAt(run, T0 + 25 * MIN)).toBe('break');
    expect(phaseAt(run, T0 + 30 * MIN)).toBe('over');
    expect(due(run, T0 + 12 * MIN + 59_000)).toBe(12);
    expect(due(run, T0 + 26 * MIN)).toBe(25);
    expect(due({ ...run, filed: true }, T0 + 26 * MIN)).toBe(0);
  });

  it('answers a live run only: a finished break forces nothing', async () => {
    const { db, run } = await running();

    expect(await storedFocusRun(db, T0 + 27 * MIN)).toEqual(run);
    expect(await storedFocusRun(db, T0 + 30 * MIN)).toBeNull();
    // The row is still there for the filing rules to settle.
    expect(await readFocusRun(db)).toEqual(run);
  });
});

describe('filing (D14, D15, D25)', () => {
  it('files 12 minutes for Done at 12 m 59 s, dated today, under the run\'s token', async () => {
    const { db, run } = await running();

    expect(await settleRun(db, clock, T0 + 12 * MIN + 59_000, true, NOTE)).toBe(12);

    expect(await logs(db)).toEqual([
      { task_id: 3, minutes: 12, entry_date: TODAY, note: NOTE, client_token: run.clientToken },
    ]);
    expect(await readFocusRun(db)).toBeNull();
  });

  it('files nothing under a minute, for Stop, or with logging off', async () => {
    const early = await running();
    expect(await settleRun(early.db, clock, T0 + 59_000, true, NOTE)).toBe(0);

    const stopped = await running();
    expect(await settleRun(stopped.db, clock, T0 + 20 * MIN, false, NOTE)).toBe(0);

    const off = await running({ logTime: false });
    expect(await settleRun(off.db, clock, T0 + 20 * MIN, true, NOTE)).toBe(0);

    for (const db of [early.db, stopped.db, off.db]) {
      expect(await logs(db)).toEqual([]);
      expect(await readFocusRun(db)).toBeNull();
    }
  });

  it('reads log_time at filing time, not at start', async () => {
    const { db } = await running({ logTime: false });

    await saveFocusPreferences(db, { focusMinutes: 25, breakMinutes: 5, logTime: true });

    expect(await settleRun(db, clock, T0 + 10 * MIN, true, NOTE)).toBe(10);
  });

  it('skips a viewer, files for a commenter, and files when the role is unknown', async () => {
    const viewer = await running();
    await viewer.db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'viewer')", [GALA]);
    expect(await settleRun(viewer.db, clock, T0 + 10 * MIN, true, NOTE)).toBe(0);
    expect(await logs(viewer.db)).toEqual([]);

    const commenter = await running();
    await commenter.db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'commenter')", [GALA]);
    expect(await settleRun(commenter.db, clock, T0 + 10 * MIN, true, NOTE)).toBe(10);

    // `world()` sends no `space_roles`: "cannot say", so it files.
    const unknown = await running();
    expect(await settleRun(unknown.db, clock, T0 + 10 * MIN, true, NOTE)).toBe(10);
  });
});

describe('reconciling', () => {
  it('files once at the crossing into the break, then nothing more', async () => {
    const { db, run } = await running();

    expect(await reconcileRun(db, clock, T0 + 10 * MIN, NOTE)).toBeNull();
    expect(await reconcileRun(db, clock, T0 + 26 * MIN, NOTE)).toBe('phase');
    expect(await reconcileRun(db, clock, T0 + 27 * MIN, NOTE)).toBeNull();
    // Done in the break files nothing more.
    expect(await settleRun(db, clock, T0 + 28 * MIN, true, NOTE)).toBe(0);

    expect(await logs(db)).toEqual([
      { task_id: 3, minutes: 25, entry_date: TODAY, note: NOTE, client_token: run.clientToken },
    ]);
  });

  it('marks the crossing even with logging off, so it is answered once', async () => {
    const { db } = await running({ logTime: false });

    expect(await reconcileRun(db, clock, T0 + 26 * MIN, NOTE)).toBe('phase');
    expect(await reconcileRun(db, clock, T0 + 27 * MIN, NOTE)).toBeNull();
    expect(await logs(db)).toEqual([]);
  });

  it('files a run killed in its break once at the next launch, dated the day focus ended', async () => {
    // 23:50 on the 5th: focus ends at 00:15 on the 6th; the app opens on the 7th.
    const { db, run } = await running({ startedAt: Date.parse(`${TODAY}T23:50:00Z`) });
    const later = fixedClock('2026-09-07');

    expect(await reconcileRun(db, later, run.breakEndsAt + 86_400_000, NOTE)).toBe('settled');
    expect(await reconcileRun(db, later, run.breakEndsAt + 86_400_000, NOTE)).toBeNull();

    expect(await logs(db)).toEqual([
      { task_id: 3, minutes: 25, entry_date: '2026-09-06', note: NOTE, client_token: run.clientToken },
    ]);
  });

  it('files the same token again when the mark never landed, so the server makes one entry', async () => {
    const { db, run } = await running();

    await reconcileRun(db, clock, T0 + 26 * MIN, NOTE);
    // The crash: the entry was queued, the mark was not.
    await db.run('update focus_run set filed = 0');
    await reconcileRun(db, clock, T0 + 27 * MIN, NOTE);

    const filed = await logs(db);

    expect(filed).toHaveLength(2);
    expect(new Set(filed.map((one) => one.client_token))).toEqual(new Set([run.clientToken]));
  });

  it('settles kept when the task was completed elsewhere, and unfiled when it is gone (D16)', async () => {
    const done = await running();
    await done.db.run("update tasks set completed_at = '2026-09-05T09:10:00+00:00' where tenant_id = ? and id = 3", [GALA]);
    expect(await reconcileRun(done.db, clock, T0 + 10 * MIN, NOTE)).toBe('settled');
    expect((await logs(done.db)).map((one) => one.minutes)).toEqual([10]);

    const gone = await running();
    await gone.db.run('delete from tasks where tenant_id = ? and id = 3', [GALA]);
    expect(await reconcileRun(gone.db, clock, T0 + 10 * MIN, NOTE)).toBe('settled');
    expect(await logs(gone.db)).toEqual([]);
    expect(await readFocusRun(gone.db)).toBeNull();
  });

  it('lets a Done that races a tick end with the table empty', async () => {
    const { db, run } = await running();

    // Both would queue an entry; unchained, the second `append` is refused by
    // `Db.tx`, and the tick's mark could bring the cleared run back.
    await expect(Promise.all([
      reconcileRun(db, clock, T0 + 26 * MIN, NOTE),
      settleRun(db, clock, T0 + 26 * MIN, true, NOTE),
    ])).resolves.toEqual(['phase', 0]);

    expect(new Set((await logs(db)).map((one) => one.client_token))).toEqual(new Set([run.clientToken]));
    expect(await logs(db)).toHaveLength(1);
    expect(await db.all('select * from focus_run')).toEqual([]);
  });

  it('keeps the chain going after a writer fails', async () => {
    const { db } = await running();
    const get = db.get;

    // The first read on this connection fails once; the call queued behind it still runs.
    db.get = (() => {
      db.get = get;

      return Promise.reject(new Error('boom'));
    }) as Db['get'];

    const [failed, next] = await Promise.allSettled([
      settleRun(db, clock, T0 + 10 * MIN, true, NOTE),
      reconcileRun(db, clock, T0 + 26 * MIN, NOTE),
    ]);

    expect(failed).toMatchObject({ status: 'rejected', reason: new Error('boom') });
    expect(next).toEqual({ status: 'fulfilled', value: 'phase' });
  });

  it('leaves a newer run saved mid-reconcile alone', async () => {
    const { db } = await running();
    const next = startRun({ tenantId: GALA, taskId: 7, minutes: 50, breakMinutes: 10, now: T0 + 26 * MIN });

    await Promise.all([
      reconcileRun(db, clock, T0 + 26 * MIN, NOTE),
      saveFocusRun(db, next),
    ]);

    expect(await readFocusRun(db)).toEqual(next);
  });

  it('dates an early Done on the day of now, in the clock\'s zone', async () => {
    const { db } = await running({ startedAt: Date.parse(`${TODAY}T23:50:00Z`) });

    // The clock's `today` is stale; `now` is 00:05 on the 6th.
    await settleRun(db, clock, Date.parse('2026-09-06T00:05:00Z'), true, NOTE);

    expect((await logs(db)).map((one) => one.entry_date)).toEqual(['2026-09-06']);
  });

  it('answers null with no run', async () => {
    const db = await world();

    expect(await reconcileRun(db, clock, T0, NOTE)).toBeNull();
  });
});

describe('the run in the store', () => {
  it('survives a reset pull, and goes with the workspace or the account', async () => {
    const { db, run } = await running();

    await applyPull(db, GALA, walk({ reset: true }));
    expect(await readFocusRun(db)).toEqual(run);
    // A reset pull whose feed left the key out keeps the prefs: absent means leave alone.
    expect(await storedFocusPrefs(db)).toMatchObject({ logTime: true });

    await forgetWorkspace(db, GALA);
    expect(await readFocusRun(db)).toBeNull();

    const other = await running();
    await forgetEverything(other.db);
    expect(await readFocusRun(other.db)).toBeNull();
    expect(await storedFocusPrefs(other.db)).toBeNull();
  });

  it('follows a task captured offline onto its real id, with its queued entry', async () => {
    const db = await world();
    const made = await createTask(db, GALA, {
      spaceId: 10, title: 'Ring the printer', due_date: null, due_time: null, duration_minutes: null, priority: null,
    });
    const local = made.mintedLocalId as number;
    const run = startRun({ tenantId: GALA, taskId: local, minutes: 25, breakMinutes: 5, now: T0 });

    await saveFocusRun(db, run);
    await logTime(db, GALA, { taskId: local, minutes: 5, entryDate: TODAY, clientToken: run.clientToken });
    await adopt(db, GALA, local, 77);

    expect((await readFocusRun(db))?.taskId).toBe(77);
    expect((await logs(db))[0].task_id).toBe(77);
  });

  it('is replaced whole by the next start and cleared by clearFocusRun', async () => {
    const { db } = await running();
    const next = startRun({ tenantId: STUDIO, taskId: 9, minutes: 50, breakMinutes: 10, now: T0 });

    await saveFocusRun(db, next);
    expect(await db.all('select task_id from focus_run')).toEqual([{ task_id: 9 }]);

    await clearFocusRun(db);
    expect(await readFocusRun(db)).toBeNull();
  });
});

describe('the settings', () => {
  it('are null until the feed says, and left alone by a pull that does not', async () => {
    const db = await world();

    expect(await storedFocusPrefs(db)).toBeNull();

    await applyPull(db, GALA, walk({ focusPreferences: prefs({ focus_minutes: 45 }) }));
    await applyPull(db, GALA, walk());

    expect(await storedFocusPrefs(db)).toEqual({
      tenantId: GALA, focusMinutes: 45, breakMinutes: 5, logTime: true, chosen: true,
      defaultFocusMinutes: 25, defaultBreakMinutes: 5,
    });
  });

  it('keep one row when the default workspace changes', async () => {
    const db = await world();

    await applyPull(db, GALA, walk({ focusPreferences: prefs() }));
    await applyPull(db, STUDIO, walk({ focusPreferences: prefs({ focus_minutes: 50 }) }));

    expect(await db.all('select tenant_id, focus_minutes from focus_prefs')).toEqual([{ tenant_id: STUDIO, focus_minutes: 50 }]);
  });

  it('save predicts chosen, clamps as the server does, and queues under the row\'s tenant', async () => {
    const db = await world();

    await applyPull(db, STUDIO, walk({ focusPreferences: prefs({ chosen: false, log_time: false, default_focus_minutes: 30 }) }));
    await saveFocusPreferences(db, { focusMinutes: 200, breakMinutes: -3, logTime: true });

    expect((await entries(db)).map((one) => ({ tenantId: one.tenantId, type: one.type, args: one.args }))).toEqual([
      { tenantId: STUDIO, type: 'focus.preferences', args: { focus_minutes: 90, break_minutes: 0, log_time: true } },
    ]);
    expect(await storedFocusPrefs(db)).toMatchObject({
      focusMinutes: 90, breakMinutes: 0, logTime: true, chosen: true, defaultFocusMinutes: 30,
    });
  });

  it('with no row yet, queue under the default workspace and predict from 25/5', async () => {
    const db = await world();

    await resetFocusPreferences(db);

    expect((await entries(db))[0]).toMatchObject({ tenantId: GALA, type: 'focus.reset', args: {} });
    expect(await db.all('select * from focus_prefs')).toEqual([{
      tenant_id: GALA, focus_minutes: 25, break_minutes: 5, log_time: 0, chosen: 0,
      default_focus_minutes: 25, default_break_minutes: 5,
    }]);
  });

  it('reset copies the defaults back with logging off', async () => {
    const db = await world();

    await applyPull(db, GALA, walk({ focusPreferences: prefs({ focus_minutes: 60, default_focus_minutes: 30, default_break_minutes: 7 }) }));
    await resetFocusPreferences(db);

    expect(await storedFocusPrefs(db)).toMatchObject({
      focusMinutes: 30, breakMinutes: 7, logTime: false, chosen: false, defaultFocusMinutes: 30, defaultBreakMinutes: 7,
    });
  });

  it('a save replayed after a pull that lacks it shows once, even from another tenant', async () => {
    const db = await world();

    await applyPull(db, GALA, walk({ focusPreferences: prefs({ focus_minutes: 25 }) }));
    await saveFocusPreferences(db, { focusMinutes: 40, breakMinutes: 10, logTime: false });

    // The server has not heard it yet, so the next pull says the old value.
    await applyPull(db, GALA, walk({ reset: true, focusPreferences: prefs({ focus_minutes: 25 }) }));
    expect(await db.all('select focus_minutes, break_minutes, chosen from focus_prefs')).toEqual([
      { focus_minutes: 40, break_minutes: 10, chosen: 1 },
    ]);

    // A second replay is where the first landed, and the other tenant's own
    // pull carrying the field still leaves one row.
    await replayQueue(db, GALA);
    await applyPull(db, STUDIO, walk({ focusPreferences: prefs({ focus_minutes: 25 }) }));
    await replayQueue(db, GALA);
    expect(await db.all('select tenant_id, focus_minutes from focus_prefs')).toEqual([{ tenant_id: GALA, focus_minutes: 40 }]);
  });

  it('pins the clamps to the PHP ones', () => {
    expect(FOCUS_CLAMPS).toEqual({
      minMinutes: pickFixture.clamps.min_minutes, maxMinutes: pickFixture.clamps.max_minutes,
      minBreak: pickFixture.clamps.min_break, maxBreak: pickFixture.clamps.max_break,
    });
  });
});

describe('the queue\'s maps', () => {
  it('folds none of the three, re-aims only the entry, and draws only the settings', async () => {
    expect([COLLAPSIBLE['focus.preferences'], COLLAPSIBLE['focus.reset'], COLLAPSIBLE['task.log_time']]).toEqual([false, false, false]);
    expect([TASK_REFS['focus.preferences'], TASK_REFS['focus.reset'], TASK_REFS['task.log_time']]).toEqual([[], [], ['task_id']]);
    expect([DRAWS['focus.preferences'], DRAWS['focus.reset'], DRAWS['task.log_time']]).toEqual([true, true, false]);

    const db = await world();

    await saveFocusPreferences(db, { focusMinutes: 30, breakMinutes: 5, logTime: true });
    await saveFocusPreferences(db, { focusMinutes: 35, breakMinutes: 5, logTime: true });
    expect(await entries(db)).toHaveLength(2);
  });

  it('never holds a task.log_time without a token', async () => {
    const db = await world();

    await append(db, { tenantId: GALA, type: 'task.log_time', args: { task_id: 3, minutes: 5, entry_date: TODAY } });

    expect(typeof (await logs(db))[0].client_token).toBe('string');
  });
});

/**
 * The drawer's own clock (E, fix round): `kind: 'drawer'`, which must file
 * regardless of Focus's `log_time` preference (finding 1) and must never be
 * auto-settled by `reconcileRun` for merely reaching its ceiling (finding 2)
 * — only an explicit Stop (`settleDrawerRun`) ends it, filing what actually
 * elapsed, capped at nothing shorter than {@link RUNAWAY_MINUTES}.
 */
describe('the drawer\'s own clock (fix round, findings 1 and 2)', () => {
  it('files on Stop with no Focus preference at all — never gated on log_time', async () => {
    const db = await world();

    // `world()` sets no focus preference: `storedFocusPrefs` answers null,
    // which gated a Focus run to 0 minutes and must not gate a drawer run.
    expect(await storedFocusPrefs(db)).toBeNull();

    const run = startRun({ tenantId: GALA, taskId: 3, minutes: DRAWER_CEILING_MINUTES, breakMinutes: 0, now: T0, kind: 'drawer' });

    await saveFocusRun(db, run);

    // start → kill (a remount reads the row fresh, nothing in memory) → reconcile.
    expect(await reconcileRun(db, clock, T0 + 10 * MIN, NOTE)).toBeNull();
    expect(await logs(db)).toHaveLength(0);

    // → Stop, 45 minutes after start.
    const stopped = await settleDrawerRun(db, clock, T0 + 45 * MIN, NOTE);

    expect(stopped).toEqual({ minutes: 45, unattended: false });
    expect(await logs(db)).toEqual([{ task_id: 3, minutes: 45, entry_date: TODAY, note: NOTE, client_token: run.clientToken }]);
    expect(await readFocusRun(db)).toBeNull();
  });

  it('a forgotten run past its ceiling is never auto-filed, and stays stoppable', async () => {
    const db = await world();
    const run = startRun({ tenantId: GALA, taskId: 3, minutes: DRAWER_CEILING_MINUTES, breakMinutes: 0, now: T0, kind: 'drawer' });

    await saveFocusRun(db, run);

    // Several "remounts" well past the 24h ceiling: never settles, never files.
    expect(await reconcileRun(db, clock, T0 + (DRAWER_CEILING_MINUTES + 60) * MIN, NOTE)).toBeNull();
    expect(await reconcileRun(db, clock, T0 + (DRAWER_CEILING_MINUTES + 600) * MIN, NOTE)).toBeNull();
    expect(await logs(db)).toHaveLength(0);
    expect(await readFocusRun(db)).not.toBeNull();

    // Stop, at last — but the elapsed time (well past RUNAWAY_MINUTES) is not a number to file.
    const stopped = await settleDrawerRun(db, clock, T0 + (DRAWER_CEILING_MINUTES + 600) * MIN, NOTE);

    expect(stopped).toEqual({ minutes: 0, unattended: true });
    expect(await logs(db)).toHaveLength(0);
    expect(await readFocusRun(db)).toBeNull();
  });

  it('files exactly at the runaway threshold, and nothing one minute past it', async () => {
    const db = await world();
    const run = startRun({ tenantId: GALA, taskId: 3, minutes: DRAWER_CEILING_MINUTES, breakMinutes: 0, now: T0, kind: 'drawer' });

    await saveFocusRun(db, run);
    expect(await settleDrawerRun(db, clock, T0 + RUNAWAY_MINUTES * MIN, NOTE)).toEqual({ minutes: RUNAWAY_MINUTES, unattended: false });

    const db2 = await world();

    await saveFocusRun(db2, startRun({ tenantId: GALA, taskId: 3, minutes: DRAWER_CEILING_MINUTES, breakMinutes: 0, now: T0, kind: 'drawer' }));
    expect(await settleDrawerRun(db2, clock, T0 + (RUNAWAY_MINUTES + 1) * MIN, NOTE)).toEqual({ minutes: 0, unattended: true });
  });

  it('leaves a Focus run alone — it answers nothing and files nothing', async () => {
    const { db, run } = await running({ logTime: false });

    expect(await settleDrawerRun(db, clock, T0 + 10 * MIN, NOTE)).toEqual({ minutes: 0, unattended: false });
    // The Focus run is untouched — still there, under its own rules.
    expect(await readFocusRun(db)).toEqual(run);
  });
});
