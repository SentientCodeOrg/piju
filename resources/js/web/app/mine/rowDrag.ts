/**
 * `/mine`'s task rows, dragged into order — `web/drag/engine.ts` over markup React owns.
 *
 * The vanilla this ports is `list-dnd.js:1622-1706`, the first of that file's
 * two engines: top-level rows, between sections and within one, and INTO a task,
 * which makes them its sub-tasks. Its arithmetic is `mineRowOrder.ts`; its
 * writes are `useMineRowMove.ts`; this file is the registration and nothing
 * else. `sectionDrag.ts` is the same job one level up and every rule below that
 * is also its rule says so by name.
 *
 * Children are direct items of their own parent zone. One engine resolves
 * the closest marked item, so a child press cannot pick up its ancestor.
 * Section wrappers retain the full branch when their parent travels.
 *
 * ⚠️ THE ITEM IS THE ROW WRAPPER — `MineListView.tsx:530-541`'s own
 * `dataSet={{ mineRowFor }}`, and that file states the reason in its own words:
 * the wrapper "is the row's whole extent…, it is a real sibling of every other
 * row in its group, and it is what `web/drag/engine.ts` counts an index among. A mark on
 * the inner `MineListRow` would name a node that is not the engine's item and
 * does not carry the branch."
 *
 * ⚠️ THE GHOST GESTURE (`preview`), WHICH IS ALSO WHAT VANILLA USES HERE —
 * `list-dnd.js:1659-1663`: "THE LIST DRAGS AS A PREVIEW… Live reordering, which
 * the board keeps, read here as rows flickering inside a dense table." The
 * paragraph `sectionDrag.ts:49-58` adds is the React half and applies word for
 * word: `web/drag/engine.ts`'s live gesture re-inserts the dragged node on EVERY frame,
 * each of those moves a node out of the order `WindowedMineList` computed its
 * spacers for, and `preview` makes exactly ONE `insertBefore`, at the drop.
 *
 * ⚠️ AND THAT ONE MOVE IS UNDONE BEFORE THE CALLER SEES IT — the order every
 * engine in this directory states: READ the answer, PUT THE NODE BACK, hand it
 * up, let React perform the real move from the caller's own state.
 *
 * ⚠️ THE ENGINE'S OWN `index` AND `neighbours` ARE BOTH IGNORED, exactly as
 * `list-dnd.js:1676-1681` ignores them — for a different reason that lands in
 * the same place. There it is fragmentation: a section is split across as many
 * tbodies as it has branches, so a per-zone answer names a neighbour from the
 * wrong fragment. Here it is two things. The list is WINDOWED, so `index` is an
 * index among the rows that happen to be mounted and not among the group's;
 * and `web/drag/helpers.ts`'s own `neighbourIds()` reads `data-task-id` (`:288`), which
 * this engine's items — the wrappers — do not carry. So the pair is read off
 * the zone's own `[data-mine-row-for]` items here, and then read AGAIN off the
 * caller's whole group before it is sent (`mineRowOrder.ts`'s own docblock on
 * why the null half of a mounted pair is the half that lies).
 *
 * ⚠️ `enable()` CANNOT BE UNDONE, SO A CONTAINER IS ARMED ONCE, and the lock is
 * the in-flight promise recorded SYNCHRONOUSLY — `sectionDrag.ts:368-380`'s own
 * `ARMING`, kept for its own reason: a `WeakSet` written after an `await` lets
 * every caller in the same tick past its own check while the import is in
 * flight, and a second `enableDrag()` on one container is a second
 * `pointerdown` listener — one drop, two writes.
 *
 * ⚠️ AND THE SETS ARE THIS FILE'S OWN, NOT SHARED WITH `sectionDrag.ts`.
 * THE RULE: two engines arm the SAME container
 * element here (the grid), so one set keyed on the element alone would let the
 * second `enable()` through as "not yet armed" or block it as "already armed"
 * depending on which ran first.
 */

import { enableDrag } from '../../seams';
import { MINE_SECTION_MENU_ATTR } from './sectionDrag';
// Straight at the module rather than through `ui/app`'s barrel — `sectionDrag.ts`
// reaches for the same constant the same way, and for the same reason.
import { MINE_LIST_FLOW_TESTID } from '@piju/ui/components/app/mine/MineListWindow';
import {
  inNestBand,
  mayDrag,
  mayNestOnRow,
  nestOffer,
  type MineNestOffer,
  type MineRowFacts,
  type MineRowGroupRole,
} from './mineRowOrder';

export type { MineRowGroupRole };

// ────────────────────────────────────────────────────────────── what it reads

/** `MineListView.tsx:540`'s `dataSet={{ mineRowFor }}` — the row wrapper, and this engine's item. */
export const MINE_ROW_ITEM_ATTR = 'data-mine-row-for';

/** The grip, and a FINGER's only way in — `MineListRow`'s `dataSet={{ mineGrip: '' }}` (the stage-2b contract's own name for `list-row.blade.php:215-235`'s `.tasks-grip`). */
export const MINE_ROW_GRIP_ATTR = 'data-mine-grip';

/** `MineListRow`'s own outermost row box — the stage-2b contract's `dataSet={{ taskRow: '' }}`, which is `.tasks-row` said in React. */
export const MINE_ROW_BOX_ATTR = 'data-task-row';

/** `MineListRow`'s `dataSet={{ taskId }}` — the id the WRITES use, and the one `web/drag/helpers.ts`'s own `rowId()` would look for. */
export const MINE_ROW_ID_ATTR = 'data-task-id';

/**
 * One group's box — `MineListView.tsx:453`'s `role="rowgroup"`, which is both
 * this engine's zone and `sectionDrag.ts`'s item.
 *
 * ⚠️ NAMED BY ITS ARIA ROLE, for `sectionDrag.ts:29-37`'s own reason: the roles
 * say exactly what the selectors mean — a section is a run of rows, the list is
 * the grid — and nothing else in that subtree wears either.
 */
