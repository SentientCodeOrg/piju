/**
 * A note as a post-it — `tests/js/tasks-note-postit.test.mjs`, question for
 * question.
 *
 * ⚠️ THAT FILE COULD NOT SURVIVE THE PORT, AND NOT FOR A STYLISTIC REASON. It
 * is `node:test`, run by `npm test`, and it loaded the module with
 * `readFileSync` + `new Function(window, document, src)` — twice, through two
 * hand-built DOMs: `load()` with a NULL `document.body`, so the wiring half
 * stood down, and `loadLive()` with an element graph written by hand (`el()`,
 * 220 lines). Neither technique works against TypeScript, and neither is
 * needed against jsdom. 41 of the 46 came here, and what each one asked is
 * what it still asks; the 45 below are those 41 and four that are new.
 *
 * ⚠️ FIVE WENT SOMEWHERE ELSE INSTEAD, AND FOUR OF THOSE ARE A REAL LIMIT OF
 * THIS RUNNER. `vitest.config.ts` leaves `css` at its default `false`, so a
 * `?raw` import of a `.css` file answers with the EMPTY STRING — every rule
 * asserted against it would pass over nothing, which is the shape three of the
 * four take. Those four, and the stylesheet half of the breakpoint (whose
 * other half is below), are in `tests/js/note-postit-css.test.mjs` — the same
 * split `tests/js/row-cursor-css.test.mjs` and
 * `tests/js/search-modal-css.test.mjs` already made. The fifth did not test
 * this module at all — it reads five note ROWS as source text — and is
 * `tests/js/note-rows-offer-both-ways.test.mjs`.
 *
 * ⚠️ AND THREE THAT WERE SOURCE-TEXT REGEXES ARE BEHAVIOUR HERE. "a size is
 * only written down once somebody has set one", "a size is clamped to the
 * window as well as to a floor" and "rolling a sized post-it up leaves the
 * bar" matched five literal lines of the vanilla file; a port cannot match
 * them and must not drop what they meant, so each is driven through the grip
 * and the roll-up button and asserted on the store and the box. That is a
 * strictly stronger question — the old form would have passed on a file that
 * contained the line and never ran it.
 *
 * ⚠️ WHAT IS DELIBERATELY GONE. "it stands down entirely where web/liveSave.ts
 * did not load" matched
 * `if (!document.body || !window.TasksLiveSave) { return; }`. Live-save is a
 * STATIC IMPORT now, so the second half of that condition cannot be false and
 * there is nothing left to guard; the first half is still a real branch and is
 * asserted below, as behaviour, against a document with no body. "it runs once
 * per document" matched `if (window.TasksNotePostIt) { return; }`, which an ES
 * module has no way to spell — the rule it stood for is asked here the way
 * `web/__tests__/liveSave.test.ts` and `web/rich/__tests__/editor.test.ts` ask
 * it of themselves: a document that already holds a publisher of that name
 * keeps it.
 *
 * ⚠️ AND FOUR ARE NEW. Two because nothing covered the defect the port fixed;
 * one because the published API is a stated roster now — `NotePostItApi`, nine
 * members — and a name swapped out of it is what `web/noteMenu.ts` and
 * `web/rich/editor.ts` would find missing at run time and nothing at compile
 * time, since both reach it through `window`; and one because breaking `SLOP`
 * on purpose, to check these tests were not vacuous, turned nothing red. The
 * old suite had a press with no `pointermove` and a drag of 160px and never
 * asked about the threshold between them, which is the whole of what `SLOP`
 * is. "a press that wobbled two pixels is still a press" is that question. The
 * vanilla file's `/card` failure path called `window.TasksFlash.set`, which
 * `web/chrome/flashStore.ts` binds to `queueFlashForNextLoad` — it writes the
 * sentence to `sessionStorage` FOR THE NEXT DOCUMENT. Nothing navigates on
 * that path, so a reader who pressed a note and got a refused fetch saw the
 * explanation on some later page, attached to nothing, or never. No test in
 * the repository asked, in either file, which is how it survived.
 */

// ⚠️ `?raw`, FOR THE ONE INVARIANT jsdom CANNOT BE ASKED ABOUT. jsdom's CSSOM
// VALIDATES a length before it stores it and silently discards what it cannot
// parse, so `box.style.height = 'px'` reads back as `''` and no behavioural
// assertion in this file can ever tell the two apart. The old harness's `el()`
// was a plain object where the string stuck; against a real document the only
// witness left is the source. See "the height is put back" below.
import notePostItSource from '../notePostIt/index.ts?raw';

import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { withoutComments } from './sourceText';

import { EDGE } from '../float';
import type { LiveSave, LiveSaveOptions } from '../liveSave';
import type { NotePostItApi } from '../notePostIt';
import { richLabels } from '../../ui/app/__tests__/richLabels';

// ---------------------------------------------------------------------------
// The two seams the old harness hand-wrote, as module mocks.

/** One `wire()` call, kept whole. */
interface Handle extends LiveSave {
  options: LiveSaveOptions;
  settled: Array<[string, unknown]>;
  stopped: boolean;
}

/** Every live-save this test file has wired, in order. */
const wired: Handle[] = [];

/** What each `flush()` actually sent — `reading()`, at the moment it ran. */
const saves: Array<Record<string, unknown>> = [];

/**
 * A live-save handle that records rather than saves.
 *
 * ⚠️ `kept` IS SEEDED FROM `reading()`, WHICH IS WHAT `wire()` DOES. The old
 * harness left it undefined and one test wrote it by hand; the refused-save
 * rollback reads it, so seeding it here is the difference between asserting
 * the rollback and asserting a fixture.
 *
 * ⚠️ AND `schedule()` IS A NO-OP, exactly as the old harness's was. Nothing in
 * this file exercises the debounce; the real timing, the single-flight rule
 * and the keepalive budget are `web/__tests__/liveSave.test.ts`'s, against the
 * real module.
 *
 * @param options
 */
function makeHandle(options: LiveSaveOptions): Handle {
  const handle: Handle = {
    options: options,
    settled: [],
    stopped: false,
    kept: options.reading(),
    schedule(): void {},
    flush(): Promise<void> {
      saves.push(options.reading());

      return Promise.resolve();
    },
    settle(key: string, value: unknown): void {
      handle.settled.push([key, value]);
    },
    stop(): void {
      handle.stopped = true;
    },
  };

  wired.push(handle);

  return handle;
}

// ⚠️ `importOriginal`, SO `readAnswer` IS THE REAL ONE. The old harness stubbed
// it as a bare passthrough, which meant envelope validation — "a body that
// parsed still has to SAY it worked" — was never exercised from this side. Only
// `wire()` is replaced, because a real one would hang a `beforeunload` listener
// off the document and start a 1200ms clock per test.
vi.mock('../liveSave', async (importOriginal) => {
  const real = await importOriginal<typeof import('../liveSave')>();

  return { ...real, wire: (options: LiveSaveOptions): LiveSave => makeHandle(options) };
});

// ⚠️ THE EDITOR IS THE DISPATCHER'S AND A STUB HERE. What this file needs of it
// is that a drawn box is mounted by hand and an unmounted one is torn down —
// `postItProse.test.ts` drives the real prose engine through it, and
// `web/rich/__tests__/editor.test.ts` owns the rest.
const { unmountEditor } = vi.hoisted(() => ({ unmountEditor: vi.fn() }));

vi.mock('../editorBox', () => ({
  loadEditorModule: () => Promise.resolve({ renderPastesWith: vi.fn(), EMOJI: [] }),
  mountEditorBox: vi.fn(() => unmountEditor),
}));

// ---------------------------------------------------------------------------
// Measurement, which jsdom has none of.

/** What a post-it measures before anybody drags its corner. */
const BOX = { w: 320, h: 200 };

/** What its bar measures — the part of it the clamp keeps on screen. */
const BAR = 24;

/** The attribute this file marks a hidden layer with. */
const BURIED = 'data-test-buried';

/**
 * What this element measures right now.
 *
 * ⚠️ IT FOLLOWS THE INLINE STYLE, which is what makes the resize handler and
 * the clamp testable at all: both measure a box they have just written to. A
 * stub answering a fixed number would report the position the box had BEFORE
 * the clamp, which is precisely the difference "rolling up records the position
 * the box ends up at" is about.
 *
 * ⚠️ AND A BOX UNDER A HIDDEN LAYER MEASURES ZERO, as a real one does. Below
 * 767px the stylesheet hides `.tasks-postits` outright and every dimension of a
 * `display: none` subtree reads as 0 — which is not "the box is at the origin
 * at no size", it is "you cannot measure this", and `web/float.ts` stands down
 * on it.
 *
 * @param node
 */
function sizeOf(node: HTMLElement): { w: number; h: number } {
  for (let at: Element | null = node; at !== null; at = at.parentElement) {
    if (at.hasAttribute(BURIED)) {
      return { w: 0, h: 0 };
    }
  }

  // The bar is the only other thing the module measures: `place()` hands its
  // height to the clamp as the part of the box that must stay on screen.
  if (node.matches('[data-postit-bar]')) {
    return { w: 320, h: BAR };
  }

  if (!node.matches('[data-postit]')) {
    return { w: 0, h: 0 };
  }

  return {
    w: parseFloat(node.style.width) || BOX.w,
    // Rolled up, the box IS its bar — the panel is `display: none` in CSS.
    h: node.classList.contains('is-shaded')
      ? BAR
      : (parseFloat(node.style.height) || BOX.h),
  };
}

let realRect: () => DOMRect;
let realWidth: PropertyDescriptor | undefined;
let realHeight: PropertyDescriptor | undefined;

