<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Node;
use League\CommonMark\Renderer\ChildNodeRendererInterface;
use League\CommonMark\Renderer\NodeRendererInterface;
use League\CommonMark\Util\HtmlElement;
use Stringable;

/**
 * Renders an {@see InlineWrap} as the tag it carries.
 *
 * @package App\Services\Markdown
 */
final class InlineWrapRenderer implements NodeRendererInterface
{
    /**
     * @param Node $node
     * @param ChildNodeRendererInterface $childRenderer
     * @return Stringable
     */
    public function render(Node $node, ChildNodeRendererInterface $childRenderer): Stringable
    {
        InlineWrap::assertInstanceOf($node);

        /** @var InlineWrap $node */
        return new HtmlElement(
            $node->tag(),
            $node->data->get('attributes'),
            $childRenderer->renderNodes($node->children())
        );
    }
}
