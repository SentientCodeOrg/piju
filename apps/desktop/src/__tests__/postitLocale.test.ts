import { waitFor } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { notePostItLabels } from '@piju/ui/generated/note-postit';
import { t } from '../../../../resources/js/lang/store.js';
import { desktopLocale } from '../locale';
import { richWords } from '../rich/ProseHtml';

/** B2: a post-it window starts in the locale main last loaded (`desktop.locale`), not in English. */
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const asked = vi.hoisted(() => [] as unknown[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({ ...await importOriginal<typeof import('@tauri-apps/api/core')>(), invoke: async (_: string, args: unknown) => { asked.push(args); } }));
const win = vi.hoisted(() => ({
  label: 'postit-1-700',
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  setAlwaysOnTop: async () => {}, setSize: async () => {}, setMinSize: async () => {}, close: async () => {},
  onCloseRequested: async () => () => {}, onMoved: async () => () => {}, onResized: async () => () => {},
  outerPosition: async () => ({ x: 0, y: 0 }), innerSize: async () => ({ width: 640, height: 480 }), scaleFactor: async () => 1,
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));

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
  await (await import('../postit')).started;
});

it("draws its note in main's cached locale", async () => {
  expect(desktopLocale()).toBe('it');
  expect(document.documentElement.lang).toBe('it');
  // Only main writes the copy: a window that did could hand another the wrong account's locale.
  expect(writes.filter(key => key === 'desktop.locale')).toEqual([]);
  heard.get('postit:content')!({ payload: {
    tenant: 1, id: 700, people: [], wiki: [], shaded: false, onTop: false, look: { theme: 'light', accent: 'indigo' },
    card: { spec: { id: 700, title: 'Scaletta', body: 'x', canWrite: true, openUrl: '/notes/700/open', spaceName: null, noteHtml: '<p>x</p>', saveUrl: '', richLabels: richWords().labels }, labels: notePostItLabels.it },
  } });
  await waitFor(() => expect(document.querySelector('[data-postit-pin]')).not.toBeNull());
  expect(t('postit_float')).toBe('Sempre in primo piano');
  expect(document.querySelector('[data-postit-pin]')!.getAttribute('aria-label')).toBe('Sempre in primo piano');
});

it("B3: main's `locale-changed` loads the new words here and asks main for the card afresh, then redraws in them", async () => {
  const content = (labels: unknown) => ({ payload: {
    tenant: 1, id: 700, people: [], wiki: [], shaded: false, onTop: false, look: { theme: 'light', accent: 'indigo' },
    card: { spec: { id: 700, title: 'Scaletta', body: 'x', canWrite: true, openUrl: '/notes/700/open', spaceName: null, noteHtml: '<p>x</p>', saveUrl: '', richLabels: richWords().labels }, labels },
  } });
  asked.length = 0;
  await heard.get('locale-changed')!({ payload: 'es' });
  expect(desktopLocale()).toBe('es');
  expect(document.documentElement.lang).toBe('es');
  expect(writes.filter(key => key === 'desktop.locale')).toEqual([]);
  expect(asked).toContainEqual({ event: 'postit:ask', payload: { tenant: 1, id: 700 } });
  heard.get('postit:content')!(content(notePostItLabels.es));
  await waitFor(() => expect(document.querySelector('[data-postit-pin]')?.getAttribute('aria-label')).toBe('Siempre visible'));
  // The same locale again is no news: nothing asked.
  asked.length = 0;
  await heard.get('locale-changed')!({ payload: 'es' });
  expect(asked).toEqual([]);
});
