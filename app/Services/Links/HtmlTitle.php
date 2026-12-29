<?php

namespace App\Services\Links;

/**
 * The name of a page, read out of the first few kilobytes of it.
 *
 * ⚠️ REGEX OVER `<head>`, DELIBERATELY, AND ONLY OVER `<head>`. The input here
 * is a TRUNCATED document — {@see LinkTitleResolver} stops reading at 64KB, so
 * the last tag is usually cut in half — and a real parser's answer to a cut
 * document is either an exception or a silent repair that invents structure.
 * What is wanted is four attributes out of a handful of `<meta>` tags and the
 * text of one `<title>`; that is a scan, not a parse, and a scan cannot be
 * confused by markup it never reaches.
 *
 * ⚠️ NOTHING HERE IS TRUSTED AS MARKUP. The result is a plain string that goes
 * into a task title or into the text half of a Markdown link — never into
 * HTML — and it is entity-decoded, stripped of control characters and capped
 * before it leaves. A page whose `<title>` is `<script>` is a page with a
 * strange name, not a page that runs anything.
 *
 * @package App\Services\Links
 */
final class HtmlTitle
{
    /**
     * Longest title kept. `tasks.title` is a varchar(255) and a link's text
     * half wants to be shorter than that anyway — a page whose name runs past
     * this is a page with a sentence for a name.
     */
    public const MAX_LENGTH = 200;

    /**
     * Read a title out of a document.
     *
     * The order is what every reader of these pages uses: the Open Graph name
     * is the one the page's author chose for sharing, `twitter:title` is the
     * same idea from the other big consumer, and `<title>` is what is left —
     * often the name plus the site's own name after a pipe, which is why it is
     * last rather than first.
     *
     * @param string $html Raw bytes, possibly truncated mid-tag.
     * @param string|null $contentType The Content-Type header, for its charset.
     * @return string|null The page's name, or null if it names itself nothing.
     */
    public static function from(string $html, ?string $contentType = null): ?string
    {
        $document = self::toUtf8($html, $contentType);
        $head = self::head($document);

        // ⚠️ EACH CANDIDATE IS TIDIED BEFORE IT IS ACCEPTED, and this is the
        // whole reason the chain is a loop rather than a `??`. Emptiness is not
        // decided by the raw attribute — a template that stringifies an unset
        // CMS field ships `content="&#8203;"`, which is non-blank to `trim()`
        // and nothing at all once entities are decoded and zero-width marks
        // stripped. Taking that as the answer reported `no_title` for a page
        // whose `<title>` names it perfectly well, and cached that for an hour.
        foreach ([
            self::metaContent($head, 'og:title'),
            self::metaContent($head, 'twitter:title'),
            self::titleTag($head),
        ] as $candidate) {
            if ($candidate === null) {
                continue;
            }

            $title = self::tidy($candidate);

            if ($title !== '') {
                return $title;
            }
        }

        return null;
    }

    /**
     * Everything up to `</head>`, or the whole document if the tag never
     * arrived — which on a truncated page is the usual case.
     *
     * Bounding the scan matters: a page can carry `og:title` inside a comment,
     * a template or an embedded SVG halfway down, and the point of reading the
     * head is to read what the page says about ITSELF.
     *
     * @param string $document
     * @return string
     */
    private static function head(string $document): string
    {
        $end = stripos($document, '</head>');

        return $end === false ? $document : substr($document, 0, $end);
    }

    /**
     * The `content` of the first `<meta>` naming `$property`.
     *
     * ⚠️ `property=` AND `name=`. Open Graph specifies the first and roughly
     * half the web writes the second; a scan that knows only one of them misses
     * a lot of perfectly ordinary pages.
     *
     * @param string $head
     * @param string $property
     * @return string|null
     */
    private static function metaContent(string $head, string $property): ?string
    {
        if (preg_match_all('/<meta\b[^>]*>/i', $head, $matches) === false) {
            return null;
        }

        foreach ($matches[0] as $tag) {
            $attributes = self::attributes($tag);
            $named = $attributes['property'] ?? $attributes['name'] ?? '';

            // ⚠️ AN EMPTY `content` IS AN ABSENT ONE. A page that ships
            // `og:title=""` from a template it did not fill in still has a
            // perfectly good `<title>`, and taking the empty one would leave
            // the reader with no name at all.
            if (strtolower($named) === $property && trim((string) ($attributes['content'] ?? '')) !== '') {
                return $attributes['content'];
            }
        }

        return null;
    }

