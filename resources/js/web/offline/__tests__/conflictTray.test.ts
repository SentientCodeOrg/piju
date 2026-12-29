/**
 * The panel the red pill opens: what the server refused, what it holds
 * instead, and the two answers.
 *
 * ⚠️ THIS IS `tests/js/tasks-conflict-tray.test.mjs`, QUESTION FOR QUESTION.
 * That file drove `resources/js/app/offline.js` under `new Function('window',
 * 'document', source)` against a hand-made window and a hand-made document —
 * see `tests/js/helpers/dom.mjs` — so every test there built a brand new fake
 * `window`/`document` pair with nothing shared between tests. The Phase 8 port
 * made the module `resources/js/web/offline/offline.ts`, which `node --test`
 * cannot import (`resources/js/package.json` pins `"type": "commonjs"` and
 * registers no TypeScript loader), so the module picks the runner — the same
 * move `./offline.test.ts` made for `tasks-offline.test.mjs`, and this file
 * copies that one's `load()` harness, its `outboxModule()` `new Function`
 * pattern, and its `beforeEach`/`afterEach` exactly.
 *
 * ⚠️ AND THE SHARED `document` IS A REAL DIFFERENCE FROM THE OLD HARNESS, SO
 * THIS FILE OWNS ONE MORE PIECE OF PLUMBING THAN `./offline.test.ts` NEEDED.
 * jsdom gives every test in this file the SAME `document`, and `install()`
 * attaches its `sentient:outbox-changed` listener straight to it. Clearing
 * `document.body.innerHTML` between tests throws away the PILL and the TRAY —
 * they live under `<body>` — but it does nothing to a listener bound to
 * `document` itself, and `vi.resetModules()` makes every `boot()` install a
 * NEW one without ever removing the last. Left alone, a later test's
 * `sentient:outbox-changed` dispatch also runs every earlier test's now-stale
 * listener — and one of those can still be sitting on `trayStale: true` from a
 * resolution that test never closed the tray on (`keepMine()`/`keepTheirs()`
 * set it and only `finish()`, reached through `closeTray()`, clears it), ready
 * to call `host.TasksViewRefresh.redraw()` — which by then reads whichever
 * mock the CURRENT test installed — the moment that later test's own dispatch
 * empties its row. `forgetStaleListeners()` below is what the old harness got
 * for free from never sharing a `document` at all: every `boot()` calls it
 * before importing, so exactly one listener is ever live.
 *
 * ⚠️ AND THREE THINGS IN THE OLD FILE ARE NOT HERE, on purpose:
 *
 *   1. `fill()`, THE OLD FILE'S OWN `window.t` SUBSTITUTION, IS DEAD CODE.
 *      `window.t` is defined nowhere in this application and the module has
 *      read the bare `PijuT` global since before this port — `./strings.ts`'s
 *      own docblock makes the same point about `./offline.test.ts`. `PijuT`
 *      substitutes every occurrence of `:name` (`store.js:97-99`); `fill()`
 *      substituted only the first. Every English sentence this file asserts
 *      came from `./trayStrings.ts`'s real map, never from `fill()`, so
 *      copying it over would be copying a function nothing here would call.
 *   2. The old `boot()`'s fake `window.t: (key, fallback, params) =>
 *      fill(fallback, params)` is likewise not copied, for the same reason:
 *      it answered with the FALLBACK STRING the old source passed inline, and
 *      the new module never passes one — `t(key)` alone, looked up in
 *      `./trayStrings.ts`'s map. The English this file asserts is unchanged
 *      because the wording itself did not move when it was extracted into
 *      `lang/en/app.php`; `agreesWithTheLangFile()`'s own test below is what
 *      makes that an assertion rather than a coincidence.
 *   3. `SOURCE` — the old file's hand-read `resources/js/app/offline.js` — is
 *      gone with the file it named; `../offline.ts?raw` is not imported here
 *      at all, because nothing in this port needs to read the module's own
 *      text (unlike `./offline.test.ts`'s "the pill, read as text" block).
 *
 * ⚠️ AND ONE THING IS HERE THAT WAS NOT: the drift guard on
 * `./trayStrings.ts`'s map, mirroring `./offline.test.ts`'s "has English that
 * is still what the lang file says". The old file never needed one — its
 * fake `window.t` read no map at all — but a hand-kept copy with no guard is
 * the exact failure `./strings.ts` exists to end, and `./trayStrings.ts` is
 * a second hand-kept copy the moment it has no guard of its own.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { agreesWithTheLangFile, translator } from './trayStrings';

import outboxSource from '../../../offline-outbox.js?raw';

const { showFlash } = vi.hoisted(() => ({ showFlash: vi.fn() }));
vi.mock('../../chrome/flashStore', () => ({ showFlash }));

/**
 * `offline-outbox.js`, read as text and evaluated — the same `new Function`
 * pattern `./offline.test.ts` uses and for the same reason: `tsconfig.json`
 * pins `allowJs: false`, so a plain `import` of a `.js` file is
 * `TS7016: implicitly has an 'any' type`, and the old harness ran this file
 * under `new Function` too.
 *
 * ⚠️ ONLY `refusalOf` IS READ OFF IT. `readAnswer()` in offline.ts calls
 * `window.SentientOutbox.refusalOf` — the REAL projection, not a stand-in —
 * so that a conflict read out of a live re-send answer and one read out of a
 * buried entry are parsed by the same rules. Handed a `module`, exactly as
 * the template does, so it takes the CommonJS branch
 * (`typeof module !== 'undefined' && module.exports`) and never patches this
 * jsdom's `fetch`.
 */
