<?php

namespace App\Support;

use App\Services\Ordering\TextFold;

/**
 * Accent- and case-folding, the PHP side of Postgres's `piju_fold()`.
 *
 * ⚠️ ONE TABLE FOR THREE LANGUAGES: `packages/core/prose/fold.json`, taken
 * from Postgres's own `lower(unaccent(c))` over U+00C0–U+024F and the
 * combining marks, is read here and by core's `prose/fold.ts`.
 * `SearchFoldsAccentsTest` checks it against Postgres, so the match a snippet
 * centres on is the one the query found. Where they ever disagree, find()
 * answers null and the snippet falls back to the head — a lost mark, never a
 * wrong one.
 *
 * Case is {@see TextFold::fold()}, which folds as Postgres's `lower()` does.
 *
 * Folds per character and keeps where each folded character came from, so an
 * expansion (`ß` → `ss`) still maps back to source offsets.
 */
final class Fold
{
    /** @var array<string, string>|null */
    private static ?array $table = null;

    /**
     * @return array<string, string>
     */
    public static function table(): array
    {
        return self::$table ??= json_decode(
            (string) file_get_contents(base_path('packages/core/prose/fold.json')),
            true,
            flags: JSON_THROW_ON_ERROR
        );
    }

    public static function of(string $text): string
    {
        return TextFold::fold(strtr($text, self::table()));
    }

    /**
     * The first folded occurrence of $needle in $text, in $text's characters.
     *
     * @return array{0: int, 1: int}|null [start, length]
     */
    public static function find(string $text, string $needle): ?array
    {
        $needle = self::of($needle);

        if ($needle === '') {
            return null;
        }

        $table = self::table();
        $folded = '';
        $from = [];
        $to = [];

        foreach (mb_str_split($text) as $i => $char) {
            $out = $table[$char] ?? TextFold::fold($char);
            $folded .= $out;

            // A mark that folds to nothing stays with the letter before it.
            if ($out === '' && $to !== []) {
                $to[count($to) - 1] = $i + 1;
            }

            for ($k = mb_strlen($out); $k > 0; $k--) {
                $from[] = $i;
                $to[] = $i + 1;
            }
        }

        $at = mb_strpos($folded, $needle);

        if ($at === false) {
            return null;
        }

        $start = $from[$at];

        return [$start, $to[$at + mb_strlen($needle) - 1] - $start];
    }
}
