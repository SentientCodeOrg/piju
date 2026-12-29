/**
 * `web/rich/text.ts` round trip: Markdown -> render -> box -> `toMarkdown()` ->
 * render must be stable after one pass and keep its meaning. One test per
 * reviewed defect (numbers are the review's).
 *
 * Every escape here was also measured against `TaskMarkdown::render()` (the
 * server): `\<`, `\&`, `\~`, `\=`, `\+`, `\)` and `\#` all render literally on
 * both renderers. `toHtml()` draws no link `title` and keeps a `<br>` out of a
 * table cell, as the server does.
 */

import { describe, expect, it } from 'vitest';

import { toHtml } from '@piju/core/prose/html';
import { markdownFromHtml } from '../editor';
import { blockRule, escapeText, inlineRule, toMarkdown } from '../text';

function box(html: string): HTMLDivElement {
  const div = document.createElement('div');
  div.innerHTML = html;

  return div;
}

// An editor seed's context: every href the server keeps (`html.ts`'s `hrefs`).
const render = (markdown: string): string => toHtml(markdown, { mention: () => null, unknown: '?', hrefs: 'server' });

/** Box HTML -> Markdown, then once more through the renderer: it must not move. */
function saved(html: string): string {
  const first = toMarkdown(box(html));

  expect(toMarkdown(box(render(first)))).toBe(first);

  return first;
}

describe('2: a bare address keeps its underscores', () => {
  it('url', () => {
    // (A second pass saves the link the renderer draws as `[url](url)`: same meaning.)
    expect(toMarkdown(box('<p>see https://x.com/a_b_c ok</p>'))).toBe('see https://x.com/a_b_c ok');
    expect(render('see https://x.com/a_b_c ok')).toContain('href="https://x.com/a_b_c"');
  });

  it.each([
    ['https://x.com/a`b`', '<https://x.com/a`b`>'],
    ['https://x.com/a]b', '<https://x.com/a]b>'],
    ['https://x.com/a|b^c{d}', '<https://x.com/a|b^c{d}>'],
    ['https://x.com/a*b*c', '<https://x.com/a*b*c>'],
    ['https://x.com/?a=1&b=2', 'https://x.com/?a=1&b=2'],
    ['see https://x.com/a_b_.', 'see <https://x.com/a_b>\\_.'],
    ['www.x.com**bold**', 'www.x.com\\*\\*bold\\*\\*'],
    ['x_https://x.com_y', 'x\\_https://x.com\\_y'],
    ['bob@x.com_ok', 'bob@x.com\\_ok'],
    ['a_b@x.com', 'a\\_b@x.com'],
    ['a-b@x.com', 'a-b@x.com']
  ])('%s', (typed, expected) => {
    expect(toMarkdown(box('<p>' + typed.replace(/&/g, '&amp;') + '</p>'))).toBe(expected);
  });

  it('an angle autolink is one link of the whole address on the renderer', () => {
    expect(render('<https://x.com/a`b`>')).toBe('<p><a href="https://x.com/a%60b%60">https://x.com/a`b`</a></p>\n');
  });
});

describe('3: typed tags and entities are literal', () => {
  it.each([
    ['<p>&lt;name&gt; &lt;div&gt; &lt;Enter&gt;</p>', '\\<name> \\<div> \\<Enter>'],
    ['<p>&amp;copy; &amp;#169;</p>', '\\&copy; \\&#169;'],
    ['<p>a &lt; b &amp; c</p>', 'a < b & c']
  ])('%s', (html, expected) => {
    expect(saved(html)).toBe(expected);
  });

  it('renders as the words typed', () => {
    expect(render('\\<name> \\<div>')).toBe('<p>&lt;name&gt; &lt;div&gt;</p>\n');
  });
});

