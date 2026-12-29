/**
 * The row the keyboard is on, and the row the panel is showing.
 *
 * ⚠️ TWO STATES ON ONE ROW, AND THEY ARE NOT THE SAME FACT. `is-cursor` is
 * where the KEYBOARD is — it moves on every arrow whether or not a panel is
 * open, and it is what Enter acts on. `is-open` is which task the DETAIL PANEL
 * is currently showing, which survives the reader arrowing away from it in
 * split mode and is the only one that means "this is what you are looking at".
 * Collapsed into one class the list either lost the reader's place the moment
 * they opened something, or claimed a task was open after the panel had shut.
 *
 * ⚠️ `is-open` IS READ OFF THE PANEL, NOT PUSHED BY IT. task-drawer.js used to
 * stamp `data-panel-task` on `#tasks-drawer` as it rendered and remove it on
 * `hide` — see paintHead() and the `hide` handler there, both gone with round
 * 5's deletion of the file (`git show 7347e24c:resources/js/app/task-drawer.js`
 * is where they still read). The one host left, `TaskPanelHost.tsx`, keeps the
 * same shape unasked: it stamps `data-panel-task` on its portal root as a
 * render prop and clears it the same way (`TaskPanelHost.tsx:1928`), so a
 * MutationObserver on that one attribute is still the whole subscription. The
 * alternative was a new event out of a 13,000-line file that four screens
 * would then have had to keep in step; this file needs no cooperation from
 * either host, then or now.
 *
 * ⚠️ TWO HOSTS COULD DRAW THE PANEL, AND THIS FILE NEVER PREFERRED EITHER —
 * see `panelNode()`. `my-tasks.blade.php` (deleted `b2aced05`),
 * `space.blade.php` (deleted `b2dd408d`) and `plan.blade.php` (deleted
 * `1bffc8a2`) used to render the vanilla `#tasks-drawer`, unconditionally,
 * before this module ran — all three are gone from `resources/views/app/`,
 * well before round 5 deleted `task-drawer.js` itself; `ls` fails on all
 * three paths today. Every screen this product serves now — Home, `/search`,
 * Trash, `/t/{task}`, Mine, the board — has no such element at all;
 * `TaskPanelHost` is the only host left, and it mounts and unmounts a React
 * panel whose portal root carries the same `data-panel-task` attribute under
 * a different mark, `[data-task-panel]`, kept distinct from `#tasks-drawer`
 * so the two were never mistaken for each other while both existed.
 * `panelNode()`'s own first branch, `document.getElementById('tasks-drawer')`,
 * is unreachable on every document this product serves today — nothing
 * names that id any more — and always falls through to `[data-task-panel]`,
 * the one answer that still exists. Asking fresh each time rather than
 * remembering one is still right regardless of host count: the React host
 * can come and go many times over one document's life, where the vanilla
 * one, while it existed, never left once present.
 *
 * ⚠️ THE ARROWS WORK IN EVERY PLACE THE PANEL CAN BE DRAWN, and the first
 * version did not. It fenced off `#tasks-drawer` — no arrow from inside the
 * panel — which sounded careful and was fatal: UIkit focuses the off-canvas
 * CONTAINER the moment it shows one, so in side and centre the very first press
 * already came from inside the fence and nothing ever moved. What claims a key
 * now is the control that reads it — a textarea, a select, a stepper, a
 * combobox, the schedule popover's calendar — not the region it sits in.
 *
 * ⚠️ WHAT AN OVERLAY DOES CHANGE IS FOCUS. UIkit drags focus back to the panel
 * whenever it lands on something the panel covers, so under one the cursor
 * moves and the panel follows but the row is NOT focused — see land().
 *
 * ⚠️ PORTED FROM `resources/js/app/row-cursor.js`, WHICH IS DELETED. The pure
 * helpers are named exports now AND still hang off `window.TasksRowCursor`,
 * because `resources/js/web/cursor/note.ts` reads that object at use time for
 * four of them (`:172-186`, `:348-369`) — it is still a classic script and
 * cannot import anything. This is the lift, not the rewire: every caller
 * reaches this module exactly as it did, through the global and through
 * `web/seams.ts`'s `putCursorOn()`.
 *
 * ⚠️ AND IT SITS UNDER `web/cursor/` RATHER THAN BESIDE ITS LOADER, WHICH IS
 * NOT A PREFERENCE. `web/rowCursor.ts` — the memoised `import()` four React
 * screens call — keeps its path because `web/seams.ts`, `web/drawer.ts`,
 * `web/complete.ts` and `web/richEditor.ts` all cite it by name, and two of
 * those are files this change may not touch. That rules out `load.ts` beside
 * this one. It also rules out `web/rowCursor/`, which was tried and measured:
 * `EveryViteEntryExistsTest`'s own resolver answers a directory specifier with
 * `index.*` and NOTHING ELSE (`:346-360`), so a `rowCursor/` directory beside
 * `rowCursor.ts` made the loader unreachable to the walk and the suite said so.
 * TypeScript and Vite would both have preferred the file; one of this
 * repository's own tools does not, and a name only two resolvers out of three
 * agree about is not a name. `web/cursor/` has room for the notes list's own
 * module when its turn comes.
 *
 * ⚠️ AND IT IMPORTS ONE NAME AS OF ROUND 4b-i. `DIALOG_OVER_PAGE` is
 * `web/chrome/overlayInert.ts`'s single spelling of "a dialog is drawn over
 * the page", which used to be `.uk-modal.uk-open` written out at five fence
 * sites across four modules; `elsewhereIsOpen()` and the `click` listener at
 * the foot of this file both ask it. Round 5 retired the UIkit half of that
 * constant, so what it names now is the two marks a React overlay root wears
 * — and `web/bug-report/BugReportHost.tsx` had to be given one of them
 * first, because it is on every page in this product and its root wears
 * `class="uk-modal … uk-open"`. No Node harness evaluates this module — the row cursor's
 * own suite is `web/cursor/__tests__/row.test.ts`, which imports it for real —
 * so the import costs nothing that has to be arranged anywhere else.
 */

import { DIALOG_OVER_PAGE } from '../chrome/overlayInert';

/** Where the keyboard is. */
const CURSOR = 'is-cursor';

/** Which task the panel is showing. */
const OPEN = 'is-open';

/**
 * Every shape that is a row of the list.
 *
 * ⚠️ `.tasks-row`, NOT `.tasks-list .tasks-row`. The search page draws its
 * results as the same row without the list's wrapper, and the timeline's
 * bar wears the class too — which is how every other delegated handler in
 * this product already finds all three. A selector naming the list would
 * have quietly worked on one screen out of three.
 *
 * ⚠️ AND ONE ENTRY THAT NAMES NO CLASS AT ALL, AND IT IS AN OPT-IN, NOT A
 * WIDENING — the same rule `web/menu/row.ts`'s `MENU_TARGETS` already states
 * for the row menu. `@piju/ui` exposes no `className`, so the React result
 * row `/search` draws cannot wear `.tasks-row` even in principle; it wears
 * `data-task-row` instead, a mark that says only "I am one of these" and
 * nothing about presentation. `[data-task-id]` alone is never added here —
 * that attribute is on nodes all over this product that are not rows of a
 * list and have no cursor to receive.
 */
export const ROWS = '.tasks-row[data-task-id], [data-task-row][data-task-id]';

