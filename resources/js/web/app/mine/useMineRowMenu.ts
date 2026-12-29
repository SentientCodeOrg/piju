/**
 * The row menu's bridge for `/mine`'s React list — the two facts only React
 * knows (which row, which button) for the two presses `web/menu/row.ts` cannot
 * answer on its own once a row is Tier A.
 *
 * ⚠️ RIGHT-CLICK AND LONG-PRESS NEED NONE OF THIS FILE. `web/menu/row.ts` rides
 * in the layout bundle on every document, Inertia included, and its own
 * `[data-task-row][data-task-id]` opt-in (`web/menu/row.ts:524-534`) already
 * matches whatever batch B's row emits — its `contextmenu` listener
 * (`:5524-5650`) and its `pointerdown` long-press listener (`:5719-5763`) are
 * both bound on `document`, unconditionally, and see a Tier A row exactly as
 * they see a Blade one. This file exists ONLY for the ⋯: `PressResponder`'s
 * `onClick` calls `event.stopPropagation()` unconditionally, before it even
 * asks whether `onPress` is wired
 * (`node_modules/react-native-web/dist/modules/usePressEvents/
 * PressResponder.js`'s own `onClick` — read to confirm this, not assumed),
 * so `web/menu/row.ts`'s own delegated `[data-row-menu]` click listener
 * (`:5329-5431`) never sees a press that started inside a `Pressable`. See
 * `seams.ts`'s own `openRowMenu` docblock, and this file's own test for what
 * was actually measured — not assumed — about which of the three ways in
 * survive a react-native-web row: right-click and long-press do, the ⋯ does
 * not, and a right-click on the inline title `<input>` stands down the same
 * way it does on a Blade row.
 *
 * ⚠️ `onOpenTask` DOES NOT FALL BACK TO A NAVIGATION, AND THE BRIEF THIS FILE
 * WAS BUILT FROM SAID IT WOULD — worth recording because the gap is real, not
 * a misreading. The brief cited `web/menu/row.ts` for this; the real
 * handler is `:3651-3663` (`if (action === 'open' || action === 'approve')`)
 * — `:3600` lands mid-`run()`'s Convert-to-Note/Space branch instead, so the
 * line number itself was off, not just the seam. What is there is what the
 * brief described: `window.TaskDrawer.open(id)` when a drawer exists, else
 * `window.location.href = linkTo(id)`. But `openDrawer` in `../../seams`
 * (`seams.ts:1259-1267`) is not that door
 * any more: work-surfaces page 10 stage 2 replaced it with an unconditional,
 * synchronous write to `taskPanelStore`, and its own docblock says so in as
 * many words — "nothing here calls into `TasksDrawer` any more, so there is
 * no import to race." It is not async either, despite `Search.test.tsx`'s own
 * mock (`vi.fn(() => Promise.resolve())`) and docblock ("`openDrawer` IS
 * ASYNC") — both read as stale against the function's current signature
 * (`(taskId: number | string): void`, no `Promise` in sight). `Home.tsx`'s
 * and `Search.tsx`'s own shipped `onOpenTask`s already agree with the current
 * signature, not with that docblock: `void openDrawer(id);`, no `.then()`, no
 * second branch. Copied here rather than the brief's description of it,
 * because code twice shipped is what is real. THE CODE WINS.
 *
 * ⚠️ `onActed` IS ACCEPTED AND CALLED FROM NOWHERE IN THIS FILE, ON PURPOSE.
 * Every write the row menu makes — Duplicate, Follow-up, Convert, Complete,
 * Delete, Indent/Outdent — runs entirely inside `web/menu/row.ts`, out of this
 * hook's sight: `openRowMenu` hands off control and this file never hears
 * back from it. `thenReload()` (`web/menu/row.ts`) is what actually
 * needs a React-aware door, and batch D is building it —
 * `TasksViewRefresh.adopt(reask)` — which has to be wired where a write is
 * OBSERVABLE, which is not here. This parameter exists only so `useMineRowMenu`'s
 * shape does not have to change if the lead finds a real call site for it
 * from `ListHost.tsx`.
 *
 * ⚠️ INDENT/OUTDENT NEED NOTHING FROM THIS FILE EITHER. Both rows are drawn
 * by `stateOf()` asking `window.TasksListNest.offer(element)`
 * (`web/menu/row.ts`), entirely INSIDE `openMenu()`, which runs after
 * this hook has already handed off through `openRowMenu`. Batch A publishes
 * that global from `rowDrag.ts`; this file never reads it, never checks for
 * it, and works identically whether it is present or absent — proved in this
 * file's own test rather than left as a claim.
 */

