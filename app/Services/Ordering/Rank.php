<?php

namespace App\Services\Ordering;

use InvalidArgumentException;

/**
 * Where a row sits in an ordering, said as a claim about its neighbours.
 *
 * Every ordering in this product is an integer `position`, rewritten 0..n-1 on
 * each move — {@see \App\Services\TaskService::resequence()} is the one
 * that does it, and its own comments explain why it has to hold the group under
 * a lock to do so. Two things follow from that, and the second is the reason
 * this class exists.
 *
 *  1. **Two people dragging in the same list both send absolute positions**,
 *     and the second one's request carries a whole numbering read before the
 *     first one landed. It overwrites it. The lock makes the two writes serial;
 *     it does not make the second one's numbers true.
 *
 *  2. **A write that could not leave the machine cannot be replayed.** "Move to
 *     position 3" is a fact about a list that two other people have since
 *     reordered; replaying it imposes a stale ordering over their work and
 *     nothing on the page says so. That is precisely why every ordering
 *     endpoint is kept off the offline outbox's allowlist today — see
 *     `dev-docs/modules/tasks/offline-queue.md`, whose first question of any
 *     candidate endpoint is "is a late arrival still true?".
 *
 * A rank is a different claim: **"put it after X and before Y"**. Late, it
 * still lands where the reader meant, or adjacent to it if X and Y have moved
 * apart since. It is never destructive, because it never says anything about
 * rows it was not dropped between.
 *
 * The representation is a **base-36 fraction with the leading `0.` left off**:
 * the string `"ai"` denotes 10/36 + 18/1296, and `strcmp()` over these strings
 * is the same order as `<` over the numbers they denote. Between any two of
 * them there is always another, which is the whole point — there is no "no
 * integer left between 4 and 5" to run into.
 *
 * ⚠️ **THE COLUMN'S COLLATION DECIDES THE ALPHABET, AND IT IS THE TRAP.** The
 * database compares these strings, and this connection's default is
 * `utf8mb4_unicode_ci`, which is **case-insensitive**: under it `A` and `a` are
 * one value. A base-62 alphabet would therefore mint ranks MySQL considers
 * equal — `A1` and `a1` — and order arbitrarily between them, and it is worse
 * than that: base-62's byte order is `0-9` < `A-Z` < `a-z`, while
 * `utf8mb4_unicode_ci` orders `a,A` < `b,B` < …, so the two collations disagree
 * about base-62 even where they agree about equality. The alphabet here is
 * therefore **single-case base 36** — the ten digits and the twenty-six
 * lowercase letters, in that order, which is the order BOTH collations put them
 * in. The ordering PHP computes and the ordering MySQL computes are the same
 * ordering, whichever of the two the column ends up declared as.
 *
 * ⚠️ **AND THE COLUMN MUST STILL BE `utf8mb4_bin`.** Belt and braces, for the
 * reason `request_idempotency.key` is already declared that way
 * (`2026_08_31_094705_create_request_idempotency_table.php`): binary makes the
 * index order, `ORDER BY`, and PHP's `strcmp()` provably one order, with no
 * dependence on which DUCET table a given MySQL 8 build ships or on a future
 * `ALTER … CONVERT TO` sweeping the table's default out from under it. So:
 *
 *     `rank` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
 *
 * and never `ORDER BY LOWER(rank)` or an explicit `COLLATE` in a query — the
 * comparison must stay the column's own, or the index is not used and the order
 * is not the one this class computed.
 *
 * ⚠️ **SQLITE CANNOT CATCH A COLLATION MISTAKE HERE.** Its default `BINARY`
 * agrees with `utf8mb4_bin` and disagrees with `utf8mb4_unicode_ci`, so a suite
 * that is green on SQLite proves nothing about the instance that is running
 * `_ci`. That is the same footnote the offline-queue doc carries about
 * `client_token`, and it is why the alphabet is chosen to be safe under both
 * rather than the declaration being trusted to be right.
 *
 * ⚠️ **NEVER COMPARE TWO RANKS WITH `<`, `>` OR `sort()`.** PHP 8 still
 * compares two numeric strings *numerically*, and plenty of ranks are numeric
 * strings: `'9' < '10'` is **true** in PHP and **false** in every collation
 * above. Use `strcmp()`, `usort($ranks, 'strcmp')` or `sort($ranks,
 * SORT_STRING)`. This class does so throughout for exactly that reason.
 *
 * ⚠️ **NO RANK MAY END IN THE ALPHABET'S LOWEST CHARACTER.** This is the
 * classic bug in the shape, and it is a trap because it looks harmless: `"a0"`
 * is the immediate lexicographic successor of `"a"`, so **nothing at all sorts
 * between them** and a later drop into that gap has no answer to give. Every
 * rank this class emits therefore ends in a character above `0` — that is the
 * normal form, and it is what makes "there is always another one between" true
 * rather than nearly true. Ranks handed *in* are read forgivingly: a trailing
 * run of `0`s is trimmed before the arithmetic, because it denotes the same
 * number, and the trimmed form is what the neighbour actually means.
 *
 * ⚠️ **AN APPEND STEPS PAST THE LAST RANK. IT DOES NOT BISECT TOWARDS THE TOP.**
 * "After the last row, with nothing above it" is by far the commonest write
 * this product makes — every task created, every section added, every note
 * pinned — and it is the one shape with no upper bound to halve towards. This
 * class used to treat the missing bound as 1.0 and take the midpoint anyway,
 * which put each append halfway between the previous one and the ceiling and
 * made the string grow by a character every five appends. Measured: the 100th
 * append was 17 characters, the 1000th was 167, and the **1531st was refused**
 * at {@see MAX_LENGTH}. 1,531 rows appended to one board is a couple of busy
 * years, or one import. {@see successor()} does the standard fractional-indexing
 * thing instead — increment, and widen only once every digit is already the
 * alphabet's last — which turns that into **18 appends at one character, 1,260
 * at three, and 1,632,960 at seven**.
 *
 * ⚠️ **AND NOTHING WOULD HAVE RESCUED A GROUP THAT RAN DEEP.**
 * {@see needsRenormalising()} and {@see renormalise()} are the documented answer
 * to exactly that, and **no caller anywhere calls either of them** — they are
 * dead code as this is written. Today a refused rank is caught by the allocators
 * and the row is written with `position` alone, which still orders the board, so
 * the failure is invisible; once the Phase 3 cutover drops `position` a refused
 * rank is a row with **no ordering at all**. That is why the append case had to
 * be right before the cutover and not after it.
 *
 * **Ranks already in the database stay valid, and stay comparable.** There is
 * live data with ranks in it. This changes what a NEW rank looks like, never
 * what an old one means: every rank is still a base-36 fraction, `strcmp()` is
 * still the whole of the ordering, and a rank minted before this change and one
 * minted after are compared exactly as two old ones were. Nothing needs
 * rewriting — and nothing may be, because a migration that "normalised" the
 * existing strings would reorder boards. A group whose tail already climbed
 * towards `zzz…` under the old rule simply stops climbing: the next append
 * increments in place at whatever width that tail happens to be, and when that
 * width does run out it doubles — a 17-character tail left over from the old
 * rule widens once and then has `36^18` appends in front of it.
 *
 * ⚠️ **EXHAUSTION IS HANDLED AT WRITE TIME, NOT DISCOVERED.** Dropping over and
 * over into the same gap **between two neighbours** still makes the string grow
 * without bound — measured at roughly one extra character per five consecutive
 * drops into that one gap, so a thousand of them reach ~200 characters. That is
 * real bisection with nowhere else to go, and it stays as it is; what changed is
 * that an append is no longer one of those drops. {@see needsRenormalising()} is
 * how a caller learns to rewrite the group **before** that is a problem, and
 * {@see renormalise()} is the rewrite. A caller that ignores the warning long
 * enough is refused rather than silently truncated by MySQL, which would
 * reorder the list without saying so.
 *
 * ⚠️ **NOT A FLOAT.** A `decimal`/`double` midpoint is the obvious cheaper
 * answer and it fails silently: doubles run out of mantissa after ~50 halvings
 * of the same gap and two rows simply end up with the same number, with nothing
 * anywhere to notice. A string's exhaustion is a **length**, which is a thing
 * you can look at, warn on, and act on before it bites.
 *
 * **Deterministic.** Same inputs, same output, always. No jitter, no random
 * suffix, nothing read from the clock — two replays of one queued move must
 * produce the same rank, or the retry that the outbox exists to make safe
 * becomes the thing that makes a list wrong.
 *
 * Pure: strings in, strings out. No container, no database, no framework — so
 * it is testable under the plain PHPUnit harness, where `__()` and `app()`
 * throw.
 *
 * @package App\Services\Ordering
 */
