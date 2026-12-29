<?php

namespace App\Services;

use DateInterval;
use DateTimeImmutable;
use InvalidArgumentException;

/**
 * The planner's two numbers: how full each day of the week is, and how much
 * of the day on screen is already spoken for.
 *
 * See dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
 * "Surfaces → 3. /tasks/plan", whose two decisions this class exists to hold
 * in one place:
 *
 * ⚠️ THE BARS MEASURE THE READER'S WORKING WINDOW. They were self-relative —
 * normalised against the week's own busiest day — on the argument that a
 * twelve-hour denominator draws every ordinary day at about a third and the
 * strip loses its contrast. What that actually bought was a strip that could
 * not tell two weeks apart: one thirty-minute block on Monday and nothing else
 * drew Monday at 100%, and a week where every day was crushed drew the same
 * seven bars as a week where every day was quiet. "Fuller than what" turns out
 * to be the wrong question — the reader picking a day to pack is asking *has
 * this day got room*, which is a question about a working day and not about
 * Wednesday. Since wave 2 that day is the READER'S OWN (see below), so the
 * denominator is no longer the twelve hours the original objection was to.
 * {@see strip()} caps the bar at 100 and carries the overflow as `over`.
 *
 * ⚠️ AND THE HEADER STATES FACTS RATHER THAN WORKDAY CLAIMS. "Planned 4h30 ·
 * Meetings 2h" is true of anybody; "free today" against an 08–20 frame
 * overstates a part-timer's day by half, and this is nonprofit software where
 * part-time is the norm — one overstated number and the header's other two
 * stop being believed. So the free figure is phrased against the frame's end
 * ("Free before 20:00 · ~1h30"), it is offered on TODAY alone, and it is
 * now→frame-end minus what is already claimed inside that stretch.
 *
 * ⚠️ AND WAVE 2 LANDED: the frame is the READER'S. The controller reads their
 * `task_compose_preferences` row ONCE — the same read the composer's default
 * length already made — and hands `work_start`/`work_end` to
 * {@see \App\Services\TaskComposeDefaults::window()}, whose answer is
 * passed into {@see freeMinutes()} the way it always could be. The two
 * constants below are what a reader who has chosen nothing still gets. That is what
 * finally makes the honesty above true rather than merely careful: against a
 * fixed 08–20 a four-hour day read "Free before 20:00 ~6h", which is the exact
 * overstatement this class was written to refuse.
 *
 * Pure: dates and numbers in, numbers out. No container, no database, no
 * clock of its own — {@see freeMinutes()} takes `now` as an argument for the
 * reason {@see DayAgenda::from()} does, so every boundary is testable without
 * one.
 *
 * @package App\Services
 */
final class PlannerWeek
{
    /**
     * Where the drawn day ends, in minutes from midnight — 20:00.
     *
     * ⚠️ THE AGENDA'S OWN FOLD, not a second opinion about a working day.
     * {@see DayAgenda::LATE_MINUTES} is the number the clock below the header
     * is already drawn to, and the header must be talking about the same
     * stretch of day the reader can see.
     *
     * ⚠️ AND SINCE WAVE 2 IT IS A DEFAULT RATHER THAN THE ANSWER — the
     * retrofit this note predicted. {@see freeMinutes()} has always taken both
     * ends as arguments; what changed is where the caller gets them:
     * {@see \App\Services\TaskComposeDefaults::window()}, which falls
     * back to exactly this when nobody has chosen. The constant stays because
     * it is still the product's own day, and because a caller with no reader to
     * ask (a test, a console) needs one number to name.
     */
    public const FRAME_END_MINUTES = DayAgenda::LATE_MINUTES;

