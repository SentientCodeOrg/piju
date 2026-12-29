<?php

namespace App\Services\Ai;

use App\Services\TaskTimeBlockService;

/**
 * What the model is asked when a reader presses "Plan my day".
 *
 * ⚠️ THE WHOLE PROMPT IS ABOUT FILLING THE HOLES IN ONE DAY, which is not the
 * same as ordering a backlog. A reader who wanted to know what matters most
 * has the four piles on the left of the planner already sorted for them; what
 * they cannot do at a glance is fit a 90-minute task into the 70 minutes
 * between two meetings, or notice that the only stretch long enough is after
 * lunch. So the model is handed the GAPS rather than the occupied spans alone
 * ({@see \App\Services\PlannerWeek::freeGaps()}) and asked to choose
 * from them — a menu, not an arithmetic exercise it would fail quietly.
 *
 * ⚠️ AND ONE BLOCK PER TASK, THE WHOLE REMAINING ESTIMATE, CLAMPED TO ITS GAP.
 * Splitting a task across two gaps is the obvious next feature and it is
 * deliberately not in v1 (design doc, "Out of scope"): a reader looking at
 * "Grant report, 09:15–09:45 and again 14:00–15:00" has been handed a
 * scheduling puzzle to check rather than a plan to accept, and the sanitiser
 * would have to reason about which halves survive when one of them is dropped.
 *
 * ⚠️ THE MODEL IS TOLD THE RULES AND TRUSTED WITH NONE OF THEM.
 * {@see TaskDayPlanner::sanitise()} re-derives every bound stated here. What
 * the instructions buy is a better first answer, not a safe one.
 *
 * Pure: strings and arrays in, strings out. No container, no network, no clock.
 *
 * @package App\Services\Ai
 */
final class TaskDayPlanPrompts
{
    /**
     * The fewest blocks worth returning.
     *
     * ⚠️ ONE, UNLIKE THE STEPS PLAY'S TWO. There a single step is the task
     * restated; here a single block is a complete answer — a reader with one
     * free hour and one overdue task should be told to spend the hour on it.
     * What this rules out is the empty array, which behind a spinner is
     * indistinguishable from a button that did not work.
     */
    public const MIN_BLOCKS = 1;

    /**
     * The most tasks described to the model, and the first of the two bounds.
     *
     * ⚠️ FORTY ROWS, AND THE CUT IS TAKEN OFF THE END OF A LIST THAT IS
     * ALREADY IN URGENCY ORDER — overdue, then due today, then the week. A
     * reader with 300 open tasks would otherwise pay for 300 titles to have
     * three of them placed, and the ones dropped would be arbitrary rather
     * than the least urgent. See {@see TaskDayPlanner::capPool()}.
     */
    public const MAX_POOL = 40;

    /**
     * How the "due today" pile is named to the model.
     *
     * ⚠️ A CONSTANT BECAUSE TWO PLACES MATCH ON IT — the controller writes it
     * onto every row of that pile, and {@see TaskDayPlanner::capPool()} reserves
     * slots for rows wearing it. Two spellings of one word would make the
     * reservation silently stop reserving.
     */
    public const GROUP_TODAY = 'due today';

    /**
     * The fewest slots the cap keeps back for work due TODAY.
     *
     * ⚠️ IT IS THE ONE PLACE A PLAIN SLICE OF AN URGENT LIST GETS THE WRONG
     * ANSWER. Forty-plus overdue rows fill the cap outright, and the model is
     * then asked to plan a day it has not been told anything about — including
     * the meeting-shaped work that is due at five o'clock this afternoon. A
     * reader that far behind is exactly the one who cannot afford to have today
     * fall off the list.
     *
     * ⚠️ AND THE TRADE IS PAID BY THE LEAST URGENT ROWS STILL IN, never by the
     * head of the overdue pile: the reservation swaps out the TAIL. Eight is a
     * first guess with a reason rather than a measurement — it is a working
     * day's worth of blocks at the product's own default length, so a day can be
     * filled from today's pile alone if that is the honest answer.
     */
    public const POOL_TODAY_FLOOR = 8;

