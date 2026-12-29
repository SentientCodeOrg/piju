/**
 * The box you type prose into: formatted while you type it, with its buttons
 * inside it.
 *
 * ⚠️ WHAT IS STORED IS STILL MARKDOWN. The box holds HTML — TaskMarkdown's own
 * output — and every change is serialised straight back to Markdown into a
 * hidden textarea, which is what the drawer saves and what every other screen
 * already reads. Nothing else in the product had to learn about rich text.
 *
 *     stored Markdown → TaskMarkdown → HTML in the box   (opening it)
 *     HTML in the box → TasksRichText.toMarkdown → stored Markdown   (typing)
 *
 * ⚠️ NOTHING THE BROWSER DID NOT MAKE GETS IN. Paste is plain text, run through
 * TaskMarkdown on the server and inserted as its output; drop is plain text.
 * So the HTML in the box is always either the server's or ours, and the
 * serialiser has a closed set of shapes to handle.
 *
 * ⚠️ THE BUTTONS ARE INSIDE THE BOX AND MUST NOT TAKE FOCUS. A press that moved
 * focus would collapse the selection the button is meant to act on — the same
 * bug the old toolbar had, and the reason for the mousedown refusal below.
 *
 * document.execCommand is deprecated and used deliberately: it is the only way
 * to edit a contenteditable that keeps the browser's own undo stack, and an
 * editor whose ⌘Z does nothing is worse than no editor. Everything it produces
 * is handled by TasksRichText.toMarkdown, including the tags it picks that we
 * would not have (`b` for `strong`, `div` for `p`).
 *
 * ⚠️ PORTED FROM `resources/js/app/rich-editor.js`, WHICH IS DELETED. A LIFT,
 * not a rewire: `window.TasksRichEditor` is still published, from module scope.
 * The reader that forced it WAS `task-drawer.js`, a classic script that could
 * import nothing and took seven names off it at use time (`fill`, `files`,
 * `filesPending`, `clearFiles`, `showLinks`, `knowPeople`, `EMOJI`); round 5
 * (2026-09-18) deleted that file. The same seven are read today from
 * TypeScript — `web/app/task/TaskSurface.tsx` and `taskRichEditor.ts`, through
 * `richEditor()` — which is what `rich/__tests__/editor.test.ts`'s roster
 * premise now scans. So `web/seams.ts`'s
 * `richEditor()` keeps its wrapper and no caller changes.
 *
 * ⚠️ AND `note-postit.js` NO LONGER COMES THROUGH THAT DOOR. It was the second
 * reader and the SOLE witness for `wire` and `unwire`; it is
 * `web/notePostIt/index.ts` since the post-it port, which takes both off a
 * dynamic `import()` of this module (`:453`, `:491`, `:1415`, `:1464`) rather
 * than off the global — the editor is ~169KB and a post-it can be drawn on any
 * page, so the dependency is taken when one actually draws.
 * `web/rich/__tests__/editor.test.ts` asks that as a scan over CALLS on the
 * namespace, which is why narrowing the roster list there was not a repair.
 *
 * ⚠️ AND IT SITS UNDER `web/rich/` RATHER THAN BESIDE ITS LOADER, WHICH IS NOT
 * A PREFERENCE. `web/richEditor.ts` is the memoised `import()` plus the notes
 * pane's island, cited by name from `screens/App/Notes.tsx`,
 * `app/task/TaskSurface.tsx` and `app/task/taskRichEditor.ts`, so this module
 * could not take that stem. It also rules out `web/richEditor/`:
 * `EveryViteEntryExistsTest`'s own resolver answers a directory specifier with
 * `index.*` and NOTHING ELSE (`:346-360`), so a `richEditor/` directory beside
 * `richEditor.ts` would make the loader unreachable to its walk — measured on
 * `73f499ed`, which paid for exactly that with `rowCursor`. `web/rich/` had
 * room for `rich-text.js` when its turn came, and it is `text.ts` there now.
 *
 * ⚠️ `rich-text.js` CAME WITH IT AFTER ALL — LATER, AND IT IS DELETED NOW.
 * It was its own seam with its own global (`window.TasksRichText`) and its
 * own 702-line test, read from here sixteen times and never at evaluation
 * time; every loader — `web/richEditor.ts`, `web/drawer.ts`,
 * `note-postit.js` — awaited it FIRST, which was the contract those three
 * stated in their own words. It is `web/rich/text.ts` now, in this same
 * directory, a static `import` below rather than a global, which is what let
 * that throw-on-missing seam close for good; the load-order contract those
 * three loaders stated is now the module system's own guarantee — an import
 * always finishes evaluating before the module that imports it runs — so
 * none of them sequence it by hand any more.
 *
 * ⚠️ THIS FILE STAYED ONE FILE EVEN SO, WHICH USED TO BE A TEST'S CONSTRAINT
 * RATHER THAN TASTE. `tests/js/tasks-notes.test.mjs` evaluates this module
 * with `new Function('window', 'document', …)`, through
 * `tests/js/helpers/typescript.mjs`, which strips types and blanks `export ` —
 * and, now, a leading value `import { … } from '…';` line too, so a caller
 * that wants the names it named must supply that dependency's own source
 * ahead of this one, the same way a real bundler would resolve it. See that
 * helper's own docblock for why the path stays a literal at the call site
 * rather than something this helper resolves.
 *
 * ⚠️ THREE STANDING CASTS, STATED HERE SO THEY ARE NOT RESTATED NINETY TIMES.
 *
 *   `window.getSelection()!` — `lib.dom` types it `Selection | null`. It answers
 *   null only for a document with no browsing context (a `DOMParser` tree, a
 *   detached frame), never for the page an editor is being typed in. The script
 *   never asked, and the `!` is that same claim written down.
 *
 *   `MaybeClosest` — the script feature-detects `closest`, `matches` and
 *   `contains` on an `EventTarget` or a bare `Node` before using them, which
 *   `lib.dom` calls impossible because it declares them on `Element`. The
 *   detects are all kept; the value is read through this shape, which admits
 *   their absence, rather than asserted to be an `Element` it may not be.
 *
 *   `document.execCommand` — deprecated in `lib.dom`, present in every browser
 *   this product supports, and the whole reason the editor has an undo stack.
 *   See this docblock's fourth paragraph. Its third argument is typed
 *   `string | undefined` there; the script passes `null` three times and
 *   `false` once, and those four are passed on unchanged.
 *
 *   `(input as HTMLElement).focus()` — eight functions here take the box's
 *   contenteditable as an `Element`, which is what `querySelector` answers,
 *   and `lib.dom` puts `focus()` on `HTMLElement`. The runtime guarantee is
 *   the markup: `web/rich/chrome.ts:811` draws `[data-rich-input]` on a `<div>`
 *   (`box()`, `:159`) and on nothing else. That partial is deleted; the box is
 *   built in the browser now.
 */

import { noteIdOf } from './noteLinks';
import { blockRule, inlineRule, isBlock, markdownFromHtml, mentionLabel, mentionQuery, safeHref, taskQuery, toMarkdown, wikiQuery, wikiTitle } from './text';
import type { Person } from './text';
import { EMOJI } from '@piju/core/prose/emoji';

// Moved verbatim into `./text` (plan §4.3); still this module's exports and roster members.
export { markdownFromHtml, mentionLabel, mentionQuery, taskQuery, wikiQuery };
export type { Person };

/**
 * A node the script asks `closest`, `matches` or `contains` of without knowing
 * it is an Element.
 *
 * ⚠️ THE DETECT IS THE POINT. A `mousedown` can come from the document or from
 * a text node, neither of which carries any of the three — `lib.dom` says
 * otherwise about `EventTarget`'s descendants, so the detect is unwritable
 * against the ambient type.
 */
interface MaybeClosest {
  closest?(selector: string): Element | null;
  matches?(selector: string): boolean;
  contains?(other: Node | null): boolean;
}

/** What an inline typing rule builds — `text.ts`'s `inlineRule()`'s answer. */
interface InlineRule {
  command: string;
  text: string;
  length: number;
}

/** What a block typing rule builds — `text.ts`'s `blockRule()`'s answer. */
interface BlockRule {
  command: string;
  value: string;
  length: number;
}

/** One block move, as `moveLog()` keeps it. */
export interface MoveStep {
  at: number;
  [key: string]: unknown;
}

/** What a box has moved, and how much has been typed since. */
export interface MoveLog {
  edits: number;
  done: MoveStep[];
  undone: MoveStep[];
}

/**
 * The contenteditable, with the unbinder `wire()` hangs off it.
 *
 * ⚠️ AN EXPANDO, AND DELIBERATELY ONE. `wire()` binds three listeners to the
 * DOCUMENT per box and nothing else can take them back; `unwire()` finds them
 * through this property. It is written by this module and read by this module,
 * which is the runtime guarantee the cast at each `querySelector` states.
 */
interface RichInput extends HTMLElement {
  tasksRichOff?: (() => void) | null;
}

/**
 * The object this file publishes, typed off the publisher at the foot of this
 * file and off nothing else.
 *
 * ⚠️ EIGHTEEN MEMBERS, SPELT OUT. `web/seams.ts:248-260` describes five of them
 * for the React side from a hand-written interface; the vanilla readers take
 * thirteen. Nothing typechecks either handover — `resources/js/app` is excluded
 * from this program — so `web/rich/__tests__/editor.test.ts` reads those callers
 * as text and checks every name they take against this object.
 */
interface RichEditorApi {
  format: typeof format;
  fill: typeof fill;
  wire: typeof wire;
  unwire: typeof unwire;
  moveClaim: typeof moveClaim;
  noteIn: typeof noteIn;
  knowPeople: typeof knowPeople;
  matches: typeof matches;
  mentionLabel: typeof mentionLabel;
  mentionQuery: typeof mentionQuery;
  taskQuery: typeof taskQuery;
  wikiQuery: typeof wikiQuery;
  markdownFromHtml: typeof markdownFromHtml;
  showLinks: typeof openLinks;
  closeMenu: typeof closeMentions;
  files: typeof carriedFiles;
  filesPending: typeof filesPending;
  clearFiles: typeof clearFiles;
  EMOJI: typeof EMOJI;
}

/**
 * ⚠️ `declare global` RATHER THAN A LOCAL CAST, and the reason is textual as
 * much as typed. Two source-reading tests grep THIS FILE for these names as
 * written: `web/__tests__/linkTitle.test.ts:814` for
 * `window.TasksLinkTitle.<member>`, and `web/rich/__tests__/editor.test.ts`
 * for `window.TasksNotePostIt`. A `host().…` cast would spell both
 * differently and both of those guards would go quietly blind.
 *
 * ⚠️ `TasksNotePostIt` IS NOT HERE, AND NOT BY CHOICE. `web/rich/globals.d.ts`
 * already declares it for the whole program, with the members this file
 * calls; TypeScript allows one declaration of a global, so a second would be a
 * conflicting redeclaration. It is used as that file types it.
 *
 * ⚠️ `TasksRichText` USED TO BE HERE TOO, NOT OPTIONAL — the one seam in this
 * layer that threw rather than degraded, because every loader awaited
 * `rich-text.js` before this module and the script read it unguarded at
 * sixteen call sites. It is `text.ts`'s own named exports now, imported
 * above, so there is nothing left on `Window` to declare for it.
 */
declare global {
  interface Window {
    /** Published at the foot of this file — see `RichEditorApi`. */
    TasksRichEditor?: RichEditorApi;
    /** `web/linkTitle.ts:636`'s module-scope publisher. */
    TasksLinkTitle?: {
      soleUrl(text: string): string | null;
      resolve(url: string): Promise<{ url: string; title: string; host: string } | null>;
    };
  }
}
/**
 * Actions that replace or insert a BLOCK, and so cannot run inside a table
 * cell. See the guard at the top of run().
 */
const BLOCK_ACTIONS: Record<string, number> = {
  p: 1, h1: 1, h2: 1, h3: 1, quote: 1, pre: 1, hr: 1, table: 1,
  insertUnorderedList: 1, insertOrderedList: 1, checklist: 1
};

/** What the inline typing rules build. */
const INLINE_TAGS: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  strikeThrough: 'del',
  underline: 'u',
  // ⚠️ `mark`, and there is no execCommand for it — `hiliteColor` paints
  // a `span[style]`, which TaskMarkdown strips on the way back. run()
  // wraps the selection itself for this one.
  highlight: 'mark',
  code: 'code'
};

/**
 * The box a node is in, if any.
 */
function boxOf(node: Node | null): Element | null {
  const el = node && node.nodeType === 3 ? node.parentNode : node;
  const maybe = el as unknown as MaybeClosest | null;

  return maybe && maybe.closest ? maybe.closest('[data-rich-input]') : null;
}

/**
 * What each box said when it was last filled, and the stored Markdown behind it.
 *
 * ⚠️ A BOX NOBODY HAS TOUCHED MIRRORS THE STORED TEXT, NOT ITS OWN SPELLING OF
 * IT. The two are equivalent but not always identical — `*italic*` comes back
 * as `_italic_` — and where the serialiser cannot say a construct at all, as
 * with an HTML block the server strips (`<div>x</div>` draws an empty box),
 * the box's spelling is EMPTY. Every reader of the field compares it with the
 * stored text — the description's commit, a note's autosave, a comment's
 * Save — so mirroring the spelling posted a rewrite on a bare click in and
 * out, and for the HTML block it posted nothing: the description, the note or
 * the post-it was deleted on the first blur. Measured on the web.
 */
const baselines = new WeakMap<Element, { spelled: string; stored: string }>();

/**
 * Write what is in the box into the field the rest of the product reads.
 *
 * ⚠️ THE HIDDEN TEXTAREA IS THE CONTRACT. task-drawer.js saves on its
 * `change`, the comment form posts its value, and neither knows this editor
 * exists. Mirroring on every input keeps them true even when a save is
 * triggered by something other than leaving the box.
 *
 * @param input The contenteditable.
 * @param commit Also announce it, which is what saves it.
 */
function mirror(input: Element, commit: boolean): void {
  const box = input.closest('[data-rich]');
  // data-rich-value is stamped on every [data-rich] box the server renders.
  const field = box ? document.getElementById(box.getAttribute('data-rich-value') as string) : null;

  if (!field) {
    return;
  }

  const markdown = toMarkdown(input);
  const base = baselines.get(input);

  // The element data-rich-value names is always the hidden textarea the
  // rest of the product reads.
  (field as HTMLTextAreaElement).value = base !== undefined && base.spelled === markdown ? base.stored : markdown;

  if (commit) {
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * Put the caret immediately after a node, outside it.
 *
 * ⚠️ Outside is the point. A caret left inside the `strong` that a typing
 * rule just made keeps everything typed afterwards bold, so `**hi** there`
 * would bold the rest of the sentence.
 */
function caretAfter(node: Node): void {
  const selection = window.getSelection()!;
  const range = document.createRange();
  // ⚠️ A ZERO-WIDTH SPACE, because a caret cannot reliably sit in an empty
  // text node — with nothing to stand in, the next character lands back
  // inside the element and the whole sentence comes out bold.
  // TasksRichText.toMarkdown strips it, so it never reaches what is
  // stored.
  const tail = document.createTextNode('\u200B');

  if (node.parentNode) {
    node.parentNode.insertBefore(tail, node.nextSibling);
  }

  range.setStart(tail, 1);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * Apply an inline typing rule: replace the marked-up text with an element.
 *
 * ⚠️ THROUGH THE BROWSER'S OWN COMMAND, so ⌘Z takes the formatting back and
 * returns the characters that made it. Built by hand the rule was invisible
 * to the undo stack — see insertHtml().
 *
 * ⚠️ AND A ZERO-WIDTH SPACE AFTER IT, for the reason caretAfter() gives: a
 * caret left inside the `strong` keeps everything typed afterwards bold, so
 * `**hi** there` would bold the rest of the sentence.
 *
 * @param node The text node the caret is in.
 * @param offset Where the caret is.
 */
function applyInline(node: Text, offset: number, rule: InlineRule): void {
  const range = document.createRange();
  const name = INLINE_TAGS[rule.command] || 'strong';

  range.setStart(node, offset - rule.length);
  range.setEnd(node, offset);

  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);

  // escaped(): this is what somebody just typed, and it is about to be
  // part of an HTML string.
  insertHtml('<' + name + '>' + escaped(rule.text) + '</' + name + '>&#8203;');
}

/**
 * Apply a block typing rule: take the marker out and change the block.
 */
function applyBlock(node: Text, offset: number, rule: BlockRule): void {
  const input = boxOf(node);
  const range = document.createRange();

  range.setStart(node, offset - rule.length);
  range.setEnd(node, offset);

  // The typed number, read before the marker goes: `3. ` starts at 3.
  const typed = parseInt(range.toString(), 10);

  range.deleteContents();

  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);

  if (rule.command === 'insertUnorderedList' || rule.command === 'insertOrderedList') {
    listRule(input, rule.command, typed);

    return;
  }

  if (rule.command === 'insertCheck') {
    checkRule(input, rule.value === 'x');

    return;
  }

  if (rule.command === 'formatBlock') {
    formatRule(input, rule.value, range);

    return;
  }

  document.execCommand(rule.command, false, (rule.value || null) as string);
}

/**
 * Turn the line the caret is on into a heading or a quote.
 *
 * ⚠️ THREE THINGS `formatBlock` GETS WRONG HERE, and all three are a
 * consequence of the marker having just been deleted — the same shape as
 * listRule()'s two.
 *
 * IT WALKS BACKWARDS OUT OF AN EMPTY BLOCK. The block is empty because the
 * `# ` that was in it has gone, and Chrome answers that by formatting the
 * PREVIOUS block instead: writing a line, pressing Enter and typing
 * `# Title` produced `<h1>alphaTitle</h1>` — the heading swallowed the line
 * above it and the words nobody meant to title came back inside the title.
 * Measured in Chrome, not assumed. A `<br>` to stand in is the whole
 * difference, which is what {@see standIn} puts there.
 *
 * IT WALKS FORWARDS OUT OF THE ROOT. With the caret in a bare text node
 * directly under the box — which is what the FIRST line of a box always is,
 * until a second line forces the browser to wrap it — the command reaches
 * past it and renames the block AFTER it, deleting the loose run on the way:
 * `alpha<div>beta</div>` came back as `<h1>beta</h1>` alone. So a loose run
 * is given a block of its own before the command ever sees it.
 *
 * AND THERE IS NOTHING TO RENAME IN AN EMPTY BOX. The box is filled with
 * `innerHTML = ''`, so `# ` typed as the very first thing leaves no block
 * at all; the command does nothing and reports no failure, and the marker
 * is simply eaten. {@see openBlock} is that case and only that case.
 *
 * @param input The box.
 * @param value The rule's tag, as `<h2>`.
 * @param range Where the marker used to be.
 */
function formatRule(input: Element | null, value: string, range: Range): void {
  const here = blockAround(caretNode(), input) || wrapCaretRun(input, caretNode());

  if (!here) {
    openBlock(value, range);

    return;
  }

  standIn(here);
  document.execCommand('formatBlock', false, value);
}

/**
 * Give the caret's own loose run at the root a block of its own.
 *
 * ⚠️ THE ONE RUN {@see wrapLooseLines} DELIBERATELY LEAVES ALONE. There it
 * is the line being turned into a list item, which the browser wraps
 * itself; here it is the line being renamed, and a command that has no
 * element to rename reaches for somebody else's.
 *
 * @param input The box.
 * @param node Where the caret is.
 * @returns The new block, or null when the run holds nothing.
 */
function wrapCaretRun(input: Element | null, node: Node | null): Element | null {
  const selection = window.getSelection()!;
  // Read BEFORE the move, because that is what has to be put back.
  const offset = selection && selection.rangeCount ? selection.getRangeAt(0).startOffset : 0;
  let top = node;

  // The caret is on the box itself: an empty box, which openBlock() owns.
  if (!input || !node || node === input) {
    return null;
  }

  while (top && top.parentNode && top.parentNode !== input) {
    top = top.parentNode;
  }

  if (!top || !input || top.parentNode !== input || isBlock(top)) {
    return null;
  }

  const run: Node[] = [top];
  let before = top.previousSibling;
  let after = top.nextSibling;

  while (before && !isBlock(before)) {
    run.unshift(before);
    before = before.previousSibling;
  }

  while (after && !isBlock(after)) {
    run.push(after);
    after = after.nextSibling;
  }

  // An empty line is not a line to rename — it is the empty box case, and
  // openBlock() is what answers that.
  if (run.every(isBlank)) {
    return null;
  }

  const wrapper = document.createElement('div');

  input.insertBefore(wrapper, run[0]);
  run.forEach(function (child) {
    wrapper.appendChild(child);
  });

  // ⚠️ THE CARET IS RE-SEATED. The nodes moved, and Chrome answers a move
  // by collapsing the selection to the start of the box — which is a
  // different line from the one being renamed.
  const caret = document.createRange();

  caret.setStart(node, offset);
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);

  return wrapper;
}

/**
 * Put a checkbox at the head of the line the caret is on.
 *
 * ⚠️ A CHECKBOX ONLY EXISTS INSIDE A LIST ITEM. `- [ ] ` is GFM's syntax
 * for a task list, and `[x]` written in a paragraph is literally the two
 * brackets — so a line that is not an item yet is made into one first,
 * which is what `[] ` typed on a plain line means.
 *
 * ⚠️ THROUGH `insertHTML`, so ⌘Z takes it back. The caret is at the head of
 * the item — the marker that was there has just been deleted — which is
 * exactly where the box goes.
 *
 * @param input The box.
 * @param checked Whether it goes in ticked.
 */
function checkRule(input: Element | null, checked: boolean): void {
  const item = itemForCheck(input);

  if (!item || checkOf(item)) {
    return;
  }

  putCheck(input, item, checked);
}

/**
 * The list item the caret is on, making one of the line if it is not an
 * item yet.
 *
 * ⚠️ THE NODE THE CARET WAS ON IS THE FALLBACK, not the live caret.
 * listRule() ends by lifting the new list out of the block it was built in,
 * with `replaceChild`, and Chrome answers that by collapsing the selection
 * to the BOX itself — so immediately afterwards the caret names no item at
 * all, and the button turned a paragraph into a bullet without ever putting
 * the box on it. The text node the caret was in moved WITH the list and
 * still names the item.
 *
 * @param input The box.
 */
function itemForCheck(input: Element | null): Element | null {
  const at = caretNode();
  const item = itemAround(at, input);

  if (item) {
    return item;
  }

  listRule(input, 'insertUnorderedList');

  return itemAround(caretNode(), input) || itemAround(at, input);
}

/**
 * Put a checkbox at the head of a list item.
 *
 * ⚠️ THROUGH `insertHTML`, so ⌘Z takes it back — which is why the caret is
 * moved to the head first: that is where the command inserts, and after the
 * list rule it may not be anywhere near the item at all.
 *
 * ⚠️ FIXER ROUND — DEFECT 2. AN OTHERWISE-EMPTY ITEM GETS A TRAILING
 * NON-BREAKING SPACE, IN THE SAME `insertHTML` STRING. Measured live: an
 * item whose only child is about to be this checkbox collapses the
 * selection to `LI` offset 1 with ZERO client rects, and the browser
 * paints the caret at the input's own border — BEFORE its `margin-right:
 * 5.6px` — rather than clear of it; type one character and it lands after
 * the margin, which is the gap the reader sees appear. `App\Services\
 * TaskMarkdown::render()` never has this problem: `- [ ] thing` always
 * comes back as `<li><input …> thing</li>`, a real space text node after
 * the box even when "thing" is empty — this editor's own freshly-made item
 * had none, which is the parity gap.
 *
 * ⚠️ AND IT HAS TO BE A NON-BREAKING SPACE, NOT A PLAIN ONE. `.tasks-rich-
 * input` computes `white-space: normal`, which collapses a TRAILING plain
 * space to nothing — 0 client rects, same defect, confirmed measured — and
 * a `<br>` filler measured the same way. `\u00A0` is the one character
 * `white-space: normal` never collapses, and it is what gave the caret a
 * real rect 9.1px clear of the checkbox (the 5.6px margin plus the NBSP's
 * own width). Do not "simplify" this to a plain space: `text.ts`'s own
 * `list()` already strips ONE leading run of whitespace off the text that
 * follows a checkbox, before writing the marker's OWN trailing space
 * (`text.ts`'s own `if (box !== '') { text = text.replace(/^\s+/, ''); }`)
 * — `\s` matches `\u00A0` in JavaScript, so that existing guard is what
 * stops this NBSP from accumulating into a wider gap on every save; a
 * plain space would be stripped by the very same rule and prove nothing
 * different, but reads as though it would collapse in the box the moment
 * it is typed next to — it does not, because it is never typed AT ALL,
 * only ever inserted here, once, before anything else is.
 *
 * ⚠️ ONLY WHEN THE ITEM IS OTHERWISE EMPTY. An item that already reads
 * "buy milk" must not gain a leading space it never had — `isBlank()` is
 * this file's own emptiness test (`renameLine()`'s `run.every(isBlank)`
 * trusts it the same way), applied to every child the item holds BEFORE
 * the checkbox goes in: no children at all, or only a blank text node, or
 * only the browser's own `<br>` filler, all count as empty.
 *
 * @param input The box.
 * @param item The li.
 * @param checked Whether it goes in ticked.
 */
function putCheck(input: Element | null, item: Element, checked: boolean): void {
  const wasEmpty = Array.prototype.every.call(item.childNodes, isBlank);

  const caret = document.createRange();

  caret.setStart(item, 0);
  caret.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(caret);

  insertHtml('<input type="checkbox"' + (checked ? ' checked' : '') + '>' + (wasEmpty ? '\u00A0' : ''));

  // ⚠️ `insertHtml()` ALREADY ASKS FOR `styleWithCSS` OFF, and its own
  // comment says why: with it on, `insertHTML` rewrites what it inserts
  // into spans carrying the computed style. That is a REQUEST, not a
  // guarantee, and here it is not worth losing a list over — a box wrapped
  // in a span is a box `text.ts`'s `checkbox()` cannot see (it filters the
  // item's DIRECT children), so the line would save as a plain bullet, and
  // `pruneChecks()` deletes any checkbox whose parent is not an `li`
  // outright. Observed once in Chrome while this was being fixed, which is
  // once more than a defect that eats a checklist needs to be seen.
  liftCheck(item);

  freeChecks(input);
}

/**
 * Put a freshly-inserted checkbox back where its readers look for it.
 *
 * `insertHTML` may wrap what it inserts; every reader of a task item asks
 * for an `input` among the item's OWN children. Moves the box to the head
 * of the item and unwraps a wrapper it has emptied, and does nothing at all
 * in the ordinary case where the command behaved.
 *
 * @param item The li.
 */
