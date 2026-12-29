/**
 * The relay's own rules, one test each — §4.3 and M11, M12 of
 * `dev-docs/2026-10-06-phone-live-editing-plan.md`. A fake socket stands in for RN's, so each rule is driven
 * exactly. FIFO over a real Node `ws` server, and the room itself, are `editor/__tests__/relayRoom.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToPage } from '../bridge';
import { base64 } from '../images';
import { createRelay, type Join, type Wire, type WireConstructor } from '../relay';

const URL_OK = 'wss://web.piju.test/collab/ws';
const GRANT = { ticket: 't', schema: 1, doc: 'note.1', role: 'rw' as const, url: URL_OK };
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const b64 = (...bytes: number[]): string => base64(new Uint8Array(bytes));

class Fake implements Wire {
  static all: Fake[] = [];
  binaryType = 'blob';
  readyState = 0;
  onopen: Wire['onopen'] = null;
  onmessage: Wire['onmessage'] = null;
  onclose: Wire['onclose'] = null;
  onerror: Wire['onerror'] = null;
  sent: number[][] = [];
  closes: Array<[number | undefined, string | undefined]> = [];

  url: string;
  options?: { headers: Record<string, string> };

  constructor(url: string, _protocols: undefined, options?: { headers: Record<string, string> }) {
    this.url = url;
    this.options = options;
    Fake.all.push(this);
  }

  send(data: ArrayBuffer): void {
    if (this.readyState !== 1) throw new Error('INVALID_STATE_ERR');
    this.sent.push([...new Uint8Array(data)]);
  }

  close(code?: number, reason?: string): void {
    this.closes.push([code, reason]);
    if (this.readyState <= 1) this.readyState = 2;
  }

  // The server's side.
  open(): void { this.readyState = 1; this.onopen?.({}); }
  frame(...bytes: number[]): void { this.onmessage?.({ data: new Uint8Array(bytes).buffer }); }
  closed(code = 1000, reason = ''): void { this.readyState = 3; this.onclose?.({ code, reason }); }
  fail(): void { this.onerror?.({}); this.closed(1006); }
}

const Ctor = Fake as unknown as WireConstructor;
const joinWith = (over: Partial<Join> = {}): Join => ({
  draft: false, dead: () => null, keep: vi.fn(async () => {}), drained: vi.fn(async () => true), syncAfter: vi.fn(async () => {}), ask: vi.fn(async () => GRANT), ...over,
});

/** A relay with its page's inbox, a granted ticket, and socket 1 open with one frame sent. */
async function relayed(settle = 200) {
  const page: Array<Extract<ToPage, { type: 'sock' }>> = [];
  const relay = createRelay({ WebSocket: Ctor, origin: 'https://web.piju.test', post: (message) => page.push(message), settle });

  expect(await relay.ticket(joinWith())).toEqual(GRANT);

  return { page, relay };
}

/** A bound life with one sent edit on socket `id` (open, two frames heard: established). */
async function boundWithEdit(id = 1) {
  const { page, relay } = await relayed();

  relay.heard({ type: 'sockOpen', id, url: URL_OK });
  const wire = Fake.all.at(-1)!;

  wire.open();
  wire.frame(1);
  wire.frame(2);
  relay.heard({ type: 'sockSend', id, b64: b64(9) });
  relay.heard({ type: 'input', markdown: 'typed', sent: true });

  return { page, relay, wire };
}

afterEach(() => {
  Fake.all = [];
  vi.useRealTimers();
});

