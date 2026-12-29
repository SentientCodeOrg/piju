/**
 * The stylesheet rules the keyboard row cursor depends on, and cannot see.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE VITEST CANNOT READ A STYLESHEET, and the failure
 * mode is silence. The module's own suite is
 * `resources/js/web/cursor/__tests__/row.test.ts` now — the Phase 8 port
 * moved `resources/js/app/row-cursor.js` to `resources/js/web/cursor/row.ts`,
 * and every one of `tests/js/tasks-row-cursor.test.mjs`'s behavioural questions
 * went with it. These five did not, because `vitest.config.ts` leaves `css` at
 * its default `false`: a `?raw` import of a `.css` file is short-circuited
 * before the raw transform is reached and answers with the EMPTY STRING.
 * Measured here too, not assumed — both `import css from '…/app.css?raw'` and
 * the `import.meta.glob(…, { query: '?raw' })` form yield a string of length 0,
 * so `expect(css).toContain(…)` fails for the wrong reason and every
 * `not.toContain(…)` beside it passes over nothing. A test that cannot see its
 * subject is worse than no test, so the subject picks the runner.
 *
 * ⚠️ AND THE PRECEDENT IS THE HOUSE'S OWN. `tests/js/search-modal-css.test.mjs`
 * is the same split for the same reason, one seam earlier, and
 * `tests/js/react-drag-marks-css.test.mjs` and `tests/js/mine-layout-css.test.mjs`
 * are both stylesheet contracts for code that is React or TypeScript.
 *
 * All five questions are carried over from `tasks-row-cursor.test.mjs`
 * unchanged, assertion for assertion: they are about `resources/css/app.css`,
 * `resources/css/gantt.css` and `resources/css/app-drawer.css`, none of which
 * the port touched.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// `app.css` imports `shared/mine.css` first; read the two as the cascade does.
const css = (readFileSync("resources/css/shared/mine.css", "utf8") + readFileSync("resources/css/app.css", "utf8"));

/**
 * ⚠️ RETIRED, NOT SILENTLY DROPPED. UIkit's ring-suppression rule this test
 * used to pin — `#tasks-drawer[tabindex="-1"]:focus` in `app-drawer.css`,
 * `:147-150` before round 6's sweep — went with the rest of the drawer's
 * dead CSS. Re-pointing it needs a live surface with the same TWO things
 * together: a container wearing `tabindex="-1"` that UIkit itself calls
 * `.focus()` on. There is not one. `web/cursor/row.ts`'s `land()` never
 * focuses `#tasks-drawer` any more — its own docblock says why: "UIkit
 * focuses the off-canvas container itself, so fencing the ARROWS there
 * killed the whole feature" — and the React panel that replaced the
 * off-canvas, `TaskPanelHost.tsx`, moves focus with
 * `overlay?.querySelector(FOCUSABLE)?.focus()`, where `FOCUSABLE` is
 * `[tabindex]:not([tabindex="-1"])`: a real control inside the panel, never
 * the panel's own root. No container both wears `tabindex="-1"` and is the
 * thing UIkit (or React) focuses directly, so there is nothing left for a
 * ring-suppression rule to protect.
 *
 * What this asserts instead: the drawer's id is gone from its own
 * stylesheet outright, not just this one rule — proof the retirement is the
 * whole drawer leaving, not a scoped cut that happened to take the ring fix
 * with it by accident.
 *
 * ⚠️ COMMENTS STRIPPED FIRST. The file's own top-of-file note (this file's
 * new header, round 6) explains the retirement in prose and names
 * `#tasks-drawer` while doing it — a literal search over the raw text would
 * fail on its own explanation.
 */
test("the drawer's own focus-ring fix is retired with the drawer, not dropped by accident", () => {
  const drawerCss = readFileSync("resources/css/app-drawer.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  assert.ok(!drawerCss.includes("#tasks-drawer"));
});

/**
 * ⚠️ THE CLASS-LESS ROW HAS A RULE TO RECEIVE THE CLASS WITH. `is-open` on a
 * node no selector reaches is a highlight nobody sees; react-native-web writes
 * this row's background inline, which is why the tint is !important here and
 * nowhere near it. The module's half — that `peerFor()` reads both spellings —
 * is asserted in `cursor/__tests__/row.test.ts`, against the running module.
 */
test("the class-less today row has a rule to receive the open class with", () => {
  assert.match(css, /\[data-today-row\]\.is-open \{ background: var\(--accent-tint\) !important; \}/);
});

/** The stylesheet's half — a peer that is open has to look it. */
test("the today row has an open state of its own", () => {
  assert.match(css, /\.tasks-today-row\.is-open \{/);
});

/**
 * ⚠️ THE BACKGROUND GOES ON THE CELLS. `.tasks-row--child > td` paints per
 * cell, and a `<tr>` background loses to a `<td>` one at every specificity — so
 * a selected sub-task row would have shown no selection at all.
 */
test("both states are painted, and on the cells", () => {
  assert.ok(css.includes(".tasks-row.is-cursor > td"));
  assert.ok(css.includes(".tasks-row.is-open > td"));

  // Home's rows are divs wearing the same class and have no cells.
  assert.ok(css.includes(".tasks-home-row.is-cursor"));
  assert.ok(css.includes(".tasks-home-row.is-open"));
});

/**
 * ⚠️ AND A TIMELINE BAR WEARS `.tasks-row` TOO — deliberately, it is how every
 * delegated handler in the product finds all four shapes — so the arrows reach
 * one. It has no cells either, and the two rules above paint cells, so without
 * a pair of its own the cursor moved with nothing on screen to follow.
 */
test("a timeline bar is painted too, and with an outline", () => {
  const gantt = readFileSync("resources/css/gantt.css", "utf8");

  assert.ok(gantt.includes(".tasks-gantt-bar.is-cursor"));
  assert.ok(gantt.includes(".tasks-gantt-bar.is-open"));

  // ⚠️ NOT A box-shadow. `.tasks-gantt-bar.is-overdue` is already one, and the
  // second would replace the first rather than sit beside it.
  const at = gantt.indexOf(".tasks-gantt-bar.is-cursor");

  assert.ok(gantt.slice(at, at + 200).includes("outline:"));
});