interface OutboxApi {
  refusalOf(text: string): OutboxRefusal | null;
}

function outboxModule(): OutboxApi {
  const box: { exports: OutboxApi } = { exports: {} as OutboxApi };

  new Function('module', 'window', outboxSource)(box, window);

  return box.exports;
}

const outbox = outboxModule();

// --- the shapes this file hands the module, and reads back off it ---

/** One queued write, as the outbox stored it — offline.ts's own `OutboxEntry`. */
interface OutboxEntry {
  id: string;
  url: string;
  method?: string;
  label?: string;
  body?: string | null;
}

/** One field somebody else moved — offline.ts's own `OutboxConflict`. */
interface OutboxConflict {
  field: string;
  yours: string | null;
  theirs: string | null;
}

/** What the server said about a refusal — offline.ts's own `OutboxRefusal`. */
interface OutboxRefusal {
  error?: string;
  conflict?: true;
  applied?: string[];
  conflicts?: OutboxConflict[];
}

/** One write the queue gave up on — offline.ts's own `BuriedRecord`. */
interface BuriedRecord {
  entry: OutboxEntry;
  status: number;
  reason: string;
  refusal: OutboxRefusal | null;
}

/** One refused write, in the shape the tray draws — offline.ts's own `TrayRow`. */
interface TrayRow {
  id: string;
  kind: 'conflict' | 'exhausted' | 'refused';
  status: number;
  act: string;
  taskId: number;
  title: string;
  error: string;
  applied: string[];
  conflicts: OutboxConflict[];
}

/** `window.TasksOffline`, the members this file calls. */
interface OfflineApi {
  taskIdOf(url: string): number;
  fieldLabel(field: string): string;
  trayRowsFor(dead: BuriedRecord[] | null | undefined): TrayRow[];
  resendFor(row: TrayRow, entry: OutboxEntry, field: string): { url: string; method: string; body: string } | null;
}

/** What `sentient:outbox-changed` carries — offline.ts's own `OutboxState`. */
interface OutboxState {
  pending?: number;
  parked?: boolean;
  dead?: BuriedRecord[];
}

/** The two members `keepMine()` reads off whatever `window.fetch` resolves with. */
interface FakeResponse {
  status: number;
  text(): Promise<string>;
}

/** One prepared answer for the fake `window.fetch`, in call order. */
type FetchAnswer = { status: number; body?: string };
type FetchScript = FetchAnswer | 'reject' | (() => Promise<FakeResponse>);

const globals = globalThis as unknown as { PijuT?: typeof translator };
const win = window as unknown as {
  TasksOffline?: OfflineApi;
  TasksConflicts?: unknown;
  SentientOutboxInstance?: { allow(rules: unknown[]): void; clearDead(id?: string | null): Promise<void> };
  SentientOutbox?: OutboxApi;
  TasksViewRefresh?: { redraw(): void };
  fetch?: typeof fetch;
};

// --- the listener leak `vi.resetModules()` creates, and its fix ---

const trackedListeners = new Set<EventListenerOrEventListenerObject>();

// Patched once, for the life of this file. See the docblock above for why:
// `install()` binds a fresh `sentient:outbox-changed` listener to this one
// real `document` on every import, and nothing about clearing `document.body`
// ever removes it.
const realAddEventListener = document.addEventListener.bind(document);

