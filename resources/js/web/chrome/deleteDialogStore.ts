/**
 * `window.TasksDeleteDialog.ask(taskId)` — the store behind the port of
 * `resources/js/app/delete-dialog.js`. Same module-state shape
 * `confirmStore.ts` uses, and for the same reason: `askDelete()` is called
 * both from `DeleteDialogHost.tsx` (a hook is not an option there either)
 * and from the `window.TasksDeleteDialog` shim this file publishes below,
 * for the five vanilla surfaces `delete-dialog.js`'s own docblock names
 * (the board card's menu, the list row's, the calendar chip's, the agenda,
 * the drawer's ⌫ chord) — neither caller is a component, so the pending
 * question has to live somewhere a plain function can reach it too.
 *
 * ⚠️ THIS STORE OWNS THE `/delete-preview` FETCH ITSELF, which
 * `confirmStore.ts` has no equivalent of: a confirm's sentences are handed
 * in by the caller, but a delete's are not decided until the server has
 * answered which sub-tasks are independent already. `askDelete()` therefore
 * does not draw anything — real dialog or fallback — until that fetch has
 * settled, exactly like `delete-dialog.js`'s own `ask()`.
 *
 * ⚠️ UNKNOWN IS NOT ZERO — `delete-dialog.js`'s own rule, enforced here
 * rather than left to whoever reads `DeleteDialogFacts` next. A preview that
 * rejects, answers a non-2xx status, or answers `{ success: false }` is
 * reduced to `{ known: false, asked: 1, kept: 0, subtree: 0 }`: `asked` is
 * forced to 1, NEVER 0, so the dialog still offers BOTH answers rather than
 * drawing a leaf's plain "Delete" — a claim this fetch cannot make when it
 * does not know what is under the task.
 *
 * ⚠️ "IS A HOST MOUNTED" IS READ FROM `listeners.size`, NOT A DOM QUERY —
 * this store's own answer to `delete-dialog.js`'s `!modal || !window.UIkit
 * || !window.UIkit.modal`. `DeleteDialogHost.tsx` subscribes unconditionally
 * on every render, pending question or not, the same shape
 * `ConfirmDialogHost.tsx`'s own `usePendingConfirm`/`useConfirmBusy`
 * subscribe in — so a mounted host always has at least one listener here by
 * the time `askDelete()` can run. Since 2026-09-17 `Shell.tsx` mounts that
 * host on every Inertia page, so the five vanilla call sites reach the real
 * dialog; `fallback()` below is what answers SSR, a bare module evaluation
 * under `vitest`/`node`, and any future document with no shell on it, rather
 * than hanging forever on a question nobody can ever see.
 *
 * ⚠️ THE FALLBACK NEVER ANSWERS `'promote'` — `delete-dialog.js`'s own
 * reason, restated: a one-line `window.confirm()` cannot offer two answers,
 * so it offers the one this endpoint has always given, the strict one.
 * Silently choosing the gentler answer on the reader's behalf would scatter
 * a subtree across a board they were not looking at.
 *
 * ⚠️ ONE QUESTION AT A TIME, AND IT IS THE LATEST ONE — NOT THE FIRST.
 * This store used to hold an `asking` flag for the whole of `askDelete()`,
 * preview fetch included, and answer a second call with `Promise.resolve
 * (null)`. That was a wrong-task delete waiting to happen, and round 4a's
 * review caught it: `null` is not "refused" to anybody here — `web/menu/
 * row.ts:2773` and every other caller read it as THE READER CANCELLED, so
 * the second press vanished without a dialog, without a flash and without a
 * trace. On a slow connection that is: ⋯ → Delete on "Q3 report" (preview in
 * flight, nothing on screen yet) → ⋯ → Delete on "Draft agenda" (silently
 * discarded) → Q3 report's preview lands and ITS dialog opens. Neither this
 * dialog nor `delete-dialog.js`'s own names the task — the heading is the
 * generic `delete_title` — so the reader answers what they believe is the
 * Draft agenda question and Q3 report goes to the bin.
 *
 * So the LAST press wins, and it wins whatever stage the one before it had
 * reached. `generation` below is bumped by every `askDelete()` call; a
 * preview that comes back for a superseded generation draws nothing and
 * resolves `null`, and a question already ON SCREEN when a new ask starts is
 * answered `null` there and then. `null` is the honest value in both cases —
 * that question was never answered, so its task is not deleted — and the
 * only dialog a reader can ever be looking at is the one for the row they
 * pressed last. The reader does not have to be able to tell the tasks apart
 * for that to hold, which matters, because nothing in the box tells them.
 *
 * ⚠️ AND THE VANILLA GUARDED NOTHING AT ALL. `delete-dialog.js`'s own
 * `ask()` (line 119 at `de88cd6e`) goes straight to `preview(taskId)` — two
 * presses were two previews, both repainting one reused DOM node, so the
 * second press DID win the box. "Latest wins" is that behaviour made
 * deliberate, not a new rule this port invented.
 *
 * ⚠️ AND THE FIRST ANSWER IS THE ONLY ANSWER, ENFORCED HERE TOO —
 * `confirmStore.ts`'s own `answered` flag, copied verbatim: `pending` is
 * cleared synchronously inside `answerDelete`, so a second call's own guard
 * (`pending === null`) is what actually makes a double click a no-op.
 */

