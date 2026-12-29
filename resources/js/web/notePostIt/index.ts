/**
 * A note as a post-it: read where you are, instead of somewhere else.
 *
 * A note's row on the front page and in a search result was a link to the
 * board's notes tab, so reading four lines of the rota cost you the page you
 * were reading it from — Home came back scrolled to the top with whatever you
 * had open gone. A post-it is the same note laid OVER that page: it opens, it
 * moves, it rolls up to its title bar, and the page underneath never went
 * anywhere.
 *
 * ⚠️ THE PANEL IS BUILT HERE NOW, AND THE WORDS STILL COME FROM THE SERVER.
 * `/notes/{id}/card` used to answer with the whole of the markup because the
 * labels are translations; it answers with the note's facts and its ten words
 * instead, and `./chrome.ts` builds the box from them. Six of those ten are
 * root-group keys the browser's translator cannot reach at all — see
 * {@link NotePostItLabels} and `App\Services\NotePostItChrome`.
 *
 * ⚠️ DESKTOP ONLY, AND THE MOBILE ANSWER IS THE OLD ONE. Below the width at
 * which the notes screen itself becomes one column there is no room to float a
 * window over anything: a post-it would cover the page it is meant to leave
 * standing, and dragging it competes with the scroll. So the press falls
 * through to the anchor and the reader gets the notes tab, exactly as before.
 * Asked per press rather than at load, so a rotated tablet gets the right
 * answer without a reload.
 *
 * ⚠️ AND ONLY A PLAIN PRESS. ⌘-click, middle-click and Shift are the browser's
 * own "open this elsewhere" and they still reach `/notes/{id}/open`, which is a
 * real URL that resolves to a real page. A feature that made a product's links
 * unopenable in a new tab is a feature that took something away.
 *
 * ⚠️ ONE POST-IT PER NOTE. A second press on a note already open raises that
 * one and does not draw another: two boxes of one note, each saving itself on a
 * pause, are two writers racing over one row — and the loser is whichever
 * landed last.
 *
 * ⚠️ WHAT IT SAVES IS THE PROSE AND THE HEADING, AND NOTHING ELSE. `update()`
 * takes only the fields it was sent, so the shelf and the labels are left
 * exactly where they were by never being in the payload.
 *
 * ⚠️ FOUR OF ITS BEHAVIOURS BELONG TO `document`, NOT TO A BOX, and every one
 * of them fails silently if it is ever moved: the click that OPENS one (the
 * only emitter of `data-postit-note` is a React row that renders long after
 * this file evaluates), Escape-to-close, the window `resize` clamp, and the
 * load-time `restore()` — which is not a convenience on top of the feature,
 * it IS the feature.
 */

import { closeOverlayAround } from '../chrome/overlayInert';
import { EDGE, measurable, place as clampInto } from '../float';
import type { LiveSave } from '../liveSave';
import { readAnswer, wire as wireLiveSave } from '../liveSave';
import { when } from '../presented';
import type { ProseWire } from '@piju/core/prose/html';
import { contextFor, renderPaste, toHtml } from '../prose';
import { t } from '../t';
import { loadEditorModule, mountEditorBox, type EditorModule } from '../editorBox';
import { noteTicket } from '../richEditor';
import { buildNotePostIt, richSpec } from './chrome';
import type { NotePostItLabels, NotePostItSpec, RichEditorLabels } from './chrome';

/**
 * The width below which a press opens the notes tab instead.
 *
 * ⚠️ THE NOTES SCREEN'S OWN BREAKPOINT, not a number chosen here. At 767px
 * that page stops being two columns and starts being one at a time, which is
 * the same fact said about the same content: there is no room beside anything
 * at this width, so there is nothing for a post-it to float over. It is also
 * the width at which `app.css` hides `.tasks-postits` outright.
 */
const PHONE = 767;

/** How far each new post-it is dealt from the last, in pixels. */
const CASCADE = 28;

/** How many steps the cascade takes before it starts again. */
const CASCADE_WRAP = 6;

/** Where a first post-it lands. */
const HOME_X = 96;
const HOME_Y = 96;

/**
 * How far a press may travel and still be a press, in pixels.
 *
 * ⚠️ IT IS WHAT MAKES THE HEADING BOTH A HANDLE AND A CONTROL. The bar's title
 * is most of the bar, so it has to drag; it is also what opens the rename
 * field, so it has to click. The pointer is the only thing that knows which —
 * and every real press moves it a pixel or two, so marking the box on the first
 * `pointermove` made "the box was dragged" true of ordinary clicks and stopped
 * the rename opening at all.
 */
const SLOP = 4;

/**
 * Where a note's heading is written on a row, on each screen that draws one.
 *
 * ⚠️ FIVE SPELLINGS OF ONE THING — four classes and, since /search became
 * React, an attribute. Each screen dresses its row for the list it is in:
 * Home's card, the notes tab, the quick-search overlay, /search as Blade drew
 * it, and everything React draws, which has no class to be found by at all.
 * What they all share is `data-note-row`, which is how the row menu finds
 * them, and this is the heading INSIDE it. {@see named}.
 *
 * ⚠️ TWO OF THE FOUR CLASSES MATCH NOTHING IN THE TREE TODAY.
 * `.tasks-search-note-title` appears only in this string, and
 * `.tasks-search-result-title` joined it in round 4b-i, when the quick-search
 * overlay became React (`resources/js/ui/app/search/SearchOverlay.tsx`) and
 * its note heading started wearing `[data-note-title]` — the same attribute
 * `NoteRow.tsx` already wears, and the reason this selector list needed no
 * new member for the port. Both are carried across verbatim rather than
 * quietly dropped: a selector removed in a port is indistinguishable from one
 * lost in one, and whether the dead spellings go is a question for their
 * owner.
 *
 * ⚠️ AND IT IS SCOPED, WHICH IS WHAT KEEPS IT OFF THE NOTES SCREEN'S OWN
 * `[data-note-title]` — an `<input>` `notes.js` live-saves. {@see named} only
 * ever asks INSIDE a `[data-note-row="{id}"]`, and no field wearing that
 * attribute is drawn inside one.
 */
const ROW_TITLES = '.tasks-home-event-title, .tasks-notes-row-title,'
  + ' .tasks-search-note-title, .tasks-search-result-title,'
  + ' [data-note-title]';

/**
 * The smallest a post-it may be dragged, in pixels.
 *
 * ⚠️ A FLOOR, NOT A PREFERENCE. Below these the bar's three buttons start
 * eating the title and the panel stops being able to show a line of prose — a
 * box somebody can accidentally drag into a 20px square is a box they then have
 * to find the corner of again.
 */
const MIN_W = 220;
const MIN_H = 120;

/**
 * Which post-its are up, where they are, and which are rolled shut.
 *
 * ⚠️ THE OPEN SET IS THE POINT, not the geometry. A post-it that vanished on
 * the next navigation would be a worse way of reading a note than the link it
 * replaced: you stick one to the screen precisely so it is still there while
 * you go and do the thing it is about. So the three facts are kept together and
 * every page in the product puts them back — see {@link restore}.
 *
 * ⚠️ localStorage, AND PER BROWSER RATHER THAN PER ADMIN: what is on this
 * screen changes nothing anybody else can see, so it needs no round trip, no
 * edit right and no column. It also means a post-it belongs to the screen it
 * was stuck to, which is what a post-it has always meant.
 *
 * ⚠️ AND IT IS FURNITURE, NEVER THE NOTE. Nothing here is a copy of any prose:
 * what is stored is an id and three numbers, and the note itself is asked for
 * again on every page.
 *
 * ⚠️ THE KEY AND THE FIELD NAMES ARE LOAD-BEARING AND THIS PORT DOES NOT MOVE
 * THEM. Every failure mode of a shape change here is silent: a renamed key
 * loses every post-it a reader had up, `open` read as truthy rather than
 * `=== true` loses them just as quietly, and stringified `x`/`y` reads as "the
 * app forgot where I put them". A new shape would need a NEW key and a one-time
 * read of the old, because {@link remembered} cannot tell a v1 entry from a
 * corrupt one.
 */
const STORE = 'app.postits';

/** One post-it's place on the screen, as it is written down. */
interface Spot {
  /** `Math.round` of the box's viewport left — the layer is `position: fixed`. */
  x: number;
  /** `Math.round` of the box's viewport top. */
  y: number;
  /** Whether it is rolled up to its title bar. */
  shaded: boolean;
  /** Whether it is up. `false` is a close; the geometry survives. */
  open: boolean;
  /**
   * Its width, PRESENT ONLY once somebody has dragged the corner. A box nobody
   * sized is content-sized on purpose, and freezing today's measurement would
   * make the next paragraph open behind a scrollbar.
   */
  w?: number;
  /**
   * Its height, from `data-postit-height` and never from `offsetHeight` —
   * while the box is rolled up, `offsetHeight` IS the title bar.
   */
  h?: number;
}

/**
 * The store as it comes back — every field optional, because what is in
 * `localStorage` is a string this process did not write.
 */
type Remembered = Record<string, Partial<Spot> | undefined>;

/**
 * The live-save handle, with the rename controller bolted on.
 *
 * ⚠️ A PROPERTY HUNG ON THE HANDLE, AND `LiveSave` IS NOT WIDENED FOR IT.
 * {@link shut} reaches for it to settle an open field before the flush; it is
 * this surface's business and no other caller of `wire()` has one.
 */
type PostItSave = LiveSave & { rename?: Rename | null };

/** What {@link renaming} answers with — what {@link shut} and `say()` owe the field. */
interface Rename {
  /** Keep an open rename, quietly, before the flush that is about to happen. */
  settle(): void;
  /** Put the name back to what the server last confirmed. */
  restore(title: string): void;
}

/** One post-it on the screen. */
interface Held {
  box: HTMLElement;
  live: PostItSave | null;
  /** The port editor's teardown, where the port mounted one. */
  unwire?: () => void;
}

/** One `/card` answer, read. */
export interface Card {
  spec: NotePostItSpec;
  labels: NotePostItLabels;
}

/** The live nodes a port's editor answers with. */
export interface PostItEditor {
  box: HTMLElement;
  field: HTMLTextAreaElement;
  unwire(): void;
}

/**
 * What a host other than the web page supplies — the desktop sets
 * `window.PijuPostItPort` BEFORE it imports this file, which reads it once.
 * Every member but `card` is optional, and absent is today's web behaviour.
 */
export interface PostItPort {
  /**
   * A card; `null` for "not here yet" (a restore keeps its entry); a rejection
   * carrying `gone: true` for a note that is not coming back (forgotten).
   */
  card(id: number): Promise<Card | null>;
  /** Carry one save instead of posting it to the card's `saveUrl`. */
  send?(id: number, fields: Record<string, unknown>): Promise<Record<string, unknown>>;
  /**
   * Mount an editor into the panel that holds `[data-rich]`, and answer with
   * the LIVE nodes — a mount that replaces the box leaves the built ones dead.
   */
  editor?(host: HTMLElement, spec: NotePostItSpec): PostItEditor;
  /** What restore waits for — the desktop's first projection. */
  ready?(): Promise<unknown>;
  /** Say a refused press, in place of `window.TasksFlash`. */
  flash?(message: string): void;
  /**
   * Where the desk is kept, in place of {@link STORE} — the desktop's
   * `app.postits:<profileId>`, so one profile never restores another's. Asked
   * with the post-it's id where the entry is one box's, so a box keeps the
   * desk it opened on.
   */
  storeKey?(id?: number): string;
  /**
   * A window of its own (the desktop's `postit.html`): the OS moves and sizes
   * it, so the box is neither dragged nor gripped, and nothing is kept.
   */
  native?: boolean;
  /** Asked before a post-it is drawn: `false`, and nothing is — the host shows it elsewhere. */
  beforeShow?(id: number): boolean;
}

/** The post-its on screen, by note id. */
const open: Record<number, Held | undefined> = {};

