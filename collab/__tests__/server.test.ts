// @vitest-environment node
/**
 * The collaboration server against real `@hocuspocus/provider` clients over real
 * WebSockets, with Laravel stubbed at its three endpoints (plan §7 P4 "Node tests").
 */
import { createHash, createHmac } from 'node:crypto';
import { networkInterfaces } from 'node:os';

import { HocuspocusProvider } from '@hocuspocus/provider';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import * as Y from 'yjs';

import type { Answer, Internal } from '../src/laravel';
import { FRAGMENT, materialise } from '../src/prose';
import { createCollab, type Options } from '../src/server';

const SECRET = 'ticket-secret';
const ORIGIN = 'https://web.piju.test';
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function until<T>(fn: () => T, ms = 5000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await sleep(20)) {
    const v = fn();

    if (v) {
      return v as NonNullable<T>;
    }

    if (Date.now() > end) {
      throw new Error('timeout: ' + fn.toString().slice(0, 140));
    }
  }
}

function mint(claims: Record<string, unknown> = {}): string {
  const json = Buffer.from(JSON.stringify({ u: 1, t: 1, d: 'note.1', r: 'rw', s: 1, e: Math.floor(Date.now() / 1000) + 300, ...claims }));

  return json.toString('base64url') + '.' + createHmac('sha256', SECRET).update(json).digest('base64url');
}

/** Laravel's load / store / head, as `CollabDocs` answers them, for one document. */
class Laravel {
  state: string | null = null;
  stateSha: string | null = null;
  stores: Array<Record<string, any>> = [];
  copies: string[] = [];
  fail: number[] = [];
  off = false;
  heads = 0;
  /** Users who see the doc and may no longer edit it, users who cannot see it, and who asked `head` for their rights. */
  demoted = new Set<number>();
  blind = new Set<number>();
  rights: number[] = [];
  /** False: answer a seed 200 and forget it — the S3 duplicate, as a control. */
  keepsSeeds = true;
  /** True: a state is already stored, so a seed is answered 409 (CollabDocs inserts a seed only). */
  refuseSeed = false;

  constructor(public column: string) {}

  internal: Internal = async (verb, p): Promise<Answer> => {
    const sha = sha1(this.column);

    if (verb === 'load') {
      return this.off ? { status: 423, body: { reason: 'off' } } : { status: 200, body: { id: this.state ? 7 : null, markdown: this.column, sha, state: this.state, state_sha: this.stateSha } };
    }

    if (verb === 'head') {
      this.heads++;

      if (p.rights) {
        this.rights.push(p.actor as number);
      }

      if (this.blind.has(p.actor as number)) {
        return { status: 404, body: { reason: 'forbidden' } };
      }

      return { status: 200, body: { ...(p.rights ? { can_edit: !this.demoted.has(p.actor as number) } : {}), ...(p.known_sha === sha ? { unchanged: true } : { sha, markdown: this.column }), ...(this.off ? { off: true } : {}) } };
    }

    this.stores.push(p);
    const failed = this.fail.shift();

    if (failed) {
      return { status: failed, body: {} };
    }

    if (p.base_sha !== sha) {
      return { status: 409, body: { markdown: this.column, sha } };
    }

    if (p.seed && this.refuseSeed) {
      return { status: 409, body: { reason: 'exists' } };
    }

    const echo = p.seed === true || p.markdown === this.column;

    if (p.seed && !this.keepsSeeds) {
      return { status: 200, body: { id: null, sha, markdown: this.column, echo } };
    }

    if (!echo) {
      if (p.fork_column) {
        this.copies.push(this.column);
      }

      this.column = p.markdown as string;
    }

    this.state = p.state as string;
    this.stateSha = sha1(this.column);

    return { status: 200, body: { id: 7, sha: sha1(this.column), markdown: this.column, echo, ...(echo ? {} : { updated_at: `2026-10-05T10:00:0${this.writes.length % 10}+00:00` }) } };
  };

  /** Markdown stores, seeds left out. */
  get writes(): Array<Record<string, any>> {
    return this.stores.filter((s) => !s.seed);
  }
}

class Client {
  doc = new Y.Doc();
  stateless: Array<Record<string, any>> = [];
  closes: string[] = [];
  denied: string[] = [];
  provider: HocuspocusProvider;

  constructor(port: number, name: string, token: string | (() => Promise<string>), origin: string | null = ORIGIN) {
    const WS = class extends WebSocket {
      constructor(u: string, p?: string | string[]) {
        super(u, p, { headers: origin === null ? {} : { Origin: origin } });
      }
    };

    this.provider = new HocuspocusProvider({
      url: `ws://127.0.0.1:${port}/collab/`,
      name,
      document: this.doc,
      token,
      WebSocketPolyfill: WS,
      onStateless: ({ payload }: { payload: string }) => this.stateless.push(JSON.parse(payload)),
      onClose: ({ event }: { event: { reason: string } }) => this.closes.push(event.reason),
      onAuthenticationFailed: ({ reason }: { reason: string }) => this.denied.push(reason),
    } as any);
    clients.push(this);
  }

  synced(): Promise<boolean> {
    return until(() => this.provider.isSynced);
  }

  text(): string {
    return materialise(this.doc);
  }

  /** Type at the end of block `n` (a paragraph or heading). */
  type(text: string, n = -1): void {
    const frag = this.doc.getXmlFragment(FRAGMENT);
    const block = frag.get(n < 0 ? frag.length + n : n) as Y.XmlElement;
    const t = block.get(block.length - 1) as Y.XmlText;

    t.insert(t.length, text);
  }
}

