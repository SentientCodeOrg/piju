/**
 * `searchOverlayStore` — the state, the two fetches, the debounce and the
 * sequence guards.
 *
 * ⚠️ THE SMOKE HALF CAME FIRST, AND THE REST OF IT IS THE DELETED SUITE'S.
 * Round 4b-i deleted `resources/js/web/__tests__/searchModal.test.ts` (57
 * cases) along with the driver it tested, and left this file asserting only
 * the published seam and its truthful answer. The questions below are that
 * suite's, re-asked of the store rather than of a DOM: the narrowing is SENT
 * and never applied here (#17), the counts go when the question does (#23),
 * a failed facets fetch is retried rather than cached (#33), two pills share
 * one flight (#34), a late answer is dropped (#54), a run of keystrokes asks
 * once and a pill asks at once (#55), and the narrowing outlives a close
 * while the picker does not (#56).
 *
 * ⚠️ AND FOUR THE OLD SUITE NEVER ASKED AT ALL, three of them here: a late
 * FAILURE is dropped exactly as a late success is, the rows on screen are
 * never cleared eagerly while a new question is in flight, and the picker's
 * own field is deliberately NOT debounced the way the term is. All three are
 * stated in this module's own docblock and none of them had a test.
 *
 * ⚠️ AND IT ASSERTS THE REAL MODULE'S REAL GLOBAL. `window.TasksSearchModal`
 * is published at import time, from module scope, which is exactly the thing
 * `web/shortcuts.ts` and `web/chrome/searchModal.ts` depend on — so the
 * import below IS the subject of the first test.
 *
 * ⚠️ `fetch` IS STUBBED WITH A QUEUE, `searchModal.test.ts`'s own
 * `installFetch`/`answerWith` in the shape this store asks for: the store
 * still calls `/search/results?…` and `/search/facets`, so the harness that
 * answered the vanilla answers this. What retires with the driver is the
 * Blade-templating `render()` pass, `installUIkit` and the hand-rolled
 * `mount()` — there is no markup here and no third party to fake.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  closeSearchOverlay,
  closeSearchPicker,
  forgetSearchOverlay,
  loadSearchFacets,
  markSearchResultDone,
  openSearchOverlay,
  pickSearchFacet,
  readSearchOverlay,
  searchQuery,
  setSearchOverlayAvailable,
  setSearchPickTerm,
  setSearchTerm,
  toggleSearchKind,
  toggleSearchPicker,
  TYPING_PAUSE,
} from '../searchOverlayStore';

import '../searchOverlayStore';

interface Windowish {
  TasksSearchModal?: { open(): boolean };
  TasksSearchResults?: { setDone(id: number | string, done: boolean): void };
}

function host(): Windowish {
  return window as unknown as Windowish;
}

// ─────────────────────────────────────────────────────────────────────────
// The harness: what the two endpoints answer, queued.
// ─────────────────────────────────────────────────────────────────────────

/** One queued answer. `fail` rejects instead, which is the offline case. */
interface Wish {
  body?: unknown;
  fail?: boolean;
}

let asked: string[] = [];
let resultAnswers: Wish[] = [];
let facetAnswers: Wish[] = [];

function answerWith(wish: Wish | undefined, fallback: unknown): Promise<Response> {
  if (wish?.fail === true) return Promise.reject(new Error('offline'));

  return Promise.resolve({
    json: () => Promise.resolve(wish === undefined ? fallback : wish.body),
  } as unknown as Response);
}

function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      asked.push(String(url));

      if (String(url).indexOf('/search/facets') === 0) {
        return answerWith(facetAnswers.shift(), { people: [], spaces: [] });
      }

      return answerWith(resultAnswers.shift(), { results: [], counts: null });
    })
  );
}

/** Everything `/search/results` was asked, in order. */
function queries(): string[] {
  return asked.filter((one) => one.indexOf('/search/results') === 0);
}

/** How many times `/search/facets` has been asked. */
function facetCalls(): number {
  return asked.filter((one) => one === '/search/facets').length;
}

/** A task row as `SearchController::results()` builds one — the wire's spelling. */
function task(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'task',
    id: 7,
    title: 'Book the venue',
    space: 'Marketing',
    workspace: null,
    done: false,
    url: '/items/7/open',
    can_edit: true,
    task_type: 'task',
    ...over,
  };
}

