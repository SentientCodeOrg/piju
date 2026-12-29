/**
 * Ticking a task off.
 *
 * ⚠️ FOUR `tests/js` FILES CAME HERE, AND ALL FOUR ARE GONE. Every one of them
 * stood `resources/js/app/complete-toggle.js` up under
 * `new Function("window", "document", source)`, which `node --test` can no
 * longer do to `resources/js/web/completeToggle.ts`: `resources/js/package.json`
 * pins `"type": "commonjs"` for the scripts under it, so a `.ts` file there is
 * CommonJS and its `export` statements are a syntax error. The assertions are
 * carried over one for one, under the headings the files had:
 *
 *   - `tasks-complete-toggle.test.mjs` — the class-less row
 *   - `tasks-list-controls.test.mjs`   — the two pure rules
 *   - `tasks-blocked-chip.test.mjs`    — the "waiting for" marker
 *   - `tasks-subtask-count.test.mjs`   — "2/5" on a parent's caret
 *
 * ⚠️ AND THE THREE DOM SECTIONS RUN AGAINST A REAL DOCUMENT NOW, WHERE THEY
 * RAN AGAINST HAND-WRITTEN `querySelectorAll` STUBS. Two of those stubs existed
 * only to tell selectors apart — `tasks-subtask-count.test.mjs`'s own header
 * says so: "the stub distinguishes the two selectors rather than pretending to
 * be a browser". jsdom tells them apart because it IS a browser, which is
 * strictly the stronger answer to the same question, and it is what lets the
 * caret fixture carry BOTH of the hooks the module walks rather than one node
 * standing in for either.
 *
 * ⚠️ ONE DIFFERENCE WORTH SAYING OUT LOUD: THERE IS NO `PijuT` HERE.
 * `package.json`'s `test` script preloads `tests/js/helpers/translations.mjs`
 * with `--import`, so the deleted files ran with the real English strings
 * installed; `npm run test:web` does not, and a key comes back as itself. No
 * assertion below reads a sentence — `blockedWords()`'s tooltip is written and
 * never inspected, exactly as it was there — so nothing turns on it. The
 * translator's own behaviour is pinned where it always was, in
 * `tests/js/tasks-drawer-merge.test.mjs`, which still evaluates THIS module's
 * source with a translation map of its choosing.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { offerCompleteChildren } = vi.hoisted(() => ({ offerCompleteChildren: vi.fn() }));

vi.mock('../undo', () => ({ offerCompleteChildren }));

import source from '../completeToggle.ts?raw';
import {
  actionFor,
  countUnder,
  plural,
  progress,
  setBlocked,
  shiftBlocked,
  toggle
} from '../completeToggle';
import type { CompleteApi } from '../completeToggle';

/** What the module put on the window when this file imported it. */
function published(): CompleteApi {
  return (window as unknown as { TasksComplete: CompleteApi }).TasksComplete;
}

/** Let every promise chain in flight finish — microtasks, never a timer. */
async function flush(turns = 32): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

/** What the endpoint answers, keyed by path, and what it was asked for. */
function serve(routes: Record<string, { ok?: boolean; body: unknown }> = {
  '/items/7/complete': { body: { success: true, dependents: [] } }
}): { paths(): string[] } {
  const asked: string[] = [];

  vi.stubGlobal('fetch', (path: string) => {
    asked.push(path);

    const route = routes[path];

    return Promise.resolve({
      ok: route ? route.ok !== false : false,
      json: (): Promise<unknown> => Promise.resolve(route ? route.body : {})
    } as unknown as Response);
  });

  return { paths: (): string[] => asked };
}

/**
 * One task, drawn however the caller says, with a tick box inside it.
 *
 * @param attrs What the row carries — a class, an attribute, or both.
 * @param id The task's id, which the box also names.
 */
function row(attrs: Record<string, string>, id = '7'): { item: HTMLElement; box: HTMLInputElement } {
  const item = document.createElement('div');

  Object.keys(attrs).forEach(function (name: string): void {
    item.setAttribute(name, attrs[name]);
  });

  item.setAttribute('data-task-id', id);

  const box = document.createElement('input');

  box.type = 'checkbox';
  box.setAttribute('data-complete', id);
  item.appendChild(box);
  document.body.appendChild(item);

  return { item, box };
}

/** Tick the box and let the chain it starts finish. */
async function tick(box: HTMLInputElement): Promise<void> {
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));

  await flush();
}

