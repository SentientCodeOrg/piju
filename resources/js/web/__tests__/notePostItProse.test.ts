/**
 * H6, the web post-it, on the PROSE engine, through the real `mountEditorBox`
 * and the real live-save (collaborative-editing plan §7 P2): no mock of the
 * editor, the dispatcher or `liveSave`. The card is drawn, the engine adopts the
 * chrome and the mirror field, typing + blur posts the body to the card's
 * `saveUrl`, and closing tears the engine down.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { richLabels } from '../../ui/app/__tests__/richLabels';

const calls: Array<{ url: string; body: string }> = [];

function labels(): Record<string, string> {
  return Object.fromEntries(
    ['rename', 'titlePlaceholder', 'titleLabel', 'open', 'shade', 'unshade', 'close', 'bodyPlaceholder', 'bodyLabel', 'readOnly', 'colourButton',
      'colourYellow', 'colourPink', 'colourBlue', 'colourGreen', 'colourOrange', 'colourLilac', 'colourDefault'].map((k) => [k, k]),
  );
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  document.body.innerHTML = '';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  delete (window as { TasksNotePostIt?: unknown }).TasksNotePostIt;
  window.localStorage.clear();
  calls.length = 0;
  vi.resetModules();

  globalThis.fetch = ((url: string, init?: RequestInit): Promise<unknown> => {
    if (init?.method === 'POST') {
      calls.push({ url, body: String(init.body) });

      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ success: true, updated_at: '2026-10-05T10:00:00Z' }) });
    }

    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        success: true,
        note_id: 7,
        title: 'Runbook',
        note: { body: 'Count the float.', prose: { people: {}, wiki: {}, unknown: 'unknown' } },
        canWrite: true,
        openUrl: '/notes/7',
        spaceName: 'Marketing site',
        postitColour: null,
        defaultPostitColour: 'yellow',
        saveUrl: '/notes/7/update',
        labels: labels(),
        rich: { labels: richLabels() },
      }),
    });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  document.body.innerHTML = '';
});

it('mounts the prose engine on the card\'s own chrome, saves on blur, and tears down on close', async () => {
  window.innerWidth = 1280;
  window.innerHeight = 900;
  // After `resetModules`, so this is the registry the post-it's own `import()` fills.
  const { contextOf } = await import('../proseEditor/mount');

  await import('../notePostIt');

  const api = (window as unknown as { TasksNotePostIt: { show(id: number): void } }).TasksNotePostIt;

  api.show(7);

  await vi.waitFor(() => expect(document.getElementById('tasks-postit-box-7')?.getAttribute('data-rich-engine')).toBe('prose'));

  const ctx = contextOf('tasks-postit-box-7')!;
  const mirror = document.getElementById('tasks-postit-body-7') as HTMLTextAreaElement;

  // The engine adopted what the card drew: the mirror field is still beside the box.
  expect(mirror).not.toBeNull();
  expect(ctx.field).toBe(mirror);
  expect(ctx.input.getAttribute('data-rich-wired')).toBe('1');
  expect(ctx.view.state.doc.textContent).toBe('Count the float.');

  // P5: the box asks for its room's ticket where one may be granted (`prose on`); this answer
  // grants none, so the box is today's editor.
  await vi.waitFor(() => expect(ctx.input.getAttribute('contenteditable')).toBe('true'));
  expect(calls.map((call) => call.url)).toEqual(['/notes/7/collab-ticket']);
  calls.length = 0;

  ctx.view.dispatch(ctx.view.state.tr.insertText(' Twice.', ctx.view.state.doc.content.size - 1));
  expect(mirror.value).toBe('Count the float. Twice.');

  ctx.input.dispatchEvent(new Event('blur'));
  await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
  expect(calls[0].url).toBe('/notes/7/update');
  expect(calls[0].body).toContain('Twice.');

  document.querySelector<HTMLElement>('[data-postit-close]')!.click();
  expect(document.getElementById('tasks-postit-box-7')).toBeNull();
  expect(contextOf('tasks-postit-box-7')).toBeUndefined();
});

it('P5: in a room the card saves no body; leaving with text the server never had saves it as a copy', async () => {
  window.innerWidth = 1280;
  window.innerHeight = 900;
  const { contextOf } = await import('../proseEditor/mount');

  await import('../notePostIt');
  (window as unknown as { TasksNotePostIt: { show(id: number): void } }).TasksNotePostIt.show(7);
  await vi.waitFor(() => expect(contextOf('tasks-postit-box-7')?.input.getAttribute('contenteditable')).toBe('true'));
  calls.length = 0;

  const ctx = contextOf('tasks-postit-box-7')!;
  const mirror = document.getElementById('tasks-postit-body-7') as HTMLTextAreaElement;

  // Bound (what `proseEditor/collab.ts` does on sync): the room's store writes the body.
  ctx.box.setAttribute('data-rich-room', '');
  ctx.box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: true } }));
  mirror.value = 'Count the float. Twice.';
  mirror.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(calls).toEqual([]);

  ctx.box.removeAttribute('data-rich-room');
  ctx.box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'Count the float.', keep: true } }));
  await vi.waitFor(() => expect(calls.length).toBe(1));
  expect(calls[0].url).toBe('/notes/7/update');
  expect(JSON.parse(calls[0].body)).toEqual({ body: 'Count the float. Twice.', base: { body: 'Count the float.' }, fork: true });
});

it('P5: a card leaving its room with nothing to keep sends no body, though its field is ahead of the last store', async () => {
  window.innerWidth = 1280;
  window.innerHeight = 900;
  const { contextOf } = await import('../proseEditor/mount');

  await import('../notePostIt');
  (window as unknown as { TasksNotePostIt: { show(id: number): void } }).TasksNotePostIt.show(7);
  await vi.waitFor(() => expect(contextOf('tasks-postit-box-7')?.input.getAttribute('contenteditable')).toBe('true'));
  calls.length = 0;

  const ctx = contextOf('tasks-postit-box-7')!;
  const mirror = document.getElementById('tasks-postit-body-7') as HTMLTextAreaElement;

  ctx.box.setAttribute('data-rich-room', '');
  ctx.box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: true } }));
  // The room typed past its last store (Node stores on a debounce); the card goes, connected.
  mirror.value = 'Count the float. Typed in the room.';
  ctx.box.removeAttribute('data-rich-room');
  ctx.box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'Count the float.', keep: false } }));
  document.querySelector<HTMLElement>('[data-postit-close]')!.click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(calls.filter((call) => call.url === '/notes/7/update' && call.body.includes('body'))).toEqual([]);
});
