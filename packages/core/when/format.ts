/**
 * The words a date, a time and a duration are drawn with.
 *
 * ⚠️ ENGLISH ONLY, IN ONE FILE, ON PURPOSE. The server carries three locales
 * and `lang:js` projects the browser's share of them; this client has no
 * translation layer yet and Phase 4 does not build one. Every string a reader
 * can see lives here or in `src/ui/strings.ts`, so the day that layer arrives
 * it has two files to read rather than forty components to search.
 *
 * ⚠️ AND THE MONTH NAMES ARE A TABLE RATHER THAN `Intl`. These functions are
 * pure and are tested without a clock or a locale; reaching for `Intl` here
 * would make every expectation depend on which ICU data the runtime shipped
 * with, which is a different answer on a simulator, in vitest and on a Pixel.
 */

import { DAY_PATTERN, compareDays, daysBetween, weekdayOf } from './day';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The language dates are worded in when a caller passes none. The client sets
 * it once, when the account's language loads (`setDateLocale`), so the many
 * loaders that build a card's `when` need no locale argument of their own.
 * ponytail: one ambient value per client; thread an argument if a screen ever shows two languages.
 */
let ambient = 'en';

export function setDateLocale(locale: string): void {
  ambient = locale || 'en';
}

const language = (locale: string): string => locale.split(/[-_]/)[0].toLowerCase();
const isEnglish = (locale: string): boolean => language(locale) === 'en';

/** A 'Y-m-d' day as a local Date, for `Intl` (never `new Date(string)`, which reads UTC). */
function localDate(day: string): Date {
  const parts = DAY_PATTERN.exec(day) as RegExpExecArray;

  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
}

/** The three words `lang/{locale}/app.php` carries as `when_yesterday`, `when_today`, `when_tomorrow`. */
const NEAR: Record<string, [string, string, string]> = {
  en: ['Yesterday', 'Today', 'Tomorrow'],
  es: ['Ayer', 'Hoy', 'Mañana'],
  it: ['Ieri', 'Oggi', 'Domani'],
  fr: ['Hier', 'Aujourd’hui', 'Demain'],
  de: ['Gestern', 'Heute', 'Morgen'],
  pt: ['Ontem', 'Hoje', 'Amanhã'],
  pl: ['Wczoraj', 'Dzisiaj', 'Jutro'],
  ro: ['Ieri', 'Azi', 'Mâine'],
  nl: ['Gisteren', 'Vandaag', 'Morgen'],
  da: ['I går', 'I dag', 'I morgen'],
  el: ['Χθες', 'Σήμερα', 'Αύριο'],
  bg: ['Вчера', 'Днес', 'Утре'],
  sv: ['Igår', 'Idag', 'Imorgon'],
  nb: ['I går', 'I dag', 'I morgen'],
  fi: ['Eilen', 'Tänään', 'Huomenna'],
  cs: ['Včera', 'Dnes', 'Zítra'],
  sk: ['Včera', 'Dnes', 'Zajtra'],
  hu: ['Tegnap', 'Ma', 'Holnap'],
  uk: ['Учора', 'Сьогодні', 'Завтра'],
  tr: ['Dün', 'Bugün', 'Yarın'],
  id: ['Kemarin', 'Hari ini', 'Besok'],
  ja: ['昨日', '今日', '明日'],
  ko: ['어제', '오늘', '내일'],
  zh: ['昨天', '今天', '明天'],
  ca: ['Ahir', 'Avui', 'Demà'],
  gl: ['Onte', 'Hoxe', 'Mañá'],
};

/**
 * `Monday`. Another language asks `Intl`, lower-cased as the web's `dueLabel`
 * draws it (`lunedì`); English stays on the table so its tests read no ICU data.
 */
export function weekdayName(day: string, locale = ambient): string {
  return isEnglish(locale) ? WEEKDAYS[weekdayOf(day) - 1] : localDate(day).toLocaleDateString(locale, { weekday: 'long' });
}

/** `Mon`. */
export function weekdayShort(day: string, locale = ambient): string {
  return isEnglish(locale) ? WEEKDAYS_SHORT[weekdayOf(day) - 1] : localDate(day).toLocaleDateString(locale, { weekday: 'short' });
}

