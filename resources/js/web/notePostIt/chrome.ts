/**
 * One note as a post-it, built in the browser — a line-by-line port of
 * `resources/views/app/partials/note-postit.blade.php`, which used to be
 * rendered by `NoteController::card()` and shipped down the wire as an `html`
 * string.
 *
 * ⚠️ A BUILDER, NOT A REACT COMPONENT, AND THE REASON IS OWNERSHIP —
 * `web/rich/chrome.ts`'s own rule, and this panel has a second writer on top
 * of the editor's. `web/notePostIt/index.ts` beside this file positions the
 * box, drags it, sizes it, rolls it up, swaps the heading for a field and
 * writes four `is-*` classes and two `data-postit-*` attributes onto it as the
 * reader works; `web/rich/editor.ts` owns everything inside `[data-rich]`. A
 * component reconciling the same nodes would be a THIRD writer of one subtree.
 * A plain builder hands the nodes over once and never touches them again.
 *
 * ⚠️ THE WORDS ARE THE SERVER'S. See {@link NotePostItLabels} — six of the ten
 * are root-group keys in `lang/{locale}/app.php` that the browser's translator
 * cannot reach at all, and two of those six are a placeholder and an
 * accessible name, which nothing in this repository could have shown you.
 *
 * ⚠️ EVERY BUTTON DECLARES `type="button"`. {@link control} is the only way a
 * button is made in this file and it always sets it — `web/rich/chrome.ts`'s
 * note, for the same reason.
 *
 * ⚠️ THE `data-postit-*` FAMILY IS BARE WHEREVER IT IS NOT READ BY VALUE.
 * `index.ts` asks `hasAttribute` for `data-postit-close` and `closest()` for
 * six more, so `data-postit-close="false"` would read as a yes. {@link flag}
 * emits the attribute or omits it, never a value. The four that ARE read by
 * value — `data-postit`, `data-postit-save`, and the two the module writes
 * itself — carry one.
 *
 * ⚠️ ONE PAIR OF IDS PER NOTE, NOT PER POST-IT, which is the partial's own
 * warning. Two post-its of the same note cannot coexist — `index.ts` raises
 * the one that is open rather than building a second — so keying
 * `tasks-postit-box-{id}` and `tasks-postit-body-{id}` on the note id is
 * enough to keep every id on the page unique, and it is how the box and the
 * field are found again.
 */

import type { RichEditorLabels, RichEditorSpec } from '@piju/ui/components/app/richEditorSpec';

export type { RichEditorLabels };

/** The rich-editor builder, as loaded. */
type RichChrome = typeof import('../rich/chrome');

let rich: RichChrome | null = null;
let richAsked: Promise<RichChrome | null> | null = null;

/**
 * Make sure `web/rich/chrome.ts` is there, then answer with it.
 *
 * ⚠️ THIS IS `index.ts`'s `withEditor()` DOOR, FOR THE SAME REASON AND ON THE
 * SAME PATH. A post-it can be restored anywhere, so this file is in the LAYOUT
 * entry and evaluates on every page in the product — the settings screens, the
 * bin, the stats page, none of which has a box to edit. A STATIC import of the
 * rich-editor builder put its whole source into that entry for a call only
 * `spec.canWrite` ever makes. Measured at the commit that wrote this, over the
 * entry's static closure with comments stripped and type-only imports left out
 * (they are erased): 8 modules and 71.3 KB of code before, 7 and 56.9 KB after
 * — `rich/chrome.ts`'s own 14.4 KB, a fifth of what that entry costs, off every
 * page in the product. `index.ts` had already kept the ~169 KB editor out of
 * here through exactly this door; this was the other one.
 *
 * ⚠️ IT RESOLVES EITHER WAY, AND A FAILURE MUST NOT REJECT. `index.ts`'s
 * `show()` catches and, on a RESTORE, `forget()`s — right for a note that was
 * deleted, ruinous for a chunk that 404s because a deploy landed while the page
 * was open: a reader would lose their whole desk to one bad moment on the
 * network. So a failure degrades to the prose (see {@link drawPanel}) exactly
 * as `index.ts` degrades the editor itself, and nothing is forgotten.
 *
 * ⚠️ AND A FAILURE IS FORGOTTEN HERE, so the next post-it asks again rather
 * than inheriting that moment for the life of the page.
 *
 * ⚠️ AND THE SURFACES THAT HOST AN EDITOR HAVE IT ALREADY. `web/richEditor.ts`
 * and `web/app/task/taskRichEditor.ts` both import this module statically, so
 * wherever one of those has run it is in the registry and this resolves with no
 * request. Where it has not, the writable path takes this round trip and then
 * `index.ts`'s, in that order — the box has to exist before anything can be
 * wired into it, and the second is the big one.
 */
