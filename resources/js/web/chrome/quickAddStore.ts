/**
 * Quick add — the web half of the store: the browser `fetch`, `document`,
 * `window` and `sessionStorage` call sites `wire()` (`box.ts`'s closure, its
 * lines 1718-6067, before round 4b-ii deleted that file) used to make, plus
 * the three things that touch a real `HTMLTextAreaElement` and could never be
 * portable at all.
 *
 * ⚠️ THE STATE MACHINE ITSELF MOVED. Everything that is not a DOM/fetch/
 * storage call site — the parse, the draft, the panels, the payload, the undo
 * bookkeeping — is `packages/ui/components/app/quickAdd/quickAddState.ts` now,
 * a Tier A module `TierAStaysPortableTest` holds to the same denylist as
 * `resources/js/ui/`. This file builds the real {@link QuickAddPort} (the
 * network and storage half that module cannot touch) and calls
 * `configureQuickAddPort()` at module scope, once, before anything else in
 * the box can run — then re-exports that module's whole surface under this
 * path, so every existing importer (`QuickAddHost.tsx`, `seams.ts`,
 * `menu/row.ts`, the quick-add test suites, …) keeps working unchanged.
 *
 * ⚠️ EVERY `box.ts:NNNN` BELOW POINTS INTO A FILE THAT NO LONGER EXISTS, AND
 * THIS IS THE ONE PLACE THAT SAYS SO (see `quickAddState.ts`'s own docblock
 * for the fuller note). Round 4b-ii's flip deleted
 * `resources/js/web/quickAdd/box.ts`; the original is at
 *
 *     git show d5cdc4e7:resources/js/web/quickAdd/box.ts
 *
 * ⚠️ `publishQuickAdd()` IS NOT CALLED FROM THIS MODULE'S SCOPE. It stays at
 * `QuickAddHost.tsx`'s module scope — never an effect — for the same reason
 * `searchOverlayStore.ts` calls its own publish there: `web/shortcuts.ts:359`
 * binds the `q` key and `web/menu/row.ts:2094` reads `RANKS` at render time,
 * either of which can happen before any effect has run.
 *
 * ⚠️ `typeIntoNote`/`browserTypes`/`continueQuickAddList` STAY HERE, COPIED
 * FROM `box.ts:1123-1180` UNCHANGED. They touch a real `HTMLTextAreaElement`
 * and Tier A refuses the DOM outright — see `quickAddState.ts`'s own note —
 * and unlike every other DOM call site in this file, they read no module
 * state at all, so there is no port method for them to go behind.
 */

import {
  RANKS,
  isPersonalId,
  listContinuation,
} from '@piju/ui/components/app/quickAdd/quickAddCalc';
import {
  DRAFT_KEY,
  configureQuickAddPort,
  openQuickAdd,
  type Answer,
  type BoardsAnswer,
  type CreateAnswer,
  type QuickAddPort,
  type VocabularyAnswer,
} from '@piju/ui/components/app/quickAdd/quickAddState';

import { openDrawer, type TasksQuickAdd } from '../seams';
import { put } from '../write';

// ─────────────────────────────────────────────────────────────────────────
// The real port — every DOM, fetch and sessionStorage call site the state
// machine used to make itself. See `QuickAddPort` for what each member
// replaced and why.
// ─────────────────────────────────────────────────────────────────────────

/** `GET url` with the same success/error contract `box.ts`'s `read()` had. */
function readAnswer<T>(url: string): Promise<T> {
  return fetch(url, { headers: { Accept: 'application/json' } }).then((response) =>
    response.json().then((parsed: Record<string, unknown>) => {
      if (!response.ok || !parsed.success) {
        throw new Error((parsed.error as string) || 'failed');
      }

      return parsed as unknown as T;
    })
  );
}

/**
 * Where a task goes. Moved here from `quickAddCalc.ts` — the only caller was
 * `postTask()`'s own `port.create()`, and an endpoint string is a web/HTTP
 * concern a Tauri or React Native port has no reason to share.
 */
function endpointFor(boardId: string | number | null | undefined): string {
  if (boardId === null || boardId === undefined || isPersonalId(boardId)) {
    return '/personal/items';
  }

  return '/spaces/' + Number(boardId) + '/items';
}

/**
 * The reader's first day of the week, ISO — what "next week" counts from. The
 * port cannot reach Inertia's page props, so `QuickAddHost` hands it over on
 * every render (`reader.region.weekStart`).
 */
