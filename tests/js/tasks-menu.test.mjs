import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert";
import { loadsModule } from './helpers/vite-entries.mjs';
import { withTranslator } from './helpers/translations.mjs';
import { createDocument, el, fire, flush } from './helpers/dom.mjs';
import { browserScript, preludeOf } from './helpers/typescript.mjs';

// The browser IIFE, with a stubbed DOM. `document.body` is null, so it wires
// nothing up and leaves the pure helpers on window.
//
// ⚠️ `fetch` is passed as a PARAMETER, not hung off the window. The file calls
// it bare, so under `new Function` a bare `fetch` would resolve to Node's real
// global and the network calls in applyConvert/parentOptions would leave the
// test — naming it here shadows that for the whole body.
function load(extra = {}, fetch = undefined) {
  // ⚠️ `translate` IS NOT A WINDOW PROPERTY. The file reads its translator as
  // a bare global when its IIFE runs, so it has to be installed around the
  // evaluation below; a `t` spread onto this stub window reaches nothing.
  const { translate, ...rest } = extra;
  extra = rest;

  const window = {
    document: {
      body: null,
      documentElement: { lang: "en" },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    addEventListener: () => {},
    // Quick add's four priority ranks, which this file reads at render time.
    // See `QUICK_ADD_RANKS` below for where they come from and why the harness
    // is the one hanging them here.
    TasksQuickAdd: { RANKS: QUICK_ADD_RANKS },
    ...extra,
  };

  const run = () => {
    new Function(
      "window",
      "document",
      "fetch",
      // ⚠️ `web/planFor.ts` HOISTED IN AHEAD OF IT, which is what
      // `browserScript()`'s own docblock says a caller must do for a file that
      // imports names it then calls. `web/menu/row.ts` gained a real
      // `import { readAgendaPlanFor } from '../planFor';` when
      // `window.TasksAgenda.planFor` was retired; `browserScript()` BLANKS that
      // line, so without this the name would be an undeclared global and
      // `planTime()` a ReferenceError under `'use strict'`.
      //
      // ⚠️ WRAPPED IN AN IIFE THAT HANDS BACK ONE NAME, not concatenated
      // whole. That module also declares `setAgendaPlanFor`,
      // `forgetAgendaPlanFor` and a module-level `installed`; a second
      // declaration of any name this 6,800-line file already uses would be a
      // SyntaxError out of `new Function`, and this way exactly one binding
      // enters the scope. It is still the REAL module, evaluated — a stub
      // would be this harness agreeing with itself.
      planForPrelude() + overlayPrelude() + browserScript(readFileSync("resources/js/web/menu/row.ts", "utf8"))
    )(window, window.document, fetch);
  };

  translate ? withTranslator(translate, run) : run();

  return window.TasksMenu;
}

/**
 * The four priority ranks, read out of the module that owns the list.
 *
 * ⚠️ THE REAL ARRAY, NOT A HAND-WRITTEN COPY. `web/menu/row.ts:2094` draws
 * its priority flyout from `win.TasksQuickAdd.RANKS`, through a local type it
 * declares itself at `:234`, so a list written out here would agree with this
 * harness rather than with the one the page actually draws — and the digits it
 * carries are also what `rankWrite()` sends. `resources/js/ui/app/quickAdd/
 * quickAddCalc.ts` is where they live: Tier A, no DOM and no globals, so it is
 * evaluated with no stubs at all and `RANKS` comes straight out of the body.
 *
 * ⚠️ THE HARNESS HANGS IT ON THE WINDOW, WHICH `box.ts` USED TO DO ITSELF.
 * This suite loaded the whole 6,067-line quick-add box and let it publish
 * `window.TasksQuickAdd` past its own DOM guard; round 4b-ii deleted that file
 * and the publisher is `web/chrome/quickAddStore.ts` now — 2,900 lines with a
 * `fetch`, a `localStorage` and a seam import, none of which this file's
 * subject has anything to do with. Evaluating it here would make fifty menu
 * tests depend on that store's module scope.
 *
 * ⚠️ AND THE HALF THAT MOVES OUT OF VIEW IS PINNED WHERE IT LANDED, not
 * dropped. `resources/js/web/chrome/__tests__/quickAddStore.test.ts`'s
 * "publishes RANKS, the same four the priority menu draws" asserts
 * `seam()?.RANKS` is `quickAddCalc`'s array BY IDENTITY, and says in its own
 * words that it exists because a module that stops publishing it empties this
 * flyout on every board with no error anywhere. That file owns "the store
 * publishes them"; this one owns "the menu draws what is published".
 */
const QUICK_ADD_RANKS = new Function(
  browserScript(readFileSync("packages/ui/components/app/quickAdd/quickAddCalc.ts", "utf8"))
    + " return RANKS;",
)();

/**
 * `web/planFor.ts`'s own source, as one statement declaring exactly
 * `readAgendaPlanFor` — the name `web/menu/row.ts` imports and `planTime()`
 * calls. `browserScript()` BLANKS that import line, so without this the name
 * is an undeclared global and the first press of "Plan time…" is a
 * ReferenceError under `'use strict'`, not a failed assertion. See
 * `preludeOf()`'s own docblock for why it is an IIFE and not a concatenation.
 */
function planForPrelude() {
  return preludeOf(readFileSync("resources/js/web/planFor.ts", "utf8"), ["readAgendaPlanFor"]);
}
/**
 * `web/chrome/overlayInert.ts`'s own source, as one statement declaring
 * exactly the two names `web/menu/row.ts` imports from it —
 * `closeOverlayAround`, which `leaveModal()` calls to put a React overlay
 * away, and `OVERLAY_ROOTS`, the selector `openMenu()` resolves
 * `current.modal` with. Same bargain as `planForPrelude()` above:
 * `browserScript()` BLANKS the import line, so without this the first press
 * of a row that hands over to the page is a ReferenceError under `'use
 * strict'` rather than a failed assertion.
 */
function overlayPrelude() {
  return preludeOf(
    readFileSync("resources/js/web/chrome/overlayInert.ts", "utf8"),
    ["closeOverlayAround", "OVERLAY_ROOTS"],
  );
}


// A fetch that records what it was asked and always succeeds.
function recorder(body = { success: true }) {
  const calls = [];

  return {
    calls,
    fetch: (url, options) => {
      calls.push({ url, options, payload: options && options.body ? JSON.parse(options.body) : null });

      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    },
  };
}

const menu = load();
const actions = (items) => items.filter((item) => !item.separator).map((item) => item.action);

test("an editor is offered the acts that write", () => {
  const items = actions(menu.itemsFor({ canEdit: true, done: false, type: "task" }));

  assert.deepStrictEqual(items, [
    "duplicate", "follow-up", "complete", "convert", "boards", "pin", "day-priority", "snooze",
    "open", "open-focus", "new-tab", "new-window", "copy-link", "delete",
  ]);
});

// ⚠️ The rule the whole menu follows: what it offers is what the reader may do.
// Every page that draws a task says which, per row where there is no page-wide
// answer, so a viewer never meets a 403 they could have been spared.
test("a viewer is offered only the acts that read", () => {
  const items = actions(menu.itemsFor({ canEdit: false, done: false, type: "task" }));

  assert.deepStrictEqual(items, ["complete", "pin", "day-priority", "snooze", "open", "open-focus", "new-tab", "new-window", "copy-link"]);
});

test("a finished task offers to be reopened rather than completed", () => {
  const items = actions(menu.itemsFor({ canEdit: true, done: true, type: "task" }));

  assert.ok(items.includes("reopen"));
  assert.ok(!items.includes("complete"));
});

// An approval's three outcomes are not one button, so the menu hands over to
// the drawer instead of guessing which was meant.
test("an approval is answered, not completed", () => {
  const items = actions(menu.itemsFor({ canEdit: true, done: false, type: "approval" }));

  assert.ok(items.includes("approve"));
  assert.ok(!items.includes("complete"));
  assert.ok(!items.includes("reopen"));
});

test("the convert submenu ticks the kind it already is", () => {
  const items = menu.convertItems("milestone");

  assert.deepStrictEqual(
    items.map((item) => item.action),
    // ⚠️ THE LAST THREE ARE VERBS AMONG STATES: "Subtask" asks which task to
    // hang this one under, "Note" takes the work off the board, "Space" makes
    // a board out of it. None can carry a tick, because a task is never
    // already one of them.
    ["type:task", "type:milestone", "type:approval", "subtask", "note", "space"]
  );
  assert.strictEqual(items.find((item) => item.action === "type:milestone").current, true);
  assert.strictEqual(items.find((item) => item.action === "type:task").current, false);
});

test("a task with no kind is a task", () => {
  assert.strictEqual(menu.convertItems(undefined)[0].current, true);
});

// The file's own dialog, stubbed. It answers asynchronously, which is the
// whole difference from the `window.confirm` these call sites used to use — a
// declined conversion is now a promise carrying `null` rather than a `null`
// returned before the handler gets its next line.
function asker(agreed) {
  const asked = [];

  return { asked, TasksConfirm: { ask: (options) => { asked.push(options); return Promise.resolve(agreed); } } };
}

// ⚠️ ONE IMPLEMENTATION FOR TWO MENUS. The drawer's actions menu offers the
// same four rows as the right-click menu and reaches them through applyConvert,
// so a conversion asked about in one place is asked about in both.
test("converting to a milestone asks before it drops the start date", async () => {
  const recorded = recorder();
  const dialog = asker(false);
  const api = load(dialog, recorded.fetch);

  assert.strictEqual(await api.applyConvert("7", "type:milestone", "task"), null);
  assert.strictEqual(dialog.asked.length, 1);
  assert.strictEqual(recorded.calls.length, 0, "a declined warning must not write");
});

// ⚠️ THE COST IS ON THE PAGE, not glued to the end of the heading. It is the
// half a reader has to have read, and the dialog draws `costs` as bullets under
// the question rather than as a tooltip nobody on a touch screen ever sees.
test("the dropped start date is said as its own line", async () => {
  const recorded = recorder();
  const dialog = asker(false);
  const api = load(dialog, recorded.fetch);

  await api.applyConvert("7", "type:milestone", "task");

  assert.strictEqual(dialog.asked[0].costs.length, 1);
  assert.match(dialog.asked[0].costs[0], /start date/);
});

test("a milestone conversion the reader agreed to is sent", async () => {
  const recorded = recorder();
  const api = load(asker(true), recorded.fetch);

  await api.applyConvert("7", "type:milestone", "task");

  assert.strictEqual(recorded.calls.length, 1);
  assert.strictEqual(recorded.calls[0].url, "/items/7/type");
  assert.deepStrictEqual(recorded.calls[0].payload, { type: "milestone" });
});

// The warning is about LOSING a start date. A milestone has none to lose, and
// converting away from one takes nothing.
test("nothing is asked when no start date is at stake", async () => {
  const recorded = recorder();
  const dialog = asker(true);
  const api = load(dialog, recorded.fetch);

  await api.applyConvert("7", "type:milestone", "milestone");
  await api.applyConvert("7", "type:task", "milestone");
  await api.applyConvert("7", "type:approval", "task");

  assert.strictEqual(dialog.asked.length, 0);
  assert.strictEqual(recorded.calls.length, 3);
});

// ⚠️ `at: "end"` IS PART OF THE PAYLOAD, AND THIS ASSERTION WAS LEFT BEHIND BY
// THE COMMIT THAT ADDED IT (b85df6c6, "Convert to > Subtask names an end, and
// stops being answered 422"). A new parent's group has no neighbour on either
// side, and two nulls read to the server as "no place named at all" rather than
// "an empty group" — the same rule `subtaskMovePayload()` states for a drag.
// The suite went on failing unnoticed because `tests/js` is a node runner that
// `npm run test:web` does not reach.
test("a parent choice is sent as a number, since the endpoint takes an id", async () => {
  const recorded = recorder();
  const api = load({}, recorded.fetch);

  await api.applyConvert("7", "parent:42", "task");

  assert.strictEqual(recorded.calls[0].url, "/items/7/parent");
  assert.deepStrictEqual(recorded.calls[0].payload, { parent_task_id: 42, at: "end" });
});

// ⚠️ A refusal is an error, not a resolved promise. Both menus reload the page
// on success, and a reload after a refusal reads as "nothing happened".
test("a refusal rejects rather than resolving", async () => {
  const api = load({}, () => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ success: false, error: "Nope" }),
  }));

  await assert.rejects(api.applyConvert("7", "type:approval", "task"), /Nope/);
});

test("the parent options come from the server, and an empty answer is an empty list", async () => {
  const withOptions = load({}, () => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ options: [{ id: 3, title: "Parent" }] }),
  }));
  const withNothing = load({}, () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }));

  assert.deepStrictEqual(await withOptions.parentOptions("7"), [{ id: 3, title: "Parent" }]);
  assert.deepStrictEqual(await withNothing.parentOptions("7"), []);
});

// ⚠️ Flipped, not clamped. Clamping to the bottom edge puts the menu UNDER the
// pointer, so the release that opened it lands on the first item.
test("a menu that would run off the bottom opens upwards", () => {
  const spot = menu.position({ x: 100, y: 700 }, { width: 200, height: 300 }, { width: 1000, height: 800 });

  assert.strictEqual(spot.top, 400);
});

test("a menu that would run off the right opens leftwards", () => {
  const spot = menu.position({ x: 950, y: 100 }, { width: 200, height: 300 }, { width: 1000, height: 800 });

  assert.strictEqual(spot.left, 750);
});

test("it never opens flush against an edge", () => {
  const spot = menu.position({ x: 0, y: 0 }, { width: 200, height: 300 }, { width: 1000, height: 800 });

  assert.strictEqual(spot.left, 8);
  assert.strictEqual(spot.top, 8);
});

test("where it fits, it opens exactly where the pointer was", () => {
  const spot = menu.position({ x: 300, y: 200 }, { width: 200, height: 300 }, { width: 1000, height: 800 });

  assert.deepStrictEqual(spot, { left: 300, top: 200 });
});

// ── The submenu, which is a panel BESIDE the menu rather than the menu redrawn.

// ⚠️ Flipped, not clamped. A flyout clamped to the right edge lands on top of
// the menu it came from, hiding the row that says what it is.
test("a submenu opens to the right of the panel it belongs to", () => {
  const spot = menu.submenuPosition(
    { top: 120 },
    { left: 300, right: 532 },
    { width: 200, height: 180 },
    { width: 1000, height: 800 },
  );

  // Overlapping by the same hair the pointer travels across.
  assert.strictEqual(spot.left, 528);
  assert.strictEqual(spot.top, 116);
});

test("a submenu with no room to its right opens to the left", () => {
  const spot = menu.submenuPosition(
    { top: 120 },
    { left: 700, right: 932 },
    { width: 200, height: 180 },
    { width: 1000, height: 800 },
  );

  assert.strictEqual(spot.left, 504);
});

test("a submenu too tall for what is below it is lifted, never cut", () => {
  const spot = menu.submenuPosition(
    { top: 700 },
    { left: 100, right: 332 },
    { width: 200, height: 300 },
    { width: 1000, height: 800 },
  );

  assert.strictEqual(spot.top, 492);
});

test("a submenu taller than the screen still starts on it", () => {
  const spot = menu.submenuPosition(
    { top: 40 },
    { left: 100, right: 332 },
    { width: 200, height: 900 },
    { width: 1000, height: 800 },
  );

  assert.strictEqual(spot.top, 8);
});

// ── The keys, which are drawn on the rows so they are learnt by reading.

test("the acts that matter carry a key, and the rest carry none", () => {
  assert.strictEqual(menu.shortcutFor("delete").token, "Backspace");
  assert.strictEqual(menu.shortcutFor("complete").token, "Space");
  assert.strictEqual(menu.shortcutFor("reopen").token, "Space");
  assert.strictEqual(menu.shortcutFor("duplicate").token, "D");
  // A conversion is a submenu, not a write, and the key opens it.
  assert.strictEqual(menu.shortcutFor("convert").token, "C");
  // The deadline strip is a toolbar of six; keys on it would be six more to
  // remember for the one view that draws it.
  assert.strictEqual(menu.shortcutFor("date:today"), null);
  assert.strictEqual(menu.shortcutFor("type:milestone"), null);
  assert.strictEqual(menu.shortcutFor("subtask"), null);
});

// ⚠️ The TOKEN is what aria-keyshortcuts and the matcher use; the HINT is what
// is drawn. "Space" is a word, and words are translated — ⌫ is a keycap.
test("the drawn hint is not the token it matches on", () => {
  assert.strictEqual(menu.shortcutFor("delete").hint, "⌫");
  assert.strictEqual(menu.shortcutFor("duplicate").hint, "D");

  const italian = load({ translate: (key) => (key === "key_space" ? "Spazio" : undefined) });

  assert.strictEqual(italian.shortcutFor("complete").hint, "Spazio");
  assert.strictEqual(italian.shortcutFor("complete").token, "Space");
});

test("a letter is read whatever case it arrives in", () => {
  assert.strictEqual(menu.tokenForEvent({ key: "d" }), "D");
  assert.strictEqual(menu.tokenForEvent({ key: "D" }), "D");
});

// ⚠️ Delete IS Backspace: a full-size keyboard has both and a laptop has one,
// and a shortcut under half of them works on half the machines.
test("both erase keys mean the same thing", () => {
  assert.strictEqual(menu.tokenForEvent({ key: "Backspace" }), "Backspace");
  assert.strictEqual(menu.tokenForEvent({ key: "Delete" }), "Backspace");
  assert.strictEqual(menu.tokenForEvent({ key: " " }), "Space");
});

// ⚠️ NO MODIFIERS ARE CLAIMED, the line shortcuts.js takes for the same reason:
// Cmd+Q quits the browser and a menu is not where that should be discovered.
test("a combination is the operating system's, not the menu's", () => {
  assert.strictEqual(menu.tokenForEvent({ key: "d", metaKey: true }), null);
  assert.strictEqual(menu.tokenForEvent({ key: "d", ctrlKey: true }), null);
  assert.strictEqual(menu.tokenForEvent({ key: "Backspace", altKey: true }), null);
});

test("a key that names nothing is nothing", () => {
  assert.strictEqual(menu.tokenForEvent({ key: "ArrowDown" }), null);
  assert.strictEqual(menu.tokenForEvent({ key: "Enter" }), null);
  assert.strictEqual(menu.tokenForEvent({ key: "-" }), null);
  assert.strictEqual(menu.tokenForEvent({}), null);
});

// ⚠️ A DIGIT IS ONE ONLY WHERE IT IS ASKED FOR. list-sections.js resolves its
// own panel's keys through this same function and draws letters, so accepting
// `1` for every caller would hand one keystroke to two vocabularies the day
// that panel binds a digit — with the answer depending on which menu was open.
// The handler that draws the numbered rows opts in.
test("digits are a caller's opt-in, not the parser's default", () => {
  assert.strictEqual(menu.tokenForEvent({ key: "1" }), null);
  assert.strictEqual(menu.tokenForEvent({ key: "1" }, {}), null);
  assert.strictEqual(menu.tokenForEvent({ key: "1" }, { digits: true }), "1");
  assert.strictEqual(menu.tokenForEvent({ key: "4" }, { digits: true }), "4");
  // Still nobody's when a modifier is held.
  assert.strictEqual(menu.tokenForEvent({ key: "1", metaKey: true }, { digits: true }), null);
  // And a letter is a letter either way.
  assert.strictEqual(menu.tokenForEvent({ key: "d" }, { digits: true }), "D");
});

// ⚠️ A KEY REACHES A ROW, NOT AN ACT. The handler resolves a token through the
// buttons the menu drew, so the permission answer made once in itemsFor() is
// the one the keys inherit — a reader offered no Delete row cannot press
// Backspace into one.
test("the keys are resolved through the rendered rows", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /querySelector<HTMLElement>\('\[data-menu-key="' \+ token \+ '"\]'\)/);
});

// The submenu replacing the panel was the bug: the chevron promises a panel to
// the right, and the whole list changed instead.
test("the convert row opens a second panel rather than redrawing the first", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.doesNotMatch(source, /function showConvert/);
  assert.match(source, /function openSub\(owner: HTMLElement, focusFirst: boolean\)/);
  // And the flyout is its own element, appended beside the menu.
  assert.match(source, /sub\.className = 'tasks-menu tasks-shell is-submenu'/);
});

// The element decides: My Tasks and search span spaces the reader may hold
// different roles in, so there was never one page-wide answer for either —
// each row carries its own.
test("a row's own data-can-edit decides", () => {
  const element = {
    getAttribute: (name) => ({ "data-can-edit": "1", "data-task-id": "7", "data-task-type": "milestone" }[name] ?? null),
    classList: { contains: () => false },
  };

  const state = menu.stateOf(element);

  assert.strictEqual(state.canEdit, true);
  assert.strictEqual(state.id, "7");
  assert.strictEqual(state.type, "milestone");
});

// ⚠️ NO PAGE-WIDE FALLBACK ANY MORE. `window.TASKS_CAN_EDIT` used to stand in
// for an absent `data-can-edit` — dead code deleted phase 8 round 6
// (2026-09-18): nothing in the tree ever wrote that global, and every row
// that reaches stateOf() sets data-can-edit itself (a call-graph walk of
// openMenu()'s three internal listeners and window.TasksMenu.openMenu found
// no path in that does not go through a React row's own dataSet). Absence
// means `false`, full stop — not "ask the page", which is what let a view
// that drew a task and set neither signal offer Duplicate, Convert and
// Delete to a reader who would then meet a 403.
test("with nothing declared, canEdit is false", () => {
  const element = {
    getAttribute: (name) => ({ "data-task-id": "7" }[name] ?? null),
    classList: { contains: () => false },
  };

  assert.strictEqual(menu.stateOf(element).canEdit, false);
});

test("done is read from the class the server rendered", () => {
  const element = {
    getAttribute: (name) => ({ "data-task-id": "7" }[name] ?? null),
    classList: { contains: (name) => name === "is-done" },
  };

  assert.strictEqual(menu.stateOf(element).done, true);
});

// ⚠️ "IT BINDS THE SAME SELECTOR THE DRAWER DOES" RETIRED HERE, ROUND 5
// (2026-09-18). It compared `menu.OPENERS` letter for letter against
// `var OPENERS = '…'` in `resources/js/app/task-drawer.js` — two
// hand-maintained copies of one CSS selector list, which is a real class of
// bug. What made it vacuous before the file was even deleted is that the
// drawer's own click delegation over that list (`:14434` onward) sat past its
// `if (!drawer) return`, so the live copy was being compared against a copy in
// code that could not run. `OPENERS`'s remaining live job is to build
// `MENU_TARGETS`, which the test immediately below exercises; Tier A rows
// carry none of its classes and open the panel through their own handlers
// instead (`web/screens/App/Search.tsx:282-289` says so in its own words), so
// there is no second copy left to drift from.

// ⚠️ FOUR CLASS-PAIRED ENTRIES RETIRED HERE, phase 8 round 6 (2026-09-18):
// `.tasks-subtask[data-task-id]`, `.tasks-search-result-row[data-task-id]`,
// `.tasks-today-row[data-task-id]` and `.tasks-home-event-row[data-task-id]`
// — this test used to pin all four alongside the two class-less entries. Each
// paired a Blade class with the identity attribute, and no Blade view renders
// `data-task-id` any more (`resources/views/app/` is four email templates) —
// so all four had been unreachable for a while; the search-row entry was
// already flagged dead in round 4b-i and kept only because this test pinned
// it. The sub-task row, the search result row, the Today row and the event
// card are all React now and each marks itself with one of the two
// class-less entries below instead — `data-task-row`, or `data-today-row`
// for the Today card, which stays a separate spelling because
// `web/cursor/row.ts` forks on it (`ROWS` walks with the arrows, `PEERS`
// does not, and a clock is not a list). No Blade row carries either.
test("the right-click set is OPENERS plus the two React opt-ins", () => {
  assert.strictEqual(
    menu.MENU_TARGETS,
    menu.OPENERS +
      ", [data-task-row][data-task-id]" +
      ", [data-today-row][data-task-id]",
  );

  // ⚠️ AND NEITHER CLASS-LESS ENTRY MAY BE A BARE `[data-task-id]`, WHICH IS
  // THE WIDENING THIS GUARDS AGAINST. It used to assert there was exactly ONE
  // such entry, which was a proxy for the real rule and stopped being true the
  // day a second React row needed its own mark. Counting them said nothing
  // about what they matched; this says it: every class-less entry pairs a
  // self-applied MARK with the identity attribute, so none of them can reach a
  // node that merely carries an id.
  const classless = menu.MENU_TARGETS.split(", ").filter((one) => !one.includes("."));

  assert.deepStrictEqual(classless, [
    "[data-task-row][data-task-id]",
    "[data-today-row][data-task-id]",
  ]);

  for (const one of classless) {
    assert.match(one, /^\[data-[a-z-]+\]\[data-task-id\]$/, `${one} is not a mark paired with the id`);
  }

  // ⚠️ AND THE WRITE SIDE OF THIS CONTRACT IS ASKED ELSEWHERE NOW. The
  // sub-task row's own `dataSet` (`ui/app/task/TaskDetailView.tsx:7266-7273`)
  // is asserted — all five facts, plus `data-done` and `data-priority` — by
  // `ui/app/task/__tests__/TaskDetailView.test.tsx`'s "declares the five facts
  // the menu module reads off the row", which cites this file's `stateOf()`
  // and `MENU_TARGETS` as its reason. The READ side stays here, above.
});


