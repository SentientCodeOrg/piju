/**
 * plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6: the desktop's
 * own calendar window/range/year math follows the reader's first day of the
 * week — Monday still the default (every existing caller's output is
 * unchanged), Sunday and Saturday newly reachable through the `first` argument.
 */
import { describe, expect, it } from 'vitest';
import { calendarRange, calendarStep, calendarSwitchTo, calendarWindowAt, buildYear, calendarLabel, CALENDAR_MODES } from '../mineCalendarPlan';

// 2026-09-16 is a Wednesday.
const WED = '2026-09-16';

describe('calendarWindowAt — week mode follows the reader\'s first day', () => {
  it('defaults to Monday, unchanged', () => {
    expect(calendarWindowAt('week', WED).anchor).toBe('2026-09-14'); // the Monday of that week
  });

  it('a Sunday-start reader gets the Sunday of that week', () => {
    expect(calendarWindowAt('week', WED, undefined, 7).anchor).toBe('2026-09-13');
  });

  it('a Saturday-start reader gets the Saturday of that week', () => {
    expect(calendarWindowAt('week', WED, undefined, 6).anchor).toBe('2026-09-12');
  });

  it('month and year anchors do not depend on the first day', () => {
    expect(calendarWindowAt('month', WED, undefined, 7).anchor).toBe('2026-09-01');
    expect(calendarWindowAt('year', WED, undefined, 7).anchor).toBe('2026-01-01');
  });
});

describe('calendarRange — the month grid pads to the reader\'s first day', () => {
  it('Monday (default): the grid starts on the Monday on/before the 1st', () => {
    const range = calendarRange({ mode: 'month', anchor: '2026-09-01' });
    expect(range.from).toBe('2026-08-31'); // 2026-09-01 is a Tuesday
  });

  it('Sunday: the grid starts on the Sunday on/before the 1st', () => {
    const range = calendarRange({ mode: 'month', anchor: '2026-09-01' }, 7);
    expect(range.from).toBe('2026-08-30');
  });

  it('Saturday: the grid starts on the Saturday on/before the 1st', () => {
    const range = calendarRange({ mode: 'month', anchor: '2026-09-01' }, 6);
    expect(range.from).toBe('2026-08-29');
  });
});

describe('buildYear — the reader\'s first day, then the next six in ISO order, never the Monday-first literal', () => {
  it('Monday (default): Mon..Sun', () => {
    const year = buildYear('2026', [], WED, 'en');
    expect(year.headers).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  });

  it('Sunday: Sun..Sat', () => {
    const year = buildYear('2026', [], WED, 'en', 7);
    expect(year.headers).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
  });

  it('Saturday: Sat..Fri', () => {
    const year = buildYear('2026', [], WED, 'en', 6);
    expect(year.headers).toEqual(['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']);
  });

  it('a January grid pads to the reader\'s own first day too', () => {
    const year = buildYear('2026', [], WED, 'en', 7);
    // 2026-01-01 is a Thursday; a Sunday-start January grid starts on 2025-12-28.
    expect(year.months[0].cells[0]).toBeNull();
    expect(year.months[0].cells.filter(cell => cell === null)).toHaveLength(4);
  });
});

describe('calendarLabel — a crossing week names the reader\'s own boundary', () => {
  it('Monday (default)', () => {
    expect(calendarLabel({ mode: 'week', anchor: '2026-09-14' }, 'en')).toBe('14 Sep – 20 Sep 2026');
  });

  it('Sunday', () => {
    expect(calendarLabel({ mode: 'week', anchor: '2026-09-13' }, 'en', 7)).toBe('13 Sep – 19 Sep 2026');
  });
});

describe('schedule — the Agenda list, one calendar month a page', () => {
  const list = { mode: 'schedule' as const, anchor: '2026-09-01' };

  it('anchors on the month\'s 1st and draws exactly the month, no padding', () => {
    expect(calendarWindowAt('schedule', '2026-09-16')).toEqual(list);
    expect(calendarRange(list)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(calendarRange(list, 7)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });

  it('steps a month, across a year end', () => {
    expect(calendarStep(list, 1).anchor).toBe('2026-10-01');
    expect(calendarStep({ mode: 'schedule', anchor: '2026-12-01' }, 1).anchor).toBe('2027-01-01');
    expect(calendarStep({ mode: 'schedule', anchor: '2026-01-01' }, -1).anchor).toBe('2025-12-01');
  });

  it('switches to it as CalendarWindow::switchTo(): today\'s month from the current window, else the month on screen', () => {
    expect(calendarSwitchTo(calendarWindowAt('week', WED), 'schedule', WED)).toEqual(list);
    // A past day → that day's month, not today's.
    expect(calendarSwitchTo(calendarWindowAt('day', '2026-03-12'), 'schedule', WED).anchor).toBe('2026-03-01');
    // A month grid opens on the month's own 1st, not the padding Monday of August.
    expect(calendarSwitchTo(calendarWindowAt('month', '2026-09-01'), 'schedule', '2026-01-05').anchor).toBe('2026-09-01');
    expect(calendarSwitchTo(list, 'day', WED).anchor).toBe(WED);
    expect(calendarSwitchTo(list, 'month', WED)).toEqual({ mode: 'month', anchor: '2026-09-01' });
  });

  it('is labelled like a month and listed last in the mode order', () => {
    expect(calendarLabel(list, 'en-GB')).toBe('September 2026');
    expect(CALENDAR_MODES[CALENDAR_MODES.length - 1]).toBe('schedule');
  });
});
