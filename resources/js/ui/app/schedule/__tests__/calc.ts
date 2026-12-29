/**
 * A `ScheduleCalc` for the suites in this directory.
 *
 * ⚠️ IT IS A TEST DOUBLE AND IT IS NOT A SECOND CALCULATOR. The real one is
 * `web/schedule/picker.ts`'s pure half, pinned by
 * `web/schedule/__tests__/picker.test.ts` (1,502 lines) and reached in the
 * product through `web/seams.ts`'s `schedulePicker()`; §21.2 of the props
 * contract is explicit that there is ONE of it and that page 8 adds none. What
 * these suites are for is the RENDERING and the KEYBOARD — the half that IS
 * duplicated, and the half a screenshot and a keypress can see. So this file
 * answers in the same shapes the real one does, deterministically (no `Intl`,
 * no wall clock), and every suite here asserts what the components DID with an
 * answer rather than what the answer was.
 *
 * Nothing under `__tests__/` ships: `TierAStaysPortableTest` skips the
 * directory outright and `TheBundleKeepsTheTestsOutTest` holds it to that.
 */

import type {
  NormalRepeatRule,
  RepeatRuleLike,
  ScheduleCalc,
  ScheduleDraftLike,
  ScheduleMonthCell,
} from '../SchedulePicker';
import type { ScheduleRepeatCalc } from '../ScheduleRepeat';

/** The day every suite here is written against. A Monday. */
export const TODAY = '2026-09-07';

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function ymd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseYmd(value: string | null): Date | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').slice(0, 10));

  if (parts === null) return null;

  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));

  return date.getMonth() === Number(parts[2]) - 1 ? date : null;
}

function shift(from: Date, days: number): Date {
  const moved = new Date(from.getTime());

  moved.setDate(moved.getDate() + days);

  return moved;
}

function minutesOf(face: string | null): number | null {
  const parts = /^(\d{2}):(\d{2})$/.exec(String(face ?? ''));

  if (parts === null) return null;

  return Number(parts[1]) * 60 + Number(parts[2]);
}

