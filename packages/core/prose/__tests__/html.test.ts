/**
 * `toHtml()` against what `TaskMarkdown` rendered for the same source —
 * `fixtures/markdown.json`, `spec.json` and `fuzz.json`, captured by
 * `tests/Feature/CaptureMarkdownFixtureTest.php`. A case marked `exact` must
 * match byte for byte under `hrefs: 'server'`; the rest are judged by what
 * the editor would save, in `resources/js/web/rich/__tests__/parity.test.ts`.
 */

import { describe, expect, it } from 'vitest';

import fixture from '../fixtures/markdown.json';
import spec from '../fixtures/spec.json';
import fuzz from '../fixtures/fuzz.json';
import { safeHref } from '../../../../resources/js/web/rich/text';
import { encodeUrl, keep, renderWithHeadings, serverHref, toHtml, type HtmlContext } from '../html';
import { parse, taskStates, type Block, type Inline } from '../parse';
import { foldTitle, wikiMap } from '../../view/wikiTargets';

interface Case { name: string; md: string; wiki: boolean; exact: boolean; exempt?: string; html: string }
interface Corpus { cases: Array<{ id: number; md: string; exact: boolean; html: string }> }

const people = new Map(Object.entries(fixture.people as Record<string, string>).map(([id, name]) => [Number(id), name]));
const notes = wikiMap(Object.entries(fixture.notes as Record<string, number>).map(([title, id]) => ({ id, title })));

/** The web's and every editor seed's context: every href the server keeps. */
export function contextFor(one: Case): HtmlContext {
  return {
    mention: (id) => people.get(id) ?? null,
    unknown: fixture.unknown,
    wiki: one.wiki ? (title) => notes.get(foldTitle(title)) ?? null : undefined,
    hrefs: 'server',
  };
}

/** The cases whose href or src the tap rule (`keep()`, desktop and phone read views) refuses and the server keeps. */
const TAP_REFUSES: Record<string, string> = {
  'href ftp': '<p><a>a</a></p>\n',
  'autolink angle ftp': '<p><a>ftp://x.test/a</a></p>\n',
  'autolink angle irc': '<p><a>irc://x</a></p>\n',
  'autolink ftp': '<p>get <a>ftp://x.test/a</a> here</p>\n',
  'xss image data png': '<p><img src="" alt="x" /></p>\n',
};

describe('toHtml, against TaskMarkdown', () => {
  const cases = fixture.cases as Case[];

  it.each(cases.filter((one) => one.exact).map((one) => [one.name, one] as const))('%s', (_name, one) => {
    expect(toHtml(one.md, contextFor(one))).toBe(one.html);
  });

  // A stale flag fails too: a case html.ts now matches is marked exact, so it can never quietly drift back.
  it.each(cases.filter((one) => !one.exact).map((one) => [one.name, one] as const))('%s is still not exact', (_name, one) => {
    expect(toHtml(one.md, contextFor(one))).not.toBe(one.html);
  });

  // ⚠️ THE DEFAULT IS THE READ VIEWS' (desktop, phone): byte for byte the server's, but for the hrefs the tap rule refuses.
  it.each(cases.filter((one) => one.exact).map((one) => [one.name, one] as const))('%s, under the tap rule', (_name, one) => {
    expect(toHtml(one.md, { ...contextFor(one), hrefs: undefined })).toBe(TAP_REFUSES[one.name] ?? one.html);
  });

  it('renders nothing from nothing, as the server does', () => {
    expect(toHtml(null, contextFor(cases[0]))).toBe('');
    expect(toHtml('  \n ', contextFor(cases[0]))).toBe('');
  });
});

describe('the corpora nobody hand-picked, against TaskMarkdown', () => {
  // ⚠️ THE FLOORS ARE WHAT THE MARKDOWN-IT PORTS REACHED (§9, Port B and B′ 1–5); a port may raise them, never lower them.
  it.each([['spec', spec as Corpus, 632], ['fuzz', fuzz as Corpus, 499]] as const)('%s: exact cases match, and only they', (_name, corpus, floor) => {
    const ctx: HtmlContext = { mention: () => null, unknown: fixture.unknown, hrefs: 'server' };
    const wrong = corpus.cases.filter((one) => (toHtml(one.md, ctx) === one.html) !== one.exact).map((one) => one.id);

    expect(wrong).toEqual([]);
    expect(corpus.cases.filter((one) => one.exact).length).toBeGreaterThanOrEqual(floor);
  });
});

