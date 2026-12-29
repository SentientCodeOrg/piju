/// <reference types="node" />
/**
 * P5 (collaborative-editing plan §7): boxes in a live room, through the real
 * `mountProseBox` and the REAL collaboration server (`collab/src/server.ts`,
 * P4's), over real WebSockets, with Laravel stubbed at its three endpoints —
 * the "fake relay" is Node's own relay with no database behind it.
 */
import { createHash, createHmac } from 'node:crypto';

import { MessageType } from '@hocuspocus/provider';
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding';
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error -- `ws` ships no types; only its constructor is used here.
import WebSocket from 'ws';
import { ySyncPluginKey } from 'y-prosemirror';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { richLabels } from '../../../ui/app/__tests__/richLabels';
import type { Answer, Internal } from '../../../../../collab/src/laravel';
import { createCollab } from '../../../../../collab/src/server';
import { rules } from '../../offline/commands';
import { mountEditorBox } from '../../editorBox';
import { providerOf } from '../collab';
import { contextOf, mountProseBox, ROSTER, WRITE_EVENT } from '../mount';
import { toMarkdownOf } from '../markdown';
import { REMOTE_META, redo, undo, type BoxContext, type NoTicket, type ProseBoxIsland, type ProseBoxPorts, type RoomEvent, type RoomPort, type Ticket } from '../types';

const SECRET = 'ticket-secret';
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const render = (md: string): string => toHtml(md, { mention: (id) => (id === 18 ? 'Nika Anglani' : null), unknown: 'someone', wiki: () => null, hrefs: 'server' });

async function until<T>(fn: () => T, ms = 5000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await sleep(15)) {
    const v = fn();

    if (v) {
      return v as NonNullable<T>;
    }

    if (Date.now() > end) {
      throw new Error('timeout: ' + fn.toString().slice(0, 160));
    }
  }
}

function mint(u: number, r: 'rw' | 'ro' = 'rw', life = 300): string {
  const json = Buffer.from(JSON.stringify({ u, t: 1, d: 'note.1', r, s: 1, e: Math.floor(Date.now() / 1000) + life }));

  return json.toString('base64url') + '.' + createHmac('sha256', SECRET).update(json).digest('base64url');
}

/** `CollabDocs` for one note, as `collab/__tests__/server.test.ts` stubs it. */
class Laravel {
  state: string | null = null;
  stateSha: string | null = null;
  writes: string[] = [];
  off = false;
  gone = false;
  /** How long a store takes: the window in which a drain used to see keystrokes it then never stored (P8). */
  delay = 0;
  /** Laravel cannot answer a `load` (a deploy window): Node refuses the connection `unavailable`. */
  down = false;

  constructor(public column: string) {}

  internal: Internal = async (verb, p): Promise<Answer> => {
    if (verb === 'store' && this.delay > 0) {
      await sleep(this.delay);
    }

    const sha = sha1(this.column);

    if (verb === 'load') {
      if (this.down) {
        return { status: 503, body: {} };
      }

      return { status: 200, body: { id: this.state ? 7 : null, markdown: this.column, sha, state: this.state, state_sha: this.stateSha } };
    }

    if (verb === 'head') {
      return { status: 200, body: { ...(p.known_sha === sha ? { unchanged: true } : { sha, markdown: this.column }), ...(this.off ? { off: true } : {}) } };
    }

    if (this.gone) {
      return { status: 410, body: {} };
    }

    if (p.base_sha !== sha) {
      return { status: 409, body: { markdown: this.column, sha } };
    }

    const echo = p.seed === true || p.markdown === this.column;

    if (!echo) {
      this.column = p.markdown as string;
      this.writes.push(this.column);
    }

    this.state = p.state as string;
    this.stateSha = sha1(this.column);

    return { status: 200, body: { id: 7, sha: sha1(this.column), markdown: this.column, echo } };
  };
}

// ⚠️ jsdom's global WebSocket is Node's (undici), whose events jsdom's `Event` cannot carry.
// `ws` with the page's Origin, as a browser would send it.
beforeAll(() => {
  // A ticket may be granted (`EditorEngine::meta()`); `off` is tested on its own below.
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  (globalThis as { WebSocket: unknown }).WebSocket = class extends WebSocket {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols, { headers: { Origin: window.location.origin } });
    }
  };
});

const servers: Array<ReturnType<typeof createCollab>['server']> = [];
const unmounts: Array<() => void> = [];

const INTERNAL = 'internal-secret';

async function start(laravel: Laravel, pollMs = 60_000, debounceMs = 30): Promise<{ port: number; server: ReturnType<typeof createCollab>['server'] }> {
  const { server } = createCollab({
    port: 0, ticketSecret: SECRET, internalSecret: INTERNAL, origins: new Set([window.location.origin]), internal: laravel.internal,
    pollMs, debounceMs, maxDebounceMs: Math.max(100, debounceMs * 3), backoff: () => 30, log: () => undefined,
  });

  await server.listen();
  servers.push(server);

  return { port: server.address.port, server };
}

interface Box {
  ctx: BoxContext;
  field: HTMLTextAreaElement;
  input: number;
  change: number;
  rooms: Array<{ bound: boolean; left?: { stored: string; keep: boolean } }>;
  stored: string[];
  acked: number;
  text(): string;
}

/** One box, its own host and field, joining `note.1` as user `u`. */
function box(name: string, markdown: string, ticket: () => Promise<Ticket | NoTicket | null>, ports: ProseBoxPorts = {}, extra: Partial<ProseBoxIsland> = {}): Box {
  const host = document.createElement('div');
  const field = document.createElement('textarea');

  field.id = `${name}-field`;
  document.body.append(host, field);

  const out: Box = {
    ctx: null as unknown as BoxContext, field, input: 0, change: 0, rooms: [], stored: [], acked: 0,
    text: () => toMarkdownOf(out.ctx.view.state.doc, document),
  };
  const collab: RoomPort = { doc: 'note', id: 1, ticket };

  unmounts.push(mountProseBox(host, {
    chrome: { ...richEditorChrome.en.specs.note, box: `${name}-box`, value: field.id },
    labels: richLabels(),
    seededHtml: render(markdown),
    markdown,
    boxId: `${name}-box`,
    valueId: field.id,
    editable: true,
    collab,
    ...extra,
  }, ports));
  out.ctx = contextOf(`${name}-box`)!;
  out.ctx.box.addEventListener('input', () => out.input++);
  out.ctx.box.addEventListener('prose:room', (event) => {
    const { bound, stored, keep } = (event as CustomEvent<RoomEvent>).detail;

    out.rooms.push({ bound, ...(bound ? {} : { left: { stored: stored!, keep: keep! } }) });
  });
  out.ctx.box.addEventListener('prose:stored', (event) => out.stored.push((event as CustomEvent<{ markdown: string }>).detail.markdown));
  out.ctx.box.addEventListener('prose:acked', () => out.acked++);
  field.addEventListener('change', () => out.change++);

  return out;
}

