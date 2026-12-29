/**
 * The product's Markdown as the HTML `App\Services\TaskMarkdown` renders, for
 * a client with no server to ask — the desktop's read view, and the box a
 * native client opens offline.
 *
 * ⚠️ THE EDITOR IS FILLED WITH THIS, AND ITS SERIALISER (`web/rich/text.ts`)
 * WRITES IT BACK. So the shapes are the server's, byte for byte where
 * `parse.ts`'s tree still holds what the server used, and
 * `fixtures/markdown.json` — captured from `TaskMarkdown` by
 * `CaptureMarkdownFixtureTest` — is the judge: `__tests__/html.test.ts`
 * compares bytes, `web/rich/__tests__/parity.test.ts` compares what the
 * editor would save.
 *
 * ⚠️ EVERY TEXT NODE AND ATTRIBUTE IS ESCAPED HERE, AND THAT IS A SECURITY
 * BOUNDARY, NOT FORMATTING. This string goes into `innerHTML` in a window
 * holding the desktop's credential vault and the phone's bridge to native.
 * `parse()` has already dropped every raw tag; nothing below prints a
 * character it did not escape.
 *
 * ⚠️ TWO HREF RULES, AND THE CALLER PICKS. The server percent-encodes a
 * destination and then refuses only `javascript:`, `vbscript:`, `file:` and
 * non-image `data:` ({@link serverHref}); the editor's `safeHref` keeps
 * anything schemeless and only `http(s)`, `mailto` and `tel` ({@link keep},
 * pinned equal to `text.ts`'s by a test). A read view on desktop or phone
 * keeps the strict one (the default). The web, and EVERY editor seed, pass
 * `hrefs: 'server'`: the serialiser writes back what the box holds under the
 * same `serverHref`, so an `ftp:` link or a `data:image/png` picture the
 * server keeps survives a save instead of being deleted by it.
 *
 * No DOM, no platform: a string in, a string out.
 */

import { parse, words, type Block, type Inline } from './parse';

/**
 * What the server sends beside a body (`App\Services\Markdown\ProseContext`):
 * the reader-scoped facts `HtmlContext` needs. `people` holds ONLY ids the
 * bodies name, filtered to people the reader may be told about — never a
 * directory. Both maps are JSON objects: read them with `Object.hasOwn`.
 */
export interface ProseWire {
  /** id → name */
  people: Record<string, string>;
  /** `foldTitle(title)` → note id; null = no resolver, the brackets stay prose. */
  wiki: Record<string, number> | null;
  /** `app.mention_unknown` */
  unknown: string;
}

export interface HtmlContext {
  /** The name a mentioned id answers to, or null for nobody the reader may name. */
  mention(id: number): string | null;
  /** What an unresolved mention reads as — `app.mention_unknown`. */
  unknown: string;
  /** A note id for a `[[Title]]`, or null for unwritten. Absent: the brackets stay prose, as on the server with no resolver. */
  wiki?: (title: string) => number | null;
  /**
   * `'placeholder'` draws an image as its alt text (or its file name) in a
   * `span.tasks-image-alt`, for a read view that cannot load the file. Never
   * for an editor: its serialiser would save the placeholder as words.
   * `'attachments'`: the same, except this app's own `/attachments/` files,
   * which stay images for a host that draws them itself (the desktop's
   * `rich/images.ts`).
   */
  image?: 'placeholder' | 'attachments';
  /**
   * Give every heading an id, `HeadingAnchors`' rule, prefixed so two bodies on
   * one page cannot mint the same one — a note's is `n<id>-`, as `NoteController`
   * passes. Absent: no ids, byte for byte what `TaskMarkdown::render()` draws.
   */
  anchorPrefix?: string;
  /** `'server'`: keep every href {@link serverHref} keeps, as the server does. Absent: {@link keep}, the tap rule. */
  hrefs?: 'server';
  /** `ParseOptions.entity`: the HTML5 names the built-in table lacks, for a host that can decode them. */
  entity?: (name: string) => string | null;
}