    /**
     * Where the drawn day begins, in minutes from midnight — 08:00.
     *
     * ⚠️ THE OTHER HALF OF THE FRAME, and leaving it out was a real
     * overstatement rather than a tidiness point: with `now` clamped at
     * midnight instead, a reader opening an empty day at 06:30 was told
     * "Free before 20:00 ~13h30" — thirteen and a half hours against a frame
     * that draws twelve, which is exactly the kind of number this class was
     * written to refuse. {@see DayAgenda::DEFAULT_FIRST_HOUR} is the agenda's
     * own early fold, and the same wave-2 preference will move both ends.
     */
    public const FRAME_START_MINUTES = DayAgenda::DEFAULT_FIRST_HOUR * 60;

    /** Days in the strip. */
    public const DAYS = 7;

    /**
     * The Monday of the week a day falls in.
     *
     * ⚠️ MONDAY-FIRST, which is the product's convention and not a choice made
     * here: {@see CalendarWindow::from()} builds every month and week grid
     * with `startOfWeek(Carbon::MONDAY)`, and a strip that began on Sunday
     * would disagree with the calendar the reader just came from.
     *
     * ⚠️ AND A BAD DATE IS TODAY'S MONDAY RATHER THAN AN ERROR — the
     * CalendarWindow rule, round-trip and all. `2026-02-30` parses in PHP and
     * comes back as 2 March, so the format check alone is not enough. That
     * forgiveness belongs to `$ymd`, which arrives from a URL bar; the
     * FALLBACK is the caller's own clock, and one that is not a date is a
     * programmer's mistake rather than a reader's.
     *
     * ⚠️ SO IT THROWS RATHER THAN ANSWERING WITH A NON-DATE. It used to hand
     * `$ymd` straight back when neither parsed — a string that is not a day —
     * which {@see daysOf()} then answered `[]` to, and the planner read
     * `[0]` of that. An undefined index and an empty week strip, from a
     * failure two calls upstream. Every caller of this pair now either gets
     * seven real days or a loud refusal, and there is no third answer to
     * write a guard against.
     *
     * @param string $ymd `Y-m-d`, or anything at all.
     * @param string $fallbackYmd What an unparseable `$ymd` falls back to,
     *        `Y-m-d` — the caller's "today", passed in rather than read here
     *        so this class keeps no clock.
     * @return string `Y-m-d`, a Monday.
     * @throws InvalidArgumentException When the fallback is not a date either.
     */
    public static function mondayOf(string $ymd, string $fallbackYmd): string
    {
        $day = self::parse($ymd) ?? self::parse($fallbackYmd);

        if ($day === null) {
            throw new InvalidArgumentException(
                'PlannerWeek::mondayOf() needs a real fallback date; got "' . $fallbackYmd . '".'
            );
        }

        // ISO-8601 day of the week: Monday is 1, so a Monday steps back none.
        $back = ((int) $day->format('N')) - 1;

        return $back === 0
            ? $day->format('Y-m-d')
            : $day->sub(new DateInterval('P' . $back . 'D'))->format('Y-m-d');
    }

    /**
     * The seven days of a week, in order.
     *
     * ⚠️ SEVEN OR A REFUSAL, NEVER AN EMPTY WEEK — see {@see mondayOf()},
     * which is the only thing that answers this method's argument. A `[]`
     * here was a strip with no pills and a caller reading `[0]` of nothing.
     *
     * @param string $mondayYmd `Y-m-d`, as {@see mondayOf()} answers.
     * @return array<int, string> `Y-m-d`. Exactly {@see DAYS} of them.
     * @throws InvalidArgumentException When the argument is not a date.
     */
    public static function daysOf(string $mondayYmd): array
    {
        $monday = self::parse($mondayYmd);

        if ($monday === null) {
            throw new InvalidArgumentException(
                'PlannerWeek::daysOf() needs a real date; got "' . $mondayYmd . '".'
            );
        }

        $days = [];

        for ($step = 0; $step < self::DAYS; $step++) {
            $days[] = $step === 0
                ? $monday->format('Y-m-d')
                : $monday->add(new DateInterval('P' . $step . 'D'))->format('Y-m-d');
        }

        return $days;
    }

