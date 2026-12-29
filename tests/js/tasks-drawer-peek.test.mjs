import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * How a block chip announces itself, and the two screens that have to agree.
 *
 * ⚠️ THIS FILE WAS THE DRAWER'S DOCUMENT-LEVEL CLICK INTERCEPTOR, AND THAT
 * MECHANISM IS GONE — round 5, 2026-09-18, with
 * `resources/js/app/task-drawer.js`. Three handlers ran ahead of the ordinary
 * one and their ORDER was the whole of what each was for:
 * `openedExplicitly()` answered for a `<button>` and `peekedBlockRow()` for an
 * `<a>`, so both had to be asked BEFORE the `INTERACTIVE` test (that list holds
 * `button` and `a`, and after it neither would ever be reached), while
 * `peekedTodayRow()` answered for a row's dead space and had to come AFTER it,
 * or the ⋯ would open a menu and the panel at once. React has no such
 * delegation: every row and chip owns its own press handler and reads its id
 * from typed props, so there is nothing left to order.
 *
 * ⚠️ AND TWO OF THE THINGS THIS FILE DESCRIBED HAD BEEN SILENTLY LOST IN THE
 * PORT, WHICH IS WHY THE RETIREMENT IS NOT A CLEAN ONE. "A Today task row
 * peeks from the whole row" and "the block-row peek is an anchor inside a
 * block that names a task" were both true of Blade and both false of React
 * until round 5 fixed them — the first had reverted to a title-only press
 * under a hover tint that covers the whole row, the second was a plain anchor
 * whose own comment still credited `task-drawer.js`'s interception, which had
 * not run since 2026-09-08. Both were confirmed in a browser before they were
 * fixed, and `ui/app/home/TodayRow.tsx` carries them now.
 *
 * Where the rest went: the chip's own press is
 * `ui/app/mine/__tests__/MineCalendarChip.test.tsx:275`; "one keystroke, one
 * press" — Enter answered exactly once, Space on the release, the four
 * modifiers left alone — is `packages/ui/__tests__/primitives.test.tsx`'s
 * shim block, asked once generically for every control built on the shared
 * primitives instead of once per row shape.
 *
 * ⚠️ THREE PLANNER-BACKLOG CASES RETIRE WITH NOTHING NAMED IN THEIR PLACE, AND
 * THAT IS A DISCLOSURE RATHER THAN A FINDING. `retireOnPlanner()`,
 * `recountPlanGroup()` and `NAMED_BY`'s `data-plan-task` row patched `/plan`'s
 * backlog in the DOM because that page could not be refreshed. `/plan` is
 * React and re-renders from props, and `ui/app/plan/PlanBacklog.tsx:201-209`
 * recomputes each tab's count from the current array rather than decrementing
 * it — so the counting rule survives by construction. What was NOT traced, in
 * round 5 or its triage, is whether completing or renaming a task in the panel
 * actually reaches `/plan`'s `backlog` prop without a full reload, and whether
 * a block ticked from a stopped stopwatch repaints that page's own clock.
 * `PlanBacklog.test.tsx` and `PlanBacklogRow.test.tsx` have no such case.
 * Nobody should read this file's absence as an answer.
 *
 * What is left is the pair that never read the drawer at all.
 */
// ⚠️ calendar-chip.blade.php IS GONE, WITH THE REST OF THE DRAWER'S BLADE
// FAMILY (work-surfaces page 13f). Its month/week chip — the one branch of
// this file's own invariants below that lived there — is
// `MineCalendarChip.tsx` now, which names the deleted partial by path and
// line in its own comments (`calendar-chip.blade.php:268`, `:373`, `:179`).
const calendarChip = readFileSync(
  "packages/ui/components/app/mine/MineCalendarChip.tsx",
  "utf8",
);

/**
 * ⚠️ THE REACT TWIN: `if (interactive)`, NOT MERELY SOMEWHERE IN THE FILE.
 * `MineCalendarChip.tsx`'s own port of the Blade `@else` branch —
 * `calendar-chip.blade.php:268/:373`'s "the block branch, under one gate" —
 * is the single `if (interactive) { … }` return that draws `role="button"`
 * and `aria-haspopup`; a non-interactive block (no linked task) falls
 * through to the plain `<View>` at the bottom of the function with neither.
 * Matching the whole file would stay green with the attributes moved outside
 * that gate — every Google event would then announce itself as a button
 * regardless of whether it opens one, and a bare block chip would draw a
 * press affordance nothing behind it answers.
 *
 * `MineCalendarChip.test.tsx`'s own "an ics chip and a bare time block draw
 * no press affordance at all" and "a time block with a linked task IS
 * interactive, with aria-haspopup=\"dialog\"\" are the behavioural half of
 * this, rendered through `@testing-library/react`.
 */
test("the block chip draws its control attributes only inside the interactive gate", () => {
  const at = calendarChip.indexOf("if (interactive) {");

  assert.notStrictEqual(at, -1, "the interactive gate is gone from MineCalendarChip.tsx");

  const gate = calendarChip.slice(at, calendarChip.indexOf("\n  }\n", at));

  assert.ok(gate.includes("role=\"button\""), "the block branch no longer draws a button");
  assert.ok(
    gate.includes("aria-haspopup={opensDialog ? 'dialog' : undefined}"),
    "the dialog announcement is gone from the gate",
  );

  // ⚠️ ONE GATE, because they are one fact — this block plans time for a
  // task the reader may open. The plain `<View>` fallback after this gate
  // carries neither attribute at all (checked below), which is the two
  // branches Blade's own `@if`/`@else` used to be.
  const after = calendarChip.slice(calendarChip.indexOf("\n  }\n", at));
  const fallback = after.slice(0, after.indexOf("</View>") + "</View>".length);

  assert.ok(!fallback.includes("role=\"button\""), "the non-interactive fallback must draw no button");
  assert.ok(!fallback.includes("aria-haspopup"), "the non-interactive fallback must announce no dialog");
});

/**
 * ⚠️ `aria-haspopup="dialog"`, NOT `role="button"` ALONE. The panel is an
 * off-canvas dialog that takes focus, and a control announcing itself as a
 * plain button drops a screen-reader reader into one unannounced. Home's block
 * ROW has said so since phase 9c; the chip must not disagree about one block.
 *
 * ⚠️ HOME'S ROW IS `TodayRow.tsx` NOW, NOT A BLADE PARTIAL. The front page's
 * Blade (`home-card-today_plan.blade.php`) went with the rest of the vanilla
 * Home page; this reads the React branch that replaced it (Branch 3, a block
 * naming a task the reader can still see) instead of the deleted file.
 */
test("both screens announce the same block the same way", () => {
  const home = readFileSync(
    "packages/ui/components/app/home/TodayRow.tsx",
    "utf8",
  );

  assert.ok(
    /aria-haspopup=\{row\.blockTask !== null \? 'dialog' : undefined\}/.test(home),
    "Home's own announcement is gone",
  );

  // ⚠️ THE CALENDAR CHIP IS `MineCalendarChip.tsx` NOW, SAME REASON. The
  // month/week clock's Blade (`calendar-chip.blade.php`) went with the rest
  // of the drawer's Blade family; this reads the React branch that replaced
  // it instead of the deleted file.
  const at = calendarChip.indexOf("if (interactive) {");
  const gate = calendarChip.slice(at, calendarChip.indexOf("\n  }\n", at));

  assert.ok(gate.includes("aria-haspopup={opensDialog ? 'dialog' : undefined}"));
});