const granted = (port: number, u: number, role: 'rw' | 'ro' = 'rw') => async (): Promise<Ticket> => ({ collab: true, ticket: mint(u, role), schema: 1, doc: 'note.1', role, url: `ws://127.0.0.1:${port}/collab/` });

/** Type at the end of the first paragraph, as a keystroke would. */
function type(b: Box, text: string, at?: number): void {
  const { view } = b.ctx;
  const pos = at ?? view.state.doc.firstChild!.nodeSize - 1;

  view.dispatch(view.state.tr.insertText(text, pos));
}

const bound = (b: Box): boolean => b.ctx.mode === 'room';

afterEach(async () => {
  unmounts.splice(0).forEach((off) => off());
  await Promise.all(servers.splice(0).map((s) => s.destroy()));
  document.body.innerHTML = '';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

describe('the key', () => {
  it('REMOTE_META is y-prosemirror\'s own ySyncPluginKey', () => {
    expect((ySyncPluginKey as unknown as { key: string }).key).toBe(REMOTE_META);
  });
});

describe('two boxes in one room', () => {
  it('converge and serialise the same Markdown; one input per local edit, none per remote one, no change ever', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));
    const b = box('b', 'alpha', granted(port, 2));

    await until(() => bound(a) && bound(b));
    expect(a.ctx.box.hasAttribute('data-rich-room')).toBe(true);
    expect(a.rooms).toEqual([{ bound: true }]);

    type(a, ' beta');
    await until(() => b.text() === 'alpha beta');
    type(b, ' gamma');
    await until(() => a.text() === 'alpha beta gamma');

    expect(a.text()).toBe(b.text());
    expect(a.field.value).toBe('alpha beta gamma');
    expect(b.field.value).toBe('alpha beta gamma');
    expect([a.input, b.input]).toEqual([1, 1]);

    a.ctx.input.dispatchEvent(new Event('blur'));
    expect([a.change, b.change]).toEqual([0, 0]);

    await until(() => laravel.column === 'alpha beta gamma');
    await until(() => a.stored.includes('alpha beta gamma'));
    await until(() => a.acked > 0);
  });

  it('N7: seededHtml shows until sync step 2; a second step 2 changes nothing', async () => {
    const laravel = new Laravel('alpha **b**');
    const { port } = await start(laravel);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const a = box('a', 'alpha **b**', async () => { await gate; return granted(port, 1)(); });

    // P5 review 5: while the ticket is asked the box is today's editor, not frozen.
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    expect(a.ctx.input.textContent).toBe('alpha b');
    release();
    await until(() => bound(a));
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    expect(a.input).toBe(0);

    const before = a.ctx.view.state.doc;
    const provider = providerOf.get(a.ctx)!;

    provider.forceSync();
    await until(() => provider.unsyncedChanges === 0);
    expect(a.ctx.view.state.doc).toBe(before);
    expect(a.input).toBe(0);
  });

  it('a viewer\'s box stays read-only in the room and still sees the typing', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));
    const v = box('v', 'alpha', granted(port, 2, 'ro'));

    await until(() => bound(a) && bound(v));
    expect(v.ctx.input.getAttribute('contenteditable')).toBe('false');
    type(a, '!');
    await until(() => v.text() === 'alpha!');
  });
});

describe('§5.6: a bound box takes no content from outside', () => {
  it('the roster\'s fill writes no content, field or baseline under the room', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    ROSTER.fill('a-box', render('stale'), 'stale', true);
    expect(a.text()).toBe('alpha');
    expect(a.field.value).toBe('alpha');
  });
});

describe('§4.5: when there is no room', () => {
  it('a refused ticket leaves today\'s editor at once; too_large says so', async () => {
    const a = box('a', 'alpha', async () => ({ collab: false, reason: 'too_large' }));

    await until(() => a.ctx.box.querySelector('[data-rich-live]'));
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    expect(a.ctx.mode).toBe('local');
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(richLabels().liveTooLarge);
    a.ctx.input.dispatchEvent(new Event('blur'));
    expect(a.change).toBe(1);
  });

  it('a ticket for another schema says reload and stays local', async () => {
    const a = box('a', 'alpha', async () => ({ collab: true, ticket: 'x', schema: 2, doc: 'note.1', url: 'ws://127.0.0.1:1/' }));

    await until(() => a.ctx.box.querySelector('[data-rich-live]'));
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(richLabels().liveReload);
  });

  it('falls back after 5 s without a sync, and never after one', async () => {
    const laravel = new Laravel('alpha');
    const { port, server } = await start(laravel);
    // Nobody listens on port 9: the provider never syncs.
    const lost = box('lost', 'alpha', async () => ({ ...(await granted(port, 1)()), url: 'ws://127.0.0.1:9/' }));
    const a = box('a', 'alpha', granted(port, 2));

    await until(() => bound(a));
    expect(lost.ctx.input.getAttribute('contenteditable')).toBe('false');
    await until(() => lost.ctx.input.getAttribute('contenteditable') === 'true', 6000);
    expect(lost.ctx.mode).toBe('local');

    // Synced, then the server goes: the box keeps its room and its doc, offline.
    await server.destroy();
    servers.splice(0);
    (providerOf.get(a.ctx)!.configuration.websocketProvider as unknown as { webSocket?: WebSocket }).webSocket?.close();
    await until(() => a.ctx.box.querySelector('[data-rich-live]')?.textContent === richLabels().liveOffline);
    await sleep(5200);
    expect(bound(a)).toBe(true);
    type(a, '!');
    expect(a.text()).toBe('alpha!');
  }, 15_000);
});

