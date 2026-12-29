/**
 * `TaskTimeAmount.ts` — the port of `window.TasksTimeAmount` (`resources/js/
 * app/time-amount.js`) and of `task-drawer.js`'s own clock arithmetic.
 * Fixer-round batch F2, defect 4, loss 4: `parseInt(minutesDraft, 10)`
 * replaced `TasksTimeAmount.parse`, so "1h30" silently did nothing at all.
 */

import { describe, expect, it } from 'vitest';

import { clockText, runSeconds, formatTimeAmount, parseTimeAmount, startDayOf } from '../TaskTimeAmount';

describe('parseTimeAmount', () => {
  it.each([
    ['90', 90],
    ['90m', 90],
    ['1h30', 90],
    ['1h 30m', 90],
    ['1h', 60],
    ['1:30', 90],
    ['1.5h', 90],
    ['1,5h', 90],
    ['0.5h', 30],
  ])('parses %s as %i minutes', (raw, minutes) => {
    expect(parseTimeAmount(raw)).toBe(minutes);
  });

  it.each(['', '   ', 'nonsense', 'abc', '1.5h30', '-5', '0', '0m'])('refuses %s', (raw) => {
    expect(parseTimeAmount(raw)).toBeNull();
  });

  it('rounds to the nearest whole minute', () => {
    expect(parseTimeAmount('1.4m')).toBe(1);
    expect(parseTimeAmount('1.6m')).toBe(2);
  });

  it('trims surrounding whitespace and is case-insensitive', () => {
    expect(parseTimeAmount('  1H30  ')).toBe(90);
  });
});

describe('formatTimeAmount', () => {
  it.each([
    [0, '0m'],
    [45, '45m'],
    [60, '1h'],
    [90, '1h 30m'],
    [180, '3h'],
    [125, '2h 5m'],
  ])('formats %i minutes as %s', (minutes, expected) => {
    expect(formatTimeAmount(minutes)).toBe(expected);
  });

  it('never reads negative — floors at zero', () => {
    expect(formatTimeAmount(-5)).toBe('0m');
  });

  it('rounds a fractional minute count', () => {
    expect(formatTimeAmount(89.6)).toBe('1h 30m');
  });
});

describe('clockText', () => {
  it('draws minutes:seconds under an hour', () => {
    expect(clockText(4 * 60 + 11)).toBe('4:11');
  });

  it('draws hours:minutes:seconds once there is an hour', () => {
    expect(clockText(60 * 60 + 4 * 60 + 11)).toBe('1:04:11');
  });

  it('never reads negative', () => {
    expect(clockText(-5)).toBe('0:00');
  });
});

describe('runSeconds', () => {
  const read = Date.parse('2026-09-03T10:00:00.000Z');

  it('adds the time since the read to what the run had accrued', () => {
    // Resumed at 09:59 after 20 minutes' work: started_at alone would say one minute.
    expect(runSeconds({ startedAt: '2026-09-03T09:59:00.000Z', elapsedSeconds: 1260 }, read, read + 5000)).toBe(1265);
  });

  it('stands still while paused', () => {
    expect(runSeconds({ startedAt: '2026-09-03T09:00:00.000Z', elapsedSeconds: 1200, paused: true }, read, read + 60000)).toBe(1200);
  });

  it('reads the span since started_at from a payload with no elapsed_seconds, floored at zero', () => {
    expect(runSeconds({ startedAt: '2026-09-03T09:57:55.000Z' }, read, read)).toBe(125);
    expect(runSeconds({ startedAt: '2026-09-03T10:05:00.000Z' }, read, read)).toBe(0);
    expect(runSeconds({ startedAt: 'not-a-date' }, read, read)).toBe(0);
  });
});

describe('startDayOf', () => {
  it('reads the LOCAL day, not necessarily the UTC one', () => {
    // Local midday is safely the same calendar day in every real timezone.
    const startedAt = new Date();

    startedAt.setHours(12, 0, 0, 0);

    const expected = `${startedAt.getFullYear()}-${String(startedAt.getMonth() + 1).padStart(2, '0')}-${String(
      startedAt.getDate()
    ).padStart(2, '0')}`;

    expect(startDayOf(startedAt.toISOString(), 'fallback')).toBe(expected);
  });

  it('falls back when the date cannot be parsed', () => {
    expect(startDayOf('not-a-date', '2026-09-03')).toBe('2026-09-03');
  });
});