beforeEach(() => {
  document.body.innerHTML = '';
  offerCompleteChildren.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── the class-less row ──────────────────────────────────────────────────────
//
// ⚠️ THE WALL THIS PINS, AND WHY IT IS WORTH A SUITE OF ITS OWN. `itemOf()`
// resolved the row a tick box belongs to with `closest('.tasks-row,
// .tasks-card')`, and the `change` listener RETURNS on a null — so on a React
// row the box was drawn, was pressed, and did nothing whatever: no request, no
// refusal, nothing on screen. `@piju/ui` exposes no `className`, so such a row
// cannot wear either class even in principle; it marks itself `data-task-row`,
// the opt-in `web/menu/row.ts`'s `MENU_TARGETS` and `web/cursor/row.ts`'s `ROWS`
// already read.
//
// ⚠️ AND THIS SECTION RUNS THE MODULE RATHER THAN READING IT. A scan over the
// source can say the selector contains the mark; only a press can say the box
// reaches the endpoint. The whole failure was one silent `return`.
//
// ⚠️ IT IS A SHARED SURFACE. My tasks, the board, the list, the calendar and
// Plan all load this file, so the Blade shapes are asserted here beside the
// class-less one — a fix that took a class away would be a fix that broke five
// screens.

it("a React row's box reaches the endpoint, though it wears no class", async () => {
  const { box } = row({ 'data-task-row': '' });
  const server = serve();

  await tick(box);

  expect(server.paths()).toEqual(['/items/7/complete']);
});

/**
 * ⚠️ THE FIVE SCREENS THAT ALREADY WORKED HAVE TO GO ON WORKING. The opt-in is
 * added BESIDE the two classes, never instead of them: a list row, a board card
 * and the drawer's own sub-task rows are all `.tasks-row` or `.tasks-card`, and
 * this file is loaded by every one of those views.
 */
it('a list row and a board card are untouched', async () => {
  for (const drawn of [{ class: 'tasks-row' }, { class: 'tasks-card' }]) {
    document.body.innerHTML = '';

    const { box } = row(drawn);
    const server = serve();

    await tick(box);

    expect(server.paths(), JSON.stringify(drawn)).toEqual(['/items/7/complete']);
  }
});

/**
 * ⚠️ AND IT IS AN OPT-IN, NOT A WIDENING. `[data-task-id]` alone sits on nodes
 * all over this product which are not a row or a card and have no completion to
 * record — a chip, a menu row, a grip, the drawer's own panel. A box that found
 * one of those would post against whatever task the node happened to name.
 */
it('a box with no row above it still reaches nothing', async () => {
  const { box } = row({});
  const server = serve();

  await tick(box);

  expect(server.paths(), 'a bare [data-task-id] is not a row').toEqual([]);
});

// ⚠️ HOME'S AND PLAN'S TOP-PRIORITY ROW has its own tick and its own mark (2026-10-19-home-week-and-day-focus.md);
// it is deliberately not `[data-task-row]`, which would enlist it in the row cursor, the swipe and the booking drag.
it('a tick inside the priority row reaches the endpoint, and the row is not struck by a task-row style', async () => {
  const { item, box } = row({ 'data-priority-row': '' });
  const server = serve();

  await tick(box);

  expect(server.paths()).toEqual(['/items/7/complete']);
  expect(item.hasAttribute('data-task-row')).toBe(false);
});

it('the mark names no class, and the two classes are still named', () => {
  const at = source.indexOf('function itemOf(');
  const body = source.slice(at, source.indexOf('\n}', at));

  expect(body).toContain("closest('.tasks-row, .tasks-card, [data-task-row], [data-priority-row]')");

  // ⚠️ TWO CLASS-LESS ENTRIES, AND ONLY THESE — `MENU_TARGETS`'s own rule: each
  // is an opt-in mark, never a widening.
  const classless = /closest\('([^']+)'\)/
    .exec(body)![1]
    .split(', ')
    .filter((one) => !one.includes('.'));

  expect(classless).toEqual(['[data-task-row]', '[data-priority-row]']);
});

/**
 * ⚠️ AND THE GATE IS WHAT MADE THE WALL SILENT. `itemOf()` answering null is
 * not an error path — it is the listener deciding this press was not about a
 * task at all — so a row it could not resolve produced no request and no
 * refusal, which is the one failure shape a reader cannot report.
 */
it('an unresolved row is returned on, which is why the wall said nothing', () => {
  const at = source.indexOf('const item = itemOf(box);');
  const after = source.slice(at, at + 200);

  expect(after, 'the guard is what the fix is about').toContain('if (!item) {');
  expect(after.indexOf('if (!item) {')).toBeLessThan(after.indexOf('return;'));
});

// ── the two pure rules ──────────────────────────────────────────────────────
//
// The helpers are pure so the two rules that matter — which endpoint a box
// means, and how a parent's caret counts — are testable without a table.

it('a ticked box closes the task and an unticked one reopens it', () => {
  expect(actionFor(true)).toBe('complete');
  expect(actionFor(false)).toBe('reopen');
});

it("a parent's caret counts what is done among ALL its children", () => {
  expect(progress([{ done: true }, { done: false }, { done: true }])).toBe('2/3');
  expect(progress([])).toBe('0/0');
});

it('a child nobody may edit still counts, because it counts state not boxes', () => {
  // Read off `is-done`, not off the checkboxes: a row from a board the reader
  // only reads carries no box at all, and counting boxes would make the parent
  // claim 0/2 the moment one appeared.
  expect(progress([{ done: true }, { done: true }])).toBe('2/2');
});

/**
 * ⚠️ THE NAMESPACE IS THE SAME OBJECT, MEMBER BY MEMBER, AND THAT IS A QUESTION
 * THE OLD HARNESS COULD NOT ASK. `tasks-list-controls.test.mjs` reached these
 * through `window.TasksComplete` because a `new Function` evaluation has no
 * other door; here the module's exports and its published object can be
 * compared by IDENTITY, which is what "one implementation" actually means.
 */
it('every member of the global is one of this module’s own functions', () => {
  const api = published();

  expect(api.actionFor).toBe(actionFor);
  expect(api.progress).toBe(progress);
  expect(api.toggle).toBe(toggle);
  expect(api.refreshParentCount).toBe(countUnder);
  expect(api.plural).toBe(plural);
  expect(api.setBlocked).toBe(setBlocked);
  expect(api.shiftBlocked).toBe(shiftBlocked);
});

/**
 * ⚠️ THE THREE PURE ONES LAND BEFORE THE DOM GUARD AND THE OTHER FOUR AFTER IT,
 * which is what `web/seams.ts` describes when it spells `toggle` optional on an
 * already-optional object. `tasks-list-controls.test.mjs` proved it by handing
 * the IIFE `{ addEventListener: null }`; the same document, the same answer.
 *
 * ⚠️ AND IT RUNS LAST ON PURPOSE. The re-import publishes onto a window of its
 * own, so the module every test above holds is untouched — but the module
 * registry is reset either way, and a test that imported afterwards would get a
 * second evaluation with a second `change` listener on the document.
 */
it('a document with no listeners gets the pure helpers and nothing else', async () => {
  const host: { TasksComplete?: CompleteApi } = {};

  vi.stubGlobal('window', host);
  vi.stubGlobal('document', { addEventListener: null });
  vi.resetModules();

  await import('../completeToggle');

  expect(Object.keys(host.TasksComplete!)).toEqual(['actionFor', 'progress', 'toggle']);

  vi.unstubAllGlobals();
  vi.resetModules();
});

// ── the "waiting for" marker ────────────────────────────────────────────────
//
// ⚠️ THE BUG THIS PINS. The chip was rendered by the server once and never
// written to again — so adding a blocker in the drawer left the row saying
// nothing was in the way, and this module reads exactly that chip before it
// asks whether to finish something that is still waiting. The question the
// whole feature exists for never came. The mirror was as wrong: finishing a
// blocker left its dependents claiming to be held up by work that was done.
//
// ⚠️ AND TWO WAYS OF BEING INVISIBLE. A list row hides its chip with `hidden`,
// a board card with `is-empty`, because the card's meta row draws every fact
// whether or not it has an answer. One writer has to keep both true, and the
// reader has to trust neither — the COUNT is the fact.

/** One drawing of a task, carrying the marker at the count given. */
function marked(taskId: number | string, count: number): { chip: HTMLElement; slot: HTMLElement } {
  const item = document.createElement('div');

  item.setAttribute('data-task-id', String(taskId));

  const chip = document.createElement('span');

  chip.setAttribute('data-blocked-chip', '');

  const slot = document.createElement('span');

  slot.setAttribute('data-blocked-count', '');
  slot.textContent = String(count);
  chip.appendChild(slot);
  chip.hidden = count === 0;
  chip.classList.toggle('is-empty', count === 0);
  item.appendChild(chip);
  document.body.appendChild(item);

  return { chip, slot };
}

/** A drawing of the same task that carries no marker — the front page's event row. */
function unmarked(taskId: number | string): void {
  const item = document.createElement('div');

  item.setAttribute('data-task-id', String(taskId));
  document.body.appendChild(item);
}

it('a count written on is drawn, on the row and on the card alike', () => {
  const list = marked(9, 0);
  const card = marked(9, 0);

  setBlocked(9, 2);

  for (const drawn of [list, card]) {
    expect(drawn.slot.textContent).toBe('2');
    expect(drawn.chip.hidden).toBe(false);
    expect(drawn.chip.classList.contains('is-empty')).toBe(false);
  }
});

/**
 * ⚠️ EVERY MATCH, NOT THE FIRST. My tasks draws a card and a row for the same
 * task; two of them agreeing and one not is worse than none being right.
 */
it('the last blocker going takes the marker with it', () => {
  const list = marked(9, 1);

  setBlocked(9, 0);

  expect(list.slot.textContent).toBe('0');
  expect(list.chip.hidden).toBe(true);
  expect(list.chip.classList.contains('is-empty')).toBe(true);
});

/**
 * Completing a task takes it out of the way of everything that waits for it
 * directly, by exactly one each — which is why the server sends those ids with
 * the answer rather than the page asking what every count now is.
 */
it('finishing a blocker moves its dependents by one', () => {
  const two = marked(1, 2);
  const one = marked(2, 1);

  shiftBlocked([1, 2], -1);

  expect(two.slot.textContent).toBe('1');
  expect(two.chip.hidden).toBe(false);
  expect(one.slot.textContent).toBe('0');
  expect(one.chip.hidden).toBe(true);
});

it('reopening one puts it back', () => {
  const freed = marked(2, 0);

  shiftBlocked([2], 1);

  expect(freed.slot.textContent).toBe('1');
  expect(freed.chip.hidden).toBe(false);
});

/** A count can never be talked below zero by a stray adjustment. */
it('a count never goes negative', () => {
  const free = marked(3, 0);

  shiftBlocked([3], -1);

  expect(free.slot.textContent).toBe('0');
});

/**
 * ⚠️ THE FRONT PAGE DRAWS A TASK AS AN EVENT ROW TOO — a title, a board, a
 * date, and no blocker chip at all — and those cards sit ABOVE the one whose
 * row carries the chip. shiftBlocked() used to read the count off the FIRST
 * node bearing the id, so it read nought off the event row, added the step to
 * that, and wrote the wrong total onto every copy including the real chip.
 */
it('a chipless copy of the task does not decide the count', () => {
  unmarked(7);

  const list = marked(7, 3);

  shiftBlocked([7], -1);

  expect(list.slot.textContent).toBe('2');
  expect(list.chip.hidden).toBe(false);
});

/** And a page holding only chipless copies has nothing to correct. */
it('a task drawn only as an event row is left alone', () => {
  unmarked(8);

  expect(() => shiftBlocked([8], -1)).not.toThrow();
});

/** A task with no row or card on this page is simply not drawn. */
it('a task that is not on the page is left alone', () => {
  expect(() => setBlocked(404, 3)).not.toThrow();
  expect(() => shiftBlocked([404], -1)).not.toThrow();
});

// ── "2/5" on a parent's caret ───────────────────────────────────────────────
//
// ⚠️ THE BUG THIS PINS. A sub-task row and the "Add sub-task" row under it both
// carry `data-child-of` — that is deliberate, and it is what folds the composer
// away with the branch it belongs to — so counting every `[data-child-of]`
// counted the composer as a task. A parent with two sub-tasks read "0/3" the
// moment either of them was ticked, and "1/3" when both were done. The number
// was wrong on every branch a reader could add to, which is every branch they
// can edit.

/**
 * A branch's rows, and the caret that counts them.
 *
 * ⚠️ BOTH HOOKS, because the module walks both. The count used to live inside
 * the disclosure button; the twisty is a gutter control at the head of the row
 * now and the count is a `[data-subcount]` badge beside the name. A parent
 * whose own parent is on screen has one of each, and the stub this replaces
 * could only ever answer with a single node for either selector.
 */
function branch(
  rows: Array<{ parentId: number | string; done?: boolean; isRow?: boolean }>,
  caretFor: number | string
): { twisty: HTMLElement; badge: HTMLElement } {
  rows.forEach(function (spec): void {
    const node = document.createElement('div');

    if (spec.isRow !== false) {
      node.classList.add('tasks-row--child');
    }

    if (spec.done) {
      node.classList.add('is-done');
    }

    node.setAttribute('data-child-of', String(spec.parentId));
    document.body.appendChild(node);
  });

  function caret(hook: string): HTMLElement {
    const holder = document.createElement('div');

    holder.setAttribute(hook, String(caretFor));

    const count = document.createElement('span');

    count.classList.add('tasks-disclose-count');
    holder.appendChild(count);
    document.body.appendChild(holder);

    return count;
  }

  return { twisty: caret('data-disclose'), badge: caret('data-subcount') };
}

it('the Add sub-task row is not one of the sub-tasks', () => {
  const { twisty, badge } = branch(
    [
      { parentId: 9, done: true },
      { parentId: 9, done: false },
      // The composer. It carries data-child-of and it is not a task.
      { parentId: 9, done: false, isRow: false }
    ],
    9
  );

  published().refreshParentCount!(9);

  expect(twisty.textContent).toBe('1/2');
  expect(badge.textContent).toBe('1/2');
});

it('a branch nobody may add to counts the same', () => {
  // A reader with no edit right gets no composer, which is why the bug was
  // invisible to anybody testing as a viewer.
  const { twisty } = branch(
    [
      { parentId: 4, done: true },
      { parentId: 4, done: true }
    ],
    4
  );

  countUnder(4);

  expect(twisty.textContent).toBe('2/2');
});

it("another parent's sub-tasks are not counted into this one", () => {
  const { twisty } = branch(
    [
      { parentId: 9, done: false },
      { parentId: 12, done: true },
      { parentId: 12, done: true }
    ],
    9
  );

  countUnder(9);

  expect(twisty.textContent).toBe('0/1');
});

it('a parent with no badge on screen is left alone rather than thrown at', () => {
  // The badge is rendered only where there is something to count, and a
  // sub-task whose own children the list no longer draws carries a
  // [data-subcount] span instead — which this must not try to write into.
  const { twisty, badge } = branch([{ parentId: 9, done: false }], 77);

  countUnder(9);

  expect(twisty.textContent).toBe('');
  expect(badge.textContent).toBe('');
});

it('no parent means nothing to count', () => {
  const { twisty } = branch([{ parentId: 9, done: false }], 9);

  countUnder(null);
  countUnder('');

  expect(twisty.textContent).toBe('');
});

// ── the "still open" toast — dev-docs/2026-09-26-subtask-tick-and-open-
// children-toast.md, "The toast → Web", call site 1 ─────────────────────────

it('offers offerCompleteChildren once, with the mapped ids, on a complete answer that carries open sub-tasks', async () => {
  const { box } = row({ 'data-task-row': '' });

  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      ok: true,
      json: (): Promise<unknown> => Promise.resolve({ success: true, openSubtaskIds: ['5', 6] })
    } as unknown as Response)
  );

  await tick(box);

  expect(offerCompleteChildren).toHaveBeenCalledTimes(1);

  const [ids, reload] = offerCompleteChildren.mock.calls[0];

  expect(ids).toEqual([5, 6]);
  expect(typeof reload).toBe('function');
});

