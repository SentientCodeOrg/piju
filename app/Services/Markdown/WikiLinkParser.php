<?php

namespace App\Services\Markdown;

use App\Contracts\WikiLinkResolver;
use League\CommonMark\Parser\Inline\InlineParserInterface;
use League\CommonMark\Parser\Inline\InlineParserMatch;
use League\CommonMark\Parser\InlineParserContext;

/**
 * Parses `[[Title]]` into a {@see WikiLink}.
 *
 * ⚠️ AN INLINE PARSER RATHER THAN A DELIMITER PROCESSOR, unlike
 * {@see InlineWrapProcessor} beside it. A delimiter processor wraps whatever
 * CommonMark parsed BETWEEN the markers, which is right for `==highlight==` —
 * the words inside are still prose and may hold a link or emphasis of their
 * own. The text inside `[[ ]]` is not prose: it is one note's title, matched
 * against the board character for character, and `[[Q3 **plan**]]` naming a
 * note called `Q3 **plan**` must look up those asterisks rather than render
 * them.
 *
 * ⚠️ AND `[` IS ALREADY CommonMark's LINK OPENER, which is the reason the
 * whole span is matched in ONE regex. Letting the standard parser see the
 * brackets first turns `[[Rota]]` into a link node wrapping a text node
 * wrapping "Rota", and every extension downstream then has to unpick it.
 * Matching `\[\[` claims the pair before that happens.
 *
 * ⚠️ NO NEWLINES AND NO NESTED BRACKETS, so a `[[` somebody typed and
 * abandoned cannot swallow the rest of the paragraph looking for a partner. A
 * title is also capped at 160 characters, which is the column's own width —
 * a longer one could never match a note anyway.
 *
 * @package App\Services\Markdown
 */
final class WikiLinkParser implements InlineParserInterface
{
    /**
     * Longest title this will look at. `notes.title` is 160.
     */
    private const MAX_TITLE = 160;

    /**
     * @param WikiLinkResolver|null $resolver Null renders every wiki link as
     *        unresolved, which is what a caller with no board in scope wants.
     */
    public function __construct(private readonly ?WikiLinkResolver $resolver = null)
    {
    }

    /**
     * @return InlineParserMatch
     */
    public function getMatchDefinition(): InlineParserMatch
    {
        return InlineParserMatch::regex('\[\[([^\[\]\n]{1,' . self::MAX_TITLE . '})\]\]');
    }

    /**
     * @param InlineParserContext $inlineContext
     * @return bool False leaves the text alone, so `[[ ]]` stays literal.
     */
    public function parse(InlineParserContext $inlineContext): bool
    {
        [$whole, $inner] = $inlineContext->getSubMatches() === []
            ? [$inlineContext->getFullMatch(), '']
            : [$inlineContext->getFullMatch(), $inlineContext->getSubMatches()[0]];

        $title = trim((string) $inner);

        // `[[   ]]` is somebody's stray keystrokes, not a link to a note whose
        // title is whitespace — there cannot be one, the title is required.
        if ($title === '') {
            return false;
        }

        $inlineContext->getCursor()->advanceBy(mb_strlen($whole));

        $path = $this->resolver?->pathFor($title);

        $inlineContext->getContainer()->appendChild(new WikiLink($title, $path));

        return true;
    }
}