describe('the ticket and the limits (PN11)', () => {
  it('opens only a ticket\'s own URL fetched in this life, with an explicit Origin and binary frames', async () => {
    const page: Array<Extract<ToPage, { type: 'sock' }>> = [];
    const relay = createRelay({ WebSocket: Ctor, origin: 'https://web.piju.test', post: (message) => page.push(message) });

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    expect(Fake.all).toHaveLength(0);
    expect(page).toEqual([{ type: 'sock', id: 1, ev: 'close', code: 4003, reason: 'refused' }]);

    await relay.ticket(joinWith());
    relay.heard({ type: 'sockOpen', id: 2, url: 'wss://evil.test/collab/ws' });
    relay.heard({ type: 'sockOpen', id: 3, url: URL_OK });
    expect(Fake.all.map((wire) => [wire.url, wire.options?.headers, wire.binaryType])).toEqual([[URL_OK, { Origin: 'https://web.piju.test' }, 'arraybuffer']]);
    expect(page.at(-1)).toEqual({ type: 'sock', id: 2, ev: 'close', code: 4003, reason: 'refused' });

    // Another life never inherits the URL.
    const next = createRelay({ WebSocket: Ctor, origin: 'x', post: (message) => page.push(message) });

    next.heard({ type: 'sockOpen', id: 4, url: URL_OK });
    expect(Fake.all).toHaveLength(1);
  });

  it('no origin (a server URL with none): no Origin header at all, as `ui/live/socket.ts`', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: '', post: () => {} });

    await relay.ticket(joinWith());
    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    expect(Fake.all[0].options).toBeUndefined();
  });

  it('keeps a ticket\'s URL only if it is a socket address', async () => {
    const { relay } = await relayed();
    const odd = { ...GRANT, url: 'https://web.piju.test/collab/ws' };

    expect(await relay.ticket(joinWith({ ask: async () => odd }))).toEqual(odd);
    relay.heard({ type: 'sockOpen', id: 1, url: odd.url });
    expect(Fake.all).toHaveLength(0);
  });

  it('one ticket ask in flight: a second is answered null without asking', async () => {
    const page: unknown[] = [];
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: (message) => page.push(message) });
    let release: (value: typeof GRANT) => void = () => {};
    const first = joinWith({ ask: vi.fn(() => new Promise<typeof GRANT>((resolve) => { release = resolve; })) });
    const second = joinWith();
    const one = relay.ticket(first);

    expect(await relay.ticket(second)).toBeNull();
    expect(second.ask).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(first.ask).toHaveBeenCalled());
    release(GRANT);
    expect(await one).toEqual(GRANT);
    expect(await relay.ticket(second)).toEqual(GRANT);
  });

  it('at most two live sockets: a third is refused; a closed one frees its place', async () => {
    const { page, relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    relay.heard({ type: 'sockOpen', id: 2, url: URL_OK });
    relay.heard({ type: 'sockOpen', id: 3, url: URL_OK });
    expect(Fake.all).toHaveLength(2);
    expect(page.at(-1)).toEqual({ type: 'sock', id: 3, ev: 'close', code: 4003, reason: 'refused' });

    Fake.all[0].closed();
    relay.heard({ type: 'sockOpen', id: 4, url: URL_OK });
    expect(Fake.all).toHaveLength(3);
  });

  it('a duplicate id is refused', async () => {
    const { page, relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    expect(Fake.all).toHaveLength(1);
    expect(page.at(-1)).toEqual({ type: 'sock', id: 1, ev: 'close', code: 4003, reason: 'refused' });
  });
});