function file(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'file',
    id: 4,
    title: 'receipt.pdf',
    space: 'Marketing',
    workspace: null,
    done: false,
    url: '/attachments/4',
    ...over,
  };
}

/** Type a term and let the pause elapse — `searchModal.test.ts`'s own `type()`. */
async function type(term: string): Promise<void> {
  setSearchTerm(term);
  await vi.advanceTimersByTimeAsync(TYPING_PAUSE + 50);
}

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  resultAnswers = [];
  facetAnswers = [];
  installFetch();
  forgetSearchOverlay();
});

afterEach(() => {
  forgetSearchOverlay();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('window.TasksSearchModal', () => {
  it('is published by importing the module, with the one key its three callers read', () => {
    expect(host().TasksSearchModal).toBeTypeOf('object');
    expect(Object.keys(host().TasksSearchModal as object)).toEqual(['open']);
  });

  it('answers false while no mounted host has words to draw the box with', () => {
    // The old driver answered `false` by not publishing the object at all — a
    // document with no modal markup on it. This answers it on the return
    // value, which is what every caller reads. See `publishSearchOverlay()`.
    expect(host().TasksSearchModal?.open()).toBe(false);
    expect(readSearchOverlay().open).toBe(false);
  });

  it('answers true, and opens, once a host is mounted with labels', () => {
    setSearchOverlayAvailable(true);

    expect(host().TasksSearchModal?.open()).toBe(true);
    expect(readSearchOverlay().open).toBe(true);
  });

  it('is the same function the module exports, not a copy', () => {
    setSearchOverlayAvailable(true);

    expect(host().TasksSearchModal?.open).toBe(openSearchOverlay);
  });
});

describe('the narrowing, and what it sends', () => {
  it('sends no kinds at all when all three are on', () => {
    setSearchTerm('venue');

    expect(searchQuery()).toBe('q=venue');
  });

  it('sends the kinds it is narrowed to, in the server’s own order', () => {
    setSearchTerm('venue');
    toggleSearchKind('note');

    expect(searchQuery()).toBe('q=venue&kinds=task%2Cfile');
  });

  it('rebuilds the list in the server’s order rather than appending to it', () => {
    setSearchTerm('venue');
    toggleSearchKind('task');
    toggleSearchKind('task');

    expect(readSearchOverlay().kinds).toEqual(['task', 'note', 'file']);
  });

  it('ignores a press that would turn the last kind off', () => {
    toggleSearchKind('note');
    toggleSearchKind('file');
    toggleSearchKind('task');

    expect(readSearchOverlay().kinds).toEqual(['task']);
  });
});

describe('the narrowing outlives a close', () => {
  it('keeps the pills and the term, and puts the picker away', () => {
    setSearchOverlayAvailable(true);
    openSearchOverlay();
    setSearchTerm('venue');
    toggleSearchKind('note');

    closeSearchOverlay();

    const state = readSearchOverlay();

    expect(state.open).toBe(false);
    expect(state.picking).toBeNull();
    expect(state.term).toBe('venue');
    expect(state.kinds).toEqual(['task', 'file']);
  });

  /**
   * #56, the state half. The smoke test above covers the term and the kind
   * pills; what the old suite actually asked was about the PICK pills — a
   * reader who chose a person, closed the box and reopened it must find the
   * pill still filled and still labelled, because that is the setting they
   * made and the pill in the head is the whole of where they can see it.
   *
   * ⚠️ AND THE PICKER IS THE ONE THING THAT DOES NOT SURVIVE — a box that
   * reopened onto a list of colleagues is not a search box.
   */
  it('keeps a chosen person and a chosen space, with the picker closed under them', async () => {
    setSearchOverlayAvailable(true);
    openSearchOverlay();
    await type('venue');

    toggleSearchPicker('assignee');
    await vi.advanceTimersByTimeAsync(0);
    pickSearchFacet('me');
    await vi.advanceTimersByTimeAsync(0);

    toggleSearchPicker('space');
    await vi.advanceTimersByTimeAsync(0);
    pickSearchFacet('13');
    await vi.advanceTimersByTimeAsync(0);

    // And the two are what the query carries — `SpaceFilters`' own words.
    expect(searchQuery()).toBe('q=venue&assignee=me&space=13');

    toggleSearchPicker('assignee');
    await vi.advanceTimersByTimeAsync(0);
    expect(readSearchOverlay().picking).toBe('assignee');

    closeSearchOverlay();

    const state = readSearchOverlay();

    expect(state.open).toBe(false);
    expect(state.picking).toBeNull();
    expect(state.pickTerm).toBe('');
    expect(state.assignee).toBe('me');
    expect(state.space).toBe('13');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// What is sent, and what is done with what comes back.
// ─────────────────────────────────────────────────────────────────────────

describe('the narrowing is sent, never applied to the list that came back', () => {
  /**
   * #17. `SearchController::results()` takes a hundred rows PER KIND and
   * concatenates them tasks-first, so a browser-side filter for "files" would
   * be filtering a list whose files were dropped at the cap — a receipt on a
   * busy board would read as "no such file". Every pill is a parameter, and
   * there is no second code path that could disagree.
   */
  it('asks for one kind and keeps both rows the server answered with', async () => {
    toggleSearchKind('task');
    toggleSearchKind('note');
    resultAnswers.push({ body: { results: [task(), file()], counts: null } });

    await type('venue');

    expect(queries()[queries().length - 1]).toBe('/search/results?q=venue&kinds=file');
    expect(readSearchOverlay().results.map((row) => row.kind)).toEqual(['task', 'file']);
  });
});

describe('the counts go when the question does', () => {
  /**
   * #23. An empty box and a failed fetch both leave the previous term's
   * numbers sitting on the pills otherwise — the box stating a result for
   * something it has stopped asking.
   */
  it('clears them on an empty term, and on a failure', async () => {
    resultAnswers.push({ body: { results: [task()], counts: { task: 3, note: 0, file: 0 } } });

    await type('venue');

    expect(readSearchOverlay().counts).toEqual({ task: 3, note: 0, file: 0 });
    expect(readSearchOverlay().state).toBe('results');

    await type('');

    expect(readSearchOverlay().counts).toBeNull();
    expect(readSearchOverlay().results).toEqual([]);
    expect(readSearchOverlay().state).toBe('idle');
    expect(readSearchOverlay().answeredTerm).toBe('');

    // And a failure — `search()`'s own catch, not `loadSearchFacets()`'s.
    resultAnswers.push({ body: { results: [task()], counts: { task: 3, note: 0, file: 0 } } });
    await type('venue');
    expect(readSearchOverlay().counts).toEqual({ task: 3, note: 0, file: 0 });

    resultAnswers.push({ fail: true });
    await type('venues');

    expect(readSearchOverlay().counts).toBeNull();
    expect(readSearchOverlay().results).toEqual([]);
    expect(readSearchOverlay().state).toBe('idle');
  });

  /** An answer that carried no counts at all clears them too, rather than keeping the last. */
  it('clears them for an answer that carried none', async () => {
    resultAnswers.push({ body: { results: [task()], counts: { task: 3, note: 0, file: 0 } } });
    await type('venue');

    resultAnswers.push({ body: { results: [task()], counts: null } });
    await type('venues');

    expect(readSearchOverlay().counts).toBeNull();
  });
});

describe('a question the reader has moved on from', () => {
  /**
   * #54. The reader types faster than the network answers, so without the
   * sequence number the list flickers back to a previous term. The old suite
   * could see the counter in the source; it could never watch one overtake
   * the other.
   */
  it('drops a late ANSWER that arrives after a newer one', async () => {
    let releaseFirst: (() => void) | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(String(url));

        if (String(url).indexOf('q=one') !== -1) {
          return new Promise<Response>((resolve) => {
            releaseFirst = () =>
              resolve({
                json: () => Promise.resolve({ results: [task({ title: 'STALE' })], counts: null }),
              } as unknown as Response);
          });
        }

        return Promise.resolve({
          json: () => Promise.resolve({ results: [task({ title: 'FRESH' })], counts: null }),
        } as unknown as Response);
      })
    );

    await type('one');
    await type('two');

    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['FRESH']);

    // The first question answers now, long after the reader moved on.
    (releaseFirst as unknown as () => void)();
    await vi.advanceTimersByTimeAsync(0);

    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['FRESH']);
    expect(readSearchOverlay().answeredTerm).toBe('two');
  });

  /**
   * ⚠️ AND THE SAME GUARD ON THE WAY DOWN — the gap the old suite left. Only
   * the late SUCCESS was ever proven dropped; `search()`'s `.catch()` checks
   * the same counter, and nothing watched it. A slow, failing request for an
   * abandoned term would otherwise blank a list that has already answered
   * correctly, which is the worst of the two: the reader sees the box empty
   * itself a second after it found what they were looking for.
   */
  it('drops a late FAILURE that arrives after a newer answer', async () => {
    let failFirst: (() => void) | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(String(url));

        if (String(url).indexOf('q=one') !== -1) {
          return new Promise<Response>((_resolve, reject) => {
            failFirst = () => reject(new Error('offline'));
          });
        }

        return Promise.resolve({
          json: () => Promise.resolve({ results: [task({ title: 'FRESH' })], counts: { task: 1 } }),
        } as unknown as Response);
      })
    );

    await type('one');
    await type('two');

    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['FRESH']);

    (failFirst as unknown as () => void)();
    await vi.advanceTimersByTimeAsync(0);

    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['FRESH']);
    expect(readSearchOverlay().state).toBe('results');
    expect(readSearchOverlay().counts).toEqual({ task: 1 });
  });

  /**
   * ⚠️ AND THE ROWS ARE NEVER CLEARED EAGERLY — the second gap. The
   * replacement happens inside the answer, not at the keystroke, so between a
   * letter and its debounced answer the previous term's rows stay where they
   * are rather than flashing blank. `searchModal.ts` had exactly this shape
   * and no test of it.
   */
  it('leaves the rows on screen while the next question is still in flight', async () => {
    resultAnswers.push({ body: { results: [task({ title: 'FIRST' })], counts: { task: 1 } } });
    await type('one');

    let release: (() => void) | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(String(url));

        return new Promise<Response>((resolve) => {
          release = () =>
            resolve({
              json: () => Promise.resolve({ results: [task({ title: 'SECOND' })], counts: { task: 1 } }),
            } as unknown as Response);
        });
      })
    );

    await type('onetwo');

    // The question is out and unanswered — and the last answer is still on screen.
    expect(queries()[queries().length - 1]).toBe('/search/results?q=onetwo');
    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['FIRST']);
    expect(readSearchOverlay().state).toBe('results');
    expect(readSearchOverlay().counts).toEqual({ task: 1 });

    (release as unknown as () => void)();
    await vi.advanceTimersByTimeAsync(0);

    expect(readSearchOverlay().results.map((row) => row.title)).toEqual(['SECOND']);
  });
});