// ⚠️ Loading this file twice would bind every one of its document listeners
// twice — two panels per right-click, and every write posted twice. It is in
// the tasks LAYOUT now, because the search modal is, and five views still load
// it themselves.
test("it refuses to run a second time", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /if \(typeof window !== 'undefined' && !win\.TasksMenu\) \{/);

  // And the root view is what makes that guard load-bearing. ⚠️ ASKED THROUGH
  // THE ENTRY: the view names a Vite entry now, so reading it for a file name
  // finds nothing -- and would have gone on "passing" if this were doesNotMatch.
  //
  // ⚠️ `inertia.blade.php`, NOT `app/layouts/admin.blade.php`. The layout chain
  // is deleted; this is the one standalone document every Inertia page renders
  // through now, and it carries the same @vite entries the chain used to.
  assert.ok(
    loadsModule("resources/views/inertia.blade.php", "row.ts"),
    "the root view must load web/menu/row.ts, which is what makes the guard matter",
  );
});

// ⚠️ "NO SECOND WAY TO DELETE A SUB-TASK" RETIRED HERE, ROUND 5 (2026-09-18).
// It was a NEGATIVE over `resources/js/app/task-drawer.js`'s text — that
// nothing in it wrote or read `data-subtask-delete` — kept so the × that used
// to sit at the end of every sub-task row could not come back beside the row
// menu's own delete. With that file gone the assertion has no subject, and a
// negative with no subject passes for free. The rule itself is unchanged: a
// sub-task is deleted through the row menu, and `ui/app/task/TaskDetailView.tsx`
// draws no delete control of its own on the row.

// ⚠️ A LONG PRESS ON A GRIP IS A DRAG, NOT A MENU. On a coarse pointer the grip
// is the ONLY way a drag can start (resources/js/web/drag/helpers.ts, mayStart), and resources/js/web/drag/helpers.ts begins at
// 6px of movement while the menu only gives up its press at 10 — so a finger
// that nudged a row and paused used to get a menu on top of a drag already in
// progress. The menu refuses the press outright when it starts on a handle.
//
// ⚠️ `board-dnd.js`, `list-dnd.js`, `list-sections.js` and `calendar-dnd.js`
// served `my-tasks.blade.php` alone and went with it; `task-drawer.js` was the
// last one this sweep still read, reached from `inertia.tsx`'s
// `import.meta.glob` through `resources/js/web/drawer.ts`, and round 5 deleted
// it too. The vanilla files were not the whole product long before that: every
// `/mine` screen is React, and `useMineRowMenu.ts` binds THIS SAME long-press
// listener on `document`, unconditionally, on every Inertia page — including
// pages that never load web/menu/row.ts's own drag code at all. A
// `handleSelector` declared under `resources/js/web` or `resources/js/ui` is
// exactly as live as one declared in a vanilla file, so the sweep below reads
// those trees too, not just the two survivors.
//
// ⚠️ THE CLAIM IS UNCHANGED AND STILL ONE-DIRECTIONAL: every handle DECLARED
// anywhere must appear in `menu.HANDLES`. It does not assert the converse, so
// `HANDLES` keeping a selector nobody declares any more does not fail here —
// that selector cannot be pressed, so leaving it is harmless. (An earlier
// version of this comment called that "dead configuration for Phase 8 to
// sweep" as if it were the risk this test guards against; it was not. The
// risk, unchanged, is a LIVE declaration the sweep never reaches — silently
// unenforced instead of caught. Reading only the two vanilla files was
// exactly that gap: it missed every React drag engine under
// `resources/js/web`.)
test("every drag handle in the product is one the long press ignores", () => {
  // ⚠️ THE VANILLA ARM OF THIS SWEEP IS GONE, AND WITH IT THE LAST FILE IT HAD
  // TO READ. It walked a list of vanilla scripts for `handleSelector: '…'` and
  // `HANDLE_SELECTOR = '…'`; that list had already shrunk to one entry,
  // `resources/js/app/task-drawer.js`, which round 5 deleted (2026-09-18). The
  // one selector it declared — `.tasks-grip`, for the drawer's own sub-task
  // list — has a live successor the React sweep below already reads:
  // `web/app/task/subtaskDrag.ts:199` declares `[data-subtask-grip]` for the
  // same gesture, and `@piju/ui` exposes no `className` route, so the Tier A
  // handle could not have worn the old class even if somebody wanted it to.
  // So the sweep loses no coverage; it loses a source that could no longer
  // contribute one.
  //
  // ⚠️ AND `.tasks-grip` IS STILL IN `HANDLES`, WHICH IS HARMLESS AND WORTH
  // SAYING. Nothing in the product renders that class any more, so nothing
  // can be long-pressed on it — and this sweep is one-directional by design
  // (every DECLARED handle must be in `HANDLES`, never the reverse), so a
  // spare entry cannot fail it. It is left rather than removed for the reason
  // the comment above the sweep already gives: a selector nobody declares
  // cannot be pressed, so leaving it costs nothing.
  const declared = new Set();

// ⚠️ THE AGENDA ARM OF THE SWEEP ABOVE, RESTORED AGAINST WHAT IS LEFT TO
// VERIFY IT WITH. That sweep read `var TOUCH_HANDLES = '…'` out of
// `resources/js/app/agenda.js` and checked every selector it declared against
// `TasksMenu.HANDLES`; the file is deleted, so the three entries `HANDLES`
// keeps for the vanilla clock were left verified by nothing at all — a rename
// of any of them would have been caught by no test in this repository.
//
// ⚠️ WHAT THEY CAN HONESTLY BE CHECKED AGAINST IS THE STYLESHEET, and only
// two of the three can. Swept at the time this was written:
//   - `.tasks-agenda-block` — `app.css:2530` and 20-odd rules besides.
//   - `.tasks-calendar-scope` / `.tasks-calendar-item` — 15 and 64 rules.
//     (`[data-calendar-mode]` is NOT styled at all — it is a menu-offer
//     marker — so the compound is checked by its two class halves.)
//   - `[data-agenda-grip]` — **nowhere**. Not in any stylesheet, not in any
//     view, not in any module: `web/menu/row.ts` is the only file in the tree
//     that still contains the string. It is pinned as DEAD below rather than
//     left unstated, because a guard that quietly skipped it would be the
//     third way this entry has gone unchecked.
//
// ⚠️ AND THE ROSTER IS SPELT OUT, `web/drag/__tests__/global.test.ts`'s own
// idiom for a coupling with no live counterpart to read: "the list is what a
// caller is entitled to find". A literal list agrees with itself, which is why
// the stylesheet half is DERIVED from the same literals rather than written
// twice — a rename in `HANDLES` fails both halves, not one.
//
// ⚠️ THIS IS NOT THE `HANDLES`-vs-REACT GAP, which stays reported and not
// closed: `web/app/mine/agendaDrag.ts` runs its own pointer loop exactly as
// `agenda.js` did and names `MINE_AGENDA_GRIP_SELECTOR =
// '[data-mine-agenda-grip]'`, which `app.css:1968-2027` draws touch handles
// for — and neither it nor `[data-mine-agenda-block]` is in `HANDLES`. Adding
// them SUPPRESSES the long-press menu on those surfaces, which is a product
// decision (`web/menu/row.ts`'s own "a surface that is dragged by holding
// cannot also be menued by holding"), not a typo. See this round's report.
test("the vanilla clock's three handle selectors are still spelled the way the product draws them", () => {
  const handles = menu.HANDLES.split(",").map((one) => one.trim());
  const css = readFileSync("resources/css/app.css", "utf8");

  // agenda.js's own `TOUCH_HANDLES`, minus `.tasks-grip` (which every other
  // engine in the sweep above declares for itself and is checked there).
  const DEAD_GRIP = "[data-agenda-grip]";
  const agendaHandles = [
    DEAD_GRIP,
    ".tasks-agenda-block",
    '.tasks-calendar-scope[data-calendar-mode="day"] .tasks-calendar-item',
  ];

  for (const selector of agendaHandles) {
    assert.ok(
      handles.includes(selector),
      `${selector} is no longer in TasksMenu.HANDLES — a long press on that surface is a menu on top of a drag`,
    );
  }

  // The stylesheet half, derived from the same literals: every simple
  // selector inside them, minus the unstyled attribute and the dead one.
  const drawn = agendaHandles
    .filter((one) => one !== DEAD_GRIP)
    .flatMap((one) => one.split(" "))
    .map((one) => one.replace('[data-calendar-mode="day"]', ""))
    .filter((one) => one !== "");

  assert.ok(drawn.length >= 3, `found only ${drawn.length} drawn selectors to check — the split above stopped working`);

  for (const part of drawn) {
    assert.ok(
      css.includes(part),
      `${part} is named in TasksMenu.HANDLES but has no rule in app.css — one of the two has drifted`,
    );
  }

  // And the third, pinned as dead in every direction. When somebody finally
  // deletes it from HANDLES this line is what tells them it was safe.
  assert.strictEqual(
    css.includes("data-agenda-grip"),
    false,
    "[data-agenda-grip] has a stylesheet rule again — something draws it, so it is no longer the dead entry this test pins",
  );
});

  // ⚠️ THE SELF-DRIVEN ENGINE'S OWN HALF IS RETIRED WITH ITS FILE, AND WHAT
  // REPLACED IT IS NOT SWEPT. This block read `var TOUCH_HANDLES = '…'` out of
  // `resources/js/app/agenda.js` — the clock hands
  // `resources/js/web/drag/engine.ts` no `handleSelector` at all, because it
  // puts a block at a MINUTE and runs its own pointer loop, so its four touch
  // surfaces were declared in a constant of their own and added here. That
  // file is deleted; the four selectors it declared are still spelled out by
  // hand in `web/menu/row.ts`'s own `HANDLES`
  // (`[data-agenda-grip]`, `.tasks-agenda-block`, the day-scoped
  // `.tasks-calendar-item`, `.tasks-grip`), so nothing this sweep used to
  // protect has silently changed — those entries are simply no longer CHECKED
  // against a declaration, because there is no declaration left to check them
  // against.
  //
  // ⚠️ AND THE REACT CLOCK IS THE SAME KIND OF ENGINE WITH NO ENTRY AT ALL.
  // `web/app/mine/agendaDrag.ts` runs its own pointer loop for the same reason
  // and names `MINE_AGENDA_GRIP_SELECTOR = '[data-mine-agenda-grip]'`
  // (`:202`), which is not a `handleSelector:` and so is invisible to the
  // sweep below — and `[data-mine-agenda-grip]`/`[data-mine-agenda-block]` are
  // not in `HANDLES` either. That is a pre-existing gap, reported rather than
  // closed here: adding them SUPPRESSES the long-press menu on those surfaces,
  // which is a product decision (`web/menu/row.ts`'s own "a surface that is
  // dragged by holding cannot also be menued by holding"), not a typo.
  //
  // ⚠️ AND calendar-span.js IS DELIBERATELY NOT IN THIS LIST. It takes a mouse
  // and nothing else, so it declares no touch handles: a bar has nothing a
  // finger can drag from, and a long press anywhere on one is a menu.

  // ⚠️ THE calendar-span.js GUARD IS GONE WITH ITS SUBJECT. It asserted that
  // the bar engine declared no `TOUCH_HANDLES` — "a bar has nothing a finger
  // can drag from, so a long press anywhere on one is a menu" — and that file
  // was deleted with `my-tasks.blade.php`. A `readFileSync` on it now throws,
  // and rewriting it to assert the absence of a file would be a check that can
  // never fail. The rule it guarded cannot be broken by a module that does not
  // exist; if a bar engine is ever rebuilt, this sweep is where it is declared.

  // ⚠️ EVERY LIVE REACT ENGINE, READ FROM WHERE IT IS DECLARED — not
  // hand-copied here, because a hand-copied list agrees with itself, not with
  // the product. `resources/js/web` is where every `*Drag.ts` engine lives
  // today (rowDrag, sectionDrag, cardDrag, chipDrag, columnDrag, sortDrag,
  // subtaskDrag, noteDrag); `resources/js/ui` is Tier A
  // (no DOM, per AGENTS.md) and declares none today, but is read too so a
  // future one is not missed by construction rather than by memory.
  //
  // A `handleSelector` is given three shapes across this codebase:
  //   - a literal string:          handleSelector: '[data-sort-grip]'
  //   - a same-file constant:      handleSelector: MINE_BOARD_CARD_SELECTOR
  //   - a template built off one:  handleSelector: `[${MINE_ROW_GRIP_ATTR}]`
  // so each file's own `const NAME = '...'` / `export const NAME = '...'`
  // declarations are read first, and the last two shapes are resolved against
  // them — the same value the engine passes to resources/js/web/drag/engine.ts at runtime, not a
  // second copy of it that could drift.
  function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full, out);
      else out.push(full);
    }
    return out;
  }

  const reactFiles = ["resources/js/web", "resources/js/ui"]
    .flatMap((dir) => walk(dir))
    .filter((file) => /\.(ts|tsx|js|jsx)$/.test(file))
    .filter((file) => !/__tests__/.test(file) && !/\.test\.[jt]sx?$/.test(file));

  for (const file of reactFiles) {
    const source = readFileSync(file, "utf8");

    // This file's own constants only — MINE_ROW_GRIP_ATTR and its siblings
    // are not exported for reuse across engines, so resolving against a
    // global dictionary would risk one file's constant answering for
    // another's identically-named one.
    const consts = new Map();
    for (const [, name, value] of source.matchAll(
      /(?:export\s+)?const\s+(\w+)(?:\s*:\s*string)?\s*=\s*'([^']+)'/g,
    )) {
      consts.set(name, value);
    }

    for (const line of source.split("\n")) {
      const m = line.match(/handleSelector:\s*(.+?),?\s*$/);
      if (!m) continue;

      const rhs = m[1].trim();
      let resolved = null;

      if (/^'.*'$/.test(rhs)) {
        resolved = rhs.slice(1, -1);
      } else {
        const templated = rhs.match(/^`\[\$\{(\w+)\}\]`$/);
        if (templated) {
          const value = consts.get(templated[1]);
          resolved = value ? `[${value}]` : null;
        } else if (/^\w+$/.test(rhs)) {
          resolved = consts.get(rhs) ?? null;
        }
      }

      // Neither a string, nor a template/bare reference this sweep resolves
      // — e.g. an interface's `handleSelector: string;` field, or the word
      // appearing in a comment. Nothing to add; not a declaration site.
      if (!resolved) continue;

      for (const selector of resolved.split(",")) {
        declared.add(selector.trim());
      }
    }
  }

  // The sweep has to find something from EACH world, or a rename (or a typo
  // in `reactFiles`'s two root paths) would make this pass by looking at
  // nothing at all. 8 is comfortably below the 11 live React declaration
  // sites this sweep found at the time it was written, and comfortably above
  // what the two vanilla files alone provide.
  assert.ok(declared.size >= 8, `found only ${declared.size} handle selectors`);

  const ignored = menu.HANDLES.split(",").map((one) => one.trim());

  for (const selector of declared) {
    assert.ok(
      ignored.includes(selector),
      `${selector} is a drag handle but not in TasksMenu.HANDLES`,
    );
  }
});

// It is the LONG PRESS only. A mouse has both gestures and neither is in the
// other's way — and a mouse never needed the grip to drag in the first place.
test("right-click is not what the grip exception turns off", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const contextmenu = source.slice(source.indexOf("addEventListener('contextmenu'"));
  const untilNextListener = contextmenu.slice(0, contextmenu.indexOf("addEventListener('pointerdown'"));

  assert.doesNotMatch(untilNextListener, /HANDLES/);
});

// ⚠️ THE WHOLE ROW IS THE TARGET, NOT ONLY ITS ⋯. The search modal draws each
// result as an anchor — the row IS the link — and the handler stands its
// right-click down over an <a>, so every press on the row fell through to the
// browser's own menu and the button was the one way in. The button exists so
// the gesture is DISCOVERABLE; it must never be the only gesture.
//
// ⚠️ AND THE EXCEPTION IS THE LINK'S OWN. `.tasks-source-link` is an <a> on the
// board's cards and the list's rows pointing at somebody else's application,
// where the browser's "Open in New Tab" is exactly what the reader means.
//
// Run for real rather than grepped: this is the whole of the reported bug, and
// a regex over the handler cannot tell the two anchors apart.
test("a right-click on a task's own link opens the menu; on a source link it does not", () => {
  /**
   * @param {boolean} through Whether the anchor carries `data-menu-through`.
   * @returns {boolean} Whether the file claimed the press.
   */
  function rightClickOnLink(through) {
    const listeners = {};
    const window = {
      document: {
        body: { appendChild: () => {} },
        documentElement: { lang: "en" },
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: (name, handler) => {
          listeners[name] = listeners[name] || [];
          listeners[name].push(handler);
        },
      },
      addEventListener: () => {},
      // close() clears the submenu's hover timer on its way through.
      clearTimeout: () => {},
      setTimeout: () => 0,
    };

    new Function(
      "window",
      "document",
      "fetch",
      planForPrelude() + overlayPrelude() + browserScript(readFileSync("resources/js/web/menu/row.ts", "utf8")),
    )(window, window.document, () => {});

    const link = {
      hasAttribute: (name) => name === "data-menu-through" && through,
      getAttribute: () => "",
    };
    // ⚠️ `data-task-id` IS PRESENT AND EMPTY, which is not a fudge: the guard
    // asks hasAttribute() and openMenu() asks getAttribute(), so an empty value
    // gets the press past the guard and then returns at openMenu's own `if
    // (!current.id)` — the handler runs end to end and builds no panel.
    const row = {
      hasAttribute: (name) => name === "data-task-id",
      getAttribute: () => "",
      classList: { contains: () => false },
      closest: () => null,
      contains: (node) => node === link,
    };

    let claimed = false;

    const event = {
      clientX: 10,
      clientY: 20,
      preventDefault: () => { claimed = true; },
      target: {
        closest: (selector) => {
          if (selector === menu.BLOCK_TARGETS) return null;
          if (selector === menu.MENU_TARGETS) return row;

          return selector.includes("textarea") ? link : null;
        },
      },
    };

    listeners.contextmenu.forEach((handler) => handler(event));

    return claimed;
  }

  assert.strictEqual(rightClickOnLink(true), true, "the row's own link swallowed the menu");
  assert.strictEqual(rightClickOnLink(false), false, "a source link lost its browser menu");
});

// ⚠️ AND THE OPT-OUT HAS TO BE INSIDE THE ROW. An attribute on a link somewhere
// else on the page is not this row's business.
test("the pass-through is only honoured inside the menu target", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  // ⚠️ `within`, NOT `target`. The rule was extracted into standsDownFor() once
  // the block and the planner branches came to need it too — a block drawn as a
  // Home "Today" row is an anchor, and that branch was calling preventDefault
  // over it with no guard at all. The element the press resolved to is the
  // parameter now; what is asserted is unchanged.
  assert.match(source, /within\.contains\(passive\)/);
});

// ── Home's "Latest files", the one row here whose subject is neither a task
// nor an hour.

// ⚠️ A FILE IS NOT A TASK, and the attribute is the whole of the rule. Letting
// a file row into MENU_TARGETS would compile every act in itemsFor() against
// something that cannot be completed, ranked, converted or given a deadline.
test("a file row is its own identity and never a task's", () => {
  assert.match(menu.FILE_TARGETS, /\[data-file-id\]/);
  assert.doesNotMatch(menu.FILE_TARGETS, /data-task-id/);
  assert.doesNotMatch(menu.MENU_TARGETS, /data-file-id/);
  assert.doesNotMatch(menu.BLOCK_TARGETS, /data-file-id/);
});

// ⚠️ THE CLASS IS A LAYOUT, THE ATTRIBUTE IS THE SUBJECT. Three of Home's cards
// draw `.tasks-home-event-row`; two of them are tasks and one is a file.
// FILE_TARGETS still keys off the class (no Blade/React split there); the
// task menu no longer does — the dead-code sweep (phase 8 round 6,
// 2026-09-18) deleted MENU_TARGETS' `.tasks-home-event-row[data-task-id]`
// entry, since no Blade view renders it and React's `HomeEventRow.tsx` marks
// its row `data-task-row` (the class-less opt-in) instead, which the class
// does not gate at all — so widening the class still cannot widen this menu.
test("the event-row class alone reaches neither menu", () => {
  assert.match(menu.FILE_TARGETS, /\.tasks-home-event-row/);
  assert.doesNotMatch(menu.MENU_TARGETS, /tasks-home-event-row/);
});

test("a file row reads what it is off the element", () => {
  const row = {
    getAttribute: (name) =>
      ({
        "data-file-id": "31",
        "data-file-open": "/attachments/31",
        "data-file-task": "/items/177/open",
        "data-file-kind": "image",
      })[name] || null,
  };

  const state = menu.fileStateOf(row);

  assert.strictEqual(state.file, "31");
  assert.strictEqual(state.open, "/attachments/31");
  assert.strictEqual(state.task, "/items/177/open");
  assert.strictEqual(state.kind, "image");
  // The row itself, because the lightbox reads the name and the size off it.
  assert.strictEqual(state.on, row);
});

// ⚠️ LOADED WITH THE LIGHTBOX ON THE WINDOW, not swapped in afterwards: the
// file captures `window` as an IIFE parameter, so a later assignment to the
// global reaches nothing. The same caveat web/__tests__/noteMenu.test.ts records.
const withLightbox = () => load({ TasksFilePreview: { showRow: () => true } });

// ⚠️ LOOKING AT IT COMES FIRST, because it is what the row's own click does —
// a menu whose top row is the gesture the reader already has is a menu that
// teaches itself.
test("the three rows a file is offered", () => {
  const items = withLightbox().fileItemsFor({
    file: "31",
    open: "/attachments/31",
    task: "/items/177/open",
    kind: "image",
  });

  assert.deepStrictEqual(
    items.map((item) => item.action),
    ["file-preview", "file-download", "file-task"],
  );
});

// ⚠️ EACH ROW IS GATED ON SOMETHING THE PAGE ACTUALLY HAS, the rule the block
// and the backlog row already follow. An attachment whose task the reader has
// lost sight of arrives without `data-file-task`, and the row is absent rather
// than a link to a 404.
test("a file whose task is out of sight loses that row", () => {
  const items = withLightbox().fileItemsFor({
    file: "31",
    open: "/attachments/31",
    task: "",
    kind: "image",
  });

  assert.deepStrictEqual(
    items.map((item) => item.action),
    ["file-preview", "file-download"],
  );
});

// ⚠️ AND NOTHING TO SHOW MEANS NO PREVIEW ROW. `preview_kind` is null for a
// type this product cannot render and for a document on an instance with no
// LibreOffice — the same answer the preview route enforces, so offering the
// row would be the menu promising a 404.
test("a file with nothing to show is not offered a preview", () => {
  const items = withLightbox().fileItemsFor({
    file: "31",
    open: "/attachments/31",
    task: "/items/177/open",
    kind: "",
  });

  assert.deepStrictEqual(
    items.map((item) => item.action),
    ["file-download", "file-task"],
  );

  // And with nothing at all there is no panel to open.
  assert.deepStrictEqual(
    withLightbox().fileItemsFor({ file: "31", open: "", task: "", kind: "" }),
    [],
  );
});

