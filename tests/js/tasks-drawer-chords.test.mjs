import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

import { browserScript, preludeOf } from "./helpers/typescript.mjs";

/**
 * Tab+letter, while a task is on screen.
 *
 * ⚠️ THE GUARDS ARE THE SUBJECT, because a chord that fires at the wrong
 * moment acts on a task nobody is looking at: the panel has to be up, nothing
 * may be drawn over it, and Tab has to actually be held — including after an
 * alt-tab, where the keyup lands in another window.
 *
 * ⚠️ FOUR OF THIS FILE'S SIXTEEN CASES WENT WITH
 * `resources/js/app/task-drawer.js` (round 5, 2026-09-18). Three of them read
 * `registerChords()`, which is where the seven chords themselves — Tab+s, a,
 * d, c, f, p and ⌫ — were declared, and there is no React successor to point
 * them at: `TaskDetailView.tsx:9312` and `:9501` say in their own words that
 * `chordMap` is empty on every Inertia document whatever `drawerOnTop()`
 * answers, and that the chords are deferred rather than dropped. The fourth
 * ("both files create the registry defensively") pinned a load-order race
 * between two files, and there is one file now.
 *
 * ⚠️ WHAT SURVIVES IS THE DISPATCH MECHANISM, WHICH IS LIVE AND IS
 * `web/shortcuts.ts` ALONE. Every case below drives that module against a stub
 * document with a `chordMap` this file populates itself, so the guards —
 * Tab-held, Tab's own default left alone, the blur reset, and the two fences —
 * are tested whether or not anything has registered a chord.
 *
 * ⚠️ shortcuts.ts IS TYPESCRIPT (round 2 batch A), and `node --test`
 * cannot `import` it — `resources/js/package.json` pins `"type": "commonjs"`
 * for the browser scripts under it. `shortcuts` below is the RAW source, read
 * once; `browserScript()` (`tests/js/helpers/typescript.mjs`, the `due-label`
 * port's own harness) wraps it at the `new Function` call site, erasing its
 * types and evaluating the result exactly as the IIFE was.
 */
const shortcuts = readFileSync("resources/js/web/shortcuts.ts", "utf8");

/**
 * `web/chrome/overlayInert.ts`'s own source, as one statement declaring
 * exactly `DIALOG_OVER_PAGE` — the one name `web/shortcuts.ts` imports from
 * it, and the selector both `drawerOnTop()` and `covered()` fence on.
 * `browserScript()` BLANKS that import line, so without this the first
 * keystroke is a ReferenceError under `'use strict'` rather than a failed
 * assertion. See `preludeOf()`'s own docblock for why it is an IIFE.
 */
function overlayPrelude() {
  return preludeOf(readFileSync("resources/js/web/keyGuards.ts", "utf8"), ["isTyping", "isPlain"]) + preludeOf(
    readFileSync("resources/js/web/chrome/overlayInert.ts", "utf8"),
    ["DIALOG_OVER_PAGE"],
  );
}

/**
 * shortcuts.ts against a stub document, with a keydown/keyup we can drive.
 *
 * ⚠️ THE STUB ANSWERS BY ARM, NOT BY SUBSTRING, AND THAT IS A REPAIR. It used
 * to branch on `selector.includes('.uk-modal.uk-open')`, which is a guess
 * about how the module happens to spell a query today — and round 5 took that
 * arm out of `DIALOG_OVER_PAGE`, so the branch stopped matching, fell through
 * to a catch-all, and three cases here went red over a change that was correct.
 * The drawer branch was already the same shape of guess: `drawerOnTop()` asks
 * `'#tasks-drawer.uk-open, #tasks-drawer.is-split-open'` and an equality test
 * on the first half alone had not matched for some time either.
 *
 * So this models a DOCUMENT: a set of the selectors that would have something
 * to answer to, split out of whatever comma list the module composes. A new
 * arm added to `DIALOG_OVER_PAGE` is then simply absent here rather than
 * silently equal to one that is present.
 *
 * ⚠️ `panelOpen` AND `panelPlace` ARE SEPARATE, DELIBERATELY. `drawerOnTop()`
 * only ever asks whether `[data-task-panel]` is there at all — it does not
 * read the value, on purpose, see its own docblock — so `panelOpen` alone
 * drives every test below that exercises it. `panelPlace` exists only so a
 * test can hand back an object with a real `getAttribute`, the shape the
 * production code would see, without that value ever being asked for by the
 * function under test here.
 *
 * ⚠️ AND THE TWO DIALOG OPTIONS ARE `DIALOG_OVER_PAGE`'s TWO ARMS. `modalOpen`
 * is retired with the `.uk-modal.uk-open` it stood for; `confirmOpen` takes
 * its place as the other half of the live selector — `[data-piju-confirm]`,
 * which `web/chrome/confirmStore.ts`'s dialog wears — so the pair of cases
 * that used to say "a UIkit modal blocks it" and "and a React one does too"
 * still say two different things rather than one thing twice.
 */
