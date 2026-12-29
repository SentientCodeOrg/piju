/**
 * B7's rows, driven through the real `mountProseBox()` (collaborative-editing
 * plan §3.2 T7, §3.3 K3, §3.5 G1/G2, and a move as one history step).
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { openLineBelow } from '../blocks';
import { contextOf, mountProseBox } from '../mount';
import { redo, undo, type BoxContext } from '../types';

const words = richEditorChrome.en;
const render = (md: string): string => toHtml(md, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' });

let unmount: (() => void) | null;
let counts: { input: number; change: number };
let field: HTMLTextAreaElement;

function mount(markdown: string, kind: 'description' | 'note' = 'note'): BoxContext {
  unmount = mountProseBox(document.getElementById('host')!, {
    chrome: { ...words.specs[kind], box: 'box-1', value: 'field-1' },
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  });
  document.getElementById('box-1')!.addEventListener('input', () => counts.input++);

  return contextOf('box-1')!;
}

const q = <T extends HTMLElement>(selector: string): T => document.querySelector<T>('#box-1 ' + selector)!;

/** The caret at the end of the first textblock saying `text`. */
function caret(ctx: BoxContext, text: string, at: 'start' | 'end' = 'end'): void {
  let pos = -1;

  ctx.view.state.doc.descendants((node, offset) => {
    if (pos === -1 && node.isTextblock && node.textContent.includes(text)) {
      pos = at === 'start' ? offset + 1 : offset + 1 + node.content.size;
    }

    return pos === -1;
  });
  ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, pos)));
}

function key(ctx: BoxContext, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });

  ctx.view.dom.dispatchEvent(event);

  return event;
}

const texts = (ctx: BoxContext): string[] => {
  const out: string[] = [];

  ctx.view.state.doc.descendants((node) => {
    if (node.isTextblock) {
      out.push(node.textContent);
    }

    return true;
  });

  return out;
};

/** A layout: every top-level block (and each item of a top-level list) 20px tall, in order from y=0. */
function layout(): void {
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const input = document.querySelector('#box-1 [data-rich-input]');
    const at = (el: Element): number => Array.from(el.parentElement!.children).indexOf(el);

    if (this === input || this.matches('[data-rich]')) {
      return new DOMRect(0, 0, 600, 1000);
    }

    if (this.parentElement === input) {
      return new DOMRect(40, at(this) * 100, 500, 20);
    }

    if (this.parentElement?.parentElement === input) {
      return new DOMRect(40, at(this.parentElement) * 100 + at(this) * 20, 500, 20);
    }

    return new DOMRect();
  };
}

function pointer(target: EventTarget, type: string, y: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, button: 0 });

  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);

  return event;
}

const original = Element.prototype.getBoundingClientRect;

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.elementFromPoint = () => null;
});

beforeEach(() => {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  field = document.getElementById('field-1') as HTMLTextAreaElement;
  counts = { input: 0, change: 0 };
  field.addEventListener('change', () => counts.change++);
  unmount = null;
});

afterEach(() => {
  unmount?.();
  Element.prototype.getBoundingClientRect = original;
});

