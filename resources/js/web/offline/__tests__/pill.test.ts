/**
 * The pill at the foot of the screen, and the marker on a row whose tick has
 * not left the machine — the two surfaces `web/offline/offline.ts` draws that
 * a reader sees only when something has already gone wrong: a lapsed
 * session, a write the server refused. The sentences are asserted in
 * `./offline.test.ts`; this is about what happens to the DOM.
 *
 * ⚠️ THIS IS `tests/js/tasks-offline-pill.test.mjs`, QUESTION FOR QUESTION,
 * the same move `./offline.test.ts` made for `tests/js/tasks-offline.test.mjs`
 * and for the same reason: `node --test` cannot import this module, so the
 * module picks the runner.
 *
 * ⚠️ THE OLD HARNESS'S `boot()` BUILT A FRESH FAKE OUTBOX AND WINDOW FOR EVERY
 * TEST, WHICH `install()` NEEDS *BEFORE* THE MODULE EVALUATES. `offline.ts`'s
 * `install()` reads `window.SentientOutboxInstance` once, synchronously, the
 * moment the module runs — `if (host) { host.TasksOffline = published;
 * install(host); }` at its own end — so `load()` here is `./offline.test.ts`'s
 * harness with the one thing that file never needed: an outbox (or none)
 * planted before the dynamic `import()`, not after. `window.TasksViewRefresh`
 * is different — the listener reads `seams.TasksViewRefresh` fresh inside its
 * closure every time the event fires — so a test may set it any time before
 * dispatching `sentient:outbox-changed`.
 *
 * ⚠️ AND THE LAST OLD TEST CANNOT BE PORTED THE WAY IT WAS WRITTEN. It read
 * `document.listeners.get('sentient:outbox-changed')` on the hand-made fake
 * document's own registry to prove nothing had bound. jsdom keeps no such
 * registry to inspect, and the port publishes all sixteen `TasksOffline`
 * members from module scope before either of `install()`'s guards fire, which
 * no longer depends on whether anything bound. So the absence of binding is
 * shown here the only way jsdom allows: dispatch the event with no outbox in
 * place and show nothing happened — no pill drawn, nothing in the document.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translator } from './strings';

import commandsSource from '../commands.ts?raw';
import { browserScript } from '../../../../../tests/js/helpers/typescript.mjs';

/** One allowlist rule, as `offline.ts` projects it out of the vocabulary. */
interface OutboxRule {
  method: string;
  pattern: RegExp;
  label?: string;
  header?: string;
}

interface OfflineApi {
  markPending(item: Element | null): void;
}

/** The vocabulary, published onto this window exactly as the page entry does. */
function installVocabulary(): void {
  new Function('window', browserScript(commandsSource))(window);
}

const globals = globalThis as unknown as { PijuT?: typeof translator };
// ⚠️ A LOCAL CAST, NOT `declare global`, for the same reason `./offline.test.ts`
// uses one: this is the shape the test needs of a `window` that in reality
// carries far more. The runtime guarantee is `offline.ts`'s own `OfflineHost` —
// these are exactly the members it reads off, or writes onto, the window.
const win = window as unknown as {
  TasksOffline?: OfflineApi;
  TasksOfflineCommands?: unknown;
  TasksConflicts?: unknown;
  SentientOutboxInstance?: FakeOutbox;
  TasksViewRefresh?: { redraw: ReturnType<typeof vi.fn<() => void>> };
  PijuCommandQueue?: { discard: ReturnType<typeof vi.fn<(id: string) => Promise<void>>> };
};

/** A fake `window.SentientOutboxInstance`, with both calls kept as spies. */
interface FakeOutbox {
  allow: ReturnType<typeof vi.fn<(added: OutboxRule[]) => void>>;
  clearDead: ReturnType<typeof vi.fn<(id?: string | null) => void>>;
}

function fakeOutbox(): FakeOutbox {
  return {
    allow: vi.fn<(added: OutboxRule[]) => void>(),
    clearDead: vi.fn<(id?: string | null) => void>()
  };
}