function withRichChrome(): Promise<RichChrome | null> {
  if (rich !== null) {
    return Promise.resolve(rich);
  }

  if (richAsked !== null) {
    return richAsked;
  }

  richAsked = import('../rich/chrome')
    .then(function (module): RichChrome {
      rich = module;

      return module;
    })
    .catch(function (): null {
      richAsked = null;

      return null;
    });

  return richAsked;
}

/**
 * The ten words the panel is drawn with, resolved server-side by
 * `App\Services\NotePostItChrome::labels()`.
 *
 * ⚠️ NOT ONE OF THEM IS FETCHED BY THE BROWSER'S TRANSLATOR, AND SIX OF THEM
 * COULD NOT BE. `app.postit_rename`, `app.note_title_placeholder`,
 * `app.note_title`, `app.postit_body_placeholder`, `app.note_body` and
 * `app.note_read_only` live at ROOT level in `lang/{locale}/app.php`, while
 * `php artisan lang:js` projects only the `js` group — so a browser-side
 * lookup of any of them answers with the key itself, in every locale
 * including English. `web/t.ts` takes no fallback argument, which is
 * deliberate: a key on screen is a bug report and plausible English is a bug
 * nobody reports.
 *
 * ⚠️ AND THE OTHER FOUR RIDE AS PROPS ANYWAY. `app.note_open`,
 * `app.postit_shade`, `app.postit_unshade` and `app.postit_close` exist in
 * BOTH groups with identical values today and nothing keeping the pairs in
 * step — the shade button used to be drawn from the root copy and relabelled
 * from the `js` copy, two copies of one string on one control. One builder,
 * one source.
 *
 * ⚠️ A FIELD RENAMED ON ONE SIDE ALONE RENDERS AS THE WORD "undefined", and
 * `tsc` cannot see it: this interface is a mirror of the PHP method rather
 * than a reading of it. `Tests\Feature\NotePostItLabelsAgreeTest` is what
 * keeps the two honest.
 */
export interface NotePostItLabels {
  /** `app.postit_rename` — the tooltip on the heading, for a writer only. */
  rename: string;
  /** `app.note_title_placeholder` — the rename field's placeholder. */
  titlePlaceholder: string;
  /** `app.note_title` — the rename field's accessible name. */
  titleLabel: string;
  /** `app.note_open` — the way out, to the notes screen. */
  open: string;
  /** `app.postit_shade` — roll up to the title bar. */
  shade: string;
  /**
   * `app.postit_unshade` — unroll.
   *
   * ⚠️ NEVER RENDERED BY THIS FILE. It is the word the shade button takes
   * once it has been pressed, and `index.ts` writes it; it rides here because
   * the alternative is the browser asking for a string one copy of which is
   * in a group it cannot read.
   */
  unshade: string;
  /** `app.postit_close` — take this post-it down. */
  close: string;
  /** `app.postit_body_placeholder` — shown while the prose is empty. */
  bodyPlaceholder: string;
  /** `app.note_body` — the editor's accessible name. */
  bodyLabel: string;
  /** `app.note_read_only` — what a viewer is told instead of an editor. */
  readOnly: string;
  /**
   * `app.postit_colour` — the colour button's tooltip and accessible name.
   *
   * ⚠️ THIS AND THE SEVEN BELOW ARE OPTIONAL, UNLIKE EVERY OTHER FIELD HERE.
   * `apps/desktop/src/views/PostIts.ts` builds a `NotePostItLabels` too, from
   * `packages/ui/generated/note-postit.ts`, and gains these eight the moment
   * that generated file is next rebuilt — before its own picker exists to
   * read them. A required field would fail the desktop's `tsc` the day this
   * ships rather than the day its own colour work reaches it; the web always
   * sends all eight (`NotePostItChrome::labels()` never omits one), and
   * `chrome.ts`'s own picker is drawn only where `defaultPostitColour` is
   * defined ({@link drawBar}), which is also where these are read.
   */
  colourButton?: string;
  /**
   * The six colour names, FLATTENED rather than a `Record` — every other
   * value this interface names is a plain string, and
   * `NotePostItLabelsAgreeTest::test_each_label_carries_the_word_and_not_the_key`
   * asserts each one against a literal; a nested map broke that assertion
   * with "Array to string conversion" the moment it tried to print one.
   */
  colourYellow?: string;
  colourPink?: string;
  colourBlue?: string;
  colourGreen?: string;
  colourOrange?: string;
  colourLilac?: string;
  /** `app.postit_colour_default`, with this reader's own default already in it. */
  colourDefault?: string;
}