/** One heading {@link renderWithHeadings} gave an id — `HeadingAnchors::headings()`. */
export interface HtmlHeading {
  level: number;
  id: string;
  text: string;
}

type Ctx = HtmlContext & { anchors?: { found: HtmlHeading[]; used: Map<string, number> } };

/** `League\CommonMark\Util\Xml::escape()`. */
function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `League\CommonMark\Util\UrlEncoder::unescapeAndEncode()`: what the server does to every destination. */
export function encodeUrl(uri: string): string {
  if (/^[A-Za-z0-9~!@#$&*()\-_=+;:,./?]+$/.test(uri)) {
    return uri;
  }

  const chars = Array.from(uri);
  let out = '';

  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];

    if (c === '%' && i + 2 < chars.length && /^[0-9a-f]{2}$/i.test(chars[i + 1] + chars[i + 2])) {
      out += c + chars[i + 1] + chars[i + 2];
      i += 2;
    } else if (c.charCodeAt(0) < 128) {
      out += /[A-Za-z0-9!#$&'()*+,\-./:;=?@_~]/.test(c) ? c : '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');
    } else {
      // A lone surrogate (a split emoji in a draft) is U+FFFD, as PHP's UTF-8 repair makes it; encodeURIComponent throws.
      // ⚠️ `c.length === 1`: `Array.from` hands a whole emoji over as its PAIR, which is no lone half.
      out += c.length === 1 && /[\uD800-\uDFFF]/.test(c) ? '%EF%BF%BD' : encodeURIComponent(c);
    }
  }

  return out;
}

/**
 * `web/rich/text.ts`'s `safeHref()`, copied: that file is the editor's and
 * cannot be imported from here. `__tests__/html.test.ts` pins the two equal.
 */
export function keep(href: string): string {
  const value = href
    .replace(/[\t\n\r]/g, '')
    .replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
    .trim();

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return /^(https?|mailto|tel):/i.test(value) ? value : '';
  }

  return value;
}

/**
 * `RegexHelper::isLinkPotentiallyUnsafe()` (league/commonmark), turned round:
 * the href as given when the server keeps it, '' when it refuses it. Run on
 * the ENCODED href, as the server runs it. Shared with the serialiser
 * (`web/rich/text.ts`), so what a box shows under `hrefs: 'server'` is what it saves.
 */
export function serverHref(href: string): string {
  const url = href.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+/, '');

  return /^(?:javascript|vbscript|file|data):/i.test(url) && !/^data:image\/(?:png|gif|jpeg|webp)/i.test(url) ? '' : href;
}

/** Render stored Markdown as `TaskMarkdown::render()` would. Empty in, empty out. */
export function toHtml(source: string | null, ctx: HtmlContext): string {
  return renderWithHeadings(source, ctx).html;
}

/**
 * `TaskMarkdown::renderWithHeadings()`: the HTML, and — under
 * `ctx.anchorPrefix` — the headings it gave ids, in document order. The list is
 * collected while rendering, never read back out of the HTML, the PHP's reason.
 */
export function renderWithHeadings(source: string | null, ctx: HtmlContext): { html: string; headings: HtmlHeading[] } {
  // `parse()` trims as PHP's `trim()` does: an NBSP or a U+FEFF at either end is kept.
  const tree = parse(source, { raw: true, wiki: ctx.wiki !== undefined, entity: ctx.entity });
  const run: Ctx = ctx.anchorPrefix === undefined ? ctx : { ...ctx, anchors: { found: [], used: new Map() } };
  const html = tree.length === 0 ? '' : tree.map((block) => blockHtml(block, run)).join('\n') + '\n';

  return { html, headings: run.anchors?.found ?? [] };
}