beforeAll(() => {
  realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  realHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  realRect = HTMLElement.prototype.getBoundingClientRect;

  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement): number { return sizeOf(this).w; },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement): number { return sizeOf(this).h; },
  });

  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
    const size = sizeOf(this);
    // ⚠️ THE RECT FOLLOWS THE INLINE STYLE, which is what makes the clamp and
    // the resize handler testable: both measure a box they have just written to.
    const left = parseFloat(this.style.left) || 0;
    const top = parseFloat(this.style.top) || 0;

    return {
      x: left,
      y: top,
      left: left,
      top: top,
      right: left + size.w,
      bottom: top + size.h,
      width: size.w,
      height: size.h,
      toJSON: (): unknown => ({}),
    } as DOMRect;
  };

  // The pointer capture a drag holds the box with. Nothing here reads it back;
  // the module only asks the element to keep and release one.
  const held = new WeakMap<Element, Set<number>>();

  Element.prototype.setPointerCapture = function (this: Element, id: number): void {
    const mine = held.get(this) ?? new Set<number>();

    mine.add(id);
    held.set(this, mine);
  };
  Element.prototype.hasPointerCapture = function (this: Element, id: number): boolean {
    return held.get(this)?.has(id) === true;
  };
  Element.prototype.releasePointerCapture = function (this: Element, id: number): void {
    held.get(this)?.delete(id);
  };
});

afterAll(() => {
  if (realWidth !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', realWidth);
  }

  if (realHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realHeight);
  }

  HTMLElement.prototype.getBoundingClientRect = realRect;
});

// ---------------------------------------------------------------------------
// The answer `/card` gives, and the module under test.

/**
 * Ten words that are nobody's English.
 *
 * ⚠️ SIX OF THE TEN ARE ROOT-GROUP KEYS THE BROWSER'S TRANSLATOR CANNOT REACH,
 * which is the whole reason they travel as props — so a fixture full of English
 * would pass just as happily against a builder that had gone back to asking for
 * them. `web/notePostIt/__tests__/chrome.test.ts` is where that is asserted;
 * they are the same words here so the two files read as one fixture.
 */
function labels(): Record<string, string> {
  return {
    rename: 'rinomina-questa-nota',
    titlePlaceholder: 'di-cosa-parla',
    titleLabel: 'titolo-della-nota',
    open: 'apri-la-nota',
    shade: 'riduci-alla-barra',
    unshade: 'riapri-la-nota',
    close: 'chiudi-questa-nota',
    bodyPlaceholder: 'scrivi-qui',
    bodyLabel: 'corpo-della-nota',
    readOnly: 'sola-lettura',
    colourButton: 'colore-della-nota',
    colourYellow: 'giallo', colourPink: 'rosa', colourBlue: 'blu', colourGreen: 'verde', colourOrange: 'arancione', colourLilac: 'lilla',
    colourDefault: 'predefinito-giallo',
  } as unknown as Record<string, string>;
}

/** One whole `/card` answer, as `NoteController::card()` writes it. */
function card(
  id: number,
  over: { title?: string; canWrite?: boolean; postitColour?: string | null; defaultPostitColour?: string } = {}
): Record<string, unknown> {
  return {
    success: true,
    note_id: id,
    title: over.title ?? 'Runbook',
    note: { body: 'Count the float.', prose: { people: {}, wiki: {}, unknown: 'unknown' } },
    canWrite: over.canWrite ?? true,
    openUrl: '/spaces/13-marketing-site?view=notes&note=' + String(id),
    spaceName: 'Marketing site',
    postitColour: over.postitColour ?? null,
    defaultPostitColour: over.defaultPostitColour ?? 'yellow',
    saveUrl: '/notes/' + String(id) + '/update',
    labels: labels(),
    rich: { labels: richLabels() },
  };
}

/** What a `fetch` resolves with — `readAnswer()` asks it for `json()`. */
function answering(body: unknown): { json(): Promise<unknown> } {
  return { json: (): Promise<unknown> => Promise.resolve(body) };
}

/** Every `/card` this test asked for. */
let asked: string[] = [];

/** What `localStorage` holds, as the store writes it. */
function stored(): Record<string, Record<string, unknown>> {
  const raw = window.localStorage.getItem('app.postits');

  return raw === null ? {} : JSON.parse(raw);
}

/** Every listener the module hung off `document` or `window` this test. */
let released: Array<() => void> = [];

interface Loading {
  store?: Record<string, unknown> | null;
  width?: number;
  height?: number;
  /** Answers for `/card`, by note id. Absent ids get {@link card}. */
  cards?: Record<number, unknown>;
  /** Takes the whole fetch over, for the tests about a refusal or a wait. */
  fetching?: (url: string) => Promise<unknown>;
  /** Leave `document.body` off the document, as the guard's own test needs. */
  bodyless?: boolean;
}

/**
 * Load a fresh copy of the module against a fresh document.
 *
 * ⚠️ FRESH PER TEST, WHICH THE MODULE HAS NO OTHER WAY TO BE. `open`, `stack`,
 * `dealt` and the cached layer are module state, and the cascade counter alone
 * would make the second test in this file place its box 28px from where the
 * first one did. `vi.resetModules()` plus deleting the published global — which
 * the module's own once-per-document guard reads — is what gets a second
 * evaluation.
 *
 * ⚠️ AND EVERY LISTENER IT BINDS IS TAKEN BACK AFTERWARDS. Four of them are on
 * `document` and one on `window`, and they outlive the module instance that
 * bound them: left in place, test six's press would be heard by five dead
 * copies of `show()`, each with its own `asking` map and its own idea of what
 * is open.
 *
 * @param options
 */
async function load(options: Loading = {}): Promise<NotePostItApi> {
  window.innerWidth = options.width ?? 1280;
  window.innerHeight = options.height ?? 900;

  if (options.store !== undefined && options.store !== null) {
    window.localStorage.setItem('app.postits', JSON.stringify(options.store));
  }

  globalThis.fetch = ((url: string): Promise<unknown> => {
    asked.push(url);

    if (options.fetching) {
      return options.fetching(url);
    }

    const id = Number(/\/notes\/(\d+)\/card/.exec(url)?.[1]);
    const body = options.cards !== undefined && id in options.cards
      ? options.cards[id]
      : card(id);

    return Promise.resolve(answering(body));
  }) as unknown as typeof fetch;

  const docAdd = document.addEventListener.bind(document);
  const winAdd = window.addEventListener.bind(window);

  document.addEventListener = ((type: string, fn: EventListener, opts?: unknown): void => {
    released.push((): void => document.removeEventListener(type, fn, opts as never));
    docAdd(type, fn, opts as never);
  }) as typeof document.addEventListener;
  window.addEventListener = ((type: string, fn: EventListener, opts?: unknown): void => {
    released.push((): void => window.removeEventListener(type, fn, opts as never));
    winAdd(type, fn, opts as never);
  }) as typeof window.addEventListener;

  const body = document.body;

  if (options.bodyless === true) {
    document.documentElement.removeChild(body);
  }

  try {
    vi.resetModules();
    delete (window as unknown as { TasksNotePostIt?: unknown }).TasksNotePostIt;

    await import('../notePostIt');

    // ⚠️ AND THE BUILDER'S OWN CHUNK IS WARMED HERE, before any test body runs.
    // `vi.resetModules()` above empties the registry, so the first
    // `buildNotePostIt()` of every test would otherwise pay for reading and
    // evaluating `web/rich/chrome.ts` inside the window {@link settled} is
    // waiting in. Doing it here is what the product gets for free from the
    // seven surfaces that import that module statically — see its own note in
    // `web/notePostIt/chrome.ts`.
    await import('../rich/chrome');
  } finally {
    if (options.bodyless === true) {
      document.documentElement.appendChild(body);
    }

    document.addEventListener = docAdd;
    window.addEventListener = winAdd;
  }

  return (window as unknown as { TasksNotePostIt: NotePostItApi }).TasksNotePostIt;
}

/**
 * Let the `/card` chain settle — fetch, envelope, BUILDER, editor, mount.
 *
 * ⚠️ MORE THAN ONE TURN, AND THE REASON IS A REAL `import()`. `buildNotePostIt()`
 * takes `web/rich/chrome.ts` through a dynamic import of its own so that module
 * stays out of the layout entry, and `load()` calls `vi.resetModules()` before
 * every test — so on the first draw after a cold transform that import is not a
 * microtask, it is a module being read and evaluated. One `setTimeout(0)` was
 * enough while the only wait in the chain was a MOCKED `../rich/editor`;
 * against a real one it lost a box perhaps one run in twenty, as "expected 1,
 * got 0" in whichever test happened to draw first. A handful of turns costs
 * nothing and is not a sleep: each resolves the moment the queue is empty.
 */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
}

/** The layer every post-it is drawn into. */
function layer(): HTMLElement {
  return document.querySelector('.tasks-postits') as HTMLElement;
}

/** One post-it on screen, and the parts the tests press. */
function on(id: number): {
  box: HTMLElement;
  bar: HTMLElement;
  title: HTMLElement;
  rename: HTMLInputElement | null;
  shade: HTMLElement;
  close: HTMLElement;
  grip: HTMLElement;
} {
  const box = document.querySelector('[data-postit="' + String(id) + '"]') as HTMLElement;

  return {
    box: box,
    bar: box.querySelector('[data-postit-bar]') as HTMLElement,
    title: box.querySelector('[data-postit-title]') as HTMLElement,
    rename: box.querySelector('[data-postit-rename]'),
    shade: box.querySelector('[data-postit-shade]') as HTMLElement,
    close: box.querySelector('[data-postit-close]') as HTMLElement,
    grip: box.querySelector('[data-postit-resize]') as HTMLElement,
  };
}

/**
 * A pointer event, as a `MouseEvent` carrying a `pointerId`.
 *
 * ⚠️ jsdom HAS NO `PointerEvent` CONSTRUCTOR, and the module reads exactly four
 * things off one: `button`, `clientX`, `clientY` and `pointerId`. A `MouseEvent`
 * dispatched under a pointer type reaches the same listeners and answers the
 * first three; the fourth is defined on.
 *
 * @param node
 * @param type
 * @param over
 */
function pointer(
  node: Element,
  type: string,
  over: { clientX?: number; clientY?: number; button?: number } = {}
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: over.button ?? 0,
    clientX: over.clientX ?? 0,
    clientY: over.clientY ?? 0,
  });

  Object.defineProperty(event, 'pointerId', { value: 1 });
  node.dispatchEvent(event);
}

