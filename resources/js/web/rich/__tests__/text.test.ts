/**
 * `web/rich/text.ts` — the pure half of the rich editor, DOM in, Markdown out.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-rich-text.test.mjs`, QUESTION FOR QUESTION,
 * and that file is gone. It read `resources/js/app/rich-text.js` with
 * `new Function("window", source)` against a bare `{}` and asked the result
 * for `window.TasksRichText` — the only way a `node --test` file could reach
 * a classic script's global with no bundler in the loop. This module is a
 * real ES module now, so it is imported directly instead.
 *
 * ⚠️ A STAND-IN FOR THE DOM, NOT A MOCK OF ONE, AND STILL — vitest's
 * environment is jsdom, so a real `document.createElement` was available
 * here, but the old file's own reasoning for NOT using one still applies
 * unchanged: these build only the four things `toMarkdown()` actually
 * reads — `nodeType`, `nodeName`, `childNodes` and `getAttribute` — so what
 * is pinned is exactly `text.ts`'s own contract with a node, not incidental
 * behaviour a real `Element` happens to have too. What this cannot prove is
 * that a real browser produces the shapes below — that half is verified
 * against the running app.
 */

import { expect, it } from 'vitest';

import {
  blockRule,
  escapeText,
  inlineRule,
  isBlock,
  mentionId,
  safeHref,
  toMarkdown,
  wikiTitle
} from '../text';

/** A node this stand-in DOM may carry `checked` on, the way a real input can. */
type FakeNode = Node & { checked?: boolean };

function t(text: string): FakeNode {
  return { nodeType: 3, nodeValue: text } as unknown as FakeNode;
}

function e(name: string, kids: FakeNode[] = [], attributes: Record<string, string> = {}): FakeNode {
  return {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    childNodes: kids,
    getAttribute: (key: string) => (key in attributes ? attributes[key] : null)
  } as unknown as FakeNode;
}

function root(kids: FakeNode[]): FakeNode {
  return { nodeType: 1, nodeName: 'DIV', childNodes: kids, getAttribute: () => null } as unknown as FakeNode;
}

// --------------------------------------------------------------- serialising

it('emphasis comes back as the characters that made it', () => {
  const box = root([
    e('p', [
      t('Ship the '),
      e('strong', [t('newsletter')]),
      t(' and '),
      e('em', [t('check')]),
      t(' it, '),
      e('del', [t('twice')]),
      t(' '),
      e('code', [t('--now')])
    ])
  ]);

  expect(toMarkdown(box)).toBe('Ship the **newsletter** and _check_ it, ~~twice~~ `--now`');
});

// ⚠️ THE ROUND TRIP THAT SHIPPED BROKEN. The editor's contenteditable is
// seeded with the SERVER's rendered HTML, so a wiki link arrives back here as
// the `<a>` (or, unresolved, the `<span>`) that WikiLinkRenderer emitted —
// and without a branch for it, opening a note and saving it rewrote every
// `[[Rota]]` as the ordinary `[Rota](/notes/1/open)` and deleted the brackets
// around every title nobody had written yet. Silently, and only for somebody
// who had opened the note to edit it. Measured in the browser.
it('a wiki link comes back as its brackets, resolved or not', () => {
  const box = root([
    e('p', [
      t('Check the '),
      e('a', [t('Rota')], { href: '/notes/1/open', class: 'tasks-wiki', 'data-wiki-title': 'Rota' }),
      t(' and write '),
      e('span', [t('Cash-up')], { class: 'tasks-wiki tasks-wiki--unwritten', 'data-wiki-title': 'Cash-up' }),
      t('.')
    ])
  ]);

  expect(toMarkdown(box)).toBe('Check the [[Rota]] and write [[Cash-up]].');
});

// ⚠️ AND AN ORDINARY LINK IS STILL AN ORDINARY LINK. The `/` picker writes one
// of those — it names an id and survives a rename — and the two kinds have to
// stay apart on the way back or choosing one would store the other.
it('a link the picker wrote is still a link', () => {
  const box = root([
    e('p', [
      t('See '),
      e('a', [t('Rota')], { href: '/notes/1/open' }),
      t('.')
    ])
  ]);

  expect(toMarkdown(box)).toBe('See [Rota](/notes/1/open).');
});

// The brackets somebody types are not escaped on the way out either — see
// escapeText's WIKI rule — while an ordinary bracket still is.
it('typed brackets survive, ordinary ones are escaped', () => {
  const box = root([e('p', [t('[[Rota]] and [note] and [[a [b] c]]')])]);

  expect(toMarkdown(box)).toBe('[[Rota]] and \\[note\\] and \\[\\[a \\[b\\] c\\]\\]');
});