describe('one tree counts every box', () => {
  const boxes = (html: string): number => (html.match(/type="checkbox"/g) ?? []).length;
  const tree = (blocks: Block[]): number => blocks.reduce((n, block) => n + (block.kind === 'quote' ? tree(block.children)
    : block.kind === 'list' ? block.items.reduce((m, item) => m + (item.checked === null ? 0 : 1) + tree(item.children), 0) : 0), 0);
  const sources = [
    ...(fixture.cases as Case[]).map((one) => one.md), ...(spec as Corpus).cases.map((one) => one.md), ...(fuzz as Corpus).cases.map((one) => one.md),
    '\t- [ ] a', '\n\n    - [ ] a\n- [ ] b', '    - [ ] x\n\n- [ ] y',
    '<div>\n- - [ ] a\n</div>\n\n- [ ] b', '<details>\n- [ ] a\n</details>', '<p>\n- [x] a\n</p>\n- [ ] b',
  ];

  // toHtml draws, taskStates ticks, the phone draws parse(): one count, or a tick flips a box nobody pressed.
  it('toHtml, taskStates and parse agree on every source', () => {
    const wrong = sources.filter((md) => {
      const drawn = boxes(toHtml(md, { mention: () => null, unknown: '' }));

      return drawn !== taskStates(md).length || drawn !== tree(parse(md));
    });

    expect(wrong).toEqual([]);
  });
});

describe('heading anchors, against renderWithHeadings', () => {
  const anchors = (fixture as unknown as { anchors: Array<{ md: string; prefix: string; html: string; headings: unknown[] }> }).anchors;

  it.each(anchors.map((one) => [one.md, one] as const))('%s', (_md, one) => {
    const ctx = { ...contextFor({ wiki: true } as Case), anchorPrefix: one.prefix };

    expect(renderWithHeadings(one.md, ctx)).toEqual({ html: one.html, headings: one.headings });
  });

  it('a heading wrapped over two lines reads as one word, as HeadingAnchors does (Foo\\nBar → foobar)', () => {
    const ctx = { ...contextFor({ wiki: true } as Case), anchorPrefix: 'n1-' };

    expect(renderWithHeadings('Foo\nBar\n===', ctx).headings.map((one) => one.id)).toEqual(['n1-foobar']);
  });

  it('writes no ids and lists nothing without a prefix', () => {
    const ctx = contextFor({ wiki: true } as Case);

    expect(renderWithHeadings(anchors[0].md, ctx)).toEqual({ html: toHtml(anchors[0].md, ctx), headings: [] });
    expect(toHtml(anchors[0].md, ctx)).not.toContain(' id=');
  });
});

