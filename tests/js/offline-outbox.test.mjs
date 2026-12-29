import test from 'node:test';
import assert from 'node:assert';
import { requireBrowserScript } from './helpers/commonjs.mjs';

const outbox = requireBrowserScript('resources/js/offline-outbox.js');
const port = requireBrowserScript('resources/js/offline-store.js');

const {
    ruleFor, pathOf, classify, backoffFor, isDue,
    safeHeaders, refuseBody, makeStore, create, MAX_TRIES,
} = outbox;

// --- what counts as an endpoint ---

test('a path is read out of a relative, absolute or query-bearing URL alike', () => {
    assert.strictEqual(pathOf('/items/9/complete'), '/items/9/complete');
    assert.strictEqual(pathOf('https://app.example.org/items/9/complete'), '/items/9/complete');
    assert.strictEqual(pathOf('/items/9/complete?from=board'), '/items/9/complete');
    assert.strictEqual(pathOf('/items/9/complete#x'), '/items/9/complete');
    assert.strictEqual(pathOf('https://app.example.org'), '/', 'a host with no path');
    assert.strictEqual(pathOf(''), '');
});

test('a rule matches on method and path, and the query string is not part of it', () => {
    const rules = [{ method: 'POST', pattern: /^\/items\/\d+\/complete$/, label: 'complete' }];

    assert.strictEqual(ruleFor(rules, 'POST', '/items/9/complete').label, 'complete');
    assert.strictEqual(ruleFor(rules, 'post', '/items/9/complete?from=board').label, 'complete');
    assert.strictEqual(ruleFor(rules, 'GET', '/items/9/complete'), null, 'the verb counts');
    assert.strictEqual(ruleFor(rules, 'POST', '/items/9/delete'), null);
});

test('a global pattern matches the same URL twice', () => {
    // lastIndex survives a /g regexp between calls: without the reset the same
    // URL matches on one call and misses on the next.
    const rules = [{ method: 'POST', pattern: /\/complete$/g }];

    assert.ok(ruleFor(rules, 'POST', '/items/9/complete'));
    assert.ok(ruleFor(rules, 'POST', '/items/9/complete'), 'and again');
});

// --- what a replay's answer means ---

test('a 2xx is done, a 4xx the server decided is dropped', () => {
    ['done', 'done'].forEach((_, i) => assert.strictEqual(classify([200, 204][i]), 'done'));
    [400, 403, 404, 409, 422].forEach((s) => assert.strictEqual(classify(s), 'drop', String(s)));
});

test('401 and 419 park rather than retry — no backoff mends a lapsed session', () => {
    assert.strictEqual(classify(401), 'auth');
    assert.strictEqual(classify(419), 'auth');
    assert.strictEqual(classify(403), 'drop', 'authorisation is not authentication');
});

test('the three 4xx that are invitations to try again, and every 5xx, retry', () => {
    [408, 425, 429, 500, 502, 503].forEach((s) => assert.strictEqual(classify(s), 'retry', String(s)));
    assert.strictEqual(classify(0), 'retry', 'a replay that itself never left');
});

test('backoff doubles from a second and stops at thirty', () => {
    assert.strictEqual(backoffFor(0), 0, 'never tried — go now');
    assert.strictEqual(backoffFor(1), 1000);
    assert.strictEqual(backoffFor(2), 2000);
    assert.strictEqual(backoffFor(6), 30000);
    assert.strictEqual(backoffFor(99), 30000);
});

test('an entry with no floor is due, one with a future floor is not', () => {
    assert.strictEqual(isDue({ nextAt: 0 }, 1000), true);
    assert.strictEqual(isDue({ nextAt: 999 }, 1000), true);
    assert.strictEqual(isDue({ nextAt: 1001 }, 1000), false);
});

// --- what is safe to hold ---

test('the CSRF token and the socket id are never stored', () => {
    // The token is attached fresh by csrf-setup.js on the way out; the copy
    // taken at enqueue time is the one guaranteed to be stale. X-Socket-ID
    // names a connection that will not exist, and excluding it would make the
    // reader's own screen miss the update.
    const kept = safeHeaders({
        'Content-Type': 'application/json',
        'X-CSRF-TOKEN': 'secret',
        'x-socket-id': '123.456',
        Cookie: 'session=abc',
    });

    assert.deepStrictEqual(kept, { 'Content-Type': 'application/json' });
});

