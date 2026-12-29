/**
 * What the outbox may fold into one write, and — mostly — what it may not.
 *
 * The rule under test is narrow on purpose: two queued writes become the later
 * one when they name the same method, the same target and the same set of
 * fields, when the rule that admitted them said its endpoint may be collapsed,
 * and when they are next to each other with the head of the queue not among
 * them. Almost every test below is a case that must NOT collapse, because that
 * is where the damage lives — a fold across two fields, two tasks, or the entry
 * a drain is currently sending is work reordered or lost with nothing on the
 * screen to say so.
 *
 * ⚠️ THE COLLAPSING RULE HERE IS INVENTED, AND STAYS SO DELIBERATELY. The
 * product's real allowlist (web/offline/offline.ts) now carries `collapse` on exactly
 * one rule — `POST /tasks/items/{id}/update`, the per-field edit Phase 4 added
 * — and that one is exercised against the real allowlist in
 * tests/js/tasks-offline-edit.test.mjs. What is left here is the MECHANISM,
 * which belongs to this file and must go on being provable without a product's
 * routes in it: these tests stand in `POST /tasks/items/{id}/field` so that a
 * change to somebody else's allowlist cannot make them pass or fail.
 */
import test from 'node:test';
import assert from 'node:assert';
import { requireBrowserScript } from './helpers/commonjs.mjs';

const outbox = requireBrowserScript('resources/js/offline-outbox.js');

const { targetOf, fieldsOf, collapse, makeStore, create } = outbox;

// --- the pure half ---

test('a target keeps the query string a path drops', () => {
    // pathOf() answers "which endpoint", where a parameter nobody controls must
    // not have to be spelled out in a rule. targetOf() answers "which write",
    // where anything a caller bothered to send could be what makes two of them
    // different acts.
    assert.strictEqual(targetOf('/items/9/field'), '/items/9/field');
    assert.strictEqual(targetOf('https://app.example.org/items/9/field'), '/items/9/field');
    assert.strictEqual(targetOf('/items/9/field?from=board'), '/items/9/field?from=board');
    assert.strictEqual(targetOf('/items/9/field#x'), '/items/9/field', 'a fragment is never sent');
    assert.strictEqual(targetOf('https://app.example.org'), '/');
});

test('a body that is not a bag of fields cannot be compared at all', () => {
    assert.deepStrictEqual(fieldsOf('{"title":"a"}'), { title: 'a' });
    assert.deepStrictEqual(fieldsOf('{}'), {}, 'an empty set is still a set');
    assert.strictEqual(fieldsOf('not json'), null);
    assert.strictEqual(fieldsOf('[1,2]'), null, 'an array names no fields');
    assert.strictEqual(fieldsOf('"a string"'), null);
    assert.strictEqual(fieldsOf('null'), null);
    assert.strictEqual(fieldsOf(''), null);
    assert.strictEqual(fieldsOf(null), null, 'the two bodyless endpoints on the real list');
});

function entry(over) {
    return Object.assign({
        id: 'e1',
        idempotencyKey: 'key-one',
        method: 'POST',
        url: '/items/9/field',
        headers: { Accept: 'application/json' },
        body: '{"title":"a"}',
        collapse: true,
        tries: 0,
        nextAt: 0,
    }, over || {});
}

test('two writes to one field of one task collapse to the later one, whole', () => {
    const earlier = entry({ id: 'e1', idempotencyKey: 'key-one', body: '{"title":"a"}' });
    const later = entry({ id: 'e2', idempotencyKey: 'key-two', body: '{"title":"ab"}' });

    assert.strictEqual(collapse(earlier, later), later, 'the later entry itself, not a rebuild of it');
});

test('a survivor never inherits the dropped entry s idempotency key', () => {
    // The key names one ATTEMPT. If the earlier attempt had in fact reached the
    // server before its reply died, IdempotentWrite would answer the replay out
    // of that first attempt's stored response — and the reader's later edit
    // would be discarded while being reported as saved.
    const survivor = collapse(
        entry({ id: 'e1', idempotencyKey: 'key-one' }),
        entry({ id: 'e2', idempotencyKey: 'key-two', body: '{"title":"ab"}' }),
    );

    assert.strictEqual(survivor.idempotencyKey, 'key-two');
    assert.strictEqual(survivor.id, 'e2');
});

