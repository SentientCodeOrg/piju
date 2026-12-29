/**
 * `/mine`'s section engine: the order arithmetic, and a registration that
 * reproduces `list-sections.js:2274-2316`'s four rules.
 *
 * ⚠️ THE ITEM-IS-THE-GROUP-BOX TESTS ARE THE ONES A WINDOWED LIST WOULD
 * OTHERWISE FIND IN PRODUCTION. A heading two thousand rows down is not
 * mounted (`MineListView.tsx`'s own `drawn(start) && …`), so an engine whose
 * items were the headings would count an index inside the handful that happen
 * to be on screen and post an order with every other section missing.
 *
 * ⚠️ AND THE READ-BEFORE-RESTORE TEST IS THE ONE A BROWSER WOULD FIND. The
 * engine's one `insertBefore` happens before `onDrop` runs; a caller that set
 * state without putting the node back would have React commit a move against a
 * DOM it never authored.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enableDrag } = vi.hoisted(() => ({ enableDrag: vi.fn() }));

vi.mock('../../../seams', () => ({ enableDrag }));
vi.mock('../../../drag/engine', () => ({}));

import {
  armMineSectionDrag,
  MINE_SECTION_ITEM_SELECTOR,
  MINE_SECTION_ZONE_SELECTOR,
  moveSectionTo,
  orderGroupsBy,
  sameGroupOrder,
  sameGroupSet,
  sectionIdsInOrder,
  type MineSectionDrop,
} from '../sectionDrag';

interface Options {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  mouseHandleSelector?: string;
  requireHandle?: boolean;
  headerSelector?: string;
  accepts?(item: Element, zone: Element): boolean;
  preview?(item: Element): string;
  onDrop(dropped: Element, zone: Element, index: number, neighbours: null): void;
}

/**
 * One `MineListView` grid, in the shape that file actually draws: the column
 * headings, the zero-height flow marker, then one `role="rowgroup"` per group
 * — a real section with a mounted heading, a real section whose heading has
 * scrolled out of the window (the box survives, the heading does not), and the
 * unsectioned bucket, which draws a heading with no marks at all.
 */
function grid(): HTMLElement {
  const root = document.createElement('div');

  root.innerHTML =
    '<div role="grid">' +
    '<div role="row" data-testid="mine-list-headings"></div>' +
    '<div data-testid="mine-list-flow"></div>' +
    '<div role="rowgroup" data-testid="mine-list-group-section-11">' +
    '<div role="row"><div data-mine-section-head data-mine-section-id="11" data-mine-section-group="section-11" data-mine-section-name="To do">' +
    '<div data-mine-section-grip></div><button type="button">fold</button><input value="To do" />' +
    '</div></div>' +
    '</div>' +
    '<div role="rowgroup" data-testid="mine-list-group-section-12"></div>' +
    '<div role="rowgroup" data-testid="mine-list-group-unsectioned">' +
    '<div role="row"><div><div></div></div></div>' +
    '</div>' +
    '</div>';

  document.body.appendChild(root);

  return root;
}

function zoneOf(root: HTMLElement): HTMLElement {
  return root.querySelector('[role="grid"]') as HTMLElement;
}

function optionsFor(index = 0): Options {
  return enableDrag.mock.calls[index][0] as Options;
}

