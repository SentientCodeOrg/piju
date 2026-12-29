<?php

namespace Tests\Unit\Tasks;

use App\Models\Task;
use App\Services\FocusPick;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * Which one task the focus screen shows.
 *
 * Pure — no container, no database — so it runs under the plain PHPUnit
 * harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/FocusPickTest.php
 */
final class FocusPickTest extends TestCase
{
    /** The day every case below is read against. */
    private function today(): Carbon
    {
        return Carbon::parse('2026-08-27');
    }

    /**
     * A stand-in for a Task row: the three columns FocusPick reads.
     *
     * @param int $id
     * @param string|null $due
     * @param string|null $priority
     * @return object
     */
    private function task(int $id, ?string $due, ?string $priority = null): object
    {
        return (object) ['id' => $id, 'due_date' => $due, 'priority' => $priority];
    }

    /**
     * ⚠️ DEADLINE OUTRANKS PRIORITY. A low task three days late is work
     * somebody is already waiting on; an urgent one due next month is not yet
     * work at all.
     */
    public function testLateAndLowBeatsUrgentAndDistant(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, '2026-09-30', Task::PRIORITY_URGENT),
            $this->task(2, '2026-08-24', Task::PRIORITY_LOW),
        ], $this->today());

        $this->assertSame(2, $chosen['task']->id);
    }

    /**
     * ⚠️ TODAY IS NOT OVERDUE — the distinction DueBucket draws, and getting it
     * wrong turns every morning into a page of red. Within one bucket the rank
     * is what decides.
     */
    public function testInsideOneBucketThePriorityDecides(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, '2026-08-27', Task::PRIORITY_LOW),
            $this->task(2, '2026-08-27', Task::PRIORITY_URGENT),
            $this->task(3, '2026-08-27', Task::PRIORITY_MEDIUM),
        ], $this->today());

        $this->assertSame(2, $chosen['task']->id);
    }

    /**
     * An overdue task leads a task due today, which leads one due this week.
     */
    public function testTheBucketsReadInDueBucketsOwnOrder(): void
    {
        $order = [];
        $skip = [];

        for ($i = 0; $i < 3; $i++) {
            $chosen = FocusPick::chooseFrom([
                $this->task(1, '2026-08-29'),
                $this->task(2, '2026-08-20'),
                $this->task(3, '2026-08-27'),
            ], $this->today(), $skip);

            $order[] = (int) $chosen['task']->id;
            $skip[] = (int) $chosen['task']->id;
        }

        $this->assertSame([2, 3, 1], $order);
    }

    /**
     * ⚠️ UNDATED IS LAST, not first. A task nobody has decided about is not
     * more urgent than one with a deadline, however high its rank.
     */
    public function testAnUndatedUrgentTaskDoesNotJumpADatedOne(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, null, Task::PRIORITY_URGENT),
            $this->task(2, '2026-09-15', Task::PRIORITY_LOW),
        ], $this->today());

        $this->assertSame(2, $chosen['task']->id);
    }

    /**
     * ⚠️ THERE IS ONE `overdue` BUCKET, so five days late and five years late
     * are alike in the first two keys — and falling straight to the id from
     * there would rank a backlog by the order somebody typed it in.
     */
    public function testInsideOneBucketAndRankTheOlderDeadlineLeads(): void
    {
        $chosen = FocusPick::chooseFrom([
            // The LOWER id is the recent one, so an id tie-break would pick it.
            $this->task(1, '2026-08-26', Task::PRIORITY_HIGH),
            $this->task(2, '2020-01-01', Task::PRIORITY_HIGH),
        ], $this->today());

        $this->assertSame(2, $chosen['task']->id);
    }

    /**
     * ⚠️ AND IT NEVER PROMOTES ANYTHING PAST A PRIORITY. The date breaks ties
     * INSIDE a bucket and rank; "deadline bucket outranks priority" is the rule
     * the whole order rests on and this must not erode it.
     */
    public function testBeingOlderDoesNotBeatBeingUrgent(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, '2026-08-26', Task::PRIORITY_URGENT),
            $this->task(2, '2020-01-01', Task::PRIORITY_LOW),
        ], $this->today());

        $this->assertSame(1, $chosen['task']->id);
    }

    /**
     * An undated row sorts last among its own kind rather than first, and the
     * sentinel that does it never decides anything across buckets.
     */
    public function testUndatedRowsFallToTheIdAmongThemselves(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(8, null, Task::PRIORITY_HIGH),
            $this->task(3, null, Task::PRIORITY_HIGH),
        ], $this->today());

        $this->assertSame(3, $chosen['task']->id);
    }

    /**
     * ⚠️ STABLE ON ID. Two tasks alike in both facts would otherwise swap
     * places between requests, and a focus screen that shows a different task
     * on reload is one nobody can trust.
     */
    public function testATieBreaksOnIdAndStaysBroken(): void
    {
        $args = [
            $this->task(9, '2026-08-27', Task::PRIORITY_HIGH),
            $this->task(4, '2026-08-27', Task::PRIORITY_HIGH),
        ];

        $this->assertSame(4, FocusPick::chooseFrom($args, $this->today())['task']->id);
        $this->assertSame(4, FocusPick::chooseFrom(array_reverse($args), $this->today())['task']->id);
    }

    /**
     * ⚠️ THE READER ARRIVED HERE BECAUSE THEY COULD NOT CHOOSE. Handing them
     * "you have skipped everything" would be a dead end at exactly the wrong
     * moment, so the list wraps — and the page is told, so it can say so.
     */
    public function testSkippingPastEverythingWrapsRatherThanEmptying(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, '2026-08-20'),
            $this->task(2, '2026-08-27'),
        ], $this->today(), [1, 2]);

        $this->assertSame(1, $chosen['task']->id);
        $this->assertTrue($chosen['wrapped']);
    }

    /**
     * And a wrap is only reported when one actually happened.
     */
    public function testAnOrdinarySkipIsNotAWrap(): void
    {
        $chosen = FocusPick::chooseFrom([
            $this->task(1, '2026-08-20'),
            $this->task(2, '2026-08-27'),
        ], $this->today(), [1]);

        $this->assertSame(2, $chosen['task']->id);
        $this->assertFalse($chosen['wrapped']);
    }

    /**
     * The one empty answer is the true one: no open work at all.
     */
    public function testNoCandidatesIsTheOnlyEmptyAnswer(): void
    {
        $chosen = FocusPick::chooseFrom([], $this->today());

        $this->assertNull($chosen['task']);
        $this->assertFalse($chosen['wrapped']);
    }

    /**
     * ⚠️ `?skip=` ARRIVES FROM A URL BAR. A page that 500s on its own query
     * string is worse than one that ignores it.
     */
    public function testTheSkipListIsCleanedRatherThanTrusted(): void
    {
        $this->assertSame([12, 45], FocusPick::skippedFrom(' 12 , 45 '));
        $this->assertSame([7], FocusPick::skippedFrom('7,7,0,-3,abc'));
        $this->assertSame([], FocusPick::skippedFrom(''));
        $this->assertSame([], FocusPick::skippedFrom(null));
        $this->assertSame([], FocusPick::skippedFrom(['12']));
    }

    /**
     * ⚠️ CAPPED, AND THE OLDEST GO. The reader's most recent skips are the ones
     * they would notice coming back.
     */
    public function testTheSkipListStopsGrowingAndForgetsTheOldest(): void
    {
        $raw = implode(',', range(1, FocusPick::MAX_SKIPPED + 5));
        $ids = FocusPick::skippedFrom($raw);

        $this->assertCount(FocusPick::MAX_SKIPPED, $ids);
        $this->assertSame(6, $ids[0]);
        $this->assertSame(FocusPick::MAX_SKIPPED + 5, end($ids));
    }

    /**
     * Adding to the list is the same cap and the same forgetting.
     */
    public function testAddingToTheSkipListNeverDuplicatesAndNeverOverflows(): void
    {
        $this->assertSame('3,9', FocusPick::skipParam([3], 9));
        $this->assertSame('3,9', FocusPick::skipParam([3, 9], 9));

        $full = range(1, FocusPick::MAX_SKIPPED);
        $grown = explode(',', FocusPick::skipParam($full, 99));

        $this->assertCount(FocusPick::MAX_SKIPPED, $grown);
        $this->assertSame('99', end($grown));
        $this->assertSame('2', $grown[0]);
    }
}