/** Plant a `window.TasksViewRefresh` and hand back its spy. */
function withRefresh(): { redraw: ReturnType<typeof vi.fn<() => void>> } {
  const refresh = { redraw: vi.fn<() => void>() };

  win.TasksViewRefresh = refresh;

  return refresh;
}

/**
 * Evaluate the module, dynamically and after `resetModules()`, exactly as
 * `./offline.test.ts`'s `load()` does — plus the outbox, planted before the
 * import rather than after, because `install()` cannot see one that arrives
 * later. Pass nothing for the page that loaded no outbox at all.
 */
async function load(outbox: FakeOutbox | undefined): Promise<OfflineApi> {
  vi.resetModules();

  delete win.TasksOffline;
  delete win.TasksOfflineCommands;
  delete win.TasksConflicts;
  delete win.TasksViewRefresh;
  delete win.PijuCommandQueue;

  installVocabulary();

  if (outbox) {
    win.SentientOutboxInstance = outbox;
  } else {
    delete win.SentientOutboxInstance;
  }

  await import('../offline');

  // ⚠️ THE RUNTIME GUARANTEE IS THE ASSIGNMENT TWO LINES ABOVE: the module's
  // own last statement is `if (host) { host.TasksOffline = published; ... }`,
  // and `host` is this same `window` under jsdom. A page that somehow ran with
  // no `window` would leave this `undefined`, which is not a case any test
  // below exercises.
  return win.TasksOffline as unknown as OfflineApi;
}

/** A row as the product draws one — enough for `markPending()` to find it by. */
function rowFor(id: number): HTMLElement {
  const row = document.createElement('tr');

  row.setAttribute('data-task-id', String(id));
  row.className = 'tasks-row';
  document.body.appendChild(row);

  return row;
}

/**
 * A buried refusal, in the shape the outbox announces one.
 *
 * ⚠️ A WHOLE RECORD RATHER THAN `{}`. The tray reads the entry behind each one
 * — which task, which write, which body — so a placeholder would be a list of
 * refusals about nothing.
 */
function dead(): {
  entry: { id: string; url: string; method: string; label: string; body: string | null };
  status: number;
  reason: string;
  refusal: null;
} {
  return {
    entry: { id: 'e1', url: '/items/9/complete', method: 'POST', label: 'complete', body: null },
    status: 422,
    reason: 'refused',
    refusal: null
  };
}

/** What the outbox announces on `sentient:outbox-changed`, dispatched for real. */
function change(detail: { pending?: number; parked?: boolean; dead?: unknown[] }): void {
  document.dispatchEvent(new CustomEvent('sentient:outbox-changed', { detail }));
}

/**
 * The pill, or a thrown reason it is not there — never `null` silently read
 * past. `paint()` runs on every `sentient:outbox-changed`, including the
 * first, so a test that has dispatched one has a pill to find.
 */
function pill(): HTMLElement {
  const found = document.querySelector('.tasks-outbox-pill');

  if (!(found instanceof HTMLElement)) {
    throw new Error('no pill in the document — dispatch a change() first');
  }

  return found;
}

/** The tray, or a thrown reason it is not there. */
function tray(): HTMLElement {
  const found = document.querySelector('.tasks-conflict-tray');

  if (!(found instanceof HTMLElement)) {
    throw new Error('no tray in the document — open it first');
  }

  return found;
}

beforeEach(() => {
  globals.PijuT = translator;
  delete win.SentientOutboxInstance;
  document.body.innerHTML = '';
});

afterEach(() => {
  delete globals.PijuT;
});

// --- the pill ---

