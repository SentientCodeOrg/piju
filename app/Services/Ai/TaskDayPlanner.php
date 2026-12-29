<?php

namespace App\Services\Ai;

use App\Contracts\HostAi;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiOutputParser;
use App\Services\PlannerWeek;

/**
 * One "plan my day": cap check → prompt → Claude → sanitise → usage log.
 * The literal {@see TaskStepSuggester} shape, one surface along.
 *
 * ⚠️ NOTHING HERE WRITES A BLOCK. It returns a list of proposals and stops.
 * The reader edits them, drops the ones they do not want, and only then does
 * anything reach the database — through the ordinary `POST /tasks/blocks`,
 * the same endpoint a manual drag already uses. There is no AI-specific write
 * path, and a button that silently booked six hours of somebody's Thursday
 * would have to be undone six times by hand.
 *
 * ⚠️ AND IT IS PURE OF QUERY LOGIC, exactly as the suggester is. The pool and
 * the day arrive as facts the CONTROLLER assembled — from the same
 * {@see \App\Services\MyTaskQuery} plate and the same
 * {@see \App\Services\PlannerBacklog} piles the planner page itself
 * renders from — so this class never decides what a reader may see. It is
 * handed what they are already looking at.
 *
 * ⚠️ THE MODEL IS ADVERSARIAL-TO-FORMAT AND EVERYTHING IT SAYS IS RE-CHECKED.
 * {@see sanitise()} is the whole security posture of this surface: an id that
 * was not in the pool cannot come back, a start outside the day's free gaps
 * cannot come back, and two blocks at the same minute cannot both come back.
 * The prompt states those rules to get a better first answer, not a safe one.
 *
 * Client and config are injected so a stub client tests this without a network.
 *
 * @package App\Services\Ai
 */
final class TaskDayPlanner
{
    private const MODULE = 'tasks';
    private const SURFACE = 'auto_plan';

    /**
     * ⚠️ NO CLIENT, NO METER, NO MONTH BOUNDARY. All three were this class's
     * before the host seam: it built its own Claude client, wrote its own
     * `ai_usage` rows and checked the instance cap itself. The host owns that
     * whole round trip now — see {@see HostAi} for why the cap in particular
     * cannot be a module's — and what is left here is the part that is actually
     * about planning a day: the prompt, the pool, and reading the answer.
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
     * The blocks to offer for one day.
     *
     * @param int $adminId Who is asking, for usage logging.
     * @param array<int, array<string, mixed>> $pool The reader's candidate
     *        tasks, in urgency order — overdue, then today, then the week.
     *        Each row: `id`, `title`, `group`, `due`, `priority`, `estimate`,
     *        `planned`. Capped here, before the prompt.
     * @param array<string, mixed> $day The day's facts: `day` (`Y-m-d`),
     *        `weekday`, `now`, `frame_start`, `frame_end` (minutes from
     *        midnight) and `spans` — what is already taken.
     * @return array<int, array{task_id: int, title: string, start_time: string,
     *         end_time: string, duration_minutes: int, reason: string}>
     *         In clock order. Empty when the model declined or the sanitiser
     *         emptied a well-formed answer — the caller words that refusal.
     * @throws AiAssistException 'cap_reached' at the monthly cap; 'invalid'
     *         only when the answer is not the requested shape at all.
     */
    public function suggest(int $adminId, array $pool, array $day): array
    {
        $this->assertWithinCap();

        // ⚠️ CAPPED BEFORE THE PROMPT, AND THE SAME CAPPED LIST BOUNDS THE
        // ANSWER. If the prompt trimmed the pool privately, the sanitiser
        // would still accept an id from the part that was never sent — and
        // "the model cannot name a task the reader was not shown" would stop
        // being true in exactly the case the cap exists for.
        $pool = self::capPool($pool);

        // ⚠️ THE GAPS ARE DERIVED HERE, NOT PASSED IN, so that the holes the
        // prompt DESCRIBES and the holes the sanitiser CHECKS are one
        // computation. Two derivations would agree until the day a caller
        // rounded one of them.
        $day['gaps'] = self::gapsOf($day);

        // ⚠️ ONE LIST, TWO CONSUMERS. The turn is built and the pool it
        // ACTUALLY described comes back with it, because the character ceiling
        // can still drop rows off the tail — and a menu the sanitiser does not
        // agree with would leave it placing a task the model was never shown.
        // {@see TaskDayPlanPrompts::turn()} for why the ceiling now cuts whole
        // rows rather than characters.
        $turn = TaskDayPlanPrompts::turn($pool, $day);
        $pool = $turn['pool'];

        $raw = $this->run(
            TaskDayPlanPrompts::system($this->instructions, $this->locale),
            $turn['text'],
            $adminId
        );

        $parsed = AiOutputParser::jsonObject($raw);

        // ⚠️ GARBAGE IS A FAILURE; NOTHING IS AN ANSWER. The first release
        // treated any empty result as 'invalid' ("the caller has already
        // refused the two cases where nothing is honest"), and the first live
        // day on 4l1 disproved the premise: a pool of real tasks against a
        // real gap came back `{"blocks": []}` — ten output tokens of the model
        // declining, exactly as its own instruction ("if that is nothing,
        // leave it out") tells it to — and the reader was shown "check your
        // input and try again" about input that was fine. So the split is
        // made where the difference is: an answer that is not the requested
        // shape at all is the model failing (thrown, the ai.error_* toast),
        // while a WELL-FORMED answer that offers nothing — declined outright,
        // or emptied by the sanitiser — returns [], and the CONTROLLER says
        // so beside its no_tasks/no_gaps siblings, as the third free-worded
        // refusal this surface owns. The call was billed either way, which is
        // why the honest sentence matters more here than anywhere.
        if ($parsed === null || !is_array($parsed['blocks'] ?? null)) {
            throw new AiAssistException('invalid');
        }

        return self::sanitise($parsed, $pool, $day);
    }

