<?php

namespace Tests\Unit\Tasks;

use App\Services\Links\HtmlTitle;
use PHPUnit\Framework\TestCase;

/**
 * Reading a page's name out of the first few kilobytes of it.
 *
 * ⚠️ THE INPUT IS ALWAYS TRUNCATED IN PRACTICE. The resolver stops reading at
 * 64KB, so the document this sees usually ends mid-tag and sometimes mid-
 * character — which is why several of these cases are deliberately broken
 * documents rather than tidy ones.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/HtmlTitleTest.php
 */
final class HtmlTitleTest extends TestCase
{
    public function testTheTitleTagIsRead(): void
    {
        $this->assertSame(
            'Annual report 2026',
            HtmlTitle::from('<html><head><title>Annual report 2026</title></head><body>x</body></html>')
        );
    }

    /**
     * ⚠️ OPEN GRAPH FIRST. It is the name the page's author chose for being
     * quoted elsewhere; `<title>` is usually that plus the site's own name
     * after a pipe, which is not what anybody wants on a task card.
     */
    public function testOpenGraphBeatsTheTitleTag(): void
    {
        $html = '<head><title>Annual report 2026 | Example Org</title>'
            . '<meta property="og:title" content="Annual report 2026"></head>';

        $this->assertSame('Annual report 2026', HtmlTitle::from($html));
    }

    public function testTwitterTitleIsUsedWhenOpenGraphIsAbsent(): void
    {
        $html = '<head><title>Fallback</title><meta name="twitter:title" content="The good name"></head>';

        $this->assertSame('The good name', HtmlTitle::from($html));
    }

    /**
     * Open Graph specifies `property=`; about half the web writes `name=`.
     */
    public function testOpenGraphIsFoundUnderEitherAttribute(): void
    {
        $this->assertSame('Named', HtmlTitle::from('<head><meta name="og:title" content="Named"></head>'));
        $this->assertSame('Propertied', HtmlTitle::from('<head><meta property="og:title" content="Propertied"></head>'));
    }

    /**
     * ⚠️ ONLY THE HEAD. A page can carry an `og:title` inside a template or an
     * embedded SVG halfway down the body — that is the page talking about
     * something else, not about itself.
     */
    public function testTagsBelowTheHeadAreIgnored(): void
    {
        $html = '<head><title>The page</title></head><body>'
            . '<meta property="og:title" content="Some embedded card"></body>';

        $this->assertSame('The page', HtmlTitle::from($html));
    }

    public function testEntitiesAreDecoded(): void
    {
        $this->assertSame(
            'Q&A: "reporting" — 2026',
            HtmlTitle::from('<head><title>Q&amp;A: &quot;reporting&quot; &mdash; 2026</title></head>')
        );
    }

    public function testWhitespaceIsCollapsed(): void
    {
        $this->assertSame(
            'A title over two lines',
            HtmlTitle::from("<head><title>\n  A title\n  over two lines\n</title></head>")
        );
    }

    /**
     * Pages do put markup inside `<title>`, and a task card wants the words.
     */
    public function testMarkupInsideTheTitleIsFlattened(): void
    {
        $this->assertSame('Report 2026', HtmlTitle::from('<head><title><span>Report</span> 2026</title></head>'));
    }

    /**
     * ⚠️ IT IS A STRING, NOT MARKUP. This never reaches HTML — it goes into a
     * task title or the text half of a Markdown link — so a page called
     * `<script>` is a page with a strange name and nothing more.
     */
    public function testScriptLikeTitlesAreJustText(): void
    {
        $this->assertSame(
            'alert(1)',
            HtmlTitle::from('<head><title><script>alert(1)</script></title></head>')
        );
    }

    /**
     * ⚠️ THE BIDI OVERRIDES GO. `U+202E` reverses everything after it, which is
     * how a title reads as one thing on a card and means another.
     */
    public function testInvisibleAndDirectionCharactersAreStripped(): void
    {
        $this->assertSame(
            'gpj.exe',
            HtmlTitle::from("<head><title>gpj\u{202e}\u{200b}.exe</title></head>")
        );
    }

    public function testTheCharsetFromTheHeaderIsHonoured(): void
    {
        $latin = "<head><title>Caff\xe8 e attivit\xe0</title></head>";

        $this->assertSame('Caffè e attività', HtmlTitle::from($latin, 'text/html; charset=iso-8859-1'));
    }

    public function testTheCharsetDeclaredInTheDocumentIsHonoured(): void
    {
        $latin = "<head><meta charset=\"windows-1252\"><title>Caff\xe8</title></head>";

        $this->assertSame('Caffè', HtmlTitle::from($latin, 'text/html'));
    }

    /**
     * ⚠️ A DOCUMENT CUT MID-CHARACTER STILL HAS TO ANSWER. The read stops at a
     * byte count, so the last character regularly is half of one — and an
     * invalid UTF-8 sequence is what makes a `/u` pattern fail silently later.
     */
    public function testATruncatedMultibyteTailDoesNotBreakTheRead(): void
    {
        $html = "<head><title>Attività</title><meta property=\"og:desc\" content=\"tron\xc3";

        $this->assertSame('Attività', HtmlTitle::from($html));
    }

    public function testALongTitleIsCapped(): void
    {
        $title = HtmlTitle::from('<head><title>' . str_repeat('word ', 200) . '</title></head>');

        $this->assertNotNull($title);
        $this->assertSame(HtmlTitle::MAX_LENGTH, mb_strlen($title));
        $this->assertStringEndsWith('…', $title);
    }

    public function testAPageThatNamesItselfNothingReturnsNull(): void
    {
        $this->assertNull(HtmlTitle::from('<html><body>No head at all</body></html>'));
        $this->assertNull(HtmlTitle::from('<head><title>   </title></head>'));
        $this->assertNull(HtmlTitle::from('<head><meta property="og:title" content=""></head>'));
        // ⚠️ And an empty one does not SUPPRESS the tag below it: a template
        // that shipped without filling in its Open Graph block is common, and
        // the page still has a name.
        $this->assertSame(
            'The real name',
            HtmlTitle::from('<head><meta property="og:title" content=""><title>The real name</title></head>')
        );

        // ⚠️ AND NEITHER DOES ONE THAT IS ONLY EMPTY AFTER TIDYING. Emptiness
        // is not a property of the raw attribute: `&#8203;` is a zero-width
        // space, non-blank to trim() and nothing at all once decoded — which a
        // template stringifying an unset field ships all the time.
        $this->assertSame(
            'The real name',
            HtmlTitle::from(
                '<head><meta property="og:title" content="&#8203;">'
                . '<meta name="twitter:title" content="   ">'
                . '<title>The real name</title></head>'
            )
        );
        $this->assertNull(HtmlTitle::from(''));
    }
}
