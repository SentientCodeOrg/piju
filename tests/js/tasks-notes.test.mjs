import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert";

// The English strings this file's assertions are written in. ⚠️ package.json's
// `test` script preloads the same module with `--import`, so naming it here changes
// nothing about how the suite runs — it is what stops a bare `node --test` on this
// file from asserting the key a string is filed under instead of the string.
//
// ⚠️ RE-ADDED AFTER THE NOTES PORT REWROTE THIS FILE. 6182301 put this line in
// sixteen test files while page 7 was in flight; page 7's own rewrite of this
// one was based on the version before it and dropped it again, which is the
// ordinary hazard of two sessions holding one file. It is one line and it is
// free when the flag already loaded the module — same specifier, one evaluation.
import "./helpers/translations.mjs";

// ⚠️ THE EDITOR IS TYPESCRIPT NOW, AND THIS IS HOW A NODE TEST STILL RUNS THE
// REAL ONE. `node --test` cannot import it — `resources/js/package.json` pins
// `"type": "commonjs"` for the browser scripts — so the source is read, its
// types are erased by Node's own stripper and the result is evaluated exactly
// as the IIFE was, by the same `new Function("window", "document", …)` below.
// The alternative was a hand-written stub of the object, which is an assertion
// that the module looks a certain way with nothing checking the assertion.
// See `helpers/typescript.mjs`.
//
// ⚠️ AND `web/rich/text.ts` GOES FIRST NOW, THE SAME REASON A REAL BUNDLER
// WOULD PUT IT THERE. `web/rich/editor.ts` reads `toMarkdown`, `isBlock` and
// four more through a static `import { … } from './text'` at its own top —
// see that file's docblock — and `browserScript()` blanks that line to a
// syntax-error-free string of spaces rather than resolving it, because
// resolving a path is this test's own job, not a shared helper's (see
// `helpers/typescript.mjs`). So `text.ts`'s stripped source is concatenated
// AHEAD of `editor.ts`'s in the same `new Function` body: its `export`s are
// blanked to plain top-level declarations the same way `editor.ts`'s are, and
// they are in scope by the time `editor.ts`'s own statements run — hoisted
// function declarations, the same guarantee a linked ES module import gives.
import { browserScript, preludeOf } from "./helpers/typescript.mjs";
/**
 * `web/planFor.ts`'s own source, as one statement declaring exactly
 * `readAgendaPlanFor` — the name `web/menu/row.ts` imports and `planTime()`
 * calls. `browserScript()` BLANKS that import line, so without this the name
 * is an undeclared global and the first press of "Plan time…" is a
 * ReferenceError under `'use strict'`, not a failed assertion. This harness
 * drives no such press today; it is here so the day one is added the harness
 * is already real. See `preludeOf()`'s own docblock for why it is an IIFE.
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



function editorScript() {
  return preludeOf(readFileSync("packages/core/prose/emoji.ts", "utf8"), ["EMOJI"])
    + browserScript(readFileSync("resources/js/web/rich/text.ts", "utf8"))
    + browserScript(readFileSync("resources/js/web/rich/editor.ts", "utf8"));
}

// The browser IIFE with a stubbed DOM: `document.body` is null, so it wires
// nothing up and the pure helpers stay on window.
function loadEditor() {
  const window = {};
  const document = {
    body: null,
    addEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  new Function("window", "document", editorScript())(window, document);

  return window.TasksRichEditor;
}

// web/menu/row.ts takes `fetch` as a parameter — see tasks-menu.test.mjs for why.
function loadMenu(extra = {}, fetch = undefined) {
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
    ...extra,
  };

  new Function(
    "window",
    "document",
    "fetch",
    planForPrelude() + overlayPrelude() + browserScript(readFileSync("resources/js/web/menu/row.ts", "utf8"))
  )(window, window.document, fetch);

  return { api: window.TasksMenu, window };
}

// A fetch that records what it was asked and always succeeds.
function recorder(body = { success: true, url: "/10?view=notes&note=4" }) {
  const calls = [];

  return {
    calls,
    fetch: (url, options) => {
      calls.push({ url, options });

      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    },
  };
}

const editor = loadEditor();

// ⚠️ `/` only counts at a word boundary, exactly as `@` does. "and/or" is a
// word and "https://x" is an address; neither is somebody reaching for a task.
test("a slash inside a word is not somebody linking a task", () => {
  assert.strictEqual(editor.taskQuery("read the and/or clause"), null);
  assert.strictEqual(editor.taskQuery("see https://example.test"), null);
  assert.strictEqual(editor.taskQuery("see /book"), "book");
  assert.strictEqual(editor.taskQuery("see /"), "");
  assert.strictEqual(editor.taskQuery("(/book"), "book");
});

// ⚠️ AND THE QUERY MAY HOLD SPACES, unlike a handle. A task is called "Book the
// venue"; a picker that stopped at the first space could only find tasks whose
// first word was unique.
test("the query keeps going past a space", () => {
  assert.strictEqual(editor.taskQuery("see /book the venue"), "book the venue");
  assert.strictEqual(editor.taskQuery("nothing typed here"), null);
});

// ⚠️ A SECOND SLASH ENDS IT, rather than starting a new query: "docs/rota" is a
// path and "9/10 done" is a fraction, and neither should open a picker.
test("a path is not a task link", () => {
  assert.strictEqual(editor.taskQuery("see /book/venue"), null);
  assert.strictEqual(editor.taskQuery("we are 9/10 done"), null);
});

// The people picker is asked first when both could be in flight — a handle
// being typed must not be interrupted by a list of tasks because a slash
// appeared earlier in the sentence.
test("a handle in flight is still a handle, slash or no slash", () => {
  assert.strictEqual(editor.mentionQuery("see /book and ask @an"), "an");
  assert.strictEqual(editor.taskQuery("see /book and ask @an"), "book and ask @an");
});

const menu = loadMenu().api;

// ⚠️ A VERB AMONG STATES, and it carries no tick: a task is never already a
// note. The three above it are kinds of task and stay on the board; this one
// takes the work off it.
test("Convert to offers Note, unticked, among the acts that leave the board", () => {
  const rows = menu.convertItems("task");
  const note = rows.find((row) => row.action === "note");

  assert.strictEqual(note.current, undefined);
  assert.deepStrictEqual(
    rows.map((row) => row.action),
    // ⚠️ "Space" IS AFTER IT, and last of all, because it is the biggest of
    // them: it makes a whole board out of the task and moves its children in.
    // Nobody should reach that by aiming for the row above.
    ["type:task", "type:milestone", "type:approval", "subtask", "note", "space"]
  );
});

// ⚠️ ASKED BEFORE, NOT EXPLAINED AFTER. What conversion drops — the assignee,
// the dates, the labels, the comments, the files, the sub-tasks — cannot be
// inferred from the word "note".
test("a declined conversion writes nothing", async () => {
  const recorded = recorder();
  const asked = [];
  const { api } = loadMenu({
    TasksConfirm: { ask: (options) => { asked.push(options); return Promise.resolve(false); } },
  }, recorded.fetch);

  // ⚠️ `null` INSIDE THE PROMISE, not returned before it. The dialog answers
  // asynchronously, so a caller reading the return value would see a promise
  // and take it for agreement.
  assert.strictEqual(await api.convertToNote(7), null);
  assert.strictEqual(recorded.calls.length, 0);
});

// ⚠️ WHAT SURVIVES AND WHAT DOES NOT ARE TWO LINES, because they are two things
// being agreed to. Run together into one sentence — which is what a browser
// confirm forced — the second half was the tail of a sentence about the first.
test("the question names both what it keeps and what it bins", async () => {
  const recorded = recorder();
  const asked = [];
  const { api } = loadMenu({
    TasksConfirm: { ask: (options) => { asked.push(options); return Promise.resolve(false); } },
  }, recorded.fetch);

  await api.convertToNote(7);

  assert.strictEqual(asked[0].costs.length, 2);
  assert.match(asked[0].costs[0], /title and the description/);
  assert.match(asked[0].costs[1], /bin/);
});

// ⚠️ IT NAVIGATES RATHER THAN RELOADING, which is what makes it different from
// every other row in the flyout: this one bins the task, so a reload would
// answer "what happened to it" with a gap where the card used to be.
test("an agreed conversion posts and goes to the note", async () => {
  const recorded = recorder();
  const flashed = [];
  const { api, window } = loadMenu({
    TasksConfirm: { ask: () => Promise.resolve(true) },
    location: { href: "" },
    TasksFlash: { set: (message) => flashed.push(message) },
  }, recorded.fetch);

  await api.convertToNote(7);

  assert.strictEqual(recorded.calls.length, 1);
  assert.strictEqual(recorded.calls[0].url, "/items/7/to-note");
  assert.strictEqual(recorded.calls[0].options.method, "POST");
  assert.strictEqual(window.location.href, "/10?view=notes&note=4");
  assert.strictEqual(flashed.length, 1);
});

// A DOM stub with just enough of an element for the picker to build its menu:
// the file only sets className, attributes and text, and appends children.
function fakeDom() {
  // A selector engine small enough to read and big enough for what the editor
  // asks: `[attribute]`, `.class`, and comma-separated lists of either.
  const matches = (node, selector) =>
    selector.split(",").map((part) => part.trim()).filter(Boolean).some((part) =>
      part.startsWith("[")
        ? node.hasAttribute(part.slice(1, -1))
        : node.className.split(/\s+/).includes(part.slice(1))
    );

  const walk = (node, selector, found = []) => {
    for (const child of node.children) {
      if (matches(child, selector)) {
        found.push(child);
      }

      walk(child, selector, found);
    }

    return found;
  };

  const make = (tag) => {
    const el = {
      tag,
      className: "",
      attributes: {},
      children: [],
      style: {},
      hidden: false,
      parent: null,
      setAttribute(name, value) { this.attributes[name] = String(value); },
      getAttribute(name) { return this.attributes[name] ?? null; },
      hasAttribute(name) { return name in this.attributes; },
      removeAttribute(name) { delete this.attributes[name]; },
      appendChild(child) { child.parent = this; this.children.push(child); return child; },
      remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); } },
      contains(other) { return other === this || walk(this, "[*]").includes(other); },
      querySelector(selector) { return walk(this, selector)[0] ?? null; },
      querySelectorAll(selector) { return walk(this, selector); },
    };

    // Setting it to '' is how the editor empties a container, so it has to take
    // the children with it — a plain property would leave them behind and the
    // menu would grow a copy of the last answer on every keystroke.
    let text = "";
    Object.defineProperty(el, "textContent", {
      get: () => text || el.children.map((c) => c.textContent).join(""),
      set: (value) => { text = String(value); el.children = []; },
    });

    el.classList = {
      add: (name) => { if (!el.className.split(/\s+/).includes(name)) { el.className = (el.className + " " + name).trim(); } },
      remove: (name) => { el.className = el.className.split(/\s+/).filter((c) => c && c !== name).join(" "); },
      contains: (name) => el.className.split(/\s+/).includes(name),
    };

    return el;
  };

  return {
    body: null,
    addEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: make,
  };
}

// The shape Blade renders: the `/` menu is part of the box, and web/rich/editor.ts
// only shows, filters and fills it.
function boxWithMenu(document) {
  const box = document.createElement("div");
  const menu = document.createElement("div");
  menu.className = "tasks-rich-menu";
  menu.setAttribute("data-rich-menu", "");
  menu.hidden = true;

  const head = document.createElement("div");
  head.className = "tasks-rich-menu-head";
  head.textContent = "Insert";
  menu.appendChild(head);

  const paragraph = document.createElement("button");
  paragraph.className = "tasks-rich-menu-item";
  paragraph.setAttribute("data-insert-pick", "p");
  paragraph.setAttribute("data-insert-label", "Paragraph");
  menu.appendChild(paragraph);

  const table = document.createElement("button");
  table.className = "tasks-rich-menu-item";
  table.setAttribute("data-insert-pick", "table");
  table.setAttribute("data-insert-label", "Table");
  menu.appendChild(table);

  const tasks = document.createElement("div");
  tasks.setAttribute("data-rich-menu-tasks", "");
  menu.appendChild(tasks);

  const blank = document.createElement("div");
  blank.className = "tasks-rich-menu-empty";
  blank.setAttribute("data-rich-menu-empty", "");
  blank.hidden = true;
  menu.appendChild(blank);

  box.appendChild(menu);

  return { box, menu, tasks };
}

function loadEditorWithDom(document) {
  const window = {};

  new Function("window", "document", editorScript())(window, document);

  return window.TasksRichEditor;
}

// ⚠️ NOTHING IS DRAWN UNTIL THE READER HAS SAID WHAT THEY ARE LOOKING FOR. `/`
// used to answer with the board's tasks straight away, in front of somebody who
// had reached for a heading — and buried the blocks under them. The results are
// now a SECOND step behind "Task" or "Note".
test("no results are drawn until a kind has been chosen", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu, tasks } = boxWithMenu(document);

  api.showLinks(box, [
    { key: "tasks", label: "Tasks", items: [{ title: "Book the venue", url: "/items/7/open" }] },
  ], 5);

  assert.strictEqual(tasks.children.length, 0);
  // …and the blocks are still on offer, which is what `/` opened on.
  assert.strictEqual(menu.hidden, false);
  assert.strictEqual(menu.querySelectorAll("[data-insert-pick]").filter((i) => !i.hidden).length, 2);
});

// ⚠️ ONE KIND AT A TIME. The page answers with everything the endpoint found;
// which of them the reader asked for is the editor's business.
//
// ⚠️ AND A HEADING IS NOT AN OPTION. It carries no pick attribute, so the
// keyboard walk — which queries those attributes — steps straight over it.
test("a chosen kind draws its own group and nobody else's", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu, tasks } = boxWithMenu(document);

  box.setAttribute("data-rich-link-kind", "tasks");
  api.showLinks(box, [
    { key: "tasks", label: "Tasks", items: [{ title: "Book the venue", url: "/items/7/open", done: false }] },
    { key: "notes", label: "Notes", items: [{ title: "Cashing up", url: "/notes/4/open", done: false }] },
  ], 5);

  const headings = tasks.children.filter((node) => node.className === "tasks-rich-menu-head");
  const options = tasks.children.filter((node) => node.hasAttribute("data-task-pick"));

  assert.deepStrictEqual(headings.map((h) => h.textContent), ["Tasks"]);
  assert.deepStrictEqual(options.map((o) => o.getAttribute("data-task-pick")), ["/items/7/open"]);
  // No blocks alongside them: the reader has moved on from that question.
  assert.strictEqual(menu.querySelectorAll("[data-insert-pick]").filter((i) => !i.hidden).length, 0);
});

// ⚠️ A PASTE OF HTML IS CONVERTED BY THIS PRODUCT'S OWN SERIALISER, so there
// is no second sanitiser to fall out of step with the first. What can be
// checked without a real HTML parser is the guard: a runtime with no
// `DOMParser` — which is every Node test here, and any browser old enough to
// lack it — answers with nothing, and the paste falls back to the plain-text
// flavour it always used.
test("a pasted fragment answers with nothing where there is no parser to read it", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);

  assert.strictEqual(api.markdownFromHtml("<h2>Doors</h2>"), "");
  assert.strictEqual(api.markdownFromHtml(""), "");
  assert.strictEqual(api.markdownFromHtml(null), "");
});

// ⚠️ `[[` OFFERS A ROW THAT IS NOT A RESULT, and it is the whole reason the
// syntax exists beside the `/` picker: the picker can only offer notes that
// already exist, and `[[Cash-up]]` typed before that note does is somebody
// describing what they mean to write next.
//
// ⚠️ AND THE WORD ON IT COMES OFF THE MENU, which Blade rendered. This module
// owns the caret and the list and has never held a sentence.
test("the wiki picker offers to write a note nothing matches", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu, tasks } = boxWithMenu(document);

  menu.setAttribute("data-rich-wiki-label", "Write");
  box.setAttribute("data-rich-wiki", "");
  box.setAttribute("data-rich-link-kind", "notes");
  box.setAttribute("data-rich-slash-query", "Cash-up");
  api.showLinks(box, [], 9);

  const offered = tasks.children.filter((node) => node.hasAttribute("data-wiki-new"));

  assert.deepStrictEqual(offered.map((o) => o.getAttribute("data-wiki-new")), ["Cash-up"]);
  assert.strictEqual(offered[0].textContent, "Write \u201cCash-up\u201d");
  // The menu is open BECAUSE of that row — there were no results at all.
  assert.strictEqual(menu.hidden, false);
});

// ⚠️ IT IS OFFERED EVEN WHEN THERE ARE MATCHES, and last. "Rota" matching
// "Rota 2025" does not mean the writer meant that note, and a picker that could
// only agree with itself would make the exact title unreachable.
test("the wiki picker still offers to write it when something matched", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu, tasks } = boxWithMenu(document);

  menu.setAttribute("data-rich-wiki-label", "Write");
  box.setAttribute("data-rich-wiki", "");
  box.setAttribute("data-rich-link-kind", "notes");
  box.setAttribute("data-rich-slash-query", "Rota");
  api.showLinks(box, [
    { key: "notes", label: "Notes", items: [{ title: "Rota 2025", url: "/notes/4/open", done: false }] },
  ], 6);

  const rows = tasks.children.filter(
    (node) => node.hasAttribute("data-task-pick") || node.hasAttribute("data-wiki-new")
  );

  assert.deepStrictEqual(
    rows.map((r) => r.getAttribute("data-task-pick") || r.getAttribute("data-wiki-new")),
    ["/notes/4/open", "Rota"]
  );
});

/**
 * One top-level function's source, for the assertions below.
 *
 * @param {string} name
 * @returns {string}
 */
