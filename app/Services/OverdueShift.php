<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * Moving a whole backlog forward without flattening it.
 *
 * ⚠️ THE OBVIOUS ANSWER IS THE WRONG ONE. "Reschedule everything overdue" read
 * as "put it all on today" would take a backlog that still holds information —
 * this slipped three weeks ago, that one yesterday — and destroy it, leaving
 * eleven tasks due the same afternoon and no way to tell which was urgent
 * first. The order is the only ranking a late list has.
 *
 * ⚠️ SO THE GAPS ARE KEPT AND THE WHOLE RUN IS SLID. The oldest task lands on
 * the day the reader picks; every other task lands that many days later than
 * the oldest as it originally was. Due 10, 7 and 5 days ago, started at today:
 * today, today+3, today+5. Two tasks that were due the same day still are.
 *
 * ⚠️ WHICH MEANS THE SPAN IS PRESERVED, NOT COMPRESSED. A backlog stretching
 * back six weeks comes out stretching six weeks FORWARD, which is honest — it
 * is the same amount of work — and is why the control says what the last date
 * will be before it is pressed. A reader who wants it all on Monday has "Today"
 * on every row's own picker.
 *
 * Pure: dates in, dates out, no container and no database. Every rule above is
 * pinned in tests/Unit/Tasks/OverdueShiftTest.php.
 *
 * @package App\Services
 */
class OverdueShift
{
    /**
     * Where each task lands, keyed by id.
     *
     * ⚠️ THE ANCHOR IS THE EARLIEST DUE DATE, not the first row of whatever
     * order the caller happened to fetch in. Sorting is not this method's job
     * and relying on it would make the answer depend on a query's ORDER BY.
     *
     * ⚠️ AND A TASK ALREADY ON OR AFTER THE START DAY IS LEFT ALONE. The set
     * handed in is "what is overdue", but the reader may pick a start far
     * enough ahead that some of it no longer needs moving — sliding those
     * backwards would be this control undoing work it was never asked about.
     *
     * @param array<int, string> $dueDates Task id => 'Y-m-d' it is due.
     * @param string $start 'Y-m-d' the oldest task should land on.
     * @return array<int, string> Task id => 'Y-m-d' it should land on. Only
     *         the tasks that actually move.
     */
    public static function plan(array $dueDates, string $start): array
    {
        $days = self::parseAll($dueDates);

        if ($days === []) {
            return [];
        }

        // ⚠️ COMPARED AS DATES, NEVER ROUND-TRIPPED THROUGH A TIMESTAMP. The
        // first version took min() of getTimestamp() and rebuilt the anchor
        // with createFromTimestamp(), which resolves in Carbon's DEFAULT
        // timezone rather than the one the day was parsed in — so the anchor
        // came back an hour or a day off whenever those two differed, and the
        // "already where it should be" check below then moved a task onto the
        // day it was already on. It only showed up when another test in the
        // same process had changed the default, which is the worst way for a
        // timezone bug to announce itself.
        $anchor = null;

        foreach ($days as $day) {
            if ($anchor === null || $day->lessThan($anchor)) {
                $anchor = $day;
            }
        }

        $from = Carbon::parse($start)->startOfDay();

        $plan = [];

        foreach ($days as $id => $day) {
            // ⚠️ `diffInDays` WITH ABSOLUTE OFF. The default returns a positive
            // number whichever way round the two dates are, so a task older
            // than the anchor — impossible here, but one line away from being
            // possible — would slide FORWARD instead of being the anchor.
            $landing = $from->copy()->addDays($anchor->diffInDays($day, false));

            // ⚠️ `isSameDay`, NOT `equalTo`. Both sides are start-of-day here,
            // but equalTo compares instants — so two midnights an hour apart in
            // different offsets read as different days and the task is written
            // back onto the date it already holds.
            if ($landing->isSameDay($day)) {
                continue;
            }

            $plan[$id] = $landing->format('Y-m-d');
        }

        return $plan;
    }

    /**
     * The last day the plan reaches, for a control that says so before it acts.
     *
     * @param array<int, string> $dueDates
     * @param string $start
     * @return string|null 'Y-m-d', or null when nothing would move.
     */
    public static function lastDay(array $dueDates, string $start): ?string
    {
        $plan = self::plan($dueDates, $start);

        return $plan === [] ? null : max($plan);
    }

    /**
     * The dates that parse, as days.
     *
     * ⚠️ AN UNPARSEABLE DATE IS DROPPED, NOT GUESSED AT. This runs over rows
     * read from a column that has held whatever four years of installers put
     * there; a task whose due date cannot be read is one this control must not
     * move, because it cannot say where to.
     *
     * @param array<int, string> $dueDates
     * @return array<int, Carbon>
     */
    private static function parseAll(array $dueDates): array
    {
        $days = [];

        foreach ($dueDates as $id => $due) {
            $due = trim((string) $due);

            if ($due === '') {
                continue;
            }

            try {
                $days[(int) $id] = Carbon::parse($due)->startOfDay();
            } catch (\Throwable $e) {
                continue;
            }
        }

        return $days;
    }
}
