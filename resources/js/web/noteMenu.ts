/**
 * What you can do to a note, from the row it is drawn on.
 *
 * Three things a click cannot do — a click opens the note, which is how a note
 * is edited now — so the menu offers exactly the rest: its labels, its pin, and
 * the bin.
 *
 * ⚠️ TWO WAYS IN, AND THEY ARE NOT THE SAME TWO THE TASK MENU HAS. A task opens
 * its menu on right-click AND on a long press, because a long press on a card
 * means nothing else. On a note it does: the list is draggable, and resources/js/web/drag/helpers.ts
 * serves a 300ms hold as "picking this row up to move it" (see HOLD_MS). A
 * finger therefore has no gesture left to ask for a menu with, which is what
 * the three dots are for — and on a desktop those same dots are how somebody
 * finds out the menu exists at all, since nobody right-clicks a list they have
 * not been told to.
 *
 *   - right-click, which browsers also fire for the Menu key and Shift+F10, so
 *     the keyboard path costs nothing. ⚠️ SUPPRESSED AFTER A TOUCH, because a
 *     long press fires `contextmenu` too on most mobile browsers — which would
 *     open this over a drag the reader has already started.
 *   - the three dots, on any pointer and on Enter or Space.
 *
 * ⚠️ THE ROW IS AN `<a>`, so every press here has to be stopped from following
 * it. That is also why the dots are a `<span role="button">`: a `<button>`
 * inside a link is invalid markup that browsers resolve by dropping one of the
 * two, and which one is not something to depend on.
 *
 * ⚠️ WHAT IT OFFERS IS WHAT THE READER MAY DO — the rule web/menu/row.ts states.
 * The dots are drawn only where `$canWrite`, and every endpoint refuses
 * regardless; this is presentation and must never be the thing enforcing it.
 *
 * ⚠️ AND WHAT IT OFFERS IS NOT ALWAYS ALL FOUR. Home's "Recent notes" card
 * draws these rows too, and it spans every board the reader belongs to — so
 * two of the sections below cannot be drawn there at all: `window.TASKS_NOTE_LABELS`
 * and `window.TASKS_NOTE_FOLDERS` are ONE board's vocabulary, and on a page
 * that is not a board they are empty. Labels would say "this board has no
 * labels yet" about no board in particular, and "Move to" would offer Unfiled
 * and nothing else. A row may therefore declare `data-note-offers` — a token
 * list, the spelling web/menu/row.ts uses for the same job — and a row that
 * declares nothing gets everything, which is the notes tab, unchanged.
 *
 * ⚠️ "OPEN" IS GATED ON A URL INSTEAD, not on a token, and that is not an
 * inconsistency: on the notes tab a click already opens the note, so the row
 * would be a second way to do what pressing the row does. It appears only where
 * the server stamped `data-note-open`, which is the rule every gated row in
 * web/menu/row.ts follows — drawn where the page has something for it, absent
 * where it has not.
 *
 * ⚠️ LABELS REPAINT, PIN AND DELETE RELOAD. A label changes what a row SAYS, so
 * the chips are rewritten from the answer and the page stays where it is. A pin
 * moves the note between the pinned strip and its shelf, and a delete takes the
 * row away — both change which rows exist and in what order, which is the
 * server's arithmetic, not this file's.
 *
 * ── The port ──────────────────────────────────────────────────────────────
 *
 * ⚠️ THE GLOBAL STAYS, PUBLISHED FROM MODULE SCOPE, BECAUSE THE QUICK-SEARCH
 * OVERLAY READS IT. `resources/js/web/chrome/SearchOverlayHost.tsx`'s
 * `menuLabels()` refuses to draw a note result's ⋯ where this menu is not on
 * the page, at the moment the rows are drawn — so the object has to be there,
 * under that name, before any search result exists. (It was
 * `resources/js/web/searchModal.ts:504` until round 4b-i, which is the same
 * read one layer down.) `web/seams.ts`'s `openNoteMenu()` reads the same
 * global rather than importing this file, and nothing else in the product
 * does.
 *
 * ⚠️ AND IT IS LOADED BY A BLADE LAYOUT ENTRY, NOT BY REACT.
 * `resources/js/pages/app-layouts-admin-3.js` imports this module on every
 * document in the product — after `web/liveSave` and after
 * `web/notePostIt/index` (TypeScript since the post-it port),
 * whose order that entry calls the contract — which is why `seams.ts`'s
 * `openNoteMenu()` is not async and why nothing in the React tree imports this
 * file by name.
 *
 * ⚠️ EVERY SENTENCE COMES FROM `web/t.ts`, WHICH IS `PijuT` — the same store
 * `php artisan lang:js` writes and every browser module reads. A miss returns
 * the key, with no English fallback, exactly as `__()` answers on the server;
 * the English these keys resolve to lives in `lang/en/app.php`'s `js` group and
 * nowhere else. ⚠️ AND IT IS READ AT CALL TIME, not frozen at module
 * evaluation. The script this replaces captured `PijuT` into a `var t` as it
 * ran, which on a document where the locale entry had not yet evaluated would
 * have printed keys for the life of the page; `t()` asks each time it is
 * called, which is when a menu is built rather than when the bundle loads.
 */

import { t } from './t';

/**
 * The seams this module comes through, all of them still vanilla.
 *
 * ⚠️ `declare global` RATHER THAN A LOCAL CAST, and the reason is textual as
 * well as typed: `web/__tests__/liveSave.test.ts` and `web/__tests__/float.test.ts`
 * both read THIS FILE as text and look for `window.TasksLiveSave.readAnswer`
 * and `window.TasksFloat.place(box, x, y)` respectively. A `host()` cast would
 * spell those reads `host.TasksLiveSave.…` and both guards would go quietly
 * blind. `chrome/MoreSheet.tsx` and `app/plan/PlanAtHost.tsx` set the idiom;
 * none of the names below is declared anywhere else in the program, which is
 * what TypeScript requires — one `declare global` per global.
 *
 * ⚠️ AND EVERY ONE OF THEM IS OPTIONAL, because every one of them is a separate
 * `<script>`-shaped module that a document could in principle be served
 * without. The script this replaces read four of them unguarded; where the
 * type now forces a branch the branch is named below and says what the runtime
 * guarantee is.
 */
