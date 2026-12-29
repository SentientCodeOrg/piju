<?php

namespace App\Support;

/**
 * The language the machine says it reads in.
 *
 * ⚠️ THIS IS THE OS LANGUAGE, NOT A GUESS AT IT. `Accept-Language` is built by
 * the browser out of the system's own language list — macOS System Settings,
 * Windows regional settings, Android and iOS language order — so the header on
 * the very first request already carries the answer. That matters more here
 * than anywhere else: the page that has to be in the reader's language is the
 * FIRST one they ever see, and there is no account to ask and no script that
 * has run yet.
 *
 * ⚠️ WHICH IS WHY THERE IS NO HIDDEN FIELD, unlike {@see BrowserTimezone}. The
 * zone genuinely is not knowable from a request — `Intl` is the only thing that
 * has it, so it has to be posted back and the first page is drawn in the wrong
 * zone. The language is knowable before a byte of HTML is written, so a
 * `navigator.language` field would be a second, later, worse answer to a
 * question already answered.
 *
 * ⚠️ AND IT IS A HINT, NEVER A SETTING. Nothing here is written to a column:
 * {@see \App\Http\Middleware\SetUserLocale} reads it per request, below the
 * person's own choice and below their workspace's. A header that fills in
 * `language_preference` would be a laptop taken abroad, or one office machine
 * borrowed for an afternoon, silently rewriting what somebody chose — the same
 * trap `BrowserTimezone` avoids by only ever filling a null.
 *
 * @package App\Support
 */
final class BrowserLocale
{
    /**
     * ⚠️ AN UNTRUSTED HEADER OF ANY LENGTH. Anything can send this, so the
     * work done on it is bounded before it is parsed rather than after: a
     * megabyte of comma-separated junk must cost a substring and a refusal.
     * Real headers run to a few dozen bytes and a handful of entries.
     */
    private const MAX_LENGTH = 512;

    /** How many preferences are worth considering at all. */
    private const MAX_ENTRIES = 20;

    /**
     * The best language in the header that this application actually carries.
     *
     * ⚠️ IN THE READER'S ORDER, NOT THE HEADER'S. `q` is what says "Italian,
     * but English will do", and the entries do not arrive sorted — Chrome sends
     * them highest-first, Safari mostly does, and a proxy that rebuilds the
     * header need not. Reading them in transmission order would answer English
     * to `en;q=0.2,it;q=0.9`, which is the exact case the parameter exists for.
     *
     * ⚠️ AND A REGION FALLS BACK TO ITS LANGUAGE. `it-CH` ships nothing here,
     * and answering null to somebody whose machine is set to Swiss Italian
     * because the tag has a country on it would be absurd — so each entry is
     * asked for as `it-CH`, legacy `it_CH`, and then `it`, before the next one is
     * considered. That order matters the moment a regional variant ships: a
     * reader asking for `pt-BR` must not be answered `pt` while `pt-BR` is on
     * disk.
     *
     * @param string|null $header The raw `Accept-Language`.
     * @return string|null A shipped tag, or null when nothing in it is shipped.
     */
    public static function negotiate(?string $header): ?string
    {
        foreach (self::preferences($header) as $tag) {
            foreach (self::candidates($tag) as $candidate) {
                if (Locales::isShipped($candidate)) {
                    return $candidate;
                }
            }
        }

        return null;
    }

