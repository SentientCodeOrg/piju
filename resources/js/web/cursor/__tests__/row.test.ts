/**
 * The row the keyboard is on, and the row the panel is showing.
 *
 * ⚠️ THE FEATURE IS A CONTRACT BETWEEN FOUR THINGS and no unit holds it:
 * `cursor/row.ts` moves the cursor, `TaskPanelHost.tsx` stamps
 * `data-panel-task` on the panel (`task-drawer.js` did, until round 5 deleted
 * it) and decides whether that panel is DOCKED (where the keys mean
 * something) or laid over the list (where they must stand down) — `place.ts`'s
 * `effectivePlace()`, read at render, the same question `task-place.js`
 * answered from a DOM class before round 6 (2026-09-18) deleted that file —
 * and tasks.css is what either class looks like. Each is fine alone; the
 * feature is broken the moment a pair disagrees.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-row-cursor.test.mjs`, ASSERTION FOR ASSERTION,
 * and that file is gone. It ran `resources/js/app/row-cursor.js` through
 * `new Function("window", "document", source)` against `tests/js/helpers/dom.mjs`'s
 * hand-made document, once per fixture, which is what gave every test its own
 * module instance. Node cannot import TypeScript and there is no IIFE left to
 * hand a window to, so the mechanism is different here and the difference is
 * worth stating: jsdom is the document, each `standUp*()` makes a FRESH one
 * (`document.implementation.createHTMLDocument()`), stubs it as `document`, and
 * re-evaluates the module with `vi.resetModules()`. That is not tidiness — this
 * module binds three delegated listeners and a `MutationObserver` on the
 * document it is given, so a second evaluation over the SAME document would
 * leave the previous test's instance listening with the previous test's
 * `cursor` and `fromPeer`, and its `paint()` would wipe the classes this one
 * just wrote. One document per instance is the browser's own arrangement,
 * restated.
 *
 * ⚠️ THREE THINGS jsdom DOES NOT DO, AND EVERY FIXTURE HERE COMPENSATES FOR
 * ALL THREE — the same three `helpers/dom.mjs` compensated for, which is why
 * the old file's rows carried their own `getClientRects()` too.
 *
 *   - No layout, so `getClientRects()` answers empty for every element and
 *     `isNavigable()` would throw every row out of `rows()` before an arrow
 *     ever reached `land()` — silently, since the guard is a `typeof` check,
 *     not a call. Each drawn row is given one.
 *   - No browsing context on a `createHTMLDocument()` document, so
 *     `HTMLElement.focus()` is a no-op there and `activeElement` never moves.
 *     `focus` is a spy on every row, exactly as the old fake's
 *     `focus() { this.focused = true; }` was, and "the row took focus" is
 *     asserted against the spy.
 *   - No `scrollIntoView` at all, which is the branch `land()`'s own `typeof`
 *     guard exists for; it is left absent rather than invented.
 *
 * ⚠️ AND THE STYLESHEET HALF IS NOT HERE, FOR A FOURTH THING THIS RUNNER
 * CANNOT DO. `vitest.config.ts` leaves `css` at its default `false`, so a
 * `?raw` import of a `.css` file answers with the EMPTY STRING — measured, both
 * as a plain import and through `import.meta.glob(…, { query: '?raw' })` — and
 * every rule asserted against it would pass over nothing. All five of this
 * feature's stylesheet questions are in `tests/js/row-cursor-css.test.mjs`,
 * carried over unchanged, the same split `tests/js/search-modal-css.test.mjs`
 * made one seam earlier (that one now guards a `.tasks-search-*` block nothing
 * renders — see its own head).
 *
 * ⚠️ AND ONE FIXTURE KEPT ITS SHAPE FOR A NEW REASON, SAID WHERE IT LIVES:
 * "the door records which of a task's two drawings was pressed" used two
 * separate pages because `helpers/dom.mjs`'s `classList.remove` took a single
 * name where the browser's is variadic. jsdom's is the real one, so that half
 * is fixed and there is now a test for the sweep it blocked — but two presses
 * on one page still cannot ask the CURSOR half, because `putOn()` on a peer
 * never touches `cursor` and the list row legitimately keeps `is-cursor`.
 */

import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';

import loader from '../../rowCursor.ts?raw';
import searchScreen from '../../screens/App/Search.tsx?raw';
import source from '../row.ts?raw';

import type { RowCursorApi } from '../row';

// ⚠️ THE CODE WITHOUT ITS COMMENTS, for the "this never appears" assertions
// below. The file's own docblocks NAME what it deliberately refuses to use —
// `TasksShortcuts.isTyping()`, `closest('#tasks-drawer')` — because that is what
// makes them readable, so a bare grep over the source would fail on the prose
// that states the rule.
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');

const code = stripComments(source);

/** The window this module publishes onto, and the door the drawer comes through. */
type Host = {
  TasksRowCursor?: RowCursorApi;
  TaskDrawer?: { open?: (id: string) => void };
};

const host = window as unknown as Host;

/**
 * Evaluate the module against a document of this test's choosing.
 *
 * ⚠️ THE NAMESPACE IS DROPPED FIRST. The module assigns onto
 * `window.TasksRowCursor || {}` — deliberately, so it can share a namespace the
 * way `shortcuts.ts` still does (`task-drawer.js` did too, before round 5
 * deleted it) — which over a suite would leave the
 * PREVIOUS instance's `putOn` (closed over the previous instance's `cursor` and
 * `fromPeer`) on the object until the new one overwrote it. One instance, one
 * object.
 */
async function evaluateAgainst(doc: unknown): Promise<void> {
  delete host.TasksRowCursor;

  vi.stubGlobal('document', doc);
  vi.resetModules();

  await import('../row');
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete host.TaskDrawer;
});

// ── the pure half ───────────────────────────────────────────────────────────

/**
 * ⚠️ PAST NOTHING — this is the instance whose DOM guard FIRES. The deleted
 * file's own `load()` handed the IIFE a bare `{}` for exactly this: no
 * `addEventListener`, no `querySelector`, so the six pure helpers are published
 * and not one listener is bound. A `{}` does the same job here, and it is the
 * only instance in this file that is allowed to outlive its test.
 */
let cursor: Required<Omit<RowCursorApi, 'putOn'>>;

beforeAll(async () => {
  await evaluateAgainst({});

  expect(
    host.TasksRowCursor?.putOn,
    'the door is assigned past the DOM guard, which this document trips'
  ).toBeUndefined();

  cursor = host.TasksRowCursor as Required<Omit<RowCursorApi, 'putOn'>>;

  vi.unstubAllGlobals();
});

/** A row that is drawn. */
const row = (id: string): Element =>
  ({ id, getClientRects: () => [{}] }) as unknown as Element;

// ── where an arrow lands ────────────────────────────────────────────────────

it('down goes to the next row and up to the previous', () => {
  const list = [row('1'), row('2'), row('3')];

  expect(cursor.step(list, list[0], 1)).toBe(list[1]);
  expect(cursor.step(list, list[2], -1)).toBe(list[1]);
});

/**
 * ⚠️ IT STOPS AT BOTH ENDS RATHER THAN WRAPPING. A held-down arrow that cycles
 * from the last row back to the first is a scroll position nobody asked for;
 * resting at the end is what every list anybody has used does.
 */
it('the ends are ends, not a loop', () => {
  const list = [row('1'), row('2')];

  expect(cursor.step(list, list[1], 1)).toBeNull();
  expect(cursor.step(list, list[0], -1)).toBeNull();
});

/**
 * ⚠️ A CURSOR THAT IS NO LONGER IN THE LIST STARTS FROM THE EDGE. A redraw
 * replaces every row, so the remembered one may not be among these — down must
 * then open at the top and up at the bottom, which is what a FIRST press does.
 */
it('a first press, or one after a redraw, starts from the edge', () => {
  const list = [row('1'), row('2'), row('3')];

  expect(cursor.step(list, null, 1)).toBe(list[0]);
  expect(cursor.step(list, null, -1)).toBe(list[2]);
  expect(cursor.step(list, row('9'), 1)).toBe(list[0]);
});

it('an empty list has nowhere to go', () => {
  expect(cursor.step([], null, 1)).toBeNull();
  expect(cursor.step([], row('1'), -1)).toBeNull();
});

// ── which rows count ────────────────────────────────────────────────────────

/**
 * ⚠️ A COLLAPSED BRANCH IS IN THE DOCUMENT. Sub-task rows are rendered and then
 * hidden, so a walk that trusted querySelectorAll landed the cursor on rows
 * nobody can see: the highlight vanished and the next press appeared to skip
 * several tasks. `getClientRects()` answers for `[hidden]`, for a folded
 * section and for `display: none` on an ancestor without this file having to
 * know which of the three it is looking at.
 */
it('a row nobody can see is not a row an arrow lands on', () => {
  expect(cursor.isNavigable(row('1'))).toBe(true);
  expect(cursor.isNavigable({ getClientRects: () => [] } as unknown as Element)).toBe(false);
  expect(cursor.isNavigable(null)).toBe(false);
});

// ── which keystrokes count ──────────────────────────────────────────────────

/**
 * ⚠️ SHIFT IS A MODIFIER HERE, unlike everywhere else in the product.
 * Shift+Arrow is a range selection in every list anybody has used and this file
 * does not offer one — so it has to leave the keystroke alone rather than
 * answer it with a single-row move that looks like the range failed.
 */