import { t, tChoice } from '../t';

export type DeleteAnswer = 'delete' | 'promote' | null;

/** What `/items/{id}/delete-preview` told us, or the "unknown" stand-in for a failed call — see this file's own docblock on why `asked` is 1, not 0, when `known` is false. */
export interface DeleteDialogFacts {
  known: boolean;
  asked: number;
  kept: number;
  subtree: number;
}

const UNKNOWN_FACTS: DeleteDialogFacts = { known: false, asked: 1, kept: 0, subtree: 0 };

interface PendingDelete {
  taskId: number | string;
  facts: DeleteDialogFacts;
  resolve: (answer: DeleteAnswer) => void;
  answered: boolean;
}

let pending: PendingDelete | null = null;
/**
 * Bumped by every `askDelete()` call, and by `forgetPendingDelete()`. A
 * preview that settles for anything but the current value belongs to a press
 * the reader has already moved on from — see this file's own docblock.
 */
let generation = 0;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * `/items/{id}/delete-preview`, reduced to `DeleteDialogFacts` — never
 * `null`, never a throw, `body.success === false` and a non-2xx status
 * folded into the same unknown result as a rejected fetch.
 */
function previewFacts(taskId: number | string): Promise<DeleteDialogFacts> {
  return fetch(`/items/${taskId}/delete-preview`, {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: { success?: boolean; asked?: number; kept?: number; subtree?: number } | null) =>
      body && body.success
        ? { known: true, asked: body.asked ?? 0, kept: body.kept ?? 0, subtree: body.subtree ?? 0 }
        : UNKNOWN_FACTS
    )
    .catch(() => UNKNOWN_FACTS);
}

/**
 * The degraded path, for a stretch of this product where no
 * `DeleteDialogHost` is mounted yet, or ever fails to mount. NEVER answers
 * `'promote'` — see this file's own docblock.
 *
 * ⚠️ ADVERSARIAL REVIEW FINDING 3 — RESOLVED BY REMOVING THE DEAD
 * `facts.known &&` CONJUNCT, NOT KEEPING IT. `UNKNOWN_FACTS` (above) is the
 * ONLY place `known: false` is ever produced, and it hard-codes `subtree: 0`
 * right there — so `facts.known && facts.subtree > 0` and a bare
 * `facts.subtree > 0` agree on every reachable value of `facts`, and no test
 * can tell them apart without constructing a `DeleteDialogFacts` the real
 * code can never produce (`known: false` with a nonzero `subtree`) — exactly
 * the "fabricated coverage for a state that cannot occur" this file's own
 * `busy` finding (see `DeleteDialogHost.tsx`) was written to refuse. The
 * single source of truth for "unknown implies zero" is `UNKNOWN_FACTS`
 * itself, already pinned by the "unknown is not zero" tests below; a second,
 * unfalsifiable check of the same fact at the display site was decoration,
 * not defence.
 */
function fallback(facts: DeleteDialogFacts): DeleteAnswer {
  let line = t('delete_title') + ' ' + t('delete_bin_note');

  if (facts.subtree > 0) {
    line += ' ' + tChoice('delete_take_note', facts.subtree);
  }

  return window.confirm(line) ? 'delete' : null;
}

