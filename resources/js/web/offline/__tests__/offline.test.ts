/**
 * The Tasks module's half of the offline queue: the allowlist, the sentence the
 * pill says, and the plural nobody else in this file has to choose.
 *
 * ⚠️ THIS IS `tests/js/tasks-offline.test.mjs`, QUESTION FOR QUESTION. That file
 * drove `resources/js/app/offline.js` under `new Function('window', 'document',
 * source)` against a hand-made window; the Phase 8 port made the module
 * `resources/js/web/offline/offline.ts`, which `node --test` cannot import —
 * `resources/js/package.json` pins `"type": "commonjs"` and the `test` script
 * registers no TypeScript loader. So the module picks the runner.
 *
 * ⚠️ AND THREE OF ITS ASSERTIONS DID NOT COME. They read `resources/css/
 * app-offline.css`, and `vitest.config.ts` leaves `css` at its default `false`:
 * a `?raw` import of a stylesheet answers with the EMPTY STRING, so
 * `toContain()` fails for the wrong reason and every `not.toContain()` beside
 * it passes over nothing. They are `tests/js/offline-css.test.mjs` now, which is
 * the split `tests/js/row-cursor-css.test.mjs` made one seam earlier.
 *
 * ⚠️ AND THE OLD FILE'S `withTranslations()` WAS DEAD, WHICH IS WHY IT IS NOT
 * COPIED. It installed a fake `window.t` and a comment calling it
 * *"layouts/admin.blade.php's own window.t, copied exactly"*; `window.t` is
 * defined nowhere in this application and the module has read the bare `PijuT`
 * global since before this port, so every sentence those tests asserted came
 * from `tests/js/helpers/translations.mjs` and not from the fake beside them —
 * exactly what that helper's own docblock warns about: *"A test still setting
 * `t:` on its fake window is quietly asserting against the real English strings
 * this file installs."* The replacement is `./strings.ts`, which installs a real
 * `PijuT` and fails the build if its sentences drift from `lang/en/app.php`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import source from '../offline.ts?raw';
import toggleSource from '../../completeToggle.ts?raw';
import { ENGLISH, agreesWithTheLangFile, translator } from './strings';

import commandsSource from '../commands.ts?raw';
import { browserScript } from '../../../../../tests/js/helpers/typescript.mjs';
import outboxSource from '../../../offline-outbox.js?raw';

/**
 * The two classic scripts this file needs, read as TEXT and evaluated.
 *
 * ⚠️ NOT `import outbox from '…/offline-outbox.js'`, WHICH RESOLVES AND THEN
 * FAILS THE TYPECHECK. `tsconfig.json` pins `allowJs: false`, so a plain import
 * of either is `TS7016: implicitly has an 'any' type` — and `noUncheckedAny` is
 * not what is wanted here anyway: the old harness ran these under
 * `new Function` and so does `web/__tests__/noteCursor.test.ts`, which is the
 * house pattern for a vanilla module a TypeScript test has to drive.
 *
 * ⚠️ AND THE OUTBOX IS HANDED A `module`, SO IT EXPORTS RATHER THAN INSTALLS.
 * Its tail is `if (typeof module !== 'undefined' && module.exports)` — the
 * CommonJS branch, which is the one every `tests/js` file takes through
 * `require()`. Taking the browser branch here would patch this jsdom's `fetch`
 * for every test in the process.
 */
interface OutboxApi {
  ruleFor(
    rules: unknown[],
    method: string,
    url: string,
    headers: Record<string, string>
  ): { label?: string } | null;
}

function outboxModule(): OutboxApi {
  const box: { exports: OutboxApi } = { exports: {} as OutboxApi };

  new Function('module', 'window', outboxSource)(box, window);

  return box.exports;
}

/** The vocabulary, published onto this window exactly as the page entry does. */
function installVocabulary(): void {
  new Function('window', browserScript(commandsSource))(window);
}

const outbox = outboxModule();

interface OfflineApi {
  RULES: Array<{ method: string; pattern: RegExp; label?: string; header?: string }>;
  PENDING_CLASS: string;
  OPT_IN: string;
  TOKEN_ATTR: string;
  sentenceFor(state: { pending?: number; parked?: boolean; dead?: unknown[] }): { text: string; tone: string } | null;
  say(phrase: string, count: number): string;
  tokensIn(dead: unknown[]): string[];
  taskIdOf(url: string): number;
  fieldLabel(field: string): string;
  trayRowsFor(dead: unknown[]): Array<Record<string, unknown>>;
  resendFor(row: unknown, entry: unknown, field: string): { url: string; method: string; body: string } | null;
  markPending(item: Element | null): void;
  markPendingTask(id: string | number | null | undefined): void;
  clearPending(): void;
  provisional(node: Element | null, token: string): void;
  dropProvisional(token: string): number;
}

