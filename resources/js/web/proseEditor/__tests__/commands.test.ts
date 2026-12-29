/**
 * B1's rows, driven through the real `mountProseBox()` — the bar's buttons, the
 * ⌘ keys and the roster's `format()` (collaborative-editing plan §3.2 T1, T3,
 * §3.3 K1, K2, K4, §3.5 X2, X3, G3, §3.1 C4, C5). No mock of the editor.
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { toHtml } from '@piju/core/prose/html';
import { DO_EVENT } from '../commands';
import { ROSTER, contextOf, mountProseBox } from '../mount';
import type { BoxContext } from '../types';

const words = richEditorChrome.en;
const render = (md: string): string => toHtml(md, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' });

let host: HTMLElement;
let field: HTMLTextAreaElement;
let unmount: (() => void) | null;
let counts: { input: number; change: number };

function mount(markdown: string, kind: 'description' | 'comment' | 'note' = 'description', editable = true): BoxContext {
  unmount = mountProseBox(host, {
    chrome: { ...words.specs[kind], box: 'box-1', value: 'field-1' },
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable,
  });

  const box = document.getElementById('box-1')!;

  box.addEventListener('input', () => counts.input++);
  field.addEventListener('change', () => counts.change++);

  return contextOf('box-1')!;
}

/** Select the first occurrence of `text` inside one textblock (or put the caret at its start when `range` is false). */
function select(ctx: BoxContext, text: string, range = true): void {
  let found = -1;

  ctx.view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent.includes(text)) {
      found = pos + 1 + node.textContent.indexOf(text);
    }
  });

  expect(found).toBeGreaterThan(-1);
  ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, found, range ? found + text.length : found)));
}

function press(selector: string): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });

  document.querySelector(selector)!.dispatchEvent(event);

  return event;
}

const bar = (action: string): string => `#box-1 [data-rich-do="${action}"]`;

function key(ctx: BoxContext, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

  ctx.view.dom.dispatchEvent(event);

  return event;
}

function typed(ctx: BoxContext, text: string): void {
  ctx.view.dispatch(ctx.view.state.tr.insertText(text));
}

const seams = (ctx: BoxContext): string[] => {
  const heard: string[] = [];

  ctx.box.addEventListener(DO_EVENT, (event) => heard.push((event as CustomEvent<{ action: string }>).detail.action));

  return heard;
};

// jsdom measures nothing; `scrollIntoView` (blocks, undo) asks PM for a caret rectangle.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

beforeEach(() => {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  host = document.getElementById('host')!;
  field = document.getElementById('field-1') as HTMLTextAreaElement;
  counts = { input: 0, change: 0 };
  unmount = null;
});

afterEach(() => {
  unmount?.();
});