/** PCRE's `\s` under `/u` — `wikiTargets.ts`' `foldTitle()` spells out the same set. */
const PCRE_SPACE = /[\t\n\v\f\r \u0085\u00A0\u1680\u180E\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g;

/**
 * `HeadingAnchors::idFor()`: runs of anything but a letter or a digit become
 * `-`, trimmed of `-`, lowercased ASCII-only (PHP 8's `strtolower`); an empty
 * slug is its position (`h3`); a repeat gets `-2`, `-3`.
 */
function anchorFor(block: Extract<Block, { kind: 'heading' }>, ctx: Ctx): string {
  const anchors = ctx.anchors!;
  // `StringContainerHelper::getChildText()`: a mention reads as its drawn name.
  // A line break inside the heading reads as nothing, as `getChildText()` skips Newline nodes.
  const text = words(block.children.map((one) => (one.kind === 'break' ? { kind: 'text' as const, text: '' } : one.kind === 'text' ? { ...one, text: one.text.replace(/\n/g, '') } : one)), (id) => '@' + (ctx.mention(id) ?? ctx.unknown))
    .replace(PCRE_SPACE, ' ').replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
  const slug = text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').replace(/[A-Z]/g, (c) => c.toLowerCase())
    || 'h' + (anchors.found.length + 1);
  const seen = anchors.used.get(slug) ?? 0;
  anchors.used.set(slug, seen + 1);
  const id = ctx.anchorPrefix + slug + (seen === 0 ? '' : '-' + (seen + 1));
  anchors.found.push({ level: block.level, id, text });

  return id;
}

function blockHtml(block: Block, ctx: Ctx): string {
  switch (block.kind) {
    case 'paragraph':
      return '<p>' + inlineHtml(block.children, ctx) + '</p>';
    case 'heading':
      return `<h${block.level}${ctx.anchors ? ` id="${esc(anchorFor(block, ctx))}"` : ''}>` + inlineHtml(block.children, ctx) + `</h${block.level}>`;
    case 'rule':
      return '<hr />';
    case 'code':
      return '<pre><code' + (block.lang ? ` class="language-${esc(block.lang)}"` : '') + '>'
        + esc(block.text === '' ? '' : block.text + '\n') + '</code></pre>';
    case 'quote': {
      const inner = block.children.map((child) => blockHtml(child, ctx)).join('\n');

      return '<blockquote>\n' + (inner === '' ? '' : inner + '\n') + '</blockquote>';
    }
    case 'list': {
      const open = block.ordered ? (block.start !== 1 ? `<ol start="${block.start}">` : '<ol>') : '<ul>';
      // Loose as the server's is: a blank line between items, or between an item's blocks.
      const loose = block.loose === true;
      const items = block.items.map((item) => {
        // No space of its own after the box: the source's gap stays in the words under `raw`, as the server keeps it.
        const box = item.checked === null ? '' : `<input ${item.checked ? 'checked="" ' : ''}disabled="" type="checkbox">`;

        // An empty item is `<li></li>`, loose or not.
        if (loose && item.children.length > 0) {
          const parts = item.children.map((child, at) => (child.kind === 'paragraph'
            ? '<p>' + (at === 0 ? box : '') + inlineHtml(child.children, ctx) + '</p>'
            : blockHtml(child, ctx)));
          const first = item.children[0];

          return '<li>' + (first && first.kind === 'paragraph' ? '' : box) + '\n' + parts.join('\n') + (parts.length ? '\n' : '') + '</li>';
        }

        const parts = item.children.map((child, at) => (child.kind === 'paragraph'
          ? (at === 0 ? box : '') + inlineHtml(child.children, ctx)
          : blockHtml(child, ctx)));
        const first = item.children[0];
        const last = item.children[item.children.length - 1];
        const lead = first && first.kind !== 'paragraph' ? '\n' : '';
        const tail = last && last.kind !== 'paragraph' ? '\n' : '';

        return '<li>' + (first && first.kind === 'paragraph' ? '' : box) + lead + parts.join('\n') + tail + '</li>';
      });

      return open + '\n' + items.join('\n') + '\n' + (block.ordered ? '</ol>' : '</ul>');
    }
    case 'table': {
      const align = (at: number): string => (block.align?.[at] ? ` align="${block.align[at]}"` : '');
      const row = (cells: Inline[][], tag: string): string => '<tr>\n'
        + cells.map((cell, at) => `<${tag}${align(at)}>` + inlineHtml(cell, ctx) + `</${tag}>`).join('\n') + '\n</tr>';
      const body = block.rows.length === 0 ? '' : '<tbody>\n' + block.rows.map((cells) => row(cells, 'td')).join('\n') + '\n</tbody>\n';

      return '<table>\n<thead>\n' + row(block.head, 'th') + '\n</thead>\n' + body + '</table>';
    }
  }
}

function inlineHtml(nodes: Inline[], ctx: HtmlContext): string {
  const rule = ctx.hrefs === 'server' ? serverHref : keep;

  return nodes.map((node) => {
    switch (node.kind) {
      case 'text':
        return esc(node.text);
      case 'break':
        return '<br />\n';
      case 'code':
        return '<code>' + esc(node.text) + '</code>';
      case 'strong':
      case 'em':
      case 'del':
      case 'mark':
      case 'u':
        return `<${node.kind}>` + inlineHtml(node.children, ctx) + `</${node.kind}>`;
      case 'link': {
        // A bare URL's href is printed as written: the server's `UrlAutolinkParser` never encodes it.
        const href = rule(node.auto ? node.href : encodeUrl(node.href));

        // Refused: `<a>` with no href. Empty as written (`[x]()`): `href=""`, as the server prints both.
        return (href === '' && node.href !== '' ? '<a' : `<a href="${esc(href)}"`) + (node.title ? ` title="${esc(node.title)}"` : '') + '>' + inlineHtml(node.children, ctx) + '</a>';
      }
      case 'image': {
        const alt = words(node.alt, (id) => '@' + (ctx.mention(id) ?? ctx.unknown));

        if (ctx.image === 'placeholder' || (ctx.image === 'attachments' && !node.src.startsWith('/attachments/'))) {
          const file = node.src.split(/[?#]/)[0].split('/').pop() ?? '';

          return '<span class="tasks-image-alt">' + esc(alt || file || node.src) + '</span>';
        }

        // `data-alt`: the alt with its mentions as `<@18>`, for the editor's serialiser —
        // `alt` spells the name. `MentionExtension::altSource()`'s rule, where it says why.
        // A NUL never reaches a parsed text (`parse()` reads it as U+FFFD), so it marks the ids.
        const source = words(node.alt, (id) => '\0' + id + '\0');
        const ids = source.includes('\0') ? ` data-alt="${esc(source.replace(/[\\<]/g, '\\$&').replace(/\0(\d+)\0/g, '<@$1>'))}"` : '';

        return `<img${ids} src="${esc(rule(encodeUrl(node.src)))}" alt="${esc(alt)}"${node.title ? ` title="${esc(node.title)}"` : ''} />`;
      }
      case 'mention':
        return node.userId === undefined
          ? esc(node.text)
          : `<span class="tasks-mention" data-mention-id="${node.userId}" contenteditable="false">@`
            + esc(ctx.mention(node.userId) ?? ctx.unknown) + '</span>';
      case 'wiki': {
        const id = ctx.wiki ? ctx.wiki(node.title) : null;
        const title = esc(node.title);

        // The host's answer goes into an href; anything but a note id is unwritten.
        return id === null || !Number.isInteger(id) || id <= 0
          ? `<span class="tasks-wiki tasks-wiki--unwritten" data-wiki-title="${title}">${title}</span>`
          : `<a class="tasks-wiki" href="/notes/${id}/open" data-wiki-title="${title}">${title}</a>`;
      }
    }
  }).join('');
}
