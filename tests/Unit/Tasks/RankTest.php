<?php

namespace Tests\Unit\Tasks;

use App\Services\Ordering\Rank;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

/**
 * Ordering said as a claim about neighbours rather than as an index.
 *
 * ⚠️ THE ORDER UNDER TEST IS `strcmp()`, NEVER PHP'S `<`. PHP 8 compares two
 * numeric strings numerically, and plenty of ranks are numeric strings — there
 * is a test below that generates `'9'` between `'11'` and `'i'` and watches
 * `sort()` put it in the wrong place. `strcmp()` is the comparison the database
 * makes, so it is the only one that decides whether this class is right.
 *
 * ⚠️ TWO GROWTH SHAPES, AND ONLY ONE OF THEM IS ALLOWED TO GROW. An APPEND —
 * a lower neighbour and nothing above it — is the commonest write the product
 * makes, and it must stay at roughly constant length however many times it is
 * repeated; {@see testTwoThousandAppendsStayShortAndAreNeverRefused} is the
 * test that says so, and the class used to fail it by bisecting towards the
 * alphabet's ceiling and refusing outright at the 1,531st. A drop BETWEEN two
 * close neighbours is real bisection with nowhere else to go, and the two
 * constants below (201 and 168 characters at a thousand drops into one gap) pin
 * how fast it is allowed to deepen. ⚠️ THOSE TWO NUMBERS ARE TRIPWIRES: if a
 * change to the append path moves them, the change went into the wrong branch.
 *
 * ⚠️ AND NO TEST HERE CAN CATCH A COLLATION MISTAKE. SQLite's default BINARY
 * agrees with `utf8mb4_bin` and disagrees with `utf8mb4_unicode_ci`, so a green
 * suite says nothing about a column declared the wrong way. The defence is the
 * alphabet: single-case base 36 sorts identically under both, which is what the
 * class header argues and what {@see testTheAlphabetIsSingleCasedAndAscending}
 * pins.
 *
 * Plain PHPUnit: the class is pure, it boots no container and touches no
 * database, so `__()` and `app()` are never reached.
 */
final class RankTest extends TestCase
{
    /**
     * Strictly between, for the four shapes a drop can have.
     */
    public function testBetweenIsStrictlyBetweenItsNeighbours(): void
    {
        $middle = Rank::between('a', 'b');
        $this->assertGreaterThan(0, strcmp($middle, 'a'));
        $this->assertLessThan(0, strcmp($middle, 'b'));

        // Head of the list: no neighbour below.
        $head = Rank::between(null, 'a');
        $this->assertLessThan(0, strcmp($head, 'a'));
        $this->assertNotSame('', $head);

        // Tail: no neighbour above.
        $tail = Rank::between('a', null);
        $this->assertGreaterThan(0, strcmp($tail, 'a'));

        // Empty ordering: no neighbour at all.
        $only = Rank::between(null, null);
        $this->assertNotSame('', $only);
        $this->assertSame($only, Rank::first());
    }

    /**
     * An empty string is read as "no neighbour", which is what an unranked row
     * looks like before the backfill reaches it.
     */
    public function testAnEmptyNeighbourMeansNoNeighbour(): void
    {
        $this->assertSame(Rank::between(null, null), Rank::between('', ''));
        $this->assertSame(Rank::between(null, 'a'), Rank::between('', 'a'));
        $this->assertSame(Rank::between('a', null), Rank::between('a', ''));
    }

    /**
     * The head of an empty ordering leaves room on BOTH sides of itself.
     */
    public function testFirstSitsInTheMiddleOfTheSpace(): void
    {
        $first = Rank::first();

        $this->assertGreaterThan(0, strcmp($first, '0'));
        $this->assertLessThan(0, strcmp($first, 'z'));

        // Which is the whole point: something can still go above and below it.
        $this->assertLessThan(0, strcmp(Rank::between(null, $first), $first));
        $this->assertGreaterThan(0, strcmp(Rank::between($first, null), $first));
    }

