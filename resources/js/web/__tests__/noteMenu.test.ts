/**
 * What you can do to a note, from the row it is drawn on.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-note-menu.test.mjs`, ASSERTION FOR ASSERTION,
 * and that file is gone. It executed `resources/js/app/note-menu.js` with
 * `new Function("window", "document", source)` against a hand-made window whose
 * `document.body` was `null` — which is how it reached the pure helpers without
 * ever letting the file bind a listener, and also why two thirds of its
 * questions had to be asked of the SOURCE TEXT with a regex: `build()` needs a
 * live row and a live document, and that harness had neither.
 *
 * Node cannot import TypeScript and there is no IIFE left to hand a window to,
 * so the mechanism is different here: jsdom is the document, the menu is built
 * by the module's own delegated listeners, and every question the old file
 * asked of a regex is asked of the PANEL instead — what it contains, in what
 * order, for which row. The four that are about an ABSENCE (a selector this
 * file must not carry, a URL it must not build) stay source assertions, because
 * an absence is the one thing a rendered panel cannot show.
 *
 * ⚠️ AND SEVERAL THE OLD HARNESS COULD NOT ASK. A label toggle posts the whole
 * set read off the row and repaints from the answer; a second press inside that
 * round trip is swallowed and leaves the panel open; a right-click within
 * `TOUCH_QUIET` of a touch draws nothing at all; and the roster the global
 * publishes is checked against the names its callers are entitled to find.
 *
 * ⚠️ TWO HAND-WRITTEN STUBS, AND BOTH PIN A CONTRACT — say so out loud, because
 * a stub is a copy of an interface that cannot fail when the real one changes.
 * `window.TasksNotePostIt` (`tooNarrow`, `beingEdited`, `show`) and
 * `window.TasksFloat` (`place`) are stubbed here rather than typechecked
 * against this file. ⚠️ AND THE REASON THE FIRST ONE IS HAS LAPSED:
 * `note-postit.js` was vanilla and outside this TypeScript program, which is
 * no longer true — `web/notePostIt/index.ts` exports `NotePostItApi`, so the
 * three members below could be held to it by `tsc` with a type-only import
 * and no side effects. That is a change to this file rather than to the port
 * that made it possible, and it is deliberately not made in the same commit.
 * `float.ts` is TypeScript too but this file reads it off `window` anyway —
 * see `web/float.ts`'s own docblock for why. `resources/js/web/__tests__/float.test.ts`
 * reads THIS module as text for the `TasksFloat.place` call, which is the only
 * thing that would notice that half renamed. `window.TasksLiveSave` is NOT
 * stubbed — `../liveSave` is imported and publishes the real thing, so the one
 * seam that could be stubbed most cheaply is the one that is real.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import noteMenuSource from '../noteMenu.ts?raw';

// ⚠️ THE REAL `window.TasksLiveSave`, NOT A STUB. `post()` reads `readAnswer`
// off the global, and the whole point of that arrangement is that the two
// modules share one reader; a stub here would assert against a second copy.
import '../liveSave';

import { TOUCH_QUIET, act, fromTouch, open, repaint, wornBy } from '../noteMenu';

import '../noteMenu';

// ---------------------------------------------------------------------------
// The harness.

/**
 * `window.TasksNotePostIt`, as this file stubs it.
 *
 * ⚠️ THE SIGNATURES ARE WRITTEN OUT, not left to `vi.fn()`'s bare overload:
 * a stub whose members are `Procedure` satisfies nothing and would let a
 * renamed argument through. They are three of `web/notePostIt/index.ts`'s
 * nine, copied, and this file's docblock says what that costs.
 */
function stubPostIt() {
  return {
    tooNarrow: vi.fn((): boolean => false),
    beingEdited: vi.fn((_id: number): boolean => false),
    show: vi.fn((_id: number): void => {})
  };
}

/** `window.TasksNotesPane`, as this file stubs it — `web/screens/App/Notes.tsx`'s own door. */
function stubPane() {
  return {
    closeThenOpenPostIt: vi.fn((_id: number): void => {})
  };
}

let postIt: ReturnType<typeof stubPostIt>;
let pane: ReturnType<typeof stubPane>;

/**
 * A note row as the notes tab draws one, with whatever this test narrows it to.
 *
 * The `<li>` carries the identity and the tokens, the `<a>` is the row itself,
 * the `<span role="button">` is the ⋯ — the shape every one of the four callers
 * draws, and the reason the menu binds by attribute rather than by class.
 */
function drawRow(options: {
  id?: number;
  offers?: string | null;
  opens?: string | null;
  pinned?: string | null;
  shelf?: string | null;
  wearing?: number[];
  dots?: boolean;
} = {}): HTMLElement {
  const id = options.id ?? 12;
  const row = document.createElement('li');

  row.setAttribute('data-note-row', String(id));

  if (options.offers !== undefined && options.offers !== null) row.setAttribute('data-note-offers', options.offers);
  if (options.opens !== undefined && options.opens !== null) row.setAttribute('data-note-open', options.opens);
  if (options.pinned !== undefined && options.pinned !== null) row.setAttribute('data-pinned', options.pinned);
  if (options.shelf !== undefined && options.shelf !== null) row.setAttribute('data-note-shelf', options.shelf);

  const strip = document.createElement('div');

  strip.setAttribute('data-note-labels', '');

  for (const worn of options.wearing ?? []) {
    const chip = document.createElement('span');

    chip.className = 'tasks-note-label';
    chip.setAttribute('data-label-id', String(worn));
    strip.appendChild(chip);
  }

  row.appendChild(strip);

  if (options.dots !== false) {
    const dots = document.createElement('span');

    dots.setAttribute('data-note-menu-open', '');
    dots.setAttribute('role', 'button');
    dots.setAttribute('tabindex', '0');
    row.appendChild(dots);
  }

  document.body.appendChild(row);

  return row;
}

