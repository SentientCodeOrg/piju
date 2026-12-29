/**
 * The quick-search overlay — the store: everything
 * `resources/js/web/searchModal.ts` held in the closure `wire()` opened, in a
 * module `SearchOverlayHost.tsx` renders from and `window.TasksSearchModal`
 * opens. `promptStore.ts` and `blockRepeatStore.ts` are this file's template
 * for the module shape; this docblock states only where search's own shape
 * differs from both.
 *
 * ⚠️ THE STATE IS MODULE SCOPE, AND THAT IS WHAT MAKES THE NARROWING OUTLIVE A
 * CLOSE. `searchModal.ts` kept its `narrowing` in a closure that lived as long
 * as the document, because the markup did too — a UIkit modal is hidden, never
 * unmounted. `SearchOverlayHost.tsx` renders nothing at all while the overlay
 * is shut, so state held in the host would be thrown away every time the ✕ was
 * pressed: a reader who narrowed to one board, closed the box and reopened it
 * would find their board gone with no press of their own to explain it. The
 * term, the pills, the last answer and the facets cache all live here for that
 * reason, and only `picking` is deliberately cleared on the way out (a box
 * that reopened onto a list of colleagues is not a search box).
 *
 * ⚠️ ONE QUERY IN FLIGHT, AND A LATE ANSWER TO AN OLD QUESTION IS DROPPED. The
 * reader types faster than the network answers, so without `asked` the list
 * flickers back to a previous term. The `catch` checks the same counter: a
 * slow FAILURE for a term the reader has moved on from must not blank a list
 * that has already answered correctly.
 *
 * ⚠️ AND THE ROWS ON SCREEN ARE NEVER CLEARED EAGERLY. The replacement happens
 * inside the answer, not at the keystroke — so between a letter and its
 * debounced answer the previous term's rows stay where they are rather than
 * flashing blank. `searchModal.ts` had exactly this shape and no test of it.
 *
 * ⚠️ A RUN OF KEYSTROKES ASKS ONCE; A PILL ASKS AT ONCE. A pill is one
 * deliberate press rather than a keystroke in a run of them, and waiting
 * `TYPING_PAUSE` to act on it is the control feeling broken.
 *
 * ⚠️ THE NARROWING IS SENT, NEVER APPLIED TO THE LIST THAT CAME BACK.
 * Filtering in the browser would be filtering a capped list, which reads as
 * "no such file" over a board whose files were all past the hundredth task.
 * `kinds` is omitted when it is all three, which is not a saving: it is what
 * keeps a link the reader copies out of the address bar meaning what an
 * unnarrowed search means, and the server reads an absent parameter the same
 * way.
 *
 * ⚠️ `window.TasksSearchModal` IS PUBLISHED AT MODULE SCOPE, UNCONDITIONALLY,
 * AND `open()` IS WHAT TELLS THE TRUTH — see `publishSearchOverlay()` at the
 * foot of this file for the full account of what that changes.
 */

import type {
  SearchAnswerState,
  SearchFacet,
  SearchFacetRow,
  SearchResultRow,
} from '@piju/ui/components/app/search/searchSpec';

/** `searchModal.ts`'s own `TYPING_PAUSE`, unchanged. */
export const TYPING_PAUSE = 200;

/**
 * ⚠️ THE SERVER'S ORDER, AND A LIST RATHER THAN A SET. The answer arrives
 * tasks, notes, files — see `SearchController`'s own note on `KINDS` — and a
 * `Set` iterated in insertion order would put files above tasks for a reader
 * who turned tasks off and on again.
 */
const ALL_KINDS: readonly string[] = ['task', 'note', 'file'];

// ─────────────────────────────────────────────────────────────────────────
// What the two endpoints answer with.
// ─────────────────────────────────────────────────────────────────────────

/**
 * One row of `/search/results` AS THE WIRE SPELLS IT.
 *
 * ⚠️ `can_edit` AND `task_type` ARE THE WIRE'S NAMES AND STOP HERE.
 * `searchSpec.ts`'s `SearchResultRow` is the Tier A shape, camelCase, and
 * `rowOf()` below is the one place the two meet.
 */
interface WireResult {
  kind?: unknown;
  id?: unknown;
  title?: unknown;
  space?: unknown;
  workspace?: unknown;
  done?: unknown;
  url?: unknown;
  can_edit?: unknown;
  task_type?: unknown;
}