let firstDay = 1;

export function setQuickAddWeekStart(day: number): void {
  firstDay = day;
}

const realPort: QuickAddPort = {
  loadBoards: () => readAnswer<BoardsAnswer>('/quick-add/boards'),

  // ⚠️ `/{spaceId}/quick-add`, AND IT 302s TO `/spaces/{id}/quick-add` —
  // measured in a browser. Anything matching on the redirect TARGET (a
  // test's fetch stub, a service worker rule, a proxy) never matches: the
  // request this module makes is the short one.
  loadVocabulary: (spaceId) => readAnswer<VocabularyAnswer>('/' + spaceId + '/quick-add'),

  create: (board, { reminders, ...payload }) =>
    fetch(endpointFor(board.id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    }).then((response) =>
      response.json().then(async (answer: CreateAnswer) => {
        // ⚠️ A `remind …` TOKEN IS A SECOND REQUEST — the create takes none, and
        // `PUT /items/{task}/reminders` replaces the reader's own set. A refusal
        // leaves a task without its reminder, which the drawer shows and can fix.
        if (response.ok && reminders && reminders.length > 0 && Number(answer.task_id) > 0) {
          await put('/items/' + Number(answer.task_id) + '/reminders', { reminders });
        }

        return { ok: response.ok, answer };
      })
    ),

  weekStart: () => firstDay,

  suggest: (term) =>
    readAnswer<{ suggestions: Array<{ title: string; space_id: number; priority: string | null; labels: string[] }> }>(
      '/quick-add/suggestions?q=' + encodeURIComponent(term)
    ).then((answer) =>
      answer.suggestions.map((one) => ({ title: one.title, spaceId: one.space_id, priority: one.priority, labelNames: one.labels }))
    ),

  undo: (taskId) =>
    fetch('/items/' + taskId + '/delete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    }).then((response) =>
      response.json().then((answer: Answer) => ({ ok: response.ok, answer }))
    ),

  // ⚠️ NO Content-Type HEADER. The browser has to set it itself so it can add
  // the multipart boundary; a JSON header would make the body unparseable and
  // `$request->file('file')` null.
  attach: (taskId, file) => {
    const body = new FormData();

    // ⚠️ CAST BACK TO `File` HERE ONLY. The state machine only ever reads
    // `.name` off a held attachment (see `QuickAddFile`); the web host is the
    // one place that still hands over a real browser `File` to build this
    // multipart body.
    body.append('file', file as File);

    return fetch('/items/' + taskId + '/attachments', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body,
    }).then((response) => response.json().catch(() => null) as Promise<Answer | null>);
  },

  notifyTaskCreated: (taskId, spaceId) => {
    if (typeof document !== 'undefined') {
      document.dispatchEvent(new CustomEvent('tasks:task-created', { detail: { id: taskId, spaceId } }));
    }
  },

  notifyTaskUpdated: (taskId) => {
    if (typeof document !== 'undefined') {
      document.dispatchEvent(new CustomEvent('tasks:task-updated', { detail: { id: taskId } }));
    }
  },

  // ⚠️ CLOSED FIRST BY THE CALLER — `quickAddState.ts`'s `openQuickAddTask()`
  // calls `closeQuickAdd()` before this, `box.ts:2211`'s own `openInPlace()`
  // order.
  openTask: (taskId) => {
    openDrawer(taskId);
  },

  draft: {
    read: () => window.sessionStorage.getItem(DRAFT_KEY),
    write: (json) => window.sessionStorage.setItem(DRAFT_KEY, json),
    clear: () => window.sessionStorage.removeItem(DRAFT_KEY),
  },

  locale: () =>
    typeof document !== 'undefined' && document.documentElement
      ? document.documentElement.lang || 'en'
      : 'en',

  /** `crypto.randomUUID` where there is one — `box.ts:732`. */
  newToken: () => {
    const host = (typeof window === 'undefined' ? {} : window) as unknown as {
      crypto?: { randomUUID?: () => string };
    };

    if (host.crypto && typeof host.crypto.randomUUID === 'function') {
      return host.crypto.randomUUID();
    }

    return String(Date.now()) + '-' + Math.random().toString(36).slice(2);
  },

  /** `window.TASKS_SPACE_ID` — the space the page is about. */
  pageBoardId: () => {
    const host = (typeof window === 'undefined' ? {} : window) as unknown as {
      TASKS_SPACE_ID?: number | string | null;
    };

    return host.TASKS_SPACE_ID === undefined ? null : host.TASKS_SPACE_ID ?? null;
  },
};

