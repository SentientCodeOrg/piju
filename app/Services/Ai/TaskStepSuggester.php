<?php

namespace App\Services\Ai;

use App\Contracts\HostAi;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiOutputParser;

/**
 * One "break into steps": cap check → prompt → Claude → sanitise → usage log.
 * Mirrors {@see \App\Services\Forms\Ai\FormAiService}.
 *
 * ⚠️ NOTHING HERE WRITES A SUB-TASK. It returns a list of strings and stops.
 * The reader approves them — editing, dropping, keeping — and only then does
 * anything reach the database, through TaskService like every other create. A
 * button that silently added seven sub-tasks to somebody's task would be the
 * product doing work on their board without being asked, and would have to be
 * undone by hand seven times.
 *
 * ⚠️ AND IT IS ONE LEVEL. The steps come back flat and are created as direct
 * children of the task they were asked about. `TaskTree::MAX_DEPTH` is five,
 * and spending that cap on a machine's idea of structure is not what it is for.
 *
 * Client and config are injected so a stub client tests this without a network.
 *
 * @package App\Services\Ai
 */
final class TaskStepSuggester
{
    private const MODULE = 'tasks';
    private const SURFACE = 'break_into_steps';

    /**
     * ⚠️ NO CLIENT, NO METER, NO MONTH BOUNDARY — see {@see TaskDayPlanner},
     * which lost the same three for the same reason: the instance's AI cap is
     * shared with seven other modules, so it cannot be kept here.
     *
     * @param HostAi $ai The host's assist, metered on its side.
     * @param string $instructions The instance's module instructions, appended
     *        to the system prompt.
     * @param string $locale The reader's UI locale.
     */
    public function __construct(
        private readonly HostAi $ai,
        private readonly string $instructions = '',
        private readonly string $locale = 'en',
    ) {
    }

    /**
     * The steps to offer for one task.
     *
     * @param string $title
     * @param string|null $description
     * @param array<int, string> $existingSteps Titles of its open sub-tasks, so
     *        a second press asks "what else" rather than proposing the same
     *        three again.
     * @param int $adminId Who is asking, for usage logging.
     * @return array<int, string> Between MIN_STEPS and MAX_STEPS of them.
     * @throws AiAssistException 'cap_reached' at the monthly cap; 'invalid'
     *         when the answer holds nothing usable.
     */
    public function suggest(string $title, ?string $description, array $existingSteps, int $adminId): array
    {
        $this->assertWithinCap();

        $raw = $this->run(
            TaskStepPrompts::system($this->instructions, $this->locale),
            TaskStepPrompts::user($title, $description, $existingSteps),
            $adminId
        );

        $steps = self::clean(AiOutputParser::jsonObject($raw));

        // ⚠️ TOO FEW IS A FAILURE, NOT AN ANSWER. One step is the task restated,
        // and none behind a spinner leaves the reader guessing whether the
        // button worked — which on this feature is worse than an error, because
        // the reader pressed it from a position of already being stuck.
        if (count($steps) < TaskStepPrompts::MIN_STEPS) {
            throw new AiAssistException('invalid');
        }

        return $steps;
    }

    /**
     * The usable steps in one parsed answer.
     *
     * ⚠️ PURE AND PUBLIC so the trimming rules are tested without a network.
     * Everything here is about a model that did not follow the shape: a missing
     * key, a nested array, an object per step, blank strings, a list of
     * fifteen, a paragraph where a line was asked for.
     *
     * @param array<string, mixed>|null $parsed
     * @return array<int, string>
     */
    public static function clean(?array $parsed): array
    {
        $raw = $parsed['steps'] ?? null;

        if (!is_array($raw)) {
            return [];
        }

        $steps = [];

        foreach ($raw as $step) {
            // An object per step — {"step": "..."} — is the commonest shape
            // drift, and taking its first string is cheaper than refusing the
            // whole answer the reader has already paid for.
            if (is_array($step)) {
                $step = self::firstString($step);
            }

            if (!is_string($step)) {
                continue;
            }

            // ⚠️ NEWLINES COLLAPSED, NOT KEPT. A sub-task title is one line;
            // a step that came back as a paragraph would otherwise become a
            // title with a newline in it, which every list in this product
            // renders as a run-on.
            $step = trim(preg_replace('/\s+/u', ' ', $step) ?? '');

            // Numbering the model added despite being asked for a JSON array.
            $step = preg_replace('/^\s*(?:\d+[.)]|[-*•])\s*/u', '', $step) ?? $step;
            $step = trim($step);

            if ($step === '') {
                continue;
            }

            $steps[] = mb_substr($step, 0, TaskStepPrompts::MAX_STEP_LENGTH);
        }

        // ⚠️ DEDUPED CASE-INSENSITIVELY. A model asked for "what is missing"
        // beside a list it was given will sometimes return one of them back.
        $seen = [];
        $unique = [];

        foreach ($steps as $step) {
            $key = mb_strtolower($step);

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $unique[] = $step;
        }

        return array_slice($unique, 0, TaskStepPrompts::MAX_STEPS);
    }

    /**
     * The first string in an array, at any depth. See {@see clean()}.
     *
     * @param array<mixed> $value
     * @return string|null
     */
    private static function firstString(array $value): ?string
    {
        foreach ($value as $item) {
            if (is_string($item)) {
                return $item;
            }

            if (is_array($item)) {
                $found = self::firstString($item);

                if ($found !== null) {
                    return $found;
                }
            }
        }

        return null;
    }

    /**
     * @param string $system
     * @param string $user
     * @param int $adminId
     * @return string The model's raw text.
     * @throws AiAssistException
     */
    private function run(string $system, string $user, int $adminId): string
    {
        $result = $this->ai->complete($system, $user, TaskStepPrompts::MAX_TOKENS, self::SURFACE, $adminId);

        if ($result['error'] !== null) {
            // The host's slug, thrown as this product's exception again — see
            // TaskDayPlanner::run(). Recording what a billed failure cost
            // happened on the host's side, where the meter is.
            throw new AiAssistException($result['error']);
        }

        return $result['text'];
    }

    /**
     * @return void
     * @throws AiAssistException
     */
    private function assertWithinCap(): void
    {
        // Asked before the prompt is built; the host asks again inside the
        // call, which is the one that actually protects the budget.
        if (!$this->ai->available()) {
            throw new AiAssistException('cap_reached');
        }
    }
}