function body(name) {
  const source = readFileSync("resources/js/web/rich/editor.ts", "utf8");
  const from = source.indexOf(`function ${name}(`);

  assert.notStrictEqual(from, -1, `${name} is not in the file any more`);

  // ⚠️ `\n}\n`, AND THE OLD `\n    }\n` SILENTLY STOPPED ISOLATING ANYTHING.
  // The module was an IIFE, so its functions sat at four spaces and closed at
  // four; ported, they are top-level and close at column 0. The old marker
  // still MATCHED — on some nested brace thirteen thousand characters later —
  // so "one function's source" became a third of the file, and the two
  // `doesNotMatch` assertions below were being asked of code they are not
  // about. Measured, not assumed: 13,475 characters for a forty-line function.
  const end = source.indexOf("\n}\n", from);

  assert.notStrictEqual(end, -1, `${name} has no closing brace at column 0`);

  return source.slice(from, end);
}

// ⚠️ READ RATHER THAN RUN, and only because it cannot be run here.
// insertWikiLink() needs a live `Selection`, a `Range` and `execCommand`, none
// of which the hand-rolled DOM above has or should grow — see helpers/dom.mjs
// on what a fake that invented those answers would be worth. What is pinned is
// therefore the SHAPE of two decisions, both of which have a docblock beside
// them and neither of which any other test would notice being reversed.
//
// ⚠️ ONE: THE TITLE'S SHAPE IS ASKED OF THE SERIALISER. Three places have to
// agree — this insert, web/rich/text.ts's toMarkdown deciding whether to write
// the brackets BACK, and WikiLinkParser::getMatchDefinition() in PHP. Answered
// by hand here, this guard refused `[` and `]` and nothing else and had no
// length bound at all, so a 200-character title picked out of the menu was
// inserted as a `[[…]]` the server renders as its own characters.
//
// ⚠️ TWO: IT WRITES TEXT, NOT THE RENDERER'S NODE. A span carrying
// `data-wiki-title` would be immune to every way a browser splits a text node,
// and was refused anyway: it would make the title immutable while the words on
// screen stayed editable, so amending what was just picked would be dropped by
// the next save. The split it would have answered is fixed in the serialiser
// instead, where it also covers a `[[Rota]]` somebody typed by hand.
test("the picker asks the serialiser what a title is, and writes it as text", () => {
  const insert = body("insertWikiLink");

  // ⚠️ `wikiTitle(`, NOT `TasksRichText.wikiTitle(`. editor.ts calls the
  // statically-imported function directly now — see web/rich/text.ts.
  assert.match(insert, /\bwikiTitle\(/, "the shape is answered here a second time");
  assert.doesNotMatch(insert, /indexOf\('\['\)/, "a hand-written bracket check is back");
  assert.match(
    insert,
    /execCommand\('insertText', false, '\[\[' \+ words \+ '\]\]'\)/,
    "the brackets are no longer written as text"
  );
  assert.doesNotMatch(insert, /data-wiki-title/, "the picker now writes the renderer's element");
});

// ⚠️ AND NOT AT ALL FOR `/`, which writes a link to a note that exists. The
// trigger is what decides, not the rows — they are the same notes either way.
test("the slash picker offers no such row", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, tasks } = boxWithMenu(document);

  box.setAttribute("data-rich-link-kind", "notes");
  box.setAttribute("data-rich-slash-query", "Rota");
  api.showLinks(box, [
    { key: "notes", label: "Notes", items: [{ title: "Rota 2025", url: "/notes/4/open", done: false }] },
  ], 5);

  assert.strictEqual(tasks.children.filter((n) => n.hasAttribute("data-wiki-new")).length, 0);
});