export const MINE_ROW_ZONE_SELECTOR = '[role="rowgroup"]';
const ALL_ROW_ZONES = `${MINE_ROW_ZONE_SELECTOR}, [data-mine-children-of]`;

/** The list itself — `MineListView.tsx:380`'s `role="grid"`, this engine's container. */
export const MINE_ROW_CONTAINER_SELECTOR = '[role="grid"]';

/**
 * What sits at the top of the flow and must stay there — `sectionDrag.ts:95-105`'s
 * own `headerSelector`, and the identical argument: `MineListView`'s zero-height
 * flow marker is the origin of every offset `MineListWindow.ts` computes, and a
 * node inserted above it would move the window's own zero.
 *
 * ⚠️ THE STAGE-2b CONTRACT CALLS THIS "THE FLOW CONTAINER" AND ASKS FOR IT AS
 * THE ENGINE'S `container`. It cannot be one: `MineListView.tsx:412` draws it as
 * `<View testID={MINE_LIST_FLOW_TESTID} />`, a childless zero-height SIBLING of
 * the group boxes, so an engine bound to it would fail `container.contains(target)`
 * (`web/drag/engine.ts:862`) for every row on the page and no press would ever start a
 * drag. `sectionDrag.ts` — the contract's own reference implementation — already
 * treats it as the `headerSelector` and arms the GRID, and this file does the
 * same. Reported to the lead rather than worked around silently.
 */
export const MINE_ROW_HEADER_SELECTOR = `[data-testid="${MINE_LIST_FLOW_TESTID}"]`;

/** `MineListView.tsx:454`'s `testID={`mine-list-group-${group.key}`}` — how a zone says which group it is. */
export const MINE_GROUP_TESTID_PREFIX = 'mine-list-group-';

/** `MineListView.tsx:502`'s `testID={`mine-list-group-head-${group.key}`}` — the heading strip, which is the collapsed-section drop target. */
export const MINE_SECTION_HEAD_TESTID_PREFIX = 'mine-list-group-head-';

/** `MineListRow.tsx:1407/1419`'s `part('title')` — `${testID}-title-${id}`, where `MineListView` passes `testID="mine-row"`. The ghost's words. */
export const MINE_ROW_TITLE_TESTID_PREFIX = 'mine-row-title-';

/**
 * A press that belongs to a control rather than to the drag.
 *
 * ⚠️ MOST OF THIS IS `web/drag/engine.ts`'s SECOND OPINION, AND ON PURPOSE. `web/drag/engine.ts:904-923`
 * already refuses a press whose nearest `INTERACTIVE` ancestor
 * (`input, select, textarea, button, a, label, option`, `web/drag/helpers.ts:682`) is inside the
 * item, and react-native-web draws `Pressable role="button"` as a real
 * `<button>` and `TextInput` as a real `<input>` — so the title field, the ⋯,
 * the open button and every picker option are already its business. Naming them
 * again here is what makes this rule readable and testable in ONE place, the way
 * `MineSectionDrag.tsx:36-43` keeps the first of two guards beside the second.
 *
 * ⚠️ THE PANELS ARE THE HALF `web/drag/engine.ts` CANNOT SEE, and they are why this
 * constant exists at all. An open picker's own box is a `View`
 * (`MineInlinePicker.tsx:662`'s `role="listbox"`), a row menu's is a `View`
 * (`role="menu"`), and their PADDING — between two options, in a bottom margin —
 * is not interactive by any tag test. `sectionDrag.ts:136-145` met exactly this
 * one level up: "a press on the panel's own padding… landed on the handle and
 * carried the section off. Found by review, 2026-09-10."
 *
 * ⚠️ AND `[data-mine-section-menu]`, THOUGH IT IS NOT INSIDE A ROW. A section's
 * ⋯ panel is drawn in the heading and hangs over the rows below it, so a press
 * on its padding is geometrically on a row; `closest()` walks the TREE and finds
 * the heading rather than a row, so this is belt rather than braces — and it
 * stays, because the day that panel is drawn into a portal the geometry is all
 * there is.
 */
export const MINE_ROW_NO_DRAG_SELECTOR = [
  '[role="listbox"]',
  '[role="menu"]',
  '[role="combobox"]',
  '[role="dialog"]',
  'input',
  'select',
  'textarea',
  'button',
  'a',
  'label',
  'option',
  '[contenteditable="true"]',
  `[${MINE_SECTION_MENU_ATTR}]`,
].join(', ');

// ─────────────────────────────────────────────────────────────── what it reports

/** Where one row drag landed. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS by the time the caller is told. */
export interface MineRowDrop {
  /** The row that moved — its `data-mine-row-for`. */
  rowId: string;
  /** The group it landed in — `MineListGroupShape.key`. */
  groupKey: string;
  /**
   * The MOUNTED row immediately above it after the drop, or null. Read off the
   * zone's own items, never from `web/drag/engine.ts`'s `neighbours` argument — see this
   * file's own docblock.
   *
   * ⚠️ IT LOCATES THE DROP AND IT IS NOT WHAT GETS SENT. A null half means "no
   * mounted row that way", which on a windowed list is not the same claim as
   * "the head of the group" — `useMineRowMove.ts` turns this pair into a place
   * in the caller's whole order and reads a fresh pair off THAT.
   */
  afterId: string | null;
  /** The mounted row immediately below it, or null. Same rule. */
  beforeId: string | null;
  /**
   * The row was dropped on a section's HEAD, which means APPEND —
   * `list-dnd.js:1563-1591`. A folded section draws none of its rows, so the
   * heading is the only surface a pointer can reach, and there is no arriving
   * group on screen to read a pair off: "the end", which the server clamps, is
   * the honest answer and the one this gesture has always meant.
   */
  atEnd: boolean;
  /**
   * `web/drag/engine.ts`'s own index for this drop.
   *
   * ⚠️ IT IS AN INDEX AMONG THE MOUNTED ROWS AND NOT AMONG THE GROUP'S — the
   * name says so on purpose. Reported because it is the truth about the gesture
   * and because an unwindowed list (a fixture, a short board) is the case where
   * the two agree; never used to place anything.
   */
  mountedIndex: number;
}

