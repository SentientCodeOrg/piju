import { describe, expect, it } from 'vitest';

import { repeatChoiceOf, repeatRuleFor, ruleOf, weekdayCsv, weekdayList } from '../recurrence';

describe('weekdayList / weekdayCsv', () => {
  it('sorts, dedupes and drops anything out of range', () => {
    expect(weekdayList('4,1,4,9,0,2')).toEqual([1, 2, 4]);
  });

  it('accepts an array spelling too', () => {
    expect(weekdayCsv([3, 1, 1])).toBe('1,3');
  });
});

describe('repeatChoiceOf', () => {
  it('answers none for no rule and for a rule with no frequency', () => {
    expect(repeatChoiceOf(null, '2026-09-24')).toBe('none');
    expect(repeatChoiceOf({ frequency: null }, '2026-09-24')).toBe('none');
  });

  it('is weekly when the one weekday matches the due date, custom otherwise', () => {
    // 2026-09-24 is a Thursday, ISO weekday 4.
    expect(repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '4' }, '2026-09-24')).toBe('weekly');
    expect(repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '2' }, '2026-09-24')).toBe('custom');
  });

  it('is weekdays for the five-day Monday-to-Friday rule', () => {
    expect(repeatChoiceOf({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' }, null)).toBe('weekdays');
  });

  it('is custom past an interval of one or a positive cap', () => {
    expect(repeatChoiceOf({ frequency: 'daily', interval: 2 }, null)).toBe('custom');
    expect(repeatChoiceOf({ frequency: 'daily', interval: 1, max_occurrences: 5 }, null)).toBe('custom');
  });
});

describe('repeatRuleFor', () => {
  it('answers null for none', () => {
    expect(repeatRuleFor('none', null)).toBeNull();
  });

  it('anchors the weekly row on the due date’s own weekday', () => {
    expect(repeatRuleFor('weekly', '2026-09-24')).toEqual({ frequency: 'weekly', interval: 1, weekdays: '4' });
  });

  it('answers the fixed weekdays rule', () => {
    expect(repeatRuleFor('weekdays', null)).toEqual({ frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' });
  });
});

describe('ruleOf', () => {
  it('normalises a null rule to the fixed "does not repeat" shape', () => {
    expect(ruleOf(null)).toEqual({
      frequency: null, interval: 1, weekdays: '', mode: 'after_completion', ends_on: null, max_occurrences: null,
    });
  });

  it('floors an interval below one, and reads an array spelling of weekdays', () => {
    expect(ruleOf({ frequency: 'weekly', interval: 0, weekdays: [3, 1] })).toEqual({
      frequency: 'weekly', interval: 1, weekdays: '1,3', mode: 'after_completion', ends_on: null, max_occurrences: null,
    });
  });

  // Fix round, finding 4c: `dateOf`/`lengthOf`'s own clamps, ported.
  it('answers a real Y-m-d for ends_on, and null for anything else', () => {
    expect(ruleOf({ frequency: 'daily', ends_on: '2026-12-01' }).ends_on).toBe('2026-12-01');
    expect(ruleOf({ frequency: 'daily', ends_on: '2026-12-01T00:00:00Z' }).ends_on).toBe('2026-12-01');
    expect(ruleOf({ frequency: 'daily', ends_on: 'not a date' }).ends_on).toBeNull();
    expect(ruleOf({ frequency: 'daily', ends_on: '' }).ends_on).toBeNull();
  });

  it('answers a positive whole number for max_occurrences, and null for anything else', () => {
    expect(ruleOf({ frequency: 'daily', max_occurrences: 5.7 }).max_occurrences).toBe(6);
    expect(ruleOf({ frequency: 'daily', max_occurrences: '5' }).max_occurrences).toBe(5);
    expect(ruleOf({ frequency: 'daily', max_occurrences: 0 }).max_occurrences).toBeNull();
    expect(ruleOf({ frequency: 'daily', max_occurrences: -3 }).max_occurrences).toBeNull();
    expect(ruleOf({ frequency: 'daily', max_occurrences: '' }).max_occurrences).toBeNull();
  });
});