/**
 * A drawing of a task that opens the panel and is NOT a row of the list.
 *
 * ⚠️ NAMED HERE AND DELIBERATELY OUT OF `ROWS`. Home's "Today" card draws a
 * compact timeline whose task rows carry `data-task-id` (phase 9) and peek
 * into the panel (phase 10) — so on that page ONE task can be drawn twice,
 * once as a row of a card this file walks and once as a line on a clock it
 * does not.
 *
 * ⚠️ AND A CLOCK IS NOT A LIST, WHICH IS WHY IT STAYS OUT OF THE WALK. Its
 * rows are ordered by the hour, not by anything the arrows mean; they carry
 * no `tabindex`, so land() could not focus one; and a card's own timeline
 * is not where Down from "Needs you now" should go.
 *
 * ⚠️ WHAT IT IS IN THIS FILE FOR is the OTHER half: `is-open` must land on
 * the drawing the reader opened, and the walk must start from where the
 * reader is. Without this, peeking from the Today card lit the same task's
 * row two cards away and the next Down key walked THAT list — a highlight
 * and a cursor in a place nobody had pressed.
 *
 * ⚠️ AND A SECOND SPELLING THAT NAMES NO CLASS, `ROWS`'s OWN OPT-IN RULE.
 * Home is a React screen and `@piju/ui` exposes no `className`, so that
 * card's rows cannot wear `.tasks-today-row` even in principle; they mark
 * themselves `data-today-row` and keep the identity attribute. Left at one
 * spelling this set matched nothing on that page, `fromPeer` stayed false,
 * and a peek from the Today card went back to lighting the wrong card's
 * row — the exact defect the fork above exists to prevent.
 */
export const PEERS = '.tasks-today-row[data-task-id], [data-today-row][data-task-id]';

/**
 * Anything this file hit-tests or reads a tag off, through a shape that admits
 * the member being absent.
 *
 * ⚠️ NOT A WIDENING FOR ITS OWN SAKE, and the same reason `web/drag/engine.ts`
 * writes `MaybeClosest`: `lib.dom` declares `closest`, `tagName` and
 * `isContentEditable` on every `Element`, which makes `if (target.tagName)` and
 * `if (target.closest)` unwritable against those types. The checks are the
 * behaviour, not a formality — a keydown's `target` can be the document, the
 * window or a text node, none of which carry any of these, and
 * `consumesArrows()` is a public helper the notes list calls with whatever its
 * own event handed it.
 */
type MaybeControl = {
  tagName?: unknown;
  type?: unknown;
  isContentEditable?: unknown;
  closest?: (selector: string) => Element | null;
} | null;

/**
 * A row, read through a shape that carries `focus`.
 *
 * ⚠️ `focus` IS NOT ON `Element` AT ALL — `lib.dom` puts it on `HTMLElement` —
 * and `querySelectorAll(ROWS)` is typed `Element`. The runtime guarantee is
 * the markup: every drawing this selector reaches is an element rendered by a
 * Tier A row, never an SVG or an XML node — no Blade view has rendered one
 * since well before round 5 (`grep -rl tasks-row resources/views` matches
 * nothing today). Not optional, because the call below is deliberately
 * unguarded — see `land()`.
 */
type MaybeRow = Element & { focus: (options?: FocusOptions) => void };

/**
 * Whether a row can be arrowed onto.
 *
 * ⚠️ A COLLAPSED BRANCH IS IN THE DOCUMENT. Sub-task rows are rendered and
 * then hidden with `[hidden]`, so a walk over `querySelectorAll` alone
 * lands the cursor on rows nobody can see — the highlight vanishes and the
 * next arrow appears to skip several tasks. `getClientRects()` is the one
 * test that answers for `[hidden]`, `display: none` on an ancestor and a
 * section the reader has folded, without this file having to know which of
 * the three it is looking at.
 *
 * ⚠️ `getClientRects` IS READ AS A FEATURE DETECT, which `lib.dom` declares
 * impossible — it puts the method on every `Element`. The runtime guarantee is
 * the other way round: this helper is published on `window.TasksRowCursor` and
 * `note-cursor.js` hands it whatever `querySelectorAll` gave it, so the check
 * is what keeps a node without layout out of the walk.
 */
export function isNavigable(row: Element | null): boolean {
  const drawn = row as unknown as { getClientRects?: () => { length: number } } | null;

  return !!drawn && typeof drawn.getClientRects === 'function'
    && drawn.getClientRects().length > 0;
}

/**
 * The row an arrow lands on.
 *
 * ⚠️ IT STOPS AT BOTH ENDS RATHER THAN WRAPPING. A list is a column with a
 * top and a bottom, and a cursor that jumps from the last row back to the
 * first is a scroll position the reader did not ask for — held-down arrow
 * would then cycle forever instead of resting at the end.
 *
 * ⚠️ AND A CURSOR THAT IS NO LONGER IN THE LIST STARTS FROM THE EDGE. A
 * redraw replaces the rows, so the remembered one may not be among these;
 * `indexOf` answers -1 and down opens at the top, up at the bottom, which
 * is what a first press should do.
 *
 * @param list Navigable rows, in the order they are drawn.
 * @param current The row the cursor is on, if it is still here.
 * @param delta +1 for down, -1 for up.
 * @returns The row to move to, or null when there is nowhere.
 */
export function step(list: Element[], current: Element | null, delta: number): Element | null {
  if (list.length === 0) {
    return null;
  }

  const at = current ? list.indexOf(current) : -1;

  if (at === -1) {
    return delta > 0 ? list[0] : list[list.length - 1];
  }

  const next = at + delta;

  if (next < 0 || next >= list.length) {
    return null;
  }

  return list[next];
}

/**
 * What a keystroke carries besides its key.
 *
 * ⚠️ FOUR OPTIONAL FLAGS RATHER THAN `KeyboardEvent`, because this helper is
 * published and `note-cursor.js` calls it (`:352`) with its own event — and
 * because the question is only ever about these four. A real `KeyboardEvent`
 * satisfies it; so does the bare object a test hands it.
 */
export interface Modifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Whether a keystroke is a bare arrow rather than a combination.
 *
 * ⚠️ SHIFT IS A MODIFIER HERE TOO, unlike everywhere else in the product.
 * Shift+Arrow is a range selection in every list anybody has used, and this
 * file does not offer one — so it has to leave the keystroke alone rather
 * than answer it with a single-row move that looks like the range failed.
 *
 * ⚠️ AND SO IS ALT, LOUDLY. list-dnd.js binds Alt+Arrow to MOVE the row,
 * and `web/chrome/Rail.tsx` (`:568`) reads it to reorder the rail — the job
 * `space-pin.js` did until round 6 (2026-09-18) deleted the file. Both are
 * already excluded by the line below; this note is here so it stays that way.
 */
export function isPlainArrow(event: Modifiers): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
}

/**
 * Input types where a vertical arrow steps the VALUE.
 *
 * ⚠️ EVERYTHING NOT IN HERE IS A ONE-LINE FIELD, in which Up and Down do
 * NOTHING — the caret cannot move vertically through a single line, so the
 * browser's own answer to the key is to ignore it.
 */
const STEPPERS = [
  'number', 'range', 'date', 'datetime-local', 'month', 'week', 'time'
];

/**
 * Whether the thing with focus has its own use for an up or down arrow.
 *
 * ⚠️ THIS IS NOT `TasksShortcuts.isTyping()`, AND THE DIFFERENCE IS THE
 * WHOLE BUG. That function answers "is somebody writing", which is the
 * right question for a bare LETTER — `q` must not throw quick add over a
 * half-typed sentence. It is the wrong question for an ARROW: a list row's
 * name is a full-width `<input type="text">` (list-inline.js), so a reader
 * who clicked anywhere near a task name has focus in a text field, and
 * `isTyping()` said yes and killed the key. Measured: click a row's name,
 * press Down, nothing happens — which is most of what a reader does in a
 * list, and reads as the feature simply not working.
 *
 * A one-line input has no use for a vertical arrow. A textarea, a select,
 * a rich editor and a stepper do, so those keep the key. And moving off a
 * half-typed rename is safe: land() focuses another row, the blur commits,
 * which is exactly what clicking the next row already did.
 */