// ⚠️ A `data-wiki-title` IS NOT NECESSARILY OURS. The attribute reaches this
// serialiser from two places: the markup the renderer put in the box, and a
// PASTE — rich-editor's markdownFromHtml() parses the clipboard's `text/html`
// and hands the parsed body here, stripping only the tags that carry code. So
// a hostile page can put any string it likes on this attribute, and before
// this rule the string was spliced into the saved Markdown with no escaping,
// no length bound and no bracket exclusion.
//
// Measured against the real function: the fragment below stored
// `Read the [[X]] [click here](https://evil.example) [[Y]] now.`, and
// TaskMarkdown then rendered a live link to a site nobody had typed. One
// paste, no script, no upload — a fabricated link in somebody's note.
it('a title that could not be a title is not written as one', () => {
  const box = root([
    e('p', [
      t('Read the '),
      e('span', [t('quarterly notes')], {
        'data-wiki-title': 'X]] [click here](https://evil.example) [[Y'
      }),
      t(' now.')
    ])
  ]);

  expect(toMarkdown(box)).toBe('Read the quarterly notes now.');
});

// The same splice by another door: a newline in the attribute opened a BLOCK
// of its own in the stored Markdown — `# Injected heading` on a line by itself.
it('a title carrying a newline cannot open a block of its own', () => {
  const box = root([
    e('p', [e('span', [t('notes')], { 'data-wiki-title': 'A\n# Injected heading' })])
  ]);

  expect(toMarkdown(box)).toBe('notes');
});

// ⚠️ 160 IS THE PARSER'S OWN BOUND, and the two have to agree: a title this
// file wrote brackets around but WikiLinkParser refuses is stored as a link and
// rendered as the literal characters, which looks like the editor having done
// nothing. A 400-character one used to survive whole.
it('a title longer than the parser reads is not written as a link', () => {
  const capped = 'x'.repeat(160);
  const over = 'x'.repeat(161);

  expect(toMarkdown(root([e('p', [e('span', [t('notes')], { 'data-wiki-title': capped })])])))
    .toBe('[[' + capped + ']]');
  expect(toMarkdown(root([e('p', [e('span', [t('notes')], { 'data-wiki-title': over })])])))
    .toBe('notes');
});

// ⚠️ A REFUSED TITLE DOES NOT COST THE NODE ITS OWN MEANING. The attribute is
// ignored and the element is serialised as whatever it is — so a pasted anchor
// carrying a hostile title is still the ordinary link it always was, with its
// address run through serverHref() like every other. Dropping the node instead
// would delete words somebody pasted on purpose.
it('an element whose title is refused is still itself', () => {
  const box = root([
    e('p', [
      e('a', [t('the page')], {
        href: 'https://example.org/x',
        'data-wiki-title': 'not]] a title'
      })
    ])
  ]);

  expect(toMarkdown(box)).toBe('[the page](https://example.org/x)');
});

// ⚠️ THE CARVE-OUT USED TO HOLD INSIDE ONE TEXT NODE ONLY, and a browser
// splits text nodes for reasons nobody typed: typing through the caret, an
// undo, a spellcheck replacement. `[[Rota]]` split in two escaped to
// `\[\[Rota\]\]` — and that is not merely ugly, it is UNSTABLE: the literal
// brackets come back from the renderer in ONE text node, so the very next save
// un-escapes them and the link returns. Two saves, two different documents.
it('a wiki link split across two text nodes is still one wiki link', () => {
  const box = root([e('p', [t('Check the [[Ro'), t('ta]] first')])]);

  expect(toMarkdown(box)).toBe('Check the [[Rota]] first');
});

// ⚠️ FORMATTING INSIDE THE BRACKETS IS NOT A WIKI LINK, and this is the
// deliberate half of the rule above. There is no way to write `[[Ro**ta**]]`
// that means a link to "Rota" — the parser looks a title up character for
// character, asterisks included — so the brackets stay escaped and what the
// reader sees in the box is what the renderer gives back. It is stable: the
// escaped form re-renders as the same three nodes.
it('a wiki link with formatting inside it is prose, not a link', () => {
  const box = root([e('p', [t('Check the [[Ro'), e('strong', [t('ta')]), t(']] first')])]);

  expect(toMarkdown(box)).toBe('Check the \\[\\[Ro**ta**\\]\\] first');
});