describe('a run of keystrokes asks once, and a pill asks at once', () => {
  /**
   * #55. A pill is one deliberate press rather than a keystroke in a run of
   * them, and waiting `TYPING_PAUSE` to act on it is the control feeling
   * broken.
   */
  it('waits the typing pause for the term, and does not wait for a pill', async () => {
    setSearchTerm('v');
    await vi.advanceTimersByTimeAsync(100);
    setSearchTerm('ve');
    await vi.advanceTimersByTimeAsync(100);
    setSearchTerm('ven');

    expect(queries()).toEqual([]);

    await vi.advanceTimersByTimeAsync(TYPING_PAUSE);

    expect(queries()).toEqual(['/search/results?q=ven']);

    // The pill does not wait — synchronously, with no timer advanced at all.
    toggleSearchKind('note');

    expect(queries()).toEqual([
      '/search/results?q=ven',
      '/search/results?q=ven&kinds=task%2Cfile',
    ]);
  });

  /** And a pill cancels the keystroke still waiting its turn, rather than racing it. */
  it('a pill pressed mid-run asks once, not twice', async () => {
    setSearchTerm('ven');
    await vi.advanceTimersByTimeAsync(100);

    toggleSearchKind('note');
    await vi.advanceTimersByTimeAsync(TYPING_PAUSE + 50);

    expect(queries()).toEqual(['/search/results?q=ven&kinds=task%2Cfile']);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The pickers.
// ─────────────────────────────────────────────────────────────────────────

describe('what the pickers offer', () => {
  /**
   * #34. Two pills pressed in quick succession are two calls to
   * `loadSearchFacets()` before the first answers, and a second request would
   * be a second query for a list that does not change.
   */
  it('shares one flight between two presses, and a later one asks nothing', async () => {
    facetAnswers.push({ body: { people: [{ id: 5, name: 'Ada' }], spaces: [] } });

    toggleSearchPicker('assignee');
    toggleSearchPicker('space');
    await vi.advanceTimersByTimeAsync(0);

    expect(facetCalls()).toBe(1);
    expect(readSearchOverlay().people.map((one) => one.name)).toEqual(['Ada']);

    closeSearchPicker();
    toggleSearchPicker('assignee');
    await vi.advanceTimersByTimeAsync(0);

    expect(facetCalls()).toBe(1);
  });

  /**
   * #30 and #31, the state halves. `picking` is one value, so the second pill
   * REPLACES the first rather than leaving two pickers announced as open —
   * which has to happen here rather than being left to a caller — and a second
   * press on the one already open is the way back out, the same gesture that
   * opened it.
   *
   * ⚠️ AND THE FILTER TEXT GOES WITH IT. Letters typed to narrow a list of
   * people must not still be narrowing a list of boards; the field itself is
   * remounted for the same reason (see `SearchOverlay.tsx`'s `key={facet}`).
   */
  it('holds one picker at a time, and a second press on the open pill is the way out', async () => {
    toggleSearchPicker('assignee');
    setSearchPickTerm('ada');
    await vi.advanceTimersByTimeAsync(0);

    expect(readSearchOverlay().picking).toBe('assignee');

    toggleSearchPicker('space');

    expect(readSearchOverlay().picking).toBe('space');
    expect(readSearchOverlay().pickTerm).toBe('');

    toggleSearchPicker('space');

    expect(readSearchOverlay().picking).toBeNull();
  });

  /**
   * #33. Storing the empty result disabled both pickers for the life of the
   * page — `facets !== null` short-circuits every later call — and this
   * product is offline-capable, so a failure is a normal moment rather than a
   * broken instance.
   */
  it('retries a failed fetch on the next press rather than caching the failure', async () => {
    facetAnswers.push({ fail: true });

    toggleSearchPicker('space');
    await vi.advanceTimersByTimeAsync(0);

    expect(facetCalls()).toBe(1);
    expect(readSearchOverlay().spaces).toEqual([]);

    // The next open asks again, and this time it answers.
    facetAnswers.push({ body: { people: [], spaces: [{ id: 2, name: 'Sales', workspace: null }] } });

    closeSearchPicker();
    toggleSearchPicker('space');
    await vi.advanceTimersByTimeAsync(0);

    expect(facetCalls()).toBe(2);
    expect(readSearchOverlay().spaces.map((one) => one.name)).toEqual(['Sales']);
  });

  /** And a failure resolves for its caller rather than rejecting into nothing. */
  it('answers a failed fetch with two empty lists', async () => {
    facetAnswers.push({ fail: true });

    await expect(loadSearchFacets()).resolves.toEqual({ people: [], spaces: [] });
  });

  /**
   * ⚠️ THE PICKER'S OWN FIELD IS NOT DEBOUNCED, UNLIKE THE TERM — the fourth
   * gap, and it is deliberate on both sides: the term asks the server and
   * this narrows a list already in the browser, so there is nothing to wait
   * for. The old suite exercised it incidentally and never said so, which is
   * exactly the kind of asymmetry a later edit closes by "making the two
   * consistent".
   */
  it('narrows the picker with no pause at all, while the term still waits for one', () => {
    setSearchPickTerm('glo');

    expect(readSearchOverlay().pickTerm).toBe('glo');

    setSearchTerm('glo');

    expect(readSearchOverlay().term).toBe('glo');
    expect(queries()).toEqual([]);
  });
});

describe('window.TasksSearchResults', () => {
  it('is published beside the opener, and is the door web/menu/row.ts calls', () => {
    expect(host().TasksSearchResults?.setDone).toBe(markSearchResultDone);
  });

  it('is a no-op for a row that is not on the list', () => {
    expect(() => host().TasksSearchResults?.setDone(7, true)).not.toThrow();
    expect(readSearchOverlay().results).toEqual([]);
  });
});
