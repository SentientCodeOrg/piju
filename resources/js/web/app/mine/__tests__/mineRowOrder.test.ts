/**
 * `/mine`'s row arithmetic — every rule `list-dnd.js` states, asserted without
 * a document, plus the two this port adds for a WINDOWED list.
 *
 * ⚠️ THE THREE-STATE TESTS ARE THE ONES A BROWSER WOULD OTHERWISE FIND.
 * `data-can-arrange` absent means YES and `'0'` means no; `data-section-id`
 * absent is a derived bucket and `''` is the unsectioned one. Both were read as
 * booleans at some point in this product's life and both cost a bug.
 *
 * ⚠️ AND `indexBetween`/`neighboursIn` ARE THE WINDOWING PAIR. The document can
 * only name the MOUNTED row above and below a drop; the caller's own group is
 * what says where that is and what pair to send. A test that fed the pair
 * straight into the payload would pass here and post "the head of the group"
 * for every drop at the top of the mounted band.
 */

import { describe, expect, it } from 'vitest';

import {
  adjacentGroup,
  applyRowPlan,
  dropMeaning,
  inNestBand,
  indentRefusal,
  indexBetween,
  insertRowAt,
  keyStep,
  mayArrange,
  mayDrag,
  mayNestOnRow,
  mayNestUnder,
  moveRowTo,
  neighboursIn,
  nestOffer,
  orderRowsBy,
  sameRowOrder,
  NO_ROW_FACTS,
  type MineRowFacts,
  type MineRowGroupRef,
} from '../mineRowOrder';

function row(facts: Partial<MineRowFacts>): MineRowFacts {
  return { ...NO_ROW_FACTS, ...facts };
}

function group(over: Partial<MineRowGroupRef>): MineRowGroupRef {
  return { key: 'k', sectionId: '1', role: 'section', collapsed: false, ids: [], ...over };
}

describe('mayArrange — list-dnd.js:825-827', () => {
  it('reads an ABSENT attribute as yes — a spaces own page draws one board', () => {
    expect(mayArrange(row({}))).toBe(true);
  });

  it('reads "1" as yes and "0" as no', () => {
    expect(mayArrange(row({ canArrange: '1' }))).toBe(true);
    expect(mayArrange(row({ canArrange: '0' }))).toBe(false);
  });
});

describe('mayDrag — list-dnd.js:835-849', () => {
  it('lets an ordinary row go', () => {
    expect(mayDrag(row({ canEdit: '1', canArrange: '1' }), false)).toBe(true);
  });

  it('refuses while the list is being selected from', () => {
    expect(mayDrag(row({ canEdit: '1' }), true)).toBe(false);
  });

  it('refuses a row this reader may not edit', () => {
    expect(mayDrag(row({ canEdit: '0' }), false)).toBe(false);
  });

  // ⚠️ NOT THE SAME FACT AS canEdit — My tasks lists work the reader may edit
  // on boards this page does not arrange.
  it('refuses a row whose PLACE belongs to another board', () => {
    expect(mayDrag(row({ canEdit: '1', canArrange: '0' }), false)).toBe(false);
  });
});

describe('mayNestUnder — list-dnd.js:1033-1052', () => {
  it('refuses the row itself', () => {
    expect(mayNestUnder('7', '7', [])).toBe(false);
  });

  it('refuses anything under it — the ring nothing can delete', () => {
    expect(mayNestUnder('7', '9', ['9', '11'])).toBe(false);
  });

  it('allows an unrelated row', () => {
    expect(mayNestUnder('7', '12', ['9', '11'])).toBe(true);
  });
});

