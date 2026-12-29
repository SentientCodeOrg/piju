import { describe, expect, it } from 'vitest';

import {
  DayError, addDays, compareDays, dayFrom, dayNumber, daysBetween, isDay,
  monthGrid, nextWeekday, weekStart, weekdayOf,
} from '../day';

describe('isDay', () => {
  it('takes Y-m-d and nothing else', () => {
    expect(isDay('2026-09-05')).toBe(true);
    expect(isDay('2026-9-5')).toBe(false);
    expect(isDay('2026-09-05T00:00:00+02:00')).toBe(false);
    expect(isDay('')).toBe(false);
    expect(isDay(20260905)).toBe(false);
    expect(isDay(null)).toBe(false);
  });

  it('refuses a date that matches the pattern and is not a date', () => {
    // `Date.UTC` rolls this forward to 2 March rather than refusing, which is
    // why the round trip is the check and the pattern is not.
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-13-01')).toBe(false);
    expect(isDay('2026-00-10')).toBe(false);
  });

  it('takes 29 February in a leap year and refuses it otherwise', () => {
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2026-02-29')).toBe(false);
  });
});

describe('dayNumber', () => {
  it('counts from the epoch', () => {
    expect(dayNumber('1970-01-01')).toBe(0);
    expect(dayNumber('1970-01-02')).toBe(1);
    expect(dayNumber('1969-12-31')).toBe(-1);
  });

  it('round-trips', () => {
    for (const day of ['2026-09-05', '2000-02-29', '1999-12-31', '2100-03-01']) {
      expect(dayFrom(dayNumber(day))).toBe(day);
    }
  });

  it('throws on anything that is not a day', () => {
    expect(() => dayNumber('not a day')).toThrow(DayError);
  });
});

describe('addDays', () => {
  it('crosses a month, a year and a leap day without help', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('crosses a DST boundary without losing a day', () => {
    // Europe/Rome springs forward on 2026-03-29. Arithmetic in local time
    // lands on the 28th twice; day numbers have no offset to lose.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
  });
});

describe('weekdayOf', () => {
  it('numbers Monday 1 through Sunday 7', () => {
    expect(weekdayOf('2026-09-07')).toBe(1);
    expect(weekdayOf('2026-09-05')).toBe(6);
    expect(weekdayOf('2026-09-06')).toBe(7);
    expect(weekdayOf('1970-01-01')).toBe(4);
  });
});

describe('weekStart', () => {
  it('is the Monday of that week, and is itself on a Monday', () => {
    expect(weekStart('2026-09-05')).toBe('2026-08-31');
    expect(weekStart('2026-09-06')).toBe('2026-08-31');
    expect(weekStart('2026-09-07')).toBe('2026-09-07');
  });

  it('starts on Sunday or Saturday when told to — plan D6', () => {
    // 2026-09-05 is a Saturday, 2026-09-06 a Sunday, 2026-09-07 a Monday.
    expect(weekStart('2026-09-05', 7)).toBe('2026-08-30'); // the Sunday before
    expect(weekStart('2026-09-06', 7)).toBe('2026-09-06'); // is itself a Sunday
    expect(weekStart('2026-09-05', 6)).toBe('2026-09-05'); // is itself a Saturday
    expect(weekStart('2026-09-06', 6)).toBe('2026-09-05'); // the Saturday before
  });
});

describe('nextWeekday', () => {
  it('is strictly after the day given', () => {
    // 5 September 2026 is a Saturday. The next Saturday is a week away, not
    // today — which is the whole reason this is strict.
    expect(nextWeekday('2026-09-05', 6)).toBe('2026-09-12');
    expect(nextWeekday('2026-09-05', 5)).toBe('2026-09-11');
    expect(nextWeekday('2026-09-05', 1)).toBe('2026-09-07');
    expect(nextWeekday('2026-09-06', 1)).toBe('2026-09-07');
  });
});

describe('monthGrid', () => {
  it('is six Monday-first rows that always start on a Monday', () => {
    const grid = monthGrid('2026-09-05');

    expect(grid).toHaveLength(42);
    expect(weekdayOf(grid[0].day)).toBe(1);
    expect(grid[0].day).toBe('2026-08-31');
    expect(grid[0].inMonth).toBe(false);
    expect(grid[1].day).toBe('2026-09-01');
    expect(grid[1].inMonth).toBe(true);
    expect(grid.filter((cell) => cell.inMonth)).toHaveLength(30);
  });

  it('never changes height, whichever month it is asked for', () => {
    for (const day of ['2026-02-01', '2028-02-01', '2026-11-15', '2027-05-31']) {
      expect(monthGrid(day)).toHaveLength(42);
    }
  });

  it('starts each of the three weeks on its own first day, all still 42 cells — plan D6', () => {
    for (const firstDay of [1, 6, 7]) {
      const grid = monthGrid('2026-09-05', firstDay);

      expect(grid).toHaveLength(42);
      expect(weekdayOf(grid[0].day)).toBe(firstDay);
    }
  });
});

describe('compareDays', () => {
  it('orders', () => {
    expect(compareDays('2026-09-05', '2026-09-06')).toBe(-1);
    expect(compareDays('2026-09-05', '2026-09-05')).toBe(0);
    expect(compareDays('2026-10-01', '2026-09-30')).toBe(1);
  });
});
