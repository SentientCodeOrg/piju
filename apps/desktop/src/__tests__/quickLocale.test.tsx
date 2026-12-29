import { waitFor } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { desktopLocale } from '../locale';

/** B2: a quick window starts in the locale main last loaded (`desktop.locale`), not in English. */
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
// S3a: `start()` now asks main for a clipboard prefill through the same
// `quick_emit`/`quick:reply` relay `create`/`loadBoards` already use — this
// file's own scenario has none, but the `call()` it goes through still needs
// an answer, or the promise it returns never settles at all.
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, { payload }: { payload?: { method: string; nonce: number } } = {}) => {
    if (command !== 'quick_emit' || !payload) return;
    setTimeout(() => heard.get('quick:reply')?.({ payload: { nonce: payload.nonce, value: null, look: { theme: 'light', accent: 'indigo' } } }));
  },
}));
const win = vi.hoisted(() => ({
  close: async () => {}, setSize: async () => {}, setPosition: async () => {}, show: async () => {}, setFocus: async () => {},
  outerPosition: async () => ({ x: 0, y: 0 }), scaleFactor: async () => 1,
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => win }));
vi.mock('@tauri-apps/api/window', () => ({ currentMonitor: async () => null }));

/** The window's storage, recording writes: main's copy says Italian. */
const kept = new Map<string, string>([['desktop.locale', 'it']]);
const writes: string[] = [];
beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { writes.push(key); kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); },
    clear: () => kept.clear(),
  });
  document.body.innerHTML = '<div id="root"></div>';
  await (await import('../quick')).started;
});

it("draws its box in main's cached locale", async () => {
  expect(desktopLocale()).toBe('it');
  expect(document.documentElement.lang).toBe('it');
  // Only main writes the copy: a window that did could hand another the wrong account's locale.
  expect(writes.filter(key => key === 'desktop.locale')).toEqual([]);
  const title = quickAddChrome.it.labels.title;
  expect(title).not.toBe(quickAddChrome.en.labels.title);
  await waitFor(() => expect(document.querySelector(`[data-testid="piju-quick-add"] input[aria-label="${title}"]`)).not.toBeNull());
});

it("B3: main's `locale-changed` redraws the open box in the new words, writing no copy", async () => {
  await heard.get('locale-changed')!({ payload: 'es' });
  expect(desktopLocale()).toBe('es');
  expect(writes.filter(key => key === 'desktop.locale')).toEqual([]);
  const title = quickAddChrome.es.labels.title;
  expect(title).not.toBe(quickAddChrome.it.labels.title);
  await waitFor(() => expect(document.querySelector(`[data-testid="piju-quick-add"] input[aria-label="${title}"]`)).not.toBeNull());
});
