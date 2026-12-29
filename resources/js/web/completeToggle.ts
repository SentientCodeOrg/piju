/**
 * Ticking a task off, from the view you are reading it in.
 *
 * ⚠️ THE ACT THIS FILE IS FOR, and until now no view had a control for it.
 * Closing a task meant a right-click, a long-press or opening the drawer —
 * three gestures for the thing readers do here more than anything else. The
 * drawer's own sub-task list has had a box per row since it was written; the
 * board and the list drew the same tasks and offered nothing.
 *
 * ⚠️ ONE FILE FOR EVERY VIEW, bound to the DOCUMENT. The board's cards, the
 * list's rows and its sub-task rows are the same act on the same endpoint, and
 * the alternative was a copy inside board-dnd.js and another inside
 * list-inline.js — both of which return early on a page whose order refuses
 * dragging, which is exactly how the indent and outdent buttons came to be
 * drawn on sorted lists with nothing behind them.
 *
 * ⚠️ AND NOT GATED ON A PAGE-WIDE FLAG. Whether a box is drawn at all is the
 * server's answer, per task: the partials draw one only where the reader may
 * act, so a page with no boxes gets a listener that never fires.
 *
 * Pure helpers hang off window.TasksComplete for the Node tests.
 *
 * ⚠️ PORTED FROM `resources/js/app/complete-toggle.js`, WHICH IS DELETED. A
 * LIFT, not a rewire: `task-drawer.js` read `window.TasksComplete` at use time
 * for `setBlocked` (`:1662`), `refreshParentCount` (`:5575`, `:7221`) and
 * `plural` (`:13207`) — `delete-dialog.js:52` read `plural` too, until phase 8
 * part 2b round 4a, 2026-09-17 deleted that file; `web/chrome/
 * DeleteDialogHost.tsx`, its React replacement, does not call this global at
 * all. Round 5 (2026-09-18) deleted `task-drawer.js` too, and nothing vanilla
 * reads `window.TasksComplete` any more — `web/seams.ts`'s `toggleComplete()`
 * is the only reader left. It reaches for the global not because it cannot
 * import (it is a TypeScript module and could), but because
 * `web/completeToggle.ts` is lazily fetched — `web/complete.ts`'s
 * `loadComplete()` — and is not on an Inertia document until that has run
 * (see `seams.ts`'s own `TasksComplete` docblock). The global stays for that
 * reason now, not the vanilla one.
 *
 * ⚠️ AND IT IS `completeToggle.ts` RATHER THAN `complete.ts`, WHICH IS NOT A
 * PREFERENCE. `web/complete.ts` — the memoised `import()` three React screens
 * call — keeps its path: `BoardHost.tsx:142`, `ListHost.tsx:46` and
 * `screens/App/Home.tsx:76` all import it by name, and `web/seams.ts` cites it
 * twice. That rules out this file taking that stem. It also rules out
 * `web/complete/`: `EveryViteEntryExistsTest`'s own resolver answers a
 * directory specifier with `index.*` and NOTHING ELSE (`:346-360`), so a
 * `complete/` directory beside `complete.ts` would make the loader unreachable
 * to its orphan walk — measured on `web/rowCursor/` in `73f499ed` and paid for
 * there. A flat camelCase stem beside `web/dueLabel.ts` and `web/linkTitle.ts`
 * is what every other Phase 8 port has taken.
 */

import { offerCompleteChildren } from './undo';

/**
 * The product's own strings, published by resources/js/lang/store.js when the
 * layout's locale entry runs.
 *
 * ⚠️ NO ENGLISH FALLBACK: a key with no translation comes back AS THE KEY,
 * exactly as `__()` answers on the server. The layer this replaces took a
 * fallback, so a string that resolved to nothing produced a plausible English
 * sentence and looked like a working feature -- which is what it had been doing
 * for every string, on every page, in every locale, because `window.t` was
 * defined nowhere here.
 *
 * ⚠️ A BARE `PijuT`, NOT `window.PijuT`, AND READ ONCE. Same object in a
 * browser, and the bare name is what `tests/js`'s harnesses can resolve under
 * `new Function(source)`. Reading it once at module scope is load-bearing
 * there too: `tasks-drawer-merge.test.mjs`'s `withStrings()` installs its map
 * AROUND the evaluation and takes it away again before the assertion, so a
 * translator looked up per call would find the real English strings instead.
 * That is why this is not `web/t.ts`'s `t()`.
 */
declare const PijuT: undefined | ((key: string, params?: Record<string, string | number>) => string);

/**
 * The seams this file publishes to and reads off `window`.
 *
 * ⚠️ `declare global` RATHER THAN A LOCAL CAST, and the reason is textual as
 * much as typed. Three separate node tests read THIS FILE as text and look for
 * the reads by name: `tasks-drawer-merge.test.mjs:92` for
 * `window.TasksComplete.plural = plural;`, `tasks-offline.test.mjs:278` for
 * `window.TasksOffline.markPending` and `tasks-view-refresh.test.mjs:600` for
 * `window.TasksViewRefresh.redrawOrReload()` — the last of which also asserts
 * that `window.TasksViewRefresh.redraw()` does NOT appear. A `host().…` cast
 * would spell all three differently and every one of those guards would go
 * quietly blind.
 *
 * ⚠️ `TasksFlash` AND `TasksConfirm` ARE NOT HERE, AND NOT BY CHOICE.
 * `web/noteMenu.ts:102-134` already declares both for the whole program —
 * TypeScript allows one declaration of a global — under shapes that name
 * `set` and an `ask` without a `body`, neither of which is what this file
 * calls. They are read through the two local casts below instead, exactly as
 * `web/settings/capture.ts` reads `UIkit` — `web/planWithAi.ts:92` did too,
 * the same way, before round 6 (2026-09-18) deleted that file.
 *
 * ⚠️ AND EVERY MEMBER IS OPTIONAL, because every one of them is a separate
 * module a document can be served without.
 */