    /**
     * A thousand consecutive drops into the same gap.
     *
     * ⚠️ THIS IS THE EXHAUSTION CASE AND IT IS SUPPOSED TO GROW. What must hold
     * is that it grows *slowly* and stays ordered: at ~1 character per 5 drops
     * the thousandth is 201 characters, which is inside {@see Rank::MAX_LENGTH}
     * with room to spare — and {@see Rank::needsRenormalising()} has been
     * saying so since the 155th, which is the point of having it.
     */
    public function testAThousandDropsIntoOneGapStayOrderedAndBounded(): void
    {
        $generated = [];
        $upper = 'zz';

        for ($i = 0; $i < 1000; $i++) {
            $upper = Rank::between('a', $upper);
            $generated[] = $upper;

            $this->assertGreaterThan(0, strcmp($upper, 'a'), "drop $i fell below its lower neighbour");
        }

        // Each one landed below the one it was dropped above, so the run reads
        // backwards — reversing it is the sorted order and nothing collided.
        $sorted = $generated;
        usort($sorted, 'strcmp');
        $this->assertSame(array_reverse($generated), $sorted);
        $this->assertCount(1000, array_unique($generated));

        $longest = max(array_map('strlen', $generated));
        $this->assertSame(201, $longest, 'growth rate moved; re-argue RENORMALISE_AT before changing this');
        $this->assertLessThan(Rank::MAX_LENGTH, $longest);
    }

    /**
     * The same thing from the other side: a thousand drops just below a fixed
     * upper neighbour. It is a different branch of the midpoint walk — the one
     * that copies `z`s — and it grows a little slower.
     */
    public function testAThousandDropsBelowOneNeighbourStayOrderedAndBounded(): void
    {
        $generated = [];
        $lower = 'a';

        for ($i = 0; $i < 1000; $i++) {
            $lower = Rank::between($lower, 'b');
            $generated[] = $lower;

            $this->assertLessThan(0, strcmp($lower, 'b'), "drop $i rose above its upper neighbour");
        }

        $sorted = $generated;
        usort($sorted, 'strcmp');
        $this->assertSame($generated, $sorted);

        $longest = max(array_map('strlen', $generated));
        $this->assertSame(168, $longest, 'growth rate moved; re-argue RENORMALISE_AT before changing this');
        $this->assertLessThan(Rank::MAX_LENGTH, $longest);
    }

    /**
     * ⚠️ THE APPEND CASE, WHICH IS THE ONE THE PRODUCT ACTUALLY RUNS. Every task
     * created, section added and note pinned is `between($last, null)`, and the
     * class used to answer it by halving the distance to the alphabet's ceiling:
     * the 100th append came out 17 characters, the 1000th 167, and the **1531st
     * was refused**. A board reaches 1,531 appended rows in a couple of busy
     * years or in one import, and once the Phase 3 cutover drops `position` a
     * refused rank is a row with no ordering at all.
     *
     * Two thousand of them, and none may be refused.
     */
    public function testTwoThousandAppendsStayShortAndAreNeverRefused(): void
    {
        $appended = [];
        $last = null;

        for ($i = 0; $i < 2000; $i++) {
            $last = Rank::between($last, null);

            // Strictly past the one before it, compared the way the database
            // compares it — never with `<`, which orders '9' below '10'.
            if ($i > 0) {
                $this->assertGreaterThan(
                    0,
                    strcmp($last, $appended[$i - 1]),
                    "append $i did not step past the one before it"
                );
            }

            $appended[] = $last;
        }

        // ...and the whole run sorts back into the order it was written in.
        $sorted = $appended;
        usort($sorted, 'strcmp');
        $this->assertSame($appended, $sorted, 'the appended run does not sort into insertion order');
        $this->assertCount(2000, array_unique($appended));

        $longest = max(array_map('strlen', $appended));
        $this->assertLessThanOrEqual(7, $longest, 'appends are growing again');
        $this->assertLessThan(Rank::MAX_LENGTH, $longest);

        // Which is the point of the whole exercise: two thousand appends and
        // the group has not earned a rewrite — no rank is deep, none collides,
        // and none ends in the character that would leave an empty gap under
        // it.
        $this->assertFalse(Rank::needsRenormalising($appended));
    }

