import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Transport } from '@piju/core/wire/types';
import { CACHE_KEY, editorSwitches } from '../../../../../resources/js/web/editorBox';
import { refreshEditor, setEditorTransport } from '../editor';

beforeEach(() => { window.localStorage.clear(); document.head.innerHTML = ''; });
afterEach(() => setEditorTransport(null));

const answering = (body: unknown, status = 200) => vi.fn(async () => ({ status, body })) as unknown as Transport;

it('caches the `editor` field of /api/v1/live, which the dispatcher then reads', async () => {
  const transport = answering({ live: null, editor: 'prose off' });
  setEditorTransport(transport);
  await refreshEditor();

  expect(vi.mocked(transport).mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/api/v1/live' });
  expect(window.localStorage.getItem(CACHE_KEY)).toBe('prose off');
  expect(editorSwitches()).toEqual({ engine: 'prose', collab: 'off' });
});

it('defaults to rich when never asked, and keeps the cache on an offline, refused or odd answer', async () => {
  expect(editorSwitches().engine).toBe('rich');
  window.localStorage.setItem(CACHE_KEY, 'prose off');

  for (const transport of [
    vi.fn(async () => { throw new Error('offline'); }) as unknown as Transport,
    answering({ message: 'no' }, 401),
    answering({ editor: 'something else' }),
    answering({ live: null }),
  ]) {
    setEditorTransport(transport);
    await refreshEditor();
    expect(window.localStorage.getItem(CACHE_KEY)).toBe('prose off');
  }
});

it('does nothing signed out', async () => {
  setEditorTransport(null);
  await refreshEditor();
  expect(window.localStorage.getItem(CACHE_KEY)).toBeNull();
});