    /**
     * The rows worth paying to describe.
     *
     * ⚠️ A PLAIN SLICE OF A LIST THAT IS ALREADY IN URGENCY ORDER, and that is
     * what keeps the cap from starving the overdue pile: the controller
     * assembles overdue first, then today, then the week, so the rows the cut
     * removes are always the least urgent ones. A round-robin across the three
     * piles would be fairer to the piles and worse for the reader — it would
     * drop an overdue task to make room for something due on Friday.
     *
     * ⚠️ EXCEPT FOR ONE FLOOR, AND IT IS THE CASE THE PLAIN SLICE GETS WRONG.
     * Forty-plus overdue rows fill the cap outright and TODAY falls off the
     * list entirely — so the model plans a day it has been told nothing about,
     * including work that is due at five o'clock this afternoon, for a reader
     * whose backlog is exactly the reason they pressed the button.
     * {@see TaskDayPlanPrompts::POOL_TODAY_FLOOR} slots are kept back for that
     * pile when there is one, and the swap is paid for by the TAIL of what is
     * already in — never by the head of the overdue pile, which is still the
     * most urgent thing the reader has.
     *
     * ⚠️ NOT A ROUND-ROBIN ACROSS ALL THREE PILES, which is the thing this
     * deliberately is not: "due this week" gets no floor at all, because a task
     * due on Friday genuinely can wait until the overdue work is described.
     *
     * ⚠️ ORDER IS PRESERVED. The list goes to the model as overdue → today →
     * week, and the reservation reorders nothing — it only decides which rows
     * survive. `usort` would have been the easy way and would have shuffled the
     * urgency order the prompt's first instruction depends on.
     *
     * ⚠️ PURE AND PUBLIC so the rule is tested without a network.
     *
     * @param array<int, array<string, mixed>> $pool
     * @return array<int, array<string, mixed>>
     */
    public static function capPool(array $pool): array
    {
        $pool = array_values($pool);

        if (count($pool) <= TaskDayPlanPrompts::MAX_POOL) {
            return $pool;
        }

        $head = array_slice($pool, 0, TaskDayPlanPrompts::MAX_POOL);
        $today = [];

        foreach ($pool as $index => $task) {
            if (is_array($task) && ($task['group'] ?? null) === TaskDayPlanPrompts::GROUP_TODAY) {
                $today[] = $index;
            }
        }

        $inHead = 0;

        foreach ($today as $index) {
            if ($index < TaskDayPlanPrompts::MAX_POOL) {
                $inHead++;
            }
        }

        $owed = min(TaskDayPlanPrompts::POOL_TODAY_FLOOR, count($today)) - $inHead;

        if ($owed <= 0) {
            return $head;
        }

        // The rows to bring in: today's, from the first one the slice missed.
        $bringing = array_slice(
            array_values(array_filter($today, static fn (int $index): bool => $index >= TaskDayPlanPrompts::MAX_POOL)),
            0,
            $owed
        );

        // ⚠️ THE TAIL GOES, AND `array_splice` KEEPS THE REST IN ORDER. The
        // rows removed are the least urgent ones that made the cut; the ones
        // arriving are appended, so the list still reads overdue → today.
        array_splice($head, count($head) - count($bringing));

        foreach ($bringing as $index) {
            $head[] = $pool[$index];
        }

        return $head;
    }

