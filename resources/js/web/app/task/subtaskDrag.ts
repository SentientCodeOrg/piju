/**
 * The task panel's sub-task list, dragged into order — over markup React owns.
 *
 * `web/drag/engine.ts` survives the flip (every selector it uses is a
 * caller-supplied string) and `task-drawer.js`'s own registration of it does
 * not. This file is that registration written again, for rows that carry
 * attributes instead of classes and for a container that must not be the one
 * moving the DOM. The vanilla it ports is `task-drawer.js:10781-10829`, which
 * says why this list needs an engine at all: "THE DRAWER IS THE ONLY PLACE
 * SOME OF THESE CAN BE REORDERED AT ALL. The list draws two levels, so a
 * sub-task's OWN sub-tasks appear nowhere but here."
 *
 * ⚠️ THE ENGINE MOVES THE ROW'S NODE BEFORE `onDrop` RUNS, WHICH IS WHY THIS
 * FILE EXISTS RATHER THAN A CALL INLINE IN `TaskSurface`.
 * `web/drag/engine.ts:1422` does `zone.insertBefore(dropped, slot.before)` and
 * only then calls back; React reconciles its own children and would commit a
 * removal against a node whose index it never authored. `noteDrag.ts` met this
 * first and its docblock is the long form; the order is the same here — READ
 * the destination, PUT THE NODE BACK, hand the answer up, let React perform
 * the real move, then post.
 *
 * ⚠️ THE HANDLE IS REQUIRED, WHICH IS A DEPARTURE FROM THE VANILLA AND IS
 * RECORDED AS ONE. `task-drawer.js` passes `handleSelector: '.tasks-grip'` and
 * no `requireHandle`, so `mayStart()` (`web/drag/helpers.ts:182-188`) lets a
 * MOUSE start a drag from anywhere on the row and reserves the grip for a
 * finger; it then gates the whole gesture with `canStart`, which re-asks "may
 * this reader edit, and is the list in its stored order" on every press. Two
 * things make `requireHandle: true` the better shape here. A React row's name
 * is a real `<input>` for anybody who may rename it, and
 * `web/drag/engine.ts:904-923` refuses a press whose nearest `INTERACTIVE`
 * ancestor is inside the item — so "anywhere on the row" was already only the
 * padding and the gaps between six controls. And the grip is drawn ONLY when
 * the row can actually move (`canEdit && plain` — `task-drawer.js:5005`), so
 * requiring it reproduces `canStart`'s refusal exactly, from the same fact,
 * without a second copy of the condition living over here.
 *
 * ⚠️ `enable()` CANNOT BE UNDONE, SO A CONTAINER IS ARMED ONCE — `noteDrag.ts`'s
 * `WeakSet`, kept for its reason: the engine's container listeners are anonymous
 * closures that are never removed, and arming twice means two `insertBefore`s,
 * two `onDrop`s and TWO POSTS. Keyed on the element, so a genuinely new list
 * arms a genuinely new engine and an unmounted one's entry is collected with it.
 * The handlers are read through a `WeakMap` rather than closed over, because the
 * container's callbacks close over React state and are a new pair every render.
 */

import { enableDrag } from '../../seams';

/** One engine's record of where a node was before the gesture took it. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** What a sub-task drop settled on. */
export interface SubtaskDrop {
  /** The row that moved. */
  subtaskId: number;
  /** Its index among its siblings after the drop — what the local reorder needs. */
  index: number;
  /**
   * The two rows it now sits between, as `web/drag/helpers.ts` measured
   * them over the zone once the node was already in place.
   *
   * ⚠️ BOTH `null` MEANS AN END, NOT "NO PLACE" — `subtaskMovePayload()`'s own
   * branch (`task-drawer.js:596-603`): "two nulls read as 'no neighbour on
   * either side', which the server cannot tell from naming no place at all",
   * so that case posts `at: 'start'` instead of the pair.
   */
  afterId: string | null;
  beforeId: string | null;
  /** The zone's whole order after the drop — what the container sets state to. */
  ids: number[];
}

export interface SubtaskDragHandlers {
  /**
   * A row landed. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS when this is called
   * — set state to `ids`, and let React do the move.
   */
  onDropped(drop: SubtaskDrop): void;
}

/** Containers whose engine is registered. See this file's docblock. */
const ARMED = new WeakSet<Element>();

/** The latest callbacks for a container, re-read on every drop. */
const HANDLERS = new WeakMap<Element, SubtaskDragHandlers>();