/**
 * Which post-it is in front of which, back to front.
 *
 * ⚠️ AN ORDER, NOT A COUNTER, and it is what lets raising be a restyle rather
 * than a DOM move. Both of the obvious implementations are wrong: bumping a
 * z-index on every raise walks upwards for as long as the page is open and
 * eventually reaches the row menus' own layer, and re-appending the box to the
 * layer RE-PARENTS IT — which destroys any selection inside it and cancels the
 * caret placement of the very press that raised it. A list re-styled from its
 * own indices has neither problem.
 */
const stack: number[] = [];

/**
 * The notes whose panel has been asked for and has not arrived.
 *
 * ⚠️ `open` IS NOT ENOUGH, and the gap is a whole round trip wide. A note is
 * only in `open` once its answer is back, so two presses inside that window
 * both find nothing, both fetch, and both draw — two boxes of one note, each
 * saving itself on a pause, are two writers racing over one row. The panel also
 * carries ids built from the note id, so the second box would duplicate every
 * one of them.
 */
const asking: Record<number, boolean | undefined> = {};

/** How many have been opened, for the cascade to count off. */
let dealt = 0;

let layer: HTMLElement | null = null;

/**
 * An event target, where it is an element that can be asked about its
 * ancestors.
 *
 * ⚠️ THE GUARD IS THE SCRIPT'S AND IT IS LOAD-BEARING IN TWO DIRECTIONS. The
 * drag STANDS DOWN on a target it cannot ask (`!event.target.closest` was a
 * bare return), while the bar's double-click goes AHEAD on one. Reading them
 * both as "no match" would start a drag from a text node and stop a roll-up.
 *
 * @param target
 */
function asElement(target: EventTarget | null): Element | null {
  const node = target as Element | null;

  return node !== null && typeof node.closest === 'function' ? node : null;
}

/** A value that can be read as a bag of fields. */
function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
}

/**
 * Whether this window is too narrow to float anything over anything.
 */
function tooNarrow(): boolean {
  // A host that shows post-its elsewhere (the desktop's own windows) is never too narrow.
  return !rawPort()?.beforeShow && window.innerWidth <= PHONE;
}

/**
 * Whether a pane on this page is already editing that note.
 *
 * ⚠️ TWO EDITORS OF ONE NOTE ON ONE SCREEN IS THE ONE THING TO REFUSE, and this
 * is where the refusal has to live. `web/noteMenu.ts` asks the same question
 * before offering "Open as post-it", which covers the one path somebody could
 * reach it by DELIBERATELY — and leaves the two that arrive by themselves:
 * {@link restore} puts a post-it back on the notes tab whatever is in the pane,
 * and a reader who then clicks that note in the list opens the pane on top of
 * it. Both surfaces save on a pause, both post `body` to the same endpoint, and
 * the one that writes last wins with whatever it was holding.
 *
 * ⚠️ THE PANE IS THE ONE THAT STAYS. It is the bigger box, it is the screen the
 * reader is on, and it has the heading and the filing beside it.
 *
 * @param id
 */
function beingEdited(id: number): boolean {
  return document.querySelector('[data-note-live="' + String(id) + '"]') !== null;
}

/**
 * The key the desk is kept under — the port's, else the web's own.
 *
 * @param [id] The post-it the entry is about.
 */
function storeKey(id?: number): string {
  const host = rawPort();

  return host && host.storeKey ? host.storeKey(id) : STORE;
}

/**
 * Everything this browser remembers about where post-its go.
 *
 * ⚠️ IT CAN THROW, not merely come back empty. A private window, a browser set
 * to block site data and a thumbnail capture all make the accessor itself
 * raise — so this is wrapped, and an unreadable store is simply a reader who
 * has never moved one.
 *
 * ⚠️ AND EVERY ENTRY IS CHECKED, NOT ONLY THE TOP LEVEL. What comes back is a
 * string this process did not write: a store left by a future version, a write
 * torn in half, or one somebody edited by hand. `{"42":null}` parses to an
 * object and used to be handed straight on, where `spot.open` threw a
 * TypeError — inside {@link restore}, at module scope, with no catch above it,
 * in the LAYOUT entry. One malformed key took the whole entry down, and
 * `web/noteMenu` is imported after this file, so the note row menu died with
 * it on every page in the product until that reader cleared their site data.
 * A bad entry must cost a reader one post-it, never the page.
 *
 * ⚠️ WHAT IS DROPPED IS ONLY WHAT IS NOT AN OBJECT. An entry carrying fields
 * this version has never heard of is kept whole — a newer shape must survive a
 * downgrade, and `keep()` writes back what this answers. The reads themselves
 * are typed defensively either way ({@link mount} asks `typeof spot.x ===
 * 'number'` before it uses one), so the only thing this has to guarantee is
 * that a member access cannot raise.
 *
 * @param [id] The post-it asking, where it is one box's entry.
 */
function remembered(id?: number): Remembered {
  if (rawPort()?.native) {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(storeKey(id));
    const read: unknown = raw ? JSON.parse(raw) : null;

    if (read === null || typeof read !== 'object' || Array.isArray(read)) {
      return {};
    }

    const all: Remembered = {};

    for (const key of Object.keys(read)) {
      const spot: unknown = (read as Record<string, unknown>)[key];

      if (spot !== null && typeof spot === 'object' && !Array.isArray(spot)) {
        all[key] = spot as Partial<Spot>;
      }
    }

    return all;
  } catch (error) {
    return {};
  }
}

/**
 * Write the whole store back.
 *
 * @param all
 * @param [id] The post-it the write is about.
 */
function keep(all: Remembered, id?: number): void {
  if (rawPort()?.native) {
    return;
  }

  try {
    window.localStorage.setItem(storeKey(id), JSON.stringify(all));
  } catch (error) {
    // A store that will not take it is a post-it that does not come back,
    // which costs the reader one press. Nothing is lost: the note itself was
    // written to the database by `web/liveSave.ts`.
  }
}

/**
 * Keep where one post-it is, whether it is rolled up, and that it is up.
 *
 * @param id
 * @param spot
 */
function remember(id: number, spot: Spot): void {
  const all = remembered(id);

  all[String(id)] = spot;
  keep(all, id);
}

/**
 * Stop putting one post-it back, without forgetting where it was.
 *
 * ⚠️ THE SPOT SURVIVES A CLOSE. Somebody who dragged a note to the corner of
 * their second screen means it about that note, not about that session — so
 * closing takes it down and re-opening puts it back where they left it.
 *
 * @param id
 */
function lower(id: number): void {
  const all = remembered(id);
  const spot = all[String(id)];

  if (!spot) {
    return;
  }

  spot.open = false;
  keep(all, id);
}

/**
 * Forget a post-it entirely.
 *
 * ⚠️ FOR A NOTE THAT WILL NOT COME BACK — deleted, or on a board this reader
 * has since lost. Left in the store it would be a fetch that 404s on every page
 * in the product for as long as this browser keeps its site data.
 *
 * @param id
 */
function forget(id: number): void {
  const all = remembered(id);

  if (!Object.prototype.hasOwnProperty.call(all, String(id))) {
    return;
  }

  delete all[String(id)];
  keep(all, id);
}

/**
 * Where this post-it is now, as two numbers.
 *
 * @param box
 */
function spotOf(box: HTMLElement): { x: number; y: number } {
  const at = box.getBoundingClientRect();

  return { x: Math.round(at.left), y: Math.round(at.top) };
}

/**
 * Write down where one post-it is and what state it is in.
 *
 * @param box
 */
function record(box: HTMLElement): void {
  const at = spotOf(box);
  const spot: Spot = {
    x: at.x,
    y: at.y,
    shaded: box.classList.contains('is-shaded'),
    open: true
  };

  // ⚠️ ONLY ONCE SOMEBODY HAS SIZED IT. A box nobody dragged the corner of is
  // content-sized, and writing down whatever it happens to measure today would
  // freeze it at the length of the note as it was — so the next paragraph would
  // open behind a scrollbar rather than making the box taller.
  if (box.classList.contains('is-sized')) {
    spot.w = Math.round(box.offsetWidth);
    // ⚠️ THE ATTRIBUTE, NOT `offsetHeight`. Rolling a sized box up is a save,
    // and while it is rolled up its height IS the bar — recorded from the box,
    // a post-it put away and reopened would come back 24px tall for ever.
    spot.h = Number(box.getAttribute('data-postit-height')) || Math.round(box.offsetHeight);
  }

  remember(Number(box.getAttribute('data-postit')), spot);
}

/** The editor module, as loaded. */
type RichEditor = EditorModule;

let editor: RichEditor | null = null;
let editorAsked: Promise<RichEditor | null> | null = null;

/**
 * Make sure the editor is there, then answer with it.
 *
 * ⚠️ THIS EXISTS SO THE PRODUCT DOES NOT SHIP AN EDITOR TO EVERY PAGE. A
 * post-it can be restored anywhere, so the layout used to load the editor
 * everywhere to be ready for one — ~169KB of source decompressed and parsed on
 * the settings screens, the bin and the stats page, none of which has a box to
 * edit or a way to open a post-it. The dependency is real only on the path that
 * actually draws one, and `import()` is a split point: a STATIC import here
 * would put the whole editor back into the layout entry on every page in the
 * product.
 *
 * ⚠️ THE SEVEN VIEWS THAT EDIT PROSE STILL LOAD IT THEMSELVES, so on a board,
 * the notes tab or a task page the chunk is already in the module registry and
 * this resolves without a request.
 *
 * ⚠️ IT RESOLVES EITHER WAY, and a failure is not an error the reader is shown
 * — see the caller. A post-it whose prose is server-rendered is still perfectly
 * readable without the editor; what it must not be is a box that LOOKS writable
 * and silently saves nothing.
 *
 * ⚠️ AND A FAILURE IS FORGOTTEN, so the next post-it tries again rather than
 * inheriting one bad moment on the network for the life of the page.
 */
function withEditor(): Promise<RichEditor | null> {
  if (editor !== null) {
    return Promise.resolve(editor);
  }

  if (editorAsked !== null) {
    return editorAsked;
  }

  editorAsked = loadEditorModule()
    .then(function (module): RichEditor {
      editor = module;
      module.renderPastesWith(renderPaste);

      return module;
    })
    .catch(function (): null {
      editorAsked = null;

      return null;
    });

  return editorAsked;
}

/**
 * The layer every post-it is drawn into.
 *
 * ⚠️ FIXED, AND IT DOES NOT TAKE THE POINTER. `pointer-events: none` on the
 * layer with `auto` on the boxes inside it is what keeps a full-window element
 * from swallowing every press on the page it is laid over.
 *
 * ⚠️ AND IT SITS BELOW THE ROW MENUS. `.tasks-menu` is 1030 and is appended to
 * `<body>`, so a note's own menu opened from a row underneath still paints over
 * the post-it rather than behind it.
 *
 * ⚠️ RE-CREATED IF IT WAS TAKEN AWAY. Something that replaced the body leaves
 * the cached node disconnected, and appending to it draws nothing at all.
 */
function board(): HTMLElement {
  if (layer !== null && layer.isConnected) {
    return layer;
  }

  layer = document.createElement('div');
  layer.className = 'tasks-postits';
  document.body.appendChild(layer);

  return layer;
}

/**
 * Write the running order onto the boxes.
 */
function restack(): void {
  stack.forEach(function (id, index) {
    const held = open[id];

    if (held !== undefined) {
      held.box.style.zIndex = String(index + 1);
    }
  });
}

/**
 * Put a post-it in front of the others.
 *
 * ⚠️ IT NEITHER MOVES THE NODE NOR COUNTS UPWARDS — see {@link stack} for why
 * both of those are wrong. The order is a list, and the z-index of each box is
 * simply its place in it; the layer is its own stacking context at 1010, so
 * these numbers cannot reach the row menus at 1030 however many are up.
 *
 * @param box
 */
function raise(box: HTMLElement): void {
  const id = Number(box.getAttribute('data-postit'));
  const at = stack.indexOf(id);

  // ⚠️ `at !== -1` FIRST, and it is not padding: on an empty stack
  // `stack.length - 1` is -1 too, so a bare comparison reads the FIRST post-it
  // ever opened as "already in front" and returns before it is ever given a
  // z-index at all.
  if (at !== -1 && at === stack.length - 1) {
    return;
  }

  if (at !== -1) {
    stack.splice(at, 1);
  }

  stack.push(id);
  restack();
}

