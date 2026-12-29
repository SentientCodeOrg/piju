/**
 * The collaboration server: Hocuspocus beside Laravel (plan
 * dev-docs/2026-10-05-collaborative-editing-build-plan.md §4.5, §5.2–5.4, §6). Spike S3's
 * `server.js`, on the editor's own ProseMirror document.
 *
 * ⚠️ NODE NEVER TOUCHES POSTGRES. It loads, stores and polls through Laravel's internal
 * endpoints ({@link Internal}); tickets are verified locally with the shared HMAC key.
 *
 * Rooms are `note.{id}` (a note body) and `task.{id}` (a task description). What a client
 * hears besides Yjs (stateless messages, JSON):
 *   - `{t: 'lineage', id}` on connect: the `collab_docs` row id (null before the first store);
 *   - `{t: 'stored', sha, markdown}` after each store that changed the column;
 *   - `{t: 'off', sha, markdown}` right before the room closes with `off` (the drain, §6);
 *   - `{t: 'freeze'}` before a drain or an ending flush: an editor stops typing and answers `{t: 'frozen'}` ({@link freeze}).
 * Laravel, about to end or copy a live doc, asks `POST /collab/flush` first ({@link flushRequest}, D-A), and
 * closes the rooms of the docs it ended once its transaction committed (`{doc, id, close: true}`).
 * A refusal at connect is a permission-denied with a reason (`origin`, `forbidden`,
 * `schema`, `connections`, `gone`, `too_large`, `off`, `unsayable`, `unavailable`); a room
 * closed later sends each connection a close carrying a {@link CloseReason}.
 *
 * ⚠️ THE REASON STRING IS THE WHOLE CONTRACT. Hocuspocus 4 closes a document, not the
 * socket: the provider's `onClose` reads `{code: 1000, reason}` whatever code was given.
 */
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { Server, type Document } from '@hocuspocus/server';
import * as Y from 'yjs';

import { PROSE_SCHEMA } from '../../resources/js/web/proseEditor/schema';
import type { Answer, Internal } from './laravel';
import { adopt, fold, materialise, respell, sayableEdit, seed } from './prose';
import { verifyTicket } from './ticket';

export type CloseReason = 'expired' | 'forbidden' | 'gone' | 'too_large' | 'off';

export interface Options {
  port?: number;
  address?: string;
  ticketSecret: string;
  /** Laravel's `X-Collab-Secret`, which `/collab/flush` asks of Laravel in turn. Unset: the door is shut. */
  internalSecret?: string;
  origins: Set<string>;
  internal: Internal;
  pollMs?: number;
  /** Notes: the Hocuspocus debounce. */
  debounceMs?: number;
  maxDebounceMs?: number;
  /** Descriptions: Node's own cadence, idle AND max (§5.4). */
  descIdleMs?: number;
  descMaxMs?: number;
  maxBytes?: number;
  /** The most a room's Y state may weigh, in bytes: checked as updates arrive, at load and at store. */
  maxStateBytes?: number;
  /** The most the rooms one user grew may weigh together (default: four rooms' worth), and every room together (sixteen). */
  maxUserStateBytes?: number;
  maxTotalStateBytes?: number;
  maxConnectionsPerUser?: number;
  /** How long a room NOBODY is connected to keeps retrying a store Laravel fails to answer, before its words are let go. */
  giveUpMs?: number;
  /** How long a drain or an ending flush waits for the editors' `frozen` (inside Laravel's 2 s flush timeout). */
  freezeMs?: number;
  /** Wait before the n-th retry of a failed store (0-based). */
  backoff?: (attempt: number) => number;
  log?: (type: string, data?: Record<string, unknown>) => void;
}