    /**
     * The text of the `<title>` element.
     *
     * @param string $head
     * @return string|null
     */
    private static function titleTag(string $head): ?string
    {
        if (preg_match('/<title\b[^>]*>(.*?)<\/title>/is', $head, $match) !== 1) {
            return null;
        }

        return $match[1];
    }

    /**
     * One tag's attributes, lower-cased keys, quoted or bare.
     *
     * @param string $tag
     * @return array<string, string>
     */
    private static function attributes(string $tag): array
    {
        $attributes = [];

        if (preg_match_all('/([a-z][\w:-]*)\s*=\s*("[^"]*"|\'[^\']*\'|[^\s"\'>]+)/i', $tag, $matches, PREG_SET_ORDER) === false) {
            return $attributes;
        }

        foreach ($matches as $match) {
            $value = $match[2];

            if ($value !== '' && ($value[0] === '"' || $value[0] === "'")) {
                $value = substr($value, 1, -1);
            }

            $attributes[strtolower($match[1])] = $value;
        }

        return $attributes;
    }

    /**
     * The document as UTF-8.
     *
     * ⚠️ THE HEADER FIRST, THE TAG SECOND, AND WINDOWS-1252 FOR LATIN-1. A page
     * declaring `iso-8859-1` almost never means it — browsers have treated that
     * label as Windows-1252 since long before any of these pages were written,
     * and reading it literally turns every curly quote into a control
     * character.
     *
     * @param string $html
     * @param string|null $contentType
     * @return string
     */
    private static function toUtf8(string $html, ?string $contentType): string
    {
        $charset = self::charsetOf((string) $contentType) ?? self::declaredCharset($html) ?? 'utf-8';
        $charset = strtolower(trim($charset));

        if ($charset === 'iso-8859-1' || $charset === 'latin1' || $charset === 'us-ascii') {
            $charset = 'windows-1252';
        }

        if ($charset === 'utf-8' || $charset === 'utf8') {
            // ⚠️ STILL SCRUBBED. The read stops at a byte count, so the last
            // character of a truncated document is regularly half of one — and
            // an invalid sequence is what makes `preg_match` with `/u` fail
            // silently later on.
            return mb_convert_encoding($html, 'UTF-8', 'UTF-8');
        }

        if (!in_array($charset, array_map('strtolower', mb_list_encodings()), true)) {
            return mb_convert_encoding($html, 'UTF-8', 'UTF-8');
        }

        return mb_convert_encoding($html, 'UTF-8', $charset);
    }

    /**
     * The charset named in a Content-Type header.
     *
     * @param string $contentType
     * @return string|null
     */
    private static function charsetOf(string $contentType): ?string
    {
        if (preg_match('/charset\s*=\s*"?([\w-]+)"?/i', $contentType, $match) !== 1) {
            return null;
        }

        return $match[1];
    }

    /**
     * The charset the document declares about itself, in either spelling.
     *
     * Read out of the raw bytes: every encoding this matters for agrees with
     * ASCII on the characters a meta tag is written in.
     *
     * @param string $html
     * @return string|null
     */
    private static function declaredCharset(string $html): ?string
    {
        $head = substr($html, 0, 4096);

        if (preg_match('/<meta\b[^>]*\bcharset\s*=\s*["\']?([\w-]+)/i', $head, $match) === 1) {
            return $match[1];
        }

        if (preg_match('/<meta\b[^>]*http-equiv\s*=\s*["\']?content-type["\']?[^>]*>/i', $head, $tag) === 1) {
            return self::charsetOf($tag[0]);
        }

        return null;
    }

    /**
     * Entities decoded, markup and whitespace flattened, capped.
     *
     * @param string $raw
     * @return string
     */
    private static function tidy(string $raw): string
    {
        // A `<title>` legitimately contains no markup, but pages put `<span>`
        // in one anyway. Tags out first, so their innards do not run together.
        $text = preg_replace('/<[^>]*>/', ' ', $raw) ?? $raw;
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');

        // Control characters, zero-width marks and the bidi overrides that make
        // a title read as something other than what it is.
        $text = preg_replace('/[\x{0000}-\x{0008}\x{000b}\x{000c}\x{000e}-\x{001f}\x{007f}\x{200b}-\x{200f}\x{202a}-\x{202e}\x{2066}-\x{2069}\x{feff}]/u', '', $text) ?? $text;
        $text = trim((string) preg_replace('/\s+/u', ' ', $text));

        if (mb_strlen($text) > self::MAX_LENGTH) {
            $text = rtrim(mb_substr($text, 0, self::MAX_LENGTH - 1)) . '…';
        }

        return $text;
    }
}