/** The envelope `/search/results` wraps them in. */
interface Answer {
  results?: WireResult[];
  counts?: Record<string, number> | null;
  truncated?: boolean;
  limit?: number;
}

/** What the pickers offer, as `/search/facets` answers it. */
interface Facets {
  people: SearchFacetRow[];
  spaces: SearchFacetRow[];
}

// ─────────────────────────────────────────────────────────────────────────
// The state.
// ─────────────────────────────────────────────────────────────────────────

export interface SearchOverlayState {
  /** Whether the box is on screen. */
  open: boolean;
  /** What is in the field. */
  term: string;
  /** What the answer on screen is ABOUT — see `SearchOverlayProps.answeredTerm`. */
  answeredTerm: string;
  kinds: readonly string[];
  assignee: string | null;
  space: string | null;
  picking: SearchFacet | null;
  pickTerm: string;
  state: SearchAnswerState;
  results: readonly SearchResultRow[];
  counts: Record<string, number> | null;
  limit: number | null;
  people: readonly SearchFacetRow[];
  spaces: readonly SearchFacetRow[];
}

/** The row as it opens: three kinds on, neither pick pill holding anything. */
const EMPTY: SearchOverlayState = {
  open: false,
  term: '',
  answeredTerm: '',
  kinds: ALL_KINDS,
  assignee: null,
  space: null,
  picking: null,
  pickTerm: '',
  state: 'idle',
  results: [],
  counts: null,
  limit: null,
  people: [],
  spaces: [],
};

let state: SearchOverlayState = EMPTY;
const listeners = new Set<() => void>();

/**
 * Whether a mounted host has words to draw the box with —
 * `blockRepeatStore.ts`'s `publishBlockRepeatAsk()` in a different shape, and
 * the whole of what `open()` answers off.
 */
let available = false;

/** The query whose answer is still wanted, and the debounce in flight. */
let asked = 0;
let pending = 0;

/** What the pickers offer, fetched once. Null until it has been. */
let facets: Facets | null = null;
let fetchingFacets: Promise<Facets> | null = null;

function notify(): void {
  listeners.forEach((listener) => listener());
}

function put(next: Partial<SearchOverlayState>): void {
  state = { ...state, ...next };
  notify();
}