declare global {
  interface Window {
    /** Published at the foot of this file — see `CompleteApi`. */
    TasksComplete?: CompleteApi;
    /**
     * `resources/js/app/view-refresh.js:338-341`'s own object.
     *
     * ⚠️ `redrawOrReload` AND NOT `redraw`. The ladder decides between the two
     * and this file must not keep a second copy of that decision — which is
     * what `tasks-view-refresh.test.mjs`'s caller test pins by name.
     */
    TasksViewRefresh?: { redrawOrReload(): void };
    /** `resources/js/web/offline/offline.ts:1973`'s own export. */
    TasksOffline?: { markPending(item: Element): void };
  }
}

/**
 * `window.TasksComplete` — what this file puts on the window, and when.
 *
 * ⚠️ EVERY MEMBER OPTIONAL, WHICH IS THE ASSIGNMENT ORDER WRITTEN DOWN. The
 * three pure helpers land before the DOM guard and the other four land after
 * it, so a document with no `addEventListener` carries the three and not the
 * rest — which is what `web/seams.ts`'s `TasksComplete` describes when it
 * spells `toggle` optional on an already-optional object, and what
 * `tasks-list-controls.test.mjs` stood a document up without listeners to
 * prove.
 */
export interface CompleteApi {
  actionFor?: typeof actionFor;
  progress?: typeof progress;
  toggle?: typeof toggle;
  refreshParentCount?: typeof countUnder;
  plural?: typeof plural;
  setBlocked?: typeof setBlocked;
  shiftBlocked?: typeof shiftBlocked;
}

/**
 * What `flip()` wants off the control it is handed — and the whole reason
 * `toggle()`'s shim exists, since a Tier A row answers four of these six
 * itself and cannot answer `checked` or `disabled` at all.
 *
 * A real `<input type="checkbox">` satisfies it; so does the shim.
 */
interface FlipBox {
  checked: boolean;
  disabled: boolean;
  title: string;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  closest(selector: string): Element | null;
}

/**
 * The Tier A control `toggle()` is handed, through a shape that admits the
 * member the guard tests for.
 *
 * ⚠️ `lib.dom` DECLARES `getAttribute` ON EVERY `Element`, which makes
 * `typeof node.getAttribute !== 'function'` unwritable against the ambient
 * type — the same narrowing `web/cursor/row.ts`'s `MaybeControl` explains. The
 * check is the behaviour: a React row hands over whatever its `ref` gave it,
 * which is not necessarily an element at all.
 */
type MaybeControl = {
  getAttribute?: unknown;
};

/**
 * The same control once the guard above has passed.
 *
 * ⚠️ NON-OPTIONAL, AND THE RUNTIME GUARANTEE IS THE DOM ITSELF: a node
 * carrying `getAttribute` carries `setAttribute`, `closest` and `title` with
 * it. `title` is the one `lib.dom` puts on `HTMLElement` rather than
 * `Element`, and every drawing this door is called with is an HTML element.
 */
interface TierAControl {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  closest(selector: string): Element | null;
  title: string;
}

/**
 * A row or a card, through the one member `lib.dom` puts on `HTMLElement`.
 *
 * `offsetWidth` is `flash()`'s reflow read; the runtime guarantee is the
 * markup, since `.tasks-row`, `.tasks-card` and `[data-task-row]` are all
 * drawn by a Blade view or a Tier A row and never by an SVG or an XML node.
 */
type ItemElement = Element & { offsetWidth: number };

/**
 * The blocked-work chip, through the two members the writer sets.
 *
 * Both are `HTMLElement`'s in `lib.dom` and neither is optional here: the node
 * came out of `querySelector('[data-blocked-chip]')` against markup this
 * product draws.
 */
type ChipElement = Element & { hidden: boolean; title: string };

/**
 * Anything this file asks `querySelector` of, through a shape that admits the
 * member being absent.
 *
 * ⚠️ THE DETECT IS THE BEHAVIOUR. `blockedCountOf()` is handed whatever a
 * `querySelectorAll` walk turned up, and `shiftBlocked()` calls it on nodes it
 * has not looked at — `lib.dom` says `querySelector` cannot be missing, and
 * the file has always asked anyway.
 */
type MaybeQuery = {
  querySelector?(selectors: string): Element | null;
};

/**
 * The document, through a shape that admits the member the DOM guard tests
 * for. `lib.dom` declares `addEventListener` on every `Document`.
 */
type MaybeDelegating = {
  addEventListener?: Document['addEventListener'];
};

/**
 * `window.TasksFlash`, read through a local cast.
 *
 * ⚠️ IT CANNOT JOIN THE `declare global` ABOVE. `web/noteMenu.ts:108` already
 * declares this global for the whole program as `{ set?(…) }`, and `say` — the
 * member this file calls, published by `web/chrome/flashStore.ts:627-670` — is
 * not on it. A second augmentation naming `say` is a conflicting
 * redeclaration, so the read is spelled locally instead.
 */
interface FlashHost {
  TasksFlash?: {
    say?(message: string, status?: string, options?: { pos?: string; timeout?: number }): number;
  };
}