/** The panel that is on screen, or `null`. */
function menu(): HTMLElement | null {
  return document.querySelector('.tasks-note-menu:not(.is-submenu)');
}

/** The flyout that is on screen, or `null`. */
function submenu(): HTMLElement | null {
  return document.querySelector('.tasks-note-menu.is-submenu');
}

/** What one panel says, row by row, in the order it says it. */
function rowsOf(box: HTMLElement | null): string[] {
  if (box === null) return [];

  return Array.from(box.querySelectorAll('.tasks-menu-item, .tasks-menu-head, .tasks-menu-empty, .tasks-menu-separator'))
    .map((node) => (node.classList.contains('tasks-menu-separator') ? '──' : (node.textContent ?? '')));
}

/** Press one row of the panel by the words on it. */
function press(box: HTMLElement | null, label: string): void {
  const found = Array.from(box?.querySelectorAll<HTMLButtonElement>('.tasks-menu-item') ?? [])
    .find((item) => item.textContent === label);

  expect(found, `no menu row reading "${label}" — the panel says ${JSON.stringify(rowsOf(box))}`).toBeDefined();
  found?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/**
 * Let a whole write settle — the fetch, `readAnswer`'s parse, the `finally` and
 * the caller's own `.then`.
 *
 * ⚠️ A MACROTASK, NOT A COUNTED RUN OF `await Promise.resolve()`. That chain is
 * six microtasks deep and the count is the kind of thing a refactor changes
 * silently; one turn of the event loop drains all of them however many there
 * are.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => { realTimeout(resolve, 0); });
}

const realTimeout = globalThis.setTimeout;
const realNow = Date.now;

/**
 * One clock for the whole file, and it moves between tests.
 *
 * ⚠️ `lastTouch` IS MODULE STATE THAT OUTLIVES A TEST. A `touchstart`
 * dispatched in one test would suppress the right-click in the next — which is
 * exactly the behaviour this module exists to produce, so it is not a thing to
 * work around with a sleep. Each test simply begins well past `TOUCH_QUIET`
 * after the one before it.
 */
let clock = 1_000_000;

beforeEach(() => {
  clock += TOUCH_QUIET * 2;
  Date.now = (): number => clock;

  postIt = stubPostIt();
  pane = stubPane();

  window.TasksNotePostIt = postIt;
  window.TasksNotesPane = pane;
  window.TASKS_NOTE_LABELS = [];
  window.TASKS_NOTE_FOLDERS = [];
  window.TASKS_NOTE_LABEL_FILTER = undefined;
});

afterEach(() => {
  // ⚠️ THE MODULE'S OWN WAY OUT, NOT `innerHTML = ''`. Every listener is on
  // `document` and lives for the whole file; a panel torn off the DOM behind
  // the module's back would leave it thinking one is still open, and the next
  // test's first press would be read as "close the one that is up".
  document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  document.body.innerHTML = '';
  delete window.TasksNotePostIt;
  delete window.TasksNotesPane;
  delete window.TasksFlash;
  delete window.TasksFloat;
  vi.unstubAllGlobals();
  Date.now = realNow;
});

// ---------------------------------------------------------------------------
// The touch guard.

// ⚠️ THE LONG PRESS IS A DRAG, NOT A MENU. `web/drag/helpers.ts` serves a 300ms
// hold as picking the row up to move it, and browsers fire `contextmenu` for
// that same press — opening a menu on top of a row the reader is already
// carrying is the one outcome neither gesture wants.
it('a contextmenu just after a touch is that touch, and is not a menu', () => {
  expect(TOUCH_QUIET).toBeGreaterThan(300);
});

// ⚠️ AND THE OLD HARNESS COULD ONLY ASK THE NUMBER. `document.body` was `null`
// there, so nothing was ever bound and the rule itself went untested.
it('a real touch suppresses the right-click that follows it, and time lets it back', () => {
  const row = drawRow();

  document.dispatchEvent(new Event('touchstart'));
  expect(fromTouch()).toBe(true);

  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(menu()).toBeNull();

  clock += TOUCH_QUIET + 1;
  expect(fromTouch()).toBe(false);

  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(menu()).not.toBeNull();
});

// ⚠️ ONLY WHERE THE DOTS ARE DRAWN. They are the markup's own record of "this
// reader may write", so a row without them is a row whose menu would offer
// things the server refuses.
it('a row with no ⋯ has no right-click menu either', () => {
  const row = drawRow({ dots: false });

  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  expect(menu()).toBeNull();
});

// ---------------------------------------------------------------------------
// What a row wears.

it('the labels a row wears are read off the row, not remembered', () => {
  expect(wornBy(drawRow({ wearing: [3, 7] }))).toEqual([3, 7]);
  expect(wornBy(drawRow({ wearing: [], id: 13 }))).toEqual([]);
});

// A row drawn before this feature existed has no strip at all; asking it what
// it wears must be "nothing", never a crash in the middle of building a menu.
it('a row with no label strip wears nothing', () => {
  const bare = document.createElement('li');

  expect(wornBy(bare)).toEqual([]);
});

// ⚠️ JUNK IS NOT A LABEL. The chips are markup, and markup is the one input
// this file cannot validate at the source.
it('a chip with an unreadable id is dropped rather than counted', () => {
  const row = document.createElement('li');
  const strip = document.createElement('div');

  strip.setAttribute('data-note-labels', '');

  for (const value of ['4', '', 'not-a-number', '0', '-2']) {
    const chip = document.createElement('span');

    chip.setAttribute('data-label-id', value);
    strip.appendChild(chip);
  }

  row.appendChild(strip);

  expect(wornBy(row)).toEqual([4]);
});

// ---------------------------------------------------------------------------
// Repainting.

/** A row plus the pane's second copy of its strip, as a read note is drawn. */
function drawPane(id: number): HTMLElement {
  const pane = document.createElement('div');

  pane.setAttribute('data-note-labels-for', String(id));
  pane.textContent = 'was';
  document.body.appendChild(pane);

  return pane;
}

// The strip is repainted from what the SERVER says the note wears — a label
// dropped for belonging to another board must not survive on screen.
it('repainting draws exactly what the answer carried', () => {
  const row = drawRow({ wearing: [1] });

  repaint(row, [
    { id: 4, name: 'urgent', color: '#c1554a' },
    { id: 9, name: 'kitchen', color: null }
  ]);

  const chips = Array.from(row.querySelectorAll<HTMLElement>('[data-label-id]'));

  expect(chips.map((chip) => chip.textContent)).toEqual(['urgent', 'kitchen']);
  expect(chips.map((chip) => chip.getAttribute('data-label-id'))).toEqual(['4', '9']);
  // A label nobody coloured gets no custom property, so the CSS fallback shows.
  expect(chips[0].style.getPropertyValue('--label-color')).toBe('#c1554a');
  expect(chips[1].style.getPropertyValue('--label-color')).toBe('');
});

// ⚠️ A REPAINT WITH NOTHING IN IT IS A NOTE WEARING NOTHING, which is a thing
// somebody means — the menu's last untick has to be able to empty the strip.
it('repainting with an empty set empties the strip', () => {
  const row = drawRow({ wearing: [4] });

  repaint(row, []);

  expect(row.querySelector('[data-note-labels]')?.textContent).toBe('');
  expect(row.querySelectorAll('[data-label-id]')).toHaveLength(0);
});

it('repainting a row with no strip is a no-op, not a crash', () => {
  const bare = document.createElement('li');

  expect(() => { repaint(bare, [{ id: 1, name: 'x', color: null }]); }).not.toThrow();
});

// ⚠️ A NOTE BEING READ IS DRAWN TWICE — once as a row in the list and once in
// the pane's meta line. Painting only the row left the open note showing the
// labels it had a moment ago while the row beside it showed the truth. Found by
// driving the page, which is why it is pinned here.
it("labelling the open note repaints the pane's strip as well as the row's", () => {
  const row = drawRow({ id: 43 });
  const pane = drawPane(43);

  repaint(row, [{ id: 4, name: 'urgent', color: null }]);

  expect(Array.from(row.querySelectorAll('[data-label-id]')).map((chip) => chip.textContent)).toEqual(['urgent']);
  expect(Array.from(pane.querySelectorAll('[data-label-id]')).map((chip) => chip.textContent)).toEqual(['urgent']);
});

// And a row whose note is NOT the one open must not go looking for a pane strip
// that belongs to a different note.
it('a row with no note id never reaches for a pane strip', () => {
  const pane = drawPane(43);
  const bare = document.createElement('li');

  repaint(bare, [{ id: 4, name: 'urgent', color: null }]);

  expect(pane.textContent).toBe('was');
});

// ---------------------------------------------------------------------------
// What a row is offered, which is not always all four sections.

/** The panel for one row, opened the way the ⋯ opens it. */
function openFor(row: HTMLElement): HTMLElement | null {
  row.querySelector<HTMLElement>('[data-note-menu-open]')?.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true })
  );

  return menu();
}

