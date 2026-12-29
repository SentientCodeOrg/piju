/**
 * The two stylesheet rules the quick search box depends on, and cannot see.
 *
 * ⚠️ THE TWO RULES BELOW ARE DEAD AS OF ROUND 4b-i, AND THE ASSERTIONS ARE
 * LEFT STANDING DELIBERATELY. The quick-search overlay is React now
 * (`packages/ui/components/app/search/SearchOverlay.tsx`, drawn from `useTokens()`),
 * so nothing renders `.tasks-search-pick-option` or `.tasks-search-pill` any
 * more — but `resources/css/app.css` still carries the whole `.tasks-search-*`
 * block, and a later round sweeps it. These two say what that sweep must not
 * quietly reintroduce if any of it is kept; they go with the rules they are
 * about, not before them.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE VITEST CANNOT READ A STYLESHEET, and the failure
 * mode is silence. The module's own suite was
 * `resources/js/web/__tests__/searchModal.test.ts`, deleted with its subject
 * in round 4b-i; the overlay's questions live beside the store, the host and
 * the view now. These two did not move either way, because `vitest.config.ts`
 * leaves `css` at its default
 * `false`: a `?raw` import of a `.css` file is short-circuited before the raw
 * transform is reached and answers with the EMPTY STRING. Measured, not
 * assumed — `import cssSource from '../../../css/app.css?raw'` yields a string
 * of length 0, so `expect(cssSource).not.toMatch(…)` passes over nothing and
 * an `expect(…).toMatch(…)` fails for the wrong reason. A test that cannot see
 * its subject is worse than no test, so the subject picks the runner.
 *
 * ⚠️ AND THE PRECEDENT IS THE HOUSE'S OWN. `tests/js/react-drag-marks-css.test.mjs`
 * and `tests/js/mine-layout-css.test.mjs` are both stylesheet contracts for
 * code that is React or TypeScript, kept here for this reason.
 *
 * Both questions are carried over from `tasks-search-modal.test.mjs` unchanged,
 * regular expression for regular expression: they are assertions about
 * `resources/css/app.css`, which neither port touched.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

const css = readFileSync("resources/css/app.css", "utf8");

// ⚠️ THE TICK IS AN ELEMENT, NOT A `content: '\f00c'`. A pseudo-element has to
// name a Font Awesome major — this install is 7 and the last was 6 — and the
// way that fails is a hollow box beside the chosen row, which reads as the one
// row that is NOT chosen. The element half of this — that only the held row
// draws a tick at all — is asserted against the running component now, in the
// React overlay's own suite.
test("the picked row's tick is not a pseudo-element glyph", () => {
  assert.strictEqual(
    /tasks-search-pick-option\.is-picked::after/.test(css),
    false,
    "no pseudo-element glyph"
  );
});

// ⚠️ THE HOVER MUST NOT OUTRANK `.is-on`. Three `:not()`s put the hover rule at
// (0,4,0) against that rule's (0,2,0), so the pointer crossing a FILLED pill
// repainted it as an empty one — and three of the five start filled.
test("hovering a filled pill does not repaint it as an empty one", () => {
  assert.match(css, /\.tasks-search-pill:not\(\.is-on\):hover:not\(:disabled\)/);
  assert.strictEqual(
    /^\.tasks-search-pill:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\) \{/m.test(css),
    false,
    "the unscoped hover rule is gone"
  );
});