/**
 * `window.TasksConfirm`, read through a local cast.
 *
 * ⚠️ FOR `FlashHost`'s REASON — `web/noteMenu.ts:118` declares this global
 * under an `ask` whose options carry no `body`, and the question this file
 * asks has one.
 *
 * ⚠️ AND IT IS NOT OPTIONAL, WHICH IS WHAT THE LINE IT TYPES ACTUALLY DOES.
 * The call below carries no guard and throws a `TypeError` on a document the
 * dialog store never reached — a fact `web/chrome/confirmStore.ts:139` records
 * by name, counting this file as one of its unguarded callers. The cast states
 * that; it does not create it.
 */
interface ConfirmHost {
  TasksConfirm: {
    ask(options: { title: string; body: string; confirm: string; icon: string }): Promise<boolean>;
  };
}

/**
 * What the endpoint answers a tick with.
 *
 * `queued` is offline-outbox.js's word for a write that never left the
 * machine; `dependents` is the server's own and a held write carries none.
 */
interface CompleteAnswer {
  success?: boolean;
  error?: string;
  queued?: boolean;
  dependents?: Array<number | string>;
  /**
   * Open, non-trashed direct children of the task just completed —
   * `TaskController::complete()`'s own addition
   * (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md). Absent on
   * a reopen answer, and never carried by a queued one (the outbox fabricates
   * `{success, queued}` only — see the `queued` note above).
   */
  openSubtaskIds?: Array<number | string>;
}

const t = typeof PijuT === 'function' ? PijuT : function (key: string): string { return key; };

/**
 * Which endpoint a box in this state means.
 *
 * ⚠️ Read AFTER the browser has toggled it, which is what `change` gives:
 * a ticked box is a request to close, an unticked one to reopen.
 */
export function actionFor(checked: boolean): string {
  return checked ? 'complete' : 'reopen';
}

/**
 * "2/5" for a parent's caret, from the rows on screen.
 *
 * ⚠️ Counted off `is-done`, not off the boxes: a row the reader may not
 * edit carries no box at all, and counting boxes would make a parent claim
 * 0/3 the moment one of its children came from a space they only read.
 */
export function progress(siblings: Array<{ done: boolean }>): string {
  const done = siblings.filter(function (sibling: { done: boolean }): boolean { return sibling.done; }).length;

  return done + '/' + siblings.length;
}

/**
 * Tick or untick a task that is NOT drawn as a real checkbox — the door a
 * React screen comes through.
 *
 * ⚠️ WHY A SHIM AND NOT A SECOND IMPLEMENTATION. `flip()` below wants six
 * things off the control: `checked`, `disabled`, `title`, `setAttribute`,
 * `getAttribute` and `closest`. Four of those a Tier A element answers
 * itself and are forwarded straight through; the two it cannot are
 * `checked` and `disabled`, because a `Pressable role="checkbox"` renders a
 * `<div>` with `aria-checked`, not an `<input>`. The shim supplies exactly
 * those two and nothing else, so the code that runs is the same code a
 * Blade page runs — one implementation of "what ticking a task does".
 *
 * ⚠️ `checked` IS THE STATE BEING ASKED FOR, NOT THE ONE BEING LEFT — the
 * same reading `flip()` makes of a real box, which the browser has already
 * flipped by the time `change` fires. A caller passes the state the reader
 * just asked for: `true` to complete, `false` to reopen.
 *
 * ⚠️ AND THE WRITE-BACK GOES TO ARIA. `flip()` sets `box.checked` again on
 * a refusal ("the tick goes back") and shuts the control for the round
 * trip; both land on the real node as `aria-checked` / `aria-disabled` so
 * the screen reader and the page agree with the server. The React row
 * re-renders from its own props on the next partial reload and takes over
 * again.
 *
 * @param node The Tier A control, carrying `data-complete`.
 * @param done The state the reader has asked for.
 */
export function toggle(node: Element, done: boolean): void {
  const control = node as unknown as MaybeControl;

  if (!node || typeof control.getAttribute !== 'function') {
    return;
  }

  // Narrowed once, after the detect above — see `TierAControl`.
  const real = node as unknown as TierAControl;

  const shim: FlipBox = {
    checked: done,
    disabled: false,
    get title(): string { return real.title; },
    set title(words: string) { real.title = words; },
    setAttribute: function (name: string, value: string): void { real.setAttribute(name, value); },
    getAttribute: function (name: string): string | null { return real.getAttribute(name); },
    closest: function (selector: string): Element | null { return real.closest(selector); }
  };

  // ⚠️ MIRRORED BACK, because `flip()` writes to these two and a Tier A
  // control shows neither. Defined as accessors rather than copied after
  // the call: the refusal path sets `checked` inside a `.catch` that runs
  // long after `toggle()` has returned.
  Object.defineProperty(shim, 'checked', {
    get: function (): boolean { return real.getAttribute('aria-checked') === 'true'; },
    set: function (value: boolean): void { real.setAttribute('aria-checked', value ? 'true' : 'false'); }
  });
  Object.defineProperty(shim, 'disabled', {
    get: function (): boolean { return real.getAttribute('aria-disabled') === 'true'; },
    set: function (value: boolean): void { real.setAttribute('aria-disabled', value ? 'true' : 'false'); }
  });

  shim.checked = done;

  flip(shim);
}

function warn(message: string): void {
  // ⚠️ `pos` AND `timeout` ARE UIkit's OWN DEFAULTS, NOW STATED. This
  // call passed neither, so it has always drawn top-center for 5000ms;
  // `TasksFlash.say` defaults to bottom-center at 6000, and silence here
  // would both move this toast and lengthen it.
  const flashes = window as unknown as FlashHost;

  if (flashes.TasksFlash && flashes.TasksFlash.say) {
    flashes.TasksFlash.say(message, 'danger', { pos: 'top-center', timeout: 5000 });
  }
}