describe('T1, X3: the format buttons act on the selection', () => {
  it.each([
    ['bold', '**beta**'],
    ['italic', '_beta_'],
    ['underline', '++beta++'],
    ['highlight', '==beta=='],
    ['strikeThrough', '~~beta~~'],
    ['code', '`beta`'],
  ])('%s', (action, written) => {
    const ctx = mount('alpha beta gamma');

    select(ctx, 'beta');
    press(bar(action));

    expect(field.value).toBe(`alpha ${written} gamma`);
    expect(counts).toEqual({ input: 1, change: 0 });
  });

  it('a second press takes the format off again, and a half-marked range is marked whole', () => {
    const ctx = mount('alpha **be**ta gamma');

    select(ctx, 'beta');
    press(bar('bold'));
    expect(field.value).toBe('alpha **beta** gamma');

    press(bar('bold'));
    expect(field.value).toBe('alpha beta gamma');
  });

  it('at a caret it turns the format on for what is typed next, and changes nothing yet', () => {
    const ctx = mount('alpha');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    press(bar('bold'));
    expect(counts.input).toBe(0);

    typed(ctx, ' beta');
    expect(field.value).toBe('alpha **beta**');
  });

  it('highlight with the caret inside a highlight takes the whole run off (toggleHighlight)', () => {
    const ctx = mount('alpha ==beta gamma== delta');

    select(ctx, 'gamma', false);
    press(bar('highlight'));

    expect(field.value).toBe('alpha beta gamma delta');
  });

  it('code replaces a range by its text and drops the other marks', () => {
    const ctx = mount('alpha **beta** gamma');

    select(ctx, 'beta');
    press(bar('code'));

    expect(field.value).toBe('alpha `beta` gamma');
  });

  it('code and highlight leave the caret after the range, so what is typed next joins them (insertHTML\'s way)', () => {
    const ctx = mount('alpha beta');

    select(ctx, 'beta');
    press(bar('code'));
    typed(ctx, 'X');
    expect(field.value).toBe('alpha `betaX`');

    const second = mount2('alpha beta');

    select(second, 'beta');
    press(bar('highlight'));
    typed(second, 'X');
    expect(field.value).toBe('alpha ==betaX==');
  });

  it('quote wraps the block; pre turns it into a code block; h2 renames it', () => {
    const ctx = mount('alpha\n\nbeta');

    select(ctx, 'beta', false);
    press(bar('quote'));
    expect(field.value).toBe('alpha\n\n> beta');

    ROSTER.format(ctx.input, 'h2');
    expect(field.value).toBe('alpha\n\n> ## beta');

    const pre = mount2('alpha\n\ngamma');

    select(pre, 'gamma', false);
    press(bar('pre'));
    expect(field.value).toBe('alpha\n\n```\ngamma\n```');
  });

  it('no block inside a list item and none inside a table cell (run()\'s two guards)', () => {
    const ctx = mount('- one\n- two');

    select(ctx, 'two', false);
    press(bar('quote'));
    ROSTER.format(ctx.input, 'h1');
    expect(field.value).toBe('- one\n- two');
    unmount!();

    const table = mount('| a | b |\n| - | - |\n| c | d |');

    select(table, 'c', false);
    ROSTER.format(table.input, 'h1');
    ROSTER.format(table.input, 'hr');
    expect(field.value).toBe('| a | b |\n| - | - |\n| c | d |');
  });

  it('a press on a read-only box does nothing (C4)', () => {
    const ctx = mount('alpha beta', 'description', false);

    select(ctx, 'beta');
    press(bar('bold'));
    key(ctx, { key: 'b', ctrlKey: true });

    expect(field.value).toBe('alpha beta');
    expect(counts.input).toBe(0);
  });
});

describe('X2: rule, code block, inline code', () => {
  it('a rule goes in and leaves a line to carry on on', () => {
    const ctx = mount('alpha');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    ROSTER.format(ctx.input, 'hr');
    typed(ctx, 'beta');

    expect(field.value).toBe('alpha\n\n---\n\nbeta');
  });
});

describe('T1: what another module owns is announced, not run', () => {
  it.each([['checklist', '- [ ] alpha'], ['link', 'alpha']])('the %s button', (action, written) => {
    const ctx = mount('alpha');
    const heard = seams(ctx);

    press(bar(action));

    expect(heard).toEqual([action]);
    // B3's checklist plugin listens to the announcement and acts; the link panel only opens.
    expect(field.value).toBe(written);
  });

  it('the keys: ⌘K, ⌘⇧7, ⌘⇧8, ⌘⇧9 (the digits by `code`, whatever the layout says)', () => {
    const ctx = mount('alpha');
    const heard = seams(ctx);

    expect(key(ctx, { key: 'k', metaKey: true }).defaultPrevented).toBe(true);
    key(ctx, { key: '9', code: 'Digit9', metaKey: true, shiftKey: true });

    expect(heard).toEqual(['link', 'checklist']);
  });

  it('⌘⇧8 and ⌘⇧7 make the lists (by `code`: the layout says `(` and `&`)', () => {
    const ctx = mount('alpha');

    key(ctx, { key: '(', code: 'Digit8', ctrlKey: true, shiftKey: true });
    expect(field.value).toBe('- alpha');

    key(ctx, { key: '&', code: 'Digit7', metaKey: true, shiftKey: true });
    expect(field.value).toBe('1. alpha');
  });
});