describe('leaving a room (§6, P4 review)', () => {
  it('off: the box remounts local from the broadcast, its markdown the base, forking nothing', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, 100);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    type(a, ' beta');
    await until(() => laravel.column === 'alpha beta');
    laravel.off = true;
    await until(() => a.rooms.length === 2);

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha beta', keep: false } });
    expect(a.ctx.mode).toBe('local');
    expect(a.ctx.box.hasAttribute('data-rich-room')).toBe(false);
    expect(a.field.value).toBe('alpha beta');
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(richLabels().liveOff);

    // Today's editor again: a blur commits.
    type(a, '!');
    a.ctx.input.dispatchEvent(new Event('blur'));
    expect(a.change).toBe(1);
  });

  /** Two people typing on: a key lands only in a box that takes keys, as in a browser. */
  function typing(...boxes: Box[]): () => void {
    const timer = setInterval(() => boxes.forEach((b) => b.ctx.view.editable && bound(b) && type(b, 'x')), 5);

    return () => clearInterval(timer);
  }

  it('P8: a drain while two people type freezes them first, so the store holds every key and neither forks', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, 100);
    const a = box('a', 'alpha', granted(port, 1));
    const b = box('b', 'alpha', granted(port, 2));

    await until(() => bound(a) && bound(b));
    const stop = typing(a, b);

    await sleep(150);
    laravel.delay = 200; // keys kept coming while the drain's store was on the wire
    laravel.off = true;
    await until(() => a.rooms.length === 2 && b.rooms.length === 2);
    stop();

    expect([a.rooms[1].left!.keep, b.rooms[1].left!.keep]).toEqual([false, false]);
    expect(a.text().length).toBeGreaterThan('alpha'.length + 10);
    expect([a.text(), b.text()]).toEqual([laravel.column, laravel.column]);
    expect(a.ctx.view.editable).toBe(true); // today's editor again
  });

  const flusher = (port: number) => async (body: Record<string, unknown>): Promise<Record<string, any>> => (await fetch(`http://127.0.0.1:${port}/collab/flush`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Collab-Secret': INTERNAL }, body: JSON.stringify({ doc: 'note', id: 1, end: true, ...body }),
  })).json();

  it('P8: a bin while someone types (an ending flush) freezes, stores every key and closes gone after the commit, keeping nothing', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, 60_000, 5000); // only the flush stores
    const a = box('a', 'alpha', granted(port, 1));
    const flush = flusher(port);

    await until(() => bound(a));
    const stop = typing(a);

    await sleep(100);
    // `CollabDocs::flushOne($end)`: ask, store in-process (again on a 409: the room's own store landed), report.
    for (let answer = { status: 409 } as Answer; answer.status === 409;) {
      const room = await flush({});

      if (room.state === undefined) {
        break; // nothing left to store
      }

      const { epoch, ...payload } = room;

      answer = await laravel.internal('store', { doc: 'note', id: 1, seed: false, ...payload });
      await sleep(100); // a frozen box takes no keys while Laravel stores; the room's own debounced store may land
      answer.status === 200 && expect(await flush({ epoch, typists: room.typists, markdown: room.markdown, stored: answer.body })).toEqual({});
    }

    laravel.gone = true;
    expect(await flush({ close: true })).toEqual({}); // `CollabDocs::end()`, after the bin committed (P8 review S1)
    await until(() => a.rooms.length === 2);
    stop();

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: laravel.column, keep: false } });
    expect(a.text()).toBe(laravel.column);
    expect(laravel.column.length).toBeGreaterThan('alpha'.length + 5);
  });

  it('P8: an ending flush with nothing left to store leaves the room to the close after the commit (P8 review S1)', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    type(a, ' beta');
    await until(() => laravel.column === 'alpha beta');
    expect(await flusher(port)({})).toEqual({});
    await sleep(100);
    expect(a.rooms.length).toBe(1); // frozen, still in the room: the action may yet be refused
    expect(await flusher(port)({ close: true })).toEqual({});
    await until(() => a.rooms.length === 2);

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha beta', keep: false } });
  });

  it('gone: text Node never stored is kept (a copy), compared with the last stored word', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    laravel.gone = true;
    type(a, ' beta');
    await until(() => a.rooms.length === 2);

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha', keep: true } });
    expect(a.field.value).toBe('alpha beta');
  });

  // Node's `maxPayload` is twice the room's ceiling (8 MiB): `ws` closes a larger frame 1009, with no reason.
  it('a frame the socket refuses as too big (1009) ends the room too_large and keeps the text, instead of reconnecting for ever', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    laravel.delay = 400; // the words are in no row yet when the socket goes
    type(a, ' beta');
    (providerOf.get(a.ctx)!.configuration.websocketProvider as unknown as { webSocket: WebSocket }).webSocket.send(new Uint8Array(9 * 1024 * 1024));
    await until(() => a.rooms.length === 2);

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha', keep: true } });
    expect(a.field.value).toBe('alpha beta');
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(richLabels().liveTooLarge);
  });

  it('another lineage: the doc is left (kept when it differs) and the box joins again', async () => {
    const laravel = new Laravel('alpha');
    const { port, server } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    server.hocuspocus.documents.get('note.1')!.broadcastStateless(JSON.stringify({ t: 'lineage', id: 99 }));
    await until(() => a.rooms.length >= 2);
    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha', keep: false } });
    await until(() => a.rooms.length === 3 && bound(a));
  });

  it('an unmount while disconnected with unsynced edits keeps the text; acknowledged, it is the room\'s', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));
    const b = box('b', 'alpha', granted(port, 2));

    await until(() => bound(a) && bound(b));
    type(b, '?');
    await until(() => providerOf.get(b.ctx)!.unsyncedChanges === 0);
    unmounts.splice(1, 1)[0]();
    expect(b.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha?', keep: false } });

    const provider = providerOf.get(a.ctx)!;
    const socket = (provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean });

    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => provider.configuration.websocketProvider.status === 'disconnected');
    type(a, '!');
    unmounts.splice(0, 1)[0]();
    expect(a.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha', keep: true } });
  });
});