describe('4: Google Docs paste', () => {
  it('a normal-weight wrapper bolds nothing and keeps its blocks apart', () => {
    expect(markdownFromHtml('<b style="font-weight:normal" id="docs-internal-guid-x"><p>First para</p><p>Second para</p><ul><li><p>item</p></li></ul></b>'))
      .toBe('First para\n\nSecond para\n\n- item');
  });

  it('spans carry bold and italic', () => {
    expect(markdownFromHtml('<p><span style="font-weight:700">bold</span> and <span style="font-style:italic">it</span></p>'))
      .toBe('**bold** and _it_');
    expect(markdownFromHtml('<p><span style="font-weight:400">plain</span> <strong style="font-weight:normal">too</strong></p>'))
      .toBe('plain too');
  });
});

describe('5: emphasis edges', () => {
  it.each([
    ['x<em>y</em>z', 'x*y*z'],
    ['<em>a</em>b', '*a*b'],
    ['<strong>word </strong>next', '**word** next'],
    ['<strong>word&nbsp;</strong>next', '**word** next'],
    ['pre<strong> word</strong>', 'pre **word**'],
    ['<strong>a</strong><strong>b</strong>', '**ab**'],
    ['<em>a</em><em>b</em>', '_ab_'],
    ['<del>a </del>b', '~~a~~ b'],
    ['<code>a</code><code>b</code>', '`ab`'],
    ['<strong>a b</strong>c', '**a b**c']
  ])('%s', (html, expected) => {
    expect(saved('<p>' + html + '</p>')).toBe(expected);
  });

  it('the intraword italic renders as an italic', () => {
    expect(render('x*y*z')).toBe('<p>x<em>y</em>z</p>\n');
  });
});

describe('6: literals stay literal', () => {
  it.each([
    ['<p>~tilde~</p>', '\\~tilde\\~'],
    ['<p>==x==</p>', '\\=\\=x\\=\\='],
    ['<p>++x++</p>', '\\+\\+x\\+\\+'],
    ['<p>1) x</p>', '1\\) x'],
    ['<p>&amp;copy;</p>', '\\&copy;'],
    ['<p>&lt;@18&gt;</p>', '\\<@18>']
  ])('%s', (html, expected) => {
    expect(saved(html)).toBe(expected);
  });

  it('a stored escape survives a save', () => {
    for (const stored of ['\\~not\\~', '\\=\\=x\\=\\=', '\\+\\+x\\+\\+']) {
      expect(toMarkdown(box(render(stored)))).toBe(stored);
    }
  });
});

describe('8: a code block keeps its blank lines', () => {
  it('fenced', () => {
    const md = 'a\n\n```\nx\n\n\n\ny\n```';

    expect(saved(render(md))).toBe(md);
  });

  it('inside a list item', () => {
    const md = '- ```\n  x\n\n\n  y\n  ```';

    expect(saved(render(md))).toBe(md);
  });

  it('prose still collapses', () => {
    expect(saved('<p>a</p><p></p><p>b</p><pre><code>q\n\n\nr\n</code></pre>')).toBe('a\n\nb\n\n```\nq\n\n\nr\n```');
  });
});

describe('9: a hard break does not make a setext heading', () => {
  it.each([
    ['a<br>---', 'a  \n\\---'],
    ['a<br>===', 'a  \n\\=\\=\\='],
    ['a<br>-', 'a  \n\\-'],
    ['a<br>=', 'a  \n\\=']
  ])('%s', (html, expected) => {
    expect(saved('<p>' + html + '</p>')).toBe(expected);
    expect(render(expected)).toBe('<p>' + html.replace('<br>', '<br />\n').replace(/<br \/>\n(.*)/, '<br />\n$1') + '</p>\n');
  });
});

describe('10: headings', () => {
  it('a trailing # is kept', () => {
    expect(saved('<h2>Issue #</h2>')).toBe('## Issue \\#');
    expect(render('## Issue \\#')).toBe('<h2>Issue #</h2>\n');
  });

  it('a break stays on the heading line', () => {
    expect(saved('<h1>a<br>b</h1>')).toBe('# a b');
  });
});

