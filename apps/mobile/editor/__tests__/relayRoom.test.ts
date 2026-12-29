/**
 * R, P3 of `dev-docs/2026-10-06-phone-live-editing-plan.md` (§3.3): the prose page in a real room through the
 * REAL relay (`src/ui/editor/relay.ts`) over Node `ws`, the real collaboration server over a stubbed Laravel
 * (`collab/__tests__/server.test.ts`'s pattern), and a second Hocuspocus provider as the peer. The harness is
 * the host: it answers `ticket` through `relay.ticket()` as `RichEditorView` does, keeps M4's draft
 * `{markdown, base}`, and saves it as a based save where `RichEditorView` would call `room.undelivered()`.
 *
 * ⚠️ ONE PAGE PER FILE (one jsdom document). A "death" is the relay's receipt with the page gated off; the dead
 * page's own sockets are told they closed and it is taken back quietly, so the next seed is a new life.
 */
import { createHash, createHmac } from 'node:crypto';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { contextOf } from '../../../../resources/js/web/proseEditor/mount';
import { providerOf } from '../../../../resources/js/web/proseEditor/collab';
import { createCollab } from '../../../../collab/src/server';
import { FRAGMENT, materialise } from '../../../../collab/src/prose';
import type { Answer, Internal } from '../../../../collab/src/laravel';
import { fromPage, type FromPage, type Seed, type ToPage } from '../../src/ui/editor/bridge';
import { base64 } from '../../src/ui/editor/images';
import { createRelay, type Relay, type WireConstructor } from '../../src/ui/editor/relay';

const SECRET = 'ticket-secret';
const ORIGIN = 'https://web.piju.test';
const words = richEditorChrome.en;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex');

async function until<T>(find: () => T | undefined | null | false, what: string, ms = 5000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) {
    const found = find();

    if (found) return found;
  }

  throw new Error(`never saw ${what}; sent: ${JSON.stringify(sent.map((one) => one.type))}`);
}

function mint(claims: Record<string, unknown> = {}): string {
  const json = Buffer.from(JSON.stringify({ u: 1, t: 1, d: 'note.1', r: 'rw', s: 1, e: Math.floor(Date.now() / 1000) + 300, ...claims }));

  return `${json.toString('base64url')}.${createHmac('sha256', SECRET).update(json).digest('base64url')}`;
}

/** Laravel's load / store / head for one note, as `CollabDocs` answers them. */
class Laravel {
  state: string | null = null;
  stateSha: string | null = null;
  copies: string[] = [];
  off = false;
  /** A load that waits for this: Node stays mid-authentication (`Authenticated` sent, the room not set up). */
  stall: Promise<void> | null = null;

  constructor(public column: string) {}

  internal: Internal = async (verb, p): Promise<Answer> => {
    if (verb === 'load') await this.stall;
    const sha = sha1(this.column);

    if (verb === 'load') return this.off ? { status: 423, body: { reason: 'off' } } : { status: 200, body: { id: this.state ? 7 : null, markdown: this.column, sha, state: this.state, state_sha: this.stateSha } };
    if (verb === 'head') return { status: 200, body: { ...(p.known_sha === sha ? { unchanged: true } : { sha, markdown: this.column }), ...(this.off ? { off: true } : {}) } };
    if (p.base_sha !== sha) return { status: 409, body: { markdown: this.column, sha } };

    const echo = p.seed === true || p.markdown === this.column;

    if (!echo) {
      if (p.fork_column) this.copies.push(this.column);
      this.column = p.markdown as string;
    }
    this.state = p.state as string;
    this.stateSha = sha1(this.column);

    return { status: 200, body: { id: 7, sha: this.stateSha, markdown: this.column, echo, ...(echo ? {} : { updated_at: '2026-10-06T10:00:00+00:00' }) } };
  };

  /** The host's classic based save (`UpdateNote`): the column moves only from its own base, else a copy. */
  save(markdown: string, base: string): void {
    if (base === this.column) this.column = markdown;
    else this.copies.push(markdown);
  }
}

/** The peer: a web reader's provider. */
class Peer {
  doc = new Y.Doc();
  provider: HocuspocusProvider;

  constructor(port: number, token = mint()) {
    const WS = class extends WebSocket {
      constructor(u: string, p?: string | string[]) {
        super(u, p, { headers: { Origin: ORIGIN } });
      }
    };

    this.provider = new HocuspocusProvider({ url: `ws://127.0.0.1:${port}/collab/`, name: 'note.1', document: this.doc, token, WebSocketPolyfill: WS } as never);
  }