const clients: Client[] = [];
const servers: Array<ReturnType<typeof createCollab>['server']> = [];

async function start(laravel: Laravel, extra: Partial<Options> = {}): Promise<{ port: number; rooms: ReturnType<typeof createCollab>['rooms']; server: ReturnType<typeof createCollab>['server'] }> {
  const { server, rooms } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([ORIGIN]), internal: laravel.internal,
    pollMs: 60_000, debounceMs: 50, maxDebounceMs: 200, backoff: () => 30, log: process.env.COLLAB_LOG ? undefined : () => undefined, ...extra,
  });

  await server.listen();
  servers.push(server);

  return { port: server.address.port, rooms, server };
}

afterEach(async () => {
  clients.splice(0).forEach((c) => c.provider.destroy());
  await Promise.all(servers.splice(0).map((s) => s.destroy()));
});

describe('a room opens', () => {
  /** Open a room, kill the server before any real store, come back, type. */
  async function restartBeforeTheFirstStore(laravel: Laravel): Promise<Client> {
    let { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    // destroy() leaves upgraded sockets open; a dead process does not: drop it by hand.
    await servers.shift()!.destroy();
    (a.provider.configuration.websocketProvider as any).webSocket?.close();
    ({ port } = await start(laravel, { port }));
    await sleep(50);
    await a.synced();
    a.type(' beta');
    await until(() => laravel.writes.length > 0);

    return a;
  }

  it('persists the seed before the first sync, so a restart cannot seed the doc twice', async () => {
    const laravel = new Laravel('alpha');
    const a = await restartBeforeTheFirstStore(laravel);

    expect(laravel.stores[0]).toMatchObject({ seed: true, doc: 'note', id: 1, actors: [1], base_sha: sha1('alpha') });
    expect(laravel.stores[0]).not.toHaveProperty('markdown');
    expect(a.stateless).toContainEqual({ t: 'lineage', id: 7 });
    await until(() => laravel.column === 'alpha beta');
    expect(a.text()).toBe('alpha beta');
  });

  it('(control) a seed nobody kept doubles the doc after a restart: S3\'s defect', async () => {
    const laravel = new Laravel('alpha');

    laravel.keepsSeeds = false;
    const a = await restartBeforeTheFirstStore(laravel);

    await sleep(200);
    expect(a.text()).not.toBe('alpha beta');
    expect(a.text().match(/alpha/g)).toHaveLength(2);
  });

  it('stores nothing for an untouched room, also when B respells the column (D3)', async () => {
    const laravel = new Laravel('a **_x_** b');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    expect(a.text()).toBe('a _**x**_ b');
    a.provider.destroy();
    await sleep(400);
    expect(laravel.writes).toEqual([]);
    expect(laravel.column).toBe('a **_x_** b');
  });

  it('refuses a bad origin, a forged or foreign ticket, another schema, an unsayable body, and over the cap', async () => {
    const laravel = new Laravel('[x]()');
    const { port } = await start(laravel);
    const deny = async (name: string, token: string, origin: string | null = ORIGIN): Promise<string> => {
      const c = new Client(port, name, token, origin);

      return until(() => c.denied[0], 3000);
    };

    expect(await deny('note.1', mint(), 'https://piju.app')).toBe('origin');
    expect(await deny('note.1', mint().replace(/(.)$/, (c) => (c === 'A' ? 'B' : 'A')))).toBe('forbidden');
    expect(await deny('note.2', mint())).toBe('forbidden');
    expect(await deny('note.1', mint({ s: 2 }))).toBe('schema');
    expect(await deny('note.1', mint())).toBe('unsayable');
    expect(laravel.stores).toEqual([]);

    laravel.column = 'x'.repeat(300_000);
    expect(await deny('note.1', mint())).toBe('too_large');
  });

  it('a trailing slash on a configured origin still matches', async () => {
    const { port } = await start(new Laravel('alpha'), { origins: new Set([ORIGIN + '/']) });

    await new Client(port, 'note.1', mint()).synced();
  });

  it('the room limit counts characters, at the boundary', async () => {
    const at = new Laravel('é'.repeat(10)); // 20 bytes, 10 characters
    const { port } = await start(at, { maxBytes: 10 });

    await new Client(port, 'note.1', mint()).synced();

    const over = new Laravel('é'.repeat(11));
    const second = await start(over, { maxBytes: 10 });

    const c = new Client(second.port, 'note.1', mint());

    expect(await until(() => c.denied[0], 3000)).toBe('too_large');
  });

  it('a store that takes the room past the limit closes it too_large', async () => {
    const laravel = new Laravel('é'.repeat(9));
    const { port } = await start(laravel, { maxBytes: 10 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.type('éé');
    expect(await until(() => a.closes[0])).toBe('too_large');
  });

  it('a seed that finds a stored state is refused: the room does not open, and nothing retries it', async () => {
    const laravel = new Laravel('alpha');

    laravel.refuseSeed = true;
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    expect(await until(() => a.denied[0], 3000)).toBe('unavailable');
    expect(laravel.stores.length).toBe(1);
  });

  it('the per-user cap holds against handshakes in flight at once', async () => {
    const { port } = await start(new Laravel('alpha'), { maxConnectionsPerUser: 3 });
    const ten = Array.from({ length: 10 }, () => new Client(port, 'note.1', mint()));

    await sleep(1500);
    expect(ten.filter((c) => c.provider.isSynced).length).toBe(3);
    expect(ten.filter((c) => c.denied[0] === 'connections').length).toBe(7);
  });

  it('refuses the connection over the per-user cap', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const twenty = Array.from({ length: 20 }, () => new Client(port, 'note.1', mint()));

    await Promise.all(twenty.map((c) => c.synced()));
    const late = new Client(port, 'note.1', mint());

    expect(await until(() => late.denied[0])).toBe('connections');
    await new Client(port, 'note.1', mint({ u: 2 })).synced();
  });
});

describe('typing and storing', () => {
  it('stores what was typed, and the first store says so once', async () => {
    const laravel = new Laravel('# Rota\n\nalpha');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());
    const b = new Client(port, 'note.1', mint({ u: 2 }));

    await Promise.all([a.synced(), b.synced()]);
    a.type(' beta');
    await until(() => laravel.column === '# Rota\n\nalpha beta');
    b.type(' gamma');
    await until(() => laravel.column === '# Rota\n\nalpha beta gamma');

    expect(laravel.writes.map((s) => [s.first, s.actors[0]])).toEqual([[true, 1], [false, 2]]);
    // The row's own stamp rides along, so a desktop writes its local row on the server's clock (P5 review 9).
    expect(b.stateless).toContainEqual({ t: 'stored', sha: sha1('# Rota\n\nalpha beta'), markdown: '# Rota\n\nalpha beta', updated_at: '2026-10-05T10:00:01+00:00' });
  });

  // Phone plan §12 item 8: a clean close means Node applied every update sent before it, also when the tail and
  // the close frame arrive in one read. (P0's losses were the spike's proxy writing the close frame ahead of them.)
  it('a clean close right after a burst: every update before the close frame is applied and stored', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());
    const watcher = new Client(port, 'note.1', mint({ u: 2 }));

    await Promise.all([a.synced(), watcher.synced()]);
    const ws = (a.provider.configuration.websocketProvider as any).webSocket;
    const said = 'alpha' + Array.from({ length: 20 }, (_, i) => ` w${i}`).join('');

    ws._socket.cork(); // twenty updates and the close frame leave in one TCP write
    for (let i = 0; i < 20; i++) {
      a.type(` w${i}`);
    }

    ws.close(1000);
    ws._socket.uncork();
    a.provider.destroy(); // no reconnect: its sync would hand Node a lost tail again and hide the loss

    await until(() => watcher.text() === said, 2000).catch(() => undefined);
    expect(watcher.text()).toBe(said);
    await until(() => laravel.column === said);
  });

  it('names everyone who typed since the last store, oldest first, and starts over after it', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, { debounceMs: 300, maxDebounceMs: 600 });
    const a = new Client(port, 'note.1', mint());
    const b = new Client(port, 'note.1', mint({ u: 2 }));

    await Promise.all([a.synced(), b.synced()]);
    a.type(' one');
    b.type(' two');
    a.type(' three');
    await until(() => laravel.writes.length === 1);
    expect([...laravel.writes[0].typists].sort()).toEqual([1, 2]);
    b.type(' four');
    await until(() => laravel.writes.length === 2);
    expect(laravel.writes[1].typists).toEqual([2]);
  });

  it('retries a store answered 500 until it lands, and SIGTERM waits for it', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, { debounceMs: 10_000, maxDebounceMs: 20_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.fail = [500, 502, 503];
    a.type(' typed');
    await sleep(50);
    await servers.shift()!.destroy(); // closes the room: the pending store runs now, through three failures

    expect(laravel.column).toBe('alpha typed');
    expect(laravel.writes.length).toBe(4);
  });

  it('keeps descriptions to 10 s idle and 60 s max (scaled down)', async () => {
    const laravel = new Laravel('one');
    const { port } = await start(laravel, { debounceMs: 50, maxDebounceMs: 300, descIdleMs: 300, descMaxMs: 900 });
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    const t0 = Date.now();

    for (let i = 0; i < 12; i++) {
      a.type(String(i % 10));
      await sleep(100);
    }

    const during = laravel.writes.map(() => Date.now() - t0);

    expect(during.length).toBeLessThanOrEqual(1); // one at the 900 ms max, never one per keystroke
    await until(() => laravel.column === 'one012345678901', 2000);
    expect(laravel.writes.length).toBe(during.length + 1);
  });
});