// ⚠️ AND ON THE LIGHTBOX HAVING LOADED. web/filePreview.ts is on the page that
// draws this card, but a row that offered a preview with nothing behind it
// would be the menu lying about itself — the rule the backlog row's "Plan the
// next slot" already follows about planner.js.
test("no preview row where the lightbox never loaded", () => {
  const items = menu.fileItemsFor({
    file: "31",
    open: "/attachments/31",
    task: "",
    kind: "image",
  });

  assert.deepStrictEqual(
    items.map((item) => item.action),
    ["file-download"],
  );
});

// ⚠️ TWO NAVIGATIONS AND NO WRITE. Nothing a file can be asked posts anywhere,
// so runFile() must be provably free of the task endpoints — the same property
// tests below assert about a block's own dispatcher.
test("nothing a file is asked writes", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  // ⚠️ BOUNDED BY THE NEXT FUNCTION'S OWN NAME, not by a sentence in its
  // docblock. This used to end at "Do one of the five things a time block can be
  // asked" — so phase A2 making that five an eight left `indexOf` at -1, the
  // slice ran to the end of the file, and the test failed against runBlock's
  // writes instead of runFile's absence of them. A name is the boundary; prose
  // is not.
  const body = source.slice(
    source.indexOf("function runFile("),
    // Back up to the start of runBlock's own docblock — which names
    // `/items/` while explaining why that endpoint is NOT in it, and
    // would otherwise be read as runFile's.
    source.lastIndexOf("/**", source.indexOf("function runBlock(")),
  );

  assert.doesNotMatch(body, /post\(/);
  assert.doesNotMatch(body, /thenReload\(/);
  assert.doesNotMatch(body, /\/items\//);
});

// ⚠️ THE PREVIEW MUST NOT TAKE THE PAGE AWAY, which is the whole point of the
// card: the reader is in the middle of something else. It hands the ROW to
// web/filePreview.ts, which owns the panel and the keyboard — this file builds no
// preview URL and navigates nowhere for it.
test("looking at a file opens the lightbox rather than navigating", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  // ⚠️ BOUNDED BY THE NEXT FUNCTION'S OWN NAME, not by a sentence in its
  // docblock. This used to end at "Do one of the five things a time block can be
  // asked" — so phase A2 making that five an eight left `indexOf` at -1, the
  // slice ran to the end of the file, and the test failed against runBlock's
  // writes instead of runFile's absence of them. A name is the boundary; prose
  // is not.
  const body = source.slice(
    source.indexOf("function runFile("),
    // Back up to the start of runBlock's own docblock — which names
    // `/items/` while explaining why that endpoint is NOT in it, and
    // would otherwise be read as runFile's.
    source.lastIndexOf("/**", source.indexOf("function runBlock(")),
  );
  const branch = body.slice(
    body.indexOf("action === 'file-preview'"),
    body.indexOf("action === 'file-download'"),
  );

  assert.match(branch, /TasksFilePreview\.showRow\(state\.on\)/);
  assert.doesNotMatch(branch, /win\.location/);
  assert.doesNotMatch(body, /\/preview/);
});

// ── The deadline strip, which only the agenda draws.

// ⚠️ FORMATTED BY HAND, never through toISOString(): that serialises local
// midnight as UTC, which east of Greenwich is the day before — the bug that
// walked every due date in this file one day earlier.
test("the quick deadlines are Y-m-d in the reader's own timezone", () => {
  // Thursday 20 August 2026, late enough that a UTC slip would show.
  const dates = menu.quickDates(new Date(2026, 7, 20, 23, 30));

  assert.strictEqual(dates.today, "2026-08-20");
  assert.strictEqual(dates.tomorrow, "2026-08-21");
  assert.strictEqual(dates.weekend, "2026-08-22");
  assert.strictEqual(dates.monday, "2026-08-24");
  assert.strictEqual(dates.week, "2026-08-27");
});

// ⚠️ "THIS WEEKEND" IS THE ONE YOU ARE IN. Somebody right-clicking on Saturday
// morning to say "this weekend" does not mean a week from now.
test("this weekend is today on a Saturday and on a Sunday", () => {
  assert.strictEqual(menu.quickDates(new Date(2026, 7, 22)).weekend, "2026-08-22");
  assert.strictEqual(menu.quickDates(new Date(2026, 7, 23)).weekend, "2026-08-23");
});

// ⚠️ Sunday is day 0 in JS and the last day of the week in this file — the
// off-by-one every Monday-first calculation hides in.
test("next Monday from a Sunday is tomorrow, not eight days away", () => {
  assert.strictEqual(menu.quickDates(new Date(2026, 7, 23)).monday, "2026-08-24");
  // And from a Monday it is a week, never today.
  assert.strictEqual(menu.quickDates(new Date(2026, 7, 24)).monday, "2026-08-31");
});

test("a month boundary does not confuse the week ahead", () => {
  const dates = menu.quickDates(new Date(2026, 7, 30));

  assert.strictEqual(dates.tomorrow, "2026-08-31");
  assert.strictEqual(dates.week, "2026-09-06");
});

test("the strip is offered only to a reader who may edit", () => {
  assert.strictEqual(menu.quickDateItems(true).length, 6);
  // Today leads it: the commonest answer, and the one a reader looking at a
  // week they are inside reaches for first.
  assert.strictEqual(menu.quickDateItems(true)[0].action, "date:today");
  assert.deepStrictEqual(menu.quickDateItems(false), []);
});

// ⚠️ ON A CALENDAR, and `stateOf` decides it by asking the DOCUMENT.
test("the deadline strip is drawn first, and only when the page asked for it", () => {
  const withStrip = menu.itemsFor({ canEdit: true, done: false, type: "task", quickDates: true });

  assert.ok(withStrip[0].quick, "the strip leads the menu");
  assert.strictEqual(withStrip[0].quick.length, 6);
  assert.ok(withStrip[1].separator, "and is cut off from the verbs under it");

  const without = menu.itemsFor({ canEdit: true, done: false, type: "task" });

  assert.ok(!without.some((item) => item.quick), "no strip on the other views");
});

test("a reader who may not edit gets no strip even on a calendar", () => {
  const items = menu.itemsFor({ canEdit: false, done: false, type: "task", quickDates: true });

  assert.ok(!items.some((item) => item.quick));
});

// ── The priority flyout, which the board and the calendar draw.

// ⚠️ URGENT FIRST — PriorityBucket::ORDER's reading order, and what a priority
// list is opened for.
test("the priority rows read urgent first", () => {
  assert.deepStrictEqual(
    menu.priorityItems("").map((item) => item.action),
    ["rank:urgent", "rank:high", "rank:medium", "rank:low"],
  );
});

// A card states its priority as a COLOUR, so the tick is the only place the
// panel says which one in words.
test("the priority flyout ticks the rank it already is", () => {
  const items = menu.priorityItems("high");

  assert.strictEqual(items.find((item) => item.action === "rank:high").current, true);
  assert.strictEqual(items.find((item) => item.action === "rank:urgent").current, false);
});

// ⚠️ NOTHING IS TICKED ON A TASK NOBODY HAS RANKED, which is the honest answer:
// a null priority is not "medium".
test("an unranked task has no row ticked", () => {
  assert.ok(!menu.priorityItems("").some((item) => item.current));
  assert.ok(!menu.priorityItems(null).some((item) => item.current));
});

// ⚠️ AND THERE IS NO "NONE" ROW. No control in the product can put a null
// priority back — the drawer's select and the list's picker both offer the same
// four — so offering to clear it here would make the right-click menu the only
// way to reach a state the screens that draw it cannot show as a choice.
// ⚠️ SWEPT OUT OF THE MODEL'S OWN CONSTANTS, not out of a template. The drawer
// draws its four from `Task::PRIORITY_*` and TaskRequest validates against the
// same list, so that is the vocabulary this flyout has to match — and reading a
// Blade <select> instead would fail the day the picker becomes a Tom Select or
// a loop, in a suite that points at web/menu/row.ts.
test("the flyout offers the ranks the column has, and no way to clear", () => {
  const model = readFileSync("app/Models/Task.php", "utf8");
  const known = [...model.matchAll(/const PRIORITY_\w+ = '(\w+)'/g)].map(([, value]) => value);

  assert.ok(known.length >= 4, `found only ${known.length} priority constants`);
  assert.deepStrictEqual(
    menu.priorityItems("").map((item) => item.action).sort(),
    known.map((value) => `rank:${value}`).sort(),
  );
  assert.ok(!menu.priorityItems("").some((item) => item.action === "rank:none"));
});

// The rank is drawn on the row so the stylesheet can colour the glyph with the
// same vocabulary the board's cards use.
test("each row names the rank it is for", () => {
  const urgent = menu.priorityItems("")[0];

  assert.strictEqual(urgent.priority, "urgent");

  const css = readFileSync("resources/css/app.css", "utf8");

  assert.match(css, /\.tasks-menu-item\[data-priority="urgent"\] > \.fas/);
});

// ⚠️ ON THE BOARD AND THE CALENDAR ONLY, decided the way the deadline strip is:
// a list row has a priority select in its own cell and the drawer has one in
// its panel, so on those screens this would be a second control for a question
// already answered two pixels away.
test("the priority row is drawn only where the page asked for it", () => {
  const offered = menu.itemsFor({ canEdit: true, done: false, type: "task", ranks: true });

  assert.ok(offered.some((item) => item.action === "priority"));
  // Beside the other flyout, and above it: a rank is changed far more often
  // than a kind is.
  assert.ok(
    offered.findIndex((item) => item.action === "priority")
      < offered.findIndex((item) => item.action === "convert"),
  );

  const without = menu.itemsFor({ canEdit: true, done: false, type: "task" });

  assert.ok(!without.some((item) => item.action === "priority"));
});

test("a reader who may not edit is not offered a rank", () => {
  const items = menu.itemsFor({ canEdit: false, done: false, type: "task", ranks: true });

  assert.ok(!items.some((item) => item.action === "priority"));
});

// ⚠️ THE SCREEN DECLARES WHAT THE MENU MUST DRAW, and stateOf() reads one
// attribute rather than keeping a list of scope classes per section — a list
// lives in a file the author of the next view is not editing, and a miss there
// is a silently absent row rather than an error.
function onAScreenOffering(offered) {
  return load({
    document: {
      body: null,
      documentElement: { lang: "en" },
      getElementById: () => null,
      // The real thing is a `[data-menu-offers~="x"]` selector, which is the
      // attribute's own word match.
      querySelector: (selector) => {
        const wanted = /\[data-menu-offers~="(\w+)"\]/.exec(selector);

        return wanted && offered.includes(wanted[1]) ? {} : null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
  });
}

test("a screen that offers ranks turns the row on", () => {
  const element = {
    getAttribute: (name) => ({ "data-task-id": "7", "data-priority": "urgent" }[name] ?? null),
    classList: { contains: () => false },
  };

  const board = onAScreenOffering(["ranks"]).stateOf(element);

  assert.strictEqual(board.ranks, true);
  // A board has date controls of its own on the card, so it asks for no strip.
  assert.strictEqual(board.quickDates, false);
  // And the rank it carries, which is what the flyout ticks.
  assert.strictEqual(board.priority, "urgent");

  const calendar = onAScreenOffering(["dates", "ranks"]).stateOf(element);

  assert.strictEqual(calendar.ranks, true);
  assert.strictEqual(calendar.quickDates, true);

  // A list declares neither: its rows carry both controls in their own cells.
  const list = onAScreenOffering([]).stateOf(element);

  assert.strictEqual(list.ranks, false);
  assert.strictEqual(list.quickDates, false);
});

/**
 * ⚠️ THE OUTLINER MOVED OFF THE ROW. Indent and outdent were two icons in every
 * list row's hover cluster — 48px of controls on a sub-task, drawn on every row
 * of the table — and they are rows in this menu now. What must hold: they are
 * offered ONLY where a tree exists to move in, the greyed indent still says WHY,
 * and neither is offered to a reader who may not edit.
 */
const NESTABLE = { canEdit: true, done: false, type: "task", nest: { why: null, out: true } };

test("the list's rows are offered indent and outdent", () => {
  const items = actions(menu.itemsFor(NESTABLE));

  assert.deepStrictEqual(items, [
    "duplicate", "follow-up", "complete", "convert", "boards", "indent", "outdent", "pin", "day-priority", "snooze",
    "open", "open-focus", "new-tab", "new-window", "copy-link", "delete",
  ]);
});

test("a view with no tree of its own is offered neither", () => {
  // A card, a chip, a bar and the drawer's sub-task rows: nestOffer() answers
  // null for every one of them, because none sits among siblings this engine
  // can read.
  const items = actions(menu.itemsFor({ canEdit: true, done: false, type: "task" }));

  assert.ok(!items.includes("indent"));
  assert.ok(!items.includes("outdent"));
});

test("a top-level task has nothing to outdent to", () => {
  const items = actions(menu.itemsFor({ ...NESTABLE, nest: { why: null, out: false } }));

  assert.ok(items.includes("indent"));
  // Not a refusal with a reason: the task is not nested, so there is nothing to
  // move it out of and nothing to explain.
  assert.ok(!items.includes("outdent"));
});

test("a reader who may not edit is offered neither", () => {
  const items = actions(menu.itemsFor({ ...NESTABLE, canEdit: false }));

  assert.ok(!items.includes("indent"));
  assert.ok(!items.includes("outdent"));
});

// ⚠️ DRAWN, NOT DROPPED. The first row of a group and a branch at the depth
// limit are RULES, and a rule you can only discover by the row being missing is
// indistinguishable from a feature that went away.
test("an indent that cannot act is still drawn, carrying its reason", () => {
  const first = menu
    .itemsFor({ ...NESTABLE, nest: { why: "indent_no_sibling", out: false } })
    .find((item) => item.action === "indent");

  assert.ok(first, "the row was dropped instead of greyed");
  assert.strictEqual(first.disabled, "indent_no_sibling");

  const deep = menu
    .itemsFor({ ...NESTABLE, nest: { why: "indent_too_deep", out: true } })
    .find((item) => item.action === "indent");

  assert.strictEqual(deep.disabled, "indent_too_deep");
});

// ⚠️ AND THE REASONS ARE REAL KEYS. `disabled` is handed to window.t() as one,
// so a typo here draws the key itself at the reader.
test("both refusals are words the product actually has", () => {
  const words = readFileSync("lang/en/app.php", "utf8");

  ["indent_no_sibling", "indent_too_deep", "'indent' => 'Indent'", "'outdent' => 'Outdent'"]
    .forEach((key) => assert.ok(words.includes(key), `${key} is missing`));
});

// ⚠️ AND `I` MAY NOT REACH A GREYED ROW. The keystroke handler resolves through
// `data-menu-key` on the rendered rows, which row() leaves off a refused one —
// so the permission answer and the refusal answer are both made once, where the
// row is built.
test("the two acts answer to keys of their own, and neither is a key in use", () => {
  assert.strictEqual(menu.shortcutFor("indent").token, "I");
  assert.strictEqual(menu.shortcutFor("outdent").token, "U");

  // Not O, which opens the task, and not S, which is the space picker.
  ["open", "boards"].forEach((action) => {
    assert.notStrictEqual(menu.shortcutFor(action).token, "I");
    assert.notStrictEqual(menu.shortcutFor(action).token, "U");
  });
});


test("a screen that offers the plan token turns the row on", () => {
  const element = {
    getAttribute: (name) => ({ "data-task-id": "7" }[name] ?? null),
    classList: { contains: () => false },
  };

  assert.strictEqual(onAScreenOffering(["dates", "ranks", "plan"]).stateOf(element).planTime, true);
  assert.strictEqual(onAScreenOffering(["dates", "ranks"]).stateOf(element).planTime, false);
});

test("the plan row is drawn only when the page asked for it", () => {
  const offered = actions(menu.itemsFor({ canEdit: true, done: false, type: "task", planTime: true }));

  assert.ok(offered.includes("plan-time"));
  // Beside "is it done", because it is the other half of the same question:
  // everything else about a date in this menu says when it is DUE.
  assert.strictEqual(offered[offered.indexOf("complete") + 1], "plan-time");

  const without = actions(menu.itemsFor({ canEdit: true, done: false, type: "task" }));

  assert.ok(!without.includes("plan-time"));
});

// ⚠️ AND IT IS OFFERED INSIDE THE PANEL, WHICH INVERTS THE TEST THAT USED TO
// STAND HERE. That one pinned `!state.inDrawer`, whose whole argument was that
// a sub-task row's write took thenReload's drawer branch, and that branch's
// view refresh swapped `.tasks-calendar`'s innerHTML and detached every element
// agenda.js had bound at load. That was true of the VANILLA drawer, which no
// longer exists; on the React panel the same branch asks TasksViewRefresh,
// which on `/mine` is the screen's own Inertia re-ask — no innerHTML swap, no
// detached bindings. Settled with the user rather than decided here.
//
// `offers('plan')` still gates it, and it asks the DOCUMENT, so this only ever
// reaches a panel opened over the one screen that draws a clock.
test("the plan row is offered inside the panel, where the page offers it at all", () => {
  const items = actions(menu.itemsFor({
    canEdit: true, done: false, type: "task", planTime: true, inDrawer: true,
  }));

  assert.ok(items.includes("plan-time"));
});

// And the gate that IS still the gate: a panel opened over a board or a list
// declares no `plan` token, so `stateOf()` sets no `planTime` and the row stays
// away — the reason it stays away is the page, never the panel.
test("the plan row is refused inside the panel where the page offers nothing", () => {
  const items = actions(menu.itemsFor({
    canEdit: true, done: false, type: "task", inDrawer: true,
  }));

  assert.ok(!items.includes("plan-time"));
});

// A block is a write, and the endpoint carries no `,edit` gate — but the file's
// rule is that the menu offers what the reader may do, and a viewer-role admin
// on somebody else's board reading this row would be told they may arrange work
// they cannot touch. The strip above it is drawn the same way.
test("a reader who may not edit is offered no plan row", () => {
  const items = actions(menu.itemsFor({ canEdit: false, done: false, type: "task", planTime: true }));

  assert.ok(!items.includes("plan-time"));
});

// ── The right-click menu on a TIME BLOCK, which is not a task's menu with rows
// taken out: it is rows of its own, each gated on something the page actually
// has. The count has moved three times and is deliberately not stated here.

test("a block offers done, and the way to undo it once it is", () => {
  assert.deepStrictEqual(
    menu.blockItemsFor({ done: false, open: "" }).filter((item) => !item.separator).map((item) => item.action),
    ["block-done", "block-remove"]
  );

  assert.deepStrictEqual(
    menu.blockItemsFor({ done: true, open: "" }).filter((item) => !item.separator).map((item) => item.action),
    ["block-undone", "block-remove"]
  );
});

// ⚠️ THE LINK IS THE TEST, NOT THE TASK ID. A bare block has no task at all,
// and a task block whose task the reader has lost sight of has no link —
// TimeBlockReader resolved the URL through the same visibility batch that
// resolved the title, so both arrive as an absent attribute and both mean the
// same thing: nowhere to go.
test("open task is offered only where the block carries somewhere to go", () => {
  const linked = menu
    .blockItemsFor({ done: false, open: "https://example.test/items/7/open" })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(linked, ["block-done", "block-open", "block-remove"]);

  assert.ok(!menu.blockItemsFor({ done: false, open: "" }).some((item) => item.action === "block-open"));
});

// ⚠️ THE ONE ROW ON THIS PANEL THAT TOUCHES THE TASK, and it is gated on the
// SERVER'S own narrower answer rather than on the peek id beside it.
// `data-block-task` is the visibility answer — a reader may plan an hour
// against a task on a board they can only view, and a block whose task somebody
// already ticked still carries it — so TimeBlockReader resolves "still open,
// and editable by this reader" separately and stamps `data-block-task-do`.
test("mark done and complete is offered only where the server said the task can be finished", () => {
  const offered = menu
    .blockItemsFor({
      done: false,
      open: "https://example.test/items/7/open",
      task: "7",
      taskDo: true,
    })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(offered, [
    "block-done",
    "block-done-task",
    "block-open",
    "block-remove",
  ]);

  // The peek survives without it, which is the case this gate exists for: an
  // hour planned against work the reader may only watch.
  const watching = menu
    .blockItemsFor({ done: false, open: "https://example.test/items/7/open", task: "7" })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(watching, ["block-done", "block-open", "block-remove"]);
});

// ⚠️ AND NEVER BESIDE "Mark not done". Unticking a block is the reader taking a
// claim on their own hours back, and there is no "and reopen the task" that
// belongs under it — reopening is a different act, with a different event, on
// the task's own menu.
test("a ticked block is offered no way to finish its task", () => {
  const items = menu
    .blockItemsFor({ done: true, open: "", task: "7", taskDo: true })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(items, ["block-undone", "block-remove"]);
});

// ⚠️ AND IT WEARS A DIFFERENT MARK FROM THE ROW ABOVE IT. Two rows one pixel
// apart carrying the same icon is how the wrong one gets pressed, and only one
// of the two is visible to the whole board.
test("the two ticking rows do not wear the same icon", () => {
  const items = menu.blockItemsFor({ done: false, open: "", task: "7", taskDo: true });
  const tick = items.find((item) => item.action === "block-done");
  const finish = items.find((item) => item.action === "block-done-task");

  assert.notStrictEqual(tick.icon, finish.icon);
});

// ⚠️ AND NO KEYBOARD SHORTCUT. "Mark done" owns Space and this row sits
// directly under it, so the only key that would read as its own is a second
// press of the one beside it — and a mis-hit finishes somebody's task rather
// than striking a chip through. `block-focus` is off the map for its own
// reason; this one is off it for this.
test("finishing a task from a block takes a deliberate press", () => {
  assert.strictEqual(menu.shortcutFor("block-done").token, "Space");
  assert.strictEqual(menu.shortcutFor("block-done-task"), null);
});

// Nothing brings a block back — there is no bin for that table — so Remove is
// the menu's danger row, as Delete is on a task.
test("remove is the block menu's danger row, and it is cut off from the rest", () => {
  const items = menu.blockItemsFor({ done: false, open: "" });
  const remove = items[items.length - 1];

  assert.strictEqual(remove.action, "block-remove");
  assert.strictEqual(remove.danger, true);
  assert.ok(items[items.length - 2].separator, "Remove sits against the rows above it");
});

// ⚠️ `data-block-id` AND NEVER `data-task-id`. That is the whole identity rule:
// a block carries its own attribute so the drawer, calendar-dnd.js,
// calendar-span.js and resort.js all walk past it, and this file — the one that
// knows both — routes on which is present rather than trying one and falling
// back.
test("a block's state is read off its own attribute", () => {
  const chip = {
    getAttribute: (name) => ({
      "data-block-id": "42",
      "data-block-open": "https://example.test/items/7/open",
      "data-block-focus": "https://example.test/focus?task=7",
      "data-block-task": "7",
      "data-task-id": "7",
    }[name] ?? null),
    hasAttribute: (name) => name === "data-block-task-do",
    classList: { contains: (name) => name === "is-done" },
  };

  const state = menu.blockStateOf(chip);

  assert.deepStrictEqual(state, {
    block: "42",
    done: true,
    open: "https://example.test/items/7/open",
    focus: "https://example.test/focus?task=7",
    task: "7",
    // ⚠️ A BARE ATTRIBUTE AND A FOURTH FACT. The three above are one
    // visibility answer said three times; this one also asked whether the task
    // is still open and whether this reader may edit it, so it is read with
    // hasAttribute() and carries no value to disagree with itself about.
    taskDo: true,
    // Phase A2: the series, in two attributes, plus whether the page has an
    // editor to open. Absent here — this chip belongs to no series.
    recurrence: "",
    repeat: "",
    editor: false,
  });
  // There is no `id` for a task write to reach for, even by mistake.
  assert.strictEqual(state.id, undefined);
});

// ⚠️ AND `task` IS READ OFF `data-block-task`, NOT OFF `data-task-id` — phase
// 9c, and this is the assertion that keeps the identity rule honest now that
// this file reads a task id off a block at all. A chip that somehow wore the
// task's own attribute must still answer "no task to peek at": every screen
// that draws a block is required not to draw `data-task-id` on it, and a menu
// that quietly accepted it would make that requirement unenforceable.
test("a block's peek is read off data-block-task and never off data-task-id", () => {
  const wrongAttribute = {
    getAttribute: (name) => ({
      "data-block-id": "42",
      "data-block-open": "https://example.test/items/7/open",
      "data-task-id": "7",
    }[name] ?? null),
    classList: { contains: () => false },
  };

  assert.strictEqual(menu.blockStateOf(wrongAttribute).task, "");
});

// ⚠️ ONE VISIBILITY ANSWER, SAID THREE TIMES. TimeBlockReader stamps the id and
// both URLs under the same `visibleTo()` batch, so a bare block and a block
// whose task the reader has lost carry none of the three — and the menu then
// draws no "Open task" row at all rather than one that peeks at nothing.
test("a bare block names no task, no link and no focus screen", () => {
  const bare = {
    getAttribute: (name) => ({ "data-block-id": "42" }[name] ?? null),
    classList: { contains: () => false },
  };

  const state = menu.blockStateOf(bare);

  assert.strictEqual(state.task, "");
  assert.strictEqual(state.open, "");
  assert.strictEqual(state.focus, "");
});

test("a chip carrying no block id has no block state to act on", () => {
  const chip = {
    getAttribute: () => null,
    classList: { contains: () => false },
  };

  assert.strictEqual(menu.blockStateOf(chip).block, "");
});

// ── Phase A2: the series rows, and the third id space they post to.

// ⚠️ THE ROWS ARE GATED ON THE EDITOR HAVING LOADED, the rule planItemsFor()
// already follows for "Plan the next slot": a menu that offers what it cannot do
// is still the file lying about itself. "Stop repeating" is NOT gated — it
// needs only the confirm dialog, which the file's layout carries everywhere.
test("the repeat rows are drawn only where the editor loaded", () => {
  const without = menu
    .blockItemsFor({ done: false, open: "", recurrence: "", editor: false })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(without, ["block-done", "block-remove"]);

  const with_ = menu
    .blockItemsFor({ done: false, open: "", recurrence: "", editor: true })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(with_, ["block-done", "block-repeat", "block-remove"]);
});

// ⚠️ A SERIES MEMBER GETS "edit" RATHER THAN "Repeat…", AND A SECOND DANGER ROW.
// The two are never both drawn: a block either belongs to a series or does not,
// and offering both would be offering to start a second one on top of the first
// — which the endpoint refuses.
test("a series member is offered the edit and the stop, and never a fresh repeat", () => {
  const items = menu
    .blockItemsFor({ done: false, open: "", recurrence: "9", editor: true })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(items, ["block-done", "block-recur-edit", "block-remove", "block-recur-stop"]);
  assert.ok(!items.includes("block-repeat"));
});

// ⚠️ THE STOP SURVIVES A MISSING EDITOR. Ending a series needs the confirm
// dialog and nothing else, so a page that somehow lacks the repeat editor can
// still stop a habit — it just cannot reshape one.
test("stop repeating does not need the editor, and edit does", () => {
  const items = menu
    .blockItemsFor({ done: false, open: "", recurrence: "9", editor: false })
    .filter((item) => !item.separator)
    .map((item) => item.action);

  assert.deepStrictEqual(items, ["block-done", "block-remove", "block-recur-stop"]);
});

// ⚠️ THE DELETE FORK IS TWO ROWS AND NOT A DIALOG WITH TWO ANSWERS, because
// TasksConfirm resolves a BOOLEAN and every one of its call sites reads it as
// one — so a fork asked through it would have to mean "yes = the whole series",
// the expensive answer hiding behind the ordinary one. Both rows are danger, and
// they are the last two.
test("the two ways of removing are two rows, both danger, both at the foot", () => {
  const items = menu.blockItemsFor({ done: false, open: "", recurrence: "9", editor: true });
  const last = items[items.length - 1];
  const secondLast = items[items.length - 2];

  assert.strictEqual(secondLast.action, "block-remove");
  assert.strictEqual(secondLast.danger, true);
  assert.strictEqual(last.action, "block-recur-stop");
  assert.strictEqual(last.danger, true);
});

// ⚠️ "Remove" IS RE-WORDED ON A SERIES MEMBER AND NOWHERE ELSE. Beside "Stop
// repeating" the bare word reads as though it might take both; on a block with
// no series there is nothing to tell it apart from, so it stays short.
test("remove says which one it takes only when there is another to confuse it with", () => {
  const alone = menu.blockItemsFor({ done: false, open: "", recurrence: "", editor: true });
  const inSeries = menu.blockItemsFor({ done: false, open: "", recurrence: "9", editor: true });

  const labelOf = (items, action) => items.find((item) => item.action === action).label;

  assert.notStrictEqual(labelOf(alone, "block-remove"), labelOf(inSeries, "block-remove"));
  // Same act, same endpoint, same tone — only the word changes.
  assert.strictEqual(
    alone.find((item) => item.action === "block-remove").danger,
    inSeries.find((item) => item.action === "block-remove").danger
  );
});

// ⚠️ A THIRD ID SPACE, AND IT IS READ OFF ITS OWN ATTRIBUTE. `block` is a row in
// task_time_blocks, `task` a row in tasks, `recurrence` a row in
// task_time_block_recurrences — three tables, three endpoints, and the cost of
// confusing two of them is a delete landing on the wrong one.
test("a block's series is read off data-block-recurrence and nothing else", () => {
  const chip = {
    getAttribute: (name) =>
      ({
        "data-block-id": "42",
        "data-block-recurrence": "9",
        "data-block-repeat": '{"frequency":"weekly","interval":1,"weekdays":"1,3","ends_on":null}',
      }[name] ?? null),
    classList: { contains: () => false },
  };

  const state = menu.blockStateOf(chip);

  assert.strictEqual(state.recurrence, "9");
  assert.strictEqual(state.block, "42");
  assert.match(state.repeat, /"frequency":"weekly"/);
  // The menu parses nothing: the shape travels as the raw string it was drawn
  // as, and only the editor reads it.
  assert.strictEqual(typeof state.repeat, "string");
});

// ⚠️ ABSENT IS "NOT A SERIES MEMBER", which is what the server draws for a block
// nobody has repeated AND for a reshaped occurrence — TimeBlockReader answers
// the badge off `attachedRuleIdOf()`, so a detached row carries neither
// attribute even though the database still holds its provenance.
test("a block with no series attribute is not a series member", () => {
  const chip = {
    getAttribute: (name) => ({ "data-block-id": "42" }[name] ?? null),
    classList: { contains: () => false },
  };

  const state = menu.blockStateOf(chip);

  assert.strictEqual(state.recurrence, "");
  assert.strictEqual(state.repeat, "");
});

// ⚠️ TWO TESTS RETIRED HERE WITH `resources/js/app/agenda.js`, AND WHAT THEY
// HELD IS WORTH RECORDING. Both drove that file's own `dropSeries()` /
// `restoreSeries()` against this file's `blockStateOf()`: a move or a resize
// detaches a block from its series on the server
// (`TaskTimeBlockService::detachFromSeries()`, inside `/blocks/{id}/move` and
// `/resize`), and the ⋯ is drawn from the ELEMENT — so a chip that kept
// `data-block-recurrence` through a drag went on offering "Repeats — edit…"
// and "Stop repeating", both of which post to the REAL rule. Drag one morning,
// press Stop repeating, lose the whole habit. The second held the other half:
// a refused save puts all three marks back, and a block that never had them
// does not come back carrying empty ones, because this file's menu reads
// PRESENCE.
//
// The reading half is untouched and still tested above ("a block with no
// series attribute is not a series member"). What is gone is the WRITING half
// and its only caller: `dropSeries`/`restoreSeries` were members of
// `window.TasksAgenda` with no reader anywhere outside this file, in a script
// whose own `[data-agenda-canvas]` guard returned on every document in this
// product — so the post-write patch they performed had not run in a long time.
// If `web/app/mine/agendaDrag.ts` ever needs to patch a dragged chip's series
// marks, this is the pair to restate, against that file.


// ⚠️ THE EDITOR IS ASKED OF THE PAGE, the way planStateOf()'s `slot` asks
// planner.js — and it asks for `ask` rather than for the object, because
// block-repeat.js exports its pure half unconditionally and hangs `ask` behind
// its own DOM guard.
test("the editor flag follows the export the row would actually call", () => {
  const chip = {
    getAttribute: (name) => ({ "data-block-id": "42" }[name] ?? null),
    classList: { contains: () => false },
  };

  assert.strictEqual(load().blockStateOf(chip).editor, false);
  assert.strictEqual(load({ TasksBlockRepeat: {} }).blockStateOf(chip).editor, false);
  assert.strictEqual(load({ TasksBlockRepeat: { ask: () => {} } }).blockStateOf(chip).editor, true);
});

// ⚠️ TWO ID SPACES, TWO ENDPOINTS, AND THE BRANCH MUST NOT MIX THEM. Creating
// posts to the BLOCK's id (the block is the template a rule is cut from);
// editing and stopping post to the RULE's. runBlock() lives below this file's
// DOM guard and does not exist under the test harness, so its body is read —
// the arrangement the phase-7 branches here already use.
test("the series acts post to the rule's own id, and the create to the block's", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const run = source.slice(source.indexOf("function runBlock"));
  const body = run.slice(0, run.indexOf("\n}\n"));

  assert.match(body, /'\/blocks\/' \+ id \+ '\/repeat'/);
  assert.match(body, /'\/block-recurrences\/' \+ state\.recurrence \+ '\/update'/);
  assert.match(body, /'\/block-recurrences\/' \+ state\.recurrence \+ '\/delete'/);
});

// ⚠️ GUARDED AT THE CALL AS WELL AS AT THE ROW. The row is only drawn where the
// editor answered present — but a keystroke, a stale panel or another file
// calling run() reaches the branch without passing that test, and a bare call
// would be a TypeError inside a menu press rather than a press that does
// nothing.
test("the editor rows degrade to nothing rather than throwing", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const run = source.slice(source.indexOf("function runBlock"));
  const branch = run.slice(run.indexOf("action === 'block-repeat'"), run.indexOf("action === 'block-recur-stop'"));

  assert.match(branch, /if \(!win\.TasksBlockRepeat \|\| !win\.TasksBlockRepeat\.ask\) \{\s*return;/);

  // And the stop refuses to post without a rule id, rather than building
  // `/block-recurrences//delete`.
  const stop = run.slice(run.indexOf("action === 'block-recur-stop'"));

  assert.match(stop.slice(0, stop.indexOf("askAboutSeriesStop")), /if \(!state\.recurrence\) \{\s*return;/);
});

// ⚠️ THE STOP'S SMALL PRINT IS THE WHOLE POINT OF ITS DIALOG. "Stop repeating"
// reads like switching something off; what the endpoint does is delete the rule
// AND every occurrence still to come — on days this page is not showing, which
// is exactly the cost the reader cannot see. So the sentences say all three
// halves: the ones ahead go, the past stays, and so does anything moved.
test("stopping a series says what it takes and what it leaves", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const ask = source.slice(source.indexOf("function askAboutSeriesStop"));
  const body = ask.slice(0, ask.indexOf("\n}\n"));

  assert.match(body, /time_block_recur_stop_confirm/);
  assert.match(body, /time_block_recur_stop_body/);
  assert.match(body, /time_block_recur_stop_kept/);
  assert.match(body, /tone: 'danger'/);
});

// ⚠️ AND THE ONE-BLOCK REMOVE PICKS UP A SECOND SENTENCE ON A SERIES MEMBER.
// The reader has just chosen between two rows; what they need confirmed is that
// they picked the small one.
test("removing one block of a series says the rest carries on", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const ask = source.slice(source.indexOf("function askAboutBlockRemoval"));
  const body = ask.slice(0, ask.indexOf("\n}\n"));

  assert.match(body, /time_block_recur_remove_one_body/);
  assert.match(body, /if \(series\)/);
});

// ⚠️ ASKED POSITIVELY, AND BEFORE THE TASK. A block would fall out of
// MENU_TARGETS on its own — that selector demands `data-task-id`, which a block
// has not got — but asking for the block first is what keeps the rule legible
// the day somebody widens the task selector.
test("the right-click menu resolves a block before it resolves a task", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const listener = source.slice(source.indexOf("addEventListener('contextmenu'"));
  const untilNextListener = listener.slice(0, listener.indexOf("addEventListener('pointerdown'"));

  // The `closest()` calls rather than the bare names: the comment above the
  // block branch explains itself by naming the task one, which is prose and
  // not order.
  assert.ok(
    untilNextListener.indexOf("closest(BLOCK_TARGETS)")
      < untilNextListener.indexOf("closest(MENU_TARGETS)"),
    "the task branch runs first"
  );
  assert.match(menu.BLOCK_TARGETS, /\[data-block-id\]/);
  assert.doesNotMatch(menu.BLOCK_TARGETS, /data-task-id/);
  assert.doesNotMatch(menu.MENU_TARGETS, /data-block-id/);
});

