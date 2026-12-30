/**
 * The `window.Tasks*` seams a React screen is allowed to reach for.
 *
 * ⚠️ READ, NEVER WRITE. A global written from a React effect fires on mount, on
 * Strict Mode's double mount, and again on every Inertia visit that remounts the
 * tree — and the vanilla module that reads it was written for a document that
 * loads once. Reading one is how a React screen keeps the product's own
 * confirmation dialog and its own flash instead of growing a second of each.
 * See dev-docs/2026-09-05-pijuapp-react-frontend.md §5.
 *
 * ⚠️ AND BOTH OF THESE COME FROM THE LAYOUT, NOT FROM THE PAGE.
 * `app.partials.confirm-dialog` is included by `app/layouts/admin.blade.php` on
 * every page in the product and `flash.js` rides in `app-layouts-admin-6.js`, so
 * they are there for an Inertia screen exactly as they are for a Blade one.
 * Phase 3 moved the CHROME (plan §20) and deliberately left this machinery
 * where it is — body-level, id-anchored, pushed by the layout on every page;
 * both become components when the modules that use them cross, and this file
 * goes then.
 */

import { openPlanWithAi, closePlanWithAi } from './app/plan/openStore';
import { closeTaskPanel, openTaskPanel } from './app/task/taskPanelStore';
import { askConfirm } from './chrome/confirmStore';
import {
  dismissFlash as dismissFlashRecord,
  queueFlashForNextLoad,
  setFlashActionBusy as setFlashActionBusyRecord,
  showFlash,
  type FlashAction,
  type FlashOptions,
} from './chrome/flashStore';
import { loadDrawer } from './drawer';
import { t } from './t';

export interface ConfirmRequest {
  title: string;
  body?: string;
  /** The sentence under the question that says what the act takes with it. */
  costs?: string[];
  confirm?: string;
  cancel?: string;
  /** A Font Awesome name for the agreeing button — `fa-trash` and its kind. */
  icon?: string;
  danger?: boolean;
  /** A second way to say yes — `ConfirmDialogOptions.other`. `onCancel` fires for it too. */
  other?: { label: string; onPress: () => void };
  onConfirm: () => void;
  /**
   * The way back, for a caller that changed something before it asked.
   *
   * ⚠️ IT FIRES WHENEVER THE ACT DID NOT HAPPEN, WHICH IS WIDER THAN "THE
   * READER SAID NO". `askConfirm` (`chrome/confirmStore.ts:63-65`) answers a
   * SECOND question `false` without ever drawing one, because a dialog is
   * already open — and from a caller's side that is the same fact: nothing
   * was agreed to, so anything staged for the agreement has to come back.
   * `onConfirm` has always treated the two cases alike; this is the other
   * half of that rule rather than a new one.
   */
  onCancel?: () => void;
}

/**
 * The options the confirm dialog actually reads, and the answer it gives back.
 *
 * ⚠️ IT RESOLVES A PROMISE. IT TAKES NO CALLBACK. Writing this interface from
 * the call site rather than from the module is what broke every destructive act
 * on this screen — see `confirmThen`.
 *
 * ⚠️ AND IT NAMED THE WRONG MODULE UNTIL THE ROW MENU WAS PORTED.
 * `confirm-dialog.js` was deleted at `226430e4`; the dialog is
 * `web/chrome/confirmStore.ts` and has been since Phase 8, which is why
 * `TasksConfirm` is present from the instant that module is imported rather
 * than from a `@vite`'d script. `body` is `string | string[]` there
 * (`confirmStore.ts:32-43`, "Joined into one paragraph with `' '`"), and this
 * interface said `string` alone — narrower than the module it claims to be
 * typed off, which is the one mistake this file's oldest rule is about. Nothing
 * in TypeScript had passed an array, so nothing failed; `web/menu/row.ts` has
 * passed one at `askAboutBlockRemoval()` and `askAboutSeriesStop()` all along,
 * and `web/menu/row.ts` is the first caller tsc can see do it.
 */
interface ConfirmDialog {
  ask(options: {
    title?: string;
    body?: string | string[];
    question?: string;
    costs?: string[];
    confirm?: string;
    cancel?: string;
    icon?: string;
    tone?: 'danger';
  }): Promise<boolean>;
}

/**
 * One attachment as `web/filePreview.ts` reads it — the lightbox's own
 * vocabulary, `{ id, original_name, preview_kind, size_bytes }`. Typed from
 * `resources/js/web/filePreview.ts` (its own `fileFromRow()` and `show()`),
 * never from a call site's idea of the shape — the same discipline `Cheer`
 * above follows, and the reason `confirmThen`'s own docblock is about.
 */
export interface FilePreviewRow {
  id: number | string;
  original_name: string;
  preview_kind: string | null;
  size_bytes: number;
}

/**
 * `window.TasksFilePreview` — the lightbox `web/filePreview.ts` publishes.
 *
 * ⚠️ ONE OBJECT LITERAL AT MODULE SCOPE NOW, NOT TWO GROUPS ACROSS AN
 * `if (!document.body) return;` GUARD. The IIFE this replaced wrote
 * `previewUrl` … `TEXT_MAX_BYTES` before that guard and hung `show`, `hide`
 * and `showRow` on the result after; seam #8 publishes all twelve at once
 * and the roster test beside that module says so. TEN are named here —
 * `markdownUrl` and `isMarkdown` have no caller through this seam — and all
 * ten even though Files only calls `show`: Home calls `showRow` through this
 * seam, and `task-drawer.js` used to call both `showRow` and `glyphFor`
 * directly off `window` until round 5 (2026-09-18) deleted it — `glyphFor`
 * has no caller left anywhere, through this seam or off the global
 * (`AttachmentList.tsx` keeps its own copy instead; see `web/filePreview.ts`'s
 * own docblock) — and a seam typed to one call site is `confirmThen`'s.
 */
interface FilePreview {
  previewUrl(id: number | string): string;
  downloadUrl(id: number | string): string;
  viewable(files: FilePreviewRow[]): FilePreviewRow[];
  stepIndex(current: number, step: number, total: number): number;
  glyphFor(kind: string | null): string;
  fileFromRow(row: Element | null): FilePreviewRow | null;
  TEXT_MAX_BYTES: number;
  show(files: FilePreviewRow[], id: number | string): void;
  hide(): void;
  showRow(row: Element): boolean;
}

/**
 * `window.TasksDrawer` — the task detail panel's own compatibility global.
 * `task-drawer.js` used to publish it; round 5 (2026-09-18) deleted that
 * file, and `TaskPanelHost.tsx` (`resources/js/web/app/task/TaskPanelHost.tsx`)
 * publishes it now — see that file's own docblock.
 *
 * ⚠️ TYPED OFF THE MODULE'S OWN ASSIGNMENTS, NOT OFF A CALL SITE, which is
 * this file's oldest rule and the one `confirmThen`'s docblock is the receipt
 * for. Four names, from four lines of `resources/js/app/task-drawer.js`:
 * `:841` (`paintChoice`), `:874` (`open`), the `close` this product adds
 * beside it, and `:907` (`currentTask`) — and the two halves are on either
 * side of that module's own `if (!drawer) return;` guard, which is why two of
 * them are optional and two are not.
 *
 * ⚠️ NO LONGER GATED BEHIND `loadDrawer()`. This paragraph used to contrast
 * this global with `TasksConfirm` and `TasksFlash`, which are React (Phase 8)
 * and present from the instant `chrome/confirmStore.ts`/`chrome/flashStore.ts`
 * are imported at module scope — `chrome/Shell.tsx` does that for every React
 * screen, before any caller can ask — and say this whole object was different,
 * absent on a fresh Inertia page until `task-drawer.js`'s chunk had loaded.
 * `TaskPanelHost.tsx` mounts under `Shell.tsx` on every React screen exactly
 * as those two do, and publishes `open`/`close`/`currentTask` on mount, so
 * `TasksDrawer` is in the same bucket as the pair it used to be contrasted
 * with. `openDrawer` below still calls `loadDrawer()`, but as a warm-up for
 * `filePreview()` and the schedule arithmetic, not as a precondition for this
 * global any more — see that function's own docblock.
 */
interface TasksDrawer {
  /**
   * Draw a task in the panel.
   *
   * ⚠️ ABSENT ON `/t/{task}`. `task-drawer.js:873-876` assigns this only when
   * `!isPage` — there the panel IS the screen and the address bar names the
   * task in it, so redrawing it with another would leave a URL that disagrees
   * with what is drawn. Optional-chained for exactly that reason, never
   * asserted.
   */
  open?(taskId: number | string): void;
  /**
   * Shut it.
   *
   * ⚠️ NEW, AND GATED THE SAME WAY AS `open`. Added beside it because
   * `task-drawer.js` had no navigation awareness at all — a `grep popstate|
   * pushState|inertia|history\.` over its 32,818 lines returned nothing,
   * before round 5 (2026-09-18) deleted the file —
   * so a React container that can open the panel must be able to shut it when
   * the reader leaves the screen. Optional a second time over: a document
   * served by a deploy that predates it simply keeps the panel for one
   * navigation, which is what happened before this existed at all.
   */
  close?(): void;
  /**
   * Which task the panel is showing, as a COPY of five fields.
   *
   * ⚠️ OPTIONAL SINCE ROUND 5, AND IT WAS REQUIRED ON REASONING THAT NO LONGER
   * HOLDS. This said the member was "always present wherever this object is"
   * because `task-drawer.js`'s `#tasks-drawer` guard returned before reaching
   * either assignment. Round 5 (2026-09-18) deleted that file, so the whole
   * argument is about a publisher that does not exist; the live one is
   * `TaskPanelHost.tsx:1447-1462`, which is mounted per screen and types this
   * member `currentTask?()` in its own local interface (`:534`). The seam
   * claiming REQUIRED while the only publisher says optional is the
   * wrong-shaped-seam defect: it type-checks and is `undefined` at run time.
   * Now it matches its siblings `open`/`close`, which were already optional
   * for exactly this reason.
   * ⚠️ AND `description` IS THE FIFTH FIELD. The props contract's §5.3 lists
   * four; the module returns five. Typed from the module.
   */
  currentTask?(): {
    id: number;
    space_id: number;
    title: string;
    description: string | null;
    viewer_can_edit: boolean;
  } | null;
  /**
   * ⚠️ GONE WITH ITS PUBLISHER, AND OPTIONAL BECAUSE OF IT. `task-drawer.js`
   * assigned this before its own `#tasks-drawer` guard — a hoisted declaration,
   * exported so `list-fields.js` could call it on a page where the drawer
   * element was absent — so it really was present wherever this object was.
   * Round 5 (2026-09-18) deleted that file, and `list-fields.js` before it.
   * `TaskPanelHost.tsx:1447-1462` publishes `open`, `close` and `currentTask`
   * onto the same object and nothing else.
   *
   * ⚠️ KEPT, NOT DELETED, AND `?` IS THE WHOLE POINT OF KEEPING IT. Nothing in
   * `resources/js/web` calls it, so removing the line would change no
   * behaviour — but a REQUIRED member of a seam nobody publishes is worse than
   * a missing one: `seams().TasksDrawer.paintChoice` type-checks and is
   * `undefined` at run time, which is this tree's "wrong-shaped seam" defect
   * exactly. Optional makes the compiler say so. `unknown` still, because
   * typing a control-painting routine nobody here uses would be inventing a
   * shape for a thing that no longer exists.
   */
  paintChoice?: unknown;
}

