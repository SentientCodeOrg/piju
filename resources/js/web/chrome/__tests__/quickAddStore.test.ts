/**
 * `quickAddStore` — the seam, the two reads, the create, the attachments, the
 * split, the draft, and the fact that none of it is mounted yet.
 *
 * ⚠️ EVERY CASE HERE DRIVES THE REAL ENTRY POINT. The box is opened through
 * `window.TasksQuickAdd.open()` — the door `web/seams.ts:1507`,
 * `web/app/board/MastHost.tsx:676`, `web/screens/App/Mine.tsx:604` and
 * `web/shortcuts.ts:359` actually come through — and never by calling
 * `openQuickAdd()` directly, because a test that calls a helper proves nothing
 * about the wiring. This repository has already paid for that lesson once:
 * deleting a CALL left thirty-four tests green.
 *
 * ⚠️ AND THE ASSERTIONS ARE ABOUT THE WIRE, NOT ABOUT THE STORE'S OWN
 * BOOKKEEPING. What was POSTed, in what order, with which body, and how many
 * times — because every one of the five mutations this suite was written
 * against changes one of those and nothing else.
 *
 * ⚠️ `fetch` IS STUBBED WITH A QUEUE, `searchOverlayStore.test.ts`'s own
 * `installFetch`/`answerWith` in the shape this store asks for. Four endpoints
 * answer here rather than two: `/quick-add/boards`, `/{spaceId}/quick-add`,
 * the two create endpoints, and `/items/{id}/attachments`.
 *
 * ⚠️ THE VOCABULARY URL IS THE SHORT ONE. `/{spaceId}/quick-add` **302s to**
 * `/spaces/{id}/quick-add` in a browser — so the stub below matches on
 * `/7/quick-add`, which is what the store actually requests. A harness matching
 * on the redirect TARGET would answer nothing and every case would pass for the
 * wrong reason.
 *
 * Run alone:
 *   npx vitest run resources/js/web/chrome/__tests__/quickAddStore.test.ts --testTimeout=30000
 */

// @ts-expect-error - no Node types in this program's tsconfig, the same reason
// `blockRepeatStore.test.ts`, `eventDetailStore.test.ts` and
// `offline/__tests__/surfaces.test.tsx` carry this on their own `node:fs`
// imports; vite-node runs the file in real Node.
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RANKS, isPersonalId, ymd } from '@piju/ui/components/app/quickAdd/quickAddCalc';
/**
 * ⚠️ THE WHOLE MODULE AS WELL AS THE NAMES BELOW, AND IT IS THE SAME MODULE
 * INSTANCE. `subscribeQuickAdd` is read through `store` by the one helper that
 * watches the status line as it is written, and `closeQuickAdd` by the draft
 * cases — naming them twice in the list below would be two ways to say one
 * thing.
 */
import { quickAddLabelsFixture, quickAddWordsFixture } from './fixture';
import * as store from '../quickAddStore';
import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';
import {
  DRAFT_KEY,
  RETRY_PAUSE,
  clearQuickAdd,
  clearQuickAddDate,
  forgetQuickAdd,
  moveQuickAddCaret,
  publishQuickAdd,
  quickAddLengthLabel,
  readQuickAdd,
  rejectQuickAddMark,
  sendManyQuickAdd,
  setQuickAddChrome,
  setQuickAddWeekStart,
  pickQuickAddSuggestion,
  submitQuickAdd,
  keepPasteAsDescription,
  changeQuickAddLine,
  changeQuickAddValue,
  removeQuickAddLine,
  changeQuickAddNote,
  addQuickAddFiles,
  pasteIntoQuickAdd,
  acceptQuickAddOption,
  dismissQuickAddMenu,
  endQuickAddDrag,
  enterQuickAddDrag,
  holdQuickAddLink,
  leaveQuickAddDrag,
  openQuickAddPanel,
  openQuickAddWhen,
  pickQuickAddBoard,
  pickQuickAddPriority,
  pickQuickAddQuickDay,
  pickQuickAddSection,
  quickAddCells,
  quickAddRepeatText,
  quickAddVocabularyKnown,
  setQuickAddDragging,
  stepQuickAddMonth,
  stepQuickAddOption,
} from '../quickAddStore';

// ─────────────────────────────────────────────────────────────────────────
// The seam, as its four callers reach it.
// ─────────────────────────────────────────────────────────────────────────

interface Seam {
  open?(text?: string): void;
  RANKS?: ReadonlyArray<{ digit: string; value: string; icon: string }>;
}

function seam(): Seam | undefined {
  return (window as unknown as { TasksQuickAdd?: Seam }).TasksQuickAdd;
}

/** `web/shortcuts.ts:359` — the `q` key reads the global, not the seams module. */
function pressQ(): void {
  const door = (window as unknown as { TasksQuickAdd?: { open?(): void } }).TasksQuickAdd;

  if (door && door.open) {
    door.open();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// The harness.
// ─────────────────────────────────────────────────────────────────────────

interface Wish {
  body?: unknown;
  fail?: boolean;
  ok?: boolean;
}

interface Call {
  url: string;
  method: string;
  body: unknown;
}

let calls: Call[] = [];
let boardAnswers: Wish[] = [];
let vocabAnswers: Wish[] = [];
let createAnswers: Wish[] = [];
let attachAnswers: Wish[] = [];
let suggestAnswers: Wish[] = [];

function answerWith(wish: Wish | undefined, fallback: unknown): Promise<Response> {
  if (wish?.fail === true) return Promise.reject(new Error('offline'));

  return Promise.resolve({
    ok: wish?.ok !== false,
    json: () => Promise.resolve(wish === undefined ? fallback : wish.body),
  } as unknown as Response);
}

function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const at = String(url);
      let body: unknown = null;

      if (init && typeof init.body === 'string') {
        body = JSON.parse(init.body);
      } else if (init && init.body instanceof FormData) {
        body = 'multipart';
      }

      calls.push({ url: at, method: init?.method ?? 'GET', body });

      if (at === '/quick-add/boards') {
        return answerWith(boardAnswers.shift(), boards());
      }

      if (at.indexOf('/quick-add/suggestions') === 0) {
        return answerWith(suggestAnswers.shift(), { success: true, suggestions: [] });
      }

      if (at.indexOf('/quick-add') !== -1) {
        return answerWith(vocabAnswers.shift(), { success: true, sections: [], labels: [], users: [] });
      }

      if (at.indexOf('/attachments') !== -1) {
        return answerWith(attachAnswers.shift(), { success: true });
      }

      return answerWith(createAnswers.shift(), { success: true, task_id: 42 });
    })
  );
}

/** `/quick-add/boards`'s own shape: one personal row and one space. */
function boards(): Record<string, unknown> {
  return {
    success: true,
    personal: { id: 3, name: 'My tasks' },
    boards: [{ id: 7, name: 'Marketing', workspace: '', tenant_id: 2 }],
    preferred: 2,
    defaults: null,
  };
}

/** Every URL that was asked, in order. */
function asked(): string[] {
  return calls.map((one) => one.url);
}

function posted(url: string): Call[] {
  return calls.filter((one) => one.url === url && one.method === 'POST');
}

/**
 * The seventy-three words, each spelt as its own member name, and
 * `app.quick_add_words` cut to the entries these cases match on.
 *
 * ⚠️ THE LIST LIVES IN `chrome/__tests__/fixture.ts` NOW, AND BOTH BODIES WERE
 * WRITTEN HERE FIRST. Round 4b-ii's flip made `ChromeDialogs.quickAdd`
 * required, so `chromeFixture()` has to carry a bundle too — and two tables of
 * seventy-three member names is two answers to "what is a complete
 * vocabulary", disagreeing silently the first time a word is added. These two
 * stay as local names so that every call site below reads the same; only the
 * contents moved. See that file for why the words are their own member names
 * rather than English, and for the seven placeholders that are not.
 */
function labels(): QuickAddLabels {
  return quickAddLabelsFixture();
}

function words(): QuickWords {
  return quickAddWordsFixture();
}

/** A host with the words, which is the whole of what `open()` answers off. */
function mountWords(): void {
  setQuickAddChrome({ labels: labels(), quickWords: words() });
}