    /**
     * The usable blocks in one parsed answer.
     *
     * ⚠️ PURE AND PUBLIC so every rule below is tested without a network, and
     * every field is treated as hostile: a string where an int was asked for,
     * a negative length, `"9:5"`, a missing key, an id belonging to somebody
     * else's task, two blocks at the same minute.
     *
     * The rules, in the order they are applied per row:
     *  1. `task_id` must be one of the ids actually SENT — anything else is
     *     dropped, because the model cannot name a task the reader was not
     *     shown;
     *  2. one block per task, first occurrence wins;
     *  3. the start parses as a clock time, snapped to the step;
     *  4. the start is not before `now` and not outside the frame;
     *  5. the start is not inside something already claimed, and the length is
     *     clamped to `[MIN_BLOCK_MINUTES, whatever is left of that gap]`,
     *     floored back onto the step — a gap that cannot hold the minimum
     *     drops the row rather than shortening it below it;
     *  6. nothing overlaps anything: not the day's existing spans, not a row
     *     already accepted. Earlier rows win, which is the model's own order.
     *
     * ⚠️ A LATER ROW THAT COLLIDES IS SHORTENED TO FIT, NOT DROPPED, and the
     * distinction matters enough to be pinned: rule 5's clamp is re-run per row
     * against the spans PLUS everything already accepted, so a 90-minute
     * proposal landing 30 minutes before an earlier row becomes a 30-minute
     * block rather than nothing. Half an hour on the right work is worth having.
     * What IS dropped is a row whose START is inside a claim — there is no
     * honest shorter block to make out of that — and one whose remaining room
     * is under {@see TaskDayPlanPrompts::MIN_BLOCK_MINUTES}.
     *
     * ⚠️ AND A ROW SHORTENED HARD LOSES ITS REASON. See {@see reason()}: a line
     * arguing for ninety minutes drawn under a thirty-minute block is the panel
     * printing something that is not true of what it is offering.
     *
     * ⚠️ THE STEP ALIGNMENT IS NOT COSMETIC. What survives here is POSTed
     * verbatim to `/tasks/blocks`, which refuses an off-step start or length
     * outright — so a length clamped to a gap that ends at 11:07 (a meeting
     * can start at any minute) must be floored back to the step, or the whole
     * panel would fail on accept.
     *
     * @param array<string, mixed>|null $parsed
     * @param array<int, array<string, mixed>> $pool The capped pool as sent.
     * @param array<string, mixed> $day The day's facts, as {@see suggest()}.
     * @return array<int, array{task_id: int, title: string, start_time: string,
     *         end_time: string, duration_minutes: int, reason: string}>
     */
    public static function sanitise(?array $parsed, array $pool, array $day): array
    {
        $rows = $parsed['blocks'] ?? null;

        if (!is_array($rows)) {
            return [];
        }

        $allowed = [];

        foreach ($pool as $task) {
            if (is_array($task) && is_numeric($task['id'] ?? null)) {
                $allowed[(int) $task['id']] = $task;
            }
        }

        $from = max(self::minutes($day['frame_start'] ?? null, 0), self::minutes($day['now'] ?? null, 0));
        $until = self::minutes($day['frame_end'] ?? null, PlannerWeek::FRAME_END_MINUTES);

        $claimed = self::spans($day['spans'] ?? null);
        $blocks = [];
        $placed = [];

        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }

            $taskId = is_numeric($row['task_id'] ?? null) ? (int) $row['task_id'] : 0;

            if (!isset($allowed[$taskId]) || isset($placed[$taskId])) {
                continue;
            }

            $start = self::startMinutes($row['start_time'] ?? null);

            if ($start === null) {
                continue;
            }

            $start = self::snap($start);

            if ($start < $from || $start >= $until) {
                continue;
            }

            // ⚠️ THE SAME PRIMITIVE THE PROMPT'S GAP LIST CAME FROM, re-run
            // over the spans PLUS the rows already accepted — which is how
            // "earlier rows win" is enforced without a second overlap rule.
            $gaps = PlannerWeek::freeGaps($start, $until, $claimed);

            // A gap that does not BEGIN at the proposed start means the start
            // itself is inside something already claimed.
            if ($gaps === [] || $gaps[0][0] !== $start) {
                continue;
            }

            $length = self::lengthMinutes($row['duration_minutes'] ?? null, $gaps[0][1] - $start);

            if ($length === null) {
                continue;
            }