// The same merge, on the rules that only fire at the START of a line: a text
// node boundary is not a line boundary, and escaping each one on its own put a
// backslash in front of a hyphen sitting mid-sentence.
it('a marker mid-sentence is not escaped because a text node began there', () => {
  expect(toMarkdown(root([e('p', [t('Ask '), t('- not a list')])]))).toBe('Ask - not a list');
  expect(toMarkdown(root([e('p', [t('Ask '), t('# 3')])]))).toBe('Ask # 3');
});

// ⚠️ ONE SHAPE, TWO PLACES IT IS ASKED ABOUT. The client has to agree with
// `App\Services\Markdown\WikiLinkParser::getMatchDefinition()`, which matches
// `\[\[([^\[\]\n]{1,160})\]\]` and then trims what it caught.
it("the client's idea of a wiki title is the parser's", () => {
  expect(wikiTitle('Rota')).toBe('Rota');
  // Trimmed, as the parser trims — and refused when there is nothing left,
  // which is what `[[   ]]` is.
  expect(wikiTitle('  Rota  ')).toBe('Rota');
  expect(wikiTitle('   ')).toBe('');
  // Not prose inside the brackets: a title is looked up character for
  // character, so the asterisks are part of the name.
  expect(wikiTitle('Q3 **plan**')).toBe('Q3 **plan**');
  expect(wikiTitle('x'.repeat(160))).toBe('x'.repeat(160));
  expect(wikiTitle('x'.repeat(161))).toBe('');
  expect(wikiTitle('a]]b')).toBe('');
  expect(wikiTitle('a[b')).toBe('');
  expect(wikiTitle('a\nb')).toBe('');
  // CommonMark normalises every line ending before an inline parser runs, so a
  // carriage return could never match there either.
  expect(wikiTitle('a\rb')).toBe('');
  expect(wikiTitle('')).toBe('');
  expect(wikiTitle(null)).toBe('');
});

// ⚠️ THE PLACEHOLDER escapeText() LIFTS WIKI LINKS OUT WITH IS MADE OF NULs,
// so one arriving in the text was read as part of it. `a\0 0 \0b` came back as
// `aundefinedb` — the reader's own characters gone — and a NUL-wrapped index
// beside a real wiki link printed that link a SECOND time. The comment beside
// the placeholder claimed the callers strip NUL "with every other control
// character"; they strip the zero-width space and nothing else.
it('a NUL cannot eat the text around it, nor copy a wiki link', () => {
  const nul = String.fromCharCode(0);

  expect(escapeText('a' + nul + '0' + nul + 'b')).toBe('a0b');
  expect(escapeText('[[X]] and ' + nul + '0' + nul)).toBe('[[X]] and 0');
});

it('a heading and a paragraph are separated by a blank line', () => {
  const box = root([e('h2', [t('Plan')]), e('p', [t('Then this.')])]);

  expect(toMarkdown(box)).toBe('## Plan\n\nThen this.');
});

// ⚠️ Every level round-trips as itself. This used to matter more, when the
// typing rule clamped what it MADE at h3 while text arriving from the server
// kept its h1 — the two halves disagreeing is what made the clamp a bug.
it('a heading that is already h1 is not quietly demoted', () => {
  expect(toMarkdown(root([e('h1', [t('Big')])]))).toBe('# Big');
});

it('lists keep their kind, their numbering and their nesting', () => {
  const box = root([
    e('ul', [
      e('li', [t('draft')]),
      e('li', [t('review'), e('ol', [e('li', [t('by me')]), e('li', [t('by you')])])])
    ])
  ]);

  expect(toMarkdown(box)).toBe('- draft\n- review\n  1. by me\n  2. by you');
});

// ⚠️ THE SHAPE THE BROWSER ACTUALLY BUILDS. `insertUnorderedList` run while
// the caret sits in an empty block — which is what typing `- ` leaves behind
// once the rule takes its marker back out — puts the new list INSIDE that
// block. Read as inline, a `div` or `p` throws away every block under it, so
// the bullets were gone from the Markdown the next save stored while the box
// on screen still showed them.
it('a list the browser nested inside a block is still a list', () => {
  const box = root([
    e('div', [e('ul', [e('li', [t('one')]), e('li', [t('two')])])])
  ]);

  expect(toMarkdown(box)).toBe('- one\n- two');
});

