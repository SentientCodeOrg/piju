/**
 * The schedule picker's arithmetic.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-schedule-picker.test.mjs`, QUESTION FOR
 * QUESTION, plus the four that harness could not ask. That one built a fake
 * `window` and ran the IIFE inside `new Function`, which is exactly the
 * arrangement Phase 8 is retiring; every assertion below is the same assertion
 * against the same 18 August 2026 anchor, so the two can be read side by side
 * in the diff that deleted it.
 *
 * The four that are new are all of the kind a fake `window` cannot ask: that
 * importing the module publishes the whole pure half from module scope, by
 * IDENTITY against the module's own exports; that `narrow()` is on it at all,
 * which in the script was a hoist out of the live half and in a module is a
 * decision; that a document which DOES carry the popover gets the seven live
 * members; and — when this was written — that every name `schedule-cell.js`
 * and `task-drawer.js` took off the global was one of the published ones.
 * `task-drawer.js` was deleted in round 5 (2026-09-18) and `schedule-cell.js`
 * followed it in round 6 (2026-09-18); see the roster test's own note on why
 * the fourth retired with the second rather than losing anything.
 */

// ⚠️ ROME, BEFORE THE MODULE UNDER TEST IS EVALUATED. Half of what this file
// does is date arithmetic, and the bug it is written to avoid — local midnight
// serialised as UTC, which east of Greenwich is the day before — is invisible
// in the UTC that CI runs in. Assigning `process.env.TZ` invalidates V8's
// timezone cache, so every Date built below is built in the timezone the three
// instances actually run in, DST Sundays included.
//
// ⚠️ AND THAT IS WHY THE MODULE IS IMPORTED DYNAMICALLY, BELOW. `import`
// statements are hoisted above every statement in a file, and this module
// builds `MONDAY` — the Date `weekdayName()` counts from — at evaluation. A
// static import would build it in the runner's own zone and then read it back
// in Rome, which on the 1 January it is is the difference between a Monday and
// a Sunday. `web/dueLabel.ts`, `ui/app/mine/agendaCalc.ts` and the `js` group
// read no zone at load, so those three stay static.
//
// ⚠️ THE ZONE IS THIS PROCESS'S FOR AS LONG AS THIS FILE RUNS. vitest isolates
// a test file by default (`isolate: true`), which is what keeps that from
// reaching the other suites; the premise test below is what notices if it ever
// stops being true, rather than letting the daylight-saving cases pass in UTC
// by simply having nothing to cross.
// ⚠️ `process` IS DECLARED, NOT IMPORTED. This program's `types` is
// `vite/client` alone — `@types/node` is not a dependency — so the one
// property this file touches is named here, the way `web/t.ts` names `PijuT`.
declare const process: { env: Record<string, string | undefined> };

process.env.TZ = 'Europe/Rome';

// ⚠️ THE REAL MODULES, NOT STUBS — `seams.test.ts`'s own reasoning. The picker
// says a date the way TasksDueLabel says it and does its minute arithmetic
// through the agenda's own clock; a stub for either would test this file
// against a rule the application does not use.
//
// ⚠️ AND THE CLOCK IS `ui/app/mine/agendaCalc.ts` NOW, NOT `agenda.js`. That
// script published `window.TasksAgenda` and this file imported it for its side
// effect, "the real order and not a convenience" — the picker captured the
// global at module scope, so it had to be on the document first. It is
// deleted; the picker imports the Tier A module directly, and so does this
// suite, which keeps these 100-odd assertions testing the panel against the
// REAL arithmetic rather than against a copy of it.
import '../../dueLabel';
import * as agendaCalc from '../../../ui/app/mine/agendaCalc';
// The real `js` group, so the sentences below are the ones a reader sees —
// `repeat_weekdays` in particular, where the lang file and the file's own
// English fallback have drifted apart.
import '../../../lang/en.js';

// ⚠️ `resources/js/app/schedule-cell.js` WAS "THE READER, AS TEXT" HERE, PAST
// TENSE. It read `window.TasksSchedulePicker` off a `live` local inside its
// own `panel()` guard — `openAt`, `recurrencePayload`, `schedulePayload`, the
// three names the roster test below used to scan its text for — and
// `resources/js/app/task-drawer.js` was the second such reader (seven names,
// spelt out by hand there because its own local was called `picker`, a
// `<select>` element everywhere else in that file) before round 5
// (2026-09-18) deleted it. Round 6 (2026-09-18) deleted `schedule-cell.js`
// too: `[data-date-open]` on a row, which `panel()` was only ever reached
// through, is withheld by every React date cell now (`DateCell.tsx`,
// `MineDateCell.tsx`, `DateCellHost.tsx`, each says so), and — this suite's
// own finding, in "carries all seven on a document that does have one" below
// — `[data-schedule-pop]` is in no Blade view in this repository either, so
// even a reached `panel()` would have found no live picker to call. Nothing
// reads the global as text any more; see the roster test's own note for
// where its three names are checked instead.

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RawSchedulePicker } from '../../seams';

type Host = Record<string, unknown>;

/**
 * A fresh evaluation of the module, the way `load()` in the `.mjs` this file
 * replaces built a fresh `window` for each one.
 *
 * ⚠️ A NEW MODULE INSTANCE, NOT A NEW WINDOW. jsdom gives this file one
 * document, and two of the questions below need the module to have been
 * evaluated against a different one: `halfDayClock()` works the page's clock
 * out once and holds it for the life of the module, and
 * `TASKS_REMINDER_ALL_DAY_HOUR` is read fresh but is set the same way.
 * `vi.resetModules()` drops the registry entry so the next `import()` re-runs
 * the file — its own publisher writing a second object onto the one window,
 * which is what is handed back.
 */
async function load(seed?: Record<string, unknown>, lang = 'en', clock: '24h' | '12h' = '24h'): Promise<RawSchedulePicker> {
  const host = window as unknown as Host;

  delete host.TASKS_REMINDER_ALL_DAY_HOUR;

  for (const [name, value] of Object.entries(seed ?? {})) {
    host[name] = value;
  }

  document.documentElement.lang = lang;
  // `data-clock` — plan dev-docs/2026-09-25-week-start-and-time-format.md §5.
  // `halfDayClock()` reads this attribute now, never the page's language or
  // `Intl`: the server already resolved `auto|24h|12h` before this attribute
  // was written.
  document.documentElement.setAttribute('data-clock', clock);

  vi.resetModules();
  await import('../picker');

  return host.TasksSchedulePicker as RawSchedulePicker;
}

/**
 * One of the language/clock worlds the `.mjs` this replaces built as separate
 * windows. `halfDayClock()` reads `data-clock` fresh on every call now, so —
 * unlike when it cached the page's language at first use — nothing has to be
 * pinned "while its own tag is still on the element"; kept as a thin wrapper
 * over `load()` purely so every call site below keeps its own name.
 */
async function world(lang: string, clock: '24h' | '12h' = '24h'): Promise<RawSchedulePicker> {
  const made = await load(undefined, lang, clock);

  made.halfDayClock();

  return made;
}

const picker = await world('en');
const roman = await world('it');
/**
 * The three members the assertions below compare the panel against, under the
 * name they had when they came off a global. Aliased rather than renamed at
 * every call site so the diff that repointed this file is readable beside the
 * one that deleted `agenda.js`.
 */
const agenda = agendaCalc;

// Every assertion below reads the document's own language at call time —
// `weekdayName()`, `dayAndMonth()`'s formatter both do — and the sentences
// are English ones. `clockFace()` reads `data-clock` instead (below).
document.documentElement.lang = 'en';
document.documentElement.setAttribute('data-clock', '24h');

afterEach(() => {
  document.documentElement.lang = 'en';
  document.documentElement.setAttribute('data-clock', '24h');
  // ⚠️ AND THE SEEDED HOUR COMES OFF WITH IT. `configuredAllDayHour()` reads
  // the window fresh on EVERY call — its own docblock's rule — so a seed left
  // behind by one `load()` is what the next test's default instance would read.
  // The `.mjs` this replaces built a window per world and never met this.
  delete (window as unknown as Host).TASKS_REMINDER_ALL_DAY_HOUR;
});

// Tuesday 18 August 2026.
const TODAY = new Date(2026, 7, 18);

/**
 * ⚠️ THE LOOSE DOORS, AND THEY ARE THE POINT OF HALF THIS FILE. An emptied
 * number input gives `''`, a payload built before a column existed has no key
 * at all, and a grid can arrive null from a caller that has not drawn one —
 * three shapes `RawSchedulePicker`'s types say cannot happen and that reach
 * these functions from `.js` callers and from JSON bodies every day. Widening
 * the argument here is how those questions survive the port; narrowing them
 * away would have deleted the test rather than passed it.
 */
