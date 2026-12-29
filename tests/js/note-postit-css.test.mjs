/**
 * The five stylesheet rules a post-it depends on, and cannot see.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE VITEST CANNOT READ A STYLESHEET, and the failure
 * mode is silence. The module's own suite is
 * `resources/js/web/__tests__/notePostIt.test.ts` now — the Phase 8 port moved
 * `resources/js/app/note-postit.js` to `resources/js/web/notePostIt/`, and
 * every one of `tests/js/tasks-note-postit.test.mjs`'s behavioural questions
 * went with it. These five did not, because `vitest.config.ts` leaves `css` at
 * its default `false`: a `?raw` import of a `.css` file is short-circuited
 * before the raw transform is reached and answers with the EMPTY STRING. So
 * `expect(css).not.toMatch(…)` would pass over nothing, which is the shape
 * three of the five take. A test that cannot see its subject is worse than no
 * test, so the subject picks the runner — the same split
 * `tests/js/search-modal-css.test.mjs` and `tests/js/row-cursor-css.test.mjs`
 * already made.
 *
 * All five are carried over from `tasks-note-postit.test.mjs` regular
 * expression for regular expression: they are assertions about
 * `resources/css/app.css`, which the port did not touch. Only the first is
 * reshaped at all, and only because it was half of a case whose other half —
 * `PHONE === 767` — is a question about the module and went to the vitest
 * suite with the rest of them.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// The rules moved to their own file, which app.css imports second and the
// desktop imports too.
const css = readFileSync("resources/css/shared/postit.css", "utf8");

test("app.css imports the post-it rules", () => {
  assert.match(readFileSync("resources/css/app.css", "utf8"), /^@import .\.\/shared\/rich\.css.;\n@import .\.\/shared\/postit\.css.;/);
});

// ── Desktop only, and the breakpoint is the notes screen's own ───────────

// ⚠️ THE OTHER HALF OF THIS IS IN THE VITEST SUITE, which asserts that the
// module states `PHONE === 767` once. The pair is the whole question: a
// stylesheet that hid the layer at one width while the script stood down at
// another would give a reader a press that does nothing.
test("the stylesheet hides the layer at the width the module stands down at", () => {
  assert.match(
    css,
    /@media \(max-width: 767px\) \{\n\s*\.tasks-postits \{ display: none; \}/
  );
});

// ── Writing in one, and the clip that cut the menu off ───────────────────

// ⚠️ EVERY POPOVER THE EDITOR HAS IS `position: absolute` INSIDE `.tasks-rich`,
// so an `overflow` anywhere above them clips the lot. A panel that scrolled cut
// the `+` menu off at the paper's edge on any post-it shorter than the menu —
// which is most of them.
test("the panel does not clip, and the prose is what scrolls", () => {
  // ⚠️ ANCHORED AT THE START OF A LINE, or this reads the `.is-shaded` rule
  // above it — a different selector for a different job that happens to end in
  // the same class.
  const panel = /^\.tasks-postit-panel \{[^}]*\}/m.exec(css)[0];

  assert.match(panel, /overflow: visible;/);
  assert.doesNotMatch(panel, /overflow-y: auto;/);
  assert.doesNotMatch(panel, /max-height:/, "the cap moved to the scroller");

  // The scroller, and the cap for a box nobody has sized, are on the prose.
  assert.match(css, /\.tasks-postit \.tasks-rich-input \{[^}]*overflow-y: auto;/);
  assert.match(css, /\.tasks-postit:not\(\.is-sized\) \.tasks-rich-input \{ max-height:/);
});

// ⚠️ THE POST-IT IS THE BOX. `.tasks-rich` grows a border, a white fill and a
// focus ring with the caret — right in the drawer, wrong on paper that has
// already said where it begins.
test("the editor draws no second box inside the paper", () => {
  // ⚠️ FOUR CLASSES DEEP, because the rule it beats is (0,3,0) in
  // tasks-drawer.css — which the layout links AFTER this sheet, so an equal
  // specificity would lose on source order rather than win.
  assert.match(
    css,
    /\.tasks-postit \.tasks-rich:not\(\.is-readonly\):focus-within[\s\S]{0,120}border-color: transparent;/,
  );
});

// ⚠️ THERE IS NO BAR ON A POST-IT ANY MORE. The panel wears the note-shaped
// chrome: the formats come out over a selection and the blocks are behind the
// `+` in the margin, so the 2.1rem that used to be kept clear at the foot — a
// tenth of a short note — is prose again.
test("the panel keeps no room for a toolbar it has not got", () => {
  assert.doesNotMatch(css, /\.tasks-postit \.tasks-rich-bar \{/);
  // ⚠️ EVERY BLOCK WITH THAT SELECTOR, not the first one the regex meets. There
  // are two, and the first is the flex chain that never carried a reservation —
  // matching only that made this assertion vacuous: the 2.1rem could be put
  // back in the second block and the test would still pass.
  const prose = css.match(/^\.tasks-postit \.tasks-rich-input \{[^}]*\}/gm);

  assert.ok(prose && prose.length >= 1, "the post-it still styles its prose");
  prose.forEach((rule) => assert.doesNotMatch(rule, /padding-bottom:/));
  // And the popover that replaced it is paper rather than panel, or it reads as
  // something from the page underneath that happens to be on top.
  assert.match(css, /\.tasks-postit \.tasks-rich-bubble \{[^}]*background:/);
});

test("the grip is ours rather than the browser's, because of the editor", () => {
  // ⚠️ CSS `resize` NEEDS `overflow` ON THE ELEMENT IT SITS ON, and the `/`
  // menu, the link panel and the format popover are all absolutely positioned
  // inside `.tasks-rich` — an overflow anywhere above them clips every one.
  assert.match(css, /\.tasks-postit-size \{[^}]*cursor: nwse-resize;/);
  assert.doesNotMatch(css, /\.tasks-postit \{[^}]*\bresize:/);
});
