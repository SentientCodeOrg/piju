<?php

namespace App\Services;

use App\Contracts\WikiLinkResolver;
use App\Services\Markdown\HeadingAnchors;
use App\Services\Markdown\InlineWrapExtension;
use App\Services\Markdown\MentionExtension;
use App\Services\Markdown\WikiLinkExtension;
use Illuminate\Support\Str;

/**
 * Staff-written Markdown, turned into HTML the drawer can render.
 *
 * `tasks.description` and `task_comments.body` have carried a `Markdown`
 * comment since the product's first migration and were rendered as plain text
 * until now — a heading read as `## Heading` and a link as raw brackets.
 *
 * ⚠️ THE OPTIONS BELOW ARE THE WHOLE SECURITY BOUNDARY, AND THE DEFAULTS ARE
 * NOT SAFE. `Str::markdown($text)` with no options passes raw HTML through
 * (`<img src=x onerror=…>` survives verbatim) and keeps `javascript:` hrefs.
 * Measured, not assumed. This output reaches `innerHTML` in the drawer, so:
 *
 *   - `html_input: strip` — a task description is prose, never markup. Nobody
 *     writing one needs a raw tag, and letting one through is the whole attack.
 *   - `allow_unsafe_links: false` — drops `javascript:`, `data:` and `vbscript:`
 *     hrefs, which no legitimate task link uses.
 *
 * Changing either of those is a security change, not a formatting preference.
 *
 * ⚠️ TWO MARKS BEYOND GFM, added by {@see InlineWrapExtension}: `==highlight==`
 * and `++underline++`. They are here because the editor's toolbar has buttons
 * for them and the store is Markdown — a `<mark>` written by hand is still
 * stripped, since the extension parses markers into nodes and never lets raw
 * HTML through.
 *
 * ⚠️ AND A THIRD, `[[Title]]`, added by {@see WikiLinkExtension} — but ONLY
 * where the CALLER hands in a resolver, because what a title means is a
 * question about a board and this class has never known which one it is
 * rendering for.
 *
 * ⚠️ A FOURTH, `<@18>`, added by {@see MentionExtension} — and UNLIKE the
 * other two, UNCONDITIONALLY. A mention names a person, which is the same
 * fact in a comment, a description or a note; there is no equivalent of "no
 * board in scope" that would make it mean nothing. See `mention-contract.md`.
 *
 * ⚠️ NO RESOLVER MEANS NO WIKI LINKS AT ALL — the brackets stay as prose. The
 * extension used to be registered unconditionally, which drew `[[old rota]]`
 * typed in a TASK COMMENT as an unwritten link: the reader's brackets vanished
 * and their words took link styling, on a surface where a title can never
 * resolve and nothing indexes one. A surface that wants the unwritten look
 * without resolving anything says so by passing
 * {@see Markdown\UnwrittenWikiLinks}, which is what the published page does.
 *
 * @package App\Services
 */
final class TaskMarkdown
{
    /**
     * The strict configuration. Named so a reader can see it is deliberate.
     *
     * @var array<string, mixed>
     */
    private const SAFE = [
        'html_input' => 'strip',
        'allow_unsafe_links' => false,
    ];

    /**
     * Render Markdown to HTML.
     *
     * @param string|null $source
     * @param WikiLinkResolver|null $wiki What `[[Title]]` means on the board
     *        this body belongs to. Null — the default, and what every caller
     *        outside the notes screens passes — leaves `[[Title]]` as the
     *        brackets somebody typed.
     * @return string Empty string for empty input, so a caller can print it
     *         without a null check and a task with no description renders as
     *         nothing rather than as "null".
     */
    public static function render(?string $source, ?WikiLinkResolver $wiki = null): string
    {
        return self::renderWithHeadings($source, $wiki, null)[0];
    }

    /**
     * The same render, plus the headings it gave ids to.
     *
     * ⚠️ ONE PASS, NOT TWO. The contents list has to name ids the document
     * actually has, and the slug rule — lower-cased, punctuation folded, a
     * counter when a heading repeats — is easy to write twice and impossible
     * to keep identical. So the renderer collects as it goes and hands both
     * back; nothing reads the ids back out of the HTML.
     *
     * ⚠️ AND `$anchorPrefix` IS NULL FOR EVERY CALLER BUT A NOTE. Ids minted
     * from headings collide quietly: two bodies with a "Notes" heading on one
     * page would be two elements with one id, and every anchor would land on
     * the first. A prefix per note keeps them apart; null leaves the output
     * byte-for-byte what it was, which matters because this HTML seeds the
     * editor.
     *
     * @param string|null $source
     * @param WikiLinkResolver|null $wiki
     * @param string|null $anchorPrefix
     * @return array{0: string, 1: array<int, array{level: int, id: string, text: string}>}
     */
    public static function renderWithHeadings(
        ?string $source,
        ?WikiLinkResolver $wiki = null,
        ?string $anchorPrefix = null,
    ): array {
        $text = trim((string) $source);

        if ($text === '') {
            return ['', []];
        }

        // ⚠️ MentionExtension IS HERE UNCONDITIONALLY, beside InlineWrapExtension
        // — see the class header. Every one of this method's callers gets it,
        // with no signature of theirs touched.
        $extensions = [new InlineWrapExtension(), new MentionExtension()];

        // ⚠️ ONLY WHERE A CALLER ASKED. See the class header: registering this
        // for every body turned brackets typed on a task into link-styled
        // prose that could never resolve.
        if ($wiki !== null) {
            $extensions[] = new WikiLinkExtension($wiki);
        }

        $anchors = $anchorPrefix === null ? null : new HeadingAnchors($anchorPrefix);

        if ($anchors !== null) {
            $extensions[] = $anchors;
        }

        $html = Str::markdown($text, self::SAFE, $extensions);

        return [$html, $anchors === null ? [] : $anchors->headings()];
    }
}
