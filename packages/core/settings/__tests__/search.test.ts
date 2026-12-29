import { describe, expect, it } from 'vitest';

import { matches, search, type SearchEntry } from '../search';

const quietHours: SearchEntry = {
  kind: 'tab',
  tab: 'account-notifications',
  anchor: 'notify-quiet',
  label: 'Quiet hours',
  hint: 'No email or push between the hours you choose.',
  where: 'Notifications',
};

const plan: SearchEntry = {
  kind: 'page',
  href: '/workspace#workspace-plan',
  label: 'Plan',
  hint: 'Seats, limits and the teams your plan allows.',
  where: 'Collaboration › Plan',
};

const passkeys: SearchEntry = {
  kind: 'tab',
  tab: 'account-security',
  anchor: 'passkeys',
  label: 'Passkeys',
  hint: '',
  where: 'Security',
};

describe('matches', () => {
  it('finds every whitespace-split word, wherever it sits', () => {
    // "quiet" is in the label, "email" is in the hint, neither adjacent.
    expect(matches(quietHours, 'quiet email')).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(matches(quietHours, 'QUIET EMAIL')).toBe(true);
  });

  it('reads the hint, not only the label', () => {
    expect(matches(plan, 'seats')).toBe(true);
  });

  it('reads where the hit lives', () => {
    expect(matches(plan, 'collaboration')).toBe(true);
  });

  it('requires every word, not just one', () => {
    expect(matches(quietHours, 'quiet nonexistent')).toBe(false);
  });

  it('does not match a substring split across two words', () => {
    expect(matches(quietHours, 'ietho')).toBe(false);
  });

  it('matches nothing for a blank term', () => {
    expect(matches(quietHours, '')).toBe(false);
    expect(matches(quietHours, '   ')).toBe(false);
  });

  it('tolerates an empty hint', () => {
    expect(matches(passkeys, 'passkeys')).toBe(true);
    expect(matches(passkeys, 'security')).toBe(true);
  });
});

describe('search', () => {
  const index = [quietHours, plan, passkeys];

  it('returns [] for an empty or whitespace-only term', () => {
    expect(search(index, '')).toEqual([]);
    expect(search(index, '   ')).toEqual([]);
  });

  it('returns every matching entry, in index order', () => {
    expect(search(index, 'e')).toEqual([quietHours, plan, passkeys].filter((entry) => matches(entry, 'e')));
  });

  it('finds a tab entry and a page entry alike', () => {
    expect(search(index, 'quiet')).toEqual([quietHours]);
    expect(search(index, 'seats')).toEqual([plan]);
  });

  it('caps the result at limit, default 8', () => {
    const many: SearchEntry[] = Array.from({ length: 10 }, (_, i) => ({
      kind: 'tab',
      tab: `tab-${i}`,
      label: `Setting ${i}`,
      hint: '',
      where: 'Somewhere',
    }));

    expect(search(many, 'setting')).toHaveLength(8);
    expect(search(many, 'setting', 3)).toHaveLength(3);
  });
});