describe('the pill', () => {
  it('the file registers its allowlist with the outbox on load', async () => {
    const outbox = fakeOutbox();

    await load(outbox);

    expect(outbox.allow).toHaveBeenCalledTimes(1);
    // A projection of offline-commands.js — see that file's own "ADDED
    // 2026-09-11" paragraph for the three block acts appended after
    // `schedule`.
    expect(outbox.allow.mock.calls[0][0].map((r) => r.label)).toEqual(
      ['complete', 'reopen', 'create', 'create', 'edit', 'move', 'delete', 'schedule', 'plan a time block', 'move a time block', 'resize a time block']
    );
  });

  it('an empty queue draws no pill anybody can see', async () => {
    await load(fakeOutbox());

    change({ pending: 0, parked: false, dead: [] });

    expect(pill().hidden).toBe(true);
  });

  it('a waiting queue says so, quietly', async () => {
    await load(fakeOutbox());

    change({ pending: 2, parked: false, dead: [] });

    expect(pill().hidden).toBe(false);
    expect(pill().getAttribute('data-tone')).toBe('muted');
    expect(pill().textContent).toMatch(/^2 changes/);
    expect(pill().getAttribute('role')).toBe('status');
    expect(pill().getAttribute('tabindex'), 'nothing to press').toBeNull();
  });

  it('a parked queue is a warning, and still not a button', async () => {
    await load(fakeOutbox());

    change({ pending: 1, parked: true, dead: [] });

    expect(pill().getAttribute('data-tone')).toBe('warning');
    expect(pill().textContent).toMatch(/sign in again/);
    expect(pill().getAttribute('tabindex')).toBeNull();
  });

  it('a refusal is a button, and pressing it opens the tray', async () => {
    // ⚠️ THIS PRESS USED TO BE `clearDead()` — one touch, the reader's work
    // forgotten, from a control labelled "Dismiss". It opens the list of what
    // was refused now; the escape is at the foot of that list, under the
    // things it discards.
    const outbox = fakeOutbox();

    await load(outbox);
    change({ pending: 0, parked: false, dead: [dead()] });

    expect(pill().getAttribute('data-tone')).toBe('danger');
    expect(pill().getAttribute('role')).toBe('button');
    expect(pill().getAttribute('tabindex')).toBe('0');
    expect(pill().textContent).toMatch(/^1 change/);

    pill().click();

    expect(outbox.clearDead, 'nothing is thrown away by looking').not.toHaveBeenCalled();
    expect(tray().hidden).toBe(false);
  });

  it('shows a terminal command separately and dismisses only that command', async () => {
    await load(fakeOutbox());
    const discard = vi.fn<(id: string) => Promise<void>>().mockResolvedValue();
    win.PijuCommandQueue = { discard };

    document.dispatchEvent(new CustomEvent('piju:command-queue-changed', {
      detail: {
        pending: 0,
        dead: [{ id: 'command-1', type: 'task.complete', terminalResult: { message: 'Task is no longer available' } }],
      },
    }));

    expect(pill().getAttribute('data-tone')).toBe('danger');
    pill().click();
    expect(tray().textContent).toContain('task.complete');
    expect(tray().textContent).toContain('Task is no longer available');

    (tray().querySelector('[data-choice="command-forget"]') as HTMLButtonElement).click();
    expect(discard).toHaveBeenCalledWith('command-1');
  });

  it('Enter and Space press it too, and nothing else does', async () => {
    // ⚠️ A REAL KeyboardEvent, DISPATCHED ON THE PILL, RATHER THAN READING
    // THE OLD FAKE DOCUMENT'S OWN `listeners` MAP. jsdom fires the module's
    // actual `addEventListener('keydown', …)` handler, which is the more
    // honest way to ask "does Enter/Space press this" than replaying a
    // captured function by hand.
    await load(fakeOutbox());
    change({ pending: 0, parked: false, dead: [dead()] });

    const opened = (): boolean => {
      const panel = document.querySelector('.tasks-conflict-tray');

      return !!panel && (panel as HTMLElement).hidden === false;
    };
    const press = (key: string): boolean => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });

      pill().dispatchEvent(event);

      return event.defaultPrevented;
    };

    expect(press('Tab'), 'Tab still moves focus').toBe(false);
    expect(opened()).toBe(false);

    expect(press('Enter'), 'and the page does not scroll').toBe(true);
    expect(opened()).toBe(true);

    tray().hidden = true;

    expect(press(' ')).toBe(true);
    expect(opened()).toBe(true);
  });

  it('a press on a pill that is not a refusal opens nothing', async () => {
    const outbox = fakeOutbox();

    await load(outbox);
    change({ pending: 3, parked: false, dead: [] });

    pill().click();

    expect(outbox.clearDead).not.toHaveBeenCalled();
    expect(document.querySelector('.tasks-conflict-tray')).toBeNull();
  });
});

