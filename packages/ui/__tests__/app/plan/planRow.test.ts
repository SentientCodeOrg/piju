import { describe, expect, it } from 'vitest';

import {
  defaultPlanGroup,
  normalizePlanRow,
  planRowDurationSaid,
  planRowFillPercent,
  planRowMatches,
  planRowSaid,
  remainingMinutesFor,
  sortPlanBacklogRows,
  wantedMinutesFor,
  type PlanBacklogTask,
  type PlanRowDurationWords,
} from '../../../components/app/plan/planRow';
import { DEFAULT_MINUTES, MIN_MINUTES, snap } from '@piju/ui/components/app/mine/agendaCalc';

const WORDS: PlanRowDurationWords = {
  durationUnitHour: 'h',
  durationUnitMinute: 'm',
  plannedOf: ':planned of :estimate planned',
  plannedOnly: ':planned planned',
};

describe('normalizePlanRow', () => {
  it('reads a minimal row — id/title/spaceId only — as every default the wire contract promises', () => {
    // `App\Services\Mine\TaskWireRow::toArray()`'s own minimum: "an ordinary,
    // medium-priority, not-yet-done task with no dates, no section, no
    // labels, nobody assigned, on one board... ships three keys — id,
    // title, spaceId."
    const row: PlanBacklogTask = { id: 42, title: 'Write the funder report', spaceId: 7 };

    expect(normalizePlanRow(row)).toEqual({
      id: 42,
      title: 'Write the funder report',
      spaceId: 7,
      kind: 'task',
      done: false,
      overdue: false,
      priority: 'medium',
      dueDate: null,
      dueTime: null,
      startDate: null,
      sectionId: null,
      labelIds: [],
      assignedTo: null,
      boardCount: 1,
      context: null,
    });
  });

  it('draws an absent priority as medium, never as blank', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };

    expect(normalizePlanRow(row).priority).toBe('medium');
  });

  it('reads a present priority through unchanged', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, priority: 'urgent' };

    expect(normalizePlanRow(row).priority).toBe('urgent');
  });

  it('reads an absent kind as the ordinary task, never as missing', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };

    expect(normalizePlanRow(row).kind).toBe('task');
  });

  it('reads a present kind through unchanged', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, kind: 'milestone' };

    expect(normalizePlanRow(row).kind).toBe('milestone');
  });

  it('reads absent done/overdue as false, never as truthy-because-present', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };
    const normalized = normalizePlanRow(row);

    expect(normalized.done).toBe(false);
    expect(normalized.overdue).toBe(false);
  });

  it('reads done/overdue as true only when the wire actually says so', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, done: true, overdue: true };
    const normalized = normalizePlanRow(row);

    expect(normalized.done).toBe(true);
    expect(normalized.overdue).toBe(true);
  });

  it('reads absent dueDate/dueTime/startDate/sectionId/assignedTo as null, never as the string "undefined" or 0', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };
    const normalized = normalizePlanRow(row);

    expect(normalized.dueDate).toBeNull();
    expect(normalized.dueTime).toBeNull();
    expect(normalized.startDate).toBeNull();
    expect(normalized.sectionId).toBeNull();
    expect(normalized.assignedTo).toBeNull();
  });

  it('reads a present sectionId of 0 as 0, not as absent — a falsy id is still an id', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, sectionId: 0 };

    expect(normalizePlanRow(row).sectionId).toBe(0);
  });

  it('reads an absent labelIds as an empty array, never undefined', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };

    expect(normalizePlanRow(row).labelIds).toEqual([]);
  });

  it('reads a present labelIds through unchanged', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, labelIds: [3, 9] };

    expect(normalizePlanRow(row).labelIds).toEqual([3, 9]);
  });

  it('reads an absent boardCount as 1, never as 0', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };

    expect(normalizePlanRow(row).boardCount).toBe(1);
  });

  it('reads a present boardCount through unchanged', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, boardCount: 3 };

    expect(normalizePlanRow(row).boardCount).toBe(3);
  });

  it('reads an absent context as null, drawing no space badge', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1 };

    expect(normalizePlanRow(row).context).toBeNull();
  });

  it('reads a present context through unchanged', () => {
    const row: PlanBacklogTask = { id: 1, title: 'x', spaceId: 1, context: 'Personal task' };

    expect(normalizePlanRow(row).context).toBe('Personal task');
  });
});

describe('defaultPlanGroup', () => {
  it('opens the first pile, in order, that has anything in it', () => {
    const backlog = {
      overdue: [],
      today: [{ id: 1, title: 'Due today', spaceId: 1 }],
      week: [{ id: 2, title: 'Due this week', spaceId: 1 }],
      undated: [],
    };

    expect(defaultPlanGroup(backlog)).toBe('today');
  });

  it('opens Today even when overdue has rows', () => {
    const backlog = {
      overdue: [{ id: 1, title: 'Late', spaceId: 1 }],
      today: [{ id: 2, title: 'Due today', spaceId: 1 }],
      week: [],
      undated: [],
    };

    expect(defaultPlanGroup(backlog)).toBe('today');
  });

  it('opens overdue when Today is empty', () => {
    const backlog = {
      overdue: [{ id: 1, title: 'Late', spaceId: 1 }],
      today: [],
      week: [],
      undated: [],
    };

    expect(defaultPlanGroup(backlog)).toBe('overdue');
  });

  it('falls back to the first tab when the whole plate is empty', () => {
    const backlog = { overdue: [], today: [], week: [], undated: [] };

    expect(defaultPlanGroup(backlog)).toBe('overdue');
  });
});