declare global {
  interface Window {
    /** Published at the foot of this file. `web/chrome/SearchOverlayHost.tsx` reads it. */
    TasksNoteMenu?: NoteMenuSeam;
    /** `web/liveSave.ts`'s module-scope publisher — `app-layouts-admin-3.js:15`. */
    TasksLiveSave?: { readAnswer(response: Response): Promise<Record<string, unknown>> };
    /**
     * `web/chrome/flashStore.ts`'s shim for the vanilla callers.
     *
     * ⚠️ IT RETURNS A `boolean`, AND THIS SAID `void` UNTIL THE ROW MENU WAS
     * PORTED. `set` IS `queueFlashForNextLoad` (`flashStore.ts:630`, assigned
     * from `:443`), whose whole point is the answer: "`false` when storage
     * refused it (private browsing, or storage disabled), so the caller can
     * say it here instead". Two callers depend on exactly that —
     * `web/menu/row.ts`'s `leaveSaid()` and `outlive()` both read
     * `!TasksFlash.set(…)` and fall back to a toast — and while this said
     * `void` the typechecker called that guard an error rather than checking
     * it. The third argument was missing for the same reason.
     *
     * ⚠️ AND THIS DECLARATION IS THE PROGRAM'S, NOT THIS FILE'S. It is a
     * `declare global`, so every file that reads `window.TasksFlash` through
     * `Window` gets this shape — which is why being wrong here was invisible
     * until something tried to use the return value.
     */
    TasksFlash?: {
      set?(
        message: string,
        status?: string,
        link?: { label: string; href?: string; action?: string }
      ): boolean;
      /** Print one NOW, in this document — `set` is for the page the next load draws. */
      say?(message: string, status?: string): number;
    };
    // `TasksNotePostIt` moved to `web/rich/globals.d.ts` — `web/rich/editor.ts`
    // reads it (`:3681`, `:5848`) and a program that reaches that file
    // without this one used to fail to typecheck for want of the
    // declaration. TypeScript allows one `declare global` per name across
    // the whole program; this file still uses the type as `Window` types it.
    /** `resources/js/app/confirm-dialog.js` — it RESOLVES a promise, it takes no callback. */
    TasksConfirm?: {
      ask(options: {
        title?: string;
        confirm?: string;
        tone?: 'danger';
        icon?: string;
      }): Promise<boolean>;
    };
    /** `resources/js/web/float.ts:113` — `app-layouts-admin-3.js:14`, one line above `web/liveSave`. */
    TasksFloat?: { place(box: HTMLElement, x: number, y: number, keeps?: number): boolean };
    /** One board's labels, stamped by the page. `screens/App/Notes.tsx` writes it too. */
    TASKS_NOTE_LABELS?: unknown;
    /** One board's shelves, stamped by the page. */
    TASKS_NOTE_FOLDERS?: unknown;
    /** Whether a label filter is on — any truthy value means one is. */
    TASKS_NOTE_LABEL_FILTER?: unknown;
  }
}

/** One label, as the page and the server both spell one. */
export interface NoteLabel {
  id: number;
  name: string;
  color: string | null;
}

/** One shelf. `id` is `null` for Unfiled, which is a shelf like the others. */
export interface NoteFolder {
  id: number | null;
  name: string;
  /** 0 at the top; the "Move to" list indents by it (D4). */
  depth?: number;
}

/** What `window.TasksNoteMenu` carries. */
export interface NoteMenuSeam {
  TOUCH_QUIET: number;
  fromTouch(): boolean;
  wornBy(row: Element): number[];
  open(row: Element, x: number, y: number): void;
  repaint(row: Element, worn: NoteLabel[]): void;
  /** The three acts that make or move a note, for the note editor's own ⋯ — `x`/`y` place the space picker. */
  act(verb: NoteAct, id: number, x: number, y: number): void;
}

/** `duplicate`: a copy beside it. `space`: pick another space to move it to. `task`: turn it into a task. */
export type NoteAct = 'duplicate' | 'space' | 'task';

/** One space the note may move to — `GET /notes/{id}/space-options`, which spells the list `spaces` as the task's does. */
interface NoteSpace {
  id: number;
  name: string;
}

/**
 * How long after a touch a `contextmenu` is assumed to BE that touch.
 *
 * ⚠️ THE LONG PRESS IS A DRAG, NOT A MENU. resources/js/web/drag/helpers.ts serves the hold at 300ms
 * and the browser fires `contextmenu` somewhere around there too; opening a
 * menu on top of a row the reader is already carrying is the one outcome
 * neither gesture wants. Comfortably longer than the hold, because the
 * `contextmenu` can arrive well after the press began.
 */
export const TOUCH_QUIET = 1200;

let lastTouch = 0;
let panel: HTMLDivElement | null = null;
let flyout: HTMLDivElement | null = null;
let openFor: Element | null = null;

/**
 * Bumped whenever the flyout is put away, so an answer that was in the air for
 * the space picker can tell it arrives for a menu the reader has since left.
 */
let asked = 0;

/**
 * Whether a write from this menu is already in the air.
 *
 * ⚠️ ONE AT A TIME, and labels are why. Every toggle posts the WHOLE set,
 * read off the row — so a second toggle inside the first one's round trip
 * reads a row that has not been repainted yet and posts a set built from
 * the state before the first pick. The reader chooses two words and the
 * note ends up wearing one. The same rule liveSave.ts keeps for the same
 * reason, minus its "and there is more" flag: a menu press that arrives
 * during a write is a press to ignore, not one to queue.
 */
let writing = false;

/**
 * A refusal this file raised itself, rather than one the server sent.
 *
 * ⚠️ A PROPERTY ON AN `Error`, NOT A SUBCLASS, because that is what the catch
 * below reads and what a rejected promise from anywhere else does not have.
 */
interface RefusedWrite extends Error {
  busy?: boolean;
}

/**
 * The nearest ancestor of wherever an event landed.
 *
 * ⚠️ THE FEATURE DETECT THE SCRIPT WROTE, NARROWED RATHER THAN DELETED. An
 * event's target is an `EventTarget`: `document` itself has no `closest`, and
 * neither has a text node. `lib.dom` calls the absence impossible for an
 * `Element` and says nothing about the other two, so the shape below admits
 * exactly what the `typeof` admitted — and a cast to it is safe because every
 * member it names is read through the same `typeof` that made it.
 */
function closestFrom(target: EventTarget | null, selector: string): Element | null {
  const node = target as { closest?: (selector: string) => Element | null } | null;

  return typeof node?.closest === 'function' ? node.closest(selector) : null;
}

/**
 * Whether a `contextmenu` just now is really a finger held down.
 */
export function fromTouch(): boolean {
  return Date.now() - lastTouch < TOUCH_QUIET;
}

/**
 * One label, read off whatever the page or the server handed over.
 *
 * ⚠️ NARROWED, NOT CAST, AND THAT IS THE ONE PLACE THIS FILE IS STRICTER THAN
 * THE SCRIPT WAS. `window.TASKS_NOTE_LABELS` is markup's neighbour — a global
 * some page stamped — and an answer is whatever came down the wire; the script
 * read `.id`, `.name` and `.color` off both without asking, so a malformed
 * entry threw inside a `forEach` halfway through drawing a strip. An entry that
 * is not an object, or whose id is not a number, is dropped here.
 */
function labelsIn(value: unknown): NoteLabel[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const out: NoteLabel[] = [];

  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }

    const one = entry as { id?: unknown; name?: unknown; color?: unknown };
    const id = Number(one.id);

    if (!Number.isFinite(id)) {
      continue;
    }

    out.push({
      id: id,
      name: typeof one.name === 'string' ? one.name : String(one.name ?? ''),
      color: typeof one.color === 'string' ? one.color : null
    });
  }

  return out;
}