configureQuickAddPort(realPort);

export * from '@piju/ui/components/app/quickAdd/quickAddState';

// ─────────────────────────────────────────────────────────────────────────
// The description's own Enter — the half Tier A could not take.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Apply what {@link listContinuation} decided to the description.
 *
 * ⚠️ COPIED FROM `box.ts:1123`, because it touches a real
 * `HTMLTextAreaElement` and Tier A forbids the DOM outright — see
 * `quickAddCalc.ts`'s own docblock, which names this function and
 * `browserTypes` below as the two things that did not come across.
 *
 * ⚠️ AND ONE LINE OF IT COULD NOT BE COPIED UNCHANGED, WHICH TOOK DRIVING THE
 * REAL HOST TO FIND. The fallback below used to end `field.value = wanted`,
 * which was right under Blade — the `<textarea>` was the browser's own and its
 * listener heard the `input` event that follows. Under React it is not:
 * `react-dom` swaps the node's `value` property for a tracker that REMEMBERS
 * what it was last given, so a plain assignment leaves the tracker agreeing
 * with the field, no `change` is synthesised, `onChangeText` never fires and
 * `changeQuickAddNote()` is never called. The bullet appears on screen and
 * `state.note`, the `sessionStorage` draft and `payloadFor()`'s description all
 * keep the text from BEFORE the key — a silent loss, on the one path that
 * exists for browsers where `execCommand` is absent, refused, or answers true
 * and does nothing. Writing through the PROTOTYPE's own setter goes under the
 * tracker, which is what makes React notice.
 *
 * ⚠️ `execCommand` FIRST, DEPRECATED AND DELIBERATE, and undo is the whole
 * argument. A bullet this box typed on somebody's behalf has to come off with
 * one ⌘Z; assigning `.value` empties the browser's undo stack, so the next ⌘Z
 * takes the paragraph they wrote before it.
 *
 * ⚠️ AND THE FIELD IS THE PROOF, NOT THE RETURN VALUE. `execCommand` answers
 * false when it is refused, true in engines that then do nothing, and is absent
 * from jsdom altogether.
 *
 * @param field The description.
 * @param back How many characters before the caret to take away.
 * @param insert What to put in their place.
 */
