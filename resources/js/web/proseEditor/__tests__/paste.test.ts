/**
 * B6's P1–P4 through the real `mountProseBox()`: a paste or a drop is dispatched
 * on the view's root, as a browser does, and the document is read back.
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { setLinkTitleRequest } from '../../linkTitle';
import { contextOf, mountProseBox, renderPastesWith } from '../mount';
import type { BoxContext } from '../types';

const words = richEditorChrome.en;
const ctxOf = { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' as const };
const render = (md: string): string => toHtml(md, ctxOf);

let host: HTMLElement;
let unmount: (() => void) | null;
let inputs: number;

function mount(markdown = ''): BoxContext {
  unmount = mountProseBox(host, {
    chrome: { ...words.specs.description, box: 'box-1', value: 'field-1' },
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  });
  inputs = 0;
  document.getElementById('box-1')!.addEventListener('input', () => inputs++);

  return contextOf('box-1')!;
}

const field = (): string => (document.getElementById('field-1') as HTMLTextAreaElement).value;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function paste(ctx: BoxContext, flavours: { html?: string; text?: string }): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };

  event.clipboardData = { getData: (type: string) => (type === 'text/html' ? flavours.html ?? '' : flavours.text ?? '') };
  ctx.view.dom.dispatchEvent(event);

  return event;
}

function drop(ctx: BoxContext, data: { text?: string; files?: unknown[] }): Event {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };

  event.dataTransfer = { files: data.files ?? [], getData: () => data.text ?? '', types: [] };
  ctx.view.dom.dispatchEvent(event);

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
  renderPastesWith(render);
});

afterEach(() => {
  unmount?.();
  renderPastesWith(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('P1: pasting HTML', () => {
  it.each([
    ['<p>C:\\Users\\me</p>', 'C:\\Users\\me'],
    ['<p>1984. A year</p>', '1984. A year'],
    ['<p>+ plus</p>', '+ plus'],
    ['<span>C:\\server</span>', 'C:\\server'],
    ['<p>\\d+</p>', '\\d+'],
  ])('%s goes in as the text %s, not as escaped Markdown', (html, text) => {
    const ctx = mount();
    const event = paste(ctx, { html });

    expect(event.defaultPrevented).toBe(true);
    expect(ctx.view.state.doc.textContent).toBe(text);
    expect(inputs).toBe(1);
  });

  it('renders formatting, converted to Markdown first (b, i, s and a Google Docs weight)', () => {
    const ctx = mount();

    paste(ctx, { html: '<b style="font-weight:normal" id="docs-internal-guid-1"><span style="font-weight:700">bold</span></b> and <i>it</i>' });

    expect(field()).toBe('**bold** and _it_');
    expect(ctx.view.state.doc.textContent).toBe('bold and it');
  });

  it('renders a del and a list, never as literal Markdown text', () => {
    const ctx = mount();

    paste(ctx, { html: '<ol><li>item</li></ol>' });

    expect(ctx.view.state.doc.textContent).toBe('item');
    expect(field()).toBe('1. item');
  });

  it('does not commit: a paste mirrors only', () => {
    const ctx = mount();
    const change = vi.fn();

    document.getElementById('field-1')!.addEventListener('change', change);
    paste(ctx, { html: '<p><strong>x</strong></p>' });

    expect(change).not.toHaveBeenCalled();
  });
});

describe('P2: plain text that looks like Markdown', () => {
  it('is rendered by the host renderer', () => {
    const ctx = mount();

    paste(ctx, { text: '# Title\n\n- a\n- b' });

    expect(field()).toBe('# Title\n\n- a\n- b');
    expect(ctx.view.state.doc.firstChild!.type.name).toBe('heading');
    expect(inputs).toBe(1);
  });

  it('a pasted word is text with no round trip', () => {
    const render = vi.fn(() => '<p>never</p>');

    renderPastesWith(render);

    const ctx = mount();

    paste(ctx, { text: 'word' });

    expect(render).not.toHaveBeenCalled();
    expect(ctx.view.state.doc.textContent).toBe('word');
  });

  it('an async renderer is inserted when it arrives; a rejection or a throw leaves the characters', async () => {
    const ctx = mount();

    renderPastesWith(async (md) => render(md));
    paste(ctx, { text: '**late**' });
    expect(ctx.view.state.doc.textContent).toBe('');
    await tick();
    expect(ctx.view.state.doc.textContent).toBe('late');

    renderPastesWith(() => Promise.reject(new Error('x')));
    paste(ctx, { text: '*kept*' });
    await tick();
    expect(ctx.view.state.doc.textContent).toBe('late*kept*');

    renderPastesWith(() => { throw new Error('y'); });
    paste(ctx, { text: '_also_' });
    expect(ctx.view.state.doc.textContent).toContain('_also_');
  });

  it('with no renderer asks /markdown/preview, and falls back to the text when it is refused', async () => {
    const ctx = mount();
    const fetched = vi.fn(() => Promise.reject(new Error('offline')));

    renderPastesWith(null);
    vi.stubGlobal('fetch', fetched);
    paste(ctx, { text: '**bold**' });
    await tick();

    expect(fetched).toHaveBeenCalledTimes(1);
    expect(ctx.view.state.doc.textContent).toBe('**bold**');

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ success: true, html: '<p><em>fine</em></p>' }) })));
    paste(ctx, { text: '*fine*' });
    await tick();

    expect(field()).toContain('_fine_');
  });

  it('a pasted address goes to the link handler first', async () => {
    setLinkTitleRequest(() => Promise.resolve(null));

    const ctx = mount();

    paste(ctx, { text: 'https://example.com/page' });

    expect(field()).toContain('[https://example.com/page](https://example.com/page)');
    expect(ctx.view.state.doc.textContent).toContain('https://example.com/page');
  });

  it('takes the page title when it resolves at once, a commit moment', async () => {
    setLinkTitleRequest(() => Promise.resolve({ url: 'https://example.com/page', title: 'The Page', host: 'example.com' }));

    const ctx = mount();
    const change = vi.fn();

    document.getElementById('field-1')!.addEventListener('change', change);
    paste(ctx, { text: 'https://example.com/page' });
    await tick();

    expect(field()).toBe('[The Page](https://example.com/page)');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('an address inside a code block is plain text', () => {
    const ctx = mount('```\nx\n```');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    paste(ctx, { text: 'https://example.com/page' });

    expect(ctx.view.state.doc.firstChild!.type.name).toBe('code_block');
    // The seeded block is "x" (its renderer newline is not text), so the caret at the end is on x's own line.
    expect(ctx.view.state.doc.textContent).toBe('xhttps://example.com/page');
  });

  it.each([
    ['Markdown', { text: '\n# double it\ny = x*2*3\nprint(y_z)' }, 'x = 1\n# double it\ny = x*2*3\nprint(y_z)'],
    ['HTML', { html: '<p>x <b>bold</b></p><p>y</p>', text: 'x bold\ny' }, 'x = 1x bold\ny'],
  ])('D14: %s pasted into a code block goes in as its plain text, verbatim', (_kind, flavours, code) => {
    const ctx = mount('```\nx = 1\n```');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    paste(ctx, flavours);

    expect(ctx.view.state.doc.childCount).toBe(1);
    expect(ctx.view.state.doc.firstChild!.textContent).toBe(code);
    expect(inputs).toBe(1);
  });

  it('D14: a text dropped into a code block goes in verbatim too', () => {
    const ctx = mount('```\nx = 1\n```');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    drop(ctx, { text: '- one\n- **two**' });

    expect(ctx.view.state.doc.childCount).toBe(1);
    expect(ctx.view.state.doc.firstChild!.textContent).toBe('x = 1- one\n- **two**');
  });

  it('a pasted no-break space survives (`unbreak` is for typing)', () => {
    const ctx = mount('x');

    ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.atEnd(ctx.view.state.doc)));
    paste(ctx, { text: ' 10 €' });

    expect(field()).toBe('x 10 €');
  });
});

describe('P3: a pasted ordered list keeps its start', () => {
  it.each([['3', 3], ['2024', 2024], ['1', 1]])('"%s." starts at %i', (marker, start) => {
    const ctx = mount();

    paste(ctx, { text: marker + '. first\n' + (Number(marker) + 1) + '. second' });

    const list = ctx.view.state.doc.firstChild!;

    expect(list.type.name).toBe('ordered_list');
    expect(list.attrs.start).toBe(start);
    expect(field()).toBe(marker + '. first\n' + (Number(marker) + 1) + '. second');
  });

  it('HTML that is a list with a start is rendered with it', () => {
    const ctx = mount();

    paste(ctx, { html: '<ol start="3"><li>a</li><li>b</li></ol>' });

    expect(ctx.view.state.doc.firstChild!.attrs.start).toBe(3);
  });
});

describe('P4: a drop', () => {
  it('carrying files is left alone: not prevented, nothing inserted', () => {
    const ctx = mount('kept');
    const event = drop(ctx, { files: [{ name: 'a.png' }], text: 'ignored' });

    expect(event.defaultPrevented).toBe(false);
    expect(ctx.view.state.doc.textContent).toBe('kept');
  });

  it('text is rendered as a paste', () => {
    const ctx = mount();
    const event = drop(ctx, { text: '**dropped**' });

    expect(event.defaultPrevented).toBe(true);
    expect(field()).toBe('**dropped**');
    expect(ctx.view.state.doc.textContent).toBe('dropped');
    expect(inputs).toBe(1);
  });
});