const globals = globalThis as unknown as { PijuT?: typeof translator };
const win = window as unknown as {
  TasksOffline?: OfflineApi;
  TasksOfflineCommands?: unknown;
  TasksConflicts?: unknown;
  SentientOutboxInstance?: unknown;
};

/**
 * Evaluate the module, with the vocabulary in front of it as the page entry has
 * it (`pages/app-layouts-admin-6.js:110-113`).
 *
 * ⚠️ DYNAMIC, AND AFTER `resetModules()`, BECAUSE THE MODULE PUBLISHES AND
 * INSTALLS AS IT EVALUATES. A static `import` runs once for the whole file and
 * would hand every test the object the first one made — including its
 * translator, which the module reads ONCE at module scope exactly as the IIFE
 * did.
 *
 * ⚠️ AND WITH NO `SentientOutboxInstance` UNLESS ONE IS ASKED FOR, which is the
 * old harness's `load()`: it gave the module a document with
 * `addEventListener: null` so nothing bound. That guard cannot be reproduced
 * under jsdom — `document.addEventListener` is real — and it no longer decides
 * what is published either: the port publishes all sixteen members from module
 * scope, before both guards. The absent outbox is what still stops anything
 * binding, and it is the honest half of that old arrangement.
 */
async function load(withVocabulary = true): Promise<OfflineApi> {
  vi.resetModules();

  delete win.TasksOffline;
  delete win.TasksOfflineCommands;
  delete win.TasksConflicts;

  if (withVocabulary) {
    installVocabulary();
  }

  await import('../offline');

  return win.TasksOffline as unknown as OfflineApi;
}

beforeEach(() => {
  globals.PijuT = translator;
  delete win.SentientOutboxInstance;
  document.body.innerHTML = '';
});

afterEach(() => {
  delete globals.PijuT;
});

// --- the allowlist ---

