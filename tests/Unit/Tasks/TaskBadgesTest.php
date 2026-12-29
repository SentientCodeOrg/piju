<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskBadges;
use PHPUnit\Framework\TestCase;

/**
 * What the five numbers have earned, with no database and no clock.
 *
 * ⚠️ THE POINT OF THE CLASS IS THAT THERE IS NOTHING TO SYNCHRONISE. A badge is
 * a sentence about the history, derived on every read, so these tests are the
 * whole specification — there is no stored row to disagree with them, and
 * changing a threshold re-answers the past rather than leaving rows behind that
 * no rule can explain.
 *
 * Pure: no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskBadgesTest.php
 */
final class TaskBadgesTest extends TestCase
{
    /**
     * ⚠️ EVERY FAMILY, ALWAYS, WHICH IS WHAT MAKES THE "FINISHED TOGETHER" TEST
     * BELOW MEAN ANYTHING. A default that named only some of them would let a
     * new family pass `next()` silently as permanently unearned.
     *
     * @param array<string, int> $overrides
     * @return array{total: int, streak: int, weeks: int, goal_days: int, closes: int, week_closes: int}
     */
    private function reached(array $overrides = []): array
    {
        return $overrides + [
            'total' => 0,
            'streak' => 0,
            'weeks' => 0,
            'goal_days' => 0,
            // The shutdown ritual's family — phase S3.
            'closes' => 0,
            // And the weekly bookend's — phase W3.
            'week_closes' => 0,
        ];
    }

    /**
     * @param array<int, array<string, mixed>> $badges
     * @return array<int, string>
     */
    private function keys(array $badges): array
    {
        return array_column($badges, 'key');
    }

    // ------------------------------------------------------------ earning

    public function testNothingFinishedEarnsNothing(): void
    {
        $this->assertSame([], TaskBadges::earned($this->reached()));
        $this->assertSame(0, TaskBadges::tally($this->reached())['earned']);
    }

    /**
     * ⚠️ EVERY TIER AT OR BELOW THE NUMBER, not only the highest. A wall that
     * showed the hundredth badge and not the tenth would read as a reader who
     * had skipped one.
     */
    public function testReachingATierEarnsEveryTierBeneathIt(): void
    {
        $earned = $this->keys(TaskBadges::earned($this->reached(['total' => 120])));

        $this->assertContains('total_10', $earned);
        $this->assertContains('total_50', $earned);
        $this->assertContains('total_100', $earned);
        $this->assertNotContains('total_500', $earned);
    }

    public function testExactlyTheThresholdEarnsIt(): void
    {
        $this->assertContains('streak_7', $this->keys(TaskBadges::earned($this->reached(['streak' => 7]))));
        $this->assertNotContains('streak_7', $this->keys(TaskBadges::earned($this->reached(['streak' => 6]))));
    }

    /**
     * ⚠️ A MISSING FAMILY IS NOUGHT, NOT AN ERROR. The report always sends all
     * four, but a caller that grows a fifth number must not make this throw for
     * every reader on the instance.
     */
    public function testAnAbsentOrNegativeNumberIsNought(): void
    {
        $this->assertSame([], TaskBadges::earned(['total' => 0]));
        $this->assertSame([], TaskBadges::earned($this->reached(['total' => -12])));
    }

    // ------------------------------------------------------------ the order

    /**
     * ⚠️ THE RAREST FIRST, ACROSS FAMILIES. A strip that can only draw three
     * has to draw the three worth drawing, and the big thresholds are the rare
     * ones because a threshold is set at the point it becomes hard.
     */
    public function testTheEarnedOnesLeadWithTheRarest(): void
    {
        $earned = $this->keys(TaskBadges::earned($this->reached([
            'total' => 120,
            'streak' => 8,
            'goal_days' => 30,
        ])));

        $this->assertSame('total_100', $earned[0]);
    }

    /**
     * ⚠️ AND THE ORDER IS STABLE. Two families meeting at the same threshold
     * must not swap places between loads, or a card redrawn by the front page's
     * live refresh would reshuffle under the reader.
     */
    public function testTwoFamiliesAtTheSameThresholdKeepTheirOrder(): void
    {
        $reached = $this->reached(['total' => 5000, 'streak' => 100, 'weeks' => 52, 'goal_days' => 500]);

        $this->assertSame(
            $this->keys(TaskBadges::earned($reached)),
            $this->keys(TaskBadges::earned($reached))
        );
    }

    // ------------------------------------------------------------- what next

    /**
     * ⚠️ THE NEAREST UNEARNED ONE PER FAMILY, which is only the nearest because
     * TIERS is ascending — next() returns the first that does not fit and stops.
     */
    public function testTheNextBadgeIsTheNearestUnearnedOne(): void
    {
        $next = TaskBadges::next($this->reached(['total' => 120]));
        $totals = array_values(array_filter($next, static fn (array $b): bool => $b['family'] === 'total'));

        $this->assertCount(1, $totals);
        $this->assertSame(500, $totals[0]['threshold']);
        $this->assertSame(380, $totals[0]['remaining']);
    }