/** One note, as much of it as a post-it is. */
export interface NotePostItSpec {
  /** The note's id. Every id, attribute and endpoint below is built from it. */
  id: number;
  /** The heading, as the database holds it. */
  title: string;
  /**
   * The body as MARKDOWN, which is what the hidden mirror field carries.
   *
   * ⚠️ NOT `noteHtml`, AND THE TWO ARE NOT INTERCHANGEABLE. `web/rich/editor.ts`
   * serialises the contenteditable into this field on every keystroke and the
   * save posts its value; seeding it with rendered HTML would post markup
   * where the column holds Markdown.
   */
  body: string;
  /**
   * `toHtml()`'s rendering of the body (`packages/core/prose/html.ts`), written
   * into the box as it is built.
   *
   * ⚠️ THE ONLY STRING IN THIS FILE THAT IS EVER WRITTEN AS HTML, and only
   * because that renderer escapes the text and refuses unsafe links — the same
   * exception the note's read pane and the drawer both make. Never anything a
   * reader typed.
   *
   * ⚠️ AND IT IS SEEDED RATHER THAN FILLED, which is what makes the post-it
   * `richHtml`'s first live caller: the box IS the panel, so a reader whose
   * editor chunk arrives late would otherwise watch a blank document where
   * the note is.
   */
  noteHtml: string;
  /**
   * Whether this reader may rewrite it. PRESENTATION ONLY —
   * `NoteController::update()` refuses regardless.
   *
   * ⚠️ IT DECIDES WHETHER `[data-postit-rename]` IS BUILT AT ALL, and that is
   * a payload decision as well as a visible one: `index.ts` puts `title` in
   * the save only where there is a field for one, so a panel that always drew
   * it would start posting a heading on every body pause for readers who may
   * not write — which `update()` refuses, so every pause would report a
   * failure.
   */
  canWrite: boolean;
  /**
   * This note's OWN colour, or `null`/absent for "the reader's own default" —
   * `notes.postit_colour`, unvalidated further here: the server already
   * refused anything off `AppearancePreference::postitColours()`.
   *
   * ⚠️ OPTIONAL, NOT REQUIRED — the desktop's own `PostIts.ts` builds a
   * `NotePostItSpec` too (`apps/desktop/src/views/PostIts.ts:115`) and this
   * property is the web's addition; a required field would break its build
   * the moment this shipped rather than the moment its own post-it colour
   * work reaches it. `assemble()` treats an absent value the same as `null`.
   */
  postitColour?: string | null;
  /** This reader's own appearance default — optional for the same reason above; `assemble()` falls back to `'yellow'`. */
  defaultPostitColour?: string;
  /** Where the notes screen shows this note. */
  openUrl: string;
  /**
   * Which board it belongs to, or `null`.
   *
   * ⚠️ OMITTED ENTIRELY WHEN NULL, never drawn empty. A post-it is opened
   * from Home or from a search, both of which span every board the reader
   * belongs to, so "the rota" with no board beside it names four different
   * rotas.
   */
  spaceName: string | null;
  /** Where a pause is written — `/notes/{id}/update`. */
  saveUrl: string;
  /** The forty words the editor's chrome is drawn with. */
  richLabels: RichEditorLabels;
}

/**
 * A `<div>` with a class.
 *
 * @param className
 */
function box(className: string): HTMLDivElement {
  const node = document.createElement('div');

  node.className = className;

  return node;
}

/**
 * A `<span>` with a class.
 *
 * ⚠️ THE ELEMENT TYPE IS THE PARTIAL'S, NEVER THE ONE THE CSS WOULD ALSO
 * ACCEPT — `web/rich/chrome.ts`'s rule. The heading, the board's name, the
 * state line and the resize grip are all `<span>`s there, and inside a flex
 * container a `<div>` lays out identically, so a substitution here is
 * invisible on screen and is still a substitution.
 *
 * @param className
 */
function span(className: string): HTMLSpanElement {
  const node = document.createElement('span');

  node.className = className;

  return node;
}

