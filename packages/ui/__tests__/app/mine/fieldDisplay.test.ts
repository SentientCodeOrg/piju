import { describe, expect, it } from 'vitest';
import { fieldDisplay } from '../../../components/app/mine/fieldDisplay';

const words = { yes: 'Sì', no: 'No', date: (value: string) => value === '2026-09-13' ? 'Domani' : '' };

describe('custom field display shared by list, board and timeline', () => {
  it.each([undefined, null, ''])('leaves an unanswered checkbox empty: %s', (raw) => {
    expect(fieldDisplay('checkbox', raw, { '': 'red' }, words)).toEqual({ text: '', color: null });
  });
  it.each([['1', 'Sì'], ['0', 'No'], ['false', 'No']])('translates checkbox %s and looks up its stored colour', (raw, text) => {
    expect(fieldDisplay('checkbox', raw, { [raw]: '#ff0000' }, words)).toEqual({ text, color: '#ff0000' });
  });
  it('formats a date without using its label as the palette key', () => {
    expect(fieldDisplay('date', '2026-09-13', { '2026-09-13': 'blue' }, words)).toEqual({ text: 'Domani', color: 'blue' });
  });
  it('keeps an unparseable date readable', () => {
    expect(fieldDisplay('date', 'legacy-date', undefined, words)).toEqual({ text: 'legacy-date', color: null });
  });
  it.each(['text', 'number', 'select', undefined])('preserves the stored value for %s, including zero', (type) => {
    expect(fieldDisplay(type, '0', undefined, words)).toEqual({ text: '0', color: null });
  });
});