import { useCallback } from 'react';

import { openDrawer, openRowMenu, putCursorOn } from '../../seams';

/** What `MineRowEditing.onRowMenu`/`.onOpenTask` will be handed once batch B adds them — see `TaskRow.tsx`'s own `onRowMenu: (id: number) => void` for the identical shape on an already-shipped row. */
export interface MineRowMenu {
  /**
   * The row's ⋯. Finds the row by `[data-task-row][data-task-id="{id}"]` —
   * the same opt-in `MENU_TARGETS` itself matches (`web/menu/row.ts:524-534`) —
   * and its button by `[data-row-menu-for="{id}"]` within it, then opens at
   * the BUTTON's own `getBoundingClientRect()`, `left` and `bottom + 4` —
   * `web/menu/row.ts`'s own numbers, not a second opinion about where
   * a menu belongs, exactly as `Home.tsx:627-631`'s own comment says of the
   * same two numbers.
   *
   * ⚠️ A MISSING ROW OR BUTTON RETURNS, NEVER THROWS — the same silence
   * `openMenu()` itself falls into when `stateOf(element).id` is falsy
   * (`web/menu/row.ts`, `if (!current.id) { current = null; return; }`).
   * The two guards end up being the same guard said twice: a row this hook
   * can find by `[data-task-id="{id}"]` can never be the row that guard
   * refuses on the other side of the bridge.
   */
  onRowMenu(id: number, scope?: ParentNode): void;
  /**
   * The row's own open control, and the menu's "Open task details" row —
   * both mean the same thing: `web/menu/row.ts`'s `action === 'open'`
   * branch. See this file's own top docblock for why this is a plain,
   * unconditional `openDrawer(id)` rather than the two-path
   * `TaskDrawer.open(id)`-else-navigate that branch itself still runs for the
   * Blade row.
   */
  onOpenTask(id: number): void;
}

function handleRowMenu(id: number, scope: ParentNode = document): void {
  // ⚠️ THE ROW FIRST, THEN ITS OWN BUTTON — never `button.closest(...)`. Both
  // read document-wide, exactly as `web/menu/row.ts`'s own `stateOf()` and
  // `menuTargetOf()` do; there is exactly one `/mine` list on a page, so this
  // does not need a container scope the way a page with two lists would.
  // `scope` narrows it to one day's row when the same task is drawn twice (the Agenda list).
  const row = scope.querySelector(`[data-task-row][data-task-id="${id}"]`);
  const button = row?.querySelector(`[data-row-menu-for="${id}"]`) ?? null;

  if (row === null || button === null) {
    return;
  }

  const box = button.getBoundingClientRect();

  // `bottom + 4` is web/menu/row.ts's own number, not a second
  // opinion about where a menu belongs — see `Home.tsx:627-631`'s identical
  // comment on the identical two numbers.
  openRowMenu(row, { x: box.left, y: box.bottom + 4 });
}

function handleOpenTask(id: number): void {
  // See this file's own top docblock: `openDrawer` is synchronous and
  // unconditional today, so there is no `.then()` and no navigate-else
  // branch left to reproduce from web/menu/row.ts's older, two-path
  // version of the same row. `void` kept only for parity with `Home.tsx`'s
  // and `Search.tsx`'s own identical call — it discards nothing today, since
  // the callee itself returns `void`, not a `Promise`.
  const row = document.querySelector(`[data-task-row][data-task-id="${id}"]`);
  if (row) putCursorOn(row);
  void openDrawer(id);
}

/**
 * Called once by the list's own container — mirrors `Home.tsx`'s and
 * `Search.tsx`'s own top-level `onRowMenu`/`onOpenTask` consts, not
 * `useMineRowEdit`'s per-row `editFor()` factory: neither handler below
 * closes over anything row-specific, so there is nothing to build fresh per
 * row, only an id to read fresh on every press.
 */
export function useMineRowMenu(onActed?: () => void): MineRowMenu {
  // `onActed` is not read here — see the top docblock's note on why. Kept as
  // a named, typed parameter (not dropped) so a caller can already pass one
  // without this function's signature changing later.
  void onActed;

  return {
    onRowMenu: useCallback(handleRowMenu, []),
    onOpenTask: useCallback(handleOpenTask, []),
  };
}