/**
 * Put a post-it where it was asked for, without letting it off the screen.
 *
 * ⚠️ THE BAR IS WHAT IS KEPT ON SCREEN, not the whole box — which is the one
 * thing this asks of the shared clamp that a menu does not. A post-it taller
 * than the window would otherwise be pushed up until its title bar left the
 * top, and the title bar is the only part of it that can be grabbed.
 *
 * ⚠️ AND THE CLAMP REFUSES A BOX IT CANNOT MEASURE, which is what this needs on
 * a window narrow enough for the stylesheet to have hidden the whole layer.
 *
 * @param box
 * @param x
 * @param y
 * @returns Whether the box was actually moved.
 */
function place(box: HTMLElement, x: number, y: number): boolean {
  const bar = box.querySelector('[data-postit-bar]') as HTMLElement | null;

  return clampInto(box, x, y, bar === null ? 0 : bar.offsetHeight);
}

/**
 * Give one post-it a size, and remember that it has one.
 *
 * ⚠️ CLAMPED TO THE WINDOW AS WELL AS TO THE FLOOR. A box dragged wider than
 * the screen is one whose grip has just left it, with nothing to grab and no
 * way back short of clearing the store.
 *
 * @param box
 * @param width
 * @param height
 * @param [from] The box's top-left, where the caller already knows it. Measured
 *        here when absent — during a resize drag this runs on every
 *        `pointermove`, and reading the rect here is a forced synchronous
 *        layout immediately after the previous move wrote a width and a height.
 *        The corner cannot move the box's top-left, so {@link resizable}
 *        measures it once at pointerdown.
 */
function size(box: HTMLElement, width: number, height: number, from?: { left: number; top: number }): void {
  const at = from ?? box.getBoundingClientRect();
  const most = {
    width: window.innerWidth - at.left - EDGE,
    height: window.innerHeight - at.top - EDGE
  };

  const tall = Math.max(MIN_H, Math.min(height, most.height));

  box.classList.add('is-sized');
  box.style.width = String(Math.max(MIN_W, Math.min(width, most.width))) + 'px';
  box.style.height = String(tall) + 'px';
  // ⚠️ THE HEIGHT IS ALSO KEPT ON THE ELEMENT, because rolling the box up has
  // to TAKE the inline height off — an explicit height with the panel hidden is
  // an empty yellow rectangle where a title bar should be — and unrolling has
  // to put the same one back. `offsetHeight` cannot answer that: while it is
  // rolled up, that is the bar.
  box.setAttribute('data-postit-height', String(tall));
}

/**
 * Roll a post-it up to its title bar, or unroll it.
 *
 * ⚠️ `aria-expanded` IS THE STATE and the class only draws it. A reader who
 * cannot see the chevron turn needs the control itself to say which of the two
 * it is about to do.
 *
 * ⚠️ THE TWO WORDS ARE THE SERVER'S, WHICH IS NEW AND IS THE POINT. The button
 * used to be DRAWN from the root-group copy of `app.postit_shade` and
 * RELABELLED from the `js` copy — two copies of one string on one control, kept
 * in step by nothing. One builder, one source, both words as props.
 *
 * @param box
 * @param labels
 * @param shaded
 * @param write Whether to write the choice down. False while a remembered
 *        post-it is being put back, which is the store telling the page rather
 *        than the page telling the store.
 */
function shade(box: HTMLElement, labels: NotePostItLabels, shaded: boolean, write: boolean): void {
  const button = box.querySelector('[data-postit-shade]');
  const glyph = button === null ? null : button.querySelector('i');
  const word = shaded ? labels.unshade : labels.shade;

  box.classList.toggle('is-shaded', shaded);

  // ⚠️ A ROLLED-UP BOX IS THE BAR AND NOTHING ELSE. The panel is hidden by the
  // stylesheet, but an inline height set by the grip would hold the box open
  // around it — a 419px empty rectangle with a title bar at the top of it.
  // Taken off here and put back from the attribute, so the size somebody chose
  // survives being rolled up and down.
  if (box.classList.contains('is-sized')) {
    // ⚠️ THE ATTRIBUTE IS CHECKED, NOT DEFAULTED. `(attr || '') + 'px'` reads
    // as a fallback and is not one: with the attribute gone it assigns the
    // string "px", which is not a length, so the browser discards the
    // declaration and the box silently keeps whatever height rolling it up left
    // behind. Nothing to put back is a reason to leave the height alone, not to
    // write a broken one.
    const tall = box.getAttribute('data-postit-height');

    if (shaded) {
      box.style.height = '';
    } else if (tall) {
      box.style.height = tall + 'px';
    }
  }

  if (button !== null) {
    button.setAttribute('aria-expanded', shaded ? 'false' : 'true');
    button.setAttribute('title', word);
    button.setAttribute('aria-label', word);
  }

  if (glyph !== null) {
    glyph.className = 'fas ' + (shaded ? 'fa-chevron-down' : 'fa-chevron-up');
  }

  // ⚠️ A ROLLED-UP POST-IT IS SHORTER, so the clamp that kept its bar on screen
  // may now be holding it further up than it needs to be — and unrolling one
  // near the foot of the window would otherwise put its prose off the bottom.
  const here = spotOf(box);

  place(box, here.x, here.y);

  // ⚠️ AFTER THE CLAMP, NOT BEFORE IT. Recorded first, the store keeps the
  // position the box had a moment ago rather than the one it ends up at — so a
  // post-it rolled up near the foot of the window is restored on the next page
  // load a few pixels from where its reader left it, every time.
  if (write) {
    record(box);
  }
}

/**
 * Drag one post-it by its title bar.
 *
 * ⚠️ THE BUTTONS ON THE BAR ARE NOT THE HANDLE. Close, roll-up and the link out
 * are all on it, and a drag started from one of them is a one-pixel move that
 * eats the press — so the drag stands down on anything with a control of its
 * own. The TITLE is still a handle: it is most of the bar, and standing down on
 * it would leave a rolled-up post-it with nowhere to grab.
 *
 * ⚠️ POINTER CAPTURE, so a fast drag that leaves the bar behind keeps moving
 * the box rather than dropping it wherever the pointer last was still over it.
 *
 * @param box
 * @param labels
 */
function draggable(box: HTMLElement, labels: NotePostItLabels): void {
  const bar = box.querySelector('[data-postit-bar]');

  if (bar === null) {
    return;
  }

  let from: { x: number; y: number; at: { x: number; y: number } } | null = null;

  bar.addEventListener('pointerdown', function (event) {
    const press = event as PointerEvent;
    const target = asElement(press.target);

    // A native window is moved by the OS: its bar is a drag region.
    if (press.button !== 0 || target === null || rawPort()?.native) {
      return;
    }

    // ⚠️ THE RENAME FIELD IS NOT A HANDLE EITHER, and it is here rather than
    // beside the title for a reason: `preventDefault()` below is what stops a
    // drag selecting text, and on a field it is also what stops the press
    // putting a caret where it was aimed.
    // ⚠️ THE COLOUR TOGGLE AND ITS MENU ARE PRESSES OF THEIR OWN TOO, the
    // same reason close/shade are here. Without this, `setPointerCapture()`
    // below steals the press before the toggle's own `click` ever fires — a
    // button that visibly depresses and does nothing, in every real browser,
    // on every attempt.
    if (target.closest(
      '[data-postit-close], [data-postit-shade], [data-postit-rename], [data-postit-colour-toggle],'
      + ' [data-postit-colours], a'
    )) {
      return;
    }

    const at = box.getBoundingClientRect();

    from = {
      x: press.clientX - at.left,
      y: press.clientY - at.top,
      // Where the press started, for the slop test below.
      at: { x: press.clientX, y: press.clientY }
    };
    // ⚠️ CLEARED HERE, READ BY THE RENAME. A press on the heading is both "grab
    // this" and "rename this", and only the pointer knows which: a press that
    // MOVED the box is a drag, and the click that follows it must not open a
    // field. See {@link renaming}.
    box.removeAttribute('data-postit-moved');
    raise(box);
    box.classList.add('is-moving');
    bar.setPointerCapture(press.pointerId);
    press.preventDefault();
  });

  bar.addEventListener('pointermove', function (event) {
    const move = event as PointerEvent;

    if (from === null) {
      return;
    }

    // ⚠️ A PRESS IS NOT A DRAG UNTIL IT HAS TRAVELLED. See {@link SLOP}.
    if (Math.abs(move.clientX - from.at.x) + Math.abs(move.clientY - from.at.y) > SLOP) {
      box.setAttribute('data-postit-moved', '');
    }

    place(box, move.clientX - from.x, move.clientY - from.y);
  });

  /**
   * Let go, and keep where it landed.
   *
   * ⚠️ A FUNCTION EXPRESSION RATHER THAN A DECLARATION, because a hoisted one
   * would be created before the `bar === null` guard above and would see the
   * wider type. Nothing about the behaviour changes; the narrowing does.
   *
   * @param event
   */
  const drop = function (event: Event): void {
    const up = event as PointerEvent;

    if (from === null) {
      return;
    }

    from = null;
    box.classList.remove('is-moving');

    if (typeof bar.hasPointerCapture === 'function' && bar.hasPointerCapture(up.pointerId)) {
      bar.releasePointerCapture(up.pointerId);
    }

    record(box);
  };

  bar.addEventListener('pointerup', drop);
  // ⚠️ AND A GESTURE THE BROWSER TOOK AWAY ENDS IT TOO. Without this a lost
  // capture leaves the drag latched and the box following the pointer with no
  // button held.
  bar.addEventListener('pointercancel', drop);

  // ⚠️ THE BAR IS ALSO A SWITCH, which is what a title bar is on every desktop
  // that has ever had one. Only where the press was not a drag: `is-moving` is
  // off by the time this fires on a real double click.
  bar.addEventListener('dblclick', function (event) {
    // ⚠️ AND NOT ON THE HEADING, which is now a press of its own. A
    // double-click there is somebody selecting a word in the name they have
    // just opened for editing; rolled up on top of that, the box would shut
    // over the field they were typing in.
    const target = asElement(event.target);

    if (target !== null
      && target.closest(
        '[data-postit-close], [data-postit-shade], [data-postit-title], [data-postit-rename],'
        + ' [data-postit-colour-toggle], [data-postit-colours], a'
      )) {
      return;
    }

    shade(box, labels, !box.classList.contains('is-shaded'), true);
  });
}

/**
 * Drag one post-it's corner.
 *
 * ⚠️ A GRIP RATHER THAN CSS `resize`, and the editor is the reason: the native
 * handle needs `overflow` on the element it sits on, and the `/` menu, the link
 * panel and the format popover are all absolutely positioned inside
 * `.tasks-rich` — an `overflow` anywhere above them clips every one.
 *
 * ⚠️ AND IT MEASURES FROM THE POINTER'S OFFSET INSIDE THE CORNER, not from the
 * pointer alone: grabbing the middle of a 16px grip and dragging would
 * otherwise snap the box 8px smaller before it moved at all.
 *
 * @param box
 */
function resizable(box: HTMLElement): void {
  const grip = box.querySelector('[data-postit-resize]');

  if (grip === null || rawPort()?.native) {
    return;
  }

  let from: { x: number; y: number; left: number; top: number } | null = null;

  grip.addEventListener('pointerdown', function (event) {
    const press = event as PointerEvent;

    if (press.button !== 0) {
      return;
    }

    const at = box.getBoundingClientRect();

    from = {
      x: press.clientX - at.right,
      y: press.clientY - at.bottom,
      left: at.left,
      top: at.top
    };
    raise(box);
    box.classList.add('is-moving');
    grip.setPointerCapture(press.pointerId);
    press.preventDefault();
    press.stopPropagation();
  });

  grip.addEventListener('pointermove', function (event) {
    const move = event as PointerEvent;

    if (from === null) {
      return;
    }

    size(
      box,
      move.clientX - from.x - from.left,
      move.clientY - from.y - from.top,
      from
    );
  });

  /**
   * Let go, and keep the size it landed on.
   *
   * ⚠️ A FUNCTION EXPRESSION, for {@link draggable}'s reason above.
   *
   * @param event
   */
  const done = function (event: Event): void {
    const up = event as PointerEvent;

    if (from === null) {
      return;
    }

    from = null;
    box.classList.remove('is-moving');

    if (typeof grip.hasPointerCapture === 'function' && grip.hasPointerCapture(up.pointerId)) {
      grip.releasePointerCapture(up.pointerId);
    }

    record(box);
  };

  grip.addEventListener('pointerup', done);
  grip.addEventListener('pointercancel', done);

  // ⚠️ BACK TO THE CONTENT'S OWN SIZE, which is the way out of a box dragged to
  // a shape somebody regrets — and the only way there is, since a size once set
  // never un-sets itself.
  grip.addEventListener('dblclick', function (event) {
    event.preventDefault();
    event.stopPropagation();
    box.classList.remove('is-sized');
    box.removeAttribute('data-postit-height');
    box.style.width = '';
    box.style.height = '';
    record(box);
  });
}