/**
 * What the box says it will do next.
 */
function relabel(box: FlipBox): void {
  const words = box.checked
    ? t('mark_incomplete')
    : t('mark_complete');

  box.title = words;
  box.setAttribute('aria-label', words);
}

/**
 * Rewrite the caret of the parent a sub-task row hangs under.
 *
 * ⚠️ ACROSS EVERY TBODY. A sibling group is split wherever one of its
 * members has children of its own, because the grandchildren's tbody sits
 * between them in depth-first order — the same fragmentation list-dnd.js
 * counts positions across. Querying the document rather than one group is
 * what makes that a non-issue here.
 */
export function countUnder(parentId: string | number | null | undefined): void {
  if (!parentId) {
    return;
  }

  // ⚠️ `.tasks-row--child`, NOT every `[data-child-of]`. The "Add
  // sub-task" row carries that attribute too — that is what folds it away
  // with the branch — so the bare selector counted it as a sibling, and a
  // parent with two sub-tasks read "0/3" the moment either was ticked.
  const siblings = Array.prototype.map.call(
    document.querySelectorAll('.tasks-row--child[data-child-of="' + parentId + '"]'),
    function (sibling: Element): { done: boolean } { return { done: sibling.classList.contains('is-done') }; }
  ) as Array<{ done: boolean }>;

  // ⚠️ BOTH HOOKS, and it needs both. The count used to live inside the
  // disclosure button; the twisty that opens a branch is a gutter control
  // at the head of the row now and the count is a `[data-subcount]` badge
  // beside the name — which is the hook a SUB-task's count has always
  // used. A parent whose own parent is on screen has one of each, so this
  // is a walk rather than a first match.
  Array.prototype.forEach.call(
    document.querySelectorAll(
      '[data-disclose="' + parentId + '"] .tasks-disclose-count,'
      + ' [data-subcount="' + parentId + '"] .tasks-disclose-count'
    ),
    function (count: Element): void { count.textContent = progress(siblings); }
  );
}

function refreshParentCount(row: Element): void {
  countUnder(row.getAttribute && row.getAttribute('data-child-of'));
}

/**
 * How many unfinished tasks a row or card says it is waiting for.
 */
function blockedCountOf(item: Element | MaybeQuery | null): number {
  const chip = item && item.querySelector ? item.querySelector('[data-blocked-chip]') : null;
  const slot = chip ? chip.querySelector('[data-blocked-count]') : null;
  const count = slot ? Number(slot.textContent) : 0;

  return count > 0 ? count : 0;
}

/**
 * Write a task's open-blocker count onto every row and card showing it.
 *
 * ⚠️ THE ONE WRITER, and it exists because the chip was server-rendered and
 * never touched again. Add a blocker in the drawer and the row went on
 * saying nothing was in the way, so ticking it off asked no question — the
 * whole point of the marker. Finish a blocker and its dependents went on
 * claiming to be blocked by work that was done.
 *
 * ⚠️ EVERY MATCH, not the first. My tasks draws a card and a row for the
 * same task, and a branch's sub-task row is a third — two of them agreeing
 * and one not is worse than none of them being right.
 *
 * ⚠️ AND BOTH WAYS OF BEING INVISIBLE. A row's chip is `hidden`, a card's
 * carries `is-empty`, because the card meta row draws every fact whether or
 * not it has an answer. Setting both is what lets one writer serve both.
 */
export function setBlocked(taskId: number | string, count: number): void {
  const wanted = count > 0 ? count : 0;

  Array.prototype.forEach.call(
    document.querySelectorAll('[data-task-id="' + String(taskId) + '"]'),
    function (item: Element): void {
      const chip = item.querySelector('[data-blocked-chip]') as ChipElement | null;

      if (!chip) {
        return;
      }

      const slot = chip.querySelector('[data-blocked-count]');

      if (slot) {
        slot.textContent = String(wanted);
      }

      chip.hidden = wanted === 0;
      chip.classList.toggle('is-empty', wanted === 0);
      chip.title = blockedWords(wanted);
    }
  );
}

/**
 * Move a set of tasks' counts by the same step.
 *
 * Completing a task takes it out of the way of everything that waits for it
 * DIRECTLY, by exactly one each; reopening it puts it back. The server
 * sends those ids with the answer, so the page never has to ask what every
 * count now is.
 *
 * ⚠️ THE COUNT IS READ OFF A NODE THAT ACTUALLY CARRIES THE CHIP, and this
 * used to be `querySelector` — the FIRST node bearing the id, whatever it
 * was. A task can be drawn several times on one page, and the front page
 * draws it as an EVENT row too — a title, a board, a date, and no blocker
 * chip at all — above the card whose row has one. blockedCountOf() answers
 * 0 for such a node, so the step was added to nought and setBlocked() then
 * wrote that wrong total onto every copy, chip included. Reading from the
 * node that has the chip is the whole fix; there is only ever one count per
 * task, so which of the chip-bearing copies answers does not matter.
 *
 * ⚠️ AND NOTHING HAPPENS WHERE NO COPY HAS ONE. A page drawing only event
 * rows for that task has no chip to correct, which is the right answer and
 * not a missed one — the next redraw carries the server's count.
 */