describe('outside writes', () => {
  it('folds a moved column into the doc and keeps the typing nobody stored yet', async () => {
    const laravel = new Laravel('alpha\n\nbeta');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.type(' typed');
    await sleep(50);
    laravel.column = 'alpha agent\n\nbeta'; // MCP update_note, on its base
    await until(() => a.text() === 'alpha agent\n\nbeta typed');
    a.provider.destroy();
    await until(() => laravel.column === 'alpha agent\n\nbeta typed');
    expect(laravel.copies).toEqual([]);
  });

  it('a 409 on store folds and stores again in the same cycle', async () => {
    const laravel = new Laravel('alpha\n\nbeta');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.column = 'alpha agent\n\nbeta';
    a.type(' typed');
    await until(() => laravel.column === 'alpha agent\n\nbeta typed');
    expect(laravel.writes.map((s) => s.base_sha)).toEqual([sha1('alpha\n\nbeta'), sha1('alpha agent\n\nbeta')]);
  });

  it('keeps a column it cannot place as a copy (notes)', async () => {
    const laravel = new Laravel('the quick brown fox jumps over the lazy dog');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    const t = (a.doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(0) as Y.XmlText;

    a.doc.transact(() => {
      t.delete(0, t.length);
      t.insert(0, 'nothing of the sort remains here at all');
    });
    await sleep(50);
    laravel.column = 'the quick brown cat jumps over the lazy dog';
    await until(() => laravel.heads > 2);
    a.provider.destroy();
    await until(() => laravel.copies.length === 1);

    expect(laravel.copies).toEqual(['the quick brown cat jumps over the lazy dog']);
    expect(laravel.column).toBe('nothing of the sort remains here at all');
  });

  it('keeps a column it cannot place for a task too, and says so once (D13)', async () => {
    const laravel = new Laravel('the quick brown fox jumps over the lazy dog');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    const t = (a.doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(0) as Y.XmlText;

    a.doc.transact(() => {
      t.delete(0, t.length);
      t.insert(0, 'nothing of the sort remains here at all');
    });
    await sleep(50);
    laravel.column = 'the quick brown cat jumps over the lazy dog';
    await until(() => laravel.heads > 2);
    a.provider.destroy();
    await until(() => laravel.copies.length === 1);
    await sleep(300);

    expect(laravel.copies).toEqual(['the quick brown cat jumps over the lazy dog']);
    expect(laravel.writes.filter((s) => s.fork_column)).toHaveLength(1);
    expect(laravel.column).toBe('nothing of the sort remains here at all');
  });

  // 2026-10-20, note 27: a phone wrote an unsayable column (one link twice, back to back) into a room
  // nobody was typing in; the fold was refused, and the room's close stored its OLD text over the
  // phone's, the phone's kept only as "(… version)".
  const twice = '[x.test](https://x.test)[x.test](https://x.test)';

  it('a room with nothing typed takes an outside write it cannot say: no revert, no copy', async () => {
    const laravel = new Laravel('alpha\n\nbeta');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.column = `alpha phone\n\n${twice}\n\nbeta`;
    await until(() => a.text().startsWith('alpha phone'));
    a.provider.destroy();
    await sleep(300);

    expect(laravel.column).toBe(`alpha phone\n\n${twice}\n\nbeta`);
    expect(laravel.copies).toEqual([]);
    expect(laravel.writes).toEqual([]);
  });

  it('a column already unsayable elsewhere still folds an outside edit around the typing', async () => {
    const laravel = new Laravel('alpha\n\nbeta');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.column = `alpha\n\n${twice}\n\nbeta`;
    await until(() => a.doc.getXmlFragment(FRAGMENT).length === 3);
    a.type(' typed');
    await sleep(50);
    laravel.column = `alpha agent\n\n${twice}\n\nbeta`; // the link stays doubled: not this writer's doing
    await until(() => a.text().startsWith('alpha agent') && a.text().endsWith('beta typed'));
    a.provider.destroy();
    await until(() => laravel.column.endsWith('beta typed'));

    expect(laravel.column.startsWith('alpha agent')).toBe(true);
    expect(laravel.copies).toEqual([]);
  });

  it('six outside writes in a row do not wedge the room: every 409 folds, SIGTERM completes, nothing typed is lost', async () => {
    const laravel = new Laravel('alpha');
    let moves = 0;
    const inner = laravel.internal;

    laravel.internal = async (verb, p) => {
      if (verb === 'store' && !p.seed && moves > 0) {
        laravel.column += ' w' + --moves; // an agent writing between every store attempt
      }

      return inner(verb, p);
    };
    const { port, server } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    moves = 6;
    a.type(' typed');
    await sleep(100);
    const t0 = Date.now();

    await server.destroy(); // hung before: the room's store never got past a stale base_sha
    servers.splice(0);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(laravel.column).toBe('alpha w5 w4 w3 w2 w1 w0 typed');
  }, 15_000);

  it('closes the room when the doc is binned', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.fail = [410];
    a.type(' x');
    expect(await until(() => a.closes[0])).toBe('gone');
  });
});

describe('the switch and the clock', () => {
  it('drains on off: stores, broadcasts the column with its sha, then closes with off', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, { pollMs: 100, debounceMs: 5000, maxDebounceMs: 10_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.type(' typed');
    await sleep(50);
    laravel.off = true;

    expect(await until(() => a.closes[0])).toBe('off');
    expect(laravel.column).toBe('alpha typed');
    expect(a.stateless.at(-1)).toEqual({ t: 'off', sha: sha1('alpha typed'), markdown: 'alpha typed' });
    const late = new Client(port, 'note.1', mint());

    expect(await until(() => late.denied[0])).toBe('off');
  });

  it('asks for a fresh ticket before expiry, and closes a connection that never gets one', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    let asked = 0;
    const a = new Client(port, 'note.1', async () => {
      asked++;

      if (asked > 1) {
        throw new Error('no ticket for you'); // the refresh is refused
      }

      return mint({ e: Math.floor(Date.now() / 1000) + 2 });
    });

    await a.synced();
    expect(await until(() => a.closes[0], 4000)).toBe('expired');
    expect(asked).toBeGreaterThanOrEqual(2);
  });
});