/**
 * Put a note's new name everywhere this page already said the old one.
 *
 * ⚠️ THE ROWS ARE NOT THE POST-IT'S, and that is exactly why this exists. A
 * post-it is opened OVER the page a note was pressed on, and that page is still
 * there behind it with the note's old heading on it — Home's card, a search
 * result, the modal's list, the notes tab itself. Leaving them is the page
 * disagreeing with itself about a fact the reader has just changed.
 *
 * ⚠️ THE THUMBTACK IS NOT PART OF THE HEADING. It lives INSIDE that span on
 * three of the five, so `textContent` would take it off.
 *
 * @param id
 * @param title
 */
function named(id: number, title: string): void {
  const rows = document.querySelectorAll('[data-note-row="' + String(id) + '"]');

  rows.forEach(function (row) {
    const label = row.querySelector(ROW_TITLES);

    if (label === null) {
      return;
    }

    const pin = label.querySelector('.tasks-notes-row-pin');

    label.textContent = title;

    if (pin !== null) {
      label.insertBefore(pin, label.firstChild);
    }
  });
}

/**
 * Rename a note from its own title bar.
 *
 * ⚠️ THE FIELD IS BUILT SHUT AND THIS IS ONLY THE SWAP.
 *
 * ⚠️ WHAT IS BEING TYPED IS NOT WHAT IS BEING SAVED. `heading` holds the name
 * the reader has COMMITTED, and it is that — never the field — that `reading()`
 * answers with, so a body pause landing mid-rename cannot write half a heading.
 * Committing is what moves it, and the flush that follows is the save.
 *
 * ⚠️ AND A DRAG IS NOT A PRESS. The heading is most of the bar and is still a
 * handle; `data-postit-moved` is what {@link draggable} leaves behind, and the
 * click at the end of a real drag is refused by it.
 *
 * @param box
 * @param live The live-save handle, for the flush a commit owes.
 * @param heading What the reader has committed so far.
 */
function renaming(box: HTMLElement, live: PostItSave, heading: { title: string | null }): Rename | null {
  const span = box.querySelector('[data-postit-title]') as HTMLElement | null;
  const field = box.querySelector('[data-postit-rename]') as HTMLInputElement | null;

  if (span === null || field === null) {
    return null;
  }

  // An input's `ch` unit measures the zero glyph, not this title's glyphs.
  // Narrow letters made a long name claim far more of the draggable bar.
  let ruler: CanvasRenderingContext2D | null | undefined;

  /**
   * Put the heading back and take the field away.
   *
   * @param refocus Whether focus is ours to move. False where the field lost it
   *        to somewhere else on the page — taking it back would drag the reader
   *        out of whatever they pressed.
   */
  function close(refocus: boolean): void {
    field!.hidden = true;
    span!.hidden = false;

    if (refocus) {
      span!.focus();
    }
  }

  /**
   * Size the field to the name in it.
   *
   * ⚠️ A FULL-WIDTH FIELD IS A FORM, and the bar is not one. What this control
   * is is the heading, opened for typing — so it is as wide as the heading and
   * grows with it, up to the room the bar has.
   */
  function fit(): void {
    if (ruler === undefined) {
      try { ruler = document.createElement('canvas').getContext('2d'); }
      catch { ruler = null; }
    }
    if (ruler) {
      const style = getComputedStyle(field!);
      ruler.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      field!.style.width = `${Math.max(40, Math.ceil(ruler.measureText(field!.value || ' ').width + 8))}px`;
    } else {
      field!.style.width = `${Math.max(6, field!.value.length + 1)}ch`;
    }
  }

  function openField(): void {
    if (!field!.hidden) {
      return;
    }

    // ⚠️ SEEDED FROM THE COMMITTED NAME, not left as it was: re-opening the
    // field on an abandoned edit would resurrect a name the reader had already
    // taken back, and `onSaved` leans on this — it refuses to write a server's
    // answer into a field somebody's caret is in, on the promise that "the
    // field catches up when it is next opened".
    //
    // ⚠️ AND IT IS THE SECOND OF TWO WRITERS, WHICH IS WHY NO TEST CAN SEE IT
    // ALONE. The Escape handler below assigns `heading.title` to the field
    // before it hides it, and `Rename.restore()` assigns the confirmed name
    // too — so every path that can close this field leaves the two already in
    // step, and deleting this line reds nothing. It is kept as the statement
    // the rule belongs to (the field is seeded from the heading, whatever
    // closed it) rather than as a defence anything currently needs; see
    // `web/__tests__/notePostIt.test.ts`'s "re-opening the field offers the
    // committed name", which is about the rule and passes on either writer.
    field!.value = heading.title ?? '';
    fit();
    span!.hidden = true;
    field!.hidden = false;
    field!.focus();

    if (typeof field!.select === 'function') {
      field!.select();
    }
  }

  /**
   * Keep what was typed.
   *
   * ⚠️ THE BAR IS WRITTEN AT ONCE AND THE SERVER MAY DISAGREE. An emptied
   * heading is stored as the product's word for an untitled note, which comes
   * back in the answer — see {@link saving}, which writes it over this.
   *
   * @param refocus
   * @param [quiet] Move the name without asking for a save — for the caller
   *        that is about to flush anyway. Two flushes of one rename is one
   *        request and then a second, identical one.
   */
  function commit(refocus: boolean, quiet?: boolean): void {
    const typed = field!.value;

    close(refocus);

    if (typed === heading.title) {
      return;
    }

    heading.title = typed;

    // ⚠️ AN EMPTIED HEADING IS NOT SHOWN AS NOTHING. The span is what
    // `aria-labelledby` names the whole panel from and the only thing there is
    // to press to rename it again — blanked, it collapses to the two pixels of
    // its own padding and the post-it announces itself from the tooltip as
    // "Rename this note". The name on screen stays as it was until the server
    // answers with the word it stores for an untitled note; only the PAYLOAD is
    // empty.
    if (typed !== '') {
      span!.textContent = typed;
      named(Number(box.getAttribute('data-postit')), typed);
    }

    if (!quiet) {
      live.flush();
    }
  }

  // ⚠️ THE CLICK NEVER REACHES THE HEADING, and this is why the rename could
  // not be opened with a mouse at all. The bar takes POINTER CAPTURE on
  // pointerdown so a fast drag does not lose the box — and while a pointer is
  // captured the browser RETARGETS its events to the capturing element, so the
  // `click` that follows a press on the title is dispatched at the BAR. A
  // listener on the heading, and a `closest('[data-postit-title]')` on the way
  // past, are both looking for a target that no longer exists.
  //
  // So the press is read as a press: it began on the heading, it did not travel
  // (see {@link SLOP}), and the pointer has come back up.
  let pressed = false;

  span.addEventListener('pointerdown', function (event) {
    pressed = (event as PointerEvent).button === 0;
  });

  const bar = box.querySelector('[data-postit-bar]');

  if (bar !== null) {
    bar.addEventListener('pointerup', function () {
      if (!pressed) {
        return;
      }

      pressed = false;

      if (box.hasAttribute('data-postit-moved')) {
        return;
      }

      openField();
    });

    // ⚠️ AND A GESTURE THE BROWSER TOOK AWAY CLEARS IT TOO. Left latched by a
    // `pointercancel` — an OS gesture, a lock, a lost capture — the next
    // release anywhere on the bar read as the press that never finished, and
    // pressing Close or the roll-up opened the rename field instead.
    bar.addEventListener('pointercancel', function () {
      pressed = false;
    });
  }

  // ⚠️ AND THE CLICK IS KEPT TOO, for the browsers and the paths where it does
  // arrive — a keyboard's Enter on the heading fires one with no pointer
  // anywhere near it. `openField()` is idempotent, so the two cannot both act.
  span.addEventListener('click', function () {
    if (box.hasAttribute('data-postit-moved')) {
      return;
    }

    openField();
  });

  // The heading is a `role="button"`, so it owes the two keys a button answers
  // to. Space would otherwise scroll the page under the post-it.
  span.addEventListener('keydown', function (event) {
    const key = (event as KeyboardEvent).key;

    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') {
      return;
    }

    event.preventDefault();
    openField();
  });

  field.addEventListener('input', fit);

  field.addEventListener('keydown', function (event) {
    const key = (event as KeyboardEvent).key;

    if (key === 'Enter') {
      event.preventDefault();
      commit(true);

      return;
    }

    if (key !== 'Escape' && key !== 'Esc') {
      return;
    }

    // ⚠️ AND IT MUST NOT REACH THE DOCUMENT. Escape inside a post-it closes the
    // post-it, which is right from the chrome and wrong from here: the key that
    // takes back an edit would take the note off the screen with it.
    event.preventDefault();
    event.stopPropagation();
    field.value = heading.title ?? '';
    close(true);
  });

  // ⚠️ LEAVING IT KEEPS IT, which is what the rest of the product does with a
  // field somebody typed in — and the guard is for the close() that Enter and
  // Escape have already done: hiding a focused field fires this.
  field.addEventListener('blur', function () {
    if (field.hidden) {
      return;
    }

    commit(false);
  });

  return {
    /**
     * Keep an open rename, if there is one.
     *
     * ⚠️ WHAT {@link shut} OWES THE FIELD. `reading()` answers with the
     * COMMITTED name, so a name typed and not committed is invisible to the
     * flush — and whether it survived closing came down to whether the browser
     * happened to fire `blur` when the ✕ was pressed, which Chrome does and
     * WebKit does not. Same gesture, same intent, two outcomes.
     */
    settle: function (): void {
      if (!field.hidden) {
        commit(false, true);
      }
    },
    /**
     * Put the name back to what the server last confirmed.
     *
     * @param title
     */
    restore: function (title: string): void {
      heading.title = title;
      field.value = title;
      fit();
      span.textContent = title;
      named(Number(box.getAttribute('data-postit')), title);
    }
  };
}

/**
 * Wire one post-it up to save itself on a pause.
 *
 * ⚠️ `web/liveSave.ts` OWNS THE TIMING AND THE TRANSPORT, exactly as it does
 * for the notes screen: the pause, the single-flight rule, the keepalive byte
 * budget and the envelope. What this hands over is `reading()` and a place to
 * report, which is the whole of what a caller supplies.
 *
 * ⚠️ AND IT POSTS THE PROSE AND THE HEADING, THE SHELF AND THE LABELS NEVER.
 * Those two are not on this panel, so they are not in `reading()` — and
 * `update()` takes only the fields it was sent. The heading is in it only where
 * there is a field for one: a reader who may not write is handed prose and no
 * controls at all, and `changed()` sends a key only once it moves, so an
 * ordinary pause is still a `body` on its own.
 *
 * @param box
 * @param mounted The port editor's live nodes, bound instead of the built ones.
 * @returns The live-save handle, or null where there is nothing to save: a
 *          reader who may not write is handed prose and no editor.
 */