test('a field the later write does not carry keeps the two apart', () => {
    // {title} does not fold into {title, due_date}: the reader may have meant
    // both, and this file has no way to know the extra field is additive rather
    // than one that changes what the first one means.
    assert.strictEqual(
        collapse(entry({ body: '{"title":"a"}' }), entry({ body: '{"title":"ab","due_date":"2026-09-01"}' })),
        null,
    );

    assert.strictEqual(
        collapse(entry({ body: '{"title":"a","due_date":"2026-09-01"}' }), entry({ body: '{"title":"ab"}' })),
        null,
        'and a subset the other way round is no better',
    );
});

test('two tasks never collapse, however alike the writes are', () => {
    assert.strictEqual(
        collapse(entry({ url: '/items/9/field' }), entry({ url: '/items/10/field' })),
        null,
    );
});

test('a differing method, query string or header keeps them apart', () => {
    assert.strictEqual(collapse(entry({ method: 'POST' }), entry({ method: 'PATCH' })), null);
    assert.strictEqual(
        collapse(entry({ url: '/items/9/field?from=board' }), entry({ url: '/items/9/field' })),
        null,
    );
    assert.strictEqual(
        collapse(entry({ headers: { Accept: 'application/json' } }), entry({ headers: {} })),
        null,
    );
    assert.ok(
        collapse(
            entry({ headers: { accept: 'application/json' } }),
            entry({ headers: { Accept: 'application/json' } }),
        ),
        'the case a Headers object lower-cases is not a difference',
    );
});

test('a body that does not parse never collapses', () => {
    for (const body of ['not json', '', null, '[1,2]']) {
        assert.strictEqual(collapse(entry({ body }), entry({ body })), null, JSON.stringify(body));
        assert.strictEqual(collapse(entry(), entry({ body })), null, 'nor either half of a pair');
        assert.strictEqual(collapse(entry({ body }), entry()), null);
    }
});

test('a rule that did not opt in collapses nothing', () => {
    // Two bodies naming the same fields posted to a COLLECTION are two rows the
    // reader made, not one typed twice. Nothing in a method and a path tells a
    // collection from a resource, so the allowlist has to say.
    assert.strictEqual(collapse(entry({ collapse: false }), entry({ collapse: false })), null);
    assert.strictEqual(collapse(entry({ collapse: true }), entry({ collapse: false })), null);
    assert.strictEqual(collapse(entry({ collapse: false }), entry({ collapse: true })), null);
});

test('an entry queued before the flag existed is never folded away', () => {
    const legacy = entry();
    delete legacy.collapse;

    assert.strictEqual(collapse(legacy, entry({ id: 'e2' })), null);
});

// --- the base map Phase 4 adds ---

test('the survivor carries the EARLIER entry s base, per field', () => {
    // The later entry's base was written against a value that never reached the
    // server — the earlier entry is still sitting in the queue, unsent. Sending
    // it would have the server compare against a value only this browser held.
    const survivor = collapse(
        entry({ id: 'e1', body: '{"title":"a","base":{"title":"original"}}' }),
        entry({ id: 'e2', body: '{"title":"ab","base":{"title":"a"}}' }),
    );

    assert.deepStrictEqual(JSON.parse(survivor.body), { title: 'ab', base: { title: 'original' } });
    assert.strictEqual(survivor.id, 'e2', 'everything else is still the later entry');
});

test('a base field only the later write names keeps its own value', () => {
    // The earlier one has no earlier value to prefer for it, and dropping the
    // later one's would turn a checked write into an unchecked one.
    const survivor = collapse(
        entry({ body: '{"title":"a","base":{"title":"original"}}' }),
        entry({ body: '{"title":"ab","base":{"title":"a","seen_at":"2026-08-31"}}' }),
    );

    assert.deepStrictEqual(
        JSON.parse(survivor.body).base,
        { title: 'original', seen_at: '2026-08-31' },
    );
});

test('a body with a base and one without are different field sets', () => {
    assert.strictEqual(
        collapse(entry({ body: '{"title":"a"}' }), entry({ body: '{"title":"ab","base":{"title":"a"}}' })),
        null,
    );
});

test('a base that is not a bag of fields refuses the collapse', () => {
    assert.strictEqual(
        collapse(entry({ body: '{"title":"a","base":null}' }), entry({ body: '{"title":"ab","base":{"title":"a"}}' })),
        null,
    );
});

// --- the queue ---

