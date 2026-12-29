/**
 * `spanRules.ts` — the span arithmetic `/mine`'s calendar engine and its Gantt
 * now share, and the day counter `criticalPath.ts` borrows from it.
 *
 * ⚠️ THIS FILE IS NOT A COPY OF `spanDrag.test.tsx`'s pure-function block, and
 * it is not a replacement for it. That one asserts the bindings `spanDrag.ts`
 * exports — which, since the extraction, is what it re-exports from here — so
 * it proves the calendar's engine still sees what it always saw. This one
 * belongs to the Tier A module itself: the two functions that were private
 * until the Gantt needed one, the date boundaries neither engine's tests go
 * near, and the agreement with `App\Services\CriticalPath`'s own `day()`
 * recorded in `tests/fixtures/gantt-layout-cases.json`.
 *
 * ⚠️ AND THE FIXTURE RECORDS ONE DELIBERATE DISAGREEMENT. `gmmktime()` and
 * `Date.UTC()` read a four-digit year under 101 as different centuries; no
 * date input or `date` column in this product can produce one, and fixing it
 * would change `spanDrag.ts`'s behaviour, which the extraction that made this
 * module was required not to touch. So it is pinned as a disagreement rather
 * than left to be rediscovered — a change to either side lands here.
 *
 * @see resources/js/ui/app/mine/spanRules.ts
 * @see resources/js/web/app/mine/__tests__/spanDrag.test.tsx — the other half
 */

import { describe, expect, it } from 'vitest';

import fixtureText from '../../../../../tests/fixtures/gantt-layout-cases.json?raw';
import {
  mineSpanChanges,
  mineSpanDayNumber,
  mineSpanDayString,
  mineSpanDaysBetween,
  mineSpanFor,
  mineSpanKeyed,
  mineSpanPayloadFor,
  mineSpanResized,
  mineSpanShifted,
} from '../../../components/app/mine/spanRules';

interface Fixture {
  read_by: string[];
  day_numbers: {
    agree: Record<string, number | null>;
    disagree: Record<string, number>;
  };
}

const fixture = JSON.parse(fixtureText) as Fixture;

describe('mineSpanDayNumber() agrees with the PHP that computes the critical path', () => {
  it('is read by the fixture that records the agreement', () => {
    expect(fixture.read_by).toContain('packages/ui/__tests__/app/mine/spanRules.test.ts');
    expect(Object.keys(fixture.day_numbers.agree).length).toBeGreaterThanOrEqual(20);
  });

  for (const [iso, expected] of Object.entries(fixture.day_numbers.agree)) {
    it(`reads ${JSON.stringify(iso)} as ${String(expected)}, the same day CriticalPath::day() reads`, () => {
      expect(mineSpanDayNumber(iso)).toBe(expected);
    });
  }

  /**
   * ⚠️ ASSERTED AS A DISAGREEMENT, ON PURPOSE. These are the only inputs
   * measured to differ, and pinning them means a "fix" on either side shows
   * up here instead of in a chart six months from now. See this file's own
   * docblock and the fixture's `disagree_why`.
   */
  for (const [iso, php] of Object.entries(fixture.day_numbers.disagree)) {
    it(`reads ${JSON.stringify(iso)} as a different century from the PHP, which is recorded, not fixed`, () => {
      expect(mineSpanDayNumber(iso)).not.toBe(php);
      expect(mineSpanDayNumber(iso)).toBeTypeOf('number');
    });
  }
});

describe('mineSpanDayNumber() and mineSpanDayString()', () => {
  it('count days from the epoch, in UTC, and read back the day they were given', () => {
    expect(mineSpanDayNumber('1970-01-01')).toBe(0);
    expect(mineSpanDayString(0)).toBe('1970-01-01');
    expect(mineSpanDayString(-1)).toBe('1969-12-31');
    expect(mineSpanDayString(mineSpanDayNumber('2026-09-11') as number)).toBe('2026-09-11');
    expect(mineSpanDayString(mineSpanDayNumber('2024-02-29') as number)).toBe('2024-02-29');
  });

  it('refuses anything that is not exactly Y-m-d', () => {
    expect(mineSpanDayNumber('2026-9-1')).toBeNull();
    expect(mineSpanDayNumber('2026-09-01T00:00:00')).toBeNull();
    expect(mineSpanDayNumber('')).toBeNull();
    expect(mineSpanDayNumber('not-a-date')).toBeNull();
  });
});

