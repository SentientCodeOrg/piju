<?php

namespace App\Services\Markdown;

use App\Services\MentionNames;
use League\CommonMark\Environment\EnvironmentBuilderInterface;
use League\CommonMark\Event\DocumentParsedEvent;
use League\CommonMark\Extension\CommonMark\Node\Inline\Image;
use League\CommonMark\Extension\ExtensionInterface;
use League\CommonMark\Node\Inline\Newline;
use League\CommonMark\Node\NodeIterator;
use League\CommonMark\Node\StringContainerInterface;

/**
 * `<@18>` — naming somebody by id. See `mention-contract.md` for why the
 * stored form is an id and not `@handle`.
 *
 * ⚠️ REGISTERED UNCONDITIONALLY, UNLIKE {@see WikiLinkExtension}. A wiki link
 * means nothing without a board to resolve titles against, so
 * {@see TaskMarkdown} only wires it in when a caller hands one in. A mention
 * means the same thing everywhere a body can hold one — a comment, a
 * description, a note — so every one of `TaskMarkdown`'s 21 call sites gets
 * this extension with no signature of theirs touched.
 *
 * ⚠️ PRIORITY 100, MEASURED AGAINST THE PARSERS THAT ALSO TRIGGER ON `<`.
 * CommonMark's core registers, among others: `BacktickParser` at 150,
 * `AutolinkParser` at 50 and `HtmlInlineParser` at 40 — see
 * `CommonMarkCoreExtension::register()`. `html_input: strip` is in play on
 * every body this renders, so losing the race to `HtmlInlineParser` would not
 * draw a mention wrong, it would draw NOTHING: the "tag" gets parsed, then
 * stripped at render time, exactly the failure {@see WikiLinkExtension}'s own
 * docblock describes for `[[Title]]` losing to the wrong parser.
 *
 * Checked, not assumed, that this race is even live: `AutolinkParser` only
 * matches `<scheme:...>` or `<local@domain>` with a NON-EMPTY local part
 * before the `@` — `<@18>` has none, so its regex cannot match at all.
 * `HtmlInlineParser` matches `RegexHelper::PARTIAL_TAGNAME`, which requires a
 * letter immediately after `<` — `@` is not one. Neither parser can claim
 * this text at any priority. 100 is set anyway, both because a future
 * CommonMark release owes this class nothing and because it keeps every `<`
 * -triggered extension in this codebase reading the same way: above the two
 * parsers competing for `<`, below the one thing that must still win,
 * backticks — `MentionCodeSpanTest` pins `` `<@18>` `` staying literal code
 * rather than becoming a chip.
 *
 * ⚠️ THE NAME IS RESOLVED HERE, IN ONE BATCH, NOT BY {@see MentionParser} OR
 * {@see MentionRenderer}. `DocumentParsedEvent` fires once the whole body is
 * parsed and every `Mention` node exists — {@see MarkdownParser::parse()}
 * dispatches it before rendering ever starts — so this is the one place that
 * can see every id a body names at once and ask {@see HostDirectory::users()}
 * for all of them in a single round trip, the same way
 * {@see \App\Http\Controllers\TaskController::mentionsIn()} batches a
 * drawer's.
 *
 * @package App\Services\Markdown
 */
final class MentionExtension implements ExtensionInterface
{
    /**
     * @param EnvironmentBuilderInterface $environment
     * @return void
     */
    public function register(EnvironmentBuilderInterface $environment): void
    {
        $environment->addInlineParser(new MentionParser(), 100);
        $environment->addRenderer(Mention::class, new MentionRenderer());
        $environment->addEventListener(DocumentParsedEvent::class, $this->resolve(...));
    }

    /**
     * Every `Mention` this body named, resolved in one round trip.
     *
     * @param DocumentParsedEvent $event
     * @return void
     */
    private function resolve(DocumentParsedEvent $event): void
    {
        $mentions = [];

        foreach (new NodeIterator($event->getDocument()) as $node) {
            if ($node instanceof Mention) {
                $mentions[] = $node;
            }
        }

        if ($mentions === []) {
            return;
        }

        $ids = array_values(array_unique(array_map(
            static fn (Mention $mention): int => $mention->id(),
            $mentions
        )));

        // ⚠️ THE FILTER AND THE LOOKUP BOTH LIVE IN `MentionNames`, NOT HERE,
        // AND THAT IS THE WHOLE POINT OF IT. This class had the access filter
        // and `TaskMentions::plain()` — the same resolution for surfaces that
        // draw words instead of markup — did not, so the two disagreed about
        // the same body under the same context. One place to ask means they
        // cannot drift again. See that class for why the filter exists and
        // what `appViewerIds()` buys.
        $names = app(MentionNames::class)->forIds($ids);


        foreach ($mentions as $mention) {
            // Explicitly, even to null — see Mention's own docblock on why
            // "not yet resolved" and "resolves to nobody" must never be the
            // same unset state by the time anything renders this node.
            $mention->resolveTo($names[$mention->id()] ?? null);

            for ($up = $mention->parent(); $up !== null; $up = $up->parent()) {
                if ($up instanceof Image) {
                    $up->data->set('attributes/data-alt', self::altSource($up));
                }
            }
        }
    }

    /**
     * An image's alt as typed, with every mention as its `<@18>`.
     *
     * ⚠️ THE `alt` ATTRIBUTE SPELLS A MENTION AS THE PERSON'S NAME, and the
     * editor's serialiser saves what it reads: `![<@18>](…)` came back as
     * `![@Nika Anglani](…)`, the id gone and a name stored in its place, which
     * erasure cannot find. `data-alt` carries the ids for the serialiser
     * (`web/rich/text.ts`); `alt` stays the words a reader hears. A literal
     * `\` and `<` are escaped with a backslash, so typed `\<@18>` text cannot
     * come back as a mention. `ImageRenderer::getAltText()`'s walk, and
     * `packages/core/prose/html.ts` writes the same.
     */
    private static function altSource(Image $image): string
    {
        $source = '';

        foreach (new NodeIterator($image) as $node) {
            if ($node instanceof Mention) {
                $source .= '<@' . $node->id() . '>';
            } elseif ($node instanceof StringContainerInterface) {
                $source .= preg_replace('/[\\\\<]/', '\\\\$0', $node->getLiteral());
            } elseif ($node instanceof Newline) {
                $source .= ' ';
            }
        }

        return $source;
    }
}
