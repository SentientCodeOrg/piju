import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

import { browserScript } from "./helpers/typescript.mjs";

/**
 * The view, drawn again by the server, and the three things that ride with it.
 *
 * ⚠️ THE SWAP REACHES PAST THE ROOT, AND THAT IS THE WHOLE OF WHAT THIS PINS.
 * view-refresh.js writes the view's own element from a fresh answer, but two
 * parts of a calendar are drawn OUTSIDE that element — the bar above the grid,
 * and the pile of undated work below it. app.partials.calendar closes
 * `.tasks-calendar` and then includes app.partials.undated, so the pile is a
 * sibling; a swap that stopped at the grid's closing tag left a task that had
 * been deleted, or moved to another space, still drawn under the grid and still
 * draggable onto a day.
 *
 * ⚠️ AND THE PILE CAN ARRIVE OR LEAVE, unlike the bar. The include is wrapped
 * in `@unless ($calendar->isYear())`, so "both documents have one" is false in
 * exactly the case a swap crosses that line.
 *
 * ⚠️ A FAKE DOM, NOT jsdom — this repository has no npm dependencies, and what
 * the swap touches is a handful of methods on a few nodes plus a parser. Stated
 * outright, which is also what pins WHICH nodes it may touch: a swap reaching
 * for a fifth one fails here. tests/js/tasks-calendar-redraw.test.mjs sets the
 * shape for calendar-span.js's own redraw.
 */
// ⚠️ THE PORT IS TYPESCRIPT NOW, resources/js/web/viewRefresh.ts (round 3) —
// browserScript() erases its types and hands its own publisher the fake
// window below, so `window.TasksViewRefresh` here is the object that file
// publishes in a browser, member for member. See that helper for why this is
// not an `import`.
const SOURCE = browserScript(readFileSync("resources/js/web/viewRefresh.ts", "utf8"));

/** One element, with only what the file under test asks of it. */
function element(attrs = {}) {
  const node = {
    tag: attrs.tag || "div",
    className: attrs.className || "",
    innerHTML: attrs.innerHTML || "",
    removed: false,
    children: [],
    dispatched: [],
    classList: {
      contains: (name) => node.className.split(/\s+/).includes(name),
    },
    querySelector: (selector) => (attrs.within || {})[selector] || null,
    dispatchEvent: (event) => node.dispatched.push(event),
    remove: () => {
      node.removed = true;
    },
    appendChild: (child) => {
      node.children.push(child);

      return child;
    },
  };

  return node;
}

/**
 * Load the IIFE over a page we control.
 *
 * @param {object} page What `document.querySelector` answers, by selector.
 * @param {object} served What the fetch's answer is to contain, by selector.
 * @param {object} [extra] Overrides onto the window — `fetch`, `location`.
 */
function load(page, served = {}, extra = {}) {
  const reloads = [];
  const appended = [];
  const imported = [];
  const answer = {
    querySelector: (selector) =>
      Object.prototype.hasOwnProperty.call(served, selector) ? served[selector] : null,
  };

  const window = {
    location: { href: "/10?view=calendar&month=2026-08", reload: () => reloads.push(1) },
    history: { replaceState: () => {} },
    fetch: () =>
      Promise.resolve({
        ok: served.ok !== false,
        text: () => Promise.resolve("<html></html>"),
      }),
    DOMParser: function () {
      return { parseFromString: () => answer };
    },
    CustomEvent: function (type, options) {
      return { type, detail: (options || {}).detail || null };
    },
    ...extra,
  };

  const dispatched = [];
  const document = {
    querySelector: (selector) =>
      Object.prototype.hasOwnProperty.call(page, selector) ? page[selector] : null,
    importNode: (node) => {
      imported.push(node);

      return node;
    },
    // ⚠️ NEW: adopt() dispatches ADOPTED_EVENT on `document` itself, not on
    // a root element the way settle() does — there is no root on the page
    // that calls adopt() at all. Recorded the same shape `element()`'s own
    // `dispatched` uses below, so a test can assert on `.type`.
    dispatchEvent: (event) => {
      dispatched.push(event);
    },
  };

  // ⚠️ `fetch` AND THE TWO CONSTRUCTORS AS PARAMETERS, NOT HUNG OFF THE WINDOW.
  // The file calls all three by bare name, so under `new Function` they would
  // resolve to Node's real globals — and Node's `fetch` refuses a relative url,
  // which is what a page's own address is. Naming them here shadows that for
  // this body alone; tests/js/tasks-menu.test.mjs makes the same bargain.
  new Function(
    "window",
    "document",
    "fetch",
    "DOMParser",
    "CustomEvent",
    SOURCE
  )(window, document, window.fetch, window.DOMParser, window.CustomEvent);

  return { api: window.TasksViewRefresh, reloads, appended, imported, dispatched, window, document };
}

