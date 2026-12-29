<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskMarkdown;
use Tests\UnitTestCase;

/**
 * The renderer's output reaches `innerHTML` in the drawer, so this file is
 * about one question: what can a task description put into the DOM?
 *
 * ⚠️ `Str::markdown()` WITH NO OPTIONS IS NOT SAFE HERE. Measured against this
 * codebase's league/commonmark: raw `<img src=x onerror=…>` passes through
 * verbatim and `[x](javascript:alert(1))` keeps its href. Both are covered
 * below, so a well-meaning simplification of TaskMarkdown fails the build
 * rather than shipping.
 *
 * Extends the application TestCase because Str::markdown resolves through the
 * framework; nothing here touches the database.
 */
final class TaskMarkdownTest extends UnitTestCase
{
    public function testOrdinaryMarkdownRenders(): void
    {
        $html = TaskMarkdown::render("**bold** and _italic_\n\n- one\n- two");

        $this->assertStringContainsString('<strong>bold</strong>', $html);
        $this->assertStringContainsString('<em>italic</em>', $html);
        $this->assertStringContainsString('<li>one</li>', $html);
    }

    public function testARawScriptTagDoesNotSurvive(): void
    {
        $html = TaskMarkdown::render('before <script>alert(1)</script> after');

        $this->assertStringNotContainsString('<script', $html);
    }

    /**
     * The one the default configuration lets through.
     */
    public function testARawImageWithAnEventHandlerDoesNotSurvive(): void
    {
        $html = TaskMarkdown::render('<img src=x onerror=alert(1)>');

        $this->assertStringNotContainsString('onerror', $html);
        $this->assertStringNotContainsString('<img', $html);
    }

    public function testAJavascriptLinkLosesItsHref(): void
    {
        $html = TaskMarkdown::render('[click me](javascript:alert(1))');

        $this->assertStringNotContainsString('javascript:', $html);
        // The text survives — dropping the whole line would silently eat prose.
        $this->assertStringContainsString('click me', $html);
    }

    public function testADataUriLinkLosesItsHrefToo(): void
    {
        $html = TaskMarkdown::render('[x](data:text/html;base64,PHNjcmlwdD4=)');

        $this->assertStringNotContainsString('data:text/html', $html);
    }

    public function testAnOrdinaryLinkStillWorks(): void
    {
        $html = TaskMarkdown::render('[docs](https://example.org/page)');

        $this->assertStringContainsString('href="https://example.org/page"', $html);
    }

    /**
     * Empty in, empty out — so a task with no description renders as nothing
     * rather than as an empty paragraph or the word "null".
     */
    public function testEmptyInputRendersAsAnEmptyString(): void
    {
        $this->assertSame('', TaskMarkdown::render(null));
        $this->assertSame('', TaskMarkdown::render(''));
        $this->assertSame('', TaskMarkdown::render("   \n  "));
    }

    /**
     * The two marks GFM does not have, which the toolbar's Highlight and
     * Underline buttons write. Without a parser for them a highlight applied in
     * the editor would be deleted by the next save.
     */
    public function testHighlightAndUnderlineMarkersRender(): void
    {
        $this->assertStringContainsString('<mark>hi</mark>', TaskMarkdown::render('==hi=='));
        $this->assertStringContainsString('<u>hi</u>', TaskMarkdown::render('++hi++'));
    }

    /**
     * A single `=` is arithmetic and a single `+` opens a bullet list. Neither
     * may become formatting, which is why the processor demands two.
     */
    public function testASingleMarkerIsOrdinaryProse(): void
    {
        $this->assertStringNotContainsString('<mark>', TaskMarkdown::render('2 = 2'));
        $this->assertStringNotContainsString('<u>', TaskMarkdown::render('a + b'));
        $this->assertStringContainsString('<li>item</li>', TaskMarkdown::render('+ item'));
    }

    /**
     * ⚠️ The extension parses markers into nodes; it does NOT loosen
     * `html_input: strip`. A tag written by hand is still deleted.
     */
    public function testARawMarkTagIsStillStripped(): void
    {
        $html = TaskMarkdown::render('<mark onmouseover=alert(1)>x</mark>');

        $this->assertStringNotContainsString('<mark', $html);
        $this->assertStringNotContainsString('onmouseover', $html);
    }

    /**
     * The new marks compose with the ones that were already there.
     */
    public function testTheNewMarksNestWithTheOldOnes(): void
    {
        $html = TaskMarkdown::render('==**loud**== and ++_quiet_++');

        $this->assertStringContainsString('<mark><strong>loud</strong></mark>', $html);
        $this->assertStringContainsString('<u><em>quiet</em></u>', $html);
    }

    /**
     * ⚠️ CHECKBOXES ARE GFM's, NOT OURS, and that is exactly why they are
     * pinned here: nothing in this class asks for them, so a future reader
     * swapping `GithubFlavoredMarkdownConverter` for the plain one — or adding
     * `'disallowed_raw_html'`-style options that reach the same renderer —
     * would take away the whole feature and nothing else would say so. The
     * editor's serialiser reads exactly this shape back as `- [ ] ` / `- [x] `.
     */
    public function testTaskListsRenderAsCheckboxes(): void
    {
        $html = TaskMarkdown::render("- [ ] draft the brief\n- [x] book the room");

        $this->assertStringContainsString('type="checkbox"', $html);
        $this->assertStringContainsString('checked=""', $html);
        // Read-only wherever this output is merely rendered; the editor takes
        // the attribute off for the one box that is a control.
        $this->assertStringContainsString('disabled=""', $html);
        $this->assertSame(2, substr_count($html, '<input'));
    }

    /**
     * The marker is a LIST's, so it means nothing in a paragraph — and must
     * not, or a sentence that happens to open with brackets would grow a
     * control nobody asked for.
     */
    public function testABracketPairInProseIsNotACheckbox(): void
    {
        $this->assertStringNotContainsString('<input', TaskMarkdown::render('[x] not a task'));
    }
}
