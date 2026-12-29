<?php

namespace App\Services\Ordering;

use Illuminate\Support\Facades\Schema;

/**
 * Reading an ordering off `rank`, with `position` still underneath it.
 *
 * Phase 3 **stage 4** of
 * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. Stage 1 added the
 * columns, stage 2 wrote them beside every `position`, stage 3 backfilled every
 * existing row — and all three were invisible by construction, because nothing
 * read the column. This is the commit where a wrong rank finally draws, which
 * is also what makes it the commit that PROVES the three before it: an
 * ordering assertion that was shadowing the real read is now the real read.
 *
 * One class, because there are two questions and eighteen places that ask them,
 * and both are easy to answer subtly wrongly:
 *
 *  1. **In SQL** — {@see by()} — order by the group's `rank`, then `position`,
 *     then whatever tie-break the site already had.
 *  2. **In PHP** — {@see compare()} — the SAME order, computed in memory, for
 *     {@see \App\Services\TaskSort}, which re-sorts a board the query has
 *     already returned.
 *
 * ⚠️ **AND (2) IS WHERE THE PRODUCT WOULD HAVE BROKEN.** PHP 8 compares two
 * NUMERIC STRINGS NUMERICALLY, and a rank is often a numeric string:
 * `'9' <=> '10'` is **-1** in PHP and **+1** under `utf8mb4_bin`,
 * `utf8mb4_unicode_ci` and SQLite's `BINARY` alike. `Rank::between('11', 'i')`
 * legitimately returns `'9'`, so a real group holds `['11', '9', 'i']` — which
 * PHP's `<=>` sorts `9, 11, i` and every database sorts `11, 9, i`. Half a
 * board in one order and half in the other, with no error anywhere. Every rank
 * comparison in this product therefore goes through {@see compare()}, which is
 * `strcmp()`, and `tests/Unit/Tasks/RankOrderTest.php` pins the exact trio
 * above against both.
 *
 * ⚠️ **`position` IS KEPT AS THE TIE-BREAK, AND IT IS BELT AND BRACES RATHER
 * THAN A FALLBACK ANYBODY EXPECTS TO USE.** The prod deploy hook migrates
 * BEFORE `apache2ctl graceful`, and `opcache.validate_timestamps=Off` means the
 * OLD code serves every request until that graceful — so the backfill has
 * always run by the time a line of this file first executes. What the tie-break
 * defends is the deploy that did NOT finish: a migration that aborted part-way
 * leaves some boards ranked and some not, and a board with no ranks at all then
 * still draws in exactly the order it drew last week instead of collapsing into
 * one undifferentiated tie broken by `id`.
 *
 * ⚠️ **AND IT IS A PLAIN `ORDER BY rank, position`, NOT A NULL-AWARE ONE.** An
 * unranked row sorts FIRST, because that is what both drivers do with NULL
 * ascending and — the reason it is not merely tolerated — because it is what
 * the INDEX holds: `idx_task_space_links_rank` is
 * `(space_id, is_listed, section_id, rank)`, and an `orderByRaw('rank IS NULL')`
 * in front of it is an expression no index can satisfy, so every board read in
 * the product would file-sort to buy a nicety in a state no healthy instance is
 * in. There is deliberately no per-group "is anything NULL here?" probe either:
 * that is a query per column per page load to answer a question whose answer is
 * always "no".
 *
 * ⚠️ **THE COLUMN MAY NOT BE THERE AT ALL, WHICH IS A DIFFERENT QUESTION FROM
 * "IS IT FILLED".** {@see has()} is the same guard
 * {@see \App\Services\TaskService::linksHaveRank()} puts on the write
 * half, and it is here for the same two reasons: a deploy is a checkout and
 * then a migration, in that order, so there is a window in which this code runs
 * against a table with no such column — an unguarded `ORDER BY rank` turns that
 * window into a 500 on every board — and seventy-odd test fixtures build these
 * tables from a hand-written list of migrations that does not include the
 * stage-1 files. Without the guard this commit would be an edit to all of them.
 *
 * ⚠️ **MEMOISED PER CONTAINER, NEVER IN A `static`.** Laravel 13 caches neither
 * `hasTable()` nor `hasColumn()` — each is a fresh `information_schema` query,
 * and a board page asks about four tables. A `static` cache would be far worse
 * than the queries it saves: this product's fixtures each build their tables
 * from their OWN list of migrations, so an answer cached under one test's
 * schema is a wrong answer for the next, in both directions — see
 * `Tests\TestCase::forgetGuardableColumns()`, which exists because Eloquent
 * made exactly that mistake. The memo lives on an instance registered as a
 * container singleton, and the container is rebuilt for every test.
 *
 * @package App\Services\Ordering
 */
