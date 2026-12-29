/**
 * The box that saves itself — the timing, the single-flight rule, the transport.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-live-save.test.mjs`, ASSERTION FOR ASSERTION,
 * and that file is gone. It executed `resources/js/app/live-save.js` with
 * `new Function("window", "document", "fetch", source)` and handed each instance
 * a hand-made `window` whose `setTimeout` was a Map and whose `addEventListener`
 * was an array — which is how it asked "what happens when the tab closes
 * mid-save" with no browser at all. Node cannot import TypeScript and there is
 * no IIFE left to hand a window to, so the mechanism is different here: jsdom is
 * the document, `beforeunload` is a real dispatched event, and the two timer
 * functions are stubbed ON `window` because that is where the module reaches for
 * them. The QUESTIONS are the same sixteen, in the same order.
 *
 * ⚠️ AND THREE THE OLD HARNESS COULD NOT ASK. `byteLength()` reads
 * `window.TextEncoder` at CALL time, so "what does it do on a browser without
 * one" no longer needs the module rebuilt — it needs the property taken off for
 * one call. `stop()` can be checked against a real listener registry rather than
 * against an array the harness kept. And the global the two vanilla modules come
 * through is asserted against what those files actually read, as text.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import noteMenuSource from '../noteMenu.ts?raw';
import notePostItSource from '../notePostIt/index.ts?raw';

import {
  KEEPALIVE_CEILING,
  VERDICT_WAIT,
  WAIT,
  byteLength,
  changed,
  readAnswer,
  wire,
  type LiveSave,
  type LiveSaveOptions
} from '../liveSave';

import { withoutComments } from './sourceText';

import '../liveSave';

// ---------------------------------------------------------------------------
// The harness.

/** One pending `window.setTimeout`, as the stub below holds it. */
interface Pending {
  fn: () => void;
  ms: number;
}

let timers: Map<number, Pending>;
let nextTimer: number;
let realSetTimeout: typeof window.setTimeout;
let realClearTimeout: typeof window.clearTimeout;
let wired: LiveSave[];

/**
 * Wire a surface and remember it, so `afterEach` can unhook the document.
 *
 * ⚠️ EVERY WIRE HANGS A `beforeunload` LISTENER OFF THE REAL WINDOW, and jsdom's
 * window is shared by every test in this file. A wire left standing would hear
 * the next test's unload and write into it — which is precisely the leak
 * `stop()` exists for, and it is not something to reproduce in the harness.
 */
function wireUp(options: LiveSaveOptions): LiveSave {
  const live = wire(options);

  wired.push(live);

  return live;
}

/** Run whichever timer is pending, which is how a "pause" happens here. */
function tick(): void {
  const pending = [...timers.values()];

  timers.clear();
  pending.forEach((timer) => { timer.fn(); });
}

/** How many pauses are armed. */
function pending(): number {
  return timers.size;
}

/** The tab closes. */
function unload(): void {
  window.dispatchEvent(new Event('beforeunload'));
}

/**
 * Let every queued microtask run.
 *
 * ⚠️ THE REAL `setTimeout`, CAPTURED BEFORE THE STUB REPLACED IT. `settle()` in
 * the old harness was `setImmediate`; here the only thing standing between a
 * test and a macrotask boundary is the function this file has just taken away
 * from the module.
 */
function settle(): Promise<void> {
  return new Promise((resolve) => { realSetTimeout.call(window, resolve, 0); });
}

/** One recorded request. */
interface Call {
  url: string;
  options: RequestInit;
}

/** A fetch that records what it was asked and answers with a fixed envelope. */
function recorder(answer: unknown = { success: true }, status = 200): { calls: Call[]; fetch: typeof fetch } {
  const calls: Call[] = [];

  const stub = (url: string, options: RequestInit): Promise<unknown> => {
    calls.push({ url, options });

    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(answer)
    });
  };

  return { calls, fetch: asFetch(stub) };
}

/**
 * A stand-in, under the name the module reaches for.
 *
 * ⚠️ THE ONE CAST IN THIS FILE, AND WHAT IT IS ABOUT. `post()` calls the bare
 * `fetch` and uses exactly two things from what comes back: that it is a
 * promise, and that the value has `.json()`. A stub narrower than `Response` is
 * what makes "an unreadable body" and "a transport rejection" askable at all —
 * neither can be built out of a real `Response`. The runtime guarantee is that
 * nothing between here and `readAnswer()` touches any other member.
 */
