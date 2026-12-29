<?php

namespace Tests\Unit\Tasks;

use App\Services\Ordering\RankOrder;
use PHPUnit\Framework\TestCase;

/**
 * The one comparison PHP gets wrong on its own.
 *
 * ⚠️ **THIS FILE EXISTS FOR ONE BUG, AND IT IS A BUG NO REVIEWER SPOTS.** PHP 8
 * compares two NUMERIC STRINGS NUMERICALLY, and a rank is often a numeric
 * string. `Rank::between('11', 'i')` legitimately returns `'9'`, so a real group
 * holds `['11', '9', 'i']` — which every database sorts `11, 9, i` and every
 * `<=>`, `<`, `sort()`, `max()` and `min()` in PHP sorts `9, 11, i`. Half a
 * board drawn in one order and half in the other, with nothing on the page
 * saying so and nothing in the logs either.
 *
 * The cases below therefore do not merely assert an order: each one asserts
 * that the order {@see RankOrder::compare()} produces is DIFFERENT from the one
 * PHP's own operators produce over the same three strings. An assertion that
 * only said "these come out 11, 9, i" would pass the day somebody replaced the
 * comparator with `<=>` and the fixture happened to be in that order already.
 *
 * ⚠️ AND `strcmp()` IS THE RIGHT ANSWER RATHER THAN A DEFENSIVE ONE. The
 * alphabet {@see \App\Services\Ordering\Rank} mints is single-case base
 * 36, chosen because `utf8mb4_bin`, `utf8mb4_unicode_ci` and SQLite's `BINARY`
 * all agree about it — so a byte comparison in PHP IS the comparison the column
 * makes, on any instance and on either driver.
 *
 * Plain PHPUnit: no container, no database. `compare()` is pure, which is what
 * lets {@see \App\Services\TaskSort} — itself unit-tested with stdClass —
 * use it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/RankOrderTest.php
 */
final class RankOrderTest extends TestCase
{
    /**
     * The three strings the whole phase turns on.
     *
     * Written in an order that is neither answer, so a comparator that did
     * nothing at all would fail as loudly as one that used `<=>`.
     */
    private const TRAP = ['i', '11', '9'];

    public function test_a_numeric_rank_sorts_as_text_not_as_a_number(): void
    {
        $this->assertSame(1, RankOrder::compare('9', '11'), "'9' must sort AFTER '11'");
        $this->assertSame(-1, RankOrder::compare('11', '9'));
        $this->assertSame(0, RankOrder::compare('9', '9'));
    }

    /**
     * ⚠️ THE ASSERTION THAT MATTERS IS THE SECOND ONE. The first says what the
     * comparator does; the second says that PHP, left to itself, does something
     * else — which is what makes the first worth pinning.
     */
    public function test_the_comparator_disagrees_with_php_over_a_real_group(): void
    {
        $ours = self::TRAP;
        usort($ours, static fn (string $a, string $b): int => RankOrder::compare($a, $b));

        $this->assertSame(['11', '9', 'i'], $ours);

        $naive = self::TRAP;
        usort($naive, static fn (string $a, string $b): int => $a <=> $b);

        $this->assertSame(['9', '11', 'i'], $naive, 'the trap has stopped being a trap');
        $this->assertNotSame($ours, $naive);
    }

    /**
     * ⚠️ AND `sort()` IS THE SAME TRAP WEARING A DIFFERENT HAT, which is why
     * the class headers name it alongside `<=>`: it defaults to SORT_REGULAR,
     * and SORT_REGULAR is what compares two numeric strings numerically.
     * `SORT_STRING` is the spelling that agrees with the database.
     */
    public function test_sort_and_max_are_the_same_trap(): void
    {
        $loose = self::TRAP;
        sort($loose);

        $strict = self::TRAP;
        sort($strict, SORT_STRING);

        $this->assertSame(['9', '11', 'i'], $loose);
        $this->assertSame(['11', '9', 'i'], $strict);

        // ⚠️ AND `max()` IS WRONG IN THE OTHER DIRECTION, which is the one that
        // bites a WRITE: `nextFolderRank()` and `rankAtEndOfGroup()` both need
        // the group's greatest rank so a new row lands at the bottom. PHP says
        // '11' and the column says '9', so a new shelf minted above the PHP
        // answer would sort into the middle of the rail. Both of those methods
        // read it with `ORDER BY … DESC` or `strcmp()` for exactly this.
        $this->assertSame('11', max(['11', '9']), 'the trap has stopped being a trap');
        $this->assertSame(1, RankOrder::compare('9', '11'), "the column's greatest is '9'");
        $this->assertSame(-1, RankOrder::compare('9', 'i'));
        $this->assertSame(-1, RankOrder::compare('11', 'i'));
    }

    /**
     * ⚠️ AN ABSENT RANK LEADS, because that is what `ORDER BY rank` does with
     * NULL on both drivers and the in-memory sorter has to agree with the query
     * that fetched the rows. NULL and `''` are one answer: the column is NULL
     * until the backfill reaches it, and a projection read off a row that
     * carries none arrives as either depending on the path.
     */
    public function test_an_unranked_row_sorts_before_a_ranked_one(): void
    {
        $this->assertSame(-1, RankOrder::compare(null, '9'));
        $this->assertSame(1, RankOrder::compare('9', null));
        $this->assertSame(-1, RankOrder::compare('', '9'));
        $this->assertSame(0, RankOrder::compare(null, ''));
        $this->assertSame(0, RankOrder::compare(null, null));
    }

    /**
     * ⚠️ TOTAL, NOT MERELY CORRECT ON THE PAIRS ABOVE. A comparator handed to
     * `usort()` has to be antisymmetric or the sort is undefined behaviour, and
     * the numeric-string trap is exactly the shape that breaks it.
     */
    public function test_the_comparison_is_antisymmetric_over_a_mixed_alphabet(): void
    {
        $ranks = ['11', '9', 'i', '1i', 'a', 'zz', '0z', null, '9i'];

        foreach ($ranks as $left) {
            foreach ($ranks as $right) {
                $this->assertSame(
                    -RankOrder::compare($right, $left),
                    RankOrder::compare($left, $right),
                    'compare(' . var_export($left, true) . ', ' . var_export($right, true) . ')'
                );
            }
        }
    }
}
