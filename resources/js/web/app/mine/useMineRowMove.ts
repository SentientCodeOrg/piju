/**
 * The write side and the local memory of a `/mine` row's PLACE — the Tier B
 * half of `list-dnd.js`'s two endpoints, with `rowDrag.ts` as the gesture and
 * `mineRowOrder.ts` as the arithmetic. Called once at `ListHost.tsx`'s own top
 * level, the way `useMineRowEdit()` and `useMineSections()` are.
 *
 * ⚠️ THREE ENDPOINTS, AND THEY ARE DIFFERENT ACTS:
 *
 *     POST /mine/items/{id}/place  {section_id, after_id?|before_id?|at?}
 *     POST /items/{id}/move        {section_id, after_id?|before_id?|at?, space_id?}
 *     POST /items/{id}/parent      {parent_task_id, at: 'end', space_id?}
 *
 * ⚠️ AND WHICH OF THE FIRST TWO A TOP-LEVEL ROW TAKES IS THE SURFACE'S
 * ANSWER, NOT THIS FILE'S — `minePlacement.ts`. Everything below describes
 * `/mine`, which is what `surface: 'mine'` (the default) still does byte for
 * byte. On `/spaces/{space}` this screen is drawing ONE BOARD, every row on it
 * is a `space_links` row, and a top-level place is `/items/{id}/move` with
 * `space_id` — the same act a `children:` group already performs below.
 * `MineVocabulary::place()` would 422 such a row (`section_id` is validated
 * against the reader's PERSONAL board) and would SILENTLY accept the
 * unsectioned bucket's `section_id: null`, writing a personal row nobody else
 * on the board can see.
 *
 * ⚠️ `place` REPLACED `move` FOR A TOP-LEVEL ROW, AND THE DIFFERENCE IS WHOSE
 * ORDER IS BEING WRITTEN. `/items/{id}/move` writes `space_links.section_id`
 * and `link_rank` — a place ON A BOARD, composite-FK'd to
 * `(task_id, tenant_id)`, so a task living in another workspace cannot be
 * filed into a section of the reader's. `/mine/items/{id}/place` writes
 * `mine_links`, which is keyed on `(user_id, task_id)` and has no tenant at
 * all: it is where the row sits on THIS READER'S list, whatever board the
 * task lives on. That is the whole reason the table exists —
 * dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2 — and it is why every row
 * on this page is now placeable where only the reader's own board's rows were
 * before.
 *
 * ⚠️ A `children:` GROUP STILL POSTS `/items/{id}/move`, AND THAT IS NOT AN
 * OVERSIGHT. A sub-task's order among its siblings is a fact about the
 * PARENT'S BOARD, not about the reader's list — `mine_links` holds one place
 * per person per task and has no notion of "third child of task 12". The
 * group key is what tells the two apart, exactly as it already does for
 * `orderRows()` and for the child-move Undo.
 *
 * ⚠️ AND `space_id` GOES WITH THE ENDPOINT, NEVER WITH THE GROUP. `place`
 * has no board to name — a person-scoped write follows the person, not the row
 * — so the key rides on `/items/{id}/move` and `/items/{id}/parent` and on
 * nothing else. That is now ONE decision rather than two: `minePlaceWrite()`
 * answers the path and the key together, because a `move` posted without a
 * `space_id` is answered 200 while reordering the task's HOME board
 * (`board-dnd.js:76-85`), which no test and no reader would ever see.
 *
 * `move`/`place` change WHERE IN A LIST a row sits and are optimistic; `parent` changes
 * the tree's SHAPE and always redraws (`list-dnd.js:1017-1021`: "The tree
 * changed SHAPE… patching that here would be a second renderer to keep in step
 * with the Blade one"). Nothing here patches a shape.
 *
 * ⚠️ `position` IS NOT SENT ON EITHER. `movePayload()`'s own header still
 * promises it and its body (`list-dnd.js:83-119`) has not written one since the
 * index retired — "with the index gone there is nothing to fall through to".
 * THE CODE WINS. It is also what makes this port possible at all over a windowed
 * list: an index would have had to be counted across rows that are not mounted.
 *
 * ⚠️ A MOVE IS OPTIMISTIC AND IS NOT FOLLOWED BY A REDRAW — the shape
 * `useMineSections.ts` already keeps for a section reorder, and its reason
 * holds here word for word: `web/drag/engine.ts:16`'s own gesture is "Optimistic, like the
 * board always was: the item moves on drop, and goes back where it came from if
 * the server refuses", React owns this list's DOM so the move cannot live in the
 * document, and clearing the plan on SUCCESS would snap the list back to
 * `page.listGroups` — still carrying the server's previous order — so the reader
 * would watch their row jump back a moment after it landed.
 *
 * Child sibling moves offer Undo using their captured original neighbours.
 * Queued moves and moves that redraw offer none, matching the Blade engine.
 * Top-level move Undo remains outside this child-movement change.
 *
 * ⚠️ `X-Offline-Queue: '1'` GOES ON THE MOVE AND ONLY WHEN THE ROW TRAVELS
 * ALONE — `list-dnd.js:1090-1096`: "ONLY A ROW THAT TRAVELS ALONE MAY BE HELD.
 * A row with sub-tasks leaves its branches behind… and there is no server to ask
 * with no network." A queued answer keeps the optimistic order, marks the task
 * pending, and is never offered undo (`:1105-1110`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { flash, markTaskPending } from '../../seams';
import { t } from '../../t';
import { post, type Json } from '../../write';
import {
  adjacentGroup,
  applyRowPlan,
  indexBetween,
  insertRowAt,
  keyStep,
  moveRowTo,
  neighboursIn,
  sameRowOrder,
  type MineMovePlace,
  type MineOrderableGroup,
  type MineRowGroupRef,
  type MineRowPlan,
} from './mineRowOrder';
import type { MineRowDrop, MineRowNested } from './rowDrag';
import { offerChildMoveUndo } from './childMoveUndo';
import { minePlacement, minePlaceWrite, type MineSurface } from './minePlacement';

/**
 * ⚠️ THE ONE HEADER IN THIS FILE — `list-dnd.js:876-879`, and see this file's
 * own docblock on what earns it.
 *
 * ⚠️ AND IT IS INERT ON `/mine/items/{id}/place` — BUT NOT ON A BOARD'S.
 * `offline-commands.js`'s `task.move` rule matches `/^\/items\/\d+\/move$/`,
 * anchored, so the outbox has no rule that holds a PERSONAL placement and that
 * write goes out or fails like any other. The header is still sent on the same
 * terms — a row that travels alone — so the day a `task.place` rule is added
 * the call site needs no change; until then a top-level Mine drag made offline
 * is refused rather than queued, which is a real gap and is recorded here
 * rather than discovered.
 *
 * ⚠️ A `children:` SIBLING REORDER ALREADY MATCHED THAT RULE, AND SO WILL A
 * BOARD'S TOP-LEVEL ROW. Both post `/items/{id}/move`, so both are queueable —
 * which is what the Blade board has always done (`board-dnd.js:245-266` sends
 * this header on the same endpoint) rather than something new this fork
 * invents. The three-way read-back below is the shape the outbox requires of an
 * opted-in composer, and it is unchanged.
 */
