import { describe, expect, it } from 'vitest';

import { clockOf, factsFrom, rowsFrom, streakKey, verbsOf } from '../../../components/app/plan/PlanCloseFacts';

describe('PlanCloseFacts', () => {
  describe('streakKey', () => {
    it('answers the "none" sentence for a run that has not started', () => {
      expect(streakKey(0)).toBe('day_close_streak_none');
      expect(streakKey(null)).toBe('day_close_streak_none');
      expect(streakKey(-1)).toBe('day_close_streak_none');
    });

    it('answers the singular sentence for exactly one', () => {
      expect(streakKey(1)).toBe('day_close_streak_one');
    });

    it('answers the plural sentence for anything above one', () => {
      expect(streakKey(2)).toBe('day_close_streak_many');
      expect(streakKey(30)).toBe('day_close_streak_many');
    });
  });

  describe('clockOf', () => {
    it('cuts HH:MM out of a server timestamp', () => {
      expect(clockOf('2026-09-15 18:42:00')).toBe('18:42');
      expect(clockOf('2026-09-15T18:42:00')).toBe('18:42');
    });

    it('answers null for anything without a clock in it', () => {
      expect(clockOf(null)).toBeNull();
      expect(clockOf(undefined)).toBeNull();
      expect(clockOf('not a date')).toBeNull();
    });
  });

  describe('rowsFrom', () => {
    it('joins the planned and logged sentences with the product separator', () => {
      const rows = rowsFrom([
        { task_id: 1, tenant_id: 7, title: 'Write the funder report', said: '1h30 planned', logged_said: '55m logged' },
      ]);

      expect(rows).toEqual([
        {
          taskId: 1,
          tenantId: 7,
          title: 'Write the funder report',
          url: '',
          said: '1h30 planned · 55m logged',
          tomorrowOpen: true,
        },
      ]);
    });

    it('drops a row with no id or no title rather than repairing it', () => {
      const rows = rowsFrom([
        { task_id: 0, title: 'No id' },
        { task_id: 5 },
        null as never,
      ]);

      expect(rows).toEqual([]);
    });

    it('reads tomorrow_open === false as the row withholding "Tomorrow"', () => {
      const rows = rowsFrom([{ task_id: 9, title: 'Settled task', tomorrow_open: false }]);

      expect(rows[0].tomorrowOpen).toBe(false);
    });
  });

  describe('factsFrom', () => {
    it('answers null where the payload names no day', () => {
      expect(factsFrom(null)).toBeNull();
      expect(factsFrom({})).toBeNull();
    });

    it('reads a full reckoning', () => {
      const facts = factsFrom({
        day: '2026-09-15',
        closed: { closed_at: '2026-09-15 18:42:00', note: 'Good day.' },
        streak: 4,
        can_complete: true,
        totals: { planned_said: 'Planned 4h30', meetings_said: 'Meetings 2h', logged_said: 'Logged 3h' },
        run: { said: 'A clock is still running on Draft the memo', can_stop: true, task_id: 7, started_at: '2026-09-15T17:00:00Z' },
        done: {
          on_plan: [{ task_id: 1, title: 'A', said: 'x' }],
          off_plan: [{ task_id: 2, title: 'B', said: '' }],
        },
        unfinished: [{ task_id: 3, title: 'C', said: 'y', tomorrow_open: true }],
        unreached: [{ task_id: 4, title: 'D', said: 'z', tomorrow_open: false }],
      });

      expect(facts).not.toBeNull();
      expect(facts?.day).toBe('2026-09-15');
      expect(facts?.closed).toEqual({ at: '18:42', note: 'Good day.' });
      expect(facts?.streak).toBe(4);
      expect(facts?.canComplete).toBe(true);
      expect(facts?.totals).toEqual({ planned: 'Planned 4h30', meetings: 'Meetings 2h', logged: 'Logged 3h' });
      expect(facts?.run).toBe('A clock is still running on Draft the memo');
      expect(facts?.runCanStop).toBe(true);
      expect(facts?.done.onPlan).toHaveLength(1);
      expect(facts?.done.offPlan).toHaveLength(1);
      expect(facts?.unfinished).toHaveLength(1);
      expect(facts?.unreached).toHaveLength(1);
      expect(facts?.empty).toBe(false);
    });

    it('answers empty === true only when all four lists are empty', () => {
      const facts = factsFrom({ day: '2026-09-15' });

      expect(facts?.empty).toBe(true);
    });

    it('reads runCanStop as true for an older server with no run at all', () => {
      const facts = factsFrom({ day: '2026-09-15' });

      expect(facts?.run).toBe('');
      expect(facts?.runCanStop).toBe(false);
      expect(facts?.runClock).toBeNull();
    });
  });

  describe('verbsOf', () => {
    it('offers Done only where the server says can_complete', () => {
      expect(verbsOf(true)).toEqual(['done', 'tomorrow', 'letgo']);
      expect(verbsOf(false)).toEqual(['tomorrow', 'letgo']);
    });

    it('withholds Tomorrow only where the row says tomorrow_open === false', () => {
      expect(verbsOf(true, false)).toEqual(['done', 'letgo']);
      expect(verbsOf(true, true)).toEqual(['done', 'tomorrow', 'letgo']);
    });

    it('never withholds Let go', () => {
      expect(verbsOf(false, false)).toEqual(['letgo']);
    });
  });
});
