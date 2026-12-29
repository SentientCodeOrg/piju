/**
 * `confirmStore.ts` — the one pending question, its resolver, and the two
 * guards `resources/js/app/confirm-dialog.js` used to enforce on a single
 * reused DOM node. `ConfirmDialogHost.test.tsx` covers the React side (the
 * DOM, the overlay); this file is everything the store does on its own —
 * `promptStore.test.ts`'s own split, restated for this store.
 *
 * ⚠️ NO "WITH NO HOST MOUNTED" HALF, UNLIKE `promptStore.test.ts`.
 * `askConfirm` has no `window.prompt()`-style fallback: it always returns a
 * real `Promise<boolean>`, whether or not a `ConfirmDialogHost` is
 * subscribed to draw anything. "Without drawing" in this store's own
 * docblock names the second-question case below, not a host-absence case —
 * this store has none.
 *
 * ⚠️ THIS FILE IS WHY `seams.test.ts`'s "runs the way back when the dialog
 * refused to open at all" was deleted. That suite mocks this whole module,
 * so it could only ever assert what `confirmThen` does with an `askConfirm`
 * that has already resolved `false` — never the guard itself. Here the real
 * `askConfirm`/`answerConfirm` run, so the guard
 * (`confirmStore.ts:62-65`, `pending !== null` refuses a second question) is
 * pinned against the module that actually enforces it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  answerConfirm,
  askConfirm,
  forgetPendingConfirm,
  readConfirmAnswered,
  readPendingConfirm,
  subscribeConfirm,
  type ConfirmDialogOptions,
} from '../confirmStore';

const QUESTION: ConfirmDialogOptions = { title: 'Delete this permanently?', tone: 'danger' };

// ⚠️ `forgetPendingConfirm()` ONLY, NOT A SECOND `forgetSubscribers`-STYLE
// CALL — this store exports none. `listeners` is a module-level `Set` that
// nothing here resets, so every test that subscribes unsubscribes itself
// before it ends, the same discipline `promptStore.test.ts` states in its
// own comment for the same reason: a leaked listener from an earlier test
// would still be in the set when a later one calls `answerConfirm`.
beforeEach(() => {
  forgetPendingConfirm();
});

describe('askConfirm', () => {
  it('opens with the options handed to it, resolved once answerConfirm is called', async () => {
    const answer = askConfirm(QUESTION);

    expect(readPendingConfirm()).toEqual(QUESTION);

    answerConfirm(true);

    expect(await answer).toBe(true);
  });

  /**
   * ⚠️ THE GUARD ITSELF, RUN FOR REAL — `confirmStore.ts:62-65`. One
   * question at a time, refused rather than queued: a second `askConfirm`
   * while the first is still pending resolves `false` at once, and
   * `readPendingConfirm()` still names the FIRST question, not the second —
   * the second one never became `pending` at all, which is what "without
   * drawing anything" means.
   */
  it('a second ask while one is open resolves false immediately, and does not touch the first', async () => {
    const first = askConfirm(QUESTION);
    const second = askConfirm({ title: 'A second question' });

    expect(await second).toBe(false);
    expect(readPendingConfirm()).toEqual(QUESTION);

    answerConfirm(true);
    expect(await first).toBe(true);
  });

  it('the next question is asked normally once the last one is answered', async () => {
    askConfirm(QUESTION);
    answerConfirm(false);

    const answer = askConfirm({ title: 'A second question' });
    answerConfirm(true);

    expect(await answer).toBe(true);
  });
});

describe('answerConfirm', () => {
  /**
   * ⚠️ THE FIRST ANSWER IS THE ONLY ANSWER — `confirmStore.ts:78`.
   * `pending === null` after the first call is what makes a second
   * `answerConfirm` a no-op rather than a second `resolve()` on the same
   * promise (which would be silently ignored by the Promise spec anyway) or
   * a crash reading `.resolve` off an already-cleared `pending`.
   */
  it('a second call after the first neither throws nor changes the outcome', async () => {
    const answer = askConfirm(QUESTION);

    expect(() => {
      answerConfirm(true);
      answerConfirm(false);
    }).not.toThrow();

    expect(await answer).toBe(true);
  });

  it('does nothing when nothing is pending', () => {
    expect(() => answerConfirm(true)).not.toThrow();
    expect(readPendingConfirm()).toBeNull();
  });

  it('notifies subscribers on both the ask and the answer', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeConfirm(listener);

    askConfirm(QUESTION);
    expect(listener).toHaveBeenCalledTimes(1);

    answerConfirm(true);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });
});

describe('readPendingConfirm', () => {
  it('carries the open question’s own options, and null once answered', () => {
    expect(readPendingConfirm()).toBeNull();

    askConfirm(QUESTION);
    expect(readPendingConfirm()).toEqual(QUESTION);

    answerConfirm(true);
    expect(readPendingConfirm()).toBeNull();
  });
});

describe('readConfirmAnswered', () => {
  // ⚠️ ALWAYS `false`, BY THE STORE'S OWN DESIGN — `confirmStore.ts:97-107`'s
  // own docblock. `answerConfirm` marks `answered` and clears `pending` in
  // the same synchronous call, so no observer ever sees the two together;
  // this pins that both halves of that claim hold, rather than assuming the
  // docblock's prose is still true of the code beneath it.
  it('is false for a question nobody has answered yet, and stays false once it has been', () => {
    askConfirm(QUESTION);
    expect(readConfirmAnswered()).toBe(false);

    answerConfirm(true);
    expect(readConfirmAnswered()).toBe(false);
  });
});

describe('subscribeConfirm', () => {
  it('stops notifying once unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeConfirm(listener);

    unsubscribe();

    askConfirm(QUESTION);
    answerConfirm(true);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('the window.TasksConfirm shim', () => {
  // ⚠️ PUBLISHED AT MODULE SCOPE, NOT FROM A REACT EFFECT —
  // `confirmStore.ts:127-165`'s own reasoning: an effect runs only after
  // React's first commit, which would leave `window.TasksConfirm` absent for
  // every tick before that. Importing this module at the top of this file is
  // what makes the shim already present by the time any test here runs.
  it('is published at module scope, as askConfirm itself', () => {
    const shim = (window as unknown as { TasksConfirm?: { ask: typeof askConfirm } }).TasksConfirm;

    expect(shim).toBeTruthy();
    expect(shim?.ask).toBe(askConfirm);
  });
});
