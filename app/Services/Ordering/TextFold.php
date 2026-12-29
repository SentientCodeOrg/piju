<?php

namespace App\Services\Ordering;

/**
 * The case fold a comparison is taken under — written once, so the SQL half and
 * the PHP half of the same comparison cannot answer differently.
 *
 * ⚠️ **IT STARTED AS AN ORDERING'S FOLD AND IT IS NOT ONLY THAT.** The first
 * caller was {@see \App\Services\TaskSort}, where the two folds disagreeing
 * put half a page in one order and half in the other. The same two case tables
 * were then found under eight EQUALITY tests — `Invitations::create()`'s
 * already-a-member guard, the address-is-free
 * guards in {@see \App\Services\Identities\IdentityDirectory} and
 * {@see \App\Services\Auth\EmailConfirmations}, and the duplicate-name
 * guards on labels, fields and note shelves — each folding a needle with
 * `mb_strtolower()` and comparing it against `lower(column)`. A disagreement
 * there is not a wrong order, it is a row that EXISTS and is not found: a
 * guard that fails open, a colleague the People page reports as unknown, a
 * second account for somebody who already has one.
 *
 * `RankOrder`'s problem, one column over. That class exists because PHP's
 * `<=>` and every database collation disagree about two numeric strings; this
 * one exists because PHP's `mb_strtolower()` and PostgreSQL's `lower()`
 * disagree about which letters have a lowercase and what it is. Both
 * disagreements are silent, both produce half a page in one order and half in
 * the other, and neither raises anything.
 *
 * ⚠️ **THE DIVERGENCE IS REAL AND IT IS PRODUCT DATA.** Measured against this
 * cluster (`postgres:17`, `en_US.utf8`, the image both `docker-compose.yml`
 * and `docker-compose.prod.yml` name) by
 * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()},
 * which sweeps every Unicode scalar value rather than trusting this list:
 *
 *   - **U+0130 `İ`** — `lower()` answers `i`; `mb_strtolower()` answers
 *     `i` + U+0307. Turkish and Azerbaijani titles and personal names carry
 *     it, so this is the one that bites: three own-board tasks `Ionic draft`,
 *     `izmir review`, `İstanbul trip` come back in a different ORDER under the
 *     two folds, which for a bounded page means a different SET.
 *   - **Final sigma** — `mb_strtolower('ΟΔΟΣ')` is `οδος`, with U+03C2 at the
 *     end; `lower()` answers `οδοσ`. mbstring applies Unicode's Final_Sigma
 *     context rule and `lower()` does not, because it maps one codepoint at a
 *     time. A per-codepoint sweep cannot see this one at all.
 *   - **29 codepoints where mbstring's Unicode tables are newer than the
 *     cluster's** — U+A7CE, U+A7D2, U+A7D4 (Latin epigraphic) and
 *     U+16EA0–U+16EB8 (Medefaidrin). mbstring lowercases them; `lower()`
 *     leaves them alone.
 *
 * ⚠️ **PHP IS THE SIDE THAT MOVES, AND HERE IS WHY.** The database is the side
 * doing this at scale — {@see \App\Services\MyTaskQuery::bounded()} folds
 * every candidate row inside an `ORDER BY`, which is also the expression an
 * index would one day have to match — so a fold expressed as a PL/pgSQL
 * function reproducing mbstring would be a per-row call the planner cannot
 * inline and no index can serve, and it would have to be maintained against
 * every PHP upgrade besides. `lower()` is what the database will do to its own
 * text whatever we write; PHP's fold is the half we control. So
 * {@see \App\Services\TaskSort} folds the way `lower()` folds.
 *
 * ⚠️ **AND THAT CHANGES THE UNBOUNDED BLADE ORDER TOO, WHICH IS THE POINT.**
 * `TaskSort` is what `/mine` still renders through, so a title carrying one of
 * the codepoints above now files where the database files it — one order, not
 * two. It changes nothing for any other string: outside those codepoints this
 * method and `mb_strtolower()` are the same function, which is what the sweep
 * asserts.
 *
 * ⚠️ **NOT THE ANSWER EVERY FOLD IN THIS PRODUCT WANTS.**
 * {@see \App\Services\NoteWikiLinks::fold()} has the same two case tables in
 * front of it and resolves it the OTHER way — it keeps the comparison wholly
 * in PHP and never asks the database to fold anything — and it is right to,
 * because nothing there needs a database ORDER BY to agree with it. Reach for
 * this class only where SQL folds the same value.
 *
 * @package App\Services\Ordering
 */