    /**
     * The width an append reaches, pinned step by step.
     *
     * ⚠️ A TRIPWIRE, LIKE THE TWO BISECTION CONSTANTS. The rule is "increment
     * in place; when every digit is already `z`, double the width", so the
     * widths go 1, 3, 7, 15 and each one holds far more appends than the last:
     * 18, then 1,260, then 1,632,960. If these move, the widening policy moved
     * with them and the argument in {@see Rank}'s header needs rewriting rather
     * than this assertion.
     */
    public function testTheWidthAnAppendReachesIsPinnedAtEachStep(): void
    {
        $lengths = [];
        $last = null;

        for ($i = 1; $i <= 2000; $i++) {
            $last = Rank::between($last, null);
            $lengths[$i] = strlen($last);
        }

        $this->assertSame(1, $lengths[1], 'the first append is still Rank::first()');
        $this->assertSame(1, $lengths[18], 'one character should carry 18 appends');
        $this->assertSame(3, $lengths[19], 'the first widening should double, not add a character');
        $this->assertSame(3, $lengths[1278], 'three characters should carry 1,260 appends');
        $this->assertSame(7, $lengths[1279], 'the second widening should double again');
        $this->assertSame(7, $lengths[2000]);

        // Under the rule this replaced, #2000 did not exist: #1531 threw.
        $this->assertSame(7, max($lengths));
    }

    /**
     * ⚠️ AND THE ALPHABET RUNNING OUT IS A WIDENING, NOT A FAILURE. `'z'` is the
     * last character there is, so nothing of the same length sorts above `'zzz'`
     * and the only space left is inside it. These are the exact strings, because
     * a change to any of them reorders rows that are already in the database.
     */
    public function testAppendingPastTheAlphabetsLastCharacterWidens(): void
    {
        // Room left at this width: raise the digit and stop.
        $this->assertSame('b', Rank::between('a', null));
        $this->assertSame('j', Rank::between('i', null));
        $this->assertSame('zzz', Rank::between('zzy', null));

        // No room at this width: double it, and land on a `1` rather than the
        // `0` that would leave an empty gap under the new rank — nothing sorts
        // between `'z'` and `'z0'`.
        $this->assertSame('z01', Rank::between('z', null));
        $this->assertSame('zz001', Rank::between('zz', null));
        $this->assertSame('zzz0001', Rank::between('zzz', null));

        // An interior digit carries: `'z0z'` has room at the SECOND character,
        // so the answer stays three wide — and the `0` the carry would have
        // left at the end is nudged to a `1`.
        $this->assertSame('z11', Rank::between('z0z', null));
        $this->assertSame('b0001', Rank::between('azzzz', null));

        // ⚠️ AND A TRAILING `0` IS TRIMMED BEFORE THE ARITHMETIC, so the answer
        // has to clear the string as it is actually STORED, not the trimmed one
        // it was computed from: `'z0'` reads as `'z'`, and `'z01'` sorts above
        // both.
        $this->assertSame('z01', Rank::between('z0', null));
        $this->assertSame('z01', Rank::between('z0000', null));
        $this->assertSame('b', Rank::between('a0', null));

        foreach (['z', 'zz', 'zzz', 'z0z', 'zzy', 'azzzz', 'z0', 'z0000', 'a0'] as $lower) {
            $appended = Rank::between($lower, null);

            $this->assertGreaterThan(0, strcmp($appended, $lower), "$lower: not stepped past");
            $this->assertNotSame(Rank::ALPHABET[0], substr($appended, -1), "$lower: ends in the lowest character");
            $this->assertSame(strlen($appended), strspn($appended, Rank::ALPHABET), "$lower: left the alphabet");
        }

        // ⚠️ AND THE TOP OF THE COLUMN IS STILL A REFUSAL. Nothing fits above
        // 255 `z`s in 255 characters, and a shortened answer would sort BELOW
        // the row it was supposed to follow — so the caller is told.
        $this->expectException(InvalidArgumentException::class);
        Rank::between(str_repeat('z', Rank::MAX_LENGTH), null);
    }

