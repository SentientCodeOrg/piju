/**
 * The arithmetic behind `/mine`'s windowed list — pure, Tier A, no React and
 * no renderer. `MineListView` reads it to decide what to mount;
 * `resources/js/web/app/mine/WindowedMineList.tsx` reads the SAME functions to
 * decide what to ask for, which is the only reason the two can never disagree
 * about which item index is which row.
 *
 * ⚠️ WHY THERE IS NO `FlatList` HERE. react-native-web ships `FlatList`,
 * `SectionList` and `VirtualizedList`, and all three own their own vertical
 * scroll container. `/mine` already has one — `.tasks-pane`
 * (`resources/css/app-shell.css:65-100`, "THE ONE SCROLL CONTAINER ON THE
 * PAGE"), whose `position: relative` is what stopped the window itself from
 * scrolling and which every other Blade page and React screen shares. Handing
 * the vertical scroll to a list component means either two nested vertical
 * scrollers (a defect) or switching that rule off for this page in a shared
 * stylesheet. So the pane keeps the scroll and this module keeps the
 * arithmetic: the host watches the pane and hands `MineListView` a
 * `MineListWindow`, and the list draws spacers where the unmounted items would
 * have been. `scrollHeight` therefore stays honest — which is exactly what
 * `resources/js/web/drag/helpers.ts`'s autoscroll needs (`nudge`/`nudgeWindow` assume nothing about how
 * many rows are mounted, only that the scroller's extent is true).
 *
 * ⚠️ ONE FLAT INDEX SPACE, SECTION HEADS INCLUDED. A section head is an item
 * with an index exactly like a row, in the order `MineListView` draws them —
 * head, then that group's rows, then the next group's head. It scrolls out of
 * the window like anything else. What is NOT an item is the column head row,
 * which is drawn once above every group and stays mounted: it is the width
 * contract every row aligns to, and unmounting it would leave the table with
 * nothing to be as wide as.
 *
 * ⚠️ THE GROUP BOXES SURVIVE, AND THAT IS WHY THIS IS NOT ONE FLAT `map`.
 * `app.css:7513-7538` reveals a section's count pill on `:hover` of the whole
 * SECTION — "HOVER ON THE SECTION, not on the head", its own comment says,
 * because the pointer is on the rows for as long as somebody is reading them
 * — which `MineListView` answers with `onPointerEnter`/`onPointerLeave` on a
 * per-group `View`. Flattening the groups away (which is all a `FlatList`
 * could do with them) would delete that box and the hover with it. So the
 * window is computed over one global index space and RENDERED inside the
 * group boxes that already exist: `leading[g]`/`trailing[g]` are that group's
 * own blank space, and the boxes themselves are never unmounted.
 *
 * ⚠️ AN ESTIMATE IS ONLY EVER USED FOR AN ITEM NOBODY HAS MEASURED. Every
 * mounted item is measured by the host and remembered by key; an item that has
 * never been on screen stands at `MINE_ROW_HEIGHT` / `MINE_SECTION_HEAD_HEIGHT`
 * below. Those two constants are not guesses — they are `MineListRow`'s own
 * `minHeight: 36` and `MineSectionHead`'s own `minHeight: 32`, and every cell
 * on this page draws `numberOfLines={1}`, so a top-level row cannot wrap and
 * cannot be taller than its floor. A wrong estimate can therefore only make
 * the scrollbar slightly the wrong length, and it CANNOT leave a gap or an
 * overlap: `leading + (what is mounted) + trailing` is the same sum whatever
 * the numbers in it are, which `MineListWindow.test.ts` asserts directly.
 */

/**
 * What this module needs of a group to place it — structurally satisfied by
 * `MineListView`'s own `MineListGroupShape`, and deliberately NOT imported
 * from it: a type-only import back from the view would make the two modules
 * circular for no gain, and the host (Tier B) would then have to reach through
 * the view's module to describe its own input.
 */
export interface MineListWindowGroup {
  key: string;
  rows: ReadonlyArray<{ id: number }>;
  /**
   * Whether this group draws the `+ Add task` row under its last one —
   * `list.blade.php:1071`'s `@if ($canEdit && $isSectionHeading)`.
   *
   * ⚠️ IT IS A GROUP'S OWN FACT AND NOT A LIST-WIDE ONE, because Blade's gate
   * is per heading: a derived bucket ("Overdue", an assignee) gets no add row,
   * for the reason that view states in its own words — *"add a task to
   * Overdue" would have to invent a deadline*. Absent reads as `false`, so
   * every fixture written before stage 2 flattens exactly as it did.
   */
  hasAdd?: boolean;
}