/**
 * A row got a new parent — carried onto another row and dwelt there
 * (`list-dnd.js:1518-1546`), or sent there by the row menu's Indent / Outdent
 * (`applyNest()`, `:1781-1834`).
 *
 * ⚠️ ONE SHAPE FOR BOTH, BECAUSE IT IS ONE ACT — `reparent()`'s own words
 * (`list-dnd.js:962-966`): "SHARED BY BOTH ENGINES, because it is one act… Two
 * copies of this is how the two drags come to disagree about what a drop into
 * the same tbody means." The two vanilla call sites build the identical
 * `parentPayload(parentId, undefined, null, AT_END)`, so there is one payload
 * here as well.
 */
export interface MineRowNested {
  /** The row that moved. */
  rowId: string;
  /**
   * The row that becomes its parent, or null to promote it to the top level.
   *
   * ⚠️ AN OUTDENT IS ALWAYS `null` ON THIS LIST, AND VANILLA IS WHY. `applyNest()`
   * reads `data-parent-of-parent` for the grandparent (`:1808-1811`) — "stated
   * by the row, never read back through the parent row's own `data-child-of`:
   * the list draws two levels, so a grandparent may be nowhere in the document"
   * — and Blade hardcodes that attribute to `''` everywhere, because the list
   * renders one child level (the stage-2 map's §8). `''` is the endpoint's
   * explicit null.
   */
  parentId: string | null;
}

/** One `Alt`+arrow press that survived every guard — `list-dnd.js:2302-2337`. */
export interface MineRowKeyMove {
  rowId: string;
  groupKey: string;
  /** -1 up, 1 down. */
  direction: -1 | 1;
}

/**
 * What the engine needs of the page, and what it tells the page.
 *
 * ⚠️ THE FACTS ARE ASKED FOR RATHER THAN WALKED FOR, AND WINDOWING IS WHY.
 * `list-dnd.js` answers every one of these from the document — `subtreeIds()`
 * walks the child groups, `previousSibling()` walks the siblings, the group's
 * kind is a class on an ancestor. A windowed list has a slice of its rows
 * mounted and draws two levels at most, so each of those walks would answer
 * confidently about a list that is mostly not there. The caller has
 * `listGroups` and `allSubtasksByParent`; it is asked.
 */
export interface MineRowDragHandlers {
  /** A row landed in a group. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS — apply the move to your own order and let React do it. */
  onRowDropped(drop: MineRowDrop): void;
  /**
   * A row got a new parent, by drag OR through the row menu's Indent/Outdent
   * (`window.TasksListNest.apply()`, which `web/menu/row.ts` calls).
   * Every successful reparent redraws — `list-dnd.js:1017-1021`.
   */
  onRowNested(nest: MineRowNested): void;
  /** `Alt`+`ArrowUp`/`ArrowDown` on a focused row, past every guard `list-dnd.js:2302-2337` applies. */
  onKeyMove(move: MineRowKeyMove): void;
  /**
   * A nest target armed over a row whose branch is folded — open it.
   * `list-dnd.js:1531-1544`: "revealing them turns 'drop blind onto the parent'
   * into 'carry on into the branch and pick the exact slot'." Vanilla clicks the
   * twisty so `list-inline` stays the one owner of what unfolding means; here
   * the fold is React state and the caller is that owner.
   */
  onUnfold(rowId: string): void;
  /** What this group is to a row — see {@link MineRowGroupRole}. An unknown key answers `'foreign'`, which refuses everything. */
  groupRole(groupKey: string): MineRowGroupRole;
  /**
   * The row immediately above this one AMONG ITS SIBLINGS, or null —
   * `previousSibling()` (`list-dnd.js:1925-1940`): "Not the previous row on
   * screen: that may be a grandchild of the row above, and indenting under it
   * would jump two levels."
   *
   * ⚠️ ONE ANSWER FOR TWO QUESTIONS, exactly as vanilla keeps it. `nestOffer()`
   * only asks whether there IS one (`indentRefusal`'s `hasSibling`); `applyNest()`
   * then indents UNDER it (`:1796-1797`). Two accessors would be two walks of
   * the same list, and the day they disagreed the menu would offer an indent and
   * then post a parent nobody named.
   */
  siblingAbove(rowId: string): string | null;
  /** Every id under this row — `subtreeIds()` (`list-dnd.js:390-419`), from `allSubtasksByParent`. */
  subtreeIds(rowId: string): readonly string[];
  /**
   * `TaskTree::MAX_DEPTH` as the CURRENT page states it, or `0` for "it does
   * not" — `MineListProps.maxDepth`, which `MineWire::PROPS_BY_VIEW['list']`
   * ships and `ListHost.tsx` reads straight off its own props.
   *
   * ⚠️ `0` IS "NO STATED MAXIMUM", NOT "ZERO DEEP", and it is the same
   * permissive fallback the deleted `window.TASKS_MAX_DEPTH` answered with:
   * `mineRowOrder.ts:186-188` returns early and `nestOffer()` passes
   * `Infinity`, so the depth rule cannot fire and the server decides. A page
   * that genuinely lacks the prop behaves exactly as it does today.
   *
   * ⚠️ ASKED, NOT CAPTURED — AND THAT IS THE WHOLE POINT OF THE SEAM. This
   * used to be read off `<script data-page>`, parsed once and cached at module
   * scope. Blade writes that tag ONCE and Inertia's runtime only ever reads it
   * (`getInitialPageFromDOM`); a visit never rewrites it. Since `maxDepth` is
   * list-only while `/`, `/plan` and `/mine` are all in `Chrome::REACT_EXACT`,
   * a reader who landed anywhere but the list and walked to it — the common
   * journey, not an edge — was answered by a page that states no maximum, in
   * the PERMISSIVE direction: the over-deep nest was offered, posted, and
   * refused by the server with a 422. Found by review, 2026-09-18.
   *
   * ⚠️ AND IT IS CHEAP ENOUGH TO ASK ON THE FRAME, which the tag was not. Two
   * of this file's three readers sit in `accepts()`, which `web/drag/engine.ts`
   * calls from `trackHover()` — its own words, `:323`: "EVERY pointermove —
   * dozens a second". A closure reading `ListHost`'s ref is a property read;
   * `JSON.parse` over the whole payload (145 kB and 0.28 ms on a measured
   * `/mine`) is why the cache existed at all. There is now nothing to cache
   * and nothing to invalidate.
   */
  maxDepth(): number;
  /** `table.classList.contains('is-selecting')` — bulk mode, where nothing drags (`list-dnd.js:836`). */
  selecting(): boolean;
}

