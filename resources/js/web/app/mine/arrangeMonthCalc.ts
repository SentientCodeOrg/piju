/**
 * The Arrange panel's own mini month (calendar-scroll plan, decision E, step
 * 4) — a `ScheduleCalendarCalc` built from `@piju/core/when/calendar`'s six
 * portable sums, plus the reader's own language for the two labels that are
 * not maths (`scheduleLabels()`, the exact bundle `SchedulePickerHost.tsx`'s
 * own `buildCalc()` reads for the identical pair). Shared by `CalendarHost
 * .tsx` and `AgendaHost.tsx` — the same reason `useMineArrangeOpen.ts` is one
 * file rather than two byte-identical copies.
 *
 * ⚠️ NOT `SchedulePickerHost.tsx`'s OWN `buildCalc()` — that one is built
 * around a `SchedulePickerSeam` (repeat rules, reminders, typed-time parsing)
 * neither host here carries or needs for a plain "pick a day, visit its
 * month" control.
 */

import { focusCell, isoWeekdayOf, monthAround, monthGrid, shiftYmd, stepMonth } from '@piju/core/when/calendar';
import type { ScheduleCalendarCalc } from '@piju/ui/components/app/schedule/ScheduleCalendar';
import { scheduleLabels } from '@piju/ui/schedule-labels';

/** `document.documentElement.lang`, the same fallback `SchedulePickerHost.tsx`'s own `locale()` uses. */
function documentLocale(): string {
  const tag = typeof document === 'undefined' ? '' : (document.documentElement?.lang ?? '');

  return tag === '' ? 'en' : tag;
}

/** @param todayYmd The reader's own `Y-m-d` — `readerNow`, never the browser's clock. */
export function buildArrangeMonthCalc(firstDay: number, todayYmd: string): ScheduleCalendarCalc {
  const words = scheduleLabels(documentLocale());

  return {
    monthGrid: (year, month, forToday) => monthGrid(year, month, forToday, firstDay),
    focusCell,
    monthAround: (ymd) => monthAround(ymd, todayYmd),
    stepMonth,
    shiftYmd,
    isoWeekdayOf,
    monthName: words.monthName,
    weekdayName: words.weekdayName,
  };
}

/** The nav row's three labels, off the same locale-keyed bundle. */
export function arrangeMonthLabels(): { previousMonth: string; thisMonth: string; nextMonth: string } {
  const words = scheduleLabels(documentLocale());

  return { previousMonth: words.previousMonth, thisMonth: words.thisMonth, nextMonth: words.nextMonth };
}
