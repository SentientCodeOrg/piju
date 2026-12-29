/**
 * The notes list's two drag engines, over markup React owns.
 *
 * `web/drag/engine.ts` survives the flip — every selector it uses is a caller-
 * supplied string — and `notes.js`, its only notes caller, does not. This file
 * is that caller written again for a list whose rows carry attributes instead
 * of classes, and for a container that must not be the one moving the DOM.
 *
 * ⚠️ THE ENGINE MOVES THE ROW'S NODE BEFORE `onDrop` RUNS, AND THAT IS THE
 * WHOLE PROBLEM THIS FILE EXISTS TO SOLVE. `web/drag/engine.ts:1422` does
 * `zone.insertBefore(dropped, slot.before)` — it physically takes the row out
 * of shelf A's element and puts it into shelf B's — and only then calls back.
 * React matches keys within ONE parent fiber's child list and never across two,
 * so a container that set state to the new order from there would have React
 * commit `zoneA.removeChild(rowNode)` against a node whose real parent is now
 * zone B: a `NotFoundError` thrown inside the commit phase, and a second,
 * duplicate row mounted under zone B.
 *
 * ⚠️ AND A SAME-SHELF DRAG CONVERGES, WHICH IS WHY NO TEST FINDS IT. Reordering
 * inside one zone leaves every node under the parent React thinks it is under,
 * so React's own reconciliation simply corrects the order and the page looks
 * right. Only the CROSS-SHELF drop breaks, and only in a browser.
 *
 * So the order is: read the destination, PUT THE NODE BACK, hand the answer up.
 * The container then sets state — React performs the real move itself, through
 * its own reconciliation, keyed on the note id — and only then posts.
 *
 * ⚠️ THE ORIGIN IS CAPTURED ON `pointerdown`, BECAUSE NOTHING ELSE KNOWS IT.
 * `onDrop`'s fourth argument (`neighbours`) describes where the row LANDED;
 * the engine's own record of where it came from is a closure variable inside
 * `enable()` that it never hands out. One capture-phase listener on the
 * container is the only way to know, and it has to be capture phase for the
 * same reason the row's click listener does: `PressResponder` stops both.
 *
 * ⚠️ `neighbours` IS USELESS HERE AND `idsIn()` IS NOT A SECOND OPINION.
 * `web/drag/helpers.ts`'s `rowId()` reads `data-task-id` (`:288-296`) and a note
 * row carries none, so `neighbours` is `{after_id: null, before_id: null}` on
 * every drop of this list. `notes.js` answered with the zone's whole order
 * instead — `idsIn()`/`folderOf()`, module-local functions of its own (`:362`,
 * `:375`) and never engine options — and this file ports both, unchanged,
 * because the two endpoints they feed take a whole list and a folder id.
 *
 * ⚠️ `enable()` CANNOT BE UNDONE, SO A CONTAINER IS ARMED ONCE. Its five
 * container listeners (`web/drag/engine.ts:826, :834, :1106, :1316, :1452`) are
 * anonymous closures that are never removed, and `enable()` itself returns
 * `void`. Bind them twice — React StrictMode's dev double-invoke, a Fast
 * Refresh, an effect whose deps changed — and every drop runs through two
 * engines: two `insertBefore`s, two `onDrop`s, TWO POSTS. The
 * module-level `WeakSet` below is what makes that impossible, and it
 * is keyed on the container ELEMENT, so a genuinely new list (a fresh
 * mount, a different board) arms a genuinely new one and an unmounted
 * element's entry is collected with it.
 *
 * ⚠️ WHICH MEANS THE CALLER'S `useEffect` CLEANUP HAS NOTHING TO UNBIND, and
 * saying so is part of the job: there is no `disable()`, the five listeners
 * belong to a DOM node React is about to throw away, and the only state that
 * outlives the element is this file's `WeakSet` and `HANDLERS` entries, both of
 * which are weak and go with it. A cleanup that "tidied up" by removing the
 * container from the `WeakSet` would be the bug — the same element, re-armed
 * on the next effect run, is exactly the double binding above.
 *
 * ⚠️ ONE OF THE NOTE ENGINE'S ZONES IS NOT A SHELF. `[data-notes-pin-zone]` is
 * the strip `NotesView` draws above the pinned group when dragging is on, and a
 * drop there means "pin this note" rather than "file it here in this order".
 * The branch in `onDrop` is what keeps the two apart, and it is asked FIRST —
 * `idsIn()` over the pin area would post an empty order for a shelf that does
 * not exist. Everything else about the drop is unchanged, including the
 * restore: the engine has just moved the row into a strip that draws a label
 * and nothing else, which is the least React-shaped parent on the page.
 *
 * ⚠️ AND THE HANDLERS ARE READ THROUGH A `WeakMap`, NOT CLOSED OVER. The
 * engines are registered once and live as long as the list element; the
 * container's callbacks close over React state and are a new pair on every
 * render. Capturing them at arm time would freeze a drop against the first
 * render's groups. `arm()` refreshes the map on every call and registers only
 * on the first.
 */

