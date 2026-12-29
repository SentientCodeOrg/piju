/**
 * Habits — the stored `habits` rows drawn as `HabitsView`'s `HabitRow`s
 * (C of dev-docs/2026-09-23-mobile-web-parity.md, D14/D15).
 *
 * ⚠️ NO HABIT MATHS HERE. Which days are expected, the streak and the stash
 * are `HabitService::wire()`'s; this reads its day codes (`null` not expected,
 * `-1` skipped, else the amount) and says only whether an amount meets the
 * goal — the tick `habit.checkin` predicts. A day past the stored codes
 * reads as expected and untouched (the server trims trailing zeros).
 *
 * ⚠️ ANY PAST OR PRESENT EXPECTED DAY TOGGLES (D15), unlike the web's strip,
 * where only today does. A future day never does.
 *
 * Tier A: no React, no DOM.
 */

import type { Db } from '../store/db';
import { habitsCurrency, habitsEnabled, storedHabitNotes, storedHabits, type StoredHabit } from '../store/store';
import { addDays, daysBetween, weekStart } from '../when/day';

/** How far back the month strip reaches — `HabitService::MONTH_SPAN_DAYS`. */
const MONTH_SPAN_DAYS = 42;

/** `HabitRow` (`@piju/ui/components/app/HabitsView`) as far as this store can fill it. */
export interface HabitScreenRow {
  id: number;
  tenantId: number;
  title: string;
  color: string | null;
  frequency: 'daily' | 'weekly' | 'interval';
  schedule: { days?: number[]; times_per_week?: number; every?: number };
  goalKind: 'binary' | 'count';
  goalTarget: number | null;
  goalUnitName: string | null;
  checkMode: 'auto' | 'manual' | 'complete_all';
  durationKind: 'forever' | 'days' | 'custom';
  durationDays: number | null;
  startsOn: null;
  endsOn: string | null;
  reminders: string[];
  streak: number;
  streakLongest: number;
  week: { day: string; expected: boolean; kept: boolean; met: boolean; amount: number; skipped: boolean; isToday: boolean; canToggle: boolean }[];
  month: { day: string; kept: boolean; met: boolean; amount: number; isToday: boolean }[];
  todayAmount: number;
  todayNote: string | null;
  todayMet: boolean;
  todaySkipped: boolean;
  pausedUntil: string | null;
  countProgress: { amount: number; target: number; label: string } | null;
  reward: { enabled: boolean; unit: number; aim: string | null; target: number | null; balance: number; balanceLabel: string; progress: number | null };
  quoteToday: string | null;
}

export function codeOn(habit: StoredHabit, day: string): number | null {
  const index = daysBetween(habit.from, day);

  if (index < 0) return null;

  return index < habit.days.length ? habit.days[index] : 0;
}

/** Whether `amount` keeps the day — `HabitService::isMet()`. */
/** `HabitReward::SYMBOLS` — an unknown code reads as EUR, as the server's does. */
const BALANCE_SYMBOLS: Readonly<Record<string, string>> = { EUR: '€', USD: '$', GBP: '£', CHF: 'CHF ', JPY: '¥', CAD: 'C$', AUD: 'A$' };

/**
 * A stash balance as `HabitReward::format()` writes it: sign, symbol, whole
 * units with `,` thousands. The feed sends no label (the first page's budget);
 * `view/fixtures/habit-balance-labels.json` is recorded from the PHP side.
 */
