<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * A year of work as twelve small month grids, each day tinted by how much is
 * due on it.
 *
 * ⚠️ A YEAR CANNOT DRAW CHIPS AND MUST NOT PRETEND TO. Three hundred and
 * sixty-five cells across a screen give a day about twenty pixels — a width in
 * which a task's title is one character and an ellipsis, which the month grid
 * already discovered for itself at 46px (see tasks.css, `.tasks-calendar.is-
 * month` under 640px). So the year answers the only question that fits: HOW
 * MUCH, as one of four bands, with the day itself a link to its agenda.
 *
 * ⚠️ AND IT COUNTS THE DAYS A BAR CROSSES, not the day it ends. A fortnight of
 * work is a fortnight of load; drawn on the 14th alone it would leave thirteen
 * days looking free that are not. This is the same fact {@see CalendarSpans}
 * calls `covering`, computed here instead because that class packs LANES —
 * arithmetic in rows of seven, over a contiguous grid — and a year is twelve
 * separate grids that each pad themselves.
 *
 * ⚠️ TASKS ONLY. Google and subscribed events join the month, the week and the
 * agenda because those windows draw them as chips somebody reads; a year would
 * have to fetch twelve months of them to move a tint one band, which is a read
 * across two tables for a shade. The controllers skip that fetch on this
 * window — see MyTasksController::mine().
 *
 * ⚠️ AND {@see self::build()}'S OWN COUNTS ARE A DELIBERATE EXCEPTION TO
 * `/mine`'s wire-response ceiling ({@see \App\Services\MineWire::PAGE_SIZE}).
 * `App\Services\MineWire::calendarProps()` walks every OTHER calendar
 * structure and drops a chip past that ceiling; it leaves this class's
 * output untouched, on purpose, and says why at that call site — in short,
 * a cell here carries an integer count and never a task id, so there is
 * nothing for the ceiling to orphan, and shrinking the count would only make
 * the busiest readers' year look emptier than it is.
 *
 * Pure — Carbon for the calendar arithmetic and the month names, and nothing
 * else. No container, no database, no request.
 *
 * @package App\Services
 */
final class CalendarYear
{
    /**
     * Where each tint band starts, quietest first.
     *
     * ⚠️ FOUR BANDS, AND THE FIRST IS "NOTHING". A scale with more steps than
     * this cannot be read back off a 20px square without a legend nobody
     * consults; a scale with fewer cannot tell a normal Tuesday from the day a
     * deadline lands. The numbers are the ones a person says out loud — one or
     * two things, a handful, more than a handful.
     *
     * @var array<int, int>
     */
    public const BANDS = [1, 3, 6];

    /**
     * The year, ready to draw.
     *
     * @param int $year The year on screen.
     * @param array<int, array<string, mixed>> $chips Every dated chip the
     *        screen would draw. {@see CalendarChip}.
     * @param string $today `Y-m-d`. Passed in rather than read from the clock,
     *        so a test can say which day is ringed.
     * @param int $firstDay Carbon's own day-of-week constant (0 Sunday .. 6
     *        Saturday), the same convention {@see CalendarWindow} takes.
     *        Defaults to Monday, today's behaviour (week-start-and-time-
     *        format plan, P3/D6).
     * @return array{
     *     headers: array<int, string>,
     *     months: array<int, array{key: string, name: string, cells: array<int, array<string, mixed>|null>}>,
     *     total: int,
     *     busiest: int,
     *     focus: string
     * } `headers` is the seven weekday initials, in this reader's own first
     *   day. `cells` is a month's grid in reading order: null for the padding
     *   before the 1st, a day otherwise. `total` is how much the year holds
     *   and `busiest` is the fullest single day, which is what the legend
     *   names. `focus` is the day that carries the grid's ONE tab stop.
     */
    public static function build(int $year, array $chips, string $today, int $firstDay = Carbon::MONDAY): array
    {
        $counts = self::counts($chips, $year);
        $months = [];

        for ($month = 1; $month <= 12; $month++) {
            $first = Carbon::create($year, $month, 1)->startOfDay();
            $cells = [];

            // ⚠️ THIS READER'S OWN FIRST DAY, not a fixed Monday — `dayOfWeek`
            // alone (0 for Sunday) would shift every grid for six days out of
            // seven whatever the reader chose, which is the kind of wrong
            // that looks right in June. The padding is measured from the
            // start of the 1st's own week, in the SAME convention.
            $padCount = $first->copy()->startOfWeek($firstDay)->diffInDays($first);

            for ($pad = 0; $pad < $padCount; $pad++) {
                $cells[] = null;
            }

            $cursor = $first->copy();

            while ((int) $cursor->month === $month) {
                $key = $cursor->format('Y-m-d');
                $count = $counts[$key] ?? 0;

                $cells[] = [
                    'day' => $cursor->day,
                    'key' => $key,
                    // ⚠️ THE READABLE DATE IS BUILT HERE, not in the template.
                    // A cell says nothing but a number, so the whole date has
                    // to be in the label a screen reader and a tooltip read —
                    // and formatting it in Blade would be 365 date calls in a
                    // loop that already has the answer in hand.
                    'label' => $cursor->format('d/m/Y'),
                    'count' => $count,
                    'level' => self::level($count),
                    'today' => $key === $today,
                ];

                $cursor->addDay();
            }

            $months[] = [
                'key' => $first->format('Y-m'),
                'name' => $first->translatedFormat('F'),
                'cells' => $cells,
            ];
        }

        return [
            'headers' => self::headers($firstDay),
            'months' => $months,
            'total' => array_sum($counts),
            'busiest' => $counts === [] ? 0 : max($counts),
            // ⚠️ WHERE THE ONE TAB STOP SITS. 365 focusable days is 365 presses
            // to get past the grid, so year-grid.js keeps a roving tabindex and
            // the arrows move it; this is the cell the server marks, and it is
            // today when today is in this year because that is the day somebody
            // arrowing away from wants to start at. A year they are not living
            // in has no such day and opens on its 1st of January.
            'focus' => substr($today, 0, 4) === sprintf('%04d', $year)
                ? $today
                : sprintf('%04d-01-01', $year),
        ];
    }

