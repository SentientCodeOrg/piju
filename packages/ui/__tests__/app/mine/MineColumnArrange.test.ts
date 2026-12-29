/**
 * `MineColumnArrange` — the pure half of `list-columns.js`, ported. Mirrors
 * `tests/js/tasks-list-columns.test.mjs`'s own cases for `move()`/`setHidden()`/
 * `encode()` where they translate directly, plus `mineColumnMoveStates()`,
 * which has no vanilla twin (that half lived inline in `refreshMenus()`).
 */

import { describe, expect, it } from 'vitest';

import {
  encodeColumns,
  MINE_COLUMN_HIDDEN_MARK,
  mineColumnMoveStates,
  moveColumn,
  setColumnHidden,
  type MineColumnArrangementEntry,
} from '../../../components/app/mine/MineColumnArrange';

function col(key: string, hidden = false): MineColumnArrangementEntry {
  return { key, hidden };
}

describe('moveColumn', () => {
  it('steps a column one place right, past nothing hidden', () => {
    const columns = [col('a'), col('b'), col('c')];

    expect(moveColumn(columns, 'a', 1)).toEqual([col('b'), col('a'), col('c')]);
  });

  it('steps a column one place left', () => {
    const columns = [col('a'), col('b'), col('c')];

    expect(moveColumn(columns, 'c', -1)).toEqual([col('a'), col('c'), col('b')]);
  });

  it('skips a hidden neighbour rather than landing on it', () => {
    const columns = [col('a'), col('b', true), col('c')];

    // 'a' moving right must land past 'b' (hidden) onto 'c'\'s old slot.
    expect(moveColumn(columns, 'a', 1)).toEqual([col('b', true), col('c'), col('a')]);
  });

  it('skips MULTIPLE hidden neighbours in one step', () => {
    const columns = [col('a'), col('b', true), col('c', true), col('d')];

    expect(moveColumn(columns, 'a', 1)).toEqual([col('b', true), col('c', true), col('d'), col('a')]);
  });

  it('no-ops at the right-most VISIBLE end, hidden trailing columns included', () => {
    const columns = [col('a'), col('b'), col('c', true)];

    const result = moveColumn(columns, 'b', 1);

    expect(result).toBe(columns); // same reference — see the function's own doc
  });

  it('no-ops at the left-most visible end', () => {
    const columns = [col('a'), col('b')];

    expect(moveColumn(columns, 'a', -1)).toBe(columns);
  });

  it('no-ops on an unknown key', () => {
    const columns = [col('a'), col('b')];

    expect(moveColumn(columns, 'zzz', 1)).toBe(columns);
  });

  it('preserves every other field on the moved element — not just {key, hidden}', () => {
    interface Rich extends MineColumnArrangementEntry {
      label: string;
    }

    const columns: Rich[] = [
      { key: 'a', hidden: false, label: 'Alpha' },
      { key: 'b', hidden: false, label: 'Beta' },
    ];

    const result = moveColumn(columns, 'a', 1);

    expect(result[1]).toEqual({ key: 'a', hidden: false, label: 'Alpha' });
  });
});

describe('setColumnHidden', () => {
  it('hides a column while two or more remain visible', () => {
    const columns = [col('a'), col('b'), col('c')];

    expect(setColumnHidden(columns, 'b', true)).toEqual([col('a'), col('b', true), col('c')]);
  });

  it('refuses to hide the LAST visible column', () => {
    const columns = [col('a', true), col('b'), col('c', true)];

    expect(setColumnHidden(columns, 'b', true)).toBe(columns);
  });

  it('keeps a shown column\'s POSITION rather than moving it to the end', () => {
    const columns = [col('a'), col('b', true), col('c')];

    expect(setColumnHidden(columns, 'b', false)).toEqual([col('a'), col('b'), col('c')]);
  });

  it('showing is never refused, however few are visible', () => {
    const columns = [col('a'), col('b', true)];

    expect(setColumnHidden(columns, 'b', false)).toEqual([col('a'), col('b')]);
  });

  it('no-ops on an unknown key', () => {
    const columns = [col('a'), col('b')];

    expect(setColumnHidden(columns, 'zzz', true)).toBe(columns);
  });

  it('preserves every other field on the retagged element', () => {
    interface Rich extends MineColumnArrangementEntry {
      label: string;
    }

    const columns: Rich[] = [
      { key: 'a', hidden: false, label: 'Alpha' },
      { key: 'b', hidden: false, label: 'Beta' },
    ];

    expect(setColumnHidden(columns, 'b', true)[1]).toEqual({ key: 'b', hidden: true, label: 'Beta' });
  });
});

describe('encodeColumns', () => {
  it('writes visible keys bare and hidden ones with a leading dash', () => {
    const columns = [col('due'), col('priority', true), col('assignee')];

    expect(encodeColumns(columns)).toEqual(['due', '-priority', 'assignee']);
  });

  it('uses the exported mark constant, not a hard-coded dash', () => {
    expect(MINE_COLUMN_HIDDEN_MARK).toBe('-');
    expect(encodeColumns([col('due', true)])[0]).toBe(`${MINE_COLUMN_HIDDEN_MARK}due`);
  });

  it('encodes an empty list as an empty list', () => {
    expect(encodeColumns([])).toEqual([]);
  });

  it('preserves draw order', () => {
    expect(encodeColumns([col('c'), col('a'), col('b')])).toEqual(['c', 'a', 'b']);
  });
});

describe('mineColumnMoveStates', () => {
  it('disables left only on the first visible column, right only on the last', () => {
    const states = mineColumnMoveStates([col('a'), col('b'), col('c')]);

    expect(states.a).toEqual({ disabledLeft: true, disabledRight: false, hideDisabled: false });
    expect(states.b).toEqual({ disabledLeft: false, disabledRight: false, hideDisabled: false });
    expect(states.c).toEqual({ disabledLeft: false, disabledRight: true, hideDisabled: false });
  });

  it('a single visible column is disabled on BOTH sides, and hide is disabled', () => {
    const states = mineColumnMoveStates([col('a')]);

    expect(states.a).toEqual({ disabledLeft: true, disabledRight: true, hideDisabled: true });
  });

  it('first/last skip hidden columns — a hidden column is neither', () => {
    const states = mineColumnMoveStates([col('a', true), col('b'), col('c', true)]);

    expect(states.b).toEqual({ disabledLeft: true, disabledRight: true, hideDisabled: true });
    // The hidden ones still get an entry (a heading might ask before it is
    // shown again), computed against the same first/last.
    expect(states.a.disabledLeft).toBe(false);
    expect(states.c.disabledRight).toBe(false);
  });

  it('hideDisabled is the SAME value for every column, hidden or not — two visible, one already hidden', () => {
    const states = mineColumnMoveStates([col('a'), col('b'), col('c', true)]);

    expect(states.a.hideDisabled).toBe(false);
    expect(states.b.hideDisabled).toBe(false);
    // 'c' is itself hidden, but the flag still answers the SAME question
    // ("would hiding one more be refused") rather than "is THIS one hidden".
    expect(states.c.hideDisabled).toBe(false);
  });

  it('two visible columns: hiding either is still allowed', () => {
    const states = mineColumnMoveStates([col('a'), col('b')]);

    expect(states.a.hideDisabled).toBe(false);
    expect(states.b.hideDisabled).toBe(false);
  });

  it('an empty list answers an empty map, not a throw', () => {
    expect(mineColumnMoveStates([])).toEqual({});
  });
});