it('never offers on a reopen, even where the last complete answer carried ids', async () => {
  const { box } = row({ 'data-task-row': '' });

  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      ok: true,
      json: (): Promise<unknown> => Promise.resolve({ success: true, openSubtaskIds: [5, 6] })
    } as unknown as Response)
  );

  box.checked = false;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();

  expect(offerCompleteChildren).not.toHaveBeenCalled();
});

it('never offers on a queued (offline) answer', async () => {
  const { box } = row({ 'data-task-row': '' });

  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      ok: true,
      json: (): Promise<unknown> => Promise.resolve({ success: true, queued: true, openSubtaskIds: [5, 6] })
    } as unknown as Response)
  );

  await tick(box);

  expect(offerCompleteChildren).not.toHaveBeenCalled();
});

it('never offers when the complete answer carries no open sub-tasks', async () => {
  const { box } = row({ 'data-task-row': '' });

  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      ok: true,
      json: (): Promise<unknown> => Promise.resolve({ success: true })
    } as unknown as Response)
  );

  await tick(box);

  expect(offerCompleteChildren).not.toHaveBeenCalled();
});

it('puts openSubtaskIds on the tasks:task-completed detail', async () => {
  const { box } = row({ 'data-task-row': '' });
  const detail = vi.fn();

  document.addEventListener('tasks:task-completed', (event) => detail((event as CustomEvent).detail));

  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      ok: true,
      json: (): Promise<unknown> => Promise.resolve({ success: true, openSubtaskIds: [5, 6] })
    } as unknown as Response)
  );

  await tick(box);

  expect(detail).toHaveBeenCalledWith(expect.objectContaining({ openSubtaskIds: [5, 6] }));
});