/** A click, with the browser's own count of the clicks in this run. */
function click(node: Element, detail = 1): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: detail }));
}

/** A key, pressed where the caret is. */
function key(node: Element, name: string): void {
  node.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

/**
 * `onSaved`, called the way live-save calls it.
 *
 * ⚠️ NOT `options.onSaved?.(…)`, WHICH IS WHY THIS EXISTS. Optional-call
 * syntax makes the assertion that follows it pass over a post-it that stopped
 * handing live-save a callback at all: measured, a mutation that dropped it
 * reded two of the four cases below and left the other two green, where the
 * old non-optional call threw in all four. The option has to BE there.
 *
 * @param handle
 * @param answer
 * @param sent
 */
function saved(handle: Handle, answer: Record<string, unknown>, sent: Record<string, unknown>): void {
  const onSaved = handle.options.onSaved;

  expect(onSaved, 'the post-it hands live-save an onSaved to call').toBeTypeOf('function');
  (onSaved as (a: Record<string, unknown>, b: Record<string, unknown>) => void)(answer, sent);
}

/**
 * `say`, called the way live-save calls it — see {@link saved} for why it is
 * not `options.say?.(…)`.
 *
 * @param handle
 * @param message
 * @param bad
 */
function said(handle: Handle, message: string, bad: boolean): void {
  const say = handle.options.say;

  expect(say, 'the post-it hands live-save a say to report through').toBeTypeOf('function');
  (say as (m: string, b: boolean) => void)(message, bad);
}

/**
 * Put the real document into a prerender, or take it out.
 *
 * ⚠️ THE PROPERTY IS ABSENT, NOT FALSE, in every browser without the
 * Prerendering API — `presented.test.ts` states the same thing about the same
 * property, and this file needs it because the post-it's restore is held
 * behind `when()`.
 *
 * @param value
 */
function setPrerendering(value: boolean | undefined): void {
  if (value === undefined) {
    delete (document as unknown as { prerendering?: boolean }).prerendering;

    return;
  }

  Object.defineProperty(document, 'prerendering', { value: value, configurable: true });
}

/** Fire what the browser fires when a speculation becomes the page. */
function activate(): void {
  setPrerendering(false);
  document.dispatchEvent(new Event('prerenderingchange'));
}

/** A note's row on the page underneath, as Home's card draws one. */
function noteRow(id: number, name: string, over: { pinned?: boolean } = {}): HTMLElement {
  const row = document.createElement('div');
  const label = document.createElement('span');

  row.setAttribute('data-note-row', String(id));
  label.className = 'tasks-home-event-title';
  label.textContent = name;

  if (over.pinned === true) {
    const pin = document.createElement('i');

    pin.className = 'tasks-notes-row-pin';
    label.appendChild(pin);
  }

  row.appendChild(label);
  document.body.appendChild(row);

  return row;
}

beforeEach(() => {
  wired.length = 0;
  saves.length = 0;
  asked = [];
  released = [];
  window.localStorage.clear();
  document.body.innerHTML = '';
  delete (window as unknown as { TasksFlash?: unknown }).TasksFlash;
});

afterEach(() => {
  released.forEach((take) => { take(); });
  released = [];
  document.body.innerHTML = '';
  window.localStorage.clear();
  setPrerendering(undefined);
  vi.unstubAllGlobals();
});

// ── Desktop only, and the breakpoint is the notes screen's own ───────────

it("a window at the notes screen's own breakpoint is too narrow for a post-it", async () => {
  expect((await load({ width: 767 })).tooNarrow()).toBe(true);
  expect((await load({ width: 768 })).tooNarrow()).toBe(false);
});

it('the breakpoint is stated once', async () => {
  // ⚠️ AND THE STYLESHEET HALF OF THIS IS IN `tests/js/note-postit-css.test.mjs`
  // — `@media (max-width: 767px) { .tasks-postits { display: none; } }`, read
  // off `resources/css/app.css` as text. It cannot be read here: vitest's `css`
  // option is `false`, so a `?raw` import of a stylesheet answers with the
  // empty string and every rule matched against it would pass over nothing.
  expect((await load()).PHONE).toBe(767);
});

it('the box is drawn from the body and the names and notes the card carries, never a server string', async () => {
  const answer = card(12, { canWrite: false });
  answer.note = { body: 'Ask <@3> about [[Rota]]', prose: { people: { 3: 'Ana' }, wiki: { rota: 7 }, unknown: 'unknown' } };
  await load({ store: { 12: { x: 10, y: 10, open: true } }, cards: { 12: answer } });
  await settled();

  const read = document.querySelector('.tasks-postit-read')?.innerHTML ?? '';

  expect(read).toContain('@Ana');
  expect(read).toMatch(/<a [^>]*>Rota<\/a>/);
});

// ── What survives a reload, and what does not ────────────────────────────

it('only the post-its that were up are put back', async () => {
  await load({
    store: {
      12: { x: 10, y: 10, open: true },
      13: { x: 20, y: 20, open: false },
      14: { x: 30, y: 30 },
    },
  });

  await settled();

  expect(asked).toEqual(['/notes/12/card?prose=1']);
});

it('they come back in one order however the store was written', async () => {
  await load({
    store: {
      40: { x: 1, y: 1, open: true },
      7: { x: 2, y: 2, open: true },
      19: { x: 3, y: 3, open: true },
      // ⚠️ THE LAST TWO ARE WHAT MAKE THE `.sort()` BITE, AND THEY ARE NOT
      // DECORATION. A key that is a canonical integer in [0, 2^32-2] is an
      // ARRAY INDEX, and an object hands those back ascending however they
      // were written — so `40, 7, 19` alone comes out `7, 19, 40` with the
      // sort deleted, and this assertion passes over a module that does not
      // sort at all (measured: deleting it left the file 45/45 green).
      //
      // ⚠️ AND IDS THIS BIG ARE ORDINARY HERE, not a contrivance: the schema
      // is `bigint` identity keys, and JavaScript stops treating an integer
      // string as an index at 2^32-1 — which is exactly where object key
      // order stops being ascending and becomes insertion order. Written
      // larger-first, so ascending and insertion disagree.
      4294967296: { x: 4, y: 4, open: true },
      4294967295: { x: 5, y: 5, open: true },
    },
  });

  await settled();

  // ⚠️ ASCENDING, SO THE STACK IS THE SAME ON EVERY PAGE. Four post-its whose
  // front-to-back order changed on every navigation would be the page
  // rearranging somebody's desk behind their back.
  expect(asked).toEqual([
    '/notes/7/card?prose=1', '/notes/19/card?prose=1', '/notes/40/card?prose=1',
    '/notes/4294967295/card?prose=1', '/notes/4294967296/card?prose=1',
  ]);
});

it('nothing is restored onto a window too narrow to have opened one', async () => {
  await load({ width: 500, store: { 12: { x: 10, y: 10, open: true } } });
  await settled();

  expect(asked).toEqual([]);
});

it('a store this browser cannot read is a reader who has never opened one', async () => {
  const postit = await load({ store: null });

  expect(postit.remembered()).toEqual({});

  postit.restore();
  await settled();

  expect(asked).toEqual([]);
});

// ⚠️ THIS IS ABOUT THE WHOLE PRODUCT, NOT ABOUT ONE POST-IT. `restore()` runs
// at MODULE SCOPE, in `pages/app-layouts-admin-3.js`, which is the LAYOUT — and
// `web/noteMenu` is imported after it. A throw here does not cost a post-it, it
// costs every module below this one in that entry, on every page, for as long
// as this browser keeps the malformed store. `null !== undefined` is true, so
// `{"42":null}` walked straight into `spot.open`.
it('one unreadable entry costs a post-it, never the page', async () => {
  const postit = await load({
    store: {
      42: null,
      43: 'moved to the other screen',
      44: 7,
      45: ['x', 'y'],
      7: { x: 20, y: 20, open: true },
    } as unknown as Record<string, unknown>,
  });

  await settled();

  // The good one is back, and it is the only request that went out.
  expect(asked).toEqual(['/notes/7/card?prose=1']);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(1);

  // ⚠️ AND THE MODULE IS ALIVE AFTERWARDS, which is the half that matters:
  // `load()` awaits the import, so a throw at module scope would have failed
  // this test before it ever reached an assertion — but the published API
  // being whole is what `web/noteMenu.ts` asks for a moment later.
  expect(typeof postit.show).toBe('function');
  expect(postit.remembered()).toEqual({ 7: { x: 20, y: 20, open: true } });
});

// ⚠️ THE PRODUCT PRERENDERS. `tasks/layouts/admin.blade.php` ships speculation
// rules at `eagerness: moderate`, so every link the pointer settles on builds a
// REAL document that runs this file. Restoring there fires one `/card` per
// remembered post-it, each rendering a whole rich editor server-side, for a page
// thrown away untouched if the reader never clicks — `web/presented.ts`'s own
// docblock costs it at twelve for four post-its and three hovers.
//
// ⚠️ AND IT IS `when()` RATHER THAN `document.prerendering`: a prerendered page
// that IS activated has to put them back after all. Skipping outright would lose
// the post-its on exactly the navigation that wanted them.
it('a prerendered page fetches nothing, and puts them back when it is activated', async () => {
  setPrerendering(true);

  const postit = await load({ store: { 12: { x: 10, y: 10, open: true } } });

  await settled();

  expect(asked, 'a document nobody has seen must not spend a request').toEqual([]);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);
  expect(typeof postit.show).toBe('function');

  activate();
  await settled();

  expect(asked, 'and the page the reader DID ask for gets its desk back').toEqual(['/notes/12/card?prose=1']);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(1);
});

// ── One post-it per note ─────────────────────────────────────────────────