final class Rank
{
    /**
     * The digits a rank is written in, in ascending order.
     *
     * Single case on purpose; see the collation paragraph above. The order of
     * the characters in this constant IS the order the ranks sort in, and it is
     * the order both `utf8mb4_bin` and `utf8mb4_unicode_ci` put them in.
     */
    public const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

    /**
     * How many digits {@see ALPHABET} has. Derived, never edited on its own.
     */
    public const BASE = 36;

    /**
     * The width the column must have, and the length a rank may never exceed.
     *
     * A rank longer than the column is not a long rank, it is a **different**
     * rank: MySQL truncates it and the row lands somewhere nobody chose. So
     * {@see between()} refuses rather than returns one, and the number here has
     * to be the column's real width or the refusal guards nothing.
     *
     * 255 because that is what `$table->string('rank')` gives and there is no
     * reason to spend a migration arguing for a smaller one — InnoDB stores a
     * VARCHAR at its actual length, and a real rank is four to ten characters.
     * The length that does work is {@see RENORMALISE_AT}; this one is the
     * backstop behind it.
     */
    public const MAX_LENGTH = 255;

    /**
     * The length at which a group should be rewritten.
     *
     * An **advisory line, not a wall**, and the distance to the wall is the
     * point: crossing it does not stop anything, and the caller may not get
     * round to the rewrite for many more writes. At ~1 character per 5 drops
     * into the same gap, 32 is reached after ~150 of them — far past anything a
     * person does to one list by hand, so it is a reliable signal rather than
     * routine noise — and it still leaves seven eighths of the column, ~1100
     * further drops, as margin. A threshold at the wall would deliver the
     * warning and the failure together, which is the same as no warning.
     *
     * ⚠️ AND A REWRITE IS CHEAPER THAN WHAT HAPPENS TODAY.
     * {@see \App\Services\TaskService::resequence()} renumbers the
     * WHOLE group on EVERY move. Renormalising every ~30 moves is the same
     * write, thirty times less often.
     *
     * ⚠️ IT IS A LINE ABOUT BISECTION, WHICH IS WHY {@see successor()} HAD TO
     * STOP TRIPPING IT. An append widens to 3 characters at the 19th, to 7 at
     * the 1279th, and to 15 only past 1.6 million — so it never reaches 32, and
     * crossing this line goes on meaning what the paragraph above says it
     * means: somebody has been dropping into one gap. Had appends kept growing
     * a character every five writes they would have crossed it at ~150 rows and
     * the signal would have been noise on every real board.
     */
    public const RENORMALISE_AT = 32;

