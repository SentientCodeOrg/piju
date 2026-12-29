/**
 * B5: L1 (the link panel), L2 (the link popover), L3 (a pasted address), K8 (the panel's keys) —
 * through the real `mountProseBox()`.
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { setLinkTitleRequest } from '../../linkTitle';
import { pasteLink, soleUrl } from '../links';
import { contextOf, mountProseBox } from '../mount';
import type { BoxContext } from '../types';

const words = richEditorChrome.en;
const render = (md: string): string => toHtml(md, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' });

let host: HTMLElement;
let unmount: (() => void) | null;
let counts: { input: number; change: number };

function mount(markdown: string): BoxContext {
  unmount = mountProseBox(host, {
    chrome: { ...words.specs.description, box: 'box-1', value: 'field-1' },
    labels: words.labels,
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  });

  counts = { input: 0, change: 0 };
  document.getElementById('box-1')!.addEventListener('input', () => counts.input++);
  document.getElementById('field-1')!.addEventListener('change', () => counts.change++);

  return contextOf('box-1')!;
}

const q = <T extends HTMLElement>(selector: string): T => document.querySelector<T>('#box-1 ' + selector)!;
const field = (): string => (document.getElementById('field-1') as HTMLTextAreaElement).value;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const click = (selector: string): void => void q(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
const select = (ctx: BoxContext, from: number, to = from): void => ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.create(ctx.view.state.doc, from, to)));

/** The position of `text`'s first character in the doc. */
function at(ctx: BoxContext, text: string): number {
  let found = -1;

  ctx.view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(text)) {
      found = pos + node.text!.indexOf(text);
    }
  });

  return found;
}

function fill(text: string, url: string): void {
  q<HTMLInputElement>('[data-rich-link-text]').value = text;
  q<HTMLInputElement>('[data-rich-link-url]').value = url;
}

function keyIn(selector: string, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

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
  setLinkTitleRequest(null);
  delete window.TasksNotePostIt;
  vi.restoreAllMocks();
});