// ⚠️ SILENCE MEANS EVERYTHING, and that is what keeps the notes tab exactly as
// it was: only a row that declares `data-note-offers` is narrowed by it, and
// only Home and the search screens do.
it('a row that declares nothing is narrowed by nothing', () => {
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }];
  window.TASKS_NOTE_FOLDERS = [{ id: 2, name: 'Recipes' }];

  expect(rowsOf(openFor(drawRow({ opens: '/notes/12/open' })))).toEqual([
    'note_open',
    'open_in_new_tab',
    'copy_note_link',
    'note_postit',
    'note_labels',
    'urgent',
    '──',
    'note_move_to',
    'note_pin',
    'note_duplicate',
    'note_move_to_space',
    'note_to_task',
    'note_delete'
  ]);
});

// ⚠️ TWO OF THE FOUR SECTIONS READ ONE BOARD'S VOCABULARY, and Home is not a
// board: `window.TASKS_NOTE_LABELS` and `window.TASKS_NOTE_FOLDERS` are empty
// there, so labels would say "this board has no labels yet" about no board in
// particular and "Move to" would offer Unfiled and nothing else.
it('every section that can be wrong off its own board is gated', () => {
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }];
  window.TASKS_NOTE_FOLDERS = [{ id: 2, name: 'Recipes' }];

  // Home's own declaration, verbatim.
  expect(rowsOf(openFor(drawRow({ offers: 'pin postit' })))).toEqual(['note_postit', 'note_pin']);

  // And an empty declaration is a row saying none of them apply.
  expect(rowsOf(openFor(drawRow({ offers: '', id: 13 })))).toEqual([]);
});