/**
 * A Font Awesome glyph.
 *
 * ⚠️ THE CLASS NAMES ARE COPIED, NEVER PICKED ON MEANING — the partial's own
 * rule. `fa-up-right-from-square`, `fa-chevron-up` and `fa-xmark` are each one
 * substitution away from a glyph that looks about right and is not the one
 * that was there; `fa-arrow-up-right-from-square` is a different icon and it
 * is what the rich editor's link popover uses.
 *
 * ⚠️ AND `aria-hidden`, WHICH THIS PARTIAL'S ICONS CARRY AND THE RICH
 * EDITOR'S DO NOT. Every control here already has an `aria-label`, so the
 * glyph is decoration twice over.
 *
 * @param glyph
 */
function icon(glyph: string): HTMLElement {
  const node = document.createElement('i');

  node.className = 'fas ' + glyph;
  node.setAttribute('aria-hidden', 'true');

  return node;
}

/**
 * A button — always `type="button"`. See this file's own docblock.
 *
 * @param className
 */
function control(className: string): HTMLButtonElement {
  const node = document.createElement('button');

  node.setAttribute('type', 'button');
  node.className = className;

  return node;
}

/**
 * Put a bare attribute on, or leave it off entirely.
 *
 * ⚠️ NEVER `setAttribute(name, String(on))`. `index.ts` asks `hasAttribute()`
 * and `closest()`, so a `"false"` is a yes.
 *
 * @param node
 * @param name
 * @param [on] Defaults to true — the attributes this panel always carries.
 */
function flag(node: Element, name: string, on = true): void {
  if (on) {
    node.setAttribute(name, '');
  }
}

/**
 * The tooltip a control carries, plus its accessible name.
 *
 * ⚠️ `title` AND `aria-label` CARRY THE SAME WORD, which is the partial's
 * shape on all three of the bar's controls.
 *
 * @param node
 * @param label
 */
function named(node: Element, label: string): void {
  node.setAttribute('title', label);
  node.setAttribute('aria-label', label);
}

/**
 * The heading, which is also the control that renames it.
 *
 * ⚠️ THERE IS NO PENCIL BESIDE IT AND NO ROOM FOR ONE: the bar already
 * carries three buttons in 320 pixels, and a title bar whose title is what you
 * press to rename it is what every desktop that has ever had one does.
 *
 * ⚠️ `role="button"` AND NO `aria-label`. This element is what
 * `aria-labelledby` names the whole post-it from, and a label here would
 * BECOME that name — the group would announce itself as "Rename this note"
 * rather than as the note. The words for what pressing does go in `title`,
 * which the accessible name only falls back to when there is no content, and
 * there always is.
 *
 * ⚠️ AND ONLY FOR A WRITER. `update()` refuses regardless, so a viewer
 * offered this would press it, type, and be told no.
 *
 * @param spec
 * @param labels
 */
function drawTitle(spec: NotePostItSpec, labels: NotePostItLabels): HTMLSpanElement {
  const node = span('tasks-postit-title');

  node.id = 'tasks-postit-title-' + String(spec.id);
  flag(node, 'data-postit-title');

  if (spec.canWrite) {
    node.setAttribute('role', 'button');
    node.setAttribute('tabindex', '0');
    node.setAttribute('title', labels.rename);
  }

  node.textContent = spec.title;

  return node;
}

/**
 * The rename field, rendered shut.
 *
 * ⚠️ BUILT SHUT RATHER THAN ON DEMAND, which is the partial's shape and the
 * one `index.ts` swaps by a single property.
 *
 * ⚠️ `hidden` RATHER THAN A CLASS: `uikit.min.css` enforces
 * `[hidden]{display:none!important}`, so nothing can leave it drawn, and it
 * drops out of the tab order for free.
 *
 * ⚠️ NOT `data-note-title`, WHICH IS THE NOTES SCREEN'S HOOK. `notes.js`
 * sweeps the document for that one and would wire a second live-save onto
 * this field — two writers of one heading, racing. The name says which
 * surface owns it.
 *
 * ⚠️ THE VALUE IS AN ATTRIBUTE, as the partial writes it, which is also the
 * property an untouched field answers with — `index.ts` reads `.value` the
 * moment the panel is wired to learn what the heading committed so far.
 *
 * @param spec
 * @param labels
 */