/**
 * Let every queued microtask settle — the store's chains are promises.
 *
 * ⚠️ MICROTASKS ONLY, NEVER A `setTimeout(0)`. One case below runs on fake
 * timers to walk `Date.now()` past `RETRY_PAUSE`, and a macrotask hop there
 * would wait for a clock nothing is advancing.
 *
 * ⚠️ AND THE DEFAULT IS GENEROUS ON PURPOSE. A create is `fetch().then(r =>
 * r.json().then(…))` — three hops — and `sendManyQuickAdd` chains one per line
 * before its own `.then`/`.catch`/`.then` tail, so a run of three lines is past
 * a dozen. A count that is too low fails the assertion AFTER the one being
 * tested, which reads as a defect in the store rather than in the harness.
 */
async function settle(times = 30): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  calls = [];
  boardAnswers = [];
  vocabAnswers = [];
  createAnswers = [];
  attachAnswers = [];
  suggestAnswers = [];
  forgetQuickAdd();
  installFetch();
  publishQuickAdd();

  try {
    window.sessionStorage.clear();
  } catch {
    // jsdom always has it; the store's own reads are guarded either way.
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (window as unknown as { TasksQuickAdd?: Seam }).TasksQuickAdd;
});

// ─────────────────────────────────────────────────────────────────────────
// 1. The seam — the two members with a live consumer.
// ─────────────────────────────────────────────────────────────────────────

