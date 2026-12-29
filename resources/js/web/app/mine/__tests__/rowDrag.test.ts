/**
 * `/mine`'s row engine: the registration that reproduces `list-dnd.js:1622-1706`
 * and the two hover targets beside it, driven directly rather than through a
 * pointer.
 *
 * ⚠️ THE MARKUP HERE IS BUILT BY HAND AND NOT RENDERED. `MineListRow.tsx` is
 * another batch's file and its `dataSet` lands in the same round as this one;
 * what this engine actually consumes is a set of attribute names, so the fixture
 * states them and nothing else. Every one is the stage-2b contract's own —
 * `data-mine-row-for` from `MineListView.tsx:540`, the rest from
 * `list-row.blade.php` by way of that contract's table.
 *
 * ⚠️ THE CANSTART TESTS ARE THE ONES A BROWSER FOUND ONE LEVEL UP.
 * `sectionDrag.ts:136-145` records it: "a press on the panel's own padding —
 * between two rows, or in its bottom margin — landed on the handle and carried
 * the section off." A row is full of panels.
 *
 * ⚠️ AND THE PAIR-OFF-THE-ZONE TEST IS THE ONE A WINDOWED LIST WOULD FIND.
 * `web/drag/helpers.ts`'s own `neighbourIds()` reads `data-task-id`; this engine's items are
 * the wrappers, which carry `data-mine-row-for` — so taking the engine's
 * argument would have named both ends null for every drop on the page.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enableDrag } = vi.hoisted(() => ({ enableDrag: vi.fn() }));

vi.mock('../../../seams', () => ({ enableDrag }));
vi.mock('../../../drag/engine', () => ({}));

import {
  armMineRowDrag,
  factsOf,
  groupKeyOf,
  MINE_ROW_ITEM_ATTR,
  MINE_ROW_ZONE_SELECTOR,
  rowIdOf,
  type MineRowDragHandlers,
  type MineRowDrop,
  type MineRowGroupRole,
  type MineRowKeyMove,
  type MineRowNested,
} from '../rowDrag';
import type { MineNestOffer } from '../mineRowOrder';

interface HoverTarget {
  selector: string;
  dwellMs: number;
  markClass?: string;
  accepts(dragged: Element, el: Element, at: { x: number; y: number }): boolean;
  onArm?(el: Element): void;
  onDrop(dragged: Element, el: Element): void;
}

interface Options {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  requireHandle?: boolean;
  headerSelector?: string;
  preview?(item: Element): string;
  hoverTargets?: HoverTarget[];
  accepts?(item: Element, zone: Element): boolean;
  canStart?(item: Element): boolean;
  onDrop(dropped: Element, zone: Element, index: number, neighbours: null): void;
}

/** One row wrapper, with `MineListRow`'s own marks on the box inside it. */
function rowMarkup(id: string, over: Record<string, string> = {}): string {
  const box: Record<string, string> = {
    'data-task-row': '',
    'data-task-id': id,
    'data-can-edit': '1',
    'data-can-arrange': '1',
    'data-space-id': '3',
    'data-depth': '0',
    'data-subtree-height': '0',
    ...over,
  };

  const attrs = Object.entries(box)
    .map(([name, value]) => `${name}="${value}"`)
    .join(' ');

  return (
    `<div role="row" ${MINE_ROW_ITEM_ATTR}="${id}" data-testid="mine-list-item-row:section-11:${id}">` +
    `<div ${attrs}>` +
    '<div data-mine-grip><span>grip</span></div>' +
    `<input data-testid="mine-row-title-${id}" value="Task ${id}" />` +
    '<button data-open-task="' + id + '">open</button>' +
    '<div role="combobox">Sections</div>' +
    '<div role="listbox"><span class="pad">pad</span><button role="option">To do</button></div>' +
    '</div>' +
    '</div>'
  );
}

function groupMarkup(key: string, rows: string, head = true): string {
  return (
    `<div role="rowgroup" data-testid="mine-list-group-${key}">` +
    (head
      ? `<div role="row" data-testid="mine-list-item-section:${key}">` +
        `<div data-testid="mine-list-group-head-${key}" data-mine-section-head data-mine-section-id="11">` +
        '<div data-mine-section-grip></div><div data-mine-section-menu><span class="pad">pad</span></div>' +
        '</div></div>'
      : '') +
    rows +
    '</div>'
  );
}

/**
 * One `MineListView` grid: a real section holding three rows, a real section
 * whose rows are folded away (`ListHost.tsx:1394-1396` hands it `rows: []`), a
 * derived bucket with one row in it, and the assigned group.
 */
