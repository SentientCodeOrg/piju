/**
 * A `window.TasksSchedulePicker` pure half and a `window.TasksDueLabel`, for
 * the suites in this directory.
 *
 * ⚠️ IT IS A TEST DOUBLE AND IT IS NOT A SECOND CALCULATOR — `ui/app/schedule/
 * __tests__/calc.ts`'s own words, and the reason is the same. The real one is
 * `resources/js/web/schedule/picker.ts`'s pure half, pinned by
 * `web/schedule/__tests__/picker.test.ts` (1,502 lines) and reached in the
 * product through `web/seams.ts`. What THESE suites are for is the half a
 * browser can see and a jsdom can drive: which endpoint is called, in which
 * order, with which body, what the host does with the answer, and where the
 * panel lands. So every assertion below is about what the HOST did with an
 * answer, never about what the answer was.
 *
 * ⚠️ IT IS BUILT ON `ui/app/schedule/__tests__/calc.ts` RATHER THAN BESIDE IT.
 * Fifteen of the members Tier A draws with are already faked there, by the
 * batch that owns the components; re-faking them here would give the two arms
 * of one port two different `repeatRuleFor`s to disagree over, which is exactly
 * the drift §21 is written to prevent. What this file adds is the members Tier
 * A never sees — the payload builders, the two dirty tests, `panelSpot`,
 * `quickPick`, and the four `render()` normalisers — plus `ymd`/`shift`/
 * `parse`, which are what the host's own six `ScheduleCalc` members are built
 * out of.
 *
 * Nothing under `__tests__/` ships.
 */

import { fakeCalc, parseYmd, ymd } from '../../../../ui/app/schedule/__tests__/calc';
import type {
  DueLabel,
  NormalizedRepeatRule,
  RepeatRuleLike,
  ScheduleDraft,
  SchedulePayload,
  SchedulePicker,
} from '../../../seams';

/** `TaskReminder::OFFSETS`. */
export const REMINDER_OFFSETS = [0, 5, 30, 60, 1440, 2880, 10080];

/** `DayAgenda::MIN_MINUTES` and `DayAgenda::DAY_MINUTES`, said to the browser. */
const MIN_MINUTES = 5;
const DAY_MINUTES = 1440;

/** The four keys `schedulePayload()` always sends. */
const SCHEDULE_KEYS = [
  'start_date',
  'due_date',
  'due_time',
  'duration_minutes',
] as const;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function minutesOf(face: string | null): number | null {
  const parts = /^(\d{1,2}):(\d{2})$/.exec(String(face ?? ''));

  if (parts === null) return null;

  return Number(parts[1]) * 60 + Number(parts[2]);
}

function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  const said = String(value).slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(said) ? said : null;
}

function timeOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  const said = String(value).slice(0, 5);

  return minutesOf(said) === null ? null : said;
}

function lengthOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;

  const minutes = Number(value);

  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
}

function shift(from: Date, days: number): Date {
  const moved = new Date(from.getFullYear(), from.getMonth(), from.getDate());

  moved.setDate(moved.getDate() + days);

  return moved;
}

/** '9:30', '930', '9pm' — enough of `parseTypedTime()` for these suites. */
function parseTypedTime(text: string): string | null {
  const raw = String(text ?? '').trim().toLowerCase();

  if (raw === '') return null;

  const half = /(am|pm)$/.exec(raw);
  const body = half === null ? raw : raw.slice(0, -2).trim();
  const split = /^(\d{1,2})[:.h](\d{1,2})$/.exec(body);
  let hour: number;
  let minute: number;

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

  if (half !== null) {
    if (hour > 12) return null;
    if (half[1] === 'pm' && hour < 12) hour += 12;
    if (half[1] === 'am' && hour === 12) hour = 0;
  }

  if (hour > 23 || minute > 59) return null;

  return `${pad2(hour)}:${pad2(minute)}`;
}

/** ⚠️ ALL FOUR KEYS, ALWAYS; never the reminder (R2). */
function schedulePayload(draft: ScheduleDraft | null): SchedulePayload {
  const state = (draft ?? {}) as Partial<ScheduleDraft>;

  return {
    start_date: dateOf(state.start_date),
    due_date: dateOf(state.due_date),
    due_time: timeOf(state.due_time),
    duration_minutes: lengthOf(state.duration_minutes),
  };
}

