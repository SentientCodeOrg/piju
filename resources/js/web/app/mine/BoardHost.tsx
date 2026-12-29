/**
 * `/mine?view=board` — the Tier B container for the kanban board, the
 * sibling of `ListHost.tsx` rather than a caller of it (`Mine.tsx` renders
 * exactly one of the two, never both). Turns `MineBoardProps` plus
 * `MineScreen::boardChrome()`'s strings into `MineBoardView`'s finished
 * props, owns both drag engines (`cardDrag.ts`, `columnDrag.ts`), and reuses
 * every hook stage 2 already built that has nothing to do with the list's
 * own table shape or its windowing.
 *
 * ⚠️ STAGE 3'S FIX ROUND (batch F2) TOUCHED NEARLY EVERY LINE — the review
 * found the board's two drag engines armed on selectors that could never
 * match anything React draws (L12/C5), a button-driven column reorder
 * posting an empty order (N3), a card that could not be completed (L13), a
 * board that kept its column grips under a filter Blade removes them under
 * (N8), and several more, individually cited at their own call sites below.
 * §0's DOM marker vocabulary and the six selectors it fixes for both drag
 * files live in `cardDrag.ts`/`columnDrag.ts`'s own top docblocks, not
 * repeated here.
 *
 * ⚠️ WRITTEN AGAINST THE REAL `MineBoardView`/`MineBoardColumn`/`MineCard`
 * (batch F3) AND `useMineLanes`/`useMineCardDetails`/`MineBoardDetails`/
 * `Toolbar`/`MineBoardHint` (batches F3/F4) — every one of those files kept
 * landing WHILE this fix round was being written (`onToggleDone` gained a
 * REQUIRED slot on `MineCardProps` partway through, `MineBoardHint.tsx` did
 * not exist yet at the start), and this revision was reconciled against
 * their actual exported types each time rather than against a stage-3
 * contract that had already been wrong five times. Every place that
 * reconciliation changed this file's own design is called out at its own
 * call site and, at more length, in this batch's own report.
 *
 * ⚠️ `#tasks-board` IS FOUND, NOT HANDED DOWN. `MineBoardView` draws a real
 * DOM node with `id="tasks-board"` (an RNW `View`'s own `id` prop) but
 * exposes no `onHostNode`-style ref callback — unlike `WindowedMineList`,
 * which `ListHost.tsx` mounts through one. `document.getElementById
 * ('tasks-board')`, read once on mount, is the same door `board-dnd.js`/
 * `board-columns.js` themselves use (`var board =
 * document.getElementById('tasks-board')`), and it is reliable here for the
 * same reason it is reliable there: React commits the WHOLE tree to the DOM
 * before any effect runs, so by the time this file's own mount effect fires,
 * `MineBoardView`'s child render has already painted the node.
 *
 * ⚠️ THE BOARD IS NOT WINDOWED. Every column and every card is always
 * mounted — there is no `WindowedMineList` equivalent here. That single fact
 * is why `cardDrag.ts`/`columnDrag.ts` can use `web/drag/engine.ts`'s LIVE gesture (no
 * `preview`) where the list's own ports use a ghost — see those two files'
 * own docblocks.
 *
 * ⚠️ COLUMN ORDER IS NEVER KEPT AS SEPARATE STATE HERE FOR A DRAG, UNLIKE
 * `useMineSections`'s own `order` for the list. `columnDrag.ts`'s own
 * docblock explains why: a column reorders among SIBLINGS under the one
 * `#tasks-board` `MineBoardView` renders, and as long as `buildMineBoardColumns()`
 * below keeps deriving that order from `page.sections` (stable until a real
 * redraw), React's own reconciliation for an unchanged key sequence never
 * touches DOM order on an unrelated re-render — the live drag's own
 * `insertBefore`s simply stand. `useMineLanes().orderLanes()` IS a form of
 * pending order state, but it is batch C's own file's job, not this one's —
 * this file only has to run the board's composed lane list through it before
 * drawing, exactly as `ListHost.tsx` already does for
 * `useMineSections().orderGroups()`.
 *
 * ⚠️ `cardPlan` — THE OPTIMISTIC OVERLAY A CARD MOVE NEEDS AND A COLUMN
 * REORDER DOES NOT. `cardDrag.ts`'s own `onDrop` restores the dropped card to
 * its origin BEFORE reporting the move up (`sectionDrag.ts`'s own
 * read/restore/report idiom) — by design, so React's reconciler is never
 * handed a DOM it did not author. That means the ACTUAL re-lane has to
 * happen here, in state, or the card would simply snap back to its old
 * column once the drop's own write settles. `cardPlan` is exactly
 * `mineRowOrder.ts`'s own `MineRowPlan` (`Record<groupKey, orderedIds[]>`),
 * applied with that file's own `applyRowPlan()` — the SAME generic, pure,
 * already-tested arithmetic the list's own cross-section row moves are built
 * on, reused here rather than reinvented. It is only ever populated under
 * SECTION grouping: a derived lane draws no `[data-tasks-dropzone]` at all
 * (contract §3.2), so `cardDrag.ts` never arms a drop target over one and
 * `onCardMoved` never fires for one.
 *
 * ⚠️ `cardPlan`/`doneOverrides`/`pendingIds` ALL OUTLIVE ONE RENDER BUT NOT
 * ONE REDRAW. `applyRowPlan()`'s own reconciliation already discards a plan
 * whose touched lanes no longer hold the same SET of ids (a genuinely new
 * board arrived under the gesture — `useMineSections.ts`'s identical rule);
 * this file additionally clears all three the moment `page` itself changes
 * identity (a real `router.visit()` landed), so a stale optimistic mark
 * cannot outlive the response that was going to settle it anyway.
 *
 * ⚠️ NEITHER `MineCard` NOR `MineBoardColumn` EXPOSE A SELECTION OR A
 * SCHEDULE-PANEL SURFACE — L15, this fix round. The BUILD round wired
 * `useMineSelection`/`MineBulkBar` and mounted `SchedulePickerHost` anyway,
 * because the contract's own §4.2 asked for both as "must-reuse"; neither
 * is real. `my-tasks.blade.php:419-422` draws the toolbar's view-tool slot
 * as `board-menu` for the board and `bulk-toggle` for the list ONLY —
 * Blade never puts a bulk bar on a board, under any state, so there was
 * never a screen for the reuse to be provisioned toward. And a board's due
 * chip is a plain, non-interactive `<span data-fact="due">`
 * (`card.blade.php:333-336`) with no route to a schedule picker at all —
 * pressing it opens the card, through the same whole-card `Pressable`
 * every other chip opens it through — where the LIST's own due cell binds
 * a capture-phase click that opens exactly that panel (`Mine.tsx`'s own
 * docblock). Both were removed this round rather than left mounted for a
 * screen that, checked against Blade both ways, does not have either.
 * `pendingIds`/`markCardPending` below are this file's OWN local state
 * (mirroring `ListHost.tsx`'s identical `pendingIds`/`markRowPending`),
 * separate from `web/seams.ts`'s `markTaskPending(taskId)` — that seam is
 * `cardDrag.ts`'s own call, made from inside its `onDrop`, not this file's.
 *
 * ⚠️ THE BOARD-DETAILS PICKER AND THE DRAG HINT ARE PORTALLED INTO
 * `Toolbar`'s OWN VIEW-TOOL SLOT, NOT RENDERED INLINE — N12/L22, this fix
 * round. The build round rendered `<MineBoardDetails>` directly above
 * `<MineBoardView>`, because the toolbar's right-hand cluster did not exist
 * yet; it does now (`Toolbar.tsx`'s own `viewTool` slot, `data-mine-view
 * -tool-slot`), and `board-menu.blade.php:11-18`'s own words are why it
 * belongs there and not above the work: "IT LEADS THE CLUSTER… this and the
 * calendar's window and the list's bulk toggle are the same slot — the
 * tool that belongs to the view you are on." `Toolbar` and this component
 * are SIBLINGS under `Mine.tsx`, and this file owns `useMineCardDetails`'s
 * state (it is what writes `data-details` on the board scope) — so a
 * portal, found via `document.querySelector('[data-mine-view-tool-slot]')`
 * the same once-on-mount way `#tasks-board` is found above, is contract
 * §3's own answer rather than prop-drilling rendered content up through a
 * parent that does not otherwise touch either side.
 */

import { detailFieldChoices, expandFieldDetails, detailScopeValue, DetailFieldStyles } from './detailFields';
import { useMineFieldDisplay } from './useMineFieldDisplay';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import { Pressable, Text, View } from '@piju/ui';
import { MineBoardComposer } from '../../../ui/app/mine/MineBoardComposer';
import { useTokens } from '../../../ui/tokens';

import type { TaskKind } from '@piju/ui/components/app/index';
// Deep relative paths for the OTHER three batches' board-specific files, per
// the stage-3 contract's own instruction. All six now exist on disk — see
// this file's own top docblock on what changed once they did.
import { MineBoardView } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineBoardColumnShape } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardApproval, MineCardDue, MineCardFieldShape, MineCardTask, MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';
import { MineBoardDetails, type MineBoardDetailsHiddenLane } from '@piju/ui/components/app/mine/MineBoardDetails';
import { MineBoardHint } from '@piju/ui/components/app/mine/MineBoardHint';
import { useMineLanes, type MineLaneOrderRef } from './useMineLanes';
import { useMineBoardAddHere, MineBoardAddHereMenu } from './boardAddHere';
import { columnMenuShift, placeOpenColumnMenus } from './boardColumnMenu';
import { useMineCardDetails } from './useMineCardDetails';

