import { describe, expect, it } from 'vitest';

import { clockOf, MAX_MINUTES, minutesOf, readFields, STEP } from '../../../components/app/plan/PlanAtFields';

describe('PlanAtFields', () => {
  describe('minutesOf', () => {
    it('reads HH:MM into minutes from midnight', () => {
      expect(minutesOf('09:05')).toBe(9 * 60 + 5);
      expect(minutesOf('00:00')).toBe(0);
      expect(minutesOf('23:59')).toBe(23 * 60 + 59);
    });

    it('answers null for anything that is not a time, never a zero', () => {
      expect(minutesOf('')).toBeNull();
      expect(minutesOf(null)).toBeNull();
      expect(minutesOf('9am')).toBeNull();
      expect(minutesOf('24:00')).toBeNull();
      expect(minutesOf('12:60')).toBeNull();
    });
  });

  describe('clockOf', () => {
    it('renders minutes from midnight as HH:MM', () => {
      expect(clockOf(0)).toBe('00:00');
      expect(clockOf(545)).toBe('09:05');
      expect(clockOf(1439)).toBe('23:59');
    });

    it('clamps to the day, never past 23:59', () => {
      expect(clockOf(1500)).toBe('23:59');
      expect(clockOf(-5)).toBe('00:00');
    });
  });

  describe('readFields', () => {
    it('reads a valid on-grid start and length', () => {
      expect(readFields('09:00', '60')).toEqual({ start: 540, minutes: 60 });
    });

    it('refuses an unparsable start as "time", never a snap', () => {
      expect(readFields('', '60')).toEqual({ error: 'time' });
      expect(readFields('9:0', '60')).toEqual({ error: 'time' });
    });

    it('refuses a start off the five-minute grid as "step"', () => {
      expect(readFields('09:02', '60')).toEqual({ error: 'step' });
    });

    it('refuses a length off the five-minute grid as "step" too', () => {
      expect(readFields('09:00', '62')).toEqual({ error: 'step' });
    });

    it('refuses a length outside 5..1440 as "length"', () => {
      expect(readFields('09:00', '0')).toEqual({ error: 'length' });
      expect(readFields('09:00', String(MAX_MINUTES + STEP))).toEqual({ error: 'length' });
    });

    it('refuses a block that would cross midnight', () => {
      expect(readFields('23:55', '10')).toEqual({ error: 'midnight' });
    });

    it('accepts a block that lands exactly on midnight', () => {
      expect(readFields('23:55', '5')).toEqual({ start: 1435, minutes: 5 });
    });
  });
});