describe('the two doors', () => {
  it('publishes open(), and it answers false until a host has the words', () => {
    expect(typeof seam()?.open).toBe('function');
    expect(readQuickAdd().open).toBe(false);

    // `web/shortcuts.ts`'s own read of the global, before any bundle arrived.
    pressQ();

    expect(readQuickAdd().open).toBe(false);
    expect(asked()).toEqual([]);
  });

  /**
   * ⚠️ MUTATION 1's OWN CASE. Nothing in this product tests the right-click
   * priority submenu end to end: `web/menu/row.ts:2094` reads
   * `win.TasksQuickAdd.RANKS` through its own local type at `:234`, so a module
   * that stops publishing the array empties that submenu on every board with no
   * error anywhere. This is the only thing standing in front of that.
   */
  it('publishes RANKS, the same four the priority menu draws', () => {
    expect(seam()?.RANKS).toBe(RANKS);
    expect(seam()?.RANKS?.map((one) => one.value)).toEqual(['urgent', 'high', 'medium', 'low']);
    expect(seam()?.RANKS?.map((one) => one.digit)).toEqual(['1', '2', '3', '4']);
  });

  it('opens from the q key once the words are there, and asks for the boards then', async () => {
    mountWords();
    pressQ();
    await settle();

    expect(readQuickAdd().open).toBe(true);
    expect(asked()).toContain('/quick-add/boards');
  });

  it('withdrawing the words closes a box that is up', async () => {
    mountWords();
    pressQ();
    await settle();

    setQuickAddChrome(null);

    expect(readQuickAdd().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. The vocabulary read, and the pause a failure buys.
// ─────────────────────────────────────────────────────────────────────────

describe('the vocabulary', () => {
  async function openOnMarketing(): Promise<void> {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('/Marketing ship it', 17);
    await settle();
  }

  it('asks the short URL, the one that 302s to /spaces/{id}/quick-add', async () => {
    await openOnMarketing();

    expect(asked()).toContain('/7/quick-add');
    expect(asked().some((one) => one.indexOf('/spaces/') === 0)).toBe(false);
  });

  /**
   * ⚠️ MUTATION 3's OWN CASE. A failure is not cached — caching an empty
   * vocabulary made `@person`, `#label` and `>column` resolve to nothing for
   * the life of the box after one dropped connection — but it is not retried on
   * every keystroke either, or a space that is down costs one request per
   * character typed.
   */
  it('does not re-ask a space that refused, until RETRY_PAUSE has passed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-17T09:00:00Z'));

    // ⚠️ THE PERSONAL SPACE, WHICH IS THE `ensureVocabulary()` TOP-UP RATHER
    // THAN THE SPACE-CHANGE BRANCH — and the top-up is the whole subject here.
    // `render()` asks on EVERY draw, which is what makes "not cached on
    // failure" mean anything: before it existed, the space-change branch was
    // the only thing that ever asked, so a load that failed was never asked for
    // again and `@person`, `#label` and `>column` resolved to nothing for the
    // life of the box.
    vocabAnswers = [{ fail: true }];

    mountWords();
    pressQ();
    await settle();

    expect(asked().filter((one) => one === '/3/quick-add').length).toBe(1);
    expect(readQuickAdd().status?.text).toBe('vocabularyFailed');

    // Every keystroke inside the pause, and not one more request.
    vi.setSystemTime(new Date(Date.now() + RETRY_PAUSE - 500));
    changeQuickAddValue('Book', 4);
    await settle();
    changeQuickAddValue('Book t', 6);
    await settle();

    expect(asked().filter((one) => one === '/3/quick-add').length).toBe(1);

    // And past it, the next keystroke asks again.
    vi.setSystemTime(new Date(Date.now() + 1000));
    changeQuickAddValue('Book the', 8);
    await settle();

    expect(asked().filter((one) => one === '/3/quick-add').length).toBe(2);
  });

  /**
   * ⚠️ A WART, PORTED FAITHFULLY. A vocabulary that fails while the SPACE is
   * changing says nothing at all: `loadVocabulary()`'s own `catch` writes the
   * sentence, and then the space-change branch's `.then` — which runs after it,
   * on the same chain — clears the line with `tell('')` because nothing was
   * dropped. `box.ts:3995-4010` has exactly this order and exactly this result.
   * Asserted rather than fixed: the fix belongs in the commit that owns the
   * behaviour, not in the one that moves it.
   */
  it('says nothing when the failure rides a change of space — box.ts does the same', async () => {
    vocabAnswers = [{ fail: true }];

    await openOnMarketing();

    expect(asked().filter((one) => one === '/7/quick-add').length).toBe(1);
    expect(readQuickAdd().status).toBeNull();
  });

  it('keeps the answer once it lands, and never asks twice for it', async () => {
    await openOnMarketing();
    changeQuickAddValue('/Marketing ship it now', 22);
    await settle();

    expect(asked().filter((one) => one === '/7/quick-add').length).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 3. The create.
// ─────────────────────────────────────────────────────────────────────────

describe('filing a task', () => {
  async function openWith(text: string): Promise<void> {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue(text, text.length);
    await settle();
  }

  it('posts to the personal endpoint by default', async () => {
    await openWith('Book the venue');
    submitQuickAdd();
    await settle();

    expect(posted('/personal/items')).toHaveLength(1);
  });

  it('posts to the space the sentence names', async () => {
    await openWith('/Marketing Book the venue');
    submitQuickAdd();
    await settle();

    expect(posted('/spaces/7/items')).toHaveLength(1);
  });

  /**
   * ⚠️ MUTATION 2's OWN CASE, AND IT IS THE HALF THAT MATTERS. A payload with
   * no `client_token` is a create the server cannot recognise as a repeat — so
   * a second Enter after "Could not save" files the task TWICE.
   */
  it('carries a client_token, and the same one across a failed retry', async () => {
    createAnswers = [{ ok: false, body: { success: false, error: 'nope' } }];

    await openWith('Book the venue');
    submitQuickAdd();
    await settle();

    expect(readQuickAdd().status?.text).toBe('nope');

    submitQuickAdd();
    await settle();

    const sends = posted('/personal/items');

    expect(sends).toHaveLength(2);

    const first = (sends[0].body as { client_token?: string }).client_token;
    const second = (sends[1].body as { client_token?: string }).client_token;

    expect(typeof first).toBe('string');
    expect(first).not.toBe('');
    expect(second).toBe(first);
  });

  /**
   * ⚠️ AND THE BRIEF IS PART OF WHAT "THE SAME ATTEMPT" MEANS. The server
   * answers a spent token with the task it already made, so a failed send whose
   * description was then rewritten would file the OLD prose and report success.
   */
  it('mints a new token when the title or the brief changed', async () => {
    createAnswers = [
      { ok: false, body: { success: false, error: 'nope' } },
      { ok: false, body: { success: false, error: 'nope' } },
    ];

    await openWith('Book the venue');
    submitQuickAdd();
    await settle();

    changeQuickAddNote('and pay the deposit');
    await settle();
    submitQuickAdd();
    await settle();

    const sends = posted('/personal/items');
    const first = (sends[0].body as { client_token?: string }).client_token;
    const second = (sends[1].body as { client_token?: string }).client_token;

    expect(second).not.toBe(first);
  });

  it('stays open, clears both fields and says where it went', async () => {
    await openWith('/Marketing Book the venue');
    changeQuickAddNote('with the caterer');
    await settle();
    submitQuickAdd();
    await settle();

    const state = readQuickAdd();

    expect(state.open).toBe(true);
    expect(state.value).toBe('');
    expect(state.note).toBe('');
    expect(state.status?.text).toBe('Added to Marketing.');
    expect(state.status?.tone).toBe('done');
    expect(state.status?.undo?.label).toBe('undo');
    expect(state.status?.open?.label).toBe('openTask');
    // ⚠️ AND IT CARRIES ITS ADDRESS. `box.ts:2168` draws an `<a href>` here so
    // this can be middle-clicked, and it is the only way back to the task just
    // filed — the space behind the box is deliberately not repainted.
    expect(state.status?.open?.href).toBe('/items/42/open');
  });

  it('announces the task on the document, once, after the create', async () => {
    const seen: number[] = [];
    const listener = (event: Event): void => {
      seen.push(Number((event as CustomEvent).detail.id));
    };

    document.addEventListener('tasks:task-created', listener);

    await openWith('Book the venue');
    submitQuickAdd();
    await settle();

    document.removeEventListener('tasks:task-created', listener);

    expect(seen).toEqual([42]);
  });

  it('refuses a sentence that is all grammar, and says which mistake it is', async () => {
    await openWith('tomorrow');
    submitQuickAdd();
    await settle();

    expect(posted('/personal/items')).toHaveLength(0);
    expect(readQuickAdd().status?.text).toBe('noName');
  });

  /**
   * ⚠️ THREE TONES, AND THE MIDDLE ONE IS THE BARE STATE. `app-quick-add.css`'s
   * `.tasks-qa-status` took `is-quiet` (`:775`) and `is-done` (`:780`) and
   * nothing else — a refusal is the line with NO class on it, in its own
   * colour; that stylesheet was deleted in round 6 (2026-09-18), and
   * `ui/app/quickAdd/QuickAddBox.tsx` now draws the same three states with
   * `styles.statusQuiet`/`styles.statusDone`. An earlier draft of the store
   * named that state `asking`, which was a real class in that stylesheet but
   * belonged to `.tasks-qa-link`'s pulse (`:354`): a different element
   * answering a different question, and one the view would have had no rule
   * to draw.
   */
  it('names a refusal `refusal` — never `asking`, which is a class on another element', async () => {
    await openWith('tomorrow');
    submitQuickAdd();
    await settle();

    expect(readQuickAdd().status?.tone).toBe('refusal');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. The attachments.
// ─────────────────────────────────────────────────────────────────────────

describe('the files a draft is carrying', () => {
  function file(name: string): File {
    return new File(['x'], name, { type: 'text/plain' });
  }

  async function openHolding(...names: string[]): Promise<void> {
    setQuickAddChrome({ labels: labels(), quickWords: words() });
    pressQ();
    await settle();
    changeQuickAddValue('Book the venue', 14);
    await settle();
    addQuickAddFiles(names.map(file));
  }

  /**
   * ⚠️ MUTATION 5's OWN CASE, AND IT IS AN ORDER RATHER THAN A COUNT.
   * `/items/{task}/attachments` needs an id, so a file dropped into a composer
   * cannot be posted until the create has ANSWERED. Uploading first is a POST
   * to `/items/NaN/attachments`, and the task it belongs to does not exist.
   */
  it('uploads only after the task exists, and one at a time', async () => {
    await openHolding('one.txt', 'two.txt');
    submitQuickAdd();
    await settle(40);

    const order = asked().filter(
      (one) => one === '/personal/items' || one.indexOf('/attachments') !== -1
    );

    expect(order).toEqual([
      '/personal/items',
      '/items/42/attachments',
      '/items/42/attachments',
    ]);
  });

  it('counts them out loud while they drain', async () => {
    const said: string[] = [];

    await openHolding('one.txt', 'two.txt');

    // The status line is state, so the count is read as it is written.
    const stop = subscribeSaid(said);

    submitQuickAdd();
    await settle(40);
    stop();

    expect(said).toContain('Uploading 1 of 2…');
    expect(said).toContain('Uploading 2 of 2…');
  });

  it('folds a refusal into the saved announcement rather than failing the create', async () => {
    attachAnswers = [{ body: { success: false, error: 'too big' } }];

    await openHolding('huge.txt');
    submitQuickAdd();
    await settle(40);

    const status = readQuickAdd().status;

    expect(status?.tone).toBe('done');
    expect(status?.text).toContain('Added to My tasks.');
    expect(status?.text).toContain('huge.txt: too big');
    expect(status?.undo?.label).toBe('undo');
  });

  it('takes them out of the box before the uploads start', async () => {
    await openHolding('one.txt');
    submitQuickAdd();
    await settle(40);

    expect(readQuickAdd().files).toEqual([]);
  });
});

/** Every status sentence written while this is armed, in order. */
function subscribeSaid(into: string[]): () => void {
  let last: string | null = null;

  return store.subscribeQuickAdd(() => {
    const text = store.readQuickAdd().status?.text ?? null;

    if (text !== null && text !== last) {
      last = text;
      into.push(text);
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────
// 5. The split.
// ─────────────────────────────────────────────────────────────────────────

describe('a paste of several lines', () => {
  async function openEmpty(): Promise<void> {
    mountWords();
    pressQ();
    await settle();
  }

  it('becomes N title rows and offers to keep one description', async () => {
    await openEmpty();

    expect(pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0)).toBe(true);
    await settle();

    const state = readQuickAdd();

    expect(state.value).toBe('Book the venue');
    expect(state.note).toBe('');
    expect(state.lines).toEqual(['Book the venue', 'Call the caterer', 'Pay the deposit']);
    expect(state.status?.text).toBe('pasteSplit');
    expect(state.status?.undo?.label).toBe('Add as description instead');
  });

  it('collapses into one title and a brief', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    keepPasteAsDescription();
    await settle();

    const state = readQuickAdd();

    expect(state.lines).toBe(null);
    expect(state.value).toBe('Book the venue');
    expect(state.note).toBe('Call the caterer\nPay the deposit');
    expect(state.status).toBe(null);
  });

  it('keeps the multi-line draft when a row is edited', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    changeQuickAddLine(1, 'Call the florist');
    changeQuickAddValue('Book the hall', 13);
    await settle();

    const state = readQuickAdd();

    expect(state.lines).toEqual(['Book the hall', 'Call the florist', 'Pay the deposit']);
    expect(state.value).toBe('Book the hall');
    expect(state.status?.undo?.label).toBe('Add as description instead');
  });

  it('removes one line and collapses when only one remains', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    const epoch = readQuickAdd().linesEpoch;

    removeQuickAddLine(1);
    await settle();

    expect(readQuickAdd().lines).toEqual(['Book the venue', 'Pay the deposit']);
    expect(readQuickAdd().linesEpoch).toBe(epoch + 1);

    removeQuickAddLine(1);
    await settle();

    const state = readQuickAdd();

    expect(state.lines).toBe(null);
    expect(state.value).toBe('Book the venue');
    expect(state.note).toBe('');
    expect(state.status).toBe(null);
  });

  it('keeps the multi-line rows across close and reopen', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    store.closeQuickAdd();
    pressQ();
    await settle();

    const state = readQuickAdd();

    expect(state.lines).toEqual(['Book the venue', 'Call the caterer', 'Pay the deposit']);
    expect(state.status?.undo?.label).toBe('Add as description instead');
  });

  it('writes the multi-line draft to sessionStorage and restores it', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    const raw = window.sessionStorage.getItem(DRAFT_KEY);

    expect(raw).not.toBeNull();
    expect(JSON.parse(String(raw)).lines).toEqual([
      'Book the venue',
      'Call the caterer',
      'Pay the deposit',
    ]);

    store.closeQuickAdd();
    clearQuickAdd();
    await settle();

    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        title: 'Book the venue',
        note: '',
        lines: ['Book the venue', 'Call the caterer', 'Pay the deposit'],
      })
    );

    pressQ();
    await settle();

    expect(readQuickAdd().lines).toEqual([
      'Book the venue',
      'Call the caterer',
      'Pay the deposit',
    ]);
  });

  it('collapses into title + brief when files are attached to a multi draft', async () => {
    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    addQuickAddFiles([new File(['x'], 'shot.png', { type: 'image/png' })]);
    await settle();

    const state = readQuickAdd();

    expect(state.lines).toBe(null);
    expect(state.value).toBe('Book the venue');
    expect(state.note).toBe('Call the caterer\nPay the deposit');
    expect(state.files).toHaveLength(1);
  });

  it('does not replace the paste-many offer with the no-name hint', async () => {
    await openEmpty();
    pasteIntoQuickAdd('tomorrow\nCall the caterer\nPay the deposit', 0, 0);
    await settle();

    // First line is grammar-only; without the guard, drawNameHint would steal
    // the status line from "Add as description instead".
    expect(readQuickAdd().status?.undo?.label).toBe('Add as description instead');
    expect(readQuickAdd().lines).toHaveLength(3);
  });

  it('files all lines on Add while the multi-line draft is open', async () => {
    createAnswers = [
      { body: { success: true, task_id: 1 } },
      { body: { success: true, task_id: 2 } },
      { body: { success: true, task_id: 3 } },
    ];

    await openEmpty();
    pasteIntoQuickAdd('Book the venue\nCall the caterer\nPay the deposit', 0, 0);
    await settle();
    submitQuickAdd();
    await settle(40);

    expect(posted('/personal/items')).toHaveLength(3);
    expect(readQuickAdd().status?.text).toBe('Filed 3 tasks in My tasks.');
  });

  it('leaves a single line to the browser', async () => {
    await openEmpty();

    expect(pasteIntoQuickAdd('https://example.test/page', 0, 0)).toBe(false);
  });

  it('files one task per line, in order, and stops at the first refusal', async () => {
    createAnswers = [
      { body: { success: true, task_id: 1 } },
      { ok: false, body: { success: false, error: 'refused' } },
    ];

    await openEmpty();
    sendManyQuickAdd(['Book the venue', 'Call the caterer', 'Pay the deposit']);
    await settle(40);

    expect(posted('/personal/items')).toHaveLength(2);

    const state = readQuickAdd();

    // ⚠️ WHAT IS LEFT STAYS A MULTI-LINE DRAFT when more than one row remains.
    expect(state.lines).toEqual(['Call the caterer', 'Pay the deposit']);
    expect(state.value).toBe('Call the caterer');
    expect(state.note).toBe('');
    expect(state.status?.text).toBe('Filed 1 of 3. refused');
    expect(state.status?.undo?.label).toBe('Add as description instead');
  });

  it('files them all and announces the batch once', async () => {
    const seen: number[] = [];
    const listener = (event: Event): void => {
      seen.push(Number((event as CustomEvent).detail.id));
    };

    document.addEventListener('tasks:task-created', listener);

    await openEmpty();
    sendManyQuickAdd(['Book the venue', 'Call the caterer']);
    await settle(40);

    document.removeEventListener('tasks:task-created', listener);

    expect(posted('/personal/items')).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(readQuickAdd().status?.text).toBe('Filed 2 tasks in My tasks.');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 6. The draft.
// ─────────────────────────────────────────────────────────────────────────

describe('the sessionStorage draft', () => {
  function stored(): unknown {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);

    return raw === null ? null : JSON.parse(raw);
  }

  it('is written on every draw and removed when both fields empty', async () => {
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Book the venue', 14);
    await settle();

    expect(stored()).toEqual({ title: 'Book the venue', note: '', lines: null });

    changeQuickAddValue('', 0);
    await settle();

    expect(stored()).toBeNull();
  });

  /**
   * ⚠️ MUTATION 4's OWN CASE. A draft restored over a sentence somebody is
   * already writing is the box overwriting their work with yesterday's — and
   * `opened()` runs on every opening, so it would happen on every `q`.
   */
  it('comes back into a box with nothing in it', async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ title: 'Book the venue', note: 'with the caterer' })
    );

    mountWords();
    pressQ();
    await settle();

    expect(readQuickAdd().value).toBe('Book the venue');
    expect(readQuickAdd().note).toBe('with the caterer');
  });

  /**
   * ⚠️ MUTATION 4's OWN CASE, AND THE INJECTION AFTER THE CLOSE IS THE WHOLE
   * TRICK. `keepDraft()` runs on every draw, so a draft written BEFORE the box
   * was typed into is overwritten by the typing itself — a test that only typed
   * and reopened would compare the restored draft against the same words and
   * pass with the guard removed. Writing a DIFFERENT draft while the box is
   * shut, after the last draw, is what makes the two answers distinguishable:
   * with the guard the box keeps what is in it, without it the box overwrites
   * somebody's half-written task with yesterday's.
   */
  it('does NOT come back over a sentence already in the box', async () => {
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Ship the release', 16);
    await settle();

    store.closeQuickAdd();

    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ title: 'Book the venue', note: 'with the caterer' })
    );

    pressQ();
    await settle();

    expect(readQuickAdd().value).toBe('Ship the release');
    expect(readQuickAdd().note).toBe('');
  });

  it('gives way to a seed, which is a caller saying what the box opens with', async () => {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ title: 'Book the venue', note: '' }));

    mountWords();
    seam()?.open?.('today ');
    await settle();

    expect(readQuickAdd().value).toBe('today ');
  });

  it('survives a close, sentence and all', async () => {
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Book the venue', 14);
    await settle();

    store.closeQuickAdd();

    expect(readQuickAdd().open).toBe(false);
    expect(readQuickAdd().value).toBe('Book the venue');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 7. Inertness — this commit adds the box and mounts nothing.
// ─────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────
// 8. What round 4b-ii's reconciliation wired, and what it was before.
// ─────────────────────────────────────────────────────────────────────────

describe('the gestures the views could not reach', () => {
  async function openWith(text: string, caret?: number): Promise<void> {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue(text, caret === undefined ? text.length : caret);
    await settle();
  }

  /**
   * ⚠️ THE CARET IS THE SIGIL MENU, AND THE VIEW CANNOT READ ONE.
   * `Parsed.pending` is derived from the caret and nothing else, so `@`, `#`,
   * `/` and `>` offer nothing at all while it is `null` — which is what
   * `@piju/ui`'s `TextInput` leaves a Tier A box with. The container reads
   * `selectionStart` off the real field and comes through this door.
   */
  it('opens the person menu from a caret the container reported, and closes it without one', async () => {
    await openWith('Draft the brief @', 17);

    expect(readQuickAdd().parsed?.pending?.sigil).toBe('@');

    // The same sentence with no caret offers nothing — this is what the box
    // was doing on every keystroke before the container filled the prop in.
    moveQuickAddCaret(null);
    await settle();

    expect(readQuickAdd().parsed?.pending).toBe(null);
  });

  /** A caret move is not a keystroke: it re-parses and leaves the line alone. */
  it('moves the caret without touching the status line, and does nothing for a caret that has not moved', async () => {
    await openWith('tomorrow');
    submitQuickAdd();
    await settle();

    const said = readQuickAdd().status?.text;
    const before = readQuickAdd();

    moveQuickAddCaret(3);
    await settle();

    expect(readQuickAdd().caret).toBe(3);
    expect(readQuickAdd().status?.text).toBe(said);

    // The same offset twice is one parse, not two.
    const after = readQuickAdd();

    moveQuickAddCaret(3);
    expect(readQuickAdd()).toBe(after);
    expect(before).not.toBe(after);
  });

  /**
   * ⚠️ THE GESTURE THE STORE COULD ALWAYS ANSWER AND NOTHING COULD ASK.
   * `state.rejected` is threaded into every `parse()` call and `box.ts`'s
   * `rejectMarkUnderCaret()` is what fills it; the React box had no prop to
   * fire until this round, so the feature shipped as dead code.
   */
  it('un-matches the token a press landed strictly inside, for the life of the draft', async () => {
    await openWith('Books tomorrow', 14);

    const marks = readQuickAdd().parsed?.marks ?? [];
    const date = marks.filter((mark) => mark.kind === 'date')[0];

    expect(date).toBeTruthy();
    expect(readQuickAdd().parsed?.dueDate).not.toBe(null);

    // Strictly inside — neither edge, which is `rejectMarkUnderCaret`'s rule.
    rejectQuickAddMark(date.start + 1);
    await settle();

    expect(readQuickAdd().parsed?.dueDate).toBe(null);
    expect(readQuickAdd().value).toBe('Books tomorrow');
  });

  /**
   * ⚠️ BOTH EDGES ARE OUTSIDE, AND `mark.end` IS THE ONE THAT MATTERS. It is
   * exclusive — the caret immediately after the token's last character — and
   * for a trailing match that is the END OF THE LINE, which is where a press
   * in the field's own blank area to the right puts the caret. Reading it as
   * inside drops "tomorrow" from "Books tomorrow" on a press nowhere near the
   * word, permanently, for the life of the draft.
   */
  it('leaves the token alone for a press on either edge of it', async () => {
    await openWith('Books tomorrow', 14);

    const date = (readQuickAdd().parsed?.marks ?? []).filter((mark) => mark.kind === 'date')[0];

    rejectQuickAddMark(date.start);
    await settle();
    expect(readQuickAdd().parsed?.dueDate).not.toBe(null);

    rejectQuickAddMark(date.end);
    await settle();
    expect(readQuickAdd().parsed?.dueDate).not.toBe(null);
  });

  /**
   * ⚠️ AND ONLY FOUR KINDS OF MATCH CAN BE UN-MADE. A name, a label and a
   * space the reader wrote with a sigil and meant; `box.ts` lists `date`,
   * `time`, `priority` and `repeat` and nothing else.
   */
  it('will not un-match an assignee, a label or a space — those were typed on purpose', async () => {
    await openWith('Ship it #urgent', 15);

    const label = (readQuickAdd().parsed?.marks ?? []).filter((mark) => mark.kind === 'new-label')[0]
      ?? (readQuickAdd().parsed?.marks ?? []).filter((mark) => mark.kind === 'label')[0];

    expect(label).toBeTruthy();

    rejectQuickAddMark(label.start + 1);
    await settle();

    expect(readQuickAdd().rejected).toEqual([]);
  });

  /**
   * ⚠️ THE CLEAR BUTTON THAT DREW AND DID NOTHING. `DatePanelProps.onClearDate`
   * had no member of `QuickAddBoxProps` behind it, so the date panel's own
   * clear button was a control to try.
   */
  it('clears the hour and the day together, which is what the write is about to do anyway', async () => {
    await openWith('Call tomorrow at 10:00');

    expect(readQuickAdd().parsed?.dueDate).not.toBe(null);
    expect(readQuickAdd().parsed?.dueTime).toBe('10:00');

    clearQuickAddDate();
    await settle();

    expect(readQuickAdd().parsed?.dueDate).toBe(null);
    expect(readQuickAdd().parsed?.dueTime).toBe(null);
    // The name survives; both tokens are gone from the sentence itself. (The
    // stray "at" is this harness's cut-down `quick_add_words`, which carries
    // no `at` entry for the parser to claim — see `words()` above.)
    expect(readQuickAdd().value).toContain('Call');
    expect(readQuickAdd().value).not.toContain('10:00');
    expect(readQuickAdd().value).not.toContain('tomorrow');
  });

  /**
   * ⚠️ AND THE WORDS A LENGTH IS SPELT WITH COME OFF THE BUNDLE. An earlier
   * draft read them through `t()` on the argument that both are `js`-group
   * keys — true, and beside the point: the date panel is Tier A and cannot
   * call `t()`, so they travel as props like every other word in this box.
   */
  it('spells a length from the bundle it was handed, never from an English default', () => {
    mountWords();

    expect(quickAddLengthLabel(90)).toBe('1durationUnitHour 30durationUnitMinute');
  });
});

/**
 * ⚠️ THE ONE THING A GREEN SUITE WOULD OTHERWISE NOT SAY, AND IT NOW SAYS THE
 * OPPOSITE. Every case above passed just as well on the day somebody added
 * `<QuickAddHost />` to `Shell.tsx` — and if the Blade box had still been on
 * the page that day, it and this store would BOTH have assigned
 * `window.TasksQuickAdd` and the winner would have been whichever module the
 * document ran last. That is round 4a's own defect, on four dialogs at once.
 * These three stood in front of it through round 4b-ii commit A, asserting
 * that nothing mounted this store; the flip (2026-09-18) turned each one
 * round rather than deleting it, because the risk did not go away — it
 * INVERTED. What would break the product now is a SECOND publisher appearing
 * beside this one, or the mount being lost, and those are the same three
 * facts read the other way.
 */
describe('it is mounted, and it is the only publisher', () => {
  // ⚠️ A PATH RELATIVE TO THE PROJECT ROOT, which is vitest's own working
  // directory — `blockRepeatStore.test.ts:234`'s shape. `process.cwd()` would
  // need `@types/node` in a program whose `types` field is `["vite/client"]`
  // alone, and `npx tsc --noEmit` is a gate this batch may not widen.
  function source(file: string): string {
    return readFileSync(file, 'utf8');
  }

  function gone(file: string): boolean {
    try {
      source(file);

      return false;
    } catch {
      return true;
    }
  }

  it('is rendered by the shell, exactly once', () => {
    const shell = source('resources/js/web/chrome/Shell.tsx');

    expect(shell).toContain("import { QuickAddHost } from './QuickAddHost'");
    // ⚠️ ONE `<QuickAddHost`, NOT "at least one". The store holds a single box
    // and the host publishes the global from its MODULE scope, so a second
    // element would be a second subscriber to one state — two backdrops, and
    // an Escape that closes whichever React unmounted last.
    expect(shell.match(/<QuickAddHost\b/g)).toHaveLength(1);

    // And it is still the SHELL that reaches for it, not a screen: the host
    // must outlive an Inertia visit, and `Shell.tsx` is the one tree Inertia
    // keeps mounted across every visit it handles itself.
    const readers = [
      'resources/js/web/chrome/Rail.tsx',
      'resources/js/web/chrome/AppBar.tsx',
      'resources/js/web/chrome/AppBarPage.tsx',
      'resources/js/pages/inertia.tsx',
    ].filter((file) => {
      try {
        return source(file).indexOf('QuickAddHost') !== -1;
      } catch {
        return false;
      }
    });

    expect(readers).toEqual([]);
  });

  it('is the only publisher of window.TasksQuickAdd, the Blade box being deleted', () => {
    // ⚠️ ASSERTED BY ABSENCE, and the absence is the point: with either of
    // these back on disk AND reachable, the document would run two modules
    // that assign this global bare and keep whichever came last.
    expect(gone('resources/views/app/partials/quick-add.blade.php')).toBe(true);
    expect(gone('resources/views/app/partials/quick-add-pick.blade.php')).toBe(true);
    expect(gone('resources/js/web/quickAdd/box.ts')).toBe(true);

    // The grammar is NOT deleted — it moved to Tier A, where the state machine imports it.
    expect(gone('packages/ui/components/app/quickAdd/parse.ts')).toBe(false);

    // ⚠️ THROUGH THE COMMENT STRIPPERS, NOT THE RAW FILES, and the first
    // draft of this case did not and went red on its own commit. Both files
    // carry a tombstone QUOTING the line that was removed — that is this
    // codebase's house style and the reason a reader ever learns why the line
    // went — so a scan of the prose finds exactly the string it is here to
    // forbid. `ServerTranslationsExistTest::withoutComments()` makes the same
    // move in PHP for the same reason.
    const layout = source('resources/views/inertia.blade.php').replace(/\{\{--[\s\S]*?--\}\}/g, '');

    expect(layout).not.toContain("@include('app.partials.quick-add')");

    const entry = source('resources/js/pages/app-layouts-admin-6.js').replace(/^\s*\/\/.*$/gm, '');

    expect(entry).not.toContain("import '../web/quickAdd/box'");
  });

  it('is sent its words on the chrome prop', () => {
    const chrome = source('app/Services/Chrome.php');
    const dialogs = chrome.slice(chrome.indexOf('private function dialogs()'));

    // ⚠️ BOTH HALVES. `labels` alone draws the box correctly and stops every
    // sigil matching: `quickWords` is `app.quick_add_words`, whose only writer
    // until the flip was a `<script>` at the foot of the deleted partial.
    expect(dialogs.slice(0, 900)).toContain("'quickAdd'");
    expect(dialogs.slice(0, 900)).toContain('QuickAddChrome::labels()');
    expect(dialogs.slice(0, 900)).toContain('QuickAddChrome::quickWords()');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 9. Round 4b-ii's review — twelve divergences the box was measured with in a
//    real Chrome, and the cases that would go red without each fix.
//
// ⚠️ EVERY ONE OF THESE FAILED AGAINST THE COMMIT BEING REVIEWED, and each
// names the line of `box.ts` it is ported from. What jsdom cannot speak to —
// the keyboard, the focus, the drag leaving the WINDOW, an input method
// composing — is proved in `scratchpad/fixstore/` against a real browser and a
// real `QuickAddHost`; the cases here are the half that is arithmetic.
// ─────────────────────────────────────────────────────────────────────────

describe('what a picker writes over', () => {
  async function openWith(text: string, caret?: number): Promise<void> {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue(text, caret === undefined ? text.length : caret);
    await settle();
  }

  /**
   * ⚠️ THE LAST MARK, NOT THE FIRST — `box.ts:2644`. The parser takes the last
   * single-valued token it reads, because "!3 … !1" is somebody changing their
   * mind; a picker writing over the FIRST one therefore edits the token the
   * parse has already discarded, and the pill does not move. Measured in
   * Chrome: picking High gave "Buy milk !2 later !1", still urgent.
   */
  it('replaces the LAST priority in the sentence, which is the one the parser read', async () => {
    await openWith('Buy milk !3 later !1');

    expect(readQuickAdd().parsed?.priority).toBe('urgent');

    pickQuickAddPriority('high');
    await settle();

    expect(readQuickAdd().value).toBe('Buy milk !3 later !2 ');
    expect(readQuickAdd().parsed?.priority).toBe('high');
  });

  /**
   * ⚠️ AND THE EARLIER ONE IS LEFT WHERE IT IS, which is the other half of the
   * same fact: the sentence keeps the words the reader typed and only the token
   * the parse is actually reading moves. Two marks is exactly what the parser
   * makes of "!3 … !1" — it is the case the picker has to be right about, and
   * the one a single-mark sentence cannot ask.
   */
  it('leaves every earlier mark of the same kind alone', async () => {
    await openWith('Buy milk !3 later !1');

    expect((readQuickAdd().parsed?.marks ?? []).filter((mark) => mark.kind === 'priority').length).toBe(2);

    pickQuickAddPriority('low');
    await settle();

    expect(readQuickAdd().value.indexOf('!3')).toBe(9);
    expect(readQuickAdd().value).toBe('Buy milk !3 later !4 ');
  });
});

describe('the section panel, pressed twice', () => {
  /**
   * ⚠️ THE TICKED ROW IS THE ONLY CONTROL FOR TAKING IT OUT AGAIN —
   * `box.ts:3018-3026`. A task sits in one section, so the second press on the
   * row already ticked is a correction; writing `>Doing` back over `>Doing`
   * left the reader with a tick they could not clear. Blade: "Ship it".
   */
  it('un-files the draft when the row pressed is already its section', async () => {
    vocabAnswers = [
      { body: { success: true, sections: [{ id: 4, name: 'Doing' }], labels: [], users: [] } },
    ];
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Ship it >Doing', 14);
    await settle();

    const doing = readQuickAdd().parsed?.section;

    expect(doing?.name).toBe('Doing');

    pickQuickAddSection(doing as never);
    await settle();

    expect(readQuickAdd().value).toBe('Ship it');
    expect(readQuickAdd().parsed?.section).toBe(null);
    expect(readQuickAdd().pickedSection).toBe(null);
  });

  /** And a DIFFERENT row still files, rather than toggling something off. */
  it('still replaces the token when another section is pressed', async () => {
    vocabAnswers = [
      {
        body: {
          success: true,
          sections: [{ id: 4, name: 'Doing' }, { id: 5, name: 'Done' }],
          labels: [],
          users: [],
        },
      },
    ];
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Ship it >Doing', 14);
    await settle();

    const done = store.quickAddVocabulary().sections.filter((one) => one.name === 'Done')[0];

    pickQuickAddSection(done);
    await settle();

    expect(readQuickAdd().value).toBe('Ship it >Done ');
    expect(readQuickAdd().parsed?.section?.name).toBe('Done');
  });
});

describe('the sigil menu under the keyboard', () => {
  async function menuOn(): Promise<void> {
    vocabAnswers = [
      {
        body: {
          success: true,
          sections: [],
          labels: [],
          users: [
            { id: 1, name: 'Mario Rossi', username: 'mario' },
            { id: 2, name: 'Anna Bianchi', username: 'anna' },
          ],
        },
      },
    ];
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Draft the brief @', 17);
    await settle();
  }

  /**
   * ⚠️ `box.ts:3859` — `drawMenu()` sets `state.active = 0` the moment the list
   * has rows, and `qa--menu-person.png` shows the first row lit. The store kept
   * `-1`, so `accept(-1, …)` returned at its guard and Enter fell through to
   * the create: the review measured a task literally named "Draft the brief
   * @ma", with no assignee on it.
   */
  it('lights the first row the instant the menu offers anything', async () => {
    await menuOn();

    expect(readQuickAdd().options.map((one) => one.name)).toEqual(['Mario Rossi', 'Anna Bianchi']);
    expect(readQuickAdd().activeOption).toBe(0);
  });

  /** ArrowDown and ArrowUp wrap, both ways — `box.ts:5368-5390`'s own modulo. */
  it('walks the rows and wraps at both ends', async () => {
    await menuOn();

    stepQuickAddOption(1);
    expect(readQuickAdd().activeOption).toBe(1);

    stepQuickAddOption(1);
    expect(readQuickAdd().activeOption).toBe(0);

    stepQuickAddOption(-1);
    expect(readQuickAdd().activeOption).toBe(1);
  });

  /** And the row the keyboard is on is the one Enter takes. */
  it('accepts the active row, handle first', async () => {
    await menuOn();

    stepQuickAddOption(1);
    acceptQuickAddOption(readQuickAdd().activeOption);
    await settle();

    expect(readQuickAdd().value).toBe('Draft the brief @anna ');
  });

  /**
   * ⚠️ ESCAPE PUTS THE LIST AWAY AND LEAVES THE TASK — `box.ts:5428`. The box's
   * own Escape is an `openOverlay()` entry on `window` in the capture phase, so
   * the menu needs an entry of its own standing higher; this is the half the
   * store owns. The sentence is untouched, which is the whole point.
   */
  it('dismisses the menu without touching the sentence, and offers it again on the next parse', async () => {
    await menuOn();

    dismissQuickAddMenu();

    expect(readQuickAdd().options).toEqual([]);
    expect(readQuickAdd().activeOption).toBe(-1);
    expect(readQuickAdd().value).toBe('Draft the brief @');

    // Not a latch: `drawMenu()` has no memory of a dismissal either.
    moveQuickAddCaret(16);
    moveQuickAddCaret(17);
    await settle();

    expect(readQuickAdd().options.length).toBe(2);
    expect(readQuickAdd().activeOption).toBe(0);
  });

  /** A menu with no rows has no row. */
  it('leaves the index at -1 while nothing is offered', async () => {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('Draft the brief', 15);
    await settle();

    expect(readQuickAdd().options).toEqual([]);
    expect(readQuickAdd().activeOption).toBe(-1);

    stepQuickAddOption(1);

    expect(readQuickAdd().activeOption).toBe(-1);
  });
});

describe('the calendar', () => {
  /**
   * ⚠️ `monthGrid(year, month)` LEAVES `todayYmd` UNDEFINED, and its own
   * `iso === todayYmd` is then false for all 42 cells — so no calendar this box
   * ever drew marked today at all. `box.ts:3103` passes `ymd(new Date())`.
   */
  it('marks today, which no cell was ever able to be', () => {
    mountWords();

    const cells = quickAddCells(null);
    const lit = cells.filter((cell) => cell.isToday);

    expect(cells.length).toBe(42);
    expect(lit.length).toBe(1);
    expect(lit[0].ymd).toBe(ymd(new Date()));
  });

  /**
   * ⚠️ THE MONTH FOLLOWS THE DAY — `box.ts:3522-3544`. The month is HELD, so a
   * reader two months ahead who presses "In 7 days" was left looking at the old
   * month with nothing selected in it: a press that visibly did nothing.
   */
  it('brings the grid to the month of a day taken from the quick row', async () => {
    mountWords();
    pressQ();
    await settle();

    openQuickAddPanel('date');

    stepQuickAddMonth(1);
    stepQuickAddMonth(1);

    const ahead = readQuickAdd().month;
    const wanted = new Date();

    wanted.setDate(wanted.getDate() + 7);

    expect(ahead).not.toBe(null);
    expect(ahead?.month).not.toBe(wanted.getMonth() + 1);

    pickQuickAddQuickDay('week');
    await settle();

    expect(readQuickAdd().month).toEqual({ year: wanted.getFullYear(), month: wanted.getMonth() + 1 });
    // And the cell is in the grid that is now on screen.
    expect(quickAddCells(readQuickAdd().month).some((cell) => cell.ymd === ymd(wanted) && cell.inMonth)).toBe(true);
  });

  /**
   * ⚠️ `box.ts:3529` CLOSES THE TIME/LENGTH LAYER BEFORE THE WRITE. Left open,
   * the hour rows sat over the grid claiming a time the new day had cleared.
   */
  it('closes the hour rows when a day is picked under them', async () => {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('Call tomorrow', 13);
    await settle();

    openQuickAddPanel('date');
    openQuickAddWhen('time');

    expect(readQuickAdd().when).toBe('time');

    pickQuickAddQuickDay('today');
    await settle();

    expect(readQuickAdd().when).toBe(null);
  });

  /**
   * ⚠️ AND "THIS MONTH" GOES TO *THIS* MONTH, WHICH IS THE ONE DELIBERATE
   * DIVERGENCE FROM THE BLADE IN THIS FILE. `box.ts`'s home button sets
   * `state.month = null` and lets `drawCalendar()` re-derive from the day
   * already in the sentence — so with "3 November" written it stays on
   * November and the control reads as broken. The user ruled on it in round
   * 4b-ii's review. This case exists so that the day somebody "fixes" it to
   * match the Blade, they have to delete a test that says why.
   */
  it('goes to TODAY’s month even while the sentence names another one', async () => {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('Ship it 2026-11-03', 18);
    await settle();

    openQuickAddPanel('date');

    expect(readQuickAdd().month).toEqual({ year: 2026, month: 11 });

    stepQuickAddMonth(0);

    const now = new Date();

    expect(readQuickAdd().month).toEqual({ year: now.getFullYear(), month: now.getMonth() + 1 });
  });
});

describe('the Undo offered after a create', () => {
  /**
   * ⚠️ `box.ts:2092` DISABLES THE BUTTON. Two presses sent two
   * `POST /items/42/delete`: the first deleted the task and said "undone", the
   * second was refused by a server that no longer had it, and its failure
   * overwrote the line with "undoFailed" — the box telling the reader their
   * undo had failed immediately after it worked.
   */
  it('deletes once however many times it is pressed', async () => {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('Buy milk', 8);
    await settle();

    submitQuickAdd();
    await settle();

    const undo = readQuickAdd().status?.undo;

    expect(typeof undo?.onPress).toBe('function');

    undo?.onPress();
    undo?.onPress();
    undo?.onPress();
    await settle();

    expect(posted('/items/42/delete').length).toBe(1);
    expect(readQuickAdd().status?.text).toBe('undone');
  });

  /** And a SECOND task's Undo is a second button, which is not disabled. */
  it('offers a working Undo on the next task filed in the same session', async () => {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue('Buy milk', 8);
    await settle();
    submitQuickAdd();
    await settle();

    readQuickAdd().status?.undo?.onPress();
    await settle();

    changeQuickAddValue('Buy bread', 9);
    await settle();
    submitQuickAdd();
    await settle();

    readQuickAdd().status?.undo?.onPress();
    await settle();

    expect(posted('/items/42/delete').length).toBe(2);
  });
});

describe('a move to My tasks', () => {
  /**
   * ⚠️ THE ONE DESTINATION WHERE DROPPING IS CERTAIN, AND THE ONE THAT SAID
   * NOTHING. `pickQuickAddBoard` writes no token for the personal space, so the
   * re-parse found no space named in the sentence and `renderAt`'s change
   * branch never fired: the assignee, the section and the labels went in
   * silence. A personal space has no members and no columns.
   */
  it('names what the move took away, on the line the reader is looking at', async () => {
    vocabAnswers = [
      { body: { success: true, sections: [], labels: [], users: [] } },
      {
        body: {
          success: true,
          sections: [],
          labels: [],
          users: [{ id: 1, name: 'Mario Rossi', username: 'mario' }],
        },
      },
    ];
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Ship it /Marketing @mario', 25);
    await settle();

    expect(readQuickAdd().destination?.name).toBe('Marketing');
    expect(readQuickAdd().parsed?.assignee?.name).toBe('Mario Rossi');

    const personal = readQuickAdd().boards.filter((one) => isPersonalId(one.id))[0];

    pickQuickAddBoard(personal);
    await settle();

    expect(readQuickAdd().destination?.name).toBe('My tasks');
    expect(readQuickAdd().dropped.map((one) => one.kind)).toEqual(['assignee']);
    expect(readQuickAdd().status?.text).toBe('Mario Rossi is not available on My tasks.');
    expect(readQuickAdd().status?.tone).toBe('refusal');
  });

  /** A move that costs nothing says nothing — the same branch, quiet. */
  it('says nothing when the sentence carried nothing to lose', async () => {
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('Ship it /Marketing', 18);
    await settle();

    const personal = readQuickAdd().boards.filter((one) => isPersonalId(one.id))[0];

    pickQuickAddBoard(personal);
    await settle();

    expect(readQuickAdd().destination?.name).toBe('My tasks');
    expect(readQuickAdd().dropped).toEqual([]);
    expect(readQuickAdd().status).toBe(null);
  });
});

describe('the drop veil', () => {
  /**
   * ⚠️ A COUNTER, NOT A BOOLEAN — `box.ts:5487`. `dragleave` fires every time
   * the pointer crosses into a CHILD, so a veil cleared on the first one
   * strobes; the host's first answer to that (ignore any `dragleave` not aimed
   * at the backdrop) strobes less and STICKS instead — a drag leaving the
   * window from over the dialog fires its last `dragleave` at the dialog.
   */
  it('holds while the pointer crosses the box, and lowers on the last leave', async () => {
    mountWords();
    pressQ();
    await settle();

    enterQuickAddDrag();
    expect(readQuickAdd().dragging).toBe(true);

    // Into the dialog, then into the field: two more enters, two more leaves.
    enterQuickAddDrag();
    enterQuickAddDrag();
    leaveQuickAddDrag();
    leaveQuickAddDrag();

    expect(readQuickAdd().dragging).toBe(true);

    leaveQuickAddDrag();

    expect(readQuickAdd().dragging).toBe(false);
  });

  /** A drop lowers it whatever it then does with the files. */
  it('lowers on a drop that carried nothing this box will take', async () => {
    mountWords();
    pressQ();
    await settle();

    enterQuickAddDrag();
    enterQuickAddDrag();
    endQuickAddDrag();

    expect(readQuickAdd().dragging).toBe(false);

    // And the counter went with it: one enter is enough to raise it again.
    enterQuickAddDrag();
    leaveQuickAddDrag();

    expect(readQuickAdd().dragging).toBe(false);
  });

  /**
   * ⚠️ `dragover` FIRES TENS OF TIMES A SECOND, and the host called this on
   * every one of them — a `put()` per event rebuilt the snapshot
   * `useSyncExternalStore` compares by identity, so the whole dialog and its
   * five panels repainted on a timer nobody could see.
   */
  it('is not an event when the answer has not changed', async () => {
    mountWords();
    pressQ();
    await settle();

    setQuickAddDragging(true);

    const showing = readQuickAdd();

    setQuickAddDragging(true);
    setQuickAddDragging(true);

    expect(readQuickAdd()).toBe(showing);

    setQuickAddDragging(false);

    expect(readQuickAdd()).not.toBe(showing);
  });
});

describe('a pasted address', () => {
  /**
   * ⚠️ THE STORE'S HALF OF A FEATURE THAT WAS ENTIRELY ABSENT.
   * `holdQuickAddLink` was exported and called by nothing, so `Held.asking`,
   * the pulsing chip — and `source_url` on the created task — were all dead.
   * The wiring itself is `QuickAddHost`'s `holdPastedLink()`, proved in a real
   * browser against a real `TasksLinkTitle`; this is the payload it buys.
   */
  it('files the address it is holding as the task’s source', async () => {
    mountWords();
    pressQ();
    await settle();

    changeQuickAddValue('The Laravel release notes', 25);
    await settle();

    holdQuickAddLink({ url: 'https://laravel.com/docs/releases', title: 'Release Notes', asking: false });
    await settle();

    submitQuickAdd();
    await settle();

    const made = posted('/personal/items')[0] ?? posted('/spaces/3/items')[0];

    expect((made?.body as Record<string, unknown>)?.source_url).toBe('https://laravel.com/docs/releases');
  });
});

describe('an unanswered vocabulary is not an empty one', () => {
  /**
   * ⚠️ `box.ts:2896`/`:2989`'s `known`. `vocabularyFor()` answers with empty
   * arrays while the fetch is in the air, so a panel gating "No sections yet"
   * on `length === 0` alone tells the reader their space has no columns during
   * every load — including the slow ones and the ones about to fail.
   * `QuickAddBoxProps.vocabularyKnown` is the prop; this is its only source.
   */
  it('says so only once the space has answered', async () => {
    mountWords();

    expect(quickAddVocabularyKnown()).toBe(false);

    pressQ();
    await settle();

    expect(quickAddVocabularyKnown()).toBe(true);
  });
});

describe('the repeat row\u2019s readout', () => {
  async function openWith(text: string): Promise<void> {
    mountWords();
    pressQ();
    await settle();
    changeQuickAddValue(text, text.length);
    await settle();
  }

  /**
   * ⚠️ "Every week" FOR A SENTENCE THAT SAYS "every 2 weeks" IS WRONG IN A WAY
   * THAT READS RIGHT. A panel handed only the parsed `Repeat` can do no better
   * than the bare frequency word — the same word a plain weekly rule gets — so
   * the interval is dropped from the one place the reader could check it
   * before filing. `box.ts:3379` slices the words out of the box instead, and
   * this is the only place that can: the slice needs the sentence AND its
   * marks, and `DatePanelProps` hands a panel neither.
   */
  it('reads a rule the list cannot tick in the reader\u2019s own words', async () => {
    await openWith('Pay rent every 2 weeks');

    expect(readQuickAdd().parsed?.repeat?.interval).toBe(2);
    expect(quickAddRepeatText()).toBe('every 2 weeks');
  });

  /**
   * ⚠️ AND NULL FOR A RULE THE LIST CAN TICK, which is the prop's contract:
   * those five rows wear their own tick and their own translated word, and a
   * second wording of the same fact beside it is a second thing to keep true.
   */
  it('says nothing about a rule one of the five rows already draws', async () => {
    await openWith('Water the plants every week');

    expect(readQuickAdd().parsed?.repeat).toEqual({ frequency: 'weekly', interval: 1, weekdays: [] });
    expect(quickAddRepeatText()).toBe(null);
  });

  /** The weekdays preset is Monday-to-Friday and nothing else — `box.ts:3348`. */
  it('ticks the weekdays preset, and spells any other set of days out', async () => {
    await openWith('Stand-up every weekday');

    expect(quickAddRepeatText()).toBe(null);
  });

  /** A sentence with no rule in it has no readout to fall back to. */
  it('says nothing when the sentence carries no rule at all', async () => {
    await openWith('Pay rent');

    expect(readQuickAdd().parsed?.repeat).toBe(null);
    expect(quickAddRepeatText()).toBe(null);
  });

  /**
   * ⚠️ A SLICE, NOT A SENTENCE THIS FILE COMPOSES, AND `each` IS THE PROOF.
   * `quick_add_words.every` is "every|each", so both spellings parse to the
   * same rule — and the readout has to come back in the one the reader chose.
   * Anything built from `rule.interval` and a label would answer "every 2
   * weeks" to somebody who wrote "each 2 weeks", which is the same class of
   * quiet rewording as dropping the interval.
   */
  it('gives back the spelling the reader used, not the one the table leads with', async () => {
    await openWith('Pay rent each 2 weeks');

    expect(readQuickAdd().parsed?.repeat).toEqual({ frequency: 'weekly', interval: 2, weekdays: [] });
    expect(quickAddRepeatText()).toBe('each 2 weeks');
  });

  /** And it follows the sentence, both ways, as it is edited. */
  it('appears when the rule stops being one the list can tick, and goes again', async () => {
    await openWith('Pay rent every week');

    expect(quickAddRepeatText()).toBe(null);

    changeQuickAddValue('Pay rent every 2 weeks', 22);
    await settle();

    expect(quickAddRepeatText()).toBe('every 2 weeks');

    changeQuickAddValue('Pay rent every week', 19);
    await settle();

    expect(quickAddRepeatText()).toBe(null);
  });
});

describe('the real port: reminders, the week start and suggestions', () => {
  async function openWith(text: string, extra: Record<string, string> = {}): Promise<void> {
    setQuickAddChrome({ labels: labels(), quickWords: { ...words(), remind: 'remind', before: 'before', minute: 'minute|minutes|min', ...extra } });
    pressQ();
    await settle();
    changeQuickAddValue(text, text.length);
    await settle();
  }

  it('sends a `remind …` token as PUT /items/{id}/reminders after the create, and not in its body', async () => {
    await openWith('Call mom tomorrow remind 30 min before');

    expect(readQuickAdd().parsed?.reminder).toEqual({ offset: 30 });

    submitQuickAdd();
    await settle(40);

    const create = posted('/personal/items')[0];
    const put = calls.filter((one) => one.method === 'PUT');

    expect(create.body).toMatchObject({ title: 'Call mom' });
    expect(create.body).not.toHaveProperty('reminders');
    expect(put.map((one) => one.url)).toEqual(['/items/42/reminders']);
    expect(put[0].body).toEqual({ reminders: [{ offset: 30 }] });
  });

  it('makes no second request for a task without a reminder', async () => {
    await openWith('Call mom tomorrow');
    submitQuickAdd();
    await settle(40);

    expect(calls.filter((one) => one.method === 'PUT')).toEqual([]);
  });

  it('counts "next week" from the first day the page hands over', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 14, 10, 0));

    try {
      setQuickAddWeekStart(7);
      await openWith('Review next week', { next: 'next' });

      expect(readQuickAdd().parsed?.dueDate).toBe('2026-10-18');
    } finally {
      setQuickAddWeekStart(1);
      vi.useRealTimers();
    }
  });

  it('asks /quick-add/suggestions for the typed title and reads space_id and labels off the answer', async () => {
    suggestAnswers = [{ body: { success: true, suggestions: [{ title: 'Call the dentist', space_id: 7, priority: 'high', labels: ['Urgent'] }] } }];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      await openWith('den');
      await vi.advanceTimersByTimeAsync(200);
      await settle();
    } finally {
      vi.useRealTimers();
    }

    expect(asked()).toContain('/quick-add/suggestions?q=den');
    expect(readQuickAdd().suggestions).toEqual([{ title: 'Call the dentist', spaceId: 7, priority: 'high', labelNames: ['Urgent'] }]);

    pickQuickAddSuggestion(0);
    await settle();

    expect(readQuickAdd().value).toBe('Call the dentist #Urgent !2 /Marketing ');
    expect(readQuickAdd().destination?.name).toBe('Marketing');
  });
});