    /**
     * The most of one task's title that reaches the prompt — the second bound.
     *
     * ⚠️ THE REQUEST CARRIES NO TEXT AT ALL (the endpoint takes `?day=` and
     * nothing else), so unlike the steps play there is no payload to guard.
     * What still needs bounding is the DATABASE's text: a title is free-form
     * and a reader who pastes a paragraph into one has made forty of them
     * expensive. Two bounds, the product's standing pattern: rows above,
     * characters here.
     */
    public const MAX_TITLE_LENGTH = 120;

    /**
     * A ceiling on the whole user turn, after both bounds above have been
     * applied. A backstop, not the working limit.
     *
     * ⚠️ IT CUTS WHOLE ROWS, NEVER CHARACTERS, and that is the whole of why it
     * was raised from 8000. **Measured**: forty titles at the 120-character cap,
     * each with a due date, a priority, an estimate and a planned remainder,
     * come to 9,661 characters — so the old ceiling fired on an ORDINARY full
     * pool, mid-sentence, around row 32, while
     * {@see TaskDayPlanner::sanitise()} went on accepting all forty ids. The
     * prompt's menu and the allowed list had quietly stopped being the same
     * list, and rows 33–40 vanished with no signal at all. {@see turn()} now
     * drops whole rows and reports which ones survived, so the two consumers
     * are handed one list; twelve thousand is what makes that a backstop again
     * rather than the working limit it had become.
     */
    public const MAX_USER_CHARS = 12000;

    /**
     * Completion ceiling. Forty short JSON rows would fit; the answer is
     * expected to be a handful.
     */
    public const MAX_TOKENS = 1000;

    /**
     * The longest a block's reason may be, in characters, before it is cut.
     * One line under a proposed row, not a paragraph.
     */
    public const MAX_REASON_LENGTH = 140;

    /**
     * The shortest block worth proposing.
     *
     * ⚠️ FIFTEEN, NOT THE FIVE {@see TaskTimeBlockService::STEP_MINUTES}
     * ALLOWS. A reader may plan a ten-minute call by hand — that is a real
     * thing to put on a day — but a machine offering to spend twelve minutes
     * on "Write the annual report" is proposing the appearance of progress.
     * A gap too small for this is left alone.
     */
    public const MIN_BLOCK_MINUTES = 15;

    /**
     * The step every start and length snaps to.
     *
     * ⚠️ READ OFF {@see TaskTimeBlockService::STEP_MINUTES} RATHER THAN
     * RESTATED, and that is load-bearing rather than tidy: what this surface
     * proposes is accepted by POSTing it to `/tasks/blocks`, which REFUSES an
     * off-step start or length outright ("validation refuses, it never
     * rewrites"). A second opinion about the step here would produce
     * proposals the product's own write path rejects — a panel of rows that
     * all fail on accept.
     */
    public const STEP_MINUTES = TaskTimeBlockService::STEP_MINUTES;