function asFetch(stub: (url: string, options: RequestInit) => Promise<unknown>): typeof fetch {
  return stub as unknown as typeof fetch;
}

beforeEach(() => {
  timers = new Map();
  nextTimer = 1;
  wired = [];
  realSetTimeout = window.setTimeout;
  realClearTimeout = window.clearTimeout;

  // ⚠️ ON `window`, NOT ON `globalThis`, because `window.setTimeout` is what the
  // module writes — and the cast is the overload set, which a two-argument stub
  // cannot spell. Restored in `afterEach` from the references captured here.
  window.setTimeout = ((handler: TimerHandler, ms?: number): number => {
    const id = nextTimer++;

    timers.set(id, { fn: handler as () => void, ms: ms ?? 0 });

    return id;
  }) as unknown as typeof window.setTimeout;

  window.clearTimeout = ((id?: number): void => {
    if (id !== undefined) {
      timers.delete(id);
    }
  }) as unknown as typeof window.clearTimeout;
});

afterEach(() => {
  wired.forEach((live) => { live.stop(); });
  window.setTimeout = realSetTimeout;
  window.clearTimeout = realClearTimeout;
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// The bytes.

// ⚠️ THE ONE THAT COST A NOTE ITS SAVES. `keepalive` caps the body at 64KB of
// BYTES and REJECTS anything over rather than downgrading, so a character count
// passes a page of accented prose straight into a rejection — and since the
// difference stays outstanding, every later pause fails identically. Forever.
it('byteLength counts encoded bytes, not UTF-16 code units', () => {
  expect(byteLength('abc')).toBe(3);
  // Four code units, five bytes.
  expect('però'.length).toBe(4);
  expect(byteLength('però')).toBe(5);
  // Three bytes each, one code unit each.
  expect(byteLength('日本語')).toBe(9);
});

// Without a TextEncoder there is no honest byte count, and the safe answer is
// "too big" — which turns keepalive off rather than guessing it on.
it('byteLength refuses to guess when it cannot encode', () => {
  const host = window as unknown as { TextEncoder?: typeof TextEncoder };
  const real = host.TextEncoder;

  delete host.TextEncoder;

  try {
    expect(byteLength('abc')).toBe(Infinity);
  } finally {
    host.TextEncoder = real;
  }
});

// ---------------------------------------------------------------------------
// What moved.

it('changed answers only the keys that moved, and only the ones it was shown', () => {
  const kept = { title: 'Rota', body: 'Mondays.', folder_id: '3' };

  expect(changed(kept, kept)).toEqual({});
  expect(changed(kept, { title: 'Rota', body: 'Tuesdays.', folder_id: '3' })).toEqual({
    body: 'Tuesdays.'
  });
  // Clearing a field is a change, not an absence.
  expect(changed(kept, { title: '', body: 'Mondays.', folder_id: '3' })).toEqual({ title: '' });
  // A key the page does not draw is a control that is absent.
  expect(changed(kept, { title: 'Rota' })).toEqual({});
});

// ---------------------------------------------------------------------------
// The envelope.

// ⚠️ A PROXY RESTARTING MID-DEPLOY ANSWERS WITH HTML. Letting response.json()
// reject would put `Unexpected token '<'` in the line where the save is meant
// to report itself.
it('an unreadable body is no reason at all, not a parser message', async () => {
  await expect(
    readAnswer({ json: () => Promise.reject(new SyntaxError("Unexpected token '<'")) })
  ).rejects.toThrow(new Error(''));
});

// ⚠️ `ok` IS NOT THE TEST, THE ENVELOPE IS: this application answers a refusal
// with {success:false, error} and a 403 or 422, so a body that parsed still has
// to say it worked.
it('a refusal that parsed is still a refusal, and keeps its reason', async () => {
  await expect(
    readAnswer({ json: () => Promise.resolve({ success: false, error: 'Not your board.' }) })
  ).rejects.toThrow(new Error('Not your board.'));

  await expect(
    readAnswer({ json: () => Promise.resolve({ success: true, title: 'Rota' }) })
  ).resolves.toEqual({ success: true, title: 'Rota' });
});

// ---------------------------------------------------------------------------
// The save.

it('a save carries only what moved, and asks for keepalive under the ceiling', async () => {
  const { calls, fetch: stub } = recorder();

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { title: 'Rota', body: 'Mondays.', folder_id: '3' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'Tuesdays.';
  live.schedule();
  tick();
  await settle();

  expect(calls.length).toBe(1);
  expect(calls[0].options.keepalive).toBe(true);
  expect(JSON.parse(String(calls[0].options.body))).toEqual({ body: 'Tuesdays.' });
});

// ⚠️ REJECTED, NOT DOWNGRADED — so the flag has to come off and the save go
// again, or the body is simply never written.
it('a fetch rejection retries once without keepalive', async () => {
  const calls: (boolean | undefined)[] = [];

  vi.stubGlobal(
    'fetch',
    asFetch((url, options) => {
      calls.push(options.keepalive);

      return options.keepalive
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    })
  );

  const controls: Record<string, string> = { body: '' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  expect(calls).toEqual([true, false]);
});

// ⚠️ AND NOT ON A REFUSAL THE SERVER SENT, which arrives as a RESOLVED response.
// Retrying those would double every rejected write.
it('a refusal is not retried', async () => {
  const { calls, fetch: stub } = recorder({ success: false, error: 'No.' }, 403);

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };
  const said: [string, boolean][] = [];

  const live = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    say: (message, bad) => { said.push([message, bad]); }
  });

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  expect(calls.length).toBe(1);
  expect(said[said.length - 1]).toEqual(['No.', true]);
});

// ⚠️ THE CASE A "IS A TIMER PENDING" FLUSH ANSWERS NO FOR. An edit made while a
// save was in flight has had its timer cleared already and lives only in the
// "and there is more" flag; closing the tab there used to drop it.
it('the unload flush sees an edit made while a save was in flight', async () => {
  let release = (): void => {};
  const calls: unknown[] = [];

  vi.stubGlobal(
    'fetch',
    asFetch((url, options) => {
      calls.push(JSON.parse(String(options.body)));

      return new Promise((resolve) => {
        release = () => { resolve({ ok: true, json: () => Promise.resolve({ success: true }) }); };
      });
    })
  );

  const controls: Record<string, string> = { body: '' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'one';
  live.flush();
  await settle();
  expect(calls).toEqual([{ body: 'one' }]);

  // Typed again while the first is still in the air: the pause fires, finds a
  // request already going, and clears its own timer.
  controls.body = 'one two';
  live.schedule();
  tick();
  expect(pending()).toBe(0);

  // The tab closes here. Nothing has been sent for "one two".
  unload();
  await settle();
  expect(calls.length).toBe(1);

  release();
  await settle();
  await settle();

  expect(calls[1]).toEqual({ body: 'one two' });
});

// One request at a time: two in flight together can land in either order, and
// the loser is the one that wrote LAST.
it('a second save waits for the first and then sends what is left', async () => {
  const releases: (() => void)[] = [];
  const calls: unknown[] = [];

  vi.stubGlobal(
    'fetch',
    asFetch((url, options) => {
      calls.push(JSON.parse(String(options.body)));

      return new Promise((resolve) => {
        releases.push(() => { resolve({ ok: true, json: () => Promise.resolve({ success: true }) }); });
      });
    })
  );

  const controls: Record<string, string> = { body: '' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'one';
  live.flush();
  await settle();

  controls.body = 'one two';
  live.flush();
  await settle();

  expect(calls.length).toBe(1);

  releases[0]();
  await settle();
  await settle();

  expect(calls).toEqual([{ body: 'one' }, { body: 'one two' }]);
});

// ⚠️ WHAT WAS SENT, NOT WHAT IS ON SCREEN. Treating the current controls as
// saved would lose everything typed while the request was in the air.
it('a failed save leaves the difference outstanding for the next pause', async () => {
  let fail = true;
  const calls: unknown[] = [];

  vi.stubGlobal(
    'fetch',
    asFetch((url, options) => {
      calls.push(JSON.parse(String(options.body)));

      return Promise.resolve({
        ok: !fail,
        json: () => Promise.resolve(fail ? { success: false, error: 'No.' } : { success: true })
      });
    })
  );

  const controls: Record<string, string> = { body: '' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  fail = false;
  live.flush();
  await settle();
  await settle();

  expect(calls).toEqual([{ body: 'Tuesdays.' }, { body: 'Tuesdays.' }]);
});

// An instruction rather than a value: enough on its own to make a save worth
// sending, even when no field has moved.
it('an intent is sent with nothing else moving, and settle() stops it repeating', async () => {
  const { calls, fetch: stub } = recorder({ success: true, folder_id: 7 });

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { folder_id: '' };
  let naming = 'Receipts';

  const live: LiveSave = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    intent: () => (naming === '' ? null : { folder_new: naming }),
    onSaved: (answer) => {
      naming = '';
      controls.folder_id = String(answer.folder_id);
      live.settle('folder_id', controls.folder_id);
    }
  });

  live.flush();
  await settle();
  await settle();

  expect(JSON.parse(String(calls[0].options.body))).toEqual({ folder_new: 'Receipts' });

  // Nothing outstanding now: the shelf the server made is what the page holds.
  live.flush();
  await settle();

  expect(calls.length).toBe(1);
});

// ---------------------------------------------------------------------------
// What it says.

// ⚠️ "Saved" IS A CLAIM ABOUT THE LAST FEW SECONDS. Left standing it becomes a
// claim about a save that happened at some point, beside a note nobody has
// touched since — which is the thing it was put there instead of.
// ⚠️ NO TRANSLATOR MEANS THE KEY, NOT ENGLISH. The default used to return the
// `fallback` each call site passed, so a caller that forgot to hand over a
// translator showed plausible English in every locale and nothing failed —
// which is the fault `lang/store.js` was written to remove. `save_failed` on
// screen is a bug report; "Could not save" in Italian is not.
it('a wire with no translator says the key', async () => {
  const { fetch: stub } = recorder();

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };
  const said: string[] = [];

  const live = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    say: (message) => { said.push(message); }
  });

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  expect(said).toEqual(['saving', 'saved']);
});

