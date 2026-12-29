import test from 'node:test';
import assert from 'node:assert';
import { requireBrowserScript } from './helpers/commonjs.mjs';

const store = requireBrowserScript('resources/js/offline-store.js');

const { memory, local, indexed, best, migrate } = store;

// ⚠️ EVERYTHING HERE RUNS AGAINST memory() AND local(), AND THAT IS THE WHOLE
// REASON THE PORT EXISTS. Node has no IndexedDB and this repository's JS suite
// takes no packages at all — `fake-indexeddb` is not on the table. What the
// indexed() section below pins is that the third floor DEGRADES: with no
// IndexedDB on the global every method rejects rather than throwing. Its
// transaction, its upgrade, its Blob round trip and its quota behaviour are
// verified in a real browser, not here.

/**
 * The localStorage stand-in, the same shape offline-outbox.test.mjs fakes.
 */
function fakeStorage(initial) {
    const map = new Map(Object.entries(initial || {}));

    return {
        map,
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

// --- one port, and every floor answers it ---

test('every implementation answers the same port', () => {
    for (const made of [memory(), local(fakeStorage()), indexed('db', 'kv', {})]) {
        for (const method of ['get', 'set', 'remove', 'update', 'available']) {
            assert.strictEqual(typeof made[method], 'function', `${made.name}.${method}`);
        }

        assert.strictEqual(typeof made.name, 'string');
        assert.strictEqual(typeof made.atomic, 'boolean');
        assert.strictEqual(typeof made.durable, 'boolean');
    }
});

test('the guarantee each floor claims is the one it can keep', () => {
    // A caller reads `atomic` to decide whether it still needs the outbox's
    // lease, and `durable` before it tells anybody their work is safe.
    assert.deepStrictEqual(
        [memory(), local(fakeStorage()), indexed('db', 'kv', {})].map((s) => [s.name, s.atomic, s.durable]),
        [['memory', false, false], ['local', false, true], ['indexed', true, true]],
    );
});

// --- floor 1: memory ---

test('a key that was never written reads as null', async () => {
    assert.strictEqual(await memory().get('nothing'), null);
});

test('a value round-trips, and set resolves nothing', async () => {
    const s = memory();

    assert.strictEqual(await s.set('a', 'one'), undefined);
    assert.strictEqual(await s.get('a'), 'one');
});

test('memory takes what localStorage cannot — the reason the port exists', async () => {
    // A queued attachment is a Blob, and localStorage has one currency.
    const s = memory();
    const bytes = new ArrayBuffer(8);

    await s.set('body', bytes);
    await s.set('rows', [{ id: 1 }]);

    assert.strictEqual(await s.get('body'), bytes);
    assert.deepStrictEqual(await s.get('rows'), [{ id: 1 }]);
});

test('removing leaves the key reading as never-written', async () => {
    const s = memory();

    await s.set('a', 'one');
    await s.remove('a');

    assert.strictEqual(await s.get('a'), null);
    await s.remove('a');
    assert.strictEqual(await s.get('a'), null, 'and removing twice is not an error');
});

test('null is absence, so writing it removes rather than storing a second empty', async () => {
    // get() answers null for a key that was never written, so a stored null
    // would be a state the port can never tell from the other one afterwards.
    const s = memory();

    await s.set('a', 'one');
    await s.set('a', null);

    assert.strictEqual(await s.get('a'), null);
});

test('update is given the current value and resolves the one it wrote', async () => {
    const s = memory();

    await s.set('n', 1);

    const written = await s.update('n', (current) => current + 1);

    assert.strictEqual(written, 2);
    assert.strictEqual(await s.get('n'), 2);
});

test('update on a key that is not there is given null', async () => {
    const s = memory();
    let seen = 'unset';

    const written = await s.update('fresh', (current) => { seen = current; return 'made'; });

    assert.strictEqual(seen, null);
    assert.strictEqual(written, 'made');
});

test('an update whose mutate returns null removes the key and resolves null', async () => {
    // What the outbox already does by hand: an empty queue is removeItem, not
    // a stored "[]".
    const s = memory();

    await s.set('queue', ['one']);

    assert.strictEqual(await s.update('queue', () => null), null);
    assert.strictEqual(await s.get('queue'), null);
});

test('a mutate that throws rejects and leaves the stored value alone', async () => {
    const s = memory();

    await s.set('a', 'one');
    await assert.rejects(() => s.update('a', () => { throw new Error('nope'); }), /nope/);
    assert.strictEqual(await s.get('a'), 'one');
});

test('an async mutate is refused on the floors that could have coped with it', async () => {
    // An IndexedDB transaction is inactive by the time an awaited value
    // arrives, so an async mutate is a silent write failure THERE — and these
    // two would have swallowed it happily. A guard that only fires where no
    // test can see it is not a guard.
    for (const s of [memory(), local(fakeStorage())]) {
        await assert.rejects(
            () => s.update('a', async () => 'later'),
            /must be synchronous/,
            s.name,
        );
    }
});

test('memory is always available and says so', async () => {
    assert.strictEqual(await memory().available(), true);
});

// --- floor 2: localStorage ---

test('a string round-trips through localStorage', async () => {
    const backing = fakeStorage();
    const s = local(backing);

    await s.set('a', 'one');

    assert.strictEqual(await s.get('a'), 'one');
    assert.strictEqual(backing.getItem('a'), 'one', 'and it is really in the store');
});

test('a non-string is refused rather than stringified, and nothing is written', async () => {
    // setItem coerces: a Blob would be stored as "[object Blob]" and read back
    // as a twelve-character string that looks like data. A caller told that is
    // a caller telling somebody their file is safe.
    const backing = fakeStorage();
    const s = local(backing);

    await assert.rejects(() => s.set('a', { rows: [] }), /strings only/);
    await assert.rejects(() => s.set('a', 42), /strings only/);

    assert.strictEqual(backing.getItem('a'), null, 'refused, not half-written');
});

test('an update that would write a non-string leaves the old value in place', async () => {
    const backing = fakeStorage({ queue: '["one"]' });
    const s = local(backing);

    await assert.rejects(() => s.update('queue', (raw) => JSON.parse(raw)), /strings only/);

    assert.strictEqual(backing.getItem('queue'), '["one"]');
});

test('the caller serialises, and the port never parses for it', async () => {
    // How the outbox will use this: the mutate reads the raw string, works in
    // whatever shape it likes, and hands back a string. A port that encoded on
    // the caller's behalf would have to pick one encoding, and the only one
    // localStorage accepts is the one that destroys the Blob.
    const s = local(fakeStorage());

    await s.set('queue', JSON.stringify([{ id: 'a' }]));

    const written = await s.update('queue', (raw) => {
        const rows = JSON.parse(raw);
        rows.push({ id: 'b' });

        return JSON.stringify(rows);
    });

    assert.deepStrictEqual(JSON.parse(written).map((r) => r.id), ['a', 'b']);
    assert.deepStrictEqual(JSON.parse(await s.get('queue')).map((r) => r.id), ['a', 'b']);
});

test('null removes here too, so an emptied queue leaves no key behind', async () => {
    const backing = fakeStorage({ queue: '["one"]' });
    const s = local(backing);

    assert.strictEqual(await s.update('queue', () => null), null);
    assert.strictEqual(backing.map.has('queue'), false);
});

test('a storage over quota rejects rather than throwing at the caller', async () => {
    // Safari in private mode hands out a localStorage whose setItem throws.
    const backing = fakeStorage();
    backing.setItem = () => { throw new Error('QuotaExceededError'); };
    const s = local(backing);

    await assert.rejects(() => s.set('a', 'one'), /QuotaExceededError/);
    assert.strictEqual(await s.available(), false, 'and it admits it up front');
});

test('a storage that reads back something else is not available', async () => {
    // Present is not the same as working: the probe writes, reads back what it
    // wrote, and removes it.
    const backing = fakeStorage();
    backing.getItem = () => null;

    assert.strictEqual(await local(backing).available(), false);
});

test('no storage at all is a rejected promise, never an exception', async () => {
    const s = local(null);

    assert.strictEqual(await s.available(), false);

    for (const call of [() => s.get('a'), () => s.set('a', 'b'), () => s.remove('a'), () => s.update('a', () => 'b')]) {
        await assert.rejects(call, /no storage/);
    }
});

test('a window that throws on the localStorage property is survived at construction', () => {
    // Some browsers with site data blocked throw on the PROPERTY, not on the
    // method — an exception out of what looks like a field read.
    const hostile = { get localStorage() { throw new Error('SecurityError'); } };

    assert.doesNotThrow(() => local(undefined, hostile));
});

test('a working localStorage is available', async () => {
    assert.strictEqual(await local(fakeStorage()).available(), true);
});

// --- floor 3: IndexedDB, which this suite can only watch degrade ---

test('with no IndexedDB every method rejects and nothing throws synchronously', async () => {
    // A caller that has to wrap every call in try/catch AND .catch() will get
    // one of the two wrong.
    const s = indexed('sentient-offline', 'kv', {});

    assert.strictEqual(await s.available(), false);

    for (const call of [() => s.get('a'), () => s.set('a', 'b'), () => s.remove('a'), () => s.update('a', () => 'b')]) {
        let promise;

        assert.doesNotThrow(() => { promise = call(); }, 'thrown, not rejected');
        await assert.rejects(() => promise, /no IndexedDB/);
    }
});

test('a global whose indexedDB property throws is survived', async () => {
    const hostile = { get indexedDB() { throw new Error('SecurityError'); } };

    assert.strictEqual(await indexed('db', 'kv', hostile).available(), false);
});

test('indexed is the only floor that claims a real transaction', () => {
    assert.strictEqual(indexed('db', 'kv', {}).atomic, true);
    assert.strictEqual(local(fakeStorage()).atomic, false);
});

// --- choosing a floor ---

/**
 * A floor that reports whatever availability the test wants.
 */
function candidate(name, ok) {
    return () => Object.assign(memory(), { name, available: () => Promise.resolve(ok) });
}

test('the first available candidate wins', async () => {
    const chosen = await best({ candidates: [candidate('first', true), candidate('second', true)] });

    assert.strictEqual(chosen.name, 'first');
});

test('an unavailable floor is stepped over', async () => {
    const chosen = await best({ candidates: [candidate('first', false), candidate('second', true)] });

    assert.strictEqual(chosen.name, 'second');
});

test('a candidate that throws while being built is stepped over', async () => {
    const chosen = await best({
        candidates: [() => { throw new Error('no constructor'); }, candidate('second', true)],
    });

    assert.strictEqual(chosen.name, 'second');
});

test('a candidate that throws out of its own probe has answered', async () => {
    const broken = () => Object.assign(memory(), {
        name: 'broken',
        available() { throw new Error('SecurityError'); },
    });

    assert.strictEqual((await best({ candidates: [broken, candidate('second', true)] })).name, 'second');
});

test('a probe that never settles is not allowed to wedge the page', async () => {
    // best() runs on the page-load path, and an IndexedDB open can in principle
    // sit on onblocked while another tab holds an older version.
    const hangs = () => Object.assign(memory(), { name: 'hangs', available: () => new Promise(() => {}) });

    const chosen = await best({ candidates: [hangs, candidate('second', true)], probeTimeout: 5 });

    assert.strictEqual(chosen.name, 'second');
});

test('there is always a store, even when every candidate failed', async () => {
    // A caller holding no store at all is the branch nobody writes.
    const chosen = await best({ candidates: [candidate('first', false)] });

    assert.strictEqual(chosen.name, 'memory');
    assert.strictEqual(chosen.durable, false, 'and it says what that costs');

    assert.strictEqual((await best({ candidates: [] })).name, 'memory');
});

test('on plain Node the fallback runs the whole way down to memory', async () => {
    // No IndexedDB and no localStorage: exactly what a browser with both
    // blocked looks like from here.
    assert.strictEqual((await best()).name, 'memory');
});

// --- moving one store's contents into another ---

/**
 * Wrap a store so the order of its calls can be read back.
 */
function watch(inner, log, tag) {
    return {
        name: inner.name,
        atomic: inner.atomic,
        durable: inner.durable,
        available: () => inner.available(),
        get: (k) => { log.push(`${tag}.get:${k}`); return inner.get(k); },
        set: (k, v) => { log.push(`${tag}.set:${k}`); return inner.set(k, v); },
        remove: (k) => { log.push(`${tag}.remove:${k}`); return inner.remove(k); },
        update: (k, m) => { log.push(`${tag}.update:${k}`); return inner.update(k, m); },
    };
}

test('a key is copied into the destination and only then removed from the source', async () => {
    // The order is the whole point: a crash between the two leaves a duplicate,
    // which idempotency keys survive, rather than nothing, which nothing does.
    const log = [];
    const from = watch(local(fakeStorage({ 'sentient.outbox.v1.11': '["one"]' })), log, 'from');
    const to = watch(memory(), log, 'to');

    const report = await migrate(from, to, ['sentient.outbox.v1.11']);

    assert.deepStrictEqual(report.copied, ['sentient.outbox.v1.11']);
    assert.strictEqual(await to.get('sentient.outbox.v1.11'), '["one"]');
    assert.strictEqual(await from.get('sentient.outbox.v1.11'), null);

    assert.ok(
        log.indexOf('to.set:sentient.outbox.v1.11') < log.indexOf('from.remove:sentient.outbox.v1.11'),
        `copy before delete: ${log.join(' ')}`,
    );
});

test('a second run finds nothing left to do and says so', async () => {
    const from = local(fakeStorage({ queue: '["one"]' }));
    const to = memory();

    await migrate(from, to, ['queue']);
    const again = await migrate(from, to, ['queue']);

    assert.deepStrictEqual(again.copied, []);
    assert.deepStrictEqual(again.missing, ['queue']);
    assert.strictEqual(await to.get('queue'), '["one"]', 'and the moved copy is untouched');
});

test('an empty source, and an empty key list, are both nothing to do', async () => {
    const to = memory();

    const nothingThere = await migrate(local(fakeStorage()), to, ['queue', 'lease']);
    assert.deepStrictEqual(nothingThere.missing, ['queue', 'lease']);
    assert.deepStrictEqual(nothingThere.copied, []);

    assert.deepStrictEqual((await migrate(memory(), to, [])).copied, []);
    assert.deepStrictEqual((await migrate(null, to, ['queue'])).copied, []);
});

test('only the named keys move — nothing else in the store is touched', async () => {
    const backing = fakeStorage({ queue: '["one"]', 'somebody.elses.key': 'theirs' });
    const from = local(backing);

    await migrate(from, memory(), ['queue']);

    assert.strictEqual(backing.getItem('somebody.elses.key'), 'theirs');
});

test('a key the destination already holds is never overwritten, and both copies stay', async () => {
    // The destination is where the caller has been writing since the move; its
    // copy is newer by definition, and dropping a live queue on top of it would
    // replay writes that have already gone out.
    const from = local(fakeStorage({ queue: '["old"]' }));
    const to = memory();

    await to.set('queue', '["current"]');

    const report = await migrate(from, to, ['queue']);

    assert.deepStrictEqual(report.collided, ['queue']);
    assert.deepStrictEqual(report.copied, []);
    assert.strictEqual(await to.get('queue'), '["current"]');
    assert.strictEqual(await from.get('queue'), '["old"]', 'and the source is not deleted either');
});

test('a copy that fails leaves the source key exactly where it was', async () => {
    const from = local(fakeStorage({ queue: '["one"]' }));
    const to = memory();
    to.set = () => Promise.reject(new Error('QuotaExceededError'));

    const report = await migrate(from, to, ['queue']);

    assert.deepStrictEqual(report.failed, ['queue']);
    assert.deepStrictEqual(report.copied, []);
    assert.strictEqual(await from.get('queue'), '["one"]', 'never removed on a failed copy');
});

test('a source that cannot be read is a failure report, not a rejection', async () => {
    // A migration that throws on the way into a page is a page that does not
    // load. The caller's next move is the same either way.
    const from = memory();
    from.get = () => Promise.reject(new Error('SecurityError'));

    const report = await migrate(from, memory(), ['queue']);

    assert.deepStrictEqual(report.failed, ['queue']);
});

test('a remove that fails duplicates rather than loses, and the next run notices', async () => {
    const backing = fakeStorage({ queue: '["one"]' });
    const from = local(backing);
    const to = memory();
    from.remove = () => Promise.reject(new Error('SecurityError'));

    const first = await migrate(from, to, ['queue']);

    assert.deepStrictEqual(first.copied, ['queue']);
    assert.strictEqual(backing.getItem('queue'), '["one"]', 'still in both — a duplicate, not a loss');

    const second = await migrate(local(backing), to, ['queue']);

    assert.deepStrictEqual(second.collided, ['queue'], 'and the second run refuses to clobber the moved copy');
});

test('several keys move in one pass, and each is accounted for', async () => {
    const from = local(fakeStorage({ queue: '["one"]', lease: '{"holder":"tab-a"}' }));
    const to = memory();

    const report = await migrate(from, to, ['queue', 'lease', 'never-written']);

    assert.deepStrictEqual(report.copied, ['queue', 'lease']);
    assert.deepStrictEqual(report.missing, ['never-written']);
    assert.strictEqual(await to.get('lease'), '{"holder":"tab-a"}');
    assert.strictEqual(await from.get('queue'), null);
});