describe('§4.5: the page unloads while the box is disconnected with unsynced edits', () => {
  it('the host hears keep BEFORE its own unload save, though its listener came after mountEditorBox (P8 review S6)', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const host = document.createElement('div');
    const field = document.createElement('textarea');
    const seen: string[] = [];

    field.id = 'a-field';
    document.body.append(host, field);
    // Through the dispatcher, whose engine mount waits for its chunk: the host's own autosave wires right after.
    unmounts.push(mountEditorBox(host, {
      chrome: { ...richEditorChrome.en.specs.note, box: 'a-box', value: field.id }, labels: richLabels(), seededHtml: render('alpha'),
      markdown: 'alpha', boxId: 'a-box', valueId: field.id, editable: true, collab: { doc: 'note', id: 1, ticket: granted(port, 1) },
    } as ProseBoxIsland));
    window.addEventListener('beforeunload', () => seen.push('host-save'));

    const ctx = await until(() => contextOf('a-box'));
    const a = { ctx, field } as Box;

    ctx.box.addEventListener('prose:room', (event) => seen.push(`room:${String((event as CustomEvent<RoomEvent>).detail.keep)}`));
    await until(() => bound(a));
    seen.length = 0;

    window.dispatchEvent(new Event('beforeunload'));
    // Connected: nothing to keep, the room stays.
    expect(seen).toEqual(['host-save']);

    const provider = providerOf.get(a.ctx)!;
    const socket = provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean };

    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => provider.configuration.websocketProvider.status === 'disconnected');
    type(a, '!');
    seen.length = 0;
    window.dispatchEvent(new Event('beforeunload'));
    expect(seen).toEqual(['room:true', 'host-save']);

    // P8 review S5: the page stayed (a download, a `mailto:` link). The box is today's editor, and it saves.
    let change = 0;

    field.addEventListener('change', () => change++);
    expect(ctx.mode).toBe('local');
    expect(ctx.box.hasAttribute('data-rich-room')).toBe(false);
    type(a, ' more');
    ctx.commit();
    expect(change).toBe(1);
    expect(field.value).toBe('alpha! more');
  });
});

describe('undo, moves and carets in a room (N1, N6, P1 review)', () => {
  it('undo reverts only your own change and fires input; a move is its own undo step', async () => {
    const laravel = new Laravel('one\n\ntwo');
    const { port } = await start(laravel);
    const a = box('a', 'one\n\ntwo', granted(port, 1));
    const b = box('b', 'one\n\ntwo', granted(port, 2));

    await until(() => bound(a) && bound(b));
    type(a, 'A');
    await until(() => b.text().startsWith('oneA'));
    type(b, 'B', b.ctx.view.state.doc.content.size - 1);
    await until(() => a.text() === 'oneA\n\ntwoB');

    const inputs = a.input;

    undo(a.ctx);
    expect(a.text()).toBe('one\n\ntwoB');
    expect(a.input).toBe(inputs + 1);
    await until(() => b.text() === 'one\n\ntwoB');
    redo(a.ctx);
    expect(a.text()).toBe('oneA\n\ntwoB');

    // ⌘⇧↓ right after typing: one step for the typing, one for the move.
    await sleep(600);
    type(a, 'x');
    a.ctx.view.dispatch(a.ctx.view.state.tr.setSelection(TextSelection.create(a.ctx.view.state.doc, 2)));
    a.ctx.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true, bubbles: true }));
    expect(a.text()).toBe('twoB\n\noneAx');
    undo(a.ctx);
    expect(a.text()).toBe('oneAx\n\ntwoB');
    undo(a.ctx);
    expect(a.text()).toBe('oneA\n\ntwoB');
  });

  it('N5: a peer\'s block move takes this reader\'s caret with the block (y-prosemirror sees a delete and an insert)', async () => {
    const laravel = new Laravel('alpha\n\nTARGET words\n\ngamma');
    const { port } = await start(laravel);
    const a = box('a', 'alpha\n\nTARGET words\n\ngamma', granted(port, 1));
    const b = box('b', 'alpha\n\nTARGET words\n\ngamma', granted(port, 2));

    await until(() => bound(a) && bound(b));

    const inTarget = (x: Box): number => x.ctx.view.state.doc.firstChild!.nodeSize + 1;

    // B's caret after "TARGET", A's inside the same block; A moves it down.
    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, inTarget(b) + 6)));
    a.ctx.view.dispatch(a.ctx.view.state.tr.setSelection(TextSelection.create(a.ctx.view.state.doc, inTarget(a) + 2)));
    a.ctx.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true, bubbles: true }));
    await until(() => b.text() === 'alpha\n\ngamma\n\nTARGET words');

    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('alpha\n\ngamma\n\nTARGET! words');
  });

  it('a link panel open across a peer\'s edit applies to its own words, not the end', async () => {
    const laravel = new Laravel('lead\n\nlink me here');
    const { port } = await start(laravel);
    const a = box('a', 'lead\n\nlink me here', granted(port, 1));
    const b = box('b', 'lead\n\nlink me here', granted(port, 2));

    await until(() => bound(a) && bound(b));

    const from = a.ctx.view.state.doc.firstChild!.nodeSize + 1;

    const q = <T extends HTMLElement>(selector: string): T => a.ctx.box.querySelector<T>(selector)!;
    const click = (selector: string): void => void q(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    a.ctx.view.dispatch(a.ctx.view.state.tr.setSelection(TextSelection.create(a.ctx.view.state.doc, from, from + 4)));
    click('[data-rich-do="link"]');
    expect(q('[data-rich-link]').hidden).toBe(false);
    type(b, 'ing', b.ctx.view.state.doc.firstChild!.nodeSize - 1);
    await until(() => a.text().startsWith('leading'));

    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.com';
    click('[data-rich-link-apply]');
    expect(a.text()).toBe('leading\n\n[link](https://example.com) me here');
  });

  it('a peer\'s caret is named by THIS reader\'s names port, and an unknown id by mention_unknown', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1), { names: async (ids): Promise<Record<number, string>> => (ids.includes(2) ? { 2: 'Bea' } : {}), unknown: 'someone' });
    const b = box('b', 'alpha', granted(port, 2), { names: async () => ({}), unknown: 'someone' });

    await until(() => bound(a) && bound(b));

    // y-prosemirror publishes a caret only from a focused view, at its selection.
    const caretAt = (from: Box, pos: number): void => {
      from.ctx.input.focus();
      from.ctx.view.dispatch(from.ctx.view.state.tr.setSelection(TextSelection.create(from.ctx.view.state.doc, pos)));
    };
    const name = (of: Box): string | null | undefined => of.ctx.input.querySelector('.ProseMirror-yjs-cursor-name')?.textContent;

    expect(b.ctx.view.hasFocus()).toBe(false);
    caretAt(b, 3);
    expect(b.ctx.view.hasFocus()).toBe(true);
    await until(() => name(a) !== undefined, 3000);
    // The first draw asks the port; a later one draws its answer.
    await sleep(50);
    caretAt(b, 4);
    await until(() => name(a) === 'Bea', 3000);

    caretAt(a, 2);
    await until(() => name(b) === 'someone', 3000);
    // The caret travels in the editor only: the field never carries it.
    expect(b.field.value).toBe('alpha');
  });
});

