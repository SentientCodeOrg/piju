/**
 * The prose page in a REAL room: the page built from source, a Node `ws` standing in for the
 * relay (frames in and out as base64, as `BridgeSocket` posts them), the real collaboration
 * server over a stubbed Laravel (`collab/__tests__/server.test.ts`'s own pattern). What it
 * proves is `leave`'s three answers and the discard (plan M4, M9, §4.2 of
 * `dev-docs/2026-10-06-phone-live-editing-plan.md`); the relay's own limits are P3's.
 */
import { createHash, createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { providerOf } from '../../../../resources/js/web/proseEditor/collab';
import { contextOf } from '../../../../resources/js/web/proseEditor/mount';
import { createCollab } from '../../../../collab/src/server';
import type { Answer, Internal } from '../../../../collab/src/laravel';
import type { FromPage, ToPage } from '../../src/ui/editor/bridge';

const SECRET = 'ticket-secret';
const ORIGIN = 'https://web.piju.test';
const words = richEditorChrome.en;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex');

const sent: FromPage[] = [];
const drive = (message: ToPage): void => window.__piju!(message);

async function until<T>(find: () => T | undefined | null | false, what: string, ms = 5000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) {
    const found = find();

    if (found) return found;
  }

  throw new Error(`never saw ${what}; sent: ${JSON.stringify(sent.map((one) => one.type))}`);
}

const last = <T extends FromPage['type']>(type: T) => () =>
  [...sent].reverse().find((one): one is Extract<FromPage, { type: T }> => one.type === type);

/** Laravel's load / store / head for one note, as `CollabDocs` answers them. */
class Laravel {
  state: string | null = null;
  stateSha: string | null = null;
  stores = 0;

  constructor(public column: string) {}

  internal: Internal = async (verb, p): Promise<Answer> => {
    const sha = sha1(this.column);

    if (verb === 'load') return { status: 200, body: { id: this.state ? 7 : null, markdown: this.column, sha, state: this.state, state_sha: this.stateSha } };
    if (verb === 'head') return { status: 200, body: p.known_sha === sha ? { unchanged: true } : { sha, markdown: this.column } };
    if (p.base_sha !== sha) return { status: 409, body: { markdown: this.column, sha } };

    const echo = p.seed === true || p.markdown === this.column;

    if (!echo) this.column = p.markdown as string;
    this.stores += 1;
    this.state = p.state as string;
    this.stateSha = sha1(this.column);

    return { status: 200, body: { id: 7, sha: this.stateSha, markdown: this.column, echo, ...(echo ? {} : { updated_at: '2026-10-06T10:00:00+00:00' }) } };
  };
}

let server: ReturnType<typeof createCollab>['server'];
let port = 0;
/** The relay's half, in Node: one `ws` per bridge socket; `deaf` swallows what the page sends (an unreachable server). */
const wires = new Map<number, WebSocket>();
let deaf = false;

function relay(message: FromPage): void {
  if (message.type === 'ticket') {
    const claims = Buffer.from(JSON.stringify({ u: 1, t: 1, d: 'note.1', r: 'rw', s: 1, e: Math.floor(Date.now() / 1000) + 300 }));
    const ticket = `${claims.toString('base64url')}.${createHmac('sha256', SECRET).update(claims).digest('base64url')}`;

    setTimeout(() => drive({ type: 'ticketed', seq: message.seq, answer: { ticket, schema: 1, doc: 'note.1', role: 'rw', url: `ws://127.0.0.1:${port}/collab/` } }), 0);
  } else if (message.type === 'sockOpen') {
    const wire = new WebSocket(message.url, undefined, { headers: { Origin: ORIGIN } });

    wires.set(message.id, wire);
    wire.binaryType = 'arraybuffer';
    wire.on('open', () => drive({ type: 'sock', id: message.id, ev: 'open' }));
    wire.on('message', (data: ArrayBuffer) => drive({ type: 'sock', id: message.id, ev: 'message', b64: [Buffer.from(data).toString('base64')] }));
    wire.on('close', (code: number, reason: Buffer) => drive({ type: 'sock', id: message.id, ev: 'close', code, reason: reason.toString() }));
    wire.on('error', () => {});
  } else if (message.type === 'sockSend') {
    if (!deaf) wires.get(message.id)?.send(Buffer.from(message.b64, 'base64'));
  } else if (message.type === 'sockClose') {
    wires.get(message.id)?.close(1000);
  }
}

/** An `acked` posted after the Nth message: the binding's own `acked` (the first sync) is not an edit's. */
const ackedAfter = (n: number) => () => sent.slice(n).some((one) => one.type === 'acked');

const box = () => document.getElementById('piju-box')!;
const field = () => document.getElementById('piju-value') as HTMLTextAreaElement;
const append = (text: string) => {
  const { view } = contextOf('piju-box')!;

  view.dispatch(view.state.tr.insertText(text, view.state.doc.content.size - 1));
};

/** Open a room on a note whose column says `alpha`, and wait until the box is bound. */
async function open(laravel: Laravel): Promise<void> {
  ({ server } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([ORIGIN]), internal: laravel.internal,
    pollMs: 60_000, debounceMs: 50, maxDebounceMs: 200, backoff: () => 30, log: () => undefined,
  }));
  await server.listen();
  port = server.address.port;
  sent.length = 0;
  drive({
    type: 'seed', spec: words.specs.description, labels: words.labels, stored: 'alpha', draft: null, people: [], wiki: [], scheme: 'light',
    tokens: {}, mentionUnknown: words.mentionUnknown, links: false, uploads: false, room: { doc: 'note', id: 1, host: '127.0.0.1' },
  });
  await until(() => sent.some((one) => one.type === 'room' && one.bound), 'the box bound');
}

