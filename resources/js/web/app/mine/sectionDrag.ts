/**
 * `/mine`'s section headings, dragged into order — `web/drag/engine.ts` over markup React
 * owns, plus the arithmetic that decides the new order.
 *
 * The vanilla this ports is `list-sections.js:2274-2316`, whose own comments
 * state the four rules and are reproduced against the registration below:
 * the list's sections reorder among themselves and have nowhere else to go;
 * a MOUSE drags a heading by the heading, a FINGER by the grip alone; the
 * name and the buttons are still theirs; and `requireHandle` is what keeps a
 * ROW's drag from reordering the section around it (`web/drag/helpers.ts:164-176`).
 *
 * ⚠️ THE ITEM IS THE GROUP BOX, NOT THE HEADING — AND THE LIST BEING WINDOWED
 * IS WHY. `MineListWindow.ts:70-83` puts a section head in the SAME flat index
 * space as a row ("A section head is an item with an index exactly like a row…
 * It scrolls out of the window like anything else"), and `MineListView.tsx`
 * gates it with `drawn(start) && …` — so on a long list a heading two thousand
 * rows down has no node at all. An engine whose items were the headings would
 * measure a handful of them, count an index inside that handful, and post an
 * order with every off-screen section missing from it.
 *
 * What IS always mounted is the group BOX: `MineListWindow.ts`'s own
 * "⚠️ THE GROUP BOXES SURVIVE" — the window is drawn INSIDE the boxes, as
 * leading/trailing spacers, and the boxes themselves are never unmounted. So
 * they are the items, they are real siblings of one another under the grid,
 * every one of them is present at every scroll position, and `web/drag/engine.ts`'s own
 * `index` is therefore an index into the WHOLE list. The heading is only the
 * handle.
 *
 * ⚠️ AND THE ITEMS ARE NAMED BY THEIR ARIA ROLE, WHICH IS THE ONE MARK THIS
 * BATCH CAN RELY ON. `MineListView.tsx` (another batch's file) draws each group
 * as `role="rowgroup"` inside `role="grid"`, and neither this module nor
 * `MineSectionDrag.tsx` may add a `dataSet` to it. The roles say exactly what
 * the selectors mean — a section is a run of rows, the list is the grid — and
 * nothing else in that subtree wears either. If a later batch gives the column
 * headings a `rowgroup` of their own (which is what a `<thead>` is in ARIA),
 * `MINE_SECTION_ITEM_SELECTOR` is the one line to revise, and the
 * `headerSelector` below already keeps a drop off the top of the flow.
 *
 * ⚠️ THE ORDER IS ARITHMETIC, NOT A DOM READ — the departure from
 * `list-sections.js:2309-2315`, which answers a drop by re-reading
 * `list.querySelectorAll('.tasks-list-section')`. Here the drop reports WHICH
 * group moved and WHERE it landed, and `moveSectionTo()` below applies that to
 * the caller's own ordered keys. Two reasons, both from this page rather than
 * from taste: the authority on what the list contains is `page.listGroups`,
 * not the document (the document is a window onto it); and a group box carries
 * no id of its own to read back, only its heading does, and the headings of
 * the groups that did not move may not be mounted.
 *
 * ⚠️ THE GHOST GESTURE (`preview`), WHERE VANILLA USES THE LIVE ONE. This is a
 * real difference from `list-sections.js`, disclosed rather than smuggled.
 * `web/drag/engine.ts`'s live gesture re-inserts the dragged node on EVERY frame; each of
 * those moves a group box out of the order `WindowedMineList` computed its
 * spacers for, so a live section drag over a windowed list would leave blank
 * bands where rows are and rows where blanks are for the length of the
 * gesture. `preview` makes exactly ONE `insertBefore`, at the drop, which is
 * also what `subtaskDrag.ts` needs for React's sake — and it is
 * what the ROWS on this same list already do (`list-dnd.js`), so a section and
 * a task now move with the same gesture instead of two.
 *
 * ⚠️ AND THAT ONE MOVE IS UNDONE BEFORE THE CALLER SEES IT, the order
 * every React drag engine here keeps: READ the answer, PUT THE NODE BACK, hand it up, let
 * React perform the real move from the caller's own state. A group box is a
 * child of the grid and lands back under the same parent, which is the case
 * that "converges" under reconciliation anyway — restoring it is what makes
 * the optimistic order in `useMineSections.ts` the single account of where the
 * section is, rather than one of two.
 *
 * ⚠️ `enable()` CANNOT BE UNDONE, SO A CONTAINER IS ARMED ONCE — the `WeakSet`
 * every one of these files keeps, for this reason:
 * `web/drag/engine.ts`'s container listeners are anonymous closures that are never
 * removed, so arming twice is two ghosts, two `insertBefore`s and TWO POSTS.
 * Here it matters more than usual, because `MineSectionDrag.tsx` arms from
 * EVERY heading — see `armMineSectionDrag()`'s own docblock.
 */