function grid(): HTMLElement {
  const root = document.createElement('div');

  root.innerHTML =
    '<div role="grid">' +
    '<div role="row" data-testid="mine-list-headings"></div>' +
    '<div data-testid="mine-list-flow"></div>' +
    groupMarkup('section-11', rowMarkup('7') + rowMarkup('8') + rowMarkup('9')) +
    groupMarkup('section-12', '') +
    groupMarkup('overdue', rowMarkup('21')) +
    groupMarkup('assigned', rowMarkup('31', { 'data-can-arrange': '0', 'data-space-id': '4' }), false) +
    '</div>';

  document.body.appendChild(root);

  return root.querySelector('[role="grid"]') as HTMLElement;
}

/**
 * The `<script data-page="app">` JSON `inertia.blade.php:536` renders — THE
 * DOCUMENT THE BROWSER LOADED, and on an SPA that is not necessarily the page
 * the reader is looking at. Appended to `document.body`, so `afterEach`'s
 * `innerHTML = ''` clears it with every other fixture and no test leaks its
 * stated depth into the next one.
 *
 * ⚠️ SEEDED SO THE ENGINE CAN BE CAUGHT READING IT. Nothing in `rowDrag.ts`
 * consults this tag any more — the stated maximum is a prop now
 * (`MineRowDragHandlers.maxDepth`) — and the cases below seed it with a value
 * that DISAGREES with the page's, so a reader that went back to parsing the
 * document would be caught rather than quietly agreed with. Inertia's runtime
 * only ever READS this tag (`getInitialPageFromDOM`,
 * `@inertiajs/core/dist/index.js:725-733`): a visit never rewrites it, which is
 * exactly why it cannot answer for the current page.
 */
function seedPageTag(props: Record<string, unknown>, url = '/mine'): void {
  const script = document.createElement('script');

  // `type="application/json"`, exactly as `inertia.blade.php:536` renders it —
  // without it jsdom treats an untyped `<script>` as JavaScript and tries to
  // RUN this JSON as a program the moment it is appended.
  script.setAttribute('type', 'application/json');
  script.setAttribute('data-page', 'app');
  script.textContent = JSON.stringify({ component: 'App/Mine', props, url, version: null });

  document.body.appendChild(script);
}

const ROLES: Record<string, MineRowGroupRole> = {
  'section-11': 'section',
  'section-12': 'section',
  overdue: 'bucket',
  assigned: 'foreign',
};

function spy(over: Partial<MineRowDragHandlers> = {}) {
  const onRowDropped = vi.fn<(drop: MineRowDrop) => void>();
  const onRowNested = vi.fn<(nest: MineRowNested) => void>();
  const onKeyMove = vi.fn<(move: MineRowKeyMove) => void>();
  const onUnfold = vi.fn<(rowId: string) => void>();

  const handlers: MineRowDragHandlers = {
    onRowDropped,
    onRowNested,
    onKeyMove,
    onUnfold,
    groupRole: (key) => ROLES[key] ?? 'foreign',
    siblingAbove: () => null,
    subtreeIds: () => [],
    // No stated maximum — `MineRowDragHandlers.maxDepth`'s own "the server
    // decides", and what every case that is not about the limit means.
    maxDepth: () => 0,
    selecting: () => false,
    ...over,
  };

  return { onRowDropped, onRowNested, onKeyMove, onUnfold, handlers };
}

function optionsFor(index = 0): Options {
  return enableDrag.mock.calls[index][0] as Options;
}

function itemFor(root: Element, id: string): HTMLElement {
  return root.querySelector(`[${MINE_ROW_ITEM_ATTR}="${id}"]`) as HTMLElement;
}

function zoneFor(root: Element, key: string): HTMLElement {
  return root.querySelector(`[data-testid="mine-list-group-${key}"]`) as HTMLElement;
}

/** The press the engine would have seen, which is what records the origin and the control flag. */
function press(node: Element | null): void {
  node?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
}

function boxOf(node: Element, top: number, height: number): void {
  node.getBoundingClientRect = () =>
    ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
}

function altKey(node: Element, key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft', altKeyDown = true): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, altKey: altKeyDown, bubbles: true, cancelable: true });

  node.dispatchEvent(event);

  return event;
}