    /**
     * The system prompt.
     *
     * @param string $instructions The instance's own AI instructions, if any.
     * @param string $locale The reader's UI locale, so the reason lines come
     *        back in their language rather than in the language the tasks
     *        happen to be written in.
     * @return string
     */
    public static function system(string $instructions, string $locale): string
    {
        $min = self::MIN_BLOCK_MINUTES;
        $step = self::STEP_MINUTES;

        $prompt = <<<PROMPT
You plan one working day for a staff member at a nonprofit workspace. They
are looking at their own calendar, they have told you which stretches of it are
free, and they want the rest of today filled with work they already have.

You are given the free gaps in the day and a list of tasks. Put tasks into gaps.

The rules, all of which are checked afterwards:
- ONE block per task. Never split a task across two gaps, and never propose the
  same task twice.
- A block is the task's WHOLE remaining estimate, shortened only where the gap
  it goes in is smaller. A task with no estimate gets a sensible working length.
- Never shorter than {$min} minutes. If a gap cannot hold that, leave it empty.
- Every start time and every length is a multiple of {$step} minutes.
- A block must fit ENTIRELY inside one free gap. Blocks must not overlap each
  other, and must not touch the times already taken.
- Nothing before the current time, and nothing after the working day ends.

What to put where:
- Overdue work first, then work due today, then the rest of the week. Within
  that, higher priority first.
- Prefer giving a long task the long gap. A task whose estimate needs 90
  minutes placed in a 30-minute hole is the plan being wrong quietly.
- A task that already has minutes planned needs only the remainder; if that is
  nothing, leave it out.
- Do not fill every gap for the sake of it. A day with three good blocks and an
  empty afternoon is a better answer than one with seven.

Each block carries a `reason`: ONE short line saying why that task goes in that
slot — because it is overdue, because it is the only gap long enough, because
it is due at the end of the day. Not a description of the task.

Answer with a JSON object and nothing else, in this exact shape:
{"blocks": [{"task_id": 12, "start_time": "09:30", "duration_minutes": 60, "reason": "..."}]}
PROMPT;

        // ⚠️ THE LOCALE IS NAMED, NOT INFERRED FROM THE TASKS. A backlog
        // written in English on an Italian instance is still being read by
        // somebody whose screen is in Italian, and reason lines in the tasks'
        // language would make the proposal panel bilingual.
        $prompt .= "\n\nWrite every `reason` in this language (ISO code): {$locale}.";

        $instructions = trim($instructions);

        if ($instructions !== '') {
            $prompt .= "\n\nThe workspace adds these instructions:\n{$instructions}";
        }

        // ⚠️ SAID AGAIN, LAST. The shape section already says "and nothing
        // else", and on 4l1's first live day the model still opened with a
        // sentence of Italian narration before the object — which the strict
        // parser of the time discarded whole. The parser now digs the object
        // out of prose, but the instruction sits at the end of the prompt too,
        // where it weighs most: not a formatting nicety, it keeps the billed
        // answer's tokens inside the object instead of spent on narration.
        $prompt .= "\n\nYour entire answer must be the JSON object alone — "
            . 'the first character `{`, the last `}`. No introduction, no '
            . 'commentary, no prose in any language.';

        return $prompt;
    }

    /**
     * The user turn: the day's shape, then the work waiting for it.
     *
     * ⚠️ SERIALISED PLAIN, the product's posture for this — send the data, cap
     * its length, do not scrub it. There is nothing here the reader cannot
     * already see on the page they pressed the button from.
     *
     * ⚠️ THE GAPS ARE SPELLED OUT AS WELL AS THE OCCUPIED SPANS. Both, because
     * they answer different questions: the gaps are where work may go, and the
     * spans are what the model must not schedule over even if it miscounts.
     *
     * @param array<int, array<string, mixed>> $pool Already capped and in
     *        urgency order — {@see TaskDayPlanner::capPool()}. Each row:
     *        `id`, `title`, `group`, `due`, `priority`, `estimate`, `planned`.
     * @param array<string, mixed> $day `day` (`Y-m-d`), `weekday`, `now`,
     *        `frame_start`, `frame_end`, `spans`, `gaps` — the last five in
     *        minutes from midnight.
     * @return string
     */
    public static function user(array $pool, array $day): string
    {
        return self::turn($pool, $day)['text'];
    }

    /**
     * The user turn AND the pool it actually describes.
     *
     * ⚠️ ONE LIST, TWO CONSUMERS — the fix for the desync the character ceiling
     * used to cause. The prompt's menu of tasks and the ids
     * {@see TaskDayPlanner::sanitise()} will accept must be the SAME list: a
     * turn trimmed privately here left the sanitiser willing to place a task
     * the model was never shown, which is the one guarantee this surface makes
     * about its own answers. So the trim is reported rather than hidden, and
     * the planner hands what comes back to both.
     *
     * ⚠️ AND IT CUTS WHOLE ROWS FROM THE END. The list is already in urgency
     * order, so the tail is the least urgent thing described — the same trade
     * {@see TaskDayPlanner::capPool()} makes one bound earlier. A character
     * truncation cut a task line in half and left the model reading a title
     * that stopped mid-word.
     *
     * ⚠️ THE PREAMBLE IS NEVER CUT. The day's window, its spans and its gaps
     * are what makes any answer legal; a turn that lost them would be worse
     * than a turn with fewer tasks in it. If the day alone somehow exceeded the
     * ceiling there would be no tasks left to drop, and the turn goes out long
     * rather than meaningless — a bug upstream, and a visible one.
     *
     * @param array<int, array<string, mixed>> $pool Already capped and in
     *        urgency order — {@see TaskDayPlanner::capPool()}.
     * @param array<string, mixed> $day As {@see user()}.
     * @return array{text: string, pool: array<int, array<string, mixed>>}
     */
    public static function turn(array $pool, array $day): array
    {
        $lines = self::dayLines($day);
        $pool = array_values($pool);

        // What the day alone costs, plus the paragraph break and the heading
        // the task list rides under.
        $heading = "Work waiting, most urgent first:";
        $spent = mb_strlen(implode("\n\n", $lines)) + 2 + mb_strlen($heading);

        $described = [];
        $rendered = [];

        foreach ($pool as $task) {
            if (!is_array($task)) {
                continue;
            }

            $line = self::taskLine($task);
            $cost = mb_strlen($line) + 1;

            if (($spent + $cost) > self::MAX_USER_CHARS) {
                break;
            }

            $spent += $cost;
            $described[] = $task;
            $rendered[] = $line;
        }

        $lines[] = $described === []
            ? 'There is no work waiting.'
            : $heading . "\n" . implode("\n", $rendered);

        return ['text' => implode("\n\n", $lines), 'pool' => $described];
    }