describe('the allowlist', () => {
  it('is the ten acts the vocabulary holds, in its order', async () => {
    // ⚠️ THIS FILE NO LONGER WRITES THE LIST DOWN. RULES is a projection of
    // offline-commands.js — an eleventh act is added by arguing for it there,
    // and the shape asserted here is the DERIVATION rather than the decision.
    // `plan a time block`/`move a time block`/`resize a time block`
    // (`block.create`/`block.move`/`block.resize`) are the three added
    // 2026-09-11 beside `agendaDrag.ts`; unlike the other nine, the server's
    // own `TaskCommandRegistry::COMMANDS` does not YET name them (see
    // offline-commands.js's own "ADDED 2026-09-11" paragraph) — a gap in the
    // PHP registry, not in this projection.
    const api = await load();

    expect(api.RULES.map((r) => r.label)).toEqual(
      ['complete', 'reopen', 'create', 'create', 'edit', 'move', 'delete', 'schedule', 'plan a time block', 'move a time block', 'resize a time block']
    );
    expect(api.RULES.every((r) => r.method === 'POST')).toBe(true);
  });

  it('is EMPTY when the page loaded no vocabulary, rather than throwing', async () => {
    // ⚠️ NOT IN THE OLD FILE, AND IT IS THE OTHER HALF OF THE TEST ABOVE. The
    // module's own docblock states it — *"an absent vocabulary is an empty
    // list, not a throw"* — and the old `new Function` harness could not ask,
    // because it evaluated the vocabulary before the module every time.
    const api = await load(false);

    expect(api.RULES).toEqual([]);
    expect(api.OPT_IN).toBe('X-Offline-Queue');
  });

  it('is header-gated for creating and editing and not for the two ticks', async () => {
    // Both endpoints are posted to by callers that read something out of the
    // answer — an id for a create, a stored source_url for an edit — and only
    // the ones that can cope with `{queued: true}` may be held. Completing and
    // reopening have one caller each and it needs no answer at all.
    const api = await load();
    const byLabel = (label: string) => api.RULES.filter((r) => r.label === label);

    expect(byLabel('create').every((r) => r.header === 'X-Offline-Queue')).toBe(true);
    expect(byLabel('edit').every((r) => r.header === 'X-Offline-Queue')).toBe(true);
    expect(byLabel('complete').every((r) => !r.header)).toBe(true);
    expect(byLabel('reopen').every((r) => !r.header)).toBe(true);
  });

  it('queues a create only for a caller that opted in', async () => {
    const api = await load();
    const url = '/spaces/3/items';

    expect(outbox.ruleFor(api.RULES, 'POST', url, {})).toBe(null);
    expect(outbox.ruleFor(api.RULES, 'POST', url, { 'X-Offline-Queue': '1' })?.label).toBe('create');
  });

  it('anchors its patterns — an endpoint below the allowed one is not allowed', async () => {
    // An unanchored /complete also matches /tasks/items/9/complete-all and
    // anything a future route adds below it.
    const api = await load();
    const complete = api.RULES[0].pattern;

    expect(complete.test('/items/9/complete')).toBe(true);
    expect(complete.test('/items/1234/complete')).toBe(true);
    expect(complete.test('/items/9/complete-all')).toBe(false);
    expect(complete.test('/x/tasks/items/9/complete')).toBe(false);
    expect(complete.test('/items/abc/complete')).toBe(false);
  });

  it('leaves a write with no command off the list', async () => {
    // ⚠️ THE DENYLIST IS THE COMMAND VOCABULARY'S COMPLEMENT, which is the
    // whole of Phase 7's inversion: an endpoint is refused offline because no
    // command names it, not because somebody remembered to leave it off.
    // `/position` is the retired index the neighbour contract replaced; a
    // comment and a note edit are writes the BROWSER does not queue — both
    // are named in the vocabulary and both carry `held: false` with their
    // reason, which contributes no rule, so this list is as true of a
    // listed-but-unheld command as of one nothing names at all.
    const api = await load();
    const refused = [
      '/items/9/position',
      '/items/9/comments',
      '/items/9/move-to-space',
      '/items/9/assign',
      '/items/9/labels',
      '/notes/4/update'
    ];

    for (const path of refused) {
      expect(api.RULES.some((rule) => rule.pattern.test(path)), `${path} must not be replayable`).toBe(false);
    }
  });

  it('holds moving and deleting, and only for a caller that opted in', async () => {
    // ⚠️ WHAT PHASES 3.1 TO 3.6 BOUGHT. A move used to say "position 3" — a
    // claim about a list two other people had reordered, replayed in silence
    // over their work. It says "between these two cards" now, and a pair the
    // group no longer holds is refused with the row left where the reader put
    // it. Deleting is soft, so a late replay destroys nothing unrecoverable.
    const api = await load();

    for (const url of ['/items/9/move', '/items/9/delete']) {
      expect(outbox.ruleFor(api.RULES, 'POST', url, {}), `${url}: no header, no hold`).toBe(null);
      expect(
        outbox.ruleFor(api.RULES, 'POST', url, { 'X-Offline-Queue': '1' }),
        `${url}: held for a composer that can draw it`
      ).toBeTruthy();
    }
  });

  it('holds a reschedule only for the composer that opted in', async () => {
    // ⚠️ THE SAME ENDPOINT, MOST OF ITS CALLERS UNCHANGED. The schedule
    // drawer, the deadline quick-menu, list-inline's date cell and Blade's
    // own calendar drag all read the dates the server settled on and send no
    // header — so a network error at any of THEM must still surface as a
    // normal failure, exactly as before this command was held.
    const api = await load();
    const url = '/items/9/schedule';

    expect(
      outbox.ruleFor(api.RULES, 'POST', url, {}),
      "no header, no hold — the drawer and Blade's calendar are untouched"
    ).toBe(null);
    expect(
      outbox.ruleFor(api.RULES, 'POST', url, { 'X-Offline-Queue': '1' }),
      "held for the React calendar's two drags, which opt in and paint optimistically"
    ).toBeTruthy();
  });
});

// --- what the pill says ---