export function fakeSeam(): SchedulePicker {
  const calc = fakeCalc();
  const ruleOf = (rule: RepeatRuleLike | null): NormalizedRepeatRule =>
    calc.ruleOf(rule) as NormalizedRepeatRule;

  return {
    ...calc,

    DAY_MINUTES,
    SLOT_MINUTES: 30,
    START_MINUTES: 15,
    EVENING: '18:00',
    ALL_DAY_HOUR: 9,
    configuredAllDayHour: () => 9,
    REMINDER_OFFSETS,
    SCHEDULE_KEYS,

    ymd,
    shift,
    weekdayCsv: (csv) => (Array.isArray(csv) ? csv.join(',') : String(csv ?? '')),
    parseTypedTime,
    halfDayClock: () => false,

    clampDuration(startHhmm, minutes) {
      if (minutes === null || minutes === undefined) return null;

      const length = Number(minutes);

      if (!Number.isFinite(length)) return null;

      const from = minutesOf(startHhmm) ?? 0;

      return Math.max(MIN_MINUTES, Math.min(length, DAY_MINUTES - from));
    },

    durationFromEnd(startHhmm, endHhmm) {
      const from = minutesOf(startHhmm);
      const to = endHhmm === '24:00' ? DAY_MINUTES : minutesOf(endHhmm);

      if (from === null || to === null || to <= from) return null;

      return to - from;
    },

    reminderMoment: () => null,
    chipSummary: () => '',
    schedulePayload,

    recurrencePayload(rule) {
      if (rule === null || !rule.frequency) return { frequency: null };

      const limit = Number(rule.max_occurrences);

      return {
        frequency: String(rule.frequency),
        interval: Math.max(1, Number(rule.interval) || 1),
        weekdays: rule.weekdays ? String(rule.weekdays) : null,
        mode: rule.mode ? String(rule.mode) : 'after_completion',
        ends_on: rule.ends_on === '' ? null : (rule.ends_on ?? null),
        max_occurrences: Number.isFinite(limit) && limit > 0 ? limit : null,
      };
    },

    /** Flip first, then clamp — both are needed. */
    panelSpot(at, box, view, edge, gap) {
      const pad = edge ?? 8;
      const air = gap ?? 6;
      let top = at.bottom + air;

      if (top + box.height > view.height - pad && at.top - box.height - air > pad) {
        top = at.top - box.height - air;
      }

      return {
        top: Math.max(pad, Math.min(top, view.height - box.height - pad)),
        left: Math.max(pad, Math.min(at.left, view.width - box.width - pad)),
      };
    },

    scheduleDirty(a, b) {
      const left = schedulePayload(a) as unknown as Record<string, unknown>;
      const right = schedulePayload(b) as unknown as Record<string, unknown>;

      return SCHEDULE_KEYS.some((key) => left[key] !== right[key]);
    },

    recurrenceDirty(a, b) {
      const left = ruleOf(a) as unknown as Record<string, unknown>;
      const right = ruleOf(b) as unknown as Record<string, unknown>;

      return Object.keys(left).some((key) => left[key] !== right[key]);
    },

    ruleOf,

    quickPick(kind, today) {
      const from = today ?? new Date();

      if (kind === 'today') return { due_date: ymd(from), due_time: null };
      if (kind === 'tomorrow') return { due_date: ymd(shift(from, 1)), due_time: null };
      if (kind === 'week') return { due_date: ymd(shift(from, 7)), due_time: null };
      if (kind === 'tonight') return { due_date: ymd(from), due_time: '18:00' };

      return null;
    },

    weekdaysToggle(csv, iso) {
      const days = calc.weekdayList(csv);
      const at = days.indexOf(iso);

      if (at === -1) days.push(iso);
      else days.splice(at, 1);

      return days.sort((a, b) => a - b).join(',');
    },
  } as SchedulePicker;
}

/**
 * `window.TasksDueLabel` — enough of it for the host's `dateWord`.
 *
 * ⚠️ ITS TRANSLATOR IS `(key, fallback)`, TWO ARGUMENTS
 * (`web/dueLabel.ts:143`), and `label()` below RECORDS what it was handed so
 * B4 can be asserted rather than assumed: a caller that passed `web/t.ts`'s
 * own `t` would be putting the fallback string where `params` belongs.
 */
export interface FakeDueLabel extends DueLabel {
  says: Array<(key: string, fallback: string) => string>;
  /** Make `label()` answer the empty string, so `dateWord`'s fallback is reachable. */
  mute: boolean;
}

export function fakeDueLabel(): FakeDueLabel {
  const words: FakeDueLabel = {
    WEEKDAY_DAYS: 6,
    says: [],
    mute: false,
    parse: (value) => parseYmd(value),
    classify: (value) => ({ kind: value === null ? 'none' : 'date', date: parseYmd(value) }),
    label(value, translate) {
      if (translate !== undefined) words.says.push(translate);

      return words.mute || value === null ? '' : `said:${String(value).slice(0, 10)}`;
    },
  };

  return words;
}