const GRID = ".tasks-calendar";
const PILE = "[data-undated-block]";
const SCOPE = ".tasks-calendar-scope";

// ── the undated pile, all four ways ─────────────────────────────────────────

test("a pile on both sides takes the answer's contents and its class", async () => {
  const grid = element({ className: "tasks-calendar is-month" });
  const pile = element({ className: "tasks-undated-block", innerHTML: "<b>old</b>" });
  const { api, reloads } = load(
    { [GRID]: grid, [PILE]: pile },
    { [GRID]: element({ className: "tasks-calendar is-month" }), [PILE]: element({ className: "tasks-undated-block is-empty", innerHTML: "" }) }
  );

  await api.refresh();

  assert.strictEqual(pile.innerHTML, "");
  // ⚠️ `is-empty` is what keeps a pile with nothing in it off the page, so a
  // swap of the chips alone leaves an emptied one standing open under its
  // heading — calendar-span.js's own finding.
  assert.strictEqual(pile.className, "tasks-undated-block is-empty");
  assert.deepStrictEqual(reloads, []);
});

/**
 * ⚠️ THE YEAR DRAWS NO PILE. `@unless ($calendar->isYear())` in
 * app.partials.calendar, so a swap into it must take the one on screen away
 * rather than leave a list of undated work under a grid that has none.
 */
test("a pile the answer has not got is removed", async () => {
  const grid = element({ className: "tasks-calendar is-month" });
  const pile = element({ className: "tasks-undated-block" });
  const { api } = load(
    { [GRID]: grid, [PILE]: pile },
    { [GRID]: element({ className: "tasks-calendar is-year" }) }
  );

  await api.refresh();

  assert.strictEqual(pile.removed, true);
});

/** And out of the year again: the drop target has to come back. */
test("a pile the page has not got is appended to the scope", async () => {
  const grid = element({ className: "tasks-calendar is-year" });
  const scope = element({ className: "tasks-calendar-scope" });
  const fresh = element({ className: "tasks-undated-block" });
  const { api, imported } = load(
    { [GRID]: grid, [SCOPE]: scope },
    { [GRID]: element({ className: "tasks-calendar is-month" }), [PILE]: fresh }
  );

  await api.refresh();

  // ⚠️ THE SCOPE, NOT THE GRID: the pile is a SIBLING below the month, and the
  // grid is what the drag engine treats as cells.
  assert.deepStrictEqual(scope.children, [fresh]);
  // ⚠️ importNode, because it belongs to the document DOMParser built.
  assert.deepStrictEqual(imported, [fresh]);
});

test("neither side having one is not an error", async () => {
  const grid = element({ className: "tasks-calendar is-year" });
  const { api, reloads } = load({ [GRID]: grid }, { [GRID]: element({ className: "tasks-calendar is-year" }) });

  await api.refresh();

  assert.deepStrictEqual(reloads, []);
});

/** A board and a list have no pile at all, and must not grow one. */
test("a view with no scope to append to leaves the page alone", async () => {
  const board = element({ className: "tasks-board" });
  const { api, imported } = load(
    { "#tasks-board": board },
    { "#tasks-board": element({ className: "tasks-board" }), [PILE]: element({}) }
  );

  await api.refresh();

  assert.deepStrictEqual(imported, [], "nothing is imported where there is nowhere to put it");
});

