/**
 * `deleteDialogStore.ts` — the preview fetch, the pending question, the
 * fallback, and the two guards `resources/js/app/delete-dialog.js` used to
 * enforce on a single reused DOM node. `DeleteDialogHost.test.tsx` covers
 * what the box itself draws from what this store computes; this file proves
 * the store's own contract, independent of React.
 *
 * ⚠️ WHAT IS WORTH PINNING HERE IS THE DEGRADED PATHS — the same line
 * `tests/js/tasks-delete-dialog.test.mjs` (the reference this ports) opens
 * with. A preview that failed, or no host mounted at all, each have an
 * answer that would be catastrophic if it were the one chosen by default.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  answerDelete,
  askDelete,
  forgetPendingDelete,
  forgetSubscribersDelete,
  readDeleteAnswered,
  readPendingDeleteFacts,
  subscribeDelete,
} from '../deleteDialogStore';

// The product's own real strings, loaded once — `t.test.ts`'s own pattern —
// so a test that needs to tell `tChoice()`'s branch-picking apart from a
// bare `t()` (mutation 6 of the combined check) has a real `singular|plural`
// string to do it against, not a bare key with no pipe to lose.
beforeAll(async () => {
  await import('../../../lang/en.js');
});

/** `ask()` never draws synchronously — the preview settles on a microtask/timer tick first. */
function flush(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One stubbed `/items/{id}/delete-preview` per task, each with its own
 * latency — the only way to reproduce the round-4a wrong-task race, whose
 * whole shape is "the SLOW preview belongs to the press the reader made
 * FIRST".
 */
function fetchByTask(map: Record<string, { body: unknown; delay: number }>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const id = /\/items\/([^/]+)\/delete-preview/.exec(String(url))?.[1] ?? '';
      const entry = map[id];

      if (entry === undefined) throw new Error(`no preview stubbed for ${String(url)}`);

      return new Promise((resolve) => {
        setTimeout(() => resolve({ ok: true, json: () => Promise.resolve(entry.body) }), entry.delay);
      });
    })
  );
}

function fetchOk(body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(body) })
  );
}

function fetchStatus(ok: boolean, body: unknown = {}): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) })
  );
}

function fetchRejects(): void {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
}

beforeEach(() => {
  forgetPendingDelete();
  forgetSubscribersDelete();
});

// ⚠️ `forgetSubscribersDelete()` HERE TOO, NOT ONLY IN `beforeEach` — a test
// whose own assertion throws never reaches its own `unsubscribe()` call
// below it, and the next test's "with no host mounted" would otherwise read
// a listener that leaked in, taking the interactive branch instead of the
// fallback and hanging on a question nobody answers. Found live: mutating
// `UNKNOWN_FACTS.asked` for the acceptance check turned three assertion
// failures into eleven, the extra eight all timeouts in a DIFFERENT
// `describe` block than the one that actually broke.
afterEach(() => {
  forgetPendingDelete();
  forgetSubscribersDelete();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the preview fetch', () => {
  it('asks GET /items/{id}/delete-preview with the exact headers and credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, asked: 0, kept: 0, subtree: 0 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const unsubscribe = subscribeDelete(() => {});
    askDelete(42);
    await flush();
    answerDelete('delete');
    unsubscribe();

    expect(fetchMock).toHaveBeenCalledWith('/items/42/delete-preview', {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'same-origin',
    });
  });

  it('carries the server’s own asked/kept/subtree through untouched on success', async () => {
    fetchOk({ success: true, asked: 2, kept: 1, subtree: 3 });

    const unsubscribe = subscribeDelete(() => {});
    askDelete(7);
    await flush();

    expect(readPendingDeleteFacts()).toEqual({ known: true, asked: 2, kept: 1, subtree: 3 });

    answerDelete('delete');
    unsubscribe();
  });
});

// ⚠️ UNKNOWN IS NOT ZERO — mutation 1 of the combined check is "treat a
// failed preview as asked = 0, subtree = 0"; every test in this group fails
// under that mutation, because `asked` must come back 1, never 0.
describe('unknown is not zero — a failed preview still offers a choice', () => {
  it('a non-2xx response', async () => {
    fetchStatus(false, { success: true, asked: 3, kept: 0, subtree: 3 });

    const unsubscribe = subscribeDelete(() => {});
    askDelete(7);
    await flush();

    expect(readPendingDeleteFacts()).toEqual({ known: false, asked: 1, kept: 0, subtree: 0 });

    answerDelete('delete');
    unsubscribe();
  });

  it('a 2xx response with success: false', async () => {
    fetchOk({ success: false });

    const unsubscribe = subscribeDelete(() => {});
    askDelete(7);
    await flush();

    expect(readPendingDeleteFacts()).toEqual({ known: false, asked: 1, kept: 0, subtree: 0 });

    answerDelete('delete');
    unsubscribe();
  });

  it('a rejected fetch (offline, timed out)', async () => {
    fetchRejects();

    const unsubscribe = subscribeDelete(() => {});
    askDelete(7);
    await flush();

    expect(readPendingDeleteFacts()).toEqual({ known: false, asked: 1, kept: 0, subtree: 0 });

    answerDelete('delete');
    unsubscribe();
  });
});

