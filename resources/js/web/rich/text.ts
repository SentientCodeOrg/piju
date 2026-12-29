/**
 * The pure half of the rich editor: turning what is in the box back into
 * Markdown, and recognising Markdown as it is typed.
 *
 * ⚠️ MARKDOWN IS STILL WHAT IS STORED. The box shows formatted prose, but
 * `tasks.description` and `task_comments.body` hold Markdown and TaskMarkdown
 * is still the one thing that renders it. So this file is a SERIALISER, not a
 * second renderer: the round trip is
 *
 *     stored Markdown → TaskMarkdown → HTML in the box
 *     HTML in the box → toMarkdown() → stored Markdown
 *
 * and the server's answer is what the drawer shows next. A disagreement
 * therefore appears on screen at the moment of saving rather than silently
 * changing what somebody wrote.
 *
 * ⚠️ IT ONLY EVER SEES NODES WE MADE. Paste is plain text (or goes through
 * TaskMarkdown), and the box is filled from TaskMarkdown's output, so the
 * subset below is the whole subset — there is no arbitrary HTML to serialise.
 *
 * Everything here is a pure function of its arguments so the awkward parts —
 * escaping, nested lists, where a typing rule fires — are testable without a
 * browser.
 *
 * ⚠️ PORTED FROM `resources/js/app/rich-text.js`, WHICH IS DELETED. A LIFT:
 * the eight names below are exactly what that file's foot published on
 * `window.TasksRichText`, in the same order, as named exports instead — the
 * one consumer, `web/rich/editor.ts`, takes them through a static `import`
 * now rather than through that global, which is what let the one seam in this
 * layer that threw on a missing global close for good.
 *
 * ⚠️ NO ONCE-PER-DOCUMENT GUARD, WHERE THE IIFE CARRIED ONE. `rich-text.js`
 * returned early when `window.TasksRichText` already existed, because a
 * classic script can be evaluated twice by two `<script>` tags on the same
 * page. A module cannot: it is evaluated once per specifier however many
 * places `import` it, the same guarantee `web/liveSave.ts` and
 * `web/rich/editor.ts` already rely on for the same reason.
 *
 * ⚠️ STILL DOM-READING, STILL FRAMEWORK-FREE. Nothing here imports React, and
 * nothing here binds to `document` — every function is handed the nodes it
 * reads, which is what keeps it testable without a browser and safe to import
 * from anywhere `web/rich/editor.ts` is.
 */

import { serverHref } from '@piju/core/prose/html';

/**
 * A node this module may be asked to read that does not certainly carry
 * `getAttribute` or `checked` — a Text node has neither, not even in a real
 * browser, and nor does the stand-in DOM the tests build. The same defence
 * `web/rich/editor.ts`'s own `MaybeClosest` uses for the same reason: the
 * detect is unwritable against the ambient `Node` type, which puts both only
 * on `Element`/`HTMLInputElement`.
 */
interface MaybeAttrs extends Node {
  getAttribute?(name: string): string | null;
  checked?: boolean;
}

/** What an inline typing rule builds. */
interface InlineRule {
  command: string;
  text: string;
  length: number;
}

/** What a block typing rule builds. */
interface BlockRule {
  command: string;
  value: string;
  length: number;
}

/** Nodes that are a block of their own. Anything else is inline. */
const BLOCKS: Record<string, number> = {
  P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
  UL: 1, OL: 1, BLOCKQUOTE: 1, PRE: 1, HR: 1, TABLE: 1
};

/**
 * Hrefs a link may keep.
 *
 * ⚠️ THE SAME RULE AS `allow_unsafe_links: false` ON THE WAY BACK. A link
 * typed as `javascript:` would be dropped by TaskMarkdown when it rendered,
 * so writing one into the stored Markdown only puts a dead string in the
 * database — but a serialiser that kept it would be the one place in the
 * product where that text survives a round trip, and the next reader of this
 * code would reasonably assume it was safe to render.
 *
 * @param href
 * @returns The href, or '' if it is not one we keep.
 */
/**
 * An address as the destination half of a Markdown link.
 *
 * ⚠️ A BARE `(` IN THE ADDRESS ENDS THE LINK EARLY, and what the reader
 * gets back is not a broken link — it is the tail of the address printed
 * as prose, one save after they pasted it. Wikipedia's
 * `..._(disambiguation)` is the everyday case, and pasting an address into
 * a description is now an ordinary thing to do (web/linkTitle.ts), which is
 * what made this reachable rather than theoretical.
 *
 * ⚠️ THE SAME RULE AS web/linkTitle.ts's markdownLink(). The two cannot share
 * code — this file imports nothing from the web tree (only `serverHref`,
 * from `@piju/core`), being the serialiser every box in the product runs on
 * every keystroke — so they have to be changed together.
 *
 * @param href
 */
function destination(href: string): string {
  // A `>` inside the address would close the wrapper early, and a `<`
  // ends the link on the server — neither has an escape every renderer
  // agrees on, so those two rare cases are encoded and the rest left alone.
  const encoded = href.replace(/</g, '%3C').replace(/>/g, '%3E');

  return /[()\s]/.test(encoded) ? '<' + encoded + '>' : encoded;
}

export function safeHref(href: string | null): string {
  // What the URL parser strips before it reads a scheme: tab and newline
  // anywhere, C0 controls and spaces at either end. Tested unstripped,
  // `java<TAB>script:` has no scheme here and is `javascript:` to the browser.
  const value = String(href == null ? '' : href)
    .replace(/[\t\n\r]/g, '')
    .replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
    .trim();

  if (value === '') {
    return '';
  }

  // Relative, anchor and query links have no scheme and are fine.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return /^(https?|mailto|tel):/i.test(value) ? value : '';
  }

  return value;
}

/**
 * What may sit between the brackets of a `[[Title]]`, and how much of it.
 *
 * ⚠️ THE SHAPE HAS TO BE THE SERVER'S, character for character.
 * `App\Services\Markdown\WikiLinkParser::getMatchDefinition()` matches
 * `\[\[([^\[\]\n]{1,160})\]\]` and nothing else. A title this file writes
 * brackets around but that parser refuses is stored as a link and rendered
 * as the literal characters — the editor looking like it did nothing — and
 * a title it accepts that this file would not have written is worse, which
 * is the hole below. The class and the bound are named ONCE here and both
 * patterns are built from them, because this is exactly the pair that
 * drifts: two languages, two files, and nothing that fails when they
 * disagree.
 *
 * ⚠️ `\r` IS EXCLUDED THOUGH THE PHP CLASS DOES NOT NAME IT. CommonMark
 * normalises every line ending to `\n` before an inline parser sees the
 * source, so a title carrying one could not match there either.
 *
 * ⚠️ 160 IS THE PARSER'S BOUND, NOT THE COLUMN'S — `notes.title` is 200.
 * PHP counts BYTES there (the pattern carries no `u` modifier) and
 * JavaScript counts UTF-16 units here, so a title of 160 emoji passes this
 * and is refused there. That direction is the harmless one: it stores
 * brackets that render as themselves, which the writer can see.
 */
