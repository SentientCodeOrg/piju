/**
 * `prose.ts`: the server's wire → an `HtmlContext`, and the names a paste needs.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toHtml, type ProseWire } from '@piju/core/prose/html';

import { contextFor, ensureNames, pasteContext, renderWithHeadings as safeHeadings, toHtml as safeHtml } from '../prose';

const wire: ProseWire = { people: { '7': 'Bea' }, wiki: { rota: 12 }, unknown: 'someone' };

function answering(body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="t">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contextFor', () => {
  it('reads people, and the unknown label for a stranger', () => {
    const ctx = contextFor(wire);

    expect(ctx.mention(7)).toBe('Bea');
    expect(ctx.mention(8)).toBeNull();
    expect(ctx.unknown).toBe('someone');
  });

  it('resolves no wiki unless asked', () => {
    expect(contextFor(wire).wiki).toBeUndefined();
    expect(toHtml('[[Rota]]', contextFor(wire))).toContain('[[Rota]]');
    expect(toHtml('[[Rota]]', contextFor(wire, { wiki: true }))).toContain('href="/notes/12/open"');
  });

  it('folds the title the way the server does', () => {
    expect(toHtml('[[  ROTA ]]', contextFor(wire, { wiki: true }))).toContain('/notes/12/open');
  });

  it('leaves the brackets as prose when the wire has no resolver', () => {
    const ctx = contextFor({ ...wire, wiki: null }, { wiki: true });

    expect(ctx.wiki).toBeUndefined();
    expect(toHtml('[[Rota]]', ctx)).toContain('[[Rota]]');
  });

  it('keeps [[constructor]] as prose', () => {
    const html = toHtml('[[constructor]] [[toString]]', contextFor({ ...wire, wiki: {} }, { wiki: true }));

    expect(html).not.toContain('href=');
    expect(html).toContain('constructor');
  });

  it('draws the hrefs the server keeps', () => {
    expect(toHtml('[x](ftp://a.test/f)', contextFor(wire))).toContain('href="ftp://a.test/f"');
  });
});

describe('paste', () => {
  it('names the people every wire has told, and the unknown label otherwise', () => {
    contextFor({ people: { '31': 'Kai' }, wiki: null, unknown: 'someone' });

    expect(pasteContext().mention(31)).toBe('Kai');
    expect(pasteContext().mention(99)).toBeNull();
  });

  it('asks /mentions/names only for the ids it lacks', async () => {
    contextFor({ people: { '41': 'Ula' }, wiki: null, unknown: 'someone' });
    const fetching = answering({ success: true, people: { '42': 'Vic' } });

    await ensureNames([41, 42, 42]);

    expect(fetching).toHaveBeenCalledTimes(1);
    expect((fetching.mock.calls[0] as unknown[])[0]).toBe('/mentions/names?ids=42');
    expect(pasteContext().mention(42)).toBe('Vic');
  });

  it('does not ask at all when none is missing', async () => {
    contextFor({ people: { '51': 'Wen' }, wiki: null, unknown: 'someone' });
    const fetching = answering({ success: true, people: {} });

    await ensureNames([51]);

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('the safe renderers', () => {
  const throwing = { mention: () => { throw new RangeError('stack'); }, unknown: '' };

  it('fall back to the escaped text, never markup, when the render throws', () => {
    expect(safeHtml('a <b>&"x" <@7>', throwing)).toBe('<p>a &lt;b&gt;&amp;&quot;x&quot; &lt;@7&gt;</p>');
    expect(safeHeadings('# <@7>', throwing)).toEqual({ html: '<p># &lt;@7&gt;</p>', headings: [] });
  });

  it('survive a body nested past the stack', () => {
    const body = '*a '.repeat(2300) + 'b' + ' c*'.repeat(2300);

    expect(() => safeHtml(body, { mention: () => null, unknown: '' })).not.toThrow();
  });

  it('draw as the core does when nothing throws', () => {
    expect(safeHtml('hi', { mention: () => null, unknown: '' })).toBe(toHtml('hi', { mention: () => null, unknown: '' }));
  });
});

describe('entities beyond the core table', () => {
  it('decode through the browser, and an unknown name stays as typed', () => {
    const ctx = contextFor(wire);

    expect(safeHtml('&Amacr; &nosuchname; &<img onerror=x>;', ctx)).toBe('<p>Ā &amp;nosuchname; &amp;;</p>\n');
  });
});
