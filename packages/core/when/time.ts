/**
 * Minutes within a day: the clock `resources/js/ui/app/mine/agendaCalc.ts`
 * and `resources/js/web/schedule/picker.ts` have always shared, ported here
 * so a phone build — which can load neither, being Tier A pinned under
 * `apps/mobile` and a browser-coupled module respectively — has one too.
 *
 * ⚠️ `./day` IS THE CALENDAR, THIS IS THE CLOCK. A day is a `Y-m-d` with no
 * time in it; everything in here is an `H:i` face or a minute count with no
 * day attached. `reminderPast` is the one function that needs both, and it
 * takes a day string and a `Clock` rather than reaching for either itself.
 *
 * ⚠️ EVERY CONSTANT AND FUNCTION HERE IS A PORT, NOT A REDERIVATION. Each one
 * cites the line it was read from; where the source's own docblock explains a
 * choice (the head-then-half-hour shape of `endSlots`, why `endFromDuration`
 * clamps instead of refusing), that reasoning is not repeated here — read the
 * source for the why, this file is pinned to agree with the what.
 *
 * ⚠️ `DAY_MINUTES` AND `SLOT_MINUTES` STAY PRIVATE, on purpose and by
 * precedent: `picker.ts` itself keeps its own copy of `DAY_MINUTES` rather
 * than importing `agendaCalc`'s (its own docblock: importing it under this
 * name too "would declare it twice in the single new Function scope"), and
 * neither constant is a member of `ScheduleCalc` — only `START_MINUTES` is.
 * A third copy here, unexported, follows the same rule the first two already
 * settled.
 */

import type { Clock } from './clock';
import { TIME_PATTERN, compareDays, dayFrom, dayNumber, isDay } from './day';

/** `agenda.js:52` via `agendaCalc.ts:54` — the shortest a block may ever be. */
export const MIN_MINUTES = 5;

/**
 * `picker.ts:178` — how coarse a START time is offered. Finer than the day's
 * own half hours (`SLOT_MINUTES`, kept private below): `endSlots` steps a
 * block's END by five minutes for its first hour, and a START picked only on
 * the half hour made a five-minute start typeable but unpickable.
 */
export const START_MINUTES = 15;

/** A day, in minutes. Private — see this file's own header. */
const DAY_MINUTES = 1440;

/** The day's own half hours, in minutes. Private — see this file's own header. */
const SLOT_MINUTES = 30;

/**
 * `agenda.js:343-348` via `agendaCalc.ts:205`. Clamps into `[0, 1439]`
 * BEFORE formatting, rounding to the nearest minute — it can never emit
 * `24:00`; that spelling is `endClock`'s alone.
 */
