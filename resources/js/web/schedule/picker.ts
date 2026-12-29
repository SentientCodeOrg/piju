/**
 * When a task is: one chip, and one panel behind it.
 *
 * The drawer used to ask that question with five separate controls — a start
 * date, a due date, a time, a length, and a repeat select with three fields
 * folded under it. Each was correct on its own and none of them said what the
 * task's schedule WAS; the reader assembled it. This is the same five facts as
 * one control: a summary you can read without opening anything, and a popover
 * with two tabs — which day, and how long.
 *
 * ⚠️ EVERY MINUTE OF ARITHMETIC BELONGS TO `ui/app/mine/agendaCalc.ts`, and
 * this file keeps no copy of any of it. Rounding, the shortest block there is,
 * what a clock face parses to and back: the agenda's drag handle and this
 * panel have to agree exactly, or a length typed here is one the handle beside
 * it cannot reproduce.
 *
 * ⚠️ AN IMPORT NOW, NOT A GLOBAL, AND THAT RETIRES AN ORDERING RULE RATHER
 * THAN RESTATING IT. Until `resources/js/app/agenda.js` was deleted this file
 * captured `window.TasksAgenda` at module scope and every page that opened the
 * drawer had to load that script first — `web/drawer.ts` sequenced it two
 * lines above this module for exactly that reason, and `web/seams.ts` warned
 * that importing the picker on its own would throw at the first sum. None of
 * that is true any more: the five members come from a Tier A module the
 * bundler links, so this file is correct whenever it is evaluated and in
 * whatever order. Tier B importing Tier A is the ordinary direction —
 * `web/app/mine/AgendaHost.tsx` already imports the same file.
 *
 * ⚠️ NEVER toISOString() FOR A DATE. It serialises local midnight as UTC, which
 * east of Greenwich is the day before — the bug that walked every due date in
 * this product one day earlier. Dates travel as `Y-m-d` strings, assembled by
 * hand in ymd(). Same warning web/menu/row.ts carries.
 *
 * ⚠️ THE PURE HALF IS EXPORTED BEFORE THE DOM GUARD, so a page with no picker
 * on it still leaves the helpers on window for anything that wants them — and
 * so `web/schedule/__tests__/picker.test.ts` can load the module against a
 * jsdom with no popover in it and get the arithmetic without the wiring.
 * mount() and the rest of the live API are attached by wire() BELOW the guard:
 * until the partial is on the page this product does nothing at all, which is
 * what makes it safe to ship before the drawer includes it.
 *
 * ⚠️ AND NO PAGE HAS ONE TODAY. `[data-schedule-pop]` is in no Blade view in
 * this repository — `app.partials.schedule-picker`, which the paragraph above
 * and openAt()'s own docblock name, does not exist — so wire() has been
 * returning at its first statement on every page for as long as the React
 * `SchedulePickerHost` has drawn the panel instead. Both callers of the live
 * half asked for it by member (`task-drawer.js:14096` for `render`,
 * `schedule-cell.js:65` for `openAt`) and got null, which is why nothing
 * threw; `task-drawer.js` is deleted now (round 5, 2026-09-18), and
 * `schedule-cell.js` followed it in round 6 (2026-09-18) — so neither
 * caller is left to make that call any more, and both got null for as long
 * as they stood. It is translated here unchanged all the same: this commit
 * moves the file, it does not decide what is left of it.
 *
 * Hangs off window.TasksSchedulePicker.
 */

import type {
  NormalizedRepeatRule,
  RawSchedulePicker,
  RecurrencePayload,
  RepeatRuleLike,
  ScheduleDraft,
  ScheduleMonthCell,
  SchedulePayload,
  ScheduleTranslate,
} from '../seams';

/**
 * The agenda's clock, which is the only clock — `MIN_MINUTES`, `hhmm`,
 * `endClock`, `clampLength` and `minutesOf`, imported rather than read off a
 * global. See this file's own header for what that retired.
 *
 * ⚠️ ONE LINE, AND BRACES, AND SINGLE QUOTES — NOT A STYLE CHOICE.
 * `tests/js/tasks-quick-add-calendar.test.mjs` evaluates this module under
 * `new Function` through `tests/js/helpers/typescript.mjs`'s `browserScript()`,
 * which BLANKS a value import matching exactly `^import \{…\} from '…';$` and
 * expects the harness to have hoisted that dependency's own source into the
 * same body ahead of it. Split this across lines, or double-quote the
 * specifier, and the blanking misses — `new Function` cannot run an `import`
 * statement at all, and the harness becomes a SyntaxError rather than a failed
 * assertion.
 */
import { MIN_MINUTES, clampLength, endClock, hhmm, minutesOf } from '../../ui/app/mine/agendaCalc';
import { monthGrid as coreMonthGrid } from '@piju/core/when/calendar';
import { clockLabel } from '@piju/core/when/format';

/**
 * The product's own strings, published by resources/js/lang/store.js when
 * the layout's locale entry runs. ⚠️ NO ENGLISH FALLBACK: a key with no
 * translation comes back AS THE KEY, exactly as `__()` answers on the
 * server. The layer this replaces took a fallback, so a string that resolved
 * to nothing produced a plausible English sentence and looked like a working
 * feature -- which is what it had been doing for every string, on every
 * page, in every locale, because `window.t` was defined nowhere here.
 *
 * ⚠️ A BARE `PijuT`, NOT AN IMPORT OF `web/t.ts`. Same function, same `js`
 * group — but this module is read as TEXT and evaluated under
 * `new Function('window', 'document', …)` by `tests/js/tasks-quick-add-calendar.test.mjs`,
 * which pins quick add's own calendar against this one. A value import would
 * survive type erasure and make that harness a syntax error; a global read
 * costs nothing and is what `web/t.ts` itself does one line down.
 */
declare const PijuT: undefined | ((key: string, params?: Record<string, string | number>) => string);

const t = typeof PijuT === 'function' ? PijuT : function (key: string): string { return key; };

/** `window.TasksDueLabel`'s two members this file reads. */
interface DueLabelSeam {
  parse?(value: string | null): Date | null;
  label?(value: string | null, translate?: ScheduleTranslate, today?: Date): string;
}

/** The seven members wire() hangs off the published object, past the DOM guard. */
interface SchedulePickerLiveHalf {
  mount(options: MountOptions | null): RawSchedulePicker;
  render(task: TaskPayload | null, options?: RenderOptions | null): void;
  open(): void;
  openAt(options: OpenAtOptions | null): boolean;
  cancel(): void;
  isOpen(): boolean;
  closeInnerLayer(): boolean;
}

/** This document's window, under the shapes this file reads off it. */
interface SchedulePickerHost {
  TasksSchedulePicker?: RawSchedulePicker & Partial<SchedulePickerLiveHalf>;
  TasksDueLabel?: DueLabelSeam;
  TASKS_REMINDER_ALL_DAY_HOUR?: unknown;
}

/**
 * ⚠️ AN EMPTY OBJECT WITHOUT A WINDOW, NOT A THROW. `resources/js/ssr.tsx`
 * globs `Auth/**` and no app screen is server-rendered, so this module cannot
 * be evaluated without a window today; the guard costs one comparison and is
 * what stops that becoming a crash the day the glob widens. The publication
 * and the wiring at the foot of this file are guarded again for the same
 * reason — `web/cursor/row.ts`, `web/drag/engine.ts` and `web/liveSave.ts`
 * publish under the same test.
 */
const win: SchedulePickerHost = typeof window === 'undefined'
  ? ({} as SchedulePickerHost)
  : (window as unknown as SchedulePickerHost);

/**
 * Minutes in a day, which nothing may run past.
 *
 * ⚠️ STATED HERE, THOUGH `agendaCalc.ts` NOW EXPORTS ONE TOO — which the
 * sentence that stood here ("if that file ever exports it, this should read it
 * instead") invited, and which is refused on purpose. This module publishes
 * `DAY_MINUTES` as its OWN export, and the two are pinned equal in
 * `web/schedule/__tests__/picker.test.ts`; importing it under this name as
 * well would declare it twice in the single `new Function` scope
 * `tests/js/tasks-quick-add-calendar.test.mjs` builds — a SyntaxError, not a
 * failed assertion — and importing it under another name would leave a
 * blanked import's binding undefined in that same harness. The number is the
 * same one DayAgenda::DAY_MINUTES and `clampStart`/`clampLength` are built on.
 */
export const DAY_MINUTES = 1440;

/**
 * How coarse the day's own half hours are. Half an hour, like every
 * calendar — the tail of endSlots() is aligned to these.
 */
export const SLOT_MINUTES = 30;

/**
 * How coarse a START is offered.
 *
 * ⚠️ FINER THAN THE DAY'S HALF HOURS, AND THE TWO LISTS ARE WHY. endSlots()
 * has always stepped an end by five minutes for its first hour — where
 * somebody adjusting a meeting is looking — while a start could only ever
 * be picked on the half hour. 09:15 was typeable and unpickable, which made
 * the box the only way to say a perfectly ordinary time and the list a
 * thing you gave up on.
 *
 * ⚠️ IT COSTS A LONGER LIST, 96 rows against 48, and that is only bearable
 * because narrow() arrived first: a list nobody scrolls to the end of is
 * one that has to answer to the digits above it.
 */
export const START_MINUTES = 15;

/**
 * What "Tonight" means.
 *
 * ⚠️ AND IT STILL MEANS TODAY AT SIX AFTER SIX. The alternative is to roll
 * to tomorrow evening, which is a quick-pick quietly choosing a different
 * day from the one it names — an honest overdue beats a "Tonight" that
 * means the night after this one.
 */
export const EVENING = '18:00';

/**
 * The reminders offered, in minutes BEFORE. 0 is "on time"; null is none.
 *
 * ⚠️ THE TWIN OF TaskReminder::OFFSETS, which is what the two schedule
 * requests validate against. A value here that is not there is a menu entry
 * whose save 422s the whole panel; a value there that is not here is one
 * the reader cannot pick and — see reminderLabel() — could not be shown a
 * name for either.
 *
 * ⚠️ `const`, WHERE THE SCRIPT WROTE `var`, AND `tests/Unit/Tasks/TaskReminderTest.php`
 * READS THIS LINE AS TEXT. Its regex names the keyword; it was moved with
 * the file in the same commit.
 */
export const REMINDER_OFFSETS = [0, 5, 30, 60, 1440, 2880, 10080];

/**
 * What o'clock a task with no time of its own is reminded at.
 *
 * ⚠️ THE FALLBACK ONLY. An instance that moves the hour — Settings ›
 * Reminders, or `tasks.reminder_all_day_hour` — prints it as
 * `window.TASKS_REMINDER_ALL_DAY_HOUR` and configuredAllDayHour() below
 * reads it, so the greying agrees with the arming instead of estimating it.
 * This number is what is used when the page did not say, which is any page
 * rendered before that variable existed.
 */
export const ALL_DAY_HOUR = 9;

/**
 * The hour THIS instance measures an all-day task's reminder from.
 *
 * ⚠️ READ FROM window EVERY TIME, NOT CACHED AT LOAD. The value is printed
 * by schedule-picker.blade.php, which the drawer draws in the body while
 * this file is loaded at the foot — the order happens to be right today,
 * and a constant captured at load would break silently the day somebody
 * moves either one.
 *
 * ⚠️ AND A BLANK IS NOT MIDNIGHT, the same rule TaskSettings keeps on the
 * server: `Number(null)` is 0 and `Number('')` is 0, either of which would
 * quietly move the greying to midnight — so the empty spellings are refused
 * before the number is read at all.
 *
 * @returns 0-23.
 */
export function configuredAllDayHour(): number {
  const raw = win.TASKS_REMINDER_ALL_DAY_HOUR;

  if (raw === null || raw === undefined || raw === '') {
    return ALL_DAY_HOUR;
  }

  const hour = Number(raw);

  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : ALL_DAY_HOUR;
}

/**
 * The four keys POST /tasks/items/{task}/schedule is sent. `reminder_offset_minutes`
 * is no longer one: reminders are the reader's own set since R2
 * (dev-docs/2026-09-25-multiple-task-reminders.md), and an absent key leaves
 * the legacy column alone (`only()`).
 */
export const SCHEDULE_KEYS = [
  'start_date',
  'due_date',
  'due_time',
  'duration_minutes',
];

/** A known Monday, so an ISO weekday number can be given a name. */
const MONDAY = new Date(2024, 0, 1);

/**
 * @returns Two digits.
 */
function pad2(value: number): string {
  return ('0' + value).slice(-2);
}

/**
 * @returns `Y-m-d`, in the reader's own timezone.
 */
export function ymd(date: Date): string {
  return date.getFullYear()
    + '-' + pad2(date.getMonth() + 1)
    + '-' + pad2(date.getDate());
}

/**
 * A day, some days later or earlier.
 *
 * ⚠️ REBUILT AT LOCAL MIDNIGHT FIRST, then moved with setDate — which is
 * what makes the two 23- and 25-hour days of the year land on the day they
 * are named after rather than an hour either side of it.
 */
export function shift(from: Date, days: number): Date {
  const moved = new Date(from.getFullYear(), from.getMonth(), from.getDate());

  moved.setDate(moved.getDate() + days);

  return moved;
}

/**
 * A `Y-m-d` string as a local Date at midnight, or null.
 *
 * TasksDueLabel.parse when it is on the page, which it is everywhere the
 * drawer is; the copy below is for the tests that load this file alone.
 */
function parseYmd(value: string | null): Date | null {
  if (win.TasksDueLabel && win.TasksDueLabel.parse) {
    return win.TasksDueLabel.parse(value);
  }

  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value).slice(0, 10));

  if (!parts) {
    return null;
  }

  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));

  return date.getMonth() === Number(parts[2]) - 1 ? date : null;
}

/**
 * Which day of the week a date is, the way `task_recurrences.weekdays`
 * counts: Monday is 1 and Sunday is 7.
 *
 * @param value A `Y-m-d` date.
 */
export function isoWeekdayOf(value: string | null): number | null {
  const date = parseYmd(value);

  // 0 is Sunday in JS; the product reads a week as Monday-first.
  return date === null ? null : ((date.getDay() + 6) % 7) + 1;
}

/**
 * The weekdays of a rule, as sorted unique numbers.
 *
 * @param csv ISO weekday numbers, comma separated.
 */
export function weekdayList(csv: string | null): number[] {
  const seen: Record<number, boolean> = {};

  return String(csv == null ? '' : csv).split(',')
    .map(function (part) { return Number(String(part).trim()); })
    .filter(function (day) {
      if (!Number.isInteger(day) || day < 1 || day > 7 || seen[day]) {
        return false;
      }

      seen[day] = true;

      return true;
    })
    .sort(function (a, b) { return a - b; });
}

/**
 * ⚠️ A CSV STRING, NEVER AN ARRAY. RecurrenceRequest validates `weekdays`
 * with a regex over a string; an array arrives as `weekdays[]` and is
 * refused.
 */
export function weekdayCsv(csv: string | number[] | null): string {
  return weekdayList(Array.isArray(csv) ? csv.join(',') : csv).join(',');
}

/**
 * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D6/§5.
 * Read off `<html data-week-start>`, which `inertia.blade.php` writes on the
 * first paint and `web/regionSync.ts` re-writes on every Inertia navigation
 * (Blade renders only once). `1` (Monday) for a missing or unparsable
 * attribute, which reproduces every existing caller's output unchanged.
 */
export function weekStartDay(): number {
  const raw = document.documentElement ? document.documentElement.getAttribute('data-week-start') : null;
  const parsed = Number(raw);

  return parsed === 1 || parsed === 6 || parsed === 7 ? parsed : 1;
}

/**
 * A month as the six weeks a calendar draws it in.
 *
 * ⚠️ `@piju/core/when/calendar`'s NOW, NOT A SECOND IMPLEMENTATION — plan
 * dev-docs/2026-09-25-week-start-and-time-format.md §3/§8:
 * `resources/js/ui/app/schedule/ScheduleCalendar.tsx`'s own `calc.monthGrid`
 * is the same function, and the two must not drift apart again.
 *
 * ⚠️ ALWAYS 42 CELLS, and always six rows. A grid that is five rows in
 * February and six in March changes the height of the panel when you step
 * through the year, which moves the footer's buttons out from under the
 * pointer that is stepping.
 *
 * @param month 1-12.
 * @param todayYmd Injected by the tests.
 */
export function monthGrid(year: number, month: number, todayYmd?: string | null): ScheduleMonthCell[] {
  return coreMonthGrid(year, month, todayYmd ?? null, weekStartDay());
}

/**
 * Every clock face on offer, from midnight.
 *
 * @returns `HH:MM`, 48 of them at half an hour.
 */
export function timeSlots(stepMinutes?: number): string[] {
  const size = Math.max(1, Number(stepMinutes) || SLOT_MINUTES);
  const slots: string[] = [];
  let minutes;

  for (minutes = 0; minutes < DAY_MINUTES; minutes += size) {
    slots.push(hhmm(minutes));
  }

  return slots;
}

