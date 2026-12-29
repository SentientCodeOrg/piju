/**
 * The block-repeat editor — the store: the pure arithmetic
 * `resources/js/app/block-repeat.js` exports above its own DOM guard,
 * published on `window.TasksBlockRepeat` VERBATIM IN BEHAVIOUR, and the
 * single pending-question slot `BlockRepeatDialogHost.tsx` renders from.
 * `confirmStore.ts` and `promptStore.ts` are this file's own template for
 * the module shape and the "one question at a time, refused not queued"
 * rule; this docblock states only where block-repeat's own shape differs.
 *
 * ⚠️ THE PURE HALF IS PUBLISHED UNCONDITIONALLY, AT MODULE SCOPE — exactly
 * `block-repeat.js:287-297`'s own `window.TasksBlockRepeat = {…}`, above ITS
 * DOM guard. `tests/js/tasks-block-repeat.test.mjs` drove those seven
 * functions with no modal on the page at all — that file and its subject were
 * deleted together on 2026-09-17, and `blockRepeatStore.test.ts` carries the
 * same questions here. `resources/js/web/menu/row.ts` reads
 * `FREQUENCIES`/`draftFrom`/`payloadOf` nowhere — only `ask`, below — so
 * nothing about the pure half depends on a host ever mounting.
 *
 * ⚠️ `ask` IS THE ONE PROPERTY THIS FILE DOES NOT PUBLISH AT IMPORT TIME.
 * `block-repeat.js:299-309`'s own DOM guard means `ask` exists on
 * `window.TasksBlockRepeat` only where `#tasks-block-repeat-modal` is in the
 * page — so `web/menu/row.ts:1504`'s `!!(window.TasksBlockRepeat &&
 * window.TasksBlockRepeat.ask)` draws no editor row where it is absent. The
 * new fact behind the same guard is `BlockRepeatDialogHost.tsx`'s own
 * `labels` prop: `publishBlockRepeatAsk(available)`, below, is what that
 * host calls in an effect keyed on `labels !== null`, so `ask` is present on
 * the window for exactly as long as a mounted host actually has words to
 * draw the dialog with — never merely because a host is mounted (unlike
 * `promptStore.ts`'s `listeners.size === 0` fallback, which this file has no
 * use for: see the next point).
 *
 * ⚠️ NO BROWSER FALLBACK, AND SO NO `listeners.size === 0` CHECK EITHER.
 * `promptStore.ts` degrades onto the browser's own `prompt` dialog when
 * nobody is subscribed, because a typed line is a shape the browser HAS.
 * `block-repeat.js:440-448`'s own reason still applies: four fields is not a
 * shape `confirm()` or `prompt()` has, and inventing a rule from either would
 * write a series nobody described. A page with no host answers `null` — the
 * same answer backing out gives — which is exactly what happens here for
 * free: with `ask` absent from the window (see the point above),
 * `web/menu/row.ts`'s own guard never calls this file's `askBlockRepeat` at
 * all, so there is no fallback branch to write.
 *
 * ⚠️ THE DRAFT IS LIVE STATE, UNLIKE `confirmStore.ts`'s READ-ONLY
 * `options`. A confirm's question never changes shape after it is asked; a
 * repeat's draft is edited field by field while the window stays open — the
 * frequency, the interval, the weekday set and the end date all move. So
 * unlike `pending.options` (set once, read many times), `pending` here is
 * REASSIGNED — never mutated in place — on every field edit
 * (`setBlockRepeatFrequency`/`setBlockRepeatInterval`/
 * `toggleBlockRepeatWeekday`/`setBlockRepeatEnds`, below), which is what
 * makes each edit a fresh snapshot `useSyncExternalStore` can tell apart
 * from the one before it — mutating `pending.draft` in place would leave
 * `pending`'s own reference unchanged and React would never re-render.
 *
 * ⚠️ `resolve` AND `answered` ARE NOT ON THE OBJECT THIS FILE HANDS BACK.
 * They live in their own module-scope variables instead of inside `pending`,
 * so that `readPendingBlockRepeat()` can return `pending` directly — the
 * exact object a field edit just replaced — without also handing the host a
 * `resolve` function it has no business calling itself.
 */

import type { BlockRepeatDraft, BlockRepeatFrequency, BlockRepeatPayload } from '@piju/ui/components/app/blockRepeatSpec';

import { FREQUENCIES, MAX_INTERVAL, draftFrom, isFrequency, payloadOf, refusalOf, weekdayCsv, weekdayList, weekdayName, weekdaysToggle, ymd } from '@piju/ui/components/app/blockRepeatDraft';

export { FREQUENCIES, MAX_INTERVAL, draftFrom, payloadOf, refusalOf, weekdayCsv, weekdayList, weekdayName, weekdaysToggle, ymd };

// ─────────────────────────────────────────────────────────────────────────
// The pending question — one slot, refused rather than queued
// (`confirmStore.ts`'s own rule), with a LIVE draft a confirm never has.
// ─────────────────────────────────────────────────────────────────────────