// ───────────────────────────────────────────────────────────────── the plumbing

/** Where a node stood before the gesture took it — `sectionDrag.ts`'s own `Origin`. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** Containers whose ROW engine is registered. See this file's docblock on why this is not `sectionDrag.ts`'s set. */
const ARMED = new WeakSet<Element>();

/** The load that is arming a container right now — `sectionDrag.ts`'s own `ARMING`, and its docblock is the long form. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

/** The latest callbacks for a container, re-read on every drop. */
const HANDLERS = new WeakMap<Element, MineRowDragHandlers>();

function originOf(node: Element | null): Origin | null {
  if (node === null || node.parentNode === null) {
    return null;
  }

  return { node, parent: node.parentNode, next: node.nextSibling };
}

/**
 * Put a node back where the gesture found it — `sectionDrag.ts`'s
 * own `restore()` verbatim, including its fallback: the anchor can have gone (a
 * redraw landed mid-drag) and `insertBefore` throws for a `next` that is no
 * longer a child, so appending into the right PARENT is what matters and the
 * sibling is a courtesy.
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

/** The id a row wrapper answers to, or `''` where it names none. */
export function rowIdOf(item: Element): string {
  return (item.getAttribute(MINE_ROW_ITEM_ATTR) ?? '').trim();
}

/**
 * The group key a zone answers to, or `''` where it names none.
 *
 * ⚠️ THE HEADING'S OWN TESTID SHARES THIS PREFIX (`mine-list-group-head-…`) AND
 * CANNOT REACH HERE: a heading is not a `role="rowgroup"`, and every caller
 * below asks this of a zone. Said out loud because the prefixes look alike.
 */
export function groupKeyOf(zone: Element | null): string {
  const parentId = zone?.getAttribute('data-mine-children-of');
  if (parentId != null) return `children:${parentId}`;
  const testId = zone?.getAttribute('data-testid') ?? '';

  return testId.startsWith(MINE_GROUP_TESTID_PREFIX) ? testId.slice(MINE_GROUP_TESTID_PREFIX.length) : '';
}

/**
 * One row's own `data-*` answers, off the node `MineListRow` marks.
 *
 * ⚠️ THE FIRST `[data-task-row]` INSIDE THE WRAPPER IS THE ROW ITSELF. A row
 * that has its branch open draws its sub-tasks inside the same wrapper
 * (`MineListRow.tsx:1530-1544`) and they come later in document order, so the
 * first match is the top-level row and never one of its children.
 */
export function factsOf(item: Element): MineRowFacts {
  const box = item.querySelector(`[${MINE_ROW_BOX_ATTR}]`) ?? item;
  const read = (name: string): string | null => box.getAttribute(name);

  return {
    taskId: read(MINE_ROW_ID_ATTR) ?? (rowIdOf(item) === '' ? null : rowIdOf(item)),
    spaceId: read('data-space-id'),
    canEdit: read('data-can-edit'),
    canArrange: read('data-can-arrange'),
    depth: read('data-depth'),
    childOf: read('data-child-of'),
    subtreeHeight: read('data-subtree-height'),
  };
}

/** Manual-order eligibility belongs to the row; menus can still change levels. */
function sortable(item: Element): boolean {
  return (item.querySelector(`[${MINE_ROW_BOX_ATTR}]`) ?? item).getAttribute('data-mine-sortable') !== '0';
}

/** This zone's row wrappers, in the order it is drawing them — the MOUNTED ones, which is all a document can offer. */
function itemsIn(zone: Element): Element[] {
  return Array.from(zone.children).filter((item) => item.matches(`[${MINE_ROW_ITEM_ATTR}]`));
}

/**
 * The two MOUNTED rows a dropped row now sits between —
 * `TasksDrag.neighbourIds()` (`web/drag/helpers.ts:332-359`) reproduced over this list's own
 * items, because that function reads `data-task-id` and a wrapper carries
 * `data-mine-row-for`.
 *
 * An id-less row is stepped over rather than stopped at, which is that
 * function's own rule and the reason a drop beside a task created offline still
 * names the real pair around it.
 */
function mountedPair(zone: Element, dropped: Element): { afterId: string | null; beforeId: string | null } {
  const items = itemsIn(zone);
  const at = items.indexOf(dropped);
  const pair: { afterId: string | null; beforeId: string | null } = { afterId: null, beforeId: null };

  if (at < 0) {
    return pair;
  }

  for (let i = at - 1; i >= 0; i--) {
    const id = rowIdOf(items[i]);

    if (id !== '') {
      pair.afterId = id;

      break;
    }
  }

  for (let i = at + 1; i < items.length; i++) {
    const id = rowIdOf(items[i]);

    if (id !== '') {
      pair.beforeId = id;

      break;
    }
  }

  return pair;
}