function saving(box: HTMLElement, mounted: PostItEditor | null): PostItSave | null {
  let id = Number(box.getAttribute('data-postit'));
  const url = box.getAttribute('data-postit-save') || '';
  const field = mounted ? mounted.field : document.getElementById('tasks-postit-body-' + String(id)) as HTMLTextAreaElement | null;
  const line = box.querySelector('[data-postit-state]');
  const rich = mounted ? mounted.box : document.getElementById('tasks-postit-box-' + String(id));
  const name = box.querySelector('[data-postit-rename]') as HTMLInputElement | null;
  const span = box.querySelector('[data-postit-title]');
  const send = port.send;

  // ⚠️ `writable()`, NOT A BARE `url === ''` CHECK — see its own docblock. A
  // port that is set but carries no `send` must never fall back to posting
  // here, whatever `url` happens to hold.
  if (field === null || rich === null || !writable(url)) {
    return null;
  }

  // ⚠️ THE NAME AS COMMITTED, and `null` where this panel cannot rename at all
  // — which is the difference between "the heading is unchanged" and "there is
  // no heading in this payload".
  const heading: { title: string | null } = { title: name === null ? null : name.value };

  // ⚠️ SEEDED FROM THE MARKUP, the same way `heading` is — `chrome.ts` writes
  // `data-postit-colour-raw` for this note's OWN colour and leaves it off for
  // "the reader's own default", which is exactly the `string | null` shape a
  // colour pick sets.
  //
  // ⚠️ `touched` IS WHAT KEEPS THIS OUT OF AN ORDINARY PAUSE. Unlike `title`,
  // a colour is never "the field as it stands" — it is a discrete pick, sent
  // once and never restated on every later keystroke's save. Without this
  // flag every body pause on a note that had ever worn a colour would repost
  // it, unchanged, forever: harmless to the server (`changed()` already drops
  // an unmoved key) but not to a test asserting the SHAPE of an ordinary
  // save, which this is the fix for. Set on a pick ({@link wireColourPicker}),
  // cleared once that pick is CONFIRMED saved ({@link onSaved} below) or
  // reverted ({@link say} below) — never on an ordinary title/body write.
  const colour: { value: string | null; touched: boolean } = {
    value: box.getAttribute('data-postit-colour-raw'),
    touched: false,
  };
  // What the server is last known to hold — `live.kept` cannot serve this,
  // because `kept` only gains a `postit_colour` key the first time one is
  // ever sent, and a FAILED first pick would then find no entry to revert to.
  let confirmedColour: string | null = colour.value;
  const defaultColour = box.getAttribute('data-postit-default-colour') || 'yellow';

  // The rename controller, once there is one — the `say` option below reaches
  // for it on a refusal, so it is declared before the handle it belongs to.
  let rename: Rename | null = null;

  // ⚠️ DECLARED BEFORE IT IS ASSIGNED, so the `say` closure below reads
  // `undefined` rather than throwing if live-save ever reported during
  // `wire()`. That is the guard the script had, and it is free.
  let live!: PostItSave;

  // The live room (P5, `proseEditor/types.ts` `RoomPort`), heard on the box whoever mounted the
  // editor: bound, the body is the room's; left with text the server never had, it goes as a copy.
  let forking = false;

  rich.addEventListener('prose:room', function (event) {
    const left = (event as CustomEvent<{ bound: boolean; stored?: string; keep?: boolean; unloading?: boolean }>).detail;

    forking = left.keep === true;

    if (!left.bound) {
      // Nothing to keep: the body is the room's, so none is sent (P5 review 2).
      live.settle('body', forking ? left.stored ?? '' : field.value);

      if (forking) {
        void live.flush(left.unloading === true);
      }
    }
  });
  rich.addEventListener('prose:stored', function (event) {
    live.settle('body', (event as CustomEvent<{ markdown: string }>).detail.markdown);
  });

  live = wireLiveSave({
    // ⚠️ READ OFF THE BOX ON EVERY SAVE: a fork re-targets it (`retarget()`).
    url: function (): string { return box.getAttribute('data-postit-save') || ''; },
    // ⚠️ THE WEB'S POST ONLY: a host's `send` carries its own base (notes D3).
    baseOf: send ? undefined : ['body'],
    gone: 'note_gone_kept',
    reading: function (): Record<string, unknown> {
      // ⚠️ NO BODY WHILE THE BOX IS IN A ROOM (§5.6 item 5): the room's store writes it.
      const now: Record<string, unknown> = rich.hasAttribute('data-rich-room') ? {} : { body: field.value };

      if (heading.title !== null) {
        now.title = heading.title;
      }

      // ⚠️ ONLY WHILE A PICK IS OUTSTANDING — see `colour`'s own docblock.
      if (colour.touched) {
        now.postit_colour = colour.value;
      }

      return now;
    },
    /**
     * ⚠️ THE SERVER HAS THE LAST WORD ON THE NAME. A heading cleared to nothing
     * is stored as the product's word for an untitled note, so the bar, the
     * field and every row on the page would otherwise sit blank beside a note
     * the database calls something.
     *
     * ⚠️ ONLY WHERE THIS SAVE CARRIED ONE. Every pause answers with the title;
     * applying it to a save that was about the prose would walk a rename the
     * reader made a moment ago back to the answer of the request that was
     * already in the air.
     *
     * @param answer
     * @param sent
     */
    // A room left with text the server never had (§4.5): it is kept as a copy, whatever the base says.
    intent: function (): Record<string, unknown> | null {
      return forking ? { fork: true } : null;
    },
    onSaved: function (answer: Record<string, unknown>, sent: Record<string, unknown>): void {
      forking = false;

      // ⚠️ A FORK: somebody else's save landed first, the note kept theirs and
      // this text is a copy now. The card follows it, named as the copy.
      if (typeof answer.forked_from === 'number' && typeof answer.note_id === 'number' && answer.note_id > 0) {
        retarget(box, id, answer.note_id);
        id = answer.note_id;

        if (typeof answer.title === 'string') {
          if (name !== null) {
            heading.title = answer.title;
            live.settle('title', answer.title);
            name.value = answer.title;
          }

          if (span !== null) {
            span.textContent = answer.title;
          }
        }

        if (typeof answer.notice === 'string') {
          tell(answer.notice, 'warning');
        }
      }

      // ⚠️ A COLOUR PICK CONFIRMS AND CLEARS `touched` ON ITS OWN SAVE, never
      // waiting on a title answer that a colour-only save never carries.
      // `sent`, not `colour.value` — the reader may have opened the menu
      // again while this request was in flight, and it is THIS answer's own
      // pick that is now confirmed, not whatever is on screen this instant.
      if (Object.prototype.hasOwnProperty.call(sent, 'postit_colour')) {
        confirmedColour = sent.postit_colour as string | null;
        colour.touched = false;
      }

      if (name === null || typeof answer.title !== 'string'
        || !Object.prototype.hasOwnProperty.call(sent, 'title')) {
        return;
      }

      // ⚠️ THE ANSWER IS ONLY ABOUT THE NAME THAT WAS SENT. Comparing it
      // against the CURRENT heading let a slow first save land on top of a
      // second rename: commit "Alpha", commit "Beta" while the first is in
      // flight, and "Alpha"'s answer wrote itself into the heading, into `kept`
      // and into every row — after which the queued save saw no difference and
      // "Beta" was never sent, under a state line reading "Saved".
      if (sent.title !== heading.title) {
        return;
      }

      if (answer.title === heading.title) {
        return;
      }

      heading.title = answer.title;
      // What `kept` holds is what the next save is measured against.
      live.settle('title', answer.title);

      // ⚠️ AND NEVER INTO A FIELD SOMEBODY IS TYPING IN — the guard `notes.js`
      // states on the same contract: rewriting a heading under somebody's caret
      // moves it. The bar and the rows are corrected either way; the field
      // catches up when it is next opened, which seeds it from the heading.
      if (document.activeElement !== name) {
        name.value = answer.title;
      }

      if (span !== null) {
        span.textContent = answer.title;
      }

      named(id, answer.title);
    },
    say: function (message: string, bad: boolean): void {
      // ⚠️ A REFUSED SAVE TAKES THE NAME BACK DOWN. `commit()` writes the new
      // heading to the bar and to every row on the page before the request goes
      // out — right, because a rename should feel instant — but live-save's
      // failure path only reports, so a 403 from a board the reader has lost,
      // or a 422, left four screens asserting a name the database refused.
      // `kept` is what the server last confirmed; it is left untouched by a
      // failure for exactly this.
      if (bad && rename && live && live.kept
        && typeof live.kept.title === 'string'
        && live.kept.title !== heading.title) {
        rename.restore(live.kept.title);
      }

      // ⚠️ THE SAME REVERT, FOR THE COLOUR PICK — "existing failure flash on
      // error" is this whole function; a refused colour still needs its own
      // attribute walked back, which nothing else here does for it.
      //
      // ⚠️ `colour.touched` GUARDS IT, NOT `live.kept` — a FIRST pick that
      // fails never reached `kept` at all (`write()` only copies `moved` into
      // `kept` on success), so a `hasOwnProperty` check there would miss
      // exactly the case a reader hits most: the very first colour they ever
      // try. `touched` is set the moment a pick is made and cleared only on
      // confirmed success ({@link onSaved} above), so it is still true here
      // for any pick this save attempted and failed.
      if (bad && colour.touched) {
        colour.value = confirmedColour;
        colour.touched = false;
        applyColourAttr(box, confirmedColour, defaultColour);
        syncColourChecked(box, confirmedColour);
      }

      if (line === null) {
        return;
      }

      line.textContent = message;
      line.classList.toggle('is-bad', !!bad);
    },
    words: t,
    send: send && function (fields: Record<string, unknown>): Promise<Record<string, unknown>> {
      return send(id, fields);
    }
  });

  if (name !== null) {
    rename = renaming(box, live, heading);
    // What {@link shut} reaches for: an open field is committed before the
    // panel goes, whatever the browser did about focus.
    live.rename = rename;
  }

  // ⚠️ TWO SIGNALS, AND THEY DO DIFFERENT WORK — the pair the notes screen
  // wires for the same box. `web/rich/editor.ts` mirrors the prose into the
  // textarea on every keystroke and fires `change` when the caret leaves it, so
  // `change` is "saved because you left" and the debounce is "saved because you
  // paused". Without the second, a long note is one browser crash away from
  // nothing.
  field.addEventListener('change', () => void live.flush());
  rich.addEventListener('input', live.schedule);

  wireColourPicker(box, colour, defaultColour, live);

  return live;
}

/**
 * Reflect a colour pick onto the box: `data-postit-colour-raw` (this note's
 * OWN value, absent for "the reader's default") and `data-postit-colour`
 * (what `postit.css` paints, resolved — absent for `yellow`, which needs no
 * attribute at all). {@link drawColourMenu}'s own note in `chrome.ts` states
 * the same split; this is the one other writer of it.
 *
 * @param box
 * @param raw
 * @param defaultColour
 */
function applyColourAttr(box: HTMLElement, raw: string | null, defaultColour: string): void {
  if (raw === null) {
    box.removeAttribute('data-postit-colour-raw');
  } else {
    box.setAttribute('data-postit-colour-raw', raw);
  }

  const effective = raw ?? defaultColour;

  if (effective === 'yellow') {
    box.removeAttribute('data-postit-colour');
  } else {
    box.setAttribute('data-postit-colour', effective);
  }
}

/**
 * Which option in a colour menu is the one now in effect — `aria-pressed`,
 * re-derived from a value rather than trusted to whichever option was last
 * clicked. {@link wireColourPicker}'s own pick uses it, and so does the
 * revert `say()` runs on a refused save — the one caller that is not
 * responding to its OWN click and has no `option` element in hand at all.
 *
 * @param box
 * @param value
 */
function syncColourChecked(box: HTMLElement, value: string | null): void {
  const menu = box.querySelector('[data-postit-colours]');

  if (menu === null) {
    return;
  }

  menu.querySelectorAll('[data-postit-colour-option]').forEach(function (node) {
    const optionValue = node.getAttribute('data-value') || '';

    node.setAttribute('aria-pressed', String(optionValue === (value ?? '')));
  });
}