describe('hrefs', () => {
  // ⚠️ `keep()` IS A COPY OF THE EDITOR'S `safeHref()`, and this is what keeps
  // it one. A native box saves through `text.ts`; a rule here that kept or
  // dropped differently would be a save that rewrote somebody's link.
  it('keeps exactly what text.ts keeps', () => {
    const hrefs = [
      'https://x.test/a', 'HTTP://x.test', 'mailto:a@b.test', 'tel:+44', 'docs/x', '#x', '//h/p', 'www.x.com',
      '?q=1', '/items/12/open', 'ftp://x', 'javascript:alert(1)', 'JavaScript:x', 'vbscript:x', 'data:text/html,x',
      'data:image/png;base64,AA', 'file:///etc', 'java\tscript:x', 'java\nscript:x', '\x01javascript:x',
      ' javascript:x', 'java%09script:x', '', '   ', ' https://x.test ', 'a:b', '1a:b', 'c:\\x',
    ];

    for (const href of hrefs) {
      expect([href, keep(href)]).toEqual([href, safeHref(href)]);
    }
  });

  // ⚠️ `serverHref` IS league's `isLinkPotentiallyUnsafe()`, turned round: refused iff league refuses
  // (each probed with `php -r` against RegexHelper).
  it('keeps what the server keeps', () => {
    const refused = ['javascript:alert(1)', 'JavaScript:x', 'vbscript:x', 'data:text/html,x', 'file:///etc', 'java\tscript:x', 'java\nscript:x', '\x01javascript:x', ' javascript:x', 'data:image/svg+xml,x'];
    const kept = ['https://x.test/a', 'docs/x', '#x', '//h/p', '?q=1', 'ftp://x', 'irc://x', 'a:b', 'c:\\x', 'java%09script:x', 'data:image/png;base64,AA', 'DATA:IMAGE/WEBP;x', '', 'mailto:a@b.test'];

    expect(refused.map(serverHref)).toEqual(refused.map(() => ''));
    expect(kept.map(serverHref)).toEqual(kept);
  });

  it('encodes a destination as the server does', () => {
    expect(encodeUrl('https://x.test/🙂')).toBe('https://x.test/%F0%9F%99%82');
    expect(encodeUrl('https://example.org/a b')).toBe('https://example.org/a%20b');
    expect(encodeUrl('https://example.org/caffè')).toBe('https://example.org/caff%C3%A8');
    expect(encodeUrl('a%2fb%zz"<>')).toBe('a%2fb%25zz%22%3C%3E');
  });

  // A draft can hold half an emoji; a box that threw would never open.
  it('encodes a lone surrogate as U+FFFD rather than throwing', () => {
    expect(encodeUrl('a\uD800b')).toBe('a%EF%BF%BDb');
    expect(toHtml('[x](a\uD800b)', contextFor(fixture.cases[0] as Case))).toBe('<p><a href="a%EF%BF%BDb">x</a></p>\n');
  });

  // The host's answer goes into an href: anything but a note id is unwritten.
  it('draws a wiki link only to a positive integer id', () => {
    for (const id of [3.5, -3, 0, NaN, '1" onclick="x' as unknown as number]) {
      const html = toHtml('[[Rota]]', { mention: () => null, unknown: 'someone', wiki: () => id });

      expect(html).toBe('<p><span class="tasks-wiki tasks-wiki--unwritten" data-wiki-title="Rota">Rota</span></p>\n');
    }
  });

  it('draws an image as its alt text, or its file name, when asked', () => {
    const ctx = { ...contextFor(fixture.cases[0] as Case), image: 'placeholder' as const };

    expect(toHtml('![shot <1>](/attachments/5/preview)', ctx)).toBe('<p><span class="tasks-image-alt">shot &lt;1&gt;</span></p>\n');
    expect(toHtml('![](/attachments/5/plan.png?x=1)', ctx)).toBe('<p><span class="tasks-image-alt">plan.png</span></p>\n');
  });

  it('keeps only this app\'s own attachment an image under `attachments`', () => {
    const ctx = { ...contextFor(fixture.cases[0] as Case), image: 'attachments' as const };

    expect(toHtml('![hall](/attachments/5/preview)', ctx)).toBe('<p><img src="/attachments/5/preview" alt="hall" /></p>\n');
    expect(toHtml('![far](https://example.com/a.png)', ctx)).toBe('<p><span class="tasks-image-alt">far</span></p>\n');
  });
});

describe('wikiTargets', () => {
  it('folds a title as NoteWikiLinks::fold() does', () => {
    for (const [title, folded] of fixture.folds as Array<[string, string]>) {
      expect([title, foldTitle(title)]).toEqual([title, folded]);
    }
  });

  it('skips unsynced notes, and the first writer of a title wins', () => {
    const map = wikiMap([{ id: -3, title: 'Draft' }, { id: 4, title: 'Rota' }, { id: 9, title: ' rota ' }, { id: 5, title: '  ' }]);

    expect([...map]).toEqual([['rota', 4]]);
  });

  // NoteWikiLinks::idFor() under $exclude: the open note never links itself; the next namesake does.
  it('leaves the open note out, so the next namesake wins', () => {
    const rows = [{ id: 4, title: 'Rota' }, { id: 9, title: 'rota' }, { id: 5, title: 'Plan' }];

    expect([...wikiMap(rows, 4)]).toEqual([['rota', 9], ['plan', 5]]);
    expect([...wikiMap(rows, 5)]).toEqual([['rota', 4]]);
  });
});