/**
 * ⚠️ ROUND 4a — THE WRONG-TASK DELETE. This block used to assert the
 * opposite: that a second `askDelete()` while the first preview was in
 * flight "resolves null immediately, and does not touch the first". It does
 * not any more, because `null` means THE READER CANCELLED to every caller of
 * this store (`web/menu/row.ts:2773` among them) — so the second press
 * vanished with no dialog and no flash, and the FIRST task's preview then
 * landed and opened a box that names no task. The reader answered it
 * believing it was about the row they pressed second.
 *
 * The last press wins now, at whatever stage the one before it had reached,
 * and the superseded ask resolves `null` — which is true of it: nobody
 * answered it, so nothing of its task is deleted. `DeleteDialogHost.test.tsx`
 * carries the same guarantee through the REAL host, where the dialog's own
 * sentences are what say which task it belongs to.
 */
describe('one question at a time, and it is the latest one', () => {
  it('a second ask while the first preview is still in flight leaves the SECOND task’s question on screen, never the first’s', async () => {
    // Two different tasks, two different answers — and the first one's
    // preview deliberately lands LAST, which is the reported failure's own
    // ordering ("the first preview then lands and the dialog opens").
    fetchByTask({
      7: { body: { success: true, asked: 3, kept: 0, subtree: 3 }, delay: 20 },
      8: { body: { success: true, asked: 1, kept: 0, subtree: 1 }, delay: 0 },
    });

    const unsubscribe = subscribeDelete(() => {});
    const first = askDelete(7);
    const second = askDelete(8);

    await flush(40);

    const open = readPendingDeleteFacts();

    expect(open).not.toBeNull();
    expect(open?.asked).toBe(1);
    expect(open?.subtree).toBe(1);

    // The answer the reader gives belongs to the task they pressed last.
    answerDelete('delete');

    expect(await second).toBe('delete');
    expect(await first).toBeNull();
    unsubscribe();
  });

  it('a second ask while the first question is already on screen replaces it, and the first is never answered', async () => {
    fetchByTask({
      7: { body: { success: true, asked: 3, kept: 0, subtree: 3 }, delay: 0 },
      8: { body: { success: true, asked: 1, kept: 0, subtree: 1 }, delay: 0 },
    });

    const unsubscribe = subscribeDelete(() => {});
    const first = askDelete(7);

    await flush();
    expect(readPendingDeleteFacts()?.asked).toBe(3);

    const second = askDelete(8);

    // Closed the instant the new ask started — not left up for the reader to
    // answer about a task they have moved on from.
    expect(readPendingDeleteFacts()).toBeNull();
    expect(await first).toBeNull();

    await flush();
    expect(readPendingDeleteFacts()?.asked).toBe(1);

    answerDelete('promote');
    expect(await second).toBe('promote');
    unsubscribe();
  });

  it('the superseded ask never reaches the confirm fallback either, with no host mounted', async () => {
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    fetchByTask({
      7: { body: { success: true, asked: 0, kept: 0, subtree: 3 }, delay: 20 },
      8: { body: { success: true, asked: 0, kept: 0, subtree: 1 }, delay: 0 },
    });

    const first = askDelete(7);
    const second = askDelete(8);

    await flush(40);

    expect(await first).toBeNull();
    expect(await second).toBe('delete');
    // One question asked, and it is the one the reader pressed last.
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain('1 sub-task goes to the bin with it.');
  });
});