document.addEventListener = ((
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions
): void => {
  if (type === 'sentient:outbox-changed') {
    trackedListeners.add(listener);
  }

  realAddEventListener(type, listener, options);
// cast: reassigning a method with overloaded call signatures to a plain
// function value needs a nominal type: this file only ever calls
// `document.addEventListener` the same way the real one is called
// (type, listener, options?), which is the shape `install()` itself uses.
}) as typeof document.addEventListener;

function forgetStaleListeners(): void {
  trackedListeners.forEach((listener) => {
    document.removeEventListener('sentient:outbox-changed', listener);
  });
  trackedListeners.clear();
}

// --- fixtures ---

/**
 * One buried refusal, in the shape `offline-outbox.js` announces.
 *
 * ⚠️ A SHALLOW MERGE, EXACTLY AS THE OLD FILE'S `refused(over)` WAS. Passing
 * `entry` in `over` replaces the whole default entry rather than patching one
 * field of it, and the same is true of `refusal` — every call site below
 * relies on that, precisely as it did in `tests/js/tasks-conflict-tray.test.mjs`.
 */
function refused(over: Partial<BuriedRecord> = {}): BuriedRecord {
  return {
    entry: {
      id: 'e1',
      url: '/items/9/update',
      method: 'POST',
      label: '',
      body: JSON.stringify({ title: 'What I typed', base: { title: 'What I saw' } })
    },
    status: 409,
    reason: 'refused',
    refusal: {
      conflict: true,
      error: 'Some of this had moved on.',
      applied: [],
      conflicts: [{ field: 'title', yours: 'What I typed', theirs: 'What they typed' }]
    },
    ...over
  };
}

/** A task row the page is showing, with its title node — el()'s replacement. */
function taskRow(id: string, title: string): HTMLElement {
  const row = document.createElement('tr');
  const span = document.createElement('span');

  row.setAttribute('data-task-id', id);
  span.setAttribute('data-task-title', '');
  span.textContent = title;
  row.appendChild(span);

  return row;
}

// --- the harness ---

/**
 * Evaluate the module fresh, with a fake outbox instance wired the way the
 * old file's `boot()` wired its fake window.
 *
 * ⚠️ DYNAMIC, AND AFTER `resetModules()`, FOR THE SAME REASON `./offline.test.ts`'s
 * `load()` IS. The module reads `PijuT` and `window.SentientOutboxInstance`
 * once, at module scope, as it evaluates — the `beforeEach` below installs the
 * translator before every `boot()`, and `SentientOutboxInstance` is set here,
 * BEFORE the import, for the same reason.
 *
 * @param deadList What the outbox is already holding, buried.
 * @param answers What the fake `window.fetch` resolves with, in call order.
 * @param children Nodes the page is already showing, appended before anything runs.
 */
async function boot(
  deadList: BuriedRecord[] = [],
  answers: FetchScript[] = [],
  children: HTMLElement[] = []
): Promise<{
  cleared: Array<string | null>;
  sent: Array<{ url: string; init: { method: string; headers: Record<string, string>; body: string }; body: unknown }>;
  redrawn: boolean[];
  api: OfflineApi;
  announce(state?: Partial<OutboxState>): void;
}> {
  forgetStaleListeners();
  vi.resetModules();

  document.body.innerHTML = '';
  children.forEach((child) => document.body.appendChild(child));

  delete win.TasksOffline;
  delete win.TasksConflicts;

  const cleared: Array<string | null> = [];
  const sent: Array<{ url: string; init: { method: string; headers: Record<string, string>; body: string }; body: unknown }> = [];
  const redrawn: boolean[] = [];
  const waiting = answers.slice();
  let dead = deadList.slice();

  function announce(state: Partial<OutboxState> = {}): void {
    const detail: OutboxState = { pending: 0, parked: false, dead: dead.slice(), ...state };

    document.dispatchEvent(new CustomEvent('sentient:outbox-changed', { detail }));
  }

  win.SentientOutboxInstance = {
    allow() { /* RULES is empty here — no vocabulary is loaded for this file */ },
    clearDead(id?: string | null): Promise<void> {
      cleared.push(id === undefined ? null : id);
      dead = id ? dead.filter((one) => one.entry.id !== id) : [];
      announce();

      return Promise.resolve();
    }
  };

  win.TasksViewRefresh = {
    redraw(): void { redrawn.push(true); }
  };

  win.SentientOutbox = outbox;

  win.fetch = ((url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    sent.push({ url, init, body: JSON.parse(init.body) });

    const next = waiting.shift();

    if (next === 'reject') {
      return Promise.reject(new TypeError('Failed to fetch'));
    }

    if (typeof next === 'function') {
      return next();
    }

    const answer = next as FetchAnswer;

    return Promise.resolve({
      status: answer.status,
      text: () => Promise.resolve(answer.body === undefined ? '' : answer.body)
    });
  // cast: `keepMine()` only ever calls `fetch(url, {method, headers, body})`
  // and reads `.status` and, when not 2xx, `.text()` off what it resolves
  // with — never anything else of the real `Response`/`fetch` interface.
  }) as unknown as typeof fetch;

  await import('../offline');

  announce();

  return { cleared, sent, redrawn, announce, api: win.TasksOffline as unknown as OfflineApi };
}

