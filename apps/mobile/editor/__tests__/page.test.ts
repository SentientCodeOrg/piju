/**
 * The phone editor page, driven through `window.__piju` exactly as native
 * drives it — every message of D4's bridge table in
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`, against the REAL
 * editor (`web/rich/host.ts` + `editor.ts`), in jsdom.
 *
 * ⚠️ ONE PAGE PER DOCUMENT, SO ONE FLOW: `page.ts` wires itself as it
 * evaluates, and the editor publishes its window roster once. The cases run
 * in order against the same page; the floor case re-imports at the end.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import type { FromPage, ToPage } from '../../src/ui/editor/bridge';

const sent: FromPage[] = [];
const words = richEditorChrome.en;

function drive(message: ToPage): void {
  window.__piju!(message);
}

async function until<T>(find: () => T | undefined | null | false, what: string): Promise<T> {
  for (let i = 0; i < 200; i += 1) {
    const found = find();

    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error(`never saw ${what}; sent: ${JSON.stringify(sent.map((one) => one.type))}`);
}

const last = <T extends FromPage['type']>(type: T) => () =>
  [...sent].reverse().find((one): one is Extract<FromPage, { type: T }> => one.type === type);

const box = () => document.getElementById('piju-box')!;
const input = () => box().querySelector<HTMLElement>('[data-rich-input]')!;
const field = () => document.getElementById('piju-value') as HTMLTextAreaElement;

function seed(over: Partial<Extract<ToPage, { type: 'seed' }>> = {}): void {
  drive({
    type: 'seed',
    spec: words.specs.description,
    labels: words.labels,
    stored: '**old** words',
    draft: null,
    people: [{ id: 3, name: 'Ada Lovelace' }],
    wiki: [['cash-up', 40]],
    scheme: 'dark',
    tokens: { paper: '#101010', accent: '#ff0000' },
    mentionUnknown: words.mentionUnknown,
    links: true,
    uploads: true,
    ...over,
  });
}

beforeAll(async () => {
  window.ReactNativeWebView = { postMessage: (data: string) => { sent.push(JSON.parse(data)); } };
  // ⚠️ jsdom HAS NO `execCommand`; an image goes in through `insertHTML`, at the caret.
  document.execCommand = ((command: string, _ui?: boolean, value?: string) => {
    const selection = window.getSelection();

    if (command === 'insertHTML' && selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.insertNode(range.createContextualFragment(value ?? ''));
    }

    return true;
  }) as typeof document.execCommand;
  vi.stubGlobal('CSS', { supports: (query: string) => query === 'selector(:has(a))' });
  await import('../page');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the phone editor page', () => {
  it('reports ready with its capability, before anything is seeded', () => {
    expect(sent[0]).toEqual({ type: 'ready', rich: true });
    expect(window.__piju).toBeTypeOf('function');
  });

  it('seed: wires the box, fills the stored text, answers seeded with the baseline, and themes the page', async () => {
    seed();
    const seeded = await until(last('seeded'), 'seeded');

    expect(seeded.baseline).toBe('**old** words');
    expect(field().value).toBe('**old** words');
    expect(input().querySelector('strong')?.textContent).toBe('old');
    expect(input().getAttribute('data-rich-wired')).toBe('1');
    expect(document.documentElement.style.getPropertyValue('--paper')).toBe('#101010');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    // No `/` for nobody: a mention resolves through the seeded people, and the
    // box carries the spec's placeholder.
    expect(input().getAttribute('data-placeholder')).toBe(words.specs.description.placeholder);
  });

  it('theme: the app\'s scheme and tokens, onto :root', () => {
    drive({ type: 'theme', scheme: 'light', tokens: { paper: '#fafafa' } });

    expect(document.documentElement.style.getPropertyValue('--paper')).toBe('#fafafa');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('focusBox: focuses the box, which posts focus once', async () => {
    sent.length = 0;
    drive({ type: 'focusBox' });

    expect(document.activeElement).toBe(input());
    await until(last('focus'), 'focus');
    expect(sent.filter((one) => one.type === 'focus')).toHaveLength(1);
  });

  it('input: each edit reaches native once per frame, as Markdown', async () => {
    sent.length = 0;
    input().innerHTML = '<p>new <strong>words</strong></p>';
    input().dispatchEvent(new InputEvent('input', { bubbles: true }));
    input().dispatchEvent(new InputEvent('input', { bubbles: true }));

    expect((await until(last('input'), 'input')).markdown).toBe('new **words**');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(sent.filter((one) => one.type === 'input')).toHaveLength(1);
  });

  it('flush: answers flushed with what the box says, from inside the handler, without a blur', () => {
    sent.length = 0;
    drive({ type: 'flush', seq: 7 });

    expect(sent).toEqual([{ type: 'flushed', seq: 7, markdown: 'new **words**' }]);
    expect(document.activeElement).toBe(input());
  });

  it('caret: where the caret sits, in page coordinates', async () => {
    sent.length = 0;
    // jsdom lays nothing out; a caret 52px down is what WebKit would measure.
    Range.prototype.getBoundingClientRect = () => ({ top: 30, bottom: 52, left: 0, right: 0, width: 0, height: 22, x: 0, y: 30, toJSON: () => ({}) });
    const range = document.createRange();
    range.selectNodeContents(input());
    range.collapse(false);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    expect((await until(last('caret'), 'caret')).y).toBe(52);

    // Asked again once the keyboard is up, with no selection change.
    sent.length = 0;
    drive({ type: 'caret' });
    expect((await until(last('caret'), 'caret on request')).y).toBe(52);
    delete (Range.prototype as Partial<Range>).getBoundingClientRect;
  });

  it('height: the page\'s own height, after a change, once per value', async () => {
    sent.length = 0;
    Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => 321 });
    input().appendChild(document.createElement('p'));

    expect((await until(last('height'), 'height')).px).toBe(321);
    input().appendChild(document.createElement('p'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(sent.filter((one) => one.type === 'height')).toHaveLength(1);
  });

  it('linkQuery → links: the `/` search asks native, and its answer reaches the menu', async () => {
    sent.length = 0;
    const shown = vi.spyOn(window.TasksRichEditor!, 'showLinks');
    box().dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'pla', length: 4 } }));
    const asked = await until(last('linkQuery'), 'linkQuery');

    expect(asked.query).toBe('pla');
    const groups = [{ key: 'tasks', label: 'Tasks', items: [{ title: 'Plan the week', url: '/items/5/open', done: false }] }];
    drive({ type: 'links', seq: asked.seq, groups });
    await until(() => shown.mock.calls.length > 0, 'showLinks');
    expect(shown).toHaveBeenCalledWith(box(), groups, 4);
    shown.mockRestore();
    window.TasksRichEditor!.closeMenu(box());
  });

  it('pick → picked → upload → uploaded: native holds the files, the page only names them', async () => {
    sent.length = 0;
    // The `/` menu's Image: the description's upload, into the prose.
    box().querySelector<HTMLElement>('[data-insert-pick="image"]')!.click();
    const pick = await until(last('pick'), 'pick');

    expect(pick.image).toBe(true);
    drive({ type: 'picked', seq: pick.seq, names: ['plan.png'] });
    const upload = await until(last('upload'), 'upload');

    expect(upload).toMatchObject({ pick: pick.seq, index: 0 });
    drive({ type: 'uploaded', seq: upload.seq, stored: { id: 9, name: 'plan.png', url: '/attachments/9/preview' } });
    const img = await until(() => input().querySelector<HTMLImageElement>('img[srcset]'), 'the image, stood in');

    // ⚠️ THE CSP LOADS NO ATTACHMENT: a data: stand-in on `srcset`, which the
    // serialiser never reads, so the Markdown keeps the file.
    expect(img.getAttribute('srcset')).toMatch(/^data:image\/svg\+xml,/);
    // Drawn as its alt text (Decided: the alt-text placeholder), never as a broken image.
    expect(decodeURIComponent(img.getAttribute('srcset')!)).toContain('>plan.png</text>');
    expect(img.getAttribute('src')).toBe('/attachments/9/preview');
    await until(() => field().value.includes('![plan.png](/attachments/9/preview)'), 'the image in the Markdown');
    // Committed, not merely mirrored: an inserted image saves like a blur.
    expect(last('commit')()?.markdown).toContain('![plan.png](/attachments/9/preview)');
  });

  it('uploaded null: a refused upload inserts nothing', async () => {
    sent.length = 0;
    const before = input().querySelectorAll('img').length;
    box().querySelector<HTMLElement>('[data-insert-pick="image"]')!.click();
    const pick = await until(last('pick'), 'pick');
    drive({ type: 'picked', seq: pick.seq, names: ['huge.png'] });
    const upload = await until(last('upload'), 'upload');
    drive({ type: 'uploaded', seq: upload.seq, stored: null });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(input().querySelectorAll('img')).toHaveLength(before);
  });

  it('subtask: the selected words go to native', () => {
    sent.length = 0;
    box().dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: 'Buy milk' } }));

    expect(sent).toEqual([{ type: 'subtask', title: 'Buy milk' }]);
  });

  it('open: window.open becomes a message, and no link click navigates', () => {
    sent.length = 0;
    expect(window.open('https://example.test/x', '_blank', 'noopener')).toBeNull();
    expect(sent).toEqual([{ type: 'open', href: 'https://example.test/x' }]);

    const link = document.createElement('a');
    link.href = 'mailto:someone@example.test';
    input().appendChild(link);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(location.href).not.toContain('mailto');
    link.remove();
  });

  it('a move into the box\'s own panel is not a blur', () => {
    sent.length = 0;
    const panelField = document.createElement('input');
    box().appendChild(panelField);
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: panelField }));

    expect(sent.filter((one) => one.type === 'blur')).toEqual([]);
    panelField.remove();
  });

  it('commit then blur: leaving the box commits, then says blur with the last input first', async () => {
    sent.length = 0;
    input().dispatchEvent(new FocusEvent('blur'));
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));

    expect(sent.map((one) => one.type)).toEqual(['commit', 'input', 'blur']);
    expect(sent[0]).toEqual({ type: 'commit', markdown: field().value });
  });

  it('blurBox (native\'s "Done"): the box blurs, which commits and says blur', () => {
    input().blur();
    drive({ type: 'focusBox' });
    expect(document.activeElement).toBe(input());
    sent.length = 0;
    drive({ type: 'blurBox' });

    expect(document.activeElement).not.toBe(input());
    expect(sent.map((one) => one.type)).toEqual(['commit', 'input', 'blur']);
  });

  it('a window blur is a blur too, once', () => {
    input().blur();
    drive({ type: 'focusBox' });
    expect(sent.at(-1)).toEqual({ type: 'focus' });
    sent.length = 0;
    window.dispatchEvent(new FocusEvent('blur'));
    window.dispatchEvent(new FocusEvent('blur'));

    expect(sent.filter((one) => one.type === 'blur')).toHaveLength(1);
  });

  it('seed with a draft: the baseline is the STORED spelling, the box says the draft', async () => {
    sent.length = 0;
    seed({ stored: 'stored *text*', draft: 'my unsaved draft' });
    const seeded = await until(last('seeded'), 'seeded');

    expect(seeded.baseline).toBe('stored *text*');
    expect(field().value).toBe('my unsaved draft');
    expect(input().textContent).toContain('my unsaved draft');
  });

  it('clear: empties the box and its field', () => {
    drive({ type: 'clear' });

    expect(field().value).toBe('');
    expect(input().textContent).toBe('');
  });

  it('seed bare (the full-page editor): the web bar is not drawn, and its DOM stays', async () => {
    sent.length = 0;
    seed({ stored: 'plain', bare: true });
    await until(last('seeded'), 'seeded');

    expect(document.body.classList.contains('piju-bare')).toBe(true);
    expect(box().querySelector('[data-rich-do="bold"]')).not.toBeNull();
  });

  it('seed nobar (the drawer\'s composer): the web bar is not drawn, the box is not a page', async () => {
    sent.length = 0;
    seed({ stored: '', nobar: true });
    await until(last('seeded'), 'seeded');

    expect(document.body.classList.contains('piju-nobar')).toBe(true);
    expect(document.body.classList.contains('piju-bare')).toBe(false);
    expect(box().querySelector('[data-rich-do="bold"]')).not.toBeNull();
  });

  it('command: the web toolbar\'s own command runs on the box, and a word off the list runs nothing', () => {
    const calls: unknown[][] = [];
    const real = document.execCommand;
    document.execCommand = ((...args: Parameters<typeof document.execCommand>) => { calls.push(args); return real(...args); }) as typeof document.execCommand;

    try {
      input().innerHTML = '<p>some words</p>';
      const range = document.createRange();
      range.selectNodeContents(input().querySelector('p')!);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);

      drive({ type: 'command', do: 'bold' });
      expect(calls).toContainEqual(['bold', false, null]);
      expect(document.activeElement).toBe(input());

      drive({ type: 'command', do: 'h2' });
      expect(calls).toContainEqual(['formatBlock', false, '<h2>']);

      drive({ type: 'command', do: 'mention' });
      expect(calls).toContainEqual(['insertText', false, '@']);

      calls.length = 0;
      drive({ type: 'command', do: 'delete' as never });
      drive({ type: 'command', do: 'undo' as never });
      expect(calls).toEqual([]);
    } finally {
      document.execCommand = real;
    }
  });

  it('command: native hears the box\'s text right after, not a key later', () => {
    input().innerHTML = '<p>some words</p>';
    const range = document.createRange();
    range.selectNodeContents(input().querySelector('p')!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    sent.length = 0;

    drive({ type: 'command', do: 'highlight' });

    expect(input().querySelector('mark')?.textContent).toBe('some words');
    expect(sent.filter((one) => one.type === 'input').at(-1)).toEqual({ type: 'input', markdown: field().value });
    expect(field().value).toContain('==some words==');
  });

  it('command subtask: the hidden web bar\'s own button, so the selected words go to native', () => {
    input().innerHTML = '<p>call the printer today</p>';
    const text = input().querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 16);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    sent.length = 0;

    drive({ type: 'command', do: 'subtask' });

    expect(sent).toContainEqual({ type: 'subtask', title: 'call the printer' });
    expect(input().textContent).toBe('call the printer today');
  });

  it('focusBox on a box already focused: refocuses quietly — no blur, no commit, the caret where it was', () => {
    input().innerHTML = '<p>abc</p>';
    input().focus();
    const text = input().querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 1);
    range.collapse(true);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    sent.length = 0;

    drive({ type: 'focusBox' });

    expect(document.activeElement).toBe(input());
    expect(sent.filter((one) => one.type === 'blur' || one.type === 'commit')).toEqual([]);
    expect(window.getSelection()!.getRangeAt(0).startOffset).toBe(1);
  });

  it('active: the formats the caret stands in, once per change', () => {
    input().innerHTML = '<p><strong>bo<em>ld</em></strong> <s>x</s></p><ul><li><input type="checkbox">task</li></ul><ol><li>one</li></ol><ul><li><p><input type="checkbox">loose</p></li></ul>';
    const at = (node: Node) => {
      const range = document.createRange();
      range.setStart(node, 0);
      range.collapse(true);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    };
    const reports = () => sent.filter((one): one is Extract<FromPage, { type: 'active' }> => one.type === 'active').map((one) => one.formats);

    sent.length = 0;
    at(input().querySelector('em')!.firstChild!);
    at(input().querySelector('em')!.firstChild!);
    at(input().querySelector('s')!.firstChild!);
    at(input().querySelector('ul li')!.lastChild!);
    at(input().querySelector('ol li')!.firstChild!);
    // A loose item holds its box in its first `p`: still a checklist.
    at(input().querySelector('li p')!.lastChild!);

    expect(reports()).toEqual([['bold', 'italic'], ['strikeThrough'], ['checklist'], ['insertOrderedList'], ['checklist']]);
  });

  it('active: a highlight lights, and so does a collapsed caret\'s typing style (bold pressed, nothing typed yet)', () => {
    input().innerHTML = '<p><mark>lit</mark> plain</p>';
    input().focus();
    const at = (node: Node) => {
      const range = document.createRange();
      range.setStart(node, 0);
      range.collapse(true);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    };
    const reports = () => sent.filter((one): one is Extract<FromPage, { type: 'active' }> => one.type === 'active').map((one) => one.formats);
    const real = document.queryCommandState;
    sent.length = 0;

    try {
      at(input().querySelector('mark')!.firstChild!);
      document.queryCommandState = ((command: string) => command === 'bold') as typeof document.queryCommandState;
      at(input().querySelector('p')!.lastChild!);
    } finally {
      document.queryCommandState = real;
    }

    expect(reports()).toEqual([['highlight'], ['bold']]);
  });

  it('reveal: scrolls the Nth heading of the box into view, by index', () => {
    input().innerHTML = '<h2>One</h2><p>x</p><h3>Two</h3>';
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent ?? ''); };

    drive({ type: 'reveal', index: 1 });
    drive({ type: 'reveal', index: 5 });

    expect(seen).toEqual(['Two']);
  });

  it('image: an /attachments/ picture asks native by id and draws the answered data URL; others keep the stand-in', async () => {
    sent.length = 0;
    input().innerHTML = '<p><img src="/attachments/12/preview" alt="cat"><img src="https://elsewhere.test/x.png" alt="x"><img src="/attachments/13/preview" alt="dog"></p>';
    const [cat, other, dog] = [...input().querySelectorAll('img')];

    const asked = await until(() => sent.filter((one): one is Extract<FromPage, { type: 'image' }> => one.type === 'image').length === 2
      && sent.filter((one): one is Extract<FromPage, { type: 'image' }> => one.type === 'image'), 'two image asks');
    expect(asked.map((one) => one.id)).toEqual([12, 13]);
    expect(other.srcset).toMatch(/^data:image\/svg\+xml,/);
    const standIn = cat.srcset;

    drive({ type: 'image', seq: asked[0].seq, url: 'data:image/png;base64,AAAA' });
    drive({ type: 'image', seq: asked[1].seq, url: null });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(cat.srcset).toBe('data:image/png;base64,AAAA');
    expect(standIn).toMatch(/^data:image\/svg\+xml,/);
    expect(dog.srcset).toMatch(/^data:image\/svg\+xml,/);
    // The stored Markdown is untouched: the serialiser reads `src`.
    expect(cat.getAttribute('src')).toBe('/attachments/12/preview');
  });

  it('seed: a note\'s box takes inline uploads — every file into the prose', async () => {
    sent.length = 0;
    seed({ uploads: 'inline' });
    await until(last('seeded'), 'seeded');

    expect(box().getAttribute('data-rich-uploads')).toBe('inline');
  });

  it('seed readOnly: a view-only note reads — not editable, no bar — and still asks for its pictures', async () => {
    sent.length = 0;
    seed({ readOnly: true, uploads: false, stored: '![cat](/attachments/21/preview)' });
    await until(last('seeded'), 'seeded');

    expect(input().getAttribute('contenteditable')).not.toBe('true');
    expect(document.body.classList.contains('piju-nobar')).toBe(true);
    await until(() => sent.some((one) => one.type === 'image' && one.id === 21), 'the picture ask');
  });

  it('below the floor, ready says so', async () => {
    sent.length = 0;
    vi.stubGlobal('CSS', { supports: () => false });
    vi.resetModules();
    await import('../page');

    expect(sent).toContainEqual({ type: 'ready', rich: false });
  });
});
