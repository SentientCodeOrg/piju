<?php

namespace App\Services;

/**
 * How many buckets in a row a goal has been met.
 *
 * ⚠️ PURE, AND THAT IS THE POINT OF IT BEING ITS OWN CLASS. No container, no
 * clock, no database: it is handed a map of bucket => how many tasks were
 * finished in it, a goal, and which bucket is the current one, and it answers
 * with arithmetic. Every rule below is therefore pinned by a unit test that
 * boots nothing — which is where the rules that are easy to get subtly wrong
 * (the day still in progress, a goal of nought, a gap of exactly one) belong.
 *
 * ⚠️ IT KNOWS NOTHING ABOUT DAYS OR WEEKS. The caller buckets — `Y-m-d` per
 * day, or the `Y-m-d` a week starts on — and passes the step between two
 * adjacent buckets. That is what keeps the week's first day out of here: which
 * day a week begins on is a locale question Carbon already answers, and a
 * second answer to it living in this class is how the two come to disagree.
 *
 * ⚠️ THE CURRENT BUCKET CANNOT BREAK A STREAK. A day is not over at the moment
 * somebody looks at it — telling a reader at 09:00 that their thirty-day run
 * ended because they have not finished five tasks yet would be wrong for the
 * rest of the day, every day. So an unmet current bucket is SKIPPED, not
 * counted as a miss, and the run is measured from the one before it. It is the
 * same rule Todoist's streak follows, and the same rule anybody expects.
 *
 * ⚠️ AND SOME READERS MAY BUY A FEW BLANK BUCKETS. `$grace` forgives up to that
 * many unmet buckets in any {@see GRACE_WINDOW} consecutive ones, so somebody
 * who works four days a week keeps a run that seven-days-a-week arithmetic
 * takes away from them every weekend. It is off by default and the whole
 * feature is one reader's own setting about their own screen.
 *
 * ⚠️ A FORGIVEN BUCKET KEEPS THE RUN ALIVE AND ADDS NOTHING TO IT. "Eleven
 * days" means eleven days the goal was actually met; the span they sit in may
 * be longer. Counting a blank day as a day the goal was met would be a lie the
 * feature does not need to tell — grace exists so the run SURVIVES a gap, not
 * so the gap counts as work. It is also what makes `$grace = 0` identical to
 * the arithmetic that shipped before grace existed.
 *
 * @package App\Services
 */
final class TaskStreak
{
    /** Days between two adjacent buckets, per bucket size. */
    public const STEP_DAY = 1;
    public const STEP_WEEK = 7;

    /**
     * How many consecutive buckets the grace allowance is measured over.
     *
     * ⚠️ SEVEN BUCKETS, NOT SEVEN DAYS. On the daily streak they are the same
     * thing, which is the case this exists for — "two days a week" is what the
     * setting says and what the reader means. Nothing calls it with a weekly
     * bucket: a grace WEEK is not a thing anybody asked for, and the caller
     * passes nought there rather than this class inventing a rule for it.
     *
     * ⚠️ AND IT IS THE CEILING ON GRACE ITSELF. A grace equal to the window
     * would forgive every bucket, and the walk backwards would never find one
     * it had to stop at — an unbounded loop through a history that does not
     * exist. {@see measure()} clamps below it for that reason and not for
     * taste; the reader-facing ceiling is lower again and lives in TaskGoals.
     */
    public const GRACE_WINDOW = 7;

    /**
     * The run ending now, the longest run ever, and how often the goal was met.
     *
     * @param array<string, int> $counts bucket key (`Y-m-d`) => tasks finished
     *        in it. Buckets with nothing in them may be absent; a zero is the
     *        same answer as an absence.
     * @param int $goal How many make a bucket count. Clamped to at least 1 —
     *        see {@see TaskGoals::clamp()} for why a goal of nought is refused
     *        rather than honoured.
     * @param string $current The bucket the reader is standing in, `Y-m-d`.
     * @param int $stepDays Days between adjacent buckets: 1 or 7.
     * @param int $grace Unmet buckets forgiven in any {@see GRACE_WINDOW}
     *        consecutive ones. Nought is the behaviour that shipped first.
     * @return array{current: int, longest: int, met: int, current_met: bool}
     */
    public static function measure(array $counts, int $goal, string $current, int $stepDays, int $grace = 0): array
    {
        $goal = max(1, $goal);
        $stepDays = max(1, $stepDays);
        $grace = max(0, min(self::GRACE_WINDOW - 1, $grace));

        $met = [];

        foreach ($counts as $bucket => $count) {
            if ((int) $count >= $goal) {
                $met[(string) $bucket] = true;
            }
        }

        return [
            'current' => self::runEndingAt($met, $current, $stepDays, $grace),
            'longest' => self::longestRun($met, $stepDays, $grace),
            // ⚠️ GRACE NEVER TOUCHES THIS. It counts buckets where the goal was
            // MET, and it is what the `goal_days` badge family is measured on.
            // A forgiven bucket is one nothing happened in; counting it here
            // would earn a badge for the days somebody did not work.
            'met' => count($met),
            'current_met' => isset($met[$current]),
        ];
    }