// ── the shared swap-or-reload ladder ────────────────────────────────────────

/**
 * ⚠️ THE ONE HOME FOR "WHAT HAPPENS WHEN THE SWAP IS NOT AVAILABLE". Five
 * callers had written that ladder out by hand, and the fifth invented its own.
 */
test("redrawOrReload swaps where the file is whole", async () => {
  const grid = element({ className: "tasks-calendar is-month" });
  const fresh = element({ className: "tasks-calendar is-month", innerHTML: "<b>cells</b>" });
  const { api, reloads } = load({ [GRID]: grid }, { [GRID]: fresh });

  api.redrawOrReload();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(grid.innerHTML, "<b>cells</b>");
  assert.deepStrictEqual(reloads, []);
});

/**
 * ⚠️ EXPORTED BEFORE THE GUARD, and this is what that buys. A browser with no
 * `fetch` loads the file and gets a `TasksViewRefresh` with no `redraw` on it —
 * so a caller testing for the OBJECT was never enough, which is precisely the
 * shape four of the five hand-written copies had.
 */
test("it exists, and reloads, on a page where the swap never armed", () => {
  const { api, reloads } = load({}, {}, { fetch: undefined });

  assert.strictEqual(typeof api.redrawOrReload, "function");
  assert.strictEqual(api.redraw, undefined, "the acting half stood down");

  api.redrawOrReload();

  assert.deepStrictEqual(reloads, [1]);
});

/** And a page with no view root at all falls to the same floor. */
test("no root to swap is a reload, not a rejection nobody catches", async () => {
  const { api, reloads } = load({}, {});

  api.redrawOrReload();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepStrictEqual(reloads, [1]);
});

// ── adopt(): the door a React screen gets into the ladder above ────────────

/**
 * ⚠️ EXPORTED BEFORE THE GUARD, THE SAME AS redrawOrReload. adopt() touches
 * no `fetch` and no DOM API narrower than `document.dispatchEvent`, so a
 * page with no `fetch` at all — the same page `redrawOrReload` alone answers
 * for above — still gets a working door.
 */
test("adopt exists, and ADOPTED_EVENT is a real name, even where fetch never armed", () => {
  const { api } = load({}, {}, { fetch: undefined });

  assert.strictEqual(typeof api.adopt, "function");
  assert.strictEqual(typeof api.ADOPTED_EVENT, "string");
  assert.ok(api.ADOPTED_EVENT.length > 0);
});

test("adopt() dispatches ADOPTED_EVENT on document", () => {
  const { api, dispatched } = load({}, {});

  // ⚠️ THE FILE ALREADY ANNOUNCED ITSELF AT LOAD — see READY_EVENT below —
  // so this counts what adopt() ADDS rather than the whole log. The count
  // used to be the whole log, and this line is what caught the new dispatch.
  const before = dispatched.length;

  api.adopt(() => {});

  assert.strictEqual(dispatched.length, before + 1);
  assert.strictEqual(dispatched[dispatched.length - 1].type, api.ADOPTED_EVENT);
});

/**
 * The other half of the handshake — a screen that mounted BEFORE this file.
 *
 * On an Inertia document the entries load `inertia.tsx` first and the
 * `app-layouts-admin-*` blocks that carry this file last, so a React screen's
 * mount effect runs while `window.TasksViewRefresh` is still undefined. It
 * looked once, found nothing and left a no-op behind — measured on a running
 * `/mine`, 2026-09-10, where `refresh()` answered "no view root" on a page
 * whose list had been mounted for minutes and the socket had never subscribed.
 */
test("the file announces itself at load, so a screen that mounted first can adopt late", () => {
  const { api, dispatched } = load({}, {});

  assert.strictEqual(typeof api.READY_EVENT, "string");
  assert.ok(api.READY_EVENT.length > 0);
  assert.strictEqual(dispatched.filter((event) => event.type === api.READY_EVENT).length, 1);
});

