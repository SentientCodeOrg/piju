/**
 * `loadRichEditor()` — and the one thing it must not do, which it did.
 *
 * ⚠️ WHY THIS FILE EXISTS. The loader memoised its own FAILURE: `pending` was
 * assigned the `.catch(() => {})` promise whatever happened, so a single
 * failed import left every later box awaiting an already-settled promise,
 * finding `window.TasksRichEditor` absent, and returning without wiring. The
 * reader gets a box that paints and accepts typing and answers nothing — no
 * toolbar, no `@` picker — with an empty console, for the life of the
 * document. The failure that triggers it is ordinary: a deploy renames the
 * hashed chunks and deletes the old ones, so a tab opened beforehand asks for
 * a file that is now a 404.
 *
 * ⚠️ `doMock` PER TEST, NOT `vi.mock` AT THE TOP. A hoisted factory is
 * evaluated once and its result cached for the file, so a counter inside one
 * stops moving after the first test that imports it and "did the second
 * attempt happen?" cannot be asked at all — which is the only question here.
 * `resetModules()` then `doMock()` inside each test gives every test its own
 * fresh copy of both the loader and the chunk it pulls.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Attempts {
  editor: number;
}

/**
 * A fresh loader, over a chunk that counts its own loads and fails on demand.
 *
 * ⚠️ ONE MOCK NOW, NOT TWO. `web/rich/editor.ts` used to be preceded by its
 * own `import('../app/rich-text.js')`, mocked here the same way, so a count
 * could tell the two attempts apart. That file is `web/rich/text.ts` now, a
 * static import inside `web/rich/editor.ts` itself rather than a sibling
 * fetch — there is nothing left for a second mock to count.
 *
 * @param failEditorFor How many attempts at `web/rich/editor.ts` should throw
 *        before it starts succeeding. `0` never fails.
 */
async function freshLoader(failEditorFor = 0): Promise<{
  loadRichEditor: () => Promise<void>;
  attempts: Attempts;
}> {
  const attempts: Attempts = { editor: 0 };

  vi.resetModules();

  vi.doMock('../rich/editor', () => {
    attempts.editor += 1;

    if (attempts.editor <= failEditorFor) {
      throw new Error('Failed to fetch dynamically imported module');
    }

    return { renderPastesWith() {} };
  });

  const { loadRichEditor } = await import('../richEditor');

  return { loadRichEditor, attempts };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock('../rich/editor');
});

describe('loadRichEditor', () => {
  it('fetches once per document and shares the promise with every later caller', async () => {
    const { loadRichEditor, attempts } = await freshLoader();

    await Promise.all([loadRichEditor(), loadRichEditor()]);
    await loadRichEditor();

    expect(attempts.editor).toBe(1);
  });

  it('never rejects, so a blocked script cannot throw inside a layout effect', async () => {
    const { loadRichEditor } = await freshLoader(1);

    await expect(loadRichEditor()).resolves.toBeUndefined();
  });

  /**
   * ⚠️ THE REGRESSION. A failed load has to be forgotten, or the next box —
   * which would have succeeded against the new bundle — never gets to try.
   */
  it('forgets a failed load, so the next box tries again', async () => {
    const { loadRichEditor, attempts } = await freshLoader(1);

    await loadRichEditor();
    expect(attempts.editor).toBe(1);

    // The deploy has settled; the chunk is there now.
    await loadRichEditor();
    expect(attempts.editor).toBe(2);

    // And once it has succeeded it is memoised again, as before.
    await loadRichEditor();
    expect(attempts.editor).toBe(2);
  });

  it('says so in the console rather than failing in silence', async () => {
    const { loadRichEditor } = await freshLoader(1);

    await loadRichEditor();

    expect(console.warn).toHaveBeenCalled();
  });
});
