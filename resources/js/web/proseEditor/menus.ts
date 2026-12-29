/**
 * B4 (collaborative-editing plan §7 P1): the `@` people menu, the `/` insert menu with its task and note links,
 * the `[[` wiki menu, the emoji grid, their placement and keys (M1–M5, K5, T6).
 *
 * Reference: `rich/editor.ts` `openMentions`/`insertMention`, `openInsert`/`closeInsert`, `openLinks`,
 * `insertTaskLink`, `insertWikiLink`, `runInsert`, `openEmoji`, `placeMenu`, the `input` and `keydown` handlers.
 *
 * ⚠️ THE MENUS ARE THE CHROME'S OWN DOM (`[data-rich-menu]`, rows Blade/`chrome.ts` drew) AND THE ONLY STATE IS
 * ATTRIBUTES ON THE BOX (`data-rich-slash`, `-slash-query`, `-link-kind`, `-wiki`), as in the old editor: a fill that
 * swaps the document state loses nothing. Panels signal open/closed through `hidden` or by building/removing
 * `[data-mention-menu]`; B1 turns that into `aria-expanded` and `tasks:rich-popout`, so nothing here dispatches them.
 *
 * ⚠️ A TRIGGER IS READ FROM A LOCAL DOCUMENT CHANGE (the old `input` event), never from a remote transaction or a
 * selection move. Keys are claimed ONLY while a menu is open (this module is first in PRECEDENCE).
 */
import { EMOJI } from '@piju/core/prose/emoji';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';

import type { LinkGroup, Person } from '../rich/host';
import { mentionLabel, mentionQuery, safeHref, taskQuery, wikiQuery, wikiTitle } from '../rich/text';
import { openLineBelow } from './blocks';
import { format } from './commands';
import { schema } from './schema';
import { askForFiles } from './uploads';
import { REMOTE_META, type BoxContext, type ChromeHandlersOf, type PluginsOf } from './types';

/** What `editor.ts`'s `BLOCK_ACTIONS` calls a block: it replaces or inserts one, so it is not offered in a table cell. */
const BLOCK_ACTIONS = new Set(['p', 'h1', 'h2', 'h3', 'quote', 'pre', 'hr', 'table', 'insertUnorderedList', 'insertOrderedList', 'checklist']);

/** Every kind of row the keyboard walks and a press picks. */
const PICKS = '[data-mention-pick], [data-task-pick], [data-wiki-new], [data-insert-pick]';

/** Everybody a mention could reach, per engine (the old editor's own, module-wide). */
let people: Person[] = [];

/** The roster's `knowPeople(list)`: who the `@` menu can offer. A person needs an id and a name to be a chip. */
export function knowPeople(list: unknown): void {
  people = Array.isArray(list)
    ? (list as Array<Person | null>).filter((person): person is Person => !!(person && person.id != null && person.name))
    : [];
}

/** The people a half-typed handle could mean (`matches`, verbatim). */
function matches(query: string): Person[] {
  const needle = String(query || '').toLowerCase();

  return people.filter((person) => needle === ''
    || String(person.username || '').toLowerCase().indexOf(needle) === 0
    || String(person.name || '').toLowerCase().indexOf(needle) !== -1).slice(0, 6);
}

const menuOf = (box: Element): HTMLElement | null => box.querySelector<HTMLElement>('[data-rich-menu]');
const slashLength = (box: Element): number => Number(box.getAttribute('data-rich-slash') || 0) || 0;
const linkKind = (box: Element): string => box.getAttribute('data-rich-link-kind') || '';

function inCell(ctx: BoxContext): boolean {
  const { $from } = ctx.view.state.selection;

  for (let depth = $from.depth; depth > 0; depth--) {
    if (['table_cell', 'table_header'].includes($from.node(depth).type.name)) {
      return true;
    }
  }

  return false;
}