it('a second press inside the round trip does not ask twice', async () => {
  let settle: ((answer: unknown) => void) | null = null;
  const postit = await load({
    fetching: (): Promise<unknown> => new Promise((resolve) => { settle = resolve as typeof settle; }),
  });

  postit.show(12);
  postit.show(12);

  // ⚠️ `open` IS NOT ENOUGH ON ITS OWN: a note is only in it once its answer is
  // back, so two presses inside that window would both fetch and both draw —
  // two boxes of one note, each saving itself on a pause, racing over one row.
  expect(asked).toEqual(['/notes/12/card?prose=1']);

  // An answer that says it worked and is not a whole panel, so nothing is
  // drawn: `cardFrom()` refuses a shape it cannot build a box from.
  (settle as unknown as (answer: unknown) => void)(answering({ success: true }));
  await settled();

  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);

  // And once it has settled the note can be asked for again — a refusal must
  // not make it unopenable for the life of the page.
  postit.show(12);
  expect(asked).toEqual(['/notes/12/card?prose=1', '/notes/12/card?prose=1']);
});

// ── A note that is not coming back ───────────────────────────────────────

it('a refused restore is forgotten rather than asked for on every page', async () => {
  await load({
    store: { 12: { x: 10, y: 10, open: true } },
    fetching: (): Promise<unknown> => Promise.reject(new Error('Not found')),
  });

  await settled();

  // ⚠️ DELETED, NOT MERELY LOWERED. The note is gone or the board is no longer
  // this reader's; left in the store it would 404 on every page in the product
  // for as long as this browser keeps its site data.
  expect(stored()).toEqual({});
});

it('a refused restore says nothing at all, and a refused press says it now', async () => {
  // ⚠️ THE DEFECT THIS PORT FIXED, AND NOTHING COVERED IT IN EITHER FILE. The
  // vanilla module called `window.TasksFlash.set` here, which
  // `web/chrome/flashStore.ts` binds to `queueFlashForNextLoad`: it writes the
  // sentence to `sessionStorage` for the NEXT document. Nothing navigates on
  // this path — a reader pressed a note, the fetch refused, no post-it appeared
  // — so the explanation surfaced on whatever page they happened to load next,
  // attached to nothing, or never at all on a session that keeps one document
  // up. `say` is `showFlash`, which draws it now.
  const flash = { say: vi.fn(), set: vi.fn() };

  (window as unknown as { TasksFlash: unknown }).TasksFlash = flash;

  const postit = await load({
    store: { 12: { x: 10, y: 10, open: true } },
    fetching: (): Promise<unknown> => Promise.reject(new Error('Could not open that note')),
  });

  await settled();

  // Nobody pressed anything, so nobody is owed an error.
  expect(flash.say).not.toHaveBeenCalled();
  expect(stored()).toEqual({});

  postit.show(13);
  await settled();

  expect(flash.say).toHaveBeenCalledWith('Could not open that note', 'danger', {
    pos: 'bottom-center',
    timeout: 5000,
  });
  expect(flash.set).not.toHaveBeenCalled();
});

it('a refusal with nothing to say falls back to the product\'s own sentence', async () => {
  const flash = { say: vi.fn(), set: vi.fn() };

  (window as unknown as { TasksFlash: unknown }).TasksFlash = flash;

  const postit = await load({
    // The envelope reader's own answer to a body it could not parse: an empty
    // reason, which is the caller's cue to say something of its own.
    fetching: (): Promise<unknown> => Promise.resolve(answering({ success: false })),
  });

  postit.show(14);
  await settled();

  // `web/t.ts` answers a miss WITH THE KEY and takes no fallback argument,
  // which is why this reads as it does outside a browser that loaded a locale.
  // ⚠️ THE OPTIONS ARE PART OF THE ASSERTION, not decoration.
  // `web/chrome/flashStore.ts:632-641` requires `pos` and `timeout` at every
  // call site because the shim's own defaults disagree with the ones
  // `UIkit.notification` would apply, so a call that names neither is picking
  // a table by accident. Pinning them here is what stops that regressing.
  expect(flash.say).toHaveBeenCalledWith('postit_failed', 'danger', {
    pos: 'bottom-center',
    timeout: 5000,
  });
});

// ⚠️ THE OTHER HALF OF `readAnswer`, AND IT HAD NO WITNESS HERE. The envelope
// half is asked above — "a body that parsed still has to SAY it worked" — but
// the PARSE-CATCH was not: a hand-rolled reader that keeps the envelope check
// and drops `.catch(() => null)` left the whole product's suite green, with
// `readAnswer` imported and never called. The case is a 502 from a proxy
// restarting mid-deploy, which answers with an HTML page; what the reader must
// not be shown is the parser's own `Unexpected token '<'`. This is
// `noteMenu.test.ts`'s question, asked of the other reader of that function.
it("an unreadable body is no reason at all, and the reader gets this file's own sentence", async () => {
  const flash = { say: vi.fn(), set: vi.fn() };

  (window as unknown as { TasksFlash: unknown }).TasksFlash = flash;

  const postit = await load({
    fetching: (): Promise<unknown> => Promise.resolve({
      json: (): Promise<unknown> => Promise.reject(new SyntaxError("Unexpected token '<'")),
    }),
  });

  postit.show(15);
  await settled();

  expect(flash.say).toHaveBeenCalledWith('postit_failed', 'danger', {
    pos: 'bottom-center',
    timeout: 5000,
  });

  // ⚠️ AND THE PARSER'S SENTENCE REACHES NOBODY. Without the catch this is
  // what a reader who pressed a note is told the product's problem is.
  expect(flash.say).not.toHaveBeenCalledWith(
    expect.stringContaining('Unexpected token'),
    expect.anything(),
    expect.anything()
  );
});

// ── Closing one, and what it leaves behind ───────────────────────────────

it('closing a post-it takes it down and keeps where it was', async () => {
  const postit = await load({ store: { 12: { x: 240, y: 96, shaded: true, open: true } } });

  postit.lower(12);

  // ⚠️ THE SPOT SURVIVES. Somebody who dragged a note to the corner of their
  // second screen means it about that note, not about that session.
  expect(stored()['12']).toEqual({ x: 240, y: 96, shaded: true, open: false });
});

it('lowering something the store has never heard of writes nothing', async () => {
  const postit = await load({ store: { 12: { x: 1, y: 1, open: true } } });

  postit.lower(99);

  expect(stored()).toEqual({ 12: { x: 1, y: 1, open: true } });
});

it('forgetting something the store has never heard of writes nothing', async () => {
  const postit = await load({ store: { 12: { x: 1, y: 1, open: true } } });

  postit.forget(99);

  expect(stored()).toEqual({ 12: { x: 1, y: 1, open: true } });
});

// ── Sizing, and what it does and does not write down ─────────────────────
//
// ⚠️ ALL THREE OF THESE WERE SOURCE-TEXT REGEXES. They matched five literal
// lines of the vanilla file and could not be carried over as text; each is
// driven through the grip or the roll-up button here instead, which is the
// question they were standing in for.

it('a size is only written down once somebody has set one', async () => {
  const postit = await load();

  postit.show(7);
  await settled();

  const box = on(7).box;

  // ⚠️ A BOX NOBODY DRAGGED THE CORNER OF IS CONTENT-SIZED. Recording whatever
  // it happens to measure today would freeze it at the length of the note as it
  // is now, so the next paragraph would open behind a scrollbar instead of
  // making the box taller.
  expect(stored()['7']).not.toHaveProperty('w');
  expect(stored()['7']).not.toHaveProperty('h');

  pointer(on(7).grip, 'pointerdown', { clientX: 320, clientY: 200 });
  pointer(on(7).grip, 'pointermove', { clientX: 620, clientY: 500 });
  pointer(on(7).grip, 'pointerup', { clientX: 620, clientY: 500 });

  expect(box.classList.contains('is-sized')).toBe(true);
  expect(stored()['7'].w).toBe(620);
  expect(stored()['7'].h).toBe(500);
});

it('a size is clamped to the window as well as to a floor', async () => {
  const postit = await load({ width: 1280, height: 900 });

  postit.show(7);
  await settled();

  const box = on(7).box;

  // A box dragged wider than the screen is one whose grip has just left it,
  // with nothing to grab and no way back short of clearing the store.
  pointer(on(7).grip, 'pointerdown', { clientX: 320, clientY: 200 });
  pointer(on(7).grip, 'pointermove', { clientX: 4000, clientY: 4000 });

  // The box's top-left is (96, 96), where the cascade dealt the first one.
  //
  // ⚠️ THE MARGIN IS TAKEN FROM `web/float.ts`, NOT WRITTEN OUT. Pinned as the
  // literal `1176px` this said 1280 − 96 − 8 and meant 8 — so the day the
  // shared margin moved, the post-it would silently keep its own 8 and only
  // `float.test.ts` would red. The number here now comes from the same place
  // the module's does. (That is the cheap half; that the module READS it
  // rather than repeating its value is asked below, by giving it a different
  // one.)
  expect(box.style.width).toBe(String(1280 - 96 - EDGE) + 'px');
  expect(box.style.height).toBe(String(900 - 96 - EDGE) + 'px');

  // And the floor, which is what stops a box being dragged into a 20px square
  // its reader then has to find the corner of again.
  pointer(on(7).grip, 'pointermove', { clientX: 10, clientY: 10 });

  expect(box.style.width).toBe('220px');
  expect(box.style.height).toBe('120px');
});

// ⚠️ THE ONLY WAY TO WATCH A CONSTANT TRAVEL IS TO CHANGE IT. `EDGE` is 8 and
// the module's own arithmetic would be identical if somebody replaced the
// import with the literal — no behavioural assertion anywhere could tell them
// apart, and neither could `float.test.ts`, which reads the import STATEMENT
// and would see nothing at all. What was at stake when this was one literal
// per caller is exactly what it is now: a dragged box and a resized one
// landing on different edges.
it('the margin a resize is clamped to is the shared one, and not a copy of its value', async () => {
  const real = await vi.importActual<typeof import('../float')>('../float');

  // A number nothing else in the tree could have produced.
  vi.doMock('../float', () => ({ ...real, EDGE: 37 }));

  try {
    const postit = await load({ width: 1280, height: 900 });

    postit.show(9);
    await settled();

    const box = on(9).box;

    pointer(on(9).grip, 'pointerdown', { clientX: 320, clientY: 200 });
    pointer(on(9).grip, 'pointermove', { clientX: 4000, clientY: 4000 });

    expect(box.style.width).toBe(String(1280 - 96 - 37) + 'px');
    expect(box.style.height).toBe(String(900 - 96 - 37) + 'px');
  } finally {
    vi.doUnmock('../float');
    vi.resetModules();
  }
});

