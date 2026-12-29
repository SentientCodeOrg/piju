/**
 * The rich editor's chrome, built in the browser — a line-by-line port of
 * `resources/views/app/partials/rich-editor.blade.php`, which used to be
 * rendered by four PHP call sites and shipped down the wire as a `markup`
 * string.
 *
 * ⚠️ A BUILDER, NOT A REACT COMPONENT, AND THE REASON IS OWNERSHIP.
 * `web/rich/editor.ts` beside this file is already a writer of this subtree:
 * it appends four kinds of element straight to the box (the mention menu,
 * the emoji grid, a hidden `<input type="file">`, the `/` menu's task rows),
 * toggles `hidden` on twelve elements, writes inline `top`/`left` on seven,
 * and adds and removes eight `data-*` attributes and four `is-*` classes as
 * the reader works. A React component owning the same nodes would be a
 * SECOND writer of one subtree — a re-render that re-asserts `hidden` after
 * `syncBubble()` cleared it, or that reconciles children and evicts the
 * appended `[data-mention-menu]`, leaves an editor that looks perfect — and
 * there is no test in this repo that could see it. A plain builder hands the
 * nodes over once and never touches them again, which keeps `editor.ts` the
 * only writer, exactly as it was when the markup came from Blade.
 *
 * ⚠️ AND THE PARTIAL IS GONE, WHICH IS WHAT CLOSED THE ONE GAP THIS FILE HAD.
 * `note-postit.blade.php` was its last `@include` and both went with the
 * post-it port, so the `$formats` and `$inserts` tables no longer exist in two
 * places — a button added to one and not the other was the kind of difference
 * nobody noticed until somebody asked why their post-it could not be
 * underlined. `Tests\Feature\RichEditorVocabularyAgreeTest` was the guard that
 * held the two in step and is deleted with its subject;
 * `Tests\Feature\RichEditorLabelsAgreeTest` is the one that stays, and it is
 * about the WORDS rather than about the tables.
 *
 * ⚠️ WHAT THE STRINGS ARE NOT. Not `t()`, not `PijuT`, not a `js`-group key.
 * See {@link RichEditorLabels} — every one of the forty is a root-group key
 * the browser's translator cannot reach, and one of them is matched against
 * what the reader types.
 *
 * ⚠️ EVERY BUTTON DECLARES `type="button"`. The partial does it forty times
 * over and the comment composer's box has historically lived inside a
 * `<form>`: a button without it defaults to `type="submit"`, and the failure
 * reads as "pressing Bold posts the comment". {@link control} is the only
 * way a button is made in this file, and it always sets it.
 *
 * ⚠️ `data-rich-mentions`, `data-rich-tasks` AND `data-rich-uploads` ARE
 * BARE. `editor.ts` reads all three with `hasAttribute`, so emitting
 * `data-rich-mentions="false"` reads as TRUE and hands a description box the
 * `@` picker it must not have. {@link flag} emits the attribute or omits it,
 * and never a value.
 */

import type { RichEditorLabels, RichEditorSpec } from '@piju/ui/components/app/richEditorSpec';
import type { StoredUpload } from './host';

export type { RichEditorLabels, RichEditorSpec };

/**
 * One button on a formatting row.
 *
 * `do` is `data-rich-do` — an `execCommand` name where the browser has one,
 * which is why `strikeThrough` is camelCase and `pre` is not `codeBlock`.
 * `key` is the shortcut the tooltip advertises; `editor.ts` turns it into ⌘
 * or Ctrl at wire time, because the server cannot know which.
 */
interface RichFormat {
  do: string;
  icon: string;
  label: keyof RichEditorLabels;
  key?: string;
}

/** A hairline between two groups of format buttons. */
interface RichFormatDivider {
  divider: true;
}

/**
 * ⚠️ ONE LIST, THREE PLACES — the Blade's own note. The full bar prints
 * these on its own row, the compact bar prints the very same buttons inside
 * the `A` popover, and the bubble draws them over the selection. Written out
 * three times they would drift, and a button present in one and missing from
 * another is the kind of difference nobody notices until somebody asks why
 * their comment cannot be underlined.
 *
 * ⚠️ `quote` AND `pre` DELIBERATELY CARRY NO KEY.
 */