/**
 * What somebody meant by what they typed into a time field.
 *
 * `9` is nine o'clock, `930` and `0930` and `9:30` and `9.30` are all half
 * past — a field that only took one of those spellings is a field that
 * argues with the person filling it in.
 *
 * ⚠️ AND `9pm` IS ONE OF THOSE SPELLINGS, because quick add has always read
 * it. clockAt() in quick-add-parse.js takes a meridiem on exactly these
 * shapes, so the product used to hold two grammars for one thing: a sentence
 * typed into the box at the top of the board understood `9pm`, and the
 * panel two clicks away refused it with an error naming only the spellings
 * it did take. The narrower of the two was this one.
 *
 * ⚠️ am/pm ARE HARD-CODED, NOT TAKEN FROM Intl, and that agrees with the
 * note at the head of quick-add-parse.js: they are Latin abbreviations,
 * written the same in every language the product ships. A named time —
 * `noon` — is deliberately NOT read here, because quick add does not read
 * one either, and inventing it in one box would only move the asymmetry.
 *
 * ⚠️ `24:00` IS NOT A CLOCK FACE HERE, and that agrees with
 * `agendaCalc.minutesOf` and with DayAgenda's rule on the server. It is a
 * spelling for the END of a day, which only the end-time field takes, and
 * it is handled there rather than let into every time field in the panel.
 *
 * @returns `HH:MM`, or null when it is not a time.
 */
export function parseTypedTime(text: string): string | null {
  const raw = String(text == null ? '' : text).trim();
  let meridiem: string | null = null;
  let hour;
  let minute;

  if (raw === '') {
    return null;
  }

  // Taken off the end before the digits are read, so every shape below
  // gains am/pm at once rather than each growing its own tail.
  const body = raw.replace(/\s*(am|pm)$/i, function (whole, half: string) {
    meridiem = half.toLowerCase();

    return '';
  }).trim();

  const split = /^(\d{1,2})\s*[:.,hH]\s*(\d{1,2})$/.exec(body);

  if (split) {
    hour = Number(split[1]);
    minute = Number(split[2]);
  } else {
    const bare = /^(\d{1,4})$/.exec(body);

    if (!bare) {
      return null;
    }

    if (bare[1].length <= 2) {
      hour = Number(bare[1]);
      minute = 0;
    } else {
      // Three or four digits: the last two are the minutes, so `930`
      // and `0930` are the same half past nine.
      hour = Number(bare[1].slice(0, bare[1].length - 2));
      minute = Number(bare[1].slice(-2));
    }
  }

  // ⚠️ REFUSED RATHER THAN WRAPPED, on the hours a twelve-hour clock does
  // not have. `13pm` is not one o'clock in the afternoon said twice; it
  // is somebody who has mistyped, and clockAt() refuses it for the same
  // reason. `12am` is midnight and `12pm` is midday, which is the one
  // place the arithmetic is not simply "add twelve".
  if (meridiem !== null) {
    if (hour < 1 || hour > 12) {
      return null;
    }

    hour = hour % 12 + (meridiem === 'pm' ? 12 : 0);
  }

  return hour > 23 || minute > 59 ? null : pad2(hour) + ':' + pad2(minute);
}

/**
 * Where a block of work ends, given where it starts and how long it is.
 *
 * ⚠️ NOT `agendaCalc.hhmm` FOR THE LAST MINUTE OF THE DAY, and this is the
 * one place the two part company. That function clamps at 23:59 because it
 * writes a value the `schedule` endpoint validates as `H:i` — a START, which
 * really cannot be midnight-at-the-end. An END of `24:00` is a label, never
 * sent anywhere, and "23:59" for a task that finishes at midnight is a lie
 * by one minute that a reader will notice.
 *
 * ⚠️ AND IT CLAMPS RATHER THAN REFUSING. A span across midnight is
 * unrepresentable — one date, one time, one length — so the product's answer
 * everywhere is to shorten it to the end of the day, which is what
 * clampDuration does with the same numbers.
 *
 * @returns `HH:MM`, `24:00` at midnight, or null.
 */
export function endFromDuration(startHhmm: string | null, minutes: number | null): string | null {
  const from = minutesOf(startHhmm);
  const length = Number(minutes);

  if (from === null || !Number.isFinite(length) || length <= 0) {
    return null;
  }

  // ⚠️ AGENDA'S OWN, NOT A SECOND COPY OF THE RULE. The grid says the far
  // end of a block in exactly this shape — `agendaCalc.endClock()` — and the
  // whole point of `24:00` is that a reader who sets a block in this
  // panel and one who reads it off the clock see the same last minute.
  // Two spellings of one rule is how those two drift.
  return endClock(Math.min(DAY_MINUTES, from + length));
}

/**
 * How long a block is, given both its ends.
 *
 * @param endHhmm `24:00` is legal here, and only here.
 * @returns Null when the end is not after the start.
 */
export function durationFromEnd(startHhmm: string | null, endHhmm: string | null): number | null {
  const from = minutesOf(startHhmm);

  if (from === null) {
    return null;
  }

  const to = String(endHhmm) === '24:00' ? DAY_MINUTES : minutesOf(endHhmm);

  return to === null || to <= from ? null : to - from;
}

/**
 * How long a block MAY be, given where it starts.
 *
 * Delegated whole to `agendaCalc.clampLength`: the floor is the agenda's
 * shortest block and the ceiling is the end of the day.
 *
 * @returns Null when there is no length to clamp.
 */
export function clampDuration(startHhmm: string | null, minutes: number | null): number | null {
  // ⚠️ `''` IS ONE OF THE THREE SPELLINGS OF NOTHING, and it reaches here
  // from an emptied number input. `ScheduleDraft` types the field `number |
  // null`, so the comparison is written against a widened value rather than
  // dropped: dropping it would let `Number('')`'s 0 through to clampLength.
  const said: unknown = minutes;

  if (said === null || said === undefined || said === '') {
    return null;
  }

  const length = Number(minutes);

  if (!Number.isFinite(length)) {
    return null;
  }

  const from = minutesOf(startHhmm);

  return clampLength(length, from === null ? 0 : from);
}

/**
 * Every end a block starting here could have.
 *
 * ⚠️ FINE FOR THE FIRST HOUR, THEN HALF-HOURLY — and the half-hourly half
 * is aligned to the CLOCK, not to the start. Stepping it from the start
 * instead meant a start the reader typed off the five-minute grid (09:07,
 * say) had a tail that could never satisfy `minutes % 30 === 0`, so the
 * list stopped dead at the end of its first hour and the rest of the day
 * was unreachable — the whole reason this is written out rather than
 * filtered.
 *
 * ⚠️ AND 24:00 IS OFFERED ONLY WHEN THE DAY HAS ROOM FOR A BLOCK. From
 * 23:57 the end of the day is three minutes away, which is shorter than
 * anything the agenda or ScheduleRequest will hold — an entry that 422s is
 * worse than a short list.
 *
 * @returns `HH:MM` ascending, `24:00` last when it fits.
 */
export function endSlots(startHhmm: string | null): string[] {
  const from = minutesOf(startHhmm);
  const step = MIN_MINUTES;
  const minutes: number[] = [];
  const seen: Record<number, boolean> = {};
  let at;

  if (from === null) {
    return [];
  }

  const offer = function (moment: number): void {
    if (moment < DAY_MINUTES && !seen[moment]) {
      seen[moment] = true;
      minutes.push(moment);
    }
  };

  // The head: every step for the first hour, where a reader adjusting a
  // meeting by five minutes is looking.
  for (at = from + step; at <= from + 60; at += step) {
    offer(at);
  }

  // The tail: the day's own half hours, from the first one that is far
  // enough away to be a block at all.
  for (at = Math.ceil((from + step) / SLOT_MINUTES) * SLOT_MINUTES; at < DAY_MINUTES; at += SLOT_MINUTES) {
    offer(at);
  }

  const faces = minutes
    .sort(function (a, b) { return a - b; })
    .map(function (moment) { return hhmm(moment); });

  if (DAY_MINUTES - from >= step) {
    faces.push('24:00');
  }

  return faces;
}

/**
 * Which cell of a month grid holds the one tab stop.
 *
 * ⚠️ NEVER cells[0] WHEN THAT IS A LEADING DAY OF THE MONTH BEFORE. Every
 * grid opens with up to six cells belonging to the previous month, so a
 * step to March that put the tab stop on cells[0] landed the reader — and
 * the roving tabindex, and the focus ring — on 23 February, in a calendar
 * whose heading says March. Today wins when it is drawn, since that is
 * where a reader looking at this month is looking.
 *
 * @param wanted The cell that had the tab stop, if any.
 * @param here Today, as `Y-m-d`.
 */
export function focusCell(
  cells: Array<{ ymd: string; inMonth: boolean }>,
  wanted: string | null,
  here?: string | null
): string | null {
  const grid = cells || [];
  const holds = function (iso: string | null): boolean {
    return iso !== null && iso !== undefined
      && grid.some(function (cell) { return cell.ymd === iso; });
  };

  if (holds(wanted)) {
    return wanted;
  }

  const inMonth = grid.filter(function (cell) { return cell.inMonth; });

  if (inMonth.some(function (cell) { return cell.ymd === here; })) {
    // ⚠️ `here` IS OPTIONAL AND THE BRANCH ABOVE IS WHAT NARROWS IT: nothing
    // in `inMonth` carries an `undefined` ymd, so `some()` answering true is
    // the proof that one was given. The script had no type to satisfy here.
    return here as string;
  }

  if (inMonth.length > 0) {
    return inMonth[0].ymd;
  }

  return grid.length > 0 ? grid[0].ymd : null;
}

/**
 * The wall clock a reminder at this offset would fire at.
 *
 * ⚠️ THE SERVER'S OWN ARITHMETIC, SAID AGAIN AND ONLY TO GREY A ROW.
 * TaskReminder::triggerAt() is what actually arms one, from the configured
 * all-day hour and inside the org's zone; this runs in the reader's
 * browser off the DRAFT, which is the point — a reminder is chosen before
 * anything is saved, and a list that could only be checked after the OK
 * would be a list that tells you too late.
 *
 * @param offset Minutes before; 0 is on time; null is none.
 * @param allDayHour For the tests, and for an instance that moves
 *        `tasks.reminder_all_day_hour`.
 * @returns Null when there is no moment to be early to.
 */
export function reminderMoment(
  draft: ScheduleDraft | null,
  offset: number | null,
  allDayHour?: number
): Date | null {
  const state = draft || ({} as Partial<ScheduleDraft>);
  const day = parseYmd(dateOf(state.due_date));
  const early = offsetOf(offset);

  if (day === null || early === null) {
    return null;
  }

  const when = timeOf(state.due_time);
  const hour = allDayHour === undefined ? configuredAllDayHour() : Number(allDayHour);
  const minutes = when === null ? (hour * 60) : minutesOf(when);
  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0, 0);

  // ⚠️ `minutes` IS NON-NULL BY timeOf()'S OWN RULE — it answers null for
  // every face `agendaCalc.minutesOf` refuses, so a face that survived it parses.
  // The script did this sum without asking.
  at.setMinutes((minutes as number) - early);

  return at;
}

/**
 * Whether a reminder at this offset would already have gone off.
 *
 * @param now Injected by the tests.
 * @returns False for "no reminder", which cannot be late.
 */
export function reminderPast(
  draft: ScheduleDraft | null,
  offset: number | null,
  now?: Date,
  allDayHour?: number
): boolean {
  const at = reminderMoment(draft, offset, allDayHour);

  return at !== null && at.getTime() < (now || new Date()).getTime();
}

/**
 * Which row of the repeat menu a rule is.
 *
 * ⚠️ THERE IS NO `weekday` FREQUENCY IN THE DATABASE. "Every weekday" is a
 * weekly rule carrying `1,2,3,4,5`, and "every week" is a weekly rule
 * carrying the one day the task is due — so which row wears the tick is a
 * question about the weekdays column, not about the frequency.
 *
 * ⚠️ AND THE DUE DATE IS PART OF THE ANSWER. The menu's weekly row is
 * labelled with the due date's own day; a weekly rule on some OTHER day is
 * not that row, and ticking it would be the menu claiming a rule it cannot
 * reproduce. With no date to compare against, any single day is "weekly" —
 * the same fallback repeatRuleFor makes.
 *
 * ⚠️ AN END DATE DOES NOT MAKE A RULE CUSTOM. "Every week until December"
 * is still every week; the end is an extra fact about it, which the custom
 * panel shows and edits. A cap on the NUMBER of occurrences does, because
 * no preset row can express one.
 *
 * @returns none|daily|weekly|monthly|yearly|weekdays|custom
 */
export function repeatChoiceOf(rule: RepeatRuleLike | null, dueYmd?: string | null): string {
  if (!rule || !rule.frequency) {
    return 'none';
  }

  const frequency = String(rule.frequency);
  const interval = Number(rule.interval || 1);
  // ⚠️ THE ARRAY SPELLING GOES IN AS ITSELF, exactly as the script had it:
  // weekdayList()'s first act is `String(csv)`, which flattens `[3,1]` to
  // `'3,1'`. The cast admits the spelling `RepeatRuleLike` carries and the
  // published signature does not; routing it through weekdayCsv() first would
  // answer the same but is a second pass nobody wrote.
  const days = weekdayList(rule.weekdays as string | null);
  const capped = rule.max_occurrences !== null
    && rule.max_occurrences !== undefined
    && (rule.max_occurrences as unknown) !== ''
    && Number(rule.max_occurrences) > 0;

  if (!Number.isFinite(interval) || interval > 1 || capped) {
    return 'custom';
  }

  if (frequency === 'weekly') {
    if (days.length === 0) {
      return 'weekly';
    }

    if (days.length === 5 && days.join(',') === '1,2,3,4,5') {
      return 'weekdays';
    }

    if (days.length === 1) {
      const own = isoWeekdayOf(dueYmd ?? null);

      return own === null || own === days[0] ? 'weekly' : 'custom';
    }

    return 'custom';
  }

  if (frequency === 'daily' || frequency === 'monthly' || frequency === 'yearly') {
    // A frequency with no use for weekdays, carrying some, is a rule no
    // row in this menu describes.
    return days.length === 0 ? frequency : 'custom';
  }

  return 'custom';
}

/**
 * The rule a row of the repeat menu means.
 *
 * ⚠️ FREQUENCY, INTERVAL AND WEEKDAYS ONLY. The mode, the end date and any
 * cap belong to the custom panel and survive a change of row — picking
 * "Every day" on a rule that ends in December must not quietly drop
 * December. The caller merges; this says what the ROW is.
 *
 * ⚠️ THE WEEKLY ROW FALLS BACK TO TODAY when the task has no date, which is
 * the same day TaskRecurrenceService::firstRunDate() would anchor the
 * series to.
 *
 * @returns Null for "does not repeat".
 */
