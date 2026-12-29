<?php

namespace App\Services\Markdown;

use League\CommonMark\Parser\Inline\InlineParserInterface;
use League\CommonMark\Parser\Inline\InlineParserMatch;
use League\CommonMark\Parser\InlineParserContext;

/**
 * Parses `<@18>` into a {@see Mention}.
 *
 * ⚠️ AN INLINE PARSER, NOT A DELIMITER PROCESSOR — the same choice
 * {@see WikiLinkParser} makes and for the same reason: the digits inside the
 * brackets are not prose to render, they are an id to look up, so there is
 * nothing for a delimiter processor to do with whatever ended up "between"
 * the markers.
 *
 * ⚠️ NO RESOLUTION HAPPENS HERE. This runs once per `<@id>` found, on
 * whichever body is being parsed; a database round trip per mention would
 * make a five-mention comment cost five queries. The id is all this node
 * carries until {@see MentionExtension}'s batched resolver fills in the name.
 *
 * @package App\Services\Markdown
 */
final class MentionParser implements InlineParserInterface
{
    /**
     * @return InlineParserMatch
     */
    public function getMatchDefinition(): InlineParserMatch
    {
        return InlineParserMatch::regex('<@(\d{1,18})>');
    }

    /**
     * @param InlineParserContext $inlineContext
     * @return bool
     */
    public function parse(InlineParserContext $inlineContext): bool
    {
        $id = (int) $inlineContext->getSubMatches()[0];

        $inlineContext->getCursor()->advanceBy(mb_strlen($inlineContext->getFullMatch()));
        $inlineContext->getContainer()->appendChild(new Mention($id));

        return true;
    }
}