beforeEach(() => {
  enableDrag.mockReset();
  document.body.classList.remove('tasks-dragging');
  delete (window as unknown as { TasksListNest?: unknown }).TasksListNest;
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('arming', () => {
  it('registers one engine however many callers ask', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);
    await armMineRowDrag(root, spy().handlers);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  // ⚠️ THE REAL SHAPE — every layout effect in one commit runs before any of
  // their promises settle, so all of them are past `ARMED.has` before the first
  // has anything to add. A second `enableDrag()` is one drop, two writes.
  it('registers one engine when three callers ask IN THE SAME TICK', async () => {
    const root = grid();

    await Promise.all([
      armMineRowDrag(root, spy().handlers),
      armMineRowDrag(root, spy().handlers),
      armMineRowDrag(root, spy().handlers),
    ]);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers a genuinely new list', async () => {
    await armMineRowDrag(grid(), spy().handlers);
    await armMineRowDrag(grid(), spy().handlers);

    expect(enableDrag).toHaveBeenCalledTimes(2);
  });

  it('keeps the LATEST callbacks, so a re-arm after a render is not a stale drop', async () => {
    const root = grid();
    const first = spy();
    const second = spy();

    await armMineRowDrag(root, first.handlers);
    await armMineRowDrag(root, second.handlers);

    optionsFor().onDrop(itemFor(root, '7'), zoneFor(root, 'section-11'), 0, null);

    expect(first.onRowDropped).not.toHaveBeenCalled();
    expect(second.onRowDropped).toHaveBeenCalledTimes(1);
  });

  // The grid is what holds every group box and every mounted row; the flow
  // marker is a childless sibling of them — see `MINE_ROW_HEADER_SELECTOR`.
  it('arms the GRID however the caller names the list', async () => {
    const root = grid();

    await armMineRowDrag(root.querySelector('[data-testid="mine-list-flow"]') as HTMLElement, spy().handlers);

    expect(optionsFor().container).toBe(root);
  });

  it('arms nothing at all where there is no grid — a fixture, a story, a test', async () => {
    await armMineRowDrag(document.createElement('div'), spy().handlers);

    expect(enableDrag).not.toHaveBeenCalled();
  });
});

describe('the registration — list-dnd.js:1622-1706, rule for rule', () => {
  it('drags the row WRAPPER inside a group box', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const options = optionsFor();

    expect(options.itemSelector).toBe('[data-mine-row-for]');
    expect(options.zoneSelector).toBe(`${MINE_ROW_ZONE_SELECTOR}, [data-mine-children-of]`);
    expect(options.handleSelector).toBe('[data-mine-grip]');
  });

  // ⚠️ `mayStart()` (`web/drag/helpers.ts:182-188`) then reads: a MOUSE drags the row from
  // anywhere on it, a FINGER only from the grip. `list-dnd.js:1646` passes no
  // such flag either.
  it('does NOT require the handle — the grip is a fingers way in, not a mouses', async () => {
    await armMineRowDrag(grid(), spy().handlers);

    expect(optionsFor().requireHandle).toBeUndefined();
  });

  /**
   * ⚠️ NO `headerSelector`, WHICH IS A CORRECTION. `firstSlot()`
   * (`web/drag/helpers.ts:233`) queries `zone.querySelectorAll(':scope > ' + selector)`
   * — the header has to be a DIRECT CHILD of the zone. This engine's zones are
   * the `[role="rowgroup"]` boxes and the flow marker is a child of the GRID,
   * so the option could never fire; and a row can only ever be inserted inside
   * a rowgroup regardless. It IS load-bearing for `sectionDrag.ts`, whose zone
   * is the grid itself. Found by review, 2026-09-10.
   */
  it('passes no headerSelector — the flow marker is not a child of any rowgroup', async () => {
    await armMineRowDrag(grid(), spy().handlers);

    expect(optionsFor().headerSelector).toBeUndefined();
  });

  it('drags as a PREVIEW, and writes the tasks own name on the ghost', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(optionsFor().preview?.(itemFor(root, '7'))).toBe('Task 7');
  });

  it('reads a read-only rows title off its text rather than an input', async () => {
    const root = grid();
    const item = itemFor(root, '7');

    item.querySelector('input')?.remove();
    item.insertAdjacentHTML('beforeend', '<span data-testid="mine-row-title-7">Read only</span>');

    await armMineRowDrag(root, spy().handlers);

    expect(optionsFor().preview?.(item)).toBe('Read only');
  });

  it('accepts a real section and refuses a derived bucket and the assigned group', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const options = optionsFor();
    const item = itemFor(root, '7');

    expect(options.accepts?.(item, zoneFor(root, 'section-11'))).toBe(true);
    expect(options.accepts?.(item, zoneFor(root, 'section-12'))).toBe(true);
    expect(options.accepts?.(item, zoneFor(root, 'overdue'))).toBe(false);
    expect(options.accepts?.(item, zoneFor(root, 'assigned'))).toBe(false);
  });
});