/**
 * The board's labels, as the page handed them over.
 */
function labels(): NoteLabel[] {
  return labelsIn(window.TASKS_NOTE_LABELS);
}

/**
 * The board's shelves, as the page handed them over.
 *
 * ⚠️ THE SAME NARROWING `labelsIn()` DOES, for the same reason — but a shelf's
 * id may legitimately be `null` (Unfiled), so the number test is on the entries
 * that claim one.
 */
function folders(): NoteFolder[] {
  const value = window.TASKS_NOTE_FOLDERS;

  if (!Array.isArray(value)) {
    return [];
  }

  const out: NoteFolder[] = [];

  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }

    const one = entry as { id?: unknown; name?: unknown; depth?: unknown };
    const id = one.id === null || one.id === undefined ? null : Number(one.id);

    if (id !== null && !Number.isFinite(id)) {
      continue;
    }

    out.push({
      id: id,
      name: typeof one.name === 'string' ? one.name : String(one.name ?? ''),
      depth: typeof one.depth === 'number' ? one.depth : 0
    });
  }

  return out;
}

/**
 * Which labels a row is currently wearing.
 *
 * ⚠️ READ OFF THE ROW, NOT REMEMBERED. The menu is opened over a list that
 * a previous menu may already have repainted, so the row itself is the only
 * thing that is certainly current.
 */
export function wornBy(row: Element): number[] {
  const strip = row.querySelector('[data-note-labels]');

  if (strip === null) {
    return [];
  }

  // ⚠️ `Array.from`, WHERE THE SCRIPT WROTE `Array.prototype.map.call`. The
  // borrowed `map` was how a 2015 file walked a `NodeList`; `lib.dom` types one
  // as iterable and the two produce the same array.
  return Array.from(strip.querySelectorAll('[data-label-id]'))
    .map(function (chip: Element): number { return Number(chip.getAttribute('data-label-id')); })
    .filter(function (id: number): boolean { return Number.isInteger(id) && id > 0; });
}

/**
 * Draw one strip of chips from what the server says a note wears.
 */
function fill(strip: Element | null, worn: NoteLabel[]): void {
  if (strip === null) {
    return;
  }

  strip.textContent = '';

  worn.forEach(function (label: NoteLabel): void {
    const chip = document.createElement('span');

    chip.className = 'tasks-note-label';
    chip.setAttribute('data-label-id', String(label.id));

    if (label.color !== null && label.color !== '') {
      chip.style.setProperty('--label-color', label.color);
    }

    chip.textContent = label.name;
    strip.appendChild(chip);
  });
}

/**
 * Draw a note's labels wherever this page is showing them.
 *
 * ⚠️ TWO STRIPS, NOT ONE, and the second is the one this forgot. A note is
 * drawn twice when it is the one being READ — once as a row in the list and
 * once in the pane's meta line — so painting only the row left the open
 * note showing the labels it had a moment ago while the row beside it
 * showed the truth.
 */
export function repaint(row: Element, worn: NoteLabel[]): void {
  fill(row.querySelector('[data-note-labels]'), worn);

  const id = row.getAttribute('data-note-row');

  if (id !== null && id !== '') {
    fill(document.querySelector('[data-note-labels-for="' + id + '"]'), worn);
  }
}

/**
 * Close whatever is open.
 */
function close(): void {
  closeSub();

  if (panel !== null) {
    panel.remove();
    panel = null;
  }

  openFor = null;
}

/**
 * Put the flyout away, leaving the panel it came from open.
 */
function closeSub(): void {
  asked += 1;

  if (flyout !== null) {
    flyout.remove();
    flyout = null;
  }

  if (panel !== null) {
    panel.querySelectorAll('.tasks-menu-item.is-open').forEach(function (row: Element): void {
      row.classList.remove('is-open');
      row.setAttribute('aria-expanded', 'false');
    });
  }
}

/**
 * An answer, read through `liveSave.ts`'s reader — the one `post()` and the
 * space picker's GET both come through.
 *
 * ⚠️ THE ABSENCE IS THE TYPE'S CAUTION, not a case the product reaches: it says
 * a sentence rather than letting a `TypeError` about `undefined` reach
 * `refused()`'s flash.
 */
function read(response: Response): Promise<Record<string, unknown>> {
  if (window.TasksLiveSave === undefined) {
    throw new Error(t('save_failed'));
  }

  return window.TasksLiveSave.readAnswer(response);
}

/**
 * Post something, and say so if it is refused.
 *
 * ⚠️ THE SAME ENVELOPE EVERYTHING ELSE IN THE PRODUCT READS, and the same
 * refusal to show a parser's message that web/liveSave.ts states: an error
 * page from a proxy is HTML, and `Unexpected token '<'` is not a thing to
 * put in front of somebody who pressed Delete.
 */
function post(url: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (writing) {
    // ⚠️ REFUSED, NOT QUEUED. A queued press would post a set read off
    // a row the answer in flight is about to repaint — which is the
    // very state that made two quick toggles lose one of them.
    //
    // ⚠️ AND MARKED, so the catch below can tell it apart. A press
    // ignored because another write is in the air is not a save that
    // failed, and reporting one would put "Could not save" in front of
    // somebody whose save is at that moment succeeding.
    const busy: RefusedWrite = new Error('');

    busy.busy = true;

    return Promise.reject(busy);
  }

  writing = true;

  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(payload)
  }).then(function (response: Response): Promise<Record<string, unknown>> {
    // ⚠️ liveSave.ts's READER, NOT A SECOND COPY OF IT. What counts as
    // an answer here is the same contract a note's own save reads —
    // parse, treat an unreadable body as no reason at all, refuse
    // anything that does not SAY it worked — and written out twice the
    // two would drift the first time one of them learnt something.
    //
    // ⚠️ THROUGH THE GLOBAL, NOT THROUGH AN IMPORT, and that is the seam this
    // port was not allowed to change: `web/__tests__/liveSave.test.ts` reads
    // this file as text and asserts that every member of that global taken
    // here is published. (That sweep names no member on purpose — a member
    // written out in this very comment would be swept up as one taken.)
    //
    // ⚠️ AND IT IS THERE. `pages/app-layouts-admin-3.js` imports `web/liveSave`
    // at `:15` and this module at `:31`, so the object exists long before a
    // menu can be pressed — the branch below is the TYPE's caution, not a case
    // the product reaches, and it says a sentence rather than letting a
    // `TypeError` about `undefined` reach `refused()`'s flash.
    return read(response);
  }).finally(function (): void {
    // ⚠️ CLEARED ON BOTH PATHS. Left set by a refusal, the menu would be
    // inert for the rest of the page's life with nothing on screen
    // saying why.
    writing = false;
  });
}

/**
 * Report a refusal where the reader is looking.
 */
