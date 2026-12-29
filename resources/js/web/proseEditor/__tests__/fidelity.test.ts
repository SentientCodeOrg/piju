/**
 * C6: the PM path saves the bytes today's editor saves (plan D2, §3.1 C6).
 *
 * - **A** is today's editor on blur: `toMarkdown(box(toHtml(md)))`.
 * - **B** is the PM path: `toMarkdownOf(toDoc(md))` (`proseEditor/markdown.ts`).
 *
 * Over the fixture (`packages/core/prose/fixtures/markdown.json`, every case
 * that is not exempt) B must equal A byte for byte. Over spike S2's synthetic
 * corpus and the exempt cases the counts are pinned, each miss explained (S2
 * README "Failure classes"). Run in jsdom here; P4 runs the same bridge under
 * linkedom.
 */

import { describe, expect, it } from 'vitest';

import fixture from '../../../../../packages/core/prose/fixtures/markdown.json';
import { toHtml, type HtmlContext } from '@piju/core/prose/html';
import { foldTitle, wikiMap } from '@piju/core/view/wikiTargets';
import { toMarkdown } from '../../rich/text';
import { contentOf } from '../content';
import { toDoc, toMarkdownOf } from '../markdown';
import { synthetic, ties } from './corpus';

interface Case { name: string; md: string; wiki: boolean; exact: boolean; exempt?: string; html: string }

const cases = fixture.cases as Case[];
const people = new Map(Object.entries(fixture.people as Record<string, string>).map(([id, name]) => [Number(id), name]));
const notes = wikiMap(Object.entries(fixture.notes as Record<string, number>).map(([title, id]) => ({ id, title })));

function contextFor(one: Case): HtmlContext {
  return {
    mention: (id) => people.get(id) ?? null,
    unknown: fixture.unknown,
    wiki: one.wiki ? (title) => notes.get(foldTitle(title)) ?? null : undefined,
    hrefs: 'server',
  };
}

/** S2's seed context for the synthetic corpus: every id named, every wiki title unwritten. */
const seedCtx: HtmlContext = { mention: (id) => 'Person ' + id, unknown: 'someone', wiki: () => null, hrefs: 'server' };

function A(md: string, ctx: HtmlContext): string {
  const div = document.createElement('div');

  div.innerHTML = toHtml(md, ctx);

  return toMarkdown(div);
}

const B = (md: string, ctx: HtmlContext): string => toMarkdownOf(toDoc(md, ctx, document), document);

describe('B == A over the fixture', () => {
  it.each(cases.filter((one) => !one.exempt).map((one) => [one.name, one] as const))('%s', (_name, one) => {
    const ctx = contextFor(one);

    expect(B(one.md, ctx)).toBe(A(one.md, ctx));
  });

  // The two text.ts losses S2 found (59af3508, 988f3504), both in the fixture now: B keeps their content.
  it.each([
    ['an ordered sublist from three after an item\'s words', '- x\n\n  3. y\n  4. z'],
    ['a mention in an image alt', '![<@18>](/attachments/5/preview)'],
  ])('%s', (_name, md) => {
    const ctx: HtmlContext = { mention: (id) => people.get(id) ?? null, unknown: fixture.unknown, hrefs: 'server' };
    const b = B(md, ctx);

    expect(b).toBe(A(md, ctx));
    expect(contentOf(b)).toBe(contentOf(md));
  });
});

describe('B is idempotent wherever A is', () => {
  it.each(cases.map((one) => [one.name, one] as const))('%s', (_name, one) => {
    const ctx = contextFor(one);
    const a = A(one.md, ctx);

    if (A(a, ctx) !== a) {
      return;
    }

    const b = B(one.md, ctx);

    expect(B(b, ctx)).toBe(b);
  });
});

describe('a soft break at the end of an inline parent is a space (P8 review of 137eb97c)', () => {
  it.each(['[foo\n](/url)bar', 'x [foo\n](https://e.com) y'])('%j: B == A', (md) => {
    expect(B(md, seedCtx)).toBe(A(md, seedCtx));
  });
});

describe('D3: two marks over one range nest in rank order, link innermost', () => {
  it('**_x_** is written _**x**_', () => {
    expect(B('a **_x_** b', seedCtx)).toBe('a _**x**_ b');
  });

  it('the tie probe: half of S2\'s 30 pairs respell, and none loses content', () => {
    const all = ties();
    const respelled = all.filter((md) => B(md, seedCtx) !== A(md, seedCtx));

    expect(all).toHaveLength(30);
    expect(respelled).toHaveLength(15);
    respelled.forEach((md) => expect(contentOf(B(md, seedCtx))).toBe(contentOf(A(md, seedCtx))));
  });
});

describe('the counts S2 measured, on today\'s text.ts', () => {
  const corpus = synthetic(600);

  it('synthetic: B == A on all but the two "same mark nested in itself" bodies', () => {
    const misses = corpus.filter((md) => B(md, seedCtx) !== A(md, seedCtx));

    // S2: 598/600. Both misses are `***2*3 2*3***`-shaped, where B keeps the words and A does not.
    expect(misses).toHaveLength(2);
    misses.forEach((md) => expect(contentOf(B(md, seedCtx))).toBe(contentOf(md)));
  });

  it('content: what A keeps, and B never loses where A does not', () => {
    const fixtureKept = cases.filter((one) => !one.exempt && contentOf(A(one.md, contextFor(one))) === contentOf(one.md)).length;
    const syntheticKept = corpus.filter((md) => contentOf(A(md, seedCtx)) === contentOf(md)).length;
    const bLoses = [
      ...cases.map((one) => [one.md, contextFor(one)] as const),
      ...corpus.map((md) => [md, seedCtx] as const),
    ].filter(([md, ctx]) => contentOf(B(md, ctx)) !== contentOf(md) && contentOf(A(md, ctx)) === contentOf(md));

    // S2 measured 174/187 and 586/600. The fixture gained two cases (988f3504, and the
    // sublist one with this file) and both text.ts fixes landed: an image alt keeps its mention id, and an ordered sublist
    // past 1 keeps its blank line. league 2.10.5 ended three exemptions (two spaces after a marker), all kept: 180. What A still loses is raw HTML, refused hrefs,
    // `[x]()` and a mark nested in itself (S2 "Failure classes").
    expect({ fixtureKept, syntheticKept, bLoses: bLoses.length }).toEqual({ fixtureKept: 180, syntheticKept: 598, bLoses: 0 });
  });
});
