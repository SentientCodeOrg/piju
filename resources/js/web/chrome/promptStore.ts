/**
 * The product's own "type a line" dialog — the store: the one pending
 * question, its resolver, and the same two guards
 * `resources/js/app/prompt-dialog.js` enforced on a single reused DOM node.
 * `confirmStore.ts` is the template for the module shape; read that file's
 * own docblock first, this one restates the differences rather than the
 * whole thing.
 *
 * ⚠️ THE ANSWER IS RICHER THAN A BOOLEAN, WHICH IS THE WHOLE REASON THIS IS A
 * SEPARATE STORE AND NOT `confirmStore.ts` WITH AN OPTIONAL FIELD.
 * `prompt-dialog.js`'s own docblock: "IT IS NOT confirm-dialog.js AND DOES
 * NOT SHARE ITS ELEMENT... this resolves the string that was typed, or null
 * when the reader backed out." `askPrompt()` resolves the trimmed string, or
 * `{text, choice}` when the ask carried `choices`, or `null`.
 *
 * ⚠️ AND THIS STORE HAS A FALLBACK `confirmStore.ts` DOES NOT NEED. Both
 * hosts are mounted, once each, by `chrome/Shell.tsx` in the running product
 * — `ConfirmDialogHost.tsx` since Phase 8, `PromptDialogHost.tsx` since
 * 2026-09-17 — so on an Inertia page `askPrompt()` always has a subscriber.
 * `listeners.size === 0` is this store's stand-in for `prompt-dialog.js`'s
 * own `!modal || !window.UIkit` check: there is no DOM element to query for
 * here, so "is any subscriber currently reading this store" (true exactly
 * when a `PromptDialogHost` is mounted, via its own `useSyncExternalStore`)
 * is the portable version of "is the markup on the page". What it answers
 * for now is SSR and bare module evaluation — not the product.
 *
 * ⚠️ AND WHILE THE HOST WAS BUILT BUT NOT YET MOUNTED, THAT FALLBACK WAS THE
 * LIVE PATH, WHICH COST A REAL REGRESSION. `useMineSections.askSectionName()`
 * was re-pointed off `window.TasksPrompt` onto `askPrompt` one unit before
 * `Shell.tsx` mounted the host, so for that interim "Add section" on `/mine`
 * opened the browser's grey box instead of the product's styled dialog —
 * silently, because a fallback is not an error. Recorded here rather than in
 * a report: a seam re-pointed at a host that is not on the page yet has a
 * live consumer in the meantime, and this store is where that consumer lands.
 *
 * ⚠️ THE TWO VANILLA FALLBACK QUESTIONS COLLAPSE INTO ONE HERE. The
 * reference test suite has "no UIkit falls back to the browser box" and "no
 * markup falls back too" as two separate scenarios, because the vanilla has
 * two separate failure modes (the script not bound, the partial not
 * included). React has one: nobody is subscribed. Both vanilla tests are
 * carried as the one question this store actually has to answer — see
 * `promptStore.test.ts`.
 */

export interface PromptDialogChoices {
  label: string;
  value: string;
  options: Array<{ value: string; text: string }>;
}

export interface PromptDialogOptions {
  title?: string;
  /** Joined into one paragraph with `' '`, the same as `prompt-dialog.js`. */
  body?: string | string[];
  /** Falls back to `title` when absent — `PromptDialog.tsx`'s own rule. */
  label?: string;
  value?: string;
  placeholder?: string;
  /** A value handed over rather than asked for — the field is read-only and the submit copies it. */
  readonly?: boolean;
  maxlength?: number;
  confirm?: string;
  cancel?: string;
  /** A Font Awesome name for the agreeing button. */
  icon?: string;
  /**
   * A second question under the line — see `PromptDialog.tsx`'s own
   * docblock: this shape has no live caller today, ported deliberately.
   */
  choices?: PromptDialogChoices;
}

export type PromptAnswer = string | { text: string; choice: string } | null;

