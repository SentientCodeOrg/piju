<?php

namespace App\Services\Ai;

/**
 * What the model is asked when a reader presses "Break into steps".
 *
 * ⚠️ THE WHOLE PROMPT IS ABOUT MAKING THE FIRST STEP STARTABLE, which is not
 * the same as decomposing the task correctly. "Write the annual report" has a
 * perfectly good decomposition — introduction, finances, programmes, appendix —
 * in which every part is still a wall. What unblocks somebody is a first action
 * small enough to begin without deciding anything: *open last year's report*,
 * *ask Marta for the figures*. The instructions say so at length because a
 * model asked to "break this down" produces the first kind by default.
 *
 * ⚠️ AND IT IS ASKED FOR FEW STEPS. A list of fifteen is a second wall wearing
 * a different hat — the reader now has to choose among fifteen, which is the
 * cost this whole feature exists to remove.
 *
 * Pure: strings in, strings out. No container, no network.
 *
 * @package App\Services\Ai
 */
final class TaskStepPrompts
{
    /** The fewest steps worth returning. Below this the task did not need one. */
    public const MIN_STEPS = 2;

    /**
     * The most. ⚠️ SEVEN, AND THE CEILING IS THE POINT — see the class comment.
     * It is also what the sanitiser trims to, so a model that ignores the
     * instruction cannot hand the reader a wall of its own making.
     */
    public const MAX_STEPS = 7;

    /** Completion ceiling. Seven short imperative lines need very little. */
    public const MAX_TOKENS = 700;

    /** The longest a single step may be, in characters, before it is cut. */
    public const MAX_STEP_LENGTH = 120;

    /**
     * The system prompt.
     *
     * @param string $instructions The instance's own AI instructions, if any.
     * @param string $locale The reader's UI locale, so steps come back in their
     *        language rather than in the language the task happens to be in.
     * @return string
     */
    public static function system(string $instructions, string $locale): string
    {
        $prompt = <<<'PROMPT'
You break one work task into its first few concrete actions, for a staff member
at a nonprofit workspace who is looking at the task and has not started it.

What makes a good step here:
- It is a physical or digital ACTION, startable in one sitting: open a file,
  send a message, draft a paragraph, book a room, look something up.
- The FIRST step is the smallest one. It should be possible to begin it without
  deciding anything or gathering anything first.
- It says what to do, not what to achieve. "Ask Marta for the Q3 figures" is a
  step; "Gather the necessary data" is a restatement of the task.
- It is short. A handful of words, an imperative verb first, no full stop.

What to avoid:
- Do not produce a table of contents. Sections of the finished thing
  ("Introduction", "Budget section") are not actions.
- Do not include "review", "finalise" or "submit" unless the task is explicitly
  about reviewing or submitting something.
- Do not invent facts: no names, dates, amounts or systems that are not in what
  you were given. If you do not know who holds something, write "find out who
  has X" rather than naming somebody.
- Do not restate the task as step one.

Return between 2 and 7 steps — as few as genuinely help. A long list is as
paralysing as no list.

Answer with a JSON object and nothing else, in this exact shape:
{"steps": ["first action", "second action"]}
PROMPT;

        // ⚠️ THE LOCALE IS NAMED, NOT INFERRED FROM THE TASK. A task written in
        // English on an Italian instance is still being read by somebody whose
        // screen is in Italian, and steps that came back in the task's language
        // would make the sub-task list bilingual.
        $prompt .= "\n\nWrite the steps in this language (ISO code): {$locale}.";

        $instructions = trim($instructions);

        if ($instructions !== '') {
            $prompt .= "\n\nThe workspace adds these instructions:\n{$instructions}";
        }

        return $prompt;
    }

    /**
     * The user turn: the task, and whatever it already says about itself.
     *
     * ⚠️ THE DESCRIPTION IS INCLUDED AND CAPPED. A task with a description has
     * usually had the thinking done in it, and steps written from the title
     * alone would ignore it — but a description can be a pasted email thread,
     * and this is a billed call.
     *
     * ⚠️ THE STEPS IT ALREADY HAS ARE SENT TOO, so the model adds to a list
     * rather than proposing the same three again. A reader who presses this
     * twice is asking "what else", not "start over".
     *
     * @param string $title
     * @param string|null $description
     * @param array<int, string> $existingSteps Titles of its open sub-tasks.
     * @return string
     */
    public static function user(string $title, ?string $description, array $existingSteps = []): string
    {
        $text = "Task: " . trim($title);

        $description = trim((string) $description);

        if ($description !== '') {
            $text .= "\n\nWhat the task says:\n" . mb_substr($description, 0, 2000);
        }

        $existing = array_values(array_filter(array_map(
            static fn ($step): string => trim((string) $step),
            $existingSteps
        )));

        if ($existing !== []) {
            $text .= "\n\nIt already has these steps. Do not repeat them; suggest what is missing:\n- "
                . implode("\n- ", array_slice($existing, 0, 20));
        }

        return $text;
    }
}