/** For `SearchOverlayHost`'s `useSyncExternalStore`. */
export function subscribeSearchOverlay(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function readSearchOverlay(): SearchOverlayState {
  return state;
}

// ─────────────────────────────────────────────────────────────────────────
// The query.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The current narrowing, as the parameters both endpoints and the advanced
 * page read — `searchModal.ts`'s own `query()`.
 *
 * ⚠️ IT IS BUILT, NOT EDITED. An earlier version assembled the query and then
 * cut `kinds` back out of the string with a regular expression that needed a
 * leading `&` — one reordering away from silently sending a parameter it had
 * promised not to.
 */
export function searchQuery(): string {
  const parts = [`q=${encodeURIComponent(state.term.trim())}`];

  if (state.kinds.length !== ALL_KINDS.length) {
    parts.push(`kinds=${encodeURIComponent(state.kinds.join(','))}`);
  }

  if (state.assignee !== null) {
    parts.push(`assignee=${encodeURIComponent(state.assignee)}`);
  }

  if (state.space !== null) {
    parts.push(`space=${encodeURIComponent(state.space)}`);
  }

  return parts.join('&');
}

// ─────────────────────────────────────────────────────────────────────────
// Asking.
// ─────────────────────────────────────────────────────────────────────────

function rowOf(wire: WireResult): SearchResultRow {
  return {
    kind: String(wire.kind ?? ''),
    id: Number(wire.id ?? 0),
    title: String(wire.title ?? ''),
    space: String(wire.space ?? ''),
    workspace: typeof wire.workspace === 'string' ? wire.workspace : null,
    done: wire.done === true,
    url: String(wire.url ?? ''),
    canEdit: wire.can_edit === true,
    taskType: typeof wire.task_type === 'string' ? wire.task_type : undefined,
  };
}

/**
 * Ask with whatever is in the box now.
 *
 * ⚠️ AN EMPTY TERM IS NOT "EVERYTHING". The endpoint refuses it, and this says
 * so rather than showing an empty list that looks like a result.
 */
function search(): void {
  const term = state.term.trim();

  if (term === '') {
    put({ state: 'idle', results: [], counts: null, limit: null, answeredTerm: '' });

    return;
  }

  const mine = ++asked;

  fetch(`/search/results?${searchQuery()}`, { headers: { Accept: 'application/json' } })
    .then((response) => response.json() as Promise<Answer | null>)
    .then((parsed) => {
      // A late answer to a question the reader has already moved on from.
      if (mine !== asked) return;

      const results = (parsed?.results ?? []).map(rowOf);
      // ⚠️ CLEARED WHEN THERE ARE NONE TO WRITE. An empty box and a failed
      // fetch both leave the previous term's numbers on the pills otherwise,
      // which is the box stating a result for a question it is no longer
      // answering.
      const counts = parsed?.counts ?? null;
      const capped = results.length > 0 && parsed?.truncated === true;

      put({
        answeredTerm: term,
        results,
        counts,
        limit: typeof parsed?.limit === 'number' ? parsed.limit : null,
        state: results.length === 0 ? 'empty' : capped ? 'capped' : 'results',
      });
    })
    .catch(() => {
      // ⚠️ THE SAME GUARD ON THE WAY DOWN. A slow FAILURE for a term the
      // reader has moved on from must not blank a list that has already
      // answered correctly.
      if (mine !== asked) return;

      put({ state: 'idle', results: [], counts: null, limit: null, answeredTerm: '' });
    });
}

/** Ask at once, cancelling any keystroke still waiting its turn. */
function runNow(): void {
  if (typeof window !== 'undefined') window.clearTimeout(pending);

  search();
}

/**
 * A keystroke. Debounced — a run of them asks once.
 *
 * The field is uncontrolled (see `SearchOverlayProps.term`), so this records
 * what was typed for the query and the advanced link; it never writes the box
 * back.
 */
export function setSearchTerm(term: string): void {
  put({ term });

  if (typeof window === 'undefined') return;

  window.clearTimeout(pending);
  pending = window.setTimeout(search, TYPING_PAUSE);
}

/**
 * Turn one kind on or off.
 *
 * ⚠️ THE LAST ONE ON CANNOT BE TURNED OFF. Three off is a box answering with
 * nothing at all, which reads as broken rather than as narrowed, and
 * `SearchController::kinds()` makes the same choice about an empty `?kinds=`
 * so the two agree even if a URL is typed by hand. The press is simply
 * ignored rather than answered with a warning nobody reads.
 */
export function toggleSearchKind(kind: string): void {
  const at = state.kinds.indexOf(kind);
  let kinds: readonly string[];

  if (at === -1) {
    // ⚠️ REBUILT IN THE SERVER'S ORDER, never pushed onto the end — see
    // `ALL_KINDS`.
    kinds = ALL_KINDS.filter((one) => one === kind || state.kinds.indexOf(one) !== -1);
  } else if (state.kinds.length > 1) {
    kinds = state.kinds.filter((one) => one !== kind);
  } else {
    return;
  }

  put({ kinds });
  runNow();
}

// ─────────────────────────────────────────────────────────────────────────
// The pickers.
// ─────────────────────────────────────────────────────────────────────────

/**
 * What the pickers may offer, fetched once per page.
 *
 * ⚠️ ONE FLIGHT AT A TIME, and it resolves for every caller. Two pills pressed
 * in quick succession are two calls to this before the first answers, and a
 * second request would be a second query for a list that does not change.
 *
 * ⚠️ AND A FAILURE IS AN EMPTY LIST, NOT A CACHED ONE. Offline is the normal
 * case here — this product keeps working with no signal — so nothing is
 * remembered and the flight is released: the next press asks again. Caching
 * the empty answer disabled both pickers for the life of the page.
 */
export function loadSearchFacets(): Promise<Facets> {
  if (facets !== null) return Promise.resolve(facets);
  if (fetchingFacets !== null) return fetchingFacets;

  fetchingFacets = fetch('/search/facets', { headers: { Accept: 'application/json' } })
    .then((response) => response.json() as Promise<Partial<Facets> | null>)
    .then((parsed) => {
      facets = { people: parsed?.people ?? [], spaces: parsed?.spaces ?? [] };
      put({ people: facets.people, spaces: facets.spaces });

      return facets;
    })
    .catch(() => {
      fetchingFacets = null;

      return { people: [], spaces: [] };
    });

  return fetchingFacets;
}

/**
 * A press on a pick pill.
 *
 * ⚠️ A SECOND PRESS ON THE ONE ALREADY OPEN IS THE WAY BACK OUT — the same
 * gesture that opened it. Pressing the OTHER pill closes the first, which has
 * to happen here rather than being left to a caller: `picking` is about to be
 * overwritten, and two pickers announced as open is what the tree would
 * otherwise say.
 */
export function toggleSearchPicker(facet: SearchFacet): void {
  if (state.picking === facet) {
    closeSearchPicker();

    return;
  }

  put({ picking: facet, pickTerm: '' });
  void loadSearchFacets();
}

/** Put the results back. */
export function closeSearchPicker(): void {
  if (state.picking === null) return;

  put({ picking: null, pickTerm: '' });
}

/** The picker's own field. No debounce: it narrows a list already in the browser. */
export function setSearchPickTerm(pickTerm: string): void {
  put({ pickTerm });
}

/**
 * One row of the open picker chosen. `null` is the "Any" row, which clears the
 * facet.
 */
export function pickSearchFacet(value: string | null): void {
  const facet = state.picking;

  if (facet === null) return;

  put(facet === 'assignee' ? { assignee: value } : { space: value });
  closeSearchPicker();
  runNow();
}

// ─────────────────────────────────────────────────────────────────────────
// Opening and closing.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Open the box, and say whether it opened.
 *
 * ⚠️ IT SAYS WHETHER IT OPENED, AND THE CALLER MUST HONOUR THAT. A caller that
 * suppressed a real navigation to get here has to know when nothing appeared —
 * `web/chrome/searchModal.ts` only calls `preventDefault()` on `true`, and a
 * rail row that swallows the press and shows nothing is worse than one that
 * simply goes to the page.
 */
export function openSearchOverlay(): boolean {
  if (!available) return false;

  if (!state.open) put({ open: true });

  return true;
}

/**
 * The ✕, the backdrop, Escape and an Inertia navigation — all the same answer.
 *
 * ⚠️ THE PICKER DOES NOT SURVIVE A CLOSE, AND THE NARROWING DOES. Reopening
 * onto a list of colleagues would be a search box that is not a search box;
 * reopening with the board the reader chose still held is the setting they
 * made, and the filled pill in the head is where they can see it.
 */
export function closeSearchOverlay(): void {
  if (!state.open && state.picking === null) return;

  put({ open: false, picking: null, pickTerm: '' });
}

/**
 * Whether a mounted host has the words to draw the box —
 * `SearchOverlayHost.tsx` calls this in an effect keyed on `labels !== null`.
 * See `publishSearchOverlay()` below.
 */
export function setSearchOverlayAvailable(next: boolean): void {
  available = next;

  // ⚠️ AND AN OPEN BOX GOES WITH IT. `labels` turning null does not merely
  // stop the host DRAWING — it must also put away a box that is up, or the
  // reader is left with a dialog nobody can close and a `document.body` still
  // wearing the scroll lock.
  if (!next) closeSearchOverlay();
}

/**
 * One result row's own `done`, written from outside — `web/menu/row.ts`'s
 * `patchSearchResult()`, which is what keeps a result struck through the
 * instant the reader completes it from the row's own ⋯.
 *
 * ⚠️ IT EXISTS BECAUSE THE BOX SITS OUTSIDE EVERY ROOT `web/viewRefresh.ts`
 * CAN SWAP, which was equally true of the markup this replaces: the overlay
 * opens over every screen in the product, including screens with no view to
 * refresh at all, so a redraw behind it never reaches a row inside it.
 * Without this, completing a task from a search result left that result
 * showing the task as still open until the box was closed and searched again.
 *
 * ⚠️ AND IT IS A STATE WRITE, NOT A CLASS TOGGLE. The vanilla flipped
 * `is-done` on two nodes; a React row's strikethrough is drawn from this
 * field, and a class added to a node React owns would be wiped by the next
 * render anyway. Tasks only — a note and a file are never completed.
 *
 * ⚠️ AND IT IS A NO-OP FOR A ROW THAT IS NOT THERE, which is the normal case:
 * the menu patches unconditionally, and most presses come from a board rather
 * than from this box.
 */
export function markSearchResultDone(id: number | string, done: boolean): void {
  let touched = false;

  const results = state.results.map((row) => {
    if (row.kind !== 'task' || String(row.id) !== String(id) || row.done === done) return row;

    touched = true;

    return { ...row, done };
  });

  if (touched) put({ results });
}

/** For tests: back to a box nobody has touched, with nothing cached. */
export function forgetSearchOverlay(): void {
  state = EMPTY;
  asked = 0;
  facets = null;
  fetchingFacets = null;
  available = false;

  if (typeof window !== 'undefined') window.clearTimeout(pending);
}

// ─────────────────────────────────────────────────────────────────────────
// `window.TasksSearchModal` — the door three callers come through.
// ─────────────────────────────────────────────────────────────────────────

/**
 * ⚠️ `declare global` RATHER THAN A LOCAL CAST, and it is the SAME
 * declaration `resources/js/web/searchModal.ts` carried before it was deleted
 * — moved here rather than restated, because TypeScript allows one declaration
 * of a global per program and `web/shortcuts.ts:322-323` reads
 * `window.TasksSearchModal` as a bare global off exactly this one. A cast here
 * would leave that file with an untyped read; `web/seams.ts` keeps its own
 * hand-written copy of the shape for its own reasons, stated there.
 */
declare global {
  interface Window {
    TasksSearchModal?: { open(): boolean };
    /**
     * The second door, and it goes the other way: `web/menu/row.ts` calls
     * `setDone` after a complete or a reopen it posted itself. Kept OFF
     * `TasksSearchModal` deliberately — that object's shape is the contract
     * `web/seams.ts`, `web/shortcuts.ts` and `web/chrome/searchModal.ts` were
     * all written against, and a second member on it would be a third thing
     * for a caller to feature-detect. See `markSearchResultDone()`.
     */
    TasksSearchResults?: { setDone(id: number | string, done: boolean): void };
  }
}

/**
 * Hang the opener onto `window.TasksSearchModal`.
 *
 * ⚠️ PUBLISHED AT MODULE SCOPE, NOT FROM AN EFFECT, because a click handler
 * can fire before any effect has run — `web/shortcuts.ts`'s `S` key is bound
 * by a module the same layout loads, and `web/chrome/searchModal.ts` claims
 * the rail's press synchronously. One publisher, at import.
 *
 * ⚠️ AND THIS IS A DELIBERATE CHANGE OF CONTRACT, NOT AN INCIDENTAL ONE.
 * `searchModal.ts` published this global only past a three-element DOM guard,
 * so a document without `#tasks-search-modal` grew no global at all and
 * `openSearchModal()` answered `false` because `?.open?.()` found nothing to
 * call. There is no markup left to guard on: the host is mounted by
 * `Shell.tsx` on every non-guest Inertia page, which is precisely the set of
 * documents `inertia.blade.php` used to `@include` the partial on (a guest
 * page is `inertia-auth.blade.php`, which included neither the partial nor a
 * shell). So the object is now always present and `open()` carries the whole
 * answer instead: `false` until a mounted host actually has words to draw
 * with, which is the same three things the old `false` meant — no module, an
 * older deploy, nothing on the page to show.
 *
 * What that costs is one caller's guard becoming vacuous: `shortcuts.ts:322`
 * reads `if (window.TasksSearchModal)` and then calls `open()`, so on a page
 * with no host it now calls a function that returns `false` and does nothing,
 * where before it called nothing at all. Both are the same keystroke doing
 * nothing. What it buys is the early-click case the brief names: a press that
 * lands before React has committed finds a function that answers honestly
 * rather than an `undefined` that would have thrown had the caller not been
 * optional-chaining it. Every reader of this seam — `seams.ts:1498`'s
 * `?.open?.() === true`, `chrome/searchModal.ts`'s `preventDefault()` on
 * `true` alone, and `shortcuts.ts` — honours the return value, which is what
 * makes the trade safe.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'` — `resources/js/ssr.tsx` and
 * plain module evaluation under vitest/node have no `window` at all, and a
 * bare top-level assignment would throw at IMPORT time and take the whole
 * render down with it. `confirmStore.ts`'s own reasoning, restated.
 *
 * Exported for this file's own test, which is the only way to exercise it a
 * second time: module scope below runs it exactly once, at import.
 */
export function publishSearchOverlay(): void {
  if (typeof window === 'undefined') return;

  window.TasksSearchModal = { open: openSearchOverlay };
  window.TasksSearchResults = { setDone: markSearchResultDone };
}

publishSearchOverlay();