            $asked = is_numeric($row['duration_minutes'] ?? null) ? (int) $row['duration_minutes'] : 0;

            $task = $allowed[$taskId];
            $placed[$taskId] = true;
            $claimed[] = [$start, $start + $length];

            $blocks[] = [
                'task_id' => $taskId,
                // ⚠️ THE DATABASE'S TITLE, NEVER THE MODEL'S ECHO OF IT. The
                // panel names the task the reader is about to book an hour
                // for, and a model that paraphrased or invented a title would
                // have them accept a block against work they never read.
                'title' => (string) ($task['title'] ?? ''),
                'start_time' => self::clock($start),
                'end_time' => self::clock($start + $length),
                'duration_minutes' => $length,
                'reason' => self::reason($row['reason'] ?? null, $asked, $length),
            ];
        }

        // ⚠️ SORTED FOR THE READER, RESOLVED FOR THE MODEL. Conflicts above
        // are settled in the order the model returned its rows; the panel then
        // reads down the day, because a proposal list out of clock order is a
        // plan somebody has to sort in their head before they can judge it.
        usort($blocks, static fn (array $a, array $b): int => strcmp($a['start_time'], $b['start_time']));

        return $blocks;
    }

    /**
     * The day's free gaps, from `now` (floored at the frame's start) to the
     * frame's end — every start rounded up onto the step.
     *
     * ⚠️ `onStep()` IS WHAT MAKES THE MENU HONEST. A meeting ending at 11:07
     * leaves a gap whose first minute no block may start at: the sanitiser
     * snaps a proposed start to the nearest five, so 11:07 becomes 11:05 —
     * inside the meeting — and the row is dropped. Offering 11:10 instead costs
     * three unusable minutes and stops the prompt naming times it will then
     * refuse. {@see TaskDayPlanPrompts::onStep()}, which the endpoint's own day
     * facts run through too, so the two cannot disagree.
     *
     * @param array<string, mixed> $day
     * @return array<int, array{0: int, 1: int}>
     */
    private static function gapsOf(array $day): array
    {
        return TaskDayPlanPrompts::onStep(PlannerWeek::freeGaps(
            max(self::minutes($day['frame_start'] ?? null, 0), self::minutes($day['now'] ?? null, 0)),
            self::minutes($day['frame_end'] ?? null, PlannerWeek::FRAME_END_MINUTES),
            self::spans($day['spans'] ?? null)
        ));
    }

    /**
     * A start time the model wrote, in minutes from midnight, or null.
     *
     * ⚠️ MORE FORGIVING THAN {@see \App\Services\DayAgenda::minutesOf()},
     * deliberately. That one reads a stored column, where `9:05` would be a
     * corrupt row; this one reads a model that was ASKED for `H:i` and
     * occasionally drops the leading zero. Dropping a whole billed proposal
     * over a missing character is the wrong trade — the value is range-checked
     * and snapped to the step either way, so nothing looser reaches the day.
     *
     * @param mixed $raw
     * @return int|null
     */
    private static function startMinutes($raw): ?int
    {
        if (!is_string($raw) || preg_match('/^\s*(\d{1,2})\s*[:.]\s*(\d{1,2})\s*$/', $raw, $found) !== 1) {
            return null;
        }

        $hour = (int) $found[1];
        $minute = (int) $found[2];

        if ($hour > 23 || $minute > 59) {
            return null;
        }

        return ($hour * 60) + $minute;
    }

    /**
     * A length the model wrote, clamped to the room available, or null when
     * the row cannot be saved.
     *
     * ⚠️ A MISSING OR UNREADABLE LENGTH DROPS THE ROW rather than falling back
     * to the task's estimate. The sanitiser's posture is to drop rather than
     * to fix beyond the listed clamps: inventing a length is deciding how long
     * somebody's afternoon is on the strength of a field the model did not
     * fill in.
     *
     * @param mixed $raw
     * @param int $room Minutes between the start and the end of its gap.
     * @return int|null
     */
    private static function lengthMinutes($raw, int $room): ?int
    {
        if (!is_numeric($raw)) {
            return null;
        }

        $minutes = (int) $raw;

        if ($minutes <= 0 || $room < TaskDayPlanPrompts::MIN_BLOCK_MINUTES) {
            return null;
        }

        // Clamped to the gap, then floored back onto the step: a meeting may
        // end at 11:07, and a block of 53 minutes is refused by the write path.
        $minutes = self::floorToStep(min($minutes, $room));

        return max(TaskDayPlanPrompts::MIN_BLOCK_MINUTES, $minutes);
    }

    /**
     * How much of the model's asked-for length may be taken away before its
     * reason stops being about the block that is drawn.
     *
     * ⚠️ A QUARTER, and the number is a judgement rather than a measurement.
     * Losing five minutes off an hour does not make "the only gap long enough
     * for it" false; losing half of it does. Above this the line is dropped
     * rather than rewritten, because there is nothing honest to put in its
     * place — the panel simply draws the row without an argument.
     */
    private const REASON_CLAMP_TOLERANCE = 0.25;

    /**
     * One reason line: flattened, trimmed and capped — and blanked where the
     * block it argues for is no longer the block it argued for.
     *
     * ⚠️ A CLAMPED ROW'S REASON IS A LIE THE PANEL WOULD PRINT. The model asks
     * for ninety minutes and says "the whole estimate fits here"; the gap holds
     * thirty, {@see lengthMinutes()} shortens the block to fit rather than
     * dropping it — which is the right trade, half an hour on the right work is
     * still worth having — and the sentence underneath is then arguing for a
     * block nobody is being offered. Blanked rather than rewritten: inventing a
     * second reason on the model's behalf is this file writing the answer.
     *
     * ⚠️ ONLY THE BIG CLAMPS. See REASON_CLAMP_TOLERANCE.
     *
     * @param mixed $raw
     * @param int $asked What the model wanted, in minutes; 0 where it said
     *        nothing readable (the row is dropped before this, so 0 here means
     *        "no comparison to make").
     * @param int $given What the day left room for.
     * @return string
     */
    private static function reason($raw, int $asked = 0, int $given = 0): string
    {
        if (!is_string($raw)) {
            return '';
        }

        if ($asked > 0 && $given < ($asked * (1 - self::REASON_CLAMP_TOLERANCE))) {
            return '';
        }

        $text = trim(preg_replace('/\s+/u', ' ', $raw) ?? '');

        return mb_substr($text, 0, TaskDayPlanPrompts::MAX_REASON_LENGTH);
    }

    /**
     * The pairs in a spans value, ignoring anything that is not one.
     *
     * @param mixed $raw
     * @return array<int, array{0: int, 1: int}>
     */
    private static function spans($raw): array
    {
        if (!is_array($raw)) {
            return [];
        }

        $spans = [];

        foreach ($raw as $span) {
            if (!is_array($span) || !is_numeric($span[0] ?? null) || !is_numeric($span[1] ?? null)) {
                continue;
            }

            $start = (int) $span[0];
            $end = (int) $span[1];

            if ($end > $start) {
                $spans[] = [$start, $end];
            }
        }

        return $spans;
    }

    /** @param mixed $raw */
    private static function minutes($raw, int $fallback): int
    {
        return is_numeric($raw) ? max(0, (int) $raw) : $fallback;
    }

    /** Nearest step. */
    private static function snap(int $minutes): int
    {
        $step = TaskDayPlanPrompts::STEP_MINUTES;

        return (int) (round($minutes / $step) * $step);
    }

    /** Down to the step, never up past the room it was clamped to. */
    private static function floorToStep(int $minutes): int
    {
        $step = TaskDayPlanPrompts::STEP_MINUTES;

        return intdiv($minutes, $step) * $step;
    }

    /** Minutes from midnight as `H:i`. */
    private static function clock(int $minutes): string
    {
        return sprintf('%02d:%02d', intdiv($minutes, 60) % 24, $minutes % 60);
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
        $result = $this->ai->complete($system, $user, TaskDayPlanPrompts::MAX_TOKENS, self::SURFACE, $adminId);

        if ($result['error'] !== null) {
            // ⚠️ THE CODE COMES BACK AS A STRING AND IS THROWN AS THIS PRODUCT'S
            // EXCEPTION AGAIN. The host cannot raise it — a standalone one will
            // not have this class — but every caller above still catches it,
            // and TaskAiController still maps the same slugs to the same
            // statuses. Recording what a billed failure cost happened on the
            // host's side, where the meter is.
            throw new AiAssistException($result['error']);
        }

        return $result['text'];
    }

    /**
     * ⚠️ ASKED BEFORE THE PROMPT IS BUILT, and asked again by the host inside
     * the call. This one saves the work of composing a prompt nobody will send;
     * the host's is the one that actually protects the budget, because a caller
     * that forgot this cannot overspend by forgetting it.
     *
     * @return void
     * @throws AiAssistException
     */
    private function assertWithinCap(): void
    {
        if (!$this->ai->available()) {
            throw new AiAssistException('cap_reached');
        }
    }
}