// ── Phase 9: the Home "Today" card's rows, and the planner's backlog rows.

// ⚠️ THE SAME ATTRIBUTE, A SECOND SPELLING. A block on Home is a row rather
// than a chip, and blockStateOf() needed no change at all to serve it — which
// is the whole argument for the attribute being the identity rather than the
// class. A Today row that is a TASK goes the other way, into MENU_TARGETS —
// through `[data-today-row][data-task-id]`, not the Blade class, since the
// dead-code sweep (phase 8 round 6, 2026-09-18) deleted
// `.tasks-today-row[data-task-id]`: no Blade view renders it any more and
// React's `TodayRow.tsx` carries `data-today-row` instead — and a Today row
// that is a MEETING is in neither set: the partial gives it no identity, so
// nothing here can resolve it.
test("a Today row is routed by which identity the server drew on it", () => {
  assert.match(menu.BLOCK_TARGETS, /\.tasks-today-row\[data-block-id\]/);
  assert.doesNotMatch(menu.MENU_TARGETS, /tasks-today-row/);
  assert.match(menu.MENU_TARGETS, /\[data-today-row\]\[data-task-id\]/);
  // Neither set can match a row with no identity at all.
  assert.doesNotMatch(menu.BLOCK_TARGETS, /\.tasks-today-row(?!\[)/);

  // ⚠️ AND IT IS OUT OF OPENERS, which is what keeps the drawer off it: the
  // row is already a link to the task's own address, and binding the panel to
  // it would give one press two answers.
  assert.ok(!menu.OPENERS.includes("tasks-today-row"));

  // The row says the same three things the menu reads. `home-card-
  // today_plan.blade.php` went with the rest of the vanilla front page;
  // `TodayRow.tsx` is its Tier A twin and wears the same `data-*` attributes
  // through `dataSet`.
  const row = readFileSync(
    "packages/ui/components/app/home/TodayRow.tsx",
    "utf8",
  );

  assert.match(row, /rowDataSet\.taskId = String\(row\.taskId\)/);
  assert.match(row, /rowDataSet\.blockId = String\(row\.blockId\)/);
  // ⚠️ ITS OWN, AND EMPTY. The page around it declares `ranks`, which is right
  // for a card of work and wrong for a clock — stateOf() reads an element's own
  // declaration in preference to the document's, and '' means "none of these".
  assert.match(row, /rowDataSet\.menuOffers = '';/);
});

// ⚠️ ONE PASSIVE-ELEMENT RULE, THREE BRANCHES. The task branch had the
// `data-menu-through` exception, the planner branch a bare copy of the
// selector, and the BLOCK branch none at all — which is how a block drawn as an
// `<a>` on Home came to have the browser's link menu swallowed, the one promise
// the task branch keeps. Extracted so they cannot drift again.
test("every contextmenu branch asks the same question about a passive element", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const listener = source.slice(source.indexOf("addEventListener('contextmenu'"));
  const untilHelper = listener.slice(0, listener.indexOf("function standsDownFor"));

  const asked = untilHelper.match(/standsDownFor\(event, (block|planRow|target)\)/g) || [];

  assert.deepStrictEqual(asked.sort(), [
    "standsDownFor(event, block)",
    "standsDownFor(event, planRow)",
    "standsDownFor(event, target)",
  ]);

  // And the selector lives in exactly one place now.
  const copies = source.match(/'input, textarea, select, a'/g) || [];

  assert.strictEqual(copies.length, 1, "one rule, one selector");

  // The exception is the LINK'S own, and it has to be inside the element the
  // press resolved to — an attribute on a link elsewhere is not this row's
  // business.
  const helper = source.slice(source.indexOf("function standsDownFor"));

  assert.match(helper, /passive\.hasAttribute\('data-menu-through'\) && within\.contains\(passive\)/);
});

// ⚠️ THE TODAY CARD'S LINK TAKES THE WHOLE ROW, so without the opt-out on it a
// right-click was swallowed everywhere and the ⋯ was the only way in — the
// defect 553e403ea fixed for the search modal's identically shaped rows. The
// one anchor left on that card is a BLOCK naming its task; a meeting stopped
// being one when its panel moved into this product, and a task's title is a
// button, which `standsDownFor()` never stands down over.
test("a menued Today row lets the right-click through its own link", () => {
  // `home-card-today_plan.blade.php` went with the rest of the vanilla front
  // page; `TodayRow.tsx` is its Tier A twin, and the `menued` fact it reads
  // is resolved server-side, in `HomeScreen.php`'s `todayRow()`, exactly
  // where the Blade partial's own `$todayRowMenued` used to be.
  const row = readFileSync(
    "packages/ui/components/app/home/TodayRow.tsx",
    "utf8",
  );

  assert.match(row, /dataSet=\{row\.menued \? \{ menuThrough: '' \} : undefined\}/);
  // The same question the ⋯ is drawn on, asked once — so a row can never grow
  // one without the other. All three identities are in it: a meeting has three
  // things to be asked and had no menu at all while it was a link out.
  assert.match(
    readFileSync("app/Services/HomeScreen.php", "utf8"),
    /'menued' => \$taskId !== null \|\| \$blockId !== null \|\| \$eventId !== null,/,
  );
});

// ⚠️ THE PLANNER'S OWN COPY OF THIS TEST RETIRED WITH `plan.blade.php` AT
// WORK SURFACES PAGE 13. It asserted `<a class="tasks-plan-row-title"
// data-menu-through` was present in the Blade view; `/plan` is
// `screens/App/Plan.tsx` now, and `ui/app/plan/PlanBacklogRow.tsx` is where
// that row's own right-click contract lives — out of this file's scope,
// which is `resources/js/web/menu/row.ts` read as a source string.

// ⚠️ A THIRD SET, BECAUSE A BACKLOG ROW IS A TASK DRAWN WITHOUT A TASK'S
// IDENTITY. `/plan` never writes a deadline, so its rows carry
// `data-plan-task` and never `data-task-id` — four other scripts bind the
// second — which is exactly what keeps them out of MENU_TARGETS.
test("the planner's backlog rows are a set of their own", () => {
  assert.strictEqual(menu.PLAN_TARGETS, ".tasks-plan-row[data-plan-task]");
  assert.doesNotMatch(menu.PLAN_TARGETS, /data-task-id/);
  assert.doesNotMatch(menu.MENU_TARGETS, /data-plan-task/);
  assert.doesNotMatch(menu.BLOCK_TARGETS, /data-plan-task/);
});

