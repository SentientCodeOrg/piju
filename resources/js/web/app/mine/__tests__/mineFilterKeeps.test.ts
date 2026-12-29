/**
 * `mineFilterKeeps` — the hoisted page-state gatherer, stage 6's fix round.
 * `MineSearchBox.tsx` shipped the first, correct copy (`keepsParams()`,
 * including the calendar window); `FilterPicker.tsx` built a second,
 * narrower one that drops it. Every test below is written against THAT
 * failure mode specifically: a passing suite here proves the calendar
 * window survives a filter/sort/group change, not merely that the ordinary
 * four keys do.
 */

import { describe, expect, it } from 'vitest';

import { mineFilterKeeps } from '../mineFilterKeeps';
import type { MineCalendarWindow, MineFilters, MineGrouping, MineProps, MineSort } from '../props';

const EMPTY_FILTERS: MineFilters = {
  assignee: null,
  creator: null,
  priority: null,
  kind: null,
  label: null,
  search: null,
  hideDone: false,
  pinned: false,
  held: false,
  due: null,
  created: null,
  modified: null,
  completed: null,
  space: null,
  workspace: null,
  field: null,
  fieldOp: null,
  fieldValue: null,
  fieldType: null,
  fieldIds: [],
};

const MANUAL_SORT: MineSort = { key: 'manual', direction: 'asc', sorts: [] };
const SECTION_GROUPING: MineGrouping = { key: 'section' };

const WEEK_WINDOW: MineCalendarWindow = {
  mode: 'week',
  anchor: '2026-09-14T00:00:00.000000Z',
  gridStart: '2026-09-07T00:00:00.000000Z',
  gridEnd: '2026-09-13T00:00:00.000000Z',
  span: 7,
  now: null as unknown as string,
};

/** A narrow, deliberate fixture — only the keys `mineFilterKeeps` ever reads, cast the same way `MineSearchBox.test.tsx`'s own `basePage()` does. */
function page(overrides: Record<string, unknown> = {}): MineProps {
  return {
    view: 'board',
    scope: 'all',
    sort: MANUAL_SORT,
    filters: EMPTY_FILTERS,
    grouping: SECTION_GROUPING,
    ...overrides,
  } as unknown as MineProps;
}

describe('mineFilterKeeps — view/scope/sort/group', () => {
  it('omits view for the board — the bare, unnamed view', () => {
    expect(mineFilterKeeps(page({ view: 'board' })).view).toBeUndefined();
  });

  it('names the view for list/calendar/timeline', () => {
    expect(mineFilterKeeps(page({ view: 'list' })).view).toBe('list');
    expect(mineFilterKeeps(page({ view: 'timeline' })).view).toBe('timeline');
  });

  it('omits scope for "all", names it otherwise', () => {
    expect(mineFilterKeeps(page({ scope: 'all' })).scope).toBeUndefined();
    expect(mineFilterKeeps(page({ scope: 'assigned' })).scope).toBe('assigned');
  });

  it('renders the sort stack through TaskSort::toParam()\'s own shape', () => {
    const sort: MineSort = { key: 'due', direction: 'asc', sorts: [{ key: 'due', direction: 'asc' }, { key: 'priority', direction: 'desc' }] };

    expect(mineFilterKeeps(page({ sort })).sort).toBe('due,priority:desc');
  });

  it('renders the grouping — empty string for sections, the key otherwise', () => {
    expect(mineFilterKeeps(page({ grouping: SECTION_GROUPING })).group).toBe('');
    expect(mineFilterKeeps(page({ grouping: { key: 'assignee' } })).group).toBe('assignee');
  });

  it('carries every set filter through, minus q', () => {
    const filters: MineFilters = { ...EMPTY_FILTERS, assignee: 'me', hideDone: true, space: 3 as unknown as MineFilters['space'] };
    const params = mineFilterKeeps(page({ filters }));

    expect(params.assignee).toBe('me');
    expect(params.done).toBe('hide');
    expect(params.space).toBe(3);
    expect(params).not.toHaveProperty('q');
  });
});

describe('mineFilterKeeps — the calendar window (the defect FilterPicker.tsx\'s own keeps() reproduces)', () => {
  it('carries no calendar keys at all off the calendar view', () => {
    const params = mineFilterKeeps(page({ view: 'list' }));

    expect(params.cal).toBeUndefined();
    expect(params.month).toBeUndefined();
    expect(params.week).toBeUndefined();
    expect(params.day).toBeUndefined();
    expect(params.span).toBeUndefined();
    expect(params.year).toBeUndefined();
  });

  it('carries the week window through ON the calendar view — the exact case a narrower gatherer drops', () => {
    const params = mineFilterKeeps(page({ view: 'calendar', calendar: WEEK_WINDOW }));

    expect(params.view).toBe('calendar');
    expect(params.cal).toBe('week');
    expect(params.week).toBe('2026-09-07');
    // Proof the OTHER four keys still ride beside it — this is a MERGE, not
    // a replacement.
    expect(params.group).toBe('');
  });

  it('carries the day window\'s two keys (day AND span), not just one', () => {
    const days: MineCalendarWindow = { mode: 'days', anchor: '2026-09-10T00:00:00.000000Z', gridStart: '2026-09-10', gridEnd: '2026-09-12', span: 3, now: null as unknown as string };
    const params = mineFilterKeeps(page({ view: 'calendar', calendar: days }));

    expect(params.cal).toBe('days');
    expect(params.day).toBe('2026-09-10');
    expect(params.span).toBe('3');
  });

  it('carries the year window\'s own key', () => {
    const year: MineCalendarWindow = { mode: 'year', anchor: '2026-01-01T00:00:00.000000Z', gridStart: '2026-01-01', gridEnd: '2026-12-31', span: 1, now: null as unknown as string };
    const params = mineFilterKeeps(page({ view: 'calendar', calendar: year }));

    expect(params.cal).toBe('year');
    expect(params.year).toBe('2026');
  });

  it('carries the month window\'s own key — the default mode', () => {
    const month: MineCalendarWindow = { mode: 'month', anchor: '2026-09-01T00:00:00.000000Z', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 3, now: null as unknown as string };
    const params = mineFilterKeeps(page({ view: 'calendar', calendar: month }));

    expect(params.cal).toBe('month');
    expect(params.month).toBe('2026-09');
  });
});
