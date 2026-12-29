/**
 * B6 (collaborative-editing plan §7 P1): P1–P4, the paste and drop handlers.
 * `rich/editor.ts` `insertPasted` `:2063-2145` and the `paste`/`drop` listeners
 * `:6043-6130`; the renderer is `mount.ts`'s `pasteRenderer()`.
 *
 * ⚠️ THE ONE RENDERER. Pasted Markdown becomes formatting by asking the host's
 * renderer (or `/markdown/preview` when it set none), never by parsing it here;
 * pasted HTML is converted to Markdown by `markdownFromHtml` first, so the box
 * only ever holds the shape its own serialiser can read back.
 *
 * ⚠️ A PASTE MIRRORS AND DOES NOT COMMIT (C2): the reader is still typing. The
 * exception is a pasted address's late title swap, which `links.ts` commits.
 */
import { DOMParser as PMParser, Fragment, Slice } from 'prosemirror-model';
import { Plugin, TextSelection } from 'prosemirror-state';

import { markdownFromHtml } from '../rich/text';
import { pasteLink, soleUrl } from './links';
import { pasteRenderer } from './mount';
import { schema } from './schema';
import { textOfPass } from './shape';
import type { BoxContext, ChromeHandlersOf, PluginsOf } from './types';

const parser = PMParser.fromSchema(schema);

/** Put a slice where the caret is, as PM's own paste does. */
function put(ctx: BoxContext, slice: Slice): void {
  const { view } = ctx;

  if (view.isDestroyed || !view.editable) {
    return;
  }

  view.focus();
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}

/** `execCommand('insertText')`: one line goes in as typed, more become paragraphs (a code block keeps its newlines). */
function insertText(ctx: BoxContext, text: string): void {
  const { view } = ctx;

  if (view.isDestroyed || !view.editable) {
    return;
  }

  if (!text.includes('\n') || view.state.selection.$from.parent.type.spec.code) {
    view.focus();
    view.dispatch(view.state.tr.insertText(text).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));

    return;
  }

  const paragraphs = text.split(/\r?\n/).map((line) => schema.nodes.paragraph.create({ tight: false }, line === '' ? null : schema.text(line)));

  put(ctx, new Slice(Fragment.from(paragraphs), 1, 1));
}

/** `execCommand('insertHTML')` of the renderer's output. */
function insertHtml(ctx: BoxContext, html: string): void {
  const box = ctx.input.ownerDocument.createElement('div');

  box.innerHTML = html;
  textOfPass(box);
  put(ctx, parser.parseSlice(box, { context: ctx.view.state.selection.$from }));
}

/**
 * Insert text somebody pasted, as the server would render it. A paste that
 * cannot be rendered lands as plain text, which loses formatting and nothing else.
 */
function insertPasted(ctx: BoxContext, plain: string, markdown = false): void {
  if (plain === '') {
    return;
  }

  // D14: A PASTE INTO CODE IS PLAIN TEXT, verbatim — no renderer, no address (the drop and the paste both come here).
  if (ctx.view.state.selection.$from.parent.type.spec.code) {
    insertText(ctx, plain);

    return;
  }

  // ⚠️ BEFORE THE MARKDOWN ROUND TRIP: an address is full of the characters that
  // make this think a paste might be Markdown, and the renderer would answer with
  // an autolink whose text is the address — which is exactly what this replaces.
  if (pasteLink(ctx, soleUrl(plain))) {
    return;
  }

  if (!markdown && !plain.includes('\n') && !/[*_`[#>-]/.test(plain)) {
    insertText(ctx, plain);

    return;
  }

  const asText = (): void => insertText(ctx, plain);
  const asHtml = (html: string): void => insertHtml(ctx, html);
  const render = pasteRenderer();

  if (render !== null) {
    // Guarded: a native host's own mention/wiki context is code this module does not own.
    try {
      const drawn = render(plain);

      if (typeof drawn === 'string') {
        asHtml(drawn);
      } else {
        // A promise is inserted when it arrives, with the same guard: any failure leaves the characters.
        drawn.then(asHtml).catch(asText);
      }
    } catch {
      asText();
    }

    return;
  }

  fetch('/markdown/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body: plain }),
  }).then((response) => response.json()).then((parsed: { success?: boolean; html?: string } | null) => {
    if (!parsed || !parsed.success) {
      throw new Error('refused');
    }

    asHtml(parsed.html || '');
  }).catch(asText);
}

/** The `paste` listener: the HTML flavour wins where there is one, converted to Markdown first. */
function onPaste(ctx: BoxContext, event: ClipboardEvent): boolean {
  event.preventDefault();

  const clipboard = event.clipboardData;
  const plain = clipboard ? clipboard.getData('text/plain') : '';
  const html = clipboard ? clipboard.getData('text/html') : '';

  // D14: the plain flavour, before any HTML is read (`insertPasted` puts it in verbatim).
  if (ctx.view.state.selection.$from.parent.type.spec.code) {
    insertPasted(ctx, plain);

    return true;
  }

  const rich = markdownFromHtml(html);
  // ⚠️ `rich` is ESCAPED Markdown (`C:\Users`, `1984\.`). When it says nothing the HTML's
  // own text does not, no formatting was lost and the text goes in as typed.
  const text = rich.replace(/\\([\s\S])/g, '$1');
  const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();
  const body = rich === '' ? null : new window.DOMParser().parseFromString(html, 'text/html').body;

  body?.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());

  if (body && !text.includes('\n') && squash(text) === squash(body.textContent ?? '') && soleUrl(text) === null) {
    insertText(ctx, text);

    return true;
  }

  insertPasted(ctx, rich !== '' ? rich : plain, rich !== '');

  return true;
}

/** The `drop` listener: files belong to the host's attachments drop zone, text is a paste. */
function onDrop(ctx: BoxContext, event: DragEvent): boolean {
  const data = event.dataTransfer;

  // Left alone, preventDefault included. ⚠️ AND A DRAG OF THIS BOX'S OWN SELECTION is PM's (a move).
  if (ctx.view.dragging || (data?.files?.length ?? 0) > 0) {
    return false;
  }

  event.preventDefault();

  try {
    const at = ctx.view.posAtCoords({ left: event.clientX, top: event.clientY });

    if (at !== null) {
      ctx.view.dispatch(ctx.view.state.tr.setSelection(TextSelection.near(ctx.view.state.doc.resolve(at.pos))));
    }
  } catch {
    // jsdom has no layout: the caret stays where it was.
  }

  insertPasted(ctx, data ? data.getData('text/plain') : '');

  return true;
}

export const plugins: PluginsOf = (ctx) => [
  new Plugin({
    props: {
      handleDOMEvents: {
        paste: (_view, event) => onPaste(ctx, event as ClipboardEvent),
        drop: (_view, event) => onDrop(ctx, event as DragEvent),
      },
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = () => [];