const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/**
 * The two facts about the moved row that decide what happens AFTER the write —
 * `list-dnd.js:1126-1145`, which the caller answers because both are its own.
 */
export interface MineMovedRow {
  /**
   * Whether the row draws sub-tasks — `hasSubtree()` (`list-dnd.js:660-664`).
   * Refuses the held header, and makes a success redraw: "A ROW WITH SUB-TASKS
   * DOES NOT TRAVEL ALONE… the subtree stayed behind in the section the task
   * left" (`:1136-1145`).
   */
  hasSubtree: boolean;
  /**
   * Whether the row is already complete — `row.classList.contains('is-done')`
   * (`:1127`). A done row's move redraws for the same reason a move INTO a done
   * section does: "The row now belongs under a different heading with a
   * different meaning, and patching one cell would leave the rest of the row
   * disagreeing with it."
   */
  done: boolean;
}

/** A row landed somewhere, by pointer. */
export interface MineRowMoveInput {
  /** Every group on screen, in the order the caller is drawing them — see {@link MineRowGroupRef}. */
  groups: readonly MineRowGroupRef[];
  drop: MineRowDrop;
  row: MineMovedRow;
}

/** One `Alt`+arrow press that survived `rowDrag.ts`'s guards. */
export interface MineRowKeyMoveInput {
  groups: readonly MineRowGroupRef[];
  rowId: string;
  groupKey: string;
  /** -1 up, 1 down. */
  direction: -1 | 1;
  row: MineMovedRow;
}