describe('planRowMatches', () => {
  const row: PlanBacklogTask = { id: 1, title: 'Write the funder report', spaceId: 1, context: 'Grants board' };

  it('matches everything on an empty query', () => {
    expect(planRowMatches(row, '')).toBe(true);
    expect(planRowMatches(row, '   ')).toBe(true);
  });

  it('matches the title, case-insensitively', () => {
    expect(planRowMatches(row, 'FUNDER')).toBe(true);
  });

  it('matches the context/space label, not only the title', () => {
    expect(planRowMatches(row, 'grants')).toBe(true);
  });

  it('does not match text present in neither the title nor the context', () => {
    expect(planRowMatches(row, 'invoice')).toBe(false);
  });
});

// Fix batch C — finding C4.
describe('planRowDurationSaid', () => {
  it('floors at "0h" for zero, negative, or non-finite minutes', () => {
    expect(planRowDurationSaid(0, 'h', 'm')).toBe('0h');
    expect(planRowDurationSaid(-5, 'h', 'm')).toBe('0h');
    expect(planRowDurationSaid(NaN, 'h', 'm')).toBe('0h');
  });

  it('draws minutes alone under an hour', () => {
    expect(planRowDurationSaid(45, 'h', 'm')).toBe('45m');
  });

  it('draws a bare hour figure with no remainder', () => {
    expect(planRowDurationSaid(120, 'h', 'm')).toBe('2h');
  });

  it('draws hours and minutes together', () => {
    expect(planRowDurationSaid(90, 'h', 'm')).toBe('1h 30m');
  });

  it('rounds a fractional minute rather than truncating it', () => {
    expect(planRowDurationSaid(89.6, 'h', 'm')).toBe('1h 30m');
  });
});

describe('planRowFillPercent', () => {
  it('is 0 with no estimate, whatever is planned', () => {
    expect(planRowFillPercent(0, 999)).toBe(0);
  });

  it('is the planned share of the estimate, rounded', () => {
    expect(planRowFillPercent(60, 30)).toBe(50);
  });

  it('caps at 100 when more is planned than estimated', () => {
    expect(planRowFillPercent(60, 90)).toBe(100);
  });
});

describe('planRowSaid', () => {
  it('composes "planned of estimate" when there is an estimate, whatever is planned so far', () => {
    expect(planRowSaid(90, 30, WORDS)).toBe('30m of 1h 30m planned');
  });

  it('floors the planned half at "0h" when nothing has been set aside yet', () => {
    expect(planRowSaid(90, 0, WORDS)).toBe('0h of 1h 30m planned');
  });

  it('composes "planned" alone when there is no estimate but something is planned', () => {
    expect(planRowSaid(0, 45, WORDS)).toBe('45m planned');
  });

  it('says nothing when there is neither an estimate nor anything planned', () => {
    expect(planRowSaid(0, 0, WORDS)).toBe('');
  });
});