function hhmm(minutes: number): string {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

function weekdayList(csv: string | null): number[] {
  const seen: number[] = [];

  String(csv ?? '')
    .split(',')
    .map((part) => Number(part.trim()))
    .forEach((day) => {
      if (Number.isInteger(day) && day >= 1 && day <= 7 && !seen.includes(day)) seen.push(day);
    });

  return seen.sort((a, b) => a - b);
}

function ruleOf(rule: RepeatRuleLike | null): NormalRepeatRule {
  const given = rule ?? {};

  return {
    frequency: given.frequency == null || given.frequency === '' ? null : String(given.frequency),
    interval: Number(given.interval ?? 1) || 1,
    weekdays: weekdayList(
      Array.isArray(given.weekdays) ? given.weekdays.join(',') : (given.weekdays ?? null)
    ).join(','),
    mode: given.mode == null || given.mode === '' ? 'after_completion' : String(given.mode),
    ends_on: given.ends_on == null || given.ends_on === '' ? null : String(given.ends_on),
    max_occurrences:
      given.max_occurrences == null || given.max_occurrences === ''
        ? null
        : Number(given.max_occurrences),
  };
}

function parseTypedTime(text: string): string | null {
  const raw = String(text ?? '').trim();

  if (raw === '') return null;

  let meridiem: string | null = null;
  const body = raw
    .replace(/\s*(am|pm)$/i, (whole, half: string) => {
      meridiem = half.toLowerCase();

      return '';
    })
    .trim();

  let hour: number;
  let minute: number;
  const split = /^(\d{1,2})\s*[:.,hH]\s*(\d{1,2})$/.exec(body);

  if (split !== null) {
    hour = Number(split[1]);
    minute = Number(split[2]);
  } else {
    const bare = /^(\d{1,4})$/.exec(body);

    if (bare === null) return null;

    if (bare[1].length <= 2) {
      hour = Number(bare[1]);
      minute = 0;
    } else {
      const padded = bare[1].padStart(4, '0');

      hour = Number(padded.slice(0, 2));
      minute = Number(padded.slice(2));
    }
  }

  if (meridiem !== null) {
    // `13pm` is a mistype, and answering it with 13:00 would be the list
    // quietly choosing what the box refused.
    if (hour > 12) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }

  if (hour > 23 || minute > 59) return null;

  return `${pad2(hour)}:${pad2(minute)}`;
}

export interface FakeCalcOptions {
  /** Which offsets `reminderPast` should call late. Records what it was asked. */
  pastOffsets?: number[];
  /** Every `reminderPast` call, so a suite can prove the all-day hour reached it. */
  reminderCalls?: Array<{ offset: number | null; allDayHour: number | undefined }>;
}

/**
 * ⚠️ THE INTERSECTION, NOT JUST `ScheduleCalc`. `ScheduleCalc` is a union —
 * all five repeat members or none, because a client built on `packages/core`
 * has no recurrence to make them out of — but every suite in this directory,
 * including `ScheduleRepeat.test.tsx`, hands this whole object over and needs
 * the arm that has them. It always builds every member below; the
 * intersection only says so to the type checker too. The one suite that wants
 * the other arm, `SchedulePickerCalcWithoutRepeat.test.tsx`, destructures the
 * five off this answer rather than faking a second calculator.
 */
export function fakeCalc(options: FakeCalcOptions = {}): ScheduleCalc & ScheduleRepeatCalc {
  const past = options.pastOffsets ?? [];

  return {
    monthGrid(year, month, todayYmd): ScheduleMonthCell[] {
      const first = new Date(year, month - 1, 1);
      const lead = (first.getDay() + 6) % 7;
      const start = shift(first, -lead);
      const cells: ScheduleMonthCell[] = [];

      for (let index = 0; index < 42; index += 1) {
        const date = shift(start, index);
        const iso = ymd(date);

        cells.push({
          ymd: iso,
          day: date.getDate(),
          inMonth: date.getFullYear() === year && date.getMonth() === month - 1,
          isToday: iso === todayYmd,
        });
      }

      return cells;
    },

    focusCell(cells, wanted, here) {
      const holds = (iso: string | null): boolean =>
        iso !== null && cells.some((cell) => cell.ymd === iso);

      if (holds(wanted)) return wanted;

      const inMonth = cells.filter((cell) => cell.inMonth);

      if (inMonth.some((cell) => cell.ymd === here)) return here;
      if (inMonth.length !== 0) return inMonth[0].ymd;

      return cells.length !== 0 ? cells[0].ymd : null;
    },

    monthAround(value) {
      const date = parseYmd(value) ?? (parseYmd(TODAY) as Date);

      return { year: date.getFullYear(), month: date.getMonth() + 1 };
    },

    stepMonth(year, month, by) {
      const moved = new Date(year, month - 1 + by, 1);

      return { year: moved.getFullYear(), month: moved.getMonth() + 1 };
    },

    shiftYmd(from, days) {
      const at = parseYmd(from);

      return at === null ? null : ymd(shift(at, days));
    },

    isoWeekdayOf(value) {
      const date = parseYmd(value);

      return date === null ? null : ((date.getDay() + 6) % 7) + 1;
    },

    // Deterministic on purpose: a locale-formatted month would make these
    // suites depend on the machine's ICU data.
    monthName: (year, month) => `${year}-${pad2(month)}`,
    weekdayName: (iso) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][iso - 1],
    dateWord: (value) => (value === null ? '' : `said:${value}`),

    timeSlots(step) {
      const size = step ?? 30;
      const slots: string[] = [];

      for (let minutes = 0; minutes < 1440; minutes += size) slots.push(hhmm(minutes));

      return slots;
    },

    endSlots(startHhmm) {
      const from = minutesOf(startHhmm);

      if (from === null) return [];

      const faces: string[] = [];

      for (let at = from + 15; at < 1440; at += 15) faces.push(hhmm(at));
      faces.push('24:00');

      return faces;
    },

    narrow(faces, query, offGrid) {
      const text = String(query ?? '').trim();

      if (text === '') return faces;

      const exact = parseTypedTime(text);
      const digits = text.replace(/[^0-9]/g, '');
      const offerable = exact !== null && (offGrid || faces.includes(exact));

      if (/(am|pm)\s*$/i.test(text)) return offerable ? [exact as string] : [];

      const hits = faces.filter((face) => {
        const flat = face.replace(':', '');

        return (
          digits !== '' &&
          (flat.indexOf(digits) === 0 ||
            (digits.length % 2 === 1 && flat.indexOf(`0${digits}`) === 0))
        );
      });

      if (offerable) {
        const at = hits.indexOf(exact as string);

        if (at !== -1) hits.splice(at, 1);

        hits.unshift(exact as string);
      }

      return hits;
    },

    clockFace: (face) => String(face ?? ''),

    endFromDuration(startHhmm, minutes) {
      const from = minutesOf(startHhmm);
      const length = Number(minutes);

      if (from === null || !Number.isFinite(length) || length <= 0) return null;

      const at = Math.min(1440, from + length);

      return at === 1440 ? '24:00' : hhmm(at);
    },

    repeatChoiceOf(rule, dueYmd) {
      const normal = ruleOf(rule);

      if (normal.frequency === null) return 'none';
      if (normal.interval > 1 || normal.max_occurrences !== null) return 'custom';

      const days = weekdayList(normal.weekdays);

      if (normal.frequency === 'weekly') {
        if (days.length === 0) return 'weekly';
        if (days.join(',') === '1,2,3,4,5') return 'weekdays';

        const due = parseYmd(dueYmd);
        const iso = due === null ? null : ((due.getDay() + 6) % 7) + 1;

        return days.length === 1 && (iso === null || days[0] === iso) ? 'weekly' : 'custom';
      }

      return normal.frequency;
    },

    repeatRuleFor(choice, dueYmd) {
      if (choice === 'none') return null;

      const due = parseYmd(dueYmd);
      const iso = due === null ? 1 : ((due.getDay() + 6) % 7) + 1;

      if (choice === 'weekdays') return { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' };
      if (choice === 'weekly' || choice === 'custom') {
        return { frequency: 'weekly', interval: 1, weekdays: String(iso) };
      }

      return { frequency: choice, interval: 1, weekdays: null };
    },

    // ⚠️ NO TRANSLATOR ARGUMENT. The seam pre-binds one; a component that
    // passed a `t` here has the wrong function (rev3's B4), and this signature
    // is what makes that a compile error rather than a literal ":day" on
    // screen.
    repeatLabel: (rule, dueYmd) => {
      const normal = ruleOf(rule);

      return normal.frequency === null ? 'Does not repeat' : `every:${normal.frequency}:${dueYmd ?? '-'}`;
    },

    ruleOf,
    weekdayList,

    reminderPast(draft: ScheduleDraftLike | null, offset, now, allDayHour) {
      options.reminderCalls?.push({ offset, allDayHour });

      return offset !== null && past.includes(offset);
    },

    REMINDER_OFFSETS: [0, 5, 30, 60, 1440, 2880, 10080],
    START_MINUTES: 15,
  };
}

/** `blank()` — a draft with nothing in it. */
export function blankDraft(over: Partial<ScheduleDraftLike> = {}): ScheduleDraftLike {
  return {
    start_date: null,
    due_date: null,
    due_time: null,
    duration_minutes: null,
    reminder_offset_minutes: null,
    repeat: null,
    ...over,
  };
}
