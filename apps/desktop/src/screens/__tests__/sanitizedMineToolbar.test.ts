import { expect, it } from 'vitest';
import { UNASSIGNED } from '@piju/core/view/search';
import { sanitizedMineToolbar } from '../DesktopWork';

// A space's "Mine" quick filter and assignee select write `assigneeId`; a
// restart reads the saved toolbar back through this function. My Tasks
// retired the filter, so its own saved one is dropped.
it("keeps a space's saved assignee filter across a restart, and drops My Tasks' retired one", () => {
  expect(sanitizedMineToolbar({ narrow: { assigneeId: 7 } }, true).narrow?.assigneeId).toBe(7);
  expect(sanitizedMineToolbar({ narrow: { assigneeId: UNASSIGNED } }, true).narrow?.assigneeId).toBe(UNASSIGNED);
  expect(sanitizedMineToolbar({ narrow: { assigneeId: 'x' } }, true).narrow?.assigneeId).toBeUndefined();
  expect(sanitizedMineToolbar({ narrow: { assigneeId: 7 } }).narrow?.assigneeId).toBeUndefined();
});

it('keeps a saved kind filter only when it is one of the three kinds', () => {
  expect(sanitizedMineToolbar({ narrow: { kind: 'milestone' } }).narrow?.kind).toBe('milestone');
  expect(sanitizedMineToolbar({ narrow: { kind: 'epic' } }).narrow?.kind).toBeUndefined();
});