describe('canStart — asked on every press', () => {
  it('starts from the grip and from the rows own dead space', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const options = optionsFor();
    const item = itemFor(root, '7');

    press(item.querySelector('[data-mine-grip] span'));
    expect(options.canStart?.(item)).toBe(true);

    press(item.querySelector('[data-task-row]'));
    expect(options.canStart?.(item)).toBe(true);
  });

  it('refuses a press in the title field, on the open button and on a picker trigger', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const options = optionsFor();
    const item = itemFor(root, '7');

    for (const selector of ['input', '[data-open-task]', '[role="combobox"]']) {
      press(item.querySelector(selector));
      expect(options.canStart?.(item)).toBe(false);
    }
  });

  // ⚠️ THE HALF `web/drag/engine.ts` CANNOT SEE. An option is a `<button>` and it refuses
  // that itself; the panel's own padding is a `<div>` and it does not.
  it('refuses a press on an open pickers own padding', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const item = itemFor(root, '7');

    press(item.querySelector('[role="listbox"] .pad'));

    expect(optionsFor().canStart?.(item)).toBe(false);
  });

  it('refuses a press inside a section menus panel', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const item = itemFor(root, '7');

    press(root.querySelector('[data-mine-section-menu] .pad'));

    expect(optionsFor().canStart?.(item)).toBe(false);
  });

  it('refuses every row while the list is being selected from', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ selecting: () => true }).handlers);

    const item = itemFor(root, '7');

    press(item.querySelector('[data-task-row]'));

    expect(optionsFor().canStart?.(item)).toBe(false);
  });

  it('refuses a row whose PLACE belongs to another board', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const item = itemFor(root, '31');

    press(item.querySelector('[data-task-row]'));

    expect(optionsFor().canStart?.(item)).toBe(false);
  });
});

describe('the zone drop', () => {
  it('reports the row, the group and the pair it landed between', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    const zone = zoneFor(root, 'section-11');

    optionsFor().onDrop(itemFor(root, '8'), zone, 1, null);

    expect(watcher.onRowDropped).toHaveBeenCalledWith({
      rowId: '8',
      groupKey: 'section-11',
      afterId: '7',
      beforeId: '9',
      atEnd: false,
      mountedIndex: 1,
    });
  });

  it('says an explicit null for either end of the mounted band', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    optionsFor().onDrop(itemFor(root, '7'), zoneFor(root, 'section-11'), 0, null);

    expect(watcher.onRowDropped.mock.calls[0][0]).toMatchObject({ afterId: null, beforeId: '8' });
  });

  // ⚠️ THE WHOLE REASON THIS FILE EXISTS. `web/drag/engine.ts` has already moved the node
  // by the time `onDrop` runs; React must never be handed a DOM it did not
  // author.
  it('puts the node back where the gesture found it BEFORE the caller is told', async () => {
    const root = grid();

    let parentAtCallback: Node | null = null;
    let nextAtCallback: Node | null = null;

    await armMineRowDrag(
      root,
      spy({
        onRowDropped: () => {
          const moved = itemFor(root, '7');

          parentAtCallback = moved.parentNode;
          nextAtCallback = moved.nextSibling;
        },
      }).handlers
    );

    const item = itemFor(root, '7');
    const from = zoneFor(root, 'section-11');
    const to = zoneFor(root, 'section-12');

    press(item.querySelector('[data-mine-grip]'));

    // …and the engine's own one insert, before it calls back.
    to.appendChild(item);
    optionsFor().onDrop(item, to, 0, null);

    expect(parentAtCallback).toBe(from);
    expect(nextAtCallback).toBe(itemFor(root, '8'));
  });

  it('reads the pair off the group it landed in, not the one it came from', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    const item = itemFor(root, '7');
    const to = zoneFor(root, 'section-12');

    press(item.querySelector('[data-mine-grip]'));
    to.appendChild(item);
    optionsFor().onDrop(item, to, 0, null);

    expect(watcher.onRowDropped).toHaveBeenCalledWith({
      rowId: '7',
      groupKey: 'section-12',
      afterId: null,
      beforeId: null,
      atEnd: false,
      mountedIndex: 0,
    });
  });

  it('says nothing for a zone that names no group', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    const orphan = document.createElement('div');

    orphan.setAttribute('role', 'rowgroup');
    root.appendChild(orphan);

    optionsFor().onDrop(itemFor(root, '7'), orphan, 0, null);

    expect(watcher.onRowDropped).not.toHaveBeenCalled();
  });
});