describe('K3: ⌘⇧↑/⌘⇧↓ move the block, note chrome only', () => {
  it('moves the caret\'s block down and up: one change, no input, the caret with it', () => {
    const ctx = mount('one\n\ntwo\n\nthree');

    caret(ctx, 'one', 'start');
    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 3)));

    const down = key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });

    expect(down.defaultPrevented).toBe(true);
    expect(texts(ctx)).toEqual(['two', 'one', 'three']);
    expect(field.value).toBe('two\n\none\n\nthree');
    expect(counts).toEqual({ input: 0, change: 1 });
    // The caret stayed after "on", inside the line that moved.
    expect(ctx.view.state.selection.$from.parent.textContent).toBe('one');
    expect(ctx.view.state.selection.$from.parentOffset).toBe(2);

    key(ctx, 'ArrowUp', { ctrlKey: true, shiftKey: true });
    expect(texts(ctx)).toEqual(['one', 'two', 'three']);
    expect(counts).toEqual({ input: 0, change: 2 });
  });

  it('does nothing past either end, but still claims the key', () => {
    const ctx = mount('one\n\ntwo');

    caret(ctx, 'one');

    expect(key(ctx, 'ArrowUp', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(texts(ctx)).toEqual(['one', 'two']);
    expect(counts.change).toBe(0);
  });

  it('moves a list item among its siblings', () => {
    const ctx = mount('- a\n- b\n\nafter');

    caret(ctx, 'a');
    key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });
    expect(field.value).toBe('- b\n- a\n\nafter');
  });

  it('moves a lone item\'s whole list', () => {
    const ctx = mount('- solo\n\nafter');

    caret(ctx, 'solo');
    key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });
    expect(texts(ctx)).toEqual(['after', 'solo']);
  });

  it('still moves the block while a menu is open, as the old ⌘ handler ran before the menu\'s (P8 review)', () => {
    const ctx = mount('one\n\ntwo');

    caret(ctx, 'two');
    ctx.view.dispatch(ctx.view.state.tr.split(ctx.view.state.selection.from));
    ctx.view.dispatch(ctx.view.state.tr.insertText('/'));

    expect(q('[data-rich-menu]').hidden).toBe(false);
    expect(key(ctx, 'ArrowUp', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(texts(ctx)).toEqual(['one', '/', 'two']);
  });

  it('is not claimed in a box without note chrome', () => {
    const ctx = mount('one\n\ntwo', 'description');

    caret(ctx, 'one');

    expect(key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(texts(ctx)).toEqual(['one', 'two']);
  });
});

describe('a move is one history step', () => {
  it('undo takes back the move alone, redo does it again; each is a change and no input', () => {
    const ctx = mount('one\n\ntwo');

    caret(ctx, 'one');
    key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });
    expect(texts(ctx)).toEqual(['two', 'one']);

    undo(ctx);
    expect(texts(ctx)).toEqual(['one', 'two']);
    expect(field.value).toBe('one\n\ntwo');
    expect(counts).toEqual({ input: 0, change: 2 });

    redo(ctx);
    expect(texts(ctx)).toEqual(['two', 'one']);
    expect(counts).toEqual({ input: 0, change: 3 });
  });

  it('typing straight after a move is a step of its own', () => {
    const ctx = mount('one\n\ntwo');

    caret(ctx, 'one');
    key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });
    ctx.view.dispatch(ctx.view.state.tr.insertText('!'));
    expect(texts(ctx)).toEqual(['two', 'one!']);
    expect(counts).toEqual({ input: 1, change: 1 });

    undo(ctx);
    expect(texts(ctx)).toEqual(['two', 'one']);
    // Undoing typing is no commit moment.
    expect(counts.change).toBe(1);

    undo(ctx);
    expect(texts(ctx)).toEqual(['one', 'two']);
    expect(counts.change).toBe(2);
  });

  it('typing just before a move is not taken back with it', () => {
    const ctx = mount('one\n\ntwo');

    caret(ctx, 'one');
    ctx.view.dispatch(ctx.view.state.tr.insertText('!'));
    key(ctx, 'ArrowDown', { metaKey: true, shiftKey: true });

    undo(ctx);
    expect(texts(ctx)).toEqual(['one!', 'two']);
  });
});

describe('G1: the grip drags a block, a drop line shows, the block moves on release', () => {
  it('hovering a block shows the margin beside it; leaving the prose takes it away', () => {
    const ctx = mount('one\n\ntwo\n\nthree');

    layout();
    ctx.input.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 105 }));

    expect(q('[data-rich-move]').hidden).toBe(false);
    expect(q('[data-rich-plus]').hidden).toBe(false);
    // Centred on the first line: 100 + 20/2 - 22/2.
    expect(q('[data-rich-move]').style.top).toBe('99px');

    ctx.input.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, relatedTarget: document.body }));
    expect(q('[data-rich-move]').hidden).toBe(true);
  });

  it('drags "one" below "three": the line shows under "three", nothing moves until release, then one change', () => {
    const ctx = mount('one\n\ntwo\n\nthree');

    layout();
    ctx.input.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 5 }));

    const handle = q('[data-rich-move]');

    expect(pointer(handle, 'pointerdown', 5).defaultPrevented).toBe(true);
    expect(document.getElementById('box-1')!.hasAttribute('data-rich-lifting')).toBe(true);
    expect(ctx.input.firstElementChild!.classList.contains('is-lifting')).toBe(true);

    pointer(handle, 'pointermove', 215);

    const line = q('[data-rich-drop]');

    expect(line.hidden).toBe(false);
    expect(line.style.top).toBe('220px');
    expect(texts(ctx)).toEqual(['one', 'two', 'three']);

    pointer(handle, 'pointerup', 215);

    expect(texts(ctx)).toEqual(['two', 'three', 'one']);
    expect(field.value).toBe('two\n\nthree\n\none');
    expect(line.hidden).toBe(true);
    expect(document.getElementById('box-1')!.hasAttribute('data-rich-lifting')).toBe(false);
    expect(ctx.input.querySelector('.is-lifting')).toBeNull();
    expect(counts).toEqual({ input: 0, change: 1 });

    undo(ctx);
    expect(texts(ctx)).toEqual(['one', 'two', 'three']);
  });

  it('drags above the first block to move to the top', () => {
    const ctx = mount('one\n\ntwo\n\nthree');

    layout();
    ctx.input.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 205 }));
    pointer(q('[data-rich-move]'), 'pointerdown', 205);
    pointer(q('[data-rich-move]'), 'pointermove', -10);
    // The release the grip missed reaches the document.
    pointer(document, 'pointerup', -10);

    expect(texts(ctx)).toEqual(['three', 'one', 'two']);
  });

  it('a drag that lands where it started moves nothing and still commits, as the old drop did', () => {
    const ctx = mount('one\n\ntwo');

    layout();
    ctx.input.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 5 }));
    pointer(q('[data-rich-move]'), 'pointerdown', 5);
    pointer(q('[data-rich-move]'), 'pointermove', 102);
    pointer(q('[data-rich-move]'), 'pointerup', 102);

    expect(texts(ctx)).toEqual(['one', 'two']);
    expect(counts).toEqual({ input: 0, change: 1 });
  });
});