describe('mayNestOnRow — list-dnd.js:1469-1503', () => {
  const dragged = row({ taskId: '7', spaceId: '3', subtreeHeight: '0' });
  const target = row({ taskId: '9', spaceId: '3', canEdit: '1', depth: '0' });
  const open = { subtreeIds: [], maxDepth: 0 };

  it('accepts an editable row on the same board', () => {
    expect(mayNestOnRow(dragged, target, open)).toBe(true);
  });

  it('refuses a target this reader may not edit', () => {
    expect(mayNestOnRow(dragged, row({ ...target, canEdit: '0' }), open)).toBe(false);
  });

  it('refuses a target on another board — the server refuses that parent too', () => {
    expect(mayNestOnRow(dragged, row({ ...target, spaceId: '4' }), open)).toBe(false);
  });

  // ⚠️ Pausing over your own parent on the way past used to move the sub-task
  // to the bottom of its branch and reload.
  it('refuses the parent the row is already under', () => {
    expect(mayNestOnRow(row({ ...dragged, childOf: '9' }), target, open)).toBe(false);
  });

  it('refuses the dragged row itself and anything in its subtree', () => {
    expect(mayNestOnRow(dragged, row({ ...target, taskId: '7' }), open)).toBe(false);
    expect(mayNestOnRow(dragged, target, { subtreeIds: ['9'], maxDepth: 0 })).toBe(false);
  });

  it('refuses a target too deep for the dragged branch, and allows it under the limit', () => {
    const twoDeep = row({ ...dragged, subtreeHeight: '2' });

    expect(mayNestOnRow(twoDeep, row({ ...target, depth: '2' }), { subtreeIds: [], maxDepth: 5 })).toBe(false);
    expect(mayNestOnRow(twoDeep, row({ ...target, depth: '1' }), { subtreeIds: [], maxDepth: 5 })).toBe(true);
  });

  // "No stated maximum means the server decides — a refused post over a greyed
  // guess" (`list-dnd.js:1495-1500`).
  it('lets the server decide when the page states no maximum', () => {
    const deep = row({ ...dragged, subtreeHeight: '9' });

    expect(mayNestOnRow(deep, row({ ...target, depth: '9' }), { subtreeIds: [], maxDepth: 0 })).toBe(true);
  });
});

describe('inNestBand — list-dnd.js:518-520', () => {
  it('is the middle 30–70% of a rows height', () => {
    expect(inNestBand(100, 40, 118)).toBe(true);
    expect(inNestBand(100, 40, 100)).toBe(false);
    expect(inNestBand(100, 40, 111)).toBe(false);
    expect(inNestBand(100, 40, 129)).toBe(false);
  });

  it('answers no for a row with no height at all', () => {
    expect(inNestBand(100, 0, 100)).toBe(false);
  });
});

describe('indentRefusal — list-dnd.js:638-649', () => {
  it('names the missing sibling', () => {
    expect(indentRefusal(false, 0, 0, 5)).toBe('indent_no_sibling');
  });

  it('names the limit, counting the branch below as well as the row', () => {
    expect(indentRefusal(true, 3, 1, 5)).toBe('indent_too_deep');
    expect(indentRefusal(true, 4, 0, 5)).toBe('indent_too_deep');
  });

  it('answers null when the indent is fine', () => {
    expect(indentRefusal(true, 0, 0, 5)).toBeNull();
    expect(indentRefusal(true, 2, 1, 5)).toBeNull();
  });

  // The sibling rule fires FIRST, whatever the depth says.
  it('reports the missing sibling even on a branch that is also too deep', () => {
    expect(indentRefusal(false, 9, 9, 5)).toBe('indent_no_sibling');
  });
});

describe('nestOffer — list-dnd.js:1728-1762', () => {
  it('says nothing for a row with no id or no edit right', () => {
    expect(nestOffer(row({ taskId: null }), true, 5)).toBeNull();
    expect(nestOffer(row({ taskId: '7', canEdit: '0' }), true, 5)).toBeNull();
  });

  it('says nothing for a row whose place belongs to another board', () => {
    expect(nestOffer(row({ taskId: '7', canArrange: '0' }), true, 5)).toBeNull();
  });

  it('offers an indent with a sibling above and refuses one without', () => {
    expect(nestOffer(row({ taskId: '7' }), true, 5)).toEqual({ why: null, out: false });
    expect(nestOffer(row({ taskId: '7' }), false, 5)).toEqual({ why: 'indent_no_sibling', out: false });
  });

  it('says a nested row can be moved out and a top-level one cannot', () => {
    expect(nestOffer(row({ taskId: '7', depth: '1' }), true, 5)?.out).toBe(true);
    expect(nestOffer(row({ taskId: '7', depth: '0' }), true, 5)?.out).toBe(false);
  });

  // Infinity rather than a branch: the depth rule cannot fire, the
  // nothing-above rule still can.
  it('lets the depth rule stand down when the page states no maximum', () => {
    expect(nestOffer(row({ taskId: '7', depth: '9', subtreeHeight: '9' }), true, 0)?.why).toBeNull();
    expect(nestOffer(row({ taskId: '7', depth: '9', subtreeHeight: '9' }), false, 0)?.why).toBe('indent_no_sibling');
  });
});