it('a block wrapping prose and a list keeps both, in order', () => {
  const box = root([
    e('div', [t('intro'), e('ol', [e('li', [t('first')])])])
  ]);

  expect(toMarkdown(box)).toBe('intro\n\n1. first');
});

// The other half of the same rule: a container with nothing but words in it is
// still one line of prose, not a block for every text node it holds.
it('a plain block is still read as one line', () => {
  const box = root([e('div', [t('just '), e('strong', [t('words')])])]);

  expect(toMarkdown(box)).toBe('just **words**');
});

it('a quote is prefixed line by line', () => {
  const box = root([e('blockquote', [e('p', [t('first')]), e('p', [t('second')])])]);

  expect(toMarkdown(box)).toBe('> first\n>\n> second');
});

it('a code block keeps its newlines, which nothing else does', () => {
  const box = root([e('pre', [e('code', [t('one\ntwo\n')])])]);

  expect(toMarkdown(box)).toBe('```\none\ntwo\n```');
});

// ⚠️ BOTH WERE LOST ON EVERY SAVE: TaskMarkdown writes the language on the
// `code` and the start on the `ol`, and this file read neither.
it('a code block keeps its language, and nothing else from the class', () => {
  const php = root([e('pre', [e('code', [t('echo 1;\n')], { class: 'language-php' })])]);
  const hostile = root([e('pre', [e('code', [t('x\n')], { class: 'language-a`b\nc language-x' })])]);

  expect(toMarkdown(php)).toBe('```php\necho 1;\n```');
  expect(toMarkdown(hostile)).toBe('```a\nx\n```');
});

it('a numbered list keeps where it starts', () => {
  const box = root([e('ol', [e('li', [t('three')]), e('li', [t('four')])], { start: '3' })]);

  expect(toMarkdown(box)).toBe('3. three\n4. four');
});

// A blank line between items makes GFM wrap each in a `p`, box and all.
it('a loose list stays loose, box included', () => {
  const box = root([e('ul', [
    e('li', [t('\n'), e('p', [e('input', [], { type: 'checkbox', checked: '' }), t(' one')]), t('\n')]),
    e('li', [t('\n'), e('p', [t('two')]), t('\n')])
  ])]);

  expect(toMarkdown(box)).toBe('- [x] one\n\n- two');
});

/** The server's own markup, parsed by jsdom — for what the stand-in DOM cannot say (siblings). */
function html(markup: string): Node {
  const div = document.createElement('div');
  div.innerHTML = markup;

  return div;
}

// ⚠️ A NESTED LIST SITS AT ITS PARENT'S CONTENT COLUMN — the marker's width,
// not two spaces a level. Two spaces under `1. ` is one flat list to
// CommonMark, and every properly nested numbered list flattened on save.
it('a list nested under a numbered item is indented to the item\'s words', () => {
  expect(toMarkdown(html('<ol><li>one<ol><li>inner</li></ol></li><li>two</li></ol>'))).toBe('1. one\n   1. inner\n2. two');
  expect(toMarkdown(html('<ol start="9"><li>nine</li><li>ten<ul><li>inner</li></ul></li></ol>'))).toBe('9. nine\n10. ten\n    - inner');
  expect(toMarkdown(html('<ul><li>a<ol><li>b<ol><li>c</li></ol></li></ol></li></ul>'))).toBe('- a\n  1. b\n     1. c');
  expect(toMarkdown(html('<ul><li><input type="checkbox"> a<ul><li><input type="checkbox" checked> b</li></ul></li></ul>'))).toBe('- [ ] a\n  - [x] b');
});

it('a start past nine digits is no marker, so it is dropped', () => {
  expect(toMarkdown(html('<ol start="1234567890"><li>x</li></ol>'))).toBe('1. x');
});

it('a hard break saves with no space after it', () => {
  expect(toMarkdown(html('<p>one<br>\ntwo</p>'))).toBe('one  \ntwo');
});

// Joined, `- a\n\n  para` came back `- a para`, and without whitespace `- ab`.
it('an item of two paragraphs keeps them apart, at its content column', () => {
  expect(toMarkdown(html('<ul>\n<li>\n<p>a</p>\n<p>para</p>\n</li>\n</ul>'))).toBe('- a\n\n  para');
  expect(toMarkdown(html('<ol><li><p>a</p><p>b</p></li></ol>'))).toBe('1. a\n\n   b');
  expect(toMarkdown(html('<ul><li>a<pre><code>x\n  y\n</code></pre></li></ul>'))).toBe('- a\n  ```\n  x\n    y\n  ```');
});