// ⚠️ A SOURCE GUARD, AND THE ONLY KIND THIS ONE CAN HAVE. jsdom's CSSOM parses
// a length before it stores it and silently drops what it cannot parse, so
// `box.style.height = 'px'` reads back as the empty string and NO assertion
// against a real document can tell it from "nothing was written". The old
// harness's `el()` was a plain object, where the string stuck; that is what
// went when the DOM became real. Measured: rewriting the branch below as
// `else { box.style.height = (tall ?? '') + 'px'; }` left the file 45/45 green.
it('the height is put back from an attribute that is there, never defaulted', () => {
  // ⚠️ COMMENTS OFF FIRST, AND THAT IS NOT A DETAIL. `shade()`'s own note
  // QUOTES the broken form in order to forbid it, so a sweep over the raw file
  // finds the defect in the sentence explaining why it is a defect — the same
  // way `var(--token)` inside a comment reds the Tier A portability guard.
  const code = withoutComments(notePostItSource);

  // ⚠️ `(attr || '') + 'px'` READS AS A FALLBACK AND IS NOT ONE. With the
  // attribute gone it assigns the string "px", which is not a length, so the
  // browser discards the declaration and the box keeps whatever height rolling
  // it up left behind — the very defect the comment above that branch names.
  // Nothing to put back is a reason to leave the height alone, not to write a
  // broken one.
  expect(code).toMatch(/\} else if \(tall\) \{\n\s*box\.style\.height = tall \+ 'px';\n\s*\}/);

  // And no defaulted length anywhere in the module, however it is spelled.
  expect(code).not.toMatch(/(?:\|\||\?\?)\s*''\s*\)?\s*\+\s*'px'/);

  // ⚠️ THE PREMISE. Both assertions above are about text, and a `withoutComments`
  // that had quietly stopped returning the module would satisfy the second one
  // for nothing.
  expect(code).toContain("box.style.height = '';");
});

it('rolling a sized post-it up leaves the bar, not an empty rectangle', async () => {
  const postit = await load();

  postit.show(7);
  await settled();

  const parts = on(7);

  pointer(parts.grip, 'pointerdown', { clientX: 320, clientY: 200 });
  pointer(parts.grip, 'pointermove', { clientX: 560, clientY: 420 });
  pointer(parts.grip, 'pointerup', { clientX: 560, clientY: 420 });

  expect(parts.box.getAttribute('data-postit-height')).toBe('420');

  click(parts.shade);

  // ⚠️ THE STYLESHEET HIDES THE PANEL; AN INLINE HEIGHT WOULD HOLD THE BOX OPEN
  // AROUND IT — a 419px empty yellow rectangle with a title bar on top. So the
  // height comes off when it rolls up and goes back from the attribute, which
  // is also what `record()` reads: while it is rolled up, `offsetHeight` IS the
  // bar, and a post-it put away and reopened would come back 24px tall for ever.
  expect(parts.box.style.height).toBe('');
  expect(parts.box.getAttribute('data-postit-height')).toBe('420');
  expect(stored()['7'].h).toBe(420);

  click(parts.shade);

  expect(parts.box.style.height).toBe('420px');
});

// ── The window resize handler, where three of the defects lived ───────────

it('resizing the window does not shrink a rolled-up post-it', async () => {
  const postit = await load();

  postit.show(7);
  await settled();

  const parts = on(7);

  // Sized by hand, then rolled up — which takes the inline height off.
  parts.box.classList.add('is-sized');
  parts.box.style.width = '560px';
  parts.box.style.height = '420px';
  parts.box.setAttribute('data-postit-height', '420');
  click(parts.shade);

  expect(parts.box.style.height).toBe('');

  window.dispatchEvent(new Event('resize'));

  // ⚠️ THE HEIGHT SURVIVES. Measured off the box while it is rolled up,
  // `offsetHeight` is the 24px title bar, so the clamp used to write the 120px
  // floor onto the attribute — losing the 420 for good — and put an inline
  // height under a hidden panel, which is an empty rectangle.
  expect(parts.box.getAttribute('data-postit-height')).toBe('420');
  expect(parts.box.style.height).toBe('');
});

it('a post-it under a hidden layer is left exactly where it was', async () => {
  const postit = await load();

  postit.show(9);
  await settled();

  const box = on(9).box;

  box.classList.add('is-sized');
  box.style.width = '560px';
  box.style.height = '420px';
  box.setAttribute('data-postit-height', '420');

  // Below 767px the stylesheet hides the whole layer; everything under it
  // measures zero.
  layer().setAttribute(BURIED, '');
  window.innerWidth = 500;
  window.dispatchEvent(new Event('resize'));

  expect(box.style.width).toBe('560px');
  expect(box.getAttribute('data-postit-height')).toBe('420');
  expect(box.style.left).not.toBe('8px');
});

// ── Raising, which must not move the node ────────────────────────────────

it('raising a post-it restyles it and never re-parents it', async () => {
  const postit = await load();

  postit.show(1);
  postit.show(2);
  await settled();

  const first = on(1).box;
  const second = on(2).box;
  const order = [...layer().children];

  expect([first.style.zIndex, second.style.zIndex]).toEqual(['1', '2']);

  pointer(first, 'pointerdown');

  // ⚠️ THE NODES DID NOT MOVE. Re-appending the box was how this used to work,
  // and re-parenting destroys any selection inside it and cancels the caret
  // placement of the very press that raised it — so clicking into the prose of
  // a post-it that was behind put no caret in it.
  expect([...layer().children]).toEqual(order);
  expect([first.style.zIndex, second.style.zIndex]).toEqual(['2', '1']);
});

it("the running order never climbs into the row menus' layer", async () => {
  const postit = await load();
  const ids = [1, 2, 3];

  ids.forEach((id) => { postit.show(id); });
  await settled();

  // Raise the same one two hundred times: a counter would be at 200 by now.
  for (let round = 0; round < 200; round++) {
    pointer(on(1).box, 'pointerdown');
    pointer(on(2).box, 'pointerdown');
  }

  ids.forEach((id) => {
    expect(Number(on(id).box.style.zIndex)).toBeLessThanOrEqual(ids.length);
  });
});

// ── Closing, rolling up, and what each writes ────────────────────────────

it('closing a post-it lets its save go, and unwires its editor', async () => {
  const postit = await load();

  postit.show(4);
  await settled();

  const box = on(4).box;
  const editor = await import('../editorBox');

  expect(editor.mountEditorBox).toHaveBeenCalledWith(
    box.querySelector('[data-rich]')!.parentElement,
    expect.objectContaining({ boxId: box.querySelector('[data-rich]')!.id, editable: true }),
  );

  click(on(4).close);

  // ⚠️ wire() HANGS A `beforeunload` LISTENER OFF THE DOCUMENT that nothing
  // else can take back — free for a surface that lives as long as the page, a
  // leak for one opened and closed over and over.
  expect(wired[0].stopped).toBe(true);
  // ⚠️ AND THE EDITOR'S OWN DOCUMENT LISTENERS GO THE SAME WAY, three per box.
  expect(unmountEditor).toHaveBeenCalledTimes(1);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);
});

// ⚠️ `delete open[id]` IS THE ONLY WRITER THAT CLEARS THAT MAP, and every other
// step of `shut()` — `settle()`, `flush()`, `stop()`, `unwire()`, `remove()` —
// already reds one or two cases here. That line alone was green on the whole
// suite. Dropped, `show()` finds a stale entry and takes its early exit:
// `raise(held.box); held.box.focus(); return;` on a node that was `remove()`d.
// The note never comes back for the life of the document, no request goes out
// to say why, and the window `resize` handler goes on clamping the detached box
// on every drag of the window edge.
it('a post-it closed and pressed again comes back', async () => {
  const postit = await load();

  postit.show(21);
  await settled();

  expect(document.querySelectorAll('[data-postit]')).toHaveLength(1);

  const first = on(21).box;

  postit.shut(21);

  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);
  expect(first.isConnected).toBe(false);

  postit.show(21);
  await settled();

  // A second round trip, because the panel is the server's to draw — and a
  // second box, connected, which the first no longer is.
  expect(asked).toEqual(['/notes/21/card?prose=1', '/notes/21/card?prose=1']);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(1);
  expect(on(21).box.isConnected).toBe(true);
  expect(on(21).box).not.toBe(first);
});

// ── Renaming from the bar ────────────────────────────────────────────────

it('pressing the heading opens the field, and Enter keeps what was typed', async () => {
  const postit = await load();

  postit.show(21);
  await settled();

  const parts = on(21);
  const field = parts.rename as HTMLInputElement;

  click(parts.title);

  expect(field.hidden).toBe(false);
  expect(parts.title.hidden).toBe(true);
  expect(document.activeElement).toBe(field);

  field.value = 'Cashing up';
  key(field, 'Enter');

  expect(field.hidden).toBe(true);
  expect(parts.title.textContent).toBe('Cashing up');
  // ⚠️ AND THE SAVE CARRIES IT. `update()` takes only the fields it was sent,
  // so a rename that never reached `reading()` is a rename that never happened.
  expect(saves).toEqual([{ title: 'Cashing up', body: 'Count the float.' }]);
  expect(wired).toHaveLength(1);
});

it('what is being typed is not what is being saved', async () => {
  const postit = await load();

  postit.show(22);
  await settled();

  const parts = on(22);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = 'Cash';

  // ⚠️ A BODY PAUSE LANDING MID-RENAME MUST NOT WRITE HALF A HEADING. The
  // debounce fires on its own clock, and the reader is three letters into a
  // word — so `reading()` answers with the name they have COMMITTED.
  expect(wired[0].options.reading()).toEqual({ title: 'Runbook', body: 'Count the float.' });
});

