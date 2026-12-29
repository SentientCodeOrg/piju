/**
 * `ScheduleCalendar` on a touch renderer: the half of it that is web-only.
 *
 * ⚠️ THE REST OF THIS COMPONENT IS TESTED FROM THE WEB, at
 * `resources/js/ui/app/schedule/__tests__/ScheduleCalendar.test.tsx` (which
 * drives it through the re-export at its old path) and from the phone, at
 * `apps/mobile/src/ui/__tests__/WhenSheet.test.tsx`. Neither can see this:
 * both run the WEB primitives, so `Platform.OS` is `'web'` in both and the
 * keyboard is always attached. Batch 3's adversarial review named that gap.
 *
 * ⚠️ WHAT IS UNDER TEST IS AN ABSENCE. `primitives.native.tsx` warns once per
 * run for a `Pressable` handed an `onKeyDown` it cannot honour, and this grid
 * has 42 of them — so the component asks `Platform.OS` before offering one.
 * A gate with no test is a gate somebody deletes while tidying.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const renderer = vi.hoisted(() => ({ os: 'web' as 'web' | 'ios' }));

// ⚠️ A GETTER, NOT A VALUE. The factory runs once, on the first import of
// this module — a plain `OS: renderer.os` would freeze whichever renderer the
// first test asked for and the second would assert nothing.
vi.mock('../platform', async (original) => ({
  ...(await original<typeof import('../platform')>()),
  Platform: {
    get OS() {
      return renderer.os;
    },
    select: <T,>(choices: { web?: T; default?: T }) => choices.web ?? choices.default,
  },
}));

import { ScheduleCalendar, type ScheduleCalendarCalc } from '../components/app/schedule/ScheduleCalendar';

/** A Monday, and the month every assertion below is written against. */
const TODAY = '2026-09-07';

/**
 * Enough of a calculator to draw one month. Deterministic and tiny on purpose:
 * the real sums are `@piju/core/when/calendar`'s and are pinned in that
 * package's own suite — what these two tests watch is which props the
 * component hands the renderer.
 */
function calc(): ScheduleCalendarCalc {
  const at = (ymd: string): Date => {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd) as RegExpExecArray;

    return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  };
  const say = (date: Date): string =>
    `${date.getFullYear()}-${`0${date.getMonth() + 1}`.slice(-2)}-${`0${date.getDate()}`.slice(-2)}`;
  const walk = (from: Date, days: number): Date =>
    new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);

  return {
    monthGrid(year, month, todayYmd) {
      const first = new Date(year, month - 1, 1);
      const start = walk(first, -((first.getDay() + 6) % 7));

      return Array.from({ length: 42 }, (_, index) => {
        const day = walk(start, index);

        return {
          ymd: say(day),
          day: day.getDate(),
          inMonth: day.getMonth() === month - 1 && day.getFullYear() === year,
          isToday: say(day) === todayYmd,
        };
      });
    },
    focusCell(cells, wanted, here) {
      if (wanted !== null && cells.some((cell) => cell.ymd === wanted)) return wanted;

      const inMonth = cells.filter((cell) => cell.inMonth);

      if (here !== null && inMonth.some((cell) => cell.ymd === here)) return here;

      return inMonth.length > 0 ? inMonth[0].ymd : null;
    },
    monthAround(ymd) {
      const date = at(ymd ?? TODAY);

      return { year: date.getFullYear(), month: date.getMonth() + 1 };
    },
    stepMonth(year, month, by) {
      const moved = new Date(year, month - 1 + by, 1);

      return { year: moved.getFullYear(), month: moved.getMonth() + 1 };
    },
    shiftYmd: (from, days) => say(walk(at(from), days)),
    isoWeekdayOf: (ymd) => (ymd === null ? null : ((at(ymd).getDay() + 6) % 7) + 1),
    monthName: (year, month) => `${year}-${`0${month}`.slice(-2)}`,
    weekdayName: (iso) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][iso - 1],
  };
}

function draw(): void {
  render(
    <ScheduleCalendar
      which="due"
      calc={calc()}
      chosen={null}
      paired={null}
      today={TODAY}
      labels={{ previousMonth: 'Previous month', thisMonth: 'This month', nextMonth: 'Next month' }}
      glyphs={{ previousMonth: '<', thisMonth: 'o', nextMonth: '>' }}
      onPick={() => {}}
    />
  );
}

describe('ScheduleCalendar on a touch renderer', () => {
  it('offers the roving keyboard on the web', () => {
    renderer.os = 'web';
    draw();

    fireEvent.keyDown(screen.getByTestId('schedule-cal-due-day-2026-09-07'), { key: 'PageDown' });

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');
  });

  it('offers no keyboard where the renderer cannot honour one', () => {
    renderer.os = 'ios';
    draw();

    const cell = screen.getByTestId('schedule-cal-due-day-2026-09-07');

    fireEvent.keyDown(cell, { key: 'PageDown' });
    fireEvent.keyDown(cell, { key: 'ArrowRight' });

    // Neither the month nor the one tab stop moved, because no handler was
    // ever attached — and on a phone no warning was printed for 42 of them.
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-09');
    expect(cell.getAttribute('tabindex')).toBe('0');
  });
});
