import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { el, createDocument, fire, flush } from './helpers/dom.mjs';
import { browserScript } from './helpers/typescript.mjs';
import { requireBrowserScript } from './helpers/commonjs.mjs';

// The English strings this file's assertions are written in. ⚠️ package.json's
// `test` script preloads the same module with `--import`, so naming it here changes
// nothing about how the suite runs — it is what stops a bare `node --test` on this
// file from asserting the key a string is filed under instead of the string.
import './helpers/translations.mjs';

const outbox = requireBrowserScript('resources/js/offline-outbox.js');

/**
 * The last write Phase 4 puts on the offline outbox's allowlist: an ordinary
 * per-field edit.
 *
 * ⚠️ WHAT MAKES THIS ONE DIFFERENT FROM THE THREE ALREADY THERE is that a late
 * arrival was NOT still true. Completing is a fact about a task that holds
 * whenever it lands, and a create mints its own identity; a title typed in a
 * tunnel and replayed twenty minutes later overwrote whatever the title had
 * become in the meantime, in silence. The `base` map is the whole of what
 * changes that answer, so every test below that is about queueing is also
 * about the base — a queued edit with no base is the old silent overwrite with
 * a queue in front of it, and would pass a test that only asked whether the
 * write was held.
 *
 * ⚠️ AND THE SECOND HALF IS THE HEADER. The rule is header-gated: a call site
 * that does not set `X-Offline-Queue` must go on failing offline exactly as it
 * always did, because it reads something out of the answer that a queued write
 * cannot carry.
 *
 * ⚠️ AND THE COUNT THAT USED TO ASSERT THAT IS GONE, WITH THE LAST FILE IT
 * COUNTED. It once said "eleven call sites … exactly two … the nine that do
 * not"; `list-inline.js` served `my-tasks.blade.php` alone and went with it,
 * and `task-drawer.js` went in round 5, which leaves `web/menu/row.ts` — whose
 * single header is asserted by name, not by arithmetic, in
 * `tasks-offline-move-delete.test.mjs`. The React screens reach the same
 * endpoint through their own transport, which this file has never read and
 * never counted; they are guarded where they live, in
 * `web/app/task/__tests__/TaskSurface.test.tsx` and
 * `web/screens/App/__tests__/Task.test.tsx`. What is left here is the outbox
 * itself: the vocabulary, the collapse, the base, the refusal tray and the
 * pending marker, all driven against the real modules.
 */

/**
 * The module, which is TypeScript now.
 *
 * ⚠️ THIS FILE STAYED HERE WHEN `resources/js/app/offline.js` BECAME
 * `resources/js/web/offline/offline.ts`, AND THAT IS THE DECISION RATHER THAN
 * THE LEFTOVER. Its subject is not the module alone: every test below drives
 * the REAL `offline-outbox.js` — `create()`, `makeStore()`, a drain, a collapse
 * — with the product's half installed beside it, which is the arrangement its
 * own docblock calls "no fake allowlist anywhere in here". `offline-outbox.js`
 * is still a classic script and `tests/js` still owns its other five suites;
 * moving one of the six to vitest would split that family for nothing.
 *
 * ⚠️ SO THE MODULE IS READ AS SOURCE AND EVALUATED, which is what
 * `helpers/typescript.mjs` was built for one seam earlier (`c2170571`): Node's
 * own stripper erases the types and the result runs under the same
 * `new Function('window', 'document', …)` the IIFE used, so the module's OWN
 * publisher writes the real object onto the harness's window and a renamed
 * member breaks this file for real. A hand-written stub would pin the contract
 * the code has just left.
 *
 * ⚠️ AND THE `readFileSync` LITERAL IS SPELLED OUT AT THE CALL SITE so
 * `moved-tree-paths-resolve.test.mjs` can still see it and go red if the file
 * moves again — the reason that helper takes source rather than a path.
 */
function offline(window) {
    new Function(
        'window',
        'document',
        browserScript(readFileSync('resources/js/web/offline/offline.ts', 'utf8'))
    )(window, window.document);
}
// ⚠️ THE VOCABULARY LOADS FIRST, HERE AS IN THE PAGE ENTRY. This file's
// allowlist is a projection of web/offline/commands.ts now, and a window without
// it registers no rules at all — which is the honest answer for a page that
// never loaded the list, and would make every assertion below pass for the
// wrong reason.
/**
 * The vocabulary, the way `offline()` above loads its own half.
 *
 * ⚠️ `browserScript()` RATHER THAN `evaluate()` SINCE ROUND 3, because the
 * vocabulary is TypeScript now (`web/offline/commands.ts`) and `new Function`
 * cannot run an `export`. The path stays a literal here for the same reason
 * `offline()`'s does: `moved-tree-paths-resolve.test.mjs` reads it.
 *
 * @param {object} window
 * @returns {void}
 */