const FORMATS: ReadonlyArray<RichFormat | RichFormatDivider> = [
  { do: 'bold', icon: 'fa-bold', label: 'bold', key: 'mod+B' },
  { do: 'italic', icon: 'fa-italic', label: 'italic', key: 'mod+I' },
  { do: 'underline', icon: 'fa-underline', label: 'underline', key: 'mod+U' },
  { do: 'highlight', icon: 'fa-highlighter', label: 'highlight', key: 'mod+shift+H' },
  { do: 'strikeThrough', icon: 'fa-strikethrough', label: 'strike', key: 'mod+shift+X' },
  { divider: true },
  { do: 'insertUnorderedList', icon: 'fa-list-ul', label: 'list', key: 'mod+shift+8' },
  { do: 'insertOrderedList', icon: 'fa-list-ol', label: 'numberedList', key: 'mod+shift+7' },
  { do: 'checklist', icon: 'fa-square-check', label: 'checklist', key: 'mod+shift+9' },
  { do: 'quote', icon: 'fa-quote-right', label: 'quote' },
  { divider: true },
  { do: 'code', icon: 'fa-code', label: 'code', key: 'mod+shift+C' },
  { do: 'pre', icon: 'fa-file-code', label: 'codeBlock' },
  { do: 'link', icon: 'fa-link', label: 'link', key: 'mod+K' },
];

/**
 * One row of the `/` menu. Either a Font Awesome `icon` or a literal `glyph`
 * — `H1` is letters, not a picture — never both.
 *
 * `needs` is the affordance the row depends on. An unmet need means the row
 * is NOT BUILT AT ALL, matching the partial: the keyboard walk queries
 * `[data-insert-pick]`, so a row that is merely hidden would still be a row.
 */
interface RichInsert {
  do: string;
  icon?: string;
  glyph?: string;
  label: keyof RichEditorLabels;
  needs?: 'uploads' | 'inline' | 'mentions' | 'tasks';
}

/** A hairline between two groups of `/` menu rows. */
interface RichInsertRule {
  rule: true;
}

/**
 * ⚠️ THE ORDER IS THE MENU. Blocks first, then the two kinds of link last,
 * because `/` used to answer with a list of tasks straight away — which put
 * the board's work in front of somebody who had reached for a heading, and
 * buried the blocks under it.
 */
const INSERTS: ReadonlyArray<RichInsert | RichInsertRule> = [
  { do: 'p', icon: 'fa-paragraph', label: 'paragraph' },
  { do: 'h1', glyph: 'H1', label: 'heading1' },
  { do: 'h2', glyph: 'H2', label: 'heading2' },
  { do: 'h3', glyph: 'H3', label: 'heading3' },
  { rule: true },
  { do: 'insertUnorderedList', icon: 'fa-list-ul', label: 'list' },
  { do: 'insertOrderedList', icon: 'fa-list-ol', label: 'numberedList' },
  { do: 'checklist', icon: 'fa-square-check', label: 'checklist' },
  { rule: true },
  { do: 'quote', icon: 'fa-quote-right', label: 'quote' },
  { do: 'pre', icon: 'fa-file-code', label: 'codeBlock' },
  { do: 'table', icon: 'fa-table', label: 'table' },
  { do: 'hr', icon: 'fa-minus', label: 'divider' },
  { rule: true },
  { do: 'emoji', icon: 'fa-face-smile', label: 'emoji' },
  // Only where a file has a task to belong to: the notes page has no task, so
  // an upload there would have nowhere to go.
  { do: 'image', icon: 'fa-image', label: 'image', needs: 'uploads' },
  // A note has no files block, so any file goes into its prose (as a link).
  { do: 'attach', icon: 'fa-paperclip', label: 'attach', needs: 'inline' },
  // Only where a handle reaches somebody. In a description it notifies
  // nobody, so the item would insert a dead tag.
  { do: 'mention', icon: 'fa-at', label: 'mention', needs: 'mentions' },
  { do: 'link', icon: 'fa-link', label: 'embedLink' },
  { do: 'link-tasks', icon: 'fa-list-check', label: 'linkTask', needs: 'tasks' },
  { do: 'link-notes', icon: 'fa-note-sticky', label: 'linkNote', needs: 'tasks' },
];

/**
 * A `<div>` with a class, which is most of this file.
 *
 * @param className
 */
function box(className: string): HTMLDivElement {
  const node = document.createElement('div');

  if (className !== '') {
    node.className = className;
  }

  return node;
}

/**
 * A `<span>` with a class.
 *
 * ⚠️ THE ELEMENT TYPE IS THE PARTIAL'S, NEVER THE ONE THE CSS WOULD ALSO
 * ACCEPT. Both hairlines and the `/` menu's icon column are `<span>`s there;
 * inside a flex container a `<div>` lays out identically, so a substitution
 * here is invisible on screen and is still a substitution.
 *
 * @param className
 */
function span(className: string): HTMLSpanElement {
  const node = document.createElement('span');

  if (className !== '') {
    node.className = className;
  }

  return node;
}

/** A hairline between two groups of controls — `<span>`, see {@link span}. */
function divider(): HTMLSpanElement {
  return span('tasks-rich-divider');
}