    /**
     * Every start rounded UP onto the step, and gaps that no longer hold the
     * shortest block dropped.
     *
     * ⚠️ THE MENU MAY ONLY NAME MINUTES A BLOCK CAN ACTUALLY START AT. A meeting
     * ending at 11:07 leaves a gap the prompt used to print verbatim; a model
     * that took the offer and answered 11:07 had its start SNAPPED DOWN to
     * 11:05 by the sanitiser, which is inside the meeting, and the row was
     * dropped. On a one-gap day that is a billed 502 for an answer that did
     * exactly what it was told. Rounding the offer up to 11:10 costs three
     * minutes nobody could have used and makes every minute on the menu
     * reachable.
     *
     * ⚠️ THE CAPACITY FIGURES ARE NOT TOUCHED.
     * {@see \App\Services\PlannerWeek::freeMinutes()} answers "how much of
     * this day is free", which is arithmetic about the day and not a menu — a
     * reader whose afternoon is genuinely 11:07 free should be told so.
     *
     * ⚠️ PURE AND PUBLIC so both callers — the endpoint's day facts and the
     * planner's own re-derivation — run one implementation.
     *
     * @param array<int, array{0: int, 1: int}> $gaps
     * @return array<int, array{0: int, 1: int}>
     */
    public static function onStep(array $gaps): array
    {
        $step = self::STEP_MINUTES;
        $aligned = [];

        foreach ($gaps as $gap) {
            if (!is_array($gap) || !is_numeric($gap[0] ?? null) || !is_numeric($gap[1] ?? null)) {
                continue;
            }

            $start = (int) (ceil(((int) $gap[0]) / $step) * $step);
            $end = (int) $gap[1];

            // A gap that cannot hold the shortest block this play proposes is
            // not an offer — the same floor the controller's own is-there-room
            // guard applies to the list as a whole.
            if (($end - $start) >= self::MIN_BLOCK_MINUTES) {
                $aligned[] = [$start, $end];
            }
        }

        return $aligned;
    }

    /**
     * The day's own paragraphs — everything but the work.
     *
     * @param array<string, mixed> $day
     * @return array<int, string>
     */
    private static function dayLines(array $day): array
    {
        $lines = [];

        $lines[] = 'The day: ' . (string) ($day['weekday'] ?? '') . ' ' . (string) ($day['day'] ?? '');
        $lines[] = 'The working day runs ' . self::clock($day['frame_start'] ?? null)
            . ' to ' . self::clock($day['frame_end'] ?? null) . '.';

        // ⚠️ `now` IS THE FRAME'S START ON ANY DAY BUT TODAY, decided by the
        // controller — a Thursday planned on Tuesday has no "already gone"
        // part, and saying "it is now 14:20" about it would cost the reader
        // the whole morning of a day they are planning ahead.
        $lines[] = 'Plan nothing before ' . self::clock($day['now'] ?? null) . '.';

        $spans = self::pairs($day['spans'] ?? null);
        $lines[] = $spans === []
            ? 'Nothing is in the calendar yet.'
            : "Already taken (meetings and blocks already planned):\n" . self::bullets($spans);

        $gaps = self::pairs($day['gaps'] ?? null);
        $lines[] = $gaps === []
            ? 'There is no free time left in this day.'
            : "Free gaps, and the only places a block may go:\n" . self::bullets($gaps);

        return $lines;
    }