// ⚠️ INSIDE A KIND THE MENU STAYS OPEN WITH NOTHING IN IT. With the blocks on
// offer there is always something to choose, so a query matching none of them
// closes the menu; once "Task" has been chosen, closing would look as though
// choosing it had done nothing at all.
test("a kind with no results says so instead of closing", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu } = boxWithMenu(document);

  box.setAttribute("data-rich-link-kind", "tasks");
  box.setAttribute("data-rich-slash-query", "zzzz");
  api.showLinks(box, [], 5);

  assert.strictEqual(menu.hidden, false);
  assert.strictEqual(menu.querySelector("[data-rich-menu-empty]").hidden, false);
});

// The blocks are what `/` opens on, and typing narrows them.
test("what was typed after the slash filters the blocks", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu } = boxWithMenu(document);

  box.setAttribute("data-rich-slash-query", "tab");
  api.showLinks(box, [], 4);

  const shown = menu
    .querySelectorAll("[data-insert-pick]")
    .filter((item) => !item.hidden)
    .map((item) => item.getAttribute("data-insert-pick"));

  assert.deepStrictEqual(shown, ["table"]);
});

// ⚠️ THE QUERY IS REMEMBERED EVEN AS THE MENU HIDES, which is the whole of a bug
// this once had: the results arrive a request later than the keystroke, and a
// query matching no BLOCK — "/ven" — used to be forgotten as it was hidden. The
// answer then re-ran the filter with an EMPTY query and came back carrying the
// entire block list with it.
test("a query nothing matches hides the menu but is not forgotten", () => {
  const document = fakeDom();
  const api = loadEditorWithDom(document);
  const { box, menu } = boxWithMenu(document);

  box.setAttribute("data-rich-slash-query", "zzzz");
  api.showLinks(box, [], 5);

  assert.strictEqual(menu.hidden, true);
  assert.strictEqual(box.getAttribute("data-rich-slash-query"), "zzzz");
});

