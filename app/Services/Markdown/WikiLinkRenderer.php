<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Node;
use League\CommonMark\Renderer\ChildNodeRendererInterface;
use League\CommonMark\Renderer\NodeRendererInterface;
use League\CommonMark\Util\HtmlElement;
use League\CommonMark\Util\Xml;
use Stringable;

/**
 * Draws a {@see WikiLink} as a link, or as a plan.
 *
 * ⚠️ AN UNRESOLVED LINK IS NOT AN ERROR STATE AND IS NOT DRAWN AS ONE. Nothing
 * is red, nothing says "broken": somebody wrote `[[Cash-up]]` because they mean
 * to write that note, and the page's job is to remember it for them. It renders
 * as a `<span>` carrying the title, which the notes screen turns into "write
 * this note" and the backlinks panel lists — see the design doc.
 *
 * ⚠️ NO `href` AT ALL WHEN UNRESOLVED, rather than one pointing at a create
 * screen. A link a reader without write access cannot follow is a link that
 * 403s, and this HTML is rendered for the published page too, where every
 * visitor is such a reader.
 *
 * ⚠️ THE TITLE IS ESCAPED BY HAND, AND `HtmlElement` DOES NOT DO IT FOR YOU.
 * It escapes ATTRIBUTE values and takes CONTENTS pre-escaped — its own
 * docblock says so — so an earlier draft of this file passed the raw title as
 * the child and `[[<img src=x onerror=alert(1)>]]` rendered a live tag into
 * the drawer's `innerHTML`. Measured, not assumed. `html_input: strip` does not
 * save this: that option governs HTML the PARSER meets in the source, and this
 * markup is emitted after it. Every renderer that prints a typed string owes
 * it an `Xml::escape()`.
 *
 * @package App\Services\Markdown
 */
final class WikiLinkRenderer implements NodeRendererInterface
{
    /**
     * @param Node $node
     * @param ChildNodeRendererInterface $childRenderer
     * @return Stringable
     */
    public function render(Node $node, ChildNodeRendererInterface $childRenderer): Stringable
    {
        WikiLink::assertInstanceOf($node);

        /** @var WikiLink $node */
        $path = $node->path();

        if ($path === null) {
            return new HtmlElement('span', [
                'class' => 'tasks-wiki tasks-wiki--unwritten',
                'data-wiki-title' => $node->title(),
            ], Xml::escape($node->title()));
        }

        // ⚠️ `data-wiki-title` ON THE RESOLVED LINK TOO, and it is not
        // decoration: the editor is seeded with this markup, and
        // `web/rich/text.ts`'s `inline()` reads that attribute to write the
        // brackets back. Without it a save turned every `[[Rota]]` into the ordinary
        // `[Rota](/notes/1/open)` — silently, and only for somebody who had
        // opened the note to edit it.
        return new HtmlElement('a', [
            'class' => 'tasks-wiki',
            'href' => $path,
            'data-wiki-title' => $node->title(),
        ], Xml::escape($node->title()));
    }
}
