/**
 * The arithmetic behind the windowed list — flattening, offsets, and which
 * slice a scroll position asks for.
 *
 * ⚠️ THE ONE TEST THAT MATTERS IS THE SUM. Everything else here is a detail;
 * "leading + what is mounted + trailing is the group's whole height" is the
 * property that makes a wrong estimate cost a slightly wrong scrollbar instead
 * of a gap between two rows or one row drawn over another. It is asserted over
 * a sweep of scroll positions, with uneven heights, rather than at one
 * convenient offset.
 */

import { describe, expect, it } from 'vitest';

import {
  flattenMineList,
  mineItemHeight,
  mineListHeight,
  mineListHeights,
  mineListOffsets,
  mineListStarts,
  mineListWindow,
  sameMineList,
  MINE_ADD_ROW_HEIGHT,
  MINE_GROUP_GAP,
  MINE_LIST_OVERSCAN,
  MINE_ROW_HEIGHT,
  MINE_SECTION_HEAD_HEIGHT,
  type MineListItem,
  type MineListWindowGroup,
} from '../../../components/app/mine/MineListWindow';

function group(key: string, ids: number[], hasAdd = false): MineListWindowGroup {
  return { key, rows: ids.map((id) => ({ id })), hasAdd };
}

/** One group of `count` rows, keyed so several can sit side by side. */
function run(key: string, count: number, from = 1): MineListWindowGroup {
  return group(key, Array.from({ length: count }, (_unused, index) => from + index));
}

describe('flattenMineList — one index space, in the order MineListView draws', () => {
  it('interleaves each groups section head with that groups own rows, head first', () => {
    const items = flattenMineList([group('overdue', [1, 2]), group('later', [3])]);

    expect(items.map((item) => item.kind)).toEqual(['section', 'row', 'row', 'section', 'row']);
    expect(items.map((item) => item.groupKey)).toEqual(['overdue', 'overdue', 'overdue', 'later', 'later']);
  });

  it('gives an EMPTY group its head all the same — MineWire keeps empty sections and list.blade.php draws one per group', () => {
    const items = flattenMineList([group('overdue', []), group('later', [3])]);

    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ kind: 'section', groupKey: 'overdue' });
    expect(items[1]).toMatchObject({ kind: 'section', groupKey: 'later' });
    expect(items[2]).toMatchObject({ kind: 'row', groupKey: 'later' });
  });

  it('keys a row by its GROUP as well as its id, so one task in two buckets is two items — grouped by label, a task wearing two labels is in both', () => {
    const items = flattenMineList([group('urgent', [7]), group('home', [7])]);

    const keys = items.map((item) => item.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('row:urgent:7');
    expect(keys).toContain('row:home:7');
  });

  it('numbers each item with the group it belongs to, which is what the per-group spacers are summed by', () => {
    const items = flattenMineList([group('a', [1]), group('b', [2, 3])]);

    expect(items.map((item) => item.groupIndex)).toEqual([0, 0, 1, 1, 1]);
  });
});

describe('mineListStarts — the second walk, pinned to the first', () => {
  it("lands on every group's own section head — the drift guard: MineListView indexes by this while the host flattens for real", () => {
    const groups = [run('a', 3), run('b', 0), run('c', 2, 10)];
    const items = flattenMineList(groups);
    const starts = mineListStarts(groups);

    groups.forEach((one, index) => {
      expect(items[starts[index]]).toMatchObject({ kind: 'section', groupKey: one.key });
    });
  });

  it("puts group g's row j at starts[g] + 1 + j", () => {
    const groups = [run('a', 2), run('b', 3, 100)];
    const items = flattenMineList(groups);
    const starts = mineListStarts(groups);

    expect(items[starts[1] + 1 + 2]).toMatchObject({ kind: 'row', key: 'row:b:102' });
  });
});