// ⚠️ `~=`'s OWN WORD MATCH, DONE BY HAND — "pin delete" answers to either, and
// a token must not match inside a longer one.
it('a token is a whole word, so "pin" does not answer for "postit"', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin' })))).toEqual(['note_pin']);
  expect(rowsOf(openFor(drawRow({ offers: 'delete', id: 13 })))).toEqual(['note_delete']);
});

// ⚠️ AND THE SEPARATOR GOES WITH THE SECTION IT INTRODUCES. Left outside the
// gate it would draw a rule above nothing on a card that offers two rows.
it('the move-to separator belongs to move-to', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin delete' })))).toEqual(['note_pin', 'note_delete']);
  expect(rowsOf(openFor(drawRow({ offers: 'move pin', id: 13 })))).toEqual(['──', 'note_move_to', 'note_pin']);
});

// The desktop row menu's "Select": only where the Notes screen publishes the door, only on a row it could bin.
it('select enters bulk select through the pane, on a deletable row only', () => {
  const select = vi.fn((_id: number): void => {});

  window.TasksNotesPane = { ...pane, select };
  expect(rowsOf(openFor(drawRow({ offers: 'pin', id: 13 })))).toEqual(['note_pin']);
  press(openFor(drawRow({ offers: 'pin delete', id: 14 })), 'bulk_select_short');
  expect(select).toHaveBeenCalledWith(14);
  expect(menu()).toBeNull();
});

// ⚠️ "Open as post-it" IS THE OPPOSITE GATE TO "Open note", and both are drawn
// where a PRESS does not already do the same thing.
it('open-as-post-it is gated, and never offered where it could do nothing', () => {
  // ⚠️ THE SAME QUESTION THE PRESS ASKS ITSELF. web/notePostIt stands down on a
  // window too narrow to float a panel over anything, so a menu that offered
  // the act there would be a row that does nothing.
  postIt.tooNarrow.mockReturnValue(true);
  expect(rowsOf(openFor(drawRow({ offers: 'postit' })))).toEqual([]);

  // ⚠️ EXCEPT FOR THE ROW THE PANE IS ALREADY EDITING, WHICH IS OFFERED TOO —
  // owner decision 2026-09-25. Pressing it must close that pane (flushed)
  // before opening the post-it, so `window.TasksNotesPane` — published only
  // while the pane is on screen — is asked instead of `postIt.show` directly.
  postIt.tooNarrow.mockReturnValue(false);
  postIt.beingEdited.mockReturnValue(true);
  press(openFor(drawRow({ offers: 'postit', id: 13 })), 'note_postit');
  expect(postIt.beingEdited).toHaveBeenCalledWith(13);
  expect(pane.closeThenOpenPostIt).toHaveBeenCalledWith(13);
  expect(postIt.show).not.toHaveBeenCalled();

  // ⚠️ AND STILL REFUSED WHERE THAT DOOR IS ABSENT — the note is being
  // edited by some surface this module has no way to close.
  delete window.TasksNotesPane;
  expect(rowsOf(openFor(drawRow({ offers: 'postit', id: 15 })))).toEqual([]);
  window.TasksNotesPane = pane;

  // And with a window wide enough and no pane editing it, the row is there and
  // hands the id straight to the module that owns post-its.
  postIt.beingEdited.mockReturnValue(false);
  press(openFor(drawRow({ offers: 'postit', id: 14 })), 'note_postit');
  expect(postIt.show).toHaveBeenCalledWith(14);
});

// ⚠️ AND THE MENU IS NOT OFFERED AT ALL WHERE THE MODULE IS ABSENT. The
// question is asked of the object, so a page that never loaded web/notePostIt
// draws no row rather than a row that throws.
it('no post-it module means no post-it row', () => {
  delete window.TasksNotePostIt;

  expect(rowsOf(openFor(drawRow({ offers: 'postit' })))).toEqual([]);
});

// ⚠️ "Open" IS GATED ON A URL, NOT ON A TOKEN, and that is not an
// inconsistency: on the notes tab a click already opens the note, so the row
// would be a second way to do what pressing the row does.
it('open is drawn only where the row says where the note lives', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin' })))).toEqual(['note_pin']);
  expect(rowsOf(openFor(drawRow({ offers: 'pin', opens: '/notes/12/open', id: 13 })))).toEqual(['note_open', 'open_in_new_tab', 'copy_note_link', 'note_pin']);

  // And it goes to the server's URL rather than one built here — an ABSENCE,
  // which is the one thing a drawn panel cannot show.
  expect(noteMenuSource).toMatch(/window\.location\.href = goes;/);
  expect(noteMenuSource).not.toMatch(/'\/notes\/' \+ id \+ '\/open'/);
});

// ⚠️ THE ROW MAY SAY SO ITSELF, and where it does the attribute wins. Whether a
// note is pinned was read off a thumbtack CLASS drawn inside the heading, and a
// React row has no class at all — so every note on /search answered "not
// pinned": the menu offered "Pin to the top" over a note already pinned.
it('the pin row reads data-pinned first and the thumbtack only where it is absent', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin', pinned: '1' })))).toEqual(['note_unpin']);
  expect(rowsOf(openFor(drawRow({ offers: 'pin', pinned: '0', id: 13 })))).toEqual(['note_pin']);

  // Blade's rows carry no `data-pinned` yet, and `null` still means "ask the
  // thumbtack", so none of them changes.
  const blade = drawRow({ offers: 'pin', id: 14 });
  const thumbtack = document.createElement('i');

  thumbtack.className = 'tasks-notes-row-pin';
  blade.appendChild(thumbtack);

  expect(rowsOf(openFor(blade))).toEqual(['note_unpin']);
});