describe('G2: the gutter `+` opens a line below', () => {
  it('under the block the `+` was pressed beside, the caret in it, no input of its own', () => {
    const ctx = mount('one\n\ntwo\n\nthree');

    layout();
    caret(ctx, 'three');
    ctx.input.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 5 }));
    q('[data-rich-plus]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    openLineBelow(ctx);

    expect(ctx.view.state.doc.childCount).toBe(4);
    expect(ctx.view.state.doc.child(1).type.name).toBe('paragraph');
    expect(ctx.view.state.doc.child(1).content.size).toBe(0);
    expect(ctx.view.state.selection.$from.parent).toBe(ctx.view.state.doc.child(1));
    expect(counts.input).toBe(0);
  });

  it('under the caret\'s line without a pointer; an empty line is the one already there; a list gains an item', () => {
    const ctx = mount('one\n\n- a\n- b');

    caret(ctx, 'a');
    openLineBelow(ctx);
    expect(ctx.view.state.doc.child(1).childCount).toBe(3);
    expect(ctx.view.state.selection.$from.node(2).type.name).toBe('list_item');

    openLineBelow(ctx);
    expect(ctx.view.state.doc.child(1).childCount).toBe(3);
  });
});

describe('T7: the selection bubble', () => {
  function pick(ctx: BoxContext, text: string): void {
    const node = Array.from(ctx.input.querySelectorAll('p')).find((p) => p.textContent === text)!.firstChild!;
    const range = document.createRange();

    range.setStart(node, 0);
    range.setEnd(node, text.length);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }

  it('shows over a selection, placed above it, and hides once it collapses', () => {
    const ctx = mount('alpha\n\nbeta');

    Range.prototype.getClientRects = () => [new DOMRect(100, 140, 60, 20)] as unknown as DOMRectList;
    Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
      return this.matches('[data-rich-input]') ? new DOMRect(0, 40, 600, 400) : new DOMRect(0, 0, 600, 500);
    };
    pick(ctx, 'beta');

    const bubble = q('[data-rich-bubble]');

    expect(bubble.hidden).toBe(false);
    expect(bubble.style.top).toBe('132px');

    document.getSelection()!.collapseToStart();
    document.dispatchEvent(new Event('selectionchange'));
    expect(bubble.hidden).toBe(true);

    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  });

  it('goes below a selection on the first line', () => {
    const ctx = mount('alpha');

    Range.prototype.getClientRects = () => [new DOMRect(100, 44, 60, 20)] as unknown as DOMRectList;
    Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
      return this.matches('[data-rich-input]') ? new DOMRect(0, 40, 600, 400) : new DOMRect(0, 0, 600, 500);
    };
    pick(ctx, 'alpha');
    expect(q('[data-rich-bubble]').style.top).toBe('72px');

    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  });

  it('waits for the press to end, and hides on blur', () => {
    const ctx = mount('alpha');

    ctx.input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    pick(ctx, 'alpha');
    expect(q('[data-rich-bubble]').hidden).toBe(true);

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(q('[data-rich-bubble]').hidden).toBe(false);

    ctx.input.dispatchEvent(new FocusEvent('blur'));
    expect(q('[data-rich-bubble]').hidden).toBe(true);
  });
});
