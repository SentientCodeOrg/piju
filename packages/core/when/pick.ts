/**
 * The vocabulary the When sheet offers.
 *
 * ⚠️ EVERY VALUE HERE COMPOSES A WRITE THE SERVER WILL TAKE. The presets are
 * not a taste decision: `ScheduleTask` validates `duration_minutes` between 5
 * and 1440 and `reminder_offset_minutes` against `TaskReminder::OFFSETS`
 * exactly, so a picker offering a value outside those lists is a picker that
 * queues a command guaranteed to be refused — offline, where the refusal
 * arrives hours later with nothing on screen connecting it to the tap.
 *
 * ⚠️ THE SHORTCUTS ARE COMPUTED FROM THE READER'S OWN TODAY, never from a
 * server date. A phone with no signal has no server clock, and "Monday" is a
 * question about where the reader is standing.
 */

import { addDays, nextWeekday } from './day';
import { datedDay, dayLabel, weekdayName } from './format';

/** `TaskReminder::OFFSETS`, in the same order, with 0 meaning on time. */
export const REMINDER_OFFSETS: readonly number[] = [0, 5, 30, 60, 1440, 2880, 10080];

/** `ScheduleTask`'s bounds on `duration_minutes`. */
export const MIN_DURATION = 5;
export const MAX_DURATION = 1440;

/**
 * Three, and then `Pick…`.
 *
 * ⚠️ THE FIRST CUT DREW FIVE PILLS OF EQUAL WEIGHT for something most people
 * set once. Three covers the meeting-shaped cases and the fourth control admits
 * it is the rare one, which is the same shape the reminder row takes.
 */
export const DURATION_PRESETS: readonly number[] = [30, 60, 90];

export interface DayShortcut {
  key: string;
  /** The word: `Today`, `Tomorrow`, `Monday`, `Next week`. */
  label: string;
  /** The date underneath it: `Fri 12 Sep`. */
  detail: string;
  day: string;
}

/**
 * The large targets that answer nearly every date somebody sets.
 *
 * ⚠️ EACH ONE CARRIES THE DATE IT MEANS. "Monday · 8 Sep" removes the one thing
 * a person actually hesitates over, and it is the difference between a
 * shortcut and a guess.
 *
 * ⚠️ AND NO TWO OF THEM ARE THE SAME DAY. On a Sunday the next Monday IS
 * tomorrow, and two adjacent buttons writing the same date is a control that
 * looks broken the moment somebody notices. The duplicate is dropped rather
 * than relabelled: four targets on most days and three on a Sunday is honest,
 * and `Pick a day…` is directly underneath either way.
 *
 * @param first The reader's first day of the week, as an ISO weekday (1|6|7)
 *   — plan D6. Defaults to Monday, which reproduces every existing caller's
 *   output unchanged; "the Monday shortcut stays Monday" at that default.
 */
export function dayShortcuts(today: string, first = 1): DayShortcut[] {
  // ⚠️ ISO `1`, NEVER `first` — plan §3: "the 'Monday' shortcut stays
  // Monday." Only the "next week" anchor below follows the reader's own
  // week start.
  const monday = nextWeekday(today, 1);
  const weekStart = nextWeekday(today, first);

  const wanted: { key: string; label: string; day: string }[] = [
    { key: 'today', label: dayLabel(today, today), day: today },
    { key: 'tomorrow', label: dayLabel(addDays(today, 1), today), day: addDays(today, 1) },
    { key: 'monday', label: weekdayName(monday), day: monday },
    { key: 'next-week', label: 'Next week', day: addDays(weekStart, 7) },
  ];

  const seen = new Set<string>();
  const shortcuts: DayShortcut[] = [];

  for (const one of wanted) {
    if (seen.has(one.day)) {
      continue;
    }

    seen.add(one.day);
    shortcuts.push({ ...one, detail: datedDay(one.day, today) });
  }

  return shortcuts;
}

/** Whether a duration the reader typed is one the server will take. */
export function isWritableDuration(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= MIN_DURATION && minutes <= MAX_DURATION;
}

/** Whether an offset is one of the seven. */
export function isWritableReminder(offset: number): boolean {
  return REMINDER_OFFSETS.includes(offset);
}