export interface UseMineRowMoveOptions {
  /**
   * `window.TASKS_SPACE_ID` — the board this page arranges.
   *
   * ⚠️ IT DOES NOT RIDE ON A TOP-LEVEL PLACEMENT **ON `/mine`**.
   * `/mine/items/{id}/place` names no board — see this file's own docblock — so
   * on that surface this reaches only `/items/{id}/parent` and the sibling
   * reorder inside a `children:` group, both of which really are acts on a
   * board. With {@link surface} `'board'` a top-level placement IS an act on a
   * board, and this is the board it names.
   *
   * ⚠️ WITHOUT IT THE SERVER FALLS BACK TO THE TASK'S HOME SPACE —
   * `movePayload()`'s own warning (`list-dnd.js:104-110`): "A task can be on
   * several and sits at a different place on each; this list is one space's…
   * Without it… dragging a shared row here would reorder a list nobody is
   * looking at."
   */
  spaceId: number | string | null;
  /**
   * WHICH SURFACE THIS LIST IS — `minePlacement.ts`. `'mine'` (the default, and
   * every caller before work-surfaces page 12) keeps the fork exactly as it has
   * always been: a top-level row is a person-scoped `place` naming no board. On
   * `'board'` a top-level row is a place ON THAT BOARD and takes
   * `/items/{id}/move` with `space_id`, which is what {@link spaceId} above then
   * finally reaches for a top-level row too.
   *
   * ⚠️ IT IS THE PAGE'S ANSWER, PASSED IN, NOT A FACT THIS HOOK DERIVES.
   * `Mine.tsx` resolves it once from `AppScreenProps.url`; four writers take it
   * as a value so the four cannot disagree.
   */
  surface?: MineSurface;
  /**
   * The tree changed shape, or the write and the list disagree — ask the server
   * for the list again. `list-dnd.js`'s own `redraw()` (`:911-925`); what
   * "redraw" MEANS is `ListHost.tsx`'s call, exactly as it is for
   * `useMineSections.ts`.
   */
  onNeedsRedraw: () => void;
  /**
   * A refusal's own sentence. This hook has already raised it as a toast —
   * every vanilla path here does — so a caller that wants nothing more may leave
   * this out; it is here because a 422 from `TaskRuleViolation` is a rule worth
   * saying twice (`dropSaysTwoThings`, `dropNeighbourIsNotHere`,
   * `dropNeighboursAreOutOfOrder`, `sectionBelongsToAnotherSpace`).
   */
  onRefused?: (message: string) => void;
}

export interface UseMineRowMoveResult {
  /** A row was dragged into a group. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS — this takes the order and posts it. */
  onRowDropped: (input: MineRowMoveInput) => void;
  /** A row got a new parent, by drag or by the row menu. Always redraws on success; never optimistic. */
  onRowNested: (nest: MineRowNested) => void;
  /** `Alt`+`ArrowUp` / `Alt`+`ArrowDown` — the same payload a drag posts, and a failure that toasts AND redraws. */
  keyMove: (input: MineRowKeyMoveInput) => void;
  /**
   * The caller's groups with any pending move applied — the identity while
   * nothing is pending, and the identity again once a redraw has brought a
   * different set of rows. Call it on every render, around whatever the list is
   * about to draw.
   */
  orderRows: <T extends MineOrderableGroup>(groups: readonly T[]) => T[];
}

