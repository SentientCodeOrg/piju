/**
 * The stylesheet rules the offline surfaces depend on, and cannot see.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE VITEST CANNOT READ A STYLESHEET, and the failure
 * mode is silence. The module's own suite is
 * `resources/js/web/offline/__tests__/offline.test.ts` now — the Phase 8 port
 * moved `resources/js/app/offline.js` to `resources/js/web/offline/offline.ts`,
 * and every behavioural question in `tests/js/tasks-offline.test.mjs` went with
 * it. These did not, because `vitest.config.ts` leaves `css` at its default
 * `false`: a `?raw` import of a `.css` file is short-circuited before the raw
 * transform is reached and answers with the EMPTY STRING, so
 * `expect(css).toContain(…)` fails for the wrong reason and every
 * `not.toContain(…)` beside it passes over nothing. `73f499ed` measured that
 * and paid for it; `tests/js/row-cursor-css.test.mjs` and
 * `tests/js/search-modal-css.test.mjs` are the same split for the same reason.
 *
 * All three questions are carried over from `tasks-offline.test.mjs`
 * unchanged, assertion for assertion. The third is the CSS half of that file's
 * "only the refusal is pressable, and it says so in markup and in CSS" — its
 * four markup halves are in the vitest, which names this file for the rest.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

const CSS = "resources/css/app-offline.css";

test("the marker has a stylesheet, and the pill does not fight uikit for display", () => {
    // uikit.min.css ships [hidden]{display:none!important}; a display rule of
    // our own on an element toggled by `hidden` is a fight nothing needs.
    const css = readFileSync(CSS, "utf8");

    assert.ok(css.includes(".is-outbox-pending"));
    assert.ok(css.includes(".tasks-outbox-pill"));
    assert.ok(!/\.tasks-outbox-pill\s*\{[^}]*\bdisplay\s*:/.test(css), "no display on the toggled element");
});

test("the cursor agrees with the one tone that is pressable", () => {
    // `pending` and `parked` describe a queue that empties itself and answer no
    // press; `dead` opens the tray. A pointer cursor on the other two would
    // promise a control that does nothing.
    const css = readFileSync(CSS, "utf8");

    assert.ok(css.includes('[data-tone="danger"] { cursor: pointer; }'));
});

test("the tray has a stylesheet, and its layout is on a wrapper inside it", () => {
    // uikit.min.css ships `[hidden]{display:none!important}`. The panel is
    // toggled by `hidden`, so the flex layout lives on `__inner` — the same
    // rule a UIkit drop follows, which keeps its widths on the drop and its
    // layout on a child.
    const css = readFileSync(CSS, "utf8");

    assert.ok(css.includes(".tasks-conflict-tray {"));
    assert.ok(!/\.tasks-conflict-tray\s*\{[^}]*\bdisplay\s*:/.test(css), "no display on the toggled element");
    assert.ok(/\.tasks-conflict-tray__inner\s*\{[^}]*display:\s*flex/.test(css));
});