/**
 * The real English strings, as `lang/en/app.php` writes them.
 *
 * ⚠️ IMPORTED AT RUN TIME, BECAUSE THE MODULE IS GENERATED AND GITIGNORED —
 * `web/__tests__/trash-report.test.ts`'s own reason, and the same shape. A
 * static import would make this file unloadable in a clone that has never run
 * `php artisan lang:js`.
 */
let t: (key: string, params?: Record<string, string | number>) => string;

beforeAll(async () => {
  const store = await import('../../lang/store.js');

  await import('../../lang/en.js');

  t = store.t;
});

it('Saved is taken back down, and a keystroke takes it down at once', async () => {
  const { fetch: stub } = recorder();

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };
  const said: string[] = [];

  const live = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    say: (message) => { said.push(message); },
    // ⚠️ THE REAL TRANSLATOR, as every caller hands over. What a reader sees
    // is `lang/en/app.php`'s own words, and this asserts those rather than a
    // literal that lived in the file under test.
    words: t
  });

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  expect(said).toEqual(['Saving…', 'Saved']);

  // The verdict's own timer.
  tick();
  expect(said[said.length - 1]).toBe('');

  // And typing again clears it without waiting: a second save, then a
  // keystroke while its "Saved" is still standing.
  controls.body = 'Wednesdays.';
  live.flush();
  await settle();
  await settle();
  said.length = 0;
  live.schedule();
  expect(said).toEqual(['']);
});

