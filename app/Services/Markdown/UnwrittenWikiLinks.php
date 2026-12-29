<?php

namespace App\Services\Markdown;

use App\Contracts\WikiLinkResolver;

/**
 * A resolver that answers nothing, on purpose.
 *
 * ⚠️ THIS IS NOT "NO RESOLVER". {@see \App\Services\TaskMarkdown} draws
 * `[[Title]]` as a wiki link only where a caller hands one of these in, and
 * leaves the brackets as prose everywhere else — because a surface that never
 * resolves a title should not be dressing one up as a link. A task comment is
 * that surface: the brackets somebody typed are brackets.
 *
 * A published page is the other case, and it is the opposite one. It resolves
 * nothing DELIBERATELY — a stranger may not be told which notes exist, let
 * alone be handed a path into them — but a reader should still see that a link
 * was meant. So it passes this, and every wiki link on it draws as unwritten.
 *
 * @package App\Services\Markdown
 */
final class UnwrittenWikiLinks implements WikiLinkResolver
{
    /**
     * Nothing answers, ever.
     *
     * @param string $title
     * @return string|null
     */
    public function pathFor(string $title): ?string
    {
        return null;
    }
}