describe('L1: the link panel', () => {
  it('the link button opens it over the selected words, URL field focused', () => {
    const ctx = mount('alpha beta gamma');

    select(ctx, at(ctx, 'beta'), at(ctx, 'beta') + 4);
    click('[data-rich-do="link"]');

    expect(q('[data-rich-link]').hidden).toBe(false);
    expect(q<HTMLInputElement>('[data-rich-link-text]').value).toBe('beta');
    expect(q<HTMLInputElement>('[data-rich-link-url]').value).toBe('');
    expect(q('[data-rich-link-remove]').hidden).toBe(true);
    expect(document.activeElement).toBe(q('[data-rich-link-url]'));
  });

  it('⌘K opens it too', () => {
    const ctx = mount('alpha');

    ctx.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }));

    expect(q('[data-rich-link]').hidden).toBe(false);
  });

  it('Apply links the words it remembered, though focus left the prose for the fields', () => {
    const ctx = mount('alpha beta gamma');

    select(ctx, at(ctx, 'beta'), at(ctx, 'beta') + 4);
    click('[data-rich-do="link"]');
    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/x';
    click('[data-rich-link-apply]');

    expect(field()).toBe('alpha [beta](https://example.org/x) gamma');
    expect(q('[data-rich-link]').hidden).toBe(true);
    expect(counts.input).toBe(1);
  });

  it('keeps the other marks on the words when only the address is given', () => {
    const ctx = mount('alpha **beta** gamma');

    select(ctx, at(ctx, 'beta'), at(ctx, 'beta') + 4);
    click('[data-rich-do="link"]');
    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/x';
    click('[data-rich-link-apply]');

    expect(field()).toBe('alpha **[beta](https://example.org/x)** gamma');
  });

  it('changed words replace the selection; an empty text field makes the address the words', () => {
    const ctx = mount('alpha beta gamma');

    select(ctx, at(ctx, 'beta'), at(ctx, 'beta') + 4);
    click('[data-rich-do="link"]');
    fill('the second', 'https://example.org/x');
    click('[data-rich-link-apply]');

    expect(field()).toBe('alpha [the second](https://example.org/x) gamma');

    select(ctx, at(ctx, 'gamma') + 5);
    click('[data-rich-do="link"]');
    fill('', 'https://example.org/y');
    click('[data-rich-link-apply]');

    expect(field()).toBe('alpha [the second](https://example.org/x) gamma[https://example.org/y](https://example.org/y)');
  });

  it('a bare caret inserts the link there', () => {
    const ctx = mount('alpha');

    select(ctx, 6);
    click('[data-rich-do="link"]');
    fill('site', 'https://example.org');
    click('[data-rich-link-apply]');
    ctx.view.dispatch(ctx.view.state.tr.insertText(' end'));

    expect(field()).toBe('alpha[site](https://example.org) end');
  });

  it('a caret inside a link edits THAT link: fields filled, Remove offered, Apply changes the address', () => {
    const ctx = mount('go [there](https://example.org/a) now');

    select(ctx, at(ctx, 'there') + 2);
    click('[data-rich-do="link"]');

    expect(q<HTMLInputElement>('[data-rich-link-text]').value).toBe('there');
    expect(q<HTMLInputElement>('[data-rich-link-url]').value).toBe('https://example.org/a');
    expect(q('[data-rich-link-remove]').hidden).toBe(false);

    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/b';
    click('[data-rich-link-apply]');

    expect(field()).toBe('go [there](https://example.org/b) now');
  });

  it('Remove unlinks and keeps the words', () => {
    const ctx = mount('go [there](https://example.org/a) now');

    select(ctx, at(ctx, 'there') + 2);
    click('[data-rich-do="link"]');
    click('[data-rich-link-remove]');

    expect(field()).toBe('go there now');
    expect(q('[data-rich-link]').hidden).toBe(true);
  });

  it('an empty or refused address leaves the prose alone', () => {
    const ctx = mount('alpha beta');

    select(ctx, 1, 6);
    click('[data-rich-do="link"]');
    fill('alpha', 'javascript:alert(1)');
    click('[data-rich-link-apply]');

    expect(ctx.view.state.doc.textContent).toBe('alpha beta');
    expect(ctx.view.state.doc.rangeHasMark(1, 6, ctx.view.state.schema.marks.link)).toBe(false);
    expect(counts.input).toBe(0);
    expect(q('[data-rich-link]').hidden).toBe(true);
  });

  it('follows a peer\'s edit made while the panel is open', () => {
    const ctx = mount('alpha beta');

    select(ctx, at(ctx, 'beta'), at(ctx, 'beta') + 4);
    click('[data-rich-do="link"]');
    ctx.view.dispatch(ctx.view.state.tr.insertText('new ', 1));
    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/x';
    click('[data-rich-link-apply]');

    expect(field()).toBe('new alpha [beta](https://example.org/x)');
  });
});

describe('K8: the panel\'s fields', () => {
  it('Enter applies', () => {
    const ctx = mount('alpha beta');

    select(ctx, 1, 6);
    click('[data-rich-do="link"]');
    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/x';

    const event = keyIn('[data-rich-link-url]', 'Enter');

    expect(event.defaultPrevented).toBe(true);
    expect(field()).toBe('[alpha](https://example.org/x) beta');
  });

  it('Escape cancels, stops short of the drawer, and puts the caret back in the prose', () => {
    const ctx = mount('alpha beta');
    const drawer = vi.fn();

    document.body.addEventListener('keydown', drawer);
    select(ctx, 1, 6);
    click('[data-rich-do="link"]');
    q<HTMLInputElement>('[data-rich-link-url]').value = 'https://example.org/x';

    const event = keyIn('[data-rich-link-url]', 'Escape');

    document.body.removeEventListener('keydown', drawer);

    expect(event.defaultPrevented).toBe(true);
    expect(drawer).not.toHaveBeenCalled();
    expect(q('[data-rich-link]').hidden).toBe(true);
    expect(field()).toBe('alpha beta');
    expect(ctx.view.hasFocus()).toBe(true);
  });
});