export function liftCheck(item: Element): void {
  const check = item.querySelector('input[type="checkbox"]');

  if (!check || check.parentNode === item) {
    return;
  }

  const wrapper = check.parentNode as Element | null;

  item.insertBefore(check, item.firstChild);

  // What is left of the wrapper is the rest of the line, which belongs to
  // the item rather than to a span the command invented.
  while (wrapper && wrapper.firstChild) {
    item.appendChild(wrapper.firstChild);
  }

  if (wrapper && wrapper.parentNode === item) {
    item.removeChild(wrapper);
  }
}

/**
 * The checkbox a list item carries, if any.
 *
 * ⚠️ ITS OWN, not one belonging to an item nested inside it — the marker
 * this stands for is written on ONE line.
 *
 * ⚠️ A LOOSE ITEM (a blank line between items) HOLDS ITS BOX IN ITS FIRST
 * `p`: `<li><p><input> a</p></li>`. That is the same box, so it is looked
 * for there too — text.ts's `checkbox()` reads it from both places.
 *
 * @param item li
 */
export function checkOf(item: Element | null): Element | null {
  if (!item) {
    return null;
  }

  const first = item.firstElementChild;
  // childNodes behaves like an array for length and indexing.
  const own = Array.prototype.slice.call(item.childNodes as unknown as Node[])
    .concat(tagName(first) === 'p' ? Array.prototype.slice.call(first!.childNodes as unknown as Node[]) : []);

  return (own.filter(function (child: Node) {
    // tagName() === 'input' already confirms this childNode is an Element.
    return tagName(child) === 'input'
      && String((child as Element).getAttribute('type') || '').toLowerCase() === 'checkbox';
  })[0] as Element) || null;
}

/**
 * Let the checkboxes in an editable box be ticked.
 *
 * ⚠️ THE RENDERER WRITES THEM `disabled`, and it is right to: everywhere
 * else a description is rendered — a comment in the thread, a note somebody
 * may only read — the box is a picture of the Markdown and nothing more. In
 * a box you can type in it is the control, and a disabled input does not
 * fire a click at all, so there is nothing to listen for until this runs.
 *
 * @param input The contenteditable.
 */
function freeChecks(input: Element | null): void {
  if (!input || input.getAttribute('contenteditable') !== 'true') {
    return;
  }

  // querySelectorAll's NodeList behaves like an array for length and indexing.
  Array.prototype.forEach.call(input.querySelectorAll('input[type="checkbox"]') as unknown as Element[], function (check: Element) {
    check.removeAttribute('disabled');
    // A caret has no business inside the control, and the browser will
    // put one there on a click without this.
    check.setAttribute('contenteditable', 'false');
  });

  // A paste inserts its mention chips unlocked (see pastable()); lock them.
  Array.prototype.forEach.call(input.querySelectorAll('.tasks-mention') as unknown as Element[], function (chip: Element) {
    chip.setAttribute('contenteditable', 'false');
  });
}

/**
 * Rendered Markdown, ready for a paste's `insertHTML`.
 *
 * ⚠️ NO `contenteditable="false"` GOES IN. Chrome's insertHTML, merging the
 * first pasted paragraph into the caret's, drops such an element AND EVERY
 * WORD AFTER IT: `by <@2> see [[x]]` arrived as `by ` (measured 2026-10-04,
 * on the server's markup and the client's alike). freeChecks() locks the
 * chips again once they are in.
 *
 * @param html The renderer's output.
 */
function pastable(html: string): string {
  return String(html || '').replace(/ contenteditable="false"/g, '');
}

/**
 * Turn the line the caret is on into a list item.
 *
 * ⚠️ TWO THINGS `document.execCommand` GETS WRONG HERE, both of them a
 * consequence of the marker having just been deleted.
 *
 * The command is a TOGGLE. Typing `- ` on a line that is already a bullet —
 * which is every line after the first, because the browser opens the next
 * item for you — turned the list back OFF for that item, dropped the words
 * out of the list, and left an empty bullet where they had been.
 *
 * And it NESTS. With the marker gone the block is empty, and an
 * `insertUnorderedList` run from an empty block puts the new `ul` INSIDE
 * that block instead of replacing it. `<div><ul>…</ul></div>` is not a
 * shape TaskMarkdown ever produces, so the box looked right and the list
 * was gone from the Markdown the next save stored.
 *
 * @param input The box.
 * @param command insertUnorderedList or insertOrderedList.
 * @param typed The number typed before `.`, for an ordered list.
 */
function listRule(input: Element | null, command: string, typed = 1): void {
  const want = command === 'insertOrderedList' ? 'ol' : 'ul';
  const item = itemAround(caretNode(), input);

  // Already a bullet of the kind being asked for: the marker was the only
  // thing to take out. `1. ` on a bulleted line still has work to do, so
  // only the matching kind stops here.
  if (item && tagName(item.parentNode) === want) {
    return;
  }

  wrapLooseLines(input, caretNode());
  // ⚠️ EVERY STEP RE-READS THE CARET. standIn moves it, and the command
  // rebuilds the nodes around it, so a node held from before is a node
  // that may no longer be in the document.
  standIn(blockAround(caretNode(), input));
  document.execCommand(command, false, null as unknown as string);
  dropHusk(item, input);
  unnestList(caretNode(), input);
  pruneChecks(input);

  // text.ts reads `start` back, so `2024. ` keeps its number.
  const list = want === 'ol' && typed !== 1 && typed >= 0 ? ancestor(caretNode(), input, 'ol') : null;

  // ⚠️ ONLY A LIST THIS RULE MADE. The command merges into an adjacent `ol`,
  // and `start` on that one would renumber every item already in it.
  if (list && list.children.length === 1) {
    list.setAttribute('start', String(typed));
  }
}

/**
 * Take out the bullet the browser emptied but did not remove.
 *
 * ⚠️ `1. ` TYPED ON A BULLET LEAVES THE BULLET BEHIND. Changing one item's
 * list from `ul` to `ol` should move it; run from inside the browser's own
 * typing event it instead opens the `ol` after the list and leaves the item
 * it came from as an empty `li`, which is a stray `- ` line in what gets
 * saved. Nothing reproduces it from a console — the same call on the same
 * DOM outside the event does the right thing — so this cleans up after it
 * rather than trying to avoid it.
 *
 * Only ever the ONE item the marker was typed on, only while it is empty,
 * and never the one the caret ended up in.
 *
 * @param item The list item the rule fired on, if any.
 * @param input The box.
 */
function dropHusk(item: Element | null, input: Element | null): void {
  if (!item || !input || !input.contains(item)) {
    return;
  }

  const caret = caretNode();

  if (item === caret || item.contains(caret)) {
    return;
  }

  // childNodes behaves like an array for length and indexing.
  const filled = Array.prototype.slice.call(item.childNodes as unknown as Node[]).some(function (child: Node) {
    return !isBlank(child);
  });

  if (filled) {
    return;
  }

  // dropHusk() only ever runs on a li, which always sits inside its list.
  const list = item.parentNode!;

  list.removeChild(item);

  // A list whose only item that was, is a bullet nobody can see either.
  if (!list.querySelector('li') && list.parentNode) {
    list.parentNode.removeChild(list);
  }
}

/**
 * Where the caret is now.
 */
function caretNode(): Node | null {
  const selection = window.getSelection()!;

  return selection && selection.rangeCount ? selection.getRangeAt(0).startContainer : null;
}

/**
 * Give an emptied block something to hold the caret, and stand in it.
 *
 * ⚠️ AN EMPTY BLOCK IS NOT A PLACE A CARET CAN BE. Taking the `- ` marker
 * back out leaves one, and `insertUnorderedList` run from there does not
 * act on that block at all — Chrome walks back to the PREVIOUS line and
 * turns that into the bullet instead, moving somebody else's words into the
 * list. A `<br>` is the whole difference.
 *
 * @param block The block the caret is in, if any.
 */
function standIn(block: Element | null): void {
  if (!block || block.querySelector('*') || String(block.textContent || '').replace(/[\s\u200B]/g, '') !== '') {
    return;
  }

  // The husk of the marker's own text node, which is not a caret host
  // either and would sit inside the item as an empty string.
  while (block.firstChild) {
    block.removeChild(block.firstChild);
  }

  block.appendChild(document.createElement('br'));

  const caret = document.createRange();

  caret.setStart(block, 0);
  caret.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(caret);
}

/**
 * Give every loose line at the root a block of its own, bar the caret's.
 *
 * ⚠️ THE FIRST LINE OF A BOX IS A BARE TEXT NODE. Nothing wraps it until a
 * second line forces the browser to, and Chrome then reads that run and the
 * empty block after it as ONE paragraph — so `insertUnorderedList` fired on
 * the second line pulled the first line's words into the bullet with it.
 *
 * The caret's own run is left alone: it is the line being turned into an
 * item, and in an empty box it is the only thing there.
 *
 * @param input The box.
 * @param at Where the caret is.
 */
function wrapLooseLines(input: Element | null, at: Node | null): void {
  if (!input) {
    return;
  }

  const runs: Node[][] = [];
  let run: Node[] | null = null;

  // childNodes behaves like an array for length and indexing.
  Array.prototype.forEach.call(input.childNodes as unknown as Node[], function (child: Node) {
    if (isBlock(child)) {
      run = null;

      return;
    }

    if (!run) {
      run = [];
      runs.push(run);
    }

    run.push(child);
  });

  runs.forEach(function (nodes) {
    const holdsCaret = nodes.some(function (node) {
      return node === at || (node.contains && node.contains(at));
    });

    if (holdsCaret || nodes.every(isBlank)) {
      return;
    }

    const wrapper = document.createElement('div');

    input.insertBefore(wrapper, nodes[0]);
    nodes.forEach(function (node) {
      wrapper.appendChild(node);
    });
  });
}

/**
 * @returns Lower-case tag name, or '' for anything but an element.
 */
function tagName(node: Node | null): string {
  return node && node.nodeType === 1 ? String(node.nodeName).toLowerCase() : '';
}

/**
 * The list item the caret is in, stopping at the box.
 */
function itemAround(node: Node | null, input: Element | null): Element | null {
  let current = node;

  while (current && current !== input) {
    if (tagName(current) === 'li') {
      // tagName() answers 'li' only for an element.
      return current as Element;
    }

    current = current.parentNode;
  }

  return null;
}

/**
 * Lift a list the browser nested inside the block it should have replaced.
 *
 * Only when that block holds nothing else — a list written into a paragraph
 * of prose is somebody's own nesting, not the browser's.
 *
 * @param node Where the caret is.
 * @param input The box.
 */
function unnestList(node: Node | null, input: Element | null): void {
  let list: Node | null = null;
  let current = node;

  // The OUTERMOST one under the box: a sub-list belongs where it is.
  while (current && current !== input) {
    if (tagName(current) === 'ul' || tagName(current) === 'ol') {
      list = current;
    }

    current = current.parentNode;
  }

  const selection = window.getSelection()!;
  const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
  const at = range ? range.startContainer : null;
  const offset = range ? range.startOffset : 0;
  let lifted = false;

  while (list && list.parentNode && list.parentNode !== input && onlyChild(list)) {
    const wrapper = list.parentNode;

    // wrapper sits strictly between list and input, so it always has a parent.
    wrapper.parentNode!.replaceChild(list, wrapper);
    lifted = true;
  }

  // ⚠️ `replaceChild` COLLAPSES THE SELECTION TO THE BOX. The nodes that
  // held the caret are all still there — they moved up with the list —
  // but Chrome answers a replaced ancestor by putting the caret at the
  // root, so the very next thing to ask where the caret is gets "nowhere
  // in particular". That is why the checklist button turned a paragraph
  // into a bullet and then had no item to put the box on.
  if (!lifted || !at || !input || !input.contains(at)) {
    return;
  }

  const caret = document.createRange();
  const length = at.nodeType === 3 ? String(at.nodeValue || '').length : at.childNodes.length;

  caret.setStart(at, Math.min(offset, length));
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);
}

/**
 * Whether a node carries nothing a reader would see.
 *
 * ⚠️ WRAPPING NOTHING IS NOT FREE. The marker's own text node is left
 * behind, emptied, wherever it was — at the root, that is a loose run of
 * one blank node, and giving it a `<div>` of its own put a block between
 * the list and the caret that changed what the browser did next: converting
 * a bullet to a number left the empty husk of the bullet behind instead of
 * moving the item.
 */
function isBlank(node: Node): boolean {
  if (tagName(node) === 'br') {
    return true;
  }

  return node.nodeType === 3 && String(node.nodeValue || '').replace(/[\s\u200B]/g, '') === '';
}

/**
 * Whether a node is all its parent holds, bar the browser's own filler.
 */
function onlyChild(node: Node): boolean {
  // onlyChild() is only ever called from a while condition that just
  // checked list.parentNode truthy, so the parent is always there.
  // childNodes behaves like an array for length and indexing.
  const siblings = Array.prototype.slice.call(node.parentNode!.childNodes as unknown as Node[]);

  return siblings.every(function (sibling: Node) {
    return sibling === node || isBlank(sibling);
  });
}

/**
 * The block the caret is inside, stopping at the box itself.
 *
 * @param node Where the caret is.
 * @param input The box.
 * @returns null when the caret is in no block at all.
 */
function blockAround(node: Node | null, input: Element | null): Element | null {
  let current = node;

  while (current && current !== input) {
    if (isBlock(current)) {
      // isBlock() only answers true for an element.
      return current as Element;
    }

    current = current.parentNode;
  }

  return null;
}

/**
 * Open an empty block at the caret, and stand in it.
 *
 * What execCommand would have done if there had been anything to do it to.
 *
 * @param value The rule's tag, as `<h2>`.
 * @param range Where the marker used to be.
 */
function openBlock(value: string, range: Range): void {
  const name = String(value || '').replace(/[<>]/g, '');

  if (!/^[a-z][a-z0-9]*$/i.test(name)) {
    return;
  }

  const element = document.createElement(name);

  // A block with nothing in it has no height and no place to put a
  // caret; the browser drops the <br> again as soon as text arrives.
  element.appendChild(document.createElement('br'));
  range.insertNode(element);

  const caret = document.createRange();
  caret.setStart(element, 0);
  caret.collapse(true);

  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(caret);
}
/**
 * Look at what was just typed and turn Markdown into formatting.
 *
 * @param input
 */
function runRules(input: Element): boolean {
  const selection = window.getSelection()!;

  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) {
    return false;
  }

  const node = selection.anchorNode;

  if (!node || node.nodeType !== 3 || boxOf(node) !== input) {
    return false;
  }

  const offset = selection.anchorOffset;
  const before = String(node.nodeValue || '').slice(0, offset);

  // ⚠️ A block marker only counts at the START of a line, and never in a
  // table cell — where a block cannot be stored. Checked against the node
  // rather than the string alone, so "see - this" is prose.
  if (!node.previousSibling && !ancestor(node, input, 'td') && !ancestor(node, input, 'th')) {
    const block = blockRule(before);

    // ⚠️ NOT A HEADING INSIDE A BULLET. `formatBlock` fired from a list
    // item renames the whole `<ul>` — `<h1><ul><li>…</li></ul></h1>`,
    // measured in Chrome — and the serialiser reads that back as a
    // heading with the list gone, so the marker would DELETE the list
    // it was typed in. Left as the characters that were typed, which is
    // what they look like on screen anyway.
    if (block && block.command === 'formatBlock' && itemAround(node, input)) {
      return false;
    }

    if (block) {
      // nodeType === 3, checked above: this is a Text node.
      applyBlock(node as Text, offset, block);

      return true;
    }
  }

  const inline = inlineRule(before);

  if (inline) {
    // nodeType === 3, checked above: this is a Text node.
    applyInline(node as Text, offset, inline);

    return true;
  }

  return false;
}

/**
 * Run the typing rules AFTER the keystroke that triggered them.
 *
 * ⚠️ execCommand IS REFUSED INSIDE AN `input` HANDLER, every command of it,
 * and it fails by returning false rather than by throwing. Measured in
 * Chrome: insertHTML, formatBlock, insertUnorderedList and even `delete`
 * all no-op there. So a rule that ran from the handler either did nothing
 * — `- ` never made a list — or, worse, left the SELECTION it had set
 * spanning the marked-up text, which the next keystroke then replaced:
 * typing `**bold** ` deleted the word. A timeout of zero puts the edit
 * outside the event, where the commands work and the undo stack still
 * takes them.
 *
 * ⚠️ AND THE RULE IS RE-DERIVED WHEN IT FIRES, not captured now. Whatever
 * else has been typed in between is accounted for, because runRules() reads
 * the live caret — so a rule that no longer applies simply does not.
 *
 * @param input
 */
function scheduleRules(input: Element): void {
  if (input.getAttribute('data-rich-rules') === '1') {
    return;
  }

  input.setAttribute('data-rich-rules', '1');

  window.setTimeout(function () {
    input.removeAttribute('data-rich-rules');

    if (runRules(input)) {
      // The field only learns about the formatting once it exists.
      mirror(input, false);
    }
  }, 0);
}

/**
 * Text as HTML text, for building a string to insert.
 *
 * @param text
 */
function escaped(text: string): string {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Put HTML where the selection is, through the browser's own command.
 *
 * ⚠️ THIS IS WHAT MAKES ⌘Z WORK, and it is the reason nothing here builds
 * nodes with `Range.insertNode` any more. A DOM edit made by hand is
 * invisible to the browser's undo stack: turning three words into `code`
 * could not be undone, and pressing undo afterwards took back whatever had
 * been TYPED before it instead — one edit further than the reader asked
 * for. `execCommand` is deprecated and used deliberately for exactly this.
 *
 * ⚠️ EVERY STRING PASSED HERE IS BUILT BY THIS FILE, out of escaped() text,
 * `safeHref()` addresses or markup already inside the box — which is itself
 * only ever TaskMarkdown's output or ours. Nothing from the network reaches
 * it unrendered.
 *
 * @param html
 */
function insertHtml(html: string): boolean {
  // ⚠️ TAGS, NOT STYLES, HERE TOO. `insertHTML` run with styleWithCSS on
  // rewrites what it inserts into spans carrying the computed style —
  // and a span with a style attribute is what TaskMarkdown strips, so the
  // formatting would survive until the next save and then be gone.
  document.execCommand('styleWithCSS', false, false as unknown as string);

  return document.execCommand('insertHTML', false, html);
}

/**
 * The markup inside the current selection.
 */
function selectedHtml(): string {
  const selection = window.getSelection()!;

  if (!selection || selection.rangeCount === 0) {
    return '';
  }

  const holder = document.createElement('div');
  holder.appendChild(selection.getRangeAt(0).cloneContents());

  return holder.innerHTML;
}

/**
 * Select a whole element, so the next insertion replaces it.
 *
 * @param element
 */
function selectNode(element: Element): boolean {
  if (!element || !element.parentNode) {
    return false;
  }

  const range = document.createRange();
  range.selectNode(element);

  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);

  return true;
}

/**
 * Take an element out and leave its contents, undoably.
 *
 * @param element
 */
function unwrapUndoably(element: Element): void {
  const inside = element.innerHTML;

  if (!selectNode(element)) {
    return;
  }

  // ⚠️ DELETED FIRST, AND THAT IS THE WHOLE FIX. `insertHTML` PRESERVES
  // the formatting of what it replaces: a selection spanning a `<mark>`
  // came back wrapped in the same mark, so turning a highlight off did
  // nothing at all. Measured in Chrome — the command reported success
  // both times. Deleting the element puts the caret outside it, and what
  // goes back in is unformatted.
  document.execCommand('delete', false, null as unknown as string);

  // Nothing to put back for an element that held nothing; the delete has
  // already taken it away.
  if (inside !== '') {
    insertHtml(inside);
  }
}

/**
 * Put the caret inside the element the last insertion left behind.
 *
 * ⚠️ `execCommand('insertHTML')` leaves the caret AFTER what it inserted,
 * which is right for a finished phrase and wrong for an empty `code` box
 * somebody is about to type into. The marker attribute is how the element
 * is found again; it is removed before anything can serialise it.
 *
 * @param input
 */
