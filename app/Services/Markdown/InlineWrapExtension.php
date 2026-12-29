<?php

namespace App\Services\Markdown;

use League\CommonMark\Environment\EnvironmentBuilderInterface;
use League\CommonMark\Extension\ExtensionInterface;

/**
 * The two inline marks GitHub Flavored Markdown does not have: highlight and
 * underline.
 *
 *     ==highlighted==  →  <mark>highlighted</mark>
 *     ++underlined++   →  <u>underlined</u>
 *
 * ⚠️ THIS IS WHAT LETS THE TOOLBAR HAVE THOSE TWO BUTTONS AT ALL. The editor
 * stores Markdown, TaskMarkdown renders it with `html_input: strip`, and a
 * `<mark>` typed by hand is therefore deleted on the way in — so without a
 * parser for a marker, a highlight applied in the box would vanish on the next
 * save. Extensions produce nodes rather than raw HTML, so this adds formatting
 * without loosening that strip.
 *
 * @package App\Services\Markdown
 */
final class InlineWrapExtension implements ExtensionInterface
{
    /**
     * @param EnvironmentBuilderInterface $environment
     * @return void
     */
    public function register(EnvironmentBuilderInterface $environment): void
    {
        $environment->addDelimiterProcessor(new InlineWrapProcessor('=', 'mark'));
        $environment->addDelimiterProcessor(new InlineWrapProcessor('+', 'u'));
        $environment->addRenderer(InlineWrap::class, new InlineWrapRenderer());
    }
}