export function repeatRuleFor(choice: string, dueYmd?: string | null): RepeatRuleLike | null {
  if (!choice || choice === 'none') {
    return null;
  }

  if (choice === 'weekdays') {
    return { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' };
  }

  if (choice === 'weekly') {
    const day = isoWeekdayOf(dueYmd ?? null);

    return {
      frequency: 'weekly',
      interval: 1,
      weekdays: String(day === null ? isoWeekdayOf(ymd(new Date())) : day)
    };
  }

  if (choice === 'daily' || choice === 'monthly' || choice === 'yearly') {
    return { frequency: choice, interval: 1, weekdays: '' };
  }

  // Custom is a panel, not a rule — this is what it opens on when there
  // is nothing to open on.
  return { frequency: 'weekly', interval: 1, weekdays: '' };
}

/**
 * A rule, in words.
 *
 * ⚠️ NO ORDINALS, IN ANY LANGUAGE. "17th" has no cheap equivalent in
 * Italian or Spanish and a table of suffixes per locale is a third thing to
 * keep in step; the bare day number reads correctly everywhere. Month names
 * come from Intl, and the day is put in front of them by hand — the rule
 * web/dueLabel.ts:162-169 states, and the one the PHP `j M` format follows.
 */
export function repeatLabel(
  rule: RepeatRuleLike | null,
  dueYmd: string | null,
  translate?: ScheduleTranslate
): string {
  const say = translator(translate);
  const choice = repeatChoiceOf(rule, dueYmd);

  if (choice === 'none') {
    return say('repeat_none', 'Does not repeat');
  }

  if (choice === 'daily') {
    return say('repeat_daily', 'Every day');
  }

  if (choice === 'weekdays') {
    return say('repeat_weekdays', 'Every weekday');
  }

  if (choice === 'custom') {
    return say('repeat_custom', 'Custom');
  }

  const anchor = parseYmd(dueYmd) || new Date();

  if (choice === 'weekly') {
    // ⚠️ REACHED ONLY THROUGH repeatChoiceOf(), WHICH ANSWERED `weekly` —
    // and it cannot answer that for a null rule. The script read `.weekdays`
    // off the argument without a check for the same reason. The second cast
    // is repeatChoiceOf()'s own, for the array spelling.
    const days = weekdayList((rule as RepeatRuleLike).weekdays as string | null);
    const iso = days.length === 1 ? days[0] : (isoWeekdayOf(dueYmd) || isoWeekdayOf(ymd(anchor)));

    return say('repeat_weekly_on', 'Every week (:day)', { day: weekdayName(iso) });
  }

  if (choice === 'monthly') {
    return say('repeat_monthly_on', 'Every month (:day)', { day: anchor.getDate() });
  }

  return say('repeat_yearly_on', 'Every year (:day)', { day: dayAndMonth(anchor) });
}

/**
 * The whole "when" of a task, in one line.
 *
 * ⚠️ THE DATE IS SAID THE WAY EVERY OTHER SCREEN SAYS IT — "Today",
 * "Tomorrow", "Friday", "27 Aug" — through TasksDueLabel, which is already
 * the twin of App\Services\DueLabel. A third wording rule here would
 * need a third PHP/JS pair to keep it in step, which is exactly the cost
 * web/dueLabel.ts:4-9 exists to avoid.
 *
 * @param today Injected by the tests.
 */
export function chipSummary(
  draft: ScheduleDraft | null,
  translate?: ScheduleTranslate,
  today?: Date
): string {
  const say = translator(translate);
  const state = draft || ({} as Partial<ScheduleDraft>);
  const start = dateOf(state.start_date);
  const due = dateOf(state.due_date);
  const when = timeOf(state.due_time);
  const parts: string[] = [];
  let said = '';

  if (start !== null && due !== null && start !== due) {
    said = dateWord(start, say, today) + ' → ' + dateWord(due, say, today);
  } else if (due !== null) {
    said = dateWord(due, say, today);
  } else if (start !== null) {
    said = dateWord(start, say, today);
  }

  if (when !== null) {
    const end = endFromDuration(when, state.duration_minutes ?? null);
    // ⚠️ THE READER'S OWN CLOCK, NOT THE STORED `H:i` — plan D9/§4. `when`/
    // `end` stay `H:i` for every OTHER caller of this file's arithmetic;
    // only the words this line hands back are localised.
    const face = clockFace(when) + (end === null ? '' : '–' + clockFace(end));

    said = said === '' ? face : said + ', ' + face;
  }

  if (said !== '') {
    parts.push(said);
  }

  if (repeatChoiceOf(state.repeat ?? null, due) !== 'none') {
    parts.push(repeatLabel(state.repeat ?? null, due, say));
  }

  return parts.length === 0 ? say('schedule_none', 'No date') : parts.join(' · ');
}

/**
 * What the OK button posts to /tasks/items/{task}/schedule.
 *
 * ⚠️ ALL FOUR KEYS, ALWAYS, EVEN WHEN THEY ARE NULL. The controller filters
 * the request with `only([...])`, which drops keys that are ABSENT rather
 * than keys that are null — so a payload that omitted `due_time` would
 * leave the old time in place, and the Clear button would silently do
 * nothing. An explicit JSON null survives the filter and clears the column.
 *
 * ⚠️ NO REMINDER — see {@link SCHEDULE_KEYS}. The drawer's Reminders cell
 * writes the reader's own set through `PUT /items/{task}/reminders`.
 *
 * @param _was What the task said when it was rendered; unused since the
 *        reminder left the payload, kept so the callers' shape stands.
 */
export function schedulePayload(draft: ScheduleDraft | null, _was?: ScheduleDraft | null): SchedulePayload {
  const state = draft || ({} as Partial<ScheduleDraft>);

  return {
    start_date: dateOf(state.start_date),
    due_date: dateOf(state.due_date),
    due_time: timeOf(state.due_time),
    duration_minutes: lengthOf(state.duration_minutes),
  };
}

/**
 * The payload for POST /tasks/items/{task}/recurrence.
 *
 * An empty frequency is how "stop repeating" is said: the same control
 * turns it off, so the endpoint takes the absence rather than a flag.
 *
 * ⚠️ WEEKDAYS TRAVEL AS A CSV STRING, NEVER AN ARRAY. `task_recurrences`
 * stores "1,4" and RecurrenceRequest validates it with `/^[1-7](,[1-7])*$/`
 * — an array reaches that rule as an array and 422s, and so does the empty
 * string a rule with no days chosen would otherwise send. Absent days are
 * null, which is what "every day the frequency lands on" means.
 *
 * ⚠️ HERE RATHER THAN IN THE DRAWER, which is where it was written and
 * where a second caller found it. Every rule in this docblock is about the
 * SHAPE this file's ruleOf() produces, so the file that makes the rule is
 * the one that says how it travels — task-drawer.js and schedule-cell.js
 * both called this, and neither kept an opinion of its own. Both are gone
 * now: task-drawer.js since round 5, schedule-cell.js since round 6
 * (2026-09-18).
 *
 * @param rule frequency, interval, weekdays, mode, ends_on, max_occurrences —
 *        the shape ruleOf() gives.
 */
export function recurrencePayload(rule: RepeatRuleLike | null): RecurrencePayload {
  if (!rule || !rule.frequency) {
    return { frequency: null };
  }

  const limit = Number(rule.max_occurrences);

  return {
    frequency: rule.frequency,
    // Number(''), which an emptied number input gives, is 0 — and a
    // rule repeating every 0 weeks is one the server has to correct.
    interval: Math.max(1, Number(rule.interval) || 1),
    weekdays: rule.weekdays ? String(rule.weekdays) : null,
    mode: rule.mode || 'after_completion',
    // ⚠️ `''` IS A RUNTIME SPELLING THE TYPE DOES NOT CARRY — an emptied date
    // input gives one — so the comparison is made against a widened value and
    // the field is otherwise passed through exactly as the script passed it,
    // `undefined` included.
    ends_on: (rule.ends_on as unknown) === '' ? null : (rule.ends_on as string | null),
    // ⚠️ "AFTER N TIMES" AND "UNTIL A DATE" ARE BOTH ENDINGS AND
    // NEITHER IS A DEFAULT: no limit is null, not 0. A 0 would fail
    // `min:1` on a field the reader believes they left blank.
    max_occurrences: Number.isFinite(limit) && limit > 0 ? limit : null
  };
}

/**
 * Where a panel of this size goes beside a control of that size.
 *
 * ⚠️ FLIP FIRST, THEN CLAMP, AND BOTH ARE NEEDED. Below the control is the
 * ordinary answer and above it is the one for a row near the foot of the
 * window — but a panel taller than the window has no side to go to, and a
 * cell at the right-hand edge of a wide list has a panel wider than the
 * room beside it. Without the clamp each of those ends with an edge off
 * screen; without the flip every row in the bottom half of a page opens a
 * panel pinned to the foot of the window instead of next to itself.
 *
 * ⚠️ PURE, so the arithmetic is testable without a layout: the caller
 * measures, this decides. Coordinates are viewport ones — the panel is
 * `position: fixed` while it is borrowed.
 *
 * @param at The control.
 * @param box The panel.
 * @param view The window.
 * @param edge How close to the window's own edge it may sit.
 * @param gap The air between the control and the panel.
 */
export function panelSpot(
  at: { top: number; bottom: number; left: number },
  box: { width: number; height: number },
  view: { width: number; height: number },
  edge?: number,
  gap?: number
): { top: number; left: number } {
  const pad = edge === undefined ? 8 : edge;
  const air = gap === undefined ? 6 : gap;
  let top = at.bottom + air;

  // Above it instead, when there is no room below and there is above.
  if (top + box.height > view.height - pad && at.top - box.height - air > pad) {
    top = at.top - box.height - air;
  }

  return {
    top: Math.max(pad, Math.min(top, view.height - box.height - pad)),
    left: Math.max(pad, Math.min(at.left, view.width - box.width - pad))
  };
}

/**
 * Whether two drafts say different things about when a task is.
 *
 * ⚠️ null, '' AND ABSENT ARE ONE ANSWER. The server sends null, an emptied
 * input gives '', and a payload built before Part A landed has no reminder
 * key at all — three spellings of "nothing", and a control that called them
 * three different values would post on every OK whether or not anything was
 * touched.
 */
export function scheduleDirty(a: ScheduleDraft | null, b: ScheduleDraft | null): boolean {
  const left = schedulePayload(a) as unknown as Record<string, unknown>;
  const right = schedulePayload(b) as unknown as Record<string, unknown>;

  return SCHEDULE_KEYS.some(function (key) {
    return left[key] !== right[key];
  });
}

/**
 * A recurrence rule with every field spelled one way.
 */
export function ruleOf(rule: RepeatRuleLike | null): NormalizedRepeatRule {
  if (!rule || !rule.frequency) {
    return {
      frequency: null,
      interval: 1,
      weekdays: '',
      mode: 'after_completion',
      ends_on: null,
      max_occurrences: null
    };
  }

  return {
    frequency: String(rule.frequency),
    // Number('') — which an emptied number input gives — is 0, and a
    // rule repeating every 0 weeks is one the server has to correct.
    interval: Math.max(1, Number(rule.interval) || 1),
    weekdays: weekdayCsv(rule.weekdays ?? null),
    mode: rule.mode || 'after_completion',
    ends_on: dateOf(rule.ends_on),
    max_occurrences: lengthOf(rule.max_occurrences)
  };
}

/**
 * Whether two rules differ.
 *
 * ⚠️ TAKES RULES, NOT DRAFTS — `recurrenceDirty(draft.repeat, baseline.repeat)`.
 * A rule that does not exist normalises to one fixed shape, so a null and a
 * `{frequency: ''}` and a rule whose interval somebody typed over and typed
 * back are all the same "does not repeat".
 */
export function recurrenceDirty(a: RepeatRuleLike | null, b: RepeatRuleLike | null): boolean {
  const left = ruleOf(a) as unknown as Record<string, unknown>;
  const right = ruleOf(b) as unknown as Record<string, unknown>;

  return Object.keys(left).some(function (key) {
    return left[key] !== right[key];
  });
}

/**
 * The four dates the quick row offers.
 *
 * ⚠️ THE SAME ARITHMETIC TasksMenu.quickDates() DOES, written again rather
 * than borrowed. That file loads AFTER this one and after the drawer, so it
 * is not there to ask at load; and this has to be pure for the tests, which
 * have no window to hang it off. The formulas are one line each and the
 * boundaries are pinned in both suites.
 *
 * @param kind today|tomorrow|week|tonight
 * @param today Injected by the tests.
 */
export function quickPick(
  kind: string,
  today?: Date
): { due_date: string; due_time: string | null } | null {
  const from = today || new Date();

  if (kind === 'today') {
    return { due_date: ymd(from), due_time: null };
  }

  if (kind === 'tomorrow') {
    return { due_date: ymd(shift(from, 1)), due_time: null };
  }

  if (kind === 'week') {
    return { due_date: ymd(shift(from, 7)), due_time: null };
  }

  if (kind === 'tonight') {
    return { due_date: ymd(from), due_time: EVENING };
  }

  return null;
}

/**
 * Turn one weekday on or off in a rule's CSV.
 *
 * @param iso 1 (Monday) to 7 (Sunday).
 * @returns Sorted, deduped, and empty when the last one goes.
 */
export function weekdaysToggle(csv: string | null, iso: number): string {
  const day = Number(iso);
  const days = weekdayList(csv);

  if (!Number.isInteger(day) || day < 1 || day > 7) {
    return days.join(',');
  }

  const at = days.indexOf(day);

  if (at === -1) {
    days.push(day);
  } else {
    days.splice(at, 1);
  }

  return days.sort(function (a, b) { return a - b; }).join(',');
}

// ------------------------------------------------------------ small change

/**
 * @returns A `Y-m-d` date, or null for every spelling of none.
 */
function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const said = String(value).slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(said) ? said : null;
}

/**
 * @param value The column is a TIME and may arrive as `HH:MM:SS`.
 */
function timeOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const said = String(value).slice(0, 5);

  return minutesOf(said) === null ? null : said;
}

/**
 * @returns A positive whole number, or null.
 */
function lengthOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const minutes = Number(value);

  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
}

/**
 * @returns Zero survives; it means "on time".
 */
function offsetOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const minutes = Number(value);

  return Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes) : null;
}

/**
 * @returns The page's language, for Intl.
 */
function locale(): string {
  const tag = document.documentElement ? document.documentElement.lang : '';

  return tag || 'en';
}

/**
 * Whether the reader's clock reads in halves.
 *
 * ⚠️ `<html data-clock>`, NOT `Intl`/`navigator.language` — plan
 * dev-docs/2026-09-25-week-start-and-time-format.md §5: `App\Services\
 * RegionPreference::clock()` already resolved `auto|24h|12h` server-side
 * (D3/D9: `auto` follows the LANGUAGE, not the machine), and
 * `inertia.blade.php`/`web/regionSync.ts` keep the attribute in step. Reading
 * it here rather than guessing again is what stops this panel disagreeing
 * with the reader's own Profile setting.
 */
export function halfDayClock(): boolean {
  return (document.documentElement ? document.documentElement.getAttribute('data-clock') : null) === '12h';
}

/**
 * A clock face as the reader's own clock writes it.
 *
 * ⚠️ THE LABEL, NEVER THE VALUE. Everything stored, sent and compared stays
 * `HH:MM` — the `schedule` endpoint validates `H:i`, the day grid does its
 * arithmetic in minutes, and `data-schedule-option` carries the face itself
 * so a picked row round-trips unchanged. This function exists only for the
 * words a reader sees inside the popover.
 *
 * ⚠️ `@piju/core/when/format`'s `clockLabel`, NOT A SECOND FORMATTER — plan
 * dev-docs/2026-09-25-week-start-and-time-format.md §4/§8: no
 * `toLocaleTimeString` outside `core/when/{clock,time}.ts`. The `minutesOf`
 * gate stays first, unchanged, because it is what makes the next warning
 * true regardless of which formatter runs after it.
 *
 * ⚠️ AND THE CHIP IS DELIBERATELY NOT ONE OF THOSE WORDS. It stands beside
 * the cards, whose times are printed by card.blade.php through
 * `Carbon::parse(...)->format('H:i')`; a chip that said "1:30 PM" over a
 * board saying "13:30" would be the same task written two ways on one
 * screen. Localising the chip means localising the server's print first.
 *
 * ⚠️ `24:00` COMES BACK UNTOUCHED, because it is not a clock face — it is
 * the spelling for the end of a day, and `agendaCalc.minutesOf` refuses it
 * for that reason. Rendered as midnight it would name the START of the day
 * the block finishes, which is the one thing that label must not say.
 *
 * @param face `HH:MM`.
 */
export function clockFace(face: string | null): string {
  const raw = String(face === null || face === undefined ? '' : face);

  if (minutesOf(raw) === null) {
    return raw;
  }

  return clockLabel(raw, halfDayClock() ? '12h' : '24h');
}

/**
 * @returns A short weekday name in the page's language.
 */
function weekdayName(iso: number | null): string {
  try {
    return shift(MONDAY, (Number(iso) || 1) - 1)
      .toLocaleDateString(locale(), { weekday: 'short' });
  } catch (error) {
    return String(iso);
  }
}

/**
 * @returns `27 Aug`, in that order in every language.
 */
function dayAndMonth(date: Date): string {
  try {
    return date.getDate() + ' ' + date.toLocaleDateString(locale(), { month: 'short' });
  } catch (error) {
    return String(date.getDate());
  }
}

function dateWord(value: string | null, say: ScheduleTranslate, today?: Date): string {
  if (win.TasksDueLabel) {
    // ⚠️ `label` IS OPTIONAL ON THE SEAM AND THE SCRIPT CALLED IT BARE. The
    // object `web/dueLabel.ts` publishes carries all four members from module
    // scope, so the only way past this branch without one is a hand-made
    // window in a test — which is what the optional marker is there to admit.
    const said = win.TasksDueLabel.label ? win.TasksDueLabel.label(value, say, today) : '';

    if (said !== '') {
      return said;
    }
  }

  return String(value).slice(0, 10);
}

/**
 * Fill `:name` placeholders, longest name first so `:day` cannot eat the
 * front of `:days`.
 *
 * ⚠️ NOTHING CALLS THIS, AND NOTHING DID BEFORE THE MOVE EITHER. It is
 * carried over unchanged rather than dropped, because deleting a function
 * is a decision about the file and this commit is a translation of it; see
 * the port's own report.
 */
function substitute(text: string, params?: Record<string, string | number>): string {
  let said = String(text == null ? '' : text);

  if (!params) {
    return said;
  }

  Object.keys(params)
    .sort(function (a, b) { return b.length - a.length; })
    .forEach(function (name) {
      said = said.split(':' + name).join(String(params[name]));
    });

  return said;
}

function translator(given?: ScheduleTranslate): ScheduleTranslate {
  if (typeof given === 'function') {
    return given;
  }

  return function (key: string, fallback: string, params?: Record<string, string | number>): string {
    return t(key, params);
  };
}

/**
 * The faces still worth showing while somebody types.
 *
 * ⚠️ AT MODULE SCOPE, WHERE THE SCRIPT HAD IT BELOW THE DOM GUARD. A function
 * declaration inside an IIFE is hoisted to the top of it, so this one was
 * reachable from the object literal 1,400 lines above its own `function`
 * keyword — the only member of the pure half written among the live one. A
 * module has no such scope to hoist within, so it is written where it is
 * published from.
 *
 * ⚠️ THE BOX AND THE LIST WERE TWO WAYS TO ANSWER ONE QUESTION, and they
 * ignored each other completely: the list sat at forty-eight rows while the
 * box narrowed to one, so a reader had to decide up front which of the two
 * controls they were using. Now the digits move the list under them.
 *
 * ⚠️ THE PARSED TIME GOES ON TOP, whether or not it is on the step grid.
 * 09:07 is a legal answer — the box has always taken one — and a list that
 * dropped it would be arguing with the field directly above it. It is the
 * same call Enter commits, so what the reader sees first IS what Enter
 * gives them; two code paths for that would be two things to keep agreeing.
 *
 * ⚠️ BUT NOT ON THE END LIST, which is `offGrid` false. Every face there is
 * one endSlots() has already ruled legal — after the start, inside the day,
 * long enough to be a block — and an off-grid entry would put back exactly
 * the picks that list exists to withhold.
 *
 * ⚠️ A BARE `9` REACHES `09:00`, because the leading zero is the product's
 * spelling and not the reader's.
 *
 * @param offGrid Whether a typed time may be offered as itself.
 */
