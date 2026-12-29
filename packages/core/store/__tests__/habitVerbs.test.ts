/**
 * The habit verbs beside `habit.checkin`: each one's queue row and overlay,
 * and a habit made offline followed through its create — adopted, or struck.
 */
import { describe, expect, it } from 'vitest';

import {
  archiveHabit, checkInHabit, createHabit, noteHabit, pauseHabit, reorderHabits, skipHabit, updateHabit,
} from '../../actions/write';
import { habitsScreen } from '../../view/habits';
import type { BatchOutcome } from '../../wire/results';
import { readBatch } from '../../wire/results';
import type { HabitWireRow } from '../../wire/types';
import { fixedRandom, recorded, replaying } from '../../wire/__tests__/fixtures';
import { pull } from '../../wire/pull';
import { freshDb } from '../node';
import { buried, claim, entries, settle } from '../queue';
import { applyPull, type Applicable } from '../store';

const FROM = '2026-08-12';
const TODAY = '2026-09-23';

const row = (over: Partial<HabitWireRow> = {}): HabitWireRow => ({ id: 9, title: 'Stretch', streak: 2, days: '', ...over });

const page = (rows: HabitWireRow[]): Applicable => ({
  cursor: 'c1', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, habits: { from: FROM, rows },
});

async function held(rows: HabitWireRow[] = [row(), row({ id: 10, title: 'Read', goal: 20, unit: 'pages' })]) {
  const db = await freshDb();
  await applyPull(db, 1, page(rows));

  return db;
}

const screen = async (db: Awaited<ReturnType<typeof freshDb>>) => habitsScreen(db);
const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({ verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over });

describe('each habit verb', () => {
  it('create draws a -seq row at the end, expected from the day it starts, with a minted token', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', goal_kind: 'count', goal_target: 5, goal_unit_name: 'km', check_mode: 'manual', starts_on: TODAY, reward_enabled: true });
    const { rows } = await screen(db);
    const walk = rows[2];

    expect(rows.map((one) => one.id)).toEqual([9, 10, -made.seq]);
    expect([walk.title, walk.goalTarget, walk.goalUnitName, walk.checkMode, walk.reward.enabled, walk.streak]).toEqual(['Walk', 5, 'km', 'manual', true, 0]);
    expect(walk.week.map((day) => day.canToggle)).toEqual([false, false, true, false, false, false, false]);
    expect((await entries(db, 1))[0]).toMatchObject({ type: 'habit.create', tenantId: 1 });
    expect(typeof (await entries(db, 1))[0].args.client_token).toBe('string');
  });

  it('update lays only the fields it sends over the row', async () => {
    const db = await held();
    await updateHabit(db, 10, { title: 'Read more', goal_kind: 'binary' });

    const read = (await screen(db)).rows[1];
    expect([read.title, read.goalTarget, read.goalUnitName, read.streak]).toEqual(['Read more', null, null, 2]);
    expect((await entries(db, 1))[0].args).toEqual({ title: 'Read more', goal_kind: 'binary', habit_id: 10 });
  });

  it('archive moves a habit under Archived until the pull, and restore brings it back', async () => {
    const db = await held();

    await archiveHabit(db, 9, true);
    expect((await screen(db)).rows.map((one) => one.id)).toEqual([10]);
    expect((await screen(db)).archived).toEqual([{ id: 9, title: 'Stretch', endsOn: null, archivedAt: null, ended: false }]);

    await archiveHabit(db, 9, false);
    expect((await screen(db)).rows.map((one) => one.id)).toEqual([9, 10]);
    expect((await entries(db, 1)).map((entry) => entry.type)).toEqual(['habit.archive', 'habit.restore']);
  });

  it('skip marks an expected day skipped, never a kept one', async () => {
    const db = await held();

    await skipHabit(db, 9, TODAY);
    expect((await screen(db)).rows[0].todaySkipped).toBe(true);

    await checkInHabit(db, 1, 10, '2026-09-22', 20);
    await skipHabit(db, 10, '2026-09-22');
    expect((await screen(db)).rows[1].week[1]).toMatchObject({ kept: true, skipped: false });
  });

  it('pause sets and clears the day; reorder states the order; a note is queued', async () => {
    const db = await held();

    await pauseHabit(db, 9, '2026-10-01');
    expect((await screen(db)).rows[0].pausedUntil).toBe('2026-10-01');
    await pauseHabit(db, 9, null);
    expect((await screen(db)).rows[0].pausedUntil).toBeNull();

    await reorderHabits(db, [10, 9]);
    expect((await screen(db)).rows.map((one) => one.id)).toEqual([10, 9]);

    await noteHabit(db, 9, TODAY, 'Easy');
    expect((await entries(db, 1)).at(-1)!.args).toEqual({ habit_id: 9, day: TODAY, note: 'Easy' });
  });

  it('are laid back over the pull that replaces the set', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', starts_on: TODAY });
    await updateHabit(db, 9, { title: 'Stretch well' });

    await applyPull(db, 1, page([row()]));

    expect((await screen(db)).rows.map((one) => [one.id, one.title])).toEqual([[9, 'Stretch well'], [-made.seq, 'Walk']]);
  });

  it('read as ordinary results in the recorded answer', () => {
    expect(readBatch(recorded.commandsHabitVerbs).results.map((one) => [one.type, one.status])).toEqual([
      ['habit.create', 'ok'], ['habit.update', 'ok'], ['habit.skip', 'ok'], ['habit.note', 'ok'],
      ['habit.pause', 'ok'], ['habit.reorder', 'ok'], ['habit.archive', 'ok'], ['habit.restore', 'ok'],
    ]);
    expect(readBatch(recorded.commandsHabitVerbs).results[0]).toMatchObject({ data: { habit_id: expect.any(Number) } });
  });
});