describe('mineItemHeight — an estimate is only for something nobody measured', () => {
  const section: MineListItem = { kind: 'section', key: 'section:a', groupKey: 'a', groupIndex: 0 };
  const row: MineListItem = { kind: 'row', key: 'row:a:1', groupKey: 'a', groupIndex: 0, rowIndex: 0 };

  it('uses a real measurement when there is one', () => {
    expect(mineItemHeight(row, 91)).toBe(91);
  });

  it('DISCARDS a measurement of 0 — a hidden ancestor or a node read before layout, which fed through would collapse the whole offset table', () => {
    expect(mineItemHeight(row, 0)).toBe(MINE_ROW_HEIGHT);
  });

  it('does not use a rows floor for a section head — a section head is not a row height', () => {
    expect(mineItemHeight(section)).toBe(MINE_SECTION_HEAD_HEIGHT);
    expect(MINE_SECTION_HEAD_HEIGHT).not.toBe(MINE_ROW_HEIGHT);
  });

  /**
   * ⚠️ ADVERSARIAL REVIEW, "LARGER" TEXT SIZE — `MINE_ROW_HEIGHT` is a floor
   * measured at the product's own default size; at 125% the reader's real
   * rows measure taller than it, and an estimate that never learned that
   * would understate every unmounted row's own space.
   */
  it('falls back to the row constant with no measurement at all', () => {
    expect(mineItemHeight(row, undefined, undefined)).toBe(MINE_ROW_HEIGHT);
  });

  it('prefers the measured average over the constant once one is given', () => {
    expect(mineItemHeight(row, undefined, 44)).toBe(44);
  });

  it('ignores a zero or negative average the same way it ignores a zero measurement', () => {
    expect(mineItemHeight(row, undefined, 0)).toBe(MINE_ROW_HEIGHT);
  });

  it('never applies the row average to a section head or an add row', () => {
    const add: MineListItem = { kind: 'add', key: 'add:a', groupKey: 'a', groupIndex: 0 };

    expect(mineItemHeight(section, undefined, 90)).toBe(MINE_SECTION_HEAD_HEIGHT);
    expect(mineItemHeight(add, undefined, 90)).toBe(MINE_ADD_ROW_HEIGHT);
  });
});

describe('mineListHeights — the average of measured rows becomes the estimate for the rest', () => {
  it('estimates an unmeasured row from the average of the measured ones, not the bare constant', () => {
    const items = flattenMineList([group('a', [1, 2, 3])]);
    // `row:a:1` and `row:a:2` measured at 45px (a "larger" text-size row);
    // `row:a:3` is never measured and must fall back to their average, not
    // to `MINE_ROW_HEIGHT`.
    const measured = new Map([
      [items[1].key, 45],
      [items[2].key, 45],
    ]);

    const heights = mineListHeights(items, measured);

    expect(heights[3]).toBe(45);
  });

  it('falls back to MINE_ROW_HEIGHT when nothing has been measured yet', () => {
    const items = flattenMineList([group('a', [1, 2])]);

    const heights = mineListHeights(items, new Map());

    expect(heights[1]).toBe(MINE_ROW_HEIGHT);
    expect(heights[2]).toBe(MINE_ROW_HEIGHT);
  });

  it('never lets a section head or an add row into the row average', () => {
    const items = flattenMineList([group('a', [1], true)]);
    // The section head measured tall; if it leaked into the row average the
    // unmeasured add-row estimate below would be dragged toward it instead
    // of falling back to its own constant.
    const measured = new Map([[items[0].key, 200]]);

    const heights = mineListHeights(items, measured);

    expect(heights[2]).toBe(MINE_ADD_ROW_HEIGHT);
  });
});

describe('mineListOffsets — the group gap belongs BETWEEN groups', () => {
  it('adds the gap after a groups last item and nowhere inside it', () => {
    const items = flattenMineList([group('a', [1, 2]), group('b', [3])]);
    const heights = [10, 20, 30, 40, 50];
    const offsets = mineListOffsets(items, heights);

    expect(offsets[0]).toBe(0);
    expect(offsets[1]).toBe(10);
    expect(offsets[2]).toBe(30);
    // Group a's last item — and only here does the gap appear.
    expect(offsets[3]).toBe(60 + MINE_GROUP_GAP);
    expect(offsets[4]).toBe(60 + MINE_GROUP_GAP + 40);
    expect(offsets[5]).toBe(60 + MINE_GROUP_GAP + 90 + MINE_GROUP_GAP);
  });

  it('answers a total that counts every group gap — what the pane scrolls through', () => {
    const groups = [run('a', 2), run('b', 2, 10)];
    const items = flattenMineList(groups);
    const heights = mineListHeights(items);

    expect(mineListHeight(items, heights)).toBe(
      2 * MINE_SECTION_HEAD_HEIGHT + 4 * MINE_ROW_HEIGHT + 2 * MINE_GROUP_GAP
    );
  });
});