/**
 * What the ghost says while a row is carried: the task's name —
 * `list-dnd.js:697-708`'s own `rowTitle()`, whose two shapes are the same two
 * here. An editable row's title is a real `<input>` (`MineEditableText`), a
 * read-only row's is a `<Text>`, and the row is asked rather than assumed.
 *
 * An empty answer is what `rowTitle()` gives too when it finds neither: the
 * ghost still rides the pointer, wordless.
 */
function titleOf(item: Element): string {
  const id = rowIdOf(item);
  const cell = id === '' ? null : item.querySelector(`[data-testid="${MINE_ROW_TITLE_TESTID_PREFIX}${id}"], [data-testid="mine-row-child-title-${id}"]`);

  if (cell instanceof HTMLInputElement) {
    return cell.value.trim();
  }

  if (cell !== null) {
    return cell.textContent?.trim() ?? '';
  }

  // A host that names its rows something else — `subtaskDrag.ts:136-144`'s own
  // fallback, and it stops at the input rather than reading the whole row's
  // text, which on this list is every cell run together.
  const box = item.querySelector('input');

  return box instanceof HTMLInputElement ? box.value.trim() : '';
}

/**
 * A stated maximum reduced to this file's contract: a positive integer, or `0`
 * for "not stated" — see {@link MineRowDragHandlers.maxDepth}.
 *
 * ⚠️ THE GUARD SURVIVES THE SEAM CHANGE THAT MADE IT LOOK REDUNDANT. The value
 * is typed `number` now that it arrives as a prop rather than as a parse of the
 * page's own JSON, but `MineListProps.maxDepth` is OPTIONAL (`props.ts`) and a
 * fixture built before the key existed still reaches this through a `??`. `NaN`
 * would defeat both readings of the rule at once: `mineRowOrder.ts:187`'s
 * `<= 0` is false for it, and the `>= max` comparison below it is false for it
 * too — so the depth rule would neither fire nor stand down, and every nest
 * would be offered with no fallback having run.
 */