export function shiftBlocked(taskIds: Array<number | string> | null | undefined, step: number): void {
  (taskIds || []).forEach(function (taskId: number | string): void {
    // ⚠️ WALKED RATHER THAN `:has()`. The selector would say this in
    // one line, and it throws a SyntaxError on an engine that does not
    // know it — inside a forEach, which would take the rest of the
    // answer's counts with it. Every other selector in this file is one
    // any browser has always parsed.
    const nodes = document.querySelectorAll('[data-task-id="' + String(taskId) + '"]');
    let item: Element | null = null;
    let i: number;

    for (i = 0; i < nodes.length; i++) {
      const copy = nodes[i] as unknown as MaybeQuery;

      if (copy.querySelector && nodes[i].querySelector('[data-blocked-chip]')) {
        item = nodes[i];
        break;
      }
    }

    if (item) {
      setBlocked(taskId, blockedCountOf(item) + step);
    }
  });
}

/**
 * The chip's own tooltip, in the reader's language.
 *
 * ⚠️ window.t HAS NO PLURALS, so the trans_choice forms arrive separated by
 * a pipe — the same split confirmBlocked() makes, and for the same reason:
 * one sentence in the language files is one sentence for a translator.
 */
function blockedWords(count: number): string {
  const words = plural('blocked_flag', count);

  return (words === '' || words === 'blocked_flag')
    ? 'Waiting for ' + count + ' unfinished task(s)'
    : words;
}

/**
 * One trans_choice string, in the right number, with :count filled in.
 *
 * ⚠️ SPLIT FIRST, SUBSTITUTE SECOND, AND THAT ORDER IS THE WHOLE BUG THIS
 * FIXES. `window.t` fills parameters with `String.replace(':count', …)`,
 * which replaces the FIRST occurrence and no more — and a pipe-form string
 * carries `:count` in both halves. Asking t() to substitute before the
 * split therefore filled the SINGULAR half and left the plural one raw, so
 * every count but one rendered on screen as "Blocked by :count unfinished
 * tasks". It has been doing that on the board card, in the row tooltip and
 * in the confirm dialog.
 *
 * ⚠️ AND THE REPLACEMENT IS GLOBAL, for the same reason: a form is free to
 * name the count twice.
 *
 * ⚠️ `params` IS SUBSTITUTED AFTER THE SPLIT TOO, and for the same reason
 * `:count` is: a form that names something twice, or two forms that each
 * name it once, both come out of `window.t` with only the first occurrence
 * filled. The count still chooses the form even when the sentence never
 * prints it — ":names is writing" and ":names are writing" differ by a verb
 * and by nothing else.
 *
 * @param params Extra placeholders, without the leading colon.
 * @returns The key itself when there is no translation, which is what every
 *          caller here tests for before using it.
 */
export function plural(key: string, count: number, params?: Record<string, string | number>): string {
  let words = t(key);

  if (words.indexOf('|') !== -1) {
    words = words.split('|')[count === 1 ? 0 : 1];
  }

  words = words.split(':count').join(String(count));

  // Named once rather than re-reading `params` inside the callback, which is
  // all `params || {}` ever was: the same object, twice.
  const fields = params || {};

  Object.keys(fields).forEach(function (name: string): void {
    words = words.split(':' + name).join(String(fields[name]));
  });

  return words;
}

/**
 * The card or row a box belongs to, whichever view drew it.
 *
 * ⚠️ AND ONE ENTRY THAT NAMES NO CLASS AT ALL, WHICH IS AN OPT-IN
 * RATHER THAN A WIDENING — the rule `web/menu/row.ts`'s `MENU_TARGETS` and
 * `web/cursor/row.ts`'s `ROWS` already state, and for the identical reason.
 * `@piju/ui` exposes no `className`, so a React row cannot wear
 * `.tasks-row` even in principle; it wears `data-task-row` instead, a mark
 * that says only "I am one of these" and nothing about presentation. The
 * caller RETURNS on a null (see the `change` listener below), so on a
 * class-less row the tick box was drawn, was pressed, and did nothing
 * whatever — no request, no refusal, no mark on screen.
 *
 * ⚠️ `[data-priority-row]` IS HOME'S AND PLAN'S TOP-PRIORITY ROW
 * (2026-10-19-home-week-and-day-focus.md), with its own tick. Deliberately not
 * `[data-task-row]`: that mark enlists a row in the row cursor, `rowSwipe.ts`
 * and `bookDrag.ts`, and the sentence is not a task row. `is-done` styles
 * only `.tasks-row`/`.tasks-card`/`[data-task-row]`, so it is not struck.
 *
 * ⚠️ AND NEVER A BARE `[data-task-id]`. That attribute sits on nodes
 * all over this product which are not a row or a card and have no
 * completion to record; the pairing is what keeps this to the two shapes
 * the classes used to name.
 */
function itemOf(box: FlipBox): ItemElement | null {
  return box.closest('.tasks-row, .tasks-card, [data-task-row], [data-priority-row]') as ItemElement | null;
}

function flash(item: ItemElement, ok: boolean): void {
  item.classList.remove('is-saved', 'is-refused');
  // Reading offsetWidth restarts the animation when the same class is
  // added twice running — without it a second save shows nothing at all.
  void item.offsetWidth;
  item.classList.add(ok ? 'is-saved' : 'is-refused');
}

/**
 * Ask before finishing something that is still waiting on other work.
 *
 * @param item The row or card being ticked.
 * @returns False when the reader said no.
 */
