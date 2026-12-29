import test from 'node:test';
import assert from 'node:assert';
import { requireBrowserScript } from './helpers/commonjs.mjs';

const outbox = requireBrowserScript('resources/js/offline-outbox.js');

const { refusalOf, makeStore, create, MAX_TRIES } = outbox;

/**
 * What a refused replay leaves behind for the reader.
 *
 * ⚠️ THIS IS THE HALF THE TRAY CANNOT BE BUILT WITHOUT. A drain used to read a
 * replay's STATUS and nothing else, so a 409 naming the field somebody else
 * moved and the value the server holds instead was parsed by nobody: the
 * reader got a red pill saying a change was dropped, whose one affordance was
 * to make the message go away. `dead` now carries the answer as well — for a
 * refusal, and for nothing else.
 *
 * ⚠️ AND EVERY MALFORMED SHAPE HERE IS A REAL ONE. A 500 answers with HTML, a
 * proxy answers with its own page, a connection dies between the headers and
 * the last byte, and a fake response in a test suite is `{status: 422}` with no
 * body at all. Not one of them may throw: a settle that threw would leave the
 * entry at the head of the queue to be sent all over again.
 */

const RULES = [{ method: 'POST', pattern: /^\/items\/\d+\/(?:complete|update)$/, label: 'edit' }];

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
 * The 409 App\Http\Controllers\Tasks\Concerns\ResolvesTaskAccess::conflicted()
 * actually sends, endpoint payload and all.
 *
 * @param {Array} conflicts
 * @param {Array} applied
 * @returns {string}
 */
function conflictBody(conflicts, applied) {
    return JSON.stringify({
        success: false,
        conflict: true,
        error: 'Some of this had moved on.',
        applied: applied || [],
        conflicts,
        source_url: 'https://example.org/ticket/9',
    });
}

/**
 * An outbox over a fake store, whose fetch answers from a table.
 *
 * A table entry is a status, or `{status, body}`, or `'reject'`, or
 * `{status, text: () => …}` for a response that misbehaves on the way to its
 * own body.
 *
 * @param {Array} responses
 * @returns {object}
 */
function makeOutbox(responses) {
    const sent = [];
    const reads = [];
    let clock = 1000;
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

            if (typeof next === 'number' || next === undefined) {
                return Promise.resolve({ status: next === undefined ? 200 : next });
            }

            return Promise.resolve({
                status: next.status,
                text: next.text || (() => {
                    reads.push(url);

                    return Promise.resolve(next.body);
                }),
            });
        },
    });

    box.allow(RULES);

    return { box, sent, reads, changes, tick: (ms) => { clock += ms; } };
}

function failure(over) {
    return Object.assign({
        method: 'POST',
        url: '/items/9/update',
        mutating: true,
        sameOrigin: true,
        init: {
            method: 'POST',
            body: JSON.stringify({ title: 'Mine', base: { title: 'What I saw' } }),
            headers: { Accept: 'application/json' },
        },
    }, over || {});
}

// --- the projection ---

test('a conflict body keeps the four keys the tray reads, and drops the rest', () => {
    // The endpoint's own payload rides along in a 409 — a source_url here, a
    // re-rendered description elsewhere — and none of it is anything a refusal
    // list can act on. Keeping the answer whole would also make the shape held
    // in the queue whatever the server happens to grow next.
    const kept = refusalOf(conflictBody([{ field: 'title', yours: 'Mine', theirs: 'Theirs' }], ['priority']));

    assert.deepStrictEqual(kept, {
        error: 'Some of this had moved on.',
        conflict: true,
        applied: ['priority'],
        conflicts: [{ field: 'title', yours: 'Mine', theirs: 'Theirs' }],
    });
});

test('null is a value on both sides and survives as null', () => {
    // "There is no deadline" is an ordinary thing to have seen, and it is not
    // the empty string — App\Services\EditBase says so at length.
    const kept = refusalOf(conflictBody([{ field: 'due_date', yours: '2026-09-10', theirs: null }]));

    assert.strictEqual(kept.conflicts[0].theirs, null);
    assert.strictEqual(kept.conflicts[0].yours, '2026-09-10');
});