final class TextFold
{
    /**
     * Codepoints held out of {@see fold()}'s `mb_strtolower()` call, because
     * mbstring and `lower()` disagree about them — either in the answer or in
     * whether there is one.
     *
     * U+03A3 is here for CONTEXT, not for its own mapping: mbstring folds a
     * word-final Σ to ς and `lower()` folds every Σ to σ, so the letter has to
     * be taken out of the string mbstring sees for the rest of that string to
     * be folded the same way. The other 29 are the codepoints where the two
     * Unicode tables themselves differ.
     */
    private const HELD_OUT = '/([\x{0130}\x{03A3}\x{A7CE}\x{A7D2}\x{A7D4}\x{16EA0}-\x{16EB8}])/u';

    /**
     * What `lower()` answers for a held-out codepoint, where that is not the
     * codepoint itself.
     *
     * The 28 not named here — U+A7CE, U+A7D2, U+A7D4 and the Medefaidrin
     * capitals — are cased letters this cluster's tables do not know about, so
     * `lower()` returns them unchanged and so does this class.
     *
     * @var array<string, string>
     */
    private const CLUSTER_LOWER = [
        // Simple lowercase, per UnicodeData; mbstring applies SpecialCasing's
        // full mapping (`i` + U+0307) instead, which `lower()` never does.
        "\u{0130}" => 'i',
        // Plain sigma, in every position — `lower()` has no Final_Sigma rule.
        "\u{03A3}" => "\u{03C3}",
    ];

    /**
     * One value, folded the way PostgreSQL's `lower()` folds it.
     *
     * ⚠️ ASCII IS THE FAST PATH AND IT IS ALSO EXACT. `strtolower()` has been
     * locale-independent and ASCII-only since PHP 8.2, which is precisely what
     * `lower()` does to bytes under 0x80; the sweep test covers this arm too
     * rather than taking that on trust.
     *
     * @param string $value
     * @return string
     */
    public static function fold(string $value): string
    {
        if ($value === '' || preg_match('/[\x80-\xFF]/', $value) !== 1) {
            return strtolower($value);
        }

        $parts = preg_split(self::HELD_OUT, $value, -1, PREG_SPLIT_DELIM_CAPTURE);

        if ($parts === false) {
            // Unreachable — the pattern is a literal class and compiles. A
            // fold that silently returned the value unfolded would be a page
            // in the wrong order, so answer with the closest thing there is.
            return mb_strtolower($value);
        }

        $folded = '';

        // ⚠️ ODD INDICES ARE THE CAPTURED DELIMITERS, which is what
        // PREG_SPLIT_DELIM_CAPTURE guarantees for a pattern with exactly one
        // group: every other segment is a held-out codepoint, and everything
        // between them is ordinary text mbstring and `lower()` agree about.
        foreach ($parts as $at => $part) {
            $folded .= $at % 2 === 1
                ? (self::CLUSTER_LOWER[$part] ?? $part)
                : mb_strtolower($part);
        }

        return $folded;
    }

    /**
     * The SQL half of the same fold, wrapped round an expression.
     *
     * Spelled here rather than as a bare `lower(...)` at each call site so
     * that the two halves are one grep apart — the reason
     * {@see \App\Services\MyTaskQuery::RENDER_RELATIONS} is one list and not
     * two, applied to the fold.
     *
     * @param string $expression Already-quoted SQL producing the text to fold.
     * @return string
     */
    public static function sql(string $expression): string
    {
        return "lower({$expression})";
    }
}