function drawRename(spec: NotePostItSpec, labels: NotePostItLabels): HTMLInputElement {
  const node = document.createElement('input');

  node.className = 'tasks-postit-rename';
  node.setAttribute('type', 'text');
  node.setAttribute('maxlength', '200');
  node.hidden = true;
  node.setAttribute('value', spec.title);
  node.setAttribute('placeholder', labels.titlePlaceholder);
  node.setAttribute('aria-label', labels.titleLabel);
  flag(node, 'data-postit-rename');

  return node;
}

/**
 * The colour picker's own menu: "use my default" plus the six names.
 *
 * ⚠️ PLAIN BUTTONS, `aria-pressed`, NO MENU ROLE. `role="menu"` promises the
 * ARIA menu pattern in full — arrow-key roving, `Home`/`End`, a required
 * `menuitem*` child on every one — which nothing here implements; a role
 * that lies about the keyboard model is worse than a group of ordinary
 * buttons a screen reader already knows how to work. `aria-pressed` states
 * exactly the fact there is: is THIS option the one in effect.
 *
 * ⚠️ BUILT SHUT, MATCHING {@link drawRename}'s OWN SHAPE. `index.ts` toggles
 * `hidden` on open and close; there is no third state.
 *
 * @param spec
 * @param labels
 */
function drawColourMenu(spec: NotePostItSpec, labels: NotePostItLabels): HTMLElement {
  const menu = box('tasks-postit-colours');

  menu.hidden = true;
  flag(menu, 'data-postit-colours');

  // ⚠️ `?? ''` ON EACH, NEVER READ AS ABSENT IN PRACTICE. These eight fields
  // are optional on the TYPE only, for the desktop's sake — see
  // `NotePostItLabels`'s own docblock; this function is called only where
  // `spec.defaultPostitColour` is defined, which the web's server always
  // sends alongside every one of these.
  const names: Array<[string, string]> = [
    ['', labels.colourDefault ?? ''],
    ['yellow', labels.colourYellow ?? ''],
    ['pink', labels.colourPink ?? ''],
    ['blue', labels.colourBlue ?? ''],
    ['green', labels.colourGreen ?? ''],
    ['orange', labels.colourOrange ?? ''],
    ['lilac', labels.colourLilac ?? ''],
  ];

  names.forEach(function ([value, label]) {
    const option = control('tasks-postit-colour-option');

    flag(option, 'data-postit-colour-option');
    option.setAttribute('data-value', value);
    option.setAttribute('aria-pressed', String((spec.postitColour ?? '') === value));

    if (value !== '') {
      const swatch = span('tasks-postit-colour-swatch');

      swatch.setAttribute('data-postit-colour-swatch', value);
      option.appendChild(swatch);
    }

    const text = span('tasks-postit-colour-name');

    text.textContent = label;
    option.appendChild(text);
    menu.appendChild(option);
  });

  return menu;
}

/**
 * The bar: the handle, and the three controls that are not part of it.
 *
 * ⚠️ THE BAR IS THE HANDLE, AND THE BUTTONS ON IT ARE NOT. `index.ts` starts
 * a drag from the bar's own background and stands down on anything with a
 * press of its own — otherwise Close would be a one-pixel drag that never
 * fires a click. It does NOT stand down on the heading, which is both handle
 * and control.
 *
 * ⚠️ AND THE BAR MUST BE MEASURABLE. The clamp is handed `bar.offsetHeight`
 * as the part of the box to keep on screen, because the bar is the only part
 * of a post-it that can be grabbed.
 *
 * @param spec
 * @param labels
 */