    /**
     * How many minutes of meetings fall on each day.
     *
     * ⚠️ TIMED EVENTS ONLY — an all-day chip is EXCLUDED, and that is the
     * decision rather than an oversight. A public holiday, a birthday or a
     * three-day conference banner carries no start time and no honest length:
     * counting one as 1440 minutes would black out the day's bar and drown
     * the six beside it, and counting it as {@see DayAgenda::DEFAULT_MINUTES}
     * would be inventing an hour nobody scheduled. `time === null` is exactly
     * the all-day test {@see DayAgenda::from()} already splits on.
     *
     * ⚠️ BUCKETED BY THE DAY IT STARTS. A timed event cannot cross midnight in
     * the shapes this product stores, so its start date is the day it belongs
     * to; using `due` would file a 23:30 event under tomorrow on the rows that
     * carry an end date at all.
     *
     * @param array<int, array<string, mixed>> $chips Google and subscribed
     *        chips, in the one shape the calendar reads.
     * @return array<string, int> Minutes, keyed `Y-m-d`. A day with no timed
     *         meeting is absent.
     */
    public static function meetingMinutes(array $chips): array
    {
        $totals = [];

        foreach ($chips as $chip) {
            $start = DayAgenda::minutesOf($chip['time'] ?? null);
            $day = is_string($chip['start'] ?? null) ? $chip['start'] : null;

            if ($start === null || $day === null) {
                continue;
            }

            $totals[$day] = ($totals[$day] ?? 0) + DayAgenda::lengthOf($chip['minutes'] ?? null, $start);
        }

        return $totals;
    }

    /**
     * The stretches of one day that are already claimed, as minute pairs.
     *
     * ⚠️ BLOCKS AND TIMED MEETINGS ONLY. Booked timed tasks are
     * {@see bookedTasks()}'s answer, which the head, next-free-slot and the AI
     * day append to this one; the day close still reads blocks and meetings.
     *
     * @param array<int, array<string, mixed>> $chips Anything in the chip
     *        shape — a block, a Google event, a subscribed one. All-day chips
     *        are skipped, as they are in {@see meetingMinutes()}.
     * @return array<int, array{0: int, 1: int}> Start and end minutes from
     *         midnight, unordered and possibly overlapping — see
     *         {@see freeMinutes()}, which is what merges them.
     */
    public static function spansOf(array $chips): array
    {
        $spans = [];

        foreach ($chips as $chip) {
            $start = DayAgenda::minutesOf($chip['time'] ?? null);

            if ($start === null) {
                continue;
            }

            $spans[] = [$start, $start + DayAgenda::lengthOf($chip['minutes'] ?? null, $start)];
        }

        return $spans;
    }

    /**
     * How much of the rest of the drawn day is not already claimed.
     *
     * ⚠️ OVERLAP-AWARE, WHICH IS WHY IT IS NOT A SUM. A block planned over a
     * meeting is one hour of the reader's day and two rows on the clock, and
     * subtracting both would report less free time than there is — far enough
     * to go negative on a day with a couple of double-bookings, which is the
     * shape that makes a number stop being believed. Merged first, then
     * subtracted, then clamped at zero anyway.
     *
     * ⚠️ ONLY THE PART INSIDE now→frame-end COUNTS. This morning's meeting is
     * not a claim on this afternoon, and an evening block past the frame is
     * not either — it is drawn below the fold, outside the stretch the
     * sentence is about.
     *
     * ⚠️ AND THE FRAME'S START IS A FLOOR ON `now`, NOT MIDNIGHT. An early
     * riser opening an empty day at 06:30 was told "Free before 20:00
     * ~13h30" — more hours than the frame draws, which is the exact
     * overstatement this class exists to refuse. Before 08:00 the answer is
     * the whole drawn day and not a minute more.
     *
     * @param int $nowMinutes Minutes from midnight. The caller's clock, never
     *        one read here.
     * @param int $frameStartMinutes Where the drawn day begins — a floor on
     *        `now`. Passed in beside its sibling below rather than read off
     *        the constant, so both ends of the window are the caller's to
     *        state and every boundary is a test case.
     * @param int $frameEndMinutes Where the drawn day ends.
     * @param array<int, array{0: int, 1: int}> $spans {@see spansOf()}.
     * @return int Minutes, never below zero.
     */
    public static function freeMinutes(
        int $nowMinutes,
        int $frameStartMinutes,
        int $frameEndMinutes,
        array $spans
    ): int {
        $from = max($frameStartMinutes, $nowMinutes);
        $until = $frameEndMinutes;

        if ($until <= $from) {
            return 0;
        }

        $claimed = 0;

        foreach (self::merged($spans) as [$start, $end]) {
            $overlap = min($end, $until) - max($start, $from);

            if ($overlap > 0) {
                $claimed += $overlap;
            }
        }

        return max(0, ($until - $from) - $claimed);
    }

