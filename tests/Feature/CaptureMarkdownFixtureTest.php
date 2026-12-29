<?php

namespace Tests\Feature;

use App\Contracts\WikiLinkResolver;
use App\Services\MentionNames;
use App\Services\NoteWikiLinks;
use App\Services\TaskMarkdown;
use Tests\TestCase;

/**
 * What `TaskMarkdown` renders, for `packages/core/prose/html.ts` to match.
 *
 * ⚠️ IT ASSERTS WITHOUT THE VARIABLE, AND ONLY WRITES WITH IT. The client
 * renderer is judged against this file by two suites (`html.test.ts` byte for
 * byte, `parity.test.ts` through the editor's own serialiser), so a change to
 * `TaskMarkdown` that nobody re-captured would leave both passing against a
 * server that no longer exists. Skipping, as `CaptureWireFixturesTest` does,
 * would let exactly that through.
 *
 * ```bash
 * PIJU_MARKDOWN_FIXTURE=1 PIJU_TEST_SUFFIX=md php vendor/bin/phpunit tests/Feature/CaptureMarkdownFixtureTest.php
 * ```
 *
 * Each case says whether the client must match byte for byte (`exact`, under
 * `hrefs: 'server'` — the web's and every editor seed's context), and,
 * if the round trip itself is excused, why (`exempt`). An exemption is only
 * for a construct GFM handles that `parse.ts` does not read, and never for
 * something the toolbar, the `/` menu or a paste of the editor's own markup
 * writes.
 */
final class CaptureMarkdownFixtureTest extends TestCase
{
    private const PATH = 'packages/core/prose/fixtures/markdown.json';

    /** Corpora whose cases live in the file itself; see the second test. */
    private const CORPORA = ['packages/core/prose/fixtures/spec.json', 'packages/core/prose/fixtures/fuzz.json'];

    /** Ids a mention may resolve to. 7 is somebody the reader may not name. */
    private const PEOPLE = [18 => 'Nika Anglani', 21 => 'Bea <b>& "Co"</b>'];

    /** The board's notes, by title. */
    private const NOTES = ['Rota' => 3, 'Cash-up plan' => 12];

