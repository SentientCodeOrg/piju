import { describe, expect, it } from 'vitest';
import { FREQUENCIES, MAX_INTERVAL, draftFrom, payloadOf, refusalOf, weekdayCsv, weekdayList, weekdayName, weekdaysToggle, ymd } from '../../components/app/blockRepeatDraft';

describe('blockRepeatDraft', () => {
  it('keeps the weekday set sorted, unique and a CSV', () => {
    expect(weekdayList('3,1,1,7,0,x')).toEqual([1, 3, 7]);
    expect(weekdayCsv([3, 1])).toBe('1,3');
    expect(weekdaysToggle('1,3', 5)).toBe('1,3,5');
    expect(weekdaysToggle('1,3,5', 3)).toBe('1,5');
  });

  it('never throws on rubbish and clamps the interval', () => {
    expect(draftFrom('not json')).toEqual({ frequency: 'weekly', interval: 1, weekdays: '', ends_on: '' });
    expect(draftFrom({ frequency: 'weekly', interval: 4000, weekdays: '5,1' }).interval).toBe(MAX_INTERVAL);
    expect(draftFrom({ frequency: 'monthly', weekdays: '1' }).weekdays).toBe('');
    expect(FREQUENCIES).toEqual(['daily', 'weekly', 'monthly', 'yearly']);
  });

  it('posts all four keys, and refuses an end date that is not after today', () => {
    expect(Object.keys(payloadOf({ frequency: 'daily' }))).toEqual(['frequency', 'interval', 'weekdays', 'ends_on']);
    expect(refusalOf({ ends_on: '2026-10-01' }, '2026-10-01')).toBe('time_block_recur_err_ends_past');
    expect(refusalOf({ ends_on: '2026-10-02' }, '2026-10-01')).toBeNull();
    expect(refusalOf({ ends_on: '' }, '2026-10-01')).toBeNull();
  });

  it('names a weekday and formats the local day', () => {
    expect(weekdayName(1, 'en')).toBe('Mon');
    expect(ymd(new Date(2026, 9, 1))).toBe('2026-10-01');
  });
});