// ⚠️ RESOLVED IN BOTH PLACES A MENU IS OPENED FROM, or the ⋯ and the
// right-click would disagree about what a row is. Read off the source, because
// both are DOM listeners this stub has no way to fire.
test("a backlog row is resolved by the right-click and by the ⋯ alike", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  const contextmenu = source.slice(source.indexOf("addEventListener('contextmenu'"));
  const untilNextListener = contextmenu.slice(0, contextmenu.indexOf("addEventListener('pointerdown'"));

  assert.match(untilNextListener, /closest\(PLAN_TARGETS\)/);
  assert.match(untilNextListener, /openPlanMenu\(planRow/);
  // Asked before the task, for BLOCK_TARGETS' own reason.
  assert.ok(
    untilNextListener.indexOf("closest(PLAN_TARGETS)")
      < untilNextListener.indexOf("closest(MENU_TARGETS)"),
  );

  const click = source.slice(source.indexOf("closest('[data-row-menu]')"));
  const untilBlockNamed = click.slice(0, click.indexOf("function blockNamed"));

  assert.match(untilBlockNamed, /button\.closest\(PLAN_TARGETS\)/);
  assert.match(untilBlockNamed, /openPlanMenu\(planRow/);
});

// ⚠️ THREE ROWS, EACH GATED ON SOMETHING THE PAGE ACTUALLY HAS. A menu that
// offers what it cannot do is still the file lying about itself — the
// complaint stateOf() makes about an undeclared edit flag.
test("a backlog row offers only what the page can answer for", () => {
  const whole = actions(
    menu.planItemsFor({
      open: "/items/7/open",
      focus: "/focus?task=7",
      slot: true,
    }),
  );

  assert.deepStrictEqual(whole, ["backlog-open", "backlog-focus", "backlog-slot"]);

  // No link on the row, no "Open task"; no focus URL, no focus row; no
  // planner.js on the page, no booking row.
  assert.deepStrictEqual(
    actions(menu.planItemsFor({ open: "", focus: "", slot: false })),
    [],
  );
  assert.deepStrictEqual(
    actions(menu.planItemsFor({ open: "/t", focus: "", slot: false })),
    ["backlog-open"],
  );
});

// ⚠️ AND IT IS NOT itemsFor() WITH ROWS TAKEN OUT. Completing, re-ranking and
// rescheduling all belong on the screens that draw controls for them; the one
// row here that could be pressed by mistake and could not be undone from this
// page is the tick, so it is not offered at all.
test("a backlog row is never offered a task's own writes", () => {
  const offered = actions(
    menu.planItemsFor({ open: "/t", focus: "/f", slot: true }),
  );

  for (const forbidden of ["complete", "reopen", "delete", "priority", "convert", "duplicate"]) {
    assert.ok(!offered.includes(forbidden), forbidden);
  }
});

// ⚠️ THE PREFIX IS `backlog-`, NOT `plan-`, AND THAT IS LOAD-BEARING. The task
// menu already has an act called `plan-time` — the chip's "Plan time…" — and a
// `plan-` fork in run() would swallow it.
test("a backlog act can never be mistaken for the chip's own Plan time…", () => {
  const offered = actions(menu.planItemsFor({ open: "/t", focus: "/f", slot: true }));

  for (const action of offered) {
    assert.ok(action.startsWith("backlog-"), action);
  }

  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /if \(action\.indexOf\('backlog-'\) === 0\) \{/);
  assert.ok(!/action\.indexOf\('plan-'\) === 0/.test(source));
});

// ⚠️ IT POSTS NOTHING ITSELF. Two rows navigate to a URL the SERVER put on the
// page — this file assembles no URL for anything on it — and the third hands
// the row back to planner.js, which owns the create, its token and its
// one-attempt-on-the-wire guard.
test("a backlog row's acts navigate or hand over, and never post", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function runPlanRow");
  const body = source.slice(start, source.indexOf("\n}", source.indexOf("planNextSlot", start)));

  assert.ok(start > 0, "runPlanRow has been renamed");
  assert.doesNotMatch(body, /post\(/);
  assert.doesNotMatch(body, /\/items\//);
  assert.doesNotMatch(body, /\/blocks/);
  assert.match(body, /win\.location\.href = state\.open;/);
  assert.match(body, /win\.location\.href = state\.focus;/);
  assert.match(body, /win\.TasksPlanner\.planNextSlot\(state\.on!\)/);
  // ⚠️ AND IT DOES NOT RELOAD. The row stays where it is and the block is
  // painted on the clock beside it, which is why this page is one you stay on.
  assert.doesNotMatch(body, /thenReload/);
  assert.doesNotMatch(body, /location\.reload/);
});

// ⚠️ THE LAST ROW ASKS THE ENGINE, the way stateOf()'s `nest` asks list-dnd.js.
// planner.js exports planNextSlot only once it has found a canvas and a
// backlog, so its absence means "there is no clock here" — which is exactly
// when the row must not be drawn.
test("the booking row stands down where planner.js never ran", () => {
  const withoutPlanner = load();

  assert.strictEqual(
    withoutPlanner.planStateOf(stubRow({ "data-plan-task": "7" })).slot,
    false,
  );

  const withPlanner = load({ TasksPlanner: { planNextSlot: () => true } });

  assert.strictEqual(
    withPlanner.planStateOf(stubRow({ "data-plan-task": "7" })).slot,
    true,
  );
});

// ⚠️ "Open task" IS A URL THE SERVER BUILT, READ RATHER THAN ASSEMBLED — the
// `data-block-open` rule obeyed rather than bent. Blade's row drew its title
// as an `<a class="tasks-plan-row-title" href>` rendered from the named
// route, so that href IS the server's answer; the focus URL had no such twin
// and was always stamped as an attribute.
test("a backlog row's state is read off the markup and never assembled", () => {
  const state = menu.planStateOf(
    stubRow(
      { "data-plan-task": "7", "data-plan-focus": "/focus?task=7" },
      "/items/7/open",
    ),
  );

  assert.strictEqual(state.plan, "7");
  assert.strictEqual(state.open, "/items/7/open");
  assert.strictEqual(state.focus, "/focus?task=7");

  // A row drawn without either simply loses the rows that need them.
  const bare = menu.planStateOf(stubRow({ "data-plan-task": "7" }, null));

  assert.strictEqual(bare.open, "");
  assert.strictEqual(bare.focus, "");
});

// ⚠️ AND THE SAME URL IS READ OFF AN ATTRIBUTE TOO, BECAUSE TWO HOSTS DRAW
// THIS ROW. `ui/app/plan/PlanBacklogRow.tsx` can carry neither half of the
// Blade arm: `TierAStaysPortableTest` forbids a `className` anywhere under
// `resources/js/ui/`, so `.tasks-plan-row-title` can never be drawn there,
// and its title is a `Pressable` rather than an anchor. It stamps
// `PlannerController::show()`'s own `planOpenHrefs` as `data-plan-open`
// instead — the exact shape `data-plan-focus` beside it already takes — and
// without this arm a React backlog ⋯ drew two rows where Blade drew four.
test("a backlog row's open URL is also read off data-plan-open", () => {
  const state = menu.planStateOf(
    stubRow({
      "data-plan-task": "7",
      "data-plan-open": "/tasks/items/7/open",
      "data-plan-focus": "/focus?task=7",
    }),
  );

  assert.strictEqual(state.open, "/tasks/items/7/open");
  assert.strictEqual(state.focus, "/focus?task=7");

  // Both rows are drawn from it, exactly as they were from the anchor — and
  // those two alone, `menu` having been loaded with neither global, which is
  // the short menu a React `/plan` drew NONE of before this arm existed.
  assert.deepStrictEqual(
    actions(menu.planItemsFor(state)),
    ["backlog-open", "backlog-focus"],
  );

  // And an absent attribute is still an absent row, never a "/null".
  assert.strictEqual(
    menu.planStateOf(stubRow({ "data-plan-task": "7" })).open,
    "",
  );
});

// ⚠️ THE VANILLA ARM WINS WHERE BOTH ARE PRESENT, AND THE ORDER IS THE POINT.
// Where a row has an anchor, that anchor is its VISIBLE address — what a
// modified click follows, what "Copy task link" copies, what the page does
// with no JS — and a menu row that led somewhere else would be two answers to
// one question. No row in the product carries both today; the order is what
// keeps this file behaving identically if a Blade backlog is ever stood up
// again before Phase 8 retires it.
test("a backlog row's own link outranks the attribute where both are drawn", () => {
  const state = menu.planStateOf(
    stubRow(
      { "data-plan-task": "7", "data-plan-open": "/from-the-attribute" },
      "/from-the-anchor",
    ),
  );

  assert.strictEqual(state.open, "/from-the-anchor");
});

/**
 * A backlog row, as much of one as planStateOf() reads.
 *
 * @param {Object<string, string>} attributes
 * @param {?string} href The title link's own address, or null for no link —
 *        which is every React row, `.tasks-plan-row-title` being a class a
 *        Tier A view may not draw.
 */
function stubRow(attributes, href = null) {
  return {
    getAttribute: (name) => (name in attributes ? attributes[name] : null),
    querySelector: (selector) =>
      selector === ".tasks-plan-row-title" && href !== null
        ? { getAttribute: () => href }
        : null,
  };
}

// ⚠️ AND A BLOCK'S ACTS REACH A BLOCK'S ENDPOINTS. Every other write in this
// file posts to /tasks/items/{id}/…; these are the only ones that must not,
// and `state.id` is absent from a block's state precisely so a stray line
// below the fork could not build one.
//
// ⚠️ THE ONE DELIBERATE EXCEPTION LIVES OUTSIDE THIS FUNCTION, which is why
// the slice still holds: offerToLog() posts the time entry a ticked block
// offers, takes its task id from the SERVER'S answer, and is defined after
// askAboutBlockRemoval() so that this body stays provably clean. Its own
// endpoint is asserted further down.
test("the block acts post to the block endpoints and nowhere else", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function runBlock");
  const body = source.slice(start, source.indexOf("function askAboutBlockRemoval", start));

  assert.ok(start > 0, "runBlock has been renamed");
  assert.match(body, /'\/blocks\/' \+ id \+ '\/complete'/);
  assert.match(body, /'\/blocks\/' \+ id \+ '\/delete'/);
  assert.doesNotMatch(body, /\/items\//);
  // One endpoint and a boolean, not two verbs: /complete takes `done` either
  // way round, unlike a task's reopen. Read off `wanted`, which the tick's own
  // painter needs beside the payload — see "a block's tick paints and never
  // throws the page away" further down.
  //
  // ⚠️ AND TWO ACTIONS TICK. "Mark done and complete" sends the same
  // `{ done: true }` here and is told apart by what runs AFTER — the task write
  // lives outside this dispatcher, which is what the `/items/` assertion
  // above is guarding. Spelt as two comparisons rather than
  // `action !== 'block-undone'`, so an action added later and forgotten here
  // lands on the harmless half.
  assert.match(
    body,
    /const wanted = action === 'block-done' \|\| action === 'block-done-task';/,
  );
  assert.match(body, /\{ done: wanted \}/);
});

// ── Phase 9c: "Open task" peeks where there is a panel, and navigates where
// there is not.

// ⚠️ THE DRAWER FIRST, THE URL AS THE FLOOR — the exact shape run('open') has
// used for the task menu since there was one. Asserted on the SOURCE because
// the alternative is a jsdom and a whole page: what has to hold is the order of
// the two branches and the fact that neither was replaced by the other.
test("a block's Open task peeks where a panel loaded, and navigates where none did", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const run = source.slice(source.indexOf("function runBlock"));
  const branch = run.slice(run.indexOf("action === 'block-open'"), run.indexOf("action === 'block-remove'"));

  // The panel, asked for by the id the SERVER stamped.
  assert.match(branch, /win\.TaskDrawer && win\.TaskDrawer\.open && state\.task/);
  assert.match(branch, /win\.TaskDrawer\.open\(state\.task\)/);

  // And the navigation is still there underneath it, for every page that draws
  // a block without loading the drawer.
  assert.match(branch, /win\.location\.href = state\.open;/);

  // ⚠️ THE DRAWER IS ASKED FIRST. A fallback written above the thing it falls
  // back from is a fallback that always wins.
  assert.ok(
    branch.indexOf("TaskDrawer.open") < branch.indexOf("win.location.href"),
    "the panel is offered before the navigation it replaces",
  );
});

// ⚠️ AND THE FOCUS ROW STAYS PURE NAVIGATION. The focus screen IS a place — a
// timer, a scratchpad and one task filling the window — and there is nothing a
// 480px panel could show of it. Peeking at it would be a category error, not a
// missing feature.
test("open in focus still goes to the focus screen and never to the panel", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const run = source.slice(source.indexOf("function runBlock"));
  const branch = run.slice(run.indexOf("action === 'block-focus'"), run.indexOf("action === 'block-open'"));

  assert.match(branch, /win\.location\.href = state\.focus;/);
  assert.doesNotMatch(branch, /TaskDrawer/);
});

// ⚠️ THE BACKLOG ROW MAKES THE SAME TRADE, and it is the one this page most
// needed: `/plan` is a screen you STAY on — the reader is holding a day
// half-built — and the row's own menu used to be a way off it.
test("a backlog row's Open task peeks by the row's own id, and navigates without a panel", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const run = source.slice(source.indexOf("function runPlanRow"));
  const branch = run.slice(run.indexOf("action === 'backlog-open'"), run.indexOf("action === 'backlog-focus'"));

  // ⚠️ `state.plan` — `data-plan-task`, the planner's own spelling — and never
  // an id cut back out of the href beside it.
  assert.match(branch, /win\.TaskDrawer\.open\(state\.plan\)/);
  assert.match(branch, /win\.location\.href = state\.open;/);
  assert.ok(
    branch.indexOf("TaskDrawer.open") < branch.indexOf("win.location.href"),
    "the panel is offered before the navigation it replaces",
  );
});

// ⚠️ ASKED BEFORE IT GOES, in the file's own dialog. A block delete is HARD —
// no bin for that table — and what a reader will actually wonder is whether the
// TASK goes with it, which is what the small print is for.
test("removing a block asks first, and says the task survives", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function askAboutBlockRemoval");
  const body = source.slice(start, source.indexOf("\n}", start));

  assert.match(body, /win\.TasksConfirm!\.ask/);
  assert.match(body, /time_block_remove_confirm/);
  assert.match(body, /time_block_remove_body/);
  assert.match(body, /tone: 'danger'/);

  // And the write only happens on a yes.
  const run = source.slice(source.indexOf("function runBlock"));

  assert.match(run, /if \(!agreed\) \{\s*return;/);
});

// ── Phase 7: the block's two bridges — to the focus screen, and to the table
// that records hours.

// ⚠️ THE SAME GATE "Open task" IS DRAWN OFF, and a separate attribute. Both
// URLs come out of one visibility batch in TimeBlockReader, so a block that
// has lost the words has lost both ways in — but the menu reads each row off
// its own attribute rather than deriving one URL from the other.
test("open in focus is offered only where the block carries a focus url", () => {
  const linked = actions(
    menu.blockItemsFor({
      done: false,
      open: "https://example.test/items/7/open",
      focus: "https://example.test/focus?task=7",
    }),
  );

  assert.deepStrictEqual(linked, [
    "block-done",
    "block-open",
    "block-focus",
    "block-remove",
  ]);

  // A bare block, and a block whose task the reader has lost: no attribute,
  // no row.
  assert.ok(
    !menu
      .blockItemsFor({ done: false, open: "", focus: "" })
      .some((item) => item.action === "block-focus"),
  );
});

// ⚠️ THE TASK MENU'S OWN KEY AND ICON. A block's way to the focus screen is
// the same act said on another panel, so a second string for it would be one
// word translated two ways.
test("the block's focus row says what the task menu's focus row says", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function blockItemsFor");
  const body = source.slice(start, source.indexOf("\n}", start));

  assert.match(body, /action: 'block-focus'/);
  assert.match(body, /t\('open_in_focus'\)/);
  assert.match(body, /icon: 'fa-circle-dot'/);
});

// ⚠️ AND NO SHORTCUT, for the reason the task menu's own focus row gives: F is
// `follow-up`'s and every other mnemonic letter on this panel already means
// something.
test("the focus row carries no key, exactly as the task menu's does not", () => {
  assert.strictEqual(menu.shortcutFor("block-focus"), null);
  assert.strictEqual(menu.shortcutFor("open-focus"), null);
  // And the three that DO have one still do.
  assert.strictEqual(menu.shortcutFor("block-open").token, "O");
});

// ⚠️ THE URL IS THE SERVER'S. A task chip carries an id this file may read; a
// block carries none by design, so nothing here may assemble a focus link out
// of one.
test("the focus row goes where the chip says and builds no url of its own", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function runBlock");
  const body = source.slice(start, source.indexOf("function askAboutBlockRemoval", start));

  assert.match(body, /action === 'block-focus'/);
  assert.match(body, /win\.location\.href = state\.focus/);
  assert.doesNotMatch(body, /tasks\/focus\?task=/);
});

// ⚠️ RUN, NOT READ. Everything else about phase 7 in this file greps the
// source, which proves a line is PRESENT and never that the chain behaves —
// and this one has four gates, a dialog, a second POST and a promise that must
// not reject. `logMenu()` builds a window where the preference IS declared and
// the prompt answers whatever the case wants, so the offer can be driven the
// way rankWrite() and applyConvert() already are.
//
// ⚠️ `document.querySelector` ANSWERS ONLY ITS OWN SELECTOR. `logTimeOffered()`
// asks the document for `[data-menu-log-time]`, and a stub that answered
// everything would also make `offers('plan')` true and prove nothing about
// which question was asked.
function logMenu({ logTime = true, typed = "60", prompt = true, timeAmount = null } = {}) {
  const said = [];
  const asked = [];
  const stored = [];
  const recorded = recorder();

  const extra = {
    document: {
      body: null,
      documentElement: { lang: "en" },
      getElementById: () => null,
      querySelector: (selector) =>
        selector === "[data-menu-log-time]" && logTime ? {} : null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    addEventListener: () => {},
    // warn()'s floor when the toast is absent — see the file's own warn().
    // ⚠️ AND THE FLASH BELOW IS DELIBERATELY HALF A FLASH: `set` without
    // `say`, which is exactly the shape warn() falls through on. It used to be
    // "no `window.UIkit`"; the toast is `TasksFlash.say` now.
    alert: (message) => said.push(message),
    TasksFlash: { set: (message, status) => (stored.push({ message, status }), true) },
  };

  if (prompt) {
    extra.TasksPrompt = {
      ask: (options) => {
        asked.push(options);

        return Promise.resolve(typed);
      },
    };
  }

  if (timeAmount) {
    extra.TasksTimeAmount = { parse: timeAmount };
  }

  return { menu: load(extra, recorded.fetch), calls: recorded.calls, said, asked, stored };
}

/** The answer POST /tasks/blocks/{id}/complete gives for a block just ticked. */
function completed(overrides = {}) {
  return {
    success: true,
    changed: true,
    // ⚠️ THE SERVER'S ANSWER ABOUT THIS TASK, and the default is true because
    // the ordinary case is a reader who may log. TimeBlockController::complete()
    // sends it: filing minutes writes a time entry AGAINST THE TASK, which a
    // space viewer may not do though they may tick their own block.
    can_log: true,
    block: {
      id: 42,
      task_id: 7,
      block_date: "2026-08-28",
      duration_minutes: 60,
      completed_at: "2026-08-28T09:00:00+00:00",
      ...overrides.block,
    },
    ...overrides,
  };
}

// ⚠️ ONE OF THE TWO PLACES A BLOCK'S MENU POSTS TO A TASK ENDPOINT — the other
// is finishTaskBehind(), further down — and in both the id comes from the
// server's own answer to the complete rather than from the chip, which carries
// none. The date is the BLOCK'S, not today: a morning ticked off in the evening
// is still that morning's work.
test("the log offer posts the typed minutes and the block's own day", async () => {
  const { menu: m, calls, asked } = logMenu({ typed: "45" });

  const answer = completed();
  const back = await m.offerToLog("block-done", answer);

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, "/items/7/time");
  assert.strictEqual(calls[0].payload.minutes, 45);
  assert.strictEqual(calls[0].payload.entry_date, "2026-08-28");
  // The box opens on what the block PLANNED; what is filed is what was typed.
  assert.strictEqual(asked[0].value, "60");
  // And the complete's own answer travels on untouched, for thenReload().
  assert.strictEqual(back, answer);
});

// ⚠️ WHICH PLANNED HOUR THE MINUTES CAME OUT OF, off the SERVER'S answer like
// the task id and the date beside it — the chip carries no id a task write
// could reach, by construction. It is what gives Stats the
// planned-against-logged join; the endpoint treats an id it cannot vouch for as
// none at all, so a stale block costs a note rather than the minutes.
test("the log offer names the block the minutes came out of", async () => {
  const { menu: m, calls } = logMenu({ typed: "45" });

  await m.offerToLog("block-done", completed());

  assert.strictEqual(calls[0].payload.block_id, 42);
});

// ⚠️ FOUR GATES, AND THE OFFER IS SILENT UNLESS EVERY ONE OF THEM HOLDS. A menu
// press must not file into `task_time_entries` for a reader who never turned
// the box on, for a bare block with no task to log against, on an untick, or on
// a tick the server says transitioned nothing.
test("the log offer is silent unless every gate holds", async () => {
  const cases = [
    ["an untick", { action: "block-undone" }],
    ["a bare block", { answer: completed({ block: { task_id: null } }) }],
    ["a tick that changed nothing", { answer: completed({ changed: false }) }],
    ["a reader who never turned the box on", { logTime: false }],
    ["a page with no dialog", { prompt: false }],
  ];

  for (const [name, { action = "block-done", answer = completed(), logTime, prompt }] of cases) {
    const { menu: m, calls, asked } = logMenu({ logTime, prompt });

    const back = await m.offerToLog(action, answer);

    assert.strictEqual(calls.length, 0, `${name} filed a time entry`);
    assert.strictEqual(asked.length, 0, `${name} put a dialog on screen`);
    assert.strictEqual(back, answer, `${name} lost the complete's own answer`);
  }
});

// ⚠️ AN OLDER SERVER SIMPLY NEVER OFFERS. A cached client meeting a response
// from before `changed` existed reads it as absent, which is falsy — the safe
// half of the additive bargain.
test("a response with no changed key at all offers nothing", async () => {
  const answer = { success: true, block: completed().block };
  const { menu: m, calls } = logMenu();

  await m.offerToLog("block-done", answer);

  assert.strictEqual(calls.length, 0);
});

// ⚠️ BACKING OUT IS NOT A MISTAKE AND SAYS NOTHING. The tick already happened
// and is not undone; the reload proceeds either way.
test("declining the box files nothing and says nothing", async () => {
  const { menu: m, calls, said, stored } = logMenu({ typed: null });

  const answer = completed();
  assert.strictEqual(await m.offerToLog("block-done", answer), answer);
  assert.strictEqual(calls.length, 0);
  assert.deepStrictEqual(said, []);
  assert.deepStrictEqual(stored, []);
});

// ⚠️ THE BOX IS READ THE WAY THE DRAWER'S OWN BOX IS READ. A bare Number()
// refused "1h30" silently — the reader typed what they type into the other
// minutes field in this file and the entry was quietly not filed.
test("the box accepts what the drawer's minutes box accepts", async () => {
  const { menu: m, calls } = logMenu({
    typed: "1h30",
    // The real TasksTimeAmount, stubbed to its own contract: this file does
    // not re-implement the parser, tests/js/tasks-time-amount.test.mjs owns it.
    timeAmount: (raw) => (raw === "1h30" ? 90 : null),
  });

  await m.offerToLog("block-done", completed());

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].payload.minutes, 90);
});

// ⚠️ AND A REFUSAL IS SAID WHERE THE READER WILL SEE IT, which is a question
// about the press rather than about the sentence. The plain tick paints and
// leaves the page standing, so the answer is a toast; the flash would store the
// line for the reader's NEXT page load and print it there about an act long
// finished. The block stays ticked either way — the complete already happened
// and is not being undone over a typo.
test("something unreadable in the box is refused out loud, and the tick stands", async () => {
  const { menu: m, calls, said, stored } = logMenu({ typed: "soon", timeAmount: () => null });

  const answer = completed();
  assert.strictEqual(await m.offerToLog("block-done", answer), answer);

  assert.strictEqual(calls.length, 0, "an unreadable amount was posted anyway");
  assert.strictEqual(said.length, 1);
  assert.match(said[0], /1h30/);
  assert.deepStrictEqual(stored, [], "a sentence read in this document went to storage instead");
});

// ⚠️ AND THROUGH THE FLASH FOR THE ROW THAT DOES RELOAD. "Mark done and
// complete" takes work off the planner's backlog, which only the server draws,
// so runBlock() reloads after it — and a UIkit toast raised beside a reload is
// drawn for a few milliseconds and lost.
test("the same refusal goes to the flash when a reload is coming", async () => {
  const { menu: m, said, stored } = logMenu({ typed: "soon", timeAmount: () => null });

  await m.offerToLog("block-done-task", completed());

  assert.strictEqual(stored.length, 1);
  assert.strictEqual(stored[0].status, "danger");
  assert.match(stored[0].message, /1h30/);
  assert.deepStrictEqual(said, [], "a message that must outlive a reload went to a toast instead");
});

// Without time-amount.js on the page — `/plan` is one, today — a plain
// count of minutes still works and anything else is still refused.
test("a page without the parser still takes a plain number and refuses the rest", async () => {
  const plain = logMenu({ typed: "30" });
  await plain.menu.offerToLog("block-done", completed());
  assert.strictEqual(plain.calls[0].payload.minutes, 30);

  for (const bad of ["1h30", "0", "-5", "12.5", ""]) {
    const one = logMenu({ typed: bad });
    await one.menu.offerToLog("block-done", completed());
    assert.strictEqual(one.calls.length, 0, `"${bad}" was filed as minutes`);
  }
});

// ⚠️ IT NEVER REJECTS. thenReload()'s catch says "Could not save" AND skips the
// reload, so a failed time entry would report a failure for the complete that
// had already landed and leave the reader pressing the row again. The 403 this
// most often is — `/items/{task}/time` needs comment rights on the board
// — is also the one the server render cannot answer for in advance.
//
// ⚠️ AND `block-done-task` HERE, WHICH IS THE ACTION THAT RELOADS. The same
// refusal after a plain tick is a toast instead — see the pair above.
test("a reader who may not log against the task is never asked", async () => {
  // ⚠️ NOT THE SAME AS THE REFUSAL BELOW. That one asks, sends, and reports what
  // the server said; this one never asks at all, because the server already told
  // us the answer would be no. A prompt whose only outcome is a red toast is the
  // case `can_log` exists to remove — the reader ticked their own block, which
  // they may do, and the file has no business asking them a question about a
  // task they cannot write to.
  const asked = [];
  const sent = [];
  const m = load(
    {
      document: {
        body: null,
        documentElement: { lang: "en" },
        getElementById: () => null,
        querySelector: (selector) => (selector === "[data-menu-log-time]" ? {} : null),
        querySelectorAll: () => [],
        addEventListener: () => {},
      },
      addEventListener: () => {},
      TasksFlash: { set: () => true },
      TasksPrompt: { ask: () => (asked.push(1), Promise.resolve("60")) },
    },
    () => (sent.push(1), Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) })),
  );

  const answer = completed({ can_log: false });

  assert.strictEqual(await m.offerToLog("block-done-task", answer), answer);
  assert.deepStrictEqual(asked, [], "no prompt for a log that cannot land");
  assert.deepStrictEqual(sent, [], "and nothing sent");
});

test("an older server that says nothing about logging is not asked either", async () => {
  // The additive bargain `changed` takes: undefined reads as false, the offer is
  // declined, and a cached client loses an offer rather than showing a refusal.
  const asked = [];
  const m = load(
    {
      document: {
        body: null,
        documentElement: { lang: "en" },
        getElementById: () => null,
        querySelector: (selector) => (selector === "[data-menu-log-time]" ? {} : null),
        querySelectorAll: () => [],
        addEventListener: () => {},
      },
      addEventListener: () => {},
      TasksFlash: { set: () => true },
      TasksPrompt: { ask: () => (asked.push(1), Promise.resolve("60")) },
    },
    () => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) }),
  );

  const answer = completed();
  delete answer.can_log;

  assert.strictEqual(await m.offerToLog("block-done-task", answer), answer);
  assert.deepStrictEqual(asked, []);
});