describe('the nest target — list-dnd.js:1518-1546', () => {
  function target(root: Element): HoverTarget {
    return (optionsFor().hoverTargets ?? [])[0];
  }

  it('holds for 350 ms over any row', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(target(root).selector).toBe('[data-mine-row-for]');
    expect(target(root).dwellMs).toBe(350);
  });

  it('accepts only the middle band of the row', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const onto = itemFor(root, '9');

    boxOf(onto, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(true);
    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 102 })).toBe(false);
  });

  it('refuses a row in the assigned group and accepts one in a derived bucket', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const foreign = itemFor(root, '31');
    const bucketRow = itemFor(root, '21');

    boxOf(foreign, 100, 40);
    boxOf(bucketRow, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), foreign, { x: 0, y: 118 })).toBe(false);
    // ⚠️ Nesting names a PARENT and never a section, so a bucket's row is a
    // legitimate parent — `list-dnd.js:1518` excludes only the assigned group.
    expect(target(root).accepts(itemFor(root, '7'), bucketRow, { x: 0, y: 118 })).toBe(true);
  });

  it('refuses a row inside the dragged rows own subtree', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ subtreeIds: () => ['9'] }).handlers);

    const onto = itemFor(root, '9');

    boxOf(onto, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(false);
  });

  it('refuses a nest that would take the branch past the stated limit', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ maxDepth: () => 2 }).handlers);

    const onto = itemFor(root, '9');

    onto.querySelector('[data-task-row]')?.setAttribute('data-depth', '1');
    boxOf(onto, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(false);
  });

  /**
   * ⚠️ THE COMMON JOURNEY, AND THE ONE THE DOCUMENT CANNOT ANSWER. `maxDepth`
   * is `MineWire::PROPS_BY_VIEW['list']`-only — `MinePageReactTest`'s own
   * `test_the_board_view_does_not_carry_max_depth` pins the omission — and `/`,
   * `/plan` and `/mine` are all in `Chrome::REACT_EXACT`, so a reader who lands
   * anywhere but the list and then walks to it never loads a second document.
   * `<script data-page>` is written once by Blade and only ever READ by
   * Inertia's runtime (`getInitialPageFromDOM`), so it still holds the props of
   * whatever page the browser loaded FIRST.
   *
   * And the miss was in the PERMISSIVE direction: `mineRowOrder.ts:186-188`
   * returns early on `maxDepth <= 0`, so the over-deep nest was offered,
   * posted, and refused by the server with a 422 — exactly the defect the prop
   * exists to close.
   *
   * ⚠️ THE TAG HERE STATES A MAXIMUM AND THE PAGE STATES ANOTHER, which is the
   * shape of the journey at THIS seam: the page the reader is looking at must
   * win. Seeding the tag with a value the engine must IGNORE is what makes this
   * fail against a reader that parses it — a tag seeded with nothing would pass
   * for free the moment the engine simply stopped finding one.
   */
  it('honours the limit the current page states, not the documents', async () => {
    // The document the browser actually loaded, which on this journey is not
    // the list — Home, or `/mine?view=board`, neither of which states one.
    seedPageTag({ maxDepth: 9 });

    const root = grid();

    // The list React is drawing now, reached by an Inertia visit.
    await armMineRowDrag(root, spy({ maxDepth: () => 2 }).handlers);

    const onto = itemFor(root, '9');

    onto.querySelector('[data-task-row]')?.setAttribute('data-depth', '1');
    boxOf(onto, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(false);
  });

  /**
   * ⚠️ AND A MISS MUST NOT OUTLIVE THE PAGE THAT ANSWERS IT. The reader lands
   * on a page stating no maximum, drags something — which is what used to write
   * the module-scope cache — and only then reaches the list. `ListHost.tsx`
   * refreshes `rowDragRef` every render, so the answer moves with the props;
   * asking on the frame rather than capturing at arm time is what makes that
   * reach the engine.
   */
  it('re-asks the limit rather than capturing it when the engine is armed', async () => {
    seedPageTag({ maxDepth: 9 });

    const root = grid();
    let stated = 0;

    await armMineRowDrag(root, spy({ maxDepth: () => stated }).handlers);

    const onto = itemFor(root, '9');

    onto.querySelector('[data-task-row]')?.setAttribute('data-depth', '1');
    boxOf(onto, 100, 40);

    // Still on the page that states none: everything is offered and the server
    // is left to refuse — `mineRowOrder.ts`'s own documented fallback.
    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(true);

    // The visit lands and `ListHost` re-renders with the list's own props.
    stated = 2;

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(false);
  });

  /** A page that genuinely states none behaves exactly as it did — the server decides. */
  it('offers the nest when the page states no maximum at all', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ maxDepth: () => 0 }).handlers);

    const onto = itemFor(root, '9');

    onto.querySelector('[data-task-row]')?.setAttribute('data-depth', '9');
    boxOf(onto, 100, 40);

    expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(true);
  });

  /**
   * ⚠️ THE PER-FRAME GUARANTEE, WHICH IS WHY THE CACHE EXISTED AND WHY IT NO
   * LONGER HAS TO. `accepts()` is asked from `trackHover()` on the drag's
   * animation frame — `web/drag/engine.ts:323`, "EVERY pointermove — dozens a
   * second". The old reader `JSON.parse`d the WHOLE Inertia payload to learn one
   * integer and cached the answer to survive that; a closure reading
   * `ListHost`'s ref costs a property read, so the value is both current AND
   * free. Nothing else would notice a regression here: the answer is identical
   * either way, so every behavioural test above passes whether the payload is
   * parsed once, never, or a hundred times.
   */
  it('reads the stated limit on every frame without parsing anything', async () => {
    // A tag is present and must be left alone even under the frame loop.
    seedPageTag({ maxDepth: 9 });

    const root = grid();
    const asked = vi.fn(() => 2);

    await armMineRowDrag(root, spy({ maxDepth: asked }).handlers);

    const onto = itemFor(root, '9');

    onto.querySelector('[data-task-row]')?.setAttribute('data-depth', '1');
    boxOf(onto, 100, 40);

    const parsing = vi.spyOn(JSON, 'parse');

    try {
      for (let frame = 0; frame < 25; frame++) {
        expect(target(root).accepts(itemFor(root, '7'), onto, { x: 0, y: 118 })).toBe(false);
      }

      expect(parsing).not.toHaveBeenCalled();
      // And it really was re-asked, rather than answered from a cache this
      // test would otherwise be unable to tell from the real thing.
      expect(asked.mock.calls.length).toBeGreaterThanOrEqual(25);
    } finally {
      parsing.mockRestore();
    }
  });

  it('unfolds the branch it armed over', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    target(root).onArm?.(itemFor(root, '9'));

    expect(watcher.onUnfold).toHaveBeenCalledWith('9');
  });

  it('reports the new parent, and puts the node back first', async () => {
    const root = grid();
    let parentAtCallback: Node | null = null;

    const watcher = spy();

    watcher.handlers.onRowNested = vi.fn((nest: MineRowNested) => {
      parentAtCallback = itemFor(root, '7').parentNode;
      watcher.onRowNested(nest);
    });

    await armMineRowDrag(root, watcher.handlers);

    const item = itemFor(root, '7');
    const from = zoneFor(root, 'section-11');

    press(item.querySelector('[data-mine-grip]'));
    zoneFor(root, 'section-12').appendChild(item);

    target(root).onDrop(item, itemFor(root, '9'));

    expect(parentAtCallback).toBe(from);
    expect(watcher.onRowNested).toHaveBeenCalledWith({ rowId: '7', parentId: '9' });
  });
});

