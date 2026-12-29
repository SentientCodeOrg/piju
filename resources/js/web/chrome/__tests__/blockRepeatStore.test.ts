/**
 * `blockRepeatStore.ts` — the pure half `resources/js/app/block-repeat.js`
 * exports above its own DOM guard (driven here the same way
 * `tests/js/tasks-block-repeat.test.mjs` drives the vanilla file), the
 * pending-question slot, and the `window.TasksBlockRepeat` shim's own
 * two-part publish. `BlockRepeatDialogHost.test.tsx` covers the React side;
 * this file is everything the store does on its own — `promptStore.test.ts`'s
 * own split, restated for this store.
 */

// @ts-expect-error - no Node types in this program's tsconfig, the same reason
// `eventDetailStore.test.ts` and `offline/__tests__/surfaces.test.tsx` carry
// this on their own `node:fs` imports; vite-node runs the file in real Node.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FREQUENCIES,
  MAX_INTERVAL,
  askBlockRepeat,
  cancelBlockRepeat,
  draftFrom,
  forgetPendingBlockRepeat,
  payloadOf,
  publishBlockRepeatAsk,
  publishBlockRepeatPure,
  readBlockRepeatAnswered,
  readPendingBlockRepeat,
  refusalOf,
  setBlockRepeatEnds,
  setBlockRepeatFrequency,
  setBlockRepeatInterval,
  submitBlockRepeat,
  subscribeBlockRepeat,
  toggleBlockRepeatWeekday,
  weekdayCsv,
  weekdayList,
  weekdayName,
  weekdaysToggle,
  ymd,
} from '../blockRepeatStore';

// The server's own regex, character for character —
// TaskTimeBlockRecurrenceService::assertWeekdays() — the same pin
// tests/js/tasks-block-repeat.test.mjs uses.
const SERVER_WEEKDAYS = /^[1-7](,[1-7])*$/;

beforeEach(() => {
  forgetPendingBlockRepeat();
  publishBlockRepeatAsk(false);
});

afterEach(() => {
  forgetPendingBlockRepeat();
  publishBlockRepeatAsk(false);
});

describe('the weekday set, in the one shape the endpoint accepts', () => {
  it('is sorted, deduplicated and comma separated', () => {
    expect(weekdayList('3,1,1,7')).toEqual([1, 3, 7]);
    expect(weekdayCsv('3,1,1,7')).toBe('1,3,7');
    expect(weekdayCsv('3,1,1,7')).toMatch(SERVER_WEEKDAYS);
  });

  it('drops rubbish rather than refusing it', () => {
    expect(weekdayList('0,8,x,,4')).toEqual([4]);
    expect(weekdayList(null)).toEqual([]);
    expect(weekdayList(undefined)).toEqual([]);
    expect(weekdayCsv('nonsense')).toBe('');
  });

  it('accepts an array and still leaves as a string', () => {
    expect(weekdayCsv([3, 1])).toBe('1,3');
    expect(typeof weekdayCsv([3, 1])).toBe('string');
  });

  it('toggling puts a day in and takes it out again', () => {
    expect(weekdaysToggle('1,3', 5)).toBe('1,3,5');
    expect(weekdaysToggle('1,3,5', 3)).toBe('1,5');
    expect(weekdaysToggle('', 2)).toBe('2');
    expect(weekdaysToggle('2', 2)).toBe('');
  });

  it('toggling a day that is not a day changes nothing', () => {
    expect(weekdaysToggle('1,3', 0)).toBe('1,3');
    expect(weekdaysToggle('1,3', 9)).toBe('1,3');
    expect(weekdaysToggle('1,3', 'x')).toBe('1,3');
  });

  // tests/js/tasks-block-repeat.test.mjs's own #8, carried across: every
  // INTERMEDIATE set along a run of toggles is one the server would accept,
  // not merely the final one.
  it('every toggled set, cumulatively, is one the server would accept', () => {
    let set = '';

    for (const day of [4, 1, 7, 4, 2]) {
      set = weekdaysToggle(set, day);

      if (set !== '') {
        expect(set).toMatch(SERVER_WEEKDAYS);
      }
    }
  });
});

