/**
 * The phone's PROSE page, driven through `window.__piju` exactly as native
 * drives it, against the REAL ProseMirror editor (`web/proseEditor/mount.ts`),
 * in jsdom — the 32 cases of `page.test.ts` ported 1:1 under the same names
 * (plan §3 of `dev-docs/2026-10-06-phone-live-editing-plan.md`), then what
 * only this page has: `text`, `leave`, `write`, `sent`, the room's socket.
 *
 * ⚠️ ONE PAGE PER DOCUMENT, SO ONE FLOW: `prose.ts` wires itself as it
 * evaluates. The cases run in order against the same page; the floor case
 * re-imports at the end. A case that writes a document does it the way
 * ProseMirror takes one — `fill` (the host's) or a transaction on the view —
 * never `innerHTML`, which PM reads back as a DOM change.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { toHtml } from '@piju/core/prose/html';
import { providerOf } from '../../../../resources/js/web/proseEditor/collab';
import { contextOf } from '../../../../resources/js/web/proseEditor/mount';
import { schema } from '../../../../resources/js/web/proseEditor/schema';
import { REMOTE_META } from '../../../../resources/js/web/proseEditor/types';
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
const view = () => contextOf('piju-box')!.view;
const frame = () => new Promise((resolve) => setTimeout(resolve, 40));

const render = (markdown: string) => toHtml(markdown, { mention: () => null, unknown: '', wiki: () => null, hrefs: 'server' });
/** The host's `fill`: the box says `markdown` — what the old cases wrote into `innerHTML`. */
const fill = (markdown: string) => window.TasksRichEditor!.fill('piju-box', render(markdown), markdown, true);

/** The caret (or a range) in the Nth text of the box holding `text`, as a PM selection, then the event the browser would fire. */
function select(text: string, at: 'start' | 'end' = 'start', length = 0): void {
  let found = -1;

  view().state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text) + (at === 'end' ? text.length : 0);
  });
  if (found < 0) throw new Error(`no text ${text}`);
  view().dispatch(view().state.tr.setSelection(TextSelection.create(view().state.doc, found, found + length)));
  document.dispatchEvent(new Event('selectionchange'));
}