  text(): string {
    return materialise(this.doc);
  }

  /** Type at the end of the last block. */
  type(text: string): void {
    const frag = this.doc.getXmlFragment(FRAGMENT);
    const block = frag.get(frag.length - 1) as Y.XmlElement;
    const t = block.get(block.length - 1) as Y.XmlText;

    t.insert(t.length, text);
  }
}

// ---- the host

const sent: FromPage[] = [];
const drive = (message: ToPage): void => window.__piju!(message);
let laravel: Laravel;
let server: ReturnType<typeof createCollab>['server'];
let port = 0;
let relay: Relay;
/** The page is dead: nothing it says reaches the host. */
let gated = false;
/** The page's sockets the relay opened, by id, as `ws` (for the tests that fail one). */
const wires: WebSocket[] = [];
/** `deaf`: a socket that swallows what it is asked to send (frames that never reach Node). */
let deaf = false;
let ticketClaims: Record<string, unknown> = {};
/** M4's draft: the first bound `input` since `acked` sets its base, a later `stored` never moves it. */
let draft: { markdown: string; base: string } | null = null;
let heardStored = 'alpha';
const saves: Array<{ markdown: string; base: string }> = [];
let seededDraft = false;
let deadReceipt: Promise<boolean> | null = null;

const Wire = class extends WebSocket {
  constructor(url: string, protocols: undefined, options?: { headers: Record<string, string> }) {
    super(url, protocols, options);
    wires.push(this);
  }

  send(data: ArrayBuffer): void {
    if (!deaf) super.send(data);
  }
} as unknown as WireConstructor;

/** `RichEditorView`'s `room.undelivered()`, as P4's hosts will answer it: the draft as a based save on its own base. */
async function undelivered(): Promise<void> {
  if (draft === null) return;
  saves.push(draft);
  laravel.save(draft.markdown, draft.base);
  draft = null;
}

function newLife(): void {
  const mine = createRelay({ WebSocket: Wire, origin: ORIGIN, post: (message) => drive(message), settle: 3000 });

  relay = mine;
}

function host(message: FromPage): void {
  relay?.heard(message);
  switch (message.type) {
    case 'ticket':
      void relay.ticket({
        draft: seededDraft,
        dead: () => deadReceipt,
        keep: undelivered,
        drained: async () => true,
        syncAfter: async () => {},
        ask: async () => ({ ticket: mint(ticketClaims), schema: 1, doc: 'note.1', role: ticketClaims.r === 'ro' ? 'ro' : 'rw', url: `ws://127.0.0.1:${port}/collab/` }),
      }).then((answer) => drive({ type: 'ticketed', seq: message.seq, answer }));
      return;
    case 'input':
      if (message.sent !== undefined) draft = { markdown: message.markdown, base: draft?.base ?? heardStored };
      return;
    case 'stored':
      heardStored = message.markdown;
      return;
    case 'acked':
      draft = null;
      return;
    case 'room':
      if (message.stored !== undefined) heardStored = message.stored;
      return;
    default:
  }
}

const seedOf = (over: Partial<Seed> = {}): ToPage => ({
  type: 'seed', spec: words.specs.description, labels: words.labels, stored: 'alpha', draft: null, people: [], wiki: [], scheme: 'light',
  tokens: {}, mentionUnknown: words.mentionUnknown, links: false, uploads: false, room: { doc: 'note', id: 1, host: '127.0.0.1' }, ...over,
});

async function start(column: string, extra: Record<string, unknown> = {}): Promise<void> {
  laravel = new Laravel(column);
  heardStored = column;
  ({ server } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([ORIGIN]), internal: laravel.internal,
    pollMs: 60_000, debounceMs: 50, maxDebounceMs: 200, backoff: () => 30, log: () => undefined, ...extra,
  }));
  await server.listen();
  port = server.address.port;
}

/** Seed a new life and wait until its box is bound. */
async function open(over: Partial<Seed> = {}): Promise<void> {
  newLife();
  seededDraft = (over.draft ?? null) !== null;
  sent.length = 0;
  drive(seedOf(over));
  await until(() => sent.some((one) => one.type === 'room' && one.bound), 'the box bound');
}

/**
 * The page dies: the relay's receipt starts (the WebView is gone), and the page says nothing more. Then,
 * harness only, its sockets are told they closed and its box is taken back, quietly.
 */