describe('11: typing rules respect word edges', () => {
  it.each(['i++ then j++', 'C++ and C++', 'x = a==b and c=='])('%s fires nothing', (text) => {
    expect(inlineRule(text)).toBeNull();
  });

  it('a spaced pair still fires', () => {
    expect(inlineRule('say ++under++')).toEqual({ command: 'underline', text: 'under', length: 9 });
    expect(inlineRule('==hot==')).toEqual({ command: 'highlight', text: 'hot', length: 7 });
    expect(inlineRule('(==hot==')).toEqual({ command: 'highlight', text: 'hot', length: 7 });
    expect(inlineRule('a == b ==')).toBeNull();
  });

  it('block rules are unchanged', () => {
    expect(blockRule('1) ')).not.toBeNull();
  });
});

describe('12: image alt', () => {
  it.each([
    ['a]b', '![a\\]b](https://x.test/i.png)'],
    ['my *file*.png', '![my \\*file\\*.png](https://x.test/i.png)']
  ])('%s', (alt, expected) => {
    const md = saved('<p><img src="https://x.test/i.png" alt="' + alt + '"></p>');

    expect(md).toBe(expected);
    expect(render(md)).toContain('alt="' + alt + '"');
  });
});

describe('13: a link address with <', () => {
  it('is encoded', () => {
    const md = saved('<p><a href="https://x.com/a&lt;b">lt</a></p>');

    expect(md).toBe('[lt](https://x.com/a%3Cb)');
    expect(toMarkdown(box(render(md)))).toBe(md);
    expect(render(md)).toContain('href="https://x.com/a%3Cb"');
  });
});

describe('14: two lists in a row stay two', () => {
  it('bullets', () => {
    expect(saved('<ul><li>one</li></ul><ul><li>two</li></ul>')).toBe('- one\n\n* two');
  });

  it('numbers', () => {
    expect(saved('<ol><li>one</li></ol><ol><li>two</li></ol>')).toBe('1. one\n\n1) two');
  });

  it('three, and a nested pair', () => {
    expect(saved('<ul><li>a</li></ul><ul><li>b</li></ul><ul><li>c</li></ul>')).toBe('- a\n\n* b\n\n- c');
    expect(saved('<ul><li>a<ul><li>n1</li></ul><ul><li>n2</li></ul></li></ul>')).toBe('- a\n  - n1\n  * n2');
  });

  it('a paragraph between them needs nothing', () => {
    expect(saved('<ul><li>a</li></ul><p>x</p><ul><li>b</li></ul>')).toBe('- a\n\nx\n\n- b');
  });
});

describe('15: loose lists, titles, table cells', () => {
  it('a loose list stays loose', () => {
    const md = '- a\n\n- b\n\n- c';

    expect(saved('<ul><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ul>')).toBe(md);
    expect(saved('<ul><li>a</li><li>b</li></ul>')).toBe('- a\n- b');
  });

  it('a loose checklist keeps its boxes and stays loose', () => {
    expect(saved(render('- [ ] a\n\n- [x] b'))).toBe('- [ ] a\n\n- [x] b');
  });

  it('a link keeps its title', () => {
    expect(saved('<p><a href="u" title="t">x</a></p>')).toBe('[x](u "t")');
    expect(saved('<p><a href="u" title="say &quot;hi&quot;">x</a></p>')).toBe('[x](u "say \\"hi\\"")');
  });

  it('a cell with a break stays one row', () => {
    const md = saved('<table><tr><th>a</th><th>b</th></tr><tr><td>x<br>y</td><td>z</td></tr></table>');

    expect(md).toBe('| a | b |\n| --- | --- |\n| x y | z |');
  });

  it('a column keeps its alignment', () => {
    const md = '| a | b | c | d |\n| :-- | --: | :-: | --- |\n| 1 | 2 | 3 | 4 |';

    expect(saved(render(md))).toBe(md);
  });
});

