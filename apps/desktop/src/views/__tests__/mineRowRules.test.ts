import { describe, expect, it } from 'vitest';
import { assignOptions, assignablePeople, canEditFrom, mayEdit, quickDates } from '../mineRowRules';

describe('quickDates', () => {
  it('a Saturday is its own weekend', () => {
    expect(quickDates('2026-09-05')).toEqual({ today: '2026-09-05', tomorrow: '2026-09-06', weekend: '2026-09-05', monday: '2026-09-07', week: '2026-09-12' });
  });

  it('a Sunday is its own weekend, and Monday is tomorrow', () => {
    expect(quickDates('2026-09-06')).toMatchObject({ weekend: '2026-09-06', monday: '2026-09-07' });
  });

  it('a weekday looks ahead to Saturday and the next Monday', () => {
    expect(quickDates('2026-09-02')).toMatchObject({ weekend: '2026-09-05', monday: '2026-09-07' });
    // A Monday's "Next Monday" is a week on, never itself.
    expect(quickDates('2026-09-07')).toMatchObject({ weekend: '2026-09-12', monday: '2026-09-14' });
  });
});

describe('assignablePeople', () => {
  const me = { id: 501, name: 'Reader' };
  const team = [{ id: 501, name: 'Reader', initials: 'R' }, { id: 502, name: 'Ada', initials: 'A' }];

  it('offers the reader alone on their personal board, initials looked up from the team', () => {
    expect(assignablePeople(true, me, team)).toEqual([{ id: 501, name: 'Reader', initials: 'R', avatar: null }]);
    expect(assignablePeople(true, null, team)).toEqual([]);
  });

  it('offers the workspace\'s people on a team board', () => {
    expect(assignablePeople(false, me, team)).toEqual(team.map(person => ({ ...person, avatar: null })));
  });

  it('puts Unassigned first', () => {
    expect(assignOptions([me], 'Unassigned')).toEqual([{ id: null, name: 'Unassigned', initials: null, avatar: null }, me]);
  });
});

describe('canEditFrom / mayEdit', () => {
  it('editor and owner edit; commenter and viewer do not; no roles is "cannot say"', () => {
    expect(canEditFrom(['viewer', 'editor'])).toBe(true);
    expect(canEditFrom(['owner'])).toBe(true);
    expect(canEditFrom(['commenter', 'viewer'])).toBe(false);
    expect(canEditFrom(null)).toBeNull();
  });

  it('offers a write unless the answer is a firm no', () => {
    expect([mayEdit(true), mayEdit(null), mayEdit(undefined), mayEdit(false)]).toEqual([true, true, true, false]);
  });
});