// ---------------------------------------------------------------------------
// The two extra payloads, and the address.

// ⚠️ A RIDER IS NOT AN INTENT, and the difference is whether an untouched
// surface writes itself. An idempotency key has to reach the create, but a key
// that also JUSTIFIED a save would make every composer somebody opened and
// abandoned write an empty row on its way out — the unload flush asks
// `intent()` too, and would have found one every time.
it('a rider decorates a save but never causes one', async () => {
  const { calls, fetch: stub } = recorder();

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };

  const live = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    rider: () => ({ client_token: 'tok-1' })
  });

  // Nothing typed. The rider is there, and it is not a reason.
  live.flush();
  unload();
  await settle();
  expect(calls.length).toBe(0);

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();

  expect(JSON.parse(String(calls[0].options.body))).toEqual({
    body: 'Tuesdays.',
    client_token: 'tok-1'
  });
});

// ⚠️ THE URL MOVES EXACTLY ONCE: a composer's first save CREATES and every save
// after it UPDATES. Captured instead of asked for, the second save would go
// back to the create endpoint and write a second row.
it('the save asks for its URL every time, so a create can become an update', async () => {
  const { calls, fetch: stub } = recorder({ success: true, note_id: 7 });

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };
  let id: unknown = null;

  const live = wireUp({
    url: () => (id === null ? '/create' : '/notes/' + String(id) + '/update'),
    reading: () => ({ ...controls }),
    onSaved: (answer) => { id = answer.note_id; }
  });

  controls.body = 'one';
  live.flush();
  await settle();
  await settle();

  controls.body = 'one two';
  live.flush();
  await settle();
  await settle();

  expect(calls.map((call) => call.url)).toEqual(['/create', '/notes/7/update']);
});