test('a body that is not JSON, is empty, or is not an object says nothing at all', () => {
    // A 500 behind a proxy answers with HTML; a connection cut mid-body answers
    // with half a document. Both are refusals this file can say nothing more
    // about than their status.
    ['', '<!doctype html><h1>502</h1>', '{"conflict":tru', '[]', '"a string"', 'null']
        .forEach((body) => assert.strictEqual(refusalOf(body), null, JSON.stringify(body)));

    assert.strictEqual(refusalOf(null), null);
    assert.strictEqual(refusalOf(undefined), null);
    assert.strictEqual(refusalOf({ conflict: true }), null, 'a parsed object is not text');
});

test('an answer over the cap contributes no detail rather than a truncated one', () => {
    // ⚠️ THE WHOLE ANSWER OR NONE OF IT. `theirs` is sent straight back as the
    // next `base` and the server compares it for EQUALITY, so a value shortened
    // to fit would match nothing and the resolution would be refused a second
    // time with nothing on screen to say why.
    const huge = refusalOf(conflictBody([{ field: 'description', yours: 'x'.repeat(40000), theirs: 'y' }]));

    assert.strictEqual(huge, null);

    const fits = refusalOf(conflictBody([{ field: 'description', yours: 'x'.repeat(4000), theirs: 'y' }]));

    assert.strictEqual(fits.conflicts[0].yours.length, 4000, 'and what fits is kept whole');
});

test('a conflict row whose values are not scalars is dropped, never coerced', () => {
    // Coerced to null it would read as "the field is empty", and a keep-theirs
    // pressed on the strength of that is a choice made against a lie.
    const kept = refusalOf(conflictBody([
        { field: 'title', yours: 'Mine', theirs: 'Theirs' },
        { field: 'labels', yours: { a: 1 }, theirs: null },
        { field: '', yours: 'x', theirs: 'y' },
        { yours: 'x', theirs: 'y' },
    ]));

    assert.deepStrictEqual(kept.conflicts.map((one) => one.field), ['title']);
});

test('numbers and booleans are spelled the way the wire spells them', () => {
    const kept = refusalOf(conflictBody([
        { field: 'duration_minutes', yours: 30, theirs: 45 },
        { field: 'repeats_with_parent', yours: true, theirs: false },
    ]));

    assert.deepStrictEqual(kept.conflicts, [
        { field: 'duration_minutes', yours: '30', theirs: '45' },
        { field: 'repeats_with_parent', yours: 'true', theirs: 'false' },
    ]);
});

test('the field lists are capped, and a plain refusal keeps only its sentence', () => {
    const many = [];
    for (let i = 0; i < 80; i += 1) many.push({ field: 'f' + i, yours: 'a', theirs: 'b' });

    const kept = refusalOf(conflictBody(many, many.map((one) => one.field)));

    assert.strictEqual(kept.conflicts.length, 32);
    assert.strictEqual(kept.applied.length, 32);

    assert.deepStrictEqual(
        refusalOf(JSON.stringify({ success: false, error: 'That task is gone.' })),
        { error: 'That task is gone.' },
        'a 404 has no conflicts and is still worth reporting',
    );
});

test('a truthy `conflict` that is not literally true is not a conflict', () => {
    // Reading a 1 or a "yes" as one would dress an ordinary refusal — a 403, a
    // 404 — as something the reader can resolve field by field.
    assert.strictEqual(refusalOf(JSON.stringify({ conflict: 1, error: 'no' })).conflict, undefined);
});

// --- what a drain does with it ---

test('a 409 reaches the dead list whole, and the tray has something to draw', async () => {
    const { box } = makeOutbox([{
        status: 409,
        body: conflictBody([{ field: 'title', yours: 'Mine', theirs: 'Theirs' }], ['priority']),
    }]);

    await box.capture(failure());
    const report = await box.drain();

    assert.strictEqual(report.dropped, 1);

    const buried = box.dead()[0];

    assert.strictEqual(buried.reason, 'refused');
    assert.strictEqual(buried.status, 409);
    assert.strictEqual(buried.refusal.conflict, true);
    assert.deepStrictEqual(buried.refusal.conflicts, [{ field: 'title', yours: 'Mine', theirs: 'Theirs' }]);
    assert.strictEqual(buried.entry.url, '/items/9/update', 'and the write it was is still there');
});