    /**
     * A drop between two rows that were appended one after the other — the
     * narrowest real gap the product produces — still has an answer, and the
     * answer still sorts where the reader dropped it.
     */
    public function testAnInsertBetweenTwoAppendedRanksStillWorks(): void
    {
        $appended = [];
        $last = null;

        // Long enough to cross the 19th append, where the width doubles: the
        // pair straddling a widening is the awkward one.
        for ($i = 0; $i < 40; $i++) {
            $last = Rank::between($last, null);
            $appended[] = $last;
        }

        $whole = [];

        for ($i = 1; $i < count($appended); $i++) {
            $inserted = Rank::between($appended[$i - 1], $appended[$i]);

            $this->assertGreaterThan(0, strcmp($inserted, $appended[$i - 1]), "insert $i fell out below");
            $this->assertLessThan(0, strcmp($inserted, $appended[$i]), "insert $i fell out above");
            $this->assertNotSame(Rank::ALPHABET[0], substr($inserted, -1), "insert $i ends in the lowest character");

            // One insertion costs a character at most, never a doubling.
            $this->assertLessThanOrEqual(
                max(strlen($appended[$i - 1]), strlen($appended[$i])) + 1,
                strlen($inserted),
                "insert $i deepened more than one character"
            );

            $whole[] = $appended[$i - 1];
            $whole[] = $inserted;
        }

        $whole[] = $appended[count($appended) - 1];

        // The interleaved list is the reader's list, and sorting it by strcmp
        // gives it back.
        $sorted = $whole;
        usort($sorted, 'strcmp');
        $this->assertSame($whole, $sorted);
        $this->assertCount(count($whole), array_unique($whole));
    }

    /**
     * ⚠️ AN APPEND IS REPLAYED LIKE ANY OTHER QUEUED WRITE, so the same one
     * twice must mint the same string — the offline outbox retries, and a retry
     * that landed somewhere else would be the bug the outbox exists to prevent.
     */
    public function testTheSameAppendTwiceGivesTheSameString(): void
    {
        $this->assertSame(Rank::between('a', null), Rank::between('a', null));
        $this->assertSame(Rank::between('z', null), Rank::between('z', null));
        $this->assertSame(Rank::between('zzz', null), Rank::between('zzz', null));
        $this->assertSame(Rank::between('a', ''), Rank::between('a', null));

        // Nothing is read from the clock or a counter: a run of appends built
        // twice is the same run.
        $run = static function (): array {
            $out = [];
            $last = null;

            for ($i = 0; $i < 50; $i++) {
                $last = Rank::between($last, null);
                $out[] = $last;
            }

            return $out;
        };

        $this->assertSame($run(), $run());
    }

    /**
     * The warning arrives long before the wall, which is what makes it a
     * warning.
     */
    public function testTheWarningArrivesLongBeforeTheColumnDoes(): void
    {
        $upper = 'zz';
        $drops = 0;

        while (!Rank::needsRenormalising(['a', $upper])) {
            $upper = Rank::between('a', $upper);
            $drops++;
        }

        $this->assertSame(155, $drops);
        $this->assertSame(Rank::RENORMALISE_AT, strlen($upper));
        // ...and there is still most of the column left to spend on the writes
        // that happen between the warning and the rewrite actually running.
        $this->assertGreaterThan(Rank::RENORMALISE_AT * 2, Rank::MAX_LENGTH - Rank::RENORMALISE_AT);
    }

    /**
     * A run of ranks, all strictly inside the interval and strictly increasing.
     */
    public function testSequenceFillsAnIntervalInOrder(): void
    {
        foreach ([1, 2, 3, 10, 1000] as $count) {
            $ranks = Rank::sequence('a', 'b', $count);

            $this->assertCount($count, $ranks, "count $count");

            foreach ($ranks as $rank) {
                $this->assertGreaterThan(0, strcmp($rank, 'a'), "count $count: $rank fell out below");
                $this->assertLessThan(0, strcmp($rank, 'b'), "count $count: $rank fell out above");
            }

            $sorted = $ranks;
            usort($sorted, 'strcmp');
            $this->assertSame($ranks, $sorted, "count $count came back out of order");
            $this->assertCount($count, array_unique($ranks), "count $count collided");
        }

        $this->assertSame([], Rank::sequence('a', 'b', 0));
    }