beforeAll(async () => {
  window.ReactNativeWebView = { postMessage: (data: string) => { const message = JSON.parse(data); sent.push(message); relay(message); } };
  vi.stubGlobal('CSS', { supports: (query: string) => query === 'selector(:has(a))' });
  Range.prototype.getClientRects ??= (() => []) as unknown as Range['getClientRects'];
  Range.prototype.getBoundingClientRect ??= (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as unknown as Range['getBoundingClientRect'];
  await import('../prose');
});

afterEach(async () => {
  deaf = false;
  // Out of the room before the server goes, so no provider asks a dead port again.
  if (document.getElementById('piju-box')) drive({ type: 'leave', seq: 999 });
  wires.forEach((wire) => wire.terminate());
  wires.clear();
  await sleep(50);
  await server?.destroy();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the prose page in a real room', () => {
  it('binds, mirrors Node\'s text, and says acked after an edit: an input first, with sent', async () => {
    await open(new Laravel('alpha'));
    await sleep(100);
    sent.length = 0;
    append(' beta');

    await until(last('acked'), 'acked');

    expect(sent.map((one) => one.type).filter((type) => type === 'input' || type === 'acked')).toEqual(['input', 'acked']);
    expect(sent.find((one) => one.type === 'input')).toEqual({ type: 'input', markdown: 'alpha beta', sent: true });
  });

  it('no acked before this page\'s step 2 went: a reconnect\'s ack while an IME holds the server\'s step 1 posts none; the step 2\'s does (M12)', async () => {
    await open(new Laravel('alpha'));
    const ctx = contextOf('piju-box')!;
    const provider = providerOf.get(ctx)!;
    const socket = provider.configuration.websocketProvider as unknown as { webSocket?: { close(): void }; shouldConnect: boolean };
    let acks = 0;

    ctx.box.addEventListener('prose:acked', () => { acks += 1; });
    socket.shouldConnect = false;
    socket.webSocket!.close();
    await until(() => !provider.synced, 'the close');
    ctx.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    append(' beta');
    expect(ctx.box.hasAttribute('data-rich-unsent')).toBe(true);

    const n = sent.length;

    socket.shouldConnect = true;
    void provider.connect();
    // `collab.ts` says acked for the queued update's ack, which passes the hold; the server's step 1 does not.
    await until(() => acks > 0, 'the reconnect\'s first ack');
    expect(ctx.box.hasAttribute('data-rich-unsent')).toBe(true);
    expect(sent.slice(n).filter((one) => one.type === 'acked')).toEqual([]);

    ctx.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await until(ackedAfter(n), 'acked once the step 2 went');
    expect(ctx.box.hasAttribute('data-rich-unsent')).toBe(false);
  });

  it('leave after every edit was acknowledged: left at once, nothing to keep', async () => {
    await open(new Laravel('alpha'));
    const n = sent.length;

    append(' beta');
    await until(ackedAfter(n), 'the edit acknowledged');
    sent.length = 0;

    drive({ type: 'leave', seq: 1 });

    expect(sent.filter((one) => one.type === 'left')).toEqual([{ type: 'left', seq: 1, text: 'alpha beta', stored: 'alpha beta', keep: false, fork: false }]);
  });

  it('leave with edits in flight: the provider stays for Node\'s acknowledgement, then left says nothing to keep', async () => {
    const laravel = new Laravel('alpha');

    await open(laravel);
    append(' beta');
    drive({ type: 'leave', seq: 2 });

    const left = await until(last('left'), 'left');

    expect(left).toEqual({ type: 'left', seq: 2, text: 'alpha beta', stored: 'alpha beta', keep: false, fork: false });
    // Node has the words: its debounce stores them in the column.
    await until(() => laravel.column === 'alpha beta', 'the column');
  });

  it('leave while Node answers nothing: after SETTLE_WAIT, left carries the text as a fork on the last stored', async () => {
    await open(new Laravel('alpha'));
    await sleep(100);
    deaf = true;
    append(' beta');
    sent.length = 0;
    drive({ type: 'leave', seq: 3 });

    expect(sent.filter((one) => one.type === 'left')).toEqual([]);
    const left = await until(last('left'), 'left', 6000);

    expect(left).toEqual({ type: 'left', seq: 3, text: 'alpha beta', stored: 'alpha', keep: true, fork: true });
  }, 10_000);

  it('leave while the socket is down: kept at once, the host saves the text on its base', async () => {
    await open(new Laravel('alpha'));
    wires.forEach((wire) => wire.terminate());
    await sleep(100);
    append(' beta');
    sent.length = 0;

    drive({ type: 'leave', seq: 4 });

    expect(sent.filter((one) => one.type === 'room')).toEqual([{ type: 'room', bound: false, stored: 'alpha', keep: true }]);
    expect(sent.filter((one) => one.type === 'left')).toEqual([{ type: 'left', seq: 4, text: 'alpha beta', stored: 'alpha', keep: true, fork: false }]);
  });

  it('leave with discard: this reader\'s own edits are undone until the stack is empty, and Node has the undo', async () => {
    const laravel = new Laravel('alpha');

    await open(laravel);
    const n = sent.length;

    append(' beta');
    await until(ackedAfter(n), 'the edit acknowledged');
    // A second step, a pause apart: y-undo groups edits that come within 500 ms.
    await sleep(600);
    append(' gamma');
    expect(field().value).toBe('alpha beta gamma');

    drive({ type: 'leave', seq: 5, discard: true });

    const left = await until(last('left'), 'left');

    expect(left).toMatchObject({ seq: 5, text: 'alpha', fork: false, keep: false });
    await sleep(400);
    expect(laravel.column).toBe('alpha');
  });
});