function die(): Promise<boolean> {
  gated = true;
  const receipt = relay.receipt();
  const closed = new Set(sent.flatMap((one) => (one.type === 'sockClose' ? [one.id] : [])));

  for (const one of sent) {
    if (one.type === 'sockOpen' && !closed.has(one.id)) drive({ type: 'sock', id: one.id, ev: 'close', code: 1006, reason: '' });
  }
  drive({ type: 'leave', seq: 900 });

  return receipt;
}

const box = () => document.getElementById('piju-box')!;
const field = () => document.getElementById('piju-value') as HTMLTextAreaElement;
const view = () => contextOf('piju-box')!.view;
const append = (text: string) => view().dispatch(view().state.tr.insertText(text, view().state.doc.content.size - 1));
const peers: Peer[] = [];
const peerAt = async (token?: string): Promise<Peer> => {
  const peer = new Peer(port, token);

  peers.push(peer);
  await until(() => peer.provider.isSynced, 'the peer synced');

  return peer;
};

beforeAll(async () => {
  window.ReactNativeWebView = {
    postMessage: (data: string) => {
      const message = fromPage('about:blank', data, 'ios');

      if (message === null) {
        if (data.startsWith('{"type":"sockSend"')) relay.dropped();
        return;
      }
      sent.push(message);
      if (!gated) host(message);
    },
  };
  vi.stubGlobal('CSS', { supports: (query: string) => query === 'selector(:has(a))' });
  Range.prototype.getClientRects ??= (() => []) as unknown as Range['getClientRects'];
  Range.prototype.getBoundingClientRect ??= (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as unknown as Range['getBoundingClientRect'];
  await import('../prose');
});

afterEach(async () => {
  if (!gated && document.getElementById('piju-box')) drive({ type: 'leave', seq: 999 });
  peers.splice(0).forEach((peer) => peer.provider.destroy());
  // The page outlives this life here (one document): its sockets must hear their close, or they stay CLOSING.
  await until(() => wires.every((wire) => wire.readyState === WebSocket.CLOSED), 'every socket closed', 4000).catch(() => undefined);
  await relay?.receipt();
  wires.splice(0).forEach((wire) => wire.terminate());
  await sleep(50);
  await server?.destroy();
  [gated, deaf, ticketClaims, draft, seededDraft, deadReceipt] = [false, false, {}, null, false, null];
  saves.length = 0;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the prose page through the relay, in a real room', () => {
  it('PN1: phone and web converge both ways, and their carets cross', async () => {
    await start('alpha');
    await open();
    const peer = await peerAt();

    append(' phone');
    await until(() => peer.text() === 'alpha phone', 'the phone\'s word at the peer');
    peer.type(' web');
    await until(() => field().value === 'alpha phone web', 'the web\'s word on the phone');

    // The phone's caret at the peer, the peer's on the phone.
    drive({ type: 'focusBox' });
    view().dispatch(view().state.tr);
    const phone = providerOf.get(contextOf('piju-box')!)!.document.clientID;

    await until(() => peer.provider.awareness!.getStates().get(phone)?.cursor, 'the phone\'s caret at the peer');
    peer.provider.awareness!.setLocalStateField('user', { name: 'Web' });
    peer.provider.awareness!.setLocalStateField('cursor', {
      anchor: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(peer.doc.getXmlFragment(FRAGMENT), 0)),
      head: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(peer.doc.getXmlFragment(FRAGMENT), 0)),
    });
    await until(() => box().querySelector('.ProseMirror-yjs-cursor'), 'the peer\'s caret on the phone');
  });

  it('PN2: a remote edit posts no input or commit (a text, trailing); local edits post one input per frame', async () => {
    await start('alpha');
    await open();
    const peer = await peerAt();

    await sleep(100);
    sent.length = 0;
    peer.type(' remote');
    await until(() => sent.some((one) => one.type === 'text'), 'text');
    expect(sent.filter((one) => one.type === 'input' || one.type === 'commit')).toEqual([]);
    expect(sent.find((one) => one.type === 'text')).toEqual({ type: 'text', markdown: 'alpha remote' });

    sent.length = 0;
    append(' a');
    append('b');
    append('c');
    await sleep(60);
    expect(sent.filter((one) => one.type === 'input')).toEqual([{ type: 'input', markdown: 'alpha remote abc', sent: true }]);
  });

  it('PN4: freeze is answered behind the last update; --collab=off drains with every word and no fork', async () => {
    await start('alpha', { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    await open();
    append(' last');
    laravel.off = true;

    const ended = await until(() => sent.find((one): one is Extract<FromPage, { type: 'room' }> => one.type === 'room' && !one.bound), 'the room ended');

    expect(laravel.column).toBe('alpha last');
    expect(ended).toEqual({ type: 'room', bound: false, stored: 'alpha last', keep: false });
    expect(laravel.copies).toEqual([]);
  });

  it('PN5: leaving with unacknowledged edits keeps a copy only after SETTLE_WAIT with Node silent', async () => {
    await start('alpha');
    await open();
    await sleep(100);
    deaf = true;
    append(' beta');
    sent.length = 0;
    const at = Date.now();

    drive({ type: 'leave', seq: 3 });
    await sleep(2500);
    expect(sent.filter((one) => one.type === 'left')).toEqual([]);
    const left = await until(() => sent.find((one) => one.type === 'left'), 'left', 2000);

    expect(Date.now() - at).toBeGreaterThanOrEqual(3000);
    expect(left).toEqual({ type: 'left', seq: 3, text: 'alpha beta', stored: 'alpha', keep: true, fork: true });
  }, 10_000);

  it('PN6: background closes the socket; active reopens and merges with no fork, the offline line cleared on sync', async () => {
    await start('alpha');
    await open();
    const peer = await peerAt();

    relay.pause();
    await until(() => box().querySelector('[data-rich-live]')?.textContent === words.labels.liveOffline, 'the offline line');
    append(' away');
    peer.type(' meanwhile');
    await sleep(1500); // the provider's reconnect: asked while away, it waits for active
    expect(wires.filter((wire) => wire.readyState === WebSocket.OPEN)).toHaveLength(0);

    relay.resume();
    await until(() => peer.text() === field().value && field().value.includes('away') && field().value.includes('meanwhile'), 'merged', 8000);
    await until(() => box().querySelector('[data-rich-live]') === null, 'the line cleared');
    expect(sent.filter((one) => one.type === 'room' && !one.bound)).toEqual([]);
    expect(laravel.copies).toEqual([]);
  }, 15_000);

  it('PN6: away past the ticket\'s life, active asks a fresh one, and merges with no fork', async () => {
    await start('alpha');
    ticketClaims = { e: Math.floor(Date.now() / 1000) + 2 };
    await open();
    const peer = await peerAt();
    const asks = () => sent.filter((one) => one.type === 'ticket').length;

    relay.pause();
    ticketClaims = {};
    append(' away');
    peer.type(' meanwhile');
    await sleep(2600); // the first ticket is dead now
    const before = asks();

    relay.resume();
    await until(() => peer.text() === field().value && field().value.includes('away') && field().value.includes('meanwhile'), 'merged', 8000);
    expect(asks()).toBeGreaterThan(before);
    expect(sent.filter((one) => one.type === 'room' && !one.bound)).toEqual([]);
    expect(laravel.copies).toEqual([]);
  }, 20_000);

  it('PN10: a viewer sees a peer\'s typing in under a second and sends nothing', async () => {
    await start('alpha');
    ticketClaims = { r: 'ro' };
    await open({ readOnly: true });
    ticketClaims = {};
    const peer = await peerAt();

    sent.length = 0;
    const at = Date.now();

    peer.type(' typed');
    await until(() => field().value === 'alpha typed', 'the peer\'s word');
    expect(Date.now() - at).toBeLessThan(1000);
    expect(sent.filter((one) => one.type === 'input' || one.type === 'commit')).toEqual([]);
    await sleep(300);
    expect(peer.text()).toBe('alpha typed');
  });

  it('PN11: the page\'s socket opens only on its ticket\'s URL; a forged open is refused', async () => {
    await start('alpha');
    await open();
    const opened = sent.filter((one) => one.type === 'sockOpen');

    expect(opened.length).toBeGreaterThan(0);
    expect(wires.map((wire) => wire.url)).toEqual(opened.map((one) => (one as { url: string }).url));
    const before = wires.length;

    window.ReactNativeWebView!.postMessage(JSON.stringify({ type: 'sockOpen', id: 77, url: 'ws://127.0.0.1:1/collab/' }));
    expect(wires.length).toBe(before);
  });
});

describe('PN12: a page that dies while bound', () => {
  it('clean: the room holds every word, and nothing is saved', async () => {
    await start('alpha');
    await open();
    const peer = await peerAt();

    for (const word of [' one', ' two', ' three']) {
      append(word);
      peer.type(' p');
      await sleep(5);
    }
    const typed = field().value;
    const delivered = await die();

    if (!delivered) undelivered();
    expect(delivered).toBe(true);
    expect(saves).toEqual([]);
    for (const word of ['one', 'two', 'three']) expect(peer.text()).toContain(word);
    await until(() => peer.text() === typed || peer.text().length >= typed.length, 'the peer caught up');
  });

  it('a socket error: a based save of the draft on the draft\'s own base, never moved by a later stored', async () => {
    await start('alpha');
    await open();
    const peer = await peerAt();

    deaf = true;
    append(' beta');
    await until(() => draft !== null, 'the draft');
    peer.type(' gamma');
    await until(() => heardStored === 'alpha gamma', 'the peer\'s store');
    const delivered = die();

    wires.forEach((wire) => { wire.emit('error', new Error('reset')); wire.terminate(); });
    if (!await delivered) undelivered();

    expect(saves).toEqual([{ markdown: 'alpha beta', base: 'alpha' }]);
    // The column moved under it: a copy, as the desktop's disconnected close. Nothing lost.
    expect(laravel.copies).toEqual(['alpha beta']);
  });

  it('a process death with an undelivered draft re-seeds, saves first, and the room shows the draft within 5 s', async () => {
    await start('alpha', { pollMs: 200 });
    await open();
    const peer = await peerAt();

    deaf = true;
    append(' beta');
    await until(() => draft !== null, 'the draft');
    deadReceipt = die();
    wires.forEach((wire) => { wire.emit('error', new Error('reset')); wire.terminate(); });
    expect(await deadReceipt).toBe(false);

    // The new life: seeded with the draft on its base; its first ticket waits for the receipt and saves first.
    gated = false;
    deaf = false;
    const held = draft!;
    const at = Date.now();

    await open({ stored: held.base, draft: held.markdown });
    expect(saves).toEqual([{ markdown: 'alpha beta', base: 'alpha' }]);
    await until(() => peer.text() === 'alpha beta' && field().value === 'alpha beta', 'the draft in the room', 5000);
    expect(Date.now() - at).toBeLessThan(5000);
    expect(laravel.copies).toEqual([]);
  }, 15_000);

  it('a page that dies mid-authentication, its frames queued at Node: undelivered, never closed before the room is set up', async () => {
    await start('alpha');
    let free = (): void => {};

    laravel.stall = new Promise((resolve) => { free = resolve; });
    try {
      relay = createRelay({ WebSocket: Wire, origin: ORIGIN, post: (message) => drive(message), settle: 1000 });
      sent.length = 0;
      drive(seedOf());
      await until(() => sent.some((one) => one.type === 'sockSend'), 'the page\'s frames out');
      await sleep(200); // Node answers `Authenticated`, then waits on the load
      // The page posts a bound `input` only once bound: the host's draft stands in for one Node may lack (the rule is
      // the second line behind the page's `sent`). Node drops what it queued at a close, and that close is clean.
      relay.heard({ type: 'input', markdown: 'alpha typed', sent: true });
      expect(await die()).toBe(false);
    } finally {
      free();
    }
  });
});

describe('FIFO over a real socket', () => {
  it('500 numbered frames through the relay to a Node ws echo and back: in order both ways, with the Origin', async () => {
    const echo = new WebSocketServer({ port: 0 });
    const origins: string[] = [];

    echo.on('connection', (socket, request) => {
      origins.push(String(request.headers.origin));
      socket.on('message', (data) => socket.send(data));
    });
    await new Promise((resolve) => echo.once('listening', resolve));
    const url = `ws://127.0.0.1:${(echo.address() as { port: number }).port}/collab`;
    const page: Array<Extract<ToPage, { type: 'sock' }>> = [];
    const b64 = (n: number): string => base64(new Uint8Array([n >> 8, n & 255]));
    const frames = () => page.flatMap((one) => (one.ev === 'message' ? one.b64 : []));

    relay = createRelay({ WebSocket: WebSocket as unknown as WireConstructor, origin: ORIGIN, post: (message) => page.push(message) });
    await relay.ticket({ draft: false, dead: () => null, keep: async () => {}, drained: async () => true, syncAfter: async () => {}, ask: async () => ({ ticket: 't', schema: 1, doc: 'note.1', url }) });
    relay.heard({ type: 'sockOpen', id: 1, url });
    await until(() => page.some((one) => one.ev === 'open'), 'open');
    for (let n = 0; n < 500; n += 1) relay.heard({ type: 'sockSend', id: 1, b64: b64(n) });
    await until(() => frames().length === 500, '500 frames back');

    expect(frames()).toEqual([...Array(500).keys()].map(b64));
    expect(origins).toEqual([ORIGIN]);
    relay.heard({ type: 'sockClose', id: 1 });
    await until(() => page.at(-1)?.ev === 'close', 'the close');
    echo.close();
  });
});
