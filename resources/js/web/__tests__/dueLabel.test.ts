/**
 * The words a date is said in.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-due-label.test.mjs`, QUESTION FOR QUESTION,
 * plus the three that harness could not ask. That one built a fake `window`
 * and ran the IIFE inside `new Function`, which is exactly the arrangement
 * Phase 8 is retiring; every `classify`/`parse`/`label` assertion below is the
 * same assertion against the same 18 August 2026 anchor, so the two can be
 * read side by side in the diff that deleted it.
 *
 * The three that are new are all cross-module, and all of the kind a fake
 * `window` cannot ask: that importing the module publishes the WHOLE global
 * from module scope; that every member its readers take off that global is
 * one of the published ones (three of them when this was written; one now —
 * `web/schedule/picker.ts` alone, see the roster test's own note); and that
 * `WEEKDAY_DAYS` is still the number `App\Services\DueLabel` uses, read out
 * of the PHP rather than restated here.
 */

// ⚠️ THE READER, AS TEXT. `?raw` is `vite/client`'s own declaration, which is
// this program's only `types` entry — and while `web/schedule/picker.ts` is
// real TypeScript and could be a typed `import`, it is read as raw text here
// too, so the one loop below still finds every `window.TasksDueLabel.X` /
// `win.TasksDueLabel.X` the same way regardless of which reader it is
// scanning.
//
// ⚠️ `resources/js/app/date-field.js` WAS THE OTHER READER IN THAT LOOP, PAST
// TENSE. `resources/js/app` is excluded from tsc (`allowJs: false`), so
// reading it as a string used to be the only way a typechecked test could say
// anything about it at all — the same reason `DueLabel.php` below is read as
// text rather than parsed. Round 6 (2026-09-18) deleted the file outright: it
// bound `[data-date-open]` on the document with no view left rendering one,
// and its own `overdue()`/`labelFor()` had already been reproduced
// independently — `TaskSurface.tsx`'s `dueOverdueFor()`/`dueSaidFor()`
// (outside this unit's ownership), which cite `date-field.js`'s line numbers
// as history rather than as a live dependency. Nothing replaces it in the
// loop below: the premise it fed — that the roster this file publishes
// covers every member EITHER surviving reader takes off it — holds with one
// reader as certainly as it did with two, and `git show
// 39da4fac:resources/js/app/date-field.js` has the file verbatim, the last
// commit in which it stands.
//
// ⚠️ QUICK ADD USED TO BE A FOURTH READER, PAST TENSE. `web/quickAdd/box.ts`
// read `win.TasksDueLabel.label` as raw text, the same `win`-bound spelling
// the schedule picker uses. Round 4b-ii deleted that file; its replacement,
// `QuickAddHost.tsx`'s `datePill()`, calls `web/seams.ts`'s `dueLabel()` and
// reads `.label` off the LOCAL that returns — never `window.TasksDueLabel` as
// text — so nothing in `QuickAddHost.tsx` or `chrome/quickAddStore.ts` matches
// a scan of this kind and neither is imported below. That is the same door
// `web/app/mine/ListHost.tsx` already used for `TasksLinkTitle` before this
// port (see `linkTitle.test.ts`'s own note on why `ListHost.tsx` was never in
// ITS roster either). `seams.ts`'s hand-written `DueLabel` interface is what
// quick add's read is checked against now, and `seams.test.ts` — not this
// file — checks that interface against what `dueLabel.ts` actually publishes.
// See the roster test's own note on the one spelling difference that remains.
import schedulePickerSource from '../schedule/picker.ts?raw';
import dueLabelServiceSource from '../../../../app/Services/DueLabel.php?raw';

import { afterEach, describe, expect, it } from 'vitest';

import { WEEKDAY_DAYS, classify, label, parse } from '../dueLabel';

import '../dueLabel';

// 2026-08-18 is a Tuesday — the same day tests/Unit/Tasks/DueLabelTest.php
// anchors on, so the two sets of boundaries can be read side by side.
const TODAY = new Date(2026, 7, 18);