function fakeStorage(initial) {
    const map = new Map(Object.entries(initial || {}));

    return {
        map,
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

function queued(storage) {
    return JSON.parse(storage.map.get('sentient.outbox.v1') || '[]');
}

test('the entry at the back is replaced in its own place, and the count holds', async () => {
    const storage = fakeStorage();
    const store = makeStore(storage);

    await store.add(entry({ id: 'head', url: '/items/1/field' }));
    await store.add(entry({ id: 'e1', body: '{"title":"a"}' }));
    await store.add(entry({ id: 'e2', body: '{"title":"ab"}' }));
    await store.add(entry({ id: 'e3', body: '{"title":"abc"}' }));

    assert.deepStrictEqual(queued(storage).map((row) => row.id), ['head', 'e3']);
    assert.strictEqual(queued(storage)[1].body, '{"title":"abc"}');
});

test('the head is never a candidate, because the head is what a drain sends', async () => {
    const storage = fakeStorage();
    const store = makeStore(storage);

    await store.add(entry({ id: 'e1', body: '{"title":"a"}' }));
    await store.add(entry({ id: 'e2', body: '{"title":"ab"}' }));

    assert.deepStrictEqual(queued(storage).map((row) => row.id), ['e1', 'e2'], 'two, not one');
});

test('nothing collapses across the entry between them', async () => {
    // Adjacent entries have nothing between them to reorder. A fold across one
    // would need that entry to commute with the write being dropped, and this
    // file cannot know whether it does — complete, reopen, complete on one task
    // is three entries under two paths.
    const storage = fakeStorage();
    const store = makeStore(storage);

    await store.add(entry({ id: 'head', url: '/items/1/field' }));
    await store.add(entry({ id: 'e1', url: '/items/9/field', body: '{"title":"a"}' }));
    await store.add(entry({ id: 'e2', url: '/items/8/field', body: '{"title":"z"}' }));
    await store.add(entry({ id: 'e3', url: '/items/9/field', body: '{"title":"ab"}' }));

    assert.deepStrictEqual(queued(storage).map((row) => row.id), ['head', 'e1', 'e2', 'e3']);
});

test('a collapse leaves the order of everything else exactly as it was', async () => {
    const storage = fakeStorage();
    const store = makeStore(storage);

    await store.add(entry({ id: 'head', url: '/items/1/field' }));
    await store.add(entry({ id: 'e1', url: '/items/2/field' }));
    await store.add(entry({ id: 'e2', url: '/items/3/field', body: '{"title":"a"}' }));
    await store.add(entry({ id: 'e3', url: '/items/3/field', body: '{"title":"ab"}' }));
    await store.add(entry({ id: 'e4', url: '/items/4/field' }));

    assert.deepStrictEqual(queued(storage).map((row) => row.url), [
        '/items/1/field',
        '/items/2/field',
        '/items/3/field',
        '/items/4/field',
    ]);
    assert.deepStrictEqual(queued(storage).map((row) => row.id), ['head', 'e1', 'e3', 'e4']);
});

// --- through the outbox ---

const RULES = [
    { method: 'POST', pattern: /^\/items\/\d+\/field$/, label: 'edit', collapse: true },
    { method: 'POST', pattern: /^\/spaces\/\d+\/items$/, label: 'create' },
];

function makeOutbox(responses) {
    const storage = fakeStorage();
    const sent = [];
    const answers = (responses || []).slice();
    let clock = 1000;
    let release = null;

    const box = create({
        store: makeStore(storage, () => clock),
        now: () => clock,
        holder: 'tab-a',
        fetch: (url, init) => {
            sent.push({ url, init });
            const next = answers.shift();

            if (next === 'hang') {
                return new Promise((resolve) => { release = () => resolve({ status: 200 }); });
            }

            return Promise.resolve({ status: next === undefined ? 200 : next });
        },
    });

    box.allow(RULES);

    return { box, sent, storage, queue: () => queued(storage), let: () => release && release() };
}

/**
 * Wait for something a chain of promises is about to make true.
 *
 * ⚠️ A DRAIN IS NOT UNDERWAY THE MOMENT IT IS CALLED. It reads the queue, claims
 * the lease and reads again before the first request leaves, and every one of
 * those is a promise over the store — so a test that asserted straight after
 * drain() would be asserting on a drain that had not reached the network yet.
 *
 * @param {Function} check
 * @param {string} what
 * @returns {Promise<void>}
 */
async function until(check, what) {
    for (let i = 0; i < 50 && !check(); i++) {
        await new Promise((resolve) => { setTimeout(resolve, 0); });
    }

    assert.ok(check(), what);
}

function failure(url, body, over) {
    return Object.assign({
        method: 'POST',
        url,
        mutating: true,
        sameOrigin: true,
        init: { method: 'POST', body, headers: { Accept: 'application/json' } },
    }, over || {});
}

test('a title typed offline over twenty seconds is two queued writes, not a dozen', async () => {
    const { box, queue } = makeOutbox();

    for (const title of ['a', 'ab', 'abc', 'abcd', 'abcde', 'abcdef']) {
        await box.capture(failure('/items/9/field', JSON.stringify({ title })));
    }

    assert.strictEqual(await box.pending(), 2, 'the head, which may be in flight, and the rest');
    assert.deepStrictEqual(queue().map((row) => JSON.parse(row.body).title), ['a', 'abcdef']);
});

test('the survivor goes out under its own key, and the dropped one is never sent', async () => {
    const { box, sent, queue } = makeOutbox([200, 200]);

    await box.capture(failure('/items/9/field', '{"title":"a"}'));
    await box.capture(failure('/items/9/field', '{"title":"ab"}'));
    await box.capture(failure('/items/9/field', '{"title":"abc"}'));

    const keys = queue().map((row) => row.idempotencyKey);
    await box.drain();

    assert.deepStrictEqual(sent.map((s) => s.init.body), ['{"title":"a"}', '{"title":"abc"}']);
    assert.deepStrictEqual(sent.map((s) => s.init.headers['X-Idempotency-Key']), keys);
    assert.strictEqual(new Set(keys).size, 2, 'two attempts, two names');
});

test('an endpoint whose rule did not opt in queues every write it is given', async () => {
    // Two creates carrying the same fields are two tasks the reader made.
    const { box, queue } = makeOutbox();
    const body = JSON.stringify({ title: 'Buy milk', client_token: 'aaa' });
    const opted = { init: { method: 'POST', body, headers: { 'X-Offline-Queue': '1' } } };

    await box.capture(failure('/spaces/4/items', body, opted));
    await box.capture(failure('/spaces/4/items', body, opted));
    await box.capture(failure('/spaces/4/items', body, opted));

    assert.strictEqual(await box.pending(), 3);
    assert.strictEqual(queue().every((row) => row.collapse === false), true);
});

test('a write in flight is not folded away under the drain that is sending it', async () => {
    // The drain sends the head and waits. An enqueue arriving in that window
    // must leave the head alone: take it away and settle() finds a stranger at
    // the front, declines to shift it, and stops — a write that did go out then
    // recorded nowhere.
    const { box, sent, queue, let: release } = makeOutbox(['hang', 200]);

    await box.capture(failure('/items/9/field', '{"title":"a"}'));
    await box.capture(failure('/items/9/field', '{"title":"ab"}'));

    const draining = box.drain();

    // The head is out and unanswered; the tail is still here to be folded into.
    await until(() => sent.length === 1, 'the head went out');
    assert.deepStrictEqual(sent.map((s) => s.init.body), ['{"title":"a"}']);

    await box.capture(failure('/items/9/field', '{"title":"abc"}'));

    assert.strictEqual(queue().length, 2, 'the entry in flight is still at the front');
    assert.strictEqual(queue()[0].body, '{"title":"a"}');
    assert.strictEqual(queue()[1].body, '{"title":"abc"}', 'and only the tail was replaced');

    release();
    const report = await draining;

    assert.deepStrictEqual(sent.map((s) => s.init.body), ['{"title":"a"}', '{"title":"abc"}']);
    assert.strictEqual(report.sent, 2);
    assert.strictEqual(await box.pending(), 0);
});

test('a collapse never lets the pill count go down', async () => {
    // A dropped entry is one that never got its own place in the queue: the
    // survivor takes the earlier one's slot, so the number the reader is
    // watching stays where it was rather than falling by one with no
    // explanation.
    const counts = [];
    const storage = fakeStorage();
    const box = create({
        store: makeStore(storage),
        onChange: (state) => counts.push(state.pending),
        fetch: () => Promise.resolve({ status: 200 }),
    });

    box.allow(RULES);

    for (const title of ['a', 'ab', 'abc', 'abcd']) {
        await box.capture(failure('/items/9/field', JSON.stringify({ title })));
    }

    assert.deepStrictEqual(counts, [1, 2, 2, 2]);
});