const loose = {
  parseTypedTime: picker.parseTypedTime as (text: unknown) => string | null,
  endFromDuration: picker.endFromDuration as (start: unknown, minutes: unknown) => string | null,
  durationFromEnd: picker.durationFromEnd as (start: unknown, end: unknown) => number | null,
  clampDuration: picker.clampDuration as (start: unknown, minutes: unknown) => number | null,
  endSlots: picker.endSlots as (start: unknown) => string[],
  focusCell: picker.focusCell as (cells: unknown, wanted: unknown, here?: unknown) => string | null,
  reminderMoment: picker.reminderMoment as (draft: unknown, offset: unknown, hour?: number) => Date | null,
  reminderPast: picker.reminderPast as (draft: unknown, offset: unknown, now?: Date, hour?: number) => boolean,
  repeatChoiceOf: picker.repeatChoiceOf as (rule: unknown, dueYmd?: string | null) => string,
  repeatLabel: picker.repeatLabel as (rule: unknown, dueYmd: string | null, translate?: unknown) => string,
  chipSummary: picker.chipSummary as (draft: unknown, translate?: unknown, today?: Date) => string,
  schedulePayload: picker.schedulePayload as unknown as (draft: unknown, was?: unknown) => Record<string, unknown>,
  scheduleDirty: picker.scheduleDirty as (a: unknown, b: unknown) => boolean,
  recurrenceDirty: picker.recurrenceDirty as (a: unknown, b: unknown) => boolean,
  recurrencePayload: picker.recurrencePayload as unknown as (rule: unknown) => Record<string, unknown>,
  weekdaysToggle: picker.weekdaysToggle as (csv: unknown, iso: unknown) => string,
};

// ⚠️ THE PREMISE OF EVERY DAYLIGHT-SAVING CASE BELOW. In UTC those five dates
// cross nothing, so the tests would pass by having no clock change to get
// wrong — the failure `process.env.TZ` above exists to prevent, and the only
// one of these that could go quiet rather than red.
it('runs in a zone that changes its clocks at all', () => {
  expect(new Date(2026, 6, 1).getTimezoneOffset())
    .not.toBe(new Date(2026, 0, 1).getTimezoneOffset());
});

// ⚠️ THE DOM HALF IS NOT HERE, and that is the point. Until something includes
// the popover there is none on any page, wire() returns at its first statement,
// and mount() does not exist — which is what makes it safe to ship this file
// before the markup that uses it.
describe('with no popover on the page', () => {
  it('leaves the file inert', () => {
    const live = picker as unknown as Record<string, unknown>;

    expect(typeof live.mount).toBe('undefined');
    expect(typeof live.render).toBe('undefined');
    expect(typeof live.isOpen).toBe('undefined');
    // Lending the panel to a row is the live half too: `schedule-cell.js`
    // checked for exactly this before it intercepted a press, before round 6
    // (2026-09-18) deleted the file, so a page without the markup keeps the
    // browser's own date field rather than pressing a control that is not
    // there.
    expect(typeof live.openAt).toBe('undefined');
    expect(typeof picker.monthGrid).toBe('function');
  });
});

// ------------------------------------------------------------- days, by hand

// ⚠️ NEVER toISOString(). It serialises local midnight as UTC, which in Rome is
// the day before — the bug that walked every due date in this file one day
// earlier. web/menu/row.ts carries the same warning.
describe('a date, by hand', () => {
  it("is written out in the reader's own timezone", () => {
    expect(picker.ymd(new Date(2026, 7, 18))).toBe('2026-08-18');
    expect(picker.ymd(new Date(2026, 0, 1))).toBe('2026-01-01');
    expect(picker.ymd(new Date(2026, 11, 31))).toBe('2026-12-31');
  });

  it('rolls over months and years when it is shifted', () => {
    expect(picker.ymd(picker.shift(new Date(2026, 7, 31), 1))).toBe('2026-09-01');
    expect(picker.ymd(picker.shift(new Date(2026, 11, 31), 1))).toBe('2027-01-01');
    expect(picker.ymd(picker.shift(new Date(2026, 0, 1), -1))).toBe('2025-12-31');
    expect(picker.ymd(picker.shift(new Date(2024, 1, 28), 1))).toBe('2024-02-29');
    expect(picker.ymd(picker.shift(new Date(2026, 1, 28), 1))).toBe('2026-03-01');
  });

  // ⚠️ THE TWO DAYS A YEAR THAT ARE 23 AND 25 HOURS LONG. Rome springs forward
  // on 29 March 2026 and back on 25 October 2026; a shift built by adding
  // 86400000 milliseconds lands an hour either side of midnight on those days
  // and reads back as the wrong date.
  it('is still one day either side of a daylight-saving change', () => {
    expect(picker.ymd(picker.shift(new Date(2026, 2, 28), 1))).toBe('2026-03-29');
    expect(picker.ymd(picker.shift(new Date(2026, 2, 29), 1))).toBe('2026-03-30');
    expect(picker.ymd(picker.shift(new Date(2026, 9, 24), 1))).toBe('2026-10-25');
    expect(picker.ymd(picker.shift(new Date(2026, 9, 25), 1))).toBe('2026-10-26');
    // And a week across the spring change is seven days, not six days and 23 hours.
    expect(picker.ymd(picker.shift(new Date(2026, 2, 26), 7))).toBe('2026-04-02');
  });

  it('counts a week from Monday, the way the recurrence column counts it', () => {
    expect(picker.isoWeekdayOf('2026-08-17')).toBe(1);
    expect(picker.isoWeekdayOf('2026-08-21')).toBe(5);
    expect(picker.isoWeekdayOf('2026-08-23')).toBe(7);
    expect(picker.isoWeekdayOf(null)).toBe(null);
    expect(picker.isoWeekdayOf('nonsense')).toBe(null);
  });
});

// ------------------------------------------------------------- the month grid

describe('the month grid', () => {
  // ⚠️ ALWAYS 42 CELLS. A grid that is five rows in one month and six in the
  // next changes the height of the panel while somebody is stepping through
  // it, which moves the footer's buttons out from under the pointer stepping.
  it('is always six weeks', () => {
    for (const [year, month] of [[2026, 1], [2026, 2], [2026, 6], [2024, 2], [2027, 2]]) {
      expect(picker.monthGrid(year, month, null).length, `${year}-${month}`).toBe(42);
    }
  });

  // ⚠️ MONDAY FIRST. February 2026 opens on a SUNDAY, which is the worst case
  // for a Monday-first grid: six days of January lead it in, where a
  // Sunday-first calendar would need none.
  it('leads a month opening on a Sunday in by six days', () => {
    const cells = picker.monthGrid(2026, 2, null);

    expect(cells[0].ymd).toBe('2026-01-26');
    expect(cells[0].inMonth).toBe(false);
    expect(cells[6].ymd).toBe('2026-02-01');
    expect(cells[6].inMonth).toBe(true);
    expect(cells[41].ymd).toBe('2026-03-08');
  });

  it('leads a month opening on a Monday in by nothing', () => {
    const cells = picker.monthGrid(2026, 6, null);

    expect(cells[0].ymd).toBe('2026-06-01');
    expect(cells[0].inMonth).toBe(true);
    expect(cells[41].ymd).toBe('2026-07-12');
  });

  it('keeps February’s extra day in a leap year and loses it otherwise', () => {
    const leap = picker.monthGrid(2024, 2, null).filter((cell) => cell.inMonth);
    const plain = picker.monthGrid(2026, 2, null).filter((cell) => cell.inMonth);

    expect(leap.length).toBe(29);
    expect(leap[28].ymd).toBe('2024-02-29');
    expect(plain.length).toBe(28);
    expect(plain[27].ymd).toBe('2026-02-28');
  });

  it('marks exactly one cell today, and only when today is drawn', () => {
    const august = picker.monthGrid(2026, 8, '2026-08-18');

    expect(august.filter((cell) => cell.isToday).map((cell) => cell.ymd)).toEqual(['2026-08-18']);
    expect(picker.monthGrid(2026, 12, '2026-08-18').some((cell) => cell.isToday)).toBe(false);
  });

  // The grid runs on real days, so a month whose leading week crosses the
  // spring change still has 42 consecutive dates in it.
  it('is 42 consecutive days, daylight saving included', () => {
    const cells = picker.monthGrid(2026, 4, null);

    cells.forEach((cell, index) => {
      if (index > 0) {
        expect(cell.ymd).toBe(picker.ymd(picker.shift(new Date(2026, 2, 30), index)));
      }
    });
  });
});

// ------------------------------------------------------------------ the clock

describe('the clock', () => {
  it('offers every half hour of the day', () => {
    const slots = picker.timeSlots(30);

    expect(slots.length).toBe(48);
    expect(slots[0]).toBe('00:00');
    expect(slots[1]).toBe('00:30');
    expect(slots[47]).toBe('23:30');
    expect(picker.timeSlots(60).length).toBe(24);
    expect(picker.timeSlots(5).length).toBe(288);
    // Called with nothing, the file's own step.
    expect(picker.timeSlots()).toEqual(slots);
  });

  // ⚠️ A FIELD THAT ONLY TAKES ONE SPELLING IS A FIELD THAT ARGUES WITH THE
  // PERSON FILLING IT IN. All five of these mean half past nine.
  it('reads a typed time the way it was meant', () => {
    for (const raw of ['930', '0930', '9:30', '9.30', '9,30', ' 9:30 ', '09:30']) {
      expect(picker.parseTypedTime(raw), raw).toBe('09:30');
    }

    expect(picker.parseTypedTime('9')).toBe('09:00');
    expect(picker.parseTypedTime('09')).toBe('09:00');
    expect(picker.parseTypedTime('0')).toBe('00:00');
    expect(picker.parseTypedTime('23:59')).toBe('23:59');
    expect(picker.parseTypedTime('1745')).toBe('17:45');
    expect(picker.parseTypedTime('9:5')).toBe('09:05');
  });

  // ⚠️ THE OTHER BOX IN THIS PRODUCT HAS ALWAYS READ THESE. clockAt() in
  // quick-add-parse.js takes a meridiem on the same shapes, so a sentence typed
  // into quick add understood `9pm` while the panel two clicks away refused it.
  it('reads am and pm, the way quick add reads them', () => {
    for (const raw of ['9pm', '9 pm', '9PM', '9Pm']) {
      expect(picker.parseTypedTime(raw), raw).toBe('21:00');
    }

    expect(picker.parseTypedTime('9:30pm')).toBe('21:30');
    expect(picker.parseTypedTime('930pm')).toBe('21:30');
    expect(picker.parseTypedTime('9.30 pm')).toBe('21:30');
    expect(picker.parseTypedTime('9am')).toBe('09:00');
    expect(picker.parseTypedTime('11:45am')).toBe('11:45');

    // The one place the arithmetic is not "add twelve".
    expect(picker.parseTypedTime('12am')).toBe('00:00');
    expect(picker.parseTypedTime('12pm')).toBe('12:00');
  });

  // ⚠️ REFUSED RATHER THAN WRAPPED. `13pm` is not one o'clock said twice; it is
  // somebody who has mistyped, and clockAt() refuses it for the same reason.
  it('still refuses hours a twelve-hour clock does not have', () => {
    for (const raw of ['13pm', '0pm', '24pm', 'pm', 'am', '9p', 'pm9', '9 p m']) {
      expect(picker.parseTypedTime(raw), raw).toBe(null);
    }
  });

  // ⚠️ `24:00` IS NOT A CLOCK FACE, which agrees with `agendaCalc.minutesOf` and
  // with the server. It is a spelling for the END of a day and only the
  // end-time field takes it.
  it('refuses anything that is not a time rather than correcting it', () => {
    for (const raw of ['25:00', '9:60', '24:00', '2400', '', 'noon', null, undefined, '9:30:00', '-1', '99999']) {
      expect(loose.parseTypedTime(raw), String(raw)).toBe(null);
    }
  });
});