/**
 * The colour button and its menu, built shut by `chrome.ts` — the toggle, the
 * pick and the save. Absent entirely for a viewer's panel, so this is a no-op
 * there (`querySelector` answers null and this returns at once).
 *
 * ⚠️ SAVES AT ONCE, NOT ON A PAUSE. A colour is one press, not a typed
 * sentence — `live.flush()` rather than `live.schedule()`, so the request
 * goes out (and the "Saving…"/"Saved" line reports) the moment the menu
 * closes rather than 1200ms later.
 *
 * ⚠️ OPENING FOCUSES THE OPTION ALREADY CHOSEN, not the first in the list —
 * the ordinary "open a menu on what you already have" keyboard answer, and
 * what lets Escape (wired in {@link bind}) put focus back on a control that
 * already had it a moment ago.
 *
 * @param box
 * @param colour The same object `saving()`'s `reading()` reads — mutated here.
 * @param defaultColour
 * @param live
 */
function wireColourPicker(
  box: HTMLElement,
  colour: { value: string | null; touched: boolean },
  defaultColour: string,
  live: PostItSave
): void {
  const toggle = box.querySelector('[data-postit-colour-toggle]');
  const menu = box.querySelector('[data-postit-colours]');

  if (toggle === null || menu === null) {
    return;
  }

  const close = function (): void {
    (menu as HTMLElement).hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };

  toggle.addEventListener('click', function (event) {
    event.stopPropagation();

    const opening = (menu as HTMLElement).hidden;

    closeColourMenus();

    if (opening) {
      (menu as HTMLElement).hidden = false;
      toggle.setAttribute('aria-expanded', 'true');

      const checked = menu.querySelector('[aria-pressed="true"]');

      (checked instanceof HTMLElement ? checked : toggle as HTMLElement).focus();
    }
  });

  menu.addEventListener('click', function (event) {
    const target = asElement(event.target);
    const option = target === null ? null : target.closest('[data-postit-colour-option]');

    if (option === null) {
      return;
    }

    const value = option.getAttribute('data-value') || '';

    colour.value = value === '' ? null : value;
    colour.touched = true;
    applyColourAttr(box, colour.value, defaultColour);
    syncColourChecked(box, colour.value);

    close();
    live.flush();
  });
}

/**
 * Every open colour menu, wherever its post-it is — closed on an outside
 * press or on Escape, the two document-level listeners in {@link bind}.
 *
 * ⚠️ ONE SCAN OF THE DOCUMENT, NOT A LISTENER PER BOX. `wireColourPicker()`
 * runs once per open post-it and adds none of its own outside-press handling
 * — the file's own rule against a listener per open that outlives the box it
 * was for.
 */
function closeColourMenus(): void {
  document.querySelectorAll<HTMLElement>('[data-postit-colours]').forEach(function (menu) {
    if (menu.hidden) {
      return;
    }

    menu.hidden = true;

    const toggle = menu.previousElementSibling;

    if (toggle !== null) {
      toggle.setAttribute('aria-expanded', 'false');
    }
  });
}

/**
 * Take a post-it off the screen, having written whatever was outstanding.
 *
 * ⚠️ THE FLUSH COMES FIRST. A pause is 1200ms and closing is instant, so a
 * sentence typed and immediately dismissed is exactly the one that would be
 * lost — and `keepalive` is what lets that last request outlive the box it came
 * from.
 *
 * @param id
 * @param [keep] A host putting the desk away: the entry stays open for its return.
 */
function shut(id: number, keep?: boolean): void {
  const held = open[id];

  if (held === undefined) {
    return;
  }

  if (held.live) {
    // ⚠️ AN OPEN RENAME IS PART OF WHAT IS OUTSTANDING. `reading()` answers
    // with the committed name, so a name typed and not committed is invisible
    // to the flush below.
    if (held.live.rename) {
      held.live.rename.settle();
    }

    held.live.flush();
    // ⚠️ AND THEN LET IT GO. `wire()` hangs a `beforeunload` listener off the
    // document that nothing else can take back, which is free for a surface
    // that lives as long as the page and a leak for one opened and closed over
    // and over: every cycle would leave a listener holding a detached box with
    // a whole rich editor inside it.
    held.live.stop();
  }

  // ⚠️ AND THE EDITOR'S OWN DOCUMENT LISTENERS GO WITH IT, for the very reason
  // live-save's `stop()` above exists: the note-shaped chrome hangs three
  // handlers off `document` per box, and a post-it wires a fresh box on every
  // open. Without this, ten opens leave ten sets of them holding ten detached
  // editors and re-measuring removed nodes on every caret move for the life of
  // the page.
  held.unwire?.();

  held.box.remove();
  delete open[id];

  const at = stack.indexOf(id);

  if (at !== -1) {
    stack.splice(at, 1);
    restack();
  }

  if (!keep) {
    lower(id);
  }
}

/**
 * Settle every open post-it's name and write its pause now — a host about to
 * quit. What a send is still carrying is the host's to wait for.
 */
export function flushAll(): void {
  Object.keys(open).forEach(function (key): void {
    const live = open[Number(key)]?.live;

    if (live) {
      live.rename?.settle();
      live.flush();
    }
  });
}

/**
 * Take every post-it down, flushed, and keep the desk as it was — a host
 * leaving (a profile switch), whose post-its come back with it.
 */
export function putAway(): void {
  Object.keys(open).forEach(function (key): void {
    shut(Number(key), true);
  });
}

/**
 * Put a built post-it on the screen and wire it up.
 *
 * ⚠️ SPLIT OUT OF {@link draw} BECAUSE THE EDITOR MAY BE A ROUND TRIP AWAY.
 * What differs between the two paths is only whether that wait happened; what
 * is done to the box is one block, not two that could drift.
 *
 * @param id
 * @param box
 * @param card
 * @param restoring
 */
function mount(id: number, box: HTMLElement, card: Card, restoring: boolean): void {
  const labels = card.labels;

  board().appendChild(box);

  const spot = remembered(id)[String(id)] ?? null;
  const step = (dealt % CASCADE_WRAP) * CASCADE;

  dealt++;

  place(
    box,
    spot !== null && typeof spot.x === 'number' ? spot.x : HOME_X + step,
    spot !== null && typeof spot.y === 'number' ? spot.y : HOME_Y + step
  );

  // ⚠️ THE EDITOR IS MOUNTED BY HAND, because this box did not exist when the
  // engine loaded: `mountEditorBox` binds it where it stands.
  const rich = box.querySelector('[data-rich]');
  const usable = writable(card.spec.saveUrl);
  let mounted: PostItEditor | null = null;
  let engine: (() => void) | undefined;

  if (usable && port.editor && rich !== null && rich.parentElement !== null) {
    try {
      mounted = port.editor(rich.parentElement, card.spec);
    } catch (error) {
      // ⚠️ THE BOX WAS ALREADY APPENDED, ABOVE. A host whose editor throws
      // must not leave it standing on screen forever with nothing wired to
      // it — the reader gets nothing rather than a box that answers no
      // press at all.
      box.remove();

      return;
    }
  }

  if (mounted === null && rich !== null) {
    if (!usable) {
      freezeRich(box);
    } else if (editor !== null && rich.parentElement !== null) {
      // ⚠️ THE ENGINE ADOPTS THE CHROME `buildNotePostIt()` DREW (and the mirror field beside it) —
      // `drawChrome` — so this wires the box where it stands; the teardown is its unmount.
      engine = mountEditorBox(rich.parentElement, {
        chrome: richSpec(card.spec, labels),
        labels: card.spec.richLabels,
        seededHtml: card.spec.noteHtml,
        markdown: card.spec.body,
        boxId: 'tasks-postit-box-' + String(card.spec.id),
        valueId: 'tasks-postit-body-' + String(card.spec.id),
        editable: true,
        // The note's live room (P5): asked whenever the engine is prose; the ticket decides.
        collab: { doc: 'note', id: card.spec.id, ticket: noteTicket(card.spec.id) },
      });
    }
  }

  open[id] = { box: box, live: saving(box, mounted), unwire: mounted?.unwire ?? engine };

  // In front of whatever was already up, which is what opening one means.
  raise(box);

  draggable(box, labels);
  resizable(box);

  // ⚠️ AFTER place(), because size() clamps against where the box IS.
  if (spot !== null && typeof spot.w === 'number' && typeof spot.h === 'number') {
    size(box, spot.w, spot.h);
  }

  if (spot !== null && spot.shaded) {
    shade(box, labels, true, false);
  }

  box.addEventListener('pointerdown', function () {
    raise(box);
  });

  box.addEventListener('click', function (event) {
    const target = asElement(event.target);
    const press = target === null ? null : target.closest('[data-postit-close], [data-postit-shade]');

    if (press === null) {
      return;
    }

    event.preventDefault();

    if (press.hasAttribute('data-postit-close')) {
      // Off the box, not `id`: a fork may have re-targeted it (`retarget()`).
      shut(Number(box.getAttribute('data-postit')));

      return;
    }

    // ⚠️ THE SECOND CLICK OF A DOUBLE PRESS IS NOT A SECOND TOGGLE. The bar
    // beside this button treats a double-click as "roll up", so a double-click
    // ON the button is a slip people make — and handled twice it rolls the
    // post-it up and straight back down, which reads as a control that does
    // nothing while writing the store twice. `detail` is the browser's own
    // count of the clicks in this run.
    if ((event as MouseEvent).detail > 1) {
      return;
    }

    shade(box, labels, !box.classList.contains('is-shaded'), true);
  });

  if (!restoring) {
    record(box);

    // ⚠️ FOCUS GOES TO THE BOX, NOT INTO THE PROSE, and only where the reader
    // actually asked for this one. A post-it opens because somebody pressed a
    // row to READ it, and a caret in a note the whole board can see means the
    // next keystroke edits shared knowledge. The panel is one Tab away.
    //
    // ⚠️ AND NEVER ON A RESTORE. Every page in the product puts these back on
    // load, so moving focus there would take it off the page the reader
    // actually navigated to — including out of a field they had already started
    // typing in.
    box.focus();
  }
}

/**
 * Build one post-it from the server's answer and put it on the screen.
 *
 * ⚠️ A RESTORE WRITES NOTHING DOWN: `place()` clamps to the window, so
 * recording here would quietly move a post-it inwards every time it was put
 * back on a narrower screen — and the reader would never get their corner again
 * on the wide one.
 *
 * @param id
 * @param card
 * @param restoring Whether this is the store putting a post-it back rather than
 *        somebody opening one.
 * @returns The wait for the builder and, where there was one, the editor —
 *      RETURNED into the caller's chain so the one-post-it-per-note guard
 *      outlives both.
 */
function draw(id: number, card: Card, restoring: boolean): Promise<void> {
  // ⚠️ THE BOX ITSELF IS A WAIT NOW. `buildNotePostIt()` takes the rich-editor
  // BUILDER through a dynamic import of its own — its own docblock says why —
  // so this is no longer a call that answers with an element. It resolves
  // either way: a builder that would not load degrades to prose inside the
  // builder rather than rejecting into {@link show}'s catch, which FORGETS a
  // restored post-it.
  return buildNotePostIt(card.spec, card.labels).then(function (box): Promise<void> | void {
    // ⚠️ THE EDITOR IS FETCHED ONLY WHERE THE PANEL HAS ONE. A reader who may
    // not write is handed prose and no `[data-rich]` at all, and asking the
    // network for an editor to put in a box that has none would be the very
    // waste the loader exists to stop.
    // A port's editor is the host's to load, so the web's chunk is not asked
    // for; nor is it where this reader cannot save at all — see
    // {@link writable}, which `mount()` asks the same question of.
    if (box.querySelector('[data-rich]') === null || !writable(card.spec.saveUrl) || port.editor) {
      mount(id, box, card, restoring);

      return;
    }

    return withEditor().then(function (ready): void {
      // ⚠️ A BOX THAT CANNOT SAVE MUST NOT LOOK WRITABLE. The prose is
      // server-rendered and stays perfectly readable; a contenteditable with
      // no script behind it is a box somebody types a paragraph into that
      // mirrors nowhere and posts nothing. {@link freezeRich} is the same
      // shape `mount()` reaches for on an unwritable card.
      if (ready === null) {
        freezeRich(box);
      }

      mount(id, box, card, restoring);
    });
  });
}

