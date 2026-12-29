<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Turning what somebody typed into a search box into a LIKE needle.
 *
 * ⚠️ `%` AND `_` ARE OPERATORS IN A LIKE, and a search box hands them over as
 * ordinary typing. Unescaped, a lone `%` matches every row the reader can see —
 * a picker that quietly answers "all of them" — and `report_v2` also matches
 * `reportXv2`. The value is bound either way, so this is a wrong result set
 * rather than an injection, which is exactly why it survives review: nothing
 * fails, the answer is merely too big.
 *
 * ⚠️ THE BACKSLASH IS REPLACED FIRST, or it escapes the escapes added after it
 * and `\` in a search term breaks the next character instead of matching
 * itself. Order is the whole subtlety here, and it is the reason this lives in
 * one place: it was written out six times across the app, in two spellings,
 * each with its own comment explaining the same ordering.
 *
 * @package App\Support
 */
final class LikeSearch
{
    /**
     * Escape the wildcards LIKE would otherwise honour.
     *
     * Use this when the caller supplies its own `%` — a prefix match, say.
     *
     * @param string $value What the reader typed.
     * @return string
     */
    public static function escape(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }

    /**
     * A needle matching rows that CONTAIN what the reader typed.
     *
     * @param string $value What the reader typed.
     * @return string `%…%`, with the term's own metacharacters escaped.
     */
    public static function contains(string $value): string
    {
        return '%' . self::escape($value) . '%';
    }

    /**
     * The operator a search box means.
     *
     * ⚠️ `LIKE` IS CASE-SENSITIVE ON POSTGRESQL AND WAS NOT ON MySQL, which is
     * where every search in this product was written. `utf8mb4_unicode_ci` — the
     * `_ci` is "case-insensitive" — made `LIKE '%keep%'` match "Keep them."
     * for free; here it does not, so the product's eleven search boxes quietly
     * became case-sensitive in the port. Typing `keep` found nothing that said
     * `Keep`, which reads as "search is broken" rather than as a collation.
     *
     * ⚠️ IT IS A METHOD RATHER THAN A CONSTANT so the answer can follow the
     * connection if this product is ever hosted on MySQL again — where `ILIKE`
     * is a syntax error, not a slower `LIKE`.
     *
     * @return string
     */
    public static function operator(): string
    {
        return DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
    }

    /**
     * An accent- and case-blind CONTAINS on a notes or tasks text column, for
     * `whereRaw($sql, [self::contains($term)])`.
     *
     * Every search over a note's title/body or a task's title/description goes
     * through this, so "cafe" finds "Café" (dev-docs/2026-09-30-notes-improvements.md
     * D6). `piju_fold()` is `lower(public.unaccent(…))`, and the four trigram
     * indexes on those columns are built over `piju_fold(col)`, so the
     * expression here must stay byte-for-byte that call or the planner walks
     * the table. unaccent and lower leave `%`, `_` and `\` alone, so
     * contains()'s escaping survives the fold.
     *
     * @param string $column A column name from code, never from input.
     * @return string
     */
    public static function folded(string $column): string
    {
        if (preg_match('/^[a-z_]+(\.[a-z_]+)?$/', $column) !== 1) {
            throw new \InvalidArgumentException("Not a column: {$column}");
        }

        return "piju_fold({$column}) like piju_fold(?) escape '\\'";
    }
}