// ------------------------------------------------------- the reader's clock

// ⚠️ `<html data-clock>`, NOT THE PAGE'S LANGUAGE — plan
// dev-docs/2026-09-25-week-start-and-time-format.md §5. `halfDayClock()` and
// `clockFace()` read the attribute fresh on every call now (no per-module
// cache), so these tests set it directly rather than loading a separate
// "language world" the way the clock used to be inferred.
// ⚠️ THE SPACE BEFORE AM/PM IS NORMALISED, and that is not laziness: ICU
// writes a narrow no-break space there on newer Node and a plain one on older,
// so an assertion that pinned the character would fail on the runtime rather
// than on the code.
const plain = (text: string): string => String(text).replace(/\s+/g, ' ');

describe("the reader's own clock", () => {
  afterEach(() => {
    document.documentElement.setAttribute('data-clock', '24h');
  });

  it('reads the popover’s faces in halves for a twelve-hour reader', () => {
    document.documentElement.setAttribute('data-clock', '12h');

    expect(picker.halfDayClock()).toBe(true);
    expect(plain(picker.clockFace('13:30'))).toBe('1:30 PM');
    expect(plain(picker.clockFace('00:00'))).toBe('12:00 AM');
    expect(plain(picker.clockFace('12:00'))).toBe('12:00 PM');
    expect(plain(picker.clockFace('09:05'))).toBe('9:05 AM');
  });

  it('leaves a twenty-four hour reader exactly as it was', () => {
    document.documentElement.setAttribute('data-clock', '24h');

    expect(picker.halfDayClock()).toBe(false);
    expect(picker.clockFace('13:30')).toBe('13:30');
    expect(picker.clockFace('09:05')).toBe('09:05');
  });

  // ⚠️ NOT A CLOCK FACE, so it is not translated into one. Rendered as midnight
  // it would name the START of the day a block finishes.
  it('lets the end of a day survive the formatter', () => {
    document.documentElement.setAttribute('data-clock', '12h');

    expect(picker.clockFace('24:00')).toBe('24:00');
    expect(picker.clockFace(null)).toBe('');
    expect(picker.clockFace('nonsense')).toBe('nonsense');
  });

  // ⚠️ AND WHAT IT WRITES, IT CAN READ BACK. The box shows the same face as the
  // rows under it, so a reader who types over it hands parseTypedTime() a
  // string this function produced.
  it('types a localised face back in as the time it stood for', () => {
    document.documentElement.setAttribute('data-clock', '12h');

    for (const face of ['13:30', '09:05', '00:00', '12:00', '23:45']) {
      expect(picker.parseTypedTime(plain(picker.clockFace(face))), face).toBe(face);
    }
  });

  // ⚠️ A START WAS COARSER THAN AN END, AND FOR NO REASON EITHER LIST COULD
  // GIVE. endSlots() has always stepped by five minutes for its first hour,
  // while a start could only be picked on the half hour — so 09:15 was typeable
  // and unpickable, which made the box the only way to say an ordinary time.
  it('offers a start by the quarter hour', () => {
    expect(picker.START_MINUTES).toBe(15);
    expect(picker.SLOT_MINUTES).toBe(30);

    const starts = picker.timeSlots(picker.START_MINUTES);

    expect(starts.length).toBe(96);
    expect(starts.slice(0, 5)).toEqual(['00:00', '00:15', '00:30', '00:45', '01:00']);
    expect(starts[starts.length - 1]).toBe('23:45');
    expect(starts.includes('09:15')).toBe(true);
  });
});

// ----------------------------------------------------- typing moves the list

// ⚠️ THE BOX AND THE LIST USED TO IGNORE EACH OTHER, so a reader had to decide
// up front which of the two controls they were using.
// The three instances run Italian, which writes a whole clock — so this is the
// world the narrowing is specified in, and the twelve-hour one is its own test
// below.
describe('typing moves the list', () => {
  it('narrows the list under the box by its digits', () => {
    const all = roman.timeSlots(30);

    expect(roman.narrow(all, '', true)).toEqual(all);
    expect(roman.narrow(all, '   ', true)).toEqual(all);
    expect(roman.narrow(all, '930', true)).toEqual(['09:30']);
    // A bare 9 reaches 09:00, because the leading zero is the file's spelling
    // and not the reader's.
    expect(roman.narrow(all, '9', true)).toEqual(['09:00', '09:30']);
    expect(roman.narrow(all, '23', true)).toEqual(['23:00', '23:30']);
    // ⚠️ AND AN EVEN COUNT GETS NO LEADING ZERO PUT BACK. With one, `23`
    // reached 02:30 through `0230` — an hour the reader had ruled out with
    // their first keystroke.
    expect(roman.narrow(all, '13', true)).toEqual(['13:00', '13:30']);
    // Three digits are a one-digit hour, so the zero goes back — and `1300` is
    // still a prefix of what was typed, so both stand. The parsed one leads.
    expect(roman.narrow(all, '130', true)).toEqual(['01:30', '13:00']);
  });

  // ⚠️ ON A TWELVE-HOUR PAGE `9` IS THE FRONT OF BOTH NINES, and the list says
  // so rather than deciding which the reader meant from a character that does
  // not.
  it('offers a twelve-hour reader typing 9 both nines', () => {
    // `narrow()` reads the reader's own clock through `clockFace()` now
    // (`data-clock`, plan §5), not the page's language — see this file's
    // own "reader's own clock" describe block below.
    document.documentElement.setAttribute('data-clock', '12h');

    const all = picker.timeSlots(30);

    expect(picker.narrow(all, '9', true)).toEqual(['09:00', '09:30', '21:00', '21:30']);
    // Saying which half narrows it back to one.
    expect(picker.narrow(all, '9pm', true)).toEqual(['21:00']);

    document.documentElement.setAttribute('data-clock', '24h');
  });

  // ⚠️ WHAT THE READER SEES FIRST IS WHAT ENTER GIVES THEM, which is why the
  // parsed time leads whether or not it sits on the step grid.
  it('leads the list with a typed time, on the grid or off it', () => {
    const all = roman.timeSlots(30);

    expect(roman.narrow(all, '9:07', true)).toEqual(['09:07']);
    expect(roman.narrow(all, '1', true)[0]).toBe('01:00');
    expect(roman.narrow(all, '9pm', true)).toEqual(['21:00']);
    expect(roman.narrow(all, '9 am', true)).toEqual(['09:00']);
  });

  // ⚠️ A MERIDIEM THAT DOES NOT RESOLVE LEAVES NOTHING, rather than falling
  // back to the digits in front of it: answering `13pm` with 13:00 would be the
  // list quietly choosing what the box refused.
  it('leaves nothing to pick when nothing reads as a time', () => {
    const all = roman.timeSlots(30);

    expect(roman.narrow(all, 'zz', true)).toEqual([]);
    expect(roman.narrow(all, '99', true)).toEqual([]);
    expect(roman.narrow(all, '13pm', true)).toEqual([]);
    expect(roman.narrow(all, 'pm', true)).toEqual([]);
  });

  // ⚠️ THE END LIST TAKES NO OFF-GRID ENTRY. Every face endSlots() returns is
  // one it has already ruled legal — after the start, inside the day, long
  // enough to be a block — and a typed 09:07 would put back exactly the picks
  // that list exists to withhold.
  it('never widens the end list by what is typed', () => {
    const ends = roman.endSlots('09:00');

    expect(roman.narrow(ends, '9:07', false)).toEqual([]);
    expect(roman.narrow(ends, '0907', false)).toEqual([]);
    // A face the list already holds still leads it, meridiem and all.
    expect(roman.narrow(ends, '9pm', false)).toEqual(['21:00']);
    // Its own last row answers to the digits that spell it, though 24:00 is not
    // a clock face and parseTypedTime refuses it.
    expect(roman.narrow(ends, '24', false)).toEqual(['24:00']);
    expect(roman.narrow(ends, '2400', false)).toEqual(['24:00']);
    expect(roman.narrow(ends, '', false)).toEqual(ends);
  });
});

