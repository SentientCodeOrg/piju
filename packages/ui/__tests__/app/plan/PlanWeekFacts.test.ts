import { describe, expect, it } from 'vitest';

import { daysFrom, factsFrom, linesFrom, streakKey } from '../../../components/app/plan/PlanWeekFacts';

describe('PlanWeekFacts', () => {
  describe('streakKey', () => {
    it('answers the "none" sentence for a run that has not started', () => {
      expect(streakKey(0)).toBe('week_close_streak_none');
      expect(streakKey(null)).toBe('week_close_streak_none');
    });

    it('answers the singular sentence for exactly one', () => {
      expect(streakKey(1)).toBe('week_close_streak_one');
    });

    it('answers the plural sentence for anything above one', () => {
      expect(streakKey(3)).toBe('week_close_streak_many');
    });
  });

  describe('linesFrom', () => {
    it('drops a line with no title or an out-of-range position', () => {
      const lines = linesFrom([
        { position: 1, title: 'Ship the report' },
        { position: 0, title: 'Bad position' },
        { position: 2, title: '' },
        { position: 3, title: 'Fine' },
      ]);

      expect(lines).toEqual([
        { position: 1, title: 'Ship the report', held: false },
        { position: 3, title: 'Fine', held: false },
      ]);
    });

    it('reads held as a strict boolean', () => {
      const lines = linesFrom([{ position: 1, title: 'X', held: true }]);

      expect(lines[0].held).toBe(true);
    });
  });

  describe('daysFrom', () => {
    it('keeps a day with nothing planned, drawing an empty sentence', () => {
      const days = daysFrom([{ day: '2026-09-12', name: 'Sat', said: '', closed: false, is_today: false }]);

      expect(days).toEqual([{ day: '2026-09-12', name: 'Sat', said: '', closed: false, isToday: false }]);
    });

    it('drops a day with no date at all', () => {
      expect(daysFrom([{ name: 'nope' }])).toEqual([]);
    });
  });

  describe('factsFrom', () => {
    it('answers null where the payload names no week', () => {
      expect(factsFrom(null)).toBeNull();
      expect(factsFrom({})).toBeNull();
    });

    it('reads the note off closed.note, never a top-level note key', () => {
      const facts = factsFrom({
        monday: '2026-09-14',
        is_current: true,
        intentions: [{ position: 1, title: 'Ship it', held: true }],
        days: [],
        totals: { planned_said: 'Planned 21h', meetings_said: 'Meetings 6h', logged_said: 'Logged 18h' },
        goal: { said: '3 of 5, your weekly aim' },
        closed: { note: 'Good week.', closed_at: '2026-09-19 17:00:00' },
        closed_said: 'Closed Fri 19 Sep, 17:00',
        streak: 2,
      });

      expect(facts).not.toBeNull();
      expect(facts?.monday).toBe('2026-09-14');
      expect(facts?.isCurrent).toBe(true);
      expect(facts?.closed).toBe(true);
      expect(facts?.note).toBe('Good week.');
      expect(facts?.closedSaid).toBe('Closed Fri 19 Sep, 17:00');
      expect(facts?.goal).toBe('3 of 5, your weekly aim');
      expect(facts?.streak).toBe(2);
      expect(facts?.empty).toBe(false);
    });

    it('reads closed: null as an open week with an empty note', () => {
      const facts = factsFrom({ monday: '2026-09-14', closed: null });

      expect(facts?.closed).toBe(false);
      expect(facts?.note).toBe('');
    });

    it('answers empty === true only when there are no intentions', () => {
      const facts = factsFrom({ monday: '2026-09-14' });

      expect(facts?.empty).toBe(true);
      expect(facts?.lines).toEqual([]);
    });

    it('filters missing totals sentences rather than leaving a hanging separator', () => {
      const facts = factsFrom({ monday: '2026-09-14', totals: { planned_said: 'Planned 10h' } });

      expect(facts?.totals).toEqual(['Planned 10h']);
    });
  });
});

describe('review', () => {
  const row = { task_id: 7, tenant_id: 3, title: 'Send the invoice', url: '/items/7', said: '3 days late' };
  const body = { monday: '2026-10-12', review: { can_complete: true, overdue: [row], returning: [], stale: [], snooze_until: '2026-10-19', snooze_said: 'Until Mon 19 Oct', someday_label: 'Someday', someday_said: '2 parked' } };

  it('reads the three lists with the day close\'s own rows and the server\'s sentences', () => {
    const review = factsFrom(body)?.review;

    expect(review?.overdue).toMatchObject([{ taskId: 7, tenantId: 3, title: 'Send the invoice', tomorrowOpen: true }]);
    expect(review).toMatchObject({ canComplete: true, snoozeUntil: '2026-10-19', snoozeSaid: 'Until Mon 19 Oct', somedayLabel: 'Someday', somedaySaid: '2 parked' });
  });

  it('is null when all three lists are empty, or when the server sent none', () => {
    expect(factsFrom({ ...body, review: { ...body.review, overdue: [] } })?.review).toBeNull();
    expect(factsFrom({ monday: '2026-10-12' })?.review).toBeNull();
  });
});