test("a refused time entry is said through the flash and does not fail the tick", async () => {
  const said = [];
  const stored = [];
  const m = load(
    {
      document: {
        body: null,
        documentElement: { lang: "en" },
        getElementById: () => null,
        querySelector: (selector) => (selector === "[data-menu-log-time]" ? {} : null),
        querySelectorAll: () => [],
        addEventListener: () => {},
      },
      addEventListener: () => {},
      alert: (message) => said.push(message),
      TasksFlash: { set: (message, status) => (stored.push({ message, status }), true) },
      TasksPrompt: { ask: () => Promise.resolve("60") },
    },
    () =>
      Promise.resolve({
        ok: false,
        json: () => Promise.resolve({ success: false, error: "You cannot log time here." }),
      }),
  );

  const answer = completed();

  // Resolved, not rejected — that is the whole assertion.
  assert.strictEqual(await m.offerToLog("block-done-task", answer), answer);
  assert.deepStrictEqual(stored, [{ message: "You cannot log time here.", status: "danger" }]);
  assert.deepStrictEqual(said, [], "a message that must outlive a reload went to a toast instead");
});

// ── "Mark done and complete": the block's tick, and the task behind it.

// ⚠️ THE SECOND PLACE A BLOCK'S MENU POSTS TO A TASK ENDPOINT, and it lives
// outside runBlock() for the same reason offerToLog() does — that dispatcher is
// asserted free of `/items/` above. The id is the SERVER'S, off the
// complete's own answer, never the chip's `data-block-task`.
test("finishing the task posts to the task id the server just named", async () => {
  const recorded = recorder();
  const m = load({}, recorded.fetch);

  const answer = completed();
  const back = await m.finishTaskBehind("block-done-task", answer);

  assert.strictEqual(recorded.calls.length, 1);
  assert.strictEqual(recorded.calls[0].url, "/items/7/complete");
  // And the block complete's own answer travels on untouched, for the offer
  // that runs after it.
  assert.strictEqual(back.answer, answer);
  assert.strictEqual(back.finished, true);
});

// ⚠️ THE KEY THE ROUTE'S `idempotent` MIDDLEWARE IS INERT WITHOUT. Completing a
// REPEATING task spawns its successor, so a request that dies in transport
// after the server wrote grows a row nobody added when the reader presses again
// — and this branch's own failure sentence is what tells them to.
test("the task complete carries an idempotency key", async () => {
  const recorded = recorder();
  const m = load({}, recorded.fetch);

  await m.finishTaskBehind("block-done-task", completed());

  const key = recorded.calls[0].options.headers["X-Idempotency-Key"];

  // IdempotentWrite::KEY_PATTERN — 16 to 64 of [A-Za-z0-9_-]. Anything else is
  // treated as no key at all and the write simply runs.
  assert.match(key, /^[A-Za-z0-9_-]{16,64}$/);
});

// ⚠️ HELD ACROSS A TRANSPORT FAILURE, WHICH IS THE WHOLE POINT. A fresh key per
// press would leave the middleware inert exactly when it is needed: the retry
// after a request that may already have been written.
test("a retry after a dead request carries the same key", async () => {
  const calls = [];
  let dead = true;
  const m = load({ alert: () => {} }, (url, options) => {
    calls.push({ url, options });

    // No `status` on this one: nothing reached the server.
    if (dead) {
      return Promise.reject(new Error("Failed to fetch"));
    }

    return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
  });

  const first = await m.finishTaskBehind("block-done-task", completed());
  assert.strictEqual(first.finished, false);

  dead = false;
  await m.finishTaskBehind("block-done-task", completed());

  assert.strictEqual(calls.length, 2);
  assert.strictEqual(
    calls[0].options.headers["X-Idempotency-Key"],
    calls[1].options.headers["X-Idempotency-Key"],
  );
});

// ⚠️ AND SPENT ON A REFUSAL, NOT HELD. IdempotentWrite remembers every answer it
// stored, refusals included — so replaying the key would hand back the same 403
// after somebody had put the reader's board rights back, and the row would go on
// refusing for a reason nothing on screen could explain.
test("a refused task write does not hold its key for the retry", async () => {
  const calls = [];
  const m = load({ alert: () => {} }, (url, options) => {
    calls.push({ url, options });

    return Promise.resolve({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ success: false, error: "You cannot edit this task." }),
    });
  });

  await m.finishTaskBehind("block-done-task", completed());
  await m.finishTaskBehind("block-done-task", completed());

  assert.notStrictEqual(
    calls[0].options.headers["X-Idempotency-Key"],
    calls[1].options.headers["X-Idempotency-Key"],
  );
});

// ⚠️ AND THE KEY IS SPENT ON SUCCESS TOO. A second, deliberate press about the
// same task is a second act — the first one's answer must not be replayed at it.
test("a landed task write mints a fresh key next time", async () => {
  const recorded = recorder();
  const m = load({}, recorded.fetch);

  await m.finishTaskBehind("block-done-task", completed());
  await m.finishTaskBehind("block-done-task", completed());

  assert.notStrictEqual(
    recorded.calls[0].options.headers["X-Idempotency-Key"],
    recorded.calls[1].options.headers["X-Idempotency-Key"],
  );
});

// ⚠️ ONE ACTION AND NO OTHER. The plain tick, the untick, and anything routed
// through here later must not finish somebody's task — which is the whole
// reason the two ticking rows are two ACTIONS rather than one action and a
// flag.
test("only the row that asked for it finishes the task", async () => {
  for (const action of ["block-done", "block-undone", "block-remove", ""]) {
    const recorded = recorder();
    const m = load({}, recorded.fetch);
    const answer = completed();
    const back = await m.finishTaskBehind(action, answer);

    assert.strictEqual(back.answer, answer, action);
    // ⚠️ `true`, NOT false. "There was nothing to finish" is not a failure, and
    // the caller reads this to decide whether to go on — a plain tick must go
    // on exactly as it always has.
    assert.strictEqual(back.finished, true, action);
    assert.deepStrictEqual(recorded.calls, [], action);
  }
});

// ⚠️ AND A BARE BLOCK HAS NOTHING TO FINISH. The row is not drawn for one — the
// chip carries no `data-block-task-do` — and the same fact is asked again here,
// where it can be trusted, rather than assumed from the row having been drawn.
test("a block with no task behind it posts nothing", async () => {
  const recorded = recorder();
  const m = load({}, recorded.fetch);

  const bare = completed({ block: { task_id: null } });
  const back = await m.finishTaskBehind("block-done-task", bare);

  assert.strictEqual(back.answer, bare);
  assert.strictEqual(back.finished, true);
  assert.deepStrictEqual(recorded.calls, []);

  // An answer with no block at all — an older server, a shape nobody knows.
  const empty = { success: true };
  const none = await m.finishTaskBehind("block-done-task", empty);

  assert.strictEqual(none.answer, empty);
  assert.strictEqual(none.finished, true);
  assert.deepStrictEqual(recorded.calls, []);
});

// ⚠️ `changed` IS DELIBERATELY NOT A GATE HERE, where it is one for the time
// entry. That flag stops the same planned hour being FILED twice, because a
// time entry is a row and two of them are two rows; completing a task is
// idempotent. Gating on the transition would mean re-ticking a block whose task
// somebody meanwhile reopened left the task open — the row not doing what it
// says.
test("finishing the task does not wait for the block to have transitioned", async () => {
  const recorded = recorder();
  const m = load({}, recorded.fetch);

  await m.finishTaskBehind("block-done-task", completed({ changed: false }));

  assert.strictEqual(recorded.calls.length, 1);
  assert.strictEqual(recorded.calls[0].url, "/items/7/complete");
});

// ⚠️ IT NEVER REJECTS, AND THE SENTENCE SAYS WHICH HALF LANDED — ours — AND WHY
// — theirs. The block's own tick is already written and already painted, so a
// refusal here must not travel on as that write having failed; and a permission
// that changed and a task somebody binned want opposite next steps, so the
// endpoint's own words are kept rather than dropped on the floor.
//
// ⚠️ A TOAST, NOT THE FLASH. The chain does not reload after a refusal, so there
// is a document here to read it in; TasksFlash would hold the sentence until the
// reader's next page load and print it there about an act long finished.
test("a refused task complete is said out loud and does not fail the tick", async () => {
  const said = [];
  const stored = [];
  const m = load(
    {
      alert: (message) => said.push(message),
      TasksFlash: { set: (message, status) => (stored.push({ message, status }), true) },
    },
    () =>
      Promise.resolve({
        ok: false,
        status: 403,
        json: () => Promise.resolve({ success: false, error: "You cannot edit this task." }),
      }),
  );

  const answer = completed();

  // Resolved, not rejected — that is the whole assertion.
  const back = await m.finishTaskBehind("block-done-task", answer);

  assert.strictEqual(back.answer, answer);
  assert.strictEqual(back.finished, false);
  assert.deepStrictEqual(said, [
    "Time block marked done, but the task could not be completed. You cannot edit this task.",
  ]);
  assert.deepStrictEqual(stored, [], "a sentence read in this document went to storage instead");
});

// ⚠️ THE PREFERENCE IS A SERVER-RENDERED FACT, ASKED OF THE DOCUMENT — never a
// fetch per act, and deliberately NOT a `data-menu-offers` token: that
// attribute states what the SCREEN cannot do in place, which is true for every
// reader of it; this is true for one.
test("the log offer reads the reader's own tick off the page", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function logTimeOffered");
  const body = source.slice(start, source.indexOf("\n}", start));

  assert.match(body, /querySelector\('\[data-menu-log-time\]'\)/);
  assert.doesNotMatch(body, /fetch\(/);
});

// ⚠️ TasksPrompt, NOT TasksConfirm: a planned hour that took forty minutes is
// the common case, and a yes/no would file the plan instead of the work. The
// three sentences are pinned by KEY rather than by their words — what they say
// is the lang files' business, and asserting the English here would be this
// file holding a copy of it.
test("the minutes are asked for in an editable box, pre-filled with the plan", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("function askAboutLoggingBlock");
  const body = source.slice(start, source.indexOf("\n}", start));

  assert.match(body, /win\.TasksPrompt!\.ask/);
  assert.match(body, /time_block_log_confirm/);
  assert.match(body, /time_block_log_body/);
  assert.match(body, /time_block_log_label/);
});

// ⚠️ THE STOPPED-RUN OFFER'S TWO TESTS RETIRED HERE, ROUND 5 (2026-09-18),
// AND THE OFFER ITSELF WAS REBUILT RATHER THAN DROPPED. They read
// `resources/js/app/task-drawer.js`'s `offerTimeBlock()`: stopping a timer
// inside a planned block asks ONCE whether to tick that block — the reader has
// already typed their minutes, so there is no second question about the same
// afternoon — and a declined offer writes nothing.
//
// Round 5 found that `TaskSurface.tsx`'s `onStopTimer` had no such offer at
// all: it posted `/timer/stop` and re-asked, while `TaskController.php:3757`
// went on sending `time_block` in the answer and
// `time_block_stop_confirm`/`_body`/`_mark_done` went on existing in all three
// locales with nothing reading them. Both facts are asked of the real
// component now, in `web/app/task/__tests__/TaskSurface.test.tsx` — the offer
// drawn from the key the server may simply not send, the block ticked with
// `{done: true}` on a yes, nothing written on a no, and no second prompt about
// minutes on either answer.
//
// ⚠️ AND `web/menu/row.ts`'s `offerToLog()` DOCBLOCK STILL DRAWS THE BOUNDARY
// THIS PAIR DREW. It says the stopped run's path "never enters this file",
// which remains true — the panel still asks about the block itself — only the
// file on the other side of the boundary has changed.

// ⚠️ A BLOCK'S ⋯ NAMES ITS BLOCK THE OTHER WAY. The button is drawn on the
// wrapper, outside the chip carrying the identity — so it has to say which one
// it means, and it must not say it in `data-row-menu-for`, which menuTargetOf()
// resolves to a `[data-task-id]` and would answer null for.
test("the block row menu is named apart from the task one", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /getAttribute\('data-row-menu-block'\)/);
});

// ⚠️ THE LONG PRESS ALREADY STANDS DOWN ON ONE, and it does so for free: a
// block chip lives inside `.tasks-agenda-block`, which is in HANDLES because
// agenda.js moves a task's block by holding it. Nothing new was needed, and
// this is the assertion that says so rather than leaving it to be rediscovered.
test("a long press on a block is a drag being paid for, not a menu", () => {
  const handles = menu.HANDLES.split(",").map((one) => one.trim());

  assert.ok(handles.includes(".tasks-agenda-block"));
  assert.ok(handles.includes("[data-agenda-grip]"));
});

test("an element that states no rank ticks nothing", () => {
  const element = {
    getAttribute: (name) => ({ "data-task-id": "7" }[name] ?? null),
    classList: { contains: () => false },
  };

  assert.strictEqual(menu.stateOf(element).priority, "");
});

// ⚠️ THE ROW SAYS WHICH PANEL IT OPENS. openSub() and run() used to agree by
// both hard-coding "convert" — a pair of assumptions rather than a fact — and a
// bare `[data-menu-submenu]` would now hand P whichever flyout row came first.
test("a row opens the flyout it names, not the first one in the panel", () => {
  assert.deepStrictEqual(
    menu.submenuFor("priority").items({ priority: "high" }).map((item) => item.action),
    ["rank:urgent", "rank:high", "rank:medium", "rank:low"],
  );
  assert.deepStrictEqual(
    menu.submenuFor("convert").items({ type: "task" }).map((item) => item.action),
    ["type:task", "type:milestone", "type:approval", "subtask", "note", "space"],
  );

  // And the keystroke reaches the row for THIS act rather than the first
  // chevron in the panel.
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /querySelector\('\[data-menu-submenu="' \+ action \+ '"\]'\)/);
  assert.doesNotMatch(source, /querySelector\('\[data-menu-submenu\]'\)/);
});

// ⚠️ NULL, NEVER A DEFAULT. Falling back to `convert` turns a row whose panel
// was never registered into one that OPENS, labelled "Convert to" and holding
// convert's writes — so a reader pressing what they think is a label picker
// converts the task's kind instead.
test("a row naming a flyout that does not exist opens nothing", () => {
  assert.strictEqual(menu.submenuFor("labels"), null);
  assert.strictEqual(menu.submenuFor(null), null);
  assert.strictEqual(menu.submenuFor(""), null);
  // Not Object.prototype's own keys either.
  assert.strictEqual(menu.submenuFor("toString"), null);
});

// ⚠️ THE ENDPOINT THE DRAWER AND THE LIST ALREADY USE, with the one field:
// `title` is `sometimes` on an edit precisely so a partial payload is legal, and
// a priority-only endpoint would be a third way to write the column.
test("a rank is sent to the shared update endpoint, alone", () => {
  assert.deepStrictEqual(menu.rankWrite("rank:urgent", "low", 7), {
    url: "/items/7/update",
    payload: { priority: "urgent" },
  });

  // The one field, and nothing that would write back a stale title.
  assert.deepStrictEqual(
    Object.keys(menu.rankWrite("rank:low", "", 7).payload),
    ["priority"],
  );
});

// ⚠️ THE ROW IT ALREADY WEARS IS A NO-OP. It carries a tick, so pressing it
// means "yes, that one" — and every write here reloads the page, which would
// throw the reader's place away to change nothing.
test("picking the rank it already has writes nothing", () => {
  assert.strictEqual(menu.rankWrite("rank:high", "high", 7), null);
  // And a task nobody has ranked is not "already" any of them, however the
  // element states the absence.
  assert.ok(menu.rankWrite("rank:medium", "", 7));
  assert.ok(menu.rankWrite("rank:medium", null, 7));
});

// ⚠️ THE DIGITS QUICK ADD ALREADY SPELLS. `!1` through `!4` is how a priority is
// typed into the quick-add box; a second numbering here would be the product
// teaching two answers to one question.
test("the rank keys are quick add's own numbering", () => {
  const parse = readFileSync("packages/ui/components/app/quickAdd/parse.ts", "utf8");
  // ⚠️ `const PRIORITIES: Record<…>` SINCE ROUND 3 PORTED THE GRAMMAR. The
  // `[1]` below is the assertion: a shape this stops matching throws here
  // rather than iterating an empty match set and passing for free.
  const typed = /const PRIORITIES: Record<string, string> = \{([^}]+)\}/.exec(parse)[1];
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  for (const [, digit, rank] of typed.matchAll(/'(\d)':\s*'(\w+)'/g)) {
    assert.match(source, new RegExp(`'rank:${rank}': '${digit}'`), `${rank} is !${digit} in quick add`);
  }
});

// ⚠️ THE TICK IS BESIDE THE WORD, THE KEY HOLDS THE RIGHT EDGE. Drawn last, the
// tick sat in the column the keys are in and shunted the ticked row's key out
// of line — and a mark that far from "Medium" is one the eye has to travel to
// relate to anything.
test("the tick is drawn beside the label, ahead of the key", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const body = source.slice(source.indexOf("function row(item:"), source.indexOf("function fill("));

  assert.ok(
    body.indexOf("tasks-menu-current") < body.indexOf("shortcutFor(item.action"),
    "the tick is appended before the shortcut hint",
  );

  const css = readFileSync("resources/css/app.css", "utf8");

  // The label stops stretching on the one row that carries a tick...
  assert.match(css, /\.tasks-menu-item\.is-current > span \{ flex: 0 1 auto; \}/);
  // ...so the key needs its own claim on the right edge rather than being
  // pushed there by a label that grows.
  assert.match(css.slice(css.indexOf(".tasks-menu-key {")), /^[^}]*margin-left: auto;/);
});

// ⚠️ THE CALENDAR IS BOTH AT ONCE, and it is the only screen that is: the strip
// leads the menu, the priority row sits with the verbs below it, and a
// separator keeps the two apart. Each was pinned alone, which is exactly the
// pair an edit reordering them would slip past.
test("a calendar draws the strip and the priority row, in that order", () => {
  const items = menu.itemsFor({
    canEdit: true, done: false, type: "task", quickDates: true, ranks: true, priority: "high",
  });

  assert.ok(items[0].quick, "the strip still leads");
  assert.ok(items[1].separator, "and is still cut off from the verbs under it");

  const actions = items.filter((item) => !item.separator && !item.quick).map((item) => item.action);

  assert.ok(actions.includes("priority"));
  assert.ok(
    actions.indexOf("complete") < actions.indexOf("priority")
      && actions.indexOf("priority") < actions.indexOf("convert"),
    `priority sits between complete and convert, got ${actions.join(", ")}`,
  );
});

// ⚠️ A ROW THAT ANSWERS "WHICH ONE IS IT NOW" IS A RADIO. The tick is an empty
// <i> — it announces nothing — so without this a reader who cannot see it was
// read four identical rows and no current value, on the one panel that exists
// to say what a card draws as a colour.
test("the rows that carry a state say so, and the tick is decoration", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");

  assert.match(source, /setAttribute\('role', 'menuitemradio'\)/);
  assert.match(source, /setAttribute\('aria-checked', item\.current \? 'true' : 'false'\)/);
  // The check glyph is hidden from the reader that the attribute above serves.
  const tick = source.slice(source.indexOf("fas fa-check tasks-menu-current"));

  assert.match(tick.slice(0, tick.indexOf("appendChild")), /aria-hidden/);

  // ⚠️ AND ONLY THOSE ROWS. "Subtask" is a verb among three states in the same
  // flyout, and a radio that can never be checked is a lie about the group.
  assert.ok(
    !Object.prototype.hasOwnProperty.call(
      menu.convertItems("task").find((item) => item.action === "subtask"),
      "current",
    ),
  );
});

// ⚠️ THE FIFTH WAY A TASK IS DRAWN STATES ITS RANK TOO, AND THE TEST THAT SAID
// SO MOVED WITH THE ROW IT READ (round 5, 2026-09-18). A sub-task row is in
// `MENU_TARGETS` and the rank flyout is offered over it whenever the page
// beneath declares one — so a row naming no rank made the panel state "nobody
// has ranked this" about a task that is ranked, and then write a change that
// changes nothing. `resources/js/app/task-drawer.js`'s `renderSubtasks()` was
// where `data-priority` was written; it is `ui/app/task/TaskDetailView.tsx`'s
// `dataSet` now, and `TaskDetailView.test.tsx`'s "declares the five facts the
// menu module reads off the row" asserts it there beside the other four.

// ── The two keys the menu was missing, and the sentence after a follow-up.

/**
 * ⚠️ `S` IS NOT THE SPACE BAR. The bar is the token `Space` and completes a
 * task; this is the letter and opens the space picker. tokenForEvent() can
 * never confuse them — a one-character press cannot produce a five-character
 * token — and the match is by rendered row, not by this table.
 */
test("Add to space and Open in new window carry a key of their own", () => {
  assert.strictEqual(menu.shortcutFor("boards").token, "S");
  assert.strictEqual(menu.shortcutFor("new-window").token, "W");

  assert.strictEqual(menu.tokenForEvent({ key: "s" }), "S");
  assert.strictEqual(menu.tokenForEvent({ key: " " }), "Space");
});

/**
 * ⚠️ TWO ROWS ON ONE KEY IS A COIN TOSS. The keydown handler takes the first
 * `[data-menu-key="X"]` in the panel, so a duplicate letter makes which act
 * runs depend on the order itemsFor() happened to push them in.
 *
 * `complete` and `reopen` share `Space` deliberately and are never both drawn —
 * a task is done or it is not — so they are the one allowed pair.
 */
test("no two acts claim the same key", () => {
  const actions = [
    "duplicate", "follow-up", "complete", "approve", "convert",
    "priority", "boards", "open", "open-focus", "new-tab", "new-window", "copy-link", "delete",
  ];
  const seen = new Map();

  for (const action of actions) {
    // ⚠️ AN ACT WITH NO KEY CLAIMS NONE, and is skipped rather than left out of
    // the list above — so the day one is GIVEN a key, this check already covers
    // it instead of silently continuing not to.
    const shortcut = menu.shortcutFor(action);

    if (shortcut === null) {
      continue;
    }

    const token = shortcut.token;

    assert.ok(
      !seen.has(token),
      `${action} claims ${token}, which ${seen.get(token)} already has`,
    );
    seen.set(token, action);
  }

  // ⚠️ AND THE ONE THAT HAS NONE IS NAMED, so its absence is a decision on the
  // record rather than an oversight. "Open in focus" has only one mnemonic
  // letter, F, and `follow-up` has owned it since this menu shipped: taking it
  // would break the one thing a keyboard reader has memorised, and an unrelated
  // free letter would mean nothing on a panel where every other key does.
  assert.strictEqual(menu.shortcutFor("open-focus"), null);

  // The allowed pair, stated rather than left out of the list above.
  assert.strictEqual(menu.shortcutFor("reopen").token, menu.shortcutFor("complete").token);
});

// ── What a follow-up says afterwards.

const said = load({ location: { origin: "https://one.test" } }).followUpSaid;

/**
 * ⚠️ THE ONLY ACT IN THIS MENU THAT SAYS ANYTHING. A follow-up has no deadline,
 * so it lands on none of Overview's cards and may match no filter on a board:
 * the page reloaded and nothing changed, which reads as a dead button.
 */
test("a follow-up names itself and offers the way in", () => {
  assert.deepStrictEqual(said({ success: true, task_id: 41 }), {
    message: "Follow-up created.",
    link: { href: "/items/41/open", label: "Open it" },
  });
});

/**
 * ⚠️ DATA, NOT MARKUP, AND THIS IS THE TEST THAT SAYS WHY THE OLD ONE WENT.
 * This used to answer one string with a real `<a href>` concatenated into it,
 * because `UIkit.notification` rendered its message as HTML. Nothing renders
 * it as HTML any more — `ui/app/Flash.tsx` draws a message as one `Text` — so
 * that tag printed as literal characters to every reader who duplicated a task
 * or made a follow-up. The sentence and the way in are separate values now:
 * the toast draws the second as a pressable word, and the reload path can
 * write it to sessionStorage, which a callback could never have survived.
 */
test("the sentence carries no markup at all any more", () => {
  const made = said({ task_id: 41 });

  assert.doesNotMatch(made.message, /</, "nothing in this file builds a tag");
  assert.doesNotMatch(made.message, /&/, "and nothing escapes one either");
  assert.strictEqual(made.link.label, "Open it", "the two words are a label, not a fragment of HTML");
});

/**
 * ⚠️ A PATH, NEVER AN ABSOLUTE URL, AND IT IS NOT A STYLE CHOICE.
 * chrome/flashStore.ts's own `normalizeLink` accepts a same-origin absolute
 * path and refuses everything else — an absolute URL included, whatever its
 * origin — so `linkTo()`, which prepends `window.location.origin`, would have
 * its link silently dropped at the store. madeSaid() asks pathTo() instead.
 */