describe('K1: the shortcuts the bar advertises', () => {
  it.each([
    [{ key: 'b' }, '**beta**'],
    [{ key: 'i' }, '_beta_'],
    [{ key: 'u' }, '++beta++'],
    [{ key: 'X', shiftKey: true }, '~~beta~~'],
    [{ key: 'H', shiftKey: true }, '==beta=='],
    [{ key: 'C', shiftKey: true }, '`beta`'],
  ])('%j', (chord, written) => {
    const ctx = mount('alpha beta gamma');

    select(ctx, 'beta');
    const event = key(ctx, { ...chord, ctrlKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(field.value).toBe(`alpha ${written} gamma`);
  });

  it('nothing happens without ⌘ or Ctrl', () => {
    const ctx = mount('alpha beta');

    select(ctx, 'beta');

    expect(key(ctx, { key: 'b' }).defaultPrevented).toBe(false);
    expect(field.value).toBe('alpha beta');
  });
});

describe('T3, K2: undo and redo, from the bar and from ⌘Z, ⇧⌘Z, ⌘Y', () => {
  it('the buttons', () => {
    const ctx = mount('alpha');

    select(ctx, 'alpha');
    press(bar('bold'));
    expect(field.value).toBe('**alpha**');

    press(bar('undo'));
    expect(field.value).toBe('alpha');

    press(bar('redo'));
    expect(field.value).toBe('**alpha**');
    expect(counts.input).toBe(3);
  });

  it('the keys, and the undo is claimed even with nothing to undo', () => {
    const ctx = mount('alpha');

    expect(key(ctx, { key: 'z', metaKey: true }).defaultPrevented).toBe(true);

    select(ctx, 'alpha');
    press(bar('italic'));
    key(ctx, { key: 'z', metaKey: true });
    expect(field.value).toBe('alpha');

    key(ctx, { key: 'Z', metaKey: true, shiftKey: true });
    expect(field.value).toBe('_alpha_');

    key(ctx, { key: 'z', ctrlKey: true });
    key(ctx, { key: 'y', ctrlKey: true });
    expect(field.value).toBe('_alpha_');
  });

  it('the mention button types an @ for the picker to take up', () => {
    const ctx = mount('hi', 'comment');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    press(bar('mention'));

    expect(field.value).toBe('hi@');
  });
});

describe('K4, G3: a sub-task from the selection, the prose untouched', () => {
  function subtasks(ctx: BoxContext): string[] {
    const asked: string[] = [];

    ctx.box.addEventListener('tasks:rich-subtask', (event) => asked.push((event as CustomEvent<{ title: string }>).detail.title));

    return asked;
  }

  it('⌘⇧Enter', () => {
    const ctx = mount('alpha\n\nbeta');
    const asked = subtasks(ctx);

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 1, ctx.view.state.doc.content.size - 1)));
    const event = key(ctx, { key: 'Enter', metaKey: true, shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(asked).toEqual(['alpha beta']);
    expect(field.value).toBe('alpha\n\nbeta');
  });

  it('a mention and a wiki link in the selection keep their words (the old selection.toString())', () => {
    const ctx = mount('call <@18> and [[Rota]] today');
    const asked = subtasks(ctx);

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, 1, ctx.view.state.doc.firstChild!.nodeSize - 1)));
    key(ctx, { key: 'Enter', metaKey: true, shiftKey: true });

    expect(asked).toEqual(['call @Nika and Rota today']);
  });

  it('the button, with no selection, asks with an empty title', () => {
    const ctx = mount('alpha');
    const asked = subtasks(ctx);

    press('#box-1 [data-rich-subtask]');

    expect(asked).toEqual(['']);
  });

  it('where the bar has no sub-task button the key is not swallowed', () => {
    const ctx = mount('alpha', 'comment');
    const asked = subtasks(ctx);

    expect(key(ctx, { key: 'Enter', metaKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(asked).toEqual([]);
  });
});

describe('C4, C5', () => {
  it('a box filled read-only takes no format, and one filled editable again does', () => {
    const ctx = mount('alpha');

    ROSTER.fill('box-1', render('alpha'), 'alpha', false);
    select(ctx, 'alpha');
    press(bar('bold'));
    expect(field.value).toBe('alpha');

    ROSTER.fill('box-1', render('alpha'), 'alpha', true);
    press(bar('bold'));
    expect(field.value).toBe('**alpha**');
  });

  it('the box\'s focus is re-dispatched on the field', () => {
    const ctx = mount('alpha');
    let focused = 0;

    field.addEventListener('focus', () => focused++);
    ctx.input.focus();

    expect(focused).toBe(1);
  });
});

/** A second box in the same test, once the first is gone. */
function mount2(markdown: string): BoxContext {
  unmount!();

  return mount(markdown);
}
