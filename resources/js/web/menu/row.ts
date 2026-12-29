/**
 * The right-click menu on a task.
 *
 * Every view in this product draws the same task differently — a card, a row, a
 * chip on a day, a bar on a timeline — and until now each of them offered a
 * different subset of what you can do to it. The menu is one answer in all four
 * places, bound the way the drawer is: to `data-task-id`, on the shared
 * `OPENERS` selector — plus the drawer's own sub-task rows, which are the fifth
 * way a task is drawn and the only one a click does not open. See
 * `MENU_TARGETS`.
 *
 * ⚠️ IT IS NOT MOUSE-ONLY. Three ways in, because a menu reachable one way is
 * a menu most people never find:
 *
 *  - right-click, which browsers also fire for the Menu key and Shift+F10, so
 *    the keyboard path costs nothing;
 *  - a long press, which is what a right-click IS on a touch screen — except on
 *    a drag grip, where a finger held still is a drag that has not moved yet
 *    rather than a request for a menu (see HANDLES);
 *  - arrow keys and Enter once it is open, with focus trapped in it and Escape
 *    to leave.
 *
 * ⚠️ WHAT IT OFFERS IS WHAT THE READER MAY DO. The edit-level items are drawn
 * against `data-can-edit` on the item — every row every view draws sets it
 * alongside `data-task-id`, so `stateOf()` never has to guess. That is
 * presentation: each endpoint refuses regardless, and this must never be the
 * thing enforcing it.
 *
 * ⚠️ A WRITE ASKS THE SERVER AGAIN. Every view here is server-rendered, and a
 * duplicate, a conversion or a completion changes where a task belongs — its
 * column, its group, its shape. Patching the DOM would leave four views' worth
 * of rules to keep in step with the server's; asking has one.
 *
 * ⚠️ AND ASKING IS NOT RELOADING, though it was for as long as this file
 * existed. `window.location.reload()` is a request for the whole document to
 * get one element redrawn: it costs the reader their scroll position — the
 * calendar's, which is a whole month — every section they had folded, every
 * branch they had opened, the rows they had picked, and the search box they had
 * typed into. view-refresh.js asks the SAME url for the SAME page and swaps the
 * view's own element for what comes back, which is the identical server truth
 * with none of that thrown away; each module puts its own state back on
 * `tasks:view-redrawn`. The reload is what happens when that cannot be done —
 * offline, an expired session — and on the three screens that deliberately load
 * no refresher (the planner, search, and the task's own page). See thenReload().
 *
 * ⚠️ EXCEPT IN THE DRAWER, which is the one place a task is drawn by script.
 * Reloading the page under an open panel throws the reader out of the task they
 * are working in to show them a change to one of its rows, so a write from a
 * sub-task row asks the drawer to refresh instead — which re-fetches the panel
 * AND repaints the list behind it. See thenReload().
 *
 * ⚠️ TWO OF THE ROWS OPEN A PANEL OF THEIR OWN: "Convert to" and, on the two
 * views whose task draws no priority control, "Priority". Which panel a row
 * opens is the name in its `data-menu-submenu`, looked up in SUBMENUS — the two
 * halves that need to agree (drawing the flyout, and the keystroke that opens
 * it) read the same table rather than each naming "convert".
 *
 * ⚠️ A SUBMENU IS A SECOND PANEL BESIDE THE FIRST, not the first one redrawn.
 * "Convert to" used to REPLACE the menu's contents, which is the one shape a
 * chevron does not promise: the row says "there is more to the right of this",
 * the whole list changed instead, and the way back was Escape — closing
 * everything. The flyout opens on hover, on click, on Enter and on ArrowRight;
 * ArrowLeft and Escape close it and put focus back on the row it came from. See
 * openSub().
 *
 * ⚠️ EXCEPT ON A PHONE, where the menu is a sheet at the bottom of the screen
 * and there is no hover to open a flyout with, nor room beside it to put one.
 * There the submenu covers the sheet, which is what the old swap did — see
 * isSheet().
 *
 * ⚠️ THE KEYS IN THE MENU ARE THE MENU'S OWN. Space completes, Backspace
 * deletes, and the rest are drawn on the right of each row so they are learnt
 * by reading rather than by documentation. They fire only while the menu is
 * open, and only for a row THIS menu drew — which is what keeps them inside the
 * same permission answer as everything else here (see SHORTCUTS).
 *
 * Pure helpers hang off window.TasksMenu for the Node tests.
 *
 * ⚠️ A LIFT, NOT A FULL PORT, AND `task-drawer.js` IS THE REASON. That file is
 * still vanilla and reads `window.TasksMenu` in fourteen places: its own
 * actions panel offers the same "Convert to" rows through `convertItems()`,
 * `parentOptions()` and `applyConvert()`, reaches the other acts through this
 * file's one dispatcher (`act()`), and its comment form borrows `copyLink()`.
 * So the global stays. It is published from MODULE SCOPE and not from an
 * effect, because those fourteen reads happen at use time on documents this
 * module is loaded onto by the layout entry rather than imported by anybody —
 * and the published object is annotated off `web/seams.ts`'s own `TasksMenu`
 * interface, so the seam and this module drifting apart is a build failure
 * rather than a ⋯ that silently does nothing. {@see TaskMenuApi}.
 *
 * ⚠️ `web/menu/`, AND THE DIRECTORY NAME IS A TEST'S RESOLVER RATHER THAN A
 * PREFERENCE. `EveryViteEntryExistsTest`'s walker answers a `'./X'` specifier
 * with `X/index.*` alone once a directory `X/` exists beside `X.ts`, which is
 * how `73f499ed` turned `web/rowCursor.ts` into an orphan its four importers
 * could not reach. Nothing under `resources/js/web` is called `menu.ts`, so
 * this stem is free — and it leaves room for `web/noteMenu.ts` to become
 * `web/menu/note.ts` when its turn comes.
 *
 * ⚠️ ONE FILE, AND THE SPLIT IS REFUSED BY THE TESTS RATHER THAN BY TASTE.
 * `tests/js/tasks-menu.test.mjs` evaluates this module beside `agenda.js`,
 * with `window.TasksQuickAdd` stubbed from the real `RANKS` in
 * `ui/app/quickAdd/quickAddCalc.ts` — round 4b-ii (2026-09-18) deleted
 * `web/quickAdd/box.ts`, which this harness used to evaluate whole instead
 * and let publish that global itself; `tasks-notes.test.mjs` evaluates it
 * beside `web/rich/editor.ts` and `note-postit.js`; `tasks-drawer-actions.test
 * .mjs` evaluates it beside `task-drawer.js`. All three go through
 * `tests/js/helpers/typescript.mjs`, which strips types and runs the result
 * under `new Function` — and type erasure blanks a TYPE, not a value import, so
 * a second module here would be a bare `import` inside that body: a SyntaxError,
 * and three suites that stop testing the real thing. Same reason `t` below is a
 * bare `PijuT` rather than an import of `web/t.ts`.
 */

import type { TasksMenu } from '../seams';

/**
 * Who can answer "Plan time…" right now — `planTime()` asks this at PRESS
 * time, never at load. Replaces `window.TasksAgenda.planFor`, which
 * `resources/js/app/agenda.js` never actually installed; see `web/planFor.ts`.
 *
 * ⚠️ ONE LINE, AND BRACES, AND SINGLE QUOTES. Four `.mjs` harnesses in
 * `tests/js` evaluate this file under `new Function` through
 * `tests/js/helpers/typescript.mjs`'s `browserScript()`, which BLANKS a value
 * import matching exactly `^import \{…\} from '…';$` and leaves it to the
 * harness to hoist that dependency's own source into the same body. Split this
 * across lines, or double-quote the specifier, and every one of them becomes a
 * SyntaxError instead of a failed assertion.
 */
import { readAgendaPlanFor } from '../planFor';

/**
 * The two halves of "which dialog is this ⋯ inside, and how is it put away" —
 * see `leaveModal()`. Same one-line/braces/single-quote rule as the import
 * above, and the same bargain with the four `.mjs` harnesses: each of them
 * hoists `web/chrome/overlayInert.ts` through `preludeOf()` beside
 * `web/planFor.ts`.
 */
import { closeOverlayAround, OVERLAY_ROOTS } from '../chrome/overlayInert';
import { offer as offerWords, offerCompleteChildren } from '../undo';

// The product's own strings, published by resources/js/lang/store.js when
// the layout's locale entry runs. ⚠️ NO ENGLISH FALLBACK: a key with no
// translation comes back AS THE KEY, exactly as `__()` answers on the
// server. The layer this replaces took a fallback, so a string that resolved
// to nothing produced a plausible English sentence and looked like a working
// feature -- which is what it had been doing for every string, on every
// page, in every locale, because `window.t` was defined nowhere here.
//
// ⚠️ A BARE `PijuT`, NOT AN IMPORT OF `web/t.ts` — the reason this file's own
// docblock gives for staying in one piece. `web/schedule/picker.ts` carries
// the same note for the same harnesses; `web/quickAdd/box.ts` used to as
// well, until round 4b-ii (2026-09-18) deleted it — its React replacement,
// `web/chrome/quickAddStore.ts`, takes the words as a prop instead and has
// no bare `PijuT` to carry the note.
declare const PijuT: undefined | ((key: string, params?: Record<string, string | number>) => string);

const t: (key: string, params?: Record<string, string | number>) => string =
  typeof PijuT === 'function' ? PijuT : function (key: string): string { return key; };

/**
 * Every `window.Tasks*` this file reads, at the signature its own call sites
 * use.
 *
 * ⚠️ EVERY MEMBER IS OPTIONAL BECAUSE EVERY ONE IS FEATURE-DETECTED. This menu
 * is on every document in the product and the modules below are loaded per
 * view — the block editor on two screens, the planner on one, the file preview
 * on Home — so "absent" is the normal case for most of them and the guards in
 * this file are what a missing row is drawn from. An interface that declared
 * them present would delete those guards by making them look redundant.
 *
 * ⚠️ TYPED OFF THE CALL SITES IN THIS FILE, which is the one place a seam's
 * shape may be read from a caller: these are not `web/seams.ts`'s interfaces
 * and must never be confused with them. Where a module has an interface of its
 * own in `seams.ts`, that file's is the contract and this is what THIS file
 * asks of it.
 */
interface MenuWindow {
  TasksMenu?: TaskMenuApi;
  TasksListNest?: { offer?(element: Element): NestOffer | null; apply?(id: string | number, way: 'in' | 'out'): void };
  TasksBlockRepeat?: { ask?(request: { editing: boolean; rule: string }): Promise<Record<string, unknown> | null> };
  TasksEventDetail?: { open?(id: string): void; safeUrl?(url: string): string | null; setHidden?(id: string, hidden: boolean): void };
  TasksPlanner?: { planNextSlot?(on: Element): void };
  TasksPlanAt?: { open?(on: Element): void };
  TasksFilePreview?: { showRow?(on: Element): void };
  TasksDeleteDialog?: { ask?(id: string | number): Promise<'delete' | 'promote' | null> };
  /**
   * ⚠️ `body` IS `string | string[]`, AND THAT IS READ OFF THE MODULE RATHER
   * THAN OFF THIS FILE'S COMMONEST CALL. `web/chrome/confirmStore.ts:32-43`
   * declares it so, and says why — "Joined into one paragraph with `' '`, the
   * same as `confirm-dialog.js`". This file uses both spellings: a string at
   * convertToNote()/convertToSpace(), an array at askAboutBlockRemoval() and
   * askAboutSeriesStop(). `web/seams.ts`'s own `ConfirmDialog` says `string`
   * alone and is wrong about the module it claims to be typed off — see the
   * note left on it.
   */
  TasksConfirm?: {
    ask(request: {
      title: string;
      body?: string | string[];
      costs?: string[];
      confirm: string;
      tone?: 'danger';
      icon?: string;
    }): Promise<boolean>;
  };
  /**
   * `window.TasksPrompt.ask(options)` — published by
   * `web/chrome/promptStore.ts` at import time, and drawn by
   * `web/chrome/PromptDialogHost.tsx`, which `web/chrome/Shell.tsx` mounts on
   * every Inertia page. It reads eleven keys; these are the seven this file
   * sends.
   *
   * ⚠️ THIS USED TO SAY "{@see resources/js/app/prompt-dialog.js}'s own
   * `ask(options)`, which is still vanilla", AND THAT FILE IS DELETED — phase
   * 8 part 2b round 4a, 2026-09-17. The three seams above it
   * (`TasksBlockRepeat`, `TasksEventDetail`, `TasksDeleteDialog`) crossed in
   * the same change. Nothing about the shape below moved: this file still
   * feature-detects each name on `window` at press time, which is exactly why
   * the crossing was invisible to it — and exactly why a stale "still vanilla"
   * here would have sent the next reader to a file that is not there.
   */
  TasksPrompt?: {
    ask(request: {
      title: string;
      body?: string;
      label?: string;
      value?: string;
      readonly?: boolean;
      confirm: string;
      icon?: string;
    }): Promise<string | null>;
  };
  TasksFlash?: {
    say?(message: string, status?: string, options?: { pos?: string; timeout?: number; link?: FlashLink }): unknown;
    set?(message: string, status?: string, link?: FlashLink): boolean;
  };
  TasksViewRefresh?: { refresh?(): Promise<unknown> };
  /** `web/readerFlags.ts`: the reader's own pins and holds, and core's snooze days from their today. */
  TasksReaderFlags?: {
    of(id: string | null): { pinned: boolean; held: boolean };
    snoozeDays(): { tomorrow: string; weekend: string; nextWeek: string };
    note(id: string, flags: { pinned_at: string | null; snoozed_until: string | null; parked_at: string | null }): void;
  };
  TasksTaskUndo?: { offer?(taskId: string | number): void; remember?(taskId: string | number): boolean };
  TasksTimeAmount?: { parse?(typed: string): number | null };
  TasksShortcuts?: { isTyping?(target: unknown): boolean };
  TasksQuickAdd?: { RANKS?: Rank[] };
  TasksDrawer?: { close?(): void };
  TaskDrawer?: {
    open?(id: string | number): void;
    openBoards?(id: string | number): void;
    reload?(options?: { quiet?: boolean }): void;
    dismissIf?(id: string | number): void;
  };
  TaskCreate?: {
    composeIn?(column: Element, after: Element | null): void;
    composeBeside?(card: Element, above: boolean): void;
    newToken?(): string;
  };
  // ⚠️ `UIkit?: { modal?… }` WAS HERE AND IS GONE (round 5). Its one reader
  // was `leaveModal()`'s fallback, which could no longer be reached once
  // `openMenu()` stopped resolving `current.modal` through `.uk-modal` — see
  // that function's own docblock. The tooltips this file draws are
  // `data-tip` markup (`web/tooltip.ts`), never called.
}

/**
 * The window, where there is one.
 *
 * ⚠️ THE OLD IIFE'S `window` PARAMETER, UNDER ANOTHER NAME. `tests/js` evaluates
 * this module through `new Function('window', 'document', 'fetch', …)`, so the
 * bare `window` below is the harness's stub there and the real one in a browser
 * — exactly as it was when this file was a script.
 *
 * ⚠️ `{}` UNDER SSR RATHER THAN A THROW, which is `web/offline/offline.ts:340`'s
 * rule and deliberately NOT what `web/quickAdd/box.ts` did, before round 4b-ii
 * (2026-09-18) deleted it. That file wrote `window as unknown as …` at module
 * scope and then guarded its publisher with `typeof window !== 'undefined'`
 * near its foot — but the binding had already thrown a `ReferenceError` by
 * then, so the guard could never fire and the comment above it described
 * protection the file did not have. The empty object costs
 * one comparison, makes the guard at the foot of THIS file mean what it says,
 * and needs no `?.` on the hundred reads below: every `win.TasksX` answers
 * `undefined`, every feature detect in this file fails closed, and `wire()` is
 * never reached. {@see TheSsrBundleNeedsNoBrowserTest}.
 */
const win = (typeof window === 'undefined' ? {} : window) as unknown as Window & MenuWindow;

/** One row of the panel, as an items builder describes it. */
interface Item {
  action?: string;
  label?: string;
  icon?: string;
  danger?: boolean;
  submenu?: string;
  separator?: boolean;
  /**
   * A translation KEY for the reason, never a sentence — see REFUSALS.
   *
   * ⚠️ NULLABLE, BECAUSE THE INDENT ROW IS DRAWN EITHER WAY. itemsFor() passes
   * `state.nest.why` straight through, which is null when the indent is fine —
   * and row() asks `if (item.disabled)`, so null and absent draw the same row.
   */
  disabled?: string | null;
  current?: boolean;
  priority?: string;
  /** The date strip: one group of icon-only buttons, never a row. */
  quick?: Item[];
}

/**
 * What `window.TasksListNest.offer()` answers about one row of a list.
 *
 * ⚠️ TWO FIELDS, AND THEY ARE NOT `indent`/`outdent`. The publisher is
 * `web/app/mine/rowDrag.ts:1016` and the shape is `MineNestOffer`
 * (`web/app/mine/mineRowOrder.ts:241-246`): `why` is the `js` key for a REFUSED
 * indent and null when the indent is fine — so it is drawn on the row and the
 * row is greyed — and `out` is simply whether the task is nested at all.
 * Declared here rather than imported, because what crosses is the global and
 * not the module; `MenuWindow` above is the same rule.
 */
interface NestOffer {
  why: string | null;
  out: boolean;
}

/**
 * What `stateOf()` reads off a task row.
 *
 * ⚠️ `on`, `modal` AND `inDrawer` ARE THE OPENERS', NOT `stateOf()`'s. Every
 * opener in this file hangs the element it was given, the modal it was inside
 * and whether it was in a panel onto the state it has just built — see
 * openMenu(). They are optional because the state a pure test builds by hand
 * has none of them, which is the whole point of the split; `act()`'s own
 * docblock spells the same three out for the drawer, which builds one by hand
 * too.
 */
interface TaskState {
  id: string | null;
  canEdit: boolean;
  done: boolean;
  type: string;
  priority: string;
  quickDates: boolean;
  ranks: boolean;
  place: boolean;
  planTime: boolean;
  /** `book` token + a PlanAt host mounted: "Book a time…" on a list row. */
  book?: boolean;
  /** The reader's pin on this task (`readerFlags()`). */
  pinned?: boolean;
  /** The reader snoozed or parked this task (`readerFlags()`): Snooze becomes "Back to my lists". */
  held?: boolean;
  /** The row draws a read-only title that renames on F2 (`MineListRow`) — touch has no double-click. */
  renames?: boolean;
  nest: NestOffer | null;
  on?: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/** What `blockStateOf()` reads off a time block. {@see TaskState} for `on`. */
interface BlockState {
  block: string;
  done: boolean;
  open: string;
  task: string;
  taskDo: boolean;
  focus: string;
  recurrence: string;
  repeat: string;
  editor: boolean;
  on?: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/** What `eventStateOf()` reads off a meeting. {@see TaskState} for `on`. */
interface EventState {
  event: string;
  url: string;
  hidden: boolean;
  panel: boolean;
  on?: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/** What `planStateOf()` reads off a backlog row. {@see TaskState} for `on`. */
interface PlanState {
  plan: string;
  open: string;
  focus: string;
  slot: boolean;
  at: boolean;
  on?: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/** What `fileStateOf()` reads off a file row. */
interface FileState {
  file: string;
  open: string;
  task: string;
  kind: string;
  on: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/** What `columnStateOf()` reads off a board column. */
interface ColumnState {
  column: Element | null;
  canEdit: boolean;
  on?: Element;
  modal?: Element | null;
  inDrawer?: boolean;
}

/**
 * Whichever of the six a menu is currently about.
 *
 * ⚠️ THE ORDER IS THE OPENERS' OWN, not alphabetical: a task, a time block, a
 * planner backlog row, a file row, a calendar event and a board column — which
 * is the order `run()` peels them off in, and the order the `contextmenu`
 * listener asks about them in. `current` holds one of these and `run()` reads
 * it before it knows which, which is why the union has a name at all.
 */
type MenuState = TaskState | BlockState | PlanState | FileState | EventState | ColumnState;

/** `shortcutFor()`'s answer: a token to match on, and a hint to draw. */
interface Shortcut {
  token: string;
  hint: string;
}

/**
 * One of the four priority ranks `web/chrome/quickAddStore.ts` publishes onto
 * `window.TasksQuickAdd.RANKS` — `web/quickAdd/box.ts` did this until round
 * 4b-ii (2026-09-18) deleted it.
 */
interface Rank {
  value: string;
  icon: string;
}

/** `rankWrite()`'s answer: a url and a body, or null for "no change". */
interface RankWrite {
  url: string;
  payload: { priority: string };
}

/** One flyout, as SUBMENUS describes it. */
interface Submenu {
  label(): string;
  items(state: TaskState): Item[];
}

/** The action a flash may carry beside its sentence. */
interface FlashLink {
  label: string;
  href?: string;
  action?: string;
}

/** `parts()`'s answer — a sentence, and a link beside it where there is one. */
interface Told {
  message: string;
  link?: FlashLink;
}

/**
 * A node a press landed on.
 *
 * ⚠️ DECLARED BECAUSE `lib.dom` MAKES THE FEATURE DETECT IMPOSSIBLE.
 * `event.target` is a bare `EventTarget` — no `closest`, no `classList`, no
 * `getAttribute` — and every handler in this file already guards on the member
 * it is about to use, because a press can land on a text node or on the
 * document itself. The optional markers are those guards, typed.
 */
interface PressedNode {
  closest?<E extends Element = HTMLElement>(selector: string): E | null;
  getAttribute?(name: string): string | null;
  hasAttribute?(name: string): boolean;
  classList?: DOMTokenList;
  tagName?: string;
  isContentEditable?: boolean;
  matches?(selector: string): boolean;
}

/**
 * The one shape a `response.json()` body is read through; `fetch` offers none
 * of its own, and every endpoint in this product answers `{success, error, …}`.
 */
interface Answer {
  success?: unknown;
  error?: unknown;
  [key: string]: unknown;
}

/**
 * An `Error` carrying the status the server refused with. {@see post}, which
 * puts it there, and {@see withReason}, which is the one reader.
 */
interface Refusal extends Error {
  status?: number;
}

/**
 * What a click OPENS.
 *
 * ⚠️ SHRUNK BY THIS FILE'S OWN DEAD-CODE SWEEP, phase 8 round 6 (2026-09-18).
 * This used to read `.tasks-card, .tasks-row, .tasks-calendar-item
 * [data-task-id]` — the same string `task-drawer.js` declared in its own
 * `OPENABLE`, back when a Blade board and list wore `.tasks-card` and
 * `.tasks-row`. `task-drawer.js` is gone (round 5, 2026-09-18) and so are
 * the views: `resources/views/app/` holds four email templates and nothing
 * else, and no React row can wear a class at all — `@piju/ui` exposes no
 * `className` — so neither class was ever going to come back. Checked with a
 * positive control (a live Blade class, `pb-card`, greps clean;
 * `.tasks-card`/`.tasks-row` do not, anywhere in `resources/views` or in a
 * React `className=`).
 *
 * `.tasks-calendar-item[data-task-id]` is the one member still live:
 * `TimelineHost.tsx`'s `UndatedItem` — a `resources/js/web/` (Tier B)
 * component, not an `@piju/ui` one, so `className=` is available to it —
 * renders it on the timeline's undated lane, paired with `data-task-id`.
 */
const OPENERS = '.tasks-calendar-item[data-task-id]';

/**
 * And every other way a task is drawn that OPENERS does not cover: the
 * drawer's own sub-task rows, the search modal's result rows, the Home
 * page's "Today" rows and its event cards. A task is a task regardless of
 * which of the four views drew it, and the menu offering nothing on three of
 * them was the gap this set closes.
 *
 * ⚠️ FOUR CLASS-PAIRED ENTRIES DELETED HERE, phase 8 round 6 (2026-09-18):
 * `.tasks-subtask[data-task-id]`, `.tasks-search-result-row[data-task-id]`,
 * `.tasks-today-row[data-task-id]` and `.tasks-home-event-row[data-task-id]`.
 * Each paired a Blade class with the identity attribute, and no Blade view
 * renders `data-task-id` any more (`resources/views/app/` is four email
 * templates) — so every one of the four was already unreachable. The search
 * entry had been flagged dead since round 4b-i and left in "for the CSS
 * sweep"; this sweep is the JS half of that and takes the other three with
 * it, on the same evidence: `TaskDetailView.tsx` (subtasks),
 * `SearchOverlay.tsx`, `TodayRow.tsx` and `HomeEventRow.tsx` are all React
 * now, and every one of them marks its row with the class-less opt-in below
 * instead — `[data-task-row][data-task-id]`, or `[data-today-row]
 * [data-task-id]` for the Today card. Nothing lost: those two entries
 * already matched every one of these rows.
 */
const MENU_TARGETS = OPENERS
  // ⚠️ THE ONE ENTRY THAT NAMES NO CLASS, AND IT IS AN OPT-IN, NOT A
  // WIDENING. `[data-task-id]` alone appears on nodes all over this product
  // that are not rows and have no menu to offer. But a React row carries NO
  // class at all — `@piju/ui` exposes no `className` — and page 6 shipped
  // with right-click and long-press dead on every task row because of it.
  // `data-task-row` is a mark a React row puts on itself to say "I am one of
  // these", which is what a class used to say.
  + ', [data-task-row][data-task-id]'
  // ⚠️ AND THE TODAY CARD'S OWN SPELLING, WHICH IS NOT `data-task-row` AND
  // MUST NOT BECOME IT. Its React row carries `data-today-row`, kept out of
  // `data-task-row` deliberately, because `web/cursor/row.ts` forks on
  // exactly that attribute — `ROWS` walks with the arrows, `PEERS` does not,
  // and a clock is not a list. Without this line the ⋯ and the right-click
  // on a React Today task row found no target at all.
  + ', [data-today-row][data-task-id]';

/**
 * And the one drawn thing in this product that is not a task at all.
 *
 * ⚠️ A SEPARATE SET, RESOLVED FIRST, NEVER A MEMBER OF MENU_TARGETS. A
 * time block is the reader's own plan against the clock — no priority, no
 * assignee, no kind, no space, no bin — so almost every row above is
 * meaningless on one, and the three that are not mean different things.
 * Keeping the two sets apart is also what keeps the identity rule honest:
 * a block carries `data-block-id` and never `data-task-id`, precisely so
 * that the drawer, calendar-dnd.js, calendar-span.js, list-dnd.js,
 * resort.js, the row cursor and every other binder of that attribute walk
 * past it. This file is the one place that knows both, and it routes
 * on which attribute is present rather than trying one and falling back —
 * a fallback is how a block's Remove would one day post to a task's
 * /delete.
 *
 * ⚠️ TWO SPELLINGS, ONE RULE — the agenda's chip and Home's "Today" row.
 * Both are a block drawn against a clock and both are asked the same four
 * things; what differs is only which element the server hung the identity
 * on. blockStateOf() reads `data-block-id`/`data-block-open`/
 * `data-block-focus` and nothing else, so it needed no change at all to
 * serve the second — which is the whole argument for the attribute being
 * the identity rather than the class.
 */
const BLOCK_TARGETS = '.tasks-calendar-item[data-block-id], .tasks-today-row[data-block-id]'
  // ⚠️ AND THE THIRD SPELLING OF THE SAME ROW, WHICH NAMES NO CLASS.
  // Home's Today card is a React screen now and `@piju/ui` exposes no
  // `className`, so its rows cannot wear `.tasks-today-row` even in
  // principle: the row marks itself `data-today-row` and keeps the
  // identity attribute that says WHICH of the three things it is. This
  // set is resolved before MENU_TARGETS, so without the pairing a block
  // row on that card matched nothing at all and opened NO menu — not the
  // task menu, not a smaller one, none. The pairing is the whole of the
  // scoping: never a bare `[data-block-id]`, and never `data-task-id`.
  //
  // ⚠️ AND `/mine`'s CALENDAR CHIP REACHES THIS SET THROUGH THAT SAME LINE
  // RATHER THAN THROUGH ITS OWN MARK, WHICH EVENT_TARGETS BELOW DOES NOT —
  // the asymmetry is deliberate and is stated here so the next reader does
  // not have to rediscover it. A `/mine` block chip is `MineCalendarChip`
  // and wears `data-mine-cal-chip`, exactly as a meeting does, so a
  // `[data-mine-cal-chip][data-block-id]` entry here would work. It is not
  // added because it would be a SECOND door to a chip that already comes
  // through this one: `CalendarHost.tsx`, `AgendaHost.tsx` and
  // `ClockHost.tsx` each stamp `data-today-row` on every block chip as the
  // first statement of an effect they must run regardless — that effect's
  // real subject is `data-block-recurrence`/`data-block-repeat`, a pair of
  // FACTS no selector could stand in for. A meeting has no such effect and
  // needs none, so EVENT_TARGETS takes the native mark instead of asking
  // three hosts to grow one. Blocks: stamped, because the stamp was already
  // being written. Meetings: native, because nothing was.
  + ', [data-today-row][data-block-id]';

/**
 * And the third set: the planner's backlog rows.
 *
 * ⚠️ A TASK, DRAWN WITHOUT A TASK'S IDENTITY, WHICH IS WHY IT NEEDS A SET
 * OF ITS OWN. `/plan` draws work the reader may plan and deliberately
 * never lets that page write a deadline, so a backlog row carries
 * `data-plan-task` and NEVER `data-task-id` — the drawer, calendar-dnd.js,
 * calendar-span.js and resort.js all bind the second, and a row wearing it
 * would be handed to all four the moment one of them loaded. That
 * exclusion is exactly what keeps it out of MENU_TARGETS, so the menu
 * routes on a third attribute rather than widening the first.
 *
 * ⚠️ AND ITS ROWS ARE THREE, NOT itemsFor()'s SIXTEEN WITH THINGS TAKEN
 * OUT. This is the page whose whole subject is "when will I do it": what a
 * reader wants of a row here is to look at the task, to go and do it, or to
 * put it on the clock. Completing, re-ranking and rescheduling all belong
 * on the screens that draw those controls, and the one gesture this page
 * has — the drag — is not a menu row at all.
 *
 * ⚠️ THERE IS NO LONG PRESS FOR IT, on purpose, and this is the same trade
 * HANDLES argues for the day view's chips: the row IS the drag surface now
 * (planner.js, rowUnder), so a finger held on one is a drag being paid for
 * at 300ms rather than a menu at 500. The ⋯ is what a finger reaches this
 * panel by — which is also why that button is drawn on every row rather
 * than revealed on hover alone. A mouse keeps both gestures: right-click
 * never enters the drag's button-0 path.
 */
const PLAN_TARGETS = '.tasks-plan-row[data-plan-task]';

/**
 * And Home's "Latest files", which is the one row in this product whose
 * subject is neither a task nor an hour.
 *
 * ⚠️ `data-file-id`, AND NEVER `data-task-id` — the identity rule this file
 * already keeps for a block and for a backlog row. A file HANGS OFF a task
 * and is not one: it cannot be completed, duplicated, converted, ranked,
 * assigned or given a deadline, and every one of those would compile if the
 * row were let into MENU_TARGETS. Four identities now, and this file routes
 * on which attribute is present rather than trying one and falling back.
 *
 * ⚠️ THE SAME CLASS THE EVENT ROWS WEAR, deliberately. `.tasks-home-event-row`
 * is a LAYOUT — a link with a ⋯ beside it — and three of Home's cards draw
 * it; what the row IS lives in the attribute, which is exactly why the two
 * are separate. Widening the class would not widen the menu.
 *
 * ⚠️ THREE ROWS, AND THAT IS THE WHOLE OF IT. A file's card answers "where
 * is that receipt": look at it, keep it, or go to the work it hangs off.
 * There is no fourth act this product has an endpoint for — a file is
 * renamed nowhere and deleted from the drawer's own cabinet, under the task
 * that owns it.
 */
const FILE_TARGETS = '.tasks-home-event-row[data-file-id]'
  // ⚠️ AND THE CLASS-LESS SPELLING, FOR BLOCK_TARGETS' OWN REASON. A
  // React file row cannot wear the layout class, so it marks itself
  // `data-file-row` — the vocabulary `data-task-row`, `data-note-row`
  // and `data-today-row` already use, one mark per kind of row, saying
  // only "I am one of these" and nothing about presentation. The
  // identity stays `data-file-id`: what the row IS still lives in the
  // attribute, which is exactly why widening the class would not have
  // widened the menu.
  + ', [data-file-row][data-file-id]';

/**
 * And the sixth: a Google Calendar meeting on the grid.
 *
 * ⚠️ IT USED TO BE AN `<a href>` AND SO HAD NO MENU AT ALL. A chip whose
 * whole body navigated to calendar.google.com had nothing to offer a
 * right-click, and the sentence in app.partials.calendar-chip that said so
 * has gone with the anchor. It is a span now carrying `data-event-id`, and
 * there are three things a reader wants of a meeting: read it, go to it in
 * Google, or stop being shouted at by it.
 *
 * ⚠️ `data-event-id`, AND NEVER `data-task-id` — the identity rule this
 * file already keeps for a block, a backlog row and a file. An event is not
 * work: it cannot be completed, assigned, ranked, converted, dated or
 * binned, and every one of those would compile if the chip were let into
 * MENU_TARGETS. Six identities now, and this file routes on which attribute
 * is present rather than trying one and falling back.
 *
 * ⚠️ AND IT IS GOOGLE'S ID, not `google_events.id`. That table is deleted
 * and re-inserted by every sync, so the surrogate is worthless the moment
 * the scheduler runs. {@see App\Services\GoogleEventChip}.
 *
 * ⚠️ A SUBSCRIBED `.ics` EVENT IS DELIBERATELY NOT IN HERE. It carries no
 * per-event address — an `.ics` feed publishes none, and the feed's own
 * address is a credential — and there is no endpoint behind any of the
 * three rows for one. A menu that offers what it cannot do is still the
 * product lying about itself.
 *
 * ⚠️ FOUR SPELLINGS, ONE RULE — the calendar's chip, Home's "Today" row, and
 * the class-less React twin of each. Every one is a meeting drawn against a
 * clock and every one is asked the same three things; what differs is only
 * which element the page hung the identity on. eventStateOf() reads
 * `data-event-id`/`data-event-url`/`data-event-hidden` and nothing else, so it
 * needed no change at all to serve any of the other three — which is the whole
 * argument for the attribute being the identity rather than the class. The
 * list is stated spelling by spelling below, each with what it costs to leave
 * out.
 */
const EVENT_TARGETS = '.tasks-calendar-item[data-event-id], .tasks-today-row[data-event-id]'
  // ⚠️ AND `/mine`'s CALENDAR CHIP, WHICH IS THE THIRD PLACE A MEETING IS
  // DRAWN AND MATCHED NONE OF THE OTHER THREE. `ui/app/mine/MineCalendarChip
  // .tsx` is the chip on `/mine`'s month and week grids, and the same
  // component `MineAgendaBlock` and `PlanClockAllDayBand` wrap — so it is
  // every meeting on `/mine` and on `/plan`'s clock at once. It wears no
  // class (`@piju/ui` exposes no `className` route), marks itself
  // `data-mine-cal-chip`, and keeps `data-event-id`: a right-click on one
  // reached this set through nothing at all, so the one thing this product
  // can say about a meeting — read it, go to it in Google, stop being
  // shouted at by it — was said nowhere on either screen.
  //
  // ⚠️ THE NATIVE MARK, NOT A STAMP, AND THAT IS THE WHOLE CHOICE HERE. The
  // block branch below reaches the SAME chip through `data-today-row`, which
  // three separate hosts write onto it in an effect (`CalendarHost.tsx`,
  // `AgendaHost.tsx`, `ClockHost.tsx`) — they have to run that effect anyway,
  // for `data-block-recurrence`/`data-block-repeat`, which no selector could
  // replace. A meeting needs no such effect: it carries everything this file
  // reads already. Teaching this set the mark the chip really wears is one
  // line here instead of a stamping effect in three files, two of which draw
  // meetings and neither of which stamps one today — which is exactly how a
  // meeting on `/mine` came to be invisible to this set while
  // `web/chrome/eventDetailStore.ts`'s own `SHAPES` had already learnt it.
  // The two lists say the same four things now, and `EVENT_TARGETS` is
  // `CHIPS` spelt out: one list disagreeing with the other about which world
  // a chip lives in is how the ⋯ menu and that module come to answer
  // differently about the same meeting.
  //
  // ⚠️ `data-mine-cal-chip` IS ALREADY THIS FILE'S VOCABULARY — HANDLES below
  // names `[data-mine-cal-chip][data-task-id]:not([data-mine-cal-span])` for
  // chipDrag.ts. Nothing new is being learnt; a fourth identity is being
  // paired with a mark this file already reads.
  + ', [data-mine-cal-chip][data-event-id]'
  // ⚠️ AND HOME'S "Today" ROW ONCE REACT DRAWS IT, WHICH NAMES NO CLASS
  // EITHER — the same opt-in BLOCK_TARGETS above carries, added at the same
  // time and for the same page. A meeting on Home's React Today card marks
  // itself `data-today-row` and keeps `data-event-id`; without this it
  // matched neither this set nor MENU_TARGETS, and the one row on that card
  // whose only offer is "go and look at it in Google" offered nothing.
  + ', [data-today-row][data-event-id]';

/**
 * The drag handles, which a long press must never be read on.
 *
 * ⚠️ EVERY VALUE `handleSelector` IS GIVEN in the product: both of
 * list-dnd.js's engines and the drawer's sub-task list pass `.tasks-grip`;
 * list-sections.js passes `.tasks-section-grip`. A section is not a task
 * and so is not in MENU_TARGETS at all — it is here so that this list means
 * "a handle", rather than "the handles that happen to matter today", for
 * whoever adds the next engine.
 *
 * ⚠️ AND THE TWO ENGINES WHOSE HANDLE IS THE ITEM ITSELF. board-dnd.js and
 * calendar-dnd.js both used to pass `.tasks-grip` and now name the card and
 * the chip: a grip on either was a control drawn on every one of forty
 * cards or chips for a gesture the shape can carry on its own, once the
 * 300ms hold is what tells a drag from a scroll. Their spellings are in the
 * list below, and the cost is stated there.
 *
 * ⚠️ AND THE HANDLES resources/js/web/drag/engine.ts NEVER SEES. agenda.js runs its own pointer
 * loop, because what it writes is not a place in a list: it puts a block at
 * a MINUTE. Its foot cannot wear `.tasks-grip` — that class is 40px square
 * on a coarse pointer, and a block can be fifteen minutes tall. It is a
 * handle all the same, and a long press on one is a drag being paid for at
 * 300ms, not a menu at 500.
 *
 * ⚠️ AND THE DAY VIEW'S OWN SURFACES ARE IN HERE, which costs it the
 * long-press menu on purpose. A block is the biggest target this product
 * draws — 96px to the hour — and the chips in the all-day band and the
 * undated pile are the two places work with no time comes FROM, so agenda.js
 * lets a finger move all three by holding them ANYWHERE rather than by
 * finding a grip; a surface that is dragged by holding cannot also be
 * menued by holding. What a finger gets instead is the tap it always had:
 * the item opens the drawer. A block has no ⋯ left to it and reaches the
 * same acts under the drawer's own; a chip in the band or the pile has the
 * width to keep its ⋯ and does. Right-click is untouched — a mouse has both
 * gestures and neither is in the other's way.
 *
 * ⚠️ AND THE WEEK AND THE MONTH ARE IN HERE TOO NOW, which they were not:
 * they asked a finger for `.tasks-grip`, so a long press on one of their
 * chips was still a menu. The grip is gone from every calendar — a 30px
 * gutter on a 46px cell, and an affordance to find before the grid could be
 * arranged at all — and calendar-dnd.js names the chip itself as its handle
 * instead. Same trade the day made: the ⋯ is what a finger reaches the menu
 * by, and a bar is excluded from that selector because calendar-span.js
 * takes a mouse and nothing else, so a long press on one is still a menu.
 *
 * The day keeps its own line: agenda.js drives that screen, its selector is
 * not scoped away from bars, and a chip in the all-day band is not something
 * this file should have to reason about twice.
 *
 * ⚠️ THE BAR ENGINE IS NOT IN THIS LIST, and used to be. calendar-span.js
 * takes a mouse and nothing else now, so a bar has no handle a finger can
 * reach and a long press anywhere on one is a menu again — which is the
 * whole of what a touch screen is offered there.
 *
 * Kept as a selector list rather than read off resources/js/web/drag/engine.ts because the two files
 * never meet: the menu is bound once at load, and the engines are enabled
 * per view, after it. `tests/js/tasks-menu.test.mjs` holds the two ends
 * together instead, by reading every engine's own declaration.
 */
const HANDLES = [
  '.tasks-grip',
  '.tasks-section-grip',
  // agenda.js: the whole block moves, and its foot says how long.
  '[data-agenda-grip]',
  '.tasks-agenda-block',
  // agenda.js again: the band and the pile, on the day view alone.
  '.tasks-calendar-scope[data-calendar-mode="day"] .tasks-calendar-item',
  // calendar-dnd.js: every chip on a week or a month, and the pile below
  // them. Its HANDLE_SELECTOR, spelled the same way — see the sweep in
  // tests/js/tasks-menu.test.mjs.
  '.tasks-calendar-scope .tasks-calendar-item:not(.is-span)',
  // board-dnd.js: the card. ⚠️ AND NOT `.tasks-card`, which would be one
  // spelling too wide — My tasks draws a column of work from other
  // people's spaces that no engine will move, and a long press there is
  // still a menu because there is no drag for it to be in the way of.
  '.tasks-column:not(.tasks-column--assigned) .tasks-card',
  // ⚠️ AND THE REACT TASK PANEL'S SUB-TASK GRIP, WHICH CARRIES NO CLASS
  // TO NAME. `@piju/ui` exposes no `className` route at all, so a Tier A
  // grip cannot wear `.tasks-grip` even in principle — the same argument
  // `[data-task-row]` won in MENU_TARGETS above, one control smaller.
  // Its engine is registered in resources/js/web/app/task/subtaskDrag.ts
  // with `handleSelector: '[data-subtask-grip]'` and `requireHandle`, so
  // on a finger the grip is the ONLY way to reorder that list: without
  // this entry a slow touch drag would meet the 500ms long press and get
  // a menu instead of the move it asked for — exactly what this list
  // exists to prevent. `[data-agenda-grip]` above is the precedent for an
  // attribute rather than a class.
  //
  // ⚠️ THE SWEEP IN tests/js/tasks-menu.test.mjs REACHES IT NOW, and the
  // nine entries below are what it found missing. That test used to read
  // `handleSelector:` out of resources/js/app/*.js only, so every engine
  // that moved to resources/js/web/ as a page crossed fell out of its
  // sight — the coupling was "stated here rather than checked", and for
  // ten of the eleven live React engines it was never stated either.
  // `[data-subtask-grip]` was added by hand and was the only one.
  //
  // The consequence was touch-only and silent: `:5797` returns early on
  // a press that starts on a handle, because a finger held still on a
  // grip is a drag that has not moved yet. Without the entry, a slow
  // touch drag met the 500ms long press and got a menu on top of a drag
  // already starting — exactly what this list exists to prevent, on
  // every React grip in the product.
  '[data-subtask-grip]',
  // resources/js/web/app/mine/rowDrag.ts (MINE_ROW_GRIP_ATTR)
  '[data-mine-grip]',
  // resources/js/web/app/mine/sectionDrag.ts (MINE_SECTION_GRIP_ATTR)
  '[data-mine-section-grip]',
  // resources/js/web/app/mine/columnDrag.ts (MINE_BOARD_COLUMN_GRIP_SELECTOR)
  '[data-mine-column-grip]',
  // resources/js/web/app/mine/sortDrag.ts
  '[data-sort-grip]',
  // resources/js/web/noteDrag.ts, both engines — the row itself is the
  // drag surface for a note, hence the `a` too.
  '[data-note-id][data-note-drag]',
  '[data-note-id][data-note-drag] a',
  '[data-notes-folder-grip]',
  // ⚠️ THE LAST TWO ARE THE REACT SPELLINGS OF TWO RULES ALREADY ABOVE,
  // AND THAT IS WHY THEY ARE HERE RATHER THAN A PRODUCT QUESTION. They
  // name a whole card and a whole chip rather than a grip, which looks
  // like a decision about whether a touch screen should lose its only
  // route to a menu there — until you notice the Blade board answered it
  // years ago and its answers are `.tasks-column:not(.tasks-column--assigned)
  // .tasks-card` and `.tasks-calendar-scope .tasks-calendar-item:not(.is-span)`,
  // both listed above. Same rule, same two exclusions — the assigned
  // column, whose cards no engine moves, and a span, which takes a mouse
  // and nothing else. Leaving them out would not have preserved a
  // behaviour; it would have made the React board and calendar differ
  // from the Blade ones they replaced.
  //
  // resources/js/web/app/mine/cardDrag.ts (MINE_BOARD_CARD_SELECTOR)
  '[data-mine-board-column]:not([data-mine-assigned]) [data-task-row]',
  // resources/js/web/app/mine/chipDrag.ts (MINE_CAL_CHIP_SELECTOR)
  '[data-mine-cal-chip][data-task-id]:not([data-mine-cal-span])'
].join(', ');

/** How long a finger must stay down before it means "right-click". */
const LONG_PRESS_MS = 500;

/** How far a finger may drift and still be a press rather than a scroll. */
const LONG_PRESS_SLOP = 10;

/** Kept clear of the viewport edge, so a menu never opens half off-screen. */
const EDGE = 8;

/**
 * How long the pointer must rest on a row before its submenu opens, and how
 * long the submenu survives the pointer leaving that row.
 *
 * ⚠️ THE CLOSE DELAY IS THE LONGER OF THE TWO, and that is not symmetry for
 * its own sake: the way to the flyout is DIAGONALLY across the rows under
 * it, so a submenu that closed the moment the pointer left its own row would
 * close on the way to itself.
 */
const HOVER_OPEN_MS = 90;
const HOVER_CLOSE_MS = 260;

/**
 * The key each act answers to while the menu is open.
 *
 * ⚠️ BARE KEYS, NO MODIFIERS, for the reason shortcuts.js takes the same
 * line: Cmd+Q quits the browser on every Mac and Ctrl+W closes the tab, and
 * a menu is not a place to find that out. The menu being open is what makes
 * a bare letter safe — nothing else on the page is listening while it is.
 *
 * ⚠️ AND ONLY FOR A ROW THIS MENU DREW. The keydown handler resolves a key
 * through the rendered buttons rather than through this table, so a reader
 * who was not offered Delete cannot reach it by pressing Backspace — the
 * permission answer is made once, in itemsFor(), and the keys inherit it.
 *
 * `Space` and `Backspace` are the DOM's own names for those keys, which is
 * also what `aria-keyshortcuts` wants; the display hint is separate, because
 * "Space" is a word and words are translated.
 */
const SHORTCUTS: Record<string, string> = {
  duplicate: 'D',
  'follow-up': 'F',
  complete: 'Space',
  reopen: 'Space',
  approve: 'A',
  convert: 'C',
  priority: 'P',
  // ⚠️ `S` FOR SPACE, WHICH IS NOT THE SPACE BAR. The bar is `Space` —
  // the DOM's own name, matched as a token — and completes a task; this
  // is the letter S and opens the picker. Two different things spelled
  // almost the same, so: they are resolved through the rendered rows and
  // never through this table, and `Space` is a five-character token that
  // a one-character key press can never equal.
  boards: 'S',
  // ⚠️ `U` FOR UN-INDENT, not `O`, which is "Open task details" — and not
  // Tab and Shift+Tab, which every outliner uses and which this menu
  // cannot have: focus is trapped in the panel and Tab is how a reader
  // walks it.
  indent: 'I',
  outdent: 'U',
  open: 'O',
  'new-tab': 'T',
  'new-window': 'W',
  'copy-link': 'L',
  delete: 'Backspace',
  // ⚠️ THE DIGITS QUICK ADD ALREADY USES. `!1` through `!4` is how a
  // priority is typed into the quick-add box (see PRIORITIES in
  // quick-add-parse.js), and a second numbering here — 1 for low, say —
  // would be the product teaching two answers to the same question.
  // Urgent is 1 in both.
  'rank:urgent': '1',
  'rank:high': '2',
  'rank:medium': '3',
  'rank:low': '4',
  // ⚠️ THE BLOCK MENU'S THREE, AND THEY REUSE THE LETTERS THEY MEAN. A
  // block's panel and a task's are never open at the same time — the two
  // are different elements and this file opens one menu — so `Space` for
  // "done" and `⌫` for "remove" say the same thing they say on a task
  // rather than competing with it. `O` opens, exactly as it does there.
  'block-done': 'Space',
  'block-undone': 'Space',
  'block-open': 'O',
  'block-remove': 'Backspace'
  // ⚠️ AND `block-done-task` IS DELIBERATELY NOT HERE EITHER. It sits
  // directly under "Mark done", which owns `Space` — so the only key
  // that would read as its own is a second press of the one beside it,
  // and a mis-hit finishes somebody's task rather than striking a chip
  // through. The one act on this panel the whole board sees is the one
  // act on it that costs a deliberate press.
  // ⚠️ AND `block-focus` IS DELIBERATELY NOT HERE, because
  // `open-focus` — the row it is the block's copy of — is not either.
  // That row's own note gives the reason and it holds twice over on
  // this panel: the only mnemonic letter is F, `follow-up` has owned it
  // on the task menu since this file shipped, and giving a block's
  // focus row some unrelated free letter would teach one key on one
  // panel to mean something it means nowhere else. shortcutFor()
  // answers null for an action with no entry and the row draws no hint.
};

/**
 * Why a greyed row cannot act, in English, for a page that loaded no
 * translations.
 *
 * ⚠️ A SENTENCE, NOT THE KEY. `t()` falls back to whatever it is given, and
 * giving it the key draws `indent_no_sibling` at the reader — on the one
 * row whose entire purpose is to be readable.
 */
const REFUSALS: Record<string, string> = {
  indent_no_sibling: 'Nothing above this to nest it under.',
  indent_too_deep: 'Sub-tasks nest five levels deep, and this is the fifth.'
};

/**
 * The key for one act, as a token to match on and a hint to draw.
 *
 * @param action
 * @returns The token in SHORTCUTS and the hint it is drawn as, or null.
 */
function shortcutFor(action: string): Shortcut | null {
  if (!Object.prototype.hasOwnProperty.call(SHORTCUTS, action)) {
    return null;
  }

  return { token: SHORTCUTS[action], hint: hintFor(SHORTCUTS[action]) };
}

/**
 * What a key is drawn as on the row it belongs to.
 *
 * ⚠️ A GLYPH FOR BACKSPACE, a word for the space bar. ⌫ is what the key
 * itself is marked with on every keyboard this runs on; "Space" is not
 * marked on anything, so it is a word and therefore translated.
 *
 * ⚠️ SHARED WITH THE SECTION MENU, which draws its own acts in the same
 * panel with the same rows and must not invent a second way to say ⌫.
 * list-sections.js keeps its own table of WHICH key does what — that is its
 * own business — and comes here for how to draw one.
 *
 * @param token
 * @returns
 */
function hintFor(token: string): string {
  return token === 'Backspace' ? '⌫' : (token === 'Space' ? t('key_space') : token);
}

/**
 * Whether a menu is drawn as a sheet at the bottom of the screen.
 *
 * ⚠️ THE SAME 640px THE STYLESHEET USES, and asked of the browser rather
 * than kept as a flag: the sheet is a CSS decision (see `.tasks-menu` in the
 * media query), and the two disagreeing means a flyout positioned beside a
 * panel that is really full-width — off the screen.
 *
 * ⚠️ ALSO THE SECTION MENU'S ANSWER. Both panels are `.tasks-menu` and both
 * become sheets at the same width, so there is one place that knows it.
 *
 * @returns
 */
function isSheet(): boolean {
  return !!(win.matchMedia && win.matchMedia('(max-width: 640px)').matches);
}

/**
 * Which shortcut a keystroke asks for, if any.
 *
 * ⚠️ Delete IS Backspace here. The key is one act with two names depending
 * on the keyboard — a full-size one has both, a laptop has the one — and
 * offering the act under only half of them is a shortcut that works on some
 * machines.
 *
 * Pure, so every guard is testable without a DOM.
 *
 * ⚠️ DIGITS ARE ASKED FOR, NEVER ASSUMED. list-sections.js resolves ITS
 * panel's keys through this same function, and it draws letters — so
 * accepting `1` for everybody would hand one keystroke to two vocabularies
 * the day that panel binds a digit, with the answer depending on which menu
 * happened to be open. The priority rows are the only rows numbered, so the
 * handler that draws them is the one that opts in.
 *
 * @param event
 * @param [options]
 * @returns The token in SHORTCUTS, or null.
 */
function tokenForEvent(
  event: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean },
  options?: { digits?: boolean }
): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }

  const key = String(event.key || '');

  if (key === ' ' || key === 'Spacebar') {
    return 'Space';
  }

  if (key === 'Backspace' || key === 'Delete') {
    return 'Backspace';
  }

  if (key.length !== 1) {
    return null;
  }

  const upper = key.toUpperCase();
  const pattern = options && options.digits ? /^[A-Z0-9]$/ : /^[A-Z]$/;

  return pattern.test(upper) ? upper : null;
}

/**
 * What the menu offers for one task.
 *
 * Pure: a state in, a list of descriptors out. The whole point of the menu
 * is WHICH items appear, so that decision is separated from the DOM and
 * tested on its own.
 */
function itemsFor(state: TaskState): Item[] {
  const items: Item[] = [];
  const type = state.type || 'task';

  // ⚠️ FIRST, AND ONLY WHERE THE PAGE ASKED FOR IT. `state.quickDates` is
  // the agenda saying so — see stateOf(), which reads it off the page
  // rather than off the task, because whether a deadline row belongs in
  // this menu is a fact about the SCREEN.
  if (state.quickDates && quickDateItems(state.canEdit).length > 0) {
    items.push({ quick: quickDateItems(state.canEdit) });
    items.push({ separator: true });
  }

  if (state.canEdit && state.renames) {
    items.push({ action: 'rename', label: t('rename'), icon: 'fa-pen' });
  }

  if (state.canEdit) {
    items.push({ action: 'duplicate', label: t('duplicate_task'), icon: 'fa-clone' });
    items.push({ action: 'follow-up', label: t('create_follow_up'), icon: 'fa-diagram-next' });
  }

  // ⚠️ WHERE THE COLUMN IS THE ORDER, and nowhere else. A board's "Add
  // task" button sits at the FOOT of a column, so a task that belongs
  // third had to be typed last and then dragged — on a full column, past
  // everything, with the composer scrolled out of sight. These two open
  // the same composer in the slot the reader is pointing at.
  //
  // ⚠️ `place` IS THE SCREEN'S TOKEN *AND* THE CARD'S POSITION — see
  // stateOf(). The list has a composer per section and rows that reorder
  // by drag; the assigned column on My tasks is somebody else's board and
  // has no drop zone at all, so neither offers it.
  if (state.canEdit && state.place) {
    items.push({ action: 'add-above', label: t('add_task_above'), icon: 'fa-arrow-up' });
    items.push({ action: 'add-below', label: t('add_task_below'), icon: 'fa-arrow-down' });
  }

  // An approval is not completed, it is ANSWERED — and the answer is not
  // a single button, so the menu sends the reader to the drawer where the
  // three outcomes are.
  if (type === 'approval') {
    items.push({ action: 'approve', label: t('approve'), icon: 'fa-stamp' });
  } else if (state.done) {
    items.push({ action: 'reopen', label: t('mark_incomplete'), icon: 'fa-rotate-left' });
  } else {
    items.push({ action: 'complete', label: t('mark_complete'), icon: 'fa-circle-check' });
  }

  // ⚠️ BESIDE "IS IT DONE", BECAUSE IT IS THE OTHER HALF OF THE SAME
  // QUESTION. Everything else about a deadline in this menu says WHEN IT
  // IS DUE — the six-date strip at the top, and the drawer behind "Open
  // task details". This one says when the reader will actually do it,
  // which is the gap the whole feature exists for: it writes a time
  // block and never touches the task's own dates.
  //
  // ⚠️ AND ONLY WHERE THE PAGE ASKED FOR IT, the rule `quickDates` and
  // `ranks` already follow — `data-menu-offers`'s `plan` token, declared
  // by the one screen a block is drawn on. A month cell, a board and a
  // list say nothing, so a block made from them would be one nothing
  // on the page could show.
  //
  // ⚠️ NO SHORTCUT, DELIBERATELY, the choice "Open in focus" already
  // makes two rows down: every mnemonic letter here is taken (P is
  // Priority, T a tab), and a free letter that means nothing is a key on
  // a panel where every other one means something.
  //
  // ⚠️ AND IT IS OFFERED INSIDE THE PANEL TOO, WHICH IT WAS NOT — the
  // `!state.inDrawer` clause that used to stand here is gone, on purpose
  // and with the user's decision behind it. Its argument was never about
  // the row: it was that `thenReload`'s drawer branch ran a view refresh
  // which swapped `.tasks-calendar`'s innerHTML and detached every
  // element agenda.js had bound at load, so one row's write killed the
  // drags and the composer on the page behind it. **That is a fact about
  // the VANILLA drawer, and the vanilla drawer is gone.** On the React
  // panel the same branch asks `TasksViewRefresh.refresh()`, which on
  // `/mine` is the screen's own Inertia re-ask (`useMineLive.ts`'s
  // `adoptView()`) — reconciled by React, swapping no innerHTML and
  // detaching no bindings. The reason expired; the refusal went with it.
  //
  // ⚠️ AND THE ROW REALLY WORKS FROM THERE, checked rather than assumed
  // before the clause came out. `planTime()` hands the ROW to whichever
  // planner `web/planFor.ts` is holding, and `web/app/mine/agendaPlan.ts`'s
  // `mineAgendaPlanFor` answers for a node in no column — `day` falls back to
  // `mineAgendaFirstCanvasDay()` (the day being looked at, never the wall
  // clock's) and the length to the reader's own compose length. A panel
  // sub-task row is exactly that case, and it is the case that function's
  // own "fix review D1" comment was written for; a chip in `/plan`'s all-day
  // band is the same case again, for the same reason.
  //
  // ⚠️ AND `/plan`'s BACKLOG ROWS ARE **NOT**, THOUGH THE `plan` TOKEN IS
  // DOCUMENT-WIDE. An earlier draft of this comment said they were, reasoning
  // from `offers()` alone; the token is necessary and not sufficient, because
  // it gates a FLAG inside `stateOf()` and `stateOf()` is only ever reached
  // from `openMenu()`. A backlog row carries `data-plan-task` and deliberately
  // never `data-task-id` (`PlanBacklogRow.tsx`'s own `rowMarkers()` writes
  // three markers and none of them is that one), so it matches no entry of
  // `MENU_TARGETS` — every one of which pairs the attribute with a class or
  // with `data-task-row` — and `openMenu()` returns at its own `if
  // (!current.id)` having drawn nothing. Both ways in on that page route
  // through `seams.ts`'s `openPlanRowMenu` instead (`Plan.tsx`'s ⋯ and
  // `usePlanRowContextMenu`'s right-click), which reaches `openPlanMenu()` and
  // fills `planItemsFor()` — four possible rows, `backlog-open`,
  // `backlog-focus`, `backlog-slot`, `backlog-at`, and no `plan-time` among
  // them. That is the same one-panel-several-openers trap `seams.ts`'s own
  // `openPlanRowMenu` docblock records: `/plan`'s ⋯ was silent for as long as
  // it called the task opener.
  //
  // ⚠️ `offers('plan')` IS STILL WHAT GATES IT, and it asks the DOCUMENT
  // — so this row appears on a panel sub-task row only on a screen that
  // draws a clock to put the block on. A month cell, a board and a list
  // declare no `plan` token, and the panel opened over them offers nothing
  // here either. Two screens declare it: `/mine`'s day and days agenda (and
  // only once `page.timeBlocks` says a block would be visible there) and
  // `/plan`'s clock — each only once it has registered its own planner, so
  // the token and the answer arrive together.
  if (state.canEdit && state.planTime) {
    items.push({ action: 'plan-time', label: t('plan_time'), icon: 'fa-hourglass-half' });
  }

  if (state.canEdit && state.book) {
    items.push({ action: 'plan-at', label: t('book_time'), icon: 'fa-clock' });
  }

  // ⚠️ WHERE THE VIEW HAS NO PRIORITY CONTROL OF ITS OWN — see
  // stateOf(), which reads it off the SCREEN the way `quickDates` is
  // read. A list row draws a priority select in its own cell, and a
  // second way to set it two pixels away is two controls disagreeing
  // about which one the reader just used.
  if (state.canEdit && state.ranks) {
    items.push({ action: 'priority', label: t('priority'), icon: 'fa-flag', submenu: 'priority' });
  }

  if (state.canEdit) {
    items.push({ action: 'convert', label: t('convert_to'), icon: 'fa-shapes', submenu: 'convert' });
    // ⚠️ IT HANDS OVER TO THE DRAWER rather than growing a picker of
    // its own. Choosing a space needs a typeahead of the spaces this
    // reader may WRITE on, filtered to the ones this task is not on,
    // plus the Include-sub-tasks question — the panel has all three,
    // and a second copy is how two screens come to offer different
    // spaces. The same handover "Approve" makes.
    items.push({ action: 'boards', label: t('add_to_board'), icon: 'fa-layer-group' });
  }

  // ⚠️ THE LIST'S OWN TWO, and they used to be icons in every row. The
  // list drew indent and outdent in the hover cluster beside the task's
  // name — two 24px controls per row, drawn on every one of them, for an
  // act that belongs with the other three ways of saying where a task
  // lives. `state.nest` is list-dnd.js answering for THIS row (see
  // nestOffer): a card, a chip, a bar and a drawer sub-task all get null,
  // because none of them sits in a tree with a sibling above it.
  //
  // ⚠️ INDENT IS DRAWN EVEN WHEN IT CANNOT ACT, which is the one place
  // this menu greys a row instead of dropping it — and deliberately: the
  // first row of a group and a branch already at the depth limit are
  // RULES, and a rule you can only discover by the row being missing is
  // indistinguishable from a feature that went away. `why` is the
  // reason, and it is drawn as the row's tooltip.
  //
  // ⚠️ OUTDENT IS SIMPLY ABSENT on a top-level task. That is not a
  // refusal with a reason — the task is not nested, so there is nothing
  // to move it out of and nothing to explain.
  if (state.canEdit && state.nest) {
    items.push({
      action: 'indent',
      label: t('indent'),
      icon: 'fa-indent',
      disabled: state.nest.why
    });

    if (state.nest.out) {
      items.push({ action: 'outdent', label: t('outdent'), icon: 'fa-outdent' });
    }
  }

  // ⚠️ THE READER'S OWN FLAGS, so a viewer gets them too (`canEdit` is not asked):
  // they write `mine_flags`, never the task. A finished task has nothing to hold;
  // an open approval is held like any task, as on desktop and phone.
  if (!state.done) {
    items.push({ separator: true });
    items.push({ action: 'pin', label: state.pinned ? t('unpin_task') : t('pin_task'), icon: 'fa-thumbtack' });
    // ⚠️ `day-priority`, NEVER `priority`: that is the rank flyout (`SUBMENUS.priority`), and the handler opens any
    // action `submenuFor()` answers before it reaches a write. Ungated by `canEdit`, as pin is: the reader's own day row.
    items.push({ action: 'day-priority', label: t('home_priority_make'), icon: 'fa-flag' });
    items.push(state.held
      ? { action: 'unhold', label: t('held_back'), icon: 'fa-rotate-left' }
      : { action: 'snooze', label: t('snooze'), icon: 'fa-moon', submenu: 'snooze' });
  }

  items.push({ separator: true });
  items.push({ action: 'open', label: t('open_task_details'), icon: 'fa-eye' });
  // ⚠️ WITH THE OTHER WAYS OF OPENING IT, not with the writes. It opens a
  // screen; it changes nothing, which is also why it is offered to a
  // reader who may only view — the focus screen's own two acts carry
  // their own gates and a view-only admin closes work assigned to them
  // like anybody else.
  //
  // ⚠️ NO SHORTCUT, DELIBERATELY. The only mnemonic letter is F and
  // `follow-up` has owned it since this menu shipped; taking it would
  // break the one thing a keyboard reader has memorised, and giving this
  // row some unrelated free letter would be a key that means nothing on a
  // panel where every other one means something. shortcutFor() answers
  // null for an action with no entry, and the row simply draws no hint.
  items.push({ action: 'open-focus', label: t('open_in_focus'), icon: 'fa-circle-dot' });
  items.push({ action: 'new-tab', label: t('open_in_new_tab'), icon: 'fa-up-right-from-square' });
  items.push({ action: 'new-window', label: t('open_in_new_window'), icon: 'fa-window-restore' });
  items.push({ action: 'copy-link', label: t('copy_task_link'), icon: 'fa-link' });

  if (state.canEdit) {
    items.push({ separator: true });
    items.push({ action: 'delete', label: t('delete_task'), icon: 'fa-trash', danger: true });
  }

  return items;
}

/**
 * What the menu offers for one TIME BLOCK.
 *
 * ⚠️ ITS OWN LIST, NOT A SUBSET OF itemsFor(). A block is not a task and
 * shares almost nothing with one: it has no priority, no assignee, no
 * kind to convert, no space to be added to, no sub-tasks to nest, no bin
 * to be restored from, and no drawer of ITS OWN to open — "Open task"
 * below opens the panel on the TASK the block plans time for, which is a
 * different thing that happens to reach the same component. Completing one says nothing
 * about the task it plans time for — the design doc's decision 4 — so even
 * the row they appear to share means a different thing. Four rows is the
 * whole of what a block can be asked.
 *
 * ⚠️ AND "Open task" IS DRAWN OFF THE ELEMENT, not off a permission. A
 * bare block has no task; a task block whose task the reader has lost
 * sight of has no link, because TimeBlockReader resolved the URL through
 * the same visibility batch that resolved the title. Both arrive here as
 * an absent `data-block-open`, and both mean the same thing: nowhere to
 * go, so no row.
 *
 * ⚠️ "Open in focus" IS THAT RULE'S SECOND HALF, phase 7 — and it is a
 * FIFTH row rather than four rows rearranged. A block plans an hour and
 * the focus screen is where that hour is actually spent, so the shortest
 * path from the plan to the work is one row on the panel the plan already
 * has; without it the reader opens the task and then finds the same link
 * inside the drawer, which is two screens to reach a screen. It rides on
 * `data-block-focus`, resolved by TimeBlockReader in the SAME visibility
 * batch as the title and the open URL — so a block that has lost the
 * words has lost both ways in at once, and there is no per-row
 * permission question here at all.
 *
 * ⚠️ AFTER "Open task", the order the task's own menu already draws — it
 * opens the details, then the screen for doing the work. A reader who has
 * learnt one panel has learnt the other.
 *
 * Pure: a state in, a list of descriptors out.
 *
 * ⚠️ AND THE SERIES ROWS ARE PHASE A2'S, which is where the list stopped
 * being four. A block that repeats can be reshaped or stopped; one that does
 * not can be made to repeat. Both are gated on `state.editor` — see
 * blockStateOf() — except the stop, which needs only the confirm dialog.
 *
 * ⚠️ THE DELETE FORK IS TWO ROWS AND NOT A DIALOG WITH TWO ANSWERS, and
 * this is A2's one real wiring choice. `TasksConfirm.ask()` resolves a
 * BOOLEAN — every one of its twenty call sites reads it as one — so a fork
 * asked through it would have to mean "yes = the series", which is the
 * expensive answer hiding behind the ordinary one. delete-dialog.js is the
 * product's shape for a question with two destructive answers and is
 * task-specific to its bones (it fetches `/items/{id}/delete-preview`
 * for counts a block has no equivalent of). What is left is better than
 * either: the reader picks the ACT on the panel, in words, before anything
 * happens, and each row then confirms its own act in its own sentence. A
 * dialog would have made them choose a scope after they had already pressed
 * "Remove".
 *
 * ⚠️ AND "Stop repeating" IS "Remove the series". There is one endpoint
 * behind it — the rule delete, which takes the rule and its future attached
 * occurrences — so a separate "Remove the series" row would be a second name
 * for one act, which is the failure `open_in_focus` is shared to avoid. The
 * row says what the reader wants (the habit ends) and its confirm says what
 * that costs (the planned hours still to come go; the past stays).
 *
 * ⚠️ THE REMOVE ROW IS RE-WORDED ON A SERIES MEMBER, not moved or removed.
 * "Remove" beside "Stop repeating" reads as if it might take both; "Remove
 * this time block" cannot. Same action, same endpoint, same danger tone —
 * only the word changes, and only where there is something to tell it apart
 * from.
 *
 * @param state
 *        `task` is `data-block-task` — what the drawer is ASKED FOR, as
 *        against `open`, which is where the row GOES. Both are read here;
 *        the shape had only listed the second. `recurrence` is the rule id,
 *        drawn only where there is a readable series. {@see blockStateOf()}.
 */
function blockItemsFor(state: BlockState): Item[] {
  const items: Item[] = [];
  const series = !!state.recurrence;

  items.push(state.done
    ? { action: 'block-undone', label: t('time_block_mark_undone'), icon: 'fa-rotate-left' }
    : { action: 'block-done', label: t('time_block_mark_done'), icon: 'fa-circle-check' });

  // ⚠️ THE ONE ROW ON THIS PANEL THAT TOUCHES THE TASK, and it is a
  // SECOND row rather than the tick doing two things. Ticking a block
  // says something about the reader's own hours; finishing the work is a
  // fact the whole board sees, with an event, a notification and a
  // successor if it repeats — folding the two into one press would mean
  // a reader who wanted to strike an hour through completing work that
  // is not done. Two rows, two sentences, one press each.
  //
  // ⚠️ AND IT IS GATED ON THE SERVER'S OWN NARROWER ANSWER rather than on
  // `state.task`. That attribute is the VISIBILITY answer — a reader may
  // plan an hour against a task on a board they can only view, and a
  // block whose task somebody already ticked still carries it — so
  // TimeBlockReader resolves "still open, and editable by this reader"
  // separately and the chip states it as `data-block-task-do`. Drawing
  // off the id instead would offer a row `/items/{task}/complete`
  // answers 403, which is the menu lying about itself.
  //
  // ⚠️ ONLY BESIDE "Mark done", NEVER BESIDE "Mark not done". Unticking a
  // block is the reader taking a claim back, and there is no "and reopen
  // the task" that belongs under it: reopening is a different act with a
  // different event, on the task's own menu.
  //
  // ⚠️ A SQUARE TICK AND NOT THE CIRCLE ABOVE IT. Two rows one pixel
  // apart wearing the same mark is how the wrong one gets pressed, and
  // the difference has to be visible before the words are read.
  if (!state.done && state.taskDo) {
    items.push({
      action: 'block-done-task',
      label: t('time_block_mark_done_complete'),
      icon: 'fa-square-check'
    });
  }

  if (state.open) {
    items.push({ action: 'block-open', label: t('time_block_open_task'), icon: 'fa-eye' });
  }

  // ⚠️ THE TASK MENU'S OWN KEY AND ICON, not a second pair meaning the
  // same thing. `open_in_focus` is already in the `js` block in all
  // three languages and `fa-circle-dot` is already what that row wears
  // — a block's way to the focus screen is the SAME act, so it says the
  // same word.
  if (state.focus) {
    items.push({ action: 'block-focus', label: t('open_in_focus'), icon: 'fa-circle-dot' });
  }

  // ⚠️ ITS OWN GROUP, BETWEEN THE OPENERS AND THE DANGER ROWS. Repeating
  // is neither a way out of the page nor a delete: it is the one act here
  // that changes what the CLOCK will look like next week, and a row for it
  // sitting against "Open in focus" would be read as another way to look
  // at something.
  //
  // ⚠️ AND THE SAME ↻ THE BADGE DRAWS. `fa-rotate` is what the chip and
  // the Today row wear when a block repeats, so the row that made it
  // repeat wears the mark it put there.
  if (state.editor) {
    items.push({ separator: true });
    items.push(series
      ? {
        action: 'block-recur-edit',
        label: t('time_block_recur_edit'),
        icon: 'fa-rotate'
      }
      : {
        action: 'block-repeat',
        label: t('time_block_recur_repeat'),
        icon: 'fa-rotate'
      });
  }

  items.push({ separator: true });
  items.push({
    action: 'block-remove',
    label: series
      ? t('time_block_recur_remove_one')
      : t('time_block_remove'),
    icon: 'fa-trash',
    danger: true
  });

  if (series) {
    items.push({
      action: 'block-recur-stop',
      label: t('time_block_recur_stop'),
      icon: 'fa-circle-stop',
      danger: true
    });
  }

  return items;
}

/**
 * What the page said about this block, read off the element it drew.
 *
 * ⚠️ `data-block-id`, AND NEVER `data-task-id`. That is the whole of the
 * identity rule: a block carries its own attribute precisely so that every
 * script binding the task's — the drawer, both calendar engines,
 * list-dnd.js, resort.js, the row cursor and the rest of the twenty files
 * that reach for it — walks straight past it. This menu is the one file that
 * knows both, and it routes on which attribute is there rather than trying
 * one and falling back to the other.
 */
function blockStateOf(element: Element): BlockState {
  return {
    block: element.getAttribute('data-block-id') || '',
    done: element.classList.contains('is-done'),
    // A URL, not a task id: the row navigates to the product's one
    // stable link and this file never builds one for a block.
    open: element.getAttribute('data-block-open') || '',
    // ⚠️ AND NOW A TASK ID AS WELL, which is not a contradiction of the
    // line above it. `open` is where the block GOES; `task` is what the
    // drawer is ASKED FOR — that panel fetches `/items/{id}` for
    // itself and takes an id, not a place. Two facts, one visibility
    // answer: TimeBlockReader stamps `data-block-task` under exactly the
    // condition it stamps `data-block-open`, so a block that can be
    // peeked can also be navigated to and neither outlives the other.
    //
    // ⚠️ `data-block-task`, AND STILL NEVER `data-task-id`. The whole
    // identity rule stands: the drawer's own click handler,
    // calendar-dnd.js, calendar-span.js, list-dnd.js, resort.js,
    // the row cursor and every other binder read the second, and a block
    // wearing it would be handed to all of them. This file is
    // the one that knows both spellings, and it reads a block's task
    // only to hand the id to a panel — never to write.
    task: element.getAttribute('data-block-task') || '',
    // ⚠️ AND WHETHER THAT TASK MAY BE FINISHED FROM HERE, which is a
    // FOURTH fact and not `task` read a second way. `data-block-task`
    // is the visibility answer; this one is the server having also
    // asked whether the task is still open and whether this reader
    // holds an editor role on some board it is on. A reader may plan an
    // hour against work they may only watch, so the two come apart —
    // which is the whole reason TimeBlockReader resolves them
    // separately and the partials stamp them under two `@if`s.
    //
    // ⚠️ A BARE ATTRIBUTE, READ WITH hasAttribute(). It carries no
    // value: there is nothing to say beyond "yes", and a `="1"` would
    // be a second spelling for the same fact that some future partial
    // writes as `="true"`. Absent is the safe half — no row.
    taskDo: !!(element.hasAttribute && element.hasAttribute('data-block-task-do')),
    // ⚠️ AND SO IS THIS ONE. `'/focus?task=' + id` is what the
    // TASK menu writes, because a task chip carries an id this file
    // may read; a block carries none by design, so the focus URL is
    // the server's to have built — TimeBlockReader names the route,
    // in the same batch that decided the block still has a task worth
    // linking to.
    focus: element.getAttribute('data-block-focus') || '',
    // ⚠️ THE RULE'S ID, AND IT IS A THIRD ID SPACE. `block` is a row in
    // `task_time_blocks`, `task` is a row in `tasks`, and this is a row
    // in `task_time_block_recurrences` — three tables, three endpoints,
    // and the whole reason each has an attribute of its own is that the
    // cost of confusing two of them is a delete landing on the wrong
    // one. Present only where TimeBlockReader could actually READ the
    // rule, so its presence means "there is a series here to act on"
    // rather than "this row names a series".
    recurrence: element.getAttribute('data-block-recurrence') || '',
    // ⚠️ THE SHAPE, AND IT IS ALLOWED TO BE MISSING. Only the editor
    // reads it, and only to decide what the form opens on — so a rule
    // whose shape did not travel still edits and still stops, it just
    // opens on the defaults. Passed on as the raw string: this file
    // parses no payloads, and a JSON.parse here would put the menu's own
    // rendering behind a try/catch for a fact no row of it depends on.
    repeat: element.getAttribute('data-block-repeat') || '',
    // ⚠️ ASKED OF THE ENGINE, the way planStateOf()'s `slot` asks
    // planner.js. THIS USED TO SAY "block-repeat.js is loaded by the
    // product's layout, so it is normally there" — that file is deleted,
    // phase 8 part 2b round 4a, 2026-09-17. `web/chrome/blockRepeatStore.ts`
    // publishes `window.TasksBlockRepeat` at import time now, and
    // `web/chrome/Shell.tsx` mounts `BlockRepeatDialogHost.tsx` (which
    // imports it) on every Inertia page, so it is normally there for the
    // same reason — but the two rows that open it must not be drawn on a
    // page where it is not, because "a menu that offers what it cannot do
    // is still the product lying about itself".
    //
    // ⚠️ AND IT DOES NOT GATE "Stop repeating", which needs only the
    // confirm dialog. A page missing the editor can still end a series;
    // it just cannot reshape one.
    editor: !!(win.TasksBlockRepeat && win.TasksBlockRepeat.ask)
  };
}

/**
 * What the menu offers for one GOOGLE CALENDAR MEETING.
 *
 * ⚠️ THREE ROWS, AND THEY ARE THE WHOLE OF WHAT A MEETING CAN BE ASKED
 * HERE. This product did not create the event and cannot change it: there
 * is no complete, no assignee, no deadline, no bin. What it can do is show
 * the reader what the meeting says, hand them over to the place it is
 * edited, and let them turn the volume down.
 *
 * ⚠️ "Open the meeting" IS FIRST BECAUSE IT IS WHAT THE CHIP ITSELF DOES.
 * A press opens the panel; the row is here for the reader who arrived by
 * right-click and for the keyboard, and putting it anywhere but first would
 * make the menu disagree with the gesture beside it.
 *
 * ⚠️ AND IT IS GATED ON `window.TasksEventDetail` HAVING LOADED, the rule
 * planItemsFor() states: a menu that offers what it cannot do is still the
 * product lying about itself. THIS USED TO SAY "event-detail.js HAVING
 * LOADED... The layout loads that file on every page" — that file is
 * deleted, phase 8 part 2b round 4a, 2026-09-17. `web/chrome/
 * eventDetailStore.ts` publishes the same global at import time now, and
 * `web/chrome/Shell.tsx` mounts `EventDetailDialogHost.tsx` (which imports
 * it) on every Inertia page, so this is still the guard rather than the
 * common case.
 *
 * ⚠️ "Open in Google Calendar" RIDES ON THE ATTRIBUTE AND NOT ON THE TYPE.
 * A calendar shared as free/busy publishes no per-event address, and a link
 * that failed the https-and-Google check was stored as null — both arrive
 * here as an absent `data-event-url`, and both mean the same thing: nowhere
 * to go, so no row.
 *
 * ⚠️ THE HIDE ROW IS NOT A DANGER ROW, and that is not an oversight.
 * Nothing is deleted and nothing is lost: the chip stays where it is at a
 * third of its opacity, because the hour is still spoken for. Painting it
 * red would tell the reader that pressing it costs something.
 *
 * Pure: a state in, a list of descriptors out.
 */
function eventItemsFor(state: EventState): Item[] {
  const items: Item[] = [];

  if (state.panel) {
    items.push({ action: 'event-open', label: t('event_open_details'), icon: 'fa-eye' });
  }

  if (state.url) {
    items.push({
      action: 'event-google',
      label: t('event_open_google'),
      icon: 'fa-arrow-up-right-from-square'
    });
  }

  if (items.length) {
    items.push({ separator: true });
  }

  items.push(state.hidden
    ? { action: 'event-show', label: t('event_show'), icon: 'fa-eye' }
    : { action: 'event-hide', label: t('event_hide'), icon: 'fa-eye-slash' });

  return items;
}

/**
 * What the page said about this meeting, read off the chip it drew.
 *
 * ⚠️ `data-event-id` IS GOOGLE'S OWN ID AND NEVER `data-task-id`. See
 * EVENT_TARGETS — this file is the one place that knows six identities, and
 * it routes on which attribute is there rather than trying one and falling
 * back. A fallback is how a meeting's Hide would one day post to a task's
 * /delete.
 */
function eventStateOf(element: Element): EventState {
  return {
    event: element.getAttribute('data-event-id') || '',
    // ⚠️ A URL THE SERVER PUT ON THE CHIP, never one built here. This
    // file assembles no address for an event, exactly as it assembles
    // none for a block — and the one on the chip was validated to https
    // on a Google host when it was STORED, which is a check no
    // concatenation here could repeat.
    url: element.getAttribute('data-event-url') || '',
    // ⚠️ THE ATTRIBUTE, NOT THE CLASS. `is-muted` is what the reader
    // sees and this is what the menu asks — one fact drawn twice,
    // because a class is a look and an attribute is an answer. Reading
    // the class would tie this panel to a stylesheet's spelling.
    hidden: element.getAttribute('data-event-hidden') === '1',
    // ⚠️ ASKED OF THE ENGINE, the way blockStateOf()'s `editor` asks
    // block-repeat.js. THIS USED TO SAY "the panel is loaded by the
    // product's layout, so it is normally there" — that file is deleted,
    // phase 8 part 2b round 4a, 2026-09-17; see blockStateOf()'s own note
    // above for the replacement. `web/chrome/eventDetailStore.ts`
    // publishes `window.TasksEventDetail` at import time now, and
    // `web/chrome/Shell.tsx` mounts `EventDetailDialogHost.tsx` (which
    // imports it) on every Inertia page, so it is normally there for the
    // same reason — but the row that opens it must not be drawn on a page
    // where it is not.
    panel: !!(win.TasksEventDetail && win.TasksEventDetail.open)
  };
}

/**
 * What the menu offers for one PLANNER BACKLOG ROW.
 *
 * ⚠️ THREE ROWS, AND THE SET IS THE PAGE'S SUBJECT RATHER THAN THE TASK'S.
 * A backlog row is a task, so almost everything in itemsFor() would
 * COMPILE here — and every one of those acts belongs on a screen that
 * draws its own control for it. What `/plan` is for is deciding when
 * the work happens: look at it, go and do it, or put it on the clock. A
 * "Mark complete" two pixels from a drag that sets aside tomorrow morning
 * is the one row that could be pressed by mistake and could not be undone
 * from this page at all.
 *
 * ⚠️ EVERY ROW IS GATED ON SOMETHING THE PAGE ACTUALLY HAS, the rule
 * blockItemsFor() follows: "Open task" and "Open in focus" each on a URL
 * the SERVER built and the row carries — see planStateOf(), which reads
 * the first of them off two different places because two hosts draw this
 * row — and the last one on planner.js having loaded at all. A menu that
 * offers what it cannot do is still the product lying about itself.
 *
 * ⚠️ AND THE LAST ROW DOES NOT SAY "FREE". It calls agenda.js's planFor(),
 * which books the next five-minute mark at or after now — the top of the
 * drawn window on any day that is not today — and looks at nothing else on
 * the clock. Overlapping blocks are legal in this product; a row promising a
 * free slot would be promising a search nothing performs.
 *
 * Pure: a state in, a list of descriptors out.
 */
function planItemsFor(state: PlanState): Item[] {
  const items: Item[] = [];

  if (state.open) {
    // ⚠️ THE BLOCK MENU'S OWN STRING. "Open task" is one act with one
    // name, and a second key for it is how one word comes to be
    // translated two ways — the argument `open_in_focus` already
    // settled for a block's focus row.
    items.push({ action: 'backlog-open', label: t('time_block_open_task'), icon: 'fa-eye' });
  }

  if (state.focus) {
    items.push({ action: 'backlog-focus', label: t('open_in_focus'), icon: 'fa-circle-dot' });
  }

  if (state.slot) {
    items.push({
      action: 'backlog-slot',
      label: t('plan_menu_next_slot'),
      icon: 'fa-hourglass-half'
    });
  }

  // ⚠️ THE ONLY WAY TO CHOOSE AN HOUR WITHOUT A POINTER. The three other
  // ways of setting time aside on that page all need one — the drag by
  // definition, the clock's empty-hour composer opens on a press, and the
  // row above books wherever the server found room. A reader on a keyboard
  // could plan, and could not say WHEN, which on a screen whose whole
  // subject is when is the wrong thing to be unable to do.
  //
  // ⚠️ AND THE ELLIPSIS IS EARNED HERE, where the row above refuses it:
  // "Plan time…" promises a question, and this one asks it. See
  // `plan_menu_next_slot`'s own note, which argues the other half.
  if (state.at) {
    items.push({
      action: 'backlog-at',
      label: t('plan_menu_at'),
      icon: 'fa-clock'
    });
  }

  return items;
}

/**
 * What the page said about this backlog row, read off the element it drew.
 *
 * ⚠️ `data-plan-task`, AND NEVER `data-task-id` — see PLAN_TARGETS. This
 * file is the one place that knows all three identities, and it routes on
 * which attribute is present rather than trying one and falling back.
 *
 * ⚠️ "Open task" IS A URL THE SERVER BUILT, AND IT IS READ IN TWO PLACES
 * BECAUSE THERE ARE TWO HOSTS. The rule `data-block-open` states is that
 * this file assembles no URL for anything, and BOTH arms below keep it —
 * neither cuts an id into a path. Blade's backlog row drew its title as
 * `<a class="tasks-plan-row-title" href>` rendered from
 * `route('app.items.open', …)`, so that element's `href` IS the server's
 * answer; a React `/plan` (`ui/app/plan/PlanBacklogRow.tsx`) draws the
 * same server-built URL as `data-plan-open`, off
 * `PlannerController::show()`'s own `planOpenHrefs` — the exact shape
 * `data-plan-focus` beside it already takes, and the exact shape
 * `data-block-open` takes on a block. A row carrying neither simply loses
 * the row.
 *
 * ⚠️ AND THE ATTRIBUTE IS A SECOND ARM RATHER THAN A REPLACEMENT — the
 * same additive shape `openMenu()`'s `'#tasks-drawer, [data-task-panel]'`
 * takes a thousand lines below, and for the same reason: one file, two
 * hosts, until Phase 8 retires it. The anchor is asked FIRST because
 * where it exists it is the row's VISIBLE address — what a modified click
 * follows, what "Copy task link" copies, what the page does with no JS —
 * and a menu that offered a different URL than the name beside it would
 * be two answers to one question. The React arm is second because there
 * is no anchor there to disagree with.
 *
 * ⚠️ AND AN `href` ALONE WOULD NOT HAVE BEEN ENOUGH ON THE REACT ROW,
 * which is what made this gap survive being written down. The lookup is
 * BY THE CLASS, and `TierAStaysPortableTest` forbids a `className`
 * anywhere under `resources/js/ui/` — so a Tier A row can never carry
 * `.tasks-plan-row-title` however its title is drawn, and the first arm
 * answers `''` there no matter what. The marker is the only arm that can
 * reach it.
 *
 * ⚠️ AND `slot` ASKS THE ENGINE, the way `stateOf()`'s `nest` asks
 * list-dnd.js. Whether a row can be booked at the next mark is a question
 * about the CLOCK beside it — which day is on screen, where the window
 * opens, what is left of the estimate — and planner.js is where all three
 * are known. It exports `planNextSlot` only once it has found a canvas and
 * a backlog, so its absence is "there is no clock here", which is exactly
 * when the row should not be drawn.
 */
function planStateOf(element: Element): PlanState {
  const link = element.querySelector ? element.querySelector('.tasks-plan-row-title') : null;

  return {
    plan: element.getAttribute('data-plan-task') || '',
    open: (link && link.getAttribute('href')) || element.getAttribute('data-plan-open') || '',
    focus: element.getAttribute('data-plan-focus') || '',
    slot: !!(win.TasksPlanner && win.TasksPlanner.planNextSlot),
    // ⚠️ THE WINDOW ASKS FOR ITSELF, the `slot` bargain one line up: a
    // page that never loaded plan-at.js gets a menu one row shorter
    // rather than a row that throws. That file's own DOM guard is the
    // modal, which the planner draws and nothing else does.
    at: !!(win.TasksPlanAt && win.TasksPlanAt.open)
  };
}

/**
 * What the menu offers for one FILE.
 *
 * ⚠️ BOTH ROWS ARE GATED ON A URL THE SERVER STAMPED, the rule
 * blockItemsFor() and planItemsFor() already follow. An attachment whose
 * task the reader has lost sight of arrives with no `data-file-task` — the
 * cabinet resolved neither — and the row is simply absent rather than a
 * link to a 404.
 */
function fileItemsFor(state: FileState): Item[] {
  const items: Item[] = [];

  // ⚠️ LOOKING AT IT COMES FIRST, because it is what the row's own click
  // now does — a menu whose top row is the gesture the reader already has
  // is a menu that teaches itself. Gated on TWO things: the server saying
  // there is something to show, and the lightbox having loaded. Either
  // absent and the act cannot happen, so the row is not drawn.
  if (state.kind && win.TasksFilePreview && win.TasksFilePreview.showRow) {
    items.push({ action: 'file-preview', label: t('preview_file'), icon: 'fa-eye' });
  }

  // ⚠️ AND SAVING IT IS A SEPARATE ACT, said out loud. This row used to be
  // "Open file" over the download route, which is a word that promises a
  // look and delivers a file on the disk — the one place in this menu
  // where the label and the outcome could disagree.
  if (state.open) {
    items.push({ action: 'file-download', label: t('download_file'), icon: 'fa-download' });
  }

  // ⚠️ THE BLOCK MENU'S OWN STRING, for the reason the backlog row gives:
  // "Open task" is one act with one name, and a second key for it is how
  // one word comes to be translated two ways.
  if (state.task) {
    items.push({ action: 'file-task', label: t('time_block_open_task'), icon: 'fa-list-check' });
  }

  return items;
}

/**
 * What the page said about this file, read off the element it drew.
 *
 * ⚠️ URLS, NOT IDS, and this file assembles neither — the rule
 * `data-block-open` states. The cabinet knows which task an attachment
 * hangs off and whether this reader may still see it; a link built here
 * from an id would be one drawn for a task they have lost sight of.
 */
function fileStateOf(element: Element): FileState {
  return {
    file: element.getAttribute('data-file-id') || '',
    open: element.getAttribute('data-file-open') || '',
    task: element.getAttribute('data-file-task') || '',
    // ⚠️ WHAT IT MAY BE SHOWN AS, and its absence means "nothing". The
    // server resolved it — AttachmentPreview, the same answer the
    // preview route enforces — so a guess from the filename here would
    // be a second opinion able to disagree with the endpoint.
    kind: element.getAttribute('data-file-kind') || '',
    // The row itself, because the lightbox reads the file's name and
    // size off it as well. {@see TasksFilePreview.showRow}.
    on: element
  };
}

/**
 * What the menu offers over the empty part of a board column.
 *
 * Pure: a state in, a list out — the rule itemsFor() follows, and the
 * reason the one guard here is testable without a board.
 *
 * @param state
 */
function columnItemsFor(state: ColumnState): Item[] {
  if (!state.column || !state.canEdit) {
    return [];
  }

  // ⚠️ ONE ROW, AND IT MEANS THE FOOT OF THE COLUMN. Pressing an empty
  // stretch is how a reader says "at the end" — the slot the "Add task"
  // button already stands in — so this is that button, reachable without
  // scrolling a full column to find it.
  return [{ action: 'add-here', label: t('add_task_here'), icon: 'fa-plus' }];
}

/**
 * The column under the pointer, and whether it may be added to.
 *
 * ⚠️ THE PERMISSION IS READ OFF THE COLUMN'S OWN "ADD TASK" BUTTON, not off
 * a page-wide flag and not off a new attribute. The board draws that button
 * exactly where a task may be added — a section, on a board this reader may
 * arrange (see app.partials.board) — so the menu offers what the screen
 * already offers, and a column that grew a new reason to refuse cannot be
 * offered here by a second rule that forgot about it.
 *
 * @param element Anything inside a column.
 */
function columnStateOf(element: Element): ColumnState {
  const column = element.closest
    ? element.closest('.tasks-column[data-section-id]')
    : null;

  return {
    column: column,
    canEdit: !!(column && column.querySelector('.tasks-column-foot .tasks-add-task'))
  };
}

/**
 * The quick deadlines, as `Y-m-d` strings, from a given day.
 *
 * ⚠️ COMPUTED FROM TODAY, not from the task's own date. "Tomorrow" means
 * tomorrow to the person reading the screen; measured from a task already
 * three weeks out it would mean a date nobody could name from the label.
 *
 * ⚠️ AND FORMATTED BY HAND, never through toISOString(). That serialises
 * local midnight as UTC, which east of Greenwich is the day before — the
 * bug that walked every due date in this product one day earlier, and the
 * reason CalendarWindow and calendar-create.js both pass Y-m-d strings
 * around instead of Dates.
 *
 * ⚠️ "THIS WEEKEND" IS THE COMING SATURDAY, and on a Saturday it is TODAY
 * rather than a week away: somebody right-clicking on Saturday morning to
 * say "this weekend" means the one they are in. On a Sunday it is the same
 * day for the same reason — the weekend they are in has one day left.
 *
 * Pure, so every boundary here is testable without a clock.
 *
 * @param today
 */
export function quickDates(today: Date): { today: string; tomorrow: string; weekend: string; monday: string; week: string } {
  const day = today.getDay();
  // 0 is Sunday in JS; the product reads a week as Monday-first.
  const untilSaturday = day === 6 || day === 0 ? 0 : 6 - day;
  const untilMonday = day === 0 ? 1 : 8 - day;

  return {
    today: ymd(today),
    tomorrow: ymd(shift(today, 1)),
    weekend: ymd(shift(today, untilSaturday)),
    monday: ymd(shift(today, untilMonday)),
    week: ymd(shift(today, 7))
  };
}

/**
 * @param from
 * @param days
 */
function shift(from: Date, days: number): Date {
  const moved = new Date(from.getFullYear(), from.getMonth(), from.getDate());

  moved.setDate(moved.getDate() + days);

  return moved;
}

/**
 * @param date
 * @returns `Y-m-d`, in the reader's own timezone.
 */
function ymd(date: Date): string {
  return date.getFullYear()
    + '-' + ('0' + (date.getMonth() + 1)).slice(-2)
    + '-' + ('0' + date.getDate()).slice(-2);
}

/**
 * The row of deadlines that sits above everything else in the menu.
 *
 * ⚠️ ICONS, NOT ROWS, and that is why they are their own kind of item:
 * five more full-width lines would double the height of a menu whose other
 * items are verbs. These are one verb — "move this" — with five answers, so
 * they read as a toolbar and are labelled by tooltip.
 *
 * ⚠️ ON EVERY CALENDAR, and it was the agenda alone. The argument for that
 * was that a month grid already shows tomorrow as a cell you can drag onto
 * — true, and beside the point: a drag needs a mouse, and the cell has to
 * be on screen. "Next Monday" from the 28th is in a month the reader is not
 * looking at. The row is drawn wherever a chip is, and nowhere else: a
 * board's cards and a list's rows have their own date controls.
 *
 * @param canEdit
 */
function quickDateItems(canEdit: boolean): Item[] {
  if (!canEdit) {
    return [];
  }

  return [
    { action: 'date:today', label: t('due_today'), icon: 'fa-calendar-day' },
    { action: 'date:tomorrow', label: t('due_tomorrow'), icon: 'fa-sun' },
    { action: 'date:weekend', label: t('due_this_weekend'), icon: 'fa-couch' },
    { action: 'date:monday', label: t('due_next_monday'), icon: 'fa-angles-right' },
    { action: 'date:week', label: t('due_in_a_week'), icon: 'fa-calendar-plus' },
    { action: 'date:none', label: t('due_remove'), icon: 'fa-calendar-xmark' }
  ];
}

/**
 * The "Convert to" submenu.
 *
 * The kind the task already is carries a tick rather than being dropped:
 * a menu that hides the current state makes the reader guess what they are
 * converting FROM.
 *
 * ⚠️ THE LAST TWO ROWS ARE VERBS AMONG STATES, and they are here anyway.
 * "Subtask" asks which task to hang this one under; "Note" takes the work
 * off the space and leaves a page of the space's knowledge behind. Neither
 * can carry a tick — the task is never already one — which is why
 * `current` is optional and read as false.
 *
 * @param type The kind it is now.
 */
function convertItems(type: string): Item[] {
  const current = type || 'task';

  return [
    { action: 'type:task', label: t('type_task'), icon: 'fa-circle-check', current: current === 'task' },
    { action: 'type:milestone', label: t('type_milestone'), icon: 'fa-diamond', current: current === 'milestone' },
    { action: 'type:approval', label: t('type_approval'), icon: 'fa-stamp', current: current === 'approval' },
    { action: 'subtask', label: t('convert_subtask'), icon: 'fa-diagram-project' },
    { action: 'note', label: t('convert_note'), icon: 'fa-note-sticky' },
    // ⚠️ LAST, AND IT IS THE BIGGEST OF THEM. The three above change
    // what KIND of task this is and leave it where it stands; "Subtask"
    // moves it under another; "Note" takes it off the space. This one
    // makes a whole space out of it and moves its children in, which is
    // the act nobody should reach by aiming for the row above.
    { action: 'space', label: t('convert_space'), icon: 'fa-folder-tree' }
  ];
}

/**
 * The "Priority" submenu.
 *
 * ⚠️ URGENT FIRST, which is PriorityBucket::ORDER's reading order and not
 * this file's opinion: a priority list is opened to raise something, and
 * every other screen in the product that orders by priority puts urgent at
 * the top.
 *
 * ⚠️ THE ONE IT ALREADY IS CARRIES A TICK rather than being dropped, for
 * the reason convertItems() gives — and it matters more here, because a
 * card states its priority as a colour rather than as a word. On a task
 * nobody has ranked, nothing is ticked, which is the honest answer.
 *
 * ⚠️ AND THERE IS NO "NONE" ROW. A null priority is a task nobody has
 * decided about, and no control in this product can put one back: the
 * drawer's select and the list's picker both offer the same four. Offering
 * to clear it HERE would make the right-click menu the only way to reach a
 * state the two screens that draw it cannot show as a choice.
 *
 * `priority` doubles as the value and the translation key's suffix, the way
 * quick add's chips read it (`t('priority_' + value)`).
 *
 * @param priority The rank it carries now, or '' when nobody has said.
 */
function priorityItems(priority: string): Item[] {
  const now = priority || '';

  // ⚠️ ONE LIST, AND IT LIVES IN `ui/app/quickAdd/quickAddCalc.ts` NOW —
  // `web/quickAdd/box.ts` did until round 4b-ii (2026-09-18) deleted it. The
  // same four ranks with the same glyphs are drawn by
  // `ui/app/quickAdd/panels/PriorityPanel.tsx`, off the same array, and a
  // reader meets both over the same task — so this file reads them rather
  // than keeping a copy that can disagree about an icon or an order.
  // `web/chrome/quickAddStore.ts`'s `publishQuickAdd()` is what puts the
  // array on `window.TasksQuickAdd.RANKS` below.
  //
  // ⚠️ READ AT RENDER TIME, on purpose and for the reason renderActs()
  // gives about this file's own export: a menu is built from a click,
  // long after every script on the page has run. THAT USED TO MAKE THE
  // ORDER A NON-QUESTION — `box.ts` was one more `<script src>` in the SAME
  // Blade-layout script list this file's own entry concatenates
  // (`app-layouts-admin-2.js`/`-6.js`), always evaluated before a click
  // could reach here. It no longer is: `publishQuickAdd()` now runs from
  // `QuickAddHost.tsx`'s module scope, reached through `Shell.tsx`'s OWN
  // bundle, which this file's entry does not import at all. Both bundles
  // still finish evaluating before the page can take its first click, on
  // any page that mounts `Shell.tsx`, so a click still finds the publish
  // done in practice — but that is a claim about the ISLAND being present,
  // not about this file's own script order, and round 4b-i's search overlay
  // (`app-layouts-admin-2.js`'s own docblock) already leans on the identical
  // argument for `window.TasksSearchModal`. Either way it fails silently:
  // an empty answer, if the island were ever missing or slow, is a menu
  // missing a submenu rather than one that throws.
  const ranks = (win.TasksQuickAdd && win.TasksQuickAdd.RANKS) || [];

  return ranks.map(function (rank) {
    return {
      action: 'rank:' + rank.value,
      label: t('priority_' + rank.value),
      icon: rank.icon,
      // Drawn on the row so the stylesheet can colour the glyph with
      // the SAME vocabulary the board's cards use — see
      // `.tasks-card[data-priority=…]::before` in tasks.css.
      priority: rank.value,
      current: now === rank.value
    };
  });
}

/**
 * What a rank row asks the server for, or null when it asks for nothing.
 *
 * ⚠️ THE ROW IT ALREADY WEARS IS A NO-OP, NOT A SAVE. It carries a tick, so
 * pressing it means "yes, that one" — and every write in this menu reloads
 * the page, which would throw the reader's place away to change nothing.
 *
 * ⚠️ THE SAME ENDPOINT THE DRAWER AND THE LIST USE, with the one field.
 * `title` is `sometimes` on an edit precisely so a partial payload is
 * legal; a priority-only endpoint would be a third way to write the column.
 *
 * Pure, so the guard and the payload are tested by running them rather than
 * by reading the source for the shape of them.
 *
 * @param action `rank:<value>`.
 * @param now The rank the task carries, '' when nobody has said.
 * @param id
 */
function rankWrite(action: string, now: string, id: string | number): RankWrite | null {
  const wanted = action.slice('rank:'.length);

  if (wanted === (now || '')) {
    return null;
  }

  return { url: '/items/' + id + '/update', payload: { priority: wanted } };
}

/**
 * The flyouts, by the name their row carries in `data-menu-submenu`.
 *
 * ⚠️ A REGISTRY RATHER THAN A BRANCH, because openSub() and run() both have
 * to agree on which panel a row opens — and they used to agree by both
 * hard-coding "convert", which is a pair of assumptions rather than a fact.
 * A row's `submenu` name is the key here and nothing else needs to know.
 *
 * The label is a function so the string is resolved when the panel opens,
 * not when this file loads: window.t may not be there yet at load.
 */
const SUBMENUS: Record<string, Submenu> = {
  convert: {
    label: function () { return t('convert_to'); },
    items: function (state) { return convertItems(state.type); }
  },
  priority: {
    label: function () { return t('priority'); },
    items: function (state) { return priorityItems(state.priority); }
  },
  snooze: {
    label: function () { return t('snooze'); },
    items: function () {
      return [
        { action: 'snooze:tomorrow', label: t('snooze_tomorrow'), icon: 'fa-sun' },
        { action: 'snooze:weekend', label: t('snooze_weekend'), icon: 'fa-couch' },
        { action: 'snooze:monday', label: t('snooze_next_week'), icon: 'fa-angles-right' },
        { action: 'snooze:pick', label: t('snooze_pick'), icon: 'fa-calendar-plus' },
        { action: 'snooze:someday', label: t('someday_move'), icon: 'fa-moon' }
      ];
    }
  }
};

/**
 * The flyout one name asks for, or null.
 *
 * ⚠️ NULL, NEVER A DEFAULT. This used to fall back to `convert`, which
 * turns "somebody added a row and forgot to register its panel" into a
 * panel that OPENS, is labelled "Convert to", and holds convert's writes —
 * so a reader pressing what they think is a label picker converts the
 * task's kind instead, with the milestone warning the only thing between
 * them and a cleared start date. A row whose panel does not exist opens
 * nothing.
 *
 * @param name The `data-menu-submenu` value.
 */
function submenuFor(name: string): Submenu | null {
  return Object.prototype.hasOwnProperty.call(SUBMENUS, name) ? SUBMENUS[name] : null;
}

/** One row `/items/:id/parent-options` offers — a task this one may become a sub-task of. */
interface ParentOption {
  id: number;
  title: string;
}

/**
 * What this task may be made a sub-task OF.
 *
 * ⚠️ The options come from the SERVER. A list built from what happens to be
 * on the page would offer the task itself, its own descendants, and
 * anything already at the depth limit — three refusals the reader would
 * meet only after clicking.
 *
 * @param id
 */
function parentOptions(id: string): Promise<ParentOption[]> {
  return fetch('/items/' + id + '/parent-options', { headers: { Accept: 'application/json' } })
    .then(function (response) { return response.json(); })
    .then(function (parsed: { options?: ParentOption[] } | null) { return (parsed && parsed.options) || []; });
}

/**
 * Carry out one row of the "Convert to" list.
 *
 * ⚠️ ONE IMPLEMENTATION FOR TWO MENUS. The right-click menu and the
 * drawer's actions menu offer the same four rows, and the milestone warning
 * is why that matters: a conversion asked about in one place and not the
 * other is the same lost start date with a different amount of consent.
 *
 * ⚠️ IT RESOLVES `null` FOR A DECLINED WARNING RATHER THAN RETURNING IT.
 * The question is asked in the product's own window now, so the answer is
 * not known by the time this returns — every caller therefore has to look
 * at what the promise carries rather than at what it got back.
 *
 * @param id
 * @param action `type:<kind>` or `parent:<id>`.
 * @param type The kind it is now.
 * @returns null when the reader declined.
 */
function applyConvert(id: string, action: string, type: string): Promise<Answer | null> {
  if (action.indexOf('parent:') === 0) {
    return post('/items/' + id + '/parent', {
      parent_task_id: Number(action.slice('parent:'.length)),
      // ⚠️ AN END OF THE GROUP, BECAUSE THE FLYOUT NAMES A PARENT AND
      // NOT A SLOT. The reader picked a task out of a LIST OF NAMES;
      // its children are not on screen, so there is no pair of
      // siblings to read a place off and none may be invented. The
      // endpoint stopped accepting an unplaced reparent in 3.6 step
      // 3b -- `at` is `required_without_all:after_id,before_id`, and
      // this branch sent none of the three, so every "Convert to >
      // Subtask" was answered 422 and nothing moved. See
      // ReparentRequest, and list-dnd.js's parentPayload() for the
      // same word said by the drags.
      at: 'end'
    });
  }

  const wanted = action.slice('type:'.length);

  function send(): Promise<Answer> {
    return post('/items/' + id + '/type', { type: wanted });
  }

  // The warning is about LOSING a start date. A milestone has none to
  // lose, and converting away from one takes nothing.
  if (wanted !== 'milestone' || (type || 'task') === 'milestone') {
    return send();
  }

  // ⚠️ Asked before, not explained after. Converting to a milestone DROPS
  // the start date, and a reader who finds that out from the timeline
  // redrawing has lost something they did not agree to.
  //
  // Cast: `web/chrome/confirmStore.ts` publishes `TasksConfirm`
  // unconditionally at module scope (Phase 8) — no document this module
  // runs on ships without it.
  return win.TasksConfirm!.ask({
    title: t('confirm_milestone'),
    costs: [t('confirm_milestone_cost')],
    confirm: t('confirm_milestone_go'),
    icon: 'fa-diamond'
  }).then(function (agreed) {
    return agreed ? send() : null;
  });
}

/**
 * Turn a task into a note, and go and read it.
 *
 * ⚠️ ONE IMPLEMENTATION FOR TWO MENUS, the rule applyConvert() follows: the
 * drawer's actions menu offers the same "Convert to" rows as the
 * right-click menu, and a conversion asked about in one place has to be
 * asked about in both.
 *
 * ⚠️ IT NAVIGATES RATHER THAN RELOADING, which is what makes it different
 * from every other row in that list. The others leave the task where it
 * was; this one bins it, so a reload would answer "what happened to it"
 * with a gap where the card used to be — and in the drawer it would leave a
 * panel open on a task that is no longer there.
 *
 * @param id
 * @returns null when the reader declined.
 */
function convertToNote(id: string | number): Promise<Answer | null> {
  // ⚠️ Asked before, not explained after — the milestone warning's rule,
  // and a stronger case for it: what this drops is everything except the
  // title and the description. Which is why the two halves are drawn as
  // two bullets rather than run together into one long sentence: what
  // survives and what does not are the two things being agreed to.
  //
  // Cast: `web/chrome/confirmStore.ts` publishes `TasksConfirm`
  // unconditionally at module scope (Phase 8) — no document this module
  // runs on ships without it.
  return win.TasksConfirm!.ask({
    title: t('confirm_note'),
    body: t('confirm_note_body'),
    costs: [
      t('confirm_note_keeps'),
      t('confirm_note_loses')
    ],
    confirm: t('confirm_note_go'),
    tone: 'danger',
    icon: 'fa-note-sticky'
  }).then(function (agreed) {
    return agreed ? sendToNote(id) : null;
  });
}

/**
 * @param id
 */
function sendToNote(id: string | number): Promise<Answer> {
  return post('/items/' + id + '/to-note', {}).then(function (parsed) {
    // TasksFlash carries the sentence across the navigation.
    if (win.TasksFlash && win.TasksFlash.set) {
      win.TasksFlash.set(t('converted_to_note'), 'success');
    }

    // Cast: `Answer`'s index signature answers `unknown` for every key,
    // but `TasksNoteController::fromTask` (routes/app.php's `to-note`)
    // always redirects with `{ url }` once post() has confirmed success.
    win.location.href = parsed.url as string;

    return parsed;
  });
}

/**
 * Turn a task into a space, and go and open it.
 *
 * ⚠️ THE SAME SHAPE AS convertToNote() ABOVE, and for the same reasons: one
 * implementation for two menus, asked about before rather than explained
 * after, and it NAVIGATES rather than reloading, because the task it was
 * asked about is in the bin by the time the answer arrives.
 *
 * ⚠️ WHAT IT ASKS ABOUT IS A GRANT, WHICH IS RARE IN THIS PRODUCT. A new
 * space is private to whoever made it, so the people with sub-tasks under
 * this task have to be let in or their work would arrive somewhere they
 * cannot open — see TaskSpaceService::fromTask(). That is a permission
 * change, and permission changes in this product are always somebody's
 * deliberate act; this sentence is where it becomes one.
 *
 * @param id
 * @returns null when the reader declined.
 */
function convertToSpace(id: string): Promise<Answer | null> {
  // ⚠️ THE GRANT IS ITS OWN BULLET. It is the line in here that is not
  // about this task at all, and running it into the sentence about the
  // sub-tasks is how it stops being read.
  //
  // Cast: `web/chrome/confirmStore.ts` publishes `TasksConfirm`
  // unconditionally at module scope (Phase 8) — no document this module
  // runs on ships without it.
  return win.TasksConfirm!.ask({
    title: t('confirm_space'),
    body: t('confirm_space_body'),
    costs: [
      t('confirm_space_subtasks'),
      t('confirm_space_grants'),
      t('confirm_space_loses')
    ],
    confirm: t('confirm_space_go'),
    tone: 'danger',
    icon: 'fa-layer-group'
  }).then(function (agreed) {
    return agreed ? sendToSpace(id) : null;
  });
}

/**
 * @param id
 */
function sendToSpace(id: string): Promise<Answer> {
  return post('/items/' + id + '/to-space', {}).then(function (parsed) {
    // TasksFlash carries the sentence across the navigation.
    if (win.TasksFlash && win.TasksFlash.set) {
      win.TasksFlash.set(t('converted_to_space'), 'success');
    }

    // Cast: `Answer`'s index signature answers `unknown` for every key,
    // but `TasksTaskController::toSpace` (routes/app.php's `to-space`)
    // always redirects with `{ url }` once post() has confirmed success.
    win.location.href = parsed.url as string;

    return parsed;
  });
}

/**
 * Where a menu of this size should sit, given where the pointer was.
 *
 * ⚠️ Flipped rather than clamped when it does not fit. Clamping to the
 * bottom edge puts the menu UNDER the pointer, so the first item is
 * whatever the reader's finger is already on — and the release that opened
 * the menu chooses it.
 *
 * @param at Pointer position, in viewport coords.
 * @param size The menu.
 * @param viewport
 */
function position(
  at: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number }
): { left: number; top: number } {
  let left = at.x;
  let top = at.y;

  if (left + size.width > viewport.width - EDGE) {
    left = at.x - size.width;
  }

  if (top + size.height > viewport.height - EDGE) {
    top = at.y - size.height;
  }

  return {
    left: Math.max(EDGE, Math.min(left, viewport.width - size.width - EDGE)),
    top: Math.max(EDGE, Math.min(top, viewport.height - size.height - EDGE))
  };
}

/**
 * Where a submenu should sit, given the row it belongs to and the panel that
 * row is in.
 *
 * ⚠️ TO THE RIGHT, FLIPPED TO THE LEFT WHEN IT DOES NOT FIT — never
 * clamped. A flyout clamped to the right edge lands ON TOP of the menu it
 * came from, which hides the row that explains what it is.
 *
 * ⚠️ AND IT OVERLAPS BY A HAIR (the 4px). A flyout separated from its
 * parent by a gap is a flyout the pointer leaves the menu to reach, and
 * anything that reads "the pointer left" closes it half way across.
 *
 * @param anchor The row, in viewport coords.
 * @param box The panel it sits in.
 * @param size The submenu.
 * @param viewport
 */
function submenuPosition(
  anchor: { top: number },
  box: { left: number; right: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number }
): { left: number; top: number } {
  let left = box.right - 4;

  if (left + size.width > viewport.width - EDGE) {
    left = box.left - size.width + 4;
  }

  // Level with the row, so the eye does not have to find it again.
  let top = anchor.top - 4;

  if (top + size.height > viewport.height - EDGE) {
    top = viewport.height - EDGE - size.height;
  }

  return {
    left: Math.max(EDGE, Math.min(left, viewport.width - size.width - EDGE)),
    top: Math.max(EDGE, top)
  };
}

/**
 * What the page said about this task, read off the element it drew.
 *
 * @param element
 */
function stateOf(element: Element): TaskState {
  const declared = element.getAttribute('data-can-edit');
  // ⚠️ THE SECOND FACT THE ELEMENT MAY ANSWER FOR ITSELF, and it is the
  // same argument `data-can-edit` above already won. Completion was read
  // off `is-done` — a CLASS — and a React row has none, because
  // `@piju/ui` exposes no `className` route at all: every task on
  // /search therefore answered `done: false`, so a completed one was
  // offered "Mark complete" and POSTed /complete to a task that already
  // was, and could not be reopened from that page at all. The attribute
  // is the identity; the class is a style. Blade's rows carry neither
  // spelling of this yet, and `null` still means "ask the class", so
  // every server-rendered view is unchanged.
  const declaredDone = element.getAttribute('data-done');
  // ⚠️ THE ELEMENT MAY ANSWER FOR ITSELF, and exactly one thing does: the
  // search modal's rows. `data-menu-offers` is normally a SCREEN's
  // declaration, read off the document below — but that modal opens over
  // every screen in the product, so a row inside it would grow a priority
  // submenu over a board, lose it over a list, and be offered "Plan
  // time…" over the day agenda for a chip that is not on the clock. A row
  // carrying the attribute itself is saying which sections apply TO IT;
  // an empty value means none do. No view's own task carries it — the
  // scope elements that do are never menu targets — so this changes
  // nothing anywhere else.
  const own = element.getAttribute('data-menu-offers');

  /**
   * @param name
   */
  function offered(name: string): boolean {
    // `~=`'s own word match, done by hand: the same rule offers() gets
    // from the attribute selector, so "dates ranks" answers to either.
    return own === null
      ? offers(name)
      : (' ' + own + ' ').indexOf(' ' + name + ' ') !== -1;
  }

  return {
    id: element.getAttribute('data-task-id'),
    // ⚠️ The ELEMENT ALONE, NO PAGE-WIDE FALLBACK. My Tasks and search span
    // every space the reader belongs to, so there was never a single
    // page-wide answer for either — each row carries its own. A fallback to
    // `window.TASKS_CAN_EDIT` lived here until this file's dead-code sweep
    // (2026-09-18) deleted it: nothing wrote that global, `declared` is
    // never `null` for a row `stateOf()` is actually reached for
    // (`openMenu()` is only ever called on an element `MENU_TARGETS`
    // matched, and every React row that renders `data-task-id` renders
    // `data-can-edit` in the same `dataSet` literal), and `declared === '1'`
    // reads `false` for anything else — the same "absence is `false`" rule
    // the fallback existed to enforce, minus the dead branch.
    canEdit: declared === '1',
    done: declaredDone === null ? element.classList.contains('is-done') : declaredDone === '1',
    type: element.getAttribute('data-task-type') || 'task',
    // ⚠️ OFF THE ELEMENT, and both views that offer the row draw it:
    // `data-priority` is on the board's cards and on the calendar's
    // chips already — it is what the card's colour spine and the
    // list's re-sort are keyed on. An element without it simply has
    // nothing ticked.
    priority: element.getAttribute('data-priority') || '',
    // ⚠️ FACTS ABOUT THE SCREEN, not about the task, and the SCREEN
    // is what states them: `data-menu-offers` on the view's own scope
    // element lists the sections this menu has to draw because nothing
    // on the page draws them in place. A calendar says "dates ranks", a
    // board says "ranks", a list says nothing — it has a date field and
    // a priority select in its own cells, and a second control two
    // pixels away is the one place the two can disagree.
    //
    // ⚠️ ONE RULE, NOT A LIST OF SCOPE CLASSES PER SECTION. This asked
    // the document for `.tasks-calendar-scope`, and then for
    // `.tasks-board-scope, .tasks-calendar-scope` as well — two
    // hand-kept lists in a file the author of the next view is not
    // editing, where a miss is a silently absent row rather than an
    // error. The view declares; this reads.
    //
    // ⚠️ AND IT ASKS THE DOCUMENT rather than climbing from the
    // element: a calendar's undated pile is drawn below the grid and
    // outside it, and that is the set that needs a date most of all.
    quickDates: offered('dates'),
    ranks: offered('ranks'),
    // ⚠️ THE READER'S OWN FACTS, off the shared `mineFlags` prop — no wire row
    // carries them, and a band or the held list is drawn on two screens only.
    pinned: !!win.TasksReaderFlags && win.TasksReaderFlags.of(element.getAttribute('data-task-id')).pinned,
    held: !!win.TasksReaderFlags && win.TasksReaderFlags.of(element.getAttribute('data-task-id')).held,
    renames: !!(element.querySelector && element.querySelector('[data-mine-title][readonly]')),
    // ⚠️ THE SCREEN AND THE ROW BOTH HAVE TO AGREE. `place` is the
    // board saying "a column here IS an order" — see
    // app.partials.board — and the drop zone is the CARD saying it is
    // in one: My tasks draws a last column of work from other people's
    // boards with no zone around it (and no "Add task" button), so a
    // composer opened there would be typing into somebody else's space.
    //
    // ⚠️ WIDENED, ADDITIVELY, FOR A TIER A CARD — N14, stage 3's fix
    // round. `resources/js/ui/app/mine/MineBoardColumn.tsx` renders no
    // `className` at all (Tier A has none to give — checked directly,
    // the word does not occur in `packages/ui/primitives.tsx`); its
    // own dropzone carries `data-tasks-dropzone` instead
    // (`MineBoardColumn.tsx`'s own `dataSet`). Without this half of
    // the selector, `element.closest('.tasks-dropzone')` was `null`
    // for every React card, so the right-click menu's "Add task
    // above/below/here" group silently never appeared on the React
    // board — this file still runs there unmodified, since its own
    // `[data-task-row][data-task-id]` opt-in already matches what
    // Tier A emits. `.tasks-dropzone` (Blade) is untouched; the
    // attribute is a second alternative in the same selector list,
    // never a replacement.
    place: offered('place') && !!(element.closest && element.closest('.tasks-dropzone, [data-tasks-dropzone]')),
    // ⚠️ THE THIRD TOKEN, AND THE NARROWEST. Only the day agenda on My
    // Tasks declares `plan`: it is the one screen that DRAWS a time
    // block, so it is the one screen where making one is visible. The
    // month and the week share this scope element and do not declare
    // it — see app.partials.calendar, where the token is conditional
    // on the controllers' own `$timeBlocks`.
    planTime: offered('plan'),
    // Home books through the tap path; it declares `book` and mounts the host.
    book: offered('book') && !!(win.TasksPlanAt && win.TasksPlanAt.open),
    // ⚠️ ASKED OF THE ENGINE, not read off the element and not
    // declared by the screen. Whether a task can be indented is a
    // question about the tree AROUND it — is there a sibling above,
    // how deep is the branch below — and list-dnd.js is where that is
    // known. It answers null for anything that is not a row of its own
    // list, which is every other view and the drawer's sub-tasks.
    nest: win.TasksListNest && win.TasksListNest.offer
      ? win.TasksListNest.offer(element)
      : null
  };
}

/**
 * Whether the screen has asked the menu to draw one of its sections.
 *
 * @param name A token in `data-menu-offers`.
 */
function offers(name: string): boolean {
  // `~=` is the attribute selector's own word match, so "dates ranks"
  // answers to either with no splitting here — and asking for the TOKEN
  // rather than for the attribute means a page that somehow drew two
  // scopes is answered by whichever declares it, not by whichever came
  // first in the document.
  return !!document.querySelector('[data-menu-offers~="' + name + '"]');
}

/**
 * `window.TasksMenu` — every member, in the order the original object
 * literal wrote them.
 *
 * ⚠️ IT EXTENDS `web/seams.ts`'s OWN `TasksMenu`, so "the seam was typed off
 * the module by reading it" is a compile error the day the two drift apart
 * rather than a screen that silently does nothing — the rule
 * `resources/js/web/offline/offline.ts` set.
 */
export interface TaskMenuApi extends TasksMenu {
  OPENERS: typeof OPENERS;
  MENU_TARGETS: typeof MENU_TARGETS;
  HANDLES: typeof HANDLES;
  LONG_PRESS_MS: typeof LONG_PRESS_MS;
  BLOCK_TARGETS: typeof BLOCK_TARGETS;
  PLAN_TARGETS: typeof PLAN_TARGETS;
  FILE_TARGETS: typeof FILE_TARGETS;
  EVENT_TARGETS: typeof EVENT_TARGETS;
  itemsFor: typeof itemsFor;
  openMenu: typeof openMenu;
  openPlanMenu: typeof openPlanMenu;
  openBlockMenu: typeof openBlockMenu;
  openEventMenu: typeof openEventMenu;
  blockItemsFor: typeof blockItemsFor;
  blockStateOf: typeof blockStateOf;
  paintBlockDone: typeof paintBlockDone;
  planItemsFor: typeof planItemsFor;
  planStateOf: typeof planStateOf;
  fileItemsFor: typeof fileItemsFor;
  fileStateOf: typeof fileStateOf;
  eventItemsFor: typeof eventItemsFor;
  eventStateOf: typeof eventStateOf;
  columnItemsFor: typeof columnItemsFor;
  columnStateOf: typeof columnStateOf;
  quickDates: typeof quickDates;
  quickDateItems: typeof quickDateItems;
  convertItems: typeof convertItems;
  priorityItems: typeof priorityItems;
  rankWrite: typeof rankWrite;
  submenuFor: typeof submenuFor;
  parentOptions: typeof parentOptions;
  act: typeof act;
  linkTo: typeof linkTo;
  copyLink: typeof copyLink;
  followUpSaid: typeof followUpSaid;
  duplicateSaid: typeof duplicateSaid;
  applyConvert: typeof applyConvert;
  convertToNote: typeof convertToNote;
  convertToSpace: typeof convertToSpace;
  position: typeof position;
  submenuPosition: typeof submenuPosition;
  shortcutFor: typeof shortcutFor;
  offerToLog: typeof offerToLog;
  finishTaskBehind: typeof finishTaskBehind;
  askAboutLoggingBlock: typeof askAboutLoggingBlock;
  minutesTyped: typeof minutesTyped;
  hintFor: typeof hintFor;
  tokenForEvent: typeof tokenForEvent;
  isSheet: typeof isSheet;
  stateOf: typeof stateOf;
}

const published: TaskMenuApi = {
  OPENERS: OPENERS,
  MENU_TARGETS: MENU_TARGETS,
  HANDLES: HANDLES,
  LONG_PRESS_MS: LONG_PRESS_MS,
  BLOCK_TARGETS: BLOCK_TARGETS,
  PLAN_TARGETS: PLAN_TARGETS,
  FILE_TARGETS: FILE_TARGETS,
  EVENT_TARGETS: EVENT_TARGETS,
  itemsFor: itemsFor,
  // ⚠️ EXPORTED SO A REACT ROW CAN OPEN THIS MENU AT ALL, and the
  // reason is in react-native-web rather than in either file:
  // `PressResponder.onClick` calls `event.stopPropagation()`
  // UNCONDITIONALLY on any non-disabled `Pressable` — before it decides
  // whether an `onPress` exists — so NO click inside one can reach the
  // delegated `[data-row-menu]` listener at the foot of this file.
  // Measured on the running page: the press reaches `document` in the
  // CAPTURE phase and never in the bubble phase, and no panel is
  // appended. The bridge is therefore inverted for a React row: the
  // component owns the press and calls this, the same shape
  // `window.TasksDrawer.close` already has. Everything a Blade row does
  // is untouched — the listener below still owns every press on a
  // server-rendered ⋯.
  openMenu: openMenu,
  // ⚠️ AND THE BACKLOG ROW'S OWN OPENER BESIDE IT, for the same reason
  // and a second one. `openMenu()` above is the TASK menu: it reads
  // `stateOf()`, which resolves `data-task-id`, and returns without
  // drawing anything when there is none (`:2596`). A planner backlog row
  // deliberately carries `data-plan-task` and NEVER `data-task-id` (see
  // PLAN_TARGETS), so a React `/plan` calling `openMenu` on one got no
  // panel at all — not a shorter menu, no menu — and nothing threw. This
  // is the opener that reads `planStateOf()` and fills `planItemsFor()`,
  // which is what a backlog ⋯ has always opened on a Blade page through
  // the delegated listener at the foot of this file.
  openPlanMenu: openPlanMenu,
  // ⚠️ AND THE OTHER TWO LISTS A ⋯ CAN OPEN, for openPlanMenu()'s second
  // reason rather than for a new one. A time block carries `data-block-id`
  // and a meeting `data-event-id`, and NEITHER carries `data-task-id` — the
  // identity rule BLOCK_TARGETS and EVENT_TARGETS above both state — so
  // `openMenu()` on either reaches `stateOf()`, finds no id, and returns
  // having drawn nothing. That is a silent wrong opener, which is worse than
  // an absent one: the press looks answered and the panel never comes.
  //
  // Both were reachable from a Blade page and from a right-click on a React
  // one (the delegated `click` and `contextmenu` listeners at the foot of
  // this file resolve the two sets themselves, and `onContextMenu` is the
  // one gesture `PressResponder` does not swallow) and from NOWHERE ELSE: a
  // React screen had no door to either, because neither was on this object
  // for `web/seams.ts` to wrap. Home's Today card drew a ⋯ on every block and
  // every meeting row with nothing behind it for exactly that reason.
  //
  // ⚠️ THE ORDER IS THE OPENERS' OWN — task, backlog row, block, meeting —
  // and deliberately not alphabetical, the arrangement this object already
  // keeps for `blockItemsFor`/`planItemsFor`/`fileItemsFor`/`eventItemsFor`
  // below.
  openBlockMenu: openBlockMenu,
  openEventMenu: openEventMenu,
  blockItemsFor: blockItemsFor,
  blockStateOf: blockStateOf,
  // ⚠️ EXPORTED SO THE PATCH CAN BE RUN RATHER THAN READ, the
  // arrangement offerToLog() already has. It is the whole of what
  // a tick now does on a page with no refresher, so "the class
  // toggles and the tick appears exactly once" is a behaviour to
  // drive against a stub element, not a line to grep for.
  paintBlockDone: paintBlockDone,
  planItemsFor: planItemsFor,
  planStateOf: planStateOf,
  fileItemsFor: fileItemsFor,
  fileStateOf: fileStateOf,
  eventItemsFor: eventItemsFor,
  eventStateOf: eventStateOf,
  columnItemsFor: columnItemsFor,
  columnStateOf: columnStateOf,
  quickDates: quickDates,
  quickDateItems: quickDateItems,
  convertItems: convertItems,
  priorityItems: priorityItems,
  rankWrite: rankWrite,
  submenuFor: submenuFor,
  // ⚠️ Shared with the drawer's actions menu, which offers the same
  // "Convert to" rows and must reach them the same way.
  parentOptions: parentOptions,
  // ⚠️ AND THE SAME DISPATCHER FOR THE REST OF THEM. The drawer used to
  // offer four of the ten acts this menu has and reach them through
  // handlers of its own; duplicate, follow-up and "copy link" existed and
  // were invisible to anybody working in the panel — which is where you
  // work when you are actually doing the task. One list (itemsFor), one
  // dispatcher (this), two surfaces.
  act: act,
  linkTo: linkTo,
  // ⚠️ EXPORTED SO THE COMMENT MENU IS NOT A SECOND CLIPBOARD. Same two
  // paths, same words, same prompt when the browser refuses — which it
  // does on every origin that is not secure, including most local
  // installs.
  copyLink: copyLink,
  followUpSaid: followUpSaid,
  duplicateSaid: duplicateSaid,
  applyConvert: applyConvert,
  convertToNote: convertToNote,
  convertToSpace: convertToSpace,
  position: position,
  submenuPosition: submenuPosition,
  shortcutFor: shortcutFor,
  // ⚠️ EXPORTED SO THE OFFER CAN BE RUN RATHER THAN READ. The rest of
  // phase 7 was pinned by grepping this file's own source, which proves
  // a line is PRESENT and never that the chain behaves — and this one
  // has four gates, a dialog, a second POST and a promise that must not
  // reject. Driven with the test file's own load()/recorder() harness,
  // the arrangement rankWrite() and applyConvert() already have.
  offerToLog: offerToLog,
  // ⚠️ AND ITS SIBLING, FOR THE SAME REASON. The source assertions above
  // this branch can only say a line is PRESENT; what has to hold about
  // this one is that it posts to the TASK's id from the server's own
  // answer, that it fires for one action and no other, and that a refusal
  // never travels on as the block's tick having failed.
  finishTaskBehind: finishTaskBehind,
  askAboutLoggingBlock: askAboutLoggingBlock,
  minutesTyped: minutesTyped,
  hintFor: hintFor,
  tokenForEvent: tokenForEvent,
  isSheet: isSheet,
  stateOf: stateOf
};

let panel: HTMLElement | null = null;
let current: MenuState | null = null;

/** The flyout, the row it belongs to, and the two hover timers. */
let sub: HTMLElement | null = null;
let subOwner: HTMLElement | null = null;
let openTimer: number | null = null;
let closeTimer: number | null = null;

/**
 * POST, in the shape every endpoint in this product answers with.
 *
 * ⚠️ THE REFUSAL CARRIES THE STATUS IT CAME BACK WITH, additively. Every
 * caller that only reads `error.message` is untouched — but "the server
 * answered and said no" and "nothing reached the server" are two different
 * facts behind one rejection, and a caller holding an idempotency key has
 * to tell them apart: a refusal is final and spends the key, while a
 * request that died in transport is exactly the one the key exists for.
 * `undefined` is the transport case, because a `fetch` that never resolved
 * has no status to report. {@see finishTaskBehind}.
 *
 * @param url
 * @param payload
 * @param headers Sent on top of the two below — the one caller
 *        is the idempotency key, which is a HEADER rather than a body field
 *        because {@see IdempotentWrite} reads it before any handler runs.
 */
function post(
  url: string,
  payload?: Record<string, unknown> | null,
  headers?: Record<string, string> | null
): Promise<Answer> {
  const sent: Record<string, string> = { 'Content-Type': 'application/json', 'Accept': 'application/json' };

  for (const name in headers || {}) {
    // cast: reached only when `headers` is defined — the `for...in` above
    // iterates `headers || {}`, which is empty otherwise
    if (Object.prototype.hasOwnProperty.call(headers as Record<string, string>, name)) {
      // cast: same guarantee as the line above
      sent[name] = (headers as Record<string, string>)[name];
    }
  }

  return fetch(url, {
    method: 'POST',
    headers: sent,
    body: JSON.stringify(payload || {})
  }).then(function (response) {
    return response.json().then(function (parsed: Answer) {
      if (!response.ok || !parsed.success) {
        // cast: `parsed.error`, when present, is always a string — `Answer`
        // types it `unknown` only because of its index signature; the outer
        // cast adds `Refusal`'s optional `status`, set on the next line
        const refused = new Error((parsed.error as string) || t('save_failed')) as Refusal;

        refused.status = response.status;

        throw refused;
      }

      return parsed;
    });
  });
}

/**
 * Ask what a delete should do with the sub-tasks under a task.
 *
 * ⚠️ NOT A `window.confirm` ANY MORE, and the old line it replaced was
 * wrong twice over: a task goes to the BIN, so "it cannot be undone" was
 * the opposite of what happens, and the sub-tasks went with it without the
 * sentence ever mentioning them. See `web/chrome/DeleteDialogHost.tsx` and
 * `deleteDialogStore.ts`, which draw it and publish
 * `window.TasksDeleteDialog` now — `resources/js/app/delete-dialog.js` did
 * until phase 8 part 2b round 4a, 2026-09-17, when it was deleted.
 *
 * ⚠️ THE GUARD RESOLVES `null`, NOT `'delete'`. If `window.TasksDeleteDialog`
 * is unpublished — no shell on the page at all (a guest screen, see
 * `resources/js/pages/inertia-auth.tsx`), or a pre-round page object
 * restored from `history.state` — nothing should be deleted at all: a
 * fallback that deleted the subtree because the dialog was missing is the
 * exact silence this replaced.
 *
 * @param id
 */
function askAboutDelete(id: string | number): Promise<'delete' | 'promote' | null> {
  if (!win.TasksDeleteDialog) {
    // ⚠️ NOT `save_failed`. Nothing was saved and nothing failed to
    // save — the file that asks the question is not on the page, and
    // the only thing that helps is being told to reload.
    warn(t('delete_unavailable'));

    return Promise.resolve(null);
  }

  // non-null: the guard above only checks the module has loaded
  // (`TasksDeleteDialog` present) — its own `ask` is always defined once that
  // is true; `ask?` on MenuWindow is optional only for the feature-detect the
  // vocabulary describes
  return win.TasksDeleteDialog.ask!(id);
}

/**
 * Say something went wrong, where the reader is looking.
 *
 * @param message
 */
function warn(message: string): void {
  // ⚠️ `timeout: 5000` IS UIkit's OWN DEFAULT, STATED. `TasksFlash.say`
  // defaults to 6000, so leaving it out would lengthen this toast.
  if (win.TasksFlash && win.TasksFlash.say) {
    win.TasksFlash.say(message, 'danger', { pos: 'bottom-center', timeout: 5000 });

    return;
  }

  win.alert(message);
}

/**
 * What a caller may hand `say()`, `leaveSaid()` and `parts()` — their own
 * JSDoc below already says `{string|object}`, not the plain `string` a
 * first pass at translating just their headline params would suggest,
 * because `thenReload()`'s `message` can resolve to madeSaid()'s
 * `{message, link}` pair (see followUpSaid()/duplicateSaid()) as well as a
 * sentence.
 */
type Said = string | Told;

/**
 * The sentence a caller's `message` produced, and the place it names.
 *
 * ⚠️ TWO SHAPES, BECAUSE ONE OF THEM IS NOT ONLY PROSE. Every act in this
 * menu but two hands a plain string. madeSaid()'s two — the follow-up and
 * the duplicate — name a task that did not exist when the act was chosen,
 * so they hand `{message, link}`: the way in is DATA the toast draws as a
 * pressable word, never markup inside the sentence. Splitting it here
 * rather than at each of the four call sites is what keeps say(),
 * leaveSaid() and thenReload() saying `said` and nothing else.
 *
 * @param said
 */
function parts(said: Said): Told {
  return said && typeof said === 'object'
    ? { message: said.message, link: said.link }
    : { message: said, link: undefined }; // `Told.link` is `FlashLink | undefined`, not nullable; the original said `link: null` here — every consumer only checks truthiness, so this is behaviorally identical
}

/**
 * @param said A sentence, or madeSaid()'s `{message, link}`.
 */
function say(said: Said): void {
  const told = parts(said);

  // ⚠️ `timeout: 5000` IS UIkit's OWN DEFAULT, STATED. `TasksFlash.say`
  // defaults to 6000, so leaving it out would lengthen this toast.
  //
  // ⚠️ AND `link` IS HANDED OVER UNCHECKED ON PURPOSE. Whether a path is
  // one this product will navigate to is chrome/flashStore.ts's own
  // `normalizeLink`, at the store, so that every door agrees — a second
  // rule here would be a second rule to get wrong. A link it refuses
  // leaves the sentence standing.
  if (win.TasksFlash && win.TasksFlash.say) {
    win.TasksFlash.say(told.message, 'success', {
      pos: 'bottom-center',
      timeout: 5000,
      link: told.link
    });
  }
}

function close(): void {
  closeSub(false);

  if (panel) {
    // ⚠️ THE TOOLTIP OUTLIVES THE BUTTON. It hangs off <body> and goes
    // on the pointer leaving — which never happens for an element removed
    // from under the pointer, so a deadline tooltip stayed on screen.
    // By selector, not `hideTip()`: harnesses load this file as a script.
    document.querySelectorAll('.piju-tip').forEach(function (tip) {
      tip.remove();
    });

    panel.remove();
    panel = null;
  }

  current = null;
}

/**
 * Put away the dialog this menu was opened over, if it was opened over one.
 *
 * ⚠️ ONLY FOR THE ROWS THAT HAND OVER TO THE PAGE. A write reloads the
 * document and takes every dialog with it; a navigation leaves the page
 * altogether. What needs this is the handful of acts that draw something
 * BEHIND the modal — the drawer, and its space picker — where leaving the
 * dialog up hides the very panel the row just opened.
 *
 * ⚠️ IT ASKS THE HOST THAT OWNS THE DIALOG, NEVER HIDES THE NODE. This used
 * to be `UIkit.modal(el).hide()`, for the era when the one modal these rows
 * were ever opened over was a UIkit component: the component owned the body
 * class, the overlay and the focus it took, so hiding the element by hand
 * would have left all three behind. Round 4b-i made that box React —
 * `closest('.uk-modal')` answered `null`, this function returned, and picking
 * "Open task details" from a search result opened the panel BEHIND a search
 * box still standing over it — and `overlayInert.ts`'s `closeOverlayAround()`
 * is the same act asked of the host instead: it runs the close the host
 * itself would run, so the scroll lock comes off the body and the `inert`
 * sweep is released, none of which hiding a node would do.
 *
 * ⚠️ AND THE UIkit FALLBACK UNDER IT IS GONE (round 5), BECAUSE THE SELECTOR
 * ABOVE CAN NO LONGER PRODUCE A NODE FOR IT. `openMenu()` resolved
 * `current.modal` with `closest('.uk-modal, ' + OVERLAY_ROOTS)` and that
 * `.uk-modal` arm is retired, so `state.modal` is now always a node wearing
 * one of `OVERLAY_ROOTS`' two React marks. Keeping the fallback would not
 * have been harmless padding: reached, it would hand a React overlay's root
 * to `UIkit.modal(…)` — a component that was never attached to it — which is
 * the wrong act performed confidently. A `closeOverlayAround()` that answers
 * `false` for a marked root means the host never took its place in the stack,
 * and that is a defect in the host, not something for this function to paper
 * over.
 *
 * @param state
 */
function leaveModal(state?: MenuState | null): void {
  if (!state || !state.modal) {
    return;
  }

  closeOverlayAround(state.modal);
}

/**
 * Where a task id resolves to, as a path.
 *
 * ⚠️ THE PATH AND THE URL ARE ONE SPELLING, IN THAT ORDER. linkTo() below
 * is this plus the origin, and it is what a navigation, a new window and
 * the clipboard all want. madeSaid() wants the PATH: a flash's link is
 * validated by chrome/flashStore.ts as a same-origin absolute path and an
 * absolute URL is refused there, origin or no origin — see that file's own
 * `normalizeLink`.
 *
 * @param id
 */
function pathTo(id: string | number): string {
  return '/items/' + id + '/open';
}

/**
 * The link that resolves a task id to a place.
 *
 * @param id
 */
function linkTo(id: string | number): string {
  return win.location.origin + pathTo(id);
}

/**
 * What to tell the reader after a write that MADE a task, and the way in.
 *
 * ⚠️ ONE BUILDER, TWO SENTENCES. The follow-up and the duplicate differ in
 * the words and in when they are said at all; the id, the guard on it and
 * the path it becomes are the same problem twice, and the fractional-id
 * case below is not one to solve a second time.
 *
 * ⚠️ NO MARKUP, AND THIS FILE NOW BUILDS NONE AT ALL. It used to return a
 * string with a real `<a href>` concatenated into it, because UIkit's
 * notification took its message as HTML and there was no other way to put
 * a link in one — which also cost this file an escaper, kept solely to
 * stop a translated fragment running as markup inside that tag. Both of
 * this sentence's consumers draw a STRING now (`ui/app/Flash.tsx` refuses
 * `dangerouslySetInnerHTML` outright), so that tag printed as literal
 * characters and `&#39;` printed where an apostrophe belonged: the link
 * worked for nobody and the sentence read badly for everybody. The way in
 * is DATA now — `{href, label}` beside the sentence — which draws as a
 * pressable word and, unlike a callback, survives the sessionStorage half
 * of thenReload()'s fork. `escaped()` went with the markup; the file is
 * back to its own standing rule, that a translation is never a place
 * markup can run from.
 *
 * ⚠️ THE ID GUARD IS UNCHANGED AND IS STILL THE POINT. `Number()` on
 * anything that is not one gives NaN, which fails the guard below, so an
 * answer that names no task says nothing rather than linking somewhere.
 * It is no longer an ESCAPING argument — it is that `/items/7.5/open` is a
 * route binding that cannot resolve, and a toast that says the task was
 * created and then 404s is worse than the silence this replaced.
 *
 * ⚠️ AND IT IS A PATH, NOT A URL. chrome/flashStore.ts's `normalizeLink`
 * accepts a same-origin absolute path and nothing else — an absolute URL
 * is refused whatever its origin — so this asks pathTo() rather than
 * linkTo(). See that store's own docblock for why the rule is the store's.
 *
 * ⚠️ AND THE TASK'S TITLE IS NOT IN EITHER, though "Follow-up to X created"
 * would read better. That would be the one string here carrying something a
 * person typed, in a toast their colleagues see — one escaping slip from a
 * stored XSS, for a noun the reader already knows because they right-clicked
 * it. The sentence is fixed; the only variable is a number.
 *
 * @param parsed The endpoint's answer — `{task_id}`.
 * @param sentence The already-translated first half.
 * @returns The sentence and the way in, or null when the answer named no task.
 *          The task still exists in that case; a reload with nothing said
 *          is exactly what this did before.
 */
function madeSaid(parsed: Answer | null | undefined, sentence: string): Told | null {
  const made = Number(parsed && parsed.task_id);

  // ⚠️ A WHOLE NUMBER, not merely a finite one. `made % 1` is what rules
  // out 7.5 — which `isFinite() && > 0` happily let through and which
  // builds /tasks/items/7.5/open, a route binding that cannot resolve.
  // A toast that says the task was created and then 404s is worse than
  // the silence this replaced.
  if (!isFinite(made) || made <= 0 || made % 1 !== 0) {
    return null;
  }

  return {
    message: sentence,
    link: { href: pathTo(made), label: t('made_open') }
  };
}

/**
 * @param parsed The endpoint's answer — `{task_id}`.
 * @returns madeSaid()'s `{message, link}`, or null.
 */
function followUpSaid(parsed: Answer | null | undefined): Told | null {
  return madeSaid(parsed, t('follow_up_created'));
}

/**
 * The same, for a duplicate — but only where nothing on screen will draw it.
 *
 * ⚠️ SILENT WHERE THE COPY IS VISIBLE, WHICH IS MOST PLACES. duplicate()
 * carries the assignee, the dates and the priority and lands the copy on
 * the original's home board plus every board it is linked to — so on a
 * board, on My tasks and on Home the reader watches a second card
 * arrive, and a toast about it is noise naming a thing they can see.
 *
 * ⚠️ AND THE TEST FOR "VISIBLE" IS THE REDRAW ITSELF. `TasksViewRefresh` is
 * what repaints the view behind the panel after a write — thenReload() asks
 * it for exactly this reason — so a screen that does not have it has no
 * view to draw the copy into. That is the task's own page, which has no
 * view at all, and search, which loads no view-refresh.js. Reading the
 * refresher rather than naming those two screens means this answer stays
 * right on its own if either of them gains one.
 *
 * @param parsed The endpoint's answer — `{task_id}`.
 * @returns madeSaid()'s `{message, link}`, or null when the copy
 *          will appear on its own.
 */
function duplicateSaid(parsed: Answer | null | undefined): Told | null {
  if (win.TasksViewRefresh && win.TasksViewRefresh.refresh) {
    return null;
  }

  return madeSaid(parsed, t('duplicate_created'));
}

/**
 * One row in the menu.
 *
 * @param item
 */
function row(item: Item): HTMLElement {
  if (item.quick) {
    const strip = document.createElement('div');

    strip.className = 'tasks-menu-quick';
    // Not `menu`: the five inside are one group of choices, and a
    // screen reader announcing five menu items where the reader is
    // looking at one strip of icons is announcing the wrong shape.
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', t('due_date'));

    item.quick.forEach(function (entry) {
      const quick = document.createElement('button');

      quick.type = 'button';
      quick.className = 'tasks-menu-quick-item';
      // cast: every entry in `item.quick` is one of the five date buttons
      // quickDateItems() builds, always carrying `action` — `Item.action` is
      // optional only to admit the separator/quick shapes
      quick.setAttribute('data-menu-action', entry.action as string);
      quick.setAttribute('role', 'menuitem');
      // ⚠️ THE PRODUCT'S TOOLTIP, not the browser's `title`. A native
      // tooltip waits a second, appears wherever the pointer happens
      // to be and is unreadable on the dark surface this panel sits
      // over; `data-tip` is the one the rest of the product uses.
      // cast: same guarantee as `entry.action` above — always carries a label
      quick.setAttribute('data-tip', entry.label as string);
      // ⚠️ AND STILL aria-label: a tooltip is a pointer affordance,
      // and an icon-only button without this announces itself as
      // nothing at all.
      // cast: as above
      quick.setAttribute('aria-label', entry.label as string);

      const mark = document.createElement('i');

      // cast: same guarantee — always carries an icon
      mark.className = 'fas ' + (entry.icon as string);
      quick.appendChild(mark);
      strip.appendChild(quick);
    });

    return strip;
  }

  if (item.separator) {
    const rule = document.createElement('div');
    rule.className = 'tasks-menu-separator';

    return rule;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tasks-menu-item' + (item.danger ? ' is-danger' : '');
  // cast: an ordinary row (neither `quick` nor `separator`) always carries
  // `action` — `Item.action` is optional only to admit those two other shapes
  button.setAttribute('data-menu-action', item.action as string);
  // ⚠️ A ROW THAT ANSWERS "WHICH ONE IS IT NOW" IS A RADIO. The tick is
  // an empty <i>, which announces nothing at all — so a reader who cannot
  // see it was read four identical rows and no current value, on the one
  // panel that exists to say which rank a card draws as a COLOUR. Having
  // `current` at all is the test: the convert flyout's "Subtask" row is a
  // verb among three states and stays a plain menuitem.
  //
  // The same split the key hint makes — draw it for the eye, say it with
  // an ARIA attribute — see `aria-keyshortcuts` below.
  if (Object.prototype.hasOwnProperty.call(item, 'current')) {
    button.setAttribute('role', 'menuitemradio');
    button.setAttribute('aria-checked', item.current ? 'true' : 'false');
  } else {
    button.setAttribute('role', 'menuitem');
  }

  const icon = document.createElement('i');
  // cast: same guarantee as `item.action` above — an ordinary row always
  // carries an icon
  icon.className = 'fas ' + (item.icon as string);
  button.appendChild(icon);

  // textContent, never innerHTML: these are translated strings, and a
  // translation file is not a place where markup should be able to run.
  const label = document.createElement('span');
  // cast: same guarantee — an ordinary row always carries a label
  label.textContent = item.label as string;
  button.appendChild(label);

  // ⚠️ BESIDE THE WORD, NOT AT THE END OF THE ROW. A tick at the far
  // right sits in the column the keys are drawn in, so the ticked row's
  // key was shunted left and the column read as ragged — and a tick that
  // far from "Medium" is a mark the eye has to travel to relate to
  // anything. `is-current` is what stops the label stretching past it;
  // the key keeps the right edge to itself (see tasks.css).
  if (item.current) {
    const tick = document.createElement('i');
    tick.className = 'fas fa-check tasks-menu-current';
    // Decoration now that `aria-checked` above carries the state; a
    // second announcement of the same fact is a row that says "checked"
    // twice.
    tick.setAttribute('aria-hidden', 'true');
    button.classList.add('is-current');
    button.appendChild(tick);
  }

  // ⚠️ A REFUSAL THE READER CAN SEE, and the only greyed row this menu
  // draws. `aria-disabled` rather than `disabled`: a disabled control
  // takes no pointer events, so no tooltip appears on one — and the
  // tooltip IS the reason — and it leaves the tab order, which hides that
  // reason from anybody not using a mouse. run() refuses it instead.
  //
  // ⚠️ THE PRODUCT'S TOOLTIP, not the browser's `title`, for the reason the
  // quick strip above gives: a native tooltip waits a second and is
  // unreadable over this panel.
  //
  // ⚠️ `data-tip-pos="right"`, BESIDE THE PANEL rather than above the row.
  // A tooltip goes on top by default, which here is on top of the menu's
  // own previous row — the reader asks why one row is greyed and the
  // answer hides another.
  if (item.disabled) {
    button.setAttribute('aria-disabled', 'true');
    button.classList.add('is-disabled');
    button.setAttribute('data-tip-pos', 'right');
    button.setAttribute(
      'data-tip',
      // ⚠️ A SECOND ARGUMENT `PijuT` READS AS `params`, NOT AS A FALLBACK, AND
      // IT IS CARRIED ACROSS RATHER THAN CORRECTED. This is the shape the
      // `window.t` era left behind: `t(key, sentence)`. `PijuT` takes
      // `(key, params)` (`resources/js/lang/store.js:83`), so the sentence is
      // read as a substitution table — `Object.keys()` of a string is its
      // INDICES, and each one is substituted for `:0`, `:1` … in the
      // translation. All three keys here are in the `js` group of en, it and
      // es and not one of their translations contains a colon followed by a
      // digit, so nothing is corrupted today; the first translation that does
      // will be. Reported, not fixed — `6f9e0b30` carried the same two sites
      // in `web/quickAdd/box.ts` for the same reason. The cast is the defect,
      // spelled out.
      t(item.disabled, (REFUSALS[item.disabled] || '') as unknown as Record<string, string | number>)
    );
  }

  // ⚠️ NO KEY ON A ROW THAT CANNOT ACT. The keystroke handler resolves
  // through `data-menu-key` on the rendered rows, so leaving it off is
  // what stops `I` indenting the first task of a group.
  // cast: as above — a row without `disabled` set is always an ordinary
  // action row carrying `action`
  const shortcut = item.disabled ? null : shortcutFor(item.action as string);

  if (shortcut) {
    const hint = document.createElement('kbd');

    hint.className = 'tasks-menu-key';
    hint.textContent = shortcut.hint;
    // ⚠️ HIDDEN FROM SCREEN READERS, and announced by
    // `aria-keyshortcuts` instead — which is the attribute made for
    // this, and says "Space" where the drawn hint may say "Spazio".
    hint.setAttribute('aria-hidden', 'true');
    button.appendChild(hint);
    button.setAttribute('aria-keyshortcuts', shortcut.token);
    // What the keydown handler matches on. Read off the RENDERED row
    // rather than off SHORTCUTS, so a key can only reach an act this
    // menu decided to offer.
    button.setAttribute('data-menu-key', shortcut.token);
  }

  if (item.submenu) {
    const chevron = document.createElement('i');
    chevron.className = 'fas fa-chevron-right tasks-menu-more';
    button.appendChild(chevron);
    button.setAttribute('data-menu-submenu', item.submenu);
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
  }

  if (item.priority) {
    button.setAttribute('data-priority', item.priority);
  }

  return button;
}

/**
 * Draw a list of items into a panel.
 *
 * @param items
 * @param into The main panel when not said otherwise.
 */
function fill(items: Item[], into?: HTMLElement): void {
  // cast: fill() is only ever called right after its target — `into`, or the
  // module's own `panel` — has just been created
  const target = (into || panel) as HTMLElement;

  target.textContent = '';
  items.forEach(function (item) { target.appendChild(row(item)); });
}

/**
 * `inDrawer` is stamped onto whichever state shape `current` holds by every
 * opener below, and read back by `thenReload()` through `about.inDrawer` —
 * merged onto each per-target interface here because slice 1 already owns
 * them and setting this one field is this slice's own job, not something
 * read off the element the way the rest of each shape is.
 */
/**
 * Open the menu at a point, for a task.
 *
 * @param element
 * @param at
 */
function openMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = stateOf(element);

  if (!current.id) {
    current = null;

    return;
  }

  // ⚠️ WHICH REFRESH A WRITE WILL NEED, decided from where the menu was
  // opened rather than from what is on screen when it finishes. A
  // sub-task row inside the drawer is the one task here that is not
  // drawn by a server-rendered view — see thenReload().
  //
  // ⚠️ BOTH HOSTS, ADDITIVELY, AND `#tasks-drawer` ALONE HAD BEEN
  // ANSWERING `false` EVERYWHERE FOR A WHILE. Nothing in the product
  // renders that element any more — the three Blade pages that did are
  // off disk — so this test was permanently false and every write on a
  // sub-task row inside the React panel took thenReload()'s PAGE branch:
  // `window.location.reload()` under an open panel, which is exactly the
  // reader being thrown out of the task they were working in that the
  // drawer branch exists to prevent. `[data-task-panel]` is
  // `TaskPanelHost`'s portal root, stamped on the outermost element it
  // portals and therefore an ancestor of every sub-task row it draws;
  // `web/cursor/row.ts`'s panelNode() and `shortcuts.js`'s overlaid() already
  // ask this same question of the same two selectors, in this order.
  //
  // ⚠️ THE VANILLA ARM IS KEPT RATHER THAN DROPPED. It costs one
  // alternative in a selector list, it is what makes this file behave
  // identically if a Blade drawer is ever stood up again before this file
  // is retired with the rest of Phase 8, and it is what
  // `web/app/mine/__tests__/boardDeletionMenu.test.ts` builds its
  // `inDrawer: true` fixture out of.
  current.inDrawer = !!(element.closest && element.closest('#tasks-drawer, [data-task-panel]'));

  // ⚠️ AND WHETHER IT WAS OPENED OVER A MODAL, which the search box is.
  // Three of the rows below hand over to something drawn on the PAGE —
  // the drawer for "Open task details" and "Approve", its space picker
  // for "Add to space" — and a dialog left standing over that page is a
  // panel the reader cannot reach and did not ask to keep. Read here
  // rather than at press time because close() has cleared `current` by
  // then. {@see leaveModal()}.
  //
  // ⚠️ ONE ERA NOW, AND THE `.uk-modal` ARM THAT USED TO SIT IN FRONT OF
  // `OVERLAY_ROOTS` HERE IS RETIRED (round 5). It was the whole selector
  // while the search box was a UIkit modal; round 4b-i made it
  // `SearchOverlayHost.tsx`'s portalled node, which wears
  // `overlayInert.ts`'s `OVERLAY_ATTR` and no class at all, and round 5 took
  // the class out — but only AFTER `web/bug-report/BugReportHost.tsx` was
  // given that mark. That host is on every React page and its root wears
  // `class="uk-modal … uk-open"`, so it was the one live thing this arm
  // still reached; retiring the arm first would have left a ⋯ raised inside
  // the bug report dialog handing over to a panel drawn BEHIND it, silently.
  // `web/bug-report/__tests__/menuFence.test.tsx` drives this line against
  // that real host and fails the moment the mark comes off it.
  //
  // ⚠️ AND IT WAS NEVER `DIALOG_OVER_PAGE`, WHICH IS WHY IT HAD TO BE
  // RETIRED SEPARATELY. This is `closest()`, not a document sweep: it asks
  // which dialog THIS element is inside, so unlike the other four fences in
  // this product it cannot answer "yourself" — there is nothing in here to
  // fence against — and its UIkit arm was BARE (`.uk-modal`, no `.uk-open`),
  // because a root the press is already inside needs no proof that it is
  // showing. `OVERLAY_ROOTS` is the marks half of that same selector, shared.
  current.modal = element.closest ? element.closest(OVERLAY_ROOTS) : null;

  // ⚠️ THE ELEMENT, FOR THE ONE ROW THAT NEEDS THE SCREEN AS WELL AS THE
  // TASK. "Plan time…" asks agenda.js where in the day a block would go
  // and how long a block for THIS chip should be — the second of which
  // is the block drawn around it on the clock. Nothing else here reads
  // it. The OTHER openers' copies of this menu still draw no such row —
  // actState() sets no `planTime` — but a sub-task row inside the task
  // panel now does, on the one screen that declares the `plan` token:
  // itemsFor() no longer refuses `inDrawer`, because the thing that
  // refusal protected was the vanilla drawer's innerHTML-swapping view
  // refresh, and `mineAgendaPlanFor` answers for a row in no column. See
  // the row's own comment.
  current.on = element;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  // The Dispatch tokens live on .tasks-shell, and this is appended to
  // <body> so it can escape every overflow:hidden between here and there.
  panel.classList.add('tasks-shell');

  fill(itemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: every `.tasks-menu-item` row() builds is a <button>, an HTMLElement
  // with .focus()
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * Open the menu at a point, for a time block.
 *
 * ⚠️ THE SAME PANEL, A DIFFERENT LIST. Everything about how the menu is
 * drawn, placed, walked with the arrow keys and closed is shared; what a
 * block may be asked is not. `current.block` is what parts the two
 * downstream, and `current.id` is deliberately absent — run() forks on the
 * action's own `block-` prefix, so there is no id here for a task write to
 * pick up by accident.
 *
 * @param element The chip carrying `data-block-id`.
 * @param at
 */
function openBlockMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = blockStateOf(element);

  if (!current.block) {
    current = null;

    return;
  }

  // A block is never drawn inside the drawer — it has no drawer — so the
  // reload thenReload() does is always the right one. Stated rather than
  // left undefined, because that function reads it.
  current.inDrawer = false;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  panel.classList.add('tasks-shell');

  fill(blockItemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: as above
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * Open the menu at a point, for a planner backlog row.
 *
 * ⚠️ THE SAME PANEL, A THIRD LIST — openBlockMenu()'s arrangement, and for
 * its reason: how the menu is drawn, placed, walked and closed is shared;
 * what a backlog row may be asked is not. `current.plan` is what parts this
 * one downstream, and `current.id` is deliberately absent so no line below
 * the fork in run() can pick up a task write.
 *
 * @param element The row carrying `data-plan-task`.
 * @param at
 */
function openPlanMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = planStateOf(element);

  // ⚠️ AND NOTHING TO OFFER IS ALSO A REASON NOT TO OPEN. Every row here
  // is gated on something the page has — the row's own link, the URL the
  // server stamped, planner.js having loaded — so all three can be absent
  // at once, and a panel drawn on an empty list is a small blank box
  // floating beside the pointer with no way to say what it is.
  if (!current.plan || planItemsFor(current).length === 0) {
    current = null;

    return;
  }

  // ⚠️ THE ROW ITSELF, because "Plan the next slot" hands planner.js the
  // element rather than an id: how long the block should be is the row's
  // remaining estimate, which lives in two attributes on it and in no
  // lookup this file could make. The same reason `current.on` exists for
  // the task menu's own "Plan time…".
  current.on = element;

  // A backlog row is never drawn inside the drawer — that panel opens
  // over a task, and this page has no drawer at all. Stated rather than
  // left undefined, because thenReload() reads it.
  current.inDrawer = false;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  panel.classList.add('tasks-shell');

  fill(planItemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: as above
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * Open the menu at a point, for a file.
 *
 * ⚠️ THE SAME PANEL, A FOURTH LIST. Everything about how the menu is drawn,
 * placed, walked with the arrow keys and closed is shared; what a file may
 * be asked is not. `current.id` is deliberately absent — run() forks on the
 * action's own `file-` prefix, so there is no id here for a task write to
 * pick up by accident.
 *
 * @param element The row carrying `data-file-id`.
 * @param at
 */
function openFileMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = fileStateOf(element);

  // Nothing to offer is a reason not to open, the rule openPlanMenu()
  // states: both rows are gated on a URL, so both can be absent at once
  // and a panel drawn on an empty list is a blank box beside the pointer.
  if (!current.file || fileItemsFor(current).length === 0) {
    current = null;

    return;
  }

  // A file row is never drawn inside the drawer — the cabinet there has
  // its own controls. Stated rather than left undefined, because
  // thenReload() reads it, and because nothing in this list writes.
  current.inDrawer = false;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  panel.classList.add('tasks-shell');

  fill(fileItemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: as above
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * Open the menu at a point, for a Google Calendar meeting.
 *
 * ⚠️ THE SAME PANEL, A SIXTH LIST. Everything about how the menu is drawn,
 * placed, walked with the arrow keys and closed is shared; what a meeting
 * may be asked is not. `current.event` is what parts this one downstream,
 * and `current.id` is deliberately absent — run() forks on the action's own
 * `event-` prefix, so there is no id here for a task write to pick up.
 *
 * ⚠️ AND IT ALWAYS HAS SOMETHING TO OFFER, unlike the plan and file menus.
 * The hide row is drawn off no permission and no attribute — every meeting
 * on this grid can be quietened — so there is no empty-list case to refuse
 * on.
 *
 * @param element The chip carrying `data-event-id`.
 * @param at
 */
function openEventMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = eventStateOf(element);

  if (!current.event) {
    current = null;

    return;
  }

  // ⚠️ THE CHIP, because "Hide" repaints it — and every other copy of the
  // same meeting on the page. `current` is cleared by close(), which is
  // why the element is read here rather than at press time.
  current.on = element;

  // A meeting is never drawn inside the drawer — it has no drawer, and
  // the panel it does have is a modal of its own. Stated rather than left
  // undefined, because thenReload() reads it and nothing here reloads.
  current.inDrawer = false;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  panel.classList.add('tasks-shell');

  fill(eventItemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: as above
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * Open the menu at a point, for the empty part of a board column.
 *
 * ⚠️ THE SAME PANEL, A FIFTH LIST — the arrangement openBlockMenu() states.
 * `current.column` is what parts this one downstream, and `current.id` is
 * deliberately absent: run() forks on the action's own `add-` prefix, so no
 * task write below it can pick an id up.
 *
 * ⚠️ AND IT IS WHAT AN EMPTY COLUMN NEEDS. The card menu's "Add task
 * above/below" is anchored on a card, so a column holding none — or a
 * stretch of one below the last card, which is where a reader aims when
 * they mean "at the end" — would have nothing to right-click at all.
 *
 * @param element The `.tasks-column` under the pointer.
 * @param at
 */
function openColumnMenu(element: Element, at: { x: number; y: number }): void {
  close();

  current = columnStateOf(element);

  if (!current.column || columnItemsFor(current).length === 0) {
    current = null;

    return;
  }

  // A column is never drawn inside the drawer. Stated rather than left
  // undefined, because thenReload() reads it — and because nothing in
  // this list writes.
  current.inDrawer = false;

  panel = document.createElement('div');
  panel.className = 'tasks-menu';
  panel.setAttribute('role', 'menu');
  panel.classList.add('tasks-shell');

  fill(columnItemsFor(current));
  watchHover(panel);
  document.body.appendChild(panel);
  place(at);

  // cast: as above
  const first = panel.querySelector('.tasks-menu-item') as HTMLElement | null;

  if (first) {
    first.focus();
  }
}

/**
 * @param at
 */
function place(at: { x: number; y: number }): void {
  // non-null: place() is only ever called right after its caller has just
  // created `panel`
  const size = { width: panel!.offsetWidth, height: panel!.offsetHeight };
  const viewport = {
    width: win.innerWidth || document.documentElement.clientWidth,
    height: win.innerHeight || document.documentElement.clientHeight
  };

  const spot = position(at, size, viewport);

  // non-null: as above
  panel!.style.left = spot.left + 'px';
  // non-null: as above
  panel!.style.top = spot.top + 'px';
}

/** Neither hover timer outlives the thing it was going to act on. */
function clearHover(): void {
  // cast: `clearTimeout` treats `null` and `undefined` alike (a no-op absent
  // a live timer); the DOM lib's parameter type just doesn't admit `null`
  win.clearTimeout(openTimer as number | undefined);
  // cast: as above
  win.clearTimeout(closeTimer as number | undefined);
  openTimer = null;
  closeTimer = null;
}

/**
 * Take the flyout down.
 *
 * @param refocus Whether focus goes back to the row it came from
 *                          — true for a keystroke, false for a pointer that
 *                          simply moved away.
 */
function closeSub(refocus: boolean): void {
  clearHover();

  if (sub) {
    sub.remove();
    sub = null;
  }

  // Only ever hidden by openSub() in sheet mode; putting it back here
  // rather than there keeps the two halves in one place.
  if (panel) {
    panel.hidden = false;
  }

  if (subOwner) {
    subOwner.setAttribute('aria-expanded', 'false');
    subOwner.classList.remove('is-open');

    if (refocus && panel && panel.contains(subOwner)) {
      subOwner.focus();
    }

    subOwner = null;
  }
}

/**
 * The pointer opening and closing submenus by resting on rows.
 *
 * ⚠️ ON A DELAY IN BOTH DIRECTIONS. Opening on the first pixel of contact
 * makes a flyout appear on the way past a row to the one below it; closing
 * on the first pixel of departure takes it away while the pointer is
 * travelling towards it. The two delays are what makes a hover menu feel
 * like one rather than like a flicker.
 *
 * ⚠️ AND NOT ON A PHONE, where there is no pointer to rest — the row is
 * pressed, and openSub() covers the sheet with the flyout.
 *
 * @param into
 */
function watchHover(into: HTMLElement): void {
  into.addEventListener('mouseover', function (event) {
    if (isSheet()) {
      return;
    }

    // cast: `EventTarget` has no `closest` of its own; `PressedNode` admits the feature-detect this line already performs
    const item = (event.target as PressedNode).closest ? (event.target as PressedNode).closest!('.tasks-menu-item') : null; // non-null: guarded by the truthy check just above, on the same expression

    if (!item || !into.contains(item)) {
      return;
    }

    clearHover();

    if (item.hasAttribute('data-menu-submenu')) {
      if (item === subOwner) {
        return;
      }

      openTimer = win.setTimeout(function () {
        openSub(item, false);
      }, HOVER_OPEN_MS);

      return;
    }

    // Resting on any other row means the flyout is no longer what the
    // reader is after — but see HOVER_CLOSE_MS for why not at once.
    if (sub) {
      closeTimer = win.setTimeout(function () {
        closeSub(false);
      }, HOVER_CLOSE_MS);
    }
  });
}

/**
 * Open a row's submenu beside it.
 *
 * ⚠️ BESIDE IT, not instead of it — see the file comment. The row keeps its
 * chevron pointed at a panel that is really there, and closing the flyout
 * leaves the reader where they were rather than at the top of the product.
 *
 * @param owner The row with the chevron.
 * @param focusFirst True when a key or a click opened it, false
 *                             when the pointer merely rested on the row.
 */
function openSub(owner: HTMLElement, focusFirst: boolean): void {
  closeSub(false);

  if (!current) {
    return;
  }

  // The row says which panel it opens; SUBMENUS says what is in it — and
  // whether it exists at all. Resolved BEFORE the row is marked open, so
  // an unknown name leaves no chevron pointing at nothing.
  // cast: openSub is only ever called on a row that carries the attribute —
  // the delegated click resolves `closest('[data-menu-submenu]')`, the keyboard
  // path queries for one by name, and `watchHover` only arms on a row row()
  // gave the attribute to.
  const flyout = submenuFor(owner.getAttribute('data-menu-submenu') as string);

  if (!flyout) {
    return;
  }

  subOwner = owner;
  owner.setAttribute('aria-expanded', 'true');
  owner.classList.add('is-open');

  sub = document.createElement('div');
  sub.className = 'tasks-menu tasks-shell is-submenu';
  sub.setAttribute('role', 'menu');
  sub.setAttribute('aria-label', flyout.label());

  // cast: a flyout is only ever consulted for a row itemsFor() drew onto the
  // task menu — current is always a TaskState whenever `data-menu-submenu`
  // resolves to a real flyout; the other five openers' rows never set
  // `submenu`
  fill(flyout.items(current as TaskState), sub);
  document.body.appendChild(sub);

  // The pointer being anywhere in the flyout means it is still wanted.
  sub.addEventListener('mouseover', clearHover);

  if (isSheet()) {
    // ⚠️ ONE SHEET AT A TIME. On a phone the menu is already the full
    // width of the screen with nothing beside it, so the flyout covers
    // it — which is what the old swap looked like, and the only shape
    // that fits. Escape and ArrowLeft still bring the first one back.
    // non-null: openSub only runs while a menu panel is open — `current`
    // being non-null (checked above) is exactly that condition
    panel!.hidden = true;
  } else {
    placeSub();
  }

  if (focusFirst) {
    // cast: as above
    const first = sub.querySelector('.tasks-menu-item') as HTMLElement | null;

    if (first) {
      first.focus();
    }
  }
}

/** Put the flyout where its row is. */
function placeSub(): void {
  // non-null: placeSub only runs once openSub has set subOwner, sub and panel
  const anchor = subOwner!.getBoundingClientRect();
  // non-null: as above
  const box = panel!.getBoundingClientRect();
  const spot = submenuPosition(
    anchor,
    box,
    // non-null: as above
    { width: sub!.offsetWidth, height: sub!.offsetHeight },
    {
      width: win.innerWidth || document.documentElement.clientWidth,
      height: win.innerHeight || document.documentElement.clientHeight
    }
  );

  // non-null: as above
  sub!.style.left = spot.left + 'px';
  // non-null: as above
  sub!.style.top = spot.top + 'px';
}

/**
 * The parent picker: which task this one should sit under.
 *
 * ⚠️ The options come from the SERVER. A picker built from what happens to
 * be on the page would offer the task itself, its own descendants, and
 * anything already at the depth limit — three refusals the reader would
 * meet only after clicking.
 */
function showParents(): void {
  // ⚠️ INTO THE FLYOUT, which is where "Subtask" was clicked. The list
  // that answers a submenu row belongs in the submenu; putting it in the
  // main panel would be the swap this file just stopped doing, one level
  // deeper.
  // cast: showParents runs only from the convert flyout's "Subtask" row — a
  // sub or panel is always open by then
  const into = (sub || panel) as HTMLElement;
  const reposition = function () {
    if (sub && subOwner && !isSheet()) {
      placeSub();
    }
  };

  into.textContent = '';

  const searching = document.createElement('div');
  searching.className = 'tasks-menu-empty';
  searching.textContent = t('loading');
  into.appendChild(searching);

  // cast: showParents runs only from the task menu's own convert flyout —
  // current is always a TaskState there, the same guarantee openSub's cast
  // above relies on
  // cast: `id` admits null only between stateOf() returning and openMenu()'s
  // own `if (!current.id)` check, which refuses to set `current` at all when it
  // fails — so a menu open enough to have a convert flyout always has one.
  parentOptions((current as TaskState).id as string)
    .then(function (options: ParentOption[]) {
      into.textContent = '';

      if (options.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'tasks-menu-empty';
        empty.textContent = t('no_parent_options');
        into.appendChild(empty);
        reposition();

        return;
      }

      // A filter, because a space with sixty tasks in it makes a menu
      // nobody can read — and typing is faster than scrolling once
      // there are more than a handful.
      const filter = document.createElement('input');
      filter.type = 'text';
      filter.className = 'tasks-menu-filter';
      filter.setAttribute('placeholder', t('search'));
      into.appendChild(filter);

      const list = document.createElement('div');
      list.className = 'tasks-menu-list';
      into.appendChild(list);

      options.forEach(function (option) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tasks-menu-item';
        button.setAttribute('data-menu-action', 'parent:' + option.id);
        button.setAttribute('role', 'menuitem');
        button.textContent = option.title;
        list.appendChild(button);
      });

      filter.addEventListener('input', function () {
        const needle = filter.value.toLowerCase();

        Array.prototype.forEach.call(list.children, function (button: HTMLElement) {
          // non-null: these buttons are exactly the ones built above with
          // `button.textContent = option.title`, never null
          button.hidden = button.textContent!.toLowerCase().indexOf(needle) === -1;
        });
      });

      reposition();
      filter.focus();
    })
    .catch(function () {
      into.textContent = '';

      const failed = document.createElement('div');
      failed.className = 'tasks-menu-empty';
      failed.textContent = t('save_failed');
      into.appendChild(failed);
      reposition();
    });
}

/**
 * Leave a success sentence for the document that is about to replace this
 * one.
 *
 * ⚠️ THE RELOAD PATH'S HALF, and it is a function because thenReload() now
 * has two ways of ending: a swap, after which the sentence is simply
 * `say()`n where the reader is, and a reload, which throws this document
 * away — a `TasksFlash.say()` raised beside one is drawn for a few
 * milliseconds and lost. TasksFlash writes it to sessionStorage and the
 * next page prints it.
 *
 * ⚠️ THE SAME SHAPE AS outlive() BELOW AND A DIFFERENT COLOUR AT BOTH ENDS:
 * that one carries a REFUSAL, so it is stored `danger` and falls back to
 * `warn()`. Folding the two together would mean a status argument whose
 * only job is to pick the fallback.
 *
 * ⚠️ AND THE WAY IN SURVIVES THE NAVIGATION TOO, WHICH IS WHY IT IS A
 * PAIR AND NOT A PRESS. madeSaid()'s sentence ends in a place, and this is
 * the path where the document is about to be thrown away — a callback
 * cannot be written to sessionStorage, a `{href, label}` can. The store
 * reads it back through its own `normalizeLink` on the next load, so a
 * hand-edited key gets a sentence and no link rather than a link anywhere
 * it likes.
 *
 * @param said Nothing to say is the common case.
 */
function leaveSaid(said?: Said | null): void {
  if (!said) {
    return;
  }

  const told = parts(said);

  // non-null: this module's own TasksFlash always provides `set` once the
  // store itself is present — same feature-detect shape as
  // TasksDeleteDialog.ask
  if (!win.TasksFlash || !win.TasksFlash.set!(told.message, 'success', told.link)) {
    // Storage refused it, or the file is not on this page.
    say(said);
  }
}

/**
 * Offer the way back out of a delete, where the document survives it.
 *
 * @param taskId Nothing to offer is the common case: every act
 *        this menu runs but one.
 */
function offerUndo(taskId?: string | number | null): void {
  if (taskId && win.TasksTaskUndo) {
    // non-null: this module's own TasksTaskUndo always provides `offer` once
    // loaded — same feature-detect shape as TasksDeleteDialog.ask
    win.TasksTaskUndo.offer!(taskId);
  }
}

/**
 * The same offer, left for the document that is about to replace this one.
 *
 * ⚠️ leaveSaid()'S SHAPE, AND ITS FALLBACK IS THE OTHER HALF OF THE PAIR
 * rather than a notification: an offer storage refused is one this document
 * has to make itself, in the moments it has left. It is worth attempting —
 * a reload that is slow, or one a beforeunload stops, is a reader who gets
 * their press.
 *
 * @param taskId
 */
function rememberUndo(taskId?: string | number | null): void {
  if (!taskId || !win.TasksTaskUndo) {
    return;
  }

  // non-null: as offerUndo() above
  if (!win.TasksTaskUndo.remember!(taskId)) {
    // non-null: as above
    win.TasksTaskUndo.offer!(taskId);
  }
}

/**
 * Take a task off this page, because no server is going to redraw it.
 *
 * ⚠️ THE ONE PLACE THIS MENU DRAWS A CHANGE RATHER THAN ASKING FOR ONE, and
 * it exists for exactly one caller: a delete the outbox is holding. Every
 * other act here answers by fetching the view again, which is the right
 * trade — the server already knows how to draw a task and this file
 * deliberately does not — and it is the one thing a page with no network
 * cannot do. A delete that fell back to `location.reload()` offline would be
 * served the CACHED document by the service worker, and the row the reader
 * had just deleted would come straight back.
 *
 * ⚠️ EVERY NODE SHOWING THE TASK, not the row that was right-clicked. My
 * tasks draws a card and a row for one task, and a sub-task appears again
 * inside its parent's branch — one of them gone and two left is worse than
 * none, because the reader has no way to tell which of the three is true.
 *
 * ⚠️ AND THE BRANCH UNDER IT ONLY WHEN THE READER SAID SO. A row's
 * sub-tasks live in a `<tbody>` of their own, keyed by the parent's id
 * (list-subtree.blade.php), and the delete dialog asks what becomes of
 * them: `delete` takes them to the bin with the task, `promote` keeps them
 * and moves them up. Taking the branch off the screen either way answered
 * the reader's own question for them — somebody who chose "keep the
 * sub-tasks" watched all three vanish, and had nothing to do about it until
 * the queue drained and web/offline/offline.ts redrew the view, which can be a session
 * later. Under `promote` the <tr>s stay where they are, one level too deep
 * until that redraw, which is a row in the wrong place rather than a row
 * the reader was told they had kept and cannot see.
 *
 * @param id
 * @param mode 'delete' or 'promote' — the answer to the sub-task
 *        question. Anything else is read as the strict one, which is what
 *        the endpoint has always done with an unspecified answer.
 */
function forgetRows(id: string | number, mode?: string | null): void {
  // ⚠️ COERCED, NOT INTERPOLATED AS IT ARRIVES. This builds a CSS
  // selector, and it runs in the one branch with nothing behind it: a
  // value that is not a plain number makes querySelectorAll throw a
  // SyntaxError, thenReload() has already returned, and the write stays
  // queued with the row still on screen — the exact state this exists to
  // prevent. Every id in this product is a bigint from the database.
  const named = String(Number(id) || 0);

  if (named === '0') {
    return;
  }

  let selector = '[data-task-id="' + named + '"]';

  if (mode !== 'promote') {
    selector += ', tbody.tasks-child-group[data-children-of="' + named + '"]';
  }

  Array.prototype.forEach.call(
    document.querySelectorAll(selector),
    function (node: Element) {
      if (node.parentNode) {
        node.parentNode.removeChild(node);
      }
    }
  );
}

/**
 * Do the thing, then ask the server to draw the view again.
 *
 * See the file comment for why the whole view rather than a patch, and why
 * asking is not the reload this used to be.
 *
 * @param work
 * @param message What
 *        to tell the reader afterwards. A FUNCTION where the sentence needs
 *        the answer — "Follow-up created" has to name a task that did not
 *        exist when the act was chosen. It is given the parsed response.
 *        A plain string is the sentence; madeSaid()'s two callers answer
 *        `{message, link}` instead, because their sentence ends in a way
 *        in. Both paths below hand whichever it is straight to say() or
 *        leaveSaid(), which split it with parts().
 * @param state The task acted on, when it is not the one this
 *        menu is open over — the drawer's own actions menu runs these
 *        writes through act() with no panel open at all.
 * @param undo A task to offer the way back from, which is the
 *        delete and nothing else. It rides HERE rather than being raised at
 *        the call site because the fork this function owns — swap the view,
 *        or throw the document away — is exactly the fork that decides
 *        whether an offer can be drawn or has to be left in storage.
 * @param whenQueued What to draw when the write never
 *        left the machine. Both of this function's ordinary paths ask the
 *        server for something — the view, or a whole document — so a caller
 *        whose write the outbox may hold has to say what the page shows
 *        instead. Absent for every act that cannot be held, which is all of
 *        them but the delete.
 * @param whenSettled Return true when the
 *        current React surface owns the update, including queued writes.
 */
function thenReload(
  work: Promise<Answer>,
  message?: Said | ((parsed: Answer) => Said | null | undefined) | null,
  state?: MenuState | null,
  undo?: string | number | null,
  whenQueued?: () => void,
  whenSettled?: (parsed: Answer) => boolean
): void {
  // ⚠️ READ BEFORE close(), which clears `current`. The answer belongs to
  // the row the menu was opened on, and by the time the write lands there
  // is nothing left to ask.
  const about = state || current;
  const inDrawer = !!(about && about.inDrawer);

  close();

  work.then(function (parsed) {
    // React owns its cards; a handled settlement must never reach the
    // legacy DOM removal or document-reload fallback below.
    if (whenSettled && whenSettled(parsed)) {
      if (!parsed.queued) offerUndo(undo);
      return;
    }

    // ⚠️ A HELD WRITE HAS NO DOCUMENT TO ASK FOR, AND EVERY PATH BELOW
    // ASKS FOR ONE. The outbox answers `{success: true, queued: true}`
    // for a write that never left the machine — and this function's
    // whole shape is "the server knows, go and look": refresh() fetches
    // the view, its own fallback reloads the page, and the drawer's
    // reload re-fetches the panel. Offline the fetch fails, the reload
    // is served by the service worker from the cache, and the row the
    // reader has just deleted comes straight back.
    //
    // So a caller that may be held says what to draw instead, and the
    // ones that cannot be held never see this branch: only `delete` is
    // on the outbox's allowlist, and only its call site sets the header
    // that admits it there.
    //
    // ⚠️ AND NO UNDO IS OFFERED FOR ONE. Undoing a delete posts a
    // restore against a server that is not there; an offer nobody can
    // take says the act is more settled than it is.
    if (parsed && parsed.queued === true && typeof whenQueued === 'function') {
      whenQueued();

      return;
    }

    // ⚠️ THE SENTENCE IS NOT PART OF THE WRITE. Computed inside this
    // `.then()`, a throw from `message` falls into the `.catch` below —
    // which belongs to the POST, and would report "Could not save" for
    // a write that succeeded AND skip the reload, leaving the reader
    // looking at a stale screen being told to try again. A follow-up
    // created twice because the first one claimed to fail is a worse
    // outcome than a follow-up created quietly.
    let said: Said | null | undefined = null;

    try {
      said = typeof message === 'function' ? message(parsed) : message;
    } catch (error) {
      said = null;
    }

    // ⚠️ THE DRAWER REFRESHES ITSELF. Every other view this menu serves
    // is server-rendered, which is why a write reloads the page — but a
    // sub-task row lives inside an open panel, and reloading the page
    // under it throws the reader out of the task they were working in
    // to show them a change to a row of it. The drawer's own reload
    // re-fetches the panel AND repaints the list behind it, which is
    // both halves of what the page reload was for.
    //
    // ⚠️ AND QUIETLY. `inDrawer` is only ever a SUB-TASK row — the
    // panel's own actions live in its own menu — so the task the drawer
    // is about is certainly still there afterwards, and blanking it
    // behind a spinner only costs the reader their place in a long
    // list. See TaskDrawer.reload().
    if (inDrawer && win.TaskDrawer && win.TaskDrawer.reload) {
      // ⚠️ SAID HERE AND NOT ABOVE. This branch does NOT throw the
      // document away, so a live notification is read; the other one
      // does, and has to leave the sentence behind instead.
      if (said) {
        say(said);
      }

      offerUndo(undo);

      win.TaskDrawer.reload({ quiet: true });

      // ⚠️ AND THE VIEW BEHIND THE PANEL, where there is one. The
      // drawer's own reload repaints the drawer and the sub-task rows
      // it can reach; a duplicate is a WHOLE NEW ROW on the board or
      // the list, which only the server can draw. Without this the
      // copy exists and is nowhere on screen until something else
      // redraws — which reads as the duplicate having failed.
      if (win.TasksViewRefresh && win.TasksViewRefresh.refresh) {
        win.TasksViewRefresh.refresh().catch(function () {
          // The panel is right, the view behind it is one redraw
          // stale, and saying so in a toast would be noise about
          // a row the reader can see is there.
        });
      }

      return;
    }

    // ⚠️ THE VIEW, ASKED FOR AGAIN, AND THE PAGE ONLY WHERE THERE IS
    // NOTHING TO ASK. This is the same server truth the reload fetched
    // — the same url, the same session, the same controller — with the
    // reader's scroll position, their folded sections, their open
    // branches and their picked rows still on screen afterwards. On a
    // month view the reload was the most expensive thing in the product:
    // a whole document, for one grid.
    //
    // ⚠️ AND THE SENTENCE IS SAID OUT LOUD ON THIS PATH. There is no
    // new document to carry it into, so TasksFlash — whose whole job is
    // surviving a navigation — would hold it until the reader's NEXT
    // page load and print it there, about an act they finished minutes
    // ago. The drawer branch above says its own for the same reason.
    // ⚠️ refresh() AND NOT redrawOrReload(), WHICH IS THE ONE CALLER
    // THAT CANNOT USE IT. The shared helper swallows its own failure —
    // that is what makes it a one-liner everywhere else — and this path
    // has a sentence to place on each side of that failure: said out
    // loud where the document lives, left in storage where it does not.
    // The `refresh` test rather than the object's, for the same reason
    // redrawOrReload() makes it: a browser with no `fetch` loads the
    // file and gets no swap.
    if (win.TasksViewRefresh && win.TasksViewRefresh.refresh) {
      win.TasksViewRefresh.refresh().then(function () {
        if (said) {
          say(said);
        }

        offerUndo(undo);
      }).catch(function () {
        // ⚠️ THE FLOOR, AND IT KEEPS THE OLD ARRANGEMENT WHOLE. The
        // write landed and only the swap did not, so the reader must
        // still end up looking at the server's answer rather than a
        // view that is one act behind — and a sentence raised beside
        // a reload is drawn for a few milliseconds and lost, which
        // is exactly what TasksFlash exists for.
        leaveSaid(said);
        rememberUndo(undo);
        win.location.reload();
      });

      return;
    }

    leaveSaid(said);
    rememberUndo(undo);
    win.location.reload();
  }).catch(function (error: Refusal) {
    warn(error.message || t('save_failed'));
  });
}

/**
 * Ask for a day with the browser's own date control, then call back once.
 *
 * ⚠️ A NATIVE `<input type="date">`, SHOWN AT A CORNER AND TAKEN AWAY AGAIN:
 * the menu has no picker of its own (`SchedulePickerHost` is a React panel
 * for a date CELL, and there is no cell here), and a prompt() would take
 * typed text. `min` is the first snooze day; closing the control without a
 * choice does nothing.
 *
 * @param min `Y-m-d`, the earliest day offered.
 * @param chosen Called with the picked `Y-m-d`.
 */
function askForDay(min: string, chosen: (day: string) => void): void {
  const input = document.createElement('input');

  input.type = 'date';
  input.min = min;
  input.setAttribute('aria-label', t('snooze_pick'));
  input.style.cssText = 'position:fixed;left:50%;top:40%;z-index:20000';
  input.addEventListener('change', function () {
    const day = input.value;

    input.remove();

    if (day) {
      chosen(day);
    }
  });
  input.addEventListener('blur', function () {
    window.setTimeout(function () { input.remove(); }, 200);
  });
  document.body.appendChild(input);
  input.focus();

  if (typeof input.showPicker === 'function') {
    try {
      input.showPicker();
    } catch (error) {
      // Not allowed without a gesture: the focused control still takes a typed day.
    }
  }
}

/**
 * @param item The row it came from, where there was one — a submenu has to
 *             know which row to open beside.
 */
function run(action: string, item: Element | null, over?: TaskState | null): void {
  // ⚠️ THE STATE MAY NOT BE THIS MENU'S. The drawer's actions menu draws
  // its rows from itemsFor() and runs them through act(), with no panel
  // of ours open and `current` therefore null — one list of acts and one
  // dispatcher, so the two surfaces cannot come to mean different things
  // by the same word.
  let state: MenuState | null = over || current;

  if (!state) {
    return;
  }

  // ⚠️ THE REFUSAL LIVES HERE, because a greyed row is `aria-disabled`
  // rather than `disabled` — see row() for why. Without this, Enter on
  // the row (and a click, which Enter fires) would still act.
  if (item && item.getAttribute('aria-disabled') === 'true') {
    return;
  }

  // ⚠️ THE FORK, AND IT IS FIRST. A block's acts are spelled `block-*`
  // and reach endpoints of their own; nothing below this line may see a
  // block's state, because every line below reads `state.id`, which a
  // block deliberately has not got.
  if (action.indexOf('block-') === 0) {
    // `state` is still the full range `current` can hold at this point;
    // narrowed here on the guarantee this very comment states above.
    runBlock(action, state as BlockState);

    return;
  }

  // ⚠️ AND THE THIRD, SPELLED `backlog-*` AND NOT `plan-*`. The task menu
  // already has an act called `plan-time` — the chip's "Plan time…" — and
  // a `plan-` prefix here would swallow it the day these two branches are
  // ever reordered. Two vocabularies, two words, and neither can be
  // mistaken for the other by a `indexOf(…) === 0`.
  if (action.indexOf('backlog-') === 0) {
    // Narrowed on the same guarantee as the `block-` fork just above.
    runPlanRow(action, state as PlanState);

    return;
  }

  // ⚠️ AND THE FOURTH. Same rule as the two above and the same reason to
  // sit ABOVE the task body: every line below reads `state.id`, which a
  // file deliberately has not got.
  if (action.indexOf('file-') === 0) {
    // Narrowed on the same guarantee as the `block-` fork above.
    runFile(action, state as FileState);

    return;
  }

  // ⚠️ AND THE FIFTH. Same rule as the three above and the same reason to
  // sit ABOVE the task body: a meeting's state has no `id`, and every
  // line below this fork reads one.
  if (action.indexOf('event-') === 0) {
    // Narrowed on the same guarantee as the `block-` fork above.
    runEvent(action, state as EventState);

    return;
  }

  // ⚠️ AND THE SIXTH, WHICH WRITES NOTHING HERE. "Add task above",
  // "…below" and "Add task here" open task-create.js's composer in a
  // slot; the task is created when something is typed into it and Enter
  // is pressed, by the one file that knows how to draw a card. This
  // branch sits above the task body for the reason the other three do:
  // the column menu's state has no `id` for a write below to pick up.
  if (action.indexOf('add-') === 0) {
    // Narrowed on the same guarantee as the `block-` fork above.
    runAdd(action, state as ColumnState);

    return;
  }

  // ⚠️ EVERYTHING BELOW READS A TASK. The five forks above have already
  // peeled off every action whose state is not a TaskState — see each
  // fork's own comment — so nothing below this line can still be holding a
  // block, a backlog row, a file, an event or a column.
  state = state as TaskState;

  // `state.id` admits null only for the instant between stateOf() returning
  // and openMenu()'s own null check; openMenu() refuses to set `current` at
  // all when that check fails, and act()'s own state literal always carries
  // one — so by the time run() reaches here `id` is never null.
  const id = state.id as string;
  const type = state.type;
  const rank = state.priority;

  /**
   * Every write below goes through here, so the task actually acted on
   * reaches thenReload() rather than whatever this menu was last opened
   * over.
   */
  function reloadAfter(
    work: Promise<Answer>,
    message?: ((parsed: Answer) => Told | null) | null,
    undo?: string | null,
    whenQueued?: () => void,
    whenSettled?: (parsed: Answer) => boolean
  ): void {
    thenReload(work, message, state, undo, whenQueued, whenSettled);
  }

  if (submenuFor(action)) {
    // ⚠️ THE ROW FOR *THIS* ACT when the keystroke did not carry one.
    // A bare `[data-menu-submenu]` was right while "Convert to" was the
    // only flyout in the menu and would now hand `P` whichever row came
    // first.
    const owner = item || (panel && panel.querySelector('[data-menu-submenu="' + action + '"]'));

    if (!owner) {
      return;
    }

    // A second press on the row that opened it closes it again, which
    // is what a chevron pointing at an open panel should answer to.
    if (sub && subOwner === owner) {
      closeSub(true);

      return;
    }

    // cast: every `[data-menu-submenu]` node is a <button> row() built, and
    // openSub needs `.focus()` and `.getBoundingClientRect()` off it.
    openSub(owner as HTMLElement, true);

    return;
  }

  if (action === 'subtask') {
    showParents();

    return;
  }

  if (action === 'note' || action === 'space') {
    // Both leave the space: they bin the task and navigate to whatever
    // it became, so neither can go through applyConvert() with the rows
    // that leave it where it stands.
    const becoming = action === 'note' ? convertToNote(id) : convertToSpace(id);

    // ⚠️ CLOSED WHILE THE QUESTION IS STILL OPEN, which it did not used
    // to be: the browser box blocked here until it was answered, so
    // this line ran afterwards either way. The dialog does not block,
    // and a right-click menu left standing behind it is a menu the
    // reader can still aim at.
    close();

    // A declined conversion resolves `null` rather than rejecting, so
    // there is nothing to report and nothing to catch.
    becoming.catch(function (error: Refusal) {
      warn(error.message || t('save_failed'));
    });

    return;
  }

  if (action.indexOf('parent:') === 0 || action.indexOf('type:') === 0) {
    // ⚠️ THE DECLINE IS INSIDE THE PROMISE NOW. applyConvert() asks in
    // the product's own window, which does not block, so whether the
    // reader agreed cannot be known before this handler returns —
    // `state` is what reloadAfter() carries forward, and it was read
    // at the top of run() rather than from a `current` this close()
    // has since cleared.
    applyConvert(id, action, type).then(function (parsed) {
      if (!parsed) {
        close();

        return;
      }

      reloadAfter(Promise.resolve(parsed));
    }).catch(function (error: Refusal) {
      close();
      warn(error.message || t('save_failed'));
    });

    return;
  }

  if (action === 'indent' || action === 'outdent') {
    close();

    // ⚠️ THE ENGINE DOES THE WRITE, not this file. It knows which
    // sibling an indent nests under and which grandparent an outdent
    // lands on, it posts to the same endpoint the drag path posts to,
    // and it redraws the list afterwards — so a menu that reimplemented
    // any of that would be a second answer to the same question. It is
    // absent on every view but the list, which is also why the rows
    // were not drawn there.
    if (win.TasksListNest && win.TasksListNest.apply) {
      win.TasksListNest.apply(id, action === 'indent' ? 'in' : 'out');
    }

    return;
  }

  if (action === 'boards') {
    close();
    leaveModal(state);

    if (win.TaskDrawer && win.TaskDrawer.openBoards) {
      win.TaskDrawer.openBoards(id);
    } else {
      // No drawer on this page is not a reason to do nothing: the
      // task's own page has one.
      win.location.href = linkTo(id);
    }

    return;
  }

  if (action === 'open' || action === 'approve') {
    close();
    leaveModal(state);

    // The three outcomes of an approval are not one button, so the menu
    // hands over to the drawer rather than guessing which was meant.
    if (win.TaskDrawer && win.TaskDrawer.open) {
      win.TaskDrawer.open(id);
    } else {
      win.location.href = linkTo(id);
    }

    return;
  }

  if (action === 'open-focus') {
    close();
    // ⚠️ IT LANDS READY, NOT RUNNING. Starting somebody's timer for
    // them is the one thing this screen must not do — a countdown
    // nobody chose to start is a countdown they are already behind on.
    win.location.href = '/focus?task=' + encodeURIComponent(id);

    return;
  }

  if (action === 'new-tab') {
    close();
    win.open(linkTo(id), '_blank', 'noopener');

    return;
  }

  if (action === 'new-window') {
    close();
    win.open(linkTo(id), '_blank', 'noopener,width=1100,height=900');

    return;
  }

  if (action === 'copy-link') {
    copyLink(linkTo(id));

    return;
  }

  if (action === 'delete') {
    // ⚠️ THE MENU CLOSES FIRST, AND WHATEVER THE ANSWER IS. The dialog
    // is a real overlay and this panel is hand-rolled; leaving it up
    // behind one would put two things on screen claiming the focus, and
    // the menu would still be sitting there over the board after the
    // reader had answered.
    close();

    askAboutDelete(id).then(function (mode) {
      if (mode === null) {
        return;
      }

      // ⚠️ THE ID RIDES ALONG, and it is the only act in this menu
      // that carries one: a deleted task is the one thing here that
      // goes somewhere it can be fetched back from. See
      // web/taskUndo.ts for why the offer cannot simply be raised
      // beside this line.
      //
      // ⚠️ AND THE HEADER, WHICH IS THE ONE ACT IN THIS MENU THAT
      // CARRIES THAT EITHER. offline-commands.js holds `task.delete`
      // — deleting is SOFT here, so a replay that lands after
      // somebody else has edited the task destroys nothing that
      // cannot be brought back out of the bin, and the row goes off
      // the reader's screen when they ask rather than at whatever
      // hour the network returns. What earns the header is the
      // fourth argument below: this call site can draw what it
      // queued, where every other delete in the product answers by
      // reloading a document no cached page can fetch.
      reloadAfter(
        post('/items/' + id + '/delete', { subtasks: mode }, { 'X-Offline-Queue': '1' }),
        null,
        id,
        function () { forgetRows(id, mode); },
        function (parsed) {
          // Close only after success (or an accepted queued
          // write); a refusal leaves the reader in their task.
          if (win.TaskDrawer && win.TaskDrawer.dismissIf) {
            win.TaskDrawer.dismissIf(id);
          }
          const handled = !document.dispatchEvent(new CustomEvent('tasks:task-deleted', {
            cancelable: true,
            detail: { id: Number(id), mode: mode, queued: parsed.queued === true }
          }));
          // A subtask can be deleted inside a surviving parent
          // drawer. Keep that panel current as well as the board.
          if (handled && state.inDrawer && !parsed.queued && win.TaskDrawer && win.TaskDrawer.reload) {
            win.TaskDrawer.reload({ quiet: true });
          }
          return handled;
        }
      );
    });

    return;
  }

  // The same path as F2 on the row: the title field answers F2 itself.
  if (action === 'rename') {
    const title = state.on && state.on.querySelector<HTMLElement>('[data-mine-title][readonly]');
    close();

    if (title) {
      title.focus();
      title.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    }

    return;
  }

  if (action === 'duplicate') {
    // ⚠️ SAID ONLY WHERE THE COPY IS NOWHERE. On a board the second
    // card arrives beside the first and needs no announcing; on the
    // task's own page there is no list at all, so the write succeeded,
    // the panel repainted the SAME task, and nothing on screen changed
    // — which is the dead-button reading the follow-up row already
    // carries a sentence to avoid. See duplicateSaid().
    reloadAfter(post('/items/' + id + '/duplicate', {}), duplicateSaid);

    return;
  }

  if (action === 'follow-up') {
    // ⚠️ THE ONE ACT WHOSE RESULT IS NOWHERE ON SCREEN. A duplicate
    // appears in the list it was copied in; a follow-up is a NEW task
    // with no deadline, which on Home belongs to none of the cards
    // and on a filtered board or list may match nothing — so the reader
    // saw a page reload and no change and reasonably read it as a dead
    // button. It says so now, and hands over the way in.
    reloadAfter(post('/items/' + id + '/follow-up', {}), followUpSaid);

    return;
  }

  if (action.indexOf('rank:') === 0) {
    const write = rankWrite(action, rank, id);

    // null is the row it already wears — see rankWrite().
    if (!write) {
      close();

      return;
    }

    // ⚠️ AND IT RELOADS, like every other write here. A board sorted or
    // grouped by priority draws this card in another column, and the
    // card's own colour spine and "Urgent" chip are server-rendered.
    reloadAfter(post(write.url, write.payload));

    return;
  }

  // ⚠️ THE READER'S OWN FLAGS (`POST /mine/items/{id}/flags`): pin, snooze to a
  // day, or park as "Someday" — which KEEPS the due date. A 13th pin comes back
  // as a refusal whose sentence `thenReload()` already warns with.
  if (action === 'pin' || action === 'unhold' || action.indexOf('snooze:') === 0) {
    const kind = action.slice(action.indexOf(':') + 1);
    const seam = win.TasksReaderFlags;

    // The reader's today, never the browser's; every day strictly after it. No seam, no snooze.
    if (!seam) {
      return;
    }

    const dates = seam.snoozeDays();
    const flag = function (body: Record<string, unknown>): void {
      reloadAfter(post('/mine/items/' + id + '/flags', body).then(function (answer: Answer): Answer {
        // cast: a flags answer always carries `flags` — `MineItemController::flags()`.
        if (answer.flags) seam.note(String(id), answer.flags as Parameters<typeof seam.note>[1]);

        return answer;
      }));
    };

    if (action === 'pin') {
      flag({ pinned: !(state as TaskState).pinned });
    } else if (action === 'unhold') {
      flag({ snoozed_until: null, parked: false });
    } else if (kind === 'someday') {
      flag({ parked: true });
    } else if (kind === 'pick') {
      close();
      askForDay(dates.tomorrow, function (day: string): void { flag({ snoozed_until: day }); });
    } else {
      flag({ snoozed_until: kind === 'weekend' ? dates.weekend : kind === 'monday' ? dates.nextWeek : dates.tomorrow });
    }

    return;
  }

  // Today's top priority: the task's title becomes the sentence and the link. Home's re-ask then carries `intentions`.
  // ⚠️ SAID, because on a board, a list, My tasks or the matrix nothing on screen changes and the press looks dead.
  if (action === 'day-priority') {
    reloadAfter(post('/plan/priority', { task_id: Number(id) }), function () { return { message: t('saved') }; });

    return;
  }

  if (action.indexOf('date:') === 0) {
    const wanted = action.slice('date:'.length);
    const dates = quickDates(new Date());

    // ⚠️ A RELOAD, like every other write in this menu. A new date
    // moves the task to another day — off this agenda altogether — and
    // patching four views' worth of placement rules in the browser is
    // the thing thenReload() exists not to do.
    // The way back: the row's own date before the change (`data-due`, '' for
    // none), when the row states one. Offered once the write has landed.
    const was = state.on ? state.on.getAttribute('data-due') : null;
    const wasTime = state.on ? state.on.getAttribute('data-time') : null;
    const write = post('/items/' + id + '/schedule', {
      // `wanted` is a `date:` action's own suffix — one of quickDates()'s
      // five keys, or 'none' (handled above without indexing at all).
      // itemsFor() draws every date row from exactly those keys.
      due_date: wanted === 'none' ? null : dates[wanted as keyof typeof dates]
    });

    if (was !== null) {
      write.then(function (answer: Answer): void {
        if (answer.queued) return;

        offerWords(
          { note: t('due_changed_note'), press: t('move_undo') },
          function () {
            return post('/items/' + id + '/schedule', {
              due_date: was === '' ? null : was,
              ...(was !== '' && wasTime ? { due_time: wasTime } : {})
            }).then(
              function () { return { kind: 'ok' }; },
              function (error: Error) { return { kind: 'refused', error: error.message }; }
            );
          },
          function () {
            reloadAfter(Promise.resolve({ success: true }));
          }
        );
      }, function () {});
    }

    reloadAfter(write);

    return;
  }

  if (action === 'plan-time') {
    planTime(state);

    return;
  }

  if (action === 'plan-at') {
    close();

    if (win.TasksPlanAt && win.TasksPlanAt.open && state.on) {
      win.TasksPlanAt.open(state.on);
    }

    return;
  }

  if (action === 'complete' || action === 'reopen') {
    const write = post('/items/' + id + '/' + action, {});

    // ⚠️ PATCHED HERE TOO, AND DIRECTLY. The search modal draws its
    // own rows in markup included once at the layout level, over
    // every screen in the product — so it sits outside every root
    // view-refresh.js knows how to swap, and a redraw behind it (or
    // none, on a screen with no view to refresh) never reaches a row
    // inside it. Without this, completing a task from a search
    // result left that result struck-through only after the modal
    // was closed and searched again. The rejection branch is empty
    // on purpose: thenReload()'s own `.catch()`, below, reports it.
    write.then(function () {
      patchSearchResult(id, action === 'complete');
    }, function () {});

    // ⚠️ ONLY ON THE COMPLETE, NEVER THE REOPEN. This row's write never
    // goes through `completeToggle.ts`'s `flip()` — it POSTs directly,
    // like the search-result patch above — so there is no second offer to
    // guard against. `reloadAfter(Promise.resolve(...))` reuses
    // `thenReload()`'s own "ask for the view again" ladder (the drawer's
    // `TaskDrawer.reload`, `TasksViewRefresh`, then the page) rather than a
    // second copy of it — the same reason `reloadAfter(write)` below is a
    // one-liner.
    if (action === 'complete') {
      write.then(function (answer: Answer): void {
        const ids = answer.openSubtaskIds;

        if (Array.isArray(ids) && ids.length > 0) {
          offerCompleteChildren(ids.map(Number), function (): void {
            reloadAfter(Promise.resolve({ success: true }));
          });
        }
      }, function () {});
    }

    reloadAfter(write);
  }
}

/**
 * Strike a task's row through in the quick-search overlay, or lift it back off.
 *
 * ⚠️ IT USED TO BE TWO `classList.toggle`s AND IT CANNOT BE ANY MORE. The
 * overlay's rows were Blade-included markup this file could reach
 * (`.tasks-search-result-row` on the <li> and `.tasks-search-result` on the
 * link inside it, two deliberate copies of `is-done`); round 4b-i made the
 * whole box React — `resources/js/ui/app/search/SearchOverlay.tsx` — and a
 * React row's strikethrough is drawn from its own `done` field, so a class
 * added to a node React owns would be wiped by the next render and would
 * repaint nothing in the meantime.
 *
 * ⚠️ AND THE REASON THE PATCH EXISTS AT ALL IS UNCHANGED. The box opens over
 * every screen in the product, including screens with no view to refresh, so
 * it sits outside every root `web/viewRefresh.ts` can swap and a redraw behind
 * it never reaches a row inside it.
 *
 * ⚠️ A SEPARATE GLOBAL FROM `TasksSearchModal`, ON PURPOSE. That object's
 * shape — `{ open(): boolean }` — is the contract `web/seams.ts`,
 * `web/shortcuts.ts` and `web/chrome/searchModal.ts` were all written against;
 * a second member on it would be one more thing for each of them to
 * feature-detect. `web/chrome/searchOverlayStore.ts` publishes both at module
 * scope, and this is read at call time like every other seam in this file.
 */
function patchSearchResult(id: string, done: boolean): void {
  const results = (window as unknown as {
    TasksSearchResults?: { setDone(id: string | number, done: boolean): void };
  }).TasksSearchResults;

  if (results && typeof results.setDone === 'function') {
    results.setDone(id, done);
  }
}

/**
 * The "Plan time…" attempt currently awaiting a retry, or null.
 *
 * ⚠️ ONE AT A TIME, AND THAT IS ENOUGH. The menu closes on the press, so
 * there is never a second row being retried beside the first — a map keyed
 * by task would outlive the one entry it ever holds.
 *
 * ⚠️ DECLARED ABOVE ITS READER, the rule resources/js/web/drag/helpers.ts states about INTERACTIVE:
 * `var` hoists the name and not the value, and something read at load time
 * from below its own assignment is `undefined`. This one is read from a
 * function, so it is safe either way — written above anyway, so nobody has
 * to work that out.
 */
let planHeld: { taskId: number; token: string | null } | null = null;

/**
 * The block payload this file posts: whatever `web/planFor.ts`'s registered
 * planner answered for where in the day the block goes and how long it should
 * be (`block_date`/`start_time`/`duration_minutes`), plus the two fields below
 * — which are this file's to add, because only the menu knows WHICH TASK was
 * pressed and only it holds the idempotency token across a failed attempt.
 *
 * ⚠️ BUILT BY SPREAD, NOT BY MUTATING THE ANSWER. The planner hands back an
 * object it built for this call, so writing onto it would be harmless today
 * — and would quietly stop being harmless the day a host memoises one.
 */
interface PlanSlot extends Record<string, unknown> {
  task_id?: number;
  client_token?: string;
}

/**
 * Set aside time for this task, on the day the agenda is showing.
 *
 * ⚠️ IT WRITES A BLOCK AND NEVER THE TASK. No `due_date`, no `due_time`,
 * no estimate: the deadline and the plan are two different sentences about
 * the same work, and this row is the second of them. That is why it can be
 * offered beside a deadline strip without the two contradicting each
 * other.
 *
 * ⚠️ WHEN, AND HOW LONG, ARE THE CLOCK'S ANSWER. The day on screen, the
 * next five-minute mark, the reader's own compose length and the midnight
 * clamp all belong to whichever screen is drawing a clock; this file knows
 * which TASK. Working any of it out here would be a second copy — see
 * `web/app/mine/agendaPlan.ts`'s `mineAgendaPlanFor()`, which `/mine`'s
 * `AgendaHost` and `/plan`'s `ClockHost` each register on mount.
 *
 * ⚠️ ASKED AT PRESS TIME, AND THAT IS THE WHOLE DESIGN. This function used
 * to read `window.TasksAgenda.planFor` off the window; the object was created
 * by `resources/js/app/agenda.js`, which has been deleted, and the method was
 * installed onto it by `AgendaHost.tsx` only if the object already existed.
 * `web/planFor.ts` replaces both halves with a module-level registry neither
 * side can be early for — this file rides the layout bundle on every
 * document, a host mounts on some of them and never on others, and reading
 * the registry inside the handler makes both cases the same case.
 *
 * ⚠️ THE TWO REFUSALS ARE DIFFERENT QUESTIONS AND ARE ANSWERED DIFFERENTLY.
 * `false` means the clock looked and found less than the shortest block left
 * before midnight — the service would answer exactly the sentence below, so
 * it is said without the round trip that would earn it, out of the same key.
 * NOBODY REGISTERED means the screen offered a row it cannot answer, which
 * this sentence would be a lie about: it is the exact defect this replaced,
 * where `/plan` told every reader their block crossed midnight at ten in the
 * morning. Both hosts gate their own `plan` token on having registered, so
 * the only way here is a press in the one render before a host's effect has
 * run — the row is not drawn then either. It closes and says nothing rather
 * than inventing a diagnosis; if this screen ever needs a spoken refusal, it
 * needs a `js`-group key of its own and not this one.
 */
function planTime(state: TaskState): void {
  const planFor = readAgendaPlanFor();

  if (planFor === null) {
    close();

    return;
  }

  // `on` is set wherever `planTime` is offered — see stateOf()'s `planTime`
  // flag and openMenu()'s `current.on = element` (an earlier slice).
  const answer = planFor(state.on ?? null);

  if (answer === false) {
    close();
    warn(t(
      'time_block_err_midnight',
      // ⚠️ A SECOND ARGUMENT `PijuT` READS AS `params`, NOT AS A FALLBACK, AND
      // IT IS CARRIED ACROSS RATHER THAN CORRECTED. This is the shape the
      // `window.t` era left behind: `t(key, sentence)`. `PijuT` takes
      // `(key, params)` (`resources/js/lang/store.js:83`), so the sentence is
      // read as a substitution table — `Object.keys()` of a string is its
      // INDICES, and each one is substituted for `:0`, `:1` … in the
      // translation. All three keys here are in the `js` group of en, it and
      // es and not one of their translations contains a colon followed by a
      // digit, so nothing is corrupted today; the first translation that does
      // will be. Reported, not fixed — `6f9e0b30` carried the same two sites
      // in `web/quickAdd/box.ts` for the same reason. The cast is the defect,
      // spelled out.
      'A time block cannot cross midnight. Shorten it, or start it later.' as unknown as Record<string, string | number>
    ));

    return;
  }

  const slot: PlanSlot = { ...answer };

  slot.task_id = Number(state.id);

  // ⚠️ HELD ACROSS A FAILURE, SPENT ON SUCCESS — the bargain every
  // create in this product makes, and the one thing a closed menu cannot
  // guard on its own. The row is pressed, the request dies in transport
  // after the server has written the block, the reader is told "Could
  // not save" and presses it again: without the token that second press
  // is a second hour set aside, drawn behind the first at the same
  // minute where nobody will see it.
  //
  // ⚠️ KEYED ON THE TASK, because that is what makes two presses the
  // SAME attempt. Planning a different task is a different attempt and
  // mints its own; so is planning the same task after a success, since
  // the page has reloaded by then and this variable with it.
  if (!planHeld || planHeld.taskId !== slot.task_id) {
    planHeld = {
      taskId: slot.task_id,
      token: win.TaskCreate && win.TaskCreate.newToken
        ? win.TaskCreate.newToken()
        : null
    };
  }

  // Only when there is one: '' is not a token — see
  // TaskTimeBlockService::clientToken().
  if (planHeld.token) {
    slot.client_token = planHeld.token;
  }

  // A reload, like every other write in this menu: the block is drawn by
  // the server, in a lane it shares with whatever it now overlaps, and
  // re-columning the day in the browser is the thing thenReload() exists
  // not to do.
  thenReload(
    post('/blocks', slot).then(function (parsed) {
      planHeld = null;

      return parsed;
    }),
    null,
    state
  );
}

/**
 * Do one of the three things a planner backlog row can be asked.
 *
 * ⚠️ IT POSTS NOTHING ITSELF. Two rows navigate to a URL the server put on
 * the page, and the third hands the ROW back to planner.js — which owns
 * the create, its idempotency token, its one-attempt-on-the-wire guard and
 * the chip it draws afterwards. A second copy of any of those here would be
 * the second place a double-booking has to be prevented.
 *
 * ⚠️ AND THE THIRD DOES NOT RELOAD. Every other write in this file does,
 * because a completion or a conversion changes where a task belongs; this
 * one leaves the row exactly where it was and paints the block on the clock
 * beside it, which is the whole reason `/plan` is a page you stay on.
 * planner.js says so in place — the sliver, the row's sentence and the
 * header's figure all move — so a reload would only throw away the reader's
 * scroll to redraw what they can already see.
 */
function runPlanRow(action: string, state: PlanState): void {
  if (!state.plan) {
    return;
  }

  close();

  if (action === 'backlog-open') {
    // ⚠️ THE DRAWER FIRST — phase 9c, the same shape run('open') and
    // 'block-open' use. `/plan` now carries the panel, and the
    // whole point of this screen is that it is one you STAY on: the
    // reader is holding a day half-built, and navigating away to read a
    // task threw the backlog's open tab, the clock's scroll and the
    // hour height they had chosen away with it.
    //
    // ⚠️ AND THE ID IS THE ROW'S OWN `data-plan-task`, not a number cut
    // out of the href beside it. Parsing an id back out of a route this
    // file did not build is the thing planStateOf()'s own note refuses.
    if (win.TaskDrawer && win.TaskDrawer.open && state.plan) {
      win.TaskDrawer.open(state.plan);

      return;
    }

    // The row's own link, read off the page — see planStateOf(). Still
    // reached wherever the drawer did not load, which is the state this
    // page was in before phase 9c and is one script tag away from
    // being again.
    if (state.open) {
      win.location.href = state.open;
    }

    return;
  }

  if (action === 'backlog-focus') {
    // ⚠️ AND IT LANDS READY, NOT RUNNING — the sentence a block's own
    // focus row carries, and the focus screen's own rule. Starting
    // somebody's timer for them is a countdown they are already behind
    // on.
    if (state.focus) {
      win.location.href = state.focus;
    }

    return;
  }

  if (action === 'backlog-at') {
    // ⚠️ THE ROW ELEMENT, NOT THE ID. The window needs the title to say
    // what it is planning and the row's remaining estimate to fill the
    // length in with — both of which are on the element and neither of
    // which this file should be assembling.
    // `on` is set the same way stateOf()'s is — see planStateOf() and
    // openMenu()'s `current.on = element` (an earlier slice) — for every
    // row this menu actually drew a "Plan…" flyout over.
    if (win.TasksPlanAt && win.TasksPlanAt.open) {
      win.TasksPlanAt.open(state.on!);
    }

    return;
  }

  // Same guarantee as `backlog-at` above.
  if (win.TasksPlanner && win.TasksPlanner.planNextSlot) {
    win.TasksPlanner.planNextSlot(state.on!);
  }
}

/**
 * Go where a file row points.
 *
 * ⚠️ TWO NAVIGATIONS AND NO WRITE, which is the whole of what this product
 * can be asked about an attachment. Nothing here posts, so nothing here
 * reloads: `thenReload()` is not reached from this function at all.
 */
function runFile(action: string, state: FileState): void {
  if (!state.file) {
    return;
  }

  // ⚠️ READ BEFORE close(), WHICH CLEARS `current`. Every branch below
  // acts on the state read at the top of run(), and the preview one needs
  // the ROW out of it — by the time the lightbox opens there is nothing
  // left to ask.
  close();

  // ⚠️ THE LIGHTBOX, NOT A NAVIGATION. Looking at a file is the one act
  // here that must NOT take the page away — the whole point of the card
  // is that the reader is in the middle of something else — and
  // web/filePreview.ts already owns the panel, the keyboard and the fallback
  // for a kind it cannot draw. Handing it the ROW is what lets it read
  // the name and the size it needs without this file knowing either.
  if (action === 'file-preview') {
    if (state.on && win.TasksFilePreview && win.TasksFilePreview.showRow) {
      win.TasksFilePreview.showRow(state.on);
    }

    return;
  }

  // ⚠️ THE URLS THE SERVER PUT ON THE ROW, never ones built here — see
  // fileStateOf(). `/attachments/{id}` answers with
  // `Content-Disposition: attachment`, so navigating to it saves the file
  // and leaves the page standing — which is the same thing the cabinet's
  // own Save does.
  if (action === 'file-download') {
    if (state.open) {
      win.location.href = state.open;
    }

    return;
  }

  if (state.task) {
    win.location.href = state.task;
  }
}

/**
 * Do one of the three things a Google Calendar meeting can be asked.
 *
 * ⚠️ ITS OWN ENDPOINT, AND NO SHARED LINE WITH A TASK'S. `state.id` is
 * absent here by construction (see eventStateOf), so there is no id for a
 * task write to reach for even if one were added below by mistake — the
 * rule runBlock(), runPlanRow() and runFile() each keep.
 *
 * ⚠️ AND THE WRITE IS NOT THIS FILE'S. "Hide" posts through
 * `TasksEventDetail.setHidden`, which owns the endpoint, waits for the
 * answer and repaints EVERY chip for the meeting — a bar crossing three
 * days is drawn once per week row, and repainting only the one under the
 * pointer leaves the same meeting at two opacities on one screen. One
 * endpoint, one painter, two surfaces that call it.
 *
 * ⚠️ THE PANEL'S OWN HIDE BUTTON IS THE OTHER CALLER, and neither is the
 * source of truth: the endpoint takes the state ASKED FOR rather than a
 * toggle, so two open panels and a double press all land where the reader
 * last said.
 */
function runEvent(action: string, state: EventState): void {
  const id = state.event;
  const url = state.url;
  const chip = state.on;

  if (!id) {
    return;
  }

  close();

  if (action === 'event-open') {
    if (win.TasksEventDetail && win.TasksEventDetail.open) {
      win.TasksEventDetail.open(id);
    }

    return;
  }

  // ⚠️ A NEW TAB, AND THE READER KEEPS THE MONTH THEY WERE READING. That
  // is the whole reason the chip stopped being a link: following one in
  // place threw the calendar away. `noopener` because the destination is
  // off-site and must not be handed a window reference.
  //
  // ⚠️ ROUTED THROUGH safeUrl() — CHECKED AGAIN, THOUGH THE SERVER
  // ALREADY CHECKED IT. Every other consumer of `data-event-url` goes
  // through `TasksEventDetail.safeUrl()` (published by
  // `web/chrome/eventDetailStore.ts` now — `resources/js/app/
  // event-detail.js` held it until phase 8 part 2b round 4a, 2026-09-17,
  // when it was deleted); this was the one place that opened the raw
  // attribute straight into `window.open()` instead. Guarded for the
  // global being absent, the way every other call to it on this page
  // already is.
  if (action === 'event-google') {
    const safe = win.TasksEventDetail && win.TasksEventDetail.safeUrl
      ? win.TasksEventDetail.safeUrl(url)
      : '';

    if (safe) {
      win.open(safe, '_blank', 'noopener,noreferrer');
    }

    return;
  }

  if (win.TasksEventDetail && win.TasksEventDetail.setHidden) {
    win.TasksEventDetail.setHidden(id, action === 'event-hide');

    return;
  }

  // ⚠️ THE FALLBACK IS THE LOOK ALONE, AND IT IS DELIBERATELY NOT A
  // WRITE. With that file missing there is no endpoint this menu knows;
  // painting the chip and saying nothing would be worse than doing
  // nothing, so the reader is told.
  if (chip) {
    warn(t('save_failed'));
  }
}

/**
 * Open the board's composer where the reader pointed.
 *
 * ⚠️ IT MAKES NOTHING. The three acts here put task-create.js's composer in
 * a slot and hand the reader the caret; whether a task is created at all is
 * theirs to say, by typing a name and pressing Enter. That is deliberately
 * the same composer the "Add task" button opens — one create path, one
 * card builder, one idempotency token — rather than a second one that would
 * be the place a board's two ways of adding a task came to disagree.
 *
 * ⚠️ close() FIRST, AND THE ELEMENTS ARE READ BEFORE IT. The composer takes
 * the focus, and a menu left standing over the column would be a panel
 * covering the box being typed into. `current` is cleared by close(), which
 * is why every element this needs comes off the state read in run().
 *
 * React accepts a cancellable request and renders its own composer.
 * Otherwise the Blade board delegates to task-create.js.
 */
function runAdd(action: string, state: ColumnState): void {
  const card = state.on;
  const column = state.column;

  close();

  // React owns its cards and composer. A handled request must never
  // fall through to the Blade helper, which inserts DOM siblings.
  if (card && !card.dispatchEvent(new CustomEvent('tasks:compose-beside', {
    bubbles: true, cancelable: true, detail: { before: action === 'add-above' }
  }))) {
    return;
  }

  if (!win.TaskCreate) {
    return;
  }

  if (action === 'add-here') {
    if (column && win.TaskCreate.composeIn) {
      win.TaskCreate.composeIn(column, null);
    }

    return;
  }

  if (card && win.TaskCreate.composeBeside) {
    win.TaskCreate.composeBeside(card, action === 'add-above');
  }
}

/**
 * Do one of the nine things a time block can be asked.
 *
 * ⚠️ ITS OWN ENDPOINTS, AND NO SHARED LINE WITH A TASK'S. `state.id` is
 * absent here by construction (see blockStateOf), so there is no id for a
 * task write to reach for even if one were added below by mistake.
 *
 * ⚠️ AND THE THREE SERIES ACTS SPAN TWO ID SPACES, phase A2, which is the
 * one thing to be careful of in here. `block-repeat` posts to the BLOCK's id
 * (the block is the template a rule is cut from); `block-recur-edit` and
 * `block-recur-stop` post to the RULE's, read off `data-block-recurrence`.
 * Neither of the last two does anything at all without it, guarded on the
 * line rather than assumed from the row having been drawn.
 *
 * ⚠️ AND THAT IS WHY {@see offerToLog} AND {@see finishTaskBehind} ARE NOT
 * IN THIS FUNCTION. They are the two acts in the block family that post to
 * `/items/…` — the time entry a ticked block offers, and the task
 * "Mark done and complete" finishes — and both take the task id from the
 * SERVER'S OWN ANSWER to the complete, never from the element. Keeping them
 * outside leaves this body provably free of the task endpoints, which is
 * what tests/js/tasks-menu.test.mjs asserts about it.
 *
 * ⚠️ THE SECOND OF THOSE IS WHY THE TICK IS TWO ACTIONS AND NOT ONE PLUS A
 * FLAG. `block-done` and `block-done-task` send the same `{ done: true }`
 * on the same line below; what tells them apart is what runs AFTER, and an
 * action name is a thing the row, the dispatcher and both helpers can each
 * read for themselves.
 */
function runBlock(action: string, state: BlockState): void {
  const id = state.block;

  if (!id) {
    return;
  }

  if (action === 'block-focus') {
    close();

    // ⚠️ THE URL THE SERVER PUT ON THE CHIP, for the reason
    // "Open task" gives just below: it is on the element only where
    // TimeBlockReader found the task visible in the same batch that
    // resolved the title, and this file builds no URL for a block.
    //
    // ⚠️ AND IT LANDS READY, NOT RUNNING — the same sentence the task
    // menu's own focus row carries. Starting somebody's timer for
    // them is a countdown they are already behind on.
    if (state.focus) {
      win.location.href = state.focus;
    }

    return;
  }

  if (action === 'block-open') {
    close();

    // ⚠️ THE DRAWER FIRST, THE URL AS THE FLOOR — phase 9c, and it is
    // exactly the shape run('open') has used for the task menu since
    // there was one. "Open task" from a block used to navigate, which
    // on the planner threw away the day the reader was building and on
    // Home threw away the whole front page, to read four lines. Where a
    // panel exists it is the better answer to the same question.
    //
    // ⚠️ AND THE ID IS THE SERVER'S TOO. `state.task` is
    // `data-block-task`, stamped by TimeBlockReader under the same
    // visibility answer as the URL below — so the two are present
    // together or absent together, and this branch cannot offer a peek
    // at something the row was not allowed to name.
    if (win.TaskDrawer && win.TaskDrawer.open && state.task) {
      win.TaskDrawer.open(state.task);

      return;
    }

    // ⚠️ THE URL THE SERVER PUT ON THE CHIP, never one built here. It
    // is `tasks.items.open` — the product's one stable link to a task —
    // and it is on the element only where TimeBlockReader found the
    // task visible in the same batch that resolved the title. A link
    // assembled from an id in this file would be one drawn for a task
    // the reader has since lost sight of.
    //
    // ⚠️ AND IT IS NOT DEAD CODE. Pages draw blocks without loading the
    // drawer — the calendar feeds screen, anything embedding the agenda
    // — and this row must work there. It is also what a reader gets if
    // task-drawer.js failed to load at all.
    if (state.open) {
      win.location.href = state.open;
    }

    return;
  }

  if (action === 'block-remove') {
    // The dialog is a real overlay and this panel is hand-rolled; the
    // menu goes first, whatever the answer, for the reason "Delete
    // task" gives two hundred lines up.
    close();

    askAboutBlockRemoval(!!state.recurrence).then(function (agreed) {
      if (!agreed) {
        return;
      }

      thenReload(post('/blocks/' + id + '/delete', {}), null, state);
    });

    return;
  }

  // ⚠️ THE TWO ROWS THAT OPEN THE EDITOR, AND ONE ENDPOINT EACH. Creating
  // takes the BLOCK's id (`/blocks/{block}/repeat` — the block is
  // the template) and editing takes the RULE's
  // (`/block-recurrences/{rule}/update`), which is the whole reason
  // `recurrence` is an attribute of its own rather than a flag: the two
  // acts post to two id spaces, and a boolean would have left this branch
  // deriving one from the other.
  if (action === 'block-repeat' || action === 'block-recur-edit') {
    close();

    // ⚠️ GUARDED HERE AS WELL AS IN blockItemsFor(), and not as
    // padding. The row is only drawn where the editor answered present
    // — but a keystroke, a stale panel or another file calling run()
    // reaches this line without passing that test, and a bare call would
    // be a TypeError inside a menu press rather than a press that does
    // nothing.
    if (!win.TasksBlockRepeat || !win.TasksBlockRepeat.ask) {
      return;
    }

    const editing = action === 'block-recur-edit' && !!state.recurrence;

    win.TasksBlockRepeat.ask({ editing: editing, rule: state.repeat })
      .then(function (payload) {
        // Backed out: nothing was posted, so there is nothing to
        // say and nothing to redraw.
        if (!payload) {
          return;
        }

        // ⚠️ A RELOAD, AND IT IS THE HONEST ANSWER RATHER THAN THE
        // LAZY ONE. The server materialises the fortnight inside the
        // same request, so a save can add a dozen blocks to days
        // this page is not showing AND change today's — and the
        // planner's capacity line, the week strip, the Today card's
        // now-line and the agenda's own lanes are all computed from
        // the set of blocks. Patching that in the browser is four
        // engines' worth of placement rules; thenReload() is what
        // every other write in this menu already does.
        thenReload(
          post(
            editing
              ? '/block-recurrences/' + state.recurrence + '/update'
              : '/blocks/' + id + '/repeat',
            payload
          ),
          null,
          state
        );
      });

    return;
  }

  if (action === 'block-recur-stop') {
    close();

    if (!state.recurrence) {
      return;
    }

    askAboutSeriesStop().then(function (agreed) {
      if (!agreed) {
        return;
      }

      thenReload(
        post('/block-recurrences/' + state.recurrence + '/delete', {}),
        null,
        state
      );
    });

    return;
  }

  // ⚠️ ONE ENDPOINT AND A BOOLEAN, not two verbs. `/complete` takes
  // `done` either way round, so "Mark done" and "Mark not done" are one
  // write — unlike a task, whose reopen is a different act with a
  // different event and a different notification.
  //
  // ⚠️ AND THIS IS THE ONE BLOCK ACT THAT NEVER RELOADS THE PAGE.
  // Every other one changes the SHAPE of the clock — a remove takes a
  // chip off it, a repeat puts chips on days nothing has drawn — and only
  // the server can redraw that. A tick changes one chip's own two
  // drawings: the class that strikes it through and the tick beside its
  // title. So it is painted here, and `thenReload()` is deliberately not
  // used: its floor is `window.location.reload()`, which on
  // tasks/plan.blade.php is the ONLY branch there is (that page loads no
  // view-refresh.js — see the note in it), and throwing the whole
  // planner away to strike one chip through is what this fixes. The
  // agenda already avoided it by having a refresher to fall into.
  // ⚠️ TWO ACTIONS TICK AND ONE UNTICKS, and the fall-through still
  // unticks. `block-done-task` is a tick that ALSO finishes the task, so
  // it sends the same `done: true` on this line and the task write lives
  // outside this function — see finishTaskBehind(), and the docblock
  // above for why nothing here may name a task endpoint. Spelt as two
  // explicit comparisons rather than `action !== 'block-undone'`, so an
  // action added later and forgotten here still lands on the harmless
  // half.
  const wanted = action === 'block-done' || action === 'block-done-task';

  // ⚠️ GUARDED HERE AS WELL AS IN blockItemsFor(), the rule the two
  // repeat rows above already follow. The row is only drawn where the
  // server said the task is open and this reader may edit it — but
  // act() is exported, the drawer calls it, and a panel drawn before
  // somebody's board rights changed is still on screen. Without this the
  // block tick lands and paints and only the task write comes back 403:
  // a press that half-succeeded where the drawn menu would never have
  // offered it. Falling back to the plain tick rather than doing nothing,
  // because ticking the hour is the half this reader is always allowed.
  if (action === 'block-done-task' && !state.taskDo) {
    action = 'block-done';
  }

  // ⚠️ WHETHER THE TASK WRITE LANDED, and it starts true because "there
  // was none to make" is not a failure. Everything after the block's own
  // tick hangs off it — see the two branches below, both of which used to
  // run whatever finishTaskBehind() had just met.
  let finished = true;

  close();

  post('/blocks/' + id + '/complete', { done: wanted })
    .then(function (parsed) {
      // ⚠️ PAINTED BEFORE THE OFFER, which is the same argument
      // thenReload() makes for putting the offer before the reload:
      // askAboutLoggingBlock() is a dialog the reader may sit in for
      // a while, and a block that stays un-ticked behind it reads as
      // a press that did nothing.
      paintBlockDone(id, wanted);

      return parsed;
    })
    // ⚠️ THE TASK BEFORE THE MINUTES, and the order is the reader's
    // rather than the code's. Both are about work that is over; the
    // first is the fact the board is waiting for and the second is
    // bookkeeping, so a reader who closes the tab between them has
    // lost the smaller half. It also keeps the dialog last: nothing
    // sits behind askAboutLoggingBlock() waiting to be written.
    //
    // ⚠️ AND THE OUTCOME IS KEPT, not just the answer. It is read twice
    // below and by nothing else, which is why it is a plain variable of
    // this call rather than a fifth key on the response shape.
    .then(function (parsed) {
      return finishTaskBehind(action, parsed).then(function (outcome) {
        finished = outcome.finished;

        return outcome.answer;
      });
    })
    .then(function (parsed) {
      // ⚠️ NOT AFTER A REFUSED TASK WRITE. The reader has just been
      // told the task could not be completed; opening a dialog in the
      // same breath asking how many minutes to file AGAINST that task
      // is the product talking over itself — and the entry endpoint
      // needs comment rights on the same board that just refused
      // editor ones, so the likely end of it is a second failure
      // sentence for one press.
      return finished ? offerToLog(action, parsed) : parsed;
    })
    .then(function () {
      // ⚠️ AND THE VIEW IS STILL ASKED AGAIN WHERE THERE IS ONE
      // TO ASK — refresh(), never redraw(), whose floor is the reload
      // this branch exists to avoid. The chip is already right; what
      // the swap is for is everything ELSE a tick moves that only the
      // server knows about — the front page's "Today" card re-picks
      // which row is next up. A page with no refresher (the planner)
      // has none of those, which is why doing nothing there is a
      // complete answer rather than a degraded one.
      if (win.TasksViewRefresh && win.TasksViewRefresh.refresh) {
        win.TasksViewRefresh.refresh().catch(function () {
          // The write landed and the chip is painted; the rest of
          // the page is one redraw stale, which is not a sentence
          // worth raising about a block the reader can see ticked.
        });

        return;
      }

      // ⚠️ AND THE PLANNER IS THE ONE PAGE WHERE "do nothing" STOPS
      // BEING A COMPLETE ANSWER — but only for the row that finished
      // the TASK. `/plan` loads no view-refresh.js, and it
      // draws the backlog the task was picked out of: leaving the row
      // there, unstruck, beside a block the reader can see ticked is
      // the screen disagreeing with itself about work that is over.
      // paintBlockDone() cannot fix it — the backlog row is a task's,
      // and this file writes nothing to a task's drawing.
      //
      // ⚠️ THE PLAIN TICK STILL RELOADS NOTHING. That is the whole
      // point of this branch not using thenReload(): striking one
      // chip through is not worth the day the reader is building.
      //
      // ⚠️ AND NEITHER DOES A REFUSED ONE, WHICH IS WHAT `finished`
      // IS FOR. finishTaskBehind() resolves either way — it must, or
      // a refusal would be reported as the block's own tick having
      // failed — so without this the reload fired on the failure path
      // too and threw away the `warn()` toast that is the only
      // explanation the reader gets, milliseconds after it was drawn.
      // It also bought nothing: a write the server refused moved no
      // backlog row there is to redraw.
      if (action === 'block-done-task' && finished) {
        win.location.reload();
      }
    })
    .catch(function (error: Refusal) {
      warn(error.message || t('save_failed'));
    });
}

/**
 * Strike a block through, or take the strike off, wherever it is drawn.
 *
 * ⚠️ EVERY DRAWING OF IT, not the chip the menu was opened on. One
 * block is one chip on the planner and one row on the front page's "Today"
 * card, and both carry `data-block-id` for exactly this — the identity
 * rule blockStateOf() states at length. A patch aimed at `current` alone
 * would leave the other saying the opposite.
 *
 * ⚠️ THE CLASS IS THE FACT AND THE TICK IS THE SENTENCE. `is-done`
 * carries the strikethrough and the fade (tasks.css), and blockStateOf()
 * reads it back to decide whether the menu offers "Mark done" or "Mark not
 * done" — so a patch that drew only the tick would leave the row offering
 * the act it had just performed. The tick is what a screen reader gets:
 * a block has nothing else in its markup saying it is finished, which is
 * why it carries an `aria-label` where every other mark on a chip carries
 * a plain `title`. {@see app.partials.calendar-chip-body}.
 *
 * ⚠️ AND IT GOES IMMEDIATELY BEFORE THE TITLE, which is where both
 * partials put it — after the marks that say what KIND of thing this is,
 * before the words that get the ellipsis. Found by the title rather than by
 * counting the marks, because a chip draws two of them and a Today row
 * draws one.
 *
 * @param id The block's own id, never a task's.
 */
function paintBlockDone(id: string, done: boolean): void {
  // Numeric by construction — the server writes `data-block-id` — which
  // is what makes the selector below safe to build: there is no string
  // here to escape. A page that somehow drew a non-numeric one is left
  // alone rather than queried with it.
  const numeric = Math.round(Number(id));

  if (!isFinite(numeric) || numeric <= 0) {
    return;
  }

  const drawn = document.querySelectorAll('[data-block-id="' + numeric + '"]');

  Array.prototype.forEach.call(drawn, function (node: Element) {
    if (!node.classList) {
      return;
    }

    node.classList.toggle('is-done', done);

    const tick = node.querySelector
      ? node.querySelector('.tasks-block-done-icon')
      : null;

    if (!done) {
      if (tick && tick.parentNode) {
        tick.parentNode.removeChild(tick);
      }

      return;
    }

    // Already ticked — an untick and a retick must not leave two.
    if (tick) {
      return;
    }

    // `[data-task-title]` is the chip's title span; a Today row's block
    // title is a plain span and carries none, by the rule that a block
    // wears no attribute the task binders read.
    const title = node.querySelector
      ? node.querySelector('[data-task-title], .tasks-today-row-title')
      : null;

    if (!title || !title.parentNode) {
      return;
    }

    const mark = document.createElement('i');

    mark.className = 'fas fa-check tasks-block-done-icon';
    mark.setAttribute('aria-label', t('time_block_done'));

    title.parentNode.insertBefore(mark, title);
  });
}

/**
 * Ask before a block goes, because nothing brings one back.
 *
 * ⚠️ THE PRODUCT'S OWN DIALOG, the same one every other yes/no here uses —
 * it can say a heading and a line of small print, and it does not block the
 * page while the reader decides. confirm-dialog.js is included by the
 * tasks layout on every page and carries its own degraded path.
 *
 * ⚠️ AND THE SMALL PRINT IS THE HALF THAT MATTERS. A block delete is HARD
 * — there is no bin for this table — but what a reader will actually
 * wonder is whether the TASK goes with it. It does not, and saying so is
 * what stops the row reading as "delete this task".
 *
 * ⚠️ AND ON A SERIES MEMBER IT ANSWERS A SECOND QUESTION — phase A2. The
 * reader has just chosen "Remove this time block" from a panel that also
 * offered "Stop repeating", so what they need confirmed is that they picked
 * the small one: the rest of the series carries on. Said as an extra
 * sentence rather than a different dialog, because it is the same act with
 * the same blast radius — one row — and a second dialog would be a second
 * place to word "the task is untouched".
 *
 * @param [series] Whether this block belongs to one.
 */
function askAboutBlockRemoval(series?: boolean): Promise<boolean> {
  const body = [t('time_block_remove_body')];

  if (series) {
    body.push(t('time_block_recur_remove_one_body'));
  }

  // ⚠️ MISMATCH AGAINST MenuWindow (see the report): `TasksConfirm` is
  // present unconditionally from module scope (slice 1's note on
  // MenuWindow), so this is `!`, not a detect — but its declared
  // `ask()` type admits `body?: string` and `danger?: boolean`, and this
  // call (like askAboutSeriesStop() below) passes an ARRAY body and a
  // `tone` field neither of which that signature has room for.
  return win.TasksConfirm!.ask({
    title: t('time_block_remove_confirm'),
    body: body,
    confirm: t('time_block_remove'),
    tone: 'danger',
    icon: 'fa-trash'
  });
}

/**
 * Ask before a whole series stops, because what it takes is not on screen.
 *
 * ⚠️ THE SENTENCE IS THE WHOLE POINT OF THIS DIALOG. "Stop repeating" reads
 * like switching something off, and what the endpoint actually does is
 * delete the rule AND every occurrence of it still to come — blocks on days
 * this page is not showing, which is precisely the cost a reader cannot see.
 * So the small print says all three halves of it out loud: the ones still to
 * come go, the ones already past stay (they are the record of time that was
 * set aside), and any the reader moved or resized stay too, because moving
 * one detached it and somebody touched it on purpose.
 *
 * ⚠️ AND IT NAMES NEITHER A COUNT NOR A DATE. The server knows how many
 * future occurrences there are and this file does not; asking it would be a
 * second round trip before a confirm, and guessing from the chips on screen
 * would state a number that is wrong by a fortnight.
 *
 */
function askAboutSeriesStop(): Promise<boolean> {
  // See askAboutBlockRemoval() above: same `!`, same MenuWindow mismatch.
  return win.TasksConfirm!.ask({
    title: t('time_block_recur_stop_confirm'),
    body: [
      t('time_block_recur_stop_body'),
      t('time_block_recur_stop_kept')
    ],
    confirm: t('time_block_recur_stop'),
    tone: 'danger',
    icon: 'fa-circle-stop'
  });
}

/**
 * The "Mark done and complete" task write awaiting a retry, or null.
 *
 * ⚠️ planHeld's ARRANGEMENT AND planHeld's REASONING, one endpoint along —
 * one at a time, because the menu closes on the press, and declared above
 * its reader so nobody has to work out that `var` hoists the name and not
 * the value.
 */
let finishHeld: { taskId: number; token: string | null } | null = null;

/**
 * The block complete endpoint's own answer about the row just written —
 * `TimeBlockController::complete()`'s JSON. finishTaskBehind() reads
 * `task_id`; offerToLog() reads `task_id`, `block_date` and `id`;
 * askAboutLoggingBlock() reads `duration_minutes`. Declared once, above
 * finishTaskBehind() — the first of the three to touch it — because the
 * same object flows from there into offerToLog() and on into
 * askAboutLoggingBlock().
 */
interface CompletedBlock {
  task_id?: number | string;
  block_date?: string;
  id?: number | string;
  duration_minutes?: number | string;
}

/**
 * Having ticked a block through "Mark done and complete", finish the task
 * it plans time for.
 *
 * ⚠️ THE SECOND OF THE TWO ACTS THAT LIVE OUTSIDE runBlock(), and for
 * exactly {@see offerToLog}'s reason: it posts to `/items/…`, and
 * that dispatcher is asserted free of the task endpoints
 * (tests/js/tasks-menu.test.mjs). A block's id and a task's are two id
 * spaces, and the guarantee that the block branches cannot reach across is
 * worth more than having both writes in one place.
 *
 * ⚠️ AND THE TASK ID COMES FROM THE SERVER'S OWN ANSWER, never from the
 * chip. `parsed.block.task_id` is what the complete just wrote about — the
 * same source offerToLog() takes its id from, and the same reason: the
 * element carries `data-block-task` for a PEEK, and an id read off the page
 * for a write is an id whatever drew it may since have been wrong about.
 *
 * ⚠️ THREE GATES.
 *
 *  - `action === 'block-done-task'` — the row that asked for it, and only
 *    that row. A plain "Mark done" leads nowhere near this, which is the
 *    whole reason the two are separate actions rather than one action and a
 *    flag.
 *  - `parsed.block` — an older server, or a shape nobody recognises. No
 *    block, nothing to name a task.
 *  - `block.task_id` — a bare block has no task. The row is not drawn for
 *    one, and this is the same fact asked again where it can be trusted.
 *
 *    ⚠️ AND `parsed.changed` IS DELIBERATELY NOT A GATE HERE, where it IS
 *    one for the time entry. That flag exists to stop the same planned hour
 *    being FILED twice, because a time entry is a row and two of them are
 *    two rows. Completing a task is idempotent — a second complete of a
 *    task already done changes nothing — so gating on the transition would
 *    only mean that re-ticking a block whose task somebody had meanwhile
 *    reopened left the task open, which is the reader pressing the row and
 *    it not doing what it says.
 *
 * ⚠️ AND IT NEVER REJECTS, offerToLog()'s bargain for offerToLog()'s
 * reason: the BLOCK's tick has already landed and is already painted, so a
 * refusal here must not travel on and be reported as that write having
 * failed. The failure gets its own sentence, which says which half
 * happened — a reader looking at a struck-through block would otherwise
 * read it as both.
 *
 * ⚠️ WHICH IS WHY IT ANSWERS `finished` AND NOT JUST THE ANSWER. Resolving
 * on a refusal means the caller cannot tell one from a success by the
 * promise alone, and two things after this must know: the log offer, which
 * would otherwise ask for minutes against a task it has just said it could
 * not touch, and the planner's reload, which would otherwise throw the
 * document away — with the toast on it — for a write the server refused.
 * That reload was written believing this function's own note that "on the
 * planner a 403 is exactly the case where the reload does not happen"; it
 * was not, because nothing carried the outcome that far.
 *
 * ⚠️ SAID WITH warn(), NOT outlive(). The sentence is read in the document
 * that raised it: this chain does not reload at all after a refusal, and
 * TasksFlash would hold it until the reader's next page load and print it
 * there about an act long finished.
 *
 * @param parsed The block complete endpoint's own answer.
 * @returns `answer` is that
 *          same answer, untouched, however the task write went. `finished`
 *          is false ONLY when a task write was attempted and refused —
 *          "there was nothing to finish" answers true, so a plain tick goes
 *          on exactly as it always has.
 */
function finishTaskBehind(action: string, parsed: Answer): Promise<{ answer: Answer; finished: boolean }> {
  // Cast because `parsed.block` comes through `Answer`'s index signature
  // as `unknown`; the block complete endpoint is the only source of it.
  const block = (parsed && parsed.block ? parsed.block : null) as CompletedBlock | null;

  // ⚠️ NOTHING TO FINISH IS `finished: true`, NOT FALSE. The caller reads
  // this to decide whether to go on, and a plain "Mark done" must go on
  // exactly as it always has — false is reserved for "the task write was
  // attempted and refused".
  if (action !== 'block-done-task' || !block || !block.task_id) {
    return Promise.resolve({ answer: parsed, finished: true });
  }

  const taskId = Number(block.task_id);

  // ⚠️ HELD ACROSS A FAILURE, SPENT ON AN ANSWER — planTime()'s bargain,
  // and this endpoint needs it more than that one does. The route carries
  // `idempotent` precisely because completing a REPEATING task spawns its
  // successor, so a request that died in transport AFTER the server wrote
  // grows a row nobody added when the reader presses again — and this
  // branch's own failure sentence tells them in so many words that the
  // task write did not land, which is the press that does it.
  //
  // ⚠️ KEYED ON THE TASK, so two presses about one task are one attempt
  // and a different task mints its own.
  if (!finishHeld || finishHeld.taskId !== taskId) {
    finishHeld = { taskId: taskId, token: newAttemptToken() };
  }

  return post(
    '/items/' + taskId + '/complete',
    {},
    // ⚠️ ONLY WHERE THERE IS ONE. `IdempotentWrite` treats a malformed
    // or absent key as no key at all and runs the write — so a page
    // without a minter degrades to exactly the behaviour that shipped.
    finishHeld.token ? { 'X-Idempotency-Key': finishHeld.token } : null
  )
    .then(function () {
      finishHeld = null;

      return { answer: parsed, finished: true };
    })
    .catch(function (error: Refusal) {
      // ⚠️ SPENT ON A REFUSAL TOO, AND HELD ONLY FOR TRANSPORT. The
      // middleware remembers every answer it stored, refusals
      // included — so replaying this key would hand back the same 403
      // even after somebody put the reader's board rights back, and
      // the row would go on refusing for a reason nothing on screen
      // could explain. A rejection carrying no `status` is the one
      // that never reached the server; that is the one worth keeping.
      if (error && error.status !== undefined) {
        finishHeld = null;
      }

      // ⚠️ THE PRODUCT'S OWN SENTENCE FIRST, THE ENDPOINT'S SECOND —
      // and the second half used to be dropped on the floor. The
      // commonest failure here is the one the row is gated to prevent
      // and cannot rule out (the chip was drawn before somebody's
      // board membership changed), but a 404 for a task since binned
      // is the same toast with a different answer to "what now" — and
      // "Could not save" alone says the wrong thing about which half
      // of the press landed.
      warn(withReason(t('time_block_task_complete_failed'), error));

      return { answer: parsed, finished: false };
    });
}

/**
 * A name for ONE attempt at one write, or null where nothing can mint one.
 *
 * ⚠️ THE PRODUCT'S OWN MINTER FIRST. `TaskCreate.newToken()` is what every
 * other idempotent write in Tasks uses, and it is on the two screens that
 * carry a composer — but NOT on Home, which draws block rows with this menu
 * on them and loads no `task-create.js`. A guard alone would therefore have
 * left the one surface with no composer as the one surface with no
 * protection, which is the opposite of what the key is for.
 *
 * ⚠️ AND THE SHAPE IS `IdempotentWrite::KEY_PATTERN`'s: 16–64 of
 * `[A-Za-z0-9_-]`. A UUID with its dashes clears it, and so does the
 * fallback below; a key that does not is treated as no key and the write
 * still runs, which is why this can afford to be simple.
 *
 */
function newAttemptToken(): string | null {
  if (win.TaskCreate && win.TaskCreate.newToken) {
    return win.TaskCreate.newToken();
  }

  if (win.crypto && typeof win.crypto.randomUUID === 'function') {
    return win.crypto.randomUUID();
  }

  return 'menu-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 12);
}

/**
 * Our sentence about which half landed, plus the server's about why.
 *
 * ⚠️ BOTH, NOT EITHER. The product's own line says what the reader is
 * looking at (a block ticked, a task not); the endpoint's says what to do
 * next, and a permission that changed and a task somebody binned want
 * opposite next steps. `error.message` is already the endpoint's `error`
 * field or `save_failed` — see post() — so the fallback is never bare.
 *
 * ⚠️ NOT CALLED `said()`. {@see thenReload} already has a local by that
 * name holding the sentence it will print; a app-level function sharing
 * it would be shadowed there and read as the same thing.
 *
 */
function withReason(ours: string, error?: Refusal): string {
  const theirs = error && error.message ? String(error.message) : '';

  return theirs === '' ? ours : ours + ' ' + theirs;
}

/**
 * Having ticked a block, offer to write down the minutes it planned.
 *
 * The design doc's "Time entry ↔ block": the plan said an hour, the hour
 * is over, and the product already holds the table that records hours. It
 * ASKS, with the figure in an editable box — a block is intent and a time
 * entry is a claim about a named person's day, and turning one into the
 * other silently would put a number nobody typed in front of a funder.
 *
 * ⚠️ FOUR GATES, AND EVERY ONE OF THEM IS A DIFFERENT MISTAKE.
 *
 *  - A TICK — either of the two rows that tick, "Mark done" and "Mark done
 *    and complete". The planned hour was planned and spent whichever row
 *    said so, and finishing the task alongside does not make the minutes
 *    less worth filing; a reader who has the box turned on has already said
 *    they want to be asked. "Mark not done" leads nowhere, and neither does
 *    anything else routed through here later.
 *
 *    ⚠️ AND IT IS ASKED LAST, AFTER the task write. Two dialogs for one
 *    press is a lot, so the order is the reader's: the fact the board is
 *    waiting for lands first, and the bookkeeping is the thing left open
 *    behind it. {@see finishTaskBehind()}, which runs before this.
 *  - `logTimeOffered()` — this reader has turned the box on in
 *    Settings › Focus. `task_time_entries` is what a funder is shown, and
 *    a module that started filing into it on a menu press would change
 *    what that table MEANS without anybody deciding to.
 *  - `parsed.changed` — the SERVER says this call was the null→set
 *    transition. ⚠️ `block.completed_at` IS NOT THAT TEST, and reading it
 *    as one was a real double-log: it says the block IS done, which is
 *    equally true of a block that has been done since Tuesday, so an
 *    untick-and-retick — one menu press each, both entirely reasonable —
 *    filed the same planned hour twice. The transition is a fact only the
 *    row's PREVIOUS state can decide, so the server decides it. See
 *    TimeBlockController::complete().
 *  - `block.task_id` — a bare block has no task to log against, and the
 *    id comes from THIS answer rather than from the chip, which carries
 *    none on purpose.
 *
 * ⚠️ AND IT NEVER REJECTS. The promise it returns feeds thenReload(),
 * whose `.catch` says "Could not save" AND skips the reload — so a failed
 * time entry would report a failure for the complete that had already
 * landed and leave the reader looking at an un-ticked block, pressing
 * again. The log's own failure is said in its own toast; the complete's
 * answer travels on untouched either way.
 *
 * ⚠️ NOT THE PATH A STOPPED RUN TAKES. `/timer/stop` offers the
 * block from the drawer and has REAL minutes to file — the reader
 * answered one question there, about a run they actually worked — so
 * that offer must never arrive here and ask a second. It does not: it
 * posts `/complete` from task-drawer.js, which never enters this file.
 *
 * @param parsed The complete endpoint's own answer.
 * @returns Always the answer, however the offer went.
 */
function offerToLog(action: string, parsed: Answer): Promise<unknown> {
  const block = (parsed && parsed.block ? parsed.block : null) as CompletedBlock | null;

  if (
    (action !== 'block-done' && action !== 'block-done-task')
    || !logTimeOffered()
    // ⚠️ AND THE SERVER'S ANSWER ABOUT THIS TASK, not just the page's
    // about this reader. `logTimeOffered()` is the Settings › Focus box
    // — one fact for the whole screen — and filing minutes writes a
    // time entry AGAINST THE TASK, which a space VIEWER may not do
    // though they may tick their own block. Without this they were
    // asked a question whose only answer is a refusal.
    //
    // ⚠️ ABSENT IS "NO", which is the additive bargain `changed` takes
    // three lines down: a cached client meeting an older server reads
    // undefined, declines to offer, and loses nothing but an offer.
    || !parsed.can_log
    || !block
    // ⚠️ AND AN OLDER SERVER SIMPLY NEVER OFFERS. A cached client
    // meeting a response from before `changed` existed reads it as
    // absent, which is falsy, which is "nothing transitioned" — the
    // safe half of the additive bargain: no offer rather than an
    // offer nobody can vouch for.
    || !parsed.changed
    // ⚠️ AND NOT A SECOND TIME FOR ONE PLANNED HOUR — phase 10, the
    // untick–retick residual. `changed` is true on every null→set, so
    // unticking a block and ticking it again is a fresh transition and
    // used to ask again: two "yes"es and the same planned hour is filed
    // twice. The server now says whether a live time entry already
    // names this block, and that is the fact to gate on rather than the
    // tick's history — a DECLINED offer leaves no entry, so it is still
    // offered, which is the two-decisions case the product defends.
    //
    // ⚠️ ABSENT IS "NOTHING TO SUPPRESS", the same additive bargain
    // `changed` above takes from the other side. A cached client meeting
    // an older server, or a server whose `block_id` column has not
    // landed yet, reads `undefined` here — falsy — and offers, which is
    // the behaviour that shipped and never the silent loss of an offer.
    || parsed.already_logged
    || !block.task_id
    // ⚠️ AND A PAGE WITH NO DIALOG SIMPLY DOES NOT ASK. Read here
    // rather than at load, the rule TasksConfirm and TasksPrompt both
    // state — but read at ALL, unlike the bare call in
    // askAboutBlockRemoval(), because this promise feeds thenReload():
    // a TypeError raised inside the chain would report "Could not
    // save" for a complete that landed and skip the reload with it.
    || !win.TasksPrompt || !win.TasksPrompt.ask
  ) {
    return Promise.resolve(parsed);
  }

  return askAboutLoggingBlock(block, reloadFollows(action))
    .then(function (minutes) {
      if (minutes === null) {
        return parsed;
      }

      return post('/items/' + block.task_id + '/time', {
        minutes: minutes,
        // ⚠️ THE BLOCK'S OWN DAY, not today. A morning ticked off
        // in the evening is still that morning's work, and a
        // yesterday's block ticked late would otherwise land in
        // the wrong week — which is the way a time entry is wrong
        // that matters for a grant.
        entry_date: block.block_date,
        // ⚠️ WHICH PLANNED HOUR THIS CAME OUT OF, and the id comes
        // from the SERVER'S OWN ANSWER to the complete, like
        // `task_id` and `block_date` beside it — never from the
        // chip, which carries no id a task write could reach. It
        // is what gives Stats the planned-against-logged join, and
        // it is optional at the endpoint: an id the server cannot
        // vouch for is stored as none rather than refusing the
        // entry, so a stale block never costs the reader minutes.
        block_id: block.id,
        note: t('time_block_log_note')
      })
        .then(function () {
          return parsed;
        })
        .catch(function (error: Refusal) {
          // Said out loud and swallowed here — see the docblock
          // on why this must not reach thenReload's catch.
          //
          // ⚠️ THROUGH THE FLASH ONLY WHERE A RELOAD FOLLOWS.
          // The commonest failure on this line is the per-space
          // one the product CANNOT answer for on the server render
          // — `/items/{task}/time` needs comment rights on
          // the board, and a reader who may plan against a task
          // they may only VIEW meets a 403 here — so this
          // sentence is the only explanation there is, and losing
          // it is the whole question. A toast raised in a document
          // about to be thrown away is a sentence nobody reads;
          // a sentence stored on a page that then goes on
          // standing is printed on some later load about an act
          // long finished. reloadFollows() is which of the two
          // this press is.
          outlive(
            error.message || t('save_failed'),
            reloadFollows(action)
          );

          return parsed;
        });
    })
    // A dialog that failed to open is not a reason to lose the tick.
    .catch(function () {
      return parsed;
    });
}

/**
 * Say something the reload about to happen must not swallow.
 *
 * ⚠️ leaveSaid()'s ARRANGEMENT, one colour along. `window.location.reload()`
 * throws this document away, so a `TasksFlash.say()` raised beside it is
 * drawn for a few milliseconds and lost; TasksFlash writes the sentence to
 * sessionStorage and the next page prints it. `warn()` is the floor for a
 * page with no flash.js, or storage that refused — a toast nobody may read,
 * which is still better than silence.
 *
 * ⚠️ NOT SHARED WITH leaveSaid(): that one carries a SUCCESS sentence and
 * falls back to `say()`, the primary-toned notification. Same shape,
 * different colour at both ends, and folding them together would mean a
 * status argument whose only job is to pick the fallback.
 *
 * ⚠️ AND IT ONLY OUTLIVES ANYTHING WHERE SOMETHING IS ABOUT TO HAPPEN.
 * sessionStorage is read by the NEXT page load, so a sentence put there on
 * a page that then goes on standing is printed minutes or hours later,
 * about an act long finished, with nothing on screen to attach it to.
 * That is what this became for the block tick when that branch stopped
 * reloading: `block-done` paints and stays, while `block-done-task` reloads
 * the planner — one helper reached by one action that navigates and one
 * that does not. The caller knows which; a toast is the right answer for
 * the one that stays.
 *
 * @param [reloading] Whether the document is about to be thrown
 *        away. FALSE BY DEFAULT, which is the safe half: a toast the reader
 *        may miss beats a sentence stored for a page they may never load.
 */
function outlive(message: string, reloading?: boolean): void {
  if (!reloading) {
    warn(message);

    return;
  }

  // `!` on `.set`: the original calls it with no detect of its own, only
  // of `TasksFlash` itself — `set` is typed optional on MenuWindow because
  // some OTHER reader of it checks first, not because this one does.
  if (!win.TasksFlash || !win.TasksFlash.set!(message, 'danger')) {
    warn(message);
  }
}

/**
 * Whether the press this sentence belongs to ends in a page reload.
 *
 * ⚠️ ONE PLACE TO ASK, because the answer is a fact about runBlock()'s tail
 * rather than about the sentence — and it moved once already without the
 * two `outlive()` calls hearing about it. "Mark done and complete" reloads
 * the planner, because it takes work off a backlog only the server draws;
 * the plain tick deliberately does not, because striking one chip through
 * is not worth the day the reader is building.
 *
 * ⚠️ ASKED ONLY WHERE offerToLog() RUNS AT ALL, which is after a task write
 * that LANDED — so for `block-done-task` the reload really is coming, not
 * merely possible. The refused case never reaches here.
 *
 */
function reloadFollows(action: string): boolean {
  return action === 'block-done-task';
}

/**
 * Ask how many minutes to file, with the block's own length in the box.
 *
 * ⚠️ TasksPrompt, NOT TasksConfirm. The reader has to be able to say a
 * DIFFERENT number: a planned hour that took forty minutes is the common
 * case, and a yes/no would file the plan instead of the work — the exact
 * "believable lie accepted with one press" TaskTimeService::
 * proposedMinutes() refuses at the other end of the same table. The
 * product already owns an input-capable dialog, on every tasks page, with
 * its own `window.prompt` fallback for a page whose UIkit did not bind.
 *
 * ⚠️ AND IT READS THE BOX THE WAY THE DRAWER'S OWN BOX IS READ.
 * `TasksTimeAmount.parse()` is the product's one answer to "what did they
 * type" — `90`, `90m`, `1h30`, `1:30`, `1,5h` — and it is what
 * `#tasks-drawer-time-amount` has always been read with. A bare
 * `Number()` here refused "1h30" silently: the box looked like a minutes
 * field, the reader typed what they type into the OTHER minutes field in
 * this product, and the entry was quietly not filed. The strict parse
 * stays as the floor for a page that did not load time-amount.js —
 * `/plan` is one, today.
 *
 * ⚠️ A REFUSAL IS SAID, NOT SWALLOWED, and it is said through the flash
 * for the reason outlive() gives: the reload is one tick away. The block
 * stays ticked either way — the complete already happened and is not
 * being undone over a typo.
 *
 * ⚠️ AND A POSITIVE WHOLE NUMBER OR NOTHING. Refused HERE rather than
 * posted for the server to refuse, because the reader would meet a 422
 * about a box they can no longer see. The server's own bounds (see
 * TaskTimeService::assertMinutes) still apply to whatever does go.
 *
 * @param block The complete endpoint's own answer about it.
 * @returns Minutes, or null for "no entry" — which
 *          covers both backing out and typing something unreadable.
 */
function askAboutLoggingBlock(block: CompletedBlock, reloading: boolean): Promise<number | null> {
  const planned = Math.round(Number(block.duration_minutes));

  // `TasksPrompt` is checked by offerToLog() before this ever runs.
  return win.TasksPrompt!.ask({
    title: t('time_block_log_confirm'),
    body: t('time_block_log_body'),
    label: t('time_block_log_label'),
    value: isFinite(planned) && planned > 0 ? String(planned) : '',
    confirm: t('time_block_log_go'),
    icon: 'fa-stopwatch'
  }).then(function (typed) {
    // Backing out is not a mistake and says nothing.
    if (typed === null) {
      return null;
    }

    const minutes = minutesTyped(typed);

    if (minutes === null) {
      outlive(t('time_not_understood'), reloading);
    }

    return minutes;
  });
}

/**
 * What the reader typed into the minutes box, as minutes.
 *
 * @returns Null when it is not an amount of time.
 */
function minutesTyped(typed: string): number | null {
  const minutes = win.TasksTimeAmount && win.TasksTimeAmount.parse
    ? win.TasksTimeAmount.parse(typed)
    // ⚠️ THE FLOOR, and `Number()` rather than parseInt(), which reads
    // "30 minutes" as 30 and "3e2" as 3. On a page without
    // time-amount.js what the reader typed either IS a plain count of
    // minutes or is refused and said out loud.
    : Number(typed);

  return typeof minutes === 'number' && isFinite(minutes) && minutes > 0 && minutes % 1 === 0
    ? minutes
    : null;
}

/**
 * Whether this screen may ask the log question at all.
 *
 * ⚠️ THE READER'S OWN TICK, SERVER-RENDERED ONCE. `data-menu-log-time` is
 * drawn by the two screens that draw blocks, from
 * FocusTimerPreferences::forAdmin()'s `log_time` — the same box
 * `data-focus-log` carries to focus-timer.js. Asked of the DOCUMENT, like
 * offers(), and for the same reason: the chip may sit anywhere on the
 * page and the fact is the page's.
 *
 * ⚠️ AND IT IS NOT A `data-menu-offers` TOKEN. That attribute states what
 * the SCREEN has no control of its own for, which is true for every
 * reader of it; this is true for one reader. See the note on the
 * attribute in app.partials.calendar.
 *
 */
function logTimeOffered(): boolean {
  return !!document.querySelector('[data-menu-log-time]');
}

/**
 * Run one of this menu's acts on a task, from a surface that is not this
 * menu.
 *
 * ⚠️ NO PANEL AND NO ROW. Submenu rows are refused rather than half-opened:
 * a flyout has to open BESIDE something, and a caller with no menu on
 * screen has nothing to open it beside. The drawer filters those rows out
 * of what it draws for exactly that reason — it offers "Convert to" as a
 * list of its own — so this is a guard against the next caller, not against
 * that one.
 *
 * @param state The task to act on.
 */
function act(action: string, state: TaskState): void {
  if (submenuFor(action)) {
    return;
  }

  run(action, null, state);
}

/**
 * Put a link on the clipboard, and say so.
 *
 * ⚠️ The failure path SHOWS the link rather than swallowing it. The
 * clipboard API needs a secure context and a user gesture, and both are
 * ways this can refuse on somebody's machine and not on ours — a silent
 * "copied" that copied nothing is worse than a prompt.
 *
 * ⚠️ `title` IS OPTIONAL AND ONLY NAMES THE FALLBACK DIALOG. The drawer's
 * comment menu copies a link to one REMARK rather than to a task, and a
 * prompt headed "Copy task link" over a comment address is the kind of
 * small lie that makes somebody check whether they copied the right thing.
 */
function copyLink(url: string, title?: string): void {
  close();

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(function () {
      say(t('link_copied'));
    }).catch(function () {
      handOver(url, title);
    });

    return;
  }

  handOver(url, title);
}

/**
 * Put the link on screen, selected, when the clipboard would not take it.
 *
 * ⚠️ READ AT CLICK TIME, NOT AT LOAD. THIS USED TO SAY "prompt-dialog.js is
 * included by the layout, which puts it BELOW this file" — that file is
 * deleted, phase 8 part 2b round 4a, 2026-09-17, and the script-order race
 * it named is gone with it. What holds the argument up now: `promptStore.ts`
 * publishes `window.TasksPrompt` at MODULE SCOPE, the instant it is
 * imported — not from a React effect, see that file's own docblock — and
 * `web/chrome/Shell.tsx` imports it (via `PromptDialogHost.tsx`) while
 * mounting the shell for every Inertia page, before a reader can have
 * clicked anything this menu draws. Reading `win.TasksPrompt` here rather
 * than caching it at this module's own load time still costs nothing and
 * keeps the guard that matters: a page with no shell at all — a guest
 * screen, `resources/js/pages/inertia-auth.tsx` — has no `window.TasksPrompt`
 * either, and this falls back rather than throwing. The fallback is the
 * browser prompt this used to be outright: it is the one place a
 * `window.prompt` is still better than nothing, because losing it loses
 * the link.
 */
function handOver(url: string, title?: string): void {
  const heading = title || t('copy_task_link');

  if (win.TasksPrompt) {
    win.TasksPrompt.ask({
      title: heading,
      body: t('copy_task_link_body'),
      label: t('prompt_link'),
      value: url,
      readonly: true,
      confirm: t('prompt_copy'),
      icon: 'fa-copy'
    });

    return;
  }

  win.prompt(heading, url);
}

/**
 * The block chip a ⋯ on the agenda belongs to.
 *
 * ⚠️ THE NEAREST ANCESTOR THAT HOLDS IT, exactly as menuTargetOf() walks
 * for a task and for the same reason: the button is drawn on the BLOCK
 * wrapper, which wraps the chip carrying the identity, so it has nothing
 * above it to climb to — and `document.querySelector` would be wrong the
 * first time one block is drawn twice on a page.
 *
 * ⚠️ THE ID GOES THROUGH Number(), because it goes into a selector. An
 * attribute is markup this file did not write.
 */
function blockNamed(button: Element, named: string): Element | null {
  const id = Number(named);

  if (!id || !isFinite(id)) {
    return null;
  }

  const selector = '[data-block-id="' + id + '"]';

  for (let node = button.parentElement; node; node = node.parentElement) {
    const found = node.querySelector(selector);

    if (found) {
      return found;
    }
  }

  return null;
}

/**
 * The task a ⋯ belongs to.
 *
 * ⚠️ USUALLY THE ONE IT IS INSIDE, and on two views it cannot be. The
 * timeline draws a task as a sticky NAME in column one and a bar somewhere
 * off to the right, siblings of the grid rather than of each other — and
 * only the bar carries `data-task-id`, deliberately, because half a task is
 * no use to the drawer or to this menu. The agenda draws a block that WRAPS
 * the chip carrying the id, so a button beside that chip has no menu target
 * above it either. Both are places where the button has to be drawn away
 * from the id, and `data-row-menu-for` is how it says which task it means.
 *
 * ⚠️ THE NEAREST ANCESTOR THAT HOLDS IT WINS, and the walk is why this is a
 * loop rather than one `querySelector`. How far up the pair meets differs by
 * view: on the agenda the block is the button's own parent and the chip is
 * inside it, while on the timeline the button is inside the NAME and the bar
 * is a sibling of that name two levels up, in the grid. Measured with the
 * parent alone: the agenda opened and the timeline did nothing at all.
 *
 * ⚠️ AND IT IS NOT `document.querySelector`, which would work today and be
 * wrong the first time a task is drawn twice on one page — the nearest
 * ancestor holding a match is the one this button belongs to.
 *
 * ⚠️ THE ID IS PUT THROUGH Number(), because it goes into a selector. An
 * attribute is markup this file did not write.
 */
function menuTargetOf(button: Element): Element | null {
  const named = button.getAttribute('data-row-menu-for');

  if (!named) {
    return button.closest(MENU_TARGETS);
  }

  const id = Number(named);

  if (!id || !isFinite(id)) {
    return null;
  }

  const selector = '[data-task-id="' + id + '"]';

  for (let node = button.parentElement; node; node = node.parentElement) {
    const found = node.querySelector(selector);

    if (found) {
      return found;
    }
  }

  return null;
}

/**
 * Whether a right-click belongs to the page rather than to this menu.
 *
 * ⚠️ ONE RULE, THREE BRANCHES. A block, a planner backlog row and a task
 * all ask it, and they used to answer it in three different ways — the task
 * branch with the `data-menu-through` exception, the planner branch with a
 * bare copy of the selector, and the BLOCK branch not at all, which is how
 * a block drawn as an `<a>` on Home came to have the browser's link menu
 * swallowed. Extracted so the three cannot drift again.
 *
 * ⚠️ STANDING DOWN NO LONGER MEANS THE BROWSER'S MENU APPEARS everywhere:
 * app-context-menu.js suppresses that on every `body.app-chrome` page,
 * because a menu offering Reload and View Source is about the page and not
 * about the work. What it keeps is exactly this list — inputs, textareas,
 * selects and links — where "paste", spellcheck and Open in New Tab are
 * what the reader wants, so the two files agree by construction and a
 * card's inline input still gets a real menu.
 *
 * ⚠️ EXCEPT A LINK THAT IS THE TASK ITSELF, and the exception is what makes
 * a whole row right-clickable rather than only its ⋯. The search modal
 * draws each result as an anchor, and Home's "Today" rows draw a link that
 * takes the whole row — so on both the rule above swallowed every
 * right-click and left the button as the one way in, which is the opposite
 * of what that button is for: it exists so the gesture is DISCOVERABLE, not
 * so it is the only gesture.
 *
 * ⚠️ AND THE OPT-OUT IS THE LINK'S OWN, never a blanket exemption for
 * anchors inside a task. `.tasks-source-link` is an <a> on the board's
 * cards and the list's rows pointing at somebody else's application, and
 * there "Open in New Tab" is exactly what the reader means. It used to keep
 * the BROWSER'S menu for it; the browser's menu is taken everywhere now, so
 * standing down here hands the press to context-menu.js, whose panel offers
 * that row and "Open in new window" beside it. What this function decides is
 * unchanged — which of the two panels answers, never whether one does.
 * `data-menu-through` is a link saying "I go where this
 * menu goes", which is only true of a link to the task the menu is about;
 * the product's own menu then offers Open in new tab, Open in new window and
 * Copy task link, a superset of what was given up. Every row whose title
 * points at its own task carries it — the search modal's results, Home's
 * event rows, Home's "Today" rows and the planner's backlog — because a
 * reader aiming at a row aims at its NAME, and a title that alone had no
 * menu leaves the ⋯ as the only way in.
 *
 * ⚠️ AND MIDDLE-CLICK AND CTRL-CLICK ARE UNTOUCHED BY ANY OF IT. This
 * handler answers `contextmenu` and nothing else, so every link that opts
 * in still opens in a tab exactly as it did.
 *
 * ⚠️ AND IT HAS TO BE INSIDE THE TARGET. An attribute on a link somewhere
 * else on the page is not this row's business.
 *
 * @param within The element the press resolved to — a task, a
 *   block or a backlog row.
 */
function standsDownFor(event: Event, within: Element): boolean {
  // `event.target` is `EventTarget` in lib.dom; PressedNode narrows it to
  // the member this feature-detects (`closest`) before calling it.
  const source = event.target as PressedNode;
  const passive = source.closest
    ? source.closest('input, textarea, select, a')
    : null;

  if (!passive) {
    return false;
  }

  return !(passive.hasAttribute('data-menu-through') && within.contains(passive));
}

/**
 * A long press in flight: the row it landed on, where it started (to
 * measure drift against LONG_PRESS_SLOP), and the timer that opens the
 * menu if the press is not cancelled first.
 */
interface Press {
  target: Element;
  x: number;
  y: number;
  timer: number;
}

// A long press IS the right-click of a touch screen. Wired on pointer
// events rather than touch ones so a pen behaves the same way.
let press: Press | null = null;

/**
 * Give up on a press that turned into something else.
 */
function cancelPress(): void {
  if (press) {
    win.clearTimeout(press.timer);
    press = null;
  }
}

/**
 * Whether a keystroke is somebody typing rather than reaching for a key.
 *
 * ⚠️ shortcuts.js OWNS THIS QUESTION — one set of guards for the product,
 * and its file says why — and the tasks layout loads it on every page this
 * menu is on, so its answer is the one used. What follows is not a second
 * opinion: it is what stops a `d` typed into the parent picker's filter
 * from duplicating the task on a page that somehow has one file and not the
 * other.
 */
function isTyping(target: unknown): boolean {
  if (win.TasksShortcuts && win.TasksShortcuts.isTyping) {
    return win.TasksShortcuts.isTyping(target);
  }

  // `target` arrives as `unknown` — every caller passes an event target or
  // `document.activeElement` — and PressedNode narrows it to the members
  // read below.
  const node = target as PressedNode;
  const tag = node && node.tagName ? String(node.tagName).toLowerCase() : '';

  return tag === 'input' || tag === 'textarea' || tag === 'select'
    || !!(node && node.isContentEditable);
}

/**
 * Whether something belongs to the menu, either panel of it.
 */
function ours(node: unknown): boolean {
  // Every caller passes a real DOM node — an event target or an element —
  // never any other `unknown` value; `Node.contains()` needs the cast to
  // line the type up.
  const candidate = node as Node | null;

  return !!candidate && !!((panel && panel.contains(candidate)) || (sub && sub.contains(candidate)));
}

/**
 * Bind the document. Everything the old IIFE ran after its
 * `if (!document.body) { return; }` guard, which the foot of this file
 * re-creates around this call.
 */
function wire(): void {
  // ⚠️ A BUTTON, BECAUSE THE OTHER TWO WAYS IN ARE GESTURES NOBODY IS TOLD
  // ABOUT. Right-click and long-press both open this menu and both are
  // invisible: a reader who has never tried either does not know the menu
  // exists, and on a phone the long press competes with a scroll. The ⋯ is
  // the same menu at the same point, discoverable.
  //
  // ⚠️ IT OPENS FROM THE BUTTON'S OWN CORNER rather than from the pointer, so
  // the menu lands in the same place whether it was tapped, clicked or
  // reached with a keyboard — a menu that appears wherever the finger happened
  // to be is one that covers the row it belongs to.
  document.addEventListener('click', function (event: MouseEvent): void {
    // Cast for the reason PressedNode exists: `EventTarget` in `lib.dom` has
    // no `closest`, and the original feature-detects it on `event.target`.
    const pressed = event.target as PressedNode | null;
    const button = pressed && pressed.closest ? pressed.closest('[data-row-menu]') : null;

    if (!button) {
      return;
    }

    // ⚠️ THE SAME FORK THE RIGHT-CLICK MAKES, and it has to be here too:
    // the ⋯ on a block is the ONLY visible way into its menu — a block has
    // no drawer to reach the same acts from. It names its block in
    // `data-row-menu-block` rather than in `data-row-menu-for`, because
    // menuTargetOf() resolves that one to a `[data-task-id]` and would
    // answer null.
    const named = button.getAttribute('data-row-menu-block');

    if (named) {
      const block = blockNamed(button, named);

      if (!block) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const blockBox = button.getBoundingClientRect();

      openBlockMenu(block, { x: blockBox.left, y: blockBox.bottom + 4 });

      return;
    }

    // ⚠️ AND THE THIRD FORK, WHICH NEEDS NO ATTRIBUTE OF ITS OWN. A
    // backlog row's ⋯ is drawn INSIDE the row that carries the identity —
    // unlike a block's, which stands beside its chip — so `closest()`
    // reaches it and there is nothing for the button to name. The row is
    // asked about before the task set for BLOCK_TARGETS' reason: a
    // `[data-plan-task]` has no `data-task-id` and would fall out of
    // MENU_TARGETS on its own, but asking positively keeps the rule
    // legible the day somebody widens that selector.
    const planRow = button.closest(PLAN_TARGETS);

    if (planRow) {
      event.preventDefault();
      event.stopPropagation();

      const planBox = button.getBoundingClientRect();

      openPlanMenu(planRow, { x: planBox.left, y: planBox.bottom + 4 });

      return;
    }

    // ⚠️ AND THE FOURTH, on the backlog row's terms: the ⋯ is drawn INSIDE
    // the row that carries the identity, so `closest()` reaches it and the
    // button names nothing. Asked before the task set because a file row
    // has no `data-task-id` — it would fall out of MENU_TARGETS on its own,
    // and asking positively keeps the routing legible.
    const fileRow = button.closest(FILE_TARGETS);

    if (fileRow) {
      event.preventDefault();
      event.stopPropagation();

      const fileBox = button.getBoundingClientRect();

      openFileMenu(fileRow, { x: fileBox.left, y: fileBox.bottom + 4 });

      return;
    }

    // ⚠️ AND THE FIFTH, on the backlog row's terms: the ⋯ is drawn INSIDE
    // the chip that carries the identity, so `closest()` reaches it and the
    // button names nothing. Asked before the task set because a meeting has
    // no `data-task-id` — it would fall out of MENU_TARGETS on its own, and
    // asking positively keeps the routing legible.
    const meeting = button.closest(EVENT_TARGETS);

    if (meeting) {
      event.preventDefault();
      event.stopPropagation();

      const meetingBox = button.getBoundingClientRect();

      openEventMenu(meeting, { x: meetingBox.left, y: meetingBox.bottom + 4 });

      return;
    }

    const target = menuTargetOf(button);

    if (!target || !target.hasAttribute('data-task-id')) {
      return;
    }

    // The row underneath opens the drawer on click, and the ⋯ is inside it.
    event.preventDefault();
    event.stopPropagation();

    const box = button.getBoundingClientRect();

    openMenu(target, { x: box.left, y: box.bottom + 4 });
  });

  document.addEventListener('contextmenu', function (event) {
    // `event.target` is `EventTarget` in lib.dom; PressedNode narrows it to
    // the members this handler feature-detects (`closest`, `hasAttribute`)
    // before calling them.
    const source = event.target as PressedNode;

    if (!source.closest) {
      return;
    }

    // ⚠️ IDENTITY FIRST, AND THE BLOCK IS ASKED ABOUT BEFORE THE TASK. A
    // block would fall out of MENU_TARGETS on its own — that selector
    // demands `data-task-id`, which a block deliberately has not got — but
    // asking positively is what keeps the rule legible the day somebody
    // widens the task selector.
    const block = source.closest(BLOCK_TARGETS);

    if (block) {
      // ⚠️ THE SAME PASSIVE-ELEMENT RULE THE TASK BRANCH KEEPS, and it was
      // missing here. On the agenda it changes nothing — a block chip is a
      // span by construction, because an anchor would take the pointerdown
      // the drag needs — but a block drawn as a Home "Today" ROW is an
      // `<a>` wherever its task is still visible, and this branch was
      // calling preventDefault over it: the browser's link menu was
      // swallowed on the one row kind that had made no promise about it.
      // One rule, three branches. {@see standsDownFor}.
      if (standsDownFor(event, block)) {
        return;
      }

      event.preventDefault();
      openBlockMenu(block, { x: event.clientX, y: event.clientY });

      return;
    }

    // ⚠️ AND THE PLANNER'S BACKLOG ROW, ASKED ABOUT ON THE SAME TERMS. It
    // is out of MENU_TARGETS for the reason PLAN_TARGETS gives — it carries
    // `data-plan-task` and never `data-task-id` — so it would fall out of
    // that selector on its own; asking positively keeps the routing
    // legible.
    const planRow = source.closest(PLAN_TARGETS);

    if (planRow) {
      // ⚠️ THE SAME RULE THE OTHER TWO BRANCHES RUN, and the row's title
      // carries `data-menu-through` so it passes — a reader aiming at a
      // backlog row aims at its NAME, and a title that alone had no menu
      // would leave the ⋯ as the only way in. {@see standsDownFor}.
      if (standsDownFor(event, planRow)) {
        return;
      }

      event.preventDefault();
      openPlanMenu(planRow, { x: event.clientX, y: event.clientY });

      return;
    }

    // ⚠️ AND THE FOURTH, ASKED ABOUT ON THE SAME TERMS.
    const fileRow = source.closest(FILE_TARGETS);

    if (fileRow) {
      // ⚠️ AND ITS LINK *IS* OFFERED `data-menu-through`, unlike the
      // backlog row's title. Here the link IS the row — the whole of what
      // a file row draws is one anchor — so leaving the browser's menu on
      // it costs this product's menu entirely, which is the Today row's
      // situation rather than the planner's. {@see standsDownFor}.
      if (standsDownFor(event, fileRow)) {
        return;
      }

      event.preventDefault();
      openFileMenu(fileRow, { x: event.clientX, y: event.clientY });

      return;
    }

    // ⚠️ AND THE FIFTH, ASKED ABOUT ON THE SAME TERMS. A meeting carries
    // `data-event-id` and never `data-task-id`, so it would fall out of
    // MENU_TARGETS on its own — asking positively keeps the routing legible
    // the day somebody widens that selector.
    const meeting = source.closest(EVENT_TARGETS);

    if (meeting) {
      // ⚠️ THE SAME PASSIVE-ELEMENT RULE THE OTHER BRANCHES KEEP. A chip
      // is a span by construction now — it stopped being an `<a>` when
      // the details moved into this product — so on the grid this changes
      // nothing; it is here because the rule is one rule, and because the
      // ⋯ inside the chip is a button that owns its own press.
      if (standsDownFor(event, meeting)) {
        return;
      }

      event.preventDefault();
      openEventMenu(meeting, { x: event.clientX, y: event.clientY });

      return;
    }

    const target = source.closest(MENU_TARGETS);

    if (target && target.hasAttribute('data-task-id')) {
      if (standsDownFor(event, target)) {
        return;
      }

      event.preventDefault();
      openMenu(target, { x: event.clientX, y: event.clientY });

      return;
    }

    // ⚠️ THE FIFTH, AND IT IS ASKED LAST FOR THE ONE REASON THE OTHER FOUR
    // ARE ASKED FIRST: a card is INSIDE a column, so a column asked about
    // earlier would answer for every right-click on the board and the task
    // menu would never open at all. This is the empty stretch below the
    // cards — where a reader points when they mean "at the end".
    //
    // ⚠️ AND ONLY ON A SCREEN THAT DECLARED `place`. That token is the
    // board saying its columns are an order somebody can write (see
    // app.partials.board); a board drawn under a sort or a grouping says
    // nothing, and there this branch must leave the press alone rather than
    // offer a slot the next page load would undo.
    const column = offers('place') ? source.closest('.tasks-column') : null;

    if (!column || standsDownFor(event, column)) {
      return;
    }

    event.preventDefault();
    openColumnMenu(column, { x: event.clientX, y: event.clientY });
  });

  document.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'mouse') {
      return;
    }

    // `event.target` is `EventTarget` in lib.dom; PressedNode narrows it to
    // the members this handler feature-detects (`closest`, `hasAttribute`)
    // before calling them.
    const source = event.target as PressedNode;
    const target = source.closest ? source.closest(MENU_TARGETS) : null;

    if (!target || !target.hasAttribute('data-task-id')) {
      return;
    }

    // ⚠️ NOT ON A GRIP, and this is the whole reason HANDLES exists. A grip
    // means "drag me" and nothing else — so a finger resting on one is a
    // drag that has not moved yet, never a request for a menu. Without this
    // a press held still for half a second opened the menu ON TOP of a drag
    // that resources/js/web/drag/engine.ts had already started, and the drift cancel below does not
    // save it: a drag begins at 6px and the press is only given up at 10,
    // so anyone who nudged a row and paused got a menu instead.
    //
    // ⚠️ THE LONG PRESS ONLY. Right-click on a grip still opens the menu,
    // because a mouse has both and neither is in the other's way — and
    // because a mouse never needed the grip to drag in the first place
    // (resources/js/web/drag/helpers.ts, mayStart).
    //
    // This is coupled to resources/js/web/drag/engine.ts's `handleSelector` by class name rather
    // than by asking it, because the two files never meet: what is listed
    // here is every value that option is given anywhere in the product.
    if (source.closest && source.closest(HANDLES)) {
      return;
    }

    press = {
      target: target,
      x: event.clientX,
      y: event.clientY,
      timer: win.setTimeout(function () {
        press = null;
        openMenu(target, { x: event.clientX, y: event.clientY });
      }, LONG_PRESS_MS)
    };
  });

  document.addEventListener('pointermove', function (event) {
    if (!press) {
      return;
    }

    // A finger that has travelled is scrolling, not pressing.
    if (Math.abs(event.clientX - press.x) > LONG_PRESS_SLOP
      || Math.abs(event.clientY - press.y) > LONG_PRESS_SLOP) {
      cancelPress();
    }
  });

  document.addEventListener('pointerup', cancelPress);
  document.addEventListener('pointercancel', cancelPress);

  // A scroll ends a press — resources/js/web/drag/engine.ts owns the gesture from there — and closes
  // an open menu, which was pointing at a task that has since moved. Not a
  // scroll INSIDE the menu: the parent picker's own list scrolls.
  document.addEventListener('scroll', function (event) {
    cancelPress();

    if (panel && !ours(event.target)) {
      close();
    }
  }, true);

  document.addEventListener('click', function (event) {
    if (!panel) {
      return;
    }

    // `event.target` is `EventTarget` in lib.dom; PressedNode narrows it to
    // the members this handler feature-detects (`closest`) before calling
    // them.
    const source = event.target as PressedNode;
    const item = source.closest ? source.closest('[data-menu-action]') : null;

    if (item && ours(item)) {
      event.preventDefault();
      event.stopPropagation();
      // cast: `ours(item)` has just confirmed this is a row of one of this
      // menu's own panels, and row() sets `data-menu-action` on every one.
      run(item.getAttribute('data-menu-action') as string, item);

      return;
    }

    // A click anywhere else closes it — including on another task, which
    // then opens its own menu on the next right-click rather than acting on
    // the one that was open.
    if (!ours(event.target)) {
      close();
    }
  }, true);

  /**
   * Escape, and it never reaches anything else.
   *
   * ⚠️ THE CAPTURE PHASE, AND THE EVENT IS STOPPED DEAD. This menu opens over
   * things that close on Escape themselves — the drawer, and the search modal
   * now that its rows are menu targets — and every one of those listens on
   * `document` too. Two listeners on the same node run in the order they were
   * registered, and UIkit registers its modal's on SHOW, which is always
   * after this file loaded: bubbling, one press closed the menu AND the
   * dialog underneath it, which is two layers for one key.
   *
   * ⚠️ WHICH IS ALSO WHY THE HANDLING IS HERE RATHER THAN IN THE BUBBLE
   * LISTENER BELOW. `stopPropagation()` from the capture phase on `document`
   * ends the event before the target phase, so our own bubble handler would
   * never see the key either — one place, not two.
   *
   * ⚠️ AND ONLY EVER WHILE THE MENU IS OPEN. With no panel this returns
   * before it touches the event, so Escape closes the drawer, the modal and
   * everything else exactly as it always did.
   */
  document.addEventListener('keydown', function (event) {
    if (!panel || event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    // One layer at a time: Escape out of the flyout lands back on the row
    // that opened it, not on the page.
    if (sub) {
      closeSub(true);
    } else {
      close();
    }
  }, true);

  document.addEventListener('keydown', function (event) {
    if (!panel) {
      return;
    }

    // ⚠️ THE FLYOUT WHEN THERE IS ONE. Every key below acts on the panel
    // the reader is looking at, and while a submenu is open that is the
    // submenu — arrows walk its rows, and its rows are the ones a shortcut
    // may reach.
    const active = sub || panel;

    // Escape is not here: it is answered in the capture phase below, so
    // that nothing else on the page sees the key.

    // The parent picker's filter is a text field, and a task called "Delete
    // the old imports" has to be typeable in it.
    if (!isTyping(event.target)) {
      // `event.target` is `EventTarget` in lib.dom; PressedNode narrows it
      // to the member this feature-detects (`closest`) before calling it.
      const source = event.target as PressedNode;
      const opener = source.closest
        ? source.closest('[data-menu-submenu]')
        : null;

      // ArrowRight opens what the chevron points at; ArrowLeft is the way
      // back out of it. The pair every desktop menu answers to.
      if (event.key === 'ArrowRight' && opener && panel.contains(opener)) {
        event.preventDefault();
        openSub(opener, true);

        return;
      }

      if (event.key === 'ArrowLeft' && sub) {
        event.preventDefault();
        closeSub(true);

        return;
      }

      // The priority rows answer to 1-4 — see SHORTCUTS. Safe for the
      // same reason the letters are: a token only ever reaches a row THIS
      // menu drew, so a digit typed with no priority flyout open matches
      // nothing.
      const token = tokenForEvent(event, { digits: true });

      if (token) {
        const hit = active.querySelector<HTMLElement>('[data-menu-key="' + token + '"]');

        if (hit && !hit.hidden) {
          // ⚠️ PREVENTED, NOT JUST HANDLED. Space scrolls the page
          // and, on a focused button, fires a click of its own — so
          // Space on "Duplicate task" would duplicate AND complete
          // without this.
          event.preventDefault();
          // cast: `hit` came from a `[data-menu-key="…"]` query inside this
          // menu's own panel, and row() sets both attributes together.
          run(hit.getAttribute('data-menu-action') as string, hit);

          return;
        }
      }
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }

    // NodeListOf<HTMLElement> is array-like at runtime (`length` plus
    // indexed access) but is not an `Array`; the cast is what lets
    // `Array.prototype.filter.call` read it exactly like one.
    const items = Array.prototype.filter.call(
      active.querySelectorAll<HTMLElement>('.tasks-menu-item') as unknown as HTMLElement[],
      function (button: HTMLElement) { return !button.hidden; }
    );

    if (items.length === 0) {
      return;
    }

    event.preventDefault();

    // `document.activeElement` is `Element | null`; `indexOf` needs the
    // same element type as `items`, and passing null (nothing focused, or
    // focus is on something outside this list) still yields -1 exactly as
    // it does at runtime.
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'ArrowDown' ? at + 1 : at - 1;

    // Wraps, because a menu that stops at its ends makes the reader look at
    // it to find out why the key did nothing.
    items[(next + items.length) % items.length].focus();
  });

  // A resize or a scroll moves the thing the menu was opened ON, so the menu
  // is no longer pointing at anything.
  win.addEventListener('resize', close);
}


// ⚠️ ONCE PER DOCUMENT, AND THE GUARD IS NOT DEFENSIVE PADDING. This file
// is loaded by the tasks LAYOUT now — the search modal is in the layout and
// its rows are menu targets, so every page in the product needs the menu
// whether or not it draws a task of its own — and five views still load it
// themselves, in the order their own comments state. Everything in wire()
// binds to `document`: a second run would open two panels per right-click and
// post every write twice.
//
// ⚠️ IT USED TO BE A `return` AT THE TOP OF THE IIFE AND IS NOW A GATE AT THE
// FOOT, and the difference is worth stating because it is the one place the
// module and the script are not the same program. The old guard skipped the
// WHOLE body, so a second evaluation declared nothing; this one skips the
// publish and the wiring, which is everything a second evaluation could be
// observed doing. The declarations above it run either way, and they are all
// pure — a table, a selector list, and function declarations nothing has yet
// called. The reader who finds two copies of this module on one document is
// still answered the same way: the first one's object is the one on the
// window, and only one set of listeners exists.
//
// ⚠️ GUARDED FOR `typeof window === 'undefined'`, as `web/linkTitle.ts` and
// `web/chrome/flashStore.ts` are — `web/quickAdd/box.ts` was too, until round
// 4b-ii (2026-09-18) deleted it; `web/chrome/quickAddStore.ts`'s
// `publishQuickAdd()` carries the same guard now: no app screen is
// server-rendered today, and the guard is what stops that becoming a crash the
// day `resources/js/ssr.tsx`'s glob widens.
//
// ⚠️ AND THE PUBLISH COMES BEFORE THE WIRING, which is the order the script
// had and which `tests/js/tasks-menu.test.mjs` depends on: it evaluates this
// module against a document whose `body` is null, and takes the pure half off
// the window that the DOM half never got to.
if (typeof window !== 'undefined' && !win.TasksMenu) {
  win.TasksMenu = published;

  if (document.body) {
    wire();
  }
}