// ---------------------------------------------------------------------------
// The base (notes D2): what the server held, so a stale write forks.

it('baseOf rides only when its key moved, and a resend carries the same base', async () => {
  let fail = true;
  const calls: Record<string, unknown>[] = [];

  vi.stubGlobal(
    'fetch',
    asFetch((url, options) => {
      calls.push(JSON.parse(String(options.body)));

      return Promise.resolve({
        ok: !fail,
        json: () => Promise.resolve(fail ? { success: false, error: 'No.' } : { success: true })
      });
    })
  );

  const controls: Record<string, string> = { title: 'Rota', body: 'Mondays.' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }), baseOf: ['body'] });

  controls.title = 'Rota 2';
  live.flush();
  await settle();
  await settle();

  controls.body = 'Tuesdays.';
  live.flush();
  await settle();
  await settle();

  fail = false;
  live.flush();
  await settle();
  await settle();

  controls.body = 'Wednesdays.';
  live.flush();
  await settle();
  await settle();

  expect(calls).toEqual([
    { title: 'Rota 2' },
    { title: 'Rota 2', body: 'Tuesdays.', base: { body: 'Mondays.' } },
    { title: 'Rota 2', body: 'Tuesdays.', base: { body: 'Mondays.' } },
    { body: 'Wednesdays.', base: { body: 'Tuesdays.' } }
  ]);
});

it('an unload over the keepalive ceiling drops only the base, and only where that fits', async () => {
  const { calls, fetch: stub } = recorder();

  vi.stubGlobal('fetch', stub);

  // Each half fits under the ceiling alone; together, mine plus the base do not.
  const half = Math.floor(KEEPALIVE_CEILING / 2) + 100;
  const controls: Record<string, string> = { body: 'a'.repeat(half) };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }), baseOf: ['body'] });

  controls.body = 'b'.repeat(half);
  unload();
  await settle();

  expect(calls.length).toBe(1);
  expect(calls[0].options.keepalive).toBe(true);
  expect(JSON.parse(String(calls[0].options.body))).toEqual({ body: 'b'.repeat(half) });

  // An ordinary pause over the ceiling keeps its base and goes without keepalive.
  controls.body = 'c'.repeat(half);
  live.flush();
  await settle();

  expect(calls[1].options.keepalive).toBe(false);
  expect(JSON.parse(String(calls[1].options.body)).base).toEqual({ body: 'b'.repeat(half) });

  // Too big even bare: the base stays (nothing is gained by dropping it).
  controls.body = 'd'.repeat(KEEPALIVE_CEILING);
  unload();
  await settle();

  expect(JSON.parse(String(calls[2].options.body)).base).toEqual({ body: 'c'.repeat(half) });
});

it('a 404 with a gone word stops every later save and keeps the text outstanding', async () => {
  const { calls, fetch: stub } = recorder({ message: 'Not Found' }, 404);

  vi.stubGlobal('fetch', stub);

  const said: [string, boolean][] = [];
  const controls: Record<string, string> = { body: '' };
  const live = wireUp({
    url: '/save',
    reading: () => ({ ...controls }),
    say: (message, bad) => { said.push([message, bad]); },
    gone: 'note_gone_kept'
  });

  controls.body = 'mine';
  live.flush();
  await settle();
  await settle();

  expect(said[said.length - 1]).toEqual(['note_gone_kept', true]);

  live.schedule();
  tick();
  live.flush();
  unload();
  await settle();

  expect(calls.length).toBe(1);
  expect(live.kept.body).toBe('');
});

it('a 404 without a gone word is an ordinary failure, retried', async () => {
  const { calls, fetch: stub } = recorder({ message: 'Not Found' }, 404);

  vi.stubGlobal('fetch', stub);

  const controls: Record<string, string> = { body: '' };
  const live = wireUp({ url: '/save', reading: () => ({ ...controls }) });

  controls.body = 'mine';
  live.flush();
  await settle();
  await settle();
  live.flush();
  await settle();
  await settle();

  expect(calls.length).toBe(2);
});

