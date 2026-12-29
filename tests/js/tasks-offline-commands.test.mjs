import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createDocument } from './helpers/dom.mjs';
import { browserScript } from './helpers/typescript.mjs';
import { requireBrowserScript } from './helpers/commonjs.mjs';

const outbox = requireBrowserScript('resources/js/offline-outbox.js');

/**
 * One vocabulary, two projections.
 *
 * ⚠️ THE BUG THIS FILE IS ABOUT NEVER THREW. Two hand-written lists said what
 * this product can do with no network — the outbox's endpoints in web/offline/offline.ts
 * and the pressable controls in offline-view.js — and when they disagreed
 * NOTHING happened: a control left live over a write nobody holds is a press
 * that does nothing and says nothing, and a queueable write behind a swallowed
 * control is a queue with no way in. Both are silences, and both were one
 * forgotten line away.
 *
 * So what is tested here is the derivation itself, not the entries.
 * OfflineCommandVocabularyTest pins the list against the server's registry;
 * this pins what the two consumers are handed.
 *
 * ⚠️ THE MODULE IS TYPESCRIPT NOW, ROUND 3 — `resources/js/app/offline-commands.js`
 * became `resources/js/web/offline/commands.ts`, following the same move
 * `tasks-offline-edit.test.mjs` made for `web/offline/offline.ts` one seam
 * earlier: the source is read and type-erased with `helpers/typescript.mjs`'s
 * `browserScript()`, then evaluated exactly as the IIFE was, so the module's
 * own publisher writes the real object onto the harness's `window` and a
 * renamed member breaks this file for real.
 */

const SOURCE = 'resources/js/web/offline/commands.ts';

/**
 * Evaluates the real module's source into the given fake `window`, exactly
 * as the harness ran the IIFE it replaced — the module's own publisher
 * writes `TasksOfflineCommands` there.
 *
 * @param {object} window
 * @returns {void}
 */
function loadInto(window) {
    new Function(
        'window',
        'document',
        browserScript(readFileSync(SOURCE, 'utf8'))
    )(window, window.document);
}

function load() {
    const window = { document: createDocument([]) };

    loadInto(window);

    return window.TasksOfflineCommands;
}

test('every held command becomes one outbox rule per endpoint', () => {
    const commands = load();
    const rules = commands.rules();
    const held = commands.COMMANDS.filter((command) => command.held);
    const paths = held.reduce((count, command) => count + command.paths.length, 0);

    assert.strictEqual(rules.length, paths, 'one rule per path, and `create` has two');

    for (const rule of rules) {
        assert.ok(rule.pattern instanceof RegExp);
        assert.strictEqual(typeof rule.label, 'string');
        assert.strictEqual(rule.method, 'POST');
    }
});

test('a command the web does not hold contributes no rule', () => {
    // Naming assign and labels is how the next reader tells a decision from
    // an oversight. It must not put them on the allowlist.
    const commands = load();
    const labels = commands.rules().map((rule) => rule.label);

    for (const command of commands.COMMANDS.filter((entry) => !entry.held)) {
        assert.ok(!labels.includes(command.label), command.command + ' is named and not held');
    }
});

test('the header gate and the collapse flag survive the projection', () => {
    // Both are arguments about a CALL SITE, and losing either in the derivation
    // is the difference between a queue and a lie: the header is what keeps a
    // composer that cannot draw its own row off the list, and `collapse` is
    // what folds a title typed three times into the one value anybody meant.
    const commands = load();
    const rules = commands.rules();
    const create = rules.filter((rule) => rule.label === 'create');
    const edit = rules.find((rule) => rule.label === 'edit');
    const complete = rules.find((rule) => rule.label === 'complete');
    const schedule = rules.find((rule) => rule.label === 'schedule');

    assert.strictEqual(create.length, 2, 'a space board and My tasks');
    create.forEach((rule) => assert.strictEqual(rule.header, commands.OPT_IN));
    assert.strictEqual(create[0].collapse, undefined, 'two creates are two tasks, never one');

    assert.strictEqual(edit.header, commands.OPT_IN);
    assert.strictEqual(edit.collapse, true);

    assert.strictEqual(complete.header, undefined, 'the tick box sends no body to read back');
    assert.strictEqual(complete.collapse, undefined);

    // The React calendar's two drags opt in with the header; the schedule
    // drawer, the deadline quick-menu, list-inline's date cell and Blade's
    // own calendar drag do not send it and so stay exactly as unheld as they
    // were — see offline-commands.js's own entry for the reasoning.
    assert.strictEqual(schedule.header, commands.OPT_IN, 'only the header-carrying drags are held');
    assert.strictEqual(schedule.collapse, undefined, 'two queued reschedules both replay');
});