it('a bare arrow moves the cursor and a combination does not', () => {
  expect(cursor.isPlainArrow({})).toBe(true);
  expect(cursor.isPlainArrow({ shiftKey: true })).toBe(false);
  expect(cursor.isPlainArrow({ metaKey: true })).toBe(false);
  expect(cursor.isPlainArrow({ ctrlKey: true })).toBe(false);
  // ⚠️ Alt+Arrow MOVES the row (list-dnd.js) and reorders the rail
  // (`web/chrome/Rail.tsx` now; `space-pin.js` did it until round 6,
  // 2026-09-18, deleted the file). Claiming it here would fight both.
  expect(cursor.isPlainArrow({ altKey: true })).toBe(false);
});

/** Whatever a keystroke landed on, as the helpers are asked about it. */
const target = (shape: Record<string, unknown>): EventTarget => shape as unknown as EventTarget;

/**
 * ⚠️ A ONE-LINE FIELD HAS NO USE FOR A VERTICAL ARROW, AND THIS IS THE BUG THE
 * FIRST VERSION SHIPPED. It asked `TasksShortcuts.isTyping()`, which answers
 * "is somebody writing" — the right question for a bare LETTER and the wrong
 * one for an arrow. A list row's name is a full-width `<input type="text">`
 * (list-inline.js), so a reader who clicked anywhere near a task name had focus
 * in a text field and every arrow was swallowed. Measured: click a row's name,
 * press Down, nothing happens — which is most of what a reader does in a list.
 */
it('a one-line text field does not consume the arrows', () => {
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'text', closest: () => null })))
    .toBe(false);
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'search', closest: () => null })))
    .toBe(false);
});

/**
 * ⚠️ AND EVERYTHING THAT REALLY DOES USE THEM KEEPS THEM. A textarea and a
 * rich editor move a caret through lines, a select walks its options, a stepper
 * changes a value, and a combobox's plain text input walks a list that is not
 * in it (Tom Select) — taking the key from that one leaves a list of people
 * open and unnavigable.
 */
it('everything that steps or scrolls on an arrow keeps it', () => {
  expect(cursor.consumesArrows(target({ tagName: 'TEXTAREA' }))).toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'SELECT' }))).toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'DIV', isContentEditable: true }))).toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'number', closest: () => null })))
    .toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'date', closest: () => null })))
    .toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'text', closest: () => ({}) })))
    .toBe(true);
});

/**
 * ⚠️ AND THE FILE MUST NOT REACH FOR `isTyping()` AGAIN. It is still the right
 * answer for a letter and shortcuts.js still owns it; it is simply not the
 * question an arrow asks.
 */
it('the arrow guard is not the letter guard', () => {
  // ⚠️ THE CODE, NOT THE PROSE. consumesArrows()'s own header names
  // `TasksShortcuts.isTyping()` in order to say what it deliberately is not,
  // and that sentence is the most useful line in the file — so the comments
  // come out before the claim is made.
  expect(code).not.toContain('isTyping');
  expect(code).toContain('function consumesArrows');
});

// ── the contract with the panel ─────────────────────────────────────────────

/**
 * ⚠️ READ OFF THE PANEL, NOT PUSHED BY IT. `TaskPanelHost.tsx` stamps
 * `data-panel-task` as it renders and clears it on unmount — task-drawer.js
 * did the same for `#tasks-drawer` as it rendered, until round 5 deleted it —
 * so one MutationObserver on that attribute is the whole subscription; no new
 * event out of a 13,000-line file for four screens to keep in step, and there
 * is no such file left to need one from.
 */
it("the open row is read off the panel's own attribute", () => {
  expect(source).toContain('data-panel-task');
  expect(source).toContain('MutationObserver');
  expect(source).toContain("attributeFilter: ['data-panel-task']");
});

/**
 * ⚠️ THE ARROWS ARE NOT FENCED OUT OF THE PANEL, AND THE FENCE IS WHAT BROKE
 * THIS IN EVERY OVERLAY. `closest('#tasks-drawer')` sounded careful; UIkit
 * focuses the off-canvas CONTAINER the moment it shows one (`shown` does
 * `this.$el.focus()`), so in side and centre the very first press already came
 * from inside the fence and no arrow ever moved. What claims a key is the
 * control that reads it, not the region it sits in.
 */
it('the panel is not a fence the arrows cannot cross', () => {
  // ⚠️ THE CODE, NOT THE PROSE. mayMove()'s comment quotes the selector in
  // order to say why it is gone, and that sentence is the point.
  expect(
    code.includes("closest('#tasks-drawer')"),
    'UIkit focuses that element itself, so the whole feature dies with it'
  ).toBe(false);
});

/**
 * ⚠️ AND THE SCHEDULE POPOVER IS ASKED ABOUT BY STATE, NOT BY FOCUS. Its day
 * cells walk a calendar with these keys, a week per press. `closest()` on the
 * target is the obvious spelling and wrong twice: the cells are re-rendered as
 * the month pages, so focus is briefly on nothing between presses, and
 * `schedule-cell.js` BORROWED the same single popover over a row's date cell
 * before round 6 (2026-09-18) deleted the file, where the target is not in
 * the panel at all.
 */
it('an open schedule popover keeps the arrows', () => {
  expect(source).toContain("getElementById('tasks-schedule-pop')");

  const at = source.indexOf("getElementById('tasks-schedule-pop')");

  expect(source.slice(at, at + 220)).toContain('!schedule.hidden');
});

/**
 * ⚠️ WHAT AN OVERLAY DOES CHANGE IS FOCUS. UIkit's `preventBackgroundFocus`
 * drags focus back to the panel whenever it lands on something the panel
 * covers, so focusing a row under one starts a tug of war whose only visible
 * product is a ring drawn around the whole window.
 */
it('a row under an overlay is not focused, only marked', () => {
  const at = source.indexOf('if (!overlaid()) {');

  expect(at, 'focusing the row must be conditional on there being no overlay').toBeGreaterThan(-1);
  expect(source.slice(at, at + 400)).toContain('movable.focus(');
  expect(source).toContain('#tasks-drawer.uk-open');
});

// ⚠️ "THE DOCKED PANEL IS NOT A UIkit COMPONENT" RETIRED HERE, ROUND 6
// (2026-09-18), DELETED RATHER THAN RE-POINTED. It read `task-place.js`'s
// `dock()`/`showPanel()` as text to pin that split bypassed UIkit while side
// and centre went through it — a fact worth pinning only while the two
// mechanisms coexisted in one file. `TaskPanelHost.tsx` uses none of them, for
// any of the three: its own top docblock says so directly for `split`
// ("THERE IS NO UIkit COMPONENT INVOLVED") and never mentions an off-canvas
// for `side`/`centre` either — one plain `box`/`overlay` pair, repositioned by
// a CSS class that changes on re-render (`tasks-place.test.mjs`'s own
// now-deleted copy of this same finding, kept in that file's history for the
// fuller argument). There is no UIkit branch left for "split skips it" to be
// distinguished FROM, so the question this test asked has nowhere true to be
// checked, the same way as the three Blade-only facts `tasks-place.test.mjs`
// already retired in place.

// ⚠️ AND UIkit's RING ON THAT CONTAINER IS PAINTED OUT, which is a rule in
// `app-drawer.css` and therefore not this runner's to read — see
// `tests/js/row-cursor-css.test.mjs`, which states why a stylesheet contract
// cannot live in a vitest and carries this question unchanged.

// ── the second host: the React panel, page 10 ──────────────────────────────

/** A row whose `focus` is a spy — see this file's header for why jsdom needs one. */
type TestRow = HTMLElement & { focus: ReturnType<typeof vi.fn> };

/**
 * Give a node the two things jsdom does not: a box, and a focus this test can
 * see. See the header docblock.
 */
function drawn(node: HTMLElement): TestRow {
  node.getClientRects = (() => [{}]) as unknown as Element['getClientRects'];
  node.focus = vi.fn();

  return node as TestRow;
}

/** One `[data-task-row]`, drawn and focusable. */
function taskRow(doc: Document, id: string): TestRow {
  const node = doc.createElement('div');

  node.setAttribute('data-task-row', '');
  node.setAttribute('data-task-id', id);
  doc.body.appendChild(node);

  return drawn(node);
}

/**
 * Stand the row cursor up over a document that may carry the vanilla drawer,
 * the React panel, both (never a real state, but a cheap way to prove which
 * one the lookup prefers) or neither.
 *
 * @param options.drawer Render `#tasks-drawer`.
 * @param options.drawerOpen Give it `.uk-open` too.
 * @param options.drawerTask Its `data-panel-task`.
 * @param options.panelPlace Render `[data-task-panel]` with this value —
 *   `'split' | 'side' | 'centre'`, the only three the contract with
 *   `TaskPanelHost` allows — or omit (`null`) to render neither host.
 * @param options.panelTask The React panel's `data-panel-task`.
 */