export function formatBalance(balance: number, currency = 'EUR'): string {
  const symbol = BALANCE_SYMBOLS[currency.trim().toUpperCase()] ?? '€';

  return `${balance < 0 ? '-' : ''}${symbol}${String(Math.abs(Math.round(balance))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

export function meets(goal: number | null, amount: number): boolean {
  return amount >= (goal ?? 1);
}

/** `todayNote` is `habit_notes`' for this habit on `today` — the caller has checked the day. */
export function habitRow(habit: StoredHabit, today: string, currency = 'EUR', todayNote: string | null = null): HabitScreenRow {
  const goal = habit.goal ?? null;
  const unit = habit.unit ?? null;
  const monday = weekStart(today);
  const week = Array.from({ length: 7 }, (_, at) => {
    const day = addDays(monday, at);
    const code = codeOn(habit, day);
    const amount = code !== null && code > 0 ? code : 0;
    const kept = meets(goal, amount);

    return {
      day, expected: code !== null && code !== -1, kept, met: kept, amount, skipped: code === -1,
      isToday: day === today, canToggle: day <= today && code !== null,
    };
  });
  const month = Array.from({ length: MONTH_SPAN_DAYS + 1 }, (_, at) => addDays(today, at - MONTH_SPAN_DAYS))
    .flatMap((day) => {
      const code = codeOn(habit, day);
      const amount = code !== null && code > 0 ? code : 0;

      return code === null ? [] : [{ day, kept: meets(goal, amount), met: meets(goal, amount), amount, isToday: day === today }];
    });
  const todayCode = codeOn(habit, today);
  const todayAmount = todayCode !== null && todayCode > 0 ? todayCode : 0;
  const reward = habit.reward ?? null;

  return {
    id: habit.id,
    tenantId: habit.tenantId,
    title: habit.title,
    color: habit.color ?? null,
    frequency: habit.schedule?.times_per_week !== undefined ? 'weekly' : habit.schedule?.every !== undefined ? 'interval' : 'daily',
    schedule: habit.schedule ?? { days: [1, 2, 3, 4, 5, 6, 7] },
    goalKind: goal === null ? 'binary' : 'count',
    goalTarget: goal,
    goalUnitName: unit,
    checkMode: habit.mode ?? 'auto',
    durationKind: habit.duration !== undefined ? 'days' : habit.ends !== undefined ? 'custom' : 'forever',
    durationDays: habit.duration ?? null,
    startsOn: null,
    endsOn: habit.ends ?? null,
    reminders: habit.reminders ?? [],
    streak: habit.streak,
    // Not drawn by `HabitsView`, so not sent (the first page's budget).
    streakLongest: habit.streak,
    week,
    month,
    todayAmount,
    todayNote,
    todayMet: todayCode !== -1 && meets(goal, todayAmount),
    todaySkipped: todayCode === -1,
    pausedUntil: habit.paused ?? null,
    countProgress: goal === null
      ? null
      : { amount: todayAmount, target: goal, label: `${todayAmount}/${goal}${unit ? ` ${unit}` : ''}` },
    reward: reward === null
      ? { enabled: false, unit: 10, aim: null, target: null, balance: 0, balanceLabel: '', progress: null }
      : {
        enabled: true, unit: reward.unit ?? 10, aim: reward.aim ?? null, target: reward.target ?? null, balance: reward.balance, balanceLabel: formatBalance(reward.balance, currency),
        progress: reward.target !== undefined && reward.target > 0 ? Math.max(0, Math.min(1, reward.balance / reward.target)) : null,
      },
    quoteToday: habit.quote ?? null,
  };
}

/**
 * Every stored habit, drawn for the READER'S today — the feed's `from` + 42,
 * never the device clock: a phone a zone ahead would otherwise name a day the
 * server refuses as future, and one behind would tick yesterday as today.
 * `today` is null until a pull has sent any habit.
 */
export async function habitsScreen(db: Db): Promise<{
  /** The account's Habits switch — a host hides the tab when it is off. */
  enabled: boolean;
  today: string | null;
  rows: HabitScreenRow[];
  /** Archived on this device since the last pull (the feed sends active habits only), so they can be restored. */
  archived: { id: number; title: string; endsOn: null; archivedAt: null; ended: false }[];
}> {
  const stored = await storedHabits(db);
  const today = stored.length === 0 ? null : addDays(stored[0].from, MONTH_SPAN_DAYS);
  const active = stored.filter((habit) => habit.archived !== true);
  const currency = await habitsCurrency(db);
  const notes = await storedHabitNotes(db);
  const noteOf = (id: number): string | null => (notes.day === today ? notes.notes[String(id)] ?? null : null);

  return {
    enabled: await habitsEnabled(db),
    today,
    rows: today === null ? [] : active.map((habit) => habitRow(habit, today, currency, noteOf(habit.id))),
    archived: stored.filter((habit) => habit.archived === true)
      .map((habit) => ({ id: habit.id, title: habit.title, endsOn: null, archivedAt: null, ended: false })),
  };
}

/**
 * The absolute amount a tap on `day` states — the web container's
 * `onToggleToday` turned into `habit.checkin`'s terms: a skipped or kept day
 * goes back to 0, an auto count climbs by one, "complete all" jumps to the
 * target, a yes/no is 1. A manual count is typed, so a tap states nothing.
 */
export function tapAmount(row: HabitScreenRow, day: string): number | null {
  const cell = row.week.find((one) => one.day === day);

  if (cell === undefined || !cell.canToggle) return null;
  if (cell.skipped) return 0;
  if (row.goalTarget !== null && row.checkMode === 'auto') return cell.amount + 1;
  if (cell.kept) return 0;
  if (row.goalTarget === null) return 1;

  return row.checkMode === 'complete_all' ? row.goalTarget : null;
}