test("the way in is a path the flash store will accept, not the origin-prefixed url", () => {
  const made = said({ task_id: 41 });

  assert.strictEqual(made.link.href, "/items/41/open");
  assert.doesNotMatch(made.link.href, /one\.test/);
  assert.doesNotMatch(made.link.href, /^https?:/);
});

/**
 * ⚠️ THE ID IS READ AS A NUMBER, and anything that is not one is not a task,
 * so nothing is said at all. This used to be the safety argument for building
 * markup here; the markup has gone and the guard has not, because it is also
 * what keeps the product from linking to a route binding that cannot resolve.
 */
test("an answer that names no task is not linked to at all", () => {
  assert.strictEqual(said({ success: true }), null);
  assert.strictEqual(said({ task_id: 0 }), null);
  assert.strictEqual(said({ task_id: -3 }), null);
  assert.strictEqual(said({ task_id: '<img src=x onerror="alert(1)">' }), null);
  assert.strictEqual(said({ task_id: "7\" onmouseover=alert(1) x=\"" }), null);
  assert.strictEqual(said(null), null);
  assert.strictEqual(said(undefined), null);
});

/**
 * ⚠️ AND A TRANSLATION IS CARRIED VERBATIM NOW, WHICH IS THE POINT RATHER THAN
 * A RELAXATION. This file's standing rule is that a translation is not a place
 * markup can run from — everywhere else that is `textContent`; here it used to
 * be an escaper by hand, because the sentence was concatenated into HTML.
 * Nothing concatenates any more, and `ui/app/Flash.tsx` draws both halves as
 * text, so escaping would only mean the reader sees `&amp;` in the middle of
 * their own sentence. The `<script>` case is pinned as text to prove the
 * escaper's job is done by the renderer and not merely dropped.
 */
test("a translation is carried word for word, and is drawn as words", () => {
  const shouty = load({
    location: { origin: "https://one.test" },
    translate: (key) => (key === "made_open" ? "<script>alert(1)</script>" : "Done & dusted."),
  }).followUpSaid;

  const made = shouty({ task_id: 5 });

  assert.strictEqual(made.message, "Done & dusted.");
  assert.strictEqual(made.link.label, "<script>alert(1)</script>");
  // ⚠️ AND NOTHING WAS TURNED INTO AN ENTITY ON THE WAY. An `&amp;` here would
  // be a reader seeing it, because the only consumer left draws text.
  assert.doesNotMatch(made.message, /&amp;/);
});

// ── What the review found in the three lines above.

/**
 * ⚠️ A WHOLE NUMBER, NOT MERELY A FINITE ONE. `isFinite(made) && made > 0`
 * admits 7.5, which builds /tasks/items/7.5/open — a route binding that cannot
 * resolve. A toast that says the task was created and then 404s is worse than
 * the silence it replaced.
 */
test("a fractional id is not a task, and is not linked to", () => {
  assert.strictEqual(said({ task_id: 7.5 }), null);
  assert.strictEqual(said({ task_id: "7.5" }), null);
  assert.strictEqual(said({ task_id: Infinity }), null);
  assert.strictEqual(said({ task_id: 7 }).link.href, "/items/7/open");
  assert.strictEqual(said({ task_id: "7" }).link.href, "/items/7/open");
});

/**
 * ⚠️ THE APOSTROPHE THE READER ACTUALLY SAW. The escaper this replaces turned
 * `it's` into `it&#39;s` so it could be concatenated into an attribute — and
 * once the only consumer drew the string as text, `&#39;` is what landed on
 * screen, in the middle of a sentence, in every locale that punctuates. Both
 * quotes are pinned because both were being entity-encoded.
 */