// ---------------------------------------------------------------- both ends

describe('both ends of a block', () => {
  // ⚠️ NOT `agendaCalc.hhmm` FOR THE LAST MINUTE OF THE DAY. That clamps at
  // 23:59 because it writes a START, which the endpoint validates as H:i. An
  // end of 24:00 is a label and is never sent anywhere; "23:59" for a task
  // finishing at midnight is a lie by one minute a reader will notice.
  it('ends a block that runs to midnight at 24:00', () => {
    expect(picker.endFromDuration('23:00', 60)).toBe('24:00');
    expect(picker.endFromDuration('23:55', 5)).toBe('24:00');
    expect(picker.endFromDuration('00:00', 1440)).toBe('24:00');
    expect(agenda.hhmm(1440)).toBe('23:59');
  });

  it('shortens an end past midnight to it, never wraps it', () => {
    expect(picker.endFromDuration('23:00', 120)).toBe('24:00');
    expect(picker.endFromDuration('22:00', 600)).toBe('24:00');
  });

  it('ends an ordinary block where its length says', () => {
    expect(picker.endFromDuration('09:00', 60)).toBe('10:00');
    expect(picker.endFromDuration('09:30', 5)).toBe('09:35');
    expect(picker.endFromDuration('13:15', 45)).toBe('14:00');
  });

  it('has no end without both numbers', () => {
    expect(picker.endFromDuration(null, 60)).toBe(null);
    expect(loose.endFromDuration('', 60)).toBe(null);
    expect(picker.endFromDuration('24:00', 60)).toBe(null);
    expect(picker.endFromDuration('09:00', null)).toBe(null);
    expect(picker.endFromDuration('09:00', 0)).toBe(null);
    expect(picker.endFromDuration('09:00', -30)).toBe(null);
  });

  it('reads a length back off the two ends', () => {
    expect(picker.durationFromEnd('09:00', '10:00')).toBe(60);
    expect(picker.durationFromEnd('09:30', '09:35')).toBe(5);
    // The one place 24:00 is legal.
    expect(picker.durationFromEnd('23:00', '24:00')).toBe(60);
    expect(picker.durationFromEnd('00:00', '24:00')).toBe(1440);
  });

  // A span that ends where it starts is not a span, and one that ends before it
  // starts is the reader having said something they did not mean.
  it('calls an end that is not after its start no length at all', () => {
    expect(picker.durationFromEnd('09:00', '09:00')).toBe(null);
    expect(picker.durationFromEnd('09:00', '08:00')).toBe(null);
    expect(picker.durationFromEnd('09:00', 'nope')).toBe(null);
    expect(picker.durationFromEnd(null, '10:00')).toBe(null);
    expect(picker.durationFromEnd('09:00', null)).toBe(null);
  });

  // ⚠️ THE SAME RULE THE DRAG HANDLE ROUNDS BY. Two controls that disagreed
  // about the floor and the ceiling would mean a length typed in the panel is
  // one the handle beside it cannot reproduce.
  // ⚠️ THE TWO `DAY_MINUTES` ARE PINNED EQUAL, since this module declares its
  // own rather than importing `agendaCalc`'s — see `web/schedule/picker.ts`'s
  // own docblock on the `new Function` harness that makes a second declaration
  // of the name a SyntaxError. A copy nothing compares is how they drift.
  it('states the same day length the agenda’s own clock does', () => {
    expect(picker.DAY_MINUTES).toBe(agendaCalc.DAY_MINUTES);
    expect(picker.DAY_MINUTES).toBe(1440);
  });

  it('clamps a length by exactly the agenda’s own rule', () => {
    expect(picker.clampDuration('09:00', 240)).toBe(agenda.clampLength(240, 540));
    expect(picker.clampDuration('23:00', 240)).toBe(agenda.clampLength(240, 1380));
    expect(picker.clampDuration('09:00', 1)).toBe(agenda.clampLength(1, 540));
    expect(picker.clampDuration('09:00', -30)).toBe(agenda.MIN_MINUTES);
    expect(picker.clampDuration('23:00', 240)).toBe(60);
    // No time yet: the length is whatever it is, within the day.
    expect(picker.clampDuration(null, 240)).toBe(agenda.clampLength(240, 0));
  });

  it('leaves nothing to clamp as nothing', () => {
    expect(picker.clampDuration('09:00', null)).toBe(null);
    expect(loose.clampDuration('09:00', '')).toBe(null);
    expect(loose.clampDuration('09:00', undefined)).toBe(null);
    expect(loose.clampDuration('09:00', 'nope')).toBe(null);
  });

  // ⚠️ AN END A MINUTE OR FOUR AFTER THE START IS SHORTER THAN ANY BLOCK. The
  // panel refuses that rather than clamping it, and the clamp is how it knows:
  // a length the floor moves is a length the reader did not type.
  it('moves a length inside the shortest block, which is how the panel refuses it', () => {
    for (const minutes of [1, 2, 3, 4]) {
      expect(picker.clampDuration('09:00', minutes), String(minutes)).not.toBe(minutes);
    }

    expect(picker.clampDuration('09:00', agenda.MIN_MINUTES)).toBe(agenda.MIN_MINUTES);
  });
});

// ------------------------------------------------------------- the end list

describe('the end list', () => {
  // ⚠️ THE HALF-HOURLY TAIL IS ALIGNED TO THE CLOCK, NOT TO THE START. Stepped
  // from the start it could never satisfy `minutes % 30 === 0` for a start off
  // the five-minute grid, so the list stopped at the end of its first hour and
  // the rest of the day was unreachable.
  it('offers five minutes for an hour and then half hours, from an aligned start', () => {
    const faces = picker.endSlots('09:00');

    expect(faces[0]).toBe('09:05');
    expect(faces[11]).toBe('10:00');
    expect(faces[12]).toBe('10:30');
    expect(faces[13]).toBe('11:00');
    expect(faces[faces.length - 1]).toBe('24:00');
    expect(faces[faces.length - 2]).toBe('23:30');
    // No entry twice, and every one of them after the start.
    expect(new Set(faces).size).toBe(faces.length);
  });

  it('still reaches the end of the day from a start off the five-minute grid', () => {
    const faces = picker.endSlots('09:07');

    expect(faces[0]).toBe('09:12');
    expect(faces.includes('10:07'), 'the fine head runs an hour from the start').toBe(true);
    expect(faces.includes('09:30'), "the day's own half hours are offered too").toBe(true);
    expect(faces.includes('17:00'), 'and the afternoon is reachable').toBe(true);
    expect(faces.includes('23:30'), 'and so is the last half hour').toBe(true);
    expect(faces[faces.length - 1]).toBe('24:00');
    expect(new Set(faces).size).toBe(faces.length);

    // Sorted, whichever list an entry came from.
    const sorted = faces.slice(0, -1).slice().sort();

    expect(faces.slice(0, -1)).toEqual(sorted);
  });

  it('offers every start something for every part of its day', () => {
    for (const start of ['00:00', '00:01', '09:07', '12:34', '18:59', '22:03']) {
      const faces = picker.endSlots(start);

      expect(faces.includes('24:00'), `${start} can run to midnight`).toBe(true);
      expect(
        faces.filter((face) => face !== '24:00' && face > '23:00').length > 0,
        `${start} can end late in the evening`
      ).toBe(true);
    }
  });

  // ⚠️ 24:00 IS AN END, AND AN END TOO CLOSE IS NOT ONE. From 23:57 the day has
  // three minutes left in it, which is shorter than anything the agenda draws
  // or ScheduleRequest's `min:5` accepts.
  it('offers no end at all in the last minutes of the day', () => {
    expect(picker.endSlots('23:56')).toEqual([]);
    expect(picker.endSlots('23:57')).toEqual([]);
    expect(picker.endSlots('23:59')).toEqual([]);
    expect(picker.endSlots('23:55')).toEqual(['24:00']);
  });

  it('is empty with no start', () => {
    expect(picker.endSlots(null)).toEqual([]);
    expect(loose.endSlots('')).toEqual([]);
    expect(picker.endSlots('nonsense')).toEqual([]);
  });
});

// ---------------------------------------------------------- the month's focus

describe("the month's tab stop", () => {
  // ⚠️ NEVER cells[0] WHEN THAT IS LAST MONTH. Every grid opens with up to six
  // days of the month before, so a step that fell back to the first cell put
  // the tab stop outside the month the heading names.
  it('stays on the cell that had it, when it is still drawn', () => {
    const cells = picker.monthGrid(2026, 8, '2026-08-18');

    expect(picker.focusCell(cells, '2026-08-25', '2026-08-18')).toBe('2026-08-25');
    // A leading cell of the previous month is drawn, so it is allowed to keep it.
    expect(picker.focusCell(cells, '2026-07-27', '2026-08-18')).toBe('2026-07-27');
  });

  it('lands on today when today is in the month', () => {
    const cells = picker.monthGrid(2026, 8, '2026-08-18');

    expect(picker.focusCell(cells, '2026-12-01', '2026-08-18')).toBe('2026-08-18');
    expect(picker.focusCell(cells, null, '2026-08-18')).toBe('2026-08-18');
  });

  it('and otherwise on the first day of the month, not the first cell', () => {
    // February 2026 opens on a Sunday: six days of January lead it in.
    const february = picker.monthGrid(2026, 2, '2026-08-18');

    expect(february[0].ymd).toBe('2026-01-26');
    expect(picker.focusCell(february, null, '2026-08-18')).toBe('2026-02-01');
    // Today being drawn but OUTSIDE the month is not a reason to focus it.
    expect(picker.focusCell(february, null, '2026-01-26')).toBe('2026-02-01');

    // A month that opens on a Monday has no leading days, so the two agree.
    const june = picker.monthGrid(2026, 6, null);

    expect(picker.focusCell(june, null, null)).toBe('2026-06-01');
  });

  it('has nothing to focus in an empty grid', () => {
    expect(picker.focusCell([], null, '2026-08-18')).toBe(null);
    expect(loose.focusCell(null, null, '2026-08-18')).toBe(null);
  });
});