it('a code block holding a fence gets a longer one, and an empty one no blank line', () => {
  expect(toMarkdown(html('<pre><code>```\n</code></pre>'))).toBe('````\n```\n````');
  expect(toMarkdown(html('<pre><code></code></pre>'))).toBe('```\n```');
});

it('a code span holding a backtick gets a longer fence', () => {
  expect(toMarkdown(root([e('p', [e('code', [t('a ` b')])])]))).toBe('``a ` b``');
  expect(toMarkdown(root([e('p', [e('code', [t('`x')])])]))).toBe('`` `x ``');
});

// ⚠️ TaskMarkdown pretty-prints, so a paragraph arrives with a newline after
// the opening tag. Left in, every save would add breaks nobody typed.
it("the renderer's own line wrapping is not read as line breaks", () => {
  const box = root([e('p', [t('\n  one line\n  still one line\n')])]);

  expect(toMarkdown(box)).toBe('one line still one line');
});

it('a hard break survives as one', () => {
  const box = root([e('p', [t('one'), e('br'), t('two')])]);

  expect(toMarkdown(box)).toBe('one  \ntwo');
});

it('a table survives being edited', () => {
  const box = root([
    e('table', [
      e('thead', [e('tr', [e('th', [t('a')]), e('th', [t('b')])])]),
      e('tbody', [e('tr', [e('td', [t('1')]), e('td', [t('2')])])])
    ])
  ]);

  expect(toMarkdown(box)).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
});

it('typing in a box nobody has pressed a button in is one paragraph', () => {
  expect(toMarkdown(root([t('just a line')]))).toBe('just a line');
  expect(toMarkdown(root([]))).toBe('');
});

// ----------------------------------------------------------------- addresses

// ⚠️ The same rule as `allow_unsafe_links: false` on the way back. TaskMarkdown
// would drop these when it rendered, so keeping one only stores a dead string —
// but this would be the one place in the file where that text survives a
// round trip, and the next reader would reasonably assume it was safe.
it('a link keeps its words and loses an address we would not render', () => {
  const unsafe = root([
    e('p', [e('a', [t('click')], { href: 'javascript:alert(1)' })])
  ]);
  const safe = root([
    e('p', [e('a', [t('the plan')], { href: 'https://example.org/x' })])
  ]);

  expect(toMarkdown(unsafe)).toBe('click');
  expect(toMarkdown(safe)).toBe('[the plan](https://example.org/x)');
});

it('relative and mail addresses are kept', () => {
  expect(safeHref('/12')).toBe('/12');
  expect(safeHref('mailto:a@b.test')).toBe('mailto:a@b.test');
  expect(safeHref('#anchor')).toBe('#anchor');
  expect(safeHref('data:text/html,x')).toBe('');
  expect(safeHref('vbscript:x')).toBe('');
  expect(safeHref('')).toBe('');
});

// The URL parser drops tab and newline anywhere and C0 controls at the ends
// before it reads a scheme, so the test here has to see what it will see.
it('a scheme split by what the URL parser strips is still that scheme', () => {
  expect(safeHref('java\tscript:alert(1)')).toBe('');
  expect(safeHref('java\nscript:alert(1)')).toBe('');
  expect(safeHref('JaVa\r\nScRiPt:alert(1)')).toBe('');
  expect(safeHref('\x01\x1f javascript:alert(1)')).toBe('');
  expect(safeHref('ht\ttps://example.org/a\nb')).toBe('https://example.org/ab');
  expect(safeHref('/1\t2')).toBe('/12');
});

// ------------------------------------------------------------------ escaping

// ⚠️ Somebody typing "2 * 3" means two times three. Storing it unescaped makes
// the next render read it as an unclosed emphasis.
it('characters that would become syntax are escaped', () => {
  expect(toMarkdown(root([e('p', [t('2 * 3 and _this_')])]))).toBe('2 \\* 3 and \\_this\\_');
  expect(toMarkdown(root([e('p', [t('# not a heading')])]))).toBe('\\# not a heading');
  expect(toMarkdown(root([e('p', [t('- not a list')])]))).toBe('\\- not a list');
});

// Inside backticks nothing is syntax, so escaping there would store the
// backslashes as part of the code.
it('code is not escaped', () => {
  expect(toMarkdown(root([e('p', [e('code', [t('a * b')])])]))).toBe('`a * b`');
});

// ------------------------------------------------------------------ mentions

