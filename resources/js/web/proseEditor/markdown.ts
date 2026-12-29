/**
 * The only bridge between a PM document and Markdown (plan D2).
 *
 * In: `toHtml()` (`@piju/core/prose/html`) → `textOfPass` → the PM `DOMParser`.
 * Out: the run-length `DOMSerializer` → `toHtmlShape` → `text.ts` `toMarkdown()`.
 *
 * Every function takes the `Document` to build in: the browser's own, or a
 * linkedom document in Node (P4). Nothing here reads `window`.
 */
import { DOMParser as PMParser, type Node as PMNode } from 'prosemirror-model';

import { toHtml, type HtmlContext } from '@piju/core/prose/html';
import { toMarkdown } from '../rich/text';
import { host, schema } from './schema';
import { spanSerializer, textOfPass, toHtmlShape } from './shape';

const parser = PMParser.fromSchema(schema);
const serializer = spanSerializer(schema);

/** A PM document from rendered HTML — a box's `seededHtml`, or what `fill()` is handed. */
export function htmlToDoc(html: string, document: Document): PMNode {
  const box = document.createElement('div');

  box.innerHTML = html;
  textOfPass(box);

  return parser.parse(box);
}

/** A PM document from Markdown, through the one renderer. */
export function toDoc(markdown: string, ctx: HtmlContext, document: Document): PMNode {
  return htmlToDoc(toHtml(markdown, ctx), document);
}

/**
 * What a document saves as — the bytes today's editor would write for the same
 * box (`fidelity.test.ts`).
 */
export function toMarkdownOf(doc: PMNode, document: Document): string {
  const out = document.createElement('div');
  // ⚠️ PUT BACK AFTER: a view's own `list_item` draws with `host.doc`, and one module may serialise
  // into another document (Node's linkedom, in-process in a test) between two of its redraws.
  const was = host.doc;

  host.doc = document;

  try {
    out.appendChild(serializer.serializeFragment(doc.content, { document }));
  } finally {
    host.doc = was ?? document;
  }

  toHtmlShape(out);

  return toMarkdown(out);
}