const WIKI_INSIDE = '[^\\[\\]\\n\\r]';
const WIKI_MAX = 160;

/**
 * A `[[Title]]` written in the box, which must survive the escaping below.
 *
 * ⚠️ THE ONE BRACKET THIS SERIALISER LEAVES ALONE. `[` and `]` are escaped
 * as a rule — an ordinary `[note]` in prose is not a link and must not
 * become one — but a wiki link IS syntax, typed deliberately, and escaping
 * it stored `\[\[Rota\]\]`, which renders as the literal brackets. The
 * feature round-tripped through the editor as text and only worked for a
 * body written straight into the database. Measured in the browser.
 */
const WIKI = new RegExp('\\[\\[' + WIKI_INSIDE + '{1,' + WIKI_MAX + '}\\]\\]', 'g');

/**
 * The same shape, anchored, for a title that arrives on its own.
 */
const WIKI_WHOLE = new RegExp('^' + WIKI_INSIDE + '{1,' + WIKI_MAX + '}$');

/**
 * The title a `[[…]]` may be written around, or '' if there is none.
 *
 * ⚠️ THE BOUND IS CHECKED BEFORE THE TRIM, in that order, because the
 * parser's is: its regex runs over the raw span and `trim()` only follows.
 * A title that is nothing but whitespace is refused outright there —
 * `WikiLinkParser::parse()` returns false and leaves the brackets as text —
 * so writing one back would store a link that renders as itself.
 *
 * @param value
 * @returns The title to write, or '' to write none.
 */
export function wikiTitle(value: string | null): string {
  const title = String(value == null ? '' : value);

  if (!WIKI_WHOLE.test(title)) {
    return '';
  }

  return title.replace(/^\s+|\s+$/g, '');
}

/**
 * A user id a mention chip may be written back as.
 *
 * ⚠️ THE TOKEN IS `<@18>`, NOT A NAME. The mention contract's whole point
 * is that a name is not a stable way to call somebody: `users.id` is,
 * because it survives a rename and can still name somebody erased. The
 * pattern is the contract's own, `<@(\d{1,18})>` — digits only, and no
 * more of them than `bigint` can hold.
 *
 * @param value
 * @returns The id to write, or '' to write none.
 */
export function mentionId(value: string | null): string {
  const id = String(value == null ? '' : value);

  return /^\d{1,18}$/.test(id) ? id : '';
}

/** A bare web address, which the renderers link as typed. */
const BARE_URL = /\b(?:https?:\/\/|www\.)[^\s<>\u0000]+/g;

/**
 * Escape the runs of one character that could pair up (`~x~`, `==x==`).
 *
 * A run opens if a non-space follows it and closes if one precedes it, so
 * `x == y`, `~/Downloads` and `C++` pair with nothing and stay plain. The text's
 * two ends count as open when another node adjoins them.
 *
 * @param text
 * @param pattern Matches one run.
 * @param before A node precedes the text.
 * @param after A node follows it.
 */
function escapeRuns(text: string, pattern: RegExp, before: boolean, after: boolean): string {
  const runs = Array.from(text.matchAll(pattern)).map(function (found) {
    const at = found.index as number;
    const end = at + found[0].length;

    return {
      at,
      end,
      open: end < text.length ? !/\s/.test(text[end]) : after,
      close: at > 0 ? !/\s/.test(text[at - 1]) : before
    };
  });
  let out = '';
  let pos = 0;

  runs.forEach(function (run, k) {
    const hit = (run.close && (before || runs.slice(0, k).some(function (r) { return r.open; })))
      || (run.open && (after || runs.slice(k + 1).some(function (r) { return r.close; })));

    out += text.slice(pos, run.at) + (hit ? text.slice(run.at, run.end).replace(/./g, '\\$&') : text.slice(run.at, run.end));
    pos = run.end;
  });

  return out + text.slice(pos);
}

/**
 * Escape the characters that would otherwise be read as Markdown.
 *
 * Deliberately narrow. Escaping everything that COULD be syntax turns
 * ordinary prose into a thicket of backslashes; these are the ones that
 * actually change the meaning of a sentence somebody typed.
 *
 * ⚠️ WIKI LINKS ARE LIFTED OUT FIRST AND PUT BACK AFTER, rather than the
 * bracket rule being loosened. A rule that spared every `[` would let
 * `[note](not a link)` through as a link; a rule that spared only DOUBLED
 * brackets would still escape the single ones inside `[[a [b] c]]`, which
 * is not a wiki link and must stay escaped. Lifting the whole span out is
 * the only version that gets both right.
 *
 * @param text
 * @param before A node precedes the text, so a run at its start may pair with it.
 * @param after A node follows it.
 */