function confirmBlocked(item: ItemElement): Promise<boolean> {
  // ⚠️ THE COUNT IS THE WHOLE TEST, not whether the chip looks hidden.
  // A row hides its chip with `hidden` and a card with `is-empty` —
  // reading either would have been a rule that held on one view and not
  // the other, and blockedCountOf() is what the writer below keeps true.
  const count = blockedCountOf(item);

  if (!(count > 0)) {
    return Promise.resolve(true);
  }

  // ⚠️ `window.t` HAS NO PLURALS, so the two forms arrive separated by a
  // pipe — the `trans_choice` string the row's own tooltip uses. One
  // sentence in the language files is one sentence for a translator to
  // get right. plural() is what splits it, and what fills in `:count`
  // afterwards rather than before; see its docblock.
  let asked = plural('depends_blocked_confirm', count);

  if (asked === '' || asked === 'depends_blocked_confirm') {
    asked = 'This is still blocked by ' + count + ' unfinished task(s).';
  }

  // ⚠️ THE COUNT IS THE SMALL PRINT AND THE QUESTION IS THE HEADING. Run
  // together into one line — which is what the browser box forced — the
  // question was the tail of a sentence about something else.
  return (window as unknown as ConfirmHost).TasksConfirm.ask({
    title: t('confirm_complete_title'),
    body: asked,
    confirm: t('confirm_complete_go'),
    icon: 'fa-check'
  });
}

/**
 * Tick or untick one task, with everything that follows: the question a
 * blocked task asks, the optimistic strike-through, the parent's count, the
 * flash, the offline outbox and the refusal that puts the tick back.
 *
 * ⚠️ LIFTED OUT OF THE `change` LISTENER, WHICH IS ALL THAT CHANGED HERE.
 * The listener below is now two lines and calls this; every line of the
 * body is the one that was already there. It was lifted because a React
 * screen cannot reach it otherwise: a Tier A tick is a `Pressable
 * role="checkbox"` — a `<div>` — and a `<div>` fires no `change` and has no
 * `.checked`, so `resources/js/ui/` rows could be drawn but never closed.
 *
 * ⚠️ AND THE ALTERNATIVE WAS TO WRITE IT TWICE. Re-implementing the write
 * in React would put the offline outbox and the parent-count arithmetic in
 * two places, which is the divergence this whole seam layer exists to
 * prevent — the same inversion `TasksRowCursor.putOn` and `openRowMenu` already
 * took. `toggle()` above is the door React comes through.
 *
 * @param box The tick — a real checkbox on a Blade page, or the shim
 *        `toggle()` builds around a Tier A control.
 */
