// ⚠️ `process` IS DECLARED, NOT IMPORTED — the same rule `web/schedule/
// __tests__/picker.test.ts` states: this program's `types` is `vite/client`
// alone, `@types/node` is not a dependency, so the one property this file
// touches is named here.
//
// ⚠️ STATIC IMPORTS BELOW ARE SAFE HERE, UNLIKE THAT FILE'S. `../timeAmount`
// builds nothing date-dependent at module scope — `today`/`defaultDateFor`
// are plain function values until a test calls them — so it does not matter
// that ES module imports evaluate before this file's own top-level
// statements do; the zone only has to be set before a test BODY runs, and it
// is, by the time vitest gets there.
//
// ⚠️ PINNED BEFORE ANY DATE IS TOUCHED, EXACTLY AS `tests/js/tasks-time-
// amount.test.mjs` DID. The bug `today()` replaced only shows itself east of
// UTC, so a suite running in UTC would pass against the broken implementation
// and prove nothing. Europe/Rome is where two of the three instances run.
declare const process: { env: Record<string, string | undefined> };

process.env.TZ = 'Europe/Rome';

/**
 * Reading and writing an amount of time, the way a person types it.
 *
 * ⚠️ THIS REPLACES `tests/js/tasks-time-amount.test.mjs`, QUESTION FOR
 * QUESTION, plus the roster checks that harness could not ask. That file
 * built a fake `window` and ran `time-amount.js`'s IIFE inside `new
 * Function`, which is exactly the arrangement Phase 8 is retiring — every
 * `parse`/`format`/`today`/`defaultDateFor` assertion below is the same
 * assertion against the same anchors, importable and typechecked instead of
 * evaluated from a string.
 *
 * The two new ones are cross-module, the kind a fake `window` cannot ask:
 * that importing the module publishes the WHOLE global from module scope,
 * and that every member its window reader takes off that global — `web/menu/
 * row.ts` — is one of the published ones. `task-drawer.js` was the second such
 * reader and was inert everywhere in the product while still written as though
 * `TasksTimeAmount` might answer; round 5 deleted it (2026-09-18).
 */

// ⚠️ THE READER, AS TEXT. `web/menu/row.ts` is TypeScript, but it reads the
// module off `window` rather than importing it, so nothing in the program
// connects its expectation to what `../timeAmount` exports — which is what
// this scan is for. It was read this way originally so one loop could cover it
// and `resources/js/app/task-drawer.js` together, the latter being excluded
// from tsc outright (`allowJs: false`).
import rowSource from '../menu/row.ts?raw';

import { describe, expect, it } from 'vitest';

import { defaultDateFor, format, parse, today } from '../timeAmount';

import '../timeAmount';

import { withoutComments } from './sourceText';

