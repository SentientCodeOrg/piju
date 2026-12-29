import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * Where a task is shown — docked beside the view, laid over it, centred, or a
 * page of its own.
 *
 * ⚠️ `resources/js/app/task-place.js` IS DELETED — round 6, 2026-09-18 — AND
 * SO IS EVERY QUESTION THIS FILE ASKED OF ITS TEXT. The contract it used to
 * anchor ("THE POINT OF THESE WAS THE CONTRACT BETWEEN FIVE FILES") was
 * already down to two live members by the time round 5 retired the three
 * Blade-only tests below: `task-place.js` itself, orphaned (dynamically
 * loaded, `#tasks-drawer` never rendered since work surfaces page 10) but
 * still read where nothing else had replaced the fact, and `TaskPanelHost.tsx`,
 * the React panel that carries the feature forward. Round 6 confirmed the
 * first half was dead code with no reader and deleted it; there is nothing
 * left for a `readFileSync` of it to answer, and every remaining question
 * about STORAGE, the STORED PLACE, or a DOCKED panel's own escape/close
 * behaviour is the React panel's now — see the triage below for where each
 * one went.
 *
 * ⚠️ THREE TESTS RETIRED IN PLACE, BY ROUND 5 (kept for the reasoning, not the
 * assertions):
 *   "the drawer hands UIkit one configuration, not one per place" — UIkit-only,
 *     no React counterpart: `TaskPanelHost.tsx` never mounts an off-canvas.
 *   "the server seeds the place and never hard-codes the class" — Blade-only:
 *     `place.ts` has no per-page seed of any kind (see the next paragraph).
 *   "the centred rules cancel the slide they now inherit" — UIkit-only: no
 *     transition is declared on the centred box for a stray slide to inherit.
 *
 * ⚠️ FIVE MORE RETIRED HERE, BY ROUND 6, FOR TWO DIFFERENT REASONS:
 *
 *   Three have a live answer already, ported before this round even started —
 *   `web/app/task/place.ts` (outside this unit's ownership) is the storage and
 *   arithmetic half of `task-place.js` and `drawer-resize.js` both, and its own
 *   suite, `place.test.ts`, has ten questions about exactly this: a stored
 *   value surviving a throwing `localStorage`, a garbage value falling back to
 *   the default, and only the three real placements ever being read back.
 *     "the choice is remembered per browser and survives a refused store"
 *     "only split, side and centre are ever stored"
 *   And `resources/js/web/app/task/__tests__/TaskPanelHost.test.tsx` (also
 *   outside this unit's ownership) drives the panel's own Escape handling —
 *   7+ cases, confirmed before this round touched anything — which answers
 *   both halves of the vanilla mechanism at once: `placeMenuOpenRef` is
 *   checked and shut first, exactly as `task-place.js`'s own menu listener
 *   used to (`event.stopPropagation()`, so the drawer behind it does not
 *   close with it), and the unbroken fall-through closes the panel itself
 *   whichever place is in force, docked or not — `TaskPanelHost.tsx`'s own
 *   top docblock states it as "ESCAPE IS UNIVERSAL". The listener is a single
 *   bubble-phase `document.addEventListener('keydown', onKeyDown)`, the same
 *   phase `task-place.js`'s own docked-close listener insisted on so an inner
 *   layer's capture-phase Escape is asked first — one handler now, where
 *   vanilla needed two agreeing with each other.
 *     "escape closing the menu does not reach the drawer"
 *     "escape also closes a docked panel"
 *     "the docked panel's escape does not outrank the panel's own layers"
 *
 *   Two have no answer left to give, because what they guarded against can no
 *   longer happen at all:
 *     "the task page carries neither the place control nor its script" — a
 *       page cannot carry a script that does not exist on disk; the OTHER
 *       fact this test bundled in — the way back to the board stays in the
 *       heading — is `Task.tsx:88`'s own contract and already asserted on its
 *       own terms by `Task.test.tsx`.
 *     "task-place.js has no page mode of its own" — a question about the
 *       deleted file's own internals, with nothing to ask it of any more.
 *
 * What is left: the one question this file asked that was never about
 * `task-place.js` at all.
 */
const panel = readFileSync("resources/js/web/app/task/TaskPanelHost.tsx", "utf8");
const en = readFileSync("lang/en/app.php", "utf8");

// ── the markup ──────────────────────────────────────────────────────────────

/**
 * ⚠️ ALL FIVE LABELS ARE `t()`, FROM THE `js` GROUP — the inverse of
 * vanilla's own rule ("`window.t` is only defined where a controller passed
 * `$translations`, and this partial is included on six screens that do not
 * all do so") because a React screen is never rendered without its
 * translations: there is no Blade half left to prefer, everything
 * `TaskPanelHost.tsx` draws is script. What survives is the narrower
 * guarantee `TaskPanelHost.tsx`'s own top docblock states directly — fix
 * batch V5 duplicated all five root-group keys into the `js` group precisely
 * because `PijuT`/`t()` cannot reach the root one, so a key present only
 * there would read as its own name on screen.
 *
 * ⚠️ STILL WORTH ASKING FOR ALL THREE LOCALES, WHICH NO Escape TEST DOES.
 * `TaskPanelHost.test.tsx`'s own Escape/click coverage runs the component
 * against `en` (or a test stub); it proves nothing about whether `it`'s and
 * `es`'s `lang/*.php` carry these five keys in the `js` group specifically —
 * the one place `PijuT` can reach — rather than only in the root group, where
 * they would render as their own key on screen in exactly two locales.
 */
test("every label is read through the js group, in every locale", () => {
  ["place_where", "place_split", "place_side", "place_centre", "place_page"].forEach((key) => {
    assert.ok(panel.includes(`t('${key}')`), `${key} must be read by TaskPanelHost.tsx`);
  });

  for (const locale of ["en", "it", "es"]) {
    const source = locale === "en" ? en : readFileSync(`lang/${locale}/app.php`, "utf8");
    const jsGroup = source.slice(source.indexOf("'js' => ["));

    ["place_where", "place_split", "place_side", "place_centre", "place_page"].forEach((key) => {
      assert.ok(jsGroup.includes(`'${key}' =>`), `${locale}'s js group must translate ${key}`);
    });
  }
});
