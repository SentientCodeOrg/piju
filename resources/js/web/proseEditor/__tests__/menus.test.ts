/**
 * B4's M1–M5, K5 and T6 (the `@`, `/` and `[[` menus, the emoji grid, their placement and keys, the 18-row insert
 * menu), through the real `mountProseBox()`: typed characters and keys as PM sees them, presses as DOM clicks.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMOJI } from '@piju/core/prose/emoji';
import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { TextSelection } from 'prosemirror-state';
import { ROSTER, contextOf, mountProseBox } from '../mount';
import { knowPeople } from '../menus';
import { REMOTE_META, type BoxContext, type ProseBoxPorts } from '../types';

const words = richEditorChrome.en;
const nika = { id: 18, name: 'Nika Anglani', username: 'nika' };
const sam = { id: 7, name: 'Sam Rossi', username: null };

let unmount: (() => void) | null = null;
let ctx: BoxContext;
let field: HTMLTextAreaElement;
let queries: Array<{ query: string | null; length: number }>;

type Spec = { compact?: boolean; mentions?: boolean; taskLinks?: boolean; uploads?: boolean | 'inline' };

function mount(spec: Spec = { mentions: true, taskLinks: true, uploads: 'inline' }, ports: ProseBoxPorts = {}, markdown = ''): BoxContext {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  field = document.getElementById('field-1') as HTMLTextAreaElement;
  unmount = mountProseBox(document.getElementById('host')!, {
    chrome: { ...words.specs.description, mentions: false, taskLinks: false, subtasks: false, ...spec, box: 'box-1', value: 'field-1' } as never,
    labels: words.labels,
    seededHtml: toHtml(markdown, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' }),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  }, ports);
  queries = [];
  document.getElementById('box-1')!.addEventListener('tasks:rich-task-query', (event) => queries.push((event as CustomEvent).detail));
  ctx = contextOf('box-1')!;

  return ctx;
}

const type = (text: string): void => {
  const { view } = ctx;

  for (const char of text) {
    const { from, to } = view.state.selection;

    if (!view.someProp('handleTextInput', (f) => f(view, from, to, char, () => view.state.tr.insertText(char, from, to)))) {
      view.dispatch(view.state.tr.insertText(char, from, to));
    }
  }
};
const key = (name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });

  ctx.view.dom.dispatchEvent(event);

  return event;
};
const click = (selector: string): void => void ctx.box.querySelector<HTMLElement>(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
const q = <T extends HTMLElement>(selector: string): T | null => ctx.box.querySelector<T>(selector);
const menu = (): HTMLElement => q('[data-rich-menu]')!;
const shown = (el: HTMLElement | null): boolean => el !== null && !el.hidden;
const picks = (): string[] => Array.from(menu().querySelectorAll<HTMLElement>('[data-insert-pick]')).filter((row) => !row.hidden).map((row) => row.getAttribute('data-insert-pick')!);
const active = (): string => (ctx.box.querySelector('.is-active') as HTMLElement | null)?.textContent ?? '';
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.elementFromPoint = () => null;
});

beforeEach(() => knowPeople([nika, sam, { id: null, name: 'Nobody' }]));

afterEach(() => {
  unmount?.();
  unmount = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('M1: the @ menu', () => {
  it('opens on a handle, offers the people who match and a pick makes a chip that stores <@id>', () => {
    mount();
    type('hi @ni');

    const menuEl = q('[data-mention-menu]')!;

    expect(menuEl.getAttribute('data-mention-menu')).toBe('3');
    expect(Array.from(menuEl.querySelectorAll('button')).map((row) => row.textContent)).toEqual(['Nika Anglani @nika']);

    expect(key('Enter').defaultPrevented).toBe(true);

    expect(q('[data-mention-menu]')).toBeNull();
    expect(field.value).toBe('hi <@18>');
    expect(ctx.view.state.doc.firstChild!.lastChild!.attrs).toEqual({ id: '18' });
    expect(q('.tasks-mention')!.textContent).toBe('@Nika Anglani');
    // The name is the reader's, drawn by the node view: it is not in the document.
    expect(JSON.stringify(ctx.view.state.doc.toJSON())).not.toContain('Nika');
  });

  it('a person with no username is offered, an empty handle offers everybody, and a click picks', () => {
    mount();
    type('@');

    expect(Array.from(q('[data-mention-menu]')!.querySelectorAll('button')).map((row) => row.textContent)).toEqual(['Nika Anglani @nika', 'Sam Rossi']);

    ctx.box.querySelectorAll<HTMLElement>('[data-mention-pick]')[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(field.value).toBe('<@7>');
  });

  it('keeps the caret in the prose on a press (mousedown is not a blur)', () => {
    mount();
    type('@');

    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    q('[data-mention-pick]')!.dispatchEvent(down);

    expect(down.defaultPrevented).toBe(true);
  });

  it('an address is not a handle, a box without mentions has no menu, and a handle nobody matches opens nothing', () => {
    mount();
    type('mail me at a@ni');

    expect(q('[data-mention-menu]')).toBeNull();

    type(' @zzz');

    expect(q('[data-mention-menu]')).toBeNull();

    mount({ mentions: false, taskLinks: true });
    type('@');

    expect(q('[data-mention-menu]')).toBeNull();
  });

  it('closes when the handle is left, and a remote transaction opens nothing', () => {
    mount();
    type('@ni');
    type(' ');

    expect(q('[data-mention-menu]')).toBeNull();

    const { view } = ctx;

    view.dispatch(view.state.tr.insertText('@', view.state.doc.content.size - 1).setMeta(REMOTE_META, true));

    expect(q('[data-mention-menu]')).toBeNull();
  });

  it('never inserts a chip for an id the serialiser would not read', () => {
    mount();
    type('@');
    q('[data-mention-pick]')!.setAttribute('data-mention-id', 'x1');
    click('[data-mention-pick]');

    expect(ctx.view.state.doc.textContent).toBe('@');
  });
});

describe('K5: the keys of an open menu', () => {
  it('ArrowDown and ArrowUp wrap, Tab picks, and nothing is claimed with no menu', () => {
    mount();

    expect(key('ArrowDown').defaultPrevented).toBe(false);

    type('@');

    expect(active()).toBe('Nika Anglani @nika');
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    expect(active()).toBe('Sam Rossi');
    key('ArrowDown');
    expect(active()).toBe('Nika Anglani @nika');
    key('ArrowUp');
    expect(active()).toBe('Sam Rossi');

    expect(key('Tab').defaultPrevented).toBe(true);
    expect(field.value).toBe('<@7>');
  });

  it('Escape closes the menu and goes no further', () => {
    mount();

    const seen = vi.fn();

    ctx.box.addEventListener('keydown', seen);
    type('/');

    expect(shown(menu())).toBe(true);

    key('Escape');

    expect(shown(menu())).toBe(false);
    expect(seen).not.toHaveBeenCalled();
    // Closed means closed: the next Enter is the editor's.
    const blocks = ctx.view.state.doc.childCount;

    key('Enter');

    expect(ctx.view.state.doc.childCount).toBe(blocks + 1);
  });

  it('walks the visible rows of the / menu only: filtered rows are stepped over', () => {
    mount();
    type('/head');

    expect(picks()).toEqual(['h1', 'h2', 'h3']);

    key('ArrowDown');
    expect(active()).toContain('2');
    key('Enter');

    expect(ctx.view.state.doc.firstChild!.type.name).toBe('heading');
    expect(ctx.view.state.doc.firstChild!.attrs.level).toBe(2);
    // The typed `/h` is not part of what the row inserts.
    expect(ctx.view.state.doc.textContent).toBe('');
  });
});

describe('M2: the / menu', () => {
  it('opens on a slash at a word start, filters by the typed word and closes when it matches nothing', () => {
    mount();
    type('and/or');

    expect(shown(menu())).toBe(false);

    type(' /tab');

    expect(picks()).toEqual(['table']);
    expect(menu().getAttribute('data-rich-menu')).toBe('');
    expect(ctx.box.getAttribute('data-rich-slash')).toBe('4');

    type('x');

    expect(shown(menu())).toBe(false);

    // ⚠️ REMEMBERED even with nothing to show (the tasks arrive a request later); a second slash ends the query.
    expect(ctx.box.getAttribute('data-rich-slash')).toBe('5');

    type('/');

    expect(ctx.box.hasAttribute('data-rich-slash')).toBe(false);
  });

  it('asks the page for links only after a kind is chosen, and tells it when the query is over', () => {
    mount();
    type('/ta');

    expect(queries).toEqual([]);

    click('[data-insert-pick="link-tasks"]');

    // `/ta` was taken back to its slash, the kind is set, and the page is asked at once.
    expect(ctx.view.state.doc.textContent).toBe('/');
    expect(ctx.box.getAttribute('data-rich-link-kind')).toBe('tasks');
    expect(queries.at(-1)).toEqual({ query: '', length: 1 });
    expect(picks()).toEqual([]);

    type('ve');

    expect(queries.at(-1)).toEqual({ query: 've', length: 3 });

    type('/');

    expect(queries.at(-1)).toEqual({ query: null, length: 0 });
  });

  it('showLinks lists the kind chosen, a pick makes an ordinary link, and the roster reaches it', () => {
    mount();
    type('see /');
    click('[data-insert-pick="link-tasks"]');

    ROSTER.showLinks(ctx.box, [
      { key: 'tasks', label: 'Tasks', items: [{ title: 'Book the venue', url: '/tasks/items/12/open', done: true }, { title: 'No url', url: '', done: false }] },
      { key: 'notes', label: 'Notes', items: [{ title: 'Rota', url: '/notes/3/open', done: false }] },
    ], 1);

    const rows = Array.from(menu().querySelectorAll('[data-task-pick]')).map((row) => row.textContent);

    expect(rows).toEqual(['✓ Book the venue']);
    expect(menu().querySelector('[data-rich-menu-tasks] .tasks-rich-menu-head')!.textContent).toBe('Tasks');
    expect(key('Enter').defaultPrevented).toBe(true);

    expect(field.value).toBe('see [Book the venue](/tasks/items/12/open)');
    expect(shown(menu())).toBe(false);
  });

  it('refuses a link with a scheme the prose cannot hold', () => {
    mount();
    type('/');
    click('[data-insert-pick="link-notes"]');
    ROSTER.showLinks(ctx.box, [{ key: 'notes', label: 'Notes', items: [{ title: 'Bad', url: 'javascript:alert(1)', done: false }] }], 1);
    click('[data-task-pick]');

    expect(ctx.view.state.doc.textContent).toBe('/');
  });

  it('a box with taskLinks asks the port through the host debounce (LINK_WAIT, 180 ms) and shows the answer', async () => {
    vi.useFakeTimers();

    const links = vi.fn(() => Promise.resolve([{ key: 'tasks', label: 'Tasks', items: [{ title: 'Pay rent', url: '/tasks/items/5/open', done: false }] }]));

    mount({ mentions: true, taskLinks: true }, { links });
    type('/');
    click('[data-insert-pick="link-tasks"]');
    type('p');

    expect(links).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(179);
    expect(links).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    expect(links).toHaveBeenCalledWith('p');
    expect(Array.from(menu().querySelectorAll('[data-task-pick]')).map((row) => row.textContent)).toEqual(['Pay rent']);
  });

  it('without taskLinks the rows for links are not built and no query goes to the page', () => {
    mount({ mentions: true, taskLinks: false });
    type('/');

    expect(picks()).not.toContain('link-tasks');
    expect(picks()).not.toContain('link-notes');

    type('x');

    expect(queries).toEqual([]);
  });
});

describe('M3: the [[ menu', () => {
  it('opens on the notes kind, asks the page and a pick inserts the wiki atom', () => {
    mount();
    type('see [[Ro');

    expect(ctx.box.getAttribute('data-rich-wiki')).toBe('');
    expect(ctx.box.getAttribute('data-rich-link-kind')).toBe('notes');
    expect(queries.at(-1)).toEqual({ query: 'Ro', length: 4 });

    ROSTER.showLinks(ctx.box, [{ key: 'notes', label: 'Notes', items: [{ title: 'Rota 2025', url: '/notes/3/open', done: false }] }], 4);

    expect(Array.from(menu().querySelectorAll('[data-task-pick], [data-wiki-new]')).map((row) => row.textContent)).toEqual(['Rota 2025', 'Write “Ro”']);

    click('[data-task-pick]');

    expect(field.value).toBe('see [[Rota 2025]]');
    expect(ctx.view.state.doc.firstChild!.lastChild!.type.name).toBe('wiki');
    expect(ctx.view.state.doc.firstChild!.lastChild!.attrs).toEqual({ title: 'Rota 2025' });
    // Drawn as written, at the picked note's address.
    expect(ctx.input.querySelector('a.tasks-wiki')?.getAttribute('href')).toBe('/notes/3/open');
    expect(ctx.box.hasAttribute('data-rich-wiki')).toBe(false);
  });

  it('the write row names a note that does not exist yet', () => {
    mount();
    type('[[Cash-up');
    ROSTER.showLinks(ctx.box, [], 9);
    click('[data-wiki-new]');

    expect(field.value).toBe('[[Cash-up]]');
    expect(ctx.input.querySelector('.tasks-wiki--unwritten')?.textContent).toBe('Cash-up');
  });

  it('a title the parser would not read is refused, and only a box with taskLinks has the menu', () => {
    mount();
    type('[[x');
    ROSTER.showLinks(ctx.box, [{ key: 'notes', label: 'Notes', items: [{ title: 'a]b', url: '/notes/1/open', done: false }] }], 3);
    click('[data-task-pick]');

    expect(ctx.view.state.doc.textContent).toBe('[[x');

    mount({ mentions: true, taskLinks: false });
    type('[[x');

    expect(ctx.box.hasAttribute('data-rich-wiki')).toBe(false);
  });

  it('a slash inside the title does not put the block menu over it', () => {
    mount();
    type('[[Rota 9/');

    expect(ctx.box.getAttribute('data-rich-link-kind')).toBe('notes');
    expect(picks()).toEqual([]);
  });
});

describe('M4: the emoji grid', () => {
  it('opens from the bar button with the shared list, a pick inserts it and puts the grid away', () => {
    mount({ compact: true, mentions: true, taskLinks: true });
    click('[data-rich-emoji]');

    const grid = q('[data-rich-emoji-grid]')!;

    expect(grid.hidden).toBe(false);
    expect(grid.querySelectorAll('[data-emoji-pick]')).toHaveLength(EMOJI.length);
    expect(EMOJI).toHaveLength(47);

    (grid.querySelectorAll('[data-emoji-pick]')[2] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(grid.hidden).toBe(true);
    expect(ctx.view.state.doc.textContent).toBe(EMOJI[2]);
    expect(field.value).toBe(EMOJI[2]);
  });

  it('opens from the / menu row too, taking the typed query back first', () => {
    mount();
    type('/emo');
    click('[data-insert-pick="emoji"]');

    expect(ctx.view.state.doc.textContent).toBe('');
    expect(q('[data-rich-emoji-grid]')!.hidden).toBe(false);
    expect(shown(menu())).toBe(false);
  });
});

describe('M5: placing a menu', () => {
  const place = (caret: { top: number; bottom: number; left: number }, innerHeight: number, menuHeight: number): CSSStyleDeclaration => {
    mount();
    vi.spyOn(ctx.view, 'coordsAtPos').mockReturnValue({ ...caret, right: caret.left + 1 });
    vi.spyOn(ctx.box, 'getBoundingClientRect').mockReturnValue({ top: 50, left: 20 } as DOMRect);
    Object.defineProperty(ctx.box, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { value: menuHeight, configurable: true });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { value: 200, configurable: true });
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(innerHeight);
    type('/');

    return menu().style;
  };

  afterEach(() => {
    delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
    delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
  });

  it('goes under the caret, level with it', () => {
    const style = place({ top: 100, bottom: 120, left: 300 }, 800, 100);

    expect(style.top).toBe('74px');
    // Only the top: the sheet's own left stands (the old editor never set one for the caret's menus).
    expect(style.left).toBe('');
    expect(style.bottom).toBe('auto');
  });

  it('flips above when the window has no room below, and never leaves the box at the top', () => {
    expect(place({ top: 100, bottom: 120, left: 300 }, 200, 100).top).toBe('0px');
    expect(place({ top: 400, bottom: 420, left: 300 }, 450, 100).top).toBe('246px');
  });
});

describe('M5: an empty line', () => {
  it('puts the menu where the old editor does: under the input\'s first line, not under the empty paragraph\'s caret', () => {
    mount({ mentions: true, taskLinks: true, uploads: 'inline' }, {}, '');
    // Chrome measures an empty paragraph (the old editor's collapsed range had no rect at all).
    vi.spyOn(ctx.view, 'coordsAtPos').mockReturnValue({ top: 83, bottom: 103, left: 20, right: 21 });
    vi.spyOn(ctx.box, 'getBoundingClientRect').mockReturnValue({ top: 50, left: 20 } as DOMRect);
    vi.spyOn(ctx.input, 'getBoundingClientRect').mockReturnValue({ top: 76, left: 20 } as DOMRect);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    click('[data-rich-insert]');

    // editor.ts placeMenu: fieldAt.top + 20 - boxAt.top + 4.
    expect(menu().style.top).toBe('50px');
  });
});

describe('M5: an empty line inside a note', () => {
  it('opens at the caret\'s own rect, not at the top of the input', () => {
    mount({ mentions: true, taskLinks: true, uploads: 'inline' }, {}, 'onetwo');
    // 'one' / '' / 'two': the caret sits in the blank line between them.
    ctx.view.dispatch(ctx.view.state.tr.split(4).split(6));
    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 6)));

    expect(ctx.view.state.doc.childCount).toBe(3);
    expect(ctx.view.state.selection.$head.parent.content.size).toBe(0);

    vi.spyOn(ctx.view, 'coordsAtPos').mockReturnValue({ top: 183, bottom: 203, left: 20, right: 21 });
    vi.spyOn(ctx.box, 'getBoundingClientRect').mockReturnValue({ top: 50, left: 20 } as DOMRect);
    vi.spyOn(ctx.input, 'getBoundingClientRect').mockReturnValue({ top: 76, left: 20 } as DOMRect);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    click('[data-rich-insert]');

    // The caret's rect: 203 - 50 + 4, not input.top + 20 (50px).
    expect(menu().style.top).toBe('157px');
  });
});

describe('T6: the mention row', () => {
  it('types the `@` as ONE edit: one `input`, not the old row\'s two (D14, P8 review)', () => {
    mount();

    let inputs = 0;

    ctx.box.addEventListener('input', () => inputs++);
    click('[data-rich-insert]');
    click('[data-insert-pick="mention"]');

    expect(ctx.view.state.doc.textContent).toBe('@');
    expect(inputs).toBe(1);
  });
});

describe('T6: the insert menu', () => {
  const ROWS = ['p', 'h1', 'h2', 'h3', 'insertUnorderedList', 'insertOrderedList', 'checklist', 'quote', 'pre', 'table', 'hr', 'emoji', 'image', 'attach', 'mention', 'link', 'link-tasks', 'link-notes'];

  it('has 18 rows in four groups with three rules, in this order', () => {
    mount();

    expect(Array.from(menu().querySelectorAll('[data-insert-pick]')).map((row) => row.getAttribute('data-insert-pick'))).toEqual(ROWS);
    expect(menu().querySelectorAll('[data-rich-menu-rule]')).toHaveLength(3);
  });

  it('a row needs what the box offers: uploads, inline, mentions, tasks', () => {
    const rows = (spec: Spec): string[] => {
      mount(spec);

      return Array.from(menu().querySelectorAll('[data-insert-pick]')).map((row) => row.getAttribute('data-insert-pick')!);
    };

    expect(rows({ mentions: false, taskLinks: false, uploads: false })).toEqual(ROWS.filter((row) => !['image', 'attach', 'mention', 'link-tasks', 'link-notes'].includes(row)));
    expect(rows({ mentions: true, taskLinks: false, uploads: true })).toEqual(ROWS.filter((row) => !['attach', 'link-tasks', 'link-notes'].includes(row)));
  });

  it('the + opens it whole, pressing it again closes it, and a block from it goes on a fresh line', () => {
    mount({ mentions: true, taskLinks: true, uploads: 'inline' }, {}, 'one');
    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 2)));
    click('[data-rich-insert]');

    expect(shown(menu())).toBe(true);
    expect(picks()).toEqual(ROWS);
    expect(ctx.box.getAttribute('data-rich-slash')).toBe('0');

    click('[data-rich-insert]');

    expect(shown(menu())).toBe(false);

    click('[data-rich-insert]');
    click('[data-insert-pick="h2"]');
    type('two');

    expect(field.value).toBe('one\n\n## two');
  });

  it.each([
    ['p', 'x', (): string => ctx.view.state.doc.firstChild!.type.name, 'paragraph'],
    ['h1', 'x', (): string => String(ctx.view.state.doc.firstChild!.attrs.level), '1'],
    ['h3', 'x', (): string => String(ctx.view.state.doc.firstChild!.attrs.level), '3'],
    ['insertUnorderedList', 'x', (): string => field.value, '- x'],
    ['insertOrderedList', 'x', (): string => field.value, '1. x'],
    ['checklist', 'x', (): string => field.value, '- [ ] x'],
    ['quote', 'x', (): string => field.value, '> x'],
    ['pre', 'x', (): string => ctx.view.state.doc.firstChild!.type.name, 'code_block'],
    ['table', 'x', (): string => ctx.view.state.doc.firstChild!.type.name, 'table'],
    ['hr', 'x', (): string => ctx.view.state.doc.firstChild!.type.name, 'horizontal_rule'],
  ])('/ row %s runs the owning command on the line, the typed query taken back', (row, _typed, read, expected) => {
    mount();
    type('/');
    // The picked row is looked up by its own attribute, whatever the filter showed.
    click(`[data-insert-pick="${row}"]`);
    type('x');

    expect(read()).toBe(expected);
    expect(ctx.view.state.doc.textContent).not.toContain('/');
  });

  it('mention types the @ that opens the people menu', () => {
    mount();
    type('/');
    click('[data-insert-pick="mention"]');

    expect(ctx.view.state.doc.textContent).toBe('@');
    expect(q('[data-mention-menu]')).not.toBeNull();
  });

  it('link opens the link panel through the bar action', () => {
    mount();
    type('/');
    click('[data-insert-pick="link"]');

    expect(shown(q('[data-rich-link]'))).toBe(true);
  });

  it('image and attach call the uploads picker with imagesOnly true and false', async () => {
    const pick = vi.fn(() => Promise.resolve([]));

    mount({ mentions: true, taskLinks: true, uploads: 'inline' }, { pick, upload: vi.fn() });
    type('/');
    click('[data-insert-pick="image"]');
    type('/');
    click('[data-insert-pick="attach"]');
    await tick();

    expect(pick.mock.calls).toEqual([[true], [false]]);
  });

  it('hides the blocks inside a table cell and offers only what a cell can hold', () => {
    mount();
    type('/');
    click('[data-insert-pick="table"]');
    type('/');

    expect(picks()).toEqual(['emoji', 'image', 'attach', 'mention', 'link', 'link-tasks', 'link-notes']);
  });

  it('a read-only box takes no pick', () => {
    mount();
    type('/');
    ROSTER.fill('box-1', '', '', false);
    click('[data-insert-pick="h1"]');

    expect(ctx.view.state.doc.firstChild!.type.name).toBe('paragraph');
  });
});
