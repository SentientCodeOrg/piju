/**
 * C of the phone's web-parity plan (D14/D15): the feed's `habits`, the
 * `habits` table (V28), `habit.checkin`'s queue row and its tick-only overlay.
 */

import { describe, expect, it } from 'vitest';

import { checkInHabit } from '../../actions/write';
import { freshDb } from '../../store/node';
import { entries } from '../../store/queue';
import { applyPull, forgetEverything, type Applicable } from '../../store/store';
import { pull } from '../../wire/pull';
import { readBatch } from '../../wire/results';
import type { HabitWireRow, HabitsWire } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import balanceLabels from '../fixtures/habit-balance-labels.json';
import { formatBalance, habitsScreen, tapAmount } from '../habits';

// Wed 23 Sep; the window runs 12 Aug (today − 42) to Sun 27 Sep: 47 codes.
const TODAY = '2026-09-23';
const FROM = '2026-08-12';

// Expected every day; 21 and 22 Sep kept, 20 Sep skipped; today on is trimmed.
const CODES: (number | null)[] = Array.from({ length: 42 }, (_, at) => (at === 39 ? -1 : at === 40 || at === 41 ? 1 : 0));
const encode = (codes: (number | null)[]) => codes.map((code) => (code === null ? '' : String(code))).join(',');

const row = (over: Partial<HabitWireRow> = {}): HabitWireRow => ({
  id: 9, title: 'Stretch', streak: 2, days: encode(CODES), ...over,
});

const page = (habits: HabitsWire | undefined): Applicable => ({
  cursor: 'c1', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, habits,
});

const screenOf = async (db: Awaited<ReturnType<typeof freshDb>>) => (await habitsScreen(db)).rows;

async function held(habits: HabitsWire = { from: FROM, rows: [row()] }) {
  const db = await freshDb();
  await applyPull(db, 1, page(habits));

  return db;
}

describe('the habits the feed sends', () => {
  it('are stored whole and replaced whole; an absent key leaves them alone', async () => {
    const db = await held({ from: FROM, rows: [row(), row({ id: 10, title: 'Read' })] });
    expect((await screenOf(db)).map((one) => one.title)).toEqual(['Stretch', 'Read']);

    await applyPull(db, 1, page(undefined));
    expect(await screenOf(db)).toHaveLength(2);

    await applyPull(db, 1, page({ from: FROM, rows: [row({ id: 10, title: 'Read' })] }));
    expect((await screenOf(db)).map((one) => one.id)).toEqual([10]);

    await forgetEverything(db);
    expect(await screenOf(db)).toEqual([]);
  });

  it('decode from the recorded answer and its commands read as ordinary results', async () => {
    const db = await freshDb();
    await applyPull(db, 1, await pull(async () => recorded.syncWithHabits, { tenantId: 1 }));

    expect((await screenOf(db))[0].title).toBe('Stretch');
    expect(readBatch(recorded.commandsHabitCheckin).results.map((one) => [one.type, one.status]))
      .toEqual([['habit.checkin', 'ok'], ['habit.checkin', 'error']]);
  });
});

describe('the Habits screen', () => {
  it("takes the reader's today from the feed, not the device", async () => {
    expect((await habitsScreen(await held())).today).toBe(TODAY);
    expect((await habitsScreen(await freshDb())).today).toBeNull();
  });

  it('draws the week and month from the codes, with streaks as the server sent them', async () => {
    const [habit] = await screenOf(await held());

    expect(habit.week.map((day) => day.day)).toEqual(['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27']);
    expect(habit.week.map((day) => day.kept)).toEqual([true, true, false, false, false, false, false]);
    // D15: past and present days toggle, future ones never.
    expect(habit.week.map((day) => day.canToggle)).toEqual([true, true, true, false, false, false, false]);
    expect(habit.month).toHaveLength(43);
    expect(habit.month.find((day) => day.day === '2026-09-20')).toMatchObject({ kept: false, amount: 0 });
    expect(habit.streak).toBe(2);
  });

  it('turns a tap into the absolute amount the web container would have posted', async () => {
    const db = await held({
      from: FROM,
      rows: [row(), row({ id: 10, goal: 4 }), row({ id: 11, goal: 4, mode: 'complete_all' }), row({ id: 12, goal: 4, mode: 'manual' })],
    });
    const [binary, auto, all, manual] = await screenOf(db);

    expect(tapAmount(binary, '2026-09-22')).toBe(0);
    expect(tapAmount(binary, '2026-09-23')).toBe(1);
    expect(tapAmount(binary, '2026-09-24')).toBeNull();
    expect(tapAmount(auto, '2026-09-22')).toBe(2);
    expect(tapAmount(all, '2026-09-23')).toBe(4);
    expect(tapAmount(manual, '2026-09-23')).toBeNull();
  });
});

describe('habit.checkin', () => {
  it('queues the named day and predicts only the tick', async () => {
    const db = await held();

    await checkInHabit(db, 1, 9, '2026-09-19', 1);

    expect((await entries(db)).map((entry) => [entry.type, entry.args])).toEqual([
      ['habit.checkin', { habit_id: 9, day: '2026-09-19', amount: 1 }],
    ]);
    const [habit] = await screenOf(db);
    expect(habit.month.find((day) => day.day === '2026-09-19')?.kept).toBe(true);
    expect(habit.streak).toBe(2);
  });

  it('stays on the day ticked when the phone opens the next morning, and survives a stale pull', async () => {
    const db = await held();

    await checkInHabit(db, 1, 9, TODAY, 1);
    await applyPull(db, 1, page({ from: FROM, rows: [row()] }));

    await applyPull(db, 1, page({ from: '2026-08-13', rows: [row({ days: encode(CODES.slice(1)) })] }));
    const [tomorrow] = await screenOf(db);
    expect(tomorrow.week.find((day) => day.day === TODAY)?.kept).toBe(true);
    expect(tomorrow.week.find((day) => day.isToday)?.kept).toBe(false);
    expect((await entries(db))[0].args.day).toBe(TODAY);
  });

  it('leaves a day the habit does not expect alone', async () => {
    const db = await held({ from: FROM, rows: [row({ days: encode(CODES.map((code, at) => (at === 38 ? null : code))) })] });

    await checkInHabit(db, 1, 9, '2026-09-19', 1);

    expect((await screenOf(db))[0].month.some((day) => day.day === '2026-09-19')).toBe(false);
  });
});

describe('habit-balance-labels.json, recorded from HabitReward::format()', () => {
  it('formats every balance as the server labels it: currency, sign and thousands', () => {
    for (const { balance, currency, label } of balanceLabels) {
      expect(formatBalance(balance, currency), `${balance} ${currency}`).toBe(label);
    }
  });

  it('draws a stash in the currency the feed names, EUR when it names none', async () => {
    const db = await held({ from: FROM, rows: [row({ reward: { unit: 25, balance: -2500 } })] });
    expect((await screenOf(db))[0].reward.balanceLabel).toBe('-€2,500');

    await applyPull(db, 1, page({ from: FROM, currency: 'CHF', rows: [row({ reward: { unit: 25, balance: 1234567 } })] }));
    expect((await screenOf(db))[0].reward.balanceLabel).toBe('CHF 1,234,567');
  });
});