describe('dropMeaning — list-dnd.js:438-456', () => {
  it('reads a top-level group as a promotion', () => {
    expect(dropMeaning('4', null)).toEqual({ act: 'promote', parent: null });
  });

  it('reads the rows own sibling group as a reorder', () => {
    expect(dropMeaning('4', '4')).toEqual({ act: 'reorder', parent: '4' });
  });

  it('reads another tasks group as a reparent', () => {
    expect(dropMeaning('4', '9')).toEqual({ act: 'reparent', parent: '9' });
  });
});

describe('keyStep — list-dnd.js:465-476', () => {
  it('swaps with the neighbour inside the group', () => {
    expect(keyStep(2, 5, -1)).toEqual({ act: 'swap', to: 1 });
    expect(keyStep(2, 5, 1)).toEqual({ act: 'swap', to: 3 });
  });

  it('asks about the next group past either end', () => {
    expect(keyStep(0, 5, -1)).toEqual({ act: 'cross' });
    expect(keyStep(4, 5, 1)).toEqual({ act: 'cross' });
  });

  it('stays put when the slot is unknown', () => {
    expect(keyStep(-1, 5, 1)).toEqual({ act: 'stay' });
  });
});

describe('adjacentGroup — list-dnd.js:2104-2128', () => {
  const groups = [
    group({ key: 'a', ids: ['1'] }),
    group({ key: 'folded', collapsed: true }),
    group({ key: 'overdue', role: 'bucket', sectionId: null }),
    group({ key: 'b' }),
    group({ key: 'assigned', role: 'foreign', sectionId: null }),
  ];

  it('steps over a collapsed section and a derived bucket alike', () => {
    expect(adjacentGroup(groups, 'a', 1)?.key).toBe('b');
  });

  it('walks the other way too', () => {
    expect(adjacentGroup(groups, 'b', -1)?.key).toBe('a');
  });

  it('never enters the assigned group, and answers null at the end', () => {
    expect(adjacentGroup(groups, 'b', 1)).toBeNull();
    expect(adjacentGroup(groups, 'a', -1)).toBeNull();
  });

  it('answers null for a group the list does not hold', () => {
    expect(adjacentGroup(groups, 'gone', 1)).toBeNull();
  });
});

describe('moveRowTo / insertRowAt', () => {
  const ids = ['1', '2', '3', '4'];

  it('carries a row to the index it ends at', () => {
    expect(moveRowTo({ ordered: ids, id: '1', toIndex: 2 })).toEqual(['2', '3', '1', '4']);
    expect(moveRowTo({ ordered: ids, id: '4', toIndex: 1 })).toEqual(['1', '4', '2', '3']);
  });

  it('is the identity for a drop onto a rows own place', () => {
    expect(moveRowTo({ ordered: ids, id: '2', toIndex: 1 })).toEqual(ids);
  });

  it('leaves the list alone for a row it no longer holds — a redraw landed under the gesture', () => {
    expect(moveRowTo({ ordered: ids, id: '99', toIndex: 0 })).toEqual(ids);
  });

  it('never mutates what it was given', () => {
    const before = ids.slice();

    moveRowTo({ ordered: ids, id: '1', toIndex: 3 });
    insertRowAt(ids, '9', 0);

    expect(ids).toEqual(before);
  });

  it('puts an arriving row in where moveRowTo deliberately does nothing', () => {
    expect(insertRowAt(ids, '9', 2)).toEqual(['1', '2', '9', '3', '4']);
    expect(insertRowAt(ids, '9', 99)).toEqual(['1', '2', '3', '4', '9']);
  });

  it('moves a row it already holds rather than doubling it', () => {
    expect(insertRowAt(ids, '1', 2)).toEqual(['2', '3', '1', '4']);
  });
});

describe('indexBetween — the windowing translation', () => {
  const ids = ['1', '2', '3', '4'];

  it('places a drop after the row above it', () => {
    expect(indexBetween(ids, '2', '3')).toBe(2);
  });

  it('places a drop at the top of the mounted band by the row BELOW it', () => {
    expect(indexBetween(ids, null, '3')).toBe(2);
  });

  it('places a drop at the bottom by the row above it', () => {
    expect(indexBetween(ids, '4', null)).toBe(4);
  });

  it('reads both ends empty as the start ONLY for an empty group', () => {
    expect(indexBetween([], null, null)).toBe(0);
    expect(indexBetween(ids, null, null)).toBeNull();
  });

  it('says nothing when the pair names rows this group no longer holds', () => {
    expect(indexBetween(ids, '77', '88')).toBeNull();
  });

  it('falls through a stale half of the pair to the half that is still there', () => {
    expect(indexBetween(ids, '77', '3')).toBe(2);
  });
});

