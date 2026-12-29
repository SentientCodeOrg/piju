/// <reference types="node" />
/**
 * The desktop note pane in a live room (collaborative-editing plan §4.5, §5.6,
 * §7 P5), on the prose engine, against the REAL collaboration server
 * (`collab/src/server.ts`) with Laravel stubbed: outbox first, then join; the
 * presence ping takes nothing into a bound box's row; the room's stores do.
 */
import { createHash, createHmac } from 'node:crypto';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
// @ts-expect-error -- `ws` ships no types; only its constructor is used here.
import WebSocket from 'ws';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { append, entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { Answer } from '../../../../../collab/src/laravel';
import { createCollab } from '../../../../../collab/src/server';
import { contextOf } from '../../../../../resources/js/web/proseEditor/mount';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox } from '../../rich/__tests__/richTest';
import { Notes, PRESENCE_EVERY, writeFreshNote, type DesktopNote } from '../Notes';
import { localDb, ownEverything } from './fixture';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));

const SECRET = 'ticket-secret';
/** The row's `updated_at` as the server stamped it — far from this machine's clock on purpose. */
const STAMP = '2030-02-03T04:05:06+00:00';
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex');
const servers: Array<ReturnType<typeof createCollab>['server']> = [];

beforeAll(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  (globalThis as { WebSocket: unknown }).WebSocket = class extends WebSocket {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols, { headers: { Origin: window.location.origin } });
    }
  };
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((s) => s.destroy()));
});

function mint(role = 'rw'): string {
  const json = Buffer.from(JSON.stringify({ u: 1, t: GALA, d: 'note.700', r: role, s: 1, e: Math.floor(Date.now() / 1000) + 300 }));

  return json.toString('base64url') + '.' + createHmac('sha256', SECRET).update(json).digest('base64url');
}

async function serve(column: string): Promise<{ port: number; column: () => string }> {
  let now = column;
  let state: string | null = null;
  const { server } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([window.location.origin]), pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, backoff: () => 30, log: () => undefined,
    internal: async (verb, p): Promise<Answer> => {
      const sha = sha1(now);
      if (verb === 'load') return { status: 200, body: { id: state ? 7 : null, markdown: now, sha, state, state_sha: sha } };
      if (verb === 'head') return { status: 200, body: { unchanged: true } };
      if (p.base_sha !== sha) return { status: 409, body: { markdown: now, sha } };
      const echo = p.seed === true || p.markdown === now;
      if (!echo) now = p.markdown as string;
      state = p.state as string;
      return { status: 200, body: { id: 7, sha: sha1(now), markdown: now, echo, updated_at: STAMP } };
    },
  });
  await server.listen();
  servers.push(server);
  return { port: server.address.port, column: () => now };
}

