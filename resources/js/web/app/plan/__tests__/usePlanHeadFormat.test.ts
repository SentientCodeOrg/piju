/**
 * `usePlanHeadFormat.ts` — the plan head's own sentence composition. Every
 * case here is checked against `planner.js`'s own `paintCapacity()`/
 * `paintWeek()` (`resources/js/app/planner.js:2208-2487`) and
 * `plan.blade.php:64-70`'s `$said` closure, which this file is the browser
 * twin of.
 */

import { describe, expect, it } from 'vitest';

import {
  planDurationSaid,
  planHeadCapacityTexts,
  planPillDayNumber,
  planPillDow,
  planPillSaid,
  planPillTotalText,
  type PlanTFunction,
} from '../usePlanHeadFormat';

/** A minimal stand-in for `PijuT` — English source strings, `:param` substitution only. */
const t: PlanTFunction = (key, params) => {
  const source: Record<string, string> = {
    duration_unit_hour: 'h',
    duration_unit_minute: 'm',
    plan_capacity_planned: 'Planned :amount',
    plan_capacity_meetings: 'Meetings :amount',
    plan_capacity_free: 'Free before :until ~:amount',
    plan_capacity_free_window: 'Free ~:amount of :from–:until',
    plan_capacity_over: 'More is set aside than this day holds.',
  };

  let text = source[key] ?? key;

  for (const [name, value] of Object.entries(params ?? {})) {
    text = text.replace(`:${name}`, String(value));
  }

  return text;
};

describe('planDurationSaid', () => {
  it('floors nothing to "0h" — the $said closure’s own fallback', () => {
    expect(planDurationSaid(0, t)).toBe('0h');
    expect(planDurationSaid(-5, t)).toBe('0h');
  });

  it('draws whole hours alone', () => {
    expect(planDurationSaid(120, t)).toBe('2h');
  });

  it('draws minutes alone under the hour', () => {
    expect(planDurationSaid(10, t)).toBe('10m');
  });

  it('draws both, hours then minutes', () => {
    expect(planDurationSaid(90, t)).toBe('1h 30m');
  });

  it('rounds a fractional minute rather than truncating it', () => {
    expect(planDurationSaid(89.6, t)).toBe('1h 30m');
  });
});

describe('planHeadCapacityTexts', () => {
  it('composes the three figures on a day still ahead (scope=window)', () => {
    const texts = planHeadCapacityTexts(
      { planned: 90, meetings: 60, free: 120, scope: 'window', from: '08:00', until: '20:00', over: false },
      t
    );

    expect(texts.plannedText).toBe('Planned 1h 30m');
    expect(texts.meetingsText).toBe('Meetings 1h');
    expect(texts.freeText).toBe('Free ~2h of 08:00–20:00');
    expect(texts.overSaidText).toBe('');
  });

  it('composes "Free before" on today (scope=left)', () => {
    const texts = planHeadCapacityTexts(
      { planned: 0, meetings: 0, free: 30, scope: 'left', from: '08:00', until: '18:00', over: false },
      t
    );

    expect(texts.freeText).toBe('Free before 18:00 ~30m');
  });

  it('draws no free figure on a day behind us, and the over sentence only when over', () => {
    const texts = planHeadCapacityTexts(
      { planned: 600, meetings: 0, free: null, scope: 'past', from: '08:00', until: '18:00', over: true },
      t
    );

    expect(texts.freeText).toBeNull();
    expect(texts.overSaidText).toBe('More is set aside than this day holds.');
  });

  it('reads 12h when asked, in both the "Free before" and the window forms — plan D9/D10', () => {
    const before = planHeadCapacityTexts(
      { planned: 0, meetings: 0, free: 30, scope: 'left', from: '08:00', until: '18:00', over: false },
      t,
      '12h'
    );

    expect(before.freeText).toBe('Free before 6:00 PM ~30m');

    const window = planHeadCapacityTexts(
      { planned: 90, meetings: 60, free: 120, scope: 'window', from: '08:00', until: '20:00', over: false },
      t,
      '12h'
    );

    expect(window.freeText).toBe('Free ~2h of 8:00 AM–8:00 PM');
  });
});

describe('planPillSaid', () => {
  it('is one string, planned then meetings, with no over clause when not over', () => {
    expect(planPillSaid({ planned: 60, meetings: 30, over: false }, t)).toBe('Planned 1h · Meetings 30m');
  });

  it('appends the over clause when over', () => {
    expect(planPillSaid({ planned: 600, meetings: 60, over: true }, t)).toBe(
      'Planned 10h · Meetings 1h · More is set aside than this day holds.'
    );
  });
});

describe('planPillTotalText', () => {
  it('is empty for a day with nothing on it — never "0h"', () => {
    expect(planPillTotalText(0, t)).toBe('');
  });

  it('draws the total when there is one, with no floor', () => {
    expect(planPillTotalText(45, t)).toBe('45m');
    expect(planPillTotalText(120, t)).toBe('2h');
  });
});

describe('planPillDow / planPillDayNumber', () => {
  it('reads the day-of-month with no leading zero', () => {
    expect(planPillDayNumber('2026-09-05')).toBe('5');
    expect(planPillDayNumber('2026-09-15')).toBe('15');
  });

  it('is locale-aware and stable across a UTC-midnight parse (never shifts a day)', () => {
    // 2026-09-15 is a Tuesday.
    expect(planPillDow('2026-09-15', 'en')).toMatch(/tue/i);
  });

  it('falls back to "en" on a malformed locale tag rather than throwing', () => {
    // `Intl.DateTimeFormat` throws a RangeError on a syntactically invalid
    // BCP-47 tag (confirmed: '???' throws, 'not-a-real-locale' does not —
    // Intl has no registry of REAL locales, only tag syntax) — this exercises
    // the actual fallback branch, not a tag Intl silently accepts anyway.
    expect(planPillDow('2026-09-15', '???')).toBe(planPillDow('2026-09-15', 'en'));
  });
});