function caretInsideMarked(input: Element): void {
  const made = takeMarked(input);

  if (!made) {
    return;
  }

  const range = document.createRange();
  range.setStart(made.firstChild || made, made.firstChild ? 1 : 0);
  range.collapse(true);

  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * The element the last insertion marked, with the marker taken off.
 *
 * ⚠️ IT CLEARS EVERY ONE IT FINDS, not only the one it returns. Both callers
 * used to strip the attribute themselves and only on the branch where they
 * found what they wanted — so a marker Chrome's insertHTML had moved or
 * left behind stayed in the document, and the NEXT insertion's lookup found
 * that stale one and put the caret inside an element somewhere else in the
 * prose.
 *
 * @param input
 * @returns The first marked element, or null.
 */
function takeMarked(input: Element): Element | null {
  const found = Array.prototype.slice.call(input.querySelectorAll('[data-rich-new]'));

  found.forEach(function (element) {
    element.removeAttribute('data-rich-new');
  });

  return found.length ? found[0] : null;
}

/**
 * The nearest ancestor with this tag name, stopping at the box.
 *
 * @param node
 * @param input
 * @param name
 */
function ancestor(node: Node | null, input: Element | null, name: string): Element | null {
  let current = node && node.nodeType === 3 ? node.parentNode : node;

  while (current && current !== input) {
    if (tagName(current) === name) {
      // tagName() only answers a non-empty name for an Element.
      return current as Element;
    }

    current = current.parentNode;
  }

  return null;
}

/**
 * Take an element out of the document and leave its contents behind,
 * WITHOUT touching the undo stack.
 *
 * ⚠️ FOR THE LINK PANEL'S MARKER AND NOTHING ELSE. A marker is not an edit
 * the reader made, so it must not be an edit they can undo — but that is
 * also exactly the hole this product spent its JS changes closing everywhere
 * else. Anything the reader can SEE is unwrapped with
 * {@see unwrapUndoably}; reaching for this one on visible prose silently
 * reopens the hole.
 *
 * @param element
 */
function unwrapQuietly(element: Element): void {
  const parent = element.parentNode;

  if (!parent) {
    return;
  }

  while (element.firstChild) {
    parent.insertBefore(element.firstChild, element);
  }

  parent.removeChild(element);
}

/**
 * Wrap the selection in an element, or start one to type into.
 *
 * ⚠️ THROUGH `insertHTML`, so ⌘Z takes it back. Built by hand with
 * `Range.insertNode` it was invisible to the undo stack — see insertHtml().
 *
 * ⚠️ NOT `Range.surroundContents` either, which throws the moment the
 * selection crosses a tag boundary — "half of a **bold** word" is exactly
 * the shape somebody highlights.
 *
 * @param input
 * @param name The tag to wrap in.
 * @param raw Fill from text only, for `code`, where markup inside
 *        would be markup the serialiser has to escape rather than keep.
 */
function wrapSelection(input: Element, name: string, raw: boolean): void {
  const selection = window.getSelection()!;

  if (!selection || selection.rangeCount === 0) {
    return;
  }

  if (selection.isCollapsed) {
    // ⚠️ A ZERO-WIDTH SPACE, for the same reason caretAfter() uses one:
    // a caret cannot sit in an empty element, so without it the next
    // character lands outside and the button did nothing.
    insertHtml('<' + name + ' data-rich-new>&#8203;</' + name + '>');
    caretInsideMarked(input);

    return;
  }

  const inside = raw ? escaped(selection.toString()) : selectedHtml();

  insertHtml('<' + name + '>' + inside + '</' + name + '>');
}

/**
 * Put a highlight on the selection, or take the one it sits in off.
 *
 * ⚠️ THE ONE FORMAT WITH NO BROWSER COMMAND. `hiliteColor` paints a
 * `span[style]`, and a span with a style attribute is exactly what
 * TaskMarkdown strips — so the highlight would survive until the next save
 * and then be gone. Built by hand into a `mark`, which the serialiser
 * writes as `==this==` and the server reads back.
 *
 * @param input
 */
function toggleHighlight(input: Element): void {
  const existing = ancestor(caretNode(), input, 'mark');

  if (existing) {
    unwrapUndoably(existing);

    return;
  }

  wrapSelection(input, 'mark', false);
}

/**
 * Put a table where the caret is: a header row and two rows under it.
 *
 * ⚠️ THE HEADER ROW IS NOT OPTIONAL. GitHub Flavored Markdown has no way to
 * write a table without one, so a table built without `th` cells serialises
 * to something the renderer refuses to read back as a table at all.
 *
 * ⚠️ AND A PARAGRAPH AFTER IT. A table as the last node in the box leaves
 * no line to carry on writing on, and no way to make one.
 *
 * @param input
 */
function insertTable(input: Element): void {
  let head = '';
  let body = '';
  let c;

  for (c = 0; c < 3; c += 1) {
    head += c === 0 ? '<th data-rich-new><br></th>' : '<th><br></th>';
    body += '<td><br></td>';
  }

  insertHtml(
    '<table><thead><tr>' + head + '</tr></thead>'
    + '<tbody><tr>' + body + '</tr><tr>' + body + '</tr></tbody></table>'
    + '<p><br></p>'
  );

  const first = takeMarked(input);

  if (first) {
    const caret = document.createRange();
    caret.setStart(first, 0);
    caret.collapse(true);

    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(caret);
  }
}

/**
 * Put a checkbox on the line the caret is on, or take the one there off.
 *
 * ⚠️ THE BUTTON IS A TOGGLE, unlike the `[ ] ` typing rule — a rule fires
 * on characters that were just typed and there is nothing to undo; a button
 * pressed twice has to mean what pressing it twice means everywhere else in
 * the bar.
 *
 * ⚠️ THE CARET ENDS UP AT THE HEAD OF THE ITEM, because that is where
 * `insertHTML` has to run from — see putCheck(). It is left there: the
 * alternative is remembering an offset into nodes the command rebuilds.
 *
 * @param input The box.
 */
function toggleCheck(input: Element): void {
  let items = itemsInSelection(input);

  if (!items.length) {
    // Not a list at all yet: the line becomes one, and that one item is
    // what the box goes on.
    const made = itemForCheck(input);

    items = made ? [made] : [];
  }

  if (!items.length) {
    return;
  }

  // ⚠️ THE WHOLE SELECTION MOVES THE SAME WAY, and which way is decided
  // ONCE. A run where some lines carry a box and some do not is a run
  // somebody is still turning into a checklist, so the press FINISHES it;
  // only a run where every line already has one can mean "take them off".
  // Deciding per item instead would swap each line for its opposite,
  // which is not a thing any button in the bar does.
  const adding = items.some(function (item) {
    return !checkOf(item);
  });

  items.forEach(function (item) {
    const existing = checkOf(item);

    if (adding) {
      if (!existing) {
        putCheck(input, item, false);
      }

      return;
    }

    if (existing) {
      // Holds nothing, so this is the delete alone — which is the
      // point: done by hand it would be invisible to the undo stack.
      unwrapUndoably(existing);
    }
  });
}

/**
 * Every list item the selection touches.
 *
 * ⚠️ THE ANCHOR'S ITEM IS NOT THE SELECTION. A reader who drags across a
 * checklist and presses the button means the list, and acting on the anchor
 * alone left every other line exactly as it was — which reads as the button
 * doing nothing rather than as it doing one ninth of the job.
 *
 * ⚠️ AND EACH ITEM IS STILL EDITED THROUGH `insertHTML`, one collapsed
 * caret at a time, so ⌘Z takes them back. Measured: an insert at one item's
 * head leaves the sibling items — and the references held to them here —
 * untouched.
 *
 * @param input The box.
 */
function itemsInSelection(input: Element | null): Element[] {
  const selection = window.getSelection()!;

  if (!input || !selection || selection.rangeCount === 0) {
    return [];
  }

  const range = selection.getRangeAt(0);
  const here = itemAround(range.startContainer, input);

  if (selection.isCollapsed) {
    return here ? [here] : [];
  }

  const found = Array.prototype.slice.call(input.querySelectorAll('li')).filter(function (item) {
    return range.intersectsNode(item);
  });

  return found.length ? found : (here ? [here] : []);
}

/**
 * Take the boxes off the items a list command is about to act on.
 *
 * ⚠️ A LIST COMMAND CANNOT SEE PAST A CHECKBOX. `insertUnorderedList` and
 * `insertOrderedList` fired over items holding a `contenteditable="false"`
 * input act on the FIRST one and leave the rest untouched — measured in
 * Chrome, and with the inputs removed by hand the very same call gets it
 * right. So a checklist could not be turned back into prose, and turning
 * one into a numbered list emptied every item after the first.
 *
 * ⚠️ BY HAND, BOTH WAYS. unwrapUndoably() would collapse the selection the
 * command is about to act on, so this pair is the one checkbox edit the
 * undo stack does not see: ⌘Z takes back the list change and the boxes do
 * not travel with it. The alternative was a button that broke the list it
 * was pressed on.
 *
 * @param input The box.
 * @returns What each item carried, in item order —
 *          null for an item that had no box.
 */
function takeChecks(input: Element | null): Array<boolean | null> {
  return itemsInSelection(input).map(function (item) {
    const check = checkOf(item);

    if (!check) {
      return null;
    }

    // checkOf() returns the item's checkbox <input>.
    const was = (check as HTMLInputElement).checked === true || check.getAttribute('checked') !== null;

    // ⚠️ The selection is left to look after itself. A DOM Range is
    // live: removing a child shifts the offsets that point past it.
    // The checkbox is always inside a list item, so it always has a parent.
    check.parentNode!.removeChild(check);

    return was;
  });
}

/**
 * Put back the boxes {@see takeChecks} took, on whatever the command left.
 *
 * ⚠️ POSITIONAL, and deliberately forgiving. After the command the items
 * are not the elements they were — a kind change rebuilds them — so the
 * only thing left to match on is the order they are in. An item the command
 * lifted out of the list altogether simply is not there to give one back
 * to, which is what makes "turn this checklist into prose" take the boxes
 * away rather than strand them.
 *
 * @param input The box.
 * @param carried
 */
function giveChecks(input: Element | null, carried: Array<boolean | null> | null): void {
  if (!carried || !carried.length) {
    return;
  }

  itemsInSelection(input).slice(0, carried.length).forEach(function (item, at) {
    if (carried[at] === null || checkOf(item)) {
      return;
    }

    const check = document.createElement('input');

    check.setAttribute('type', 'checkbox');
    // A caret has no business inside the control, and the browser will
    // put one there on a click without this.
    check.setAttribute('contenteditable', 'false');

    if (carried[at]) {
      check.setAttribute('checked', '');
      check.checked = true;
    }

    item.insertBefore(check, item.firstChild);
  });
}

/**
 * Take out any checkbox that is no longer part of a list item.
 *
 * ⚠️ TURNING A CHECKLIST BACK INTO PROSE LEAVES THEM BEHIND.
 * `insertUnorderedList` pressed on a line that already is one turns the
 * list OFF, and Chrome lifts the item's CONTENTS into the prose — the input
 * among them. The serialiser writes nothing for a checkbox outside a list,
 * so the reader was left looking at a control that would be gone the next
 * time the description was rendered. That is the whole shape of "the list
 * will not come off".
 *
 * @param input The box.
 */
function pruneChecks(input: Element | null): void {
  if (!input) {
    return;
  }

  Array.prototype.forEach.call(input.querySelectorAll('input[type="checkbox"]'), function (check) {
    const holder = check.parentNode;

    // ⚠️ A LOOSE ITEM'S BOX SITS IN ITS FIRST `p`, and is as much the item's
    // as one directly in the `li`: only a box checkOf() does not name is stray.
    if (tagName(holder) !== 'li' && !(tagName(holder) === 'p' && tagName(holder.parentNode) === 'li' && checkOf(holder.parentNode) === check)) {
      holder.removeChild(check);
    }
  });
}

/**
 * Whether a list item holds nothing but its own checkbox.
 *
 * @param item li
 */
function emptyItem(item: Element | null): boolean {
  if (!item) {
    return false;
  }

  const check = checkOf(item);

  return Array.prototype.slice.call(item.childNodes).every(function (child) {
    return child === check || isBlank(child);
  });
}
/**
 * Run one toolbar action against the current selection.
 *
 * @param input
 * @param action
 */
function run(input: Element, action: string): void {
  (input as HTMLElement).focus();

  // ⚠️ A TABLE CELL HOLDS INLINE TEXT AND NOTHING ELSE. GitHub Flavored
  // Markdown has no way to write a heading, a quote, a code block or a
  // second table inside a cell, and `TasksRichText.table()` serialises
  // each cell with `inline()` for exactly that reason — so a block
  // applied here would be thrown away by the next save.
  //
  // ⚠️ AND execCommand MAKES A MESS OF TRYING. `formatBlock` fired in a
  // cell produced `<tr><blockquote><th></th></blockquote>` — a blockquote
  // between a row and its cell — which is not a shape any serialiser
  // should have to have an opinion about. Measured in Chrome, not
  // assumed.
  if (BLOCK_ACTIONS[action] && (ancestor(caretNode(), input, 'td') || ancestor(caretNode(), input, 'th'))) {
    return;
  }

  // ⚠️ THE BUTTONS ASK THE MOVE STACK FIRST, for the same reason ⌘Z does:
  // a block move is not on the browser's stack, so an Undo that went
  // straight to `execCommand` skipped over the most recent edit and took
  // back the one before it. {@see moveLog}.
  if (action === 'undo' && undoMove(input)) {
    mirror(input, true);

    return;
  }

  if (action === 'redo' && redoMove(input)) {
    mirror(input, true);

    return;
  }

  if (action === 'code') {
    wrapSelection(input, 'code', true);

    return;
  }

  if (action === 'highlight') {
    toggleHighlight(input);

    return;
  }

  if (action === 'table') {
    insertTable(input);

    return;
  }

  if (action === 'hr') {
    document.execCommand('insertHorizontalRule', false, null as unknown as string);

    return;
  }

  if (action === 'checklist') {
    toggleCheck(input);

    return;
  }

  if (action === 'link') {
    // The runtime guarantee is the markup: `[data-rich-input]` is drawn
    // INSIDE `[data-rich]`, so an input always has a wrapper to find.
    openLink(input.closest('[data-rich]') as Element, input);

    return;
  }

  const blocks: Record<string, string> = {
    h1: '<h1>', h2: '<h2>', h3: '<h3>',
    quote: '<blockquote>', pre: '<pre>', p: '<p>'
  };

  // ⚠️ NOT A HEADING INSIDE A BULLET, for the reason runRules() gives at
  // the typing rule: `formatBlock` fired from a list item renames the
  // whole `<ul>` — `<h1><ul><li>…</li></ul></h1>`, measured in Chrome —
  // and the serialiser reads that back as a heading with the list GONE.
  // The button would delete the list it was pressed in.
  if (blocks[action] && itemAround(caretNode(), input)) {
    return;
  }

  if (blocks[action]) {
    // ⚠️ THE SAME EMPTY-BLOCK TRAP formatRule() DOCUMENTS. A press on
    // H1 with the caret on a blank line renamed the line ABOVE it, for
    // the same reason and with the same one-`<br>` cure — the typing
    // rule is only the commonest way to be standing there.
    standIn(blockAround(caretNode(), input));
    document.execCommand('formatBlock', false, blocks[action]);

    return;
  }

  // ⚠️ THE BOXES COME OFF FIRST AND GO BACK ON AFTER. See takeChecks():
  // the command acts on one item and abandons the rest while they are in
  // the way.
  const carried = (action === 'insertUnorderedList' || action === 'insertOrderedList')
    ? takeChecks(input)
    : null;

  // ⚠️ TAGS, NOT STYLES. With `styleWithCSS` on — and some browsers turn
  // it on themselves — `bold` produces `<span style="font-weight:bold">`,
  // and a span carrying a style attribute is precisely what TaskMarkdown
  // strips. The formatting would survive until the next save and then be
  // gone. Set on every run because it is a document-wide flag anything
  // else on the page could have flipped.
  document.execCommand('styleWithCSS', false, false as unknown as string);
  document.execCommand(action, false, null as unknown as string);

  // The button reaches the same browser command the `- ` rule does, and
  // nests the new list inside an empty line the same way.
  if (action === 'insertUnorderedList' || action === 'insertOrderedList') {
    unnestList(caretNode(), input);
    giveChecks(input, carried);
    // The same press turns a list OFF, and takes the items' contents
    // out with it — a box the typing rule left behind among them.
    pruneChecks(input);
  }
}

/** The toolbar and native app menu share one action and one mirror. */
export function format(input: Element, action: string): void {
  run(input, action);
  mirror(input, false);
}

/**
 * How many addresses have been pasted into a box on this page.
 *
 * ⚠️ A COUNTER, NOT A CLOCK PLUS A RANDOM TAIL. The marker only has to name
 * ONE pending anchor for as long as one request is in flight; a
 * `Date.now()` prefix invites two pastes inside the same millisecond to
 * share a name, and then the first answer renames the second one's link.
 */
let pendingLinks = 0;

/**
 * Put a pasted address in as a link, and give it the page's name when the
 * server has been able to find one.
 *
 * ⚠️ THE ADDRESS GOES IN FIRST AND STAYS IF NOTHING COMES BACK. The paste
 * is finished before the request is made: what the reader sees is the link
 * they pasted, and the only thing the answer can do is improve its words.
 * A resolver that held the paste would make every paste as slow as the
 * slowest site anybody links to, and a resolver that inserted nothing until
 * it answered would lose the paste entirely when it did not.
 *
 * ⚠️ THE COMMIT IS ON THE LATE SWAP, not on the insert. Every other paste
 * path here mirrors without committing, because the reader is still typing
 * — but this one changes the text a whole second after they stopped, and a
 * field whose value changed without a `change` is a title that is on screen
 * and not in the database.
 *
 * @param input
 * @param url As returned by TasksLinkTitle.soleUrl — null if the paste was not one address.
 * @returns Whether the paste was handled here.
 */
function insertPastedLink(input: Element, url: string | null): boolean {
  if (!url) {
    return false;
  }


  const href = safeHref(url);

  if (href === '') {
    return false;
  }

  const token = 'link-' + String(++pendingLinks);

  // The zero-width space is what insertTaskLink uses and for the same
  // reason: without it the caret stays INSIDE the anchor and everything
  // typed next becomes part of the link.
  if (!insertHtml(
    '<a href="' + escaped(href) + '" data-link-pending="' + token + '">'
    + escaped(url) + '</a>&#8203;'
  )) {
    return false;
  }

  mirror(input, false);

  window.TasksLinkTitle!.resolve(url).then(function (found: { title: string } | null) {
    const anchor = input.querySelector('[data-link-pending="' + token + '"]');

    if (!anchor) {
      // The reader deleted it, or undid the paste, while we asked.
      return;
    }

    anchor.removeAttribute('data-link-pending');

    if (!found) {
      return;
    }

    anchor.textContent = found.title;
    mirror(input, true);
  });

  return true;
}

/**
 * Insert text somebody pasted, as the server would render it.
 *
 * ⚠️ THE ONE RENDERER, AGAIN. Pasted Markdown becomes formatting by asking
 * TaskMarkdown, not by parsing it here — and pasted HTML never arrives at
 * all, because only `text/plain` is read. A paste that cannot reach the
 * server lands as plain text, which loses formatting and nothing else.
 *
 * @param input
 * @param text
 */
interface MarkdownPreviewResult {
  success: boolean;
  html?: string;
}

/**
 * A native host's own Markdown renderer — `packages/core/prose/html.ts`'s
 * `toHtml()`, closed over that host's mention/wiki context — set through
 * {@link renderPastesWith}. `null` (until step 9 of
 * `2026-10-04-markdown-one-renderer.md` deletes the fetch) leaves `insertPasted()`'s existing fetch alone.
 */
let pasteRenderer: ((markdown: string) => string | Promise<string>) | null = null;

/**
 * Give `insertPasted()` a synchronous renderer to call instead of
 * `fetch('/markdown/preview')` — set once per app by a native host, never by
 * the web. A MODULE EXPORT, not a `window` name: the roster test pins
 * `window.TasksRichEditor` as a narrow shared API and this is not one of them,
 * and `tests/js/tasks-notes.test.mjs` needs no new `import` to supply it.
 *
 * ⚠️ `web/rich/host.ts` NEVER CALLS THIS, AND THAT IS BY DESIGN, NOT A GAP.
 * Unlike `pickFilesWith` it is stateless and has no per-mount lifetime, so
 * D1's own "native hosts pass it" is the right place: a native host imports
 * this module itself — the same module instance, the same chunk `host.ts`
 * lazy-loads — and calls it once at startup.
 *
 * @param fn The renderer — sync, or async where it must first learn a name
 *           (the web); a rejection pastes the plain text. `null` goes back to the fetch.
 */
export function renderPastesWith(fn: ((markdown: string) => string | Promise<string>) | null): void {
  pasteRenderer = fn;
}

function insertPasted(input: Element, text: string, markdown = false): void {
  const plain = String(text == null ? '' : text);

  if (plain === '') {
    return;
  }

  // ⚠️ BEFORE THE MARKDOWN ROUND TRIP. An address is full of the
  // characters that make this think a paste might be Markdown, and asking
  // the renderer about one would come back with an autolink whose text is
  // the address — which is exactly what this replaces.
  if (window.TasksLinkTitle && insertPastedLink(input, window.TasksLinkTitle.soleUrl(plain))) {
    return;
  }

  if (!markdown && plain.indexOf('\n') === -1 && !/[*_`[#>-]/.test(plain)) {
    // Nothing that could be Markdown: no round trip for a pasted word.
    document.execCommand('insertText', false, plain);
    mirror(input, false);

    return;
  }

  if (pasteRenderer !== null) {
    // ⚠️ SYNCHRONOUS, AND STILL GUARDED. `toHtml()` is a pure walk over
    // `parse()`'s tree and does not reject, but a native host's own context
    // function (`mention`/`wiki`) is arbitrary code this module does not
    // own — the same "leave the page working" reasoning `.catch()` below
    // keeps for a blocked or failing fetch.
    const asText = (): void => {
      (input as HTMLElement).focus();
      document.execCommand('insertText', false, plain);
      mirror(input, false);
    };
    const asHtml = (html: string): void => {
      (input as HTMLElement).focus();
      document.execCommand('insertHTML', false, pastable(html));
      freeChecks(input);
      mirror(input, false);
    };

    try {
      const drawn = pasteRenderer(plain);

      if (typeof drawn === 'string') {
        asHtml(drawn);
      } else {
        // ⚠️ A PROMISE IS INSERTED WHEN IT ARRIVES, exactly as the fetch below
        // does — and the same guard: any failure leaves the characters.
        drawn.then(asHtml).catch(asText);
      }
    } catch {
      asText();
    }

    return;
  }

  fetch('/markdown/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ body: plain })
  }).then(function (response) {
    return response.json();
  }).then(function (parsed: MarkdownPreviewResult | null) {
    if (!parsed || !parsed.success) {
      throw new Error('refused');
    }

    (input as HTMLElement).focus();
    // insertHTML with TaskMarkdown's output, which is the same string
    // the drawer already renders for a saved description.
    document.execCommand('insertHTML', false, pastable(parsed.html || ''));
    freeChecks(input);
    mirror(input, false);
  }).catch(function () {
    (input as HTMLElement).focus();
    document.execCommand('insertText', false, plain);
    mirror(input, false);
  });
}

// ------------------------------------------------------------- mentions

/**
 * Everybody a mention in this space could reach.
 *
 * ⚠️ HANDED IN, never fetched here. The drawer already asks
 * `/{space}/assignable` for the assignee picker — the same list, and
 * the same rule: admins who can see the space. A second request would be a
 * second answer to fall out of step with it.
 */
let people: Person[] = [];

/**
 * The people a half-typed handle could mean.
 *
 * @param query
 */
export function matches(query: string): Person[] {
  const needle = String(query || '').toLowerCase();

  return people.filter(function (person) {
    if (needle === '') {
      return true;
    }

    return String(person.username || '').toLowerCase().indexOf(needle) === 0
      || String(person.name || '').toLowerCase().indexOf(needle) !== -1;
  }).slice(0, 6);
}

// ---------------------------------------------------------------- tasks

/**
 * Put the list away.
 *
 * ⚠️ ONE FUNCTION FOR BOTH PICKERS. The people list and the task list are
 * the same element with different options in it — so there is one thing to
 * remove, and no state that can leave two menus on screen at once.
 *
 * @param box
 */
export function closeMentions(box: Element): void {
  const menu = box.querySelector('[data-mention-menu]');

  if (menu) {
    menu.remove();
  }

  // ⚠️ UNCONDITIONAL, NOT INSIDE THE `if`. `openMentions()` calls this
  // first thing to clear the previous answer, so a picker that is being
  // REPLACED passes through here with nothing to remove — and the band
  // must stay lifted across that gap rather than flickering down and up
  // between two keystrokes of the same handle.
  syncExpanded(box);
}

interface CaretRect {
  top: number;
  bottom: number;
  left: number;
  height?: number;
}

/**
 * Put an open menu next to the caret rather than above the box.
 *
 * ⚠️ THE CSS PINS IT ABOVE THE BOX, and that is right for a five-row
 * comment field at the foot of the drawer — it is wrong for a sixteen-row
 * note, where the box is most of the panel and "above it" is on top of the
 * title. So the sheet's rule stays as the FALLBACK and this moves the menu
 * to where the reader is actually typing.
 *
 * ⚠️ AND IT FAILS SOFT. A stubbed DOM (the Node tests), a selection that
 * cannot be measured, a caret in an empty line — any of them leave the
 * menu exactly where the sheet put it, which is a menu in the wrong place
 * rather than no menu at all.
 *
 * @param box The `[data-rich]` wrapper, which is the positioned one.
 * @param menu
 * @param [at] Place it under THIS rectangle, and at its left
 *                              edge, rather than under the caret.
 */
function placeMenu(box: Element, menu: HTMLElement, at?: DOMRect | CaretRect | null): void {
  try {
    if (!box.getBoundingClientRect) {
      return;
    }

    // ⚠️ A NAMED RECTANGLE BEATS THE CARET, and only the link popover
    // passes one. Every other panel here belongs to the caret, which is
    // where the reader is; that one belongs to a particular link, and a
    // popover about a link drawn an inch away from it is a popover
    // about nothing in particular.
    let caret = at || null;

    if (!caret) {
      const selection = window.getSelection()!;

      if (!selection || selection.rangeCount === 0) {
        return;
      }

      const range = selection.getRangeAt(0);
      const rects = range.getClientRects();
      caret = rects && rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    }

    // ⚠️ AN EMPTY BOX HAS NO CARET TO MEASURE. A collapsed range in an
    // element with no text returns no client rects and a zeroed
    // bounding box, and this used to give up — leaving the sheet's
    // `bottom: 100%` fallback, which drew the whole menu ABOVE the box
    // and over the panel's other sections. An empty description is
    // exactly where somebody reaches for `/`, so it was the first thing
    // a new reader saw. The input's own first line stands in.
    if (!caret || (!caret.height && !caret.top)) {
      const field = box.querySelector('[data-rich-input]');

      if (!field || !field.getBoundingClientRect) {
        return;
      }

      const fieldAt = field.getBoundingClientRect();

      caret = {
        top: fieldAt.top,
        bottom: fieldAt.top + 20,
        left: fieldAt.left
      };
    }

    const boxAt = box.getBoundingClientRect();
    const height = menu.offsetHeight || 0;
    const below = caret.bottom - boxAt.top + 4;
    const above = caret.top - boxAt.top - height - 4;
    let top = below;

    // Below the caret, unless the window has no room for it there — in
    // which case above, which is where the sheet would have put it.
    if (caret.bottom + height + 8 > (window.innerHeight || 0) && window.innerHeight) {
      top = above;
    }

    // ⚠️ AND THE BAR IS NOT SOMETHING TO STAND ON. A comment box is
    // three rows tall, so a link on its first line put the popover
    // straight over the toolbar under it — the buttons were still
    // there, still live, and covered by a panel nobody had asked to
    // draw there. The bar is measured rather than assumed: it is
    // `display: none` until the box is focused, and a bar of no height
    // is a bar in nobody's way.
    //
    // Only where a rectangle was named, which is the link popover. The
    // caret's own menus are opened FROM that bar and have always come
    // out over the prose above it.
    if (at) {
      const bar = box.querySelector('.tasks-rich-bar');
      const barAt = bar && bar.getBoundingClientRect ? bar.getBoundingClientRect() : null;

      if (barAt && barAt.height && caret.bottom + height + 8 > barAt.top) {
        top = above;
      }
    }

    // ⚠️ THE POPOVER MAY LEAVE THE BOX AT THE TOP, and the caret's
    // menus may not. Flipping a panel above a link on the first line
    // means above the box — which is exactly where the sheet's own
    // `bottom: 100%` puts the `/` menu — whereas clamping it to 0 would
    // put it back over the very link it is about.
    menu.style.top = (at ? top : Math.max(0, top)) + 'px';
    menu.style.bottom = 'auto';

    // ⚠️ MEASURED, SO IT IS SHOWN FIRST. `offsetWidth` on a `hidden`
    // element is 0, which would pin every popover to the left edge —
    // callers unhide before they place, the same order the panels
    // already use for `offsetHeight` above.
    if (at) {
      const room = Math.max(4, (box.clientWidth || 0) - (menu.offsetWidth || 0) - 4);

      menu.style.left = Math.max(4, Math.min(caret.left - boxAt.left, room)) + 'px';
    }
  } catch (error) {
    // See above: the sheet's placement stands.
  }
}
/**
 * Offer the people a half-typed handle could mean.
 *
 * @param box The `[data-rich]` wrapper.
 * @param query
 * @param length How many characters the handle takes up, `@` and all.
 */
function openMentions(box: Element, query: string, length: number): void {
  closeMentions(box);

  const found = matches(query);

  if (!found.length) {
    return;
  }

  const menu = document.createElement('div');
  menu.className = 'tasks-mention-menu';
  menu.setAttribute('data-mention-menu', String(length));

  found.forEach(function (person, index) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'tasks-mention-option' + (index === 0 ? ' is-active' : '');
    // ⚠️ THE ID IS WHAT `insertMention()` NEEDS NOW — see the mention
    // contract. `data-mention-pick` stays too, and may be '': it is
    // what the other options in this same menu are found by (see
    // markFirst() and the keyboard/click delegation below), and a
    // person `knowPeople()` kept with no `username` must still be a
    // pickable option.
    option.setAttribute('data-mention-id', String(person.id));
    option.setAttribute('data-mention-pick', person.username || '');
    option.setAttribute('data-mention-name', person.name);
    // textContent: these are names out of the admin list.
    option.textContent = mentionLabel(person);
    menu.appendChild(option);
  });

  box.appendChild(menu);
  placeMenu(box, menu);
  syncExpanded(box);
}

/**
 * Replace the half-typed handle with a chip.
 *
 * ⚠️ The chip is only how it LOOKS. TasksRichText.toMarkdown turns it back
 * into `<@id>`, which is what the server matches and what the notifier
 * reads — the stored comment is the text somebody would have typed. See
 * the mention contract, §3.
 *
 * @param input
 * @param id
 * @param name
 * @param length
 */
function insertMention(input: Element, id: string | null, name: string | null, length: number): void {
  const selection = window.getSelection()!;

  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) {
    return;
  }

  // ⚠️ THE SAME SHAPE `TasksRichText.mentionId()` WILL ACCEPT, CHECKED
  // HERE TOO. That function is what decides whether a chip survives into
  // the stored Markdown, and it refuses anything but digits — so a chip
  // built from a bad id here would LOOK like a mention, read like one to
  // whoever typed it, and then serialise as its own plain words with no
  // mention stored at all. Silent, and only visible later as a comment
  // that mentions nobody. Refusing to draw it is the honest failure.
  if (!/^\d{1,18}$/.test(String(id == null ? '' : id))) {
    return;
  }

  const node = selection.anchorNode;

  if (!node || node.nodeType !== 3) {
    return;
  }

  const offset = selection.anchorOffset;
  const range = document.createRange();

  range.setStart(node, Math.max(0, offset - length));
  range.setEnd(node, offset);
  selection.removeAllRanges();
  selection.addRange(range);

  // ⚠️ THROUGH THE BROWSER'S COMMAND, so a mention can be undone — and
  // `escaped()` because a colleague's own name reaches this string.
  // ⚠️ CAST: `id` is proven non-null above — the digit-shape test fails on
  // `String(null)` (`''`), so a null id would already have returned.
  // `name` is proven set by openMentions(), which gives every option a
  // `data-mention-name` from `person.name` before it can be picked.
  insertHtml(
    '<span class="tasks-mention" data-mention-id="' + escaped(id as string)
    + '" contenteditable="false">@' + escaped(name as string) + '</span>&#8203;'
  );

  mirror(input, false);
}

// ----------------------------------------------------------- the / menu

/**
 * The `/` menu of a box, which Blade rendered and this file only drives.
 *
 * @param box
 */
function menuOf(box: Element): HTMLElement | null {
  return box.querySelector<HTMLElement>('[data-rich-menu]');
}

/**
 * How much of the box's `/query` the menu is standing in for.
 *
 * Kept on the element rather than in a variable because two composers can
 * be on one screen — the notes page has one, and the drawer over it has two
 * more — and a shared variable would let one box's menu insert at the
 * other's caret.
 *
 * @param box
 */
function slashLength(box: Element): number {
  return Number(box.getAttribute('data-rich-slash') || 0) || 0;
}

/**
 * Which kind of link the reader has stepped into, if any.
 *
 * ⚠️ THE SECOND STEP OF THE `/` MENU. `/` used to answer with the space's
 * tasks straight away, in front of somebody who had reached for a heading.
 * Choosing "Task" or "Note" sets this, and from then on the menu shows
 * that kind's results and nothing else until the query is left.
 *
 * @param box
 * @returns 'tasks', 'notes', or '' for the block menu.
 */
function linkKind(box: Element): string {
  return box.getAttribute('data-rich-link-kind') || '';
}

/**
 * Tell the openers whether the panel each of them opens is standing open.
 *
 * ⚠️ A FIX, NOT A PORT — and the defect it closes was in the Blade too.
 * `aria-expanded` was written in exactly one place, `showPopover()`, which
 * finds its opener with `panel.parentNode.querySelector('[aria-haspopup]')`.
 * That only ever reaches `[data-rich-pop]`, which sits in
 * `.tasks-rich-pop-wrap` beside the `A` button. The bar's `+`, the margin's
 * `+` and the emoji button all open panels that are CHILDREN OF THE BOX
 * rather than siblings of the opener, so all three were stamped
 * `aria-expanded="false"` when they were drawn and stayed that way for ever.
 * Three controls told a screen reader the panel was shut while it was open,
 * on every screen, since the day they shipped.
 *
 * ⚠️ IT ANSWERS ABOUT THE PANEL, NOT ABOUT THE PRESS. The `/` menu is opened
 * far more often by typing `/` than by pressing the `+`, and the `+` is still
 * the control that opens that menu — so "is the thing this button opens
 * showing?" is the question `aria-expanded` asks, whatever opened it.
 *
 * ⚠️ AND IT IS SCOPED BY `[aria-haspopup]`. The margin's `+` and the bar's
 * `+` both carry `data-rich-insert`; only the ones that declare they open
 * something get told about it, which is also the set `labelButtons()` skips.
 *
 * @param box
 */
function syncExpanded(box: Element): void {
  const menu = menuOf(box);
  const insertOpen = !!(menu && !(menu as HTMLElement).hidden);

  Array.prototype.forEach.call(
    box.querySelectorAll('[data-rich-insert][aria-haspopup]'),
    function (opener: Element) {
      opener.setAttribute('aria-expanded', insertOpen ? 'true' : 'false');
    }
  );

  // `[data-rich-emoji-grid]` is built on the first open, so before that there
  // is nothing to be open — which is exactly what `false` says.
  const grid = box.querySelector('[data-rich-emoji-grid]') as HTMLElement | null;
  const emojiOpen = !!(grid && !grid.hidden);

  Array.prototype.forEach.call(
    box.querySelectorAll('[data-rich-emoji][aria-haspopup]'),
    function (opener: Element) {
      opener.setAttribute('aria-expanded', emojiOpen ? 'true' : 'false');
    }
  );

  // ⚠️ FIXER ROUND — DEFECT 1's OTHER HALF. `[data-rich-link]` (the
  // create/edit-address panel `openLink()`/`closeLink()` toggle) and
  // `[data-rich-link-menu]` (the popover `openLinkMenu()`/`closeLinkMenu()`
  // toggle for a press on an existing link) are placed by the SAME
  // `placeMenu()` this file uses for the `/` menu and the emoji grid above
  // — caret- or rect-anchored, preferring BELOW, `menu.style.bottom =
  // 'auto'` overriding the sheet's own upward `bottom: 100%` — so they are
  // free to grow past the box's own bottom edge exactly the same way.
  // Neither has an `[aria-haspopup]` opener to fold into the two loops
  // above (a link is pressed IN the prose, never through a button that
  // declares it), which is why the dispatch below counts them too rather
  // than leaving them out of it.
  //
  // ⚠️ AND THE OTHER FOUR OF THE EIGHT PANELS `app-drawer.css` DRAWS FOR A
  // RICH BOX ARE DELIBERATELY LEFT OUT: `.tasks-rich-pop` (the compact
  // bar's collapsed formatting popover) only exists where `chrome.ts`'s
  // `drawBar()` built one — `spec.compact === true`, the comment box and
  // the comment editor, never the description — and even there it is
  // toggled by plain `.hidden` with no `placeMenu()` call at all, pinned
  // `bottom: 100%` off the BAR, which sits at the box's own foot; it only
  // ever grows upward, into the box, never past its bottom. `.tasks-rich-
  // bubble`, `.tasks-rich-plus` and `.tasks-rich-move` are the note-shaped
  // "bubble" chrome's own furniture, built only when `spec.bubble === true`
  // — a flag `TaskController::detailPayload()` never sets for the
  // description — so none of the three exists in this box's markup at all.
  const link = box.querySelector('[data-rich-link]') as HTMLElement | null;
  const linkOpen = !!(link && !link.hidden);

  const linkMenu = box.querySelector('[data-rich-link-menu]') as HTMLElement | null;
  const linkMenuOpen = !!(linkMenu && !linkMenu.hidden);

  // ⚠️ AND THE `@` PICKER, WHICH IS THE FIFTH AND IS ASKED DIFFERENTLY.
  // `openMentions()` BUILDS `[data-mention-menu]` and `closeMentions()`
  // REMOVES it, where the four above are one element toggled by `.hidden`
  // — so presence is the question here, not visibility. It goes through
  // the same `placeMenu()` as the rest and can grow past the box's bottom
  // edge in exactly the same way; leaving it out would have fixed `/` and
  // left `@` doing the identical thing two lines away.
  const mentions = box.querySelector('[data-mention-menu]');
  const mentionsOpen = mentions !== null;

  // ⚠️ NEW — `tasks:rich-popout`. `TaskDetailView.tsx`'s own docblock
  // (search "THIS HAZARD SHOWS UP THREE TIMES") explains why a LATER
  // section paints over one of these open panels regardless of the
  // panel's own `zIndex`: every section in that column is its own
  // react-native-web stacking context. Tier A cannot listen for a DOM
  // event itself, so this bubbles the one bit of state `TaskRichBox.tsx`
  // (Tier B) needs to lift the description band above its neighbours
  // while any of the four panels above is showing. `syncExpanded()` is
  // the one function already called on every open and close of all four
  // — see each function's own call below — so it is where this belongs
  // rather than a fresh listener of its own.
  //
  // ⚠️ FEATURE-DETECTED, THE SAME REASON `placeMenu()`'S OWN `if
  // (!box.getBoundingClientRect) { return; }` EXISTS. `tests/js/
  // tasks-notes.test.mjs`'s own `loadEditor()` runs this exact function —
  // `openLinks()` → `openInsert()` → here — against hand-rolled boxes that
  // answer `querySelector`/`querySelectorAll` and nothing past them; a real
  // `[data-rich]` box, wired or not, always has `dispatchEvent`. Measured:
  // without this guard, `npm test` lost eight tests in that file to
  // `TypeError: box.dispatchEvent is not a function`, thrown three calls
  // deep inside code those tests were never asking about.
  if (typeof box.dispatchEvent === 'function') {
    box.dispatchEvent(new CustomEvent('tasks:rich-popout', {
      bubbles: true,
      detail: { open: insertOpen || emojiOpen || linkOpen || linkMenuOpen || mentionsOpen }
    }));
  }
}

/**
 * Show the `/` menu, keeping only the items a query matches.
 *
 * ⚠️ AN EMPTY QUERY KEEPS EVERYTHING, INCLUDING THE RULES. They are the
 * grouping Asana's menu has, and they only make sense over a full list — a
 * filtered list of two items separated by three rules is worse than none.
 *
 * @param box
 * @param query What has been typed after the `/`.
 * @param length How many characters that takes up, `/` and all.
 * @returns Whether anything was left to show.
 */
function openInsert(box: Element, query: string, length: number): boolean {
  const menu = menuOf(box);

  if (!menu) {
    return false;
  }

  // ⚠️ THE PEOPLE PICKER AND THIS ONE ARE DIFFERENT ELEMENTS, so opening
  // one has to put the other away by hand — two menus over one caret is
  // two answers to the same keystroke.
  closeMentions(box);

  const needle = String(query || '').trim().toLowerCase();
  let kept = 0;
  const kind = linkKind(box);
  const input = box.querySelector('[data-rich-input]');
  // ⚠️ THE BLOCKS ARE NOT ON OFFER INSIDE A TABLE CELL, where a block
  // cannot be stored — see the guard in run(). Left in the list they
  // would be items that do nothing when chosen, which reads as a bug.
  const inCell = !!input
    && !!(ancestor(caretNode(), input, 'td') || ancestor(caretNode(), input, 'th'));
  // ⚠️ A BOX WHOSE FILES WERE SWITCHED OFF IN PLACE (`rich/uploads.ts`) keeps its
  // file rows hidden: this filter rewrites `hidden` on every keystroke.
  const filesOff = !box.hasAttribute('data-rich-uploads');

  Array.prototype.forEach.call(menu.querySelectorAll('[data-insert-pick]'), function (item: HTMLElement) {
    const label = String(item.getAttribute('data-insert-label') || '').toLowerCase();
    // ⚠️ NO BLOCKS AT ALL INSIDE A KIND. The reader has said what they
    // are looking for; a heading offered halfway down a list of tasks
    // is an answer to a question they have moved on from.
    // ⚠️ CAST: the selector above matched only elements carrying
    // `data-insert-pick`, so the attribute is never null here.
    const wanted = kind === ''
      && (needle === '' || label.indexOf(needle) !== -1)
      && !(inCell && BLOCK_ACTIONS[item.getAttribute('data-insert-pick') as string])
      && !(filesOff && /^(image|attach)$/.test(item.getAttribute('data-insert-pick') as string));

    item.hidden = !wanted;
    item.classList.remove('is-active');

    if (wanted) {
      kept += 1;
    }
  });

  Array.prototype.forEach.call(menu.querySelectorAll('[data-rich-menu-rule]'), function (rule: HTMLElement) {
    rule.hidden = kind !== '' || needle !== '';
  });

  const tasks = menu.querySelector('[data-rich-menu-tasks]');
  const hasTasks = !!(tasks && tasks.querySelector('[data-task-pick], [data-wiki-new]'));

  // ⚠️ REMEMBERED EVEN WHEN THERE IS NOTHING TO SHOW. The tasks arrive a
  // request later than the keystroke, and a query matching no BLOCK —
  // "/ven" — used to call closeInsert() and forget it. openLinks() then
  // re-ran the filter with an empty query, so the answer about one task
  // came back carrying the whole block list with it.
  box.setAttribute('data-rich-slash', String(length));
  box.setAttribute('data-rich-slash-query', String(query || ''));

  const blank = menu.querySelector<HTMLElement>('[data-rich-menu-empty]');

  if (blank) {
    blank.hidden = kind === '' || hasTasks;
  }

  // ⚠️ INSIDE A KIND THE MENU STAYS OPEN WITH NOTHING IN IT. With the
  // blocks on offer there is always something to choose, so a query
  // matching none of them simply closes the menu; once the reader has
  // said "Task", closing would look as though choosing Task had done
  // nothing at all.
  if (kept === 0 && !hasTasks && kind === '') {
    menu.hidden = true;
    syncExpanded(box);

    return false;
  }

  const head = menu.querySelector<HTMLElement>('.tasks-rich-menu-head');

  if (head) {
    // With nothing but tasks left, "Insert" is a heading over a list of
    // things that are not insertions.
    head.hidden = kept === 0;
  }

  menu.hidden = false;
  syncExpanded(box);
  markFirst(menu);
  placeMenu(box, menu);

  return true;
}

/**
 * Put the `/` menu away and forget what it was standing in for.
 *
 * @param box
 */
function closeInsert(box: Element): void {
  const menu = menuOf(box);

  if (menu) {
    menu.hidden = true;

    const tasks = menu.querySelector('[data-rich-menu-tasks]');

    if (tasks) {
      tasks.textContent = '';
    }
  }

  syncExpanded(box);

  box.removeAttribute('data-rich-slash');
  box.removeAttribute('data-rich-slash-query');
  // ⚠️ AND THE KIND, so the next `/` is the block menu again. A step the
  // reader left is not a step they are still in.
  box.removeAttribute('data-rich-link-kind');
  // ⚠️ AND THE TRIGGER, or the next `/` pick would insert `[[Title]]`.
  // The two triggers share one menu and one insertion path; which of
  // them is in flight is the only thing that tells the pick what to
  // write.
  box.removeAttribute('data-rich-wiki');
}

/**
 * Highlight the first thing the keyboard would land on.
 *
 * @param menu
 */
function markFirst(menu: Element): void {
  // ⚠️ CAST: lib.dom types `Array.prototype` as `any[]`, so the borrowed
  // `.slice.call` loses the element type through `.call()` — every match
  // here is one of the option buttons this file renders into the menu.
  const options = (Array.prototype.slice.call(
    menu.querySelectorAll('[data-insert-pick], [data-task-pick], [data-wiki-new], [data-mention-pick]')
  ) as HTMLElement[]).filter(function (option) {
    return !option.hidden;
  });

  options.forEach(function (option) {
    option.classList.remove('is-active');
  });

  if (options.length) {
    options[0].classList.add('is-active');
  }
}

/**
 * Delete the `/query` — or the `@handle` — the caret is sitting after.
 *
 * @param length
 * @returns Whether there was one to delete.
 */
function takeBack(length: number): boolean {
  const selection = window.getSelection()!;

  if (length <= 0 || !selection || !selection.isCollapsed || selection.rangeCount === 0) {
    return false;
  }

  const node = selection.anchorNode;

  if (!node || node.nodeType !== 3) {
    return false;
  }

  const offset = selection.anchorOffset;
  const range = document.createRange();

  range.setStart(node, Math.max(0, offset - length));
  range.setEnd(node, offset);
  selection.removeAllRanges();
  selection.addRange(range);

  // ⚠️ THE COMMAND, NOT `Range.deleteContents`. Taking the `/query` out
  // by hand left it off the undo stack, so undoing the block that
  // replaced it put the block back and not the characters.
  document.execCommand('delete', false, null as unknown as string);

  return true;
}

// ------------------------------------------------------------- files

/**
 * A native host's own file picker, per box — set through
 * {@link pickFilesWith}. Absent (the web, always) leaves `askForFiles()`'s
 * hidden `<input type=file>` alone.
 *
 * ⚠️ KEYED BY BOX, NOT ONE MODULE-GLOBAL. The desktop mounts the description
 * and the composer at once; a single shared picker meant closing either box
 * nulled the OTHER one's picker out from under it, and its paperclip fell
 * back to a hidden file input the native host's own `upload` port cannot
 * answer from (`dev-docs/2026-09-23-rich-editor-on-every-client.md` phase-2
 * review, finding 5).
 */
const filePickers = new WeakMap<Element, (imagesOnly: boolean) => Promise<File[]>>();

/**
 * Give one box's `askForFiles()` a picker to await instead of opening a
 * hidden `<input type=file>` — set by `web/rich/host.ts` per mount, for a
 * native host, never by the web. A MODULE EXPORT, matching
 * {@link renderPastesWith}: not a `window` name, no new `import` for
 * `tests/js/tasks-notes.test.mjs` to supply.
 *
 * @param box The box this picker belongs to.
 * @param fn The picker, or `null` to go back to this box's hidden input.
 */
export function pickFilesWith(box: Element, fn: ((imagesOnly: boolean) => Promise<File[]>) | null): void {
  if (fn === null) {
    filePickers.delete(box);
  } else {
    filePickers.set(box, fn);
  }
}

/**
 * Ask for files and hand each one to the page to upload.
 *
 * ⚠️ AN EVENT, NOT A FETCH — the same rule the task picker follows. Only
 * the page knows which task a file belongs to, and a file posted to the
 * wrong task is worse than one that could not be posted at all. This file
 * owns the input, the chips and the caret; the page owns the request.
 *
 * ⚠️ AND THE INPUT IS THROWN AWAY EACH TIME. A kept one fires no `change`
 * when the same file is chosen twice, which reads as an upload that
 * silently did nothing.
 *
 * @param box
 * @param imagesOnly True for the `/` menu's Image, which puts the
 *        file in the prose; false for the paperclip, which attaches it.
 */
function askForFiles(box: Element, imagesOnly: boolean): void {
  if (!box.hasAttribute('data-rich-uploads')) {
    return;
  }

  const filePicker = filePickers.get(box);

  if (filePicker !== undefined) {
    // ⚠️ THE BYTES NEVER CROSS INTO THE DOM. A native host hands over
    // `new File([], name)` stand-ins — `sendFile()` below reads only
    // `file.name` for its chip and forwards the `File` on `tasks:rich-
    // upload`, which the native host's own `upload` port answers from the
    // files it is still holding, by index, not from this object.
    void filePicker(imagesOnly)
      .then((files) => {
        // ⚠️ AT MOST ONE FOR THE `/` MENU'S IMAGE, matching the hidden
        // input below (`picker.multiple = !imagesOnly`): a native picker's
        // own contract does not promise it honours `imagesOnly` as a count.
        (imagesOnly ? files.slice(0, 1) : files).forEach((file) => sendFile(box, file, imagesOnly));
      })
      .catch(() => {});

    return;
  }

  const picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = !imagesOnly;
  picker.hidden = true;

  if (imagesOnly) {
    picker.accept = 'image/*';
  }

  picker.addEventListener('change', function () {
    Array.prototype.forEach.call(picker.files || [], function (file: File) {
      sendFile(box, file, imagesOnly);
    });

    picker.remove();
  });

  // ⚠️ AND ON CANCEL, WHICH FIRES NO `change`. Without this a dismissed
  // dialog left its input in the box for the life of the page, one more
  // per press.
  picker.addEventListener('cancel', function () {
    picker.remove();
  });

  box.appendChild(picker);
  picker.click();
}

/**
 * Hand one file to the page, and show it while it is in flight.
 *
 * @param box
 * @param file
 * @param asImage
 */
function sendFile(box: Element, file: File, asImage: boolean): void {
  const input = box.querySelector<HTMLElement>('[data-rich-input]');
  // ⚠️ A NOTE HAS NO FILES BLOCK (`data-rich-uploads="inline"`): every file
  // goes into the prose — an image inline, anything else as a link — never a
  // chip in a tray nothing posts.
  const inline = box.getAttribute('data-rich-uploads') === 'inline';
  const chip = asImage || inline ? null : addFileChip(box, file.name, null);

  box.dispatchEvent(new CustomEvent('tasks:rich-upload', {
    detail: {
      file: file,
      image: !!asImage,
      /**
       * @param stored
       */
      done: function (stored: { id: number; name: string; url: string }) {
        if (!stored || !stored.id) {
          this.failed();

          return;
        }

        // In a note the FILE decides, whichever button asked: a picture inline,
        // anything else a link. By type, or by name — a native host's
        // `new File([], name)` has no type.
        const picture = /^image\//.test(file.type) || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(stored.name || file.name);

        if (inline ? picture : asImage) {
          insertImage(box, input, stored);

          return;
        }

        if (inline) {
          insertFileLink(input, stored);

          return;
        }

        if (chip) {
          chip.classList.remove('is-working');
          chip.setAttribute('data-attachment-id', String(stored.id));
        }
      },
      failed: function () {
        if (chip) {
          chip.remove();
        }

        showFiles(box);
      }
    }
  }));
}

/**
 * Put an uploaded image into the prose.
 *
 * ⚠️ AN ORDINARY `img`, which the serialiser writes as `![name](url)` and
 * TaskMarkdown renders straight back. The URL is the attachment's own
 * preview route, so the file stays behind the same space check every other
 * attachment is behind — an image in a description is not a second, public
 * copy of it.
 *
 * @param box
 * @param input
 * @param stored
 */
function insertImage(box: Element, input: HTMLElement | null, stored: { id: number; name: string; url: string }): void {
  if (!input) {
    return;
  }

  input.focus();

  const href = safeHref(stored.url);

  if (href === '') {
    return;
  }

  insertHtml('<img src="' + escaped(href) + '" alt="' + escaped(stored.name || '') + '">');

  // ⚠️ COMMITTED, not merely mirrored. The page used to answer an image
  // upload with a reload(), which fetched a description that did not have
  // the image in it yet and overwrote the box — so the picture the reader
  // had just inserted disappeared. Announcing it saves it through the
  // drawer's ordinary field watcher, and the quiet reload THAT does comes
  // back with the image already in the stored Markdown.
  mirror(input, true);
}

/**
 * Put an uploaded file into the prose as a link to its preview — what a note
 * does with a file that is not a picture. Committed like {@link insertImage}.
 *
 * @param input
 * @param stored
 */
function insertFileLink(input: HTMLElement | null, stored: { id: number; name: string; url: string }): void {
  const href = safeHref(stored.url);

  if (!input || href === '') {
    return;
  }

  input.focus();
  insertHtml('<a href="' + escaped(href) + '">' + escaped(stored.name || href) + '</a>');
  mirror(input, true);
}

/**
 * Draw a chip for a file the composer is carrying.
 *
 * @param box
 * @param name
 * @param id Null while it is still being uploaded.
 */
function addFileChip(box: Element, name: string, id: number | null): Element | null {
  const tray = box.querySelector('[data-rich-files]');

  if (!tray) {
    return null;
  }

  const chip = document.createElement('span');
  chip.className = 'tasks-rich-file' + (id === null ? ' is-working' : '');

  if (id !== null) {
    chip.setAttribute('data-attachment-id', String(id));
  }

  const label = document.createElement('span');
  label.className = 'tasks-rich-file-name';
  // textContent: a filename is somebody's, and it reaches the panel.
  label.textContent = name || '';
  chip.appendChild(label);

  const drop = document.createElement('button');
  drop.type = 'button';
  drop.className = 'tasks-rich-file-drop';
  drop.setAttribute('data-rich-file-drop', '');
  drop.setAttribute('aria-label', String(name || ''));
  drop.innerHTML = '<i class="fas fa-xmark"></i>';
  chip.appendChild(drop);

  tray.appendChild(chip);
  showFiles(box);

  return chip;
}

/**
 * Show the tray when it holds something, hide it when it does not.
 *
 * @param box
 */
function showFiles(box: Element): void {
  const tray = box.querySelector<HTMLElement>('[data-rich-files]');

  if (tray) {
    tray.hidden = !tray.querySelector('.tasks-rich-file');
  }
}

/**
 * The attachments a composer is carrying, for the form that posts it.
 *
 * ⚠️ THE FILES ARE ALREADY STORED. These ids are rows in `task_attachments`
 * that the comment has not been tied to yet — which is why abandoning a
 * half-written comment still leaves the file on the task, exactly where
 * somebody looking for it would go.
 *
 * @param boxId
 */
export function carriedFiles(boxId: string): number[] {
  const box = document.getElementById(boxId);

  if (!box) {
    return [];
  }

  // ⚠️ CAST: lib.dom types `Array.prototype` as `any[]`, so the borrowed
  // `.map.call` loses the element type through `.call()` — the callback
  // above always returns a number.
  return (Array.prototype.map.call(
    box.querySelectorAll('[data-attachment-id]'),
    function (chip: Element): number { return Number(chip.getAttribute('data-attachment-id')); }
  ) as number[]).filter(function (id: number): boolean { return id > 0; });
}

/**
 * Whether a file this composer is carrying has not finished uploading.
 *
 * ⚠️ THE FORM HAS TO ASK. `files()` reports only the chips that already
 * have an id, so posting mid-upload sent `attachment_ids: []` and the file
 * landed on the task with no comment to show it — silently, since the
 * upload itself went on to succeed.
 *
 * @param boxId
 */
export function filesPending(boxId: string): boolean {
  const box = document.getElementById(boxId);

  return !!(box && box.querySelector('.tasks-rich-file.is-working'));
}

/**
 * Empty the tray, which is what posting the comment does.
 *
 * @param boxId
 */
export function clearFiles(boxId: string): void {
  const box = document.getElementById(boxId);
  const tray = box ? box.querySelector<HTMLElement>('[data-rich-files]') : null;

  if (tray) {
    tray.textContent = '';
    tray.hidden = true;
  }
}

// ------------------------------------------------------------- emoji

/**
 * The emoji the grid offers — `@piju/core/prose/emoji`, re-exported so the
 * editor and the phone's picker read one list.
 */
export { EMOJI };

/**
 * Show the emoji grid, building it the first time it is asked for.
 *
 * @param box
 * @param input
 */
function openEmoji(box: Element, input: Element): void {
  closeMentions(box);
  closeInsert(box);

  // [data-rich-emoji-grid] is built as a <div> below when missing, so it
  // is always an HTMLElement once found.
  let grid = box.querySelector('[data-rich-emoji-grid]') as HTMLElement | null;

  if (!grid) {
    grid = document.createElement('div');
    grid.className = 'tasks-rich-emoji';
    grid.setAttribute('data-rich-emoji-grid', '');

    EMOJI.forEach(function (character) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'tasks-rich-emoji-option';
      option.setAttribute('data-emoji-pick', character);
      option.textContent = character;
      // `grid` was just assigned above, synchronously, before this
      // callback runs.
      grid!.appendChild(option);
    });

    box.appendChild(grid);
  }

  grid.hidden = false;
  syncExpanded(box);
  placeMenu(box, grid);
}

/**
 * Put the emoji grid away.
 *
 * @param box
 */
function closeEmoji(box: Element): void {
  // [data-rich-emoji-grid] is always the <div> openEmoji() builds.
  const grid = box.querySelector('[data-rich-emoji-grid]') as HTMLElement | null;

  if (grid) {
    grid.hidden = true;
  }

  syncExpanded(box);
}

/**
 * Carry out one thing chosen from the `/` menu.
 *
 * ⚠️ THE TYPED `/query` GOES FIRST. Whatever was typed to find the item is
 * not part of what the item inserts — a heading made from `/head` that kept
 * those five characters would be a heading reading "head".
 *
 * @param box
 * @param input
 * @param action
 * @param length How much of the query to take back out.
 * @param [after] The block the `+` was pressed beside, where the
 *      pointer named one. ⚠️ REMEMBERED RATHER THAN ACTED ON AT PRESS
 *      TIME: opening the line when the menu opened left an empty
 *      paragraph — or, inside a list, an empty bullet the serialiser
 *      keeps — behind every menu somebody dismissed without choosing.
 */
function runInsert(box: Element, input: Element, action: string, length: number, after?: Element | null): void {
  (input as HTMLElement).focus();

  // ⚠️ THE `+` INSERTS, THE `/` CONVERTS, and `length` is what tells them
  // apart: a `/` menu was typed INTO a line — the reader is saying what
  // that line should be — and the `+` was pressed BESIDE one, which is
  // "another block after this one". Turning the line the pointer happened
  // to be on into a heading is the one thing that press never means.
  //
  // ⚠️ AND ONLY FOR A BLOCK. `length === 0` is "opened from a button",
  // which is true of the BAR's `+` in a description and a comment as well
  // — so gating on that alone put the emoji, the `@` and the link panel on
  // a new empty line there, and Link collapsed the very selection it was
  // about to wrap. `BLOCK_ACTIONS` is the file's own list of what replaces
  // a block; everything else still happens at the caret.
  if (length === 0 && BLOCK_ACTIONS[action]) {
    openLineBelow(input, after || null);
  }

  // ⚠️ THE SECOND STEP, NOT AN INSERTION, and it keeps the `/`. Only the
  // words typed to FIND this item are taken back; the slash stays, so the
  // caret is already sitting in a fresh empty query that now belongs to
  // this kind. Deleting it and writing a new one instead fired an `input`
  // event whose handler read `//` as no query at all and called
  // closeInsert(), which threw the kind away again the moment it was set.
  if (action.indexOf('link-') === 0) {
    if (length > 1) {
      takeBack(length - 1);
    } else if (length === 0) {
      // Opened from the `+` button, so there is no `/` in the prose
      // to stand in for the query. One goes in.
      insertHtml('/');
    }

    box.setAttribute('data-rich-link-kind', action.slice(5));
    openInsert(box, '', 1);

    // And the page is asked straight away, so the step opens on the
    // most recent work rather than on an empty box waiting to be typed
    // into.
    box.dispatchEvent(new CustomEvent('tasks:rich-task-query', {
      detail: { query: '', length: 1 }
    }));

    return;
  }

  takeBack(length);

  if (action === 'emoji') {
    openEmoji(box, input);

    return;
  }

  if (action === 'image') {
    askForFiles(box, true);

    return;
  }

  // A note's file of any kind (`data-rich-uploads="inline"`), into the prose.
  if (action === 'attach') {
    askForFiles(box, false);

    return;
  }

  if (action === 'mention') {
    // ⚠️ TYPED, not inserted as a chip. A mention has to be CHOSEN, and
    // the way to choose one is the picker the `@` itself opens — so
    // this item is a shortcut to the keystroke rather than a second way
    // of doing the same job.
    document.execCommand('insertText', false, '@');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    return;
  }

  run(input, action);
  mirror(input, false);
}

/** One item `openLinks()` can offer from a task or note group. */
interface LinkGroupItem {
  title: string;
  url: string;
  done: boolean;
}

/** One labelled group of results `openLinks()` draws under a heading. */
interface LinkGroup {
  key: string;
  label: string;
  items: LinkGroupItem[];
}

/**
 * Put the tasks the page found into the `/` menu, under their headings.
 *
 * ⚠️ THE LIST IS HANDED IN, never fetched here — the rule the people picker
 * states. A space's tasks and its notes are far too many to ship with the
 * page, so the PAGE asks the server (see notes.js)
 * and calls this with the answer; this file still owns the caret, the menu
 * and the insertion, and knows nothing about URLs or about what a group
 * means.
 *
 * ⚠️ THEY LAND IN THE SAME MENU THE BLOCKS ARE IN, which is the whole point
 * of `/` having one meaning. The answer arrives a request later than the
 * keystroke, so this re-runs the filter rather than replacing the menu —
 * a reader who has kept typing keeps the list they were narrowing.
 *
 * ⚠️ HEADINGS ARE NOT OPTIONS. They are drawn as their own element so the
 * keyboard walk — which queries the pick attributes — steps straight over
 * them, and a reader holding ArrowDown never lands on the word "Tasks".
 *
 * @param box The `[data-rich]` wrapper.
 * @param groups
 * @param length How many characters the query takes up, `/` and all.
 */
export function openLinks(box: Element, groups: LinkGroup[], length: number): void {
  const menu = menuOf(box);
  const into = menu ? menu.querySelector('[data-rich-menu-tasks]') : null;

  if (!into) {
    return;
  }

  into.textContent = '';

  const kind = linkKind(box);

  (Array.isArray(groups) ? groups : []).forEach(function (group) {
    if (!group || !Array.isArray(group.items) || !group.items.length) {
      return;
    }

    // ⚠️ ONE KIND AT A TIME. The page answers with everything the
    // endpoint found — tasks and notes — and which of them the reader
    // asked for is this file's business, not the endpoint's. Nothing
    // at all is shown before they have asked.
    if (kind === '' || group.key !== kind) {
      return;
    }

    const heading = document.createElement('div');
    heading.className = 'tasks-rich-menu-head';
    // textContent: the label is a translation, but everything in this
    // menu goes in as text on principle.
    heading.textContent = group.label || '';
    into.appendChild(heading);

    group.items.slice(0, 8).forEach(function (item) {
      if (!item || !item.url) {
        return;
      }

      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'tasks-rich-menu-item';
      option.setAttribute('role', 'menuitem');
      option.setAttribute('data-task-pick', item.url);
      option.setAttribute('data-task-title', item.title || '');
      option.textContent = (item.done ? '\u2713 ' : '') + (item.title || '');
      into.appendChild(option);
    });
  });

  // ⚠️ AND ONE ROW THAT IS NOT A RESULT. `[[` is how somebody names a
  // note they have not written yet — that is the whole reason the syntax
  // exists beside the `/` picker, which can only offer what is already
  // there — so a query matching nothing must still have something to
  // press. It writes the brackets and leaves the note unwritten; the
  // body then draws it as a plan, and the backlinks panel lists it.
  //
  // ⚠️ IT IS OFFERED EVEN WHEN THERE ARE MATCHES, last. "Rota" matching
  // "Rota 2025" does not mean the writer meant that note, and a picker
  // that could only agree with itself would make the exact title
  // unreachable.
  const typed = String(box.getAttribute('data-rich-slash-query') || '').trim();

  if (box.hasAttribute('data-rich-wiki') && typed !== ''
    && typed.indexOf('[') === -1 && typed.indexOf(']') === -1) {
    const write = document.createElement('button');
    write.type = 'button';
    write.className = 'tasks-rich-menu-item tasks-rich-menu-item--new';
    write.setAttribute('role', 'menuitem');
    write.setAttribute('data-wiki-new', typed);
    // textContent, and the label is handed in by the page — this file
    // owns the caret and the menu, never a sentence. See wikiLabel().
    // ⚠️ THE WORD COMES OFF THE MENU, which Blade rendered. This file
    // has never held a sentence and does not start here — the rule the
    // insert menu's own header states.
    // `menu` cannot be null here: `into` was derived from it above,
    // and this branch only runs once `into` exists.
    const label = String(menu!.getAttribute('data-rich-wiki-label') || '');
    write.textContent = label === '' ? typed : label + ' \u201c' + typed + '\u201d';
    into.appendChild(write);
  }

  openInsert(
    box,
    box.getAttribute('data-rich-slash-query') || '',
    Number(length) || slashLength(box)
  );
}

/**
 * Replace the half-typed `/query` with a link to the task.
 *
 * ⚠️ AN ORDINARY LINK, not a chip like a mention. TasksRichText.toMarkdown
 * serialises it to `[Title](/tasks/items/12/open)` and TaskMarkdown renders
 * that straight back — so what is stored is a sentence somebody could have
 * typed, and a note read anywhere else still says where the task is.
 *
 * @param input
 * @param url
 * @param title
 * @param length
 */
function insertTaskLink(input: Element, url: string, title: string, length: number): void {
  const selection = window.getSelection();

  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) {
    return;
  }

  const node = selection.anchorNode;

  if (!node || node.nodeType !== 3) {
    return;
  }

  const offset = selection.anchorOffset;
  const range = document.createRange();
  const href = safeHref(url);

  if (href === '') {
    return;
  }

  range.setStart(node, Math.max(0, offset - length));
  range.setEnd(node, offset);
  selection.removeAllRanges();
  selection.addRange(range);

  insertHtml('<a href="' + escaped(href) + '">' + escaped(title) + '</a>&#8203;');

  mirror(input, false);
}

/**
 * Replace the half-typed `[[query` with `[[Title]]`.
 *
 * ⚠️ LITERAL TEXT, NOT AN ANCHOR, which is the whole difference from
 * {@see insertTaskLink} above. A wiki link names a TITLE and is resolved by
 * the server on every render — so what belongs in the box is the two
 * brackets and the words, exactly as somebody typing them by hand would
 * leave it. Putting an `<a>` here would store `[Title](/notes/12/open)` on
 * the next save and silently turn the wiki link into the other kind.
 *
 * ⚠️ AND A TITLE THE PARSER WOULD NOT READ IS REFUSED rather than escaped.
 * There is no escape inside `[[ ]]` — the parser's own character class says
 * so — so writing one would produce a link that renders as literal text,
 * which looks like the editor having done nothing. The question is asked of
 * `TasksRichText.wikiTitle()` rather than answered a second time here,
 * because THREE places have to give the same answer — this insert, the
 * serialiser deciding whether to write the brackets BACK, and
 * `WikiLinkParser::getMatchDefinition()` in PHP — and the third is in
 * another language, so the two that can share code should. Written out by
 * hand, this one refused `[` and `]` and nothing else, with no length bound
 * at all: `notes.title` is 200 characters and the parser reads 160, so a
 * long enough note picked out of the menu went in as a `[[…]]` the server
 * renders as its own characters.
 *
 * ⚠️ AND IT STILL WRITES TEXT, THOUGH THE RENDERER'S OWN NODE WOULD BE
 * IMMUNE TO EVERY SPLIT. An element carrying `data-wiki-title` — the span
 * the server emits for a link nobody has written the note for — serialises
 * back through that attribute, so no amount of bolding, undoing or typing
 * through it could break the brackets apart. Weighed, and refused on two
 * counts. A span makes the TITLE immutable while the words on screen stay
 * editable, so amending what was just picked would be discarded by the next
 * save, silently — a worse failure than an escaped bracket and on the
 * commoner path. And this function is handed a title and no address, so a
 * note that DOES exist would sit in the unwritten style until the box was
 * refilled from the server. The fragility that argument was meant to answer
 * lives in the serialiser and is fixed there instead: escapeText() now sees
 * a run of adjacent text nodes as one string, so a `[[Rota]]` the browser
 * split in two is still one wiki link. See `TasksRichText.inlineRun()`.
 *
 * @param input
 * @param title
 * @param length How much text the trigger and query take up.
 */
function insertWikiLink(input: Element, title: string, length: number): void {
  // Whitespace is collapsed BEFORE the shape is checked: a title picked
  // out of a menu can carry a line break the parser refuses, and a space
  // is what the note is actually called.
  const words = wikiTitle(
    String(title == null ? '' : title).replace(/\s+/g, ' ')
  );

  if (words === '') {
    return;
  }

  const selection = window.getSelection();

  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) {
    return;
  }

  const node = selection.anchorNode;

  if (!node || node.nodeType !== 3) {
    return;
  }

  const offset = selection.anchorOffset;
  const range = document.createRange();

  range.setStart(node, Math.max(0, offset - length));
  range.setEnd(node, offset);
  selection.removeAllRanges();
  selection.addRange(range);

  // `insertText`, not `insertHtml`: brackets are prose here and must not
  // be parsed as markup on the way in.
  document.execCommand('insertText', false, '[[' + words + ']]');

  mirror(input, false);
}