describe('§5.5: the note AI writes as a transaction', () => {
  it('prepends in the room, reaches the peer, and undoes like typing', async () => {
    const laravel = new Laravel('body');
    const { port } = await start(laravel);
    const a = box('a', 'body', granted(port, 1));
    const b = box('b', 'body', granted(port, 2));

    await until(() => bound(a) && bound(b));

    const written: { markdown: string; at: string; done?: boolean } = { markdown: 'Summary <@18>', at: 'top' };

    a.ctx.box.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: written }));
    expect(written.done).toBe(true);
    expect(a.text()).toBe('Summary <@18>\n\nbody');
    expect(a.input).toBe(1);
    await until(() => b.text() === 'Summary <@18>\n\nbody');
    undo(a.ctx);
    expect(a.text()).toBe('body');
    a.ctx.box.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: { markdown: 'All new', at: 'all' } }));
    await until(() => b.text() === 'All new');
  });
});

describe('N2 and N4: a peer\'s edit in this reader\'s own paragraph leaves the caret where y-prosemirror put it (P5 review 1)', () => {
  /** Two boxes on `hello brave new world`, B's caret after "new". */
  async function pair(): Promise<{ a: Box; b: Box }> {
    const laravel = new Laravel('hello brave new world');
    const { port } = await start(laravel);
    const a = box('a', 'hello brave new world', granted(port, 1));
    const b = box('b', 'hello brave new world', granted(port, 2));

    await until(() => bound(a) && bound(b));
    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, 1 + 'hello brave new'.length)));

    return { a, b };
  }

  it('a peer types before the caret', async () => {
    const { a, b } = await pair();

    type(a, 'very ', 1 + 'hello '.length);
    await until(() => b.text() === 'hello very brave new world');
    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('hello very brave new! world');
  });

  it('a peer deletes before the caret', async () => {
    const { a, b } = await pair();

    a.ctx.view.dispatch(a.ctx.view.state.tr.delete(1 + 'hello '.length, 1 + 'hello brave '.length));
    await until(() => b.text() === 'hello new world');
    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('hello new! world');
  });

  it('a peer presses Enter before the caret', async () => {
    const { a, b } = await pair();

    a.ctx.view.dispatch(a.ctx.view.state.tr.split(1 + 'hello '.length));
    await until(() => b.text() === 'hello\n\nbrave new world');
    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('hello\n\nbrave new! world');
  });

  it('a peer cuts the paragraph under a caret at its END (an agent\'s line appended mid-typing): the caret stays with its words', async () => {
    const { a, b } = await pair();

    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, 1 + 'hello brave new world'.length)));
    a.ctx.view.dispatch(a.ctx.view.state.tr.split(1 + 'hello brave '.length));
    await until(() => b.text() === 'hello brave\n\nnew world');
    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('hello brave\n\nnew world!');
  });

  it('N-2: a caret at the end is never sent to a far block that happens to share its ending', async () => {
    const md = 'far away\n\nmiddle\n\nhello brave';
    const laravel = new Laravel(md);
    const { port } = await start(laravel);
    const a = box('a', md, granted(port, 1));
    const b = box('b', md, granted(port, 2));

    await until(() => bound(a) && bound(b));

    const doc = () => b.ctx.view.state.doc;
    const third = doc().child(0).nodeSize + doc().child(1).nodeSize;

    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(doc(), third + 1 + 'hello brave'.length)));
    // One write: the far paragraph now ends like the caret's, and the caret's lost the words before it.
    const { state } = a.ctx.view;

    a.ctx.view.dispatch(state.tr.delete(third + 1, third + 1 + 'hello '.length).insertText('o brave', 1, 1 + 'far away'.length));
    await until(() => b.text() === 'o brave\n\nmiddle\n\nbrave');
    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('o brave\n\nmiddle\n\nbrave!');
  });

  it('N4: a selection survives a peer\'s edit in another paragraph', async () => {
    const laravel = new Laravel('lead\n\nhello brave new world');
    const { port } = await start(laravel);
    const a = box('a', 'lead\n\nhello brave new world', granted(port, 1));
    const b = box('b', 'lead\n\nhello brave new world', granted(port, 2));

    await until(() => bound(a) && bound(b));

    const at = b.ctx.view.state.doc.firstChild!.nodeSize + 1 + 'hello '.length;

    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, at, at + 'brave'.length)));
    type(a, 'ing');
    await until(() => b.text().startsWith('leading'));

    const { from, to } = b.ctx.view.state.selection;

    expect(b.ctx.view.state.doc.textBetween(from, to)).toBe('brave');
  });
});

describe('N5 with keystrokes in flight', () => {
  it('a move that crossed more than a context of this reader\'s typing still takes the caret home', async () => {
    const md = 'alpha\n\nTARGET words\n\ngamma';
    const laravel = new Laravel(md);
    const { port } = await start(laravel);
    const a = box('a', md, granted(port, 1));
    const b = box('b', md, granted(port, 2));

    await until(() => bound(a) && bound(b));

    const end = (x: Box): number => x.ctx.view.state.doc.firstChild!.nodeSize + x.ctx.view.state.doc.child(1).nodeSize - 1;
    const socket = providerOf.get(b.ctx)!.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean; connect(): Promise<unknown>; status: string };

    // B types 20 characters A never sees before it moves the block.
    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, end(b))));
    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => socket.status === 'disconnected');
    type(b, ' in flight, unseen!!', b.ctx.view.state.selection.from);
    a.ctx.view.dispatch(a.ctx.view.state.tr.setSelection(TextSelection.create(a.ctx.view.state.doc, end(a))));
    a.ctx.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true, bubbles: true }));
    expect(a.text()).toBe('alpha\n\ngamma\n\nTARGET words');
    socket.shouldConnect = true;
    void socket.connect();
    await until(() => a.text() === b.text() && b.text().split('\n\n').length === 3);

    type(b, '#', b.ctx.view.state.selection.from);
    expect(b.text().split('\n\n').find((one) => one.includes('#'))).toMatch(/^TARGET words/);
  });
});

describe('N5 in a list (P5 review 3)', () => {
  it('a peer\'s list-item move takes this reader\'s caret with the item', async () => {
    const md = '- alpha one\n- TARGET words\n- gamma three';
    const laravel = new Laravel(md);
    const { port } = await start(laravel);
    const a = box('a', md, granted(port, 1));
    const b = box('b', md, granted(port, 2));

    await until(() => bound(a) && bound(b));

    /** Just after `word` in the box's text. */
    const after = (x: Box, word: string): number => {
      let found = -1;

      x.ctx.view.state.doc.descendants((node, pos) => {
        if (found === -1 && node.isText && node.text!.includes(word)) {
          found = pos + node.text!.indexOf(word) + word.length;
        }
      });

      return found;
    };

    b.ctx.view.dispatch(b.ctx.view.state.tr.setSelection(TextSelection.create(b.ctx.view.state.doc, after(b, 'TARGET'))));
    a.ctx.view.dispatch(a.ctx.view.state.tr.setSelection(TextSelection.create(a.ctx.view.state.doc, after(a, 'TAR'))));
    a.ctx.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true, bubbles: true }));
    await until(() => b.text() === '- alpha one\n- gamma three\n- TARGET words');

    type(b, '!', b.ctx.view.state.selection.from);
    expect(b.text()).toBe('- alpha one\n- gamma three\n- TARGET! words');
  });
});