final class RankOrder
{
    /**
     * The column, spelled once.
     *
     * ⚠️ `rank` IS A RESERVED WORD IN MySQL 8 — it is the window function — so
     * `ORDER BY rank` unquoted is a syntax error there and legal in SQLite,
     * which means no test in this repository can catch a missing backtick.
     * Everything here goes through the query builder, which quotes every
     * identifier it writes. Any raw SQL added later must backtick it by hand.
     */
    public const COLUMN = 'rank';

    /**
     * Which tables have been asked about, and what the answer was.
     *
     * @var array<string, bool>
     */
    private array $present = [];

    /**
     * The one instance this request is using.
     *
     * ⚠️ RESOLVED RATHER THAN CONSTRUCTED, because a `new RankOrder()` per call
     * site has an empty memo and pays the `information_schema` query this class
     * exists to avoid paying twice. Registered as a singleton in
     * `AppServiceProvider`.
     *
     * @return self
     */
    public static function of(): self
    {
        return app(self::class);
    }

    /**
     * Whether this table has a `rank` to read.
     *
     * A table that is not there at all answers false rather than throwing —
     * `Schema::hasColumn()` on a missing table is an empty column list — which
     * is the right answer for the two callers that already degrade when their
     * table has not been migrated yet ({@see \App\Services\TaskSpacePins}
     * and {@see \App\Services\HomeSpaceCards}).
     *
     * @param string $table
     * @return bool
     */
    public function has(string $table): bool
    {
        return $this->present[$table] ??= Schema::hasColumn($table, self::COLUMN);
    }

    /**
     * Order a query by a group's rank, with the site's old order underneath.
     *
     * ⚠️ THE OLD ORDER IS APPENDED, NOT REPLACED. Every caller passes exactly
     * the columns it was already ordering by, so a group whose ranks are all
     * equal — or all missing — comes out in precisely the order it came out in
     * before this commit. That is what makes the fallback a fallback rather
     * than a second, differently-wrong ordering.
     *
     * @param \Illuminate\Database\Eloquent\Builder|\Illuminate\Database\Query\Builder $query
     * @param string $table The table the `rank` column lives on.
     * @param string $rank How this query names that column — qualified
     *        (`l.rank`), aliased (`link_rank`) or bare, whichever the site
     *        already uses for `position`.
     * @param string ...$then The order this site had before, tie-break last.
     * @return \Illuminate\Database\Eloquent\Builder|\Illuminate\Database\Query\Builder
     */
    public function by($query, string $table, string $rank, string ...$then)
    {
        if ($this->has($table)) {
            $query->orderBy($rank);
        }

        foreach ($then as $column) {
            $query->orderBy($column);
        }

        return $query;
    }

    /**
     * Two ranks, in the order the database would put them.
     *
     * ⚠️ `strcmp()`, AND NEVER `<=>`, `<`, `sort()`, `max()` OR `min()`. The
     * class header carries the argument; this method IS the argument, and it is
     * the only place in the product that compares two ranks in PHP.
     *
     * ⚠️ AN ABSENT RANK SORTS FIRST, matching `ORDER BY rank` on both drivers —
     * NULL leads ascending in MySQL and in SQLite. NULL and `''` are the same
     * answer here: the column is NULL until the backfill reaches it, and a
     * projection read off a row that carries none reads as either depending on
     * how it got there.
     *
     * @param string|null $a
     * @param string|null $b
     * @return int -1, 0 or 1.
     */
    public static function compare(?string $a, ?string $b): int
    {
        $left = $a ?? '';
        $right = $b ?? '';

        if ($left === '' || $right === '') {
            return ($left === '' ? 0 : 1) <=> ($right === '' ? 0 : 1);
        }

        // Normalised to -1/0/1: strcmp() is only documented to return a number
        // with the right SIGN, and a comparator that hands back 42 is legal but
        // reads as if the difference meant something.
        return strcmp($left, $right) <=> 0;
    }
}
