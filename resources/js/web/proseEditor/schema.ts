/**
 * The ProseMirror schema: exactly the shapes `toHtml()` emits and `text.ts`
 * reads, so `toMarkdown()` stays the one serialiser (plan D2). Spike S2's
 * schema (`spike/collab-s2:spikes/collab-s2/src/schema.ts`), with two changes.
 *
 * ⚠️ NO READER-SPECIFIC DATA IN THE DOCUMENT (plan §4.1). `mention` keeps
 * `{id}` and `wiki` keeps `{title}`; a shared Y doc must not carry one
 * reader's names or note links to another. The editor draws the label and the
 * href with node views from the mounting reader's own ports (`view.ts`).
 * `toDOM` here is the serialiser's shape and needs only `data-mention-id` /
 * `data-wiki-title` (`text.ts` `inline()`).
 *
 * ⚠️ AND `image.dataAlt`, which S2 predates: `988f3504` made `text.ts` prefer
 * `data-alt` (the alt with each mention as `<@id>`) over `alt`. Without it a
 * `![<@18>](…)` body saves the person's name again.
 *
 * Used by the browser AND Node (P4): nothing here may touch `window`.
 */
import { Schema, type DOMOutputSpec, type Node as PMNode } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

import { serverHref } from '@piju/core/prose/html';

/**
 * The schema's version. Node refuses a ticket of another one (plan §4.5);
 * bump it on any change that alters what a stored Y state means.
 */
export const PROSE_SCHEMA = 1;

/**
 * The document `list_item`'s `toDOM` builds with — PM's `renderSpec` cannot
 * put a box beside a content hole. `markdown.ts` sets it to the document it
 * serialises into; a browser starts with its own.
 */
export const host: { doc: Document } = {
  doc: (typeof document === 'undefined' ? undefined : document) as Document,
};

const WS = { preserveWhitespace: true as const };

/**
 * ⚠️ AN HREF OR SRC IS CHECKED HERE, ON THE WAY IN AND ON THE WAY OUT. A live
 * room's document is built from Y state (y-prosemirror calls `schema.mark()`
 * with whatever attrs a peer sent), past every Markdown path's rule, and a
 * read-only box leaves a link press to the browser: a `javascript:` href from
 * an editor ran in a viewer's session. The SERVER's rule, not `safeHref`: the
 * serialiser reads this `toDOM`, and the tap rule here deleted an `ftp:` link
 * the server keeps on the first save (`text.ts` `toMarkdown()`). A press in a
 * read-only box applies the tap rule (`links.ts`).
 */
function kept(url: unknown): string | null {
  return typeof url === 'string' && serverHref(url) !== '' ? url : null;
}

function boxOf(li: HTMLElement): boolean | null {
  const first = Array.from(li.children)[0];
  const pool = [...Array.from(li.children), ...(first?.tagName === 'P' ? Array.from(first.children) : [])];
  const input = pool.find((el) => el.tagName === 'INPUT' && (el.getAttribute('type') ?? '').toLowerCase() === 'checkbox');

  return input ? input.hasAttribute('checked') : null;
}

const tables = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (dom) => dom.getAttribute('align'),
      setDOMAttr: (value, attrs) => {
        if (value) {
          attrs.align = value;
        }
      },
    },
  },
});