describe('parse', () => {
  it('a bare number is minutes', () => {
    expect(parse('90')).toBe(90);
    expect(parse('45m')).toBe(45);
    expect(parse(' 30 ')).toBe(30);
  });

  it('hours and minutes, however they are spelled', () => {
    expect(parse('1h30')).toBe(90);
    expect(parse('1h 30m')).toBe(90);
    expect(parse('1:30')).toBe(90);
    expect(parse('2h')).toBe(120);
  });

  it('a decimal hour, with either separator', () => {
    // The decimal comma is how it is written on two of the three instances.
    expect(parse('1.5h')).toBe(90);
    expect(parse('1,5h')).toBe(90);
  });

  it('twenty minutes stays twenty minutes', () => {
    // The whole reason minutes are the wire unit. As decimal hours this is
    // 0.33, and three of those are 0.99 — not an hour.
    const twenty = parse('20');

    expect(twenty).not.toBeNull();
    expect((twenty as number) * 3).toBe(60);
    expect(format((twenty as number) * 3)).toBe('1h');
  });

  it('nonsense is null, never zero', () => {
    // ⚠️ Zero is a value the form would post. A typo silently becoming "no
    // time logged" is worse than a refusal the person can see.
    for (const bad of ['', '   ', 'soon', '-30', 'h', '1h2h', '1.5h30', 'abc90']) {
      expect(parse(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('zero minutes is not an entry', () => {
    expect(parse('0')).toBeNull();
    expect(parse('0h')).toBeNull();
    expect(parse('0:00')).toBeNull();
  });

  it('a fraction of a minute rounds to a whole one', () => {
    expect(parse('0.4'), 'rounds to nothing, so it is nothing').toBeNull();
    expect(parse('0.6')).toBe(1);
  });

  /**
   * ⚠️ F7 — THE CLOCK REGEX'S OWN BOUND, UNTESTED BEFORE THIS. `[0-5]?\d`
   * is what keeps `1:75` from being read as 75 minutes past the hour; a
   * regex widened to `(\d+)` (unbounded) would parse it as 135 minutes
   * instead of refusing it. Falling through to the `h`/bare-minutes regexes
   * does not rescue this string — a colon matches neither — so under the
   * correct regex the only possible answer is `null`.
   */
  it('a clock reading with minutes past 59 is refused, not read as extra hours', () => {
    expect(parse('1:75')).toBeNull();
    expect(parse('1:60')).toBeNull();
  });
});

describe('format', () => {
  it('formatting reads back the way people say it', () => {
    expect(format(45)).toBe('45m');
    expect(format(60)).toBe('1h');
    expect(format(90)).toBe('1h 30m');
    expect(format(0)).toBe('0m');
  });

  /**
   * ⚠️ F7 — `Number(minutes) || 0`, UNTESTED BEFORE THIS. `formatTimeAmount`
   * (`TaskTimeAmount.ts:31`) feeds `TaskDetailView`'s `TimeSection` straight
   * from this function, so an `undefined` reaching it is not hypothetical —
   * it is what an unset field looks like. A `??` slip here prints `NaNm`
   * instead of `0m`, on the task page rather than in a test.
   */
  it('a non-number is read as zero, not NaN', () => {
    expect(format(undefined as unknown as number)).toBe('0m');
    expect(format(null as unknown as number)).toBe('0m');
  });

  /**
   * ⚠️ `Math.max(0, …)`, ALSO UNTESTED BEFORE THIS. Nothing in the product is
   * meant to hand this a negative number, but the guard is there precisely
   * for the day something does, and no test could previously tell it apart
   * from a guard that had been deleted.
   */
  it('a negative amount floors at zero', () => {
    expect(format(-10)).toBe('0m');
  });

  it('parse and format round-trip through the spellings', () => {
    for (const [typed, minutes, shown] of [
      ['90', 90, '1h 30m'],
      ['1:05', 65, '1h 5m'],
      ['8h', 480, '8h'],
    ] as const) {
      expect(parse(typed)).toBe(minutes);
      expect(format(minutes)).toBe(shown);
    }
  });
});

describe('today', () => {
  it("is the reader's day, not UTC's", () => {
    // ⚠️ The bug this replaced: toISOString().slice(0, 10) is the UTC day, so
    // in Europe/Rome — where two of the three instances run — a drawer
    // opened at 00:30 defaulted the entry to YESTERDAY, and across a month
    // boundary to the previous reporting period.
    //
    // Constructed from local components so the assertion holds in whatever
    // timezone the suite runs in: the point is that today() agrees with the
    // browser's own calendar, not with UTC's.
    // 00:30 local on 15 August is 22:30 UTC on the 14th, so the ISO slice
    // this replaced answered "2026-08-14" — an entry filed against the
    // wrong day.
    const lateNight = new Date(2026, 7, 15, 0, 30, 0);

    expect(today(lateNight)).toBe('2026-08-15');
    expect(lateNight.toISOString().slice(0, 10), 'TZ pin is not taking effect').toBe('2026-08-14');

    // And the same slip across a month boundary puts the hours in the
    // previous reporting period, which is the version that reaches a grant
    // claim.
    const firstOfMonth = new Date(2026, 8, 1, 0, 30, 0);

    expect(today(firstOfMonth)).toBe('2026-09-01');
    expect(firstOfMonth.toISOString().slice(0, 10)).toBe('2026-08-31');

    const newYearsEve = new Date(2026, 11, 31, 23, 45, 0);

    expect(today(newYearsEve)).toBe('2026-12-31');
  });

  it('zero-pads a single-digit month and day', () => {
    expect(today(new Date(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05');
  });

  it('with no argument is a well-formed date', () => {
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('defaultDateFor', () => {
  it('opening a different task resets the log-time date', () => {
    // ⚠️ THE BUG: the drawer is one set of controls reused for every task, so
    // a date back-dated on task 7 stayed as the default when task 8 was
    // opened — and hours logged without a second look landed days late.
    const now = new Date(2026, 7, 20, 12, 0, 0);

    expect(defaultDateFor(8, '7', '2026-08-03', now)).toBe('2026-08-20');
  });

  it('re-rendering the SAME task keeps the date the reader chose', () => {
    // The opposite failure, and the reason this is not just "reset every
    // render": the drawer re-renders after every save while the reader is
    // still here.
    const now = new Date(2026, 7, 20, 12, 0, 0);

    expect(defaultDateFor(7, '7', '2026-08-03', now)).toBe('2026-08-03');
  });

  it('a field that has never been seeded gets today', () => {
    const now = new Date(2026, 7, 20, 12, 0, 0);

    expect(defaultDateFor(7, null, '', now)).toBe('2026-08-20');
    expect(defaultDateFor(7, undefined, '', now)).toBe('2026-08-20');
    // Seeded for this task but somehow empty — today, not an empty field.
    expect(defaultDateFor(7, '7', '', now)).toBe('2026-08-20');
  });

  it('the task id is compared as text, since an attribute is text', () => {
    const now = new Date(2026, 7, 20, 12, 0, 0);

    expect(defaultDateFor(7, '7', '2026-08-03', now)).toBe('2026-08-03');
    // ⚠️ `seededFor` IS TYPED `string | null | undefined` — every real caller
    // (`task-drawer.js`'s own `date.getAttribute('data-for-task')`) can only
    // ever hand it a DOM attribute's string or null. The vanilla function
    // coerces with `String(seededFor)` regardless, so this cast exercises
    // that coercion without widening the signature for a shape nothing
    // actually passes.
    expect(defaultDateFor('7', 7 as unknown as string, '2026-08-03', now)).toBe('2026-08-03');
  });
});

// ---------------------------------------------------------------------------
// window.TasksTimeAmount — none of this was askable of the old harness. It
// built its own `window` and read the object back off it, so "the module
// publishes what the readers take" was a thing the file asserted about
// itself. Here the readers are read as text and checked against what the
// module actually publishes.

const published = (window as unknown as { TasksTimeAmount: Record<string, unknown> }).TasksTimeAmount;

/**
 * The roster, stated. Four functions.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — `web/menu/row.ts` off the window, or
 * `web/app/task/TaskTimeAmount.ts` through an ordinary import — is entitled to
 * find.
 */
const ROSTER = ['parse', 'format', 'today', 'defaultDateFor'];

describe('window.TasksTimeAmount', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
    expect(published.parse).toBe(parse);
    expect(published.format).toBe(format);
    expect(published.today).toBe(today);
    expect(published.defaultDateFor).toBe(defaultDateFor);
  });

  it('publishes every member its one window reader takes off it', () => {
    const taken = new Set<string>();

    // ⚠️ TWO SPELLINGS OF ONE READ. `web/menu/row.ts` holds its window under a
    // `win` binding; a regex naming only `window.` would have dropped it from
    // this loop in silence, which is exactly the failure the premise below
    // is here to catch. Kept rather than narrowed to `win.` alone: the day a
    // second reader arrives it will spell it whichever way it likes.
    //
    // ⚠️ AND THE OTHER READER WAS `resources/js/app/task-drawer.js`, DELETED
    // IN ROUND 5 (2026-09-18). It was the ONLY window reader of `.today`
    // (`:8375`), `.format` (`:8429`, `:8443`, `:13178`) and `.defaultDateFor`
    // (`:8486`) — all past its own `if (!drawer) return` — so the premise
    // narrows to `parse`, which is what `web/menu/row.ts:6211` takes. The
    // other three are not unguarded: they are consumed live through ordinary
    // typechecked ES-module imports (`web/app/task/TaskTimeAmount.ts:31`'s
    // `formatTimeAmount`, see this file's own note above), a channel
    // TypeScript itself checks, which is why no window-text scan is needed
    // for them. The `ROSTER` check above still pins all four by reference.
    for (const source of [rowSource]) {
      for (const found of withoutComments(source).matchAll(/\b(?:window|win)\.TasksTimeAmount\.([A-Za-z_$][\w$]*)/g)) {
        taken.add(found[1]);
      }
    }

    // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
    // assert over an empty set and pass over a global that published
    // nothing.
    expect([...taken].sort()).toEqual(['parse']);

    for (const name of taken) {
      expect(Object.keys(published)).toContain(name);
    }
  });
});