test('headers survive in all three shapes fetch accepts', () => {
    const fromArray = safeHeaders([['Accept', 'application/json'], ['X-CSRF-TOKEN', 'secret']]);
    assert.deepStrictEqual(fromArray, { Accept: 'application/json' });

    const headersLike = {
        forEach(fn) { fn('application/json', 'Accept'); fn('secret', 'X-CSRF-TOKEN'); },
        get() { return null; },
    };
    assert.deepStrictEqual(safeHeaders(headersLike), { Accept: 'application/json' });
});

test('a body that is not a string is refused outright', () => {
    // FormData, Blob and ReadableStream cannot be serialised, and a stream has
    // already been consumed by the failed attempt.
    assert.strictEqual(refuseBody('{}'), '');
    assert.strictEqual(refuseBody(undefined), '');
    assert.strictEqual(refuseBody(null), '');
    assert.strictEqual(refuseBody({ a: 1 }), 'not-a-string');
    assert.strictEqual(refuseBody('x'.repeat(300 * 1024)), 'too-large');
});

test('the size cap counts bytes, not UTF-16 code units', () => {
    // web/liveSave.ts documents the same mistake: accented prose passes a
    // character check and fails the byte one.
    const accented = 'é'.repeat(200 * 1024); // 200k units, 400k bytes
    assert.strictEqual(refuseBody(accented), 'too-large');
});

// --- the store ---