for (const cell of [tables.table_cell, tables.table_header]) {
  cell.parseDOM = cell.parseDOM!.map((rule) => ({ ...rule, ...WS }));
}

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    // `tight`: a paragraph PM made round an item's bare words. It draws as
    // `span[data-tight]`, which `toHtmlShape()` unwraps, so a tight item is
    // `<li>words</li>` again and text.ts keeps the list tight.
    paragraph: {
      group: 'block',
      content: 'inline*',
      attrs: { tight: { default: true } },
      parseDOM: [{ tag: 'p', attrs: { tight: false }, ...WS }],
      toDOM: (node: PMNode): DOMOutputSpec => (node.attrs.tight ? ['span', { 'data-tight': '' }, 0] : ['p', 0]),
    },
    heading: {
      group: 'block',
      content: 'inline*',
      defining: true,
      attrs: { level: { default: 1 } },
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: 'h' + level, attrs: { level }, ...WS })),
      toDOM: (node) => ['h' + node.attrs.level, 0],
    },
    blockquote: { group: 'block', content: 'block+', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    code_block: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      defining: true,
      attrs: { language: { default: null } },
      parseDOM: [{
        tag: 'pre',
        preserveWhitespace: 'full',
        contentElement: (dom) => (dom as HTMLElement).querySelector('code') ?? (dom as HTMLElement),
        getAttrs: (dom) => ({ language: /(?:^|\s)language-(\S+)/.exec((dom as HTMLElement).querySelector('code')?.getAttribute('class') ?? '')?.[1] ?? null }),
      }],
      toDOM: (node) => ['pre', ['code', node.attrs.language ? { class: 'language-' + node.attrs.language } : {}, 0]],
    },
    bullet_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
    ordered_list: {
      group: 'block',
      content: 'list_item+',
      attrs: { start: { default: 1 } },
      parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ start: (dom as HTMLElement).hasAttribute('start') ? Number((dom as HTMLElement).getAttribute('start')) : 1 }) }],
      toDOM: (node) => (node.attrs.start === 1 ? ['ol', 0] : ['ol', { start: String(node.attrs.start) }, 0]),
    },
    // The task box is an item attribute; toDOM puts the `input` back as the item's first child.
    list_item: {
      content: 'block+',
      defining: true,
      attrs: { checked: { default: null } },
      parseDOM: [{ tag: 'li', getAttrs: (dom) => ({ checked: boxOf(dom as HTMLElement) }), ...WS }],
      toDOM: (node) => {
        const li = host.doc.createElement('li');

        if (node.attrs.checked !== null) {
          const input = host.doc.createElement('input');

          if (node.attrs.checked) {
            input.setAttribute('checked', '');
          }

          input.setAttribute('disabled', '');
          input.setAttribute('type', 'checkbox');
          li.appendChild(input);
        }

        return { dom: li, contentDOM: li } as unknown as DOMOutputSpec;
      },
    },
    ...tables,
    text: { group: 'inline' },
    hard_break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
    image: {
      group: 'inline',
      inline: true,
      draggable: true,
      attrs: { src: { default: '' }, alt: { default: '' }, title: { default: null }, dataAlt: { default: null } },
      parseDOM: [{
        tag: 'img',
        getAttrs: (dom) => {
          const el = dom as HTMLElement;

          return { src: kept(el.getAttribute('src')) ?? '', alt: el.getAttribute('alt') ?? '', title: el.getAttribute('title'), dataAlt: el.getAttribute('data-alt') };
        },
      }],
      toDOM: (node) => ['img', {
        ...(node.attrs.dataAlt !== null ? { 'data-alt': node.attrs.dataAlt } : {}),
        src: kept(node.attrs.src) ?? '',
        alt: node.attrs.alt,
        ...(node.attrs.title ? { title: node.attrs.title } : {}),
      }],
    },
    // ⚠️ `{id}` ONLY — see the head of this file. The text `<@id>` is what a
    // copy puts on the clipboard; on screen a node view draws the name.
    mention: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { id: {} },
      parseDOM: [{ tag: 'span[data-mention-id]', priority: 60, getAttrs: (dom) => ({ id: (dom as HTMLElement).getAttribute('data-mention-id') }) }],
      toDOM: (node) => ['span', { class: 'tasks-mention', 'data-mention-id': node.attrs.id, contenteditable: 'false' }, '<@' + node.attrs.id + '>'],
    },
    // ⚠️ `{title}` ONLY: the href is the reader's (their notes), drawn by a node view.
    wiki: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { title: {} },
      parseDOM: [
        { tag: 'a[data-wiki-title]', priority: 60, getAttrs: (dom) => ({ title: (dom as HTMLElement).getAttribute('data-wiki-title') }) },
        { tag: 'span[data-wiki-title]', priority: 60, getAttrs: (dom) => ({ title: (dom as HTMLElement).getAttribute('data-wiki-title') }) },
      ],
      toDOM: (node) => ['span', { class: 'tasks-wiki', 'data-wiki-title': node.attrs.title }, node.attrs.title],
    },
  },
  marks: {
    link: {
      attrs: { href: { default: null }, title: { default: null } },
      inclusive: false,
      parseDOM: [{ tag: 'a', getAttrs: (dom) => ({ href: kept((dom as HTMLElement).getAttribute('href')), title: (dom as HTMLElement).getAttribute('title') }) }],
      toDOM: (mark) => ['a', { ...(kept(mark.attrs.href) !== null ? { href: mark.attrs.href } : {}), ...(mark.attrs.title ? { title: mark.attrs.title } : {}) }, 0],
    },
    em: { parseDOM: [{ tag: 'em' }], toDOM: () => ['em', 0] },
    strong: { parseDOM: [{ tag: 'strong' }], toDOM: () => ['strong', 0] },
    del: { parseDOM: [{ tag: 'del' }], toDOM: () => ['del', 0] },
    mark: { parseDOM: [{ tag: 'mark' }], toDOM: () => ['mark', 0] },
    u: { parseDOM: [{ tag: 'u' }, { tag: 'ins' }], toDOM: () => ['u', 0] },
    code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
});
// No rule for `input`: an unknown empty element parses to nothing, and the box is the item's attribute.