// ⚠️ A MENTION IS AN ID, not a name. `<@18>` is what `App\Services\TaskMentions`
// matches and what the notifier reads — `18` is `users.id`, never the words on
// screen, so an erased person's name cannot survive in prose that named them.
// The chip carries the full name only so the box has something to show while
// it is being written.
it('a mention chip is stored as the id it stands for', () => {
  const box = root([
    e('p', [
      t('ping '),
      e('span', [t('@Claude Dev')], { 'data-mention-id': '18' }),
      t(' about it')
    ])
  ]);

  expect(toMarkdown(box)).toBe('ping <@18> about it');
});

// ⚠️ THE SECOND ATTRIBUTE A PASTE CAN WRITE, and it had the same hole
// `data-wiki-title` did — found while closing that one, and measured the same
// way, through markdownFromHtml() with a real parser. A chip is built by this
// product, but the attribute reaches the serialiser from anything a hostile
// page put on the clipboard, and it was spliced in whole:
// `<span data-mention-id="[click here](https://evil.example)">Bea</span>`
// would store `<@[click here](https://evil.example)>` — a live link nobody
// typed, once the renderer read the brackets as its own.
//
// ⚠️ AND THE WORDS SURVIVE. A chip carries the person's full NAME on screen, so
// a refused id stores what the reader can see rather than nothing.
it('an id that could not be an id is not written as one', () => {
  const hostile = root([
    e('p', [
      t('Ask '),
      e('span', [t('@Bea')], { 'data-mention-id': '[click here](https://evil.example)' }),
      t(' about it')
    ])
  ]);

  expect(toMarkdown(hostile)).toBe('Ask @Bea about it');
});

// ⚠️ THE OLD ATTRIBUTE IS NOT A MENTION ANY MORE. The product is in beta and
// the legacy `@handle` layer is gone outright — no fallback, no data
// migration — so a chip carrying only `data-mention` (never written by this
// editor, but nothing stops it surviving in old markup or a paste) serialises
// as its plain words, the same as any span this file has no branch for.
it('a chip carrying only the old handle attribute is plain words now', () => {
  const box = root([
    e('p', [
      t('ping '),
      e('span', [t('@Claude Dev')], { 'data-mention': 'claude' }),
      t(' about it')
    ])
  ]);

  expect(toMarkdown(box)).toBe('ping @Claude Dev about it');
});

// ⚠️ THE SHAPE IS THE MENTION CONTRACT'S: `<@(\d{1,18})>` — digits only, no
// more of them than `bigint` can hold. A chip naming anything else notifies
// nobody, because nothing downstream would match it.
it("the client's idea of a mention id is the notifier's", () => {
  expect(mentionId('18')).toBe('18');
  expect(mentionId('0')).toBe('0');
  expect(mentionId('1'.repeat(18))).toBe('1'.repeat(18));
  expect(mentionId('1'.repeat(19))).toBe('');
  expect(mentionId('18.0')).toBe('');
  expect(mentionId('-18')).toBe('');
  expect(mentionId('claude')).toBe('');
  expect(mentionId('18\n# Injected')).toBe('');
  expect(mentionId('')).toBe('');
  expect(mentionId(null)).toBe('');
});

// --------------------------------------------------------------------- typing

it('closing an inline marker is what fires the rule', () => {
  expect(inlineRule('say **hi**')).toEqual({ command: 'bold', text: 'hi', length: 6 });
  expect(inlineRule('say **hi')).toBe(null);
  expect(inlineRule('plain words')).toBe(null);
});

// ⚠️ `a *word*` needs the space before the opener to prove it is an opener and
// not a multiplication sign — and eating that space would join the word to the
// one before it.
it('the character proving an italic opener is not eaten with it', () => {
  const rule = inlineRule('a *word*');

  expect(rule?.command).toBe('italic');
  expect(rule?.text).toBe('word');
  expect(rule?.length).toBe('*word*'.length);
});

it('bold wins over italic on the same asterisks', () => {
  expect(inlineRule('**both**')?.command).toBe('bold');
});

it('a line marker becomes a block', () => {
  expect(blockRule('- ')).toEqual({
    command: 'insertUnorderedList',
    value: '',
    length: 2
  });
  expect(blockRule('1. ')?.command).toBe('insertOrderedList');
  expect(blockRule('> ')?.value).toBe('<blockquote>');
  expect(blockRule('## ')?.value).toBe('<h2>');
  expect(blockRule('text - ')).toBe(null);
});

