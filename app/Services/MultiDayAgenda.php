<?php

namespace App\Services;

use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * A short run of days against one clock — three by default, and the reader sets
 * how many.
 *
 * ⚠️ IT IS {@see DayAgenda} N TIMES, AND THE JOIN IS THE WHOLE POINT. Every
 * decision about ONE day — what is all-day and what is timed, how long a block
 * with no stated length is drawn, which overlapping blocks share an hour and in
 * what lane — is already made, tested and drawn by that class, and a second
 * copy of any of it here would be a second answer to a question the product has
 * one of. What this adds is the four facts that cannot be a day's, because the
 * columns are drawn against ONE ruler:
 *
 *  - the hours are one list, not one per column;
 *  - the two folds are one pair, so unfolding the evening unfolds it for the
 *    whole window — independent folds would draw grids of different heights
 *    side by side, and a block's offset is measured from the top of the grid;
 *  - therefore a band is open when ANY day wants it open, never when the day
 *    that happens to be first does;
 *  - and the strip that says how much is folded away counts the WHOLE WINDOW,
 *    because it is one strip.
 *
 * ⚠️ WHICH IS ALSO WHY `windowStart` IS COMPUTED HERE AND NOT TAKEN FROM A DAY.
 * A day's own answer is about its own fold; here the origin every column
 * measures from is the shared one, and taking the first column's would put a
 * later day's eight o'clock meeting at a negative offset on the one window
 * whose first day is empty.
 *
 * ⚠️ AND `nowMinutes` IS TODAY'S ALONE. {@see DayAgenda::forDay()} already
 * refuses to unfold a band because it is eleven at night on a day the reader is
 * not looking at; this inherits that day by day, so a window in the past
 * unfolds for what is IN it and for nothing else.
 *
 * Pure: chips in, chips out, placed. No container, no database, no request.
 *
 * @package App\Services
 */
final class MultiDayAgenda
{
    /**
     * Lay a week of chips out against one clock.
     *
     * @param array<int, Carbon> $days The dates on screen, in the order they are
     *        drawn. ANY NUMBER IS ACCEPTED and the class has no opinion about
     *        which: three is the product's default, the reader may ask for
     *        anything between {@see CalendarWindow::MIN_SPAN} and
     *        {@see CalendarWindow::MAX_SPAN}, and that clamp belongs to the
     *        window rather than to the layout.
     * @param array<string, array<int, array<string, mixed>>> $byDate The
     *        window's chips, keyed `Y-m-d`, exactly as the calendar's own map.
     * @param CarbonInterface $now The reader's own clock, from
     *        {@see \App\Contracts\HostClock::nowFor()} — third, ahead of the two
     *        optional arguments, for the reason {@see DayAgenda::forWindow()}
     *        gives. This class used to read `Carbon::now()` here and so did the
     *        template under it, which was two answers to a question the product
     *        has one of, both of them the server's rather than the reader's.
     * @param array<string, array<int, array<string, mixed>>> $covering The
     *        bars, by every day they cross — merged into each day's band the
     *        way {@see DayAgenda::forWindow()} merges them into one day's.
     * @param array{firstHour?: int, lastHour?: int}|null $window The reader's
     *        own working window, or null for the product's own day. An ARRAY for
     *        the reason {@see DayAgenda::forWindow()} gives.
     * @return array{
     *     days: array<int, array{
     *         key: string,
     *         date: Carbon,
     *         isToday: bool,
     *         allDay: array<int, array<string, mixed>>,
     *         timed: array<int, array<string, mixed>>,
     *         count: int
     *     }>,
     *     hours: array<int, array{hour: int, label: string, band: string}>,
     *     earlyOpen: bool,
     *     lateOpen: bool,
     *     earlyCount: int,
     *     lateCount: int,
     *     windowStart: int,
     *     earlyMinutes: int,
     *     lateMinutes: int,
     *     firstHour: int,
     *     lastHour: int,
     *     count: int,
     *     nowMinutes: int,
     *     bandRows: int
     * }
     */
    public static function forDays(
        array $days,
        array $byDate,
        CarbonInterface $now,
        array $covering = [],
        ?array $window = null,
        string $clock = '24h'
    ): array {
        $firstHour = $window['firstHour'] ?? null;
        $lastHour = $window['lastHour'] ?? null;

        $today = $now->format('Y-m-d');

        $columns = [];
        $earlyOpen = false;
        $lateOpen = false;
        $earlyCount = 0;
        $lateCount = 0;
        $count = 0;
        $bandRows = 0;

        // ⚠️ THE RULER IS TAKEN FROM THE LAST DAY LAID OUT, and it does not
        // matter which: `hours` is a function of the window alone — the same
        // twenty-four rows with the same band on each — so every day's copy is
        // identical. Stated rather than left to the reader to check, because
        // "any of them" is only true while that stays so.
        $hours = [];
        $earlyMinutes = 0;
        $lateMinutes = 0;
        $resolvedFirst = DayAgenda::DEFAULT_FIRST_HOUR;
        $resolvedLast = DayAgenda::DEFAULT_LAST_HOUR;

        foreach ($days as $date) {
            $key = $date->format('Y-m-d');

            $agenda = DayAgenda::forDay(
                CalendarSpans::onDay($byDate[$key] ?? [], $covering[$key] ?? []),
                $date,
                $now,
                $firstHour,
                $lastHour,
                $clock
            );

            $columns[] = [
                'key' => $key,
                'date' => $date,
                'isToday' => $key === $today,
                'allDay' => $agenda['allDay'],
                'timed' => $agenda['timed'],
                'count' => $agenda['count'],
            ];

            $earlyOpen = $earlyOpen || $agenda['earlyOpen'];
            $lateOpen = $lateOpen || $agenda['lateOpen'];
            $earlyCount += $agenda['earlyCount'];
            $lateCount += $agenda['lateCount'];
            $count += $agenda['count'];
            $bandRows = max($bandRows, count($agenda['allDay']));

            $hours = $agenda['hours'];
            $earlyMinutes = $agenda['earlyMinutes'];
            $lateMinutes = $agenda['lateMinutes'];
            $resolvedFirst = $agenda['firstHour'];
            $resolvedLast = $agenda['lastHour'];
        }

        // ⚠️ A WINDOW WITH NO DAYS IN IT STILL HAS A CLOCK. Nothing on screen
        // can ask for one — the span is clamped to at least two — but a caller
        // passing an empty list would otherwise get a ruler with no rows and a
        // template drawing an agenda with no hours: a blank page rather than an
        // empty window. One layout of nothing answers it, at the price of one
        // call.
        if ($columns === []) {
            // ⚠️ `from()`, NOT `forDay()`, so still no clock: a window with no
            // days in it has no day that could be today.
            $empty = DayAgenda::from([], null, $firstHour, $lastHour, $clock);

            $hours = $empty['hours'];
            $earlyMinutes = $empty['earlyMinutes'];
            $lateMinutes = $empty['lateMinutes'];
            $resolvedFirst = $empty['firstHour'];
            $resolvedLast = $empty['lastHour'];
        }

        return [
            'days' => $columns,
            'hours' => $hours,
            'earlyOpen' => $earlyOpen,
            'lateOpen' => $lateOpen,
            'earlyCount' => $earlyCount,
            'lateCount' => $lateCount,
            // ⚠️ THE SHARED ORIGIN. Every column measures its blocks from this
            // one number, which is what makes the seven grids one grid.
            'windowStart' => $earlyOpen ? 0 : $earlyMinutes,
            'earlyMinutes' => $earlyMinutes,
            'lateMinutes' => $lateMinutes,
            'firstHour' => $resolvedFirst,
            'lastHour' => $resolvedLast,
            'count' => $count,
            // ⚠️ THE READER'S CLOCK, FOR THE ONE COLUMN THAT IS TODAY. The
            // template drew this line from a `Carbon::now()` of its own, which
            // is how the "now" line and the column it is drawn in came to be
            // answered by two different clocks.
            'nowMinutes' => ($now->hour * 60) + $now->minute,
            // ⚠️ THE TALLEST BAND, so the stylesheet can size the row once for
            // the whole window rather than let one busy day decide it. The cap
            // and the scroll are the stylesheet's; this is what it caps.
            'bandRows' => $bandRows,
        ];
    }