import { loadComplete } from '../../complete';
import { loadDueLabel } from '../schedule/load';
import { flash, dueLabel, toggleComplete, whenOutboxSettles, type DueLabel } from '../../seams';
import { t, tChoice } from '../../t';
import { mineEmptyState, mineFiltersNarrow } from './mineEmpty';
import { useMineSections } from './useMineSections';
import { useMineTaskCreate } from './useMineTaskCreate';
import { useMineLive } from './useMineLive';
import type { MineFetchMore, MineFetchMorePage } from './useMineFetchMore';
import { useMineRowMenu } from './useMineRowMenu';
import { armMineCardDrag, postMineCardMove, type MineCardDrop } from './cardDrag';
import { minePlacement, type MineSurface } from './minePlacement';
import { armMineColumnDrag } from './columnDrag';
import type { MineRowPlan } from './mineRowOrder';
import type { MineBoardChrome, MineBoardProps, MineFilters, MineTaskRow } from './props';
import {
  applyMineCardDrop, applyMineCardPlan, buildMineBoardColumns, mineBoardAssigned, mineBoardViewColumns, type MineBoardColumnData, type MineWipWords,
} from './boardColumns';

// The shaping lives in `boardColumns.ts` now; its old home still answers for it.
export { applyMineCardDrop, buildMineBoardColumns, type MineBoardColumnData } from './boardColumns';

export interface BoardHostProps {
  page: MineBoardProps & {
    /**
     * `MineScreen::boardChrome()` — new for the board, merged onto this
     * response only.
     *
     * ⚠️ `boardChrome`, NOT `chrome`, AND THE DIFFERENCE IS THE WHOLE PAGE.
     * This host first read `page.chrome`, which typechecks against nothing and
     * crashed the screen to a blank page on the first render in a real browser:
     * `chrome` is ALREADY taken on every Inertia screen by
     * `App\Services\Chrome`'s own shared prop — the rail, its lights and its
     * sections — so `page.chrome` resolves to a real object that simply has no
     * `details`, and `chrome.details.everyone` throws
     * `Cannot read properties of undefined`. Found by opening the page, not by
     * a test: every fixture in this file's own suite supplied `chrome` because
     * the suite was written from the same wrong belief.
     */
    boardChrome: MineBoardChrome;
    /**
     * `MineScreen::truncatedNote()`'s finished sentence, or null when this
     * response is not short.
     *
     * ⚠️ TYPED HERE FOR THE FIRST TIME, NOT NEWLY SENT — stage 5b.
     * `MineScreen::chrome()` has always set this key unconditionally for
     * EVERY view (`MineScreen.php:230`, inside the one `return [...]` every
     * view takes); the board simply never read it, because until this batch
     * the board had no way to act on being cut short. Optional because a
     * fixture written before this batch does not carry it, and an absent
     * sentence draws no label rather than throwing.
     */
    truncatedNote?: string | null;
  };
  /**
   * The fetch-more controls, hoisted to `Mine.tsx` — stage 5c. See
   * `ListHostProps.fetchMore`'s own note: `useMineFetchMore` now runs once for
   * the whole screen, `page` above is already that fold's output, and this is
   * the CONTROL half this host's own Pressable below still needs.
   */
  fetchMore: MineFetchMore<MineFetchMorePage>;
  /**
   * WHICH SURFACE THIS BOARD IS — `minePlacement.ts`, resolved ONCE by
   * `Mine.tsx` from `AppScreenProps.url` and handed down rather than re-derived
   * here. It decides where a card's placement is written: `/mine`'s columns are
   * the READER'S sections (`mine_links`, person-scoped) while
   * `/spaces/{space}`'s are the BOARD'S (`space_links`, and the write must name
   * the board or the server silently reorders the task's home one).
   *
   * ⚠️ OPTIONAL, AND ABSENT IS `'mine'` — every fixture and every caller before
   * work-surfaces page 12, unchanged.
   */
  surface?: MineSurface;
  icon: (glyph: string) => React.ReactNode;
}

/** `MineWire`'s own rule for every dictionary on this wire: "shaped like a map, ships as an array when empty." Ported unchanged from `ListHost.tsx`'s own `dictGet()` — same rule, same trap. */
function dictGet<T>(dict: Record<string, T> | readonly unknown[], key: number | string): T | undefined {
  if (Array.isArray(dict)) return undefined;

  return (dict as Record<string, T>)[String(key)];
}

/** `useMineLanes`'s own input shape — every column above, reduced to what that hook needs to know which lanes exist. */
function laneRefsOf(columns: readonly MineBoardColumnData[]): MineLaneOrderRef[] {
  return columns.map((column) => ({
    hideKey: column.shape.hideKey,
    sectionId: column.shape.id !== null && column.shape.id !== '' ? Number(column.shape.id) : null,
  }));
}

// ─────────────────────────────────────────────────────────────────────────
// R5, stage 3's second fix round — the column ⋯ menu never closed on an
// outside press. Blade's own `.tasks-col-panel` is `uk-dropdown="mode:
// click"` (`board.blade.php:545-547`), and UIkit's mode:click dropdown
// closes itself on ANY press outside both the panel and its own toggle —
// this is that rule's Tier B twin.
//
// ⚠️ TIER A MAY NOT DO THIS ITSELF. `MineColumnMenu.tsx`/`MineBoardColumn.tsx`
// are both under `resources/js/ui/` — AGENTS.md's own line, "Tier A
// (portable, no DOM)" — and this file (`resources/js/web/`) is the one
// place in this batch's reach that may reach for `document`.
//
// ⚠️ NO WORKING PRECEDENT ON THE LIST, CHECKED RATHER THAN ASSUMED.
// `MineSectionMenu.tsx`/`MineSectionHead.tsx`/`MineListView.tsx`/
// `ListHost.tsx` carry the IDENTICAL `menuOpen`/`onMenuOpenChange`/
// z-index-raising shape this file's own board twin does
// (`MineListView.tsx`'s own `openMenuGroup`, N5's original) — and NONE of
// the four attaches a `document` listener anywhere. `grep -rn "outside\|
// mousedown\|pointerdown"` over every one of them turns up nothing but this
// EXACT gap disclosed as a known limit in three OTHER docblocks
// (`MineListRow.tsx:102`, `MineInlinePicker.tsx:26`,
// `MineInlinePicker.test.tsx:5`, all some form of "Tier A has no `document`
// to listen on for outside-click dismissal"). The list's own section ⋯ menu
// has this identical bug, unfixed — simply out of this round's two-menu
// axis, not a precedent to copy. What IS reused: `useMineRowMenu.ts`'s own
// `handleRowMenu()` — a DIFFERENT problem (finding a row's ⋯ button) solved
// the SAME way this one needs: Tier B reaching into Tier A's rendered DOM
// by a stable `data-*`/`aria-*` attribute, rather than a new prop threaded
// through `MineBoardView.tsx`, which a DIFFERENT batch owns this round.
//
// ⚠️ CLOSES BY RE-CLICKING THE COLUMN'S OWN TRIGGER, NOT BY A NEW PROP.
// `MineBoardView.tsx` sits between this file and `MineBoardColumn` in the
// tree and is owned by a different batch this round — there is no route to
// hand one specific column a "close yourself" signal without editing a file
// this batch may not touch. `MineBoardColumn.tsx`'s own trigger ALREADY
// closes its open menu when pressed again (`onPress={() => setMenu
// (!menuOpen)}`) — dispatching a real `.click()` at that exact node reaches
// the identical, already-correct, already-tested toggle, indistinguishable
// from a reader clicking the trigger a second time. `Pressable` renders a
// `<div role="…">`, never a `<button>` (`packages/ui/primitives.tsx`'s own
// docblock), but answers a real DOM `click()` the same way a `<button>`
// would — `usePressEvents`' own `PressResponder.onClick` is bound to that
// event, unconditionally, and that file's own comment is explicit that
// `fireEvent.click` "is the same path a mouse takes".
//
// `[data-mine-column-menu]`'s own PARENT is `MineBoardColumn.tsx`'s
// `menuAnchor` — the `View` that wraps BOTH the trigger and the panel.
// `.contains()` on it is therefore exactly "inside this column's own
// trigger or its open panel", the one check UIkit's own outside-click test
// makes. `[aria-haspopup="true"]` is the trigger's own attribute (a real
// ARIA prop, not a `dataSet` one) and nothing inside `MineColumnMenu` wears
// it, so it uniquely finds the trigger within the anchor regardless of the
// panel's own nesting depth.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Closes every column ⋯ menu that is currently open and does not contain
 * `target` — exported so this can be tested directly, against hand-built
 * DOM, the same way `buildMineBoardColumns`/`applyMineCardDrop` above are;
 * see this section's own top comment for the reasoning and the precedent.
 * A menu that IS open and DOES contain `target` (a press on its own
 * trigger, or anywhere inside the panel) is left entirely alone — its own
 * `onPress`/`onKeyDown` decide what happens next, exactly as they do today.
 */
export function closeOutsideColumnMenus(target: EventTarget | null): void {
  document.querySelectorAll<HTMLElement>('[data-mine-column-menu]').forEach((panel) => {
    const anchor = panel.parentElement;

    if (anchor === null) return;
    if (target instanceof Node && anchor.contains(target)) return;

    anchor.querySelector<HTMLElement>('[aria-haspopup="true"]')?.click();
  });
}

