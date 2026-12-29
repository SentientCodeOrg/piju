import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";
import { browserScript, preludeOf } from "./helpers/typescript.mjs";
/**
 * `web/planFor.ts`'s own source, as one statement declaring exactly
 * `readAgendaPlanFor` — the name `web/menu/row.ts` imports and `planTime()`
 * calls. `browserScript()` BLANKS that import line, so without this the name
 * is an undeclared global and the first press of "Plan time…" is a
 * ReferenceError under `'use strict'`, not a failed assertion. This harness
 * drives no such press today; it is here so the day one is added the harness
 * is already real. See `preludeOf()`'s own docblock for why it is an IIFE.
 */
function planForPrelude() {
  return preludeOf(readFileSync("resources/js/web/planFor.ts", "utf8"), ["readAgendaPlanFor"]);
}
/**
 * `web/chrome/overlayInert.ts`'s own source, as one statement declaring
 * exactly the two names `web/menu/row.ts` imports from it —
 * `closeOverlayAround`, which `leaveModal()` calls to put a React overlay
 * away, and `OVERLAY_ROOTS`, the selector `openMenu()` resolves
 * `current.modal` with. Same bargain as `planForPrelude()` above:
 * `browserScript()` BLANKS the import line, so without this the first press
 * of a row that hands over to the page is a ReferenceError under `'use
 * strict'` rather than a failed assertion.
 */
function overlayPrelude() {
  return preludeOf(
    readFileSync("resources/js/web/chrome/overlayInert.ts", "utf8"),
    ["closeOverlayAround", "OVERLAY_ROOTS"],
  );
}



/**
 * `web/menu/row.ts`'s own `act()`, and the one guard it keeps for a caller
 * with no menu on screen.
 *
 * ⚠️ THIS FILE WAS ABOUT THE DRAWER AND IS NOT ANY MORE — round 5, 2026-09-18,
 * with `resources/js/app/task-drawer.js`. Seven of its eight cases read that
 * file's own text: its `ACTS_IN_PLACE` exception list, filtered against
 * `menu.itemsFor()`, was how the panel and the right-click menu were kept
 * offering the same acts from one list through one dispatcher. None of that is
 * how the React panel works. `web/app/task/TaskSurface.tsx:5371-5403` builds
 * its own small `acts` array and `:5308`/`:5337`/`:5351` pass
 * `merge`/`links`/`deleteAct` as separate props, and `onActs` (`:3477`) posts
 * `/duplicate` and `/follow-up` ITSELF rather than calling
 * `window.TasksMenu.act()` — a React component owning its own writes, argued
 * in that file's own FIX BATCH V4 comments. So
 * "the drawer dispatches through the shared runner" is not merely dead, it is
 * false of the live code.
 *
 * Where each case went: the three-acts and nothing-twice pair, and the
 * view-only reader's row, are asked of the wired component in
 * `web/screens/App/__tests__/Task.test.tsx`'s "DEFECT 1" block (`:1368-1405`,
 * whose `links` assertion round 5 added) — exact-array equality on
 * `acts.acts`, which is strictly stronger than a filter over a list read out
 * of a string. The links group is exercised functionally rather than grouped
 * statically, in the same file's "Open in focus navigates in place, in new
 * tab/window opens a real window, Copy task link writes the clipboard"
 * (`:1530`), which drives all four callbacks. "Every act itemsFor
 * can produce is either drawn or deliberately not" was tautological by
 * construction (`drawn()` was defined as `all` minus `skipped`, so the
 * assertion could not fail) and is not replaced. The page's DOMContentLoaded
 * self-open belonged to a Blade document that no longer exists.
 *
 * What is left is the one case that never read the drawer at all.
 */
function loadMenu() {
  const win = {
    document: {
      body: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    addEventListener: () => {},
    location: { origin: "http://localhost" },
  };

  new Function(
    "window",
    "document",
    planForPrelude() + overlayPrelude() + browserScript(readFileSync("resources/js/web/menu/row.ts", "utf8")),
  )(win, win.document);

  return win.TasksMenu;
}

const menu = loadMenu();

const EDITABLE = {
  id: 7,
  canEdit: true,
  done: false,
  type: "task",
  priority: "high",
  quickDates: false,
  ranks: false,
  inDrawer: true,
};

test("act() refuses a submenu row, which has nothing to open beside", () => {
  // No panel, no anchor: the guard is what stops a caller with no menu on
  // screen asking for a flyout.
  assert.doesNotThrow(() => menu.act("convert", EDITABLE));
});