export function consumesArrows(target: EventTarget | null): boolean {
  const control = target as unknown as MaybeControl;

  if (!control || !control.tagName) {
    return false;
  }

  const tag = String(control.tagName).toLowerCase();

  if (tag === 'textarea' || tag === 'select') {
    return true;
  }

  if (control.isContentEditable === true) {
    return true;
  }

  if (tag !== 'input') {
    return false;
  }

  // ⚠️ AND A COMBOBOX'S TEXT FIELD IS NOT A ONE-LINE FIELD. One draws a plain
  // `<input type="text">` and walks its own options with the arrows; taking
  // the key from it would leave a list of people open and unnavigable.
  //
  // ⚠️ `.ts-wrapper` WAS THE FIRST BRANCH AND IS GONE WITH ITS LIBRARY. It
  // named Tom Select's own wrapper; round 6 (2026-09-18) deleted the library,
  // its vendored copy and `resources/js/person-select.js`, the tree's only
  // `new TomSelect(...)` — so no element can carry that class any more. The
  // two role/ARIA branches are the live ones and are what a React combobox
  // wears anyway; they were always the general answer, with the class as its
  // vendor-specific special case.
  if (control.closest && control.closest('[role="combobox"], [aria-autocomplete]')) {
    return true;
  }

  return STEPPERS.indexOf(String(control.type || 'text').toLowerCase()) > -1;
}

/**
 * Whether Enter or Space here belongs to whatever has focus, not to this
 * list.
 *
 * ⚠️ NOT `consumesArrows()`, AND DELIBERATELY A DIFFERENT QUESTION — the
 * same split that function's own header draws between an arrow and a bare
 * letter, restated for Enter. A one-line `<input>` has no vertical arrow,
 * so `consumesArrows()` lets an arrow reach this list from inside the
 * search field — right for an arrow, wrong for Enter, which the field
 * itself needs in order to submit or do nothing. This is
 * `TasksShortcuts.isTyping()`'s question, inlined rather than loaded:
 * pulling in shortcuts.js for one function would give this file a
 * dependency no Blade screen's load order, and neither of
 * `web/rowCursor.ts`'s two `import()`s, promises it.
 */
export function isTextEntry(target: EventTarget | null): boolean {
  const control = target as unknown as MaybeControl;

  if (!control || !control.tagName) {
    return false;
  }

  const tag = String(control.tagName).toLowerCase();

  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }

  return control.isContentEditable === true;
}

/**
 * Whether Enter/Space on the cursor row is this file's to answer.
 *
 * ⚠️ TWO BRANCHES, AND THE FIRST ONE IS ROUND 5's CORRECTION. This read
 * "only when the row could not take focus itself", which used to mean
 * "task-drawer.js's own document-level Enter/Space listener has this
 * instead": Blade rows all carried `tabindex="0"` and land() already focused
 * the row outside an overlay (see land()'s own guard), so that listener —
 * "the other half" its own comment named — answered there off the same
 * focus, resolving through `OPENABLE`, not `OPENERS` (`git show
 * 7347e24c:resources/js/app/task-drawer.js`, `:14461`: `var OPENABLE =
 * OPENERS + ', [data-task-row][data-task-id]'`, which reaches a React row
 * wearing the opt-in mark too). That listener sat past the file's own
 * `if (!drawer) return` and so stopped running on 2026-09-08; round 5
 * deleted the file outright. **Nothing outside this one answers Enter off
 * native focus any more**, so a row that IS the active element is now this
 * function's to grant rather than its to decline — and until it did,
 * `/mine`'s rows (`resources/js/ui/app/mine/MineListRow.tsx:1757` stamps
 * `tabIndex={0}` on the `[data-task-row][data-task-id]` node, and that file
 * defines no `keydown` handler of its own) answered ↓-then-Enter with
 * nothing at all, silently, with no error to say why.
 *
 * ⚠️ AND THE `tabindex` CLAUSE STAYS, FOR THE CASE IT STILL ANSWERS: a row
 * that COULD have taken the focus and has not. The focus is then on
 * something else — usually one of the row's own controls, whose Enter the
 * browser turns into a click on that control — and opening the panel on top
 * of it would be this list answering a key it was not given. `row === active`
 * above is the narrow grant; this is everything else about a focusable row.
 *
 * ⚠️ A REACT RESULT ROW (`/search`) CARRIES NO TABINDEX AT ALL, WHICH IS THE
 * THIRD CASE AND THE ONE THIS FUNCTION WAS WRITTEN FOR. `@piju/ui` exposes
 * no `className`, and that row asks for none, so land()'s `row.focus()` is a
 * silent no-op, the row is never `document.activeElement`, and neither
 * branch above applies — this function GRANTS it, and this file's own
 * listener has answered Enter there all along. Its CLICK half was the gap
 * that made this function necessary: `task-drawer.js`'s `OPENERS`
 * (`.tasks-card, .tasks-row, .tasks-calendar-item[data-task-id]`) named only
 * classes, and a Tier A row can wear none. Measured while that file still
 * existed: `window.TaskDrawer.open` was never called on `/search`, no matter
 * how the row was pressed.
 *
 * ⚠️ NO CALLER ANSWERS THIS KEY TWICE, WHICH IS WHAT THE FIRST BRANCH HAD TO
 * BE CHECKED AGAINST BEFORE IT COULD BE WIDENED. Of everything still binding
 * a document- or container-level `keydown` over a `/mine` row:
 * `web/shortcuts.ts:391` answers letters and Tab chords and no Enter at all;
 * `web/app/mine/rowDrag.ts:623` answers Alt+↑/↓ only, which `isPlainArrow()`
 * has already refused by the time this is asked; `web/app/mine/
 * useMineSelection.ts:339` answers Escape; and `web/menu/row.ts`'s own
 * Enter/Space handling is fenced out by `elsewhereIsOpen()` at the call site.
 * The row itself is a `View` — a plain `div` — not a `Pressable`, so
 * react-native-web's `PressResponder` key shim is not on it either.
 *
 * ⚠️ TAKES `active` AS AN ARGUMENT RATHER THAN READING
 * `document.activeElement` ITSELF, so this stays a pure function a test can
 * call the way it already calls `consumesArrows()` — the same reason this
 * sits above the DOM guard below with the other pure helpers, rather than
 * beside `mayMove()`.
 *
 * ⚠️ AND A ROW WITH NO `tabindex` IS NOT GRANTED FOR FREE. The comment above
 * used to read "it can never be the active element in the first place",
 * true only while the ONLY other thing on the page that could hold focus was
 * one of the row's own controls. The panel's Close, "Open as page", the
 * resize grip, a Rail link and "Try again" above the list are all elsewhere
 * on the SAME page and all keep a real `tabindex` — so with a cursor sitting
 * on a `tabindex`-less row (a Tier A row on `/search`, on the desktop any
 * row) and the focus on one of THOSE, the old rule opened the cursor's task
 * out from under whatever the reader actually pressed Enter on.
 */
const OWN_ENTER = 'button, a, [role="button"], [role="separator"], input, select, textarea, [contenteditable], [tabindex]';

export function opensOnEnter(row: Element | null, active: Element | null): boolean {
  if (!row) {
    return false;
  }

  // The row itself holds the focus — land() put it there, or the reader
  // tabbed onto it. Nothing else answers Enter off that focus any more.
  if (row === active) {
    return true;
  }

  // The focus is on a real control elsewhere on the page — the panel's
  // Close, a link, the resize grip — and Enter there is that control's, not
  // this list's, however this row itself takes focus. `document.body` is
  // "nothing is focused", the ordinary case, and is not one of these.
  const elsewhere = active as unknown as MaybeControl | null;

  if (elsewhere && active !== document.body && elsewhere.closest && elsewhere.closest(OWN_ENTER)) {
    return false;
  }

  // The focus is elsewhere and answers to none of the above. A row that
  // could have taken it and did not is a row whose own control has this
  // key; a row with no `tabindex` at all (a Tier A row) cannot be that.
  return !row.hasAttribute('tabindex');
}

