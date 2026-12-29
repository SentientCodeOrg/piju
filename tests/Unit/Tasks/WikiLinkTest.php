<?php

namespace Tests\Unit\Tasks;

use App\Contracts\WikiLinkResolver;
use App\Services\Markdown\UnwrittenWikiLinks;
use App\Services\TaskMarkdown;
use Tests\UnitTestCase;

/**
 * `[[Title]]` — the second way to write a link to a note.
 *
 * ⚠️ THE ESCAPING TESTS ARE THE REASON THIS FILE EXISTS. `HtmlElement` escapes
 * attribute values and takes its CONTENTS pre-escaped, which is the opposite of
 * what its name suggests — the first draft of `WikiLinkRenderer` handed it the
 * raw title and `[[<img src=x onerror=…>]]` rendered a live tag into the
 * drawer's `innerHTML`. `html_input: strip` does NOT cover it: that option is
 * about HTML the parser meets in the source, and this markup is emitted after
 * it. Both branches are asserted below so a tidy-up of that renderer fails the
 * build rather than shipping.
 *
 * ⚠️ AND THE PRIORITY TEST IS THE SECOND REASON. `[` is CommonMark's own link
 * opener (`OpenBracketParser`, priority 20), so at any priority below it the
 * brackets are claimed first and every wiki link renders as literal text —
 * which is exactly how this shipped for its first ten minutes. "Renders as a
 * link at all" is therefore a real assertion here, not a tautology.
 */
final class WikiLinkTest extends UnitTestCase
{
    /**
     * A resolver that knows one note, matched case-insensitively.
     *
     * @return WikiLinkResolver
     */
    private function resolver(): WikiLinkResolver
    {
        return new class implements WikiLinkResolver {
            public function pathFor(string $title): ?string
            {
                return mb_strtolower(trim($title)) === 'cash-up' ? '/notes/12/open' : null;
            }
        };
    }

    /**
     * ⚠️ `data-wiki-title` IS ASSERTED ON PURPOSE. The editor is seeded with
     * this markup and `web/rich/text.ts`'s `inline()` reads that attribute to
     * write the brackets back — without it, opening a note and saving it stored
     * `[Cash-up](/notes/12/open)` and the wiki link was gone. It is a contract
     * with a file in another language, so it is pinned here.
     */
    public function testAKnownTitleBecomesALink(): void
    {
        $html = TaskMarkdown::render('See [[Cash-up]] for the till.', $this->resolver());

        $this->assertStringContainsString(
            '<a class="tasks-wiki" href="/notes/12/open" data-wiki-title="Cash-up">Cash-up</a>',
            $html
        );
    }

    /**
     * ⚠️ NOT AN ERROR STATE, and nothing here should ever assert that it is.
     * Somebody writing `[[Cash-up]]` before that note exists is describing what
     * they mean to write next.
     */
    public function testAnUnknownTitleBecomesAPlanRatherThanALink(): void
    {
        $html = TaskMarkdown::render('Plan: [[Not written yet]].', $this->resolver());

        $this->assertStringContainsString('tasks-wiki--unwritten', $html);
        $this->assertStringContainsString('data-wiki-title="Not written yet"', $html);
        // No href at all — a link a reader cannot follow is a link that 403s,
        // and this HTML is rendered on the published page too.
        $this->assertStringNotContainsString('<a class="tasks-wiki"', $html);
    }

    public function testMatchingIsCaseInsensitiveAndWhitespaceFolded(): void
    {
        $html = TaskMarkdown::render('Folded: [[  cash-UP  ]].', $this->resolver());

        $this->assertStringContainsString('href="/notes/12/open"', $html);
    }

    /**
     * The title is drawn AS TYPED even when the match folded — the reader's own
     * sentence is not rewritten to match a title they did not type.
     */
    public function testTheTitleIsDrawnAsItWasTyped(): void
    {
        $html = TaskMarkdown::render('[[cash-up]]', $this->resolver());

        $this->assertStringContainsString('>cash-up</a>', $html);
    }

