<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskTimeService;
use PHPUnit\Framework\TestCase;

/**
 * What a stopped clock is willing to say the run was worth.
 *
 * ⚠️ THE ONE RULE THIS PINS IS THE REFUSAL. A timer left running overnight is
 * the expected case rather than the edge — forgetting to press stop is the same
 * inattention the feature exists to accommodate — so the thing that must never
 * happen is a plausible number being handed back. Every other case here exists
 * to show that the refusal is narrow.
 *
 * Pure: no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TimeRunProposalTest.php
 */
final class TimeRunProposalTest extends TestCase
{
    private function hours(float $hours): int
    {
        return (int) round($hours * 3600);
    }

    public function testAnOrdinaryRunProposesItsOwnLength(): void
    {
        $this->assertSame(25, TaskTimeService::proposedMinutes($this->hours(25 / 60)));
        $this->assertSame(90, TaskTimeService::proposedMinutes($this->hours(1.5)));
    }

    /**
     * ⚠️ A CLAIM OF NOUGHT MINUTES IS REFUSED BY THE SERVICE, so proposing one
     * would put the reader in front of a box that cannot be saved as offered.
     */
    public function testARunUnderAMinuteProposesOneRatherThanNought(): void
    {
        $this->assertSame(1, TaskTimeService::proposedMinutes(20));
        $this->assertSame(1, TaskTimeService::proposedMinutes(0));
    }

    /**
     * ⚠️ THE THRESHOLD IS EXCLUSIVE, so a run of exactly six hours is still an
     * ordinary one. Somebody who really did sit down for a morning and an
     * afternoon should not be interrogated about it.
     */
    public function testTheThresholdItselfIsStillAnOrdinaryRun(): void
    {
        $exactly = TaskTimeService::RUNAWAY_HOURS * 3600;

        $this->assertFalse(TaskTimeService::isUnattended($exactly));
        $this->assertSame(TaskTimeService::RUNAWAY_HOURS * 60, TaskTimeService::proposedMinutes($exactly));
    }

    /**
     * ⚠️ AND ONE SECOND PAST IT, THE CLOCK STOPS GUESSING. Not a cap: nothing
     * is refused and nothing is truncated. The product simply declines to put a
     * number in front of somebody who has just demonstrated they were not
     * watching.
     */
    public function testPastTheThresholdNothingIsProposed(): void
    {
        $this->assertTrue(TaskTimeService::isUnattended((TaskTimeService::RUNAWAY_HOURS * 3600) + 1));
        $this->assertNull(TaskTimeService::proposedMinutes((TaskTimeService::RUNAWAY_HOURS * 3600) + 1));
    }

    /**
     * ⚠️ THE CASE THE WHOLE DESIGN IS ABOUT. Fourteen hours must not come back
     * as eight, or as 1440, or as anything at all — a capped figure is a
     * believable lie, and believable is what makes it dangerous.
     */
    public function testAnOvernightRunProposesNothingAtAll(): void
    {
        $this->assertNull(TaskTimeService::proposedMinutes($this->hours(14)));
        $this->assertNull(TaskTimeService::proposedMinutes($this->hours(72)));
    }

    /**
     * ⚠️ A NEGATIVE ELAPSED IS NOT A NEGATIVE PROPOSAL. Two machines whose
     * clocks disagree by a few seconds is ordinary, and the reader cannot be
     * shown minus one minute.
     */
    public function testAClockThatDisagreesWithItselfStillProposesSomethingSane(): void
    {
        $this->assertSame(1, TaskTimeService::proposedMinutes(-30));
        $this->assertFalse(TaskTimeService::isUnattended(-30));
    }
}