// ---------------------------------------------------------------------------
// The flyout.

// ⚠️ UNFILED IS A SHELF LIKE THE OTHERS. It is where most notes are, and a
// "move to" that could not move one BACK would be a one-way trip.
it('the shelves open BESIDE the menu, with Unfiled among them and the current one ticked', () => {
  window.TASKS_NOTE_FOLDERS = [{ id: 2, name: 'Recipes' }, { id: 5, name: 'Bills' }];

  const box = openFor(drawRow({ offers: 'move', shelf: '2' }));

  press(box, 'note_move_to');

  expect(rowsOf(submenu())).toEqual(['notes_unfiled', 'Recipes', 'Bills']);
  // The panel it came from is still up: a chevron promises a panel BESIDE it.
  expect(menu()).not.toBeNull();
  expect(submenu()?.querySelectorAll('.tasks-menu-mark')).toHaveLength(1);
  expect(submenu()?.querySelector('.tasks-menu-item.is-open')).toBeNull();
});

it('a nested shelf is indented by its depth (D4)', () => {
  window.TASKS_NOTE_FOLDERS = [{ id: 2, name: 'Recipes', depth: 0 }, { id: 5, name: 'Cakes', depth: 1 }, { id: 6, name: 'Vegan', depth: 2 }];

  press(openFor(drawRow({ offers: 'move', shelf: '2' })), 'note_move_to');

  expect(rowsOf(submenu())).toEqual(['notes_unfiled', 'Recipes', '\u00a0\u00a0\u00a0Cakes', '\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0Vegan']);
});

// ---------------------------------------------------------------------------
// Writing.

/** A `fetch` that answers every call with one envelope. */
function answering(body: unknown): ReturnType<typeof vi.fn> {
  const stub = vi.fn(() => Promise.resolve({ json: () => Promise.resolve(body) } as unknown as Response));

  vi.stubGlobal('fetch', stub);

  return stub;
}

// ⚠️ THE WHOLE SET, READ OFF THE ROW. A toggle posts what the note will wear,
// not a delta — and the strip is rewritten from what the server says it wears
// rather than from what was picked.
it('a label toggle posts the whole set and repaints from the answer', async () => {
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }, { id: 9, name: 'kitchen', color: null }];

  const stub = answering({ success: true, labels: [{ id: 4, name: 'urgent', color: '#c1554a' }, { id: 9, name: 'kitchen', color: null }] });
  const row = drawRow({ offers: 'labels', wearing: [4] });
  const box = openFor(row);

  // The one it already wears is ticked; the one it does not is not.
  expect(box?.querySelectorAll('.tasks-menu-mark')).toHaveLength(1);

  press(box, 'kitchen');
  await settle();

  expect(stub).toHaveBeenCalledTimes(1);
  expect(stub.mock.calls[0][0]).toBe('/notes/12/labels');
  expect(JSON.parse(String((stub.mock.calls[0][1] as RequestInit).body))).toEqual({ label_ids: [4, 9] });

  expect(Array.from(row.querySelectorAll('[data-label-id]')).map((chip) => chip.textContent)).toEqual(['urgent', 'kitchen']);
  // A write that succeeded puts the menu away.
  expect(menu()).toBeNull();
});

// ⚠️ ONE AT A TIME, and labels are why. A second toggle inside the first one's
// round trip reads a row that has not been repainted yet and posts a set built
// from the state before the first pick — the reader chooses two words and the
// note ends up wearing one.
it('a second press inside a write is swallowed, and the panel stays open', async () => {
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }, { id: 9, name: 'kitchen', color: null }];

  const stub = answering({ success: true, labels: [] });
  const row = drawRow({ offers: 'labels' });
  const box = openFor(row);

  press(box, 'urgent');
  press(box, 'kitchen');

  expect(stub).toHaveBeenCalledTimes(1);
  // ⚠️ AND THE MENU STAYS OPEN. Closing it would take the panel out from under
  // a reader who is mid-way through picking their second label, which is
  // exactly the moment the single-flight rule fires — where a real refusal
  // closes it, as the test below this one asserts.
  expect(menu()).not.toBeNull();

  await settle();

  // And the flag is cleared on both paths, so the next press writes. (The
  // answer that arrived put the panel away, so this is a second opening.)
  press(openFor(row), 'kitchen');
  expect(stub).toHaveBeenCalledTimes(2);
});

// ⚠️ THE SAME ENVELOPE EVERYTHING ELSE IN THE PRODUCT READS. A body that parsed
// still has to SAY it worked, and a parser's message never reaches the reader.
it('a refusal is reported in the product\'s own flash, and the parser is never quoted', async () => {
  const said = vi.fn();

  window.TasksFlash = { say: said };
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }];

  answering({ success: false, error: 'That board is read-only' });
  press(openFor(drawRow({ offers: 'labels' })), 'urgent');
  await settle();

  expect(said).toHaveBeenCalledWith('That board is read-only', 'danger');
  expect(menu()).toBeNull();
});

it('an unreadable body is no reason at all, and the reader gets this file\'s own sentence', async () => {
  const said = vi.fn();

  window.TasksFlash = { say: said };
  window.TASKS_NOTE_LABELS = [{ id: 4, name: 'urgent', color: null }];

  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
    json: () => Promise.reject(new SyntaxError("Unexpected token '<'"))
  } as unknown as Response)));

  press(openFor(drawRow({ offers: 'labels' })), 'urgent');
  await settle();

  expect(said).toHaveBeenCalledWith('save_failed', 'danger');
});