async function standUpHosts({
  drawer = false,
  drawerOpen = false,
  drawerTask = null,
  panelPlace = null,
  panelTask = null
}: {
  drawer?: boolean;
  drawerOpen?: boolean;
  drawerTask?: string | null;
  panelPlace?: string | null;
  panelTask?: string | null;
} = {}): Promise<{ doc: Document; row7: TestRow; row9: TestRow }> {
  const doc = document.implementation.createHTMLDocument('row cursor');

  if (drawer) {
    const drawerEl = doc.createElement('div');

    drawerEl.setAttribute('id', 'tasks-drawer');

    if (drawerOpen) {
      drawerEl.setAttribute('class', 'uk-open');
    }

    if (drawerTask !== null) {
      drawerEl.setAttribute('data-panel-task', drawerTask);
    }

    doc.body.appendChild(drawerEl);
  }

  if (panelPlace) {
    const panelEl = doc.createElement('div');

    panelEl.setAttribute('data-task-panel', panelPlace);

    if (panelTask !== null) {
      panelEl.setAttribute('data-panel-task', panelTask);
    }

    doc.body.appendChild(panelEl);
  }

  // ⚠️ TWO ROWS, NOT ONE — an arrow has to land somewhere to prove
  // overlaid() one way rather than the other, and openTask() has to be able
  // to answer wrongly (the other row) as well as rightly.
  const row7 = taskRow(doc, '7');
  const row9 = taskRow(doc, '9');

  await evaluateAgainst(doc);

  return { doc, row7, row9 };
}

/**
 * Fire a bare arrow keydown at the document — both of the module's own
 * `keydown` listeners see every press, exactly as two real listeners bound to
 * the same document both do.
 */