test('task.schedule is held and header-gated, not plainly unheld', () => {
    // This command used to sit beside assign/labels/pin/comment. Pinned on
    // its own because a regression here is silent: Blade's calendar posts to
    // the same endpoint with no header and must never be affected by this.
    const commands = load();
    const schedule = commands.COMMANDS.find((entry) => entry.command === 'task.schedule');

    assert.strictEqual(schedule.held, true);
    assert.strictEqual(schedule.header, commands.OPT_IN);
    assert.ok(
        commands.rules().some((rule) => rule.label === 'schedule'),
        'a held, header-gated command still contributes a rule'
    );
});

test('the endpoints are anchored at both ends', () => {
    // ⚠️ An unanchored pattern for `/complete` also matches
    // `/items/9/complete-all` and whatever a route added below it turns out to
    // be. An allowlist that grows without anybody deciding it should is not one.
    const commands = load();

    for (const rule of commands.rules()) {
        const source = rule.pattern.source;

        assert.ok(source.startsWith('^'), source);
        assert.ok(source.endsWith('$'), source);
        assert.ok(!source.includes('.+'), source + ' names its ids');
    }
});

test('one control performing two acts is offered once', () => {
    // The tick box completes and reopens. Asked about twice, the swallowing
    // listener would run one selector match per press for nothing.
    const commands = load();
    const selectors = commands.live().map((entry) => entry.selector);

    assert.strictEqual(
        selectors.length,
        new Set(selectors).size,
        'live() deduplicates: ' + selectors.join(', ')
    );
    assert.ok(selectors.includes('[data-complete]'));
});

test('reading and navigation are live and are not commands', () => {
    // A link to another cached page and a disclosure write nothing, so neither
    // has a command — and swallowing them would freeze a page a reader is only
    // trying to read.
    const commands = load();
    const live = commands.live();
    const types = commands.types();

    for (const entry of commands.READING) {
        assert.ok(live.some((offered) => offered.selector === entry.selector), entry.selector);
    }

    assert.ok(!types.includes('a[href]'));
});

test('a selector unlocked for one event by one act and for all by another is unlocked for all', () => {
    // The swallowing listener cannot tell which act a reader is about to
    // perform, so the union is the only honest answer. Asserted through live()
    // rather than by reading COMMANDS: this is the merge, not the data.
    //
    // ⚠️ `.tasks-card` IS GONE, ROUND 3 — it matched only the Blade board
    // `b2aced05` deleted, and `MineCard.tsx` carries no `className` at all.
    // `#tasks-board [data-task-row][data-task-id]` is the entry that
    // actually arms the board's drag now, and it is the same narrow shape:
    // `pointerdown` only, never a click, so the card can be dragged without
    // also being clickable.
    const commands = load();
    const card = commands.live().find((entry) => entry.selector === '#tasks-board [data-task-row][data-task-id]');

    assert.deepStrictEqual(card.types, ['pointerdown'], 'a drag, never a click');

    const box = commands.live().find((entry) => entry.selector === '[data-complete]');

    assert.strictEqual(box.types, undefined, 'complete and reopen both unlock everything');
});

test('a selector named like an Object member is offered, not swallowed by the map', () => {
    // ⚠️ `seen` IS AN OBJECT LITERAL, so a bare lookup of a key spelled
    // `constructor` or `toString` finds the INHERITED function, merges into it,
    // and never pushes the entry — the control would be absent from LIVE and
    // frozen offline with nothing anywhere saying so. Asserted through the
    // merge itself: two entries, one of them named like a prototype member.
    const commands = load();
    const merged = commands.live();

    assert.strictEqual(
        merged.length,
        new Set(merged.map((entry) => entry.selector)).size,
        'no entry was lost to the map',
    );

    // The real defence, exercised directly: the same shape the merge is given.
    const window = { document: createDocument([]) };

    loadInto(window);
    window.TasksOfflineCommands.READING.push({ selector: 'toString' });

    const withHazard = window.TasksOfflineCommands.live();

    assert.ok(
        withHazard.some((entry) => entry.selector === 'toString'),
        'a selector spelled like an Object.prototype member still reaches LIVE',
    );
});

test('the vocabulary is pure — it installs nothing and touches no document', () => {
    // web/offline/offline.ts and offline-view.js both read it while they are being parsed,
    // so anything it did on load would run twice on every page.
    const window = { document: createDocument([]) };

    loadInto(window);

    assert.deepStrictEqual(Object.keys(window).sort(), ['TasksOfflineCommands', 'document']);
    assert.strictEqual(window.document.body.children.length, 0);
});