/**
 * `window.TasksMenu` — the row menu `web/menu/row.ts` publishes, and the one
 * member of it a React screen needs.
 *
 * ⚠️ TYPED OFF `web/menu/row.ts:3175`'s OWN SIGNATURE
 * (`openMenu(element, at)`) AND OFF THE CALL ITS OWN CLICK LISTENER MAKES
 * (`:6386`, `openMenu(target, { x: box.left, y: box.bottom + 4 })`), not off a
 * call site's idea of the shape — this file's oldest rule, and `confirmThen`'s
 * docblock is the receipt for what breaks when it is not kept.
 *
 * ⚠️ `element` IS THE ROW, NEVER THE ⋯. `stateOf()` reads `data-task-id`,
 * `data-can-edit`, `data-done`, `data-task-type` and `data-priority` off
 * whatever it is handed, so handing it the button would open a menu with no
 * id and it would silently close again.
 *
 * ⚠️ THE MODULE IS ON EVERY DOCUMENT, Blade or Inertia — the layout `@vite`s
 * it (`app-layouts-admin-2.js:24`), which is why it is not in `drawer.ts`'s
 * list and why this reads a global rather than importing anything. `openMenu`
 * is still optional: a document served by a deploy that predates its export
 * has the object without the member.
 */
export interface TasksMenu {
  openMenu?(element: Element, at: { x: number; y: number }): void;
  /** ⚠️ A DIFFERENT LIST, NOT A DIFFERENT PLACEMENT — `web/menu/row.ts`. See `openPlanRowMenu` below. */
  openPlanMenu?(element: Element, at: { x: number; y: number }): void;
  /**
   * ⚠️ A DIFFERENT LIST AGAIN — the time block's, `blockStateOf()`/
   * `blockItemsFor()`. Keyed on `data-block-id`, which a block carries and a
   * task never does. See `openBlockRowMenu` below.
   */
  openBlockMenu?(element: Element, at: { x: number; y: number }): void;
  /**
   * ⚠️ AND THE MEETING'S — `eventStateOf()`/`eventItemsFor()`, keyed on
   * `data-event-id`. See `openEventRowMenu` below.
   */
  openEventMenu?(element: Element, at: { x: number; y: number }): void;
}

/**
 * `window.TasksNoteMenu` — the note row's own menu, and its opener.
 *
 * ⚠️ TYPED OFF `resources/js/web/noteMenu.ts:961`'s `open(row, x, y)` — THREE
 * ARGUMENTS, NOT A POINT OBJECT. The two modules spell the same idea
 * differently and this file does not tidy that up: a seam that renamed either
 * would be an interface written from the call site.
 *
 * ⚠️ `row` IS THE `[data-note-row]` WRAPPER. `build()` reads `data-note-row`,
 * `data-note-open`, `data-note-offers` and `data-pinned` off it.
 */
interface TasksNoteMenu {
  open?(row: Element, x: number, y: number): void;
  /** `noteMenu.ts`'s `act` — Duplicate / Move to space / Convert to task, for a note with no row. */
  act?(verb: 'duplicate' | 'space' | 'task', id: number, x: number, y: number): void;
}

/**
 * `window.TasksRichEditor` — the formatted box `rich-editor.js` publishes, and
 * the three members a React pane needs.
 *
 * ⚠️ TYPED OFF `resources/js/app/rich-editor.js:5275-5303`'s OWN OBJECT, not
 * off a call site — this file's oldest rule, and `confirmThen`'s docblock is
 * the receipt for what breaks when it is not kept. That object publishes
 * fifteen names; eight are named here because eight are what the notes pane
 * and the comment form call, and the rest are the drawer's and the Node tests'.
 *
 * ⚠️ `files`/`filesPending`/`clearFiles` ADDED FOR THE COMMENT FORM'S OWN
 * PAPERCLIP — `TaskSurface.tsx`'s `onPostComment`/`onSaveCommentEdit`, ported
 * from `task-drawer.js:15522-15560`/`:12560-12610`. `filesPending` is why the
 * form has to ask at all: `resources/js/web/rich/editor.ts:2787-2801`'s own
 * docblock records the regression — `files()` reports only chips that
 * already have an id, so posting mid-upload sent `attachment_ids: []` and the
 * file landed on the task with no comment to show it.
 *
 * ⚠️ `wire(box)` TAKES THE WRAPPER, NOT THE CONTENTEDITABLE. It resolves
 * `[data-rich-input]` inside whatever it is handed and returns at once when
 * that input already carries `data-rich-wired="1"` (`:4251-4258`), so a second
 * call over the same markup is a no-op rather than a second set of listeners.
 *
 * ⚠️ AND `unwire(box)` DOES NOT CLEAR `data-rich-wired`. It calls the input's
 * own `tasksRichOff()` — three DOCUMENT listeners (`selectionchange`,
 * `mouseup`, `mousemove`) that nothing else can take back — and nulls it
 * (`:4234-4249`). So it must be called while the markup it wired is STILL on
 * the page: hand it a host whose children have already been replaced and it
 * finds a fresh, unwired input, returns early, and the old listeners keep a
 * detached editor alive for the life of the document. That is the leak the
 * module's own docblock names, and it is why `Notes.tsx` injects and clears the
 * editor's markup itself instead of leaving it to `dangerouslySetInnerHTML`.
 *
 * ⚠️ THE MODULE IS NOT ON THE DOCUMENT UNTIL `loadRichEditor()` HAS RUN —
 * unlike `TasksConfirm` and `TasksFlash`, which are React now (Phase 8) and
 * present from the instant `chrome/confirmStore.ts`/`chrome/flashStore.ts`
 * are imported at module scope, before any caller can ask, and unlike
 * `TasksLiveSave` below, which rides in `app-layouts-admin-3.js`. See
 * `web/richEditor.ts`.
 */
interface TasksRichEditor {
  /** Seed the box: its id, `TaskMarkdown`'s HTML, the Markdown behind it, and whether it may be typed in. */
  fill(boxId: string, html: string, markdown: string, editable: boolean): void;
  /** Bind one `[data-rich]` wrapper. Idempotent — see this interface's docblock. */
  wire(box: Element): void;
  /** Unbind one, WHILE ITS MARKUP IS STILL ON THE PAGE. */
  unwire(box: Element): void;
  /** Who an `@` could reach, from the page that knows. */
  knowPeople(people: unknown[]): void;
  /** What a page answers `tasks:rich-task-query` with — `openLinks`, under its call-site name. */
  showLinks(box: Element, groups: unknown[], length: number): void;
  /** The attachment ids a box is carrying — chips that already have one. */
  files(boxId: string): number[];
  /** Whether a chip in the box is still uploading and so carries no id yet. */
  filesPending(boxId: string): boolean;
  /** Empty the tray, which is what posting (or saving an edit) does. */
  clearFiles(boxId: string): void;
}

/**
 * `window.TasksLiveSave` — the box that saves itself, as `web/liveSave.ts`
 * publishes it.
 *
 * ⚠️ TYPED OFF `resources/js/web/liveSave.ts:573-581`'s PUBLISHER AND OFF THAT
 * MODULE'S OWN `LiveSaveOptions` (`:243-294`), never off a call site. `wire()`
 * binds nothing to the DOM itself: it is handed `reading()` — what the controls
 * say right now — and answers with the four calls below.
 *
 * ⚠️ IT OWNS THE TRANSPORT, AND THAT IS THE POINT. The pause, the
 * one-request-at-a-time rule, the byte-measured `keepalive`, the refusal to
 * show a JSON parser's message to a reader and the two headers that keep a
 * validation failure answering JSON (`:212`) are all inside it. A React
 * container that posted the note itself through `write.ts` would be a second
 * implementation of every one of those — see the props contract §8, which keeps
 * this module for that reason.
 *
 * ⚠️ `stop()` IS NOT OPTIONAL FOR A SCREEN THAT UNMOUNTS. `wire()` hangs a
 * `beforeunload` listener off the window that nothing else can take back
 * (`:476-493`); on an Inertia page the composer is opened and left over and
 * over without the document ever loading again, so a wire without a stop is a
 * listener per open holding a detached editor. The post-it's own `shut()`
 * flushes first and then stops (`web/notePostIt/index.ts:1399-1405`), which is
 * the order a container leaving the screen wants too.
 *
 * ⚠️ THE MODULE IS ON EVERY DOCUMENT, Blade or Inertia — the layout `@vite`s it
 * (`app-layouts-admin-3.js:15`) — which is why nothing imports it and this
 * reads a global instead.
 */
export interface LiveSaveOptions {
  /** Where a save is posted. A function, because the notes pane's answer moves once: `store()` until the note exists, `update()` for ever after. */
  url: string | (() => string);
  /** What the controls say right now. */
  reading(): Record<string, unknown>;
  /** The wire's spelling of what moved. */
  shape?(moved: Record<string, unknown>): Record<string, unknown>;
  /** Extra keys that are themselves a reason to save — the folder a reader has named but not made. */
  intent?(): Record<string, unknown> | null;
  /** Extra keys that ride a save somebody else asked for, and never cause one — the create's `client_token`. */
  rider?(): Record<string, unknown> | null;
  /** What the page does with the answer, and what it sent. */
  onSaved?(answer: Record<string, unknown>, sent: Record<string, unknown>): void;
  /** Report progress into the surface's own live region. */
  say?(message: string, bad: boolean): void;
  /** Translator. */
  words?(key: string): string;
  /** Override the pause. */
  wait?: number;
  /** Keys whose last confirmed value rides as `base` when they move — `liveSave.ts`'s own. */
  baseOf?: string[];
  /** The word a 404 says; given, a 404 stops the saves — `liveSave.ts`'s own. */
  gone?: string;
}

export interface LiveSave {
  /** Somebody paused. */
  schedule(): void;
  /** Somebody left, or pressed Enter — resolves once the request has landed. `unloading`: as the unload write. */
  flush(unloading?: boolean): Promise<void>;
  /** Unhook the document and cancel the pending timer. Never flushes — see the interface docblock. */
  stop(): void;
  /** Record what the server left a control holding, so the next save does not read it as a change. */
  settle(key: string, value: unknown): void;
  /** What each control was last known to hold. */
  kept: Record<string, unknown>;
}

interface TasksLiveSave {
  wire(options: LiveSaveOptions): LiveSave;
}

/**
 * `window.TasksDrag` — the one drag engine, and the one member of it a React
 * screen registers with.
 *
 * ⚠️ TYPED OFF `web/drag/engine.ts:1502-1558`'s ONE `window.TasksDrag`
 * publisher AND OFF `enable()`'s OWN `@param` BLOCK, not off a call site. Only
 * the options the notes list passes are named — the engine takes a dozen more
 * (`hoverTargets`, `accepts`, `headerSelector`, `axis`, `canStart`,
 * `zoneItemSelector`), keeps its own wider `DragOptions` for them, and typing
 * ones nothing here passes would be inventing a shape.
 *
 * ⚠️ `container` IS REQUIRED. `enable()` early-returns on a falsy one
 * (`:238-242`), silently.
 *
 * ⚠️ `onDrop` TAKES FOUR ARGUMENTS AND IS ASYNC — called inside
 * `Promise.resolve().then(...)` (`:1440-1449`). Returning `false` does not
 * revert; only a REJECTION does, through `refusedDrop()`, which puts the node
 * back where the gesture began and raises the engine's own toast.
 *
 * ⚠️ AND `enable()` RETURNS `void` AND HAS NO TEARDOWN. Its five container
 * listeners (`:826`, `:834`, `:1106`, `:1316`, `:1452`) are anonymous
 * closures that are never removed. See `web/noteDrag.ts`, which arms one
 * container once and says what that means for a `useEffect` cleanup.
 *
 * ⚠️ THE MODULE IS NOT ON THE DOCUMENT UNTIL SOMETHING IMPORTS IT — it is not
 * one of the layout's, so `web/noteDrag.ts` imports it before it registers.
 */