    /**
     * The largest group {@see renormalise()} will spread ranks across.
     *
     * Not a schema limit — a sanity one. 36^4 comfortably exceeds twice this,
     * so **every group this product can hold renormalises to ranks of at most 4
     * characters**, and the arithmetic stays far inside PHP's integer range. A
     * caller asking to renumber more rows than this is not renumbering a list a
     * person reads; it is a bug worth hearing about.
     */
    public const MAX_GROUP = 100000;

    /**
     * A rank strictly between two neighbours.
     *
     * Either side may be null — or an empty string, which is what an unranked
     * row reads as before the backfill reaches it — meaning "no neighbour on
     * that side": `$before === null` is the head of the list, `$after === null`
     * is the tail, and both null is an empty ordering.
     *
     * ⚠️ THE ARGUMENTS ARE THE NEIGHBOURS' RANKS, NOT A POSITION. That is the
     * entire difference from `position`, and it is what makes a late replay
     * land where the reader meant instead of over somebody else's work.
     *
     * ⚠️ AND A NULL `$after` IS AN APPEND, WHICH IS A DIFFERENT SUM. Two
     * bounds mean bisect ({@see midpoint()}); an open top means step past
     * ({@see successor()}); no bounds at all means the middle of the whole
     * space, which is what {@see first()} promises and is still a midpoint.
     * Bisecting an open top is what made appends grow without bound — see the
     * class header.
     *
     * @param string|null $before The rank of the row this one goes after.
     * @param string|null $after The rank of the row this one goes before.
     * @return string A rank `r` with `strcmp($before, $r) < 0` and
     *          `strcmp($r, $after) < 0`, in {@see ALPHABET} and never ending in
     *          its lowest character.
     * @throws InvalidArgumentException If a neighbour is not written in
     *          {@see ALPHABET}, if the two are not in that order (which for two
     *          rows read out of one group means the read was stale — re-read,
     *          do not retry), or if the answer would not fit
     *          {@see MAX_LENGTH}.
     */
    public static function between(?string $before, ?string $after): string
    {
        $low = self::lowerBound($before);
        $high = self::upperBound($after);

        if ($high !== null && strcmp($low, $high) >= 0) {
            throw new InvalidArgumentException(
                'Rank::between() needs neighbours in order and with room between them; got '
                . var_export($before, true) . ' before ' . var_export($after, true) . '.'
            );
        }

        // An append — a lower neighbour and nothing above it — is the one case
        // that steps rather than halves. Everything else, the empty ordering
        // included, is a bisection of a bounded interval.
        $rank = $high === null && $low !== ''
            ? self::successor($low)
            : self::midpoint($low, $high);

        // ⚠️ REFUSED, NOT TRUNCATED. See MAX_LENGTH: a shortened rank is a
        // different rank, and the list it produces is one nobody asked for.
        if (strlen($rank) > self::MAX_LENGTH) {
            throw new InvalidArgumentException(
                'Rank::between() ran past ' . self::MAX_LENGTH . ' characters; the group needed '
                . 'renormalising ' . (self::MAX_LENGTH - self::RENORMALISE_AT) . ' characters ago.'
            );
        }

        return $rank;
    }