function pressArrow(doc: Document, key: string): void {
  doc.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/**
 * ⚠️ TODAY'S BEHAVIOUR, UNCHANGED. `land()`'s `row.focus()` is the one
 * observable effect `overlaid()` gates — see "a row under an overlay is not
 * focused, only marked" above — so a focus that does NOT happen is how this
 * file proves `overlaid()` answered true without exporting it.
 */
it("overlaid(): the vanilla drawer's own .uk-open test still answers alone", async () => {
  const { doc, row7 } = await standUpHosts({ drawer: true, drawerOpen: true });

  pressArrow(doc, 'ArrowDown');

  expect(
    row7.classList.contains('is-cursor'),
    'an overlay moves the cursor, it just does not take focus'
  ).toBe(true);
  expect(row7.focus, '#tasks-drawer.uk-open must still refuse focus, exactly as today')
    .not.toHaveBeenCalled();
});

/** ⚠️ NEITHER HOST ON THE DOCUMENT IS THE ORDINARY CASE, split or no panel at all. */
it('overlaid(): with neither host on the document, answers false', async () => {
  const { doc, row7 } = await standUpHosts({});

  pressArrow(doc, 'ArrowDown');

  expect(row7.classList.contains('is-cursor')).toBe(true);
  expect(row7.focus, 'with no host at all nothing is overlaid, so the row takes focus as always')
    .toHaveBeenCalled();
});

/**
 * ⚠️ NO CLASS TO CHECK, BECAUSE THE REACT PANEL NEVER GOES THROUGH UIkit — but
 * unlike the vanilla drawer's `.uk-open`, the value has to be read: `side` and
 * `centre` are the two overlay placements, and this pins them both.
 */
it('overlaid(): the React panel in side answers true', async () => {
  const { doc, row7 } = await standUpHosts({ panelPlace: 'side' });

  pressArrow(doc, 'ArrowDown');

  expect(row7.classList.contains('is-cursor'), 'the arrow still moves the cursor under the panel')
    .toBe(true);
  expect(row7.focus, 'side is an overlay, so the row must not take focus').not.toHaveBeenCalled();
});

it('overlaid(): the React panel in centre answers true too', async () => {
  const { doc, row7 } = await standUpHosts({ panelPlace: 'centre' });

  pressArrow(doc, 'ArrowDown');

  expect(row7.classList.contains('is-cursor')).toBe(true);
  expect(row7.focus, 'centre is an overlay, exactly like side').not.toHaveBeenCalled();
});

/**
 * ⚠️ THE NEW BEHAVIOUR, AND THE WHOLE REASON `overlaid()` NOW READS THE VALUE
 * RATHER THAN THE BARE ATTRIBUTE. Split is docked — `task-place.js` showed
 * it without ever touching UIkit, before round 6 (2026-09-18) deleted the
 * file, exactly as it did for `#tasks-drawer` — so
 * the reader's next act is a click in the list beside the panel, and land()
 * must let the row take focus rather than tugging it back to a panel that is
 * not in the way.
 */
it('overlaid(): a docked (split) React panel answers false', async () => {
  const { doc, row7 } = await standUpHosts({ panelPlace: 'split' });

  pressArrow(doc, 'ArrowDown');

  expect(row7.classList.contains('is-cursor'), 'split still moves the cursor').toBe(true);
  expect(
    row7.focus,
    'split is docked, not an overlay, so the row takes focus same as with no panel at all'
  ).toHaveBeenCalled();
});

// ── the third thing that can be drawn over the page: a dialog ──────────────

/**
 * Stand the row cursor up over a page with rows on it and, optionally, a
 * React dialog portalled over them with a row of its own inside.
 *
 * ⚠️ THE DIALOG'S ROW IS A REAL ONE, `data-task-row` + `data-task-id`, AND
 * THAT IS NOT THE FIXTURE BEING CLEVER. `SearchOverlay.tsx` has to stamp that
 * pair on every result — it is `web/menu/row.ts`'s `MENU_TARGETS` opt-in, and
 * a Tier A row has no class to be found by — which is exactly `ROWS`'s second
 * alternative. So the box's rows and the page's are one list to this module,
 * and the only thing standing between an arrow and the wrong one is
 * `elsewhereIsOpen()`.
 *
 * @param options.dialog Portal a root wearing this attribute, or `null` for none.
 */
async function standUpOverDialog({ dialog = null }: { dialog?: string | null } = {}): Promise<{
  doc: Document;
  page7: TestRow;
  inDialog: TestRow | null;
  root: HTMLElement | null;
}> {
  const doc = document.implementation.createHTMLDocument('a dialog over the rows');
  const page7 = taskRow(doc, '7');

  let root: HTMLElement | null = null;
  let inDialog: TestRow | null = null;

  if (dialog !== null) {
    root = doc.createElement('div');
    root.setAttribute(dialog, '');
    doc.body.appendChild(root);

    const node = doc.createElement('div');

    node.setAttribute('data-task-row', '');
    node.setAttribute('data-task-id', '12');
    root.appendChild(node);
    inDialog = drawn(node);
  }

  await evaluateAgainst(doc);

  return { doc, page7, inDialog, root };
}

/**
 * ⚠️ THE FAILURE THIS FENCE EXISTS FOR, AND IT IS ROUND 4b-i's. Every dialog
 * in this product used to be a UIkit modal and `elsewhereIsOpen()` spelled
 * that `.uk-modal.uk-open`; a React overlay wears neither half of the pair, so
 * with the quick-search box open ↓ and ↑ moved the PAGE's row cursor —
 * `is-cursor` painted on a row behind the backdrop, `scrollIntoView()`
 * scrolled the page under it, and with a task panel open `follow()` swapped
 * that panel to a task nobody had asked for.
 */
it('elsewhereIsOpen(): an arrow under a React dialog moves nothing at all', async () => {
  const { doc, page7 } = await standUpOverDialog({ dialog: 'data-piju-overlay' });

  pressArrow(doc, 'ArrowDown');

  expect(
    page7.classList.contains('is-cursor'),
    'unlike an overlaid PANEL, a dialog stops the cursor moving rather than only refusing focus'
  ).toBe(false);
  expect(page7.focus).not.toHaveBeenCalled();
});

it("elsewhereIsOpen(): ConfirmDialogHost's own mark counts the same way", async () => {
  const { doc, page7 } = await standUpOverDialog({ dialog: 'data-piju-confirm' });

  pressArrow(doc, 'ArrowDown');

  expect(page7.classList.contains('is-cursor')).toBe(false);
});

/**
 * ⚠️ AND THE OTHER HALF OF THE SAME FACT, WHICH IS WHY THE FENCE IS THE FIX
 * AND NOT A SCOPED WALK. The box's own rows ARE in `ROWS` — the same
 * `data-task-row` + `data-task-id` pair the page's wear — so with the fence
 * gone the walk runs over both lists as one. It is `mayMove()` that never
 * gets there: it is the only caller that reaches `rows()`, and it asks
 * `elsewhereIsOpen()` first.
 */
it("the dialog's own row is walkable, which is what the fence is standing in front of", async () => {
  const { doc, root, inDialog } = await standUpOverDialog({ dialog: 'data-piju-overlay' });

  pressArrow(doc, 'ArrowDown');
  expect(
    doc.querySelectorAll('.is-cursor').length,
    'while the dialog is up the arrow moves nothing, in the box or on the page'
  ).toBe(0);

  // The same document with the mark taken off — nothing else changed. Two
  // presses: the page's row is first in document order and the box's is
  // second, which is the walk running over both lists as one.
  root?.removeAttribute('data-piju-overlay');
  pressArrow(doc, 'ArrowDown');
  pressArrow(doc, 'ArrowDown');

  expect(
    inDialog?.classList.contains('is-cursor'),
    "the box's rows are in ROWS; only the fence keeps an arrow out of them"
  ).toBe(true);
});

/**
 * ⚠️ AND THE `click` LISTENER IS THE ONE PATH THAT NEVER ASKS
 * `elsewhereIsOpen()`, so it carries the fence itself — beside the panel
 * fence it already had, and for the same reason. A press on a result row used
 * to be read as a press on the page: `cursor` took that task's id and
 * `rowFor()` handed the paint to the FIRST drawing in document order, which
 * is the row on the page behind the backdrop. The reader pressed something in
 * a dialog and a list they could not see moved.
 */
it('a press inside a React dialog is not a press on the page', async () => {
  const { page7, inDialog } = await standUpOverDialog({ dialog: 'data-piju-overlay' });

  inDialog?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(inDialog?.classList.contains('is-cursor')).toBe(false);
  expect(page7.classList.contains('is-cursor')).toBe(false);
});

/** And a press on the page, with no dialog anywhere, still moves it. */
it('a press on a row still moves the cursor when no dialog is over the page', async () => {
  const { page7 } = await standUpOverDialog();

  page7.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(page7.classList.contains('is-cursor')).toBe(true);
});

/** ⚠️ THE VANILLA DRAWER'S OWN ATTRIBUTE, READ BY panelNode() — unchanged for the three Blade pages. */
it('openTask(): reads data-panel-task off #tasks-drawer when that is what is on the document', async () => {
  const { row7, row9 } = await standUpHosts({ drawer: true, drawerTask: '7' });

  expect(
    row7.classList.contains('is-open'),
    "the row named by the drawer's own attribute must be lit"
  ).toBe(true);
  expect(row9.classList.contains('is-open')).toBe(false);
});

/** ⚠️ THE SAME ATTRIBUTE, OFF THE OTHER HOST — TaskPanelHost's portal root. */
it('openTask(): reads data-panel-task off [data-task-panel] when that is what is on the document', async () => {
  const { row7, row9 } = await standUpHosts({ panelPlace: 'side', panelTask: '9' });

  expect(
    row9.classList.contains('is-open'),
    "the row named by the panel's own attribute must be lit"
  ).toBe(true);
  expect(row7.classList.contains('is-open')).toBe(false);
});

/**
 * ⚠️ `panelNode()` AND `openTask()` DO NOT CARE WHICH OF THE THREE PLACEMENTS
 * IS ON THE ATTRIBUTE — only `overlaid()` reads that value. Locating the panel
 * and reading which task it shows is placement-independent by design: a
 * docked panel names its task exactly the same way an overlaid one does. This
 * pins that `split` was not accidentally narrowed out of either lookup.
 */
it('openTask(): reads data-panel-task off a docked (split) panel too — placement-independent', async () => {
  const { row7, row9 } = await standUpHosts({ panelPlace: 'split', panelTask: '9' });

  expect(
    row9.classList.contains('is-open'),
    'panelNode()/openTask() must not narrow to only the overlay placements'
  ).toBe(true);
  expect(row7.classList.contains('is-open')).toBe(false);
});

/**
 * ⚠️ NOT A REAL STATE — the three Blade pages that render `#tasks-drawer`
 * never also mount the React panel — but a cheap way to pin `panelNode()`'s
 * order without exporting it: `#tasks-drawer` first, exactly the precedence
 * its own docblock states.
 */
it('panelNode(): #tasks-drawer wins if both hosts are somehow on the document at once', async () => {
  const { row7, row9 } = await standUpHosts({
    drawer: true,
    drawerTask: '7',
    panelPlace: 'side',
    panelTask: '9'
  });

  expect(row7.classList.contains('is-open'), "the drawer's own task must win").toBe(true);
  expect(
    row9.classList.contains('is-open'),
    "the panel's task must lose, not merge with it"
  ).toBe(false);
});

/**
 * ⚠️ THE REGRESSION THIS WHOLE BATCH EXISTS TO PREVENT. `TaskPanelHost` mounts
 * its `[data-task-panel]` portal root well after Home or `/search` has already
 * evaluated this module — a value read once at load would have answered `null`
 * forever from that point on. This adds the node AFTER the module has
 * evaluated and proves both `overlaid()` and `openTask()` still find it,
 * rather than rearranging a fixture that was already standing before load.
 */
it('the lookup is lazy: a panel that mounts after evaluation is still found', async () => {
  const doc = document.implementation.createHTMLDocument('lazy');
  const row7 = taskRow(doc, '7');
  const row9 = taskRow(doc, '9');

  // Neither host exists when the module evaluates.
  await evaluateAgainst(doc);

  pressArrow(doc, 'ArrowDown');
  expect(row7.classList.contains('is-cursor')).toBe(true);
  expect(row7.focus, 'nothing exists yet, so overlaid() must answer false').toHaveBeenCalled();

  // The panel mounts well after load — the case a value captured once could
  // not have seen coming.
  const panel = doc.createElement('div');

  panel.setAttribute('data-task-panel', '');
  doc.body.appendChild(panel);

  pressArrow(doc, 'ArrowDown');
  expect(
    row9.classList.contains('is-cursor'),
    'the cursor still moves under the panel that just mounted'
  ).toBe(true);
  expect(
    row9.focus,
    'overlaid() must read the panel that mounted after load, not a stale null'
  ).not.toHaveBeenCalled();

  // And openTask() must read the same freshly-mounted node's attribute, not
  // answer '' forever the way a value captured once would have.
  panel.setAttribute('data-panel-task', '9');
  doc.dispatchEvent(new Event('tasks:view-redrawn'));

  expect(row9.classList.contains('is-open'), 'openTask() must read the panel found just now')
    .toBe(true);
});

/**
 * ⚠️ THE SUBSCRIPTION IS ON <body>, AND IT HAS TO BE.
 *
 * The vanilla drawer is in the markup before any script runs, so a
 * `MutationObserver` pointed at `#tasks-drawer` at load worked for as long as
 * that was the only host. `TaskPanelHost` portals `[data-task-panel]` into
 * `<body>` when a row is pressed and takes it out again on close, so the same
 * capture answers `null` for the life of every Inertia page — and the
 * `is-open` a row wears while its task is showing would never follow the
 * panel as it swapped from a dependency or a sub-task.
 *
 * ⚠️ AND THE TWO DEPTHS ARE NOT INTERCHANGEABLE. `childList` is shallow, over
 * `<body>`'s own children, which is where a portal lands; `childList` with
 * `subtree` would repaint on every node this product ever adds anywhere. The
 * attribute half is deep, because the vanilla drawer is nested — cheap only
 * because `attributeFilter` names the one attribute either host writes.
 */
it('the panel subscription watches <body>, at two depths', async () => {
  const seen: { callback: unknown; target: Node; options: MutationObserverInit }[] = [];
  const doc = document.implementation.createHTMLDocument('observer');

  class Watcher {
    callback: unknown;

    constructor(callback: unknown) {
      this.callback = callback;
    }

    observe(watched: Node, options: MutationObserverInit): void {
      seen.push({ callback: this.callback, target: watched, options });
    }
  }

  vi.stubGlobal('MutationObserver', Watcher);
  await evaluateAgainst(doc);

  expect(seen.length, 'one observer, told twice — the depths differ').toBe(2);
  expect(
    seen.every((one) => one.target === doc.body),
    'both watch <body>, not a node captured at load'
  ).toBe(true);
  expect(seen[0].callback, 'one observer, not two').toBe(seen[1].callback);

  const arrivals = seen.find((one) => one.options.childList);
  const swaps = seen.find((one) => one.options.attributeFilter);

  expect(arrivals, 'a portal arriving in <body> must repaint').toBeTruthy();
  expect(
    arrivals?.options.subtree,
    'shallow: childList with subtree repaints on every node the product adds'
  ).toBeFalsy();

  expect(swaps, 'the attribute either host writes must repaint').toBeTruthy();
  expect(swaps?.options.subtree, 'deep: the vanilla drawer is nested inside <body>').toBe(true);
  expect(swaps?.options.attributeFilter).toEqual(['data-panel-task']);
});

/**
 * ⚠️ AND WHAT IT CALLS IS `paint()`, WHICH IS THE HALF A SHAPE TEST CANNOT
 * SEE. An observer wired to the right target with the wrong callback is
 * exactly as dead as no observer at all.
 */
it('the body subscription repaints the open row', async () => {
  const doc = document.implementation.createHTMLDocument('repaint');
  const row9 = taskRow(doc, '9');
  let repaint: (() => void) | null = null;

  class Watcher {
    constructor(callback: () => void) {
      repaint = callback;
    }

    observe(): void {}
  }

  vi.stubGlobal('MutationObserver', Watcher);
  await evaluateAgainst(doc);

  const panel = doc.createElement('div');

  panel.setAttribute('data-task-panel', '');
  panel.setAttribute('data-panel-task', '9');
  doc.body.appendChild(panel);

  expect(
    row9.classList.contains('is-open'),
    'nothing has told this file the panel arrived yet'
  ).toBe(false);

  (repaint as unknown as () => void)();

  expect(
    row9.classList.contains('is-open'),
    "the observer's callback must be paint(), not a stub"
  ).toBe(true);
});

/**
 * ⚠️ THE PANEL FOLLOWS ONLY WHEN IT IS ALREADY OPEN. Opening a task per
 * keystroke would put a fetch on the wire for every row a held-down arrow
 * passes over, and answer a reader looking for a row with a panel they did not
 * ask for.
 */
it('arrowing opens nothing unless a task is already open', () => {
  const at = source.indexOf('if (openTask()) {');

  expect(at, 'the follow must be conditional on a panel being open').toBeGreaterThan(-1);
  expect(source.slice(at, at + 120)).toContain('follow();');
});

/**
 * ⚠️ FOCUS MOVES WITH THE CURSOR. The rows carry `tabindex="0"` and this
 * file's own Enter/Space listener opens the focused one — task-drawer.js's
 * document-level listener did the same for Blade rows until round 5 deleted
 * both it and them — so focusing here is what makes Enter work without a
 * second opener beside it, and it is what a screen reader announces.
 */
it('the cursor takes focus with it, and does not let focus scroll', () => {
  expect(source).toContain('preventScroll: true');
  expect(source).toContain("block: 'nearest'");
});

/**
 * ⚠️ THE ARROW COUNTS FROM WHERE THE READER IS, AND THAT IS THREE ANSWERS. The
 * cursor when this file has moved one; then the row with FOCUS in it, which is
 * how a reader usually arrives — a press near a task name puts focus in that
 * row's title input without this file hearing a thing, and from row four's name
 * Down means row five rather than the top of the list; then the open row, for a
 * panel that was up before any keystroke.
 */
it('the arrow counts from the cursor, then focus, then the open row', () => {
  const at = source.indexOf('function currentRow(');
  const body = source.slice(at, source.indexOf('}', source.indexOf('return', at)));

  expect(body).toContain('rowFor(cursor) || focused || (fromPeer ? null : rowFor(openTask()))');
  expect(source).toContain('currentRow(event.target)');
});

/**
 * ⚠️ AND THE THIRD ANSWER IS WITHDRAWN WHEN THE PANEL CAME FROM A DRAWING THIS
 * FILE DOES NOT OWN — phase 10. Home's "Today" card draws task rows that peek
 * into the same panel, and they are deliberately not in `ROWS`: a clock is not
 * a list, its rows carry no tabindex, and an arrow must never land on one. But
 * `rowFor(openTask())` found the SAME task's row two cards away, so peeking
 * from the Today card lit "Needs you now" and the next Down walked that list —
 * a highlight and a cursor in a place nobody had pressed.
 */
it('a peek from a drawing outside the list does not move the cursor into it', () => {
  expect(source).toMatch(
    /const PEERS = '\.tasks-today-row\[data-task-id\], \[data-today-row\]\[data-task-id\]';/
  );

  // The press is what records where the panel came from.
  expect(source).toContain('if (pressed.closest(PEERS)) {');
  expect(source).toContain('fromPeer = true;');
  // ...and a press on one of this file's own rows takes it back.
  expect(source).toContain('fromPeer = false;');
});

/**
 * ⚠️ AND THE SECOND SPELLING IS AN OPT-IN, NOT A WIDENING — `ROWS`'s own rule,
 * on the card React now draws. Home's Today rows cannot wear
 * `.tasks-today-row` (`@piju/ui` exposes no `className`), so left at one
 * spelling `PEERS` matched nothing there, `fromPeer` stayed false, and a peek
 * from that card went straight back to lighting the wrong card's row.
 *
 * ⚠️ AND `peerFor()` HAS TO LEARN IT IN THE SAME BREATH, which is rowFor()'s
 * recorded lesson: a set that knows the mark while the id lookup beside it does
 * not is a file that cannot find the drawing again to put the class on.
 */
it('the peer lookup reads both spellings, not just the class', () => {
  const at = source.indexOf('function peerFor(');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body).toContain('.tasks-today-row[data-task-id="\' + id + \'"]');
  expect(body).toContain('[data-today-row][data-task-id="\' + id + \'"]');

  // ⚠️ AND THE CLASS-LESS ROW HAS A RULE TO RECEIVE THE CLASS WITH — asserted
  // in `tests/js/row-cursor-css.test.mjs`, which is where a stylesheet contract
  // can be read at all.
});