    /**
     * How much of a day is actually spoken for, with the overlaps folded.
     *
     * ⚠️ THE THIRD MEMBER OF THE {@see freeMinutes()} / {@see freeGaps()}
     * FAMILY, over the same {@see merged()} spans and for the same reason: the
     * two numbers the header already draws are SUMS, and a sum double-counts an
     * hour of work planned into an hour of meeting. Asking "have I claimed more
     * of this day than it holds" off `planned + meetings` would call an
     * ordinary day over-committed the moment somebody deliberately planned
     * against a call — which is a warning that gets switched off in a week.
     *
     * ⚠️ AND IT IS NOT CLIPPED TO THE WINDOW, unlike freeMinutes(). The
     * question is how much clock-time the reader has claimed, and an hour they
     * set aside at seven in the evening is an hour they have promised
     * themselves whether the frame draws it or not. Clipping would make the
     * answer unable to exceed the window it is being compared against, which
     * is the one thing it has to be able to do.
     *
     * @param array<int, array{0: int, 1: int}> $spans {@see spansOf()}.
     * @return int Minutes, never below zero.
     */
    public static function claimedMinutes(array $spans): int
    {
        $claimed = 0;

        foreach (self::merged($spans) as [$start, $end]) {
            $claimed += max(0, $end - $start);
        }

        return $claimed;
    }

    /**
     * The holes: the stretches of `[from, until)` nothing has claimed yet.
     *
     * ⚠️ THE SIBLING OF {@see freeMinutes()}, over the same merged spans — that
     * one answers "how much", this one answers "where". They are separate
     * methods rather than one because the header needs a number and cannot use
     * a list, and because rewriting a figure the whole page is read against to
     * derive it from a newer method would be a change to the arithmetic behind
     * the header for no gain. What they DO share is {@see merged()}, which is
     * the part that is easy to get wrong twice.
     *
     * ⚠️ AND IT IS WHY THE AUTO-PLAN PROMPT CAN BE HONEST. A model handed a
     * list of occupied spans and asked to place work between them does the
     * interval arithmetic itself, badly; handed the gaps, it is choosing from
     * a menu. {@see \App\Services\Ai\TaskDayPlanner} then re-derives the
     * same gaps to bound what came back, so the description and the check can
     * never be two different opinions.
     *
     * ⚠️ THE FRAME START IS A FLOOR ON `from`, exactly as in freeMinutes():
     * an early riser's 06:30 is not free time the frame draws.
     *
     * @param int $fromMinutes Minutes from midnight — the caller's clock or the
     *        frame's start, whichever is later.
     * @param int $untilMinutes Where the drawn day ends.
     * @param array<int, array{0: int, 1: int}> $spans {@see spansOf()}.
     * @return array<int, array{0: int, 1: int}> Start and end minutes, in
     *         order, disjoint, none of them empty. Empty when the stretch is
     *         fully claimed or inverted.
     */
    public static function freeGaps(int $fromMinutes, int $untilMinutes, array $spans): array
    {
        if ($untilMinutes <= $fromMinutes) {
            return [];
        }

        $gaps = [];
        $cursor = $fromMinutes;

        foreach (self::merged($spans) as [$start, $end]) {
            if ($end <= $cursor) {
                continue;
            }

            if ($start >= $untilMinutes) {
                break;
            }

            if ($start > $cursor) {
                $gaps[] = [$cursor, min($start, $untilMinutes)];
            }

            $cursor = max($cursor, $end);

            if ($cursor >= $untilMinutes) {
                return $gaps;
            }
        }

        if ($cursor < $untilMinutes) {
            $gaps[] = [$cursor, $untilMinutes];
        }

        return $gaps;
    }