describe('leaving while connected (P5 review 2, 6)', () => {
  it('nothing to keep: the host\'s base is the room\'s own text, so it sends no body', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));
    const b = box('b', 'alpha', granted(port, 2));

    await until(() => bound(a) && bound(b));
    type(a, ' beta');
    await until(() => providerOf.get(a.ctx)!.unsyncedChanges === 0);
    // Node stores on its debounce; the field is ahead of the last store.
    expect(a.stored).toEqual([]);
    unmounts.splice(0, 1)[0]();
    expect(a.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha beta', keep: false } });
    await until(() => laravel.column === 'alpha beta');
    expect(b.text()).toBe('alpha beta');
  });

  it('edits Node has not acknowledged are kept, whatever the socket says', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    expect(providerOf.get(a.ctx)!.configuration.websocketProvider.status).toBe('connected');
    type(a, '!');
    unmounts.splice(0, 1)[0]();
    expect(a.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha', keep: true } });
  });

  /** A box whose host gave `kept` (the task description), its socket's sends held back by `delay` ms (never: -1). */
  async function slow(laravel: Laravel, delay: number): Promise<{ a: Box; kept: unknown[][]; socket: { webSocket?: WebSocket; shouldConnect: boolean } }> {
    const { port } = await start(laravel);
    const kept: unknown[][] = [];
    const ticket = granted(port, 1);
    const a = box('a', 'alpha', ticket, {}, { collab: { doc: 'note', id: 1, ticket, kept: (...args) => kept.push(args) } });

    await until(() => bound(a));

    const socket = providerOf.get(a.ctx)!.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean };
    const ws = socket.webSocket!;
    const send = ws.send.bind(ws);

    ws.send = (data: unknown) => (delay < 0 ? undefined : void setTimeout(() => send(data), delay));

    return { a, kept, socket };
  }

  it('D-B: an unmount while connected waits for the acknowledgement in flight, and keeps nothing once it lands', async () => {
    const laravel = new Laravel('alpha');
    const { a, kept } = await slow(laravel, 150);

    type(a, '!');
    expect(providerOf.get(a.ctx)!.unsyncedChanges).toBeGreaterThan(0);
    // What a closing desktop window waits on (P8 review S3).
    expect(a.ctx.box.hasAttribute('data-rich-unsynced')).toBe(true);
    unmounts.splice(0, 1)[0]();
    // The host hears no keep at the unmount: its base is the box's text, and it sends no body.
    expect(a.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha!', keep: false } });
    await until(() => laravel.column === 'alpha!');
    await sleep(100);
    // Acknowledged: `stored` is the text, nothing to keep — the desktop clears its draft on it (P8 review S3).
    expect(kept).toEqual([['alpha!', 'alpha!', false]]);
  });

  it('D-B: unacknowledged when the socket drops, the text goes to the host\'s kept, on the last stored word', async () => {
    const laravel = new Laravel('alpha');
    const { a, kept, socket } = await slow(laravel, -1);

    type(a, '!');
    unmounts.splice(0, 1)[0]();
    expect(a.rooms.at(-1)).toEqual({ bound: false, left: { stored: 'alpha!', keep: false } });
    expect(kept).toEqual([]);
    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => kept.length > 0);
    expect(kept).toEqual([['alpha!', 'alpha', false]]);
  });

  it('gone: only the writer with unstored edits of its own keeps a copy', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));
    const b = box('b', 'alpha', granted(port, 2));

    await until(() => bound(a) && bound(b));
    laravel.gone = true;
    type(a, ' beta');
    await until(() => a.rooms.length === 2 && b.rooms.length === 2);

    expect(a.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha', keep: true } });
    expect(b.rooms[1]).toEqual({ bound: false, left: { stored: 'alpha', keep: false } });
  });
});

describe('the ticket round trip (P5 review 5)', () => {
  it('collab off for this reader: no ticket is asked, and the box is editable at once', async () => {
    document.head.innerHTML = '<meta name="piju-editor" content="prose off">';

    try {
      let asked = 0;
      const a = box('a', 'alpha', async () => { asked++; return null; });

      expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
      await sleep(30);
      expect(asked).toBe(0);
      expect(a.ctx.mode).toBe('local');
    } finally {
      document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
    }
  });

  it('typed while the ticket was asked: carried into the room as this box\'s own edit', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const b = box('b', 'alpha', granted(port, 2));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const a = box('a', 'alpha', async () => { await gate; return granted(port, 1)(); });

    await until(() => bound(b));
    type(a, ' typed early');
    release();
    await until(() => bound(a));
    expect(a.text()).toBe('alpha typed early');
    await until(() => b.text() === 'alpha typed early');
    await until(() => laravel.column === 'alpha typed early');
  });

  it('typed while the room moved too: left as today\'s editor and committed, never dropped', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const b = box('b', 'alpha', granted(port, 2));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const a = box('a', 'alpha', async () => { await gate; return granted(port, 1)(); });

    await until(() => bound(b));
    type(b, ' theirs');
    type(a, ' mine');
    release();
    await until(() => a.change === 1);
    expect(a.ctx.mode).toBe('local');
    expect(a.field.value).toBe('alpha mine');
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
  });

  it('a ticket whose address is off the app\'s host is refused: today\'s editor', async () => {
    const a = box('a', 'alpha', async () => ({ collab: true, ticket: 'x', schema: 1, doc: 'note.1', url: 'wss://elsewhere.example/collab/' }));

    await sleep(50);
    expect(a.ctx.mode).toBe('local');
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    expect(a.ctx.box.querySelector('[data-rich-live]')).toBeNull();
  });

  it('a refreshed ticket that says ro makes the box read-only, and a host write is refused', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    let asks = 0;
    const url = `ws://127.0.0.1:${port}/collab/`;
    // The first ticket lives 2 s, so Node asks for a refresh at 60 % of it; that one says ro.
    const a = box('a', 'alpha', async () => (asks++ === 0
      ? { collab: true, ticket: mint(1, 'rw', 2), schema: 1, doc: 'note.1', role: 'rw', url }
      : { collab: true, ticket: mint(1, 'ro'), schema: 1, doc: 'note.1', role: 'ro', url }));

    await until(() => bound(a));
    expect(a.ctx.input.getAttribute('contenteditable')).toBe('true');
    await until(() => a.ctx.input.getAttribute('contenteditable') === 'false', 4000);

    // The AI's Insert hears that nothing was written (P8 review N1).
    const written: { markdown: string; at: string; done?: boolean } = { markdown: 'Summary', at: 'top' };

    a.ctx.box.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: written }));
    expect(written.done).toBeUndefined();
    expect(a.text()).toBe('alpha');
  });
});