/**
 * One drawable thing in the list, in draw order.
 *
 * `key` is stable across renders and unique across the whole list — a task can
 * legitimately appear under two groups at once (grouped by label, a task
 * wearing two labels is in both buckets), so a row's key names its group as
 * well as its id. The host stores measured heights under exactly this key.
 *
 * ⚠️ AN ADD-ROW IS A THIRD `kind`, NOT A SPECIAL CASE. Stage 2's inline "+"
 * row belongs in this union beside `section` and `row` and is pushed by
 * `flattenMineList` at the position `MineListView` draws it (after a group's
 * last row); everything below — offsets, spacers, the range search — already
 * treats an item as "a key and a height" and needs no further change.
 */
export type MineListItem =
  | { kind: 'section'; key: string; groupKey: string; groupIndex: number }
  | { kind: 'row'; key: string; groupKey: string; groupIndex: number; rowIndex: number }
  | { kind: 'add'; key: string; groupKey: string; groupIndex: number };

/**
 * Which slice of the flattened list is mounted, and how much blank space
 * stands in for the rest — one `leading`/`trailing` pair per group, in
 * `groups` order.
 *
 * `lastIndex` is INCLUSIVE. "Nothing is mounted" is `firstIndex: 0,
 * lastIndex: -1`, which every loop below reads without a special case.
 */
export interface MineListWindow {
  firstIndex: number;
  lastIndex: number;
  /** Blank height standing in for group `g`'s items before `firstIndex`. */
  leading: number[];
  /** Blank height standing in for group `g`'s items after `lastIndex`. */
  trailing: number[];
}

/** `MineListRow`'s own `styles.row.minHeight`, which no cell can exceed — every one draws `numberOfLines={1}`. */
export const MINE_ROW_HEIGHT = 36;

/** `MineSectionHead`'s own `styles.head.minHeight`. */
export const MINE_SECTION_HEAD_HEIGHT = 32;

/**
 * The `+ Add task` row's floor — `app.css`'s `.tasks-list-add > td` padding
 * plus `.tasks-add-task`'s own box: 11.2 of row padding, the 1px top rule,
 * 14.4 of button padding, 2 of button border and an 18.48 line.
 *
 * ⚠️ A FLOOR AND NOT A MEASUREMENT, like every other constant here — the host
 * measures the real node and `mineItemHeight` prefers what it read.
 */
export const MINE_ADD_ROW_HEIGHT = 47;

/** `MineListView`'s own `styles.group.marginBottom` — flex items do not collapse margins, so it is exactly this, every group. */
export const MINE_GROUP_GAP = 14;

/**
 * How far past the visible band to keep mounted, in pixels, at each end.
 *
 * ⚠️ PIXELS RATHER THAN A ROW COUNT, because a section head is not a row
 * height and an expanded branch is neither. 600px is a bit under two 375px
 * phone viewports' worth of overscan at the top and the same at the bottom;
 * `resources/js/web/drag/helpers.ts`'s autoscroll band is 56px, so a drag that reaches the edge of the
 * pane always has mounted rows ahead of it to hit-test against.
 */
export const MINE_LIST_OVERSCAN = 600;

/**
 * The two handles the host measures against, named here rather than spelled
 * twice.
 *
 * ⚠️ A `testID` IS THE SEAM BETWEEN THE TIERS, AND IT IS THE ONLY ONE THERE
 * CAN BE. Tier A may not hand a DOM node upward (`TierAStaysPortableTest`
 * refuses the very type), and `onLayout` — the portable alternative — is
 * backed by a `ResizeObserver` jsdom does not have, which would put the
 * load-bearing half of a virtualiser somewhere no test in this tree can reach
 * it. So `MineListView` marks the top of its item flow and each mounted item,
 * and the host reads their rectangles: measurement is a Tier B question asked
 * with Tier B's tools, and both sides name the attribute from this one
 * constant.
 *
 * An item's own `key` follows the prefix verbatim, so the host recovers it by
 * slicing the prefix off.
 */
export const MINE_LIST_ITEM_TESTID = 'mine-list-item-';

/** A zero-height marker at the top of the item flow — offset zero for every number above. */
export const MINE_LIST_FLOW_TESTID = 'mine-list-flow';

/**
 * Every drawable thing, in the order `MineListView` draws it.
 *
 * ⚠️ AN EMPTY GROUP STILL CONTRIBUTES ITS HEAD. `MineWire::listGroupsBySection()`
 * deliberately keeps empty sections and `list.blade.php` draws one
 * `.tasks-list-section.is-empty` per group — see `MineListView`'s own
 * "finding 9" comment. A group with no rows is one item, not zero.
 */