function drawBar(spec: NotePostItSpec, labels: NotePostItLabels): HTMLElement {
  const bar = box('tasks-postit-bar');

  flag(bar, 'data-postit-bar');

  const name = span('tasks-postit-name');

  name.appendChild(drawTitle(spec, labels));

  if (spec.canWrite) {
    name.appendChild(drawRename(spec, labels));
  }

  // ⚠️ WHICH BOARD, WHICH IS THE ONE FACT THE NOTE DOES NOT CARRY ON ITS
  // FACE — and omitted outright rather than drawn empty.
  if (spec.spaceName !== null) {
    const where = span('tasks-postit-where');

    where.textContent = spec.spaceName;
    name.appendChild(where);
  }

  bar.appendChild(name);

  // ⚠️ THE SAVE REPORTS ITSELF HERE, not as a toast: a post-it writes itself
  // many times while it is being typed, and six toasts for one paragraph is
  // the product's noisiest possible answer to "it worked". The element stays
  // in the document with nothing in it — a live region announces nothing if
  // it was not there before its text changed.
  const state = span('tasks-postit-state');

  flag(state, 'data-postit-state');
  state.setAttribute('role', 'status');
  state.setAttribute('aria-live', 'polite');
  bar.appendChild(state);

  // ⚠️ FOR A WRITER ONLY, like {@link drawRename}: `update()` refuses a
  // colour change regardless, so a viewer offered this would press it and be
  // told no.
  //
  // ⚠️ AND ONLY WHERE THE DESKTOP KNOWS WHAT TO DO WITH A PICK. `defaultPostitColour`
  // is optional on `NotePostItSpec` precisely so the desktop's own `PostIts.ts`
  // is not forced to supply it before its own `pickEdits()` reads
  // `postit_colour` back out — see that field's own docblock. Without this
  // gate a desktop reader could pick a colour, watch the panel say "Saved",
  // and lose the pick the moment `pickEdits()` drops the field on its way to
  // the queue. Core V35 stores the field and `pickEdits()` carries it, so the
  // desktop passes the default now; the gate stays for any host that does not.
  if (spec.canWrite && spec.defaultPostitColour !== undefined) {
    const wrap = box('tasks-postit-colour-wrap');
    const toggle = control('tasks-postit-button');

    flag(toggle, 'data-postit-colour-toggle');
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    named(toggle, labels.colourButton ?? '');
    toggle.appendChild(icon('fa-palette'));
    wrap.appendChild(toggle);
    wrap.appendChild(drawColourMenu(spec, labels));
    bar.appendChild(wrap);
  }

  // ⚠️ AN ANCHOR, NOT A BUTTON. This is the way OUT of the post-it and on to
  // the notes screen — where the shelf, the labels and the bin are — so
  // middle-click and ⌘-click have to work on it like any other link.
  const out = document.createElement('a');

  out.className = 'tasks-postit-button';
  out.setAttribute('href', spec.openUrl);
  named(out, labels.open);
  out.appendChild(icon('fa-up-right-from-square'));
  bar.appendChild(out);

  // ⚠️ `aria-expanded` IS THE STATE, and the icon follows it. Shading is not
  // "hiding" — the post-it is still there and still open — so a reader on a
  // screen reader needs the control to say which of the two it is about to
  // do. `index.ts` rewrites all three of these as it toggles.
  const shade = control('tasks-postit-button');

  flag(shade, 'data-postit-shade');
  shade.setAttribute('aria-expanded', 'true');
  named(shade, labels.shade);
  shade.appendChild(icon('fa-chevron-up'));
  bar.appendChild(shade);

  const close = control('tasks-postit-button');

  flag(close, 'data-postit-close');
  named(close, labels.close);
  close.appendChild(icon('fa-xmark'));
  bar.appendChild(close);

  return bar;
}

/**
 * The post-it's own chrome arguments — drawn here by {@link drawPanel} and handed
 * to the engine's mount (`index.ts`), which adopts the markup and so needs the
 * same spec in its island.
 */
export function richSpec(spec: NotePostItSpec, labels: NotePostItLabels): RichEditorSpec {
  return {
    box: 'tasks-postit-box-' + String(spec.id),
    value: 'tasks-postit-body-' + String(spec.id),
    richHtml: spec.noteHtml,
    placeholder: labels.bodyPlaceholder,
    label: labels.bodyLabel,
    bubble: true,
    gutter: false,
  };
}