interface DragOptions {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  requireHandle?: boolean;
  preview?(item: Element): string;
  accepts?(item: Element | null, zone: Element): boolean;
  onDrop(
    dropped: Element,
    zone: Element,
    index: number,
    neighbours: { after_id: string | null; before_id: string | null } | null
  ): void | Promise<void>;
}

interface TasksDrag {
  enable?(options: DragOptions): void;
}

/**
 * `window.TasksDueLabel` — the words a date is said in, as `web/dueLabel.ts`
 * publishes them.
 *
 * ⚠️ TYPED OFF `resources/js/web/dueLabel.ts:204-209`'s OWN OBJECT, not off a
 * call site — this file's oldest rule. That object has FOUR members:
 * `WEEKDAY_DAYS`, `parse`, `classify`, `label`. `lateBy` IS NOT ONE OF THEM —
 * it never was. It hangs off `window.TasksOverviewCounts`
 * (`resources/js/app/overview-counts.js:102-128`), a different module that
 * retires from this page (§10.4 of the props contract; its pure half is
 * ported to `web/app/home/urgency.ts` by a different batch). A page-8 revision
 * asked for `dueLabel()` to carry `lateBy()` alongside `parse()`/`label()`;
 * reading the module rather than the call site is what caught that it does
 * not exist here.
 *
 * ⚠️ `label`'s TRANSLATOR IS TWO ARGUMENTS, `(key, fallback)` — NOT THREE.
 * `web/dueLabel.ts:143`: `const say = translate || function (key, fallback)
 * { return fallback; };`. Handing it `web/t.ts`'s own `t` fails to typecheck
 * (its second parameter is `params?: Record<string, string | number>`, and a
 * plain string fallback is not one), which is the correct outcome: every
 * caller must wrap it, the same discipline `SchedulePicker.repeatLabel` and
 * `.chipSummary` are held to below (see `ScheduleTranslate` and B4 of
 * `home-props-contract-rev3.md`).
 */
export interface DueLabelClassification {
  kind: 'none' | 'yesterday' | 'today' | 'tomorrow' | 'weekday' | 'date' | 'date_with_year';
  date: Date | null;
}

export interface DueLabel {
  WEEKDAY_DAYS: number;
  /** A `Y-m-d` string as a local Date at midnight, or null when it is not one. */
  parse(value: string | null): Date | null;
  /** Which of the five forms a date should be said in. Injected `today` is for tests. */
  classify(value: string | null, today?: Date): DueLabelClassification;
  /** The date, as a person would say it. Empty string when there is none. */
  label(value: string | null, translate?: (key: string, fallback: string) => string, today?: Date): string;
}

/**
 * A day on the schedule picker's month grid — `monthGrid()`'s own element
 * shape, `web/schedule/picker.ts:380-400`.
 */
