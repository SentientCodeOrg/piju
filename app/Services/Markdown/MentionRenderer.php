<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Node;
use League\CommonMark\Renderer\ChildNodeRendererInterface;
use League\CommonMark\Renderer\NodeRendererInterface;
use League\CommonMark\Util\HtmlElement;
use League\CommonMark\Util\Xml;
use Stringable;

/**
 * Draws a {@see Mention} as the chip `mention-contract.md` §3 fixes for both
 * layers: the editor seeds the same markup by hand, and the two must agree.
 *
 *     <span class="tasks-mention" data-mention-id="18" contenteditable="false">@Nika Anglani</span>
 *
 * ⚠️ AN UNRESOLVED MENTION DRAWS THE UNKNOWN LABEL, NOT AN ERROR — the same
 * choice {@see WikiLinkRenderer} makes for a title nothing answers to. Unlike
 * that renderer, there is no "no href" branch here: a mention was never a
 * link, resolved or not, so the one shape covers both.
 *
 * ⚠️ THE NAME IS ESCAPED BY HAND. `HtmlElement` escapes attribute values but
 * takes its contents pre-escaped — see {@see WikiLinkRenderer}'s docblock,
 * which measured this rather than assumed it. A person's own name is typed by
 * them, not by whoever wrote this comment, so it is exactly as untrusted as
 * the wiki title was.
 *
 * @package App\Services\Markdown
 */
final class MentionRenderer implements NodeRendererInterface
{
    /**
     * @param Node $node
     * @param ChildNodeRendererInterface $childRenderer
     * @return Stringable
     */
    public function render(Node $node, ChildNodeRendererInterface $childRenderer): Stringable
    {
        Mention::assertInstanceOf($node);

        /** @var Mention $node */
        $label = $node->name() ?? __('app.mention_unknown');

        return new HtmlElement('span', [
            'class' => 'tasks-mention',
            'data-mention-id' => (string) $node->id(),
            'contenteditable' => 'false',
        ], '@' . Xml::escape($label));
    }
}