describe('the collapsed sections head — list-dnd.js:1563-1591', () => {
  function head(root: Element): HoverTarget {
    return (optionsFor().hoverTargets ?? [])[1];
  }

  it('arms at once, and wears the drop-target mark', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(head(root).selector).toBe('[data-testid^="mine-list-group-head-"]');
    expect(head(root).dwellMs).toBe(0);
    expect(head(root).markClass).toBe('is-drop-target');
  });

  it('takes a row only while the sections own rows are not drawn', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const folded = root.querySelector('[data-testid="mine-list-group-head-section-12"]') as HTMLElement;
    const open = root.querySelector('[data-testid="mine-list-group-head-section-11"]') as HTMLElement;

    expect(head(root).accepts(itemFor(root, '7'), folded, { x: 0, y: 0 })).toBe(true);
    expect(head(root).accepts(itemFor(root, '7'), open, { x: 0, y: 0 })).toBe(false);
  });

  it('refuses a derived buckets head — it is not a place a row can be filed into', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    const bucket = root.querySelector('[data-testid="mine-list-group-head-overdue"]') as HTMLElement;

    bucket.closest(MINE_ROW_ZONE_SELECTOR)?.querySelector(`[${MINE_ROW_ITEM_ATTR}]`)?.remove();

    expect(head(root).accepts(itemFor(root, '7'), bucket, { x: 0, y: 0 })).toBe(false);
  });

  it('names no neighbours and says APPEND', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    const item = itemFor(root, '7');

    press(item.querySelector('[data-mine-grip]'));

    head(root).onDrop(item, root.querySelector('[data-testid="mine-list-group-head-section-12"]') as HTMLElement);

    expect(watcher.onRowDropped).toHaveBeenCalledWith({
      rowId: '7',
      groupKey: 'section-12',
      afterId: null,
      beforeId: null,
      atEnd: true,
      mountedIndex: 0,
    });
  });
});