interface PendingPrompt {
  options: PromptDialogOptions;
  resolve: (answer: PromptAnswer) => void;
  answered: boolean;
}

let pending: PendingPrompt | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Whatever `body` was given as, as a list of non-empty paragraphs —
 * `prompt-dialog.js`'s own `lines()`.
 */
function lines(body: string | string[] | undefined): string[] {
  if (body === undefined) return [];

  return (Array.isArray(body) ? body : [body]).filter((line): line is string => typeof line === 'string' && line !== '');
}

/**
 * The whole question as one line, for the degraded path — `prompt-dialog.js`'s
 * own `sentence()`. Every sentence, not just the title: the small print is
 * part of the question, and a fallback that dropped it would be asking a
 * different one.
 */
function sentence(options: PromptDialogOptions): string {
  return [options.title, ...lines(options.body)]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' ');
}

/**
 * The degraded path — `prompt-dialog.js`'s own `fallback()`. Guarded for SSR
 * (no `window.prompt` there) the same way the `window.TasksPrompt` shim below
 * is guarded.
 */
function fallback(options: PromptDialogOptions): PromptAnswer {
  if (typeof window === 'undefined' || typeof window.prompt !== 'function') return null;

  const typed = window.prompt(sentence(options), options.value ?? '');

  if (typed === null) return null;

  const trimmed = typed.trim();

  if (trimmed === '') return null;

  // The browser prompt has nowhere to put a list, so the pick is the default.
  return options.choices ? { text: trimmed, choice: options.choices.value } : trimmed;
}

/**
 * Ask, and resolve with the answer — `window.TasksPrompt.ask()`'s own
 * contract, now backed by this store instead of a UIkit modal.
 */
export function askPrompt(options: PromptDialogOptions): Promise<PromptAnswer> {
  // See this file's own docblock: nobody subscribed means no host is
  // mounted, so this ask never reaches `pending` at all — checked BEFORE the
  // one-at-a-time guard below, matching `prompt-dialog.js`'s own ordering
  // (`if (!modal || !window.UIkit...) return Promise.resolve(fallback(...))`
  // runs before its `asking` check).
  if (listeners.size === 0) {
    return Promise.resolve(fallback(options));
  }

  // Refused rather than queued — `confirmStore.ts`'s own rule, restated: a
  // question the reader never saw must not be answerable.
  if (pending !== null) {
    return Promise.resolve(null);
  }

  return new Promise<PromptAnswer>((resolve) => {
    pending = { options, resolve, answered: false };
    notify();
  });
}

/**
 * Answer the open question — the ✕, the backdrop, Escape and an Inertia
 * navigation all call this with `null`; a plain submit with the trimmed
 * string; a `choices` submit with `{text, choice}`; a `readonly` submit with
 * the value the ask was given (see `PromptDialogHost.tsx`'s own docblock on
 * why that is a copy and not a read-back).
 */
export function answerPrompt(answer: PromptAnswer): void {
  if (pending === null || pending.answered) return;

  pending.answered = true;

  const resolve = pending.resolve;

  pending = null;
  notify();
  resolve(answer);
}

/** The open question's own options, or `null` while nothing is being asked. */
export function readPendingPrompt(): PromptDialogOptions | null {
  return pending === null ? null : pending.options;
}

/**
 * Whether the OPEN question has already been answered — `confirmStore.ts`'s
 * own `readConfirmAnswered()`, restated for the same reason: read here
 * rather than tracked in a `useState` the host would have to reset itself,
 * see that file's own docblock for the defect that shipped the first time.
 */
export function readPromptAnswered(): boolean {
  return pending !== null && pending.answered;
}