function refused(error: unknown): void {
  const said = error as RefusedWrite | null | undefined;

  // A press the single-flight rule swallowed. Nothing happened, and
  // nothing is the honest thing to say about it.
  if (said?.busy === true) {
    return;
  }

  const message = (said?.message ?? '') || t('save_failed');

  // ⚠️ `say`, NOT `set`. `set` leaves a sentence for the page the NEXT load draws,
  // and a refusal is followed by no load — the reader pressed a row, nothing
  // happened, and the reason would have surfaced on some later visit.
  window.TasksFlash?.say?.(message, 'danger');
}

/**
 * Report a refusal and put the menu away — unless nothing happened.
 *
 * ⚠️ THE MENU STAYS OPEN ON A SWALLOWED PRESS. Closing it would take the
 * panel out from under a reader who is mid-way through picking their second
 * label, which is exactly the moment the single-flight rule fires.
 */
function failed(error: unknown): void {
  refused(error);

  if ((error as RefusedWrite | null | undefined)?.busy !== true) {
    close();
  }
}

/** One row in the menu, as `makeItem()` is asked for one. */
interface MenuItem {
  /** A Font Awesome name — `fa-thumbtack` and its kind. */
  icon: string;
  label: string;
  danger?: boolean;
  /** A tick on the right: this label is worn, this shelf is the one it is on. */
  mark?: boolean;
  /** "There is more to the right of this." */
  chevron?: boolean;
  go(button: HTMLButtonElement): void;
}

/**
 * One row in the menu.
 */
function makeItem(item: MenuItem): HTMLButtonElement {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = 'tasks-menu-item' + (item.danger === true ? ' is-danger' : '');
  button.setAttribute('role', 'menuitem');

  const icon = document.createElement('i');

  icon.className = 'fas ' + item.icon;
  icon.setAttribute('aria-hidden', 'true');
  button.appendChild(icon);

  const text = document.createElement('span');

  text.textContent = item.label;
  button.appendChild(text);

  if (item.mark === true) {
    const mark = document.createElement('i');

    mark.className = 'fas fa-check tasks-menu-mark';
    mark.setAttribute('aria-hidden', 'true');
    button.appendChild(mark);
  }

  // ⚠️ "THERE IS MORE TO THE RIGHT OF THIS", which is a promise the row
  // then has to keep: openSub() draws a panel BESIDE this one rather than
  // replacing what is in it.
  if (item.chevron === true) {
    const more = document.createElement('i');

    more.className = 'fas fa-chevron-right tasks-menu-more';
    more.setAttribute('aria-hidden', 'true');
    button.appendChild(more);
  }

  button.addEventListener('click', function (event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    item.go(button);
  });

  return button;
}

/**
 * Whether a row wants one of the menu's sections.
 *
 * ⚠️ SILENCE MEANS EVERYTHING, which is what keeps the notes tab exactly as
 * it was: only a row that declares `data-note-offers` is narrowed by it,
 * and only Home does. An empty declaration is a row saying none of them
 * apply.
 */
function offers(row: Element, name: string): boolean {
  const own = row.getAttribute('data-note-offers');

  // `~=`'s own word match, done by hand — "pin delete" answers to either.
  return own === null || (' ' + own + ' ').indexOf(' ' + name + ' ') !== -1;
}

/**
 * Build the menu for one row.
 */