describe('L2: the link popover', () => {
  const anchor = (): HTMLElement => document.querySelector<HTMLElement>('#box-1 [data-rich-input] a')!;
  const press = (init: MouseEventInit = {}): MouseEvent => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });

    anchor().dispatchEvent(event);

    return event;
  };

  it('a press on a link opens it, with the address shown and no navigation', () => {
    mount('go [there](https://example.org/a) now');

    const event = press();

    expect(event.defaultPrevented).toBe(true);
    expect(q('[data-rich-link-menu]').hidden).toBe(false);
    expect(q('[data-rich-link-menu-url]').textContent).toBe('https://example.org/a');
    expect(q('[data-rich-link-menu-url]').hidden).toBe(false);
    expect(q('[data-rich-link-postit]').hidden).toBe(true);
    expect(q('[data-rich-link-go]').hidden).toBe(false);
  });

  it('⌘, ⇧, ⌥ and ctrl clicks pass through to the browser', () => {
    mount('go [there](https://example.org/a) now');

    for (const init of [{ metaKey: true }, { shiftKey: true }, { altKey: true }, { ctrlKey: true }]) {
      expect(press(init).defaultPrevented).toBe(false);
    }

    expect(q('[data-rich-link-menu]').hidden).toBe(true);
  });

  it('offers nothing in a read-only box', () => {
    const ctx = mount('go [there](https://example.org/a) now');

    ctx.view.setProps({ editable: () => false });

    expect(press().defaultPrevented).toBe(false);
    expect(q('[data-rich-link-menu]').hidden).toBe(true);
  });

  it('Edit opens the panel on that link, and the popover goes', () => {
    mount('go [there](https://example.org/a) now');
    press();
    click('[data-rich-link-edit]');

    expect(q('[data-rich-link-menu]').hidden).toBe(true);
    expect(q('[data-rich-link]').hidden).toBe(false);
    expect(q<HTMLInputElement>('[data-rich-link-url]').value).toBe('https://example.org/a');
    expect(q('[data-rich-link-remove]').hidden).toBe(false);
  });

  it('Unlink takes the link off and keeps the words', () => {
    mount('go [there](https://example.org/a) now');
    press();
    click('[data-rich-link-off]');

    expect(field()).toBe('go there now');
    expect(q('[data-rich-link-menu]').hidden).toBe(true);
  });

  it('a press on a [[wiki]] link offers Remove, which leaves its title as plain text', () => {
    mount('go [[Some title]] now');

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    q('[data-wiki-title]').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(q('[data-rich-link-menu]').hidden).toBe(false);
    expect(q('[data-rich-link-edit]').hidden).toBe(true);
    expect(q('[data-rich-link-go]').hidden).toBe(true);
    expect(q('[data-rich-link-menu-url]').hidden).toBe(true);

    click('[data-rich-link-off]');

    expect(field()).toBe('go Some title now');
    expect(q('[data-wiki-title]')).toBeNull();
  });

  it('after a [[wiki]] press, a plain link gets Edit back', () => {
    mount('go [[Some title]] and [there](https://example.org/a)');
    q('[data-wiki-title]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    press();

    expect(q('[data-rich-link-edit]').hidden).toBe(false);
    expect(q('[data-rich-link-menu-url]').hidden).toBe(false);
  });

  it('Go opens the address in a new tab, noopener; a scheme the prose cannot hold is not opened', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    mount('go [there](https://example.org/a) now');
    press();
    click('[data-rich-link-go]');

    expect(open).toHaveBeenCalledWith('https://example.org/a', '_blank', 'noopener');
  });

  it('a note link offers the post-it, hides the address, and opens it by id', () => {
    const show = vi.fn();

    window.TasksNotePostIt = { tooNarrow: () => false, show } as unknown as typeof window.TasksNotePostIt;
    mount('see [note](/notes/7/open) now');
    press();

    expect(q('[data-rich-link-postit]').hidden).toBe(false);
    expect(q('[data-rich-link-menu-url]').hidden).toBe(true);

    click('[data-rich-link-postit]');

    expect(show).toHaveBeenCalledWith(7);
  });

  it('the post-it row is hidden where the post-it is too narrow', () => {
    window.TasksNotePostIt = { tooNarrow: () => true, show: vi.fn() } as unknown as typeof window.TasksNotePostIt;
    mount('see [note](/notes/7/open) now');
    press();

    expect(q('[data-rich-link-postit]').hidden).toBe(true);
  });

  it('a note link on another origin is not a note', () => {
    window.TasksNotePostIt = { tooNarrow: () => false, show: vi.fn() } as unknown as typeof window.TasksNotePostIt;
    mount('see [note](https://elsewhere.example/notes/7/open) now');
    press();

    expect(q('[data-rich-link-postit]').hidden).toBe(true);
  });
});