/**
 * The object this file publishes, and the one `web/seams.ts` types from its
 * own side.
 *
 * ⚠️ EVERY MEMBER OPTIONAL, WHICH IS THE ASSIGNMENT ORDER WRITTEN DOWN. The
 * six pure helpers land before the DOM guard and `putOn` lands after it, so a
 * document with no `addEventListener` carries the six and not the door —
 * exactly the "double-optional" shape `seams.ts`'s own `TasksRowCursor`
 * describes, and the reason `putCursorOn()` there spells `?.putOn?.()`.
 */
export interface RowCursorApi {
  step?: typeof step;
  isNavigable?: typeof isNavigable;
  isPlainArrow?: typeof isPlainArrow;
  consumesArrows?: typeof consumesArrows;
  isTextEntry?: typeof isTextEntry;
  opensOnEnter?: typeof opensOnEnter;
  putOn?: typeof putOn;
}

/**
 * What this module reads off `window` — its own namespace, the drawer's door,
 * and the observer constructor it feature-detects.
 *
 * ⚠️ `MutationObserver` IS OPTIONAL HERE AND NOT IN `lib.dom`, which is the
 * same narrowing `MaybeControl` above explains: the file tests for it with
 * `typeof` because a document without one must keep the arrows and simply not
 * repaint, and that check is unwritable against the ambient type.
 */
interface RowCursorHost {
  TasksRowCursor?: RowCursorApi;
  TaskDrawer?: { open?: (id: string) => void };
  /** The desktop's own overlay marks, added to `DIALOG_OVER_PAGE`'s; the web sets none. */
  PijuRowCursorOverlays?: string;
  MutationObserver?: new (callback: MutationCallback) => MutationObserver;
  setTimeout: typeof window.setTimeout;
  clearTimeout: typeof window.clearTimeout;
}

/**
 * The document, read through a shape that admits the two members the guard
 * below tests for — `lib.dom` declares both on every `Document`.
 */
type MaybeDelegating = {
  addEventListener?: Document['addEventListener'];
  querySelector?: Document['querySelector'];
};

/**
 * Whichever host is on the document right now answers — in principle the
 * vanilla drawer's `#tasks-drawer`, in practice always the React panel's
 * portal root, marked `[data-task-panel]` by `TaskPanelHost`; see `:19-29`
 * above for why only the second one still exists.
 *
 * ⚠️ ASKED FRESH EVERY TIME, NEVER CAPTURED ONCE. The three Blade pages that
 * used to render `#tasks-drawer` — `my-tasks.blade.php` (`b2aced05`),
 * `space.blade.php` (`b2dd408d`), `plan.blade.php` (`1bffc8a2`), all deleted
 * well before round 5 ever touched `task-drawer.js` — put it in the document
 * before this file first ran, so reading it once into a variable at that
 * point used to be enough. An Inertia page makes no such promise:
 * `TaskPanelHost` mounts and unmounts the panel's portal root long after
 * this module has already evaluated, and can do so many times over the
 * document's life. A value captured once here was `null` for the rest of
 * the session the moment an Inertia page grew no `#tasks-drawer` at all —
 * `openTask()` then answered '' forever, no matter what the reader opened
 * afterwards. Asking the document again each time this is called is what
 * lets a panel that mounts after the fact still be found the very next time
 * anything asks — and is exactly as necessary now that `[data-task-panel]`
 * is the only answer there is.
 *
 * ⚠️ `#tasks-drawer` FIRST, MATCHING THE PRECEDENCE THE REST OF THIS FILE
 * ONCE ASSUMED — AT MOST ONE HOST EXISTS AT A TIME. That used to rest on
 * the three Blade pages rendering the vanilla drawer never also mounting
 * the React panel; now it rests on nothing, because no document this
 * product serves has had `#tasks-drawer` since those three pages went, and
 * none ever will again. The `getElementById('tasks-drawer')` branch below
 * is therefore dead on every real document — it cannot find a node that is
 * never drawn — and `[data-task-panel]` is what actually answers, every
 * time. The order is harmless, not load-bearing.
 */
function panelNode(): Element | null {
  return document.getElementById('tasks-drawer') || document.querySelector('[data-task-panel]');
}

/** The task the cursor is on, as a string id. '' when it is nowhere. */
let cursor = '';

/**
 * The row `cursor` last landed or pressed onto — checked by `rowFor()`
 * before it falls back to a fresh lookup by id.
 *
 * ⚠️ A TASK CAN BE DRAWN TWICE, and `document.querySelector` always answers
 * the FIRST one in document order — Home's "Latest tasks" and that task's own
 * space card, on the desktop. An id-only lookup could not tell which of the
 * two the reader actually arrowed onto, so ↓ from the second drawing bounced
 * straight back to the first, and the reader could never leave it.
 * `isConnected` is the fallback's own guard: a redraw can drop this exact
 * element, and the id lookup below is what a first press already does for a
 * cursor no longer in the document.
 */
let cursorEl: Element | null = null;

/**
 * Whether the panel now up was opened from a PEER drawing rather than from
 * one of this file's rows.
 *
 * ⚠️ THREE STATES IN A BOOLEAN'S CLOTHES, and `false` is the third: it means
 * both "opened from a row" and "opened by something that is not a press at
 * all" — a `?task=` URL, a colleague's link, the right-click menu's "Open
 * task details". Those keep the behaviour this file has always had, where
 * the open row is the reader's answer to "where am I". Only a press the
 * reader made on a peer sets it, and closing the panel clears it.
 */
let fromPeer = false;

/**
 * The peer drawing of a task, if this page has one.
 *
 * ⚠️ BOTH SPELLINGS OF `PEERS`, NOT JUST THE FIRST — rowFor()'s own
 * lesson, and the same failure it records: a set that learns the
 * class-less mark while the id lookup beside it does not is a file that
 * knows a drawing exists and cannot find it again to put the class on.
 * Written as a literal rather than built from `PEERS`, because `PEERS` has
 * no id to parametrise — the two must be kept in step by hand.
 */
function peerFor(id: string): Element | null {
  if (!id) {
    return null;
  }

  return document.querySelector(
    '.tasks-today-row[data-task-id="' + id + '"], [data-today-row][data-task-id="' + id + '"]'
  );
}

/**
 * The rows an arrow may land on, in document order.
 *
 * ⚠️ NOT THE PANEL'S OWN SUB-TASK ROWS. `TaskDetailView.tsx` marks each one
 * `data-subtask-row` alongside the `data-task-row`/`data-task-id` pair `ROWS`
 * matches — its own drag engine's `itemSelector`, not a claim about being a
 * row of THIS list — so without this filter ↓ past the last drawn row of the
 * list walked on into whatever the open panel is showing underneath it.
 */
function rows(): Element[] {
  return Array.prototype.filter.call(
    document.querySelectorAll(ROWS),
    (row: Element) => isNavigable(row) && !row.hasAttribute('data-subtask-row')
  ) as Element[];
}

/**
 * The drawing of one task in the list.
 *
 * ⚠️ THE FIRST ONE. A sub-task promoted out of a filtered-away parent can
 * be drawn twice on one screen — once in its section, once under a parent
 * the filters kept — and a cursor that named both would light two rows for
 * one press.
 *
 * ⚠️ BOTH SPELLINGS OF `ROWS`, NOT JUST THE FIRST. This used to hardcode
 * `.tasks-row[data-task-id="…"]` alone — `ROWS`'s class-anchored half only
 * — so `land()` could set `cursor` to a React row's id and `paint()` would
 * never find that row again to put the class on: the cursor stayed dark on
 * a class-less row even after `ROWS` itself learned the opt-in selector.
 * Written as a literal rather than built from `ROWS`, because `ROWS` has no
 * id to parametrise — the two must be kept in step by hand.
 */
