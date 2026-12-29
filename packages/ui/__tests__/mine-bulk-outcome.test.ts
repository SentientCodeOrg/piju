import { expect, it } from 'vitest';

import { bulkOutcome } from '../mine-labels';

it('a bulk Delete says "deleted" in every language; the edits keep "updated"', () => {
  expect(bulkOutcome('en', 7, 0)).toBe('7 updated.');
  expect(bulkOutcome('en', 7, 0, true)).toBe('7 deleted.');
  expect(bulkOutcome('en', 5, 2, true)).toBe('5 deleted, 2 left alone.');
  expect(bulkOutcome('it', 7, 0, true)).toBe('7 eliminati.');
  expect(bulkOutcome('es', 5, 2, true)).toBe('5 eliminadas, 2 sin tocar.');
  expect(bulkOutcome('en', 0, 3, true)).toBe('Nothing could be changed.');
});