// ⚠️ EVERY OTHER CASE IN THIS FILE READS THOSE OPTIONS THROUGH A FAKE HANDLE
// THAT ACCEPTS ANYTHING. `wire()` is mocked at the top — it has to be, or each
// test hangs a `beforeunload` listener and starts a 1,200 ms clock — so nothing
// joins the object `saving()` builds to the function that has to run it.
// Rename one key (`reading` → `read`), or slip in a `wait`, and this file stays
// green, `liveSave.test.ts` stays green, and the post-it saves nothing. The old
// `loadLive()` had the same hole with a no-op `schedule()`.
//
// ⚠️ SO THE REAL ONE IS HANDED THE REAL OBJECT, ONCE. What it proves is that
// the shape fits: `url`, `reading`, `say` and `words` are all read by `wire()`
// itself, and a POST that carries what the reader typed is the only thing that
// can come out the other end. `readAnswer` is already covered this way — this
// follows it.
it('the options it builds are ones the real live-save can actually run', async () => {
  const real = await vi.importActual<typeof import('../liveSave')>('../liveSave');
  const postit = await load();

  postit.show(41);
  await settled();

  const parts = on(41);
  const sent: Array<[string, RequestInit]> = [];

  globalThis.fetch = ((url: string, init: RequestInit): Promise<unknown> => {
    sent.push([url, init]);

    return Promise.resolve(answering({ success: true, title: 'Runbook' }));
  }) as unknown as typeof fetch;

  // ⚠️ AFTER THIS LINE THE PROSE MOVES, NOT BEFORE IT: `wire()` seeds `kept`
  // from `reading()` as it runs, and a change made first would already be
  // "what the server holds".
  const live = real.wire(wired[0].options);

  (document.getElementById('tasks-postit-body-41') as HTMLTextAreaElement).value = 'Counted twice.';

  live.flush();

  // The sentence live-save reports through the caller's own `say` and `words`,
  // in the line the panel draws for it.
  expect(parts.box.querySelector('[data-postit-state]')?.textContent).toBe('saving');

  await settled();
  live.stop();

  expect(sent).toHaveLength(1);
  expect(sent[0][0]).toBe('/notes/41/update');
  expect(sent[0][1].method).toBe('POST');
  // ⚠️ THE PROSE AND NOTHING ELSE. `changed()` sends a key only once it moves,
  // and the shelf and the labels are kept off this panel by never being in
  // `reading()` — `update()` takes only the fields it was sent.
  // ⚠️ AND THE BASE: the body this card last knew the server held (notes D2).
  expect(JSON.parse(String(sent[0][1].body))).toEqual({
    body: 'Counted twice.',
    base: { body: 'Count the float.' },
  });
  expect(parts.box.querySelector('[data-postit-state]')?.textContent).toBe('saved');
});

// ⚠️ A STALE BASE FORKS (notes D2): the answer is the copy, and the card follows
// it — id, save address, title — so the next pause writes the copy, never the
// note somebody else just saved.
it('a forked answer re-targets the card, and the next save goes to the copy', async () => {
  const real = await vi.importActual<typeof import('../liveSave')>('../liveSave');
  const postit = await load();

  postit.show(41);
  await settled();

  const parts = on(41);
  const sent: Array<[string, RequestInit]> = [];
  const said: string[] = [];

  (window as unknown as { TasksFlash: unknown }).TasksFlash = { say: (message: string) => said.push(message) };
  globalThis.fetch = ((url: string, init: RequestInit): Promise<unknown> => {
    sent.push([url, init]);

    return Promise.resolve(answering(sent.length === 1
      ? { success: true, note_id: 77, title: 'Runbook (B’s version)', forked_from: 41, notice: 'Forked.' }
      : { success: true, note_id: 77, title: 'Runbook (B’s version)' }));
  }) as unknown as typeof fetch;

  const live = real.wire(wired[0].options);
  const field = document.getElementById('tasks-postit-body-41') as HTMLTextAreaElement;

  field.value = 'Mine.';
  await live.flush();
  field.value = 'Mine, more.';
  await live.flush();
  live.stop();
  delete (window as unknown as { TasksFlash?: unknown }).TasksFlash;

  expect(sent.map((one) => one[0])).toEqual(['/notes/41/update', '/notes/77/update']);
  // `toMatchObject`: the card settles the new title on ITS handle (the harness's
  // fake), not on this second real wire, so `title` may ride here.
  expect(JSON.parse(String(sent[1][1].body))).toMatchObject({ body: 'Mine, more.', base: { body: 'Mine.' } });
  expect(parts.box.getAttribute('data-postit')).toBe('77');
  expect(parts.box.querySelector('[data-postit-title]')?.textContent).toBe('Runbook (B’s version)');
  expect(said).toEqual(['Forked.']);
});