describe('awareness', () => {
  it('empties a viewer\'s, stamps an editor\'s user id, and drops one over 1 kB', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const editor = new Client(port, 'note.1', mint({ u: 5 }));
    const viewer = new Client(port, 'note.1', mint({ u: 6, r: 'ro' }));
    const watcher = new Client(port, 'note.1', mint({ u: 7 }));

    await Promise.all([editor.synced(), viewer.synced(), watcher.synced()]);
    const seen = (c: Client): Array<Record<string, any>> => [...watcher.provider.awareness!.getStates().entries()]
      .filter(([id]) => id === c.doc.clientID).map(([, s]) => s);

    viewer.provider.setAwarenessField('user', { id: 999, name: 'viewer' });
    editor.provider.setAwarenessField('user', { id: 999, name: 'not me' });
    await until(() => seen(editor)[0]?.user);
    expect(seen(editor)[0].user).toEqual({ id: 5, name: 'not me' });

    editor.provider.setAwarenessField('blob', 'x'.repeat(2048));
    await sleep(300);
    expect(seen(editor)[0].blob).toBeUndefined();
    expect(seen(viewer)).toEqual([]);
  });

  it('drops a viewer\'s edits and keeps the viewer connected', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const viewer = new Client(port, 'note.1', mint({ r: 'ro' }));

    await viewer.synced();
    viewer.type(' vandal');
    await sleep(300);
    expect(laravel.writes).toEqual([]);
    expect(viewer.closes).toEqual([]);
  });
});

