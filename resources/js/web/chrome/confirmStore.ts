/**
 * The product's own yes/no dialog — the store: the one pending question, its
 * resolver, and the two guards `resources/js/app/confirm-dialog.js` used to
 * enforce on a single reused DOM node. No React.
 *
 * ⚠️ MODULE STATE, THE SAME SHAPE `./confirmEmailStore.ts` USES, AND FOR THE
 * SAME REASON. `askConfirm()` is called from `web/seams.ts`'s `confirmThen`
 * AND from the `window.TasksConfirm` shim THIS FILE publishes (below) for the
 * seven vanilla modules that still read it — neither is a hook, so the state
 * a `<ConfirmDialogHost />` subscribes to has to live somewhere a plain
 * function can reach it too.
 *
 * ⚠️ ONE QUESTION AT A TIME, REFUSED RATHER THAN QUEUED —
 * `confirm-dialog.js`'s own `asking` flag, restated as "a second `askConfirm`
 * while one is pending resolves `false` at once". A question the reader never
 * saw must not be answerable "yes"; there is exactly one `pending` slot, never
 * a queue, so a second call cannot silently overwrite the first one's
 * sentences out from under it either.
 *
 * ⚠️ AND THE FIRST ANSWER IS THE ONLY ANSWER, ENFORCED HERE TOO —
 * `confirm-dialog.js`'s own `answered` flag. `ConfirmDialogHost` also disables
 * its buttons the instant one is pressed, reading `readConfirmAnswered()`
 * below rather than tracking a copy of its own (a `useState` copy is what
 * this product shipped first, and that file's own top docblock is the record
 * of the defect it caused). `pending` is set to `null` synchronously inside
 * `answerConfirm`, so the second call's own guard (`pending === null`) is
 * what actually makes a double-click a no-op regardless of what the buttons
 * show — the disabled buttons are only ever the visible half of a guard that
 * lives here.
 */

export interface ConfirmDialogOptions {
  title?: string;
  /** Joined into one paragraph with `' '`, the same as `confirm-dialog.js`. */
  body?: string | string[];
  question?: string;
  costs?: string[];
  confirm?: string;
  cancel?: string;
  /** A Font Awesome name for the agreeing button — `fa-trash` and its kind. */
  icon?: string;
  tone?: 'danger';
  /**
   * A second way to say yes, between Cancel and the agreeing button. The
   * question itself resolves `false`; `onPress` is what this one does.
   */
  other?: { label: string; onPress: () => void };
}

interface PendingConfirm {
  options: ConfirmDialogOptions;
  resolve: (agreed: boolean) => void;
  answered: boolean;
}

let pending: PendingConfirm | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Ask, and resolve with the answer — `window.TasksConfirm.ask()`'s own
 * contract, now backed by this store instead of a UIkit modal.
 */
export function askConfirm(options: ConfirmDialogOptions): Promise<boolean> {
  if (pending !== null) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    pending = { options, resolve, answered: false };
    notify();
  });
}

/**
 * Answer the open question — the ✕, the backdrop and Escape all call this
 * with `false`; the two buttons with their own value.
 */
export function answerConfirm(agreed: boolean): void {
  if (pending === null || pending.answered) return;

  pending.answered = true;

  const resolve = pending.resolve;

  pending = null;
  notify();
  resolve(agreed);
}

/** The open question's second yes, if it has one — see `ConfirmDialogOptions.other`. */
export function answerOther(): void {
  const other = pending?.answered === false ? pending.options.other : undefined;

  if (other === undefined) return;

  answerConfirm(false);
  other.onPress();
}

/** The open question's own options, or `null` while nothing is being asked. */
export function readPendingConfirm(): ConfirmDialogOptions | null {
  return pending === null ? null : pending.options;
}

/**
 * Whether the OPEN question has already been answered.
 *
 * ⚠️ ALWAYS `false` FOR ANY QUESTION A SUBSCRIBER CAN ACTUALLY SEE — and
 * that is the point of reading it, not a bug in it. `answerConfirm` marks
 * `pending.answered` and clears `pending` in the same synchronous call, so
 * no render ever observes the two together; what this buys is that a FRESH
 * `askConfirm()` is always a brand new object, `answered` false from birth,
 * sharing nothing with the question before it. `ConfirmDialogHost.tsx` used
 * to track its own copy in a `useState` instead of reading it here, reset
 * only in a passive effect that ran AFTER the second consecutive question
 * had already committed — see that file's own top docblock for the defect
 * that caused, measured live: asks #2 and #3 born with both buttons
 * `disabled` and focus landing nowhere.
 */
export function readConfirmAnswered(): boolean {
  return pending !== null && pending.answered;
}

/** For `ConfirmDialogHost`'s `useSyncExternalStore`. */
export function subscribeConfirm(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to nothing pending, with nobody notified of anything they missed. */
export function forgetPendingConfirm(): void {
  pending = null;
}

/**
 * `window.TasksConfirm` — published HERE, at MODULE SCOPE, the instant this
 * file is imported, not from a React effect.
 *
 * ⚠️ AN EFFECT WAS TOO LATE. `ConfirmDialogHost.tsx` used to install this
 * shim in a `useEffect`, which runs only after React's first commit — so
 * for every tick between `<script>` evaluation and that first commit,
 * `window.TasksConfirm` was simply ABSENT. Four modules still read it, all at
 * CLICK time rather than at load (which is what makes reading it safe from any
 * point after this module has been imported, regardless of script order):
 * `web/menu/row.ts` (5) and `web/completeToggle.ts` (1) call
 * `window.TasksConfirm.ask(` and throw a `TypeError` on a page where the global
 * is missing and the call itself carries no guard; `web/noteMenu.ts:811` took a
 * guard as it became TypeScript; `runChip.ts:1031-1041` tests
 * `TasksConfirm.ask` on the window before calling it — through its own local
 * name for that window — and falls back to the browser's own `confirm()` when
 * it is absent, the grey box this product exists to replace. 8 real call sites
 * in total. `task-drawer.js` was a sixth reader — 7 of the previous 16 call
 * sites (one of them, `:4790`, guarded; the other six not) — until round 5
 * deleted the file (2026-09-18); `web/planWithAi.ts` was a fifth, its own
 * `confirmed()` testing `TasksConfirm.ask` the same way, until round 6 deleted
 * it too (2026-09-18). A further
 * module, `block-repeat.js`, measures its OWN modal's deliberate lack of a
 * browser fallback against `TasksConfirm`'s in a comment (`:440-445`) without
 * calling it.
 *
 * Importing this module — which `ConfirmDialogHost.tsx` always does, and
 * which that host's own sole mounter, `chrome/Shell.tsx`, imports before any
 * of those seven modules' click handlers can possibly fire — is what
 * guarantees the assignment below has already happened by the time one asks.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. SSR
 * (`resources/js/ssr.tsx`) and plain module evaluation under `vitest`/`node`
 * have no `window` at all; unlike an effect, which simply never runs in
 * either place, a bare top-level assignment would throw at IMPORT time and
 * take the whole render down with it.
 */
if (typeof window !== 'undefined') {
  (window as unknown as { TasksConfirm: { ask: typeof askConfirm } }).TasksConfirm = { ask: askConfirm };
}