function rowFor(id: string): Element | null {
  if (!id) {
    return null;
  }

  // The cursor's own remembered element, while it names this same task and
  // is still in the document — see `cursorEl`'s own docblock for why an id
  // lookup alone cannot tell two drawings of one task apart.
  if (id === cursor && cursorEl && cursorEl.isConnected) {
    return cursorEl;
  }

  return document.querySelector(
    '.tasks-row[data-task-id="' + id + '"], [data-task-row][data-task-id="' + id + '"]'
  );
}

/**
 * Which task the panel — whichever host is drawing it — is showing, if
 * any.
 *
 * ⚠️ THE SAME ATTRIBUTE, ASKED OF WHICHEVER NODE `panelNode()` FINDS. The
 * vanilla drawer used to stamp `data-panel-task` on `#tasks-drawer` as it
 * rendered and remove it on `hide` — see paintHead() and the `hide`
 * handler in the deleted `task-drawer.js` (round 5; `git show
 * 7347e24c:resources/js/app/task-drawer.js` still has it) — and the React
 * panel's portal root, the only one left, carries the same attribute for
 * the same reason, kept in step by `TaskPanelHost` itself
 * (`TaskPanelHost.tsx:1928`). This file still reads one name off whichever
 * host `panelNode()` finds and does not need to know which one it was —
 * there is now only ever one to find.
 */
function openTask(): string {
  const node = panelNode();

  return node ? (node.getAttribute('data-panel-task') || '') : '';
}

/**
 * Where the next arrow counts FROM.
 *
 * ⚠️ THREE ANSWERS, IN THE ORDER THE READER WOULD GIVE THEM.
 *
 * The cursor, when this file has already moved one.
 *
 * Then the row with FOCUS in it, which is the commonest way a reader
 * arrives: a list row's name is a full-width `<input>` (list-inline.js), so
 * a press anywhere near a task name puts focus inside that row without this
 * file hearing a thing. From row four's name, Down means row five — it does
 * not mean the top of the list, which is what it did while this looked only
 * at its own two answers.
 *
 * Then the open row. A panel can be up before any keystroke — a link
 * carrying `?task=`, the right-click menu's "Open task details", a
 * colleague's URL — and the reader's answer to "where am I" is then
 * whatever the panel is showing.
 *
 * @param target What had focus when the key arrived.
 */
function currentRow(target?: EventTarget | null): Element | null {
  const from = target as unknown as MaybeControl;
  const focused = from && from.closest ? from.closest(ROWS) : null;

  // ⚠️ AND THE THIRD ANSWER IS WITHDRAWN WHEN THE PANEL CAME FROM A PEER.
  // "Whatever the panel is showing" is the reader's answer to "where am
  // I" only while the panel is showing something they can SEE in this
  // list — and a peek from the Today card put it somewhere they had not
  // pressed, two cards away, so the next Down walked from there. With no
  // third answer the cursor stays where the reader left it, which is what
  // an arrow meant on this page before that card could open anything.
  return rowFor(cursor) || focused || (fromPeer ? null : rowFor(openTask()));
}

/**
 * Put both classes where they belong and nowhere else.
 *
 * ⚠️ IT RE-READS THE DOCUMENT EVERY TIME rather than remembering which
 * element it last marked. A redraw — view-refresh.js swaps the whole view
 * root — hands back new elements for the same tasks, and a remembered node
 * would then be a detached one carrying a class nobody can see while the
 * row on screen carries none.
 */
function paint(): void {
  const open = openTask();

  // A shut panel is showing nothing, so nothing was opened from anywhere.
  if (!open) {
    fromPeer = false;
  }

  const all = document.querySelectorAll(ROWS);
  let at;

  for (at = 0; at < all.length; at++) {
    all[at].classList.remove(CURSOR, OPEN);
  }

  // ⚠️ THE PEERS ARE SWEPT SEPARATELY AND NOT THROUGH `.is-open` AT LARGE.
  // That class is worn by half a dozen unrelated components in this
  // product — a disclosure, the collapsed search box, a menu item, the
  // drawer's own move panel — so a sweep by class alone would shut them.
  const peers = document.querySelectorAll(PEERS);

  for (at = 0; at < peers.length; at++) {
    peers[at].classList.remove(OPEN);
  }

  const cursorRow = rowFor(cursor);

  if (cursorRow) {
    cursorRow.classList.add(CURSOR);
  }

  // ⚠️ ONE DRAWING WEARS `is-open`, AND IT IS THE ONE THE READER OPENED.
  // A task can be drawn twice on Home — a card's row and a line on the
  // Today clock — and lighting both is two answers to "what are you
  // looking at"; lighting the wrong one is worse still, which is what
  // happened before this fork existed. The cursor is untouched either
  // way: a peer is not a row and an arrow never lands on one.
  const openRow = fromPeer ? peerFor(open) : rowFor(open);

  if (openRow) {
    openRow.classList.add(OPEN);
  }
}

/**
 * Move the cursor onto a row, and take the panel with it if one is open.
 *
 * ⚠️ FOCUS MOVES TOO, AND THAT IS NOT DECORATION. Blade rows all carried
 * `tabindex="0"` and task-drawer.js opened the focused one on Enter or
 * Space — so focusing here was what made Enter work without this file
 * binding a second opener for that same case, and it is still what a screen
 * reader announces. `task-drawer.js` is gone (round 5) and so is that
 * listener, so the focus this gives a `tabindex`-bearing row is now read by
 * this file's own Enter/Space listener instead — see `opensOnEnter()`'s own
 * docblock (`:367-424`) for the branch that answers it.
 *
 * ⚠️ `preventScroll`, THEN scrollIntoView OURSELVES. focus() scrolls the
 * row to wherever the engine likes — usually the middle — which on a long
 * list jumps the pane under a reader who pressed Down once. `block:
 * 'nearest'` moves it by the least it can, which for a row already on
 * screen is not at all.
 */