/**
 * M5: the menu level with the caret, below it unless the window has no room, never above the box's top. Fails soft.
 * ⚠️ ONLY THE TOP, as in the old editor: the sheet's own `left` stands.
 */
function placeMenu(ctx: BoxContext, menu: HTMLElement): void {
  try {
    const { box, input, view } = ctx;
    let caret: { top: number; bottom: number } = view.coordsAtPos(view.state.selection.head);

    // ⚠️ AN EMPTY BOX HAS NO CARET TO MEASURE (the old editor's collapsed range has none): the input's own
    // first line stands in. PM does measure an empty paragraph, 7px lower, so the box is asked, not the rect.
    // Only the WHOLE box: an empty line inside a note has a caret worth measuring (the old editor jumped to the top).
    if (view.state.doc.content.size <= 2 || (!caret.top && !caret.bottom)) {
      const at = input.getBoundingClientRect();

      caret = { top: at.top, bottom: at.top + 20 };
    }

    const boxAt = box.getBoundingClientRect();
    const height = menu.offsetHeight || 0;
    let top = caret.bottom - boxAt.top + 4;

    if (window.innerHeight && caret.bottom + height + 8 > window.innerHeight) {
      top = caret.top - boxAt.top - height - 4;
    }

    menu.style.top = Math.max(0, top) + 'px';
    menu.style.bottom = 'auto';
  } catch {
    // The sheet's own placement stands: a menu in the wrong place rather than none.
  }
}

/** The first row the keyboard would land on. */
function markFirst(menu: Element): void {
  const options = Array.from(menu.querySelectorAll<HTMLElement>(PICKS)).filter((option) => !option.hidden);

  options.forEach((option) => option.classList.remove('is-active'));
  options[0]?.classList.add('is-active');
}

/** Delete the `/query` or `@handle` the caret is after. */
function takeBack(ctx: BoxContext, length: number): void {
  const { state } = ctx.view;
  const { empty, $from } = state.selection;
  const size = Math.min(length, $from.parentOffset);

  if (length > 0 && empty && size > 0) {
    ctx.view.dispatch(state.tr.delete($from.pos - size, $from.pos));
  }
}

/** Replace the last `length` characters before the caret with `content`, the caret after it. */
function replaceBefore(ctx: BoxContext, length: number, content: PMNode): void {
  const { state } = ctx.view;
  const { empty, $from } = state.selection;

  if (!empty) {
    return;
  }

  const tr = state.tr.replaceWith($from.pos - Math.min(length, $from.parentOffset), $from.pos, content);

  ctx.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map($from.pos, 1))));
}

// ------------------------------------------------------------------ the `@` menu

function closeMentions(box: Element): void {
  box.querySelector('[data-mention-menu]')?.remove();
}

/** M1: the people a half-typed handle could mean. `length` is the handle with its `@`. */
function openMentions(ctx: BoxContext, query: string, length: number): void {
  const { box } = ctx;

  closeMentions(box);

  const found = matches(query);

  if (found.length === 0) {
    return;
  }

  const menu = box.ownerDocument.createElement('div');

  menu.className = 'tasks-mention-menu';
  menu.setAttribute('data-mention-menu', String(length));

  found.forEach((person, index) => {
    const option = box.ownerDocument.createElement('button');

    option.type = 'button';
    option.className = 'tasks-mention-option' + (index === 0 ? ' is-active' : '');
    option.setAttribute('data-mention-id', String(person.id));
    option.setAttribute('data-mention-pick', person.username || '');
    option.setAttribute('data-mention-name', person.name);
    option.textContent = mentionLabel(person);
    menu.appendChild(option);
  });

  box.appendChild(menu);
  placeMenu(ctx, menu);
}

/**
 * Replace the half-typed handle with a chip. ⚠️ `{id}` only goes in the document; the name is the picking reader's
 * own, so it goes in `ctx.names` BEFORE the node view draws it (§4.1).
 */