// --- the marker ---

describe('the marker', () => {
  it('marking a row marks every element showing that task', async () => {
    // My tasks draws a card and a row for the same task and a branch's
    // sub-task row is a third; one marked and two not is worse than none.
    const api = await load(fakeOutbox());
    const rows = [rowFor(9), rowFor(9), rowFor(10)];

    api.markPending(rows[0]);

    expect(document.querySelectorAll('.is-outbox-pending')).toHaveLength(2);
    expect(rows[2].classList.contains('is-outbox-pending')).toBe(false);
  });

  it('a queue reaching zero clears every marker and asks for the view again', async () => {
    // The writes that just landed are the reader's own, made against a page
    // the server has not redrawn since — and a repeating task ticked offline
    // now has a successor that is on nobody's screen.
    const api = await load(fakeOutbox());
    const refresh = withRefresh();
    const rows = [rowFor(9)];

    api.markPending(rows[0]);
    change({ pending: 0, parked: false, dead: [] });

    expect(document.querySelectorAll('.is-outbox-pending')).toHaveLength(0);
    expect(refresh.redraw).toHaveBeenCalledTimes(1);
  });

  it('a queue that is merely smaller leaves the markers alone', async () => {
    const api = await load(fakeOutbox());
    const refresh = withRefresh();
    const rows = [rowFor(9)];

    api.markPending(rows[0]);
    change({ pending: 1, parked: false, dead: [] });

    expect(document.querySelectorAll('.is-outbox-pending')).toHaveLength(1);
    expect(refresh.redraw).not.toHaveBeenCalled();
  });

  it('a parked queue is not an empty one — nothing is cleared or redrawn', async () => {
    const api = await load(fakeOutbox());
    const refresh = withRefresh();
    const rows = [rowFor(9)];

    api.markPending(rows[0]);
    change({ pending: 2, parked: true, dead: [] });

    expect(document.querySelectorAll('.is-outbox-pending')).toHaveLength(1);
    expect(refresh.redraw).not.toHaveBeenCalled();
  });

  it('nothing was marked, so nothing is redrawn', async () => {
    // A drain that sent nothing leaves the view exactly as correct as it
    // was, and a redraw per outbox event would repaint the board on every
    // tick.
    await load(fakeOutbox());
    const refresh = withRefresh();

    rowFor(9);
    change({ pending: 0, parked: false, dead: [] });

    expect(refresh.redraw).not.toHaveBeenCalled();
  });

  it('a page with no view refresher is left alone rather than reloaded', async () => {
    // tasks/plan.blade.php draws composers and deliberately loads no
    // refresher. The ladder's floor is location.reload(), and reloading the
    // page out from under somebody the instant their queue drains is the
    // worse failure.
    const api = await load(fakeOutbox());
    const rows = [rowFor(9)];

    delete win.TasksViewRefresh;
    api.markPending(rows[0]);

    expect(() => change({ pending: 0, parked: false, dead: [] })).not.toThrow();
    expect(document.querySelectorAll('.is-outbox-pending')).toHaveLength(0);
  });

  it('with no outbox the marker helpers still exist but nothing binds', async () => {
    // ⚠️ NOT THE OLD ASSERTION. The old file read
    // `document.listeners.get('sentient:outbox-changed')` on its hand-made
    // document to show nothing had bound. jsdom keeps no such registry, and
    // the port publishes all sixteen `TasksOffline` members from module scope
    // regardless of whether an outbox was ever found — so "the helpers still
    // exist" is asserted directly, and "nothing binds" is shown the only way
    // left: dispatch the event and show it did nothing at all, not even draw
    // a pill.
    const api = await load(undefined);

    expect(typeof api.markPending).toBe('function');

    change({ pending: 1, parked: false, dead: [] });

    expect(document.querySelector('.tasks-outbox-pill')).toBeNull();
  });
});