export function flattenMineList(groups: readonly MineListWindowGroup[]): MineListItem[] {
  const items: MineListItem[] = [];

  groups.forEach((group, groupIndex) => {
    items.push({ kind: 'section', key: `section:${group.key}`, groupKey: group.key, groupIndex });

    group.rows.forEach((row, rowIndex) => {
      items.push({ kind: 'row', key: `row:${group.key}:${row.id}`, groupKey: group.key, groupIndex, rowIndex });
    });

    // ⚠️ AFTER THE ROWS, WHICH IS WHERE THE VIEW DRAWS IT — and it is ONE item
    // however the composer is standing. An open composer and the add row are
    // drawn inside a single wrapper (the composer above, the button hidden
    // below, `task-create.js`'s own `insertBefore(row, addRow)` +
    // `button.hidden = true`), so the flattening does not change under a
    // reader who is typing.
    if (group.hasAdd === true) {
      items.push({ kind: 'add', key: `add:${group.key}`, groupKey: group.key, groupIndex });
    }
  });

  return items;
}

/**
 * Do two flattenings name the same things in the same order?
 *
 * ⚠️ THIS IS WHAT MAKES THE WINDOW SURVIVE A CALLER THAT REBUILDS ITS PROPS.
 * `ListHost` passes `groups={buildGroups()}` — a fresh array on every render,
 * which is ordinary React and is not going to change. A host that keyed its
 * memo on that array's identity would flatten again on every render, get a new
 * item array every time, and decide on every render that the window it
 * computed a moment ago was computed for something else — which is a list that
 * never windows at all, under a green suite. Comparing keys costs the same
 * single pass the flattening did.
 */
export function sameMineList(a: readonly MineListItem[], b: readonly MineListItem[]): boolean {
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i += 1) {
    if (a[i].key !== b[i].key) return false;
  }

  return true;
}

/**
 * Where each group's own run starts in the flattened list — `starts[g]` is
 * group `g`'s section head, and its row `j` is `starts[g] + 1 + j`.
 *
 * ⚠️ THIS IS A SECOND WALK OVER THE SAME ARRAY AND THE TWO MUST NEVER DRIFT.
 * `MineListView` renders group by group, so it needs an index it can compute
 * without searching the flattened array for every row; the host flattens for
 * real. `MineListWindow.test.ts` pins the two together — for every group,
 * `flattenMineList(groups)[mineListStarts(groups)[g]]` is that group's own
 * section head — so a change to one that is not made to the other fails
 * rather than silently mounting the wrong rows.
 */
export function mineListStarts(groups: readonly MineListWindowGroup[]): number[] {
  const starts: number[] = [];
  let at = 0;

  for (const group of groups) {
    starts.push(at);
    // ⚠️ THE SAME SUM `flattenMineList` MAKES, AND THE TWO MOVE TOGETHER.
    // `MineListWindow.test.ts` walks both and compares; a change to one alone
    // is what that test exists to catch.
    at += 1 + group.rows.length + (group.hasAdd === true ? 1 : 0);
  }

  return starts;
}

/**
 * One item's height: what somebody measured, or an estimate for a row
 * nobody has.
 *
 * ⚠️ `averageRowHeight`, ADDED FOR "TEXT SIZE" (adversarial review) —
 * `MINE_ROW_HEIGHT` is a FLOOR (`MineListRow`'s own `minHeight: 36`), not a
 * ceiling: a row's text does not wrap (`numberOfLines={1}`), but at a larger
 * text size the line itself grows past that floor, so the constant alone
 * UNDERSTATES a real row the moment the reader's size is not the product's
 * own default. `mineListHeights()` below measures the real average of
 * whatever this render has already mounted and passes it down, so an
 * estimate for a row nobody has measured YET reflects the size actually in
 * force rather than the size the constant was written against; the
 * constant itself is still the fallback before anything at all is
 * measured, exactly as it always was.
 */
export function mineItemHeight(item: MineListItem, measured?: number, averageRowHeight?: number): number {
  // ⚠️ A MEASUREMENT OF 0 IS NOT A MEASUREMENT — a hidden ancestor, a first
  // jsdom pass, an element the host read before layout. `FileGrid.tsx` guards
  // its own `onLayout` width the same way, and for the same reason: fed
  // through, a zero collapses the whole offset table and the range search
  // then answers "everything is at the top".
  if (measured !== undefined && measured > 0) return measured;

  if (item.kind === 'section') return MINE_SECTION_HEAD_HEIGHT;
  if (item.kind === 'add') return MINE_ADD_ROW_HEIGHT;

  return averageRowHeight !== undefined && averageRowHeight > 0 ? averageRowHeight : MINE_ROW_HEIGHT;
}