/**
 * Wire one box.
 *
 * @param box
 */
// -------------------------------------------------------------- links

/**
 * Put a marker around what a link is about to be made of.
 *
 * ⚠️ A MARKER IN THE DOCUMENT, NOT A SAVED `Range`, and this is the whole
 * reason the panel works. The panel has two fields, so opening it moves
 * focus into an `input` — and a Range cloned out of a contenteditable does
 * NOT survive that: on the way back its boundaries had collapsed to the
 * start of the box, so Apply put the link at the top of the description and
 * left the highlighted word untouched. Measured in Chrome.
 *
 * A `span` is invisible in the prose and invisible to the serialiser too —
 * `TasksRichText.inline()` has no branch for one, so it contributes its
 * text and nothing else. A save while the panel is open therefore stores
 * exactly what it would have stored anyway.
 *
 * @param input
 * @param existing The link being edited, if there is one.
 * @returns The marker, or null if there was nowhere to put one.
 */
function markTarget(input: Element, existing: Element | null): Element | null {
  if (existing) {
    // ⚠️ THE LINK ITSELF IS THE MARKER when one is being edited. Wrapping
    // it would leave the old anchor inside the new one.
    existing.setAttribute('data-rich-link-target', '');

    return existing;
  }

  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const marker = document.createElement('span');
  marker.setAttribute('data-rich-link-target', '');

  if (!selection.isCollapsed) {
    marker.appendChild(range.extractContents());
  }

  range.insertNode(marker);

  return marker;
}