    /**
     * Where one stretch of work goes, given the day's holes.
     *
     * ⚠️ THE THIRD OF THE freeGaps() FAMILY — "how much" ({@see freeMinutes()}),
     * "where" ({@see freeGaps()}), and now "which one". It is here rather than
     * in the shutdown drawer's controller for the reason the other two are here:
     * the answer is interval arithmetic over a day, the product already has one
     * place for that, and a second copy would be a second opinion about which
     * hour of tomorrow a reader was given.
     *
     * ⚠️ THREE RULES, IN THIS ORDER, AND THE ORDER IS THE DECISION:
     *
     *  1. **The first gap that holds the whole thing wins.** Earliest, not
     *     tightest — a reader told "tomorrow" wants the work early in the day,
     *     and best-fit packing is an optimisation nobody asked for that puts
     *     the thing they were worried about at 17:40.
     *  2. **Otherwise the LARGEST gap, capped to what it holds.** Half an hour
     *     of a two-hour job set aside tomorrow morning is a start; nothing set
     *     aside is a task that quietly went nowhere. Ties go to the earliest,
     *     which keeps rule 1's bias when the day is evenly broken up.
     *  3. **And never shorter than one step.** Below that there is no block to
     *     write — {@see \App\Services\TaskTimeBlockService::assertDuration()}
     *     refuses it — so the honest answer is that nothing fits.
     *
     * ⚠️ THE GAP'S OWN START IS ROUNDED UP ONTO THE STEP, and its end is not.
     * A meeting ending at 11:07 leaves a gap no block may begin at, exactly as
     * {@see \App\Services\Ai\TaskDayPlanPrompts::onStep()} says of the
     * menu it prints — that method is NOT called here because its floor is the
     * auto-plan's fifteen minutes and this one's is the service's five, and a
     * caller borrowing it would silently inherit a rule it never stated.
     *
     * ⚠️ AND THE LENGTH COMES BACK SNAPPED DOWN, never up. Rounding a cap
     * upwards would hand back a block that runs past the gap it was cut to fit.
     *
     * Pure: gaps and two numbers in, a start and a length out. No clock.
     *
     * @param array<int, array{0: int, 1: int}> $gaps {@see freeGaps()}, in
     *        clock order.
     * @param int $wantedMinutes How long the work still needs. Floored onto
     *        the step HERE, not by the caller (the caller hands over a raw
     *        remainder); a value below one step still books one.
     * @param int $stepMinutes The grid every start and length lands on —
     *        `TaskTimeBlockService::STEP_MINUTES`, passed in rather than read so
     *        this class keeps no dependency on the writer.
     * @return array{0: int, 1: int}|null A start minute and a length, or null
     *         when no gap holds even one step.
     */
    public static function firstFit(array $gaps, int $wantedMinutes, int $stepMinutes): ?array
    {
        $step = max(1, $stepMinutes);
        $wanted = max($step, (int) (floor($wantedMinutes / $step) * $step));

        $best = null;

        foreach ($gaps as $gap) {
            if (!is_array($gap) || !is_numeric($gap[0] ?? null) || !is_numeric($gap[1] ?? null)) {
                continue;
            }

            $start = (int) (ceil(((int) $gap[0]) / $step) * $step);
            $room = (int) (floor((((int) $gap[1]) - $start) / $step) * $step);

            if ($room < $step) {
                continue;
            }

            // Rule 1: the earliest gap that holds the whole thing, and we are
            // walking in clock order, so the first one found is that gap.
            if ($room >= $wanted) {
                return [$start, $wanted];
            }

            // Rule 2, still being decided: strictly greater, so a tie leaves
            // the EARLIER candidate standing.
            if ($best === null || $room > $best[1]) {
                $best = [$start, $room];
            }
        }

        return $best;
    }