// ⚠️ A PICK SAVES AT ONCE, NOT ON A PAUSE — `flush()`, never `schedule()`.
// The fake handle's `flush()` (above) records `options.reading()`, so this is
// the same technique the rename test above uses for `title`.
it('the colour picker flips the attribute, closes itself and saves at once', async () => {
  const postit = await load({ cards: { 41: card(41, { postitColour: 'pink', defaultPostitColour: 'blue' }) } });

  postit.show(41);
  await settled();

  const box = document.querySelector('[data-postit="41"]') as HTMLElement;
  const toggle = box.querySelector('[data-postit-colour-toggle]') as HTMLElement;
  const menu = box.querySelector('[data-postit-colours]') as HTMLElement;

  expect(box.getAttribute('data-postit-colour')).toBe('pink');
  expect(menu.hidden).toBe(true);

  toggle.click();
  expect(menu.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');

  const green = menu.querySelector('[data-postit-colour-option][data-value="green"]') as HTMLElement;

  green.click();

  expect(box.getAttribute('data-postit-colour')).toBe('green');
  expect(box.getAttribute('data-postit-colour-raw')).toBe('green');
  expect(menu.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(green.getAttribute('aria-pressed')).toBe('true');
  expect(saves.at(-1)).toEqual(expect.objectContaining({ postit_colour: 'green' }));

  // "Use my default" (the reader's own) clears the note's OWN colour.
  toggle.click();
  (menu.querySelector('[data-postit-colour-option][data-value=""]') as HTMLElement).click();

  expect(box.getAttribute('data-postit-colour')).toBe('blue');
  expect(box.hasAttribute('data-postit-colour-raw')).toBe(false);
  expect(saves.at(-1)).toEqual(expect.objectContaining({ postit_colour: null }));
});

it('an ordinary title/body save never carries postit_colour', async () => {
  const postit = await load({ cards: { 41: card(41, { postitColour: 'pink', defaultPostitColour: 'blue' }) } });

  postit.show(41);
  await settled();

  // ⚠️ THE REGRESSION THIS FILE'S OWN RENAME TESTS ALREADY CATCH — see e.g.
  // "the options it builds are ones the real live-save can actually run"
  // below, which asserts `reading()` is EXACTLY `{title, body}`. This is the
  // same fact stated directly against a note that HAS a colour: a colour
  // is a discrete pick, sent once, never restated on a save nothing asked it
  // to carry.
  expect(wired[0].options.reading()).not.toHaveProperty('postit_colour');
});

it('a refused colour pick reverts the attribute and the checked option', async () => {
  const postit = await load({ cards: { 41: card(41, { postitColour: null, defaultPostitColour: 'yellow' }) } });

  postit.show(41);
  await settled();

  const box = document.querySelector('[data-postit="41"]') as HTMLElement;
  const toggle = box.querySelector('[data-postit-colour-toggle]') as HTMLElement;
  const menu = box.querySelector('[data-postit-colours]') as HTMLElement;

  toggle.click();
  (menu.querySelector('[data-postit-colour-option][data-value="pink"]') as HTMLElement).click();

  expect(box.getAttribute('data-postit-colour')).toBe('pink');

  // ⚠️ `say()` DIRECTLY, THE WAY THE MOCKED `wire()` NEVER CALLS IT — the
  // fake handle's `flush()` (this file's own `makeHandle`) only records
  // `reading()`, so a real refusal is simulated the way this suite already
  // simulates `onSaved` elsewhere: through the captured `options` object
  // `saving()` built, which is `wireLiveSave`'s real contract regardless of
  // which `wire()` runs it.
  wired[0].options.say!('That did not save.', true);

  expect(box.getAttribute('data-postit-colour')).toBe(null);
  expect(box.hasAttribute('data-postit-colour-raw')).toBe(false);
  expect(menu.querySelector('[data-postit-colour-option][data-value="pink"]')?.getAttribute('aria-pressed')).toBe('false');
  expect(menu.querySelector('[data-postit-colour-option][data-value=""]')?.getAttribute('aria-pressed')).toBe('true');

  // And the revert does not repeat itself: reading() is back to normal.
  expect(wired[0].options.reading()).not.toHaveProperty('postit_colour');
});

// ⚠️ AND THE PAUSE IS LIVE-SAVE'S, NOT ONE THIS PANEL CHOSE. `saving()` passes
// no `wait`, deliberately — the debounce, the single-flight rule and the
// keepalive budget are one surface's to own for the whole product. A `wait: 0`
// slipped into those options makes every keystroke in a note a request, and
// nothing anywhere would have said so: the mocked handle's `schedule()` is a
// no-op, so the option is never read by anything that could disagree with it.
it('the pause before a save is the shared one, not a number this panel picked', async () => {
  const real = await vi.importActual<typeof import('../liveSave')>('../liveSave');
  const postit = await load();

  postit.show(42);
  await settled();

  const sent: string[] = [];

  globalThis.fetch = ((url: string): Promise<unknown> => {
    sent.push(url);

    return Promise.resolve(answering({ success: true, title: 'Runbook' }));
  }) as unknown as typeof fetch;

  vi.useFakeTimers();

  const live = real.wire(wired[0].options);

  try {
    (document.getElementById('tasks-postit-body-42') as HTMLTextAreaElement).value = 'Counted twice.';

    live.schedule();

    vi.advanceTimersByTime(real.WAIT - 1);

    expect(sent, 'a reader who is still typing has not finished a sentence').toEqual([]);

    vi.advanceTimersByTime(1);

    expect(sent).toEqual(['/notes/42/update']);
  } finally {
    live.stop();
    vi.useRealTimers();
  }
});

it('Escape takes the edit back and leaves the post-it up', async () => {
  const postit = await load();

  postit.show(23);
  await settled();

  const parts = on(23);
  const field = parts.rename as HTMLInputElement;

  click(parts.title);
  field.value = 'Wrong';
  key(field, 'Escape');

  expect(field.hidden).toBe(true);
  expect(parts.title.textContent).toBe('Runbook');
  expect(field.value).toBe('Runbook');
  expect(saves).toEqual([]);
  // ⚠️ AND THE KEY DID NOT REACH THE DOCUMENT, whose Escape closes the panel:
  // the key that takes back an edit would have taken the note off the screen.
  expect(layer().children).toHaveLength(1);
});

// ⚠️ THE RULE HAS TWO WRITERS AND THIS TEST CANNOT TELL THEM APART, WHICH IS
// SAID OUT LOUD BECAUSE A GREEN TEST BESIDE A REDUNDANT LINE IS EXACTLY WHERE A
// FALSE CLEAN LIVES. Escape assigns `heading.title` to the field before hiding
// it AND `openField()` seeds the field from `heading.title` on the way back in
// — so deleting either one on its own leaves this green. There is no reachable
// state where only one of them is standing: every path that hides the field
// either assigns it (Escape, `Rename.restore()`) or commits what is in it into
// the heading (`commit()`, on Enter and on blur). What is asserted here is the
// rule the reader experiences; the module's own note at `openField()` says
// which line owns it.
it('re-opening the field offers the committed name, not the abandoned one', async () => {
  const postit = await load();

  postit.show(24);
  await settled();

  const parts = on(24);
  const field = parts.rename as HTMLInputElement;

  click(parts.title);
  field.value = 'Wrong';
  key(field, 'Escape');
  click(parts.title);

  expect(field.value).toBe('Runbook');
});

it('a mouse press on the heading opens the field, capture and all', async () => {
  const postit = await load();

  postit.show(31);
  await settled();

  const parts = on(31);

  // ⚠️ THE PATH A MOUSE ACTUALLY TAKES, which is not the click. The bar takes
  // pointer capture on pointerdown, so the browser retargets the click to the
  // BAR — a suite that only fired `click` on the heading proved nothing about
  // the press, and the rename was unopenable by mouse for a whole commit.
  pointer(parts.title, 'pointerdown');
  pointer(parts.bar, 'pointerup');

  expect((parts.rename as HTMLInputElement).hidden).toBe(false);
  expect((parts.rename as HTMLInputElement).value).toBe('Runbook');
});

it('a press that wobbled two pixels is still a press', async () => {
  const postit = await load();

  postit.show(37);
  await settled();

  const parts = on(37);

  // ⚠️ THE GAP THE OLD SUITE HAD, FOUND BY BREAKING `SLOP` AND WATCHING
  // NOTHING GO RED. `tests/js/tasks-note-postit.test.mjs` had a press with no
  // `pointermove` at all and a drag of 160px, so the THRESHOLD between them was
  // never asked about: marking the box on the first move — which is what a
  // three-line simplification here does — makes "the box was dragged" true of
  // every ordinary click and stops the rename opening at all. Every real press
  // moves the pointer a pixel or two.
  pointer(parts.title, 'pointerdown', { clientX: 100, clientY: 100 });
  pointer(parts.title, 'pointermove', { clientX: 101, clientY: 102 });
  pointer(parts.bar, 'pointerup', { clientX: 101, clientY: 102 });

  expect(parts.box.hasAttribute('data-postit-moved')).toBe(false);
  expect((parts.rename as HTMLInputElement).hidden).toBe(false);
});

it('sizes a long rename field by its rendered text width', async () => {
  const context = { font: '', measureText: (value: string) => ({ width: value.length * 3 }) };
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as CanvasRenderingContext2D);
  try {
    const postit = await load();
    postit.show(37);
    await settled();
    const parts = on(37);
    pointer(parts.title, 'pointerdown');
    pointer(parts.bar, 'pointerup');
    const field = parts.rename as HTMLInputElement;
    field.value = 'iiiiiiiiiiiiiiiiiiii';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(field.style.width).toBe('68px');
  } finally {
    canvas.mockRestore();
  }
});

it('a press on the colour toggle is not the bar drag', async () => {
  const postit = await load();

  postit.show(38);
  await settled();

  const box = document.querySelector('[data-postit="38"]') as HTMLElement;
  const toggle = box.querySelector('[data-postit-colour-toggle]') as HTMLElement;

  pointer(toggle, 'pointerdown');

  // ⚠️ THE SAME BUG `data-postit-close`/`-shade` ALREADY GUARD AGAINST: the
  // bar's own `pointerdown` listener calls `setPointerCapture()` for anything
  // it does not recognise, and a captured pointer never delivers the `click`
  // the toggle needs to open its menu — a button that visibly depresses and
  // does nothing, in a real browser, every time.
  expect(box.classList.contains('is-moving')).toBe(false);
});

it('a press the browser takes away does not arm the next one', async () => {
  const postit = await load();

  postit.show(32);
  await settled();

  const parts = on(32);

  // Pressed, then cancelled by the OS — a scroll, a lock, a lost capture.
  pointer(parts.title, 'pointerdown');
  pointer(parts.bar, 'pointercancel');

  // ⚠️ AND THE NEXT RELEASE ANYWHERE ON THE BAR IS NOT THAT PRESS. Left
  // latched, pressing Close or the roll-up opened the rename field instead.
  pointer(parts.shade, 'pointerup');

  expect((parts.rename as HTMLInputElement).hidden).toBe(true);
});

it('an answer to an older rename does not overwrite a newer one', async () => {
  const postit = await load();

  postit.show(33);
  await settled();

  const parts = on(33);
  const field = parts.rename as HTMLInputElement;
  const rename = (to: string): void => {
    click(parts.title);
    field.value = to;
    key(field, 'Enter');
  };

  rename('Alpha');
  rename('Beta');

  // The first save's answer lands last. ⚠️ IT IS ABOUT "Alpha", which is no
  // longer what the heading says — applying it walked the newer name off the
  // bar, off every row and out of `kept`, after which the queued save saw no
  // difference and "Beta" was never sent.
  saved(wired[0], { title: 'Alpha' }, { title: 'Alpha' });

  expect(parts.title.textContent).toBe('Beta');
  expect(field.value).toBe('Beta');
  expect(wired[0].settled).toEqual([]);
});

it('a name typed and not committed is kept when the post-it closes', async () => {
  const postit = await load();

  postit.show(34);
  await settled();

  const parts = on(34);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = 'Cashing up';

  // No blur — which is what a press on the ✕ does in WebKit, and the reason
  // the same gesture saved the name in one browser and lost it in another.
  postit.shut(34);

  expect(saves).toEqual([{ title: 'Cashing up', body: 'Count the float.' }]);
});

it('a refused save takes the name back off the bar and the rows', async () => {
  const postit = await load();
  const row = noteRow(35, 'Runbook');

  postit.show(35);
  await settled();

  const parts = on(35);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = 'Cashing up';
  key(parts.rename as HTMLInputElement, 'Enter');

  // live-save reports a failure and leaves `kept` at what the server confirmed.
  expect(wired[0].kept.title).toBe('Runbook');
  said(wired[0], 'Could not save', true);

  expect(parts.title.textContent).toBe('Runbook');
  expect(row.children[0].textContent).toBe('Runbook');
  expect(parts.box.querySelector('[data-postit-state]')?.textContent).toBe('Could not save');
});

it('an emptied heading keeps a name on screen until the server names it', async () => {
  const postit = await load();

  postit.show(36);
  await settled();

  const parts = on(36);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = '';
  key(parts.rename as HTMLInputElement, 'Enter');

  // ⚠️ THE SPAN IS THE PANEL'S ACCESSIBLE NAME AND THE ONLY WAY BACK INTO THE
  // FIELD. Blanked, it collapses to its own padding and the post-it announces
  // itself from the tooltip; the payload is empty, the screen is not.
  expect(parts.title.textContent).toBe('Runbook');
  expect(saves).toEqual([{ title: '', body: 'Count the float.' }]);

  saved(wired[0], { title: 'Untitled note' }, { title: '' });

  expect(parts.title.textContent).toBe('Untitled note');
});

it('a heading dragged is a heading moved, not a heading renamed', async () => {
  const postit = await load();

  postit.show(25);
  await settled();

  const parts = on(25);

  // The bar is the handle and the heading is most of it, so a drag starts on
  // the heading — and the click at the end of one must not open a field.
  pointer(parts.title, 'pointerdown', { clientX: 100, clientY: 100 });
  pointer(parts.title, 'pointermove', { clientX: 260, clientY: 180 });
  pointer(parts.title, 'pointerup', { clientX: 260, clientY: 180 });
  click(parts.title);

  expect((parts.rename as HTMLInputElement).hidden).toBe(true);
});

it('the server has the last word on an emptied heading', async () => {
  const postit = await load();
  const row = noteRow(26, 'Runbook');

  postit.show(26);
  await settled();

  const parts = on(26);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = '';
  key(parts.rename as HTMLInputElement, 'Enter');

  // The service stores an emptied heading as the product's word for one, and it
  // comes back in the answer.
  saved(wired[0], { title: 'Untitled note' }, { title: '' });

  expect(parts.title.textContent).toBe('Untitled note');
  expect((parts.rename as HTMLInputElement).value).toBe('Untitled note');
  expect(wired[0].settled).toEqual([['title', 'Untitled note']]);
  expect(row.children[0].textContent).toBe('Untitled note');
});

it('an answer to a save that was about the prose leaves the heading alone', async () => {
  const postit = await load();

  postit.show(27);
  await settled();

  const parts = on(27);

  // Every pause answers with the title; applying one from a save that carried
  // only the prose would walk a rename made since back to the old name.
  saved(wired[0], { title: 'Runbook' }, { body: 'Count the float.' });

  expect(wired[0].settled).toEqual([]);
  expect(parts.title.textContent).toBe('Runbook');

  // ⚠️ AND IT IS `hasOwnProperty`, NOT `sent.title !== heading.title`, WHICH
  // THE CASE ABOVE CANNOT TELL APART. With a plain payload the two guards give
  // the same answer — `sent.title` is `undefined`, which differs from any
  // heading — so deleting the own-property clause leaves the assertions above
  // green. The clause says something the other one does not: this payload's
  // own title, not one it merely reaches. A `sent` that INHERITS the name is
  // the only state where they disagree, and it is the state the clause is
  // there for — a `shape()` building its payload over a prototype is all it
  // would take.
  const inherited = Object.create({ title: 'Runbook' }) as Record<string, unknown>;

  inherited.body = 'Count the float.';

  saved(wired[0], { title: 'Untitled note' }, inherited);

  expect(wired[0].settled).toEqual([]);
  expect(parts.title.textContent).toBe('Runbook');
});

it('the page underneath stops saying the old name, thumbtack and all', async () => {
  const postit = await load();
  const plain = noteRow(28, 'Runbook');
  const pinned = noteRow(28, 'Runbook', { pinned: true });
  const other = noteRow(29, 'Rota');

  postit.show(28);
  await settled();

  const parts = on(28);

  click(parts.title);
  (parts.rename as HTMLInputElement).value = 'Cashing up';
  key(parts.rename as HTMLInputElement, 'Enter');

  expect(plain.children[0].textContent).toBe('Cashing up');
  expect(pinned.children[0].textContent).toBe('Cashing up');
  // ⚠️ THE THUMBTACK LIVES INSIDE THE HEADING SPAN, so writing the text takes
  // it off — and a pinned note whose marker vanished is a row whose own menu
  // then offers "Pin to the top" about a note that is pinned.
  expect(pinned.children[0].children).toHaveLength(1);
  expect(pinned.children[0].children[0].className).toBe('tasks-notes-row-pin');
  expect(other.children[0].textContent).toBe('Rota');
});

it('a reader who may not write is handed a heading and no field', async () => {
  const postit = await load({ cards: { 30: card(30, { canWrite: false }) } });

  postit.show(30);
  await settled();

  const parts = on(30);

  expect(parts.rename).toBeNull();
  // And no editor either, which is what stops the chunk being fetched at all.
  expect(parts.box.querySelector('[data-rich]')).toBeNull();
  expect(parts.box.textContent).toContain('sola-lettura');

  click(parts.title);

  expect(parts.title.hidden).toBe(false);
});

it('a double press on the roll-up button is one act, not two', async () => {
  const postit = await load();

  postit.show(5);
  await settled();

  const parts = on(5);

  click(parts.shade, 1);
  click(parts.shade, 2);

  // Handled twice it rolled up and straight back down, which reads as a control
  // that does nothing — beside a title bar whose own double-click rolls up.
  expect(parts.box.classList.contains('is-shaded')).toBe(true);
});

it('unrolling a sized post-it with no remembered height writes no CSS at all', async () => {
  const postit = await load();

  postit.show(6);
  await settled();

  const parts = on(6);

  parts.box.classList.add('is-sized');
  click(parts.shade);
  click(parts.shade);

  // ⚠️ `(attr || '') + 'px'` READS AS A FALLBACK AND IS NOT ONE: with nothing to
  // put back it assigns the string "px", which is not a length, so the browser
  // discards the declaration silently.
  expect(parts.box.style.height).not.toBe('px');
});

it('rolling up records the position the box ends up at', async () => {
  const postit = await load({ height: 900 });

  postit.show(8);
  await settled();

  const parts = on(8);

  // Dragged to the foot of the window, where a shorter box clamps differently:
  // 900 - 24 (the bar) - 8 (the margin) is 868, so the clamp has 12px to take.
  parts.box.style.top = '880px';
  click(parts.shade);

  // ⚠️ RECORDED AFTER THE CLAMP. Written first, the store keeps the position the
  // box had a moment ago rather than the one it is at, and the post-it is
  // restored a few pixels from where its reader left it every time.
  expect(parts.box.style.top).toBe('868px');
  expect(stored()['8'].y).toBe(868);
  expect(stored()['8'].shaded).toBe(true);
});

// ── Two editors of one note ──────────────────────────────────────────────

// ⚠️ THE ONE THING TO REFUSE. The notes pane saves on a pause and so does a
// post-it; both of one note are two writers racing over one row, and the loser
// is whichever landed last — so a paragraph typed in the pane is overwritten by
// the prose the post-it was drawn with.

it('a note the pane is already editing gets no post-it', async () => {
  const postit = await load();
  const pane = document.createElement('div');

  pane.setAttribute('data-note-live', '3');
  document.body.appendChild(pane);

  postit.show(3);
  await settled();

  expect(asked).toEqual([]);
  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);
});