/**
 * Take a marker back out, leaving the words it was around.
 *
 * @param box
 */
function dropTarget(box: Element): void {
  const input = box.querySelector('[data-rich-input]');
  const marker = input ? input.querySelector('[data-rich-link-target]') : null;

  if (!marker) {
    return;
  }

  if (tagName(marker) === 'a') {
    // It was an existing link, not a wrapper of ours: the attribute
    // goes, the link stays.
    marker.removeAttribute('data-rich-link-target');

    return;
  }

  if (marker.firstChild) {
    unwrapQuietly(marker);

    return;
  }

  // An empty one is the marker put at a bare caret; there is nothing
  // inside it to keep.
  marker.remove();
}

/**
 * Open the link panel over whatever the caret is on.
 *
 * ⚠️ IT EDITS AS WELL AS CREATES. A caret sitting inside an existing link
 * opens the panel on THAT link, fields filled — which is the only way to
 * change an address short of deleting the words and writing them again.
 *
 * @param box
 * @param input
 * @param [link] The link to edit. ⚠️ NAMED BY THE POPOVER, which
 *      knows which link was pressed; the bar and ⌘K name
 *      nothing and the caret answers instead.
 */
function openLink(box: Element, input: Element, link?: Element): void {
  // [data-rich-link] is the panel Blade renders alongside every box.
  const panel = box.querySelector('[data-rich-link]') as HTMLElement | null;

  if (!panel) {
    return;
  }

  closeMentions(box);
  closeInsert(box);
  closeEmoji(box);
  closeLinkMenu(box);
  showPopover(box, null);
  dropTarget(box);

  const existing = link || ancestor(caretNode(), input, 'a');
  const marker = markTarget(input, existing);

  if (!marker) {
    return;
  }

  // The panel's own markup always includes these two fields.
  const text = panel.querySelector('[data-rich-link-text]') as HTMLInputElement;
  const url = panel.querySelector('[data-rich-link-url]') as HTMLInputElement;
  // The Remove button is only there once there is an existing link to
  // remove.
  const remove = panel.querySelector('[data-rich-link-remove]') as HTMLElement | null;

  text.value = String(marker.textContent || '');
  url.value = existing ? String(existing.getAttribute('href') || '') : '';

  if (remove) {
    remove.hidden = !existing;
  }

  panel.hidden = false;
  // ⚠️ FIXER ROUND — DEFECT 1. THIS CALL IS NEW: nothing here told
  // `syncExpanded()` the panel had opened before, because it has no
  // `[aria-haspopup]` opener of its own to update — see that function's
  // own note on why it counts this panel anyway.
  syncExpanded(box);
  placeMenu(box, panel);
  url.focus();
  url.select();
}

/**
 * Put the link panel away, leaving the prose as it was.
 *
 * @param box
 */
function closeLink(box: Element): void {
  // [data-rich-link] is the panel Blade renders alongside every box.
  const panel = box.querySelector('[data-rich-link]') as HTMLElement | null;

  if (panel && !panel.hidden) {
    panel.hidden = true;
    dropTarget(box);
  }

  // ⚠️ FIXER ROUND — DEFECT 1. Unconditional, matching closeInsert()'s own
  // idiom: idempotent when the panel was already shut.
  syncExpanded(box);
}

/**
 * The link the open popover is about, if one is open.
 *
 * ⚠️ AN ATTRIBUTE ON THE LINK, not a variable in this file. Two boxes can
 * be on one screen — the comment composer and the comment being edited —
 * and a remembered node shared between them is a popover whose Remove
 * unlinks something in the other box. It is also invisible to what is
 * stored: `TasksRichText.inline()` reads an anchor's `href` and nothing
 * else, so a save while the popover is open stores what it always would.
 *
 * @param input
 */
function markedLink(input: Element | null): Element | null {
  return input ? input.querySelector('[data-rich-link-at]') : null;
}

/**
 * Which note an address names, if it names one at all.
 *
 * ⚠️ THE PRODUCT'S ONE STABLE LINK TO A NOTE and nothing else. Everything
 * that writes a note link into prose writes this shape — the `/` picker,
 * the mention mail, a pasted address — so matching it is matching a note,
 * and matching anything looser would offer to open a post-it of
 * `/notes/folders/3/update`.
 *
 * ⚠️ AND IT IS SAME-ORIGIN BY CONSTRUCTION: the pattern is anchored at the
 * first character, so `https://elsewhere.example/notes/5/open` does
 * not match. A post-it is a fetch to OUR endpoint, and an address somebody
 * pasted must never choose which server that is.
 *
 * @param href
 * @returns 0 when the address is not a note's.
 */
export function noteIn(href: string | null): number {
  return noteIdOf(href) ?? 0;
}

/**
 * Answer a press on a link with what can be done to it.
 *
 * @param box
 * @param input
 * @param anchor
 */
function openLinkMenu(box: Element, input: Element, anchor: Element): void {
  // [data-rich-link-menu] is the popover Blade renders alongside every box.
  const pop = box.querySelector('[data-rich-link-menu]') as HTMLElement | null;

  if (!pop) {
    return;
  }

  closeMentions(box);
  closeInsert(box);
  closeEmoji(box);
  closeLink(box);
  showPopover(box, null);
  closeLinkMenu(box);

  anchor.setAttribute('data-rich-link-at', '');

  // Each row below is optional; cast so a present one can be toggled.
  const shown = pop.querySelector('[data-rich-link-menu-url]') as HTMLElement | null;
  const going = pop.querySelector('[data-rich-link-go]') as HTMLElement | null;
  const href = String(anchor.getAttribute('href') || '');

  // ── A note is not an address, and the popover says so.
  //
  // ⚠️ A LINK TO A NOTE GETS A DIFFERENT PANEL, not the same one with a
  // row added. Everything else in this box points at a PAGE, and for a
  // page the three things worth knowing are where it goes, how to change
  // it and how to open it without losing your place. A note has a better
  // answer to all three:
  //
  //   - the ADDRESS says nothing. `/notes/5/open` is an id and a
  //     verb; the note's own name is already the words of the link, which
  //     is the only thing about it a reader could act on.
  //   - BOTH "Open in new tab" and "Open as post-it" are offered (owner
  //     2026-10-01): a post-it keeps the note over the task, a tab is
  //     still the way to read it whole.
  //
  // Edit link and Remove link are untouched: they are about the LINK
  // rather than about where it goes, and that question is the same
  // whatever it points at.
  //
  // ⚠️ "Remove link" STAYS, and putting it behind "Edit link" was wrong.
  // The argument for hiding it — that unlinking a note reference is
  // usually a mis-click — is an argument about how OFTEN it is wanted,
  // not about whether it belongs; and the place it was hidden is a panel
  // for rewriting the address, which is not what somebody reaching for
  // Remove is doing. Two presses to undo a link, one of them through a
  // door marked Edit, is worse than a row nobody presses by accident.
  //
  // ⚠️ AND EVERY ROW IS SET ON EVERY OPEN, not only the ones being
  // hidden. This popover is ONE element reused for every link in the box,
  // so a row left as the last link needed it would show a post-it of a
  // note this link is not, or hide the address of a page.
  const isNote = noteIn(href) > 0;
  const postit = pop.querySelector('[data-rich-link-postit]') as HTMLElement | null;

  if (postit) {
    postit.hidden = !(isNote && window.TasksNotePostIt
      && !window.TasksNotePostIt.tooNarrow());
  }

  if (going) {
    going.hidden = false;
  }

  if (shown) {
    shown.hidden = isNote;
    // ⚠️ `textContent`, so somebody's own address is never markup. The
    // whole of it in the tooltip, because the line itself is one
    // ellipsised row in a 480px panel.
    shown.textContent = href;
    shown.setAttribute('title', href);
  }

  pop.hidden = false;
  // ⚠️ FIXER ROUND — DEFECT 1. THIS CALL IS NEW — see `openLink()`'s own
  // note on the identical addition, and `syncExpanded()`'s own on why a
  // press ON a link counts the same as a press on an `[aria-haspopup]`
  // button.
  syncExpanded(box);
  placeMenu(box, pop, anchor.getBoundingClientRect
    ? anchor.getBoundingClientRect()
    : null);
}

/**
 * Put the popover away, and forget which link it was about.
 *
 * @param box
 */
function closeLinkMenu(box: Element): void {
  // [data-rich-link-menu] is the popover Blade renders alongside every box.
  const pop = box.querySelector('[data-rich-link-menu]') as HTMLElement | null;
  const input = box.querySelector('[data-rich-input]');
  const marked = markedLink(input);

  if (pop) {
    pop.hidden = true;
  }

  if (marked) {
    marked.removeAttribute('data-rich-link-at');
  }

  // ⚠️ FIXER ROUND — DEFECT 1. Unconditional, the same idiom closeLink()
  // just above and closeInsert() both follow.
  syncExpanded(box);
}

/**
 * Take the link off the words the popover is about, keeping the words.
 *
 * ⚠️ THROUGH applyLink(), which is the one place that knows unlinking is
 * `unlink` and not a replacement — see its own note. The popover only has
 * to say which anchor is meant, and it says it the way the panel does.
 *
 * @param box
 * @param input
 * @param anchor
 */
function removeLink(box: Element, input: Element, anchor: Element): void {
  dropTarget(box);
  anchor.setAttribute('data-rich-link-target', '');
  applyLink(box, input, true);
}

/**
 * Make the link the panel describes, or take an existing one off.
 *
 * ⚠️ THE ADDRESS GOES THROUGH `safeHref` FIRST, which is the same rule
 * TaskMarkdown applies when it renders. A `javascript:` href written here
 * would be dropped on the way back anyway — refusing it now is what stops
 * the box showing, for one session, a link the stored document does not
 * have.
 *
 * @param box
 * @param input
 * @param remove True to unlink rather than link.
 */
function applyLink(box: Element, input: Element, remove: boolean): void {
  // [data-rich-link] is the panel Blade renders alongside every box.
  const panel = box.querySelector('[data-rich-link]') as HTMLElement | null;
  const marker = input.querySelector('[data-rich-link-target]');

  if (!panel) {
    return;
  }

  // The panel's own markup always includes these two fields.
  const words = String((panel.querySelector('[data-rich-link-text]') as HTMLInputElement).value || '');
  const href = safeHref(
    String((panel.querySelector('[data-rich-link-url]') as HTMLInputElement).value || '')
  );

  panel.hidden = true;

  if (!marker) {
    (input as HTMLElement).focus();

    return;
  }

  // ⚠️ REMOVE IS NOT CANCEL, and dropTarget() alone is Cancel: on an
  // existing link that only takes the marker attribute back off, which
  // left the link exactly where it was. Removing means unwrapping the
  // anchor and keeping its words.
  if (remove) {
    (input as HTMLElement).focus();

    if (tagName(marker) === 'a') {
      marker.removeAttribute('data-rich-link-target');

      // ⚠️ `unlink`, THE COMMAND MADE FOR THIS. Replacing the anchor
      // with its own contents does not work — `insertHTML` keeps the
      // formatting of what it replaces, so the words came back inside
      // the very link they were being taken out of and Remove looked
      // like it had done nothing.
      if (selectNode(marker)) {
        document.execCommand('unlink', false, null as unknown as string);
      }
    } else {
      dropTarget(box);
    }

    mirror(input, false);

    return;
  }

  // ⚠️ AN EMPTY OR REFUSED ADDRESS LEAVES THE PROSE ALONE. It is the one
  // answer the old `window.prompt` could not tell apart from Cancel, and
  // a link to nowhere is worse than no link.
  if (href === '') {
    dropTarget(box);
    (input as HTMLElement).focus();
    mirror(input, false);

    return;
  }

  (input as HTMLElement).focus();

  // ⚠️ THE MARKER IS REPLACED THROUGH THE BROWSER'S OWN COMMAND, so the
  // link can be undone. `escaped()` because these are somebody's own
  // words typed into a field, and `safeHref` has already ruled on the
  // address. An empty text field means the address IS the words, which is
  // what a bare URL pasted into prose already looks like.
  if (selectNode(marker)) {
    insertHtml(
      '<a href="' + escaped(href) + '">'
      + escaped(words.trim() === '' ? href : words)
      + '</a>'
    );
  }

  mirror(input, false);
}

// ------------------------------------------------------------ sub-tasks
/**
 * Ask the page to make a sub-task out of the highlighted words.
 *
 * ⚠️ THE PROSE IS NOT TOUCHED. Asana's button reads the selection and makes
 * a piece of work from it; the sentence it came from is still the sentence,
 * because a description that lost its words every time somebody made a task
 * out of one would be a description nobody could plan in.
 *
 * ⚠️ AN EVENT, AGAIN. Only the page knows which task is the parent.
 *
 * @param box
 * @param input
 */
function askForSubtask(box: Element, input: Element): void {
  // ⚠️ ONLY WHERE THE BAR OFFERS IT. The shortcut was wired on every box,
  // so ⌘⇧Return in a comment swallowed the keystroke and dispatched to
  // nobody — a silent shortcut, which is the failure the bar's tooltips
  // are written to avoid. The button's presence is the same condition the
  // page uses to decide whether to listen.
  if (!box.querySelector('[data-rich-subtask]')) {
    return;
  }

  const selection = window.getSelection()!;
  const words = selection && !selection.isCollapsed && boxOf(selection.anchorNode) === input
    ? String(selection.toString()).trim().replace(/\s+/g, ' ')
    : '';

  box.dispatchEvent(new CustomEvent('tasks:rich-subtask', {
    // Trimmed to what a title column holds. The server refuses a longer
    // one anyway; cutting here is what makes the refusal impossible
    // rather than something to explain.
    detail: { title: words.slice(0, 255) }
  }));
}

/**
 * Whether anything is standing over this box's prose.
 *
 * @param box
 */
function panelsOpen(box: Element): boolean {
  const menu = menuOf(box);
  const link = box.querySelector('[data-rich-link]');
  const about = box.querySelector('[data-rich-link-menu]');
  const grid = box.querySelector('[data-rich-emoji-grid]');
  const pop = box.querySelector('[data-rich-pop]');

  // `[data-rich-*]` panels are toggled through `.hidden`, an HTMLElement
  // property; `menuOf` and `querySelector` only promise Element.
  return !!(box.querySelector('[data-mention-menu]')
    || (menu && !(menu as HTMLElement).hidden)
    || (link && !(link as HTMLElement).hidden)
    || (about && !(about as HTMLElement).hidden)
    || (grid && !(grid as HTMLElement).hidden)
    || (pop && !(pop as HTMLElement).hidden));
}