    /**
     * ⚠️ A FINISHED FAMILY IS ABSENT, not present with a null. A reader who has
     * every `total` badge has nothing left to reach there, and a locked box
     * saying so would be furniture on every load forever.
     */
    public function testAFinishedFamilyIsNotOfferedANextBadge(): void
    {
        $next = TaskBadges::next($this->reached(['total' => 9000]));

        $this->assertNotContains('total', array_column($next, 'family'));
        $this->assertContains('streak', array_column($next, 'family'));
    }

    /**
     * ⚠️ AND IT IS THE TEST A NEW FAMILY BREAKS FIRST. Adding one to TIERS
     * without a number in `reached()` above leaves `next()` returning its
     * lowest tier forever, which is exactly what this refuses.
     */
    public function testEveryFamilyIsFinishedTogether(): void
    {
        $reached = $this->reached([
            'total' => 9000,
            'streak' => 200,
            'weeks' => 99,
            'goal_days' => 999,
            'closes' => 200,
            'week_closes' => 99,
        ]);

        $this->assertSame([], TaskBadges::next($reached));

        $tally = TaskBadges::tally($reached);
        $this->assertSame($tally['total'], $tally['earned']);
    }

    /**
     * ⚠️ EVERY FAMILY IN TIERS IS ALSO NAMED IN `reached()` ABOVE, checked from
     * the constant rather than from a list written here — which is what makes
     * the two tests above stay honest when a sixth family arrives.
     */
    public function testTheFixtureNamesEveryFamily(): void
    {
        $this->assertSame(
            array_keys(TaskBadges::TIERS),
            array_keys($this->reached())
        );
    }

    // ------------------------------------------------------------- the set

    /**
     * ⚠️ THE THRESHOLDS ASCEND, AND next() DEPENDS ON IT. A family reordered by
     * hand would silently start offering a badge the reader has already earned.
     */
    public function testEveryFamilysThresholdsAscend(): void
    {
        foreach (TaskBadges::TIERS as $family => $thresholds) {
            $sorted = $thresholds;
            sort($sorted);

            $this->assertSame($sorted, $thresholds, $family . ' must ascend');
            $this->assertSame($sorted, array_unique($sorted), $family . ' must not repeat a threshold');
        }
    }

    /**
     * ⚠️ EVERY FAMILY HAS A GLYPH AND A `badge_<family>` STRING. The view names
     * both by interpolation, so a family added without either draws a blank
     * square, or the literal key, on every reader's page.
     */
    public function testEveryFamilyHasAGlyphAndAName(): void
    {
        // ⚠️ THE LANG ARRAY IS `require`d, NOT ASKED FOR THROUGH __(). A missing
        // key returns the key itself, which is truthy — so asserting through the
        // translator would pass whether or not the string exists.
        $strings = require __DIR__ . '/../../../lang/en/app.php';

        foreach (array_keys(TaskBadges::TIERS) as $family) {
            $this->assertArrayHasKey($family, TaskBadges::GLYPHS);
            $this->assertArrayHasKey('badge_' . $family, $strings);
        }
    }

    /**
     * ⚠️ AND NO TWO FAMILIES SHARE ONE, which is a rule and not a coincidence.
     * `earned()` builds a strip of the three rarest badges across families; two
     * families drawn with the same glyph would read there as one family drawn
     * twice, which is the failure that sort exists to avoid in the first place.
     *
     * Phase W3 is where this stopped being obvious: `week_closes` is about the
     * "Close the week" button, and that button wears `fa-moon` — the same mark
     * `closes` took in phase S3. The family had to take a different one.
     */
    public function testNoTwoFamiliesWearTheSameGlyph(): void
    {
        $glyphs = array_intersect_key(TaskBadges::GLYPHS, TaskBadges::TIERS);

        $this->assertSame(
            count($glyphs),
            count(array_unique($glyphs)),
            'two families share a glyph: ' . implode(', ', $glyphs)
        );
    }

    /**
     * ⚠️ ONE LADDER PER UNIT, ACROSS FAMILIES. `streak` and `closes` both count
     * consecutive DAYS; `weeks` and `week_closes` both count consecutive WEEKS.
     * Two ladders in one unit would be two answers to "how long is a long run
     * of days" — or of weeks — on the same page, and the divergence would be
     * invisible: nothing on the wall says which family a rung came from.
     *
     * ⚠️ WRITTEN OUT RATHER THAN DERIVED, deliberately. There is no "unit"
     * field on a family to group by, and inventing one to satisfy a test would
     * be the test writing the production code. This is the pairing said once,
     * where a future family in either unit has to come and disagree with it.
     */
    public function testTheTwoRunUnitsHaveOneLadderEach(): void
    {
        $this->assertSame(
            TaskBadges::TIERS['streak'],
            TaskBadges::TIERS['closes'],
            'days'
        );

        $this->assertSame(
            TaskBadges::TIERS['weeks'],
            TaskBadges::TIERS['week_closes'],
            'weeks'
        );
    }

    /**
     * ⚠️ AND THE KEY IS THE FAMILY PLUS THE THRESHOLD, uniquely. It is what the
     * view keys its markup on, so a collision would draw one badge twice and
     * another never.
     */
    public function testEveryBadgeKeyIsUnique(): void
    {
        $keys = $this->keys(TaskBadges::all($this->reached()));

        $this->assertSame($keys, array_unique($keys));
        $this->assertCount(TaskBadges::tally($this->reached())['total'], $keys);
    }
}