// ─────────────────────────────────────────────────────────────────────────
// The agenda's three block commands — settled with the user 2026-09-11
// beside `agendaDrag.ts`. The shape tests below pin the projection exactly
// as every other command's do; the "through the real outbox" tests below
// THAT exercise `offline-outbox.js` UNMODIFIED, wired up with THIS file's
// own `rules()` output rather than a hand-rolled rule array, so a mistake in
// how these three are declared (the wrong method, an unanchored pattern, a
// `collapse` flag on the wrong one) would fail here even if the generic
// engine tests elsewhere never saw these endpoints at all.
//
// ⚠️ `OfflineCommandVocabularyTest` DOES NOT YET AGREE — see
// `offline-commands.js`'s own "ADDED 2026-09-11" paragraph. That PHP test
// pins the browser's list against `TaskCommandRegistry::COMMANDS`, which has
// no `block.*` keys and no handler classes for a time block; it is
// currently RED and stays so until the server side of that parity is built
// (or the decision is revisited), a change outside this file's own batch.
// ─────────────────────────────────────────────────────────────────────────

test('the three block commands are held and header-gated, matching task.schedule\'s own shape', () => {
    const commands = load();

    for (const type of ['block.create', 'block.move', 'block.resize']) {
        const entry = commands.COMMANDS.find((one) => one.command === type);

        assert.ok(entry, type + ' is listed');
        assert.strictEqual(entry.held, true, type);
        assert.strictEqual(entry.header, commands.OPT_IN, type + ' only a caller sending the header is held');
        assert.strictEqual(entry.live, undefined, type + ' starting a gesture cold offline is out of scope, task.schedule\'s own reason');
    }

    const rules = commands.rules();

    assert.ok(rules.some((rule) => rule.method === 'POST' && rule.pattern.test('/blocks') && rule.header === commands.OPT_IN));
    assert.ok(rules.some((rule) => rule.method === 'POST' && rule.pattern.test('/blocks/501/move') && rule.header === commands.OPT_IN));
    assert.ok(rules.some((rule) => rule.method === 'POST' && rule.pattern.test('/blocks/501/resize') && rule.header === commands.OPT_IN));
});

test('coalescing is settled by endpoint shape: block.create (a collection) never collapses, block.move/resize (absolute-valued edits) do', () => {
    const commands = load();
    const rules = commands.rules();
    const create = rules.find((rule) => rule.pattern.test('/blocks'));
    const move = rules.find((rule) => rule.pattern.test('/blocks/9/move'));
    const resize = rules.find((rule) => rule.pattern.test('/blocks/9/resize'));

    assert.strictEqual(create.collapse, undefined, 'two planned blocks are two rows the reader made, never one typed twice — task.create\'s own reasoning');
    assert.strictEqual(move.collapse, true, 'three drags of one block while offline should replay as the LAST position, not a queue of intermediate ones');
    assert.strictEqual(resize.collapse, true);
});

test('the three block patterns are anchored and name their id, not a wildcard', () => {
    const commands = load();
    const rules = commands.rules().filter((rule) => rule.pattern.source.includes('blocks'));

    assert.strictEqual(rules.length, 3, 'create, move, resize');

    for (const rule of rules) {
        assert.ok(rule.pattern.source.startsWith('^'), rule.pattern.source);
        assert.ok(rule.pattern.source.endsWith('$'), rule.pattern.source);
        assert.ok(!rule.pattern.source.includes('.+'), rule.pattern.source + ' names its id');
    }
});

// --- through the real, unmodified outbox — coalescing, the deleted block, and "a refusal is never replayed" ---

