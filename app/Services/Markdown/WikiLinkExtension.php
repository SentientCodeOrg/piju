<?php

namespace App\Services\Markdown;

use App\Contracts\WikiLinkResolver;
use League\CommonMark\Environment\EnvironmentBuilderInterface;
use League\CommonMark\Extension\ExtensionInterface;

/**
 * `[[Title]]` — a link to another note on the same board, written by naming it.
 *
 *     [[Cash-up]]  →  <a class="tasks-wiki" href="/tasks/notes/12/open">Cash-up</a>
 *     [[Not yet]]  →  <span class="tasks-wiki tasks-wiki--unwritten">Not yet</span>
 *
 * ⚠️ A SECOND WAY TO WRITE A LINK, AND BOTH ARE KEPT. The `/` picker already
 * inserts `[Cash-up](/tasks/notes/12/open)`, which names an ID and therefore
 * survives a rename — it is the right thing when somebody is reaching for a
 * note they can see in a list. This one names the TITLE, which is the right
 * thing when somebody is writing a sentence and does not want to stop: it can
 * be typed before the note exists, and it is how everybody who has used a wiki
 * expects to write one. Neither replaces the other, and the editor offers both.
 *
 * ⚠️ THE PRICE OF NAMING A TITLE is that renaming a note breaks the links that
 * named it. `note_links.wiki_title` keeps what was typed beside what it
 * resolved to precisely so a rename can find them again — see the design doc's
 * Phase 3. Until that is built, a rename silently unresolves them, which is the
 * behaviour every wiki has and the one this extension's `--unwritten` span is
 * already drawn for.
 *
 * ⚠️ THE RESOLVER IS HANDED IN PER RENDER, never resolved from the container.
 * Which board is in scope, and which notes the reader may open, is knowledge
 * the CALLER has — including on the published page, where the reader is a
 * stranger and the answer is "what the publisher can see". See
 * {@see WikiLinkResolver}.
 *
 * @package App\Services\Markdown
 */
final class WikiLinkExtension implements ExtensionInterface
{
    /**
     * @param WikiLinkResolver|null $resolver Null draws every wiki link
     *        unresolved — right for a caller with no board in scope, such as a
     *        task description rendered outside any board.
     */
    public function __construct(private readonly ?WikiLinkResolver $resolver = null)
    {
    }

    /**
     * @param EnvironmentBuilderInterface $environment
     * @return void
     */
    public function register(EnvironmentBuilderInterface $environment): void
    {
        // ⚠️ PRIORITY 100, WHICH IS ABOVE CommonMark's OWN BRACKET PARSERS AND
        // BELOW ITS BACKTICKS. `[` opens a link in standard Markdown
        // (`OpenBracketParser`, 20; `CloseBracketParser`, 30), so at 10 — where
        // this sat until it was measured — the first bracket was claimed before
        // this parser was ever offered the pair, and every `[[Title]]` rendered
        // as literal text. Backticks stay above at 150, so `[[Title]]` inside a
        // code span is still code.
        $environment->addInlineParser(new WikiLinkParser($this->resolver), 100);
        $environment->addRenderer(WikiLink::class, new WikiLinkRenderer());
    }
}