describe('mineListWindow — the sum that cannot leave a gap or an overlap', () => {
  const groups = [run('a', 40), run('b', 0), run('c', 60, 1000)];
  const items = flattenMineList(groups);

  /** Uneven on purpose: an expanded branch, a tall head, a normal row. */
  const heights = items.map((item, index) =>
    item.kind === 'section' ? 32 + (index % 3) * 7 : 36 + (index % 5) * 11
  );

  it('leading + what is mounted + trailing is EXACTLY the groups own height, at every scroll position', () => {
    const perGroup = [0, 1, 2].map((groupIndex) =>
      items.reduce((sum, item, index) => (item.groupIndex === groupIndex ? sum + heights[index] : sum), 0)
    );

    for (let top = -500; top < 6000; top += 137) {
      const range = mineListWindow(items, heights, top, top + 720, groups.length);

      [0, 1, 2].forEach((groupIndex) => {
        const mounted = items.reduce(
          (sum, item, index) =>
            item.groupIndex === groupIndex && index >= range.firstIndex && index <= range.lastIndex
              ? sum + heights[index]
              : sum,
          0
        );

        expect(range.leading[groupIndex] + mounted + range.trailing[groupIndex]).toBe(perGroup[groupIndex]);
      });
    }
  });

  it('mounts every item the visible band touches', () => {
    const offsets = mineListOffsets(items, heights);
    const top = 1500;
    const bottom = 2100;
    const range = mineListWindow(items, heights, top, bottom, groups.length);

    items.forEach((_item, index) => {
      const touches = offsets[index] < bottom && offsets[index + 1] > top;

      if (touches) {
        expect(index >= range.firstIndex && index <= range.lastIndex).toBe(true);
      }
    });
  });

  it('leaves a row a whole screen past the overscan band unmounted — the point of the exercise', () => {
    const range = mineListWindow(items, heights, 0, 720, groups.length, 200);

    expect(range.lastIndex).toBeLessThan(items.length - 1);
    expect(range.trailing[2]).toBeGreaterThan(0);
  });

  it('keeps the overscan band mounted on BOTH sides — a drag autoscrolling at the edge has rows ahead of it to hit-test', () => {
    const offsets = mineListOffsets(items, heights);
    const tight = mineListWindow(items, heights, 2000, 2600, groups.length, 0);
    const loose = mineListWindow(items, heights, 2000, 2600, groups.length, 600);

    expect(loose.firstIndex).toBeLessThan(tight.firstIndex);
    expect(loose.lastIndex).toBeGreaterThan(tight.lastIndex);
    expect(offsets[loose.firstIndex]).toBeLessThan(2000);
  });

  it('overscans by DEFAULT, not only when a caller asks — a band with no overscan mounts exactly what is on screen and every scroll tick is a fresh mount', () => {
    const offsets = mineListOffsets(items, heights);
    const range = mineListWindow(items, heights, 2000, 2600, groups.length);

    expect(MINE_LIST_OVERSCAN).toBeGreaterThan(0);
    expect(offsets[range.firstIndex]).toBeLessThan(2000 - 100);
    expect(offsets[range.lastIndex]).toBeGreaterThan(2600 + 100);
  });

  it('gives every group a spacer slot, empty groups included, so a caller can index by group without a guard', () => {
    const range = mineListWindow(items, heights, 4000, 4600, groups.length);

    expect(range.leading).toHaveLength(3);
    expect(range.trailing).toHaveLength(3);
    // Group b is empty of rows but still owns a head, and it is above this band.
    expect(range.leading[1]).toBeGreaterThan(0);
  });

  it('mounts NOTHING, without a special case, for a list with no items at all', () => {
    const range = mineListWindow([], [], 0, 720, 0);

    expect(range.firstIndex).toBe(0);
    expect(range.lastIndex).toBe(-1);
  });

  it('mounts the whole list when the band is taller than it is', () => {
    const range = mineListWindow(items, heights, 0, 99999, groups.length);

    expect(range.firstIndex).toBe(0);
    expect(range.lastIndex).toBe(items.length - 1);
    expect(range.leading.every((height) => height === 0)).toBe(true);
    expect(range.trailing.every((height) => height === 0)).toBe(true);
  });
});

describe('sameMineList — what keeps the window alive across a caller that rebuilds its props', () => {
  it('is true for two flattenings of equal groups built separately — ListHost calls buildGroups() on every render', () => {
    expect(sameMineList(flattenMineList([run('a', 3)]), flattenMineList([run('a', 3)]))).toBe(true);
  });

  it('is false when a row changes identity, even at the same length', () => {
    expect(sameMineList(flattenMineList([group('a', [1, 2])]), flattenMineList([group('a', [1, 3])]))).toBe(false);
  });

  it('is false when a row is appended — a fetch-more', () => {
    expect(sameMineList(flattenMineList([run('a', 3)]), flattenMineList([run('a', 4)]))).toBe(false);
  });
});
