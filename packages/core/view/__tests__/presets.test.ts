import { expect, it } from 'vitest';
import { PRESETS, presetsFor } from '../presets';
import { readViewState } from '../mine';

it('offers each screen only its own smart lists', () => {
  const keys = (kind: 'mine' | 'board') => presetsFor(kind).map((one) => one.key);

  expect(keys('mine')).toContain('pinned');
  expect(keys('mine')).toContain('held');
  expect(keys('mine')).not.toContain('waiting');
  expect(keys('board')).toContain('waiting');
  expect(keys('board')).not.toContain('pinned');
  expect(keys('board')).not.toContain('held');
  // "Just my tasks" is a board's: My tasks has no assignee filter.
  expect(keys('mine')).not.toContain('mine');
  expect(keys('board')).toContain('mine');
});

it('has unique keys and a state each screen reads back', () => {
  expect(new Set(PRESETS.map((one) => one.key)).size).toBe(PRESETS.length);

  for (const one of PRESETS) {
    const { narrow } = readViewState(one.state, 7);
    expect(Object.values(narrow).some((value) => value != null && value !== false)).toBe(true);
  }
});
