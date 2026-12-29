<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * The date range a timeline draws, and where each task's bar sits in it.
 *
 * Pure — dates in, integers out. No container, no database, no clock beyond the
 * `$today` that is passed in, so "what does a project spanning a leap year look
 * like" is a unit test rather than a screenshot.
 *
 * ⚠️ THE WINDOW IS COMPUTED FROM THE WORK, not navigated to. A Gantt exists to
 * answer "how does this all lay out", and a month-at-a-time view answers a
 * different question the calendar already answers better. So the range is
 * exactly the span of the dated tasks — plus a few days' margin so the first
 * and last bars are not flush against the edge — and the reader scrolls it.
 *
 * ⚠️ COLUMNS BECOME WEEKS PAST {@see self::WEEKLY_ABOVE} DAYS. A year drawn a
 * day at a time is ten thousand pixels of mostly-empty grid; the same year in
 * weeks fits on a laptop. The unit is stated in the result so the header can
 * label itself honestly rather than implying a precision it does not have.
 *
 * @package App\Services
 */
final class TimelineWindow
{
    /** Days of breathing room either side of the work. */
    public const MARGIN_DAYS = 3;

    /** Above this many days, one column is a week rather than a day. */
    public const WEEKLY_ABOVE = 84;

    /** A window never spans more than this, however wild the dates. */
    public const MAX_DAYS = 1100;

    /** What an empty timeline shows: today, with a fortnight either side. */
    public const EMPTY_SPAN_DAYS = 14;

    /**
     * How wide one column is drawn, per zoom step, by unit.
     *
     * ⚠️ THE SERVER OWNS THE LADDER AND THE BROWSER CLIMBS IT. The chart is one
     * CSS grid whose track size is a custom property, so a zoom is one variable
     * rewritten — no round trip, nothing re-rendered. But the STEPS have to be
     * stated somewhere both halves can read: this constant is what the view
     * writes as the natural width and what timeline-zoom.js is pinned against
     * in tests/js/tasks-timeline.test.mjs, so a step added here and nowhere else
     * cannot silently mean two different charts.
     *
     * ⚠️ TWO LADDERS, BECAUSE A WEEK COLUMN IS NOT A WIDE DAY. A day column
     * carries "Sun" over "23" and a week column carries "23/08" — measured in
     * gantt.css, the weekday abbreviation wants 19px at the header's .68rem — so
     * the two have different floors before their label stops fitting, and the
     * step that is comfortable for one is cramped for the other.
     *
     * ⚠️ THE MIDDLE STEP IS THE CHART THIS PRODUCT HAS ALWAYS DRAWN, which is
     * what makes the feature additive: 30px a day and 46 a week are the numbers
     * that were written inline before there was a zoom at all. A reader who
     * never touches the control sees no change, and a page with no JavaScript
     * gets the same.
     *
     * @var array<string, array<int, int>>
     */
    public const ZOOM_STEPS = [
        'day' => [14, 20, 30, 44, 64],
        'week' => [26, 34, 46, 66, 92],
    ];

    /** Which step is the natural one — the width the server draws unasked. */
    public const ZOOM_DEFAULT = 2;

    /**
     * How many sticky label columns a chart has before the calendar starts.
     *
     * The timeline has one — the task's name. The Gantt has that plus whichever
     * of the board's columns the reader keeps, so it passes its own count.
     * Defaulted here so every existing caller reads exactly as it did.
     */
    public const LABEL_COLUMNS = 1;

    /**
     * How wide one column is at a given step.
     *
     * ⚠️ CLAMPED, NOT WRAPPED. A step out of range is a stored preference from
     * a build with a longer ladder, or a hand-typed attribute; either way the
     * honest answer is the nearest width this build knows, never an error and
     * never the far end.
     *
     * @param string $unit 'day' or 'week'.
     * @param int $step
     * @return int Pixels.
     */
    public static function zoomWidth(string $unit, int $step): int
    {
        $ladder = self::ZOOM_STEPS[$unit] ?? self::ZOOM_STEPS['day'];

        return $ladder[max(0, min(count($ladder) - 1, $step))];
    }

    /**
     * The window for a set of tasks.
     *
     * @param array<int, array{start: ?string, due: ?string}> $dates Each task's
     *        two dates as Y-m-d strings, either or both null.
     * @param Carbon $today
     * @return array{start: Carbon, end: Carbon, columns: int, unit: string,
     *         days: int}
     */
    public static function from(array $dates, Carbon $today): array
    {
        $points = [];

        foreach ($dates as $pair) {
            foreach ([$pair['start'] ?? null, $pair['due'] ?? null] as $value) {
                $day = self::parse($value);

                if ($day !== null) {
                    $points[] = $day;
                }
            }
        }

        if ($points === []) {
            // Nothing dated. Show today rather than nothing: an empty grid with
            // a today marker reads as "no scheduled work", where a blank panel
            // reads as broken.
            $start = $today->copy()->subDays(self::EMPTY_SPAN_DAYS);
            $end = $today->copy()->addDays(self::EMPTY_SPAN_DAYS);

            return self::describe($start, $end);
        }

        sort($points);

        $start = Carbon::parse($points[0])->subDays(self::MARGIN_DAYS);
        $end = Carbon::parse($points[count($points) - 1])->addDays(self::MARGIN_DAYS);

        // ⚠️ A single mistyped year — 2206 instead of 2026 — would otherwise
        // make a grid of sixty-five thousand columns and hang the browser.
        if ($start->diffInDays($end) > self::MAX_DAYS) {
            $end = $start->copy()->addDays(self::MAX_DAYS);
        }

        return self::describe($start, $end);
    }