function load({
  drawerOpen = true,
  confirmOpen = false,
  overlayOpen = false,
  panelOpen = false,
  panelPlace = null
} = {}) {
  const handlers = {};

  // Every selector this document would answer to, spelled as the module
  // spells it. `.uk-offcanvas.uk-open` is the open drawer as `covered()` sees
  // it; `#tasks-drawer.uk-open` is the same drawer as `drawerOnTop()` does.
  const present = new Set();

  if (drawerOpen) {
    present.add("#tasks-drawer.uk-open");
    present.add(".uk-offcanvas.uk-open");
  }

  if (overlayOpen) {
    present.add("[data-piju-overlay]");
  }

  if (confirmOpen) {
    present.add("[data-piju-confirm]");
  }

  if (panelOpen) {
    present.add("[data-task-panel]");
  }

  const document = {
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    querySelector(selector) {
      for (const arm of selector.split(",").map((one) => one.trim())) {
        if (!present.has(arm)) {
          continue;
        }

        if (arm === "[data-task-panel]") {
          return { getAttribute: (name) => (name === "data-task-panel" ? panelPlace : null) };
        }

        return {};
      }

      return null;
    },
  };

  const window = { document, addEventListener(name, fn) { handlers["window:" + name] = fn; } };

  new Function("window", "document", overlayPrelude() + browserScript(shortcuts))(window, document);

  const fired = [];

  window.TasksShortcuts.chordMap.p = () => fired.push("p");
  window.TasksShortcuts.chordMap.s = () => fired.push("s");

  const key = (name, held) => {
    if (held) {
      handlers.keydown({ key: "Tab", preventDefault() {} });
    }

    let prevented = false;

    handlers.keydown({ key: name, preventDefault() { prevented = true; } });

    if (held) {
      handlers.keyup({ key: "Tab" });
    }

    return prevented;
  };

  return { fired, key, handlers, api: window.TasksShortcuts };
}

test("a letter with Tab held reaches the panel's control", () => {
  const run = load();

  assert.strictEqual(run.key("p", true), true, "the keystroke was not swallowed");
  assert.deepStrictEqual(run.fired, ["p"]);
});

/**
 * ⚠️ THE WHOLE REASON FOR THE CHORD. This panel is mostly text fields, so a
 * bare letter cannot mean anything but a letter while one is open.
 */
test("the same letter alone reaches nothing", () => {
  const run = load();

  assert.strictEqual(run.key("p", false), false);
  assert.deepStrictEqual(run.fired, []);
});

/**
 * ⚠️ TAB'S OWN DEFAULT IS LEFT ALONE. Swallowing it would take keyboard
 * navigation away from an open panel, which costs more than the one stray focus
 * move a chord makes — and every handler ends by focusing what it opened.
 */
test("Tab itself is never swallowed", () => {
  const run = load();
  let prevented = false;

  run.handlers.keydown({ key: "Tab", preventDefault() { prevented = true; } });

  assert.strictEqual(prevented, false);
});

test("nothing fires when the drawer is shut", () => {
  const run = load({ drawerOpen: false });

  run.key("p", true);

  assert.deepStrictEqual(run.fired, []);
});

/**
 * ⚠️ A DIALOG CAN BE OPEN OVER THE PANEL — a confirm, which is what a delete,
 * a merge or a "this will unlink four tasks" asks through — and a keystroke
 * meant for it would otherwise act on the task underneath. `[data-piju-confirm]`
 * is `DIALOG_OVER_PAGE`'s second arm, and the only one a `[data-piju-overlay]`
 * test would not reach.
 */
test("nothing fires while something modal is over it", () => {
  const run = load({ confirmOpen: true });

  run.key("p", true);

  assert.deepStrictEqual(run.fired, []);
});

/**
 * ⚠️ AND THE SAME ANSWER FOR A REACT DIALOG, WHICH IS EVERY DIALOG IN THIS
 * PRODUCT NOW. `drawerOnTop()`'s last clause asks whether a chord's target is
 * still the topmost thing; it spelled that `.uk-modal.uk-open`, and a
 * portalled React root wears neither half of that class pair — so from round
 * 4a a confirm, a prompt, a delete, an event, the settings window, a plan
 * dialog or the quick-search box standing over the panel left Tab+p pressing
 * a control underneath it. The selector is `web/chrome/overlayInert.ts`'s
 * `DIALOG_OVER_PAGE` now, in one place, and `web/shortcuts.ts` imports it.
 */