describe('what TaskMarkdown does that a first port missed', () => {
  const ctx = contextFor({ wiki: false } as Case);
  const html = (md: string): string => toHtml(md, ctx).replace(/\n$/, '');  // the server ends every render with one newline

  // A link holds no link: one <a>, the URL as its text. That single anchor is
  // what stops the desktop's save from growing `[](url)` ahead of it.
  it.each([
    ['[https://x.com/a](https://x.com/a)', '<p><a href="https://x.com/a">https://x.com/a</a></p>'],
    ['[See www.x.com here](https://y.com)', '<p><a href="https://y.com">See www.x.com here</a></p>'],
    ['[mail a@b.co](mailto:a@b.co)', '<p><a href="mailto:a@b.co">mail a@b.co</a></p>'],
    ['see https://x.com/a_b ok', '<p>see <a href="https://x.com/a_b">https://x.com/a_b</a> ok</p>'],
  ])('autolinks nothing inside link text: %s', (md, out) => {
    expect(html(md)).toBe(out);
  });

  it.each([
    ['- a\n\n- b', '<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>'],
    ['- a\n- b\n\n- c', '<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n<li>\n<p>c</p>\n</li>\n</ul>'],
    ['1. a\n\n2. b', '<ol>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ol>'],
    ['- a\n\n  - b', '<ul>\n<li>\n<p>a</p>\n<ul>\n<li>b</li>\n</ul>\n</li>\n</ul>'],
    ['- a\n  - b\n\n  - c', '<ul>\n<li>a\n<ul>\n<li>\n<p>b</p>\n</li>\n<li>\n<p>c</p>\n</li>\n</ul>\n</li>\n</ul>'],
    ['- [ ] a\n\n- [x] b', '<ul>\n<li>\n<p><input disabled="" type="checkbox"> a</p>\n</li>\n<li>\n<p><input checked="" disabled="" type="checkbox"> b</p>\n</li>\n</ul>'],
    ['- a\n- b', '<ul>\n<li>a</li>\n<li>b</li>\n</ul>'],
  ])('renders a loose list loose, a tight one tight: %j', (md, out) => {
    expect(html(md)).toBe(out);
  });

  it('keeps two lists apart across an HTML comment, as the server does', () => {
    expect(html('- a\n\n<!-- -->\n\n- b')).toBe('<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>');
    expect(html('- a\n<!-- -->\n- b')).toBe('<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>');
  });

  it('honours the escapes the serialiser writes', () => {
    expect(html('\\~a\\~ \\=b\\= \\+c\\+ \\<d\\> \\#e \\]f \\) g')).toBe('<p>~a~ =b= +c+ &lt;d&gt; #e ]f ) g</p>');
  });

  it.each([
    ['a\\_b@x.com', '<p>a_b@x.com</p>'],
    ['a\\.b@x.com', '<p>a.b@x.com</p>'],
    ['x\\@y.com', '<p>x@y.com</p>'],
    ['ab@x\\.com', '<p>ab@x.com</p>'],
    ['a\\*b@x.com', '<p>a*<a href="mailto:b@x.com">b@x.com</a></p>'],
    ['ab@x.com\\.', '<p><a href="mailto:ab@x.com">ab@x.com</a>.</p>'],
    ['https://x.com/a\\_b', '<p><a href="https://x.com/a">https://x.com/a</a>_b</p>'],
    ['www.x.com/a\\)b', '<p><a href="http://www.x.com/a">www.x.com/a</a>)b</p>'],
  ])('links nothing across an escape, as the web does: %s', (md, out) => {
    expect(html(md)).toBe(out);
  });

  it.each([
    ['[t](https://x.com "Title")', '<p><a href="https://x.com" title="Title">t</a></p>'],
    ['[t](https://x.com \'T"q\')', '<p><a href="https://x.com" title="T&quot;q">t</a></p>'],
    ['[t](https://x.com (Tt))', '<p><a href="https://x.com" title="Tt">t</a></p>'],
    ['[t](<https://x.com/a b> "T <&>")', '<p><a href="https://x.com/a%20b" title="T &lt;&amp;&gt;">t</a></p>'],
    ['[t](https://x.com "")', '<p><a href="https://x.com">t</a></p>'],
    ['[t][r]\n\n[r]: https://x.com "RT"', '<p><a href="https://x.com" title="RT">t</a></p>'],
    ['![i](/u "T")', '<p><img src="/u" alt="i" title="T" /></p>'],
  ])('carries a title: %j', (md, out) => {
    expect(html(md)).toBe(out);
  });

  it.each([
    ['https://x.com/a\\b', '<p><a href="https://x.com/a">https://x.com/a</a>\\b</p>'],
    ['https://x.com/a\\', '<p><a href="https://x.com/a">https://x.com/a</a>\\</p>'],
    ['www.x.com/a\\b c', '<p><a href="http://www.x.com/a">www.x.com/a</a>\\b c</p>'],
    ['https://x.com/a`b c', '<p><a href="https://x.com/a">https://x.com/a</a>`b c</p>'],
    ['https://x.com/a%20b c', '<p><a href="https://x.com/a%20b">https://x.com/a%20b</a> c</p>'],
    ['https://x.com/a%zz', '<p><a href="https://x.com/a">https://x.com/a</a>%zz</p>'],
    ['https://x.com/a;', '<p><a href="https://x.com/a;">https://x.com/a;</a></p>'],
    ["https://x.com/a'", '<p><a href="https://x.com/a\'">https://x.com/a\'</a></p>'],
    ['www.x.com**bold**', '<p><a href="http://www.x.com">www.x.com</a><strong>bold</strong></p>'],
    ['<https://x.com/a`b>', '<p><a href="https://x.com/a%60b">https://x.com/a`b</a></p>'],
    ['<https://x.com/a_b*c>', '<p><a href="https://x.com/a_b*c">https://x.com/a_b*c</a></p>'],
    ['<https://x.com/a]b>', '<p><a href="https://x.com/a%5Db">https://x.com/a]b</a></p>'],
    ['<www.x.com>', '<p>&lt;www.x.com&gt;</p>'],
    ['bob@x.com_ok', '<p><a href="mailto:bob@x.com_ok">bob@x.com_ok</a></p>'],
    ['a@b.c_d', '<p><a href="mailto:a@b.c_d">a@b.c_d</a></p>'],
    ['x@y.zz-', '<p>x@y.zz-</p>'],
    ['a@x.com\\_b', '<p><a href="mailto:a@x.com">a@x.com</a>_b</p>'],
  ])('ends a bare address where the server does: %s', (md, out) => {
    expect(html(md)).toBe(out);
  });
});