    /**
     * Where one task's bar sits, in grid columns.
     *
     * @param string|null $start
     * @param string|null $due
     * @param array{start: Carbon, end: Carbon, columns: int, unit: string,
     *        days: int} $window
     * @return array{column: int, span: int}|null Null when the task has no
     *         dates at all, or falls entirely outside the window.
     */
    public static function bar(
        ?string $start,
        ?string $due,
        array $window,
        int $labelColumns = self::LABEL_COLUMNS
    ): ?array {
        $from = self::parse($start);
        $to = self::parse($due);

        if ($from === null && $to === null) {
            return null;
        }

        // One date is a one-day bar on that date: a task with only a deadline
        // has a moment, not a duration, and drawing it from the window's edge
        // would invent a start nobody chose.
        $from = $from ?? $to;
        $to = $to ?? $from;

        // ⚠️ A start after its due date is not drawn backwards. The form
        // refuses it, but old rows and direct writes exist, and a bar running
        // right-to-left is read as a bug in the chart rather than in the data.
        if ($from > $to) {
            $from = $to;
        }

        $firstDay = $window['start']->copy();
        $lastDay = $window['end']->copy();

        $barStart = Carbon::parse($from)->startOfDay();
        $barEnd = Carbon::parse($to)->startOfDay();

        if ($barEnd->lt($firstDay) || $barStart->gt($lastDay)) {
            return null;
        }

        // Clipped, not dropped: a bar that begins before the window still has
        // work inside it, and hiding the row would lose the task entirely.
        $clippedStart = $barStart->lt($firstDay) ? $firstDay->copy() : $barStart;
        $clippedEnd = $barEnd->gt($lastDay) ? $lastDay->copy() : $barEnd;

        $per = $window['unit'] === 'week' ? 7 : 1;

        // CSS grid columns are 1-based, and the calendar starts after the
        // row's labels — one on the timeline, a grid of them on the Gantt.
        $offset = self::labelOffset($labelColumns);

        $column = (int) floor($firstDay->diffInDays($clippedStart) / $per) + $offset;
        $endColumn = (int) floor($firstDay->diffInDays($clippedEnd) / $per) + $offset;

        return ['column' => $column, 'span' => max(1, $endColumn - $column + 1)];
    }

    /**
     * The column today falls in, or null when today is outside the window.
     *
     * @param array{start: Carbon, end: Carbon, columns: int, unit: string,
     *        days: int} $window
     * @param Carbon $today
     * @return int|null
     */
    public static function todayColumn(
        array $window,
        Carbon $today,
        int $labelColumns = self::LABEL_COLUMNS
    ): ?int {
        $day = $today->copy()->startOfDay();

        if ($day->lt($window['start']) || $day->gt($window['end'])) {
            return null;
        }

        $per = $window['unit'] === 'week' ? 7 : 1;

        return (int) floor($window['start']->diffInDays($day) / $per)
            + self::labelOffset($labelColumns);
    }

    /**
     * The grid column the window's first cell falls in.
     *
     * ⚠️ ONE PLACE FOR THE `+2`, and it was written out three times. CSS grid
     * columns count from 1 and the calendar starts after the row's labels, so
     * the first cell is `labels + 1`. The timeline has one label column; the
     * Gantt has a grid of them, and every bar, the today line and every header
     * cell has to agree about where the calendar begins. Arithmetic repeated in
     * a Blade template is exactly how a chart comes to draw its bars one column
     * off its own headings.
     *
     * @param int $labelColumns How many sticky columns precede the calendar.
     * @return int
     */
    public static function labelOffset(int $labelColumns): int
    {
        return max(1, $labelColumns) + 1;
    }

    /**
     * The header cells, in order.
     *
     * @param array{start: Carbon, end: Carbon, columns: int, unit: string,
     *        days: int} $window
     * @return array<int, array{date: Carbon, is_weekend: bool}>
     */
    public static function columns(array $window): array
    {
        $per = $window['unit'] === 'week' ? 7 : 1;
        $cells = [];
        $cursor = $window['start']->copy();

        for ($i = 0; $i < $window['columns']; $i++) {
            $cells[] = [
                'date' => $cursor->copy(),
                // Only meaningful a day at a time; a week-wide column is never
                // "the weekend".
                'is_weekend' => $per === 1 && $cursor->isWeekend(),
            ];
            $cursor->addDays($per);
        }

        return $cells;
    }

    /**
     * Fill in the derived half of a window.
     *
     * @param Carbon $start
     * @param Carbon $end
     * @return array{start: Carbon, end: Carbon, columns: int, unit: string,
     *         days: int}
     */
    private static function describe(Carbon $start, Carbon $end): array
    {
        $start = $start->startOfDay();
        $end = $end->startOfDay();
        $days = (int) $start->diffInDays($end) + 1;
        $unit = $days > self::WEEKLY_ABOVE ? 'week' : 'day';

        return [
            'start' => $start,
            'end' => $end,
            'days' => $days,
            'unit' => $unit,
            'columns' => $unit === 'week' ? (int) ceil($days / 7) : $days,
        ];
    }

    /**
     * A Y-m-d string, or null for anything that is not one.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function parse($value): ?string
    {
        if (!is_string($value) || $value === '') {
            return null;
        }

        $day = substr($value, 0, 10);

        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $day) === 1 ? $day : null;
    }
}
