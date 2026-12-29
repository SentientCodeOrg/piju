import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

/**
 * The `--agenda-hour`/`--agenda-hour-base` contract `resources/css/app.css`
 * makes to whatever reads it back with `getComputedStyle`.
 *
 * ⚠️ RECOVERED FROM THE DELETED `tests/js/tasks-agenda-zoom.test.mjs`
 * (`git show b2aced05^:tests/js/tasks-agenda-zoom.test.mjs`). That file was
 * deleted whole as one of "34 files whose only subject was a deleted
 * module" — true of nine of its thirteen tests, which pinned
 * `agenda-zoom.js`/`zoom-stepper.js` (the vanilla zoom UI, gone with
 * `my-tasks.blade.php`) or a mix of that module and `agenda.js`. It was NOT
 * true of the four tests recovered below: their subject was always the
 * stylesheet, never the module that used to sit beside it, and the
 * stylesheet is very much still here — read back by the React `/mine`
 * calendar. (The sentence that stood here also named "the surviving vanilla
 * `agenda.js`, which `resources/js/web/drawer.ts` still `import()`s": that
 * file was deleted in round 3 of the Phase 8 port and the loader no longer
 * names it, so the stylesheet's only readers are the two below.)
 *
 *   - `resources/js/web/app/mine/agendaDrag.ts`'s `hourHeightOf()` parses
 *     `--agenda-hour`.
 *   - `resources/js/web/app/mine/useMineAgendaZoom.ts`'s `readBaseHeight()`
 *     parses `--agenda-hour-base`.
 *
 * Both guard with `declared > 0` and silently fall back to a literal 96 —
 * so a declaration `parseFloat` cannot read (`calc(...)`, `clamp(...)`,
 * `min()`, a unitless number) does not crash anything. It just makes every
 * pointer-Y→minute mapping on the day clock wrong, quietly, on whatever
 * viewport actually needed the non-default value. Nothing in `tests/` caught
 * that between the deletion and this recovery (`grep -rn "agenda-hour"
 * tests/` found one comment, no assertion).
 */
// `app.css` imports `shared/mine.css` first; read the two as the cascade does.
const css = (readFileSync("resources/css/shared/mine.css", "utf8") + readFileSync("resources/css/app.css", "utf8"));

// ⚠️ TWO PROPERTIES FOR ONE HEIGHT. `--agenda-hour` is what both readers
// above measure against and what a zoom overwrites inline (vanilla's
// `agenda.classList`-driven `style.setProperty`, batch T's
// `useMineAgendaZoom.ts`); `--agenda-hour-base` is what the stylesheet draws
// underneath, kept readable so the zoom has something to be a factor OF.
// Collapsed into one property, the first zoom press would have destroyed
// whatever base the viewport drew with no way to read it back.
test("the hour is a property with a base underneath it", () => {
  assert.match(css, /--agenda-hour-base:\s*96px;/);
  assert.match(css, /--agenda-hour:\s*var\(--agenda-hour-base\);/);
});

// ⚠️ AND THE PHONE MOVES THE BASE, NOT THE HOUR — on BOTH scopes that draw
// one. Overriding `--agenda-hour` directly would be a rule the reader's own
// zoom silently outranks in one direction and can never reach in the other.
//
// `[data-mine-agenda-scope]` carries its own copy of this rule
// (`app.css:3209`) rather than inheriting the vanilla one — Tier A wears no
// classes, so `.tasks-calendar.is-day`/`.tasks-agenda-days` cannot reach it —
// and `useMineAgendaZoom.ts`'s own docblock states the dependency: "Batch
// T's CSS must declare `--agenda-hour-base` on this selector... for anything
// here to have a real number to multiply."
test("the phone's taller hour is written on the base, on every scope that draws one", () => {
  assert.match(
    css,
    /\.tasks-calendar\.is-day \{ --agenda-gutter: 46px; --agenda-hour-base: 104px; \}/,
  );
  assert.match(
    css,
    /\[data-mine-agenda-scope\] \{ --agenda-gutter: 46px; --agenda-hour-base: 104px; \}/,
  );
});