    /**
     * ⚠️ THE CONTRACT FLIPPED — this test used to assert the opposite.
     * `WikiLinkExtension` was registered unconditionally, which drew
     * `[[old rota]]` typed in a TASK COMMENT as an unwritten link: the
     * reader's own brackets vanished and their words took link styling, on a
     * surface where a title can never resolve and nothing indexes one.
     * `TaskMarkdown` now registers the extension only when a caller hands in a
     * resolver — null means "these brackets are prose", full stop. See
     * {@see testUnwrittenWikiLinksResolverDrawsTheUnwrittenSpanWithoutResolving}
     * for the surface that still wants the unwritten look with no resolver in
     * scope.
     */
    public function testWithNoResolverTheBracketsAreLeftAsLiteralProse(): void
    {
        $html = TaskMarkdown::render('See [[Cash-up]].');

        $this->assertStringNotContainsString('tasks-wiki', $html);
        $this->assertStringContainsString('[[Cash-up]]', $html);
    }

    /**
     * ⚠️ THIS IS WHAT THE PUBLISHED PAGE ACTUALLY DEPENDS ON. It cannot
     * resolve a title — a stranger may not be told which notes exist, let
     * alone be handed a path into one — but a reader should still see that a
     * link was meant. So it passes `UnwrittenWikiLinks` rather than no
     * resolver at all, and that is a different contract from the test above:
     * without this test, collapsing "no resolver" and "a resolver that always
     * answers null" back into one case would look like a cleanup and would
     * silently break the published page.
     */
    public function testUnwrittenWikiLinksResolverDrawsTheUnwrittenSpanWithoutResolving(): void
    {
        $html = TaskMarkdown::render('See [[Cash-up]].', new UnwrittenWikiLinks());

        $this->assertStringContainsString('tasks-wiki--unwritten', $html);
        $this->assertStringContainsString('data-wiki-title="Cash-up"', $html);
        $this->assertStringNotContainsString('<a class="tasks-wiki"', $html);
    }

    /**
     * ⚠️ THE ONE THAT SHIPPED BROKEN. See the class header.
     */
    public function testAnUnwrittenTitleCannotCarryMarkup(): void
    {
        $html = TaskMarkdown::render('[[<img src=x onerror=alert(1)>]]', $this->resolver());

        $this->assertStringNotContainsString('<img', $html);
        $this->assertStringContainsString('&lt;img src=x onerror=alert(1)&gt;', $html);
    }

    public function testAResolvedTitleCannotCarryMarkupEither(): void
    {
        $wide = new class implements WikiLinkResolver {
            public function pathFor(string $title): ?string
            {
                return '/notes/12/open';
            }
        };

        $html = TaskMarkdown::render('[[<script>alert(1)</script>]]', $wide);

        $this->assertStringNotContainsString('<script', $html);
        $this->assertStringContainsString('&lt;script&gt;', $html);
    }

    /**
     * A quote in a title must not close the attribute it is written into.
     */
    public function testAQuoteInATitleCannotEscapeTheAttribute(): void
    {
        $html = TaskMarkdown::render('[[a" onmouseover="x]]', $this->resolver());

        $this->assertStringNotContainsString('onmouseover="x"', $html);
        $this->assertStringContainsString('&quot;', $html);
    }

    /**
     * ⚠️ BACKTICKS STAY ABOVE THIS PARSER, so a wiki link shown as an EXAMPLE
     * in a note — which is how somebody documents the syntax for a colleague —
     * is still code rather than a link.
     */
    public function testInsideACodeSpanItIsLiteral(): void
    {
        $html = TaskMarkdown::render('Type `[[Cash-up]]` to link.', $this->resolver());

        $this->assertStringContainsString('<code>[[Cash-up]]</code>', $html);
        $this->assertStringNotContainsString('tasks-wiki', $html);
    }

    /**
     * A single bracket is still an ordinary Markdown link, and a stray `[[`
     * cannot swallow the rest of the paragraph looking for a partner.
     */
    public function testOrdinaryBracketsAreUntouched(): void
    {
        $html = TaskMarkdown::render('A [link](/x) and a lone [word] and [[ ]] space.', $this->resolver());

        $this->assertStringContainsString('<a href="/x">link</a>', $html);
        $this->assertStringContainsString('[word]', $html);
        $this->assertStringContainsString('[[ ]]', $html);
        $this->assertStringNotContainsString('tasks-wiki', $html);
    }

    public function testNestedBracketsAreNotAWikiLink(): void
    {
        $html = TaskMarkdown::render('[[nest [x] ]] stays put.', $this->resolver());

        $this->assertStringNotContainsString('tasks-wiki', $html);
    }