/**
 * ⚠️ ONE DRAWING WEARS `is-open`, AND IT IS THE ONE THE READER OPENED. A task
 * can be drawn twice on Home; lighting both is two answers to "what are you
 * looking at", and lighting the wrong one is worse.
 */
it('the open class lands on the drawing the panel was opened from', () => {
  const at = source.indexOf('function paint(');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body).toContain('const openRow = fromPeer ? peerFor(open) : rowFor(open);');
  // Both sets are cleared first, so the previous answer never survives.
  expect(body).toContain('querySelectorAll(PEERS)');
  // ...and the peers are swept by their own selector, never by the class: half
  // a dozen unrelated components in this product wear `is-open`.
  expect(body).not.toContain("querySelectorAll('.' + OPEN)");
});

/**
 * ⚠️ A PRESS INSIDE THE PANEL IS NOT A PRESS ON THE PAGE. Its sub-task rows
 * carry `data-task-id`, and one of them may well be drawn as a row of the list
 * behind — so the fence is by element, never by the `closest('#tasks-drawer')`
 * selector mayMove() must never regain.
 *
 * ⚠️ AND ASKED OF `panelNode()`, NOT AN ELEMENT HELD FROM LOAD. A press can
 * land after the React panel has mounted even though nothing had one open
 * when this listener was wired, so the fence has to name whichever host
 * exists at the moment of the press.
 */
it('a press inside the panel moves nothing', () => {
  const at = source.indexOf('const panel = panelNode();');

  expect(at, 'the fence must ask panelNode() fresh, not a captured element').toBeGreaterThan(-1);
  expect(source.slice(at, at + 160)).toContain('if (panel && panel.contains(event.target as Node)) {');
});

// ── the door a React row presses ────────────────────────────────────────────

/**
 * ⚠️ A REACT ROW'S PRESS NEVER REACHES THE `click` LISTENER. react-native-web's
 * `PressResponder` calls `stopPropagation()` on the click it synthesises,
 * unconditionally — page 6 measured capture 1, bubble 0 — so no handler bound
 * to `document` can be reached from a Tier A row however it is written. The
 * ↑/↓ walk and the Enter path survive the port (`ROWS` carries the opt-in and
 * the Enter path is built for a row that cannot take focus); click-to-cursor is
 * the one half that does not, and this is its bridge.
 */
it('the cursor has a door for a press that cannot bubble', () => {
  expect(
    source.includes('published.putOn = putOn;'),
    'the exported opener is what a React row calls from its own onPress'
  ).toBe(true);
  expect(source).toContain('function putOn(node: Element | null): void {');

  // ⚠️ AN ELEMENT, NEVER AN ID. Two callers that each resolved "which drawing
  // did the reader press" would be two answers to the question the `fromPeer`
  // flag exists to settle, on the one page that draws a task twice.
  const at = source.indexOf('function putOn(');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body, 'a row of the list is the first answer').toContain('pressed.closest(ROWS)');
  expect(body, 'and a peer is the second, flag and all').toContain('pressed.closest(PEERS)');
  expect(body).toContain('paint();');
});

/**
 * Stand the row cursor up over a page that draws one task twice.
 */
async function standUpCursor(): Promise<{
  doc: Document;
  drawer: HTMLElement;
  first: TestRow;
  title: HTMLElement;
  second: TestRow;
  peer: HTMLElement;
  door: RowCursorApi;
}> {
  const doc = document.implementation.createHTMLDocument('one task twice');
  const drawer = doc.createElement('div');

  drawer.setAttribute('id', 'tasks-drawer');
  doc.body.appendChild(drawer);

  const first = taskRow(doc, '7');
  const title = doc.createElement('span');

  title.setAttribute('data-title', '');
  first.appendChild(title);

  // ⚠️ THE SAME TASK, DRAWN TWICE — Home's whole difficulty. A card's row and a
  // line on the Today clock, and `is-open` may only ever land on one of them.
  const second = taskRow(doc, '9');
  const peer = doc.createElement('div');

  peer.setAttribute('data-today-row', '');
  peer.setAttribute('data-task-id', '9');
  doc.body.appendChild(peer);

  await evaluateAgainst(doc);

  return { doc, drawer, first, title, second, peer, door: host.TasksRowCursor as RowCursorApi };
}

/**
 * ⚠️ THE PRESS THAT CANNOT BUBBLE. react-native-web's `PressResponder` calls
 * `stopPropagation()` on the click it synthesises, unconditionally — page 6
 * measured capture 1, bubble 0 — so the `click` listener below can never hear
 * a Tier A row. Without this door the reader who pressed the fourth row and
 * then pressed Down got the top of the list, because nothing had recorded
 * where they were.
 */
it('the door puts the cursor on the row that was pressed', async () => {
  const { first, title, second, door } = await standUpCursor();

  door.putOn?.(second);

  expect(second.classList.contains('is-cursor')).toBe(true);
  expect(first.classList.contains('is-cursor')).toBe(false);

  // ⚠️ AND IT TAKES WHAT THE PRESS LANDED ON, not a row already resolved: a
  // press on a title, a chip or a cell means the row it is drawn in.
  door.putOn?.(title);

  expect(first.classList.contains('is-cursor')).toBe(true);
  expect(second.classList.contains('is-cursor')).toBe(false);
});

/**
 * ⚠️ AND A PRESS ON A PEER SAYS SO. Home draws one task twice — a card's row
 * and a line on the Today clock — and `is-open` on both is two answers to
 * "what are you looking at"; on the wrong one is worse. The flag is the whole
 * of that decision, so the door has to set it exactly as the listener does.
 */