describe('frames', () => {
  it('the page hears open only on the socket\'s own open', async () => {
    const { page, relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    expect(page).toEqual([]);
    Fake.all[0].open();
    expect(page).toEqual([{ type: 'sock', id: 1, ev: 'open' }]);
  });

  it('FIFO: frames go out in order at once, and come in batched per 16 ms in order, the close after them', async () => {
    const { page, relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    const wire = Fake.all[0];

    wire.open();
    for (let n = 0; n < 500; n += 1) relay.heard({ type: 'sockSend', id: 1, b64: b64(n >> 8, n & 255) });
    expect(wire.sent.map(([hi, lo]) => (hi << 8) | lo)).toEqual([...Array(500).keys()]);

    for (let n = 0; n < 500; n += 1) wire.frame(n >> 8, n & 255);
    expect(page.filter((one) => one.ev === 'message')).toEqual([]);
    await sleep(30);
    wire.frame(9);
    wire.closed();

    const frames = page.filter((one) => one.ev === 'message').flatMap((one) => (one as { b64: string[] }).b64);

    expect(page.map((one) => one.ev)).toEqual(['open', 'message', 'message', 'close']);
    expect(frames).toEqual([...[...Array(500).keys()].map((n) => b64(n >> 8, n & 255)), b64(9)]);
  });

  it('sockClose closes once with 1000; an unknown or already-closed id is ignored', async () => {
    const { page, relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    Fake.all[0].open();
    relay.heard({ type: 'sockClose', id: 1 });
    relay.heard({ type: 'sockClose', id: 1 });
    expect(Fake.all[0].closes).toEqual([[1000, undefined]]);
    Fake.all[0].closed();
    expect(() => { relay.heard({ type: 'sockClose', id: 1 }); relay.heard({ type: 'sockClose', id: 99 }); }).not.toThrow();
    expect(Fake.all[0].closes).toHaveLength(1);
    expect(page.filter((one) => one.ev === 'close')).toHaveLength(1);
  });
});

describe('the receipt (M12, PN12)', () => {
  it('clean: every socket closed with 1000 and waited for; a sent draft is delivered', async () => {
    const { relay, wire } = await boundWithEdit();
    const receipt = relay.receipt();

    await sleep(0);
    expect(wire.closes).toEqual([[1000, undefined]]);
    wire.closed(1000);
    expect(await receipt).toBe(true);
  });

  it('no draft: delivered, whatever the sockets did', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.heard({ type: 'acked' });
    wire.fail();
    expect(await relay.receipt()).toBe(true);
  });

  it('a draft not sent (data-rich-unsent): undelivered, though every close is clean', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.heard({ type: 'sent', sent: false });
    const receipt = relay.receipt();

    wire.closed(1000);
    expect(await receipt).toBe(false);
  });

  it('a socket that errors before its close makes the life lossy; acked clears it', async () => {
    const { relay, wire } = await boundWithEdit();

    wire.onerror?.({});
    wire.closed(1000);
    expect(await relay.receipt()).toBe(false);

    const again = await boundWithEdit(2);

    Fake.all.at(-1)!.fail();
    again.relay.heard({ type: 'acked' });
    again.relay.heard({ type: 'input', markdown: 'more', sent: true });
    expect(await again.relay.receipt()).toBe(true);
  });

  it('a close Node made on a socket that carried frames makes the life lossy, however clean; acked clears it', async () => {
    const { relay, wire } = await boundWithEdit();

    wire.closed(1000);
    expect(await relay.receipt()).toBe(false);

    const again = await boundWithEdit(2);

    Fake.all.at(-1)!.closed(1000);
    again.relay.heard({ type: 'acked' });
    again.relay.heard({ type: 'input', markdown: 'more', sent: true });
    expect(await again.relay.receipt()).toBe(true);
  });

  it('a 1006 (no close frame) on a socket that carried frames makes the life lossy', async () => {
    const { relay, wire } = await boundWithEdit();

    wire.closed(1006);
    expect(await relay.receipt()).toBe(false);
  });

  it('a 1009 close from Node makes the life lossy', async () => {
    const { relay, wire } = await boundWithEdit();

    wire.closed(1009, 'too big');
    expect(await relay.receipt()).toBe(false);
  });

  it('a sockSend to a socket no longer OPEN is dropped and makes the life lossy', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.heard({ type: 'sockClose', id: 1 });
    relay.heard({ type: 'sockSend', id: 1, b64: b64(7) });
    expect(wire.sent).toEqual([[9]]);
    const receipt = relay.receipt();

    wire.closed(1000);
    expect(await receipt).toBe(false);
  });

  it('a sockSend that failed the bridge\'s check (dropped) makes the life lossy', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.dropped();
    const receipt = relay.receipt();

    wire.closed(1000);
    expect(await receipt).toBe(false);
  });

  it('a socket the page asked to close counts: its close is waited for, and it must be clean', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.heard({ type: 'sockClose', id: 1 });
    const receipt = relay.receipt();

    await sleep(20);
    wire.fail();
    expect(await receipt).toBe(false);
  });

  it('a close that never comes within SETTLE_WAIT is a failure', async () => {
    const { relay } = await boundWithEdit();

    expect(await relay.receipt()).toBe(false);
  });

  it('never mid-(re)authentication: a socket that carried frames closes only once it has heard two', async () => {
    const { relay } = await relayed(1000);

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    const wire = Fake.all[0];

    wire.open();
    relay.heard({ type: 'sockSend', id: 1, b64: b64(1) });
    relay.heard({ type: 'input', markdown: 'typed', sent: true });
    const receipt = relay.receipt();

    wire.frame(1); // Authenticated
    await sleep(20);
    expect(wire.closes).toEqual([]);
    wire.frame(2); // the room set up, its queue drained
    await sleep(0);
    expect(wire.closes).toEqual([[1000, undefined]]);
    wire.closed();
    expect(await receipt).toBe(true);
  });

  it('a socket that has not heard two by SETTLE_WAIT closes mid-authentication: failed, however fast and clean Node answers', async () => {
    const { relay } = await relayed(50);

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    const wire = Fake.all[0];

    wire.open();
    relay.heard({ type: 'sockSend', id: 1, b64: b64(1) });
    relay.heard({ type: 'input', markdown: 'typed', sent: true });
    wire.frame(1); // Authenticated; the room is never set up
    wire.close = (code, reason) => { wire.closes.push([code, reason]); wire.closed(1000); };
    expect(await relay.receipt()).toBe(false);
    expect(wire.closes).toEqual([[1000, undefined]]);
  });

  it('a page that answered left: delivered (the host has acted)', async () => {
    const { relay, wire } = await boundWithEdit();

    relay.heard({ type: 'left', seq: 1, text: 'typed', stored: 'x', keep: false, fork: false });
    wire.fail();
    expect(await relay.receipt()).toBe(true);
  });

  it('an unbound box\'s input (no sent) is no draft of the room\'s', async () => {
    const { relay } = await relayed();

    relay.heard({ type: 'input', markdown: 'classic' });
    relay.dropped();
    expect(await relay.receipt()).toBe(true);
  });

  it('nothing reaches the page once the life is dead, and nothing more is relayed', async () => {
    const { page, relay, wire } = await boundWithEdit();
    const before = page.length;

    void relay.receipt();
    wire.frame(5);
    wire.closed();
    relay.heard({ type: 'sockOpen', id: 2, url: URL_OK });
    await sleep(30);
    expect(page.length).toBe(before);
    expect(Fake.all).toHaveLength(1);
    expect(await relay.ticket(joinWith())).toBeNull();
  });
});