beforeEach(() => {
  enableDrag.mockReset();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('moveSectionTo — the order after a drop', () => {
  const keys = ['a', 'b', 'c', 'd'];

  it('carries a group forward to the index web/drag/helpers.ts counted it at', () => {
    expect(moveSectionTo(keys, 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('carries one backward', () => {
    expect(moveSectionTo(keys, 'd', 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('is the identity for a drop onto a groups own place', () => {
    expect(moveSectionTo(keys, 'b', 1)).toEqual(keys);
  });

  it('takes an index past the end as the end', () => {
    expect(moveSectionTo(keys, 'a', 99)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('leaves the list alone for a key it no longer holds — a redraw landed under the gesture', () => {
    expect(moveSectionTo(keys, 'gone', 0)).toEqual(keys);
  });

  it('never mutates what it was given', () => {
    const before = keys.slice();

    moveSectionTo(keys, 'a', 3);

    expect(keys).toEqual(before);
  });
});

describe('sameGroupSet / sameGroupOrder', () => {
  it('the same groups in a different order are the same SET', () => {
    expect(sameGroupSet(['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(true);
  });

  it('a group added or taken away is not', () => {
    expect(sameGroupSet(['a', 'b'], ['a', 'b', 'c'])).toBe(false);
    expect(sameGroupSet(['a', 'b'], ['a', 'z'])).toBe(false);
  });

  it('the same groups in a different order are NOT the same ORDER', () => {
    expect(sameGroupOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameGroupOrder(['a', 'b'], ['a', 'b'])).toBe(true);
  });

  it('reads two nulls as the same and one null as different', () => {
    expect(sameGroupOrder(null, null)).toBe(true);
    expect(sameGroupOrder(null, ['a'])).toBe(false);
  });
});

describe('orderGroupsBy', () => {
  const groups = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];

  it('draws the groups in the order it is handed', () => {
    expect(orderGroupsBy(groups, ['c', 'a', 'b']).map((group) => group.key)).toEqual(['c', 'a', 'b']);
  });

  it('keeps a group the order does not name rather than dropping it', () => {
    expect(orderGroupsBy(groups, ['c']).map((group) => group.key)).toEqual(['c', 'a', 'b']);
  });
});

describe('sectionIdsInOrder — list-sections.js orderOf()', () => {
  const groups = [
    { key: 'unsectioned', sectionId: null },
    { key: 'section-11', sectionId: '11' },
    { key: 'labels:red', sectionId: null },
    { key: 'section-12', sectionId: '12' },
  ];

  it('sends the real sections only, as numbers, in the new order', () => {
    expect(sectionIdsInOrder(groups, ['section-12', 'unsectioned', 'section-11', 'labels:red'])).toEqual([12, 11]);
  });

  it('drops the unsectioned bucket and every derived bucket — never an empty id', () => {
    expect(sectionIdsInOrder(groups, ['unsectioned', 'labels:red'])).toEqual([]);
  });

  it('drops a key the list does not hold at all', () => {
    expect(sectionIdsInOrder(groups, ['section-11', 'ghost'])).toEqual([11]);
  });
});

describe('arming', () => {
  it('registers one engine however many headings ask', async () => {
    const zone = zoneOf(grid());
    const handlers = { onSectionDropped: vi.fn() };

    await armMineSectionDrag(zone, handlers);
    await armMineSectionDrag(zone, handlers);
    await armMineSectionDrag(zone, handlers);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers one engine when three headings ask IN THE SAME TICK, without awaiting each other', async () => {
    // ⚠️ THE REAL SHAPE, AND THE ONE THE SEQUENTIAL TEST ABOVE CANNOT SEE.
    // Three `MineSectionDrag`s mount in one commit and every layout effect
    // runs before any of their promises settle, so all three are past
    // `ARMED.has` before the first one has anything to add. A second
    // `enableDrag()` on one container is a second `pointerdown` listener —
    // one drop, two writes. Found by review, 2026-09-10.
    const zone = zoneOf(grid());
    const handlers = { onSectionDropped: vi.fn() };

    await Promise.all([
      armMineSectionDrag(zone, handlers),
      armMineSectionDrag(zone, handlers),
      armMineSectionDrag(zone, handlers),
    ]);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers a genuinely new list', async () => {
    await armMineSectionDrag(zoneOf(grid()), { onSectionDropped: vi.fn() });
    await armMineSectionDrag(zoneOf(grid()), { onSectionDropped: vi.fn() });

    expect(enableDrag).toHaveBeenCalledTimes(2);
  });

  it('keeps the LATEST callbacks, so a re-arm after a render is not a stale drop', async () => {
    const zone = zoneOf(grid());
    const first = vi.fn();
    const second = vi.fn();

    await armMineSectionDrag(zone, { onSectionDropped: first });
    await armMineSectionDrag(zone, { onSectionDropped: second });

    optionsFor().onDrop(zone.querySelectorAll('[role="rowgroup"]')[0], zone, 2, null);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('the registration — list-sections.js:2274-2316, rule for rule', () => {
  it('drags the GROUP BOX inside the grid, never the heading — the windowed list is why', async () => {
    const zone = zoneOf(grid());

    await armMineSectionDrag(zone, { onSectionDropped: vi.fn() });

    const options = optionsFor();

    expect(options.itemSelector).toBe(MINE_SECTION_ITEM_SELECTOR);
    expect(options.zoneSelector).toBe(MINE_SECTION_ZONE_SELECTOR);
    // Every group is an item at every scroll position, mounted heading or not.
    expect(zone.querySelectorAll(options.itemSelector)).toHaveLength(3);
  });

  it('gives a finger the grip and a mouse the whole strip', async () => {
    await armMineSectionDrag(zoneOf(grid()), { onSectionDropped: vi.fn() });

    const options = optionsFor();

    expect(options.handleSelector).toBe('[data-mine-section-grip]');
    expect(options.mouseHandleSelector).toBe('[data-mine-section-head]');
  });

  // ⚠️ Without this a mouse press on a ROW started the row and the section
  // around it at once — `web/drag/helpers.ts:170-176`.
  it('requires a handle, so a row drag never reorders the section around it', async () => {
    await armMineSectionDrag(zoneOf(grid()), { onSectionDropped: vi.fn() });

    expect(optionsFor().requireHandle).toBe(true);
  });

  it('keeps the flow marker at the top of the zone', async () => {
    await armMineSectionDrag(zoneOf(grid()), { onSectionDropped: vi.fn() });

    expect(optionsFor().headerSelector).toBe('[data-testid="mine-list-flow"]');
  });

  it('accepts a real section and refuses the unsectioned bucket', async () => {
    const zone = zoneOf(grid());

    await armMineSectionDrag(zone, { onSectionDropped: vi.fn() });

    const options = optionsFor();
    const boxes = zone.querySelectorAll('[role="rowgroup"]');

    expect(options.accepts?.(boxes[0], zone)).toBe(true);
    expect(options.accepts?.(boxes[2], zone)).toBe(false);
  });

  it('refuses a section whose own heading is not mounted — it carries no id to send', async () => {
    const zone = zoneOf(grid());

    await armMineSectionDrag(zone, { onSectionDropped: vi.fn() });

    expect(optionsFor().accepts?.(zone.querySelectorAll('[role="rowgroup"]')[1], zone)).toBe(false);
  });

  it('writes the sections own name on the ghost', async () => {
    const zone = zoneOf(grid());

    await armMineSectionDrag(zone, { onSectionDropped: vi.fn() });

    expect(optionsFor().preview?.(zone.querySelectorAll('[role="rowgroup"]')[0])).toBe('To do');
  });
});

describe('the drop', () => {
  it('reports the section, its group key and the index web/drag/helpers.ts counted', async () => {
    const zone = zoneOf(grid());
    const onSectionDropped = vi.fn<(drop: MineSectionDrop) => void>();

    await armMineSectionDrag(zone, { onSectionDropped });

    const box = zone.querySelectorAll('[role="rowgroup"]')[0];

    optionsFor().onDrop(box, zone, 2, null);

    expect(onSectionDropped).toHaveBeenCalledWith({ sectionId: '11', groupKey: 'section-11', toIndex: 2 });
  });

  // ⚠️ THE WHOLE REASON THIS FILE EXISTS. `web/drag/engine.ts` has already moved the node
  // by the time `onDrop` runs; React must never be handed a DOM it did not
  // author.
  it('puts the node back where the gesture found it before the caller is told', async () => {
    const zone = zoneOf(grid());
    let parentAtCallback: Node | null = null;
    let nextAtCallback: Node | null = null;

    await armMineSectionDrag(zone, {
      onSectionDropped: () => {
        const box = zone.querySelector('[data-testid="mine-list-group-section-11"]') as HTMLElement;

        parentAtCallback = box.parentNode;
        nextAtCallback = box.nextSibling;
      },
    });

    const box = zone.querySelector('[data-testid="mine-list-group-section-11"]') as HTMLElement;
    const options = optionsFor();

    // The press the engine would have seen, which is what records the origin.
    box.querySelector('[data-mine-section-grip]')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    // …and the engine's own one insert, before it calls back.
    zone.appendChild(box);
    options.onDrop(box, zone, 2, null);

    expect(parentAtCallback).toBe(zone);
    expect(nextAtCallback).toBe(zone.querySelector('[data-testid="mine-list-group-section-12"]'));
  });

  it('says nothing at all for a box with no heading to name it', async () => {
    const zone = zoneOf(grid());
    const onSectionDropped = vi.fn();

    await armMineSectionDrag(zone, { onSectionDropped });

    optionsFor().onDrop(zone.querySelectorAll('[role="rowgroup"]')[1], zone, 0, null);

    expect(onSectionDropped).not.toHaveBeenCalled();
  });
});