function build(row: Element): HTMLDivElement {
  const id = Number(row.getAttribute('data-note-row'));
  // ⚠️ THE ROW MAY SAY SO ITSELF, and where it does the attribute wins.
  // Whether a note is pinned was read off a thumbtack CLASS drawn inside
  // the heading, and a React row has no class at all — `@piju/ui` exposes
  // no `className` route — so every note on /search answered "not
  // pinned": the menu offered "Pin to the top" over a note already
  // pinned, re-pinned it, and left no way to unpin one from that page.
  // Blade's four rows carry no `data-pinned` yet and `null` still means
  // "ask the thumbtack", so none of them changes.
  const declaredPin = row.getAttribute('data-pinned');
  const pinned = declaredPin === null
    ? row.querySelector('.tasks-notes-row-pin') !== null
    : declaredPin === '1';
  // Where the row says the note lives. Absent on the notes tab, where a
  // click already opens it — see the head of this file.
  const goes = row.getAttribute('data-note-open') ?? '';
  const box = document.createElement('div');

  box.className = 'tasks-menu tasks-note-menu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', t('note_menu'));

  // ⚠️ WHERE THE ROW SAYS THE NOTE LIVES, which is now everywhere a note
  // is drawn. This used to be absent wherever a press already opened the
  // note, on the argument that a menu item duplicating a click is one
  // people learn to skip — true of the item, false of the MENU: it made
  // what the panel contained depend on what the press did, so the same row
  // offered two rows on one screen and three on another with nothing
  // saying why. The pair below it is the same act said the other way, and
  // a reader should be able to learn one menu.
  //
  // ⚠️ AND IT IS THE SERVER'S URL, never one built here.
  // `/notes/{id}/open` resolves a note to whichever board's tab it
  // sits on, which is not something this file could work out.
  if (goes !== '') {
    box.appendChild(makeItem({
      icon: 'fa-up-right-from-square',
      label: t('note_open'),
      go: function (): void {
        close();
        window.location.href = goes;
      }
    }));

    // ⚠️ THE SAME URL, so the three agree on where the note lives. The tab and
    // the copy are the task menu's own pair (`open_in_new_tab`, and the note's
    // `copy_note_link` for the one its editor already offers).
    box.appendChild(makeItem({
      icon: 'fa-up-right-from-square',
      label: t('open_in_new_tab'),
      go: function (): void {
        close();
        window.open(goes, '_blank', 'noopener');
      }
    }));

    box.appendChild(makeItem({
      icon: 'fa-link',
      label: t('copy_note_link'),
      go: function (): void {
        close();
        copyLink(new URL(goes, window.location.origin).href);
      }
    }));
  }

  // ── Open as a post-it, beside the row above rather than instead of it.
  //
  // ⚠️ BOTH WAYS IN ARE NAMED, whichever one the press takes: on Home a
  // press opens a post-it and on the search screens it follows the link,
  // and the menu reads the same on both. What a token still decides is
  // where the act makes SENSE — see `data-note-offers` — not which of the
  // two the press happens to do.
  //
  // ⚠️ AND ONLY WHERE THERE IS SOMETHING TO OPEN IT WITH.
  // note-postit.js stands down on a window too narrow to float a panel
  // over anything, so the menu must not offer an act that would do
  // nothing — the same question it asks itself on a press.
  // ⚠️ AND "IS THE PANE ALREADY EDITING IT" IS ASKED OF note-postit.js,
  // not answered again here. That rule — two editors of one note on one
  // screen are two writers racing over one row — is enforced inside
  // show(), which every other way in also goes through; a second copy of
  // the selector here would be a second thing to keep in step with it.
  //
  // ⚠️ EXCEPT FOR THE ROW BEING EDITED, WHICH IS OFFERED TOO NOW — owner
  // decision 2026-09-25. Everywhere else `beingEdited()` still refuses the
  // act outright; for this one row the press must first close the pane that
  // is holding the note (flushed) and only then open it, so two editors of
  // the note never coexist even for a moment. `window.TasksNotesPane` is
  // that door — published only while the Notes pane is on screen — and where
  // it is absent (the note is being edited by some OTHER surface's pane, if
  // that ever exists) the row stays refused exactly as before.
  const postIt = window.TasksNotePostIt;
  const pane = window.TasksNotesPane;
  const editingHere = postIt !== undefined && postIt.beingEdited(id);

  if (offers(row, 'postit') && postIt !== undefined
    && !postIt.tooNarrow()
    && (!editingHere || pane !== undefined)) {
    box.appendChild(makeItem({
      icon: 'fa-note-sticky',
      label: t('note_postit'),
      go: function (): void {
        close();

        if (editingHere && pane !== undefined) {
          pane.closeThenOpenPostIt(id);
        } else {
          postIt.show(id);
        }
      }
    }));
  }

  // ⚠️ ONE BOARD'S WORDS, so a page that is not a board says nothing.
  // `window.TASKS_NOTE_LABELS` is empty on Home and the strip would read
  // "this board has no labels yet" about no board in particular.
  if (offers(row, 'labels')) {
    // ── Labels, as a strip of toggles rather than a flyout.
    //
    // ⚠️ NOT A SUBMENU, though the task menu has those. A flyout is for a
    // list you pick ONE of and leave; labels are a set you toggle several
    // of, and every pick would close the panel it was picked from. A board
    // has a handful of words, so they fit where a chevron would have gone.
    const head = document.createElement('div');

    head.className = 'tasks-menu-head';
    head.textContent = t('note_labels');
    box.appendChild(head);

    const available = labels();

    if (available.length === 0) {
      const none = document.createElement('div');

      none.className = 'tasks-menu-empty';
      none.textContent = t('note_labels_none');
      box.appendChild(none);
    }

    // ⚠️ ASKED ONCE FOR THE WHOLE MENU. `wornBy()` sweeps the row with a
    // querySelectorAll, and this used to run three times per label — twice
    // to draw it (one of them choosing between two identical icons) and
    // once on the press. A board with a dozen words did 36 DOM queries to
    // open one panel.
    const wornNow = wornBy(row);

    available.forEach(function (label: NoteLabel): void {
      box.appendChild(makeItem({
        icon: 'fa-tag',
        label: label.name,
        mark: wornNow.indexOf(label.id) !== -1,
        go: function (): void {
          // ⚠️ RE-READ AT THE PRESS, not `wornNow`. The panel may have
          // been open across a repaint, and the row is the only thing
          // that is certainly current.
          const worn = wornBy(row);
          const at = worn.indexOf(label.id);
          const next = at === -1
            ? worn.concat([label.id])
            : worn.filter(function (one: number): boolean { return one !== label.id; });

          post('/notes/' + String(id) + '/labels', { label_ids: next })
            .then(function (answer: Record<string, unknown>): void {
              repaint(row, labelsIn(answer.labels));

              // ⚠️ AND A RELOAD WHERE A LABEL FILTER IS ON, because
              // the row may no longer belong on this page at all —
              // leaving it there would be the list disagreeing with
              // the control above it.
              if (window.TASKS_NOTE_LABEL_FILTER) {
                window.location.reload();

                return;
              }

              close();
            })
            .catch(failed);
        }
      }));
    });
  }

  // ⚠️ AND ONE BOARD'S SHELVES. Off its own board this flyout offers
  // Unfiled and nothing else — a chevron promising a list that is not
  // there. The separator belongs to this section and goes with it.
  if (offers(row, 'move')) {
    const rule = document.createElement('div');

    rule.className = 'tasks-menu-separator';
    box.appendChild(rule);

    // ── Move to, as a FLYOUT and not a strip.
    //
    // ⚠️ THE OPPOSITE SHAPE TO THE LABELS ABOVE, and deliberately: a note
    // is on exactly one shelf, so this is a list you pick ONE of and leave
    // — which is what a chevron promises and what closing on the pick
    // delivers. Labels are a set you toggle several of, and a flyout there
    // would close the panel on every pick.
    const move = makeItem({
      icon: 'fa-folder-open',
      label: t('note_move_to'),
      chevron: true,
      go: function (button: HTMLButtonElement): void {
        if (flyout !== null) {
          closeSub();

          return;
        }

        openSub(row, id, button);
      }
    });

    move.setAttribute('aria-haspopup', 'true');
    move.setAttribute('aria-expanded', 'false');
    // Hover opens it too, which is what a chevron in a desktop menu means.
    move.addEventListener('mouseenter', function (): void {
      if (flyout === null) {
        openSub(row, id, move);
      }
    });
    box.appendChild(move);

  }

  // ⚠️ AND HOVERING ANYTHING ELSE PUTS IT AWAY, which is the other half of
  // that contract and was missing: opening on hover with nothing closing
  // on hover left the shelves standing over the menu the moment the
  // pointer moved down to Pin, with no gesture short of closing the whole
  // panel to dismiss them. ⚠️ ASKED OF THE ROW THAT OPENED IT (`is-open`), not
  // of "Move to" by name, because the space picker is a second flyout.
  box.addEventListener('mouseover', function (event: MouseEvent): void {
    const over = closestFrom(event.target, '.tasks-menu-item');

    if (flyout !== null && over !== null && !over.classList.contains('is-open')) {
      closeSub();
    }
  });

  if (offers(row, 'pin')) {
    box.appendChild(makeItem({
      icon: 'fa-thumbtack',
      label: pinned ? t('note_unpin') : t('note_pin'),
      go: function (): void {
        // ⚠️ THE STATE IT WANTS, not "the other one" — the rule the
        // pane's own pin button states. Two readers pressing pin at the
        // same moment both mean pinned.
        post('/notes/' + String(id) + '/pin', { pinned: pinned ? '0' : '1' })
          .then(function (): void { window.location.reload(); })
          .catch(failed);
      }
    }));
  }

  // ⚠️ THREE ACTS ON THE NOTE ITSELF, each with its own token and none on Home's
  // or the search screens' declarations ('pin postit'): those cards are a digest
  // of notes off the board the page is standing on, which is the reason Delete
  // is absent there, and a note that is binned (to a task), moved out of the
  // list or copied is the same kind of act on a row somebody is skimming. The
  // space picker is server-fed, so it COULD be drawn anywhere; it is not, so
  // that the three read as one group wherever they appear.
  if (offers(row, 'duplicate')) {
    box.appendChild(makeItem({
      icon: 'fa-clone',
      label: t('note_duplicate'),
      go: function (): void { duplicate(id); }
    }));
  }

  if (offers(row, 'space')) {
    // ⚠️ A FLYOUT LIKE "MOVE TO", but opened on a press and not on hover: the
    // list is a request, and a pointer crossing the menu should not send one.
    const space = makeItem({
      icon: 'fa-layer-group',
      label: t('note_move_to_space'),
      chevron: true,
      go: function (button: HTMLButtonElement): void {
        if (flyout !== null && button.classList.contains('is-open')) {
          closeSub();

          return;
        }

        openSpaces(id, button);
      }
    });

    space.setAttribute('aria-haspopup', 'true');
    space.setAttribute('aria-expanded', 'false');
    box.appendChild(space);
  }

  if (offers(row, 'totask')) {
    box.appendChild(makeItem({
      icon: 'fa-list-check',
      label: t('note_to_task'),
      go: function (): void { toTask(id); }
    }));
  }

  // Bulk select, entered with this note ticked — the desktop row menu's own
  // "Select". Only where the Notes screen publishes the door, and only on a
  // row it could bin, which is what a pick is there.
  if (pane?.select !== undefined && offers(row, 'delete')) {
    box.appendChild(makeItem({
      icon: 'fa-square-check',
      label: t('bulk_select_short'),
      go: function (): void {
        close();
        pane.select?.(id);
      }
    }));
  }

  // ⚠️ NOT EVERYWHERE THE MENU IS. Home's card is a digest — five rows
  // off six boards — and a destructive act on a row somebody is
  // skimming is the one act that page should not carry.
  if (offers(row, 'delete')) {
    box.appendChild(makeItem({
      icon: 'fa-trash-can',
      label: t('note_delete'),
      danger: true,
      go: function (): void {
        close();

        // ⚠️ THE SCRIPT READ THIS UNGUARDED — `chrome/confirmStore.ts:139`
        // records this call site as one of the two that do not ask first,
        // because React publishes the dialog at module scope on every
        // document. The branch is the type's caution; where there is nothing
        // to ask with, a destructive act does NOT proceed unasked, which is
        // the only safe reading of an absence here.
        const dialog = window.TasksConfirm;

        if (dialog === undefined) {
          return;
        }

        void dialog.ask({
          title: t('note_confirm_delete'),
          confirm: t('delete_go'),
          tone: 'danger',
          icon: 'fa-trash'
        }).then(function (agreed: boolean): void {
          if (!agreed) {
            return;
          }

          post('/notes/' + String(id) + '/delete', {})
            .then(function (): void { leaveDeleted(id); })
            .catch(refused);
        });
      }
    }));
  }

  return box;
}

