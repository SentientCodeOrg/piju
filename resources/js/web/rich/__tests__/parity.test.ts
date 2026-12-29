/**
 * The client renderer (`@piju/core/prose/html`) judged by the editor's own
 * serialiser: whatever a box filled from `toHtml()` would save, a box filled
 * from `TaskMarkdown`'s HTML must save too. The server's HTML is the
 * committed fixture, `packages/core/prose/fixtures/markdown.json`, which
 * `tests/Feature/CaptureMarkdownFixtureTest.php` keeps current.
 *
 * ⚠️ A CASE MAY BE EXEMPT ONLY BY NAME, WITH ITS REASON IN THE FIXTURE. An
 * exempt case still may not lose a word the server shows.
 */

import { describe, expect, it } from 'vitest';

import fixture from '../../../../../packages/core/prose/fixtures/markdown.json';
import { keep, serverHref, toHtml, type HtmlContext } from '@piju/core/prose/html';
import { foldTitle, wikiMap } from '@piju/core/view/wikiTargets';
import { toMarkdown } from '../text';

interface Case { name: string; md: string; wiki: boolean; exact: boolean; exempt?: string; html: string }

const cases = fixture.cases as Case[];
const people = new Map(Object.entries(fixture.people as Record<string, string>).map(([id, name]) => [Number(id), name]));
const notes = wikiMap(Object.entries(fixture.notes as Record<string, number>).map(([title, id]) => ({ id, title })));

/** An editor seed's context: `hrefs: 'server'`, as the web, `RichBox` and the phone's page pass it. */
function contextFor(one: Case): HtmlContext {
  return {
    mention: (id) => people.get(id) ?? null,
    unknown: fixture.unknown,
    wiki: one.wiki ? (title) => notes.get(foldTitle(title)) ?? null : undefined,
    hrefs: 'server',
  };
}

function box(html: string): HTMLDivElement {
  const div = document.createElement('div');
  div.innerHTML = html;

  return div;
}

/** Tag → the attributes it may carry. Anything else in `toHtml()`'s output is a defect. */
const ALLOWED: Record<string, string[]> = {
  p: [], h1: [], h2: [], h3: [], h4: [], h5: [], h6: [], ul: [], ol: ['start'], li: [],
  blockquote: [], pre: [], code: ['class'], hr: [], br: [], strong: [], em: [], del: [], mark: [], u: [],
  table: [], thead: [], tbody: [], tr: [], th: ['align'], td: ['align'],
  input: ['checked', 'disabled', 'type'],
  a: ['href', 'class', 'data-wiki-title', 'title'],
  img: ['src', 'alt', 'title', 'data-alt'],
  span: ['class', 'data-mention-id', 'contenteditable', 'data-wiki-title'],
};

describe('what the editor saves', () => {
  it.each(cases.filter((one) => !one.exempt).map((one) => [one.name, one] as const))('%s', (_name, one) => {
    expect(toMarkdown(box(toHtml(one.md, contextFor(one))))).toBe(toMarkdown(box(one.html)));
  });

  // Exempt from the round trip, never from the words.
  it.each(cases.filter((one) => one.exempt).map((one) => [one.name, one] as const))('%s loses no word the server shows', (_name, one) => {
    const client = box(toHtml(one.md, contextFor(one))).textContent ?? '';

    for (const word of (box(one.html).textContent ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
      expect(client).toContain(word);
    }
  });
});

// ⚠️ NESTED AT THE CONTENT COLUMN, AND SAVED THERE. A list nested under a
// numbered item was saved two spaces in, which CommonMark reads as one flat
// list: the first blur flattened it, from either renderer's box.
describe('a nested list saves as it was written', () => {
  it.each(['nested numbered', 'nested bullets under ten', 'nested numbered under bullets', 'item of two paragraphs'])('%s', (name) => {
    const one = cases.find((c) => c.name === name) as Case;

    expect(toMarkdown(box(one.html))).toBe(one.md);
    expect(toMarkdown(box(toHtml(one.md, contextFor(one))))).toBe(one.md);
  });
});

describe('hrefs a native save keeps', () => {
  it.each([
    ['href relative', 'docs/x'],
    ['href anchor', '#x'],
    ['href protocol relative', '//h/p'],
    ['href www', 'www.x.com'],
    ['href query only', '?q=1'],
    ['task link', '/items/12/open'],
    ['link with space', 'https://example.org/a%20b'],
    ['link unicode', 'https://example.org/caff%C3%A8'],
    ['xss tab', 'java%09script:alert(1)'],
    ['href backslash', 'https://x.test/a%5Cb'],
    ['href line separator', 'https://x.test/%E2%80%A8'],
    ['reference full', 'https://x.test'],
    ['href ftp', 'ftp://x'],
    ['autolink angle irc', 'irc://x'],
  ])('%s keeps %s', (name, href) => {
    const one = cases.find((c) => c.name === name) as Case;

    // `destination()` wraps an address holding `(`, `)` or a space in `<…>`.
    expect(toMarkdown(box(toHtml(one.md, contextFor(one))))).toMatch(new RegExp('\\]\\(<?' + href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '>?\\)'));
  });
});

describe('a save keeps what the server keeps', () => {
  it('an aligned table', () => {
    const one = cases.find((c) => c.name === 'table aligned') as Case;

    expect(toMarkdown(box(toHtml(one.md, contextFor(one))))).toBe('| a | b | c |\n| :-- | --: | :-: |\n| 1 | 2 | 3 |');
  });

  it('an ftp link and a png data image', () => {
    expect(toMarkdown(box(toHtml('[a](ftp://x) ![x](data:image/png;base64,AAAA)', contextFor(cases[0]))))).toBe('[a](ftp://x) ![x](data:image/png;base64,AAAA)');
  });

  it('never a link the server refuses', () => {
    expect(toMarkdown(box('<p><a href="javascript:alert(1)">x</a> <img src="data:text/html,x" alt="y"></p>'))).toBe('x y');
  });
});

// ⚠️ TWO RULES, TWO ALLOW-LISTS. The read views' default keeps only what `keep()` (the tap rule) keeps;
// an editor seed's `'server'` keeps exactly what league keeps — a refused href is no attribute at all.
describe('what toHtml() may put in a box', () => {
  it.each(cases.flatMap((one) => [[one.name, one, undefined], [one.name, one, 'server']] as const))('%s (%s)', (_name, one, hrefs) => {
    for (const element of Array.from(box(toHtml(one.md, { ...contextFor(one), hrefs })).querySelectorAll('*'))) {
      const tag = element.tagName.toLowerCase();

      expect(Object.keys(ALLOWED)).toContain(tag);

      for (const attribute of Array.from(element.attributes)) {
        expect([tag, attribute.name]).toEqual([tag, ALLOWED[tag].find((name) => name === attribute.name)]);
      }

      for (const name of ['href', 'src']) {
        const value = element.getAttribute(name);

        if (value !== null) {
          expect((hrefs === 'server' ? serverHref : keep)(value)).toBe(value);
        }
      }
    }
  });
});