interface Room {
  kind: 'note' | 'task';
  id: number;
  /** The column as Laravel last answered it, and its sha. */
  column: string;
  baseSha: string;
  /** B's spelling of `column`: a doc that materialises to this has nothing to store. */
  last: string;
  rowId: number | null;
  /** Recent typists, newest first: the store's writer candidates. */
  actors: number[];
  /**
   * Who typed since the last store, oldest first, each with {@link Room.edits} at their latest keystroke: each
   * gets a description entry (D12), and Laravel refuses a store naming one who may no longer edit.
   */
  typists: Map<number, number>;
  /** Counts the connections' changes, so a store drops only the typists who typed nothing while it was in flight. */
  edits: number;
  /** `edits` when the last flush read the doc. */
  offeredAt: number;
  /** The Y state's weight, in bytes: exact when last weighed (load, each store, {@link Room.weighedAt}), every update since added on top. */
  bytes: number;
  /** The bytes added on top since the state was last weighed, and when that was. */
  loose: number;
  weighedAt: number;
  /** Who sent this room an update since it loaded: its weight counts against each of them. */
  grew: Set<number>;
  /** Since when a failing store has found nobody connected: only that long is waited before giving up. */
  emptySince: number | null;
  /** Bumped by every store and fold, so a poll answer that raced one is dropped. */
  epoch: number;
  /** No body-changing store yet: the next one keeps a version (D9). */
  first: boolean;
  /** A fold could not be placed: the next note store keeps the column as a copy. */
  forkColumn: boolean;
  dirtySince: number | null;
  closing: CloseReason | null;
  polling: boolean;
  /** A freeze in progress: told of each editor that answered `frozen` or went. */
  frozen?: (connection: unknown) => void;
  /** That freeze, which a second one (a drain and an ending flush) waits on too. */
  freezing?: Promise<void>;
  /** What the last flush answered (P8 review B3): Laravel stores it in-process, maybe before Node's own store's 409. */
  offered?: string;
  poll?: NodeJS.Timeout;
  deferred?: NodeJS.Timeout;
}

/** A refusal Hocuspocus turns into a permission-denied message carrying `reason`. */
const refuse = (reason: string): never => {
  throw { reason }; // eslint-disable-line no-throw-literal
};

const ROOM = /^(note|task)\.([1-9]\d{0,17})$/;

/** A client's answer to `{t: 'freeze'}` (`proseEditor/collab.ts`). */
const FROZEN = JSON.stringify({ t: 'frozen' });

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded'];

/** An exact weighing costs an encode of the whole state: at most one per room in this long, or per sixteenth of the ceiling received. */
const REWEIGH_MS = 5000;

/** How long Laravel's word on whether somebody may still edit a doc is kept ({@link createCollab} `mayEdit`). */
const RIGHTS_MS = 10_000;

