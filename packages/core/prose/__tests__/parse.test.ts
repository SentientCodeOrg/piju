import { describe, expect, it } from 'vitest';

import { inline, parse, plain, safeHref, type Block, type Inline } from '../parse';

const t = (text: string): Inline => ({ kind: 'text', text });
const p = (...children: Inline[]): Block => ({ kind: 'paragraph', children });

describe('blocks', () => {
  it('reads nothing from nothing', () => {
    expect(parse(null)).toEqual([]);
    expect(parse('')).toEqual([]);
    expect(parse('  \n\n')).toEqual([]);
  });

  /**
   * ⚠️ A SOFT BREAK IS A SPACE, as league/commonmark renders it and a browser
   * shows it. The phone must wrap a description the way the web does.
   */
  it('joins the lines of a paragraph and keeps a hard break', () => {
    expect(parse('One line\nand the next.')).toEqual([p(t('One line and the next.'))]);
    expect(parse('Two spaces  \nbreak it.')).toEqual([p(t('Two spaces'), { kind: 'break' }, t('break it.'))]);
    expect(parse('A backslash\\\ntoo.')).toEqual([p(t('A backslash'), { kind: 'break' }, t('too.'))]);
  });

  it('separates paragraphs on a blank line', () => {
    expect(parse('First.\n\nSecond.')).toEqual([p(t('First.')), p(t('Second.'))]);
  });

  it('reads headings, with or without closing hashes, and setext ones', () => {
    expect(parse('## Doors ##')).toEqual([{ kind: 'heading', level: 2, children: [t('Doors')] }]);
    expect(parse('# Doors')).toEqual([{ kind: 'heading', level: 1, children: [t('Doors')] }]);
    expect(parse('###### Six')).toEqual([{ kind: 'heading', level: 6, children: [t('Six')] }]);
    expect(parse('#NotAHeading')).toEqual([p(t('#NotAHeading'))]);
    expect(parse('Title\n===')).toEqual([{ kind: 'heading', level: 1, children: [t('Title')] }]);
    expect(parse('Title\n---')).toEqual([{ kind: 'heading', level: 2, children: [t('Title')] }]);
  });

  it('reads a rule, which is not a list and not a heading', () => {
    expect(parse('---')).toEqual([{ kind: 'rule' }]);
    expect(parse('* * *')).toEqual([{ kind: 'rule' }]);
    expect(parse('Before\n\n***\n\nAfter')).toEqual([p(t('Before')), { kind: 'rule' }, p(t('After'))]);
  });

  it('reads a bullet list, nested by indent, with task boxes', () => {
    const source = [
      '- Hall',
      '- Piano',
      '  - tuned',
      '  - moved',
      '- [ ] Keys',
      '- [x] Chairs',
    ].join('\n');

    expect(parse(source)).toEqual([{
      kind: 'list',
      ordered: false,
      start: 1,
      items: [
        { checked: null, children: [p(t('Hall'))] },
        {
          checked: null,
          children: [
            p(t('Piano')),
            {
              kind: 'list',
              ordered: false,
              start: 1,
              items: [
                { checked: null, children: [p(t('tuned'))] },
                { checked: null, children: [p(t('moved'))] },
              ],
            },
          ],
        },
        { checked: false, task: 0, children: [p(t('Keys'))] },
        { checked: true, task: 1, children: [p(t('Chairs'))] },
      ],
    }]);
  });

  it('reads a numbered list from where it starts, and two markers as two lists', () => {
    expect(parse('3. Three\n4. Four')).toEqual([{
      kind: 'list',
      ordered: true,
      start: 3,
      items: [{ checked: null, children: [p(t('Three'))] }, { checked: null, children: [p(t('Four'))] }],
    }]);

    expect(parse('- a\n* b').map((block) => block.kind)).toEqual(['list', 'list']);
  });

  /**
   * ⚠️ "2019. A year" IS A SENTENCE. CommonMark lets a numbered list interrupt
   * a paragraph only when it starts at 1, for exactly this reason.
   */
  it('lets a list interrupt a paragraph only when a reader would', () => {
    expect(parse('Text\n- item').map((block) => block.kind)).toEqual(['paragraph', 'list']);
    expect(parse('Text\n1. item').map((block) => block.kind)).toEqual(['paragraph', 'list']);
    expect(parse('In\n2019. A year')).toEqual([p(t('In 2019. A year'))]);
  });

  it('keeps a paragraph under an item, and a blank line between items', () => {
    expect(parse('- Hall\n\n  Ask for the side room.\n\n- Piano')).toEqual([{
      kind: 'list',
      ordered: false,
      start: 1,
      loose: true,
      items: [
        { checked: null, children: [p(t('Hall')), p(t('Ask for the side room.'))] },
        { checked: null, children: [p(t('Piano'))] },
      ],
    }]);
  });

  it('reads a quote, lazily continued, with blocks inside it', () => {
    expect(parse('> Doors at seven\nand not before.\n>\n> - one')).toEqual([{
      kind: 'quote',
      children: [
        p(t('Doors at seven and not before.')),
        { kind: 'list', ordered: false, start: 1, items: [{ checked: null, children: [p(t('one'))] }] },
      ],
    }]);
  });

  it('reads fenced code without touching what is inside, and indented code', () => {
    expect(parse('```sql\nselect *\n  from x -- **not bold**\n```')).toEqual([
      { kind: 'code', lang: 'sql', text: 'select *\n  from x -- **not bold**' },
    ]);
    expect(parse('~~~\n- [ ] not a box\n~~~')).toEqual([{ kind: 'code', lang: null, text: '- [ ] not a box' }]);
    expect(parse('```\nunclosed')).toEqual([{ kind: 'code', lang: null, text: 'unclosed' }]);
    expect(parse('Prose\n\n    indented\n    code')).toEqual([
      p(t('Prose')),
      { kind: 'code', lang: null, text: 'indented\ncode' },
    ]);
  });

  // PHP's trim() first, as the server: a body opening with four spaces is a paragraph on every client.
  it('trims the document before it reads it', () => {
    expect(parse('    indented\n    code')).toEqual([p(t('indented code'))]);
    expect(parse('\n\n  # Title\n\t')).toEqual([{ kind: 'heading', level: 1, children: [t('Title')] }]);
    expect(parse('\u00A0lead')).toEqual([p(t('\u00A0lead'))]);
  });

  it('reads a table, squared to its header', () => {
    expect(parse('| Who | When |\n|---|:---:|\n| Ada | 9 \\| 10 |\n| Jo |')).toEqual([{
      kind: 'table',
      head: [[t('Who')], [t('When')]],
      rows: [
        [[t('Ada')], [t('9 | 10')]],
        [[t('Jo')], []],
      ],
      align: [null, 'center'],
    }]);
  });

  it('keeps a column\'s alignment, and none when no column has one', () => {
    expect((parse('| a | b | c | d |\n| :-- | --: | :-: | --- |')[0] as { align?: unknown }).align).toEqual(['left', 'right', 'center', null]);
    expect(parse('| a |\n| --- |')[0]).not.toHaveProperty('align');
  });

  // markdown-it drops what lies past its nesting limit; no line of prose may disappear here.
  it('reads past 100 levels of nesting as prose, losing no word', () => {
    expect(plain('>'.repeat(150) + ' deep\n' + '- '.repeat(150) + 'deeper')).toContain('deep');
    expect(plain('- '.repeat(150) + 'deeper')).toContain('deeper');
  });

  it('leaves a pipe in prose alone', () => {
    expect(parse('a | b')).toEqual([p(t('a | b'))]);
  });
});