function depthOf(stated: number | undefined): number {
  const value = Number(stated ?? 0);

  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** The grid this list is drawn in, found from anything inside it or around it. */
export function mineRowDragContainer(from: Element): HTMLElement | null {
  const grid = from.closest(MINE_ROW_CONTAINER_SELECTOR) ?? from.querySelector(MINE_ROW_CONTAINER_SELECTOR);

  return grid instanceof HTMLElement ? grid : null;
}

// ─────────────────────────────────────────────────────────────────── the engine

/**
 * Register the row engine over one list, once, and keep its callbacks fresh.
 *
 * `container` is the grid — `MineListView`'s `role="grid"` box, which holds
 * every group box and every mounted row. Anything inside or around it is
 * accepted and resolved through {@link mineRowDragContainer}, so a caller
 * holding the pane, the flow marker or a heading arms the same element rather
 * than a different one.
 *
 * ⚠️ IT IS `async` BECAUSE `web/drag/engine.ts` IS NOT ONE OF THE LAYOUT'S MODULES, and the
 * lock is written BEFORE the await on purpose — see this file's own docblock.
 *
 * ⚠️ A FAILED LOAD IS NOT CACHED — `sectionDrag.ts:376-380`'s own rule: a chunk
 * that was slow, blocked, or 404'd by a deploy mid-session must not leave the
 * container looking armed for the life of the page with row dragging silently
 * dead and no second try.
 */
export async function armMineRowDrag(from: HTMLElement, handlers: MineRowDragHandlers): Promise<void> {
  const container = mineRowDragContainer(from);

  // No grid means the list is being rendered somewhere that is not
  // `MineListView` — a fixture, a story, a test — and there is nothing to arm.
  if (container === null) {
    return;
  }

  HANDLERS.set(container, handlers);

  // ⚠️ THE NEST SEAM IS PUBLISHED BEFORE ANY OF THE DRAG IS, AND
  // `list-dnd.js:777-783` SAYS WHY IN ITS OWN WORDS: "NESTING IS PUBLISHED
  // BEFORE IT, because it is not dragging. It changes a task's PARENT, which no
  // ordering touches — which is exactly why the row menu offers indent and
  // outdent under every sort while the grips are taken away. Declared after the
  // guard, as it was, a list ordered by deadline, priority or assignee offered
  // two menu rows with nothing behind either of them. TasksDrag is not needed to
  // post, so it is not asked for here." Here the guard it goes before is the
  // `web/drag/engine.ts` import: a blocked chunk must leave Indent and Outdent working.
  publishNest(container);

  if (ARMED.has(container)) {
    return;
  }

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

  const asked = (): MineRowDragHandlers | undefined => HANDLERS.get(container);

  /** What this group is to a row. An unknown key is `'foreign'`, which refuses everything. */
  const roleOf = (zone: Element | null): MineRowGroupRole => {
    const key = groupKeyOf(zone);

    return key === '' ? 'foreign' : (asked()?.groupRole(key) ?? 'foreign');
  };

  /** Where the row under the pointer stood when it was picked up. */
  let origin: Origin | null = null;

  /** Whether the press that is starting landed on a control — see {@link MINE_ROW_NO_DRAG_SELECTOR}. */
  let onControl = false;

  /**
   * ⚠️ CAPTURE PHASE — `sectionDrag.ts`'s own reason, and every control on
   * a row is one of them: `PressResponder` calls `stopPropagation()` for every
   * non-disabled `Pressable` in the path (measured on page 6 as capture 1 /
   * bubble 0). A bubble-phase listener here would miss the press that starts a
   * drag from the ⋯ button's own padding.
   */
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      origin = target instanceof Element ? originOf(target.closest(`[${MINE_ROW_ITEM_ATTR}]`)) : null;

      // Recorded here, in the capture phase, because `canStart` below is handed
      // the ITEM and never the press (`web/drag/engine.ts:863-870`).
      //
      // ⚠️ THE GRIP WINS, WHATEVER IT IS DRAWN AS. `web/drag/engine.ts:919-923` keeps the
      // same escape for its own `INTERACTIVE` test — "A handle that is itself a
      // <button> is still a handle" — and without it a grip that ever became a
      // `Pressable` would stop starting drags with no visible reason.
      onControl =
        target instanceof Element &&
        target.closest(`[${MINE_ROW_GRIP_ATTR}]`) === null &&
        target.closest(MINE_ROW_NO_DRAG_SELECTOR) !== null;
    },
    true
  );

  /**
   * ⚠️ Alt (Option) + arrows, and only while the ROW ITSELF holds the focus —
   * `list-dnd.js:2296-2340`, guard for guard. With the caret in the title input
   * the same chord edits text, and hijacking it there would take a text-editing
   * key away to move a row nobody asked to move.
   */
  container.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
      return;
    }

    // ⚠️ NOT DURING A POINTER DRAG. The dragged row keeps the focus, so the
    // chord would run a second move while the engine still holds its own
    // landing, and the two writes would race for the same group.
    // `web/drag/engine.ts:1048` is what puts this class on.
    if (document.body.classList.contains('tasks-dragging')) {
      return;
    }

    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const item = target.closest(`[${MINE_ROW_ITEM_ATTR}]`);

    // ⚠️ THE ROW, NOT A CONTROL IN IT. Blade tabindexes the `<tr>` itself and
    // asks `event.target.classList.contains('tasks-row')`; here the row is two
    // nodes — the wrapper the engine drags and the box `MineListRow` draws — and
    // either of them holding the focus is the reader on the ROW. Anything deeper
    // is a control, and the chord is its own.
    if (item === null || (target !== item && target.closest(`[${MINE_ROW_BOX_ATTR}]`) !== target)) {
      return;
    }

    const zone = item.closest(ALL_ROW_ZONES);
    const rowId = rowIdOf(item);

    // ⚠️ AND ONLY IN A SECTION GROUP — `list-dnd.js:2330-2333`'s own belt: the
    // guard above says the page is arrangeable, this says the ROW is in a group
    // that has an order to write.
    if (rowId === '' || roleOf(zone) !== 'section') {
      return;
    }

    const handler = asked();

    if (handler === undefined || !sortable(item) || !mayDrag(factsOf(item), handler.selecting())) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    handler.onKeyMove({ rowId, groupKey: groupKeyOf(zone), direction: event.key === 'ArrowUp' ? -1 : 1 });
  });

  /**
   * Things a drag can be dropped ON, as opposed to the zones it is dropped INTO
   * — `list-dnd.js:1454-1591`, both of them.
   */
  const hoverTargets = [
    {
      // ⚠️ ANY row's middle band nests the dragged row onto it — which is how a
      // task with NO sub-tasks yet becomes a parent by drag at all. The dwell is
      // the disambiguation, not a flourish: a row's middle is also the space
      // between two slots, and without it every slow pass across the list would
      // offer to nest.
      selector: `[${MINE_ROW_ITEM_ATTR}]`,
      dwellMs: 350,
      accepts: (dragged: Element, el: Element, at: { y: number }): boolean => {
        // ⚠️ A DERIVED BUCKET'S ROW MAY STILL BE A PARENT — `list-dnd.js:1518`
        // excludes only the assigned group here, because nesting names a PARENT
        // and never a section. Only `'foreign'` is refused.
        if (roleOf(el.closest(ALL_ROW_ZONES)) === 'foreign') {
          return false;
        }

        const box = el.getBoundingClientRect();

        if (!inNestBand(box.top, box.height, at.y)) {
          return false;
        }

        const draggedId = rowIdOf(dragged);

        return mayNestOnRow(factsOf(dragged), factsOf(el), {
          subtreeIds: draggedId === '' ? [] : (asked()?.subtreeIds(draggedId) ?? []),
          maxDepth: depthOf(asked()?.maxDepth()),
        });
      },
      onArm: (el: Element): void => {
        const id = rowIdOf(el);

        if (id !== '') {
          asked()?.onUnfold(id);
        }
      },
      onDrop: (dragged: Element, el: Element): void => {
        // ⚠️ READ FIRST, RESTORE SECOND — the order every engine here states.
        const rowId = rowIdOf(dragged);
        const parentId = rowIdOf(el);

        restore(origin, dragged);
        origin = null;

        if (rowId === '' || parentId === '' || rowId === parentId) {
          return;
        }

        // Appended, exactly as the indent button appends — the reader named a
        // parent, not a slot among its children (`list-dnd.js:1547-1559`).
        asked()?.onRowNested({ rowId, parentId });
      },
    },
    {
      // ⚠️ A FOLDED section's head takes the row at the section's end. Folded,
      // `ListHost.tsx:1394-1396` hands the group `rows: []`, so there is nothing
      // under the pointer to drop between and emptying a section and folding it
      // would make it unreachable by drag — `list-dnd.js:1563-1570`'s own case,
      // arrived at by a different mechanism (Blade sets the tbodies to
      // `display: none`; React simply does not draw them). No dwell: a head is
      // not a zone, so there is nothing to disambiguate from.
      selector: `[data-testid^="${MINE_SECTION_HEAD_TESTID_PREFIX}"]`,
      dwellMs: 0,
      markClass: 'is-drop-target',
      accepts: (_dragged: Element, el: Element): boolean => {
        const zone = el.closest(ALL_ROW_ZONES);

        // Only a place a row can be FILED into — `sectionIdOfHead()`'s own rule,
        // which answers null for a derived bucket and for the assigned group.
        if (zone === null || roleOf(zone) !== 'section') {
          return false;
        }

        // ⚠️ AND ONLY WHILE ITS ROWS ARE NOT THERE. A group drawing rows is
        // reachable as a zone, and the zone's drop names the pair the reader
        // pointed at; arming a head over it would replace a chosen slot with an
        // append. Folded and genuinely empty answer the same way here, and they
        // mean the same thing — the group's end IS its start.
        return zone.querySelector(`[${MINE_ROW_ITEM_ATTR}]`) === null;
      },
      onDrop: (dragged: Element, el: Element): void => {
        const rowId = rowIdOf(dragged);
        const groupKey = groupKeyOf(el.closest(ALL_ROW_ZONES));

        restore(origin, dragged);
        origin = null;

        if (rowId === '' || groupKey === '') {
          return;
        }

        // ⚠️ AND IT NAMES NO NEIGHBOURS, ON PURPOSE — `list-dnd.js:1578-1591`:
        // nothing was moved into the section's DOM, the row is still sitting in
        // the group it came from, and inventing a pair "would be a claim about a
        // list the reader cannot see and did not point at".
        asked()?.onRowDropped({ rowId, groupKey, afterId: null, beforeId: null, atEnd: true, mountedIndex: 0 });
      },
    },
  ];

  // ⚠️ ASSIGNED TO A `const` AND PASSED BY NAME, NOT WRITTEN INLINE —
  // `sectionDrag.ts:435-442`'s own note: `DragOptions` in `web/seams.ts` types
  // the five members the notes list passes, `hoverTargets`, `headerSelector`,
  // `canStart` and `accepts` are real options of `web/drag/engine.ts:137-236` that it does
  // not list, and TypeScript's excess-property check only fires on a fresh
  // object literal at the call site. Widening that interface is an edit to a
  // file this batch does not own.
  const options = {
    container,
    itemSelector: `[${MINE_ROW_ITEM_ATTR}]`,
    zoneSelector: ALL_ROW_ZONES,
    zoneItemSelector: `:scope > [${MINE_ROW_ITEM_ATTR}]`,
    handleSelector: `[${MINE_ROW_GRIP_ATTR}]`,
    // ⚠️ NO `requireHandle`, WHICH IS `list-dnd.js:1646`'s OWN ANSWER AND NOT AN
    // OVERSIGHT. `mayStart()` (`web/drag/helpers.ts:182-188`) then reads: a MOUSE drags the
    // row from anywhere on it, a FINGER only from the grip — "a touch that did
    // not begin on a handle is a SCROLL". The rule that makes `requireHandle`
    // mandatory is about an engine whose items CONTAIN another engine's items,
    // and here it is the other way round: the SECTION engine's items contain
    // these, and `sectionDrag.ts:456-461` carries the flag for exactly that
    // reason. A row inside a section head, which would be the mirror case, does
    // not exist.
    // ⚠️ NO `headerSelector`, AND THAT IS CORRECT RATHER THAN FORGOTTEN.
    // `firstSlot()` (`web/drag/helpers.ts:226-236`) looks for the header as a DIRECT CHILD
    // of the zone, and this engine's zones are the `[role="rowgroup"]` boxes
    // while the flow marker is a child of the GRID — so the option could never
    // fire here, and a row can only ever be inserted inside a rowgroup anyway.
    // It IS load-bearing for `sectionDrag.ts`, whose zone is the grid itself.
    // Found by review, 2026-09-10; `MINE_ROW_HEADER_SELECTOR` stays exported
    // for that file and for the tests that name it.
    // ⚠️ THE LIST DRAGS AS A PREVIEW — `list-dnd.js:1659-1663`, and see this
    // file's own docblock for the second, React reason.
    preview: (item: Element): string => titleOf(item),
    hoverTargets,
    accepts: (row: Element, zone: Element): boolean => {
      if (roleOf(zone) !== 'section') return false;
      const parentId = zone.getAttribute('data-mine-children-of');
      if (parentId === null) return true;
      const target = Array.from(container.querySelectorAll(`[${MINE_ROW_ITEM_ATTR}]`)).find((item) => rowIdOf(item) === parentId);
      return target !== undefined && mayNestOnRow({ ...factsOf(row), childOf: null }, factsOf(target), {
        subtreeIds: asked()?.subtreeIds(rowIdOf(row)) ?? [], maxDepth: depthOf(asked()?.maxDepth()),
      });
    },
    // ⚠️ ASKED ON EVERY PRESS, which is what makes this the right hook for a
    // fact about the press rather than about the item — `web/drag/engine.ts:863-870`'s
    // own note ("a page can turn its own dragging off long after this was
    // registered"). `list-dnd.js:1648` passes `mayDrag` here for the same
    // reason, and bulk mode is the case it names.
    canStart: (item: Element): boolean => {
      if (onControl) {
        return false;
      }

      const handler = asked();

      return handler !== undefined && sortable(item) && mayDrag(factsOf(item), handler.selecting());
    },
    onDrop: (dropped: Element, zone: Element, index: number): void => {
      // ⚠️ READ FIRST, RESTORE SECOND. The pair below is the one the engine's
      // own insert has just made, and it is the only account of where the row
      // landed — put the node back first and this would report the place the
      // reader started from.
      const rowId = rowIdOf(dropped);
      const groupKey = groupKeyOf(zone);
      const pair = mountedPair(zone, dropped);

      restore(origin, dropped);
      origin = null;

      if (rowId === '' || groupKey === '') {
        return;
      }

      asked()?.onRowDropped({ rowId, groupKey, ...pair, atEnd: false, mountedIndex: index });
    },
  };

  enableDrag(options);
}