export function typeIntoNote(field: HTMLTextAreaElement, back: number, insert: string): void {
  const caret = field.selectionStart;
  const from = Math.max(0, caret - Math.max(0, back));
  const wanted = field.value.slice(0, from) + insert + field.value.slice(caret);

  // The characters on their way out, selected so that one insert replaces them.
  field.setSelectionRange(from, caret);
  browserTypes(field, insert);

  if (field.value === wanted) {
    return;
  }

  const landing = from + insert.length;

  // ⚠️ THE PROTOTYPE'S SETTER, NOT THE FIELD'S — see this function's own
  // docblock. `?.set` because the descriptor is absent in a runtime that is
  // not a browser at all, and the plain assignment is still right there.
  const native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;

  if (native) {
    native.call(field, wanted);
  } else {
    field.value = wanted;
  }

  field.setSelectionRange(landing, landing);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Ask the browser to type into whatever is focused, so that its own undo stack
 * records this the way it records a keystroke.
 *
 * ⚠️ NOTHING IS ASSERTED ABOUT WHETHER IT WORKED, by design: this is
 * deprecated, absent in jsdom, refused inside some handlers and inert in
 * others. The caller reads the field afterwards.
 *
 * ⚠️ AND ONLY INTO THE FIELD THIS IS ABOUT. `execCommand` types into whatever
 * holds the selection, which is not an argument it takes.
 */
function browserTypes(field: HTMLTextAreaElement, text: string): void {
  if (
    typeof document === 'undefined'
    || typeof document.execCommand !== 'function'
    || document.activeElement !== field
  ) {
    return;
  }

  try {
    if (text === '') {
      document.execCommand('delete', false, null as unknown as string);
    } else {
      document.execCommand('insertText', false, text);
    }
  } catch {
    // A browser that refuses by throwing is one the caller's own check has
    // already planned for.
  }
}

/** Enter in the description: continue the list, or let the key mean what it meant. */
export function continueQuickAddList(field: HTMLTextAreaElement): boolean {
  const next = listContinuation(field.value, field.selectionStart);

  if (next === null) {
    return false;
  }

  typeIntoNote(field, next.back, next.insert);

  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// `window.TasksQuickAdd` — the two doors that must stay open.
// ─────────────────────────────────────────────────────────────────────────

/**
 * What this module hangs on the window — the two members with a live consumer.
 *
 * ⚠️ A LOCAL CAST RATHER THAN `declare global`, WHICH IS THE OPPOSITE OF WHAT
 * `searchOverlayStore.ts` DOES. `TasksSearchModal` had no global declaration
 * anywhere and `web/shortcuts.ts:322` reads it as a bare global, so that store
 * had to declare it. Quick add's two readers each brought their own type:
 * `web/seams.ts` declares `TasksQuickAdd` as a member of its own `Seams`
 * shape, and `web/menu/row.ts:234` declares
 * `TasksQuickAdd?: { RANKS?: Rank[] }` locally.
 *
 * ⚠️ THE ORIGINAL REASON FOR THE CAST HAS EXPIRED, AND THE CAST STAYS. It was
 * that a `declare global { interface Window }` here would merge into the SAME
 * program `web/quickAdd/box.ts` was compiled in, where `win.TasksQuickAdd =
 * published` assigned a thirty-member literal — so commit A would have been
 * changing the type of a global under a file it was forbidden to edit. Round
 * 4b-ii's flip deleted that file, so nothing is left to collide with; the cast
 * remains because a bare global is what `shortcuts.ts` and `menu/row.ts` both
 * read, and declaring `Window.TasksQuickAdd` product-wide would silently widen
 * what those two are allowed to reach for. Recorded rather than left reading
 * as still-true.
 *
 * ⚠️ AND IT EXTENDS THE SEAM'S OWN INTERFACE NOW, WHICH IS WHAT THE DELETION
 * BOUGHT BACK. `seams.ts`'s `TasksQuickAdd` docblock claimed "the module is
 * typed off this, rather than this off the module" — true of `box.ts`, which
 * annotated its literal, and NOT true of this store for the one commit it
 * stood beside it. Extending restores it: the seam growing a member this file
 * does not publish is a build failure rather than a React masthead that
 * silently does nothing. `RANKS` is declared here and not there on purpose —
 * `seams.ts` names only what a React screen goes through the seam for, and
 * `menu/row.ts` reads `RANKS` straight off the window under its own type.
 */
interface QuickAddSeam extends TasksQuickAdd {
  RANKS?: ReadonlyArray<{ digit: string; value: string; icon: string }>;
}

/**
 * Hang the two live doors onto `window.TasksQuickAdd`.
 *
 * ⚠️ `open` IS ONE OF THEM. `web/seams.ts:1507`'s `quickAdd()` hands it to
 * `MastHost.tsx` and `Mine.tsx`, and `web/shortcuts.ts:359` reads it straight
 * off the window for the `q` key. All three optional-chain it, and this answers
 * `false` rather than `undefined` when no host has words yet — the same trade
 * `publishSearchOverlay()` made and for the same reasons.
 *
 * ⚠️ `RANKS` IS THE OTHER, AND NOTHING TESTS IT END TO END.
 * `web/menu/row.ts:2094` reads it, through its OWN local type at `:234`, to
 * draw the right-click priority submenu — so a module that stops publishing it
 * empties that submenu silently, on every board in the product. It is the same
 * array `quickAddCalc.ts` exports, by identity: the two lists rank the same
 * task and a reader meets both.
 *
 * ⚠️ NOT CALLED FROM THIS MODULE'S SCOPE, UNLIKE `publishSearchOverlay()`. See
 * this file's own top docblock: `box.ts:1556` assigns this global bare and is
 * still live, so the caller is `QuickAddHost.tsx`'s module scope — at import,
 * never from an effect — and that host is imported by nothing until the commit
 * that mounts it and deletes the Blade box together.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'` — `resources/js/ssr.tsx` and
 * plain module evaluation under vitest/node have no `window` at all.
 */
export function publishQuickAdd(): void {
  if (typeof window === 'undefined') return;

  (window as unknown as { TasksQuickAdd?: QuickAddSeam }).TasksQuickAdd = {
    open: (text?: string) => {
      openQuickAdd(text);
    },
    RANKS,
  };
}