/**
 * The shelves, as a panel BESIDE the one the chevron is in.
 *
 * ⚠️ BESIDE, NOT INSTEAD OF. A chevron says "there is more to the right of
 * this"; replacing the menu's contents is the one shape it does not
 * promise, and the way back from that is Escape — which closes everything.
 * The same lesson web/menu/row.ts records at the head of its own submenu.
 *
 * ⚠️ AND IT CLAMPS LIKE ANY OTHER PANEL, so at a width with no room to the
 * right it flips to the left of the menu rather than off the screen.
 *
 * @param opener The row the chevron is on.
 */
function openSub(row: Element, id: number, opener: Element): void {
  closeSub();

  const here = row.getAttribute('data-note-shelf') ?? '';
  // ⚠️ UNFILED IS A SHELF LIKE THE OTHERS. It is where most notes are,
  // and a "move to" that could not move one BACK would be a one-way trip.
  const unfiled: NoteFolder = { id: null, name: t('notes_unfiled') };
  const shelves = [unfiled].concat(folders());

  showFlyout(opener, t('note_move_to'), shelves.map(function (shelf: NoteFolder): MenuItem {
    const mine = String(shelf.id === null ? '' : shelf.id) === here;

    return {
      icon: shelf.id === null ? 'fa-inbox' : 'fa-folder',
      // Indented by level (D4): the list is the tree, depth-first.
      label: '\u00a0\u00a0\u00a0'.repeat(shelf.depth ?? 0) + shelf.name,
      mark: mine,
      go: function (): void {
        if (mine) {
          // Already there. Nothing to say, and nothing to write.
          close();

          return;
        }

        // ⚠️ THE PARTIAL UPDATE, which is the endpoint the note's
        // own editor saves through: `folder_id` alone leaves the
        // heading and the prose untouched. See writtenFields().
        post('/notes/' + String(id) + '/update', { folder_id: shelf.id })
          .then(function (): void {
            // The note has changed group, and which rows sit
            // under which heading is the server's arithmetic.
            window.location.reload();
          })
          .catch(failed);
      }
    };
  }));
}

/**
 * One panel of rows, as a box nobody has put anywhere yet.
 */
function makePanel(label: string, items: MenuItem[], none?: string): HTMLDivElement {
  const box = document.createElement('div');

  box.className = 'tasks-menu tasks-note-menu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', label);

  if (items.length === 0 && none !== undefined) {
    const empty = document.createElement('div');

    empty.className = 'tasks-menu-empty';
    empty.textContent = none;
    box.appendChild(empty);
  }

  items.forEach(function (item: MenuItem): void {
    box.appendChild(makeItem(item));
  });

  return box;
}

/**
 * Draw a list of rows as a panel BESIDE the one `opener` is in.
 */
function showFlyout(opener: Element, label: string, items: MenuItem[], none?: string): void {
  const box = makePanel(label, items, none);

  box.classList.add('is-submenu');
  flyout = box;
  opener.classList.add('is-open');
  opener.setAttribute('aria-expanded', 'true');
  document.body.appendChild(box);

  const at = opener.getBoundingClientRect();
  const edge = 8;
  let right = at.right + 2;

  // No room to the right: come back over the menu's left edge instead.
  if (right + box.offsetWidth > window.innerWidth - edge) {
    right = at.left - box.offsetWidth - 2;
  }

  place(box, right, at.top);
}

/**
 * The spaces this note may move to, as the server lists them.
 *
 * ⚠️ THE SERVER'S LIST, NEVER ONE BUILT HERE: which spaces the reader may edit
 * in, and that a note cannot cross workspaces, are its arithmetic
 * (`TaskController::spaceOptions()` is the same question for a task).
 */
function spacesFor(id: number): Promise<NoteSpace[]> {
  return fetch('/notes/' + String(id) + '/space-options', { headers: { 'Accept': 'application/json' } })
    .then(read)
    .then(function (answer: Record<string, unknown>): NoteSpace[] {
      const out: NoteSpace[] = [];

      for (const entry of (Array.isArray(answer.spaces) ? answer.spaces : []) as unknown[]) {
        const one = entry as { id?: unknown; name?: unknown } | null;
        const spaceId = Number(one?.id);

        if (Number.isFinite(spaceId)) {
          out.push({ id: spaceId, name: String(one?.name ?? '') });
        }
      }

      return out;
    });
}

/**
 * The rows of the space picker: one press moves the note, and it leaves this list.
 */