/*
 * ---------------------------------------------------------------------------
 * WHAT USED TO BE HERE, AND WHERE IT WENT.
 *
 * `resources/js/app/notes.js` is deleted at the notes flip (props contract
 * §13): the screen is `resources/js/web/screens/App/Notes.tsx` now, and every
 * behaviour those 324 lines of assertions covered moved with it.
 *
 *   - the fold's storage key, `parseFolded()` and `toggled()` — `Notes.tsx`'s
 *     own `storageKey`/`parseFolded`/`toggled`, ported character for character
 *     because every reader already has folds stored under
 *     `app.notes.folded.{spaceId}`;
 *   - `wireShape()`'s empty-select-is-null rule — `Notes.tsx`'s `shape()`;
 *   - the live-save wiring, the idempotency token, `becomeNote()`, the
 *     workspace picker's move and the folder-name intent — the `liveSave()`
 *     effect in `Notes.tsx`, wired to the same `[data-note-*]` attributes.
 *
 * ⚠️ THIS FILE IS NOT RETIRED, AND THAT IS THE POINT OF SAYING SO. Everything
 * above it reads `web/rich/editor.ts` and `web/menu/row.ts`, which both SURVIVE the
 * flip — the `/` picker's query rules, the `@` handover, and the row menu's
 * "Convert to note". Deleting the file with the module would have taken all
 * fourteen of those with it.
 * ---------------------------------------------------------------------------
 */