import { enableDrag } from '../../seams';
// Straight at the module rather than through `ui/app`'s barrel — this file is
// a leaf the engine pulls in, and the barrel is every Tier A component on the
// product. `web/app/home/arrangement.ts` reaches into Tier A the same way.
import { MINE_LIST_FLOW_TESTID } from '@piju/ui/components/app/mine/MineListWindow';

/**
 * What may be dragged: one group's box. See this file's own docblock on why
 * this is the group and not the heading, and why it is named by its role.
 */
export const MINE_SECTION_ITEM_SELECTOR = '[role="rowgroup"]';

/**
 * Where it may be dropped: the list, and nowhere else —
 * `list-sections.js:2281-2283`'s own "the list itself: sections reorder among
 * themselves and have nowhere else to go".
 */
export const MINE_SECTION_ZONE_SELECTOR = '[role="grid"]';

/**
 * What sits at the top of the zone and must stay there —
 * `list-sections.js:2302-2303`'s `headerSelector: '.tasks-list-headings'`, with
 * one addition this port needs. `web/drag/helpers.ts:213-225`'s `firstSlot()` only asks
 * when the zone holds no items at all (unreachable here: a drag implies a
 * section), but the answer matters if it ever is: the LAST thing above the
 * groups is `MineListView`'s zero-height flow marker, and it is the origin of
 * every offset `MineListWindow.ts` computes. A group box inserted above it
 * would move the window's own zero.
 */
export const MINE_SECTION_HEADER_SELECTOR = `[data-testid="${MINE_LIST_FLOW_TESTID}"]`;

/**
 * The heading strip, as a mouse's handle —
 * `list-sections.js:2288-2295`'s `mouseHandleSelector`: "with a MOUSE, THE
 * WHOLE STRIP… every outliner a reader arrives from drags a heading by the
 * heading". Written by `MineSectionDrag.tsx`, and only on a heading that may
 * actually be reordered.
 */
export const MINE_SECTION_HEAD_ATTR = 'data-mine-section-head';

/** The `task_sections` row id, on the same wrapper. Never empty where the attribute above is present. */
export const MINE_SECTION_ID_ATTR = 'data-mine-section-id';

/** `MineListGroupShape.key` — what the optimistic reorder moves. On the same wrapper. */
export const MINE_SECTION_GROUP_ATTR = 'data-mine-section-group';

/** The section's own name, for the ghost's words. On the same wrapper. */
export const MINE_SECTION_NAME_ATTR = 'data-mine-section-name';

/**
 * The grip, and a FINGER's only way in —
 * `list-sections.js:2284-2294`: "A finger still gets the grip only: see
 * web/drag/engine.ts, where the strip cannot carry `touch-action: none` without stopping
 * the page scrolling from its own headings." Written by `MineSectionHead.tsx`
 * (Tier A) through `dataSet`, because the grip has to sit in the heading's own
 * gutter beside the chevron.
 */
export const MINE_SECTION_GRIP_ATTR = 'data-mine-section-grip';

/**
 * The ⋯ panel's own box — `MineSectionHead.tsx`'s `menuPanel`.
 *
 * ⚠️ IT IS DRAWN INSIDE THE HANDLE. With a mouse the whole heading strip
 * starts a drag (`mouseHandleSelector`), and the open menu hangs off that same
 * strip; `web/drag/engine.ts:904-923` steps over the menu's BUTTONS and its WIP box
 * because they are `INTERACTIVE`, but a press on the panel's own padding —
 * between two rows, or in its bottom margin — landed on the handle and carried
 * the section off. Found by review, 2026-09-10.
 */
export const MINE_SECTION_MENU_ATTR = 'data-mine-section-menu';