export interface BlockRepeatAskOptions {
  editing?: boolean;
  /** The `data-block-repeat` value a row carried — see `draftFrom()`. */
  rule?: string | Record<string, unknown> | null;
}

export interface PendingBlockRepeat {
  editing: boolean;
  draft: BlockRepeatDraft;
  /** The current refusal, or `null` — cleared the instant `ends_on` moves again. */
  errorKey: string | null;
}

let pending: PendingBlockRepeat | null = null;
let resolvePending: ((payload: BlockRepeatPayload | null) => void) | null = null;
let answered = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Ask, and resolve with the payload to post, or `null` when the reader
 * backed out — `window.TasksBlockRepeat.ask()`'s own contract.
 *
 * ⚠️ REFUSED, NOT QUEUED — `confirmStore.ts`'s own rule: a second ask while
 * one is pending resolves `null` at once, the same answer backing out gives,
 * rather than silently overwriting the first question's draft out from
 * under whichever reader is looking at it.
 */
export function askBlockRepeat(options: BlockRepeatAskOptions): Promise<BlockRepeatPayload | null> {
  if (pending !== null) {
    return Promise.resolve(null);
  }

  return new Promise<BlockRepeatPayload | null>((resolve) => {
    pending = {
      editing: !!options.editing,
      draft: draftFrom(options.rule ?? null),
      errorKey: null,
    };
    resolvePending = resolve;
    answered = false;
    notify();
  });
}

function finish(payload: BlockRepeatPayload | null): void {
  if (pending === null || answered) return;

  answered = true;

  const resolve = resolvePending;

  pending = null;
  resolvePending = null;
  notify();
  resolve?.(payload);
}

/**
 * The frequency field moved.
 *
 * ⚠️ CLEARED ON THE WAY OUT OF WEEKLY, NOT REMEMBERED —
 * `block-repeat.js:522-534`'s own `onFrequency()`: the server refuses a
 * weekday list on any other frequency, so a remembered one would come back
 * on the next switch to weekly looking like a choice the reader had made,
 * and would 422 in between.
 */
export function setBlockRepeatFrequency(frequency: string): void {
  if (pending === null) return;

  const next: BlockRepeatFrequency = isFrequency(frequency) ? frequency : 'weekly';

  pending = {
    ...pending,
    draft: {
      ...pending.draft,
      frequency: next,
      weekdays: next === 'weekly' ? pending.draft.weekdays : '',
    },
  };
  notify();
}

/**
 * The interval field committed (on blur, or on Return) — `block-repeat.js`'s
 * own `onInterval()`, reusing `draftFrom`'s clamp rather than restating it.
 */
export function setBlockRepeatInterval(text: string): void {
  if (pending === null) return;

  pending = {
    ...pending,
    draft: {
      ...pending.draft,
      interval: draftFrom({ frequency: pending.draft.frequency, interval: text }).interval,
    },
  };
  notify();
}

/** One weekday disc pressed. */
export function toggleBlockRepeatWeekday(iso: number): void {
  if (pending === null) return;

  pending = {
    ...pending,
    draft: { ...pending.draft, weekdays: weekdaysToggle(pending.draft.weekdays, iso) },
  };
  notify();
}

/**
 * The end date field moved — `block-repeat.js`'s own `onEnds()`, which also
 * takes the refusal sentence back down: a date the reader is still editing
 * must not go on showing an error about the date they just changed.
 */
export function setBlockRepeatEnds(value: string): void {
  if (pending === null) return;

  pending = { ...pending, draft: { ...pending.draft, ends_on: value }, errorKey: null };
  notify();
}

/**
 * Try to save — `block-repeat.js`'s own `onSubmit()`. Refused locally
 * (`refusalOf`) sets `errorKey` and leaves the window open; otherwise
 * resolves the payload and closes it.
 */
export function submitBlockRepeat(): void {
  if (pending === null || answered) return;

  const why = refusalOf(pending.draft);

  if (why !== null) {
    pending = { ...pending, errorKey: why };
    notify();

    return;
  }

  finish(payloadOf(pending.draft));
}

/** The ✕, the backdrop, Escape, and Cancel — all the same answer, `null`. */
export function cancelBlockRepeat(): void {
  finish(null);
}

/** The open question's own state, or `null` while nothing is being asked. */
export function readPendingBlockRepeat(): PendingBlockRepeat | null {
  return pending;
}

/**
 * Whether the OPEN question has already been answered —
 * `confirmStore.ts`'s own `readConfirmAnswered()`, restated for the same
 * reason: read here rather than tracked in a `useState` the host would have
 * to reset itself.
 */
export function readBlockRepeatAnswered(): boolean {
  return answered;
}