describe('what the feed adds for the form and the tab', () => {
  it('carries the Habits switch, on until a feed says off', async () => {
    const db = await held();
    expect((await screen(db)).enabled).toBe(true);

    await applyPull(db, 1, { ...page([row()]), habits: { from: FROM, enabled: false, rows: [row()] } });
    expect((await screen(db)).enabled).toBe(false);

    await applyPull(db, 1, { ...page([row()]), habits: { from: FROM, enabled: true, rows: [row()] } });
    expect((await screen(db)).enabled).toBe(true);
  });

  it("draws each habit's settings for the edit form, and an update lays new ones over them", async () => {
    const db = await held([row({ schedule: { times_per_week: 3 }, duration: 30, reminders: ['07:30'], reward: { unit: 5, balance: 0 } })]);
    const [before] = (await screen(db)).rows;

    expect([before.frequency, before.schedule, before.durationKind, before.durationDays, before.reminders, before.reward.unit])
      .toEqual(['weekly', { times_per_week: 3 }, 'days', 30, ['07:30'], 5]);

    await updateHabit(db, 9, { title: 'Stretch', frequency: 'daily', schedule: { days: [1, 2, 3, 4, 5, 6, 7] }, duration_kind: 'custom', ends_on: '2026-12-31', reminders: [], reward_unit: 10 });
    const [after] = (await screen(db)).rows;

    expect([after.frequency, after.durationKind, after.endsOn, after.reminders, after.reward.unit])
      .toEqual(['daily', 'custom', '2026-12-31', [], 10]);
  });
});

describe('a habit made offline', () => {
  it('holds what names it until the create settles, then re-aims all of it at the real id', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', starts_on: TODAY });
    await checkInHabit(db, 1, -made.seq, TODAY, 1);
    await updateHabit(db, -made.seq, { title: 'Walk far' });
    await noteHabit(db, -made.seq, TODAY, 'Easy');
    await skipHabit(db, -made.seq, TODAY);
    await pauseHabit(db, -made.seq, null);
    await archiveHabit(db, -made.seq, true);
    await archiveHabit(db, -made.seq, false);
    await reorderHabits(db, [-made.seq, 9, 10]);

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // Cut after the create: sent together, the check-in would name a habit the server has not made.
    expect(claimed!.commands.map((command) => command.type)).toEqual(['habit.create']);

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'habit.create', status: 'ok', data: { habit_id: 55 } }],
    }));

    const { rows } = await screen(db);
    expect(rows.map((one) => [one.id, one.title])).toEqual([[55, 'Walk far'], [9, 'Stretch'], [10, 'Read']]);
    expect((await entries(db, 1)).map((entry) => entry.args.habit_id ?? entry.args.habit_ids)).toEqual([55, 55, 55, 55, 55, 55, 55, [55, 9, 10]]);
  });

  it('adopted after the pull already brought the real row, leaves one row, not two', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', starts_on: TODAY });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await applyPull(db, 1, page([row(), row({ id: 10, title: 'Read' }), row({ id: 55, title: 'Walk' })]));
    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'habit.create', status: 'ok', data: { habit_id: 55 } }],
    }));

    expect((await screen(db)).rows.map((one) => one.id)).toEqual([9, 10, 55]);
  });

  it('refused, goes with every verb that names it, and out of the order', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', starts_on: TODAY });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await checkInHabit(db, 1, -made.seq, TODAY, 1);
    await pauseHabit(db, 9, null);
    await reorderHabits(db, [10, -made.seq, 9]);

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: `c${made.seq}`, type: 'habit.create', status: 'error', error: { code: 'invalid_args', message: 'no', http_status: 422 } }],
    }));

    // The queued order still stands, less the habit that never came to be.
    expect((await screen(db)).rows.map((one) => one.id)).toEqual([10, 9]);
    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args.habit_ids])).toEqual([['habit.pause', undefined], ['habit.reorder', [10, 9]]]);
    expect((await buried(db, 1)).map((one) => `${one.type}:${one.reason}`)).toEqual(['habit.create:refused', 'habit.checkin:orphaned']);
  });
});

