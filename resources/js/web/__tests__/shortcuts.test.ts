/**
 * The guards every shortcut in the product has to pass — `q`, `s`, and the
 * two pure helpers everything else in the product borrows.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-shortcuts.test.mjs`, ASSERTION FOR
 * ASSERTION, MINUS THE STUB. That harness built a fake `document` with a
 * hand-rolled `querySelector` and drove `handlers.keydown({...})` by hand;
 * every assertion below is the same question asked of the real module,
 * imported once, against real elements in jsdom and a real dispatched
 * `KeyboardEvent`. The Tab-held chord path is NOT here — it never was: that
 * is `tests/js/tasks-drawer-chords.test.mjs`'s, because it has to run
 * `task-drawer.js` (still vanilla) alongside this module in the same
 * `new Function` document, which only that Node harness can do.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isPlain, isTyping } from '../shortcuts';

import '../shortcuts';

// ---------------------------------------------------------------------------
// The two pure helpers.

it('a bare letter is a shortcut', () => {
  expect(isPlain({ ctrlKey: false, metaKey: false, altKey: false })).toBe(true);
});

/**
 * ⚠️ Cmd+Q quits the browser on every Mac, and Ctrl+Q on some others. Taking
 * the bare letter and leaving every combination alone is the only version of
 * this that cannot fight the operating system.
 */
it("a combination is the operating system's, not ours", () => {
  expect(isPlain({ ctrlKey: true })).toBe(false);
  expect(isPlain({ metaKey: true })).toBe(false);
  expect(isPlain({ altKey: true })).toBe(false);
});

it('a letter typed into a field is typing', () => {
  expect(isTyping({ tagName: 'INPUT' })).toBe(true);
  expect(isTyping({ tagName: 'TEXTAREA' })).toBe(true);
  expect(isTyping({ tagName: 'SELECT' })).toBe(true);
});

/**
 * ⚠️ The drawer's description is a rich editor and the comment box is another.
 * A letter typed into one would otherwise throw a dialog over the sentence
 * being written.
 */