/**
 * Read one `/card` answer, and refuse anything that is not a whole panel.
 *
 * ⚠️ THE SHAPE IS CHECKED HERE BECAUSE NOTHING ELSE CAN CHECK IT. The answer
 * crosses a PHP boundary, so `tsc` has never seen either side of it; a field
 * renamed on the server alone would otherwise reach {@link buildNotePostIt} as
 * `undefined` and draw a post-it with the word "undefined" in its tooltip and
 * no way to save. Silence is the same answer the script gave an answer it could
 * not parse.
 *
 * ⚠️ AND THE TEN WORDS ARE TAKEN AS A BUNDLE rather than field by field. A
 * missing one is the PHP/TypeScript drift
 * `Tests\Feature\NotePostItLabelsAgreeTest` exists to catch, and restating the
 * roster here would be a third copy to keep in step.
 *
 * @param id
 * @param answer
 */
function cardFrom(id: number, answer: Record<string, unknown>): Card | null {
  const note = asObject(answer.note);
  const labels = asObject(answer.labels);
  const rich = asObject(answer.rich);
  const richLabels = rich === null ? null : asObject(rich.labels);

  if (note === null || labels === null || richLabels === null) {
    return null;
  }

  const prose = asObject(note.prose);

  if (typeof note.body !== 'string' || prose === null) {
    return null;
  }

  if (typeof answer.saveUrl !== 'string' || answer.saveUrl === '') {
    return null;
  }

  return {
    spec: {
      id: id,
      title: typeof answer.title === 'string' ? answer.title : '',
      body: note.body,
      noteHtml: toHtml(note.body, contextFor(prose as unknown as ProseWire, { wiki: true })),
      canWrite: answer.canWrite === true,
      openUrl: typeof answer.openUrl === 'string' ? answer.openUrl : '',
      spaceName: typeof answer.spaceName === 'string' ? answer.spaceName : null,
      postitColour: typeof answer.postitColour === 'string' ? answer.postitColour : null,
      defaultPostitColour: typeof answer.defaultPostitColour === 'string' ? answer.defaultPostitColour : 'yellow',
      saveUrl: answer.saveUrl,
      richLabels: richLabels as unknown as RichEditorLabels
    },
    labels: labels as unknown as NotePostItLabels
  };
}

/**
 * The web's card: `/notes/{id}/card`, asked at use time.
 *
 * ⚠️ GONE IS A 404 OR A 403 — a deleted note, a lost board — or a transport
 * failure while the browser says it is online, which this file has always
 * forgotten. Offline, a 5xx or a 401 is NOT gone: a restore then keeps its
 * entry for the next page instead of losing the desk to one bad moment.
 *
 * @param id
 */
function fetchCard(id: number): Promise<Card | null> {
  return fetch('/notes/' + String(id) + '/card?prose=1', {
    headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
  })
    .then(function (response) {
      // ⚠️ `web/liveSave.ts`'s OWN READER, not a second copy of it: parse, treat
      // an unreadable body as no reason at all, and refuse anything that does
      // not SAY it worked. A 502 from a proxy restarting mid-deploy is an HTML
      // page, and the browser's `Unexpected token '<'` is not a thing to show
      // somebody who pressed a note.
      return readAnswer(response).catch(function (error: unknown): never {
        throw Object.assign(error as object, { gone: response.status === 403 || response.status === 404 });
      });
    }, function (error: unknown): never {
      throw Object.assign(error as object, { gone: navigator.onLine !== false });
    })
    .then(function (answer) {
      return cardFrom(id, answer);
    });
}

/**
 * `window.PijuPostItPort`, as it stands right now — never cached.
 *
 * ⚠️ A SNAPSHOT TAKEN AT LOAD IS TWO BUGS AT ONCE. `Object.assign({}, raw)`
 * copies only RAW's OWN enumerable properties, and a class instance's methods
 * live on its prototype — so a class-based port merged that way lost every
 * method silently, leaving only the web's own `fetchCard`. And a method
 * copied onto a plain object and called as `port.card(id)` runs with `this`
 * bound to that object, not to the instance — a class-based port reading
 * `this.something` breaks even where the copy DID happen to include it. Both
 * are avoided by never copying: this is read fresh, and every member below
 * calls straight through it, so `this` inside the port's own methods is the
 * port.
 */
function rawPort(): PostItPort | undefined {
  return typeof window === 'undefined'
    ? undefined
    : (window as unknown as { PijuPostItPort?: PostItPort }).PijuPostItPort;
}

/**
 * The host's port, read live on every access — see {@link rawPort}. Absent a
 * host, `card` falls back to the web's own fetch; every other member is
 * whatever the host currently has, or `undefined`.
 */
const port: PostItPort = {
  card: function (id: number): Promise<Card | null> {
    const raw = rawPort();

    return raw ? raw.card(id) : fetchCard(id);
  },
  get send() {
    const raw = rawPort();

    return raw && raw.send
      ? function (id: number, fields: Record<string, unknown>): Promise<Record<string, unknown>> {
        return raw.send!(id, fields);
      }
      : undefined;
  },
  get editor() {
    const raw = rawPort();

    return raw && raw.editor
      ? function (host: HTMLElement, spec: NotePostItSpec): PostItEditor {
        return raw.editor!(host, spec);
      }
      : undefined;
  },
  get ready() {
    const raw = rawPort();

    return raw && raw.ready
      ? function (): Promise<unknown> {
        return raw.ready!();
      }
      : undefined;
  }
};

/**
 * Whether a card can actually be saved — the one question that decides
 * whether it gets a live editor at all.
 *
 * ⚠️ A PORT NEVER FALLS BACK TO THE WEB'S POST. Once `window.PijuPostItPort`
 * is set, the only way out is `port.send`; a `saveUrl` on the card counts for
 * nothing, because posting to it would be a request the host never queued and
 * never sees. With no port, the web keeps its own rule: a non-empty
 * `saveUrl` is what `saving()` has always required.
 *
 * @param saveUrl
 */
function writable(saveUrl: string): boolean {
  return rawPort() !== undefined ? !!port.send : saveUrl !== '';
}

/**
 * Freeze a panel's prose in place — the same shape `draw()` reaches for when
 * the web's own editor chunk would not load, reused here for a card this
 * reader may not actually save.
 *
 * @param host
 */
function freezeRich(host: Element): void {
  const prose = host.querySelector('[data-rich-input]');

  if (prose !== null) {
    prose.setAttribute('contenteditable', 'false');
  }

  host.querySelectorAll('[data-rich-plus], [data-rich-move], .tasks-rich-bar')
    .forEach(function (control) {
      (control as HTMLElement).hidden = true;
    });
}

/**
 * Open one note as a post-it, or raise the one already open.
 *
 * @param id
 * @param [restoring] Whether the store is putting this back.
 */
function show(id: number, restoring?: boolean): void {
  // ⚠️ NEVER BESIDE THE PANE THAT IS ALREADY EDITING IT — see
  // {@link beingEdited}. One that is somehow already up when the pane opens is
  // taken down rather than left racing it; {@link shut} flushes first, so
  // anything typed into it reaches the database before it goes.
  if (beingEdited(id)) {
    shut(id);

    return;
  }

  const ask = rawPort();

  if (ask && ask.beforeShow && ask.beforeShow(id) === false) {
    return;
  }

  const held = open[id];

  if (held !== undefined) {
    raise(held.box);
    held.box.focus();

    return;
  }

  if (asking[id]) {
    return;
  }

  asking[id] = true;

  void port.card(id)
    .then(function (card) {
      if (card !== null) {
        // ⚠️ RETURNED, so the guard below outlives the EDITOR load as well as
        // the card fetch. {@link draw} defers {@link mount} behind
        // {@link withEditor}, which is a network round trip the first time —
        // and `asking[id]` cleared one microtask after draw() returned left a
        // window in which `open[id]` was still unset too. A second press inside
        // it drew a second box of the same note, sharing its element ids, so
        // both live-savers wrote through the first box's textarea.
        return draw(id, card, !!restoring);
      }

      return null;
    })
    .catch(function (error: unknown) {
      // ⚠️ A REFUSED RESTORE IS FORGOTTEN AND SAID NOTHING ABOUT. The note was
      // deleted, or it is on a board this reader has since lost — either way it
      // is not coming back, and left in the store it would 404 on every page in
      // the product for as long as this browser keeps its site data. Nobody
      // pressed anything, so nobody is owed an error either.
      //
      // ⚠️ ONLY WHAT THE PORT CALLS GONE. Offline or a 502 is not a note that
      // went away, and forgetting on it cost the reader their whole desk.
      if (restoring) {
        if (asObject(error)?.gone === true) {
          forget(id);
        }

        return;
      }

      const said = error instanceof Error ? error.message : '';
      const message = said === '' ? t('postit_failed') : said;

      // ⚠️ `say`, NOT `set` — AND THE VANILLA FILE HAD THIS WRONG. `:1611`
      // called `window.TasksFlash.set`, which `web/chrome/flashStore.ts:630`
      // binds to `queueFlashForNextLoad`: it writes the sentence to
      // `sessionStorage` for the NEXT document. Nothing navigates on this path
      // — a reader pressed a note, the `/card` fetch refused, and the post-it
      // did not appear — so the explanation surfaced on whatever page they
      // happened to load next, attached to nothing, or never at all on a
      // session that keeps one document up. `say` is `showFlash`, which draws
      // it now, which is what every other failed press in the product does.
      // ⚠️ AND `pos`/`timeout` ARE STATED, because `flashStore.ts:632-641`
      // requires it of every call site: omit them and this shim answers
      // `bottom-center` at 6000 where `UIkit.notification` would have answered
      // `top-center` at 5000, so a call that names neither is silently picking
      // one of two default tables. These are `web/menu/row.ts:2735`'s — the
      // note row's own failure toast, which is the control this one sits
      // beside.
      tell(message, 'danger');
    })
    .then(function () {
      // ⚠️ CLEARED ON BOTH PATHS. Left set by a refusal, that note could never
      // be opened again for the life of the page with nothing on screen saying
      // why.
      delete asking[id];
    });
}

/**
 * Say one sentence now — the host's own flash where there is one, else the
 * page's (see the `/card` refusal above for why `say` and these options).
 *
 * @param message
 * @param status
 */
function tell(message: string, status: string): void {
  // A host's own flash, called through the port so `this` is the port.
  const host = rawPort();

  if (host && host.flash) {
    host.flash(message);

    return;
  }

  const flash = (window as unknown as {
    TasksFlash?: {
      say?(
        message: string,
        status?: string,
        options?: { pos?: string; timeout?: number },
      ): number;
    };
  }).TasksFlash;

  if (flash && flash.say) {
    flash.say(message, status, { pos: 'bottom-center', timeout: 5000 });
  }
}

/**
 * Move an open post-it onto another note — the copy a stale save forked into
 * (`forked_from`): its id, its save address, its place in the stack and the
 * spot this browser keeps for it.
 *
 * @param box
 * @param from
 * @param to
 */
function retarget(box: HTMLElement, from: number, to: number): void {
  box.setAttribute('data-postit', String(to));
  box.setAttribute('data-postit-save', '/notes/' + String(to) + '/update');

  const held = open[from];

  if (held !== undefined) {
    open[to] = held;
    delete open[from];
  }

  const at = stack.indexOf(from);

  if (at !== -1) {
    stack[at] = to;
  }

  const all = remembered(from);
  const spot = all[String(from)];

  if (spot) {
    delete all[String(from)];
    all[String(to)] = spot;
    keep(all, from);
  }
}

/**
 * Put back every post-it this browser had up.
 *
 * ⚠️ THIS IS THE FEATURE, not a convenience on top of it. A note stuck to the
 * screen that came down on the next navigation would be a worse way of reading
 * one than the link it replaced — you stick it there precisely so it is still
 * there while you go and do the thing it is about. Which is why this file is in
 * the LAYOUT: it has to happen on every page in the product, not on the two
 * that can open one.
 *
 * ⚠️ BY ID, SO THE STACK IS THE SAME ON EVERY PAGE. Object key order is
 * insertion order for string keys that are not integer-like, and these are
 * integer-like — so it is already ascending, and sorting says so rather than
 * resting on it. What it must not be is arbitrary: the front-to-back order of
 * four post-its changing on every navigation is the page rearranging somebody's
 * desk behind their back.
 *
 * ⚠️ AND NOT ON A NARROW WINDOW. The press falls through to the notes tab
 * there, so restoring one would put a box on screen that nothing on that screen
 * could have opened.
 */