    /**
     * The rank for the first row in an empty ordering.
     *
     * The midpoint of the whole space rather than its start, so the next row
     * has room on either side of it — a first rank of `"0…"` would put every
     * later insertion above it and half the space permanently out of reach.
     *
     * @return string
     */
    public static function first(): string
    {
        return self::between(null, null);
    }

    /**
     * A run of strictly increasing ranks, all strictly between two neighbours.
     *
     * ⚠️ NOT `between()` IN A LOOP. Called repeatedly against the same fixed
     * neighbour, `between()` walks into the gap one halving at a time and the
     * strings deepen linearly in the number of rows. This bisects instead —
     * middle first, then each half — so the depth is logarithmic in `$count`:
     * measured, a thousand rows between two adjacent neighbours come out **3
     * characters** long, where the walk reaches **201**.
     *
     * ⚠️ AND THE UNBOUNDED CASE IS THE BACKFILL'S. With no neighbour on either
     * side there is nothing to stay between, so this hands over to
     * {@see renormalise()}, which spreads the whole space evenly and is shorter
     * still — 4 characters for any group this product can hold.
     *
     * @param string|null $before As {@see between()}.
     * @param string|null $after As {@see between()}.
     * @param int $count How many ranks. Zero returns an empty array.
     * @return array<int, string> In ascending order.
     * @throws InvalidArgumentException On a count below zero or above
     *          {@see MAX_GROUP}, or for the reasons {@see between()} gives.
     */
    public static function sequence(?string $before, ?string $after, int $count): array
    {
        // The same bound renormalise() takes, and for the same reason: a list a
        // person reads is not this long, so a count above it is a bug upstream.
        if ($count < 0 || $count > self::MAX_GROUP) {
            throw new InvalidArgumentException(
                'Rank::sequence() makes 0 to ' . self::MAX_GROUP . ' ranks; asked for ' . $count . '.'
            );
        }

        $low = self::lowerBound($before);
        $high = self::upperBound($after);

        if ($high !== null && strcmp($low, $high) >= 0) {
            throw new InvalidArgumentException(
                'Rank::sequence() needs neighbours in order and with room between them; got '
                . var_export($before, true) . ' before ' . var_export($after, true) . '.'
            );
        }

        if ($count === 0) {
            return [];
        }

        if ($low === '' && $high === null) {
            return self::renormalise($count);
        }

        $ranks = [];
        self::bisect($low, $high, $count, $ranks);

        return $ranks;
    }