const pill = (): HTMLElement | null => document.querySelector('.tasks-outbox-pill');
const tray = (): HTMLElement | null => document.querySelector('.tasks-conflict-tray');
const rows = (): NodeListOf<Element> => document.querySelectorAll('.tasks-conflict-tray__entry');

function press(selector: string): void {
  const target = document.querySelector(selector);

  if (!target) {
    throw new Error(`press(): nothing matches "${selector}"`);
  }

  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function texts(selector: string): string[] {
  return Array.from(document.querySelectorAll(selector)).map((node) => node.textContent ?? '');
}

/**
 * Let every promise chain in flight settle.
 *
 * ⚠️ 32 MICROTASK TURNS, THE SAME NUMBER `tests/js/helpers/dom.mjs`'s
 * `flush()` USED — chosen over `vi.waitFor()`. Every write here resolves
 * through a `fetch().then()` chain several links long and nothing runs on a
 * real timer, so turning the microtask queue over a fixed number of times is
 * exactly what the old harness did, and it needs no polling predicate to
 * phrase — `vi.waitFor()` would have to guess what condition to poll for on
 * every single call site.
 */
async function flush(turns = 32): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

/** A promise nobody resolves until a test says so. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}

beforeEach(() => {
  globals.PijuT = translator;
});

afterEach(() => {
  delete globals.PijuT;
});

// --- the drift guard on this file's own map ---

describe('what the tray says', () => {
  it('has English that is still what the lang file says', () => {
    // ⚠️ NOT IN THE OLD FILE. Its fake `window.t` read no map at all — see
    // this file's own docblock — so nothing there could drift. `./trayStrings.ts`
    // is a hand-kept copy the moment it has no guard of its own; this is that
    // guard, mirroring `./offline.test.ts`'s identical test over `./strings.ts`.
    const agreement = agreesWithTheLangFile();

    expect(agreement.size).toBeGreaterThan(10000);
    expect(agreement.drifted).toEqual([]);
  });
});

// --- the pill leads here, and no longer forgets ---

describe('the pill leads here, and no longer forgets', () => {
  it('the pill opens the tray where it used to forget the change', async () => {
    // This press WAS `clearDead()`: one touch, the reader's work gone, from a
    // control labelled "Dismiss".
    const { cleared } = await boot([refused()]);

    expect(tray(), 'nothing is built until somebody asks').toBe(null);

    press('.tasks-outbox-pill');

    expect(cleared, 'and nothing was thrown away by asking').toEqual([]);
    expect(tray()?.hidden).toBe(false);
    expect(tray()?.getAttribute('role')).toBe('dialog');
    expect(document.activeElement, 'a dialog nobody was moved into is one to go looking for').toBe(tray());
  });

  it('Enter and Space open it too, and the pill keeps every bit of its wiring', async () => {
    await boot([refused()]);

    const element = pill() as HTMLElement;

    expect(element.getAttribute('role')).toBe('button');
    expect(element.getAttribute('tabindex')).toBe('0');
    // ⚠️ `polite`, not `assertive`: this appears while somebody is typing into
    // a task.
    expect(element.getAttribute('aria-live')).toBe('polite');
    expect(element.getAttribute('aria-haspopup')).toBe('dialog');

    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

    element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(tray()?.hidden).toBe(false);
  });

  it('a queue that is merely waiting is not a button and opens nothing', async () => {
    const { announce } = await boot([]);

    announce({ pending: 2 });
    press('.tasks-outbox-pill');

    expect(tray()).toBe(null);
  });
});

// --- what it says ---

describe('what it says', () => {
  it('the tray names the task, the field and both values', async () => {
    await boot([refused()]);

    press('.tasks-outbox-pill');

    expect(rows()).toHaveLength(1);
    expect(document.querySelector('.tasks-conflict-tray__what')?.textContent).toBe('An edit · Task #9');
    expect(document.querySelector('.tasks-conflict-tray__field-name')?.textContent).toBe('Title');
    expect(texts('.tasks-conflict-tray__value-text')).toEqual(['What I typed', 'What they typed']);
  });

  it('a field the server holds empty is said in words, not drawn as a gap', async () => {
    await boot([refused({
      entry: {
        id: 'e1',
        url: '/items/9/update',
        method: 'POST',
        label: '',
        body: JSON.stringify({ due_date: '2026-09-10' })
      },
      refusal: { conflict: true, conflicts: [{ field: 'due_date', yours: '2026-09-10', theirs: null }] }
    })]);

    press('.tasks-outbox-pill');

    expect(texts('.tasks-conflict-tray__value-text')).toEqual(['2026-09-10', '(empty)']);
    expect(document.querySelectorAll('.tasks-conflict-tray__value-text')[1].getAttribute('data-empty')).toBe('1');
  });

  it('what DID get saved is said before the choice, not after it', async () => {
    // A refusal that took four of five fields with it and one that took only
    // this one are very different pieces of news.
    await boot([refused({
      refusal: {
        conflict: true,
        applied: ['priority', 'due_date'],
        conflicts: [{ field: 'title', yours: 'Mine', theirs: 'Theirs' }]
      }
    })]);

    press('.tasks-outbox-pill');

    expect(document.querySelector('.tasks-conflict-tray__applied')?.textContent).toMatch(/^2 other fields/);
  });

  it('a create that was refused is named by the title the reader typed', async () => {
    // There is no task id: the row it was going to make does not exist anywhere.
    await boot([refused({
      entry: {
        id: 'e2',
        url: '/spaces/3/items',
        method: 'POST',
        label: 'create',
        body: JSON.stringify({ title: 'Ring the vet', client_token: 'abc' })
      },
      status: 403,
      refusal: { error: 'That space is no longer yours.' }
    })]);

    press('.tasks-outbox-pill');

    expect(document.querySelector('.tasks-conflict-tray__what')?.textContent).toBe('Creating · Ring the vet');
  });

  it("a task the page is showing is named in the reader's own words", async () => {
    // "Task #9" identifies the row to the server and to nobody else, and the
    // reader is being asked to choose between two titles.
    await boot([refused()], [], [taskRow('9', 'Ring the vet')]);

    press('.tasks-outbox-pill');

    expect(document.querySelector('.tasks-conflict-tray__what')?.textContent).toBe('An edit · Ring the vet');
  });
});

// --- keep mine ---

describe('keep mine', () => {
  it('keep mine re-sends the one field, with the server value as its base', async () => {
    // ⚠️ THE MECHANIC FALLS OUT OF THE SERVER'S DESIGN AND NEEDS NO ENDPOINT.
    // EditBase applies a field whose base equals what the row holds, so an
    // edit re-sent against `theirs` is by construction one nobody has moved
    // since.
    const { sent, cleared } = await boot([refused()], [{ status: 200, body: '{"success":true}' }]);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('/items/9/update');
    expect(sent[0].init.method).toBe('POST');
    expect(sent[0].body).toEqual({ title: 'What I typed', base: { title: 'What they typed' } });
    expect(cleared, 'and the refusal is retired, not the whole list').toEqual(['e1']);
  });

  it("the re-send carries no idempotency key of the entry's", async () => {
    // That key names the attempt the server has already answered — with the
    // 409 in front of the reader — and IdempotentWrite answers a repeat out
    // of the stored response. Under it, the resolution would be handed the
    // same refusal for ever.
    const { sent } = await boot([refused()], [{ status: 200, body: '{"success":true}' }]);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    for (const name of Object.keys(sent[0].init.headers)) {
      expect(name.toLowerCase()).not.toBe('x-idempotency-key');
    }
  });

  it('one field of a change is not the whole change', async () => {
    // The other fields either applied already or are conflicts of their own
    // with their own choice; re-sending them all would quietly undo a "keep
    // theirs" made on the row above.
    const { sent, cleared } = await boot([refused({
      entry: {
        id: 'e1',
        url: '/items/9/update',
        method: 'POST',
        label: '',
        body: JSON.stringify({ title: 'Mine', priority: 'high', base: { title: 'Seen', priority: 'low' } })
      },
      refusal: {
        conflict: true,
        conflicts: [
          { field: 'title', yours: 'Mine', theirs: 'Theirs' },
          { field: 'priority', yours: 'high', theirs: 'urgent' }
        ]
      }
    })], [{ status: 200, body: '{"success":true}' }]);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    expect(sent[0].body).toEqual({ title: 'Mine', base: { title: 'Theirs' } });
    expect(cleared, 'and the other field is still to be answered').toEqual([]);
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('.tasks-conflict-tray__settled')?.textContent).toMatch(/saved/);
  });

  it('a re-send that conflicts again draws the newer pair and asks again', async () => {
    // Somebody moved the field again between the refusal and the press, which
    // on a task two people are working through is not rare.
    const { cleared } = await boot([refused()], [{
      status: 409,
      body: JSON.stringify({
        success: false,
        conflict: true,
        conflicts: [{ field: 'title', yours: 'What I typed', theirs: 'Moved again' }]
      })
    }]);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    expect(cleared).toEqual([]);
    expect(texts('.tasks-conflict-tray__value-text')).toEqual(['What I typed', 'Moved again']);
    expect(document.querySelector('.tasks-conflict-tray__note')?.textContent).toMatch(/changed again/);
    // cast: `data-choice` buttons are always drawn as `<button>` elements —
    // see `drawField()`/`drawOpaque()` in offline.ts.
    expect((document.querySelector('[data-choice="mine"]') as HTMLButtonElement).disabled, 'and it can be pressed again').toBe(false);
  });

  it('a re-send that cannot go leaves the refusal exactly where it was', async () => {
    const { cleared } = await boot([refused()], ['reject']);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    expect(cleared).toEqual([]);
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('.tasks-conflict-tray__note')?.textContent).toMatch(/still here/);
  });

  it('both choices go dead while one of them is in flight', async () => {
    // Two answers to one question is the one that arrives second winning by
    // accident — and a control that VANISHED instead would move the other one
    // under the reader's cursor mid-press.
    const held = deferred<FakeResponse>();
    const { sent } = await boot([refused()], [() => held.promise]);

    press('.tasks-outbox-pill');
    press('[data-choice="mine"]');
    await flush();

    // cast: see the earlier comment on this same selector.
    expect((document.querySelector('[data-choice="mine"]') as HTMLButtonElement).disabled).toBe(true);
    expect((document.querySelector('[data-choice="theirs"]') as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('.tasks-conflict-tray__note')?.textContent).toMatch(/Sending/);

    press('[data-choice="theirs"]');
    expect(sent, 'and a press on a dead control is not a second answer').toHaveLength(1);

    held.resolve({ status: 200, text: () => Promise.resolve('{"success":true}') });
    await flush();
  });
});

// --- keep theirs ---

describe('keep theirs', () => {
  it('keep theirs sends nothing at all and lets the write go', async () => {
    // The value being chosen is the one the row already holds: the server is
    // already right, so the only work is to stop claiming otherwise.
    const { sent, cleared } = await boot([refused()]);

    press('.tasks-outbox-pill');
    press('[data-choice="theirs"]');
    await flush();

    expect(sent).toEqual([]);
    expect(cleared).toEqual(['e1']);
  });

  it('the view is asked for again once the answers are in, and only once', async () => {
    const { redrawn } = await boot([refused({
      refusal: {
        conflict: true,
        conflicts: [
          { field: 'title', yours: 'Mine', theirs: 'Theirs' },
          { field: 'priority', yours: 'high', theirs: 'urgent' }
        ]
      }
    })]);

    press('.tasks-outbox-pill');
    press('[data-choice="theirs"]');
    await flush();

    expect(redrawn, 'not while there is still a row to answer').toEqual([]);

    press('[data-choice="theirs"]');
    await flush();

    expect(redrawn).toEqual([true]);
    expect(tray()?.hidden, 'and an empty panel closes itself').toBe(true);
  });
});

// --- the refusals that are not conflicts ---

describe('the refusals that are not conflicts', () => {
  it('an entry that ran out of attempts is not dressed as a conflict', async () => {
    // ⚠️ THE SERVER NEVER DECIDED ANYTHING ABOUT IT. There is nothing to keep
    // and nothing to overwrite; "keep mine" would be a button making a promise
    // nobody can honour.
    const { cleared, sent } = await boot([refused({
      entry: { id: 'e3', url: '/items/4/complete', method: 'POST', label: 'complete', body: null },
      status: 0,
      reason: 'exhausted',
      refusal: null
    })]);

    press('.tasks-outbox-pill');

    expect(rows()[0].getAttribute('data-kind')).toBe('exhausted');
    expect(document.querySelector('[data-choice="mine"]')).toBe(null);
    expect(document.querySelector('[data-choice="theirs"]')).toBe(null);
    expect(document.querySelector('.tasks-conflict-tray__why')?.textContent).toMatch(/never reached the server/);
    expect(document.querySelector('.tasks-conflict-tray__what')?.textContent).toBe('Completing · Task #4');

    press('[data-choice="forget"]');
    await flush();

    expect(sent).toEqual([]);
    expect(cleared).toEqual(['e3']);
  });

  it('a refusal the server explained but did not itemise says what it said', async () => {
    await boot([refused({
      entry: { id: 'e4', url: '/items/4/complete', method: 'POST', label: 'complete', body: null },
      status: 404,
      reason: 'refused',
      refusal: { error: 'That task is gone.' }
    })]);

    press('.tasks-outbox-pill');

    expect(rows()[0].getAttribute('data-kind')).toBe('refused');
    expect(document.querySelector('.tasks-conflict-tray__why')?.textContent).toMatch(/would not accept/);
    expect(document.querySelector('.tasks-conflict-tray__said')?.textContent).toBe('That task is gone.');
  });

  it('a refusal that said nothing usable still lists what it was', async () => {
    await boot([refused({
      entry: { id: 'e5', url: '/items/7/reopen', method: 'POST', label: 'reopen', body: null },
      status: 422,
      refusal: null
    })]);

    press('.tasks-outbox-pill');

    expect(document.querySelector('.tasks-conflict-tray__what')?.textContent).toBe('Reopening · Task #7');
    expect(document.querySelector('.tasks-conflict-tray__said'), 'and invents no sentence').toBe(null);
  });
});

// --- the escape ---

describe('the escape', () => {
  it('discarding is still one press, and it is under the list of what it discards', async () => {
    // ⚠️ THE ESCAPE IS KEPT AND IT IS NO LONGER SILENT. A reader who cannot
    // make a red message go away reloads the page, which on a bad network is
    // how the rest of the queue gets lost too. What changed is where the
    // control lives: at the foot of the refusals, naming how many it will
    // throw away.
    const { cleared } = await boot([
      refused(),
      refused({ entry: { id: 'e2', url: '/items/8/update', method: 'POST', label: '', body: '{}' } })
    ]);

    press('.tasks-outbox-pill');

    expect(rows(), 'both are on screen before anything can discard them').toHaveLength(2);
    expect(document.querySelector('.tasks-conflict-tray__discard')?.textContent).toBe('Discard 2 changes');

    press('.tasks-conflict-tray__discard');
    await flush();

    expect(cleared, 'the whole list, and only from here').toEqual([null]);
  });

  it('closing throws nothing away and leaves the pill where it was', async () => {
    const { cleared } = await boot([refused()]);

    press('.tasks-outbox-pill');
    press('.tasks-conflict-tray__close');

    expect(tray()?.hidden).toBe(true);
    expect(cleared).toEqual([]);
    expect(pill()?.hidden, 'the refusal is still there to come back to').toBe(false);
    expect(document.activeElement, 'and focus is back where the press came from').toBe(pill());
  });

  it('Escape closes it, and discards nothing either', async () => {
    const { cleared } = await boot([refused()]);

    press('.tasks-outbox-pill');

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    tray()?.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(tray()?.hidden).toBe(true);
    expect(cleared).toEqual([]);
  });

  it('a refusal buried while the panel is open appears in it', async () => {
    const { announce } = await boot([refused()]);

    press('.tasks-outbox-pill');
    expect(rows()).toHaveLength(1);

    announce({
      dead: [
        refused(),
        refused({ entry: { id: 'e9', url: '/items/2/update', method: 'POST', label: '', body: '{}' } })
      ]
    });

    expect(rows()).toHaveLength(2);
  });
});

// --- the pure half ---

describe('the pure half', () => {
  it('the task a write was about is read out of the URL, or is honestly zero', async () => {
    const { api } = await boot([]);

    expect(api.taskIdOf('/items/9/update')).toBe(9);
    expect(api.taskIdOf('https://app.example.org/items/12/complete')).toBe(12);
    expect(api.taskIdOf('/spaces/3/items'), 'a create names no task').toBe(0);
    expect(api.taskIdOf('')).toBe(0);
  });

  it('a column with no words of its own is drawn as the column it is', async () => {
    // A map that had to be complete would be wrong the week a column was
    // added, and wrong silently.
    const { api } = await boot([]);

    expect(api.fieldLabel('due_date')).toBe('Due date');
    expect(api.fieldLabel('assigned_to')).toBe('assigned_to');
  });

  it('the rows are sorted into the three kinds, and nothing else', async () => {
    const { api } = await boot([]);
    const malformed = [
      refused(),
      refused({ entry: { id: 'b', url: '/x', method: 'POST', label: '', body: null }, reason: 'exhausted', refusal: null }),
      refused({ entry: { id: 'c', url: '/x', method: 'POST', label: '', body: null }, refusal: { error: 'no' } }),
      { entry: null },
      null
      // cast: `trayRowsFor()` defensively checks `record && record.entry &&
      // record.entry.id` at runtime before it reads anything else off a row —
      // that is the whole point of this test, and it is not a shape
      // `BuriedRecord[]` can describe.
    ] as unknown as BuriedRecord[];

    const rowsFor = api.trayRowsFor(malformed);

    expect(rowsFor.map((one) => one.kind)).toEqual(['conflict', 'exhausted', 'refused']);
  });

  it('the value re-sent is the one that was sent, not the one that came back', async () => {
    // `yours` is the server's NORMALISATION of what was sent — a date
    // flattened to Y-m-d, a boolean spelled `1`. Right to compare, wrong to
    // store.
    const { api } = await boot([]);
    const record = refused({
      entry: {
        id: 'e1',
        url: '/items/9/update',
        method: 'POST',
        label: '',
        body: JSON.stringify({ due_date: '2026-09-10T00:00:00' })
      },
      refusal: { conflict: true, conflicts: [{ field: 'due_date', yours: '2026-09-10', theirs: '2026-09-11' }] }
    });
    const row = api.trayRowsFor([record])[0];
    const request = api.resendFor(row, record.entry, 'due_date');

    if (!request) {
      throw new Error('resendFor() should have made a request for a field it holds a conflict on');
    }

    expect(JSON.parse(request.body)).toEqual({ due_date: '2026-09-10T00:00:00', base: { due_date: '2026-09-11' } });
    expect(api.resendFor(row, record.entry, 'nothing_like_it')).toBe(null);
  });
});

describe('a description fork the server kept as a comment (collab P8 review S4)', () => {
  const fork = (): BuriedRecord => refused({
    entry: { id: 'f1', url: '/items/9/update', method: 'POST', label: '', body: JSON.stringify({ description: 'Mine', base: { description: 'Was' }, fork: true }) },
    refusal: { conflict: true, error: 'Some of this had moved on.', applied: [], conflicts: [{ field: 'description', yours: 'Mine', theirs: 'Theirs' }] },
  });

  it('a replayed outbox fork refused 409 is dropped, never offered "Keep mine", and said once', async () => {
    showFlash.mockClear();

    const { cleared } = await boot([fork(), refused()]);

    await flush();
    expect(cleared).toEqual(['f1']);
    expect(showFlash).toHaveBeenCalledWith('description_kept_as_comment', 'warning');
    // The ordinary conflict beside it is still the tray's.
    expect(pill()?.textContent).toMatch(/^1 change/);
  });

  it('a command-queue fork refused 409 is discarded and said, other terminal commands stay', async () => {
    await boot();
    showFlash.mockClear();

    const discard = vi.fn().mockResolvedValue(undefined);

    (window as unknown as { PijuCommandQueue?: unknown }).PijuCommandQueue = { discard };
    document.dispatchEvent(new CustomEvent('piju:command-queue-changed', {
      detail: {
        pending: 0,
        dead: [
          { id: 'c1', type: 'task.update', args: { task_id: 9, description: 'Mine', fork: true }, terminalResult: { http_status: 409, code: 'conflict' } },
          { id: 'c2', type: 'task.complete', terminalResult: { message: 'Task is no longer available' } },
        ],
      },
    }));

    expect(discard).toHaveBeenCalledWith('c1');
    expect(discard).not.toHaveBeenCalledWith('c2');
    expect(showFlash).toHaveBeenCalledWith('description_kept_as_comment', 'warning');
    expect(pill()?.textContent).toMatch(/^1 change/);
    delete (window as unknown as { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });
});