const append = (text: string) => view().dispatch(view().state.tr.insertText(text, view().state.doc.content.size - 1));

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
  vi.stubGlobal('CSS', { supports: (query: string) => query === 'selector(:has(a))' });
  // jsdom draws no layout: `scrollIntoView` and a menu's placement ask a Range for rects.
  Range.prototype.getClientRects ??= (() => []) as unknown as Range['getClientRects'];
  Range.prototype.getBoundingClientRect ??= (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as unknown as Range['getBoundingClientRect'];
  await import('../prose');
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
    // The box carries the spec's placeholder.
    expect(input().getAttribute('data-placeholder')).toBe(words.specs.description.placeholder);
    // ⚠️ THE PROSE ENGINE, not the old one: this document's meta says no room, and the box is PM's.
    expect(box().getAttribute('data-rich-engine')).toBe('prose');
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
    append('!');
    append('!');

    expect((await until(last('input'), 'input')).markdown).toBe('**old** words!!');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(sent.filter((one) => one.type === 'input')).toHaveLength(1);
  });

  it('flush: answers flushed with what the box says, from inside the handler, without a blur', () => {
    sent.length = 0;
    drive({ type: 'flush', seq: 7 });

    expect(sent).toEqual([{ type: 'flushed', seq: 7, markdown: '**old** words!!' }]);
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
    Range.prototype.getBoundingClientRect = (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as unknown as Range['getBoundingClientRect'];
  });

  it('height: the page\'s own height, after a change, once per value', async () => {
    sent.length = 0;
    Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => 321 });
    view().dispatch(view().state.tr.insert(view().state.doc.content.size, schema.nodes.paragraph.create()));

    expect((await until(last('height'), 'height')).px).toBe(321);
    view().dispatch(view().state.tr.insert(view().state.doc.content.size, schema.nodes.paragraph.create()));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(sent.filter((one) => one.type === 'height')).toHaveLength(1);
  });

  it('linkQuery → links: the `/` search asks native, and its answer reaches the menu', async () => {
    sent.length = 0;
    // The menu's second step (a kind chosen) is what lets a group show.
    box().setAttribute('data-rich-link-kind', 'tasks');
    box().dispatchEvent(new CustomEvent('tasks:rich-task-query', { detail: { query: 'pla', length: 4 } }));
    const asked = await until(last('linkQuery'), 'linkQuery');

    expect(asked.query).toBe('pla');
    const groups = [{ key: 'tasks', label: 'Tasks', items: [{ title: 'Plan the week', url: '/items/5/open', done: false }] }];
    drive({ type: 'links', seq: asked.seq, groups });
    const row = await until(() => box().querySelector('[data-task-pick]'), 'the task row in the menu');

    expect(row.textContent).toContain('Plan the week');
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
    document.body.appendChild(link);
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
    expect(view().state.doc.textContent).toBe('');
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
    fill('some words');
    select('some words', 'start', 'some words'.length);

    drive({ type: 'command', do: 'bold' });
    expect(field().value).toBe('**some words**');
    expect(document.activeElement).toBe(input());

    drive({ type: 'command', do: 'h2' });
    expect(field().value).toBe('## **some words**');

    select('some words', 'end');
    drive({ type: 'command', do: 'mention' });
    // The `@` is TYPED (the picker opens on it), and typed after bold words it is bold.
    expect(field().value).toBe('## **some words@**');

    const was = field().value;
    drive({ type: 'command', do: 'delete' as never });
    drive({ type: 'command', do: 'undo' as never });
    expect(field().value).toBe(was);
  });

  it('command: native hears the box\'s text right after, not a key later', () => {
    fill('some words');
    select('some words', 'start', 'some words'.length);
    sent.length = 0;

    drive({ type: 'command', do: 'highlight' });

    expect(input().querySelector('mark')?.textContent).toBe('some words');
    expect(sent.filter((one) => one.type === 'input').at(-1)).toEqual({ type: 'input', markdown: field().value });
    expect(field().value).toContain('==some words==');
  });

  it('command subtask: the hidden web bar\'s own button, so the selected words go to native', () => {
    fill('call the printer today');
    select('call the printer today', 'start', 'call the printer'.length);
    sent.length = 0;

    drive({ type: 'command', do: 'subtask' });

    expect(sent).toContainEqual({ type: 'subtask', title: 'call the printer' });
    expect(input().textContent).toBe('call the printer today');
  });

  it('focusBox on a box already focused: refocuses quietly — no blur, no commit, the caret where it was', () => {
    fill('abc');
    input().focus();
    select('abc', 'start');
    view().dispatch(view().state.tr.setSelection(TextSelection.create(view().state.doc, 2)));
    sent.length = 0;

    drive({ type: 'focusBox' });

    expect(document.activeElement).toBe(input());
    expect(sent.filter((one) => one.type === 'blur' || one.type === 'commit')).toEqual([]);
    expect(view().state.selection.from).toBe(2);
  });

  it('active: the formats the caret stands in, once per change', async () => {
    fill('**bo*ld*** ~~x~~\n\n- [ ] task\n\n1. one');
    const reports = () => sent.filter((one): one is Extract<FromPage, { type: 'active' }> => one.type === 'active').map((one) => one.formats);

    sent.length = 0;
    // PM reads the selection and the page a frame later (`settles`): one report per frame.
    for (const [text, at] of [['ld', 'end'], ['ld', 'end'], ['x', 'end'], ['task', 'start'], ['one', 'start']] as const) {
      select(text, at);
      await frame();
    }

    expect(reports()).toEqual([['bold', 'italic'], ['strikeThrough'], ['checklist'], ['insertOrderedList']]);
  });

  it('active: a highlight lights, and so does a collapsed caret\'s typing style (bold pressed, nothing typed yet)', async () => {
    fill('==lit== plain');
    input().focus();
    const reports = () => sent.filter((one): one is Extract<FromPage, { type: 'active' }> => one.type === 'active').map((one) => one.formats);

    sent.length = 0;
    select('lit', 'start');
    await frame();
    select('plain', 'start');
    await frame();
    drive({ type: 'command', do: 'bold' });

    expect(reports()).toEqual([['highlight'], [], ['bold']]);
  });

  it('reveal: scrolls the Nth heading of the box into view, by index', () => {
    fill('## One\n\nx\n\n### Two');
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent ?? ''); };

    drive({ type: 'reveal', index: 1 });
    drive({ type: 'reveal', index: 5 });

    expect(seen).toEqual(['Two']);
  });

  it('image: an /attachments/ picture asks native by id and draws the answered data URL; others keep the stand-in', async () => {
    sent.length = 0;
    fill('![cat](/attachments/12/preview)![x](https://elsewhere.test/x.png)![dog](/attachments/13/preview)');
    const [cat, other, dog] = [...input().querySelectorAll('img[src]')];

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

  // ---------------------------------------------------------------- what only the prose page has (plan §3.1, §4.2)

  /** Bound as `collab.ts` leaves a box: its room attribute. The real room is `proseRoom.test.ts`'s. */
  const bind = () => box().setAttribute('data-rich-room', '');
  const remoteHeading = () => view().dispatch(view().state.tr
    .insert(view().state.doc.content.size, schema.nodes.heading.create({ level: 2 }, schema.text('Remote')))
    .setMeta(REMOTE_META, {}));

  it('a PM separator image gets no stand-in: a grey box in the line otherwise', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    // What Chrome and Safari draw at the end of a line that ends in an image or a widget.
    const separator = document.createElement('img');
    separator.className = 'ProseMirror-separator';
    separator.setAttribute('alt', '');
    input().firstElementChild!.append(separator);
    await frame();

    expect(separator.hasAttribute('srcset')).toBe(false);
  });

  it('text: a remote heading posts text, trailing, and no input', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    bind();
    sent.length = 0;
    remoteHeading();

    const text = await until(last('text'), 'text');

    expect(text.markdown).toBe('plain\n\n## Remote');
    expect(sent.filter((one) => one.type === 'input')).toEqual([]);
    // Said once: nothing changed after it.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(sent.filter((one) => one.type === 'text')).toHaveLength(1);
  });

  it('text: a local edit is an input, and posts no text after it', async () => {
    sent.length = 0;
    append('!');
    await until(last('input'), 'input');
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(sent.filter((one) => one.type === 'text')).toEqual([]);
  });

  it('input while bound: sent says whether its frames went, and a blur or a command posts none', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    bind();
    sent.length = 0;
    append('a');
    expect(await until(last('input'), 'input')).toEqual({ type: 'input', markdown: 'plaina', sent: true });

    // `collab.ts` marks the box unsent: the next edit says so, and so does a change with no edit after it (a close).
    box().setAttribute('data-rich-unsent', '');
    await until(last('sent'), 'sent');
    expect(last('sent')()).toEqual({ type: 'sent', sent: false });
    sent.length = 0;
    append('b');
    expect((await until(last('input'), 'input')).sent).toBe(false);

    sent.length = 0;
    box().removeAttribute('data-rich-unsent');
    await until(last('sent'), 'sent');
    expect(last('sent')()).toEqual({ type: 'sent', sent: true });

    // Neither a blur nor a command: no edit, so no input.
    await frame();
    sent.length = 0;
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    drive({ type: 'command', do: 'bold' });
    await frame();
    expect(sent.filter((one) => one.type === 'input')).toEqual([]);
  });

  it('acked: an input still pending goes first, so a late one cannot bring a cleared draft back', async () => {
    sent.length = 0;
    append('c');
    box().dispatchEvent(new CustomEvent('prose:acked'));

    expect(sent.map((one) => one.type)).toEqual(['input', 'acked']);
    await frame();
    expect(sent.filter((one) => one.type === 'input')).toHaveLength(1);
  });

  it('room, stored: Node\'s words reach the host as they are', async () => {
    sent.length = 0;
    box().dispatchEvent(new CustomEvent('prose:room', { detail: { bound: true } }));
    box().dispatchEvent(new CustomEvent('prose:stored', { detail: { markdown: 'saved', sha: 'x', updatedAt: '2026-10-06T10:00:00+00:00' } }));
    box().dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'saved', keep: true } }));

    expect(sent).toEqual([
      { type: 'room', bound: true },
      { type: 'stored', markdown: 'saved', updatedAt: '2026-10-06T10:00:00+00:00' },
      { type: 'room', bound: false, stored: 'saved', keep: true },
    ]);
  });

  it('leave: a box that never bound answers left at once, and takes the box back', async () => {
    seed({ stored: 'plain', room: { doc: 'note', id: 7, host: 'web.piju.app' } });
    await until(last('seeded'), 'seeded');
    // The ticket is asked and never answered: the box is today's editor, no room.
    await until(last('ticket'), 'ticket');
    append('!');
    sent.length = 0;

    drive({ type: 'leave', seq: 41 });

    expect(sent.filter((one) => one.type === 'left')).toEqual([{ type: 'left', seq: 41, text: 'plain!', stored: 'plain', keep: false, fork: false }]);
    expect(document.getElementById('piju-box')).toBeNull();
    // Asked again with nothing mounted: the same answer, still at once.
    drive({ type: 'leave', seq: 42, discard: true });
    expect(last('left')()).toMatchObject({ seq: 42, keep: false, fork: false });
    // The edit's input, which waited for its frame, went before the answer, and nothing follows it.
    await frame();
    expect(sent.filter((one) => one.type === 'input' || one.type === 'left').map((one) => one.type)).toEqual(['input', 'left', 'left']);
    expect(sent.find((one) => one.type === 'input')).toEqual({ type: 'input', markdown: 'plain!' });
  });

  it('leave while bound: the input waiting for its frame goes first, bound, with sent — never after left', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    bind();
    append('!');
    sent.length = 0;

    drive({ type: 'leave', seq: 43 });
    await frame();

    expect(sent.filter((one) => one.type === 'input' || one.type === 'left')).toEqual([
      { type: 'input', markdown: 'plain!', sent: true },
      { type: 'left', seq: 43, text: 'plain!', stored: 'plain', keep: false, fork: false },
    ]);
  });

  it('write: one local transaction, answered written; a read-only box takes none', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    sent.length = 0;
    drive({ type: 'write', seq: 3, markdown: '# Title', at: 'top' });

    expect(last('written')()).toEqual({ type: 'written', seq: 3, done: true });
    expect(field().value).toBe('# Title\n\nplain');
    await until(last('input'), 'input');
    drive({ type: 'write', seq: 4, markdown: 'all new', at: 'all' });
    expect(field().value).toBe('all new');

    seed({ stored: 'plain', readOnly: true });
    await until(last('seeded'), 'seeded');
    drive({ type: 'write', seq: 5, markdown: 'nope', at: 'all' });
    expect(last('written')()).toEqual({ type: 'written', seq: 5, done: false });
    expect(field().value).toBe('plain');
  });

  it('a mention chip is named from the seed\'s people, with no round trip; an id it cannot name reads as unknown', async () => {
    seed({ stored: 'plain' });
    await until(last('seeded'), 'seeded');
    sent.length = 0;
    // What a peer's mention is when it reaches this box: the id only (`write` draws no names).
    drive({ type: 'write', seq: 6, markdown: 'hi <@3> and <@9>', at: 'all' });
    await until(() => input().querySelectorAll('.tasks-mention').length === 2 && [...input().querySelectorAll('.tasks-mention')].map((chip) => chip.textContent), 'two chips');
    await frame();

    expect([...input().querySelectorAll('.tasks-mention')].map((chip) => chip.textContent)).toEqual(['@Ada Lovelace', `@${words.mentionUnknown}`]);
    // Naming is the page's own: nothing asked of native.
    expect(sent.filter((one) => one.type !== 'written' && one.type !== 'input' && one.type !== 'height' && one.type !== 'active' && one.type !== 'caret')).toEqual([]);
  });

  it('the room\'s socket: the ticket is asked, a grant opens a bridge socket, and its frames cross as base64', async () => {
    sent.length = 0;
    seed({ stored: 'plain', room: { doc: 'note', id: 7, host: 'web.piju.app' } });
    const ticket = await until(last('ticket'), 'ticket');

    drive({ type: 'ticketed', seq: ticket.seq, answer: { ticket: 'x.y', schema: 1, doc: 'note.7', role: 'rw', url: 'wss://web.piju.app/collab/ws' } });
    const open = await until(last('sockOpen'), 'sockOpen');

    expect(open.url).toBe('wss://web.piju.app/collab/ws');
    drive({ type: 'sock', id: open.id, ev: 'open' });
    const frame0 = await until(last('sockSend'), 'the auth frame');

    // Hocuspocus's first frame names the document and carries the token: bytes, as base64.
    expect(atob(frame0.b64)).toContain('note.7');
    // A close the box was never told about is the network's: it keeps its doc and the provider asks again.
    drive({ type: 'sock', id: open.id, ev: 'close', code: 1006, reason: '' });
    expect(document.getElementById('piju-box')).not.toBeNull();
  });

  it('M12: while a socket is CLOSING (a stale one force-closed, esm :350) nothing is sent: the provider queues', async () => {
    sent.length = 0;
    seed({ stored: 'plain', room: { doc: 'note', id: 7, host: 'web.piju.app' } });
    const ticket = await until(last('ticket'), 'ticket');

    drive({ type: 'ticketed', seq: ticket.seq, answer: { ticket: 'x.y', schema: 1, doc: 'note.7', role: 'rw', url: 'wss://web.piju.app/collab/ws' } });
    const open = await until(last('sockOpen'), 'sockOpen');

    drive({ type: 'sock', id: open.id, ev: 'open' });
    await until(last('sockSend'), 'the auth frame');
    bind();
    await frame();
    sent.length = 0;

    // `checkConnection`'s first tries: the socket is closed and the provider carries on, queueing every send.
    (providerOf.get(contextOf('piju-box')!)!.configuration.websocketProvider as unknown as { webSocket: { close(): void } }).webSocket.close();
    expect(sent).toEqual([{ type: 'sockClose', id: open.id }, { type: 'sent', sent: false }]);
    append('x');
    expect(await until(last('input'), 'input')).toEqual({ type: 'input', markdown: 'plainx', sent: false });
    expect(sent.filter((one) => one.type === 'sockSend')).toEqual([]);

    // The relay's close: no socket CLOSING, and (this box never synced, so `collab.ts` marked nothing) sent again.
    drive({ type: 'sock', id: open.id, ev: 'close', code: 1000, reason: '' });
    expect(last('sent')()).toEqual({ type: 'sent', sent: true });
  });

  it('a ticket the host could not fetch is no room: the box stays today\'s editor', async () => {
    sent.length = 0;
    seed({ stored: 'plain', room: { doc: 'note', id: 7, host: 'web.piju.app' } });
    const ticket = await until(last('ticket'), 'ticket');

    drive({ type: 'ticketed', seq: ticket.seq, answer: null });
    await frame();

    expect(sent.filter((one) => one.type === 'sockOpen')).toEqual([]);
    expect(box().hasAttribute('data-rich-room')).toBe(false);
  });

  it('below the floor, ready says so', async () => {
    sent.length = 0;
    vi.stubGlobal('CSS', { supports: () => false });
    vi.resetModules();
    await import('../prose');

    expect(sent).toContainEqual({ type: 'ready', rich: false });
  });
});