/**
 * And the synchronous half, for the direction the event cannot cover: a screen
 * that adopted before `live.js` bound its own listener. That file asks this
 * question once, at load, and subscribes on the spot when the answer is yes.
 */
test("adopted() says whether a screen is standing in for the root right now", () => {
  const { api } = load({}, {});

  assert.strictEqual(api.adopted(), false);

  const dispose = api.adopt(() => {});

  assert.strictEqual(api.adopted(), true);

  dispose();

  assert.strictEqual(api.adopted(), false);
});

test("adopt() refuses anything that is not a function", () => {
  const { api } = load({}, {});

  assert.throws(() => api.adopt(undefined));
  assert.throws(() => api.adopt(null));
  assert.throws(() => api.adopt("reask"));
});

/**
 * ⚠️ THE WHOLE POINT: a rootless page that has adopted a screen gets THAT
 * screen's own answer from refresh(), not the rejection every rootless page
 * got before this door existed.
 */
test("refresh() hands off to the adopted reask when there is no root", async () => {
  const { api } = load({}, {});
  let calls = 0;

  api.adopt(() => {
    calls++;
  });

  await api.refresh();

  assert.strictEqual(calls, 1);
});

/** Nothing adopted is exactly today's behaviour: reject, and say why. */
test("still rejects 'no view root' when nothing has been adopted", async () => {
  const { api } = load({}, {});

  await assert.rejects(() => api.refresh(), /no view root/);
});

/**
 * ⚠️ "SETTLES WITH IT". A caller of refresh() — web/menu/row.ts's own
 * `.then()`/`.catch()` chain, among others — has to see the SAME outcome the
 * adopted reask itself has: resolved with whatever it resolved with,
 * rejected with whatever it rejected with.
 */
test("refresh() resolves with whatever the adopted reask resolves with", async () => {
  const { api } = load({}, {});

  api.adopt(() => "an Inertia visit's own return value");

  assert.strictEqual(await api.refresh(), "an Inertia visit's own return value");
});

test("refresh() rejects when the adopted reask's own promise rejects", async () => {
  const { api } = load({}, {});

  api.adopt(() => Promise.reject(new Error("visit failed")));

  await assert.rejects(() => api.refresh(), /visit failed/);
});

/**
 * ⚠️ A SYNCHRONOUS THROW REJECTS THE PROMISE, IT DOES NOT ESCAPE refresh()
 * ITSELF. refresh() always returns a Promise on every other path in this
 * file; a caller that only ever `.catch()`es it must not find the one branch
 * that throws instead.
 */
test("refresh() rejects, rather than throwing, when the adopted reask throws", async () => {
  const { api } = load({}, {});

  api.adopt(() => {
    throw new Error("boom");
  });

  await assert.rejects(() => api.refresh(), /boom/);
});

test("dispose() withdraws the registration; refresh() rejects again", async () => {
  const { api } = load({}, {});
  let calls = 0;
  const dispose = api.adopt(() => {
    calls++;
  });

  dispose();

  await assert.rejects(() => api.refresh(), /no view root/);
  assert.strictEqual(calls, 0);
});

/** One per document, last call wins — the same rule a later adopt() states. */
test("a later adopt() replaces an earlier one", async () => {
  const { api } = load({}, {});
  let firstCalls = 0;
  let secondCalls = 0;

  api.adopt(() => {
    firstCalls++;
  });
  api.adopt(() => {
    secondCalls++;
  });

  await api.refresh();

  assert.strictEqual(firstCalls, 0);
  assert.strictEqual(secondCalls, 1);
});

/**
 * ⚠️ AND AN OLD DISPOSER CANNOT CLEAR A NEWER REGISTRATION. React 18's
 * development mode runs an effect's cleanup and then a fresh setup for the
 * SAME mount; a disposer that unconditionally nulled the slot would let the
 * first cleanup clear the SECOND screen's adoption.
 */