function fakeStorage(initial) {
    const map = new Map(Object.entries(initial || {}));

    return {
        map,
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

/**
 * A port whose every operation takes a turn of the event loop to answer.
 *
 * ⚠️ THE POINT IS THAT get()-THEN-set() CAN ACTUALLY BE INTERLEAVED HERE, which
 * on memory() and on a synchronous fake Storage it cannot: both do their whole
 * read-modify-write inside one turn, so a queue rebuilt out of two operations
 * looks correct against them and is not correct in a browser. update() stays
 * indivisible, which is exactly what the port promises and what the outbox
 * leans on.
 *
 * @returns {object} a port
 */
function slowPort() {
    const inner = port.memory();
    const later = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    return {
        name: 'slow',
        atomic: false,
        durable: false,
        available: () => later().then(() => true),
        get: (key) => later().then(() => inner.get(key)),
        set: (key, value) => later().then(() => inner.set(key, value)),
        remove: (key) => later().then(() => inner.remove(key)),
        update: (key, mutate) => later().then(() => inner.update(key, mutate)),
    };
}

test('the queue runs over a port as readily as over a Storage', async () => {
    const store = makeStore(port.memory(), null, '11');

    assert.strictEqual(store.key, 'sentient.outbox.v1.11');
    assert.strictEqual(await store.add({ id: 'a' }), true);
    assert.deepStrictEqual((await store.all()).map((e) => e.id), ['a']);
});

test('a Storage handed to makeStore is wrapped as the port s localStorage floor', () => {
    // Nothing else it could be — and it must report `atomic: false`, because a
    // test that proved an atomic guarantee against a fake Storage would have
    // proved it against the one floor that never ships.
    assert.deepStrictEqual(makeStore(fakeStorage()).floor(), { name: 'local', atomic: false, durable: true });
    assert.deepStrictEqual(makeStore(port.memory()).floor(), { name: 'memory', atomic: false, durable: false });
});

test('an empty queue is an absent key, not a stored empty array', async () => {
    // The port reads null as absence and writes it as a removal, so "[]" and
    // "never written" have to be one state rather than two that behave alike
    // until somebody counts keys.
    const storage = fakeStorage();
    const store = makeStore(storage);

    await store.add({ id: 'a' });
    assert.ok(storage.map.has('sentient.outbox.v1'));

    await store.replace([]);
    assert.strictEqual(storage.map.has('sentient.outbox.v1'), false);
});

test('an unparseable queue is treated as empty rather than throwing forever', async () => {
    const store = makeStore(fakeStorage({ 'sentient.outbox.v1': 'not json' }));

    assert.deepStrictEqual(await store.all(), []);
    assert.strictEqual(await store.add({ id: 'a' }), true, 'and the next write replaces it');
});

test('a storage that refuses to persist reports it rather than pretending', async () => {
    const storage = fakeStorage();
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    const store = makeStore(storage);

    assert.strictEqual(await store.add({ id: 'a' }), false);
});

test('a lease is held by one holder until it expires', async () => {
    let clock = 1000;
    const store = makeStore(fakeStorage(), () => clock);

    assert.strictEqual(await store.claim('tab-a'), true);
    assert.strictEqual(await store.claim('tab-b'), false, 'while tab-a holds it');
    assert.strictEqual(await store.claim('tab-a'), true, 'the holder may renew');

    clock += 31000;
    assert.strictEqual(await store.claim('tab-b'), true, 'an expired lease is free');
});

test('releasing is only ever your own lease', async () => {
    const store = makeStore(fakeStorage());

    await store.claim('tab-a');
    await store.release('tab-b');
    assert.strictEqual(await store.claim('tab-b'), false, 'tab-a still holds it');
});

// --- the outbox ---

const RULES = [{ method: 'POST', pattern: /^\/items\/\d+\/complete$/, label: 'complete' }];

function makeOutbox(responses, options) {
    const sent = [];
    let clock = (options && options.start) || 1000;
    const answers = responses.slice();
    const changes = [];

    const box = create({
        store: makeStore(fakeStorage(), () => clock),
        now: () => clock,
        holder: 'tab-a',
        onChange: (state) => changes.push(state),
        fetch: (url, init) => {
            sent.push({ url, init });
            const next = answers.shift();

            if (next === 'reject') {
                return Promise.reject(new TypeError('Failed to fetch'));
            }

            return Promise.resolve({ status: next === undefined ? 200 : next });
        },
    });

    box.allow(RULES);

    return { box, sent, changes, tick: (ms) => { clock += ms; }, at: () => clock };
}

function failure(over) {
    return Object.assign({
        method: 'POST',
        url: '/items/9/complete',
        mutating: true,
        sameOrigin: true,
        init: { method: 'POST', body: '{}', headers: { Accept: 'application/json' } },
    }, over || {});
}

test('a write on the allowlist is held, and one off it is not', async () => {
    const { box } = makeOutbox([]);

    assert.ok(await box.capture(failure()), 'complete is on the list');
    assert.strictEqual(await box.capture(failure({ url: '/items/9/position' })), null);
    assert.strictEqual(await box.pending(), 1);
});

test('a cross-origin or read request is never held', async () => {
    const { box } = makeOutbox([]);

    assert.strictEqual(await box.capture(failure({ sameOrigin: false })), null);
    assert.strictEqual(await box.capture(failure({ mutating: false })), null);
    assert.strictEqual(await box.pending(), 0);
});

test('a write whose body cannot be serialised is not held', async () => {
    // The caller must fail honestly rather than be told work is safe that is not.
    const { box } = makeOutbox([]);

    assert.strictEqual(await box.capture(failure({ init: { body: { not: 'a string' } } })), null);
    assert.strictEqual(await box.pending(), 0);
});

test('a store that cannot persist makes capture refuse, so the caller fails', async () => {
    // Answering the caller with a success we could not persist is the one
    // outcome worse than failing.
    const storage = fakeStorage();
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    const box = create({ store: makeStore(storage), fetch: () => Promise.resolve({ status: 200 }) });
    box.allow(RULES);

    assert.strictEqual(await box.capture(failure()), null);
});

test('a drain sends what is held, oldest first, and empties the queue', async () => {
    const { box, sent } = makeOutbox([200, 200]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));

    const report = await box.drain();

    assert.deepStrictEqual(sent.map((s) => s.url), ['/items/1/complete', '/items/2/complete']);
    assert.strictEqual(report.sent, 2);
    assert.strictEqual(await box.pending(), 0);
});

test('a replay carries the body and the safe headers, and no token', async () => {
    const { box, sent } = makeOutbox([200]);

    await box.capture(failure());
    await box.drain();

    assert.strictEqual(sent[0].init.method, 'POST');
    assert.strictEqual(sent[0].init.body, '{}');
    assert.strictEqual(sent[0].init.headers.Accept, 'application/json');
    assert.strictEqual(sent[0].init.headers['X-CSRF-TOKEN'], undefined, 'attached fresh by csrf-setup, never stored');
    assert.ok(sent[0].init.headers['X-Idempotency-Key'], 'and the entry names itself to the server');
    assert.strictEqual(sent[0].init.keepalive, undefined, 'a replay is not racing a navigation');
});

test('a replay that still cannot go keeps the entry and stops the drain', async () => {
    const { box, sent } = makeOutbox(['reject', 200]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));

    const report = await box.drain();

    assert.strictEqual(sent.length, 1, 'the second is not tried behind a failed first');
    assert.strictEqual(report.sent, 0);
    assert.strictEqual(await box.pending(), 2);
});