function flip(box: FlipBox): void {
  const item = itemOf(box);

  if (!item) {
    return;
  }

  // ⚠️ A LINK IS NOT A LOCK, but it is worth a question. A task still
  // waiting on unfinished work can be closed — the product refuses
  // nothing, because a stale blocker must never make work uncloseable —
  // and the reader is asked once so that closing it is a decision rather
  // than an accident.
  //
  // ⚠️ ASKED OF THE ROW, not of the server. The chip beside the name
  // already carries the count, drawn from the one query the page made —
  // so the question costs nothing and cannot disagree with what is on
  // screen.
  //
  // ⚠️ ONLY ON THE WAY TO DONE. Reopening a blocked task is not a thing
  // to warn about; it is the reader agreeing with the blockers.
  //
  // ⚠️ AND SHUT WHILE THE QUESTION IS UP. The browser box blocked the
  // document, so the box behind it could not be touched; the dialog does
  // not, and a second flip while it was open asked a second time.
  if (box.checked) {
    box.disabled = true;

    confirmBlocked(item).then(function (agreed: boolean): void {
      box.disabled = false;

      if (!agreed) {
        box.checked = false;

        return;
      }

      send(item);
    });

    return;
  }

  send(item);

  /**
   * ⚠️ THE ROW IS PASSED RATHER THAN CLOSED OVER, AND THAT IS THE ONE
   * STRUCTURAL CHANGE IN THIS FUNCTION. The script read the outer `item`
   * straight out of the closure, which it could because nothing typed it;
   * TypeScript drops the `if (!item)` narrowing for a HOISTED function
   * declaration, since the body is analysed before the guard has run. Naming
   * the parameter `item` leaves every line below untouched, and both call
   * sites above are inside the narrowing.
   */
  function send(item: ItemElement): void {
    // ⚠️ SHUT FOR THE ROUND TRIP. A tick box can be flipped again before
    // the last flip has been answered, and three fast clicks put
    // complete/reopen/complete on the wire at once — three requests whose
    // ORDER of arrival nobody controls, each with a `.catch` that flips the
    // box back on the way out. The box ends up saying whichever one lost,
    // which is not necessarily what the task now is.
    //
    // It was worse than a wrong tick: two `complete`s landing together on a
    // REPEATING task each produced a successor, so the board grew a row
    // nobody had added. TaskService::markComplete() now refuses the second
    // one outright — this stops it being sent, and stops the box lying in
    // the ordinary non-repeating case, which the server cannot fix from
    // where it stands.
    //
    // Disabled rather than a flag: a flag would swallow the flip and leave
    // the box showing a state that was never sent, while a shut box cannot
    // be flipped at all.
    box.disabled = true;

    function release(): void {
      box.disabled = false;
    }

    fetch('/items/' + box.getAttribute('data-complete') + '/' + actionFor(box.checked), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: '{}'
    }).then(function (response: Response) {
      return response.json().then(function (body: CompleteAnswer): void {
        if (!response.ok || !body.success) {
          throw new Error(body.error || t('save_failed'));
        }

        // ⚠️ HELD, NOT SENT. offline-outbox.js answers a write that
        // never left the machine with `{success: true, queued: true}`
        // and nothing else, because there was no server to ask — see
        // web/offline/offline.ts for why this endpoint is one of the two
        // allowed to be held at all. Two of the things below need an
        // answer that does not exist, and each is guarded on this flag
        // rather than the branch being duplicated: a second copy of
        // "what ticking a task does to the page" is exactly how a caret
        // and a drawer come to disagree.
        const queued = body.queued === true;

        // ⚠️ THE ONE CASE THAT CANNOT BE PATCHED IN PLACE. Completing a
        // repeating task SPAWNS its successor, which is a card or a row
        // that is not on screen — leaving it out says the work is over
        // while the next instance is already waiting. A sub-task cannot
        // repeat, so this only ever fires on a top-level item.
        // ⚠️ AND NOT WHILE THE WRITE IS STILL IN THE QUEUE. The
        // successor does not exist yet — nothing has reached the server
        // — so there is no markup to fetch, and the fetch itself is the
        // one thing this branch can be sure will fail. The row is
        // patched in place like any other and marked as waiting; the
        // successor arrives with the redraw web/offline/offline.ts asks for
        // when the queue drains.
        const repeating = item.getAttribute('data-repeats') === '1' && !queued;

        // ⚠️ SAID OUT LOUD, FOR A VIEW THIS MODULE CANNOT PATCH. Every
        // line below rewrites Blade's own markup in place — the
        // strike-through, the flash, the parent's count, the
        // successor's row. A React screen owns its DOM and overwrites
        // all of it on its next render, so it needs the FACT rather
        // than the patch. `schedule-cell.js` announces a date
        // change the same way, and a Blade page has no listener for
        // either.
        //
        // ⚠️ CANCELABLE, AND THE REPEAT BRANCH BELOW HONOURS IT. That
        // branch's floor is `window.location.reload()`, and on an
        // Inertia screen that is exactly the wrong answer: the whole
        // document goes, the scroll position with it, and the successor
        // the reader is meant to notice arrives looking identical to
        // the row they just ticked — which reads as the tick having
        // done nothing at all. A screen that says `preventDefault()`
        // is promising to ask the server itself, in place.
        //
        // ⚠️ AND IT IS ANNOUNCED BEFORE THE PATCH RATHER THAN AFTER,
        // which the repeat branch forces: that branch returns without
        // ever reaching the patch. A listener that wants `is-done` on
        // the row before it animates gets it anyway — the patch below
        // is synchronous and this dispatch cannot yield.
        const taken = typeof window.CustomEvent === 'function'
          && !document.dispatchEvent(new window.CustomEvent('tasks:task-completed', {
            cancelable: true,
            detail: {
              id: box.getAttribute('data-complete'),
              done: box.checked,
              queued: queued,
              repeats: repeating,
              openSubtaskIds: body.openSubtaskIds
            }
          }));

        // ⚠️ ON THE COMPLETE, NEVER THE REOPEN OR THE HELD WRITE, AND
        // BEFORE THE REPEATING RETURN BELOW — a recurring parent's open
        // children stay on the completed occurrence (`TaskRecurrenceService`),
        // so the toast is exactly as due there as anywhere else; waiting
        // past the repeating branch would skip it, since that branch
        // returns. `reload` is the same `TasksViewRefresh.redrawOrReload()`
        // floor the repeating branch below uses — it already reaches a
        // React screen through `adopt()`, so this is not a second door.
        if (box.checked && !queued && Array.isArray(body.openSubtaskIds) && body.openSubtaskIds.length > 0) {
          offerCompleteChildren(body.openSubtaskIds.map(Number), function (): void {
            if (window.TasksViewRefresh) {
              window.TasksViewRefresh.redrawOrReload();

              return;
            }

            window.location.reload();
          });
        }

        if (repeating && !taken) {
          // ⚠️ THE VIEW IS ASKED FOR AGAIN WHERE THERE IS ONE TO ASK.
          // The successor is markup only the server can draw, which is
          // the whole reason this branch exists — and view-refresh.js
          // fetches exactly the markup a reload would and writes the
          // view's own element from it, without taking the reader's
          // scroll position, their folded sections and their open
          // branches with it. Ticking off a daily task from halfway
          // down a long list used to put them back at the top of it.
          //
          // ⚠️ NOT RELEASED ON EITHER PATH, and the reasons differ.
          // The reload's is that a box alive for the last few frames
          // of a document is one more thing that can be clicked into a
          // request against a page being replaced; the swap's is that
          // this very box is in the markup about to be thrown out —
          // the server draws the row again, with its own box, in
          // whatever state the task now is.
          // ⚠️ THE LADDER BELOW THE SWAP IS view-refresh.js's — see
          // redrawOrReload(). A fetch that cannot be made reloads,
          // which is the floor a successor drawn nowhere must not
          // fall below. The test here is the one that file cannot
          // answer about itself: is it loaded.
          if (window.TasksViewRefresh) {
            window.TasksViewRefresh.redrawOrReload();

            return;
          }

          window.location.reload();

          return;
        }

        release();
        item.classList.toggle('is-done', box.checked);
        relabel(box);
        flash(item, true);
        refreshParentCount(item);

        // ⚠️ A ROW WHOSE TICK IS STILL ON THIS MACHINE SAYS SO. Struck
        // through and indistinguishable from a task the server has is
        // the lie that matters here: somebody closes the laptop on it.
        if (queued && window.TasksOffline) {
          window.TasksOffline.markPending(item);
        }

        // ⚠️ DELETED: `window.TasksOverviewCounts`, Home's masthead-count
        // patch. `overview-counts.js` is gone (`2f6d3cfb`) and nothing in
        // this tree publishes the global any more — REDUNDANT, not merely
        // unpublished: `screens/App/Home.tsx:771-786` re-asks the server
        // with `router.visit(..., { only: AFTER_SHIFT })`, and
        // `AFTER_SHIFT` (`Home.tsx:163`) already lists `'masthead'` and
        // `'cards'`, the exact two things `settle()` used to patch by hand.
        // `web/app/home/urgency.ts:9-27` makes the same point about the
        // optimistic half this file never had.

        // ⚠️ AND WHAT THIS ONE WAS HOLDING UP. The answer carries the
        // tasks that wait for this one directly, and closing it takes
        // it out of the way of each by exactly one — reopening puts it
        // back. Without this the markers on screen stayed as the server
        // rendered them, and the product went on asking about blockers
        // that were finished minutes ago.
        //
        // ⚠️ AND NOT FROM A HELD WRITE. `dependents` is the server's
        // answer and a queued one carries none; `shiftBlocked(undefined)`
        // would walk nothing, which is silently the right result here —
        // but saying so is what stops the next reader "fixing" it into
        // a default that takes every blocker marker on the page to zero.
        if (!queued) {
          shiftBlocked(body.dependents, box.checked ? -1 : 1);
        }

        // ⚠️ DELETED: `window.TasksResort`, the in-place re-sort under a
        // changed completed/touched date. `resort.js` is gone
        // (`b2aced05`) and nothing publishes the global any more. Redundant
        // on the LIST: `ListHost.tsx:1053-1064` redraws on
        // `tasks:task-completed` and picks the row up in the new order.
        // NOT always redundant on the board — the board had no such
        // handler when `resort.js` was deleted — but the board settles
        // this itself now: its own `tasks:task-completed` listener
        // (`BoardHost.tsx`) is a separate unit's fix, landing alongside
        // this one, not a gap this file needs to cover.
      });
    }).catch(function (error: { message?: string }): void {
      // The tick goes back. A box left ticked over a task the server
      // refused to close is the one lie optimistic UI must not tell.
      release();
      box.checked = !box.checked;
      flash(item, false);
      warn(error.message || t('save_failed'));
    });
  }
}

