<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * Which "when" a piece of work falls into, for My Tasks.
 *
 * A flat list sorted by date answers "what is next" and not "what is late",
 * which is the question somebody opens this page with. These five buckets are
 * the answer, and they are computed here rather than in the view so the
 * boundaries can be tested — every one of them is an off-by-one waiting to
 * happen.
 *
 * ⚠️ TODAY IS NOT OVERDUE. A task due today is due today: `Task::isOverdue()`
 * makes the same distinction, and getting it wrong turns every morning into a
 * page of red.
 *
 * Pure: two dates in, a string out. No container, no database.
 *
 * @package App\Services
 */
final class DueBucket
{
    public const OVERDUE = 'overdue';
    public const TODAY = 'today';
    public const SOON = 'soon';
    public const LATER = 'later';
    public const UNDATED = 'undated';

    /**
     * Reading order. Late first, because that is what the page is for; undated
     * last, because it is the pile nobody has decided about yet.
     */
    public const ORDER = [self::OVERDUE, self::TODAY, self::SOON, self::LATER, self::UNDATED];

    /**
     * How far ahead "soon" reaches, in days after today.
     */
    public const SOON_DAYS = 7;

    /**
     * ⚠️ `$today` IS REQUIRED, AND IT USED TO DEFAULT TO `Carbon::now()` — the
     * PROCESS clock. "Overdue" and "today" are questions about whoever is
     * reading the bucket, so a caller that forgot to pass a day used to get a
     * bucket back anyway, cut against the server's midnight instead of the
     * reader's — the exact shape of bug dev-docs/2026-09-02-pijuapp-time-zones.md
     * catalogues. Every caller now either threads the day it already holds or,
     * for a leaf with genuinely no reader in scope, asks {@see \readerToday()}.
     *
     * @param string|null $dueDate A 'Y-m-d' date, or null.
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else. Any zone, any hour; both are discarded.
     * @return string One of the constants above.
     */
    public static function for(?string $dueDate, Carbon $today): string
    {
        if ($dueDate === null || trim($dueDate) === '') {
            return self::UNDATED;
        }

        $day = substr(trim($dueDate), 0, 10);

        try {
            // Y-m-d only, and the leading '!' zeroes the time — a due date is a
            // day, and comparing it against a timestamp makes "today" mean
            // "earlier today" for half of them.
            $due = Carbon::createFromFormat('!Y-m-d', $day);
        } catch (\Throwable $e) {
            // A date this code cannot read is not a date to sort by.
            return self::UNDATED;
        }

        // ⚠️ Round-tripped, because Carbon ROLLS OVER rather than refusing:
        // '2026-13-45' parses happily into February 2027 and would be filed
        // under "later" as though somebody meant it. The same trap CalendarMonth
        // documents against itself.
        if ($due === false || $due->format('Y-m-d') !== $day) {
            return self::UNDATED;
        }

        // ⚠️ THE READER'S DAY IS REDUCED TO A BARE CALENDAR DATE HERE, and put
        // back through the SAME '!Y-m-d' the due date just went through, so the
        // two sides of every comparison below are the same KIND of thing.
        // `startOfDay()` was what stood here, and it was only ever right while
        // `$today` was UTC-naive: once callers began threading a real reader
        // midnight, a Rome midnight was an INSTANT two hours before the naive
        // midnight `createFromFormat()` builds, `equalTo()` stopped matching,
        // and TODAY became unreachable for every reader with an offset — red
        // "overdue" all morning in New York, "soon" in Rome, on a production
        // `PIJU_TIMEZONE=Europe/Rome` where nobody has a zero offset.
        //
        // ⚠️ AND IT IS THIS DIRECTION, NEVER THE OTHER. `due_date` is a `date`
        // column and a calendar date has no zone: converting it into the
        // reader's would move a task due on the 3rd to the 2nd for everybody
        // west of them. The rule is the COLUMN — `timestamptz` yes, `date`
        // NEVER — dev-docs/2026-09-02-pijuapp-time-zones.md. The only thing
        // taken from `$today` is WHICH DAY the reader is on, which is the whole
        // of the question being asked.
        $today = Carbon::createFromFormat('!Y-m-d', $today->format('Y-m-d'));

        if ($due->lt($today)) {
            return self::OVERDUE;
        }

        if ($due->equalTo($today)) {
            return self::TODAY;
        }

        return $due->lte($today->copy()->addDays(self::SOON_DAYS)) ? self::SOON : self::LATER;
    }

    /**
     * Bucket a lane's rows, keeping reading order and dropping empty buckets.
     *
     * An empty bucket is not rendered: a heading with nothing under it says
     * only that the concept exists.
     *
     * ⚠️ `$today` IS REQUIRED — {@see for()}'s own note, which this delegates
     * to for every row.
     *
     * @param array<int, array<string, mixed>> $items Each may carry 'due_date'.
     * @param Carbon $today The reader's own today. Passed through untouched —
     *        {@see for()} is where it is reduced to a calendar day, once per
     *        row and identically every time.
     * @return array<string, array<int, array<string, mixed>>>
     */
    public static function group(array $items, Carbon $today): array
    {
        $buckets = [];

        foreach ($items as $item) {
            $buckets[self::for($item['due_date'] ?? null, $today)][] = $item;
        }

        $ordered = [];

        foreach (self::ORDER as $key) {
            if (!empty($buckets[$key])) {
                $ordered[$key] = $buckets[$key];
            }
        }

        return $ordered;
    }
}