    /**
     * Whether a group's ranks should be rewritten before it is written to again.
     *
     * Three ways a group earns a rewrite, and they are one question — *can this
     * group still take an insertion, and will it still be short afterwards?*
     *
     *  1. **Depth.** Something is at least {@see RENORMALISE_AT} characters, so
     *     the group has been dropped into the same gap over and over and is
     *     spending the margin before {@see MAX_LENGTH}.
     *  2. **A tie.** Two rows carry the same rank, so their order is whatever
     *     the tie-break happens to be — which is the exact state a rank exists
     *     to remove.
     *  3. **A rank that cannot be inserted against.** Empty, or holding a
     *     character outside {@see ALPHABET}, or ending in its lowest character.
     *     The last is the prefix trap in the class header: nothing sorts between
     *     `"a"` and `"a0"`, so a drop above such a row has no answer, and a
     *     rewrite is what gives it one.
     *
     * ⚠️ ASK THIS **BEFORE** THE INSERT, NOT AFTER. Rewriting a group after a
     * failed drop means the reader saw an error; rewriting before it means they
     * saw a drop that worked. Exhaustion is handled at write time, not
     * discovered.
     *
     * @param array<int|string, string> $ranks Every rank in one ordered group.
     * @return bool
     */
    public static function needsRenormalising(array $ranks): bool
    {
        foreach ($ranks as $rank) {
            if ($rank === '' || strlen($rank) >= self::RENORMALISE_AT) {
                return true;
            }

            if (strspn($rank, self::ALPHABET) !== strlen($rank)) {
                return true;
            }

            if ($rank[strlen($rank) - 1] === self::ALPHABET[0]) {
                return true;
            }
        }

        // Compared as strings — see the header on PHP's `<`. array_unique()
        // defaults to SORT_STRING, which is the comparison we want.
        return count(array_unique($ranks)) !== count($ranks);
    }