function fakeStorage() {
    const map = new Map();

    return {
        map,
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

/** An outbox wired with THIS file's own derived rules, over a fake store and a scripted fetch. */
function realOutbox(responses) {
    const answers = responses.slice();
    const sent = [];

    const box = outbox.create({
        store: outbox.makeStore(fakeStorage(), () => 1000),
        now: () => 1000,
        holder: 'tab-a',
        onChange: () => {},
        fetch: (url, init) => {
            sent.push({ url, init });

            const next = answers.shift();

            if (next === undefined) {
                return Promise.reject(new Error('no scripted answer left for ' + url));
            }

            return Promise.resolve({ status: next.status, text: () => Promise.resolve(next.body || '') });
        },
    });

    box.allow(load().rules());

    return { box, sent };
}

function blockWrite(url, body) {
    return {
        method: 'POST',
        url,
        mutating: true,
        sameOrigin: true,
        init: { method: 'POST', body: JSON.stringify(body), headers: { 'X-Offline-Queue': '1' } },
    };
}

/**
 * An unrelated write, queued FIRST so it — not either block write under
 * test — occupies the HEAD of the queue. `makeStore().add()`'s own rule
 * (`offline-outbox.js:1314-1320`, `last > 0`) never considers the head a
 * collapse candidate: a drain may already be sending it, and dropping it
 * for a fold would record nothing for a write that went out. Two captures
 * on an otherwise EMPTY queue would each land at the head in turn and could
 * never collapse with each other for that same reason — this fixture is
 * what makes the collapsing tests below observe the real rule rather than
 * an accident of an empty queue.
 */
function headWrite() {
    return {
        method: 'POST',
        url: '/items/1/complete',
        mutating: true,
        sameOrigin: true,
        init: { method: 'POST', body: '', headers: {} },
    };
}

test('two queued moves of the SAME block collapse into the LAST one — never a queue of intermediate positions', async () => {
    const { box } = realOutbox([]);

    await box.capture(headWrite());
    await box.capture(blockWrite('/blocks/501/move', { block_date: '2026-09-11', start_time: '10:00' }));
    const second = await box.capture(blockWrite('/blocks/501/move', { block_date: '2026-09-11', start_time: '11:00' }));

    assert.ok(second, 'the second write was queueable');
    assert.strictEqual(await box.pending(), 2, 'the head, plus the two block moves collapsed into one');
    assert.deepStrictEqual(JSON.parse(second.body), { block_date: '2026-09-11', start_time: '11:00' }, 'the LATER position survives');
});

test('two queued resizes of the SAME block collapse the same way, and a DIFFERENT block never folds into it', async () => {
    const { box } = realOutbox([]);

    await box.capture(headWrite());
    await box.capture(blockWrite('/blocks/501/resize', { duration_minutes: 30 }));
    await box.capture(blockWrite('/blocks/501/resize', { duration_minutes: 90 }));
    await box.capture(blockWrite('/blocks/909/resize', { duration_minutes: 45 }));

    assert.strictEqual(await box.pending(), 3, 'the head + block 501\'s one collapsed resize + block 909\'s own');
});

test('two planned blocks (block.create) are never collapsed into one — a collection, not a resource', async () => {
    const { box } = realOutbox([]);

    await box.capture(blockWrite('/blocks', { title: 'Draft the memo', block_date: '2026-09-11', start_time: '09:00', duration_minutes: 30, client_token: 'a' }));
    await box.capture(blockWrite('/blocks', { title: 'Draft the memo', block_date: '2026-09-11', start_time: '09:00', duration_minutes: 30, client_token: 'b' }));

    assert.strictEqual(await box.pending(), 2, 'two blocks the reader planned, not one typed twice');
});

test('a block deleted underneath the queue: the 404 buries the write on its FIRST attempt and resurrects nothing', async () => {
    const { box, sent } = realOutbox([{ status: 404, body: JSON.stringify({ message: 'Not found.' }) }]);

    await box.capture(blockWrite('/blocks/501/resize', { duration_minutes: 90 }));

    const report = await box.drain();

    assert.strictEqual(report.dropped, 1, 'refused immediately — 404 is not a retry candidate');
    assert.strictEqual(report.sent, 0);
    assert.strictEqual(await box.pending(), 0, 'nothing left queued to replay');
    assert.strictEqual(box.dead()[0].reason, 'refused');
    assert.strictEqual(box.dead()[0].status, 404);
    assert.strictEqual(box.dead()[0].entry.url, '/blocks/501/resize');

    // A second drain has nothing to send — the deleted block is not
    // recreated, moved, or resized by anything in this pipeline.
    const again = await box.drain();

    assert.strictEqual(sent.length, 1, 'never sent again');
    assert.strictEqual(again.sent, 0);
    assert.strictEqual(again.dropped, 0);
});

test('a refusal is never replayed — buried once, and a LATER drain sends nothing for it, even across a fresh queue read', async () => {
    const { box, sent } = realOutbox([{ status: 422, body: JSON.stringify({ success: false, error: 'That time is already taken.' }) }]);

    await box.capture(blockWrite('/blocks/501/move', { block_date: '2026-09-11', start_time: '10:00' }));
    await box.drain();

    assert.strictEqual(box.dead()[0].refusal.error, 'That time is already taken.');
    assert.strictEqual(await box.pending(), 0);

    // Draining again — and again — never re-sends a buried refusal.
    await box.drain();
    await box.drain();

    assert.strictEqual(sent.length, 1);
});