function vocabulary(window) {
    new Function(
        'window',
        'document',
        browserScript(readFileSync('resources/js/web/offline/commands.ts', 'utf8'))
    )(window, window.document);
}
const MENU = 'resources/js/web/menu/row.ts';

const EDIT_URL = '/items/9/update';

/**
 * `window.t`'s own substitution: the first occurrence of each `:name`.
 *
 * @param {string} text
 * @param {object} [params]
 * @returns {string}
 */
function fill(text, params) {
    let out = String(text);

    Object.keys(params || {}).forEach((name) => {
        out = out.replace(':' + name, String(params[name]));
    });

    return out;
}

/**
 * The real allowlist, out of the real file, with nothing bound to a document.
 *
 * @returns {Array<object>}
 */
function rules() {
    const window = { t: null, document: { addEventListener: null } };

    vocabulary(window);
    offline(window);

    return window.TasksOffline.RULES;
}

/**
 * The one rule this file is about.
 *
 * @returns {object}
 */
function editRule() {
    return rules().filter((rule) => rule.label === 'edit')[0];
}

// --- the rule, and what it demands ---

test('the edit endpoint is on the list, and it is the fifth thing there', () => {
    // ⚠️ THE LIST IS NOT WRITTEN IN THE MODULE ANY MORE. It is a projection of
    // offline-commands.js — one vocabulary, pinned against the server's command
    // registry — so a further act is argued for there, not added here. `edit`
    // stays fifth: the three block acts settled 2026-09-11 are appended AFTER
    // `schedule`, not spliced in ahead of it.
    assert.deepStrictEqual(
        rules().map((rule) => rule.label),
        ['complete', 'reopen', 'create', 'create', 'edit', 'move', 'delete', 'schedule', 'plan a time block', 'move a time block', 'resize a time block'],
    );
    assert.ok(rules().every((rule) => rule.method === 'POST'));
});

test('an edit is queued only for a caller that opted in with the header', () => {
    // Only the call sites that read NOTHING out of the answer opt in. Without
    // the header the others would be handed {queued: true} where they expected
    // a stored source_url, a redraw, or a page reload — see this file's own
    // docblock on why the total is no longer stated as a number.
    const list = rules();

    assert.strictEqual(outbox.ruleFor(list, 'POST', EDIT_URL, {}), null, 'no header, no hold');
    assert.strictEqual(
        outbox.ruleFor(list, 'POST', EDIT_URL, { 'X-Offline-Queue': '1' }).label,
        'edit',
    );
    // The stamp hook is handed a bag that can only answer "is it there", and
    // the same rule has to work through it or an allowlisted write goes out
    // with no idempotency key at all.
    assert.strictEqual(
        outbox.ruleFor(list, 'POST', EDIT_URL, { has: (name) => name === 'X-Offline-Queue' }).label,
        'edit',
    );
});

test('the edit pattern is anchored, and admits nothing that lives below it', () => {
    const pattern = editRule().pattern;

    assert.ok(pattern.test('/items/9/update'));
    assert.ok(pattern.test('/items/1234/update'));
    assert.strictEqual(pattern.test('/items/9/update-all'), false);
    assert.strictEqual(pattern.test('/x/tasks/items/9/update'), false);
    assert.strictEqual(pattern.test('/items/abc/update'), false);
    // Every other `/update` in this product belongs to something that is not a
    // task, and not one of them may be swept in by a pattern about tasks.
    ['/notes/4/update', '/sections/4/update', '/spaces/4/update',
        '/labels/4/update', '/fields/4/update', '/comments/4/update']
        .forEach((path) => assert.strictEqual(pattern.test(path), false, path));
});

test('the edit was the only rule that collapsed — now every rule that collapses shares its reason: a write to a row that already exists', () => {
    // `/items/{id}/update` names a row that already exists, so two writes
    // carrying {title} for one task are two attempts at one act. Complete and
    // reopen send no body; the two creates post to a COLLECTION, where a fold
    // would delete a task the reader made and watched appear.
    //
    // ⚠️ `move a time block`/`resize a time block` JOINED IT 2026-09-11 — a
    // block's move/resize bodies are ABSOLUTE facts about a row that exists
    // (`{block_date, start_time}`, `{duration_minutes[, start_time]}`),
    // exactly the shape `edit` itself is; `plan a time block` (`block.create`)
    // does NOT join it, for `edit`'s own reason about the two `create`
    // entries: a collection, not a resource. See offline-commands.js's own
    // entries for the reasoning in full.
    assert.strictEqual(editRule().collapse, true);
    assert.deepStrictEqual(
        rules().filter((rule) => rule.collapse).map((rule) => rule.label),
        ['edit', 'move a time block', 'resize a time block'],
    );
});