it('joins only once the outbox is empty, takes nothing from the presence ping while bound, and writes the row from the room\'s stores', async () => {
  const db = await localDb();
  await ownEverything(db);
  const first = (await readNote(db, GALA, 10, 700))!;
  const { port, column } = await serve(first.body ?? "");
  // A write of this note still queued on this device: the room waits for it.
  await append(db, { tenantId: GALA, type: 'note.update', args: { note_id: 700, body: first.body } });

  const asked: string[] = [];
  const transport = vi.fn(async (request: { path: string }) => {
    asked.push(request.path);
    if (request.path.endsWith('/collab-ticket')) {
      return { status: 200, headers: {}, body: { collab: true, ticket: mint(), schema: 1, doc: 'note.700', role: 'rw', url: `ws://127.0.0.1:${port}/collab/` } };
    }
    return { status: 200, headers: {}, body: { success: true, editors: [], updated_at: '2026-10-05T10:00:00+00:00', updated_by: 2, updated_by_name: 'Ana', title: 'Running order', body: 'Theirs, from the ping.' } };
  });
  const taken = vi.fn();
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];

  function Host() {
    const [selected, setSelected] = useState<DesktopNote>(first);
    return <Notes alone db={db} data={data} folders={folders} selectedId={700} selected={selected} transport={transport as never}
      online labels={workLabels()} prose={{ people: [], wiki: new Map(), links: async () => [] } as never} onCommand={vi.fn(async () => true)} onSelect={() => {}}
      takeFresh={async fresh => {
        taken(fresh);
        const took = await writeFreshNote(db, fresh);
        if (took) setSelected((await readNote(db as Db, GALA, 10, 700))!);
        return took;
      }} />;
  }

  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  render(<Host />);
  await richBox('Note');
  const ctx = () => contextOf('desktop-' + GALA + '-700-note-box')!;

  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(asked.filter((path) => path.endsWith('/collab-ticket'))).toEqual([]);
  // ⚠️ NOT FROZEN WHILE IT WAITS (P5 review 5): today's editor until a ticket is granted.
  expect(ctx().input.getAttribute('contenteditable')).toBe('true');
  // The sync took it.
  await db.run('delete from queue');
  await waitFor(() => expect(ctx().mode).toBe('room'), { timeout: 5000 });

  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked.some((path) => path.endsWith('/presence'))).toBe(true);
  expect(taken).not.toHaveBeenCalled();

  const { view } = ctx();
  view.dispatch(view.state.tr.insertText(' Live.', view.state.doc.firstChild!.nodeSize - 1));
  await waitFor(() => expect(column()).toBe(first.body + ' Live.'));
  await waitFor(() => expect(taken).toHaveBeenCalledTimes(1));
  expect(taken.mock.calls[0][0]).toMatchObject({ tenantId: GALA, id: 700, body: first.body + ' Live.' });
  expect(taken.mock.calls[0][0]).not.toHaveProperty('updatedBy');
  // The server's stamp, never this device's clock (P5 review 9).
  expect(taken.mock.calls[0][0].updatedAt).toBe(STAMP);
  expect((await db.get<{ body: string }>('select body from notes where tenant_id = ? and id = 700', [GALA]))!.body).toBe(first.body + ' Live.');
  // Nothing went to the outbox: the room wrote it.
  expect(await entries(db, GALA)).toEqual([]);
}, 20_000);

it('bound, Download and the AI write no classic body: the AI inserts as one transaction in the room (P5 review 2, 8)', async () => {
  const db = await localDb();
  await ownEverything(db);
  const first = (await readNote(db, GALA, 10, 700))!;
  const { port, column } = await serve(first.body ?? '');
  const transport = vi.fn(async (request: { path: string }) => {
    if (request.path.endsWith('/collab-ticket')) {
      return { status: 200, headers: {}, body: { collab: true, ticket: mint(), schema: 1, doc: 'note.700', role: 'rw', url: `ws://127.0.0.1:${port}/collab/` } };
    }
    if (request.path.endsWith('/ai')) return { status: 200, headers: {}, body: { success: true, notes: true, tasks: true } };
    if (request.path.includes('/ai/')) return { status: 200, headers: {}, body: { success: true, text: 'The gist.', base: first.body } };
    return { status: 200, headers: {}, body: { success: true, editors: [] } };
  });
  const onCommand = vi.fn(async () => true);
  const saveNote = vi.fn().mockResolvedValue(true);
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];

  render(<Notes alone db={db} data={data} folders={folders} selectedId={700} selected={first} transport={transport as never} saveNote={saveNote}
    online labels={workLabels()} prose={{ people: [], wiki: new Map(), links: async () => [] } as never} onCommand={onCommand} onSelect={() => {}} />);
  await richBox('Note');
  const ctx = () => contextOf('desktop-' + GALA + '-700-note-box')!;
  await waitFor(() => expect(ctx().mode).toBe('room'), { timeout: 5000 });
  const bodies = () => (onCommand.mock.calls as unknown as Array<[{ edits?: { body?: string } }]>).filter(([command]) => command.edits?.body !== undefined);

  // Typed in the room, ahead of Node's store.
  const { view } = ctx();
  view.dispatch(view.state.tr.insertText(' Live.', view.state.doc.firstChild!.nodeSize - 1));
  const pane = await screen.findByTestId('notes-pane');
  fireEvent.click(within(pane).getByRole('button', { name: t('note_share') }));
  fireEvent.click(within(pane).getByRole('menuitem', { name: t('note_download_md') }));
  await waitFor(() => expect(saveNote).toHaveBeenCalledWith(GALA, expect.objectContaining({ body: expect.stringContaining(' Live.') }), expect.anything(), true, 'md'));
  expect(bodies()).toEqual([]);

  fireEvent.click(await screen.findByLabelText('AI'));
  fireEvent.click(screen.getByText('Summarise'));
  await waitFor(() => expect(screen.getByTestId('notes-ai-text').textContent).toBe('The gist.'));
  fireEvent.click(screen.getByText('Insert at top'));
  await waitFor(() => expect(ctx().view.state.doc.firstChild!.textContent).toBe('The gist.'));
  await waitFor(() => expect(column().startsWith('The gist.\n\n')).toBe(true));
  expect(bodies()).toEqual([]);
}, 20_000);