    /**
     * The header's tags, best first.
     *
     * @param string|null $header
     * @return string[] Raw tags, still in the header's own spelling.
     */
    private static function preferences(?string $header): array
    {
        if (!is_string($header) || $header === '' || strlen($header) > self::MAX_LENGTH) {
            return [];
        }

        $ranked = [];
        $seen = 0;

        foreach (explode(',', $header) as $entry) {
            if ($seen >= self::MAX_ENTRIES) {
                break;
            }

            $parts = explode(';', $entry);
            $tag = trim($parts[0]);

            // ⚠️ `*` IS NOT A LANGUAGE. It means "anything will do", which is
            // an answer about the reader's tolerance and not about the reader —
            // taking it as a tag would make `isShipped('*')` the thing standing
            // between a wildcard and a path on disk.
            if ($tag === '' || $tag === '*') {
                continue;
            }

            // ⚠️ ORDER IS THE TIE-BREAK, AND IT HAS TO SURVIVE THE SORT.
            // `usort` is not stable for equal keys, so `en-GB,en` — no `q` on
            // either, both weighted 1.0 — could come back reversed. The
            // position rides along in the key and settles every tie the way
            // the header wrote it.
            $ranked[] = [self::quality($parts), $seen, $tag];
            $seen++;
        }

        usort(
            $ranked,
            static fn (array $a, array $b): int => $b[0] <=> $a[0] ?: $a[1] <=> $b[1]
        );

        return array_map(static fn (array $row): string => $row[2], $ranked);
    }

    /**
     * The `q=` weight on one entry, 1.0 when it carries none.
     *
     * ⚠️ `q=0` MEANS "NOT THIS ONE", explicitly — it is how a header refuses a
     * language rather than merely not asking for it. Kept as a number and
     * dropped by the caller's own comparison rather than special-cased, since
     * a zero-weighted entry sorts last and is only ever reached when nothing
     * better shipped.
     *
     * @param string[] $parts The entry, already split on `;`.
     * @return float
     */
    private static function quality(array $parts): float
    {
        foreach (array_slice($parts, 1) as $param) {
            [$name, $value] = array_pad(explode('=', $param, 2), 2, '');

            if (strtolower(trim($name)) !== 'q') {
                continue;
            }

            $weight = (float) trim($value);

            return $weight > 0.0 && $weight <= 1.0 ? $weight : 0.0;
        }

        return 1.0;
    }

    /**
     * One header tag, in the shapes this application's `lang/` directory uses.
     *
     * ⚠️ THE HYPHEN IS THE HEADER'S AND THE UNDERSCORE IS OURS. `Accept-Language`
     * is `it-IT` (RFC 5646) and the directories are `it_IT`
     * ({@see Locales::TAG}), so a tag handed across untranslated matches
     * nothing and every regional reader silently falls to the configured
     * default.
     *
     * @param string $tag
     * @return string[] Most specific first; empty when the tag is not a tag.
     */
    private static function candidates(string $tag): array
    {
        $bits = explode('-', str_replace('_', '-', $tag));

        $language = strtolower($bits[0]);

        if (preg_match('/^[a-z]{2,3}$/', $language) !== 1) {
            return [];
        }

        // This catalog uses classical Provençal; generic Occitan and explicit
        // Mistralian preferences must not be mistaken for that written standard.
        if (preg_match('/^oc-provenc(?:-grclass)?$/i', str_replace('_', '-', $tag)) === 1) {
            return ['oc-provenc', 'oc'];
        }

        // Prefer a script-specific catalogue; an explicit traditional script must
        // never select Simplified Chinese just because its region is CN.
        $script = isset($bits[1]) && preg_match('/^[A-Za-z]{4}$/', $bits[1]) === 1
            ? ucfirst(strtolower($bits[1])) : null;
        $region = $script !== null ? ($bits[2] ?? null) : ($bits[1] ?? null);
        $region = is_string($region) && preg_match('/^[A-Za-z]{2}$/', $region) === 1
            ? strtoupper($region) : null;
        $candidates = $script === null ? [] : [$language.'-'.$script];
        if ($region !== null && !($language === 'zh' && $script === 'Hant')) {
            $candidates[] = $language.'-'.$region;
            $candidates[] = $language.'_'.$region;
        }
        if ($language === 'zh' && ($script === 'Hans' || ($script === null && ($region === null || in_array($region, ['CN', 'SG'], true))))) {
            $candidates[] = 'zh-Hans';
        }
        if ($language === 'no') $candidates[] = 'nb';
        if ($language === 'pt') {
            $candidates[] = 'pt-PT';
        }
        $candidates[] = $language;
        return $candidates;
    }
}