test('an edit refused with no per-field verdict is still named in words', () => {
    // `edit` is deliberately absent from actNamed()'s map: the fallback IS its
    // sentence, and a second spelling of one string would make that map look
    // like a list somebody has to keep complete.
    const window = { t: null, document: { addEventListener: null } };

    vocabulary(window);
    offline(window);

    const rows = window.TasksOffline.trayRowsFor([{
        entry: { id: 'e1', url: EDIT_URL, method: 'POST', label: 'edit', body: '{"title":"x"}' },
        status: 409,
        reason: 'refused',
        refusal: { conflict: true, conflicts: [{ field: 'title', yours: 'x', theirs: 'y' }] },
    }]);

    assert.strictEqual(rows[0].act, 'An edit');
    assert.strictEqual(rows[0].taskId, 9);
});

// --- the queue, the refusal and the tray, wired to each other ---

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
 * actually sends for a partly refused edit, endpoint payload and all.
 *
 * @param {Array} conflicts
 * @param {Array} [applied]
 * @returns {string}
 */
function conflictBody(conflicts, applied) {
    return JSON.stringify({
        success: false,
        conflict: true,
        error: 'Some of this had moved on.',
        applied: applied || [],
        conflicts,
        source_url: null,
    });
}

/**
 * What the transport hands the outbox when a write could not be made.
 *
 * @param {object} [over]
 * @returns {object}
 */
function failedEdit(over) {
    return Object.assign({
        method: 'POST',
        url: EDIT_URL,
        mutating: true,
        sameOrigin: true,
        init: {
            method: 'POST',
            body: JSON.stringify({ title: 'What I typed', base: { title: 'What I saw' } }),
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Offline-Queue': '1',
            },
        },
    }, over || {});
}

/**
 * The real outbox and the real web/offline/offline.ts over one document.
 *
 * ⚠️ NO FAKE ALLOWLIST ANYWHERE IN HERE. web/offline/offline.ts installs its own
 * RULES into the box it finds, which is the seam this whole file is about: a
 * test that declared its own rule would pass whatever that file said.
 *
 * @param {Array} answers What the drain's fetch returns, in order.
 * @param {Array} [children] What the page is showing.
 * @returns {object}
 */
function boot(answers, children) {
    const document = createDocument(children || []);
    const storage = fakeStorage();
    const drained = [];
    const resent = [];
    const waiting = (answers || []).slice();
    let clock = 1000;

    const window = {
        document,
        t: (key, fallback, params) => fill(fallback, params),
        SentientOutbox: { refusalOf: outbox.refusalOf },
        TasksViewRefresh: { redraw() {} },
        // The tray's own re-send, which is a write the reader is standing in
        // front of and never a replay through the queue.
        fetch: (url, init) => {
            resent.push({ url, init, body: JSON.parse(init.body) });

            return Promise.resolve({ status: 200, text: () => Promise.resolve('{"success":true}') });
        },
    };

    const box = outbox.create({
        store: outbox.makeStore(storage, () => clock),
        now: () => clock,
        holder: 'tab-a',
        onChange: (state) => fire(document.body, 'sentient:outbox-changed', document, state),
        fetch: (url, init) => {
            drained.push({ url, init });

            const next = waiting.shift();

            if (next === undefined) {
                return Promise.resolve({ status: 200 });
            }

            return Promise.resolve({
                status: next.status,
                text: () => Promise.resolve(next.body === undefined ? '' : next.body),
            });
        },
    });

    window.SentientOutboxInstance = box;

    vocabulary(window);
    offline(window);

    return { window, document, box, storage, drained, resent };
}

const queued = (storage) => JSON.parse(storage.map.get('sentient.outbox.v1') || '[]');
const pill = (document) => document.querySelector('.tasks-outbox-pill');
const press = (document, selector) => fire(document.querySelector(selector), 'click', document);

test('an edit that could not be sent is held, and it is held with its base', async () => {
    const { box, storage } = boot([]);

    assert.ok(await box.capture(failedEdit()), 'the rule admitted it');

    const held = queued(storage);

    assert.strictEqual(held.length, 1);
    assert.strictEqual(held[0].label, 'edit');
    assert.strictEqual(held[0].collapse, true, 'the flag travels with the write it was given for');
    assert.deepStrictEqual(JSON.parse(held[0].body).base, { title: 'What I saw' });
    assert.strictEqual(held[0].headers['X-Offline-Queue'], '1', 'and the opt-in survives the store');
});