describe('neighboursIn — the pair movePayload() actually sends', () => {
  const ids = ['1', '2', '3', '4'];

  it('names the two rows the move now sits between', () => {
    expect(neighboursIn(ids, '1', 2)).toEqual({ after_id: '3', before_id: '4' });
  });

  it('says an explicit null for the head of the group', () => {
    expect(neighboursIn(ids, '4', 0)).toEqual({ after_id: null, before_id: '1' });
  });

  it('says an explicit null for the end of it', () => {
    expect(neighboursIn(ids, '1', 3)).toEqual({ after_id: '4', before_id: null });
  });

  // ⚠️ `{after_id: null, before_id: null}` reads as "no neighbour on either
  // side", which `required_without_all` cannot tell from naming no place at
  // all — so the drop would be refused for saying nothing.
  it('says at:start for a group with no other rows in it, never two nulls', () => {
    expect(neighboursIn([], '7', 0)).toEqual({ at: 'start' });
  });

  it('places an arriving row from another group', () => {
    expect(neighboursIn(ids, '9', 1)).toEqual({ after_id: '1', before_id: '2' });
  });

  // `neighbourIds()`'s own rule — a task created offline has no id yet.
  it('steps over an id-less row rather than stopping at it', () => {
    expect(neighboursIn(['1', '', '3'], '9', 2)).toEqual({ after_id: '1', before_id: '3' });
  });
});

describe('sameRowOrder', () => {
  it('reads the same ids in the same places as the same order', () => {
    expect(sameRowOrder(['1', '2'], ['1', '2'])).toBe(true);
    expect(sameRowOrder(['1', '2'], ['2', '1'])).toBe(false);
    expect(sameRowOrder(null, null)).toBe(true);
    expect(sameRowOrder(null, ['1'])).toBe(false);
  });
});

describe('orderRowsBy', () => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it('draws the rows in the order it is handed, keyed on the id as a string', () => {
    expect(orderRowsBy(rows, ['3', '1', '2']).map((each) => each.id)).toEqual([3, 1, 2]);
  });

  it('keeps a row the order does not name rather than dropping it', () => {
    expect(orderRowsBy(rows, ['3']).map((each) => each.id)).toEqual([3, 1, 2]);
  });
});

describe('applyRowPlan', () => {
  const groups = [
    { key: 'a', rows: [{ id: 1 }, { id: 2 }] },
    { key: 'b', rows: [{ id: 3 }] },
  ];

  it('hands the caller its own groups back when nothing is pending', () => {
    expect(applyRowPlan(groups, null)).toEqual(groups);
  });

  it('reorders one group in place', () => {
    expect(applyRowPlan(groups, { a: ['2', '1'] })[0].rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('carries a row from one group into another', () => {
    const next = applyRowPlan(groups, { a: ['2'], b: ['1', '3'] });

    expect(next[0].rows.map((row) => row.id)).toEqual([2]);
    expect(next[1].rows.map((row) => row.id)).toEqual([1, 3]);
  });

  it('leaves every other key of the group untouched', () => {
    const withMore = [{ key: 'a', rows: [{ id: 1 }, { id: 2 }], total: 9, hasAdd: true }];

    expect(applyRowPlan(withMore, { a: ['2', '1'] })[0]).toMatchObject({ total: 9, hasAdd: true });
  });

  // ⚠️ THE SET, NOT THE ORDER — a redraw that brings the same rows back is the
  // server agreeing about a move this reader already made.
  it('stands while the same rows come back in the servers own order', () => {
    const redrawn = [
      { key: 'a', rows: [{ id: 1 }, { id: 2 }] },
      { key: 'b', rows: [{ id: 3 }] },
    ];

    expect(applyRowPlan(redrawn, { a: ['2', '1'] })[0].rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('stands down the moment a redraw brings a DIFFERENT set of rows', () => {
    const redrawn = [
      { key: 'a', rows: [{ id: 1 }, { id: 5 }] },
      { key: 'b', rows: [{ id: 3 }] },
    ];

    expect(applyRowPlan(redrawn, { a: ['2', '1'] })[0].rows.map((row) => row.id)).toEqual([1, 5]);
  });

  it('stands down when a group the plan names is no longer drawn at all', () => {
    expect(applyRowPlan([groups[0]], { a: ['2'], b: ['1', '3'] })[0].rows.map((row) => row.id)).toEqual([1, 2]);
  });
});