    /**
     * ⚠️ HEADING IDS ARE OFF UNLESS A PREFIX IS ASKED FOR, and every caller
     * but a note passes null. Two bodies with a "Notes" heading on one page
     * would be two elements with one id, and every anchor to it would land on
     * the first — so a task description and a comment mint none at all.
     */
    public function testAHeadingCarriesNoIdWithoutAPrefix(): void
    {
        $html = TaskMarkdown::render("## Notes\n\nWords.");

        $this->assertStringContainsString('<h2>Notes</h2>', $html);
    }

    /**
     * ⚠️ THE LIST IS COLLECTED BY THE RENDER, not read back out of the HTML.
     * The slug rule — folded, punctuation collapsed, a counter when a heading
     * repeats — is easy to write twice and impossible to keep identical, and a
     * contents entry naming an id the document does not have is a link that
     * does nothing.
     */
    public function testHeadingsAreSluggedDedupedAndHandedBack(): void
    {
        [$html, $headings] = TaskMarkdown::renderWithHeadings(
            "# Doors\n\n## Notes\n\n## Notes\n\n### ✳\n\n## Bold **run**",
            null,
            'n8-'
        );

        $this->assertStringContainsString('<h1 id="n8-doors">Doors</h1>', $html);
        // A repeat gets a readable counter, not a hash: somebody will want to
        // paste one of these into a message by hand.
        $this->assertStringContainsString('<h2 id="n8-notes-2">Notes</h2>', $html);
        // A heading with no letters in it still gets an id, from its position.
        $this->assertStringContainsString('<h3 id="n8-h4">', $html);

        $this->assertSame(
            ['n8-doors', 'n8-notes', 'n8-notes-2', 'n8-h4', 'n8-bold-run'],
            array_column($headings, 'id')
        );
        // The contents text is the words with every mark taken off — `**bold**`
        // is emphasis within the prose, not within an index.
        $this->assertSame('Bold run', $headings[4]['text']);
        $this->assertStringContainsString('<h2 id="n8-bold-run">Bold <strong>run</strong></h2>', $html);
    }

    /**
     * ⚠️ THE ONE `HeadingAnchors::plain()` DROPPED SILENTLY. `WikiLink` has no
     * children and no ordinary literal, so a heading that was only
     * `[[Cash-up]]` gave a blank contents row and an id that fell back to a
     * positional `h1`/`h2` — a deep link somebody had pasted broke on the next
     * edit that reordered the headings above it.
     */
    public function testAWikiLinkHeadingGivesItsTitleToTheContentsEntryAndTheAnchor(): void
    {
        [$html, $headings] = TaskMarkdown::renderWithHeadings(
            "## [[Cash-up]]\n\nWords.\n\n## [[Rota]]\n\nMore.\n\n## See [[Cash-up]] now\n\nEnd.",
            $this->resolver(),
            'n8-'
        );

        $this->assertSame(
            ['Cash-up', 'Rota', 'See Cash-up now'],
            array_column($headings, 'text')
        );
        $this->assertSame(
            ['n8-cash-up', 'n8-rota', 'n8-see-cash-up-now'],
            array_column($headings, 'id')
        );
        $this->assertStringContainsString('<h2 id="n8-cash-up">', $html);
    }

    /**
     * Proof the fix does not special-case wiki links at the expense of the
     * marks `testHeadingsAreSluggedDedupedAndHandedBack` already covers —
     * both are gathered by the same walk now, in the same heading.
     */
    public function testAWikiLinkHeadingContributesTitleAlongsideOtherMarks(): void
    {
        [, $headings] = TaskMarkdown::renderWithHeadings(
            '## [[Cash-up]] and **bold**',
            $this->resolver(),
            'n8-'
        );

        $this->assertSame('Cash-up and bold', $headings[0]['text']);
    }

    /**
     * The marks that were already here keep working beside the new one.
     */
    public function testTheOtherExtensionsStillRun(): void
    {
        $html = TaskMarkdown::render('==mark== and ++under++ beside [[Cash-up]].', $this->resolver());

        $this->assertStringContainsString('<mark>mark</mark>', $html);
        $this->assertStringContainsString('<u>under</u>', $html);
        $this->assertStringContainsString('href="/notes/12/open"', $html);
    }
}