/**
 * Put every panel away, whichever one is open.
 *
 * ⚠️ A PRESS IN THE PROSE COUNTS, not only a press outside the box. The
 * menus used to survive a click back into the text they were standing over,
 * so carrying on typing meant dismissing them first — and the only way to
 * do that was to click somewhere else entirely.
 *
 * @param box
 * @returns Whether there was anything to close.
 */
function dismissPanels(box: Element): boolean {
  const was = panelsOpen(box);

  showPopover(box, null);
  closeEmoji(box);
  closeInsert(box);
  closeMentions(box);
  closeLink(box);
  closeLinkMenu(box);

  return was;
}

/**
 * Whether the shortcut glyphs should be Apple's.
 */
function onApple(): boolean {
  // The `|| {}` guards an environment with no navigator; window.navigator is
  // always present in lib.dom's types, so the fallback needs a cast to let
  // `.platform`/`.userAgent` read through it exactly as the original did.
  const navigator = (window.navigator || {}) as Navigator;

  return /Mac|iPhone|iPad|iPod/.test(String(navigator.platform || navigator.userAgent || ''));
}

/**
 * Turn `mod+shift+X` into the keys a reader of THIS machine would press.
 *
 * ⚠️ THE SERVER CANNOT KNOW WHICH. A tooltip that says ⌘ on Windows names
 * a key the keyboard does not have, so the markup carries the shape and
 * this picks the glyphs.
 *
 * @param spec
 */
/**
 * The keys whose DOM names are not what a reader presses.
 *
 * ⚠️ EVERY OTHER SHORTCUT HERE IS ONE CHARACTER — B, I, K, 7, 8, 9 — so
 * uppercasing the name was enough until a block move arrived and advertised
 * itself as `⌘⇧ARROWUP`, an identifier in three locales.
 */
const KEY_GLYPHS: Record<string, string> = {
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  enter: '↵',
  escape: 'Esc'
};

function shortcutLabel(spec: string): string {
  const parts = String(spec || '').split('+');
  const key = parts.pop();
  const apple = onApple();
  const keys = parts.map(function (part) {
    if (part === 'mod') {
      return apple ? '\u2318' : 'Ctrl';
    }

    if (part === 'shift') {
      return apple ? '\u21E7' : 'Shift';
    }

    if (part === 'alt') {
      return apple ? '\u2325' : 'Alt';
    }

    return part;
  });

  keys.push(KEY_GLYPHS[String(key).toLowerCase()] || String(key).toUpperCase());

  // Apple writes them joined; everybody else joins them with a plus.
  return apple ? keys.join('') : keys.join('+');
}

/**
 * Give every button in a bar its tooltip, shortcut and all.
 *
 * ⚠️ SET FROM HERE, because only the browser knows whether the reader is on a
 * Mac. `data-tip` is read on hover (`web/tooltip.ts`), so writing it late is fine.
 *
 * @param box
 */
function labelButtons(box: Element): void {
  Array.prototype.forEach.call(box.querySelectorAll('[data-rich-tip]'), function (button: Element) {
    // ⚠️ NO TOOLTIP ON A CONTROL THAT OPENS A PANEL OVER ITSELF, which
    // is the product's existing rule — see the board-add button. The tooltip
    // puts its bubble immediately above the button, which is exactly
    // where the formatting popover and the emoji grid appear: the press
    // that opened the formatting row was answered with a grey box over
    // its first two buttons. `aria-label` names them either way.
    if (button.getAttribute('aria-haspopup') === 'true') {
      return;
    }

    const tip = button.getAttribute('data-rich-tip') || '';
    const key = button.getAttribute('data-rich-key');
    button.setAttribute('data-tip', key ? tip + ' \u00B7 ' + shortcutLabel(key) : tip);
    button.setAttribute('data-tip-delay', '400');
  });
}

/**
 * Show or hide one of the bar's popovers, and close the others.
 *
 * ⚠️ ONE OPEN AT A TIME. The formatting popover and the emoji grid come out
 * of the same corner of a 480px panel; two of them at once cover the box
 * they are formatting.
 *
 * @param box
 * @param panel The one to show, or null to close everything.
 */
function showPopover(box: Element, panel: Element | null): void {
  Array.prototype.forEach.call(box.querySelectorAll('[data-rich-pop]'), function (other: Element) {
    if (other === panel) {
      return;
    }

    // `[data-rich-pop]` panels are toggled through `.hidden`, an
    // HTMLElement property; querySelectorAll only promises Element.
    (other as HTMLElement).hidden = true;

    const owner = other.parentNode ? other.parentNode.querySelector('[aria-haspopup]') : null;

    if (owner) {
      owner.setAttribute('aria-expanded', 'false');
    }
  });

  if (!panel) {
    return;
  }

  // Same cast as above: the popover panel is a hidden-toggled element.
  (panel as HTMLElement).hidden = !(panel as HTMLElement).hidden;

  const button = panel.parentNode ? panel.parentNode.querySelector('[aria-haspopup]') : null;

  if (button) {
    button.setAttribute('aria-expanded', (panel as HTMLElement).hidden ? 'false' : 'true');
  }
}

/**
 * The selection, where it is inside this box's prose and is not a caret.
 *
 * ⚠️ BOTH ENDS, NOT ONE. A drag that started in the note and ended in the
 * page around it has an anchor this box owns and a focus it does not, and
 * formatting buttons drawn over THAT selection act on half of something.
 *
 * @param input
 */
function wordsPicked(input: Element): Range | null {
  const selection = window.getSelection ? window.getSelection() : null;

  if (!selection || selection.isCollapsed || !selection.rangeCount || !input.contains) {
    return null;
  }

  if (!input.contains(selection.anchorNode) || !input.contains(selection.focusNode)) {
    return null;
  }

  const range = selection.getRangeAt(0);

  return range && !range.collapsed ? range : null;
}

/**
 * Put the format popover over the words it is about.
 *
 * ⚠️ ABOVE THE FIRST LINE OF THE SELECTION, AND BELOW IT WHERE THERE IS NO
 * ROOM. A popover under a selection covers the next paragraph, which is the
 * one thing the reader is comparing these words against; above it covers
 * prose they have already read.
 *
 * ⚠️ IT FAILS SOFT, the rule every placement in this file follows: a stubbed
 * DOM, a selection that cannot be measured or a box with no rectangle leaves
 * the popover where the sheet put it rather than taking the popover away.
 *
 * @param box
 * @param input The prose, whose top edge the popover may not
 *        climb out of — see the flip below.
 * @param bubble
 * @param range
 */
function placeBubble(box: Element, input: Element, bubble: HTMLElement, range: Range): void {
  try {
    if (!box.getBoundingClientRect || !range.getClientRects) {
      return;
    }

    const rects = range.getClientRects();
    const at = rects && rects.length ? rects[0] : range.getBoundingClientRect();

    if (!at || (!at.height && !at.top)) {
      return;
    }

    const boxAt = box.getBoundingClientRect();
    // ⚠️ MEASURED WHILE IT IS SHOWN. `offsetWidth` on a `hidden` element
    // is 0 — the caller unhides first, which is the order every panel
    // here already uses.
    const wide = bubble.offsetWidth || 0;
    const tall = bubble.offsetHeight || 0;
    let top = at.top - boxAt.top - tall - 8;

    // ⚠️ IT MAY NOT CLIMB OUT OF THE PROSE. Above is the right side of a
    // selection — it covers words already read rather than the ones
    // being compared — but only while there ARE words above it: on a
    // post-it the first line sits directly under the title bar, and a
    // popover placed above it covered the note's own name, its close
    // button and the bar it is dragged by. Off the top of the prose
    // means below the selection instead.
    const proseTop = input.getBoundingClientRect
      ? input.getBoundingClientRect().top
      : 0;

    if (at.top - tall - 8 < proseTop || at.top - tall - 8 < 0) {
      top = at.bottom - boxAt.top + 8;
    }

    const room = Math.max(4, (box.clientWidth || 0) - wide - 4);
    const left = at.left + (at.width / 2) - (wide / 2) - boxAt.left;

    // ⚠️ IT MAY LEAVE THE BOX AT THE TOP, and it has to: a selection on
    // the FIRST line has nothing above it inside the box, and clamping
    // to 0 drew the popover over the very words it is about. It is a
    // popover — the same licence the link panel takes — and the flip to
    // below above is what keeps it inside the WINDOW.
    bubble.style.top = top + 'px';
    bubble.style.left = Math.max(4, Math.min(left, room)) + 'px';
  } catch (error) {
    // See above: the sheet's placement stands.
  }
}

/**
 * Show the format popover over a selection, or put it away.
 *
 * @param box
 * @param input
 * @param [suppress] Hide it whatever the selection is — while a
 *        drag is still under way, and while a panel of the box's own is
 *        standing over the same prose.
 */
function syncBubble(box: Element, input: Element, suppress?: boolean): void {
  // `[data-rich-bubble]` is the popover element; `.hidden`/`.style` need
  // HTMLElement even though querySelector only promises Element.
  const bubble = box.querySelector('[data-rich-bubble]') as HTMLElement | null;

  if (!bubble) {
    return;
  }

  const range = input.getAttribute('contenteditable') === 'true' && !suppress
    ? wordsPicked(input)
    : null;

  if (!range) {
    bubble.hidden = true;

    return;
  }

  bubble.hidden = false;
  placeBubble(box, input, bubble, range);
}

/**
 * The one block a handle in the margin would move.
 *
 * ⚠️ A BLOCK MOVES AMONG ITS SIBLINGS, and that one rule is what keeps the
 * markup valid. The caret inside a list item means the ITEM — it moves
 * within its list, where it is legal — and anywhere else it means the
 * top-level block, which moves among the prose's own children. Lifting an
 * item out of its list, or a paragraph into one, is a different act with a
 * different name, and neither is what dragging a line up one place means.
 *
 * @param input
 */
function liftable(input: Element): Element | null {
  const node = caretNode();

  if (!node || !input.contains || !input.contains(node)) {
    return null;
  }

  const item = itemAround(node, input);

  // A list of one has nothing to move past, so the list itself is the
  // block — otherwise the handle would be inert on a single bullet.
  if (item && item.parentNode && item.parentNode.children.length > 1) {
    return item;
  }

  let current: Node | null = node;

  while (current && current.parentNode && current.parentNode !== input) {
    // `.parentNode` is typed through the `ParentNode` mixin, which shares no
    // members with `Node` in lib.dom even though the same object satisfies
    // both at runtime.
    current = current.parentNode as unknown as Node;
  }

  // The loop only stops on one of the box's direct children, which are
  // always Elements — never the text node the walk may have started from.
  return current && current.parentNode === input ? current as Element : null;
}

/**
 * Start a fresh line under the one the caret is on, and stand in it.
 *
 * ⚠️ AN EMPTY LINE IS THE ONE ALREADY THERE. Pressing `+` on a blank
 * paragraph and getting a second blank paragraph is the button counting to
 * two — the reader asked for somewhere to put a block and is already in one.
 *
 * ⚠️ AND THE NEW LINE IS THE SAME KIND OF SIBLING. Inside a list that means
 * another item, because a `<p>` between two `<li>`s is not markup — see
 * liftable() for the rule this shares.
 *
 * @param input
 * @param [after] Open the line under THIS block — the one the
 *        pointer is beside — rather than under the caret's.
 */
function openLineBelow(input: Element, after?: Element | null): void {
  let block = after || liftable(input);

  if (!block || !block.parentNode || !input.contains(block)) {
    return;
  }

  // ⚠️ A LIST IS NOT A BLOCK TO PUT A PARAGRAPH AFTER. `liftable()` and
  // `blockUnder()` both answer with the `<ul>` when it holds ONE item —
  // there is nothing to move a lone bullet past — so a `+` on a one-line
  // list used to emit a `<p>` after the list where a two-line list
  // correctly gained a second `<li>`. The anchor is the item, whichever
  // way the block was chosen.
  if (tagName(block) === 'ul' || tagName(block) === 'ol') {
    const inside = itemAround(caretNode(), input);

    block = (inside && block.contains(inside))
      ? inside
      : block.lastElementChild || block;
  }

  // ⚠️ AN EMPTY LINE IS THE ONE ALREADY THERE, and the caret goes to it.
  // Returning without moving the caret let the PICK act on whatever line
  // the caret had been left in — so a `+` pressed beside a blank line put
  // its heading three paragraphs away. A rule is never "empty": `<hr>`
  // has no text and no caret, so it always gets a line of its own.
  if (tagName(block) !== 'hr' && !String(block.textContent || '').trim()) {
    caretInto(block);

    return;
  }

  const line = document.createElement(tagName(block) === 'li' ? 'li' : 'p');

  // A block with nothing in it has no height and nowhere to put a caret;
  // the browser drops the `<br>` again as soon as text arrives.
  line.appendChild(document.createElement('br'));
  // `block` here is always attached — either the `<li>` `itemAround` found
  // (already inside the list) or `lastElementChild`/the list itself — but
  // `.parentNode`'s `ParentNode` type carries no `insertBefore`, though the
  // same object does at runtime.
  (block.parentNode as unknown as Node).insertBefore(line, block.nextSibling);
  caretInto(line);
}

/**
 * Put the caret at the start of one block.
 *
 * ⚠️ NOT `standIn`, WHICH THIS FILE ALREADY HAS at the top — see the note on
 * dropBand() for what a second declaration of an existing name does here.
 *
 * @param line
 */