describe('a ticket refresh that could not be asked (P8 review B1)', () => {
  it('one failed refresh (null: network, 419, 5xx) hands Node the last ticket: the box stays in its room', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const url = `ws://127.0.0.1:${port}/collab/`;
    const answers: string[] = [];
    let asks = 0;
    // A 2 s ticket: Node asks at 60 % of it; the second ask fails, every later one grants.
    const a = box('a', 'alpha', async () => {
      if (++asks === 2) {
        answers.push('null');

        return null;
      }

      answers.push('grant');

      return { collab: true, ticket: mint(1, 'rw', 2), schema: 1, doc: 'note.1', role: 'rw', url };
    });

    await until(() => bound(a));
    type(a, ' typed');
    await until(() => asks >= 3, 4000);
    await sleep(1500);
    expect(answers.slice(0, 3)).toEqual(['grant', 'null', 'grant']);
    expect(a.rooms).toEqual([{ bound: true }]);
    expect(a.ctx.mode).toBe('room');
    await until(() => laravel.column === 'alpha typed');
  });

  it('past the last ticket\'s life, a reconnect asks again with backoff and rejoins with the offline edits', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const url = `ws://127.0.0.1:${port}/collab/`;
    let asks = 0;
    const a = box('a', 'alpha', async () => (++asks === 2 ? null : { collab: true, ticket: mint(1, 'rw', asks === 1 ? 1 : 300), schema: 1, doc: 'note.1', role: 'rw', url }));

    await until(() => bound(a));

    const provider = providerOf.get(a.ctx)!;
    const socket = provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean; connect(): Promise<void> };

    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => provider.configuration.websocketProvider.status === 'disconnected');
    await sleep(1200);
    type(a, '!');
    void socket.connect();
    await until(() => asks >= 3, 5000);
    await until(() => laravel.column === 'alpha!', 5000);
    expect(a.rooms).toEqual([{ bound: true }]);
  });

  it('an explicit refusal still ends the room, saying its own reason', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const url = `ws://127.0.0.1:${port}/collab/`;
    let asks = 0;
    const a = box('a', 'alpha', async () => (++asks === 1
      ? { collab: true, ticket: mint(1, 'rw', 2), schema: 1, doc: 'note.1', role: 'rw', url }
      : asks === 2 ? null : { collab: false, reason: 'off' }));

    await until(() => bound(a));
    await until(() => a.rooms.length === 2, 6000);
    expect(a.ctx.mode).toBe('local');
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(a.ctx.labels.liveOff);
  });
});

describe('a Node restart (2026-10-06)', () => {
  it('a reconnect Laravel cannot load yet is the network, not an end: the box stays bound and its outage typing merges', async () => {
    const laravel = new Laravel('alpha');
    const { port, server } = await start(laravel);
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    type(a, ' online');
    await until(() => laravel.column === 'alpha online');
    servers.splice(servers.indexOf(server), 1);
    await server.destroy();
    type(a, ' offline');
    laravel.down = true;

    const { server: again } = createCollab({
      port, ticketSecret: SECRET, internalSecret: INTERNAL, origins: new Set([window.location.origin]), internal: laravel.internal,
      pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, backoff: () => 30, log: () => undefined,
    });

    await again.listen();
    servers.push(again);
    // The old process is gone with its sockets (`destroy()` leaves an upgraded one open in-process).
    (providerOf.get(a.ctx)!.configuration.websocketProvider as unknown as { webSocket?: WebSocket }).webSocket?.close();
    await sleep(2500); // the provider's reconnect (1 s) and a refusal or two
    expect(a.rooms).toEqual([{ bound: true }]);
    expect(a.ctx.box.querySelector('[data-rich-live]')?.textContent).toBe(a.ctx.labels.liveOffline);
    laravel.down = false;
    await until(() => laravel.column === 'alpha online offline', 8000);
    expect(a.rooms).toEqual([{ bound: true }]);
    expect(a.text()).toBe('alpha online offline');
  }, 20_000);
});

describe('a ticket is never held for later (P5 review 10)', () => {
  it('no offline-outbox rule matches either ticket route: offline, the request fails and the box stays local', () => {
    const held = rules().filter((rule) => ['/notes/41/collab-ticket', '/items/9/collab-ticket'].some((path) => {
      rule.pattern.lastIndex = 0;

      return rule.method === 'POST' && rule.pattern.test(path);
    }));

    expect(held).toEqual([]);
  });
});

describe('IME: a peer\'s edit in the paragraph this reader composes in waits for the composition to end', () => {
  const md = 'Alpha beta 日本語大和';
  const end = (b: Box): number => b.ctx.view.state.doc.firstChild!.nodeSize - 1;
  const compose = (b: Box, name: string): boolean => b.ctx.view.dom.dispatchEvent(new CompositionEvent(name, { bubbles: true }));

  async function pair(): Promise<{ a: Box; b: Box }> {
    const { port } = await start(new Laravel(md));
    const a = box('a', md, granted(port, 1));
    const b = box('b', md, granted(port, 2));

    await until(() => bound(a) && bound(b));
    compose(a, 'compositionstart');
    expect(a.ctx.view.composing).toBe(true);
    // The pre-edit, as PM reads it from the DOM; the peer types before it.
    type(a, 'かわ');
    type(b, 'XY', 1 + 'Alpha'.length);
    await until(() => b.text() === 'AlphaXY beta 日本語大和かわ');
    await sleep(100);
    // Measured in Chrome: a rewrite here commits the pre-edit as text and the commit again (かわ川).
    expect(a.text()).toBe('Alpha beta 日本語大和かわ');

    return { a, b };
  }

  it('applied at compositionend, after the commit, in order: nothing lost, nothing doubled', async () => {
    const { a, b } = await pair();

    // A pause to choose the word: still one undo step with its pre-edit (Y alone cuts at 500 ms).
    await sleep(600);
    a.ctx.view.dispatch(a.ctx.view.state.tr.insertText('川', end(a) - 2, end(a)));
    compose(a, 'compositionend');
    await until(() => a.text() === 'AlphaXY beta 日本語大和川' && b.text() === a.text());
    undo(a.ctx);
    expect(a.text()).toBe('AlphaXY beta 日本語大和');
  });

  it('a composition that never ends: a blur lets the peer\'s edit in', async () => {
    const { a, b } = await pair();

    a.ctx.view.dom.dispatchEvent(new FocusEvent('blur'));
    await until(() => a.text() === 'AlphaXY beta 日本語大和かわ' && b.text() === a.text());
  });
});