    /**
     * Evenly spread ranks, for rewriting a group that has run deep.
     *
     * Every rank comes out the same width, which is the smallest width whose
     * space is at least twice the number of rows. That doubling is deliberate:
     * a rewrite that packed the rows edge to edge would leave no room to insert
     * between two of them and the next drag would deepen the strings again
     * immediately.
     *
     * ⚠️ THE ROWS' ORDER IS THE CALLER'S TO KEEP. This returns ranks, not an
     * assignment: hand them out in the order the group is already read in, or
     * the rewrite reorders the list it was supposed to leave alone.
     *
     * @param int $count How many rows the group holds.
     * @return array<int, string> In ascending order, none ending in
     *          {@see ALPHABET}'s lowest character.
     * @throws InvalidArgumentException On a negative count, or one above
     *          {@see MAX_GROUP}.
     */
    public static function renormalise(int $count): array
    {
        if ($count < 0 || $count > self::MAX_GROUP) {
            throw new InvalidArgumentException(
                'Rank::renormalise() spreads 0 to ' . self::MAX_GROUP . ' ranks; asked for ' . $count . '.'
            );
        }

        if ($count === 0) {
            return [];
        }

        $width = 1;
        $span = self::BASE;

        while ($span < 2 * ($count + 1)) {
            $span *= self::BASE;
            $width++;
        }

        // At least 2, because $span is at least twice ($count + 1) — which is
        // what makes the +1 nudge below safe.
        $step = intdiv($span, $count + 1);
        $ranks = [];

        for ($i = 1; $i <= $count; $i++) {
            $value = $i * $step;

            // ⚠️ THE NUDGE OFF A TRAILING LOWEST DIGIT. An evenly spaced value
            // lands on a multiple of the base often — every time for a group of
            // 35 — and a rank ending in `0` is one nothing can be inserted
            // above. Moving it up one keeps the spread (the gaps are at least
            // 2) and takes it out of the trap.
            if ($value % self::BASE === 0) {
                $value++;
            }

            $ranks[] = self::encode($value, $width);
        }

        return $ranks;
    }

    /**
     * The lower neighbour as this class reads it: '' means "no neighbour".
     *
     * A trailing run of the lowest digit is trimmed because it denotes the same
     * number — `"a0"` and `"a"` are one value — and the trimmed form is the one
     * the arithmetic can work with. Trimming here is safe in the direction it
     * matters: the only strings between `"a"` and `"a0"` all end in `0`, and
     * this class never emits one, so an answer above the trimmed form is always
     * above the original too.
     *
     * @param string|null $rank
     * @return string
     * @throws InvalidArgumentException If not written in {@see ALPHABET}.
     */
    private static function lowerBound(?string $rank): string
    {
        if ($rank === null || $rank === '') {
            return '';
        }

        self::assertAlphabet($rank);

        return rtrim($rank, self::ALPHABET[0]);
    }

    /**
     * The upper neighbour: null means "no neighbour", i.e. the end of the list.
     *
     * ⚠️ A RANK THAT TRIMS TO NOTHING IS NOT "THE END OF THE LIST". `"0"`
     * denotes zero, and nothing sorts below zero, so the interval is empty and
     * the caller is told rather than handed a rank above its own upper bound.
     * Only a null or empty argument means unbounded.
     *
     * @param string|null $rank
     * @return string|null
     * @throws InvalidArgumentException If not written in {@see ALPHABET}, or if
     *          it denotes zero.
     */
    private static function upperBound(?string $rank): ?string
    {
        if ($rank === null || $rank === '') {
            return null;
        }

        self::assertAlphabet($rank);

        $trimmed = rtrim($rank, self::ALPHABET[0]);

        if ($trimmed === '') {
            throw new InvalidArgumentException(
                'Rank::between() was given ' . var_export($rank, true) . ' as an upper neighbour, '
                . 'which denotes zero; nothing sorts below it.'
            );
        }

        return $trimmed;
    }

    /**
     * Refuse a string that is not written in the alphabet.
     *
     * A stray character orders unpredictably against the rest — under
     * `utf8mb4_unicode_ci` an accented letter may sort as its unaccented base,
     * and punctuation may be ignored entirely — so PHP and MySQL would stop
     * agreeing about the list.
     *
     * @param string $rank
     * @return void
     * @throws InvalidArgumentException
     */
    private static function assertAlphabet(string $rank): void
    {
        if (strspn($rank, self::ALPHABET) !== strlen($rank)) {
            throw new InvalidArgumentException(
                'A rank is written in ' . self::ALPHABET . '; got ' . var_export($rank, true) . '.'
            );
        }
    }

    /**
     * The digit at a position, reading past the end of a rank as zero.
     *
     * A rank is a fraction, so `"a"` is `"a000…"` — the shorter string is not
     * missing digits, its digits are zero.
     *
     * @param string $rank
     * @param int $position
     * @return int An index into {@see ALPHABET}.
     */
    private static function digitAt(string $rank, int $position): int
    {
        if ($position >= strlen($rank)) {
            return 0;
        }

        return (int) strpos(self::ALPHABET, $rank[$position]);
    }

