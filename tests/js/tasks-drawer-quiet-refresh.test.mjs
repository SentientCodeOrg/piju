import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * `web/menu/row.ts`'s own drawer branch still asks for the quiet refresh.
 *
 * ⚠️ EIGHT OF THIS FILE'S NINE CASES RETIRED WITH
 * `resources/js/app/task-drawer.js` (round 5, 2026-09-18). They were about
 * `quietWanted()` — an option the drawer read as an OBJECT rather than a
 * boolean, precisely because several call sites spelled the refresh
 * `post(...).then(reload)` and would otherwise have handed it a response body
 * that reads as truthy — and about `BLANK_AFTER`/`settleBlank()`, the
 * scheduled-and-cancelled spinner that kept a cursor walk from flashing the
 * panel once per keystroke.
 *
 * Neither concept survived the port, and both were replaced deliberately
 * rather than dropped:
 *
 *   - `TaskPanelHost.tsx:276-287` states that EVERY reload the React panel
 *     makes behaves as the quiet one did, so there is no option left to get
 *     wrong and no loud path for a `.then()` to fall into by accident.
 *   - `TaskPanelHost.tsx:711-751` replaces the timer with a different
 *     mechanism it argues for in its own words: dim-and-sweep on a swap, an
 *     immediate notice on a first open, and no scheduled blank at all.
 *
 * `subtaskChanged()`'s repaint-instead-of-refetch is the one of the eight with
 * no equivalent: `TaskSurface.tsx:2724` and `:2748` re-ask the server after a
 * sub-task's date or assignee changes. That costs a round trip the vanilla
 * saved; it is not an offline or correctness difference (neither version sends
 * `HELD_IF_OFFLINE` on either write), and it is recorded here rather than left
 * to be rediscovered.
 *
 * What is left is the case that only ever read the row menu.
 */
const menuSource = readFileSync("resources/js/web/menu/row.ts", "utf8");

test("the row menu's drawer branch refreshes quietly too", () => {
  // Delete, duplicate, convert and complete on a sub-task row all land here.
  assert.ok(menuSource.includes("win.TaskDrawer.reload({ quiet: true })"));
});