function land(row: Element): void {
  cursor = row.getAttribute('data-task-id') || '';
  cursorEl = row;

  paint();

  const movable = row as MaybeRow;

  // ⚠️ NOT UNDER AN OVERLAY, AND THAT IS NOT AN OPTIMISATION. UIkit's
  // `preventBackgroundFocus` watches focusin while an off-canvas is open
  // and drags focus back to the panel whenever it lands on something the
  // panel covers — so focusing a row here starts a tug of war whose only
  // visible product is a focus ring drawn around the whole window. The
  // cursor class and the panel following it are the part that matters;
  // Enter-to-open is a list gesture and the list is behind a panel.
  if (!overlaid()) {
    try {
      movable.focus({ preventScroll: true });
    } catch {
      // Older engines take no options object. The scroll below is
      // then a second opinion about a position focus() already
      // chose, which is one extra frame and nothing else.
      movable.focus();
    }
  }

  if (typeof row.scrollIntoView === 'function') {
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ⚠️ ONLY WHEN A PANEL IS ALREADY OPEN. Arrowing through a list with
  // nothing open must stay a cheap local move — opening a task per
  // keystroke would put a fetch on the wire for every row a held-down
  // arrow passes over, and answer a reader who is looking for a row with
  // a panel they did not ask for.
  if (openTask()) {
    follow();
  }
}

/**
 * How long the cursor must sit still before the panel goes and gets it.
 *
 * ⚠️ A HELD ARROW IS ONE ACT, NOT TWENTY. Key repeat delivers a press every
 * thirty to fifty milliseconds, so following each one meant a GET per row
 * the cursor crossed — twenty requests to look at one task, nineteen of
 * whose answers are thrown away by the drawer's own sequence guard the
 * moment they land. Ninety milliseconds is longer than any repeat interval
 * and short enough that a single press still feels immediate.
 */
const FOLLOW_AFTER = 90;

/** The scheduled fetch, while there is one. */
let following: number | null = null;

/**
 * Send the panel after the cursor, once it has stopped moving.
 *
 * ⚠️ AND NOT IF IT IS ALREADY THERE. Enter used to open the focused row
 * through task-drawer.js's own handler; now, for a row `opensOnEnter()`
 * grants (see `:367-424`), it is this file's own second `keydown` listener
 * (`:1085-1129`) that calls `host.TaskDrawer.open(cursor)` directly. Either
 * way a reader who arrows and presses Enter inside the window would
 * otherwise have the panel fetch the same task twice — the second one
 * blanking a panel that was already right — which is what this guard still
 * prevents.
 */
function follow(): void {
  const host = window as unknown as RowCursorHost;

  if (following !== null) {
    window.clearTimeout(following);
  }

  following = window.setTimeout(function () {
    following = null;

    if (!cursor || cursor === openTask()) {
      return;
    }

    if (host.TaskDrawer && host.TaskDrawer.open) {
      host.TaskDrawer.open(cursor);
    }
  }, FOLLOW_AFTER);
}

/**
 * Whether the panel is drawn OVER the work rather than beside it —
 * either host.
 *
 * ⚠️ `.uk-open` WAS THE TEST FOR THE VANILLA DRAWER, AND IT WAS EXACT.
 * UIkit set it on the container for side and centre; split never went
 * through UIkit at all — `task-place.js` showed that one itself, before
 * round 6 (2026-09-18) deleted the file — so the class was precisely "an
 * overlay is up" there. The
 * three Blade pages that reasoning governed are gone (`:19-29` above), and
 * `#tasks-drawer` is never on any document now — this file still asks for
 * it exactly this way below, but the check can never match; it costs one
 * `querySelector` call that always answers `null`.
 *
 * ⚠️ UPDATED FOR WORK SURFACES PAGE 10 STAGE 2: THE REACT PANEL NOW HAS
 * THE VANILLA'S OWN THREE PLACEMENTS TOO, and bare presence of
 * `[data-task-panel]` stopped being the whole test the moment that became
 * true — this paragraph used to say the panel had no docked placement at
 * all and was always an overlay, which `task-place.js`'s split giving the
 * React host its docked arrangement now makes false. `TaskPanelHost`
 * stamps its portal root `data-task-panel="split" | "side" | "centre"` —
 * always exactly one of those three literal values while the panel is up.
 * `split` is docked, exactly like `#tasks-drawer` never wearing `.uk-open`
 * while it is; `side` and `centre` are the overlay, same as the vanilla's
 * own two off-canvas placements. So this reads the value, not merely the
 * attribute's presence: docked answers false here for the same reason a
 * docked vanilla drawer always did — the reader's next act is a click in
 * the list beside it, and `land()`'s `row.focus()` guard below must let
 * that happen rather than tug focus back to a panel that is not in the way.
 */
function overlaid(): boolean {
  if (document.querySelector('#tasks-drawer.uk-open') !== null) {
    return true;
  }

  const panel = document.querySelector('[data-task-panel]');

  return !!panel && panel.getAttribute('data-task-panel') !== 'split';
}

/**
 * `DIALOG_OVER_PAGE`, and whatever the host adds to it.
 *
 * ⚠️ THE DESKTOP'S DIALOGS AND MENUS WEAR NONE OF THE WEB'S MARKS — its own
 * rule is `[role="dialog"]` (`apps/desktop/src/views/rowCursor.ts`) — so it
 * names them here, read at use time. On the web nothing is set and the
 * selector is the constant, unchanged.
 */
function overPage(): string {
  const extra = (window as unknown as RowCursorHost).PijuRowCursorOverlays;

  return extra ? `${DIALOG_OVER_PAGE}, ${extra}` : DIALOG_OVER_PAGE;
}

/**
 * Whether something drawn OVER the page has already claimed this key —
 * the same three things `shortcuts.js` counts as covering it, minus the
 * off-canvas (see `mayMove()` for why the drawer itself is not a fence).
 *
 * ⚠️ THE SCHEDULE POPOVER WALKS A CALENDAR WITH THESE KEYS, a week per
 * press, and its day cells are ordinary buttons that `consumesArrows()`
 * has no way to recognise. It is the one control in the product that
 * needs naming.
 *
 * ⚠️ ASKED OF THE POPOVER, NOT OF THE KEYSTROKE. `closest()` on the
 * target is the obvious spelling and it is wrong twice over: the cells
 * are re-rendered as the month pages, so focus is briefly on nothing
 * between presses, and the picker was BORROWED — `schedule-cell.js` opened
 * the same single `#tasks-schedule-pop` over a row's date cell before
 * round 6 (2026-09-18) deleted the file, where the target is not inside
 * the panel at all. Whether it is on screen is one fact and answers both.
 *
 * ⚠️ AND `.tasks-menu` IS WHY ENTER NEEDS THIS TOO, NOT JUST THE ARROWS.
 * `web/menu/row.ts`'s own document-level Enter/Space handling walks its
 * `.tasks-menu-item` buttons on the arrows and answers digits, but does
 * not stop the key from bubbling — so an Enter meant for a highlighted
 * menu action would otherwise also reach `cursor`'s row below and open
 * the panel underneath the menu the reader is still choosing from.
 *
 * ⚠️ AND THE SELECTOR IS `DIALOG_OVER_PAGE`, WHICH IS THE ROUND 4b-i FIX
 * AND NOT A TIDY-UP. It used to be `.uk-modal.uk-open` written out here. Every dialog in this product used to be a
 * UIkit modal and that class was the whole test; a React overlay wears
 * neither half of it, so from round 4a this function answered `false` with
 * a dialog standing over the page. The quick-search box is where it shows
 * worst, because that one draws a LIST: ↓ and ↑ inside it moved the PAGE's
 * row cursor instead — `is-cursor` painted on a row behind the backdrop,
 * `scrollIntoView()` scrolled the page under it, and with a task panel
 * open `follow()` swapped that panel to a task the reader had not asked
 * for. The list of marks is `web/chrome/overlayInert.ts`'s, in one place.
 *
 * ⚠️ AND SINCE ROUND 5 THAT CONSTANT CARRIES NO UIkit CLASS, so the pair
 * named above is history rather than a live spelling. The retirement was
 * only safe once `web/bug-report/BugReportHost.tsx` wore `OVERLAY_ATTR`:
 * that host is on every React page and its root wears both halves of the
 * retired class pair, so it was the one live thing this fence still saw
 * through the UIkit arm. `web/bug-report/__tests__/overlayFences.test.tsx`
 * drives this function against the real host, and fails the moment the
 * mark comes off it.
 *
 * ⚠️ AND THE FENCE IS ALL THE ARROWS NEED, WALK AND ALL. The search
 * overlay's own result rows carry `data-task-row` + `data-task-id` (they
 * must — that pair is `web/menu/row.ts`'s `MENU_TARGETS` opt-in, and a
 * Tier A row has no class to be found by), so `rows()` below would happily
 * walk the page's rows and the box's as one list. It never gets the
 * chance: `mayMove()` is the only caller that reaches `rows()`, and it
 * returns on this function first — and by the time the box is shut its
 * rows are off the document altogether. The one path that does NOT come
 * through here is the `click` listener at the foot of this file, which is
 * fenced there in its own terms, beside the panel fence it already had.
 */
function elsewhereIsOpen(): boolean {
  // ⚠️ `hidden` IS READ OFF A SHAPE THAT ADMITS ITS ABSENCE. `lib.dom` puts
  // it on `HTMLElement` and not on `Element`, which is what
  // `getElementById` is typed to return here.
  const schedule = document.getElementById('tasks-schedule-pop') as (Element & { hidden?: boolean }) | null;

  if (schedule && !schedule.hidden) {
    return true;
  }

  return document.querySelector(`${overPage()}, .uk-drop.uk-open, .tasks-menu, [data-note-link-menu]`) !== null;
}

/**
 * Whether a keystroke landed inside a post-it's own one-line rename input or
 * heading, `[data-postit]`. Neither `consumesArrows()` nor `isTextEntry()`
 * can see this on their own: the rename box IS a one-line `<input>`, which
 * `consumesArrows()` rightly lets an ARROW pass through — the wrong answer
 * here, where the post-it window's own title bar owns both keys, not
 * whatever list cursor happens to be live underneath it.
 */
function inPostIt(target: EventTarget | null): boolean {
  const control = target as unknown as MaybeControl;

  return !!(control && control.closest && control.closest('[data-postit]'));
}

/**
 * Whether an arrow may move the cursor at all.
 */
function mayMove(event: KeyboardEvent): boolean {
  if (!isPlainArrow(event)) {
    return false;
  }

  if (consumesArrows(event.target) || inPostIt(event.target)) {
    return false;
  }

  // ⚠️ AND NOT `closest('#tasks-drawer')`, WHICH IS WHAT THIS USED TO SAY
  // AND WHAT BROKE THE FEATURE IN EVERY OVERLAY. UIkit focuses the
  // off-canvas CONTAINER the moment it opens one — `shown` does
  // `this.$el.focus()` — so from the first press the target was inside the
  // drawer and every arrow was dropped, with a dotted focus ring across
  // the whole window as the only sign of why. `preventBackgroundFocus`
  // then puts focus back there each time a row under the panel takes it,
  // so it could not recover either.
  //
  // The panel's own keys are claimed by the controls that use them —
  // consumesArrows() above and elsewhereIsOpen()'s own list — which is a
  // list of what actually reads a key rather than a fence around a
  // region.
  return !elsewhereIsOpen();
}

/**
 * Put the cursor where a press landed, and say where the panel came from.
 *
 * ⚠️ ONE IMPLEMENTATION, TWO WAYS IN. The `click` listener below started as
 * the Blade way in; no Blade page has rendered a row since well before round
 * 5 (`:19-29` above), but the same native-bubbling path is still how a press
 * on a Tier A row reaches this file whenever nothing on that row swallows
 * the click first (see `:1040-1046` below for when something does).
 * `window.TasksRowCursor.putOn` is React's own way in, for wherever a row
 * calls it explicitly instead. The two must not be two readings of "which
 * drawing did the reader press": the flag this sets decides which of a
 * task's two drawings wears `is-open`, and two copies of that rule is how
 * one of them comes to set it the wrong way round on the one page that
 * draws a task twice.
 *
 * ⚠️ IT TAKES WHATEVER THE PRESS LANDED ON, not a row already resolved.
 * A press on a cell, on a chip inside a row, or on the row's own dead
 * space all mean the same row, and resolving that here is what keeps the
 * caller from having to know either selector.
 *
 * @param node Wherever the press landed, or the row itself.
 */
function putOn(node: Element | null): void {
  const pressed = node as unknown as MaybeControl;

  if (!pressed || !pressed.closest) {
    return;
  }

  const row = pressed.closest(ROWS);

  if (row) {
    fromPeer = false;
    cursor = row.getAttribute('data-task-id') || '';
    cursorEl = row;
    paint();

    return;
  }

  // ⚠️ AND A PRESS ON A PEER SAYS SO, so the paint that follows knows
  // which drawing to light. `data-panel-task` has NOT been stamped yet at
  // this point — `TaskPanelHost` writes it when the panel renders
  // (`TaskPanelHost.tsx:1928`), which is a fetch away; task-drawer.js used
  // to do the same job and is gone (round 5) — so this repaint is only
  // clearing what was there; the MutationObserver below is what paints the
  // answer, with the flag already set.
  //
  // ⚠️ AND NOTHING ELSE ON THE PAGE MOVES IT. A press on the background,
  // on a card's heading, on the rail — none of those opens a panel, and
  // treating one as "opened from elsewhere" would drop `is-open` off a row
  // that is legitimately open.
  if (pressed.closest(PEERS)) {
    fromPeer = true;
    paint();
  }
}

/**
 * Publish the namespace, then wire the document.
 *
 * ⚠️ AT MODULE SCOPE AND NOT IN AN EFFECT, because `note-cursor.js` reads
 * `window.TasksRowCursor` while answering a keystroke and `web/noteCursor.ts`
 * evaluates this module immediately before it. The six pure helpers are
 * assigned BEFORE the DOM guard, which is where the file this replaced put
 * them and the reason `web/seams.ts` types `putOn` as the optional member of
 * an already-optional object.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/drag/engine.ts`, `web/liveSave.ts` and
 * `web/chrome/flashStore.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  const host = window as unknown as RowCursorHost;

  // Exported BEFORE the wiring, so a document with no listeners still gets the
  // helpers. Assigned onto whatever is already there, the way shortcuts.js
  // still shares its namespace (`window.TasksShortcuts = window.TasksShortcuts
  // || {}`, `web/shortcuts.ts:171`) — task-drawer.js did the same before
  // round 5 deleted it.
  host.TasksRowCursor = host.TasksRowCursor || {};
  host.TasksRowCursor.step = step;
  host.TasksRowCursor.isNavigable = isNavigable;
  host.TasksRowCursor.isPlainArrow = isPlainArrow;
  host.TasksRowCursor.consumesArrows = consumesArrows;
  host.TasksRowCursor.isTextEntry = isTextEntry;
  host.TasksRowCursor.opensOnEnter = opensOnEnter;

  wire(host);
}

/**
 * Everything past the DOM guard — the listeners, the door and the observer.
 *
 * ⚠️ A FUNCTION BECAUSE A MODULE HAS NO `return`. The file this replaced was
 * an IIFE and bailed out with one (`if (!document.addEventListener ||
 * !document.querySelector) { return; }`) after publishing the pure helpers;
 * the guard, what it protects and what it leaves behind are unchanged.
 */
function wire(host: RowCursorHost): void {
  const doc = document as unknown as MaybeDelegating;

  if (!doc.addEventListener || !doc.querySelector) {
    return;
  }

  // opensOnEnter() is defined above, with the other pure helpers this file
  // exports before the DOM guard — see its own docblock for why.

  document.addEventListener('keydown', function (event: KeyboardEvent) {
    const key = String(event.key || '');

    if (key !== 'ArrowDown' && key !== 'ArrowUp') {
      return;
    }

    if (!mayMove(event)) {
      return;
    }

    const target = step(rows(), currentRow(event.target), key === 'ArrowDown' ? 1 : -1);

    if (!target) {
      return;
    }

    // The pane scrolls on an arrow by default, which is the reader losing
    // their place at the moment they asked to move one row.
    event.preventDefault();
    land(target);
  });

  // ⚠️ THIS WAS "THE OTHER HALF" OF Enter-TO-OPEN, FOR A ROW THAT COULD NOT
  // TAKE FOCUS ITSELF — see opensOnEnter(). Every Blade row used to have
  // this key answered instead by task-drawer.js's own document-level
  // listener off the focus land() gave it; that listener is gone with the
  // file (round 5), and no Blade row has existed since well before that
  // (`:19-29` above). This is now the ONLY listener answering Enter-to-open
  // in this product, so opensOnEnter() answers a FOCUSED row too — see its
  // own docblock for the branch and for what still declines.
  document.addEventListener('keydown', function (event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    // The same "no modifier" courtesy isPlainArrow() already gives the
    // arrows — Ctrl/Cmd+Enter, Shift+Enter and Alt+Enter are the
    // browser's or another control's, never a plain press asking to open
    // something.
    if (!isPlainArrow(event)) {
      return;
    }

    // A control this key already belongs to has said so — a native
    // `<button>`/`<a>` answers its own Enter by dispatching a `click`
    // first, which is not this list's to answer a second time underneath it.
    if (event.defaultPrevented) {
      return;
    }

    // A post-it's own rename box or heading, never this list's.
    if (inPostIt(event.target)) {
      return;
    }

    // ⚠️ THE SAME QUESTION consumesArrows()'s OWN HEADER SAYS AN ARROW
    // MUST NOT ASK — but Enter is the opposite case: a one-line search
    // field has no vertical arrow to consume and correctly lets ↓ pass
    // through, yet Enter typed into that same field must still be the
    // field's, never this list's. isTextEntry() is `TasksShortcuts.
    // isTyping()`'s question, answered without loading it.
    if (isTextEntry(event.target) || elsewhereIsOpen()) {
      return;
    }

    if (!opensOnEnter(rowFor(cursor), document.activeElement)) {
      return;
    }

    // Space scrolls the page by default, which here would be the reader
    // losing their place at the moment they asked to open something; held
    // down it goes on scrolling, so this stands even on repeat.
    event.preventDefault();

    // ⚠️ A HELD KEY IS ONE OPEN, NOT THIRTY — the same guard
    // task-drawer.js's own Enter/Space listener used to keep, for the same
    // reason: open() is not idempotent, and thirty identical GETs is what
    // resting a thumb on the key used to cost there, before round 5 deleted
    // the file this guard was ported from.
    if (event.repeat) {
      return;
    }

    if (host.TaskDrawer && host.TaskDrawer.open) {
      host.TaskDrawer.open(cursor);
    }
  });

  // ⚠️ EXPORTED BECAUSE A REACT ROW'S PRESS NEVER REACHES THE LISTENER BELOW.
  // react-native-web's `PressResponder` calls `stopPropagation()` on the
  // click it synthesises, unconditionally — measured on page 6 as capture 1,
  // bubble 0 — so a handler bound to `document` cannot be reached from a
  // Tier A row however it is written. The container calls this from the row's
  // own `onPress` instead. It is the inverted bridge `openRowMenu` already
  // is: this module keeps the state and the rule, and React asks.
  //
  // ⚠️ AND IT IS DELIBERATELY NOT A SECOND WAY TO SET THE CURSOR. There is
  // no `putOn(id)` and no `clear()`: the door takes an element, so the two
  // callers cannot come to disagree about which drawing a press meant.
  //
  // ⚠️ ONTO THE PUBLISHED OBJECT, NOT A SECOND ONE. `host.TasksRowCursor` is
  // assigned above this call and never reassigned, so the object `seams.ts`'s
  // `putCursorOn()` reaches is the same one the six helpers are on.
  const published = host.TasksRowCursor as RowCursorApi;

  published.putOn = putOn;

  // ⚠️ A PRESS PUTS THE CURSOR WHERE IT LANDED, whatever it landed on. The
  // reader who clicks the fourth row and then presses Down means the fifth,
  // not the second — and that has to hold for a click on a CELL as much as on
  // the row's dead space, so this listens for every press inside a row and
  // does not care whether the drawer opened.
  document.addEventListener('click', function (event: MouseEvent) {
    // ⚠️ READ OFF THE TARGET WITHOUT A NULL CHECK, EXACTLY AS BEFORE. The
    // shape is non-nullable on purpose: a `null` target would throw here the
    // way it always has, rather than being quietly swallowed by a guard this
    // listener never had. `putOn()` below takes the nullable case, which is
    // where a caller can legitimately hand one over.
    const pressed = event.target as unknown as { closest?: (selector: string) => Element | null };

    if (!pressed.closest) {
      return;
    }

    // ⚠️ THE PANEL IS NOT A DRAWING OF THE PAGE. Its own sub-task rows carry
    // `data-task-id`, and a press on one asks the panel for that sub-task —
    // which the list behind may well be drawing as a row of its own, and
    // which this file should go on claiming. Fenced off before putOn() is
    // asked anything, so neither of its two tests can read a press inside
    // the panel as a press on the page.
    //
    // ⚠️ AND THE FENCE IS THIS LISTENER'S, NOT THE DOOR'S. This one hears
    // every press in the document and has to decide which of them are the
    // page's; putOn()'s caller is a row saying "I was pressed", which is
    // not a question about where the press landed.
    //
    // ⚠️ THROUGH `panelNode()`, not `closest()` on a selector.
    // `closest('#tasks-drawer')` is the spelling mayMove() had and must
    // never regain — UIkit focuses the off-canvas container itself, so
    // fencing the ARROWS there killed the whole feature — and a second,
    // legitimate use of the same string here would put that literal back
    // in this file for a grep to find and a reader to misread.
    //
    // ⚠️ ASKED AGAIN HERE, NOT THE ELEMENT THIS FILE HELD ONCE ABOVE. A
    // press can land after the React panel has mounted even though
    // nothing had one open when this listener was wired, so the node
    // fencing it off has to be whichever one exists at the moment of the
    // press, not whichever existed when the module first evaluated.
    const panel = panelNode();

    if (panel && panel.contains(event.target as Node)) {
      return;
    }

    // ⚠️ AND NEITHER IS A DIALOG DRAWN OVER THE PAGE, FOR THE PANEL'S OWN
    // REASON. The quick-search box draws result rows wearing the same
    // `data-task-row` + `data-task-id` a list row wears — `ROWS` matches
    // them, deliberately, because `web/menu/row.ts` resolves a result's ⋯
    // through that pair — so a press on one used to be read here as a press
    // on the page: `cursor` took that task's id and `rowFor()` handed the
    // paint to the FIRST drawing in document order, which is the row on the
    // page behind the backdrop. The reader pressed something in a dialog and
    // a list they could not see moved. `elsewhereIsOpen()` fences the KEYS a
    // few functions up; this listener is the one path that never asks it.
    //
    // ⚠️ AND IT IS `closest()`, NOT "IS A DIALOG OPEN". A press on the page
    // while a dialog is up is impossible (the sweep marks every other
    // `<body>` child `inert`) but a press inside the dialog is the whole
    // point, so the question is which side of the backdrop the press landed
    // — the same question `panelNode().contains()` above asks of the panel.
    const pressedIn = pressed.closest(overPage());

    if (pressedIn) {
      return;
    }

    putOn(event.target as Element);
  });

  // ⚠️ WATCHED ON THE BODY, NOT ON ONE NODE, AND THAT IS THE WHOLE POINT.
  // An observer has to be told what to watch, and `panelNode()` answers
  // `null` for the life of an Inertia page at the moment this file runs:
  // the vanilla drawer used to be in the markup before any script — no
  // document has one now (`:19-29` above) — but the React panel's root is
  // still portalled in when a row is pressed and taken out again when it
  // closes. A node captured here would therefore observe nothing on Home
  // and /search forever, and the `is-open` a row wears while its task is
  // showing would never follow the panel as it swaps.
  //
  // ⚠️ TWO `observe()` CALLS ON ONE OBSERVER, WITH DIFFERENT DEPTHS, AND
  // THEY MERGE. `childList` is SHALLOW — only <body>'s own children, which
  // is where a portal lands and is a list that changes a handful of times
  // a session — because `childList` with `subtree` would call paint() on
  // every node this product ever adds anywhere. The attribute half needs
  // `subtree` regardless of nesting depth: `attributes: true` alone only
  // watches the TARGET node's own attributes, and `data-panel-task` is
  // written on the portal root, a child of `<body>`, never on `<body>`
  // itself — the vanilla drawer this once justified was nested deeper
  // still, but even the React root's one shallow attribute needs it just
  // the same. `attributeFilter` keeps the cost to the one attribute the
  // host writes.
  if (typeof host.MutationObserver === 'function' && document.body) {
    const watcher = new host.MutationObserver(paint);

    watcher.observe(document.body, { childList: true });
    watcher.observe(document.body, {
      attributes: true,
      subtree: true,
      attributeFilter: ['data-panel-task']
    });
  }

  // ⚠️ AND AFTER A REDRAW. view-refresh.js swaps the view root for a fresh
  // one — a drag, a live update, a filter — and every class this file wrote
  // goes with the old rows. The event bubbles to the document, so this needs
  // to know nothing about which of the four views was redrawn.
  document.addEventListener('tasks:view-redrawn', paint);

  paint();
}