    /**
     * `[name, markdown, options]`; options are `wiki` (a resolver is passed),
     * `exact` (default true) and `exempt` (the reason, or absent).
     *
     * @return array<int, array{0: string, 1: string, 2?: array<string, mixed>}>
     */
    private static function corpus(): array
    {
        $wiki = ['wiki' => true];

        return [
            // What the toolbar and the typing rules write.
            ['paragraph', 'Ship the newsletter.'],
            ['paragraphs', "One.\n\nTwo."],
            ['soft break', "one\ntwo"],
            ['hard break', "one  \ntwo"],
            ['emphasis', 'Ship the **newsletter** and _check_ it, ~~twice~~ `--now`'],
            ['star italic', 'a *word* here'],
            ['marks', 'a ==highlight== and ++underline++'],
            ['nested emphasis', '**bold _and italic_** then _it **in**_'],
            ['headings', "# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six"],
            ['bullets', "- one\n- two\n- three"],
            ['numbered', "1. one\n2. two"],
            ['numbered from three', "3. three\n4. four"],
            ['nested bullets', "- one\n  - inner\n  - inner two\n- two"],
            // Nested at the parent's content column: three spaces under `1. `, four under `10. `.
            ['nested numbered', "1. one\n   1. inner\n2. two"],
            ['nested bullets under ten', "9. nine\n10. ten\n    - inner"],
            ['nested numbered under bullets', "- a\n  1. b\n     1. c"],
            // Two spaces under `1. ` do NOT nest: one flat list, as CommonMark reads it.
            ['numbered two spaces in stays flat', "1. one\n  1. inner\n2. two"],
            ['item of two paragraphs', "- a\n\n  para"],
            ['checklist', "- [ ] open\n- [x] done"],
            ['nested checklist', "- [ ] parent\n  - [x] child\n  - [ ] other\n- [ ] next"],
            ['quote', '> quoted words'],
            ['quote two paragraphs', "> one\n>\n> two"],
            ['quote with list', "> - a\n> - b"],
            ['fence', "```\nconst a = 1;\nif (a < 2) {}\n```"],
            ['fence with language', "```php\necho '<b>';\n```"],
            ['fence empty', "```\n```"],
            ['fence with tab', "```\na\tb\n```"],
            ['fence with leading tab', "```\n\tindented\n```"],
            ['fence holding a fence', "~~~\n```\n~~~"],
            // A tab after a marker still opens the block.
            ['tab after bullet', "-\tone\n-\ttwo"],
            ['tab after star', "*\tstar"],
            ['tab after number', "1.\tone"],
            ['tab after quote', ">\tquote"],
            ['tab after box', "- [ ]\tbox"],
            // league's box needs words in its paragraph, and no gap after it.
            ['box with no words', "- [ ]\n- [x] y"],
            ['box with no gap', "- [ ]x"],
            ['box over a continuation line', "- [x]\n  more"],
            ['indented code', "    code line\n    second"],
            ['rule', "above\n\n---\n\nbelow"],
            ['table header only', "| a | b |\n| --- | --- |"],
            ['table aligned', "| a | b | c |\n| :-- | --: | :-: |\n| 1 | 2 | 3 |"],
            ['table', "| a | b |\n| --- | --- |\n| 1 | **2** |\n| x \\| y | |"],
            ['link', '[the plan](https://example.org/x)'],
            ['link with query', '[q](https://example.org/?a=1&b=2)'],
            ['link with title', '[t](https://example.org/x "The title")'],
            ['link with space', '[s](<https://example.org/a b>)'],
            ['link with parens', '[w](<https://en.wikipedia.org/wiki/X_(y)>)'],
            ['link unicode', '[u](https://example.org/caffè)'],
            ['link formatted words', '[**bold** words](https://example.org)'],
            ['mailto', '[mail](mailto:a@b.test)'],
            ['tel', '[call](tel:+441234)'],
            ['task link', 'see [Order stock](/items/12/open)'],
            ['note link', 'see [Rota](/notes/3/open)'],
            ['image', '![shot.png](/attachments/5/preview)'],
            ['image no alt', '![](/attachments/5/preview)'],
            ['image in text', 'before ![a b](/attachments/6/preview) after'],
            ['mention', 'ask <@18> today'],
            ['mention unknown', 'ask <@7>'],
            ['mention escaped name', 'ask <@21>'],
            ['mention in code', '`<@18>`'],
            ['mention in heading', '## <@18>'],
            ['mention too long', 'ask <@1234567890123456789>'],
            ['mention in alt', '![<@18>](/attachments/5/preview)'],
            ['mention in alt beside typed tokens', '![\\<@18> is <@18>, \\\\ <@7>](/attachments/5/preview)'],
            ['wiki', 'see [[Rota]]', $wiki],
            ['wiki folded', 'see [[  cash-UP   plan ]]', $wiki],
            ['wiki unwritten', 'see [[Not yet]]', $wiki],
            ['wiki no resolver', 'see [[Rota]]'],
            ['wiki empty', 'see [[ ]]', $wiki],
            ['wiki with markup', '[[Q3 **plan**]]', $wiki],
            ['escapes', '2 \\* 3 and \\[note\\] and snake_case and \\# hash'],
            ['literal characters', 'a < b & c > d "quoted" \'single\''],
            ['emoji', 'done 🎉 ✅'],
            ['code span with backticks', '`` a ` b ``'],

            // Hrefs the server keeps and a native save must keep too.
            ['href relative', '[a](docs/x)'],
            ['href anchor', '[a](#x)'],
            ['href protocol relative', '[a](//h/p)'],
            ['href www', '[a](www.x.com)'],
            // Kept by the server, refused by the editor's (tap) rule: exact under `hrefs: 'server'`, which every editor seed passes.
            ['href ftp', '[a](ftp://x)'],
            ['href query only', '[a](?q=1)'],
            // A backslash escapes punctuation only.
            ['href backslash', '[x](https://x.test/a\\b)'],
            ['href escaped backslash', '[x](a\\\\b)'],
            ['image src backslash', '![x](/p\\q)'],
            // Only ASCII whitespace ends a destination.
            ['href line separator', "[x](https://x.test/\u{2028})"],
            ['href leading nbsp', "[x](\u{00A0}javascript:alert(1))"],
            ['leading nbsp kept', "\u{00A0}lead"],
            // Reference links, resolved as the server resolves them.
            ['reference full', "[x][ref]\n\n[ref]: https://x.test"],
            ['reference collapsed and shortcut', "[Ref][] and [ref]\n\n[REF]: <https://x.test/a b> \"T\""],
            ['reference image', "![alt][pic]\n\n[pic]: /attachments/5/preview"],
            ['reference undefined', '[x][nope] and [y]'],
            // Angle autolinks of every scheme, and a bare address.
            ['autolink angle email', '<a@b.test>'],
            ['autolink angle mailto', '<mailto:a@b.test>'],
            ['autolink angle ftp', '<ftp://x.test/a>'],
            ['autolink angle irc', '<irc://x>'],

            // Hrefs and markup the server refuses.
            ['xss javascript', '[x](javascript:alert(1))'],
            ['xss javascript upper', '[x](JavaScript:alert(1))'],
            ['xss vbscript', '[x](vbscript:msgbox)'],
            ['xss data', '[x](data:text/html,<b>x</b>)'],
            ['xss file', '[x](file:///etc/passwd)'],
            ['xss tab', "[x](<java\tscript:alert(1)>)"],
            ['xss control', "[x](\x01javascript:alert(1))"],
            ['xss image javascript', '![x](javascript:alert(1))'],
            ['xss autolink javascript', '<javascript:alert(1)>'],
            ['xss entity colon', '[x](javascript&colon;alert(1))'],
            ['xss entity decimal', '[x](javascript&#58;alert(1))'],
            ['xss entity leading', '[x](&#106;avascript:alert(1))'],
            // Kept by the server, refused by the tap rule: exact under `hrefs: 'server'`.
            ['xss image data png', '![x](data:image/png;base64,AAAA)'],
            ['xss quote in href', '[x](https://x.test/"onmouseover="alert(1))'],
            ['xss quote in title', '[x](https://x.test "a\" onmouseover=\"b")'],
            ['xss quote in alt', '![a"b<c>](/attachments/1/preview)'],
            ['xss inline tag', 'a <img src=x onerror=alert(1)> b <b>bold</b>'],
            ['xss wiki title', '[[<img src=x onerror=alert(1)>]]', $wiki],
            ['xss html block', "<script>alert(1)</script>\n\nafter", [
                'exact' => false,
                'exempt' => 'GFM drops a whole HTML block; parse.ts reads it as a paragraph and drops only its tags.',
            ]],
            ['xss html div block', "<div onclick=\"x\">\ninside\n</div>", [
                'exact' => false,
                'exempt' => 'GFM drops a whole HTML block; parse.ts reads it as a paragraph and drops only its tags.',
            ]],

            // What GFM does and parse.ts does not.
            ['entity', 'a &copy; b &amp; c &#169; &nbsp;'],
            ['entity unknown', 'a &bogus; b'],
            ['entity rare', 'I &hearts; it'],
            ['entity outside the table', 'a &bigstar; b', [
                'exact' => false,
                'exempt' => 'GFM decodes all 2,125 HTML5 names; parse.ts knows 261 (its NAMED table) and shows the rest as typed, losing no text.',
            ]],
            ['autolink angle', '<https://example.org/x>'],
            ['autolink bare', 'see https://example.org/x.'],
            ['autolink www', 'see www.example.org today'],
            ['autolink email', 'mail ada@piju.test now'],
            // GFM's bare URLs, as league's UrlAutolinkParser reads them: its host and path grammar, then its three trims.
            ['autolink entity after', 'see www.x.test&hellip; now'],
            ['autolink entity in path', 'http://x.test/a&amp;b&hellip;'],
            ['autolink pluses after the host', 'www.x.test++ and b'],
            ['autolink paren after the host', 'http://x.test(/u)'],
            ['autolink star after the host', 'http://x.test*a*'],
            ['autolink star in the path', '*http://x.test/a*b*'],
            ['autolink unbalanced parens', '(see http://x.test/a_(b)))'],
            ['autolink ftp', 'get ftp://x.test/a here'],
            ['autolink unicode path', 'http://x.test/caffè'],
            ['autolink upper case', 'WWW.X.TEST and HTTP://X.TEST/A'],
            ['autolink credentials, port, query, fragment', 'http://user:pw@x.test:8080/p?q=[1]#f'],
            ['autolink after a bracket', '[www.x.test'],
            ['autolink after a no-break space', "a\u{00A0}www.x.test"],
            ['loose list', "- one\n\n- two"],
            ['loose checklist', "- [ ] one\n\n- [x] two"],
            ['loose numbered from five', "5. five\n\n6. six"],
            ['ordered sublist from three after an item\'s words', "- x\n\n  3. y\n  4. z"],

            // Bugs the CommonMark spec corpus found.
            ['href emoji', '[a](https://x.test/🙂)'],
            ['link empty destination', '[x]() and []()'],
            ['emphasis flanked by a symbol', "*\$*alpha.\n\n*£*bravo.\n\n*€*charlie."],

            // Nesting past markdown-it's maxNesting: a RangeError on the web before the cap.
            ['links nested 150 deep', str_repeat('[a ', 150) . str_repeat('](/u)', 150)],
            ['destination past 32 parentheses', str_repeat('[a](', 150) . '/u' . str_repeat(')', 150)],
            ['emphasis nested 150 deep', str_repeat('*a ', 150) . 'b' . str_repeat(' c*', 150), [
                'exact' => false,
                'exempt' => 'past 100 levels parse.ts leaves the outer runs as their characters (markdown-it\'s maxNesting), or the renderers recurse out of stack; league nests without limit.',
            ]],
            // A blank line inside an item is empty to league, however indented.
            ['blank line in indented code in an item', "- a\n\n      x\n        \n      y"],
            ['blank line in a fence in an item', "- a\n\n  ```\n  x\n      \n  y\n  ```"],

            // Lists and quotes: markdown-it's block layer, ported into parse.ts.
            // Minimal repros from a differential fuzz (2026-10-04-markdown-one-renderer.md §9, Port B).
            // Boxes counted in the trimmed document, as the server counts them.
            ['box under four spaces', "    - [x]a"],
            ['box under a tab', "\t- [ ]a"],
            ['box after indented prose', "    a\n3. [x]a"],
            ['box after a quote', ">a\n3. [ ]a"],
            ['box then a marker', "- [x]- [ ]a"],
            ['box then a bullet in a numbered item', "1. [ ]- [x]a"],
            // Boxes a line scan miscounted: every tick in the body was refused.
            ['box in a nested item on one line', "- - [ ]a"],
            ['box in a nested numbered item on one line', "1. 1. [x]a"],
            ['box with no words before a box', "- [x]\n- [ ]a"],
            ['box with no words after a box', "- [ ]a\n- [ ]"],
            ['box with no words in another list', "1. [ ]\n- [ ]a"],
            ['box after an unclosed indented fence', "a\n\t```\n- [ ]a"],
            ['box nested under an empty quoted item', ">1.\n    - [ ]a"],
            ['box nested under an item opening blank', " -\n      - [ ]a"],
            ['box nested under an item of spaces', "-  \n      - [ ]a"],
            ['box nested under a dash in words', "1.   -a\n    - [x]a"],
            ['box nested under a box', "- [x]-\n      - [ ]a"],
            ['box after a quoted fence', ">```\na\n>```\n>- [x]a"],
            ['box in a lazily nested list', "1\n   - 1\n    - [x]1"],
            ['boxes across three lists', "1. [x]- [ ]a\n- [x]\n- [ ]a"],
            // Lazy lines, blank openings, tabs.
            ['nested empty item over a line', "- -\n  a"],
            ['box over a lazy line', "- [x]\na"],
            ['empty nested item after a blank', "- a\n\n  -"],
            ['box with two spaces', "- [x]  a"],
            ['quote, blank, quote in an item', "- >\n\n  >"],
            ['nested item of a lone dash', "- a\n  - -"],
            ['numbered item opening with a dash', "1. -\n   a"],
            ['tab and space after a bullet', "-\t a"],
            ['space and tab after a quote', "> \ta"],
            ['lazy line after a quoted empty item', ">-\na"],
            ['lazy line after a quoted heading', ">#\na"],
            ['quote then a list', ">a\n1."],
            ['lazy line after a quoted fence', ">```\na"],
            ['box then a quote marker', "- [ ]>"],
            ['box then a heading marker', "- [x]#"],
            ['item opening blank', "-\n\n  a"],
            ['item of spaces then words', "-  \n  a"],
            ['fence in an item, lazy line', "- ```\na"],
            ['nested numbered item, lazy line', "1. 1.\na"],
            ['tab after an empty numbered item', "1.\t\n\ta"],
            ['quote marker four in, under a wide item', "101. a\n    >"],
            ['quoted nested list, empty item', ">  10. - a\n>     -"],
            ['nested quote, outdented quote marker', ">>a\n    >"],
            ['empty quote, indented quote marker', ">\n    >"],
            ['quoted item, indented fence', ">1. ~\n>    ```"],
            ['quote in an item before the next item', "- a\n  > q\n  2. b"],
            // Two or more spaces after a marker: the CommonMark content column (league since 2.10.5).
            ['two spaces after a marker, dash under it', "-  a\n  -"],
            ['two spaces after a marker, code under it', "-  a\n\n      a"],
            ['two spaces after a number, box under it', "1.  a\n       - [ ] a"],
            // What league reads differently. Paste-only; each says why.
            ['tab stops in a nested quote', ">>\t\ta", ['exact' => false, 'exempt' => 'league expands a tab after a nested quote marker to a different column than CommonMark\'s tab stops; one space of code indent differs.']],
            ['box in a later paragraph', "- a\n\n  [ ] a", ['exact' => false, 'exempt' => 'league draws a box on any paragraph directly in an item; a ListItem holds one box, its first paragraph\'s.']],
            ['fence holding one blank line', ">```\n>", ['exact' => false, 'exempt' => 'a code block\'s text keeps no trailing newline in the tree, so a fence holding one blank line reads as an empty one.']],
        ];
    }