describe('Alt + arrows — list-dnd.js:2296-2340', () => {
  it('moves the focused row up and down', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    const item = itemFor(root, '8');

    altKey(item, 'ArrowUp');
    altKey(item, 'ArrowDown');

    expect(watcher.onKeyMove.mock.calls.map((call) => call[0])).toEqual([
      { rowId: '8', groupKey: 'section-11', direction: -1 },
      { rowId: '8', groupKey: 'section-11', direction: 1 },
    ]);
  });

  it('answers the rows own box as well as the wrapper — either is the reader on the row', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    altKey(itemFor(root, '8').querySelector('[data-task-row]') as HTMLElement, 'ArrowUp');

    expect(watcher.onKeyMove).toHaveBeenCalledTimes(1);
  });

  it('leaves the chord to the control that has the caret', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    altKey(itemFor(root, '8').querySelector('input') as HTMLElement, 'ArrowUp');

    expect(watcher.onKeyMove).not.toHaveBeenCalled();
  });

  it('ignores an arrow with no Alt, and any other key', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    altKey(itemFor(root, '8'), 'ArrowUp', false);
    altKey(itemFor(root, '8'), 'ArrowLeft');

    expect(watcher.onKeyMove).not.toHaveBeenCalled();
  });

  // ⚠️ The dragged row keeps the focus, so the chord would run a second move
  // while the engine still holds its own landing.
  it('stands down during a pointer drag', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    document.body.classList.add('tasks-dragging');
    altKey(itemFor(root, '8'), 'ArrowUp');

    expect(watcher.onKeyMove).not.toHaveBeenCalled();
  });

  it('refuses a row in a derived bucket or the assigned group', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    altKey(itemFor(root, '21'), 'ArrowUp');
    altKey(itemFor(root, '31'), 'ArrowUp');

    expect(watcher.onKeyMove).not.toHaveBeenCalled();
  });

  it('refuses while the list is being selected from', async () => {
    const root = grid();
    const watcher = spy({ selecting: () => true });

    await armMineRowDrag(root, watcher.handlers);

    altKey(itemFor(root, '8'), 'ArrowUp');

    expect(watcher.onKeyMove).not.toHaveBeenCalled();
  });

  it('takes the key away from the page once it has acted, and not before', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(altKey(itemFor(root, '8'), 'ArrowUp').defaultPrevented).toBe(true);
    expect(altKey(itemFor(root, '8').querySelector('input') as HTMLElement, 'ArrowUp').defaultPrevented).toBe(false);
  });
});

describe('window.TasksListNest — the seam web/menu/row.ts reads', () => {
  interface Nest {
    offer(element: Element): MineNestOffer | null;
    apply(id: string | number, direction: 'in' | 'out'): void;
  }

  function nest(): Nest {
    return (window as unknown as { TasksListNest: Nest }).TasksListNest;
  }

  it('is published even before the engine is — nesting is not dragging', async () => {
    const root = grid();
    const arming = armMineRowDrag(root, spy().handlers);

    expect(nest()).toBeDefined();

    await arming;
  });

  it('never overwrites a real vanilla one', async () => {
    const mine = { offer: () => null, apply: () => {} };

    (window as unknown as { TasksListNest: unknown }).TasksListNest = mine;

    await armMineRowDrag(grid(), spy().handlers);

    expect(nest()).toBe(mine);
  });

  it('offers an indent for a row with a sibling above it', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ siblingAbove: () => '7' }).handlers);

    expect(nest().offer(itemFor(root, '8'))).toEqual({ why: null, out: false });
  });

  it('names the refusal for the first row of a group', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(nest().offer(itemFor(root, '7'))).toEqual({ why: 'indent_no_sibling', out: false });
  });

  it('says nothing for a row this list does not draw', async () => {
    const root = grid();

    await armMineRowDrag(root, spy().handlers);

    expect(nest().offer(document.createElement('div'))).toBeNull();
  });

  it('says nothing for a row this reader may not arrange', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ siblingAbove: () => '21' }).handlers);

    expect(nest().offer(itemFor(root, '31'))).toBeNull();
  });

  // ⚠️ A SUB-TASK ROW RESOLVES TO ITS PARENT'S WRAPPER — answering about the
  // parent would offer an indent of a task the reader did not open the menu
  // over.
  it('says nothing when the menu was opened over a sub-task row', async () => {
    const root = grid();

    await armMineRowDrag(root, spy({ siblingAbove: () => '7' }).handlers);

    const child = document.createElement('div');

    child.setAttribute('data-task-id', '77');
    itemFor(root, '8').appendChild(child);

    expect(nest().offer(child)).toBeNull();
  });

  it('indents under the sibling above', async () => {
    const root = grid();
    const watcher = spy({ siblingAbove: () => '7' });

    await armMineRowDrag(root, watcher.handlers);

    nest().apply('8', 'in');

    expect(watcher.onRowNested).toHaveBeenCalledWith({ rowId: '8', parentId: '7' });
  });

  // "an API that acts on a refusal it published is one wrong caller away from a
  // 422 the reader cannot explain" — `list-dnd.js:1774-1777`.
  it('re-asks, and refuses an indent it would have greyed out', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    nest().apply('7', 'in');

    expect(watcher.onRowNested).not.toHaveBeenCalled();
  });

  it('outdents a nested row to the top level, and refuses one that is already there', async () => {
    const root = grid();
    const watcher = spy();

    await armMineRowDrag(root, watcher.handlers);

    itemFor(root, '9').querySelector('[data-task-row]')?.setAttribute('data-depth', '1');

    nest().apply('9', 'out');
    nest().apply('8', 'out');

    expect(watcher.onRowNested).toHaveBeenCalledTimes(1);
    expect(watcher.onRowNested).toHaveBeenCalledWith({ rowId: '9', parentId: null });
  });

  it('does nothing for a task this list is not drawing', async () => {
    const root = grid();
    const watcher = spy({ siblingAbove: () => '7' });

    await armMineRowDrag(root, watcher.handlers);

    nest().apply('404', 'in');

    expect(watcher.onRowNested).not.toHaveBeenCalled();
  });
});

