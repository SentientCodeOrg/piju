<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Inline\AbstractInline;
use League\CommonMark\Node\Inline\DelimitedInterface;

/**
 * A run of text wrapped in a paired delimiter that CommonMark has no node for.
 *
 * Two of them exist here — `==highlight==` and `++underline++` — and they share
 * one node class because they differ only in which tag they render as. The tag
 * travels ON the node so a single renderer serves both; adding a third is a
 * line in {@see InlineWrapExtension} and nothing else.
 *
 * ⚠️ NEITHER IS STANDARD MARKDOWN. `==` is the widely-implemented highlight
 * extension (Obsidian, Pandoc, python-markdown); `++` is the same shape chosen
 * for underline because Markdown has never had one and `<u>` cannot be written
 * by hand — TaskMarkdown strips raw HTML, deliberately. Both are OURS, and a
 * description exported elsewhere shows the markers as literal text rather than
 * as formatting. That is the price of an Underline button, and it was paid
 * knowingly.
 *
 * @package App\Services\Markdown
 */
final class InlineWrap extends AbstractInline implements DelimitedInterface
{
    /**
     * The HTML tag this renders as — `mark` or `u`.
     *
     * @var string
     */
    private string $tag;

    /**
     * The delimiter it was written with, both sides.
     *
     * @var string
     */
    private string $delimiter;

    /**
     * @param string $tag
     * @param string $delimiter
     */
    public function __construct(string $tag, string $delimiter)
    {
        parent::__construct();

        $this->tag = $tag;
        $this->delimiter = $delimiter;
    }

    /**
     * The HTML tag this renders as.
     *
     * @return string
     */
    public function tag(): string
    {
        return $this->tag;
    }

    /**
     * @return string
     */
    public function getOpeningDelimiter(): string
    {
        return $this->delimiter;
    }

    /**
     * @return string
     */
    public function getClosingDelimiter(): string
    {
        return $this->delimiter;
    }
}