describe('mineSpanDaysBetween()', () => {
  it('is negative when the second date is earlier, and crosses a month and a year', () => {
    expect(mineSpanDaysBetween('2026-09-10', '2026-09-12')).toBe(2);
    expect(mineSpanDaysBetween('2026-09-12', '2026-09-10')).toBe(-2);
    expect(mineSpanDaysBetween('2026-08-30', '2026-09-02')).toBe(3);
    expect(mineSpanDaysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(mineSpanDaysBetween('2026-09-10', '2026-09-10')).toBe(0);
  });

  it('is null when either end is not a date', () => {
    expect(mineSpanDaysBetween('2026-09-10', 'later')).toBeNull();
    expect(mineSpanDaysBetween('', '2026-09-10')).toBeNull();
  });
});

describe('mineSpanShifted() — the length is the point', () => {
  it('moves BOTH dates by the same amount', () => {
    expect(mineSpanShifted('2026-09-10', '2026-09-12', 3)).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });
    expect(mineSpanShifted('2026-09-10', '2026-09-12', -10)).toEqual({ startDate: '2026-08-31', dueDate: '2026-09-02' });
    expect(mineSpanShifted('2026-02-27', '2026-03-01', 1)).toEqual({ startDate: '2026-02-28', dueDate: '2026-03-02' });
  });

  it('keeps a zero-length span zero-length', () => {
    expect(mineSpanShifted('2026-09-10', '2026-09-10', 5)).toEqual({ startDate: '2026-09-15', dueDate: '2026-09-15' });
  });

  it('refuses a null or non-finite day count, and a date that is not one', () => {
    expect(mineSpanShifted('2026-09-10', '2026-09-12', null)).toBeNull();
    expect(mineSpanShifted('2026-09-10', '2026-09-12', Number.NaN)).toBeNull();
    expect(mineSpanShifted('2026-09-10', '2026-09-12', Number.POSITIVE_INFINITY)).toBeNull();
    expect(mineSpanShifted('nope', '2026-09-12', 1)).toBeNull();
  });
});

describe('mineSpanResized() — clamped at the other end, never crossed', () => {
  it('makes a one-day bar rather than failing when a start is dragged past its due date', () => {
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'start', '2026-09-20')).toEqual({
      startDate: '2026-09-12',
      dueDate: '2026-09-12',
    });
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'start', '2026-09-08')).toEqual({
      startDate: '2026-09-08',
      dueDate: '2026-09-12',
    });
  });

  it('does the same at the due end, against the start', () => {
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'end', '2026-09-01')).toEqual({
      startDate: '2026-09-10',
      dueDate: '2026-09-10',
    });
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'end', '2026-09-20')).toEqual({
      startDate: '2026-09-10',
      dueDate: '2026-09-20',
    });
  });

  it('leaves the untouched end byte-for-byte as it was given it', () => {
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'start', '2026-09-09')?.dueDate).toBe('2026-09-12');
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'end', '2026-09-15')?.startDate).toBe('2026-09-10');
  });

  it('refuses a day that is not a date', () => {
    expect(mineSpanResized('2026-09-10', '2026-09-12', 'end', 'Friday')).toBeNull();
  });
});