import { enableDrag } from './seams';

/** One engine's record of where a node was before the gesture took it. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** What a note drop settled on: the row, the shelf it landed on, and that shelf's whole order. */
export interface NoteDrop {
  noteId: number;
  /** `null` is the unfiled bucket — the same spelling `data-zone-folder=""` posts. */
  folderId: number | null;
  noteIds: number[];
}

/** What a shelf drop settled on: every shelf in the list, in the order it now stands. */
export interface FolderDrop {
  folderIds: number[];
}

export interface NoteDragHandlers {
  /**
   * A note landed. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS when this is called
   * — set state to the order it reports, and let React do the move.
   */
  onNoteDropped(drop: NoteDrop): void;
  /** A shelf landed, with the same guarantee. */
  onFolderDropped(drop: FolderDrop): void;
  /**
   * A note was dropped on the pin area, and it was not already pinned.
   *
   * ⚠️ NOT A REORDER, AND NOT A TOGGLE. This fires only for the one zone that
   * is not a shelf, and only for a row whose `data-pinned` reads `"0"` — see
   * `onDrop`'s own branch. The caller posts the pin and re-asks the server;
   * there is no order to set here, because where the row belongs afterwards is
   * the server's answer, not this file's.
   */
  onNotePinned(noteId: number): void;
}

/** Containers whose two engines are registered. See this file's docblock. */
const ARMED = new WeakSet<Element>();

/** The latest callbacks for a container, re-read on every drop. */
const HANDLERS = new WeakMap<Element, NoteDragHandlers>();

/**
 * The note ids a zone is drawing, in the order it is drawing them.
 *
 * ⚠️ `notes.js:362`, PORTED UNCHANGED. Read from the live DOM at drop time, so
 * it is the destination group as it actually stands — the row is already in its
 * slot, and a drag lasts seconds during which the composer or another reader
 * can have moved something.
 */
function idsIn(zone: Element): number[] {
  return Array.from(zone.querySelectorAll('[data-note-id]'))
    .map((row) => Number(row.getAttribute('data-note-id')))
    .filter((id) => Number.isInteger(id) && id > 0);
}

/**
 * The folder a zone stands for, or null for the unfiled bucket.
 *
 * ⚠️ `notes.js:375`, PORTED UNCHANGED — including the empty-string spelling.
 * Every zone carries `data-zone-folder`; the unfiled one carries it EMPTY,
 * which is what its drops post.
 */
function folderOf(zone: Element): number | null {
  const raw = zone.getAttribute('data-zone-folder');

  return raw === null || raw === '' ? null : Number(raw);
}

/** The shelves a list is drawing, in the order it is drawing them. */
function folderIdsIn(list: Element): number[] {
  return Array.from(list.querySelectorAll('[data-folder-id]'))
    .map((section) => Number(section.getAttribute('data-folder-id')))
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
 * Put a node back where the gesture found it.
 *
 * ⚠️ THE PARENT IS THE PART THAT MATTERS, THE SIBLING IS A COURTESY. React
 * reconciles a reorder INSIDE one parent by moving nodes itself, so a row
 * returned to the right parent at the wrong index is corrected in the same
 * commit; a row left under the wrong parent is the `NotFoundError` this whole
 * file is about. The anchor can also have gone — another reader's row removed
 * by a live message, the composer's own insert — and `insertBefore` throws
 * `NotFoundError` for a `next` that is no longer a child, so the fallback is to
 * append into the right parent rather than to give up on it.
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
      // about to redraw it from the state the caller is setting; there is
      // nothing safe left to move.
    }
  }
}

/**
 * The ghost's words: whatever the row calls itself.
 *
 * ⚠️ AN EMPTY ANSWER IS A GHOST WITH NO LABEL, NOT A THROWN DRAG. `NoteListRow`
 * marks its heading `data-note-title`, so a note's ghost reads correctly;
 * `NoteGroup` marks nothing on its heading name, so a SHELF's ghost comes up
 * blank until that component adds `dataSet={{ folderName: '' }}` to the `Text`
 * it already draws. Reported rather than guessed at from the heading's other
 * children, which are the count, the workspace caption and two controls.
 */
function titleOf(row: Element, selector: string): string {
  return row.querySelector(selector)?.textContent?.trim() ?? '';
}