/** Where a node stood before the gesture took it. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** What a section drop settled on. */
export interface MineSectionDrop {
  /** The `task_sections` row id of the section that moved. Never `''` — a bucket cannot reach here (`accepts` below). */
  sectionId: string;
  /** That section's `MineListGroupShape.key`. */
  groupKey: string;
  /**
   * Its index among EVERY group after the drop — buckets included, exactly as
   * `web/drag/engine.ts:1437-1438` counted it (`landed.indexOf(dropped)` over the zone's
   * items, read once the node was already in its slot). Feed it to
   * `moveSectionTo()` with the order the list stood in beforehand.
   */
  toIndex: number;
}

export interface MineSectionDragHandlers {
  /**
   * A section landed.
   *
   * ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS when this is called — apply
   * `moveSectionTo()` to your own ordered keys and let React do the move.
   */
  onSectionDropped(drop: MineSectionDrop): void;
}

/** Containers whose section engine is registered. See this file's docblock. */
const ARMED = new WeakSet<Element>();

/** The load that is arming a container right now — see `armMineSectionDrag()`. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

/** The latest callbacks for a container, re-read on every drop. */
const HANDLERS = new WeakMap<Element, MineSectionDragHandlers>();

// ------------------------------------------------------------- the arithmetic

/**
 * The order after a group has been carried to `toIndex`.
 *
 * ⚠️ `toIndex` IS THE INDEX IT ENDS AT, NOT THE ONE IT WAS DROPPED IN FRONT OF
 * — `web/drag/engine.ts` counts it with the node already in its slot, so the removal has
 * already happened by the time the number exists. Splicing out first and back
 * in at exactly that index is therefore the identity for a drop onto a
 * section's own place, which is what a reader who changes their mind mid-drag
 * gets.
 *
 * A key that is not in `keys` answers with the list unchanged rather than
 * appending it: the caller has redrawn from the server underneath the gesture,
 * and inventing a place for a group that is no longer in the list is how a
 * reorder posts an id the board does not have.
 */
export function moveSectionTo(keys: readonly string[], key: string, toIndex: number): string[] {
  const from = keys.indexOf(key);

  if (from === -1) return keys.slice();

  const next = keys.slice();

  next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, key);

  return next;
}

/**
 * Do these two lists name the same groups, in any order?
 *
 * What an optimistic order is kept AGAINST: a redraw that brings the same
 * groups back is the server agreeing (or not yet knowing) about an order this
 * reader has already moved, and the local one stands; a redraw that brings a
 * DIFFERENT set is a new list, and a stale order over it would place groups by
 * a plan drawn for something else.
 */
export function sameGroupSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;

  const seen = new Set(a);

  return b.every((key) => seen.has(key));
}