export function createCollab(o: Options): { server: Server; rooms: Map<string, Room> } {
  const log = o.log ?? ((type, data = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), type, ...data })));
  // The room limit, in CHARACTERS (code points, as PHP's mb_strlen): the classic body cap.
  const maxBytes = o.maxBytes ?? 100_000;
  const chars = (s: string): number => [...s].length;
  // The room's weight in memory, whatever root type holds it: 40 bytes a character of the cap, far over what a
  // note's history needs (plan §5.3 estimates 250 kB a store) and far under what a store may post to PHP.
  const maxState = o.maxStateBytes ?? 4 * 1024 * 1024;
  // In memory a Y state is many times its encoded size, and one account opens twenty rooms: the rooms one user
  // grew are bounded together, and so is the process.
  const maxUser = o.maxUserStateBytes ?? 4 * maxState;
  const maxTotal = o.maxTotalStateBytes ?? 16 * maxState;
  // ⚠️ AN HOUR, NOT MINUTES: once nobody is connected these words are in no browser either, so giving up is the
  // only way they are lost for good. A deploy or a database restart is minutes; an hour covers an outage somebody
  // has to be woken for, and costs one bounded room and one request a minute.
  const giveUpMs = o.giveUpMs ?? 3_600_000;
  const norm = (s: string): string => s.replace(/\/+$/, '');
  const origins = new Set([...o.origins].map(norm));
  const backoff = o.backoff ?? ((n: number) => Math.min(1000 * 2 ** n, 60_000));
  const rooms = new Map<string, Room>();
  const perUser = new Map<number, number>();
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  const docOf = (name: string): Document | undefined => server.hocuspocus.documents.get(name);

  /** The state was encoded: its weight is exact again. */
  const weighed = (room: Room, bytes: number): void => void Object.assign(room, { bytes, loose: 0, weighedAt: Date.now() });

  /** What every room weighs, or the rooms `user` grew. `ponytail:` a walk of the rooms per update; running sums past a few thousand rooms. */
  const weight = (user?: number): number => {
    let sum = 0;

    for (const room of rooms.values()) {
      sum += user === undefined || room.grew.has(user) ? room.bytes : 0;
    }

    return sum;
  };

  /**
   * A ticket lives five minutes and a role can end in one: may this user STILL edit the doc? Laravel answers as
   * that user (`head`), and the answer is kept {@link RIGHTS_MS} so a reconnect storm asks once. `ro`: sees it, may
   * not edit. A Laravel that does not say (an older one) leaves the ticket's word.
   */
  const asked = new Map<string, Promise<'rw' | 'ro' | 'forbidden' | 'gone' | 'unavailable'>>();

  function mayEdit(user: number, name: string): Promise<'rw' | 'ro' | 'forbidden' | 'gone' | 'unavailable'> {
    const key = `${user}:${name}`;
    let answer = asked.get(key);

    if (!answer) {
      const [, kind, id] = ROOM.exec(name) as RegExpExecArray;

      answer = o.internal('head', { doc: kind, id: Number(id), actor: user, known_sha: rooms.get(name)?.baseSha ?? null, rights: true })
        .catch((): Answer => ({ status: 0, body: {} }))
        .then((r) => (r.status === 200 ? (r.body.can_edit === false ? 'ro' : 'rw') : r.status === 410 ? 'gone' : r.status === 0 || r.status >= 500 ? 'unavailable' : 'forbidden'));
      asked.set(key, answer);
      // "Laravel did not answer" is nobody's rights: asked again by the next connection.
      void answer.then((a) => setTimeout(() => asked.delete(key), a === 'unavailable' ? 0 : RIGHTS_MS).unref());
    }

    return answer;
  }

  function closeRoom(name: string, reason: CloseReason): void {
    const room = rooms.get(name);

    if (room) {
      room.closing = reason;
      clearInterval(room.poll);
      clearTimeout(room.deferred);
    }

    log('room_closed', { name, reason });
    const doc = docOf(name);

    doc?.getConnections().forEach((c) => c.close({ code: 4000, reason }));
    // ⚠️ CLOSED UNDER THE SAVE MUTEX (a store, a drain), Hocuspocus refuses the unload its last connection asks
    // for and nothing asks again: the doc, the room and its poll then outlive everybody. Ask once it is free.
    void doc?.saveMutex.waitForUnlock().then(() => server.hocuspocus.unloadDocument(doc));
  }

  /**
   * The room learns the column moved: fold it into the doc, or take it whole, or mark the copy (notes).
   * `before`: the column this write replaced, against which {@link sayableEdit} judges it.
   */
  function learn(doc: Document, room: Room, column: string, sha: string, before = room.column): void {
    const target = respell(column);

    // P8 review B3: the flush's own text, stored in-process while a store of the room's own was in flight. Folding
    // `last → offered` into a doc that already says it (and more) would type the typist's words a second time.
    if (target === room.offered) {
      Object.assign(room, { column, baseSha: sha, last: target, epoch: room.epoch + 1, first: false, offered: undefined });

      return;
    }

    // A write the doc cannot say (raw HTML an outside writer put there) is not folded either:
    // writing B's spelling back would delete what it cannot say.
    if (!sayableEdit(before, column, target) || !fold(doc, room.last, target)) {
      if (materialise(doc) === room.last) {
        // ⚠️ NOTHING TYPED SINCE THE LAST STORE OR FOLD: the column wins as it stands. Keeping the room's
        // text made its next store put the OLDER body back, the newer one only a copy (note 27, 2026-10-20).
        // Nothing is stored now, so the column keeps what B cannot say until somebody types here.
        log('fold_adopted', { kind: room.kind, id: room.id });
        adopt(doc, target);
      } else {
        log('fold_failed', { kind: room.kind, id: room.id });
        // The room's text stays; Laravel keeps the column at the next store (D13): a note copy, or a
        // comment on the task.
        room.forkColumn = true;
      }
    }

    Object.assign(room, { column, baseSha: sha, last: target, epoch: room.epoch + 1 });
  }

  /**
   * §6 (P8): before the doc is read for the last time, every editor stops typing and says so. A
   * client's `frozen` rides its socket behind its last update, so once each editor answered (or
   * went, or `freezeMs` passed) the doc holds every keystroke they made: the store that follows
   * says them all, and the close forks nobody.
   */
  function freeze(doc: Document, room: Room): Promise<void> {
    const waiting = new Set<unknown>(doc.getConnections().filter((c) => !c.readOnly));

    room.freezing ??= new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        room.frozen = undefined;
        resolve();
      };
      const timer = setTimeout(done, o.freezeMs ?? 1000);

      room.frozen = (c) => waiting.delete(c) && waiting.size === 0 && done();
      doc.broadcastStateless(JSON.stringify({ t: 'freeze' }));

      if (waiting.size === 0) {
        done();
      }
    }).finally(() => {
      room.freezing = undefined;
    });

    return room.freezing;
  }

  /** A store landed (Node's own, or Laravel's in-process one after a flush): the room follows the column. */
  function stored(doc: Document, name: string, room: Room, body: Record<string, any>, sent: number[], markdown: string | null, at: number): void {
    Object.assign(room, { column: body.markdown, baseSha: body.sha, rowId: body.id, epoch: room.epoch + 1, forkColumn: false, dirtySince: null, offered: undefined, emptySince: null });
    // Whoever typed after the doc was read (`at`) has words this store did not carry: the next one names them.
    sent.forEach((u) => (room.typists.get(u) ?? Infinity) <= at && room.typists.delete(u));

    if (markdown !== null) {
      room.last = markdown;
    }

    if (!body.echo) {
      room.first = false;
      // `updated_at`: the row's own stamp, so a desktop writes its local row with the server's clock, not its own.
      doc.broadcastStateless(JSON.stringify({ t: 'stored', sha: body.sha, markdown: body.markdown, updated_at: body.updated_at ?? null }));
    }

    if (markdown !== null && chars(markdown) > maxBytes) {
      closeRoom(name, 'too_large'); // stored once, past the cap: no room for it (§5.3)
    }
  }

  /**
   * D-A: Laravel, about to end or copy a live doc (bin, convert, merge, duplicate…), asks for
   * what the room holds that the column does not. `{doc, id}` answers what a store would send
   * (`{}` when there is no room or nothing to store); Laravel stores it IN-PROCESS through
   * `CollabDocs::store()` and reports the answer with `{doc, id, epoch, typists, markdown, stored}`,
   * which the room takes as its own store unless one of its own landed in between.
   * With `end` (a bin, a conversion, a merge: the doc may end) the editors are frozen first, so nothing is
   * typed after this read (P8). The room closes `gone` only on `{doc, id, close: true}`, which Laravel sends
   * for the docs its action really ended, after it committed (P8 review S1): a sub-task promoted out of the
   * bin, or an action refused after its flush, keeps its room, and its editors thaw (`THAW_WAIT`).
   *
   * ⚠️ NEVER CALLS LARAVEL, AND NEVER WAITS ON THE SAVE MUTEX: the request that asks is holding
   * a PHP worker, and on a single-threaded dev server a call back would queue behind it.
   * ⚠️ LOOPBACK, NO FORWARDED HEADER, THE INTERNAL SECRET: Traefik routes `/collab/` here too.
   */
  async function flushRequest(request: IncomingMessage): Promise<[number, Record<string, unknown>]> {
    const secret = Buffer.from(o.internalSecret ?? '');
    const given = Buffer.from(String(request.headers['x-collab-secret'] ?? ''));

    if (request.method !== 'POST' || FORWARDED.some((h) => h in request.headers) || !LOOPBACK.has(request.socket.remoteAddress ?? '')
      || secret.length === 0 || given.length !== secret.length || !timingSafeEqual(given, secret)) {
      return [403, {}];
    }

    let p: Record<string, any>;

    try {
      let text = '';

      for await (const chunk of request) {
        text += chunk;
      }

      p = JSON.parse(text);
    } catch {
      return [400, {}];
    }

    const name = `${p.doc}.${p.id}`;
    const room = rooms.get(name);
    const doc = docOf(name);

    if (!ROOM.test(name) || !room || !doc || room.closing) {
      return [200, {}];
    }

    if (p.close) {
      closeRoom(name, 'gone');

      return [200, {}];
    }

    if (p.stored) {
      // Ending, the room takes the answer whatever raced it: the editors are frozen, so it is their last word
      // (a store of the room's own in between folded to nothing and told them nothing).
      if (room.epoch === p.epoch || p.end) {
        stored(doc, name, room, p.stored, p.typists ?? [], p.markdown, room.offeredAt);
      }

      return [200, {}];
    }

    if (p.end) {
      await freeze(doc, room);
    }

    let markdown: string;

    try {
      markdown = materialise(doc);
    } catch (e) {
      // A doc the bridge cannot read ({@link store}): nothing to offer, and no room for it.
      log('store_impossible', { name, error: String(e) });
      closeRoom(name, 'forbidden');

      return [200, {}];
    }

    if (markdown === room.last && !room.forkColumn) {
      return [200, {}];
    }

    room.offered = markdown;
    room.offeredAt = room.edits;

    return [200, {
      epoch: room.epoch, actors: room.actors, typists: [...room.typists.keys()], schema: PROSE_SCHEMA, markdown,
      state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'), base_sha: room.baseSha, first: room.first, fork_column: room.forkColumn,
    }];
  }

  /**
   * §5.3: compare-and-set; fold on 409; close on a refusal no retry can heal (410, 413, any other 4xx, a doc
   * the bridge cannot read); retry anything else with backoff until it lands (the room close and SIGTERM wait
   * for it), or until nobody has been connected for `giveUpMs`. Callers hold the doc's save mutex.
   * Answers the last status.
   *
   * ⚠️ NEVER THROWS, AND ALWAYS ENDS. Hocuspocus keeps a document whose store hook threw, or whose save mutex
   * stays locked, loaded for good, with its room and its 5 s poll (security audit 2026-11).
   */
  async function store(doc: Document, name: string, { seed: seeding = false, retry = true } = {}): Promise<number> {
    const room = rooms.get(name);

    try {
      for (let attempt = 0, conflicts = 0; room && !room.closing;) {
        // y-prosemirror recurses into children: a doc nested a few thousand deep overflows the stack here.
        const markdown = seeding ? null : materialise(doc);

        if (markdown !== null && markdown === room.last && !room.forkColumn) {
          room.dirtySince = null;
          room.typists.clear();

          return 200; // B's respelling of an untouched column is never an edit
        }

        const state = Y.encodeStateAsUpdate(doc);

        weighed(room, state.byteLength);

        // Server-side folds are not weighed as they land: a state they took past the ceiling is not posted.
        if (state.byteLength > maxState) {
          closeRoom(name, 'too_large');

          return 413;
        }

        const sent = [...room.typists.keys()];
        const at = room.edits;
        const r = await o.internal('store', {
          doc: room.kind, id: room.id, schema: PROSE_SCHEMA, actors: room.actors, typists: sent,
          state: Buffer.from(state).toString('base64'), base_sha: room.baseSha,
          seed: seeding, first: !seeding && room.first, fork_column: room.forkColumn,
          ...(markdown === null ? {} : { markdown }),
        }).catch((e: unknown): Answer => ({ status: 0, body: { error: String(e) } }));

        if (r.status === 200) {
          stored(doc, name, room, r.body, sent, markdown, at);

          return 200;
        }

        if (r.status === 409 && seeding) {
          return 409; // a state is already stored: another lineage, never ours to replace
        }

        // ALWAYS fold a 409, so base_sha follows the column; only the back-off waits for the fifth.
        if (r.status === 409) {
          learn(doc, room, r.body.markdown, r.body.sha);

          if (++conflicts < 5) {
            continue;
          }
        }

        // 403: nobody in the room may write any more, or a typist of these words may not (CollabDocs::store).
        if (r.status === 410 || r.status === 413 || r.status === 403 || r.status === 404) {
          closeRoom(name, r.status === 410 ? 'gone' : r.status === 413 ? 'too_large' : 'forbidden');

          return r.status;
        }

        log('store_failed', { name, status: r.status, attempt });

        if (!retry) {
          return r.status;
        }

        // ⚠️ THE CLOCK STARTS WHEN THE ROOM IS EMPTY, NOT AT THE FIRST FAILURE, and anybody connecting stops it
        // (`connected`). Counted from the first failure, six minutes of a Laravel outage somebody typed through
        // were already "given up" the moment they left, and their words went with the room.
        room.emptySince = doc.getConnectionsCount() > 0 ? null : room.emptySince ?? Date.now();

        // Laravel will answer a 4xx the same way every time (a timeout and a throttle aside).
        const transient = r.status === 0 || r.status >= 500 || r.status === 409 || r.status === 408 || r.status === 429;

        if (!transient || (room.emptySince !== null && Date.now() - room.emptySince >= giveUpMs)) {
          log('store_given_up', { name, status: r.status, attempt });
          closeRoom(name, 'forbidden');

          return r.status;
        }

        await sleep(backoff(attempt++));
      }
    } catch (e) {
      log('store_impossible', { name, error: String(e) });
      closeRoom(name, 'forbidden');
    }

    return 0;
  }

  /** §6: freeze, store (the column then holds every keystroke), say so, close with `off`. */
  async function drain(doc: Document, name: string, room: Room): Promise<void> {
    await freeze(doc, room);
    await store(doc, name);
    doc.broadcastStateless(JSON.stringify({ t: 'off', sha: room.baseSha, markdown: room.column }));
    closeRoom(name, 'off');
  }

  /** §5.4 head poll: sha only; a moved column folds, a binned doc closes, `off` drains. */
  async function poll(name: string): Promise<void> {
    const room = rooms.get(name);
    const doc = docOf(name);

    if (!room || !doc || room.polling || room.closing) {
      return;
    }

    room.polling = true;

    try {
      const epoch = room.epoch;
      const r = await o.internal('head', { doc: room.kind, id: room.id, actor: room.actors[0], known_sha: room.baseSha });

      if (r.status === 410) {
        return closeRoom(name, 'gone');
      }

      if (r.status === 404 && room.actors.length > 1) {
        room.actors.push(room.actors.shift() as number); // that typist lost sight of it: ask as another next time

        return;
      }

      if (r.status !== 200) {
        return;
      }

      await doc.saveMutex.runExclusive(async () => {
        if (room.closing) {
          return;
        }

        if (r.body.off) {
          return drain(doc, name, room);
        }

        if (room.epoch === epoch && !r.body.unchanged && r.body.sha !== room.baseSha) {
          learn(doc, room, r.body.markdown, r.body.sha);
        }
      });
    } catch (e) {
      log('poll_failed', { name, error: String(e) });
    } finally {
      room.polling = false;
    }
  }

  /** The ticket clock: a refresh asked at 60 % of its life, the connection closed at expiry. */
  function arm(connection: any, exp: number): void {
    clearTimeout(connection.collabExpiry);
    clearTimeout(connection.collabRefresh);
    const left = exp * 1000 - Date.now();

    connection.collabExpiry = setTimeout(() => connection.close({ code: 4000, reason: 'expired' }), Math.max(left, 0));
    connection.collabRefresh = setTimeout(() => connection.requestToken(), Math.max(left * 0.6, 0));
  }

  const server = new Server({
    port: o.port ?? 13720,
    address: o.address ?? '127.0.0.1',
    quiet: true,
    stopOnSignals: false,
    debounce: o.debounceMs ?? 2000,
    maxDebounce: o.maxDebounceMs ?? 10_000,
    // ⚠️ ONE FRAME MAY CARRY ANYTHING THE ROOM COULD TAKE, AND AS MUCH AGAIN. `ws` closes a larger one 1009, which
    // told a client nothing: at 1 MiB one honest paste (a long log, an inline image) reconnected, resent and died for
    // ever. An update too big for the room now reaches `beforeSync` and is refused `too_large` there, which every
    // client understands; past twice the ceiling it is 1009 still, which `proseEditor/collab.ts` reads the same way.
    websocketOptions: { maxPayload: 2 * maxState + 64 * 1024 },

    async onRequest({ request, response }) {
      if (request.url === '/collab/flush') {
        const [status, body] = await flushRequest(request);

        response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify(body));
        throw undefined; // eslint-disable-line no-throw-literal
      }

      // Otherwise nothing but a liveness probe over plain HTTP; Hocuspocus' welcome page is not served.
      const ok = request.url === '/collab/health';

      response.writeHead(ok ? 200 : 404, { 'Content-Type': 'text/plain' });
      response.end(ok ? 'ok' : '');
      throw undefined; // eslint-disable-line no-throw-literal
    },

    // A browser always sends Origin on a WebSocket; a page on another origin cannot pass. No
    // Origin at all is a non-browser client, which cannot be forged cross-site and still needs a ticket.
    async onConnect({ requestHeaders }) {
      const origin = requestHeaders.get('origin');

      if (origin !== null && !origins.has(norm(origin))) {
        log('origin_refused', { origin });
        refuse('origin');
      }
    },

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const c = verifyTicket(token, o.ticketSecret);

      if (!c || c.d !== documentName || !ROOM.test(documentName)) {
        refuse('forbidden');
      }

      if (c!.s !== PROSE_SCHEMA) {
        refuse('schema');
      }

      const closing = rooms.get(documentName)?.closing;

      if (closing) {
        refuse(closing);
      }

      if ((perUser.get(c!.u) ?? 0) >= (o.maxConnectionsPerUser ?? 20)) {
        refuse('connections');
      }

      connectionConfig.readOnly = c!.r === 'ro';

      // Reserved NOW, in the same tick as the check: handshakes in flight cannot all pass it.
      // `connected` takes the reservation over; one that never gets there (a refused load) lapses.
      const user = c!.u;
      let held = true;
      const release = (): void => {
        if (held) {
          held = false;
          perUser.set(user, (perUser.get(user) ?? 1) - 1);
        }
      };
      const lapse = setTimeout(release, 30_000);

      lapse.unref();
      perUser.set(user, (perUser.get(user) ?? 0) + 1);

      // ⚠️ AN `rw` TICKET IS FIVE MINUTES OLD AT WORST: somebody removed since would type words no store may sign,
      // and the 403 closes the room for everyone, as often as they reconnect. Laravel is asked before they are let in.
      if (c!.r === 'rw') {
        const may = await mayEdit(user, documentName);

        if (may !== 'rw' && may !== 'ro') {
          clearTimeout(lapse);
          release();
          refuse(may);
        }

        connectionConfig.readOnly = may === 'ro';
      }

      return { user, exp: c!.e, release, lapse };
    },

    async connected({ connection, context, documentName }) {
      clearTimeout(context.lapse);
      const closing = rooms.get(documentName)?.closing;

      // The room closed between this handshake's ticket check and now: a connection left in it would type
      // into a doc nothing stores, and keep it loaded.
      if (closing) {
        context.release();

        return connection.close({ code: 4000, reason: closing });
      }

      const room = rooms.get(documentName);

      if (room) {
        room.emptySince = null; // somebody is here again: a failing store is waited for afresh
      }

      connection.onClose(() => {
        rooms.get(documentName)?.frozen?.(connection);
        context.release();
        clearTimeout((connection as any).collabExpiry);
        clearTimeout((connection as any).collabRefresh);
      });
      arm(connection, context.exp);
      connection.sendStateless(JSON.stringify({ t: 'lineage', id: rooms.get(documentName)?.rowId ?? null }));
    },

    async onTokenSync({ token, connection, context, documentName }) {
      const c = verifyTicket(token, o.ticketSecret);

      if (!c || c.u !== context.user || c.d !== documentName || c.s !== PROSE_SCHEMA) {
        throw new Error('forbidden'); // Hocuspocus closes the connection
      }

      // The same question as at the door: a ticket replayed here must not hand back what the door took away.
      const may = c.r === 'ro' ? 'ro' : await mayEdit(c.u, documentName);

      if (may === 'forbidden' || may === 'gone') {
        throw new Error('forbidden');
      }

      // Laravel not answering changes nobody's role.
      connection.readOnly = may === 'unavailable' ? connection.readOnly : may === 'ro';
      arm(connection, c.e);
    },

    async onStateless({ connection, documentName, payload }) {
      if (payload === FROZEN) {
        rooms.get(documentName)?.frozen?.(connection);
      }
    },

    // The room's weight is bounded HERE, as updates arrive and before they apply (security audit 2026-11): the
    // character cap is read only at load and after a store, and never sees another root type, structs pending
    // on a missing one, or a doc whose store keeps failing. The count runs high (every update's own framing, an
    // update the doc already had), so it is put right against the doc before anybody is refused.
    // ⚠️ BUT NOT ON EVERY MESSAGE: weighing encodes the whole state. A room held just under its ceiling and sent
    // the same update again and again (Yjs drops it, the weight never moves) cost a full encode per message, on
    // every socket, for every workspace in the process. Between two weighings the count alone refuses.
    // Only the sender is closed: the doc never took the update, and the room still stores.
    async beforeSync({ connection, document, documentName, type, payload }) {
      const room = rooms.get(documentName);

      // 0 is sync step 1 (a state vector, applied to nothing); a viewer's updates are dropped by Hocuspocus.
      if (!room || type === 0 || connection.readOnly) {
        return;
      }

      const size = payload.byteLength;
      const user = connection.context.user as number;
      // A client with nothing to say still answers step 2, in two bytes: that grows no room.
      const grows = size > 2;

      // The sender alone answers for the rooms they grew and for the process: nobody else's room is closed.
      const over = (): string | null => (room.bytes + size > maxState ? 'room'
        : grows && weight(user) + (room.grew.has(user) ? 0 : room.bytes) + size > maxUser ? 'user'
          : grows && weight() + size > maxTotal ? 'process' : null);
      let limit = over();

      if (limit && room.loose > 0 && size <= maxState && (room.loose >= maxState / 16 || Date.now() - room.weighedAt >= REWEIGH_MS)) {
        weighed(room, Y.encodeStateAsUpdate(document).byteLength);
        log('room_weighed', { name: documentName, bytes: room.bytes });
        limit = over();
      }

      if (limit) {
        log('update_refused', { name: documentName, user, bytes: size, limit });
        throw { code: 4000, reason: 'too_large' }; // eslint-disable-line no-throw-literal
      }

      room.bytes += size;
      room.loose += size;

      if (grows) {
        room.grew.add(user);
      }
    },

    // ⚠️ NOT `throw` for a viewer: an exception here closes the whole connection, and a
    // provider sends its awareness on connect (S3 correction 2). Emptying `states` drops it.
    // An editor's states carry its ticket's user id, whatever it claimed, and none over 1 kB.
    async beforeHandleAwareness({ connection, states }) {
      if (!connection) {
        return;
      }

      if (connection.readOnly) {
        states.clear();

        return;
      }

      for (const [id, state] of states) {
        if (state === null || JSON.stringify(state).length > 1024) {
          states.delete(id);
        } else {
          state.user = { ...(state.user ?? {}), id: connection.context.user };
        }
      }
    },

    // §5.4: seed exactly once, only here, only from the column — and persist it before any
    // client can sync (S3 correction 1: else a crash seeds again and doubles the doc).
    async onLoadDocument({ document, documentName, context }) {
      const [, kind, id] = ROOM.exec(documentName) as RegExpExecArray;
      const r = await o.internal('load', { doc: kind, id: Number(id), actor: context.user, schema: PROSE_SCHEMA })
        .catch((): Answer => ({ status: 0, body: {} }));

      if (r.status !== 200) {
        log('load_refused', { name: documentName, status: r.status });
        refuse(r.status === 0 || r.status >= 500 ? 'unavailable' : r.body.reason ?? 'forbidden');
      }

      const b = r.body;

      if (chars(b.markdown) > maxBytes) {
        refuse('too_large');
      }

      const room: Room = {
        kind: kind as Room['kind'], id: Number(id), column: b.markdown, baseSha: b.sha, last: '', rowId: b.id,
        actors: [context.user], typists: new Map(), edits: 0, offeredAt: 0, bytes: 0, loose: 0, weighedAt: 0, grew: new Set(), emptySince: null, epoch: 0, first: true, forkColumn: false, dirtySince: null, closing: null, polling: false,
      };

      if (b.state) {
        Y.applyUpdate(document, Buffer.from(b.state, 'base64'));

        weighed(room, Y.encodeStateAsUpdate(document).byteLength);

        if (room.bytes > maxState) {
          refuse('too_large');
        }

        room.last = materialise(document);
        rooms.set(documentName, room);

        if (b.state_sha !== b.sha) {
          learn(document, room, b.markdown, b.sha, room.last); // the column moved while the room was closed
        }

        return;
      }

      if (!seed(document, b.markdown)) {
        log('unsayable', { name: documentName });
        refuse('unsayable');
      }

      room.last = materialise(document);
      rooms.set(documentName, room);

      if (await store(document, documentName, { seed: true, retry: false }) !== 200) {
        rooms.delete(documentName);
        refuse(room.closing ?? 'unavailable');
      }
    },

    async afterLoadDocument({ documentName }) {
      const room = rooms.get(documentName);

      if (room) {
        room.poll = setInterval(() => void poll(documentName), o.pollMs ?? 5000);
      }
    },

    async onChange({ documentName, context, transactionOrigin, update }) {
      const room = rooms.get(documentName);

      if (!room) {
        return;
      }

      room.dirtySince ??= Date.now();

      // A fold or an adoption of the column passes no `beforeSync`: weighed here, until the next store weighs exactly.
      if ((transactionOrigin as any)?.source !== 'connection') {
        room.bytes += update.byteLength;
        room.loose += update.byteLength;
      }

      if ((transactionOrigin as any)?.source === 'connection' && context?.user) {
        room.actors = [context.user, ...room.actors.filter((a) => a !== context.user)].slice(0, 8);
        room.typists.delete(context.user);
        room.typists.set(context.user, ++room.edits);

        if (room.typists.size > 50) {
          room.typists.delete(room.typists.keys().next().value as number);
        }
      }
    },

    async onStoreDocument({ document, documentName }) {
      const room = rooms.get(documentName);

      if (!room) {
        return;
      }

      // Descriptions: 10 s idle AND 60 s max; the Hocuspocus debounce only asks.
      if (room.kind === 'task' && document.getConnectionsCount() > 0) {
        // Asked again when the timer fires: a change since re-arms it (idle) until the max binds.
        const due = (): number => Math.min((o.descIdleMs ?? 10_000) - (Date.now() - document.lastChangeTime), (o.descMaxMs ?? 60_000) - (Date.now() - (room.dirtySince ?? Date.now())));
        const arm = (): void => {
          const wait = due();

          if (wait > 0) {
            room.deferred = setTimeout(arm, wait);
          } else {
            room.deferred = undefined;
            void document.saveMutex.runExclusive(() => store(document, documentName));
          }
        };
        const wait = due();

        if (wait > 0) {
          clearTimeout(room.deferred);
          room.deferred = setTimeout(arm, wait);

          return;
        }
      }

      clearTimeout(room.deferred);
      await store(document, documentName);
    },

    // The last word before a room leaves memory (last client gone, or SIGTERM): whatever a
    // deferred description store still holds. A no-op when nothing changed.
    async beforeUnloadDocument({ document, documentName }) {
      const room = rooms.get(documentName);

      if (room && !room.closing) {
        clearTimeout(room.deferred);
        await document.saveMutex.runExclusive(() => store(document, documentName));
      }
    },

    async afterUnloadDocument({ documentName }) {
      const room = rooms.get(documentName);

      clearInterval(room?.poll);
      clearTimeout(room?.deferred);
      rooms.delete(documentName);
    },
  });

  return { server, rooms };
}