/**
 * A Font Awesome glyph.
 *
 * ⚠️ THE CLASS NAMES ARE COPIED, NEVER PICKED ON MEANING — the Blade's own
 * rule. `fa-diagram-successor`, `fa-quote-right`, `fa-arrow-up-right-from-square`,
 * `fa-link-slash`, `fa-grip-vertical`, `fa-face-smile`, `fa-list-check` and
 * `fa-note-sticky` are all one substitution away from a glyph that looks
 * about right and is not the one that was there.
 *
 * @param glyph
 */
function icon(glyph: string): HTMLElement {
  const node = document.createElement('i');

  node.className = 'fas ' + glyph;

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
 * ⚠️ NEVER `setAttribute(name, String(on))`. `editor.ts` asks
 * `hasAttribute()`, so a `"false"` is a yes.
 *
 * @param node
 * @param name
 * @param on
 */
function flag(node: Element, name: string, on: boolean): void {
  if (on) {
    node.setAttribute(name, '');
  }
}

/**
 * The tooltip a control carries into `labelButtons()`, plus its accessible
 * name.
 *
 * ⚠️ `data-rich-tip` AND `aria-label` CARRY THE SAME WORD, which is the
 * partial's shape: `editor.ts` builds `data-tip` from the tip and the
 * shortcut at wire time because only the browser knows whether the reader is
 * on a Mac, and the `aria-label` names the control either way.
 *
 * @param node
 * @param label
 * @param [key] The shortcut the tooltip advertises, where there is one.
 */
function named(node: Element, label: string, key?: string): void {
  node.setAttribute('aria-label', label);
  node.setAttribute('data-rich-tip', label);

  if (key !== undefined) {
    node.setAttribute('data-rich-key', key);
  }
}

/**
 * One formatting row: the twelve buttons and the two hairlines between them.
 *
 * @param into Where they go — the bubble, the bar, or the `A` popover.
 * @param labels
 */
function drawFormats(into: Element, labels: RichEditorLabels): void {
  FORMATS.forEach(function (item) {
    if ('divider' in item) {
      into.appendChild(divider());

      return;
    }

    const button = control('tasks-rich-button');

    button.setAttribute('data-rich-do', item.do);
    named(button, labels[item.label], item.key);
    button.appendChild(icon(item.icon));

    into.appendChild(button);
  });
}

/**
 * The sub-task button, which sits past a divider at the end of whichever row
 * it is on.
 *
 * ⚠️ NOT A FORMATTING BUTTON, which is why the divider comes with it.
 * Everything to its left changes how the words look; this one takes the
 * words and makes a piece of work out of them, and the prose is left exactly
 * as it was.
 *
 * @param into
 * @param labels
 */
function drawSubtask(into: Element, labels: RichEditorLabels): void {
  into.appendChild(divider());

  const button = control('tasks-rich-button');

  button.setAttribute('data-rich-subtask', '');
  named(button, labels.subtask, 'mod+shift+Enter');
  button.appendChild(icon('fa-diagram-successor'));

  into.appendChild(button);
}

/**
 * The formats, drawn over the words the moment some are selected.
 *
 * ⚠️ `role="group"`, NOT A TOOLBAR AND NOT A MENU. Focus is not trapped in
 * it and it does not walk with the arrow keys — the caret's own keys have to
 * keep working while it is up. A port that reaches for `role="toolbar"`
 * because the thing looks like a toolbar breaks the caret.
 *
 * ⚠️ AND `[data-rich-bubble]` IS THE GATE FOR THE WHOLE NOTE-SHAPED CHROME,
 * not only for this element: `selectionchange`, the hover margin, the lift,
 * and ⌘⇧↑/⌘⇧↓ are all wired on its presence.
 *
 * @param spec
 * @param labels
 */
function drawBubble(spec: RichEditorSpec, labels: RichEditorLabels): HTMLElement {
  const bubble = box('tasks-rich-bubble');

  bubble.setAttribute('data-rich-bubble', '');
  bubble.hidden = true;
  bubble.setAttribute('role', 'group');
  bubble.setAttribute('aria-label', labels.format);

  drawFormats(bubble, labels);

  if (spec.subtasks === true) {
    drawSubtask(bubble, labels);
  }

  return bubble;
}

/**
 * The margin's three pieces, in the order the partial draws them: the `+`,
 * the grip, and the line showing where a dragged block would land.
 *
 * ⚠️ ALL THREE SHIP HIDDEN. `placeGutter()` flips the first two per pointer
 * position and `showLanding()` flips the third; they belong to the line
 * being pointed at, and there is no such line the rest of the time.
 *
 * ⚠️ THE `+` CARRIES THE SAME `data-rich-insert` THE BAR'S OWN `+` CARRIES —
 * one handler, one menu, one set of blocks.
 *
 * @param labels
 */
function drawGutter(labels: RichEditorLabels): HTMLElement[] {
  const plus = control('tasks-rich-plus');

  plus.setAttribute('data-rich-insert', '');
  plus.setAttribute('data-rich-plus', '');
  plus.hidden = true;
  named(plus, labels.insert);
  plus.setAttribute('aria-haspopup', 'true');
  plus.setAttribute('aria-expanded', 'false');
  plus.appendChild(icon('fa-plus'));

  // ⚠️ THE TOOLTIP NAMES ONE DIRECTION AND THE KEYS DO BOTH, which is what a
  // shortcut line can say: `shortcutLabel()` prints ⌘⇧↑ from this, and ⌘⇧↓
  // is the same chord the other way.
  const move = control('tasks-rich-move');

  move.setAttribute('data-rich-move', '');
  move.hidden = true;
  named(move, labels.moveBlock, 'mod+shift+ArrowUp');
  move.appendChild(icon('fa-grip-vertical'));

  // ⚠️ `aria-hidden`: it is feedback about a pointer gesture, and there is
  // nothing here to read.
  const drop = box('tasks-rich-drop');

  drop.setAttribute('data-rich-drop', '');
  drop.hidden = true;
  drop.setAttribute('aria-hidden', 'true');

  return [plus, move, drop];
}

/**
 * The `/` menu.
 *
 * ⚠️ BUILT HERE RATHER THAN BY `editor.ts`, exactly as the Blade built it
 * rather than leaving it to the browser: the rows are translations, and
 * `editor.ts` shows this menu, filters it, walks it with the arrow keys and
 * appends the task results to it without ever having to name a single item.
 *
 * ⚠️ `[data-rich-menu-blocks]` IS READ BY NOTHING and is kept anyway.
 * Grepped over `resources/`, `app/` and `tests/`: one hit, its own. It is
 * structural — it is what puts the blocks ahead of `[data-rich-menu-tasks]`
 * and `[data-rich-menu-empty]`, both of which ARE read — and removing it
 * would flatten that order into "whatever order the appends happened in".
 *
 * ⚠️ THE `needs` FILTER LEAVES A ROW OUT, it does not hide it. The keyboard
 * walk queries `[data-insert-pick]` and steps over anything without it,
 * which is how the three rules and the "Insert" heading are skipped — a
 * hidden row would be a row the filter has to keep re-hiding.
 *
 * @param spec
 * @param labels
 */
function drawMenu(spec: RichEditorSpec, labels: RichEditorLabels): HTMLElement {
  const menu = box('tasks-rich-menu');

  menu.setAttribute('data-rich-menu', '');
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', labels.insert);
  // ⚠️ A WORD, NOT A LABEL FOR THIS ELEMENT. The `[[` picker builds one row
  // that is not a result — "Write “Cash-up”" — and `editor.ts` owns the
  // caret and the menu but never a sentence.
  menu.setAttribute('data-rich-wiki-label', labels.wikiWrite);

  const head = box('tasks-rich-menu-head');

  head.textContent = labels.insert;
  menu.appendChild(head);

  const blocks = box('');

  blocks.setAttribute('data-rich-menu-blocks', '');

  INSERTS.forEach(function (item) {
    if ('rule' in item) {
      const rule = box('tasks-rich-menu-rule');

      rule.setAttribute('data-rich-menu-rule', '');
      blocks.appendChild(rule);

      return;
    }

    const wanted = item.needs === undefined
      || (item.needs === 'uploads' && (spec.uploads === true || spec.uploads === 'inline'))
      || (item.needs === 'inline' && spec.uploads === 'inline')
      || (item.needs === 'mentions' && spec.mentions === true)
      || (item.needs === 'tasks' && spec.taskLinks === true);

    if (!wanted) {
      return;
    }

    const row = control('tasks-rich-menu-item');

    row.setAttribute('role', 'menuitem');
    row.setAttribute('data-insert-pick', item.do);
    // ⚠️ THE TYPED QUERY IS MATCHED AGAINST THIS, lowercased, so it must be
    // the word on screen in the reader's own language — a menu that filtered
    // on an English key while showing Italian would answer "tabella" with
    // nothing.
    row.setAttribute('data-insert-label', labels[item.label]);

    const glyph = span('tasks-rich-menu-glyph');

    if (item.glyph !== undefined) {
      glyph.textContent = item.glyph;
    } else {
      glyph.appendChild(icon(item.icon as string));
    }

    const word = span('');

    word.textContent = labels[item.label];

    row.appendChild(glyph);
    row.appendChild(word);
    blocks.appendChild(row);
  });

  menu.appendChild(blocks);

  // Where `editor.ts` puts what the page answered `tasks:rich-task-query`
  // with. Empty, and hidden, until then.
  const tasks = box('');

  tasks.setAttribute('data-rich-menu-tasks', '');
  menu.appendChild(tasks);

  // ⚠️ ONLY EVER SEEN INSIDE A KIND. With the blocks on offer there is
  // always something to choose, so the menu simply closes when a query
  // matches none of them; once the reader has said "Task" the menu has to
  // stay open and say that this search found nothing, or it would look as
  // though choosing Task had done nothing at all.
  const blank = box('tasks-rich-menu-empty');

  blank.setAttribute('data-rich-menu-empty', '');
  blank.hidden = true;
  blank.textContent = labels.noMatches;
  menu.appendChild(blank);

  return menu;
}

/**
 * The link panel — two fields and two buttons.
 *
 * ⚠️ A PANEL, NOT A `window.prompt`. The prompt it replaces could ask for
 * one thing, so the words a link is made of could never be edited and an
 * empty answer had to mean "leave it alone" — which is also what pressing
 * Cancel means, and the two were indistinguishable.
 *
 * ⚠️ THE TWO `<input>`s ARE THE ONLY PART OF THIS WHOLE COMPONENT THAT MAY
 * TAKE FOCUS. `KEEPS_FOCUS` lists the two buttons and deliberately not the
 * fields, and `openLink()` ends by focusing and selecting the URL.
 *
 * @param labels
 */
function drawLinkPanel(labels: RichEditorLabels): HTMLElement {
  const panel = box('tasks-rich-link');

  panel.setAttribute('data-rich-link', '');
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', labels.link);

  const text = document.createElement('input');

  text.setAttribute('type', 'text');
  text.className = 'tasks-rich-link-field';
  text.setAttribute('data-rich-link-text', '');
  text.setAttribute('aria-label', labels.linkText);
  text.setAttribute('placeholder', labels.linkText);
  text.setAttribute('maxlength', '500');

  const url = document.createElement('input');

  url.setAttribute('type', 'url');
  url.className = 'tasks-rich-link-field';
  url.setAttribute('data-rich-link-url', '');
  url.setAttribute('aria-label', labels.linkUrl);
  url.setAttribute('placeholder', labels.linkUrl);
  url.setAttribute('maxlength', '2000');

  const actions = box('tasks-rich-link-actions');

  // Shown only where there is a link to take off — `openLink()` sets it on
  // every open.
  const remove = control('tasks-rich-link-drop');

  remove.setAttribute('data-rich-link-remove', '');
  remove.hidden = true;
  remove.textContent = labels.unlink;

  const apply = control('tasks-rich-link-apply');

  apply.setAttribute('data-rich-link-apply', '');
  apply.textContent = labels.linkApply;

  actions.appendChild(remove);
  actions.appendChild(apply);

  panel.appendChild(text);
  panel.appendChild(url);
  panel.appendChild(actions);

  return panel;
}

/**
 * The link popover — what a press on a link in editable prose answers with.
 *
 * ⚠️ ROW ORDER IS LOAD-BEARING: post-it, edit, remove, go. The post-it row
 * is FIRST because on a link to a note it is the whole point of pressing —
 * a note linked from a task is something to read, and reading it should not
 * cost the task somebody is in the middle of writing about it. `editor.ts`
 * sets every row on every open, because one popover serves every link in the
 * box.
 *
 * ⚠️ THE ADDRESS IS SHOWN. It is the one thing the prose does not say: the
 * words of a link are somebody's own sentence, and where they lead is
 * invisible until you are already there.
 *
 * @param labels
 */
function drawLinkMenu(labels: RichEditorLabels): HTMLElement {
  const menu = box('tasks-rich-link-menu');

  menu.setAttribute('data-rich-link-menu', '');
  menu.hidden = true;
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', labels.link);

  const address = span('tasks-rich-link-menu-url');

  address.setAttribute('data-rich-link-menu-url', '');

  const actions = box('tasks-rich-link-menu-actions');

  const rows: Array<{ hook: string; glyph: string; word: string; hidden?: boolean }> = [
    // ⚠️ ONLY FOR A LINK TO A NOTE, which `editor.ts` decides from the
    // ADDRESS when the popover opens — `/notes/{id}/open` and nothing else.
    { hook: 'data-rich-link-postit', glyph: 'fa-note-sticky', word: labels.notePostIt, hidden: true },
    { hook: 'data-rich-link-edit', glyph: 'fa-pen', word: labels.linkEdit },
    { hook: 'data-rich-link-off', glyph: 'fa-link-slash', word: labels.unlink },
    { hook: 'data-rich-link-go', glyph: 'fa-arrow-up-right-from-square', word: labels.linkOpen },
  ];

  rows.forEach(function (row) {
    const button = control('tasks-rich-link-menu-item');

    button.setAttribute(row.hook, '');

    if (row.hidden === true) {
      button.hidden = true;
    }

    const word = span('');

    word.textContent = row.word;

    button.appendChild(icon(row.glyph));
    button.appendChild(word);
    actions.appendChild(button);
  });

  menu.appendChild(address);
  menu.appendChild(actions);

  return menu;
}

/**
 * The table's handles: one on the left edge of the caret's row, one on the
 * top edge of its column, each opening its own menu (insert, move, delete;
 * the table itself last) or dragged to move its row or column; the tint
 * `proseEditor/tables.ts` lays over the row or column a menu or drag acts on,
 * and the line where a drag would drop it.
 *
 * ⚠️ HIDDEN UNTIL THE CARET IS IN A TABLE, and never shown by the old editor,
 * which has no hand on it: the module owns `hidden`, every position, and
 * `disabled` on a row the table cannot take (a row above the header, a move
 * past either end, the last column).
 *
 * @param labels
 */
function drawTableMenu(labels: RichEditorLabels): HTMLElement {
  const tools = box('tasks-rich-table-tools');

  tools.setAttribute('data-rich-table', '');
  tools.hidden = true;

  const mark = box('tasks-rich-table-mark');

  mark.setAttribute('data-rich-table-mark', '');
  tools.appendChild(mark);

  const drop = box('tasks-rich-table-drop');

  drop.setAttribute('data-rich-table-drop', '');
  drop.hidden = true;
  tools.appendChild(drop);

  type Row = { act: string; glyph: string; word: string } | null;
  const kinds: Array<{ kind: string; glyph: string; label: string; rows: Row[] }> = [
    {
      kind: 'row',
      glyph: 'fa-ellipsis-vertical',
      label: labels.tableRowMenu,
      rows: [
        { act: 'rowAbove', glyph: 'fa-arrow-up', word: labels.tableRowAbove },
        { act: 'rowBelow', glyph: 'fa-arrow-down', word: labels.tableRowBelow },
        null,
        { act: 'rowUp', glyph: 'fa-angles-up', word: labels.tableRowUp },
        { act: 'rowDown', glyph: 'fa-angles-down', word: labels.tableRowDown },
        null,
        { act: 'rowDelete', glyph: 'fa-xmark', word: labels.tableRowDelete },
        { act: 'tableDelete', glyph: 'fa-trash-can', word: labels.tableDelete },
      ],
    },
    {
      kind: 'col',
      glyph: 'fa-ellipsis',
      label: labels.tableColMenu,
      rows: [
        { act: 'colLeft', glyph: 'fa-arrow-left', word: labels.tableColLeft },
        { act: 'colRight', glyph: 'fa-arrow-right', word: labels.tableColRight },
        null,
        { act: 'colMoveLeft', glyph: 'fa-angles-left', word: labels.tableColMoveLeft },
        { act: 'colMoveRight', glyph: 'fa-angles-right', word: labels.tableColMoveRight },
        null,
        { act: 'colDelete', glyph: 'fa-xmark', word: labels.tableColDelete },
        { act: 'tableDelete', glyph: 'fa-trash-can', word: labels.tableDelete },
      ],
    },
  ];

  kinds.forEach(function (one) {
    const open = control('tasks-rich-table-open tasks-rich-table-open--' + one.kind);

    open.setAttribute('data-rich-table-open', one.kind);
    open.setAttribute('aria-label', one.label);
    open.setAttribute('data-tip', one.label);
    open.setAttribute('aria-haspopup', 'true');
    open.setAttribute('aria-expanded', 'false');
    open.appendChild(icon(one.glyph));

    const menu = box('tasks-rich-link-menu tasks-rich-table-menu');

    menu.setAttribute('data-rich-table-menu', one.kind);
    menu.hidden = true;
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', one.label);

    one.rows.forEach(function (row) {
      if (row === null) {
        menu.appendChild(span('tasks-rich-table-rule'));

        return;
      }

      const button = control('tasks-rich-link-menu-item');

      button.setAttribute('data-rich-table-do', row.act);

      const word = span('');

      word.textContent = row.word;

      button.appendChild(icon(row.glyph));
      button.appendChild(word);
      menu.appendChild(button);
    });

    tools.appendChild(open);
    tools.appendChild(menu);
  });

  return tools;
}

/**
 * The bar under the prose — the description's whole row, or the comment's
 * five controls.
 *
 * ⚠️ THE `/` MENU HAS A BUTTON TOO. Typing `/` is the fast way in and the
 * only one anybody discovers by accident; a reader who has never seen a
 * slash menu needs something to press. Same menu, same items.
 *
 * ⚠️ `.tasks-rich-pop-wrap` IS A STRUCTURAL CONTRACT, NOT A WRAPPER FOR
 * STYLING. `showPopover()` finds a panel's opener with
 * `panel.parentNode.querySelector('[aria-haspopup]')`, so the `A` button and
 * `[data-rich-pop]` must be SIBLINGS inside this one element or
 * `aria-expanded` stops tracking — and the wrapper is `position: relative`,
 * which is what the absolutely-positioned popover hangs off.
 *
 * @param spec
 * @param labels
 */
function drawBar(spec: RichEditorSpec, labels: RichEditorLabels): HTMLElement {
  const bar = box('tasks-rich-bar');

  const insert = control('tasks-rich-button');

  insert.setAttribute('data-rich-insert', '');
  named(insert, labels.insert);
  insert.setAttribute('aria-haspopup', 'true');
  insert.setAttribute('aria-expanded', 'false');
  insert.appendChild(icon('fa-plus'));
  bar.appendChild(insert);

  if (spec.compact !== true) {
    bar.appendChild(divider());

    const undo = control('tasks-rich-button');

    undo.setAttribute('data-rich-do', 'undo');
    named(undo, labels.undo, 'mod+Z');
    undo.appendChild(icon('fa-rotate-left'));
    bar.appendChild(undo);

    const redo = control('tasks-rich-button');

    redo.setAttribute('data-rich-do', 'redo');
    named(redo, labels.redo, 'mod+shift+Z');
    redo.appendChild(icon('fa-rotate-right'));
    bar.appendChild(redo);

    bar.appendChild(divider());

    drawFormats(bar, labels);

    if (spec.subtasks === true) {
      drawSubtask(bar, labels);
    }

    return bar;
  }

  // ⚠️ FORMATTING BEHIND ONE BUTTON, because a comment box is a single line
  // at rest and eleven icons under it read as a form. The popover holds
  // exactly the buttons the description shows on its row — nothing is
  // unavailable here, only one press further away.
  const wrap = box('tasks-rich-pop-wrap');

  const opener = control('tasks-rich-button');

  opener.setAttribute('data-rich-formats', '');
  named(opener, labels.format);
  opener.setAttribute('aria-haspopup', 'true');
  opener.setAttribute('aria-expanded', 'false');
  opener.appendChild(icon('fa-font'));

  const pop = box('tasks-rich-pop');

  pop.setAttribute('data-rich-pop', '');
  pop.hidden = true;
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', labels.format);
  drawFormats(pop, labels);

  wrap.appendChild(opener);
  wrap.appendChild(pop);
  bar.appendChild(wrap);

  const emoji = control('tasks-rich-button');

  emoji.setAttribute('data-rich-emoji', '');
  named(emoji, labels.emoji);
  emoji.setAttribute('aria-haspopup', 'true');
  emoji.setAttribute('aria-expanded', 'false');
  emoji.appendChild(icon('fa-face-smile'));
  bar.appendChild(emoji);

  if (spec.mentions === true) {
    const mention = control('tasks-rich-button');

    mention.setAttribute('data-rich-do', 'mention');
    named(mention, labels.mention);
    mention.appendChild(icon('fa-at'));
    bar.appendChild(mention);
  }

  if (spec.uploads === true || spec.uploads === 'inline') {
    const attach = control('tasks-rich-button');

    attach.setAttribute('data-rich-attach', '');
    named(attach, labels.attach);
    attach.appendChild(icon('fa-paperclip'));
    bar.appendChild(attach);
  }

  return bar;
}

/**
 * One box of prose: formatted as it is typed, with its buttons inside it.
 *
 * ⚠️ THE ELEMENT ORDER IS THE TAB ORDER AND THE STACKING ORDER — input,
 * bubble, plus, move, drop, menu, link panel, link popover, table menu, files,
 * bar. Every
 * control is a natural-tab-order `<button>` or `<input>` with no `tabindex`
 * anywhere, and the hidden panels drop out of the tab order because
 * `uikit.min.css` ships `[hidden] { display: none !important }`. The bar is
 * LAST, after every panel.
 *
 * ⚠️ THE CALLER OWNS THE HIDDEN FIELD. This builds the chrome and names the
 * field through `data-rich-value`; it does not draw it, exactly as the
 * partial does not. `TaskRichBox.tsx` and `NotePane.tsx` each draw their own.
 *
 * @param spec This box's own arguments.
 * @param labels The forty words, resolved by the server.
 * @returns The `[data-rich]` wrapper, ready to be put into a host. Nothing
 *      reconciles it afterwards: `web/rich/editor.ts` is its only writer
 *      from here on.
 */
export function buildRichEditor(spec: RichEditorSpec, labels: RichEditorLabels): HTMLElement {
  const rows = spec.rows === undefined ? 0 : spec.rows;
  const wantsBubble = spec.bubble === true;
  // The margin comes with the shape unless a caller says the paper is too
  // narrow for one.
  const wantsGutter = wantsBubble && spec.gutter !== false;

  const root = box('tasks-rich');

  if (rows > 0) {
    root.classList.add('tasks-rich--reserved');
  }

  if (spec.compact === true) {
    root.classList.add('tasks-rich--compact');
  }

  if (wantsBubble) {
    root.classList.add('tasks-rich--bubble');
  }

  if (wantsGutter) {
    root.classList.add('tasks-rich--margin');
  }

  root.id = spec.box;

  if (rows > 0) {
    // ⚠️ WRITTEN AS THE WHOLE `style` ATTRIBUTE, not through
    // `style.setProperty`, so the bytes are the partial's and a host that
    // later overrides `--rich-rows` inline (`TaskRichBox.tsx` does, at the
    // 640px fold) is writing over exactly what the server used to write.
    root.setAttribute('style', '--rich-rows: ' + String(rows) + ';');
  }

  root.setAttribute('data-rich', '');
  root.setAttribute('data-rich-value', spec.value);
  flag(root, 'data-rich-mentions', spec.mentions === true);
  flag(root, 'data-rich-tasks', spec.taskLinks === true);
  flag(root, 'data-rich-uploads', spec.uploads === true || spec.uploads === 'inline');

  if (spec.uploads === 'inline') {
    // `editor.ts` reads the value: every file into the prose, no tray.
    root.setAttribute('data-rich-uploads', 'inline');
  }

  // `.tasks-markdown` so the prose inside is styled exactly as the same
  // prose is everywhere else it is rendered.
  const input = box('tasks-rich-input tasks-markdown');

  input.setAttribute('contenteditable', 'true');
  input.setAttribute('data-rich-input', '');
  input.setAttribute('role', 'textbox');
  input.setAttribute('aria-multiline', 'true');
  input.setAttribute('aria-label', spec.label);
  input.setAttribute('data-placeholder', spec.placeholder);

  if (spec.richHtml !== undefined && spec.richHtml !== '') {
    // ⚠️ THE RENDERER'S OUTPUT AND NOTHING ELSE — see `RichEditorSpec`.
    // Left empty, the box must stay genuinely empty: the placeholder is
    // `.tasks-rich-input:empty::before`, and one whitespace text node would
    // take it away.
    input.innerHTML = spec.richHtml;
  }

  root.appendChild(input);

  if (wantsBubble) {
    root.appendChild(drawBubble(spec, labels));

    if (wantsGutter) {
      drawGutter(labels).forEach(function (node) {
        root.appendChild(node);
      });
    }
  }

  root.appendChild(drawMenu(spec, labels));
  root.appendChild(drawLinkPanel(labels));
  root.appendChild(drawLinkMenu(labels));
  root.appendChild(drawTableMenu(labels));

  if (spec.uploads === true) {
    // Files chosen from the bar, before the comment carrying them is posted.
    // Filled by `editor.ts`; empty and out of the way until then.
    const tray = box('tasks-rich-files');

    tray.setAttribute('data-rich-files', '');
    tray.hidden = true;
    root.appendChild(tray);
  }

  if (!wantsBubble) {
    root.appendChild(drawBar(spec, labels));
  }

  return root;
}

/**
 * Put a box's chrome into `host` — unless `host` already holds an unbound one.
 *
 * ⚠️ `mountEditorBox` DRAWS THE CHROME ITSELF, SYNCHRONOUSLY, BEFORE THE
 * ENGINE'S CHUNK ARRIVES (hosts look the box up by id right after mounting),
 * and the post-it draws its own beside a mirror field. Either way the engine's
 * mount adopts that markup instead of replacing it, which would orphan every
 * reference a host already took. A host with nothing in it, or a bound box
 * (`data-rich-wired`), gets a fresh one, exactly as before.
 */
export function drawChrome(host: HTMLElement, spec: RichEditorSpec, labels: RichEditorLabels): void {
  // ⚠️ `data-rich-adopt`: the dispatcher's box, which the old editor's load-time sweep may have bound
  // already (it wires every `[data-rich]` when its chunk evaluates, before this mount runs). Still ours.
  if (host.querySelector('[data-rich-adopt], [data-rich] [data-rich-input]:not([data-rich-wired])') === null) {
    host.replaceChildren(buildRichEditor(spec, labels));
  }
}

/**
 * A box's `tasks:rich-upload` listener over one upload port — shared by
 * `mountRichBox` and the web Notes screen's `mountNoteEditor()`.
 *
 * @param upload Resolves the stored file, or null on a refusal.
 */
export function answerUploads(upload: (file: File, image: boolean) => Promise<StoredUpload | null>): (event: Event) => void {
  return (event: Event): void => {
    const detail = (event as CustomEvent<{
      file?: File;
      image?: boolean;
      done?: (stored: StoredUpload) => void;
      failed?: () => void;
    }>).detail ?? {};

    const file = detail.file;

    if (file === undefined) {
      detail.failed?.();

      return;
    }

    void upload(file, detail.image ?? false).then(
      (stored) => {
        if (stored === null) {
          detail.failed?.();

          return;
        }

        detail.done?.(stored);
      },
      // A rejecting port (a bridge error, a thrown promise) must still
      // resolve the chip, or it spins `is-working` forever.
      () => detail.failed?.()
    );
  };
}
