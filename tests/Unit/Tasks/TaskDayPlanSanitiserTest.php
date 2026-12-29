<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\Ai\TaskDayPlanner;
use App\Services\Ai\TaskDayPlanPrompts;
use PHPUnit\Framework\TestCase;

/**
 * {@see TaskDayPlanner::sanitise()} — the whole security posture of the
 * auto-plan surface, tested without a network.
 *
 * The model is adversarial-to-format by nature, and this is the layer that
 * assumes so: an id belonging to a task the reader was never shown, a start in
 * the middle of a meeting, two blocks at the same minute, `"9:5"`, a negative
 * length, a missing key, an object where a number was asked for. Every rule the
 * design doc lists gets a row here.
 *
 * Mirrors {@see TaskStepSuggesterCleanTest}, which does the same job for the
 * steps play's much simpler answer.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskDayPlanSanitiserTest.php
 */
final class TaskDayPlanSanitiserTest extends TestCase
{
    /** 08:00 to 20:00, now 09:00, one meeting at 10:00–11:00. */
    private const FRAME_START = 480;
    private const FRAME_END = 1200;
    private const NOW = 540;

    /**
     * @param array<int, array{0: int, 1: int}> $spans
     * @return array<string, mixed>
     */
    private function day(array $spans = [[600, 660]], int $now = self::NOW): array
    {
        return [
            'day' => '2026-08-28',
            'now' => $now,
            'frame_start' => self::FRAME_START,
            'frame_end' => self::FRAME_END,
            'spans' => $spans,
        ];
    }

    /**
     * @param array<int, int> $ids
     * @return array<int, array<string, mixed>>
     */
    private function pool(array $ids = [1, 2, 3]): array
    {
        return array_map(
            static fn (int $id): array => [
                'id' => $id,
                'title' => 'Task ' . $id,
                'group' => 'overdue',
                'due' => '2026-08-20',
                'priority' => 'high',
                'estimate' => 60,
                'planned' => 0,
            ],
            $ids
        );
    }

    /**
     * @param array<int, array<string, mixed>> $blocks
     * @param array<int, array{0: int, 1: int}> $spans
     * @return array<int, array<string, mixed>>
     */
    private function sanitise(array $blocks, array $spans = [[600, 660]], int $now = self::NOW): array
    {
        return TaskDayPlanner::sanitise(['blocks' => $blocks], $this->pool(), $this->day($spans, $now));
    }

    // ------------------------------------------------------- the happy path