describe('inlines', () => {
  it('reads strong and emphasis in both spellings', () => {
    expect(inline('**bold** and __bold__')).toEqual([
      { kind: 'strong', children: [t('bold')] }, t(' and '), { kind: 'strong', children: [t('bold')] },
    ]);
    expect(inline('*em* and _em_')).toEqual([
      { kind: 'em', children: [t('em')] }, t(' and '), { kind: 'em', children: [t('em')] },
    ]);
    expect(inline('***both***')).toEqual([
      { kind: 'em', children: [{ kind: 'strong', children: [t('both')] }] },
    ]);
  });

  it('leaves snake_case and a lone asterisk as they are', () => {
    expect(inline('snake_case_name')).toEqual([t('snake_case_name')]);
    expect(inline('a * b')).toEqual([t('a * b')]);
    expect(inline('**unclosed')).toEqual([t('**unclosed')]);
  });

  /**
   * ⚠️ THE PRODUCT'S TWO MARKS, exactly two characters each — `InlineWrapProcessor`
   * refuses one, so "2 = 2" and "a + b" stay arithmetic here as well.
   */
  it('reads the product’s highlight and underline, and strikethrough', () => {
    expect(inline('==hot== and ++under++ and ~~gone~~ and ~one~')).toEqual([
      { kind: 'mark', children: [t('hot')] }, t(' and '),
      { kind: 'u', children: [t('under')] }, t(' and '),
      { kind: 'del', children: [t('gone')] }, t(' and '),
      { kind: 'del', children: [t('one')] },
    ]);
    expect(inline('2 = 2 and a + b')).toEqual([t('2 = 2 and a + b')]);
    expect(inline('~~~three~~~')).toEqual([t('~~~three~~~')]);
  });

  it('keeps a code span verbatim, trimmed of its one space', () => {
    expect(inline('use `**not bold**` here')).toEqual([t('use '), { kind: 'code', text: '**not bold**' }, t(' here')]);
    expect(inline('`` a ` b ``')).toEqual([{ kind: 'code', text: 'a ` b' }]);
    expect(inline('a ` b')).toEqual([t('a ` b')]);
  });

  it('reads a link, with a title or angle brackets, and follows only safe ones', () => {
    expect(inline('[the hall](https://piju.app/x "Title")')).toEqual([
      { kind: 'link', href: 'https://piju.app/x', title: 'Title', children: [t('the hall')] },
    ]);
    expect(inline('[a](<https://x.test/a b>)')).toEqual([
      { kind: 'link', href: 'https://x.test/a b', children: [t('a')] },
    ]);
    expect(inline('[own](/tasks/3)')).toEqual([{ kind: 'link', href: '/tasks/3', children: [t('own')] }]);
    // ⚠️ `allow_unsafe_links: false`, restated: the words stay, the link goes.
    expect(inline('[x](javascript:alert(1))')).toEqual([t('x')]);
    expect(inline('[x](data:text/html,hi)')).toEqual([t('x')]);
    expect(inline('[not a link] (x)')).toEqual([t('[not a link] (x)')]);
  });

  it('reads an image as a link to itself, by its alt text', () => {
    expect(inline('![plan](https://x.test/plan.png)')).toEqual([
      { kind: 'link', href: 'https://x.test/plan.png', children: [t('plan')] },
    ]);
  });

  it('reads autolinks, bare and bracketed, and trims trailing punctuation', () => {
    expect(inline('see <https://piju.app>.')).toEqual([
      t('see '), { kind: 'link', href: 'https://piju.app', children: [t('https://piju.app')] }, t('.'),
    ]);
    expect(inline('at https://piju.app/a, then www.piju.app.')).toEqual([
      t('at '), { kind: 'link', href: 'https://piju.app/a', auto: true, children: [t('https://piju.app/a')] },
      t(', then '), { kind: 'link', href: 'https://www.piju.app', auto: true, children: [t('www.piju.app')] }, t('.'),
    ]);
    expect(inline('(https://x.test/a_(b))')).toEqual([
      t('('), { kind: 'link', href: 'https://x.test/a_(b)', auto: true, children: [t('https://x.test/a_(b)')] }, t(')'),
    ]);
  });

  it('reads an address as mail and a handle as a mention, and never confuses them', () => {
    expect(inline('ask @ada or ada@piju.test')).toEqual([
      t('ask '), { kind: 'mention', text: '@ada' }, t(' or '),
      { kind: 'link', href: 'mailto:ada@piju.test', children: [t('ada@piju.test')] },
    ]);
    expect(inline('@@not @ two')).toEqual([t('@@not @ two')]);
  });

  /**
   * ⚠️ WHAT THE SERVER STRIPS, THE PHONE STRIPS. `html_input: strip` means a
   * `<b>` never reaches a browser; it must not reach a screen here either.
   */
  it('drops raw HTML and decodes entities', () => {
    expect(inline('a <b>bold</b> <img src=x onerror=alert(1)> b')).toEqual([t('a bold  b')]);
    expect(inline('<!-- hidden -->shown')).toEqual([t('shown')]);
    expect(inline('Tom &amp; Jerry &lt;3 &#169; &#x41; &nbsp;&bogus;')).toEqual([t('Tom & Jerry <3 © A \u00a0&bogus;')]);
    expect(inline('2 < 3')).toEqual([t('2 < 3')]);
  });

  it('honours a backslash escape', () => {
    expect(inline('\\*not em\\* and \\[not a link\\](x)')).toEqual([t('*not em* and [not a link](x)')]);
  });
});