    /**
     * How much is due on each day of one year.
     *
     * ⚠️ CLIPPED TO THE YEAR, not merely filtered by it. Work running from
     * December into February is load on January, and a bar tested by its due
     * date alone would be dropped from the year it starts in and counted whole
     * in the one it ends in.
     *
     * @param array<int, array<string, mixed>> $chips
     * @param int $year
     * @return array<string, int> `Y-m-d` to a count, days with nothing omitted.
     */
    public static function counts(array $chips, int $year): array
    {
        $first = sprintf('%04d-01-01', $year);
        $last = sprintf('%04d-12-31', $year);
        $counts = [];

        foreach ($chips as $chip) {
            $due = self::date($chip['due'] ?? null);

            if ($due === null) {
                continue;
            }

            // ⚠️ THE SAME TEST THE GRID USES, borrowed rather than restated: a
            // chip the month draws as a bar and the year counted as one day
            // would be two answers to "what is this" on one screen's worth of
            // navigation.
            if (!CalendarSpans::isBar($chip)) {
                if ($due >= $first && $due <= $last) {
                    $counts[$due] = ($counts[$due] ?? 0) + 1;
                }

                continue;
            }

            $start = (string) self::date($chip['start'] ?? null);
            $from = max($start, $first);
            $to = min($due, $last);

            if ($from > $to) {
                continue;
            }

            // A bar clipped to a year is at most 366 steps, and only the bars
            // are walked at all.
            $cursor = Carbon::createFromFormat('!Y-m-d', $from);

            while ($cursor->format('Y-m-d') <= $to) {
                $key = $cursor->format('Y-m-d');
                $counts[$key] = ($counts[$key] ?? 0) + 1;
                $cursor->addDay();
            }
        }

        return $counts;
    }

    /**
     * Which tint band a count falls in: 0 for nothing, up to 3.
     *
     * @param int $count
     * @return int
     */
    public static function level(int $count): int
    {
        $level = 0;

        foreach (self::BANDS as $index => $floor) {
            if ($count >= $floor) {
                $level = $index + 1;
            }
        }

        return $level;
    }

    /**
     * The seven weekday initials a mini-month is headed with, in this
     * reader's own first day.
     *
     * ⚠️ `isoFormat('dd')` — the SHORTEST name the locale has, which is two
     * letters in English and Italian alike. `translatedFormat('D')` is three
     * ("Mon", "lun") and does not fit a column of a grid this size.
     *
     * @param int $firstDay Carbon's own day-of-week constant.
     * @return array<int, string>
     */
    private static function headers(int $firstDay): array
    {
        // ⚠️ A KNOWN WEEK, not `now()->startOfWeek()`. The names are the same
        // seven every week, and reading them off the clock makes a test that
        // passes on a Tuesday. 2024-01-01 is a Monday, so `startOfWeek()`
        // finds this reader's own first day from a fixed, known week.
        $monday = Carbon::createFromFormat('!Y-m-d', '2024-01-01')->startOfWeek($firstDay);
        $headers = [];

        for ($i = 0; $i < 7; $i++) {
            $headers[] = $monday->copy()->addDays($i)->isoFormat('dd');
        }

        return $headers;
    }

    /**
     * A `Y-m-d` string, or null for anything that is not one.
     *
     * The same rule {@see CalendarSpans::date()} keeps, restated because that
     * one is private and both classes are meant to stay pure.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function date($raw): ?string
    {
        if (!is_string($raw) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw) !== 1) {
            return null;
        }

        return $raw;
    }
}