describe("today's note", () => {
  const notes = async (db: Awaited<ReturnType<typeof freshDb>>) => (await screen(db)).rows.map((one) => one.todayNote);

  it('draws at once, trimmed; a second save edits it; blank clears it', async () => {
    const db = await held();

    await noteHabit(db, 9, TODAY, '  Easy  ');
    expect(await notes(db)).toEqual(['Easy', null]);

    await noteHabit(db, 10, TODAY, 'Twenty');
    await noteHabit(db, 9, TODAY, 'Easy, then hard');
    expect(await notes(db)).toEqual(['Easy, then hard', 'Twenty']);

    await noteHabit(db, 9, TODAY, '   ');
    expect(await notes(db)).toEqual([null, 'Twenty']);
  });

  it("an older day's note is the diary's and draws nothing; a later day starts afresh", async () => {
    const db = await held();
    await applyPull(db, 1, { ...page([row(), row({ id: 10, title: 'Read' })]), habitNotes: { day: TODAY, notes: { 10: 'Twenty' } } });

    await noteHabit(db, 9, '2026-09-22', 'Yesterday');
    expect(await notes(db)).toEqual([null, 'Twenty']);

    await noteHabit(db, 9, '2026-09-24', 'Tomorrow, offline');
    // The feed's today is still the 23rd.
    expect(await notes(db)).toEqual([null, null]);
  });

  it("comes whole from the feed, only for the reader's today, and a queued note is laid back over it", async () => {
    const db = await held();

    await applyPull(db, 1, { ...page([row(), row({ id: 10, title: 'Read' })]), habitNotes: { day: '2026-09-22', notes: { 9: 'Stale' } } });
    expect(await notes(db)).toEqual([null, null]);

    await noteHabit(db, 10, TODAY, 'Mine, unsent');
    await applyPull(db, 1, { ...page([row(), row({ id: 10, title: 'Read' })]), habitNotes: { day: TODAY, notes: { 9: 'From the web' } } });
    expect(await notes(db)).toEqual(['From the web', 'Mine, unsent']);

    // Absent: kept as it was.
    await applyPull(db, 1, page([row(), row({ id: 10, title: 'Read' })]));
    expect(await notes(db)).toEqual(['From the web', 'Mine, unsent']);
  });

  it('follows a habit made offline to its real id', async () => {
    const db = await held();
    const made = await createHabit(db, { title: 'Walk', starts_on: TODAY });
    await noteHabit(db, -made.seq, TODAY, 'Easy');

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    await settle(db, claimed!, outcome({ results: [{ id: `c${made.seq}`, type: 'habit.create', status: 'ok', data: { habit_id: 77 } }] }));

    expect((await screen(db)).rows.find((one) => one.id === 77)?.todayNote).toBe('Easy');
  });

  it('lands the recorded habit_notes', async () => {
    const db = await held();
    const walked = await pull(replaying([recorded.syncWithHabitNotes]).transport, { tenantId: 1, cursor: 'c0' });
    const { day, notes: sent } = walked.habitNotes!;

    await applyPull(db, 1, { ...page([row({ id: 1 })]), habitNotes: { day: TODAY, notes: sent } });

    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await screen(db)).rows[0].todayNote).toBe('Loose hips');
  });
});