test('order is held: a write behind a retrying one does not overtake it', async () => {
    // Two writes to the same task landing out of order is a task in the state
    // of whichever lost.
    const { box, sent, tick } = makeOutbox([500, 200, 200]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));

    await box.drain();
    assert.deepStrictEqual(sent.map((s) => s.url), ['/items/1/complete']);

    tick(2000);
    await box.drain();
    assert.deepStrictEqual(
        sent.map((s) => s.url),
        ['/items/1/complete', '/items/1/complete', '/items/2/complete'],
    );
});

test('a backoff floor is respected — a retry does not go out immediately', async () => {
    const { box, sent } = makeOutbox([500, 200]);

    await box.capture(failure());
    await box.drain();
    assert.strictEqual(sent.length, 1);

    await box.drain();
    assert.strictEqual(sent.length, 1, 'still inside the first second');
});

test('a write the server refuses is dropped and the queue behind it continues', async () => {
    // What made an early version stick forever on one 422.
    const { box, sent } = makeOutbox([422, 200]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));

    const report = await box.drain();

    assert.strictEqual(report.dropped, 1);
    assert.strictEqual(report.sent, 1);
    assert.strictEqual(await box.pending(), 0);
    assert.deepStrictEqual(sent.map((s) => s.url), ['/items/1/complete', '/items/2/complete']);
    assert.strictEqual(box.dead()[0].reason, 'refused');
    assert.strictEqual(box.dead()[0].status, 422);
});

test('a lapsed session parks the whole queue rather than spending a try each', async () => {
    const { box, sent } = makeOutbox([419]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));

    const report = await box.drain();

    assert.strictEqual(report.parked, true);
    assert.strictEqual(box.isParked(), true);
    assert.strictEqual(sent.length, 1, 'the rest are not tried');
    assert.strictEqual(await box.pending(), 2, 'and nothing is lost');
});