export function escapeText(text: string | null, before: boolean = false, after: boolean = false): string {
  const kept: string[] = [];

  return String(text == null ? '' : text)
    // ⚠️ THE PLACEHOLDER BELOW IS MADE OF \u0000, SO ONE ARRIVING
    // IN THE TEXT WOULD BE READ AS PART OF IT. `escapeText('a\u00000\u0000b')`
    // returned `aundefinedb` — the reader's own characters deleted —
    // and a \u0000-wrapped digit beside a real `[[X]]` printed that link
    // a SECOND time. The comment that stood here claimed the
    // serialiser's callers strip \u0000 "with every other control
    // character"; they do not — inline() strips \u200B and nothing else.
    // Whether one can reach a box at all is unproven: a browser's HTML
    // parser drops it, the column refuses it, and the plain-text paste
    // branch hands the clipboard to execCommand untouched. So this is
    // not the fix for a measured bug — it is the one line that makes
    // the placeholder's assumption TRUE rather than merely asserted,
    // which is cheaper than proving it either way.
    .replace(/\u0000/g, '')
    .replace(WIKI, function (found) {
      kept.push(found);

      // A placeholder made of ordinary letters could be written by
      // hand and would be replaced by somebody's prose. This one
      // cannot be, now that the line above owns the character.
      return '\u0000' + (kept.length - 1) + '\u0000';
    })
    // ⚠️ A BARE ADDRESS IS LIFTED OUT TOO: `a\_b\_c` inside one made the
    // web link only `https://x.com/a`. Written as typed unless the two renderers
    // would read it differently (a mark inside it, `_` in the host or at its end,
    // a pair of `=`/`+`, an entity): `https://` ones become `<…>`, which both
    // draw as one link of the whole address; a `www.` one is left to the escaping.
    .replace(BARE_URL, function (found) {
      const tail = (/[?!.,:;*_~'"]+$/.exec(found) || [''])[0];
      const url = found.slice(0, found.length - tail.length);
      const host = url.replace(/^(?:https?:\/\/|www\.)/i, '').split(/[/?#]/)[0];
      const odd = /[`*~[\]\\"|^{}]|={2}|\+{2}|&#?\w+;/.test(url) || host.indexOf('_') >= 0 || /[*_~]/.test(tail);

      if (odd && !/^https?:/i.test(url)) {
        return found;
      }

      kept.push(odd ? '<' + url + '>' : url);

      return '\u0000' + (kept.length - 1) + '\u0000' + tail;
    })
    .replace(/([\\`*_[\]])/g, '\\$1')
    // Only where they could pair: `x == y`, `~/Downloads` and `C++` stay plain.
    .replace(/^[\s\S]*$/, function (all) {
      return escapeRuns(escapeRuns(escapeRuns(all, /~+/g, before, after), /={2,}/g, before, after), /\+{2,}/g, before, after);
    })
    .replace(/^(\s*)(?=~~~)/gm, '$1\\')
    // `<name>` is a tag to the renderers, which drop it; at the start of a line
    // `<div` swallows the paragraph, and `&copy;` is an entity.
    .replace(/<(?=[A-Za-z/!?@])/g, function (found, at, all) {
      return after || all.indexOf('>', at) >= 0 || /(^|\n)[ \t]*$/.test(all.slice(0, at)) ? '\\<' : found;
    })
    .replace(/&(?=#?\w+;)/g, '\\&')
    // Only at the start of a line, where they open a block.
    .replace(/^(\s*)(#{1,6}(?=\s|$)|>)/gm, '$1\\$2')
    .replace(/^(\s*)([-+])(\s)/gm, '$1\\$2$3')
    .replace(/^(\s*)(\d+)([.)])(\s)/gm, '$1$2\\$3$4')
    // A whole line of them after a hard break is a setext underline.
    .replace(/^(\s*)([-=])(?=[-=]*[ \t]*$)/gm, '$1\\$2')
    .replace(/\u0000(\d+)\u0000/g, function (whole, index) {
      return kept[Number(index)];
    });
}

/**
 * @param node
 * @returns Lower-case tag name, or '' for anything but an element.
 */
function tag(node: MaybeAttrs | null): string {
  return node && node.nodeType === 1 ? String(node.nodeName).toLowerCase() : '';
}

/**
 * Whether a node is one of the blocks this serialiser knows.
 *
 * Exported because the editor has to ask the same question of a LIVE node —
 * `document.execCommand('formatBlock')` needs a block to change, and
 * silently does nothing when the caret is not in one. The two halves
 * disagreeing about what a block is would put that failure back.
 *
 * @param node
 */
export function isBlock(node: Node | null): boolean {
  return !!(node && node.nodeType === 1 && BLOCKS[String(node.nodeName).toUpperCase()]);
}

/**
 * @param node
 */
function children(node: MaybeAttrs | null): MaybeAttrs[] {
  // childNodes behaves like an array for length and indexing.
  return node && node.childNodes ? Array.prototype.slice.call(node.childNodes as unknown as MaybeAttrs[]) : [];
}

/**
 * The plain text under a node, without escaping.
 *
 * @param node
 */
function rawText(node: MaybeAttrs | null): string {
  if (!node) {
    return '';
  }

  if (node.nodeType === 3) {
    return String(node.nodeValue == null ? node.textContent || '' : node.nodeValue);
  }

  return children(node).map(rawText).join('');
}

/**
 * One text node's characters, cleaned but NOT escaped.
 *
 * ⚠️ Newlines inside an element are HTML whitespace, not line breaks —
 * TaskMarkdown pretty-prints its output, so a paragraph arrives with one
 * after the opening tag. Left in, every save would add a break that nobody
 * typed.
 *
 * @param node
 */
function textOf(node: MaybeAttrs): string {
  const value = String(node.nodeValue == null ? '' : node.nodeValue)
    // ⚠️ The zero-width space the editor parks the caret in after a
    // typing rule fires. It is a place to stand, not something anybody
    // typed, and storing it would put an invisible character in the
    // middle of somebody's sentence.
    .replace(/\u200B/g, '');

  // ⚠️ AFTER A `<br>` THE RENDERER'S NEWLINE IS THE BREAK'S OWN, already
  // written as `  \n`; as a space it saved `one  \n two`.
  return (tag(node.previousSibling) === 'br' ? value.replace(/^\s*\n\s*/, '') : value)
    .replace(/\s*\n\s*/g, ' ');
}

/** The Markdown marker each mark is written with. */
const MARK: Record<string, string> = { strong: '**', em: '_', del: '~~', mark: '==', ins: '++' };

/**
 * The marks an element carries, as MARK's keys ('code' only to join runs).
 *
 * ⚠️ A STYLE SPEAKS FOR `b`, `i`, `span` AND `font`: Google Docs wraps its whole
 * paste in `<b style="font-weight:normal">`, which is no bold at all, and says
 * bold and italic with `<span style="font-weight:700">`.
 *
 * @param node
 */
function marks(node: MaybeAttrs): string[] {
  const name = tag(node);
  const out: string[] = [];

  if (name === 'code') {
    return ['code'];
  }

  const style = /^(b|strong|i|em|span|font)$/.test(name) && node.getAttribute ? String(node.getAttribute('style') || '') : '';
  const weight = /font-weight:\s*([a-z0-9]+)/i.exec(style);
  const slant = /font-style:\s*([a-z]+)/i.exec(style);

  if (weight ? /^(bold|bolder|[6-9]00)$/i.test(weight[1]) : name === 'strong' || name === 'b') {
    out.push('strong');
  }

  if (slant ? /^(italic|oblique)$/i.test(slant[1]) : name === 'em' || name === 'i') {
    out.push('em');
  }

  if (name === 'del' || name === 's' || name === 'strike') {
    out.push('del');
  }

  if (name === 'mark') {
    out.push('mark');
  }

  // `u` is what execCommand('underline') makes; `ins` is what a paste of
  // rendered prose can carry.
  if (name === 'u' || name === 'ins') {
    out.push('ins');
  }

  return out;
}

/**
 * Siblings with the same marks as ONE element: `<b>a</b><b>b</b>` is
 * `**a****b**` otherwise, which the renderers read as literal asterisks.
 *
 * @param nodes
 */
function joined(nodes: MaybeAttrs[]): MaybeAttrs[] {
  const out: MaybeAttrs[] = [];

  nodes.forEach(function (node) {
    const prev = out[out.length - 1];
    const key = node && node.nodeType === 1 ? marks(node).join() : '';

    if (key !== '' && prev && prev.nodeType === 1 && marks(prev).join() === key) {
      out[out.length - 1] = {
        nodeType: 1,
        nodeName: prev.nodeName,
        childNodes: children(prev).concat(children(node)),
        getAttribute: function (name: string) { return prev.getAttribute ? prev.getAttribute(name) : null; }
      } as unknown as MaybeAttrs;

      return;
    }

    out.push(node);
  });

  return out;
}

/**
 * Put a mark round some text, leaving edge whitespace outside it: a marker
 * touching a space is not a marker (`**word **next`).
 *
 * @param inner
 * @param mark
 */
function wrap(inner: string, mark: string): string {
  const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner) as RegExpExecArray;

  return body === '' ? inner : lead + mark + body + mark + trail;
}

/**
 * Serialise a run of sibling nodes as the inline content of one block.
 *
 * ⚠️ ADJACENT TEXT NODES ARE ESCAPED AS ONE STRING, and that is the whole
 * reason this function exists rather than a `.map(inline)`. escapeText()'s
 * wiki carve-out can only see what it is handed, so a `[[Rota]]` split
 * across two text nodes — which a browser does for reasons nobody typed:
 * typing through the caret, an undo, a spellcheck replacement — escaped to
 * `\[\[Rota\]\]`. That is not merely ugly, it is UNSTABLE: the literal
 * brackets come back from the renderer in ONE text node, so the very next
 * save un-escapes them and the link returns. Two saves, two documents.
 *
 * ⚠️ AND THE LINE RULES ANCHOR ON A LINE, NOT ON A NODE. `^` in
 * escapeText() means the start of the string it was given, so a text node
 * beginning mid-sentence put a backslash in front of a hyphen that was
 * never a bullet. Merging fixes that by construction.
 *
 * ⚠️ A NODE THAT IS NOT TEXT ENDS THE RUN and is never merged INTO it. The
 * brackets around `[[Ro<strong>ta</strong>]]` stay escaped on purpose: the
 * parser looks a title up character for character, asterisks included, so
 * there is no way to write that pair which means a link to "Rota". The
 * escaped form is what the reader sees in the box, and it re-renders as the
 * same three nodes, so it is stable too.
 *
 * @param nodes
 * @param serialise What a node that is not text becomes. Defaults to
 *        inline(); a list item hands in one that knows a block from an
 *        inline.
 */
function inlineRun(nodes: MaybeAttrs[], serialise?: (node: MaybeAttrs) => string): string {
  const out: string[] = [];
  let text = '';
  const write = serialise || inline;

  function flush(after: boolean): void {
    if (text !== '') {
      out.push(escapeText(text, out.length > 0, after));
      text = '';
    }
  }

  joined(nodes).forEach(function (node) {
    if (node && node.nodeType === 3) {
      text += textOf(node);

      return;
    }

    flush(true);
    out.push(write(node));
  });

  flush(false);

  // ⚠️ `_` DOES NOT OPEN OR CLOSE INSIDE A WORD (`x_y_z` is plain text), so an
  // italic touching a letter or digit is written with `*`, which does. So is
  // `**_a_**b`, whose `**` is next to punctuation: `***a***b` is the same marks.
  // A space inside the piece's own edge is the neighbour, not the next piece.
  out.forEach(function (piece, i) {
    const found = /^(\s*)((?:\*\*|~~|==|\+\+)*)_((?:[^_\\]|\\[\s\S])*)_((?:\*\*|~~|==|\+\+)*)(\s*)$/.exec(piece);

    if (found && /[\p{L}\p{N}]/u.test((found[1] === '' ? out.slice(0, i).join('').slice(-1) : '') + (found[5] === '' ? out.slice(i + 1).join('').charAt(0) : ''))) {
      out[i] = found[1] + found[2] + '*' + found[3] + '*' + found[4] + found[5];
    }
  });

  return out.join('');
}

/**
 * A link's or image's title as Markdown writes it, with its leading space.
 *
 * @param node
 */
function titleOf(node: MaybeAttrs): string {
  // The desktop's attachment stand-in draws the alt as a hover title; that one was never stored.
  if (node.getAttribute && node.getAttribute('data-title-stand-in') !== null) return '';

  const title = String(node.getAttribute ? node.getAttribute('title') || '' : '').replace(/\s+/g, ' ').replace(/[\\"]/g, '\\$&');

  return title === '' ? '' : ' "' + title + '"';
}

/**
 * Serialise inline content: the text and emphasis inside one block.
 *
 * @param node
 */
function inline(node: MaybeAttrs | null): string {
  if (!node) {
    return '';
  }

  if (node.nodeType === 3) {
    return escapeText(textOf(node));
  }

  if (node.nodeType !== 1) {
    return '';
  }

  const name = tag(node);

  // ⚠️ A WIKI LINK SERIALISES BACK TO ITS BRACKETS, AND IT HAS TO BE
  // CHECKED BEFORE THE TAG IS. The editor's contenteditable is seeded
  // with the SERVER'S rendered HTML — the same string the read view
  // shows — so everything the renderer emits has to survive the journey
  // back. Without this branch `[[Rota]]` came back as an `<a>` and was
  // stored as `[Rota](/notes/1/open)`, and an UNRESOLVED one came back
  // as a `<span>` and was stored as bare text: opening a note and saving
  // it silently rewrote every wiki link in it, and deleted the ones that
  // named a note nobody had written yet. Measured in the browser, on the
  // day the syntax shipped.
  //
  // ⚠️ THE TITLE COMES OFF THE ATTRIBUTE, not off the text. They are the
  // same today; they would not be if the renderer ever showed a note's
  // CURRENT title for a link that named an older one.
  //
  // ⚠️ AND THE ATTRIBUTE IS NOT NECESSARILY OURS, which is why it goes
  // through wikiTitle() rather than straight into the brackets. It
  // reaches this serialiser from two places: the markup the renderer put
  // in the box, and a PASTE — rich-editor's markdownFromHtml() parses the
  // clipboard's `text/html` and hands the parsed body here, stripping
  // only the tags that carry code. So a hostile page can put any string
  // it likes on this attribute, and spliced in unchecked it was arbitrary
  // Markdown: the fragment
  //
  //     <span data-wiki-title="X]] [click here](https://evil.example) [[Y">…
  //
  // stored a live link to a site nobody typed, and a title carrying a
  // newline opened a heading of its own. One paste, no script, no upload.
  // Measured against the real function.
  //
  // ⚠️ A REFUSED TITLE COSTS THE NODE NOTHING ELSE. The attribute is
  // ignored and the element is serialised as whatever it is — a span for
  // its words, an anchor for its link — because dropping it would delete
  // prose somebody pasted on purpose.
  const titled = node.getAttribute ? wikiTitle(node.getAttribute('data-wiki-title')) : '';

  if (titled !== '') {
    return '[[' + titled + ']]';
  }

  const inner = inlineRun(children(node));

  if (name === 'br') {
    // Two spaces is Markdown's hard break. Without them the next line
    // joins this one on the way back through the renderer.
    return '  \n';
  }

  const wrapped = marks(node).filter(function (mark) { return mark !== 'code'; });

  if (wrapped.length) {
    return wrapped.reduce(function (text, mark) { return wrap(text, MARK[mark]); }, inner);
  }

  if (name === 'code') {
    // Raw, not escaped: inside backticks Markdown means nothing, and
    // escaping would store the backslashes as part of the code.
    const code = rawText(node).replace(/\u200B/g, '');

    // An empty one is the box the reader opened and did not type in.
    // Serialised, it would be a pair of backticks in the prose.
    if (code === '') {
      return '';
    }

    // ⚠️ A BACKTICK INSIDE NEEDS A LONGER FENCE, and an edge backtick or
    // space a pad — CommonMark strips one space from each end. `a ` b` was
    // saved in single backticks and came back as code `a ` and a stray ` b`.
    const fence = '`'.repeat(Math.max(0, ...(code.match(/`+/g) || []).map(function (run) { return run.length; })) + 1);
    const pad = /^`|`$/.test(code) || (/^ [\s\S]* $/.test(code) && code.trim() !== '') ? ' ' : '';

    return fence + pad + code + pad + fence;
  }

  // ⚠️ A MENTION IS TEXT, not markup. `<@18>` is what
  // `App\Services\TaskMentions` matches and what the notifier reads —
  // `18` is `users.id`, never a name, so an erased person's name cannot
  // survive in prose that named them. The chip in the box is only how
  // it is drawn while it is being written.
  //
  // ⚠️ AND THE ID IS CHECKED FOR THE SAME REASON `data-wiki-title` IS,
  // above: this attribute reaches the serialiser from a PASTE as
  // readily as from our own chip, and it was spliced in unchecked.
  // `<span data-mention-id="[click here](https://evil.example)">Bea</span>`
  // stored `<@[click here](https://evil.example)>` — a live link nobody
  // typed, once the renderer read the brackets as its own — and a
  // newline in the same attribute opened a block. Measured against
  // markdownFromHtml() with a real parser.
  //
  // ⚠️ THE CHIP'S WORDS ARE KEPT WHEN THE ID IS REFUSED, the same trade
  // the wiki branch makes: a chip carries the person's full NAME on
  // screen, so falling through stores what the reader can see rather
  // than deleting a sentence over an attribute they never wrote.
  const id = node.getAttribute ? mentionId(node.getAttribute('data-mention-id')) : '';

  if (id !== '') {
    return '<@' + id + '>';
  }

  // ⚠️ THE SERVER'S HREF RULE, NOT `safeHref`, ON THE WAY BACK: the box was
  // filled under `hrefs: 'server'`, so an `ftp:` link or a `data:image/png`
  // picture the server keeps is in it, and `safeHref` here deleted it on the
  // first save of a body nobody touched there. A link TYPED into the box
  // still passes `safeHref` first (`editor.ts`'s popover).
  if (name === 'a') {
    const href = serverHref(node.getAttribute ? (node.getAttribute('href') ?? '') : '');

    // A link we will not keep still keeps its words. Dropping the text
    // as well would delete a sentence over a bad address.
    return href === '' ? inner : '[' + inner + '](' + destination(href) + titleOf(node) + ')';
  }

  if (name === 'img') {
    const src = serverHref(node.getAttribute ? (node.getAttribute('src') ?? '') : '');
    // ⚠️ `data-alt` BEFORE `alt`: `alt` spells a mention as the person's NAME,
    // and `![<@18>](…)` was saved as `![@Nika Anglani](…)` — the id gone, a name
    // stored where erasure cannot find it. `data-alt` is the alt with `\` and `<`
    // escaped and each mention as `<@18>` (`MentionExtension::altSource()`). A
    // paste's is read the same way: anything but a well-formed token is words.
    const source = node.getAttribute ? node.getAttribute('data-alt') : null;
    const words = source === null
      ? (node.getAttribute ? (node.getAttribute('alt') || '') : '').replace(/\u0000/g, '')
      : Array.from(source.matchAll(/\\([\s\S])|<@(\d{1,18})>|([\s\S])/g), function (found) {
        return found[2] !== undefined ? '\u0000' + found[2] + '\u0000' : (found[1] ?? found[3]).replace(/\u0000/, '');
      }).join('');
    const alt = words.replace(/\s+/g, ' ').replace(/[\\`*_~[\]<&]/g, '\\$&').replace(/\u0000(\d+)\u0000/g, '<@$1>');

    return src === '' ? alt : '![' + alt + '](' + destination(src) + titleOf(node) + ')';
  }

  return inner;
}

/**
 * Whether a checkbox is ticked.
 *
 * ⚠️ THE PROPERTY FIRST, THE ATTRIBUTE ONLY AS A FALLBACK. Ticking a box
 * in the editor flips `checked` and leaves the ATTRIBUTE at whatever the
 * renderer wrote, so reading the attribute alone stores the state the box
 * ARRIVED with rather than the one on screen. The fallback is for a node
 * that has no property to read — the stand-in DOM the tests build.
 *
 * @param node
 */
function ticked(node: MaybeAttrs): boolean {
  if (typeof node.checked === 'boolean') {
    return node.checked;
  }

  return node.getAttribute ? node.getAttribute('checked') !== null : false;
}

/**
 * The task-list marker a list item carries, if it holds a checkbox.
 *
 * ⚠️ GFM's OWN SYNTAX, and the renderer reads it back: `- [ ] ` and
 * `- [x] ` are what `TaskMarkdown` turns into the `input` this recognises.
 * A serialiser that dropped the box would delete the checklist on the next
 * save, the same way dropping `==mark==` would.
 *
 * @param item li
 * @returns '', '[ ] ' or '[x] '
 */
function checkbox(item: MaybeAttrs): string {
  // A loose item (a blank line between items) holds its box inside its `p`.
  const first = children(item).filter(function (child) { return child.nodeType === 1; })[0];
  const found = children(item).concat(tag(first) === 'p' ? children(first) : []).filter(function (child) {
    return tag(child) === 'input'
      && String(child.getAttribute ? child.getAttribute('type') || '' : '').toLowerCase() === 'checkbox';
  })[0];

  if (!found) {
    return '';
  }

  return ticked(found) ? '[x] ' : '[ ] ';
}

/**
 * Serialise a list, and the lists inside it.
 *
 * @param node ul or ol
 * @param depth How far in, for the indent.
 */
function list(node: MaybeAttrs, depth: number, indent: string = new Array(depth + 1).join('  '), alt: boolean = false): string {
  const ordered = tag(node) === 'ol';
  // ⚠️ `3.` STAYS `3.`: an `ol` starting elsewhere was saved from `1.`.
  // Past nine digits it is no marker at all, so a paste's is dropped.
  const start = parseInt(String((node.getAttribute && node.getAttribute('start')) || '1'), 10);
  let index = Number.isFinite(start) && start >= 0 && start <= 999999999 ? start - 1 : 0;

  let looseList = false;

  return children(node)
    .filter(function (child) { return tag(child) === 'li'; })
    .map(function (item) {
      index += 1;

      // ⚠️ THE OTHER MARKER STARTS A NEW LIST: two lists in a row are one list
      // to CommonMark otherwise.
      const marker = ordered ? index + (alt ? ') ' : '. ') : (alt ? '* ' : '- ');
      // ⚠️ WHAT NESTS UNDER AN ITEM STARTS AT ITS CONTENT COLUMN, which is
      // the marker's width: `1. one\n  1. inner` is ONE flat list to
      // CommonMark, and every nested numbered list was flattened on save.
      const inner = indent + new Array(marker.length + 1).join(' ');
      const box = checkbox(item);
      // ⚠️ DOM ORDER: nested lists and text are kept in the order the item
      // holds them. Nested lists were all moved after the text.
      const segs: { t: string; nest: boolean; quote: boolean; gap?: boolean }[] = [];
      let lastNested = '';
      let nestedAlt = false;
      let run: MaybeAttrs[] = [];
      // A `p` in an item is the server's loose shape: its blocks are paragraphs apart.
      let loose = false;

      // The inline NODES are collected and serialised in one pass, so a
      // wiki link split across two of them survives — see inlineRun(),
      // which is where that rule lives.
      function flush(): void {
        segs.push({ t: inlineRun(run), nest: false, quote: false });
        run = [];
      }

      children(item).forEach(function (child) {
        if (tag(child) === 'ul' || tag(child) === 'ol') {
          const next = lastNested === tag(child) && !nestedAlt;

          flush();

          // ⚠️ ONLY A LIST STARTING AT 1 MAY INTERRUPT A PARAGRAPH: `- x\n  3. y`
          // is one item reading "x 3. y". A blank line keeps the list, and
          // makes the item loose, which is what the renderer will read.
          const gap = tag(child) === 'ol' && parseInt(String((child.getAttribute && child.getAttribute('start')) || '1'), 10) !== 1;

          segs.push({ t: list(child, depth + 1, inner, next), nest: true, quote: false, gap: gap });
          nestedAlt = next;
          lastNested = tag(child);

          return;
        }

        if (blockish(child)) {
          flush();
          loose = loose || tag(child) === 'p';

          const text = block(child, depth);

          // Only a block that wrote something comes between two lists.
          lastNested = text.trim() === '' ? lastNested : '';
          segs.push({ t: text, nest: false, quote: tag(child) === 'blockquote' });

          return;
        }

        run.push(child);
      });

      flush();

      // ⚠️ THE RENDERER PUTS A SPACE AFTER THE BOX, and the marker
      // above carries one of its own. Kept, the gap between `[x]` and
      // the words would grow by a character on every save — and a loose
      // item's `<li>\n<p>` gave `-  one` the same way, box or not.
      // Every later line sits at the content column, or it leaves the item.
      const kept = segs.filter(function (seg) { return seg.t.trim() !== ''; });

      // ⚠️ AN EMPTY ITEM IS DROPPED when it has a box (an empty `- [ ] ` is
      // not a task) or sits nested: `- a\n  -` is a setext underline, which
      // made `a` a heading. Nbsp counts as empty: trim() strips it.
      if (kept.length === 0 && (box || depth > 0)) {
        index -= 1;

        return '';
      }

      let text = '';

      loose = loose || kept.some(function (seg, at) { return at > 0 && seg.gap === true; });

      kept.forEach(function (seg, at) {
        const t = seg.nest ? seg.t : seg.t.trim().replace(/\n(?=[^\n])/g, '\n' + inner);
        const prev = kept[at - 1];

        if (at === 0) {
          text = seg.nest ? '\n' + t : t;
        } else if (seg.nest) {
          text += (seg.gap ? '\n\n' : '\n') + t;
        } else {
          // ⚠️ A BLANK LINE AFTER A NESTED LIST OR A QUOTE: the next line
          // would otherwise be a lazy continuation of its last paragraph.
          text += (loose || prev.nest || prev.quote ? '\n\n' : '\n') + inner + t;
        }
      });

      looseList = looseList || loose;

      return indent + marker + box + text;
    })
    .filter(function (item) { return item !== ''; })
    // A paragraph in any item is the server's loose list: keep it loose.
    .join(looseList ? '\n\n' : '\n');
}

/**
 * Serialise one block-level node.
 *
 * @param node
 * @param depth
 */
function block(node: MaybeAttrs, depth: number, alt: boolean = false): string {
  const name = tag(node);

  if (name === 'hr') {
    return '---';
  }

  if (name === 'ul' || name === 'ol') {
    return list(node, depth || 0, undefined, alt);
  }

  if (name === 'pre') {
    // ⚠️ THE LANGUAGE RIDES ON THE `code` CHILD'S CLASS, as TaskMarkdown
    // writes it, and was dropped on every save. No whitespace or backtick
    // may reach the fence line, whatever a paste put on the class.
    const code = children(node).filter(function (child) { return tag(child) === 'code'; })[0];
    const lang = /(?:^|\s)language-([^\s`]+)/.exec(String((code && code.getAttribute && code.getAttribute('class')) || ''));

    // The one place newlines are the content rather than whitespace.
    const body = rawText(node).replace(/\n$/, '');
    // ⚠️ LONGER THAN ANY BACKTICK RUN THAT OPENS A LINE INSIDE, or that
    // line closes the block early and the rest spills out as prose.
    const fence = new Array(Math.max(3, ...(body.match(/^ {0,3}`+/gm) || []).map(function (run) {
      return run.trim().length + 1;
    })) + 1).join('`');

    return fence + (lang ? lang[1] : '') + '\n' + (body === '' ? '' : body + '\n') + fence;
  }

  if (name === 'blockquote') {
    return blocks(node)
      .split('\n')
      .map(function (line) { return line === '' ? '>' : '> ' + line; })
      .join('\n');
  }

  if (/^h[1-6]$/.test(name)) {
    // One line, and a trailing `#` is escaped or it reads as a closing sequence.
    return new Array(Number(name.slice(1)) + 1).join('#') + ' '
      + inline(node).replace(/ *\n */g, ' ').trim().replace(/(\s)#(#*)$/, '$1\\#$2');
  }

  if (name === 'table') {
    return table(node);
  }

  // ⚠️ A CONTAINER WE HAVE NO BRANCH FOR IS STILL A CONTAINER. `div` and
  // `p` fall through to here, and reading them as inline throws away any
  // block INSIDE them — a `<div><ul>…</ul></div>` came back as the items'
  // words run together, with the list gone from what was saved. Chrome
  // builds exactly that shape: `insertUnorderedList` fired while the
  // caret sits in an EMPTY block nests the new list inside it rather than
  // replacing it, which is the state `- ` leaves behind after the typing
  // rule takes its marker back out.
  if (hasBlockChild(node)) {
    return blocks(node);
  }

  return inline(node).replace(/[ \t]+$/, '');
}

/**
 * A block, or an inline wrapper (Google Docs' `<b>`) with a block inside it,
 * which is read as blocks or its paragraphs run together.
 *
 * @param node
 */
function blockish(node: MaybeAttrs): boolean {
  return node.nodeType === 1 && (!!BLOCKS[String(node.nodeName).toUpperCase()] || (tag(node) !== 'a' && hasBlockChild(node)));
}

/**
 * Whether a node holds a block, and so must be serialised as blocks.
 *
 * @param node
 */
function hasBlockChild(node: MaybeAttrs): boolean {
  return children(node).some(function (child) {
    return child.nodeType === 1 && BLOCKS[String(child.nodeName).toUpperCase()];
  });
}

/**
 * Serialise a table, header row and all.
 *
 * Not something the toolbar can make — it is here because a description
 * that already HAS one must survive being edited. A construct this file
 * could not serialise would be deleted by the next save.
 *
 * @param node
 */
function table(node: MaybeAttrs): string {
  const rows: string[][] = [];
  // The header row's `align` attributes, written back as `:--`, `--:`, `:-:` — ` --- ` lost them on save.
  let align: string[] = [];

  (function walk(current: MaybeAttrs): void {
    children(current).forEach(function (child) {
      if (tag(child) === 'tr') {
        const cells = children(child).filter(function (cell) { return tag(cell) === 'th' || tag(cell) === 'td'; });

        if (!rows.length) {
          align = cells.map(function (cell: MaybeAttrs) { return String((cell.getAttribute && cell.getAttribute('align')) || '').toLowerCase(); });
        }

        rows.push(cells
          // A `<br>` would split the row; both renderers drop one inside a cell.
          .map(function (cell) { return inline(cell).replace(/ *\n */g, ' ').trim().replace(/\|/g, '\\|'); }));

        return;
      }

      walk(child);
    });
  }(node));

  if (!rows.length) {
    return '';
  }

  const head = '| ' + rows[0].join(' | ') + ' |';
  const rule = '|' + rows[0].map(function (_cell, at) {
    return ({ left: ' :-- ', right: ' --: ', center: ' :-: ' } as Record<string, string>)[align[at]] || ' --- ';
  }).join('|') + '|';
  const body = rows.slice(1).map(function (cells) { return '| ' + cells.join(' | ') + ' |'; });

  return [head, rule].concat(body).join('\n');
}

/**
 * Serialise the blocks under a node, separated by blank lines.
 *
 * @param node
 */
function blocks(node: MaybeAttrs): string {
  const out: string[] = [];
  let loose: MaybeAttrs[] = [];
  let lastList = '';
  let alt = false;

  function flush(): void {
    // ⚠️ NODES, NOT STRINGS, and serialised together — see inlineRun().
    const text = inlineRun(loose).replace(/^\s+|\s+$/g, '');

    if (text !== '') {
      out.push(text);
      lastList = '';
    }

    loose = [];
  }

  children(node).forEach(function (child) {
    if (blockish(child)) {
      flush();

      const name = tag(child);
      const isList = name === 'ul' || name === 'ol';

      const next = isList && lastList === name && !alt;
      const text = block(child, 0, next);

      // Only a block that wrote something comes between two lists.
      if (text.replace(/\s/g, '') !== '') {
        out.push(text);
        alt = next;
        lastList = isList ? name : '';
      }

      return;
    }

    // Text and emphasis sitting directly under the root: one paragraph,
    // which is what a box somebody has only typed one line into holds.
    loose.push(child);
  });

  flush();

  return out.join('\n\n');
}

/**
 * What is in the box, as Markdown.
 *
 * @param root The contenteditable element.
 */
export function toMarkdown(root: Node): string {
  return squeeze(blocks(root)).replace(/^\s+|\s+$/g, '');
}

/**
 * Two or more blank lines become one — outside a fenced code block, whose
 * blank lines are the code.
 *
 * @param markdown
 */
function squeeze(markdown: string): string {
  let fence = 0;
  let blank = false;

  return markdown.split('\n').filter(function (line) {
    const ticks = /^(?:[ >]|[-*+] |\d+[.)] )*(`{3,})/.exec(line);

    if (fence) {
      fence = ticks && ticks[1].length >= fence && /^[ >]*`+\s*$/.test(line) ? 0 : fence;

      return true;
    }

    fence = ticks ? ticks[1].length : 0;

    const skip = line === '' && blank;

    blank = line === '';

    return !skip;
  }).join('\n');
}

// ------------------------------------------------------------ typing

/**
 * Inline rules: what turns into formatting the moment it is closed.
 *
 * Ordered, and the longest opener first — `**bold**` must not be read as an
 * italic containing a stray asterisk.
 */
const INLINE_RULES: Array<{ pattern: RegExp; command: string; lead: boolean }> = [
  { pattern: /\*\*([^*\n]+)\*\*$/, command: 'bold', lead: false },
  { pattern: /(?:^|[\s(])\*([^*\n]+)\*$/, command: 'italic', lead: true },
  { pattern: /(?:^|[\s(])_([^_\n]+)_$/, command: 'italic', lead: true },
  { pattern: /~~([^~\n]+)~~$/, command: 'strikeThrough', lead: false },
  // ⚠️ `==` AND `++` NEED AN OPENER AT A WORD EDGE and an inner that does not
  // start or end in a space, or `i++ then j++` underlines " then j".
  { pattern: /(?:^|[\s(])==([^=\s]|[^=\s][^=\n]*[^=\s])==$/, command: 'highlight', lead: true },
  // ⚠️ NOT AT THE START OF A LINE. `++x++` typed there is prose, but a
  // lone leading `+ ` is a bullet — the block rules run first and take
  // that case, so this pattern only ever sees a closed pair.
  { pattern: /(?:^|[\s(])\+\+([^+\s]|[^+\s][^+\n]*[^+\s])\+\+$/, command: 'underline', lead: true },
  { pattern: /`([^`\n]+)`$/, command: 'code', lead: false }
];

/**
 * Whether what was just typed closes an inline rule.
 *
 * ⚠️ `length` is how many characters to take back out, and the italic rules
 * match one character MORE than they consume: `a *word*` needs the space
 * before the opener to prove it is an opener rather than a multiplication
 * sign, and eating that space would join the word to the one before it.
 *
 * @param before Everything before the caret, in its own text node.
 */
export function inlineRule(before: string | null): InlineRule | null {
  const text = String(before == null ? '' : before);

  for (let i = 0; i < INLINE_RULES.length; i += 1) {
    const rule = INLINE_RULES[i];
    const found = text.match(rule.pattern);

    if (found) {
      const lead = rule.lead && /^[\s(]/.test(found[0]) ? 1 : 0;

      return {
        command: rule.command,
        text: found[1],
        length: found[0].length - lead
      };
    }
  }

  return null;
}

/**
 * Block rules: what a line turns into when its marker is completed.
 *
 * @param line Everything on the line before the caret.
 */
export function blockRule(line: string | null): BlockRule | null {
  const text = String(line == null ? '' : line);
  const heading = text.match(/^(#{1,6})\s$/);

  if (heading) {
    return {
      command: 'formatBlock',
      // ⚠️ UNCAPPED, and it used to be capped at h3 — on the grounds
      // that an h1 in a panel would out-shout the task's title. That
      // was a SIZE argument answered in the stylesheet: `.tasks-markdown`
      // now scales all six under the title's 1.12rem. The cap itself
      // was the bug, because it applied on the way IN only: typing
      // `#### ` made an h3, which toMarkdown then wrote back as
      // `###` — the level somebody typed was gone from the stored
      // document, while the same `####` pasted or loaded from the
      // server stayed an h4. Nothing else in the round trip clamps.
      value: '<h' + heading[1].length + '>',
      length: text.length
    };
  }

  if (/^[-*+]\s$/.test(text)) {
    return { command: 'insertUnorderedList', value: '', length: text.length };
  }

  // ⚠️ `- [ ] ` NEVER REACHES HERE WHOLE, and does not need to: the
  // bullet rule above fires the moment its own space is typed, so by the
  // time the box is written the line is ALREADY an item and this adds the
  // check to it. Typed on a line that is not a list yet, the rule makes
  // one — which is what `[] ` on its own means.
  const box = text.match(/^\[([ xX]?)\]\s$/);

  if (box) {
    return {
      command: 'insertCheck',
      value: box[1].toLowerCase() === 'x' ? 'x' : '',
      length: text.length
    };
  }

  if (/^\d+[.)]\s$/.test(text)) {
    return { command: 'insertOrderedList', value: '', length: text.length };
  }

  if (/^>\s$/.test(text)) {
    return { command: 'formatBlock', value: '<blockquote>', length: text.length };
  }

  return null;
}

// --------------------------------------------- moved from `./editor` (plan §4.3)
//
// Pure: the people, task and wiki pickers' recognisers, a chip's words and the
// HTML-paste reader. Both editors read them from here; `./editor` re-exports them.

/** One person the `@` picker can offer, as the board's endpoint spells one. */
export interface Person {
  id: number | string;
  name: string;
  username?: string | null;
  avatar?: string | null;
}

/**
 * Whether the caret is in a mention being typed, and what has been typed.
 *
 * ⚠️ `@` only counts at a word boundary. "e@mail.test" is an address, not
 * somebody being called — the server's own pattern makes the same
 * distinction with the same lookbehind.
 *
 * @param before Everything before the caret in its text node.
 * @returns The handle so far, or null.
 */
export function mentionQuery(before: string): string | null {
  const found = String(before == null ? '' : before).match(/(?:^|[\s(])@([A-Za-z0-9_.\-]{0,50})$/);

  return found ? found[1] : null;
}

/**
 * Whether the caret is in a task link being typed, and what has been typed.
 *
 * ⚠️ `/` ONLY COUNTS AT A WORD BOUNDARY, exactly as `@` does. "and/or" is a
 * word, "https://x" is an address, and neither is somebody reaching for a
 * task — the lookbehind is what tells them apart.
 *
 * ⚠️ AND THE QUERY MAY HOLD SPACES, unlike a handle. A handle is one token
 * by construction; a task is called "Book the venue", and a picker that
 * stopped at the first space could only ever find tasks whose first word
 * was unique. It stops at 60 characters, which is longer than anybody types
 * before giving up.
 *
 * ⚠️ A SECOND SLASH ENDS IT ENTIRELY rather than starting a new query.
 * "docs/rota" and "9/10 done" are a path and a fraction; treating the
 * second slash as a fresh trigger would put a picker over the sentence
 * every time somebody typed either.
 *
 * @param before Everything before the caret in its text node.
 * @returns What has been typed after the slash, or null.
 */
export function taskQuery(before: string): string | null {
  const found = String(before == null ? '' : before).match(/(?:^|[\s(])\/([^/\n]{0,60})$/);

  return found ? found[1] : null;
}

/**
 * Whether the caret is in a `[[Title]]` being typed, and what has been typed.
 *
 * ⚠️ NO WORD BOUNDARY, unlike `@` and `/`. Those two are ordinary
 * punctuation that happens to be a trigger — "and/or", "e@mail" — so they
 * only count where a word starts. A DOUBLED square bracket is not
 * something anybody types by accident in prose, and requiring a boundary
 * would refuse the commonest place a wiki link goes: `see(([[Rota]]` after
 * an opening bracket of its own.
 *
 * ⚠️ THE TRIGGER IS TWO CHARACTERS, which every caller has to remember
 * when it computes how much text to replace — `query.length + 2`, where
 * the slash's is `+ 1`.
 *
 * @param before Everything before the caret in its text node.
 * @returns The title so far, or null.
 */
export function wikiQuery(before: string): string | null {
  const found = String(before == null ? '' : before).match(/\[\[([^\[\]\n]{0,60})$/);

  return found ? found[1] : null;
}

/**
 * The words an option — and the chip it inserts — show for a person.
 *
 * ⚠️ NO TRAILING `@` FOR SOMEBODY WITH NO HANDLE. `knowPeople()` keeps a
 * member with no `username` now (see its own note), and
 * `person.name + ' @'` would print "Nika Anglani @" — a mention that
 * reads as broken rather than a name shown in full.
 *
 * @param person
 */
export function mentionLabel(person: Person): string {
  const username = String((person && person.username) || '');

  return username === '' ? person.name : person.name + ' @' + username;
}

/**
 * The Markdown a pasted fragment of HTML means.
 *
 * ⚠️ IT GOES THROUGH THIS PRODUCT'S OWN SERIALISER, and that is the whole
 * design rather than a shortcut. `TasksRichText.toMarkdown()` already
 * turns a DOM subtree into the Markdown a note stores — it is what runs on
 * every save — and it understands exactly the tags this editor can hold.
 * Anything else contributes its TEXT and nothing more. So a paste from a
 * web page cannot introduce a construct the editor could not have produced
 * itself, and there is no second sanitiser here to fall out of step with
 * the first.
 *
 * ⚠️ `DOMParser` DOES NOT RUN ANYTHING. Parsing with `text/html` builds an
 * inert document: no script executes, no image is fetched, no stylesheet
 * is loaded. The tags that carry code are dropped anyway, below, because
 * their TEXT would otherwise arrive as prose — a pasted `<script>` would
 * have put its source into somebody's note as words.
 *
 * ⚠️ WHICH MAKES EVERY ATTRIBUTE THE SERIALISER READS AN INPUT FROM A
 * STRANGER'S PAGE, and that is the half this docblock used to miss. The
 * paragraph above is only true while the serialiser refuses what it cannot
 * have produced: `data-wiki-title` was spliced into the saved Markdown
 * unchecked, so a hostile page's
 * `<span data-wiki-title="X]] [click here](https://evil.example) [[Y">`
 * stored a live link nobody typed, and a newline in the same attribute
 * opened a heading. `TasksRichText.wikiTitle()` is what closed it; anything
 * new that reads an attribute here owes the reader the same guard.
 *
 * @param html
 * @returns Markdown, or '' when there was nothing to take.
 */
export function markdownFromHtml(html: string): string {
  const source = String(html == null ? '' : html);

  if (source === '' || typeof window.DOMParser !== 'function') {
    return '';
  }

  try {
    const parsed = new window.DOMParser().parseFromString(source, 'text/html');
    const body = parsed && parsed.body;

    if (!body) {
      return '';
    }

    Array.prototype.forEach.call(
      body.querySelectorAll('script, style, noscript, template, iframe, object, embed'),
      function (node: Element) {
        node.parentNode && node.parentNode.removeChild(node);
      }
    );

    // ⚠️ A PASTED IMAGE BECOMES ITS ALT TEXT, NOT A HOTLINK. Left
    // alone it serialises to `![alt](https://somewhere.else/px.gif)` —
    // an address on somebody else's server, fetched by every reader of
    // the note from then on. On a note that is later PUBLISHED at
    // `/n/{token}` that is a third party being told who is reading it,
    // which is the same argument `show_authors` and the published
    // page's link-neutralising already make.
    //
    // ⚠️ AND IT IS NOT A CAPABILITY BEING TAKEN AWAY. An image in a
    // note is an UPLOADED file in this product — that is what the
    // editor's own image button does — so a hotlink was never
    // something a reader could have made here on purpose.
    Array.prototype.forEach.call(body.querySelectorAll('img'), function (node: Element) {
      const words = String(node.getAttribute('alt') || '').trim();

      node.parentNode && node.parentNode.replaceChild(
        parsed.createTextNode(words === '' ? '' : words),
        node
      );
    });

    return String(toMarkdown(body) || '').trim();
  } catch (e) {
    // A clipboard fragment that will not parse is not an error worth
    // showing anybody — the plain-text half of the same paste is
    // already the fallback.
    return '';
  }
}
