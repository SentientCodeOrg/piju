import { describe, expect, it } from 'vitest';

import { DURATION_PRESETS, REMINDER_OFFSETS, dayShortcuts, isWritableDuration, isWritableReminder } from '../pick';

describe('dayShortcuts', () => {
  it('carries the date each word means', () => {
    // 5 September 2026 is a Saturday.
    expect(dayShortcuts('2026-09-05')).toEqual([
      { key: 'today', label: 'Today', detail: 'Sat 5 Sep', day: '2026-09-05' },
      { key: 'tomorrow', label: 'Tomorrow', detail: 'Sun 6 Sep', day: '2026-09-06' },
      { key: 'monday', label: 'Monday', detail: 'Mon 7 Sep', day: '2026-09-07' },
      { key: 'next-week', label: 'Next week', detail: 'Mon 14 Sep', day: '2026-09-14' },
    ]);
  });

  it('drops a shortcut that would write the same day as an earlier one', () => {
    // On a Sunday the next Monday IS tomorrow. Two adjacent buttons writing
    // one date is a control that looks broken the moment somebody notices.
    const sunday = dayShortcuts('2026-09-06');

    expect(sunday.map((one) => one.key)).toEqual(['today', 'tomorrow', 'next-week']);
    expect(new Set(sunday.map((one) => one.day)).size).toBe(sunday.length);
  });

  it('is always in ascending order, whichever day it is asked on', () => {
    for (let at = 0; at < 14; at += 1) {
      const day = `2026-09-${String(at + 1).padStart(2, '0')}`;
      const days = dayShortcuts(day).map((one) => one.day);

      expect([...days].sort()).toEqual(days);
    }
  });

  it('follows the reader’s first day, pinned to today’s own output at the default — plan D6', () => {
    expect(dayShortcuts('2026-09-05')).toEqual(dayShortcuts('2026-09-05', 1));
    // 2026-09-05 is a Saturday: with `first = 7` (Sunday), "next week"
    // anchors off the next Sunday (the 6th) instead of the next Monday, so
    // it lands a week earlier than the default's own Sep 14.
    expect(dayShortcuts('2026-09-05', 7).find((one) => one.key === 'next-week')?.day).toBe('2026-09-13');
  });

  it('the "Monday" shortcut stays Monday whatever the reader’s first day is — plan §3, only "next week" follows `first`', () => {
    // 2026-09-05 is a Saturday, today's own pin.
    const monday = dayShortcuts('2026-09-05').find((one) => one.key === 'monday');

    expect(monday).toEqual({ key: 'monday', label: 'Monday', detail: 'Mon 7 Sep', day: '2026-09-07' });

    for (const first of [1, 6, 7]) {
      const found = dayShortcuts('2026-09-05', first).find((one) => one.key === 'monday');

      expect(found).toEqual(monday);
    }

    // "Next week" DOES move with `first` — the one entry plan §3 names.
    expect(dayShortcuts('2026-09-05', 1).find((one) => one.key === 'next-week')?.day).toBe('2026-09-14');
    expect(dayShortcuts('2026-09-05', 6).find((one) => one.key === 'next-week')?.day).toBe('2026-09-19');
    expect(dayShortcuts('2026-09-05', 7).find((one) => one.key === 'next-week')?.day).toBe('2026-09-13');
  });
});

describe('the values the server will take', () => {
  it('offers exactly TaskReminder::OFFSETS', () => {
    expect(REMINDER_OFFSETS).toEqual([0, 5, 30, 60, 1440, 2880, 10080]);
    expect(REMINDER_OFFSETS.every(isWritableReminder)).toBe(true);
    expect(isWritableReminder(15)).toBe(false);
  });

  it('offers only durations inside ScheduleTask’s bounds', () => {
    expect(DURATION_PRESETS.every(isWritableDuration)).toBe(true);
    expect(isWritableDuration(4)).toBe(false);
    expect(isWritableDuration(5)).toBe(true);
    expect(isWritableDuration(1440)).toBe(true);
    expect(isWritableDuration(1441)).toBe(false);
    expect(isWritableDuration(30.5)).toBe(false);
  });
});