function restore(): void {
  if (tooNarrow()) {
    return;
  }

  const all = remembered();

  Object.keys(all)
    .map(Number)
    .filter(function (id): boolean {
      const spot = all[String(id)];

      // ⚠️ TRUTHY, NOT `!== undefined`. `null !== undefined` is true, so a
      // stored `{"42":null}` walked straight into `spot.open` and threw — see
      // {@link remembered}, which now drops such an entry before this ever
      // sees it. Both halves are kept: this is the guard the vanilla module
      // had (`all[String(id)] && all[String(id)].open === true`), and it is
      // what holds if the reader above is ever loosened again.
      //
      // ⚠️ AND NEVER ONE ALREADY OPEN. A press can beat `port.ready()` to the
      // screen — see {@link bind} — and `show()` on an id already in `open`
      // raises AND FOCUSES it, which would steal the caret from whatever the
      // reader is doing in the box they already opened. Restore is for what
      // is NOT on screen yet.
      return Number.isInteger(id) && id > 0 && !!spot && spot.open === true && open[id] === undefined;
    })
    .sort(function (a, b): number { return a - b; })
    .forEach(function (id): void { show(id, true); });
}

/**
 * The nine members `window.TasksNotePostIt` carries.
 *
 * ⚠️ ONLY THREE ARE READ BY PRODUCTION CODE OUTSIDE THIS FILE — `show`,
 * `tooNarrow` and `beingEdited`, from `web/noteMenu.ts` and
 * `web/rich/editor.ts`. The other six are kept because this round is a language
 * change and narrowing the surface in the same commit turns a mechanical change
 * into a behavioural one. Exporting the three as ES named exports and having
 * the two readers import them is the right follow-up, separately.
 */
export interface NotePostItApi {
  PHONE: number;
  show(id: number, restoring?: boolean): void;
  shut(id: number): void;
  restore(): void;
  tooNarrow(): boolean;
  beingEdited(id: number): boolean;
  remembered(): Remembered;
  lower(id: number): void;
  forget(id: number): void;
}

const published: NotePostItApi = {
  PHONE: PHONE,
  show: show,
  shut: shut,
  restore: restore,
  tooNarrow: tooNarrow,
  // What the row menu asks before offering "Open as post-it", so the rule that
  // two editors of one note are refused has ONE owner.
  beingEdited: beingEdited,
  remembered: remembered,
  lower: lower,
  forget: forget
};

/**
 * Everything that is bound to the document rather than to a box.
 *
 * ⚠️ ALL FOUR OF THESE FAIL SILENTLY IF THEY EVER MOVE ONTO A BOX. The opening
 * click has to work for markup that did not exist when this file evaluated —
 * the only emitter of `data-postit-note` in the product is a React row. Escape
 * has to work from a panel this file did not build the page around. The resize
 * clamp is about the window. And the restore is the whole feature.
 */
function bind(): void {
  // ⚠️ FIRST, AND UNCONDITIONAL. A press anywhere that is not the toggle or
  // the menu itself closes every open colour menu — `wireColourPicker()`'s own
  // toggle press stops this event before it reaches here (`stopPropagation`),
  // so opening one never immediately closes it again.
  document.addEventListener('click', function (event) {
    const target = asElement(event.target);
    const inMenu = target !== null && target.closest('[data-postit-colours], [data-postit-colour-toggle]');

    if (!inMenu) {
      closeColourMenus();
    }
  });

  document.addEventListener('click', function (event) {
    const target = asElement(event.target);
    const link = target === null ? null : target.closest('[data-postit-note]');

    if (link === null) {
      return;
    }

    const press = event as MouseEvent;

    // The browser's own "open this elsewhere". The href is a real page and must
    // keep working as one.
    if (press.button !== 0 || press.metaKey || press.ctrlKey
      || press.shiftKey || press.altKey) {
      return;
    }

    // Too narrow to float anything: the anchor is the answer, as it was.
    if (tooNarrow()) {
      return;
    }

    const id = Number(link.getAttribute('data-postit-note'));

    if (!Number.isInteger(id) || id < 1) {
      return;
    }

    event.preventDefault();

    // ⚠️ AN OVERLAY THE PRESS CAME FROM HAS DONE ITS JOB. The search box
    // draws note rows too, and it exists so that asking a question does not
    // cost the screen you were on — leaving it standing over the post-it it
    // just opened would hide the answer behind the question.
    //
    // ⚠️ AND IT ASKS THE OVERLAY STACK, NOT UIkit, SINCE ROUND 5. Until then
    // this was `link.closest('[uk-modal]')` and `UIkit.modal(over).hide()`,
    // which was correct only while the search box WAS a UIkit modal. Round
    // 4b-i made it `SearchOverlayHost.tsx`, which wears `data-piju-overlay`
    // and no `uk-modal` attribute at all, so the `closest()` answered null
    // from that day: the box stayed standing over every post-it opened from a
    // search result, silently, because a fence that matches nothing throws
    // nothing. It is the same defect `leaveModal()` was repaired for in that
    // round, in a file nobody thought to look in — which is why the fix here
    // is to stop naming an ERA at all and ask the stack who owns this
    // element, whatever drew it.
    closeOverlayAround(link);

    show(id);
  });

  // ⚠️ ESCAPE ONLY FROM THE CHROME, never from the prose. A post-it is not a
  // dialog and does not hold focus, so Escape has to mean something for a
  // keyboard reader — but a reader typing in the box would lose the panel to a
  // key they pressed to close a menu. `web/rich/editor.ts` stops the key only
  // where it actually closed something, so the guard here is the box: the bar's
  // buttons and the panel itself, and nothing inside the editor.
  document.addEventListener('keydown', function (event) {
    const active = document.activeElement;

    if ((event as KeyboardEvent).key !== 'Escape' || active === null) {
      return;
    }

    // ⚠️ THE MENU FIRST, AND IT DOES NOT SHUT THE POST-IT. Escape closing an
    // open colour menu is the ordinary disclosure-widget answer; a reader who
    // meant to close the whole panel presses it again.
    //
    // ⚠️ ONLY WHEN FOCUS IS ACTUALLY INSIDE THE WRAP, never for a menu open
    // elsewhere on the page that this keypress had nothing to do with — the
    // same scoping the box-Escape branch below already gives the post-it
    // itself. Focus goes back to the toggle, which is the control Escape is
    // answering: without this the reader's next Tab starts from `<body>`.
    const activeWrap = asElement(active)?.closest('.tasks-postit-colour-wrap') ?? null;
    const openMenu = activeWrap === null ? null : activeWrap.querySelector('[data-postit-colours]:not([hidden])');

    if (activeWrap !== null && openMenu !== null) {
      event.preventDefault();
      closeColourMenus();

      const toggle = activeWrap.querySelector('[data-postit-colour-toggle]');

      if (toggle instanceof HTMLElement) {
        toggle.focus();
      }

      return;
    }

    const from = asElement(active);
    const box = from === null ? null : from.closest('[data-postit]');

    if (box === null || from === null || from.closest('[data-rich]') !== null) {
      return;
    }

    event.preventDefault();
    shut(Number(box.getAttribute('data-postit')));
  });

  // A window that shrank can leave a post-it entirely off the screen, with
  // nothing left to grab it by.
  //
  // ⚠️ IT DOES NOT RECORD WHAT IT MOVED. Where a post-it BELONGS is where its
  // reader dragged it; a clamp is what this window can show of that, and
  // writing it down would walk everything inwards one narrow window at a time.
  window.addEventListener('resize', function () {
    Object.keys(open).forEach(function (key) {
      const held = open[Number(key)];

      if (held === undefined) {
        return;
      }

      const box = held.box;

      // ⚠️ A BOX THAT CANNOT BE MEASURED IS LEFT ALONE, and this is the narrow
      // window the stylesheet hides the whole layer on. Every dimension of a
      // `display: none` subtree reads as 0 — which is not "the box is at the
      // origin at no size", it is "you cannot measure this" — and clamping on
      // those numbers pinned every post-it to (8, 8) at its 220x120 floor the
      // moment somebody dragged the window past 767px, with the size and place
      // they had chosen gone by the time it was wide again.
      if (!measurable(box)) {
        return;
      }

      const at = spotOf(box);

      place(box, at.x, at.y);

      // ⚠️ AND A SIZED BOX IS CLAMPED TOO. One dragged to 900px wide on a
      // second screen is wider than a laptop window, and its grip — the only
      // way back — would be off the right-hand edge.
      //
      // ⚠️ FROM THE ATTRIBUTE, NEVER FROM `offsetHeight`. While a post-it is
      // rolled up its offsetHeight IS the title bar, so measuring the box here
      // clamped a 419px note to the 120px floor, wrote that back onto
      // `data-postit-height` — losing the height for good — and put an inline
      // height under a hidden panel, which is the empty yellow rectangle
      // {@link shade} takes the height off to avoid.
      if (box.classList.contains('is-sized')) {
        const tall = Number(box.getAttribute('data-postit-height'));
        const shaded = box.classList.contains('is-shaded');
        const was = box.style.height;

        size(box, box.offsetWidth, tall > 0 ? tall : box.offsetHeight);

        // A rolled-up box carries no inline height, and clamping must not give
        // it one. `size()` has recorded the new ceiling on the attribute, which
        // is what unrolling reads.
        if (shaded) {
          box.style.height = was;
        }
      }
    });
  });

  // ⚠️ AND THE LAST THING THIS FILE DOES IS PUT BACK WHAT WAS UP — but not in a
  // document nobody is looking at. The layout ships speculation rules with
  // `eagerness: moderate`, so every link the pointer settles on builds a REAL
  // document that runs this file; restoring there fires one `/card` request per
  // remembered post-it, each rendering a whole rich editor server-side, for a
  // page that is thrown away untouched if the reader never clicks. Four
  // post-its and three hovers is twelve of them.
  //
  // ⚠️ `when()` AND NOT `document.prerendering`, which is the rule
  // `web/presented.ts` states: a prerendered page that IS activated has to do
  // the work after all, and skipping it outright would lose the post-its on
  // exactly the navigation that wanted them. It runs straight through where
  // there is no prerender, which is every other load.
  //
  // ⚠️ A PORT WITH `ready` IS WAITED FOR — the desktop has no cards to answer
  // with until its first projection. The web has none and restores as before.
  //
  // ⚠️ AND A REJECTION IS HANDLED, DETERMINISTICALLY. An unhandled one is a
  // console error on every page in the product; restore runs either way,
  // because a host whose first projection failed still has whatever
  // `localStorage` remembers, and a reader's desk should not go missing over
  // one bad moment on the host's side.
  if (port.ready) {
    void port.ready().then(function (): void { when(restore); }, function (): void { when(restore); });
  } else {
    when(restore);
  }
}

/**
 * `window.TasksNotePostIt` — the door `web/noteMenu.ts` and
 * `web/rich/editor.ts` come through.
 *
 * ⚠️ IT STILL REFUSES TO REPLACE A COPY THE DOCUMENT ALREADY HOLDS. The script
 * this replaced opened with `if (window.TasksNotePostIt) { return; }` and bound
 * nothing at all when it fired, because the layout loads this on every page
 * while two views used to load it themselves: everything below binds to
 * `document`, so a second run would open two post-its per press and restore
 * every remembered one twice. ES module semantics make that unreachable — one
 * evaluation per document, however many entries import the file — so this is
 * the old guarantee restated rather than a branch anything can take today.
 *
 * ⚠️ AND THE GLOBAL IS PUBLISHED BEFORE THE `document.body` GUARD, so the API
 * exists — and `web/noteMenu.ts` can ask it a question — on a page where no
 * listener was ever bound. (The script's second condition was
 * `!window.TasksLiveSave`; live-save is a static import now, so it cannot be
 * missing.)
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens.
 */
if (typeof window !== 'undefined') {
  const host = window as unknown as { TasksNotePostIt?: NotePostItApi };

  if (!host.TasksNotePostIt) {
    host.TasksNotePostIt = published;

    if (typeof document !== 'undefined' && document.body) {
      bind();
    }
  }
}