    /**
     * The week strip: one pill per day, with the load bar each draws.
     *
     * ⚠️ THE BARS MEASURE THE WORKING WINDOW, NOT THE WEEK'S BUSIEST DAY. They
     * were relative to `peak`, which reads well in a design doc and is a lie on
     * a real week: one thirty-minute block on Monday and nothing else drew
     * Monday at 100%, and a week where every day was crushed drew exactly the
     * same seven bars as a week where every day was quiet. A strip whose bars
     * cannot distinguish those two is answering the only question it is there
     * for with a shrug. Against the window the bar means one thing — how much
     * of a working day is spoken for — and it means it on every week.
     *
     * ⚠️ CAPPED AT 100, AND `over` CARRIES WHAT THE CAP SWALLOWED. A bar cannot
     * be 140% long; a pill CAN say that the day is past its means, and the head
     * says the same thing about the day on screen with the same arithmetic one
     * level down.
     *
     * ⚠️ `peak` IS STILL PUBLISHED and is still the week's busiest total. It is
     * no longer what anything is drawn against — nothing in the browser reads
     * it — but it is a true fact about the answer and cheap to keep.
     *
     * @param array<int, string> $days `Y-m-d`, as {@see daysOf()} answers.
     * @param array<string, int> $planned Minutes of blocks, keyed `Y-m-d`.
     * @param array<string, int> $meetings Minutes of timed meetings, keyed
     *        `Y-m-d` — {@see meetingMinutes()}.
     * @param string $shownYmd The day the canvas is drawing.
     * @param string $todayYmd The caller's today.
     * @param int $holdsMinutes How long this reader's working day is — the
     *        window's end minus its start. Passed in rather than taken off this
     *        class's own constants, so a part-timer's bars are measured against
     *        a part-timer's day; zero or less means "no window to measure
     *        against", and every bar is then drawn empty rather than full.
     * @param array<string, int> $claimed Merged minutes claimed, keyed `Y-m-d`
     *        — {@see claimedMinutes()} per day. Where a day has one, `over`
     *        reads it rather than the sum.
     * @return array{days: array<int, array{day: string, planned: int,
     *         meetings: int, total: int, load: int, over: bool, isShown: bool,
     *         isToday: bool, isPast: bool}>, peak: int} `load` is a PERCENTAGE,
     *         0..100 — a whole number, because it is written straight into a CSS
     *         length and a float there is a rounding argument between the server
     *         and the browser for no gain.
     */
    public static function strip(
        array $days,
        array $planned,
        array $meetings,
        string $shownYmd,
        string $todayYmd,
        int $holdsMinutes,
        array $claimed = []
    ): array {
        $rows = [];
        $peak = 0;
        $holds = max(0, $holdsMinutes);

        foreach ($days as $day) {
            $total = (int) ($planned[$day] ?? 0) + (int) ($meetings[$day] ?? 0);
            $peak = max($peak, $total);
        }

        foreach ($days as $day) {
            $dayPlanned = (int) ($planned[$day] ?? 0);
            $dayMeetings = (int) ($meetings[$day] ?? 0);
            $total = $dayPlanned + $dayMeetings;

            $rows[] = [
                'day' => $day,
                'planned' => $dayPlanned,
                'meetings' => $dayMeetings,
                'total' => $total,
                // ⚠️ ZERO WHERE THERE IS NO WINDOW, not 100. With nothing to be
                // measured against, a full bar on every day is the strip lying
                // in the most confident way available to it.
                'load' => $holds > 0 ? min(100, (int) round(($total / $holds) * 100)) : 0,
                // ⚠️ THE MERGED CLAIM WHERE THE CALLER HAS ONE, the sum where
                // not. Plan's head hands in every day's spans merged (blocks,
                // meetings and booked tasks), so an hour planned inside a call
                // is one hour on every pill, as it is in the head. A caller
                // with totals alone gets the sum, which can only over-report.
                'over' => $holds > 0 && ($claimed[$day] ?? $total) > $holds,
                'isShown' => $day === $shownYmd,
                'isToday' => $day === $todayYmd,
                // ⚠️ A FACT, NOT A DECISION. The planner hides these by
                // default — planning is forward-facing, and a Monday that is
                // over is not something a Thursday morning can act on — but
                // WHETHER they are hidden is the template's call, because it
                // also depends on which day is on screen. This says only that
                // the day is behind us.
                //
                // ⚠️ STRING COMPARISON ON `Y-m-d`, the same one the two lines
                // above make. The format sorts lexicographically, both sides
                // are normalised by the callers, and a Carbon round trip here
                // would be seven parses to answer a question `<` already has.
                'isPast' => $day < $todayYmd,
            ];
        }

        return ['days' => $rows, 'peak' => $peak];
    }