// Moved to `boardColumnMenu.ts` — the desktop board (`MineBoard.tsx`) wires
// the identical geometry against the identical `data-mine-board-scope`/
// `data-mine-column-menu` markers, so this is now the one place it lives.
// Re-exported (not just re-used) so `BoardHost.test.tsx`'s existing direct
// import keeps resolving.
export { columnMenuShift, placeOpenColumnMenus };

export function BoardHost(props: BoardHostProps): React.ReactElement {
  /**
   * ⚠️ `page` IS `props.page` DIRECTLY, ALREADY FOLDED — hoisted to
   * `Mine.tsx`, stage 5c. See `ListHost.tsx`'s own note on the same line for
   * why: `useMineFetchMore` now runs once for the whole screen rather than
   * once per host, and `props.fetchMore` carries this host's own controls.
   * The board still needs the fold for one key the list does not have:
   * `byArea` is a MAP of lanes whose `ids` a later page APPENDS to lane by
   * lane, and `laneOrder` is a de-duplicated union — neither survives the
   * plain prop replacement a partial response performs. Still referentially
   * identical to the raw wire page until a page is actually appended, so
   * `useMineLanes()` and every memo below keep their dependency identities.
   */
  const { icon } = props;
  const page = props.page;
  const fetch = props.fetchMore;
  const chrome = page.boardChrome;

  /**
   * Where every placement this host makes is written — one value for the whole
   * board, `minePlacement.ts`. Both writers below (the card drag's `onDrop`,
   * and the freshly composed card's own placement) take it from here rather
   * than each deciding for itself: `board-dnd.js:76-85` is the record of what a
   * `/items/{id}/move` missing its `space_id` costs, and it costs it in
   * silence.
   *
   * `pickerSpaceId` is "the board this page arranges" (`props.ts`) — the
   * reader's personal board on `/mine`, where a placement never names it, and
   * the board itself on `/spaces/{space}`, where every placement must.
   */
  const placement = useMemo(
    () => minePlacement(props.surface ?? 'mine', page.pickerSpaceId ?? null),
    [props.surface, page.pickerSpaceId]
  );

  // `$grouping->isSection()`, read once — declared up here, ahead of every
  // other call that reads it (`useMineLanes()`'s own `groupingKey`
  // translation included), so N8/N9/N10's fix all lean on the ONE boolean
  // rather than each repeating `page.grouping.key === 'section'` inline.
  const isSectionGrouping = page.grouping.key === 'section';

  const [boardNode, setBoardNode] = useState<HTMLElement | null>(null);

  // See this file's own top docblock: `MineBoardView` draws the node, this
  // file only has to find it once painted.
  useEffect(() => {
    setBoardNode(document.getElementById('tasks-board'));
  }, []);

  useEffect(() => {
    window.addEventListener('resize', placeOpenColumnMenus);
    window.addEventListener('scroll', placeOpenColumnMenus, true);

    return () => {
      window.removeEventListener('resize', placeOpenColumnMenus);
      window.removeEventListener('scroll', placeOpenColumnMenus, true);
    };
  }, []);

  // ⚠️ THE VIEW-TOOL SLOT — N12/L22's fix, contract §3. `Toolbar` (batch D)
  // and this component are SIBLINGS under `Mine.tsx`, neither wrapping the
  // other, and this file owns `useMineCardDetails`'s state because that
  // state is what writes `data-details` on the board scope — so it cannot
  // reach the slot through a prop `Mine.tsx` would have to thread between
  // two components that do not know about each other. `Toolbar.tsx`'s own
  // `<div data-mine-view-tool-slot>` renders UNCONDITIONALLY, before either
  // portal below is ever queued to fill it (that file's own docblock: "a
  // portal target that only existed when `viewTool` was already non-empty
  // would be a node found AFTER the very portal that was going to fill
  // it") — so the identical once-on-mount read `boardNode` above uses is
  // safe here too: `Toolbar` and this component commit in the SAME React
  // pass, so the slot exists by the time this file's own mount effect runs.
  const [viewToolSlot, setViewToolSlot] = useState<Element | null>(null);

  useEffect(() => {
    setViewToolSlot(document.querySelector('[data-mine-view-tool-slot]'));
  }, []);

  // R5 — see `closeOutsideColumnMenus`'s own top comment, above this
  // component, for the full reasoning. `pointerdown`, matching every other
  // document-level listener this page already arms (`cardDrag.ts`/
  // `columnDrag.ts`/`sectionDrag.ts`/`rowDrag.ts` all arm on the same
  // event) — bubble phase, unconditional for the life of this component,
  // since the `⋯` trigger itself is drawn unconditionally too
  // (`MineBoardColumn.tsx`'s own top docblock on why the gate stays off
  // the trigger). A query that finds nothing open is a cheap no-op; there
  // is no state here to gate the listener's own lifetime on.
  useEffect(() => {
    function onDocumentPointerDown(event: PointerEvent): void {
      closeOutsideColumnMenus(event.target);
    }

    document.addEventListener('pointerdown', onDocumentPointerDown);

    return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
  }, []);

  // Whether this reader is pointing with a finger — `ListHost.tsx`'s own
  // identical, once-on-mount read; see that file's `coarsePointer` docblock.
  const [coarsePointer] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  );

  // The board's own due-label module, loaded the same way `ListHost.tsx`
  // awaits it — `web/app/schedule/load.ts`'s `loadDueLabel()`, never read
  // directly either way.
  const [dueWords, setDueWords] = useState<DueLabel | undefined>(() => dueLabel());

  useEffect(() => {
    let cancelled = false;

    void loadDueLabel().then(() => {
      if (!cancelled) setDueWords(dueLabel());
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const displayField = useMineFieldDisplay(page.readerNow);

  const today = new Date(`${page.readerNow.slice(0, 10)}T00:00:00`);

  function translateDue(key: string): string {
    return t(key);
  }

  // ── Every row this response carries, by id — `ListHost.tsx:734-737`'s own
  // shape. Board cards are never folded (unlike the list, every sub-task
  // assigned to the reader still draws its own card — `MineBoardProps.tasks`'s
  // own docblock), so there is no child map to add beside it.
  const rowsById = new Map<number, MineTaskRow>();

  for (const row of page.tasks) rowsById.set(row.id, row);
  for (const row of page.assignedGroup.tasks) rowsById.set(row.id, row);

  /** `ListHost.tsx`'s own `redraw()`, verbatim: `router.visit`, never `router.reload()` — see that file's own docblock on the difference. */
  function redraw(quiet = false): void {
    const only = page.fetchMoreOnly;

    router.visit(window.location.href, {
      ...(only.length > 0 ? { only } : {}),
      ...(quiet ? { showProgress: false } : {}),
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });
  }

  // ── Optimistic state a drop settles before the server confirms it — see
  // this file's own top docblock on why each exists and when it clears.
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<number>>(() => new Set());

  /**
   * ⚠️ IS THERE A CARD DELETE STILL SITTING IN THE OUTBOX? — round 6's fix
   * round, and the whole of what it claims to fix.
   *
   * `deletedIds` above is BOARD-ONLY: `ListHost.tsx` has no such set, so
   * "parity with the list" — the reason the `tasks:task-completed` listener
   * below started redrawing at all — says nothing about this case. A QUEUED
   * (offline) delete is recorded in `deletedIds` and deliberately asks the
   * server NOTHING (`if (queued) … else redraw(true)` below), because there is
   * no server to reconcile against; the card must stay gone until the outbox
   * actually drains. But ANY redraw clears `deletedIds` — `fetch.redrawToken`
   * flips when the response lands and the render-phase reset above empties all
   * three overlays — so a completion redraw fired in that window brings the
   * deleted card back onto the board with its delete still queued.
   *
   * ⚠️ THIS FLAG IS NOT THE FIX FOR THAT HOLE, AND IT IS NOT PRETENDING TO BE.
   * `restored`, `useMineLive`'s re-ask and the created-card placement redraw
   * all open the identical window, and every one of them is out of this
   * round's reach. What this closes is the ONE path this round widened: a
   * checkbox tick, the commonest press on the board, must not be the thing
   * that resurrects a card the reader deleted. The wider hole — that
   * `deletedIds` is cleared by a token flip that cannot tell a settled delete
   * from a queued one — belongs to whoever next owns `deletedIds`.
   *
   * A ref rather than state: nothing renders from it, and the two listeners
   * that read and write it are re-bound every render anyway.
   */
  const offlineDeletePending = useRef(false);
  const [cardPlan, setCardPlan] = useState<MineRowPlan | null>(null);
  const [doneOverrides, setDoneOverrides] = useState<ReadonlyMap<number, boolean>>(() => new Map());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<number>>(() => new Set());

  /**
   * ⚠️ `fetch.redrawToken`, NEVER `page` — G1's fix, and the whole of it.
   * This compared `page`'s own reference, which was exactly right while
   * `page` WAS the Inertia prop: a new object meant a new response had
   * re-cut the list, which is what the three clears below are for.
   * `useMineFetchMore`'s fold broke that equivalence — an APPEND builds a new
   * page object too, so pressing "Load more" read as "a genuine redraw
   * landed" and wiped every optimistic mark on screen.
   *
   * The card delete is the sharp end: `tasks:task-deleted` below records a
   * QUEUED (offline) delete in `deletedIds` and deliberately does NOT redraw
   * (`if (!queued) redraw(true)`), because there is no server to reconcile
   * against yet. Clearing that set on an append brought the card back with
   * its delete still sitting in the outbox. `doneOverrides` un-struck an
   * optimistically completed card the same way, and `cardPlan` threw a
   * dragged card back into its old lane.
   *
   * `redrawToken`'s own contract — "a value whose REFERENCE changes when, and
   * only when, a response this hook did NOT ask for has landed" — is the
   * promise `useMineLanes.ts:155-170` already asks its callers to make in as
   * many words ("the caller's OWN promise, not an assumption this file
   * makes"). It is compared, never read.
   */
  const [lastToken, setLastToken] = useState<object>(fetch.redrawToken);

  if (lastToken !== fetch.redrawToken) {
    // A real redraw landed — clear every optimistic mark rather than let it
    // outlive the response that was going to settle it. Set during render
    // (not an effect) so the SAME commit that shows the fresh page also
    // drops the stale overlay — React's own documented "adjusting state
    // when a prop changes" pattern, avoiding an extra render.
    setLastToken(fetch.redrawToken);
    setDeletedIds(new Set());
    setCardPlan(null);
    setDoneOverrides(new Map());
  }

  useEffect(() => whenOutboxSettles(() => {
    setPendingIds((was) => (was.size === 0 ? was : new Set()));
    // The queue is empty: every queued delete has reached the server, so the
    // redraw below is now the thing that settles them rather than the thing
    // that undoes them. See `offlineDeletePending`'s own docblock.
    offlineDeletePending.current = false;
    // A reload can paint before its persisted queue replays. Deleted cards
    // have no pending DOM marker for the legacy refresher to discover.
    redraw(true);
  }), []);

  function markCardPending(taskId: number): void {
    setPendingIds((was) => {
      if (was.has(taskId)) return was;

      const next = new Set(was);

      next.add(taskId);

      return next;
    });
  }

  // ── Reused, unchanged — contract §4.2's own list. Every one of these is
  // an existing stage-2 hook this batch does not own and does not edit.
  //
  // ⚠️ `useMineRowEdit` IS NOT CALLED HERE, UNLIKE THE ORIGINAL DRAFT OF THIS
  // FILE — reconciled against the real `MineCardProps`, which has no
  // `editing` slot at all (this file's own top docblock). Nothing on the
  // board today can reach an inline write through the card face; keeping the
  // hook wired for props no component reads would be dead weight presented
  // as working integration, which is worse than not wiring it and saying so.
  const sections = useMineSections({ spaceId: page.pickerSpaceId ?? 0, onNeedsRedraw: () => redraw() });
  const [composerSlot, setComposerSlot] = useState<{ groupKey: string; beforeId: number | null; afterId: number | null } | null>(null);
  const [placingCreatedCard, setPlacingCreatedCard] = useState(false);
  const create = useMineTaskCreate({
    spaceId: page.pickerSpaceId ?? 0,
    // A board's "Add task" always names a SECTION column directly — there is
    // no derived-bucket composer (contract §3.2: only a `[data-tasks-dropzone]`
    // column draws the `+`/foot at all), so the group key IS the section id
    // already, `''` meaning unsectioned.
    sectionIdOf: (groupKey) => (groupKey === '' ? null : groupKey),
    queueOffline: composerSlot === null,
    onCreated: (task) => {
      const slot = composerSlot?.groupKey === task.groupKey ? composerSlot : null;
      if (task.taskId === null || slot === null) { redraw(); return; }
      const { beforeId, afterId } = slot;
      const ids = columns.find(entry => entry.hideKey === task.groupKey)?.cardIds ?? [];
      const index = beforeId === null ? -1 : ids.indexOf(beforeId);
      if (beforeId === null ? afterId === null || !ids.includes(afterId) : index < 0) { redraw(); return; }
      setPlacingCreatedCard(true);
      // The freshly created card's own placement, through the same endpoint
      // the drag uses — `placement` above, so the two can never address
      // different tables. On `/mine` that is `mine_links` and carries no
      // `space_id` (see `cardDrag.ts`'s own top docblock on why); on a board it
      // is `/items/{id}/move` and carries the board.
      //
      // ⚠️ AND THROUGH THE DRAG'S OWN SEND, OFFLINE QUEUE INCLUDED — a bare
      // `post()` here went out or failed, where the same move dragged would
      // have been held for the outbox.
      void postMineCardMove(placement, task.taskId, task.groupKey, {
        before_id: beforeId === null ? null : String(beforeId),
        after_id: beforeId === null ? String(afterId) : index === 0 ? null : String(ids[index - 1]),
      }).then(result => {
        if (result.kind === 'refused') flash(result.error || t('save_failed'), 'danger');
        setPlacingCreatedCard(false);
        redraw();
      });
    },
  });
  function openColumnComposer(groupKey: string): void {
    if (placingCreatedCard || create.draft?.busy) return;
    setComposerSlot(null);
    create.openComposer(groupKey);
  }
  const rowMenu = useMineRowMenu(() => redraw());

  useMineLive({ reask: () => redraw() });

  useEffect(() => {
    function deleted(event: Event): void {
      const { id, queued, mode } = (event as CustomEvent<{ id: number; queued: boolean; mode?: string }>).detail;
      if (!Number.isInteger(id) || id <= 0) return;
      event.preventDefault();
      const removed = [id];
      if (mode !== 'promote') {
        for (const row of rowsById.values()) {
          if (row.deletionAncestorIds?.includes(id)) removed.push(row.id);
        }
      }
      setDeletedIds(was => new Set([...was, ...removed]));
      // The server decides which descendants disappear or are promoted,
      // and fills paginated lanes. Reconcile props without replacing the
      // document, resetting scroll, or showing navigation progress.
      if (queued) offlineDeletePending.current = true;
      else redraw(true);
    }
    function restored(event: Event): void {
      event.preventDefault();
      redraw(true);
    }
    document.addEventListener('tasks:task-deleted', deleted);
    document.addEventListener('tasks:task-restored', restored);
    return () => {
      document.removeEventListener('tasks:task-deleted', deleted);
      document.removeEventListener('tasks:task-restored', restored);
    };
  });


  const baseColumns = buildMineBoardColumns(page, chrome, t);
  const withCardPlan = applyMineCardPlan(baseColumns, cardPlan);

  const lanes = useMineLanes({
    pickerSpaceId: page.pickerSpaceId,
    // `board-lanes.js:130-136`'s own translation, done by the hook itself —
    // hand it the RAW key, `''` for section grouping, never `'section'`.
    groupingKey: isSectionGrouping ? '' : page.grouping.key,
    hiddenLanes: page.hiddenLanes,
    lanes: laneRefsOf(withCardPlan),
    // N19's fix, corrected by G1 — `fetch.redrawToken` is exactly the
    // identity `lastToken !== fetch.redrawToken` above already uses to clear
    // `cardPlan`/`doneOverrides` on a genuine redraw; handing the SAME
    // reference to `useMineLanes` is what lets it clear its own
    // `pendingOrder` on the identical event, never read, only compared. See
    // `UseMineLanesOptions.redrawToken`'s own docblock — and this file's own
    // note above on why `page` stopped being able to answer that question the
    // moment an append could build a new one.
    redrawToken: fetch.redrawToken,
  });

  // `useMineLanes().orderLanes()` — the pending Move left/right, applied the
  // same two-step way `ListHost.tsx` already applies
  // `useMineSections().orderGroups()`: built once per render, read by the
  // view AND by whatever the drag reports against.
  const columns = lanes.orderLanes(withCardPlan);

  const detailChoices = detailFieldChoices(chrome.details.choices, page.fields);
  const detailKeys = detailChoices.map(choice => choice.key);
  const cardDetails = useMineCardDetails({
    cardDetailChoices: detailKeys,
    cardDetails: expandFieldDetails(page.cardDetails, detailKeys),
    canSetDefault: page.canSetDefault,
    everyone: chrome.details.everyone,
  });

  // ⚠️ `isManualOrder` — `board-dnd.js:176-183`'s own guard: "a drop writes
  // an order that is meaningless under any other order... the card would be
  // given a place nobody can see and would jump elsewhere on the next
  // load." `TaskSort::isManual()`'s own body is `$this->sorts === []`
  // (`TaskSort.php:698-701`) — not a `key === 'manual'` string check — so
  // this reads the identical fact off the wire's own `sort.sorts` array.
  const isManualOrder = page.sort.sorts.length === 0;

  // ⚠️ `mayMoveColumns` — board.blade.php:66-69's own `$canEdit &&
  // $grouping->isSection() && !(isset($filters) && $filters->narrows())`,
  // gating whether COLUMNS may be reordered: the grip, the Move menu group,
  // and (below) whether `columnDrag.ts`'s own engine is armed at all.
  // N8's fix — the FIRST draft of this file read `page.canEdit === true`
  // alone. The `isSection` half was already masked downstream
  // (`MineBoardColumn.tsx`'s own `columnMoves` re-ANDs it), but the
  // `narrows` half was LIVE: with a filter or a search on, the board kept
  // its grips and its Move group where Blade removes both —
  // `board.blade.php:52-63`'s own stated cost, "the emptied-looking column
  // they drop it beside may be the fullest one on the board."
  const mayMoveColumns = page.canEdit && isSectionGrouping && !mineFiltersNarrow(page.filters);

  // ⚠️ `mayDragCards` — board.blade.php:33's own `$mayDrag = (!isset($sort)
  // || $sort->isManual()) && $grouping->isSection()`, gating the CARD
  // engine's arming and (with `$canEdit`) `data-menu-offers`'s own `place`
  // token. N9/N10's fix, and a DELIBERATELY DIFFERENT formula from
  // `mayMoveColumns` above, not a reuse of it: `$mayDrag` carries no
  // `narrows()` term at all — a filter hides cards inside a column, it does
  // not stop one being dropped into it, so a narrowed-but-still-sectioned
  // board keeps card dragging even while its COLUMN grips are gone. Using
  // `mayMoveColumns` here (the FIRST draft's `isManualOrder && mayMoveColumns`)
  // both under- and over-shot: it dropped the `isSection` half entirely — a
  // card in a `?group=` bucket became draggable with nowhere to drop
  // (N10) — and, once N8 added `narrows`, would have ALSO stopped card
  // dragging under a filter that Blade never stops it under.
  const mayDragCards = isManualOrder && isSectionGrouping;

  useEffect(() => {
    if (!mayDragCards || !page.canEdit) return;
    const openBeside = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const card = target.closest('[data-task-row][data-task-id]');
      const column = card?.closest('[data-tasks-dropzone]')?.closest('[data-mine-board-column]');
      if (!card || !column) return;
      const groupKey = column.getAttribute('data-lane-key') ?? '';
      const ids = columns.find(entry => entry.hideKey === groupKey)?.cardIds ?? [];
      const index = ids.indexOf(Number(card.getAttribute('data-task-id')));
      if (index < 0) return;
      event.preventDefault();
      if (placingCreatedCard || create.draft?.busy) return;
      const before = (event as CustomEvent<{ before: boolean }>).detail.before;
      setComposerSlot({ groupKey, beforeId: ids[index + (before ? 0 : 1)] ?? null, afterId: before ? ids[index - 1] ?? null : ids[index] });
      create.openComposer(groupKey);
    };
    document.addEventListener('tasks:compose-beside', openBeside);
    return () => document.removeEventListener('tasks:compose-beside', openBeside);
  }, [columns, mayDragCards, page.canEdit, create.openComposer, create.draft?.busy, placingCreatedCard]);


  // ── Arm both engines against the real `#tasks-board` node — kept fresh
  // every render (each call is a cheap, internally-guarded no-op past the
  // first successful arm; see `cardDrag.ts`/`columnDrag.ts`'s own docblocks
  // on why re-arming with FRESH handlers is exactly what a re-render needs).
  useEffect(() => {
    if (boardNode === null) return;

    const spaceId = page.pickerSpaceId ?? 0;

    if (mayDragCards) {
      void armMineCardDrag(boardNode, {
        placement,
        onCardMoved: (drop: MineCardDrop) => {
          setCardPlan((was) => applyMineCardDrop(baseColumns, was, drop));
        },
        onCardQueued: (taskId: number) => markCardPending(taskId),
        onCardCompleted: (taskId: number, completed: boolean) => {
          setDoneOverrides((was) => {
            const next = new Map(was);

            next.set(taskId, completed);

            return next;
          });
        },
      });
    }

    // `board-columns.js:83-91`'s own registration guard is `TASKS_CAN_ARRANGE`
    // alone (this reader's edit right on the board, always true on `/mine`)
    // — it does not read `TASKS_MANUAL_ORDER`/`isSection` at all, because
    // `?sort=` orders cards inside a column, never the columns themselves.
    // Gated on `mayMoveColumns` here anyway rather than `page.canEdit` alone:
    // the two are equivalent in what a reader can ever DO (the grip/head
    // markers `MineBoardColumn.tsx` needs to start a drag are themselves
    // gated on `mayMoveColumns`, so an engine armed without it could never
    // find a handle regardless), and arming stays idempotent and cheap once
    // conditions turn favourable on a later render (the `ARMED` `WeakSet`
    // in `columnDrag.ts`), so nothing is lost by waiting for the same
    // boolean the visible handle already waits for.
    if (mayMoveColumns) {
      void armMineColumnDrag(boardNode, spaceId);
    }
  });

  function resolveDue(row: MineTaskRow): MineCardDue | null {
    if (row.dueDate === undefined) return null;

    const said = dueWords !== undefined ? dueWords.label(row.dueDate, translateDue, today) : '';

    // ⚠️ `dueDateDisplay` FOR THE TOOLTIP, `dueDate` ONLY AS A FALLBACK. The
    // chip says a weekday; the title says the date, which is the whole reason
    // it exists (`card.blade.php:330-332`). This used to pass `row.dueDate`,
    // so a chip reading "Tomorrow" offered `2026-09-11` where Blade offers
    // `11/09/2026` — measured on both hosts. The server formats it
    // (`TaskWireRow`, board rows only); the `??` is a safety net for a response
    // that predates the field, never a second format written here.
    return { text: said !== '' ? said : row.dueDate, title: row.dueDateDisplay ?? row.dueDate, overdue: row.overdue === true };
  }

  /**
   * `Space::contextLabel(Auth::id())`, called for EVERY card
   * (`board.blade.php:88-95`) — N11's fix, and the reader's own board is
   * NOT the early-exit the first draft of this file made it: Blade's own
   * comment says why in as many words, *"a board where some cards are
   * labelled and some are not reads as 'these came from somewhere, those
   * came from nowhere', and the eye has to learn the rule before it can
   * trust either."*
   *
   * ⚠️ NOT RE-IMPLEMENTED IN TYPESCRIPT — `L20`'s own instruction. This page
   * ships no `contextLabel()` string per row (`MineWire.php`'s own docblock
   * on `completeSpaces()`, read before writing this: shipping ONE baked
   * string here would be right for this screen and wrong for `list-row
   * .blade.php`'s different rule for the identical board, which is what
   * that class refused to guess on a future reader's behalf). What IS on
   * the wire is everything `contextLabel()` itself is built from:
   * `page.spaces`'s own `personal` flag (`Space::isPersonal()`, true only
   * for a board this reader could not see if it were somebody else's —
   * `MineSpaceListItem.personal`'s own docblock) and each entry's raw
   * `name`. `t('personal_task')` is the identical `js`-group key
   * `Space::contextLabel()` calls `__()` with server-side.
   *
   * ⚠️ `board.blade.php`'s OWN `isset($editableSpaceIds)` GATE IS
   * UNCONDITIONALLY TRUE HERE, not re-checked. `page.editableSpaceIds` is a
   * required array on every `/mine` response (`MyTasksController.php:832`'s
   * own "their own board, always" — My tasks is the ONE screen that always
   * spans boards), so the PHP `isset()` this mirrors can never be false on
   * this page; a `.length > 0` check here would test the wrong thing
   * (`isset()` asks whether the variable exists, not whether it is
   * non-empty).
   */
  /**
   * What a card says it came from — `Space::contextLabel($adminId)`'s own
   * answer, READ OFF THE WIRE.
   *
   * ⚠️ IT IS NOT REBUILT HERE, AND IT WAS ONCE. This function used to find the
   * row's space in `page.spaces` and return `space.personal === true ?
   * t('personal_task') : space.name` — a second implementation of a rule
   * `board.blade.php:88-95` says belongs to the model and nowhere else ("the
   * reader's own board says 'Personal task' here, on a chip, in a Home row and
   * in the drawer, and the model is the one place that decides it"). It was
   * written before `MineWire::rowFor()` shipped the resolved label, and kept
   * running after, so the wire's own answer went unread.
   *
   * ⚠️ AND THE REBUILD WAS NOT MERELY REDUNDANT. It answered `null` for any row
   * whose space is absent from the `spaces` dictionary — a card from a board
   * this response did not happen to describe simply lost its label — where the
   * wire's value is resolved per row and cannot go missing.
   */
  function contextLabelFor(row: MineTaskRow): string | null {
    // On a space's own board its name is the page title; only a task placed
    // here from another space names its home.
    return props.surface === 'board' && row.spaceId === page.pickerSpaceId ? null : (row.context ?? null);
  }

  function buildCard(row: MineTaskRow): MineCardTask {
    const blocked = dictGet(page.blocked, row.id) ?? 0;
    const boardCount = row.boardCount ?? 1;
    const done = doneOverrides.has(row.id) ? doneOverrides.get(row.id) === true : row.done === true;
    const kind = (row.kind ?? 'task') as TaskKind;

    const fields: MineCardFieldShape[] = [];

    for (const definition of page.fields) {
      const perTask = dictGet(page.fieldValues, row.id);
      const raw = perTask !== undefined ? perTask[String(definition.id)] : undefined;

      if (raw === undefined || raw === '') continue;

      const colours = dictGet(page.colourMap, definition.id);
      const color = colours?.colors[raw] ?? null;

      const { text } = displayField(definition.type, raw, colours?.colors);

      // `name` — N17's fix: the chip's TOOLTIP is the field's own name
      // (`card.blade.php:258`), a different string from `text` (the
      // ANSWER, what the chip displays). `MineCardFieldShape` (`MineCard
      // .tsx`'s own local extension of `MineFieldCellShape`, added this
      // round for exactly this) is what accepts it.
      fields.push({ key: `field.${definition.id}`, text, color, name: definition.name });
    }

    const person = row.assignedTo === undefined ? undefined : dictGet(page.people, row.assignedTo);

    const approval: MineCardApproval | null =
      kind === 'approval' && row.approvalStatus !== undefined ? { status: row.approvalStatus, label: t(`approval_${row.approvalStatus}`) } : null;

    return {
      id: row.id,
      title: row.title,
      kind,
      kindLabel: kind === 'milestone' ? t('type_milestone') : kind === 'approval' ? t('type_approval') : null,
      done,
      canEdit: row.canEdit === true,
      priority: row.priority ?? 'medium',
      rank: row.rank ?? '',
      dueValue: row.dueDate ?? '',
      due: resolveDue(row),
      assignee: person === undefined ? null : { name: person.name, avatar: { initials: person.initials, avatar: person.avatarUrl ?? null } },
      labels: (row.labelIds ?? []).map((id) => page.labels.find((label) => label.id === id)).filter((label): label is (typeof page.labels)[number] => label !== undefined).map((label) => ({ id: label.id, name: label.name, color: label.color })),
      fields,
      // `$ownsFieldPalette` — `card.blade.php:249-251`: `!isset($pickerSpaceId)
      // || (int) $task->space_id === (int) $pickerSpaceId`. `pickerSpaceId`
      // is never absent on this page, so this reduces to the second half.
      fieldsOwned: page.pickerSpaceId === null || row.spaceId === page.pickerSpaceId,
      approval,
      repeats: page.repeats.includes(row.id),
      blockedCount: blocked,
      blockedTooltip: tChoice('blocked_flag', blocked),
      subtasksCount: row.subtasksCount ?? 0,
      completedSubtasksCount: row.completedSubtasksCount ?? 0,
      boardCount,
      sharedTooltip: boardCount > 1 ? tChoice('on_boards', boardCount) : null,
      context: contextLabelFor(row),
      // ⚠️ THE MARK A QUEUED WRITE LEAVES, AND IT WAS TRACKED AND NEVER DRAWN.
      // `board-dnd.js:283-285` calls `window.TasksOffline.markPending(card)`
      // the moment a move comes back `{queued: true}`, so a reader working
      // offline can see the write has not landed. This file has kept
      // `pendingIds` since the first draft — `cardDrag.ts`'s `onCardQueued` and
      // the queued branch of `tasks:task-completed` both fill it — but
      // `MineCardTask` carried no field for it, so the set was written by two
      // seams and read by none and the card face never changed. `pending` is
      // the same name and type `MineListRow` already ships for the identical
      // `.is-outbox-pending` mark, so one set feeds both with no second
      // convention.
      pending: pendingIds.has(row.id),
      sourceLink: row.sourceLink ?? null,
    };
  }

  /**
   * The completion checkbox — L13's client half. `MineCard.tsx` now draws
   * a real `role="checkbox"` (N15, batch F3's own fix) with a required
   * `onToggleDone(id)` AND `data-complete="{id}"` on the same node (added
   * mid-round, once F3 found this file needed it): this is the write
   * behind both.
   *
   * ⚠️ `toggleComplete()`, NOT A NEW POST — THIS FILE'S OWN FIRST DRAFT
   * TRIED A PLAIN `post()` AND REPORTED THE GAP RATHER THAN SHIPPING IT.
   * `web/complete.ts`/`web/seams.ts`'s `toggleComplete(node, done)` is the
   * door `Home.tsx` already uses for the IDENTICAL problem (a Tier A
   * control that is not a real checkbox), and it is the one place in this
   * product that already carries the blocked-task confirmation, the
   * correct complete/reopen decision, the offline outbox and the refusal
   * that puts the tick back — `card.blade.php:119-124`'s tick posts to a
   * SIXTH endpoint none of `useMineRowEdit`'s five reach, and re-implementing
   * `web/completeToggle.ts`'s own rules a second time here is exactly how a
   * card and a Blade row come to disagree about what ticking a task does.
   * It needs a REAL DOM node carrying `data-complete="{id}"`
   * (`web/completeToggle.ts:331-347`'s own shim reads `node.getAttribute`
   * directly on whatever is passed, never on an ancestor) — `MineCard.tsx`
   * now writes exactly that on its own checkbox `Pressable`, which is what
   * makes this call correct: `document.querySelector('[data-complete="…"]')`
   * finds THAT node, the same door `Home.tsx`'s own `onComplete` opens.
   *
   * ⚠️ `node.getAttribute('aria-checked') !== 'true'` IS THE STATE BEING
   * ASKED FOR — `web/completeToggle.ts`'s own `actionFor(checked)` rule,
   * mirrored exactly as `Home.tsx` does it: a real checkbox is already
   * flipped by the browser before `flip()` reads it; nothing flips a
   * `Pressable`, so the state asked for is the OPPOSITE of what `aria
   * -checked` (written by `MineCard.tsx`'s own `accessibilityState
   * ={{checked: task.done}}`) currently says.
   *
   * ⚠️ `loadComplete()` FIRST, ALWAYS — `web/seams.ts`'s own
   * `toggleComplete()` docblock: "a press that arrives before the fetch
   * settles finds no door and is silently dropped." The module is not on
   * an Inertia document until this fetches it.
   *
   * ⚠️ THE REST — `doneOverrides`, THE ONE FACT THIS SCREEN STILL OWNS —
   * see the effect immediately below. `web/completeToggle.ts` patches ITS OWN
   * idea of the row (a `.tasks-row, .tasks-card, [data-task-row]` DOM
   * node) directly, which is harmless to a Tier A card that draws no
   * `className` for any stylesheet rule to key on, but leaves nothing for
   * REACT'S OWN next render of this card to read — `MineCard.tsx` draws
   * `task.done` from THIS FILE'S `buildCard()`, not from a class the
   * vanilla module wrote. `tasks:task-completed` is what closes that loop.
   */
  function onToggleDone(taskId: number): void {
    const node = document.querySelector(`[data-complete="${taskId}"]`);

    if (node === null) {
      return;
    }

    void loadComplete().then(() => {
      toggleComplete(node, node.getAttribute('aria-checked') !== 'true');
    });
  }

  /**
   * `web/completeToggle.ts` announces a settled (non-queued) write with
   * `tasks:task-completed` rather than patching React's own idea of
   * `task.done` — `Home.tsx`'s own docblock states the reason once for the
   * whole product: "A React screen owns its DOM and overwrites all of it on
   * its next render, so it needs the FACT rather than the patch." This
   * effect is that listener, scoped to what the BOARD actually needs.
   *
   * ⚠️ THE OVERLAY AND THE REDRAW, TOGETHER, FOR EVERY SETTLED WRITE — like
   * `ListHost.tsx:1052-1065` — REVISED FROM AN EARLIER DRAFT that only
   * redrew when `detail.repeats` was set, reasoning that "a completed card
   * never leaves the board or reflows past it." That reasoning does not
   * survive `filters.hideDone` (`:252` above): with it on, ticking a card
   * left it sitting struck through in its column forever, in a view whose
   * whole claim is that it does not show completed work, because nothing
   * ever asked the server for the redraw that would have dropped it. A sort
   * or grouping keyed off completion has the identical gap. `doneOverrides`
   * is still what stops the card flashing back to unchecked for the instant
   * between the tick and the response; the redraw is what actually settles
   * where — or whether — the card belongs once that response lands, exactly
   * as it does for the list. So this now redraws on every settled write,
   * repeating or not, rather than singling one out.
   *
   * ⚠️ AND THE REDRAW COSTS THE READER THEIR FETCHED PAGES, WHICH IS THE
   * REDRAW CONTRACT AND NOT A DEFECT THIS LISTENER INTRODUCES.
   * `useMineFetchMore.ts` drops `accumulated` for any response it did not
   * itself ask for (`ours = accumulated.anchor === page.tasks`), so a reader
   * who pressed "Load more" three times is cut back to page 1 by this
   * redraw — exactly as they already are by `tasks:task-deleted`, by
   * `useMineLive`'s re-ask and by every other `redraw()` on this screen, and
   * exactly as `ListHost.tsx` cuts them back on the identical tick. That
   * file's own header states it as the rule rather than the bug: *"a redraw
   * REPLACES what this file has accumulated … the server has just re-cut
   * page 1 and every page this reader had collected past it was cut from an
   * order that no longer holds."* Making the call quiet (below) does not
   * change it either way: `showProgress` is a presentation option and the
   * fold keys on the row array's identity. Left as it stands, and named
   * rather than quietly inherited.
   *
   * ⚠️ NOT FOR A QUEUED WRITE — `Home.tsx`'s own identical guard, and
   * UNCHANGED FROM BEFORE THIS REVISION. Offline, nothing reached the
   * server; the optimistic mark this listener would otherwise apply
   * (`doneOverrides`) is exactly what `web/completeToggle.ts` already wrote
   * onto the real node, and `markCardPending` below is `cardDrag.ts`'s own
   * `onCardQueued` seam, reused for the identical reason. Deliberately
   * narrower than `ListHost.tsx`'s own `completed()`, which sets its overlay
   * even on a queued write: this file's own suite
   * (`BoardHost.test.tsx`, "never marks doneOverrides for a QUEUED event")
   * already pins the reason a re-render triggered by `markCardPending` must
   * not also carry a stale `done: false` for this id — untouched here to
   * keep it that way, since nothing about THIS defect (the missing redraw)
   * bears on the queued branch at all.
   *
   * ⚠️ `event.preventDefault()` ON EVERY SETTLED WRITE, NOT ONLY A REPEATING
   * ONE — `web/completeToggle.ts`'s own fallback for "a successor exists and
   * only the server can draw it" is `window.location.reload()` (via
   * `TasksViewRefresh`, if loaded), and that fallback alone reads whether the
   * event was cancelled. Calling it unconditionally for a settled write, the
   * same as `ListHost.tsx`'s own `completed()`, keeps the two listeners one
   * rule instead of two: this file's own promise to ask for the page again
   * itself, in place — `redraw()` — never a full reload, whether or not this
   * particular write happens to spawn a successor.
   *
   * ⚠️ SCOPED BY ID, NOT BY GLOBAL EFFECT — `detail.id` is compared against
   * every currently-known task id (`rowsById`) before this touches
   * `doneOverrides`, so a `tasks:task-completed` for a row this board did
   * not draw (a sub-task inside the drawer, ticked from there) is read and
   * ignored rather than silently creating an override for an id nothing on
   * screen owns.
   */
  useEffect(() => {
    function onCompleted(event: Event): void {
      const detail = (event as CustomEvent<{ queued?: boolean; id?: string; done?: boolean; repeats?: boolean }>).detail;
      const taskId = detail?.id === undefined ? Number.NaN : Number(detail.id);

      if (!Number.isFinite(taskId) || !rowsById.has(taskId)) {
        return;
      }

      if (detail?.queued === true) {
        // Matches `cardDrag.ts`'s own `onCardQueued` seam — `pendingIds`/
        // `markCardPending` are this file's OWN local state (see this
        // file's own top docblock); nothing on the card face reads it YET
        // (`MineCardTask` carries no `pending` field — the identical gap
        // `cardDrag.ts`'s own `onCardQueued` caller already lives with),
        // but marking it here keeps this write consistent with every other
        // one on the board rather than being the one write that forgets to.
        markCardPending(taskId);

        return;
      }

      event.preventDefault();

      setDoneOverrides((was) => {
        const overlay = new Map(was);

        overlay.set(taskId, detail?.done === true);

        return overlay;
      });

      // ⚠️ QUIET — `redraw(true)`, NOT `redraw()`, AND THE LIST CANNOT SETTLE
      // THIS ONE. `ListHost.tsx`'s own `redraw()` takes no argument at all
      // (`ListHost.tsx:648`), so "parity with the list" has no opinion on
      // loudness; this board's own `redraw(quiet)` does, and the two sibling
      // listeners in the SAME family — `tasks:task-deleted` and
      // `tasks:task-restored`, both document events raised by a write this
      // reader just made — both pass `true`, for the reason spelled out at
      // the delete: *"Reconcile props without replacing the document,
      // resetting scroll, or showing navigation progress."* A tick is that
      // same kind of press, and the loud call put Inertia's progress bar
      // across the top of the page on every checkbox on the board.
      //
      // (Not every other redraw here is quiet — `useMineLive`'s re-ask and
      // the created-card placement are loud. The rule this follows is the
      // one the two `document`-event listeners keep, not a property of the
      // whole file.)
      //
      // ⚠️ AND NOT AT ALL WHILE A CARD DELETE IS STILL IN THE OUTBOX — see
      // `offlineDeletePending`'s own docblock above for why a redraw in that
      // window brings a deleted card back. `whenOutboxSettles` redraws the
      // moment the queue empties, so what is given up here is bounded and
      // self-healing: under `filters.hideDone` the ticked card sits struck
      // through until the outbox drains, instead of a card the reader
      // deleted reappearing. A queued completion never reaches this line at
      // all (the `queued` branch returns above).
      if (!offlineDeletePending.current) redraw(true);
    }

    document.addEventListener('tasks:task-completed', onCompleted);

    return () => {
      document.removeEventListener('tasks:task-completed', onCompleted);
    };
    // ⚠️ NO DEPENDENCY ARRAY — re-bound every render, on purpose, the SAME
    // discipline the drag-arming effect above already keeps. `rowsById` is
    // a brand-new `Map` every render (built fresh from `page.tasks`/
    // `page.assignedGroup.tasks` at the top of this function) and `redraw`
    // closes over THIS render's own `page`; a `[]` array would freeze this
    // listener on the FIRST render's copies of both forever, so a card
    // completed after any later redraw would be checked against a stale
    // `rowsById` and would `redraw()` using a `page.fetchMoreOnly` list that
    // may no longer be current. The add/remove pair below is cheap; a stale
    // closure here is not.
  });

  function renderSourceLink(url: string): React.ReactNode {
    return (
      <a className="tasks-source-link" href={url} target="_blank" rel="noopener noreferrer" title={url} aria-label={t('source_open')} data-source-link>
        <i className="fas fa-link" aria-hidden="true" />
      </a>
    );
  }

  const cardVocabulary: MineCardVocabulary = {
    markComplete: t('mark_complete'),
    markIncomplete: t('mark_incomplete'),
    rowMenu: t('row_menu'),
    priorityUrgent: t('priority_urgent'),
    repeats: t('repeat'),
    subtasks: t('subtasks'),
    sourceOpen: t('source_open'),
    // `app.js.open_subtasks_tick` — `MineCard` appends it to the checkbox's
    // own accessibility label; see `MineCard.tsx`'s own `openSubtasksWords`.
    openSubtasks: (count) => tChoice('open_subtasks_tick', count),
  };

  const wip: MineWipWords = {
    over: (count, limit) => tChoice('wip_over', count, { limit }),
    within: (count, limit) => tChoice('wip_within', count, { limit }),
  };

  const viewColumns = mineBoardViewColumns(columns, {
    card: (id) => {
      const row = deletedIds.has(id) ? undefined : rowsById.get(id);
      return row === undefined ? undefined : buildCard(row);
    },
    isHidden: (hideKey) => lanes.isHidden(hideKey),
    canHideAnother: lanes.canHideAnother,
    wip,
  });

  const assigned = mineBoardAssigned(isSectionGrouping, page.assignedSummary.label, page.assignedGroup.tasks.filter(row => !deletedIds.has(row.id)).map(buildCard));

  const anyLaneHidden = laneRefsOf(columns).some((ref) => lanes.isHidden(ref.hideKey));
  const hiddenLaneList: MineBoardDetailsHiddenLane[] = laneRefsOf(baseColumns)
    .filter((ref) => lanes.isHidden(ref.hideKey))
    .map((ref) => ({ hideKey: ref.hideKey, name: baseColumns.find((c) => c.shape.hideKey === ref.hideKey)?.shape.name ?? ref.hideKey }));

  /**
   * ⚠️ NO `nameToSave()` HERE ANY MORE — R1, stage 3's second fix round.
   * `board-rename.js:38-47`'s local refusal (empty box, or unchanged from
   * the last save) already ran, once, inside `MineBoardColumn`'s own
   * `commitRename()` before `onRenameCommit` is ever called — see that
   * file's own top docblock on `committed`, the ONE place that rule now
   * lives. Re-running it HERE, against `column.name` — the PROP, which this
   * file never updates after a successful rename because
   * `useMineSections.renameSection()` only posts and reports `{ok}`
   * (that hook's own docblock: "propagating the new name … is the
   * caller's job") — used to compare a fresh rename against a STALER
   * "current" than the column itself already holds. Measured: rename
   * "Doing" → "Doing Q" (posts), then back to "Doing" (the ORIGINAL,
   * still-stale prop) → this line saw `name === column.name` and silently
   * dropped the second POST. `ListHost.tsx:1703`'s own `onRenameCommit` for
   * the list is the precedent this now matches: a bare pass to
   * `sections.renameSection`, trusting `MineSectionHead`'s identical local
   * dedup rather than re-deriving a second, drifting copy of it here — the
   * exact trap L10 (stage 3's first fix round) named and this bug is what
   * ignoring it cost.
   */
  function onRenameCommit(column: MineBoardColumnShape, name: string): void {
    if (column.id === null) return;

    void sections.renameSection(column.id, name);
  }

  // The board creates sections in its final column; list menus retain their prompt.
  const tokens = useTokens();
  const [sectionDraft, setSectionDraft] = useState<string | null>(null);
  const [sectionBusy, setSectionBusy] = useState(false);
  const { addHere, close: closeAddHere } = useMineBoardAddHere(page.canEdit && isSectionGrouping);

  function onAddSection(): void { setSectionDraft(''); }

  async function submitSection(name: string): Promise<void> {
    if (sectionBusy) return;
    setSectionBusy(true);
    const orderedSectionIds = page.sections.map((section) => String(section.id));
    try {
      const result = await sections.addSection({ name, anchorSectionId: orderedSectionIds.at(-1) ?? '', before: false, orderedSectionIds });
      if (result.ok) setSectionDraft(null);
    } finally { setSectionBusy(false); }
  }


  // ⚠️ THE BULK BAR IS GONE — L15's fix. `my-tasks.blade.php:419-422` draws
  // `bulk-toggle` only for `$view === 'list' && $canEdit`; the board's own
  // toolbar slot is `board-menu` (this file's `MineBoardDetails`/
  // `MineBoardHint` portal below), never `bulk-toggle`. Mounting
  // `MineBulkBar`/`useMineSelection` here — provisioned "for the day a card
  // gets a tick" — was the CONTRACT's error, not a gap this file was
  // leaving open: Blade never draws a bulk bar on the board at all, under
  // any state, so there was never a real screen for this to be unreachable
  // on the way to. Removed rather than left wired to nothing.
  //
  // ⚠️ AND THE SCHEDULE PANEL IS GONE TOO, FOR THE SAME REASON, SETTLED THE
  // OTHER WAY THE CONTRACT ASKED: read `card.blade.php:333-336`, not
  // guessed. A board's due chip is a plain, non-interactive `<span
  // data-fact="due">` with no `data-schedule-pop` (or any other) route —
  // pressing it opens the card, through the SAME whole-card `Pressable`
  // every other meta chip opens it through (`MineCard.tsx`'s own docblock:
  // "a second 'open' Pressable wrapping everything below the title line").
  // The LIST's own due cell is different (`schedule-cell.js` bound a
  // capture-phase click that opened `SchedulePickerHost`'s panel instead of
  // the native picker — see `Mine.tsx`'s own docblock; that file went in
  // round 6, 2026-09-18, and `DateCellHost.tsx` is the route in now) — but the board has
  // no such binding anywhere in Blade, so `SchedulePickerHost` here had no
  // route in from this screen either, on either the Blade or the React
  // side. `page.schedule` is still received (a required common-chrome
  // field every `/mine` response carries; `BoardHostProps.page` no longer
  // needs to declare it AT ALL, since nothing here reads it) and simply
  // goes unread.
  /**
   * The board's own truncation note — the display cap alone, composed off the
   * rows actually on screen. `ListHost.tsx`'s `truncationNote` has the three
   * states and the reasoning; this is the same rule for the same wire, and
   * the two are written identically on purpose so neither can drift into
   * telling a reader something the other view would not.
   *
   * `t()`, not `tChoice()` — `app.js.tasks_truncated` has no plural branches.
   */
  const boardRowsOnScreen = page.tasks.length + page.assignedGroup.tasks.length;
  const boardTruncationNote = page.hasMore && page.cursor === null
    ? t('tasks_truncated', { count: boardRowsOnScreen })
    : null;

  const board = (
    <>
      <DetailFieldStyles choices={detailKeys} details={cardDetails.wanted().filter((key) => key !== page.grouping.key)} />
      {viewToolSlot !== null &&
        createPortal(
          <>
            {/* ⚠️ ANCHOR WRAPPER — toolbar-popovers plan (`dev-docs/2026-09-
                26-toolbar-popovers.md`), decision A, step 2. The div's own
                `data-picker-anchor` is the coordinator id this component's
                own trigger already carries (`id="tasks-card-details"`,
                `MineBoardDetails.tsx:644`) — `shared/mine.css`'s "anchored
                popovers" block anchors the panel under it, right edge. */}
            <div className="tasks-picker" data-picker-anchor="tasks-card-details">
              <MineBoardDetails
                label={chrome.details.label}
                title={chrome.details.title}
                hiddenLanesCaption={chrome.hiddenLanes}
                closeLabel={t('close_panel')}
                choices={detailChoices}
                isChecked={cardDetails.isChecked}
                onToggle={cardDetails.onToggle}
                isOn={cardDetails.isOn || anyLaneHidden}
                everyone={cardDetails.everyone}
                hiddenLanes={hiddenLaneList}
                onRestoreLane={lanes.onShow}
                icon={icon}
                testID="mine-board-details"
              />
            </div>

            {/* N12 — `boardChrome.hint` is non-null only when all four of
                `board-hint.blade.php:35-44` hold (the view is the board, the
                reader may edit, the order is manual, the grouping is
                section) — this file draws no gate of its own. */}
            {chrome.hint !== null && (
              <MineBoardHint text={chrome.hint.text} show={chrome.hint.show} hide={chrome.hint.hide} icon={icon} testID="mine-board-hint" />
            )}
          </>,
          viewToolSlot
        )}

      {addHere !== null && (
        <MineBoardAddHereMenu at={addHere} label={t('add_task_here')} icon={icon} onAdd={(key) => { openColumnComposer(key); closeAddHere(); }} />
      )}
      <MineBoardView
        empty={mineEmptyState(page, icon)}
        columns={viewColumns}
        assigned={assigned}
        isSectionGrouping={isSectionGrouping}
        groupedBy={page.grouping.key}
        canEdit={page.canEdit}
        mayMoveColumns={mayMoveColumns}
        pointerIsCoarse={coarsePointer}
        details={detailScopeValue(cardDetails.wanted()).split(' ')}
        detailsOther={page.cardDetails.filter((key) => !page.cardDetailChoices.includes(key))}
        // `board.blade.php:353`'s own rule — `MineBoardView` builds the
        // actual `'ranks'`/`'ranks place'` string; this only says whether
        // cards may be manually reordered right now. N9's fix: was
        // `isManualOrder && mayMoveColumns`, which is `$mayMoveColumns`'s
        // OWN `narrows()` term leaking into a fact Blade's `$mayDrag` never
        // carries — under `?group=label` this drew `"ranks place"` where
        // Blade draws `"ranks"`.
        menuOffersPlace={mayDragCards && page.canEdit}
        chrome={chrome}
        descriptionLabel={t('section_description')}
        cardVocabulary={cardVocabulary}
        icon={icon}
        onAddTask={(column) => openColumnComposer(column.hideKey)}
        composerBeforeId={composerSlot?.groupKey === create.draft?.groupKey ? composerSlot?.beforeId : null}
        renderComposer={(column) => create.draft?.groupKey === column.hideKey ? (
          <MineBoardComposer value={create.draft.title} busy={create.draft.busy || placingCreatedCard} focusToken={create.draft.focusToken}
            placeholder={t('new_task')} onChange={create.onChangeTitle} onSubmit={(title) => { if (!placingCreatedCard) create.submit(title); }}
            onClose={create.closeComposer} onPaste={create.onPaste} kind="task" testID="mine-board-composer" />
        ) : null}
        sectionComposer={sectionDraft === null ? null : (
          <MineBoardComposer value={sectionDraft} busy={sectionBusy} placeholder={t('new_section')}
            onChange={setSectionDraft} onSubmit={(name) => { void submitSection(name); }}
            onClose={() => setSectionDraft(null)} kind="section" testID="mine-board-section-composer" />
        )}
        onRenameCommit={onRenameCommit}
        onMenuOpenChange={(_hideKey, open) => {
          if (open) window.setTimeout(placeOpenColumnMenus, 0);
        }}
        // ⚠️ A NO-OP, NOT AN OVERSIGHT. `MineBoardColumnProps.onRenameCancel`
        // is `board-rename.js:38-47`'s own local refusal — an empty box
        // reverting to the section's current name — which is Tier A's own
        // input state to restore, not a fact this container holds anywhere.
        // Nothing here calls `useMineTaskCreate`'s composer: renaming a
        // section and adding a task are unrelated gestures that happen to
        // share this file's own "cancel" vocabulary.
        onRenameCancel={() => undefined}
        onMoveLeft={(column) => lanes.onMoveLeft(column.hideKey)}
        onMoveRight={(column) => lanes.onMoveRight(column.hideKey)}
        onHide={lanes.onHide}
        // Required now, matching `onOpenTask`/`onRowMenu`/`onToggleDone`
        // below (C7's fix) — `MineBoardView` itself still gates the BUTTON
        // on `canEdit && isSectionGrouping` before ever calling this.
        onAddSection={onAddSection}
        onOpenTask={rowMenu.onOpenTask}
        onRowMenu={rowMenu.onRowMenu}
        onToggleDone={onToggleDone}
        renderSourceLink={renderSourceLink}
        testID="mine-board"
      />
      {/*
        * ⚠️ THE BOARD'S TRUNCATION NOTE — NEW, AND THE SECOND HALF OF G3's
        * DISCREPANCY, settled with the user. The board has never drawn a
        * notice of any kind: a reader whose board was cut at
        * `MineWire::DISPLAY_CAP` was simply shown fewer cards and told
        * nothing, where the list has said so since stage 1.
        *
        * Drawn on the DISPLAY CAP alone — `hasMore` with a NULL cursor — for
        * the reason `ListHost.tsx`'s own `truncationNote` docblock sets out
        * at length: with a cursor the control below is the honest answer, and
        * with `hasMore` false nothing is truncated at all. `canFetchMore`
        * requires a cursor, so the two are mutually exclusive by
        * construction rather than by a second condition.
        *
        * ⚠️ HERE, IN THE HOST, NOT IN `resources/js/ui/` — `MineBoardView` is
        * Tier A and `TierAStaysPortableTest` greps its source; this note is a
        * container's sentence, composed with `t()` off the rows actually on
        * screen, and it belongs beside the control it replaces.
        */}
      {boardTruncationNote !== null && (
        <View style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text aria-hidden style={{ fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.faint }}>{icon('fas fa-circle-info')}</Text>
          <Text testID="mine-board-truncated" style={{ fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, color: tokens.muted }}>
            {boardTruncationNote}
          </Text>
        </View>
      )}
      {/*
        * The fetch-more control — `ListHost.tsx`'s own, with the same
        * `t('fetch_more')` verb (stage 5c; `lang/en/app.php`'s own comment
        * beside that key has the full reasoning for why it exists and what it
        * replaced). On a board past `MineWire::PAGE_SIZE` this is the first
        * thing that has ever offered the reader the rest of their cards.
        */}
      {(fetch.canFetchMore || fetch.loading) && (
        <View style={{ padding: 12 }}>
          <Pressable onPress={fetch.fetchMore} disabled={fetch.loading} testID="mine-board-fetch-more"
            style={state => ({ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6.4, paddingVertical: 7.2, paddingHorizontal: 12.8, borderWidth: 1, borderRadius: 9, borderColor: state.hovered && !fetch.loading ? tokens.accent : tokens['line-strong'], backgroundColor: state.hovered && !fetch.loading ? tokens['accent-tint'] : 'transparent', opacity: fetch.loading ? 0.6 : 1 })}>
            <Text aria-hidden style={{ color: tokens.muted }}>{icon(fetch.loading ? 'fas fa-spinner' : 'fas fa-chevron-down')}</Text>
            <Text style={{ fontFamily: tokens['font-sans'], fontSize: 12.32, fontWeight: 700, color: tokens.muted, lineHeight: 12.32 * 1.5 }}>
              {fetch.loading ? t('loading') : t('fetch_more')}
            </Text>
          </Pressable>
        </View>
      )}
    </>
  );

  return board;
}
