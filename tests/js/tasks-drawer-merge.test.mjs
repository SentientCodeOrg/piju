import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";
import { withStrings } from './helpers/translations.mjs';
import { browserScript } from './helpers/typescript.mjs';

/**
 * `web/completeToggle.ts`'s plural helper, and the eight merge counts that
 * depend on it having both forms to choose between.
 *
 * ⚠️ FOURTEEN OF THIS FILE'S EIGHTEEN CASES RETIRED WITH
 * `resources/js/app/task-drawer.js` AND
 * `resources/views/app/partials/task-dialogs.blade.php` (round 5, 2026-09-18).
 * The merge dialog they described is React now:
 * `web/app/task/TaskSurface.tsx` drives it (`:3243` opens, `:3265` previews,
 * `:3290` writes) and `ui/app/task/TaskDialogs.tsx` draws it, over the panel as
 * ordinary component state rather than as a second UIkit window stacked beside
 * `#app`.
 *
 * Where each went, because they did not all go the same way:
 *
 *   - THE DIRECTION, the debounce, the status-before-body read and the four
 *     `mergeMoveLines` cases are ported, assertion for assertion, into
 *     `web/app/task/__tests__/TaskSurface.test.tsx`. Those drive the real
 *     component rather than slicing a function out of a string.
 *   - `merge_bin_note` was a REAL LOSS and is a fix rather than a port. The key
 *     lived on in all three locales with `lang/en/app.php`'s own comment
 *     insisting it is shown every time, and no React file read it. Round 5 put
 *     it back: `TaskSurface.tsx` passes `binNote` and `TaskDialogs.tsx` draws
 *     it unconditionally, asserted in `ui/app/task/__tests__/TaskDialogs.test.tsx`.
 *   - `uk-modal="stack: true"` and "the press that opens the dialog is
 *     stopped" have no successor and need none: both guarded UIkit's own
 *     document-click-closes-the-modal race, and a React dialog opened by
 *     setting state has no such race to lose.
 *   - THE SWAP is the one that is neither ported nor moot. Merging the OTHER
 *     way — keeping the duplicate and binning the task in the URL — cannot be
 *     done from the dialog at all now; `TaskSurface.tsx:87-91` discloses it as
 *     a reported gap and hides the control rather than wiring a broken one.
 *     Three cases here described that direction and it awaits the user's call,
 *     so the note is here rather than a test asserting a feature that is gone.
 *
 * ⚠️ AND `plural()`, WHICH WAS NEVER ABOUT MERGING AT ALL. `window.t` fills a
 * parameter with String.replace, which touches the first occurrence only, and
 * a pipe-form trans_choice string carries `:count` in both halves. It is
 * exercised here because this is where it was found, and that is still true.
 */
const toggle = readFileSync("resources/js/web/completeToggle.ts", "utf8");
const en = readFileSync("lang/en/app.php", "utf8");

/**
 * `web/completeToggle.ts`'s pure helpers, with a translation map of our choosing.
 *
 * ⚠️ THROUGH `browserScript()` SINCE THE PORT. The module is TypeScript and an
 * ES module now, which `new Function` can evaluate neither of; the helper erases
 * the types and puts `'use strict'` back, so the statements that run are the
 * file's own — the real publisher writing the real global onto this window. A
 * hand-written stand-in would make the test below assert its own shape.
 */
function pluralWith(map) {
  const document = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null };
  const window = { document };

  // The file reads its translator as a bare global when its IIFE runs, so the
  // map has to be installed around the evaluation and not on this stub window.
  withStrings(map, () => new Function("window", "document", browserScript(toggle))(window, document));

  return window.TasksComplete.plural;
}

// ── the plural helper ───────────────────────────────────────────────────────

/**
 * ⚠️ THE BUG, EXACTLY. Substituting before the split fills the singular half
 * and leaves the plural one holding a raw `:count` — which is what the board
 * card, the row tooltip and the confirm dialog have been drawing for every
 * count but one.
 */
test("a plural form gets its number, not the placeholder", () => {
  const plural = pluralWith({
    blocked_flag: "Blocked by :count unfinished task|Blocked by :count unfinished tasks",
  });

  assert.strictEqual(plural("blocked_flag", 1), "Blocked by 1 unfinished task");
  assert.strictEqual(plural("blocked_flag", 4), "Blocked by 4 unfinished tasks");
});

test("a form naming the count twice gets both", () => {
  const plural = pluralWith({ x: ":count of one|:count and :count" });

  assert.strictEqual(plural("x", 3), "3 and 3");
});

test("a string with no plural forms is still filled in", () => {
  const plural = pluralWith({ x: "just :count" });

  assert.strictEqual(plural("x", 7), "just 7");
});

// ── the words the dialog counts in ──────────────────────────────────────────

/**
 * The counts are trans_choice strings, so both halves have to be there or the
 * dialog says "1 sub-tasks" — which is the kind of wrong that makes a reader
 * distrust the numbers beside it.
 *
 * ⚠️ STILL THE EIGHT KEYS THE LIVE DIALOG USES. `TaskSurface.tsx:887-921`
 * loops `tChoice(langKey, count)` over exactly these, so the premise did not
 * move when the dialog did.
 */
test("every count in the dialog carries both plural forms", () => {
  for (const key of [
    "merge_comments",
    "merge_attachments",
    "merge_subtasks",
    "merge_labels",
    "merge_fields",
    "merge_followers",
    "merge_spaces",
    "merge_dependencies",
  ]) {
    const line = en.split("\n").find((row) => row.includes(`'${key}' =>`));

    assert.ok(line, `${key} is missing from lang/en/app.php`);
    assert.ok(line.includes("|"), `${key} has no plural form: ${line.trim()}`);
  }
});