    /**
     * ⚠️ AND IT MUST NOT DEEPEN LIKE A WALK DOES. This is the only reason
     * sequence() exists rather than a loop over between(): a thousand rows
     * bisected are 3 characters, the same thousand walked are 201.
     */
    public function testSequenceStaysShallowWhereALoopWouldNot(): void
    {
        $bisected = Rank::sequence('a', 'b', 1000);
        $this->assertSame(3, max(array_map('strlen', $bisected)));

        $walked = [];
        $lower = 'a';

        for ($i = 0; $i < 1000; $i++) {
            $lower = Rank::between($lower, 'b');
            $walked[] = $lower;
        }

        $this->assertSame(168, max(array_map('strlen', $walked)));
    }

    /**
     * With no neighbour on either side there is nothing to stay between, so
     * sequence() hands the backfill's case to renormalise() — the even spread,
     * which is shorter than any bisection of it.
     */
    public function testSequenceOverTheWholeSpaceIsTheEvenSpread(): void
    {
        $this->assertSame(Rank::renormalise(5), Rank::sequence(null, null, 5));
        $this->assertSame(Rank::renormalise(5), Rank::sequence('', '', 5));
        $this->assertSame([Rank::first()], Rank::renormalise(1));
    }

    /**
     * Insert at random positions, shuffle the result, sort it with `strcmp` and
     * get the reader's list back.
     *
     * Deterministic on purpose — a seeded shuffle, so a failure is a failure
     * every run rather than once a fortnight.
     */
    public function testAShuffledSetSortsBackIntoInsertionOrder(): void
    {
        mt_srand(42);

        $order = [Rank::first()];

        for ($i = 0; $i < 200; $i++) {
            $at = mt_rand(0, count($order));
            $before = $at === 0 ? null : $order[$at - 1];
            $after = $at === count($order) ? null : $order[$at];

            array_splice($order, $at, 0, [Rank::between($before, $after)]);
        }

        $this->assertCount(201, $order);
        $this->assertCount(201, array_unique($order));

        $shuffled = $order;
        mt_srand(7);
        shuffle($shuffled);
        usort($shuffled, 'strcmp');

        $this->assertSame($order, $shuffled);
        // 201 rows, and nothing deeper than three characters, because the
        // insertions were spread rather than piled into one gap.
        $this->assertLessThanOrEqual(3, max(array_map('strlen', $order)));
    }

    /**
     * ⚠️ THE TRAP THE WHOLE CLASS IS BUILT AROUND: a rank ending in the
     * alphabet's lowest character.
     *
     * `'a0'` is the immediate lexicographic successor of `'a'`, so nothing at
     * all sorts between them. Two halves to the handling: nothing this class
     * emits ever ends in `'0'`, and a neighbour handed in that does is read as
     * the number it denotes rather than crashing the walk.
     */
    public function testNoRankEverEndsInTheLowestCharacter(): void
    {
        $lowest = Rank::ALPHABET[0];

        $emitted = [Rank::first(), Rank::between('a', 'b'), Rank::between(null, 'a'), Rank::between('a', null)];

        // The two directions that grind the strings down towards a boundary.
        $upper = 'zz';
        $lower = 'a';

        for ($i = 0; $i < 200; $i++) {
            $upper = Rank::between('a', $upper);
            $lower = Rank::between($lower, 'b');
            $emitted[] = $upper;
            $emitted[] = $lower;
        }

        foreach (array_merge($emitted, Rank::sequence('a', 'b', 200), Rank::renormalise(35)) as $rank) {
            $this->assertNotSame($lowest, substr($rank, -1), "$rank ends in the lowest character");
        }
    }

    /**
     * A neighbour that already ends in the lowest character is read as the
     * number it denotes — `'a0'` IS `'a'` — so an insertion against it still
     * works and still lands above the row as it is actually stored.
     */
    public function testANeighbourEndingInTheLowestCharacterIsStillUsable(): void
    {
        $above = Rank::between('a0', 'b');
        $this->assertGreaterThan(0, strcmp($above, 'a0'));
        $this->assertGreaterThan(0, strcmp($above, 'a'));
        $this->assertLessThan(0, strcmp($above, 'b'));

        $below = Rank::between(null, 'a0');
        $this->assertLessThan(0, strcmp($below, 'a0'));

        $inside = Rank::between('a00', 'a1');
        $this->assertGreaterThan(0, strcmp($inside, 'a00'));
        $this->assertLessThan(0, strcmp($inside, 'a1'));
    }

