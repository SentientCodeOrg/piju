import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// ⚠️ WHAT THIS FILE IS NOW, AND WHAT IT WAS. The quick-add box refuses to
// repaint the space behind it — a task added over the top of a board may match
// none of its filters — and announces `tasks:task-created` instead, leaving
// each screen to decide. `created-live.js` was that decision for the four screens that were
// not the front page, and it was deleted with `my-tasks.blade.php`: the screens
// it served are React now and make the decision themselves, through
// `useMineLive.ts` and `useLive.ts`.
//
// Everything this file used to drive — one event provokes exactly one refresh,
// the refresher is read at event time, a page with none is left alone — went
// with that module and is covered on the React side by those hooks' own tests.
// What is left is the part that spans both worlds and can still break: the
// EVENT NAME, which is a literal at both ends.
//
// ⚠️ THE NAME IS THE CONTRACT, spelled as a literal on both sides the way
// view-refresh.js's own `tasks:view-redrawn` is. Reading it off the other's
// exports would throw on a page that never loaded it — which is exactly why a
// rename is the failure this guards, and why two modules that never import each
// other still have to agree on a string nothing type-checks.
//
// ⚠️ THE DISPATCHER MOVED IN ROUND 4b-ii AND THE QUESTION DID NOT. The
// announcement was `web/quickAdd/box.ts`'s until the commit that flipped the
// box to React deleted that file; `web/chrome/quickAddStore.ts` makes it now,
// from the two places box.ts did — the single add and the many-lines send — and
// the listeners did not move. So this file reads the STORE. Both ends are still
// two literals in two trees with nothing joining them up, which is the whole
// reason for the assertion.

const EVENT = "tasks:task-created";

test("quick add announces the name the React screens listen for", () => {
  const store = readFileSync("resources/js/web/chrome/quickAddStore.ts", "utf8");

  assert.match(store, new RegExp("new CustomEvent\\('" + EVENT + "'"));

  // The listener moved from created-live.js to the React live hooks. Both name
  // it in LIVE_EVENTS, and useMineLive.ts binds it directly — the successor to
  // the `bound()` assertion this test used to make against the vanilla module.
  const mine = readFileSync("resources/js/web/app/mine/useMineLive.ts", "utf8");
  const home = readFileSync("resources/js/web/app/home/useLive.ts", "utf8");

  assert.ok(
    mine.includes("document.addEventListener('" + EVENT + "'"),
    "useMineLive.ts no longer binds the name web/chrome/quickAddStore.ts dispatches",
  );
  assert.ok(
    mine.includes("document.removeEventListener('" + EVENT + "'"),
    "useMineLive.ts binds the event without unbinding it",
  );

  // ⚠️ CHECKED IN THE ARRAY ITSELF, NOT ANYWHERE IN THE FILE. A bare
  // `mine.includes("'" + EVENT + "'")` is already true of line 39's own
  // `document.addEventListener('tasks:task-created'` match above — the
  // literal appears there whether or not LIVE_EVENTS still names it, so that
  // check could never fail on its own and was not testing what its message
  // claimed.
  //
  // ⚠️ AND IT IS WORTH PINNING HERE SPECIFICALLY, because
  // `useMineLive.test.ts:74`'s own `it.each(LIVE_EVENTS.filter(...))('listens
  // for %s', ...)` — the behavioural half of this — cannot catch the same
  // regression: dropping an entry from LIVE_EVENTS just generates one fewer
  // `it.each` case, which is silent, not a failure. This static check is the
  // one place a removal actually turns red.
  const mineLiveEvents = mine.match(/LIVE_EVENTS = \[([^\]]*)\]/);
  const homeLiveEvents = home.match(/LIVE_EVENTS = \[([^\]]*)\]/);

  assert.ok(mineLiveEvents, "useMineLive.ts's LIVE_EVENTS array has moved or is gone");
  assert.ok(homeLiveEvents, "useLive.ts's LIVE_EVENTS array has moved or is gone");
  assert.ok(
    mineLiveEvents[1].includes("'" + EVENT + "'"),
    "useMineLive.ts's LIVE_EVENTS drops " + EVENT,
  );
  assert.ok(
    homeLiveEvents[1].includes("'" + EVENT + "'"),
    "useLive.ts's LIVE_EVENTS drops " + EVENT,
  );
});

test("plan-with-ai announces the same name, not a spelling of its own", () => {
  // The other dispatcher, and still asserted by name rather than imported: two
  // files spell it and nothing joins them up.
  //
  // ⚠️ THE SUBJECT MOVED, THE QUESTION DID NOT. This read
  // `resources/js/web/planWithAi.ts` until round 6 (2026-09-18) deleted it —
  // that module gated on `#tasks-aiplan-modal`, which nothing has rendered
  // since the React cutover, so its dispatch could never fire. The live
  // dispatcher is the host: `PlanWithAiHost.tsx:627`. Pointing this at the
  // file that actually runs is the whole value of the assertion; leaving it on
  // the dead one is how a suite goes green over a name nobody sends.
  const ai = readFileSync("resources/js/web/app/plan/PlanWithAiHost.tsx", "utf8");

  assert.match(ai, new RegExp("new CustomEvent\\('" + EVENT + "'"));
});