describe('erasure', () => {
  it('a word typed, stored, then deleted is gone from the state the server stores', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.type(' zanzibarword');
    await until(() => laravel.column === 'alpha zanzibarword');
    expect(Buffer.from(laravel.state!, 'base64').toString('latin1')).toContain('zanzibarword');

    const t = (a.doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(0) as Y.XmlText;

    t.delete(5, ' zanzibarword'.length);
    await until(() => laravel.column === 'alpha');
    a.provider.destroy();
    await sleep(200);

    expect(Buffer.from(laravel.state!, 'base64').toString('latin1')).not.toContain('zanzibar');
  });
});

describe('description cadence at the production ratio (2 s / 10 s debounce, 10 s idle, 60 s max, keys every 0.4 s; /40)', () => {
  it('stores at the max while someone types continuously, not every idle period; a pause stores', async () => {
    const laravel = new Laravel('one');
    const { port } = await start(laravel, { debounceMs: 50, maxDebounceMs: 250, descIdleMs: 250, descMaxMs: 1500 }); // production ratio: max debounce = idle
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    const t0 = Date.now();
    const at: number[] = [];
    const seen = (): void => { while (at.length < laravel.writes.length) at.push(Date.now() - t0); };

    while (Date.now() - t0 < 3000) {
      a.type('x');
      await sleep(10);
      seen();
    }

    expect(at.length).toBeLessThanOrEqual(3); // ~1500 and ~3000, never one per 250 ms idle period
    const during = laravel.writes.length;

    a.type('y');
    await sleep(600); // > idle
    expect(laravel.writes.length).toBe(during + 1);
  });
});

