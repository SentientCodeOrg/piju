<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Contracts\HostAi;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\TaskStepPrompts;
use App\Services\Ai\TaskStepSuggester;
use PHPUnit\Framework\TestCase;

/**
 * One "break into steps", with a stubbed host assist and no network.
 *
 * ⚠️ THE USAGE LOG AND THE CAP MOVED TO THE HOST — one instance-wide cap covers
 * eight modules, so it cannot be a module's. They are asserted against the
 * binding in {@see \SentientOS\Tests\Tasks\TasksAiMeterTest}.
 *
 * Mirrors {@see \SentientOS\Tests\Unit\Forms\FormAiServiceTest}.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskStepSuggesterTest.php
 */
final class TaskStepSuggesterTest extends TestCase
{
    /** What the stub was last asked, so the prompt can be inspected. */
    private array $asked = [];

    /**
     * A host assist that answers from a script and remembers what it was asked.
     *
     * ⚠️ THE METER IS NOT HERE ANY MORE. Recording spend, refusing at the cap
     * and billing a truncated answer are the HOST's, and they are tested
     * against the binding in {@see \SentientOS\Tests\Tasks\TasksAiMeterTest}.
     * What this fake exists to check is the product's half: that it asks with
     * the right surface and the right reader, and that it turns the host's
     * error slug back into an AiAssistException.
     *
     * @param string $reply The text to answer with.
     * @param string|null $error A host error slug instead of an answer.
     * @param bool $available What available() says.
     * @return HostAi
     */
    private function fakeAi(string $reply, ?string $error = null, bool $available = true): HostAi
    {
        $seen = &$this->asked;

        return new class ($reply, $error, $available, $seen) implements HostAi {
            public function __construct(
                private readonly string $reply,
                private readonly ?string $error,
                private readonly bool $isAvailable,
                private array &$seen,
            ) {
            }

            public function configured(): bool
            {
                return true;
            }

            public function available(): bool
            {
                return $this->isAvailable;
            }

            public function complete(
                string $system,
                string $userText,
                int $maxTokens,
                string $surface,
                int $userId,
            ): array {
                $this->seen = [
                    'system' => $system,
                    'user' => $userText,
                    'maxTokens' => $maxTokens,
                    'surface' => $surface,
                    'userId' => $userId,
                ];

                return $this->error !== null
                    ? ['text' => '', 'error' => $this->error]
                    : ['text' => $this->reply, 'error' => null];
            }

            /**
             * ⚠️ THIS SURFACE NEVER SENDS FILES, and the stub still has to
             * answer for it: {@see \App\Contracts\HostAi} declares both
             * shapes of call, and an anonymous class that implemented one is
             * a fatal error rather than a failing assertion.
             */
            public function completeWithFiles(
                string $system,
                string $userText,
                array $files,
                int $maxTokens,
                string $surface,
                int $userId,
            ): array {
                return $this->complete($system, $userText, $maxTokens, $surface, $userId);
            }

            public function spendThisMonthUsd(): float
            {
                return 0.0;
            }
        };
    }

    private function suggester(string $reply, ?string $error = null, bool $available = true): TaskStepSuggester
    {
        return new TaskStepSuggester(
            $this->fakeAi($reply, $error, $available),
            'Always name a person where one is involved.',
            'it',
        );
    }

    private function answer(array $steps): string
    {
        return json_encode(['steps' => $steps]);
    }

    public function testItReturnsTheStepsAndLogsTheCallAgainstTasks(): void
    {
        $steps = $this->suggester($this->answer([
            'Apri il rendiconto dell anno scorso',
            'Chiedi a Marta i numeri del Q3',
        ]))->suggest('Scrivi il bilancio sociale', null, [], 7);

        $this->assertSame(['Apri il rendiconto dell anno scorso', 'Chiedi a Marta i numeri del Q3'], $steps);

        // The product's half of the meter: it names the surface and the reader,
        // because the host cannot know which feature asked. What that costs and
        // whether it is recorded is asserted against the binding.
        $this->assertSame('break_into_steps', $this->asked['surface']);
        $this->assertSame(7, $this->asked['userId']);
    }

