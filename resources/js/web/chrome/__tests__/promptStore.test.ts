/**
 * `promptStore.ts` — the pending question, its resolver, the fallback to
 * `window.prompt()` when no host is subscribed, and the `window.TasksPrompt`
 * shim. `PromptDialogHost.test.tsx` covers the React side (the DOM
 * operations, the overlay); this file is everything the store does on its
 * own — `flashStore.test.ts`'s own split, restated for this store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  answerPrompt,
  askPrompt,
  forgetPendingPrompt,
  forgetSubscribersPrompt,
  readPendingPrompt,
  readPromptAnswered,
  subscribePrompt,
  type PromptDialogOptions,
} from '../promptStore';

const QUESTION: PromptDialogOptions = { title: 'New space', label: 'Name', confirm: 'Create' };

beforeEach(() => {
  forgetPendingPrompt();
  forgetSubscribersPrompt();
});

// ⚠️ `forgetSubscribersPrompt()` HERE TOO, NOT ONLY IN `beforeEach` —
// `deleteDialogStore.test.ts`'s own reasoning, restated: a test whose own
// assertion throws never reaches its own `unsubscribe()` call below it, and
// the next test's "with no host mounted" would otherwise read a listener
// that leaked in, taking the interactive branch instead of the fallback and
// hanging on a question nobody answers.
afterEach(() => {
  forgetPendingPrompt();
  forgetSubscribersPrompt();
});

describe('with a host mounted', () => {
  // A bare subscription is this store's own stand-in for "a PromptDialogHost
  // is on the page" — see the store's own top docblock.
  function withHost(): () => void {
    return subscribePrompt(() => {});
  }

  it('resolves the answer answerPrompt is given', async () => {
    const unsubscribe = withHost();
    const answer = askPrompt(QUESTION);

    answerPrompt('Fundraising');

    expect(await answer).toBe('Fundraising');
    unsubscribe();
  });

  it('resolves an object answer untouched', async () => {
    const unsubscribe = withHost();
    const answer = askPrompt(QUESTION);

    answerPrompt({ text: 'Fundraising', choice: '1' });

    expect(await answer).toEqual({ text: 'Fundraising', choice: '1' });
    unsubscribe();
  });

  it('resolves null for a cancel', async () => {
    const unsubscribe = withHost();
    const answer = askPrompt(QUESTION);

    answerPrompt(null);

    expect(await answer).toBeNull();
    unsubscribe();
  });

  // ⚠️ A SECOND ASK WHILE ONE IS OPEN IS REFUSED, NOT QUEUED — the mechanism
  // `confirmStore.ts` uses, restated for a richer answer shape. Mutation 1
  // of the combined acceptance check: make `askPrompt` queue instead, and
  // this is the test that must fail.
  it('a second ask while one is open resolves null immediately, and does not touch the first', async () => {
    const unsubscribe = withHost();
    const first = askPrompt(QUESTION);
    const second = askPrompt({ title: 'New team', confirm: 'Create' });

    expect(await second).toBeNull();
    expect(readPendingPrompt()?.title).toBe('New space');

    answerPrompt('Fundraising');
    expect(await first).toBe('Fundraising');
    unsubscribe();
  });

  it('the next question is asked normally once the last one is answered', async () => {
    const unsubscribe = withHost();

    askPrompt(QUESTION);
    answerPrompt(null);

    const answer = askPrompt({ title: 'New team', confirm: 'Create' });

    answerPrompt('Fundraising');
    expect(await answer).toBe('Fundraising');
    unsubscribe();
  });

  // ⚠️ THE FIRST ANSWER IS THE ONLY ANSWER — `confirmStore.ts`'s own guard,
  // restated. Without `pending === null` after the first call, a second
  // `answerPrompt` would throw rather than merely being a no-op.
  it('a second answerPrompt call after the first neither throws nor changes the outcome', async () => {
    const unsubscribe = withHost();
    const answer = askPrompt(QUESTION);

    expect(() => {
      answerPrompt('Fundraising');
      answerPrompt('Something else');
    }).not.toThrow();

    expect(await answer).toBe('Fundraising');
    unsubscribe();
  });

  it('readPendingPrompt carries the open question’s own options, and null once answered', () => {
    const unsubscribe = withHost();

    expect(readPendingPrompt()).toBeNull();

    askPrompt(QUESTION);
    expect(readPendingPrompt()).toEqual(QUESTION);

    answerPrompt('Fundraising');
    expect(readPendingPrompt()).toBeNull();
    unsubscribe();
  });

  it('readPromptAnswered is false for a question nobody has answered yet, and answerPrompt notifies subscribers', () => {
    const unsubscribe = withHost();
    const listener = vi.fn();

    askPrompt(QUESTION);
    expect(readPromptAnswered()).toBe(false);

    const unsubscribeListener = subscribePrompt(listener);
    answerPrompt('Fundraising');

    expect(listener).toHaveBeenCalled();
    unsubscribeListener();
    unsubscribe();
  });

  it('subscribePrompt stops notifying once unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePrompt(listener);
    const stayMounted = withHost();

    unsubscribe();
    listener.mockClear();

    askPrompt(QUESTION);
    answerPrompt(null);

    expect(listener).not.toHaveBeenCalled();
    stayMounted();
  });
});

describe('with no host mounted', () => {
  // ⚠️ THE TWO VANILLA QUESTIONS COLLAPSE INTO ONE HERE — see this store's
  // own top docblock. "no UIkit falls back to the browser box" and "no
  // markup falls back too" were two separate vanilla scenarios; in React
  // there is one condition (`listeners.size === 0`), carried as this one.
  it('falls back to window.prompt, with every sentence in it', async () => {
    const calls: Array<[string, string]> = [];

    window.prompt = vi.fn((message?: string, value?: string) => {
      calls.push([message ?? '', value ?? '']);

      return '  Fundraising  ';
    });

    const answer = await askPrompt({ title: 'New space', body: 'It starts private to you.', value: '' });

    expect(answer).toBe('Fundraising');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatch(/New space/);
    expect(calls[0]?.[0]).toMatch(/starts private/);
  });

  it('a cancelled fallback, and an empty one, are both null', async () => {
    window.prompt = vi.fn(() => null);
    expect(await askPrompt(QUESTION)).toBeNull();

    window.prompt = vi.fn(() => '   ');
    expect(await askPrompt(QUESTION)).toBeNull();
  });

  /** The browser prompt has nowhere to put a list, so the pick is the default. */
  it('the fallback answers the default choice', async () => {
    window.prompt = vi.fn(() => 'Fundraising');

    const answer = await askPrompt({
      ...QUESTION,
      choices: { label: 'Workspace', value: '2', options: [{ value: '1', text: 'Alpha Org' }, { value: '2', text: 'Beta Org' }] },
    });

    expect(answer).toEqual({ text: 'Fundraising', choice: '2' });
  });

  // Not refused-as-a-second-ask: with nobody subscribed, each call goes
  // straight to its own `window.prompt`, independently — there is no
  // `pending` slot for a second call to collide with.
  it('does not refuse a second concurrent ask the way a hosted one does', async () => {
    let call = 0;
    window.prompt = vi.fn(() => (call++ === 0 ? 'First' : 'Second'));

    const first = askPrompt(QUESTION);
    const second = askPrompt({ title: 'New team' });

    expect(await first).toBe('First');
    expect(await second).toBe('Second');
  });
});

describe('the window.TasksPrompt shim', () => {
  // ⚠️ ALREADY PUBLISHED BEFORE ANY TEST HERE RUNS — `promptStore.ts` was
  // imported at the top of this file, which is the whole point: by the time
  // any test below runs the shim is already there. Mutation 7 of the
  // combined acceptance check: install this from a `useEffect` in
  // `PromptDialogHost.tsx` instead, and this is the test that must fail —
  // this file renders no component at all.
  it('is published at module scope, as askPrompt itself', () => {
    const shim = (window as unknown as { TasksPrompt?: { ask: typeof askPrompt } }).TasksPrompt;

    expect(shim).toBeTruthy();
    expect(shim?.ask).toBe(askPrompt);
  });
});