function insertMention(ctx: BoxContext, id: string, name: string, length: number): void {
  // The shape `toMarkdown` accepts: anything else would look like a mention and store none.
  if (!/^\d{1,18}$/.test(id)) {
    return;
  }

  ctx.names.set(id, name);
  replaceBefore(ctx, length, schema.nodes.mention.create({ id }));
}

// ------------------------------------------------------------------ the `/` menu

/** Show the `/` menu keeping the rows the query matches. @returns whether anything was left to show. */
function openInsert(ctx: BoxContext, query: string, length: number): boolean {
  const { box } = ctx;
  const menu = menuOf(box);

  if (menu === null) {
    return false;
  }

  closeMentions(box);

  const needle = String(query || '').trim().toLowerCase();
  const kind = linkKind(box);
  const cell = inCell(ctx);
  let kept = 0;

  for (const item of Array.from(menu.querySelectorAll<HTMLElement>('[data-insert-pick]'))) {
    const label = String(item.getAttribute('data-insert-label') || '').toLowerCase();
    // ⚠️ NO BLOCKS INSIDE A KIND, and none in a table cell (where a block cannot be stored).
    const wanted = kind === '' && (needle === '' || label.includes(needle)) && !(cell && BLOCK_ACTIONS.has(item.getAttribute('data-insert-pick') as string));

    item.hidden = !wanted;
    item.classList.remove('is-active');
    kept += wanted ? 1 : 0;
  }

  for (const rule of Array.from(menu.querySelectorAll<HTMLElement>('[data-rich-menu-rule]'))) {
    rule.hidden = kind !== '' || needle !== '';
  }

  const hasTasks = menu.querySelector('[data-rich-menu-tasks] [data-task-pick], [data-rich-menu-tasks] [data-wiki-new]') !== null;

  // ⚠️ REMEMBERED EVEN WITH NOTHING TO SHOW: the tasks arrive a request later and re-run this filter.
  box.setAttribute('data-rich-slash', String(length));
  box.setAttribute('data-rich-slash-query', String(query || ''));

  const blank = menu.querySelector<HTMLElement>('[data-rich-menu-empty]');

  if (blank !== null) {
    blank.hidden = kind === '' || hasTasks;
  }

  // Inside a kind the menu stays open with nothing in it; over the blocks a query matching none closes it.
  if (kept === 0 && !hasTasks && kind === '') {
    menu.hidden = true;

    return false;
  }

  const head = menu.querySelector<HTMLElement>('.tasks-rich-menu-head');

  if (head !== null) {
    head.hidden = kept === 0;
  }

  menu.hidden = false;
  markFirst(menu);
  placeMenu(ctx, menu);

  return true;
}

/** Put the `/` menu away and forget what it stood in for (its trigger, kind and task rows). */
function closeInsert(box: Element): void {
  const menu = menuOf(box);

  if (menu !== null) {
    menu.hidden = true;

    const tasks = menu.querySelector('[data-rich-menu-tasks]');

    if (tasks !== null) {
      tasks.textContent = '';
    }
  }

  // ⚠️ THE KIND, so the next `/` is the block menu again; the TRIGGER, or the next `/` pick would write `[[Title]]`.
  for (const name of ['slash', 'slash-query', 'link-kind', 'wiki']) {
    box.removeAttribute('data-rich-' + name);
  }
}

// ------------------------------------------------------------------ emoji

function closeEmoji(box: Element): void {
  const grid = box.querySelector<HTMLElement>('[data-rich-emoji-grid]');

  if (grid !== null) {
    grid.hidden = true;
  }
}