describe('what the pill says', () => {
  it('has English that is still what the lang file says', () => {
    // ⚠️ THE GUARD ON THE HAND-KEPT MAP, and it is a test rather than a comment
    // because a copied sentence that drifts is a test asserting itself. The
    // size check is its own floor: a `?raw` import that answered with the empty
    // string would make every regex below it miss and read as drift.
    const agreement = agreesWithTheLangFile();

    expect(agreement.size).toBeGreaterThan(10000);
    expect(agreement.drifted).toEqual([]);
  });

  it('says nothing at all about an empty queue', async () => {
    const api = await load();

    expect(api.sentenceFor({ pending: 0, parked: false, dead: [] })).toBe(null);
  });

  it("says how much is waiting, in the reader's own language", async () => {
    const api = await load();
    const said = api.sentenceFor({ pending: 2, parked: false, dead: [] });

    expect(said?.tone).toBe('muted');
    expect(api.say(said?.text ?? '', 2)).toBe('2 changes saved on this device, waiting for the network.');
  });

  it('gives a parked queue its own sentence, not a count over a lapsed session', async () => {
    // "1 change waiting to save" over a session that has ended is true and
    // useless: nothing will send until the reader signs in.
    const api = await load();
    const said = api.sentenceFor({ pending: 1, parked: true, dead: [] });

    expect(said?.tone).toBe('warning');
    expect(api.say(said?.text ?? '', 1)).toBe('1 change is waiting for you to sign in again.');
  });

  it('lets what the server refused outrank what is still waiting', async () => {
    const api = await load();
    const said = api.sentenceFor({ pending: 3, parked: false, dead: [{}, {}] });

    expect(said?.tone).toBe('danger');
    expect(api.say(said?.text ?? '', 2)).toBe('2 changes could not be saved and were dropped.');
  });

  it('chooses the plural here because the translator cannot choose it', async () => {
    // `PijuT` substitutes :count and hands back whatever it was given, pipe
    // and all — which is how a pill comes to read "1 change waiting…|1 changes
    // waiting…".
    const api = await load();

    expect(api.say('one|many', 1)).toBe('one');
    expect(api.say('one|many', 2)).toBe('many');
    expect(api.say('one|many', 0)).toBe('many');
    expect(api.say('no pipe here', 1), 'a string without a pipe survives').toBe('no pipe here');
  });

  it('fills EVERY :count in the chosen half, not just the first', async () => {
    // ⚠️ THE OLD FILE'S REASON FOR THIS TEST WAS FALSE AND THE TEST IS NOT.
    // It said `window.t` is `translation.replace(':' + param, value)` — one
    // occurrence — so both halves handed over at once would leave the plural
    // reading ":count changes". `window.t` is defined nowhere in this
    // application; `PijuT` is `split().join()`, every occurrence
    // (`resources/js/lang/store.js:97-99`). What `say()` still has to do is
    // choose the half BEFORE substituting, because a filled `:count` in the
    // half nobody wanted is still in the string.
    const api = await load();
    const said = api.sentenceFor({ pending: 2, parked: false, dead: [] });

    expect(api.say(said?.text ?? '', 2)).not.toContain(':count');
    expect(api.say(':count of :count', 3)).toBe('3 of 3');
  });

  it('answers with the key, never an invented English sentence, when the map is absent', async () => {
    // ⚠️ THE OLD FILE ASSERTED THE INVERSE — *"with no window.t the fallbacks
    // are still whole sentences"*, reading `said.text.includes('waiting for the
    // network')` — and it passed for the wrong reason: the sentence came from
    // `helpers/translations.mjs`, not from a fallback, because the module has
    // no English in it at all. A key with no translation comes back AS THE KEY,
    // exactly as `__()` answers on the server, and that is the contract the
    // whole `js` group is built on.
    delete globals.PijuT;

    const api = await load();
    const said = api.sentenceFor({ pending: 1, parked: false, dead: [] });

    expect(said?.text).toBe('outbox_pending');
  });
});

// --- the contract with web/completeToggle.ts ---