export function hhmm(minutes: number): string {
  const whole = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  const hour = Math.floor(whole / 60);

  return `${String(hour).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * `agenda.js:365-367` via `agendaCalc.ts:217`. `'24:00'` for midnight, which
 * `hhmm` cannot say — a face to show, never a value to read back.
 */
export function endClock(minutes: number): string {
  return minutes >= DAY_MINUTES ? '24:00' : hhmm(minutes);
}

/**
 * `agenda.js:285-287` via `agendaCalc.ts:164`. Floor `MIN_MINUTES` applied
 * LAST — a `start` so late that `DAY_MINUTES - start < MIN_MINUTES` still
 * returns `MIN_MINUTES`; callers are expected to have already clamped `start`.
 */
export function clampLength(minutes: number, start: number): number {
  return Math.max(MIN_MINUTES, Math.min(minutes, DAY_MINUTES - start));
}

/**
 * `agenda.js:618-622` via `agendaCalc.ts:235`. Strict `HH:MM` (`00`-`23` :
 * `00`-`59`) — rejects `24:00`, which is `endClock`'s alone to emit, and
 * rejects anything with trailing text (`09:00:00`, a Postgres `TIME` read
 * back with seconds); a caller holding one of those trims it first, the way
 * `picker.ts`'s own private `timeOf()` does before calling this.
 *
 * Reuses `./day`'s `TIME_PATTERN`, which is this exact pattern already.
 */
export function minutesOf(value: string | null | undefined): number | null {
  const found = TIME_PATTERN.exec(String(value ?? ''));

  return found === null ? null : Number(found[1]) * 60 + Number(found[2]);
}

/**
 * `picker.ts:402`. Every clock face on offer, from midnight, `size` apart.
 *
 * ⚠️ `stepMinutes` OF `0` DOES NOT BECOME `1`. `Number(stepMinutes) ||
 * SLOT_MINUTES` treats `0` as falsy and falls through to the 30-minute
 * default BEFORE `Math.max(1, …)` ever runs — so a step of `0` yields the
 * ordinary 48 half-hour slots, not 1440 one-minute ones. `Math.max(1, …)`
 * only ever bites a negative step (or `1` itself, where it is a no-op).
 * Ported exactly: read as a possible bug, it is not this file's to fix.
 */
export function timeSlots(stepMinutes?: number): string[] {
  const size = Math.max(1, Number(stepMinutes) || SLOT_MINUTES);
  const slots: string[] = [];

  for (let minutes = 0; minutes < DAY_MINUTES; minutes += size) {
    slots.push(hhmm(minutes));
  }

  return slots;
}

/**
 * `picker.ts:597`. Every end a block starting at `startHhmm` could have:
 * five-minute steps for the first hour, then the day's own half hours
 * aligned to the CLOCK rather than to the start, and `'24:00'` last, only
 * when the day still has room for at least `MIN_MINUTES`.
 *
 * @returns `[]` when `startHhmm` is not a time `minutesOf` accepts.
 */
export function endSlots(startHhmm: string | null): string[] {
  const from = minutesOf(startHhmm);

  if (from === null) {
    return [];
  }

  const step = MIN_MINUTES;
  const minutes: number[] = [];
  const seen = new Set<number>();

  const offer = (moment: number): void => {
    if (moment < DAY_MINUTES && !seen.has(moment)) {
      seen.add(moment);
      minutes.push(moment);
    }
  };

  // The head: every step for the first hour, where a reader adjusting a
  // meeting by five minutes is looking.
  for (let at = from + step; at <= from + 60; at += step) {
    offer(at);
  }

  // The tail: the day's own half hours, from the first one that is far
  // enough away to be a block at all.
  for (let at = Math.ceil((from + step) / SLOT_MINUTES) * SLOT_MINUTES; at < DAY_MINUTES; at += SLOT_MINUTES) {
    offer(at);
  }

  const faces = [...minutes].sort((a, b) => a - b).map((moment) => hhmm(moment));

  if (DAY_MINUTES - from >= step) {
    faces.push('24:00');
  }

  return faces;
}

/**
 * `picker.ts:515`. Where a block ends, given where it starts and how long
 * it is — `'24:00'` at midnight, clamped rather than refused for a span
 * that would cross it, `null` for anything unparseable.
 */
export function endFromDuration(startHhmm: string | null, minutes: number | null): string | null {
  const from = minutesOf(startHhmm);
  const length = Number(minutes);

  if (from === null || !Number.isFinite(length) || length <= 0) {
    return null;
  }

  return endClock(Math.min(DAY_MINUTES, from + length));
}

/**
 * The two facts a reminder is timed from.
 *
 * ⚠️ DELIBERATELY NARROWER THAN `Scheduled`. A draft also carries
 * `reminder_offset_minutes` — the offset already CHOSEN — while
 * {@link reminderPast}'s own `offset` argument is the offset being TESTED,
 * often to grey out several candidate rows against one due date. The two are
 * not the same number; a type wide enough to carry both invites passing the
 * wrong one.
 */
export interface ReminderDue {
  due_date: string | null;
  due_time: string | null;
}

/** A `Y-m-d` out of whatever arrived, or null — `calendar.ts`'s own private
 * `dayOf()`: sliced to ten characters first, so a timestamp-shaped value
 * still yields its date, then validated (`isDay` refuses `2026-02-30`). */
function dayOf(value: string | null | undefined): string | null {
  const text = String(value ?? '').slice(0, 10);

  return isDay(text) ? text : null;
}

/** An `H:i` out of a raw column value, or null — trims a Postgres `TIME`'s
 * seconds the way `picker.ts`'s own private `timeOf()` does, then validates
 * through {@link minutesOf}. */
function timeOf(value: string | null | undefined): string | null {
  const text = String(value ?? '').slice(0, 5);

  return minutesOf(text) === null ? null : text;
}

/**
 * Whether a reminder `offset` minutes before `due`'s date/time would already
 * have gone off, measured against `clock`.
 *
 * Ported from `picker.ts`'s `reminderPast()` (`:729`) built over its
 * `reminderMoment()` (`:697`).
 *
 * ⚠️ NEVER BUILDS A `Date` FOR THE DUE MOMENT, where the web does —
 * `new Date(y, m, d, 0, 0, 0, 0)` then `setMinutes(minutes - early)`, which
 * lets JavaScript roll the result across midnight (and across months, and
 * years) for it. That construction runs in the JS engine's own ambient
 * zone, which is exactly right for a browser tied to one machine and is
 * nothing a portable function can ask. This does the identical rollover —
 * a day is always exactly `DAY_MINUTES` long here, the same rule
 * `setMinutes` follows — in plain day-number and minute-of-day integers, and
 * touches a real zone only through `clock`: `deviceClock()`'s own charter is
 * "the one place in the client that asks."
 *
 * ⚠️ `allDayHour` HAS NO DEFAULT HERE. The web falls back to
 * `configuredAllDayHour()`, which reads a browser global this package
 * cannot see; `SchedulePickerChrome.allDayHour`'s own rule is "never assumed
 * to be 9," so the caller — whichever host assembles a `ScheduleCalc` —
 * supplies the instance's real `TaskSettings::allDayHour()` rather than
 * this function guessing one.
 *
 * @returns False for "no reminder chosen," which cannot be late.
 */
export function reminderPast(
  due: ReminderDue | null,
  offset: number | null,
  clock: Clock,
  allDayHour: number
): boolean {
  const day = dayOf(due?.due_date);
  const early = offset !== null && Number.isFinite(offset) && offset >= 0 ? Math.round(offset) : null;

  if (day === null || early === null) {
    return false;
  }

  const when = timeOf(due?.due_time);
  // `when` is non-null only when `timeOf` has already validated it through
  // `minutesOf`, so the second parse here cannot answer null either — the
  // same guarantee `picker.ts`'s own `reminderMoment` relies on.
  const whenMinutes = when === null ? allDayHour * 60 : (minutesOf(when) as number);

  const total = dayNumber(day) * DAY_MINUTES + whenMinutes - early;
  const atDayNumber = Math.floor(total / DAY_MINUTES);
  const atMinuteOfDay = total - atDayNumber * DAY_MINUTES;
  const atDay = dayFrom(atDayNumber);

  const order = compareDays(atDay, clock.today());

  if (order !== 0) {
    return order < 0;
  }

  return atMinuteOfDay < (minutesOf(clock.time()) ?? 0);
}

/**
 * `picker.ts:441`. What somebody meant by what they typed into a time field —
 * `9`, `930`, `0930`, `9:30`, `9.30` and `9pm` are all half past nine.
 *
 * ⚠️ am/pm ARE HARD-CODED, NOT TAKEN FROM `Intl`, agreeing with the source's
 * own rule: they are Latin abbreviations, written the same in every language
 * the product ships. A named time — `noon` — is deliberately not read here,
 * because the source does not read one either.
 *
 * ⚠️ `24:00` IS NOT A CLOCK FACE HERE, the same rule {@link minutesOf}
 * already keeps: it is a spelling for the END of a day, which only an
 * end-time field takes, handled there rather than let into every time field.
 *
 * @returns `HH:MM`, or null when it is not a time.
 */
export function parseTypedTime(text: string): string | null {
  const raw = String(text == null ? '' : text).trim();

  if (raw === '') {
    return null;
  }

  let meridiem: string | null = null;

  // Taken off the end before the digits are read, so every shape below
  // gains am/pm at once rather than each growing its own tail.
  const body = raw.replace(/\s*(am|pm)$/i, (whole, half: string) => {
    meridiem = half.toLowerCase();

    return '';
  }).trim();

  const split = /^(\d{1,2})\s*[:.,hH]\s*(\d{1,2})$/.exec(body);
  let hour: number;
  let minute: number;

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
      // Three or four digits: the last two are the minutes, so `930` and
      // `0930` are the same half past nine.
      hour = Number(bare[1].slice(0, bare[1].length - 2));
      minute = Number(bare[1].slice(-2));
    }
  }

  // ⚠️ REFUSED RATHER THAN WRAPPED, on the hours a twelve-hour clock does not
  // have. `13pm` is somebody who has mistyped, not one o'clock said twice;
  // `12am` is midnight and `12pm` is midday, the one place the arithmetic is
  // not simply "add twelve".
  if (meridiem !== null) {
    if (hour < 1 || hour > 12) {
      return null;
    }

    hour = hour % 12 + (meridiem === 'pm' ? 12 : 0);
  }

  return hour > 23 || minute > 59 ? null : `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Whether the runtime's own default locale writes the clock in halves —
 * `clock.ts`'s own `guessZone()`, asked of `Intl` for `hour12` rather than a
 * time zone. Private: the one caller is {@link narrow}'s own default below.
 */
function guessHour12(): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12);
  } catch {
    return false;
  }
}

