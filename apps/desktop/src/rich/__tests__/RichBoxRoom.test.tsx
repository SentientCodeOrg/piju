/// <reference types="node" />
/**
 * H7/H8 in a live room (collaborative-editing plan §4.5, §5.6, §7 P5): the real
 * `RichBox` -> `mountEditorBox` -> prose engine -> `proseEditor/collab.ts`,
 * against the REAL collaboration server (`collab/src/server.ts`) over real
 * WebSockets, Laravel stubbed at its three endpoints.
 */
import { createHash, createHmac } from 'node:crypto';

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- `ws` ships no types; only its constructor is used here.
import WebSocket from 'ws';

import type { Answer, Internal } from '../../../../../collab/src/laravel';
import { createCollab } from '../../../../../collab/src/server';
import { providerOf } from '../../../../../resources/js/web/proseEditor/collab';
import { contextOf } from '../../../../../resources/js/web/proseEditor/mount';
import type { RoomPort, Ticket } from '../../../../../resources/js/web/proseEditor/types';
import { RichBox, type RichBoxProps } from '../RichBox';
import { richBox } from './richTest';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));

const SECRET = 'ticket-secret';
const ID = 'desktop-1-1-note';
const prose = { people: [{ id: 2, name: 'Bea' }], wiki: new Map<string, number>(), links: async () => [] };
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex');

function mint(u: number, life = 300): string {
  const json = Buffer.from(JSON.stringify({ u, t: 1, d: 'note.1', r: 'rw', s: 1, e: Math.floor(Date.now() / 1000) + life }));

  return json.toString('base64url') + '.' + createHmac('sha256', SECRET).update(json).digest('base64url');
}

/** `CollabDocs` for one note. */
function laravel(column: string): { internal: Internal; state: { column: string; gone: boolean } } {
  const state = { column, gone: false, stored: null as string | null };

  return {
    state,
    internal: async (verb, p): Promise<Answer> => {
      const sha = sha1(state.column);

      if (verb === 'load') return { status: 200, body: { id: state.stored ? 7 : null, markdown: state.column, sha, state: state.stored, state_sha: sha } };
      if (verb === 'head') return { status: 200, body: { unchanged: true } };
      if (state.gone) return { status: 410, body: {} };
      if (p.base_sha !== sha) return { status: 409, body: { markdown: state.column, sha } };
      const echo = p.seed === true || p.markdown === state.column;
      if (!echo) state.column = p.markdown as string;
      state.stored = p.state as string;
      return { status: 200, body: { id: 7, sha: sha1(state.column), markdown: state.column, echo } };
    },
  };
}

const servers: Array<ReturnType<typeof createCollab>['server']> = [];

beforeAll(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  // ⚠️ jsdom's global WebSocket is Node's (undici), whose events jsdom cannot carry: `ws`, with the page's Origin.
  (globalThis as { WebSocket: unknown }).WebSocket = class extends WebSocket {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols, { headers: { Origin: window.location.origin } });
    }
  };
});

afterEach(async () => {
  cleanup();
  await Promise.all(servers.splice(0).map((s) => s.destroy()));
});

async function room(column: string): Promise<{ port: number; laravel: ReturnType<typeof laravel>; server: ReturnType<typeof createCollab>['server'] }> {
  const stub = laravel(column);
  const { server } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([window.location.origin]), internal: stub.internal,
    pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, backoff: () => 30, log: () => undefined,
  });

  await server.listen();
  servers.push(server);

  return { port: server.address.port, laravel: stub, server };
}

function collab(port: number, asked: string[] = [], life = 300): RoomPort {
  return {
    doc: 'note',
    id: 1,
    ticket: async (): Promise<Ticket> => {
      asked.push('ticket');

      return { collab: true, ticket: mint(1, life), schema: 1, doc: 'note.1', role: 'rw', url: `ws://127.0.0.1:${port}/collab/` };
    },
  };
}

function mount(props: Partial<RichBoxProps> & Pick<RichBoxProps, 'stored'>) {
  const onSave = vi.fn(async () => true);
  const onDraft = vi.fn();
  const onStored = vi.fn();
  const onRoom = vi.fn();
  const view = render(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} onStored={onStored} onRoom={onRoom} {...props} />);

  return { onSave, onDraft, onStored, onRoom, view };
}

const ctx = () => contextOf(`${ID}-box`)!;
const bound = () => contextOf(`${ID}-box`)?.mode === 'room';

function type(text: string): void {
  const { view } = ctx();

  view.dispatch(view.state.tr.insertText(text, view.state.doc.firstChild!.nodeSize - 1));
}