/** `movePayload()`'s own empty-string trap (`list-dnd.js:59-63`): `''` becomes `null`, never `0`. */
function sectionIdFor(group: MineRowGroupRef): number | null {
  if (group.sectionId === null || group.sectionId === '') {
    return null;
  }

  const id = Number(group.sectionId);

  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * The keyboard reorder's own live region — `list-dnd.js:2060-2090`, ported.
 *
 * ⚠️ A ROW MOVED BY THE KEYBOARD SAYS SO, AND NOTHING ELSE DOES. The row keeps
 * the focus across the move, so focus alone announces nothing: a screen-reader
 * reader pressing `Alt`+`ArrowDown` hears silence and has no way to tell a
 * refused move from a move that worked. Blade's own comment is the whole
 * argument — "focus alone announces nothing; this region is the words."
 *
 * ⚠️ CREATED ONCE, ON THE FIRST ANNOUNCEMENT, AND NEVER REMOVED. A live region
 * announces only mutations that happen after it ENTERS the document
 * (`list-dnd.js:2068-2075`), so it cannot be created and filled in the same
 * tick — the text is written on the next frame. And it must never be
 * `display: none`, which silences a live region entirely; `.tasks-sr-only`
 * (`app.css:11740-11751`) is the clip recipe that hides it without doing that.
 *
 * ⚠️ A REAL DOM NODE RATHER THAN A TIER A `<Text aria-live>`, and that is the
 * right layer rather than a shortcut. The region has to outlive the row that
 * was moved — this list is windowed, and a row moved to the far end of a group
 * is unmounted moments later — so it belongs to the page, not to a component
 * React may take away mid-announcement. Tier B is where a page-lifetime node
 * lives; `resources/js/web` may touch the document, `resources/js/ui` may not.
 */
let liveRegion: HTMLElement | null = null;

/**
 * Put the empty region on the document — called on MOUNT, never on first use.
 *
 * ⚠️ EAGER, AND `list-dnd.js:2068-2075` IS WHY, IN ITS OWN WORDS: "Screen
 * readers register a live region when it ENTERS the DOM and announce only
 * later mutations — a region created and filled in the same tick is routinely
 * silent, and the first Alt+Arrow is exactly the press that teaches the reader
 * the key does anything." Vanilla appends it at module init for that reason;
 * this appends it when the list mounts, which is the same moment for a screen
 * whose rows are the only thing that can announce.
 */
export function ensureLiveRegion(): HTMLElement | null {
  if (typeof document === 'undefined' || document.body === null) {
    return null;
  }

  if (liveRegion !== null && document.body.contains(liveRegion)) {
    return liveRegion;
  }

  liveRegion = document.createElement('div');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.className = 'tasks-sr-only';
  document.body.appendChild(liveRegion);

  return liveRegion;
}

export function announce(text: string): void {
  if (text === '') {
    return;
  }

  const region = ensureLiveRegion();

  if (region === null) {
    return;
  }

  // ⚠️ THE ONE CASE THE MOUNT DID NOT COVER — the region was taken off the
  // document between then and now (a test resetting the DOM, another script
  // clearing `<body>`). `ensureLiveRegion()` has just re-made it, and a
  // region written in the tick it was appended announces nothing, so this
  // one write waits a turn. The ordinary path — a region that has been on the
  // document since mount — writes straight through.
  if (region.parentNode !== null && region.textContent === '' && !region.hasAttribute('data-armed')) {
    region.setAttribute('data-armed', '');
    window.setTimeout(() => {
      region.textContent = text;
    }, 0);

    return;
  }

  region.textContent = text;
}

export function useMineRowMove(options: UseMineRowMoveOptions): UseMineRowMoveResult {
  const { spaceId, surface = 'mine', onNeedsRedraw, onRefused } = options;

  /**
   * The surface and its board, as one value — see `minePlacement.ts`. Memoised
   * on the two scalars it is built from, so `sendMove`'s own `useCallback` is
   * not rebuilt on every render by a fresh object.
   */
  const placement = useMemo(() => minePlacement(surface, spaceId), [surface, spaceId]);

  /**
   * The order a move has taken, or `null` while the caller's own is the
   * standing one.
   *
   * ⚠️ MIRRORED IN A REF, AND THE REF IS WHAT A ROLLBACK COMPARES AGAINST —
   * `useMineSections.ts:393-405`'s own note, and every word of it applies: the
   * refusal lands one round trip after the drop, by which time the reader may
   * have moved something else, and putting the previous order back then would
   * undo a move the server never refused.
   */
  const [plan, setPlan] = useState<MineRowPlan | null>(null);
  const planRef = useRef<MineRowPlan | null>(null);

  // See `ensureLiveRegion()`: the region has to be on the document BEFORE the
  // first announcement, or a screen reader never registers it.
  useEffect(() => {
    ensureLiveRegion();
  }, []);

  const takePlan = useCallback((next: MineRowPlan | null) => {
    planRef.current = next;
    setPlan(next);
  }, []);

  const refuse = useCallback(
    (error: string | null) => {
      // ⚠️ `move_failed`, NOT `save_failed` — `web/drag/helpers.ts:794`'s own word for a
      // refused drop, which is what every other engine in this product says when
      // one comes back.
      const said = error ?? t('move_failed');

      flash(said, 'danger');
      onRefused?.(said);
    },
    [onRefused]
  );

  /**
   * Send one placement — `/mine/items/{id}/place` for a top-level row ON
   * `/mine`, `/items/{id}/move` for a sub-task among its siblings and for
   * every top-level row on a BOARD (see this file's own docblock on why the
   * two are different acts) — and put the previous order back if it is
   * refused.
   *
   * ⚠️ THE ROLLBACK ONLY FIRES WHILE THIS MOVE'S PLAN IS STILL THE STANDING ONE
   * — compared by identity, because the object was made here and a later move
   * makes another.
   *
   * @param redraws Whether a successful write still owes the reader the server's
   *        own drawing — a keyboard move that already moved the row, a row with
   *        sub-tasks, a row that is done.
   */
  const sendMove = useCallback(
    (input: {
      rowId: string;
      group: MineRowGroupRef;
      place: MineMovePlace;
      next: MineRowPlan;
      was: MineRowPlan | null;
      row: MineMovedRow;
      redrawOnRefusal: boolean;
    }) => {
      // See this file's own docblock: a sibling order belongs to the parent's
      // board and keeps the board endpoint on EITHER surface; a top-level row
      // is a place on the reader's own list — unless the list IS a board, and
      // then it is a place on that board.
      const amongSiblings = input.group.key.startsWith('children:');
      // ⚠️ ONE CALL FOR THE PATH AND FOR `space_id` — this is what
      // `if (amongSiblings && Number(spaceId) > 0)` had to become, and the
      // reason it could not simply gain an `|| surface === 'board'` beside an
      // independently-branching `post()`. `space_id` is not a property of the
      // GROUP, it is a property of the ENDPOINT: every `/items/{id}/move` needs
      // it and no `/mine/items/{id}/place` may carry it, so the two facts are
      // decided together in `minePlaceWrite()` and can no longer be given
      // different answers here (`board-dnd.js:76-85` — a `move` with no
      // `space_id` reorders the task's HOME board, 200, in silence).
      const { path, keys } = minePlaceWrite(placement, input.rowId, amongSiblings);
      const body: Json = { section_id: sectionIdFor(input.group), ...input.place, ...keys };

      const undoPlace = amongSiblings
        ? neighboursIn(input.group.ids, input.rowId, input.group.ids.indexOf(input.rowId)) : null;

      // ⚠️ MERGED, NEVER REPLACED, AND THAT IS A FIX RATHER THAN A STYLE.
      // `MineRowPlan` names only the groups ONE move touched, and an ordinary
      // successful move deliberately never redraws — so the wire still carries
      // the pre-move order for every group the new plan does not name. Replacing
      // the plan therefore un-did the previous move on screen: measured against
      // the real `applyRowPlan`, a drop from S1 into S2 followed by a reorder
      // inside S3 drew the first row back in S1, and a second move inside S1
      // failed `applyRowPlan`'s set check and threw BOTH moves away. Found by
      // review, 2026-09-10.
      //
      // ⚠️ AND THE ROLLBACK STILL COMPARES BY IDENTITY. `merged` is the object
      // this move made; a later move makes another, and the refusal below
      // restores only while this one is still standing — which is what stops a
      // refusal undoing a move the server never refused.
      const merged: MineRowPlan = { ...(planRef.current ?? {}), ...input.next };

      takePlan(merged);

      void post(
        path,
        body,
        // See this file's own docblock: only a row that travels alone may be held.
        input.row.hasSubtree ? undefined : HELD_IF_OFFLINE
      ).then((result) => {
        if (result.kind === 'refused') {
          refuse(result.error);

          if (planRef.current === merged) {
            takePlan(input.was);
          }

          // ⚠️ `keyMoveFailed()` (`list-dnd.js:2290-2293`) TOASTS *AND*
          // REDRAWS, and only the keyboard path does: "The keyboard move
          // already moved the row on screen before the write was sent — that is
          // what makes it feel like a key press rather than a request — so a
          // refusal leaves the list stating an order the server rejected until
          // it is drawn again." A pointer drop's rollback above IS the redraw.
          if (input.redrawOnRefusal) {
            onNeedsRedraw();
          }

          return;
        }

        if (result.kind === 'queued') {
          // ⚠️ A HELD WRITE ANSWERS `{success: true, queued: true}` AND NOTHING
          // ELSE — no `completed`, nothing to redraw from, and NO UNDO offered
          // (`list-dnd.js:1097-1110`). The row is already where the reader put
          // it; what is left is to say the move has not been sent, which
          // `markTaskPending` does for every element on the document drawing
          // this task.
          markTaskPending(input.rowId);

          return;
        }

        // A done section completes the task, and a done row's own heading
        // changes meaning — `list-dnd.js:1123-1131`. A row with sub-tasks left
        // its branches behind — `:1136-1145`.
        if (result.body.completed === true || input.row.done || input.row.hasSubtree) {
          onNeedsRedraw();
        } else if (undoPlace !== null) {
          offerChildMoveUndo(input.rowId, { ...body, ...undoPlace }, () => {
            // Only retire this move's child order. An unrelated move can have
            // joined the plan while Undo was in flight; a newer order of these
            // same siblings must not be erased by the older answer either.
            if (planRef.current?.[input.group.key] === merged[input.group.key]) {
              const remaining = { ...planRef.current };
              delete remaining[input.group.key];
              takePlan(Object.keys(remaining).length === 0 ? null : remaining);
            }
            onNeedsRedraw();
          }, refuse);
        }
      });
    },
    [onNeedsRedraw, placement, refuse, takePlan]
  );

  const onRowDropped = useCallback(
    (input: MineRowMoveInput) => {
      const { drop, groups } = input;
      const dest = groups.find((group) => group.key === drop.groupKey);

      // Not a place a row may be filed into — `rowDrag.ts`'s `accepts` is the
      // first guard and this is the second, exactly as `sectionDrag.ts` and
      // `MineSectionDrag.tsx` keep the pair one level up.
      if (dest === undefined || dest.role !== 'section') {
        return;
      }

      const source = groups.find((group) => group.ids.includes(drop.rowId)) ?? null;
      const without = dest.ids.filter((id) => id !== drop.rowId);

      // ⚠️ THE HEAD DROP MEANS APPEND, AND SAYS SO IN THE ORDER RATHER THAN IN
      // THE PAYLOAD. `list-dnd.js:1563-1591` puts the row at the section's end
      // and names no neighbours because the section is folded; here the caller
      // has the group's whole order, so the end is a real index and the pair
      // read off it is a real pair.
      const toIndex = drop.atEnd ? without.length : indexBetween(without, drop.afterId, drop.beforeId);

      if (toIndex === null) {
        // ⚠️ THE PAIR NAMED NO ROW THIS GROUP HOLDS. On a windowed list that is
        // a drop into blank space the window is standing in for, and `at:
        // 'start'` there would move the row to the head of a list the reader
        // could not see — `movePayload()`'s own reason for refusing a drop that
        // names no place. Say so and ask the server for the list again.
        refuse(null);
        onNeedsRedraw();

        return;
      }

      const landed = insertRowAt(dest.ids, drop.rowId, toIndex);

      // ⚠️ A DROP ON ITS OWN SLOT IS NOT A MOVE — `list-dnd.js:1073-1085`:
      // "Nothing changed, so nothing is posted and nothing toasts 'Moved.'
      // about it — a notification for a release in the original place read as
      // the page claiming work it had not done."
      if (source !== null && source.key === dest.key && sameRowOrder(dest.ids, landed)) {
        return;
      }

      const place = neighboursIn(dest.ids, drop.rowId, toIndex);

      if (place === null) {
        return;
      }

      // Crossing a parent boundary changes tree shape, even when both lists
      // happen to occupy the same section. Let the server render that shape.
      if (source?.key !== dest.key && (source?.key.startsWith('children:') || dest.key.startsWith('children:'))) {
        const parentId = dest.key.startsWith('children:') ? Number(dest.key.slice(9)) : null;
        const body: Json = { parent_task_id: parentId, ...place };
        if (parentId === null) body.section_id = sectionIdFor(dest);
        if (Number(spaceId) > 0) body.space_id = Number(spaceId);
        void post(`/items/${drop.rowId}/parent`, body).then((result) => {
          if (result.kind === 'refused') refuse(result.error);
          else onNeedsRedraw();
        });
        return;
      }

      const next: Record<string, readonly string[]> = { [dest.key]: landed };

      if (source !== null && source.key !== dest.key) {
        next[source.key] = source.ids.filter((id) => id !== drop.rowId);
      }

      sendMove({
        rowId: drop.rowId,
        group: dest,
        place,
        next,
        was: planRef.current,
        row: input.row,
        redrawOnRefusal: false,
      });
    },
    [onNeedsRedraw, refuse, sendMove, spaceId]
  );

  const keyMove = useCallback(
    (input: MineRowKeyMoveInput) => {
      const { groups, rowId, groupKey, direction } = input;
      const group = groups.find((each) => each.key === groupKey);

      if (group === undefined || group.role !== 'section') {
        return;
      }

      const step = keyStep(group.ids.indexOf(rowId), group.ids.length, direction);

      if (step.act === 'stay') {
        return;
      }

      if (step.act === 'swap') {
        const place = neighboursIn(group.ids, rowId, step.to);

        if (place === null) {
          return;
        }

        sendMove({
          rowId,
          group,
          place,
          // `moveRowTo()` rather than `insertRowAt()`, and the two agree here
          // — a swap moves a row the group already holds, which is the case
          // `moveRowTo()` is the port of (`sectionDrag.ts`'s `moveSectionTo`).
          next: { [group.key]: moveRowTo({ ordered: group.ids, id: rowId, toIndex: step.to }) },
          was: planRef.current,
          row: input.row,
          redrawOnRefusal: true,
        });

        // ⚠️ SAID BEFORE THE ANSWER, EXACTLY AS VANILLA SAYS IT
        // (`list-dnd.js:2217`, inside the optimistic branch). The row has
        // already moved on screen; a refusal puts it back AND toasts, which is
        // the correction. Waiting for the server would leave the one reader
        // who cannot see the move hearing about it last.
        announce(t(direction < 0 ? 'moved_up' : 'moved_down'));

        return;
      }

      // Crossing: a top-level row's alone. `adjacentGroup()` skips a collapsed
      // group and every bucket — `adjacentSection()` (`list-dnd.js:2104-2128`).
      if (groupKey.startsWith('children:')) return;
      const target = adjacentGroup(groups.filter((each) => !each.key.startsWith('children:')), groupKey, direction);

      if (target === null) {
        return;
      }

      // ⚠️ THE ROW ARRIVES AT THE EDGE NEAREST WHERE IT LEFT —
      // `list-dnd.js:2229-2237`: "Entering from above lands at the section's
      // start; climbing into a section from below lands at its end", so
      // repeated presses walk the whole list.
      const toIndex = direction < 0 ? target.ids.length : 0;
      const place = neighboursIn(target.ids, rowId, toIndex);

      if (place === null) {
        return;
      }

      sendMove({
        rowId,
        group: target,
        place,
        next: {
          [target.key]: insertRowAt(target.ids, rowId, toIndex),
          [group.key]: group.ids.filter((id) => id !== rowId),
        },
        was: planRef.current,
        row: input.row,
        redrawOnRefusal: true,
      });

      // ⚠️ THE SECTION IT LANDED IN, NOT THE DIRECTION — `list-dnd.js:2263`.
      // "Moved down" would be a lie about a press that crossed a heading, and
      // the heading is the one fact a reader who cannot see the list needs.
      // A group with no name says nothing rather than saying "undefined".
      if (target.name !== undefined && target.name !== '') {
        announce(t('moved_to_section', { name: target.name }));
      }
    },
    [sendMove]
  );

  const onRowNested = useCallback(
    (nest: MineRowNested) => {
      // `parentPayload(parentId, undefined, null, AT_END)` — `list-dnd.js:154-198`.
      //
      // ⚠️ NO `section_id`: that key rides along only on a PROMOTION whose
      // caller has a section in mind (`:120-127`), and neither of these two
      // callers has one — a nest names a parent and an outdent names a level.
      //
      // ⚠️ AND "append" IS SAID IN WORDS. "These buttons name a LEVEL and never
      // a slot — there is no drop, no pointer and no arriving group to read a
      // pair off — and the absence that used to carry it is refused since 3.6
      // step 3b" (`:1815-1821`). The drag nest says the same thing for the same
      // reason: the reader dropped onto a ROW, not into its group of children.
      const body: Json = {
        parent_task_id: nest.parentId === null ? null : Number(nest.parentId),
        at: 'end',
      };

      if (Number(spaceId) > 0) {
        body.space_id = Number(spaceId);
      }

      void post(`/items/${nest.rowId}/parent`, body).then((result) => {
        if (result.kind === 'refused') {
          refuse(result.error);

          return;
        }

        // ⚠️ EVERY SUCCESSFUL REPARENT REDRAWS, NEVER PATCHES —
        // `list-dnd.js:1017-1021`. Nothing was moved optimistically either, so
        // there is no plan to keep or roll back: the shape is the server's to
        // state.
        //
        // ⚠️ INCLUDING A `queued` ANSWER, WHICH IS VANILLA'S OWN BEHAVIOUR
        // RATHER THAN AN OVERSIGHT. This call sends no offline header, so the
        // outbox has no rule that holds it and the shape is unreachable; if it
        // ever were reached, `list-dnd.js`'s only test is `!response.ok ||
        // !body.success`, and a fabricated `{success: true, queued: true}`
        // passes it and redraws too.
        onNeedsRedraw();
      });
    },
    [onNeedsRedraw, refuse, spaceId]
  );

  const orderRows = useCallback(
    <T extends MineOrderableGroup>(groups: readonly T[]): T[] => {
      if (plan === null) return groups.slice();
      // Child sibling plans are independent projections. Section plans are
      // one connected projection: retain every section key so applyRowPlan
      // still rejects an incomplete cross-section transfer.
      const sectionPlan = Object.fromEntries(Object.entries(plan).filter(([key]) => !key.startsWith('children:')));
      const sections = applyRowPlan(groups.filter(group => !group.key.startsWith('children:')), sectionPlan);
      const byKey = new Map(sections.map(group => [group.key, group]));
      return groups.map(group => group.key.startsWith('children:')
        ? applyRowPlan([group], plan[group.key] === undefined ? null : { [group.key]: plan[group.key] })[0]
        : byKey.get(group.key)!);
    },
    [plan]
  );

  return { onRowDropped, onRowNested, keyMove, orderRows };
}