describe('AppState (PN6)', () => {
  it('background closes every socket with away; an open asked while away waits for active', async () => {
    const { relay } = await relayed();

    relay.heard({ type: 'sockOpen', id: 1, url: URL_OK });
    Fake.all[0].open();
    relay.pause();
    expect(Fake.all[0].closes).toEqual([[1000, 'away']]);
    Fake.all[0].closed();

    relay.heard({ type: 'sockOpen', id: 2, url: URL_OK });
    expect(Fake.all).toHaveLength(1);
    relay.resume();
    expect(Fake.all).toHaveLength(2);
    expect(Fake.all[1].url).toBe(URL_OK);
  });
});

describe('the ticket handler (M11)', () => {
  const order: string[] = [];
  const steps = (over: Partial<Join> = {}): Join => joinWith({
    keep: vi.fn(async () => { order.push('keep'); }),
    drained: vi.fn(async (wait?: number) => { order.push(`drained:${wait ?? 'wait'}`); return true; }),
    syncAfter: vi.fn(async () => { order.push('syncAfter'); }),
    ask: vi.fn(async () => { order.push('POST'); return GRANT; }),
    ...over,
  });

  afterEach(() => { order.length = 0; });

  it('the first ask of a life seeded with a draft the dead life did not deliver: keep, sync, then the POST', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });

    expect(await relay.ticket(steps({ draft: true, dead: () => Promise.resolve(false) }))).toEqual(GRANT);
    expect(order).toEqual(['keep', 'syncAfter', 'drained:wait', 'POST']);
  });

  it('a delivered dead life: the draft is no news, and an empty outbox goes straight to the POST', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });

    await relay.ticket(steps({ draft: true, dead: () => Promise.resolve(true) }));
    expect(order).toEqual(['drained:0', 'drained:wait', 'POST']);
  });

  it('the outbox holds the document: a full drain and pull first', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });
    let queued = true;

    await relay.ticket(steps({ drained: vi.fn(async (wait?: number) => { order.push(`drained:${wait ?? 'wait'}`); const was = !queued; queued = false; return was; }) }));
    expect(order).toEqual(['drained:0', 'syncAfter', 'drained:wait', 'POST']);
  });

  it('a second ask in the same life keeps nothing and syncs nothing', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });
    const join = steps({ draft: true, dead: vi.fn(() => Promise.resolve(false)) });

    await relay.ticket(join);
    order.length = 0;
    await relay.ticket(join);
    expect(order).toEqual(['drained:0', 'drained:wait', 'POST']);
    expect(join.keep).toHaveBeenCalledTimes(1);
    expect(join.dead).toHaveBeenCalledTimes(1); // read once: the host marks it read
  });

  it('the outbox wait starts only once the draft is in the outbox (keep\'s promise)', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });

    await relay.ticket(steps({ draft: true, dead: () => Promise.resolve(false), keep: vi.fn(async () => { await sleep(20); order.push('kept'); }) }));
    expect(order).toEqual(['kept', 'syncAfter', 'drained:wait', 'POST']);
  });

  it('an outbox that does not drain, or any throw: null, and no POST', async () => {
    const relay = createRelay({ WebSocket: Ctor, origin: 'x', post: () => {} });

    expect(await relay.ticket(steps({ drained: async () => false }))).toBeNull();
    expect(await relay.ticket(steps({ syncAfter: async () => { throw new Error('x'); }, drained: async (wait?: number) => wait !== 0 }))).toBeNull();
    expect(order).not.toContain('POST');
  });
});