/** M4: the grid, built the first time it is asked for. */
function openEmoji(ctx: BoxContext): void {
  const { box } = ctx;

  closeMentions(box);
  closeInsert(box);

  let grid = box.querySelector<HTMLElement>('[data-rich-emoji-grid]');

  if (grid === null) {
    const made = box.ownerDocument.createElement('div');

    made.className = 'tasks-rich-emoji';
    made.setAttribute('data-rich-emoji-grid', '');

    for (const character of EMOJI) {
      const option = box.ownerDocument.createElement('button');

      option.type = 'button';
      option.className = 'tasks-rich-emoji-option';
      option.setAttribute('data-emoji-pick', character);
      option.textContent = character;
      made.appendChild(option);
    }

    box.appendChild(made);
    grid = made;
  }

  grid.hidden = false;
  placeMenu(ctx, grid);
}

// ------------------------------------------------------------------ what a pick does

/** Ask the page for task or note links (it debounces: `LINK_WAIT`). `query: null` says the lookup is over. */
function askLinks(box: Element, query: string | null, length: number): void {
  box.dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query, length } }));
}

/** T6: one row of the `/` menu. The typed `/query` goes first; `length === 0` is "opened from a button". */
function runInsert(ctx: BoxContext, action: string, length: number): void {
  const { box, view } = ctx;

  view.focus();

  // ⚠️ THE `+` INSERTS, THE `/` CONVERTS: a block from a button goes on a fresh line, never over the caret's.
  if (length === 0 && BLOCK_ACTIONS.has(action)) {
    openLineBelow(ctx);
  }

  // ⚠️ THE SECOND STEP, NOT AN INSERTION: it keeps the `/` (only the words that found the row go), so the caret sits
  // in an empty query that now belongs to this kind.
  if (action.indexOf('link-') === 0) {
    if (length > 1) {
      takeBack(ctx, length - 1);
    } else if (length === 0) {
      view.dispatch(view.state.tr.insertText('/'));
    }

    box.setAttribute('data-rich-link-kind', action.slice(5));
    openInsert(ctx, '', 1);
    askLinks(box, '', 1);

    return;
  }

  takeBack(ctx, length);

  if (action === 'emoji') {
    openEmoji(ctx);
  } else if (action === 'image' || action === 'attach') {
    askForFiles(ctx, action === 'image');
  } else {
    // Everything else is the bar's own action: lists, headings, the checklist, link and table by `DO_EVENT`.
    format(ctx, action);
  }
}

/** M2: a task or note as an ordinary link, which is what `[Title](/tasks/items/12/open)` stores. */
function insertTaskLink(ctx: BoxContext, url: string, title: string, length: number): void {
  const href = safeHref(url);

  if (href !== '') {
    replaceBefore(ctx, length, schema.text(title, [schema.marks.link.create({ href })]));
  }
}

/** M3: `[[title]]` as the wiki atom; a title the parser would not read is refused. `length` takes the trigger. */
function insertWikiLink(ctx: BoxContext, title: string, length: number, href: string | null): void {
  const words = wikiTitle(String(title == null ? '' : title).replace(/\s+/g, ' '));

  if (words !== '') {
    // The picked note's own address, so the atom draws as written (not "unwritten") until the next fill.
    ctx.wikis.set(words, href);
    replaceBefore(ctx, length, schema.nodes.wiki.create({ title: words }));
  }
}

/** A press on a row of any of the menus. */
function pick(ctx: BoxContext, row: HTMLElement): void {
  const { box } = ctx;

  if (!ctx.view.editable) {
    return;
  }

  // Read BEFORE `closeInsert` forgets the trigger.
  const wiki = box.hasAttribute('data-rich-wiki');
  const people = box.querySelector('[data-mention-menu]');
  const length = people !== null ? Number(people.getAttribute('data-mention-menu')) : slashLength(box);

  closeMentions(box);

  if (row.hasAttribute('data-insert-pick')) {
    closeInsert(box);
    runInsert(ctx, row.getAttribute('data-insert-pick') as string, length);

    return;
  }

  closeInsert(box);

  if (wiki) {
    // A note carries its title; the "write" row carries the query.
    insertWikiLink(ctx, (row.getAttribute('data-task-title') || row.getAttribute('data-wiki-new')) as string, length, row.getAttribute('data-task-pick'));
  } else if (row.hasAttribute('data-task-pick')) {
    insertTaskLink(ctx, row.getAttribute('data-task-pick') as string, row.getAttribute('data-task-title') as string, length);
  } else {
    insertMention(ctx, row.getAttribute('data-mention-id') as string, row.getAttribute('data-mention-name') as string, length);
  }
}

