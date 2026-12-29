<?php

namespace App\Services\Markdown;

use League\CommonMark\Node\Inline\AbstractInline;
use League\CommonMark\Node\StringContainerInterface;

/**
 * A `<@18>` written in a body — see `mention-contract.md` for why the stored
 * form names an id and not a handle.
 *
 * It carries the id as typed and the name it resolves to right now, or null
 * when nobody answers to that id. Both cases are the same node deliberately,
 * the way {@see WikiLink} carries an unresolved title rather than failing:
 * an id naming nobody is not an error, it is a fact the chip draws
 * differently — see {@see MentionRenderer}.
 *
 * ⚠️ THE NAME IS SET AFTER PARSING, NOT DURING IT. This node is created with
 * only an id, by {@see MentionParser}, which sees one `<@id>` at a time and
 * has no business making a database round trip per mention. It is
 * {@see MentionExtension}'s `DocumentParsedEvent` listener that walks the
 * finished tree, resolves every id it found in ONE batch, and calls
 * {@see self::resolveTo()} — always, even to null, so that by the time
 * anything renders this node "not yet resolved" and "resolves to nobody" are
 * never confused.
 *
 * ⚠️ `StringContainerInterface` FOR THE SAME REASON {@see WikiLink} ANSWERS
 * IT: a heading that is only a mention must still give
 * {@see \League\CommonMark\Node\StringContainerHelper::getChildText()} words
 * to slug, or {@see HeadingAnchors} mints a positional id that a pasted link
 * silently outlives.
 *
 * @package App\Services\Markdown
 */
final class Mention extends AbstractInline implements StringContainerInterface
{
    /**
     * `users.id`, as typed inside the brackets.
     *
     * @var int
     */
    private int $id;

    /**
     * The name this id answers to right now, or null for nobody.
     *
     * @var string|null
     */
    private ?string $name = null;

    /**
     * @param int $id
     */
    public function __construct(int $id)
    {
        parent::__construct();

        $this->id = $id;
    }

    /**
     * @return int
     */
    public function id(): int
    {
        return $this->id;
    }

    /**
     * @return string|null
     */
    public function name(): ?string
    {
        return $this->name;
    }

    /**
     * Called once per render, by the batched resolver — never by the parser.
     *
     * @param string|null $name
     * @return void
     */
    public function resolveTo(?string $name): void
    {
        $this->name = $name;
    }

    /**
     * The mention read as words: `@Nika Anglani`, or the unknown label. Read
     * through `StringContainerInterface` by a generic tree walk that does not
     * know it is holding a `Mention` — see {@see WikiLink::getLiteral()} for
     * the same argument made in full.
     *
     * ⚠️ PLAIN TEXT, NOT HTML, AND EVERY CALLER MUST ESCAPE IT ITSELF —
     * {@see MentionRenderer::render()} beside this passes the same string
     * through `Xml::escape()` precisely because a display name is typed by the
     * person it belongs to. The two accessors on this node do NOT disagree
     * about whether the value is safe: neither is safe, and `getLiteral()` is
     * the raw one by contract, matching {@see WikiLink::getLiteral()}. A
     * future plain-text walker that prints this into markup without escaping
     * is the bug, not this method.
     *
     * @return string Plain text. Never HTML-safe.
     */
    public function getLiteral(): string
    {
        return '@' . ($this->name ?? __('app.mention_unknown'));
    }

    /**
     * ⚠️ NOTHING CALLS THIS, checked the same way {@see WikiLink::setLiteral()}
     * was: every vendor caller that mutates a literal in place already holds a
     * concrete `Text` node before it does. Implemented because the interface
     * requires it, and left inert rather than guessed at — there is no string
     * a caller could set here that would still mean "this id, resolved this
     * way", so a literal handed in is simply dropped.
     *
     * @param string $literal
     * @return void
     */
    public function setLiteral(string $literal): void
    {
    }
}