/**
 * Ask, and resolve with the answer — `window.TasksDeleteDialog.ask()`'s own
 * contract. Does not draw synchronously: the preview is fetched first,
 * exactly like `delete-dialog.js`'s own `ask()`.
 */
export function askDelete(taskId: number | string): Promise<DeleteAnswer> {
  const mine = ++generation;

  // A question already on screen belongs to a row the reader has just moved
  // on from. Answer it `null` HERE, synchronously, rather than leaving it up
  // for them to answer about the wrong task — see this file's own docblock.
  answerDelete(null);

  return previewFacts(taskId).then((facts) => {
    // Superseded while this preview was in flight: draw nothing, and resolve
    // the value that means "not answered", because it was not.
    if (mine !== generation) {
      return null;
    }

    if (listeners.size === 0) {
      return fallback(facts);
    }

    return new Promise<DeleteAnswer>((resolve) => {
      pending = { taskId, facts, resolve, answered: false };
      notify();
    });
  });
}

/**
 * Answer the open question — the ✕, the backdrop and Escape all call this
 * with `null`; the two buttons with their own value.
 */
export function answerDelete(answer: DeleteAnswer): void {
  if (pending === null || pending.answered) return;

  pending.answered = true;

  const resolve = pending.resolve;

  pending = null;
  notify();
  resolve(answer);
}

/** The open question's own facts, or `null` while nothing is being asked — for `DeleteDialogHost`'s `useSyncExternalStore`. */
export function readPendingDeleteFacts(): DeleteDialogFacts | null {
  return pending === null ? null : pending.facts;
}

/** Whether the OPEN question has already been answered — see `confirmStore.ts`'s own `readConfirmAnswered` on why this is meaningful even though `pending` clears in the same synchronous call. */
export function readDeleteAnswered(): boolean {
  return pending !== null && pending.answered;
}

/** For `DeleteDialogHost`'s `useSyncExternalStore`. */
export function subscribeDelete(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/**
 * For tests: back to nothing pending and nothing in flight, with nobody
 * notified of anything they missed. The generation is BUMPED rather than
 * reset, so a preview still in flight from the test before this one is
 * orphaned by the same rule a superseding press orphans one — it draws
 * nothing into the next test's clean store.
 */
export function forgetPendingDelete(): void {
  pending = null;
  generation += 1;
}

/**
 * For tests only: drop every subscriber, so a test that asserts "with no
 * host mounted" is never left reading a listener a PRIOR test's own
 * `subscribeDelete()` call registered and then failed to release (an
 * assertion that throws before that test's own `unsubscribe()` line runs).
 * Nothing in the running product ever calls this — `DeleteDialogHost`'s
 * `useSyncExternalStore` un-subscribes itself on unmount regardless of how a
 * render turned out.
 */
export function forgetSubscribersDelete(): void {
  listeners.clear();
}

/**
 * `window.TasksDeleteDialog` — published HERE, at MODULE SCOPE, the instant
 * this file is imported, not from a React effect. `confirmStore.ts`'s own
 * docblock is the record of why an effect is too late: five vanilla-era
 * modules read `window.TasksConfirm` at CLICK time now (`task-drawer.js` was
 * a sixth, until round 5 deleted it), and the four that still read
 * `window.TasksDeleteDialog` do the same — `web/menu/row.ts`'s row menu, the
 * calendar chip menu, the board card menu and the agenda; `task-drawer.js`'s
 * ⌫ chord was a fifth, gone with the same deletion (2026-09-18). Importing
 * this module — which `DeleteDialogHost.tsx` always does — is what
 * guarantees the assignment below has already run by the time any of them
 * ask.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`, the same reason
 * `confirmStore.ts` is: SSR and plain module evaluation under `vitest`/
 * `node` have no `window` at all, and a bare top-level assignment would
 * throw at IMPORT time rather than simply never running.
 */
if (typeof window !== 'undefined') {
  (window as unknown as { TasksDeleteDialog: { ask: typeof askDelete } }).TasksDeleteDialog = { ask: askDelete };
}