export function narrow(faces: string[], query: string, offGrid: boolean): string[] {
  const text = String(query === null || query === undefined ? '' : query).trim();

  if (text === '') {
    return faces;
  }

  const exact = parseTypedTime(text);
  const digits = text.replace(/[^0-9]/g, '');
  const lower = text.toLowerCase();

  // A face may lead the list when the list already holds it — and, on a
  // start row, when it does not: the box has always taken 09:07, and a
  // list that dropped it would argue with the field above it. The end row
  // has no such licence, so there `offGrid` is false and only faces
  // endSlots() has already ruled legal can be offered.
  const offerable = exact !== null && (offGrid || faces.indexOf(exact) !== -1);

  // ⚠️ SOMEBODY WHO HAS WRITTEN am OR pm HAS SAID WHICH HALF OF THE DAY
  // THEY MEAN, so the other half stops matching — and a meridiem that
  // does not resolve leaves nothing at all rather than falling back to
  // the digits in front of it. `13pm` is a mistype, and answering it with
  // 13:00 would be the list quietly choosing what the box refused.
  if (/(am|pm)\s*$/i.test(text)) {
    // ⚠️ `offerable` IS WHAT PROVES `exact` IS A FACE — it is false for every
    // null. The script indexed the same variable for the same reason.
    return offerable ? [exact as string] : [];
  }

  const hits = faces.filter(function (face) {
    const flat = face.replace(':', '');

    // ⚠️ THE LEADING ZERO IS PUT BACK ONLY ON AN ODD COUNT, because an
    // odd count is what a one-digit hour makes: `9` and `930` are the
    // reader's spelling of `09:00` and `09:30`. Prepending it to an
    // even count matched the MINUTES of another hour instead — `23`
    // reached 02:30 through `0230`, an hour the reader had ruled out
    // with their first keystroke.
    if (digits !== ''
      && (flat.indexOf(digits) === 0
        || (digits.length % 2 === 1 && flat.indexOf('0' + digits) === 0))) {
      return true;
    }

    // ⚠️ AGAINST THE FACE AS THE READER SEES IT. On a twelve-hour page
    // `9` is the front of both `9:00 AM` and `9:00 PM`, and offering
    // one of those two would be the list deciding which the reader
    // meant from a character that says nothing about it.
    return lower !== '' && clockFace(face).toLowerCase().indexOf(lower) === 0;
  });

  if (offerable) {
    const at = hits.indexOf(exact as string);

    if (at !== -1) {
      hits.splice(at, 1);
    }

    hits.unshift(exact as string);
  }

  return hits;
}

// ---------------------------------------------------------- the live half

/** A task as `GET /tasks/items/{task}` sends it, as much of it as render() reads. */
interface TaskPayload {
  viewer_can_edit?: unknown;
  type?: unknown;
  parent?: unknown;
  start_date?: unknown;
  due_date?: unknown;
  due_time?: unknown;
  duration_minutes?: unknown;
  reminder_offset_minutes?: unknown;
  recurrence?: RepeatRuleLike | null;
}

/** What the OK button hands whoever mounted this. */
type CommitHandler = (
  said: ScheduleDraft,
  moved: { scheduleDirty: boolean; recurrenceDirty: boolean },
  was: ScheduleDraft
) => unknown;

interface MountOptions {
  wrap?: HTMLElement;
  onCommit?: CommitHandler;
  onCancel?: () => void;
  t?: ScheduleTranslate;
}

interface RenderOptions {
  canRepeat?: boolean;
}

interface OpenAtOptions {
  anchor?: HTMLElement;
  task?: TaskPayload;
  canRepeat?: boolean;
  onCommit?: CommitHandler;
  onCancel?: () => void;
}

/** One row of a list, as fillList() draws it. */
interface ListItem {
  value: string | number | null;
  label: string;
  past?: boolean;
}

/** What a picked row is handed — a clock face, a reminder offset, or nothing. */
type PickHandler = (value: string | number | null) => void;

/**
 * ⚠️ `focus` AND `select` ARE OPTIONAL BECAUSE THE SCRIPT ASKED WHETHER THEY
 * WERE THERE, `lib.dom` says on every `HTMLElement` that they are, and the
 * things this file hands them are whatever `querySelector` returned against
 * markup it does not own — including, under a test, a stub. `web/filePreview.ts`'s
 * `MaybeFocusable` is the same shape for the same reason.
 */
interface MaybeFocusable {
  focus?(): void;
  select?(): void;
}

/** The same bargain for the two measurements and the one scroll. */
interface MaybeBoxed {
  getBoundingClientRect?(): DOMRect;
}

interface MaybeScrollable {
  scrollIntoView?(options?: ScrollIntoViewOptions): void;
}

interface MaybeAttributed {
  getAttribute?(name: string): string | null;
}

/**
 * What a delegated listener needs off an `event.target`, which `lib.dom`
 * types as a bare `EventTarget` — no `closest`, no `hasAttribute`. The
 * optional markers are the script's own `!target || !target.closest` guard,
 * which is what makes a press on a text node or the document itself a no-op
 * rather than a thrown error inside a handler bound to the whole popover.
 */
interface PressedNode {
  closest?<E extends Element = HTMLElement>(selector: string): E | null;
  hasAttribute?(name: string): boolean;
}

/** An `event.target` this file is about to read or write a form value on. */
type ValuedNode = { value: string };

/**
 * Publish the namespace, then wire the popover.
 *
 * ⚠️ AT MODULE SCOPE AND NOT IN AN EFFECT, because `schedule-cell.js:65` read
 * `window.TasksSchedulePicker` while answering a press, until round 6
 * (2026-09-18) deleted that file too — `task-drawer.js:14096` did the same,
 * until round 5 (2026-09-18) deleted it — and `web/drawer.ts`
 * evaluates this module without importing anything from it. The 38 pure
 * members are assigned BEFORE the DOM guard, which is
 * where the file this replaces put them and the reason `web/seams.ts` types
 * `RawSchedulePicker` off the literal rather than off the object the module
 * leaves behind once the guard has passed.
 *
 * ⚠️ THE OBJECT IS ANNOTATED AGAINST `seams.ts`'s OWN INTERFACE, not inferred.
 * "Typed off the module by reading it" is how the two come to disagree in
 * silence; annotated, the day either side moves is a compile error here.
 */
if (typeof window !== 'undefined') {
  const published: RawSchedulePicker = {
    DAY_MINUTES: DAY_MINUTES,
    SLOT_MINUTES: SLOT_MINUTES,
    START_MINUTES: START_MINUTES,
    EVENING: EVENING,
    ALL_DAY_HOUR: ALL_DAY_HOUR,
    configuredAllDayHour: configuredAllDayHour,
    REMINDER_OFFSETS: REMINDER_OFFSETS,
    SCHEDULE_KEYS: SCHEDULE_KEYS,
    ymd: ymd,
    shift: shift,
    isoWeekdayOf: isoWeekdayOf,
    weekdayList: weekdayList,
    weekdayCsv: weekdayCsv,
    monthGrid: monthGrid,
    timeSlots: timeSlots,
    parseTypedTime: parseTypedTime,
    halfDayClock: halfDayClock,
    clockFace: clockFace,
    narrow: narrow,
    endFromDuration: endFromDuration,
    durationFromEnd: durationFromEnd,
    clampDuration: clampDuration,
    endSlots: endSlots,
    focusCell: focusCell,
    reminderMoment: reminderMoment,
    reminderPast: reminderPast,
    repeatChoiceOf: repeatChoiceOf,
    repeatRuleFor: repeatRuleFor,
    repeatLabel: repeatLabel,
    chipSummary: chipSummary,
    schedulePayload: schedulePayload,
    recurrencePayload: recurrencePayload,
    panelSpot: panelSpot,
    scheduleDirty: scheduleDirty,
    recurrenceDirty: recurrenceDirty,
    ruleOf: ruleOf,
    quickPick: quickPick,
    weekdaysToggle: weekdaysToggle
  };

  win.TasksSchedulePicker = published;

  wire();
}

/**
 * Everything past the DOM guard — the panel, its listeners and the seven
 * members the drawer and the list cell reach for.
 *
 * ⚠️ A FUNCTION BECAUSE A MODULE HAS NO `return`. The file this replaced was
 * an IIFE and bailed out of it with one; the guard, what it protects and what
 * it leaves behind are unchanged. `web/cursor/row.ts` took the same shape for
 * the same reason.
 */