/**
 * The measured average of every `'row'` item this render has a real height
 * for — `undefined` before the first measurement exists, which is
 * `mineItemHeight()`'s own signal to fall back to `MINE_ROW_HEIGHT`.
 *
 * ⚠️ `'row'` ONLY, NEVER A SECTION HEAD OR AN ADD ROW — the two already have
 * their own constant and their own kind of content; averaging a 32px head or
 * a 47px add-row into a task row's own estimate would answer a number that
 * describes neither.
 */
function averageMeasuredRowHeight(
  items: readonly MineListItem[],
  measured?: ReadonlyMap<string, number>
): number | undefined {
  if (measured === undefined) return undefined;

  let total = 0;
  let count = 0;

  for (const item of items) {
    if (item.kind !== 'row') continue;

    const height = measured.get(item.key);

    if (height !== undefined && height > 0) {
      total += height;
      count += 1;
    }
  }

  return count > 0 ? total / count : undefined;
}

/** Every item's height, in index order. */
export function mineListHeights(
  items: readonly MineListItem[],
  measured?: ReadonlyMap<string, number>
): number[] {
  const averageRowHeight = averageMeasuredRowHeight(items, measured);

  return items.map((item) =>
    mineItemHeight(item, measured === undefined ? undefined : measured.get(item.key), averageRowHeight)
  );
}

/**
 * The top of every item, plus the total, in the coordinate space whose zero is
 * the top of the FIRST group box — `offsets[i]` is item `i`'s top and
 * `offsets[items.length]` is the whole flow's height.
 *
 * ⚠️ `MINE_GROUP_GAP` IS FOLDED INTO THE LAST ITEM OF EACH GROUP, because the
 * gap is drawn as the group box's own `marginBottom` rather than as anything
 * an item owns. That makes `offsets[i+1] - offsets[i]` larger than item `i`'s
 * height for exactly one item per group — which is why the SPACERS below are
 * summed from `heights`, never differenced out of `offsets`. Mixing the two
 * would put 14px of a margin inside a group box and move every row under it.
 */
export function mineListOffsets(items: readonly MineListItem[], heights: readonly number[]): number[] {
  const offsets: number[] = new Array(items.length + 1);
  offsets[0] = 0;

  for (let i = 0; i < items.length; i += 1) {
    const lastOfGroup = i + 1 === items.length || items[i + 1].groupIndex !== items[i].groupIndex;

    offsets[i + 1] = offsets[i] + heights[i] + (lastOfGroup ? MINE_GROUP_GAP : 0);
  }

  return offsets;
}

/** The whole flow's height, including every group's trailing margin. */
export function mineListHeight(items: readonly MineListItem[], heights: readonly number[]): number {
  return mineListOffsets(items, heights)[items.length];
}

/**
 * Which items to mount for a visible band, and the blank space for the rest.
 *
 * `viewTop`/`viewBottom` are in the same coordinate space as `mineListOffsets`
 * — zero is the top of the first group box, and they are what the host works
 * out from the pane's own rectangle. They may be negative (the reader has not
 * scrolled down to the list yet) and they may run past the end (the reader is
 * at the bottom); neither needs a caller's guard.
 *
 * ⚠️ `groupCount` IS PASSED RATHER THAN DERIVED FROM `items`, because a run of
 * groups can end in empty ones whose items exist but whose index must still
 * have a spacer slot. `leading`/`trailing` are always exactly `groupCount`
 * long, so `MineListView` can index them by the group it is drawing without
 * checking.
 */
export function mineListWindow(
  items: readonly MineListItem[],
  heights: readonly number[],
  viewTop: number,
  viewBottom: number,
  groupCount: number,
  overscan: number = MINE_LIST_OVERSCAN
): MineListWindow {
  const leading: number[] = new Array(groupCount).fill(0);
  const trailing: number[] = new Array(groupCount).fill(0);

  if (items.length === 0) return { firstIndex: 0, lastIndex: -1, leading, trailing };

  const offsets = mineListOffsets(items, heights);
  const bandTop = viewTop - overscan;
  const bandBottom = viewBottom + overscan;

  let firstIndex = items.length;
  let lastIndex = -1;

  for (let i = 0; i < items.length; i += 1) {
    // An item is in the band when it starts before the band ends AND ends
    // after the band starts — the ordinary interval overlap, written out
    // rather than as two searches so that a zero-height item (a group whose
    // head measured 0 before layout) can never fall between them.
    if (offsets[i] < bandBottom && offsets[i + 1] > bandTop) {
      if (i < firstIndex) firstIndex = i;

      lastIndex = i;
    }
  }

  if (lastIndex < firstIndex) {
    firstIndex = 0;
    lastIndex = -1;
  }

  items.forEach((item, i) => {
    if (i < firstIndex) leading[item.groupIndex] += heights[i];
    else if (i > lastIndex) trailing[item.groupIndex] += heights[i];
  });

  return { firstIndex, lastIndex, leading, trailing };
}