function spaceItems(id: number, spaces: NoteSpace[]): MenuItem[] {
  return spaces.map(function (space: NoteSpace): MenuItem {
    return {
      icon: 'fa-layer-group',
      label: space.name,
      go: function (): void {
        post('/notes/' + String(id) + '/move', { space_id: space.id })
          .then(function (): void {
            told(t('note_moved'));
            leaveDeleted(id);
          })
          .catch(failed);
      }
    };
  });
}

/**
 * The space picker, as a flyout beside "Move to space…".
 */
function openSpaces(id: number, opener: HTMLElement): void {
  closeSub();

  const mine = asked;

  spacesFor(id).then(function (spaces: NoteSpace[]): void {
    // The reader moved on while it was in the air.
    if (asked !== mine) {
      return;
    }

    showFlyout(opener, t('note_move_to_space_title'), spaceItems(id, spaces), t('note_no_other_spaces'));

    // Opened with the keyboard: the focus goes in, as it does for the shelves.
    if (document.activeElement === opener) {
      flyout?.querySelector<HTMLElement>('.tasks-menu-item')?.focus();
    }
  }).catch(failed);
}

/**
 * The same picker as a panel of its own, for the note editor's ⋯ — there is no
 * row menu to hang a flyout from.
 */
function spacesAt(id: number, x: number, y: number): void {
  close();

  const mine = asked;

  spacesFor(id).then(function (spaces: NoteSpace[]): void {
    if (asked !== mine) {
      return;
    }

    panel = makePanel(t('note_move_to_space_title'), spaceItems(id, spaces), t('note_no_other_spaces'));
    document.body.appendChild(panel);
    place(panel, x, y);
    panel.querySelector<HTMLElement>('.tasks-menu-item')?.focus();
  }).catch(refused);
}

/**
 * Say something on the page the reload below is about to draw.
 *
 * ⚠️ `set`, BECAUSE THE PAGE RELOADS and a toast printed now would go with it;
 * and a `false` (storage refused it) is said here instead. A `url` the answer
 * names becomes the toast's way in — as a same-origin PATH, the only shape
 * the flash store will navigate to.
 */
function told(message: string, url?: unknown): void {
  let link: { label: string; href: string } | undefined;

  try {
    const to = typeof url === 'string' ? new URL(url, window.location.origin) : null;

    if (to !== null && to.origin === window.location.origin) {
      link = { label: t('made_open'), href: to.pathname + to.search };
    }
  } catch (error) {
    // No link; the sentence stands.
  }

  if (window.TasksFlash?.set?.(message, 'success', link) === false) {
    window.TasksFlash.say?.(message, 'success');
  }
}

/**
 * Put a link on the clipboard, and say so.
 *
 * ⚠️ THE FAILURE PATH SHOWS THE LINK rather than swallowing it: the clipboard
 * needs a secure context and a user gesture, and a silent "copied" that copied
 * nothing is worse than a sentence the reader can select.
 */
function copyLink(href: string): void {
  const said = function (message: string, status: string): void {
    window.TasksFlash?.say?.(message, status);
  };

  if (navigator.clipboard === undefined) {
    said(href, 'warning');

    return;
  }

  navigator.clipboard.writeText(href).then(
    function (): void { said(t('link_copied'), 'success'); },
    function (): void { said(href, 'warning'); }
  );
}

/**
 * A copy of the note, beside it. The page reloads so the list draws it where
 * the server's arithmetic puts it.
 */
function duplicate(id: number): void {
  close();

  post('/notes/' + String(id) + '/duplicate', {})
    .then(function (): void {
      told(t('note_duplicated'));
      window.location.reload();
    })
    .catch(refused);
}

/**
 * The note as a task. The note goes to the bin, so the list is left the way a
 * delete leaves it, and the toast carries the way to the task.
 */
function toTask(id: number): void {
  close();

  post('/notes/' + String(id) + '/to-task', {})
    .then(function (answer: Record<string, unknown>): void {
      told(t('note_converted_to_task'), answer.url);
      leaveDeleted(id);
    })
    .catch(refused);
}

/**
 * Go back to the list, having binned a note — or moved it to another space,
 * which takes it out of this list just the same.
 *
 * ⚠️ WITHOUT `?note=` WHERE IT NAMED THE ROW JUST DELETED. Reloading the
 * current URL is what the other two writes do and is right for them, but a
 * delete can be fired from the row of the note that is OPEN — and reloading
 * `?note=12` for a note 12 that is gone draws the "pick a note" panel at
 * somebody who knows perfectly well why it is not there, with a stale id in
 * the address bar that survives every refresh. NoteController::destroy()
 * redirects to the bare list for exactly this reason, and says so; the JSON
 * path has to do the same by hand.
 */
function leaveDeleted(id: number): void {
  const at = new URL(window.location.href);

  if (Number(at.searchParams.get('note')) === id) {
    at.searchParams.delete('note');
    window.location.replace(at.toString());

    return;
  }

  window.location.reload();
}

/**
 * Put the panel where it was asked for, without letting it off the screen.
 */
function place(box: HTMLElement, x: number, y: number): void {
  // ⚠️ ONE ANSWER TO "WHERE MAY A FLOATING PANEL GO", shared with the
  // post-it rather than a third copy of the same clamp. A menu must fit
  // WHOLE — rows below the fold are rows nobody can reach — so no `keeps`
  // is passed and TasksFloat measures the full height.
  //
  // ⚠️ AND THE ABSENCE IS A NO-OP, NOT A THROW. `float.ts` is imported by
  // `pages/app-layouts-admin-3.js:14`, one line above `web/liveSave` and
  // seventeen above this module, so on a real document it is always there;
  // under jsdom it is not, and a panel that is appended but unplaced is the
  // honest answer to "there is nothing here that knows where a panel may go".
  if (window.TasksFloat === undefined) {
    return;
  }

  window.TasksFloat.place(box, x, y);
}

/**
 * `duplicate`, `space` and `task` for a note whose row is not the one pressed —
 * the note editor's ⋯ (`screens/App/Notes.tsx`), which has the note's id and a
 * point and no row.
 */
export function act(verb: NoteAct, id: number, x: number, y: number): void {
  if (verb === 'duplicate') {
    duplicate(id);
  } else if (verb === 'task') {
    toTask(id);
  } else {
    spacesAt(id, x, y);
  }
}

/**
 * Open the menu for a row.
 */
export function open(row: Element, x: number, y: number): void {
  close();

  panel = build(row);
  openFor = row;
  document.body.appendChild(panel);
  place(panel, x, y);

  const first = panel.querySelector<HTMLElement>('.tasks-menu-item');

  if (first !== null) {
    first.focus();
  }
}

/**
 * Bind the document, once.
 *
 * ⚠️ EVERYTHING IN HERE IS ON `document` OR `window`, which is why the guard
 * at the foot is not defensive padding — a second run would open two panels
 * per right-click and post every write twice.
 */