describe('nesting past the cap', () => {
  // ⚠️ THE 13 kB COMMENT THAT MADE A TASK UNOPENABLE: every renderer recursed per level, past the stack.
  const words = (text: string): string[] => (text.match(/[a-z]+/g) ?? []).filter((one) => one !== 'u').sort();
  const shown = (html: string): string => html.replace(/ (?:href|src)="[^"]*"/g, '').replace(/alt="([^"]*)"/g, '>$1<').replace(/<[^>]*>/g, ' ');

  it.each([
    ['emphasis', '*a '.repeat(2216) + 'b' + ' c*'.repeat(2216)],
    ['strong', '**a '.repeat(3000) + 'b' + ' c**'.repeat(3000)],
    ['strikethrough', '~~a '.repeat(3000) + 'b' + ' c~~'.repeat(3000)],
    ['links', '[a '.repeat(3000) + '](/u)'.repeat(3000)],
    ['images', '![a '.repeat(3000) + '](/u)'.repeat(3000)],
    ['links in emphasis', '*a [b '.repeat(1000) + 'z' + ' v](/u) t*'.repeat(1000)],
    ['emphasis under 99 quotes', '> '.repeat(99) + '*a '.repeat(2216) + 'b' + ' c*'.repeat(2216)],
  ])('%s: renders, and keeps every word', (_name, md) => {
    const html = toHtml(md, { mention: () => null, unknown: '?', hrefs: 'server' });

    expect(words(shown(html))).toEqual(words(md));
    // The phone's `Prose` walks the tree one `<Text>` per level: the tree itself stays within the cap.
    const deepest = (nodes: Inline[]): number => nodes.reduce((most, one) => Math.max(most, one.kind === 'image' ? 1 + deepest(one.alt)
      : 'children' in one ? 1 + deepest(one.children) : 0), 0);
    const blocks = (list: Block[]): number => list.reduce((most, block) => Math.max(most, block.kind === 'quote' ? blocks(block.children)
      : block.kind === 'list' ? Math.max(0, ...block.items.map((item) => blocks(item.children)))
        : 'children' in block ? deepest(block.children) : 0), 0);

    expect(blocks(parse(md))).toBeLessThanOrEqual(101);
  });
});

describe('the entity port', () => {
  const one = (fixture.cases as Case[]).find((c) => c.name === 'entity outside the table') as Case;

  it('decodes a name outside the table as the host answers, and only then', () => {
    const asked: string[] = [];
    const entity = (name: string): string | null => {
      asked.push(name);

      return name === 'bigstar' ? '★' : null;
    };

    expect(toHtml(one.md, { ...contextFor(one), entity })).toBe(one.html);
    expect(toHtml('&copy; &nosuch; [x](/a&bigstar;b "&bigstar;")', { ...contextFor(one), entity }))
      .toBe('<p>© &amp;nosuch; <a href="/a%E2%98%85b" title="★">x</a></p>\n');
    // The table answers first; the host is asked only for what it lacks.
    expect(asked).not.toContain('copy');
  });

  it('escapes what the host answers: text, never markup', () => {
    expect(toHtml('a &evil; b', { ...contextFor(one), entity: () => '<b>"x"</b>' })).toBe('<p>a &lt;b&gt;&quot;x&quot;&lt;/b&gt; b</p>\n');
  });
});
