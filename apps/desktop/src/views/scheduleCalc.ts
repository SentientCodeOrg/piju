/**
 * The desktop's `ScheduleCalc` — every sum the schedule panel asks for, out of
 * `@piju/core` and the account's own projected vocabulary.
 *
 * ⚠️ SEVENTEEN MEMBERS, AND FIVE DELIBERATELY ABSENT. `ScheduleCalc` is a union
 * (`ScheduleBaseCalc & (ScheduleRepeatCalc | ScheduleCalcWithoutRepeat)`)
 * precisely so a client with no recurrence can leave `repeatChoiceOf`,
 * `repeatRuleFor`, `repeatLabel`, `ruleOf` and `weekdayList` out: there is no
 * recurrence table, no `task.recurrence` command and no rule on the wire
 * anywhere in `packages/core`, so this host has nothing to make them out of.
 * Four of the five is a compile error by design — see `SchedulePicker.tsx`'s
 * own ⚠️ on the union. The panel drops the repeat row with them, because the
 * mount passes `task.canRepeat: false` as well.
 *
 * ⚠️ NO SUM IS WRITTEN HERE THAT CORE ALREADY DOES. The two that are —
 * {@link durationFromEnd} and {@link clampDuration} — are the host's own
 * inverses of `endFromDuration`, ported line for line from
 * `resources/js/web/schedule/picker.ts:537` and `:557`, because the panel's end
 * rows hand back a clock face and the draft holds a length.
 */

import {
  focusCell,
  isoWeekdayOf,
  monthAround,
  monthGrid as coreMonthGrid,
  shiftYmd,
  stepMonth,
} from '@piju/core/when/calendar';
import { deviceClock, type Clock } from '@piju/core/when/clock';
import { clockLabel, clockTime, dayLabel } from '@piju/core/when/format';
import { REMINDER_OFFSETS } from '@piju/core/when/pick';
import {
  START_MINUTES,
  clampLength,
  endFromDuration,
  endSlots,
  minutesOf,
  narrow,
  reminderPast,
  timeSlots,
} from '@piju/core/when/time';
import type { ScheduleCalc } from '@piju/ui/components/app/schedule/SchedulePicker';
import { scheduleLabels } from '@piju/ui/schedule-labels';

/**
 * `TaskReminder::DEFAULT_ALL_DAY_HOUR`.
 *
 * ⚠️ A CONSTANT HERE BECAUSE THIS CLIENT CANNOT ASK. The web prints the
 * instance's real `TaskSettings::allDayHour()` into the chrome bundle; a device
 * that may be offline for a week has only the shipped default, and an instance
 * that has moved the hour will grey the wrong reminder rows until the feed
 * carries the setting.
 */
export const ALL_DAY_HOUR = 9;

/** A day, in minutes — `picker.ts`'s own `DAY_MINUTES`, unexported by core. */
const DAY_MINUTES = 1440;

/**
 * `picker.ts:537`. How long a block from `start` to `end` is, or null when the
 * end is not after the start. `24:00` is the end of the day, which is the one
 * field that spelling is legal in.
 */
export function durationFromEnd(start: string | null, end: string | null): number | null {
  const from = minutesOf(start);

  if (from === null) return null;

  const to = String(end) === '24:00' ? DAY_MINUTES : minutesOf(end);

  return to === null || to <= from ? null : to - from;
}

/**
 * `picker.ts:557`. How long a block MAY be, given where it starts — the floor
 * is the agenda's shortest block and the ceiling is the end of the day.
 *
 * @returns Null when there is no length to clamp.
 */
export function clampDuration(start: string | null, minutes: number | null): number | null {
  // ⚠️ `''` IS ONE OF THE THREE SPELLINGS OF NOTHING, and it reaches the
  // original from an emptied number input. The comparison is written against a
  // widened value rather than dropped: dropping it would let `Number('')`'s 0
  // through to `clampLength`, which floors it at `MIN_MINUTES`.
  const said: unknown = minutes;

  if (said === null || said === undefined || said === '') return null;

  const length = Number(minutes);

  if (!Number.isFinite(length)) return null;

  const from = minutesOf(start);

  return clampLength(length, from === null ? 0 : from);
}

/**
 * @param today The reader's own day — the one every row on this screen is
 *        already coloured against.
 * @param locale The account's language — `desktopLocale()` until one syncs.
 * @param first The reader's first day of the week (plan D10). Defaults to Monday.
 * @param clock `24h`/`12h` (plan D9). Defaults to `24h`.
 * @param now Injected so a test can hold the wall clock still.
 */
export function desktopScheduleCalc(
  today: string,
  locale: string,
  first: 1 | 6 | 7 = 1,
  clock: '24h' | '12h' = '24h',
  now: () => Date = () => new Date()
): ScheduleCalc {
  const said = scheduleLabels(locale);
  const device = deviceClock(undefined, now);
  // ⚠️ THE DAY IS THE HOST'S, THE TIME OF DAY IS THE DEVICE'S. `reminderPast`
  // greys the rows a reminder would already have passed, and it has to grey
  // them against the SAME "today" the screen's late chips were computed from —
  // `DesktopWork` takes that day as a prop and a session may supply it. A clock
  // that re-derived the day here would disagree with the rest of the screen.
  const zoneClock: Clock = { zone: device.zone, today: () => today, time: device.time };

  return {
    monthGrid: (year, month, todayYmd) => coreMonthGrid(year, month, todayYmd, first),
    focusCell,
    monthAround: (ymd) => monthAround(ymd, today),
    stepMonth,
    shiftYmd,
    isoWeekdayOf,
    monthName: said.monthName,
    weekdayName: said.weekdayName,
    // The picker guards every call behind a null check of its own; '' is what
    // a caller that did not would see, rather than the string "null".
    dateWord: (ymd) => (ymd === null ? '' : dayLabel(ymd, today, locale)),
    timeSlots,
    endSlots,
    // ⚠️ `hour12` IS PASSED, NOT LEFT TO THE DEVICE. Its default is the
    // RUNTIME's own `Intl`, which would match `9` against `9:00 PM` in a list
    // whose rows this calculator labels `21:00` — the web reads ONE locale for
    // the label and the match, and here that locale is the 24-hour face
    // `clockFace` draws. `parseTypedTime` reads `9pm` either way.
    narrow: (faces, query, offGrid) => narrow(faces, query, offGrid, clock === '12h'),
    // `clockTime` trims a `H:i:s` the feed may still send to the stored `H:i`
    // value; `clockLabel` is the reader's own face over it (plan D9).
    clockFace: (face) => clockLabel(clockTime(face), clock),
    endFromDuration,
    // ⚠️ AN ADAPTER, NOT A SIGNATURE CHANGE. Core takes a `Clock` — the one
    // place in the client that names a zone — while `ScheduleCalc` declares a
    // `Date`, which is what the browser's own picker has always passed. Core's
    // shape is swept against the original and stays as it is.
    reminderPast: (draft, offset, now, allDayHour) =>
      reminderPast(
        draft,
        offset,
        now === undefined ? zoneClock : deviceClock(zoneClock.zone, () => now),
        allDayHour ?? ALL_DAY_HOUR
      ),
    REMINDER_OFFSETS,
    START_MINUTES,
  };
}