    /**
     * One task, as one line.
     *
     * ⚠️ THE REMAINDER IS STATED RATHER THAN LEFT TO BE SUBTRACTED. "60
     * minutes, 45 already planned" is a subtraction a model will sometimes get
     * right; "15 minutes still to plan" is not.
     *
     * @param array<string, mixed> $task
     * @return string
     */
    private static function taskLine(array $task): string
    {
        $line = '- #' . (int) ($task['id'] ?? 0) . ' "'
            . self::flatten((string) ($task['title'] ?? ''), self::MAX_TITLE_LENGTH) . '"';

        $facts = [];

        $group = (string) ($task['group'] ?? '');
        $due = (string) ($task['due'] ?? '');

        if ($group !== '') {
            $facts[] = $due !== '' ? $group . ', due ' . $due : $group;
        }

        $priority = (string) ($task['priority'] ?? '');

        if ($priority !== '') {
            $facts[] = 'priority ' . $priority;
        }

        $estimate = is_numeric($task['estimate'] ?? null) ? (int) $task['estimate'] : null;
        $planned = is_numeric($task['planned'] ?? null) ? max(0, (int) $task['planned']) : 0;

        if ($estimate === null) {
            $facts[] = 'no estimate';
        } else {
            $facts[] = 'estimate ' . $estimate . ' min';

            if ($planned > 0) {
                $facts[] = $planned . ' min already planned, ' . max(0, $estimate - $planned) . ' min still to plan';
            }
        }

        if ($estimate === null && $planned > 0) {
            $facts[] = $planned . ' min already planned';
        }

        return $facts === [] ? $line : $line . ' — ' . implode(', ', $facts);
    }

    /**
     * Minute pairs as clock ranges, one per line.
     *
     * @param array<int, array{0: int, 1: int}> $pairs
     * @return string
     */
    private static function bullets(array $pairs): string
    {
        return implode("\n", array_map(
            static fn (array $pair): string => '- ' . self::clock($pair[0]) . '–' . self::clock($pair[1]),
            $pairs
        ));
    }

    /**
     * The pairs in a value that should hold some, and nothing otherwise.
     *
     * @param mixed $raw
     * @return array<int, array{0: int, 1: int}>
     */
    private static function pairs($raw): array
    {
        if (!is_array($raw)) {
            return [];
        }

        $pairs = [];

        foreach ($raw as $pair) {
            if (is_array($pair) && is_numeric($pair[0] ?? null) && is_numeric($pair[1] ?? null)) {
                $pairs[] = [(int) $pair[0], (int) $pair[1]];
            }
        }

        return $pairs;
    }

    /**
     * Minutes from midnight as `H:i`.
     *
     * @param mixed $minutes
     * @return string
     */
    private static function clock($minutes): string
    {
        $value = is_numeric($minutes) ? max(0, (int) $minutes) : 0;

        return sprintf('%02d:%02d', intdiv($value, 60) % 24, $value % 60);
    }

    /**
     * A task title as one capped, quotable line.
     *
     * ⚠️ FLATTENED AND ITS QUOTES REPLACED, the {@see \App\Services\Ai\ClaudeClient}
     * filename rule applied to the same shape of problem. A title is written by
     * a colleague, it is emitted here on its own line inside quotes, and a
     * newline in one would stop it being a label and start it being an
     * instruction. This is mitigation, not a guarantee — what actually holds is
     * that the answer can only name ids from the pool and only place them in
     * gaps the server computed, and that nothing is written until the reader
     * accepts it.
     *
     * @param string $text
     * @param int $cap
     * @return string
     */
    private static function flatten(string $text, int $cap): string
    {
        $flat = preg_replace('/[\x00-\x1F\x7F\p{Zl}\p{Zp}]+/u', ' ', $text) ?? $text;
        $flat = str_replace(['"', '\\'], "'", $flat);
        $flat = trim(preg_replace('/\s+/u', ' ', $flat) ?? $flat);

        return mb_substr($flat, 0, $cap);
    }
}