    /**
     * ...but the gap between `'a'` and `'a0'` really is empty, and the caller
     * is told so rather than handed something that is not between them.
     */
    public function testAnEmptyOrInvertedGapIsRefused(): void
    {
        $refused = [
            "the prefix trap: nothing sorts between 'a' and 'a0'" => ['a', 'a0'],
            'an upper neighbour denoting zero' => ['a', '0'],
            'neighbours the wrong way round' => ['b', 'a'],
            'the same rank on both sides' => ['a', 'a'],
            'a character outside the alphabet' => ['A', 'b'],
            'punctuation, which some collations ignore entirely' => ['a', 'a-b'],
        ];

        foreach ($refused as $why => [$before, $after]) {
            try {
                Rank::between($before, $after);
                $this->fail("between('$before', '$after') should have been refused: $why");
            } catch (InvalidArgumentException $e) {
                $this->assertNotSame('', $e->getMessage(), $why);
            }
        }
    }

    /**
     * The three ways a group earns a rewrite.
     */
    public function testNeedsRenormalisingAnswersForAWholeGroup(): void
    {
        $this->assertFalse(Rank::needsRenormalising([]));
        $this->assertFalse(Rank::needsRenormalising(Rank::renormalise(100)));
        $this->assertFalse(Rank::needsRenormalising(['a', 'b', 'c']));

        // 1. Depth.
        $this->assertTrue(Rank::needsRenormalising(['a', str_repeat('z', Rank::RENORMALISE_AT)]));
        $this->assertFalse(Rank::needsRenormalising(['a', str_repeat('z', Rank::RENORMALISE_AT - 1)]));

        // 2. A tie, which no ordering can break.
        $this->assertTrue(Rank::needsRenormalising(['a', 'b', 'a']));

        // 3. A rank nothing can be inserted against.
        $this->assertTrue(Rank::needsRenormalising(['a0']));
        $this->assertTrue(Rank::needsRenormalising(['']));
        $this->assertTrue(Rank::needsRenormalising(['A']));
        $this->assertTrue(Rank::needsRenormalising(['a b']));
    }

    /**
     * The rewrite: evenly spread, strictly increasing, and short.
     */
    public function testRenormaliseSpreadsAGroupEvenlyAndShortly(): void
    {
        foreach ([1, 2, 35, 36, 1000, Rank::MAX_GROUP] as $count) {
            $ranks = Rank::renormalise($count);

            $this->assertCount($count, $ranks, "count $count");

            $sorted = $ranks;
            usort($sorted, 'strcmp');
            $this->assertSame($ranks, $sorted, "count $count came back out of order");
            $this->assertCount($count, array_unique($ranks), "count $count collided");

            // Fixed width, and every group this product can hold fits in four
            // characters — which is the argument for MAX_GROUP.
            $widths = array_unique(array_map('strlen', $ranks));
            $this->assertCount(1, $widths, "count $count came back ragged");
            $this->assertLessThanOrEqual(4, $widths[0], "count $count came back wide");

            $this->assertFalse(Rank::needsRenormalising($ranks), "count $count wants rewriting already");
        }

        $this->assertSame([], Rank::renormalise(0));
    }

    /**
     * ⚠️ AND A REWRITE MUST LEAVE ROOM. A group packed edge to edge would
     * deepen again on the very next drag, which is the thing the rewrite was
     * for.
     */
    public function testARenormalisedGroupCanStillBeInsertedInto(): void
    {
        $ranks = Rank::renormalise(20);

        for ($i = 1; $i < count($ranks); $i++) {
            $inserted = Rank::between($ranks[$i - 1], $ranks[$i]);

            $this->assertGreaterThan(0, strcmp($inserted, $ranks[$i - 1]));
            $this->assertLessThan(0, strcmp($inserted, $ranks[$i]));
            // Still short: one insertion into a fresh spread costs a character
            // at most, not a doubling.
            $this->assertLessThanOrEqual(strlen($ranks[$i]) + 1, strlen($inserted));
        }

        $this->assertGreaterThan(0, strcmp(Rank::between($ranks[count($ranks) - 1], null), $ranks[count($ranks) - 1]));
        $this->assertLessThan(0, strcmp(Rank::between(null, $ranks[0]), $ranks[0]));
    }