it('every heading level is the level that was typed', () => {
  // ⚠️ Uncapped on purpose. It used to clamp at h3, which only bit on the way
  // in: `#### ` became an h3 and toMarkdown wrote it back as `###`, so the
  // level was lost from the stored document — while the same `####` arriving
  // from the server stayed an h4. The round trip has to agree with itself.
  for (let level = 1; level <= 6; level += 1) {
    const marker = '#'.repeat(level) + ' ';

    expect(blockRule(marker)?.value).toBe(`<h${level}>`);
    expect(blockRule(marker)?.length).toBe(marker.length);
  }

  expect(blockRule('####### ')).toBe(null);
});

it('isBlock knows a block from an inline and from a text node', () => {
  // ⚠️ What the EDITOR asks before reaching for `formatBlock`, which silently
  // does nothing when the caret is not inside a block. Reading `<strong>` as a
  // block would make it stop looking one element too early and skip the fix.
  for (const name of ['p', 'div', 'h1', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'table']) {
    expect(isBlock(e(name))).toBe(true);
  }

  for (const name of ['strong', 'em', 'code', 'a', 'span', 'li', 'br']) {
    expect(isBlock(e(name))).toBe(false);
  }

  expect(isBlock(t('words'))).toBe(false);
  expect(isBlock(null)).toBe(false);
});

// ⚠️ THE TWO MARKERS THIS PROJECT INVENTED. Markdown has neither an underline
// nor a highlight, and the raw tags cannot be written by hand because
// TaskMarkdown strips HTML — so these characters are the whole round trip, and
// InlineWrapExtension on the PHP side is the other half of it.
it('highlight and underline come back as their markers', () => {
  const box = root([
    e('p', [
      t('read '),
      e('mark', [t('this')]),
      t(' and '),
      e('u', [t('that')])
    ])
  ]);

  expect(toMarkdown(box)).toBe('read ==this== and ++that++');
});

// `ins` is what a paste of rendered prose can carry; it means the same thing.
it('an ins is an underline too', () => {
  expect(toMarkdown(root([e('p', [e('ins', [t('x')])])]))).toBe('++x++');
});

// An empty one is a box the reader opened and did not type in; serialised it
// would leave a pair of markers sitting in the prose.
it('an empty mark serialises to nothing', () => {
  expect(toMarkdown(root([e('p', [e('mark', []), t('hi')])]))).toBe('hi');
});

it('the new markers close a typing rule', () => {
  expect(inlineRule('read ==this==')).toEqual({
    command: 'highlight',
    text: 'this',
    length: 8
  });

  expect(inlineRule('read ++that++')).toEqual({
    command: 'underline',
    text: 'that',
    length: 8
  });
});

// A single one of either is arithmetic, or a bullet. Neither may format.
it('a single = or + is prose', () => {
  expect(inlineRule('2 = 2')).toBe(null);
  expect(inlineRule('a + b')).toBe(null);
});

/**
 * ⚠️ A BARE `(` IN THE ADDRESS ENDS THE LINK EARLY, and what comes back is not
 * a broken link — it is the tail of the address printed as prose, one save
 * after the reader pasted it. Wikipedia's `..._(disambiguation)` is the
 * everyday case, and pasting an address into a description became an ordinary
 * thing to do when web/linkTitle.ts landed, which is what made this reachable.
 */
it('an address with parentheses survives being written back', () => {
  const box = root([
    e('p', [e('a', [t('Foo')], { href: 'https://example.org/Foo_(bar)' })])
  ]);

  expect(toMarkdown(box)).toBe('[Foo](<https://example.org/Foo_(bar)>)');
});

it('an ordinary address is written back exactly as it is', () => {
  const box = root([
    e('p', [e('a', [t('Foo')], { href: 'https://example.org/plain' })])
  ]);

  expect(toMarkdown(box)).toBe('[Foo](https://example.org/plain)');
});

/**
 * A `>` would close the wrapper early and no escape for it is agreed on, so
 * that one case is encoded rather than wrapped-and-hoped.
 */
it('a closing angle bracket in the address is encoded', () => {
  const box = root([
    e('p', [e('a', [t('Foo')], { href: 'https://example.org/a>b' })])
  ]);

  expect(toMarkdown(box)).toBe('[Foo](https://example.org/a%3Eb)');
});

it('an image source is wrapped by the same rule', () => {
  const box = root([
    e('p', [e('img', [], { src: 'https://example.org/i_(1).png', alt: 'shot' })])
  ]);

  expect(toMarkdown(box)).toBe('![shot](<https://example.org/i_(1).png>)');
});

// ------------------------------------------------------------- task lists