describe('the phone page hands the box its own socket (M1, M12)', () => {
  /** A minimal browser-shaped socket: an `EventTarget`, never Node `ws`, so a missing `addEventListener` shows. */
  class FakeSocket extends EventTarget {
    static made: FakeSocket[] = [];
    readyState = 0;
    binaryType = 'blob';
    sent: Uint8Array[] = [];
    constructor(readonly url: string) {
      super();
      FakeSocket.made.push(this);
    }
    send(data: Uint8Array): void {
      this.sent.push(data);
    }
    close(): void {}
  }

  it('a box given `socket` opens its room through it', async () => {
    FakeSocket.made = [];
    box('a', 'alpha', granted(1, 1), {}, { collab: { doc: 'note', id: 1, ticket: granted(1, 1), socket: FakeSocket as unknown as typeof globalThis.WebSocket } });

    const fake = await until(() => FakeSocket.made[0]);

    expect(fake.url).toBe('ws://127.0.0.1:1/collab');
    // The provider listens through `addEventListener`: its `open` sends the ticket through the fake.
    fake.readyState = 1;
    fake.dispatchEvent(new Event('open'));

    const head = createDecoder(await until(() => fake.sent[0]));

    readVarString(head);
    expect(readVarUint(head)).toBe(MessageType.Auth);
  });

  /** `b`'s provider and its socket, as the tests above drive them. */
  const socketOf = (b: Box) => {
    const provider = providerOf.get(b.ctx)!;

    return { provider, socket: provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean } };
  };

  it('an edit made while the provider is not synced is marked unsent, until acked', async () => {
    const { port } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));
    type(a, '1');
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(false);
    await until(() => providerOf.get(a.ctx)!.unsyncedChanges === 0);

    const provider = providerOf.get(a.ctx)!;
    const socket = provider.configuration.websocketProvider as unknown as { webSocket?: WebSocket; shouldConnect: boolean };

    socket.shouldConnect = false;
    socket.webSocket?.close();
    await until(() => !provider.synced);
    type(a, '2');
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);

    const acked = a.acked;

    socket.shouldConnect = true;
    void provider.connect();
    await until(() => a.acked > acked);
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(false);
  });

  it('an edit made while synced and not acknowledged when the socket closes is marked unsent', async () => {
    const { port } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));

    const { provider, socket } = socketOf(a);

    socket.webSocket!.send = () => undefined;
    type(a, '!');
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(false);
    socket.shouldConnect = false;
    socket.webSocket!.close();
    await until(() => !provider.synced);
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);
  });

  it('an acknowledgement before the server\'s step 1 is answered (held by an IME) leaves the mark; after it, it clears', async () => {
    const { port } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));

    const { provider, socket } = socketOf(a);

    socket.shouldConnect = false;
    socket.webSocket!.close();
    await until(() => !provider.synced);
    a.ctx.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    type(a, '2');
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);

    const acked = a.acked;

    socket.shouldConnect = true;
    void provider.connect();
    // The queued update's ack passes the hold; the server's step 1 does not.
    await until(() => a.acked > acked);
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);
    a.ctx.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await until(() => !a.ctx.box.hasAttribute('data-rich-unsent'));
  });

  it('a stale connection\'s forced close (no close event, `synced` stays true) marks what is typed after it', async () => {
    const { port } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));

    const { provider, socket } = socketOf(a);

    await until(() => provider.unsyncedChanges === 0);
    socket.shouldConnect = false;
    // What `checkConnection` does on its third try (esm `:350`).
    (socket as unknown as { onClose(e: unknown): void }).onClose({ event: { code: 4408, reason: 'forced' } });
    expect(provider.synced).toBe(true);
    type(a, '!');
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);
  });

  it('a server step 1 held across a close answers nothing for the next socket', async () => {
    const { port } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));
    const compose = (name: string): boolean => a.ctx.view.dom.dispatchEvent(new CompositionEvent(name, { bubbles: true }));

    await until(() => bound(a));

    const { provider, socket } = socketOf(a);
    const reopen = async (): Promise<void> => {
      socket.shouldConnect = true;
      void provider.connect();
      await until(() => provider.configuration.websocketProvider.status === 'connected');
    };
    const drop = async (): Promise<void> => {
      socket.shouldConnect = false;
      socket.webSocket!.close();
      await until(() => provider.configuration.websocketProvider.status === 'disconnected');
    };

    compose('compositionstart');
    await drop();
    // The second socket's step 1 is held by the composition, then that socket goes too.
    await reopen();
    await sleep(100);
    await drop();
    type(a, '2');
    compose('compositionend');
    await sleep(100);
    compose('compositionstart');

    const acked = a.acked;

    await reopen();
    await until(() => a.acked > acked);
    expect(a.ctx.box.hasAttribute('data-rich-unsent')).toBe(true);
    compose('compositionend');
    await until(() => !a.ctx.box.hasAttribute('data-rich-unsent'));
  });

  it('a lineage rejoin leaves no mark', async () => {
    const { port, server } = await start(new Laravel('alpha'));
    const a = box('a', 'alpha', granted(port, 1));

    await until(() => bound(a));

    // Read as the box leaves: the next room's first ack would clear it anyway.
    let marked: boolean | null = null;

    a.ctx.box.addEventListener('prose:room', (event) => {
      marked ??= (event as CustomEvent<RoomEvent>).detail.bound ? null : a.ctx.box.hasAttribute('data-rich-unsent');
    });
    a.ctx.box.setAttribute('data-rich-unsent', '');
    server.hocuspocus.documents.get('note.1')!.broadcastStateless(JSON.stringify({ t: 'lineage', id: 99 }));
    await until(() => a.rooms.length === 3 && bound(a));
    expect(marked).toBe(false);
  });
});