describe('what the window opens on', () => {
  it('an unreadable rule opens the form on its defaults', () => {
    for (const raw of ['', '{', 'null', '[]', '"weekly"', undefined, null]) {
      const draft = draftFrom(raw as never);

      expect(draft.frequency).toBe('weekly');
      expect(draft.interval).toBe(1);
      expect(draft.weekdays).toBe('');
      expect(draft.ends_on).toBe('');
    }
  });

  it('the default is weekly with no day list, which is the block’s own day', () => {
    const draft = draftFrom(null);

    expect(draft.frequency).toBe('weekly');
    expect(draft.weekdays).toBe('');
  });

  it('a real rule is read back exactly as it was stored', () => {
    const draft = draftFrom('{"frequency":"weekly","interval":2,"weekdays":"1,3","ends_on":"2026-12-31"}');

    expect(draft).toEqual({ frequency: 'weekly', interval: 2, weekdays: '1,3', ends_on: '2026-12-31' });
  });

  it('an object is accepted as well as its JSON', () => {
    const draft = draftFrom({ frequency: 'daily', interval: 3, weekdays: '', ends_on: '' });

    expect(draft.frequency).toBe('daily');
    expect(draft.interval).toBe(3);
  });

  it('an unknown frequency falls back to the default', () => {
    expect(draftFrom('{"frequency":"fortnightly"}').frequency).toBe('weekly');
    expect(FREQUENCIES).toEqual(['daily', 'weekly', 'monthly', 'yearly']);
  });

  it('the interval is clamped to the same range the service clamps to', () => {
    expect(draftFrom('{"interval":4000}').interval).toBe(MAX_INTERVAL);
    expect(draftFrom('{"interval":0}').interval).toBe(1);
    expect(draftFrom('{"interval":-4}').interval).toBe(1);
    expect(draftFrom('{"interval":"7"}').interval).toBe(7);
    expect(draftFrom('{"interval":"lots"}').interval).toBe(1);
    expect(MAX_INTERVAL).toBe(365);
  });

  it('weekdays are dropped on any frequency that has no use for them', () => {
    for (const frequency of ['daily', 'monthly', 'yearly']) {
      expect(draftFrom(`{"frequency":"${frequency}","weekdays":"1,3"}`).weekdays).toBe('');
    }

    expect(draftFrom('{"frequency":"weekly","weekdays":"1,3"}').weekdays).toBe('1,3');
  });
});

describe('what gets posted', () => {
  it('always carries the four keys the endpoints read', () => {
    const payload = payloadOf({ frequency: 'daily', interval: 1, weekdays: '', ends_on: '' });

    expect(Object.keys(payload).sort()).toEqual(['ends_on', 'frequency', 'interval', 'weekdays']);
  });

  it('a weekly payload’s weekdays are always the server’s shape', () => {
    const payload = payloadOf({ frequency: 'weekly', interval: 1, weekdays: '5,1,1', ends_on: '' });

    expect(payload.weekdays).toBe('1,5');
    expect(payload.weekdays).toMatch(SERVER_WEEKDAYS);
  });
});

describe('the one refusal the window answers itself', () => {
  it('an end date that is not after today is refused before it is posted', () => {
    expect(refusalOf({ ends_on: '2026-09-08' }, '2026-09-07')).toBeNull();
    expect(refusalOf({ ends_on: '2026-09-07' }, '2026-09-07')).toBe('time_block_recur_err_ends_past');
    expect(refusalOf({ ends_on: '2026-01-01' }, '2026-09-07')).toBe('time_block_recur_err_ends_past');
  });

  it('no end date is not a refusal', () => {
    expect(refusalOf({ ends_on: '' }, '2026-09-07')).toBeNull();
    expect(refusalOf({}, '2026-09-07')).toBeNull();
    expect(refusalOf(null, '2026-09-07')).toBeNull();
  });

  // tests/js/tasks-block-repeat.test.mjs's own #21, carried across: a big
  // interval is legal (clamped by draftFrom, never refused here) and must not
  // be mistaken for the one refusal this window answers itself.
  it('a legal rule with no days and a big interval is not refused', () => {
    expect(refusalOf(draftFrom('{"frequency":"weekly","interval":52}'), '2026-09-07')).toBeNull();
  });
});

describe('today, read off the local calendar and not off UTC', () => {
  it('answers Y-m-d from the local fields', () => {
    expect(ymd(new Date(2026, 0, 1, 0, 10))).toBe('2026-01-01');
    expect(ymd(new Date(2026, 11, 31, 23, 50))).toBe('2026-12-31');
    expect(ymd(new Date(2026, 8, 7))).toBe('2026-09-07');
  });
});