    /**
     * A rank between a trimmed lower bound and a trimmed upper bound or null.
     *
     * Walks the two fractions digit by digit. While they agree there is nothing
     * to choose, so the digit is copied. At the first digit where they differ:
     *
     *  - if a digit fits strictly between them, take the middle one and stop —
     *    that middle is always above the lower digit, so it is never the
     *    alphabet's lowest character and the result is in normal form;
     *  - if they are adjacent there is no room at this depth, so take the lower
     *    bound's digit and go deeper into its tail, copying its `z`s until one
     *    of its digits has room above it (or it runs out, which reads as `0`
     *    and always has room).
     *
     * Both loops terminate: the outer one because the bounds are known to
     * differ, and the inner one because a rank is finite and its first missing
     * digit is `0`.
     *
     * ⚠️ A NULL `$high` READS AS 1.0 HERE, AND THAT IS ONLY RIGHT FOR A SPLIT.
     * Halving the distance to a ceiling nothing ever reaches is the correct
     * answer when you are dividing an open interval a known number of ways —
     * which is {@see bisect()}'s job, and the only caller that still hands a
     * null in. It is the WRONG answer for an append repeated forever, because
     * each halving spends most of what is left; {@see between()} therefore
     * sends that case to {@see successor()} and never here.
     *
     * @param string $low '' for the head of the list.
     * @param string|null $high null for the tail.
     * @return string
     */
    private static function midpoint(string $low, ?string $high): string
    {
        $out = '';

        for ($position = 0;; $position++) {
            $lowDigit = self::digitAt($low, $position);
            // One past the last digit, i.e. 1.0 — the fraction no rank reaches.
            $highDigit = $high === null ? self::BASE : self::digitAt($high, $position);

            if ($lowDigit === $highDigit) {
                $out .= self::ALPHABET[$lowDigit];
                continue;
            }

            if ($highDigit - $lowDigit >= 2) {
                return $out . self::ALPHABET[intdiv($lowDigit + $highDigit, 2)];
            }

            $out .= self::ALPHABET[$lowDigit];

            for ($deeper = $position + 1;; $deeper++) {
                $tailDigit = self::digitAt($low, $deeper);

                if ($tailDigit < self::BASE - 1) {
                    return $out . self::ALPHABET[intdiv($tailDigit + self::BASE, 2)];
                }

                $out .= self::ALPHABET[self::BASE - 1];
            }
        }
    }