test('a parked outbox sends nothing until the session comes back', async () => {
    const { box, sent } = makeOutbox([401, 200, 200]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.capture(failure({ url: '/items/2/complete' }));
    await box.drain();
    assert.strictEqual(sent.length, 1);

    await box.drain();
    assert.strictEqual(sent.length, 1, 'a drain while parked does nothing');

    await box.resume();
    assert.strictEqual(sent.length, 3);
    assert.strictEqual(await box.pending(), 0);
});

test('a parked outbox still holds new work', async () => {
    // Refusing it would throw away the writes made while the reader is being
    // asked to sign in.
    const { box } = makeOutbox([401]);

    await box.capture(failure({ url: '/items/1/complete' }));
    await box.drain();

    assert.ok(await box.capture(failure({ url: '/items/2/complete' })));
    assert.strictEqual(await box.pending(), 2);
});

test('an entry that has failed too many times is given up rather than kept forever', async () => {
    const answers = [];
    for (let i = 0; i < MAX_TRIES; i += 1) answers.push(503);
    const { box, tick } = makeOutbox(answers);

    await box.capture(failure());

    for (let i = 0; i < MAX_TRIES; i += 1) {
        await box.drain();
        tick(60000);
    }

    assert.strictEqual(await box.pending(), 0);
    assert.strictEqual(box.dead()[0].reason, 'exhausted');
});

test('another tab holding the lease means this one does not drain', async () => {
    const storage = fakeStorage();
    const store = makeStore(storage);
    const sent = [];
    const box = create({
        store,
        holder: 'tab-a',
        fetch: (url) => { sent.push(url); return Promise.resolve({ status: 200 }); },
    });
    box.allow(RULES);
    await box.capture(failure());

    await store.claim('tab-b');
    await box.drain();

    assert.strictEqual(sent.length, 0);
    assert.strictEqual(await box.pending(), 1, 'and the work is still there for whoever holds it');
});

test('the lease is released when a drain ends, however it ended', async () => {
    const storage = fakeStorage();
    const store = makeStore(storage);
    const box = create({ store, holder: 'tab-a', fetch: () => Promise.reject(new TypeError('x')) });
    box.allow(RULES);
    await box.capture(failure());

    await box.drain();

    assert.strictEqual(await store.claim('tab-b'), true, 'tab-b is not locked out by a failed drain');
});

test('the reader is told how much is waiting, and what was refused', async () => {
    const { box, changes } = makeOutbox([422]);

    await box.capture(failure());
    assert.deepStrictEqual(changes[changes.length - 1].pending, 1);

    await box.drain();
    const last = changes[changes.length - 1];
    assert.strictEqual(last.pending, 0);
    assert.strictEqual(last.dead.length, 1);

    await box.clearDead();
    assert.strictEqual(changes[changes.length - 1].dead.length, 0);
});

test('discarding throws the queue away and unparks', async () => {
    const { box } = makeOutbox([401]);

    await box.capture(failure());
    await box.drain();
    assert.strictEqual(box.isParked(), true);

    await box.discard();
    assert.strictEqual(await box.pending(), 0);
    assert.strictEqual(box.isParked(), false);
});

test('a queue survives the outbox that made it', async () => {
    // Somebody who closed a laptop mid-edit gets their work sent by the first
    // page they load, without having to find the one they left.
    const storage = fakeStorage();
    const first = create({ store: makeStore(storage), fetch: () => Promise.resolve({ status: 200 }) });
    first.allow(RULES);
    await first.capture(failure());

    const sent = [];
    const second = create({
        store: makeStore(storage),
        fetch: (url) => { sent.push(url); return Promise.resolve({ status: 200 }); },
    });

    assert.strictEqual(await second.pending(), 1);
    await second.drain();
    assert.deepStrictEqual(sent, ['/items/9/complete']);
});

// --- what a promise-answering store lets in, and what the port keeps out ---

test('holds() answers the allowlist question without waiting for a store', () => {
    // install()'s failure hook needs this answer synchronously: a hook that
    // returned a promise for every failed request would be the first answer to
    // all of them, and no failure hook registered after it could ever run.
    const { box } = makeOutbox([]);

    assert.strictEqual(box.holds(failure()), true);
    assert.strictEqual(box.holds(failure({ url: '/items/9/position' })), false);
    assert.strictEqual(box.holds(failure({ sameOrigin: false })), false);
    assert.strictEqual(box.holds(failure({ mutating: false })), false);
    assert.strictEqual(box.holds(failure({ init: { body: { not: 'a string' } } })), false);
    assert.strictEqual(box.holds(null), false);
});

test('an enqueue that lands mid-drain does not put the sent entry back', async () => {
    // The interleaving the old synchronous store made impossible for nothing:
    // capture() reads the queue, appends and writes it; settle() reads it,
    // drops the head and writes it. Rebuild either out of a get() and a set()
    // over a store that answers in promises and the append puts back the entry
    // the drain has just sent. Note the shape of the failure — the queue still
    // ends up EMPTY, because the same drain then sends the resurrected entry a
    // second time. So what this counts is sends, not what is left over.
    const store = makeStore(slowPort());
    const sent = [];
    let arriving = null;

    const box = create({
        store,
        holder: 'tab-a',
        fetch: (url) => {
            sent.push(url);

            // The reader ticks a second task off while the first is in flight.
            if (!arriving) {
                arriving = box.capture(failure({ url: '/items/2/complete' }));
            }

            return Promise.resolve({ status: 200 });
        },
    });

    box.allow(RULES);
    await box.capture(failure({ url: '/items/1/complete' }));

    await box.drain();
    await arriving;
    // The entry that arrived mid-drain is left for the next one, which is the
    // ordinary head-of-line behaviour rather than anything to do with this.
    await box.drain();

    assert.deepStrictEqual(
        sent,
        ['/items/1/complete', '/items/2/complete'],
        'each entry sent once, in order',
    );
    assert.strictEqual(await box.pending(), 0);
});

test('a settle whose head is no longer its entry changes nothing', async () => {
    // Two tabs that both believed they held a non-atomic lease can both be here
    // for the same entry. A blind shift() by the second would throw away the
    // entry BEHIND it, which was never sent at all.
    const store = makeStore(fakeStorage());
    const box = create({ store, holder: 'tab-a', fetch: () => Promise.resolve({ status: 200 }) });

    box.allow(RULES);
    await box.capture(failure({ url: '/items/1/complete' }));

    const report = { sent: 0, kept: 0, dropped: 0, parked: false };
    const carryOn = await box.settle({ id: 'somebody-elses', tries: 0 }, 200, report);

    assert.strictEqual(carryOn, false, 'somebody else is acting on this queue');
    assert.strictEqual(report.sent, 0);
    assert.strictEqual(await box.pending(), 1, 'the entry nobody sent is still there');
});

test('two drains started in one tick do not both send the head', async () => {
    // `draining` used to be set after the queue had been read and the lease
    // claimed, which was safe while both of those were return values. Reading
    // the queue is a promise now — the `online` event and install()'s own
    // opening drain are exactly this pair.
    const store = makeStore(slowPort());
    const sent = [];
    const box = create({
        store,
        holder: 'tab-a',
        fetch: (url) => { sent.push(url); return Promise.resolve({ status: 200 }); },
    });

    box.allow(RULES);
    await box.capture(failure());

    await Promise.all([box.drain(), box.drain()]);

    assert.deepStrictEqual(sent, ['/items/9/complete'], 'sent once, not twice');
});

// --- a queue belongs to one admin ---

test('the owner is part of the key, so two admins on one browser never mix', async () => {
    // localStorage is per ORIGIN, not per session. A shared key hands one
    // admin's unsent writes to the next person to sign in, to replay under
    // their name — and completed_by would say so forever.
    const storage = fakeStorage();
    const mine = makeStore(storage, null, '11');
    const theirs = makeStore(storage, null, '12');

    await mine.add({ id: 'a' });

    assert.strictEqual((await mine.all()).length, 1);
    assert.strictEqual((await theirs.all()).length, 0);
    assert.strictEqual(mine.key, 'sentient.outbox.v1.11');
    assert.strictEqual(theirs.key, 'sentient.outbox.v1.12');
});

test('two admins hold separate leases, so one draining does not block the other', async () => {
    const storage = fakeStorage();
    const mine = makeStore(storage, null, '11');
    const theirs = makeStore(storage, null, '12');

    assert.strictEqual(await mine.claim('tab-a'), true);
    assert.strictEqual(await theirs.claim('tab-b'), true);
});

test('an entry is stamped with its owner as well as filed under one', async () => {
    const box = create({
        store: makeStore(fakeStorage(), null, '11'),
        owner: '11',
        fetch: () => Promise.resolve({ status: 200 }),
    });
    box.allow(RULES);
    const entry = await box.capture(failure());

    assert.strictEqual(entry.owner, '11');
});

test('the admin id is read from the meta tag the admin layout already renders', () => {
    const meta = (content) => ({
        document: { querySelector: () => (content === null ? null : { getAttribute: () => content }) },
    });

    assert.strictEqual(outbox.ownerOf(meta('11')), '11');
    assert.strictEqual(outbox.ownerOf(meta('0')), '', 'Auth::id() ?? 0 — the guest case');
    assert.strictEqual(outbox.ownerOf(meta('')), '');
    assert.strictEqual(outbox.ownerOf(meta(null)), '', 'a page without the tag');
    assert.strictEqual(outbox.ownerOf({}), '', 'and a window without a document');
});

test('a queue from before queues had owners is adopted, once, and its key retired', async () => {
    // The unnamespaced version reached production. Deleting the key would throw
    // away work somebody was told was safe.
    const storage = fakeStorage({
        'sentient.outbox.v1': JSON.stringify([{ id: 'orphan' }]),
        'sentient.outbox.lease.v1': JSON.stringify({ holder: 'tab-x', until: 1 }),
    });

    outbox.adoptLegacyQueue(storage, '11');

    assert.strictEqual((await makeStore(storage, null, '11').all()).length, 1);
    assert.strictEqual(storage.getItem('sentient.outbox.v1'), null, 'adopted once, never twice');
    assert.strictEqual(storage.getItem('sentient.outbox.lease.v1'), null);
});

test('adoption never lands on top of a queue this admin already has', async () => {
    // Theirs is the one that is certainly theirs, and the orphan's entries
    // would be spliced into an order nobody chose.
    const storage = fakeStorage({
        'sentient.outbox.v1': JSON.stringify([{ id: 'orphan' }]),
        'sentient.outbox.v1.11': JSON.stringify([{ id: 'mine' }]),
    });

    outbox.adoptLegacyQueue(storage, '11');

    assert.deepStrictEqual((await makeStore(storage, null, '11').all()).map((e) => e.id), ['mine']);
    assert.strictEqual(storage.getItem('sentient.outbox.v1'), null, 'the orphan key still goes');
});

test('adoption on a storage that refuses leaves the legacy key alone', () => {
    const storage = fakeStorage({ 'sentient.outbox.v1': JSON.stringify([{ id: 'orphan' }]) });
    storage.setItem = () => { throw new Error('QuotaExceededError'); };

    assert.doesNotThrow(() => outbox.adoptLegacyQueue(storage, '11'));
    assert.ok(storage.getItem('sentient.outbox.v1'), 'not deleted by a failed move');
});

// --- one key per entry, so the server can tell a repeat from a new write ---

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

test('every key generator satisfies the pattern the middleware enforces', () => {
    // A key the server rejects is not refused, it is IGNORED — so the failure
    // mode is silent: the write goes through unguarded and nothing says the
    // protection stopped applying.
    const uuid = outbox.newKey({ crypto: { randomUUID: () => '11111111-2222-3333-4444-555555555555' } }, 1);
    const bytes = outbox.newKey({ crypto: { getRandomValues: (a) => { a.fill(171); return a; } } }, 1);
    const floor = outbox.newKey({}, 7);

    for (const [name, key] of [['uuid', uuid], ['getRandomValues', bytes], ['floor', floor]]) {
        assert.ok(KEY_PATTERN.test(key), `${name}: ${key}`);
        assert.strictEqual(key.length, 32, name);
    }

    assert.ok(!uuid.includes('-'), 'the dashes come out — the pattern has no room for them');
});

test('the key is minted once and every attempt carries the same one', async () => {
    // A key regenerated per attempt would make every retry a brand new write
    // and the server-side guard would protect nothing. The bug this pins is
    // narrower and worse: settle() used to rebuild a retried entry by naming
    // the fields it wanted to keep, which dropped the key — so the guard was
    // present on the attempt that did not need it and gone from every retry.
    const { box, sent, tick } = makeOutbox([500, 500, 200]);

    await box.capture(failure());

    await box.drain();
    tick(2000);
    await box.drain();
    tick(4000);
    await box.drain();

    assert.strictEqual(sent.length, 3, 'three attempts at one entry');

    const keys = sent.map((s) => s.init.headers['X-Idempotency-Key']);
    assert.ok(KEY_PATTERN.test(keys[0]), keys[0]);
    assert.strictEqual(keys[0], keys[1]);
    assert.strictEqual(keys[1], keys[2]);
});

test('a retried entry keeps every field it had, not the ones settle remembered', () => {
    assert.deepStrictEqual(
        outbox.copyWith({ id: 'a', owner: '11', idempotencyKey: 'k', tries: 0 }, { tries: 1 }),
        { id: 'a', owner: '11', idempotencyKey: 'k', tries: 1 },
    );
});

test('two entries get two different keys', async () => {
    const { box } = makeOutbox([]);

    const first = await box.capture(failure({ url: '/items/1/complete' }));
    const second = await box.capture(failure({ url: '/items/2/complete' }));

    assert.notStrictEqual(first.idempotencyKey, second.idempotencyKey);
});

test('an entry queued before keys existed sends no header rather than a bad one', () => {
    // The middleware treats a missing header as no header: unguarded, exactly
    // as it was, rather than refused.
    assert.deepStrictEqual(outbox.withKey({ Accept: 'application/json' }, undefined), { Accept: 'application/json' });
    assert.deepStrictEqual(
        outbox.withKey({ Accept: 'application/json' }, 'abcdef0123456789abcdef'),
        { Accept: 'application/json', 'X-Idempotency-Key': 'abcdef0123456789abcdef' },
    );
});

test('merging the key does not mutate the entry s stored headers', () => {
    const stored = { Accept: 'application/json' };

    outbox.withKey(stored, 'abcdef0123456789abcdef');

    assert.deepStrictEqual(stored, { Accept: 'application/json' });
});

test('a caller s own idempotency header is never carried into the queue', () => {
    // It is about the attempt that just failed. Two of them is a header XHR
    // joins into "a, b", which the server's pattern then rejects.
    assert.deepStrictEqual(
        safeHeaders({ Accept: 'application/json', 'X-Idempotency-Key': 'theirs' }),
        { Accept: 'application/json' },
    );
});

// --- the request is named before anyone knows whether it arrives ---

function stamper() {
    const box = create({
        store: makeStore(fakeStorage(), null, '11'),
        owner: '11',
        fetch: () => Promise.resolve({ status: 200 }),
    });
    box.allow(RULES);

    return box;
}

function requestContext(over) {
    const headers = (over && over.headers) || {};

    return Object.assign({
        method: 'POST',
        url: '/items/9/complete',
        mutating: true,
        sameOrigin: true,
        headers,
        hasHeader: (name) => Object.keys(headers).some((k) => k.toLowerCase() === name.toLowerCase()),
        setHeader: (name, value) => { headers[name] = value; },
    }, (over && over.context) || {});
}

test('an allowlisted write is stamped on the way out, not on failure', () => {
    // fetch rejects identically for a request that never left and for one the
    // server ANSWERED whose reply died on the way back. Only the second is a
    // write already done, and a key attached at failure time names the replay
    // alone — so the server would execute it twice.
    const box = stamper();
    const request = requestContext();

    box.stamp(request);

    assert.ok(KEY_PATTERN.test(request.headers['X-Idempotency-Key']), request.headers['X-Idempotency-Key']);
});

test('nothing off the allowlist is stamped', () => {
    // Every stamp is a row in request_idempotency for seven days.
    const box = stamper();

    for (const over of [
        { context: { url: '/items/9/position' } },
        { context: { mutating: false } },
        { context: { sameOrigin: false } },
        { context: { method: 'GET' } },
    ]) {
        const request = requestContext(over);
        box.stamp(request);
        assert.strictEqual(request.headers['X-Idempotency-Key'], undefined, JSON.stringify(over));
    }
});

test('a caller that set its own key is answering for itself', () => {
    const box = stamper();
    const request = requestContext({ headers: { 'x-idempotency-key': 'theirs0123456789abcdef' } });

    box.stamp(request);

    assert.strictEqual(request.headers['X-Idempotency-Key'], undefined, 'not a second copy');
});

test('the queued entry reuses the key its failed request went out with', async () => {
    // This is what closes the gap: the original attempt and every replay of it
    // are one name to the server, so a reply lost on the way back cannot become
    // a second execution.
    const box = stamper();
    const request = requestContext();
    box.stamp(request);
    const sent = request.headers['X-Idempotency-Key'];

    const entry = await box.capture(failure({ init: { body: '{}', headers: request.headers } }));

    assert.strictEqual(entry.idempotencyKey, sent);
    assert.strictEqual(entry.headers['X-Idempotency-Key'], undefined, 'stored once, on the entry, not twice');
});

test('a failed request that carried no key still gets one', async () => {
    const box = stamper();
    const entry = await box.capture(failure());

    assert.ok(KEY_PATTERN.test(entry.idempotencyKey));
});

test('a header is read out of all three shapes, and absence is the empty string', () => {
    assert.strictEqual(outbox.readHeader({ 'X-Idempotency-Key': 'abc' }, 'x-idempotency-key'), 'abc');
    assert.strictEqual(outbox.readHeader([['X-Idempotency-Key', 'abc']], 'X-Idempotency-Key'), 'abc');
    assert.strictEqual(outbox.readHeader({ Accept: 'json' }, 'X-Idempotency-Key'), '');
    assert.strictEqual(outbox.readHeader(undefined, 'X-Idempotency-Key'), '');
});

test('a real Headers object, which is what the interceptor hands back', () => {
    // transport-interceptor.js materialises init.headers as `new Headers(...)`
    // the moment a hook writes one — so the failure context carries a Headers
    // instance, not the plain object the caller passed. It lowercases names and
    // its forEach yields (value, name), which is the order this must not get
    // backwards.
    const headers = new Headers({ Accept: 'application/json', 'X-CSRF-TOKEN': 'secret' });
    headers.set('X-Idempotency-Key', 'abcdef0123456789abcdef');

    assert.strictEqual(outbox.readHeader(headers, 'X-Idempotency-Key'), 'abcdef0123456789abcdef');
    assert.deepStrictEqual(safeHeaders(headers), { accept: 'application/json' }, 'and the secrets still come out');
});