it('the door records which of a task\'s two drawings was pressed', async () => {
  // ⚠️ THE PANEL IS STAMPED BEFORE THE PRESS HERE, WHERE THE PRODUCT STAMPS IT
  // AFTER. `TaskPanelHost.tsx` writes `data-panel-task` when the panel renders
  // — a fetch away, the same as task-drawer.js did until round 5 deleted it —
  // and a MutationObserver repaints with the flag already set, so
  // the final state is the same one and it is the state under test. Setting it
  // first is how this fixture reaches that paint without a fake observer.
  const { drawer, second, peer, door } = await standUpCursor();

  drawer.setAttribute('data-panel-task', '9');
  door.putOn?.(second);

  expect(second.classList.contains('is-open'), 'opened from the list, lit in the list').toBe(true);
  expect(peer.classList.contains('is-open')).toBe(false);

  // ⚠️ AND THE CURSOR IS ON IT TOO, which is the commonest case: the panel is
  // showing the row the keyboard is on.
  expect(second.classList.contains('is-cursor')).toBe(true);

  // ⚠️ A PAGE EACH, NOT TWO PRESSES ON ONE, AND THE REASON HAS CHANGED WITHOUT
  // THE ANSWER CHANGING. The deleted file gave this one: `helpers/dom.mjs`'s
  // `classList.remove` took a single name where the browser's is variadic, so
  // `paint()`'s `remove(CURSOR, OPEN)` dropped only the first there and the
  // sweep a real document performs never happened. jsdom's is the real,
  // variadic one — so that half is fixed, and a second press here DOES move
  // `is-open` (the test below asks exactly that). What two presses on one page
  // still cannot ask is the CURSOR half: `putOn()` on a peer never touches
  // `cursor`, so the list row the first press lit legitimately keeps
  // `is-cursor`, and asserting it had lost it would be asserting a bug.
  const clock = await standUpCursor();

  clock.drawer.setAttribute('data-panel-task', '9');
  clock.door.putOn?.(clock.peer);

  expect(clock.peer.classList.contains('is-open'), 'opened from the clock, lit on the clock')
    .toBe(true);
  expect(
    clock.second.classList.contains('is-open'),
    'the same task\'s row two cards away is not what the reader pressed'
  ).toBe(false);

  // ⚠️ AND THE CURSOR DID NOT FOLLOW IT THERE: a peer is not a row of any list,
  // its rows carry no tabindex, and an arrow must never land on one.
  expect(clock.peer.classList.contains('is-cursor')).toBe(false);
  expect(clock.second.classList.contains('is-cursor')).toBe(false);
});

/**
 * ⚠️ AND THE SWEEP THE OLD HARNESS COULD NOT PERFORM. `paint()` clears both
 * classes off every row before it writes either, so a peek from the clock takes
 * `is-open` off the row a peek from the list had lit — one drawing, never two.
 * The deleted file said in a comment that it would have liked to ask this and
 * could not, because its fake `classList.remove` took one name at a time.
 */
it('a peek from the clock takes the open class off the row, on one page', async () => {
  const { drawer, second, peer, door } = await standUpCursor();

  drawer.setAttribute('data-panel-task', '9');
  door.putOn?.(second);

  expect(second.classList.contains('is-open')).toBe(true);

  door.putOn?.(peer);

  expect(peer.classList.contains('is-open')).toBe(true);
  expect(second.classList.contains('is-open'), 'one drawing wears it, never two').toBe(false);
});

/**
 * ⚠️ ONE IMPLEMENTATION, TWO WAYS IN. The Blade listener and the React door
 * must not be two readings of the same press: the flag one of them sets decides
 * which of a task's two drawings wears `is-open`.
 */
it('the click listener and the door are the same code', () => {
  const at = source.lastIndexOf("document.addEventListener('click'");
  const body = source.slice(at, source.indexOf('\n  });', at));

  expect(body, 'the listener delegates rather than repeating')
    .toContain('putOn(event.target as Element);');
  expect(body, 'a second copy of the row test is a second answer').not.toContain('closest(ROWS)');
  expect(body, 'and a second copy of the peer test is another').not.toContain('closest(PEERS)');

  // ...and the panel fence stays with the listener, which is the half that
  // hears every press in the document rather than a row saying it was pressed.
  expect(body.indexOf('panel.contains(event.target as Node)'))
    .toBeLessThan(body.indexOf('putOn(event.target as Element);'));
});

/**
 * ⚠️ AND THE LISTENER IS REALLY BOUND, which no grep over the source can say.
 * A click anywhere inside a row puts the cursor there; a click inside the panel
 * does not, because the panel is not a drawing of the page.
 */
it('a press on a row moves the cursor, and a press inside the panel does not', async () => {
  const { doc, drawer, first, second } = await standUpCursor();

  second.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(second.classList.contains('is-cursor')).toBe(true);

  const inside = doc.createElement('div');

  inside.setAttribute('data-task-row', '');
  inside.setAttribute('data-task-id', '7');
  drawer.appendChild(inside);

  inside.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  expect(
    second.classList.contains('is-cursor'),
    'the panel is fenced off before putOn() is asked anything'
  ).toBe(true);
  expect(first.classList.contains('is-cursor')).toBe(false);
});

// ── the seed the place was read from, per open ──────────────────────────────

// ⚠️ ALL THREE OF THIS SECTION'S TESTS RETIRED HERE, ROUND 6 (2026-09-18),
// WITH `resources/js/app/task-place.js` — TRIAGED, NOT DROPPED. They ran
// `task-place.js` through `new Function(window, document, source)` against a
// hand-built `#tasks-drawer`/`[data-place]` fixture (`standUpPlace()`, since
// deleted with them) to pin a real regression: `preferred()` read
// `data-drawer-place` — a Blade page's own SEED for the reader's first-ever
// choice — exactly ONCE, at module load, because under Inertia one document
// serves every screen and the module evaluates on the first row press
// anywhere in the session. A reader who peeked a task on a board (seeded
// "split") and then navigated to a page seeded "centre" got every task docked
// beside a page with nothing behind the panel, for the rest of the session,
// and no assertion over the SOURCE could see it — `reseed()` existed
// specifically to close that gap, asking `preferred()` again immediately
// before `showPanel()` drew the panel, but only while it was off screen.
//
// ⚠️ THE MECHANISM THE DEFECT LIVED IN IS GONE, NOT JUST THE FILE. `place.ts`
// — `TaskPanelHost.tsx`'s replacement for all three questions above — has no
// `data-drawer-place` and no per-page SEED of any kind: `readStoredPlace()`
// reads ONE `localStorage` key, the same key regardless of which screen asked,
// so there is no second page's answer for a stale read to disagree with.
// `effectivePlace(storedPlace, wide, phone)` — `TaskPanelHost.tsx:787` — is
// called fresh on EVERY RENDER, never cached and specially re-asked before
// showing the way `reseed()` had to be. The one input that genuinely is
// per-page, `onTaskPage` (`TaskPanelHost.tsx:791`, the task's own page
// folding a stored `split` to `side`), is read fresh every render for the
// same reason, never captured once and left stale. There is no "next open"
// for any of these three tests' `place.show()` to be distinguished from "the
// first" — a docked/overlay React panel already recomputes `effective` on
// its own next render, which is every render.
//
// ⚠️ `place.test.ts` (`resources/js/web/app/task/__tests__/place.test.ts`,
// outside this unit's ownership) has ten questions of its own about
// `readStoredPlace`/`writeStoredPlace`/`effectivePlace`/`isWideNow`/
// `readStoredWidth`/`writeStoredWidth`/`widthCeiling`/`clampWidth` — the
// storage-survives-a-throw and only-three-values questions these three tests'
// SIBLINGS in `tasks-place.test.mjs` asked, ported there already — but no
// "seed" or "reseed" question, because `place.ts` never reads one. Checked
// rather than assumed: `grep -in seed` over both `place.ts` and its test
// finds only `DEFAULT_WIDTH`'s own unrelated "seed" (the width a double-click
// restores), never a per-page placement seed.

/**
 * ⚠️ AND A REDRAW TAKES EVERY CLASS WITH IT. view-refresh.js swaps the whole
 * view root — a drag, a live update, a filter — so the classes this file wrote
 * go with the old rows.
 */
it('the classes are repainted after a redraw', () => {
  expect(source).toContain("'tasks:view-redrawn'");
});

// ── the contract with the stylesheet ────────────────────────────────────────

// ⚠️ THE BACKGROUND GOES ON THE CELLS, AND A TIMELINE BAR IS PAINTED TOO.
// Both are rules in `app.css` and `gantt.css`, so both moved to
// `tests/js/row-cursor-css.test.mjs` with the rest of this feature's
// stylesheet contract — that file says why a vitest cannot read one.

/**
 * ⚠️ AND NEITHER CLASS MAY COLLIDE WITH THE BULK SELECTION. Ticking a row's box
 * writes `is-picked`; a cursor called `is-selected` would have been two
 * different questions wearing one class.
 */
it("the cursor is not the bulk bar's selection", () => {
  expect(source).not.toContain('is-picked');
  expect(source).not.toContain('is-selected');
});

// ── where it is loaded ──────────────────────────────────────────────────────
//
// ⚠️ THE BLADE HALF OF THIS CONTRACT HAS NO SCREEN LEFT, AND THE TEST WENT
// WITH IT. The loop ran over three views and had already shrunk to one: the
// Blade board went at work surfaces page 12 and `/search` at page 6, each
// leaving `moduleOrder()` with no `.blade.php` to read an `@vite()` order out
// of. `my-tasks.blade.php` was the last, and it is deleted — so the loop had
// zero members and `moduleOrder()` threw ENOENT on the view it was handed.
//
// ⚠️ THE CONTRACT ITSELF IS NOT LOST, WHICH IS THE ONLY REASON THAT IS A
// DELETION RATHER THAN A FINDING. "something must call `web/rowCursor.ts`'s
// loader, or the module is never fetched" is still asserted, one test below,
// against `web/rowCursor.ts` — the React loader that replaced the Blade
// entry. Had that test not existed, the right answer would have been to
// leave this one red and say so.
//
// ⚠️ AND THE ORDERING HALF OF THAT TEST RETIRED TOO, ROUND 6 (2026-09-18),
// WITH `task-place.js` ITSELF. "the row cursor loads after task-place.js,
// because the place decides whether the panel is docked and these keys exist
// for that arrangement" was true of a loader that fetched two modules in
// series; `rowCursor.ts` fetches one now (`loadRowCursor()`'s own body, one
// `await import('./cursor/row')`, no second step to be either before or
// after) — see that file's own docblock for why the double-import it used to
// justify is gone rather than re-pointed. There is no ordering left to pin;
// the test below asks the narrower, still-true half instead: the one module
// that remains is loaded, and something calls the function that loads it.
//
// Rewriting it to loop over an empty list would have been the worst outcome
// available: green, and checking nothing at all.