// ---------------------------------------------------------------------------
// The door the vanilla modules come through.

/**
 * `window.TasksLiveSave`, and the only thing that checks the handover.
 *
 * ⚠️ WRITTEN FOR THE PORT, AND ONE OF THE TWO READERS HAS SINCE STOPPED BEING
 * ONE. `resources/js/web/noteMenu.ts` still reads this global and NOTHING
 * TYPECHECKS THAT HANDOVER: it describes the global with a `declare global`
 * written from this file rather than imported from it, so it is read as text
 * here and the names it takes are checked against what the module actually
 * publishes. `resources/js/app/note-postit.js` was the second, and the only
 * witness for `wire`; it is `web/notePostIt/index.ts` now and takes both names
 * by import, which is checked below in that shape rather than dropped.
 */
const published = (window as unknown as { TasksLiveSave: Record<string, unknown> }).TasksLiveSave;

/**
 * The roster, stated. Three constants and four functions.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find.
 */
const ROSTER = [
  'WAIT',
  'KEEPALIVE_CEILING',
  'VERDICT_WAIT',
  'byteLength',
  'changed',
  'readAnswer',
  'wire'
];

it('importing the module publishes the whole global, from module scope', () => {
  expect(published).toBeTypeOf('object');
  expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
  expect(published.WAIT).toBe(WAIT);
  expect(published.KEEPALIVE_CEILING).toBe(KEEPALIVE_CEILING);
  expect(published.VERDICT_WAIT).toBe(VERDICT_WAIT);
  expect(published.byteLength).toBe(byteLength);
  expect(published.changed).toBe(changed);
  expect(published.readAnswer).toBe(readAnswer);
  expect(published.wire).toBe(wire);
});

it('every member the reader on the global takes off it is published', () => {
  const taken = new Set<string>();

  for (const source of [noteMenuSource]) {
    // ⚠️ COMMENTS OFF FIRST, AND THAT IS NOT TIDINESS. `web/noteMenu.ts` spells
    // `window.TasksLiveSave.readAnswer` twice — once in a docblock at the head
    // of the file explaining that two tests read it as text, and once in the
    // call that actually does the work. Demonstrated: replacing the real call
    // with `response.json()` left this file 21/21 green, because the DOCBLOCK
    // still satisfied the premise below. A scan that accepts a comment as a
    // read is decorative.
    for (const found of withoutComments(source).matchAll(/window\.TasksLiveSave\.([A-Za-z_$][\w$]*)/g)) {
      taken.add(found[1]);
    }
  }

  // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
  // assert over an empty set and pass over a global that published nothing.
  //
  // ⚠️ AND IT IS ONE NAME RATHER THAN TWO BECAUSE A READER LEFT THE DOOR, not
  // because `wire` stopped mattering. `note-postit.js` was the sole witness
  // here for `wire` — measured, before it went — so narrowing this list and
  // stopping there would have left the module's main entry point guarded by
  // nothing while looking like a repair. The test below is the other half.
  expect([...taken].sort()).toEqual(['readAnswer']);

  for (const name of taken) {
    expect(Object.keys(published)).toContain(name);
  }
});

/**
 * Every name the post-it takes off this module, with the local name each one
 * is bound to.
 *
 * ⚠️ THE STATEMENT, NOT THE CALL SITES, FOR THE ROSTER — `wire` is imported
 * under an alias (`wire as wireLiveSave`) because the post-it has a `saving()`
 * of its own, so counting uses of `wire` would find nothing. What crosses the
 * file boundary is the specifier list. The alias is carried through so the
 * companion test below can go and look for the USES.
 */
function importedByThePostIt(): Array<{ name: string; local: string }> {
  const statement = /^import \{([^}]*)\} from '\.\.\/liveSave';$/m.exec(notePostItSource);

  expect(statement, 'web/notePostIt/index.ts imports web/liveSave by name').not.toBeNull();

  return (statement as RegExpExecArray)[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const [name, local] = part.split(/\s+as\s+/);

      return { name: name.trim(), local: (local ?? name).trim() };
    });
}