/**
 * Publish the namespace, then wire the document.
 *
 * ⚠️ AT MODULE SCOPE AND NOT IN AN EFFECT — `task-drawer.js` and
 * `delete-dialog.js` used to read `window.TasksComplete` while answering a
 * press, before round 5 (2026-09-18) and phase 8 part 2b round 4a
 * (2026-09-17) deleted them respectively. `web/seams.ts`'s `toggleComplete()`
 * is what still reads it the instant a React row is ticked, and that read is
 * why module scope stays the right place. The three pure helpers are
 * assigned BEFORE the DOM guard, which is where the file this replaced put
 * them.
 *
 * ⚠️ A MODULE HAS NO `return`, so the script's `if (!document.addEventListener)
 * { return; }` is spelled here as the positive test around everything that
 * guard protected. What it protects and what it leaves behind are unchanged:
 * the four later members and the `change` listener, and nothing else — the
 * function declarations were hoisted past that `return` and were defined
 * either way, which is why `toggle()` works on a document with no listeners.
 *
 * ⚠️ AND THE FOUR ARE ASSIGNED TOGETHER RATHER THAN WHERE THE SCRIPT SPELLED
 * THEM (`refreshParentCount` two hundred lines above the other three). Nothing
 * ran between those two points — only function declarations stood there — so
 * the order among them was never observable.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/cursor/row.ts`, `web/dueLabel.ts` and
 * `web/liveSave.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  window.TasksComplete = {
    actionFor: actionFor,
    progress: progress,
    toggle: toggle
  };

  const doc = document as unknown as MaybeDelegating;

  if (doc.addEventListener) {
    // ⚠️ Exported so task-create.js can call it. Adding a sub-task without a
    // reload changes the same number ticking one does, and a second
    // implementation of "how many of these are done" is how a caret and a
    // drawer come to disagree about one task.
    window.TasksComplete.refreshParentCount = countUnder;

    // ⚠️ EXPORTED SO task-drawer.js COULD CALL IT, UNTIL ROUND 5 (2026-09-18)
    // DELETED THE FILE. Adding a dependency in the drawer changed the same
    // number completing a blocker did, and a second implementation of "what
    // does this row say it is waiting for" was how a chip and a drawer came
    // to disagree about one task — `setBlocked`/`shiftBlocked` have no known
    // caller left outside this file (`shiftBlocked()` below calls
    // `setBlocked()` as a plain function, never off the global).
    // ⚠️ EXPORTED SO THERE WAS ONE OF IT. task-drawer.js asked the same
    // question about the same string until the same deletion; `plural` has
    // no known caller left either.
    window.TasksComplete.plural = plural;
    window.TasksComplete.setBlocked = setBlocked;
    window.TasksComplete.shiftBlocked = shiftBlocked;

    document.addEventListener('change', function (event: Event): void {
      // ⚠️ READ OFF THE TARGET THROUGH A SHAPE THAT ADMITS `closest` BEING
      // ABSENT, exactly as the script did. A `change` can come from the
      // document or from a node that is not an element, neither of which
      // carries it — `lib.dom` says otherwise about `EventTarget`'s
      // descendants, so the detect is unwritable against the ambient type.
      const target = event.target as unknown as { closest?: (selector: string) => Element | null };
      const box = target.closest ? target.closest('[data-complete]') : null;

      if (box) {
        // The runtime guarantee is the markup: `[data-complete]` is drawn on
        // an `<input type="checkbox">` and on nothing else, which is the six
        // members `FlipBox` names.
        flip(box as unknown as FlipBox);
      }
    });
  }
}