// ── the React path ──────────────────────────────────────────────────────────

/**
 * ⚠️ `/search` HAS NO BLADE VIEW, SO IT DOES NOT BELONG IN THE LOOP ABOVE —
 * forcing it in would mean handing `moduleOrder()` a `.blade.php` path that
 * does not exist. `web/rowCursor.ts` is the loader page 6 shipped without:
 * `web/drawer.ts`'s own docblock left the row cursor out on the theory that
 * it "binds `[data-task-id]` over markup React now owns", true of the OLD,
 * class-anchored `ROWS` and false the moment it learned the opt-in
 * `[data-task-row]` mark `web/menu/row.ts`'s `MENU_TARGETS` already uses. Read
 * as source directly — there is no Blade tag to follow an import order out
 * of, only one `import()` call in one small file now.
 */
it('the React path loads it too, on mount, and nothing else', () => {
  const module = loader.indexOf("import('./cursor/row')");
  const place = loader.indexOf("import('../app/task-place.js')");

  expect(module, 'web/rowCursor.ts must load web/cursor/row.ts').toBeGreaterThan(-1);
  expect(
    place,
    'task-place.js is deleted (round 6, 2026-09-18); rowCursor.ts must not still import it'
  ).toBe(-1);

  // ⚠️ AND SOMETHING HAS TO CALL IT. A loader nothing imports is the same
  // regression restated one file over — measured on page 6's own drawer.ts,
  // which exists for exactly this reason.
  expect(
    searchScreen.includes('loadRowCursor'),
    "Search.tsx must call web/rowCursor.ts's loader, or the module is never fetched"
  ).toBe(true);
});

// ── one act, one fetch ──────────────────────────────────────────────────────

/**
 * ⚠️ A HELD ARROW IS ONE ACT, NOT TWENTY. Key repeat delivers a press every
 * thirty to fifty milliseconds, so following each one meant a GET per row the
 * cursor crossed — twenty requests to look at one task, nineteen of whose
 * answers the drawer's own sequence guard throws away the moment they land.
 * Measured after the change: three presses in one burst, one request.
 */
it('the panel follows the cursor once it has settled, not per press', () => {
  expect(source).toContain('const FOLLOW_AFTER');

  const at = source.indexOf('function follow(): void {');
  const body = source.slice(at, at + 700);

  expect(body, 'a second press must call off the first').toContain('clearTimeout');
  expect(body).toContain('setTimeout');
  expect(body).toContain('host.TaskDrawer.open(cursor)');
});

/**
 * ⚠️ AND THE BURST IS REALLY ONE FETCH, which the grep above cannot say. Three
 * presses inside the window open the last row once, and nothing before it.
 */
it('three presses in one burst ask the panel for one task', async () => {
  vi.useFakeTimers();

  try {
    const open = vi.fn();
    const { doc, row7 } = await standUpHosts({ drawer: true, drawerTask: '5' });

    host.TaskDrawer = { open };

    // A panel is already up (`data-panel-task="5"`), which is the only state in
    // which an arrow follows at all.
    pressArrow(doc, 'ArrowDown');
    pressArrow(doc, 'ArrowDown');
    pressArrow(doc, 'ArrowUp');

    expect(open, 'nothing goes on the wire while the arrow is still moving').not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('7');
    expect(row7.classList.contains('is-cursor')).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

/**
 * ⚠️ AND NOT IF THE PANEL IS ALREADY THERE. Enter opens the focused row through
 * this file's own handler now (task-drawer.js's did, before round 5 deleted
 * it), so a reader who arrows and presses Enter inside the window would
 * otherwise fetch the same task twice — the second one blanking a panel that
 * was already right.
 */
it('a settled cursor on the open task asks for nothing', () => {
  const at = source.indexOf('function follow(): void {');

  expect(source.slice(at, at + 700)).toContain('cursor === openTask()');
});

// ── Enter/Space, for a row that could not take focus itself ────────────────

/** A row that carries a real `tabindex`, the way every Blade row does. */
const focusableRow = (id: string): Element =>
  ({ id, getClientRects: () => [{}], hasAttribute: (name: string) => name === 'tabindex' }) as unknown as Element;

/** A row with none — `@piju/ui`'s React result row on `/search`. */
const unfocusableRow = (id: string): Element =>
  ({ id, getClientRects: () => [{}], hasAttribute: () => false }) as unknown as Element;

/**
 * ⚠️ THE WHOLE OF FINDING 1, AS A PURE FUNCTION. `land()`'s `row.focus()` is a
 * no-op on a React row (no `tabindex`), so task-drawer.js's own document-level
 * Enter/Space listener — which opened whatever received real focus — never
 * heard about it; that gap is what this file's own second listener exists to
 * cover. Round 5 deleted task-drawer.js and every Blade row it could have
 * reached, so this file's listener is now the only one answering Enter at
 * all — which is why a row that DID take the focus is granted here now rather
 * than declined. Answering all of it from the two elements alone, without
 * reading `document.activeElement` inside the function, is what keeps this a
 * pure function a test can call the way it already calls `consumesArrows()`.
 *
 * ⚠️ AND THE PURE HALF IS NOT THE PROOF. `MineListRow.tsx` stamps the
 * `tabindex` and `land()` moves the focus, neither of which a stub row can
 * show — `web/cursor/__tests__/mineRowEnter.test.tsx` drives the real row and
 * the real key press for that.
 */
it('Enter/Space opens a row that took the focus, and a row that could not take it', () => {
  const plain = unfocusableRow('1');
  const withTabindex = focusableRow('2');

  expect(cursor.opensOnEnter(plain, null)).toBe(true);
  expect(
    cursor.opensOnEnter(withTabindex, withTabindex),
    'the row IS the focus — land() put it there, and nothing outside this file answers Enter off that focus any more'
  ).toBe(true);
  expect(
    cursor.opensOnEnter(withTabindex, null),
    'a focusable row that did NOT take the focus means the focus is on one of its own controls, whose Enter this is not'
  ).toBe(false);
  expect(
    cursor.opensOnEnter(plain, plain),
    'the row with no tabindex is granted either way — it can never be the active element in the first place'
  ).toBe(true);
  expect(cursor.opensOnEnter(null, null)).toBe(false);
});

/**
 * ⚠️ FINDING 1. The row with no `tabindex` used to be granted no matter what
 * else on the page had the focus — true only while the row's own controls
 * were the only other thing that could hold it. DrawerFrame's Close, "Open
 * as page", the resize grip, a Rail link and "Try again" above the list are
 * all elsewhere on the SAME page and all keep a real `tabindex`, so with the
 * cursor sitting on a `tabindex`-less row (any row on the desktop) and the
 * focus on one of those, the old rule opened the cursor's task out from
 * under whatever the reader actually pressed Enter on.
 */
it('Enter/Space declines when focus is on a real control elsewhere on the page, even off a row with no tabindex', () => {
  const plain = unfocusableRow('1');
  // A stand-in for DrawerFrame's Close, "Open as page", the resize grip or "Try again" — any of `OWN_ENTER`'s selectors.
  const elsewhereControl = { closest: () => ({}) } as unknown as Element;

  expect(
    cursor.opensOnEnter(plain, elsewhereControl),
    "a button or link elsewhere on the page has this key, not the cursor's task"
  ).toBe(false);

  // `document.body` — nothing focused, the ordinary case — is not "elsewhere".
  expect(cursor.opensOnEnter(plain, document.body)).toBe(true);
});

/**
 * ⚠️ NOT `consumesArrows()`, AND THE ASYMMETRY IS THE POINT. A one-line
 * `<input>` has no vertical arrow, so `consumesArrows()` rightly lets ↓ pass
 * through it to this list — but Enter typed into that same field must submit
 * or do nothing, never open a task. The two functions answer different
 * questions for the same element on purpose.
 */
it('a one-line text field is the field\'s for Enter, though not for the arrows', () => {
  expect(cursor.isTextEntry(target({ tagName: 'INPUT', type: 'text' }))).toBe(true);
  expect(cursor.consumesArrows(target({ tagName: 'INPUT', type: 'text', closest: () => null })))
    .toBe(false);
});

it('isTextEntry answers for select, textarea and contenteditable too', () => {
  expect(cursor.isTextEntry(target({ tagName: 'TEXTAREA' }))).toBe(true);
  expect(cursor.isTextEntry(target({ tagName: 'SELECT' }))).toBe(true);
  expect(cursor.isTextEntry(target({ tagName: 'DIV', isContentEditable: true }))).toBe(true);
  expect(cursor.isTextEntry(target({ tagName: 'DIV' }))).toBe(false);
  expect(cursor.isTextEntry(null)).toBe(false);
});

/**
 * ⚠️ THE FILE MUST NOT REACH FOR `isTyping()` EITHER, the same rule
 * "the arrow guard is not the letter guard" already holds `consumesArrows()`
 * to. `isTextEntry` answers the same QUESTION `TasksShortcuts.isTyping()`
 * does, inlined rather than loaded — see its own docblock — so the file gains
 * no dependency shortcuts.js's load order does not already promise.
 */
it('the Enter guard is inlined, not a new call to shortcuts.js', () => {
  expect(code).not.toContain('isTyping');
  expect(code).toContain('function isTextEntry');
});

/**
 * ⚠️ A SECOND LISTENER, NOT A BRANCH INSIDE THE ARROW ONE — Enter and Space
 * are not arrows, and `mayMove()` answers a question only an arrow asks
 * (`consumesArrows()`, not `isTextEntry()`).
 */
it('Enter and Space get their own listener', () => {
  expect(code).toContain("event.key !== 'Enter' && event.key !== ' '");
});

/**
 * ⚠️ THE SAME "NO MODIFIER" COURTESY THE ARROWS GET. Ctrl/Cmd+Enter and
 * Shift+Enter are the browser's or another control's, not a plain press
 * asking to open something.
 */
it('Enter/Space refuses a modified press the same way an arrow does', () => {
  const at = source.indexOf("event.key !== 'Enter' && event.key !== ' '");

  expect(source.slice(at, at + 400)).toContain('isPlainArrow(event)');
});

/**
 * ⚠️ AND REFUSES A TYPING TARGET AND ANYTHING ELSE ALREADY OPEN, IN ONE LINE.
 * `elsewhereIsOpen()` is `mayMove()`'s own "the schedule popover, a modal, a
 * dropdown or the row menu" answer, reused rather than re-asked — see its
 * docblock for why a row menu counts for Enter as much as for an arrow: its
 * own Enter/Space handling does not stop the key from bubbling.
 */
it('the Enter/Space opener refuses a typing target and anything else already open', () => {
  expect(source).toContain('isTextEntry(event.target) || elsewhereIsOpen()');
});

/** ⚠️ AND THEN ASKS THE ONE QUESTION THAT MATTERS: could this row answer Enter itself? */
it('the Enter/Space opener checks the cursor row, not the event target', () => {
  expect(source).toContain('opensOnEnter(rowFor(cursor), document.activeElement)');
});

/**
 * ⚠️ ONE OPEN, NOT THIRTY — the same guard task-drawer.js's own Enter/Space
 * listener kept, before round 5 deleted it, for the same reason this file's
 * listener keeps it now: `open()` is not idempotent.
 */
it('a held Enter or Space opens once, not on every repeat', () => {
  const at = source.indexOf('opensOnEnter(rowFor(cursor)');
  const body = source.slice(at, at + 900);

  expect(body).toContain('event.preventDefault()');
  expect(body).toContain('event.repeat');
  expect(body).toContain('host.TaskDrawer.open(cursor)');
});

/**
 * ⚠️ AND THE WHOLE PATH REALLY RUNS, which no grep can say. A React row — no
 * `tabindex`, the kind task-drawer.js's own listener could never reach, and
 * after round 5 deleted both it and every Blade row, the only kind left —
 * opens on a bare Enter after an arrow has put the cursor on it, once however
 * long the key is held.
 */
it('Enter on a React row opens it, and a held Enter opens it once', async () => {
  const open = vi.fn();
  const { doc } = await standUpHosts({});

  host.TaskDrawer = { open };

  pressArrow(doc, 'ArrowDown');
  doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith('7');

  doc.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true })
  );

  expect(open, 'a thumb resting on the key is one open, not thirty').toHaveBeenCalledTimes(1);
});

