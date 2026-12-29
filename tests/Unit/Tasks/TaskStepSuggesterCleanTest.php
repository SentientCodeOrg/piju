<?php

namespace Tests\Unit\Tasks;

use App\Services\Ai\TaskStepPrompts;
use App\Services\Ai\TaskStepSuggester;
use PHPUnit\Framework\TestCase;

/**
 * What survives between the model's answer and the reader's approval panel.
 *
 * ⚠️ EVERY CASE HERE IS A MODEL THAT DID NOT FOLLOW THE SHAPE. It is asked for
 * `{"steps": ["…"]}` and will sometimes send an object per step, a nested
 * array, a numbered list it wrote out anyway, a paragraph where a line was
 * asked for, or fifteen steps when told seven. None of those is worth throwing
 * away a call the instance has already paid for, and none of them may reach a
 * sub-task title unchanged.
 *
 * Pure — no container, no network — so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskStepSuggesterCleanTest.php
 */
final class TaskStepSuggesterCleanTest extends TestCase
{
    public function testTheOrdinaryAnswerComesBackAsItWasWritten(): void
    {
        $this->assertSame(
            ['Open last years report', 'Ask Marta for the Q3 figures'],
            TaskStepSuggester::clean(['steps' => ['Open last years report', 'Ask Marta for the Q3 figures']])
        );
    }

    /**
     * ⚠️ A LONG LIST IS A SECOND WALL WEARING A DIFFERENT HAT. The reader now
     * has to choose among fifteen, which is the cost this feature exists to
     * remove — so the ceiling is enforced here and not only asked for.
     */
    public function testItRefusesToHandBackMoreStepsThanItAskedFor(): void
    {
        $many = array_map(static fn (int $n): string => 'Step ' . $n, range(1, 15));

        $this->assertCount(TaskStepPrompts::MAX_STEPS, TaskStepSuggester::clean(['steps' => $many]));
    }

    /**
     * ⚠️ A SUB-TASK TITLE IS ONE LINE. A step that came back as a paragraph
     * would otherwise become a title with a newline in it, which every list in
     * this product renders as a run-on.
     */
    public function testAParagraphIsFlattenedIntoOneLine(): void
    {
        $this->assertSame(
            ['Draft the opening and then read it back'],
            TaskStepSuggester::clean(['steps' => ["Draft the opening\n  and then\tread it back"]])
        );
    }

    /**
     * Numbering the model added despite being asked for a JSON array.
     */
    public function testItStripsNumberingAndBullets(): void
    {
        $this->assertSame(
            ['Open the file', 'Send the email', 'Book the room', 'Call Marta'],
            TaskStepSuggester::clean(['steps' => ['1. Open the file', '2) Send the email', '- Book the room', '• Call Marta']])
        );
    }

    /**
     * ⚠️ AN OBJECT PER STEP IS THE COMMONEST SHAPE DRIFT, and taking its first
     * string is cheaper than refusing an answer already paid for.
     */
    public function testAnObjectPerStepGivesUpItsString(): void
    {
        $this->assertSame(
            ['Open the file', 'Send the email'],
            TaskStepSuggester::clean(['steps' => [
                ['step' => 'Open the file'],
                ['title' => 'Send the email', 'why' => 'because'],
            ]])
        );
    }

    /**
     * ⚠️ DEDUPED CASE-INSENSITIVELY. Asked for "what is missing" beside a list
     * it was given, a model will sometimes hand one of them back.
     */
    public function testTheSameStepTwiceIsOnceOnly(): void
    {
        $this->assertSame(
            ['Open the file', 'Send the email'],
            TaskStepSuggester::clean(['steps' => ['Open the file', 'OPEN THE FILE', 'Send the email']])
        );
    }

    /**
     * ⚠️ CAPPED IN LENGTH, because a sub-task title is a line on a card.
     */
    public function testALongStepIsCutRatherThanCarried(): void
    {
        $steps = TaskStepSuggester::clean(['steps' => [str_repeat('a', 400), 'Short one']]);

        $this->assertSame(TaskStepPrompts::MAX_STEP_LENGTH, mb_strlen($steps[0]));
    }

    /**
     * Blanks and non-strings are dropped rather than becoming empty sub-tasks.
     */
    public function testNothingUsableIsDropped(): void
    {
        $this->assertSame(
            ['Real one'],
            TaskStepSuggester::clean(['steps' => ['', '   ', null, 42, true, 'Real one']])
        );
    }

    /**
     * ⚠️ AN ANSWER WITH NO `steps` KEY IS NOT AN ANSWER. The caller turns an
     * empty list into 'invalid' rather than showing the reader an empty panel.
     */
    public function testAnAnswerWithoutTheKeyIsEmpty(): void
    {
        $this->assertSame([], TaskStepSuggester::clean(null));
        $this->assertSame([], TaskStepSuggester::clean([]));
        $this->assertSame([], TaskStepSuggester::clean(['steps' => 'not a list']));
        $this->assertSame([], TaskStepSuggester::clean(['items' => ['Open the file']]));
    }
}