/** For `PromptDialogHost`'s `useSyncExternalStore`, and this store's own "is a host mounted" check. */
export function subscribePrompt(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to nothing pending, with nobody notified of anything they missed. */
export function forgetPendingPrompt(): void {
  pending = null;
}

/**
 * For tests only: drop every subscriber, so a test that asserts "with no
 * host mounted" is never left reading a listener a PRIOR test's own
 * `subscribePrompt()` call registered and then failed to release (an
 * assertion that throws before that test's own `unsubscribe()` line runs) —
 * `deleteDialogStore.ts`'s own `forgetSubscribersDelete()`, restated: found
 * live there when mutating a single shared fact turned three real failures
 * into eleven, the extra eight all bogus timeouts in a different `describe`
 * block than the one that actually broke. Nothing in the running product
 * ever calls this — `PromptDialogHost`'s `useSyncExternalStore` un-
 * subscribes itself on unmount regardless of how a render turned out.
 */
export function forgetSubscribersPrompt(): void {
  listeners.clear();
}

/**
 * `window.TasksPrompt` — published HERE, at MODULE SCOPE, the instant this
 * file is imported, not from a React effect. `confirmStore.ts`'s own docblock
 * carries the ARGUMENT for why an effect is too late, and it holds here
 * unchanged; importing this module — which `PromptDialogHost.tsx` always
 * does, and `chrome/Shell.tsx` mounts that host on every Inertia page since
 * 2026-09-17 — is what guarantees the assignment below has already happened
 * before any caller's click handler can fire.
 *
 * ⚠️ BUT NOT ITS NUMBER, AND THIS DOCBLOCK USED TO BORROW IT. It said "the
 * same 16 real call sites across `task-drawer.js`, `web/menu/row.ts` and the
 * rest". That 16 was `confirmStore.ts:145`'s own count of `window.TasksConfirm`'s
 * callers across six modules (nine call sites across five modules now that
 * round 5 has deleted `task-drawer.js`, 2026-09-18) — a different seam with
 * different callers regardless of the figure, so "the same" was a category
 * error on top of a wrong one. Counted here with a word-boundary grep rather
 * than carried over:
 *
 *   `window.TasksPrompt.ask(` is invoked in exactly TWO places, both in
 *   `resources/js/web/menu/row.ts` — `askAboutLoggingBlock()` and
 *   `handOver()`. (Named by function, not by line: another unit is editing
 *   that file.) `task-drawer.js` contained no occurrence of `TasksPrompt` at
 *   all and never did; it also could not run on any Inertia document by the
 *   end, since nothing rendered `#tasks-drawer` and it returned at its own
 *   early guard — and round 5 deleted the file outright (2026-09-18), so
 *   there is no `task-drawer.js` left to contain anything.
 *
 * ⚠️ AND THE OTHER TWO MENTIONS IN `row.ts` ARE WHAT MAKE THE TIMING MATTER,
 * THOUGH NEITHER CALLS ANYTHING. Its `MenuWindow` interface declares the name
 * optional, and `offerToLog()` feature-detects it (`!win.TasksPrompt ||
 * !win.TasksPrompt.ask`) before it will ask at all, returning the unchanged
 * answer if the name is missing. That detect is a read at TICK time of a name
 * this file must already have written: published from an effect instead, a
 * completed block would simply never offer to file its minutes — no error,
 * no dialog, nothing to report, which is precisely the failure mode
 * `confirmStore.ts`'s argument is about.
 *
 * ⚠️ AND IT IS THE ONLY WRITER OF THAT NAME NOW. `resources/js/app/
 * prompt-dialog.js` assigned `window.TasksPrompt` bare too, and while both
 * shipped the winner was whichever deferred module the document ran last —
 * decided by Blade line number, not by intent. That module and the
 * `@include` that carried it were deleted in the same change that mounted
 * the host, which is why this assignment can be bare rather than merged.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'` — SSR and plain module
 * evaluation under `vitest`/`node` have no `window` at all; a bare top-level
 * assignment would throw at IMPORT time and take the whole render down with
 * it, `confirmStore.ts`'s own reasoning restated.
 */
if (typeof window !== 'undefined') {
  (window as unknown as { TasksPrompt: { ask: typeof askPrompt } }).TasksPrompt = { ask: askPrompt };
}