/** D9: a reader who may not write watches the note's room in a read-only box, not the read body. */
async function viewer(options: { said?: string; online?: boolean; port?: number; body?: string }) {
  document.head.innerHTML = `<meta name="piju-editor" content="${options.said ?? 'prose on'}">`;
  const db = await localDb();
  await ownEverything(db);
  const first = { ...(await readNote(db, GALA, 10, 700))!, canEdit: false, ...(options.body === undefined ? {} : { body: options.body }) };
  const transport = vi.fn(async (request: { path: string }) => request.path.endsWith('/collab-ticket')
    ? { status: 200, headers: {}, body: { collab: true, ticket: mint('ro'), schema: 1, doc: 'note.700', role: 'ro', url: `ws://127.0.0.1:${options.port}/collab/` } }
    : { status: 200, headers: {}, body: { success: true, editors: [] } });
  const onCommand = vi.fn(async () => true);
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];

  render(<Notes alone db={db} data={data} folders={folders} selectedId={700} selected={first} transport={transport as never}
    online={options.online ?? true} labels={workLabels()} prose={{ people: [], wiki: new Map(), links: async () => [] } as never} onCommand={onCommand} onSelect={() => {}} />);

  const asked = () => transport.mock.calls.filter(([request]) => request.path.endsWith('/collab-ticket'));
  const ctx = () => contextOf('desktop-' + GALA + '-700-note-box');

  return { db, first, onCommand, asked, ctx, body: () => screen.queryByTestId('notes-pane-body') };
}

it('D9: a viewer gets a read-only box on the note\'s room: it asks the ticket, joins, never writes, and the read body is not drawn', async () => {
  const { port } = await serve('Peer wrote this');
  const { db, onCommand, asked, ctx, body } = await viewer({ port });

  await waitFor(() => expect(ctx()?.mode).toBe('room'), { timeout: 5000 });
  expect(asked()).toHaveLength(1);
  expect(ctx()!.input.getAttribute('contenteditable')).toBe('false');
  expect(ctx()!.box.classList.contains('is-readonly')).toBe(true);
  expect(ctx()!.input.textContent).toBe('Peer wrote this');
  expect(body()?.querySelector('.tasks-markdown:not([data-rich-input])')).toBeNull();
  // A viewer's refused edit: nothing queued, nothing saved.
  const { view } = ctx()!;
  view.dispatch(view.state.tr.insertText(' Mine.', view.state.doc.firstChild!.nodeSize - 1));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(onCommand).not.toHaveBeenCalled();
  expect(await entries(db, GALA)).toEqual([]);
}, 20_000);

it('D9: collab off, or the old engine: the read pane as before, no box and no ticket', async () => {
  for (const said of ['prose off', 'rich on']) {
    const { asked, ctx, body } = await viewer({ said, port: 1 });

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(ctx()).toBeUndefined();
    expect(asked()).toEqual([]);
    expect(body()?.querySelector('.tasks-markdown')).not.toBeNull();
    cleanup();
  }
});

it('D9: offline: the read pane as before, no box and no ticket', async () => {
  const { asked, ctx, body } = await viewer({ online: false, port: 1 });

  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(ctx()).toBeUndefined();
  expect(asked()).toEqual([]);
  expect(body()?.querySelector('.tasks-markdown')).not.toBeNull();
});

it('D9: the contents list still jumps, to the Nth heading of the watching box', async () => {
  const body = '## Agenda\n\nThe bar.\n\n## Budget\n\nAgreed.';
  const { port } = await serve(body);
  const { ctx } = await viewer({ port, body });

  await waitFor(() => expect(ctx()?.mode).toBe('room'), { timeout: 5000 });
  const contents = await screen.findByTestId('notes-pane-contents');
  const heading = ctx()!.input.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')[1]!;
  const scroll = vi.fn();
  heading.scrollIntoView = scroll;
  fireEvent.click(within(contents).getAllByRole('link')[1]!);
  expect(scroll).toHaveBeenCalled();
}, 20_000);