it('every member the post-it takes by import is exported and published', () => {
  const taken = importedByThePostIt();

  // ⚠️ THE PREMISE, in the shape the scan above states it: an import statement
  // that had stopped naming these would make the loop below assert over an
  // empty list and pass over a module that exported nothing.
  expect(taken.map((one) => one.name).sort()).toEqual(['readAnswer', 'wire']);

  for (const { name } of taken) {
    // Exported by the module, and on the door the remaining vanilla-shaped
    // reader still comes through — both, because the two can drift apart.
    expect(ROSTER).toContain(name);
    expect(Object.keys(published)).toContain(name);
  }
});

// ⚠️ AN IMPORT LIST IS NOT A DEPENDENCY, AND THIS ONE HAS BEEN CAUGHT SAYING
// SO. Replace the `readAnswer(response)` in `web/notePostIt/index.ts` with a
// hand-rolled reader that keeps the envelope check and drops the parse-catch:
// the specifier list is untouched, `tsconfig.json` sets neither
// `noUnusedLocals` nor `noUnusedParameters` so tsc says nothing about the now
// dead import, and the whole product's suite stays green. The behavioural half
// of that is `web/__tests__/notePostIt.test.ts`'s "an unreadable body is no
// reason at all"; this is the cheap half, in the shape
// `web/rich/__tests__/editor.test.ts` already uses — over USES, not over the
// statement.
it('and the post-it really uses each one, rather than naming it', () => {
  const code = withoutComments(notePostItSource);
  const taken = importedByThePostIt();

  expect(taken.length, 'the premise: an empty list proves nothing').toBeGreaterThan(0);

  for (const { name, local } of taken) {
    const uses = code.match(new RegExp('\\b' + local + '\\b', 'g')) ?? [];

    // One occurrence is the import statement itself and nothing else.
    expect(uses.length, `${name} is imported and then used`).toBeGreaterThan(1);
  }
});

// ⚠️ THE GUARD THE SCRIPT OPENED WITH, WHICH `tasks-note-postit.test.mjs` USED
// TO PIN BY READING `if (window.TasksLiveSave) { return; }` OUT OF THE SOURCE.
// (That file is gone with the module it read; its own once-per-document
// question is `web/__tests__/notePostIt.test.ts`'s now, asked this way.)
// It cannot fire under ES module semantics — one evaluation per document,
// however many entries import the file — so the assertion had to stop being
// about the text and start being about the behaviour: a document that somehow
// already holds a copy keeps the one the handles already returned are closed
// over.
it('refuses to replace a copy the document already holds', async () => {
  const host = window as unknown as { TasksLiveSave?: unknown };
  const already = host.TasksLiveSave;
  const first = { wire: () => { throw new Error('the first copy must stand'); } };

  host.TasksLiveSave = first;

  try {
    vi.resetModules();
    await import('../liveSave');

    expect(host.TasksLiveSave).toBe(first);
  } finally {
    host.TasksLiveSave = already;
  }
});

// ⚠️ AND EVERY CALLER SAYS ITS SENTENCES IN THE READER'S LANGUAGE — the one
// thing about this module a caller can get wrong silently. `words()` defaults to
// returning the key it was handed, which is the only honest default for a module
// that must never invent English, and it means a caller that omits the option
// prints `saving`, `saved` and `save_failed` at the reader in every locale. The
// React notes screen did exactly that from its flip until `words: t` was added,
// while the vanilla post-it path beside it had always passed `PijuT`
// (`web/notePostIt/index.ts:1352`). Nothing could see it: the screen has no test, the
// keys resolve, and a state line reading `saved` is a word.
it('every surface that wires this hands it a translator', () => {
  // ⚠️ VITE'S OWN GLOB, NOT `node:fs` — this program's `tsconfig.json` names
  // only `vite/client` in `types`, so a test that reads the tree with `readdirSync`
  // typechecks nowhere. `?raw` is how the two vanilla readers above are read too.
  const tree = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const wiring = /\bliveSave\(\{([\s\S]*?)\n\s*\}\);/g;
  let found = 0;

  for (const [path, raw] of Object.entries(tree)) {
    if (path.includes('__tests__') || path.endsWith('liveSave.ts')) continue;

    // Comments first: a docblock naming the call is not a wiring.
    const source = withoutComments(raw);

    for (const [, options] of source.matchAll(wiring)) {
      found += 1;
      expect(options, `${path} wires liveSave with no words()`).toMatch(/\bwords:/);
    }
  }

  expect(found).toBeGreaterThan(0);
});