/**
 * `picker.ts:1335`. A clock face as a TWELVE-HOUR reader sees it — private,
 * and read only by {@link narrow}'s own fallback match below.
 *
 * ⚠️ AN ADAPTATION OF `clockFace`, NOT A PORT OF IT. The original asks the
 * PAGE which language it is in (`document.documentElement.lang`, through its
 * own private `locale()`) and lets THAT decide both whether to render in
 * halves at all and which words `Intl` writes for the half. This package has
 * no page to ask — `hour12` arrives as {@link narrow}'s own argument instead,
 * for the reason {@link reminderPast}'s `allDayHour` has no default either —
 * and the locale `Intl` renders the WORDS with is pinned to `en-US` rather
 * than guessed: `parseTypedTime`'s own rule already hard-codes am/pm as
 * "Latin abbreviations, written the same in every language the product
 * ships" (picker.ts's own words), so the one internal comparison that still
 * needs to write them out uses that same fixed spelling rather than a
 * second, guessed one.
 */
function displayFace(face: string, hour12: boolean): string {
  if (!hour12) {
    return face;
  }

  const at = minutesOf(face);

  if (at === null) {
    return face;
  }

  try {
    return new Date(2000, 0, 1, Math.floor(at / 60), at % 60)
      .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  } catch {
    return face;
  }
}