/**
 * `3 Sep`, or `3 Sep 2027` once the year stops being obvious.
 *
 * ⚠️ THE YEAR APPEARS ONLY WHEN IT IS NOT THIS ONE. A date list where every row
 * carries `2026` spends a fifth of its width saying the same thing eleven
 * times, and the one row that says `2027` then looks like every other.
 */
export function shortDay(day: string, today?: string, locale = ambient): string {
  const parts = DAY_PATTERN.exec(day) as RegExpExecArray;
  // The order is fixed (`3 set`) and only the month NAME comes from `Intl`, as `dueLabel` does.
  const month = isEnglish(locale) ? MONTHS[Number(parts[2]) - 1] : localDate(day).toLocaleDateString(locale, { month: 'short' });
  const stem = `${Number(parts[3])} ${month}`;

  if (today && today.slice(0, 4) === parts[1]) {
    return stem;
  }

  return today ? `${stem} ${parts[1]}` : stem;
}

/**
 * An instant, as the day and the clock time on the reader's own device.
 *
 * ⚠️ THE ZONE IS THE PHONE'S, AND SLICING THE STRING WOULD HAVE BEEN UTC.
 * Everything else this file formats is already a LOCAL day (`due_date` is a
 * date with no zone, which is the point of it); a comment carries a real
 * instant with an offset on it, so `iso.slice(11, 16)` reads the hour in
 * whatever zone the server wrote — an hour or two wrong all summer, and wrong
 * by a day either side of midnight.
 *
 * @param iso An ISO 8601 instant, as the feed sends one.
 * @returns The local day as `YYYY-MM-DD` and the local time as `HH:MM`, or
 *          null when the value is not a date at all.
 */