    /**
     * The run of met buckets ending at, or immediately before, this one.
     *
     * ⚠️ AN UNMET CURRENT BUCKET IS SKIPPED ONCE AND ONLY ONCE, AND IT IS FREE.
     * Skipping it again at the next step would mean a streak that survives any
     * number of missed buckets, which is not a streak. And charging it to the
     * grace allowance would spend, every morning, an allowance meant for days
     * that are over — by lunchtime the reader would have one fewer than they
     * set. So the walk starts one bucket back and pays from there.
     *
     * ⚠️ THIS RUN MAY END ON A FORGIVEN BUCKET, unlike {@see longestRun()}'s.
     * "Is my streak alive right now" is precisely the question a blank
     * yesterday puts, and a rule that only forgave gaps in the middle of a run
     * would withhold grace at the one moment the reader needs it.
     *
     * ⚠️ WHICH MAKES IT CONSERVATIVE, NEVER GENEROUS. Grace spent on a trailing
     * gap is grace unavailable further back, so this can answer with a shorter
     * run than the longest interval containing today would. Short is the safe
     * direction: it never claims a streak the history does not hold.
     *
     * @param array<string, bool> $met
     * @param string $current
     * @param int $stepDays
     * @param int $grace
     * @return int
     */
    private static function runEndingAt(array $met, string $current, int $stepDays, int $grace): int
    {
        $bucket = isset($met[$current]) ? $current : self::shift($current, -$stepDays);

        $run = 0;
        $position = 0;
        $forgiven = [];

        while (true) {
            if (isset($met[$bucket])) {
                $run++;
            } elseif (self::mayForgive($forgiven, $position, $grace)) {
                $forgiven[] = $position;
            } else {
                break;
            }

            $back = self::shift($bucket, -$stepDays);

            // ⚠️ A STEP THAT DID NOT MOVE ENDS THE WALK. `shift()` answers with
            // the bucket it was given when the date will not parse, and this
            // loop has no other terminator once grace is forgiving misses.
            if ($back >= $bucket) {
                break;
            }

            $bucket = $back;
            $position++;
        }

        return $run;
    }

    /**
     * The longest run of met buckets anywhere in the history.
     *
     * ⚠️ IT COUNTS EVERY RUN, INCLUDING THE ONE STILL GOING. "Longest" that
     * excluded the present would show a reader on the best run of their life a
     * smaller number than the one beside it.
     *
     * ⚠️ IT WALKS EVERY BUCKET, NOT ONLY THE MET ONES. Adjacency between met
     * keys was enough to find a run when any gap ended one; a forgiven gap is a
     * gap the run walks THROUGH, so the blanks have to be visited to be counted
     * against the allowance. The range is bounded by the reader's own history
     * — first met bucket to last — and is a few hundred steps at most.
     *
     * ⚠️ AND A RUN HERE ENDS ON A MET BUCKET, always: `$longest` is only ever
     * taken on one. A past run reported as longer than the met buckets it holds
     * would be a claim about a fortnight that the fortnight does not support.
     *
     * @param array<string, bool> $met
     * @param int $stepDays
     * @param int $grace
     * @return int
     */
    private static function longestRun(array $met, int $stepDays, int $grace): int
    {
        $buckets = array_keys($met);

        if ($buckets === []) {
            return 0;
        }

        sort($buckets);
        $last = (string) $buckets[count($buckets) - 1];
        $bucket = (string) $buckets[0];

        $longest = 0;
        $run = 0;
        $position = 0;
        $forgiven = [];

        // `Y-m-d` compares chronologically as a string, which is the whole
        // reason the buckets are that format and not a timestamp.
        while ($bucket <= $last) {
            if (isset($met[$bucket])) {
                $run++;
                $longest = max($longest, $run);
            } elseif ($run > 0 && self::mayForgive($forgiven, $position, $grace)) {
                $forgiven[] = $position;
            } else {
                // Out of allowance, or never in a run to begin with. The next
                // met bucket starts a fresh one with a fresh allowance.
                $run = 0;
                $forgiven = [];
            }

            $forward = self::shift($bucket, $stepDays);

            if ($forward <= $bucket) {
                break;
            }

            $bucket = $forward;
            $position++;
        }

        return $longest;
    }

    /**
     * Whether one more unmet bucket may be forgiven at this position.
     *
     * ⚠️ THE WINDOW LOOKS AT WHAT THE WALK HAS ALREADY SEEN, and that is enough
     * to hold the rule everywhere. Every window of {@see GRACE_WINDOW} buckets
     * is judged at its LAST forgiven member: when that one was allowed, every
     * other forgiven bucket in the window was already behind it and inside the
     * span this counts. So "no more than `$grace` in any seven" holds without
     * the walk ever looking ahead — which is what lets the run measured
     * backwards from today and the run measured forwards through the history
     * agree on the same stretch of days.
     *
     * @param array<int, int> $forgiven Positions already forgiven in this run.
     * @param int $position The position now being judged.
     * @param int $grace
     * @return bool
     */
    private static function mayForgive(array $forgiven, int $position, int $grace): bool
    {
        if ($grace < 1) {
            return false;
        }

        $recent = 0;

        foreach ($forgiven as $at) {
            if ($at > $position - self::GRACE_WINDOW) {
                $recent++;
            }
        }

        return $recent < $grace;
    }

    /**
     * One bucket key, moved by whole buckets.
     *
     * ⚠️ NOON, NOT MIDNIGHT. `strtotime('2026-03-29 +1 day')` crosses the hour
     * Europe/Rome loses to summer time and can land back on the same date;
     * anchoring the arithmetic in the middle of the day puts every step an
     * unambiguous 24 hours away from a DST edge. The time is thrown away again
     * by the format, so nothing but the boundary case can see it.
     *
     * @param string $bucket `Y-m-d`
     * @param int $days
     * @return string `Y-m-d`
     */
    private static function shift(string $bucket, int $days): string
    {
        $at = strtotime($bucket . ' 12:00:00');

        if ($at === false) {
            return $bucket;
        }

        return date('Y-m-d', $at + ($days * 86400));
    }
}