test("quotes and apostrophes reach the reader as themselves", () => {
  const quoted = load({
    location: { origin: "https://one.test" },
    translate: (key) => (key === "made_open" ? `it's ready` : `he said "go"`),
  }).followUpSaid;

  const made = quoted({ task_id: 5 });

  assert.strictEqual(made.message, `he said "go"`);
  assert.strictEqual(made.link.label, `it's ready`);
  assert.doesNotMatch(made.message + made.link.label, /&#39;|&quot;/);
});

/**
 * ⚠️ THE SENTENCE IS NOT PART OF THE WRITE. Computed inside the write's own
 * `.then()`, a throw from the message function lands in the `.catch` that
 * belongs to the POST — reporting "Could not save" for a write that succeeded
 * and skipping the reload, so the reader retries and does it twice.
 */
test("a message that throws does not turn a good write into a failed one", async () => {
  const run = async (t) => {
    const recorded = recorder({ success: true, task_id: 41 });
    const notified = [];
    const reloaded = [];
    const flashed = [];
    const api = load(
      {
        clearTimeout: () => {},
        setTimeout: () => 0,
        location: { origin: "https://one.test", reload: () => reloaded.push(1) },
        TasksFlash: {
          // ⚠️ THE LINK IS RECORDED TOO, NOT ONLY THE SENTENCE. `set` takes
          // (message, status, link) now, and the whole point of part 3 is that
          // the way in is a third argument rather than markup inside the
          // first — a stub that kept only `message` would have gone on
          // agreeing with the build that printed the tag.
          set: (message, status, link) => (flashed.push({ message, status, link }), true),
          // ⚠️ FLATTENED SO THE OPTIONS ARE ASSERTABLE ALONGSIDE THE WORDS.
          // `UIkit.notification` took one bag; `say` takes (message, status,
          // {pos, timeout, link}) — recording all of them together is what
          // lets a test fail when a corner, a duration or a destination is
          // wrong, not only when the sentence is.
          say: (message, status, options) =>
            (notified.push({ message, status, ...options }), notified.length),
        },
        translate: t,
      },
      recorded.fetch,
    );

    api.act("follow-up", { id: 7, canEdit: true, done: false, type: "task" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    return { notified, reloaded, flashed, calls: recorded.calls };
  };

  // The happy path: one POST, one flash, one reload, nothing red.
  const ok = await run(undefined);

  assert.strictEqual(ok.calls.length, 1);
  assert.strictEqual(ok.calls[0].url, "/items/7/follow-up");
  assert.strictEqual(ok.reloaded.length, 1);
  assert.strictEqual(ok.flashed[0].message, "Follow-up created.");
  assert.deepStrictEqual(ok.flashed[0].link, { href: "/items/41/open", label: "Open it" });
  assert.deepStrictEqual(ok.notified.filter((one) => one.status === "danger"), []);

  // And the same write with a message function that blows up. The follow-up
  // exists either way; the only question is what the reader is told.
  const boom = await run(() => {
    throw new Error("no words");
  });

  assert.strictEqual(boom.calls.length, 1, "the write still happened");
  assert.strictEqual(
    boom.reloaded.length,
    1,
    "and the page still reloads — without it the new task is nowhere on screen",
  );
  assert.deepStrictEqual(
    boom.notified.filter((one) => one.status === "danger"),
    [],
    "a write that succeeded must never be reported as \"Could not save\"",
  );
  assert.deepStrictEqual(boom.flashed, [], "and nothing is claimed about it");
});

// ── a write asks for the view, and reloads only where there is none ─────────

/**
 * ⚠️ A RELOAD IS A REQUEST FOR THE WHOLE DOCUMENT TO GET ONE ELEMENT REDRAWN.
 * It costs the reader their scroll position — on a month view that is the whole
 * grid — every section they had folded, every branch they had opened, the rows
 * they had picked and the box they had typed into. view-refresh.js asks the
 * SAME url for the SAME page and swaps the view's own element for the answer,
 * which is the identical server truth with none of that thrown away.
 *
 * ⚠️ AND THE SENTENCE CHANGES SIDES WITH IT. TasksFlash exists to survive a
 * navigation; on a path where the document lives, it would hold the words until
 * the reader's NEXT page load and print them there, about an act finished
 * minutes ago.
 */
function acted(extra = {}) {
  const recorded = recorder({ success: true, task_id: 41 });
  const notified = [];
  const reloaded = [];
  const flashed = [];
  const api = load(
    {
      clearTimeout: () => {},
      setTimeout: () => 0,
      location: { origin: "https://one.test", reload: () => reloaded.push(1) },
      TasksFlash: {
        set: (message, status, link) => (flashed.push({ message, status, link }), true),
        say: (message, status, options) =>
          (notified.push({ message, status, ...options }), notified.length),
      },
      ...extra,
    },
    recorded.fetch,
  );

  return { api, notified, reloaded, flashed, calls: recorded.calls };
}

test("a priority set from the menu redraws the view instead of the page", async () => {
  const asked = [];
  const run = acted({
    TasksViewRefresh: { refresh: () => (asked.push(1), Promise.resolve()) },
  });

  run.api.act("rank:urgent", { id: 7, canEdit: true, done: false, type: "task", priority: "medium" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(run.calls.length, 1, "the write still happens");
  assert.strictEqual(asked.length, 1, "and the view is asked for again");
  assert.strictEqual(run.reloaded.length, 0, "without throwing the document away");
});

test("the sentence is said out loud on the path where the document lives", async () => {
  const run = acted({
    TasksViewRefresh: { refresh: () => Promise.resolve() },
  });

  run.api.act("follow-up", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepStrictEqual(run.flashed, [], "storage is for a sentence that must outlive a navigation");
  assert.strictEqual(run.notified[0].message, "Follow-up created.");
  assert.strictEqual(run.notified[0].status, "success");
  // ⚠️ AND THE WAY IN ARRIVES AS `link`, NOT INSIDE THE SENTENCE. This test
  // used to match /items\/41\/open/ against the MESSAGE and pass against the
  // build that printed `<a href="…">Open it</a>` at the reader in literal
  // characters — the sentence reached the right door and the link worked for
  // nobody. What the toast then draws for this pair is pinned against the real
  // store and the real DOM in resources/js/web/chrome/__tests__.
  assert.deepStrictEqual(run.notified[0].link, { href: "/items/41/open", label: "Open it" });
  assert.doesNotMatch(run.notified[0].message, /</);
});

/**
 * ⚠️ THE FLOOR IS THE RELOAD, AND IT KEEPS THE OLD ARRANGEMENT WHOLE. The write
 * landed and only the swap did not — offline, a session that expired mid-act —
 * so the reader must still end up looking at the server's answer rather than a
 * view one act behind, and the sentence goes back through storage because a
 * notification raised beside a reload is never read.
 */
test("a refresh that fails still reloads, and the sentence still survives it", async () => {
  const run = acted({
    TasksViewRefresh: { refresh: () => Promise.reject(new Error("offline")) },
  });

  run.api.act("follow-up", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(run.reloaded.length, 1, "the view must not be left one act behind");
  assert.strictEqual(run.flashed[0].message, "Follow-up created.");
  assert.deepStrictEqual(
    run.flashed[0].link,
    { href: "/items/41/open", label: "Open it" },
    "the way in has to survive the navigation too, which is why it is a pair and not a press",
  );
});

/**
 * The planner, search and the task's own page deliberately load no refresher —
 * each for a reason of its own — and there the reload is the honest answer.
 */
test("a page with no refresher reloads, exactly as it always did", async () => {
  const run = acted();

  run.api.act("complete", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(run.calls[0].url, "/items/7/complete");
  assert.strictEqual(run.reloaded.length, 1);
});

// ── The search modal's own row, painted in place ────────────────────────────

/**
 * ⚠️ WHY THIS IS PAINTED TOO, AND UNCONDITIONALLY — not only on a page with no
 * refresher. The quick-search overlay opens over every screen in the product,
 * so it sits outside every root view-refresh.js can swap: on a board exactly
 * as much as on a page with none at all. Completing a task by right-clicking a
 * search result left that result showing the task as still open until the box
 * was closed and searched again — a redraw behind it, or a reload, never
 * reaches a row inside it.
 *
 * ⚠️ AND IT IS A SEAM CALL NOW, NOT TWO `classList.toggle`s. Round 4b-i made
 * the overlay React (`packages/ui/components/app/search/SearchOverlay.tsx`): its
 * rows are drawn from state, not from markup this file may reach, so the two
 * `is-done` classes these tests used to watch would repaint nothing and be
 * wiped by the next render. `web/chrome/searchOverlayStore.ts` publishes
 * `window.TasksSearchResults.setDone` at module scope and this file calls it
 * — kept OFF `TasksSearchModal`, whose `{ open(): boolean }` shape three
 * other modules were written against.
 *
 * @returns {{ calls: Array<{ id: string|number, done: boolean }>, setDone: Function }}
 */
function searchResults() {
  const calls = [];

  return { calls, setDone: (id, done) => calls.push({ id, done }) };
}

test("completing a task from the search overlay strikes its own row through", async () => {
  const results = searchResults();
  const run = acted({ TasksSearchResults: results });

  run.api.act("complete", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepStrictEqual(results.calls, [{ id: 7, done: true }]);
});

test("reopening from the search overlay lifts the strikethrough back off", async () => {
  const results = searchResults();
  const run = acted({ TasksSearchResults: results });

  run.api.act("reopen", { id: 7, canEdit: true, done: true, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepStrictEqual(results.calls, [{ id: 7, done: false }]);
});

test("a page with no search overlay on it is patched silently", async () => {
  const run = acted();

  run.api.act("complete", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  // Nothing to assert but the absence of a throw: most presses come from a
  // board rather than from the box, and the menu patches unconditionally.
  assert.ok(true);
});

/**
 * ⚠️ AND A DELETE SHUTS A PANEL LEFT OPEN ON THE TASK THAT WENT. The reload
 * used to do this as a side effect of throwing the document away. The panel is
 * OUTSIDE every root view-refresh.js swaps, so with the page kept it simply
 * stays — and a reader who deleted a task from its card while the drawer stood
 * open beside it (docked or split, where the board is visible) was left reading,
 * and able to comment on, a task the database has not got.
 */
test("a delete shuts a drawer that was open on that very task", async () => {
  const dismissed = [];
  const run = acted({
    TaskDrawer: { dismissIf: (id) => (dismissed.push(id), true) },
    TasksViewRefresh: { refresh: () => Promise.resolve() },
    // ⚠️ THE PRODUCT'S OWN DELETE DIALOG, which is what askAboutDelete()
    // reads; without it the act resolves null and nothing is written.
    TasksDeleteDialog: { ask: () => Promise.resolve("keep") },
  });

  run.api.act("delete", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepStrictEqual(dismissed, [7], "the panel is told which task went");
  assert.strictEqual(run.calls[0].url, "/items/7/delete");
});

/**
 * ⚠️ ONLY WHEN IT IS THE SAME TASK, and that decision is the drawer's — this
 * file hands over an id and asks nothing about what is on screen. Every other
 * act leaves the panel alone: a priority set on a card behind an open drawer is
 * not a reason to lose the task the reader is working in.
 */
test("nothing but a delete asks the drawer to shut", async () => {
  const dismissed = [];
  const drawer = { dismissIf: (id) => (dismissed.push(id), true) };

  for (const action of ["rank:urgent", "complete", "duplicate", "follow-up"]) {
    const run = acted({
      TaskDrawer: drawer,
      TasksViewRefresh: { refresh: () => Promise.resolve() },
    });

    run.api.act(action, { id: 7, canEdit: true, done: false, type: "task", priority: "medium" });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  assert.deepStrictEqual(dismissed, []);
});

/**
 * ⚠️ WHERE THE MENU WAS OPENED IS READ OFF THE PAGE, SO THIS PAIR STANDS A PAGE
 * UP RATHER THAN HANDING `inDrawer` IN. Every test above goes through `act()`
 * with a state object; the line under test here is openMenu()'s own
 * `element.closest('#tasks-drawer, [data-task-panel]')`, and a fixture that
 * supplied the answer would have gone on passing throughout the period that
 * selector was `#tasks-drawer` alone — an element nothing in the product
 * renders any more, which left `inDrawer` permanently false and sent every
 * write on a panel sub-task row to `window.location.reload()`.
 *
 * @param {function(Object): Object} wrap What the row is put inside.
 * @returns {{reloaded: Array, quiet: Array, calls: Array, page: Object}}
 */
function pressedInside(wrap) {
  const row = el("div", {
    "data-task-row": "",
    "data-task-id": "7",
    "data-can-edit": "1",
    "data-task-type": "task",
  });
  const page = createDocument([wrap(row)]);
  const recorded = recorder({ success: true });
  const reloaded = [];
  const quiet = [];
  const window = {
    document: page,
    addEventListener: () => {},
    clearTimeout: () => {},
    setTimeout: () => 0,
    innerWidth: 1200,
    innerHeight: 800,
    location: { origin: "https://one.test", reload: () => reloaded.push(1) },
    // ⚠️ THE SEAM AS `TaskPanelHost.tsx` NOW PUBLISHES IT, `dismissIf` INCLUDED.
    // A stub of only `reload` would let a `dismissIf` that never arrives pass
    // as "nothing to call", which is the exact shape of the defect this change
    // closes.
    TaskDrawer: {
      reload: (options) => quiet.push(options),
      dismissIf: () => false,
    },
    TasksViewRefresh: { refresh: () => Promise.resolve() },
    TasksFlash: { set: () => true, say: () => 1 },
    // The priority ranks web/menu/row.ts reads — the same bargain load() above
    // makes, and `QUICK_ADD_RANKS` is where it is written down.
    TasksQuickAdd: { RANKS: QUICK_ADD_RANKS },
  };

  new Function("window", "document", "fetch", planForPrelude() + overlayPrelude() + browserScript(readFileSync("resources/js/web/menu/row.ts", "utf8")))(
    window,
    page,
    recorded.fetch,
  );

  window.TasksMenu.openMenu(row, { x: 10, y: 10 });
  fire(page.querySelector('[data-menu-action="complete"]'), "click", page);

  return { reloaded, quiet, calls: recorded.calls, page };
}

test("a row inside the React panel refreshes the panel instead of the document", async () => {
  const run = pressedInside((row) => el("div", { "data-task-panel": "side" }, [row]));

  await flush();

  assert.strictEqual(run.calls.length, 1, "the write still happens");
  assert.strictEqual(run.calls[0].url, "/items/7/complete");
  assert.deepStrictEqual(run.quiet, [{ quiet: true }], "and the panel re-asks, quietly");
  assert.strictEqual(run.reloaded.length, 0, "the reader keeps the task they were working in");
});

test("a row outside one still asks for the view, and falls back to the document", async () => {
  const run = pressedInside((row) => el("div", { class: "tasks-pane" }, [row]));

  await flush();

  assert.strictEqual(run.calls.length, 1);
  assert.deepStrictEqual(run.quiet, [], "there is no panel to refresh");
});

/**
 * ⚠️ THE VANILLA ARM IS STILL AN ARM. Nothing renders `#tasks-drawer` today,
 * and `web/app/mine/__tests__/boardDeletionMenu.test.ts` builds its whole
 * `inDrawer: true` fixture out of it — so dropping it from the selector would
 * silently turn eight of that file's cases into their opposite.
 */
test("the vanilla drawer's own element answers the same question", async () => {
  const run = pressedInside((row) => el("div", { id: "tasks-drawer" }, [row]));

  await flush();

  assert.deepStrictEqual(run.quiet, [{ quiet: true }]);
  assert.strictEqual(run.reloaded.length, 0);
});

/** A page with no drawer is not a reason to skip the write. */
test("a delete on a page with no panel still deletes", async () => {
  const run = acted({
    TasksViewRefresh: { refresh: () => Promise.resolve() },
    // ⚠️ THE PRODUCT'S OWN DELETE DIALOG, which is what askAboutDelete()
    // reads; without it the act resolves null and nothing is written.
    TasksDeleteDialog: { ask: () => Promise.resolve("keep") },
  });

  run.api.act("delete", { id: 7, canEdit: true, done: false, type: "task" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.strictEqual(run.calls.length, 1);
  assert.strictEqual(run.calls[0].url, "/items/7/delete");
});

// ── the duplicate says something only where the copy is nowhere ─────────────

/**
 * ⚠️ SILENT WHERE THE COPY IS VISIBLE. duplicate() carries the assignee, the
 * dates and the priority and lands the copy on the original's home board plus
 * every board it is linked to, so on a board, on My tasks and on Overview the
 * reader watches a second card arrive — a toast naming it is noise about
 * something already on screen.
 *
 * ⚠️ AND THE TEST FOR "VISIBLE" IS THE REDRAW. `TasksViewRefresh` is what
 * repaints the view behind the panel after a write; a screen without it has no
 * view to draw the copy into. Reading the refresher rather than naming the two
 * screens that lack it means this stays right if either of them gains one.
 */
test("a duplicate is announced only where nothing will draw it", () => {
  const withView = load({
    location: { origin: "https://one.test" },
    TasksViewRefresh: { refresh: () => Promise.resolve() },
  }).duplicateSaid;

  assert.strictEqual(withView({ task_id: 5 }), null);

  const withoutView = load({
    location: { origin: "https://one.test" },
  }).duplicateSaid;

  assert.deepStrictEqual(withoutView({ task_id: 5 }), {
    message: "Task duplicated.",
    link: { href: "/items/5/open", label: "Open it" },
  });
});

/**
 * The follow-up and the duplicate go through one builder, so the id guard is
 * solved once — a fractional id must be as unsayable here as it is there.
 */
test("the duplicate's link is guarded exactly as the follow-up's is", () => {
  const saidCopy = load({ location: { origin: "https://one.test" } }).duplicateSaid;

  assert.strictEqual(saidCopy({ success: true }), null);
  assert.strictEqual(saidCopy({ task_id: 0 }), null);
  assert.strictEqual(saidCopy({ task_id: 7.5 }), null);
  assert.strictEqual(saidCopy({ task_id: '<img src=x onerror="alert(1)">' }), null);
  assert.strictEqual(saidCopy(null), null);
});

// ── the untick–retick residual ──────────────────────────────────────────────

/**
 * ⚠️ TWO KEYS, TWO QUESTIONS. `changed` is about the TICK — true exactly on the
 * null→set transition, which is what stops a replay asking twice —
 * and `already_logged` is about the BOOKS. Unticking a block and ticking it
 * again really is a fresh transition, so `changed` comes back true, and before
 * this gate the offer came with it: two "yes"es and the same planned hour filed
 * twice.
 *
 * ⚠️ AND A DECLINED OFFER LEAVES NO ENTRY, so it is still offered. That is the
 * two-decisions case the file defends, kept intact by asking about entries
 * rather than about the tick's history.
 *
 * ⚠️ ABSENT IS "NOTHING TO SUPPRESS" — the additive bargain `changed` already
 * takes from the other side. A cached client meeting an older server, or one
 * whose `block_id` column has not landed, reads `undefined`, which is falsy,
 * and offers.
 */
test("a block whose minutes are already filed is not offered again", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const at = source.indexOf("function offerToLog(");
  const body = source.slice(at, source.indexOf("return Promise.resolve(parsed);", at));

  assert.ok(body.includes("|| !parsed.changed"), "the transition gate is untouched");
  assert.ok(body.includes("|| parsed.already_logged"), "and the books are the second gate");
  // ⚠️ POSITIVE, NOT `!parsed.already_logged` — the whole set of gates is a
  // list of reasons to stand down, and an absent key has to read as "no reason".
  assert.ok(!body.includes("!parsed.already_logged"));
});

// ── The tick, painted in place ──────────────────────────────────────────────

/**
 * ⚠️ WHY THIS IS PAINTED AT ALL. "Mark done" used to end at `thenReload()`,
 * whose floor is `window.location.reload()` — and on tasks/plan.blade.php that
 * floor is the only branch there is, because that page deliberately loads no
 * view-refresh.js (a swap of its clock would detach the canvas planner.js
 * resolved once). So striking a line through six words threw away the day the
 * reader was building. The agenda never showed it, because it HAS a refresher
 * to fall into.
 *
 * A block's tick is the one act small enough to paint: `is-done` carries the
 * strikethrough and the fade, and the ✓ carries the sentence a screen reader
 * gets. Everything else a block menu does changes the SHAPE of the clock.
 */

/**
 * One drawing of a block: a line with marks in it, and a title they sit before.
 *
 * @param {boolean} done Whether it arrives ticked.
 */
function blockDrawing(done = false) {
  const marks = [];
  const title = {};
  const classes = new Set(done ? ["is-done"] : []);

  title.parentNode = {
    insertBefore: (node, before) => {
      assert.strictEqual(before, title, "the tick goes immediately before the title");
      marks.push(node);
    },
    removeChild: (node) => marks.splice(marks.indexOf(node), 1),
  };

  if (done) {
    marks.push({
      className: "fas fa-check tasks-block-done-icon",
      attributes: {},
      parentNode: title.parentNode,
    });
  }

  return {
    marks,
    classes,
    classList: {
      contains: (name) => classes.has(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
    },
    querySelector: (selector) =>
      selector === ".tasks-block-done-icon"
        ? marks.find((mark) => mark.className.includes("tasks-block-done-icon")) || null
        : title,
  };
}

/**
 * A menu loaded over a document that answers `[data-block-id="N"]` with the
 * given drawings — a block is drawn twice at once whenever the front page's
 * "Today" card is on screen beside anything else.
 *
 * @param {Array<object>} drawings
 */
function painter(drawings) {
  const asked = [];

  return {
    asked,
    menu: load({
      document: {
        body: null,
        documentElement: { lang: "en" },
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: (selector) => {
          asked.push(selector);

          return selector.indexOf("data-block-id") === -1 ? [] : drawings;
        },
        addEventListener: () => {},
        createElement: () => ({
          className: "",
          attributes: {},
          setAttribute(name, value) {
            this.attributes[name] = value;
          },
        }),
      },
    }),
  };
}

test("ticking a block strikes it through and draws the ✓ before its title", () => {
  const chip = blockDrawing();
  const { menu: m, asked } = painter([chip]);

  m.paintBlockDone("42", true);

  assert.ok(asked.includes('[data-block-id="42"]'));
  assert.ok(chip.classes.has("is-done"));
  assert.strictEqual(chip.marks.length, 1);
  assert.strictEqual(chip.marks[0].className, "fas fa-check tasks-block-done-icon");
});

// ⚠️ AN `aria-label` WHERE EVERY OTHER MARK ON A CHIP CARRIES A `title`. The
// strikethrough is not text, so this ✓ is the only thing in a block's markup
// that says it is finished — app.partials.calendar-chip-body's own argument.
test("the ✓ says it is done in words, from the file's own key", () => {
  const chip = blockDrawing();
  const { menu: m } = painter([chip]);

  m.paintBlockDone(42, true);

  assert.strictEqual(chip.marks[0].attributes["aria-label"], "Completed");
});

// ⚠️ THE UNTICK–RETICK, which is one menu press each and entirely reasonable.
test("ticking a block that is already ticked leaves one ✓, not two", () => {
  const chip = blockDrawing(true);
  const { menu: m } = painter([chip]);

  m.paintBlockDone(42, true);

  assert.strictEqual(chip.marks.length, 1);
});

// ⚠️ BOTH HALVES COME OFF. blockStateOf() reads `is-done` back to decide which
// of the two rows the menu offers, so a patch that dropped only the ✓ would
// leave the panel offering the act it had just performed.
test("unticking takes the class and the ✓ away together", () => {
  const chip = blockDrawing(true);
  const { menu: m } = painter([chip]);

  m.paintBlockDone(42, false);

  assert.ok(!chip.classes.has("is-done"));
  assert.strictEqual(chip.marks.length, 0);
});

// ⚠️ EVERY DRAWING OF IT, not the chip the menu was opened on: one block is a
// chip on the clock and a row on the front page's "Today" card, and both carry
// `data-block-id`. Patching one would leave the other saying the opposite.
test("every drawing of one block is painted", () => {
  const onClock = blockDrawing();
  const onToday = blockDrawing();
  const { menu: m } = painter([onClock, onToday]);

  m.paintBlockDone(42, true);

  assert.ok(onClock.classes.has("is-done"));
  assert.ok(onToday.classes.has("is-done"));
});

// ⚠️ THE SELECTOR IS BUILT FROM AN ID, so it is checked before it is built —
// the same posture book() takes in planner.js. `data-block-id` is the server's
// and is numeric by construction; anything else is left alone rather than
// queried with.
test("an id that is not a block's is never made into a selector", () => {
  const { menu: m, asked } = painter([blockDrawing()]);

  m.paintBlockDone("nonsense", true);
  m.paintBlockDone("", true);
  m.paintBlockDone(0, true);
  m.paintBlockDone(-3, true);

  assert.deepStrictEqual(asked, []);
});

/**
 * ⚠️ AND THE ACT ITSELF NO LONGER RELOADS. Asserted on the source, because what
 * has to hold is which of the two helpers this branch reaches: `thenReload()`
 * ends at `window.location.reload()` on any page without a refresher, which is
 * exactly the page this was reported on.
 *
 * ⚠️ THE REFRESH IS STILL ASKED FOR WHERE THERE IS ONE — `refresh()`, never
 * `redraw()`, whose own floor is the reload. The chip is already right; the
 * swap is for what a tick moves that only the server knows, such as which row
 * the front page's "Today" card calls next up.
 *
 * ⚠️ AND THE ONE RELOAD THERE IS NOW IS FENCED BEHIND THE ROW THAT FINISHED A
 * TASK. "Mark done and complete" takes work off the planner's backlog, and
 * `/plan` loads no view-refresh.js to redraw that list — so the floor
 * comes back for that action alone. `redraw` and `thenReload` are still absent
 * outright: the first has the reload as its own floor, and the second would put
 * it back under the plain tick.
 */
test("a block's tick paints and never throws the page away", () => {
  const source = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const start = source.indexOf("// ⚠️ TWO ACTIONS TICK AND ONE UNTICKS");
  const body = source.slice(start, source.indexOf("Strike a block through", start));

  // ⚠️ THE CODE, WITHOUT THE PROSE. The branch's own comments name every one
  // of the three things it must not do, which is the point of them — so the
  // negative assertions below would be answered by the explanation rather than
  // by the behaviour.
  const code = body
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");

  assert.ok(start > 0, "the complete branch has moved");
  assert.match(code, /paintBlockDone\(id, wanted\)/);
  assert.match(code, /win\.TasksViewRefresh\.refresh\(\)/);
  assert.doesNotMatch(code, /thenReload/);
  assert.doesNotMatch(code, /redraw/);
  // The offer still sits between the write and everything after it.
  assert.match(code, /offerToLog\(action, parsed\)/);

  // ⚠️ THE REFRESHER IS TRIED FIRST AND RETURNS, so the reload below it is
  // reached only on a page that has none — never as a second redraw on top of
  // a swap that already happened.
  const tail = code.slice(code.indexOf("win.TasksViewRefresh"));

  // ⚠️ AND `finished` IS PART OF THE CONDITION, not just the action.
  // finishTaskBehind() resolves on a refusal too — it must, or the refusal
  // would be reported as the block's own tick having failed — so without this
  // the reload fired on the failure path and threw away the toast that is the
  // reader's only explanation, milliseconds after it was drawn.
  assert.match(
    tail,
    /return;[\s\S]*if \(action === 'block-done-task' && finished\) \{\s*win\.location\.reload\(\);/,
  );

  // And the plain tick still reaches no reload at all: the only one in the
  // branch is inside that action's own `if`.
  assert.strictEqual(code.match(/location\.reload/g).length, 1);

  // ⚠️ AND THE LOG OFFER IS BEHIND THE SAME FACT. Asking how many minutes to
  // file against a task the file has just said it could not touch is the
  // file talking over itself.
  assert.match(code, /finished \? offerToLog\(action, parsed\) : parsed/);

  // ⚠️ AND THE ROW IS RE-GUARDED AT THE CALL, the rule the repeat rows follow:
  // act() is exported, the drawer calls it, and a panel drawn before somebody's
  // board rights changed is still on screen. It falls back to the plain tick
  // rather than doing nothing — ticking the hour is the half this reader is
  // always allowed.
  assert.match(code, /if \(action === 'block-done-task' && !state\.taskDo\) \{\s*action = 'block-done';/);
});

// ──────────────────────────── adding a task where the reader is pointing

/**
 * A card, and whether it answers to being inside a board column's drop zone.
 *
 * ⚠️ THE STUB MATCHES ON WHAT THE SELECTOR ASKS FOR, NOT ON ITS EXACT
 * SPELLING — corrected 2026-09-10, stage 3's fix round. It used to answer only
 * to the literal string `".tasks-dropzone"`, so the moment `web/menu/row.ts`
 * widened that selector to `'.tasks-dropzone, [data-tasks-dropzone]'` — an
 * ADDITIVE change, so that a React board's Tier A card (which can carry no
 * class at all) is still recognised as being in a drop zone — this stub
 * answered `null` and the test failed on a behaviour that had not changed.
 *
 * A double that pins the spelling of a selector tests the implementation and
 * not the thing the implementation is for; a real `closest()` would have
 * matched either half of that list.
 */
function cardIn(zone) {
  return {
    getAttribute: (name) => ({ "data-task-id": "7" }[name] ?? null),
    classList: { contains: () => false },
    closest: (selector) => (String(selector).includes("tasks-dropzone") && zone ? {} : null),
  };
}

test("a card in a column on a screen offering place is offered both slots", () => {
  const state = onAScreenOffering(["ranks", "place"]).stateOf(cardIn(true));

  assert.strictEqual(state.place, true);

  const items = actions(menu.itemsFor({ ...state, canEdit: true }));

  assert.ok(items.includes("add-above"));
  assert.ok(items.includes("add-below"));
});

// ⚠️ MY TASKS' LAST COLUMN IS SOMEBODY ELSE'S BOARD. It has no drop zone — a
// card dropped out of it would be a task moved into the reader's private space
// — so a composer opened beside one would be typing into a space this screen
// does not own.
test("a card outside a drop zone is offered neither, screen or no screen", () => {
  const state = onAScreenOffering(["ranks", "place"]).stateOf(cardIn(false));

  assert.strictEqual(state.place, false);

  const items = actions(menu.itemsFor({ ...state, canEdit: true }));

  assert.ok(!items.includes("add-above"));
  assert.ok(!items.includes("add-below"));
});

test("and a screen that never declared it offers neither", () => {
  const state = onAScreenOffering(["ranks"]).stateOf(cardIn(true));

  assert.strictEqual(state.place, false);
});

test("the two slots are refused to a reader who may not edit", () => {
  const items = actions(menu.itemsFor({
    canEdit: false, done: false, type: "task", place: true,
  }));

  assert.ok(!items.includes("add-above"));
  assert.ok(!items.includes("add-below"));
});

/** The empty stretch of a column, with or without its "Add task" button. */
function columnWith(button) {
  const column = { querySelector: (selector) => (button ? { selector } : null) };

  return {
    closest: (selector) =>
      (selector === ".tasks-column[data-section-id]" ? column : null),
  };
}

// ⚠️ READ OFF THE COLUMN'S OWN BUTTON, never off a page-wide flag: the board
// draws that button exactly where a task may be added, so the menu offers what
// the screen already offers rather than by a second rule that can disagree.
test("the column menu takes its permission from the column's Add task button", () => {
  const may = menu.columnStateOf(columnWith(true));
  const mayNot = menu.columnStateOf(columnWith(false));

  assert.strictEqual(may.canEdit, true);
  assert.strictEqual(mayNot.canEdit, false);

  assert.deepStrictEqual(
    menu.columnItemsFor(may).map((item) => item.action),
    ["add-here"],
  );
  assert.deepStrictEqual(menu.columnItemsFor(mayNot), []);
});

// Nothing to offer is a reason not to open — openColumnMenu()'s own guard, the
// rule the planner's and the cabinet's menus already follow.
test("a press outside any column has no column state to draw", () => {
  const state = menu.columnStateOf({ closest: () => null });

  assert.strictEqual(state.column, null);
  assert.deepStrictEqual(menu.columnItemsFor(state), []);
});

// ⚠️ THE COLUMN IS ASKED ABOUT LAST, and that is load-bearing: a card sits
// INSIDE a column, so a column asked about before the task branch would answer
// for every right-click on the board and the task menu would never open.
test("the column branch stands behind the task branch", () => {
  const code = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const handler = code.slice(code.indexOf("document.addEventListener('contextmenu'"));

  assert.ok(
    handler.indexOf("openMenu(target,") < handler.indexOf("openColumnMenu(column,"),
  );
  // And only on a screen that declared the token.
  assert.match(handler, /offers\('place'\) \? source\.closest\('\.tasks-column'\) : null/);
});

// ⚠️ THE MENU MAKES NOTHING ITSELF. All three rows open task-create.js's
// composer — one create path, one card builder, one idempotency token — rather
// than a second one that would be where the board's two ways of adding a task
// came to disagree.
test("every add row hands over to the one composer", () => {
  const code = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const body = code.slice(code.indexOf("function runAdd("), code.indexOf("Do one of the nine"));

  assert.match(body, /win\.TaskCreate\.composeIn\(column, null\)/);
  assert.match(body, /win\.TaskCreate\.composeBeside\(card, action === 'add-above'\)/);
  // No endpoint of its own: this branch writes nothing at all.
  assert.doesNotMatch(body, /fetch\(/);
});

// ── A Google Calendar meeting, which is the sixth identity this file routes on.
//
// ⚠️ IT HAD NO MENU AT ALL UNTIL THE CHIP STOPPED BEING A LINK. An `<a href>`
// to calendar.google.com has nothing to offer a right-click, and the whole of
// what this product could say about a meeting was "go and look at it in
// Google". These tests pin the three rows that replaced that.

test("a meeting is its own target set and is never a task", () => {
  // ⚠️ FOUR SPELLINGS, ONE RULE — the calendar's chip, Home's "Today" row,
  // `/mine`'s and `/plan`'s own React chip, and that Today row once React
  // draws it. eventStateOf() reads the attributes and nothing else, so serving
  // the other three cost it nothing.
  //
  // ⚠️ AND THE LAST TWO NAME NO CLASS, WHICH IS AN OPT-IN AND NOT A WIDENING:
  // `@piju/ui` exposes no `className`, so neither a React Today row nor a
  // React calendar chip can wear a class even in principle; they mark
  // themselves `data-today-row` and `data-mine-cal-chip`. The identity
  // attribute is still required beside each — a bare `[data-today-row]` would
  // hand this set the card's task and block rows as well, and a bare
  // `[data-mine-cal-chip]` the whole grid.
  assert.strictEqual(
    menu.EVENT_TARGETS,
    ".tasks-calendar-item[data-event-id], .tasks-today-row[data-event-id]" +
      ", [data-mine-cal-chip][data-event-id]" +
      ", [data-today-row][data-event-id]",
  );

  const classless = menu.EVENT_TARGETS.split(", ").filter((one) => !one.includes("."));

  assert.deepStrictEqual(classless, [
    "[data-mine-cal-chip][data-event-id]",
    "[data-today-row][data-event-id]",
  ]);
  // ⚠️ THE IDENTITY RULE. Twenty files in this product bind `data-task-id`; a
  // meeting wearing it would be handed to all of them, and none of them has an
  // endpoint that could do anything with a Google event.
  assert.doesNotMatch(menu.EVENT_TARGETS, /data-task-id/);
  assert.doesNotMatch(menu.MENU_TARGETS, /data-event-id/);
});

// ⚠️ AND IT IS THE SAME LIST `web/chrome/eventDetailStore.ts` KEEPS, SPELT THE
// SAME WAY. That module's `SHAPES` is the shapes a meeting is drawn in and
// `CHIPS` pairs each with `[data-event-id]`; this file's EVENT_TARGETS is what
// the ⋯ menu and the right-click resolve. The two answer about the same chip,
// and for one round they disagreed: `SHAPES` had learnt `[data-mine-cal-chip]`
// and this had not, so hiding a `/mine` meeting repainted a chip whose menu
// could not be opened at all. Held together here rather than left to agree by
// habit — that module's own docblock says what the disagreement costs.
test("the menu's meeting targets are the event panel's own CHIPS, spelt identically", () => {
  const store = readFileSync("resources/js/web/chrome/eventDetailStore.ts", "utf8");
  const listed = store.slice(
    store.indexOf("export const SHAPES"),
    store.indexOf("export const CHIPS"),
  );
  const shapes = [...listed.matchAll(/^\s*'([^']+)',$/gm)].map((match) => match[1]);

  assert.deepStrictEqual(
    shapes.map((shape) => `${shape}[data-event-id]`).join(", "),
    menu.EVENT_TARGETS,
  );
});

test("a meeting reads what it is off the chip", () => {
  const chip = {
    getAttribute: (name) =>
      ({
        "data-event-id": "evt-1",
        "data-event-url": "https://www.google.com/calendar/event?eid=abc",
        "data-event-hidden": "1",
      })[name] || null,
  };

  const state = menu.eventStateOf(chip);

  assert.strictEqual(state.event, "evt-1");
  assert.strictEqual(state.url, "https://www.google.com/calendar/event?eid=abc");
  // ⚠️ THE ATTRIBUTE, NOT THE CLASS. `is-muted` is what the reader sees; this
  // is what the menu asks, so the panel is not tied to a stylesheet's spelling.
  assert.strictEqual(state.hidden, true);
});

test("a meeting that is not hidden reads as not hidden", () => {
  const chip = { getAttribute: () => null };

  assert.strictEqual(menu.eventStateOf(chip).hidden, false);
  assert.strictEqual(menu.eventStateOf(chip).event, "");
});

test("a meeting offers the panel, Google and the hide", () => {
  const items = menu.eventItemsFor({
    event: "evt-1",
    url: "https://www.google.com/calendar/event?eid=abc",
    hidden: false,
    panel: true,
  });

  assert.deepStrictEqual(
    items.filter((item) => !item.separator).map((item) => item.action),
    ["event-open", "event-google", "event-hide"],
  );
});

// ⚠️ THE ROW SAYS THE OPPOSITE WORD WHEN THE MEETING IS ALREADY QUIET. One
// act, two names, chosen from the state the chip carries.
test("a hidden meeting is offered the way back", () => {
  const items = menu.eventItemsFor({
    event: "evt-1",
    url: "",
    hidden: true,
    panel: true,
  });

  assert.deepStrictEqual(
    items.filter((item) => !item.separator).map((item) => item.action),
    ["event-open", "event-show"],
  );
});

// ⚠️ EVERY ROW IS GATED ON SOMETHING THE PAGE ACTUALLY HAS — the rule the block
// and the backlog row already follow. A calendar shared as free/busy publishes
// no per-event address, so there is nowhere for "Open in Google Calendar" to
// go and the row is absent rather than a link to nothing.
test("a meeting with no link is not offered Google", () => {
  const items = menu.eventItemsFor({ event: "evt-1", url: "", hidden: false, panel: true });

  assert.deepStrictEqual(
    items.filter((item) => !item.separator).map((item) => item.action),
    ["event-open", "event-hide"],
  );
});

// ⚠️ AND THE PANEL ROW IS GATED ON event-detail.js HAVING LOADED. A menu that
// offers what it cannot do is still the product lying about itself — and the
// hide row survives, because that write goes through the same file but is
// published above its DOM guard.
test("a page without the details panel still offers the other two rows", () => {
  const items = menu.eventItemsFor({
    event: "evt-1",
    url: "https://www.google.com/calendar/event?eid=abc",
    hidden: false,
    panel: false,
  });

  assert.deepStrictEqual(
    items.filter((item) => !item.separator).map((item) => item.action),
    ["event-google", "event-hide"],
  );
});

// ⚠️ NOTHING A MEETING IS ASKED MAY REACH A TASK ENDPOINT. `state.id` is absent
// by construction in eventStateOf(), and the fork in run() sits above every
// line that reads one — this is the same guarantee the block body already
// carries, asserted the same way.
test("the meeting body touches no task endpoint and writes through one file", () => {
  const code = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const body = code.slice(
    code.indexOf("function runEvent("),
    code.indexOf("Open the board's composer"),
  );

  assert.doesNotMatch(body, /\/items\//);
  assert.doesNotMatch(body, /fetch\(/);
  // The hide posts through the one file that owns the endpoint and repaints
  // EVERY chip for the meeting — a bar crossing three days is drawn once per
  // week row.
  assert.match(body, /win\.TasksEventDetail\.setHidden\(id, action === 'event-hide'\)/);
  // Off-site, in a new tab, and handed no window reference: following it in
  // place is what threw the reader's month away.
  //
  // ⚠️ AND THE ADDRESS IS RE-CHECKED FIRST, which is what this line used to
  // assert the absence of. `data-event-url` is validated at write time by
  // GoogleEventNormaliser, and every OTHER consumer of it re-checks anyway
  // through TasksEventDetail.safeUrl(); this branch was the one that opened
  // the raw attribute. It matters because the importer writes that column
  // through the query builder, so the normaliser is not the only way a value
  // reaches it.
  assert.match(body, /win\.TasksEventDetail\.safeUrl\(url\)/);
  assert.match(body, /win\.open\(safe, '_blank', 'noopener,noreferrer'\)/);
  assert.doesNotMatch(body, /win\.open\(url\b/);
});

// ⚠️ THE MEETING BRANCH STANDS AHEAD OF THE TASK BRANCH, the rule every other
// identity in this file follows: a chip carries `data-event-id` and never
// `data-task-id`, so it would fall out of MENU_TARGETS on its own — asking
// positively keeps the routing legible the day somebody widens that selector.
test("the meeting branch is asked about before the task branch", () => {
  const code = readFileSync("resources/js/web/menu/row.ts", "utf8");
  const handler = code.slice(code.indexOf("document.addEventListener('contextmenu'"));

  assert.ok(
    handler.indexOf("openEventMenu(meeting,") < handler.indexOf("openMenu(target,"),
  );
});

// ── The four openers a React screen can reach, and why they are on the object
// at all.
//
// ⚠️ A ⋯ ON A REACT ROW CANNOT GO THROUGH THE DELEGATED LISTENER ABOVE.
// `react-native-web`'s `PressResponder.onClick` calls `stopPropagation()`
// unconditionally on every non-disabled `Pressable`, BEFORE it decides whether
// an `onPress` exists — so the press reaches `document` in the capture phase
// and never in the bubble phase, and nothing this file binds can see it. The
// bridge is inverted instead: the component owns the press and calls the
// opener. That is only possible for an opener this object carries.
//
// ⚠️ AND EACH ONE FILLS A DIFFERENT LIST. `openMenu` reads `stateOf()`
// (`data-task-id`), `openPlanMenu` `planStateOf()` (`data-plan-task`),
// `openBlockMenu` `blockStateOf()` (`data-block-id`) and `openEventMenu`
// `eventStateOf()` (`data-event-id`) — and no element carries two of those, by
// the identity rule BLOCK_TARGETS, PLAN_TARGETS, FILE_TARGETS and
// EVENT_TARGETS each state. So the WRONG opener does not draw a shorter menu:
// it finds no id, returns, and draws nothing at all while looking answered.
// Home's Today card drew a ⋯ on every block and every meeting row with nothing
// behind it for precisely as long as these two were missing from here.
test("every opener a React screen needs is on the published object", () => {
  for (const name of ["openMenu", "openPlanMenu", "openBlockMenu", "openEventMenu"]) {
    assert.strictEqual(typeof menu[name], "function", `TasksMenu.${name} is not published`);
  }
});

// ⚠️ AND `web/seams.ts` NAMES EVERY ONE OF THEM. That file's `TasksMenu` is the
// contract a React screen holds, and `TaskMenuApi` in this module EXTENDS it —
// so a member here that the seam has not learnt is a door nothing can open,
// which is exactly what `openBlockMenu`/`openEventMenu` were until round 4a.
// The `extends` catches the drift in the other direction (a seam member this
// module dropped); this catches this one.
test("web/seams.ts's own TasksMenu names every opener published here", () => {
  const seams = readFileSync("resources/js/web/seams.ts", "utf8");
  const contract = seams.slice(
    seams.indexOf("export interface TasksMenu {"),
    seams.indexOf("export interface TasksMenu {") + seams.slice(seams.indexOf("export interface TasksMenu {")).indexOf("\n}"),
  );

  for (const name of ["openMenu", "openPlanMenu", "openBlockMenu", "openEventMenu"]) {
    assert.ok(
      contract.includes(`${name}?(element: Element, at: { x: number; y: number }): void;`),
      `web/seams.ts's TasksMenu does not name ${name}`,
    );
  }
});