/**
 * `picker.ts:1461`. The faces still worth showing while somebody types —
 * `ScheduleTimeList.tsx`'s own `calc.narrow`, the one function in the
 * product that knows half past nine is `930`, `0930`, `9:30`, `9.30` and
 * `9pm` to different people.
 *
 * ⚠️ `hour12` DEFAULTS TO THE RUNTIME'S OWN GUESS, not to always-24-hour —
 * `deviceClock`'s own `zone?` argument is the same bargain: a caller who
 * knows better (a page, a saved preference) passes it, and one that does not
 * gets the device's own answer rather than this function assuming one.
 *
 * ⚠️ THE LEADING ZERO GOES BACK ONLY ON AN ODD COUNT. `9` and `930` are a
 * reader's spelling of `09:00` and `09:30` — but prepending a zero to an
 * EVEN count of digits matches the MINUTES of a different hour instead:
 * `23` would reach `02:30` through `0230`, an hour the first keystroke had
 * already ruled out.
 *
 * ⚠️ am/pm ARE EXCLUSIVE. Somebody who has written one has said which half
 * of the day they mean, so the other half stops matching — and a meridiem
 * that does not resolve (`13pm`) leaves nothing at all rather than falling
 * back to the digits in front of it, which would be this function quietly
 * choosing what `parseTypedTime` refused.
 *
 * ⚠️ `offGrid` LEADS THE LIST EVEN OFF IT, on a start row only. The box has
 * always taken `09:07`; the end row has no such licence (`offGrid` false
 * there), because every face `endSlots()` offers has already been ruled
 * legal and a typed `09:07` would put back exactly the picks that list
 * exists to withhold.
 *
 * @returns `faces` unfiltered for an empty or blank `query`; otherwise the
 * faces that match, the parsed exact time first when it `offerable`.
 */
export function narrow(faces: string[], query: string, offGrid: boolean, hour12 = guessHour12()): string[] {
  const text = String(query === null || query === undefined ? '' : query).trim();

  if (text === '') {
    return faces;
  }

  const exact = parseTypedTime(text);
  const digits = text.replace(/[^0-9]/g, '');
  const lower = text.toLowerCase();

  // `offerable` is what proves `exact` is a face — false for every null.
  const offerable = exact !== null && (offGrid || faces.indexOf(exact) !== -1);

  if (/(am|pm)\s*$/i.test(text)) {
    return offerable ? [exact as string] : [];
  }

  const hits = faces.filter((face) => {
    const flat = face.replace(':', '');

    if (digits !== ''
      && (flat.indexOf(digits) === 0
        || (digits.length % 2 === 1 && flat.indexOf('0' + digits) === 0))) {
      return true;
    }

    // Against the face as a TWELVE-HOUR reader sees it — on that clock `9`
    // is the front of both `9:00 AM` and `9:00 PM`, and offering only one of
    // those two would be this function deciding which the reader meant from
    // a character that says nothing about it.
    return lower !== '' && displayFace(face, hour12).toLowerCase().indexOf(lower) === 0;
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