test("a stale disposer does not clear a registration that replaced it", async () => {
  const { api } = load({}, {});
  let calls = 0;
  const disposeFirst = api.adopt(() => {});

  api.adopt(() => {
    calls++;
  });

  disposeFirst();

  await api.refresh();

  assert.strictEqual(calls, 1, "the second adoption is still in effect");
});

/**
 * ⚠️ AN ADOPTION BEATS A ROOT, AND THIS TEST USED TO PIN THE REVERSE. It read
 * "a page WITH a root ignores anything adopted and swaps as it always did",
 * on the stated ground that "a React screen owns no element any ROOTS selector
 * finds." `packages/ui/components/app/mine/MineBoardView.tsx` renders
 * `<View id="tasks-board">` — deliberately, because board-dnd.js,
 * board-columns.js and BoardHost.tsx all reach the board through
 * `document.getElementById('tasks-board')` — so on React `/mine?view=board`
 * that ground was never true, rootOf() found REACT's node, and this file
 * fetched a document in order to write foreign markup into it.
 *
 * ⚠️ BOTH HALVES ARE ASSERTED ON PURPOSE. "It called the reask" alone would
 * pass for a version that called the reask AND went on to fetch and swap; "it
 * did not swap" alone would pass for a version that did nothing at all. The
 * fetch never happening and the node's markup being byte-identical afterwards
 * are two different failures, and a revert has to get past both.
 */
test("an adopted re-ask beats a root: nothing is fetched, and the root's own markup is untouched", async () => {
  const board = element({ className: "tasks-board", innerHTML: "<b>what React drew</b>" });
  const fetches = [];
  const { api, reloads } = load(
    { "#tasks-board": board },
    { "#tasks-board": element({ className: "tasks-board is-stale", innerHTML: "<b>the server's answer</b>" }) },
    {
      fetch: function () {
        fetches.push(Array.prototype.slice.call(arguments));

        return Promise.resolve({ ok: true, text: () => Promise.resolve("<html></html>") });
      },
    }
  );
  let calls = 0;

  api.adopt(() => {
    calls++;
  });

  await api.refresh();

  assert.strictEqual(calls, 1, "the screen that claimed its own redraw was asked");
  assert.deepStrictEqual(fetches, [], "no document was asked for");
  assert.strictEqual(board.innerHTML, "<b>what React drew</b>", "React's own node was not written into");
  assert.strictEqual(board.className, "tasks-board", "nor was its class");
  assert.deepStrictEqual(reloads, []);
});

/**
 * ⚠️ AND THE OTHER SIDE OF THE SAME CONDITION: A ROOT WITH NOTHING ADOPTED
 * STILL FETCHES AND STILL SWAPS. The assertion is the swap itself, not the
 * absence of a throw — a refresh() that quietly did nothing would satisfy
 * "did not reload" and leave the view a change behind for ever.
 */
test("a page with a root and nothing adopted fetches, and writes the answer in", async () => {
  const grid = element({ className: "tasks-calendar is-month", innerHTML: "<b>old cells</b>" });
  const fetches = [];
  const { api, reloads } = load(
    { [GRID]: grid },
    { [GRID]: element({ className: "tasks-calendar is-month is-fresh", innerHTML: "<b>new cells</b>" }) },
    {
      fetch: function () {
        fetches.push(Array.prototype.slice.call(arguments));

        return Promise.resolve({ ok: true, text: () => Promise.resolve("<html></html>") });
      },
    }
  );

  await api.refresh();

  assert.strictEqual(fetches.length, 1, "the server was asked");
  assert.strictEqual(grid.innerHTML, "<b>new cells</b>");
  assert.strictEqual(grid.className, "tasks-calendar is-month is-fresh");
  assert.deepStrictEqual(reloads, []);
});

/**
 * ⚠️ AND A WITHDRAWN ADOPTION PUTS A ROOTED PAGE BACK ON THE SWAPPING PATH.
 * The disposer is a screen's unmount; `adoptedReask` is one slot per document,
 * so a page that still has markup of ours after the screen has gone must go on
 * being swapped rather than silently stop redrawing.
 */