describe('sortPlanBacklogRows', () => {
  const rows: PlanBacklogTask[] = [
    { id: 1, title: 'First', spaceId: 1 },
    { id: 2, title: 'Second', spaceId: 1 },
    { id: 3, title: 'Third', spaceId: 1 },
  ];

  it('leaves an all-unsettled pile in its own order', () => {
    const sorted = sortPlanBacklogRows(rows, {}, { 1: 0, 2: 1, 3: 2 });

    expect(sorted.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it('sinks a settled row to the foot, keeping the rest in their own order', () => {
    const sorted = sortPlanBacklogRows(rows, { 1: true }, { 1: 0, 2: 1, 3: 2 });

    expect(sorted.map((row) => row.id)).toEqual([2, 3, 1]);
  });

  it('sinks every settled row, ordering the settled half by its own planOrder too', () => {
    const sorted = sortPlanBacklogRows(rows, { 1: true, 3: true }, { 1: 0, 2: 1, 3: 2 });

    expect(sorted.map((row) => row.id)).toEqual([2, 1, 3]);
  });

  it('does not mutate the input array', () => {
    const copy = [...rows];

    sortPlanBacklogRows(rows, { 1: true }, { 1: 0, 2: 1, 3: 2 });

    expect(rows).toEqual(copy);
  });

  it('treats a task id absent from order as position 0, never throwing', () => {
    const sorted = sortPlanBacklogRows(rows, {}, {});

    expect(sorted.map((row) => row.id)).toEqual([1, 2, 3]);
  });
});

// batch: `usePlanRowMenuSeams` coverage — pinning the two length functions
// `wantedMinutesFor()` and `remainingMinutesFor()` deliberately disagree on,
// per this file's own top-of-function docblocks.
describe('wantedMinutesFor', () => {
  it('is 0 when the estimate is absent, 0, negative, or non-finite', () => {
    expect(wantedMinutesFor(undefined, 0)).toBe(0);
    expect(wantedMinutesFor(0, 0)).toBe(0);
    expect(wantedMinutesFor(-10, 0)).toBe(0);
    expect(wantedMinutesFor(NaN, 0)).toBe(0);
  });

  it('is estimate - planned — NO snapping, NO minimum', () => {
    // Not 5 (MIN_MINUTES) and not 10 (the nearest multiple of 5 either side) —
    // this is `plan-at.js`'s own `wantedFor()`, ported whole; the modal's own
    // length field is what turns a 0 into a floor, not this function.
    expect(wantedMinutesFor(7, 0)).toBe(7);
    expect(wantedMinutesFor(90, 30)).toBe(60);
  });

  it('floors at 0, never negative, when planned meets or exceeds the estimate', () => {
    expect(wantedMinutesFor(30, 30)).toBe(0);
    expect(wantedMinutesFor(30, 45)).toBe(0);
  });

  it('treats an absent, negative, or non-finite planned as 0, never subtracting it', () => {
    expect(wantedMinutesFor(20, undefined)).toBe(20);
    expect(wantedMinutesFor(20, -5)).toBe(20);
    expect(wantedMinutesFor(20, NaN)).toBe(20);
  });
});

describe('remainingMinutesFor', () => {
  it('is max(MIN_MINUTES, snap(estimate - planned)) when there is a positive estimate', () => {
    expect(remainingMinutesFor(120, 40, 60)).toBe(80);
  });

  it('floors at MIN_MINUTES (5) rather than answering something shorter', () => {
    expect(remainingMinutesFor(10, 9, 60)).toBe(5);
    expect(remainingMinutesFor(10, 9, 60)).toBe(MIN_MINUTES);
  });

  it('snaps a value off the 5-minute grid to the grid, not to whatever the subtraction happened to leave', () => {
    expect(remainingMinutesFor(97, 0, 60)).toBe(snap(97 - 0));
    expect(remainingMinutesFor(97, 0, 60)).not.toBe(97);
  });

  it('treats a negative or non-finite planned as 0, the same floor wantedMinutesFor keeps', () => {
    expect(remainingMinutesFor(60, -10, 60)).toBe(snap(60));
    expect(remainingMinutesFor(60, NaN, 60)).toBe(snap(60));
  });

  it('falls back to snap(composed) when there is no estimate and composed is at least MIN_MINUTES', () => {
    expect(remainingMinutesFor(0, 0, 42)).toBe(snap(42));
    expect(remainingMinutesFor(undefined, undefined, 42)).toBe(snap(42));
  });

  it('falls back to DEFAULT_MINUTES (60) when there is no estimate and composed is null, 0, under MIN_MINUTES, or non-finite', () => {
    expect(remainingMinutesFor(0, 0, null)).toBe(DEFAULT_MINUTES);
    expect(remainingMinutesFor(0, 0, 0)).toBe(DEFAULT_MINUTES);
    expect(remainingMinutesFor(0, 0, 3)).toBe(DEFAULT_MINUTES);
    expect(remainingMinutesFor(0, 0, NaN)).toBe(DEFAULT_MINUTES);
    expect(DEFAULT_MINUTES).toBe(60);
  });
});

describe('wantedMinutesFor vs remainingMinutesFor — deliberately different arithmetic', () => {
  it('disagree on an unestimated task: wantedMinutesFor floors at 0 and leaves the 5-minute default to the modal’s own field, while remainingMinutesFor is about to book a real block and falls back to the clock’s composed default instead', () => {
    // `planRow.ts`'s own docblock, verbatim: "'nobody has estimated' answers
    // 0, and the window's own length field turns that into MIN_MINUTES when
    // it fills itself in... remainingMinutesFor() answers a length that is
    // about to be BOOKED with no further question asked, so it snaps to the
    // grid and falls back to the clock's own composed default instead."
    const estimate = 0;
    const planned = 0;
    const composed = 60;

    expect(wantedMinutesFor(estimate, planned)).toBe(0);
    expect(remainingMinutesFor(estimate, planned, composed)).toBe(60);
    expect(wantedMinutesFor(estimate, planned)).not.toBe(remainingMinutesFor(estimate, planned, composed));
  });

  it('disagree on a small positive estimate too: wantedMinutesFor answers the raw subtraction, remainingMinutesFor floors it at MIN_MINUTES', () => {
    expect(wantedMinutesFor(7, 0)).toBe(7);
    expect(remainingMinutesFor(7, 0, 60)).toBe(MIN_MINUTES);
    expect(wantedMinutesFor(7, 0)).not.toBe(remainingMinutesFor(7, 0, 60));
  });
});