/**
 * The roster's `showLinks(box, groups, length)`: the host's answer to `tasks:rich-task-query`. The list is handed
 * in, never fetched; it lands in the same menu as the blocks, and only the kind the reader stepped into is shown.
 */
export function showLinks(ctx: BoxContext, groups: LinkGroup[], length: number): void {
  const { box } = ctx;
  const menu = menuOf(box);
  const into = menu?.querySelector('[data-rich-menu-tasks]') ?? null;

  if (menu === null || into === null) {
    return;
  }

  into.textContent = '';

  const kind = linkKind(box);

  for (const group of Array.isArray(groups) ? groups : []) {
    if (!group || !Array.isArray(group.items) || group.items.length === 0 || kind === '' || group.key !== kind) {
      continue;
    }

    const heading = box.ownerDocument.createElement('div');

    heading.className = 'tasks-rich-menu-head';
    heading.textContent = group.label || '';
    into.appendChild(heading);

    for (const item of group.items.slice(0, 8)) {
      if (!item || !item.url) {
        continue;
      }

      const option = box.ownerDocument.createElement('button');

      option.type = 'button';
      option.className = 'tasks-rich-menu-item';
      option.setAttribute('role', 'menuitem');
      option.setAttribute('data-task-pick', item.url);
      option.setAttribute('data-task-title', item.title || '');
      option.textContent = (item.done ? '✓ ' : '') + (item.title || '');
      into.appendChild(option);
    }
  }

  // ⚠️ AND ONE ROW THAT IS NOT A RESULT, offered even beside matches: `[[` is how somebody names a note not yet written.
  const typed = String(box.getAttribute('data-rich-slash-query') || '').trim();

  if (box.hasAttribute('data-rich-wiki') && typed !== '' && !typed.includes('[') && !typed.includes(']')) {
    const write = box.ownerDocument.createElement('button');
    const label = String(menu.getAttribute('data-rich-wiki-label') || '');

    write.type = 'button';
    write.className = 'tasks-rich-menu-item tasks-rich-menu-item--new';
    write.setAttribute('role', 'menuitem');
    write.setAttribute('data-wiki-new', typed);
    write.textContent = label === '' ? typed : label + ' “' + typed + '”';
    into.appendChild(write);
  }

  openInsert(ctx, box.getAttribute('data-rich-slash-query') || '', Number(length) || slashLength(box));
}

// ------------------------------------------------------------------ triggers and keys

/** What a local document change means for the menus: the old `input` handler. */
function typed(ctx: BoxContext): void {
  const { box, view } = ctx;
  const { empty, $from } = view.state.selection;
  // The text node the caret is in, up to the caret (the old DOM's `anchorNode`); anywhere else it does nothing.
  const node = $from.textOffset > 0 ? $from.parent.child($from.index()) : $from.nodeBefore;

  if (!empty || node === null || !node.isText) {
    return;
  }

  const before = String(node.text).slice(0, $from.textOffset || undefined);
  const query = box.hasAttribute('data-rich-mentions') ? mentionQuery(before) : null;

  if (query !== null) {
    closeInsert(box);
    openMentions(ctx, query, query.length + 1);

    return;
  }

  // ⚠️ `[[` IS ASKED BEFORE `/`: a title can hold a slash (`[[Rota 9/10]]`), and the block menu must not open over it.
  const titled = box.hasAttribute('data-rich-tasks') ? wikiQuery(before) : null;

  if (titled !== null) {
    closeMentions(box);
    // ⚠️ THE KIND IS FORCED: `[[` means a note by definition, so the `/` menu's second step is skipped.
    box.setAttribute('data-rich-wiki', '');
    box.setAttribute('data-rich-link-kind', 'notes');
    openInsert(ctx, titled, titled.length + 2);
    askLinks(box, titled, titled.length + 2);

    return;
  }

  const wanted = taskQuery(before);

  if (wanted === null) {
    closeMentions(box);
    closeInsert(box);

    // ⚠️ AND THE PAGE IS TOLD THE QUERY IS OVER, or its pending answer re-opens the menu over prose typed past it.
    if (box.hasAttribute('data-rich-tasks')) {
      askLinks(box, null, 0);
    }

    return;
  }

  openInsert(ctx, wanted, wanted.length + 1);

  // Not asked until a kind has been chosen: the answer to `/head` would be thrown away on arrival.
  if (box.hasAttribute('data-rich-tasks') && linkKind(box) !== '') {
    askLinks(box, wanted, wanted.length + 1);
  }
}