describe('mineSpanChanges()', () => {
  it('is false for a drag that lands where it began, which is a click', () => {
    expect(mineSpanChanges({ startDate: '2026-09-10', dueDate: '2026-09-12' }, '2026-09-10', '2026-09-12')).toBe(false);
    expect(mineSpanChanges(null, '2026-09-10', '2026-09-12')).toBe(false);
  });

  it('is true when either end moved', () => {
    expect(mineSpanChanges({ startDate: '2026-09-11', dueDate: '2026-09-12' }, '2026-09-10', '2026-09-12')).toBe(true);
    expect(mineSpanChanges({ startDate: '2026-09-10', dueDate: '2026-09-13' }, '2026-09-10', '2026-09-12')).toBe(true);
  });
});

describe('mineSpanFor() and mineSpanPayloadFor()', () => {
  const held = { moved: true, day: '2026-09-14', fromDay: '2026-09-11', edge: null, start: '2026-09-10', due: '2026-09-12' } as const;

  it('shifts the whole span when no grip is held, and resizes one end when one is', () => {
    expect(mineSpanFor(held)).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });
    expect(mineSpanFor({ ...held, edge: 'end' })).toEqual({ startDate: '2026-09-10', dueDate: '2026-09-14' });
    expect(mineSpanFor({ ...held, edge: 'start' })).toEqual({ startDate: '2026-09-12', dueDate: '2026-09-12' });
  });

  it('answers nothing when the gesture is over no day at all', () => {
    expect(mineSpanFor({ ...held, day: null })).toBeNull();
    expect(mineSpanPayloadFor({ ...held, day: null })).toBeNull();
  });

  /**
   * The one thing `mineSpanPayloadFor()` adds over `mineSpanFor()`, and the
   * reason the two are separate: the live preview wants the span whether it
   * changed or not, and the write wants it only if it did.
   */
  it('writes nothing for a gesture that never moved, or that landed where it began', () => {
    expect(mineSpanPayloadFor({ ...held, moved: false })).toBeNull();
    expect(mineSpanPayloadFor({ ...held, day: '2026-09-11' })).toBeNull();
    expect(mineSpanFor({ ...held, day: '2026-09-11' })).toEqual({ startDate: '2026-09-10', dueDate: '2026-09-12' });
    expect(mineSpanPayloadFor(held)).toEqual({ startDate: '2026-09-13', dueDate: '2026-09-15' });
  });
});

describe('mineSpanKeyed() — modifiers, never a bare arrow', () => {
  const keys = (key: string, shiftKey: boolean, altKey: boolean) => mineSpanKeyed({ key, shiftKey, altKey }, '2026-09-10', '2026-09-12');

  it('moves the whole bar on Shift and keeps its length', () => {
    expect(keys('ArrowRight', true, false)).toEqual({ startDate: '2026-09-11', dueDate: '2026-09-13' });
    expect(keys('ArrowLeft', true, false)).toEqual({ startDate: '2026-09-09', dueDate: '2026-09-11' });
  });

  it('resizes the due end on Alt, which is how long the work takes', () => {
    expect(keys('ArrowRight', false, true)).toEqual({ startDate: '2026-09-10', dueDate: '2026-09-13' });
    expect(keys('ArrowLeft', false, true)).toEqual({ startDate: '2026-09-10', dueDate: '2026-09-11' });
  });

  it('clamps an Alt-shrink at the start rather than crossing it', () => {
    expect(mineSpanKeyed({ key: 'ArrowLeft', shiftKey: false, altKey: true }, '2026-09-10', '2026-09-10')).toEqual({
      startDate: '2026-09-10',
      dueDate: '2026-09-10',
    });
  });

  it('leaves a bare arrow alone so the grid still scrolls on one, and refuses both modifiers at once', () => {
    expect(keys('ArrowRight', false, false)).toBeNull();
    expect(keys('ArrowLeft', false, false)).toBeNull();
    expect(keys('ArrowRight', true, true)).toBeNull();
  });

  it('ignores every key but the two horizontal arrows', () => {
    expect(keys('ArrowUp', true, false)).toBeNull();
    expect(keys('ArrowDown', false, true)).toBeNull();
    expect(keys('Enter', true, false)).toBeNull();
    expect(keys(' ', true, false)).toBeNull();
  });
});