// ---------------------------------------------------------------------------
// Duplicate, move to a space, convert to a task, and the two navigation rows.

/** A `fetch` that answers by URL: a map of path to envelope. Every call is recorded. */
function routed(answers: Record<string, unknown>): ReturnType<typeof vi.fn> {
  const stub = vi.fn((url: string) => Promise.resolve({ json: () => Promise.resolve(answers[url]) } as unknown as Response));

  vi.stubGlobal('fetch', stub);

  return stub;
}

/** What each call posted: `[url, body]`, in order. */
function posted(stub: ReturnType<typeof vi.fn>): Array<[string, unknown]> {
  return stub.mock.calls
    .filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST')
    .map((call) => [String(call[0]), JSON.parse(String((call[1] as RequestInit).body))]);
}

/** `window.TasksFlash`, both doors, recorded. */
function stubFlash() {
  const flash = { set: vi.fn((): boolean => true), say: vi.fn((): number => 1) };

  window.TasksFlash = flash;

  return flash;
}

// ⚠️ EACH OF THE THREE HAS ITS OWN TOKEN, and none of them is in Home's or the
// search screens' declaration ('pin postit'): off the notes tab they are not
// offered, and a row that names one gets exactly that one.
it('duplicate, space and totask are separate tokens, absent from Home\'s declaration', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin postit' })))).toEqual(['note_postit', 'note_pin']);
  expect(rowsOf(openFor(drawRow({ offers: 'duplicate', id: 13 })))).toEqual(['note_duplicate']);
  expect(rowsOf(openFor(drawRow({ offers: 'space', id: 14 })))).toEqual(['note_move_to_space']);
  expect(rowsOf(openFor(drawRow({ offers: 'totask', id: 15 })))).toEqual(['note_to_task']);
});

it('duplicate posts to /notes/{id}/duplicate, says so on the next page, and reloads', async () => {
  const flash = stubFlash();
  const stub = routed({ '/notes/12/duplicate': { success: true, note_id: 99, url: '/notes/99/open' } });
  const reload = vi.fn();

  vi.stubGlobal('location', { ...window.location, reload, href: 'http://localhost/notes', origin: 'http://localhost' });

  press(openFor(drawRow({ offers: 'duplicate' })), 'note_duplicate');
  await settle();

  expect(posted(stub)).toEqual([['/notes/12/duplicate', {}]]);
  expect(flash.set).toHaveBeenCalledWith('note_duplicated', 'success', undefined);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(menu()).toBeNull();
});

it('convert to task posts to /notes/{id}/to-task, leaves the list, and carries the way to the task', async () => {
  const flash = stubFlash();
  const stub = routed({ '/notes/12/to-task': { success: true, task_id: 7, url: 'http://localhost/tasks/items/7/open' } });
  const reload = vi.fn();

  vi.stubGlobal('location', { ...window.location, reload, href: 'http://localhost/notes', origin: 'http://localhost' });

  press(openFor(drawRow({ offers: 'totask' })), 'note_to_task');
  await settle();

  expect(posted(stub)).toEqual([['/notes/12/to-task', {}]]);
  // The link is a same-origin PATH, the only shape the flash store will follow.
  expect(flash.set).toHaveBeenCalledWith('note_converted_to_task', 'success', { label: 'made_open', href: '/tasks/items/7/open' });
  expect(reload).toHaveBeenCalledTimes(1);
});

it('converting the OPEN note goes back to the bare list, not to a ?note= that is in the bin', async () => {
  stubFlash();
  routed({ '/notes/12/to-task': { success: true, task_id: 7, url: '/tasks/items/7/open' } });

  const replace = vi.fn();

  vi.stubGlobal('location', { ...window.location, replace, reload: vi.fn(), href: 'http://localhost/notes?note=12', origin: 'http://localhost' });

  press(openFor(drawRow({ offers: 'totask' })), 'note_to_task');
  await settle();

  expect(replace).toHaveBeenCalledWith('http://localhost/notes');
});