test('the same write without the header is not held at all', async () => {
    // This is the drawer's pasted-link save, the right-click menu and the seven
    // others: each reads something out of the answer, so each fails offline
    // exactly as it did before any of this existed.
    const { box, storage } = boot([]);

    const entry = await box.capture(failedEdit({
        init: {
            method: 'POST',
            body: '{"title":"What I typed","source_url":"https://example.org"}',
            headers: { Accept: 'application/json' },
        },
    }));

    assert.strictEqual(entry, null);
    assert.deepStrictEqual(queued(storage), []);
});

test('two edits of one field fold into one write carrying the EARLIEST base', async () => {
    // A title corrected three times over twenty seconds of no signal is three
    // writes to one field of one row, and only the last is a value anybody
    // meant to keep. The head is never a candidate — it is what a drain sends —
    // so the tick in front of them is what makes the two behind it adjacent.
    const { box, storage } = boot([]);

    await box.capture({
        method: 'POST',
        url: '/items/4/complete',
        mutating: true,
        sameOrigin: true,
        init: { method: 'POST', body: '{}', headers: { Accept: 'application/json' } },
    });
    await box.capture(failedEdit({
        init: Object.assign({}, failedEdit().init, {
            body: JSON.stringify({ title: 'What I typ', base: { title: 'What I saw' } }),
        }),
    }));
    await box.capture(failedEdit({
        init: Object.assign({}, failedEdit().init, {
            body: JSON.stringify({ title: 'What I typed', base: { title: 'What I typ' } }),
        }),
    }));

    const held = queued(storage);

    assert.strictEqual(held.length, 2, 'the tick, and one edit');
    assert.deepStrictEqual(
        JSON.parse(held[1].body),
        // ⚠️ THE LATER VALUE WITH THE EARLIER BASE. The later entry's base names
        // a value that never reached the server — the earlier write is still in
        // this queue — so sending it would have the server compare against
        // something only this browser ever held.
        { title: 'What I typed', base: { title: 'What I saw' } },
    );
});

test('two edits of DIFFERENT fields of one task stay two writes', () => {
    // Exact equality of the field SET, never a subset: this file cannot know
    // whether an extra key is additive or modal.
    const { box } = boot([]);

    assert.ok(box, 'built');
    assert.strictEqual(
        outbox.collapse(
            { collapse: true, method: 'POST', url: EDIT_URL, headers: {}, body: '{"title":"a","base":{"title":"x"}}' },
            { collapse: true, method: 'POST', url: EDIT_URL, headers: {}, body: '{"priority":"high","base":{"priority":"low"}}' },
        ),
        null,
    );
});

test('a refused edit reaches the tray with both values, and keep-mine resolves it', async () => {
    // ⚠️ THE WHOLE POINT OF THE PHASE, END TO END. The write is held because
    // there is no network, the drain gets a 409 naming the one field somebody
    // else moved, the outbox buries it with the server's projection of that
    // answer, the pill goes red, the panel draws both values, and "keep mine"
    // re-sends the ONE field with `base` set to what the server said it holds —
    // which App\Services\EditBase then finds equal to the current value
    // and applies. No endpoint exists for any of that but the edit itself.
    const { document, box, resent } = boot([{
        status: 409,
        body: conflictBody([{ field: 'title', yours: 'What I typed', theirs: 'What they typed' }], ['priority']),
    }]);

    await box.capture(failedEdit());
    await box.drain();
    await flush();

    assert.strictEqual(pill(document).getAttribute('data-tone'), 'danger');
    assert.strictEqual(
        pill(document).textContent,
        '1 change could not be saved and was dropped.',
    );

    press(document, '.tasks-outbox-pill');

    assert.strictEqual(document.querySelectorAll('.tasks-conflict-tray__entry').length, 1);
    assert.strictEqual(document.querySelector('.tasks-conflict-tray__what').textContent, 'An edit · Task #9');
    assert.strictEqual(document.querySelector('.tasks-conflict-tray__field-name').textContent, 'Title');
    assert.deepStrictEqual(
        document.querySelectorAll('.tasks-conflict-tray__value-text').map((node) => node.textContent),
        ['What I typed', 'What they typed'],
    );
    assert.match(document.querySelector('.tasks-conflict-tray__applied').textContent, /^1 other field/);

    press(document, '[data-choice="mine"]');
    await flush();

    assert.strictEqual(resent.length, 1);
    assert.strictEqual(resent[0].url, EDIT_URL);
    assert.deepStrictEqual(resent[0].body, {
        title: 'What I typed',
        base: { title: 'What they typed' },
    });
    assert.strictEqual(
        resent[0].init.headers['X-Idempotency-Key'],
        undefined,
        'a new act under a new base, never the key the server has already answered',
    );
    assert.deepStrictEqual(box.dead(), [], 'and the refusal is gone from the queue, not just from the panel');
    assert.strictEqual(pill(document).hidden, true);
});