/**
 * `window.TasksListNest` — the two calls `web/menu/row.ts` makes for the row menu's
 * Indent and Outdent rows (`:2003-2005` and `:3631-3632`).
 *
 * ⚠️ PUBLISHED FROM HERE BECAUSE `list-dnd.js` IS NOT ON A REACT DOCUMENT.
 * `list-dnd.js:793` declares the same pair, and `:770-792` says why it is an API
 * rather than a listener: "the menu is not this file's DOM… nothing has to be
 * re-greyed after a reorder, because the question is asked at the moment the
 * menu opens."
 *
 * ⚠️ NEVER OVERWRITTEN — SOMEBODY ELSE'S. A page that also runs the vanilla
 * list has the real module on it, and its answers come from a document this
 * engine knows nothing about; taking the name from it would leave the Blade
 * list's own menu asking React about rows React is not drawing.
 *
 * ⚠️ BUT ALWAYS REPUBLISHED FOR A NEW GRID, WHICH IS THE OPPOSITE CASE AND WAS
 * A REAL DEFECT. `itemFor()` below closes over the container it was published
 * for; `window` survives an Inertia visit and the grid element does not. Land
 * on `/mine`, navigate away, come back: `ListHost` remounts, `MineListView`
 * draws a NEW grid, and a guard that refused every overwrite left the global
 * answering about the grid that had gone — so `container.contains(item)` failed
 * for every row and the menu drew neither Indent nor Outdent, silently, for the
 * rest of the session. `PUBLISHED_FOR` is what tells the two cases apart.
 * Found by review, 2026-09-10.
 */