function bind(): void {
  document.addEventListener('touchstart', function (): void {
    lastTouch = Date.now();
  }, { passive: true });

  document.addEventListener('contextmenu', function (event: MouseEvent): void {
    const row = closestFrom(event.target, '[data-note-row]');

    // ⚠️ ONLY WHERE THE DOTS ARE DRAWN. They are the markup's own record of
    // "this reader may write", so a row without them is a row whose menu
    // would offer three things the server refuses.
    if (row === null || row.querySelector('[data-note-menu-open]') === null || fromTouch()) {
      return;
    }

    event.preventDefault();
    open(row, event.clientX, event.clientY);
  });

  document.addEventListener('click', function (event: MouseEvent): void {
    const dots = closestFrom(event.target, '[data-note-menu-open]');

    if (dots !== null) {
      const row = dots.closest('[data-note-row]');

      // ⚠️ THE ROW IS A LINK. Without both of these the press opens the
      // note behind the menu it just asked for.
      event.preventDefault();
      event.stopPropagation();

      if (openFor === row) {
        close();

        return;
      }

      // ⚠️ A PRESS ON A ⋯ THAT IS NOT INSIDE A ROW IS NOT A MENU, and the
      // script got the same answer by a longer road: `open(null, …)` threw on
      // the first `getAttribute` inside `build()`, after the click had already
      // been stopped. Nothing in the product draws one — every `[data-note-menu-open]`
      // is inside its `[data-note-row]` — so this is the type asking a
      // question the markup has always answered.
      if (row === null) {
        return;
      }

      const at = dots.getBoundingClientRect();

      open(row, at.left, at.bottom + 4);

      return;
    }

    if (panel !== null && !panel.contains(event.target as Node | null)
      && !(flyout !== null && flyout.contains(event.target as Node | null))) {
      close();
    }
  });

  document.addEventListener('keydown', function (event: KeyboardEvent): void {
    const dots = closestFrom(event.target, '[data-note-menu-open]');

    if (dots !== null && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();

      const at = dots.getBoundingClientRect();
      const row = dots.closest('[data-note-row]');

      // The same question the click path asks, for the same reason.
      if (row === null) {
        return;
      }

      open(row, at.left, at.bottom + 4);

      return;
    }

    if (panel === null) {
      return;
    }

    // ⚠️ ESCAPE CLOSES THE FLYOUT FIRST, and ArrowLeft only ever closes it.
    // Escape taking the whole menu with it is what made a submenu that
    // REPLACED the panel unusable: the way back was also the way out.
    if (flyout !== null && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
      event.preventDefault();

      const opener = panel.querySelector<HTMLElement>('.tasks-menu-item.is-open');

      closeSub();

      if (opener !== null) {
        opener.focus();
      }

      return;
    }

    // ArrowRight on a row that has more to the right of it.
    const onRight = document.activeElement;

    if (flyout === null && event.key === 'ArrowRight' && onRight !== null
      && onRight.getAttribute('aria-haspopup') === 'true'
      && openFor !== null) {
      event.preventDefault();
      (onRight as HTMLElement).click();

      // ⚠️ THE CLICK'S HANDLER ASSIGNS `flyout` AND THE TYPE CANNOT SEE IT. The test
      // above narrowed the binding to `null` and a call does not widen a
      // narrowing back, so without this the panel it has just drawn reads as
      // `never`. The cast widens the binding to what it is declared as — the
      // runtime guarantee is `showFlyout()`'s own `flyout = box`. (The space
      // picker draws after its request, and focuses itself.)
      const opened = flyout as HTMLDivElement | null;
      const firstShelf = opened === null ? null : opened.querySelector<HTMLElement>('.tasks-menu-item');

      if (firstShelf !== null) {
        firstShelf.focus();
      }

      return;
    }

    if (event.key === 'Escape') {
      const reopen = openFor;

      close();

      // Back where the reader was, which is the row — not the top of the
      // document, where a removed panel would otherwise send focus.
      if (reopen !== null) {
        const back = reopen.querySelector<HTMLElement>('[data-note-menu-open]');

        if (back !== null) {
          back.focus();
        }
      }

      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }

    event.preventDefault();

    // Whichever panel is in front is the one the arrows walk.
    const walking = flyout ?? panel;
    const items = Array.from(walking.querySelectorAll<HTMLElement>('.tasks-menu-item'));
    // `indexOf` over a `null` focus answers -1, which is where the script's own
    // wrap-around started from; the branch says the same thing to the type.
    const focused = document.activeElement;
    const at2 = focused instanceof HTMLElement ? items.indexOf(focused) : -1;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = items[(at2 + step + items.length) % items.length];

    if (next !== undefined) {
      next.focus();
    }
  });

  // A scroll moves the list out from under a panel placed in viewport
  // coordinates, so the panel goes with it rather than pointing at a row that
  // has left.
  window.addEventListener('scroll', close, true);
}

/**
 * `window.TasksNoteMenu` — the door the quick-search overlay and `seams.ts`
 * come through.
 *
 * ⚠️ ONE PUBLISHER, AT MODULE SCOPE, SO THE GLOBAL IS THERE THE MOMENT THIS
 * FILE RUNS. `web/chrome/SearchOverlayHost.tsx` reads it as it draws each note
 * result's ⋯, and `seams.ts`'s `openNoteMenu()` reads it on a React ⋯ press —
 * neither waits for an effect or a hook.
 *
 * ⚠️ `open` IS EXPORTED SO A REACT ROW CAN OPEN THIS MENU AT ALL — the same
 * reason `web/menu/row.ts` exports its own opener, and the same measurement:
 * react-native-web's `PressResponder.onClick` calls `event.stopPropagation()`
 * unconditionally on every non-disabled `Pressable`, so a press on a Tier A ⋯
 * never reaches the delegated listener below. The right-click path still does,
 * which is why a React NOTE row had a working context menu and a dead ⋯. The
 * bridge is inverted for the press: the component calls this. Nothing a Blade
 * row does changes.
 *
 * ⚠️ AND IT STILL REFUSES TO REPLACE ONE, AND STILL BINDS NOTHING TWICE. The
 * script this replaces opened with `if (window.TasksNoteMenu) { return; }`
 * because the layout loads it on every page while three views used to load it
 * again themselves. ES module semantics make a second evaluation unreachable —
 * one per document, however many entries import it — so this is the guarantee
 * restated rather than a branch anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/liveSave.ts`, `web/drag/engine.ts` and
 * `web/chrome/flashStore.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined' && window.TasksNoteMenu === undefined) {
  window.TasksNoteMenu = {
    TOUCH_QUIET: TOUCH_QUIET,
    fromTouch: fromTouch,
    wornBy: wornBy,
    open: open,
    repaint: repaint,
    act: act
  };

  // ⚠️ THE SCRIPT'S OWN `if (!document.body) { return; }`, KEPT. It was written
  // for a `<script>` in the `<head>`, where `document.body` is null and
  // `appendChild` would throw; a bundled module is deferred and always has one,
  // so this is the guarantee restated rather than a branch a page can take.
  if (document.body !== null) {
    bind();
  }
}
