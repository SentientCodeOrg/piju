<?php

namespace App\Contracts;

/**
 * What a `[[Title]]` in a body means, on the board it was written on.
 *
 * ⚠️ RESOLUTION IS THE CALLER'S KNOWLEDGE, NOT THE RENDERER'S.
 * {@see \App\Services\TaskMarkdown} turns text into HTML and knows nothing
 * about boards, membership or what a reader may see — and it is called from
 * five places, one of which is a PUBLIC page rendered for a stranger. A
 * renderer that reached for a Note model itself would be a renderer deciding
 * access, in a class with no way to ask who is reading.
 *
 * So the caller hands one of these in. It has already decided which board is
 * in scope and which notes the reader may open; this interface is only the
 * lookup.
 *
 * ⚠️ NULL IS NOT AN ERROR. `[[Cash-up]]` written before that note exists is
 * somebody describing what they mean to write next, and the product's answer
 * is to draw it as a plan rather than as a broken link. A resolver that cannot
 * see a note the reader cannot open answers null for the same reason and to
 * the same effect: the title is shown, and nothing is linked.
 *
 * ⚠️ A PATH, AND DELIBERATELY NOT AN IDENTITY. What the renderer needs is
 * somewhere for the link to go, and two of the implementers have nothing else
 * to give — {@see \App\Services\Markdown\UnwrittenWikiLinks} answers nothing at
 * all, on purpose. A caller that needs to know WHICH NOTE a title named holds
 * the concrete resolver instead and asks it:
 * {@see \App\Services\NoteWikiLinks::idFor()}, which is what
 * {@see \App\Services\NoteLinkIndex} does. It used to take the path from here
 * and dig the number back out with `preg_replace('/\D+/', '', $path)` — an id
 * recovered from a URL, right only while every note path holds exactly one
 * number, and `/spaces/2?view=notes&note=1` strips to `21`. Widening THIS
 * interface would have put a question about note ids on the one seam written
 * so the renderer would never have to know there were any.
 *
 * @package App\Contracts
 */
interface WikiLinkResolver
{
    /**
     * The path a `[[Title]]` should open, if anything answers to that title.
     *
     * @param string $title The text between the brackets, trimmed, as typed.
     * @return string|null An application path, or null when nothing answers.
     */
    public function pathFor(string $title): ?string;
}
