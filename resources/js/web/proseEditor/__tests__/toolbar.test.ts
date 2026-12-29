/**
 * B1's bar rows, driven through the real `mountProseBox()` (collaborative-editing
 * plan §3.2 T2, T4, T5, T8, T9, T10, and the placeholder P0 left to this batch).
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { toHtml } from '@piju/core/prose/html';
import { ROSTER, contextOf, mountProseBox } from '../mount';
import type { BoxContext } from '../types';

const words = richEditorChrome.en;
const render = (md: string): string => toHtml(md, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' });

let host: HTMLElement;
let unmount: (() => void) | null;

function mount(markdown: string, kind: 'description' | 'comment' | 'note' = 'description'): BoxContext {
  unmount = mountProseBox(host, {
    chrome: { ...words.specs[kind], box: 'box-1', value: 'field-1' },
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  });

  return contextOf('box-1')!;
}

const q = <T extends HTMLElement>(selector: string): T => document.querySelector<T>('#box-1 ' + selector)!;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function press(selector: string, type = 'click'): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });

  q(selector).dispatchEvent(event);

  return event;
}

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.elementFromPoint = () => null;
});

beforeEach(() => {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  host = document.getElementById('host')!;
  unmount = null;
});

afterEach(() => {
  unmount?.();
  vi.restoreAllMocks();
});

describe('T2: the compact bar\'s formats popover', () => {
  it('opens and closes on the opener, and aria-expanded follows', () => {
    mount('alpha', 'comment');

    expect(q('[data-rich-pop]').hidden).toBe(true);

    press('[data-rich-formats]');
    expect(q('[data-rich-pop]').hidden).toBe(false);
    expect(q('[data-rich-formats]').getAttribute('aria-expanded')).toBe('true');

    press('[data-rich-formats]');
    expect(q('[data-rich-pop]').hidden).toBe(true);
    expect(q('[data-rich-formats]').getAttribute('aria-expanded')).toBe('false');
  });

  it('holds the same buttons, and they work from inside it', () => {
    const ctx = mount('alpha', 'comment');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 1, 6)));
    press('[data-rich-formats]');
    press('[data-rich-pop] [data-rich-do="bold"]');

    expect((document.getElementById('field-1') as HTMLTextAreaElement).value).toBe('**alpha**');
  });
});

describe('T4: tooltips carry the shortcut for this machine', () => {
  it('⌘ and ⇧ glyphs on an Apple platform', () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
    mount('alpha');

    expect(q('[data-rich-do="bold"]').getAttribute('data-tip')).toBe('Bold · ⌘B');
    expect(q('[data-rich-do="highlight"]').getAttribute('data-tip')).toBe('Highlight · ⌘⇧H');
    expect(q('[data-rich-do="bold"]').getAttribute('data-tip-delay')).toBe('400');
  });

  it('Ctrl and Shift elsewhere, none on a button without a key, none on one that opens a panel', () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    mount('alpha');

    expect(q('[data-rich-do="highlight"]').getAttribute('data-tip')).toBe('Highlight · Ctrl+Shift+H');
    expect(q('[data-rich-do="quote"]').getAttribute('data-tip')).toBe('Quote');
    expect(q('[data-rich-insert]').hasAttribute('data-tip')).toBe(false);
  });
});

describe('T5: a press on a control does not take focus', () => {
  it.each([
    '[data-rich-do="bold"]', '[data-rich-do="undo"]', '[data-rich-insert]', '[data-rich-subtask]',
    '[data-rich-link-apply]', '[data-rich-link-remove]', '[data-rich-link-menu]', '[data-insert-pick="p"]',
  ])('mousedown on %s is refused', (selector) => {
    mount('alpha');

    expect(press(selector, 'mousedown').defaultPrevented).toBe(true);
  });

  it('the formats opener and the emoji button too (compact bar)', () => {
    mount('alpha', 'comment');

    for (const selector of ['[data-rich-formats]', '[data-rich-emoji]', '[data-rich-pop] [data-rich-do="bold"]']) {
      expect(press(selector, 'mousedown').defaultPrevented, selector).toBe(true);
    }
  });

  it('the link panel\'s own fields keep their focus', () => {
    mount('alpha');

    expect(press('[data-rich-link] input', 'mousedown').defaultPrevented).toBe(false);
  });
});

/** Open each panel the way its owner does: un-hide it, or build the mention menu. */
function open(name: 'insert' | 'emoji' | 'link' | 'link-menu' | 'mentions'): void {
  if (name === 'mentions') {
    const menu = document.createElement('div');

    menu.setAttribute('data-mention-menu', '');
    document.getElementById('box-1')!.appendChild(menu);

    return;
  }

  if (name === 'emoji') {
    const grid = document.createElement('div');

    grid.setAttribute('data-rich-emoji-grid', '');
    document.getElementById('box-1')!.appendChild(grid);

    return;
  }

  q<HTMLElement>({ insert: '[data-rich-menu]', link: '[data-rich-link]', 'link-menu': '[data-rich-link-menu]' }[name]).hidden = false;
}

const anyOpen = (): boolean => [...document.querySelectorAll<HTMLElement>('#box-1 [data-rich-menu], #box-1 [data-rich-emoji-grid], #box-1 [data-rich-link], #box-1 [data-rich-link-menu], #box-1 [data-rich-pop]')].some((p) => !p.hidden)
  || document.querySelector('#box-1 [data-mention-menu]') !== null;