// --- the row says so while it waits ---

test('the marker comes off when the queue empties, and the row is left alone', () => {
    // An edit's marker is not a create's: the node is a real task the reader
    // can go on using, so only the class goes — the row itself stays, and the
    // redraw that follows puts the server's own markup back.
    const { document, box } = boot([], [el('tr', { class: 'tasks-row is-outbox-pending', 'data-task-id': '9' })]);

    assert.ok(box);
    fire(document.body, 'sentient:outbox-changed', document, { pending: 0, parked: false, dead: [] });

    assert.strictEqual(document.querySelectorAll('.is-outbox-pending').length, 0);
    assert.strictEqual(document.querySelectorAll('[data-task-id="9"]').length, 1, 'the row is still there');
});

test('markPendingTask marks by id, because an edit s subject is a task', () => {
    // web/completeToggle.ts starts at a checkbox inside the row it is about; the
    // drawer is a panel that is not a drawing of any row, and has an id.
    const one = el('tr', { 'data-task-id': '9' });
    const two = el('div', { 'data-task-id': '9' });
    const other = el('tr', { 'data-task-id': '10' });
    const document = createDocument([one, two, other]);
    const window = {
        document,
        t: (key, fallback) => fallback,
        SentientOutboxInstance: { allow() {}, clearDead() {} },
    };

    vocabulary(window);
    offline(window);
    window.TasksOffline.markPendingTask(9);

    assert.strictEqual(one.classList.contains('is-outbox-pending'), true);
    assert.strictEqual(two.classList.contains('is-outbox-pending'), true);
    assert.strictEqual(other.classList.contains('is-outbox-pending'), false);

    window.TasksOffline.markPendingTask('');
    window.TasksOffline.markPendingTask(null);
    window.TasksOffline.markPendingTask(undefined);

    assert.strictEqual(document.querySelectorAll('.is-outbox-pending').length, 2, 'no id, nothing marked');
});

// --- and the call sites that may not opt in ---

// ⚠️ THREE CASES RETIRED HERE WITH `resources/js/app/task-drawer.js` (round
// 5, 2026-09-18), and the one that mattered is now a fix rather than a test.
//
// "Exactly two vanilla call sites set the header on an edit" was a count over
// two files, one of which is gone. Its own comment already admitted the scope
// was wrong — `useMineRowEdit.ts:130` sets the same header on the same
// endpoint and about twenty other files under `resources/js/web/` set it on
// endpoints of their own, none of them read here — so with the drawer deleted
// the half that is left is `web/menu/row.ts`'s single delete, which
// `tasks-offline-move-delete.test.mjs`'s "the delete opts in and hands the
// menu something to draw" asserts byte for byte already.
//
// "The drawer holds a plain field save and never the pasted-link one" is
// ALREADY-COVERED against the React panel, which is where the writes are:
// `web/screens/App/__tests__/Task.test.tsx` drives the title (`:819-837`), the
// description (`:1617-1618`), the priority (`:1691-1748`) and the paste
// exception (`:2011-2049`).
//
// "The drawer says which kind of save it was, and does not refetch a queued
// one" HAD NO SUCCESSOR AT ALL, and round 5's triage found that out by asking.
// `TaskSurface.tsx` sent `HELD_IF_OFFLINE` on title, description and priority
// — so those writes really were queued offline — and then branched on
// `result.kind === 'refused'` alone, treating `'queued'` exactly like `'ok'`:
// no `markTaskPending`, no `outbox_saved_here`, and a `reask()` that repainted
// the panel from a server which had never seen the edit, so the reader watched
// their own change revert. Every other queue-aware write surface in the
// product branches on it. That is fixed rather than retired, and the
// invariant this case carried is asked of the real component in
// `web/app/task/__tests__/TaskSurface.test.tsx` — the task marked pending, the
// sentence said, and the one fetch that must not be made.

test('the sentence the drawer says is translated in all three locales', () => {
    ['en', 'it', 'es'].forEach((locale) => {
        const lang = readFileSync(`lang/${locale}/app.php`, 'utf8');

        assert.ok(lang.includes("'outbox_saved_here' =>"), locale);
    });
});