test("nothing fires while a React dialog is over it either", () => {
  const run = load({ overlayOpen: true });

  run.key("p", true);

  assert.deepStrictEqual(run.fired, []);
});

/** And with neither, the chord still reaches the panel — the fence is a fence. */
test("a chord still fires with no dialog of either kind over the panel", () => {
  const run = load({ confirmOpen: false, overlayOpen: false });

  run.key("p", true);

  assert.deepStrictEqual(run.fired, ["p"]);
});

/**
 * ⚠️ `drawerOnTop()`'s ANSWER, AND IT DOES NOT DEPEND ON PLACEMENT — a
 * deliberate choice work surfaces page 10 stage 2 made rather than one this
 * batch found already true. `TaskPanelHost.tsx`'s portal root carries
 * `data-task-panel="split" | "side" | "centre"` now that the React panel has
 * the vanilla's own docked arrangement too, and it puts a chord on top exactly
 * the same way `#tasks-drawer.uk-open` always did, for every one of the three
 * — see shortcuts.ts's own docblock for why `drawerOnTop()` does not split
 * `split` out the way `covered()`, a few functions below it, now has to:
 * this function only ever asks whether a chord's target is VISIBLE with
 * nothing modal on top, and a docked panel's target is exactly as visible as
 * an overlaid one's.
 *
 * ⚠️ THIS DOES NOT, BY ITSELF, RESTORE ANY OF THE SEVEN CHORDS on an Inertia
 * document, AND THERE IS NOTHING LEFT THAT COULD. `chordMap` was populated by
 * `registerChords()` in `task-drawer.js` and by nothing else; that file was
 * reached only by the page-specific entries behind `my-tasks.blade.php`,
 * `space.blade.php` and `plan.blade.php`, all three of which were deleted
 * before it was, and the file itself went in round 5. So `chordMap` is empty
 * on every document this product serves, regardless of what `drawerOnTop()`
 * answers — `TaskDetailView.tsx:9312` and `:9501` say the same and record the
 * chords as deferred rather than dropped. This test proves the guard's own
 * answer in isolation, by registering `p` on the stub's `chordMap` directly.
 */
test("the React panel in side puts a chord on top too, same as the drawer's open state", () => {
  const run = load({ drawerOpen: false, panelOpen: true, panelPlace: "side" });

  assert.strictEqual(run.key("p", true), true, "the keystroke was not swallowed");
  assert.deepStrictEqual(run.fired, ["p"]);
});

test("the React panel in centre puts a chord on top too", () => {
  const run = load({ drawerOpen: false, panelOpen: true, panelPlace: "centre" });

  assert.strictEqual(run.key("p", true), true, "the keystroke was not swallowed");
  assert.deepStrictEqual(run.fired, ["p"]);
});

/**
 * ⚠️ THE DELIBERATE PART: A DOCKED PANEL COUNTS TOO, AND `drawerOnTop()` DOES
 * NOT TELL IT APART FROM AN OVERLAY. `covered()` is where `split` gets a
 * different answer, because that function asks a different question ("is the
 * page underneath out of reach") that the two placements honestly disagree
 * about. This function's question is only "is a chord's target visible with
 * nothing modal on top" — and a docked panel's target is exactly as visible,
 * the same reasoning that puts `.is-split-open` beside `.uk-open` for the
 * vanilla drawer rather than leaving it out.
 */
test("a docked (split) React panel puts a chord on top too — drawerOnTop() does not split hairs", () => {
  const run = load({ drawerOpen: false, panelOpen: true, panelPlace: "split" });

  assert.strictEqual(run.key("p", true), true, "a docked panel must still put its chord on top");
  assert.deepStrictEqual(run.fired, ["p"]);
});

/**
 * ⚠️ THE SAME DIALOG GUARD, APPLIED TO THE PANEL. Nothing about counting the
 * React panel as "on top" should let a chord through a dialog drawn over it —
 * the merge dialog layers over the panel exactly as it did over the vanilla
 * drawer, and it is `TaskDialogs.tsx`'s now rather than UIkit's.
 */
test("a modal over the React panel still blocks the chord", () => {
  const run = load({ drawerOpen: false, panelOpen: true, panelPlace: "side", overlayOpen: true });

  run.key("p", true);

  assert.deepStrictEqual(run.fired, []);
});

/**
 * ⚠️ THE CLASSIC HELD-MODIFIER BUG. Alt-tabbing with Tab down means the keyup
 * lands in another window, so without the blur reset the next letter typed
 * anywhere would fire a chord nobody asked for.
 */
test("leaving the window lets go of Tab", () => {
  const run = load();

  run.handlers.keydown({ key: "Tab", preventDefault() {} });
  run.handlers["window:blur"]();
  run.handlers.keydown({ key: "p", preventDefault() {} });

  assert.deepStrictEqual(run.fired, []);
});
