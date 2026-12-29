/**
 * A link mark's href from a Y room never reaches the page unchecked: y-prosemirror builds marks
 * with `schema.mark()` straight from the Y state, past every Markdown path's href rule, and a
 * read-only box leaves a link press to the browser.
 */
import { DOMParser } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it } from 'vitest';
import { ySyncPlugin } from 'y-prosemirror';
import * as Y from 'yjs';

import { toHtml } from '@piju/core/prose/html';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { contextOf, mountProseBox } from '../mount';
import { schema } from '../schema';
import type { BoxContext } from '../types';
import { plugins as uploadPlugins } from '../uploads';

const words = richEditorChrome.en;

let views: EditorView[] = [];
let unmount: (() => void) | null = null;

afterEach(() => {
  views.forEach((view) => view.destroy());
  views = [];
  unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

/** A read-only view bound to a Y doc whose one paragraph carries `attrs` on its words. */
function roomWith(attrs: Record<string, unknown>): HTMLElement {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('prosemirror');
  const paragraph = new Y.XmlElement('paragraph');
  const text = new Y.XmlText();

  paragraph.setAttribute('tight', false as unknown as string);
  fragment.insert(0, [paragraph]);
  paragraph.insert(0, [text]);
  text.insert(0, 'click', attrs);

  const place = document.body.appendChild(document.createElement('div'));
  const view = new EditorView(place, { state: EditorState.create({ schema, plugins: [ySyncPlugin(fragment)] }), editable: () => false });

  views.push(view);

  return view.dom;
}

describe('a link from the room', () => {
  it.each(['javascript:window.__pwned=1', ' JaVa\tScRiPt:alert(1)', 'vbscript:x', 'data:text/html,<script>1</script>', 'file:///etc/passwd'])('draws no href for %s', (href) => {
    const a = roomWith({ link: { href, title: null } }).querySelector('a');

    expect(a?.textContent).toBe('click');
    expect(a?.hasAttribute('href')).toBe(false);
  });

  it('keeps an href the server keeps', () => {
    expect(roomWith({ link: { href: 'https://example.com/x', title: null } }).querySelector('a')?.getAttribute('href')).toBe('https://example.com/x');
    expect(roomWith({ link: { href: '/spaces/1-a', title: null } }).querySelector('a')?.getAttribute('href')).toBe('/spaces/1-a');
  });
});

describe('an image from the room', () => {
  it('draws no src the server refuses', () => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.node('image', { src: 'javascript:alert(1)' })])]);
    const place = document.body.appendChild(document.createElement('div'));
    const view = new EditorView(place, { state: EditorState.create({ doc }), editable: () => false });

    views.push(view);
    expect(view.dom.querySelector('img')?.getAttribute('src') ?? '').toBe('');
  });

  it('draws no src the server refuses through the editing box\'s image view either', () => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.node('image', { src: 'javascript:alert(1)' }), schema.node('image', { src: '/attachments/7/a.png' })])]);
    const place = document.body.appendChild(document.createElement('div'));
    const ctx = { box: place, ports: {} } as unknown as BoxContext;
    const view = new EditorView(place, { state: EditorState.create({ doc, plugins: uploadPlugins(ctx) }), editable: () => false });

    views.push(view);

    const srcs = Array.from(view.dom.querySelectorAll('img:not(.ProseMirror-separator)')).map((img) => img.getAttribute('src'));

    expect(srcs).toEqual(['', '/attachments/7/a.png']);
  });
});

describe('parsing a link', () => {
  it('keeps the words and drops an href the server refuses', () => {
    const el = document.createElement('div');

    el.innerHTML = '<p><a href="javascript:alert(1)">click</a></p>';

    const doc = DOMParser.fromSchema(schema).parse(el);
    let href: unknown = 'unset';

    doc.descendants((node) => {
      const link = node.marks.find((m) => m.type === schema.marks.link);

      if (link) {
        href = link.attrs.href;
      }
    });

    expect(doc.textContent).toBe('click');
    expect(href).toBeNull();
  });
});

describe('a press on a link in a read-only box', () => {
  function readOnly(): HTMLElement {
    const host = document.body.appendChild(document.createElement('div'));
    const markdown = 'see [it](https://example.com/a)';

    unmount = mountProseBox(host, {
      chrome: { ...words.specs.description, box: 'box-1', value: 'field-1' },
      labels: words.labels,
      seededHtml: toHtml(markdown, { mention: () => 'Nika', unknown: 'someone', wiki: () => null, hrefs: 'server' }),
      markdown,
      boxId: 'box-1',
      valueId: 'field-1',
      editable: false,
    });

    return contextOf('box-1')!.view.dom;
  }

  const press = (a: Element): boolean => !a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

  it('is the browser\'s for an href the tap rule follows', () => {
    expect(press(readOnly().querySelector('a')!)).toBe(false);
  });

  it('is refused for an href the server keeps but the tap rule does not follow', () => {
    const dom = readOnly();
    const a = dom.querySelector('a')!;

    // `data:image/png` passes the server's rule; no box should navigate to it.
    a.setAttribute('href', 'data:image/png;base64,AAAA');
    expect(press(a)).toBe(true);
  });
});