it('a refused act is said NOW, and the page is not reloaded', async () => {
  const flash = stubFlash();
  const reload = vi.fn();

  vi.stubGlobal('location', { ...window.location, reload, href: 'http://localhost/notes', origin: 'http://localhost' });
  routed({ '/notes/12/duplicate': { success: false, error: 'Read-only space' } });

  press(openFor(drawRow({ offers: 'duplicate' })), 'note_duplicate');
  await settle();

  expect(flash.say).toHaveBeenCalledWith('Read-only space', 'danger');
  expect(flash.set).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

it('Move to space lists the server\'s spaces BESIDE the menu, and a pick posts {space_id}', async () => {
  const flash = stubFlash();
  const stub = routed({
    '/notes/12/space-options': { success: true, spaces: [{ id: 3, name: 'Kitchen', teams: [] }, { id: 8, name: 'Garden', teams: [] }] },
    '/notes/12/move': { success: true, note_id: 12, space_id: 8, url: '/notes/12/open' }
  });
  const reload = vi.fn();

  vi.stubGlobal('location', { ...window.location, reload, href: 'http://localhost/notes', origin: 'http://localhost' });

  const box = openFor(drawRow({ offers: 'space' }));

  press(box, 'note_move_to_space');
  await settle();

  expect(String(stub.mock.calls[0][0])).toBe('/notes/12/space-options');
  expect(rowsOf(submenu())).toEqual(['Kitchen', 'Garden']);
  // The panel it came from stays up: a chevron promises a panel BESIDE it.
  expect(menu()).not.toBeNull();

  press(submenu(), 'Garden');
  await settle();

  expect(posted(stub)).toEqual([['/notes/12/move', { space_id: 8 }]]);
  expect(flash.set).toHaveBeenCalledWith('note_moved', 'success', undefined);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('Move to space with nowhere to go says so, in the flyout', async () => {
  routed({ '/notes/12/space-options': { success: true, spaces: [] } });

  press(openFor(drawRow({ offers: 'space' })), 'note_move_to_space');
  await settle();

  expect(rowsOf(submenu())).toEqual(['note_no_other_spaces']);
});

// ⚠️ THE LIST IS A REQUEST, so an answer that lands after the reader has left is
// not drawn over whatever they went on to.
it('a space list that arrives after the menu is gone is not drawn', async () => {
  routed({ '/notes/12/space-options': { success: true, spaces: [{ id: 3, name: 'Kitchen' }] } });

  const box = openFor(drawRow({ offers: 'space' }));

  press(box, 'note_move_to_space');
  document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();

  expect(submenu()).toBeNull();
});

it('act() opens the space picker as a panel of its own at the point given, for the editor\'s ⋯', async () => {
  const placed = vi.fn((_box: HTMLElement, _x: number, _y: number): boolean => true);

  window.TasksFloat = { place: placed };
  routed({ '/notes/12/space-options': { success: true, spaces: [{ id: 3, name: 'Kitchen' }] } });

  act('space', 12, 40, 80);
  await settle();

  expect(rowsOf(menu())).toEqual(['Kitchen']);
  expect(placed.mock.calls[0].slice(1)).toEqual([40, 80]);
});

it('act() duplicates and converts without a row', async () => {
  stubFlash();
  const stub = routed({
    '/notes/12/duplicate': { success: true, note_id: 99, url: '/notes/99/open' },
    '/notes/13/to-task': { success: true, task_id: 7, url: '/tasks/items/7/open' }
  });

  vi.stubGlobal('location', { ...window.location, reload: vi.fn(), replace: vi.fn(), href: 'http://localhost/notes', origin: 'http://localhost' });

  act('duplicate', 12, 0, 0);
  await settle();
  act('task', 13, 0, 0);
  await settle();

  expect(posted(stub).map(([url]) => url)).toEqual(['/notes/12/duplicate', '/notes/13/to-task']);
});

it('Open in new tab opens the row\'s own URL in a new tab, noopener', () => {
  const opened = vi.fn();

  vi.stubGlobal('open', opened);

  press(openFor(drawRow({ offers: 'pin', opens: '/notes/12/open' })), 'open_in_new_tab');

  expect(opened).toHaveBeenCalledWith('/notes/12/open', '_blank', 'noopener');
  expect(menu()).toBeNull();
});

it('Copy note link puts the absolute address on the clipboard and says so', async () => {
  const flash = stubFlash();
  const writeText = vi.fn(() => Promise.resolve());

  vi.stubGlobal('navigator', { clipboard: { writeText } });

  press(openFor(drawRow({ offers: 'pin', opens: '/notes/12/open' })), 'copy_note_link');
  await settle();

  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/notes/12/open`);
  expect(flash.say).toHaveBeenCalledWith('link_copied', 'success');
});

// ---------------------------------------------------------------------------
// Placing.

// ⚠️ ONE ANSWER TO "WHERE MAY A FLOATING PANEL GO", shared with the post-it
// rather than a third copy of the same clamp. `resources/js/web/__tests__/float.test.ts`
// reads this module as text for the same reason; this is the behaviour half.
it('the placing is handed to TasksFloat rather than clamped by hand', () => {
  const placed = vi.fn((_box: HTMLElement, _x: number, _y: number, _keeps?: number): boolean => true);

  window.TasksFloat = { place: placed };

  const box = openFor(drawRow({ offers: 'pin' }));

  expect(placed).toHaveBeenCalledTimes(1);
  expect(placed.mock.calls[0][0]).toBe(box);
  // No `keeps`: a menu must fit WHOLE, so TasksFloat measures the full height.
  expect(placed.mock.calls[0]).toHaveLength(3);
});

it('a document with no TasksFloat still gets its panel, unplaced', () => {
  expect(rowsOf(openFor(drawRow({ offers: 'pin' })))).toEqual(['note_pin']);
});

// ---------------------------------------------------------------------------
// The keyboard.

it('Enter on the ⋯ opens the menu, and Escape puts it away and goes back to the ⋯', () => {
  const row = drawRow({ offers: 'pin' });
  const dots = row.querySelector<HTMLElement>('[data-note-menu-open]');

  dots?.focus();
  dots?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  expect(menu()).not.toBeNull();
  expect(document.activeElement?.textContent).toBe('note_pin');

  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(dots);
});

// ⚠️ ESCAPE CLOSES THE FLYOUT FIRST, and ArrowLeft only ever closes it. Escape
// taking the whole menu with it is what made a submenu that REPLACED the panel
// unusable: the way back was also the way out.
it('Escape closes the flyout first, leaving the menu it came from up', () => {
  window.TASKS_NOTE_FOLDERS = [{ id: 2, name: 'Recipes' }];

  const box = openFor(drawRow({ offers: 'move' }));

  press(box, 'note_move_to');
  expect(submenu()).not.toBeNull();

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  expect(submenu()).toBeNull();
  expect(menu()).not.toBeNull();
});

// ---------------------------------------------------------------------------
// The door the vanilla module comes through.

/**
 * `window.TasksNoteMenu`, and the only thing that checks the handover.
 *
 * ⚠️ WRITTEN FOR THE PORT, AND ITS ORIGINAL READER HAS SINCE CROSSED TOO. The
 * quick-search overlay reads this global to decide whether to arm a note
 * result at all — it was `resources/js/app/search-modal.js`, outside this
 * TypeScript program, when this test was written; then
 * `resources/js/web/searchModal.ts`, inside it; and since round 4b-i
 * `resources/js/web/chrome/SearchOverlayHost.tsx`, which reaches the panel
 * through `web/seams.ts`'s `openNoteMenu` rather than off the window. The
 * roster below is still what any caller — here, in `seams.ts`, or in a vanilla
 * module nothing typechecks — is entitled to find.
 */
const published = (window as unknown as { TasksNoteMenu: Record<string, unknown> }).TasksNoteMenu;

/**
 * The roster, stated. One constant and five functions.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find.
 */
const ROSTER = ['TOUCH_QUIET', 'fromTouch', 'wornBy', 'open', 'repaint', 'act'];

it('importing the module publishes the whole global, from module scope', () => {
  expect(published).toBeTypeOf('object');
  expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
  expect(published.TOUCH_QUIET).toBe(TOUCH_QUIET);
  expect(published.fromTouch).toBe(fromTouch);
  expect(published.wornBy).toBe(wornBy);
  expect(published.open).toBe(open);
  expect(published.repaint).toBe(repaint);
  expect(published.act).toBe(act);
});

// ⚠️ `open` IS EXPORTED SO A REACT ROW CAN OPEN THIS MENU AT ALL — the same
// reason `web/menu/row.ts` exports its own opener: react-native-web's
// `PressResponder.onClick` calls `stopPropagation()` on every non-disabled
// `Pressable`, so a press on a Tier A ⋯ never reaches the delegated listener.
// `web/seams.ts`'s `openNoteMenu(row, x, y)` is the door, and it takes three.
it('the opener a React row calls takes a row and a point, not a point object', () => {
  const row = drawRow({ offers: 'pin' });

  open(row, 40, 80);

  expect(rowsOf(menu())).toEqual(['note_pin']);
});

// ⚠️ A CROSS-MODULE ASSERTION STOOD HERE AND ITS SUBJECT IS GONE.
// `web/searchModal.ts` drew every search result's ⋯ and refused to draw one on
// a page with no menu behind it, reading a bare `window.TasksNoteMenu` through
// THIS file's own `declare global` — and this test read that module as TEXT,
// because a read off the window is a connection no compiler can see. Round
// 4b-i deleted the file: the quick-search overlay is React
// (`web/chrome/SearchOverlayHost.tsx`), it reads the same global for the same
// reason, and it reaches this module through `web/seams.ts`'s `openNoteMenu`,
// which IS typechecked against `open` below. The question the text scan asked
// is now the compiler's, so it is not restated here.

// ⚠️ THE GUARD THE SCRIPT OPENED WITH — `if (window.TasksNoteMenu) { return; }`
// — WHICH `tasks-note-menu.test.mjs` USED TO PIN BY READING IT OUT OF THE
// SOURCE. It cannot fire under ES module semantics (one evaluation per
// document, however many entries import the file), so the assertion had to stop
// being about the text and start being about the behaviour: a document that
// somehow already holds a copy keeps it, and binds nothing a second time.
it('refuses to replace a copy the document already holds, and binds nothing twice', async () => {
  const host = window as unknown as { TasksNoteMenu?: unknown };
  const already = host.TasksNoteMenu;
  const first = { open: () => { throw new Error('the first copy must stand'); } };

  host.TasksNoteMenu = first;

  try {
    vi.resetModules();
    await import('../noteMenu');

    expect(host.TasksNoteMenu).toBe(first);
  } finally {
    host.TasksNoteMenu = already;
  }

  // And one right-click still draws exactly one panel — a second set of
  // document listeners would open two and post every write twice.
  drawRow().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  expect(document.querySelectorAll('.tasks-note-menu')).toHaveLength(1);
});

// ---------------------------------------------------------------------------
// The two absences a drawn panel cannot show.

it('the post-it rule is asked of web/notePostIt and never restated here', () => {
  // ⚠️ TWO EDITORS OF ONE NOTE ON ONE SCREEN ARE TWO WRITERS RACING OVER ONE
  // ROW, and that rule is enforced inside `show()`, which every other way in
  // also goes through. A second copy of the selector here would be a second
  // thing to keep in step with it.
  expect(noteMenuSource).toMatch(/postIt\.beingEdited\(id\)/);
  expect(noteMenuSource).not.toMatch(/function beingEdited/);
});

it('the answer envelope is liveSave.ts\'s reader, not a second copy of it', () => {
  // ⚠️ WHAT COUNTS AS AN ANSWER HERE IS THE SAME CONTRACT A NOTE'S OWN SAVE
  // READS, and written out twice the two would drift the first time one of them
  // learnt something. `web/__tests__/liveSave.test.ts` reads this file for the
  // other half of the same assertion.
  expect(noteMenuSource).toMatch(/window\.TasksLiveSave\.readAnswer\(response\)/);
  expect(noteMenuSource).not.toMatch(/function readAnswer/);
});
