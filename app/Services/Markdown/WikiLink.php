<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Inline\AbstractInline;
use League\CommonMark\Node\StringContainerInterface;

/**
 * A `[[Title]]` written in a body.
 *
 * It carries the title as typed and the path it resolved to, or null. Both
 * cases are the same node deliberately: an unresolved wiki link is not a
 * failure to be swallowed, it is a thing the page draws differently — see
 * {@see WikiLinkRenderer}.
 *
 * ⚠️ `StringContainerInterface` IS NOT DECORATION. This node has no children
 * and, without it, no literal either — so anything that walks a tree looking
 * for a node's plain text and only knows the ordinary `Text`/`Code` shape
 * skips it in silence. `HeadingAnchors::plain()` did exactly that: a heading
 * that was only `[[Cash-up]]` gave a blank contents row and an anchor that
 * fell back to a positional `h1`/`h2`, so a deep link somebody had pasted
 * broke on the next edit that reordered the headings above it. CommonMark's
 * own `HeadingPermalink` and `TableOfContents` extensions solve the identical
 * problem with `StringContainerHelper::getChildText()`, which walks a tree for
 * `StringContainerInterface` nodes and reads `getLiteral()` off each — so this
 * answers that interface instead of adding another hand-rolled special case.
 *
 * @package App\Services\Markdown
 */
final class WikiLink extends AbstractInline implements StringContainerInterface
{
    /**
     * The text between the brackets, as typed.
     *
     * @var string
     */
    private string $title;

    /**
     * Where it points, or null when nothing on the board answers to the title.
     *
     * @var string|null
     */
    private ?string $path;

    /**
     * @param string $title
     * @param string|null $path
     */
    public function __construct(string $title, ?string $path)
    {
        parent::__construct();

        $this->title = $title;
        $this->path = $path;
    }

    /**
     * @return string
     */
    public function title(): string
    {
        return $this->title;
    }

    /**
     * @return string|null
     */
    public function path(): ?string
    {
        return $this->path;
    }

    /**
     * The title, read through `StringContainerInterface` so a generic walk —
     * {@see \League\CommonMark\Node\StringContainerHelper::getChildText()},
     * which is what {@see HeadingAnchors} now uses — finds it the same way it
     * finds a `Text` node's words. Prefer {@see self::title()} when the caller
     * already knows it is holding a `WikiLink`; this exists for the caller
     * that does not.
     *
     * @return string
     */
    public function getLiteral(): string
    {
        return $this->title;
    }

    /**
     * ⚠️ NOTHING IN THIS CODEBASE OR THE VENDOR CALLS THIS TODAY — checked, not
     * assumed: every vendor caller that mutates a literal through this method
     * (delimiter trimming in `DelimiterStack`, trailing-space trimming in
     * `NewlineParser`, …) already holds a concrete `Text` reference before it
     * does, so a `WikiLink` is never handed to one. It is implemented anyway
     * because `StringContainerInterface` requires it, and left honest rather
     * than a no-op: the title IS this node's literal, so setting one sets the
     * other.
     *
     * @param string $literal
     * @return void
     */
    public function setLiteral(string $literal): void
    {
        $this->title = $literal;
    }
}
