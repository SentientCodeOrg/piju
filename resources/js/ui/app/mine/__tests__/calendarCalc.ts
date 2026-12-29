/**
 * A `MineCalendarCalc` for the suites in this directory — a test double, not
 * a second implementation of the real one (`MineCalendarGrid.tsx`'s own top
 * docblock: a real implementation belongs in Tier B, wherever `CalendarHost
 * .tsx` builds it). Deterministic, `new Date` confined to this file, which
 * `TierAStaysPortableTest` skips outright (`/__tests__/` is excluded from its
 * scan) the same way `resources/js/ui/app/schedule/__tests__/calc.ts` is.
 */

import type { MineCalendarCalc } from '../MineCalendarGrid';

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function toYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYmd(value: string): Date | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (parts === null) return null;

  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));

  return date.getMonth() === Number(parts[2]) - 1 ? date : null;
}

export function fakeCalendarCalc(): MineCalendarCalc {
  return {
    daysBetween(start, end) {
      const from = parseYmd(start);
      const to = parseYmd(end);

      if (from === null || to === null || to.getTime() < from.getTime()) return [];

      const out: string[] = [];
      const cursor = new Date(from.getTime());

      while (cursor.getTime() <= to.getTime()) {
        out.push(toYmd(cursor));
        cursor.setDate(cursor.getDate() + 1);
      }

      return out;
    },

    isoWeekdayOf(ymd) {
      const date = parseYmd(ymd);

      return date === null ? null : ((date.getDay() + 6) % 7) + 1;
    },

    shiftYmd(from, days) {
      const date = parseYmd(from);

      if (date === null) return null;

      const moved = new Date(date.getTime());

      moved.setDate(moved.getDate() + days);

      return toYmd(moved);
    },

    dayOfMonth(ymd) {
      return Number(ymd.slice(8, 10));
    },

    monthOf(ymd) {
      return ymd.slice(0, 7);
    },

    weekdayShort(iso) {
      return WEEKDAY_SHORT[iso - 1] ?? '';
    },
  };
}
