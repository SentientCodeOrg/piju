<?php

namespace App\Services\Markdown;

use League\CommonMark\Environment\EnvironmentBuilderInterface;
use League\CommonMark\Extension\CommonMark\Node\Block\Heading;
use League\CommonMark\Extension\CommonMark\Node\Inline\HtmlInline;
use League\CommonMark\Extension\ExtensionInterface;
use League\CommonMark\Node\Node;
use League\CommonMark\Node\StringContainerHelper;
use League\CommonMark\Renderer\ChildNodeRendererInterface;
use League\CommonMark\Renderer\NodeRendererInterface;
use League\CommonMark\Util\HtmlElement;
use Stringable;

/**
 * Gives every heading in one body an `id`, and remembers what it gave.
 *
 * A note that has grown headings is a note somebody scrolls looking for one of
 * them. An `id` is what makes a contents list able to jump, and nothing in
 * Markdown produces one — so this renders the heading itself rather than
 * post-processing the HTML, which would mean parsing our own output to add an
 * attribute we could have written in the first place.
 *
 * ⚠️ OFF UNLESS A PREFIX IS ASKED FOR, and `TaskMarkdown` passes one only for a
 * note. A task description and a comment are rendered on pages that already
 * hold other prose, and ids minted from headings are exactly the kind of thing
 * that collides quietly: two bodies with a "Notes" heading on one page would be
 * two elements with one id, and every anchor to it would land on the first.
 *
 * ⚠️ THE COLLECTOR IS THE POINT, not a convenience. The list is built from what
 * was actually rendered — the same slugs, in document order, deduped by the
 * same counter — so a contents entry cannot name an id the document does not
 * have. Reading the ids back out of the HTML afterwards would be a second
 * implementation of the slug rule, and the two would drift.
 *
 * @package App\Services\Markdown
 */
final class HeadingAnchors implements ExtensionInterface, NodeRendererInterface
{
    /**
     * `['level' => int, 'id' => string, 'text' => string]`, in document order.
     *
     * @var array<int, array{level: int, id: string, text: string}>
     */
    private array $found = [];

    /**
     * Slugs already used, and how many times.
     *
     * @var array<string, int>
     */
    private array $used = [];

    /**
     * @param string $prefix Prepended to every id, so two bodies on one page
     *        cannot mint the same one. `TaskMarkdown` passes the note's own.
     */
    public function __construct(private readonly string $prefix)
    {
    }

    /**
     * @param EnvironmentBuilderInterface $environment
     * @return void
     */
    public function register(EnvironmentBuilderInterface $environment): void
    {
        // ⚠️ ABOVE CommonMark's OWN HEADING RENDERER, which is registered at 0.
        // Renderers are not chained — the highest priority one renders — so
        // this replaces it rather than decorating it, and it has to reproduce
        // what that one does with `attributes` as well as adding the id.
        $environment->addRenderer(Heading::class, $this, 10);
    }

    /**
     * @param Node $node
     * @param ChildNodeRendererInterface $childRenderer
     * @return Stringable
     */
    public function render(Node $node, ChildNodeRendererInterface $childRenderer): Stringable
    {
        Heading::assertInstanceOf($node);

        /** @var Heading $node */
        $level = $node->getLevel();
        $inner = $childRenderer->renderNodes($node->children());
        $id = $this->idFor($this->plain($node));

        $this->found[] = [
            'level' => $level,
            'id' => $id,
            // The words with no markup at all: a contents list is a list of
            // labels, and `**bold**` inside one is the writer emphasising
            // something within the prose rather than within the index.
            'text' => $this->plain($node),
        ];

        // Whatever the document already put on the heading, plus the id. An
        // extension that set `attributes` before this one runs would otherwise
        // lose them.
        $attrs = $node->data->get('attributes');
        $attrs = is_array($attrs) ? $attrs : [];
        $attrs['id'] = $id;

        return new HtmlElement('h' . $level, $attrs, $inner);
    }

    /**
     * The headings this render produced, in order.
     *
     * @return array<int, array{level: int, id: string, text: string}>
     */
    public function headings(): array
    {
        return $this->found;
    }

    /**
     * A heading's words, with every mark taken off.
     *
     * ⚠️ `StringContainerHelper::getChildText()`, NOT A HAND-ROLLED WALK. This
     * used to loop `$node->iterator()` itself and keep whatever answered
     * `method_exists($child, 'getLiteral')` — duck typing that quietly missed
     * `WikiLink`, which has no children and (until it implemented
     * `StringContainerInterface`) no literal either: a heading that was only
     * `[[Cash-up]]` gave a blank contents row and an id that fell back to a
     * positional `h1`/`h2`, so a deep link somebody had pasted broke on the
     * next edit that reordered the headings above it. This helper is
     * CommonMark's own answer to "every node that can state its own plain
     * text" — its `HeadingPermalink` and `TableOfContents` extensions use it
     * for this identical job — so a future inline that wants to contribute
     * words to a heading answers the interface instead of `plain()` growing
     * another special case.
     *
     * @param Heading $node
     * @return string
     */
    private function plain(Heading $node): string
    {
        // ⚠️ RAW HTML IS NOT WORDS. Underline is stored as `<u>…</u>`, an HtmlInline node whose literal
        // text getChildText() would copy in — `## Plan <u>this</u> week` became `plan-u-this-u-week`
        // and a contents label showing the tags. Core's `anchorFor()` never counted them.
        return trim(preg_replace('/\s+/u', ' ', StringContainerHelper::getChildText($node, [HtmlInline::class])) ?? '');
    }

    /**
     * The id for one heading: prefix, slug, and a counter when it repeats.
     *
     * ⚠️ A REPEATED HEADING GETS `-2`, NOT A HASH. Two sections called "Notes"
     * is ordinary writing, and an id nobody can read is an id nobody can link
     * to by hand — which somebody will want to do the first time they paste a
     * deep link into a message.
     *
     * ⚠️ AND A HEADING WITH NO LETTERS IN IT STILL GETS ONE. `## 2026` slugs
     * fine; `## ✳` does not, and an empty slug would make every such heading
     * the same element. They fall back to their position.
     *
     * @param string $text
     * @return string
     */
    private function idFor(string $text): string
    {
        $slug = strtolower(trim((string) preg_replace('/[^\p{L}\p{N}]+/u', '-', $text), '-'));

        if ($slug === '') {
            $slug = 'h' . (count($this->found) + 1);
        }

        $seen = $this->used[$slug] ?? 0;
        $this->used[$slug] = $seen + 1;

        return $this->prefix . $slug . ($seen === 0 ? '' : '-' . ($seen + 1));
    }
}