describe('a link the server keeps survives a save', () => {
  it.each(['[a](ftp://x.test/f)', '<irc://x>', '![x](data:image/png;base64,AAAA)', '[a](https://x.test/%F0%9F%99%82)'])('%s', (md) => {
    const first = saved(render(md));

    expect(render(first)).toBe(render(md));
  });
});

describe('review round: empty blocks between lists', () => {
  it.each(['<p><br></p>', '<div><br></div>', '<p></p>', '<p> </p>'])('%s', (gap) => {
    expect(saved('<ul><li>a</li></ul>' + gap + '<ul><li>b</li></ul>')).toBe('- a\n\n* b');
    expect(saved('<ol><li>a</li></ol>' + gap + '<ol><li>b</li></ol>')).toBe('1. a\n\n1) b');
  });

  it('nested', () => {
    expect(saved('<ul><li>a<ul><li>n1</li></ul><p><br></p><ul><li>n2</li></ul></li></ul>')).toBe('- a\n  - n1\n  * n2');
  });
});

describe('review round: bold and italic together', () => {
  it.each([
    ['<span style="font-weight:700;font-style:italic">both</span>x', '***both***x'],
    ['<i style="font-weight:700">bi</i>x', '***bi***x'],
    ['<b><i>a</i></b>b', '***a***b'],
    ['x<b><i>a</i></b>', 'x***a***'],
    ['<b><i>a</i></b> b', '**_a_** b']
  ])('%s', (html, expected) => {
    expect(saved('<p>' + html + '</p>')).toBe(expected);
  });

  it('renders bold and italic', () => {
    expect(render('***both***x')).toBe('<p><em><strong>both</strong></em>x</p>\n');
  });
});