// ⚠️ Mutation 3 of the combined check: "let a second press replace the
// answer". `ConfirmDialogHost.test.tsx` keeps the identical test for
// `confirmStore.ts`'s own guard, for the identical reason: two
// `answerDelete` calls landing before React can re-render is exactly what a
// modal that "takes a moment to close" produces.
describe('the first answer is the only answer', () => {
  it('a second answerDelete call after the first neither throws nor changes the outcome', async () => {
    fetchOk({ success: true, asked: 1, kept: 0, subtree: 1 });

    const unsubscribe = subscribeDelete(() => {});
    const promise = askDelete(7);
    await flush();

    expect(() => {
      answerDelete('promote');
      answerDelete('delete');
    }).not.toThrow();

    expect(await promise).toBe('promote');
    unsubscribe();
  });

  it('readDeleteAnswered is false once the pending question has actually cleared', async () => {
    fetchOk({ success: true, asked: 1, kept: 0, subtree: 1 });

    const unsubscribe = subscribeDelete(() => {});
    const promise = askDelete(7);
    await flush();

    answerDelete('delete');
    await promise;

    expect(readDeleteAnswered()).toBe(false);
    expect(readPendingDeleteFacts()).toBeNull();
    unsubscribe();
  });
});

describe('dismissal resolves null', () => {
  it('answerDelete(null) resolves null, distinct from either real answer', async () => {
    fetchOk({ success: true, asked: 1, kept: 0, subtree: 1 });

    const unsubscribe = subscribeDelete(() => {});
    const promise = askDelete(7);
    await flush();

    answerDelete(null);

    expect(await promise).toBeNull();
    unsubscribe();
  });
});

// ⚠️ "With no host mounted" restates the reference suite's two
// UIkit-absence questions: `listeners.size === 0` (nobody subscribed) is
// this store's own equivalent of `!modal || !window.UIkit ||
// !window.UIkit.modal`.
describe('the fallback, with no host mounted', () => {
  it('never asks a question — readPendingDeleteFacts stays null throughout', async () => {
    fetchOk({ success: true, asked: 2, kept: 0, subtree: 2 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    const promise = askDelete(7);

    // "Throughout" means before the preview settles too — not only after,
    // which is all a single post-flush read could ever prove.
    expect(readPendingDeleteFacts()).toBeNull();

    await flush();

    expect(readPendingDeleteFacts()).toBeNull();
    expect(await promise).toBe('delete');
  });

  // Mutation 5 of the combined check: "the no-host fallback answers
  // 'promote'". A one-line confirm() cannot offer two answers, so it must
  // never be the gentler one.
  it('never answers promote, however the confirm is accepted', async () => {
    fetchOk({ success: true, asked: 2, kept: 0, subtree: 2 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    expect(await askDelete(7)).toBe('delete');
  });

  it('declining the confirm deletes nothing', async () => {
    fetchOk({ success: true, asked: 0, kept: 0, subtree: 0 });
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    expect(await askDelete(7)).toBeNull();
  });

  it('the composed line carries the count the server gave, not a guess', async () => {
    fetchOk({ success: true, asked: 2, kept: 0, subtree: 4 });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    await askDelete(7);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toMatch(/4/);
  });

  // Mutation 6 of the combined check: "t() instead of tChoice() for
  // delete_take_note". `en.js`'s own value for that key is the plain
  // `singular|plural` shape (`:count sub-task goes…|:count sub-tasks go…`);
  // a bare `t()` call returns it WHOLE, pipe included, and `:count` would
  // never even be substituted since `t()` was not given `{ count }`. Real
  // strings loaded above, so this is not fooled by a key with no pipe to
  // lose in the first place.
  it('the composed line has chosen a branch — no raw "|" from an un-split choice string', async () => {
    fetchOk({ success: true, asked: 2, kept: 0, subtree: 4 });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    await askDelete(7);

    expect(confirmSpy.mock.calls[0][0]).not.toContain('|');
    expect(confirmSpy.mock.calls[0][0]).toContain('4 sub-tasks go to the bin with it.');
  });

  it('says nothing about a subtree when the preview never answered — unknown is not a count', async () => {
    fetchStatus(false);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    await askDelete(7);

    expect(confirmSpy.mock.calls[0][0]).not.toMatch(/\d/);
  });
});

describe('the window.TasksDeleteDialog shim', () => {
  // `confirmStore.ts`'s own docblock is the record of why an effect would be
  // too late: this is published at MODULE SCOPE, on import, not from a React
  // effect — proved here by reading it with nothing rendered at all.
  it('is already published purely by importing the store', () => {
    const shim = (window as unknown as { TasksDeleteDialog?: { ask: (id: number | string) => Promise<unknown> } })
      .TasksDeleteDialog;

    expect(shim).toBeTruthy();
    expect(typeof shim?.ask).toBe('function');
  });

  it('is the very function askDelete exports — same signature, same behaviour', async () => {
    fetchOk({ success: true, asked: 0, kept: 0, subtree: 0 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    const shim = (window as unknown as { TasksDeleteDialog: { ask: typeof askDelete } }).TasksDeleteDialog;

    expect(await shim.ask(99)).toBe('delete');
  });
});