    /**
     * Note bodies rendered with heading ids, `renderWithHeadings()` under the
     * prefix `NotesScreen` gives note 12 — for `html.ts`'s `anchorPrefix`.
     *
     * @return array<int, string>
     */
    private static function anchorCorpus(): array
    {
        return [
            "# Intro\n\nText.\n\n## Plan\n\n## Plan\n\n### Plan",
            "## Café **Größe** 2026\n\n## ✳\n\n## ✳",
            "## ask <@18>\n\n## ask <@7>\n\n## [[Rota]] and `code`",
            "## [link words](https://x.test) -- dashes --\n\n> ## Quoted",
            "## ÉTÉ Déjà-vu\n\n## x_y 1.2",
            "## Plan <u>this</u> week\n\n## <mark>Hot</mark> topic",
        ];
    }

    public function test_the_fixture_is_what_task_markdown_renders(): void
    {
        $this->app->instance(MentionNames::class, new class (self::PEOPLE) extends MentionNames {
            /** @param array<int, string> $people */
            public function __construct(private readonly array $people)
            {
            }

            public function forIds(array $ids): array
            {
                return array_intersect_key($this->people, array_flip($ids));
            }
        });

        $notes = [];

        foreach (self::NOTES as $title => $id) {
            $notes[NoteWikiLinks::fold($title)] = $id;
        }

        $resolver = new class ($notes) implements WikiLinkResolver {
            /** @param array<string, int> $notes */
            public function __construct(private readonly array $notes)
            {
            }

            public function pathFor(string $title): ?string
            {
                $id = $this->notes[NoteWikiLinks::fold($title)] ?? null;

                return $id === null ? null : NoteWikiLinks::pathTo($id);
            }
        };

        $cases = [];

        foreach (self::corpus() as $case) {
            [$name, $md] = $case;
            $options = $case[2] ?? [];
            $wiki = ($options['wiki'] ?? false) === true;

            $cases[] = array_filter([
                'name' => $name,
                'md' => $md,
                'wiki' => $wiki,
                'exact' => $options['exact'] ?? true,
                'exempt' => $options['exempt'] ?? null,
                'html' => TaskMarkdown::render($md, $wiki ? $resolver : null),
            ], static fn ($value): bool => $value !== null);
        }

        $fresh = json_encode([
            'captured_from' => 'piju:tests/Feature/CaptureMarkdownFixtureTest.php',
            'people' => self::PEOPLE,
            'unknown' => __('app.mention_unknown'),
            'notes' => self::NOTES,
            'folds' => array_map(
                static fn (string $title): array => [$title, NoteWikiLinks::fold($title)],
                ['Rota', "  Cash-UP \t\n plan  ", "A\u{00A0}B", 'ÉTÉ', "x\x0By", '', "a\u{FEFF}b", "a\u{0085}b", "a\u{180E}b"]
            ),
            'cases' => $cases,
            'anchors' => array_map(static function (string $md) use ($resolver): array {
                [$html, $headings] = TaskMarkdown::renderWithHeadings($md, $resolver, 'n12-');

                return ['md' => $md, 'prefix' => 'n12-', 'html' => $html, 'headings' => $headings];
            }, self::anchorCorpus()),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";

        $path = base_path(self::PATH);

        if (env('PIJU_MARKDOWN_FIXTURE')) {
            file_put_contents($path, $fresh);
        }

        $this->assertFileExists($path);
        $this->assertSame(
            file_get_contents($path),
            $fresh,
            'TaskMarkdown no longer renders what ' . self::PATH . ' says. Re-capture with PIJU_MARKDOWN_FIXTURE=1 and make html.ts match.'
        );
    }

    /**
     * Two corpora nobody hand-picked: the CommonMark spec's examples
     * (`spec.json`) and a fixed-seed fuzz of lists and quotes (`fuzz.json`).
     *
     * ⚠️ THE CASES ARE THE FILE'S, THE HTML IS THIS TEST'S. Each case's `md`,
     * and its `exact` flag — which `html.test.ts` holds `html.ts` to, both
     * ways — are kept as committed; only `html` is rendered again, so a
     * change to `TaskMarkdown` fails here exactly as it does above.
     */
    public function test_the_corpora_are_what_task_markdown_renders(): void
    {
        foreach (self::CORPORA as $path) {
            $file = json_decode((string) file_get_contents(base_path($path)), true, flags: JSON_THROW_ON_ERROR);

            foreach ($file['cases'] as &$case) {
                $case['html'] = TaskMarkdown::render($case['md']);
            }

            unset($case);
            $fresh = json_encode($file, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";

            if (env('PIJU_MARKDOWN_FIXTURE')) {
                file_put_contents(base_path($path), $fresh);
            }

            $this->assertSame(
                file_get_contents(base_path($path)),
                $fresh,
                'TaskMarkdown no longer renders what ' . $path . ' says. Re-capture with PIJU_MARKDOWN_FIXTURE=1 and make html.ts match.'
            );
        }
    }
}
