import { describe, expect, it } from 'vitest';

import fixtures from '../fixtures/overdue-shift.json';
import { shiftLastDay, shiftPlan } from '../shift';

/**
 * ⚠️ THE EXPECTATIONS ARE THE SERVER'S OWN ANSWERS, not values typed here.
 * `App\Services\OverdueShift` generated this file; regenerate it with the
 * command in the fixture's own `regenerate` key. A port checked against
 * hand-written numbers is checked against what somebody believed the class
 * does.
 */
describe('the recorded shift', () => {
  it('has cases to check', () => {
    expect(fixtures.cases.length).toBeGreaterThan(6);
  });

  for (const recorded of fixtures.cases) {
    it(`agrees with the server: ${recorded.name}`, () => {
      const due = recorded.due as Record<number, string>;

      expect(shiftPlan(due, recorded.start)).toEqual(recorded.plan);
      expect(shiftLastDay(due, recorded.start)).toBe(recorded.last_day);
    });
  }
});

describe('shiftPlan', () => {
  it('keeps the gaps rather than flattening the backlog', () => {
    const plan = shiftPlan({ 1: '2026-08-26', 2: '2026-08-29', 3: '2026-08-31' }, '2026-09-05');

    expect(plan).toEqual({ 1: '2026-09-05', 2: '2026-09-08', 3: '2026-09-10' });
  });

  it('anchors on the earliest date and not on the first entry', () => {
    const late = { 9: '2026-09-01', 4: '2026-08-20', 7: '2026-08-25' };

    expect(shiftPlan(late, '2026-09-05')[4]).toBe('2026-09-05');
  });

  it('leaves a task that is already on or after the start alone', () => {
    expect(shiftPlan({ 1: '2026-09-05', 2: '2026-09-20' }, '2026-09-05')).toEqual({});
  });

  it('drops a date it cannot read rather than guessing at one', () => {
    const plan = shiftPlan({ 1: '2026-08-26', 2: 'soon', 3: '' } as Record<number, string>, '2026-09-05');

    expect(plan).toEqual({ 1: '2026-09-05' });
  });

  it('says nothing when there is nothing to move', () => {
    expect(shiftPlan({}, '2026-09-05')).toEqual({});
    expect(shiftLastDay({}, '2026-09-05')).toBeNull();
  });

  it('refuses a start day it cannot read', () => {
    expect(shiftPlan({ 1: '2026-08-26' }, 'monday')).toEqual({});
  });
});

describe('shiftLastDay', () => {
  it('is the furthest landing, so the control can say so before it acts', () => {
    // Six weeks of backlog comes out stretching six weeks forward. That is the
    // honest answer and the reason the button says it first.
    expect(shiftLastDay({ 1: '2026-07-25', 2: '2026-09-04' }, '2026-09-05')).toBe('2026-10-16');
  });
});