// ------------------------------------------------------------- what repeats

describe('which row of the repeat menu a rule is', () => {
  // ⚠️ THERE IS NO `weekday` FREQUENCY IN THE DATABASE. "Every weekday" is a
  // weekly rule carrying 1,2,3,4,5 and "every week" is a weekly rule carrying
  // the one day the task is due — so which row wears the tick is a question
  // about the weekdays column, not about the frequency.
  it('gives the plain frequencies rows of their own', () => {
    expect(picker.repeatChoiceOf(null)).toBe('none');
    expect(picker.repeatChoiceOf({ frequency: '' })).toBe('none');
    expect(picker.repeatChoiceOf({})).toBe('none');
    expect(picker.repeatChoiceOf({ frequency: 'daily', interval: 1 })).toBe('daily');
    expect(picker.repeatChoiceOf({ frequency: 'monthly', interval: 1 })).toBe('monthly');
    expect(picker.repeatChoiceOf({ frequency: 'yearly', interval: 1 })).toBe('yearly');
  });

  it('reads five weekdays as Every Weekday, however they were written down', () => {
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' })).toBe('weekdays');
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '5,4,3,2,1' })).toBe('weekdays');
  });

  // ⚠️ AND THE DUE DATE IS PART OF THE ANSWER. The weekly row is labelled with
  // the due date's own day; a weekly rule on some other day is not that row,
  // and ticking it would be the menu claiming a rule it cannot reproduce.
  it("reads a weekly rule on the task's own day as Every Week", () => {
    // Friday 21 August 2026.
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '5' }, '2026-08-21')).toBe('weekly');
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '' }, '2026-08-21')).toBe('weekly');
    // With no date to compare against, any single day is the weekly row.
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '3' })).toBe('weekly');
  });

  it('reads a weekly rule on some other day, or on several, as Custom', () => {
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '2' }, '2026-08-21')).toBe('custom');
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '1,3' }, '2026-08-21')).toBe('custom');
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5,6' })).toBe('custom');
  });

  it('reads an interval past one, or a cap on the count, as Custom', () => {
    expect(picker.repeatChoiceOf({ frequency: 'daily', interval: 2 })).toBe('custom');
    expect(picker.repeatChoiceOf({ frequency: 'weekly', interval: 3, weekdays: '5' })).toBe('custom');
    expect(picker.repeatChoiceOf({ frequency: 'monthly', interval: 1, max_occurrences: 5 })).toBe('custom');
    expect(
      picker.repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5', max_occurrences: 3 })
    ).toBe('custom');
  });

  // ⚠️ AN END DATE DOES NOT MAKE A RULE CUSTOM. "Every week until December" is
  // still every week; the end is an extra fact about it, and the custom panel
  // is where it is read and changed.
  it('leaves a rule with an end date on the row it was on', () => {
    expect(picker.repeatChoiceOf({ frequency: 'monthly', interval: 1, ends_on: '2026-12-31' })).toBe('monthly');
    expect(picker.repeatChoiceOf({ frequency: 'monthly', interval: 1, max_occurrences: null })).toBe('monthly');
    expect(loose.repeatChoiceOf({ frequency: 'monthly', interval: 1, max_occurrences: '' })).toBe('monthly');
  });

  it('reads weekdays on a frequency that has no use for them as Custom', () => {
    expect(picker.repeatChoiceOf({ frequency: 'daily', interval: 1, weekdays: '3' })).toBe('custom');
    expect(picker.repeatChoiceOf({ frequency: 'nonsense', interval: 1 })).toBe('custom');
  });

  // ⚠️ weekdays TRAVELS AS A CSV STRING, NEVER AN ARRAY. RecurrenceRequest
  // validates it with a regex over a string; an array arrives as `weekdays[]`
  // and is refused.
  it('builds the rule a row of the menu says it is', () => {
    expect(picker.repeatRuleFor('none')).toBe(null);
    expect(picker.repeatRuleFor('daily')).toEqual({ frequency: 'daily', interval: 1, weekdays: '' });
    expect(picker.repeatRuleFor('weekdays')).toEqual({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' });
    // Friday 21 August 2026 is ISO day 5.
    expect(picker.repeatRuleFor('weekly', '2026-08-21')).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: '5',
    });
  });

  // A task with no date still repeats from somewhere, and today is the day
  // TaskRecurrenceService::firstRunDate() would anchor it to.
  it('falls the weekly row back to today when the task has no date', () => {
    const built = picker.repeatRuleFor('weekly', null);

    expect(built?.frequency).toBe('weekly');
    expect(built?.weekdays).toBe(String(picker.isoWeekdayOf(picker.ymd(new Date()))));
  });

  it('round-trips every rule through the row it belongs to', () => {
    for (const choice of ['daily', 'weekly', 'monthly', 'yearly', 'weekdays']) {
      expect(picker.repeatChoiceOf(picker.repeatRuleFor(choice, '2026-08-21'), '2026-08-21'), choice).toBe(choice);
    }
  });

  // ⚠️ NO ORDINALS, IN ANY LANGUAGE. A table of suffixes per locale is a third
  // thing to keep in step; the bare day number reads correctly everywhere. The
  // month NAME still comes from Intl — only the order is fixed, which is what
  // the PHP `j M` format fixes too.
  it('says a rule in words, without ordinals', () => {
    expect(picker.repeatLabel(null, '2026-08-21')).toBe('Does not repeat');
    expect(picker.repeatLabel({ frequency: 'daily', interval: 1 }, null)).toBe('Every day');
    // ⚠️ THE LANG FILE'S SENTENCE, not the literal this file used to carry. The
    // old `t()` fallback said "Every weekday" while lang/en/app.php said
    // "Every weekday (Mon – Fri)" -- one of 13 keys where the two had drifted
    // apart, always with the lang file being the fuller one, because that is
    // the copy anybody maintaining the wording actually edits. English readers
    // were seeing the stale half; now both sides read the same array.
    expect(picker.repeatLabel({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' }, null))
      .toBe('Every weekday (Mon – Fri)');
    expect(picker.repeatLabel({ frequency: 'weekly', interval: 1, weekdays: '5' }, '2026-08-21'))
      .toBe('Every week (Fri)');
    expect(picker.repeatLabel({ frequency: 'monthly', interval: 1 }, '2026-08-21')).toBe('Every month (21)');
    expect(picker.repeatLabel({ frequency: 'yearly', interval: 1 }, '2026-08-21')).toBe('Every year (21 Aug)');
    expect(picker.repeatLabel({ frequency: 'daily', interval: 3 }, '2026-08-21')).toBe('Custom');
  });

  it('takes the words from the translator it is given', () => {
    const said = picker.repeatLabel(
      { frequency: 'weekly', interval: 1, weekdays: '5' },
      '2026-08-21',
      (key, fallback, params) => `${key}|${params ? params.day : ''}`
    );

    expect(said).toBe('repeat_weekly_on|Fri');
  });

  it('sorts, dedupes and empties a weekday set as the last one goes', () => {
    expect(picker.weekdaysToggle('', 3)).toBe('3');
    expect(picker.weekdaysToggle('3', 3)).toBe('');
    expect(picker.weekdaysToggle('3,1', 5)).toBe('1,3,5');
    expect(picker.weekdaysToggle('1,1,2', 2)).toBe('1');
    expect(picker.weekdaysToggle(null, 7)).toBe('7');
    // A day that is not a day changes nothing, and normalises what was there.
    expect(picker.weekdaysToggle('2,1', 9)).toBe('1,2');
    expect(picker.weekdaysToggle('2,1', 0)).toBe('1,2');
  });
});

// -------------------------------------------------------------- the quick row

describe('the quick row', () => {
  it('is today, tomorrow, a week, and tonight', () => {
    expect(picker.quickPick('today', TODAY)).toEqual({ due_date: '2026-08-18', due_time: null });
    expect(picker.quickPick('tomorrow', TODAY)).toEqual({ due_date: '2026-08-19', due_time: null });
    expect(picker.quickPick('week', TODAY)).toEqual({ due_date: '2026-08-25', due_time: null });
    expect(picker.quickPick('nonsense' as 'today', TODAY)).toBe(null);
  });

  // ⚠️ AND TONIGHT IS STILL TODAY AFTER SIX. Rolling to tomorrow evening would
  // be a quick-pick quietly choosing a different day from the one it names — an
  // honest overdue beats a "Tonight" that means the night after this one.
  it('means today at six by tonight, whatever time it is now', () => {
    expect(picker.quickPick('tonight', new Date(2026, 7, 18, 9, 0)))
      .toEqual({ due_date: '2026-08-18', due_time: '18:00' });
    expect(picker.quickPick('tonight', new Date(2026, 7, 18, 23, 30)))
      .toEqual({ due_date: '2026-08-18', due_time: '18:00' });
    expect(picker.EVENING).toBe('18:00');
  });

  it('rolls over months and years', () => {
    expect(picker.quickPick('tomorrow', new Date(2026, 7, 31))?.due_date).toBe('2026-09-01');
    expect(picker.quickPick('week', new Date(2026, 7, 31))?.due_date).toBe('2026-09-07');
    expect(picker.quickPick('tomorrow', new Date(2026, 11, 31))?.due_date).toBe('2027-01-01');
    // Across the autumn change, which is a 25-hour day.
    expect(picker.quickPick('tomorrow', new Date(2026, 9, 24))?.due_date).toBe('2026-10-25');
  });
});

// --------------------------------------------------------------- the payload

describe('the schedule payload', () => {
  // ⚠️ ALL FOUR KEYS, ALWAYS, EVEN WHEN THEY ARE NULL. TaskController::schedule
  // filters the request with `only([...])`, which drops keys that are ABSENT
  // rather than keys that are null — so a payload omitting `due_time` would
  // leave the old time in place and the Clear button would silently do nothing.
  it('carries every key even when it carries no value', () => {
    const empty = loose.schedulePayload({});

    expect(Object.keys(empty)).toEqual(picker.SCHEDULE_KEYS);
    expect(empty).toEqual({
      start_date: null,
      due_date: null,
      due_time: null,
      duration_minutes: null,
    });
    expect(Object.keys(picker.schedulePayload(null))).toEqual(picker.SCHEDULE_KEYS);
    expect(Object.keys(loose.schedulePayload({ due_date: '2026-08-18' }))).toEqual(picker.SCHEDULE_KEYS);
  });

  it('normalises what the server and the inputs each send', () => {
    expect(loose.schedulePayload({
      start_date: '2026-08-17T00:00:00.000000Z',
      due_date: '2026-08-18',
      due_time: '09:30:00',
      duration_minutes: '60',
      reminder_offset_minutes: '30',
    })).toEqual({
      start_date: '2026-08-17',
      due_date: '2026-08-18',
      due_time: '09:30',
      duration_minutes: 60,
    });
  });

  // ⚠️ ROUND 5 PORT (triage-F, `tasks-board.test.mjs:69` — "a TIME column
  // value is trimmed to what a time input accepts"). The test above proves
  // `timeOf()` (`picker.ts:1240`) trims a valid `HH:MM:SS` down to `HH:MM`;
  // it never proves the OTHER half of the same function — that a value
  // which still fails to parse as a time AFTER the trim comes back `null`
  // rather than a five-character string no `<input type="time">` accepts.
  // `'24:00:00'` is the case that matters: a plausible-looking value (valid
  // digits, valid shape) that `agendaCalc.minutesOf()` refuses on purpose,
  // because `24:00` is `endClock()`'s own spelling for midnight and never a
  // real clock face.
  it('rejects a time that still does not parse once it is trimmed, rather than posting five stray characters', () => {
    expect(loose.schedulePayload({ due_time: '24:00:00' }).due_time).toBe(null);
    expect(loose.schedulePayload({ due_time: 'not-a-time' }).due_time).toBe(null);
    // The good half, stated the same way, so a mutation that broke the GOOD
    // path instead would fail here rather than reading as a coincidence.
    expect(loose.schedulePayload({ due_time: '09:30:00' }).due_time).toBe('09:30');
  });

  // R2 of dev-docs/2026-09-25-multiple-task-reminders.md: reminders are the
  // reader's own set, written through PUT /items/{id}/reminders. An absent key
  // leaves the legacy column alone (`only()`), so the panel never sends one.
  it('never sends a reminder, touched or not', () => {
    for (const offset of [0, 30, 17, null]) {
      const said = loose.schedulePayload({ reminder_offset_minutes: offset }, { reminder_offset_minutes: 60 });

      expect('reminder_offset_minutes' in said, String(offset)).toBe(false);
    }
    expect(loose.scheduleDirty({ reminder_offset_minutes: 0 }, {})).toBe(false);
  });
});

describe('whether anything changed', () => {
  // ⚠️ null, '' AND ABSENT ARE ONE ANSWER. The server sends null, an emptied
  // input gives '', and a payload built before the reminder column existed has
  // no key at all — three spellings of "nothing", and a control that called
  // them three different values would post on every OK whether or not anything
  // was touched.
  it('does not call the three spellings of nothing a change', () => {
    expect(loose.scheduleDirty({}, {})).toBe(false);
    expect(loose.scheduleDirty({ due_date: null }, {})).toBe(false);
    expect(loose.scheduleDirty({ due_date: '' }, { due_date: null })).toBe(false);
    expect(loose.scheduleDirty({ due_time: '' }, {})).toBe(false);
    expect(loose.scheduleDirty({ duration_minutes: '' }, { duration_minutes: null })).toBe(false);
    expect(loose.scheduleDirty(null, {})).toBe(false);
  });

  it('reads a number typed as a string as the same number', () => {
    expect(loose.scheduleDirty({ duration_minutes: '60' }, { duration_minutes: 60 })).toBe(false);
    expect(loose.scheduleDirty({ due_time: '09:30:00' }, { due_time: '09:30' })).toBe(false);
    expect(loose.scheduleDirty({ due_date: '2026-08-18T00:00:00Z' }, { due_date: '2026-08-18' })).toBe(false);
  });

  it('calls a real change a change', () => {
    expect(loose.scheduleDirty({ due_date: '2026-08-18' }, {})).toBe(true);
    expect(loose.scheduleDirty({ due_time: '09:30' }, { due_time: '10:00' })).toBe(true);
    expect(loose.scheduleDirty({ duration_minutes: 60 }, { duration_minutes: 30 })).toBe(true);
  });

  it('gives a rule that does not exist one shape, however it was spelled', () => {
    expect(picker.recurrenceDirty(null, null)).toBe(false);
    expect(picker.recurrenceDirty(null, { frequency: '' })).toBe(false);
    expect(loose.recurrenceDirty(undefined, {})).toBe(false);
    expect(picker.recurrenceDirty({ frequency: '' }, { frequency: null, interval: 9, weekdays: '1,2' })).toBe(false);
  });

  it('does not call two rules that say the same thing differently a change', () => {
    expect(picker.recurrenceDirty(
      { frequency: 'daily', interval: 1 },
      { frequency: 'daily', interval: '1', weekdays: null, mode: null, ends_on: '', max_occurrences: null }
    )).toBe(false);
    expect(picker.recurrenceDirty(
      { frequency: 'weekly', interval: 1, weekdays: '1,2' },
      { frequency: 'weekly', interval: 1, weekdays: '2,1,2' }
    )).toBe(false);
  });

  it('calls a different rule a change, in any of its six fields', () => {
    const base = {
      frequency: 'weekly',
      interval: 1,
      weekdays: '5',
      mode: 'after_completion',
      ends_on: null,
      max_occurrences: null,
    };

    expect(picker.recurrenceDirty(base, { ...base, frequency: 'daily' })).toBe(true);
    expect(picker.recurrenceDirty(base, { ...base, interval: 2 })).toBe(true);
    expect(picker.recurrenceDirty(base, { ...base, weekdays: '4' })).toBe(true);
    expect(picker.recurrenceDirty(base, { ...base, mode: 'on_schedule' })).toBe(true);
    expect(picker.recurrenceDirty(base, { ...base, ends_on: '2026-12-31' })).toBe(true);
    expect(picker.recurrenceDirty(base, { ...base, max_occurrences: 5 })).toBe(true);
    expect(picker.recurrenceDirty(base, null)).toBe(true);
  });
});

// ------------------------------------------------------- reminders in the past

// ⚠️ A REMINDER BEHIND THE CLOCK NEVER FIRES, AND NOTHING SAYS SO. The scan
// looks forward from now, so "a day before" on a task due this afternoon is a
// row that saves cleanly, draws a bell, and then quietly does nothing.
describe('a reminder that has already gone by', () => {
  it('is the due moment less the offset', () => {
    const at = loose.reminderMoment({ due_date: '2026-08-18', due_time: '09:30' }, 30) as Date;

    expect(picker.ymd(at)).toBe('2026-08-18');
    expect(at.getHours()).toBe(9);
    expect(at.getMinutes()).toBe(0);

    // A day before crosses back into the day before, date and all.
    const yesterday = loose.reminderMoment({ due_date: '2026-08-18', due_time: '09:30' }, 1440) as Date;

    expect(picker.ymd(yesterday)).toBe('2026-08-17');
    expect(yesterday.getHours()).toBe(9);
    expect(yesterday.getMinutes()).toBe(30);
  });

  // ⚠️ AN UNDATED TASK HAS NO MOMENT TO BE EARLY TO, and neither has "no
  // reminder" — TaskReminder::triggerAt() answers null to both.
  it('has no moment at all without a date or an offset', () => {
    expect(loose.reminderMoment({ due_time: '09:30' }, 30)).toBe(null);
    expect(loose.reminderMoment({ due_date: '2026-08-18' }, null)).toBe(null);
    expect(picker.reminderMoment(null, 30)).toBe(null);
    expect(loose.reminderPast({ due_time: '09:30' }, 30, TODAY)).toBe(false);
    expect(loose.reminderPast({ due_date: '2026-08-18' }, null, TODAY)).toBe(false);
  });

  // ⚠️ AN ALL-DAY TASK IS REMINDED AT `tasks.reminder_all_day_hour`, whose
  // default is nine. TaskReminder::allDayTime() is the server half of this.
  it('measures a task with no clock from the all-day hour', () => {
    const at = loose.reminderMoment({ due_date: '2026-08-18' }, 0) as Date;

    expect(at.getHours()).toBe(picker.ALL_DAY_HOUR);
    expect(at.getMinutes()).toBe(0);
    // An instance that moves the hour moves the estimate with it.
    expect((loose.reminderMoment({ due_date: '2026-08-18' }, 0, 17) as Date).getHours()).toBe(17);
  });

  it('is past exactly when its moment is behind the clock', () => {
    const draft = { due_date: '2026-08-18', due_time: '09:30' };
    // 09:10 on the day it is due.
    const now = new Date(2026, 7, 18, 9, 10);

    expect(loose.reminderPast(draft, 1440, now), 'a day before').toBe(true);
    expect(loose.reminderPast(draft, 60, now), 'an hour before').toBe(true);
    expect(loose.reminderPast(draft, 30, now), 'half an hour before').toBe(true);
    expect(loose.reminderPast(draft, 5, now), 'five minutes before').toBe(false);
    expect(loose.reminderPast(draft, 0, now), 'on time').toBe(false);
  });

  it('is not yet past at the moment itself', () => {
    const draft = { due_date: '2026-08-18', due_time: '09:30' };

    expect(loose.reminderPast(draft, 0, new Date(2026, 7, 18, 9, 30, 0, 0))).toBe(false);
    expect(loose.reminderPast(draft, 0, new Date(2026, 7, 18, 9, 30, 0, 1))).toBe(true);
  });

  it('is ahead in everything about a task due next month', () => {
    const draft = { due_date: '2026-09-18', due_time: '09:30' };
    const now = new Date(2026, 7, 18, 9, 10);

    for (const offset of picker.REMINDER_OFFSETS) {
      expect(loose.reminderPast(draft, offset, now), String(offset)).toBe(false);
    }
  });

  // ⚠️ THE LIST NOW REACHES BACK FURTHER THAN A DAY, so "due tomorrow" is no
  // longer a date every offset is ahead of: a week's notice on it went by six
  // days ago. That is the greying doing its job — the row saves cleanly and
  // then never fires — and it is the case that would silently stop being tested
  // if the loop above kept a date only the short offsets clear.
  it("has already gone by for a week's notice on a task due tomorrow", () => {
    const draft = { due_date: '2026-08-19', due_time: '09:30' };
    const now = new Date(2026, 7, 18, 9, 10);

    expect(loose.reminderPast(draft, 10080, now), 'a week').toBe(true);
    expect(loose.reminderPast(draft, 2880, now), 'two days').toBe(true);
    // A day before is 09:30 today, twenty minutes from now: still to come.
    expect(loose.reminderPast(draft, 1440, now), 'a day').toBe(false);
  });

  // ⚠️ THE GREYING HAS TO USE THE INSTANCE'S HOUR, not the file's own 9. A task
  // with a date and no time is measured from that hour, and a picker estimating
  // it either offers a reminder that will never fire or greys one that would
  // have. The layout prints it; these pin both directions.
  it('measures an all-day task from the hour the page was given', async () => {
    const moved = await load({ TASKS_REMINDER_ALL_DAY_HOUR: 7 });
    const movedPast = moved.reminderPast as (draft: unknown, offset: unknown, now?: Date) => boolean;
    const draft = { due_date: '2026-08-18' };

    // 07:00 minus an hour is 06:00, so at 06:30 that reminder has gone by...
    expect(movedPast(draft, 60, new Date(2026, 7, 18, 6, 30))).toBe(true);

    // ⚠️ THE SEED COMES OFF BEFORE THE DEFAULT IS ASKED. One document, one
    // `window.TASKS_REMINDER_ALL_DAY_HOUR`, and the value is read at call time
    // rather than captured at load — so leaving 7 on the window would have the
    // default instance answer 7 as well, and this assertion would be comparing
    // an instance against itself.
    delete (window as unknown as Host).TASKS_REMINDER_ALL_DAY_HOUR;

    // ...while on the default 9 it would still be twenty minutes away.
    expect(loose.reminderPast(draft, 60, new Date(2026, 7, 18, 6, 30))).toBe(false);
  });

  it("keeps the file's own hour on a page that says nothing", async () => {
    expect(picker.configuredAllDayHour()).toBe(9);
    expect((await load({ TASKS_REMINDER_ALL_DAY_HOUR: 0 })).configuredAllDayHour()).toBe(0);
  });

  // ⚠️ AN EMPTY VALUE IS NOT MIDNIGHT — `Number(null)` and `Number('')` are
  // both 0, which would silently move every all-day estimate to 00:00. The same
  // distinction TaskSettings keeps on the server.
  it('falls a blank hour back rather than reading it as midnight', async () => {
    for (const blank of [null, undefined, '']) {
      const made = await load({ TASKS_REMINDER_ALL_DAY_HOUR: blank });

      expect(made.configuredAllDayHour(), String(blank)).toBe(9);
    }

    // And so does an hour no clock has.
    expect((await load({ TASKS_REMINDER_ALL_DAY_HOUR: 24 })).configuredAllDayHour()).toBe(9);
    expect((await load({ TASKS_REMINDER_ALL_DAY_HOUR: 'nine' })).configuredAllDayHour()).toBe(9);
  });
});

// ------------------------------------------------------------------ the chip

// ⚠️ THE DATE IS SAID THE WAY EVERY OTHER SCREEN SAYS IT, through TasksDueLabel
// — which is already the twin of App\Services\DueLabel. A third wording rule
// here would need a third PHP/JS pair to keep in step.
describe('the chip', () => {
  it('says the date the way the rest of the product says it', () => {
    expect(loose.chipSummary({ due_date: '2026-08-18' }, undefined, TODAY)).toBe('Today');
    expect(loose.chipSummary({ due_date: '2026-08-19' }, undefined, TODAY)).toBe('Tomorrow');
    expect(loose.chipSummary({ due_date: '2026-08-17' }, undefined, TODAY)).toBe('Yesterday');
    expect(loose.chipSummary({ due_date: '2026-08-20' }, undefined, TODAY)).toBe('Thursday');
    expect(loose.chipSummary({ due_date: '2026-11-03' }, undefined, TODAY)).toBe('3 Nov');
  });

  it('says so for a task with nothing on it', () => {
    expect(loose.chipSummary({}, undefined, TODAY)).toBe('No date');
    expect(picker.chipSummary(null, undefined, TODAY)).toBe('No date');
    // A length with no clock to hang it on is not a schedule.
    expect(loose.chipSummary({ duration_minutes: 60 }, undefined, TODAY)).toBe('No date');
  });

  it('joins a time to the date, and gives it an end from a length', () => {
    expect(loose.chipSummary({ due_date: '2026-08-18', due_time: '09:30' }, undefined, TODAY))
      .toBe('Today, 09:30');
    expect(loose.chipSummary(
      { due_date: '2026-08-18', due_time: '09:30', duration_minutes: 60 },
      undefined,
      TODAY
    )).toBe('Today, 09:30–10:30');
    expect(loose.chipSummary(
      { due_date: '2026-08-18', due_time: '23:00', duration_minutes: 60 },
      undefined,
      TODAY
    )).toBe('Today, 23:00–24:00');
  });

  it('makes a span of two different days', () => {
    expect(loose.chipSummary({ start_date: '2026-08-18', due_date: '2026-08-20' }, undefined, TODAY))
      .toBe('Today → Thursday');
    // The same day twice is one day.
    expect(loose.chipSummary({ start_date: '2026-08-18', due_date: '2026-08-18' }, undefined, TODAY))
      .toBe('Today');
    // A start with no deadline is still a date worth saying.
    expect(loose.chipSummary({ start_date: '2026-08-19' }, undefined, TODAY)).toBe('Tomorrow');
  });

  it('carries a repeating task’s rule in the chip', () => {
    expect(loose.chipSummary(
      { due_date: '2026-08-18', repeat: { frequency: 'daily', interval: 1 } },
      undefined,
      TODAY
    )).toBe('Today · Every day');
    // A rule with no date at all still says itself.
    expect(loose.chipSummary({ repeat: { frequency: 'daily', interval: 1 } }, undefined, TODAY))
      .toBe('Every day');
  });
});

// ---------------------------------------------- how a rule reaches the wire
//
// ⚠️ THESE TESTS MOVED HERE FROM tasks-board.test.mjs WITH THE FUNCTION.
// recurrencePayload() was task-drawer.js's while the drawer was its only
// caller; `schedule-cell.js` posted the same payload for a row that was not
// in the panel, before round 6 (2026-09-18) deleted the file, and every rule
// below is about the shape ruleOf() — in THIS
// file — produces, so this is where it belongs.

describe('how a rule reaches the wire', () => {
  it('turns a rule off with no frequency', () => {
    // The same control sets and clears it, so the endpoint takes the absence
    // rather than a flag of its own.
    expect(picker.recurrencePayload(null)).toEqual({ frequency: null });
    expect(picker.recurrencePayload({ frequency: '' })).toEqual({ frequency: null });
  });

  it('carries the weekdays as a string and the limit as a number', () => {
    // The shape TasksSchedulePicker.ruleOf() gives, which is what the panel
    // commits. `weekdays` is stored as "1,4" and RecurrenceRequest validates it
    // with /^[1-7](,[1-7])*$/ — an array reaches that rule as an array and 422s.
    expect(picker.recurrencePayload({
      frequency: 'weekly',
      interval: 2,
      weekdays: '1,3,5',
      mode: 'on_schedule',
      ends_on: '2026-12-31',
      max_occurrences: 10,
    })).toEqual({
      frequency: 'weekly',
      interval: 2,
      weekdays: '1,3,5',
      mode: 'on_schedule',
      ends_on: '2026-12-31',
      max_occurrences: 10,
    });
  });

  it('sends days nobody chose as null, not as an empty string', () => {
    // '' is not null and the regex refuses it, so "every day this frequency
    // lands on" has to be said as an absence.
    const weekly = loose.recurrencePayload({ frequency: 'weekly', weekdays: '' });

    expect(weekly.weekdays).toBe(null);
    expect(loose.recurrencePayload({ frequency: 'daily' }).weekdays).toBe(null);
  });

  it('sends no occurrence limit as null, never as zero', () => {
    // 0 would fail `min:1` on a field the reader believes they left blank.
    expect(loose.recurrencePayload({ frequency: 'daily' }).max_occurrences).toBe(null);
    expect(loose.recurrencePayload({ frequency: 'daily', max_occurrences: 0 }).max_occurrences).toBe(null);
    expect(loose.recurrencePayload({ frequency: 'daily', max_occurrences: '' }).max_occurrences).toBe(null);
  });

  it('corrects an emptied interval to one rather than sending zero', () => {
    // Number('') is 0, and a rule repeating every 0 weeks is one the server has
    // to correct.
    expect(loose.recurrencePayload({ frequency: 'weekly', interval: '' }).interval).toBe(1);
    expect(loose.recurrencePayload({ frequency: 'weekly', interval: 3 }).interval).toBe(3);
  });
});

// -------------------------------------------- where a borrowed panel is put
//
// The panel is hoisted to <body> and positioned `fixed` when a list row or a
// sub-task row borrows it (openAt()), so where it goes is arithmetic against
// the window rather than a stylesheet's `top: 100%`. Pure, and tested here for
// that reason: the caller measures, panelSpot() decides.

const VIEW = { width: 1280, height: 900 };

// A deadline cell: 100px wide, 24 tall. The panel: 320 × 490, its real size.
const CELL = { top: 300, bottom: 324, left: 500 };
const PANEL = { width: 320, height: 490 };

describe('where a borrowed panel is put', () => {
  it('opens below the control it belongs to', () => {
    const spot = picker.panelSpot(CELL, PANEL, VIEW);

    expect(spot.top).toBe(330);
    expect(spot.left).toBe(500);
  });

  it('opens above a control near the foot of the window', () => {
    // 700 + 6 + 490 is past the bottom, and there is room over it.
    const low = { top: 700, bottom: 724, left: 500 };

    expect(picker.panelSpot(low, PANEL, VIEW).top).toBe(700 - 490 - 6);
  });

  it('keeps a panel with no room on either side inside the window', () => {
    // Neither below (824 + 490 > 900) nor above (500 - 490 - 6 < 8) fits, and an
    // edge off screen is a panel with its OK button unreachable.
    const low = { top: 500, bottom: 824, left: 500 };
    const spot = picker.panelSpot(low, PANEL, VIEW);

    expect(spot.top).toBe(900 - 490 - 8);
  });

  it('starts a panel taller than the window at the top of it', () => {
    const spot = picker.panelSpot(CELL, { width: 320, height: 2000 }, VIEW);

    // The clamp would put it at -1108; the floor is what stops it.
    expect(spot.top).toBe(8);
  });

  it('pulls the panel back on screen from a cell at the right-hand edge', () => {
    const far = { top: 300, bottom: 324, left: 1200 };

    expect(picker.panelSpot(far, PANEL, VIEW).left).toBe(1280 - 320 - 8);
  });

  it('does not push the panel off the left edge from a cell against it', () => {
    const near = { top: 300, bottom: 324, left: -40 };

    expect(picker.panelSpot(near, PANEL, VIEW).left).toBe(8);
  });
});

// ------------------------------------------- what the old harness could not ask

/**
 * The 38 members of the pure half, spelt out.
 *
 * ⚠️ A COUNT PASSES WHILE TWO NAMES SWAP, which is `9a93d8d0`'s own reason for
 * writing a roster out. This is the list `web/seams.ts`'s `RawSchedulePicker`
 * is typed against, in the order the module publishes them.
 */
const PURE = [
  'DAY_MINUTES', 'SLOT_MINUTES', 'START_MINUTES', 'EVENING', 'ALL_DAY_HOUR',
  'configuredAllDayHour', 'REMINDER_OFFSETS', 'SCHEDULE_KEYS', 'ymd', 'shift',
  'isoWeekdayOf', 'weekdayList', 'weekdayCsv', 'monthGrid', 'timeSlots',
  'parseTypedTime', 'halfDayClock', 'clockFace', 'narrow', 'endFromDuration',
  'durationFromEnd', 'clampDuration', 'endSlots', 'focusCell', 'reminderMoment',
  'reminderPast', 'repeatChoiceOf', 'repeatRuleFor', 'repeatLabel', 'chipSummary',
  'schedulePayload', 'recurrencePayload', 'panelSpot', 'scheduleDirty',
  'recurrenceDirty', 'ruleOf', 'quickPick', 'weekdaysToggle',
];

/** The seven wire() hangs on past the DOM guard. */
const LIVE = ['mount', 'render', 'open', 'openAt', 'cancel', 'isOpen', 'closeInnerLayer'];

describe('window.TasksSchedulePicker', () => {
  it('is published whole, from module scope, by importing the module', async () => {
    vi.resetModules();

    const own = await import('../picker') as unknown as Record<string, unknown>;
    const published = (window as unknown as Host).TasksSchedulePicker as unknown as Record<string, unknown>;

    expect(published).toBeTypeOf('object');
    expect(Object.keys(published)).toEqual(PURE);

    // ⚠️ BY IDENTITY, NOT BY SHAPE. A second copy of `ymd` that answered the
    // same strings would pass a shape test and would be a second calculator,
    // which is the one thing §21.2 says there is not.
    for (const name of PURE) {
      expect(published[name], name).toBe(own[name]);
    }
  });

  /**
   * ⚠️ `narrow` IS ON THE LIST AND IT WAS A HOIST. In the script it was
   * declared 1,400 lines BELOW the object literal that published it, inside
   * the block the DOM guard returns from — reachable only because a `function`
   * declaration is hoisted to the top of the IIFE it is in. A module has no
   * such scope, so the port had to move it; this is what would notice if a
   * later change moved it back into wire() and left the literal naming it.
   */
  it('carries narrow(), which in the script was hoisted out of the live half', () => {
    expect(typeof picker.narrow).toBe('function');
    expect(picker.narrow(['09:00', '09:30', '21:00'], '9pm', false)).toEqual(['21:00']);
  });

  it('carries none of the seven live members on a document with no popover', () => {
    const published = picker as unknown as Record<string, unknown>;

    for (const name of LIVE) {
      expect(published[name], name).toBeUndefined();
    }
  });

  /**
   * ⚠️ AND ALL SEVEN ON A DOCUMENT THAT HAS ONE — which is a question the
   * `new Function` harness could not ask at all, because it had no DOM to put
   * a popover in. It matters more than it looks: `[data-schedule-pop]` is in
   * no Blade view in this repository today, so wire() has been returning at
   * its first statement everywhere, and nothing else in the suite executes a
   * line of it.
   */
  it('carries all seven on a document that does have one', async () => {
    document.body.innerHTML = '<div data-schedule-wrap><div data-schedule-pop hidden></div></div>';

    try {
      vi.resetModules();
      await import('../picker');

      const wired = (window as unknown as Host).TasksSchedulePicker as unknown as Record<string, unknown>;

      expect(Object.keys(wired)).toEqual([...PURE, ...LIVE]);

      const live = wired as unknown as {
        mount(options: null): unknown;
        isOpen(): boolean;
        closeInnerLayer(): boolean;
        openAt(options: null): boolean;
      };

      // Shut, because the popover is `hidden` — and nothing above the guard
      // touches that attribute.
      expect(live.isOpen()).toBe(false);
      // Nothing to unwind while nothing is open.
      expect(live.closeInnerLayer()).toBe(false);
      // A borrow with no anchor and no task is refused rather than throwing.
      expect(live.openAt(null)).toBe(false);
      // mount() hands back the same object, so a caller can chain into render().
      expect(live.mount(null)).toBe(wired);
      // And again, past its own `built` latch.
      expect(live.mount(null)).toBe(wired);
    } finally {
      document.body.innerHTML = '';
    }
  });

  // ⚠️ "PUBLISHES EVERY MEMBER ITS VANILLA READER TAKES OFF IT" RETIRED
  // HERE, ROUND 6 (2026-09-18), THE SAME WAY task-drawer.js's HALF OF THIS
  // TEST RETIRED IN ROUND 5 — AND FOR THE SAME REASON, RESTATED FOR THE
  // SECOND REMAINING READER RATHER THAN A NEW ONE. It scanned
  // `schedule-cell.js`'s text for `live.X` off its own `panel()` guard —
  // `openAt`, `recurrencePayload`, `schedulePayload` — because `dueLabel
  // .test.ts`'s plain regex-over-source couldn't be reused past a guard
  // function reading a LOCAL. `schedule-cell.js` is deleted; there is no text
  // left to scan, and — as the note that used to sit here already argued for
  // `task-drawer.js`'s seven — nothing is lost by dropping it: `openAt` is
  // CALLED, with its answer asserted, by "carries all seven on a document
  // that does have one" above — a behavioural check, not a text one — and
  // `recurrencePayload` and `schedulePayload` are BOTH pinned by reference
  // identity in "is published whole, from module scope, by importing the
  // module", which loops over the entire `PURE` roster including both.
  // `git show 39da4fac:resources/js/app/schedule-cell.js` has the file
  // verbatim, the last commit in which it stands.
});
