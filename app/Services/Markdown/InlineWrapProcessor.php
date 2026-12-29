<?php

namespace App\Services\Markdown;

use League\CommonMark\Delimiter\DelimiterInterface;
use League\CommonMark\Delimiter\Processor\DelimiterProcessorInterface;
use League\CommonMark\Node\Inline\AbstractStringContainer;

/**
 * Turns a matched pair of doubled delimiters into an {@see InlineWrap}.
 *
 * Modelled on league/commonmark's own StrikethroughDelimiterProcessor, with one
 * deliberate difference: the run must be EXACTLY two characters long. `~` alone
 * is strikethrough in GFM because GFM says so; a single `=` is an ordinary
 * character in prose ("2 = 2") and a single `+` opens a bullet list, so
 * accepting one of either would turn arithmetic into formatting.
 *
 * @package App\Services\Markdown
 */
final class InlineWrapProcessor implements DelimiterProcessorInterface
{
    /**
     * The character, doubled, that opens and closes the run.
     *
     * @var string
     */
    private string $character;

    /**
     * The HTML tag the node renders as.
     *
     * @var string
     */
    private string $tag;

    /**
     * @param string $character
     * @param string $tag
     */
    public function __construct(string $character, string $tag)
    {
        $this->character = $character;
        $this->tag = $tag;
    }

    /**
     * @return string
     */
    public function getOpeningCharacter(): string
    {
        return $this->character;
    }

    /**
     * @return string
     */
    public function getClosingCharacter(): string
    {
        return $this->character;
    }

    /**
     * @return int
     */
    public function getMinLength(): int
    {
        return 2;
    }

    /**
     * How many delimiter characters this pair consumes.
     *
     * @param DelimiterInterface $opener
     * @param DelimiterInterface $closer
     * @return int Two, or zero to leave the text alone.
     */
    public function getDelimiterUse(DelimiterInterface $opener, DelimiterInterface $closer): int
    {
        if ($opener->getLength() < 2 || $closer->getLength() < 2) {
            return 0;
        }

        return 2;
    }

    /**
     * Move everything between the delimiters inside a new node.
     *
     * @param AbstractStringContainer $opener
     * @param AbstractStringContainer $closer
     * @param int $delimiterUse
     * @return void
     */
    public function process(AbstractStringContainer $opener, AbstractStringContainer $closer, int $delimiterUse): void
    {
        $wrap = new InlineWrap($this->tag, str_repeat($this->character, $delimiterUse));
        $node = $opener->next();

        while ($node !== null && $node !== $closer) {
            $next = $node->next();
            $wrap->appendChild($node);
            $node = $next;
        }

        $opener->insertAfter($wrap);
    }
}