describe('flush (D-A): Laravel, about to end or copy a live doc, stores what the room holds', () => {
  const INTERNAL = 'internal-secret';
  const ask = async (port: number, body: Record<string, unknown>, headers: Record<string, string> = { 'X-Collab-Secret': INTERNAL }, host = '127.0.0.1'): Promise<[number, Record<string, any>]> => {
    const r = await fetch(`http://${host}:${port}/collab/flush`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

    return [r.status, await r.json()];
  };
  // Descriptions idle for a minute: only the flush can store in these tests.
  const quiet = { internalSecret: INTERNAL, descIdleMs: 60_000, descMaxMs: 120_000 };

  it('answers the room for Laravel to store in-process, calls Laravel for nothing, and takes the answer as its own store', async () => {
    const laravel = new Laravel('Stored line.');
    const { port } = await start(laravel, quiet);
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    a.type(' Typed just before the menu.');
    await until(() => a.text().endsWith('menu.') && laravel.stores.length === 1); // the seed only
    await sleep(100); // the update reaches the room
    const [status, room] = await ask(port, { doc: 'task', id: 1 });

    expect(status).toBe(200);
    expect(room).toMatchObject({ markdown: 'Stored line. Typed just before the menu.', base_sha: sha1('Stored line.'), actors: [1], typists: [1], first: true, fork_column: false, schema: expect.any(Number), epoch: expect.any(Number) });
    expect(laravel.stores.length).toBe(1); // Node never called back: a single-threaded PHP worker is the one asking

    // What CollabDocs::flush() does next: store it in-process, then report the answer.
    const { epoch, ...payload } = room;
    const answer = await laravel.internal('store', { doc: 'task', id: 1, seed: false, ...payload });

    expect(answer.status).toBe(200);
    expect(laravel.column).toBe(a.text()); // the stored content is the room's
    expect(await ask(port, { doc: 'task', id: 1, epoch, typists: room.typists, markdown: room.markdown, stored: answer.body })).toEqual([200, {}]);
    await until(() => a.stateless.some((m) => m.t === 'stored' && m.markdown === 'Stored line. Typed just before the menu.'));

    // The room learned the new sha: nothing left to store, and the next one is no pointless conflict.
    expect(await ask(port, { doc: 'task', id: 1 })).toEqual([200, {}]);
    a.type(' More.');
    await sleep(100);
    expect((await ask(port, { doc: 'task', id: 1 }))[1]).toMatchObject({ base_sha: sha1('Stored line. Typed just before the menu.'), first: false, typists: [1] });
  });

  it('a report that raced a store of the room\'s own is dropped', async () => {
    const laravel = new Laravel('one');
    const { port, rooms } = await start(laravel, quiet);
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    a.type(' two');
    await sleep(100);
    const [, room] = await ask(port, { doc: 'task', id: 1 });

    rooms.get('task.1')!.epoch++; // a store or fold of the room's own landed in between
    expect(await ask(port, { doc: 'task', id: 1, epoch: room.epoch, typists: [1], markdown: room.markdown, stored: { id: 7, sha: sha1('x'), markdown: 'x', echo: false } })).toEqual([200, {}]);
    expect(rooms.get('task.1')!.baseSha).toBe(sha1('one'));
  });

  // P8 review B3: Node's own store is in flight when Laravel's flush stores in-process first; its 409 carries the flush's text.
  it('a 409 carrying what the flush offered adopts it, and folds nothing a second time', async () => {
    const laravel = new Laravel('one\n\ntwo');
    const inner = laravel.internal;
    let gate: Promise<void> | null = null;
    let release = (): void => undefined;
    let held = 0;

    laravel.internal = async (verb, p) => {
      if (verb === 'store' && !p.seed && gate) {
        held++;
        await gate;
      }

      return inner(verb, p);
    };
    const { port } = await start(laravel, { internalSecret: INTERNAL });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    gate = new Promise((r) => (release = r));
    a.type(' A', 0);
    await until(() => held === 1); // Node's own store of `one A` waits at Laravel
    a.type(' B', 0);
    await sleep(150);
    const [, room] = await ask(port, { doc: 'note', id: 1 });
    const { epoch, ...payload } = room;
    const answer = await inner('store', { doc: 'note', id: 1, seed: false, ...payload }); // the in-process store lands first

    expect(answer.body.markdown).toBe('one A B\n\ntwo');
    a.type(' C', 0); // a copy flush freezes nobody
    await sleep(150);
    release();
    gate = null;
    await until(() => laravel.column === 'one A B C\n\ntwo');
    await ask(port, { doc: 'note', id: 1, epoch, typists: room.typists, markdown: room.markdown, stored: answer.body }); // dropped: the epoch moved
    await sleep(300);

    expect([a.text(), laravel.column]).toEqual(['one A B C\n\ntwo', 'one A B C\n\ntwo']);
  });

  // P8 review S1: an ending flush freezes; only Laravel's close, after its action committed, ends the room.
  it('an ending flush freezes the room and leaves it open; the close after the commit ends it', async () => {
    const laravel = new Laravel('Stored line.');
    const { port, rooms } = await start(laravel, quiet);
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    a.type(' Typed.');
    await sleep(100);
    const [, room] = await ask(port, { doc: 'task', id: 1, end: true });
    const { epoch, ...payload } = room;
    const answer = await laravel.internal('store', { doc: 'task', id: 1, seed: false, ...payload });

    expect(await ask(port, { doc: 'task', id: 1, end: true, epoch, typists: room.typists, markdown: room.markdown, stored: answer.body })).toEqual([200, {}]);
    expect(await ask(port, { doc: 'task', id: 1, end: true })).toEqual([200, {}]); // nothing left, and still no close
    await sleep(100);
    expect([a.stateless.filter((m) => m.t === 'freeze').length, a.closes, rooms.get('task.1')?.closing]).toEqual([2, [], null]);

    expect(await ask(port, { doc: 'task', id: 1, close: true })).toEqual([200, {}]);
    expect(await until(() => a.closes[0])).toBe('gone');
  });

  it('two freezes at once share one wait: the second does not sit out the timeout', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, { ...quiet, freezeMs: 3000 });
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    a.provider.on('stateless', ({ payload }: { payload: string }) => {
      if (JSON.parse(payload).t === 'freeze') {
        setTimeout(() => a.provider.sendStateless(JSON.stringify({ t: 'frozen' })), 50);
      }
    });
    const t0 = Date.now();

    await Promise.all([ask(port, { doc: 'task', id: 1, end: true }), ask(port, { doc: 'task', id: 1, end: true })]);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('an unknown room, a clean room and a closing one answer nothing to store', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, quiet);

    expect(await ask(port, { doc: 'task', id: 9 })).toEqual([200, {}]);
    expect(await ask(port, { doc: 'nope', id: 1 })).toEqual([200, {}]);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    expect(await ask(port, { doc: 'note', id: 1 })).toEqual([200, {}]);
    expect(laravel.writes.length).toBe(0);
  });

  it('is shut without the internal secret, to a forwarded request, and off loopback', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel, { ...quiet, address: '0.0.0.0' });
    const a = new Client(port, 'task.1', mint({ d: 'task.1' }));

    await a.synced();
    a.type(' beta');
    await sleep(100);

    expect((await ask(port, { doc: 'task', id: 1 }, {}))[0]).toBe(403);
    expect((await ask(port, { doc: 'task', id: 1 }, { 'X-Collab-Secret': 'wrong-secret!!!' }))[0]).toBe(403);
    expect((await ask(port, { doc: 'task', id: 1 }, { 'X-Collab-Secret': INTERNAL, 'X-Forwarded-For': '127.0.0.1' }))[0]).toBe(403);
    expect((await ask(port, { doc: 'task', id: 1 }, { 'X-Collab-Secret': INTERNAL, Forwarded: 'for=127.0.0.1' }))[0]).toBe(403);
    const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;

    if (lan) {
      expect((await ask(port, { doc: 'task', id: 1 }, { 'X-Collab-Secret': INTERNAL }, lan))[0]).toBe(403);
    }

    expect((await ask(port, { doc: 'task', id: 1 }))[1].markdown).toBe('alpha beta'); // the same request, as Laravel sends it
    const shut = await start(new Laravel('alpha'), { internalSecret: undefined });

    expect((await ask(shut.port, { doc: 'task', id: 1 }, { 'X-Collab-Secret': '' }))[0]).toBe(403);
  });
});