describe('the contract with web/completeToggle.ts', () => {
  it('spells the pending class as a literal at both ends', async () => {
    // Spelled at both ends the way view-refresh.js and live.js agree on an
    // event name: a file that read it off this one's exports would throw on a
    // page that never loaded this one.
    const api = await load();

    expect(api.PENDING_CLASS).toBe('is-outbox-pending');
    expect(
      toggleSource.includes('window.TasksOffline.markPending'),
      'completeToggle.ts marks a held tick through the published helper'
    ).toBe(true);
  });

  it('skips, in completeToggle, the two things a held write has no answer for', () => {
    expect(
      /data-repeats'\) === '1' && !queued/.test(toggleSource),
      'a repeating task is not redrawn from a server that never heard the write'
    ).toBe(true);
    expect(
      /if \(!queued\) \{\s*\n\s*shiftBlocked/.test(toggleSource),
      "dependents is the server's answer and a held write carries none"
    ).toBe(true);
  });
});

// --- what the source itself has to say ---

describe('the pill, read as text', () => {
  it('makes only the refusal pressable, and says so in markup', () => {
    // `pending` and `parked` describe a queue that empties itself. `dead` is a
    // list the outbox keeps until somebody says they have read it — without a
    // way to say so the pill sits there in red for the rest of the session.
    //
    // ⚠️ AND THE PRESS OPENS THE TRAY, WHERE IT USED TO BE `clearDead()`. What
    // it did was forget the reader's work, silently, from a control labelled
    // "Dismiss"; the escape lives at the foot of the tray now, under the list
    // of what it discards. `conflictTray.test.ts` runs the panel itself.
    //
    // ⚠️ THE CURSOR HALF OF THIS TEST IS IN `tests/js/offline-css.test.mjs`.
    expect(/data-tone'\) === 'danger'[\s\S]{0,80}openTray\(\)/.test(source), 'a press opens the tray').toBe(true);
    expect(/data-tone'\) === 'danger'[\s\S]{0,120}clearDead\(\)/.test(source), 'and never discards from the pill').toBe(false);
    expect(source.includes("addEventListener('keydown'"), 'a role=button that answers only a mouse is not a button').toBe(true);
    expect(/role', 'button'/.test(source) && /role', 'status'/.test(source), 'the role follows the tone').toBe(true);
  });

  it('puts no value on the page as markup', () => {
    // Every value it draws is prose somebody typed into a task. `innerHTML` is
    // used for exactly one thing here — emptying the list before refilling it.
    expect(source.match(/innerHTML\s*=\s*[^;]+/g) ?? []).toEqual(["innerHTML = ''"]);
  });

  it('publishes every member from ONE statement, and reaches for no window under SSR', () => {
    // ⚠️ NOT IN THE OLD FILE. The IIFE published eleven members at its line 547
    // and hung five more on the result at 683-687, with a `return` between
    // them; this is the guard on the port's promise that there is one place to
    // look. `TheSsrBundleNeedsNoBrowserTest` walks from `ssr.tsx` and never
    // reaches this module, so the window guard has nothing else watching it.
    expect(source.match(/host\.TasksOffline\s*=/g) ?? []).toHaveLength(1);
    expect(source).toContain("typeof window === 'undefined'");
    expect(Object.keys(ENGLISH).length).toBeGreaterThan(0);
  });
});

// --- a task made with no network ---

describe('a task made with no network', () => {
  it('keeps no task id on a provisional node, which is what makes it inert', async () => {
    // Everything in this product addresses a task by data-task-id — the drawer,
    // the drag engine, the inline saves, the section counts. A node without one
    // is inert by construction rather than by a list of things somebody
    // remembered to disable.
    const api = await load();
    const card = document.createElement('div');

    card.setAttribute('data-task-id', '9');
    card.className = 'tasks-card';

    api.provisional(card, 'tok-1');

    expect(card.getAttribute('data-task-id')).toBe(null);
    expect(card.getAttribute('data-client-token')).toBe('tok-1');
    expect(card.classList.contains('is-outbox-pending')).toBe(true);
  });

  it("reads the token of a refused create out of the write's own body", async () => {
    // The dead list is shared with every endpoint on the allowlist and most of
    // them carry no token; an entry that is not ours contributes nothing rather
    // than throwing.
    const api = await load();

    expect(api.tokensIn([
      { entry: { body: JSON.stringify({ title: 'x', client_token: 'tok-1' }) } },
      { entry: { body: '{}' } },
      { entry: { body: 'not json' } },
      { entry: { body: null } },
      { entry: {} },
      {}
    ])).toEqual(['tok-1']);
  });

  it('takes a refused create s row away', async () => {
    const api = await load();
    const doomed = document.createElement('tr');
    const kept = document.createElement('tr');

    doomed.setAttribute('data-client-token', 'tok-1');
    kept.setAttribute('data-client-token', 'tok-2');
    document.body.append(doomed, kept);

    expect(api.dropProvisional('tok-1')).toBe(1);
    expect(document.querySelectorAll('[data-client-token]')).toHaveLength(1);
    expect(api.dropProvisional(''), 'no token, nothing removed').toBe(0);
  });
});