    /**
     * ⚠️ ONE STEP IS THE TASK RESTATED, and none behind a spinner leaves the
     * reader guessing whether the button worked — which on this feature is
     * worse than an error, because they pressed it already stuck.
     */
    public function testTooFewStepsIsARefusalRatherThanAnAnswer(): void
    {
        $this->expectException(AiAssistException::class);

        $this->suggester($this->answer(['Do the thing']))
            ->suggest('Write the report', null, [], 7);
    }

    /**
     * ⚠️ THE CAP IS CHECKED BEFORE THE CALL, not after it. A cap that only
     * refused afterwards would bill the very request it exists to prevent —
     * which is why this class still asks `available()` before it builds a
     * prompt, even though the host asks again inside the call.
     */
    public function testAtTheCapNothingIsSent(): void
    {
        try {
            $this->suggester($this->answer(['a', 'b']), null, false)
                ->suggest('Write the report', null, [], 7);
            $this->fail('Expected the cap to refuse.');
        } catch (AiAssistException $e) {
            $this->assertSame('cap_reached', $e->errorCode);
        }

        $this->assertSame([], $this->asked, 'The host was called despite available() saying no.');
    }

    /**
     * ⚠️ THE HOST'S SLUG BECOMES THIS PRODUCT'S EXCEPTION, unchanged. Whether a
     * failure cost money, and whether that spend was recorded, is the host's —
     * `AiAssistException::wasBilled()` reads token counts the product never
     * sees — and is asserted in
     * {@see \SentientOS\Tests\Tasks\TasksAiMeterTest}.
     */
    public function testAHostFailureComesBackAsTheSameCode(): void
    {
        foreach (['timeout', 'truncated', 'cap_reached'] as $code) {
            try {
                $this->suggester('', $code)->suggest('Write the report', null, [], 7);
                $this->fail('Expected the failure to propagate.');
            } catch (AiAssistException $e) {
                $this->assertSame($code, $e->errorCode);
            }
        }
    }

    /**
     * ⚠️ THE STEPS IT ALREADY HAS ARE SENT, so a second press asks "what else"
     * rather than proposing the same three again. A reader pressing this twice
     * is not asking to start over.
     */
    public function testTheStepsItAlreadyHasAreSentSoASecondPressAsksWhatIsMissing(): void
    {
        $this->suggester($this->answer(['c', 'd']))
            ->suggest('Write the report', 'Due for the board.', ['Pull last years figures'], 7);

        $this->assertStringContainsString('Pull last years figures', $this->asked['user']);
        $this->assertStringContainsString('Due for the board.', $this->asked['user']);
    }

    /**
     * ⚠️ THE READER'S LOCALE, NOT THE TASK'S LANGUAGE. A task written in English
     * on an Italian instance is still read by somebody whose screen is Italian,
     * and steps in the task's language would make the sub-task list bilingual.
     */
    public function testTheSystemPromptNamesTheReadersLocaleAndTheInstancesInstructions(): void
    {
        $this->suggester($this->answer(['a', 'b']))->suggest('Write the report', null, [], 7);

        $this->assertStringContainsString('it', $this->asked['system']);
        $this->assertStringContainsString('Always name a person where one is involved.', $this->asked['system']);
        $this->assertSame(TaskStepPrompts::MAX_TOKENS, $this->asked['maxTokens']);
    }

    /**
     * A description long enough to be a pasted email thread is capped: this is
     * a billed call and the thinking is usually in its first paragraphs.
     */
    public function testAVeryLongDescriptionIsCappedBeforeItIsSent(): void
    {
        $this->suggester($this->answer(['a', 'b']))
            ->suggest('Write the report', str_repeat('x', 5000), [], 7);

        $this->assertLessThan(3000, mb_strlen($this->asked['user']));
    }
}
