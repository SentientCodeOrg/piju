/**
 * H11, a desktop post-it's box, on the PROSE engine through the real
 * `mountEditor` -> `mountEditorBox` (collaborative-editing plan §7 P3): no mock
 * of the editor. Seed, an attachment image from the board's prose, typing, a
 * blur commit that reaches the field, and the unwire.
 */
import { beforeAll, expect, it } from 'vitest';
import { contextOf } from '../../../../../resources/js/web/proseEditor/mount';
import { richLabels } from '../../../../../resources/js/ui/app/__tests__/richLabels';
import { mountEditor } from '../PostIts';

beforeAll(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

it('a post-it box mounts prose over its own chrome, commits on blur and unwires', async () => {
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  const editor = mountEditor(panel, {
    id: 9, title: 'x', body: 'Count\n\n![hall](/attachments/5/preview)', canWrite: true, openUrl: '/notes/9/open', spaceName: null, saveUrl: '',
    noteHtml: '<p>Count</p><p><img src="/attachments/5/preview" alt="hall" /></p>', richLabels: richLabels(), postitColour: null, defaultPostitColour: null,
  } as unknown as Parameters<typeof mountEditor>[1], {
    people: [{ id: 3, name: 'Ada' }], wiki: new Map(), links: async () => [], image: async id => `asset://localhost/${id}`,
  });
  await expect.poll(() => editor.box.getAttribute('data-rich-engine')).toBe('prose');
  const ctx = contextOf(editor.box.id)!;

  expect(ctx.field).toBe(editor.field);
  expect(ctx.input.getAttribute('data-rich-wired')).toBe('1');
  const img = ctx.input.querySelector('img[src^="/attachments/"]')!;
  await expect.poll(() => img.getAttribute('srcset')).toBe('asset://localhost/5');

  let changes = 0;
  editor.field.addEventListener('change', () => { changes += 1; });
  ctx.view.dispatch(ctx.view.state.tr.insertText(' twice', 6));
  expect(editor.field.value).toBe('Count twice\n\n![hall](/attachments/5/preview)');
  ctx.input.dispatchEvent(new Event('blur'));
  expect(changes).toBe(1);

  editor.unwire();
  expect(contextOf(editor.box.id)).toBeUndefined();
  panel.remove();
});

it('P5: a post-it box joins its note\'s room through the port it is handed, and a store reaches the host', async () => {
  const { createHash, createHmac } = await import('node:crypto');
  // @ts-expect-error -- `ws` ships no types; only its constructor is used here.
  const { default: WebSocket } = await import('ws');
  const { createCollab } = await import('../../../../../collab/src/server');
  (globalThis as { WebSocket: unknown }).WebSocket = class extends WebSocket {
    constructor(url: string, protocols?: string | string[]) { super(url, protocols, { headers: { Origin: window.location.origin } }); }
  };
  const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');
  let column = 'Count';
  const { server } = createCollab({
    port: 0, ticketSecret: 's', origins: new Set([window.location.origin]), pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, log: () => undefined,
    internal: async (verb, p) => {
      if (verb === 'load') return { status: 200, body: { id: null, markdown: column, sha: sha1(column), state: null } };
      if (verb === 'head') return { status: 200, body: { unchanged: true } };
      const echo = p.seed === true || p.markdown === column;
      if (!echo) column = p.markdown as string;
      return { status: 200, body: { id: 7, sha: sha1(column), markdown: column, echo } };
    },
  });
  await server.listen();
  const json = Buffer.from(JSON.stringify({ u: 1, t: 1, d: 'note.9', r: 'rw', s: 1, e: Math.floor(Date.now() / 1000) + 300 }));
  const ticket = json.toString('base64url') + '.' + createHmac('sha256', 's').update(json).digest('base64url');
  const stored: string[] = [];
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  const editor = mountEditor(panel, {
    id: 9, title: 'x', body: 'Count', canWrite: true, openUrl: '/notes/9/open', spaceName: null, saveUrl: '',
    noteHtml: '<p>Count</p>', richLabels: richLabels(), postitColour: null, defaultPostitColour: null,
  } as unknown as Parameters<typeof mountEditor>[1], undefined, {
    port: { doc: 'note', id: 9, ticket: async () => ({ collab: true, ticket, schema: 1, doc: 'note.9', role: 'rw', url: `ws://127.0.0.1:${server.address.port}/collab/` }) },
    stored: markdown => { stored.push(markdown); },
  });
  await expect.poll(() => editor.box.hasAttribute('data-rich-room')).toBe(true);
  const ctx = contextOf(editor.box.id)!;
  ctx.view.dispatch(ctx.view.state.tr.insertText(' twice', 6));
  await expect.poll(() => stored).toEqual(['Count twice']);

  editor.unwire();
  panel.remove();
  await server.destroy();
});