function caretInto(line: Element): void {
  try {
    const range = document.createRange();
    const selection = window.getSelection()!;

    range.setStart(line, 0);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch (error) {
    // The line is there either way; the caret stays where it was, which
    // is the behaviour this replaced rather than a broken one.
  }
}

/**
 * Do something to the prose and leave the caret where it was.
 *
 * ⚠️ MOVING A NODE DOES NOT CARRY THE CARET WITH IT. Measured: after an
 * `insertBefore` of the block the caret was in, the selection's anchor is
 * the CONTENTEDITABLE itself — so a second move found no block to move, the
 * margin's controls jumped to the first line, and the reader's place in the
 * sentence was gone. The nodes themselves survive a move; the range is what
 * has to be made again.
 *
 * @param input
 * @param work
 * @returns Whatever `work` answered.
 */
function carrying<T>(input: Element, work: () => T): T {
  const selection = window.getSelection ? window.getSelection() : null;
  const spot = selection && selection.rangeCount
    ? {
      node: selection.getRangeAt(0).startContainer,
      at: selection.getRangeAt(0).startOffset
    }
    : null;
  const answer = work();

  if (!selection || !spot || !spot.node || !input.contains || !input.contains(spot.node)) {
    return answer;
  }

  try {
    const range = document.createRange();
    // nodeType 3 is TEXT_NODE, a CharacterData with `.length`; lib.dom
    // doesn't narrow `Node` to `CharacterData` from the numeric check.
    const length = spot.node.nodeType === 3
      ? (spot.node as CharacterData).length
      : spot.node.childNodes.length;

    range.setStart(spot.node, Math.min(spot.at, length));
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch (error) {
    // A node the browser will not take a range in leaves the selection
    // wherever the move put it, which is what happened before this.
  }

  return answer;
}

/**
 * The prose element, carrying the move-log expando this function reads and
 * writes. `tasksMoves` is written only by this module — nowhere else in the
 * program touches it — so a plain `Element` that may or may not carry it is
 * an honest description of the runtime shape.
 */
interface InputWithMoves extends Element {
  tasksMoves?: MoveLog;
}

/**
 * What this box has moved, and where each block came from.
 *
 * ⚠️ THE BROWSER RECORDS `execCommand`, AND A MOVE IS NOT ONE. There is no
 * command for "put this node over there", so a drag or a ⌘⇧↑ was invisible
 * to the native undo stack: ⌘Z did nothing, or — worse — undid the edit
 * BEFORE the move and left the reader looking at prose in an order nobody
 * had ever asked for. This is the second stack, the one that knows about
 * moves, kept on the box's own prose so two editors on a page keep their
 * own.
 *
 * ⚠️ AND `edits` IS HOW THE TWO STACKS INTERLEAVE. It counts the native
 * edits this box has seen; a move remembers the count it happened at, and
 * ⌘Z claims a move only while nothing has been typed since — otherwise the
 * key belongs to the browser, whose own step is the more recent one. A
 * native undo we let through decrements it, so the move becomes claimable
 * again once the typing above it has been taken back. It is an
 * approximation of a stack the browser will not show us: `input` events are
 * counted one apiece where the browser may coalesce a run of them into a
 * single step, so a long typing run undone in one press can leave a move
 * stranded below it — never undone WRONGLY, just not offered.
 *
 * @param input
 */
function moveLog(input: InputWithMoves): MoveLog {
  if (!input.tasksMoves) {
    input.tasksMoves = { edits: 0, done: [], undone: [] };
  }

  return input.tasksMoves;
}

/**
 * Count one edit the browser made itself.
 *
 * @param input
 */
function noteEdit(input: Element): void {
  const log = moveLog(input);

  log.edits++;
  // A new edit forks the branch: what was undone can no longer be redone
  // into prose that has moved on. The same rule every undo stack keeps.
  log.undone.length = 0;
}

/**
 * Write a move down, so it can be taken back.
 *
 * @param input
 * @param block The block that moved.
 * @param back What it used to sit before.
 */
function recordMove(input: Element, block: Element, back: Node | null): void {
  const log = moveLog(input);

  log.done.push({
    block: block,
    parent: block.parentNode,
    back: back,
    forth: block.nextSibling,
    at: log.edits
  });
  log.undone.length = 0;
}

/**
 * Whether a written-down move can still be carried out.
 *
 * ⚠️ THE NODES MAY BE GONE. `fill()` replaces the whole of the prose, and a
 * step naming blocks from before that is a step whose `insertBefore` would
 * throw or, worse, re-attach a detached paragraph.
 *
 * @param input
 * @param step
 * @param where
 */
function stepStands(input: Element, step: MoveStep, where: Node | null): boolean {
  // `block`/`parent` are written by `recordMove` above as Element/Node;
  // `MoveStep` only types `at` — the rest comes through its index signature.
  if (!step || !input.contains(step.block as Node) || !input.contains(step.parent as Node)) {
    return false;
  }

  return where === null || (where && input.contains(where) && where.parentNode === step.parent);
}

/**
 * Whose key this is: the move stack's, or the browser's.
 *
 * ⚠️ THE WHOLE INTERLEAVING RULE, in one place and with no DOM in it — the
 * part of this worth testing. A move is claimable only while it is the
 * NEWEST edit in the box: type after it and ⌘Z belongs to the browser,
 * whose step is more recent, and letting that one through counts back down
 * so the move is offered again once the typing above it has gone.
 *
 * @param log
 * @param forward Redo rather than undo.
 * @returns 'undo', 'redo' or 'native'.
 */
export function moveClaim(log: MoveLog | null, forward: boolean): 'native' | 'undo' | 'redo' {
  if (!log) {
    return 'native';
  }

  const stack = forward ? log.undone : log.done;
  const step = stack[stack.length - 1];

  if (!step || step.at !== log.edits) {
    return 'native';
  }

  return forward ? 'redo' : 'undo';
}

/**
 * Put the last move back, if the last edit was that move.
 *
 * @param input
 * @returns Whether anything was undone.
 */
function undoMove(input: Element): boolean {
  const log = moveLog(input);

  if (moveClaim(log, false) !== 'undo') {
    return false;
  }

  const step = log.done[log.done.length - 1];

  log.done.pop();

  if (!stepStands(input, step, step.back as Node | null)) {
    return false;
  }

  carrying(input, function () {
    (step.parent as Node).insertBefore(step.block as Node, step.back as Node | null);
  });

  log.undone.push(step);

  return true;
}

/**
 * Do the last undone move again.
 *
 * @param input
 * @returns Whether anything was redone.
 */
function redoMove(input: Element): boolean {
  const log = moveLog(input);

  if (moveClaim(log, true) !== 'redo') {
    return false;
  }

  const step = log.undone[log.undone.length - 1];

  log.undone.pop();

  if (!stepStands(input, step, step.forth as Node | null)) {
    return false;
  }

  carrying(input, function () {
    (step.parent as Node).insertBefore(step.block as Node, step.forth as Node | null);
  });

  log.done.push(step);

  return true;
}

/**
 * Move one block past the sibling above or below it.
 *
 * ⚠️ IT IS NOT ON THE UNDO STACK, and that is a real limit rather than an
 * oversight: `execCommand` is what the browser records, and there is no
 * command for "move this node". Undoing a move means moving it back, which
 * is the same gesture again — and the alternative, re-writing the whole
 * prose through `insertHTML` to buy one undo step, would drop every caret
 * and every checkbox state in the box.
 *
 * @param input
 * @param step -1 for up, 1 for down.
 * @returns Whether anything moved.
 */
function moveBlock(input: Element, step: number): boolean {
  const block = liftable(input);

  if (!block || !block.parentNode) {
    return false;
  }

  // `children` is an HTMLCollection of Element; `Array.prototype.slice.call`
  // is untyped (`any`) in lib.es5, so the real element type is asserted here.
  const kin = Array.prototype.slice.call(block.parentNode.children) as Element[];
  const at = kin.indexOf(block);
  const to = at + step;

  if (at === -1 || to < 0 || to >= kin.length) {
    return false;
  }

  const back = block.nextSibling;

  carrying(input, function () {
    if (step < 0) {
      // `block.parentNode` was checked non-null above; that narrowing does
      // not reach into this closure, and `ParentNode` carries no
      // `insertBefore` even where it does — the same object has it at
      // runtime either way.
      (block.parentNode as unknown as Node).insertBefore(block, kin[to]);
    } else {
      (block.parentNode as unknown as Node).insertBefore(block, kin[to].nextSibling);
    }
  });

  // Written down before anything else can move: undo is the same
  // `insertBefore` with the sibling it used to sit before.
  recordMove(input, block, back);

  return true;
}
/**
 * Which of these elements a height is about.
 *
 * ⚠️ NEAREST, NOT INSIDE, AND A RULE IS WHY. `<hr>` measures ONE PIXEL tall
 * — its `.8rem` margins are not in the rectangle — so a band test that
 * demanded the pointer be between its top and its bottom made a divider a
 * one-pixel target: the handle was drawn for it and could not be reached,
 * and nothing could be dropped on it either. Nearest-by-distance hands the
 * whitespace around a block to that block, which is where a reader already
 * thinks the gap belongs.
 *
 * @param kin
 * @param y
 */
function nearestTo(kin: Element[], y: number): Element | null {
  let best: Element | null = null;
  let away: number | null = null;

  for (let at = 0; at < kin.length; at++) {
    if (!kin[at].getBoundingClientRect) {
      continue;
    }

    const band = kin[at].getBoundingClientRect();
    let gap = 0;

    if (y < band.top) {
      gap = band.top - y;
    } else if (y > band.bottom) {
      gap = y - band.bottom;
    }

    if (away === null || gap < away) {
      away = gap;
      best = kin[at];
    }
  }

  return best;
}

/**
 * Which sibling the pointer is level with, and which side of it.
 *
 * ⚠️ NOT `dropTarget`, WHICH THIS FILE ALREADY HAS. That one (see above)
 * takes the link popover's marker span back out, and a second function
 * declaration of the same name in the same scope does not shadow it inside
 * a block — it REPLACES it for every caller in the file. Named that way for
 * two commits, it silently broke Cancel and Remove on ⌘K everywhere in the
 * product, and the minifier dead-code-eliminated the unwrapper outright.
 *
 * ⚠️ THE HEIGHT ONLY, NEVER `elementFromPoint`. The handle is in the left
 * GUTTER, so the pointer holding it is over the box's padding for the whole
 * drag and never over a paragraph at all — a hit test answered "the
 * contenteditable itself" every time and the block never moved. What the
 * gesture means is a height, so a height is what is asked.
 *
 * ⚠️ AND PAST EITHER END COUNTS. Dragging above the first block or below the
 * last is how a line is moved to the top or the bottom, and a band test that
 * only matched the blocks themselves left both ends unreachable — the
 * pointer runs out of prose before it runs out of intent.
 *
 * @param block The block being dragged.
 * @param y
 */
function dropBand(block: Element, y: number): { over: Element; after: boolean } | null {
  // The block is always a child of the contenteditable while it can be
  // dragged, so it always has a parent to compare it against.
  const kin: Element[] = Array.prototype.slice.call(block.parentNode!.children).filter(function (one: Element) {
    return one !== block && one.getBoundingClientRect;
  });

  if (!kin.length) {
    return null;
  }

  const first = kin[0].getBoundingClientRect();
  const last = kin[kin.length - 1].getBoundingClientRect();

  if (y < first.top) {
    return { over: kin[0], after: false };
  }

  if (y > last.bottom) {
    return { over: kin[kin.length - 1], after: true };
  }

  const over = nearestTo(kin, y);

  if (!over) {
    return null;
  }

  const band = over.getBoundingClientRect();

  return { over: over, after: y > band.top + (band.height / 2) };
}

/**
 * Put the margin's controls beside the line the caret is on.
 *
 * ⚠️ THEY FOLLOW THE CARET AND NOT THE POINTER. Notion hangs its handles off
 * whichever block is hovered, which needs a hit test on every mouse move and
 * answers about a line nobody is writing; the caret is where the next block
 * would be inserted and which line "move this one" is about.
 *
 * ⚠️ AND THEY ARE TAKEN AWAY WHEN THE LINE IS NOT IN VIEW. The prose scrolls
 * inside the box while these are positioned against the box, so a caret
 * scrolled out of sight would otherwise leave them pinned to an edge, beside
 * a line that is no longer there.
 *
 * ⚠️ AND NEVER DURING A LIFT. The handle is under the pointer for as long as
 * a block is being dragged by it; re-placing it against the caret mid-drag
 * would walk it out from under the finger holding it.
 *
 * ⚠️ THE POINTER OWNS THE MARGIN, and nothing else does. It used to fall
 * back to the caret's line, which is how Notion's margin does NOT work and
 * how it read: two controls standing in the gutter of a note nobody was
 * pointing at, beside a line chosen by a caret the reader had left there
 * minutes ago, and still there once the pointer was on the other side of
 * the screen. No block under the pointer means no margin. The keyboard's
 * own way in is ⌘⇧↑/↓ and `/`, neither of which needs a button.
 *
 * @param box
 * @param input
 * @param block The block the pointer is over, or null for
 *        "the pointer is not on the prose".
 */
function placeGutter(box: Element, input: Element, block: Element | null): void {
  const marks = box.querySelectorAll<HTMLElement>('[data-rich-plus], [data-rich-move]');

  if (!marks.length || box.hasAttribute('data-rich-lifting')) {
    return;
  }

  /**
   * @param on
   */
  const showing = function (on: boolean): void {
    Array.prototype.forEach.call(marks, function (mark: HTMLElement) {
      mark.hidden = !on;
    });
  };

  try {
    if (input.getAttribute('contenteditable') !== 'true'
      || !block
      || !block.getBoundingClientRect
      || !box.getBoundingClientRect) {
      showing(false);

      return;
    }

    const at = block.getBoundingClientRect();

    if (!at.height && !at.top) {
      showing(false);

      return;
    }

    const inputAt = input.getBoundingClientRect();

    // The prose scrolls inside the box; a line scrolled out of sight is
    // one whose margin would stand beside nothing.
    if (at.bottom < inputAt.top || at.top > inputAt.bottom) {
      showing(false);

      return;
    }

    const boxAt = box.getBoundingClientRect();

    showing(true);

    // ⚠️ CENTRED ON THE FIRST LINE, not aligned to the top. A paragraph
    // and a heading are a line tall and this comes out where the top
    // rule always put it; a DIVIDER is a couple of pixels, and a handle
    // hung off the top of one sat beside the gap above it instead of
    // beside the rule it moves.
    Array.prototype.forEach.call(marks, function (mark: HTMLElement) {
      const tall = mark.offsetHeight || 22;

      mark.style.top = (at.top - boxAt.top
        + (Math.min(at.height, 24) / 2) - (tall / 2)) + 'px';
    });
  } catch (error) {
    showing(false);
  }
}

/**
 * Drag one block past its siblings by the handle in the margin.
 *
 * ⚠️ IT MOVES AS IT GOES, rather than drawing a line and moving on release.
 * A drop indicator is a second thing to draw, to place and to take away —
 * and the prose IS the indicator: the block is reordered under the pointer,
 * so what the reader sees during the drag is exactly what they will have.
 *
 * ⚠️ THE CARET GOES WITH IT. The block moves with the selection inside it,
 * which is what keeps the margin's controls beside the line that was
 * lifted once the drag is over.
 *
 * @param box
 * @param input
 * @param handle
 * @param chosen Which block the handle is
 *        currently beside — the one the pointer is over, or the caret's.
 * @param refresh Put the margin back where the pointer
 *        is. ⚠️ NOT `placeGutter(box, input)`: that signature wants the
 *        block as its third argument and hides the margin without one, so
 *        the grip vanished from under the hand that had just dropped a line
 *        and the same block could not be dragged twice.
 */
function wireLift(box: Element, input: Element, handle: HTMLElement, chosen: () => Element | null, refresh: () => void): void {
  let lifted: Element | null = null;
  let landing: { over: Element; after: boolean } | null = null;

  /**
   * Draw the line where the block would land.
   *
   * ⚠️ A LINE, NOT A LIVE REORDER. Notion shows "a slim horizontal line
   * that updates in real time as you move" and moves the block on
   * release; reordering the prose under the pointer instead made every
   * paragraph in the note jump as it was passed, on a post-it that is
   * four lines tall.
   *
   * @param at
   */
  const showLanding = function (at: { over: Element; after: boolean } | null): void {
    const line = box.querySelector<HTMLElement>('[data-rich-drop]');

    landing = at;

    if (!line) {
      return;
    }

    if (!at) {
      line.hidden = true;

      return;
    }

    try {
      const edge = at.over.getBoundingClientRect();
      const boxAt = box.getBoundingClientRect();
      const proseAt = input.getBoundingClientRect();

      line.hidden = false;
      line.style.top = ((at.after ? edge.bottom : edge.top) - boxAt.top) + 'px';
      line.style.left = (proseAt.left - boxAt.left) + 'px';
      line.style.width = proseAt.width + 'px';
    } catch (error) {
      line.hidden = true;
    }
  };

  handle.addEventListener('pointerdown', function (event: PointerEvent): void {
    if (event.button !== 0 || input.getAttribute('contenteditable') !== 'true') {
      return;
    }

    lifted = chosen();

    if (!lifted) {
      return;
    }

    // ⚠️ THE PRESS MUST NOT MOVE FOCUS — the caret in the box is what
    // says WHICH block this is about, and a blur in the drawer is also
    // a save. KEEPS_FOCUS covers the mousedown; this covers the pointer
    // event that arrives before it.
    event.preventDefault();
    box.setAttribute('data-rich-lifting', '');
    lifted.classList.add('is-lifting');

    try {
      if (handle.setPointerCapture) {
        handle.setPointerCapture(event.pointerId);
      }
    } catch (error) {
      // A pointer the browser no longer considers active — the drag
      // still works, it just stops tracking once the pointer leaves
      // the handle, which is better than throwing out of the press.
    }
  });

  handle.addEventListener('pointermove', function (event: PointerEvent): void {
    if (!lifted || !lifted.parentNode) {
      return;
    }

    showLanding(dropBand(lifted, event.clientY));
  });

  /**
   * @param event
   */
  const drop = function (event: PointerEvent): void {
    if (!lifted) {
      return;
    }

    // ⚠️ THE MOVE HAPPENS HERE, once, on release. Everything before
    // this was the line saying where it would go.
    if (landing && landing.over !== lifted && lifted.parentNode) {
      const block = lifted;
      const at = landing;
      const back = block.nextSibling;

      carrying(input, function (): void {
        // lifted.parentNode was checked truthy above, before this
        // reference was renamed to block.
        block.parentNode!.insertBefore(
          block,
          at.after ? at.over.nextSibling : at.over
        );
      });

      if (block.nextSibling !== back) {
        recordMove(input, block, back);
      }
    }

    showLanding(null);
    lifted.classList.remove('is-lifting');
    lifted = null;
    box.removeAttribute('data-rich-lifting');

    if (handle.hasPointerCapture && handle.hasPointerCapture(event.pointerId)) {
      handle.releasePointerCapture(event.pointerId);
    }

    // ⚠️ `true`, WHICH IS WHAT ASKS FOR A SAVE. A move is `insertBefore`,
    // so the browser fires no `input` event, and the press that started
    // it deliberately kept focus, so there is no blur either — the two
    // things every page in this product schedules a save from. Mirroring
    // without committing wrote the textarea and told nobody: the new
    // order survived only until the next keystroke or the next unload.
    mirror(input, true);
    refresh();
  };

  handle.addEventListener('pointerup', drop);
  handle.addEventListener('pointercancel', drop);

  // ⚠️ AND THE DOCUMENT CATCHES THE RELEASE THE HANDLE MISSES. Pointer
  // capture is what normally brings `pointerup` back to a 1.35rem button
  // the pointer has long since left — and the `catch` above accepts that
  // it can fail. Without a second listener, a failed capture left `lifted`
  // and `data-rich-lifting` set for good: the margin stops updating, the
  // block keeps its lifted highlight and the whole editor wears a
  // grabbing cursor until the page is reloaded.
  document.addEventListener('pointerup', drop);
  document.addEventListener('pointercancel', drop);
}

/**
 * Let a box go: take back what `wire()` hung off the document.
 *
 * ⚠️ FOR A SURFACE THAT DOES NOT LIVE AS LONG AS THE PAGE. The notes screen
 * is wired once and never torn down; a post-it is built from server markup,
 * wired by hand and REMOVED on close, over and over on one document — and
 * the note-shaped chrome puts three listeners on `document` per box. Without
 * this, every open/close left a set of them holding a detached editor and
 * re-measuring removed nodes on every caret move for the life of the page.
 * web/liveSave.ts's `stop()` is the same idea for the same reason.
 *
 * @param box The `[data-rich]` wrapper, or the box that holds one.
 */
export function unwire(box: Element | null): void {
  if (!box || !box.querySelector) {
    return;
  }

  const input = (box.matches && box.matches('[data-rich-input]')
    ? box
    : box.querySelector('[data-rich-input]')) as RichInput | null;

  if (!input || typeof input.tasksRichOff !== 'function') {
    return;
  }

  input.tasksRichOff();
  input.tasksRichOff = null;
}
export function wire(box: Element): void {
  // `rich-editor.blade.php` draws `[data-rich-input]` on the contenteditable
  // and on nothing else, so what this answers is that element.
  const input = box.querySelector('[data-rich-input]') as RichInput | null;

  if (!input || input.getAttribute('data-rich-wired') === '1') {
    return;
  }

  input.setAttribute('data-rich-wired', '1');

  // A box the server drew (the post-it) has its baseline from the start; a
  // box filled later is given one by fill().
  const seeded = document.getElementById(box.getAttribute('data-rich-value') as string) as HTMLTextAreaElement | null;

  if (seeded) {
    baselines.set(input, { spelled: toMarkdown(input), stored: seeded.value });
  }

  // ⚠️ WHICH BLOCK THE MARGIN IS ABOUT, and the pointer outranks the caret
  // while it is over the prose. Declared here rather than beside the
  // chrome that maintains it, because the `+` reads it too — see the
  // insert handler below. Null on every box that wears a bar instead.
  let hovered: Element | null = null;

  // Which block the `+` was pressed beside, held from the press until
  // something is chosen from the menu it opened.
  let pointed: Element | null = null;

  labelButtons(box);
  // Blade may have seeded the box with the renderer's own output, whose
  // checkboxes are disabled. In a box you can type in they are controls.
  freeChecks(input);

  // ⚠️ ENTER APPLIES AND ESCAPE CANCELS, in the link panel's own fields.
  // A panel whose only way out is the mouse is a panel that interrupts
  // the sentence being written to reach for it.
  box.addEventListener('keydown', function (event) {
    const target = event.target as unknown as MaybeClosest;

    if (!target.closest || !target.closest('[data-rich-link]')) {
      return;
    }

    // `box` is an `Element`, whose listener map does not name `keydown`, so
    // the KeyboardEvent this handler is bound for arrives typed as its base.
    if ((event as KeyboardEvent).key === 'Enter') {
      event.preventDefault();
      applyLink(box, input, false);

      return;
    }

    if ((event as KeyboardEvent).key === 'Escape') {
      event.preventDefault();
      // Same reason as above: the drawer must survive it.
      event.stopPropagation();
      closeLink(box);
      input.focus();
    }
  });

  // The formatting popover on a compact bar. `hidden` and nothing else:
  // uikit.min.css ships `[hidden] { display: none !important }`, so no
  // rule of ours has to fight a component for the same property.
  box.addEventListener('click', function (event) {
    const target = event.target as unknown as MaybeClosest;
    const opener = target.closest ? target.closest('[data-rich-formats]') : null;

    if (!opener) {
      return;
    }

    showPopover(box, box.querySelector('[data-rich-pop]'));
  });

  // ⚠️ ESCAPE CLOSES THE PANEL AND MUST NOT CLOSE THE DRAWER. UIkit's
  // offcanvas listens for it on `document`, so an unstopped Escape put a
  // menu away and shut the whole panel behind it — losing the reader's
  // place in a task they were part-way through writing about. Stopped
  // ONLY when something was actually closed: with nothing open, Escape
  // still means "shut the drawer", which is what it has always meant.
  input.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') {
      return;
    }

    if (dismissPanels(box)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  // A press in the prose puts away whatever was standing over it.
  input.addEventListener('mousedown', function () {
    dismissPanels(box);
  });

  // ── The note-shaped chrome ──────────────────────────────────────────
  //
  // ⚠️ WIRED ONLY WHERE THE PARTIAL DREW IT. Every box in the product runs
  // this file, and a `selectionchange` listener per box is a handler that
  // fires on every press anywhere in the document — so the boxes with a
  // bar of their own take none of this.
  if (box.querySelector('[data-rich-bubble], [data-rich-plus]')) {
    // ⚠️ WHILE THE BUTTON IS DOWN THERE IS NO SELECTION YET, only one
    // being made. A popover redrawn on every pixel of a drag follows
    // the pointer about and lands under it when the drag stops.
    let picking = false;

    // ⚠️ THE POINTER OUTRANKING THE CARET is what gives a DIVIDER a
    // handle — an `<hr>` cannot hold a caret, so nothing the caret knows
    // could ever name one — and it is what lets a reader move a line
    // they are not writing in without first clicking into it.
    const chosen = function (): Element | null {
      return (hovered && input.contains(hovered)) ? hovered : liftable(input);
    };

    /**
     * The block the margin is currently about, or null.
     */
    const marked = function (): Element | null {
      return hovered && input.contains(hovered) ? hovered : null;
    };

    /**
     * Whether a pointer over THIS element should keep the margin up.
     *
     * ⚠️ THE MARGIN'S OWN CONTROLS ARE NOT THE PROSE. They are absolute
     * siblings of the contenteditable, drawn over its left padding — so
     * the pointer moving from a line onto the `+` LEAVES the input, and
     * a bare `mouseleave` took the button away from under the hand
     * reaching for it. Every press then landed on the padding behind it:
     * the insert menu never opened and no block could be dragged.
     */
    const onProse = function (node: EventTarget | null): boolean {
      // What a pointer event names is a node of this document, and
      // `closest` is the script's own detect for the ones that are not
      // elements.
      const over = node as unknown as (Node & MaybeClosest) | null;

      if (!over || !over.closest) {
        return false;
      }

      return input.contains(over)
        || (box.contains(over) && !!over.closest('[data-rich-plus], [data-rich-move]'));
    };

    const refresh = function (): void {
      syncBubble(box, input, picking);
      placeGutter(box, input, marked());
    };

    /**
     * Take the margin away — the pointer has left the prose.
     */
    const unhover = function (): void {
      if (hovered === null || box.hasAttribute('data-rich-lifting')) {
        return;
      }

      hovered = null;
      refresh();
    };

    /**
     * Which child of `parent` the pointer is level with.
     *
     * ⚠️ NEAREST, for the reason nearestTo() states: a divider is one
     * pixel of rectangle, so "inside it" is a target nobody can hit.
     */
    const bandIn = function (parent: Element, y: number): Element | null {
      return nearestTo(Array.prototype.slice.call(parent.children), y);
    };

    /**
     * The block — or list item — the pointer is level with.
     *
     * ⚠️ A HEIGHT, NOT A HIT TEST, and for the same reason the drop
     * target is one: `elementFromPoint` answers with whatever is on TOP
     * at that point, and what is on top over a note's prose is often
     * something of the editor's own — a tooltip standing over the words
     * measured as "not in the box" and put the margin back on the
     * caret's line, so `+` and the handle both forgot which line the
     * pointer was beside.
     */
    const blockUnder = function (y: number): Element | null {
      const block = bandIn(input, y);

      if (!block) {
        return null;
      }

      // Inside a list the ITEM is the block — the same rule
      // liftable() states, and what makes one bullet movable.
      if (tagName(block) === 'ul' || tagName(block) === 'ol') {
        const item = bandIn(block, y);

        if (item && block.children.length > 1) {
          return item;
        }
      }

      return block;
    };

    document.addEventListener('selectionchange', refresh);

    input.addEventListener('mousedown', function () {
      picking = true;
      syncBubble(box, input, true);
    });

    // ⚠️ NAMED, so `unwire()` can take them back — see the foot of this
    // block. An anonymous listener on `document` is one nothing can
    // remove, and these are registered once per box.
    const released = function (): void {
      if (!picking) {
        return;
      }

      picking = false;
      refresh();
    };

    document.addEventListener('mouseup', released);

    input.addEventListener('keyup', refresh);
    input.addEventListener('input', refresh);
    input.addEventListener('focus', refresh);

    // ⚠️ THE PROSE SCROLLS INSIDE THE BOX AND BOTH ARE POSITIONED
    // AGAINST IT, so a scroll with nothing else changing leaves the two
    // where the words used to be.
    input.addEventListener('scroll', refresh);

    // ⚠️ UNLESS FOCUS IS MOVING INTO THE POPOVER, which is the only way
    // a keyboard reader reaches the format buttons: select with
    // Shift+Arrow, then Tab. Hiding on every blur made them a
    // pointer-only control — `KEEPS_FOCUS` covers the mouse, and Tab
    // fires no mousedown for it to cover.
    input.addEventListener('blur', function (event) {
      const into = event.relatedTarget as unknown as MaybeClosest | null;

      if (into && into.closest && into.closest('[data-rich-bubble]')) {
        return;
      }

      syncBubble(box, input, true);
      placeGutter(box, input, null);
    });

    // And the popover goes away once focus leaves IT too, or a reader
    // who tabbed past the last button would leave it standing.
    box.addEventListener('focusout', function (event) {
      const target = event.target as unknown as MaybeClosest;

      if (!target.closest || !target.closest('[data-rich-bubble]')) {
        return;
      }

      // `box` is an `Element`, whose listener map does not name
      // `focusout`, so the FocusEvent this handler is bound for arrives
      // typed as its base.
      const into = (event as FocusEvent).relatedTarget as Node | null;

      if (into && box.contains(into)) {
        return;
      }

      syncBubble(box, input, true);
    });

    // ⚠️ ONLY WHEN IT CHANGES. `mousemove` fires on every pixel and the
    // work here is a hit test and two writes to `style.top`; the block
    // under the pointer is the same for hundreds of them in a row.
    input.addEventListener('mousemove', function (event) {
      if (box.hasAttribute('data-rich-lifting')) {
        return;
      }

      const over = blockUnder(event.clientY);

      if (over === hovered) {
        return;
      }

      hovered = over;
      refresh();
    });

    // ⚠️ AND IT GOES AWAY WITH THE POINTER. Notion's margin is a hover
    // affordance: it belongs to the line you are pointing at, and there
    // is no line you are pointing at once the pointer is off the prose.
    // Leaving it standing — which is what a fall back to the caret did —
    // is two controls hovering over a note nobody is touching.
    input.addEventListener('mouseleave', function (event) {
      if (onProse(event.relatedTarget)) {
        return;
      }

      unhover();
    });

    // ⚠️ AND THE DOCUMENT SAYS SO TOO. `mouseleave` on the prose does
    // not fire when the pointer leaves the WINDOW, or when it is over a
    // panel of the editor's own that sits on top of the prose — both of
    // which left the margin standing beside a line nobody was near.
    const wandered = function (event: Event): void {
      if (hovered === null || box.hasAttribute('data-rich-lifting')) {
        return;
      }

      if (!onProse(event.target)) {
        unhover();
      }
    };

    document.addEventListener('mousemove', wandered);

    // `[data-rich-move]` is drawn on a `<button>` and on nothing else,
    // which is what lets the pointer listeners inside wireLift() be typed.
    const handle = box.querySelector('[data-rich-move]') as HTMLElement | null;

    if (handle) {
      wireLift(box, input, handle, chosen, refresh);
    }

    // ⚠️ EVERYTHING ABOVE IS TAKEN BACK ON CLOSE. A post-it wires a
    // fresh box on every open and removes it on close, so a document
    // listener per open is a listener per open FOR EVER, each holding a
    // detached editor — the leak liveSave.ts names and pays for with
    // `stop()`. {@see unwire}, called from `web/notePostIt/index.ts`'s
    // `shut()` (`:1415`).
    input.tasksRichOff = function () {
      document.removeEventListener('selectionchange', refresh);
      document.removeEventListener('mouseup', released);
      document.removeEventListener('mousemove', wandered);
    };
  }

  // ⚠️ A LINK IN A BOX YOU CAN TYPE IN IS NOT A LINK YOU CAN FOLLOW. The
  // browser answers a press on one by putting the caret inside it and
  // staying where it is — which is right, because the click was almost
  // certainly about writing — but it left a reader with no way at all to
  // reach the page the link points at, and no way to fix an address short
  // of knowing that ⌘K on a caret already inside a link edits THAT link.
  //
  // ⚠️ THE READ-ONLY BOX IS LEFT ALONE. There is nothing to edit there,
  // so the press means what a press on a link has always meant.
  input.addEventListener('click', function (event) {
    const target = event.target as unknown as MaybeClosest;

    if (input.getAttribute('contenteditable') !== 'true' || !target.closest) {
      return;
    }

    // ⌘-click and its friends are the browser's own "open this
    // elsewhere", and a popover in front of that would be a popover in
    // the way.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    const anchor = target.closest('a');

    if (!anchor || !input.contains(anchor)) {
      return;
    }

    event.preventDefault();
    openLinkMenu(box, input, anchor);
  });

  // ⚠️ THE ONE CONTROL INSIDE THE PROSE, and the browser only does half
  // of the work: a click flips the `checked` PROPERTY and leaves the
  // ATTRIBUTE at whatever the renderer wrote, so a box ticked here and
  // re-rendered from the same HTML came back unticked. Written back, and
  // COMMITTED — ticking something off is a whole action of its own, not
  // half of a sentence being typed, and the drawer otherwise saves only
  // once the caret leaves the box.
  input.addEventListener('change', function (event) {
    // The two guards below rule on the tag and the `type` attribute, which
    // is what makes this the checkbox the renderer drew.
    const check = event.target as HTMLInputElement | null;

    if (input.getAttribute('contenteditable') !== 'true' || !check) {
      return;
    }

    if (tagName(check) !== 'input'
      || String(check.getAttribute('type') || '').toLowerCase() !== 'checkbox') {
      return;
    }

    if (check.checked) {
      check.setAttribute('checked', '');
    } else {
      check.removeAttribute('checked');
    }

    mirror(input, true);
  });

  input.addEventListener('input', function () {
    // ⚠️ ONE NATIVE EDIT, COUNTED. It is what tells a block move whether
    // it is still the newest thing in the box, and so whether ⌘Z is
    // about the move or about the browser's own stack. {@see moveLog}.
    noteEdit(input);
    scheduleRules(input);
    mirror(input, false);

    const selection = window.getSelection()!;
    const node = selection && selection.isCollapsed ? selection.anchorNode : null;

    if (!node || node.nodeType !== 3) {
      return;
    }

    const before = String(node.nodeValue || '').slice(0, selection.anchorOffset);
    const query = box.hasAttribute('data-rich-mentions') ? mentionQuery(before) : null;

    if (query !== null) {
      closeInsert(box);
      openMentions(box, query, query.length + 1);

      return;
    }

    // ⚠️ `[[` IS ASKED BEFORE `/`, and it has to be: a title can hold a
    // slash — `[[Rota 9/10]]` — so the slash lookbehind would match
    // inside a wiki link that is still being typed and put the block
    // menu over it.
    const titled = box.hasAttribute('data-rich-tasks') ? wikiQuery(before) : null;

    if (titled !== null) {
      closeMentions(box);

      // ⚠️ THE KIND IS FORCED, not chosen. `/` asks "what kind of
      // thing", because it offers blocks as well; `[[` has already
      // said — it means a note by definition — so the second step of
      // the `/` menu is skipped and the results are the first thing
      // the reader sees.
      box.setAttribute('data-rich-wiki', '');
      box.setAttribute('data-rich-link-kind', 'notes');
      openInsert(box, titled, titled.length + 2);

      box.dispatchEvent(new CustomEvent('tasks:rich-task-query', {
        detail: { query: titled, length: titled.length + 2 }
      }));

      return;
    }

    // ⚠️ THE PEOPLE PICKER WINS, and it is asked first. `@` and `/` can
    // both be on the line and only one of them can be the thing being
    // typed right now; a handle in flight must not be interrupted by a
    // menu because a slash appeared earlier in the sentence.
    const wanted = taskQuery(before);

    if (wanted === null) {
      closeMentions(box);
      closeInsert(box);

      // ⚠️ AND THE PAGE IS TOLD THE QUERY IS OVER. It has a fetch
      // scheduled from the keystroke before this one; without this
      // event that answer arrives after the menu was closed and
      // re-opens it over prose the reader has typed past.
      if (box.hasAttribute('data-rich-tasks')) {
        box.dispatchEvent(new CustomEvent('tasks:rich-task-query', {
          detail: { query: null, length: 0 }
        }));
      }

      return;
    }

    // ⚠️ `/` MEANS INSERT FIRST, everywhere. It used to mean "link a
    // task", on the one page that offered it — so a reader who learnt
    // the slash in a note found nothing in the drawer. It now opens the
    // same menu in both, and the tasks are a GROUP INSIDE it rather
    // than a different menu with the same trigger.
    openInsert(box, wanted, wanted.length + 1);

    // ⚠️ NOT ASKED UNTIL A KIND HAS BEEN CHOSEN. openLinks() drops every
    // group while `data-rich-link-kind` is unset, so typing `/heading`
    // used to fire a debounced request per pause — three queries on the
    // server — whose answer was thrown away on arrival.
    if (!box.hasAttribute('data-rich-tasks') || linkKind(box) === '') {
      return;
    }

    // ⚠️ AN EVENT, NOT A FETCH. This file has never asked the network
    // for a task and does not start here: the page owns what a task
    // link is worth asking for and where to ask, and answers by calling
    // showLinks() below. See notes.js.
    box.dispatchEvent(new CustomEvent('tasks:rich-task-query', {
      detail: { query: wanted, length: wanted.length + 1 }
    }));
  });

  // ⚠️ THE SHORTCUTS THE BUTTONS ADVERTISE. Route the basic three through
  // run() too: a web browser handles them natively, but WKWebView in the
  // desktop app does not. This also keeps their markup identical to a press.
  input.addEventListener('keydown', function (event) {
    if (!event.metaKey && !event.ctrlKey) {
      return;
    }

    const key = String(event.key || '').toLowerCase();
    // ⚠️ THE PHYSICAL KEY FOR THE DIGITS, because Shift turns them into
    // symbols: ⌘⇧8 arrives as `event.key === '*'` on a US layout and
    // `'('` on an Italian one, so comparing against '8' matched neither
    // and the bar advertised shortcuts that did nothing. Letters do not
    // have this problem — Shift+X is still 'X' — which is why only the
    // digits read `code`.
    const code = String(event.code || '');
    let action: string | null = null;

    if (event.shiftKey && key === 'enter') {
      if (!box.querySelector('[data-rich-subtask]')) {
        return;
      }

      // ⚠️ NOT ROUTED THROUGH run(). Making a sub-task is not an edit
      // to the prose, so it never touches the box's undo stack.
      event.preventDefault();
      askForSubtask(box, input);

      return;
    }

    // ⚠️ UNDO ASKS THE MOVE STACK BEFORE THE BROWSER'S. A block move is
    // not an `execCommand`, so the native stack has no record of it: ⌘Z
    // either did nothing or took back the edit BEFORE the move, leaving
    // the reader with an order nobody asked for. Claimed only while the
    // move IS the newest edit — otherwise the key belongs to the
    // browser, and letting it through counts down so the move becomes
    // claimable again once the typing above it has gone. {@see moveLog}.
    if (key === 'z' || key === 'y') {
      const forward = key === 'y' || event.shiftKey;
      const log = moveLog(input);

      if (forward ? redoMove(input) : undoMove(input)) {
        event.preventDefault();
        mirror(input, true);
        placeGutter(box, input, hovered && input.contains(hovered) ? hovered : null);

        return;
      }

      log.edits = Math.max(0, log.edits + (forward ? 1 : -1));

      return;
    }

    // ⚠️ THE ONE CHORD THAT IS NOT A FORMAT. It moves the caret's
    // block past its neighbour — the keyboard's half of the handle in
    // the margin, and Notion's own keys for it — so it is answered here
    // and returns rather than falling into the `action` table below.
    if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      // ⚠️ THE SHAPE, NOT THE HANDLE. Gating on `[data-rich-move]`
      // took the keyboard route away from the one surface that has no
      // pointer route — a post-it drops the margin for width, not for
      // capability — and let ⌘⇧↑ fall through to the browser's
      // "extend the selection to the top of the document" inside a
      // contenteditable.
      if (!box.querySelector('[data-rich-bubble]')) {
        return;
      }

      event.preventDefault();

      if (moveBlock(input, event.key === 'ArrowUp' ? -1 : 1)) {
        // `true` for the reason the drag's drop() gives: nothing
        // else will announce this edit.
        mirror(input, true);
        placeGutter(box, input, hovered && input.contains(hovered) ? hovered : null);
      }

      return;
    }

    if (!event.shiftKey && key === 'b') {
      action = 'bold';
    } else if (!event.shiftKey && key === 'i') {
      action = 'italic';
    } else if (!event.shiftKey && key === 'u') {
      action = 'underline';
    } else if (key === 'k') {
      action = 'link';
    } else if (event.shiftKey && key === 'x') {
      action = 'strikeThrough';
    } else if (event.shiftKey && key === 'h') {
      action = 'highlight';
    } else if (event.shiftKey && key === 'c') {
      action = 'code';
    } else if (event.shiftKey && code === 'Digit7') {
      action = 'insertOrderedList';
    } else if (event.shiftKey && code === 'Digit8') {
      action = 'insertUnorderedList';
    } else if (event.shiftKey && code === 'Digit9') {
      action = 'checklist';
    }

    if (action === null) {
      return;
    }

    event.preventDefault();
    format(input, action);
  });

  // ⚠️ Arrow keys and Enter belong to the list while it is open, or Enter
  // would end the paragraph under it and leave the list pointing at
  // nothing.
  input.addEventListener('keydown', function (event) {
    // ⚠️ EITHER MENU, one walk. The people picker is built by this file
    // and the `/` menu was rendered by Blade, but a reader pressing
    // ArrowDown does not know that and must not have to.
    const open = menuOf(box);
    // `hidden` is an HTMLElement property, and the `/` menu is the element
    // Blade drew for it.
    const menu = box.querySelector('[data-mention-menu]') || (open && !(open as HTMLElement).hidden ? open : null);

    if (!menu) {
      return;
    }

    const options: HTMLElement[] = Array.prototype.slice.call(
      menu.querySelectorAll('[data-mention-pick], [data-task-pick], [data-wiki-new], [data-insert-pick]')
    ).filter(function (option: HTMLElement) {
      return !option.hidden;
    });

    if (!options.length) {
      return;
    }

    // The rows above are the ones Blade drew, and `.is-active` marks one
    // of them.
    const active = menu.querySelector('.is-active') as HTMLElement | null;
    // `indexOf` answers -1 for the null the array cannot hold, which is
    // the "nothing marked yet" the wrap-around below is written for.
    const at = options.indexOf(active as HTMLElement);

    // Escape belongs to the single handler above, which is also what
    // keeps it from reaching the offcanvas.
    if (event.key === 'Escape') {
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();

      const next = options[(at + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length];

      if (active) {
        active.classList.remove('is-active');
      }

      next.classList.add('is-active');

      return;
    }

    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();

      if (active) {
        active.click();
      }
    }
  });

  // ⚠️ THE NEXT LINE OF A CHECKLIST IS A CHECKLIST LINE. The browser
  // opens the following item for you and gives it nothing — a box is
  // MARKUP inside the item, not a list marker the browser knows to repeat
  // — so Enter after "buy milk" dropped a plain bullet into the middle of
  // a checklist and every line after it was written unticked-able.
  //
  // ⚠️ AND AN EMPTY ONE HAS TO END THE LIST, which it could not while the
  // box was in it. Chrome breaks out of a list when Enter is pressed in
  // an EMPTY item, and an item holding an input is not empty — so the
  // last bullet of a checklist was a bullet there was no way to leave.
  // The box comes off first and the browser's own behaviour does the
  // rest.
  //
  // ⚠️ `beforeinput`, NOT `keydown`. A touch keyboard's Return is not a
  // key the page can count on — Android sends `Unidentified`/229, and an
  // iPhone's web view grew plain bullets the same way — so a checklist on
  // the phone lost its boxes. Every client, desktop included, announces
  // the paragraph itself as `insertParagraph`; Shift+Enter is
  // `insertLineBreak` and stays a line inside the item.
  //
  // ⚠️ AND THE MENUS STILL WIN. The `/` and `@` handler above cancels the
  // keydown, and a cancelled keydown sends no `beforeinput` at all.
  input.addEventListener('beforeinput', function (event) {
    if ((event as InputEvent).inputType !== 'insertParagraph') {
      return;
    }

    if (input.getAttribute('contenteditable') !== 'true') {
      return;
    }

    const item = itemAround(caretNode(), input);

    if (!item || !checkOf(item)) {
      return;
    }

    if (emptyItem(item)) {
      // ⚠️ THE BOX AND THE NBSP putCheck() STOOD AFTER IT. An item still
      // holding that space is not empty to Chrome, which then opens yet
      // another bullet instead of leaving the list. emptyItem() has just
      // said everything else in it is blank.
      while (item.firstChild) {
        item.removeChild(item.firstChild);
      }

      standIn(item);

      return;
    }

    // ⚠️ THE ITEMS THAT WERE THERE, so the one the browser opens is the
    // one that is not. Enter at the END or in the MIDDLE opens it below
    // and the caret goes with it; Enter BEFORE the box opens it ABOVE
    // and leaves the caret where it was. Whichever half is new is the
    // one without a box — the other kept it.
    const list = item.parentNode!;
    const had = Array.prototype.slice.call(list.childNodes) as Node[];

    // ⚠️ AFTER the keystroke, for the reason scheduleRules() gives:
    // execCommand is refused inside the handler for the event that
    // triggered it, and the item to mark does not exist yet anyway.
    window.setTimeout(function () {
      const selection = window.getSelection()!;
      const caret = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      let marked = false;

      // childNodes behaves like an array for length and indexing.
      Array.prototype.slice.call(list.childNodes as unknown as Node[]).forEach(function (made: Node) {
        if (tagName(made) !== 'li' || had.indexOf(made) !== -1 || checkOf(made as Element) || !input.contains(made)) {
          return;
        }

        const holdsCaret = !!caret && made.contains(caret.startContainer);

        putCheck(input, made as Element, false);
        marked = true;

        // putCheck() stands the caret in the item it marks; one opened
        // ABOVE the caret must not take it off the line being written.
        if (!holdsCaret && caret) {
          selection.removeAllRanges();
          selection.addRange(caret);
        }
      });

      if (marked) {
        mirror(input, false);
      }
    }, 0);
  });

  // ⚠️ `change` on blur, matching what a textarea does — the drawer saves
  // a field when the reader leaves it, and firing on every keystroke
  // would be a request per character.
  input.addEventListener('blur', function () {
    mirror(input, true);
  });

  // ⚠️ A PRESS OUTSIDE PUTS EVERYTHING AWAY. The panels are held open by
  // nothing but their own `hidden` flag, and a menu left standing over
  // the panel after the reader has moved on is furniture nobody can
  // dismiss without going back to the box first.
  document.addEventListener('mousedown', function (event) {
    if (box.contains(event.target as Node | null)) {
      return;
    }

    dismissPanels(box);
  });

  box.addEventListener('mousedown', function (event) {
    const target = event.target as unknown as MaybeClosest;

    // Same reason as the toolbar: a press on the list must not blur
    // the box, because the caret is where the mention has to land.
    if (target.closest && target.closest('[data-mention-pick], [data-task-pick], [data-wiki-new]')) {
      event.preventDefault();
    }
  });

  box.addEventListener('click', function (event) {
    const target = event.target as unknown as MaybeClosest;

    if (!target.closest) {
      return;
    }

    // The `+` is the same menu the `/` opens, with nothing typed to
    // stand in for — so nothing to take back out either.
    if (target.closest('[data-rich-insert]')) {
      const menu = menuOf(box);

      // `hidden` is an HTMLElement property, and the `/` menu is the
      // element Blade drew for it.
      if (menu && !(menu as HTMLElement).hidden) {
        pointed = null;
        closeInsert(box);

        return;
      }

      closeEmoji(box);
      input.focus();

      // ⚠️ A `+` PRESSED BESIDE A LINE THE CARET IS NOT IN is about
      // THAT line — the pointer is what chose it — so the block it
      // makes opens under that one rather than under wherever the
      // caret was left. REMEMBERED, not inserted: the prose is not
      // touched until something is actually chosen, so a menu opened
      // and dismissed leaves the note exactly as it was.
      pointed = (hovered && input.contains(hovered)) ? hovered : null;

      openInsert(box, '', 0);

      return;
    }

    if (target.closest('[data-rich-emoji]')) {
      input.focus();
      openEmoji(box, input);

      return;
    }

    if (target.closest('[data-rich-attach]')) {
      askForFiles(box, false);

      return;
    }

    if (target.closest('[data-rich-subtask]')) {
      askForSubtask(box, input);

      return;
    }

    if (target.closest('[data-rich-link-apply]')) {
      applyLink(box, input, false);

      return;
    }

    if (target.closest('[data-rich-link-remove]')) {
      applyLink(box, input, true);

      return;
    }

    // ⚠️ THE LINK IS READ BEFORE THE POPOVER CLOSES, because closing is
    // what forgets which link it was about.
    if (target.closest('[data-rich-link-edit]')) {
      const editing = markedLink(input);

      if (editing) {
        // openLink() closes the popover itself, and it has to: the
        // panel it opens marks the very same anchor.
        openLink(box, input, editing);
      }

      return;
    }

    if (target.closest('[data-rich-link-off]')) {
      const dropping = markedLink(input);

      closeLinkMenu(box);

      if (dropping) {
        removeLink(box, input, dropping);
      }

      return;
    }

    if (target.closest('[data-rich-link-postit]')) {
      const opening = markedLink(input);
      const note = opening ? noteIn(opening.getAttribute('href') || '') : 0;

      closeLinkMenu(box);

      if (note > 0 && window.TasksNotePostIt) {
        window.TasksNotePostIt.show(note);
      }

      return;
    }

    if (target.closest('[data-rich-link-go]')) {
      // ⚠️ `safeHref` ON THE WAY OUT TOO. Everything in the box came
      // from the renderer or from applyLink, both of which have
      // already ruled on the address — asking again is what makes
      // "the popover cannot open a scheme the prose cannot hold" true
      // by construction rather than by argument.
      const going = markedLink(input);
      const where = going
        ? safeHref(going.getAttribute('href') || '')
        : '';

      closeLinkMenu(box);

      if (where !== '') {
        // `noopener`: the page opened must not reach back into the
        // one the reader is writing in.
        window.open(where, '_blank', 'noopener');
      }

      return;
    }

    const drop = target.closest('[data-rich-file-drop]');

    if (drop) {
      // ⚠️ THE CHIP GOES, THE FILE STAYS. It is already an attachment
      // on the task; removing it here only says this comment is not
      // the one carrying it. Deleting the file is the Attachments
      // block's job, and it asks first.
      const chip = drop.closest('.tasks-rich-file');

      if (chip) {
        chip.remove();
      }

      showFiles(box);

      return;
    }

    const emoji = target.closest('[data-emoji-pick]');

    if (emoji) {
      closeEmoji(box);
      input.focus();
      // The element was matched ON that attribute, so it carries one.
      document.execCommand('insertText', false, emoji.getAttribute('data-emoji-pick') as string);
      mirror(input, false);

      return;
    }

    const pick = target.closest(
      '[data-mention-pick], [data-task-pick], [data-insert-pick], [data-wiki-new]'
    );

    if (!pick) {
      return;
    }

    // Read BEFORE closeInsert() below, which forgets the trigger.
    const wiki = box.hasAttribute('data-rich-wiki');
    const people = box.querySelector('[data-mention-menu]');
    const length = people
      ? Number(people.getAttribute('data-mention-menu'))
      : slashLength(box);

    closeMentions(box);

    if (pick.hasAttribute('data-insert-pick')) {
      const beside = pointed;

      pointed = null;
      closeInsert(box);
      // The attribute the row was just found to have.
      runInsert(box, input, pick.getAttribute('data-insert-pick') as string, length, beside);

      return;
    }

    closeInsert(box);

    // ⚠️ THE SAME MENU, TWO INSERTIONS. Which one is a fact about the
    // TRIGGER, not about the row that was chosen — the rows are the
    // same notes either way — so it is read off the box rather than
    // off the option.
    if (wiki) {
      insertWikiLink(
        input,
        // A row of the wiki menu is either a note — which carries its
        // title — or the "new note" row, which carries the query.
        (pick.getAttribute('data-task-title') || pick.getAttribute('data-wiki-new')) as string,
        length
      );

      return;
    }

    if (pick.hasAttribute('data-task-pick')) {
      insertTaskLink(
        input,
        // The attribute the row was just found to have, and the title
        // the menu drew beside it.
        pick.getAttribute('data-task-pick') as string,
        pick.getAttribute('data-task-title') as string,
        length
      );

      return;
    }

    insertMention(
      input,
      // Both attributes are drawn on every row of the people menu.
      pick.getAttribute('data-mention-id') as string,
      pick.getAttribute('data-mention-name') as string,
      length
    );
  });

  input.addEventListener('focus', function () {
    // Every box the partial draws names its hidden field, which is what
    // `mirror()` writes through.
    const field = document.getElementById(box.getAttribute('data-rich-value') as string);

    // The drawer remembers the value on focus so it can put it back if
    // the save is refused. Its listener is on the textarea, which never
    // receives focus of its own now.
    if (field) {
      field.dispatchEvent(new Event('focus', { bubbles: false }));
    }
  });

  input.addEventListener('paste', function (event) {
    event.preventDefault();

    const clipboard = event.clipboardData;
    const plain = clipboard ? clipboard.getData('text/plain') : '';

    // ⚠️ THE HTML FLAVOUR WINS WHERE THERE IS ONE, because it is the
    // one that still has the formatting in it. A page copied out of a
    // browser puts both on the clipboard: `text/plain` is the words
    // with every heading, list and link flattened out of them, and
    // taking that was throwing away the thing somebody copied.
    //
    // ⚠️ AND IT IS CONVERTED TO MARKDOWN FIRST, never inserted as
    // markup. The editor holds one narrow shape of HTML — the shape
    // its own serialiser can read back — and foreign markup pasted
    // straight in would be markup the next save silently deleted.
    const rich = clipboard ? markdownFromHtml(clipboard.getData('text/html')) : '';

    // ⚠️ `rich` is ESCAPED Markdown (`C:\Users`, `1984\.`). When it says
    // nothing the HTML's own text does not, no formatting was lost and the
    // text goes in as typed; anything else is rendered.
    const text = rich.replace(/\\([\s\S])/g, '$1');
    const squash = function (value: string): string {
      return value.replace(/\s+/g, ' ').trim();
    };
    const doc = rich === '' ? null : new window.DOMParser().parseFromString(clipboard!.getData('text/html'), 'text/html');

    if (doc) {
      Array.prototype.forEach.call(doc.body.querySelectorAll('script, style, noscript, template'), function (node: Element) {
        node.remove();
      });
    }

    if (doc && text.indexOf('\n') === -1 && squash(text) === squash(doc.body.textContent || '')
      && !(window.TasksLinkTitle && window.TasksLinkTitle.soleUrl(text))) {
      document.execCommand('insertText', false, text);
      mirror(input, false);

      return;
    }

    insertPasted(input, rich !== '' ? rich : plain, rich !== '');
  });

  input.addEventListener('drop', function (event) {
    // Only text. Files belong to the attachments block, and dropping
    // one here would otherwise put a link to a blob URL in the prose.
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
      return;
    }

    event.preventDefault();
    insertPasted(input, event.dataTransfer ? event.dataTransfer.getData('text/plain') : '');
  });
}
/**
 * Fill a box with rendered HTML, and its field with the Markdown behind it.
 *
 * ⚠️ BOTH HALVES, from the server's Markdown. The HTML is `toHtml()`'s output
 * (`@piju/core/prose/html`) and the Markdown is what is stored — deriving one from the other here would
 * make the box disagree with the database before anybody had typed.
 *
 * @param boxId
 * @param html
 * @param markdown
 * @param editable
 */