/**
 * The panel: the editor for a writer, the prose for everybody else.
 *
 * ⚠️ NO BAR AT ALL, WHICH IS THE SAME SET OF ACTIONS SOMEWHERE ELSE. A
 * post-it is a few inches wide and a row of icons across the foot of one ate
 * the prose it was under. The formats come out OVER the words the moment some
 * are selected; the blocks are behind `/`.
 *
 * ⚠️ AND NO MARGIN ON PAPER THIS NARROW. The `+` and the drag handle need a
 * 3rem gutter, which is a tenth of every line on a 320px post-it — and what
 * they reach is the insert menu, which `/` opens without spending a pixel.
 *
 * ⚠️ NO MENTIONS, NO TASK LINKS, NO UPLOADS, and each is absent for a reason
 * of its own rather than for tidiness: `@` needs the board's people and
 * Home and the search span every board; the `/` picker's task and note groups
 * are fetched from a URL only a board's page can answer for; and an upload
 * needs a task to belong to, which a note has not got. They are omitted here
 * rather than set false, which is the same answer and says it once.
 *
 * ⚠️ THE MIRROR FIELD IS THIS FILE'S TO DRAW. `buildRichEditor()` NAMES the
 * field through `data-rich-value` and does not build it — every host draws
 * its own — and a host that draws the box and forgets the field gets an
 * editor that formats perfectly and saves nothing.
 *
 * ⚠️ AND THE VIEWER'S HALF CARRIES NO `[data-rich]` AT ALL, which is exactly
 * what `index.ts` tests to skip fetching the editor chunk for a panel that
 * has no box to wire.
 *
 * ⚠️ AND A THIRD SHAPE, REACHABLE ONLY WHEN THE BUILDER WOULD NOT LOAD: the
 * prose, and nothing else. `labels.readOnly` is NOT written there — it says
 * this reader may not write the note, which is a sentence about rights and
 * would be a flat lie about a chunk that 404'd. What the shape promises is
 * what `index.ts` promises on its own failure: a box that cannot save must not
 * look as though it can. With no `[data-rich]` and no mirror field, `draw()`
 * skips the editor fetch and `saving()` answers null, so nothing on it claims
 * anything.
 *
 * @param spec
 * @param labels
 * @param rich The rich-editor builder, or null where it would not load.
 */
function drawPanel(spec: NotePostItSpec, labels: NotePostItLabels, rich: RichChrome | null): HTMLElement {
  const panel = box('tasks-postit-panel');

  // ⚠️ READ BY NOTHING, AND KEPT. Grepped over `resources/`, `app/` and
  // `tests/`: the partial's own line was the only hit, and the stylesheet
  // uses the `.tasks-postit-panel` CLASS. It is carried across because a
  // dropped attribute in this family is precisely the failure this port
  // exists to avoid, and a reviewer finding it gone could not know it had
  // been checked.
  flag(panel, 'data-postit-panel');

  if (spec.canWrite && rich !== null) {
    panel.appendChild(rich.buildRichEditor(richSpec(spec, labels), spec.richLabels));

    // ⚠️ THE FIELD THE SAVE READS. `web/rich/editor.ts` serialises the box
    // into this on every keystroke and fires `change` when the caret leaves
    // it; `index.ts` posts its value. `hidden` is presentation only — nothing
    // here is submitted by a browser, and it is outside any form.
    const mirror = document.createElement('textarea');

    mirror.id = 'tasks-postit-body-' + String(spec.id);
    mirror.hidden = true;
    // ⚠️ `defaultValue`, WHICH IS THE TEXT CHILD — the same bargain
    // {@link drawRename} states about the heading, and the partial's own
    // (`<textarea id="{{ $postitValue }}" hidden>{{ $note->body }}</textarea>`).
    // `.value =` on a detached textarea sets the raw value and the dirty flag
    // and leaves the node CHILDLESS, so the element serialises as
    // `<textarea id="tasks-postit-body-42" hidden=""></textarea>` and its
    // `textContent` is the empty string. Every consumer in the tree reads
    // `.value` today, which both spellings answer identically, so nothing is
    // broken by the other one — it is simply the one place this file says a
    // rule about the DOM and then does the opposite, silently.
    mirror.defaultValue = spec.body;
    panel.appendChild(mirror);

    return panel;
  }

  // ⚠️ THE EXCEPTION TO THE NO-RAW-HTML RULE, and the same one the note's
  // read pane and the drawer both make — see {@link NotePostItSpec.noteHtml}.
  const read = box('tasks-markdown tasks-postit-read');

  read.innerHTML = spec.noteHtml;
  panel.appendChild(read);

  // ⚠️ THE SENTENCE IS ABOUT RIGHTS, so it is written only where rights are
  // the reason — see the third shape in this function's docblock.
  if (!spec.canWrite) {
    const told = document.createElement('p');

    told.className = 'tasks-postit-readonly';
    told.textContent = labels.readOnly;
    panel.appendChild(told);
  }

  return panel;
}