    /**
     * The next rank above one that has nothing above it: an APPEND.
     *
     * The rule, in one line: **increment `$low` in place, and when every digit
     * is already the alphabet's last, double the width.** Precisely —
     *
     *  1. Find the rightmost digit below `z`, raise it by one, and zero the
     *     digits after it. That is `+1` at `$low`'s own width, so the answer is
     *     the same length as `$low` and strictly above it.
     *  2. If that left a trailing `0` — it does whenever the raised digit was
     *     not the last one — make it a `1`. Costs a value nobody can use
     *     anyway, and keeps the normal form the header insists on.
     *  3. If there was no digit below `z`, `$low` is `zzz…z` and the only space
     *     above it is *inside* it. Extend: `$low`, then as many `0`s as `$low`
     *     has characters, then a `1`.
     *
     * ⚠️ **THE WIDTH DOUBLES BECAUSE ADDING ONE CHARACTER WOULD BE LINEAR
     * AGAIN.** Above `z…z` (k characters) only strings carrying that same
     * prefix sort higher, so a width of `k + m` holds `36^m` of them. Extending
     * by a single character buys `m = 1` — 35 more appends, then another
     * character, then 35 more: a character every 35 writes, which is 6× further
     * from the wall than bisecting was and still a wall (measured: 58 characters
     * at 2,000 appends, refused at 8,909). Doubling buys `m = k + 1`, so each
     * level holds `36^(k+1)` — the SQUARE of what the level before it held.
     * Measured end to end:
     * width 1 for appends 1–18, width 3 for 19–1,278, width 7 for 1,279–1,634,238,
     * width 15 after that. A board of a million appended rows carries
     * seven-character ranks, and {@see MAX_LENGTH} is not reachable by appending.
     *
     * ⚠️ **STRICTLY GREATER, NEVER "GREATER OR EQUAL".** Every branch raises a
     * digit or lengthens the string with a non-zero tail, so `strcmp()` puts the
     * answer strictly above `$low` — which is what the caller is promising the
     * reader when it says "put this at the end".
     *
     * ⚠️ **THE CALLER IS ASSERTING `$low` IS THE GREATEST RANK IN THE GROUP.**
     * This steps past `$low` and past nothing else, because with no upper
     * neighbour there is nothing else to know about. Handing in a middling row's
     * rank does not append after the list, it appends after *that row* — and may
     * land under rows that are already above it. The allocators read `MAX(rank)`
     * for exactly this reason.
     *
     * ⚠️ **NO CLAMP HERE, A REFUSAL IN {@see between()}.** The doubling is
     * capped at {@see MAX_LENGTH} so a pathological `$low` cannot ask for a
     * 500-character string, but a `$low` that is already `z` × 255 has genuinely
     * nothing above it inside the column: this returns the 256-character answer
     * and lets `between()` refuse it, rather than inventing a shorter one that
     * would sort *below* the row it was supposed to follow.
     *
     * @param string $low A non-empty, trimmed lower bound.
     * @return string A rank `r` with `strcmp($low, $r) < 0`, in {@see ALPHABET}
     *          and never ending in its lowest character. May exceed
     *          {@see MAX_LENGTH}; the caller checks.
     */
    private static function successor(string $low): string
    {
        $width = strlen($low);

        for ($position = $width - 1; $position >= 0; $position--) {
            $digit = self::digitAt($low, $position);

            if ($digit === self::BASE - 1) {
                continue;
            }

            $out = substr($low, 0, $position)
                . self::ALPHABET[$digit + 1]
                . str_repeat(self::ALPHABET[0], $width - 1 - $position);

            if ($out[$width - 1] === self::ALPHABET[0]) {
                $out[$width - 1] = self::ALPHABET[1];
            }

            return $out;
        }

        // Every digit is the alphabet's last. min() keeps the doubling inside
        // the column; max() keeps it longer than $low even when min() did not,
        // so the string is still strictly greater and between() can refuse it.
        $wider = max($width + 1, min(2 * $width + 1, self::MAX_LENGTH));

        return $low . str_repeat(self::ALPHABET[0], $wider - $width - 1) . self::ALPHABET[1];
    }

    /**
     * Fill `$ranks` with `$count` ranks between two bounds, middle first.
     *
     * Bisection rather than a walk: the recursion is `log2($count)` deep, so
     * the strings deepen by at most about that, where a left-to-right walk
     * would deepen by a fifth of `$count`.
     *
     * @param string $low
     * @param string|null $high
     * @param int $count
     * @param array<int, string> $ranks Appended to, in ascending order.
     * @return void
     */
    private static function bisect(string $low, ?string $high, int $count, array &$ranks): void
    {
        if ($count <= 0) {
            return;
        }

        $middle = self::midpoint($low, $high);
        $below = intdiv($count - 1, 2);

        self::bisect($low, $middle, $below, $ranks);
        $ranks[] = $middle;
        self::bisect($middle, $high, $count - 1 - $below, $ranks);
    }

    /**
     * A base-36 fraction of a fixed width, from its value in units of 36^width.
     *
     * @param int $value
     * @param int $width
     * @return string
     */
    private static function encode(int $value, int $width): string
    {
        $out = '';

        for ($i = 0; $i < $width; $i++) {
            $out = self::ALPHABET[$value % self::BASE] . $out;
            $value = intdiv($value, self::BASE);
        }

        return $out;
    }
}