/** The page's language, which `locale()` reads at CALL time, not at load. */
function speaking(tag: string): void {
  document.documentElement.lang = tag;
}

afterEach(() => {
  speaking('en');
});

// ---------------------------------------------------------------------------
// classify() — the five answers, and they are the PHP's five.

// ⚠️ These five cases ARE tests/Unit/Tasks/DueLabelTest.php's boundary table.
// The drawer re-labels a date without a round trip, so the two implementations
// have to agree; when one moves, this is what fails.
describe('classify', () => {
  it('names the three days that have names of their own', () => {
    expect(classify('2026-08-18', TODAY).kind).toBe('today');
    expect(classify('2026-08-19', TODAY).kind).toBe('tomorrow');
    expect(classify('2026-08-17', TODAY).kind).toBe('yesterday');
  });

  it('calls two days out through six a weekday', () => {
    expect(classify('2026-08-20', TODAY).kind).toBe('weekday');
    expect(classify('2026-08-24', TODAY).kind).toBe('weekday');
  });

  it('calls the seventh day a date, because it is the same weekday as today', () => {
    expect(classify('2026-08-25', TODAY).kind).toBe('date');
  });

  it('names only the day before, going backwards', () => {
    expect(classify('2026-08-16', TODAY).kind).toBe('date');
  });

  it('carries the year of another year', () => {
    expect(classify('2027-01-05', TODAY).kind).toBe('date_with_year');
    expect(classify('2025-12-31', TODAY).kind).toBe('date_with_year');
  });

  it('calls nonsense no date at all', () => {
    for (const value of ['2026-13-01', '2026-08-45', 'tomorrow', '18/08/2026', '', null]) {
      expect(classify(value, TODAY).kind, String(value)).toBe('none');
    }
  });

  it('reads a timestamp as the day it starts on', () => {
    expect(classify('2026-08-19 17:30:00', TODAY).kind).toBe('tomorrow');
  });
});

// ---------------------------------------------------------------------------
// parse()