describe('L3: a pasted address', () => {
  it('lands as a link at once, and takes the page\'s title when it resolves (a commit moment)', async () => {
    let answer: (found: { url: string; title: string; host: string } | null) => void = () => {};

    setLinkTitleRequest(() => new Promise((resolve) => { answer = resolve; }));

    const ctx = mount('alpha');

    select(ctx, 6);

    expect(pasteLink(ctx, soleUrl('https://example.org/l3-swap'))).toBe(true);
    expect(field()).toBe('alpha[https://example.org/l3-swap](https://example.org/l3-swap)');
    expect(counts.change).toBe(0);

    // The caret is OUTSIDE the link: what is typed next is not part of it.
    ctx.view.dispatch(ctx.view.state.tr.insertText('!'));
    expect(field()).toBe('alpha[https://example.org/l3-swap](https://example.org/l3-swap)!');

    const inputs = counts.input;

    answer({ url: 'https://example.org/l3-swap', title: 'The Page', host: 'example.org' });
    await tick();

    expect(field()).toBe('alpha[The Page](https://example.org/l3-swap)!');
    expect(counts.change).toBe(1);
    // The old swap was a bare write plus a mirror: a change, and no `input` of its own (QUIET_META).
    expect(counts.input).toBe(inputs);
  });

  it('leaves the address alone when nothing comes back, with no commit', async () => {
    setLinkTitleRequest(() => Promise.resolve(null));

    const ctx = mount('alpha');

    select(ctx, 6);
    pasteLink(ctx, 'https://example.org/l3-none');
    await tick();

    expect(field()).toBe('alpha[https://example.org/l3-none](https://example.org/l3-none)');
    expect(counts.change).toBe(0);
  });

  it('does not touch a link the reader deleted while it asked', async () => {
    let answer: (found: { url: string; title: string; host: string } | null) => void = () => {};

    setLinkTitleRequest(() => new Promise((resolve) => { answer = resolve; }));

    const ctx = mount('alpha');

    select(ctx, 6);
    pasteLink(ctx, 'https://example.org/l3-gone');
    ctx.view.dispatch(ctx.view.state.tr.delete(1, ctx.view.state.doc.content.size - 1));
    answer({ url: 'https://example.org/l3-gone', title: 'Late', host: 'example.org' });
    await tick();

    expect(field()).toBe('');
    expect(counts.change).toBe(0);
  });

  it('refuses what it cannot hold, so the paste is the caller\'s: no address, a refused scheme', () => {
    const ctx = mount('alpha');

    expect(pasteLink(ctx, null)).toBe(false);
    expect(pasteLink(ctx, 'javascript:alert(1)')).toBe(false);
    expect(field()).toBe('alpha');
  });

  it('replaces a selection', () => {
    setLinkTitleRequest(() => Promise.resolve(null));

    const ctx = mount('alpha beta');

    select(ctx, 1, 6);
    pasteLink(ctx, 'https://example.org/l3-sel');

    expect(field()).toBe('[https://example.org/l3-sel](https://example.org/l3-sel) beta');
  });
});