export function fill(boxId: string, html: string, markdown: string, editable: boolean): void {
  const box = document.getElementById(boxId);

  if (!box) {
    return;
  }

  const input = box.querySelector('[data-rich-input]');
  // ⚠️ THE ATTRIBUTE MAY BE ABSENT, AND THE SCRIPT LET IT BE. `getAttribute`
  // answers null there and `getElementById(null)` answers null too, which is
  // the `if (field)` branch below; the cast states that a missing mirror is a
  // box with no field rather than a call that cannot be made.
  //
  // ⚠️ AND THE BUILDER NAMES THE FIELD WITHOUT DRAWING IT —
  // `web/rich/chrome.ts:801` writes `data-rich-value` and stops there. Every
  // HOST draws the element, and every one of them draws a `<textarea>`:
  // `app/task/TaskRichBox.tsx:209`, `ui/app/NotePane.tsx`'s own, the drawer's
  // composer, and — since the post-it port — `web/notePostIt/chrome.ts:549-563`.
  // That is the guarantee `.value` below rests on, and the post-it's mirror
  // writes it as the element's TEXT CHILD (`defaultValue`) as the partial it
  // replaced did. The defect `TaskRichBox.tsx` records is a host that drew the
  // box and forgot the field.

  const field = document.getElementById(
    box.getAttribute('data-rich-value') as string
  ) as HTMLTextAreaElement | null;
  // ⚠️ WRITING innerHTML THROWS THE UNDO STACK AWAY, and this runs on
  // every drawer render — after the description autosaves, after a
  // comment posts, after a colleague's change arrives. So typing a
  // sentence, pausing long enough for the save, and pressing ⌘Z did
  // nothing at all: the history the browser had was gone with the nodes
  // it referred to. That is the bug behind "undo doesn't always work",
  // and no amount of using execCommand for the edits themselves fixes it.
  //
  // ⚠️ THE TEST IS WHAT THE BOX SAYS, ASKED OF THE BOX. It used to read
  // `field.value`, which is a MIRROR of the box and not the box — and the
  // comment form empties that field itself before calling this, so the
  // two matched, the write was skipped, and the comment just posted was
  // left sitting in the composer for the reader to send twice. Serialising
  // the box is the question actually being asked: does it already hold
  // what the server just sent?
  const settled = !!input && toMarkdown(input) === String(markdown || '');

  if (input) {
    if (!settled) {
      // ⚠️ innerHTML with `toHtml()`'s output, and only ever that: an
      // allow-list builder (text escaped, hrefs through `serverHref`), the
      // same string the drawer renders for a saved description.
      input.innerHTML = html || '';
    }

    input.setAttribute('contenteditable', editable ? 'true' : 'false');
    box.classList.toggle('is-readonly', !editable);
    // ⚠️ AFTER the contenteditable flag, which is what freeChecks()
    // reads to decide whether this box is a control or a picture.
    freeChecks(input);
  }

  if (field) {
    field.value = markdown || '';
  }

  // ⚠️ AND THIS IS THE BOX'S BASELINE: until the box says something else,
  // its field says what is stored — see `baselines`.
  if (input) {
    baselines.set(input, { spelled: toMarkdown(input), stored: String(markdown || '') });
  }
}

/**
 * Tell the editor who a mention could reach.
 *
 * ⚠️ THE FILTER IS A TYPE PREDICATE NOW, AND ITS BODY IS UNCHANGED. `list` is
 * whatever a page handed over — `web/richEditor.ts` passes the board
 * endpoint's `users` key, the drawer passes its own parse of the same — so
 * the entries are exactly as trustworthy as they were, which is what the
 * three tests below the predicate are about. Saying `person is Person` is how
 * the surviving entries reach `people` without a second cast.
 *
 * @param list
 */
export function knowPeople(list: unknown): void {
  people = Array.isArray(list) ? (list as Array<Person | null>).filter(function (person: Person | null): person is Person {
    // ⚠️ NOT `person.username` ANY MORE. A mention now names an id —
    // see the mention contract — and `username` is nullable and
    // editable, so filtering on it silently dropped anybody without
    // one: measured on a live workspace of three, where it was two of
    // them. `id` and `name` are what a chip is built from now; a
    // person missing either cannot be mentioned or shown.
    return !!(person && person.id != null && person.name);
  }) : [];
}

/** A box the new editor mounted (`proseEditor/mount.ts`): this module never wires or formats one. */
const PROSE_BOX = '[data-rich-engine="prose"]';

/**
 * ⚠️ PUBLISHED FROM MODULE SCOPE, NEVER FROM AN EFFECT, and the object is the
 * whole roster. `task-drawer.js` read it at use time and could import
 * nothing, which is why it is on `window` at all; that file is gone since
 * round 5, and `web/seams.ts`'s `richEditor()` reads the same window.
 * (`note-postit.js` was the second such reader and is
 * `web/notePostIt/index.ts` now, which takes `wire` and `unwire` off a dynamic
 * `import()` of this module instead — see the head of this file.)
 *
 * ⚠️ `window.TasksRichEditor === undefined` IS THE SCRIPT'S OWN ONCE-GUARD,
 * KEPT, AND IT MEANS SOMETHING DIFFERENT NOW. The IIFE opened with
 * `if (window.TasksRichEditor) { return; }` and that `return` skipped the
 * WHOLE file — every function declaration with it — because the file could be
 * evaluated twice on one document as two `<script>` tags. A module is
 * evaluated once per specifier, so the declarations are now defined either
 * way; what the condition still buys is that a document which already has a
 * publisher of this name keeps it rather than being handed a second object
 * whose closures are not the ones the first `wire()` used. Nothing reads the
 * difference; it is stated because it is one.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/cursor/row.ts`, `web/dueLabel.ts` and
 * `web/liveSave.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined' && window.TasksRichEditor === undefined) {
  window.TasksRichEditor = {
    format: format,
    fill: fill,
    wire: wire,
    unwire: unwire,
    // Whose ⌘Z a press is, given what the box has moved and how much has
    // been typed since. Exported for the Node tests.
    moveClaim: moveClaim,
    // Which note an address names, if any — what decides the shape the link
    // popover takes. Exported for the Node tests.
    noteIn: noteIn,
    knowPeople: knowPeople,
    // Who a half-typed handle could mean, and the words an option for one
    // of them shows. Exported for the Node tests: `knowPeople()`'s filter
    // and `openMentions()`'s label are otherwise only reachable through a
    // real DOM.
    matches: matches,
    mentionLabel: mentionLabel,
    mentionQuery: mentionQuery,
    taskQuery: taskQuery,
    wikiQuery: wikiQuery,
    // What a pasted fragment of HTML means, as Markdown. Exported for the
    // Node tests: everything that can go wrong with a paste from another
    // page is in this function, and none of it needs a clipboard.
    markdownFromHtml: markdownFromHtml,
    // What a page answers `tasks:rich-task-query` with. Handing the box
    // back in rather than remembering it here is what keeps two composers
    // on one screen from feeding each other's menus.
    showLinks: openLinks,
    closeMenu: closeMentions,
    // What the comment form reads on submit, and empties after.
    files: carriedFiles,
    filesPending: filesPending,
    clearFiles: clearFiles,
    // ⚠️ THE VOCABULARY, SHARED WITH THE REACTION PICKER. This grid is what
    // an emoji in this product looks like, and task-drawer.js drew the
    // "Add reaction" grid from the same array rather than keeping a second
    // one — two lists would drift into faces you can type and a different
    // set you can react with.
    EMOJI: EMOJI
  };

  // ⚠️ THE SCRIPT'S OWN `if (!document.body) { return; }`, KEPT AS A BLOCK. It
  // was written for a `<script>` in the `<head>`, where `document.body` is
  // null and there is nothing to sweep or bind; a module cannot `return` at
  // top level, so the three things that `return` skipped are inside the branch
  // instead. `web/noteMenu.ts:1195` keeps the same guard the same way.
  if (document.body) {
    // ⚠️ THE PRESS MUST NOT MOVE FOCUS. The buttons sit inside the box, so a
    // press that blurred it would collapse the selection the button is about to
    // act on — and in the drawer a blur is also a save.
    /**
     * Everything in a bar whose press must not move focus out of the box.
     *
     * ⚠️ EVERY CONTROL, not only the formatting ones. A press on the `+` that
     * blurred the box would lose the caret the menu is about to insert at — and
     * in the drawer a blur is also a save.
     */
    const KEEPS_FOCUS = [
      '[data-rich-do]',
      '[data-rich-insert]',
      // The note-shaped chrome. Its buttons are `[data-rich-do]` and match
      // above; these two are the panels' own padding, which a press must not
      // fall through to the document from.
      '[data-rich-bubble]',
      '[data-rich-plus]',
      '[data-rich-move]',
      '[data-rich-formats]',
      '[data-rich-emoji]',
      '[data-rich-attach]',
      '[data-rich-pop]',
      '[data-insert-pick]',
      '[data-emoji-pick]',
      '[data-rich-subtask]',
      // ⚠️ THE BUTTONS ONLY. The panel's two fields are the one part of a bar
      // that MUST take focus — they are typed into — which is why the
      // selection they act on is remembered rather than read back off the
      // document when Apply is pressed.
      '[data-rich-link-apply]',
      '[data-rich-link-remove]',
      // The popover has no fields, so all of it keeps the caret: Remove edits
      // the prose through execCommand and needs the box still focused, and in
      // the drawer a blur is also a save.
      '[data-rich-link-menu]'
    ].join(',');

    document.addEventListener('mousedown', function (event: MouseEvent): void {
      const target = event.target as unknown as MaybeClosest;

      if (target.closest && target.closest(KEEPS_FOCUS)) {
        event.preventDefault();
      }
    });

    document.addEventListener('click', function (event: MouseEvent): void {
      const target = event.target as unknown as MaybeClosest;
      const button = target.closest ? target.closest('[data-rich-do]') : null;

      if (!button) {
        return;
      }

      const box = button.closest('[data-rich]');
      const input = box ? box.querySelector('[data-rich-input]') : null;

      // ⚠️ NOT A PROSE BOX (collaborative-editing plan §4.3): its root is
      // ProseMirror's, `contenteditable="true"` too, and `format()` would
      // edit it behind the view's back. That box binds its own buttons.
      if (!input || input.getAttribute('contenteditable') !== 'true' || box!.matches(PROSE_BOX)) {
        return;
      }

      format(input, button.getAttribute('data-rich-do') as string);
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-rich]:not(' + PROSE_BOX + ')'), wire);
  }
}