/**
 * One note as a post-it: the prose, and a bar to move it by.
 *
 * ⚠️ `role="group"`, NOT `role="dialog"`. A dialog promises a modal trap —
 * focus held inside, the page behind it inert — and a post-it promises the
 * opposite: you leave it open while you carry on reading the page under it,
 * and you may have four.
 *
 * ⚠️ `tabindex="-1"` IS WHAT MAKES IT FOCUSABLE WITHOUT BEING A TAB STOP.
 * `index.ts` moves focus here when the panel opens — a post-it is opened to be
 * READ, and a caret dropped straight into prose the whole board can see turns
 * the next keystroke into an edit of shared knowledge. It is also what gives
 * the Escape that closes the panel somewhere to be pressed from. Drop it and
 * focus goes to `<body>` and Escape stops closing.
 *
 * ⚠️ `aria-labelledby` POINTS AT THE HEADING, which is why that span carries
 * no label of its own.
 *
 * ⚠️ THE GRIP IS OURS AND NOT CSS `resize`. The native one needs `overflow`
 * on the element it is on, and the box that would have to carry it is the one
 * the editor's popovers hang out of — the `/` menu, the link panel and the
 * format popover are all absolutely positioned inside `.tasks-rich`, and an
 * `overflow` anywhere above them clips every one.
 *
 * ⚠️ `aria-hidden` AND NO TAB STOP ON THE GRIP. Resizing is a pointer act
 * with no keyboard equivalent here, and a control focus can land on but
 * nothing can do from is worse than one it walks past.
 *
 * ⚠️ IT ANSWERS WITH A PROMISE, AND THAT IS WHAT KEEPS `web/rich/chrome.ts`
 * OUT OF THE LAYOUT ENTRY. See {@link withRichChrome}. A reader who may not
 * write needs none of it, so the wait is taken only where the panel actually
 * has an editor in it — and it always resolves, never rejects.
 *
 * @param spec This note, and this reader's rights over it.
 * @param labels The ten words, resolved by the server.
 * @returns The `[data-postit]` box, ready to be put into the layer. Nothing
 *      reconciles it afterwards: `web/notePostIt/index.ts` and
 *      `web/rich/editor.ts` are its only writers from here on.
 */
export function buildNotePostIt(spec: NotePostItSpec, labels: NotePostItLabels): Promise<HTMLElement> {
  // ⚠️ ASKED ONLY WHERE THE PANEL WILL HAVE ONE. A viewer's post-it is prose
  // and a bar, so fetching a builder to not use would be the very waste this
  // door exists to stop.
  return (spec.canWrite ? withRichChrome() : Promise.resolve(null))
    .then(function (loaded): HTMLElement { return assemble(spec, labels, loaded); });
}

/**
 * The box itself, once the builder it may need is in hand.
 *
 * ⚠️ SPLIT OUT SO THE SHAPE IS ONE BLOCK. What differs between a writable
 * post-it and a viewer's is inside {@link drawPanel} and nowhere else; the
 * box, the bar and the grip are the same nodes in the same order either way.
 *
 * @param spec
 * @param labels
 * @param rich
 */
function assemble(spec: NotePostItSpec, labels: NotePostItLabels, rich: RichChrome | null): HTMLElement {
  const root = box('tasks-postit');

  root.setAttribute('role', 'group');
  root.setAttribute('tabindex', '-1');
  root.setAttribute('data-postit', String(spec.id));
  // ⚠️ READ BY VALUE, and an empty one means no saving at all: `saving()`
  // answers null without it rather than posting to the current page.
  root.setAttribute('data-postit-save', spec.saveUrl);
  root.setAttribute('aria-labelledby', 'tasks-postit-title-' + String(spec.id));

  // ⚠️ TWO ATTRIBUTES, TWO QUESTIONS. `data-postit-colour-raw` is what THIS
  // NOTE holds (absent means "the reader's own default"), which is what
  // `index.ts`'s picker compares a pick against; `data-postit-colour` is what
  // `postit.css` actually PAINTS — the raw value or the default, resolved —
  // and it is omitted for `yellow`, which needs no attribute at all because
  // it IS `--note-*` unchanged. Both are kept current by the picker from here.
  const defaultPostitColour = spec.defaultPostitColour ?? 'yellow';

  root.setAttribute('data-postit-default-colour', defaultPostitColour);

  if (spec.postitColour !== null && spec.postitColour !== undefined) {
    root.setAttribute('data-postit-colour-raw', spec.postitColour);
  }

  const effectiveColour = spec.postitColour ?? defaultPostitColour;

  if (effectiveColour !== 'yellow') {
    root.setAttribute('data-postit-colour', effectiveColour);
  }

  root.appendChild(drawBar(spec, labels));
  root.appendChild(drawPanel(spec, labels, rich));

  const grip = span('tasks-postit-size');

  flag(grip, 'data-postit-resize');
  grip.setAttribute('aria-hidden', 'true');
  root.appendChild(grip);

  return root;
}