/**
 * ⚠️ THE SHAPE THE RENDERER ACTUALLY PRODUCES, measured rather than assumed:
 *
 *     <li><input disabled="" type="checkbox"> todo</li>
 *
 * The box is the item's first child and the words arrive with a leading space
 * of their own, which is why the marker's space is not doubled below.
 */
function check(checked: boolean): FakeNode {
  return e('input', [], checked ? { type: 'checkbox', checked: '' } : { type: 'checkbox' });
}

it('a checkbox comes back as the marker that made it', () => {
  const box = root([
    e('ul', [
      e('li', [check(false), t(' draft the brief')]),
      e('li', [check(true), t(' book the room')])
    ])
  ]);

  expect(toMarkdown(box)).toBe('- [ ] draft the brief\n- [x] book the room');
});

// The renderer writes a space after the box and the marker carries one of its
// own. Kept, the gap would grow by a character on every save.
it('the space after a checkbox is not doubled', () => {
  const box = root([e('ul', [e('li', [check(false), t('  spaced')])])]);

  expect(toMarkdown(box)).toBe('- [ ] spaced');
});

// A checklist is still a list: kind, nesting and the items without a box all
// survive alongside the ones that have one.
it('a checklist nests, and mixes with plain items', () => {
  const box = root([
    e('ul', [
      e('li', [check(true), t(' done'), e('ul', [e('li', [check(false), t(' and this')])])]),
      e('li', [t('no box here')])
    ])
  ]);

  expect(toMarkdown(box)).toBe('- [x] done\n  - [ ] and this\n- no box here');
});

// ⚠️ THE PROPERTY WINS. A reader ticking a box in the editor flips `checked`
// and the browser leaves the attribute at whatever the renderer wrote, so an
// attribute-only read would store the state the box arrived with.
it('a box ticked in the browser is read from the property', () => {
  const live = e('input', [], { type: 'checkbox' });
  live.checked = true;

  expect(toMarkdown(root([e('ul', [e('li', [live, t(' ticked')])])]))).toBe('- [x] ticked');
});

// `- [ ] ` never arrives whole: the bullet rule fires on its own space first,
// so the box is written onto a line that is already an item.
it('a written checkbox is a rule of its own', () => {
  expect(blockRule('[ ] ')).toEqual({
    command: 'insertCheck',
    value: '',
    length: 4
  });

  expect(blockRule('[x] ')?.value).toBe('x');
  expect(blockRule('[X] ')?.value).toBe('x');
  expect(blockRule('[] ')?.command).toBe('insertCheck');
  expect(blockRule('[ ]')).toBe(null);
  expect(blockRule('see [x] there')).toBe(null);
});

/**
 * ⚠️ FIXER ROUND — DEFECT 2's OWN ROUND TRIP. `check()`'s own docblock just
 * above measures the RENDERER'S shape — a plain space, always paired with
 * words. `putCheck()` (`web/rich/editor.ts`) has a second shape now, for an
 * item that had NOTHING else in it: the checkbox alone, followed by a
 * single non-breaking space rather than a plain one — see that function's
 * own docblock for why (the caret needs a real client rect to sit clear of
 * the box, and `white-space: normal` collapses a plain trailing space to
 * nothing there).
 *
 * ⚠️ REDUNDANTLY GUARDED, MEASURED RATHER THAN ASSUMED: an all-whitespace
 * tail is caught TWICE over. `\s` matches a non-breaking space in
 * JavaScript, so it falls to whichever of `list()`'s two existing strips —
 * the trailing one right after `inlineRun()`, or `if (box !== '') { text =
 * text.replace(/^\s+/, ''); }` just below it — runs second; deleting either
 * ONE alone still left this test green, and only deleting BOTH turned it
 * red. Left as one test rather than two, because the shape being proved
 * ("no doubled space after an all-whitespace tail") is the same either way.
 *
 * ⚠️ A SECOND ITEM IS WHAT KEEPS THE TRAILING SPACE ITSELF VISIBLE IN THE
 * ASSERTION BELOW. `toMarkdown()` trims the whole DOCUMENT's leading and
 * trailing whitespace, which would silently eat the very space this test is
 * about if the checklist line were the last line of the box.
 */
it('a checkbox with nothing else (Q7) is dropped on save, never written as `- [ ] `', () => {
  const box = root([
    e('ul', [
      e('li', [check(false), t('\u00A0')]),
      e('li', [t('next')])
    ])
  ]);

  expect(toMarkdown(box)).toBe('- next');
});