/**
 * ⚠️ AND `mayMove()` KEEPS ANSWERING THE SAME QUESTION IT ALWAYS DID. The
 * schedule-popover-and-friends check moved into `elsewhereIsOpen()` so Enter
 * could ask it too; `mayMove()` itself must still refuse an arrow under the
 * exact same conditions as before the move.
 */
it("mayMove and the Enter opener share one 'elsewhere' answer", () => {
  const at = source.indexOf('function mayMove(event: KeyboardEvent): boolean {');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body).toContain('elsewhereIsOpen()');
});

it('the row menu counts as elsewhere for Enter too, not only for the arrows', () => {
  const at = source.indexOf('function elsewhereIsOpen()');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body).toContain('.tasks-menu');
  expect(body).toContain('tasks-schedule-pop');
});

/**
 * ⚠️ THE DRAWER LOADS TOO, so `window.TaskDrawer` exists before the first
 * Enter — the row cursor's Enter listener and its `follow()` both guard on it
 * and do nothing without it. It reuses `loadDrawer()` wholesale rather than a
 * hand-picked subset of its six modules (twelve before round 6, 2026-09-18
 * dropped `date-field.js`, `section-move.js`, `agenda-now.js`,
 * `schedule-cell.js`, `task-place.js` and `drawer-resize.js`; fourteen before
 * round 5 dropped `task-drawer.js` and `agenda.js` — see `drawer.ts`'s own
 * docblock): `task-drawer.js`'s `open()` used to call into `TasksTimeAmount`,
 * `TasksAssignPick` and `ScheduleCell` while it filled the panel, so a trimmed
 * list threw on the first task with a due date; `open()` is
 * `TaskPanelHost.tsx`'s `openTaskPanel()` now. `drawer.ts` still keeps
 * `TasksTimeAmount` (`./timeAmount`) and `TasksAssignPick` (`./assignPick`)
 * loaded for their own independent reasons, argued there in place;
 * `ScheduleCell` had none once `schedule-cell.js` itself was confirmed dead
 * (round 6) and is not one of the six that remain.
 *
 * ⚠️ AND IT IS ARMED, NOT AWAITED — the assertion that matters. Awaiting it in
 * the loader made every arrival at `/search` fetch all fourteen (six now)
 * modules (`task-drawer.js` alone was 117 kB built, before round 5 deleted
 * it) whether or not the reader ever touched a row, which is the cost the
 * deferred imports exist to avoid. Measured after the change:
 * `window.TaskDrawer` is `undefined` on mount and an object after one
 * ArrowDown.
 */
it('the React path arms the drawer on the first arrow, and does not fetch it on mount', () => {
  expect(loader).toContain("import { loadDrawer } from './drawer'");

  const armed = loader.indexOf('function armTheDrawer()');

  expect(armed, 'the drawer must be armed by its own named function').toBeGreaterThan(-1);

  const body = loader.slice(armed);

  expect(body).toMatch(/addEventListener\(\s*'keydown'/);
  expect(body).toMatch(/ArrowDown/);
  expect(body).toMatch(/ArrowUp/);
  expect(body).toMatch(/loadDrawer\(\)/);
  expect(body, 'one listener for the document, not one per press').toMatch(/once:\s*true/);
  expect(
    body,
    'a Pressable between the key and document would eat a bubble-phase one'
  ).toMatch(/capture:\s*true/);

  // ⚠️ THE NEGATIVE HALF, and it is the whole point: the loader's own promise
  // must NOT await the drawer, or the arming above is decoration over an
  // eager fetch that already happened.
  const chain = loader.slice(loader.indexOf('pending = (async'), loader.indexOf('armTheDrawer();'));

  expect(chain, 'the mount path must not fetch the drawer — only arm it')
    .not.toContain('loadDrawer');
});

// ── the global the notes list still reads ───────────────────────────────────

describe('the namespace `note-cursor.js` asks at use time', () => {
  /**
   * ⚠️ THE LIFT, PINNED FROM THIS SIDE. `resources/js/app/note-cursor.js` is
   * still a classic script and cannot import anything, so it asks
   * `window.TasksRowCursor` for four of its rules while answering a keystroke
   * (`shared()`, `:172`). `web/__tests__/noteCursor.test.ts` proves it gets
   * real answers; this proves the publisher still publishes them, from module
   * scope and past no guard.
   */
  it('publishes the six rules before the DOM guard and the door after it', async () => {
    const doc = document.implementation.createHTMLDocument('namespace');

    await evaluateAgainst(doc);

    const api = host.TasksRowCursor as RowCursorApi;

    for (const rule of [
      'step',
      'isNavigable',
      'isPlainArrow',
      'consumesArrows',
      'isTextEntry',
      'opensOnEnter',
      'putOn'
    ] as const) {
      expect(typeof api[rule], rule + ' must be on window.TasksRowCursor').toBe('function');
    }
  });

  /**
   * ⚠️ AND IT SHARES THE NAMESPACE RATHER THAN REPLACING IT, the way
   * `shortcuts.ts` still does (`task-drawer.js` did too, before round 5
   * deleted it) — which is what lets a module that ran first keep whatever it
   * put there.
   */
  it('assigns onto an object that is already there', async () => {
    const doc = document.implementation.createHTMLDocument('namespace');
    const already = { somebodyElse: true };

    delete host.TasksRowCursor;
    (host as unknown as { TasksRowCursor: unknown }).TasksRowCursor = already;

    vi.stubGlobal('document', doc);
    vi.resetModules();
    await import('../row');

    // Read fresh: `delete` above narrows the property to `undefined` for the
    // rest of this block, and the assignment went through a cast it cannot see.
    const shared = (window as unknown as Host).TasksRowCursor;

    expect(shared).toBe(already);
    expect(typeof shared?.step).toBe('function');
  });
});