/** Do these two lists name the same groups in the same places? What a rollback is gated on — see `useMineSections.ts`'s own `reorderSections`. */
export function sameGroupOrder(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;

  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/**
 * `groups`, in `order`'s order.
 *
 * Anything `order` does not name keeps its own relative place at the end — a
 * shape that cannot happen while `sameGroupSet()` guards the call, and that
 * answers with every group present rather than with a hole if it ever does.
 */
export function orderGroupsBy<T extends { key: string }>(groups: readonly T[], order: readonly string[]): T[] {
  const at = new Map(order.map((key, index) => [key, index]));
  const last = order.length;

  return groups
    .map((group, index) => ({ group, rank: at.get(group.key) ?? last + index }))
    .sort((one, other) => one.rank - other.rank)
    .map((entry) => entry.group);
}

/**
 * The ids to post, in `order`'s order — `list-sections.js:96-101`'s own
 * `orderOf()`, including its rule: "The unsectioned bucket is dropped: it has
 * no id, and sending an empty one would be asking the server to reorder
 * something that does not exist." A derived bucket and the "Assigned to me"
 * heading go the same way, and so does anything whose id does not parse.
 */
export function sectionIdsInOrder(
  groups: ReadonlyArray<{ key: string; sectionId: string | null }>,
  order: readonly string[]
): number[] {
  const idOf = new Map(groups.map((group) => [group.key, group.sectionId]));

  return order
    .map((key) => Number(idOf.get(key) ?? ''))
    // `!== 0`, not `> 0`: the desktop names a section it has not synced yet by `-seq`.
    .filter((id) => Number.isFinite(id) && id !== 0);
}

// ------------------------------------------------------------------ the engine

/** The heading wrapper inside a group box, or null where that group draws none (a bucket, or a heading scrolled out of the window). */
function headOf(item: Element): Element | null {
  return item.querySelector(`[${MINE_SECTION_HEAD_ATTR}]`);
}

/** The `task_sections` id a group box answers to, or null when it is not a real section. */
function sectionIdOf(item: Element): string | null {
  const id = headOf(item)?.getAttribute(MINE_SECTION_ID_ATTR) ?? '';

  return id.trim() === '' ? null : id.trim();
}

function groupKeyOf(item: Element): string | null {
  const key = headOf(item)?.getAttribute(MINE_SECTION_GROUP_ATTR) ?? '';

  return key === '' ? null : key;
}

/** The ghost's words: whatever the section calls itself. */
function nameOf(item: Element): string {
  return headOf(item)?.getAttribute(MINE_SECTION_NAME_ATTR)?.trim() ?? '';
}

function originOf(node: Element | null): Origin | null {
  if (node === null || node.parentNode === null) {
    return null;
  }

  return { node, parent: node.parentNode, next: node.nextSibling };
}

/**
 * Put a node back where the gesture found it, including its fallback: the anchor can have gone (a redraw landed
 * mid-drag) and `insertBefore` throws for a `next` that is no longer a child,
 * so appending into the right PARENT is what matters and the sibling is a
 * courtesy.
 */
function restore(origin: Origin | null, node: Element): void {
  if (origin === null || origin.node !== node || !document.contains(origin.parent)) {
    return;
  }

  try {
    origin.parent.insertBefore(node, origin.next);
  } catch {
    try {
      origin.parent.appendChild(node);
    } catch {
      // The parent left in a concurrent redraw. React owns this subtree and is
      // about to redraw it from the state the caller is setting.
    }
  }
}

/**
 * Register the section engine over one list, once, and keep its callbacks
 * fresh.
 *
 * `container` is the grid itself — `MineListView`'s `role="grid"` box, which is
 * both this engine's container and its only zone, the shape `noteDrag.ts` keeps
 * for a list that is its own zone.
 *
 * ⚠️ EVERY HEADING CALLS THIS, WITH THE SAME CONTAINER AND EQUIVALENT
 * HANDLERS. `MineSectionDrag.tsx` arms from its own layout effect rather than
 * asking the page for one wiring point, because the grid is a Tier A node
 * neither that file nor this one may put a ref on. The `WeakSet` makes the
 * second and every later call a no-op past the `HANDLERS` write, and the
 * handlers a heading passes say nothing about WHICH heading passed them — the
 * drop reads the dragged section off the DOM — so the last writer winning is
 * not a race, it is the same answer twice.
 *
 * ⚠️ IT IS `async` BECAUSE `web/drag/engine.ts` IS NOT ONE OF THE LAYOUT'S MODULES, and
 * the `WeakSet` is written BEFORE the await on purpose: two calls in one tick
 * — which is exactly what a list of headings mounting together produces —
 * would otherwise both pass the check while the import was in flight and arm
 * the same element twice.
 *
 * ⚠️ `.catch(() => {})` ON THE IMPORT, matching every other engine here: a
 * blocked or 404'd chunk must leave a list whose sections cannot be dragged,
 * not a rejected promise out of an effect.
 */
export async function armMineSectionDrag(container: HTMLElement, handlers: MineSectionDragHandlers): Promise<void> {
  HANDLERS.set(container, handlers);

  if (ARMED.has(container)) {
    return;
  }

  // ⚠️ THE IN-FLIGHT PROMISE IS THE LOCK, NOT A FLAG SET AFTERWARDS. Three
  // headings call this in the same tick, and the engine must be enabled ONCE
  // — a second `enableDrag()` on the same container means a second
  // `pointerdown` listener and two writes per drop. `ARMED` alone cannot do
  // it: it is written after an `await`, by which time every caller is already
  // past its own check. Recording the promise here, synchronously, is what
  // makes the later callers wait for the first rather than start their own.
  //
  // ⚠️ AND A FAILED LOAD IS NOT CACHED. A chunk that was slow, blocked, or
  // 404'd by a deploy mid-session used to leave the container looking armed
  // for the life of the page, with section dragging silently dead and no
  // second try — `web/assignable.ts` keeps the same rule for the same reason.
  // Found by review, 2026-09-10.
  const already = ARMING.get(container);

  if (already !== undefined) {
    await already;

    return;
  }

  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  const loading = import('../../drag/engine').then(
    () => true,
    () => false
  );

  ARMING.set(container, loading);

  const loaded = await loading;

  if (!loaded) {
    ARMING.delete(container);

    return;
  }

  ARMED.add(container);

  /** Where the group box under the pointer stood when it was picked up. */
  let origin: Origin | null = null;

  /** Whether the press that is starting landed inside an open ⋯ panel — see `MINE_SECTION_MENU_ATTR`. */
  let insideMenu = false;

  /**
   * ⚠️ CAPTURE PHASE, and it applies to every
   * control in the strip: `PressResponder` calls `stopPropagation()` for every
   * non-disabled `Pressable` in the path (measured on page 6 as capture 1 /
   * bubble 0), and the heading holds three of them. A bubble-phase listener
   * here would miss the press that starts a drag from the ⋯ button's own
   * padding.
   */
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      origin = target instanceof Element ? originOf(target.closest(MINE_SECTION_ITEM_SELECTOR)) : null;

      // See `MINE_SECTION_MENU_ATTR`. Recorded here, in the capture phase,
      // because `canStart` below is handed the ITEM and never the press.
      insideMenu = target instanceof Element && target.closest(`[${MINE_SECTION_MENU_ATTR}]`) !== null;
    },
    true
  );

  // ⚠️ ASSIGNED TO A `const` AND PASSED BY NAME, NOT WRITTEN INLINE — the shape
  // `rowDrag.ts` uses, and for the same reason. `DragOptions` in
  // `web/seams.ts` types the five members those engines need;
  // `mouseHandleSelector`, `headerSelector` and `accepts` are real options of
  // `web/drag/engine.ts:137-236` that it does not list, and TypeScript's excess-property
  // check only fires on a fresh object literal at the call site. Widening that
  // interface is an edit to a file this batch does not own; the indirection is
  // the same one that already stands beside it.
  const options = {
    container,
    itemSelector: MINE_SECTION_ITEM_SELECTOR,
    zoneSelector: MINE_SECTION_ZONE_SELECTOR,
    handleSelector: `[${MINE_SECTION_GRIP_ATTR}]`,
    // ⚠️ AND WITH A MOUSE, THE WHOLE STRIP — `list-sections.js:2288-2295`. The
    // name and the buttons are still theirs: `web/drag/engine.ts:904-923` refuses a
    // press whose nearest `INTERACTIVE` ancestor is inside the item, and every
    // control in this heading is one — `@piju/ui`'s `Pressable` renders
    // `role="button"` as a real `<button>` (react-native-web's
    // `propsToAccessibilityComponent`) and `TextInput` as a real `<input>`, so
    // that rule reaches them here exactly as it reaches Blade's.
    mouseHandleSelector: `[${MINE_SECTION_HEAD_ATTR}]`,
    // ⚠️ THE HANDLE IS THE ONLY WAY IN, MOUSE INCLUDED —
    // `list-sections.js:2296-2301`. A section CONTAINS the rows, which are
    // draggable by their own engine, and without this a press on a row started
    // the row and the section around it at once: "moving a task between
    // sections reordered the sections instead" (`web/drag/helpers.ts:164-176`).
    requireHandle: true,
    headerSelector: MINE_SECTION_HEADER_SELECTOR,
    // ⚠️ THE PSEUDO-SECTION IS NOT A SECTION — `list-sections.js:2304-2307`.
    // The unsectioned bucket, every derived bucket and the "Assigned to me"
    // heading have no row in `task_sections` to reorder; they draw no handle
    // at all here, so this is the second guard rather than the only one.
    accepts: (item: Element): boolean => sectionIdOf(item) !== null,
    // ⚠️ ASKED ON EVERY PRESS, which is what makes this the right hook for a
    // fact about the press rather than about the item — `web/drag/engine.ts:863-870`'s
    // own note ("a page can turn its own dragging off long after this was
    // registered"). See `MINE_SECTION_MENU_ATTR`.
    canStart: (): boolean => !insideMenu,
    preview: (item: Element): string => nameOf(item),
    onDrop: (dropped: Element, _zone: Element, index: number): void => {
      // ⚠️ READ FIRST, RESTORE SECOND — the order every engine here states.
      // The id and the key live on the heading INSIDE the dropped box, which
      // the restore below does not touch; reading them first is the habit, and
      // the node going back under React's feet before anything else runs is
      // the point.
      const sectionId = sectionIdOf(dropped);
      const groupKey = groupKeyOf(dropped);

      restore(origin, dropped);
      origin = null;

      if (sectionId === null || groupKey === null) {
        return;
      }

      HANDLERS.get(container)?.onSectionDropped({ sectionId, groupKey, toIndex: index });
    },
  };

  enableDrag(options);
}
