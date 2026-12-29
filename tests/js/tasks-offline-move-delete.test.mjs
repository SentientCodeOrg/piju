import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';

/**
 * Which call sites may have a move or a delete held, and what they draw when
 * one is.
 *
 * ⚠️ THE HEADER IS A CLAIM AND THIS IS WHERE IT IS CHECKED. offline-commands.js
 * holds `task.move` and `task.delete` behind `X-Offline-Queue`, which means the
 * outbox queues neither unless the caller says it can draw what it queued. That
 * is a claim about a CALL SITE and cannot be tested anywhere the call site is
 * not — so, like tasks-offline-edit.test.mjs's own count, this reads the files.
 *
 * ⚠️ AND EVERY ONE OF THE REFUSALS BELOW IS A REAL PATH THAT WOULD BREAK. The
 * undo redraws the list; the section picker redraws; the keyboard move's branch
 * case redraws; every other delete in the product reloads the page — and a
 * reload with no network is served the CACHED document by the service worker,
 * so the row the reader just deleted comes back. Each of them handed
 * `{success: true, queued: true}` would report success and show the reader the
 * opposite of what they asked for.
 *
 * ⚠️ TWO OF ITS SIX CASES ASKED THIS OF `resources/js/app/task-drawer.js`, AND
 * WENT WITH IT (round 5, 2026-09-18). Both were negatives — that the drawer's
 * own move and its own delete carried no `X-Offline-Queue` header — and both
 * were already vacuous before the file was deleted: the file declared the
 * header once and used it at exactly one call site, `saveField()`, which is a
 * FIELD save, so neither pattern could ever have matched anything. The live
 * successor's offline behaviour is asked of the React panel itself, in
 * `web/app/task/__tests__/TaskSurface.test.tsx` and
 * `web/screens/App/__tests__/Task.test.tsx`, which drive the writes rather than
 * counting header spellings.
 */

const MENU = 'resources/js/web/menu/row.ts';

const read = (path) => readFileSync(path, 'utf8');
const count = (text, pattern) => (text.match(pattern) || []).length;

// --- the delete ---

test('the delete opts in and hands the menu something to draw', () => {
    // ⚠️ EVERY OTHER WRITE IN THAT MENU ANSWERS BY ASKING THE SERVER TO DRAW
    // THE VIEW AGAIN, and its fallback is `location.reload()` — which offline
    // is served the CACHED document, bringing the deleted row straight back.
    // The fourth argument is what makes the header honest.
    const menu = read(MENU);

    assert.strictEqual(count(menu, /X-Offline-Queue/g), 1);
    assert.ok(/'\/delete'[^)]*\{ 'X-Offline-Queue': '1' \}\)/.test(menu), 'and it is the delete');
    assert.ok(/function \(\) \{ forgetRows\(id, mode\); \}/.test(menu));
});

test('the queued branch runs before anything asks the server', () => {
    const menu = read(MENU);
    const body = menu.slice(menu.indexOf('function thenReload('));
    const queuedAt = body.indexOf('parsed.queued === true');
    const refreshAt = body.indexOf('win.TaskDrawer.reload');

    assert.ok(queuedAt > 0 && queuedAt < refreshAt);
});

test('forgetRows takes every drawing of the task, and the branch only when asked', () => {
    // My tasks draws a card AND a row for one task, and a sub-task appears
    // again inside its parent's branch. One gone and two left is worse than
    // none: the reader cannot tell which of the three is true.
    //
    // ⚠️ AND THE BRANCH IS THE READER'S OWN ANSWER. The delete dialog asks what
    // becomes of the sub-tasks; taking them off the screen under `promote` —
    // "keep them" — answered that question for them, and left nothing to do
    // about it until the queue drained, which can be a session later.
    const menu = read(MENU);
    const helper = menu.slice(menu.indexOf('function forgetRows('));
    const body = helper.slice(0, helper.indexOf('\n    }'));

    assert.ok(body.includes('[data-task-id="'), 'every node showing the task');
    assert.ok(body.includes('tbody.tasks-child-group[data-children-of="'), 'and its children');
    assert.ok(/mode !== 'promote'/.test(body), 'but only where the answer was to delete them');
    assert.ok(/forgetRows\(id, mode\)/.test(menu), 'and the answer reaches it');
});

test('forgetRows coerces the id rather than pasting it into a selector', () => {
    // ⚠️ IT RUNS IN THE ONE BRANCH WITH NOTHING BEHIND IT. A value that is not
    // a plain number makes querySelectorAll throw a SyntaxError, thenReload()
    // has already returned, and the write stays queued with the row still on
    // screen — the exact state the branch exists to prevent.
    const menu = read(MENU);
    const helper = menu.slice(menu.indexOf('function forgetRows('));

    assert.ok(/const named = String\(Number\(id\) \|\| 0\);/.test(helper));
    assert.ok(/if \(named === '0'\) \{/.test(helper), 'and an id that is not one asks for nothing');
});