describe('RichBox in a live room', () => {
  it('saves nothing while bound, writes the draft per keystroke and clears it once Node has every edit; a store reaches the host', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave, onDraft, onStored, onRoom, view } = mount({ stored: 'alpha', collab: collab(port) });
    const input = await richBox('Note');

    await waitFor(() => expect(bound()).toBe(true));
    expect(onRoom).toHaveBeenLastCalledWith(true);

    type(' beta');
    expect(onDraft).toHaveBeenLastCalledWith('alpha beta', 'alpha');
    await waitFor(() => expect(onDraft).toHaveBeenLastCalledWith(undefined, 'alpha'));

    fireEvent.blur(input);
    await waitFor(() => expect(laravel.state.column).toBe('alpha beta'));
    await waitFor(() => expect(onStored).toHaveBeenCalledWith('alpha beta', null));

    // A fresher projection (the local row the store just wrote) fills nothing under the room.
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="from a pull" collab={collab(port)} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ctx().view.state.doc.textContent).toBe('alpha beta');
    // …and moves no base: the draft is still based on what the room stored.
    type(' gamma');
    expect(onDraft).toHaveBeenLastCalledWith('alpha beta gamma', 'alpha beta');

    // Unmounted with that keystroke in flight: Node has it (or the draft does); no save.
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('a surviving draft goes to the outbox as a based save BEFORE the ticket is asked (outbox first, then join)', async () => {
    const { port } = await room('alpha');
    const order: string[] = [];
    const onSave = vi.fn(async (markdown: string, base: string) => { order.push(`save:${markdown}:${base}`); return true; });

    mount({ stored: 'alpha', draft: 'alpha, kept offline', draftBase: 'alpha', onSave, collab: collab(port, order) });
    await waitFor(() => expect(bound()).toBe(true));

    expect(order).toEqual(['save:alpha, kept offline:alpha', 'ticket']);
  });

  it('a room closed with text the server never had saves it as a copy on the server\'s last word', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave } = mount({ stored: 'alpha', collab: collab(port) });

    await richBox('Note');
    await waitFor(() => expect(bound()).toBe(true));
    laravel.state.gone = true;
    type(' lost');
    await waitFor(() => expect(bound()).toBe(false));

    expect(onSave.mock.calls).toEqual([['alpha lost', 'alpha', true]]);
  });

  it('P8 review S3: an unmount with its last keystroke in flight waits for Node, then clears the draft — no copy, no draft for the next open', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave, onDraft, view } = mount({ stored: 'alpha', collab: collab(port) });

    await richBox('Note');
    await waitFor(() => expect(bound()).toBe(true));

    // The update goes out late: unacknowledged at the unmount, acknowledged a moment after.
    const ws = (providerOf.get(ctx())!.configuration.websocketProvider as unknown as { webSocket: { send(data: unknown): void } }).webSocket;
    const send = ws.send.bind(ws);

    ws.send = (data: unknown) => void setTimeout(() => send(data), 150);
    type('!');
    expect(ctx().box.hasAttribute('data-rich-unsynced')).toBe(true);
    expect(onDraft).toHaveBeenLastCalledWith('alpha!', 'alpha');
    view.unmount();
    await waitFor(() => expect(laravel.state.column).toBe('alpha!'));
    await waitFor(() => expect(onDraft).toHaveBeenLastCalledWith(undefined, 'alpha!'));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('P8 review S3: unacknowledged when the socket drops, the text goes as a copy and the draft is cleared', async () => {
    const { port } = await room('alpha');
    const { onSave, onDraft, view } = mount({ stored: 'alpha', collab: collab(port) });

    await richBox('Note');
    await waitFor(() => expect(bound()).toBe(true));

    const socket = providerOf.get(ctx())!.configuration.websocketProvider as unknown as { webSocket: WebSocket & { send(data: unknown): void }; shouldConnect: boolean };

    socket.webSocket.send = () => undefined;
    type('!');
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
    socket.shouldConnect = false;
    socket.webSocket.close();
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('alpha!', 'alpha', true));
    expect(onDraft).toHaveBeenLastCalledWith(undefined, 'alpha');
  });

  it('P8 review N4: a draft-seeded box saves its draft once — a ticket refresh in the room saves nothing', async () => {
    const { port } = await room('alpha');
    const asked: string[] = [];
    const onSave = vi.fn(async (markdown: string, base: string) => { asked.push(`save:${markdown}:${base}`); return true; });

    // A 2 s ticket: Node asks for a refresh at 60 % of it, through the same port.
    mount({ stored: 'alpha', draft: 'alpha, kept offline', draftBase: 'alpha', onSave, collab: collab(port, asked, 2) });
    await waitFor(() => expect(bound()).toBe(true));
    await waitFor(() => expect(asked.filter((one) => one === 'ticket')).toHaveLength(2), { timeout: 4000 });

    expect(asked).toEqual(['save:alpha, kept offline:alpha', 'ticket', 'ticket']);
  });

  it('P8 review S4: a fork kept as a comment moves the base to the server\'s text and takes the box back to it', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave, onDraft, view } = mount({ stored: 'alpha', collab: collab(port) });
    const input = await richBox('Note');

    await waitFor(() => expect(bound()).toBe(true));
    laravel.state.gone = true;
    type(' lost');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('alpha lost', 'alpha', true));
    // The queue's optimistic row, then the refusal: the server kept the words as a comment, a pull brings its text.
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost" />);
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost" forkKept={1} />);
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="theirs" forkKept={1} />);
    await waitFor(() => expect(ctx().view.state.doc.textContent).toBe('theirs'));

    // The next edit is based on what the server holds: no conflict in the tray.
    type(' and mine');
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith('theirs and mine', 'theirs'));
  });

  it('P8 review S4: typed on after the fork, base and keystrokes stay; the next save forks again (a comment), never an overwrite', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave, onDraft, view } = mount({ stored: 'alpha', collab: collab(port) });
    const input = await richBox('Note');

    await waitFor(() => expect(bound()).toBe(true));
    laravel.state.gone = true;
    type(' lost');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('alpha lost', 'alpha', true));
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost" />);
    type(' more');
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost" forkKept={1} />);
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="theirs" forkKept={1} />);
    await waitFor(() => expect(onDraft).toHaveBeenLastCalledWith('alpha lost more', 'alpha lost'));
    expect(ctx().view.state.doc.textContent).toBe('alpha lost more');

    // Not a based save over `theirs`: a fork, which the server keeps as a comment.
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith('alpha lost more', 'alpha lost', true));
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost more" forkKept={1} />);
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost more" forkKept={2} />);
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="theirs" forkKept={2} />);
    // Kept whole: now base and box move to the server's text together.
    await waitFor(() => expect(ctx().view.state.doc.textContent).toBe('theirs'));
    type('!');
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith('theirs!', 'theirs'));
  });

  // 2026-10-06, PiJu Dev: Laravel AND Node down, the box typed in; Node came back first, so the socket was open but
  // Node could not let it in (no live ticket to give). The desktop unmounts its views on every offline retry tick,
  // and that unmount waited for an ack that could not come and forked the outage typing as a copy.
  it('an unmount while Node has not let the box back in keeps the draft for the next open, and forks nothing', async () => {
    const stub = laravel('alpha');
    const serve = async (port: number) => {
      const { server } = createCollab({
        port, ticketSecret: SECRET, origins: new Set([window.location.origin]), internal: stub.internal,
        pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, backoff: () => 30, log: () => undefined,
      });

      await server.listen();
      servers.push(server);

      return server;
    };
    const first = await serve(0);
    const port = first.address.port;
    let up = true;
    const { onSave, onDraft, view } = mount({
      stored: 'alpha',
      collab: { doc: 'note', id: 1, ticket: async () => (up ? { collab: true, ticket: mint(1, 2), schema: 1, doc: 'note.1', role: 'rw', url: `ws://127.0.0.1:${port}/collab/` } : null) },
    });

    await richBox('Note');
    await waitFor(() => expect(bound()).toBe(true));

    const provider = providerOf.get(ctx())!;
    const socket = provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; status: string };

    up = false; // Laravel down: no ticket can be asked
    servers.splice(servers.indexOf(first), 1);
    await first.destroy();
    socket.webSocket?.close(); // Node down (its process takes the sockets with it)
    await new Promise((resolve) => setTimeout(resolve, 2500)); // the last ticket dies
    await serve(port); // Node back, Laravel still down
    await waitFor(() => expect(socket.status).toBe('connected'), { timeout: 8000 });
    expect(provider.synced).toBe(false);

    type('!');
    expect(onDraft).toHaveBeenLastCalledWith('alpha!', 'alpha');
    view.unmount();
    await new Promise((resolve) => setTimeout(resolve, 3500)); // past SETTLE_WAIT
    expect(onSave).not.toHaveBeenCalled();
    expect(onDraft).toHaveBeenLastCalledWith('alpha!', 'alpha');

    // The view mounts again with that draft: a BASED save (outbox first), which lands on the column when nobody moved it.
    const again = vi.fn(async () => true);

    render(<RichBox id={ID} kind="note" prose={prose} onSave={again} onDraft={vi.fn()} stored="alpha" draft="alpha!" draftBase="alpha"
      collab={{ doc: 'note', id: 1, ticket: async () => null }} />);
    await waitFor(() => expect(again).toHaveBeenCalled());
    expect(again.mock.calls).toEqual([['alpha!', 'alpha']]);
  }, 20_000);

  it('P8 review B2: a fork refused for anything else keeps the words: the base moves, the box is not refilled', async () => {
    const { port, laravel } = await room('alpha');
    const { onSave, onDraft, view } = mount({ stored: 'alpha', collab: collab(port) });
    const input = await richBox('Note');

    await waitFor(() => expect(bound()).toBe(true));
    laravel.state.gone = true;
    type(' lost');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('alpha lost', 'alpha', true));
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha lost" />);
    // Refused (no comment): the pull brings the server's own text back.
    view.rerender(<RichBox id={ID} kind="note" prose={prose} onSave={onSave} onDraft={onDraft} stored="alpha" />);
    expect(ctx().view.state.doc.textContent).toBe('alpha lost');

    // The next commit retries as a fork: never a based save over the server's text.
    type('!');
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith('alpha lost!', 'alpha lost', true));
  });
});