function wire(): void {
  // ⚠️ THE ONE DOM GUARD. Until app.partials.schedule-picker is included by
  // the drawer, there is no popover on any page — and everything below this
  // line, mount() included, simply does not exist. That is deliberate: this
  // file ships before the drawer swaps to it, and a file that wired itself
  // to half-present markup would be a bug waiting for the deploy in between.
  const found = document.querySelector<HTMLElement>('[data-schedule-pop]');

  if (!found) {
    return;
  }

  /**
   * The popover, as a binding that is non-null by DECLARATION rather than by
   * narrowing.
   *
   * ⚠️ THE SECOND NAME IS THE PRICE OF LOSING THE IIFE. The ~80 `function`
   * declarations below are hoisted above the guard, and TypeScript resets a
   * narrowing at the boundary of every one of them — so `pop.hidden` inside
   * `isOpen()` would need an assertion, and so would the other sixty reads.
   * One declared binding here keeps every body reading exactly as it did.
   */
  const pop: HTMLElement = found;

  let wrap = pop.closest<HTMLElement>('[data-schedule-wrap]');
  let chip = wrap ? wrap.querySelector<HTMLElement>('[data-schedule-chip]') : null;
  let twin = wrap ? wrap.querySelector<HTMLElement>('[data-schedule-static]') : null;
  const hint = pop.querySelector<HTMLElement>('[data-schedule-hint]');

  /** Who to tell when the reader is done, and how to say things. */
  const handlers: {
    commit: CommitHandler | null;
    cancel: (() => void) | null;
    translate: ScheduleTranslate | null;
  } = { commit: null, cancel: null, translate: null };

  /**
   * The control the panel is hanging off, when that is not the chip.
   *
   * ⚠️ ONE PANEL, BORROWED. A sub-task row in the drawer and a deadline cell
   * in the list are the same question about a different task — and the answer
   * used to be the browser's own `<input type="date">`, which can say a day
   * and nothing else: no hour, no length, no reminder, no repeat. Rather than
   * a second picker that would drift from this one, the row asks for THIS one
   * and hands it a task, a place to hang and something to do with the answer.
   *
   * ⚠️ WHILE IT IS BORROWED THE CHIP IS NOT TOUCHED. The drawer may be open
   * behind a sub-task's picker showing a DIFFERENT task, and painting its chip
   * from this draft would make the panel state the sub-task's dates as the
   * parent's. See paintChip(), and release() for how the chip's own task is
   * put back afterwards.
   */
  let anchor: HTMLElement | null = null;

  /** Whether the panel is currently somebody else's. */
  let borrowed = false;

  /** The chip owner's handlers, held for the length of a borrow. */
  let lent: { commit: CommitHandler | null; cancel: (() => void) | null } | null = null;

  /**
   * The last task the CHIP was rendered from, so a borrow can be undone.
   *
   * Without it the draft, the baseline and `context` would be left holding
   * the borrower's task, and the next press on the chip would open the panel
   * on a sub-task's schedule under the parent's name.
   */
  let owned: { task: TaskPayload | null; options?: RenderOptions | null } | null = null;

  /** What the reader has built. Committed by OK, thrown away by anything else. */
  let draft = blank();

  /** What the task said when it was rendered, for "has anything changed". */
  let baseline = blank();

  /**
   * A render that arrived while the panel was open, waiting for it to shut.
   *
   * {@see render()} for why it waits rather than being applied.
   */
  let pending: { task: TaskPayload | null; options?: RenderOptions | null } | null = null;

  /**
   * Whether a commit this panel started is still in the air.
   *
   * ⚠️ NOT A LOCK ON THE PANEL, only on the button. The chip may be re-opened
   * while a save is flying — a reader who pressed OK and immediately thought
   * better of a date should not have to wait for the network to say so — and
   * the answer that lands is stashed by {@see render()} rather than dropped
   * over the top of the second draft.
   */
  let inFlight = false;

  /** What this task allows. Nothing here is enforcement — the server refuses. */
  const context = {
    canEdit: false,
    canRepeat: true,
    hasReminder: false,
    milestone: false
  };

  /**
   * Where the reader is INSIDE the panel. Never committed and never sent:
   * which tab, which month each calendar is showing, which layer is open.
   */
  const view: {
    tab: string;
    layer: string | null;
    custom: boolean;
    months: Record<string, { year: number; month: number } | null>;
    focus: Record<string, string | null>;
    refusal: string;
    capped: boolean;
    query: string;
    lastTime: string | null;
  } = {
    tab: 'date',
    layer: null,
    custom: false,
    months: {},
    focus: {},
    // The refusal currently on screen, if any. It survives a repaint and
    // dies the moment the reader changes something — a sentence that stayed
    // after the thing it complained about was fixed would be a panel
    // arguing with a reader who has already agreed.
    refusal: '',
    // Whether the last change shortened the block to fit the day.
    capped: false,
    // What is being typed into the open layer's box, which narrows the list
    // under it. Set only by the input event and cleared by the two doors of
    // a layer, openLayer() and shut() — never seeded from the task's own
    // time, or opening the row would narrow the list to the one answer the
    // reader already has.
    query: '',
    // The clock All Day took away, so turning it back on returns the time
    // the task had rather than an invented one.
    lastTime: null
  };

  /** What to call when a row's list is picked from, by row name. */
  const pickers: Record<string, PickHandler> = {};

  let built = false;

  /**
   * @returns A draft with nothing in it.
   */
  function blank(): ScheduleDraft {
    return {
      start_date: null,
      due_date: null,
      due_time: null,
      duration_minutes: null,
      reminder_offset_minutes: null,
      repeat: null
    };
  }

  function copy(state: ScheduleDraft): ScheduleDraft {
    return {
      start_date: state.start_date,
      due_date: state.due_date,
      due_time: state.due_time,
      duration_minutes: state.duration_minutes,
      reminder_offset_minutes: state.reminder_offset_minutes,
      repeat: state.repeat === null ? null : ruleOf(state.repeat)
    };
  }

  function say(key: string, fallback: string, params?: Record<string, string | number>): string {
    return translator(handlers.translate ?? undefined)(key, fallback, params);
  }

  /** @returns Today, as the product writes a date. */
  function todayYmd(): string {
    return ymd(new Date());
  }

  /**
   * A date, said the way the chip and every list row say it.
   *
   * @returns An em dash when there is nothing there.
   */
  function wordFor(value: string | null): string {
    return value === null ? '—' : dateWord(value, translator(handlers.translate ?? undefined));
  }

  function find<E extends Element = HTMLElement>(selector: string): E | null {
    return pop.querySelector<E>(selector);
  }

  /**
   * @param which time|reminder|repeat|start-date|start-time|end-date|end-time
   */
  function row(which: string): HTMLElement | null {
    return pop.querySelector<HTMLElement>('[data-schedule-row="' + which + '"]');
  }

  function setText(node: HTMLElement | null, text: string): void {
    // ⚠️ AN IDENTICAL WRITE IS NOT A WRITE. The month heading carries
    // aria-live, and paint() runs after every keystroke, every arrow key
    // and every repaint of a layer — so writing the same month name back
    // announced "August 2026" again on each of them, over the top of
    // whatever the reader was actually doing.
    if (node && node.textContent !== text) {
      // textContent, never innerHTML: every one of these is either a
      // translated string or a date the server sent.
      node.textContent = text;
    }
  }

  // ------------------------------------------------------------------- mount

  /**
   * Wire the panel up, once.
   *
   * @returns This file, so a caller can chain into render().
   */
  function mount(options: MountOptions | null): RawSchedulePicker {
    const settings = options || {};

    handlers.commit = settings.onCommit || null;
    handlers.cancel = settings.onCancel || null;
    handlers.translate = settings.t || null;

    // ⚠️ `wrap` IS OPTIONAL, and passing it changes nothing on a page with
    // one picker on it — which is every page, because the drawer is a
    // singleton. It is honoured anyway so the documented argument is not a
    // lie: a caller that names its own wrapper gets ITS chip and ITS span,
    // rather than whichever pair the guard happened to find first.
    if (settings.wrap && settings.wrap !== wrap) {
      wrap = settings.wrap;
      chip = wrap.querySelector<HTMLElement>('[data-schedule-chip]');
      twin = wrap.querySelector<HTMLElement>('[data-schedule-static]');
    }

    if (built) {
      // ⚠️ THE OBJECT IS ON THE WINDOW BY HERE, AND THE CAST SAYS SO: wire()
      // is called from inside the same `typeof window` block that assigned it,
      // one statement later. The script returned the same global unchecked.
      return win.TasksSchedulePicker as RawSchedulePicker;
    }

    built = true;

    if (chip) {
      chip.addEventListener('click', function () {
        if (isOpen()) {
          cancel();
        } else {
          open();
        }
      });
    }

    // ⚠️ EVERYTHING INSIDE THE POPOVER IS ONE DELEGATED LISTENER, and the
    // lists and grids the script builds are why: rebinding a click handler
    // onto 42 fresh cells every time a month is stepped is 42 listeners a
    // step, and the ones on the cells that were thrown away are not
    // collected until the nodes are.
    pop.addEventListener('click', onClick);
    pop.addEventListener('keydown', onKeydown);
    pop.addEventListener('change', onChange);
    // ⚠️ ON THE POPOVER, NOT ON EACH BOX. The three typed fields are drawn
    // by the partial and never replaced, but the same delegation is what
    // lets a fourth be added to it without a second binding site.
    pop.addEventListener('input', onInput);

    buildWeekdayHeaders();
    buildWeekdayBoxes();

    return win.TasksSchedulePicker as RawSchedulePicker;
  }

  /**
   * Fill the chip, and the panel behind it, from a task.
   *
   * ⚠️ AN OPEN PANEL IS NOT REDRAWN, IT IS QUEUED. The drawer re-renders the
   * whole task whenever anything about it is saved — a description, a
   * sub-task, a comment, the schedule this panel itself just committed — and
   * every one of those calls used to rebuild the draft and shut the popover
   * under the reader's hands, which is a half-typed "when" thrown away in
   * answer to a save about something else. So a render that arrives while the
   * panel is open is held, and applied the moment it closes: on OK, on
   * Escape, on a press outside. The chip stays on the draft until then, which
   * is what the reader is looking at.
   *
   * ⚠️ A COMMIT'S OWN RE-RENDER IS NOT AFFECTED, because commit() closes
   * before it hands the draft over — so by the time the server answers, this
   * is the ordinary path and the panel is re-based on what was stored.
   *
   * @param task As GET /tasks/items/{task} sends it.
   */
  function render(task: TaskPayload | null, options?: RenderOptions | null): void {
    if (isOpen()) {
      pending = { task: task, options: options };

      return;
    }

    const payload = task || {};
    const settings = options || {};

    // Whatever was queued is older than this, and this is not queued.
    pending = null;

    // ⚠️ REMEMBERED ONLY WHEN IT IS THE CHIP'S OWN. A borrowed panel is
    // showing somebody else's task, and release() puts this one back —
    // recording the borrower's here would be the panel forgetting whose
    // dates the chip states. See {@see anchor}.
    if (!borrowed) {
      owned = { task: task, options: options };
    }

    context.canEdit = !!payload.viewer_can_edit;
    context.milestone = payload.type === 'milestone';
    // ⚠️ A SUB-TASK NEVER REPEATS: a series of orphans under a parent that
    // does not itself repeat is not something any screen could draw. The
    // service refuses it regardless; this only stops the panel offering it.
    context.canRepeat = settings.canRepeat !== false && context.canEdit && !payload.parent;
    // ⚠️ THE KEY, NOT THE VALUE. A task with no reminder has a null offset;
    // a deployment where the column does not exist yet has no key at all,
    // and the row must be absent there rather than showing "None" for
    // something that cannot be set.
    context.hasReminder = Object.prototype.hasOwnProperty.call(payload, 'reminder_offset_minutes');

    draft = {
      start_date: dateOf(payload.start_date),
      due_date: dateOf(payload.due_date),
      due_time: timeOf(payload.due_time),
      duration_minutes: lengthOf(payload.duration_minutes),
      reminder_offset_minutes: offsetOf(payload.reminder_offset_minutes),
      repeat: payload.recurrence && payload.recurrence.frequency ? ruleOf(payload.recurrence) : null
    };
    baseline = copy(draft);

    view.tab = 'date';
    view.layer = null;
    view.custom = false;
    view.months = {};
    view.focus = {};
    view.refusal = '';
    view.capped = false;
    view.lastTime = null;

    close();
    paintChip();
  }

  // -------------------------------------------------------------- open, shut

  function isOpen(): boolean {
    return !pop.hidden;
  }

  function open(): void {
    if (!context.canEdit) {
      return;
    }

    // A borrowed panel has no chip to check: the control that asked for it
    // is the anchor, and whether THAT may be pressed is the borrower's
    // question, asked before it called openAt().
    if (!borrowed && (!chip || chip.hidden)) {
      return;
    }

    view.layer = null;
    view.custom = false;

    if (context.milestone) {
      view.tab = 'date';
    }

    seedMonth('due', draft.due_date);
    pop.hidden = false;

    expanded(true);
    paint();
    place();

    const first = (pop.querySelector('[data-schedule-tab].is-active')
      || pop.querySelector('[data-schedule-quick]')) as MaybeFocusable | null;

    if (first && first.focus) {
      first.focus();
    }
  }

  /**
   * Shut the panel without deciding anything.
   *
   * ⚠️ AND THIS IS WHERE A QUEUED RENDER LANDS. Everything that shuts the
   * panel comes through here, so there is one place a held task can be taken
   * up — see {@see render()}. Anything reading the draft must therefore read
   * it BEFORE calling this: commit() does.
   */
  function close(): void {
    // ⚠️ WAS IT ACTUALLY OUT? render() shuts the panel too, on a task that
    // arrives while nothing is open — and a borrow is set up by rendering
    // the borrower's task BEFORE the panel is shown. Releasing on every
    // close would therefore give the panel back in the middle of being
    // lent out. See openAt().
    const wasOpen = !pop.hidden;

    pop.hidden = true;
    pop.classList.remove('tasks-schedule-pop--up');
    view.layer = null;
    view.custom = false;
    view.refusal = '';
    view.capped = false;
    // ⚠️ THE CLOCK ALL DAY TOOK AWAY DIES WITH THE PANEL. It exists so that
    // toggling All Day off and on inside one visit returns the time the
    // task had; kept across visits it would put back a time from a session
    // the reader has forgotten, on a task whose date may have moved since.
    // render() clears it too, and has to — a panel that never opened still
    // gets a new task.
    view.lastTime = null;

    expanded(false);

    if (wasOpen && borrowed) {
      release();
    }

    applyPending();
  }

  /**
   * Say whether the panel is out, on whatever opened it.
   */
  function expanded(out: boolean): void {
    const control = opener() as (HTMLElement & { setAttribute?: (name: string, value: string) => void }) | null;

    if (control && control.setAttribute) {
      control.setAttribute('aria-expanded', out ? 'true' : 'false');
    }
  }

  /**
   * Take up the render that was held while the panel was open.
   *
   * ⚠️ CLEARED BEFORE render() IS CALLED, and that is what stops the
   * recursion: render() ends in close(), which lands back here with nothing
   * left to apply.
   */
  function applyPending(): void {
    if (pending === null) {
      return;
    }

    const held = pending;

    pending = null;
    render(held.task, held.options);
  }

  // --------------------------------------------------------- lending it out

  /**
   * Open the panel over a control that is not the chip, for a task that is
   * not the one the chip states.
   *
   * ⚠️ WHY NOT A SECOND, SMALLER PICKER. A sub-task row and a list cell asked
   * for a date with the browser's own `<input type="date">`, which can say a
   * day and nothing else — no hour, no length, no reminder, no repeat — and
   * renders in a format no stylesheet reaches. A cut-down copy of this panel
   * would be a second vocabulary for "when", drifting from this one the first
   * time either changed. So the row borrows THIS panel.
   *
   * ⚠️ THE PANEL MOVES TO <body>. It normally hangs inside the chip's wrapper
   * in the drawer, which is an off-canvas: closed, that whole subtree is
   * display:none, so a list row's popover drawn there would not be on screen
   * at all. Hoisted, it needs the Dispatch tokens with it — hence
   * `.tasks-shell`, the same trick the drawer, the quick-add modal and the
   * drag ghost use for exactly this reason.
   *
   * ⚠️ NOTHING IS SAVED HERE. `onCommit` is handed the same three arguments
   * the chip's own owner gets, and the caller decides what that means: a
   * sub-task posts it, a composer for a task that does not exist yet simply
   * holds it.
   *
   * @returns Whether the panel opened.
   */
  function openAt(options: OpenAtOptions | null): boolean {
    const settings = options || {};

    if (!built || !settings.anchor || !settings.task) {
      return false;
    }

    // Whatever is out belongs to an earlier press, and the reader has just
    // made another one. cancel() releases any borrow it was holding.
    if (isOpen()) {
      cancel();
    }

    borrowed = true;
    anchor = settings.anchor;
    lent = { commit: handlers.commit, cancel: handlers.cancel };
    handlers.commit = settings.onCommit || null;
    handlers.cancel = settings.onCancel || null;

    home();
    pop.classList.add('tasks-schedule-pop--anchored', 'tasks-shell');
    document.body.appendChild(pop);

    render(settings.task, { canRepeat: settings.canRepeat });
    open();

    if (!isOpen()) {
      // canEdit said no. Nothing was shown, so nothing has to be undone
      // by the reader — but the panel is still lent out and would stay
      // that way until something else closed it.
      release();

      return false;
    }

    window.addEventListener('resize', follow);
    // ⚠️ CAPTURE. A scroll event does not bubble, and the box the row is in
    // — the drawer's scroller, the list's own — is not the document. In the
    // capture phase every one of them is heard.
    document.addEventListener('scroll', follow, true);

    return true;
  }

  /**
   * Give the panel back to the chip.
   */
  function release(): void {
    window.removeEventListener('resize', follow);
    document.removeEventListener('scroll', follow, true);

    home();
    borrowed = false;
    anchor = null;

    if (lent) {
      handlers.commit = lent.commit;
      handlers.cancel = lent.cancel;
      lent = null;
    }

    // ⚠️ AND THE DRAFT GOES BACK TOO. It, the baseline and `context` are
    // all holding the borrower's task; leaving them there would open the
    // chip on a sub-task's dates under its parent's name. A render already
    // queued is newer than this and wins — close() applies it next.
    if (pending === null && owned) {
      render(owned.task, owned.options);
    }
  }

  /**
   * Put the popover back where the markup has it, undoing the hoist.
   */
  function home(): void {
    pop.classList.remove('tasks-schedule-pop--anchored', 'tasks-shell');
    pop.style.top = '';
    pop.style.left = '';

    if (wrap && pop.parentNode !== wrap) {
      wrap.appendChild(pop);
    }
  }

  /**
   * Keep a hoisted panel with the control it belongs to.
   *
   * ⚠️ IT FOLLOWS RATHER THAN CLOSING. A reader who scrolls a list with the
   * panel open is looking for the row it is about, not dismissing it — and a
   * panel that vanished on the first scroll of a trackpad would be a control
   * nobody could keep still.
   */
  function follow(): void {
    if (!borrowed || !isOpen()) {
      return;
    }

    // ⚠️ A ROW CAN BE REDRAWN UNDER AN OPEN PANEL. The drawer rebuilds its
    // whole sub-task list after any save, and a list redraws when a
    // colleague changes something — either replaces the very element this
    // is hanging off. A detached node has no rectangle, so the panel would
    // walk to the corner of the window and sit there pointing at a row that
    // no longer exists. Gone is gone: dismiss it.
    if (anchor && anchor.isConnected === false) {
      cancel();

      return;
    }

    place();
  }

  /**
   * Give up: put the draft back the way the task had it, and say so.
   *
   * ⚠️ NO NETWORK, EVER. Outside-click and Escape both land here, and a
   * dismissal that saved would make "I did not mean that" impossible to say.
   */
  function cancel(): void {
    if (!isOpen()) {
      return;
    }

    // ⚠️ READ BEFORE close(), which is where a borrow ends — and after it
    // both the control to give focus back to and whose draft the chip is
    // stating have changed. See openAt().
    const lender = borrowed;
    const back = opener() as MaybeFocusable | null;
    const said = handlers.cancel;

    draft = copy(baseline);
    close();

    // A borrowed panel never wrote to the chip and release() has already
    // re-based it on the task it belongs to; painting it here would state
    // the borrower's draft under the owner's name.
    if (!lender) {
      paintChip();
    }

    if (back && back.focus) {
      back.focus();
    }

    if (said) {
      said();
    }
  }

  /**
   * The control the open panel belongs to.
   */
  function opener(): HTMLElement | null {
    return borrowed ? anchor : chip;
  }

  /**
   * Shut the topmost layer that is open, if any.
   *
   * ⚠️ FOR THE DRAWER'S ESCAPE STACK, which has to close the innermost thing
   * first: the custom repeat panel, then whichever list or calendar is out,
   * then the popover, then the drawer. Every one of those steps is somebody
   * pressing Escape once and expecting one thing to close.
   *
   * @returns Whether anything closed.
   */
  function closeInnerLayer(): boolean {
    if (!isOpen()) {
      return false;
    }

    if (view.custom) {
      view.custom = false;
      paint();

      return true;
    }

    if (view.layer !== null) {
      const opened = row(view.layer);

      view.layer = null;
      paint();

      const button = (opened ? opened.querySelector('[data-schedule-open]') : null) as MaybeFocusable | null;

      if (button && button.focus) {
        button.focus();
      }

      return true;
    }

    return false;
  }

  /**
   * Decide whether the panel opens downwards or upwards.
   *
   * ⚠️ MEASURED AGAINST `.tasks-drawer-scroll`, not the window. The popover
   * lives INSIDE that box and is clipped by it, so "is there room" is a
   * question about the scroll container's bottom edge — the viewport's is
   * further down and would answer yes for a panel about to be cut in half.
   */
  function place(): void {
    pop.classList.remove('tasks-schedule-pop--up');

    if (borrowed) {
      placeAt();

      return;
    }

    const measurable = pop as unknown as MaybeBoxed;

    if (!wrap || !measurable.getBoundingClientRect) {
      return;
    }

    const box = pop.getBoundingClientRect();
    const at = wrap.getBoundingClientRect();
    const scroller = wrap.closest('.tasks-drawer-scroll');
    const edge = scroller ? scroller.getBoundingClientRect() : null;
    const bottom = edge ? edge.bottom : (window.innerHeight || 0);
    const top = edge ? edge.top : 0;

    if (box.bottom > bottom && (at.top - box.height) > top) {
      pop.classList.add('tasks-schedule-pop--up');
    }

    const scrollable = pop as unknown as MaybeScrollable;

    if (scrollable.scrollIntoView) {
      scrollable.scrollIntoView({ block: 'nearest' });
    }
  }

  /**
   * Where a BORROWED panel goes: beside the control that asked for it.
   *
   * ⚠️ MEASURED AGAINST THE WINDOW, not against a scroll box. The panel is
   * hoisted to <body> and positioned `fixed` for exactly this reason — the
   * row it belongs to sits inside a table, a drawer or both, and a popover
   * that obeyed either would be clipped by it.
   *
   * ⚠️ AND CLAMPED ON BOTH AXES, not only flipped. A cell at the right
   * edge of a wide list has a panel wider than the room beside it, and a
   * panel taller than the viewport has no side to flip to at all: both end
   * with an edge off screen unless the last word is "stay inside the
   * window".
   */
  function placeAt(): void {
    const control = anchor as unknown as MaybeBoxed | null;
    const measurable = pop as unknown as MaybeBoxed;

    if (!control || !control.getBoundingClientRect || !measurable.getBoundingClientRect) {
      return;
    }

    const spot = panelSpot(
      control.getBoundingClientRect(),
      measurable.getBoundingClientRect(),
      { width: window.innerWidth || 0, height: window.innerHeight || 0 }
    );

    pop.style.top = spot.top + 'px';
    pop.style.left = spot.left + 'px';
  }

  // ----------------------------------------------------------------- commit

  /**
   * Take what the panel says, and hand it to whoever mounted this.
   *
   * ⚠️ THE START/END ORDER IS REFUSED HERE rather than at the server.
   * ScheduleRequest answers a start after its due date with a 422 whose
   * message is about a field the reader did not think they were touching; a
   * sentence under the buttons is the same refusal, in time to fix it.
   *
   * ⚠️ ONE PRESS AT A TIME. OK is disabled while a save is in the air, and
   * this refuses anyway — the button is drawn from `inFlight` and a second
   * Enter can arrive between the press and the repaint. Two commits of one
   * draft are two writes and two "Saved"s for one decision, and if the reader
   * changed something in between they are also two DIFFERENT drafts racing
   * for the same columns.
   *
   * ⚠️ AND THE DRAFT IS READ BEFORE THE PANEL SHUTS. close() takes up any
   * render held while this was open ({@see render()}), which replaces the
   * draft with what the server last said — so reading it afterwards would
   * commit the task's stored schedule back over the top of the edit that was
   * just made.
   */
  function commit(): void {
    if (inFlight) {
      return;
    }

    if (draft.start_date !== null && draft.due_date !== null && draft.start_date > draft.due_date) {
      refuse(say('schedule_end_before_start', 'The end cannot be before the start.'));

      return;
    }

    const moved = {
      scheduleDirty: scheduleDirty(draft, baseline),
      recurrenceDirty: recurrenceDirty(draft.repeat, baseline.repeat)
    };
    const said = copy(draft);
    const was = copy(baseline);
    // ⚠️ ALL FOUR READ BEFORE close(), which is where a borrow ends: after
    // it the handler, the chip's draft and the control to hand focus back
    // to have all reverted to the panel's owner. See cancel(), which reads
    // the same three for the same reason.
    const lender = borrowed;
    const back = opener() as MaybeFocusable | null;
    const save = handlers.commit;

    close();

    if (!lender) {
      paintChip();
    }

    if (back && back.focus) {
      back.focus();
    }

    // ⚠️ THE BASELINE DOES NOT MOVE HERE. Whoever mounted this saves, and
    // then calls render() with what the SERVER said — which is the only
    // answer worth measuring the next edit against, because the service
    // clears a time whose date has gone. A save that fails is a render()
    // back to `current`, and the panel comes back with it.
    //
    // ⚠️ AND THE BASELINE GOES WITH THE DRAFT. schedulePayload() needs both
    // to decide whether an offset this control cannot draw was touched or
    // merely carried — see its docblock.
    if (!save) {
      return;
    }

    const answer = save(said, moved, was) as { then?: (ok: () => void, bad: () => void) => void } | null;

    // A caller that hands back a promise is telling us when it is done. One
    // that does not has nothing in flight to wait for.
    if (answer && typeof answer.then === 'function') {
      inFlight = true;
      paintFoot();
      answer.then(settle, settle);
    }
  }

  /**
   * The commit has landed, one way or the other.
   */
  function settle(): void {
    inFlight = false;
    paintFoot();
  }

  /**
   * Empty the draft — and only the draft. Nothing is written until OK.
   */
  function clearAll(): void {
    draft = blank();
    view.layer = null;
    view.custom = false;
    changed();
  }

  /**
   * The draft has moved: forget any refusal, and draw it all again.
   *
   * @param note 'capped' when the last change shortened the block to fit the
   *             day, which is worth saying once.
   */
  function changed(note?: string): void {
    view.refusal = '';
    view.capped = note === 'capped';
    paint();
  }

  /**
   * Move the clock, keeping the block inside the day it now starts in.
   *
   * ⚠️ A SPAN ACROSS MIDNIGHT IS UNREPRESENTABLE — one date, one time, one
   * length — so a task moved from nine in the morning to eleven at night is
   * SHORTENED rather than wrapped, by the agenda's own clamp. It is worth a
   * sentence: an hour that silently became forty minutes is a number the
   * reader did not choose.
   *
   * @returns 'capped' when the length had to give way.
   */
  function setDueTime(value: string | null): string {
    const wanted = draft.duration_minutes;

    draft.due_time = value;
    draft.duration_minutes = clampDuration(value, wanted);

    return wanted !== null
      && draft.duration_minutes !== null
      && draft.duration_minutes < wanted ? 'capped' : '';
  }

  function refuse(message: string): void {
    view.refusal = message;
    paintHint();
  }

  // ------------------------------------------------------------------ paint

  /**
   * The chip, and its read-only twin.
   *
   * ⚠️ A READER WHO MAY NOT EDIT GETS THE SPAN, NOT A DISABLED BUTTON. A
   * greyed control says "you could change this, but not now", which is not
   * what a viewer's rights mean.
   */
  function paintChip(): void {
    // ⚠️ NOT A WORD WHILE THE PANEL IS LENT OUT. paint() runs after every
    // keystroke, and the chip states the task the DRAWER is showing — which
    // during a borrow is not the task in the draft. Writing it here made the
    // parent's chip say the sub-task's dates. See {@see anchor}.
    if (borrowed) {
      return;
    }

    const said = chipSummary(draft, translator(handlers.translate ?? undefined));
    const bare = draft.start_date === null
      && draft.due_date === null
      && draft.due_time === null
      && repeatChoiceOf(draft.repeat, draft.due_date) === 'none';

    if (chip) {
      chip.hidden = !context.canEdit;
      chip.classList.toggle('is-empty', bare);
      setText(chip.querySelector<HTMLElement>('[data-schedule-chip-text]'), said);
    }

    if (twin) {
      twin.hidden = context.canEdit;
      setText(twin.querySelector<HTMLElement>('[data-schedule-static-text]'), said);
    }
  }

  /**
   * Everything inside the popover, from the one draft.
   *
   * ⚠️ ONE FUNCTION, CALLED AFTER EVERY CHANGE. The two tabs are one model
   * drawn twice — the Date tab's calendar and the Duration tab's "End date"
   * are the same `due_date`, its Time row and the Duration tab's "Start time"
   * are the same `due_time` — so there is no syncing to get wrong. There is
   * only what the draft currently says.
   */
  function paint(): void {
    paintChip();
    paintTabs();
    paintCalendar('due', draft.due_date, draft.start_date);
    paintRows();
    paintDuration();
    paintHint();
    paintFoot();
  }

  /**
   * The footer's two buttons.
   *
   * ⚠️ ONLY OK IS TAKEN AWAY BY A SAVE IN FLIGHT. Clear touches the draft and
   * nothing else, so it stays live — a reader who pressed OK and wants to
   * start again should not have to wait for a network round trip to be
   * allowed to empty a panel that has not been written back yet.
   */
  function paintFoot(): void {
    const ok = find<HTMLButtonElement>('[data-schedule-ok]');

    if (ok) {
      ok.disabled = inFlight;
    }
  }

  function paintTabs(): void {
    const tabs = find('[data-schedule-tabs]');

    // ⚠️ A MILESTONE HAS NO DURATION TAB, AND THEN NO TAB STRIP EITHER. The
    // server nulls a milestone's start date on every write, so the tab
    // would offer two fields whose values are discarded — and one tab on
    // its own is not a choice, it is a heading pretending to be one.
    if (tabs) {
      tabs.hidden = context.milestone;
    }

    // ⚠️ `NodeList.forEach`, WHERE THE SCRIPT WROTE `Array.prototype.forEach.call`.
    // Same walk, same order, same nodes — a `NodeList` has carried its own
    // `forEach` since 2016 and `lib.dom` declares it, which `Function.prototype.call`
    // under `strictBindCallApply` does not typecheck. `web/noteMenu.ts:317`
    // records the same swap.
    pop.querySelectorAll<HTMLElement>('[data-schedule-tab]').forEach(function (tab) {
      const which = tab.getAttribute('data-schedule-tab');
      const on = which === view.tab;

      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.setAttribute('tabindex', on ? '0' : '-1');
    });

    pop.querySelectorAll<HTMLElement>('[data-schedule-panel]').forEach(function (panel) {
      panel.hidden = panel.getAttribute('data-schedule-panel') !== view.tab;
    });
  }

  /**
   * One month, its heading, and its 42 days.
   *
   * @param which due|start|end
   * @param chosen The date this calendar sets.
   * @param paired The other end of the span, drawn as context.
   */
  function paintCalendar(which: string, chosen: string | null, paired: string | null): void {
    const block = pop.querySelector<HTMLElement>('[data-schedule-cal="' + which + '"]');

    if (!block) {
      return;
    }

    seedMonth(which, chosen);

    // ⚠️ SEEDED ONE LINE ABOVE, WHICH IS THE WHOLE OF THE GUARANTEE.
    // seedMonth() writes `view.months[which]` unless it is already holding
    // one; the script read the slot back the same way.
    const shown = view.months[which] as { year: number; month: number };
    const grid = block.querySelector<HTMLElement>('[data-schedule-grid]');
    const heading = block.querySelector<HTMLElement>('[data-schedule-month]');

    if (!grid) {
      return;
    }

    setText(heading, monthName(shown.year, shown.month));

    const here = todayYmd();
    const cells = monthGrid(shown.year, shown.month, here);
    let focused = view.focus[which] || chosen || here;
    const active = document.activeElement as (Element & MaybeAttributed) | null;
    const holding = active !== null
      && !!active.getAttribute
      && active.getAttribute('data-ymd') !== null
      && grid.contains(active);

    // ⚠️ THE FALLBACK PREFERS A DAY OF THE MONTH ON SCREEN. Stepping a
    // month drops the old focus, and cells[0] is a leading day of the month
    // BEFORE in every grid but the six-a-year that open on a Monday — so
    // the tab stop, and the ring that follows it, landed outside the month
    // the heading names.
    focused = focusCell(cells, focused, here) as string;
    view.focus[which] = focused;
    grid.textContent = '';

    let week: HTMLElement | null = null;

    cells.forEach(function (cell, index) {
      if (index % 7 === 0) {
        week = document.createElement('div');
        week.className = 'tasks-schedule-week';
        week.setAttribute('role', 'row');
        grid.appendChild(week);
      }

      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'tasks-schedule-day'
        + (cell.inMonth ? '' : ' is-outside')
        + (cell.isToday ? ' is-today' : '')
        + (cell.ymd === chosen ? ' is-selected' : '')
        + (cell.ymd !== chosen && cell.ymd === paired ? ' is-paired' : '');
      button.setAttribute('role', 'gridcell');
      button.setAttribute('data-ymd', cell.ymd);
      button.setAttribute('data-schedule-day', which);
      // ⚠️ ONE CELL IN THE TAB ORDER, and the arrow keys move which. A
      // grid of 42 tab stops is a grid a keyboard reader has to tab
      // through to leave.
      button.setAttribute('tabindex', cell.ymd === focused ? '0' : '-1');

      if (cell.ymd === chosen) {
        button.setAttribute('aria-selected', 'true');
      }

      button.textContent = String(cell.day);
      // ⚠️ THE FIRST CELL OPENS THE FIRST WEEK, which is what makes this
      // non-null: index 0 satisfies `index % 7 === 0` before any append.
      (week as unknown as HTMLElement).appendChild(button);
    });

    if (holding) {
      const back = grid.querySelector('[data-ymd="' + focused + '"]') as MaybeFocusable | null;

      if (back && back.focus) {
        back.focus();
      }
    }
  }

  /**
   * Time, Reminder and Repeat — what each is holding, and whether it may be
   * asked at all.
   */
  function paintRows(): void {
    // ⚠️ NO DATE, NO TIME. Every screen in this product places a task by its
    // date, so a time on a task without one is invisible — and TaskService
    // clears it on the way in for exactly that reason. Mirroring the server
    // here is what stops the panel offering a value it is about to lose.
    const dated = draft.due_date !== null;

    fillRow('time', draft.due_time === null ? '—' : clockFace(draft.due_time), !dated);
    fillRow(
      'reminder',
      reminderLabel(draft.reminder_offset_minutes),
      !dated,
      !context.hasReminder
    );
    fillRow(
      'repeat',
      repeatLabel(draft.repeat, draft.due_date, translator(handlers.translate ?? undefined)),
      false,
      !context.canRepeat
    );

    if (view.layer === 'time') {
      fillTimeList('time', timeSlots(START_MINUTES), draft.due_time, function (value) {
        // ⚠️ A CLOCK FACE OR THE "No time" ROW, NEVER A NUMBER. optionValue()
        // turns an all-digit attribute into one, and `09:30` is not all
        // digits; the only other value this list carries is the literal
        // `null`. The script handed the same value straight on.
        shut(setDueTime(value as string | null));
      }, true);
    }

    if (view.layer === 'reminder') {
      fillList('reminder', reminderItems(), draft.reminder_offset_minutes, function (value) {
        // ⚠️ AN OFFSET OR NOTHING — REMINDER_OFFSETS' own numbers, written
        // into the attribute by fillList() and read back by optionValue().
        draft.reminder_offset_minutes = value as number | null;
        shut();
      });
    }

    if (view.layer === 'repeat') {
      fillRepeat();
    }

    // ⚠️ OUTSIDE THE LAYER CHECK. The seven discs are built once and only
    // their pressed state is painted; leaving that to the branch above
    // meant a rule changed from anywhere else came back to a panel still
    // showing the days it had before.
    paintCustom();
  }

  /**
   * The Duration tab: a start, an end, and the switch that removes the clock
   * from both.
   */
  function paintDuration(): void {
    const dated = draft.due_date !== null;
    const end = endFromDuration(draft.due_time, draft.duration_minutes);

    fillRow('start-date', wordFor(draft.start_date), false);
    fillRow('start-time', draft.due_time === null ? '—' : clockFace(draft.due_time), !dated);
    fillRow('end-date', wordFor(draft.due_date), false);
    fillRow('end-time', end === null ? '—' : clockFace(end), !dated || draft.due_time === null);

    const toggle = find<HTMLButtonElement>('[data-schedule-allday]');

    if (toggle) {
      toggle.setAttribute('aria-pressed', draft.due_time === null ? 'true' : 'false');
      toggle.disabled = !dated;
    }

    if (view.layer === 'start-date') {
      paintCalendar('start', draft.start_date, draft.due_date);
    }

    if (view.layer === 'end-date') {
      paintCalendar('end', draft.due_date, draft.start_date);
    }

    if (view.layer === 'start-time') {
      fillTimeList('start-time', timeSlots(START_MINUTES), draft.due_time, function (value) {
        // paintRows()'s own note: a face, or the "No time" row's null.
        shut(setDueTime(value as string | null));
      }, true);
    }

    if (view.layer === 'end-time') {
      // ⚠️ THE LIST STARTS ONE STEP AFTER THE START AND ENDS AT 24:00, so
      // an end that is not after its start is not something the reader
      // can pick at all. Typing one is still possible, and is refused
      // where it is typed.
      //
      // ⚠️ AND IT STILL GOES THROUGH lengthForEnd(). Nothing endSlots()
      // offers can fail it — that is the point of the list — but two
      // paths writing the same field by two different rules is how one of
      // them drifts, and this is the cheaper half to keep honest.
      fillTimeList('end-time', endSlots(draft.due_time), end, function (value) {
        // The end list carries clock faces only — it is never offered a
        // "No time" row, which is what `isStart` false means.
        const minutes = lengthForEnd(value as string);

        if (minutes !== null) {
          draft.duration_minutes = minutes;
          shut();
        }
      });
    }
  }

  /**
   * The sentence under the buttons.
   *
   * ⚠️ ONE LINE, AND THE FIRST CLAIM ON IT WINS. Each branch below asks
   * whether the line is still empty rather than re-testing the branches above
   * it, so the order in the source IS the priority: what the panel refused,
   * then what it changed on the reader's behalf, then what will not happen,
   * then what needs explaining.
   */
  function paintHint(): void {
    if (!hint) {
      return;
    }

    const refusal = view.refusal !== '';
    let message = view.refusal;

    if (message === '' && view.capped) {
      message = say('schedule_duration_capped', 'Shortened to fit the day.');
    }

    // ⚠️ THE REMINDER THE TASK ALREADY HAS MAY ITSELF BE IN THE PAST, and
    // greying the row it sits on is not enough to say so — the reader is
    // not in the menu, they are looking at a panel that shows "A day
    // before" on a task due in ten minutes. Above the span note below,
    // because this is something that will not happen and that one is only
    // an explanation of where the times land.
    if (message === '' && context.hasReminder
      && reminderPast(draft, draft.reminder_offset_minutes)) {
      message = say('reminder_past', 'That reminder has already gone by.');
    }

    // ⚠️ A SPAN WHOSE ENDS ARE DIFFERENT DAYS STILL HAS ONE CLOCK.
    // `due_time` and `duration_minutes` sit on the DUE day — the agenda
    // draws the block there — so a start three days earlier does not make
    // the times ambiguous, it makes them worth explaining. The times stay
    // enabled: a span that is timed on its last day is a normal thing.
    if (message === '' && draft.start_date !== null && draft.due_date !== null
      && draft.start_date < draft.due_date && draft.due_time !== null) {
      message = say('schedule_times_on_due_day', 'Times apply to the day it is due.');
    }

    setText(hint, message);
    hint.hidden = message === '';
    hint.classList.toggle('is-refusal', refusal);
  }

  // ------------------------------------------------------------- the pieces

  function fillRow(which: string, value: string, locked: boolean, gone?: boolean): void {
    const wrapper = row(which);

    if (!wrapper) {
      return;
    }

    wrapper.hidden = !!gone;
    wrapper.classList.toggle('is-open', view.layer === which);

    const button = wrapper.querySelector<HTMLButtonElement>('[data-schedule-open]');
    const slot = wrapper.querySelector<HTMLElement>('[data-schedule-value]');
    const layer = wrapper.querySelector<HTMLElement>('[data-schedule-layer]');

    if (button) {
      button.disabled = !!locked;
      button.setAttribute('aria-expanded', view.layer === which ? 'true' : 'false');
    }

    if (slot) {
      setText(slot, value);
      slot.classList.toggle('is-empty', value === '—');
    }

    if (layer) {
      layer.hidden = view.layer !== which;
    }
  }

  /**
   * @param empty What to say when there are no items at all.
   * @param lead The row Enter would commit, marked as such.
   */
  function fillList(
    which: string,
    items: ListItem[],
    checked: string | number | null,
    onPick: PickHandler,
    empty?: string | null,
    lead?: string | number | null
  ): void {
    const wrapper = row(which);
    const slots = wrapper ? wrapper.querySelector<HTMLElement>('[data-schedule-slots]') : null;

    if (!slots) {
      return;
    }

    slots.textContent = '';
    pickers[which] = onPick;

    const list = document.createElement('div');

    list.className = 'tasks-schedule-list';

    items.forEach(function (item) {
      const on = String(item.value) === String(checked);
      const button = document.createElement('button');

      // ⚠️ THE LEAD IS NOT THE TICK. The tick says what the task holds
      // now; this says what Enter is about to give it, and while a list
      // is narrowed those are usually different rows.
      const first = lead !== null && lead !== undefined && String(item.value) === String(lead);

      button.type = 'button';
      button.className = 'tasks-schedule-option'
        + (on ? ' is-on' : '')
        + (first ? ' is-lead' : '')
        + (item.past ? ' is-past' : '');
      button.setAttribute('data-schedule-option', String(item.value));

      if (on) {
        button.setAttribute('aria-current', 'true');
      }

      // ⚠️ DISABLED, NOT MERELY GREY. A row a reader can still press is a
      // row that saves — and the delegated click handler reads the
      // attribute, not the colour. A disabled button emits no click, so
      // one property carries both halves of the refusal.
      if (item.past) {
        button.disabled = true;
      }

      const tick = document.createElement('i');

      tick.className = 'fas fa-check';
      tick.setAttribute('aria-hidden', 'true');
      button.appendChild(tick);
      button.appendChild(document.createTextNode(item.label));
      list.appendChild(button);
    });

    if (items.length === 0 && empty) {
      const said = document.createElement('p');

      said.className = 'tasks-schedule-nothing';
      said.textContent = empty;
      list.appendChild(said);
    }

    slots.appendChild(list);

    // ⚠️ THE CHOSEN ROW IS SCROLLED TO, or a list of 48 half-hours opens at
    // midnight on a task due at four in the afternoon. While the list is
    // narrowed the lead comes first: the row the reader is heading for is
    // the one at the top, not the one they are leaving behind.
    const current = (slots.querySelector('.tasks-schedule-option.is-lead')
      || slots.querySelector('.tasks-schedule-option.is-on')) as MaybeScrollable | null;

    if (current && current.scrollIntoView) {
      current.scrollIntoView({ block: 'nearest' });
    }
  }

  /**
   * ⚠️ THE WAY OUT IS THE FIRST ROW, on the two lists that hold a start.
   * `optionValue` reads an option's attribute back as null when it says
   * `null`, so this round-trips to setDueTime(null) — the same call the All
   * Day switch makes on the other tab, from the tab the reader is already on.
   * The end list is not offered one: an end with nothing to end is not a
   * shorter block, it is the length being cleared, and that is what emptying
   * the box says.
   *
   * @param isStart Whether the list opens with "No time".
   */
  function fillTimeList(
    which: string,
    faces: string[],
    checked: string | null,
    onPick: PickHandler,
    isStart?: boolean
  ): void {
    const narrowed = narrow(faces, view.layer === which ? view.query : '', !!isStart);

    const items: ListItem[] = narrowed.map(function (face) {
      return { value: face, label: clockFace(face) };
    });

    // ⚠️ ONLY WHILE THE BOX IS EMPTY. "No time" is not a match for `9`, and
    // a row that stayed at the head of a narrowed list would be the one
    // thing Enter could not mean.
    if (isStart && view.query === '') {
      items.unshift({ value: null, label: say('schedule_no_time', 'No time') });
    }

    // ⚠️ NOTHING LEFT IS SAID, NOT DRAWN BLANK. An empty layer under a box
    // holding four characters reads as a list that has failed to load,
    // where a sentence says which of the two the reader has to change.
    fillList(
      which,
      items,
      checked,
      onPick,
      items.length === 0 ? say('schedule_time_not_understood', 'Not a time. Try 9:30, 930, or 9pm.') : null,
      view.query === '' ? null : (narrowed.length === 0 ? null : narrowed[0])
    );

    const owner = row(which);
    const typed = owner ? owner.querySelector<HTMLInputElement>('[data-schedule-typed]') : null;

    // ⚠️ THE BOX WEARS THE SAME FACE AS THE ROWS UNDER IT, and it can:
    // parseTypedTime() reads a meridiem, so `1:30 PM` written here comes
    // back as 13:30 when it is typed over and committed.
    if (typed && document.activeElement !== typed) {
      typed.value = checked === null ? '' : clockFace(checked);
    }
  }

  /**
   * The repeat menu, and the custom panel folded under its last row.
   */
  function fillRepeat(): void {
    const menu = find('[data-schedule-repeat-menu]');

    if (!menu) {
      return;
    }

    // ⚠️ THE OPEN PANEL WEARS THE TICK. While the custom fields are
    // unfolded, the row the reader is editing IS Custom — and a rule they
    // have not finished building still resolves to a preset for as long as
    // its interval is 1 and its weekdays match the due date, so the tick sat
    // on "Every week" above an open panel headed Custom. It moves back to
    // whatever the rule says the moment the panel is folded away.
    const chosen = view.custom ? 'custom' : repeatChoiceOf(draft.repeat, draft.due_date);
    const translate = translator(handlers.translate ?? undefined);

    menu.textContent = '';

    const list = document.createElement('div');

    list.className = 'tasks-schedule-list';

    repeatChoices().forEach(function (choice) {
      const button = document.createElement('button');
      const on = choice === chosen;

      button.type = 'button';
      button.className = 'tasks-schedule-option' + (on ? ' is-on' : '');
      button.setAttribute('data-schedule-repeat', choice);

      if (on) {
        button.setAttribute('aria-current', 'true');
      }

      const tick = document.createElement('i');

      tick.className = 'fas fa-check';
      tick.setAttribute('aria-hidden', 'true');
      button.appendChild(tick);
      // ⚠️ THE LAST TWO ROWS NAME THEMSELVES. repeatRuleFor('custom')
      // answers the rule the panel OPENS on, which is a weekly one — so
      // labelling that row by its rule would put "Every week" under
      // "Every week". The other five say what they would do.
      button.appendChild(document.createTextNode(
        choice === 'custom'
          ? translate('repeat_custom', 'Custom')
          : repeatLabel(repeatRuleFor(choice, draft.due_date), draft.due_date, translate)
      ));
      list.appendChild(button);
    });

    menu.appendChild(list);

    const custom = find('[data-schedule-custom]');

    if (custom) {
      custom.hidden = !view.custom;
    }
  }

  function repeatChoices(): string[] {
    return ['none', 'daily', 'weekly', 'monthly', 'yearly', 'weekdays', 'custom'];
  }

  /**
   * The custom panel's five fields, from the rule the draft is holding.
   */
  function paintCustom(): void {
    const rule = ruleOf(draft.repeat);
    const interval = find<HTMLInputElement>('[data-schedule-interval]');
    const mode = find<HTMLSelectElement>('[data-schedule-mode]');
    const ends = find<HTMLInputElement>('[data-schedule-ends]');
    const max = find<HTMLInputElement>('[data-schedule-max]');

    if (interval && document.activeElement !== interval) {
      interval.value = String(rule.interval);
    }

    if (mode) {
      mode.value = rule.mode;
    }

    if (ends && document.activeElement !== ends) {
      ends.value = rule.ends_on === null ? '' : rule.ends_on;
    }

    if (max && document.activeElement !== max) {
      max.value = rule.max_occurrences === null ? '' : String(rule.max_occurrences);
    }

    const chosen = weekdayList(rule.weekdays);

    // paintTabs()'s own note on `NodeList.forEach`.
    pop.querySelectorAll<HTMLElement>('[data-schedule-weekday]').forEach(function (box) {
      const day = Number(box.getAttribute('data-schedule-weekday'));

      box.setAttribute('aria-pressed', chosen.indexOf(day) === -1 ? 'false' : 'true');
    });
  }

  function reminderLabel(offset: number | null): string {
    if (offset === null) {
      return say('reminder_none', 'None');
    }

    if (offset === 0) {
      return say('reminder_on_time', 'When it is due');
    }

    if (offset === 5) {
      return say('reminder_5_min', '5 minutes before');
    }

    if (offset === 30) {
      return say('reminder_30_min', '30 minutes before');
    }

    if (offset === 60) {
      return say('reminder_1_hour', 'An hour before');
    }

    if (offset === 1440) {
      return say('reminder_1_day', 'A day before');
    }

    if (offset === 2880) {
      return say('reminder_2_days', 'Two days before');
    }

    if (offset === 10080) {
      return say('reminder_1_week', 'A week before');
    }

    // ⚠️ NOT "A DAY BEFORE" FOR EVERYTHING ELSE. TaskReminder::OFFSETS is
    // what the requests validate against, so nothing else can be stored
    // today — but a chain whose last branch swallows every unknown number
    // is a chain that will one day mislabel a sixth offset rather than
    // showing it.
    return String(offset);
  }

  /**
   * The reminder menu, with the moments that have already gone by greyed.
   *
   * ⚠️ A REMINDER IN THE PAST NEVER FIRES, AND NOTHING SAYS SO. The scan
   * looks forward from now, so "a day before" on a task due this afternoon is
   * a row that saves cleanly, draws a bell beside the task, and then simply
   * does nothing — the worst of the three possible answers, because the
   * reader believes they are covered. "None" has no moment and is never
   * greyed; nor is anything on an undated task, which has no moment either.
   */
  function reminderItems(): ListItem[] {
    return ([{ value: null, label: reminderLabel(null) }] as ListItem[]).concat(
      REMINDER_OFFSETS.map(function (offset): ListItem {
        return {
          value: offset,
          label: reminderLabel(offset),
          past: reminderPast(draft, offset)
        };
      })
    );
  }

  /**
   * @param month 1-12.
   */
  function monthName(year: number, month: number): string {
    try {
      return new Date(year, month - 1, 1)
        .toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
    } catch (error) {
      return year + '-' + pad2(month);
    }
  }

  function seedMonth(which: string, around: string | null): void {
    if (view.months[which]) {
      return;
    }

    const date = parseYmd(around) || new Date();

    view.months[which] = { year: date.getFullYear(), month: date.getMonth() + 1 };
  }

  function stepMonth(which: string, months: number): void {
    seedMonth(which, null);

    // paintCalendar()'s own note: seedMonth() above is the guarantee.
    const shown = view.months[which] as { year: number; month: number };
    const moved = new Date(shown.year, shown.month - 1 + months, 1);

    view.months[which] = { year: moved.getFullYear(), month: moved.getMonth() + 1 };
    // The focused cell has to come with the month, or the roving tabindex
    // stays on a day that is no longer drawn and nothing has focus.
    view.focus[which] = null;
    paint();
  }

  /**
   * The weekday header, once per calendar, in the page's language.
   *
   * ⚠️ STARTS FROM `weekStartDay()`, NOT ALWAYS MONDAY — plan D10: "headers
   * come from the grid's first row". `monthGrid()` above is bound to the
   * same reader's-first-day answer, so this loop walking `first..first+6`
   * (mod 7) is that same row; the two cannot disagree because neither reads
   * a second opinion.
   */
  function buildWeekdayHeaders(): void {
    const first = weekStartDay();

    // paintTabs()'s own note on `NodeList.forEach`.
    pop.querySelectorAll<HTMLElement>('[data-schedule-weekdays]').forEach(function (head) {
      head.textContent = '';

      let offset;

      for (offset = 0; offset < 7; offset++) {
        const day = ((first - 1 + offset) % 7) + 1;
        const cell = document.createElement('span');

        cell.className = 'tasks-schedule-weekday';
        cell.setAttribute('aria-hidden', 'true');
        cell.textContent = weekdayName(day).slice(0, 2);
        head.appendChild(cell);
      }
    });
  }

  /**
   * The custom panel's seven weekday buttons.
   *
   * ⚠️ BUILT ONCE, and only their `aria-pressed` is touched afterwards. Boxes
   * that were rebuilt on every repaint would take the focus off the one that
   * had just been pressed.
   */
  function buildWeekdayBoxes(): void {
    const host = find('[data-schedule-weekdays-boxes]');

    if (!host) {
      return;
    }

    host.textContent = '';

    let day;

    for (day = 1; day <= 7; day++) {
      const box = document.createElement('button');

      box.type = 'button';
      box.className = 'tasks-schedule-daybox';
      box.setAttribute('data-schedule-weekday', String(day));
      box.setAttribute('aria-pressed', 'false');
      box.textContent = weekdayName(day).slice(0, 2);
      host.appendChild(box);
    }
  }

  // ---------------------------------------------------------------- listeners

  /**
   * Shut whichever layer is open, and put the focus back on its row.
   */
  function shut(note?: string): void {
    const opened = view.layer === null ? null : row(view.layer);

    view.layer = null;
    view.query = '';
    changed(note);

    const button = (opened ? opened.querySelector('[data-schedule-open]') : null) as MaybeFocusable | null;

    if (button && button.focus) {
      button.focus();
    }
  }

  /**
   * Move along the tab strip with the arrow keys.
   *
   * ⚠️ THE TABS WERE UNREACHABLE FROM THE KEYBOARD, and the roving tabindex
   * paintTabs() maintains is exactly why: only the selected tab is in the tab
   * order, which is the standard pattern — and the standard pattern is a pair
   * of halves. Without the arrows, Tab steps PAST the strip into the panel
   * and the second tab has no key that reaches it at all.
   *
   * ⚠️ ARROWING SELECTS, rather than only moving the focus. Both are allowed
   * by the pattern; this one matches the mouse, where the tab you land on is
   * the tab you get, and it keeps `view.tab` and the focused element from
   * disagreeing about which panel is on screen.
   *
   * ⚠️ A MILESTONE HAS NO STRIP. paintTabs() hides it, and a hidden element
   * takes no focus — so nothing here can be reached there, and the guard is
   * the browser's rather than a branch of ours.
   *
   * @param from The tab the key was pressed on.
   * @returns Whether the key was ours.
   */
  function stepTab(from: Element, key: string): boolean {
    // ⚠️ `Array.from`, WHERE THE SCRIPT WROTE `Array.prototype.slice.call`.
    // Same array, and the walk below indexes it — paintTabs() has the note.
    const strip = Array.from(pop.querySelectorAll<HTMLElement>('[data-schedule-tab]'));
    const at = strip.indexOf(from as HTMLElement);
    let to;

    if (at === -1 || strip.length < 2) {
      return false;
    }

    if (key === 'ArrowRight') {
      to = (at + 1) % strip.length;
    } else if (key === 'ArrowLeft') {
      to = (at - 1 + strip.length) % strip.length;
    } else if (key === 'Home') {
      to = 0;
    } else if (key === 'End') {
      to = strip.length - 1;
    } else {
      return false;
    }

    // ⚠️ THE ATTRIBUTE IS WHAT THE SELECTOR MATCHED ON, so it is there —
    // `view.tab` is typed `string` and the script assigned the same read
    // without asking. A tab drawn without one would put `null` in the slot
    // then as now, and paintTabs() would simply light nothing.
    view.tab = strip[to].getAttribute('data-schedule-tab') as string;
    // The same reset the click makes: a layer belongs to the row it was
    // opened from, and that row is on the tab being left.
    view.layer = null;
    paint();

    const landed = strip[to] as MaybeFocusable;

    if (landed.focus) {
      landed.focus();
    }

    return true;
  }

  function openLayer(which: string): void {
    view.layer = view.layer === which ? null : which;
    view.custom = view.layer === 'repeat' && view.custom;
    view.query = '';
    paint();

    if (view.layer === which) {
      focusTyped(which);
    }
  }

  /**
   * Put the caret where the reader is about to type.
   *
   * ⚠️ THE BOX USED TO OPEN WITHOUT THE FOCUS, so typing a time cost a click
   * that nothing on screen asked for: the row opened, the list scrolled to
   * the current answer, and the one control that could say "09:35" sat there
   * waiting to be aimed at. Every other spelling of this row — pick, arrow,
   * Escape — already ends up somewhere deliberate; this was the one that did
   * not.
   *
   * ⚠️ SELECTED, NOT JUST FOCUSED. The box opens holding the time the task
   * already has, so a caret parked at one end would make the first keystroke
   * an edit of that value rather than a replacement of it.
   *
   * ⚠️ AND NOT ON A TOUCH SCREEN. There the focus raises the keyboard, which
   * covers the list underneath — so a reader who meant to pick a row is shown
   * a way to type instead, and has to dismiss it first. The list is the
   * primary control on a finger and the box is the primary control on a
   * keyboard; this asks which one is present rather than guessing.
   */
  function focusTyped(which: string): void {
    const wrapper = row(which);
    const field = (wrapper ? wrapper.querySelector('[data-schedule-typed]') : null) as MaybeFocusable | null;

    if (!field || !field.focus) {
      return;
    }

    if (typeof window.matchMedia === 'function'
      && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }

    field.focus();

    if (field.select) {
      field.select();
    }
  }

  function onClick(event: Event): void {
    const target = event.target as PressedNode | null;

    if (!target || !target.closest) {
      return;
    }

    const tab = target.closest('[data-schedule-tab]');

    if (tab) {
      // stepTab()'s own note: the attribute is what the selector matched on.
      view.tab = tab.getAttribute('data-schedule-tab') as string;
      view.layer = null;
      paint();

      return;
    }

    const quick = target.closest('[data-schedule-quick]');

    if (quick) {
      applyQuick(quick.getAttribute('data-schedule-quick') as string);

      return;
    }

    const day = target.closest('[data-schedule-day]');

    if (day) {
      pickDay(day.getAttribute('data-schedule-day') as string, day.getAttribute('data-ymd') as string);

      return;
    }

    const step = target.closest('[data-schedule-prev], [data-schedule-next], [data-schedule-jump]');

    if (step) {
      const block = step.closest('[data-schedule-cal]');
      const which = block ? (block.getAttribute('data-schedule-cal') as string) : 'due';

      if (step.hasAttribute('data-schedule-jump')) {
        view.months[which] = null;
        view.focus[which] = null;
        seedMonth(which, null);
        paint();
      } else {
        stepMonth(which, step.hasAttribute('data-schedule-prev') ? -1 : 1);
      }

      return;
    }

    const opener = target.closest<HTMLButtonElement>('[data-schedule-open]');

    if (opener) {
      const owner = opener.closest('[data-schedule-row]');

      if (owner && !opener.disabled) {
        openLayer(owner.getAttribute('data-schedule-row') as string);
      }

      return;
    }

    const option = target.closest('[data-schedule-option]');

    if (option) {
      const listed = option.closest('[data-schedule-row]');
      const picker = listed ? pickers[listed.getAttribute('data-schedule-row') as string] : null;

      if (picker) {
        picker(optionValue(option.getAttribute('data-schedule-option') as string));
      }

      return;
    }

    const choice = target.closest('[data-schedule-repeat]');

    if (choice) {
      applyRepeat(choice.getAttribute('data-schedule-repeat') as string);

      return;
    }

    const box = target.closest('[data-schedule-weekday]');

    if (box) {
      const rule = ruleOf(draft.repeat);

      rule.weekdays = weekdaysToggle(rule.weekdays, Number(box.getAttribute('data-schedule-weekday')));
      rule.frequency = rule.frequency || 'weekly';
      draft.repeat = rule;
      changed();

      return;
    }

    if (target.closest('[data-schedule-allday]')) {
      toggleAllDay();

      return;
    }

    if (target.closest('[data-schedule-clear]')) {
      clearAll();

      return;
    }

    if (target.closest('[data-schedule-ok]')) {
      commit();
    }
  }

  /**
   * ⚠️ AN ATTRIBUTE IS A STRING, and two of these lists hold things that are
   * not. A reminder offset is a NUMBER — and `0` is a real one, meaning "when
   * it is due" — while `null` is "no reminder"; a clock face is a string and
   * must stay one. `09:30` fails the digits test, so it comes back untouched.
   */
  function optionValue(raw: string): string | number | null {
    if (raw === 'null' || raw === '') {
      return null;
    }

    return /^\d+$/.test(raw) ? Number(raw) : raw;
  }

  function onChange(event: Event): void {
    const target = event.target as PressedNode | null;

    if (!target || !target.closest) {
      return;
    }

    // ⚠️ A TYPED TIME COMMITS ON BLUR TOO, not only on Enter. A reader who
    // types `930` and then clicks OK has said what they mean; a field that
    // only listened for Enter would drop it on the way past.
    if (target.hasAttribute && target.hasAttribute('data-schedule-typed')) {
      // ⚠️ THE ATTRIBUTE IS THE PROOF: `[data-schedule-typed]` is the
      // partial's own `<input>`, and applyTyped() reads `.value` and
      // `.closest()` off it exactly as the script did off the raw target.
      applyTyped(target as unknown as HTMLInputElement);

      return;
    }

    if (!target.closest('[data-schedule-custom]')) {
      return;
    }

    const rule = ruleOf(draft.repeat);
    // The custom panel's fields are three `<input>`s and one `<select>`; all
    // four carry a `.value` and a `.hasAttribute`, which is all this branch
    // reads or writes. The script read both off the raw target, past the
    // `closest()` guard above that had already proved it an element.
    const box = target as unknown as ValuedNode & { hasAttribute(name: string): boolean };

    rule.frequency = rule.frequency || 'weekly';

    // ⚠️ CLAMPED HERE, AND WRITTEN BACK INTO THE BOX. `min`/`max` on a
    // number input are enforced by FORM VALIDATION, and this panel never
    // submits a form — so both attributes are decoration and a typed 9999
    // reached the draft untouched, to be 422'd by RecurrenceRequest on a
    // press about something else. The bounds are RecurrenceRule::MAX_INTERVAL
    // and the endpoint's own `max:999`; the write-back is what stops the
    // field and the draft from saying different numbers.
    if (box.hasAttribute('data-schedule-interval')) {
      rule.interval = Math.min(365, Math.max(1, Number(box.value) || 1));
      showValue(box, String(rule.interval));
    }

    if (box.hasAttribute('data-schedule-mode')) {
      rule.mode = box.value || 'after_completion';
    }

    if (box.hasAttribute('data-schedule-ends')) {
      rule.ends_on = dateOf(box.value);
    }

    if (box.hasAttribute('data-schedule-max')) {
      // An empty box is "no cap", which is a real answer and not a zero.
      const cap = lengthOf(box.value);

      rule.max_occurrences = cap === null ? null : Math.min(999, Math.max(1, cap));
      showValue(box, rule.max_occurrences === null ? '' : String(rule.max_occurrences));
    }

    draft.repeat = rule;
    changed();
  }

  /**
   * Somebody is typing a time, and the list under the box follows them.
   *
   * ⚠️ NOT changed(). That is for edits to the DRAFT, and a half-typed time
   * is not one until it is committed — routing a keystroke through it would
   * arm the panel's dirty state on characters the reader may still delete.
   * The refusal is cleared by hand for the reason changed() clears it: a
   * sentence that stayed while the thing it complained about was being fixed
   * is the panel arguing with somebody who has already agreed.
   */
  function onInput(event: Event): void {
    const target = event.target as (PressedNode & Partial<ValuedNode>) | null;

    if (!target || !target.hasAttribute || !target.hasAttribute('data-schedule-typed')) {
      return;
    }

    view.query = String(target.value || '');
    view.refusal = '';
    paint();
  }

  /**
   * Put a corrected number back in front of the reader.
   *
   * ⚠️ ONLY WHEN IT DIFFERS. Assigning `.value` on an input that already
   * holds that string still moves the caret to the end in some browsers, and
   * `change` can fire while the box still has the focus.
   */
  function showValue(field: ValuedNode, value: string): void {
    if (field.value !== value) {
      field.value = value;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    const target = event.target as PressedNode | null;

    if (!target || !target.closest) {
      return;
    }

    const typed = target.closest<HTMLInputElement>('[data-schedule-typed]');

    if (typed && event.key === 'Enter') {
      event.preventDefault();
      applyTyped(typed);

      return;
    }

    const onTab = target.closest('[data-schedule-tab]');

    if (onTab && stepTab(onTab, event.key)) {
      event.preventDefault();

      return;
    }

    const cell = target.closest('[data-schedule-day]');

    if (!cell) {
      return;
    }

    // onClick()'s own note: the attributes are what the selector matched on.
    const which = cell.getAttribute('data-schedule-day') as string;
    const from = cell.getAttribute('data-ymd') as string;
    let days: number | null = null;

    if (event.key === 'ArrowLeft') {
      days = -1;
    } else if (event.key === 'ArrowRight') {
      days = 1;
    } else if (event.key === 'ArrowUp') {
      days = -7;
    } else if (event.key === 'ArrowDown') {
      days = 7;
    } else if (event.key === 'Home' || event.key === 'End') {
      // ⚠️ THE READER'S OWN FIRST DAY, NOT ALWAYS MONDAY — plan D10/§3:
      // `-((iso - first + 7) % 7)` for Home, `6 - that` for End.
      const first = weekStartDay();
      const offset = (((isoWeekdayOf(from) || first) - first) % 7 + 7) % 7;

      days = event.key === 'Home' ? -offset : 6 - offset;
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      stepMonth(which, event.key === 'PageUp' ? -1 : 1);

      return;
    }

    if (days === null) {
      return;
    }

    event.preventDefault();

    const moved = ymd(shift(parseYmd(from) || new Date(), days));

    view.focus[which] = moved;

    // The month follows the focus off its own edges — a keyboard reader
    // arrowing off the 31st means next month, not nothing.
    // paintCalendar()'s own note: the calendar this key came from is painted,
    // so its month is seeded.
    const shown = view.months[which] as { year: number; month: number };

    if (!monthGrid(shown.year, shown.month, null).some(function (each) { return each.ymd === moved; })) {
      // ⚠️ `moved` WAS BUILT BY ymd() ONE STATEMENT AGO, so it parses. The
      // script read `.getFullYear()` off the same call without asking.
      const landed = parseYmd(moved) as Date;

      view.months[which] = { year: landed.getFullYear(), month: landed.getMonth() + 1 };
    }

    paint();

    const grid = pop.querySelector('[data-schedule-cal="' + which + '"] [data-schedule-grid]');
    const next = (grid ? grid.querySelector('[data-ymd="' + moved + '"]') : null) as MaybeFocusable | null;

    if (next && next.focus) {
      next.focus();
    }
  }

  /**
   * How long a block ending here would be — or nothing, with the reason
   * already under the buttons.
   *
   * ⚠️ THE ONE PLACE AN END BECOMES A LENGTH, and it refuses rather than
   * clamps. clampDuration() would turn an end typed four minutes after the
   * start into a five-minute block, which is the field quietly disagreeing
   * with the digits the reader can still see in it — and 09:03 growing into
   * 09:05 is a lie about a decision, not a rounding. The floor is
   * `agendaCalc.MIN_MINUTES`, the shortest block the day grid can draw and the
   * `min:5` ScheduleRequest would 422 on.
   *
   * ⚠️ THE CEILING NEVER BITES HERE. An end is at most 24:00, so
   * `end - start` can never exceed what is left of the day — which is why a
   * clamp that moved the number at all can only have moved the floor, and the
   * message can name that without asking which rule fired.
   *
   * @param face `HH:MM`, or `24:00`.
   */
  function lengthForEnd(face: string): number | null {
    const minutes = durationFromEnd(draft.due_time, face);

    if (minutes === null) {
      refuse(say('schedule_end_before_start', 'The end cannot be before the start.'));

      return null;
    }

    if (clampDuration(draft.due_time, minutes) !== minutes) {
      refuse(say(
        'schedule_end_too_soon',
        'The shortest block is :minutes minutes.',
        { minutes: MIN_MINUTES }
      ));

      return null;
    }

    return minutes;
  }

  /**
   * Put back into a field the value it had, after refusing what was typed.
   *
   * ⚠️ WRITTEN STRAIGHT ONTO THE NODE, PAST fillTimeList()'S GUARD. That
   * guard leaves a focused field alone, and has to: a repaint that overwrote
   * the box somebody is typing into would fight them mid-word. But a refusal
   * IS the moment the box holds something the panel has just declined, and
   * the field is still focused because Enter does not blur it — so the revert
   * has to bypass the guard rather than wait for a blur that may never come.
   */
  function revertTyped(field: ValuedNode, value: string | null): void {
    field.value = value === null || value === undefined ? '' : clockFace(value);
  }

  /**
   * A time somebody typed rather than picked.
   *
   * ⚠️ REFUSED IN PLACE, NOT CORRECTED. Turning `25:00` into `23:00` or into
   * midnight is the field deciding what the reader meant; putting the old
   * value back and saying why is the product's rule everywhere else.
   *
   * ⚠️ AND SAYING WHY IS THE HALF THAT WAS MISSING. Both branches used to
   * answer an unreadable time with a bare repaint — which, because the field
   * still had the focus, did not even put the old value back: the box kept
   * "noon" and the draft kept 09:30, and nothing on screen said which of them
   * was the task.
   */
  function applyTyped(field: HTMLInputElement): void {
    const owner = field.closest('[data-schedule-row]');
    const which = owner ? owner.getAttribute('data-schedule-row') : '';
    const raw = String(field.value || '').trim();

    // ⚠️ AN EMPTY BOX IS AN ANSWER, AND IT USED TO BE AN ERROR. Emptying
    // the field was answered with "Not a time" — which left no way to take
    // a time off a task from this tab at all: the list held forty-eight
    // clock faces and no way out of them, and the only escape was the All
    // Day switch on the OTHER tab, for a reader who had thought to look
    // there. A box that will not accept being emptied is a box that can
    // only ever be changed.
    //
    // ⚠️ AND ON THE END FIELD IT CLEARS THE LENGTH, not the time. That row
    // holds a clock face standing for where a block finishes, so nothing to
    // finish is a task with no length — the start it is measured from is
    // untouched, and is the other row's to clear.
    if (raw === '') {
      if (which === 'end-time') {
        draft.duration_minutes = null;
        shut();

        return;
      }

      shut(setDueTime(null));

      return;
    }

    if (which === 'end-time') {
      // ⚠️ THE ONE FIELD WHERE MIDNIGHT-AT-THE-END IS A REAL ANSWER, so
      // it is spelled out here rather than let into parseTypedTime, where
      // it would make `24:00` a legal START as well.
      const face = raw === '24:00' || raw === '2400' ? '24:00' : parseTypedTime(raw);
      const end = endFromDuration(draft.due_time, draft.duration_minutes);

      if (face === null) {
        revertTyped(field, end);
        refuse(say('schedule_time_not_understood', 'Not a time. Try 9:30, 930, or 9pm.'));

        return;
      }

      const minutes = lengthForEnd(face);

      if (minutes === null) {
        revertTyped(field, end);

        return;
      }

      draft.duration_minutes = minutes;
      shut();

      return;
    }

    const picked = parseTypedTime(raw);

    if (picked === null) {
      revertTyped(field, draft.due_time);
      refuse(say('schedule_time_not_understood', 'Not a time. Try 9:30, 930, or 9pm.'));

      return;
    }

    shut(setDueTime(picked));
  }

  function applyQuick(kind: string): void {
    const picked = quickPick(kind);

    if (picked === null) {
      return;
    }

    draft.due_date = picked.due_date;

    const note = picked.due_time === null ? '' : setDueTime(picked.due_time);

    view.months.due = null;
    view.focus.due = null;
    seedMonth('due', draft.due_date);
    changed(note);
  }

  /**
   * Pick a day — or, on the day that is already picked, put it down.
   *
   * ⚠️ CLEARING A DATE CLEARS THE TIME WITH IT, IMMEDIATELY. It is what
   * TaskService does on the way in, and a panel that let a time sit under a
   * date it had just removed would show a value the save is about to discard.
   * The LENGTH survives, for the same reason the server keeps it: it is a
   * fact about the work, not about the day.
   *
   * ⚠️ AND SO DOES THE REMINDER OFFSET, which this used to throw away with
   * the time. TaskService::update() keeps it — "half an hour early" is still
   * true of the task while nobody has said early relative to WHAT, and
   * re-dating re-arms it without the reader picking it again. Dropping it
   * here made the panel disagree with the server about a value the server was
   * holding, so putting a date back lost a reminder that had never been
   * cleared. The row is disabled while the task is undated, which is where
   * the offset waits.
   *
   * @param which due|start|end
   */
  function pickDay(which: string, iso: string): void {
    const field = which === 'start' ? 'start_date' : 'due_date';
    const already = draft[field] === iso;

    draft[field] = already ? null : iso;

    if (field === 'due_date' && draft.due_date === null) {
      draft.due_time = null;
    }

    view.focus[which] = iso;
    changed();
  }

  function applyRepeat(choice: string): void {
    if (choice === 'custom') {
      // ⚠️ THE PANEL LIVES INSIDE THE REPEAT LAYER, so opening one without
      // the other is a state that draws nothing and that the Escape stack
      // then has to unwind in the wrong order.
      view.layer = 'repeat';
      view.custom = !view.custom;

      if (view.custom && draft.repeat === null) {
        draft.repeat = ruleOf(repeatRuleFor('custom', draft.due_date));
      }

      changed();

      return;
    }

    const was = ruleOf(draft.repeat);
    const picked = repeatRuleFor(choice, draft.due_date);

    view.custom = false;

    if (picked === null) {
      draft.repeat = null;
      shut();

      return;
    }

    // ⚠️ THE MODE AND THE END SURVIVE A CHANGE OF ROW; a cap does not.
    // "Every day until December" is still until December; "every day, five
    // times" is not a row this menu has, so picking a row is how you leave
    // it behind.
    draft.repeat = ruleOf({
      frequency: picked.frequency,
      interval: picked.interval,
      weekdays: picked.weekdays,
      mode: was.mode,
      ends_on: was.ends_on,
      max_occurrences: null
    });

    shut();
  }

  /**
   * ⚠️ THE LENGTH SURVIVES ALL DAY, and comes back with the clock. A task
   * that takes half an hour still takes half an hour on a day nobody has put
   * an hour to — TaskService keeps `duration_minutes` through exactly this,
   * and a panel that dropped it would lose a fact the server was holding.
   */
  function toggleAllDay(): void {
    if (draft.due_time !== null) {
      view.lastTime = draft.due_time;
      draft.due_time = null;
      changed();

      return;
    }

    changed(setDueTime(view.lastTime || '09:00'));
  }

  // ⚠️ ONTO THE PUBLISHED OBJECT, NOT A SECOND ONE. `win.TasksSchedulePicker`
  // is assigned in the block that called wire() and never reassigned, so the
  // object `seams.ts`'s `schedulePicker()` reaches is the same one the 38
  // pure members are on — and these seven are what `RawSchedulePicker`
  // deliberately leaves off, because page 8 must never call one.
  const live = win.TasksSchedulePicker as RawSchedulePicker & Partial<SchedulePickerLiveHalf>;

  live.mount = mount;
  live.render = render;
  live.open = open;
  live.openAt = openAt;
  live.cancel = cancel;
  live.isOpen = isOpen;
  live.closeInnerLayer = closeInnerLayer;
}