test('what is buried is announced, so a page that never drained still sees it', async () => {
    const { box, changes } = makeOutbox([{
        status: 409,
        body: conflictBody([{ field: 'title', yours: 'Mine', theirs: 'Theirs' }]),
    }]);

    await box.capture(failure());
    await box.drain();

    const last = changes[changes.length - 1];

    assert.strictEqual(last.dead.length, 1);
    assert.strictEqual(last.dead[0].refusal.conflicts[0].field, 'title');
});

test('a refusal body that is not JSON buries the entry and throws nothing', async () => {
    const { box } = makeOutbox([{ status: 422, body: '<!doctype html><h1>Whoops</h1>' }]);

    await box.capture(failure());
    const report = await box.drain();

    assert.strictEqual(report.dropped, 1);
    assert.strictEqual(box.dead()[0].reason, 'refused');
    assert.strictEqual(box.dead()[0].refusal, null, 'and the tray is told there is no detail');
});

test('a response with no body to read at all is still buried', async () => {
    // Every fake response in the suite next door is `{status: n}`, and so is a
    // 204 from a proxy.
    const { box } = makeOutbox([422]);

    await box.capture(failure());
    await box.drain();

    assert.strictEqual(box.dead()[0].refusal, null);
});

test('a text() that throws, and one that rejects, are both just no detail', async () => {
    const { box } = makeOutbox([
        { status: 422, text: () => { throw new TypeError('already consumed'); } },
        { status: 422, text: () => Promise.reject(new TypeError('the connection died mid-body')) },
    ]);

    await box.capture(failure({ url: '/items/1/update' }));
    await box.capture(failure({ url: '/items/2/update' }));
    await box.drain();

    assert.strictEqual(await box.pending(), 0, 'both were decided and neither blocked the other');
    assert.deepStrictEqual(box.dead().map((one) => one.refusal), [null, null]);
});

test('a body is read only where the answer is a refusal', async () => {
    // A body kept for every settled entry is a body kept for the ordinary case
    // — a queue of twenty draining as a train pulls in — and every one of them
    // would sit in a list that only ever grows.
    const { box, reads } = makeOutbox([
        { status: 200, body: '{"success":true}' },
        { status: 503, body: '{"error":"later"}' },
    ]);

    await box.capture(failure({ url: '/items/1/update' }));
    await box.capture(failure({ url: '/items/2/update' }));
    await box.drain();

    assert.deepStrictEqual(reads, [], 'neither a success nor a retry is asked for its body');
});

test('an exhausted entry carries no refusal, because nobody ever decided anything', async () => {
    // ⚠️ THE TRAY MUST NOT DRESS THIS AS A CONFLICT. The server never answered
    // — twelve attempts, a dead network — so there is no field verdict to show
    // and nothing to keep or overwrite.
    const answers = [];
    for (let i = 0; i < MAX_TRIES; i += 1) answers.push({ status: 503, body: '{"error":"busy"}' });

    const { box, tick } = makeOutbox(answers);

    await box.capture(failure());

    for (let i = 0; i < MAX_TRIES; i += 1) {
        await box.drain();
        tick(60000);
    }

    assert.strictEqual(box.dead()[0].reason, 'exhausted');
    assert.strictEqual(box.dead()[0].refusal, null);
});

// --- retiring one refusal at a time ---

test('clearing one refusal leaves the others, and clearing none clears all', async () => {
    // A tray resolves refusals one at a time; clearing the whole list to retire
    // one of them would throw away every refusal the reader has not looked at.
    const { box } = makeOutbox([422, 422]);

    await box.capture(failure({ url: '/items/1/update' }));
    await box.capture(failure({ url: '/items/2/update' }));
    await box.drain();

    assert.strictEqual(box.dead().length, 2);

    const first = box.dead()[0].entry.id;

    await box.clearDead(first);
    assert.strictEqual(box.dead().length, 1);
    assert.notStrictEqual(box.dead()[0].entry.id, first);

    await box.clearDead();
    assert.strictEqual(box.dead().length, 0, 'and no argument still means "I have read the list"');
});

test('clearing an id nothing carries changes nothing', async () => {
    const { box } = makeOutbox([422]);

    await box.capture(failure());
    await box.drain();
    await box.clearDead('not-an-entry-here');

    assert.strictEqual(box.dead().length, 1);
});