export interface ScheduleMonthCell {
  ymd: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/**
 * The draft a schedule commit is built from — `blank()`'s own shape,
 * `web/schedule/picker.ts:1837-1846`. Every field nullable: `blank()` is all
 * nulls, and that is what "nothing chosen yet" is.
 */
export interface ScheduleDraft {
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  reminder_offset_minutes: number | null;
  repeat: RepeatRuleLike | null;
}

/**
 * A recurrence rule as the picker reads and writes one — loose on purpose,
 * because three different shapes reach these functions: the server's
 * `task.recurrence`, `repeatRuleFor()`'s own three-key answer, and
 * `ruleOf()`'s six-key normal form. `weekdayCsv()`'s own `{string|Array|null}`
 * is why `weekdays` takes either spelling.
 */
export interface RepeatRuleLike {
  frequency?: string | null;
  interval?: number | string | null;
  weekdays?: string | number[] | null;
  mode?: string | null;
  ends_on?: string | null;
  max_occurrences?: number | string | null;
}

/** `ruleOf()`'s own six-key normal form, `web/schedule/picker.ts:1127-1149`. */
export interface NormalizedRepeatRule {
  frequency: string | null;
  interval: number;
  weekdays: string;
  mode: string;
  ends_on: string | null;
  max_occurrences: number | null;
}

/**
 * What `POST /items/{task}/schedule` is sent — `schedulePayload()`'s own
 * return type. No reminder: the endpoint's `only()` leaves an absent key alone,
 * and reminders are written through `PUT /items/{task}/reminders` (R2).
 */
export interface SchedulePayload {
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
}

/**
 * What `POST /items/{task}/recurrence` reads — `recurrencePayload()`'s own
 * two shapes, `web/schedule/picker.ts:1026-1050`. `{frequency: null}` alone is how
 * "stop repeating" is said; every other field rides only with a frequency.
 */
export type RecurrencePayload =
  | { frequency: null }
  | {
      frequency: string;
      interval: number;
      weekdays: string | null;
      mode: string;
      ends_on: string | null;
      max_occurrences: number | null;
    };

/**
 * The translator `repeatLabel()` and `chipSummary()` actually call —
 * `(key, fallback, params)`, THREE ARGUMENTS — the third parameter of
 * `web/schedule/picker.ts:866-908` (`:781-812`, what it cited, was already false).
 *
 * ⚠️ B4 — THIS IS THE SHAPE `4539c8c` GOT WRONG, on the vanilla arm, the
 * morning this seam was written. `web/t.ts`'s `t` is `(key, params?)`: no
 * fallback slot at all. Handing `t` to a member typed this way puts the
 * FALLBACK STRING where `params` belongs, so `repeat_weekly_on`'s `:day`
 * never gets replaced and the reader sees the literal "Every week (:day)".
 * `SchedulePicker` below does not expose this shape to a caller at all —
 * `repeatLabel`/`chipSummary` are pre-bound to a correct adapter inside
 * `schedulePicker()` itself, so there is no argument list left to get wrong.
 * `RawSchedulePicker` keeps the honest three-argument type only because that
 * is what the module's own literal actually assigns.
 */
export type ScheduleTranslate = (key: string, fallback: string, params?: Record<string, string | number>) => string;

/**
 * `window.TasksSchedulePicker`'s PURE HALF, typed off its own object literal
 * at `web/schedule/picker.ts:1635-1674` — 38 members, one for one, verified
 * against the source rather than against `home-props-contract-rev2.md`'s own
 * list (which named 38 and gave an accurate sample of them).
 *
 * ⚠️ SEVEN MEMBERS ARE DELIBERATELY ABSENT, NOT FIVE. `mount`, `render`,
 * `open`, `openAt`, `cancel`, `isOpen`, `closeInnerLayer` are assigned PAST
 * the DOM guard at `web/schedule/picker.ts:4065-4071` (`if (!found) { return; }`
 * at `:1696-1700`). They drive the drawer's SINGLETON popover — the one
 * `[data-schedule-pop]` on the whole document, already borrowed by every
 * sub-task row and every list cell that opens it — and page 8 must never call
 * one: a React picker that reached for `openAt()` would be two controls
 * fighting over one popover. Leaving them off this type is how a batch is
 * stopped from trying, which is the whole reason this interface is typed off
 * the object literal at `:1635` and not off the fuller object the module
 * leaves on `window` once the guard has passed.
 */
export interface RawSchedulePicker {
  DAY_MINUTES: number;
  SLOT_MINUTES: number;
  START_MINUTES: number;
  EVENING: string;
  ALL_DAY_HOUR: number;
  /** Read from `window.TASKS_REMINDER_ALL_DAY_HOUR` fresh on every call — never cached. */
  configuredAllDayHour(): number;
  /** The seven offsets `TaskReminder::OFFSETS` also lists. Read this, never retype it — §20. */
  REMINDER_OFFSETS: readonly number[];
  /** The five keys `schedulePayload()` always sends. */
  SCHEDULE_KEYS: readonly string[];
  ymd(date: Date): string;
  shift(from: Date, days: number): Date;
  /** Monday is 1, Sunday is 7 — `task_recurrences.weekdays`'s own count. */
  isoWeekdayOf(value: string | null): number | null;
  weekdayList(csv: string | null): number[];
  weekdayCsv(csv: string | number[] | null): string;
  /** Always 42 cells, always six rows, Monday first. `month` is 1-12. */
  monthGrid(year: number, month: number, todayYmd?: string | null): ScheduleMonthCell[];
  timeSlots(stepMinutes?: number): string[];
  parseTypedTime(text: string): string | null;
  halfDayClock(): boolean;
  clockFace(face: string | null): string;
  narrow(faces: string[], query: string, offGrid: boolean): string[];
  endFromDuration(startHhmm: string | null, minutes: number | null): string | null;
  durationFromEnd(startHhmm: string | null, endHhmm: string | null): number | null;
  clampDuration(startHhmm: string | null, minutes: number | null): number | null;
  endSlots(startHhmm: string | null): string[];
  focusCell(
    cells: Array<{ ymd: string; inMonth: boolean }>,
    wanted: string | null,
    here?: string | null
  ): string | null;
  reminderMoment(draft: ScheduleDraft | null, offset: number | null, allDayHour?: number): Date | null;
  reminderPast(draft: ScheduleDraft | null, offset: number | null, now?: Date, allDayHour?: number): boolean;
  repeatChoiceOf(rule: RepeatRuleLike | null, dueYmd?: string | null): string;
  repeatRuleFor(choice: string, dueYmd?: string | null): RepeatRuleLike | null;
  /** ⚠️ THREE-ARGUMENT TRANSLATOR — see `ScheduleTranslate` and B4. */
  repeatLabel(rule: RepeatRuleLike | null, dueYmd: string | null, translate?: ScheduleTranslate): string;
  /** ⚠️ THREE-ARGUMENT TRANSLATOR — see `ScheduleTranslate` and B4. */
  chipSummary(draft: ScheduleDraft | null, translate?: ScheduleTranslate, today?: Date): string;
  schedulePayload(draft: ScheduleDraft | null, was?: ScheduleDraft | null): SchedulePayload;
  recurrencePayload(rule: RepeatRuleLike | null): RecurrencePayload;
  panelSpot(
    at: { top: number; bottom: number; left: number },
    box: { width: number; height: number },
    view: { width: number; height: number },
    edge?: number,
    gap?: number
  ): { top: number; left: number };
  scheduleDirty(a: ScheduleDraft | null, b: ScheduleDraft | null): boolean;
  recurrenceDirty(a: RepeatRuleLike | null, b: RepeatRuleLike | null): boolean;
  ruleOf(rule: RepeatRuleLike | null): NormalizedRepeatRule;
  quickPick(
    kind: 'today' | 'tomorrow' | 'week' | 'tonight',
    today?: Date
  ): { due_date: string; due_time: string | null } | null;
  weekdaysToggle(csv: string | null, iso: number): string;
}

/**
 * What `schedulePicker()` actually hands back: `RawSchedulePicker` with
 * `repeatLabel`/`chipSummary` PRE-BOUND to `web/t.ts`'s own `t`, so there is
 * no translator argument left for a caller to get wrong. See B4.
 */
export type SchedulePicker = Omit<RawSchedulePicker, 'repeatLabel' | 'chipSummary'> & {
  repeatLabel(rule: RepeatRuleLike | null, dueYmd: string | null): string;
  chipSummary(draft: ScheduleDraft | null, today?: Date): string;
};

/**
 * One run payload, as the timer endpoints send it — `runFrom()`'s own
 * `@param`, now `RunPayload` in `web/runChip.ts:98-103`. `TaskTimeService::
 * runPayload()`'s shape; nothing here is invented.
 */
export interface RunFromPayload {
  task_id: number | string;
  started_at: string;
  /** Absent means zero skew — the same rule every other clock in this product keeps. */
  elapsed_seconds?: number | string | null;
  title?: string | null;
}

/** What `runFrom()` reads a payload into — now `Run` in `web/runChip.ts:106-112`. */
export interface RunFromResult {
  taskId: number;
  startedAt: string;
  startedAtMs: number;
  skewMs: number;
  title: string | null;
}

/**
 * `window.TasksRunChip`'s PURE HALF, typed off its own object literal at
 * `web/runChip.ts:362-369` — six members.
 *
 * ⚠️ FIVE MEMBERS ARE ABSENT, NOT FOUR. `home-props-contract-rev2.md` §10.4
 * says "the four members assigned past the guard" and then names five:
 * `stop`, `discard`, `sync`, `rescan`, `renamed` (`web/runChip.ts:1232-1240`;
 * the old citation said `run-chip.js:1179-1187`, itself a line out). All five
 * are the live half besides — `web/runChip.ts`'s `[data-run-presence]` guard
 * (`:391`) finds nothing on an Inertia Home, but not merely because Blade
 * draws no markup there: a `RunPresence` mounts on this page too, and its
 * marker is deliberately named `data-run-presence-react`, never the bare
 * vanilla one, so the guard keeps failing regardless (`RunHost.tsx`'s own
 * docblock has the regression this was, and its fix). So even if one of the
 * five were named here it would be reading a module that ran no further than
 * this object literal.
 */
export interface RunChip {
  /** Past this many seconds, a stop proposes no figure — `TaskTimeService::RUNAWAY_HOURS` said to the browser. */
  RUNAWAY_SECONDS: number;
  /** Read one run payload into what a clock needs, or null. Pure. */
  runFrom(payload: RunFromPayload | null, nowMs?: number): RunFromResult | null;
  /** Never negative — a start a moment in the future reads as nought. */
  elapsedSeconds(run: { startedAtMs: number; skewMs: number } | null, nowMs: number): number;
  /** Hours only when there are any: "0:04:11", never "4:11". */
  faceOf(seconds: number): string;
  /** What a one-press stop would file, rounded, never under one minute, null past the runaway floor. */
  bankedMinutes(seconds: number): number | null;
  /** The day a run began, in the reader's own timezone — never the UTC day, never the stop's day. */
  dayOf(startedAtMs: number): string;
}

/**
 * `window.TasksRowCursor` — the keyboard row cursor's one door for a click.
 *
 * ⚠️ `putOn` LANDS PAST THE MODULE'S DOM GUARD, AND THE SIX HELPERS BEFORE IT.
 * `web/cursor/row.ts` publishes `step`, `isNavigable`, `isPlainArrow`,
 * `consumesArrows`, `isTextEntry` and `opensOnEnter` at `:894-899`, before it
 * asks whether this document can be wired, and `putOn` at `:1012`, after. So a
 * document that cannot be wired carries the helpers and no opener, and
 * `putCursorOn` below finds `undefined` and does nothing — safe, since ↑/↓ and
 * Enter never come through this door. (This said the opener was unshipped work
 * for "batch 8i"; it shipped, and its cited `:292-298` was `:312-318`.)
 *
 * ⚠️ AND THE MODULE ITSELF MAY NOT BE ON THE DOCUMENT EITHER.
 * `web/cursor/row.ts` is not one of `loadDrawer()`'s twelve (`drawer.ts` says
 * why) — a container reaches for it through `web/rowCursor.ts`'s
 * `loadRowCursor()` instead, which this file does not call. Double-optional
 * for exactly that reason, the same shape `TasksDrawer.open` already is.
 */
interface TasksRowCursor {
  putOn?(row: Element): void;
}

/**
 * `window.TasksComplete` — ticking a task, from a control that is not a real
 * checkbox.
 *
 * ⚠️ OPTIONAL ON THE OPTIONAL, the same shape `TasksRowCursor` has and for the
 * same reason: `web/completeToggle.ts` is not on an Inertia document until
 * `web/complete.ts`'s `loadComplete()` has fetched it, and a build older than
 * the `toggle` door would answer with the object and not the function.
 */
interface TasksComplete {
  toggle?(node: Element, done: boolean): void;
}

/**
 * `window.TasksTaskUndo` — the "Undo" offer for a delete, and the one member
 * a React screen needs.
 *
 * ⚠️ TYPED OFF `resources/js/web/taskUndo.ts:627-634`'s OWN OBJECT — this
 * file's oldest rule. `remember(taskId)` is the door named here: it leaves an
 * offer in `sessionStorage` for the NEXT document load to print
 * ("IT HAS TO SURVIVE A NAVIGATION" — the module's own docblock), which is
 * exactly the shape a task delete on this screen needs, since both ways out
 * of a delete (`window.location.assign`, a re-ask) throw the current document
 * away before a toast raised beside the write could be read. `parse`, `take`
 * and `offer` are the PRINTING half, read only by the module's own mount
 * code on the page that follows — never by a React screen, so they are not
 * named here.
 *
 * ⚠️ THE CALLER IMPORTS IT ITSELF ON MOUNT — `TaskSurface.tsx`'s
 * `import('../../taskUndo')`, the same shape `Task.tsx`'s own
 * `filePreview` import and Focus's own cheer import already are. It is not
 * one of `loadDrawer()`'s twelve: deleting a task from `/t/{task}` does not
 * open the drawer's ecosystem.
 *
 * ⚠️ AND THAT IMPORT IS BELT AND BRACES, NOT THE ONLY WAY THE MODULE ARRIVES —
 * the sentence that stood here said otherwise, about `app/task-undo.js`, and
 * was false then too. `admin.blade.php:396` `@vite`s
 * `pages/app-layouts-admin-6.js` with no `@if` around it and
 * `inertia.blade.php:108` extends that layout, so the module is on every
 * Inertia document already. `chrome/flashStore.ts`'s own docblock records both
 * facts.
 */
interface TasksTaskUndo {
  /** Leave an offer for the page that is about to load. `false` when storage refused it or the id was not a whole positive number. */
  remember(taskId: number | string): boolean;
}

/**
 * `window.TasksSearchModal` — the quick search overlay, and its one door.
 *
 * ⚠️ TYPED OFF `resources/js/web/chrome/searchOverlayStore.ts`'s OWN EXPORT,
 * which returns `false` when no mounted host has the words to draw the box.
 * The boolean is the whole reason this seam is worth having: the caller has
 * suppressed a real navigation to `/search` to get here, and has to put it
 * back. ⚠️ AND ITS PUBLISHER DECLARES `Window.TasksSearchModal` FOR ITSELF —
 * TypeScript allows one declaration of a global per program, and that store
 * holds it (it inherited it from `web/searchModal.ts`, deleted in round
 * 4b-i), so the shape below is a second, hand-kept copy. Kept because neither
 * the lift nor the port changed a caller.
 *
 * ⚠️ AND IT IS ON EVERY DOCUMENT THAT HAS A SHELL. `Shell.tsx` mounts
 * `SearchOverlayHost` on every non-guest Inertia page, which is exactly the
 * set `inertia.blade.php` used to `@include('app.partials.search-modal')` on.
 * `open` stays optional for deploy skew — the OBJECT is published at module
 * scope now and is never absent on a current bundle, but a document served by
 * a deploy that predates this file's own reading of it still has to be
 * survivable.
 */
interface TasksSearchModal {
  open?(): boolean;
}

/**
 * `window.TasksQuickAdd` — the quick-add box, and its one door a React
 * masthead needs.
 *
 * ⚠️ THE PUBLISHER IS REACT'S SINCE ROUND 4b-ii, AND THE SHAPE DID NOT MOVE.
 * `window.TasksQuickAdd` is assigned by `web/chrome/quickAddStore.ts`'s
 * `publishQuickAdd()`, called from `web/chrome/QuickAddHost.tsx`'s MODULE
 * scope — so importing that host is what puts the global on the document, and
 * `Shell.tsx` is the one importer. It was `web/quickAdd/box.ts`'s `wire()`
 * from phase 8 until 2026-09-18, and `resources/js/app/quick-add.js` before
 * that; `open?(text?: string)` has been the door through all three, which is
 * why no caller of this seam changed in the flip.
 *
 * ⚠️ AND THE MODULE IS TYPED OFF THIS, RATHER THAN THIS OFF THE MODULE.
 * `box.ts` annotated its published literal `QuickAddApi extends TasksQuickAdd`
 * and the store now declares `QuickAddSeam extends TasksQuickAdd`, so the seam
 * and the module drifting apart is a build failure rather than a masthead that
 * silently does nothing. (For the one commit between the two — round 4b-ii's
 * commit A — the store could not extend this: a global declaration there would
 * have merged into the same program `box.ts` was compiled in. See that file's
 * own note.) The store publishes `RANKS` beside `open`; it is deliberately not
 * named here, because this file names only what a React screen goes through
 * the seam for, and `web/menu/row.ts:234` reads `RANKS` off the window under
 * its own local type.
 *
 * ⚠️ NO LINE NUMBERS INTO THE PUBLISHER, ON PURPOSE. This paragraph used to
 * carry four and all four were wrong before phase 8's port, and the two that
 * replaced them — `box.ts:5839` for `open` and `:5857` for the document
 * delegate — were wrong too: the real lines were `:6029` and `:6047`. That
 * file is deleted, so the numbers cannot be corrected, only stopped. Name the
 * function, not the line.
 *
 * ⚠️ THE GLOBAL IS ON EVERY DOCUMENT `Shell.tsx` DRAWS, AND ON NO OTHER.
 * Nothing here loads it. (This used to say the module rides on
 * `app.partials.quick-add`, included by `admin.blade.php` on every page that
 * is not a section page — that partial and that layout are both gone.)
 *
 * ⚠️ `open` IS OPTIONAL FOR A SECOND, REAL REASON, NOT ONLY DEPLOY SKEW, AND
 * THE REASON SURVIVED THE PORT INTACT. `box.ts`'s `wire()` returned before
 * assigning it at all when `#tasks-quick-add` was missing from the document,
 * so a document could carry this global and still lack the door. The store's
 * `openQuickAdd()` answers `false` off its own `available` flag whenever
 * `QuickAddHost` has no words — a page object restored from `history.state`
 * that predates the bundle, and every section page, where `Shell.tsx` hands
 * the host a null bundle for the reason the deleted `@if` used to give. Every
 * caller optional-chains this seam's `open` for that reason, exactly as
 * `TasksSearchModal.open` already does.
 *
 * ⚠️ REPLACES `dataSet={{ quickAddOpen: '' }}`, NOT A NEW MECHANISM BESIDE IT
 * — see `Mast.tsx`'s and `MineMast.tsx`'s own docblocks. Measured in a
 * browser, not argued: react-native-web's `PressResponder` calls
 * `event.stopPropagation()` UNCONDITIONALLY, before it even checks for an
 * `onPress` (`node_modules/react-native-web/dist/modules/usePressEvents/
 * PressResponder.js`'s own `onClick`), and the `[data-quick-add-open]`
 * document delegate binds in the BUBBLE phase with no `{capture: true}` — so
 * a click starting inside ANY `Pressable`, `data-quick-add-open` or not, never
 * reaches it. Calling `.open()` straight from a real `onPress` is the only
 * way a React masthead's own button ever opens this box.
 *
 * ⚠️ THE DELEGATE ITSELF IS STILL THERE, THOUGH — it moved into
 * `QuickAddHost.tsx` with the rest of `box.ts`'s foot, and `web/screens/App/
 * Home.tsx`'s plain-DOM button still opens the box through the attribute
 * rather than through this seam. Both routes are live and neither is a
 * fallback for the other: the attribute is for plain DOM, the seam is for
 * anything inside a `Pressable`.
 */
export interface TasksQuickAdd {
  open?(text?: string): void;
}

/**
 * `window.TasksPlanWithAi` — the "Plan with AI" window, and its one door a
 * React masthead needs.
 *
 * ⚠️ AND THE ONLY PUBLISHER LEFT IS REACT'S OWN. The module this was
 * typed off — `resources/js/app/plan-with-ai.js` — became TypeScript
 * (`web/planWithAi.ts`, itself deleted in round 6, 2026-09-18) and published
 * no global at all, so the only thing that
 * can answer here is `app/plan/PlanWithAiHost.tsx:165-167`, which publishes
 * `open` AND `close`. `close` was never named in this interface and still is
 * not: no caller needs it, and naming a member off a call site nobody makes is
 * the shape this file's oldest rule refuses.
 *
 * ⚠️ THE BLADE BOX IS ON EVERY BLADE DOCUMENT, AND ONLY THOSE —
 * `admin.blade.php:355-357` gates its `@include` of `app.partials.plan-with-ai`
 * behind `@if (!($reactShell ?? false))`, so on an Inertia screen the window is
 * `PlanWithAiHost`'s and the fallback below is the branch that serves it.
 * Otherwise it sits beside `app.partials.quick-add`,
 * under the same `@if (empty($sectionNav ?? ''))` gate, and
 * `plan-with-ai.blade.php` draws nothing at all (no `#tasks-aiplan-modal`,
 * so `wire()` finds no modal and never finishes wiring) unless
 * `aiAssistOffered()` says so — the SAME gate `SpaceMast::quickAdd()` and
 * `MineScreen::mast()` read for `quickAdd.aiAssist`. So wherever the wire
 * hands a masthead a non-null `aiAssist` action, this document has the
 * window `open` needs; `open` is still marked optional here because a
 * caller cannot prove the two gates agree from the browser alone, and
 * because `TasksSearchModal.open`'s own "a deploy that predates the export"
 * case applies just the same.
 *
 * ⚠️ `open()` TAKES NO SEED — unlike `TasksQuickAdd.open`,
 * `web/planWithAi.ts:1643`'s own `open()` always started the composer clean,
 * before round 6 (2026-09-18) deleted the file; there is no text to carry in.
 */
interface TasksPlanWithAi {
  open?(): void;
}

/**
 * `window.TasksOffline` — the outbox's own marker helpers, and the one member
 * a React screen needs out of `resources/js/web/offline/offline.ts`'s export.
 *
 * ⚠️ THE MODULE IS TYPED OFF THIS NOW, RATHER THAN THIS OFF THE MODULE. The
 * port annotates its one published literal `TasksOfflineApi extends
 * TasksOffline`, so a renamed member is a build failure rather than a screen
 * that silently does nothing. `markPending` (an ELEMENT) and `markPendingTask`
 * (an ID) are the same act on two different handles; a React row is not a
 * `[data-task-id]` node, so the id form is the only one reachable from here —
 * *"an edit's subject is a TASK and not the thing that was clicked"*.
 *
 * ⚠️ `PENDING_CLASS` IS NOT NAMED HERE, deliberately. A React row draws its
 * own mark from a `pending` prop (Tier A cannot touch a class list), and the
 * seam exists so the DOM twins on the SAME document — a card, a sub-task row,
 * anything else drawing this task — are marked too, which is precisely the
 * rule `markPendingTask()`'s own docblock states: *"every element showing the
 * task, not the one that was clicked."*
 */
export interface TasksOffline {
  markPendingTask?(taskId: number | string): void;
}

/**
 * `window.TasksLinkTitle` — a pasted address in a name box, and the two doors
 * `web/rich/editor.ts` (the last vanilla direct reader — `task-drawer.js` was
 * the other one, until round 5, 2026-09-18, deleted it) and this seam's own
 * React callers use.
 *
 * ⚠️ TYPED OFF `resources/js/web/linkTitle.ts`'s OWN EXPORT (`:636-648`).
 * `handlePaste` is the whole choreography and the reason this seam is a seam
 * rather than a re-implementation: it recognises a sole address, asks
 * `POST /links/title` for the page's name, swaps the address for that name IN
 * THE BOX at the caret it landed at, and answers `settled(found, held)` —
 * `held` being the "is the address still there" question a caller that saves
 * on a refusal needs and cannot ask for itself. Re-writing that in TypeScript
 * would be a third copy of a rule that already has two.
 *
 * ⚠️ THE MODULE IS ON EVERY DOCUMENT, Blade or Inertia:
 * `resources/js/pages/app-layouts-admin-6.js` imports `../web/linkTitle`,
 * and `resources/views/app/layouts/admin.blade.php` — extended by both a
 * plain Blade page and, through `inertia.blade.php`, an Inertia one — loads
 * that entry regardless. `flash.js` used to be the other import in the same
 * block and drew the identical contrast; Phase 8 seam #2 deleted it, and
 * `TasksFlash`'s own presence is a different mechanism now — module-scope
 * publication from `chrome/flashStore.ts` (see that file's own docblock),
 * not a script this layout loads — so it is no longer the comparison to
 * reach for here. Nothing here loads `TasksLinkTitle`, and every member is
 * optional-chained by its callers anyway — a document served by a deploy that
 * predates one of them keeps the paste as a plain paste.
 *
 * ⚠️ `paintSource` IS NAMED BUT NOT CALLED BY `/mine`'s REACT LIST, and the
 * reason is in that function's own body: it looks for `[data-task-id]` nodes
 * carrying a `.tasks-inline-title`, which is Blade's markup. A React row draws
 * its own glyph from state. It stays on this interface because the Blade twin
 * of this same screen still exists during the rollout and a later caller on a
 * mixed document has a real use for it.
 */
interface TasksLinkTitle {
  soleUrl?(text: string): string | null;
  handlePaste?(
    input: HTMLInputElement | HTMLTextAreaElement,
    event: ClipboardEvent,
    hooks: {
      pending?: (url: string) => void;
      settled?: (found: { url: string; title: string; host: string } | null, held: boolean) => void;
    }
  ): void;
  pendingGlyph?(input: Element, on: boolean): void;
  paintSource?(scope: Element | Document, taskId: number | string, url: string | null, label: string): void;
}

interface Seams {
  TasksConfirm?: ConfirmDialog;
  TasksFilePreview?: FilePreview;
  TasksDrawer?: TasksDrawer;
  TasksMenu?: TasksMenu;
  TasksNoteMenu?: TasksNoteMenu;
  TasksSearchModal?: TasksSearchModal;
  TasksRichEditor?: TasksRichEditor;
  TasksLiveSave?: TasksLiveSave;
  TasksDrag?: TasksDrag;
  TasksDueLabel?: DueLabel;
  TasksSchedulePicker?: RawSchedulePicker;
  TasksRunChip?: RunChip;
  TasksRowCursor?: TasksRowCursor;
  TasksComplete?: TasksComplete;
  TasksTaskUndo?: TasksTaskUndo;
  TasksQuickAdd?: TasksQuickAdd;
  TasksPlanWithAi?: TasksPlanWithAi;
  TasksOffline?: TasksOffline;
  TasksLinkTitle?: TasksLinkTitle;
  /**
   * Which space THIS PAGE is about, if it is about one — a board's own page
   * and My Tasks set it; Home, the calendar, search and `/t/{task}` do not.
   * Stamped by the layout, read by half a dozen vanilla modules, and by
   * `pageSpaceId()` below.
   */
  TASKS_SPACE_ID?: number | string;
}

function seams(): Seams {
  return window as unknown as Seams;
}

/**
 * Ask before doing something irreversible, and do it if the answer is yes.
 *
 * ⚠️ `ask()` RESOLVES A PROMISE AND TAKES NO CALLBACK, AND THIS FILE USED TO
 * THINK OTHERWISE. It passed an `onConfirm` that `confirm-dialog.js` has never
 * read and threw the promise away — so the dialog opened, the reader pressed
 * "Delete permanently", the dialog closed and NOTHING HAPPENED. No request, no
 * message, no error: every destructive act on the bin — purge a row, purge a
 * selection, empty the trash — was dead from the day the screen crossed, while
 * Restore worked because it asks no question. The screen's own tests passed
 * because they stubbed the seam to the shape this file had invented.
 *
 * ⚠️ AND THE TONE IS `tone: 'danger'`, NOT `danger: true` — which is not
 * decoration. The dialog paints the agreeing button brick from it, AND it
 * decides which button takes the focus: on a destructive question the way OUT
 * is focused, so a held Return does not fall on the button that bins
 * something. Sent as `danger`, the flag was ignored, the button came up in the
 * product's green, and the focus sat on the delete.
 *
 * ⚠️ THIS NOW CALLS `askConfirm` FROM `chrome/confirmStore.ts` DIRECTLY,
 * NOT `seams().TasksConfirm?.ask(...)` — React owns the dialog now (Phase 8);
 * `window.TasksConfirm` still exists, but only as the shim
 * `ConfirmDialogHost.tsx` publishes for the two remaining vanilla callers, and
 * a React screen has no reason to go through `window` to reach a store it can
 * import. `asked` USED TO BE `undefined` WHEN NO DIALOG MODULE HAD LOADED —
 * the one case the act did not happen, the safe direction for a purge. There
 * is no such case any more: `askConfirm` always returns a real `Promise` (a
 * refused second question resolves `false` rather than never settling), so
 * every call to `confirmThen` reaches `onConfirm` exactly when the reader
 * agrees, with nothing left to guard.
 */
export function confirmThen({ onConfirm, onCancel, danger, ...request }: ConfirmRequest): void {
  const asked = askConfirm({
    ...request,
    ...(danger === true ? { tone: 'danger' as const } : {}),
  });

  void asked.then((agreed) => {
    if (agreed) onConfirm();
    else onCancel?.();
  });
}

/**
 * Say what happened, in the product's own flash.
 *
 * ⚠️ `say`, NOT `set`, AND THE DIFFERENCE IS THE WHOLE BUG THIS SEAM HAD.
 * Storing a sentence for the NEXT document load is right for every Blade page
 * in the product because every one of them reloads after an act. A React
 * screen does not: `router.reload()` swaps a prop and the document is never
 * loaded again, so a message left in storage is printed by whatever full load
 * happens next — a different screen, minutes later — or by nothing at all.
 * Every notification the bin raised was invisible until this called `say`.
 *
 * ⚠️ THIS NOW CALLS `showFlash` FROM `chrome/flashStore.ts` DIRECTLY, NOT
 * `seams().TasksFlash?.say(...)` — `confirmThen`'s own precedent (Phase 8,
 * this seam). React owns the toast now; `window.TasksFlash` still exists, but
 * only as the shim `flashStore.ts` publishes for the four vanilla callers
 * that still read it (see that file's own docblock), and a React screen has
 * no reason to go through `window` to reach a store it can import.
 *
 * ⚠️ AND THE `set` FALLBACK IS GONE WITH IT. It existed for "a document
 * served by a deploy whose `flash.js` predates `say`" — a stale
 * `<script src>` racing a fresh bundle, the two loaded independently and
 * capable of disagreeing about which functions exist. `showFlash` is compiled
 * into the SAME bundle as this file now, never loaded from a separate tag a
 * deploy could serve stale, so there is no older version of it left to fall
 * behind — the same reasoning that let `confirmThen` drop its own "no dialog
 * module had loaded" case.
 */
export function flash(message: string, status?: string): void {
  showFlash(message, status);
}

/**
 * A sentence for the document the reader is ABOUT to land on, not this one.
 *
 * ⚠️ THE EXACT INVERSE OF `flash()`, AND BOTH ARE RIGHT. `flash()` prefers
 * printing into the current document, because a React screen swaps props and
 * never loads again — a message left in storage would surface on some other
 * screen minutes later, or never. But a caller that is about to call
 * `window.location.assign()` has the opposite problem: a toast drawn now is
 * drawn into a document that is torn down a tick later, so the reader sees
 * nothing at all. `queueFlashForNextLoad` writes to sessionStorage and the
 * next document's own copy of `flashStore.ts` prints it on load — see that
 * file's own `takeAndShow()` — which is precisely when this caller wants it.
 *
 * The create dialog is the case that found this. A picture is posted after the
 * board exists, so a refusal has to say "the board was made, its picture was
 * not" — and it says it while navigating to that very board. Said with
 * `flash()`, it was drawn and destroyed in the same tick, and the reader landed
 * on a glyph-only board having been told nothing.
 *
 * ⚠️ NO `say` FALLBACK, deliberately — `say` here would be the bug. THIS NOW
 * CALLS `queueFlashForNextLoad` FROM `chrome/flashStore.ts` DIRECTLY, for the
 * same reason `flash()` above does.
 */
export function flashOnNextPage(message: string, status?: string): void {
  queueFlashForNextLoad(message, status);
}

/**
 * Raise a toast HERE, on this document — with, optionally, one pressable
 * word inside it — and hand back its id.
 *
 * ⚠️ RETURNS THE ID NOW, NOT A `boolean`. The `boolean` it used to answer was
 * always `true`: `showFlash` always succeeds (`<FlashHost />` is mounted by
 * `chrome/Shell.tsx` for every React screen), so the one case it used to
 * report — "absent, `TasksFlash.say` never ran" — never existed once React
 * owned the toast, and this return value was kept only because `web/undo.ts`
 * still read it. The id is what a caller actually needs: `showFlash`'s own
 * docblock is where dismissing a toast by id is decided; this only forwards
 * it.
 *
 * ⚠️ THE "UNDO" PRESS IS A REAL PROP NOW, NOT MARKUP TO FIND AFTERWARDS.
 * `web/undo.ts`'s `offer()` used to build `message` as a literal
 * `<button id="...">` string and find it afterwards with
 * `document.getElementById` — a trick that worked only while
 * `window.TasksFlash.say` handed that string to `UIkit.notification`, which
 * renders `message` as HTML. `showFlash` hands `message` to
 * `ui/app/Flash.tsx`, which draws it as one `Text` and refuses
 * `dangerouslySetInnerHTML` outright — so the tag printed as literal
 * characters and the lookup found nothing, silently, for both of
 * `web/undo.ts`'s offers. Fixed now: `action` passes straight through to
 * `showFlash`, which hands it to `Flash.tsx` as a first-class prop — a nested
 * `Text` inside the message, not a string to parse. `web/undo.ts` (two
 * offers) and `web/app/mine/childMoveUndo.ts` both go through THIS function
 * now — the one door both callers reach the store's `action`/id through —
 * see each file's own docblock for what it does with the id afterwards.
 *
 * ⚠️ PRESSING THE ACTION DOES NOT DISMISS THE TOAST ON ITS OWN — `Flash.tsx`'s
 * own docblock has the full receipt (`@piju/ui` itself stops the press from
 * bubbling, by construction). That is why this function hands back an id at
 * all: each caller decides, explicitly, with `dismissFlash` below.
 *
 * ⚠️ `options` IS THE CORNER AND THE DURATION, AND IT IS ON THIS FUNCTION
 * ALONE. `flash()` above is the two-argument convenience every screen that
 * only has a sentence to say already uses; this is the full door — the one
 * that already carries an `action` and already hands back an id — so a React
 * caller that wants a toast somewhere other than bottom-centre, or on screen
 * for something other than the store's own six seconds, asks here. Both parts
 * of `options` default in `showFlash` (see `FlashOptions`), so every existing
 * call of this function is unchanged.
 *
 * ⚠️ AND IT IS NOT THE DOOR THE FOURTEEN VANILLA CALLERS USE. They reach the
 * same store through `window.TasksFlash.say`, which speaks UIkit's own `pos`/
 * `timeout` on purpose — see `chrome/flashStore.ts`'s own docblock for why
 * that vocabulary stops at the shim and never reaches this file.
 */
export function flashSay(message: string, status?: string, action?: FlashAction, options?: FlashOptions): number {
  return showFlash(message, status, action, options);
}

/**
 * Take one toast off the stack, by the id `flashSay`/`showFlash` handed
 * back — a caller's own press, or a write that has landed and left nothing
 * to retry. THIS is the explicit half `Flash.tsx`'s own docblock describes:
 * pressing an `action` never does this on its own, so a caller that wants it
 * gone calls this itself. `web/undo.ts`'s `offer()` calls it the instant the
 * action is pressed (vanilla parity — UIkit closed on any click inside its
 * own notification); `web/app/mine/childMoveUndo.ts` calls it once the write
 * it started has actually landed, or once a newer offer has superseded this
 * one — see that file's own docblock.
 */
export function dismissFlash(id: number): void {
  dismissFlashRecord(id);
}

/**
 * Stand one toast's own action down while the press it started is in flight,
 * and put it back if that write is refused — by the same id `flashSay` hands
 * back, through the same one door.
 *
 * Only `web/app/mine/childMoveUndo.ts` has an in-flight window to show: it is
 * the one caller whose toast deliberately STAYS on screen for the round trip
 * (it is that move's retry surface), so it is the one caller whose action can
 * be pressed again while the first press is still unanswered. `web/undo.ts`
 * dismisses its toast on press, so there is nothing left to grey out and it
 * must not ask for this — see both files' own docblocks.
 *
 * ⚠️ `false` HAS NO CALLER TODAY, AND THAT IS NOT AN OVERSIGHT. Every way out
 * of that file's round trip either dismisses the toast (the write landed) or
 * replaces it with a fresh one (the write was refused, and the retry wants
 * its 6s timer restarted anyway) — so the flag is cleared by the record
 * going away, never by being un-set. The polarity is here because a flag
 * setter that can only be set is a trap for the next caller, not because
 * this one needs it; see `childMoveUndo.ts`'s own refusal branch.
 */
export function setFlashActionBusy(id: number, busy: boolean): void {
  setFlashActionBusyRecord(id, busy);
}

/**
 * The lightbox, if there is anything on the page to draw it with.
 *
 * ⚠️ THE MODULE ITSELF IS LOADED DYNAMICALLY, NOT BY THIS FILE — mirrors
 * `web/cheer/load.ts`'s `cheer()`. `web/filePreview.ts` is a module that
 * writes `window.TasksFilePreview` once, at module scope; Files' own mount
 * effect imports it (client only, `.catch(() => {})`), the same way Focus
 * loads the cheer. This function only reads what that import left and never
 * imports the module itself; calling it before that import has run simply
 * answers `undefined`.
 *
 * ⚠️ UNDEFINED MEANS NO LIGHTBOX, NEVER A THROWN CALL. A page shipped without
 * the module (a slow connection, a script blocked) must fall back to a plain
 * download rather than crash; every call site optional-chains this seam's
 * return rather than assuming it exists.
 */
export function filePreview(): FilePreview | undefined {
  return seams().TasksFilePreview;
}

/**
 * Which space the page under this screen is about, or `null` where it is about
 * more than one.
 *
 * ⚠️ `Number()`, AND `null` RATHER THAN `NaN` — `renderSpace()`'s own comment
 * (`task-drawer.js:3983-3985`): *"the pages that set it write an integer, but
 * undefined must read as 'this page is about no one space', not as NaN ===
 * anything."* `0` is not a space id either, and reads the same way.
 *
 * ⚠️ FRESH ON EVERY CALL, NEVER CACHED. On an Inertia document this global
 * outlives a visit: the panel opens over Home, over a board and over search
 * without the page reloading, and a value read once at mount would answer for
 * whichever screen happened to be up first.
 */
export function pageSpaceId(): number | null {
  const raw = Number(seams().TASKS_SPACE_ID);

  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

/**
 * Leave an "Undo" offer for the next document load, right after a delete
 * this screen is about to navigate away from.
 *
 * ⚠️ THE MODULE ITSELF IS LOADED BY THE CALLER, NOT BY THIS FILE — mirrors
 * `filePreview()`/`richEditor()` exactly. `false` (no module on the document,
 * storage refused it, a bad id) means no offer follows the delete; the
 * delete itself has already happened either way, so this is one more
 * optional read, never a thrown call.
 */
export function rememberTaskUndo(taskId: number | string): boolean {
  return seams().TasksTaskUndo?.remember(taskId) ?? false;
}

/**
 * Say that this task's change has not left the machine.
 *
 * ⚠️ THE HALF `list-inline.js:900-924` DOES **AFTER** THE GREEN FLASH, and the
 * comment there is the whole reason this seam exists: *"A ROW SHOWING A VALUE
 * THAT IS STILL ON THIS MACHINE SAYS SO. Flashed green and otherwise
 * indistinguishable from a saved row is the lie this whole feature exists to
 * prevent — somebody closes the laptop on it."* A React row draws its own mark
 * from a `pending` prop; this marks every OTHER element on the same document
 * drawing the same task, which is what `markPendingTask()` is for.
 *
 * ⚠️ ABSENT MEANS NO MARK, NEVER A THROWN CALL — the same contract `dueLabel()`
 * and `filePreview()` keep. What stood here added that the module *returns
 * before publishing these five helpers* on a page with no
 * `document.addEventListener` — true of the IIFE, false of the port, which
 * publishes all sixteen from module scope with no outbox behind them.
 */
export function markTaskPending(taskId: number | string): void {
  seams().TasksOffline?.markPendingTask?.(taskId);
}

/** `offline-outbox.js:164`'s own event name, a literal at both ends exactly as `tasks:view-redrawn` is. */
const OUTBOX_CHANGED = 'sentient:outbox-changed';

/**
 * Call back when the outbox has emptied — every held write has landed.
 *
 * ⚠️ THE OTHER HALF OF `markTaskPending()`, AND `web/offline/offline.ts:1868-1935` OWNS
 * THE RULE: *"THE QUEUE EMPTIED, SO THE MARKERS ARE LIES. Cleared here rather
 * than per-entry on purpose: an entry knows the URL it was, not the rows on
 * screen drawn from it, and the queue reaching zero is the one moment when
 * EVERY marker is stale at once."* That file's own `clearPending()` takes the
 * class off the DOM twins; a React screen holding the same fact in state has
 * to hear the same moment, and this is how.
 *
 * ⚠️ A DOCUMENT EVENT, NOT A `window.Tasks*` GLOBAL, which makes it the one
 * subscription in this file. It is here for the reason everything else is: so
 * a component never touches `document` itself. `pending`/`parked` are read
 * exactly as `web/offline/offline.ts` reads them — anything truthy in either
 * means the queue is still holding something.
 *
 * @returns the unsubscribe, for an effect's own cleanup.
 */
export function whenOutboxSettles(onSettled: () => void): () => void {
  const listener = (event: Event): void => {
    const detail = (event as CustomEvent<{ pending?: number; parked?: boolean }>).detail ?? {};

    if (detail.pending !== undefined && detail.pending !== 0) return;

    if (detail.parked === true) return;

    onSettled();
  };

  document.addEventListener(OUTBOX_CHANGED, listener);

  return () => document.removeEventListener(OUTBOX_CHANGED, listener);
}

/**
 * A pasted address in a name box, if the module that understands one is here.
 *
 * ⚠️ READ AT PASTE TIME, NEVER AT WIRE TIME — `task-drawer.js:13940-13953`'s
 * rule for the same module, restated: the helper is looked up when the paste
 * happens rather than captured when a handler is bound, so a document whose
 * layout entry has not finished evaluating simply keeps the paste as a plain
 * paste and the next one works.
 */
export function linkTitle(): TasksLinkTitle | undefined {
  return seams().TasksLinkTitle;
}

/**
 * Open the task panel on `taskId` — work-surfaces page 10 stage 2's React
 * panel, not the vanilla drawer. `taskId` is written to `taskPanelStore.ts`
 * synchronously, in this tick; `TaskPanelHost` (mounted once by `Shell`)
 * subscribes to that store and fetches `/items/{taskId}` itself.
 *
 * ⚠️ IT NO LONGER AWAITS, AND THIS DOCBLOCK USED TO FORBID EXACTLY THAT — "IT
 * AWAITS. Do not 'optimise' this into a fire-and-forget." That rule guarded a
 * real bug shape: calling `TasksDrawer.open()` before `loadDrawer()`'s chunk
 * had resolved was a first-click no-op, because the vanilla module was not on
 * `window` yet. Stage 2 retires the reason, not just the rule — nothing here
 * calls into `TasksDrawer` any more, so there is no import to race and
 * nothing left for an await to protect. A reviewer who reads this function as
 * a fire-and-forget under a docblock that still forbade one would be right to
 * file it; the docblock is the thing that was wrong, so it is rewritten
 * rather than left to contradict the code beside it.
 *
 * ⚠️ `void loadDrawer()` STAYS, AND IT IS A WARM-UP, NOT A DEPENDENCY.
 * `filePreview()` reads `window.TasksFilePreview`, a global only
 * `loadDrawer()`'s chunk puts on the document, and `Home.tsx`'s `onOpenFile`
 * calls `filePreview()?.showRow?.(row)` with no loader of its own — it has
 * always leaned on an earlier `openDrawer()` having warmed that chunk in.
 * Dropping this call entirely would make "open a file from Home" silently do
 * nothing on a page where nothing had opened the panel first. It is not
 * awaited because the panel itself does not need it — `TaskPanelHost` never
 * touches `TasksDrawer` — so a slow or failed chunk (`loadDrawer()` swallows
 * its own failure) must not hold up the panel opening.
 */
export function openDrawer(taskId: number | string): void {
  // ⚠️ THE WARM-UP FIRST AND UNAWAITED, then the store write in this same
  // tick. Ordering the two the other way round would be equally correct;
  // this order matches the docblock above, which is the one a reader hits
  // first.
  void loadDrawer();

  openTaskPanel(taskId);
}

/**
 * Shut it, because the screen that could open it is going away.
 *
 * ⚠️ CALLED FROM A LAYOUT EFFECT'S CLEANUP, NEVER A PASSIVE ONE. A leaving
 * page's passive cleanup runs AFTER the arriving page's layout effects, so a
 * passive cleanup would leave the panel on screen for a frame over the next
 * page. This repository has already paid for that once, with `document.title`.
 *
 * ⚠️ AND NOT `router.on('navigate')`. `Flyout.tsx:23-26` records the rule: the
 * thing that owns the state closes it itself; a global subscription would be a
 * second answer to a question a component can answer locally.
 */
export function closeDrawer(): void {
  // ⚠️ THE STORE, NOT `window.TasksDrawer` — stage 2 is on. Nothing here
  // reaches for the vanilla module: on an Inertia document `task-drawer.js`
  // used to early-return before it ever assigned `.close`, so calling it
  // would have been a no-op that looked like a close. Round 5 (2026-09-18)
  // deleted the file outright; `window.TasksDrawer.close` is `TaskPanelHost
  // .tsx`'s now (see its own docblock), and this function still goes through
  // the store rather than that global for the same reason as always — the
  // thing that owns the state closes it itself.
  closeTaskPanel();
}

/**
 * Open the task row menu, for a row a React screen drew.
 *
 * ⚠️ THIS EXISTS BECAUSE A `Pressable` EATS ITS OWN CLICK.
 * `react-native-web`'s `PressResponder.onClick` calls `stopPropagation()`
 * unconditionally on every non-disabled `Pressable`, BEFORE it decides whether
 * an `onPress` is even wired — so `web/menu/row.ts`'s delegated
 * `[data-row-menu]` listener, which is how every Blade ⋯ opens this menu, can
 * never see a press on a Tier A one. Measured on the running page: the click
 * reaches `document` in the capture phase and never in the bubble phase, and
 * no panel is appended. Leaving the button as markup and letting the module
 * delegate — which the row's own docblock argued for, on the right grounds —
 * simply does not work. So the bridge is inverted: React owns the press and
 * calls the module's opener directly.
 *
 * ⚠️ THAT USED TO READ "exactly as it does for `TasksDrawer.close`", and it no
 * longer does. `closeDrawer` (above) called straight into `window.TasksDrawer
 * .close` before work-surfaces page 10 stage 2; today it calls `closeTaskPanel()`
 * on the task-panel store directly and never touches a global at all — see
 * `closeDrawer`'s own docblock. `openRowMenu` still is the inverted-bridge
 * shape (a React press reaching into a vanilla module's own opener because
 * `Pressable` ate the click before the module's delegated listener could), it
 * is just no longer paired with a sibling that reasons the same way, so the
 * comparison is retired rather than left pointing at code that moved.
 *
 * ⚠️ IT IS NOT ASYNC, UNLIKE `openDrawer`. `web/menu/row.ts` rides in the layout's
 * own bundle on every document in the product, so there is nothing to fetch —
 * this is `dueLabel()`/`filePreview()`'s pattern, not `openDrawer`'s.
 *
 * ⚠️ AND IT MEASURES NOTHING. The caller hands the element and the point,
 * because deciding WHERE a menu belongs is a question about a document and
 * this file answers questions about globals.
 */
export function openRowMenu(element: Element, at: { x: number; y: number }): void {
  seams().TasksMenu?.openMenu?.(element, at);
}

/**
 * Open the row menu for a PLANNER BACKLOG row, for a row a React screen drew.
 *
 * ⚠️ IT IS NOT `openRowMenu` WITH A DIFFERENT ELEMENT. The two open the same
 * panel from two different lists, and which one a row gets is decided by the
 * OPENER, not by what the row carries: `openMenu()` reads `stateOf()` (a
 * task's, keyed on `data-task-id`) and `openPlanMenu()` reads `planStateOf()`
 * (a backlog row's, keyed on `data-plan-task`). A planner backlog row
 * deliberately carries the second spelling and never the first — twenty other
 * modules bind `data-task-id`, which is `plan.blade.php`'s own top-of-file
 * warning — so `openMenu()` on one hits its `if (!current.id)` guard
 * (`web/menu/row.ts:3180`) and returns having drawn nothing. `/plan` called it
 * that way until this seam existed, and the backlog's ⋯ was silent.
 *
 * ⚠️ THE INVERSION IS `openRowMenu`'s, FOR `openRowMenu`'s REASON — a
 * `Pressable` stops its own click before the module's delegated listener can
 * see it. See that function's own docblock; nothing about this one is new
 * except which list is filled.
 */
export function openPlanRowMenu(element: Element, at: { x: number; y: number }): void {
  seams().TasksMenu?.openPlanMenu?.(element, at);
}

/**
 * Open the row menu for a TIME BLOCK, for a block a React screen drew.
 *
 * ⚠️ IT IS NOT `openRowMenu` WITH A DIFFERENT ELEMENT, and the reason is
 * `openPlanRowMenu`'s exactly: which list a press gets is decided by the
 * OPENER, never by what the element carries. A block carries `data-block-id`
 * and deliberately never `data-task-id` — `web/menu/row.ts`'s `BLOCK_TARGETS`
 * says why, and twenty other modules bind the second — so `openMenu()` on one
 * reaches its `if (!current.id)` guard and returns having drawn nothing. Home's
 * Today card called nothing at all rather than call that, which was the right
 * refusal: this is the door it was waiting for.
 *
 * ⚠️ THE INVERSION IS `openRowMenu`'s, FOR `openRowMenu`'s REASON — a
 * `Pressable` stops its own click before the module's delegated listener can
 * see it. See that function's own docblock; nothing here is new except which
 * list is filled.
 *
 * ⚠️ `element` IS THE ROW OR CHIP, NEVER THE ⋯. `blockStateOf()` reads
 * `data-block-id`, `data-block-open`, `data-block-focus`, `data-block-task`,
 * `data-block-task-do`, `data-block-recurrence` and `data-block-repeat` off
 * whatever it is handed; the button carries none of them.
 */
export function openBlockRowMenu(element: Element, at: { x: number; y: number }): void {
  seams().TasksMenu?.openBlockMenu?.(element, at);
}

/**
 * Open the row menu for a GOOGLE CALENDAR MEETING, for a chip or row a React
 * screen drew.
 *
 * ⚠️ THE SAME THREE NOTES AS `openBlockRowMenu` ABOVE, one identity along: a
 * meeting carries `data-event-id` and never `data-task-id`, `eventStateOf()`
 * reads that and `data-event-url`/`data-event-hidden` off the element rather
 * than off the ⋯, and the inversion is `openRowMenu`'s.
 *
 * ⚠️ AND RIGHT-CLICK DOES NOT NEED THIS — it never did. `web/menu/row.ts`'s
 * own `contextmenu` listener resolves `EVENT_TARGETS` itself and
 * `onContextMenu` is the one gesture `PressResponder` lets through. This is
 * the ⋯'s door, and the ⋯ is what a finger has.
 */
export function openEventRowMenu(element: Element, at: { x: number; y: number }): void {
  seams().TasksMenu?.openEventMenu?.(element, at);
}

/**
 * Open the note row's menu, for a note row a React screen drew.
 *
 * ⚠️ THE SAME INVERSION, FOR THE SAME REASON — see `openRowMenu`. What differs
 * is that a note row's RIGHT-CLICK menu already worked: `onContextMenu` is not
 * one of the events `PressResponder` stops, so the module's `contextmenu`
 * listener reached the row and the ⋯ beside it did nothing. One way in worked
 * and the visible one did not.
 *
 * ⚠️ THREE ARGUMENTS, BECAUSE THE MODULE TAKES THREE. See `TasksNoteMenu`.
 */
export function openNoteMenu(row: Element, x: number, y: number): void {
  seams().TasksNoteMenu?.open?.(row, x, y);
}

/**
 * Duplicate a note, move it to another space, or turn it into a task — from the
 * note editor's own ⋯, which has the note's id and a point and no row.
 * `(x, y)` is where the space picker opens; the other two ignore it.
 */
export function noteAct(verb: 'duplicate' | 'space' | 'task', id: number, x: number, y: number): void {
  seams().TasksNoteMenu?.act?.(verb, id, x, y);
}

/**
 * Open the quick search dialog over the page the reader is on.
 *
 * ⚠️ THE SAME INVERSION AS `openRowMenu`, FOR A DIFFERENT REASON. Nothing eats
 * the click here — the chrome's Search row is an Inertia `<Link>`, and Inertia
 * answers the press itself, so the vanilla driver's own `a[href="/search"]`
 * document listener stood down on `defaultPrevented` and the row simply
 * navigated. React owns the press; this is the door it calls. (That listener
 * went with `web/searchModal.ts` in round 4b-i — the overlay is React and has
 * no href to intercept — so this seam is now the ONLY way in besides the `S`
 * key.)
 *
 * ⚠️ IT SAYS WHETHER IT OPENED, AND THE CALLER MUST HONOUR THAT. `false` — no
 * host mounted, no words to draw with, an older deploy — means the press was
 * never claimed and the link has to be left alone to be a link. Suppressing a
 * navigation for a dialog that did not appear is a Search row that does
 * nothing.
 *
 * ⚠️ IT IS NOT ASYNC. The store rides in the chrome's own bundle on every
 * document in the product, so there is nothing to fetch — `openRowMenu`'s
 * pattern, not `openDrawer`'s.
 */
export function openSearchModal(): boolean {
  return seams().TasksSearchModal?.open?.() === true;
}

/**
 * The quick-add box's opener, once `web/chrome/QuickAddHost.tsx` is on the
 * document. See `TasksQuickAdd`'s own docblock for why `open` may still be
 * absent and for what this replaces — a caller does `quickAdd()?.open(seed)`,
 * exactly the `dueLabel()`/`richEditor()`/`filePreview()` shape.
 */
export function quickAdd(): TasksQuickAdd | undefined {
  return seams().TasksQuickAdd;
}

/**
 * The "Plan with AI" window's opener, once `PlanWithAiHost` has mounted. See
 * `TasksPlanWithAi`'s own docblock for the gate it shares with
 * `quickAdd.aiAssist` on the wire — a caller does `planWithAi()?.open()`.
 *
 * ⚠️ THE VANILLA BRANCH CAN NOW ONLY BE TAKEN THROUGH REACT'S OWN PUBLICATION,
 * and it is kept for one reason: the host publishes from an effect, so the
 * global is absent on the first commit of a screen and the fallback below is
 * what answers a masthead pressed in that window. Deleting the branch would be
 * a rewire of the host, not a simplification here.
 */
export function planWithAi(): TasksPlanWithAi | undefined {
  const vanilla = seams().TasksPlanWithAi;
  if (vanilla?.open !== undefined) {
    return vanilla;
  }

  return {
    open: (boardId?: number) => openPlanWithAi(boardId),
  };
}

/**
 * The formatted box, if this document has fetched it yet.
 *
 * ⚠️ THE MODULE ITSELF IS LOADED BY `web/richEditor.ts`, NOT BY THIS FILE —
 * mirrors `dueLabel()` and `filePreview()` exactly. `rich-editor.js` is a
 * side-effect script that writes `window.TasksRichEditor` once; the notes
 * container's own mount effect awaits `loadRichEditor()` and only then reaches
 * for this. Calling it before that import has settled simply answers
 * `undefined`.
 *
 * ⚠️ UNDEFINED MEANS PLAIN PROSE, NEVER A THROWN CALL. A pane shipped without
 * the module (a slow connection, a blocked script) must still show the note the
 * server rendered into the box; every call site optional-chains this seam's
 * return rather than assuming it exists.
 */
export function richEditor(): TasksRichEditor | undefined {
  return seams().TasksRichEditor;
}

/**
 * Wire one surface that saves itself, if the layout's `liveSave.ts` is there.
 *
 * ⚠️ IT IS NOT ASYNC, UNLIKE `openDrawer`. `web/liveSave.ts` rides in
 * `app-layouts-admin-3.js` on every document in the product, so there is
 * nothing to fetch — this is `dueLabel()`/`filePreview()`'s pattern, and the only
 * reason it is a function rather than a getter is that `wire()` is the whole of
 * what a caller wants.
 *
 * ⚠️ `undefined` MEANS NO AUTOSAVE, AND THE PANE STILL WORKS. A note is
 * server-rendered prose in a box, which stays perfectly readable — the same
 * bargain `notes.js` struck at its own `!window.TasksLiveSave` guard. A page
 * that does less, never a page that lies about having saved.
 */
export function liveSave(options: LiveSaveOptions): LiveSave | undefined {
  return seams().TasksLiveSave?.wire(options);
}

/**
 * Register one drag engine over one container.
 *
 * ⚠️ THE MODULE IS FETCHED BY THE CALLER FIRST — `web/noteDrag.ts` imports
 * `./drag/engine` and only then calls this, the same shape `richEditor()`
 * keeps with `web/richEditor.ts`. `web/drag/engine.ts` is not one of the
 * layout's, so this answers nothing at all on a document that has not asked for
 * it, and a list whose rows simply cannot be picked up is the right failure for
 * a blocked script.
 *
 * ⚠️ AND THERE IS NO WAY TO UNREGISTER ONE. See `TasksDrag` above and
 * `web/noteDrag.ts`'s own `WeakSet`.
 */
export function enableDrag(options: DragOptions): void {
  seams().TasksDrag?.enable?.(options);
}

/**
 * The words a date is said in, once `web/dueLabel.ts` is on the document.
 *
 * ⚠️ THE MODULE IS LOADED BY `web/app/schedule/load.ts`'s `loadDueLabel()`,
 * NOT BY THIS FILE — mirrors `richEditor()`/`filePreview()`. But "undefined
 * until `loadDrawer()` resolves" WAS ALREADY TOO STRONG BEFORE THE PORT and
 * is not repointed: `pages/app-layouts-admin-5.js` imports it too, and
 * `app/layouts/admin.blade.php` `@vite`s that entry unconditionally, Inertia
 * pages included. What nobody may assume is the ORDER of that entry against
 * a screen's first render — hence the await, and the optional chain besides.
 *
 * ⚠️ NO `lateBy()`. See `DueLabel`'s own docblock: it was never a member of
 * this module, and typing it here from a contract's say-so rather than from
 * `web/dueLabel.ts:204-209`'s own object would have been the same mistake.
 */
export function dueLabel(): DueLabel | undefined {
  return seams().TasksDueLabel;
}

/**
 * The schedule picker's arithmetic, once `web/schedule/picker.ts` is on the
 * document — the pure half only.
 *
 * ⚠️ THE MODULE ITSELF IS LOADED BY `web/app/schedule/load.ts`'s
 * `loadSchedulePicker()`, NOT BY THIS FILE — mirrors `richEditor()`/`filePreview()`.
 * ⚠️ AND THE REASON IT HAD TO BE LOADED THROUGH `loadDrawer()` IS GONE.
 * This paragraph read: "`web/schedule/picker.ts:267` captures
 * `window.TasksAgenda` AT LOAD, so a picker evaluated without `agenda.js`
 * already on the document throws on its first minute sum — `web/drawer.ts`'s
 * fourteen keep that order already, and `web/app/schedule/load.ts` imports no
 * module of its own for exactly that reason." `resources/js/app/agenda.js` has
 * been deleted and the picker imports `ui/app/mine/agendaCalc.ts` directly, so
 * that module is now correct however it is reached. `loadDrawer()` is still
 * the only door — the picker's live half needs the ecosystem `loadDrawer()`
 * puts on the document (twelve modules now, not fourteen: round 5, 2026-09-18,
 * deleted `task-drawer.js` itself — see `web/drawer.ts`'s own docblock for
 * what that leaves), and `web/app/schedule/load.ts` still imports no module
 * of its own — but the ORDER within that list no longer carries this
 * particular rule, and a future reader chasing "why must agenda.js come
 * first" should stop here.
 *
 * ⚠️ B4 — `repeatLabel` AND `chipSummary` ARE PRE-BOUND HERE, not left for a
 * caller to wire. The real module calls its translator as
 * `(key, fallback, params)`; `web/t.ts`'s `t` is `(key, params?)`. Handing `t`
 * to either raw member reproduces `4539c8c`'s bug — the fallback string lands
 * in the `params` slot and `repeat_weekly_on`'s `:day` is never replaced, so
 * the reader sees the literal "Every week (:day)". The adapter below drops the
 * fallback and forwards `params` to `t`, which is exactly what the module's
 * OWN default translator does when no `translate` is given at all
 * (`web/schedule/picker.ts:1423-1431`) — this seam simply makes that the only
 * path a caller can reach, by leaving the three-argument shape off
 * `SchedulePicker` entirely. See `ScheduleTranslate`'s docblock and
 * `home-props-contract-rev3.md` §B4.
 */
export function schedulePicker(): SchedulePicker | undefined {
  const raw = seams().TasksSchedulePicker;

  if (raw === undefined) return undefined;

  const bound: ScheduleTranslate = (key, _fallback, params) => t(key, params);

  return {
    ...raw,
    repeatLabel: (rule, dueYmd) => raw.repeatLabel(rule, dueYmd, bound),
    chipSummary: (draft, today) => raw.chipSummary(draft, bound, today),
  };
}

/**
 * The elapsed-time and banking arithmetic, once `web/runChip.ts` is on the
 * document — the pure half only.
 *
 * ⚠️ THE MODULE ITSELF IS LOADED ELSEWHERE, NOT BY THIS FILE — mirrors
 * `richEditor()`/`filePreview()`. `web/runChip.ts` is not one of `loadDrawer()`'s
 * twelve (its pure half needs nothing from that ecosystem) and this page
 * loads it through its own container, not through `web/app/schedule/load.ts`.
 *
 * ⚠️ UNDEFINED MEANS NO CLOCK, NEVER A THROWN CALL. `web/runChip.ts`'s live half
 * still never binds on an Inertia Home — see `RunChip`'s own docblock — but
 * that takes a deliberate naming choice in `RunPresence.tsx`, not only the
 * absence of a Blade template; a React `RunPresence` mounts on this page too.
 * Either way, this is the ordinary "not loaded yet" absence every other
 * getter in this file already tolerates, not a special case.
 */
export function runChip(): RunChip | undefined {
  return seams().TasksRunChip;
}

/**
 * Put the keyboard cursor on a row that was clicked.
 *
 * ⚠️ THE INVERTED-BRIDGE PATTERN, THE SAME SHAPE `openRowMenu` ALREADY IS —
 * `PressResponder.onClick`'s unconditional `stopPropagation()` is why a
 * delegated `click` listener can never see a press on a `Pressable`, so React
 * owns the press and calls the module's door instead of the module
 * delegating to a row it cannot hear.
 *
 * ⚠️ DOUBLE-OPTIONAL, DELIBERATELY. `TasksRowCursor` itself may not be on the
 * document (nobody has called `web/rowCursor.ts`'s `loadRowCursor()` yet), and
 * `putOn` may not exist on it even when it is — see `TasksRowCursor`'s own
 * docblock: it lands past the module's own DOM guard. Either absence is
 * silent; ↑/↓ and Enter keep working regardless, because the module's own
 * keyboard path never calls this.
 */
export function putCursorOn(row: Element): void {
  seams().TasksRowCursor?.putOn?.(row);
}

/**
 * Tick or untick one task through `web/completeToggle.ts`'s own door.
 *
 * ⚠️ `done` IS THE STATE BEING ASKED FOR, not the one being left — a caller
 * passes `true` to complete and `false` to reopen, which is what the module
 * reads off a real box after the browser has already flipped it.
 *
 * ⚠️ AND THE MODULE HAS TO BE ON THE DOCUMENT FIRST. Call
 * `web/complete.ts`'s `loadComplete()` before this — a press that arrives
 * before the fetch settles finds no door and is silently dropped, which is
 * exactly what the guard below does rather than throwing under the reader.
 */
export function toggleComplete(node: Element, done: boolean): void {
  seams().TasksComplete?.toggle?.(node, done);
}