describe('the readers this engine publishes', () => {
  it('reads a rows id off the wrapper and a groups key off its testid', () => {
    const root = grid();

    expect(rowIdOf(itemFor(root, '7'))).toBe('7');
    expect(groupKeyOf(zoneFor(root, 'section-11'))).toBe('section-11');
    expect(groupKeyOf(null)).toBe('');
  });

  // The first `[data-task-row]` inside a wrapper is the row itself; an open
  // branch's own rows come later in document order.
  it('reads a rows facts off the box MineListRow marks, never a childs', () => {
    const root = grid();
    const item = itemFor(root, '8');

    item.insertAdjacentHTML('beforeend', '<div data-task-row data-task-id="88" data-space-id="9"></div>');

    expect(factsOf(item)).toMatchObject({ taskId: '8', spaceId: '3' });
  });
});

it('reads child destinations and restores the dragged child before reporting its slot', async () => {
  const container = grid();
  const parent = container.querySelector('[data-mine-row-for="7"]')!;
  const branch = document.createElement('div');
  branch.setAttribute('data-mine-children-of', '7');
  branch.innerHTML = rowMarkup('70', { 'data-child-of': '7', 'data-depth': '1' }) + rowMarkup('71', { 'data-child-of': '7', 'data-depth': '1' });
  parent.appendChild(branch);
  const child = branch.firstElementChild!;
  const { handlers, onRowDropped } = spy({ groupRole: key => key === 'children:7' ? 'section' : ROLES[key] ?? 'foreign' });
  await armMineRowDrag(container, handlers);
  const options = enableDrag.mock.calls[0][0] as Options;
  expect(branch.matches(options.zoneSelector)).toBe(true);
  child.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  branch.appendChild(child);
  options.onDrop(child, branch, 1, null);
  expect(branch.firstElementChild).toBe(child);
  expect(onRowDropped).toHaveBeenCalledWith({ rowId: '70', groupKey: 'children:7', afterId: '71', beforeId: null, atEnd: false, mountedIndex: 1 });
});

it('measures only direct items and refuses cross-board child zones', async () => {
  const container = grid();
  const branch = document.createElement('div');
  branch.setAttribute('data-mine-children-of', '31');
  container.querySelector('[data-mine-row-for="31"]')!.appendChild(branch);
  const { handlers } = spy({ groupRole: () => 'section' });
  await armMineRowDrag(container, handlers);
  const options = enableDrag.mock.calls[0][0] as Options & { zoneItemSelector: string };
  expect(options.zoneItemSelector).toBe(':scope > [data-mine-row-for]');
  expect(options.accepts!(container.querySelector('[data-mine-row-for="7"]')!, branch)).toBe(false);
});

it('refuses mouse and keyboard sorting when the row is not sortable', async () => {
  const container = grid();
  const item = container.querySelector('[data-mine-row-for="7"]')!;
  item.querySelector('[data-task-row]')!.setAttribute('data-mine-sortable', '0');
  const { handlers, onKeyMove } = spy();
  await armMineRowDrag(container, handlers);
  const options = enableDrag.mock.calls[0][0] as Options;
  item.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(options.canStart!(item)).toBe(false);
  item.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, altKey: true, key: 'ArrowDown' }));
  expect(onKeyMove).not.toHaveBeenCalled();
});