it('a post-it already up when the pane claims the note is taken down', async () => {
  const postit = await load();

  postit.show(3);
  await settled();

  expect(document.querySelectorAll('[data-postit]')).toHaveLength(1);

  // The reader now opens that note in the pane and presses the row again.
  const pane = document.createElement('div');

  pane.setAttribute('data-note-live', '3');
  document.body.appendChild(pane);

  postit.show(3);

  expect(document.querySelectorAll('[data-postit]')).toHaveLength(0);
  expect(wired[0].stopped).toBe(true);
});

// ── What the module promises the rest of the product ─────────────────────

it('the whole API is published, and it is the one two other modules read', async () => {
  const postit = await load();

  // ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap.
  expect(Object.keys(postit).sort()).toEqual([
    'PHONE',
    'beingEdited',
    'forget',
    'lower',
    'remembered',
    'restore',
    'show',
    'shut',
    'tooNarrow',
  ]);
});

it('it runs once per document, however many entries import it', async () => {
  // ⚠️ THE GUARD THE SCRIPT OPENED WITH, ASKED AS BEHAVIOUR.
  // `tests/js/tasks-note-postit.test.mjs` used to pin this by reading
  // `if (window.TasksNotePostIt) { return; }` out of the source, which is a
  // sentence an ES module has no way to spell — one evaluation per specifier,
  // however many entries import the file. The rule it stood for is still a
  // rule: everything this module binds is on `document`, so a second copy would
  // open two post-its per press and restore every remembered one twice.
  await load();

  const host = window as unknown as { TasksNotePostIt?: unknown };
  const mine = { show: (): void => { throw new Error('the first copy must stand'); } };

  host.TasksNotePostIt = mine;

  vi.resetModules();
  await import('../notePostIt');

  expect(host.TasksNotePostIt).toBe(mine);
});

it('it publishes itself on a document with no body, and binds nothing', async () => {
  // ⚠️ THE SURVIVING HALF OF `if (!document.body || !window.TasksLiveSave)`.
  // Live-save is a static import now, so the second half of that condition
  // cannot be false and there is nothing left there to guard. The first half is
  // still a real branch, and which side of the guard the publish sits on is the
  // load-bearing part: `web/noteMenu.ts` asks `tooNarrow()` and `beingEdited()`
  // of this object, so the API has to exist on a page where no listener was
  // ever bound.
  const postit = await load({ bodyless: true, store: { 12: { x: 1, y: 1, open: true } } });

  await settled();

  expect(postit.tooNarrow()).toBe(false);
  expect(typeof postit.beingEdited).toBe('function');
  // Nothing bound means nothing restored, which is what `restore()` being
  // inside `bind()` says.
  expect(asked).toEqual([]);
});

/**
 * ⚠️ THE OVERLAY A PRESS CAME FROM IS PUT AWAY, AND NOTHING GUARDED IT UNTIL
 * ROUND 5. `web/notePostIt/index.ts`'s document click listener has always
 * meant to close the box a note row was pressed inside — the search overlay
 * draws note rows too, and leaving it standing over the post-it it just
 * opened hides the answer behind the question.
 *
 * It did that with `link.closest('[uk-modal]')` and `UIkit.modal(over).hide()`,
 * which was right only while the search box WAS a UIkit modal. Round 4b-i
 * made it `SearchOverlayHost.tsx`, which wears `data-piju-overlay` and no
 * `uk-modal` attribute at all — so from that day the `closest()` answered
 * null and the handoff silently stopped happening. A fence that matches
 * nothing throws nothing, and no test in this file ever pressed a row inside
 * an overlay, so the whole suite stayed green over a lost behaviour.
 *
 * Hence this pair, and hence the SECOND one: asserting the new call works is
 * worth little if a bare `[uk-modal]` node would satisfy it too.
 */
it('opening a post-it from inside an overlay puts that overlay away', async () => {
  await load();

  const { openOverlay } = await import('../chrome/overlayInert');

  const root = document.createElement('div');
  root.setAttribute('data-piju-overlay', '');
  document.body.append(root);

  const link = document.createElement('a');
  link.setAttribute('href', '/notes/7');
  link.setAttribute('data-postit-note', '7');
  root.append(link);

  let asked = 0;
  const release = openOverlay(() => { asked += 1; }, root);

  click(link);

  expect(asked).toBe(1);

  release();
  root.remove();
});

it('and a UIkit-era node is not an overlay it knows how to put away', async () => {
  await load();

  const root = document.createElement('div');
  root.setAttribute('uk-modal', '');
  document.body.append(root);

  const link = document.createElement('a');
  link.setAttribute('href', '/notes/7');
  link.setAttribute('data-postit-note', '7');
  root.append(link);

  // Nothing pushed it onto the stack, so there is nothing to ask — the press
  // still opens its post-it, and no error is thrown reaching for a component
  // that was never attached.
  expect(() => { click(link); }).not.toThrow();

  root.remove();
});