it('a rich editor is typing too', () => {
  expect(isTyping({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  expect(isTyping({ tagName: 'DIV', isContentEditable: false })).toBe(false);
});

it('a card, a button or nothing at all is not typing', () => {
  expect(isTyping({ tagName: 'BUTTON' })).toBe(false);
  expect(isTyping({ tagName: 'BODY' })).toBe(false);
  expect(isTyping(null)).toBe(false);
  expect(isTyping({})).toBe(false);
});

// ---------------------------------------------------------------------------
// `q` and `s`, against a real document — the guard that swallows both keys
// whenever something already sits over the page.
//
// ⚠️ Work surfaces page 10 stage 2 pulled `#tasks-drawer` off every Inertia
// document; `TaskPanelHost.tsx` answers there with a React portal carrying
// `data-task-panel="split" | "side" | "centre"` instead. `covered()` has to
// count it — additively, beside the selectors it already matched — or `q`/`s`
// reach past the panel exactly where the vanilla drawer used to stop them.

interface QuickAddSeam {
  open?(): void;
}

interface SearchModalSeam {
  open?(): boolean;
}

interface SearchBoxSeam {
  open(): void;
}

function host(): { TasksQuickAdd?: QuickAddSeam; TasksSearchModal?: SearchModalSeam; TasksSearchBox?: SearchBoxSeam } {
  return window as unknown as { TasksQuickAdd?: QuickAddSeam; TasksSearchModal?: SearchModalSeam; TasksSearchBox?: SearchBoxSeam };
}

let opened: string[];

beforeEach(() => {
  opened = [];
  host().TasksQuickAdd = { open: () => opened.push('q') };
  host().TasksSearchModal = { open: () => { opened.push('s'); return true; } };
});

afterEach(() => {
  document.body.innerHTML = '';
  delete host().TasksQuickAdd;
  delete host().TasksSearchModal;
  delete host().TasksSearchBox;
  vi.restoreAllMocks();
});

/** Add an element carrying `data-task-panel="side" | "centre" | "split"`. */
function addPanel(place: 'side' | 'centre' | 'split'): void {
  const panel = document.createElement('div');

  panel.setAttribute('data-task-panel', place);
  document.body.appendChild(panel);
}

/** Add the vanilla drawer, open, with none of UIkit's own machinery running. */
function addOpenVanillaDrawer(): void {
  const drawer = document.createElement('div');

  drawer.className = 'uk-offcanvas uk-open';
  document.body.appendChild(drawer);
}

/**
 * Add a node wearing UIkit's own showing-modal class pair.
 *
 * ⚠️ NOTHING IN THIS PRODUCT IS ONE ANY MORE, WHICH IS WHAT THE TEST BELOW
 * NOW ASSERTS. Kept as a fixture rather than deleted with its assertion,
 * because "the retired arm stays retired" is a fact worth a line.
 */
function addOpenModal(): void {
  const modal = document.createElement('div');

  modal.className = 'uk-modal uk-open';
  document.body.appendChild(modal);
}

/** Add an open right-click row menu — `web/menu/row.ts` and `web/noteMenu.ts` both draw one. */
function addOpenTasksMenu(): void {
  const menu = document.createElement('div');

  menu.className = 'tasks-menu';
  document.body.appendChild(menu);
}

/**
 * Add a React dialog's portalled root — the shape every dialog in the chrome
 * has had since round 4a, wearing `overlayInert.ts`'s `OVERLAY_ATTR` and no
 * UIkit class at all.
 */
function addOpenReactOverlay(): void {
  const overlay = document.createElement('div');

  overlay.setAttribute('data-piju-overlay', '');
  document.body.appendChild(overlay);
}

/** And `ConfirmDialogHost.tsx`'s own mark, which predates that one. */
function addOpenReactConfirm(): void {
  const confirm = document.createElement('div');

  confirm.setAttribute('data-piju-confirm', '');
  document.body.appendChild(confirm);
}

/**
 * A page's own search control: `[data-search-shortcut]`, optionally also
 * `[data-search-box]` — the two shapes `search()` tells apart. A real
 * `<input>`, since the plain branch calls `.focus()`/`.setSelectionRange()`
 * on it exactly as `SearchToolbar.tsx`'s field does.
 */
function addSearchShortcut(options: { box?: boolean; value?: string } = {}): HTMLInputElement {
  const input = document.createElement('input');

  input.type = 'search';
  input.setAttribute('data-search-shortcut', '');

  if (options.box) {
    input.setAttribute('data-search-box', '');
  }

  input.value = options.value ?? '';
  document.body.appendChild(input);

  return input;
}

/**
 * `q` and `s`, pressed with no field focused — `event.target` is `document`
 * itself, which `isTyping()` reads as "not typing" exactly as `BODY` did in
 * the old stub.
 */
function press(key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

  document.dispatchEvent(event);

  return event.defaultPrevented;
}

/**
 * ⚠️ THE BUG THIS BATCH WAS BUILT TO FIX: with only `[data-task-panel]` on the
 * document, `q` used to reach `TasksQuickAdd.open()` — throwing a second,
 * inert-blocked box over a panel the reader could neither type into nor
 * dismiss, because the panel marks the rest of the document `inert` while it
 * is up. Neither key may reach anything while an OVERLAID panel — `side` or
 * `centre` — is up.
 */
it('with the React task panel in side, q and s are swallowed', () => {
  addPanel('side');

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

it('with the React task panel in centre, q and s are swallowed too', () => {
  addPanel('centre');

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

/**
 * ⚠️ THE NEW BEHAVIOUR. A docked panel is not covering the page — the list
 * beside it is live, and the reader's next act is usually a click in it — so
 * `q` and `s` must keep working, exactly as they do beside a docked vanilla
 * drawer (`.is-split-open`'s own deliberate absence from this function's other
 * selector list).
 */
it('with the React task panel docked (split), q and s still work', () => {
  addPanel('split');

  expect(press('q')).toBe(true);
  expect(press('s')).toBe(true);
  expect(opened).toEqual(['q', 's']);
});

it('with neither the panel nor a UIkit overlay open, q and s still work', () => {
  expect(press('q')).toBe(true);
  expect(press('s')).toBe(true);
  expect(opened).toEqual(['q', 's']);
});

/**
 * ⚠️ UNCHANGED, AND THAT IS THE POINT. With no panel rendered at all, this
 * document never answers `[data-task-panel]` at all — the vanilla drawer's
 * own `.uk-offcanvas.uk-open` match is what swallows the keys, same as before
 * this batch touched the function.
 */
it('with the vanilla drawer open and no React panel, the answer is unchanged', () => {
  addOpenVanillaDrawer();

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

/**
 * ⚠️ ROUND 5 — INVERTED, NOT DELETED. This used to read "with a UIkit modal
 * open, q and s are swallowed", `covered()`'s first arm asked of
 * `.uk-modal.uk-open`. That arm is retired from
 * `web/chrome/overlayInert.ts`'s `DIALOG_OVER_PAGE`, so a bare UIkit class
 * pair no longer covers anything — and that is safe for exactly one reason,
 * which is worth stating where somebody will read it: there is no showing
 * UIkit modal left in this product. `#tasks-merge-modal` is the last node
 * carrying the attribute (`resources/views/app/partials/task-dialogs.blade.php`,
 * included by `inertia.blade.php`, deleted in phase 2 of this round), and it
 * is never SHOWN because `task-drawer.js`'s `if (!drawer) return` fires on
 * every document this product serves — so it never wears `.uk-open`.
 *
 * ⚠️ AND THE DIALOG THAT MADE THIS DANGEROUS IS THE BUG REPORT ONE.
 * `web/bug-report/BugReportHost.tsx` is mounted on EVERY React page and its
 * root wears `class="uk-modal … uk-open"` — so until it was given
 * `OVERLAY_ATTR` this test's fixture was a faithful stand-in for something
 * live, and retiring the arm would have put `q` straight back through an open
 * bug report form. `web/bug-report/__tests__/overlayFences.test.tsx` asks
 * `covered()` the same question against the real host, and fails the moment
 * the mark comes off it.
 */
it('a bare UIkit modal no longer covers the page — the retired arm stays retired', () => {
  addOpenModal();

  expect(press('q')).toBe(true);
  expect(press('s')).toBe(true);
  expect(opened).toEqual(['q', 's']);
});

/**
 * ⚠️ F1 — THE FAILURE THIS TEST EXISTS TO CATCH. Right-click a task row, the
 * row menu opens (`.tasks-menu`, drawn by `web/menu/row.ts` — 7 sites — and
 * `web/noteMenu.ts:619,881`), and `q` must not throw quick add over it: the
 * file's own docblock at `:41-42` states exactly this. Before this test,
 * `.tasks-menu` could be deleted from `covered()`'s selector with nothing
 * here noticing.
 */
it('with a right-click row menu open (.tasks-menu), q and s are swallowed', () => {
  addOpenTasksMenu();

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

/**
 * ⚠️ ROUND 4b-i, AND THE SAME SENTENCE AS THE PANEL'S ABOVE. A React dialog
 * sweeps every `<body>` child `inert` except its own root, and
 * `#tasks-quick-add` is one of those children — so `q` over an open confirm,
 * prompt, delete, block-repeat, event, settings, plan, folder-share or
 * quick-search window threw a box the reader could neither type into nor
 * dismiss, and `s` opened the search over itself. `.uk-modal.uk-open` was the
 * whole test only while every dialog in the product was UIkit's; none of them
 * is any more, so this fence had been standing open on every one.
 */
it('with a React dialog open (data-piju-overlay), q and s are swallowed', () => {
  addOpenReactOverlay();

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

it("with ConfirmDialogHost's own portalled node open, q and s are swallowed too", () => {
  addOpenReactConfirm();

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

/**
 * ⚠️ AND A DIALOG OVER A DOCKED PANEL SWALLOWS THEM, WHICH THE CARVE-OUT
 * THREE TESTS ABOVE MUST NOT EAT. `split` says the list beside the panel is
 * live; it says nothing about a window drawn over both.
 */
it('with a React dialog over a docked panel, q and s are swallowed after all', () => {
  addPanel('split');
  addOpenReactOverlay();

  expect(press('q')).toBe(false);
  expect(press('s')).toBe(false);
  expect(opened).toEqual([]);
});

// ---------------------------------------------------------------------------
// `s` and the page's own search box — F2. `pageSearch()`, the
// `[data-search-box]` branch, `focus()`, the caret move and its `catch` had
// no assertion anywhere before this. All three seams below are LIVE REACT:
// `data-search-shortcut` from `SearchToolbar.tsx:178` and
// `MineSearchBox.tsx:311`, `data-search-box` from `MineSearchBox.tsx:310`,
// and `window.TasksSearchBox`, published from React at `MineSearchBox.tsx:293`
// and deleted on unmount at `:296`.

/**
 * ⚠️ M3's FAILURE: `[data-search-shortcut]` alone (no `data-search-box`) is
 * `SearchToolbar.tsx`'s shape — the search page's own field. `s` must reach
 * this box via `window.TasksSearchBox`, never the global modal, or a space's
 * toolbar box opens the app-wide dialog over itself — "asks the same
 * question twice", the docblock's own words at `:44-50`.
 */
it('s reaches the page box through window.TasksSearchBox when data-search-box is set, not the global modal', () => {
  addSearchShortcut({ box: true });

  const boxOpened: string[] = [];

  host().TasksSearchBox = { open: () => { boxOpened.push('box'); } };

  expect(press('s')).toBe(true);
  expect(boxOpened).toEqual(['box']);
  // The global modal must not ALSO open — the "asks the same question twice" bug.
  expect(opened).toEqual([]);
});

/**
 * ⚠️ THE PUBLISHER UNMOUNTS AND DELETES THE SEAM (`MineSearchBox.tsx:296`).
 * A page can carry `[data-search-box]` with nobody currently listening; the
 * branch has to no-op rather than throw on a missing `window.TasksSearchBox`.
 */
it('s over a data-search-box page with no window.TasksSearchBox published does not throw', () => {
  addSearchShortcut({ box: true });

  expect(() => press('s')).not.toThrow();
  expect(opened).toEqual([]);
});

/**
 * ⚠️ M4's FAILURE: a plain `[data-search-shortcut]` field (no
 * `data-search-box`) is `SearchToolbar.tsx`'s own shape — an ordinary input
 * that only wants the caret. `s` must focus it, caret at the END, not a
 * selection — "the commonest reason to reach for a search that is already on
 * is to add a word to it", the function's own comment.
 */
it('a plain data-search-shortcut field is focused with the caret at the end', () => {
  const input = addSearchShortcut({ value: 'report' });

  expect(press('s')).toBe(true);
  expect(document.activeElement).toBe(input);
  expect(input.selectionStart).toBe(input.value.length);
  expect(input.selectionEnd).toBe(input.value.length);
});

/**
 * ⚠️ M4's OTHER FAILURE: a `type=search` input refuses `setSelectionRange` in
 * some browsers — the function's own comment above the `try/catch`. Losing
 * that guard does not fail loudly in most browsers, which is exactly why
 * M4 survived nine mutations unseen; this stubs the throw directly so the
 * guard is exercised regardless of what the test's own browser supports.
 */
it('a setSelectionRange that throws still leaves focus on the field, and nothing propagates', () => {
  const input = addSearchShortcut({ value: 'x' });

  input.setSelectionRange = () => {
    throw new Error('type=search refuses this in some browsers');
  };

  expect(() => press('s')).not.toThrow();
  expect(document.activeElement).toBe(input);
});

// ---------------------------------------------------------------------------
// `covered()`/`chordHeld()` — published for the calendar-scroll plan's own
// keyboard hook (decision F), so it asks this file's questions rather than
// keeping a second copy. Both were locals of this installer before; these
// tests are the same fixtures as `covered()`'s own tests above, asked of the
// PUBLISHED function instead of through `q`/`s`.

function coveredSeam(): () => boolean {
  const fn = host2().TasksShortcuts?.covered;

  if (fn === undefined) {
    throw new Error('window.TasksShortcuts.covered was not published');
  }

  return fn;
}

function host2(): { TasksShortcuts?: { covered?(): boolean; chordHeld?(): boolean } } {
  return window as unknown as { TasksShortcuts?: { covered?(): boolean; chordHeld?(): boolean } };
}

it('covered() is false with nothing over the page', () => {
  expect(coveredSeam()()).toBe(false);
});

it('covered() is true with a right-click row menu open, the same fixture as q/s', () => {
  addOpenTasksMenu();

  expect(coveredSeam()()).toBe(true);
});

it('covered() is true with an OVERLAID task panel (side), false for a DOCKED one (split)', () => {
  addPanel('side');
  expect(coveredSeam()()).toBe(true);

  document.body.innerHTML = '';
  addPanel('split');
  expect(coveredSeam()()).toBe(false);
});

it('chordHeld() tracks Tab down/up, and blur clears it', () => {
  const chordHeld = host2().TasksShortcuts?.chordHeld;

  if (chordHeld === undefined) {
    throw new Error('window.TasksShortcuts.chordHeld was not published');
  }

  expect(chordHeld()).toBe(false);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(chordHeld()).toBe(true);

  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
  expect(chordHeld()).toBe(false);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(chordHeld()).toBe(true);
  window.dispatchEvent(new Event('blur'));
  expect(chordHeld()).toBe(false);
});

// ---------------------------------------------------------------------------
// window.TasksShortcuts — new: the old harness could only ever see its own
// build, run against its own stub.

describe('window.TasksShortcuts', () => {
  it('is published whole, from module scope, merged rather than replaced', () => {
    const seam = (
      window as unknown as {
        TasksShortcuts: { isTyping: typeof isTyping; isPlain: typeof isPlain; chordMap: Record<string, () => void> };
      }
    ).TasksShortcuts;

    expect(seam).toBeTypeOf('object');
    expect(seam.isTyping).toBe(isTyping);
    expect(seam.isPlain).toBe(isPlain);
    expect(seam.chordMap).toBeTypeOf('object');
  });
});

// ---------------------------------------------------------------------------
// ⌘K / Ctrl+K — the palette.

function pressK(init: KeyboardEventInit = { metaKey: true }, target: EventTarget = document): boolean {
  const event = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...init });

  target.dispatchEvent(event);

  return event.defaultPrevented;
}

it('⌘K and Ctrl+K open the search overlay, even over a page that has its own search field', () => {
  addSearchShortcut();

  expect(pressK({ metaKey: true })).toBe(true);
  expect(pressK({ ctrlKey: true })).toBe(true);
  expect(opened).toEqual(['s', 's']);
});

it('⌘K is left alone in a field, in a rich editor, over a dialog, and with another modifier', () => {
  const input = document.createElement('input');
  const editor = document.createElement('div');

  editor.setAttribute('contenteditable', 'true');
  Object.defineProperty(editor, 'isContentEditable', { value: true });
  document.body.append(input, editor);

  expect(pressK({ metaKey: true }, input)).toBe(false);
  expect(pressK({ metaKey: true }, editor)).toBe(false);
  expect(pressK({ metaKey: true, shiftKey: true })).toBe(false);
  expect(pressK({ metaKey: true, altKey: true })).toBe(false);
  addOpenReactOverlay();
  expect(pressK({ metaKey: true })).toBe(false);
  expect(opened).toEqual([]);
});

it('⌘K is not swallowed when the overlay is not on the page to open', () => {
  host().TasksSearchModal = { open: () => false };

  expect(pressK({ metaKey: true })).toBe(false);
});
