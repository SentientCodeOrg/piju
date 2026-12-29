import { describe, expect, it } from 'vitest';

import { DayError, weekdayOf } from '../day';
import { focusCell, isoWeekdayOf, monthAround, monthGrid, shiftYmd, stepMonth } from '../calendar';

/**
 * ⚠️ THE NUMBERS ARE PINNED, NOT DERIVED. Every expectation below was computed
 * from `resources/js/web/schedule/picker.ts`'s own `monthGrid()` — the local-
 * `Date` implementation this module replaces for the React arm — so a grid
 * that came back off by one row, or a day short, fails here rather than being
 * re-derived by the same mistake that produced it. The one exception is the
 * out-of-range month below, where the two deliberately differ and no caller
 * can reach either; `../calendar.ts`'s own header says why.
 */
describe('monthGrid', () => {
  it('is 42 cells in six Monday-first rows, whichever month it is asked for', () => {
    const grid = monthGrid(2026, 9, null);

    expect(grid).toHaveLength(42);
    expect(grid[0].ymd).toBe('2026-08-31');
    expect(grid[0].day).toBe(31);
    expect(grid[0].inMonth).toBe(false);
    expect(grid[1].ymd).toBe('2026-09-01');
    expect(grid[1].day).toBe(1);
    expect(grid[1].inMonth).toBe(true);
    expect(grid[41].ymd).toBe('2026-10-11');
    expect(grid.filter((cell) => cell.inMonth)).toHaveLength(30);
  });

  it('keeps its height and its first Monday across February, a leap year and a year boundary', () => {
    expect(monthGrid(2026, 2, null)[0].ymd).toBe('2026-01-26');
    expect(monthGrid(2026, 2, null).filter((cell) => cell.inMonth)).toHaveLength(28);
    expect(monthGrid(2024, 2, null)[0].ymd).toBe('2024-01-29');
    expect(monthGrid(2024, 2, null).filter((cell) => cell.inMonth)).toHaveLength(29);
    expect(monthGrid(2027, 1, null)[0].ymd).toBe('2026-12-28');
    expect(monthGrid(2027, 1, null)[41].ymd).toBe('2027-02-07');

    for (const month of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      expect(monthGrid(2026, month, null)).toHaveLength(42);
    }
  });

  /** A month a caller stepped past December, handed straight back to the grid. */
  it('normalises a month outside 1-12 rather than drawing a broken year', () => {
    expect(monthGrid(2026, 13, null).find((cell) => cell.inMonth)?.ymd).toBe('2027-01-01');
    expect(monthGrid(2026, 13, null)).toEqual(monthGrid(2027, 1, null));
    expect(monthGrid(2026, 0, null).find((cell) => cell.inMonth)?.ymd).toBe('2025-12-01');
  });

  it('starts each of the three week starts on its own first day, always 42 cells — plan D6', () => {
    for (const firstDay of [1, 6, 7]) {
      const grid = monthGrid(2026, 9, null, firstDay);

      expect(grid).toHaveLength(42);
      expect(weekdayOf(grid[0].ymd)).toBe(firstDay);
      expect(grid.filter((cell) => cell.inMonth)).toHaveLength(30);
    }
  });

  it('defaults to Monday, reproducing every existing caller unchanged', () => {
    expect(monthGrid(2026, 9, null)).toEqual(monthGrid(2026, 9, null, 1));
  });

  it('marks exactly the cell that is today, and none when there is no today', () => {
    expect(monthGrid(2026, 9, '2026-09-07').filter((cell) => cell.isToday).map((cell) => cell.ymd))
      .toEqual(['2026-09-07']);
    expect(monthGrid(2026, 9, null).some((cell) => cell.isToday)).toBe(false);
    // Today off the edge of the month drawn is still drawn: the leading and
    // trailing cells are real days.
    expect(monthGrid(2026, 9, '2026-08-31').filter((cell) => cell.isToday)).toHaveLength(1);
    expect(monthGrid(2026, 9, '2026-11-01').some((cell) => cell.isToday)).toBe(false);
  });
});

describe('focusCell', () => {
  const grid = monthGrid(2026, 3, null);

  it('keeps the cell that had the tab stop when the grid still draws it', () => {
    expect(focusCell(grid, '2026-03-18', '2026-03-09')).toBe('2026-03-18');
    // A leading day of February IS in March's grid, and keeping it is the
    // rule that makes arrowing off the first row work.
    expect(focusCell(grid, '2026-02-23', '2026-03-09')).toBe('2026-02-23');
  });

  it('prefers today over the first cell, and NEVER a leading day of the month before', () => {
    expect(focusCell(grid, null, '2026-03-09')).toBe('2026-03-09');
    // ⚠️ The whole reason this function exists: `grid[0]` is 23 February.
    expect(focusCell(grid, null, null)).toBe('2026-03-01');
    expect(focusCell(grid, '2025-01-01', null)).toBe('2026-03-01');
    // Today outside the month drawn does not hold the tab stop.
    expect(focusCell(grid, null, '2026-02-23')).toBe('2026-03-01');
  });

  it('falls back to the first cell only when no cell is in the month, and to null on nothing', () => {
    expect(focusCell([{ ymd: '2026-03-01', inMonth: false }], null, null)).toBe('2026-03-01');
    expect(focusCell([], null, null)).toBeNull();
  });
});

describe('monthAround', () => {
  it('is the month of the date, or of today when there is none', () => {
    expect(monthAround('2026-03-15', '2026-09-07')).toEqual({ year: 2026, month: 3 });
    expect(monthAround(null, '2026-09-07')).toEqual({ year: 2026, month: 9 });
    expect(monthAround('not a date', '2026-09-07')).toEqual({ year: 2026, month: 9 });
    // `web/dueLabel.ts`'s parse() slices to ten characters; so does this.
    expect(monthAround('2026-03-15T09:30', '2026-09-07')).toEqual({ year: 2026, month: 3 });
    // and refuses a day that does not exist.
    expect(monthAround('2026-02-30', '2026-09-07')).toEqual({ year: 2026, month: 9 });
  });

  it('refuses a today that is not a day rather than answering some other month', () => {
    expect(() => monthAround(null, 'today')).toThrow(DayError);
  });
});

describe('stepMonth', () => {
  it('crosses both year boundaries, and stands still at zero', () => {
    expect(stepMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(stepMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(stepMonth(2026, 3, 0)).toEqual({ year: 2026, month: 3 });
    expect(stepMonth(2026, 1, -13)).toEqual({ year: 2024, month: 12 });
    expect(stepMonth(2026, 12, 13)).toEqual({ year: 2028, month: 1 });
  });
});

describe('shiftYmd', () => {
  it('walks a day off the end of its own month, and answers null for a non-date', () => {
    expect(shiftYmd('2026-03-31', 1)).toBe('2026-04-01');
    expect(shiftYmd('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftYmd('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftYmd('2026-03-08', 7)).toBe('2026-03-15');
    expect(shiftYmd('not a date', 1)).toBeNull();
    expect(shiftYmd(null, 1)).toBeNull();
  });
});

describe('isoWeekdayOf', () => {
  it('counts Monday as 1 and Sunday as 7', () => {
    expect(isoWeekdayOf('2026-09-07')).toBe(1);
    expect(isoWeekdayOf('2026-09-13')).toBe(7);
    expect(isoWeekdayOf('not a date')).toBeNull();
    expect(isoWeekdayOf(null)).toBeNull();
  });
});