/**
 * Register both engines over one list, once, and keep its callbacks fresh.
 *
 * `container` is the list's own root element — the note engine's container and
 * the shelf engine's zone, exactly as `.tasks-notes-list` was both in Blade.
 * Call it from an effect on every render; the second and every later call only
 * refreshes the handlers.
 *
 * ⚠️ IT IS `async` BECAUSE `web/drag/engine.ts` IS NOT ONE OF THE LAYOUT'S
 * MODULES, and the `WeakSet` is written BEFORE the await on purpose: two calls
 * in one tick would otherwise both pass the check while the import was in
 * flight and arm the same element twice, which is the double-POST this file's
 * docblock is about.
 *
 * ⚠️ `.catch(() => {})` ON THE IMPORT, matching `web/drawer.ts` and
 * `web/richEditor.ts`: a blocked or 404'd chunk must leave a list that cannot
 * be dragged, not a rejected promise out of an effect.
 */
export async function armNoteDrag(container: HTMLElement, handlers: NoteDragHandlers): Promise<void> {
  HANDLERS.set(container, handlers);

  if (ARMED.has(container)) {
    return;
  }

  ARMED.add(container);

  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  await import('./drag/engine').catch(() => {});

  /** Where the note under the pointer stood when it was picked up. */
  let noteOrigin: Origin | null = null;

  /** And the shelf, which is a different node with a different parent. */
  let folderOrigin: Origin | null = null;

  /**
   * ⚠️ CAPTURE PHASE, AND ON THE CONTAINER. `PressResponder` stops propagation
   * for every non-disabled `Pressable` in the path, so a bubble-phase listener
   * on the list root never sees a press on a row at all — measured on page 6 as
   * capture 1 / bubble 0. A row press records BOTH origins because a row sits
   * inside its shelf's section: each engine restores its own node and ignores
   * the other's.
   */
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      if (!(target instanceof Element)) {
        noteOrigin = null;
        folderOrigin = null;

        return;
      }

      noteOrigin = originOf(target.closest('[data-note-id]'));
      folderOrigin = originOf(target.closest('[data-folder-id]'));
    },
    true
  );

  // The notes. ⚠️ ONE ENGINE OVER EVERY ZONE IN THE LIST, so a note can be
  // carried from one shelf to another — the drop reports the zone it landed in,
  // which is a refile and a reorder in one round trip.
  enableDrag({
    container,
    // ⚠️ TWO ATTRIBUTES, NOT ONE. `data-note-id` is the id the payload needs and
    // `data-note-drag` is the row's own "this one may be picked up" — the same
    // pair `.tasks-notes-row.is-draggable` was, split because a Tier A row wears
    // no class. A row drawing a grip the engine will not honour is worse than no
    // grip, so the server's `row.draggable` and `drag.on` must agree.
    itemSelector: '[data-note-id][data-note-drag]',
    // ⚠️ TWO ZONES, AND THE SECOND ONE IS NOT A SHELF. `[data-notes-zone]` is a
    // group's body — a drop there is a refile and a reorder. `[data-notes-pin-zone]`
    // is the strip `NotesView` draws above the pinned group, and a drop there
    // means one thing only: pin this note. `onDrop` below asks which it was
    // before it reads anything else, because the pin zone holds no notes and
    // `idsIn()` over it would post an empty order for a shelf that does not exist.
    zoneSelector: '[data-notes-zone], [data-notes-pin-zone]',
    // ⚠️ BOTH SPELLINGS, AND NEITHER ONE ALONE IS RIGHT. The row is its own
    // handle AND so is the anchor inside it, because `web/drag/engine.ts`
    // asks two different questions of a handle and each spelling answers
    // only one.
    //
    // `web/drag/engine.ts:872` resolves
    // `handle = event.target.closest(handleSelector)` and `:904-923` then
    // refuses a press whose nearest `INTERACTIVE` ancestor (`input, select,
    // textarea, button, a, label, option`) is INSIDE the item, unless the
    // handle is that element or contains it:
    //
    //   ownsHandle = handle && (interactive === handle || interactive.contains(handle))
    //   if (!ownsHandle && interactive && interactive !== target && target.contains(interactive)) return;
    //
    //   - THE ROW ALONE (Blade's own spelling, `notes.js:440`): a press on the
    //     title resolves `interactive` to the inner `<a>`, `ownsHandle` is
    //     false and `target.contains(interactive)` is true, so the press is
    //     refused — the title is most of the row.
    //   - THE ANCHOR ALONE (what shipped): a press on the row's padding, which
    //     is outside the anchor, resolves `handle` to `null`, so `mayStart()`
    //     (`web/drag/helpers.ts:182-188`) has no handle to serve the 300 ms
    //     hold against and TOUCH DRAGGING IS DEAD THERE while the mouse goes on
    //     working — invisible on a laptop, which is why it shipped.
    //
    // Blade escaped both because its row WAS the `<a>` (`note-row.blade.php:58`)
    // — `interactive === target`, and the guard's own escape ("the item may
    // itself be one of these", written for the cross-module calendar's chips)
    // let every press through. A Tier A row is a `View` wrapper carrying the
    // identity attributes with a `Pressable href` inside it, so the anchor is a
    // DESCENDANT of the item and that escape no longer applies.
    //
    // Naming both works because `closest()` returns the NEAREST match: a press
    // on the title resolves to the anchor (`interactive === handle`, allowed),
    // and a press on the padding resolves to the row (a handle exists, so touch
    // works). Either way the ITEM dragged is still the wrapper, which is what
    // has to move — `item` comes from `itemSelector`, not from this.
    //
    // ⚠️ AND THE ⋯ STILL BEHAVES AS IT DID IN BLADE, which is the answer to the
    // obvious objection. Its `Pressable` renders a `<div role="button">`, never
    // a real `<button>` (`packages/ui/primitives.tsx`'s own docblock), so it is
    // not in `INTERACTIVE` and the guard has nothing to refuse: a press there
    // arms a drag candidate on the row. It costs nothing — a press that does
    // not travel is never a drag, and the click reaches the menu — and Blade's
    // ⋯ did exactly the same, because its `interactive` resolved to the row
    // `<a>` and hit the same escape. Reported rather than "fixed": making the ⋯
    // refuse would need a guard `web/drag/engine.ts` does not offer (`canStart`
    // is handed the item, not the press), and it would be a change to the
    // gesture, not a port of it.
    handleSelector: '[data-note-id][data-note-drag], [data-note-id][data-note-drag] a',
    // ⚠️ THE GHOST GESTURE, not the live one. These rows are three lines tall in
    // a 300px column; live-shuffling them reads as the list flickering and the
    // reader cannot tell where the drop lands. It also means the row's node does
    // not move until the drop itself — which is the one `insertBefore` this file
    // has to undo, rather than one per frame.
    preview: (row: Element): string => titleOf(row, '[data-note-title]'),
    onDrop: (dropped: Element, zone: Element): void => {
      // ⚠️ READ FIRST, RESTORE SECOND — §5.3's order, and the pin branch needs
      // it more than the reorder does, not less. `idsIn(zone)` is the
      // destination's order WITH the row in it, which is only true while the
      // engine's own insert stands; put the node back first and the payload
      // would name every note on that shelf except the one that just moved
      // there. And the pin area is not a list this row belongs in AT ALL — the
      // engine has just put a note inside a strip React draws as a label and
      // nothing else, so the restore below is what hands React its own DOM back.
      const toPin = zone.matches('[data-notes-pin-zone]');
      const noteId = Number(dropped.getAttribute('data-note-id'));
      // ⚠️ THE STRING, NOT A CLASS — `NoteListRow` always draws `data-pinned`
      // as `"1"`/`"0"` (contract §4), which is the same attribute
      // `web/noteMenu.ts:586` reads to decide whether to offer "Pin to the top".
      const alreadyPinned = dropped.getAttribute('data-pinned') === '1';
      const drop: NoteDrop | null = toPin
        ? null
        : { noteId, folderId: folderOf(zone), noteIds: idsIn(zone) };

      restore(noteOrigin, dropped);
      noteOrigin = null;

      if (!Number.isInteger(noteId) || noteId <= 0) {
        return;
      }

      if (drop === null) {
        // ⚠️ A NOTE ALREADY AT THE TOP IS LEFT ALONE. The endpoint takes the
        // state it wants (`pinned=1`) rather than toggling, so a second post
        // would not unpin it — but it would be a write nobody asked for and a
        // re-ask that redraws the list for nothing, and the reader who drags a
        // pinned note back onto the strip means "stay there".
        if (!alreadyPinned) {
          HANDLERS.get(container)?.onNotePinned(noteId);
        }

        return;
      }

      HANDLERS.get(container)?.onNoteDropped(drop);
    },
  });

  // And the shelves themselves. ⚠️ A SECOND ENGINE INSIDE THE FIRST'S
  // CONTAINER, which is why it requires its own handle: without that a press on
  // a note would start both. That is also why the folder heading keeps a grip
  // the note rows no longer have — the nesting is real.
  enableDrag({
    container,
    itemSelector: '[data-folder-id][data-folder-drag]',
    zoneSelector: '[data-notes-list]',
    handleSelector: '[data-notes-folder-grip]',
    requireHandle: true,
    preview: (section: Element): string => titleOf(section, '[data-folder-name]'),
    onDrop: (section: Element, zone: Element): void => {
      const drop: FolderDrop = { folderIds: folderIdsIn(zone) };

      restore(folderOrigin, section);
      folderOrigin = null;

      HANDLERS.get(container)?.onFolderDropped(drop);
    },
  });
}