// ⚠️ The bug this pins: `new Date("2026-08-18")` is read as UTC MIDNIGHT, so
// east of UTC it lands on the 17th — and every task due today would have said
// "Yesterday" for every reader in Rome.
describe('parse', () => {
  it('reads a date string as a LOCAL day, not as UTC midnight', () => {
    const parsed = parse('2026-08-18');

    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(7);
    expect(parsed?.getDate()).toBe(18);
    expect(parsed?.getHours()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// label()

describe('label', () => {
  it('takes the named days from the translator it is given', () => {
    const t = (key: string, fallback: string): string => ({ when_today: 'Oggi' }[key] ?? fallback);

    expect(label('2026-08-18', t, TODAY)).toBe('Oggi');
  });

  // ⚠️ `null` IS WHAT THE OLD HARNESS PASSED, and `translate || …` cannot tell
  // it from the `undefined` the seam's type says; both are asserted rather than
  // one quietly replacing the other in the move.
  it('falls back to the English word, never the key, with no translator', () => {
    expect(label('2026-08-19', undefined, TODAY)).toBe('Tomorrow');
    expect(label('2026-08-19', null as unknown as undefined, TODAY)).toBe('Tomorrow');
  });

  it('names a weekday through Intl, in the page\'s language', () => {
    expect(label('2026-08-20', undefined, TODAY)).toBe('Thursday');

    speaking('it');

    expect(label('2026-08-20', undefined, TODAY)).toBe('giovedì');
  });

  // ⚠️ The order is fixed here, not left to Intl: asked for a day and a short
  // month together, en-US answers "Aug 27" while App\Services\DueLabel's
  // `j M` gives "27 Aug" in every language — and both labels appear on the same
  // screen, the list from the server and the drawer from the browser.
  it('says a date day-first, the way the PHP says it', () => {
    expect(label('2026-08-25', undefined, TODAY)).toBe('25 Aug');
    expect(label('2027-01-05', undefined, TODAY)).toBe('5 Jan 2027');
  });

  it('still takes the month name from the page\'s language', () => {
    speaking('it');

    expect(label('2026-08-25', undefined, TODAY)).toBe('25 ago');
  });

  it('says nothing when there is no date', () => {
    expect(label(null, undefined, TODAY)).toBe('');
    expect(label('', undefined, TODAY)).toBe('');
  });
});

// ---------------------------------------------------------------------------
// The global, and the four modules that come through it.
//
// ⚠️ NONE OF THIS WAS ASKABLE OF THE OLD HARNESS. It built its own `window`
// and read the object back off it, so "the module publishes what the readers
// take" was a thing the file asserted about itself. Here the readers are read
// as text and checked against what the module actually publishes.

const published = (window as unknown as { TasksDueLabel: Record<string, unknown> }).TasksDueLabel;

/**
 * The roster, stated. One constant and three functions.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find. It is also the list `seams.ts`'s own
 * `DueLabel` docblock names, and the one a props revision tried to add
 * `lateBy` to; `seams.test.ts` pins that refusal from the other side.
 */
const ROSTER = ['WEEKDAY_DAYS', 'parse', 'classify', 'label'];

describe('window.TasksDueLabel', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
    expect(published.WEEKDAY_DAYS).toBe(WEEKDAY_DAYS);
    expect(published.parse).toBe(parse);
    expect(published.classify).toBe(classify);
    expect(published.label).toBe(label);
  });

  it('publishes every member its one surviving reader takes off it', () => {
    const taken = new Set<string>();

    // ⚠️ `window.` OR `win.`, because `web/schedule/picker.ts` holds its
    // window under a `win` binding — the SSR guard its port needed — so a
    // regex naming only `window.` would have dropped it out of this loop in
    // silence, which is exactly the failure the premise below is here to
    // catch. `web/quickAdd/box.ts` used to be the other `win`-bound reader;
    // round 4b-ii deleted it, and its replacement reads through
    // `web/seams.ts`'s typed `dueLabel()` rather than the window as text (see
    // the import list above) — kept rather than narrowed back to `window.`
    // alone, because the schedule picker still needs it.
    //
    // ⚠️ AND THIS LOOP HAD TWO MORE READERS IN IT, ONCE. `resources/js/app/
    // task-drawer.js` (`.label` at `:6385` and nothing else, a strict subset
    // of what the picker alone still supplies) was the third, until round 5
    // (2026-09-18) deleted it. `resources/js/app/date-field.js` was the
    // second — `.label` at its own `labelFor()` and `.parse` at `overdue()`,
    // this file's other docblock has the citations — until round 6
    // (2026-09-18) deleted it too, the same way and for the same kind of
    // reason: a selector nothing rendered any more. Both deletions left the
    // premise's answer exactly as it was, which is why the expectation under
    // it is unchanged rather than shortened a second time.
    for (const source of [schedulePickerSource]) {
      for (const found of source.matchAll(/\b(?:window|win)\.TasksDueLabel\.([A-Za-z_$][\w$]*)/g)) {
        taken.add(found[1]);
      }
    }

    // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
    // assert over an empty set and pass over a global that published nothing.
    expect([...taken].sort()).toEqual(['label', 'parse']);

    for (const name of taken) {
      expect(Object.keys(published)).toContain(name);
    }
  });
});

// ⚠️ READ OUT OF THE PHP, NOT RESTATED. The boundary this constant sets is the
// one thing in this file that is a NUMBER rather than a sentence, and the two
// implementations sit on the same screen — the list's label from the server,
// the drawer's from here. `DueLabelTest.php` asserts the table on its side and
// this file asserts it on ours; nothing compared the two until this line.
it('keeps WEEKDAY_DAYS at the number App\\Services\\DueLabel uses', () => {
  const found = /public const WEEKDAY_DAYS = (\d+);/.exec(dueLabelServiceSource);

  expect(found, 'App\\Services\\DueLabel::WEEKDAY_DAYS has moved or been renamed').not.toBeNull();
  expect(WEEKDAY_DAYS).toBe(Number(found?.[1]));
});