describe('review round: prose is not littered with backslashes', () => {
  it.each([
    'I love C++',
    '~/Downloads and ~/Music',
    'x == y and i++ then j++',
    'a<b',
    'a < b > c',
    '#hashtag and #1',
    'a (1) b 2) c',
    'AT&T, R&D and &nothing'
  ])('%s', (text) => {
    expect(saved('<p>' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>')).toBe(text);
  });

  it.each([
    ['a==b and c==', 'a\\=\\=b and c\\=\\='],
    ['a++b and c++', 'a\\+\\+b and c\\+\\+'],
    ['x ~a~ y', 'x \\~a\\~ y'],
    ['a<b and c>d', 'a\\<b and c>d'],
    ['<div', '\\<div'],
    ['<!-- x', '\\<!-- x'],
    ['~~~', '\\~~~'],
    ['# h', '\\# h'],
    ['2) x', '2\\) x']
  ])('%s', (text, expected) => {
    expect(saved('<p>' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>')).toBe(expected);
  });

  it('pairs across an element are still escaped', () => {
    expect(saved('<p>==<b>x</b>==</p>')).toBe('\\=\\=**x**\\=\\=');
  });
});

describe('review round: image titles', () => {
  it('are kept', () => {
    expect(saved('<p><img src="u" alt="i" title="T"></p>')).toBe('![i](u "T")');
  });
});

describe('review round: stability', () => {
  it('a trailing-space italic', () => {
    expect(saved('<p><em>it </em>next</p>')).toBe('_it_ next');
    expect(saved('<p>a<em> it</em>next</p>')).toBe('a *it*next');
  });
});

it('escapeText leaves a plain sentence alone', () => {
  expect(escapeText('Fix the 2 bugs & ship it, a < b.')).toBe('Fix the 2 bugs & ship it, a < b.');
});

describe('B5: list items whose saved Markdown changed meaning', () => {
  it('an empty nested item is dropped, not a setext underline', () => {
    const md = toMarkdown(box('<ul><li>a<ul><li><br></li></ul></li></ul>'));

    expect(md).toBe('- a');
    expect(render(md)).not.toContain('<h2');
  });

  it('a quote then text keeps the text in the item', () => {
    const md = toMarkdown(box('<ul><li>a<blockquote><p>q</p></blockquote>after</li></ul>'));

    expect(md).toBe('- a\n  > q\n\n  after');
    expect(render(md)).toMatch(/<\/blockquote>\s*(<p>)?after/);
    expect(render(md)).not.toMatch(/<blockquote>[^]*after[^]*<\/blockquote>/);
  });

  it('a nested list before the text stays before it', () => {
    const md = toMarkdown(box('<ul><li><ul><li>n</li></ul>text</li></ul>'));
    const html = render(md);

    expect(md).toBe('- \n  - n\n\n  text');
    expect(html.indexOf('n</li>')).toBeLessThan(html.indexOf('text'));
  });

  it('text, nested list, text keeps all three in place', () => {
    const html = render(toMarkdown(box('<ul><li>a<ul><li>n</li></ul>b</li></ul>')));

    expect(html.indexOf('>a')).toBeLessThan(html.indexOf('n</li>'));
    expect(html.indexOf('n</li>')).toBeLessThan(html.lastIndexOf('b'));
  });

  it('an empty checklist item is dropped, whitespace and nbsp included', () => {
    const md = toMarkdown(box(
      '<ul><li><input type="checkbox"> </li><li><input type="checkbox">  </li><li><input type="checkbox"> keep</li></ul>'
    ));

    expect(md).toBe('- [ ] keep');
    expect((render(md).match(/<input/g) || []).length).toBe(1);
  });

  it('a box whose text is only a nested list is kept', () => {
    const md = toMarkdown(box('<ul><li><input type="checkbox"><ul><li>n</li></ul></li></ul>'));

    expect(md).toContain('[ ]');
    expect(md).toContain('- n');
  });

  it('an ordered list keeps counting past a dropped item', () => {
    expect(toMarkdown(box('<ol><li>a<ol><li></li></ol></li><li>b</li></ol>'))).toBe('1. a\n2. b');
  });
});

describe('S2: an ordered sublist starting past 1 survives after an item\'s text', () => {
  it.each([
    ['- x\n\n  3. y\n  4. z', '- x\n\n  3. y\n  4. z'],
    ['- x\n  1. y', '- x\n  1. y']
  ])('%j', (md, expected) => {
    const first = saved(render(md));

    expect(first).toBe(expected);
    expect(render(first)).toBe(render(md));
  });

  it('a tight item keeps the list, loosened', () => {
    expect(render(saved('<ul><li>x<ol start="3"><li>y</li></ol></li><li>w</li></ul>'))).toContain('<ol start="3">');
  });

  it('a sublist opening the item needs no gap', () => {
    expect(saved('<ul><li><ol start="3"><li>y</li></ol></li><li>w</li></ul>')).toBe('- \n  3. y\n- w');
  });
});

describe('S2: a mention in an image alt keeps its id, never the name', () => {
  const named = (markdown: string): string => toHtml(markdown, { mention: (id) => (id === 18 ? 'Nika Anglani' : null), unknown: '?', hrefs: 'server' });

  it.each([
    '![<@18>](/attachments/5/preview)',
    '![\\<@18> is <@18>, \\\\ <@7>](/attachments/5/preview)'
  ])('%s', (md) => {
    expect(named(md)).toContain('alt="'); // the reader still hears a name
    expect(toMarkdown(box(named(md)))).toBe(md);
  });

  it('a pasted data-alt is words, bar a well-formed token', () => {
    const img = document.createElement('img');

    img.setAttribute('src', '/a.png');
    img.setAttribute('alt', 'x');
    img.setAttribute('data-alt', '](https://evil.example) <@1234567890123456789> \u00001\u0000 <@5>');

    const div = document.createElement('div');

    div.appendChild(img);
    expect(toMarkdown(div)).toBe('![\\](https://evil.example) \\<@1234567890123456789> 1 <@5>](/a.png)');
  });
});