    public function testACleanAnswerSurvivesWithTheTitleTakenFromThePool(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 60, 'reason' => 'It is overdue'],
            ['task_id' => 2, 'start_time' => '11:00', 'duration_minutes' => 30, 'reason' => 'Short gap'],
        ]);

        $this->assertCount(2, $blocks);
        $this->assertSame(1, $blocks[0]['task_id']);
        $this->assertSame('09:00', $blocks[0]['start_time']);
        $this->assertSame('10:00', $blocks[0]['end_time']);
        $this->assertSame(60, $blocks[0]['duration_minutes']);
        $this->assertSame('It is overdue', $blocks[0]['reason']);
        // ⚠️ THE DATABASE'S TITLE, never the model's echo of it.
        $this->assertSame('Task 1', $blocks[0]['title']);
    }

    /**
     * ⚠️ CONFLICTS ARE RESOLVED IN THE MODEL'S ORDER, THE PANEL READS IN CLOCK
     * ORDER. A proposal list out of clock order is a plan somebody has to sort
     * in their head before they can judge it.
     */
    public function testTheSurvivorsComeBackInClockOrderWhateverOrderTheModelUsed(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '14:00', 'duration_minutes' => 30, 'reason' => ''],
            ['task_id' => 2, 'start_time' => '09:00', 'duration_minutes' => 30, 'reason' => ''],
        ]);

        $this->assertSame(['09:00', '14:00'], array_column($blocks, 'start_time'));
    }

    // ------------------------------------------------------------- the pool

    /**
     * ⚠️ THE MODEL CANNOT NAME A TASK THE READER WAS NOT SHOWN. Everything else
     * in this file is about a bad plan; this one is about a plan against
     * somebody else's work.
     */
    public function testATaskIdThatWasNotInThePoolIsDropped(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 4242, 'start_time' => '09:00', 'duration_minutes' => 60, 'reason' => 'x'],
            ['task_id' => 1, 'start_time' => '11:00', 'duration_minutes' => 60, 'reason' => 'x'],
        ]);

        $this->assertSame([1], array_column($blocks, 'task_id'));
    }

    public function testATaskIdSentAsAStringIsStillReadAsTheNumberItIs(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => '2', 'start_time' => '09:00', 'duration_minutes' => 60, 'reason' => 'x'],
        ]);

        $this->assertSame([2], array_column($blocks, 'task_id'));
    }

    public function testATaskIdThatIsNotANumberAtAllIsDropped(): void
    {
        $this->assertSame([], $this->sanitise([
            ['task_id' => 'the report', 'start_time' => '09:00', 'duration_minutes' => 60, 'reason' => 'x'],
        ]));
    }

    /**
     * ⚠️ ONE BLOCK PER TASK, FIRST WINS — the v1 decision that a task is never
     * split across gaps. A model asked not to split will occasionally do it
     * anyway, and the second half is what gets dropped.
     */
    public function testATaskProposedTwiceIsPlacedOnceAndItIsTheFirstOne(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30, 'reason' => 'first'],
            ['task_id' => 1, 'start_time' => '14:00', 'duration_minutes' => 30, 'reason' => 'second'],
        ]);

        $this->assertCount(1, $blocks);
        $this->assertSame('09:00', $blocks[0]['start_time']);
        $this->assertSame('first', $blocks[0]['reason']);
    }

    // ------------------------------------------------------------ the clock

    public function testAStartIsSnappedToTheFiveMinuteStep(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:03', 'duration_minutes' => 30, 'reason' => 'x'],
        ]);

        $this->assertSame('09:05', $blocks[0]['start_time']);
    }

    /**
     * ⚠️ MORE FORGIVING THAN THE COLUMN READER, deliberately: the model was
     * asked for `H:i` and occasionally drops the leading zero. Dropping a whole
     * billed proposal over a missing character is the wrong trade, and the
     * value is range-checked and snapped either way.
     */
    public function testAClockTimeMissingItsLeadingZeroIsReadRatherThanDropped(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '9:5', 'duration_minutes' => 30, 'reason' => 'x'],
        ]);

        $this->assertSame('09:05', $blocks[0]['start_time']);
    }

    public function testAStartThatIsNotATimeAtAllIsDropped(): void
    {
        foreach ([['task_id' => 1, 'start_time' => 'morning', 'duration_minutes' => 30],
            ['task_id' => 1, 'start_time' => '25:00', 'duration_minutes' => 30],
            ['task_id' => 1, 'start_time' => '09:75', 'duration_minutes' => 30],
            ['task_id' => 1, 'start_time' => 900, 'duration_minutes' => 30],
            ['task_id' => 1, 'duration_minutes' => 30]] as $row) {
            $this->assertSame([], $this->sanitise([$row]), json_encode($row) . ' survived.');
        }
    }

    /**
     * ⚠️ NOTHING IN THE PAST. A block starting ten minutes ago is one the
     * reader cannot act on, and `/tasks/blocks` would accept it happily.
     */
    public function testAStartBeforeNowIsDropped(): void
    {
        $this->assertSame([], $this->sanitise([
            ['task_id' => 1, 'start_time' => '08:30', 'duration_minutes' => 30, 'reason' => 'x'],
        ]));
    }

    public function testAStartOutsideTheFrameIsDropped(): void
    {
        // Before the working day, on a day where `now` is the frame's start.
        $early = TaskDayPlanner::sanitise(
            ['blocks' => [['task_id' => 1, 'start_time' => '07:00', 'duration_minutes' => 30]]],
            $this->pool(),
            $this->day([], self::FRAME_START)
        );

        $this->assertSame([], $early);

        // And at or after its end: 20:00 is the first folded minute.
        $late = $this->sanitise([
            ['task_id' => 1, 'start_time' => '20:00', 'duration_minutes' => 30, 'reason' => 'x'],
        ]);

        $this->assertSame([], $late);
    }

    // --------------------------------------------------------- the overlaps

    public function testAStartInsideAMeetingIsDropped(): void
    {
        $this->assertSame([], $this->sanitise([
            ['task_id' => 1, 'start_time' => '10:15', 'duration_minutes' => 30, 'reason' => 'x'],
        ]));
    }

    /**
     * ⚠️ EARLIER ROWS WIN, and "earlier" is the model's own order rather than
     * the clock's. The product tolerates overlapping blocks — a reader may
     * double-book themselves on purpose — but a PROPOSAL that books two things
     * at once is the model contradicting itself.
     */
    public function testTwoProposalsThatOverlapEachOtherKeepTheFirst(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 60, 'reason' => 'first'],
            ['task_id' => 2, 'start_time' => '09:30', 'duration_minutes' => 30, 'reason' => 'second'],
        ]);

        $this->assertSame([1], array_column($blocks, 'task_id'));
    }

    /**
     * ⚠️ A LATER ROW THAT COLLIDES IS SHORTENED TO FIT, NOT DROPPED — the rule
     * the docs used to describe as "overlaps dropped", which is only half of
     * it. The clamp is re-run per row against the day's spans PLUS everything
     * already accepted, so a proposal landing thirty minutes before an earlier
     * row becomes a thirty-minute block. Half an hour on the right work is
     * worth having; what IS dropped is a row whose START is inside a claim,
     * because there is no honest shorter block to make out of that.
     */
    public function testALaterRowThatRunsIntoAnEarlierOneIsShortenedRatherThanDropped(): void
    {
        $blocks = $this->sanitise([
            // 11:00 for an hour, taken first.
            ['task_id' => 1, 'start_time' => '11:00', 'duration_minutes' => 60, 'reason' => 'first'],
            // Asks for 90 minutes from 09:00; the meeting at 10:00 leaves 60.
            ['task_id' => 2, 'start_time' => '09:00', 'duration_minutes' => 90, 'reason' => 'second'],
        ]);

        $this->assertSame([2, 1], array_column($blocks, 'task_id'), 'both survive, in clock order');
        $this->assertSame(60, $blocks[0]['duration_minutes']);
        $this->assertSame('10:00', $blocks[0]['end_time']);
    }

    /**
     * ⚠️ AND A ROW SHORTENED HARD LOSES ITS REASON. The model asks for ninety
     * minutes and says "the whole estimate fits here"; the gap holds thirty,
     * the block is shortened to fit — the right trade — and the sentence
     * underneath is then arguing for a block nobody is being offered. Blanked
     * rather than rewritten: inventing a second reason on the model's behalf is
     * the sanitiser writing the answer.
     */
    public function testAReasonIsDroppedWhenTheBlockItArguesForWasCutHard(): void
    {
        // The meeting at 10:00 leaves 60 minutes from 09:00 — a third off 90.
        $hard = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 90, 'reason' => 'the only gap long enough'],
        ]);

        $this->assertSame(60, $hard[0]['duration_minutes']);
        $this->assertSame('', $hard[0]['reason']);

        // ⚠️ AND A SMALL CLAMP KEEPS IT. Losing five minutes off an hour does
        // not make "it is overdue" false, and blanking every clamped row would
        // strip the line off most of a busy day.
        $gentle = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 65, 'reason' => 'it is overdue'],
        ]);

        $this->assertSame(60, $gentle[0]['duration_minutes']);
        $this->assertSame('it is overdue', $gentle[0]['reason']);

        // Nothing clamped at all keeps it, obviously.
        $whole = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30, 'reason' => 'it is overdue'],
        ]);

        $this->assertSame('it is overdue', $whole[0]['reason']);
    }

    public function testABlockMayStartTheMinuteAMeetingEnds(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '11:00', 'duration_minutes' => 60, 'reason' => 'x'],
        ]);

        $this->assertCount(1, $blocks);
        $this->assertSame('11:00', $blocks[0]['start_time']);
    }

    // ---------------------------------------------------------- the lengths

    /**
     * ⚠️ CLAMPED TO THE GAP, THEN FLOORED BACK ONTO THE STEP. A meeting can
     * start at any minute of the day, so the room before one is not necessarily
     * a multiple of five — and `/tasks/blocks` REFUSES an off-step length, so a
     * block of 107 minutes would be a proposal that fails the moment the reader
     * accepts it.
     */
    public function testALengthIsClampedToTheGapAndFlooredBackOntoTheStep(): void
    {
        // A meeting at 10:47 leaves 107 minutes from 09:00.
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 600, 'reason' => 'x'],
        ], [[647, 700]]);

        $this->assertSame(105, $blocks[0]['duration_minutes']);
        $this->assertSame('10:45', $blocks[0]['end_time']);
        $this->assertSame(0, $blocks[0]['duration_minutes'] % TaskDayPlanPrompts::STEP_MINUTES);
    }

    public function testALengthBelowTheMinimumIsRaisedToIt(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 5, 'reason' => 'x'],
        ]);

        $this->assertSame(TaskDayPlanPrompts::MIN_BLOCK_MINUTES, $blocks[0]['duration_minutes']);
    }

    /**
     * ⚠️ A GAP TOO SMALL IS LEFT ALONE rather than filled with a block below
     * the floor. A machine offering to spend ten minutes on a piece of work is
     * proposing the appearance of progress.
     */
    public function testAGapTooSmallForTheMinimumDropsTheRowRatherThanShrinkingIt(): void
    {
        $this->assertSame([], $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30, 'reason' => 'x'],
        ], [[550, 700]]));
    }

    /**
     * ⚠️ A MISSING OR UNREADABLE LENGTH DROPS THE ROW rather than falling back
     * to the estimate. The sanitiser's posture is to drop rather than to fix
     * beyond the listed clamps: inventing a length is deciding how long
     * somebody's afternoon is on the strength of a field the model left out.
     */
    public function testALengthThatIsMissingNegativeOrNonsenseDropsTheRow(): void
    {
        foreach ([['task_id' => 1, 'start_time' => '09:00'],
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => -30],
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 0],
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 'an hour'],
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => ['minutes' => 60]]] as $row) {
            $this->assertSame([], $this->sanitise([$row]), json_encode($row) . ' survived.');
        }
    }

    // ---------------------------------------------------------- the reasons

    public function testAReasonIsFlattenedTrimmedAndCapped(): void
    {
        $blocks = $this->sanitise([
            [
                'task_id' => 1,
                'start_time' => '09:00',
                'duration_minutes' => 30,
                'reason' => "  It is overdue\nand the gap fits  " . str_repeat('x', 300),
            ],
        ]);

        $this->assertStringStartsWith('It is overdue and the gap fits', $blocks[0]['reason']);
        $this->assertSame(TaskDayPlanPrompts::MAX_REASON_LENGTH, mb_strlen($blocks[0]['reason']));
    }

    public function testAMissingOrNonStringReasonBecomesAnEmptyOneRatherThanDroppingTheBlock(): void
    {
        $blocks = $this->sanitise([
            ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30],
            ['task_id' => 2, 'start_time' => '11:00', 'duration_minutes' => 30, 'reason' => ['because']],
        ]);

        $this->assertCount(2, $blocks);
        $this->assertSame(['', ''], array_column($blocks, 'reason'));
    }

    // ------------------------------------------------------- the shape drift

    public function testAnAnswerWithNoBlocksKeyAtAllIsEmptyRatherThanAnError(): void
    {
        $this->assertSame([], TaskDayPlanner::sanitise(null, $this->pool(), $this->day()));
        $this->assertSame([], TaskDayPlanner::sanitise([], $this->pool(), $this->day()));
        $this->assertSame([], TaskDayPlanner::sanitise(['blocks' => 'none'], $this->pool(), $this->day()));
        $this->assertSame([], TaskDayPlanner::sanitise(['plan' => []], $this->pool(), $this->day()));
    }

    public function testARowThatIsNotAnObjectIsSkippedWithoutTakingTheRestWithIt(): void
    {
        $blocks = TaskDayPlanner::sanitise(
            ['blocks' => ['09:00 Task 1', 42, null, ['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30]]],
            $this->pool(),
            $this->day()
        );

        $this->assertCount(1, $blocks);
        $this->assertSame(1, $blocks[0]['task_id']);
    }

    /**
     * A day whose facts are missing falls back to the product's own frame rather
     * than throwing — this runs on whatever the caller assembled.
     */
    public function testADayWithNoFactsAtAllIsAnsweredAgainstTheModulesOwnFrame(): void
    {
        $blocks = TaskDayPlanner::sanitise(
            ['blocks' => [['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30]]],
            $this->pool(),
            []
        );

        $this->assertCount(1, $blocks);
    }

    /**
     * ⚠️ THE POOL BOUNDS THE ANSWER EVEN WHEN THE POOL IS EMPTY. Nothing was
     * sent, so nothing may come back.
     */
    public function testAnEmptyPoolAcceptsNothing(): void
    {
        $this->assertSame([], TaskDayPlanner::sanitise(
            ['blocks' => [['task_id' => 1, 'start_time' => '09:00', 'duration_minutes' => 30]]],
            [],
            $this->day()
        ));
    }
}