describe('weekdayName', () => {
  it('is ISO day order off 5 January 1970, a Monday', () => {
    expect(weekdayName(1, 'en')).toMatch(/Mon/);
    expect(weekdayName(7, 'en')).toMatch(/Sun/);
  });

  // ⚠️ `'not-a-real-locale'` DOES NOT DRIVE THE CATCH — Node's own ICU
  // resolves an unrecognised-but-well-formed BCP 47 tag to a fallback locale
  // rather than throwing, so `toLocaleDateString('not-a-real-locale', …)`
  // answers `'Mon'` like `'en'` would and this file's `try/catch` (`:268-272`)
  // is never exercised. `'xx_YY'` (an underscore where BCP 47 wants a
  // hyphen) is genuinely MALFORMED and does throw a real `RangeError` —
  // confirmed with a throwaway `node -e` check against the installed
  // runtime before writing this, not assumed.
  it('falls back rather than throwing for a malformed language tag', () => {
    expect(() => weekdayName(1, 'xx_YY')).not.toThrow();
    expect(weekdayName(1, 'xx_YY')).toBe('1');
  });
});

// ⚠️ BOTH TIER B FILES, NOT `blockRepeatStore.ts` ALONE —
// `eventDetailStore.test.ts:143-153`'s own shape, restated: a guard scoped to
// one file lets a `window.confirm(...)` or a `fetch('/block-recurrences/…')`
// slip into `BlockRepeatDialogHost.tsx` without ever failing a test, which is
// exactly the class of hole `tests/js/tasks-block-repeat.test.mjs`'s own
// questions 23/24 closed by grepping the WHOLE vanilla file rather than one
// half of it.
describe('what the file promises the rest of the product', () => {
  for (const file of ['resources/js/web/chrome/blockRepeatStore.ts', 'resources/js/web/chrome/BlockRepeatDialogHost.tsx']) {
    const source = readFileSync(file, 'utf8');

    // ⚠️ NO BROWSER FALLBACK, unlike confirmStore.ts/promptStore.ts.
    // block-repeat.js's own reason: four fields is not a shape confirm()/
    // prompt() has, and inventing a rule from either would write a series
    // nobody described.
    it(`${file} never falls back to a browser dialog`, () => {
      expect(source).not.toMatch(/window\.confirm\(/);
      expect(source).not.toMatch(/window\.prompt\(/);
    });

    // ⚠️ IT POSTS NOTHING — BlockRepeatDialogHost.tsx resolves a payload and
    // web/menu/row.ts posts it, which keeps the two endpoints, the reload and
    // the CSRF-bearing transport in the one file that already owns every
    // other block write.
    it(`${file} writes nothing itself`, () => {
      expect(source).not.toMatch(/fetch\(/);
      expect(source).not.toMatch(/XMLHttpRequest/);
      expect(source).not.toMatch(/\/block-recurrences\//);
    });
  }
});

describe('the window.TasksBlockRepeat shim', () => {
  function shim(): { ask?: unknown } {
    return (window as unknown as { TasksBlockRepeat: { ask?: unknown } }).TasksBlockRepeat;
  }

  // ⚠️ THE PURE HALF IS PUBLISHED UNCONDITIONALLY — already there before any
  // test here runs, the same "module scope, not an effect" guarantee
  // promptStore.test.ts pins for its own shim.
  // ⚠️ ALL NINE, NOT THREE. `tsc` catches a dropped name because
  // `BlockRepeatWindowShim` types every one of them as required — but vitest
  // does not typecheck, so a name removed from the object literal in
  // `publishBlockRepeatPure()` fails ONLY `tsc` unless every one of these is
  // asserted here too.
  it('carries the seven pure functions at module scope, with no host and no ask', () => {
    const published = window as unknown as {
      TasksBlockRepeat: {
        FREQUENCIES: unknown;
        MAX_INTERVAL: unknown;
        weekdayList: unknown;
        weekdayCsv: unknown;
        weekdaysToggle: unknown;
        draftFrom: unknown;
        payloadOf: unknown;
        refusalOf: unknown;
        ymd: unknown;
      };
    };

    expect(published.TasksBlockRepeat).toBeTruthy();
    expect(published.TasksBlockRepeat.FREQUENCIES).toBe(FREQUENCIES);
    expect(published.TasksBlockRepeat.MAX_INTERVAL).toBe(MAX_INTERVAL);
    expect(published.TasksBlockRepeat.weekdayList).toBe(weekdayList);
    expect(published.TasksBlockRepeat.weekdayCsv).toBe(weekdayCsv);
    expect(published.TasksBlockRepeat.weekdaysToggle).toBe(weekdaysToggle);
    expect(published.TasksBlockRepeat.draftFrom).toBe(draftFrom);
    expect(published.TasksBlockRepeat.payloadOf).toBe(payloadOf);
    expect(published.TasksBlockRepeat.refusalOf).toBe(refusalOf);
    expect(published.TasksBlockRepeat.ymd).toBe(ymd);
  });

  // Mirrors tests/js/tasks-block-repeat.test.mjs: "ask is not exported
  // where the modal is not on the page" — the React reading of the same
  // guard, see blockRepeatStore.ts's own top docblock.
  it('ask is absent until a host with labels publishes it', () => {
    expect(shim().ask).toBeUndefined();

    publishBlockRepeatAsk(true);
    expect(shim().ask).toBe(askBlockRepeat);

    publishBlockRepeatAsk(false);
    expect(shim().ask).toBeUndefined();
  });

  // ⚠️ MERGED, NEVER REPLACED — `publishBlockRepeatPure()`'s own docblock:
  // `resources/js/app/block-repeat.js` publishes its OWN `ask` under its own
  // DOM guard, and a bare `window.TasksBlockRepeat = {…}` would throw that
  // away the instant this file's bundle loaded on the same page. Simulated
  // here by planting a marker where the vanilla's `ask` would sit and
  // re-running the publish — the only way to exercise it a second time,
  // since module scope runs it once, at import.
  it('publishBlockRepeatPure() merges onto whatever is already on window.TasksBlockRepeat', () => {
    const vanillaAsk = (): Promise<null> => Promise.resolve(null);
    const holder = window as unknown as { TasksBlockRepeat?: { ask?: unknown } };

    holder.TasksBlockRepeat = { ...holder.TasksBlockRepeat, ask: vanillaAsk };

    publishBlockRepeatPure();

    expect(holder.TasksBlockRepeat?.ask).toBe(vanillaAsk);
    expect(shim()).toBeTruthy();

    // `publishBlockRepeatAsk(false)` in `afterEach` only ever withdraws ITS
    // OWN `ask` (see this describe block's own next test) — this marker is
    // someone else's, so it is removed by hand rather than being left to
    // leak into whichever test runs next.
    delete holder.TasksBlockRepeat?.ask;
  });

  // ⚠️ AND `publishBlockRepeatAsk(false)` NEVER REMOVES SOMEONE ELSE'S `ask`
  // EITHER — the other half of the same fix. While the vanilla script still
  // loads, a host mounting with `labels={null}` must not withdraw the row the
  // vanilla is still legitimately offering.
  it('publishBlockRepeatAsk(false) only ever withdraws its OWN ask', () => {
    const vanillaAsk = (): Promise<null> => Promise.resolve(null);
    const holder = window as unknown as { TasksBlockRepeat: { ask?: unknown } };

    holder.TasksBlockRepeat.ask = vanillaAsk;

    publishBlockRepeatAsk(false);

    expect(shim().ask).toBe(vanillaAsk);

    // See the previous test's own note: not this module's to delete, so not
    // left behind for `afterEach` either.
    delete holder.TasksBlockRepeat.ask;
  });
});

describe('asking', () => {
  it('resolves the payload submitBlockRepeat is given', async () => {
    const answer = askBlockRepeat({ editing: false, rule: null });

    setBlockRepeatFrequency('daily');
    submitBlockRepeat();

    expect(await answer).toEqual({ frequency: 'daily', interval: 1, weekdays: '', ends_on: '' });
  });

  it('resolves null for a cancel', async () => {
    const answer = askBlockRepeat({ editing: false });

    cancelBlockRepeat();

    expect(await answer).toBeNull();
  });

  // ⚠️ REFUSED, NOT QUEUED — confirmStore.ts's own rule, restated.
  it('a second ask while one is open resolves null immediately, and does not touch the first', async () => {
    const first = askBlockRepeat({ editing: false, rule: '{"frequency":"daily"}' });
    const second = askBlockRepeat({ editing: true, rule: '{"frequency":"monthly"}' });

    expect(await second).toBeNull();
    expect(readPendingBlockRepeat()?.draft.frequency).toBe('daily');

    cancelBlockRepeat();
    expect(await first).toBeNull();
  });

  it('a second answer after the first neither throws nor changes the outcome', async () => {
    const answer = askBlockRepeat({ editing: false });

    expect(() => {
      cancelBlockRepeat();
      submitBlockRepeat();
    }).not.toThrow();

    expect(await answer).toBeNull();
  });

  it('editing carries through to the pending question', () => {
    askBlockRepeat({ editing: true, rule: null });

    expect(readPendingBlockRepeat()?.editing).toBe(true);
  });

  it('notifies subscribers on ask and on answer', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeBlockRepeat(listener);

    askBlockRepeat({ editing: false });
    expect(listener).toHaveBeenCalledTimes(1);

    cancelBlockRepeat();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });
});

describe('editing the draft', () => {
  beforeEach(() => {
    askBlockRepeat({ editing: false, rule: '{"frequency":"weekly","weekdays":"1,3"}' });
  });

  it('changing the frequency drops the weekday list off weekly, and keeps it on weekly', () => {
    setBlockRepeatFrequency('monthly');
    expect(readPendingBlockRepeat()?.draft.weekdays).toBe('');
    expect(readPendingBlockRepeat()?.draft.frequency).toBe('monthly');

    // Back to weekly does not resurrect what was dropped — block-repeat.js's
    // own "cleared on the way out, not remembered".
    setBlockRepeatFrequency('weekly');
    expect(readPendingBlockRepeat()?.draft.weekdays).toBe('');
  });

  it('an unknown frequency falls back to weekly', () => {
    setBlockRepeatFrequency('fortnightly');
    expect(readPendingBlockRepeat()?.draft.frequency).toBe('weekly');
  });

  it('the interval commits through draftFrom’s own clamp', () => {
    setBlockRepeatInterval('4000');
    expect(readPendingBlockRepeat()?.draft.interval).toBe(MAX_INTERVAL);

    setBlockRepeatInterval('0');
    expect(readPendingBlockRepeat()?.draft.interval).toBe(1);
  });

  it('toggling a weekday updates the draft’s CSV', () => {
    toggleBlockRepeatWeekday(5);
    expect(readPendingBlockRepeat()?.draft.weekdays).toBe('1,3,5');

    toggleBlockRepeatWeekday(3);
    expect(readPendingBlockRepeat()?.draft.weekdays).toBe('1,5');
  });

  it('each edit reassigns the pending reference, so a subscriber sees it', () => {
    const before = readPendingBlockRepeat();

    toggleBlockRepeatWeekday(5);

    expect(readPendingBlockRepeat()).not.toBe(before);
  });

  it('setting ends_on updates the draft and clears a standing refusal', () => {
    setBlockRepeatEnds('2020-01-01');
    submitBlockRepeat();
    expect(readPendingBlockRepeat()?.errorKey).toBe('time_block_recur_err_ends_past');

    setBlockRepeatEnds('2099-01-01');
    expect(readPendingBlockRepeat()?.errorKey).toBeNull();
    expect(readPendingBlockRepeat()?.draft.ends_on).toBe('2099-01-01');
  });

  it('editing does nothing when no question is open', () => {
    cancelBlockRepeat();

    expect(() => {
      setBlockRepeatFrequency('daily');
      setBlockRepeatInterval('9');
      toggleBlockRepeatWeekday(2);
      setBlockRepeatEnds('2099-01-01');
    }).not.toThrow();

    expect(readPendingBlockRepeat()).toBeNull();
  });
});

describe('submitBlockRepeat', () => {
  it('a refusal keeps the question open and sets errorKey', () => {
    askBlockRepeat({ editing: false });
    setBlockRepeatEnds('2020-01-01');
    submitBlockRepeat();

    expect(readPendingBlockRepeat()).not.toBeNull();
    expect(readPendingBlockRepeat()?.errorKey).toBe('time_block_recur_err_ends_past');
    expect(readBlockRepeatAnswered()).toBe(false);
  });

  it('a legal draft resolves and closes the question', async () => {
    const answer = askBlockRepeat({ editing: false });

    submitBlockRepeat();

    expect(await answer).toEqual({ frequency: 'weekly', interval: 1, weekdays: '', ends_on: '' });
    expect(readPendingBlockRepeat()).toBeNull();
  });
});