const PUBLISHED_FOR = new WeakMap<object, Element>();

function publishNest(container: HTMLElement): void {
  const holder = window as unknown as { TasksListNest?: object };
  const standing = holder.TasksListNest;

  if (standing !== undefined && standing !== null) {
    const mine = PUBLISHED_FOR.get(standing);

    // Somebody else's — `list-dnd.js`'s own, on a page that runs both.
    if (mine === undefined) {
      return;
    }

    // Ours, and still pointing at this very grid. Nothing to do.
    if (mine === container) {
      return;
    }
  }

  /** The wrapper the row menu was opened over, and null for anything this list does not draw. */
  const itemFor = (element: Element): Element | null => {
    if (!(element instanceof Element)) {
      return null;
    }

    const item = element.closest(`[${MINE_ROW_ITEM_ATTR}]`);

    if (item === null || !container.contains(item)) {
      return null;
    }

    // Every expanded child is its own item. Refuse an unmarked nested
    // carrier rather than ever answering the menu about its ancestor.
    const own = factsOf(item).taskId;
    const carrier = element.closest(`[${MINE_ROW_ID_ATTR}]`);

    if (carrier !== null && own !== null && carrier.getAttribute(MINE_ROW_ID_ATTR) !== own) {
      return null;
    }

    return item;
  };

  /**
   * ⚠️ IT ANSWERS FOR THIS LIST ALONE — `list-dnd.js:1721-1726`'s own rule. The
   * same menu opens over a board's cards, a calendar's chips and the drawer's
   * sub-task rows, none of which sits in a tree this engine can read a sibling
   * or a depth off, and `table.contains()` is the test there exactly as
   * `container.contains()` is here.
   */
  const offer = (element: Element): MineNestOffer | null => {
    const item = itemFor(element);
    const handler = HANDLERS.get(container);

    if (item === null || handler === undefined) {
      return null;
    }

    const rowId = rowIdOf(item);

    if (rowId === '') {
      return null;
    }

    return nestOffer(factsOf(item), handler.siblingAbove(rowId) !== null, depthOf(handler.maxDepth()));
  };

  const nest: object = {
    offer,

    /**
     * ⚠️ THE CALLER HAS ALREADY BEEN TOLD NO, AND THIS RE-ASKS ANYWAY —
     * `applyNest()`'s own reason (`list-dnd.js:1774-1777`): "web/menu/row.ts draws
     * the indent row against `nestOffer().why` and refuses the greyed one; this
     * re-asks anyway, because an API that acts on a refusal it published is one
     * wrong caller away from a 422 the reader cannot explain." Which is also why
     * this half lives here rather than in `useMineRowMove.ts`: the offer is a
     * fact about the DOM and the tree around the row, and a copy of it over
     * there would be a second answer to the same question.
     */
    apply(taskId: string | number, direction: 'in' | 'out'): void {
      const rowId = String(taskId);
      // Matched by reading the attribute rather than by putting the id into a
      // selector: an id is whatever the server sent, and this needs no escaping
      // rule of its own to be right about it.
      const item = Array.from(container.querySelectorAll(`[${MINE_ROW_ITEM_ATTR}]`)).find(
        (candidate) => rowIdOf(candidate) === rowId
      );
      const handler = HANDLERS.get(container);

      if (item === undefined || handler === undefined) {
        return;
      }

      const answer = offer(item);

      if (answer === null) {
        return;
      }

      if (direction === 'in') {
        if (answer.why !== null) {
          return;
        }

        // Under the sibling immediately above, which is what indenting means in
        // every outliner — `list-dnd.js:1795-1797`.
        const parentId = handler.siblingAbove(rowId);

        if (parentId === null) {
          return;
        }

        handler.onRowNested({ rowId, parentId });

        return;
      }

      if (!answer.out) {
        return;
      }

      // Up one level, which on a list drawing one child level is always the top
      // — see {@link MineRowNested.parentId}.
      handler.onRowNested({ rowId, parentId: null });
    },
  };

  // ⚠️ RECORDED BEFORE IT IS PUBLISHED, so the next `publishNest()` can tell
  // "ours, for a grid that has gone" from "somebody else's, leave it alone".
  PUBLISHED_FOR.set(nest, container);
  holder.TasksListNest = nest;
}