    /**
     * Recount surviving chips per day and across the shared fold strips.
     * Keep the original layout and open state: the reader's clock can also
     * open a fold, independently of its task count.
     *
     * @param array<string, mixed> $multiDayAgenda
     * @return array<string, mixed>
     */
    public static function recountDays(array $multiDayAgenda): array
    {
        $days = is_array($multiDayAgenda['days'] ?? null) ? $multiDayAgenda['days'] : [];

        $multiDayAgenda['count'] = 0;
        $multiDayAgenda['earlyCount'] = 0;
        $multiDayAgenda['lateCount'] = 0;

        foreach ($days as $index => $day) {
            $counts = DayAgenda::recount([
                ...$day,
                'firstHour' => $multiDayAgenda['firstHour'] ?? null,
                'lastHour' => $multiDayAgenda['lastHour'] ?? null,
            ]);
            $days[$index]['count'] = $counts['count'];
            foreach (['count', 'earlyCount', 'lateCount'] as $key) {
                $multiDayAgenda[$key] += $counts[$key];
            }
        }

        $multiDayAgenda['days'] = $days;

        return $multiDayAgenda;
    }

    /**
     * The clock for the window on screen, or null when it is not a multi-day one.
     *
     * ⚠️ THE MIRROR OF {@see DayAgenda::forWindow()}, and it exists for the same
     * reason: the screens that draw a calendar each resolve a
     * {@see CalendarWindow} and a `$byDate` map, and without this each would
     * carry the same "is it the multi-day mode, which days, are the bars
     * merged" decision — in the template, where a controller test cannot reach
     * it.
     *
     * @param CalendarWindow $calendar
     * @param array<string, array<int, array<string, mixed>>> $byDate
     * @param CarbonInterface $now The reader's own clock. {@see forDays()}.
     * @param array<string, array<int, array<string, mixed>>> $covering
     * @param array{firstHour?: int, lastHour?: int}|null $window
     * @return array<string, mixed>|null
     */
    public static function forWindow(
        CalendarWindow $calendar,
        array $byDate,
        CarbonInterface $now,
        array $covering = [],
        ?array $window = null,
        string $clock = '24h'
    ): ?array {
        if (!$calendar->isDays()) {
            return null;
        }

        return self::forDays($calendar->days(), $byDate, $now, $covering, $window, $clock);
    }
}
