/**
 * B6's F1 (uploads: picker, `tasks:rich-upload`, inline image or file link, the
 * chip tray and its roster hooks) and F2 (the image node view), through the real
 * `mountProseBox()`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { ROSTER, contextOf, mountProseBox } from '../mount';
import { askForFiles } from '../uploads';
import type { BoxContext, ProseBoxPorts } from '../types';

const words = richEditorChrome.en;
const render = (md: string): string => toHtml(md, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' });

let host: HTMLElement;
let unmount: (() => void) | null;
let changes: number;

function mount(uploads: boolean | 'inline', ports: ProseBoxPorts, markdown = ''): BoxContext {
  unmount = mountProseBox(host, {
    chrome: { ...words.specs[uploads === 'inline' ? 'note' : 'comment'], uploads, box: 'box-1', value: 'field-1' } as never,
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  }, ports);
  changes = 0;
  document.getElementById('field-1')!.addEventListener('change', () => changes++);

  return contextOf('box-1')!;
}

const q = <T extends HTMLElement>(selector: string): T => document.querySelector<T>('#box-1 ' + selector)!;
const field = (): string => (document.getElementById('field-1') as HTMLTextAreaElement).value;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const file = (name: string, type = ''): File => new File(['x'], name, { type });
const click = (selector: string): void => void q(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

/** Press the paperclip. */
async function attach(): Promise<void> {
  click('[data-rich-attach]');
  await tick();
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

describe('F1: the chip tray (a composer)', () => {
  it('the paperclip asks the port\'s picker, uploads over tasks:rich-upload and keeps a chip with its id', async () => {
    let finish: (stored: { id: number; name: string; url: string } | null) => void = () => {};
    const upload = vi.fn(() => new Promise<{ id: number; name: string; url: string } | null>((resolve) => { finish = resolve; }));
    const pick = vi.fn(() => Promise.resolve([file('plan.pdf'), file('b.txt')]));

    mount(true, { upload, pick });
    await attach();

    expect(pick).toHaveBeenCalledWith(false);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(q('[data-rich-files]').hidden).toBe(false);
    expect(document.querySelectorAll('#box-1 .tasks-rich-file.is-working')).toHaveLength(2);
    expect(ROSTER.filesPending('box-1')).toBe(true);
    expect(ROSTER.files('box-1')).toEqual([]);

    finish({ id: 7, name: 'plan.pdf', url: '/attachments/7/preview' });
    await tick();

    expect(ROSTER.files('box-1')).toEqual([7]);
    expect(q('.tasks-rich-file-name').textContent).toBe('plan.pdf');
    expect(changes).toBe(0);
  });

  it('a refused upload takes its chip away, and the tray hides', async () => {
    mount(true, { upload: () => Promise.resolve(null), pick: () => Promise.resolve([file('a.pdf')]) });
    await attach();
    await tick();

    expect(document.querySelectorAll('#box-1 .tasks-rich-file')).toHaveLength(0);
    expect(q('[data-rich-files]').hidden).toBe(true);
    expect(ROSTER.filesPending('box-1')).toBe(false);
  });

  it('a chip\'s cross removes the chip and keeps the file; clearFiles empties the tray', async () => {
    mount(true, { upload: () => Promise.resolve({ id: 3, name: 'a.pdf', url: '/attachments/3/x' }), pick: () => Promise.resolve([file('a.pdf'), file('b.pdf')]) });
    await attach();
    await tick();

    expect(ROSTER.files('box-1')).toEqual([3, 3]);

    click('[data-rich-file-drop]');
    expect(ROSTER.files('box-1')).toEqual([3]);

    ROSTER.clearFiles('box-1');
    expect(ROSTER.files('box-1')).toEqual([]);
    expect(q('[data-rich-files]').hidden).toBe(true);
  });

  it('with no pick port, a hidden file input is opened and thrown away', async () => {
    const upload = vi.fn(() => Promise.resolve({ id: 5, name: 'c.pdf', url: '/attachments/5/x' }));
    const clicked = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    mount(true, { upload });
    click('[data-rich-attach]');

    const picker = q<HTMLInputElement>('input[type="file"]');

    expect(clicked).toHaveBeenCalled();
    expect(picker.multiple).toBe(true);
    Object.defineProperty(picker, 'files', { value: [file('c.pdf')] });
    picker.dispatchEvent(new Event('change'));
    await tick();

    expect(upload).toHaveBeenCalledWith(expect.anything(), false);
    expect(document.querySelector('#box-1 input[type="file"]')).toBeNull();
    expect(ROSTER.files('box-1')).toEqual([5]);
  });

  it('a box with no uploads does nothing', () => {
    const pick = vi.fn(() => Promise.resolve([]));

    mount(false, { upload: () => Promise.resolve(null), pick });
    q('.tasks-rich-input, [data-rich-input]').dispatchEvent(new Event('focus'));

    expect(pick).not.toHaveBeenCalled();
  });
});

describe('F1: inline uploads (a note)', () => {
  it('a picture goes in as an image at the caret, and is a commit moment', async () => {
    const ctx = mount('inline', { upload: () => Promise.resolve({ id: 9, name: 'cat.png', url: '/attachments/9/preview' }), pick: () => Promise.resolve([file('cat.png', 'image/png')]) }, 'hello');

    askForFiles(ctx, true);
    await tick();

    expect(field()).toContain('![cat.png](/attachments/9/preview)');
    expect(ctx.view.state.doc.textContent).toBe('hello');
    expect(changes).toBe(1);
    expect(document.querySelectorAll('#box-1 .tasks-rich-file')).toHaveLength(0);
  });

  it('anything else is a link to its preview, also a commit moment', async () => {
    const ctx = mount('inline', { upload: () => Promise.resolve({ id: 4, name: 'plan.pdf', url: '/attachments/4/preview' }), pick: () => Promise.resolve([file('plan.pdf', 'application/pdf')]) });

    askForFiles(ctx, false);
    await tick();

    expect(field()).toBe('[plan.pdf](/attachments/4/preview)');
    expect(changes).toBe(1);
  });

  it('a dismissed file dialog (cancel, no change) takes its input out of the box', () => {
    const ctx = mount('inline', { upload: () => Promise.resolve({ id: 9, name: 'cat.png', url: '/attachments/9/preview' }) });

    askForFiles(ctx, true);
    const picker = ctx.box.querySelector('input[type=file]')!;

    expect(picker).not.toBeNull();
    picker.dispatchEvent(new Event('cancel'));

    expect(ctx.box.querySelector('input[type=file]')).toBeNull();
    expect(changes).toBe(0);
  });

  it('a refused scheme in the stored url inserts nothing', async () => {
    const ctx = mount('inline', { upload: () => Promise.resolve({ id: 4, name: 'x.png', url: 'javascript:alert(1)' }), pick: () => Promise.resolve([file('x.png', 'image/png')]) });

    askForFiles(ctx, true);
    await tick();

    expect(field()).toBe('');
    expect(changes).toBe(0);
  });
});

describe('F2: the image node view', () => {
  it('draws an image as the schema does, and the desktop\'s stand-in attributes never reach the document', async () => {
    const image = vi.fn((id: number) => 'asset://localhost/' + id);
    const ctx = mount(true, { image }, '![cat](/attachments/5/preview)');
    const img = q<HTMLImageElement>('img[src]');

    expect(img.getAttribute('src')).toBe('/attachments/5/preview');
    expect(img.getAttribute('alt')).toBe('cat');
    await tick();
    expect(image).toHaveBeenCalledWith(5);
    expect(img.getAttribute('srcset')).toBe('asset://localhost/5');

    // What `standInImages` does to the live node: a hover name and the marker.
    img.title = 'cat';
    img.dataset.titleStandIn = '';
    await tick();

    expect(ctx.view.state.doc.firstChild!.firstChild!.attrs.title).toBeNull();
    expect(field()).toBe('![cat](/attachments/5/preview)');
  });
});