describe('link text', () => {
  it('holds no link of its own', () => {
    expect(inline('[https://x.com/a](https://x.com/a)')).toEqual([
      { kind: 'link', href: 'https://x.com/a', children: [{ kind: 'text', text: 'https://x.com/a' }] },
    ]);
    expect(inline('[See www.x.com **or a@b.co**](https://y.com)')).toEqual([
      {
        kind: 'link',
        href: 'https://y.com',
        children: [{ kind: 'text', text: 'See www.x.com ' }, { kind: 'strong', children: [{ kind: 'text', text: 'or a@b.co' }] }],
      },
    ]);
  });
});

describe('link titles', () => {
  it('sit on the link node only when written', () => {
    expect(inline('[t](https://x.com "A &amp; \\"B\\"")', { raw: true })).toEqual([
      { kind: 'link', href: 'https://x.com', title: 'A & "B"', children: [{ kind: 'text', text: 't' }] },
    ]);
    expect(inline('[t](https://x.com)')).toEqual([
      { kind: 'link', href: 'https://x.com', children: [{ kind: 'text', text: 't' }] },
    ]);
  });
});

describe('what an href may be', () => {
  it('follows the web, mail and the phone, plus the product’s own paths', () => {
    expect(safeHref('https://x.test')).toBe('https://x.test');
    expect(safeHref('HTTP://x.test')).toBe('HTTP://x.test');
    expect(safeHref('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(safeHref('tel:+39')).toBe('tel:+39');
    expect(safeHref('www.x.test')).toBe('https://www.x.test');
    expect(safeHref('/tasks/3')).toBe('/tasks/3');
  });

  it('refuses everything else', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('JAVASCRIPT:x')).toBeNull();
    expect(safeHref('data:text/html,x')).toBeNull();
    expect(safeHref('vbscript:x')).toBeNull();
    expect(safeHref('//evil.test')).toBeNull();
    // What the URL parser strips or folds before it reads the address.
    expect(safeHref('java\tscript:alert(1)')).toBeNull();
    expect(safeHref('/\t/evil.test')).toBeNull();
    expect(safeHref('/\\evil.test')).toBeNull();
    expect(safeHref('\x01https://x.test')).toBe('https://x.test');
    expect(safeHref('ftp://x')).toBeNull();
    expect(safeHref('')).toBeNull();
  });
});

describe('the words alone', () => {
  it('flattens a description to one line for a preview', () => {
    expect(plain('# Hall\n\n- **book** it\n- [ ] ask @ada\n\n> soon')).toBe('Hall book it ask @ada soon');
    expect(plain(null)).toBe('');
  });
});


describe('stored person mentions', () => {
  it('keeps stored identities and legacy handles as separate mention nodes', () => {
    expect(inline('<@42> and @ada')).toEqual([
      { kind: 'mention', text: '@person', userId: 42 }, t(' and '), { kind: 'mention', text: '@ada' },
    ]);
    expect(plain('<@999>')).toBe('@person');
  });
  it('keeps code literal while recognizing mentions within emphasis', () => {
    expect(inline('`<@42>` **<@42>**')).toEqual([
      { kind: 'code', text: '<@42>' }, t(' '),
      { kind: 'strong', children: [{ kind: 'mention', text: '@person', userId: 42 }] },
    ]);
  });
});