/** The plugin state: whether the last transaction was a LOCAL document change (remote ones open nothing). */
const local = new PluginKey<boolean>('menus');

/** K5: the open menu, or null. */
function openMenu(box: Element): Element | null {
  const menu = menuOf(box);

  return box.querySelector('[data-mention-menu]') ?? (menu !== null && !menu.hidden ? menu : null);
}

export const plugins: PluginsOf = (ctx) => [
  new Plugin({
    key: local,
    state: {
      init: () => false,
      apply: (tr) => tr.docChanged && !tr.getMeta(REMOTE_META),
    },
    view: () => ({
      update(view) {
        if (local.getState(view.state) === true) {
          typed(ctx);
        }
      },
    }),
    props: {
      // ⚠️ ONLY WHILE A MENU IS OPEN: Enter and the arrows are everybody else's otherwise. Escape is B1's (T8).
      handleKeyDown(_view, event) {
        const menu = openMenu(ctx.box);
        const options = menu === null ? [] : Array.from(menu.querySelectorAll<HTMLElement>(PICKS)).filter((option) => !option.hidden);

        if (options.length === 0 || event.key === 'Escape') {
          return false;
        }

        const active = menu!.querySelector<HTMLElement>('.is-active');
        const at = active === null ? -1 : options.indexOf(active);

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          active?.classList.remove('is-active');
          options[(at + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length].classList.add('is-active');

          // ⚠️ ⌘⇧↑/↓ IS ALSO K3's: the old ⌘ handler ran first and moved the block, then this one moved the row.
          if (event.shiftKey && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();

            return false;
          }
        } else if (event.key === 'Enter' || event.key === 'Tab') {
          active?.click();
        } else {
          return false;
        }

        event.preventDefault();

        return true;
      },
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = (ctx) => [
  // The caret is where a pick must land, so a press on a row of the people, task or wiki menus keeps it there.
  { selector: '[data-mention-pick], [data-task-pick], [data-wiki-new]', event: 'mousedown', run: (_row, event) => event.preventDefault() },
  {
    // The `+`: the same menu `/` opens with nothing typed, so nothing to take back.
    selector: '[data-rich-insert]',
    run: () => {
      const menu = menuOf(ctx.box);

      if (menu !== null && !menu.hidden) {
        closeInsert(ctx.box);

        return;
      }

      closeEmoji(ctx.box);
      ctx.view.focus();
      openInsert(ctx, '', 0);
    },
  },
  {
    selector: '[data-rich-emoji]',
    run: () => {
      ctx.view.focus();
      openEmoji(ctx);
    },
  },
  {
    selector: '[data-emoji-pick]',
    run: (row) => {
      closeEmoji(ctx.box);
      ctx.view.focus();

      if (ctx.view.editable) {
        ctx.view.dispatch(ctx.view.state.tr.insertText(row.getAttribute('data-emoji-pick') as string));
      }
    },
  },
  { selector: PICKS, run: (row) => pick(ctx, row) },
];