test("dispose() gives a rooted page its swap back", async () => {
  const grid = element({ className: "tasks-calendar is-month", innerHTML: "<b>old cells</b>" });
  const { api } = load(
    { [GRID]: grid },
    { [GRID]: element({ className: "tasks-calendar is-month", innerHTML: "<b>new cells</b>" }) }
  );
  let calls = 0;
  const dispose = api.adopt(() => {
    calls++;
  });

  await api.refresh();

  assert.strictEqual(calls, 1);
  assert.strictEqual(grid.innerHTML, "<b>old cells</b>", "the adoption held the swap off");

  dispose();

  await api.refresh();

  assert.strictEqual(calls, 1, "the withdrawn reask was not called again");
  assert.strictEqual(grid.innerHTML, "<b>new cells</b>", "and the root is swapped again");
});

/**
 * ⚠️ AND THE LADDER ABOVE INHERITS THIS FOR FREE. redrawOrReload() calls
 * redraw(), which is refresh().catch(reload) — with something adopted and
 * resolving, the reload this test used to prove never fires.
 */
test("redrawOrReload() uses the adopted reask instead of falling back to reload", async () => {
  const { api, reloads } = load({}, {});
  let calls = 0;

  api.adopt(() => {
    calls++;
  });

  api.redrawOrReload();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(reloads, [], "no fallback reload once something is adopted");
});

// ── the callers ─────────────────────────────────────────────────────────────

/**
 * ⚠️ ONE LADDER, AND THE CLASS OF CALLER IS NOW ONE FILE. It was four:
 * `list-sections.js`, `list-inline.js`, `task-create.js` and
 * `complete-toggle.js`. The first three served `my-tasks.blade.php` alone and
 * went with it; the fourth survives because `inertia.tsx`'s `import.meta.glob`
 * reaches it through `resources/js/web/complete.ts` — and it is TypeScript now,
 * `resources/js/web/completeToggle.ts`, which is why the path below is not the
 * one this paragraph names.
 *
 * ⚠️ THE RULE IS NOT "NOBODY CALLS redraw()", AND MUST NOT BE WIDENED INTO IT.
 * `web/offline/offline.ts` and `web/taskUndo.ts` call
 * `TasksViewRefresh.redraw()` legitimately and always have — they are not
 * members of this class. (`task-drawer.js` was a third such caller until round
 * 5 deleted it, 2026-09-18; its going narrows the exempt set, never the rule.) What this pins is narrower: a caller that wants "redraw
 * if you can, otherwise reload" must ASK the ladder for that decision rather
 * than reimplementing it by calling `redraw()` and bolting its own fallback on.
 * Deriving the list by grepping for `redrawOrReload` would rope in the React
 * callers (`ListHost.tsx`, `timelineDrag.ts`), which reach it through a
 * different path and are not what this test was written to guard.
 *
 * A one-member list is a weaker test than a four-member one, and that is an
 * honest consequence of the deletion rather than something to paper over by
 * inventing members.
 */
test("every caller asks through the shared ladder, not its own copy", () => {
  const callers = [
    "resources/js/web/completeToggle.ts",
  ];

  callers.forEach((path) => {
    const code = readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((line) => !/^\s*\/\//.test(line))
      .join("\n");

    assert.ok(
      code.includes("window.TasksViewRefresh.redrawOrReload()"),
      `${path} asks through the shared ladder`
    );
    assert.ok(
      !code.includes("window.TasksViewRefresh.redraw()"),
      `${path} keeps no copy of the ladder`
    );
  });
});

/**
 * ⚠️ web/menu/row.ts IS THE ONE CALLER THAT CANNOT USE IT. The helper swallows its
 * own failure — that is what makes it a one-liner everywhere else — and that
 * path has a sentence to place on each side of the failure: said out loud where
 * the document lives, left in storage where it does not.
 */
test("the menu keeps its own arrangement, and says why", () => {
  const menu = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.ok(menu.includes("win.TasksViewRefresh.refresh().then("));
  assert.ok(
    menu.includes("refresh() AND NOT redrawOrReload()"),
    "the exception is stated where it is taken"
  );
});