// ⚠️ EVERY DECLARATION OF IT MUST STILL parseFloat. Both readers divide by
// the computed `--agenda-hour` on every drag their screen offers, and an
// unregistered custom property computes to its token stream with var()
// substituted — so a plain length and a bare `var()` reference both come
// back as e.g. "96px" and both parse, while ANY function around them does
// not. `calc(96px * 1.4)` is NaN, which both `hourHeightOf()` and
// `readBaseHeight()`'s `declared > 0` guard turns into a silent fallback
// rather than a crash — exactly the failure that stays green without this.
//
// ⚠️ AND THE ALLOW-LIST IS THE TEST, not a ban on `calc(`. Banning one
// spelling passes `min()`, `clamp()`, `round()` and a unitless number, each
// of which breaks the same divisor the same way.
test("every hour declaration is something parseFloat can read", () => {
  // `--agenda-hour:` and not `--agenda-hour-base:` — the boundary matters,
  // because the base is allowed to be anything this one is.
  const declarations = [...css.matchAll(/--agenda-hour\s*:\s*([^;]+);/g)].map(
    (match) => match[1].trim(),
  );

  assert.strictEqual(declarations.length > 0, true, "nothing declares --agenda-hour");

  for (const value of declarations) {
    assert.match(
      value,
      /^(\d+(\.\d+)?px|var\(\s*--[a-z0-9-]+\s*\))$/,
      `--agenda-hour: ${value} is not a plain length or a bare var()`,
    );
  }
});

// ⚠️ A ZOOM IS NOT ANIMATED BY THE FOLD'S TRANSITION — batch T's own rule.
// The deleted file's version of this test pinned the VANILLA fold guard
// (`.tasks-agenda.is-zooming [data-band="early"/"late"]`), which nothing
// live writes any more: `agenda-zoom.js` was the only thing that ever added
// `.is-zooming`, and it is gone with `zoom-stepper.js`. Recovering that
// selector verbatim would have pinned dead CSS — a rule nothing can ever
// trigger, so nothing here could ever have caught it breaking either.
//
// `useMineAgendaZoom.ts`'s own docblock names the live replacement:
// `data-mine-agenda-zooming` "replaces vanilla's
// `agenda.classList.add('is-zooming')`/`.remove(...)`" as "the CSS hook a
// fold's own collapse transition must be suppressed against while a zoom is
// landing." Without the rule below, the two folded bands (the only rows
// carrying a height transition) would slide over a quarter-second while a
// zoom resizes every other row and block instantly underneath them.
/**
 * ⚠️ RE-HOMED FROM THE DELETED `tests/js/tasks-agenda.test.mjs` ("the reveal
 * stands down on a stacked planner"), THE STYLESHEET HALF. That test grepped
 * `agenda.js` for `canvas.hasAttribute('data-planner') &&
 * window.matchMedia('(max-width: 959px)').matches`; the file is gone and the
 * rule crossed into `web/app/plan/ClockHost.tsx`'s own `stackedPlanner`
 * intact. Its own docblock carries the measurement — below 960px the planner
 * stacks head → week → backlog → clock in one column, so revealing the
 * now-line on load buried every planning tool above the viewport (981px of it
 * on a 375px pane) — and the rule it must agree with: "the guard's breakpoint
 * must be the same 960 the sticky rules gate on; if one moves, both move."
 *
 * `ClockHost.test.tsx` asks the behavioural half (the reveal really does stand
 * down, and the host really does ask for that width). This is the half that
 * needs the stylesheet, which that runner cannot read as text.
 */
test("the planner's reveal guard asks the same width the stylesheet stacks at", () => {
  const host = readFileSync("resources/js/web/app/plan/ClockHost.tsx", "utf8");
  const asked = host.match(/matchMedia\?\.\('\(max-width: (\d+)px\)'\)/);

  assert.ok(asked, "ClockHost.tsx no longer gates its reveal on a width at all");

  const width = asked[1];

  assert.ok(
    css.includes(`@media (max-width: ${width}px)`),
    `ClockHost.tsx stands the reveal down below ${width}px and app.css stacks the planner at some other width — one of the two has moved`,
  );

  // And the pair is the 960 the measurement was taken at, stated so a matched
  // pair that BOTH moved is still a decision somebody has to make on purpose.
  assert.strictEqual(width, "959");
});

test("a zoom is not animated by the fold's transition", () => {
  assert.match(
    css,
    /\[data-mine-agenda-zooming\] \[data-mine-agenda-block\],\s*\n\[data-mine-agenda-zooming\] \[data-mine-agenda-hour\],\s*\n\[data-mine-agenda-zooming\] \[data-mine-agenda-now\] \{ transition: none; \}/,
  );
});