/**
 * The sub-task ids a zone is drawing, in the order it is drawing them.
 *
 * ⚠️ READ FROM THE LIVE DOM AT DROP TIME, so it is the group as it actually
 * stands with the row already in its slot — `web/drag/helpers.ts`'s own rule
 * for the neighbour pair, applied to the whole order for the same reason.
 */
function idsIn(zone: Element): number[] {
  return Array.from(zone.querySelectorAll('[data-subtask-row]'))
    .map((row) => Number(row.getAttribute('data-task-id')))
    .filter((id) => Number.isInteger(id) && id > 0);
}

/** Where a node stands right now, or null when it is not somewhere a restore could reach. */
function originOf(node: Element | null): Origin | null {
  if (node === null || node.parentNode === null) {
    return null;
  }

  return { node, parent: node.parentNode, next: node.nextSibling };
}

/**
 * Put a node back where the gesture found it — `noteDrag.ts`'s own `restore()`,
 * including its fallback: the anchor can have gone (a live refresh, another
 * reader), and `insertBefore` throws for a `next` that is no longer a child, so
 * appending into the right PARENT is what matters and the sibling is a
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

/** The ghost's words: whatever the row calls itself. */
function titleOf(row: Element): string {
  const box = row.querySelector('input');

  if (box instanceof HTMLInputElement) {
    return box.value.trim();
  }

  return row.textContent?.trim() ?? '';
}

/**
 * Register the engine over one sub-task list, once, and keep its callbacks
 * fresh. `container` is the list's own `[data-subtask-list]` element, which is
 * both the engine's container and its only zone — `noteDrag.ts`'s own shape for
 * a list that is its own zone.
 *
 * ⚠️ IT IS `async` BECAUSE `web/drag/engine.ts` IS NOT ONE OF THE LAYOUT'S
 * MODULES, and the `WeakSet` is written BEFORE the await on purpose: two calls
 * in one tick would otherwise both pass the check while the import was in
 * flight and arm the same element twice.
 *
 * ⚠️ `.catch(() => {})` ON THE IMPORT, matching `noteDrag.ts`/`web/drawer.ts`:
 * a blocked or 404'd chunk must leave a list that cannot be dragged, not a
 * rejected promise out of an effect. `task-drawer.js:10778` guards the same
 * way and for the same reason — "Search and My work load the drawer WITHOUT
 * resources/js/web/drag/engine.ts; there the rows simply do not drag."
 */
export async function armSubtaskDrag(container: HTMLElement, handlers: SubtaskDragHandlers): Promise<void> {
  HANDLERS.set(container, handlers);

  if (ARMED.has(container)) {
    return;
  }

  ARMED.add(container);

  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  await import('../../drag/engine').catch(() => {});

  /** Where the row under the pointer stood when it was picked up. */
  let rowOrigin: Origin | null = null;

  /**
   * ⚠️ CAPTURE PHASE, AND ON THE CONTAINER — `noteDrag.ts`'s own reason. The
   * row is a `Pressable` now (it holds the hover state the grip needs), and
   * `PressResponder` claims the responder on a press inside it; capture runs
   * before any of that and is the only phase this can be sure of.
   */
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      rowOrigin = target instanceof Element ? originOf(target.closest('[data-subtask-row]')) : null;
    },
    true
  );

  enableDrag({
    container,
    itemSelector: '[data-subtask-row]',
    zoneSelector: '[data-subtask-list]',
    handleSelector: '[data-subtask-grip]',
    requireHandle: true,
    // ⚠️ THE GHOST GESTURE, NOT THE LIVE ONE — `noteDrag.ts`'s own trade, and
    // it matters more here: a live shuffle would move nodes React owns on every
    // frame, and this way there is exactly ONE `insertBefore` to undo.
    preview: (row: Element): string => titleOf(row),
    onDrop: (dropped: Element, zone: Element, index: number, neighbours): void => {
      // ⚠️ READ FIRST, RESTORE SECOND — the order `noteDrag.ts` states: the
      // zone's order is only the destination's while the engine's own insert
      // still stands.
      const subtaskId = Number(dropped.getAttribute('data-task-id'));
      const ids = idsIn(zone);

      restore(rowOrigin, dropped);
      rowOrigin = null;

      if (!Number.isInteger(subtaskId) || subtaskId <= 0) {
        return;
      }

      HANDLERS.get(container)?.onDropped({
        subtaskId,
        index,
        afterId: neighbours === null ? null : neighbours.after_id,
        beforeId: neighbours === null ? null : neighbours.before_id,
        ids,
      });
    },
  });
}