describe('a room is bounded, and one that cannot store lets go (security audit 2026-11)', () => {
  it('refuses the update that would take the room past its byte ceiling, whatever root type it is written to', async () => {
    const laravel = new Laravel('alpha');
    const { port, server } = await start(laravel, { maxStateBytes: 20_000 });
    const a = new Client(port, 'note.1', mint());
    const b = new Client(port, 'note.1', mint({ u: 2 }));

    await Promise.all([a.synced(), b.synced()]);
    a.doc.getText('junk').insert(0, 'x'.repeat(100_000)); // no store ever measures this root type
    expect(await until(() => a.closes[0])).toBe('too_large');
    expect(server.hocuspocus.documents.get('note.1')!.getText('junk').length).toBe(0);

    // Nobody else is put out, and the room still stores.
    b.type(' beta');
    await until(() => laravel.column === 'alpha beta');
    expect(b.closes).toEqual([]);
  });

  it('a stored state already over the ceiling opens no room', async () => {
    const laravel = new Laravel('alpha');
    const first = await start(laravel);
    const a = new Client(first.port, 'note.1', mint());

    await a.synced();
    a.type(' typed');
    await until(() => laravel.column === 'alpha typed');
    a.provider.destroy();

    const second = await start(laravel, { maxStateBytes: 10 });
    const c = new Client(second.port, 'note.1', mint());

    expect(await until(() => c.denied[0], 3000)).toBe('too_large');
  });

  it('a doc the bridge cannot read closes the room, which unloads and stops polling', async () => {
    const laravel = new Laravel('alpha');
    const { port, rooms, server } = await start(laravel, { pollMs: 50 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    // y-prosemirror recurses into children: nested this deep, materialise overflows the stack.
    a.doc.transact(() => {
      let p = a.doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;

      for (let i = 0; i < 20_000; i++) {
        const c = new Y.XmlElement('paragraph');

        p.insert(0, [c]);
        p = c;
      }
    });

    expect(await until(() => a.closes[0])).toBe('forbidden');
    await until(() => !rooms.has('note.1') && !server.hocuspocus.documents.has('note.1'));

    const heads = laravel.heads;

    await sleep(200);
    expect(laravel.heads).toBe(heads);
    expect(laravel.column).toBe('alpha');
    expect(await Promise.race([servers.shift()!.destroy().then(() => 'done'), sleep(2000).then(() => 'hung')])).toBe('done');
  });

  it('a store Laravel refuses for good closes the room at once: 413 too_large, any other 4xx forbidden', async () => {
    for (const [status, reason] of [[413, 'too_large'], [422, 'forbidden']] as const) {
      const laravel = new Laravel('alpha');
      const { port, rooms } = await start(laravel);
      const a = new Client(port, 'note.1', mint());

      await a.synced();
      laravel.fail = [status];
      a.type(' typed');
      expect(await until(() => a.closes[0])).toBe(reason);
      await until(() => !rooms.has('note.1'));
      expect(laravel.writes.length).toBe(1);
    }
  });

  // Review round 2 (blocker): the give-up counted failures from the FIRST one, so an outage somebody typed
  // through had already used it up when they left, and the next failure dropped their words.
  it('a store failing while an editor types is still waited for after they leave, and lands when Laravel is back', async () => {
    const laravel = new Laravel('alpha');
    const { port, rooms } = await start(laravel, { backoff: () => 5, giveUpMs: 60_000 });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.fail = Array(100_000).fill(503);
    a.type(' typed');
    await until(() => laravel.writes.length > 30); // far past any count of tries
    a.provider.destroy();
    const asked = laravel.writes.length;

    await until(() => laravel.writes.length > asked + 30); // nobody is left, and Laravel is still down
    expect(rooms.has('note.1')).toBe(true);

    laravel.fail = [];
    await until(() => laravel.column === 'alpha typed');
    await until(() => !rooms.has('note.1'));
  });

  it('an unstorable room nobody is in gives up after its wait, which anybody connecting starts afresh', async () => {
    const laravel = new Laravel('alpha');
    const logs: string[] = [];
    const { port, rooms, server } = await start(laravel, { backoff: () => 5, giveUpMs: 400, log: (type) => logs.push(type) });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.fail = Array(100_000).fill(500);
    a.type(' typed');
    await until(() => laravel.writes.length > 5);
    a.provider.destroy();
    await sleep(250);

    // Back inside the wait: the room is theirs again, however long it had been failing.
    const b = new Client(port, 'note.1', mint());

    await b.synced();
    expect(b.text()).toBe('alpha typed');
    await sleep(500);
    expect([rooms.has('note.1'), b.closes, logs.includes('store_given_up')]).toEqual([true, [], false]);

    b.provider.destroy();
    const left = Date.now();

    await until(() => !rooms.has('note.1') && !server.hocuspocus.documents.has('note.1'));
    expect(Date.now() - left).toBeGreaterThanOrEqual(350);
    expect(logs).toContain('store_given_up');

    const asked = laravel.writes.length;

    await sleep(100);
    expect(laravel.writes.length).toBe(asked);
  });

  // ws closes a frame over `maxPayload` 1009, which a client reads as the network: at 1 MiB one honest paste
  // reconnected and resent for ever.
  it('a frame as large as the room could take is delivered; one too large for the room is refused too_large, not 1009', async () => {
    const laravel = new Laravel('alpha');
    const { port, server } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.doc.getText('paste').insert(0, 'x'.repeat(1_500_000));
    await until(() => server.hocuspocus.documents.get('note.1')!.getText('paste').length === 1_500_000);
    expect(a.closes).toEqual([]);

    const small = await start(new Laravel('alpha'), { maxStateBytes: 20_000 });
    const b = new Client(small.port, 'note.1', mint());

    await b.synced();
    b.doc.getText('paste').insert(0, 'x'.repeat(60_000)); // three times the room, inside one frame's limit
    expect(await until(() => b.closes[0])).toBe('too_large');
  });

  // Weighing a room encodes its whole state. Near the ceiling every message asked for one, and an update the doc
  // already has (Yjs drops it) never moves the weight: a full encode per message, for as long as somebody sends.
  it('a room near its ceiling is not weighed again per message: between two weighings the count refuses', async () => {
    const laravel = new Laravel('alpha');
    const logs: string[] = [];
    const max = 40_000;
    const { port, rooms, server } = await start(laravel, { maxStateBytes: max, log: (type) => logs.push(type) });
    const a = new Client(port, 'note.1', mint({ u: 2 }));
    const b = new Client(port, 'note.1', mint());

    await Promise.all([a.synced(), b.synced()]);
    const room = rooms.get('note.1')!;
    let known = new Uint8Array();

    a.doc.once('update', (u: Uint8Array) => (known = u)); // 600 x's, which the doc holds from here on
    a.doc.getText('junk').insert(0, 'x'.repeat(600));
    await until(() => server.hocuspocus.documents.get('note.1')!.getText('junk').length === 600);
    a.doc.getText('junk').insert(0, 'y'.repeat(max - 1000 - room.bytes - 600)); // the room now sits about 1,600 under
    await until(() => max - room.bytes < 1700);

    for (let i = 0; i < 50; i++) {
      a.doc.emit('update', [known, 'again', a.doc, null] as any); // the provider sends it as a fresh update
    }

    expect(await until(() => a.closes[0])).toBe('too_large');
    expect(logs.filter((t) => t === 'room_weighed').length).toBeLessThanOrEqual(1);
    expect(room.bytes).toBeLessThanOrEqual(max);

    // Nobody else is put out: the room still takes a keystroke and stores it.
    b.type(' beta');
    await until(() => laravel.column === 'alpha beta');
    expect(b.closes).toEqual([]);
  });

  it('the rooms one user grew are bounded together, and so is the process: only the sender is refused', async () => {
    const laravel = new Laravel('alpha');
    const { port, rooms } = await start(laravel, { maxStateBytes: 20_000, maxUserStateBytes: 30_000, maxTotalStateBytes: 45_000 });
    const fill = (c: Client, n: number): void => c.doc.getText('junk').insert(0, 'x'.repeat(n)); // no store reads this root
    const one = new Client(port, 'note.1', mint());

    await one.synced();
    fill(one, 18_000);
    await until(() => rooms.get('note.1')!.bytes > 18_000);

    // The same account in a second room: each is under its own ceiling, the two together are not.
    const two = new Client(port, 'note.2', mint({ d: 'note.2' }));
    const other = new Client(port, 'note.2', mint({ d: 'note.2', u: 2 }));

    await Promise.all([two.synced(), other.synced()]);
    fill(two, 15_000);
    expect(await until(() => two.closes[0])).toBe('too_large');
    expect(rooms.get('note.2')!.bytes).toBeLessThan(2000);

    // Somebody else in that room is not answerable for the first user's rooms...
    fill(other, 15_000);
    await until(() => rooms.get('note.2')!.bytes > 15_000);
    expect([one.closes, other.closes]).toEqual([[], []]);

    // ...until the process itself is full: a third account, well under every limit of its own.
    const third = new Client(port, 'note.3', mint({ d: 'note.3', u: 3 }));

    await third.synced();
    fill(third, 15_000);
    expect(await until(() => third.closes[0])).toBe('too_large');
    expect([one.closes, other.closes, rooms.has('note.1'), rooms.has('note.2')]).toEqual([[], [], true, true]);
  });

  // A ticket lives five minutes; a role can end in one. Its words would be refused by the store (403), which
  // closes the room for everyone, as often as the ticket reconnects.
  it('an rw ticket whose user may no longer edit joins read-only, and one who cannot see the doc is refused', async () => {
    const laravel = new Laravel('alpha');
    const { port, rooms } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.demoted.add(2);
    laravel.blind.add(3);
    const removed = new Client(port, 'note.1', mint({ u: 2 })); // minted `rw` before the role ended

    await removed.synced();
    removed.type(' forged');
    a.type(' honest');
    await until(() => laravel.column === 'alpha honest');
    await sleep(150);
    expect([a.text(), laravel.column, a.closes, rooms.get('note.1')?.closing]).toEqual(['alpha honest', 'alpha honest', [], null]);
    expect(laravel.writes.every((w) => !w.typists.includes(2) && !w.actors.includes(2))).toBe(true);

    // A reconnect storm asks Laravel once.
    for (let i = 0; i < 3; i++) {
      await new Client(port, 'note.1', mint({ u: 2 })).synced();
    }

    expect(laravel.rights.filter((u) => u === 2).length).toBe(1);

    const stranger = new Client(port, 'note.1', mint({ u: 3 }));

    expect(await until(() => stranger.denied[0], 3000)).toBe('forbidden');
  });

  it('a ticket replayed as a token refresh does not hand an editor role back', async () => {
    const laravel = new Laravel('alpha');
    const { port } = await start(laravel);
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    laravel.demoted.add(2);
    const removed = new Client(port, 'note.1', mint({ u: 2 }));

    await removed.synced();
    removed.provider.sendToken();
    await sleep(150);
    removed.type(' forged');
    await sleep(200);
    expect([a.text(), laravel.writes.length, removed.closes]).toEqual(['alpha', 0, []]);
  });

  it('a typist who typed again while their store was in flight is named by the next one too', async () => {
    const laravel = new Laravel('alpha');
    let asked = 0;
    const { port } = await start(laravel, {
      internal: async (verb, p) => {
        if (verb === 'store' && !p.seed) {
          asked++;
          await sleep(150);
        }

        return laravel.internal(verb, p);
      },
    });
    const a = new Client(port, 'note.1', mint());

    await a.synced();
    a.type(' one');
    await until(() => asked === 1);
    a.type(' two');
    await until(() => laravel.writes.length === 2);
    expect(laravel.writes[1].typists).toEqual([1]);
    expect(laravel.column).toBe('alpha one two');
  });
});
