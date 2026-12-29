import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * Where the docked panel's grip is drawn, and what it is called.
 *
 * ⚠️ THE FEATURE IS ALIVE AND THIS FILE'S SUBJECT IS NOT, AND NOW NEITHER IS
 * ANY FILE ITS OLD SUBJECT NEEDED. It used to be a contract between four
 * files — `resources/js/app/drawer-resize.js` wrote one custom property,
 * `app-shell.css` was what that property MEANT on both sides of the seam,
 * `task-drawer.blade.php` had to put the grip in the box that is actually the
 * panel's width, and `task-place.js` decided the panel was docked at all. All
 * four are gone: the Blade partial at work surfaces page 13f,
 * `resources/js/app/task-drawer.js` beside it in round 5 (2026-09-18), and
 * `drawer-resize.js` itself with `task-place.js` in round 6 (2026-09-18) —
 * both had been orphaned the same way since page 10 (`#tasks-drawer` never
 * rendered, so `drawer-resize.js`'s IIFE bailed at its own guard on every
 * document it ever ran on) and round 6 confirmed neither had a reader left
 * before deleting them. `git show 39da4fac:resources/js/app/drawer-resize.js`
 * has the file verbatim, the last commit in which it stands.
 *
 * ⚠️ AND ITS SUCCESSOR IS TESTED WHERE IT LIVES, WHICH IS THE POINT OF RETIRING
 * TWENTY-EIGHT OF THIS FILE'S THIRTY CASES. `web/app/task/place.ts` is a
 * line-for-line port of the pure arithmetic — the same `MIN_WIDTH` 360,
 * `MAX_WIDTH` 900, `MIN_PANE` 320, `DEFAULT_WIDTH` 480, `WIDTH_STEP` 16 and
 * the same `app.drawer.split-width` key — and `place.test.ts` asks every one
 * of the ten clamp/storage/seed questions this file used to. The interactive
 * half, which had NO coverage at all on either side of the port, is
 * `TaskPanelHost.tsx`'s `onGripPointerDown`/`onMove`/`settle`/`onGripKeyDown`/
 * `onGripDoubleClick`, and round 5 wrote the eighteen missing cases against it
 * in `web/app/task/__tests__/TaskPanelHost.test.tsx` — the window re-clamp in
 * both directions, storage on release only, the drag's direction, a cancelled
 * drag, a release off the grip, the ceiling taken once at the press, the
 * primary-button guard, the double-click and Enter resets, the arrow/Home/End
 * keys, the held-arrow debounce, the ARIA floor and ceiling, and the three CSS
 * facts (`task-panel.css`'s `touch-action`, its resizing rules, and the seed
 * agreeing with `app-shell.css`). Those read `task-panel.css`, the LIVE
 * stylesheet; the `.tasks-drawer-grip` rules in `app-shell.css` that this file
 * used to read apply to markup nothing renders.
 *
 * What is left is the pair that only ever read `TaskPanelHost.tsx`.
 */
const panel = readFileSync("resources/js/web/app/task/TaskPanelHost.tsx", "utf8");
const en = readFileSync("lang/en/app.php", "utf8");

/**
 * ⚠️ A SIBLING OF THE SCROLLER, NOT A CHILD OF IT. Vanilla's
 * `.uk-offcanvas-bar` carried `overflow-y: auto` from uikit.min.css, so a
 * grip inside it scrolled away with the task's fields; `TaskPanelHost.tsx`'s
 * own `.piju-task-panel-scroll` is the same trap under a new name (its own
 * comment: "THE BODY SCROLLS HERE, NOT ON THE BOX") — the grip has to be the
 * box's own child, drawn before that scroller, not inside it.
 */
test("the grip sits in the box that is the panel's width", () => {
  const grip = panel.indexOf('className="piju-task-panel-grip"');
  const scroll = panel.indexOf('className="piju-task-panel-scroll"');

  assert.ok(grip > -1, "the panel must render a grip");
  assert.ok(scroll > -1, "the panel must render the scrolling body");
  assert.ok(grip < scroll, "and it must come before the scroller, not inside it");
});

/**
 * ⚠️ THE `js` GROUP COPY, NOT THE ROOT ONE. `PijuT`/`t()` reaches only the
 * `js` group of `lang/{locale}/app.php` — the root key Blade's `__()` read is
 * gone with `task-drawer.blade.php`, and `TaskPanelHost.tsx`'s own top
 * docblock names this exact trap ("THE KEY HAS TO BE IN THE `js` GROUP, AND
 * THE SAME TRAP THE SIX `place_*` STRINGS FELL INTO IS THIS ONE'S") — fix
 * batch V5 duplicated `drawer_resize` into `js` for exactly this reason, so
 * checking the file merely `.includes()` the key would pass on the root copy
 * alone and miss the one `t()` can actually read.
 */
test("the grip is labelled in every locale, from the js group", () => {
  assert.ok(panel.includes("t('drawer_resize')"));

  for (const locale of ["en", "it", "es"]) {
    const source = locale === "en" ? en : readFileSync(`lang/${locale}/app.php`, "utf8");
    const jsGroup = source.slice(source.indexOf("'js' => ["));

    assert.ok(jsGroup.includes("'drawer_resize' =>"), `${locale}'s js group must translate it`);
  }
});