    /**
     * A count below zero or past {@see Rank::MAX_GROUP} is a bug in the caller,
     * not a list — and both entry points say so, because both do the same
     * arithmetic.
     */
    public function testNonsenseCountsAreRefused(): void
    {
        $refused = [
            'a negative sequence' => fn () => Rank::sequence('a', 'b', -1),
            'a negative rewrite' => fn () => Rank::renormalise(-1),
            'a sequence longer than any list' => fn () => Rank::sequence('a', 'b', Rank::MAX_GROUP + 1),
            'a rewrite longer than any list' => fn () => Rank::renormalise(Rank::MAX_GROUP + 1),
        ];

        foreach ($refused as $why => $call) {
            try {
                $call();
                $this->fail("$why should have been refused");
            } catch (InvalidArgumentException $e) {
                $this->assertNotSame('', $e->getMessage(), $why);
            }
        }
    }

    /**
     * ⚠️ THE SAME QUEUED MOVE REPLAYED TWICE MUST MINT THE SAME RANK. Any
     * jitter here and a retry — which is what the offline outbox is built out
     * of — would put the row somewhere the first attempt did not.
     */
    public function testTheSameCallTwiceGivesTheSameString(): void
    {
        $this->assertSame(Rank::between('a', 'b'), Rank::between('a', 'b'));
        $this->assertSame(Rank::between(null, null), Rank::between(null, null));
        $this->assertSame(Rank::first(), Rank::first());
        $this->assertSame(Rank::sequence('a', 'b', 7), Rank::sequence('a', 'b', 7));
        $this->assertSame(Rank::renormalise(7), Rank::renormalise(7));

        // Pinned, not just self-consistent: a change to any of these reorders
        // rows that are already in the database.
        $this->assertSame('i', Rank::first());
        $this->assertSame('ai', Rank::between('a', 'b'));
        $this->assertSame(['c', 'o'], Rank::renormalise(2));
    }

    /**
     * ⚠️ PHP'S OWN COMPARISON GETS THIS WRONG. `'9' < '11'` is TRUE in PHP,
     * because two numeric strings are compared numerically — and every
     * collation in the class header says the opposite. `strcmp()` is the order
     * the database uses and therefore the only one that counts.
     *
     * The three ranks below are generated, not invented: `'9'` is what the
     * class itself returns for a drop between `'11'` and `'i'`.
     */
    public function testRanksAreOrderedByStrcmpAndNotByPhpsOwnComparison(): void
    {
        $middle = Rank::between('11', 'i');
        $this->assertSame('9', $middle);

        $group = ['11', $middle, 'i'];

        $byPhp = $group;
        sort($byPhp);
        $this->assertSame(['9', '11', 'i'], $byPhp, 'PHP is expected to get this wrong');

        $byStrcmp = $group;
        usort($byStrcmp, 'strcmp');
        $this->assertSame($group, $byStrcmp);

        // sort(..., SORT_STRING) is the same order, for callers who want it.
        $bySortString = $group;
        sort($bySortString, SORT_STRING);
        $this->assertSame($group, $bySortString);
    }

    /**
     * The alphabet is the one decision the collation makes for us: single case,
     * and in an order both `utf8mb4_bin` and `utf8mb4_unicode_ci` agree with.
     */
    public function testTheAlphabetIsSingleCasedAndAscending(): void
    {
        $this->assertSame(Rank::BASE, strlen(Rank::ALPHABET));
        $this->assertSame(Rank::ALPHABET, strtolower(Rank::ALPHABET));

        // No character appears twice, or two ranks could denote one number.
        $this->assertCount(Rank::BASE, array_unique(str_split(Rank::ALPHABET)));

        // Ascending by byte, which for this alphabet is also ascending under
        // utf8mb4_unicode_ci: digits before letters, letters in their own
        // order, and no case pair anywhere to fold.
        for ($i = 1; $i < Rank::BASE; $i++) {
            $this->assertLessThan(0, strcmp(Rank::ALPHABET[$i - 1], Rank::ALPHABET[$i]));
        }
    }
}