    /**
     * The timed tasks that are booked time, as stretches of their day.
     *
     * ⚠️ THE ONE PHP COPY OF THE RULE (owner, 2026-09-29) — the head, the strip,
     * next-free-slot and the AI day all read it; `bookedSpans()` in
     * `packages/core/view/plan.ts` is its twin. A timed task is booked only
     * while it is open AND has a duration: a bare due time is a deadline, a
     * moment and not a stretch. And a task with a block of its own that day is
     * booked by the block alone — the due time is then just its deadline,
     * wherever the two sit.
     *
     * @param iterable<int, object> $tasks Rows carrying `id`, `due_date`,
     *        `due_time`, `duration_minutes` and `completed_at`.
     * @param array<string, true> $planned `Y-m-d|taskId` for every task with
     *        a block of its own on that day.
     * @return array<int, array{day: string, span: array{0: int, 1: int}}>
     */
    public static function bookedTasks(iterable $tasks, array $planned): array
    {
        $spans = [];

        foreach ($tasks as $task) {
            $day = $task->due_date?->format('Y-m-d');
            $start = DayAgenda::minutesOf(CalendarChip::clockTime($task->due_time));
            $minutes = (int) $task->duration_minutes;

            if ($day === null || $start === null || $minutes <= 0 || $task->completed_at !== null || isset($planned[$day . '|' . $task->id])) {
                continue;
            }

            $spans[] = ['day' => $day, 'span' => [$start, $start + DayAgenda::lengthOf($minutes, $start)]];
        }

        return $spans;
    }

    /**
     * Overlapping stretches folded into the smallest set that covers them.
     *
     * ⚠️ TOUCHING IS NOT OVERLAPPING for a lane, and IS for a total: 09:00–10:00
     * and 10:00–11:00 are two hours of claimed day however they are drawn, so
     * `>=` merges them here where {@see DayAgenda::lanes()} deliberately does
     * not. The two answer different questions about the same pair.
     *
     * @param array<int, array{0: int, 1: int}> $spans
     * @return array<int, array{0: int, 1: int}> Sorted, disjoint.
     */
    private static function merged(array $spans): array
    {
        if ($spans === []) {
            return [];
        }

        usort($spans, static fn (array $a, array $b): int => $a[0] <=> $b[0]);

        $merged = [];
        $current = $spans[0];

        foreach (array_slice($spans, 1) as $span) {
            if ($span[0] <= $current[1]) {
                $current[1] = max($current[1], $span[1]);

                continue;
            }

            $merged[] = $current;
            $current = $span;
        }

        $merged[] = $current;

        return $merged;
    }

    /**
     * A `Y-m-d` as a date, or null when it is not one.
     *
     * ⚠️ ROUND-TRIP, THE CalendarWindow RULE — see {@see mondayOf()}.
     *
     * @param string $ymd
     * @return DateTimeImmutable|null
     */
    private static function parse(string $ymd): ?DateTimeImmutable
    {
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $ymd);

        return $parsed !== false && $parsed->format('Y-m-d') === $ymd ? $parsed : null;
    }
}