/** For `BlockRepeatDialogHost`'s `useSyncExternalStore`. */
export function subscribeBlockRepeat(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to nothing pending, with nobody notified of anything they missed. */
export function forgetPendingBlockRepeat(): void {
  pending = null;
  resolvePending = null;
  answered = false;
}

// ─────────────────────────────────────────────────────────────────────────
// `window.TasksBlockRepeat` — the pure half published UNCONDITIONALLY, at
// MODULE SCOPE, the instant this file is imported; `ask` published
// SEPARATELY, only once a mounted host actually has labels to draw with.
// See this file's own top docblock.
// ─────────────────────────────────────────────────────────────────────────

interface BlockRepeatWindowShim {
  FREQUENCIES: readonly BlockRepeatFrequency[];
  MAX_INTERVAL: number;
  weekdayList: typeof weekdayList;
  weekdayCsv: typeof weekdayCsv;
  weekdaysToggle: typeof weekdaysToggle;
  draftFrom: typeof draftFrom;
  payloadOf: typeof payloadOf;
  refusalOf: typeof refusalOf;
  ymd: typeof ymd;
  ask?: typeof askBlockRepeat;
}

/**
 * Hang the pure half onto `window.TasksBlockRepeat` — never replace it
 * outright. Exported for this file's own test, which is the only way to
 * exercise this a second time: module scope below runs it exactly once, at
 * import, so a test proving the merge has to call it again itself.
 *
 * ⚠️ MERGED ONTO WHATEVER IS ALREADY THERE, `eventDetailStore.ts:296-306`'s
 * own `window.TasksEventDetail ?? {}`. The bug that put it here was
 * `resources/js/app/block-repeat.js` publishing its own DOM-guarded `ask` on
 * this same object, which a bare `= {…}` threw away the instant this file's
 * bundle loaded on the same page — and THAT reason is spent: `block-repeat.js`
 * was deleted this round, along with its Vite entry and its Blade partial. It
 * loads nowhere.
 *
 * ⚠️ THE MERGE STAYS, ON A REASON THAT IS STILL TRUE: `ask` IS PUT ON THIS
 * OBJECT BY A DIFFERENT FUNCTION IN THIS FILE. `publishBlockRepeatAsk()`
 * below writes `shim.ask` while a host is mounted, and this function can run
 * a SECOND time — it is exported for exactly that, and module scope aside, a
 * dev-server hot reload re-evaluates the module. A wholesale replace would
 * drop the live `ask` of a mounted host and take `web/menu/row.ts`'s editor
 * row down with it, with no vanilla file involved at all. The shape of the
 * old bug survives its cause.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'` — SSR
 * (`resources/js/ssr.tsx`) and plain module evaluation under `vitest`/`node`
 * have no `window` at all; a bare top-level assignment would throw at IMPORT
 * time and take the whole render down with it — `confirmStore.ts`'s own
 * reasoning, restated.
 */
export function publishBlockRepeatPure(): void {
  if (typeof window === 'undefined') return;

  const holder = window as unknown as { TasksBlockRepeat?: Partial<BlockRepeatWindowShim> };
  const shim = holder.TasksBlockRepeat ?? {};

  shim.FREQUENCIES = FREQUENCIES;
  shim.MAX_INTERVAL = MAX_INTERVAL;
  shim.weekdayList = weekdayList;
  shim.weekdayCsv = weekdayCsv;
  shim.weekdaysToggle = weekdaysToggle;
  shim.draftFrom = draftFrom;
  shim.payloadOf = payloadOf;
  shim.refusalOf = refusalOf;
  shim.ymd = ymd;

  holder.TasksBlockRepeat = shim as BlockRepeatWindowShim;
}

publishBlockRepeatPure();

/**
 * Publish or withdraw `window.TasksBlockRepeat.ask` — called by
 * `BlockRepeatDialogHost.tsx` in an effect keyed on `labels !== null`. See
 * this file's own top docblock for why this is the "new fact" behind
 * `block-repeat.js`'s old DOM guard, and why there is no fallback branch to
 * write for the `false` case: with `ask` absent, `web/menu/row.ts` never
 * calls this module at all.
 */
export function publishBlockRepeatAsk(available: boolean): void {
  if (typeof window === 'undefined') return;

  const shim = (window as unknown as { TasksBlockRepeat?: BlockRepeatWindowShim }).TasksBlockRepeat;

  if (!shim) return;

  if (available) {
    shim.ask = askBlockRepeat;
  } else if (shim.ask === askBlockRepeat) {
    // ⚠️ NEVER SOMEONE ELSE'S `ask` — AND THE "SOMEONE ELSE" THIS WAS
    // WRITTEN FOR IS GONE. It guarded against `block-repeat.js`'s own
    // DOM-guarded `ask` sitting on this exact object; that file was deleted
    // this round and loads nowhere, so as of today nothing else ever writes
    // this property and the comparison cannot fail.
    //
    // It is kept because `window.TasksBlockRepeat` is a PUBLIC global, not
    // this module's private field: `web/menu/row.ts` feature-detects `ask` on
    // it, so it is a name anything on the page may legitimately publish next.
    // A module that deletes a global it did not itself set is a bug waiting
    // for that publisher. One reference comparison is the whole cost, and it
    // is the difference between withdrawing this module's own offer and
    // withdrawing somebody else's.
    delete shim.ask;
  }
}