export function localMoment(iso: string | null): { day: string; time: string } | null {
  if (!iso) {
    return null;
  }

  const at = new Date(iso);

  if (Number.isNaN(at.getTime())) {
    return null;
  }

  const pad = (value: number): string => String(value).padStart(2, '0');

  return {
    day: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
}

/** `Fri 12 Sep` — the form the picker's shortcuts carry underneath their word. */
export function datedDay(day: string, today?: string): string {
  return `${weekdayShort(day)} ${shortDay(day, today)}`;
}

/**
 * What a row says about a day: `Today`, `Tomorrow`, `Yesterday`, else the date.
 *
 * ⚠️ WITHIN THE COMING WEEK IT IS THE WEEKDAY, NOT THE DATE. "Thursday" is a
 * day somebody can place without counting; "10 Sep" is arithmetic. Past that
 * the weekday stops being unambiguous and the date is the shorter true answer.
 */
export function dayLabel(day: string, today: string, locale = ambient): string {
  const away = daysBetween(today, day);

  if (away >= -1 && away <= 1) {
    return (NEAR[language(locale)] ?? NEAR.en)[away + 1];
  }

  if (away > 1 && away < 7) {
    return weekdayName(day, locale);
  }

  return shortDay(day, today, locale);
}

/**
 * `1 h 30 m`, `45 m`, `2 h`.
 *
 * ⚠️ SPACED, BECAUSE `1h30m` READS AS A TOKEN AND NOT A LENGTH. This sits
 * beside a time on the same line — `09:00 · 1 h 30 m` — and the two have to be
 * distinguishable at a glance, at 12px, on a card somebody is scrolling past.
 */
export function durationLabel(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (hours === 0) {
    return `${rest} m`;
  }

  return rest === 0 ? `${hours} h` : `${hours} h ${rest} m`;
}

/**
 * `24:59`, `0:07`, `90:00` — the countdown face on a running Focus timer,
 * ticking once a second from a deadline `web/app/FocusTimer.ts` keeps in
 * `localStorage`. The ONE string on the Focus page composed in the browser
 * rather than sent finished from the server (every other sentence there,
 * `FocusView.tsx`'s own docblock says, is a prop). Ported from
 * `resources/js/app/focus-timer.js`'s own `clock(seconds)`, unchanged:
 * `Math.max(0, Math.round(seconds))`, then minutes unpadded and seconds
 * zero-padded to two digits.
 *
 * ⚠️ NOT `durationLabel`, THOUGH THE SUB-PLAN NAMED THAT FUNCTION FOR THIS
 * FACE BEFORE A BATCH EVER READ `focus-timer.js`. `durationLabel(1)` answers
 * `'1 m'` — a LENGTH — and never a countdown; a timer ticking through
 * `24:59`, `24:58`, … needs `m:ss`, which no length this file already drew
 * would ever produce. Recorded as a sub-plan §13 decision: this function is
 * new, `durationLabel` is untouched by it.
 *
 * ⚠️ NaN AND `-Infinity` ARE NOT `focus-timer.js`'s PROBLEM TO SOLVE, BUT ARE
 * THIS FILE'S. The ported line, read literally, is `Math.max(0,
 * Math.round(seconds))` — but `Math.max` answers `NaN` the moment either
 * argument is `NaN`, so a deadline that failed to parse would have printed
 * `NaN:NaN` forever rather than the `'0:00'` a stalled countdown should read
 * as. The `Number.isFinite` guard below is the one line `clock()` did not
 * need (a `setInterval` callback in the browser never hands it anything but
 * a real number) and a pure function taking `seconds` from any caller does.
 *
 * ⚠️ TABULAR FIGURES ARE THE CALLER'S JOB, NOT THIS FUNCTION'S. `'1:00'` and
 * `'24:59'` are different widths in most fonts and the digits would shift
 * sideways once a second without them — but that is a `fontVariant` on the
 * `<Text>` this string is handed to (see `FocusView.tsx`'s own note on
 * whether `@piju/ui` admits one), never zero-padding the minutes here. Blade's
 * own face never padded them either.
 */
export function countdownLabel(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;

  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

/** `On time`, `30 minutes before`, `1 day before`. */
export function reminderLabel(offset: number): string {
  if (offset <= 0) {
    return 'On time';
  }

  if (offset < 60) {
    return `${offset} minutes before`;
  }

  if (offset < 1440) {
    const hours = offset / 60;

    return `${hours} ${hours === 1 ? 'hour' : 'hours'} before`;
  }

  const days = offset / 1440;

  return `${days} ${days === 1 ? 'day' : 'days'} before`;
}

/** The short form, for the fold's one-line summary: `remind 30 m before`. */
export function reminderShort(offset: number): string {
  if (offset <= 0) {
    return 'remind on time';
  }

  return `remind ${durationLabel(offset)} before`;
}

/**
 * `24h` or `12h`, mirroring `App\Services\RegionPreference::resolveClock()`
 * exactly — plan D6/D9. `auto` follows the language: `en` reads 12h and every
 * other shipped locale reads 24h (plan D3, an owner decision, not a rule
 * `Intl` is asked for). `tests/fixtures/clock-labels.json` is what proves the
 * two sides still agree.
 */
export function resolveClock(format: 'auto' | '24h' | '12h', locale: string): '24h' | '12h' {
  if (format === '12h') {
    return '12h';
  }

  if (format === '24h') {
    return '24h';
  }

  return isEnglish(locale) ? '12h' : '24h';
}

/**
 * A 24h hour split into its 12h number and period — `Formatter::twelveHour()`
 * mirrored exactly: `0` and `12` both read `12`, everything else is `h % 12`.
 */
function twelveHour(h: number): [number, 'AM' | 'PM'] {
  const period = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12;

  return [h12 === 0 ? 12 : h12, period];
}

/**
 * A stored `H:i` as the reader's clock — `Formatter::clock()`'s own rule,
 * mirrored byte for byte (plan D9): `1:05 PM`, `00:00` reads `12:00 AM`,
 * `12:00` reads `12:00 PM`. Latin am/pm, no `Intl` — see `parseTypedTime`'s
 * own rule on why. Anything that is not a recognisable `H:i` comes back
 * unchanged, the same as `Formatter::formatClock()`'s regex miss.
 */
export function clockLabel(hhmm: string | null | undefined, clock: '24h' | '12h' = '24h'): string {
  if (hhmm === null || hhmm === undefined || hhmm === '') {
    return hhmm ?? '';
  }

  const found = /^(\d{1,2}):(\d{2})/.exec(hhmm);

  if (!found) {
    return hhmm;
  }

  const h = Number(found[1]);
  const min = Number(found[2]);

  if (clock === '24h') {
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  const [h12, period] = twelveHour(h);

  return `${h12}:${String(min).padStart(2, '0')} ${period}`;
}

/**
 * An hour alone (0-23), as the reader's clock draws it: `09:00` at 24h,
 * `9 AM` at 12h — `Formatter::hour()`'s own rule, for a calendar's hour
 * gutter, which draws one label per hour line rather than per instant.
 */
export function hourLabel(h: number, clock: '24h' | '12h' = '24h'): string {
  if (clock === '24h') {
    return `${String(h).padStart(2, '0')}:00`;
  }

  const [h12, period] = twelveHour(h);

  return `${h12} ${period}`;
}

/**
 * A time-of-day value as `H:i`, whatever shape it arrived in.
 *
 * ⚠️ THE FEED PROMISES `H:i` AND SPENT A WHILE SENDING `H:i:s`. `due_time` is a
 * Postgres TIME, read back as `09:00:00`, and this client printed it straight
 * onto a card: "Friday 09:00:00". The server sends the documented shape now,
 * but a build in an app store meets whichever server it meets — sometimes an
 * older one — so the reader trims rather than trusting.
 */
export function clockTime(time: string | null): string | null {
  if (!time) {
    return null;
  }

  const found = /^(\d{2}:\d{2})/.exec(time);

  return found ? found[1] : time;
}

/** What the four schedule columns say together, or null when they say nothing. */
export interface Scheduled {
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  reminder_offset_minutes: number | null;
}

/**
 * `Today 09:00 · 1 h 30 m` — the chip on a card and in the drawer.
 *
 * ⚠️ NOTHING EMPTY GETS A SLOT. Four columns and almost nobody sets all four,
 * so a fixed template would draw `— · — · —` for the common case. The parts
 * that exist are joined; the chip is absent when none do.
 *
 * @param clock `24h` or `12h` (plan D9). Defaults to `24h`, which reproduces
 *   every existing caller's output unchanged.
 */
export function whenChip(task: Scheduled, today: string, clock: '24h' | '12h' = '24h'): string | null {
  const parts: string[] = [];

  const at = clockTime(task.due_time);
  const label = at ? clockLabel(at, clock) : null;

  if (task.due_date) {
    parts.push(label ? `${dayLabel(task.due_date, today)} ${label}` : dayLabel(task.due_date, today));
  } else if (label) {
    parts.push(label);
  }

  if (task.duration_minutes) {
    parts.push(durationLabel(task.duration_minutes));
  }

  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * The picker's fold: `09:00 · 1 h 30 m · remind 30 m before`, or `All day`.
 *
 * @param clock `24h` or `12h` (plan D9). Defaults to `24h`, which reproduces
 *   every existing caller's output unchanged.
 */
export function foldLine(task: Scheduled, clock: '24h' | '12h' = '24h'): string {
  const at = clockTime(task.due_time);
  const parts: string[] = [at ? clockLabel(at, clock) : 'All day'];

  if (task.duration_minutes) {
    parts.push(durationLabel(task.duration_minutes));
  }

  if (task.reminder_offset_minutes !== null && task.reminder_offset_minutes !== undefined) {
    parts.push(reminderShort(task.reminder_offset_minutes));
  }

  return parts.join(' · ');
}

/**
 * How urgent a due day reads: `late` with the days behind, `soon` for today
 * and tomorrow, else `plain`. The drawer's status line colours and suffixes by
 * it; `whenChip` already says "Today"/"Tomorrow", so only lateness adds words.
 */
export function dueTone(day: string | null, today: string): { tone: 'late' | 'soon' | 'plain'; late: number } {
  if (!day) {
    return { tone: 'plain', late: 0 };
  }

  const away = daysBetween(today, day);

  return away < 0 ? { tone: 'late', late: -away } : { tone: away <= 1 ? 'soon' : 'plain', late: 0 };
}

/** Whether a day is behind the reader's own today. */
export function isLate(day: string | null, today: string): boolean {
  return !!day && compareDays(day, today) < 0;
}