describe('T8: Escape closes a panel and goes no further', () => {
  it.each(['insert', 'emoji', 'link', 'link-menu', 'mentions'] as const)('with the %s panel open', (name) => {
    const ctx = mount('alpha');
    let reached = 0;

    document.addEventListener('keydown', () => reached++);
    open(name);
    expect(anyOpen()).toBe(true);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    ctx.view.dom.dispatchEvent(event);

    expect(anyOpen()).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).toBe(0);
  });

  it('with nothing open it reaches the drawer', () => {
    const ctx = mount('alpha');
    let reached = 0;

    document.addEventListener('keydown', () => reached++);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    ctx.view.dom.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(reached).toBe(1);
  });

  it('puts the `/` menu\'s own state away with it', () => {
    const ctx = mount('alpha');

    q<HTMLElement>('[data-rich-menu]').hidden = false;
    document.getElementById('box-1')!.setAttribute('data-rich-slash', '1');
    document.getElementById('box-1')!.setAttribute('data-rich-link-kind', 'tasks');

    ctx.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(document.getElementById('box-1')!.hasAttribute('data-rich-slash')).toBe(false);
    expect(document.getElementById('box-1')!.hasAttribute('data-rich-link-kind')).toBe(false);
  });
});

describe('T9: a press in the prose, or outside the box, closes the panels', () => {
  it('in the prose', () => {
    const ctx = mount('alpha');

    open('insert');
    open('mentions');
    ctx.view.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(anyOpen()).toBe(false);
  });

  it('outside', () => {
    mount('alpha', 'comment');
    press('[data-rich-formats]');
    open('link');

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(anyOpen()).toBe(false);
  });

  it('a press on the bar itself is not outside', () => {
    mount('alpha');
    open('insert');

    press('[data-rich-do="bold"]', 'mousedown');

    expect(anyOpen()).toBe(true);
  });

  it('the document listener goes with the box', () => {
    mount('alpha');
    unmount!();
    unmount = null;

    expect(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))).not.toThrow();
  });
});

describe('T10: tasks:rich-popout, and aria-expanded on the openers', () => {
  function watch(): boolean[] {
    const heard: boolean[] = [];

    document.getElementById('box-1')!.addEventListener('tasks:rich-popout', (event) => heard.push((event as CustomEvent<{ open: boolean }>).detail.open));

    return heard;
  }

  it('the insert menu', async () => {
    mount('alpha');
    const heard = watch();

    open('insert');
    await tick();
    expect(heard).toEqual([true]);
    expect(q('[data-rich-insert][aria-haspopup]').getAttribute('aria-expanded')).toBe('true');

    q<HTMLElement>('[data-rich-menu]').hidden = true;
    await tick();
    expect(heard).toEqual([true, false]);
    expect(q('[data-rich-insert][aria-haspopup]').getAttribute('aria-expanded')).toBe('false');
  });

  it('the emoji grid (built on its first open), the link panel, the link popover and the mention menu', async () => {
    mount('alpha', 'comment');
    const heard = watch();

    open('emoji');
    await tick();
    expect(q('[data-rich-emoji][aria-haspopup]').getAttribute('aria-expanded')).toBe('true');

    q<HTMLElement>('[data-rich-emoji-grid]').hidden = true;
    await tick();
    expect(q('[data-rich-emoji][aria-haspopup]').getAttribute('aria-expanded')).toBe('false');

    open('link');
    await tick();
    q<HTMLElement>('[data-rich-link]').hidden = true;
    await tick();
    open('link-menu');
    await tick();
    q<HTMLElement>('[data-rich-link-menu]').hidden = true;
    await tick();
    open('mentions');
    await tick();
    q('[data-mention-menu]').remove();
    await tick();

    expect(heard).toEqual([true, false, true, false, true, false, true, false]);
  });

  it('the formats popover and the prose lift nothing', async () => {
    const ctx = mount('alpha', 'comment');
    const heard = watch();

    press('[data-rich-formats]');
    ctx.view.dispatch(ctx.view.state.tr.insertText('b', 1));
    await tick();

    // Lifts nothing. A keystroke does close the insert menu, and like the old editor's
    // `closeInsert` (rich/editor.ts:2612-2625) that says `{open:false}` unconditionally.
    expect(heard.every((open) => !open)).toBe(true);
  });

  it('a box dismissed from outside says closed once', async () => {
    mount('alpha');
    const heard = watch();

    open('insert');
    await tick();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await tick();

    expect(heard).toEqual([true, false]);
  });
});

describe('the placeholder', () => {
  const hint = (): string | undefined => document.querySelector('[data-rich-placeholder]')?.textContent ?? undefined;

  it('an empty box shows its invitation, a written one does not', () => {
    const ctx = mount('');

    expect(hint()).toBe('Add a description…');

    ctx.view.dispatch(ctx.view.state.tr.insertText('hi', 1));
    expect(hint()).toBeUndefined();

    ROSTER.fill('box-1', '', '', true);
    expect(hint()).toBe('Add a description…');
  });

  it('is not in the document, so the field stays empty', () => {
    mount('');

    expect((document.getElementById('field-1') as HTMLTextAreaElement | null)?.value ?? '').toBe('');
  });
});
