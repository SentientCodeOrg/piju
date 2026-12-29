import { describe, expect, it } from 'vitest';
import { classify, label, parse } from '../dueLabel';

// Wednesday 23 September 2026, local midnight.
const ANCHOR = new Date(2026, 8, 23);

describe('dueLabel (desktop copy)', () => {
  it('parses a Y-m-d as a local date and refuses a rolled-over one', () => {
    expect(parse('2026-09-23')?.getDate()).toBe(23);
    expect(parse('2026-02-30')).toBeNull();
    expect(parse(null)).toBeNull();
  });

  it('says yesterday, today and tomorrow in words', () => {
    expect(label('2026-09-22', undefined, ANCHOR)).toBe('Yesterday');
    expect(label('2026-09-23', undefined, ANCHOR)).toBe('Today');
    expect(label('2026-09-24', undefined, ANCHOR)).toBe('Tomorrow');
  });

  it('names the weekday up to six days out, then the date', () => {
    expect(classify('2026-09-29', ANCHOR).kind).toBe('weekday');
    expect(label('2026-09-29', undefined, ANCHOR)).toBe('Tuesday');
    expect(classify('2026-09-30', ANCHOR).kind).toBe('date');
    expect(label('2026-09-30', undefined, ANCHOR)).toBe('30 Sep');
  });

  it('adds the year only outside this one, and says nothing without a date', () => {
    expect(label('2027-01-04', undefined, ANCHOR)).toBe('4 Jan 2027');
    expect(label(null, undefined, ANCHOR)).toBe('');
  });

  it('asks the translator for the three words', () => {
    expect(label('2026-09-24', (key) => `[${key}]`, ANCHOR)).toBe('[when_tomorrow]');
  });
});
